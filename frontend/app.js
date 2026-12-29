/**
 * Lemon-Cut NotebookLM Studio — Frontend Application Controller.
 * Connects:
 *   - Source ingestion (PDF/TXT upload, Topic, Gemini/OpenAI/Built-in 2-host script generator)
 *   - Storyboard & Scene Editor (live preview sync, custom image upload, sprite & SFX selector)
 *   - Audio Preview Engine (real synthesized per-scene MP3s + live looping BGM with ducking + SFX WAVs)
 *   - Background FFmpeg MP4 + SRT export with real-time progress polling & inline playback
 */
(function () {
  "use strict";

  const canvas = document.getElementById("preview-canvas");
  const ctx = canvas.getContext("2d");
  const assetCache = window.LemonRenderer.createAssetCache();

  const state = {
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
  };

  state.bgmAudio.loop = true;

  // ==================== HELPERS ====================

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

  // ==================== AUDIO PREVIEW ENGINE ====================

  function stopPreviewAudio() {
    state.voAudio.pause();
    state.bgmAudio.pause();
    state.sfxAudio.pause();
    state.activeAudioSceneIdx = -1;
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
    return found ? found.url : "";
  }

  function syncPreviewAudioForScene(entry, localT) {
    if (!state.playing || !entry || !state.project) return;
    const sc = entry.scene;

    // 1. Background Music (with Auto-Mood dynamic switching!)
    const bgmUrl = getBgmUrl(state.project.bgm?.track, sc);
    const baseVol = Number(state.project.bgm?.volume ?? 0.22);
    const duckedVol = state.project.bgm?.ducking ? baseVol * 0.42 : baseVol;

    if (bgmUrl && baseVol > 0.005) {
      if (!state.bgmAudio.src.endsWith(bgmUrl)) {
        state.bgmAudio.src = bgmUrl;
      }
      const speaking = sc.audioUrl && !state.voAudio.paused;
      state.bgmAudio.volume = Math.max(0, Math.min(1, speaking ? duckedVol : baseVol));
      if (state.bgmAudio.paused) {
        state.bgmAudio.play().catch(() => {});
      }
    } else {
      state.bgmAudio.pause();
    }

    // 2. Scene changed -> trigger SFX & Voiceover
    if (state.activeAudioSceneIdx !== entry.index) {
      state.activeAudioSceneIdx = entry.index;

      // SFX
      if (state.project.sfxEnabled && sc.fx && sc.fx !== "none" && localT < 0.25) {
        state.sfxAudio.src = `/assets/sfx/${sc.fx}.wav`;
        state.sfxAudio.volume = 0.42;
        state.sfxAudio.currentTime = 0;
        state.sfxAudio.play().catch(() => {});
      }

      // Voiceover MP3 (if synthesized)
      if (sc.audioUrl) {
        state.voAudio.pause();
        state.voAudio.src = sc.audioUrl;
        state.voAudio.volume = 1.0;
        const seekTo = Math.max(0, localT - 0.06);
        state.voAudio.currentTime = seekTo;
        state.voAudio.play().catch(() => {});
      } else {
        state.voAudio.pause();
      }
    }
  }

  // ==================== PLAYBACK LOOP ====================

  function playPreview() {
    if (!state.project || !state.project.scenes.length) return;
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
    populateSceneEditor();

    await assetCache.preloadProject(proj);
    renderNow();
    if (toastMsg) showToast(toastMsg);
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
        return `<div class="scene-strip-seg ${activeCls}" data-idx="${e.index}" style="width:${pct}%; background:${col}" title="ฉาก #${e.index + 1}: ${e.scene.title || ""}"></div>`;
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

    document.getElementById("bgm-select").value = state.project.bgm?.track || "lofi_study";
    const vol = Number(state.project.bgm?.volume ?? 0.22);
    document.getElementById("bgm-volume").value = String(vol);
    document.getElementById("bgm-vol-label").textContent = `${Math.round(vol * 100)}%`;
    document.getElementById("toggle-ducking").checked = state.project.bgm?.ducking !== false;
    document.getElementById("toggle-sfx").checked = state.project.sfxEnabled !== false;
    document.getElementById("toggle-subs").checked = state.project.subtitlesEnabled !== false;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== API ACTIONS ====================

  async function fetchCatalog() {
    const res = await fetch("/api/catalog");
    state.catalog = await res.json();

    // Populate templates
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

    // Populate props
    const propSel = document.getElementById("ed-prop");
    propSel.innerHTML = state.catalog.sprites
      .filter((s) => s.startsWith("prop_"))
      .map((s) => `<option value="${s}">${s.replace("prop_", "")}</option>`)
      .join("");

    // Populate SFX
    const fxSel = document.getElementById("ed-fx");
    fxSel.innerHTML = `<option value="none">ไม่มีเสียงเอฟเฟกต์</option>` + state.catalog.sfx.map((s) => `<option value="${s}">${s}</option>`).join("");

    // Populate Voices
    const vHtml = state.catalog.voices.map((v) => `<option value="${v.id}">${v.label}</option>`).join("");
    document.getElementById("host-a-voice").innerHTML = vHtml;
    document.getElementById("host-b-voice").innerHTML = vHtml;

    // Populate BGM
    refreshBgmDropdown();
  }

  function refreshBgmDropdown() {
    const bgmSel = document.getElementById("bgm-select");
    bgmSel.innerHTML = state.catalog.bgms.map((b) => `<option value="${b.id}">${escapeHtml(b.label)}</option>`).join("");
  }

  async function loadTemplate(id) {
    try {
      const res = await fetch(`/api/templates/${id}`);
      if (!res.ok) throw new Error("โหลดเทมเพลตไม่สำเร็จ");
      const proj = await res.json();
      await loadProject(proj, `โหลดเทมเพลต "${proj.title}" แล้ว (${proj.scenes.length} ฉาก)`);
    } catch (e) {
      showToast(e.message);
    }
  }

  async function handleFileUpload(file) {
    if (!file) return;
    document.getElementById("file-status-text").textContent = `กำลังอ่านไฟล์ ${file.name}...`;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch("/api/extract-file", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "อ่านไฟล์ไม่สำเร็จ");
      const ta = document.getElementById("gen-source-text");
      ta.value = data.text;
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
    const payload = {
      sourceText: document.getElementById("gen-source-text").value.trim(),
      topic: document.getElementById("gen-topic").value.trim(),
      style: document.getElementById("gen-style").value,
      targetScenes: Number(document.getElementById("gen-scenes").value),
      provider: document.getElementById("llm-provider").value,
      apiKey: document.getElementById("llm-api-key").value.trim() || null,
      model: document.getElementById("llm-model").value.trim() || null,
      apiBaseUrl: document.getElementById("llm-base-url").value.trim() || null,
      hostAName: state.project?.hosts?.host_a?.name || "พี่นัท",
      hostBName: state.project?.hosts?.host_b?.name || "น้องพลอย",
    };
    if (!payload.sourceText && !payload.topic) {
      showToast("กรุณาใส่หัวข้อหรือวางเนื้อหา/อัปโหลด PDF ก่อนครับ");
      return;
    }

    btn.disabled = true;
    btn.textContent = "กำลังสร้างบท 2 โฮสต์...";
    try {
      const res = await fetch("/api/generate-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "สร้างสคริปต์ไม่สำเร็จ");
      document.getElementById("gen-engine-info").textContent = `สร้างด้วย: ${data.engine}`;

      const genMode = document.getElementById("gen-mode")?.value || "append";
      if (genMode === "append" && state.project && state.project.scenes.length > 0) {
        const prevCount = state.project.scenes.length;
        const maxAct = Math.max(1, ...state.project.scenes.map((s) => Number(s.act) || 1));
        const newScenes = (data.project.scenes || []).map((sc, i) => ({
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
        await loadProject(data.project, `สร้างสคริปต์ ${data.project.scenes.length} ฉากเสร็จแล้ว! กำลังสร้างเสียงพากย์จริง...`);
        await handleSynthesizeVoices(true);
      }
    } catch (e) {
      showToast(e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "สร้างบทพากย์ 2 โฮสต์ + ต่อเข้าไทม์ไลน์";
    }
  }

  async function handleSynthesizeVoices(autoPlay = false) {
    if (!state.project || !state.project.scenes.length) return;
    const btn1 = document.getElementById("btn-sync-voices");
    const btn2 = document.getElementById("btn-quick-sync");
    btn1.disabled = true;
    btn2.disabled = true;
    btn1.textContent = "กำลังสังเคราะห์เสียงพากย์ไทย...";
    btn2.textContent = "กำลังซิงก์เสียง...";

    try {
      const res = await fetch("/api/synthesize-voices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project: state.project, ttsProvider: "edge" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "สร้างเสียงพากย์ไม่สำเร็จ");
      state.project = data.project;
      renderSceneList();
      renderSceneStrip();
      renderNow();
      showToast(`ซิงก์เสียงพากย์ไทยจริงครบ ${state.project.scenes.length} ฉากแล้ว! (${data.totalDuration} วิ)`);
      if (autoPlay) {
        state.globalTime = 0;
        playPreview();
      }
    } catch (e) {
      showToast(e.message);
    } finally {
      btn1.disabled = false;
      btn2.disabled = false;
      btn1.textContent = "สร้างเสียงพากย์จริงทุกฉากเพื่อฟังพรีวิว";
      btn2.textContent = "ซิงก์เสียงพากย์จริง";
    }
  }

  async function handleStartRenderMP4() {
    if (!state.project || !state.project.scenes.length) return;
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
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: state.project,
          resolution: resChoice,
          aspectRatio: state.project.aspectRatio || "16:9",
          fps: fpsChoice,
          ttsProvider: "edge",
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
        const res = await fetch(`/api/render/${jobId}`);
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
          vid.src = job.mp4Url;
          document.getElementById("btn-download-mp4").href = job.mp4Url;
          document.getElementById("btn-download-mp4").download = `${(state.project.title || "lemon_cut").slice(0, 32)}.mp4`;
          if (job.srtUrl) {
            document.getElementById("btn-download-srt").href = job.srtUrl;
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
      } catch (e) {
        // ignore transient poll hiccup
      }
    }, 900);
  }

  // ==================== EVENT LISTENERS ====================

  function bindEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
      });
    });

    // Topbar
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

    // Source Dropzone
    const dropzone = document.getElementById("file-dropzone");
    const fileInput = document.getElementById("file-input");
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files[0]) handleFileUpload(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener("change", (e) => {
      if (e.target.files[0]) handleFileUpload(e.target.files[0]);
    });

    document.getElementById("gen-source-text").addEventListener("input", (e) => {
      document.getElementById("source-char-count").textContent = `${e.target.value.length.toLocaleString()} ตัวอักษร`;
    });

    document.getElementById("btn-generate-script").addEventListener("click", handleGenerateScript);

    // Scene Editor bindings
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
      sc.audioUrl = null; // mark for re-synthesis
    });
    bindSceneField("ed-chapter", (sc, v) => (sc.chapter = v));
    bindSceneField("ed-dialogue", (sc, v) => {
      sc.dialogue = v;
      sc.audioUrl = null;
    });
    bindSceneField("ed-title", (sc, v) => (sc.title = v));
    bindSceneField("ed-bullets", (sc, v) => {
      sc.bullets = v
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    });
    bindSceneField("ed-keystat", (sc, v) => (sc.keyStat = v));
    bindSceneField("ed-poptext", (sc, v) => (sc.popText = v));
    bindSceneField("ed-prop", (sc, v) => {
      sc.prop = v;
      assetCache.loadUrl(`/assets/sprites/${v}.png`).then(renderNow);
    });
    bindSceneField("ed-fx", (sc, v) => (sc.fx = v));
    bindSceneField("ed-mood", (sc, v) => (sc.mood = v));
    bindSceneField("ed-cam", (sc, v) => (sc.cam = v));
    bindSceneField("ed-layout", (sc, v) => (sc.layout = v));

    // Scene custom image upload
    document.getElementById("ed-image-upload").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f || !state.project) return;
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/upload-media?kind=image", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) {
        const sc = state.project.scenes[state.selectedSceneIdx];
        sc.customImageUrl = data.url;
        await assetCache.loadUrl(data.url);
        renderNow();
        showToast("อัปโหลดภาพประกอบฉากนี้แล้ว!");
      }
    });

    document.getElementById("btn-clear-custom-img").addEventListener("click", () => {
      const sc = state.project?.scenes[state.selectedSceneIdx];
      if (sc) {
        sc.customImageUrl = null;
        document.getElementById("ed-image-upload").value = "";
        renderNow();
      }
    });

    // Add / Duplicate / Delete Scene
    document.getElementById("btn-add-scene").addEventListener("click", () => {
      if (!state.project) return;
      const nextIdx = state.project.scenes.length + 1;
      const sp = nextIdx % 2 === 0 ? "host_b" : "host_a";
      state.project.scenes.push({
        id: `scene_${String(nextIdx).padStart(3, "0")}`,
        act: 1,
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
        bg: "#0F172A",
        bg2: "#1E293B",
        layout: "split",
        duration: 4.0,
      });
      renderSceneList();
      renderSceneStrip();
      selectScene(state.project.scenes.length - 1, true);
    });

    document.getElementById("btn-dup-scene").addEventListener("click", () => {
      if (!state.project || !state.project.scenes.length) return;
      const cur = state.project.scenes[state.selectedSceneIdx];
      const clone = JSON.parse(JSON.stringify(cur));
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

    // Audio Studio Controls
    const bindHost = (hostKey, field, id) => {
      const el = document.getElementById(id);
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        if (!state.project) return;
        state.project.hosts[hostKey][field] = el.value;
        if (field === "name") {
          state.project.scenes.forEach((sc) => {
            if (sc.speaker === hostKey) sc.speakerName = el.value;
          });
          populateSceneEditor();
        } else {
          state.project.scenes.forEach((sc) => {
            if (sc.speaker === hostKey) sc.audioUrl = null;
          });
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

    document.getElementById("bgm-select").addEventListener("change", (e) => {
      if (state.project) state.project.bgm.track = e.target.value;
    });
    document.getElementById("bgm-volume").addEventListener("input", (e) => {
      const v = Number(e.target.value);
      document.getElementById("bgm-vol-label").textContent = `${Math.round(v * 100)}%`;
      if (state.project) state.project.bgm.volume = v;
    });
    document.getElementById("bgm-upload").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f || !state.project) return;
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/upload-media?kind=bgm", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) {
        state.catalog.bgms.push({ id: data.id, label: `ไฟล์ของคุณ: ${data.filename}`, url: data.url });
        refreshBgmDropdown();
        state.project.bgm.track = data.id;
        document.getElementById("bgm-select").value = data.id;
        showToast("อัปโหลดเพลง BGM สำเร็จ!");
      }
    });
    document.getElementById("toggle-ducking").addEventListener("change", (e) => {
      if (state.project) state.project.bgm.ducking = e.target.checked;
    });
    document.getElementById("toggle-sfx").addEventListener("change", (e) => {
      if (state.project) state.project.sfxEnabled = e.target.checked;
    });
    document.getElementById("toggle-subs").addEventListener("change", (e) => {
      if (state.project) {
        state.project.subtitlesEnabled = e.target.checked;
        renderNow();
      }
    });

    document.getElementById("btn-sync-voices").addEventListener("click", () => handleSynthesizeVoices(false));
    document.getElementById("btn-quick-sync").addEventListener("click", () => handleSynthesizeVoices(true));

    // Player Transport
    document.getElementById("play-overlay").addEventListener("click", playPreview);
    document.getElementById("canvas-wrap").addEventListener("click", (e) => {
      if (e.target.id === "preview-canvas") {
        if (state.playing) pausePreview();
        else playPreview();
      }
    });
    document.getElementById("btn-play-pause").addEventListener("click", () => {
      if (state.playing) pausePreview();
      else playPreview();
    });
    document.getElementById("btn-prev-scene").addEventListener("click", () => selectScene(state.selectedSceneIdx - 1, true));
    document.getElementById("btn-next-scene").addEventListener("click", () => selectScene(state.selectedSceneIdx + 1, true));
    document.getElementById("btn-restart").addEventListener("click", () => {
      seekToTime(0);
      playPreview();
    });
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
        const txt = await f.text();
        const proj = JSON.parse(txt);
        if (!proj.scenes || !Array.isArray(proj.scenes)) throw new Error("รูปแบบไฟล์โปรเจกต์ไม่ถูกต้อง");
        await loadProject(proj, `เปิดโปรเจกต์ "${proj.title}" (${proj.scenes.length} ฉาก) สำเร็จ!`);
      } catch (err) {
        showToast(`เปิดไฟล์ไม่สำเร็จ: ${err.message}`);
      }
      loadJsonInput.value = "";
    });

    // Spacebar shortcut
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (state.playing) pausePreview();
        else playPreview();
      }
    });
  }

  // ==================== BOOT ====================

  async function init() {
    bindEvents();
    await fetchCatalog();
    // Load the full 18-Act 45-minute master edition (includes all 85 original scenes!) by default
    await loadTemplate("lemon_cut_hiv_30min");
    requestAnimationFrame(tick);
  }

  init();
})();
