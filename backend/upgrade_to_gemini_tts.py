#!/usr/bin/env python3
"""
Resumable batch CLI to upgrade assets/voiceover/scene_001.mp3..scene_245.mp3
from free Edge Neural TTS to expressive Google Gemini Native TTS.

Usage:
  GEMINI_API_KEY=... python3 backend/upgrade_to_gemini_tts.py
  GEMINI_API_KEY=... python3 backend/upgrade_to_gemini_tts.py --start 1 --end 20 --host-a Puck --host-b Charon
"""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

from backend.tts_engine import _synthesize_gemini, probe_audio_duration

VO_DIR = ROOT_DIR / "assets" / "voiceover"
PROGRESS_FILE = ROOT_DIR / "outputs" / "gemini_tts_done.json"
TEMPLATE_30MIN = ROOT_DIR / "templates" / "lemon_cut_hiv_30min.json"
TEMPLATE_9ACTS = ROOT_DIR / "templates" / "lemon_cut_hiv_9acts.json"


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


async def run_batch(args):
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key:
        print("Error: GEMINI_API_KEY (or GOOGLE_API_KEY) environment variable is not set.", file=sys.stderr)
        print("Set it first, e.g.: GEMINI_API_KEY=your_key python3 backend/upgrade_to_gemini_tts.py", file=sys.stderr)
        sys.exit(1)

    VO_DIR.mkdir(parents=True, exist_ok=True)
    proj30 = load_json(TEMPLATE_30MIN)
    proj9 = load_json(TEMPLATE_9ACTS) if TEMPLATE_9ACTS.exists() else None
    scenes30 = proj30.get("scenes") or []
    total_scenes = len(scenes30)

    start_idx = max(1, args.start)
    end_idx = min(total_scenes, args.end)

    progress_data = {"model": args.model, "host_a": args.host_a, "host_b": args.host_b, "done": {}}
    if PROGRESS_FILE.exists() and not args.force:
        try:
            loaded = load_json(PROGRESS_FILE)
            if isinstance(loaded, dict) and isinstance(loaded.get("done"), dict):
                progress_data["done"] = loaded["done"]
        except Exception:
            pass

    targets = []
    for one_based in range(start_idx, end_idx + 1):
        sc = scenes30[one_based - 1]
        sc_id = sc.get("id") or f"scene_{one_based:03d}"
        if not args.force and sc_id in progress_data["done"]:
            done_meta = progress_data["done"][sc_id]
            out_file = VO_DIR / f"scene_{one_based:03d}.mp3"
            if (
                out_file.exists()
                and out_file.stat().st_size > 1000
                and done_meta.get("model") == args.model
                and done_meta.get("voice") == (args.host_b if sc.get("speaker") == "host_b" else args.host_a)
            ):
                continue
        targets.append((one_based, sc))

    print(
        f"Upgrading {len(targets)} / {end_idx - start_idx + 1} scenes "
        f"(range {start_idx}-{end_idx}, model={args.model}, host_a={args.host_a}, host_b={args.host_b}, "
        f"concurrency={args.concurrency})"
    )
    if not targets:
        print("Nothing to do — all target scenes are already upgraded with matching model/voice.")
        return

    sem = asyncio.Semaphore(max(1, args.concurrency))
    lock = asyncio.Lock()
    completed_now = 0
    failed = []

    def persist_all():
        save_json(PROGRESS_FILE, progress_data)
        save_json(TEMPLATE_30MIN, proj30)
        if proj9 is not None:
            save_json(TEMPLATE_9ACTS, proj9)

    async def worker(one_based: int, sc: dict):
        nonlocal completed_now
        sc_id = sc.get("id") or f"scene_{one_based:03d}"
        speaker = sc.get("speaker") or "host_a"
        voice = args.host_b if speaker == "host_b" else args.host_a
        mood = sc.get("mood") or "cheeky"
        dialogue = (sc.get("dialogue") or "").strip()
        out_path = VO_DIR / f"scene_{one_based:03d}.mp3"

        if not dialogue:
            return

        async with sem:
            try:
                await _synthesize_gemini(
                    text=dialogue,
                    voice=voice,
                    speaker=speaker,
                    mood=mood,
                    api_key=api_key,
                    out_path=out_path,
                    model=args.model,
                )
                dur = probe_audio_duration(out_path)
                synced_dur = round(max(2.0, dur + 0.35), 2)
                rel_url = f"assets/voiceover/scene_{one_based:03d}.mp3"

                async with lock:
                    sc["audioUrl"] = rel_url
                    sc["audioDuration"] = dur
                    sc["duration"] = synced_dur
                    if proj9 is not None and one_based <= len(proj9.get("scenes") or []):
                        sc9 = proj9["scenes"][one_based - 1]
                        if sc9.get("id") == sc_id:
                            sc9["audioUrl"] = rel_url
                            sc9["audioDuration"] = dur
                            sc9["duration"] = synced_dur
                    progress_data["done"][sc_id] = {
                        "scene_num": one_based,
                        "model": args.model,
                        "voice": voice,
                        "mood": mood,
                        "duration": dur,
                    }
                    completed_now += 1
                    print(f"[{completed_now}/{len(targets)}] OK scene_{one_based:03d}.mp3 ({voice}, {mood}) -> {dur:.2f}s")
                    if completed_now % 10 == 0:
                        persist_all()
            except Exception as e:
                async with lock:
                    failed.append((one_based, str(e)))
                    print(f"[FAIL] scene_{one_based:03d}.mp3: {e}", file=sys.stderr)
            if args.delay > 0:
                await asyncio.sleep(args.delay)

    await asyncio.gather(*(worker(num, sc) for num, sc in targets))

    # Update host default voices metadata when full batch finishes cleanly
    if proj30.get("hosts"):
        proj30["hosts"]["host_a"]["voice"] = args.host_a
        proj30["hosts"]["host_b"]["voice"] = args.host_b
    if proj9 is not None and proj9.get("hosts"):
        proj9["hosts"]["host_a"]["voice"] = args.host_a
        proj9["hosts"]["host_b"]["voice"] = args.host_b

    persist_all()
    total_dur = sum(float(s.get("duration") or 0) for s in scenes30)
    print(f"Done! Upgraded {completed_now} scenes ({len(failed)} failed). Total duration: {total_dur/60:.2f} min")
    if failed:
        sys.exit(2)


def main():
    parser = argparse.ArgumentParser(description="Upgrade Lemon-Cut voiceovers to Gemini Native TTS")
    parser.add_argument("--start", type=int, default=1, help="1-based start scene index (default: 1)")
    parser.add_argument("--end", type=int, default=245, help="1-based end scene index (default: 245)")
    parser.add_argument("--host-a", default="Puck", help="Gemini voice for host_a (default: Puck)")
    parser.add_argument("--host-b", default="Charon", help="Gemini voice for host_b (default: Charon)")
    parser.add_argument("--model", default="gemini-2.5-flash-preview-tts", help="Gemini TTS model ID")
    parser.add_argument("--concurrency", type=int, default=2, help="Parallel requests (default: 2)")
    parser.add_argument("--delay", type=float, default=0.6, help="Delay seconds after each call (default: 0.6)")
    parser.add_argument("--force", action="store_true", help="Re-synthesize scenes even if already marked done")
    args = parser.parse_args()
    asyncio.run(run_batch(args))


if __name__ == "__main__":
    main()
