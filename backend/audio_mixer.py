"""
Studio Audio Mixer using FFmpeg — engineered for short AND long-form (30–60+ min, 300+ scenes) videos.
Mixes:
1. Per-scene synthesized voiceovers padded to exact scene durations (0 ms drift)
2. Scene SFX cues placed at exact scene timestamps using chunked FFmpeg mixing (scales safely to 500+ scenes!)
3. Looped Background Music (BGM) with smooth fade-in/out and sidechaincompress Auto-Ducking under speech!
"""

import subprocess
from pathlib import Path
from typing import Optional

from .models import VideoProject

ROOT_DIR = Path(__file__).resolve().parent.parent
BGM_DIR = ROOT_DIR / "assets" / "bgm"
SFX_DIR = ROOT_DIR / "assets" / "sfx"
UPLOADS_DIR = ROOT_DIR / "outputs" / "uploads"


def resolve_bgm_path(track: str) -> Optional[Path]:
    if not track or track == "none":
        return None
    if track.startswith("custom:"):
        fname = track.split(":", 1)[1]
        p = UPLOADS_DIR / Path(fname).name
        return p if p.exists() else None
    p = BGM_DIR / f"{Path(track).stem}.wav"
    if p.exists():
        return p
    p_mp3 = BGM_DIR / f"{Path(track).stem}.mp3"
    return p_mp3 if p_mp3.exists() else None


def resolve_sfx_path(fx: str) -> Optional[Path]:
    if not fx or fx == "none":
        return None
    p = SFX_DIR / f"{Path(fx).stem}.wav"
    return p if p.exists() else None


def pick_mood_bgm_for_act(act: int, title: str = "") -> str:
    low = (title or "").lower()
    if act == 16 or "quiz" in low or "เฉลย" in low:
        return "quiz_gameshow"
    if act in (3, 10, 12, 13, 15) or "sextortion" in low or "ธงแดง" in low or "red flag" in low:
        return "cyber_tension"
    if act in (2, 4, 8, 14, 17):
        return "lofi_study"
    return "upbeat_indie"


def _build_auto_mood_bgm(project: VideoProject, scene_audio_meta: list[dict], work_dir: Path) -> Optional[Path]:
    """Build a seamless multi-mood BGM track that switches music smoothly by Act/Mood."""
    if not scene_audio_meta:
        return None

    # Group consecutive scenes sharing the same BGM track into contiguous spans
    spans: list[tuple[str, float]] = []
    for item in scene_audio_meta:
        idx = item["index"]
        sc = project.scenes[idx] if idx < len(project.scenes) else None
        track = pick_mood_bgm_for_act(sc.act if sc else 1, (sc.title or "") if sc else "")
        dur = float(item["scene_duration"])
        if spans and spans[-1][0] == track:
            spans[-1] = (track, spans[-1][1] + dur)
        else:
            spans.append((track, dur))

    part_files: list[Path] = []
    for s_idx, (track, dur) in enumerate(spans):
        src = resolve_bgm_path(track)
        if not src:
            continue
        out_part = work_dir / f"bgm_span_{s_idx:03d}.wav"
        fade_d = min(0.45, dur * 0.25)
        fade_out_st = max(0.0, dur - fade_d)
        subprocess.run(
            [
                "ffmpeg", "-y", "-stream_loop", "-1", "-i", str(src),
                "-af", f"aresample=44100,aformat=channel_layouts=stereo,atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,afade=t=in:st=0:d={fade_d:.3f},afade=t=out:st={fade_out_st:.3f}:d={fade_d:.3f}",
                "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(out_part),
            ],
            capture_output=True,
            check=True,
        )
        part_files.append(out_part)

    if not part_files:
        return None
    if len(part_files) == 1:
        return part_files[0]

    concat_txt = work_dir / "bgm_concat.txt"
    concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in part_files), encoding="utf-8")
    merged = work_dir / "bgm_auto_mood.wav"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt), "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2", str(merged)],
        capture_output=True,
        check=True,
    )
    return merged


def _mix_sfx_chunked(
    sfx_inputs: list[tuple[Path, int]],
    total_duration: float,
    work_dir: Path,
    chunk_size: int = 24,
) -> Optional[Path]:
    """Mix arbitrary numbers of SFX cues safely in small batches so 300+ scene (30+ min) renders never overflow FFmpeg."""
    if not sfx_inputs:
        return None

    batch_wavs: list[Path] = []
    for b_idx in range(0, len(sfx_inputs), chunk_size):
        chunk = sfx_inputs[b_idx : b_idx + chunk_size]
        batch_out = work_dir / f"sfx_batch_{b_idx // chunk_size:03d}.wav"
        cmd = ["ffmpeg", "-y", "-f", "lavfi", "-t", f"{total_duration:.3f}", "-i", "anullsrc=r=44100:cl=stereo"]
        filter_parts = ["[0:a]volume=0[base]"]
        mix_labels = ["[base]"]
        for i, (sfx_p, delay_ms) in enumerate(chunk, start=1):
            cmd.extend(["-i", str(sfx_p)])
            lbl = f"[s{i}]"
            filter_parts.append(
                f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.36,adelay={delay_ms}|{delay_ms}{lbl}"
            )
            mix_labels.append(lbl)
        filter_parts.append(
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:normalize=0,atrim=0:{total_duration:.3f}[sfxout]"
        )
        cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", "[sfxout]", "-ar", "44100", "-ac", "2", str(batch_out)])
        subprocess.run(cmd, capture_output=True, check=True)
        batch_wavs.append(batch_out)

    if len(batch_wavs) == 1:
        return batch_wavs[0]

    # Merge batch WAVs into one final SFX track
    sfx_final = work_dir / "sfx_mix.wav"
    cmd = ["ffmpeg", "-y"]
    labels = []
    for i, bw in enumerate(batch_wavs):
        cmd.extend(["-i", str(bw)])
        labels.append(f"[{i}:a]")
    cmd.extend([
        "-filter_complex",
        f"{''.join(labels)}amix=inputs={len(labels)}:duration=first:normalize=0[out]",
        "-map", "[out]", "-ar", "44100", "-ac", "2", str(sfx_final),
    ])
    subprocess.run(cmd, capture_output=True, check=True)
    return sfx_final


def build_master_audio(
    project: VideoProject,
    scene_audio_meta: list[dict],
    out_wav: Path,
    work_dir: Path,
) -> tuple[Path, float]:
    """
    Build synchronized master audio mix (44.1kHz stereo WAV) and return (out_wav, total_duration_sec).
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    vo_track = work_dir / "vo_concat.wav"

    # Step 1: Pad each scene VO to exact scene_duration and concatenate seamlessly
    padded_files: list[Path] = []
    timestamps: list[float] = []
    cursor = 0.0

    for item in scene_audio_meta:
        timestamps.append(cursor)
        sc_dur = float(item["scene_duration"])
        src = Path(item["audio_path"])
        padded = work_dir / f"seg_{item['index']:04d}.wav"
        lead_ms = 80 if item["index"] > 0 else 60
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", str(src),
                "-af", f"adelay={lead_ms}|{lead_ms},aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:{sc_dur:.3f}",
                "-ar", "44100", "-ac", "2", str(padded),
            ],
            capture_output=True,
            check=True,
        )
        padded_files.append(padded)
        cursor += sc_dur

    total_duration = round(cursor, 3)

    concat_list = work_dir / "concat.txt"
    concat_list.write_text(
        "\n".join(f"file '{p.as_posix()}'" for p in padded_files),
        encoding="utf-8",
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list),
            "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2", str(vo_track),
        ],
        capture_output=True,
        check=True,
    )

    # Step 2: Optional SFX mix track (chunked so 300+ scenes work reliably!)
    sfx_track: Optional[Path] = None
    if project.sfxEnabled:
        sfx_inputs: list[tuple[Path, int]] = []
        prev_act = None
        for idx, item in enumerate(scene_audio_meta):
            sc = project.scenes[idx] if idx < len(project.scenes) else None
            fx_name = item.get("fx", "")
            # Auto-enhance Quiz Show & Act Title Bumper cues
            if sc:
                t_up = (sc.title or "").upper()
                if "QUIZ #" in t_up:
                    fx_name = "countdown"
                elif "เฉลย #" in (sc.title or ""):
                    fx_name = "fanfare"
                elif prev_act is not None and sc.act != prev_act and fx_name in ("", "none", "pop", "whoosh"):
                    fx_name = "fanfare"
                prev_act = sc.act
            sfx_p = resolve_sfx_path(fx_name)
            if sfx_p:
                delay_ms = max(0, int(round(timestamps[idx] * 1000)))
                sfx_inputs.append((sfx_p, delay_ms))
        sfx_track = _mix_sfx_chunked(sfx_inputs, total_duration, work_dir)

    # Step 3: Mix VO + SFX + BGM (with Dynamic Auto-Mood BGM + Sidechain Auto-Ducking!)
    bgm_track_id = project.bgm.track if project.bgm else "none"
    is_auto_mood = bgm_track_id == "auto_mood"
    bgm_path = (
        _build_auto_mood_bgm(project, scene_audio_meta, work_dir)
        if is_auto_mood
        else resolve_bgm_path(bgm_track_id)
    )
    bgm_vol = max(0.0, min(1.0, float(project.bgm.volume if project.bgm else 0.22)))
    fade_out_start = max(0.0, total_duration - 1.6)

    cmd = ["ffmpeg", "-y", "-i", str(vo_track)]
    filters = []
    filters.append("[0:a]highpass=f=80,acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120,volume=1.15[vo_clean]")

    input_idx = 1
    mix_inputs = []

    if bgm_path and bgm_vol > 0.005:
        if is_auto_mood:
            cmd.extend(["-i", str(bgm_path)])
        else:
            cmd.extend(["-stream_loop", "-1", "-i", str(bgm_path)])
        bgm_idx = input_idx
        input_idx += 1
        bgm_base_gain = bgm_vol * 0.85
        filters.append(
            f"[{bgm_idx}:a]aresample=44100,aformat=channel_layouts=stereo,"
            f"atrim=0:{total_duration:.3f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.3f}:d=1.5,"
            f"volume={bgm_base_gain:.3f}[bgm_raw]"
        )
        if project.bgm.ducking:
            filters.append("[vo_clean]asplit=2[vo_main][vo_sc]")
            filters.append(
                "[bgm_raw][vo_sc]sidechaincompress=threshold=0.03:ratio=3.5:attack=30:release=320:makeup=1[bgm_ducked]"
            )
            mix_inputs.extend(["[vo_main]", "[bgm_ducked]"])
        else:
            mix_inputs.extend(["[vo_clean]", "[bgm_raw]"])
    else:
        mix_inputs.append("[vo_clean]")

    if sfx_track and sfx_track.exists():
        cmd.extend(["-i", str(sfx_track)])
        sfx_idx = input_idx
        input_idx += 1
        mix_inputs.append(f"[{sfx_idx}:a]")

    if len(mix_inputs) == 1:
        filters.append(f"{mix_inputs[0]}alimiter=limit=0.95[master]")
    else:
        filters.append(
            f"{''.join(mix_inputs)}amix=inputs={len(mix_inputs)}:duration=first:normalize=0,alimiter=limit=0.95[master]"
        )

    cmd.extend([
        "-filter_complex", ";".join(filters),
        "-map", "[master]",
        "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
        str(out_wav),
    ])
    subprocess.run(cmd, capture_output=True, check=True)
    return out_wav, total_duration
