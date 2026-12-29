"""Pydantic data models for Lemon-Cut NotebookLM Video Studio."""

from typing import Literal, Optional
from pydantic import BaseModel, Field


class HostConfig(BaseModel):
    name: str = "พี่นัท"
    role: str = "Host A"
    voice: str = "th-TH-NiwatNeural"
    rate: str = "+4%"
    pitch: str = "+0Hz"
    color: str = "#F59E0B"


class HostsConfig(BaseModel):
    host_a: HostConfig = Field(
        default_factory=lambda: HostConfig(
            name="ตัวเอก",
            role="เด็กชาย 1 • ผู้เล่าเรื่อง",
            voice="th-TH-NiwatNeural#boy1",
            rate="+8%",
            pitch="+8Hz",
            color="#FFE135",
        )
    )
    host_b: HostConfig = Field(
        default_factory=lambda: HostConfig(
            name="ไอ้จืด",
            role="เด็กชาย 2 • สายตบมุก & เถียงกลับ",
            voice="th-TH-NiwatNeural#boy2",
            rate="+2%",
            pitch="-6Hz",
            color="#2DD4BF",
        )
    )


class BgmConfig(BaseModel):
    track: str = "lofi_study"  # lofi_study | upbeat_indie | calm_explainer | none | custom:<filename>
    volume: float = Field(default=0.22, ge=0.0, le=1.0)
    ducking: bool = True


class SceneItem(BaseModel):
    id: str = "scene_001"
    act: int = 1
    chapter: str = "บทที่ 1"
    speaker: Literal["host_a", "host_b"] = "host_a"
    speakerName: str = "พี่นัท"
    dialogue: str = ""
    title: str = ""
    bullets: list[str] = Field(default_factory=list)
    popText: str = ""
    keyStat: str = ""
    mood: str = "cheeky"  # shock | cheeky | dry | serious | panic | sparkle | deadpan | tired | sketch_bw
    cam: str = "still"  # still | bounce | zoom_slam | shake
    fx: str = "whoosh"  # none | whoosh | boom | pop | chime | rimshot | cricket | scratch | slap | siren | alarm | rpg | tbc
    prop: str = "prop_school_star"
    customImageUrl: Optional[str] = None
    bg: str = "#0F172A"
    bg2: str = "#1E293B"
    layout: str = "split"  # hero | split | stat | quote
    duration: float = 4.0
    audioUrl: Optional[str] = None
    audioDuration: Optional[float] = None


class VideoProject(BaseModel):
    title: str = "โปรเจกต์ใหม่"
    subtitle: str = "Lemon-Cut Studio • Video Overview"
    theme: Literal["notebooklm", "storytime"] = "notebooklm"
    aspectRatio: Literal["16:9", "9:16"] = "16:9"
    hosts: HostsConfig = Field(default_factory=HostsConfig)
    bgm: BgmConfig = Field(default_factory=BgmConfig)
    sfxEnabled: bool = True
    subtitlesEnabled: bool = True
    scenes: list[SceneItem] = Field(default_factory=list)


class GenerateScriptRequest(BaseModel):
    sourceText: str = ""
    topic: str = ""
    style: Literal["notebooklm", "storytime", "podcast"] = "notebooklm"
    targetScenes: int = Field(default=10, ge=3, le=80)
    language: str = "th"
    provider: Literal["auto", "gemini", "openai", "builtin"] = "auto"
    apiKey: Optional[str] = None
    apiBaseUrl: Optional[str] = None
    model: Optional[str] = None
    hostAName: str = "พี่นัท"
    hostBName: str = "น้องพลอย"


class SynthesizeRequest(BaseModel):
    project: VideoProject
    ttsProvider: Literal["edge", "gemini", "openai"] = "edge"
    apiKey: Optional[str] = None
    geminiModel: str = "gemini-3.8-flash-tts"


class RenderRequest(BaseModel):
    project: VideoProject
    resolution: Literal["720p", "1080p"] = "720p"
    aspectRatio: Optional[Literal["16:9", "9:16"]] = None
    fps: int = Field(default=30, ge=15, le=60)
    ttsProvider: Literal["edge", "gemini", "openai"] = "edge"
    apiKey: Optional[str] = None
    geminiModel: str = "gemini-3.8-flash-tts"
    includeSrt: bool = True
