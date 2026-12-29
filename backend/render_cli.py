#!/usr/bin/env python3
"""
Self-contained headless CLI MP4 + SRT renderer for Lemon-Cut Studio.
Works identically on GitHub Actions (ubuntu-latest) and local machines without needing uvicorn!

Examples:
  python3 backend/render_cli.py --template lemon_cut_hiv_30min --resolution 720p --fps 24 --out outputs/exports/full.mp4
  python3 backend/render_cli.py --template lemon_cut_hiv_30min --acts 9 --out /tmp/act9.mp4
"""

import argparse
import asyncio
import functools
import json
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

from backend.audio_mixer import build_master_audio
from backend.models import VideoProject
from backend.tts_engine import probe_audio_duration, synthesize_scene_audio
from backend.video_renderer import generate_srt, render_mp4_sync


class _QuietStaticHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean == "/render_frame.html":
            return str(ROOT_DIR / "frontend" / "render_frame.html")
        return super().translate_path(path)

    def log_message(self, format: str, *args):
        pass


def _start_local_server() -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(_QuietStaticHandler, directory=str(ROOT_DIR))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{port}"


def _parse_acts_filter(acts_str: str) -> Optional[set[int]]:
    raw = (acts_str or "").strip()
    if not raw:
        return None
    out: set[int] = set()
    for part in raw.split(","):
        tok = part.strip()
        if not tok:
            continue
        if "-" in tok:
            a, b = tok.split("-", 1)
            lo, hi = int(a.strip()), int(b.strip())
            if lo > hi:
                lo, hi = hi, lo
            out.update(range(lo, hi + 1))
        else:
            out.add(int(tok))
    return out or None


def _resolve_template_path(template_arg: str) -> Path:
    p = Path(template_arg)
    if p.exists():
        return p.resolve()
    cand = ROOT_DIR / "templates" / f"{template_arg}.json"
    if cand.exists():
        return cand
    cand2 = ROOT_DIR / "templates" / template_arg
    if cand2.exists():
        return cand2
    raise FileNotFoundError(f"Template not found: {template_arg}")


async def _prepare_scene_audio(project: VideoProject, scene_pad_sec: float = 0.35) -> list[dict]:
    meta: list[dict] = []
    reused = 0
    synthesized = 0

    for idx, sc in enumerate(project.scenes):
        local_audio: Optional[Path] = None
        if sc.audioUrl:
            rel = sc.audioUrl.lstrip("/")
            cand = ROOT_DIR / rel
            if cand.exists() and cand.stat().st_size > 400:
                local_audio = cand

        if local_audio is not None:
            vo_dur = probe_audio_duration(local_audio)
            reused += 1
        else:
            host = project.hosts.host_a if sc.speaker == "host_a" else project.hosts.host_b
            local_audio, url, vo_dur = await synthesize_scene_audio(sc, host, provider="edge")
            sc.audioUrl = url
            synthesized += 1

        sc.audioDuration = vo_dur
        sc.duration = round(max(1.8, vo_dur + scene_pad_sec), 3)
        meta.append({
            "index": idx,
            "scene_id": sc.id,
            "audio_path": local_audio,
            "audio_duration": vo_dur,
            "scene_duration": sc.duration,
            "fx": sc.fx,
        })

    print(f"Audio ready: {reused} pre-existing local MP3s reused, {synthesized} synthesized on the fly.", flush=True)
    return meta


def main():
    parser = argparse.ArgumentParser(description="Lemon-Cut headless MP4 + SRT CLI renderer")
    parser.add_argument("--template", default="lemon_cut_hiv_30min", help="Template ID or path to project JSON")
    parser.add_argument("--resolution", choices=["720p", "1080p"], default="720p", help="Output resolution")
    parser.add_argument("--aspect", choices=["16:9", "9:16"], default="16:9", help="Output aspect ratio")
    parser.add_argument("--fps", type=int, default=24, help="Frames per second (15/24/30)")
    parser.add_argument("--acts", default="", help="Optional act filter, e.g. '9' or '1-9' or '1,16'")
    parser.add_argument("--out", default="outputs/exports/lemon_cut_render.mp4", help="Output MP4 file path")
    parser.add_argument("--srt", default="", help="Optional output SRT file path (defaults alongside --out)")
    parser.add_argument("--work-dir", default="outputs/cli_render_work", help="Scratch work directory")
    args = parser.parse_args()

    t0 = time.time()
    tpl_path = _resolve_template_path(args.template)
    data = json.loads(tpl_path.read_text(encoding="utf-8"))
    project = VideoProject(**data)
    project.aspectRatio = args.aspect

    acts_filter = _parse_acts_filter(args.acts)
    if acts_filter is not None:
        project.scenes = [sc for sc in project.scenes if sc.act in acts_filter]
        if not project.scenes:
            raise ValueError(f"No scenes matched acts filter: {args.acts}")

    out_mp4 = Path(args.out).resolve()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    out_srt = Path(args.srt).resolve() if args.srt else out_mp4.with_suffix(".srt")
    out_srt.parent.mkdir(parents=True, exist_ok=True)
    work_dir = Path(args.work_dir).resolve()
    work_dir.mkdir(parents=True, exist_ok=True)

    if args.aspect == "9:16":
        width, height = (1080, 1920) if args.resolution == "1080p" else (720, 1280)
    else:
        width, height = (1920, 1080) if args.resolution == "1080p" else (1280, 720)

    print(
        f"Rendering template={tpl_path.name} scenes={len(project.scenes)} "
        f"res={width}x{height} fps={args.fps} acts={args.acts or 'ALL'}",
        flush=True,
    )

    scene_meta = asyncio.run(_prepare_scene_audio(project))
    master_wav = work_dir / "master_audio.wav"
    print("Mixing VO + Stereo Auto-Mood BGM + SFX with FFmpeg...", flush=True)
    _, total_dur = build_master_audio(project, scene_meta, master_wav, work_dir / "audio_parts")
    print(f"Master audio ready: {total_dur:.2f}s ({total_dur/60:.2f} min)", flush=True)

    generate_srt(project, out_srt)
    print(f"SRT subtitles generated: {out_srt} ({len(project.scenes)} cues)", flush=True)

    httpd, server_base_url = _start_local_server()
    last_pct = [-5]

    def on_progress(done: int, total: int):
        pct = int((done / max(1, total)) * 100)
        if pct >= last_pct[0] + 5 or done == total:
            last_pct[0] = pct
            elapsed = time.time() - t0
            print(f"[RENDER] {pct:3d}% ({done}/{total} frames, {elapsed:.1f}s elapsed)", flush=True)

    try:
        render_mp4_sync(
            project=project,
            master_audio_wav=master_wav,
            total_duration=total_dur,
            out_mp4=out_mp4,
            server_base_url=server_base_url,
            width=width,
            height=height,
            fps=args.fps,
            on_progress=on_progress,
        )
    finally:
        httpd.shutdown()
        httpd.server_close()

    if not out_mp4.exists() or out_mp4.stat().st_size < 10_000:
        raise RuntimeError(f"Rendered MP4 missing or unexpectedly small: {out_mp4}")

    size_mb = out_mp4.stat().st_size / (1024 * 1024)
    total_elapsed = time.time() - t0
    print(
        f"DONE! MP4={out_mp4} ({size_mb:.2f} MB, {total_dur:.2f}s / {total_dur/60:.2f} min) "
        f"| SRT={out_srt} | total_time={total_elapsed:.1f}s",
        flush=True,
    )


if __name__ == "__main__":
    main()
