/* Full screen video player, photo viewer and note toolbar */
window.SindukPro = (function () {
  const ICONS = {
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
    rew: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 19l-9-7 9-7v14zM22 19l-9-7 9-7v14z"/></svg>',
    fwd: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 5l9 7-9 7V5zM2 5l9 7-9 7V5z"/></svg>',
    lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>',
    unlock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 019.9-1"/></svg>',
    rotate: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    zoomIn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35M11 8v6M8 11h6"/></svg>',
    zoomOut: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35M8 11h6"/></svg>',
    fit: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
    sun: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>',
    vol: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14"/></svg>',
    download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
    share: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>'
  };

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) return "00:00";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) return h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  /* ---- MX Player-Style Direct Video Player ---- */
  function openVideoPlayer(src, title, opts) {
    opts = opts || {};
    const existing = document.querySelector(".mx-overlay");
    if (existing) existing.remove();

    const wrap = document.createElement("div");
    wrap.className = "mx-overlay";

    const v = document.createElement("video");
    v.className = "mx-video";
    v.src = src;
    v.playsInline = true;
    v.autoplay = true;

    const badge = document.createElement("div");
    badge.className = "mx-badge";
    let bTimer;
    const showBadge = (html) => {
      badge.innerHTML = html;
      badge.classList.add("show");
      clearTimeout(bTimer);
      bTimer = setTimeout(() => badge.classList.remove("show"), 950);
    };

    const top = document.createElement("div");
    top.className = "mx-topbar";
    const closeBtn = document.createElement("button");
    closeBtn.className = "mx-btn";
    closeBtn.innerHTML = ICONS.back;
    closeBtn.onclick = () => {
      v.pause();
      if (opts.onClose) opts.onClose();
      wrap.remove();
    };
    v.onpause = () => { if (opts.onPause) opts.onPause(); };
    if (opts.start) v.addEventListener("loadedmetadata", () => { v.currentTime = opts.start; showBadge("Resumed"); }, { once: true });

    const ttl = document.createElement("span");
    ttl.textContent = title || "Video";
    ttl.style.cssText = "flex:1;margin:0 10px;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

    const speedBtn = document.createElement("button");
    speedBtn.className = "mx-pill";
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    let si = 2;
    speedBtn.textContent = "1x";
    speedBtn.onclick = () => {
      si = (si + 1) % speeds.length;
      v.playbackRate = speeds[si];
      speedBtn.textContent = speeds[si] + "x";
      showBadge("Speed " + speeds[si] + "x");
    };

    const fitBtn = document.createElement("button");
    fitBtn.className = "mx-btn";
    fitBtn.title = "Fit / Fill";
    fitBtn.innerHTML = ICONS.fit;
    fitBtn.onclick = () => {
      const isCover = v.classList.toggle("cover");
      showBadge(isCover ? "Crop to Fill" : "Fit Screen");
    };

    top.append(closeBtn, ttl, speedBtn, fitBtn);

    const bot = document.createElement("div");
    bot.className = "mx-bottombar";

    const seekWrap = document.createElement("div");
    seekWrap.className = "mx-seek-wrap";
    const curLbl = document.createElement("span");
    curLbl.className = "mx-time"; curLbl.textContent = "00:00";
    const seek = document.createElement("input");
    seek.type = "range"; seek.min = 0; seek.max = 1000; seek.value = 0; seek.className = "mx-seek";
    const durLbl = document.createElement("span");
    durLbl.className = "mx-time"; durLbl.textContent = "00:00";
    seekWrap.append(curLbl, seek, durLbl);

    const row = document.createElement("div");
    row.className = "mx-controls-row";

    const leftGrp = document.createElement("div");
    leftGrp.className = "mx-group";
    const unlockPill = document.createElement("button");
    unlockPill.className = "mx-unlock-pill";
    unlockPill.innerHTML = ICONS.unlock + "<span>Unlock</span>";

    let locked = false;
    const setLocked = (state) => {
      locked = state;
      top.classList.toggle("hidden-ui", locked);
      bot.classList.toggle("hidden-ui", locked);
      unlockPill.classList.toggle("show", locked);
      showBadge(locked ? "Controls Locked" : "Unlocked");
    };

    const lockBtn = document.createElement("button");
    lockBtn.className = "mx-btn"; lockBtn.innerHTML = ICONS.lock;
    lockBtn.onclick = () => setLocked(true);
    unlockPill.onclick = () => setLocked(false);

    const loopBtn = document.createElement("button");
    loopBtn.className = "mx-pill"; loopBtn.textContent = "Loop";
    loopBtn.onclick = () => {
      v.loop = !v.loop;
      loopBtn.style.background = v.loop ? "var(--accent, #d4af37)" : "";
      loopBtn.style.color = v.loop ? "var(--accent-text, #000)" : "";
      showBadge(v.loop ? "Loop ON" : "Loop OFF");
    };
    leftGrp.append(lockBtn, loopBtn);

    const midGrp = document.createElement("div");
    midGrp.className = "mx-group";
    const rewBtn = document.createElement("button");
    rewBtn.className = "mx-btn"; rewBtn.innerHTML = ICONS.rew;
    rewBtn.onclick = () => { v.currentTime = Math.max(0, v.currentTime - 10); showBadge("-10s"); };

    const playBtn = document.createElement("button");
    playBtn.className = "mx-btn primary-play"; playBtn.innerHTML = ICONS.pause;
    playBtn.onclick = () => {
      if (v.paused) { v.play(); playBtn.innerHTML = ICONS.pause; }
      else { v.pause(); playBtn.innerHTML = ICONS.play; }
    };

    const fwdBtn = document.createElement("button");
    fwdBtn.className = "mx-btn"; fwdBtn.innerHTML = ICONS.fwd;
    fwdBtn.onclick = () => { v.currentTime = Math.min(v.duration || 0, v.currentTime + 10); showBadge("+10s"); };
    midGrp.append(rewBtn, playBtn, fwdBtn);

    const rightGrp = document.createElement("div");
    rightGrp.className = "mx-group";
    if (opts.onDownload) {
      const dlBtn = document.createElement("button");
      dlBtn.className = "mx-btn"; dlBtn.innerHTML = ICONS.download;
      dlBtn.onclick = opts.onDownload;
      rightGrp.append(dlBtn);
    }
    if (opts.onShare) {
      const shBtn = document.createElement("button");
      shBtn.className = "mx-btn"; shBtn.innerHTML = ICONS.share;
      shBtn.onclick = opts.onShare;
      rightGrp.append(shBtn);
    }

    row.append(leftGrp, midGrp, rightGrp);
    bot.append(seekWrap, row);

    v.ontimeupdate = () => {
      if (v.duration) seek.value = Math.round((v.currentTime / v.duration) * 1000);
      curLbl.textContent = fmt(v.currentTime);
      durLbl.textContent = fmt(v.duration);
    };
    v.onended = () => { playBtn.innerHTML = ICONS.play; };
    seek.oninput = () => {
      if (v.duration) v.currentTime = (seek.value / 1000) * v.duration;
    };

    /* Auto-hide controls & tap to toggle */
    let uiHidden = false, hideTimer;
    const scheduleHide = () => {
      clearTimeout(hideTimer);
      if (!locked && !v.paused) {
        hideTimer = setTimeout(() => {
          uiHidden = true;
          top.classList.add("hidden-ui");
          bot.classList.add("hidden-ui");
        }, 3500);
      }
    };
    const showUI = () => {
      if (locked) return;
      uiHidden = false;
      top.classList.remove("hidden-ui");
      bot.classList.remove("hidden-ui");
      scheduleHide();
    };
    scheduleHide();

    /* Swipe brightness (left) & volume (right) */
    let startY = 0, startX = 0, moved = false, bright = 1;
    wrap.addEventListener("touchstart", (e) => {
      if (locked || e.target.closest("button,input")) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      moved = false;
    }, { passive: true });
    wrap.addEventListener("touchmove", (e) => {
      if (locked || e.target.closest("button,input")) return;
      const dy = (startY - e.touches[0].clientY) / 180;
      if (Math.abs(dy) < 0.02) return;
      moved = true;
      startY = e.touches[0].clientY;
      if (startX < window.innerWidth / 2) {
        bright = Math.min(1.6, Math.max(0.25, bright + dy));
        v.style.filter = `brightness(${bright.toFixed(2)})`;
        showBadge(ICONS.sun + `<span>${Math.round(bright * 100)}%</span>`);
      } else {
        v.volume = Math.min(1, Math.max(0, v.volume + dy));
        showBadge(ICONS.vol + `<span>${Math.round(v.volume * 100)}%</span>`);
      }
    }, { passive: true });
    wrap.addEventListener("touchend", (e) => {
      if (locked || moved || e.target.closest("button,input")) return;
      if (uiHidden) showUI();
      else { uiHidden = true; top.classList.add("hidden-ui"); bot.classList.add("hidden-ui"); }
    });

    wrap.append(v, top, bot, badge, unlockPill);
    document.body.append(wrap);
    return v;
  }

  /* ---- In-Device Gallery-Style Direct Photo Viewer ---- */
  function openPhotoViewer(src, title, opts) {
    opts = opts || {};
    const existing = document.querySelector(".mx-overlay");
    if (existing) existing.remove();

    const wrap = document.createElement("div");
    wrap.className = "mx-overlay";

    const stage = document.createElement("div");
    stage.className = "pv-stage";
    const img = document.createElement("img");
    img.className = "pv-img";
    img.src = src;
    img.alt = title || "Photo";

    let scale = 1, rot = 0, tx = 0, ty = 0;
    const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale}) rotate(${rot}deg)`; };

    /* Double-tap zoom */
    let lastTap = 0;
    img.addEventListener("click", () => {
      const now = Date.now();
      if (now - lastTap < 280) {
        scale = scale > 1.1 ? 1 : 2.3;
        if (scale === 1) { tx = 0; ty = 0; }
        apply();
      }
      lastTap = now;
    });

    /* Pinch to zoom & pan */
    let initDist = 0, initScale = 1, px = 0, py = 0;
    stage.addEventListener("touchstart", (e) => {
      if (e.touches.length === 2) {
        initDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        initScale = scale;
      } else if (e.touches.length === 1 && scale > 1) {
        px = e.touches[0].clientX - tx;
        py = e.touches[0].clientY - ty;
      }
    }, { passive: true });
    stage.addEventListener("touchmove", (e) => {
      if (e.touches.length === 2 && initDist > 0) {
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        scale = Math.min(4.5, Math.max(0.7, initScale * (d / initDist)));
        apply();
      } else if (e.touches.length === 1 && scale > 1) {
        tx = e.touches[0].clientX - px;
        ty = e.touches[0].clientY - py;
        apply();
      }
    }, { passive: true });

    const top = document.createElement("div");
    top.className = "mx-topbar";
    const closeBtn = document.createElement("button");
    closeBtn.className = "mx-btn"; closeBtn.innerHTML = ICONS.back;
    closeBtn.onclick = () => {
      wrap.remove();
      if (opts.onClose) opts.onClose();
    };

    const ttl = document.createElement("span");
    ttl.textContent = title || "Photo";
    ttl.style.cssText = "flex:1;margin:0 10px;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

    top.append(closeBtn, ttl);

    const bot = document.createElement("div");
    bot.className = "mx-bottombar";
    const row = document.createElement("div");
    row.className = "mx-controls-row";

    const zoBtn = document.createElement("button");
    zoBtn.className = "mx-btn"; zoBtn.innerHTML = ICONS.zoomOut;
    zoBtn.onclick = () => { scale = Math.max(0.6, scale - 0.4); if (scale <= 1) { tx = 0; ty = 0; } apply(); };

    const ziBtn = document.createElement("button");
    ziBtn.className = "mx-btn"; ziBtn.innerHTML = ICONS.zoomIn;
    ziBtn.onclick = () => { scale = Math.min(4.5, scale + 0.4); apply(); };

    const rotBtn = document.createElement("button");
    rotBtn.className = "mx-btn"; rotBtn.innerHTML = ICONS.rotate;
    rotBtn.onclick = () => { rot = (rot + 90) % 360; apply(); };

    const resetBtn = document.createElement("button");
    resetBtn.className = "mx-pill"; resetBtn.textContent = "Reset";
    resetBtn.onclick = () => { scale = 1; rot = 0; tx = 0; ty = 0; apply(); };

    const leftG = document.createElement("div"); leftG.className = "mx-group";
    leftG.append(zoBtn, ziBtn, rotBtn, resetBtn);

    const rightG = document.createElement("div"); rightG.className = "mx-group";
    if (opts.onDownload) {
      const dl = document.createElement("button"); dl.className = "mx-btn"; dl.innerHTML = ICONS.download;
      dl.onclick = opts.onDownload; rightG.append(dl);
    }
    if (opts.onShare) {
      const sh = document.createElement("button"); sh.className = "mx-btn"; sh.innerHTML = ICONS.share;
      sh.onclick = opts.onShare; rightG.append(sh);
    }

    row.append(leftG, rightG);
    bot.append(row);

    stage.append(img);
    wrap.append(stage, top, bot);
    document.body.append(wrap);
  }

  /* ---- Pro Notes Editor Toolbar ---- */
  function attachNotesToolbar(textarea) {
    if (!textarea || textarea.dataset.proAttached) return;
    textarea.dataset.proAttached = "1";

    const bar = document.createElement("div"); bar.className = "notes-toolbar";
    const counter = document.createElement("div"); counter.className = "notes-counter";

    const wrapSel = (pre, post = pre) => {
      const s = textarea.selectionStart, e = textarea.selectionEnd, val = textarea.value;
      textarea.value = val.slice(0, s) + pre + (val.slice(s, e) || "text") + post + val.slice(e);
      textarea.focus(); updateCount();
    };
    const insertLine = (prefix) => {
      const s = textarea.selectionStart, val = textarea.value;
      textarea.value = val.slice(0, s) + "\n" + prefix + val.slice(s);
      textarea.focus(); updateCount();
    };

    [
      ["B", () => wrapSel("**")],
      ["I", () => wrapSel("_")],
      ["U", () => wrapSel("<u>", "</u>")],
      ["H1", () => insertLine("# ")],
      ["• List", () => insertLine("- ")],
      ["☐ Check", () => insertLine("- [ ] ")],
      ["Quote", () => insertLine("> ")],
      ["Clear", () => { if (confirm("Clear note?")) { textarea.value = ""; updateCount(); } }]
    ].forEach(([label, fn]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "notes-tool-btn"; b.textContent = label; b.onclick = fn;
      bar.append(b);
    });

    const updateCount = () => {
      const words = textarea.value.trim() ? textarea.value.trim().split(/\s+/).length : 0;
      counter.textContent = `${words} words • ${textarea.value.length} chars`;
    };
    textarea.addEventListener("input", updateCount);
    textarea.parentNode.insertBefore(bar, textarea);
    textarea.parentNode.insertBefore(counter, textarea.nextSibling);
    updateCount();
  }

  /* Android Back button */
  window.__closeProOverlay = () => {
    const back = document.querySelector(".mx-overlay .mx-topbar button");
    if (!back) return false;
    back.click();
    return true;
  };

  new MutationObserver(() => {
    document.querySelectorAll("textarea").forEach(attachNotesToolbar);
  }).observe(document.body, { childList: true, subtree: true });

  return { openVideoPlayer, openPhotoViewer };
})();
