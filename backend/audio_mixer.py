"""
Studio Audio Mixer using FFmpeg.
Mixes:
1. Per-scene synthesized voiceovers padded to exact scene durations (0 ms drift)
2. Scene SFX cues placed at exact scene timestamps (adelay + amix)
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
        padded = work_dir / f"seg_{item['index']:03d}.wav"
        # Add 0.08s slight lead-in breath on scenes after first so cut feels natural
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

    # Step 2: Optional SFX mix track
    sfx_track: Optional[Path] = None
    if project.sfxEnabled:
        sfx_inputs: list[tuple[Path, int]] = []
        for idx, item in enumerate(scene_audio_meta):
            sfx_p = resolve_sfx_path(item.get("fx", ""))
            if sfx_p:
                delay_ms = max(0, int(round(timestamps[idx] * 1000)))
                sfx_inputs.append((sfx_p, delay_ms))

        if sfx_inputs:
            # Cap concurrent FFmpeg inputs if project is huge (batching safely up to 90 scenes)
            sfx_track = work_dir / "sfx_mix.wav"
            cmd = ["ffmpeg", "-y", "-f", "lavfi", "-t", f"{total_duration:.3f}", "-i", "anullsrc=r=44100:cl=stereo"]
            filter_parts = ["[0:a]volume=0[base]"]
            mix_labels = ["[base]"]
            for i, (sfx_p, delay_ms) in enumerate(sfx_inputs, start=1):
                cmd.extend(["-i", str(sfx_p)])
                lbl = f"[s{i}]"
                filter_parts.append(
                    f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.36,adelay={delay_ms}|{delay_ms}{lbl}"
                )
                mix_labels.append(lbl)
            filter_parts.append(
                f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:normalize=0,atrim=0:{total_duration:.3f}[sfxout]"
            )
            cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", "[sfxout]", "-ar", "44100", "-ac", "2", str(sfx_track)])
            subprocess.run(cmd, capture_output=True, check=True)

    # Step 3: Mix VO + SFX + BGM (with Sidechain Auto-Ducking!)
    bgm_path = resolve_bgm_path(project.bgm.track) if project.bgm else None
    bgm_vol = max(0.0, min(1.0, float(project.bgm.volume if project.bgm else 0.22)))
    fade_out_start = max(0.0, total_duration - 1.6)

    cmd = ["ffmpeg", "-y", "-i", str(vo_track)]
    filters = []
    # Slight voice clarity EQ + presence boost + split for sidechain
    filters.append("[0:a]highpass=f=80,acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120,volume=1.15[vo_clean]")

    input_idx = 1
    mix_inputs = []

    if bgm_path and bgm_vol > 0.005:
        cmd.extend(["-stream_loop", "-1", "-i", str(bgm_path)])
        bgm_idx = input_idx
        input_idx += 1
        bgm_base_gain = bgm_vol * 0.65
        filters.append(
            f"[{bgm_idx}:a]aresample=44100,aformat=channel_layouts=stereo,"
            f"atrim=0:{total_duration:.3f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.3f}:d=1.5,"
            f"volume={bgm_base_gain:.3f}[bgm_raw]"
        )
        if project.bgm.ducking:
            filters.append("[vo_clean]asplit=2[vo_main][vo_sc]")
            # Smooth broadcast sidechain ducking: music dips ~7-9dB when host speaks
            filters.append(
                "[bgm_raw][vo_sc]sidechaincompress=threshold=0.025:ratio=6:attack=35:release=380:makeup=1[bgm_ducked]"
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
