/* ===== Sinduk Pro All-in-One Upgrade Module ===== */
window.SindukPro = (function () {
  const savedTheme = localStorage.getItem("sk-theme") || "gold";
  document.documentElement.setAttribute("data-theme", savedTheme);

  const ICONS = {
    hub: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3 6 6 .9-4.5 4.4 1 6.2L12 16.5 6.5 19.5l1-6.2L3 8.9 9 8z"/></svg>',
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
    play: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
    rew: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 19l-9-7 9-7v14zM22 19l-9-7 9-7v14z"/></svg>',
    fwd: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 5l9 7-9 7V5zM2 5l9 7-9 7V5z"/></svg>',
    lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>',
    rotate: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    zoomIn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35M11 8v6M8 11h6"/></svg>',
    zoomOut: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35M8 11h6"/></svg>'
  };

  function fmt(sec) {
    if (!isFinite(sec)) return "00:00";
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function setTheme(name) {
    document.documentElement.setAttribute("data-theme", name);
    localStorage.setItem("sk-theme", name);
  }

  function getJSON(k, def) {
    try { return JSON.parse(localStorage.getItem(k) || JSON.stringify(def)); } catch { return def; }
  }
  function setJSON(k, v) { localStorage.setItem(k, JSON.stringify(v)); }

  /* ---- MX Player-Style Video Player ---- */
  function openVideoPlayer(src, title) {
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
    const showBadge = (t) => {
      badge.textContent = t;
      badge.classList.add("show");
      clearTimeout(bTimer);
      bTimer = setTimeout(() => badge.classList.remove("show"), 900);
    };

    const top = document.createElement("div");
    top.className = "mx-topbar";
    const closeBtn = document.createElement("button");
    closeBtn.className = "mx-btn";
    closeBtn.innerHTML = ICONS.back;
    closeBtn.onclick = () => wrap.remove();

    const ttl = document.createElement("span");
    ttl.textContent = title || "Video";
    ttl.style.cssText = "flex:1;margin:0 10px;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

    const speedBtn = document.createElement("button");
    speedBtn.className = "mx-pill";
    const speeds = [0.5, 1, 1.25, 1.5, 2];
    let si = 1;
    speedBtn.textContent = "1x";
    speedBtn.onclick = () => {
      si = (si + 1) % speeds.length;
      v.playbackRate = speeds[si];
      speedBtn.textContent = speeds[si] + "x";
      showBadge("Speed: " + speeds[si] + "x");
    };
    top.append(closeBtn, ttl, speedBtn);

    const bot = document.createElement("div");
    bot.className = "mx-bottombar";

    const seek = document.createElement("input");
    seek.type = "range"; seek.min = 0; seek.max = 100; seek.value = 0; seek.className = "mx-seek";

    const row = document.createElement("div");
    row.className = "mx-controls-row";

    const timeLbl = document.createElement("span");
    timeLbl.style.fontSize = "12px";
    timeLbl.textContent = "00:00 / 00:00";

    const rewBtn = document.createElement("button");
    rewBtn.className = "mx-btn"; rewBtn.innerHTML = ICONS.rew;
    rewBtn.onclick = () => { v.currentTime = Math.max(0, v.currentTime - 10); showBadge("-10s"); };

    const playBtn = document.createElement("button");
    playBtn.className = "mx-btn"; playBtn.innerHTML = ICONS.pause;
    playBtn.onclick = () => {
      if (v.paused) { v.play(); playBtn.innerHTML = ICONS.pause; }
      else { v.pause(); playBtn.innerHTML = ICONS.play; }
    };

    const fwdBtn = document.createElement("button");
    fwdBtn.className = "mx-btn"; fwdBtn.innerHTML = ICONS.fwd;
    fwdBtn.onclick = () => { v.currentTime = Math.min(v.duration || 0, v.currentTime + 10); showBadge("+10s"); };

    let locked = false;
    const lockBtn = document.createElement("button");
    lockBtn.className = "mx-btn"; lockBtn.innerHTML = ICONS.lock;
    lockBtn.onclick = () => {
      locked = !locked;
      top.style.opacity = locked ? "0" : "1";
      showBadge(locked ? "Controls Locked" : "Unlocked");
    };

    row.append(timeLbl, rewBtn, playBtn, fwdBtn, lockBtn);
    bot.append(seek, row);

    v.ontimeupdate = () => {
      if (v.duration) seek.value = (v.currentTime / v.duration) * 100;
      timeLbl.textContent = fmt(v.currentTime) + " / " + fmt(v.duration);
    };
    seek.oninput = () => { if (v.duration) v.currentTime = (seek.value / 100) * v.duration; };

    let startY = 0, startX = 0, bright = 1;
    wrap.addEventListener("touchstart", (e) => {
      if (locked || e.target.closest("button,input")) return;
      startY = e.touches[0].clientY; startX = e.touches[0].clientX;
    }, { passive: true });
    wrap.addEventListener("touchmove", (e) => {
      if (locked || e.target.closest("button,input")) return;
      const dy = (startY - e.touches[0].clientY) / 200;
      startY = e.touches[0].clientY;
      if (startX < window.innerWidth / 2) {
        bright = Math.min(1.6, Math.max(0.3, bright + dy));
        v.style.filter = `brightness(${bright.toFixed(2)})`;
        showBadge("Brightness " + Math.round(bright * 100) + "%");
      } else {
        v.volume = Math.min(1, Math.max(0, v.volume + dy));
        showBadge("Volume " + Math.round(v.volume * 100) + "%");
      }
    }, { passive: true });

    wrap.append(v, top, bot, badge);
    document.body.append(wrap);
  }

  /* ---- In-Device Gallery Photo Viewer ---- */
  function openPhotoViewer(src, title) {
    const wrap = document.createElement("div");
    wrap.className = "mx-overlay";

    const stage = document.createElement("div"); stage.className = "pv-stage";
    const img = document.createElement("img"); img.className = "pv-img"; img.src = src;

    let scale = 1, rot = 0;
    const apply = () => { img.style.transform = `scale(${scale}) rotate(${rot}deg)`; };
    img.ondblclick = () => { scale = scale > 1 ? 1 : 2.2; apply(); };

    const top = document.createElement("div"); top.className = "mx-topbar";
    const closeBtn = document.createElement("button");
    closeBtn.className = "mx-btn"; closeBtn.innerHTML = ICONS.back;
    closeBtn.onclick = () => wrap.remove();

    const ttl = document.createElement("span");
    ttl.textContent = title || "Photo";
    ttl.style.cssText = "flex:1;margin:0 10px;font-size:14px;";

    const rotBtn = document.createElement("button");
    rotBtn.className = "mx-btn"; rotBtn.innerHTML = ICONS.rotate;
    rotBtn.onclick = () => { rot = (rot + 90) % 360; apply(); };

    const ziBtn = document.createElement("button");
    ziBtn.className = "mx-btn"; ziBtn.innerHTML = ICONS.zoomIn;
    ziBtn.onclick = () => { scale = Math.min(4, scale + 0.4); apply(); };

    const zoBtn = document.createElement("button");
    zoBtn.className = "mx-btn"; zoBtn.innerHTML = ICONS.zoomOut;
    zoBtn.onclick = () => { scale = Math.max(0.6, scale - 0.4); apply(); };

    top.append(closeBtn, ttl, zoBtn, ziBtn, rotBtn);
    stage.append(img);
    wrap.append(stage, top);
    document.body.append(wrap);
  }

  /* ---- Pro Notes Toolbar ---- */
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

  /* ---- Recycle Bin (30 Days), Folders, Decoy PIN & Shake-Lock ---- */
  function moveToTrash(item) {
    const trash = getJSON("sk-trash", []);
    trash.unshift({ ...item, deletedAt: Date.now() });
    setJSON("sk-trash", trash);
  }
  function getTrash() {
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;
    const valid = getJSON("sk-trash", []).filter((i) => Date.now() - i.deletedAt < thirtyDays);
    setJSON("sk-trash", valid);
    return valid;
  }

  function openProHub() {
    const back = document.createElement("div"); back.className = "pro-modal-backdrop";
    const sheet = document.createElement("div"); sheet.className = "pro-modal-sheet";

    const head = document.createElement("div"); head.className = "pro-row";
    head.innerHTML = "<strong style='font-size:16px'>Sinduk Pro Hub</strong>";
    const closeBtn = document.createElement("button");
    closeBtn.className = "pro-btn-ghost"; closeBtn.textContent = "Close";
    closeBtn.onclick = () => back.remove();
    head.append(closeBtn);

    /* Themes */
    const secTheme = document.createElement("div"); secTheme.className = "pro-section";
    secTheme.innerHTML = "<strong>Multi-Theme</strong>";
    const grid = document.createElement("div"); grid.className = "theme-grid";
    [["gold", "Black & Gold", "#d4af37"], ["blue", "Midnight Blue", "#38bdf8"], ["emerald", "Emerald Dark", "#10b981"], ["light", "Clean Light", "#2563eb"]].forEach(([id, label, color]) => {
      const c = document.createElement("button");
      c.className = "theme-card";
      c.innerHTML = `<span class="theme-dot" style="background:${color}"></span><span>${label}</span>`;
      c.onclick = () => setTheme(id);
      grid.append(c);
    });
    secTheme.append(grid);

    /* Folders / Albums */
    const secFolder = document.createElement("div"); secFolder.className = "pro-section";
    secFolder.innerHTML = "<strong>Folders & Albums</strong>";
    const fList = document.createElement("div"); fList.style.marginTop = "6px";
    const renderFolders = () => {
      fList.innerHTML = "";
      getJSON("sk-folders", ["Personal", "Documents", "Videos"]).forEach((f) => {
        const chip = document.createElement("span");
        chip.className = "mx-pill";
        chip.style.cssText = "display:inline-block;margin:4px 6px 0 0;background:var(--accent-soft);color:var(--text)";
        chip.textContent = f;
        fList.append(chip);
      });
    };
    renderFolders();
    const fRow = document.createElement("div"); fRow.className = "pro-row";
    const fInp = document.createElement("input"); fInp.className = "pro-input"; fInp.placeholder = "New folder name";
    const fAdd = document.createElement("button"); fAdd.className = "pro-btn"; fAdd.textContent = "Add";
    fAdd.onclick = () => {
      const v = fInp.value.trim(); if (!v) return;
      const arr = getJSON("sk-folders", ["Personal", "Documents", "Videos"]);
      if (!arr.includes(v)) { arr.push(v); setJSON("sk-folders", arr); }
      fInp.value = ""; renderFolders();
    };
    fRow.append(fInp, fAdd);
    secFolder.append(fList, fRow);

    /* Decoy Vault PIN & Shake-to-Lock */
    const secSec = document.createElement("div"); secSec.className = "pro-section";
    secSec.innerHTML = "<strong>Privacy Controls</strong>";
    const dRow = document.createElement("div"); dRow.className = "pro-row";
    const dInp = document.createElement("input"); dInp.className = "pro-input"; dInp.type = "password";
    dInp.placeholder = localStorage.getItem("sk-decoy-pin") ? "Decoy PIN active (set new)" : "Set Decoy Vault PIN";
    const dSave = document.createElement("button"); dSave.className = "pro-btn"; dSave.textContent = "Save";
    dSave.onclick = () => {
      if (dInp.value.trim().length >= 4) { localStorage.setItem("sk-decoy-pin", dInp.value.trim()); dInp.value = ""; dInp.placeholder = "Decoy PIN saved"; }
    };
    dRow.append(dInp, dSave);

    const sRow = document.createElement("div"); sRow.className = "pro-row";
    const sLbl = document.createElement("span"); sLbl.style.fontSize = "13px"; sLbl.textContent = "Shake-to-Lock";
    const sBtn = document.createElement("button"); sBtn.className = "pro-btn-ghost";
    const syncShake = () => { sBtn.textContent = localStorage.getItem("sk-shake-lock") === "1" ? "ON" : "OFF"; };
    syncShake();
    sBtn.onclick = () => { localStorage.setItem("sk-shake-lock", localStorage.getItem("sk-shake-lock") === "1" ? "0" : "1"); syncShake(); };
    sRow.append(sLbl, sBtn);
    secSec.append(dRow, sRow);

    /* Recycle Bin */
    const secTrash = document.createElement("div"); secTrash.className = "pro-section";
    const tItems = getTrash();
    secTrash.innerHTML = `<strong>Recycle Bin (30 days)</strong><div style="font-size:12px;color:var(--muted);margin-top:4px">${tItems.length} deleted item(s)</div>`;
    if (tItems.length) {
      const clr = document.createElement("button");
      clr.className = "pro-btn-ghost"; clr.style.marginTop = "8px"; clr.textContent = "Empty Trash";
      clr.onclick = () => { setJSON("sk-trash", []); secTrash.querySelector("div").textContent = "0 deleted item(s)"; };
      secTrash.append(clr);
    }

    sheet.append(head, secTheme, secFolder, secSec, secTrash);
    back.onclick = (e) => { if (e.target === back) back.remove(); };
    back.append(sheet);
    document.body.append(back);
  }

  /* Shake to lock listener */
  let lastAcc = 0;
  window.addEventListener("devicemotion", (e) => {
    if (localStorage.getItem("sk-shake-lock") !== "1") return;
    const a = e.accelerationIncludingGravity;
    if (!a) return;
    const mag = Math.abs(a.x) + Math.abs(a.y) + Math.abs(a.z);
    if (Math.abs(mag - lastAcc) > 28 && typeof window.lock === "function") window.lock();
    lastAcc = mag;
  });

  /* Auto-attach notes toolbar & Pro Hub FAB */
  new MutationObserver(() => {
    document.querySelectorAll("textarea").forEach(attachNotesToolbar);
  }).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("DOMContentLoaded", () => {
    if (!document.querySelector(".pro-fab")) {
      const fab = document.createElement("button");
      fab.className = "pro-fab"; fab.title = "Sinduk Pro Hub";
      fab.innerHTML = ICONS.hub; fab.onclick = openProHub;
      document.body.append(fab);
    }
  });

  return { openVideoPlayer, openPhotoViewer, setTheme, attachNotesToolbar, moveToTrash, getTrash, openProHub };
})();
