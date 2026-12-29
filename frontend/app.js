/**
 * Lemon-Cut NotebookLM Studio — Dual-Mode Frontend Controller.
 * Works seamlessly in TWO environments automatically:
 *   1. Full Backend Mode (./start.sh / FastAPI): Edge Neural Thai TTS + PDF Extract + FFmpeg Multi-Worker .MP4 & .SRT Export
 *   2. Static Web Mode (GitHub Pages): Full 18-Act (45-min) v3 Studio, relative static templates/sprites/BGM/SFX, Thai Web Speech fallback, local image/BGM object URLs, client-side script generator, & in-browser .WebM recording!
 */
(function () {
  "use strict";

  const canvas = document.getElementById("preview-canvas");
  const ctx = canvas.getContext("2d");
  const assetCache = window.LemonRenderer.createAssetCache();

  const STATIC_CATALOG = {
    sprites: [
      "jued_point", "jued_tea", "protag_cheeky", "protag_dry", "protag_serious", "protag_shock",
      "prop_blood_test", "prop_calendar_x", "prop_clinic", "prop_clock72", "prop_condom_ok",
      "prop_condom_x2", "prop_consent", "prop_deco_corner", "prop_deco_lemon", "prop_detective",
      "prop_dual_shield", "prop_emergency_pill", "prop_fluids", "prop_hotline", "prop_hotpot",
      "prop_hygiene", "prop_implant", "prop_injection", "prop_iud", "prop_lube",
      "prop_mental_1323", "prop_mood", "prop_mosquito", "prop_mother_baby", "prop_needle_ban",
      "prop_patch", "prop_pill_pack", "prop_potion", "prop_prep", "prop_qbox",
      "prop_school_star", "prop_sextortion", "prop_shield", "prop_sterilize_lock",
      "prop_stop", "prop_toilet", "prop_uu", "prop_virus", "prop_wallet", "prop_window"
    ],
    bgms: [
      { id: "auto_mood", label: "สลับเพลงอัตโนมัติตามอารมณ์องก์ (แนะนำ!)", url: "assets/bgm/upbeat_indie.wav" },
      { id: "upbeat_indie", label: "Upbeat Indie Storytime (Lemon-Cut)", url: "assets/bgm/upbeat_indie.wav" },
      { id: "lofi_study", label: "Warm Lo-Fi Study (NotebookLM)", url: "assets/bgm/lofi_study.wav" },
      { id: "quiz_gameshow", label: "Quiz Game Show Groove (สนุกตื่นเต้น)", url: "assets/bgm/quiz_gameshow.wav" },
      { id: "cyber_tension", label: "Cyber / Mystery Pulse (จริงจังลุ้นระทึก)", url: "assets/bgm/cyber_tension.wav" },
      { id: "calm_explainer", label: "Calm Documentary Explainer", url: "assets/bgm/calm_explainer.wav" },
      { id: "none", label: "ไม่ใส่เพลงพื้นหลัง", url: "" }
    ],
    sfx: [
      "whoosh", "pop", "chime", "boom", "rimshot", "cricket",
      "scratch", "slap", "siren", "alarm", "rpg", "tbc", "countdown", "fanfare"
    ],
    voices: [
      { id: "th-TH-NiwatNeural#boy1", label: "เด็กชาย 1 • ตัวเอก (วัยรุ่นสดใส ขี้โวยวาย • Edge ฟรี)", provider: "edge" },
      { id: "th-TH-NiwatNeural#boy2", label: "เด็กชาย 2 • ไอ้จืด (วัยรุ่นห้าว/นิ่ง ตบมุกกวน • Edge ฟรี)", provider: "edge" },
      { id: "th-TH-NiwatNeural", label: "นิวัฒน์ (ชาย • ปกติไม่แต่งโทน)", provider: "edge" },
      { id: "th-TH-PremwadeeNeural", label: "เปรมวดี (หญิง • ตัวเลือกเสริม)", provider: "edge" },
      { id: "en-US-AndrewNeural", label: "Andrew (English • Male Podcast)", provider: "edge" },
      { id: "en-US-AvaNeural", label: "Ava (English • Female Podcast)", provider: "edge" },
      { id: "Puck", label: "Gemini • Puck (เด็กชาย 1 — ขี้โวยวาย ปากไว ตลก เถียงมันส์)", provider: "gemini" },
      { id: "Charon", label: "Gemini • Charon (เด็กชาย 2 — วัยรุ่นหน้านิ่ง กวนๆ ตบมุกสวน)", provider: "gemini" },
      { id: "Fenrir", label: "Gemini • Fenrir (เด็กชายวัยรุ่นห้าว เถียงดุเดือด)", provider: "gemini" },
      { id: "Orus", label: "Gemini • Orus (เด็กชายเสียงนิ่ง จริงจัง)", provider: "gemini" },
      { id: "Kore", label: "Gemini • Kore (ชัด กระชับ ฟังง่าย)", provider: "gemini" },
      { id: "Aoede", label: "Gemini • Aoede (นุ่ม ลื่น เหมาะเล่าเรื่องยาว)", provider: "gemini" },
      { id: "Zephyr", label: "Gemini • Zephyr (สดใส พลังบวก)", provider: "gemini" },
      { id: "Leda", label: "Gemini • Leda (วัยรุ่น เป็นกันเอง)", provider: "gemini" }
    ],
    templates: [
      { id: "lemon_cut_hiv_30min", title: "ฉบับเต็ม 45 นาที (18 องก์ • 245 ฉาก • รวม 9 องก์เดิม + STI/Roleplay/Quiz 15 ข้อ)", theme: "storytime" },
      { id: "lemon_cut_hiv_9acts", title: "คลิปต้นฉบับเดิม: Lemon-Cut 9 องก์ (85 ฉาก • อนามัยเจริญพันธุ์ & HIV)", theme: "storytime" },
      { id: "notebooklm_ai_overview", title: "ตัวอย่างสั้น NotebookLM Overview (5 ฉาก • ทดสอบเรนเดอร์เร็ว)", theme: "notebooklm" }
    ]
  };

  const state = {
    backendOnline: false,
    catalog: null,
    project: null,
    selectedSceneIdx: 0,
    playing: false,
    globalTime: 0,
    lastTs: 0,
    activeAudioSceneIdx: -1,
    voAudio: new Audio(),
    bgmAudio: new Audio(),
    sfxAudio: new Audio(),
    renderingJobId: null,
    pollTimer: null,
    browserRecorder: null,
    browserRecChunks: [],
    audioCtx: null,
    mediaDest: null,
    audioWired: false,
    currentBgmUrl: "",
  };

  state.bgmAudio.loop = true;
  state.voAudio.crossOrigin = "anonymous";
  state.bgmAudio.crossOrigin = "anonymous";
  state.sfxAudio.crossOrigin = "anonymous";

  function ensureWebAudioMixer() {
    try {
      if (!state.audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        state.audioCtx = new AC();
        state.mediaDest = state.audioCtx.createMediaStreamDestination();
      }
      if (state.audioCtx.state === "suspended") {
        state.audioCtx.resume().catch(() => {});
      }
      if (!state.audioWired) {
        [state.voAudio, state.bgmAudio, state.sfxAudio].forEach((el) => {
          const src = state.audioCtx.createMediaElementSource(el);
          src.connect(state.audioCtx.destination);
          if (state.mediaDest) src.connect(state.mediaDest);
        });
        state.audioWired = true;
      }
    } catch (e) {}
  }

  // ==================== HELPERS ====================

  function normalizeRelUrl(u) {
    if (!u) return "";
    if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("blob:") || u.startsWith("data:")) return u;
    return u.replace(/^\/+/, "");
  }

  function showToast(msg, duration = 3200) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), duration);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function getTimeline() {
    return window.LemonRenderer.computeTimeline(state.project || { scenes: [] });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== AUDIO PREVIEW ENGINE ====================

  function stopPreviewAudio() {
    state.voAudio.pause();
    state.bgmAudio.pause();
    state.sfxAudio.pause();
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    state.activeAudioSceneIdx = -1;
    state.currentBgmUrl = "";
  }

  function pickMoodBgmId(sc) {
    const act = Number(sc?.act || 1);
    const low = String(sc?.title || "").toLowerCase();
    if (act === 16 || low.includes("quiz") || low.includes("เฉลย")) return "quiz_gameshow";
    if ([3, 10, 12, 13, 15].includes(act) || low.includes("sextortion") || low.includes("ธงแดง") || low.includes("red flag")) {
      return "cyber_tension";
    }
    if ([2, 4, 8, 14, 17].includes(act)) return "lofi_study";
    return "upbeat_indie";
  }

  function getBgmUrl(trackId, sc) {
    if (!trackId || trackId === "none" || !state.catalog) return "";
    const resolvedId = trackId === "auto_mood" ? pickMoodBgmId(sc) : trackId;
    const found = state.catalog.bgms.find((b) => b.id === resolvedId);
    return found ? normalizeRelUrl(found.url) : "";
  }

  function syncPreviewAudioForScene(entry, localT) {
    if (!state.playing || !entry || !state.project) return;
    const sc = entry.scene;

    // 1. Background Music (with Auto-Mood dynamic switching & smooth Auto-Ducking!)
    const bgmUrl = getBgmUrl(state.project.bgm?.track, sc);
    const baseVol = Number(state.project.bgm?.volume ?? 0.34);
    const duckedVol = state.project.bgm?.ducking ? baseVol * 0.55 : baseVol;

    if (bgmUrl && baseVol > 0.005) {
      if (state.currentBgmUrl !== bgmUrl) {
        state.currentBgmUrl = bgmUrl;
        state.bgmAudio.src = bgmUrl;
        state.bgmAudio.loop = true;
        state.bgmAudio.volume = Math.max(0, Math.min(1, duckedVol));
        state.bgmAudio.play().catch(() => {});
      }
      const speaking = (sc.audioUrl && !state.voAudio.paused) || ("speechSynthesis" in window && window.speechSynthesis.speaking);
      const targetVol = Math.max(0, Math.min(1, speaking ? duckedVol : baseVol));
      state.bgmAudio.volume = Math.max(0, Math.min(1, state.bgmAudio.volume + (targetVol - state.bgmAudio.volume) * 0.16));
      if (state.bgmAudio.paused) {
        state.bgmAudio.play().catch(() => {});
      }
    } else {
      state.bgmAudio.pause();
    }

    // 2. Scene changed -> trigger SFX & Voiceover
    if (state.activeAudioSceneIdx !== entry.index) {
      state.activeAudioSceneIdx = entry.index;

      // Smart SFX override for Quiz Show
      let fxName = sc.fx;
      const tUp = String(sc.title || "").toUpperCase();
      if (tUp.includes("QUIZ #")) fxName = "countdown";
      else if (String(sc.title || "").includes("เฉลย #")) fxName = "fanfare";

      if (state.project.sfxEnabled && fxName && fxName !== "none" && localT < 0.35) {
        state.sfxAudio.src = `assets/sfx/${fxName}.wav`;
        state.sfxAudio.volume = 0.42;
        state.sfxAudio.currentTime = 0;
        state.sfxAudio.play().catch(() => {});
      }

      // Voiceover MP3 (Backend Edge TTS) OR Browser Thai Web Speech fallback (GitHub Pages)
      if (sc.audioUrl) {
        if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
        state.voAudio.pause();
        state.voAudio.src = normalizeRelUrl(sc.audioUrl);
        state.voAudio.volume = 1.0;
        state.voAudio.currentTime = Math.max(0, localT - 0.06);
        state.voAudio.play().catch(() => {});
      } else if ("speechSynthesis" in window && sc.dialogue) {
        state.voAudio.pause();
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(sc.dialogue);
          u.lang = "th-TH";
          u.rate = sc.speaker === "host_b" ? 1.05 : 1.12;
          u.pitch = sc.speaker === "host_b" ? 0.85 : 1.08;
          window.speechSynthesis.speak(u);
        } catch (e) {}
      }
    }
  }

  // ==================== PLAYBACK LOOP ====================

  function playPreview() {
    if (!state.project || !state.project.scenes.length) return;
    ensureWebAudioMixer();
    const tl = getTimeline();
    if (state.globalTime >= tl.totalDuration - 0.05 || (state.selectedSceneIdx === 0 && !state.playing && state.globalTime <= 2.2)) {
      state.globalTime = 0;
    }
    state.playing = true;
    state.lastTs = 0;
    state.activeAudioSceneIdx = -1;
    document.getElementById("play-overlay").classList.add("hidden");
    document.getElementById("btn-play-pause").textContent = "หยุดชั่วคราว";
  }

  function pausePreview() {
    state.playing = false;
    stopPreviewAudio();
    document.getElementById("play-overlay").classList.remove("hidden");
    document.getElementById("btn-play-pause").textContent = "เล่นพรีวิว";
  }

  function seekToTime(sec) {
    const tl = getTimeline();
    state.globalTime = Math.max(0, Math.min(tl.totalDuration, sec));
    state.activeAudioSceneIdx = -1;
    const { entry } = window.LemonRenderer.findSceneAt(tl, state.globalTime);
    if (entry && entry.index !== state.selectedSceneIdx) {
      selectScene(entry.index, false);
    }
    renderNow();
  }

  function renderNow() {
    if (!state.project) return;
    const tl = getTimeline();
    const res = window.LemonRenderer.renderProjectFrame(ctx, state.project, state.globalTime, assetCache);

    document.getElementById("time-current").textContent = formatTime(state.globalTime);
    document.getElementById("time-total").textContent = formatTime(tl.totalDuration);
    const pct30 = Math.min(100, Math.round((tl.totalDuration / 1800) * 100));
    const badge30 = document.getElementById("target-30m-badge");
    if (badge30) {
      badge30.textContent = `${formatTime(tl.totalDuration)} / 30:00 นาที (${pct30}%)`;
    }
    const scrubber = document.getElementById("scrubber");
    scrubber.max = String(tl.totalDuration.toFixed(2));
    scrubber.value = String(state.globalTime.toFixed(2));

    if (res) {
      const entry = tl.entries[res.sceneIndex];
      document.getElementById("stage-scene-badge").textContent = `ฉาก #${res.sceneIndex + 1} / ${state.project.scenes.length} • ${entry.scene.speakerName || ""}`;
      if (state.playing) {
        syncPreviewAudioForScene(entry, res.localT);
        if (res.sceneIndex !== state.selectedSceneIdx) {
          state.selectedSceneIdx = res.sceneIndex;
          highlightActiveSceneUI();
          populateSceneEditor();
        }
      }
    }
  }

  function tick(ts) {
    if (state.playing && state.project && state.project.scenes.length) {
      if (!state.lastTs) state.lastTs = ts;
      const dt = Math.min(0.1, (ts - state.lastTs) / 1000);
      state.lastTs = ts;
      state.globalTime += dt;

      const tl = getTimeline();
      if (state.globalTime >= tl.totalDuration) {
        state.globalTime = tl.totalDuration;
        pausePreview();
        if (state.browserRecorder && state.browserRecorder.state === "recording") {
          stopBrowserWebMRecording();
        }
      }
    }
    renderNow();
    requestAnimationFrame(tick);
  }

  // ==================== PROJECT & UI BINDING ====================

  async function loadProject(proj, toastMsg) {
    pausePreview();
    state.project = proj;
    state.selectedSceneIdx = 0;
    const firstDur = Number(proj.scenes?.[0]?.duration || 4);
    state.globalTime = Math.min(2.0, firstDur * 0.45);

    document.getElementById("project-title-input").value = proj.title || "โปรเจกต์ใหม่";
    updateThemeButtons();
    populateAudioControls();
    renderSceneList();
    renderSceneStrip();
    renderActJumpStrip();
    updateVoiceStatusBadge();
    populateSceneEditor();

    await assetCache.preloadProject(proj);
    renderNow();
    if (toastMsg) showToast(toastMsg);
  }

  function updateVoiceStatusBadge() {
    if (!state.project) return;
    const total = state.project.scenes.length;
    const ready = state.project.scenes.filter((s) => Boolean(s.audioUrl)).length;
    const btnQuick = document.getElementById("btn-quick-sync");
    const btnSync = document.getElementById("btn-sync-voices");
    if (ready === total && total > 0) {
      if (btnQuick) btnQuick.textContent = `✓ เสียงพากย์พร้อม (${ready}/${total})`;
      if (btnSync) btnSync.textContent = `✓ เสียงพากย์ไทย Neural พร้อมครบ ${ready}/${total} ฉาก`;
    } else {
      if (btnQuick) btnQuick.textContent = `ซิงก์เสียงพากย์ (${ready}/${total})`;
      if (btnSync) btnSync.textContent = state.backendOnline ? "สร้างเสียงพากย์จริงทุกฉาก" : `พร้อมแล้ว ${ready}/${total} ฉาก`;
    }
  }

  function renderActJumpStrip() {
    const el = document.getElementById("act-jump-strip");
    if (!el || !state.project) return;
    const acts = [];
    const seen = new Set();
    (state.project.scenes || []).forEach((sc, idx) => {
      const a = Number(sc.act || 1);
      if (!seen.has(a)) {
        seen.add(a);
        const short = String(sc.chapter || `องก์ ${a}`).replace(/^องก์\s*\d+\s*:\s*/, "").slice(0, 16);
        acts.push({ act: a, idx, label: `องก์ ${a}`, title: sc.chapter || short });
      }
    });
    const curAct = Number(state.project.scenes[state.selectedSceneIdx]?.act || 1);
    el.innerHTML = acts
      .map(
        (item) =>
          `<button class="act-pill ${item.act === curAct ? "active" : ""}" data-act="${item.act}" data-idx="${item.idx}" title="${escapeHtml(item.title)}" type="button">${item.label}</button>`
      )
      .join("");
    el.querySelectorAll(".act-pill").forEach((btn) => {
      btn.addEventListener("click", () => selectScene(Number(btn.dataset.idx), true));
    });
  }

  function updateThemeButtons() {
    const isStory = state.project?.theme === "storytime";
    document.getElementById("theme-notebooklm").classList.toggle("active", !isStory);
    document.getElementById("theme-storytime").classList.toggle("active", isStory);

    const isPortrait = state.project?.aspectRatio === "9:16";
    document.getElementById("ratio-16-9").classList.toggle("active", !isPortrait);
    document.getElementById("ratio-9-16").classList.toggle("active", isPortrait);
    document.getElementById("canvas-wrap").classList.toggle("portrait", isPortrait);
    canvas.width = isPortrait ? 720 : 1280;
    canvas.height = isPortrait ? 1280 : 720;
  }

  function renderSceneStrip() {
    const strip = document.getElementById("scene-strip");
    if (!state.project) return;
    const tl = getTimeline();
    const hostAColor = state.project.hosts?.host_a?.color || "#F4C430";
    const hostBColor = state.project.hosts?.host_b?.color || "#2DD4BF";

    strip.innerHTML = tl.entries
      .map((e) => {
        const pct = (e.duration / tl.totalDuration) * 100;
        const col = e.scene.speaker === "host_b" ? hostBColor : hostAColor;
        const activeCls = e.index === state.selectedSceneIdx ? "active" : "";
        return `<div class="scene-strip-seg ${activeCls}" data-idx="${e.index}" style="width:${pct}%; background:${col}" title="ฉาก #${e.index + 1}: ${escapeHtml(e.scene.title || "")}"></div>`;
      })
      .join("");

    strip.querySelectorAll(".scene-strip-seg").forEach((el) => {
      el.addEventListener("click", () => selectScene(Number(el.dataset.idx), true));
    });
  }

  function renderSceneList() {
    const list = document.getElementById("scene-list");
    if (!state.project) return;
    const scenes = state.project.scenes || [];
    document.getElementById("scenes-count-label").textContent = `ลำดับฉาก (${scenes.length} ฉาก)`;

    const hostAColor = state.project.hosts?.host_a?.color || "#F4C430";
    const hostBColor = state.project.hosts?.host_b?.color || "#2DD4BF";

    list.innerHTML = scenes
      .map((sc, idx) => {
        const dotColor = sc.speaker === "host_b" ? hostBColor : hostAColor;
        const active = idx === state.selectedSceneIdx ? "active" : "";
        const syncedCls = sc.audioUrl ? "synced" : "";
        const durText = `${Number(sc.duration || 3.5).toFixed(1)}s${sc.audioUrl ? " ✓" : ""}`;
        return `
          <div class="scene-row ${active}" data-idx="${idx}">
            <span class="speaker-dot" style="background:${dotColor}"></span>
            <div class="scene-row-main">
              <div class="scene-row-title">#${idx + 1} ${escapeHtml(sc.title || sc.chapter || "ไม่มีหัวข้อ")}</div>
              <div class="scene-row-dialogue">${escapeHtml(sc.dialogue || "")}</div>
            </div>
            <span class="scene-row-dur ${syncedCls}">${durText}</span>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll(".scene-row").forEach((row) => {
      row.addEventListener("click", () => selectScene(Number(row.dataset.idx), true));
    });
  }

  function highlightActiveSceneUI() {
    document.querySelectorAll(".scene-row").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.idx) === state.selectedSceneIdx);
    });
    document.querySelectorAll(".scene-strip-seg").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.idx) === state.selectedSceneIdx);
    });
    const curAct = Number(state.project?.scenes?.[state.selectedSceneIdx]?.act || 1);
    document.querySelectorAll(".act-pill").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.act) === curAct);
    });
  }

  function selectScene(idx, jumpTime = true) {
    if (!state.project || !state.project.scenes.length) return;
    state.selectedSceneIdx = Math.max(0, Math.min(state.project.scenes.length - 1, idx));
    if (jumpTime) {
      const tl = getTimeline();
      const target = tl.entries[state.selectedSceneIdx];
      if (target) {
        const previewOffset = state.playing ? 0.02 : Math.min(2.0, target.duration * 0.45);
        state.globalTime = target.start + previewOffset;
        state.activeAudioSceneIdx = -1;
      }
    }
    highlightActiveSceneUI();
    populateSceneEditor();
    renderNow();
  }

  function populateSceneEditor() {
    if (!state.project || !state.project.scenes.length) return;
    const sc = state.project.scenes[state.selectedSceneIdx];
    if (!sc) return;

    document.getElementById("editor-scene-heading").textContent = `แก้ไขฉาก #${state.selectedSceneIdx + 1}`;
    const spSel = document.getElementById("ed-speaker");
    spSel.options[0].textContent = `Host A (${state.project.hosts.host_a.name})`;
    spSel.options[1].textContent = `Host B (${state.project.hosts.host_b.name})`;
    spSel.value = sc.speaker || "host_a";

    document.getElementById("ed-chapter").value = sc.chapter || "";
    document.getElementById("ed-dialogue").value = sc.dialogue || "";
    document.getElementById("ed-title").value = sc.title || "";
    document.getElementById("ed-bullets").value = (sc.bullets || []).join("\n");
    document.getElementById("ed-keystat").value = sc.keyStat || "";
    document.getElementById("ed-poptext").value = sc.popText || "";
    document.getElementById("ed-prop").value = sc.prop || "prop_school_star";
    document.getElementById("ed-fx").value = sc.fx || "whoosh";
    document.getElementById("ed-mood").value = sc.mood || "cheeky";
    document.getElementById("ed-cam").value = sc.cam || "still";
    document.getElementById("ed-layout").value = sc.layout || "split";
  }

  function populateAudioControls() {
    if (!state.project) return;
    const ha = state.project.hosts.host_a;
    const hb = state.project.hosts.host_b;
    document.getElementById("host-a-name").value = ha.name;
    document.getElementById("host-a-voice").value = ha.voice;
    document.getElementById("host-a-rate").value = ha.rate || "+4%";
    document.getElementById("host-a-pitch").value = ha.pitch || "+0Hz";

    document.getElementById("host-b-name").value = hb.name;
    document.getElementById("host-b-voice").value = hb.voice;
    document.getElementById("host-b-rate").value = hb.rate || "+4%";
    document.getElementById("host-b-pitch").value = hb.pitch || "+0Hz";

    document.getElementById("bgm-select").value = state.project.bgm?.track || "auto_mood";
    const vol = Number(state.project.bgm?.volume ?? 0.22);
    document.getElementById("bgm-volume").value = String(vol);
    document.getElementById("bgm-vol-label").textContent = `${Math.round(vol * 100)}%`;
    document.getElementById("toggle-ducking").checked = state.project.bgm?.ducking !== false;
    document.getElementById("toggle-sfx").checked = state.project.sfxEnabled !== false;
    document.getElementById("toggle-subs").checked = state.project.subtitlesEnabled !== false;
  }

  // ==================== CATALOG & DUAL-MODE DETECTION ====================

  async function fetchCatalog() {
    try {
      const res = await fetch("api/catalog");
      if (!res.ok) throw new Error("Static mode");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error("Static mode");
      state.catalog = await res.json();
      state.backendOnline = true;
    } catch (e) {
      state.backendOnline = false;
      state.catalog = JSON.parse(JSON.stringify(STATIC_CATALOG));
      document.getElementById("export-stage-label").textContent =
        'โหมดเว็บ GitHub Pages: กด "อัดวิดีโอ (.WebM)" ได้เลย หรือรัน ./start.sh บนเครื่องเพื่อเรนเดอร์ .MP4 + เสียงพากย์ไทย Neural ผ่าน FFmpeg';
      document.getElementById("btn-render-mp4").querySelector("span").textContent = "อัดวิดีโอ (.WebM)";
    }

    const tList = document.getElementById("template-list");
    tList.innerHTML = state.catalog.templates
      .map(
        (t) => `
        <button class="template-btn" data-tpl="${t.id}" type="button">
          <div class="t-name">${escapeHtml(t.title)}</div>
          <div class="t-sub">โหมดเริ่มต้น: ${t.theme === "storytime" ? "Lemon-Cut สีเทียน" : "NotebookLM สไลด์"}</div>
        </button>
      `
      )
      .join("");
    tList.querySelectorAll(".template-btn").forEach((b) => {
      b.addEventListener("click", () => loadTemplate(b.dataset.tpl));
    });

    const propSel = document.getElementById("ed-prop");
    propSel.innerHTML = state.catalog.sprites
      .filter((s) => s.startsWith("prop_"))
      .map((s) => `<option value="${s}">${s.replace("prop_", "")}</option>`)
      .join("");

    const fxSel = document.getElementById("ed-fx");
    fxSel.innerHTML = `<option value="none">ไม่มีเสียงเอฟเฟกต์</option>` + state.catalog.sfx.map((s) => `<option value="${s}">${s}</option>`).join("");

    const vHtml = state.catalog.voices.map((v) => `<option value="${v.id}">${v.label}</option>`).join("");
    document.getElementById("host-a-voice").innerHTML = vHtml;
    document.getElementById("host-b-voice").innerHTML = vHtml;

    refreshBgmDropdown();
  }

  function refreshBgmDropdown() {
    const bgmSel = document.getElementById("bgm-select");
    bgmSel.innerHTML = state.catalog.bgms.map((b) => `<option value="${b.id}">${escapeHtml(b.label)}</option>`).join("");
  }

  async function loadTemplate(id) {
    try {
      const url = state.backendOnline ? `api/templates/${id}` : `templates/${id}.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("โหลดเทมเพลตไม่สำเร็จ");
      const proj = await res.json();
      await loadProject(proj, `โหลด "${proj.title}" แล้ว (${proj.scenes.length} ฉาก)`);
    } catch (e) {
      showToast(e.message);
    }
  }

  // ==================== CLIENT-SIDE FALLBACK GENERATOR (FOR GITHUB PAGES) ====================

  function buildClientSideScenes(topic, sourceText, style, count) {
    const raw = (sourceText || topic || "").trim();
    const chunks = raw
      .split(/\n{2,}|\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 6);
    const items = chunks.length ? chunks : [topic || "หัวข้อสรุปความรู้"];
    const props = ["prop_school_star", "prop_shield", "prop_qbox", "prop_uu", "prop_consent", "prop_clinic", "prop_detective"];
    const out = [];
    const target = Math.max(3, Math.min(count, Math.max(items.length + 2, 6)));

    for (let i = 0; i < target; i++) {
      const body = items[i % items.length];
      const sp = i % 2 === 0 ? "host_a" : "host_b";
      const dialogue =
        i === 0
          ? `มาดูเรื่อง ${topic || body.slice(0, 32)} กันครับ ประเด็นสำคัญคือ ${body.slice(0, 110)}`
          : sp === "host_b"
          ? `เสริมตรงนี้เลยเพื่อน! ${body.slice(0, 125)}`
          : `ประเด็นต่อมาที่น่าสนใจมากคือ ${body.slice(0, 125)}`;
      out.push({
        id: `scene_gen_${i + 1}`,
        act: 1,
        chapter: `บทเพิ่ม: ${(topic || "เนื้อหาใหม่").slice(0, 22)}`,
        speaker: sp,
        speakerName: sp === "host_b" ? state.project?.hosts?.host_b?.name || "ไอ้จืด" : state.project?.hosts?.host_a?.name || "ตัวเอก",
        dialogue,
        title: body.slice(0, 40),
        bullets: [body.slice(0, 52), body.slice(52, 104) || "สรุปประเด็นสำคัญเพื่อนำไปใช้จริง"],
        popText: `POINT #${i + 1}`,
        keyStat: `ประเด็นที่ ${i + 1}`,
        mood: sp === "host_b" ? "deadpan" : "cheeky",
        cam: style === "storytime" ? "bounce" : "still",
        fx: sp === "host_b" ? "rimshot" : "pop",
        prop: props[i % props.length],
        bg: sp === "host_b" ? "#FFFDF5" : "#FFE135",
        bg2: sp === "host_b" ? "#FEF9C3" : "#FACC15",
        layout: i % 3 === 1 ? "stat" : "split",
        duration: Math.max(4.5, Number((dialogue.length / 13.5 + 0.5).toFixed(2))),
      });
    }
    return {
      title: topic || items[0].slice(0, 44),
      subtitle: "สร้างอัตโนมัติในเบราว์เซอร์",
      theme: style === "storytime" ? "storytime" : "notebooklm",
      hosts: state.project?.hosts,
      bgm: state.project?.bgm || { track: "auto_mood", volume: 0.22, ducking: true },
      sfxEnabled: true,
      subtitlesEnabled: true,
      scenes: out,
    };
  }

  // ==================== API / DUAL-MODE ACTIONS ====================

  async function handleFileUpload(file) {
    if (!file) return;
    if (!state.backendOnline) {
      if (file.name.toLowerCase().endsWith(".pdf")) {
        showToast("การอ่านไฟล์ .PDF ต้องรันผ่านเซิร์ฟเวอร์ ./start.sh ครับ (บน GitHub Pages อัปโหลด .txt/.md ได้ทันที)");
        return;
      }
      const text = await file.text();
      document.getElementById("gen-source-text").value = text;
      document.getElementById("source-char-count").textContent = `${text.length.toLocaleString()} ตัวอักษร`;
      document.getElementById("file-status-text").textContent = `นำเข้า "${file.name}" สำเร็จ (${text.length.toLocaleString()} ตัวอักษร)`;
      showToast(`นำเข้า ${file.name} สำเร็จ!`);
      return;
    }

    document.getElementById("file-status-text").textContent = `กำลังอ่านไฟล์ ${file.name}...`;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch("api/extract-file", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "อ่านไฟล์ไม่สำเร็จ");
      document.getElementById("gen-source-text").value = data.text;
      document.getElementById("source-char-count").textContent = `${data.chars.toLocaleString()} ตัวอักษร`;
      if (!document.getElementById("gen-topic").value.trim()) {
        document.getElementById("gen-topic").value = file.name.replace(/\.[^.]+$/, "");
      }
      document.getElementById("file-status-text").textContent = `นำเข้า "${file.name}" สำเร็จ (${data.chars.toLocaleString()} ตัวอักษร)`;
      showToast(`ดึงข้อความจาก ${file.name} สำเร็จ!`);
    } catch (e) {
      document.getElementById("file-status-text").textContent = `ผิดพลาด: ${e.message}`;
      showToast(e.message);
    }
  }

  async function handleGenerateScript() {
    const btn = document.getElementById("btn-generate-script");
    const sourceText = document.getElementById("gen-source-text").value.trim();
    const topic = document.getElementById("gen-topic").value.trim();
    const style = document.getElementById("gen-style").value;
    const targetScenes = Number(document.getElementById("gen-scenes").value);
    if (!sourceText && !topic) {
      showToast("กรุณาใส่หัวข้อหรือวางเนื้อหา/อัปโหลดเอกสารก่อนครับ");
      return;
    }

    btn.disabled = true;
    btn.textContent = "กำลังสร้างบท 2 โฮสต์...";
    try {
      let generatedProj;
      let engineLabel = "Client-side Smart Summarizer (โหมดเว็บ)";

      if (state.backendOnline) {
        const res = await fetch("api/generate-script", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceText,
            topic,
            style,
            targetScenes,
            provider: document.getElementById("llm-provider").value,
            apiKey: document.getElementById("llm-api-key").value.trim() || null,
            model: document.getElementById("llm-model").value.trim() || null,
            apiBaseUrl: document.getElementById("llm-base-url").value.trim() || null,
            hostAName: state.project?.hosts?.host_a?.name || "ตัวเอก",
            hostBName: state.project?.hosts?.host_b?.name || "ไอ้จืด",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "สร้างสคริปต์ไม่สำเร็จ");
        generatedProj = data.project;
        engineLabel = data.engine;
      } else {
        generatedProj = buildClientSideScenes(topic, sourceText, style, targetScenes);
      }

      document.getElementById("gen-engine-info").textContent = `สร้างด้วย: ${engineLabel}`;
      const genMode = document.getElementById("gen-mode")?.value || "append";
      if (genMode === "append" && state.project && state.project.scenes.length > 0) {
        const prevCount = state.project.scenes.length;
        const maxAct = Math.max(1, ...state.project.scenes.map((s) => Number(s.act) || 1));
        const newScenes = (generatedProj.scenes || []).map((sc, i) => ({
          ...sc,
          id: `scene_${String(prevCount + i + 1).padStart(3, "0")}`,
          act: maxAct + (Number(sc.act) || 1),
        }));
        state.project.scenes.push(...newScenes);
        await assetCache.preloadProject(state.project);
        renderSceneList();
        renderSceneStrip();
        selectScene(prevCount, true);
        showToast(`ต่อเพิ่มอีก ${newScenes.length} ฉากแล้ว (รวมทั้งหมด ${state.project.scenes.length} ฉาก)!`);
      } else {
        await loadProject(generatedProj, `สร้างสคริปต์ ${generatedProj.scenes.length} ฉากเสร็จแล้ว!`);
        if (state.backendOnline) await handleSynthesizeVoices(true);
      }
    } catch (e) {
      showToast(e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "สร้างบทพากย์ 2 โฮสต์ + ต่อเข้าไทม์ไลน์";
    }
  }

  const GEMINI_VOICE_SET = new Set(["Puck", "Charon", "Fenrir", "Kore", "Aoede", "Zephyr", "Orus", "Leda"]);

  const GEMINI_STYLE_CUES = {
    host_a: {
      shock: "shocked, loud energetic teenage boy exclaiming in disbelief while arguing with his best friend",
      panic: "panicked, fast-talking flustered teenage boy arguing defensively in a funny way",
      cheeky: "playful, teasing teenage boy bantering and joking with his buddy, upbeat and lively",
      serious: "sincere, earnest teenage boy speaking clearly and seriously to his friend",
      sparkle: "excited, cheerful teenage boy sharing good news enthusiastically",
      deadpan: "dry, unimpressed teenage boy delivering a flat sarcastic comeback",
      dry: "mildly annoyed, sarcastic teenage boy teasing back",
      tired: "exhausted teenage boy sighing after arguing, slower tired delivery",
      sketch_bw: "overdramatic teenage boy telling a suspenseful funny story",
    },
    host_b: {
      deadpan: "deadpan, sarcastic teenage boy roasting his best friend calmly with sharp comic timing",
      dry: "dry, unimpressed teenage boy giving a blunt witty comeback",
      cheeky: "teasing, mischievous teenage boy arguing back and poking fun at his friend",
      shock: "surprised teenage boy reacting suddenly while arguing with his friend",
      panic: "flustered teenage boy talking fast and firing back in an argument",
      serious: "calm, grounded teenage boy explaining facts clearly to his buddy",
      sparkle: "friendly, upbeat teenage boy hyping up his friend warmly",
      tired: "exasperated teenage boy sighing in disbelief at his friend",
      sketch_bw: "dramatic deadpan teenage boy narrating a twist",
    },
  };

  function getSelectedTtsProvider() {
    return document.getElementById("tts-provider-select")?.value || "edge";
  }

  function getSelectedGeminiModel() {
    return document.getElementById("tts-gemini-model")?.value || "gemini-3.8-flash-tts";
  }

  function getEffectiveGeminiKey() {
    const k1 = document.getElementById("tts-gemini-key")?.value?.trim();
    if (k1) return k1;
    const k2 = document.getElementById("llm-api-key")?.value?.trim();
    if (k2) return k2;
    return "";
  }

  function getGeminiStyleCue(speaker, mood) {
    const table = speaker === "host_b" ? GEMINI_STYLE_CUES.host_b : GEMINI_STYLE_CUES.host_a;
    return table[mood] || table.cheeky;
  }

  function pcm16ToWavBlob(base64Pcm, sampleRate = 24000) {
    const binStr = atob(base64Pcm);
    const pcmLen = binStr.length;
    const buffer = new ArrayBuffer(44 + pcmLen);
    const view = new DataView(buffer);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmLen, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeStr(36, "data");
    view.setUint32(40, pcmLen, true);
    const bytes = new Uint8Array(buffer, 44);
    for (let i = 0; i < pcmLen; i++) bytes[i] = binStr.charCodeAt(i);
    return {
      blob: new Blob([buffer], { type: "audio/wav" }),
      duration: Math.max(0.5, pcmLen / (sampleRate * 2)),
    };
  }

  async function synthesizeSceneWithGeminiBrowser(sc, host, apiKey, model) {
    const chosenVoice = GEMINI_VOICE_SET.has(host?.voice)
      ? host.voice
      : sc.speaker === "host_b"
      ? "Charon"
      : "Puck";
    const modelId = (model || "gemini-3.8-flash-tts").trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
    const pureText = String(sc.dialogue || "").trim();
    const styleCue = getGeminiStyleCue(sc.speaker, sc.mood || "cheeky");

    // CRITICAL: Put ONLY the verbatim spoken dialogue in parts[0].text!
    // Never prepend acting instructions inside text, or Gemini TTS will read them aloud.
    const buildPayload = (useMetadata) => ({
      contents: [
        {
          role: "user",
          parts: [
            useMetadata
              ? { text: pureText, speechMetadata: { style: styleCue } }
              : { text: pureText },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: chosenVoice },
          },
        },
      },
    });

    const callApi = async (useMetadata) =>
      fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(buildPayload(useMetadata)),
      });

    let useMetadata = modelId.startsWith("gemini-3.");
    let res = await callApi(useMetadata);

    if (!res.ok) {
      let errMsg = `Gemini TTS HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        errMsg = errJson?.error?.message || errMsg;
      } catch (e) {}

      // Fallback cleanly to pure verbatim dialogue if model rejects speechMetadata
      if (
        res.status === 400 &&
        useMetadata &&
        (errMsg.includes("speechMetadata") || errMsg.includes("Invalid JSON payload"))
      ) {
        useMetadata = false;
        res = await callApi(false);
        if (!res.ok) {
          let retryMsg = `Gemini TTS HTTP ${res.status}`;
          try {
            const retryJson = await res.json();
            retryMsg = retryJson?.error?.message || retryMsg;
          } catch (e) {}
          throw new Error(retryMsg);
        }
      } else {
        throw new Error(errMsg);
      }
    }

    const data = await res.json();
    let inline = null;
    for (const cand of data?.candidates || []) {
      for (const part of cand?.content?.parts || []) {
        if (part?.inlineData?.data) {
          inline = part.inlineData;
          break;
        }
      }
      if (inline) break;
    }
    if (!inline) throw new Error("Gemini TTS ไม่ส่งข้อมูลเสียงกลับมา กรุณาลองอีกครั้ง");

    const mimeLow = String(inline.mimeType || "audio/L16;codec=pcm;rate=24000").toLowerCase();
    const rateMatch = mimeLow.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;

    const bin = atob(inline.data);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);

    const isRiffWav =
      arr.length >= 4 &&
      arr[0] === 0x52 && // R
      arr[1] === 0x49 && // I
      arr[2] === 0x46 && // F
      arr[3] === 0x46;   // F
    const isWav = isRiffWav || mimeLow.includes("wav");

    let blobUrl;
    let voDur;
    if (isWav) {
      const blob = new Blob([arr], { type: "audio/wav" });
      blobUrl = URL.createObjectURL(blob);
      const fallbackDur = Math.max(0.5, Number(((arr.length - 44) / (sampleRate * 2)).toFixed(3)));
      voDur = await new Promise((resolve) => {
        const probe = new Audio(blobUrl);
        let settled = false;
        const finish = (v) => {
          if (!settled) {
            settled = true;
            resolve(v);
          }
        };
        probe.addEventListener("loadedmetadata", () =>
          finish(Number.isFinite(probe.duration) && probe.duration > 0 ? Number(probe.duration.toFixed(3)) : fallbackDur)
        );
        probe.addEventListener("error", () => finish(fallbackDur));
        setTimeout(() => finish(fallbackDur), 800);
      });
    } else if (mimeLow.includes("pcm") || mimeLow.includes("l16")) {
      const { blob, duration } = pcm16ToWavBlob(inline.data, sampleRate);
      blobUrl = URL.createObjectURL(blob);
      voDur = Number(duration.toFixed(3));
    } else {
      const blob = new Blob([arr], { type: inline.mimeType || "audio/wav" });
      blobUrl = URL.createObjectURL(blob);
      voDur = await new Promise((resolve) => {
        const probe = new Audio(blobUrl);
        probe.addEventListener("loadedmetadata", () => resolve(Number((probe.duration || 3.5).toFixed(3))));
        probe.addEventListener("error", () => resolve(3.5));
      });
    }

    return { url: blobUrl, duration: voDur, voice: chosenVoice };
  }

  function syncTtsProviderUI() {
    const provider = getSelectedTtsProvider();
    const box = document.getElementById("gemini-tts-box");
    if (box) box.style.display = provider === "gemini" ? "flex" : "none";

    if (!state.project) return;
    const ha = state.project.hosts.host_a;
    const hb = state.project.hosts.host_b;
    const hostASel = document.getElementById("host-a-voice");
    const hostBSel = document.getElementById("host-b-voice");

    if (provider === "gemini") {
      if (!GEMINI_VOICE_SET.has(ha.voice)) {
        ha.voice = "Puck";
        if (hostASel) hostASel.value = "Puck";
      }
      if (!GEMINI_VOICE_SET.has(hb.voice)) {
        hb.voice = "Charon";
        if (hostBSel) hostBSel.value = "Charon";
      }
    } else {
      if (GEMINI_VOICE_SET.has(ha.voice)) {
        ha.voice = "th-TH-NiwatNeural#boy1";
        if (hostASel) hostASel.value = "th-TH-NiwatNeural#boy1";
      }
      if (GEMINI_VOICE_SET.has(hb.voice)) {
        hb.voice = "th-TH-NiwatNeural#boy2";
        if (hostBSel) hostBSel.value = "th-TH-NiwatNeural#boy2";
      }
    }
  }

  async function handleTestGeminiCurrentScene() {
    if (!state.project || !state.project.scenes[state.selectedSceneIdx]) return;
    const provSel = document.getElementById("tts-provider-select");
    if (provSel && provSel.value !== "gemini") {
      provSel.value = "gemini";
      syncTtsProviderUI();
    }

    const sc = state.project.scenes[state.selectedSceneIdx];
    if (!sc.dialogue || !sc.dialogue.trim()) {
      showToast("ฉากนี้ยังไม่มีบทพูดครับ");
      return;
    }

    const apiKey = getEffectiveGeminiKey();
    const model = getSelectedGeminiModel();
    const host = sc.speaker === "host_b" ? state.project.hosts.host_b : state.project.hosts.host_a;
    const btn = document.getElementById("btn-test-gemini-scene");

    if (!apiKey && !state.backendOnline) {
      showToast("กรุณาใส่ Gemini API Key ในช่องด้านบนก่อนกดทดสอบครับ", 4500);
      document.getElementById("tts-gemini-key")?.focus();
      return;
    }

    btn.disabled = true;
    btn.textContent = "กำลังสร้างเสียง Gemini TTS ฉากนี้...";
    try {
      let voUrl, voDur, usedVoice;
      if (apiKey) {
        const res = await synthesizeSceneWithGeminiBrowser(sc, host, apiKey, model);
        voUrl = res.url;
        voDur = res.duration;
        usedVoice = res.voice;
      } else {
        const singleProj = { ...state.project, scenes: [sc] };
        const resp = await fetch("api/synthesize-voices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project: singleProj,
            ttsProvider: "gemini",
            apiKey: null,
            geminiModel: model,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || "สร้างเสียง Gemini TTS ไม่สำเร็จ");
        const updated = data.project?.scenes?.[0];
        voUrl = updated.audioUrl;
        voDur = updated.audioDuration;
        usedVoice = host.voice;
      }

      sc.audioUrl = voUrl;
      sc.audioDuration = voDur;
      sc.duration = Number(Math.max(1.8, (voDur || 3.0) + 0.35).toFixed(3));

      renderSceneList();
      renderSceneStrip();
      updateVoiceStatusBadge();

      const tl = getTimeline();
      const target = tl.entries[state.selectedSceneIdx];
      if (target) {
        state.globalTime = target.start;
        state.activeAudioSceneIdx = -1;
      }
      playPreview();
      showToast(`ทดสอบเสียง Gemini TTS (${usedVoice} • mood: ${sc.mood || "cheeky"}) สำเร็จ (${voDur.toFixed(1)}s)!`, 4200);
    } catch (e) {
      showToast(`Gemini TTS ผิดพลาด: ${e.message}`, 5500);
    } finally {
      btn.disabled = false;
      btn.textContent = "ทดสอบเสียงฉากนี้ด้วย Gemini TTS";
    }
  }

  async function handleSynthesizeVoices(autoPlay = false) {
    if (!state.project || !state.project.scenes.length) return;
    const total = state.project.scenes.length;
    const ready = state.project.scenes.filter((s) => Boolean(s.audioUrl)).length;
    const ttsProvider = getSelectedTtsProvider();
    const geminiModel = getSelectedGeminiModel();
    const apiKey = getEffectiveGeminiKey();

    if (!state.backendOnline) {
      if (ttsProvider === "gemini") {
        if (!apiKey) {
          showToast("กรุณาใส่ Gemini API Key ในแท็บ 3 ก่อนสังเคราะห์เสียง Gemini TTS ครับ", 4500);
          return;
        }
        const curAct = Number(state.project.scenes[state.selectedSceneIdx]?.act || 1);
        const actTargets = state.project.scenes
          .map((sc, idx) => ({ sc, idx }))
          .filter((x) => Number(x.sc.act || 1) === curAct && x.sc.dialogue?.trim());
        const btn1 = document.getElementById("btn-sync-voices");
        btn1.disabled = true;
        try {
          for (let i = 0; i < actTargets.length; i++) {
            const { sc } = actTargets[i];
            const host = sc.speaker === "host_b" ? state.project.hosts.host_b : state.project.hosts.host_a;
            btn1.textContent = `กำลังพากย์องก์ ${curAct} ด้วย Gemini (${i + 1}/${actTargets.length})...`;
            const res = await synthesizeSceneWithGeminiBrowser(sc, host, apiKey, geminiModel);
            sc.audioUrl = res.url;
            sc.audioDuration = res.duration;
            sc.duration = Number(Math.max(1.8, res.duration + 0.35).toFixed(3));
            if (i < actTargets.length - 1) {
              await new Promise((r) => setTimeout(r, 350));
            }
          }
          renderSceneList();
          renderSceneStrip();
          renderNow();
          showToast(`พากย์องก์ ${curAct} (${actTargets.length} ฉาก) ด้วย Gemini TTS สำเร็จแล้ว!`);
          if (autoPlay) playPreview();
        } catch (e) {
          showToast(`Gemini TTS ผิดพลาด: ${e.message}`, 5500);
        } finally {
          btn1.disabled = false;
          updateVoiceStatusBadge();
        }
        return;
      }

      if (ready === total) {
        showToast(`✓ เสียงพากย์ไทย Neural จริงพร้อมครบทั้ง ${ready}/${total} ฉากแล้ว! กดเล่นพรีวิวได้เลยครับ`);
      } else {
        showToast(`มีเสียงพากย์จริงแล้ว ${ready}/${total} ฉาก (ฉากใหม่ที่เพิ่งเพิ่มจะใช้เสียงไทยเบราว์เซอร์อัตโนมัติ)`);
      }
      if (autoPlay) playPreview();
      return;
    }

    const btn1 = document.getElementById("btn-sync-voices");
    const btn2 = document.getElementById("btn-quick-sync");
    btn1.disabled = true;
    btn2.disabled = true;
    btn1.textContent =
      ttsProvider === "gemini"
        ? "กำลังสังเคราะห์เสียงพากย์ไทย Gemini TTS..."
        : "กำลังสังเคราะห์เสียงพากย์ไทย...";
    btn2.textContent = "กำลังซิงก์เสียง...";

    try {
      const res = await fetch("api/synthesize-voices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: state.project,
          ttsProvider,
          apiKey: apiKey || null,
          geminiModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "สร้างเสียงพากย์ไม่สำเร็จ");
      state.project = data.project;
      renderSceneList();
      renderSceneStrip();
      updateVoiceStatusBadge();
      renderNow();
      showToast(`ซิงก์เสียงพากย์ไทยจริง (${ttsProvider}) ครบ ${state.project.scenes.length} ฉากแล้ว! (${data.totalDuration} วิ)`);
      if (autoPlay) {
        state.globalTime = 0;
        playPreview();
      }
    } catch (e) {
      showToast(e.message);
    } finally {
      btn1.disabled = false;
      btn2.disabled = false;
      updateVoiceStatusBadge();
    }
  }

  // Browser-side .WebM recording (captures Canvas + REAL Studio Voiceover MP3s + Auto-Mood BGM + SFX!)
  function startBrowserWebMRecording() {
    if (typeof MediaRecorder === "undefined" || !canvas.captureStream) {
      showToast("เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโออัตโนมัติ");
      return;
    }
    ensureWebAudioMixer();
    const fpsChoice = Number(document.getElementById("export-fps-select")?.value || 24);
    const vStream = canvas.captureStream(fpsChoice);
    const tracks = [...vStream.getVideoTracks()];
    if (state.mediaDest && state.mediaDest.stream.getAudioTracks().length) {
      tracks.push(...state.mediaDest.stream.getAudioTracks());
    }
    const combined = new MediaStream(tracks);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
      ? "video/webm;codecs=vp9,opus"
      : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    state.browserRecChunks = [];
    state.browserRecorder = new MediaRecorder(combined, { mimeType: mime });
    state.browserRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) state.browserRecChunks.push(e.data);
    };
    state.browserRecorder.onstop = () => {
      const blob = new Blob(state.browserRecChunks, { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const vid = document.getElementById("rendered-video");
      vid.src = url;
      document.getElementById("btn-download-mp4").href = url;
      document.getElementById("btn-download-mp4").download = `lemon_cut_v3_${Date.now()}.webm`;
      document.getElementById("btn-download-mp4").textContent = "ดาวน์โหลดไฟล์ .WebM (พร้อมเสียงพากย์ + BGM)";
      document.getElementById("btn-download-srt").style.display = "none";
      document.getElementById("rendered-video-wrap").classList.add("visible");
      document.getElementById("btn-render-mp4").querySelector("span").textContent = "อัดวิดีโอ (.WebM)";
      document.getElementById("export-stage-label").textContent = "บันทึกวิดีโอ .WebM พร้อมเสียงพากย์จริง + BGM + SFX สำเร็จแล้ว!";
      showToast("บันทึกไฟล์วิดีโอ .WebM พร้อมเสียงครบแล้ว!");
    };
    state.browserRecorder.start();
    document.getElementById("btn-render-mp4").querySelector("span").textContent = "หยุดและบันทึก .WebM";
    document.getElementById("export-stage-label").textContent = "กำลังอัดวิดีโอ + เสียงพากย์ไทย Neural + BGM + SFX... กดปุ่มเดิมอีกครั้งเมื่อต้องการหยุดและบันทึก";
    if (!state.playing) playPreview();
  }

  function stopBrowserWebMRecording() {
    if (state.browserRecorder && state.browserRecorder.state === "recording") {
      state.browserRecorder.stop();
    }
  }

  async function handleStartRenderMP4() {
    if (!state.project || !state.project.scenes.length) return;

    if (!state.backendOnline) {
      if (state.browserRecorder && state.browserRecorder.state === "recording") {
        stopBrowserWebMRecording();
      } else {
        startBrowserWebMRecording();
      }
      return;
    }

    pausePreview();
    const btn = document.getElementById("btn-render-mp4");
    const resChoice = document.getElementById("export-res-select").value;
    const fpsChoice = Number(document.getElementById("export-fps-select")?.value || 24);
    btn.disabled = true;
    btn.textContent = "กำลังเรนเดอร์...";

    document.getElementById("rendered-video-wrap").classList.remove("visible");
    document.getElementById("export-progress-fill").style.width = "4%";
    document.getElementById("export-pct").textContent = "4%";
    document.getElementById("export-stage-label").textContent = "กำลังส่งงานเรนเดอร์เข้าคิว FFmpeg...";
    document.getElementById("export-card").scrollIntoView({ behavior: "smooth", block: "nearest" });

    try {
      const res = await fetch("api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: state.project,
          resolution: resChoice,
          aspectRatio: state.project.aspectRatio || "16:9",
          fps: fpsChoice,
          ttsProvider: getSelectedTtsProvider(),
          apiKey: getEffectiveGeminiKey() || null,
          geminiModel: getSelectedGeminiModel(),
          includeSrt: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "เริ่มเรนเดอร์ไม่สำเร็จ");
      state.renderingJobId = data.jobId;
      pollRenderStatus(data.jobId);
    } catch (e) {
      showToast(e.message);
      btn.disabled = false;
      btn.textContent = "เรนเดอร์ไฟล์ .MP4";
    }
  }

  function pollRenderStatus(jobId) {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      try {
        const res = await fetch(`api/render/${jobId}`);
        const job = await res.json();
        document.getElementById("export-progress-fill").style.width = `${job.progress || 0}%`;
        document.getElementById("export-pct").textContent = `${job.progress || 0}%`;
        document.getElementById("export-stage-label").textContent = job.stageLabel || "";

        if (job.status === "done") {
          clearInterval(state.pollTimer);
          const btn = document.getElementById("btn-render-mp4");
          btn.disabled = false;
          btn.textContent = "เรนเดอร์ไฟล์ .MP4";

          if (job.project) {
            state.project = job.project;
            renderSceneList();
            renderSceneStrip();
          }

          const vid = document.getElementById("rendered-video");
          const mp4Url = normalizeRelUrl(job.mp4Url);
          vid.src = mp4Url;
          document.getElementById("btn-download-mp4").href = mp4Url;
          document.getElementById("btn-download-mp4").textContent = "ดาวน์โหลดไฟล์ .MP4";
          document.getElementById("btn-download-mp4").download = `${(state.project.title || "lemon_cut").slice(0, 32)}.mp4`;
          if (job.srtUrl) {
            document.getElementById("btn-download-srt").href = normalizeRelUrl(job.srtUrl);
            document.getElementById("btn-download-srt").style.display = "inline-flex";
          } else {
            document.getElementById("btn-download-srt").style.display = "none";
          }
          document.getElementById("export-meta").textContent = `${job.fileSizeMb} MB • ${formatTime(job.totalDuration)}`;
          document.getElementById("rendered-video-wrap").classList.add("visible");
          showToast("เรนเดอร์ไฟล์วิดีโอ .MP4 สำเร็จพร้อมดาวน์โหลดแล้ว!");
        } else if (job.status === "error") {
          clearInterval(state.pollTimer);
          const btn = document.getElementById("btn-render-mp4");
          btn.disabled = false;
          btn.textContent = "เรนเดอร์ไฟล์ .MP4";
          showToast(`เรนเดอร์ไม่สำเร็จ: ${job.error}`, 5000);
        }
      } catch (e) {}
    }, 900);
  }

  // ==================== EVENT LISTENERS ====================

  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
      });
    });

    document.getElementById("project-title-input").addEventListener("input", (e) => {
      if (state.project) {
        state.project.title = e.target.value;
        renderNow();
      }
    });

    document.getElementById("theme-notebooklm").addEventListener("click", () => {
      if (!state.project) return;
      state.project.theme = "notebooklm";
      updateThemeButtons();
      renderNow();
    });
    document.getElementById("theme-storytime").addEventListener("click", () => {
      if (!state.project) return;
      state.project.theme = "storytime";
      updateThemeButtons();
      renderNow();
    });

    document.getElementById("ratio-16-9").addEventListener("click", () => {
      if (!state.project) return;
      state.project.aspectRatio = "16:9";
      updateThemeButtons();
      renderNow();
    });
    document.getElementById("ratio-9-16").addEventListener("click", () => {
      if (!state.project) return;
      state.project.aspectRatio = "9:16";
      updateThemeButtons();
      renderNow();
    });

    document.getElementById("btn-render-mp4").addEventListener("click", handleStartRenderMP4);

    const dropzone = document.getElementById("file-dropzone");
    const fileInput = document.getElementById("file-input");
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("dragover"); });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files[0]) handleFileUpload(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener("change", (e) => { if (e.target.files[0]) handleFileUpload(e.target.files[0]); });

    document.getElementById("gen-source-text").addEventListener("input", (e) => {
      document.getElementById("source-char-count").textContent = `${e.target.value.length.toLocaleString()} ตัวอักษร`;
    });

    document.getElementById("btn-generate-script").addEventListener("click", handleGenerateScript);

    const bindSceneField = (id, updater) => {
      const el = document.getElementById(id);
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        if (!state.project || !state.project.scenes[state.selectedSceneIdx]) return;
        const sc = state.project.scenes[state.selectedSceneIdx];
        updater(sc, el.value);
        renderSceneList();
        renderSceneStrip();
        renderNow();
      });
    };

    bindSceneField("ed-speaker", (sc, v) => {
      sc.speaker = v;
      sc.speakerName = v === "host_b" ? state.project.hosts.host_b.name : state.project.hosts.host_a.name;
      sc.audioUrl = null;
    });
    bindSceneField("ed-chapter", (sc, v) => (sc.chapter = v));
    bindSceneField("ed-dialogue", (sc, v) => { sc.dialogue = v; sc.audioUrl = null; });
    bindSceneField("ed-title", (sc, v) => (sc.title = v));
    bindSceneField("ed-bullets", (sc, v) => { sc.bullets = v.split("\n").map((s) => s.trim()).filter(Boolean); });
    bindSceneField("ed-keystat", (sc, v) => (sc.keyStat = v));
    bindSceneField("ed-poptext", (sc, v) => (sc.popText = v));
    bindSceneField("ed-prop", (sc, v) => {
      sc.prop = v;
      assetCache.loadUrl(`assets/sprites/${v}.png`).then(renderNow);
    });
    bindSceneField("ed-fx", (sc, v) => (sc.fx = v));
    bindSceneField("ed-mood", (sc, v) => (sc.mood = v));
    bindSceneField("ed-cam", (sc, v) => (sc.cam = v));
    bindSceneField("ed-layout", (sc, v) => (sc.layout = v));

    document.getElementById("ed-image-upload").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f || !state.project) return;
      let imgUrl;
      if (state.backendOnline) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("api/upload-media?kind=image", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) return;
        imgUrl = normalizeRelUrl(data.url);
      } else {
        imgUrl = URL.createObjectURL(f);
      }
      const sc = state.project.scenes[state.selectedSceneIdx];
      sc.customImageUrl = imgUrl;
      await assetCache.loadUrl(imgUrl);
      renderNow();
      showToast("อัปโหลดภาพประกอบฉากนี้แล้ว!");
    });

    document.getElementById("btn-clear-custom-img").addEventListener("click", () => {
      const sc = state.project?.scenes[state.selectedSceneIdx];
      if (sc) {
        sc.customImageUrl = null;
        document.getElementById("ed-image-upload").value = "";
        renderNow();
      }
    });

    document.getElementById("btn-add-scene").addEventListener("click", () => {
      if (!state.project) return;
      const nextIdx = state.project.scenes.length + 1;
      const sp = nextIdx % 2 === 0 ? "host_b" : "host_a";
      state.project.scenes.push({
        id: `scene_${String(nextIdx).padStart(3, "0")}`,
        act: Math.max(1, ...state.project.scenes.map((s) => Number(s.act) || 1)),
        chapter: `ฉากใหม่ #${nextIdx}`,
        speaker: sp,
        speakerName: sp === "host_b" ? state.project.hosts.host_b.name : state.project.hosts.host_a.name,
        dialogue: "พิมพ์บทพูดของฉากนี้ที่นี่ครับ",
        title: "หัวข้อสไลด์ใหม่",
        bullets: ["ประเด็นสำคัญข้อที่ 1", "ประเด็นสำคัญข้อที่ 2"],
        popText: "NEW SLIDE",
        keyStat: "",
        mood: "cheeky",
        cam: "still",
        fx: "whoosh",
        prop: "prop_school_star",
        bg: "#FFE135",
        bg2: "#FACC15",
        layout: "split",
        duration: 5.0,
      });
      renderSceneList();
      renderSceneStrip();
      selectScene(state.project.scenes.length - 1, true);
    });

    document.getElementById("btn-dup-scene").addEventListener("click", () => {
      if (!state.project || !state.project.scenes.length) return;
      const clone = JSON.parse(JSON.stringify(state.project.scenes[state.selectedSceneIdx]));
      clone.id = `scene_${Date.now()}`;
      state.project.scenes.splice(state.selectedSceneIdx + 1, 0, clone);
      renderSceneList();
      renderSceneStrip();
      selectScene(state.selectedSceneIdx + 1, true);
    });

    document.getElementById("btn-del-scene").addEventListener("click", () => {
      if (!state.project || state.project.scenes.length <= 1) {
        showToast("ต้องมีอย่างน้อย 1 ฉากครับ");
        return;
      }
      state.project.scenes.splice(state.selectedSceneIdx, 1);
      state.selectedSceneIdx = Math.max(0, state.selectedSceneIdx - 1);
      renderSceneList();
      renderSceneStrip();
      selectScene(state.selectedSceneIdx, true);
    });

    const bindHost = (hostKey, field, id) => {
      const el = document.getElementById(id);
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        if (!state.project) return;
        state.project.hosts[hostKey][field] = el.value;
        if (field === "name") {
          state.project.scenes.forEach((sc) => { if (sc.speaker === hostKey) sc.speakerName = el.value; });
          populateSceneEditor();
        } else {
          state.project.scenes.forEach((sc) => { if (sc.speaker === hostKey) sc.audioUrl = null; });
        }
        renderNow();
      });
    };
    bindHost("host_a", "name", "host-a-name");
    bindHost("host_a", "voice", "host-a-voice");
    bindHost("host_a", "rate", "host-a-rate");
    bindHost("host_a", "pitch", "host-a-pitch");
    bindHost("host_b", "name", "host-b-name");
    bindHost("host_b", "voice", "host-b-voice");
    bindHost("host_b", "rate", "host-b-rate");
    bindHost("host_b", "pitch", "host-b-pitch");

    document.getElementById("bgm-select").addEventListener("change", (e) => { if (state.project) state.project.bgm.track = e.target.value; });
    document.getElementById("bgm-volume").addEventListener("input", (e) => {
      const v = Number(e.target.value);
      document.getElementById("bgm-vol-label").textContent = `${Math.round(v * 100)}%`;
      if (state.project) state.project.bgm.volume = v;
    });
    document.getElementById("bgm-upload").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f || !state.project) return;
      let bgmId, bgmUrl;
      if (state.backendOnline) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("api/upload-media?kind=bgm", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) return;
        bgmId = data.id;
        bgmUrl = normalizeRelUrl(data.url);
      } else {
        bgmId = `local_${Date.now()}`;
        bgmUrl = URL.createObjectURL(f);
      }
      state.catalog.bgms.push({ id: bgmId, label: `ไฟล์ของคุณ: ${f.name}`, url: bgmUrl });
      refreshBgmDropdown();
      state.project.bgm.track = bgmId;
      document.getElementById("bgm-select").value = bgmId;
      showToast("อัปโหลดเพลง BGM สำเร็จ!");
    });
    document.getElementById("toggle-ducking").addEventListener("change", (e) => { if (state.project) state.project.bgm.ducking = e.target.checked; });
    document.getElementById("toggle-sfx").addEventListener("change", (e) => { if (state.project) state.project.sfxEnabled = e.target.checked; });
    document.getElementById("toggle-subs").addEventListener("change", (e) => { if (state.project) { state.project.subtitlesEnabled = e.target.checked; renderNow(); } });

    document.getElementById("tts-provider-select")?.addEventListener("change", syncTtsProviderUI);
    document.getElementById("btn-test-gemini-scene")?.addEventListener("click", handleTestGeminiCurrentScene);
    document.getElementById("btn-sync-voices").addEventListener("click", () => handleSynthesizeVoices(false));
    document.getElementById("btn-quick-sync").addEventListener("click", () => handleSynthesizeVoices(true));

    document.getElementById("play-overlay").addEventListener("click", playPreview);
    document.getElementById("canvas-wrap").addEventListener("click", (e) => {
      if (e.target.id === "preview-canvas") { if (state.playing) pausePreview(); else playPreview(); }
    });
    document.getElementById("btn-play-pause").addEventListener("click", () => { if (state.playing) pausePreview(); else playPreview(); });
    document.getElementById("btn-prev-scene").addEventListener("click", () => selectScene(state.selectedSceneIdx - 1, true));
    document.getElementById("btn-next-scene").addEventListener("click", () => selectScene(state.selectedSceneIdx + 1, true));
    document.getElementById("btn-restart").addEventListener("click", () => { seekToTime(0); playPreview(); });
    document.getElementById("scrubber").addEventListener("input", (e) => seekToTime(Number(e.target.value)));

    // Save / Load Project JSON
    document.getElementById("btn-save-json").addEventListener("click", () => {
      if (!state.project) return;
      const blob = new Blob([JSON.stringify(state.project, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lemon_cut_project_${state.project.scenes.length}scenes.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`บันทึกโปรเจกต์ (${state.project.scenes.length} ฉาก) เป็นไฟล์ .json แล้ว!`);
    });

    const loadJsonInput = document.getElementById("load-json-input");
    document.getElementById("btn-load-json").addEventListener("click", () => loadJsonInput.click());
    loadJsonInput.addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const proj = JSON.parse(await f.text());
        if (!proj.scenes || !Array.isArray(proj.scenes)) throw new Error("รูปแบบไฟล์โปรเจกต์ไม่ถูกต้อง");
        await loadProject(proj, `เปิดโปรเจกต์ "${proj.title}" (${proj.scenes.length} ฉาก) สำเร็จ!`);
      } catch (err) {
        showToast(`เปิดไฟล์ไม่สำเร็จ: ${err.message}`);
      }
      loadJsonInput.value = "";
    });

    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); if (state.playing) pausePreview(); else playPreview(); }
    });
  }

  async function init() {
    bindEvents();
    await fetchCatalog();
    await loadTemplate("lemon_cut_hiv_30min");
    requestAnimationFrame(tick);
  }

  init();
})();
