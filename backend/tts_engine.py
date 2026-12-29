"""
Thai Neural TTS Engine for Lemon-Cut Studio.
Supports:
- Microsoft Edge Neural TTS (FREE, zero API key: th-TH-NiwatNeural, th-TH-PremwadeeNeural + rate/pitch)
- OpenAI TTS (optional API key)
- Hash-based caching + exact duration measurement via ffprobe.
"""

import asyncio
import hashlib
import subprocess
from pathlib import Path
from typing import Callable, Optional

import edge_tts
import httpx

from .models import HostConfig, SceneItem, VideoProject

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_CACHE_DIR = ROOT_DIR / "outputs" / "audio_cache"

AVAILABLE_VOICES = [
    {"id": "th-TH-NiwatNeural", "label": "นิวัฒน์ (ชาย • ชัดเจน เป็นธรรมชาติ)", "gender": "male", "lang": "th"},
    {"id": "th-TH-PremwadeeNeural", "label": "เปรมวดี (หญิง • สดใส อ่านลื่น)", "gender": "female", "lang": "th"},
    {"id": "en-US-AndrewNeural", "label": "Andrew (English • Male Podcast)", "gender": "male", "lang": "en"},
    {"id": "en-US-AvaNeural", "label": "Ava (English • Female Podcast)", "gender": "female", "lang": "en"},
]


def probe_audio_duration(path: Path) -> float:
    cmd = [
        "ffprobe",
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    try:
        dur = float(res.stdout.strip())
        return max(0.5, round(dur, 3))
    except Exception:
        return 3.0


def _cache_key(provider: str, text: str, voice: str, rate: str, pitch: str) -> str:
    raw = f"{provider}|{voice}|{rate}|{pitch}|{text.strip()}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def _make_silence_mp3(out_path: Path, duration: float = 2.0):
    subprocess.run(
        [
            "ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", str(duration), "-c:a", "libmp3lame", "-b:a", "128k", str(out_path),
        ],
        capture_output=True,
        check=True,
    )


async def _synthesize_edge(text: str, voice: str, rate: str, pitch: str, out_path: Path):
    communicate = edge_tts.Communicate(
        text=text,
        voice=voice or "th-TH-NiwatNeural",
        rate=rate or "+0%",
        pitch=pitch or "+0Hz",
    )
    await communicate.save(str(out_path))


async def _synthesize_openai(text: str, voice: str, api_key: str, out_path: Path):
    # Map host gender to OpenAI voices
    oa_voice = "onyx" if "Niwat" in voice or "Andrew" in voice else "nova"
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/audio/speech",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"model": "tts-1", "voice": oa_voice, "input": text},
        )
        resp.raise_for_status()
        out_path.write_bytes(resp.content)


async def synthesize_scene_audio(
    scene: SceneItem,
    host: HostConfig,
    provider: str = "edge",
    api_key: Optional[str] = None,
) -> tuple[Path, str, float]:
    """Synthesize (or load cached) voiceover MP3 for a single scene."""
    AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    dialogue = (scene.dialogue or "").strip()
    if not dialogue:
        out_path = AUDIO_CACHE_DIR / "silence_2s.mp3"
        if not out_path.exists():
            _make_silence_mp3(out_path, 2.0)
        return out_path, f"/outputs/audio_cache/{out_path.name}", 2.0

    key = _cache_key(provider, dialogue, host.voice, host.rate, host.pitch)
    out_path = AUDIO_CACHE_DIR / f"vo_{key}.mp3"

    if not out_path.exists() or out_path.stat().st_size < 500:
        if provider == "openai" and api_key:
            await _synthesize_openai(dialogue, host.voice, api_key, out_path)
        else:
            # Retry Edge TTS up to 2 times for transient network hiccups
            last_err = None
            for attempt in range(3):
                try:
                    await _synthesize_edge(dialogue, host.voice, host.rate, host.pitch, out_path)
                    if out_path.exists() and out_path.stat().st_size > 400:
                        last_err = None
                        break
                except Exception as e:
                    last_err = e
                    await asyncio.sleep(0.5 * (attempt + 1))
            if last_err:
                raise RuntimeError(f"Edge TTS failed for scene {scene.id}: {last_err}")

    dur = probe_audio_duration(out_path)
    return out_path, f"/outputs/audio_cache/{out_path.name}", dur


async def synthesize_project_voices(
    project: VideoProject,
    provider: str = "edge",
    api_key: Optional[str] = None,
    on_progress: Optional[Callable[[int, int], None]] = None,
    scene_pad_sec: float = 0.35,
) -> list[dict]:
    """
    Synthesize voices for all scenes concurrently (max 4 parallel).
    Updates each scene's audioUrl, audioDuration, and exact synced duration in place.
    Returns metadata list with local file paths for FFmpeg mixing.
    """
    sem = asyncio.Semaphore(4)
    total = len(project.scenes)
    completed = 0
    results: list[Optional[dict]] = [None] * total

    async def worker(idx: int, sc: SceneItem):
        nonlocal completed
        host = project.hosts.host_a if sc.speaker == "host_a" else project.hosts.host_b
        async with sem:
            path, url, vo_dur = await synthesize_scene_audio(sc, host, provider=provider, api_key=api_key)
        sc.audioUrl = url
        sc.audioDuration = vo_dur
        sc.duration = round(max(1.8, vo_dur + scene_pad_sec), 3)
        results[idx] = {
            "index": idx,
            "scene_id": sc.id,
            "audio_path": path,
            "audio_duration": vo_dur,
            "scene_duration": sc.duration,
            "fx": sc.fx,
        }
        completed += 1
        if on_progress:
            on_progress(completed, total)

    await asyncio.gather(*(worker(i, sc) for i, sc in enumerate(project.scenes)))
    return [r for r in results if r is not None]
