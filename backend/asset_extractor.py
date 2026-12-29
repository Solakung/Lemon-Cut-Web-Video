"""
Asset Extractor & Procedural Audio Generator for Lemon-Cut Studio.
1. Extracts embedded Crayon Chibi PNG sprites & original 9-act template from legacy index.html.
2. Generates high-quality royalty-free BGM loops (.wav) and SFX clips (.wav) for FFmpeg mixing.
"""

import base64
import json
import math
import os
import random
import re
import struct
import wave
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LEGACY_HTML = ROOT_DIR / "legacy.html"
SPRITES_DIR = ROOT_DIR / "assets" / "sprites"
BGM_DIR = ROOT_DIR / "assets" / "bgm"
SFX_DIR = ROOT_DIR / "assets" / "sfx"
TEMPLATES_DIR = ROOT_DIR / "templates"


def write_wav(path: Path, samples: list[float], sample_rate: int = 44100, channels: int = 1):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Normalize softly to prevent clipping
    peak = max((abs(s) for s in samples), default=1.0)
    scale = 0.92 / peak if peak > 0.92 else 1.0
    pcm = bytearray()
    for s in samples:
        v = max(-1.0, min(1.0, s * scale))
        pcm.extend(struct.pack("<h", int(v * 32767)))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)


def write_wav_stereo(path: Path, left: list[float], right: list[float], sr: int = 44100):
    """Write normalized 2-channel 16-bit PCM stereo WAV."""
    path.parent.mkdir(parents=True, exist_ok=True)
    n = min(len(left), len(right))
    peak = max((max(abs(left[i]), abs(right[i])) for i in range(n)), default=1.0)
    scale = 0.82 / peak if peak > 1e-6 else 1.0
    pcm = bytearray(n * 4)
    for i in range(n):
        lv = max(-1.0, min(1.0, left[i] * scale))
        rv = max(-1.0, min(1.0, right[i] * scale))
        struct.pack_into("<hh", pcm, i * 4, int(lv * 32767), int(rv * 32767))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm)


def extract_sprites_and_template():
    SPRITES_DIR.mkdir(parents=True, exist_ok=True)
    TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)

    if not LEGACY_HTML.exists():
        print("Legacy index.html not found, skipping sprite extraction.")
        return

    text = LEGACY_HTML.read_text(encoding="utf-8", errors="replace")

    # 1. Extract CHIBI_SOURCES PNGs
    sprite_pattern = re.compile(r'([a-zA-Z0-9_]+):\s*"data:image/png;base64,([A-Za-z0-9+/=]+)"')
    extracted = []
    for match in sprite_pattern.finditer(text):
        key, b64_data = match.group(1), match.group(2)
        out_path = SPRITES_DIR / f"{key}.png"
        if not out_path.exists():
            out_path.write_bytes(base64.b64decode(b64_data))
        extracted.append(key)
    print(f"Extracted {len(extracted)} crayon chibi sprites to {SPRITES_DIR}")

    # 2. Extract ACTS, SCENES, SCENE_INFO_DECK to templates/lemon_cut_hiv_9acts.json
    template_path = TEMPLATES_DIR / "lemon_cut_hiv_9acts.json"
    if not template_path.exists():
        acts_match = re.search(r"const ACTS = (\[[\s\S]*?\]);", text)
        scenes_match = re.search(r"const SCENES = (\[[\s\S]*?\]);", text)
        info_match = re.search(r"const SCENE_INFO_DECK = (\[[\s\S]*?\]);", text)
        if acts_match and scenes_match and info_match:
            # Parse JS object literals safely via node
            import subprocess
            js_code = f"""
            const ACTS = {acts_match.group(1)};
            const SCENES = {scenes_match.group(1)};
            const SCENE_INFO_DECK = {info_match.group(1)};
            const scenes = SCENES.map((sc, i) => {{
              const info = SCENE_INFO_DECK[i] || {{}};
              const actObj = ACTS.find(a => a.id === sc.act) || {{ code: 'องก์ ' + sc.act, short: '' }};
              return {{
                id: 'scene_' + String(i + 1).padStart(3, '0'),
                act: sc.act,
                chapter: actObj.code + (actObj.short ? ': ' + actObj.short : ''),
                speaker: sc.sp === 'ไอ้จืด' ? 'host_b' : 'host_a',
                speakerName: sc.sp,
                dialogue: sc.dialogue,
                title: info.title || sc.popText || actObj.short,
                bullets: info.bullets || [],
                popText: sc.popText || '',
                keyStat: '',
                mood: sc.mood || 'cheeky',
                cam: sc.cam || 'bounce',
                fx: sc.fx || 'pop',
                prop: info.key || 'prop_shield',
                bg: sc.bg || '#1e293b',
                bg2: sc.bg2 || '#0f172a',
                layout: 'split',
                duration: sc.dur || 3.2
              }};
            }});
            console.log(JSON.stringify({{
              title: 'คู่มือเอาตัวรอดเรื่องเพศ & HIV (ฉบับ ม.1–ม.2)',
              subtitle: 'Lemon-Cut 9 องก์ 85 ฉาก • อนามัยเจริญพันธุ์ • HIV • การวางแผนครอบครัว',
              theme: 'storytime',
              hosts: {{
                host_a: {{ name: 'ตัวเอก', role: 'ผู้เล่าเรื่อง', voice: 'th-TH-NiwatNeural', rate: '+6%', pitch: '+2Hz', color: '#FFE135' }},
                host_b: {{ name: 'ไอ้จืด', role: 'สายตบมุก', voice: 'th-TH-PremwadeeNeural', rate: '+0%', pitch: '-2Hz', color: '#2DD4BF' }}
              }},
              bgm: {{ track: 'upbeat_indie', volume: 0.22, ducking: true }},
              sfxEnabled: true,
              subtitlesEnabled: true,
              scenes
            }}, null, 2));
            """
            res = subprocess.run(["node", "-e", js_code], capture_output=True, text=True, check=True)
            template_path.write_text(res.stdout, encoding="utf-8")
            print(f"Saved legacy 9-act template to {template_path}")


def generate_sfx_pack():
    """Generate crisp procedural WAV SFX matching all scene fx keys plus whoosh."""
    SFX_DIR.mkdir(parents=True, exist_ok=True)
    sr = 44100

    def save_if_missing(name: str, fn):
        p = SFX_DIR / f"{name}.wav"
        if not p.exists():
            write_wav(p, fn(), sr)

    # 1. boom (Vine boom)
    def make_boom():
        n = int(sr * 0.55)
        out = []
        phase = 0.0
        for i in range(n):
            t = i / sr
            freq = 145.0 * ((32.0 / 145.0) ** min(1.0, t / 0.45))
            phase += 2 * math.pi * freq / sr
            env = math.exp(-t * 6.5) * min(1.0, t / 0.008)
            val = (math.sin(phase) * 0.8 + math.sin(phase * 2) * 0.2) * env
            out.append(val * 0.85)
        return out

    # 2. pop
    def make_pop():
        n = int(sr * 0.14)
        out = []
        phase = 0.0
        for i in range(n):
            t = i / sr
            freq = 310.0 * ((790.0 / 310.0) ** min(1.0, t / 0.09))
            phase += 2 * math.pi * freq / sr
            env = math.exp(-t * 28.0) * min(1.0, t / 0.005)
            out.append(math.sin(phase) * env * 0.65)
        return out

    # 3. chime (warm major triad arpeggio)
    def make_chime():
        n = int(sr * 0.55)
        out = [0.0] * n
        freqs = [523.25, 659.25, 783.99, 1046.5]
        for idx, freq in enumerate(freqs):
            start = int(idx * 0.055 * sr)
            for i in range(start, n):
                t = (i - start) / sr
                env = math.exp(-t * 8.0) * min(1.0, t / 0.006)
                out[i] += (math.sin(2 * math.pi * freq * t) * 0.7 + math.sin(4 * math.pi * freq * t) * 0.15) * env * 0.28
        return out

    # 4. whoosh (NotebookLM smooth slide transition)
    def make_whoosh():
        n = int(sr * 0.34)
        out = []
        rng = random.Random(42)
        lp = 0.0
        for i in range(n):
            t = i / sr
            noise = rng.uniform(-1.0, 1.0)
            # Sweeping low-pass alpha
            cutoff = 0.02 + 0.18 * math.sin(math.pi * (t / 0.34))
            lp = lp + cutoff * (noise - lp)
            env = math.sin(math.pi * (t / 0.34)) ** 1.6
            out.append(lp * env * 0.55)
        return out

    # 5. rimshot (ba-dum-tss)
    def make_rimshot():
        n = int(sr * 0.60)
        out = [0.0] * n
        rng = random.Random(7)
        for idx, f0 in enumerate([165.0, 115.0]):
            start = int(idx * 0.13 * sr)
            phase = 0.0
            for i in range(start, min(n, start + int(0.14 * sr))):
                t = (i - start) / sr
                freq = f0 * ((52.0 / f0) ** min(1.0, t / 0.12))
                phase += 2 * math.pi * freq / sr
                env = math.exp(-t * 22.0)
                out[i] += math.sin(phase) * env * 0.7
        c_start = int(0.27 * sr)
        prev = 0.0
        for i in range(c_start, n):
            t = (i - c_start) / sr
            noise = rng.uniform(-1.0, 1.0)
            hp = noise - prev * 0.85
            prev = noise
            env = math.exp(-t * 10.0)
            out[i] += hp * env * 0.32
        return out

    # 6. cricket
    def make_cricket():
        n = int(sr * 0.75)
        out = [0.0] * n
        for c in range(3):
            start = int(c * 0.23 * sr)
            for i in range(start, min(n, start + int(0.13 * sr))):
                t = (i - start) / sr
                mod = 0.5 + 0.5 * math.sin(2 * math.pi * 42 * t)
                env = math.exp(-t * 16.0) * mod
                out[i] += math.sin(2 * math.pi * 4150 * t) * env * 0.22
        return out

    # 7. scratch / slap
    def make_scratch(freq_hi=1500.0):
        n = int(sr * 0.22)
        out = []
        rng = random.Random(19)
        lp = 0.0
        for i in range(n):
            t = i / sr
            noise = rng.uniform(-1.0, 1.0)
            alpha = max(0.03, (freq_hi / 8000.0) * (1.0 - t / 0.22))
            lp += alpha * (noise - lp)
            env = math.exp(-t * 16.0)
            out.append(lp * env * 0.8)
        return out

    # 8. siren / alarm
    def make_siren(base=680.0, top=960.0):
        n = int(sr * 0.42)
        out = []
        phase = 0.0
        for i in range(n):
            t = i / sr
            freq = base + (top - base) * (0.5 - 0.5 * math.cos(2 * math.pi * t / 0.21))
            phase += 2 * math.pi * freq / sr
            env = math.exp(-t * 3.5) * min(1.0, t / 0.01)
            out.append(math.sin(phase) * env * 0.35)
        return out

    # 9. rpg (8-bit level up)
    def make_rpg():
        n = int(sr * 0.32)
        out = [0.0] * n
        for idx, f in enumerate([440.0, 554.37, 659.25, 880.0]):
            start = int(idx * 0.06 * sr)
            for i in range(start, min(n, start + int(0.08 * sr))):
                t = (i - start) / sr
                sq = 1.0 if math.sin(2 * math.pi * f * t) >= 0 else -1.0
                env = math.exp(-t * 14.0)
                out[i] += sq * env * 0.22
        return out

    # 10. tbc (dramatic chord)
    def make_tbc():
        n = int(sr * 0.90)
        out = [0.0] * n
        for f in [220.0, 277.18, 329.63, 440.0]:
            for i in range(n):
                t = i / sr
                env = math.exp(-t * 3.2) * min(1.0, t / 0.015)
                out[i] += (math.sin(2 * math.pi * f * t) * 0.7 + math.sin(4 * math.pi * f * t) * 0.25) * env * 0.22
        return out

    # 11. countdown (Quiz Show tick-tock)
    def make_countdown():
        n = int(sr * 1.1)
        out = [0.0] * n
        for idx, freq in enumerate([880.0, 880.0, 1174.66]):
            start = int(idx * 0.34 * sr)
            for i in range(start, min(n, start + int(0.10 * sr))):
                t = (i - start) / sr
                env = math.exp(-t * 32.0) * min(1.0, t / 0.004)
                out[i] += math.sin(2 * math.pi * freq * t) * env * 0.45
        return out

    # 12. fanfare (Celebratory Quiz answer / Act Bumper chime)
    def make_fanfare():
        n = int(sr * 0.72)
        out = [0.0] * n
        notes = [(523.25, 0.0), (659.25, 0.07), (783.99, 0.14), (1046.5, 0.22)]
        for freq, onset in notes:
            start = int(onset * sr)
            for i in range(start, n):
                t = (i - start) / sr
                env = math.exp(-t * 5.2) * min(1.0, t / 0.008)
                val = math.sin(2 * math.pi * freq * t) * 0.65 + math.sin(4 * math.pi * freq * t) * 0.22
                out[i] += val * env * 0.32
        return out

    save_if_missing("boom", make_boom)
    save_if_missing("pop", make_pop)
    save_if_missing("chime", make_chime)
    save_if_missing("whoosh", make_whoosh)
    save_if_missing("rimshot", make_rimshot)
    save_if_missing("cricket", make_cricket)
    save_if_missing("scratch", lambda: make_scratch(1600.0))
    save_if_missing("slap", lambda: make_scratch(950.0))
    save_if_missing("siren", lambda: make_siren(680.0, 960.0))
    save_if_missing("alarm", lambda: make_siren(880.0, 620.0))
    save_if_missing("rpg", make_rpg)
    save_if_missing("tbc", make_tbc)
    save_if_missing("countdown", make_countdown)
    save_if_missing("fanfare", make_fanfare)
    print(f"Generated SFX pack in {SFX_DIR}")


def _synth_bgm_loop(path: Path, chords: list[list[float]], bpm: float, style: str, force: bool = False):
    """Synthesize a lush, warm, seamlessly loopable 4-bar stereo 44.1kHz instrumental BGM track."""
    if path.exists() and not force:
        return
    sr = 44100
    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4.0
    total_bars = len(chords)
    total_sec = bar_sec * total_bars
    n = int(sr * total_sec)
    left = [0.0] * n
    right = [0.0] * n
    seed_map = {"lofi": 101, "upbeat": 202, "calm": 303, "quiz": 404, "cyber": 505}
    rng = random.Random(seed_map.get(style, 777))

    def add_stereo(idx: int, val: float, pan: float = 0.0):
        # pan in [-1.0 (L), 1.0 (R)] using equal-power law
        p = max(-1.0, min(1.0, pan))
        theta = (p + 1.0) * (math.pi * 0.25)
        left[idx] += val * math.cos(theta)
        right[idx] += val * math.sin(theta)

    # 1. Stereo Electric Piano / Warm Pad Chords
    if style == "upbeat":
        chord_hits = [(0.0, 0.9), (1.5, 0.65), (2.5, 0.75)]
    elif style == "quiz":
        chord_hits = [(0.0, 0.75), (1.0, 0.6), (2.0, 0.75), (3.0, 0.6)]
    elif style == "cyber":
        chord_hits = [(0.0, 1.0), (2.0, 0.7)]
    elif style == "lofi":
        chord_hits = [(0.0, 0.95), (2.5, 0.55)]
    else:  # calm
        chord_hits = [(0.0, 1.0)]

    for bar_idx, chord in enumerate(chords):
        bar_start = int(bar_idx * bar_sec * sr)
        bar_end = min(n, int((bar_idx + 1) * bar_sec * sr))

        for h_beat, h_vel in chord_hits:
            h_start = bar_start + int(h_beat * beat_sec * sr)
            dur_beats = 1.15 if style in ("upbeat", "quiz") else (2.1 if style == "cyber" else (2.5 if style == "lofi" else 4.0))
            h_len = int(dur_beats * beat_sec * sr)
            h_end = min(bar_end, h_start + h_len)
            atk = 0.018 if style in ("upbeat", "quiz") else (0.045 if style in ("lofi", "cyber") else 0.22)
            dec_rate = 2.6 if style in ("upbeat", "quiz") else (1.0 if style == "cyber" else (0.85 if style == "lofi" else 0.42))
            for i in range(h_start, h_end):
                t = (i - h_start) / sr
                attack = min(1.0, t / atk)
                decay = math.exp(-t * dec_rate)
                rel = min(1.0, (h_end - i) / (sr * 0.06))
                env = attack * decay * rel * h_vel
                for note_idx, freq in enumerate(chord):
                    pan = -0.45 + 0.9 * (note_idx / max(1, len(chord) - 1))
                    det = 1.0 + (note_idx - 1.5) * 0.0018
                    w = (
                        math.sin(2.0 * math.pi * freq * det * t) * 0.68
                        + math.sin(4.0 * math.pi * freq * det * t) * (0.20 if style in ("upbeat", "quiz") else 0.12) * math.exp(-t * 3.0)
                        + math.sin(6.0 * math.pi * freq * t) * 0.06 * math.exp(-t * 5.0)
                    )
                    add_stereo(i, (w / len(chord)) * env * 0.56, pan)

        # 2. Melodic Rhythmic Bassline (root + fifth/octave bounce)
        root_f = chord[0] / 2.0
        fifth_f = chord[2] / 2.0 if len(chord) > 2 else root_f * 1.498
        oct_f = chord[0]
        if style == "upbeat":
            bass_pat = [(0.0, root_f, 0.85, 0.9), (1.0, root_f, 0.45, 0.5), (1.5, fifth_f, 0.65, 0.65), (2.0, root_f, 0.85, 0.85), (3.0, oct_f * 0.5, 0.6, 0.55), (3.5, fifth_f, 0.55, 0.65)]
        elif style == "quiz":
            bass_pat = [(0.0, root_f, 0.75, 0.9), (0.5, oct_f, 0.35, 0.5), (1.0, fifth_f, 0.7, 0.75), (2.0, root_f, 0.75, 0.9), (2.5, fifth_f, 0.4, 0.55), (3.0, oct_f, 0.7, 0.7)]
        elif style == "cyber":
            bass_pat = [(0.0, root_f, 0.45, 0.95), (0.5, root_f, 0.4, 0.65), (1.0, root_f, 0.45, 0.85), (1.5, root_f, 0.4, 0.6), (2.0, root_f, 0.45, 0.95), (2.5, fifth_f * 0.5 if fifth_f > 110 else fifth_f, 0.4, 0.65), (3.0, root_f, 0.45, 0.85), (3.5, root_f, 0.4, 0.7)]
        elif style == "lofi":
            bass_pat = [(0.0, root_f, 1.8, 0.9), (2.0, fifth_f, 0.85, 0.6), (3.0, root_f, 0.9, 0.72)]
        else:  # calm
            bass_pat = [(0.0, root_f, 2.8, 0.75), (2.5, fifth_f, 1.3, 0.55)]

        for b_off, bf, b_len_beats, b_vel in bass_pat:
            st = bar_start + int(b_off * beat_sec * sr)
            ed = min(bar_end, st + int(b_len_beats * beat_sec * sr))
            b_dec = 3.8 if style in ("quiz", "cyber") else (2.4 if style == "upbeat" else 1.2)
            for i in range(st, ed):
                t = (i - st) / sr
                env = min(1.0, t / 0.012) * math.exp(-t * b_dec) * min(1.0, (ed - i) / (sr * 0.03))
                w = (math.sin(2.0 * math.pi * bf * t) * 0.82 + math.sin(4.0 * math.pi * bf * t) * 0.24) * env * 0.34 * b_vel
                add_stereo(i, w, 0.0)

        # 3. Catchy Melodic Lead / Arpeggio Motif
        if style == "upbeat":
            steps = 8
            pat = [0, 2, 3, 2, 1, 3, 2, 0]
            oct_mul = 2.0
            dec_m = 6.2
            amp_m = 0.22
        elif style == "quiz":
            steps = 8
            pat = [0, 1, 2, 3, 2, 1, 3, 2]
            oct_mul = 2.0
            dec_m = 7.8
            amp_m = 0.23
        elif style == "cyber":
            steps = 8
            pat = [0, 1, 2, 1, 3, 2, 1, 0]
            oct_mul = 2.0
            dec_m = 6.8
            amp_m = 0.19
        elif style == "lofi":
            steps = 4
            pat = [2, 3, None, 1]
            oct_mul = 2.0
            dec_m = 3.2
            amp_m = 0.18
        else:  # calm
            steps = 4
            pat = [0, 2, 3, 1]
            oct_mul = 2.0
            dec_m = 2.1
            amp_m = 0.16

        step_sec = bar_sec / steps
        for s_idx, p_note in enumerate(pat):
            if p_note is None:
                continue
            nf = chord[(p_note + bar_idx) % len(chord)] * oct_mul
            if style in ("upbeat", "quiz") and s_idx in (3, 7) and bar_idx % 2 == 1:
                nf *= 1.5 if p_note % 2 == 0 else 1.0
            st = bar_start + int(s_idx * step_sec * sr)
            ed = min(n, st + int(min(step_sec * 1.6, 0.95) * sr))
            pan = 0.38 if s_idx % 2 == 0 else -0.38
            for i in range(st, ed):
                t = (i - st) / sr
                env = min(1.0, t / 0.008) * math.exp(-t * dec_m)
                if style in ("quiz", "upbeat"):
                    # Marimba / bright pluck timbre
                    w = (math.sin(2.0 * math.pi * nf * t) * 0.72 + math.sin(6.0 * math.pi * nf * t) * 0.18 * math.exp(-t * 14.0))
                elif style == "cyber":
                    # Crisp investigative synth pluck
                    w = (math.sin(2.0 * math.pi * nf * t) * 0.6 + math.sin(4.0 * math.pi * nf * t) * 0.28 * math.exp(-t * 8.0))
                else:
                    # Warm bell / harp
                    w = (math.sin(2.0 * math.pi * nf * t) * 0.8 + math.sin(4.0 * math.pi * nf * t) * 0.15 * math.exp(-t * 5.0))
                add_stereo(i, w * env * amp_m, pan)

    # 4. Studio Drum Groove (kick + snare/clap + 8th hi-hat/shaker)
    if style in ("upbeat", "lofi", "quiz", "cyber"):
        total_eighths = total_bars * 8
        eighth_sec = beat_sec * 0.5
        for e in range(total_eighths):
            beat_pos = (e % 8) * 0.5
            swing_off = (0.045 * eighth_sec) if (style == "lofi" and e % 2 == 1) else 0.0
            et = int((e * eighth_sec + swing_off) * sr)

            # Kick drum
            do_kick = (
                (style == "upbeat" and beat_pos in (0.0, 1.5, 2.0))
                or (style == "quiz" and beat_pos in (0.0, 1.0, 2.0, 3.0))
                or (style == "cyber" and beat_pos in (0.0, 1.5, 2.5))
                or (style == "lofi" and beat_pos in (0.0, 2.5))
            )
            if do_kick:
                klen = int(0.16 * sr)
                phase = 0.0
                k_amp = 0.34 if style in ("upbeat", "quiz") else 0.28
                for i in range(et, min(n, et + klen)):
                    t = (i - et) / sr
                    f = 125.0 * ((44.0 / 125.0) ** min(1.0, t / 0.085))
                    phase += 2.0 * math.pi * f / sr
                    kv = (math.sin(phase) * 0.88 + math.sin(phase * 2.0) * 0.12) * math.exp(-t * 21.0) * k_amp
                    add_stereo(i, kv, 0.0)

            # Snare / Clap on beats 2 & 4 (beat_pos 1.0 & 3.0)
            do_snare = (
                (style in ("upbeat", "lofi", "quiz") and beat_pos in (1.0, 3.0))
                or (style == "cyber" and beat_pos in (1.0, 3.0))
            )
            if do_snare:
                slen = int(0.14 * sr)
                prev_ns = 0.0
                lp_ns = 0.0
                s_amp = 0.19 if style in ("upbeat", "quiz") else (0.14 if style == "cyber" else 0.12)
                for i in range(et, min(n, et + slen)):
                    t = (i - et) / sr
                    ns = rng.uniform(-1.0, 1.0)
                    hp = ns - prev_ns * 0.65
                    prev_ns = ns
                    lp_ns += 0.45 * (hp - lp_ns)
                    body = math.sin(2.0 * math.pi * 185.0 * t) * math.exp(-t * 32.0) * 0.55
                    snap = lp_ns * math.exp(-t * 22.0) * 0.9
                    add_stereo(i, (body + snap) * s_amp, 0.06)

            # Crisp 8th-note Hi-hat / Shaker
            hlen = int(0.055 * sr)
            prev_h = 0.0
            is_accent = (e % 2 == 1)
            h_amp = (0.095 if is_accent else 0.055) if style in ("upbeat", "quiz") else (0.07 if is_accent else 0.04)
            h_pan = 0.25 if e % 2 == 0 else -0.25
            for i in range(et, min(n, et + hlen)):
                t = (i - et) / sr
                ns = rng.uniform(-1.0, 1.0)
                hp = ns - prev_h * 0.86
                prev_h = ns
                add_stereo(i, hp * math.exp(-t * (58.0 if style in ("quiz", "upbeat") else 46.0)) * h_amp, h_pan)

    # 5. Gentle stereo low-pass warmth filter + smooth loop join fade
    alpha_map = {"lofi": 0.36, "upbeat": 0.64, "quiz": 0.68, "cyber": 0.52, "calm": 0.34}
    alpha = alpha_map.get(style, 0.52)
    lp_l = 0.0
    lp_r = 0.0
    for i in range(n):
        lp_l += alpha * (left[i] - lp_l)
        lp_r += alpha * (right[i] - lp_r)
        left[i] = lp_l
        right[i] = lp_r

    fade_n = int(0.04 * sr)
    for i in range(fade_n):
        g = i / fade_n
        left[i] *= g
        right[i] *= g
        left[n - 1 - i] *= g
        right[n - 1 - i] *= g

    write_wav_stereo(path, left, right, sr)


def generate_bgm_pack(force: bool = False):
    BGM_DIR.mkdir(parents=True, exist_ok=True)
    # 1. Warm Lo-Fi Study (NotebookLM podcast vibe — Cmaj7 - Am7 - Fmaj7 - G6)
    _synth_bgm_loop(
        BGM_DIR / "lofi_study.wav",
        chords=[
            [261.63, 329.63, 392.00, 493.88],  # Cmaj7
            [220.00, 261.63, 329.63, 392.00],  # Am7
            [174.61, 220.00, 261.63, 329.63],  # Fmaj7
            [196.00, 246.94, 293.66, 329.63],  # G6
        ],
        bpm=84.0,
        style="lofi",
        force=force,
    )
    # 2. Upbeat Indie Explainer (Lemon-Cut energetic vibe — Fmaj7 - G - Em7 - Am7)
    _synth_bgm_loop(
        BGM_DIR / "upbeat_indie.wav",
        chords=[
            [174.61, 220.00, 261.63, 329.63],  # Fmaj7
            [196.00, 246.94, 293.66, 392.00],  # G
            [164.81, 196.00, 246.94, 329.63],  # Em7
            [220.00, 261.63, 329.63, 392.00],  # Am7
        ],
        bpm=112.0,
        style="upbeat",
        force=force,
    )
    # 3. Calm Documentary / Explainer (Dmaj7 - Bm7 - Gmaj7 - A6)
    _synth_bgm_loop(
        BGM_DIR / "calm_explainer.wav",
        chords=[
            [293.66, 369.99, 440.00, 554.37],  # Dmaj7
            [246.94, 293.66, 369.99, 440.00],  # Bm7
            [196.00, 246.94, 293.66, 369.99],  # Gmaj7
            [220.00, 277.18, 329.63, 369.99],  # A6
        ],
        bpm=76.0,
        style="calm",
        force=force,
    )
    # 4. Quiz Game Show (Energetic Funky Major — Gmaj7 - A7 - F#m7 - Bm7)
    _synth_bgm_loop(
        BGM_DIR / "quiz_gameshow.wav",
        chords=[
            [196.00, 246.94, 293.66, 369.99],  # Gmaj7
            [220.00, 277.18, 329.63, 392.00],  # A7
            [185.00, 220.00, 277.18, 329.63],  # F#m7
            [246.94, 293.66, 369.99, 440.00],  # Bm7
        ],
        bpm=124.0,
        style="quiz",
        force=force,
    )
    # 5. Cyber / Red-Flag Tension (Sleek Minor Investigative Pulse — Am7 - Fmaj7 - Dm7 - E7)
    _synth_bgm_loop(
        BGM_DIR / "cyber_tension.wav",
        chords=[
            [220.00, 261.63, 329.63, 392.00],  # Am7
            [174.61, 220.00, 261.63, 329.63],  # Fmaj7
            [146.83, 174.61, 220.00, 261.63],  # Dm7
            [164.81, 207.65, 246.94, 293.66],  # E7
        ],
        bpm=96.0,
        style="cyber",
        force=force,
    )
    print(f"Generated stereo studio BGM pack in {BGM_DIR}")


def create_notebooklm_demo_template():
    """Create a fast-to-render 6-scene NotebookLM Video Overview demo template."""
    TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    demo_path = TEMPLATES_DIR / "notebooklm_ai_overview.json"
    if demo_path.exists():
        return
    demo = {
        "title": "AI ในห้องเรียนยุคใหม่: จากเครื่องมือช่วยจำ สู่คู่คิดการเรียนรู้",
        "subtitle": "NotebookLM-Style Video Overview • สรุปครบเข้าใจง่ายใน 45 วินาที",
        "theme": "notebooklm",
        "hosts": {
            "host_a": {
                "name": "พี่นัท",
                "role": "Host A • สรุปประเด็น",
                "voice": "th-TH-NiwatNeural",
                "rate": "+4%",
                "pitch": "+0Hz",
                "color": "#F59E0B"
            },
            "host_b": {
                "name": "น้องพลอย",
                "role": "Host B • เจาะลึก & ถามแทนคนดู",
                "voice": "th-TH-PremwadeeNeural",
                "rate": "+4%",
                "pitch": "+0Hz",
                "color": "#14B8A6"
            }
        },
        "bgm": {
            "track": "lofi_study",
            "volume": 0.24,
            "ducking": True
        },
        "sfxEnabled": True,
        "subtitlesEnabled": True,
        "scenes": [
            {
                "id": "scene_001",
                "act": 1,
                "chapter": "บทนำ • ภาพรวม",
                "speaker": "host_a",
                "speakerName": "พี่นัท",
                "dialogue": "เคยสงสัยไหมครับว่า ทำไมเดี๋ยวนี้แค่โยนเอกสารยาวเป็นสิบหน้าให้ AI มันถึงสรุปออกมาเป็นวิดีโอพร้อมเสียงพากย์ได้ในไม่กี่นาที?",
                "title": "เอกสารยาว → วิดีโอสรุปอัตโนมัติ",
                "bullets": [
                    "สกัดแก่นความรู้จาก PDF และบันทึกการเรียน",
                    "เปลี่ยนข้อความยาวให้เป็นบทสนทนา 2 คนที่ฟังเพลิน"
                ],
                "popText": "VIDEO OVERVIEW",
                "keyStat": "10x เร็วขึ้น",
                "mood": "cheeky",
                "cam": "bounce",
                "fx": "whoosh",
                "prop": "prop_school_star",
                "bg": "#111827",
                "bg2": "#1F2937",
                "layout": "hero",
                "duration": 6.5
            },
            {
                "id": "scene_002",
                "act": 1,
                "chapter": "จุดเด่นที่ 1 • บทสนทนา",
                "speaker": "host_b",
                "speakerName": "น้องพลอย",
                "dialogue": "จริงค่ะพี่นัท! เพราะสมองคนเราจำเรื่องที่เล่าแบบถามตอบได้ดีกว่าการนั่งอ่านตัวหนังสือยาว ๆ ติดกันหลายหน้าเยอะเลย",
                "title": "ทำไมรูปแบบ 2 โฮสต์ถึงจำง่ายกว่า?",
                "bullets": [
                    "โฮสต์หลักปูภาพรวมและจัดโครงสร้างเนื้อหา",
                    "โฮสต์ร่วมตั้งคำถามแทนผู้ฟังและสรุปประเด็นสำคัญ"
                ],
                "popText": "2-HOST FORMAT",
                "keyStat": "+65% การจดจำ",
                "mood": "sparkle",
                "cam": "still",
                "fx": "pop",
                "prop": "prop_qbox",
                "bg": "#0F172A",
                "bg2": "#1E293B",
                "layout": "split",
                "duration": 6.2
            },
            {
                "id": "scene_003",
                "act": 2,
                "chapter": "จุดเด่นที่ 2 • ภาพและเสียงซิงก์เป๊ะ",
                "speaker": "host_a",
                "speakerName": "พี่นัท",
                "dialogue": "ที่สำคัญคือระบบจะสร้างเสียงพากย์แยกทีละฉาก แล้ววัดความยาวเสียงจริง ทำให้สไลด์ กราฟิก และซับไตเติลเปลี่ยนจังหวะเป๊ะแบบไม่มีดีเลย์เลยครับ",
                "title": "ซิงก์ภาพ เสียง และซับไตเติล 100%",
                "bullets": [
                    "สร้างเสียงพากย์ไทย Neural แยกตามฉากอัตโนมัติ",
                    "ดนตรีพื้นหลังเบาเสียงเองตอนพูด (Auto-Ducking)"
                ],
                "popText": "AUTO-SYNC",
                "keyStat": "0 ms Drift",
                "mood": "serious",
                "cam": "bounce",
                "fx": "chime",
                "prop": "prop_shield",
                "bg": "#0B1320",
                "bg2": "#172554",
                "layout": "stat",
                "duration": 7.0
            },
            {
                "id": "scene_004",
                "act": 2,
                "chapter": "จุดเด่นที่ 3 • เลือกสไตล์ได้",
                "speaker": "host_b",
                "speakerName": "น้องพลอย",
                "dialogue": "แล้วถ้าอยากได้ฟีลสนุก ๆ มีตัวการ์ตูนสีเทียนเด้งตบมุกแบบ Lemon-Cut หรืออยากได้สไลด์เรียบหรูแบบ NotebookLM ก็สลับโหมดได้ในคลิกเดียวเลยใช่ไหมคะ?",
                "title": "2 สไตล์ในเครื่องมือเดียว",
                "bullets": [
                    "NotebookLM Overview: สไลด์สะอาด มีคลื่นเสียงและไฮไลต์",
                    "Lemon-Cut Storytime: ตัวการ์ตูนสีเทียน + SFX ตบมุก"
                ],
                "popText": "DUAL THEME",
                "keyStat": "2 โหมดภาพ",
                "mood": "cheeky",
                "cam": "bounce",
                "fx": "pop",
                "prop": "prop_deco_lemon",
                "bg": "#18181B",
                "bg2": "#27272A",
                "layout": "split",
                "duration": 6.8
            },
            {
                "id": "scene_005",
                "act": 3,
                "chapter": "สรุป • พร้อมส่งออก MP4",
                "speaker": "host_a",
                "speakerName": "พี่นัท",
                "dialogue": "ถูกต้องครับ! แก้บทได้ทุกบรรทัด ฟังพรีวิวได้ทันที แล้วกดปุ่มเดียวให้ FFmpeg เรนเดอร์ออกเป็นไฟล์เอ็มพีโฟร์พร้อมแชร์ลงทุกแพลตฟอร์มได้เลย",
                "title": "พร้อมเรนเดอร์เป็นไฟล์ .MP4 + .SRT",
                "bullets": [
                    "วิดีโอคมชัด Full HD / HD 30 FPS มาตรฐาน H.264",
                    "เปิดได้ทันทีบน YouTube, TikTok, Line และ PowerPoint"
                ],
                "popText": "EXPORT MP4",
                "keyStat": "1080p / 720p",
                "mood": "sparkle",
                "cam": "zoom_slam",
                "fx": "chime",
                "prop": "prop_uu",
                "bg": "#0F172A",
                "bg2": "#134E4A",
                "layout": "hero",
                "duration": 6.5
            }
        ]
    }
    demo_path.write_text(json.dumps(demo, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved NotebookLM demo template to {demo_path}")


def ensure_all_assets():
    extract_sprites_and_template()
    generate_sfx_pack()
    generate_bgm_pack()
    create_notebooklm_demo_template()


if __name__ == "__main__":
    ensure_all_assets()
