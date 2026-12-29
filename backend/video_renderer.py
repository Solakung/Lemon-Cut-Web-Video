"""
Deterministic MP4 Video Renderer for Lemon-Cut Studio.
Uses Playwright + Headless Chrome to render the EXACT same HTML5 Canvas renderer (frontend/renderer.js)
frame-by-frame in batches, piping JPEG frames directly into FFmpeg (libx264 + AAC) alongside the studio-mixed audio!
Automatically switches to Multi-Worker Parallel Chunk Rendering for long videos (> 60s, e.g. 30–45 min) for 3–4x faster exports!
Also generates synchronized .srt subtitles.
"""

import base64
import concurrent.futures
import os
import shutil
import subprocess
import threading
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
        lines.append(
            f"{idx}\n{_format_srt_time(start_s)} --> {_format_srt_time(end_s)}\n{speaker_prefix}{sc.dialogue.strip()}\n"
        )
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


def _render_frame_range_to_video(
    project_dict: dict,
    start_frame: int,
    end_frame: int,
    fps: int,
    width: int,
    height: int,
    server_base_url: str,
    out_video_path: Path,
    audio_path: Optional[Path] = None,
    on_batch_done: Optional[Callable[[int], None]] = None,
    preset: str = "fast",
) -> Path:
    batch_size = 24
    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "image2pipe",
        "-vcodec", "mjpeg",
        "-r", str(fps),
        "-i", "-",
    ]
    if audio_path is not None:
        ffmpeg_cmd.extend(["-i", str(audio_path)])

    ffmpeg_cmd.extend([
        "-c:v", "libx264",
        "-preset", preset,
        "-crf", "21",
        "-pix_fmt", "yuv420p",
    ])
    if audio_path is not None:
        ffmpeg_cmd.extend(["-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart"])
    else:
        ffmpeg_cmd.extend(["-an"])
    ffmpeg_cmd.append(str(out_video_path))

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
            page.goto(f"{server_base_url.rstrip('/')}/render_frame.html", wait_until="load", timeout=30000)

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
            frame_idx = start_frame
            while frame_idx < end_frame:
                batch_end = min(end_frame, frame_idx + batch_size)
                times = [i / fps for i in range(frame_idx, batch_end)]
                b64_frames = page.evaluate("""(times) => window.renderFrameBatch(times)""", times)
                for b64 in b64_frames:
                    proc.stdin.write(base64.b64decode(b64))
                count = batch_end - frame_idx
                frame_idx = batch_end
                if on_batch_done:
                    on_batch_done(count)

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

    return out_video_path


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
    Uses single worker for short videos (<= 60s) and multi-worker parallel chunk rendering for long videos (> 60s).
    """
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    total_frames = max(1, int(round(total_duration * fps)))
    project_dict = project.model_dump()

    progress_lock = threading.Lock()
    done_frames = [0]

    def report_delta(delta: int):
        with progress_lock:
            done_frames[0] += delta
            if on_progress:
                on_progress(min(total_frames, done_frames[0]), total_frames)

    # Short video: single direct pass
    if total_duration <= 60.0 or total_frames < 1200:
        return _render_frame_range_to_video(
            project_dict=project_dict,
            start_frame=0,
            end_frame=total_frames,
            fps=fps,
            width=width,
            height=height,
            server_base_url=server_base_url,
            out_video_path=out_mp4,
            audio_path=master_audio_wav,
            on_batch_done=report_delta,
            preset="fast",
        )

    # Long video (e.g., 10–45+ minutes): parallel multi-worker chunk rendering + lossless stream-copy mux!
    num_workers = min(4, max(2, (os.cpu_count() or 2)))
    chunk_dir = master_audio_wav.parent / "video_chunks"
    chunk_dir.mkdir(parents=True, exist_ok=True)

    ranges: list[tuple[int, int, Path]] = []
    step = (total_frames + num_workers - 1) // num_workers
    for w_idx in range(num_workers):
        sf = w_idx * step
        ef = min(total_frames, sf + step)
        if sf < ef:
            ranges.append((sf, ef, chunk_dir / f"chunk_{w_idx:02d}.mp4"))

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(ranges)) as pool:
        futs = [
            pool.submit(
                _render_frame_range_to_video,
                project_dict,
                sf,
                ef,
                fps,
                width,
                height,
                server_base_url,
                cpath,
                None,
                report_delta,
                "veryfast",
            )
            for sf, ef, cpath in ranges
        ]
        for f in futs:
            f.result()

    # Concatenate video chunks losslessly and mux with master_audio_wav
    concat_file = chunk_dir / "video_concat.txt"
    concat_file.write_text(
        "\n".join(f"file '{cpath.as_posix()}'" for _, _, cpath in ranges),
        encoding="utf-8",
    )
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "concat", "-safe", "0", "-i", str(concat_file),
            "-i", str(master_audio_wav),
            "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(out_mp4),
        ],
        capture_output=True,
        check=True,
    )
    return out_mp4
