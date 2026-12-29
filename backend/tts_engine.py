"""
Thai Neural TTS Engine for Lemon-Cut Studio.
Supports:
- Microsoft Edge Neural TTS (FREE, zero API key):
  - Two distinct teenage boy profiles (`th-TH-NiwatNeural#boy1`, `th-TH-NiwatNeural#boy2`)
    with mood-reactive rate/pitch prosody + FFmpeg vocal-timbre separation
  - Standard single voices (Niwat, Premwadee, Andrew, Ava)
- Google Gemini Native TTS (`gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`, fallback `gemini-2.5-flash-preview-tts`)
  with expressive Thai Director's Notes tailored for two teenage boys arguing/bantering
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
    {"id": "th-TH-NiwatNeural#boy1", "label": "เด็กชาย 1 • ตัวเอก (วัยรุ่นสดใส ขี้โวยวาย • Edge ฟรี)", "gender": "male", "lang": "th", "provider": "edge"},
    {"id": "th-TH-NiwatNeural#boy2", "label": "เด็กชาย 2 • ไอ้จืด (วัยรุ่นห้าว/นิ่ง ตบมุกกวน • Edge ฟรี)", "gender": "male", "lang": "th", "provider": "edge"},
    {"id": "th-TH-NiwatNeural", "label": "นิวัฒน์ (ชาย • ปกติไม่แต่งโทน)", "gender": "male", "lang": "th", "provider": "edge"},
    {"id": "th-TH-PremwadeeNeural", "label": "เปรมวดี (หญิง • ตัวเลือกเสริม)", "gender": "female", "lang": "th", "provider": "edge"},
    {"id": "en-US-AndrewNeural", "label": "Andrew (English • Male Podcast)", "gender": "male", "lang": "en", "provider": "edge"},
    {"id": "en-US-AvaNeural", "label": "Ava (English • Female Podcast)", "gender": "female", "lang": "en", "provider": "edge"},
    {"id": "Puck", "label": "Gemini • Puck (เด็กชาย 1 — ขี้โวยวาย ปากไว ตลก เถียงมันส์)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Charon", "label": "Gemini • Charon (เด็กชาย 2 — วัยรุ่นหน้านิ่ง กวนๆ ตบมุกสวน)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Fenrir", "label": "Gemini • Fenrir (เด็กชายวัยรุ่นห้าว เถียงดุเดือด)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Orus", "label": "Gemini • Orus (เด็กชายเสียงนิ่ง จริงจัง)", "gender": "male", "lang": "th", "provider": "gemini"},
    {"id": "Kore", "label": "Gemini • Kore (ชัด กระชับ ฟังง่าย)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Aoede", "label": "Gemini • Aoede (นุ่ม ลื่น เหมาะเล่าเรื่องยาว)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Zephyr", "label": "Gemini • Zephyr (สดใส พลังบวก)", "gender": "female", "lang": "th", "provider": "gemini"},
    {"id": "Leda", "label": "Gemini • Leda (วัยรุ่น เป็นกันเอง)", "gender": "female", "lang": "th", "provider": "gemini"},
]

# Mood-reactive (rate, pitch) prosody for the two distinct teenage boy Edge profiles
EDGE_MOOD_PROSODY = {
    "boy1": {
        "shock": ("+14%", "+12Hz"),
        "panic": ("+20%", "+14Hz"),
        "cheeky": ("+10%", "+8Hz"),
        "sparkle": ("+8%", "+8Hz"),
        "serious": ("+4%", "+2Hz"),
        "dry": ("+4%", "+2Hz"),
        "deadpan": ("+0%", "+0Hz"),
        "tired": ("-4%", "-2Hz"),
        "sketch_bw": ("+2%", "+4Hz"),
    },
    "boy2": {
        "deadpan": ("+0%", "-6Hz"),
        "dry": ("+2%", "-5Hz"),
        "cheeky": ("+8%", "-2Hz"),
        "shock": ("+12%", "+2Hz"),
        "panic": ("+16%", "+4Hz"),
        "serious": ("+0%", "-6Hz"),
        "sparkle": ("+6%", "-2Hz"),
        "tired": ("-4%", "-8Hz"),
        "sketch_bw": ("+0%", "-5Hz"),
    },
}

EDGE_BOY_FFMPEG_FILTERS = {
    # Brighter, more youthful teen-boy vocal tract (+7%), preserving natural duration via 1/1.07 atempo
    "boy1": "aresample=24000,asetrate=25680,aresample=24000,atempo=0.9346,highshelf=f=3200:g=2.5,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB",
    # Slightly deeper/drier teen-boy friend (-8%), preserving natural duration via 1/0.92 atempo
    "boy2": "aresample=24000,asetrate=22080,aresample=24000,atempo=1.0870,bass=g=3:f=180,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB",
}

MOOD_DIRECTOR_NOTES = {
    "shock": "เด็กหนุ่มไทยอายุ 15-16 ตกใจสุดขีด เสียงแหลมพุ่งขึ้น จังหวะพูดรัวกระชับเหมือนกำลังเถียงกับเพื่อนสนิทแล้วเจอเรื่องช็อก!",
    "panic": "เด็กหนุ่มไทยลนลาน โวยวายแบบตลกๆ พูดเร็วสะดุ้ง เหมือนกำลังแก้ตัวหรือเถียงเพื่อนข้างโต๊ะแบบเอาเป็นเอาตาย",
    "cheeky": "เด็กชายวัยรุ่นกวนๆ ปากไว ยิ้มเยาะนิดๆ ในน้ำเสียง แซวเพื่อนแล้วเน้นจังหวะตบมุกให้แสบๆ คันๆ เหมือนเด็กผู้ชายคุยกันจริง",
    "serious": "เด็กชายวัยรุ่นเปลี่ยนโหมดมาพูดจริงจัง ชัดถ้อยชัดคำ น่าเชื่อถือ แต่ยังคงความเป็นเพื่อนผู้ชายคุยกัน ไม่ใช่ผู้ประกาศข่าว",
    "sparkle": "เด็กหนุ่มไทยเสียงสดใส ตื่นเต้น พลังบวก เฮฮาเหมือนเชียร์เพื่อนและสรุปของดีให้ฟังอย่างเป็นกันเอง",
    "deadpan": "เด็กชายวัยรุ่นสายหน้านิ่ง พูดเรียบๆ กวนประสาท เสียงต่ำลงนิดหน่อย ตบมุกสวนเพื่อนแบบไม่กะพริบตา",
    "dry": "เด็กหนุ่มเซ็งเบาๆ แห้งๆ ประชดเพื่อนหน้าตาย น้ำเสียงเหมือนถอนหายใจแล้วสวนกลับสั้นๆ คมๆ",
    "tired": "เด็กชายวัยรุ่นเหนื่อยใจ ถอนหายใจแบบปลงๆ พูดช้าลงนิดหน่อยเหมือนเพิ่งเถียงกับเพื่อนจนหมดแรง",
    "sketch_bw": "เด็กหนุ่มเล่าเรื่องดราม่าสุดเว่อร์แบบลุ้นระทึก โอเวอร์แอคติ้งนิดๆ สไตล์เล่าเรื่องขำๆ ให้เพื่อนผู้ชายฟัง",
}


def _build_gemini_tts_prompt(text: str, speaker: str, mood: str) -> str:
    persona = (
        "เด็กชายวัยรุ่นไทยอายุ 15-16 ปี (ผู้ชายเท่านั้น ห้ามใช้เสียงผู้หญิง) สายกวนหน้านิ่ง ชอบเถียงกลับและตบมุกสวนเพื่อนสนิทแบบธรรมชาติ ห้ามอ่านราบเรียบเหมือนหุ่นยนต์หรือผู้ประกาศข่าว"
        if speaker == "host_b"
        else "เด็กชายวัยรุ่นไทยอายุ 15-16 ปี (ผู้ชายเท่านั้น ห้ามใช้เสียงผู้หญิง) สายขี้โวยวาย ปากไว เอนเนอร์จี้สูง เหมือนกำลังเถียงและเม้าท์เรื่องมันส์ๆ กับเพื่อนผู้ชายข้างโต๊ะ ห้ามอ่านราบเรียบ"
    )
    mood_note = MOOD_DIRECTOR_NOTES.get(
        mood,
        "เด็กชายวัยรุ่น 2 คนกำลังเถียงกันและตบมุกกันอย่างสนุกสนาน เป็นธรรมชาติเหมือนคนจริง",
    )
    return (
        "คำแนะนำการแสดง (ห้ามอ่านออกเสียงส่วนนี้): "
        f"บทบาทของคุณคือ{persona} "
        f"อารมณ์ฉากนี้คือ: {mood_note} "
        "จงออกเสียงอ่านเฉพาะประโยคบทพูดภาษาไทยด้านล่างให้สมจริง เต็มอารมณ์ เหมือนเด็กผู้ชาย 2 คนเถียงกันจริงๆ:\n\n"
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


def _parse_edge_profile(voice: str) -> tuple[str, Optional[str]]:
    raw = (voice or "th-TH-NiwatNeural#boy1").strip()
    if "#" in raw:
        base, profile = raw.split("#", 1)
        return base.strip() or "th-TH-NiwatNeural", profile.strip() or None
    return raw, None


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


def _apply_ffmpeg_boy_filter(src_mp3: Path, out_mp3: Path, profile: str):
    af = EDGE_BOY_FFMPEG_FILTERS[profile]
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run(
        [
            "ffmpeg", "-y",
            "-i", str(src_mp3),
            "-af", af,
            "-c:a", "libmp3lame",
            "-b:a", "64k",
            str(out_mp3),
        ],
        capture_output=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"FFmpeg {profile} timbre filter failed: {proc.stderr.decode('utf-8', errors='ignore')[:400]}"
        )


async def _synthesize_edge(
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    out_path: Path,
    mood: str = "cheeky",
    speaker: str = "host_a",
):
    base_voice, profile = _parse_edge_profile(voice)
    if profile in EDGE_MOOD_PROSODY:
        eff_rate, eff_pitch = EDGE_MOOD_PROSODY[profile].get(
            mood,
            EDGE_MOOD_PROSODY[profile]["cheeky"],
        )
    else:
        eff_rate = rate or "+0%"
        eff_pitch = pitch or "+0Hz"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    if profile in EDGE_BOY_FFMPEG_FILTERS:
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
            tmp_mp3 = Path(tf.name)
        try:
            communicate = edge_tts.Communicate(
                text=text,
                voice=base_voice,
                rate=eff_rate,
                pitch=eff_pitch,
            )
            await communicate.save(str(tmp_mp3))
            if not tmp_mp3.exists() or tmp_mp3.stat().st_size < 400:
                raise RuntimeError("Raw Edge TTS output is empty or too small")
            await asyncio.to_thread(_apply_ffmpeg_boy_filter, tmp_mp3, out_path, profile)
        finally:
            try:
                tmp_mp3.unlink(missing_ok=True)
            except Exception:
                pass
    else:
        communicate = edge_tts.Communicate(
            text=text,
            voice=base_voice,
            rate=eff_rate,
            pitch=eff_pitch,
        )
        await communicate.save(str(out_path))


async def _synthesize_openai(text: str, voice: str, api_key: str, out_path: Path):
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
    model: str = "gemini-3.8-flash-tts",
):
    """Synthesize expressive Thai teenage-boy speech using Gemini Native TTS REST API."""
    gemini_voice = voice if voice in GEMINI_VOICES else ("Charon" if speaker == "host_b" else "Puck")
    requested = (model or "gemini-3.8-flash-tts").strip()
    candidates_models = []
    for m in (requested, "gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"):
        if m and m not in candidates_models:
            candidates_models.append(m)

    prompt = _build_gemini_tts_prompt(text, speaker, mood)

    # IMPORTANT: Do NOT pass systemInstruction (rejected by TTS preview models)
    # and do NOT set low temperature (causes silence/stalls on Gemini TTS).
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
        for model_id in candidates_models:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent"
            model_not_found = False
            for attempt in range(4):
                try:
                    resp = await client.post(url, headers=headers, json=payload)
                    if resp.status_code == 404:
                        last_err = RuntimeError(f"Gemini TTS model {model_id} not found (HTTP 404)")
                        model_not_found = True
                        break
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
            if not model_not_found:
                break

    raise RuntimeError(f"Gemini TTS failed after retries: {last_err}")


async def synthesize_scene_audio(
    scene: SceneItem,
    host: HostConfig,
    provider: str = "edge",
    api_key: Optional[str] = None,
    gemini_model: str = "gemini-3.8-flash-tts",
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
    _, profile = _parse_edge_profile(host.voice)
    use_mood_in_key = provider == "gemini" or profile in EDGE_MOOD_PROSODY
    model_used = gemini_model if provider == "gemini" else ""
    key = _cache_key(
        provider,
        dialogue,
        host.voice,
        host.rate,
        host.pitch,
        mood=mood if use_mood_in_key else "",
        model=model_used,
    )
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
            last_err = None
            for attempt in range(3):
                try:
                    await _synthesize_edge(
                        dialogue,
                        host.voice,
                        host.rate,
                        host.pitch,
                        out_path,
                        mood=mood,
                        speaker=scene.speaker,
                    )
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
    gemini_model: str = "gemini-3.8-flash-tts",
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
