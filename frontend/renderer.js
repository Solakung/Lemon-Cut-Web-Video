/**
 * Shared HTML5 Canvas Video Renderer for Lemon-Cut NotebookLM Studio.
 * Supports:
 *   - Aspect Ratios: "16:9" (Landscape 1280x720 / 1920x1080) & "9:16" (Portrait TikTok/Reels/Shorts 720x1280 / 1080x1920)
 *   - Themes:
 *       1. "notebooklm" : Editorial NotebookLM Video Overview (slides, bullet reveals, Ken Burns, animated zero-token infographics, 2-host live waveform, Thai word-boundary subtitles)
 *       2. "storytime"  : Upgraded Lemon-Cut Crayon Chibi Storytime (chibi sprites, sketchbook info cards, speed lines, comic pop-ups)
 * Runs identically in live browser preview and headless Playwright -> FFmpeg MP4 export!
 */
(function (global) {
  "use strict";

  const FONT_DISPLAY = '"Kanit", "Noto Sans Thai", "Loma", sans-serif';
  const FONT_BODY = '"Sarabun", "Noto Sans Thai", "Garuda", sans-serif';
  const FONT_MONO = '"Inter", "Noto Sans Thai", monospace';

  const thaiSegmenter =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter("th", { granularity: "word" })
      : null;

  function easeOutCubic(x) {
    const t = Math.max(0, Math.min(1, x));
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutQuad(x) {
    const t = Math.max(0, Math.min(1, x));
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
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
    if (current.trim()) {
      lines.push(current.trim());
    }
    return lines.slice(0, maxLines);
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
        "/assets/sprites/protag_shock.png",
        "/assets/sprites/protag_cheeky.png",
        "/assets/sprites/protag_serious.png",
        "/assets/sprites/protag_dry.png",
        "/assets/sprites/jued_tea.png",
        "/assets/sprites/jued_point.png",
        "/assets/sprites/prop_deco_lemon.png",
        "/assets/sprites/prop_deco_corner.png",
      ]);
      (project.scenes || []).forEach((sc) => {
        if (sc.prop) urls.add(`/assets/sprites/${sc.prop}.png`);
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

  // ==================== DRAWING PRIMITIVES ====================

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
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(0, h - barH, w, barH);
    const pct = clamp01(globalTime / Math.max(0.01, totalDuration));
    ctx.fillStyle = accent || "#F59E0B";
    ctx.fillRect(0, h - barH, w * pct, barH);

    let acc = 0;
    ctx.fillStyle = "rgba(11, 15, 23, 0.7)";
    (project.scenes || []).forEach((sc, i) => {
      acc += sc.duration || 3;
      if (i < project.scenes.length - 1) {
        const x = (acc / Math.max(0.01, totalDuration)) * w;
        ctx.fillRect(x, h - barH, 2, barH);
      }
    });
  }

  // ==================== ZERO-TOKEN PROCEDURAL INFOGRAPHIC CARDS ====================

  function drawVisualCardContent(ctx, x, y, w, h, sc, accent, progress, globalTime, cache) {
    const customImg = sc.customImageUrl ? cache.get(sc.customImageUrl) : null;
    const propImg = sc.prop ? cache.get(`/assets/sprites/${sc.prop}.png`) : null;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 16);
    ctx.clip();

    if (customImg) {
      const kbZoom = 1.02 + progress * 0.07;
      drawCoverImage(ctx, customImg, x, y, w, h, kbZoom);
      ctx.restore();
      return;
    }

    // Mode A: Animated Editorial Metric / Radial Gauge Card (when layout === "stat" and no custom image)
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

      // Extract numeric percentage if present, else use pleasing 78% arc
      const pctMatch = String(sc.keyStat || "").match(/(\d+)/);
      const targetRatio = pctMatch && String(sc.keyStat).includes("%")
        ? clamp01(Number(pctMatch[1]) / 100)
        : 0.78;

      // Track ring
      ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
      ctx.lineWidth = Math.max(10, radius * 0.17);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Animated metric arc
      ctx.strokeStyle = accent;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * targetRatio * anim);
      ctx.stroke();

      // Small sprite badge at top-right if available
      if (propImg) {
        const sSz = Math.min(w, h) * 0.22;
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.drawImage(propImg, x + w - sSz - 16, y + 16, sSz, sSz);
        ctx.restore();
      }

      // Metric Text centered inside ring (auto-scaled to always stay cleanly inside ring)
      const statStr = (sc.keyStat || sc.popText || "KEY DATA").slice(0, 16);
      let statFont = Math.round(Math.min(w, h) * 0.095);
      ctx.font = `800 ${statFont}px ${FONT_DISPLAY}`;
      const maxInnerW = radius * 1.52;
      while (ctx.measureText(statStr).width > maxInnerW && statFont > 14) {
        statFont -= 2;
        ctx.font = `800 ${statFont}px ${FONT_DISPLAY}`;
      }
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statStr, cx, cy);

      // Caption below ring
      ctx.fillStyle = "#94A3B8";
      ctx.font = `600 ${Math.round(Math.min(w, h) * 0.052)}px ${FONT_BODY}`;
      ctx.fillText((sc.title || "").slice(0, 32), cx, y + h * 0.84);

      ctx.restore();
      return;
    }

    // Mode B: Editorial Pull-Quote / Insight Diagram Card (when layout === "quote")
    if (sc.layout === "quote") {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, "#192231");
      bg.addColorStop(1, "#101723");
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      // Large decorative quote mark
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.font = `800 ${Math.round(Math.min(w, h) * 0.34)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("“", x + 20, y + 4);
      ctx.globalAlpha = 1;

      // Quote content
      const qFont = Math.round(Math.min(w, h) * 0.068);
      ctx.font = `700 ${qFont}px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F8FAFC";
      const qLines = wrapThaiText(ctx, sc.bullets?.[0] || sc.title || sc.dialogue, w - 56, 3);
      qLines.forEach((ln, idx) => {
        ctx.fillText(ln, x + 28, y + h * 0.34 + idx * (qFont * 1.38));
      });

      // Small sprite corner accent
      if (propImg) {
        const sSz = Math.min(w, h) * 0.26;
        ctx.drawImage(propImg, x + w - sSz - 16, y + h - sSz - 14, sSz, sSz);
      }

      ctx.restore();
      return;
    }

    // Mode C: Warm Editorial Sketchbook Illustration Showcase (hero / split)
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
    const maxTextW = boxW - 48;
    const lines = wrapThaiText(ctx, sc.dialogue, maxTextW, isPortrait ? 3 : 2);
    const boxH = Math.max(isPortrait ? h * 0.115 : h * 0.125, lines.length * (fontSize * 1.38) + 34);
    const boxY = h - boxH - (isPortrait ? 34 : 22);

    ctx.fillStyle = "rgba(10, 14, 24, 0.90)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    // Speaker badge
    const badgeText = sc.speakerName || activeHost.name || "Host";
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

    // Progressive Thai word-boundary highlight
    ctx.font = `700 ${fontSize}px ${FONT_BODY}`;
    ctx.textBaseline = "middle";
    const lineTokens = lines.map((ln) => segmentText(ln));
    const totalTokens = lineTokens.reduce((sum, arr) => sum + arr.length, 0) || 1;
    const litTokens = Math.floor(totalTokens * clamp01(progress * 1.08));
    let seenTokens = 0;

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

    // 1. Background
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

    const refSize = isPortrait ? w : h;

    // 2. Top Header
    const padX = isPortrait ? w * 0.055 : w * 0.052;
    const topY = isPortrait ? h * 0.042 : h * 0.055;
    const pillH = Math.round(refSize * 0.054);

    ctx.save();
    ctx.font = `700 ${Math.round(refSize * 0.026)}px ${FONT_DISPLAY}`;
    const chapterText = sc.chapter || `บทที่ ${sc.act || 1}`;
    const chapW = Math.min(w * 0.65, ctx.measureText(chapterText).width + 40);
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
    ctx.fillText(chapterText.slice(0, 28), padX + 28, topY + pillH / 2 + 1);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
    ctx.font = `600 ${Math.round(refSize * 0.024)}px ${FONT_MONO}`;
    ctx.fillText(`${entry.index + 1} / ${(project.scenes || []).length}`, w - padX, topY + pillH / 2 + 1);

    if (!isPortrait) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
      ctx.font = `600 ${Math.round(refSize * 0.022)}px ${FONT_BODY}`;
      ctx.fillText((project.title || "Video Overview").slice(0, 42), w - padX - 72, topY + pillH / 2 + 1);
    }
    ctx.restore();

    if (isPortrait) {
      // ==================== 9:16 VERTICAL EDITORIAL LAYOUT ====================
      const contentW = w - padX * 2;
      let cursorY = h * 0.11;

      // Title Block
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
      const titleLines = wrapThaiText(ctx, sc.title || project.title, contentW, 2);
      titleLines.forEach((ln) => {
        ctx.fillText(ln, padX, cursorY);
        cursorY += titleSize * 1.24;
      });

      ctx.fillStyle = accent;
      drawRoundedRect(ctx, padX, cursorY + 4, 82 * enterEase, 4, 2);
      ctx.fill();
      cursorY += 22;

      // Visual Showcase Card (Centerpiece!)
      const cardH = h * 0.285;
      ctx.fillStyle = "#161E2E";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, padX, cursorY, contentW, cardH, 22);
      ctx.fill();
      ctx.stroke();

      drawVisualCardContent(ctx, padX + 10, cursorY + 10, contentW - 20, cardH - 20, sc, accent, progress, globalTime, cache);

      // Floating Key Stat Pill (if not already stat layout)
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

      // Bullets
      const bullets = sc.bullets || [];
      const bFont = Math.round(w * 0.036);
      bullets.slice(0, 2).forEach((bullet, bIdx) => {
        const revealAt = 0.08 + bIdx * 0.24;
        const bEase = easeOutCubic(clamp01((progress - revealAt) / 0.16));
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
        bLines.forEach((ln, li) => {
          ctx.fillText(ln, padX + 28, cursorY + 12 + li * (bFont * 1.36));
        });
        ctx.restore();
        cursorY += bh + 12;
      });
      ctx.restore();

      // 2-Host Podcast Strip above subtitles
      const hostH = h * 0.058;
      const hostY = project.subtitlesEnabled ? h * 0.765 : h * 0.87;
      drawHostPills(ctx, padX, hostY, contentW, hostH, hostA, hostB, isHostA, talking, globalTime, w * 1.15);
    } else {
      // ==================== 16:9 LANDSCAPE EDITORIAL LAYOUT ====================
      const stageTop = h * 0.15;
      const stageH = project.subtitlesEnabled ? h * 0.57 : h * 0.67;
      const leftW = w * 0.53;
      const rightX = padX + leftW + w * 0.035;
      const rightW = w - rightX - padX;

      // Left Column
      ctx.save();
      ctx.globalAlpha = enterEase;
      ctx.translate(0, (1 - enterEase) * 20);
      let cursorY = stageTop + 6;

      if (sc.popText) {
        ctx.font = `700 ${Math.round(h * 0.021)}px ${FONT_MONO}`;
        ctx.fillStyle = accent;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(sc.popText.toUpperCase(), padX, cursorY);
        cursorY += h * 0.042;
      }

      const titleSize = Math.round(h * (sc.layout === "hero" ? 0.062 : 0.054));
      ctx.font = `800 ${titleSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const titleLines = wrapThaiText(ctx, sc.title || project.title, leftW, 3);
      titleLines.forEach((ln) => {
        ctx.fillText(ln, padX, cursorY);
        cursorY += titleSize * 1.24;
      });

      ctx.fillStyle = accent;
      drawRoundedRect(ctx, padX, cursorY + 4, 86 * enterEase, 4, 2);
      ctx.fill();
      cursorY += 26;

      const bullets = sc.bullets || [];
      const bulletFont = Math.round(h * 0.030);
      bullets.forEach((bullet, bIdx) => {
        const revealAt = 0.08 + bIdx * 0.24;
        const bEase = easeOutCubic(clamp01((progress - revealAt) / 0.16));
        if (bEase <= 0.01) return;

        ctx.save();
        ctx.globalAlpha = enterEase * bEase;
        ctx.translate((1 - bEase) * -18, 0);

        ctx.font = `600 ${bulletFont}px ${FONT_BODY}`;
        const bLines = wrapThaiText(ctx, bullet, leftW - 56, 2);
        const cardH = Math.max(h * 0.086, bLines.length * (bulletFont * 1.38) + 28);

        ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, padX, cursorY, leftW, cardH, 14);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accent;
        drawRoundedRect(ctx, padX + 12, cursorY + 14, 5, cardH - 28, 3);
        ctx.fill();

        ctx.fillStyle = "#E2E8F0";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        bLines.forEach((ln, li) => {
          ctx.fillText(ln, padX + 30, cursorY + 15 + li * (bulletFont * 1.36));
        });
        ctx.restore();
        cursorY += cardH + 14;
      });
      ctx.restore();

      // Right Column Visual Card + 2-Host Strip
      ctx.save();
      const cardEase = easeOutCubic(clamp01((localT - 0.05) / 0.45));
      ctx.globalAlpha = cardEase;
      ctx.translate(0, (1 - cardEase) * 16);

      const visualCardY = stageTop;
      const visualCardH = stageH * 0.80;

      ctx.fillStyle = "#161E2E";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, rightX, visualCardY, rightW, visualCardH, 22);
      ctx.fill();
      ctx.stroke();

      drawVisualCardContent(ctx, rightX + 10, visualCardY + 10, rightW - 20, visualCardH - 20, sc, accent, progress, globalTime, cache);

      if (sc.keyStat && sc.layout !== "stat") {
        ctx.save();
        ctx.font = `800 ${Math.round(h * 0.032)}px ${FONT_DISPLAY}`;
        const statW = Math.max(150, ctx.measureText(sc.keyStat).width + 44);
        const statH = h * 0.076;
        const sx = rightX + 20;
        const sy = visualCardY + visualCardH - statH - 18;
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

      drawHostPills(ctx, rightX, visualCardY + visualCardH + 14, rightW, h * 0.086, hostA, hostB, isHostA, talking, globalTime, h);
      ctx.restore();
    }

    if (project.subtitlesEnabled && sc.dialogue) {
      drawNotebookSubtitles(ctx, w, h, sc, activeHost, progress, isPortrait);
    }

    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, accent);
  }

  // ==================== THEME 2: LEMON-CUT STORYTIME ====================

  function getChibiSpriteUrl(sc) {
    if (sc.speaker === "host_b") {
      return sc.fx === "cricket" || sc.mood === "deadpan"
        ? "/assets/sprites/jued_tea.png"
        : "/assets/sprites/jued_point.png";
    }
    if (sc.mood === "shock" || sc.mood === "panic" || sc.mood === "sketch_bw") return "/assets/sprites/protag_shock.png";
    if (sc.mood === "serious") return "/assets/sprites/protag_serious.png";
    if (sc.mood === "dry" || sc.mood === "tired") return "/assets/sprites/protag_dry.png";
    return "/assets/sprites/protag_cheeky.png";
  }

  function drawSpeedLines(ctx, w, h, t, color) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.004);
    const maxR = Math.hypot(w, h) * 0.6;
    const minR = Math.min(w, h) * 0.30;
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

  function renderStorytimeScene(ctx, w, h, project, entry, localT, globalTime, totalDuration, cache) {
    const isPortrait = h > w;
    const sc = entry.scene;
    const dur = entry.duration;
    const talking = localT > 0.05 && localT < Math.max(0.5, (sc.audioDuration || dur * 0.88) + 0.05);
    const unit = Math.min(w, h) / 720;

    // 1. Background
    const flashSwap = sc.cam === "zoom_slam" && sc.bg === "#ef4444" && Math.floor(localT * 10) % 2 === 1;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, flashSwap ? sc.bg2 || "#0f172a" : sc.bg || "#ffe135");
    grad.addColorStop(1, flashSwap ? sc.bg || "#ef4444" : sc.bg2 || "#facc15");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Halftone dots
    ctx.fillStyle = "rgba(15, 23, 42, 0.06)";
    const step = 44 * unit;
    for (let gx = 20 * unit; gx < w; gx += step) {
      for (let gy = 20 * unit; gy < h; gy += step) {
        ctx.beginPath();
        ctx.arc(gx, gy, 3 * unit, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Deterministic Camera Transform
    ctx.save();
    let camScale = 1.0;
    let ox = 0;
    let oy = 0;
    if (sc.cam === "zoom_slam") camScale = 1.0 + Math.min(0.14, easeOutCubic(localT / 0.25) * 0.14);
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

    const chibiImg = cache.get(getChibiSpriteUrl(sc));
    const isSidekick = sc.speaker === "host_b";
    const talkBounce = talking ? Math.abs(Math.sin(localT * (isSidekick ? 9 : 15))) : 0;
    const idleBob = Math.sin(localT * 3.5) * 5 * unit;
    const jumpY =
      (sc.cam === "bounce" ? Math.abs(Math.sin(localT * 10)) * -20 * unit : 0) -
      talkBounce * (isSidekick ? 8 : 18) * unit;
    const scaleX = 1 + (talking ? Math.sin(localT * 15) * (isSidekick ? 0.015 : 0.045) : 0);
    const scaleY = 1 - (talking ? Math.sin(localT * 15) * (isSidekick ? 0.015 : 0.045) : 0);
    const tilt = isSidekick
      ? Math.sin(localT * 2.5) * 0.015
      : talking
      ? Math.sin(localT * 12) * 0.045
      : Math.sin(localT * 3) * 0.018;

    const customImg = sc.customImageUrl ? cache.get(sc.customImageUrl) : null;
    const propImg = customImg || (sc.prop ? cache.get(`/assets/sprites/${sc.prop}.png`) : null);

    // Character + Card positions adapt cleanly to 9:16 vs 16:9
    const cx = isPortrait ? w * 0.36 : w * 0.30;
    const cy = isPortrait ? h * 0.34 : h * 0.48;
    const chibiSize = (isPortrait ? 390 : 430) * unit;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + chibiSize * 0.44, (118 - talkBounce * 10) * unit, 20 * unit, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (chibiImg) {
      ctx.save();
      ctx.translate(cx, cy + idleBob + jumpY);
      ctx.rotate(tilt);
      ctx.scale(scaleX, scaleY);
      if (sc.mood === "sketch_bw") ctx.filter = "grayscale(100%) contrast(185%)";
      else if (sc.mood === "sparkle") {
        ctx.shadowColor = "rgba(255, 225, 53, 0.75)";
        ctx.shadowBlur = 24;
      }
      ctx.drawImage(chibiImg, -chibiSize / 2, -chibiSize / 2 - 12 * unit, chibiSize, chibiSize);
      ctx.restore();
    }

    // Floating Prop
    const propX = isPortrait ? w * 0.76 : w * 0.72;
    const propY = isPortrait ? h * 0.33 : h * 0.31;
    if (propImg) {
      ctx.save();
      ctx.translate(propX, propY + Math.sin(localT * 5.2) * 7 * unit);
      ctx.rotate(Math.sin(localT * 3.6) * 0.04);
      const sz = (isPortrait ? 205 : 230) * unit;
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

    // Notebook Info Card
    const cardW = isPortrait ? w * 0.88 : 480 * unit;
    const cardH = (isPortrait ? 180 : 156) * unit;
    const cardX = isPortrait ? (w - cardW) / 2 : w * 0.72 - cardW / 2;
    const cardY = isPortrait ? h * 0.56 : h * 0.485;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
    drawRoundedRect(ctx, cardX + 7 * unit, cardY + 7 * unit, cardW, cardH, 18 * unit);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 253, 245, 0.97)";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4 * unit;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18 * unit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffe135";
    drawRoundedRect(ctx, cardX + 12 * unit, cardY + 10 * unit, cardW - 24 * unit, 38 * unit, 10 * unit);
    ctx.fill();
    ctx.lineWidth = 2.5 * unit;
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = `800 ${Math.round(21 * unit)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText((sc.title || sc.chapter || "").slice(0, 36), cardX + 24 * unit, cardY + 29 * unit);

    ctx.fillStyle = "#1e293b";
    ctx.font = `700 ${Math.round(20 * unit)}px ${FONT_BODY}`;
    (sc.bullets || []).slice(0, 2).forEach((b, i) => {
      const wrapped = wrapThaiText(ctx, `• ${b}`, cardW - 40 * unit, 1)[0] || "";
      ctx.fillText(wrapped, cardX + 22 * unit, cardY + (80 + i * 40) * unit);
    });
    ctx.restore();

    ctx.restore(); // End camera

    // Top-left Chapter Pill
    ctx.save();
    ctx.font = `800 ${Math.round(20 * unit)}px ${FONT_DISPLAY}`;
    const pillLabel = `${sc.chapter || `องก์ ${sc.act || 1}`} • #${entry.index + 1}/${project.scenes.length}`;
    const pillW = Math.min(w * 0.65, ctx.measureText(pillLabel).width + 38 * unit);
    ctx.fillStyle = "#0f172a";
    ctx.strokeStyle = "#ffe135";
    ctx.lineWidth = 3 * unit;
    drawRoundedRect(ctx, 26 * unit, 26 * unit, pillW, 44 * unit, 12 * unit);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffe135";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(pillLabel, 44 * unit, 48 * unit);
    ctx.restore();

    // Kinetic Pop-up Comic Badge
    if (sc.popText) {
      const popScale = Math.min(1, 0.4 + localT * 4.5);
      ctx.save();
      ctx.translate(isPortrait ? w * 0.5 : w - 210 * unit, isPortrait ? h * 0.115 : 68 * unit);
      ctx.scale(popScale, popScale);
      ctx.rotate(-0.04);
      ctx.fillStyle = sc.mood === "sketch_bw" ? "#ef4444" : "#ffe135";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 5 * unit;
      drawRoundedRect(ctx, -165 * unit, -28 * unit, 330 * unit, 56 * unit, 14 * unit);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = sc.mood === "sketch_bw" ? "#ffffff" : "#0f172a";
      ctx.font = `800 ${Math.round(23 * unit)}px ${FONT_DISPLAY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sc.popText.slice(0, 22), 0, 2 * unit);
      ctx.restore();
    }

    // Subtitle Bar
    if (project.subtitlesEnabled && sc.dialogue) {
      ctx.save();
      const sFont = Math.round((isPortrait ? 27 : 26) * unit);
      ctx.font = `700 ${sFont}px ${FONT_BODY}`;
      const marginX = isPortrait ? 32 * unit : 44 * unit;
      const lines = wrapThaiText(ctx, sc.dialogue, w - marginX * 2 - 40 * unit, isPortrait ? 3 : 2);
      const boxH = Math.max(84 * unit, lines.length * (sFont * 1.4) + 32 * unit);
      const boxY = h - boxH - (isPortrait ? 34 * unit : 22 * unit);

      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.strokeStyle = isSidekick ? "#2dd4bf" : "#ffe135";
      ctx.lineWidth = 4 * unit;
      drawRoundedRect(ctx, marginX, boxY, w - marginX * 2, boxH, 18 * unit);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, w / 2, boxY + (boxH / (lines.length + 1)) * (idx + 1));
      });
      ctx.restore();
    }

    drawBottomProgress(ctx, w, h, project, globalTime, totalDuration, "#ffe135");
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
    const { entry, localT } = findSceneAt(timeline, globalTime);
    if (!entry) return null;

    if (project.theme === "storytime") {
      renderStorytimeScene(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache);
    } else {
      renderNotebookLMScene(ctx, w, h, project, entry, localT, globalTime, timeline.totalDuration, cache);
    }

    if (project.theme !== "storytime" && entry.index > 0 && localT < 0.22) {
      const fadeAlpha = (1 - easeInOutQuad(localT / 0.22)) * 0.55;
      ctx.fillStyle = `rgba(11, 15, 23, ${fadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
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
