"""
NotebookLM-Style Script & Storyboard Generator.
Supports:
- Extracting text from PDF / TXT / MD uploads
- Generating 2-host conversational Thai video scripts via:
  1. Gemini API (GEMINI_API_KEY or user-provided key)
  2. OpenAI-compatible API (OPENAI_API_KEY or user-provided key)
  3. Built-in Smart Offline Script Engine (zero API key required — turns any Thai/English document or topic into a structured 2-host storyboard!)
"""

import io
import json
import os
import re
from typing import Optional

import httpx
from pypdf import PdfReader

from .models import BgmConfig, GenerateScriptRequest, HostConfig, HostsConfig, SceneItem, VideoProject

AVAILABLE_PROPS = [
    "prop_school_star", "prop_shield", "prop_qbox", "prop_uu", "prop_clinic",
    "prop_mood", "prop_consent", "prop_stop", "prop_clock72", "prop_detective",
    "prop_virus", "prop_potion", "prop_hotline", "prop_mental_1323",
    "prop_dual_shield", "prop_deco_lemon", "prop_wallet", "prop_hygiene",
    "prop_blood_test", "prop_window", "prop_hotpot", "prop_mosquito",
]

NOTEBOOK_PALETTES = [
    ("#0F172A", "#1E293B"),
    ("#111827", "#1F2937"),
    ("#0B1320", "#172554"),
    ("#132026", "#134E4A"),
    ("#1C1917", "#292524"),
    ("#0F1D2C", "#1E3A5F"),
]

STORYTIME_PALETTES = [
    ("#FFE135", "#FACC15"),
    ("#FFFDF5", "#FEF9C3"),
    ("#CCFBF1", "#99F6E4"),
    ("#BAE6FD", "#7DD3FC"),
    ("#FED7AA", "#FDBA74"),
    ("#FCE7F3", "#FBCFE8"),
    ("#1E293B", "#0F172A"),
]


def extract_text_from_bytes(filename: str, data: bytes) -> str:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(data))
        pages = []
        for idx, page in enumerate(reader.pages):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append(f"[หน้า {idx + 1}]\n{txt}")
        return "\n\n".join(pages)
    # Plain text / Markdown / CSV / JSON
    for enc in ("utf-8-sig", "utf-8", "cp874", "latin-1"):
        try:
            return data.decode(enc)
        except Exception:
            continue
    return data.decode("utf-8", errors="ignore")


def _build_llm_prompt(req: GenerateScriptRequest) -> str:
    style_desc = {
        "notebooklm": (
            "สไตล์ NotebookLM Video Overview: สนทนา 2 โฮสต์เป็นธรรมชาติ ชวนคิด สรุปแก่นสำคัญชัดเจน "
            "มีข้อมูลตัวเลขหรือประเด็นเด่น (keyStat) และหัวข้อย่อย (bullets) 2 ข้อต่อฉาก อ่านง่าย เหมาะกับสไลด์ความรู้"
        ),
        "storytime": (
            "สไตล์ Lemon-Cut Storytime: เล่าเรื่องสนุก กวน ๆ กระชับ มีโฮสต์ A เล่าเรื่องตื่นเต้น "
            "และโฮสต์ B สายตบมุกหน้านิ่ง ใช้ SFX ตบมุก (boom, pop, rimshot, cricket, chime) อย่างมีจังหวะ"
        ),
        "podcast": (
            "สไตล์ Deep-Dive Podcast 2 โฮสต์: เจาะลึกเหตุและผล โยนรับประเด็นกันอย่างเป็นธรรมชาติ "
            "ยกตัวอย่างใกล้ตัวและสรุปข้อคิดที่นำไปใช้ได้จริง"
        ),
    }[req.style]

    content_block = req.sourceText.strip()[:18000]
    topic_block = req.topic.strip()

    return f"""คุณคือผู้กำกับและนักเขียนบทวิดีโอสรุปความรู้ระดับมืออาชีพ (แบบ NotebookLM Video Overview)
ภารกิจ: สร้างสคริปต์วิดีโอภาษาไทยที่มีผู้ดำเนินรายการ 2 คน คือ
- host_a: "{req.hostAName}" (ผู้เล่าเรื่องหลัก / ปูโครงสร้าง)
- host_b: "{req.hostBName}" (ผู้ช่วยสรุป / ถามแทนคนดู / ตบมุกหรือเสริมประเด็นคม ๆ)

สไตล์ที่ต้องการ: {style_desc}
จำนวนฉากเป้าหมาย: ประมาณ {req.targetScenes} ฉาก (แบ่งเป็น 3–4 องก์/บทอย่างมีโครงสร้าง: เปิดเรื่อง → ประเด็นหลัก → สรุปจบ)

หัวข้อ: {topic_block or "(สกัดจากเนื้อหาด้านล่าง)"}
เนื้อหาต้นฉบับ:
\"\"\"
{content_block or topic_block}
\"\"\"

กฎสำคัญ:
1. ตอบกลับเป็น JSON ที่ถูกต้องเท่านั้น ห้ามมีข้อความอื่นนอก JSON
2. บทพูด (dialogue) ของแต่ละฉากต้องเป็นภาษาพูดธรรมชาติ ฟังลื่นเมื่อพากย์เสียง ความยาวประมาณ 1–2 ประโยค (18–45 คำไทย) สลับ host_a กับ host_b อย่างมีชีวิตชีวา
3. title สั้นกระชับไม่เกิน 45 ตัวอักษร, bullets มี exactly 2 ข้อ ข้อละไม่เกิน 55 ตัวอักษร
4. keyStat เป็นคำสั้น ๆ 1–3 คำ (เช่น "3 ขั้นตอน", "100% ฟรี", "ลดเวลา 5x") หรือเว้นว่างได้
5. เลือก fx จาก: "whoosh", "pop", "chime", "boom", "rimshot", "cricket", "scratch", "siren", "rpg"
6. เลือก mood จาก: "cheeky", "serious", "sparkle", "shock", "dry", "deadpan", "panic"
7. เลือก layout จาก: "hero", "split", "stat", "quote"
8. เลือก prop จากรายการนี้เท่านั้น: {", ".join(AVAILABLE_PROPS[:16])}

รูปแบบ JSON ที่ต้องส่งกลับ:
{{
  "title": "ชื่อวิดีโอที่น่าสนใจ",
  "subtitle": "คำอธิบายสั้น ๆ 1 บรรทัด",
  "scenes": [
    {{
      "act": 1,
      "chapter": "บทนำ • เปิดประเด็น",
      "speaker": "host_a",
      "dialogue": "บทพูดธรรมชาติ...",
      "title": "หัวข้อสไลด์สั้นกระชับ",
      "bullets": ["ประเด็นย่อยที่ 1", "ประเด็นย่อยที่ 2"],
      "popText": "KEYWORD",
      "keyStat": "3 หัวใจหลัก",
      "mood": "cheeky",
      "cam": "bounce",
      "fx": "whoosh",
      "prop": "prop_school_star",
      "layout": "hero"
    }}
  ]
}}"""


def _extract_json_block(raw: str) -> dict:
    raw = raw.strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    start = raw.find("{")
    end = raw.rfind("}")
    if start >= 0 and end > start:
        raw = raw[start : end + 1]
    return json.loads(raw)


async def _call_gemini(prompt: str, api_key: str, model: Optional[str] = None) -> dict:
    model_name = model or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "responseMimeType": "application/json",
        },
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    return _extract_json_block(text)


async def _call_openai(prompt: str, api_key: str, base_url: Optional[str] = None, model: Optional[str] = None) -> dict:
    endpoint = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
    payload = {
        "model": model or "gpt-4o-mini",
        "temperature": 0.7,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": "You are a Thai video scriptwriter. Output valid JSON only."},
            {"role": "user", "content": prompt},
        ],
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(endpoint, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()
    text = data["choices"][0]["message"]["content"]
    return _extract_json_block(text)


def _smart_builtin_generate(req: GenerateScriptRequest) -> dict:
    """
    Zero-API-key intelligent Thai storyboard generator.
    Splits source text / PDF paragraphs or topic into structured 2-host NotebookLM scenes.
    """
    raw = (req.sourceText or "").strip()
    topic = (req.topic or "").strip()

    if not raw and topic:
        # Topic-only structured explainer template
        raw = (
            f"ภาพรวมของ {topic}\n"
            f"{topic} เป็นเรื่องสำคัญที่ช่วยให้เข้าใจภาพรวมและประยุกต์ใช้ได้จริงในชีวิตประจำวัน\n\n"
            f"แนวคิดหลักและองค์ประกอบสำคัญ\n"
            f"การเข้าใจพื้นฐานของ {topic} เริ่มจากการแยกประเด็นหลักออกเป็นขั้นตอนที่จับต้องได้\n\n"
            f"ตัวอย่างการนำไปใช้จริง\n"
            f"เมื่อนำหลักการไปปรับใช้จริง จะช่วยลดข้อผิดพลาดและเพิ่มประสิทธิภาพได้อย่างชัดเจน\n\n"
            f"ข้อควรระวังและความเข้าใจผิดที่พบบ่อย\n"
            f"หลายคนมักมองข้ามรายละเอียดเล็ก ๆ ที่ส่งผลต่อผลลัพธ์ในระยะยาว\n\n"
            f"สรุปและก้าวต่อไป\n"
            f"เริ่มต้นลงมือทำจากจุดเล็ก ๆ วัดผลอย่างต่อเนื่อง และปรับปรุงให้เหมาะกับบริบทของตัวเอง"
        )

    # Clean markdown / page markers and segment into meaningful chunks
    clean = re.sub(r"\[หน้า \d+\]", "\n\n", raw)
    clean = re.sub(r"\r\n", "\n", clean)
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", clean) if len(p.strip()) > 12]

    if len(paragraphs) < 3:
        # Split single long block by lines or sentences
        lines = [ln.strip(" •-*#\t") for ln in clean.split("\n") if len(ln.strip()) > 10]
        if len(lines) >= 3:
            paragraphs = lines
        else:
            sents = [s.strip() for s in re.split(r"(?<=[.!?。\n])\s+|\s{2,}", clean) if len(s.strip()) > 10]
            paragraphs = sents or [clean]

    # Pick title
    first_line = paragraphs[0].split("\n")[0].strip("#*•- ")
    project_title = topic or (first_line[:52] + ("..." if len(first_line) > 52 else ""))

    target = max(4, min(req.targetScenes, 16))
    body_slots = max(2, target - 2)

    # Group paragraphs into body_slots clusters
    clusters: list[str] = []
    if len(paragraphs) <= body_slots:
        clusters = paragraphs
    else:
        step = len(paragraphs) / body_slots
        for i in range(body_slots):
            s_idx = int(i * step)
            e_idx = int((i + 1) * step)
            clusters.append("\n".join(paragraphs[s_idx:max(s_idx + 1, e_idx)]))

    is_story = req.style == "storytime"
    scenes = []

    # Intro Scene (Host A)
    intro_dialogue = (
        f"เฮ้ยทุกคน! วันนี้เรามาสรุปเรื่อง '{project_title}' แบบย่อยง่าย ฟังเพลิน ไม่ต้องนั่งอ่านเองให้ตาลาย!"
        if is_story
        else f"สวัสดีครับ วันนี้เราจะพาไปเจาะลึกเรื่อง {project_title} แบบสรุปครบทุกประเด็นสำคัญในไม่กี่นาทีครับ"
    )
    scenes.append({
        "act": 1,
        "chapter": "บทนำ • ภาพรวม",
        "speaker": "host_a",
        "dialogue": intro_dialogue,
        "title": project_title[:46],
        "bullets": [
            f"สรุปเนื้อหาสำคัญทั้งหมดเป็น {len(clusters)} ประเด็นหลัก",
            "เล่าแบบบทสนทนา 2 โฮสต์ เข้าใจง่ายและจำได้ทันที",
        ],
        "popText": "VIDEO OVERVIEW" if not is_story else "เริ่มเลย!!",
        "keyStat": f"{len(clusters)} ประเด็น",
        "mood": "cheeky",
        "cam": "bounce",
        "fx": "boom" if is_story else "whoosh",
        "prop": "prop_school_star",
        "layout": "hero",
    })

    # Body Scenes alternating host_b / host_a
    transitions_a = [
        "มาดูประเด็นสำคัญข้อนี้กันครับ — ",
        "จุดที่น่าสนใจมากในเนื้อหานี้ก็คือ ",
        "ต่อกันที่อีกหนึ่งแก่นสำคัญครับ ",
        "เรื่องนี้หลายคนมักมองข้ามเลยครับ นั่นคือ ",
    ]
    transitions_b = [
        "เสริมตรงนี้นิดนึงค่ะ! สิ่งที่ต้องจำให้ขึ้นใจเลยคือ ",
        "ใช่เลยค่ะ และถ้าสรุปให้เห็นภาพชัด ๆ ก็คือ ",
        "ตรงนี้แหละค่ะที่เป็นไฮไลต์สำคัญ เพราะ ",
        "พูดง่าย ๆ ก็คือ ",
    ]
    layouts = ["split", "stat", "quote", "split"]
    moods_a = ["serious", "cheeky", "sparkle"]
    moods_b = ["deadpan" if is_story else "sparkle", "cheeky", "serious"]
    fxs = ["pop", "chime", "whoosh", "rimshot" if is_story else "pop"]

    for idx, chunk in enumerate(clusters):
        lines = [ln.strip(" •-*#\t") for ln in chunk.split("\n") if ln.strip()]
        heading = lines[0][:44]
        body_text = " ".join(lines[1:]) if len(lines) > 1 else lines[0]
        # Clean excessive whitespace
        body_text = re.sub(r"\s+", " ", body_text).strip()
        snippet = body_text[:155].rsplit(" ", 1)[0] if len(body_text) > 160 else body_text

        # Extract 2 concise bullets
        sub_parts = [p.strip(" •-*") for p in re.split(r"[•\n;]|(?<=\.)\s+", chunk) if len(p.strip()) > 8]
        if len(sub_parts) >= 2:
            b1 = sub_parts[0][:56]
            b2 = sub_parts[1][:56]
        else:
            mid = max(20, len(snippet) // 2)
            b1 = snippet[:min(56, mid)].strip()
            b2 = (snippet[mid : mid + 56].strip() or f"เชื่อมโยงกับภาพรวมของ {project_title[:24]}")

        speaker = "host_b" if idx % 2 == 0 else "host_a"
        prefix = transitions_b[idx % len(transitions_b)] if speaker == "host_b" else transitions_a[idx % len(transitions_a)]
        dialogue = f"{prefix}{snippet}"
        if not dialogue.endswith(("ครับ", "ค่ะ", "!", "?", ".")):
            dialogue += " ค่ะ" if speaker == "host_b" else " ครับ"

        # Detect any number/percentage for keyStat
        stat_m = re.search(r"(\d+(?:[.,]\d+)?\s*(?:%|เท่า|วัน|ชั่วโมง|ปี|ข้อ|ครั้ง|บาท|นาที|x))", chunk, re.I)
        key_stat = stat_m.group(1) if stat_m else f"ประเด็นที่ {idx + 1}"

        act_num = 2 if idx < max(1, len(clusters) - 1) else 3
        scenes.append({
            "act": act_num,
            "chapter": f"ประเด็นที่ {idx + 1}",
            "speaker": speaker,
            "dialogue": dialogue,
            "title": heading,
            "bullets": [b1, b2],
            "popText": f"POINT #{idx + 1}",
            "keyStat": key_stat,
            "mood": moods_b[idx % len(moods_b)] if speaker == "host_b" else moods_a[idx % len(moods_a)],
            "cam": "bounce" if is_story and speaker == "host_a" else "still",
            "fx": fxs[idx % len(fxs)],
            "prop": AVAILABLE_PROPS[(idx + 1) % len(AVAILABLE_PROPS)],
            "layout": layouts[idx % len(layouts)],
        })

    # Outro Scene
    outro_speaker = "host_a" if scenes[-1]["speaker"] == "host_b" else "host_b"
    outro_dialogue = (
        f"และทั้งหมดนี้ก็คือสรุปครบจบเรื่อง {project_title} ครับ หวังว่าวิดีโอนี้จะช่วยให้เห็นภาพรวมชัดขึ้นและนำไปใช้ได้ทันทีเลยนะครับ!"
        if outro_speaker == "host_a"
        else f"ครบทุกประเด็นสำคัญของ {project_title} แล้วค่ะ ลองนำเช็กลิสต์เหล่านี้ไปปรับใช้กันดูนะคะ!"
    )
    scenes.append({
        "act": 3,
        "chapter": "สรุป • Key Takeaways",
        "speaker": outro_speaker,
        "dialogue": outro_dialogue,
        "title": "สรุปสิ่งที่ได้จากเรื่องนี้",
        "bullets": [
            f"เข้าใจแก่นสำคัญของ {project_title[:32]} ครบถ้วน",
            "พร้อมนำไปทบทวน นำเสนอ หรือส่งออกเป็นวิดีโอแชร์ต่อได้ทันที",
        ],
        "popText": "KEY TAKEAWAY",
        "keyStat": "100% ครบจบ",
        "mood": "sparkle",
        "cam": "zoom_slam" if is_story else "still",
        "fx": "chime",
        "prop": "prop_uu",
        "layout": "hero",
    })

    return {
        "title": project_title,
        "subtitle": f"สรุปอัตโนมัติสไตล์ {'Lemon-Cut Storytime' if is_story else 'NotebookLM Video Overview'} • {len(scenes)} ฉาก",
        "scenes": scenes,
    }


async def generate_video_project(req: GenerateScriptRequest) -> tuple[VideoProject, str]:
    """
    Generate a full VideoProject from source text / topic.
    Returns (VideoProject, engine_used_label).
    """
    gemini_key = req.apiKey if req.provider == "gemini" else (req.apiKey or os.getenv("GEMINI_API_KEY"))
    openai_key = req.apiKey if req.provider == "openai" else (req.apiKey or os.getenv("OPENAI_API_KEY"))

    data = None
    engine_used = "builtin"

    if req.provider == "gemini" or (req.provider == "auto" and gemini_key):
        if not gemini_key:
            raise ValueError("กรุณาระบุ Gemini API Key")
        prompt = _build_llm_prompt(req)
        data = await _call_gemini(prompt, gemini_key, req.model)
        engine_used = f"gemini ({req.model or 'gemini-2.5-flash'})"
    elif req.provider == "openai" or (req.provider == "auto" and openai_key):
        if not openai_key:
            raise ValueError("กรุณาระบุ OpenAI API Key")
        prompt = _build_llm_prompt(req)
        data = await _call_openai(prompt, openai_key, req.apiBaseUrl, req.model)
        engine_used = f"openai ({req.model or 'gpt-4o-mini'})"
    else:
        data = _smart_builtin_generate(req)
        engine_used = "builtin (Smart Thai Summarizer — ไม่ต้องใช้ API Key)"

    theme = "storytime" if req.style == "storytime" else "notebooklm"
    palettes = STORYTIME_PALETTES if theme == "storytime" else NOTEBOOK_PALETTES

    raw_scenes = data.get("scenes", [])
    scenes: list[SceneItem] = []
    for idx, sc in enumerate(raw_scenes):
        bg, bg2 = palettes[idx % len(palettes)]
        sp = sc.get("speaker", "host_a")
        if sp not in ("host_a", "host_b"):
            sp = "host_a" if idx % 2 == 0 else "host_b"
        sp_name = req.hostAName if sp == "host_a" else req.hostBName
        dialogue = str(sc.get("dialogue", "")).strip()
        est_dur = max(2.8, min(14.0, round(len(dialogue) / 14.5 + 0.8, 2)))
        prop = sc.get("prop", "prop_school_star")
        if prop not in AVAILABLE_PROPS:
            prop = AVAILABLE_PROPS[idx % len(AVAILABLE_PROPS)]
        bullets = [str(b).strip() for b in sc.get("bullets", []) if str(b).strip()][:3]

        scenes.append(
            SceneItem(
                id=f"scene_{idx + 1:03d}",
                act=int(sc.get("act", (idx // 3) + 1)),
                chapter=str(sc.get("chapter", f"บทที่ {(idx // 3) + 1}")),
                speaker=sp,
                speakerName=sp_name,
                dialogue=dialogue,
                title=str(sc.get("title", "")).strip() or f"ประเด็นที่ {idx + 1}",
                bullets=bullets,
                popText=str(sc.get("popText", "")).strip(),
                keyStat=str(sc.get("keyStat", "")).strip(),
                mood=str(sc.get("mood", "cheeky")),
                cam=str(sc.get("cam", "still" if theme == "notebooklm" else "bounce")),
                fx=str(sc.get("fx", "whoosh" if theme == "notebooklm" else "pop")),
                prop=prop,
                bg=sc.get("bg") or bg,
                bg2=sc.get("bg2") or bg2,
                layout=str(sc.get("layout", "split")),
                duration=est_dur,
            )
        )

    project = VideoProject(
        title=str(data.get("title", req.topic or "วิดีโอสรุปความรู้")).strip(),
        subtitle=str(data.get("subtitle", "Lemon-Cut Studio • Video Overview")).strip(),
        theme=theme,
        hosts=HostsConfig(
            host_a=HostConfig(
                name=req.hostAName,
                role="Host A • ผู้เล่าเรื่อง",
                voice="th-TH-NiwatNeural",
                rate="+4%",
                pitch="+0Hz",
                color="#FFE135" if theme == "storytime" else "#F59E0B",
            ),
            host_b=HostConfig(
                name=req.hostBName,
                role="Host B • สรุป & ถามแทนคนดู",
                voice="th-TH-PremwadeeNeural",
                rate="+4%",
                pitch="+0Hz",
                color="#2DD4BF" if theme == "storytime" else "#14B8A6",
            ),
        ),
        bgm=BgmConfig(
            track="upbeat_indie" if theme == "storytime" else "lofi_study",
            volume=0.22,
            ducking=True,
        ),
        sfxEnabled=True,
        subtitlesEnabled=True,
        scenes=scenes,
    )
    return project, engine_used
