"""
Thai Neural TTS Engine for Lemon-Cut Studio.
Supports:
- Microsoft Edge Neural TTS (FREE, zero API key: th-TH-NiwatNeural, th-TH-PremwadeeNeural + rate/pitch)
- Google Gemini Native TTS (gemini-2.5-flash-preview-tts / gemini-3.1-flash-tts-preview with mood Director's Notes)
- OpenAI TTS (optional API key)
- Hash-based caching + exact duration measurement via ffprobe.
"""

import asyncio
import base64
import hashlib
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Callable, Optional

import edge_tts
import httpx

from .models import HostConfig, SceneItem, VideoProject

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_CACHE_DIR = ROOT_DIR / "outputs" / "audio_cache"

GEMINI_VOICES = {"Puck", "Charon", "Fenrir", "Kore", "Aoede", "Zephyr", "Orus", "Leda"}

AVAILABLE_VOICES = [
    {"id": "th-TH-NiwatNeural", "label": "นิวัฒน์ (ชาย • ชัดเจน เป็นธรรมชาติ)", "gender": "male", "lang": "th", "provider": "edge"},
    {"id": "th-TH-PremwadeeNeural", "label": "เปรมวดี (หญิง • สดใส อ่านลื่น)", "gender": "female", "lang": "th", "provider": "edge"},
    {"id": "en-US-AndrewNeural", "label": "Andrew (English • Male Podcast)", "gender": "male", "lang": "en", "provider": "edge"},
    {"id": "en-US-AvaNeural", "label": "Ava (English • Female Podcast)", "gender": "female", "lang": "en", "provider": "edge"},
    {"id": "Puck", "label": "Gemini • Puck (ร่าเริง ตลก เอนเนอร์จี้สูง — แนะนำสำหรับตัวเอก)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Charon", "label": "Gemini • Charon (ทุ้ม นิ่ง ตบมุกหน้าตาย — แนะนำสำหรับไอ้จืด)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Fenrir", "label": "Gemini • Fenrir (ตื่นเต้น ชวนคุยมันส์)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Kore", "label": "Gemini • Kore (ชัด กระชับ ฟังง่าย)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Aoede", "label": "Gemini • Aoede (นุ่ม ลื่น เหมาะเล่าเรื่องยาว)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Zephyr", "label": "Gemini • Zephyr (สดใส พลังบวก)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Orus", "label": "Gemini • Orus (จริงจัง น่าเชื่อถือ)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Leda", "label": "Gemini • Leda (วัยรุ่น เป็นกันเอง)", "gender": "female", "lang": "th", "provider": "gemini"},
]

MOOD_DIRECTOR_NOTES = {
    "shock": "น้ำเสียงตกใจ ตื่นเต้น เสียงสูงขึ้นเล็กน้อย จังหวะกระชับ เหมือนเจอเรื่องเหลือเชื่อแล้วรีบเล่าให้เพื่อนฟัง",
    "panic": "น้ำเสียงลนลาน เร็วนิดหน่อย ตื่นตระหนกแบบตลกๆ สไตล์ครีเอเตอร์สายเล่าเรื่องวัยรุ่นไทย",
    "cheeky": "น้ำเสียงขี้เล่น กวนๆ มีรอยยิ้มในน้ำเสียง เน้นจังหวะตบมุกเป็นธรรมชาติเหมือนเพื่อนคุยกัน",
    "serious": "น้ำเสียงจริงจัง ชัดเจน น่าเชื่อถือ เว้นจังหวะคำสำคัญให้คนฟังซึมซับข้อมูลได้ง่าย",
    "sparkle": "น้ำเสียงสดใส อบอุ่น มีพลังบวก อ่อนโยนและให้กำลังใจ เหมือนพี่เลี้ยงวัยรุ่นที่เป็นกันเอง",
    "deadpan": "น้ำเสียงนิ่ง หน้าตาย เรียบเฉย แต่จังหวะตบมุกคมกริบ ชวนอมยิ้ม",
    "dry": "น้ำเสียงเซ็งเบาๆ แห้งๆ ประชดนิดๆ แบบตลกหน้าตาย เหมือนเพื่อนแซวกัน",
    "tired": "น้ำเสียงเหนื่อยใจ ถอนหายใจเบาๆ พูดช้าลงนิดหน่อยแบบปลงๆ ตลกๆ",
    "sketch_bw": "น้ำเสียงเล่าเรื่องดราม่าย้อนอดีต เน้นอารมณ์เข้มข้น จังหวะชวนลุ้นเหมือนสารคดีปนคอมเมดี้",
}


def _build_gemini_tts_prompt(text: str, speaker: str, mood: str) -> str:
    persona = (
        "ผู้ช่วยตบมุกสายชิล น้ำเสียงนิ่งแต่คม ตอบโต้เป็นธรรมชาติเหมือนเพื่อนสนิท"
        if speaker == "host_b"
        else "นักเล่าเรื่องหลักสไตล์พอดแคสต์วัยรุ่นไทย เอนเนอร์จี้ดี เล่าสนุก ฟังเพลิน ไม่แข็งทื่อ"
    )
    mood_note = MOOD_DIRECTOR_NOTES.get(
        mood,
        "น้ำเสียงเป็นธรรมชาติ สนุกสนาน ชวนฟังเหมือนจัดรายการพอดแคสต์คู่หู",
    )
    return (
        "คำแนะนำการแสดง (ห้ามอ่านออกเสียงส่วนนี้): "
        f"บทบาทของคุณคือ{persona} "
        f"อารมณ์ฉากนี้คือ: {mood_note} "
        "จงออกเสียงอ่านเฉพาะประโยคบทพูดภาษาไทยด้านล่างให้สมจริง เป็นธรรมชาติ เหมือนคนพูดจริงๆ:\n\n"
        f"{text.strip()}"
    )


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


def _cache_key(
    provider: str,
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    mood: str = "",
    model: str = "",
) -> str:
    raw = f"{provider}|{model}|{voice}|{rate}|{pitch}|{mood}|{text.strip()}"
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


def _convert_gemini_audio_to_mp3(audio_bytes: bytes, mime_type: str, out_path: Path):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    mime_low = (mime_type or "").lower()
    rate_match = re.search(r"rate=(\d+)", mime_low)
    sample_rate = int(rate_match.group(1)) if rate_match else 24000

    if "pcm" in mime_low or "l16" in mime_low:
        proc = subprocess.run(
            [
                "ffmpeg", "-y",
                "-f", "s16le",
                "-ar", str(sample_rate),
                "-ac", "1",
                "-i", "pipe:0",
                "-af", "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB",
                "-c:a", "libmp3lame",
                "-b:a", "64k",
                str(out_path),
            ],
            input=audio_bytes,
            capture_output=True,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg PCM->MP3 failed: {proc.stderr.decode('utf-8', errors='ignore')[:400]}")
    else:
        suffix = ".wav" if "wav" in mime_low else ".bin"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tf:
            tf.write(audio_bytes)
            tmp_path = Path(tf.name)
        try:
            proc = subprocess.run(
                [
                    "ffmpeg", "-y",
                    "-i", str(tmp_path),
                    "-af", "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB",
                    "-c:a", "libmp3lame",
                    "-b:a", "64k",
                    str(out_path),
                ],
                capture_output=True,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"FFmpeg audio->MP3 failed: {proc.stderr.decode('utf-8', errors='ignore')[:400]}")
        finally:
            try:
                tmp_path.unlink(missing_ok=True)
            except Exception:
                pass


async def _synthesize_gemini(
    text: str,
    voice: str,
    speaker: str,
    mood: str,
    api_key: str,
    out_path: Path,
    model: str = "gemini-2.5-flash-preview-tts",
):
    """Synthesize expressive Thai speech using Gemini Native TTS REST API."""
    gemini_voice = voice if voice in GEMINI_VOICES else ("Charon" if speaker == "host_b" else "Puck")
    model_id = (model or "gemini-2.5-flash-preview-tts").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent"
    prompt = _build_gemini_tts_prompt(text, speaker, mood)

    # IMPORTANT: Do NOT pass systemInstruction (rejected by preview TTS models)
    # and do NOT set low temperature (causes silence/stalls on Gemini 2.5 TTS).
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": gemini_voice}
                }
            },
        },
    }
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }

    last_err: Optional[Exception] = None
    async with httpx.AsyncClient(timeout=90.0) as client:
        for attempt in range(4):
            try:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code == 429 or resp.status_code >= 500:
                    last_err = RuntimeError(f"Gemini TTS HTTP {resp.status_code}: {resp.text[:240]}")
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue
                if resp.status_code != 200:
                    raise RuntimeError(f"Gemini TTS HTTP {resp.status_code}: {resp.text[:300]}")

                data = resp.json()
                candidates = data.get("candidates") or []
                inline = None
                for cand in candidates:
                    for part in (cand.get("content") or {}).get("parts") or []:
                        if part.get("inlineData") and part["inlineData"].get("data"):
                            inline = part["inlineData"]
                            break
                    if inline:
                        break

                if not inline:
                    last_err = RuntimeError(f"Gemini TTS returned no audio data (attempt {attempt + 1})")
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue

                audio_bytes = base64.b64decode(inline["data"])
                mime_type = inline.get("mimeType") or "audio/L16;codec=pcm;rate=24000"
                await asyncio.to_thread(_convert_gemini_audio_to_mp3, audio_bytes, mime_type, out_path)
                if out_path.exists() and out_path.stat().st_size > 500:
                    return
                last_err = RuntimeError("Converted Gemini MP3 is unexpectedly small")
            except httpx.TimeoutException as e:
                last_err = e
                await asyncio.sleep(2.0 * (attempt + 1))
            except RuntimeError:
                raise
            except Exception as e:
                last_err = e
                await asyncio.sleep(2.0 * (attempt + 1))

    raise RuntimeError(f"Gemini TTS failed after retries: {last_err}")


async def synthesize_scene_audio(
    scene: SceneItem,
    host: HostConfig,
    provider: str = "edge",
    api_key: Optional[str] = None,
    gemini_model: str = "gemini-2.5-flash-preview-tts",
) -> tuple[Path, str, float]:
    """Synthesize (or load cached) voiceover MP3 for a single scene."""
    AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    dialogue = (scene.dialogue or "").strip()
    if not dialogue:
        out_path = AUDIO_CACHE_DIR / "silence_2s.mp3"
        if not out_path.exists():
            _make_silence_mp3(out_path, 2.0)
        return out_path, f"/outputs/audio_cache/{out_path.name}", 2.0

    mood = scene.mood or "cheeky"
    model_used = gemini_model if provider == "gemini" else ""
    key = _cache_key(provider, dialogue, host.voice, host.rate, host.pitch, mood=mood if provider == "gemini" else "", model=model_used)
    out_path = AUDIO_CACHE_DIR / f"vo_{key}.mp3"

    if not out_path.exists() or out_path.stat().st_size < 500:
        if provider == "gemini":
            resolved_key = (api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
            if not resolved_key:
                raise RuntimeError("กรุณาใส่ Gemini API Key หรือตั้งค่า GEMINI_API_KEY ก่อนใช้ Gemini TTS")
            await _synthesize_gemini(
                dialogue,
                host.voice,
                scene.speaker,
                mood,
                resolved_key,
                out_path,
                model=gemini_model,
            )
        elif provider == "openai" and api_key:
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
    gemini_model: str = "gemini-2.5-flash-preview-tts",
) -> list[dict]:
    """
    Synthesize voices for all scenes concurrently (max 2 for Gemini, 4 for Edge).
    Updates each scene's audioUrl, audioDuration, and exact synced duration in place.
    Returns metadata list with local file paths for FFmpeg mixing.
    """
    sem = asyncio.Semaphore(2 if provider == "gemini" else 4)
    total = len(project.scenes)
    completed = 0
    results: list[Optional[dict]] = [None] * total

    async def worker(idx: int, sc: SceneItem):
        nonlocal completed
        host = project.hosts.host_a if sc.speaker == "host_a" else project.hosts.host_b
        async with sem:
            path, url, vo_dur = await synthesize_scene_audio(
                sc,
                host,
                provider=provider,
                api_key=api_key,
                gemini_model=gemini_model,
            )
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
