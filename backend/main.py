"""
FastAPI Backend Server for Lemon-Cut NotebookLM Video Studio.
Endpoints:
- GET  /                       -> Studio Web App (frontend/index.html)
- GET  /legacy                 -> Original single-file Lemon-Cut Player (index.html)
- GET  /api/catalog            -> Available sprites, BGM tracks, SFX, Thai voices, templates
- GET  /api/templates/{name}   -> Load a built-in project template
- POST /api/extract-file       -> Extract text from uploaded PDF / TXT / MD file
- POST /api/upload-media       -> Upload custom slide image or custom BGM audio
- POST /api/generate-script    -> Generate 2-host NotebookLM video storyboard from text/topic
- POST /api/synthesize-voices  -> Synthesize per-scene Thai Neural TTS and return exact synced durations
- POST /api/render             -> Start background MP4 (+ SRT) render job
- GET  /api/render/{job_id}    -> Poll render progress & get download URLs
"""

import asyncio
import json
import os
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .asset_extractor import ensure_all_assets
from .audio_mixer import build_master_audio
from .models import GenerateScriptRequest, RenderRequest, SynthesizeRequest, VideoProject
from .script_generator import extract_text_from_bytes, generate_video_project
from .tts_engine import AVAILABLE_VOICES, synthesize_project_voices
from .video_renderer import generate_srt, render_mp4_sync

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"
ASSETS_DIR = ROOT_DIR / "assets"
TEMPLATES_DIR = ROOT_DIR / "templates"
OUTPUTS_DIR = ROOT_DIR / "outputs"
UPLOADS_DIR = OUTPUTS_DIR / "uploads"
EXPORTS_DIR = OUTPUTS_DIR / "exports"

app = FastAPI(title="Lemon-Cut NotebookLM Video Studio", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory render job registry
RENDER_JOBS: dict[str, dict[str, Any]] = {}


@app.on_event("startup")
def startup_init():
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    ensure_all_assets()


# Mount static directories
OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
ASSETS_DIR.mkdir(parents=True, exist_ok=True)
FRONTEND_DIR.mkdir(parents=True, exist_ok=True)
TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")
app.mount("/outputs", StaticFiles(directory=str(OUTPUTS_DIR)), name="outputs")
app.mount("/frontend", StaticFiles(directory=str(FRONTEND_DIR)), name="frontend")
app.mount("/templates", StaticFiles(directory=str(TEMPLATES_DIR)), name="templates")


@app.get("/")
def serve_studio():
    root_index = ROOT_DIR / "index.html"
    return FileResponse(str(root_index if root_index.exists() else FRONTEND_DIR / "index.html"))


@app.get("/render_frame.html")
def serve_render_frame():
    return FileResponse(str(FRONTEND_DIR / "render_frame.html"))


@app.get("/styles.css")
def serve_css():
    return FileResponse(str(FRONTEND_DIR / "styles.css"), media_type="text/css")


@app.get("/renderer.js")
def serve_renderer_js():
    return FileResponse(str(FRONTEND_DIR / "renderer.js"), media_type="application/javascript")


@app.get("/app.js")
def serve_app_js():
    return FileResponse(str(FRONTEND_DIR / "app.js"), media_type="application/javascript")


@app.get("/legacy")
@app.get("/legacy.html")
def serve_legacy():
    legacy = ROOT_DIR / "legacy.html"
    if not legacy.exists():
        raise HTTPException(status_code=404, detail="Legacy player not found")
    return FileResponse(str(legacy))


@app.get("/api/catalog")
def get_catalog():
    sprites = sorted(p.stem for p in (ASSETS_DIR / "sprites").glob("*.png"))
    bgms = [
        {"id": "auto_mood", "label": "สลับเพลงอัตโนมัติตามอารมณ์องก์ (แนะนำ!)", "url": "/assets/bgm/upbeat_indie.wav"},
        {"id": "upbeat_indie", "label": "Upbeat Indie Storytime (Lemon-Cut)", "url": "/assets/bgm/upbeat_indie.wav"},
        {"id": "lofi_study", "label": "Warm Lo-Fi Study (NotebookLM)", "url": "/assets/bgm/lofi_study.wav"},
        {"id": "quiz_gameshow", "label": "Quiz Game Show Groove (สนุกตื่นเต้น)", "url": "/assets/bgm/quiz_gameshow.wav"},
        {"id": "cyber_tension", "label": "Cyber / Mystery Pulse (จริงจังลุ้นระทึก)", "url": "/assets/bgm/cyber_tension.wav"},
        {"id": "calm_explainer", "label": "Calm Documentary Explainer", "url": "/assets/bgm/calm_explainer.wav"},
        {"id": "none", "label": "ไม่ใส่เพลงพื้นหลัง", "url": ""},
    ]
    # Add any uploaded custom BGM files
    if UPLOADS_DIR.exists():
        for f in sorted(UPLOADS_DIR.glob("bgm_*")):
            bgms.append({"id": f"custom:{f.name}", "label": f"ไฟล์ของคุณ: {f.name}", "url": f"/outputs/uploads/{f.name}"})

    sfx = sorted(p.stem for p in (ASSETS_DIR / "sfx").glob("*.wav"))
    templates = [
        {
            "id": "lemon_cut_hiv_30min",
            "title": "ฉบับเต็ม 45 นาที (18 องก์ • 245 ฉาก • รวม 9 องก์เดิม + STI/Roleplay/Quiz 15 ข้อ)",
            "theme": "storytime",
        },
        {
            "id": "lemon_cut_hiv_9acts",
            "title": "คลิปต้นฉบับเดิม: Lemon-Cut 9 องก์ (85 ฉาก • อนามัยเจริญพันธุ์ & HIV)",
            "theme": "storytime",
        },
        {
            "id": "notebooklm_ai_overview",
            "title": "ตัวอย่างสั้น NotebookLM Overview (5 ฉาก • ทดสอบเรนเดอร์เร็ว)",
            "theme": "notebooklm",
        },
    ]
    return {
        "sprites": sprites,
        "bgms": bgms,
        "sfx": sfx,
        "voices": AVAILABLE_VOICES,
        "templates": templates,
        "hasEnvGemini": bool(os.getenv("GEMINI_API_KEY")),
        "hasEnvOpenAI": bool(os.getenv("OPENAI_API_KEY")),
    }


@app.get("/api/templates/{template_id}")
def get_template(template_id: str):
    safe_id = Path(template_id).stem
    path = TEMPLATES_DIR / f"{safe_id}.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Template not found")
    return JSONResponse(content=json.loads(path.read_text(encoding="utf-8")))


@app.post("/api/extract-file")
async def extract_file(file: UploadFile = File(...)):
    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="ไฟล์ขนาดใหญ่เกิน 20MB")
    try:
        text = extract_text_from_bytes(file.filename or "document.txt", data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"อ่านไฟล์ไม่สำเร็จ: {e}")
    return {"filename": file.filename, "chars": len(text), "text": text}


@app.post("/api/upload-media")
async def upload_media(kind: str = "image", file: UploadFile = File(...)):
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="ไฟล์ขนาดใหญ่เกิน 25MB")
    ext = Path(file.filename or "file").suffix.lower() or (".png" if kind == "image" else ".mp3")
    prefix = "bgm_" if kind == "bgm" else "img_"
    fname = f"{prefix}{uuid.uuid4().hex[:10]}{ext}"
    out_path = UPLOADS_DIR / fname
    out_path.write_bytes(data)
    return {
        "id": f"custom:{fname}" if kind == "bgm" else fname,
        "url": f"/outputs/uploads/{fname}",
        "filename": file.filename,
    }


@app.post("/api/generate-script")
async def api_generate_script(req: GenerateScriptRequest):
    if not req.sourceText.strip() and not req.topic.strip():
        raise HTTPException(status_code=400, detail="กรุณาใส่หัวข้อหรือวางเนื้อหา/อัปโหลดเอกสาร")
    try:
        project, engine = await generate_video_project(req)
        return {"project": project.model_dump(), "engine": engine}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"สร้างสคริปต์ไม่สำเร็จ: {e}")


@app.post("/api/synthesize-voices")
async def api_synthesize_voices(req: SynthesizeRequest):
    if not req.project.scenes:
        raise HTTPException(status_code=400, detail="ยังไม่มีฉากในโปรเจกต์")
    try:
        await synthesize_project_voices(
            req.project,
            provider=req.ttsProvider,
            api_key=req.apiKey,
            gemini_model=req.geminiModel,
        )
        total_dur = round(sum(s.duration for s in req.project.scenes), 2)
        return {"project": req.project.model_dump(), "totalDuration": total_dur}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"สร้างเสียงพากย์ไม่สำเร็จ: {e}")


async def _run_render_job(job_id: str, req: RenderRequest, server_base_url: str):
    job = RENDER_JOBS[job_id]
    work_dir = OUTPUTS_DIR / "jobs" / job_id
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        # 1. Synthesize all per-scene voices (cached if already generated!)
        job["status"] = "synthesizing"
        job["stageLabel"] = (
            "กำลังสร้างเสียงพากย์ไทย Gemini TTS..."
            if req.ttsProvider == "gemini"
            else "กำลังสร้างเสียงพากย์ไทย Neural รายฉาก..."
        )
        job["progress"] = 5

        def on_tts(done: int, total: int):
            job["progress"] = 5 + int((done / max(1, total)) * 25)
            job["stageLabel"] = f"กำลังสร้างเสียงพากย์ไทย ({done}/{total} ฉาก)..."

        scene_meta = await synthesize_project_voices(
            req.project,
            provider=req.ttsProvider,
            api_key=req.apiKey,
            on_progress=on_tts,
            gemini_model=req.geminiModel,
        )

        # 2. Mix Voiceover + SFX + BGM with Auto-Ducking in FFmpeg
        job["status"] = "mixing"
        job["stageLabel"] = "กำลังมิกซ์เสียงพากย์ + BGM (Auto-Ducking) + SFX..."
        job["progress"] = 34
        master_wav = work_dir / "master_audio.wav"
        _, total_dur = await asyncio.to_thread(
            build_master_audio,
            req.project,
            scene_meta,
            master_wav,
            work_dir / "audio_parts",
        )
        job["totalDuration"] = total_dur
        job["progress"] = 45

        # 3. Generate SRT subtitle file
        srt_url = None
        if req.includeSrt:
            srt_name = f"lemon_cut_{job_id}.srt"
            srt_path = EXPORTS_DIR / srt_name
            generate_srt(req.project, srt_path)
            srt_url = f"/outputs/exports/{srt_name}"

        # 4. Render Video Frames -> FFmpeg H.264 MP4
        job["status"] = "rendering"
        job["stageLabel"] = "กำลังเรนเดอร์เฟรมวิดีโอและเข้ารหัสเป็น .MP4..."
        aspect = req.aspectRatio or req.project.aspectRatio or "16:9"
        if aspect == "9:16":
            width, height = (1080, 1920) if req.resolution == "1080p" else (720, 1280)
        else:
            width, height = (1920, 1080) if req.resolution == "1080p" else (1280, 720)
        mp4_name = f"lemon_cut_{job_id}.mp4"
        mp4_path = EXPORTS_DIR / mp4_name

        def on_frame(done: int, total: int):
            pct = 45 + int((done / max(1, total)) * 53)
            job["progress"] = min(98, pct)
            job["stageLabel"] = f"กำลังเรนเดอร์วิดีโอ ({done}/{total} เฟรม • {aspect} {req.resolution} {req.fps}fps)..."

        await asyncio.to_thread(
            render_mp4_sync,
            req.project,
            master_wav,
            total_dur,
            mp4_path,
            server_base_url,
            width,
            height,
            req.fps,
            on_frame,
        )

        file_size_mb = round(mp4_path.stat().st_size / (1024 * 1024), 2)
        job["status"] = "done"
        job["progress"] = 100
        job["stageLabel"] = f"เรนเดอร์สำเร็จ! ({file_size_mb} MB • {total_dur:.1f} วินาที)"
        job["mp4Url"] = f"/outputs/exports/{mp4_name}"
        job["srtUrl"] = srt_url
        job["fileSizeMb"] = file_size_mb
        job["project"] = req.project.model_dump()
        job["finishedAt"] = time.time()
    except Exception as e:
        job["status"] = "error"
        job["error"] = str(e)
        job["stageLabel"] = f"เกิดข้อผิดพลาด: {e}"


@app.post("/api/render")
async def start_render(req: RenderRequest, request: Request):
    if not req.project.scenes:
        raise HTTPException(status_code=400, detail="ไม่มีฉากให้เรนเดอร์")
    job_id = uuid.uuid4().hex[:10]
    RENDER_JOBS[job_id] = {
        "jobId": job_id,
        "status": "queued",
        "progress": 0,
        "stageLabel": "กำลังเตรียมคิวเรนเดอร์...",
        "mp4Url": None,
        "srtUrl": None,
        "error": None,
        "createdAt": time.time(),
    }
    base_url = str(request.base_url).rstrip("/")
    asyncio.create_task(_run_render_job(job_id, req, base_url))
    return {"jobId": job_id}


@app.get("/api/render/{job_id}")
def get_render_status(job_id: str):
    job = RENDER_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="ไม่พบงานเรนเดอร์นี้")
    return job
