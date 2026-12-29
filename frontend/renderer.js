/**
 * Lemon-Cut Studio v3 — Broadcast-Grade HTML5 Canvas Video Renderer
 * Supports 16:9 (Landscape) & 9:16 (Portrait TikTok/Reels/Shorts) identically in live preview and FFmpeg MP4 export!
 *
 * Upgraded Cinematic Stage Engine (6 dynamic visual modes + zero extra API tokens):
 *   1. Act Title Bumper Overlay    : Punchy animated Chapter Title Card on the opening 1.15s of every new Act (Acts 1–18)
 *   2. Quiz Show Stage             : Game-show spotlights, live 3–2–1 countdown bar, A/B/C/D cards, celebratory Confetti burst on answers
 *   3. Smartphone Chat Stage       : Animated dark smartphone UI with popping chat bubbles & cyber warning banner (Act 12 / Sextortion / Grooming)
 *   4. Myth/Fact & Flag Stamp      : Spring-slammed rubber stamps ("MYTH! พัง!", "FACT! ชัวร์!", "RED FLAG!", "GREEN FLAG!")
 *   5. Two-Character Banter + Meme : Both ตัวเอก & ไอ้จืด on screen with spring overshoot entrances, mirror-flip layout variety, & deadpan spotlight cut-in
 *   6. Animated Backgrounds & FX   : Moving comic stripes, swirling spotlights, emotion particles (stars, bolts, sweat, siren flashes), diagonal transitions
 */
(function (global) {
  "use strict";

  function assetUrl(rel) {
    const base = typeof window !== "undefined" && window.LEMON_ASSET_BASE ? window.LEMON_ASSET_BASE : "";
    return base + rel;
  }

  const FONT_DISPLAY = '"Kanit", "Noto Sans Thai", "Loma", sans-serif';
  const FONT_BODY = '"Sarabun", "Noto Sans Thai", "Garuda", sans-serif';
  const FONT_MONO = '"Inter", "Noto Sans Thai", monospace';

  const thaiSegmenter =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter("th", { granularity: "word" })
      : null;

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function easeOutCubic(x) {
    const t = clamp01(x);
    return 1 - Math.pow(1 - t, 3);
  }

  function easeOutBack(x) {
    const t = clamp01(x);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeInOutQuad(x) {
    const t = clamp01(x);
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function segmentText(text) {
    if (!text) return [];
    if (thaiSegmenter) {
      return Array.from(thaiSegmenter.segment(text), (s) => s.segment);
    }
    return text.split(/(\s+)/);
  }

  function wrapThaiText(ctx, text, maxWidth, maxLines = 4) {
    if (!text) return [];
    const tokens = segmentText(String(text).trim());
    const lines = [];
    let current = "";

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const test = current + tok;
      if (ctx.measureText(test).width > maxWidth && current.trim()) {
        if (lines.length >= maxLines - 1) {
          let rest = (current + tokens.slice(i).join("")).trim();
          if (ctx.measureText(rest).width > maxWidth) {
            while (ctx.measureText(rest + "…").width > maxWidth && rest.length > 4) {
              rest = rest.slice(0, -1);
            }
            rest += "…";
          }
          lines.push(rest);
          return lines;
        }
        lines.push(current.trim());
        current = tok.trimStart();
      } else {
        current = test;
      }
    }
    if (current.trim()) lines.push(current.trim());
    return lines.slice(0, maxLines);
  }

  function wrapThaiTextFull(ctx, text, maxWidth) {
    if (!text) return [];
    const tokens = segmentText(String(text).trim());
    const lines = [];
    let current = "";

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const test = current + tok;
      if (ctx.measureText(test).width > maxWidth && current.trim()) {
        lines.push(current.trim());
        current = tok.trimStart();
      } else {
        current = test;
      }
    }
    if (current.trim()) lines.push(current.trim());
    return lines;
  }

  function fitSingleLineFont(ctx, text, maxWidth, weight, maxPx, minPx, family) {
    const clean = String(text || "");
    let size = Math.max(minPx, Math.round(maxPx));
    while (size > minPx) {
      ctx.font = `${weight} ${size}px ${family}`;
      if (ctx.measureText(clean).width <= maxWidth) break;
      size -= 1;
    }
    ctx.font = `${weight} ${size}px ${family}`;
    return { fontSize: size, width: ctx.measureText(clean).width };
  }

  function createAssetCache() {
    const map = new Map();

    function loadUrl(url) {
      if (!url) return Promise.resolve(null);
      if (map.has(url)) return map.get(url).promise;
      const img = new Image();
      img.crossOrigin = "anonymous";
      const entry = { img, loaded: false, promise: null };
      entry.promise = new Promise((resolve) => {
        img.onload = () => {
          entry.loaded = true;
          resolve(img);
        };
        img.onerror = () => {
          entry.loaded = false;
          resolve(null);
        };
        img.src = url;
      });
      map.set(url, entry);
      return entry.promise;
    }

    function get(url) {
      const entry = map.get(url);
      if (entry && entry.loaded && entry.img.naturalWidth > 0) return entry.img;
      return null;
    }

    async function preloadProject(project) {
      const urls = new Set([
        assetUrl("assets/sprites/protag_shock.png"),
        assetUrl("assets/sprites/protag_cheeky.png"),
        assetUrl("assets/sprites/protag_serious.png"),
        assetUrl("assets/sprites/protag_dry.png"),
        assetUrl("assets/sprites/jued_tea.png"),
        assetUrl("assets/sprites/jued_point.png"),
        assetUrl("assets/sprites/prop_deco_lemon.png"),
        assetUrl("assets/sprites/prop_deco_corner.png"),
      ]);
      (project.scenes || []).forEach((sc) => {
        if (sc.prop) urls.add(assetUrl(`assets/sprites/${sc.prop}.png`));
        if (sc.customImageUrl) urls.add(sc.customImageUrl);
      });
      await Promise.all(Array.from(urls).map((u) => loadUrl(u)));
    }

    return { loadUrl, get, preloadProject };
  }

  function computeTimeline(project) {
    let cursor = 0;
    const entries = (project.scenes || []).map((sc, idx) => {
      const dur = Math.max(1.2, Number(sc.duration) || 3.5);
      const start = cursor;
      cursor += dur;
      return { scene: sc, index: idx, start, end: cursor, duration: dur };
    });
    return { entries, totalDuration: Math.max(0.1, cursor) };
  }

  function findSceneAt(timeline, globalTime) {
    const t = Math.max(0, Math.min(timeline.totalDuration - 0.0001, globalTime));
    for (let i = 0; i < timeline.entries.length; i++) {
      const e = timeline.entries[i];
      if (t >= e.start && t < e.end) {
        return { entry: e, localT: t - e.start, prevEntry: i > 0 ? timeline.entries[i - 1] : null };
      }
    }
    const last = timeline.entries[timeline.entries.length - 1];
    return { entry: last, localT: last ? last.duration : 0, prevEntry: null };
  }

  // ==================== STAGE CLASSIFICATION & HELPERS ====================

  function detectStageMode(sc) {
    const title = String(sc.title || "");
    const titleUp = title.toUpperCase();
    const popUp = String(sc.popText || "").toUpperCase();
    const chap = String(sc.chapter || "");

    if (titleUp.includes("QUIZ #") || popUp.includes("QUIZ #") || popUp.includes("FINAL QUIZ")) {
      return "quiz_question";
    }
    if (title.includes("เฉลย #") || title.includes("เฉลย:") || popUp.includes("เฉลย:")) {
      return "quiz_answer";
    }
    if (
      sc.prop === "prop_sextortion" ||
      titleUp.includes("SEXTORTION") ||
      titleUp.includes("GROOMING") ||
      title.includes("ฟิชชิ่ง") ||
      title.includes("รูปลับ") ||
      title.includes("แชท") ||
      popUp.includes("SEXTORTION") ||
      popUp.includes("GROOMING")
    ) {
      return "cyber_chat";
    }
    return "standard";
  }

  function detectRubberStamp(sc) {
    const title = String(sc.title || "");
    const titleUp = title.toUpperCase();
    const pop = String(sc.popText || "");
    const popUp = pop.toUpperCase();

    if (titleUp.includes("MYTH:") || titleUp.includes("MYTH VS")) {
      return { text: "MYTH! ความเชื่อผิด", color: "#EF4444", bg: "rgba(239,68,68,0.16)" };
    }
    if (titleUp.includes("FACT:")) {
      return { text: "FACT! ความจริง", color: "#10B981", bg: "rgba(16,185,129,0.18)" };
    }
    if (title.includes("ธงแดง") || titleUp.includes("RED FLAG") || popUp.includes("RED FLAG") || popUp.includes("GASLIGHTING")) {
      return { text: "RED FLAG!", color: "#EF4444", bg: "rgba(239,68,68,0.18)" };
    }
    if (title.includes("ธงเขียว") || titleUp.includes("GREEN FLAG") || popUp.includes("GREEN FLAG")) {
      return { text: "GREEN FLAG!", color: "#10B981", bg: "rgba(16,185,129,0.18)" };
    }
    return null;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawCoverImage(ctx, img, x, y, w, h, zoom = 1.0) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(w / iw, h / ih) * zoom;
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  function drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, accent) {
    const barH = Math.max(6, Math.round(Math.min(w, h) * 0.008));
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fillRect(0, h - barH, w, barH);
    const pct = clamp01(globalTime / Math.max(0.01, totalDuration));
    ctx.fillStyle = accent || "#F59E0B";
    ctx.fillRect(0, h - barH, w * pct, barH);

    // Draw subtle chapter tick marks only where Act changes (cleaner for 245 scenes!)
    let acc = 0;
    let lastAct = null;
    ctx.fillStyle = "rgba(11, 15, 23, 0.78)";
    (project.scenes || []).forEach((sc, i) => {
      if (i > 0 && sc.act !== lastAct) {
        const x = (acc / Math.max(0.01, totalDuration)) * w;
        ctx.fillRect(x, h - barH, 3, barH);
      }
      lastAct = sc.act;
      acc += sc.duration || 3;
    });
  }

  function getChibiSpriteUrl(sc, forceSpeaker = null) {
    const sp = forceSpeaker || sc.speaker;
    if (sp === "host_b") {
      return sc.fx === "cricket" || sc.mood === "deadpan"
        ? assetUrl("assets/sprites/jued_tea.png")
        : assetUrl("assets/sprites/jued_point.png");
    }
    if (sc.mood === "shock" || sc.mood === "panic" || sc.mood === "sketch_bw") return assetUrl("assets/sprites/protag_shock.png");
    if (sc.mood === "serious") return assetUrl("assets/sprites/protag_serious.png");
    if (sc.mood === "dry" || sc.mood === "tired") return assetUrl("assets/sprites/protag_dry.png");
    return assetUrl("assets/sprites/protag_cheeky.png");
  }

  // ==================== ANIMATED BACKGROUNDS & EMOTION PARTICLES ====================

  function drawAnimatedComicBackdrop(ctx, w, h, sc, localT, globalTime) {
    const flashSwap = sc.cam === "zoom_slam" && sc.bg === "#ef4444" && Math.floor(localT * 10) % 2 === 1;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, flashSwap ? sc.bg2 || "#0f172a" : sc.bg || "#ffe135");
    grad.addColorStop(1, flashSwap ? sc.bg || "#ef4444" : sc.bg2 || "#facc15");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Moving diagonal subtle comic stripes
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
    const stripeW = Math.max(46, Math.round(w * 0.048));
    const drift = (globalTime * 28) % (stripeW * 2);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.28);
    const diag = Math.hypot(w, h);
    for (let x = -diag; x < diag; x += stripeW * 2) {
      ctx.fillRect(x + drift, -diag, stripeW, diag * 2);
    }
    ctx.restore();

    // Subtle animated comic halftone dots
    const unit = Math.min(w, h) / 720;
    const step = 44 * unit;
    const dotShift = (globalTime * 10) % step;
    ctx.fillStyle = "rgba(15, 23, 42, 0.055)";
    for (let gx = -step + dotShift; gx < w + step; gx += step) {
      for (let gy = 20 * unit; gy < h; gy += step) {
        ctx.beginPath();
        ctx.arc(gx, gy, 2.8 * unit, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Soft studio vignette to pull focus toward center stage
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(10,15,28,0.22)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  function drawSpeedLines(ctx, w, h, t, color) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.004);
    const maxR = Math.hypot(w, h) * 0.62;
    const minR = Math.min(w, h) * 0.31;
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + Math.sin(t * 14 + i) * 0.03;
      const r1 = minR + ((i * 37 + Math.floor(t * 120)) % 90);
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
      ctx.lineTo(Math.cos(ang) * maxR, Math.sin(ang) * maxR);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawEmotionParticles(ctx, w, h, sc, localT, globalTime) {
    const unit = Math.min(w, h) / 720;
    const mood = sc.mood || "cheeky";
    const fx = sc.fx || "";

    // 1. Siren / Alarm alternating red & blue emergency glow at top corners
    if (fx === "siren" || fx === "alarm") {
      const pulse = Math.sin(globalTime * 14) > 0;
      ctx.save();
      const gL = ctx.createRadialGradient(0, 0, 10, 0, 0, w * 0.42);
      gL.addColorStop(0, pulse ? "rgba(239, 68, 68, 0.42)" : "rgba(59, 130, 246, 0.16)");
      gL.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gL;
      ctx.fillRect(0, 0, w, h * 0.6);

      const gR = ctx.createRadialGradient(w, 0, 10, w, 0, w * 0.42);
      gR.addColorStop(0, !pulse ? "rgba(239, 68, 68, 0.42)" : "rgba(59, 130, 246, 0.34)");
      gR.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gR;
      ctx.fillRect(0, 0, w, h * 0.6);
      ctx.restore();
    }

    // 2. Sparkle / Chime twinkling 4-point golden stars
    if (mood === "sparkle" || fx === "chime" || fx === "fanfare") {
      ctx.save();
      for (let i = 0; i < 10; i++) {
        const px = ((i * 197 + 83) % 92 + 4) / 100 * w;
        const py = (((i * 131 + 41) % 62 + 8) / 100 * h) - ((globalTime * 18 + i * 25) % 45);
        const s = (0.55 + 0.55 * Math.sin(globalTime * 5.2 + i * 1.4)) * unit;
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(s, s);
        ctx.rotate(globalTime * 0.9 + i);
        ctx.fillStyle = i % 2 === 0 ? "#FFE135" : "#2DD4BF";
        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          const ox = Math.cos(a) * 13, oy = Math.sin(a) * 13;
          const ix = Math.cos(a + Math.PI / 4) * 4.5, iy = Math.sin(a + Math.PI / 4) * 4.5;
          if (k === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
          ctx.lineTo(ix, iy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 3. Shock / Panic floating comic exclamation & lightning bolts
    if (mood === "shock" || mood === "panic") {
      ctx.save();
      ctx.font = `800 ${Math.round(34 * unit)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const marks = ["!", "?!", "⚡", "!"];
      marks.forEach((m, i) => {
        const px = w * (0.12 + i * 0.25);
        const py = h * 0.16 + Math.sin(globalTime * 9 + i * 2.1) * 10 * unit;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.sin(globalTime * 7 + i) * 0.18);
        ctx.lineWidth = 5 * unit;
        ctx.strokeStyle = "#0F172A";
        ctx.strokeText(m, 0, 0);
        ctx.fillStyle = i % 2 === 0 ? "#FFE135" : "#FB7185";
        ctx.fillText(m, 0, 0);
        ctx.restore();
      });
      ctx.restore();
    }
  }

  function drawRubberStamp(ctx, w, h, stamp, localT, isPortrait) {
    if (!stamp) return;
    const unit = Math.min(w, h) / 720;
    const slamT = clamp01((localT - 0.18) / 0.22);
    if (slamT <= 0.01) return;
    const scale = 2.1 - 1.1 * easeOutBack(slamT);
    const alpha = Math.min(1, slamT * 2.5);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(isPortrait ? w * 0.72 : w * 0.50, isPortrait ? h * 0.21 : h * 0.14);
    ctx.rotate(-0.12);
    ctx.scale(scale, scale);

    ctx.font = `800 ${Math.round(25 * unit)}px ${FONT_DISPLAY}`;
    const tw = ctx.measureText(stamp.text).width + 40 * unit;
    const th = 50 * unit;

    ctx.fillStyle = stamp.bg;
    ctx.strokeStyle = stamp.color;
    ctx.lineWidth = 5 * unit;
    drawRoundedRect(ctx, -tw / 2, -th / 2, tw, th, 10 * unit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = stamp.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stamp.text, 0, 2 * unit);
    ctx.restore();
  }

  // ==================== SPECIAL STAGE 1: QUIZ SHOW (ACT 16) ====================

  function drawConfetti(ctx, w, h, localT, globalTime) {
    const colors = ["#FFE135", "#2DD4BF", "#FB7185", "#38BDF8", "#A3E635", "#F97316"];
    ctx.save();
    for (let i = 0; i < 38; i++) {
      const seed = i * 73.13;
      const startX = ((Math.sin(seed) * 0.5 + 0.5) * 0.94 + 0.03) * w;
      const fallSpeed = 120 + (i % 6) * 42;
      const y = ((localT * fallSpeed + (i * 47) % h) % (h + 60)) - 30;
      const x = startX + Math.sin(globalTime * 4 + i) * 24;
      const rot = globalTime * (3 + (i % 4)) + i;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-7, -4, 14, 8);
      ctx.restore();
    }
    ctx.restore();
  }

  function renderQuizShowStage(ctx, w, h, project, entry, localT, globalTime, totalDuration, cache, isAnswer) {
    const isPortrait = h > w;
    const sc = entry.scene;
    const dur = entry.duration;
    const progress = clamp01(localT / dur);
    const enterSpring = easeOutBack(clamp01(localT / 0.42));
    const unit = Math.min(w, h) / 720;
    const talking = localT > 0.06 && localT < Math.max(0.5, (sc.audioDuration || dur * 0.88) + 0.05);

    // 1. TV Game Show Studio Background + Sweeping Spotlights
    const bg = ctx.createLinearGradient(0, 0, w, h);
    if (isAnswer) {
      bg.addColorStop(0, "#052E2B");
      bg.addColorStop(0.5, "#0F172A");
      bg.addColorStop(1, "#0B1320");
    } else {
      bg.addColorStop(0, "#111827");
      bg.addColorStop(0.5, "#1E1B4B");
      bg.addColorStop(1, "#0F172A");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Sweeping studio light beams
    ctx.save();
    for (let b = 0; b < 3; b++) {
      const bx = w * (0.2 + b * 0.3);
      const sway = Math.sin(globalTime * (1.2 + b * 0.4) + b) * 0.25;
      ctx.save();
      ctx.translate(bx, -20);
      ctx.rotate(sway);
      const beam = ctx.createLinearGradient(0, 0, 0, h * 0.9);
      beam.addColorStop(0, isAnswer ? "rgba(45, 212, 191, 0.22)" : "rgba(255, 225, 53, 0.18)");
      beam.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(-25, 0);
      ctx.lineTo(25, 0);
      ctx.lineTo(150 * unit, h);
      ctx.lineTo(-150 * unit, h);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    if (isAnswer) {
      drawConfetti(ctx, w, h, localT, globalTime);
    }

    // 2. Game Show Header Banner + Countdown Bar (on Question) or Winner Badge (on Answer)
    const padX = w * 0.05;
    const headerY = h * 0.04;
    const headerH = (isPortrait ? 58 : 54) * unit;

    ctx.save();
    ctx.fillStyle = isAnswer ? "#10B981" : "#FFE135";
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 4 * unit;
    drawRoundedRect(ctx, padX, headerY, w - padX * 2, headerH, 16 * unit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0F172A";
    ctx.font = `800 ${Math.round(24 * unit)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const hdrTitle = isAnswer ? "✓ เฉลยคำตอบ! • แหกตำนาน QUIZ SHOW" : "★ แหกตำนาน QUIZ SHOW • คิดให้ไว!";
    ctx.fillText(hdrTitle, padX + 22 * unit, headerY + headerH / 2 + 1);

    // Live Countdown pill on right side of banner!
    if (!isAnswer) {
      const remain = Math.max(0, Math.ceil((1 - progress) * 5));
      const pillText = remain > 0 ? `⏱ ${remain} วิ` : "⏱ หมดเวลา!";
      ctx.fillStyle = remain <= 2 ? "#EF4444" : "#0F172A";
      const pw = 128 * unit;
      drawRoundedRect(ctx, w - padX - pw - 10 * unit, headerY + 7 * unit, pw, headerH - 14 * unit, 10 * unit);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(20 * unit)}px ${FONT_DISPLAY}`;
      ctx.fillText(pillText, w - padX - pw / 2 - 10 * unit, headerY + headerH / 2 + 1);
    } else if (sc.keyStat) {
      const ksMaxW = isPortrait ? w * 0.42 : 280 * unit;
      const ksFit = fitSingleLineFont(ctx, sc.keyStat, ksMaxW - 24 * unit, 800, Math.round(20 * unit), Math.round(13 * unit), FONT_DISPLAY);
      const pw = Math.max(150 * unit, ksFit.width + 32 * unit);
      ctx.fillStyle = "#0F172A";
      drawRoundedRect(ctx, w - padX - pw - 10 * unit, headerY + 7 * unit, pw, headerH - 14 * unit, 10 * unit);
      ctx.fill();
      ctx.fillStyle = "#FFE135";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sc.keyStat, w - padX - pw / 2 - 10 * unit, headerY + headerH / 2 + 1);
    }
    ctx.restore();

    // Countdown progress bar right underneath header (on Question)
    if (!isAnswer) {
      const barY = headerY + headerH + 10 * unit;
      const barW = w - padX * 2;
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      drawRoundedRect(ctx, padX, barY, barW, 10 * unit, 999);
      ctx.fill();
      const remRatio = clamp01(1 - progress);
      ctx.fillStyle = remRatio < 0.3 ? "#EF4444" : "#FFE135";
      drawRoundedRect(ctx, padX, barY, barW * remRatio, 10 * unit, 999);
      ctx.fill();
    }

    // 3. Quiz Main Card (Question / Answer + Bullets as Choice Boxes) + Host Character
    const stageY = headerY + headerH + (isAnswer ? 24 : 34) * unit;
    const cardW = isPortrait ? w - padX * 2 : w * 0.57;
    const cardX = isPortrait ? padX : padX;

    ctx.save();
    ctx.translate(0, (1 - enterSpring) * 20);

    // Main Question/Answer Board (shrink smoothly if needed so zero text is truncated)
    let titleFont = Math.round((isPortrait ? 32 : 34) * unit);
    const minTitleFont = Math.round((isPortrait ? 20 : 21) * unit);
    ctx.font = `800 ${titleFont}px ${FONT_DISPLAY}`;
    let qLines = wrapThaiTextFull(ctx, sc.title || sc.popText, cardW - 44 * unit);
    while (qLines.length > 2 && titleFont > minTitleFont) {
      titleFont -= 1;
      ctx.font = `800 ${titleFont}px ${FONT_DISPLAY}`;
      qLines = wrapThaiTextFull(ctx, sc.title || sc.popText, cardW - 44 * unit);
    }
    const boardH = Math.max(104 * unit, qLines.length * titleFont * 1.3 + 40 * unit);

    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.strokeStyle = isAnswer ? "#2DD4BF" : "#FFE135";
    ctx.lineWidth = 3.5 * unit;
    drawRoundedRect(ctx, cardX, stageY, cardW, boardH, 18 * unit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    qLines.forEach((ln, idx) => {
      ctx.fillText(ln, cardX + 24 * unit, stageY + 20 * unit + idx * (titleFont * 1.28));
    });

    // Choice / Explanation Cards (zero truncation)
    let optY = stageY + boardH + 16 * unit;
    (sc.bullets || []).slice(0, 2).forEach((b, idx) => {
      const reveal = easeOutBack(clamp01((localT - 0.12 - idx * 0.22) / 0.32));
      if (reveal <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = clamp01(reveal);
      ctx.translate((1 - reveal) * -22, 0);

      let optFont = Math.round((isPortrait ? 23 : 22) * unit);
      const minOptFont = Math.round((isPortrait ? 16 : 15) * unit);
      ctx.font = `700 ${optFont}px ${FONT_BODY}`;
      let bLines = wrapThaiTextFull(ctx, b, cardW - 76 * unit);
      while (bLines.length > 2 && optFont > minOptFont) {
        optFont -= 1;
        ctx.font = `700 ${optFont}px ${FONT_BODY}`;
        bLines = wrapThaiTextFull(ctx, b, cardW - 76 * unit);
      }
      const oh = Math.max(64 * unit, bLines.length * (optFont * 1.34) + 26 * unit);

      ctx.fillStyle = isAnswer ? "rgba(16, 185, 129, 0.16)" : "rgba(255, 255, 255, 0.08)";
      ctx.strokeStyle = isAnswer ? "#2DD4BF" : "rgba(255, 225, 53, 0.45)";
      ctx.lineWidth = 2.5 * unit;
      drawRoundedRect(ctx, cardX, optY, cardW, oh, 14 * unit);
      ctx.fill();
      ctx.stroke();

      // Letter / Check Pill
      ctx.fillStyle = isAnswer ? "#10B981" : "#FFE135";
      drawRoundedRect(ctx, cardX + 14 * unit, optY + oh / 2 - 18 * unit, 36 * unit, 36 * unit, 10 * unit);
      ctx.fill();
      ctx.fillStyle = "#0F172A";
      ctx.font = `800 ${Math.round(20 * unit)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isAnswer ? "✓" : String(idx + 1), cardX + 32 * unit, optY + oh / 2 + 1);

      ctx.fillStyle = "#F8FAFC";
      ctx.font = `700 ${optFont}px ${FONT_BODY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      bLines.forEach((ln, li) => {
        ctx.fillText(ln, cardX + 64 * unit, optY + 13 * unit + li * (optFont * 1.32));
      });
      ctx.restore();
      optY += oh + 12 * unit;
    });
    ctx.restore();

    // 4. Host Character + Prop on Right (16:9) or Below Choices (9:16)
    const charX = isPortrait ? w * 0.34 : w * 0.79;
    const charY = isPortrait ? h * 0.65 : h * 0.47;
    const chibiImg = cache.get(getChibiSpriteUrl(sc));
    if (chibiImg) {
      const bounce = talking ? Math.abs(Math.sin(localT * 13)) * -16 * unit : 0;
      const sz = (isPortrait ? 290 : 380) * unit;
      ctx.save();
      ctx.translate(charX, charY + bounce);
      ctx.scale(enterSpring, enterSpring);
      ctx.shadowColor = isAnswer ? "rgba(45, 212, 191, 0.45)" : "rgba(255, 225, 53, 0.4)";
      ctx.shadowBlur = 24;
      ctx.drawImage(chibiImg, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }

    const propImg = sc.prop ? cache.get(assetUrl(`assets/sprites/${sc.prop}.png`)) : null;
    if (propImg && isPortrait) {
      const ps = 165 * unit;
      ctx.save();
      ctx.translate(w * 0.74, h * 0.64 + Math.sin(globalTime * 4) * 6 * unit);
      ctx.drawImage(propImg, -ps / 2, -ps / 2, ps, ps);
      ctx.restore();
    }

    // 5. Subtitles & Progress
    if (project.subtitlesEnabled && sc.dialogue) {
      const activeHost = sc.speaker === "host_b" ? project.hosts?.host_b || { name: "ไอ้จืด", color: "#2DD4BF" } : project.hosts?.host_a || { name: "ตัวเอก", color: "#FFE135" };
      drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait);
    }
    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, isAnswer ? "#2DD4BF" : "#FFE135");
  }

  // ==================== SPECIAL STAGE 2: SMARTPHONE CYBER CHAT (ACT 12 / SEXTORTION) ====================

  function renderCyberChatStage(ctx, w, h, project, entry, localT, globalTime, totalDuration, cache) {
    const isPortrait = h > w;
    const sc = entry.scene;
    const dur = entry.duration;
    const progress = clamp01(localT / dur);
    const enterSpring = easeOutBack(clamp01(localT / 0.42));
    const unit = Math.min(w, h) / 720;
    const talking = localT > 0.06 && localT < Math.max(0.5, (sc.audioDuration || dur * 0.88) + 0.05);

    // 1. Sleek Cyber Dark Investigative Backdrop
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#090D16");
    bg.addColorStop(0.55, "#111827");
    bg.addColorStop(1, "#1C0F18");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle pulsing alert vignette
    const pulse = 0.08 + 0.06 * Math.sin(globalTime * 6);
    const rad = ctx.createRadialGradient(w * 0.7, h * 0.4, 20, w * 0.7, h * 0.4, w * 0.55);
    rad.addColorStop(0, `rgba(239, 68, 68, ${pulse.toFixed(3)})`);
    rad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    drawEmotionParticles(ctx, w, h, sc, localT, globalTime);

    // 2. Top Warning Tag
    const padX = w * 0.05;
    ctx.save();
    ctx.fillStyle = "#EF4444";
    drawRoundedRect(ctx, padX, h * 0.04, 250 * unit, 40 * unit, 999);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${Math.round(18 * unit)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`⚠ CYBER SAFETY • #${entry.index + 1}`, padX + 18 * unit, h * 0.04 + 20 * unit);
    ctx.restore();

    // 3. Smartphone Mockup Frame (Right on 16:9, Top-Center on 9:16)
    const phoneW = isPortrait ? w * 0.86 : w * 0.43;
    const phoneH = isPortrait ? h * 0.44 : h * 0.64;
    const phoneX = isPortrait ? (w - phoneW) / 2 : w * 0.51;
    const phoneY = isPortrait ? h * 0.11 : h * 0.10;

    ctx.save();
    ctx.translate(0, (1 - enterSpring) * 24);

    // Outer Phone Bezel
    ctx.fillStyle = "#0B0F19";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 4 * unit;
    drawRoundedRect(ctx, phoneX, phoneY, phoneW, phoneH, 28 * unit);
    ctx.fill();
    ctx.stroke();

    // Chat App Header inside phone
    ctx.fillStyle = "#1E293B";
    drawRoundedRect(ctx, phoneX + 10 * unit, phoneY + 10 * unit, phoneW - 20 * unit, 48 * unit, 16 * unit);
    ctx.fill();

    // Red online dot + header title
    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.arc(phoneX + 32 * unit, phoneY + 34 * unit, 7 * unit, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#F8FAFC";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const hdrText = sc.title || "แชทเตือนภัยออนไลน์";
    fitSingleLineFont(ctx, hdrText, phoneW - 76 * unit, 700, Math.round(18 * unit), Math.round(12 * unit), FONT_DISPLAY);
    ctx.fillText(hdrText, phoneX + 48 * unit, phoneY + 35 * unit);

    // Popping Chat Bubbles from bullets! (zero truncation)
    let msgY = phoneY + 72 * unit;
    const msgs = [
      ...(sc.bullets || []),
      sc.keyStat ? `🛡 จำให้แม่น: ${sc.keyStat}` : "🛡 แคปหลักฐาน • บล็อก • แจ้งผู้ใหญ่ / 1441",
    ].slice(0, 3);

    msgs.forEach((msg, mIdx) => {
      const mSpring = easeOutBack(clamp01((localT - 0.15 - mIdx * 0.45) / 0.32));
      if (mSpring <= 0.01) return;
      const isRight = mIdx === msgs.length - 1;
      const maxBW = phoneW - 56 * unit;
      let msgFont = Math.round(18 * unit);
      const minMsgFont = Math.round(13.5 * unit);
      ctx.font = `600 ${msgFont}px ${FONT_BODY}`;
      let mLines = wrapThaiTextFull(ctx, msg, maxBW - 28 * unit);
      while (mLines.length > 2 && msgFont > minMsgFont) {
        msgFont -= 1;
        ctx.font = `600 ${msgFont}px ${FONT_BODY}`;
        mLines = wrapThaiTextFull(ctx, msg, maxBW - 28 * unit);
      }
      const bh = Math.max(46 * unit, mLines.length * (msgFont * 1.32) + 20 * unit);
      const bw = Math.min(maxBW, Math.max(180 * unit, Math.max(...mLines.map((l) => ctx.measureText(l).width)) + 34 * unit));
      const bx = isRight ? phoneX + phoneW - bw - 18 * unit : phoneX + 18 * unit;

      ctx.save();
      ctx.globalAlpha = clamp01(mSpring);
      ctx.translate(0, (1 - mSpring) * 14);
      ctx.fillStyle = isRight ? "#0F766E" : mIdx === 0 ? "#7F1D1D" : "#1E293B";
      ctx.strokeStyle = isRight ? "#2DD4BF" : mIdx === 0 ? "#EF4444" : "#475569";
      ctx.lineWidth = 2 * unit;
      drawRoundedRect(ctx, bx, msgY, bw, bh, 14 * unit);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      mLines.forEach((ln, li) => {
        ctx.fillText(ln, bx + 14 * unit, msgY + 10 * unit + li * (msgFont * 1.3));
      });
      ctx.restore();
      msgY += bh + 10 * unit;
    });

    // Bottom Smartphone Action Bar (Block & Report 1441)
    const barY = phoneY + phoneH - 54 * unit;
    ctx.fillStyle = "#161E2E";
    drawRoundedRect(ctx, phoneX + 12 * unit, barY, phoneW - 24 * unit, 40 * unit, 12 * unit);
    ctx.fill();
    ctx.fillStyle = "#94A3B8";
    ctx.font = `600 ${Math.round(15 * unit)}px ${FONT_BODY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("ห้ามโอนเงิน • แคปแชทเก็บหลักฐาน", phoneX + 26 * unit, barY + 20 * unit);

    ctx.fillStyle = "#EF4444";
    drawRoundedRect(ctx, phoneX + phoneW - 146 * unit, barY + 6 * unit, 126 * unit, 28 * unit, 8 * unit);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 ${Math.round(14 * unit)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.fillText("บล็อก + แจ้ง 1441", phoneX + phoneW - 83 * unit, barY + 20 * unit);

    ctx.restore();

    // 4. Reacting Character on Left (16:9) or Below Phone (9:16)
    const charX = isPortrait ? w * 0.50 : w * 0.26;
    const charY = isPortrait ? h * 0.67 : h * 0.48;
    const chibiImg = cache.get(getChibiSpriteUrl(sc));
    if (chibiImg) {
      const bounce = talking ? Math.abs(Math.sin(localT * 14)) * -15 * unit : 0;
      const sz = (isPortrait ? 310 : 410) * unit;
      ctx.save();
      ctx.translate(charX, charY + bounce);
      ctx.scale(enterSpring, enterSpring);
      ctx.drawImage(chibiImg, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }

    if (project.subtitlesEnabled && sc.dialogue) {
      const activeHost = sc.speaker === "host_b" ? project.hosts?.host_b || { name: "ไอ้จืด", color: "#2DD4BF" } : project.hosts?.host_a || { name: "ตัวเอก", color: "#FFE135" };
      drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait);
    }
    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, "#EF4444");
  }

  // ==================== SPECIAL OVERLAY: ACT TITLE BUMPER ====================

  function drawActTitleBumper(ctx, w, h, sc, localT) {
    // Plays punchy 1.15s chapter title card at start of every new Act!
    const bumperDur = 1.15;
    if (localT > bumperDur) return;

    const unit = Math.min(w, h) / 720;
    const isPortrait = h > w;

    // Enter (0..0.22), Hold (0.22..0.82), Wipe Out (0.82..1.15)
    let alpha = 1.0;
    let slideX = 0;
    if (localT < 0.22) {
      const t = easeOutCubic(localT / 0.22);
      alpha = t;
      slideX = (1 - t) * -60 * unit;
    } else if (localT > 0.82) {
      const t = easeInOutQuad((localT - 0.82) / (bumperDur - 0.82));
      alpha = 1 - t;
      slideX = t * w * 0.28;
    }

    ctx.save();
    ctx.globalAlpha = clamp01(alpha);

    // Rich dark studio cover
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#090D16");
    bg.addColorStop(1, "#161E2E");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Kinetic yellow diagonal slash bar
    ctx.save();
    ctx.translate(w / 2 + slideX, h / 2);
    ctx.rotate(-0.08);
    ctx.fillStyle = "rgba(255, 225, 53, 0.10)";
    ctx.fillRect(-w, -110 * unit, w * 2, 220 * unit);
    ctx.restore();

    // Big Act Badge + Chapter Title
    ctx.save();
    ctx.translate(w / 2 + slideX, h / 2);
    const popS = easeOutBack(clamp01(localT / 0.30));
    ctx.scale(popS, popS);

    // Top yellow pill: ACT XX
    const actNum = sc.act || 1;
    const pillText = `ACT ${String(actNum).padStart(2, "0")}`;
    ctx.font = `800 ${Math.round(24 * unit)}px ${FONT_MONO}`;
    const pw = ctx.measureText(pillText).width + 44 * unit;
    ctx.fillStyle = "#FFE135";
    drawRoundedRect(ctx, -pw / 2, -108 * unit, pw, 44 * unit, 999);
    ctx.fill();
    ctx.fillStyle = "#0B0F17";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, 0, -86 * unit);

    // Chapter Main Headline
    const chapClean = String(sc.chapter || `องก์ ${actNum}`).replace(/^องก์\s*\d+\s*:\s*/, "");
    const hFont = Math.round((isPortrait ? 44 : 58) * unit);
    ctx.font = `800 ${hFont}px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#FFFFFF";
    const lines = wrapThaiText(ctx, chapClean, w * 0.82, 2);
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, 0, -14 * unit + idx * (hFont * 1.24));
    });

    // Animated underline bar
    const lineW = 180 * unit * easeOutCubic(clamp01((localT - 0.12) / 0.3));
    ctx.fillStyle = "#2DD4BF";
    drawRoundedRect(ctx, -lineW / 2, lines.length * hFont * 0.72 + 24 * unit, lineW, 6 * unit, 3);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  // ==================== SHARED INFOGRAPHIC / SUBTITLE / HOST PILLS ====================

  function drawVisualCardContent(ctx, x, y, w, h, sc, accent, progress, globalTime, cache) {
    const customImg = sc.customImageUrl ? cache.get(sc.customImageUrl) : null;
    const propImg = sc.prop ? cache.get(assetUrl(`assets/sprites/${sc.prop}.png`)) : null;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 16);
    ctx.clip();

    if (customImg) {
      drawCoverImage(ctx, customImg, x, y, w, h, 1.02 + progress * 0.07);
      ctx.restore();
      return;
    }

    if (sc.layout === "stat") {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, "#111A2B");
      bg.addColorStop(1, "#0B1220");
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      const cx = x + w * 0.5;
      const cy = y + h * 0.44;
      const radius = Math.min(w, h) * 0.28;
      const anim = easeOutCubic(clamp01(progress * 2.2));
      const pctMatch = String(sc.keyStat || "").match(/(\d+)/);
      const targetRatio = pctMatch && String(sc.keyStat).includes("%") ? clamp01(Number(pctMatch[1]) / 100) : 0.78;

      ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
      ctx.lineWidth = Math.max(10, radius * 0.17);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * targetRatio * anim);
      ctx.stroke();

      if (propImg) {
        const sSz = Math.min(w, h) * 0.22;
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.drawImage(propImg, x + w - sSz - 16, y + 16, sSz, sSz);
        ctx.restore();
      }

      const statStr = sc.keyStat || sc.popText || "KEY DATA";
      const maxInnerW = radius * 1.56;
      fitSingleLineFont(ctx, statStr, maxInnerW, 800, Math.round(Math.min(w, h) * 0.095), 14, FONT_DISPLAY);
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statStr, cx, cy);

      const statTitle = sc.title || "";
      fitSingleLineFont(ctx, statTitle, w - 44, 600, Math.round(Math.min(w, h) * 0.052), 13, FONT_BODY);
      ctx.fillStyle = "#94A3B8";
      ctx.fillText(statTitle, cx, y + h * 0.84);
      ctx.restore();
      return;
    }

    if (sc.layout === "quote") {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, "#192231");
      bg.addColorStop(1, "#101723");
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.font = `800 ${Math.round(Math.min(w, h) * 0.34)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("“", x + 20, y + 4);
      ctx.globalAlpha = 1;

      const qFont = Math.round(Math.min(w, h) * 0.068);
      ctx.font = `700 ${qFont}px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F8FAFC";
      const qLines = wrapThaiText(ctx, sc.bullets?.[0] || sc.title || sc.dialogue, w - 56, 3);
      qLines.forEach((ln, idx) => ctx.fillText(ln, x + 28, y + h * 0.34 + idx * (qFont * 1.38)));

      if (propImg) {
        const sSz = Math.min(w, h) * 0.26;
        ctx.drawImage(propImg, x + w - sSz - 16, y + h - sSz - 14, sSz, sSz);
      }
      ctx.restore();
      return;
    }

    const paperGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    paperGrad.addColorStop(0, "#FAF6EE");
    paperGrad.addColorStop(1, "#EFE8D8");
    ctx.fillStyle = paperGrad;
    ctx.fillRect(x, y, w, h);

    if (propImg) {
      const bob = Math.sin(globalTime * 2.6) * 6;
      const kbScale = 1.0 + Math.sin(progress * Math.PI) * 0.04;
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2 + bob);
      ctx.scale(kbScale, kbScale);
      const sz = Math.min(w - 44, h - 44);
      ctx.drawImage(propImg, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawHostPills(ctx, x, y, totalW, pillH, hostA, hostB, isHostA, talking, globalTime, refSize) {
    const gap = 12;
    const pillW = (totalW - gap) / 2;

    [
      { host: hostA, active: isHostA, px: x },
      { host: hostB, active: !isHostA, px: x + pillW + gap },
    ].forEach(({ host, active, px }) => {
      ctx.save();
      ctx.fillStyle = active ? "rgba(255, 255, 255, 0.11)" : "rgba(255, 255, 255, 0.035)";
      ctx.strokeStyle = active ? host.color || "#F59E0B" : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = active ? 2 : 1.2;
      drawRoundedRect(ctx, px, y, pillW, pillH, 14);
      ctx.fill();
      ctx.stroke();

      const avR = pillH * 0.31;
      const avX = px + avR + 12;
      const avY = y + pillH / 2;
      ctx.fillStyle = active ? host.color || "#F59E0B" : "#334155";
      ctx.beginPath();
      ctx.arc(avX, avY, avR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = active ? "#0B0F17" : "#94A3B8";
      ctx.font = `800 ${Math.round(avR * 1.05)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText((host.name || "H").charAt(0), avX, avY + 1);

      ctx.textAlign = "left";
      ctx.fillStyle = active ? "#F8FAFC" : "#94A3B8";
      ctx.font = `700 ${Math.round(refSize * 0.023)}px ${FONT_DISPLAY}`;
      ctx.fillText((host.name || "Host").slice(0, 12), avX + avR + 10, avY - Math.round(pillH * 0.13));

      if (active && talking) {
        const waveX = avX + avR + 10;
        const waveBaseY = avY + Math.round(pillH * 0.18);
        ctx.fillStyle = host.color || "#F59E0B";
        for (let b = 0; b < 7; b++) {
          const amp = 0.28 + 0.72 * Math.abs(Math.sin(globalTime * 11.5 + b * 1.35));
          const bh = 4 + amp * Math.max(10, pillH * 0.20);
          drawRoundedRect(ctx, waveX + b * 7, waveBaseY - bh / 2, 4, bh, 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
        ctx.font = `500 ${Math.round(refSize * 0.017)}px ${FONT_BODY}`;
        ctx.fillText(active ? "กำลังสรุป..." : "รอรับช่วงต่อ", avX + avR + 10, avY + Math.round(pillH * 0.18));
      }
      ctx.restore();
    });
  }

  function drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait) {
    ctx.save();
    const fontSize = Math.round(isPortrait ? w * 0.040 : h * 0.032);
    ctx.font = `700 ${fontSize}px ${FONT_BODY}`;
    const boxX = isPortrait ? w * 0.055 : w * 0.052;
    const boxW = w - boxX * 2;
    const maxTextW = boxW - 52;

    // Wrap the FULL dialogue with zero truncation, then page automatically!
    const allLines = wrapThaiTextFull(ctx, sc.dialogue, maxTextW);
    const linesPerPage = isPortrait ? 3 : 2;
    const allLineTokens = allLines.map((ln) => segmentText(ln));
    const totalTokens = allLineTokens.reduce((sum, arr) => sum + arr.length, 0) || 1;
    const litTokens = Math.floor(totalTokens * clamp01(progress * 1.04));

    const numPages = Math.max(1, Math.ceil(allLines.length / linesPerPage));
    let activePageIdx = 0;
    let pageStartTokens = 0;
    if (numPages > 1) {
      const targetTok = Math.min(totalTokens - 1, Math.max(0, litTokens));
      let running = 0;
      for (let p = 0; p < numPages; p++) {
        const startLine = p * linesPerPage;
        const endLine = Math.min(allLines.length, startLine + linesPerPage);
        let pageTokCount = 0;
        for (let li = startLine; li < endLine; li++) pageTokCount += allLineTokens[li].length;
        if (targetTok < running + pageTokCount || p === numPages - 1) {
          activePageIdx = p;
          pageStartTokens = running;
          break;
        }
        running += pageTokCount;
      }
    }

    const startLineIdx = activePageIdx * linesPerPage;
    const lines = allLines.slice(startLineIdx, startLineIdx + linesPerPage);
    const lineTokens = allLineTokens.slice(startLineIdx, startLineIdx + linesPerPage);

    const boxH = Math.max(isPortrait ? h * 0.115 : h * 0.125, lines.length * (fontSize * 1.38) + 34);
    const boxY = h - boxH - (isPortrait ? 34 : 22);

    ctx.fillStyle = "rgba(10, 14, 24, 0.90)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    const baseName = sc.speakerName || activeHost.name || "Host";
    const badgeText = numPages > 1 ? `${baseName} • ${activePageIdx + 1}/${numPages}` : baseName;
    const badgeFont = Math.round(isPortrait ? w * 0.025 : h * 0.020);
    ctx.font = `700 ${badgeFont}px ${FONT_DISPLAY}`;
    const bw = ctx.measureText(badgeText).width + 26;
    ctx.fillStyle = activeHost.color || "#F59E0B";
    drawRoundedRect(ctx, boxX + 18, boxY - 13, bw, 26, 999);
    ctx.fill();
    ctx.fillStyle = "#0B0F17";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, boxX + 18 + bw / 2, boxY);

    ctx.font = `700 ${fontSize}px ${FONT_BODY}`;
    ctx.textBaseline = "middle";
    let seenTokens = pageStartTokens;

    lines.forEach((ln, idx) => {
      const y = boxY + (boxH / (lines.length + 1)) * (idx + 1) + 3;
      const lineW = ctx.measureText(ln).width;
      const startX = w / 2 - lineW / 2;
      const toks = lineTokens[idx];
      const litInLine = Math.max(0, Math.min(toks.length, litTokens - seenTokens));
      seenTokens += toks.length;

      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(226, 232, 240, 0.52)";
      ctx.fillText(ln, startX, y);

      if (litInLine > 0) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(toks.slice(0, litInLine).join(""), startX, y);
      }
    });
    ctx.restore();
  }

  // ==================== THEME 1: NOTEBOOKLM VIDEO OVERVIEW ====================

  function renderNotebookLMScene(ctx, w, h, project, entry, localT, globalTime, totalDuration, cache) {
    const isPortrait = h > w;
    const sc = entry.scene;
    const dur = entry.duration;
    const progress = clamp01(localT / dur);
    const enterEase = easeOutCubic(clamp01(localT / 0.42));
    const talking = localT > 0.06 && localT < Math.max(0.5, (sc.audioDuration || dur * 0.88) + 0.05);

    const hosts = project.hosts || {};
    const hostA = hosts.host_a || { name: "พี่นัท", role: "Host A", color: "#F59E0B" };
    const hostB = hosts.host_b || { name: "น้องพลอย", role: "Host B", color: "#14B8A6" };
    const isHostA = sc.speaker !== "host_b";
    const activeHost = isHostA ? hostA : hostB;
    const accent = activeHost.color || (isHostA ? "#F59E0B" : "#14B8A6");

    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, "#0C111B");
    bgGrad.addColorStop(0.55, "#111827");
    bgGrad.addColorStop(1, "#0B0F17");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    const glowX = isPortrait ? w * 0.5 : isHostA ? w * 0.24 : w * 0.76;
    const glowY = isPortrait ? h * 0.24 : h * 0.28;
    const rad = ctx.createRadialGradient(glowX, glowY, 20, glowX, glowY, Math.max(w, h) * 0.52);
    rad.addColorStop(0, isHostA ? "rgba(245, 158, 11, 0.14)" : "rgba(20, 184, 166, 0.14)");
    rad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    drawEmotionParticles(ctx, w, h, sc, localT, globalTime);

    const refSize = isPortrait ? w : h;
    const padX = isPortrait ? w * 0.055 : w * 0.052;
    const topY = isPortrait ? h * 0.042 : h * 0.055;
    const pillH = Math.round(refSize * 0.054);

    ctx.save();
    const chapterText = sc.chapter || `บทที่ ${sc.act || 1}`;
    const chapMaxW = w * 0.65 - 40;
    const chapFit = fitSingleLineFont(ctx, chapterText, chapMaxW, 700, Math.round(refSize * 0.026), Math.round(refSize * 0.017), FONT_DISPLAY);
    const chapW = Math.min(w * 0.65, chapFit.width + 44);
    ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, padX, topY, chapW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(padX + 16, topY + pillH / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#F1F5F9";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(chapterText, padX + 28, topY + pillH / 2 + 1);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
    ctx.font = `600 ${Math.round(refSize * 0.024)}px ${FONT_MONO}`;
    ctx.fillText(`${entry.index + 1} / ${(project.scenes || []).length}`, w - padX, topY + pillH / 2 + 1);
    ctx.restore();

    if (isPortrait) {
      const contentW = w - padX * 2;
      let cursorY = h * 0.11;

      ctx.save();
      ctx.globalAlpha = enterEase;
      ctx.translate(0, (1 - enterEase) * 18);

      if (sc.popText) {
        ctx.font = `700 ${Math.round(w * 0.027)}px ${FONT_MONO}`;
        ctx.fillStyle = accent;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(sc.popText.toUpperCase(), padX, cursorY);
        cursorY += h * 0.026;
      }

      const titleSize = Math.round(w * 0.068);
      ctx.font = `800 ${titleSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      wrapThaiText(ctx, sc.title || project.title, contentW, 2).forEach((ln) => {
        ctx.fillText(ln, padX, cursorY);
        cursorY += titleSize * 1.24;
      });

      ctx.fillStyle = accent;
      drawRoundedRect(ctx, padX, cursorY + 4, 82 * enterEase, 4, 2);
      ctx.fill();
      cursorY += 22;

      const cardH = h * 0.285;
      ctx.fillStyle = "#161E2E";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, padX, cursorY, contentW, cardH, 22);
      ctx.fill();
      ctx.stroke();

      drawVisualCardContent(ctx, padX + 10, cursorY + 10, contentW - 20, cardH - 20, sc, accent, progress, globalTime, cache);

      if (sc.keyStat && sc.layout !== "stat") {
        ctx.save();
        ctx.font = `800 ${Math.round(w * 0.036)}px ${FONT_DISPLAY}`;
        const statW = Math.max(140, ctx.measureText(sc.keyStat).width + 38);
        const statH = h * 0.046;
        const sx = padX + 20;
        const sy = cursorY + cardH - statH - 18;
        ctx.fillStyle = "#0F172A";
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, sx, sy, statW, statH, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sc.keyStat, sx + statW / 2, sy + statH / 2 + 1);
        ctx.restore();
      }
      cursorY += cardH + 18;

      const bFont = Math.round(w * 0.036);
      (sc.bullets || []).slice(0, 2).forEach((bullet, bIdx) => {
        const bEase = easeOutCubic(clamp01((progress - (0.08 + bIdx * 0.24)) / 0.16));
        if (bEase <= 0.01) return;
        ctx.save();
        ctx.globalAlpha = enterEase * bEase;
        ctx.translate((1 - bEase) * -16, 0);
        ctx.font = `600 ${bFont}px ${FONT_BODY}`;
        const bLines = wrapThaiText(ctx, bullet, contentW - 46, 2);
        const bh = Math.max(h * 0.062, bLines.length * (bFont * 1.38) + 22);
        ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, padX, cursorY, contentW, bh, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, padX + 12, cursorY + 12, 5, bh - 24, 3);
        ctx.fill();
        ctx.fillStyle = "#E2E8F0";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        bLines.forEach((ln, li) => ctx.fillText(ln, padX + 28, cursorY + 12 + li * (bFont * 1.36)));
        ctx.restore();
        cursorY += bh + 12;
      });
      ctx.restore();

      const hostH = h * 0.058;
      const hostY = project.subtitlesEnabled ? h * 0.765 : h * 0.87;
      drawHostPills(ctx, padX, hostY, contentW, hostH, hostA, hostB, isHostA, talking, globalTime, w * 1.15);
    } else {
      // Alternate left/right mirror on every 4th scene to break visual fatigue!
      const mirror = entry.index % 4 === 2;
      const stageTop = h * 0.15;
      const stageH = project.subtitlesEnabled ? h * 0.57 : h * 0.67;
      const textW = w * 0.53;
      const visualW = w - padX * 2 - textW - w * 0.035;
      const textX = mirror ? padX + visualW + w * 0.035 : padX;
      const visualX = mirror ? padX : padX + textW + w * 0.035;

      ctx.save();
      ctx.globalAlpha = enterEase;
      ctx.translate(0, (1 - enterEase) * 20);
      let cursorY = stageTop + 6;

      if (sc.popText) {
        ctx.font = `700 ${Math.round(h * 0.021)}px ${FONT_MONO}`;
        ctx.fillStyle = accent;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(sc.popText.toUpperCase(), textX, cursorY);
        cursorY += h * 0.042;
      }

      const titleSize = Math.round(h * (sc.layout === "hero" ? 0.062 : 0.054));
      ctx.font = `800 ${titleSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      wrapThaiText(ctx, sc.title || project.title, textW, 3).forEach((ln) => {
        ctx.fillText(ln, textX, cursorY);
        cursorY += titleSize * 1.24;
      });

      ctx.fillStyle = accent;
      drawRoundedRect(ctx, textX, cursorY + 4, 86 * enterEase, 4, 2);
      ctx.fill();
      cursorY += 26;

      const bulletFont = Math.round(h * 0.030);
      (sc.bullets || []).forEach((bullet, bIdx) => {
        const bEase = easeOutCubic(clamp01((progress - (0.08 + bIdx * 0.24)) / 0.16));
        if (bEase <= 0.01) return;
        ctx.save();
        ctx.globalAlpha = enterEase * bEase;
        ctx.translate((1 - bEase) * -18, 0);
        ctx.font = `600 ${bulletFont}px ${FONT_BODY}`;
        const bLines = wrapThaiText(ctx, bullet, textW - 56, 2);
        const cardH = Math.max(h * 0.086, bLines.length * (bulletFont * 1.38) + 28);
        ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, textX, cursorY, textW, cardH, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, textX + 12, cursorY + 14, 5, cardH - 28, 3);
        ctx.fill();
        ctx.fillStyle = "#E2E8F0";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        bLines.forEach((ln, li) => ctx.fillText(ln, textX + 30, cursorY + 15 + li * (bulletFont * 1.36)));
        ctx.restore();
        cursorY += cardH + 14;
      });
      ctx.restore();

      ctx.save();
      const cardEase = easeOutCubic(clamp01((localT - 0.05) / 0.45));
      ctx.globalAlpha = cardEase;
      ctx.translate(0, (1 - cardEase) * 16);
      const visualCardH = stageH * 0.80;
      ctx.fillStyle = "#161E2E";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, visualX, stageTop, visualW, visualCardH, 22);
      ctx.fill();
      ctx.stroke();
      drawVisualCardContent(ctx, visualX + 10, stageTop + 10, visualW - 20, visualCardH - 20, sc, accent, progress, globalTime, cache);

      if (sc.keyStat && sc.layout !== "stat") {
        ctx.save();
        ctx.font = `800 ${Math.round(h * 0.032)}px ${FONT_DISPLAY}`;
        const statW = Math.max(150, ctx.measureText(sc.keyStat).width + 44);
        const statH = h * 0.076;
        const sx = visualX + 20;
        const sy = stageTop + visualCardH - statH - 18;
        ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = "#0F172A";
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, sx, sy, statW, statH, 14);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = accent;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sc.keyStat, sx + statW / 2, sy + statH / 2 + 1);
        ctx.restore();
      }

      drawHostPills(ctx, visualX, stageTop + visualCardH + 14, visualW, h * 0.086, hostA, hostB, isHostA, talking, globalTime, h);
      ctx.restore();
    }

    drawRubberStamp(ctx, w, h, detectRubberStamp(sc), localT, isPortrait);
    if (project.subtitlesEnabled && sc.dialogue) {
      drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait);
    }
    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, accent);
  }

  // ==================== THEME 2: UPGRADED LEMON-CUT STORYTIME (2-CHARACTER BANTER + MEME CUT-IN) ====================

  function renderStorytimeScene(ctx, w, h, project, entry, localT, globalTime, totalDuration, cache) {
    const isPortrait = h > w;
    const sc = entry.scene;
    const dur = entry.duration;
    const progress = clamp01(localT / dur);
    const talking = localT > 0.05 && localT < Math.max(0.5, (sc.audioDuration || dur * 0.88) + 0.05);
    const unit = Math.min(w, h) / 720;

    // 1. Animated Comic Backdrop + Emotion Particles
    drawAnimatedComicBackdrop(ctx, w, h, sc, localT, globalTime);

    const isSidekick = sc.speaker === "host_b";
    const isMemeCutIn = isSidekick && (sc.fx === "cricket" || sc.fx === "rimshot" || sc.mood === "deadpan");
    // Alternate layout mirror on certain non-meme beats so 245 scenes never feel repetitive!
    const mirror = !isPortrait && !isMemeCutIn && entry.index % 3 === 1;

    // 2. Deterministic Camera Transform
    ctx.save();
    let camScale = 1.0;
    let ox = 0;
    let oy = 0;
    if (sc.cam === "zoom_slam") camScale = 1.0 + Math.min(0.14, easeOutCubic(localT / 0.25) * 0.14);
    if (isMemeCutIn) camScale = 1.0 + easeOutCubic(localT / 0.6) * 0.06;
    if (sc.cam === "shake" || sc.mood === "sketch_bw") {
      ox = Math.sin(localT * 52) * 7 * unit;
      oy = Math.cos(localT * 47) * 6 * unit;
    }
    ctx.translate(w / 2 + ox, h / 2 + oy);
    ctx.scale(camScale, camScale);
    ctx.translate(-w / 2, -h / 2);

    if (sc.cam === "zoom_slam" || sc.cam === "shake") {
      drawSpeedLines(ctx, w, h, localT, sc.bg === "#ef4444" ? "rgba(255,225,53,0.45)" : "rgba(15,23,42,0.14)");
    }

    drawEmotionParticles(ctx, w, h, sc, localT, globalTime);

    // Spring overshoot entrance!
    const springIn = easeOutBack(clamp01(localT / 0.34));
    const cardSpring = easeOutBack(clamp01((localT - 0.08) / 0.36));

    // 3. TWO-CHARACTER BANTER FRAMING!
    // Background reacting co-host peeks gently from the opposite side in 16:9 Storytime scenes!
    if (!isPortrait) {
      const otherSp = isSidekick ? "host_a" : "host_b";
      const otherImg = cache.get(getChibiSpriteUrl({ ...sc, mood: isSidekick ? "dry" : "deadpan", fx: "cricket" }, otherSp));
      if (otherImg) {
        const otherX = mirror ? w * 0.10 : w * 0.91;
        const otherY = h * 0.56 + Math.sin(globalTime * 2.2) * 4 * unit;
        const otherSz = 225 * unit;
        ctx.save();
        ctx.globalAlpha = isMemeCutIn ? 0.32 : 0.55;
        ctx.translate(otherX, otherY);
        if (!mirror) ctx.scale(-1, 1);
        ctx.drawImage(otherImg, -otherSz / 2, -otherSz / 2, otherSz, otherSz);
        ctx.restore();
      }
    }

    // Active Speaking Chibi (with juicy squash-and-stretch + spring entrance)
    const chibiImg = cache.get(getChibiSpriteUrl(sc));
    const cx = isPortrait ? w * 0.36 : mirror ? w * 0.71 : w * 0.29;
    const cy = isPortrait ? h * 0.34 : h * 0.48;
    const chibiSize = (isPortrait ? 390 : isMemeCutIn ? 465 : 435) * unit;

    const talkBounce = talking ? Math.abs(Math.sin(localT * (isSidekick ? 9 : 15))) : 0;
    const idleBob = Math.sin(localT * 3.5) * 5 * unit;
    const jumpY =
      (sc.cam === "bounce" ? Math.abs(Math.sin(localT * 10)) * -20 * unit : 0) -
      talkBounce * (isSidekick ? 8 : 18) * unit;
    const scaleX = (1 + (talking ? Math.sin(localT * 15) * (isSidekick ? 0.015 : 0.045) : 0)) * springIn;
    const scaleY = (1 - (talking ? Math.sin(localT * 15) * (isSidekick ? 0.015 : 0.045) : 0)) * springIn;
    const tilt = isSidekick
      ? Math.sin(localT * 2.5) * 0.015
      : talking
      ? Math.sin(localT * 12) * 0.045
      : Math.sin(localT * 3) * 0.018;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + chibiSize * 0.44, (118 - talkBounce * 10) * unit * springIn, 20 * unit, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (chibiImg) {
      ctx.save();
      ctx.translate(cx, cy + idleBob + jumpY + (1 - springIn) * 35 * unit);
      ctx.rotate(tilt);
      ctx.scale(mirror ? -scaleX : scaleX, scaleY);
      if (sc.mood === "sketch_bw") ctx.filter = "grayscale(100%) contrast(185%)";
      else if (sc.mood === "sparkle") {
        ctx.shadowColor = "rgba(255, 225, 53, 0.75)";
        ctx.shadowBlur = 24;
      }
      ctx.drawImage(chibiImg, -chibiSize / 2, -chibiSize / 2 - 12 * unit, chibiSize, chibiSize);
      ctx.restore();
    }

    // 4. Floating Prop + Sketchbook Info Card (opposite side of active speaker!)
    const panelCenterX = isPortrait ? w * 0.5 : mirror ? w * 0.29 : w * 0.69;
    const customImg = sc.customImageUrl ? cache.get(sc.customImageUrl) : null;
    const propImg = customImg || (sc.prop ? cache.get(assetUrl(`assets/sprites/${sc.prop}.png`)) : null);
    const propX = isPortrait ? w * 0.76 : panelCenterX;
    const propY = isPortrait ? h * 0.33 : h * 0.30;

    if (propImg) {
      ctx.save();
      ctx.translate(propX, propY + Math.sin(localT * 5.2) * 7 * unit);
      ctx.scale(cardSpring, cardSpring);
      ctx.rotate(Math.sin(localT * 3.6) * 0.04);
      const sz = (isPortrait ? 205 : 225) * unit;
      if (customImg) {
        drawRoundedRect(ctx, -sz * 0.65, -sz * 0.45, sz * 1.3, sz * 0.9, 16 * unit);
        ctx.save();
        ctx.clip();
        drawCoverImage(ctx, customImg, -sz * 0.65, -sz * 0.45, sz * 1.3, sz * 0.9, 1.03);
        ctx.restore();
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 4 * unit;
        ctx.stroke();
      } else {
        ctx.drawImage(propImg, -sz / 2, -sz / 2, sz, sz);
      }
      ctx.restore();
    }

    // Hand-drawn Crayon Notebook Info Card with spring entrance + zero-truncation multi-line bullets
    const cardW = isPortrait ? w * 0.88 : 520 * unit;
    const cardX = isPortrait
      ? (w - cardW) / 2
      : Math.min(w - cardW - 22 * unit, Math.max(22 * unit, panelCenterX - cardW / 2));

    const rawBullets = (sc.bullets || []).slice(0, 2);
    const bMaxW = cardW - 42 * unit;
    let bFont = Math.round(19 * unit);
    const minBFont = Math.round(14.5 * unit);
    let wrappedBullets = [];
    while (bFont >= minBFont) {
      ctx.font = `700 ${bFont}px ${FONT_BODY}`;
      wrappedBullets = rawBullets.map((b) => wrapThaiTextFull(ctx, `• ${b}`, bMaxW));
      const allFitTwo = wrappedBullets.every((ls) => ls.length <= 2);
      if (allFitTwo || bFont === minBFont) break;
      bFont -= 1;
    }
    const lineH = bFont * 1.32;
    const bulletGap = 10 * unit;
    const totalLines = wrappedBullets.reduce((sum, ls) => sum + ls.length, 0);
    const bodyH = totalLines * lineH + Math.max(0, wrappedBullets.length - 1) * bulletGap;
    const cardH = Math.max(156 * unit, 64 * unit + bodyH + 18 * unit);
    const subReserve = project.subtitlesEnabled ? (isPortrait ? h * 0.16 : h * 0.18) : 34 * unit;
    const cardY = Math.min(isPortrait ? h * 0.55 : h * 0.47, h - subReserve - cardH - 10 * unit);

    ctx.save();
    ctx.translate(cardX + cardW / 2, cardY + cardH / 2);
    ctx.scale(cardSpring, cardSpring);
    ctx.translate(-(cardX + cardW / 2), -(cardY + cardH / 2));

    ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
    drawRoundedRect(ctx, cardX + 7 * unit, cardY + 7 * unit, cardW, cardH, 18 * unit);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 253, 245, 0.97)";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4 * unit;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18 * unit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isSidekick ? "#2DD4BF" : "#FFE135";
    drawRoundedRect(ctx, cardX + 12 * unit, cardY + 10 * unit, cardW - 24 * unit, 40 * unit, 10 * unit);
    ctx.fill();
    ctx.lineWidth = 2.5 * unit;
    ctx.stroke();

    const fullCardTitle = sc.title || sc.chapter || "";
    ctx.fillStyle = "#0f172a";
    fitSingleLineFont(ctx, fullCardTitle, cardW - 44 * unit, 800, Math.round(21 * unit), Math.round(13.5 * unit), FONT_DISPLAY);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fullCardTitle, cardX + 22 * unit, cardY + 30 * unit);

    ctx.fillStyle = "#1e293b";
    ctx.font = `700 ${bFont}px ${FONT_BODY}`;
    ctx.textBaseline = "top";
    let by = cardY + 64 * unit;
    wrappedBullets.forEach((bLines, i) => {
      const bAlpha = easeOutCubic(clamp01((progress - (0.05 + i * 0.18)) / 0.14));
      ctx.save();
      ctx.globalAlpha = Math.max(0.24, bAlpha);
      bLines.forEach((ln) => {
        ctx.fillText(ln, cardX + 21 * unit, by);
        by += lineH;
      });
      ctx.restore();
      by += bulletGap;
    });
    ctx.restore();

    ctx.restore(); // End camera transform

    // 5. Dramatic Deadpan Meme Letterbox Bars when Jued delivers a punchline!
    if (isMemeCutIn) {
      const barH = 18 * unit * easeOutCubic(clamp01(localT / 0.25));
      ctx.fillStyle = "rgba(9, 13, 22, 0.85)";
      ctx.fillRect(0, 0, w, barH);
    }

    // 6. Rubber Stamp Seal (MYTH / FACT / RED FLAG / GREEN FLAG)
    drawRubberStamp(ctx, w, h, detectRubberStamp(sc), localT, isPortrait);

    // 7. Top-Left Chapter Pill
    ctx.save();
    ctx.font = `800 ${Math.round(20 * unit)}px ${FONT_DISPLAY}`;
    const pillLabel = `${sc.chapter || `องก์ ${sc.act || 1}`} • #${entry.index + 1}/${project.scenes.length}`;
    const pillW = Math.min(w * 0.65, ctx.measureText(pillLabel).width + 38 * unit);
    ctx.fillStyle = "#0f172a";
    ctx.strokeStyle = isSidekick ? "#2dd4bf" : "#ffe135";
    ctx.lineWidth = 3 * unit;
    drawRoundedRect(ctx, 26 * unit, 24 * unit, pillW, 44 * unit, 12 * unit);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isSidekick ? "#2dd4bf" : "#ffe135";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(pillLabel, 44 * unit, 46 * unit);
    ctx.restore();

    // 8. Kinetic Pop-up Comic Badge (auto-fit width & font — zero .slice() truncation!)
    if (sc.popText) {
      const popScale = easeOutBack(clamp01(localT / 0.28));
      const popMaxTextW = isPortrait ? w * 0.80 : w * 0.44;
      const popFit = fitSingleLineFont(
        ctx,
        sc.popText,
        popMaxTextW,
        800,
        Math.round(23 * unit),
        Math.round(14 * unit),
        FONT_DISPLAY
      );
      const popBoxW = Math.max(220 * unit, Math.min(isPortrait ? w * 0.88 : w * 0.48, popFit.width + 46 * unit));
      const popBoxH = 56 * unit;
      const popCX = isPortrait ? w * 0.5 : w - 26 * unit - popBoxW / 2;
      const popCY = isPortrait ? h * 0.115 : 64 * unit;
      ctx.save();
      ctx.translate(popCX, popCY);
      ctx.scale(popScale, popScale);
      ctx.rotate(-0.04);
      ctx.fillStyle = sc.mood === "sketch_bw" ? "#ef4444" : "#ffe135";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 5 * unit;
      drawRoundedRect(ctx, -popBoxW / 2, -popBoxH / 2, popBoxW, popBoxH, 14 * unit);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = sc.mood === "sketch_bw" ? "#ffffff" : "#0f172a";
      ctx.font = `800 ${popFit.fontSize}px ${FONT_DISPLAY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sc.popText, 0, 2 * unit);
      ctx.restore();
    }

    // 9. Subtitle Bar with Progressive Thai Word Highlight!
    if (project.subtitlesEnabled && sc.dialogue) {
      const activeHost = isSidekick ? project.hosts?.host_b || { name: "ไอ้จืด", color: "#2DD4BF" } : project.hosts?.host_a || { name: "ตัวเอก", color: "#FFE135" };
      drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait);
    }

    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, isSidekick ? "#2DD4BF" : "#FFE135");
  }

  // ==================== MAIN ENTRYPOINT ====================

  function renderProjectFrame(ctx, project, globalTime, cache) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    if (!project || !project.scenes || project.scenes.length === 0) {
      ctx.fillStyle = "#0C111B";
      ctx.fillRect(0, 0, w, h);
      return null;
    }

    const timeline = computeTimeline(project);
    const { entry, localT, prevEntry } = findSceneAt(timeline, globalTime);
    if (!entry) return null;

    const sc = entry.scene;
    const stageMode = detectStageMode(sc);

    // Dispatch to specialized high-energy stages automatically!
    if (stageMode === "quiz_question") {
      renderQuizShowStage(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache, false);
    } else if (stageMode === "quiz_answer") {
      renderQuizShowStage(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache, true);
    } else if (stageMode === "cyber_chat") {
      renderCyberChatStage(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache);
    } else if (project.theme === "storytime") {
      renderStorytimeScene(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache);
    } else {
      renderNotebookLMScene(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache);
    }

    // Crisp diagonal comic/editorial transition wipe on scene cuts (0.18s)
    const isNewAct = !prevEntry || prevEntry.scene.act !== sc.act;
    if (isNewAct && entry.index > 0) {
      drawActTitleBumper(ctx, w, h, sc, localT);
    } else if (entry.index > 0 && localT < 0.18) {
      const wipeT = easeInOutQuad(localT / 0.18);
      ctx.save();
      ctx.fillStyle = project.theme === "storytime" ? "rgba(15, 23, 42, 0.55)" : "rgba(11, 15, 23, 0.50)";
      ctx.globalAlpha = 1 - wipeT;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    return {
      sceneIndex: entry.index,
      localT,
      totalDuration: timeline.totalDuration,
    };
  }

  global.LemonRenderer = {
    createAssetCache,
    computeTimeline,
    findSceneAt,
    renderProjectFrame,
    wrapThaiText,
  };
})(window);
