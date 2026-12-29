#!/usr/bin/env python3
"""
Batch script to rebuild assets/voiceover/scene_001.mp3..scene_245.mp3
using two distinct Thai teenage boy Edge TTS profiles (#boy1 vs #boy2)
with mood-reactive prosody and FFmpeg vocal-timbre separation.

Updates host config and exact synced durations in:
- templates/lemon_cut_hiv_30min.json
- templates/lemon_cut_hiv_9acts.json
"""

import asyncio
import json
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

from backend.tts_engine import _synthesize_edge, probe_audio_duration

VO_DIR = ROOT_DIR / "assets" / "voiceover"
TEMPLATE_30MIN = ROOT_DIR / "templates" / "lemon_cut_hiv_30min.json"
TEMPLATE_9ACTS = ROOT_DIR / "templates" / "lemon_cut_hiv_9acts.json"


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def apply_boy_hosts(proj: dict):
    hosts = proj.setdefault("hosts", {})
    ha = hosts.setdefault("host_a", {})
    hb = hosts.setdefault("host_b", {})
    ha.update({
        "name": ha.get("name") or "ตัวเอก",
        "role": "เด็กชาย 1 • ผู้เล่าเรื่อง",
        "voice": "th-TH-NiwatNeural#boy1",
        "rate": "+8%",
        "pitch": "+8Hz",
        "color": ha.get("color") or "#FFE135",
    })
    hb.update({
        "name": hb.get("name") or "ไอ้จืด",
        "role": "เด็กชาย 2 • สายตบมุก & เถียงกลับ",
        "voice": "th-TH-NiwatNeural#boy2",
        "rate": "+2%",
        "pitch": "-6Hz",
        "color": hb.get("color") or "#2DD4BF",
    })


async def rebuild_all():
    t0 = time.time()
    VO_DIR.mkdir(parents=True, exist_ok=True)

    proj30 = load_json(TEMPLATE_30MIN)
    proj9 = load_json(TEMPLATE_9ACTS) if TEMPLATE_9ACTS.exists() else None
    apply_boy_hosts(proj30)
    if proj9 is not None:
        apply_boy_hosts(proj9)

    scenes30 = proj30.get("scenes") or []
    total = len(scenes30)
    sem = asyncio.Semaphore(6)
    lock = asyncio.Lock()
    done = 0
    failed = []

    async def worker(one_based: int, sc: dict):
        nonlocal done
        speaker = sc.get("speaker") or "host_a"
        voice = "th-TH-NiwatNeural#boy2" if speaker == "host_b" else "th-TH-NiwatNeural#boy1"
        mood = sc.get("mood") or "cheeky"
        dialogue = (sc.get("dialogue") or "").strip()
        out_path = VO_DIR / f"scene_{one_based:03d}.mp3"

        if not dialogue:
            return

        async with sem:
            last_err = None
            for attempt in range(4):
                try:
                    await _synthesize_edge(
                        text=dialogue,
                        voice=voice,
                        rate="+8%" if speaker == "host_a" else "+2%",
                        pitch="+8Hz" if speaker == "host_a" else "-6Hz",
                        out_path=out_path,
                        mood=mood,
                        speaker=speaker,
                    )
                    if out_path.exists() and out_path.stat().st_size > 1000:
                        last_err = None
                        break
                    last_err = RuntimeError("Output file smaller than 1KB")
                except Exception as e:
                    last_err = e
                    await asyncio.sleep(0.8 * (attempt + 1))

            if last_err is not None:
                async with lock:
                    failed.append((one_based, str(last_err)))
                    print(f"[FAIL] scene_{one_based:03d}.mp3: {last_err}", file=sys.stderr)
                return

            dur = probe_audio_duration(out_path)
            synced_dur = round(max(2.0, dur + 0.35), 2)
            rel_url = f"assets/voiceover/scene_{one_based:03d}.mp3"
            async with lock:
                sc["audioUrl"] = rel_url
                sc["audioDuration"] = dur
                sc["duration"] = synced_dur
                if proj9 is not None and one_based <= len(proj9.get("scenes") or []):
                    sc9 = proj9["scenes"][one_based - 1]
                    if sc9.get("id") == sc.get("id"):
                        sc9["audioUrl"] = rel_url
                        sc9["audioDuration"] = dur
                        sc9["duration"] = synced_dur
                done += 1
                if done % 25 == 0 or done == total:
                    print(f"[{done}/{total}] rebuilt ({time.time() - t0:.1f}s elapsed)")

    await asyncio.gather(*(worker(i + 1, sc) for i, sc in enumerate(scenes30)))

    save_json(TEMPLATE_30MIN, proj30)
    if proj9 is not None:
        save_json(TEMPLATE_9ACTS, proj9)

    total_dur = sum(float(s.get("duration") or 0) for s in scenes30)
    total_audio = sum(float(s.get("audioDuration") or 0) for s in scenes30)
    total_bytes = sum((VO_DIR / f"scene_{i+1:03d}.mp3").stat().st_size for i in range(total) if (VO_DIR / f"scene_{i+1:03d}.mp3").exists())
    bad = [
        i + 1
        for i in range(total)
        if not (VO_DIR / f"scene_{i+1:03d}.mp3").exists() or (VO_DIR / f"scene_{i+1:03d}.mp3").stat().st_size <= 1000
    ]
    print(f"DONE: {done}/{total} scenes OK, failed={len(failed)}, bad_files={len(bad)}")
    print(f"Total audio duration: {total_audio:.1f}s ({total_audio/60:.2f} min)")
    print(f"Total timeline duration: {total_dur:.1f}s ({total_dur/60:.2f} min)")
    print(f"Total MP3 size: {total_bytes / (1024 * 1024):.2f} MB")
    if failed or bad:
        print(f"Bad/failed scenes: {bad or failed}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(rebuild_all())
