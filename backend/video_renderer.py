"""
Deterministic MP4 Video Renderer for Lemon-Cut Studio.
Uses Playwright + Headless Chrome to render the EXACT same HTML5 Canvas renderer (frontend/renderer.js)
frame-by-frame in batches, piping JPEG frames directly into FFmpeg (libx264 + AAC) alongside the studio-mixed audio!
Also generates synchronized .srt subtitles.
"""

import base64
import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Callable, Optional

from playwright.sync_api import sync_playwright

from .models import VideoProject


def _format_srt_time(sec: float) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    hrs = ms // 3600000
    ms %= 3600000
    mins = ms // 60000
    ms %= 60000
    secs = ms // 1000
    ms %= 1000
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def generate_srt(project: VideoProject, out_srt: Path) -> Path:
    lines = []
    cursor = 0.0
    for idx, sc in enumerate(project.scenes, start=1):
        start_s = cursor + 0.06
        end_s = cursor + max(0.5, sc.duration - 0.12)
        speaker_prefix = f"{sc.speakerName}: " if sc.speakerName else ""
        lines.append(f"{idx}\n{_format_srt_time(start_s)} --> {_format_srt_time(end_s)}\n{speaker_prefix}{sc.dialogue.strip()}\n")
        cursor += sc.duration
    out_srt.write_text("\n".join(lines), encoding="utf-8")
    return out_srt


def _find_chrome_executable() -> Optional[str]:
    for candidate in (
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
    ):
        if candidate and os.path.exists(candidate):
            return candidate
    return None


def render_mp4_sync(
    project: VideoProject,
    master_audio_wav: Path,
    total_duration: float,
    out_mp4: Path,
    server_base_url: str,
    width: int = 1280,
    height: int = 720,
    fps: int = 30,
    on_progress: Optional[Callable[[int, int], None]] = None,
) -> Path:
    """
    Synchronously render every video frame via Playwright Canvas and encode H.264/AAC MP4 via FFmpeg.
    Meant to be called in a worker thread from FastAPI background tasks.
    """
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    total_frames = max(1, int(round(total_duration * fps)))
    batch_size = 10

    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "image2pipe",
        "-vcodec", "mjpeg",
        "-r", str(fps),
        "-i", "-",
        "-i", str(master_audio_wav),
        "-c:v", "libx264",
        "-preset", "fast",
        "-crf", "20",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
        "-movflags", "+faststart",
        str(out_mp4),
    ]

    chrome_exe = _find_chrome_executable()
    launch_kwargs = {
        "headless": True,
        "args": [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu-sandbox",
            "--font-render-hinting=none",
        ],
    }
    if chrome_exe:
        launch_kwargs["executable_path"] = chrome_exe

    proc = subprocess.Popen(
        ffmpeg_cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**launch_kwargs)
            page = browser.new_page(viewport={"width": width, "height": height})
            page.goto(f"{server_base_url.rstrip('/')}/render_frame.html", wait_until="networkidle")

            # Wait for web fonts & preload all project sprites/images inside the page
            project_dict = project.model_dump()
            page.evaluate(
                """async ([proj, w, h]) => {
                    if (document.fonts && document.fonts.ready) {
                        await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]);
                    }
                    await window.initRenderProject(proj, w, h);
                }""",
                [project_dict, width, height],
            )

            assert proc.stdin is not None
            frame_idx = 0
            while frame_idx < total_frames:
                end_idx = min(total_frames, frame_idx + batch_size)
                times = [i / fps for i in range(frame_idx, end_idx)]
                b64_frames = page.evaluate(
                    """(times) => window.renderFrameBatch(times)""",
                    times,
                )
                for b64 in b64_frames:
                    proc.stdin.write(base64.b64decode(b64))
                frame_idx = end_idx
                if on_progress:
                    on_progress(frame_idx, total_frames)

            browser.close()

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode("utf-8", errors="ignore") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg exited with code {ret}: {stderr_out[-800:]}")
    except Exception:
        try:
            if proc.stdin and not proc.stdin.closed:
                proc.stdin.close()
            proc.kill()
        except Exception:
            pass
        raise

    return out_mp4
