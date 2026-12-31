'use strict';
const native = window.Native;
const VERSION = native ? native.version() : '2.1.0';
const CHUNK = 4 * 1024 * 1024, ITER = 310000;
const $ = id => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();

/* ---------- database ---------- */
let db;
const openDB = () => new Promise((ok, no) => {
  const r = indexedDB.open('sinduk-vault', 1);
  r.onupgradeneeded = () => ['config', 'items', 'chunks'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = (store, mode, fn) => new Promise((ok, no) => {
  const t = db.transaction(store, mode), r = fn(t.objectStore(store));
  t.oncomplete = () => ok(r && r.result);
  t.onerror = t.onabort = () => no(t.error);
});
const dbGet = (s, k) => tx(s, 'readonly', o => o.get(k));
const dbPut = (s, k, v) => tx(s, 'readwrite', o => o.put(v, k));
const dbDel = (s, k) => tx(s, 'readwrite', o => o.delete(k));
const dbKeys = s => tx(s, 'readonly', o => o.getAllKeys());

/* ---------- crypto ---------- */
const rand = n => crypto.getRandomValues(new Uint8Array(n));
async function kek(pin, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, data, aad) {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, data);
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv); out.set(new Uint8Array(ct), 12);
  return out;
}
const open_ = (key, box, aad) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.subarray(0, 12), additionalData: enc.encode(aad) }, key, box.subarray(12));
const importMaster = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function makeConfig(pin, raw) {
  const salt = rand(16);
  return { salt, iter: ITER, wrapped: await seal(await kek(pin, salt, ITER), raw, 'master') };
}
const unwrap = async (pin, c) => new Uint8Array(await open_(await kek(pin, c.salt, c.iter), c.wrapped, 'master'));

/* ---------- state ---------- */
let master = null, items = [], tab = null, selecting = false, busy = false, picking = 0;
const selected = new Set();
const TABS = [['fav', 'Favorites'], ['photo', 'Photos'], ['video', 'Videos'], ['audio', 'Audio'], ['file', 'Files'], ['app', 'Apps'], ['link', 'Links'], ['note', 'Notes']];
const PATHS = {
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  audio: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', app: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5', star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  more: 'M12 5h.01M12 12h.01M12 19h.01', fav: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  back: 'M15 5l-7 7 7 7', key: 'M11 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M11 12h10M17 12v4M21 12v3',
  backup: 'M12 15V4M7 9l5-5 5 5M5 15v5h14v-5', restore: 'M12 4v11M7 10l5 5 5-5M5 15v5h14v-5',
  dice: 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01', shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2'
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); p.setAttribute('d', PATHS[name]); svg.append(p);
  return svg;
}

/* ---------- ui helpers ---------- */
function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean)); return e;
}
let toastT;
function toast(msg) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 3500); }
function progress(text, p) { $('busy').hidden = false; $('busyText').textContent = text; $('busyBar').style.width = Math.round(p * 100) + '%'; }
const done = () => $('busy').hidden = true;
const fmt = n => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' KB';
function sheet(title, ...nodes) {
  $('sheetBox').replaceChildren(el('h3', { textContent: title }), ...nodes.filter(Boolean), el('button', { textContent: 'Close', onclick: closeSheet }));
  $('sheet').hidden = false;
}
function closeSheet() { $('sheet').hidden = true; $('sheetBox').replaceChildren(); }
const btn = (label, fn, cls) => el('button', { textContent: label, onclick: fn, className: cls || '' });
const row = (name, label, fn) => el('button', { className: 'item', onclick: fn }, icon(name), el('span', { textContent: label }));
let answer = null;
function dialog(title, { text = '', input, value = '', ok = 'OK', cancel = 'Cancel', danger } = {}) {
  answer?.(null);
  return new Promise(resolve => {
    const field = input ? el('input', { type: input, value, inputMode: input === 'password' ? 'numeric' : 'text' }) : null;
    answer = v => { answer = null; $('dialog').hidden = true; resolve(v); };
    $('dialogBox').replaceChildren(...[el('h3', { textContent: title }), text && el('p', { textContent: text }), field,
      el('div', { className: 'row' }, btn(cancel, () => answer(null)), btn(ok, () => answer(field ? field.value : true), danger ? 'danger' : 'primary'))].filter(Boolean));
    $('dialog').hidden = false; field?.focus();
  });
}
async function sendNative(blob, name, forShare) {
  if (!native.begin(name, blob.type || 'application/octet-stream', forShare)) throw new Error('Could not create the file');
  const step = 512 * 1024;
  for (let at = 0; at < blob.size; at += step) {
    progress(forShare ? 'Preparing to share' : 'Saving', at / blob.size);
    if (!native.write(b64(new Uint8Array(await blob.slice(at, at + step).arrayBuffer())))) throw new Error('Could not write the file. Check free space.');
  }
  if (!native.end()) throw new Error('Could not finish the file');
}
const copyText = t => { native ? native.copy(t) : navigator.clipboard.writeText(t); toast('Copied'); };
async function guard(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(e && e.name === 'QuotaExceededError' ? 'Not enough storage space' : 'Something went wrong: ' + (e.message || e.name)); }
  finally { busy = false; done(); }
}

/* ---------- PIN lock ---------- */
let pin = '', first = '', mode = 'unlock', onPin = null, checking = false;
function pinScreen(m, title, handler) {
  mode = m; pin = ''; first = ''; onPin = handler || null;
  $('pinTitle').textContent = title; $('pinMsg').textContent = ''; dots();
  $('app').hidden = true; $('lock').hidden = false;
}
const dots = () => $('dots').replaceChildren(...[...pin].map(() => el('i')));
function press(k) {
  if (checking) return;
  if (k === '⌫') pin = pin.slice(0, -1);
  else if (k === 'OK') return void submit();
  else if (pin.length < 12) pin += k;
  dots();
}
async function submit() {
  const p = pin; pin = ''; dots();
  const msg = t => $('pinMsg').textContent = t;
  if (p.length < 4) return msg('Use at least 4 digits');
  checking = true;
  try {
    if (mode === 'new') {
      if (!first) { first = p; $('pinTitle').textContent = 'Confirm your PIN'; msg(''); return; }
      if (p !== first) { first = ''; $('pinTitle').textContent = 'Enter a new PIN'; return msg('PINs do not match'); }
      return await onPin(p);
    }
    const wait = Math.ceil((+localStorage.getItem('sk-until') - Date.now()) / 1000);
    if (wait > 0) return msg(`Wait ${wait} seconds`);
    msg('Checking…');
    let raw;
    try { raw = await unwrap(p, await dbGet('config', 'main')); }
    catch {
      const n = 1 + +localStorage.getItem('sk-fail');
      localStorage.setItem('sk-fail', n);
      if (n >= 5) localStorage.setItem('sk-until', Date.now() + Math.min(30 * 2 ** (n - 5), 3600) * 1000);
      return msg('Wrong PIN');
    }
    localStorage.removeItem('sk-fail'); localStorage.removeItem('sk-until');
    master = await importMaster(raw); raw.fill(0);
    await enter();
  } finally { checking = false; }
}
async function setup() {
  pinScreen('new', 'Create a PIN (4–12 digits). It cannot be recovered.', async p => {
    const raw = rand(32);
    await dbPut('config', 'main', await makeConfig(p, raw));
    master = await importMaster(raw); raw.fill(0);
    await enter();
  });
}
function lock() {
  if (!master) return;
  master = null; items = []; selected.clear(); selecting = false; tab = null; $('cats').replaceChildren();
  answer?.(null); closeViewer(); closeSheet(); $('list').replaceChildren(); $('search').value = '';
  pinScreen('unlock', 'Enter your PIN');
}
async function enter() {
  items = [];
  for (const id of await dbKeys('items')) {
    const meta = JSON.parse(dec.decode(await open_(master, await dbGet('items', id), 'meta:' + id)));
    items.push(meta);
  }
  await sweep();
  $('lock').hidden = true; $('app').hidden = false; render();
  navigator.storage?.persist?.();
}
// remove chunks left behind by an import that was interrupted
async function sweep() {
  const ids = new Set(items.map(i => i.id));
  for (const k of await dbKeys('chunks')) if (!ids.has(k.split(':')[0])) await dbDel('chunks', k);
}

/* ---------- items ---------- */
const saveMeta = async m => dbPut('items', m.id, await seal(master, enc.encode(JSON.stringify(m)), 'meta:' + m.id));
const kind = f => /\.(apk|apks|xapk|aab|exe|msi|ipa|dmg)$/i.test(f.name) ? 'app' : f.type.startsWith('image/') ? 'photo' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'file';

async function writeBlob(id, blob, label) {
  const n = Math.max(1, Math.ceil(blob.size / CHUNK));
  for (let i = 0; i < n; i++) {
    progress(label, i / n);
    await dbPut('chunks', `${id}:${i}`, await seal(master, await blob.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer(), `${id}:${i}`));
  }
  return n;
}
async function readBlob(m, label) {
  const parts = [];
  for (let i = 0; i < m.chunks; i++) {
    progress(label || 'Decrypting', i / m.chunks);
    parts.push(new Blob([await open_(master, await dbGet('chunks', `${m.id}:${i}`), `${m.id}:${i}`)]));
  }
  return new Blob(parts, { type: m.mime || 'application/octet-stream' });
}
function thumb(file, type) {
  return new Promise(ok => {
    if (type !== 'photo' && type !== 'video') return ok('');
    const url = URL.createObjectURL(file), m = document.createElement(type === 'photo' ? 'img' : 'video');
    const end = v => { clearTimeout(t); URL.revokeObjectURL(url); ok(v); };
    const t = setTimeout(() => end(''), 5000);
    const draw = () => {
      try {
        const c = el('canvas', { width: 120, height: 120 });
        const w = m.videoWidth || m.naturalWidth, h = m.videoHeight || m.naturalHeight, s = Math.min(w, h);
        c.getContext('2d').drawImage(m, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 120, 120);
        end(c.toDataURL('image/jpeg', .7));
      } catch { end(''); }
    };
    m.onerror = () => end('');
    if (type === 'photo') m.onload = draw;
    else { m.muted = true; m.preload = 'auto'; m.onloadeddata = () => { m.onseeked = draw; m.currentTime = Math.min(1, m.duration / 2 || 0); }; }
    m.src = url;
  });
}
const addFiles = files => guard(async () => {
  const added = [];
  for (const f of files) {
    const id = crypto.randomUUID(), type = kind(f);
    const chunks = await writeBlob(id, f, `Encrypting ${added.length + 1} of ${files.length}`);
    // read every part back before the original may be deleted
    let bytes = 0;
    for (let i = 0; i < chunks; i++) bytes += (await open_(master, await dbGet('chunks', `${id}:${i}`), `${id}:${i}`)).byteLength;
    if (bytes !== f.size) throw new Error('Verification failed for ' + f.name);
    const m = { id, type, name: f.name, mime: f.type, size: f.size, chunks, date: Date.now(), fav: false, thumb: await thumb(f, type) };
    await saveMeta(m); items.push(m); added.push({ name: f.name, size: f.size }); render();
  }
  done();
  const count = `${added.length} ${added.length === 1 ? 'file' : 'files'}`;
  if (!native) return void toast(`${count} added. The originals are still on your phone.`);
  if (await dialog('Remove originals?', { text: `${count} saved in the vault. Removing the originals deletes them permanently from the gallery and file manager. The vault will hold the only copy on this phone.`, ok: 'Remove', cancel: 'Keep' })) {
    picking = Date.now(); native.remove(JSON.stringify(added));
  }
});
window.onRemoved = (ok, bad) => {
  picking = 0;
  dialog(bad ? 'Some originals remain' : 'Originals removed', { text: bad ? `Removed: ${ok}. Not removed: ${bad}. Delete those yourself in your file manager.` : `Removed: ${ok}. Copies in cloud backups or other apps are not affected.`, cancel: 'Close' });
};
function textForm(type, m) {
  const name = el('input', { placeholder: 'Title', value: m?.name || '' });
  const body = type === 'link' ? el('input', { placeholder: 'https://…', type: 'url', value: m?.text || '' }) : el('textarea', { placeholder: 'Write here', value: m?.text || '' });
  sheet(type === 'link' ? 'Link' : 'Private note', name, body, btn('Save', async () => {
    let text = body.value.trim();
    if (!text) return toast('This cannot be empty');
    if (type === 'link') {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
      if (!/^https?:\/\//i.test(text)) return toast('Only http and https links are allowed');
    }
    const x = m || { id: crypto.randomUUID(), type, date: Date.now(), fav: false };
    Object.assign(x, { name: name.value.trim() || text.slice(0, 40), text, size: enc.encode(text).length });
    await saveMeta(x); if (!m) items.push(x);
    closeSheet(); closeViewer(); render();
  }, 'primary'));
}
async function remove(list) {
  if (!await dialog('Delete from vault?', { text: `${list.length} ${list.length === 1 ? 'item' : 'items'} will be permanently deleted.`, ok: 'Delete', danger: true })) return;
  for (const m of list) {
    await dbDel('items', m.id);
    for (let i = 0; i < (m.chunks || 0); i++) await dbDel('chunks', `${m.id}:${i}`);
    items.splice(items.indexOf(m), 1);
  }
  selected.clear(); closeViewer(); render();
}

/* ---------- download / share ---------- */
const asFile = async m => m.chunks
  ? new File([await readBlob(m)], m.name, { type: m.mime || 'application/octet-stream' })
  : new File([m.text], m.name.replace(/[\\/:*?"<>|]/g, '_') + '.txt', { type: 'text/plain' });
function saveAs(blob, name) {
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const download = list => guard(async () => {
  for (const m of list) { const f = await asFile(m); native ? await sendNative(f, f.name, false) : saveAs(f, f.name); }
  toast('Saved to Downloads (not encrypted)');
});
const share = list => guard(async () => {
  const single = list.length === 1 && list[0];
  if (native) {
    picking = Date.now();
    if (single && !single.chunks) return native.shareText(single.text);
    if (!single) return toast('Share one file at a time');
    return sendNative(await asFile(single), single.name, true);
  }
  let data;
  if (single && !single.chunks) data = { title: single.name, text: single.text };
  else { const files = []; for (const m of list) files.push(await asFile(m)); data = { files }; }
  if (!navigator.share || (data.files && !navigator.canShare?.(data))) return toast('Sharing is not supported here. Download the file instead.');
  sheet('Ready to share', btn('Share now', () => navigator.share(data).then(closeSheet).catch(() => {}), 'primary'));
});

/* ---------- viewer / player ---------- */
let current = null, currentURL = '';
function closeViewer() {
  $('viewer').hidden = true; $('vBody').replaceChildren(); $('vTools').replaceChildren();
  if (currentURL) URL.revokeObjectURL(currentURL);
  currentURL = ''; current = null;
}
const view = m => guard(async () => {
  closeViewer(); current = m;
  $('vName').textContent = m.name; $('viewer').hidden = false;
  const body = $('vBody'), tools = [];
  if (m.type === 'note') {
  const esc = s => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  let html = esc(m.text || "")
    .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, "<u>$1</u>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/_([^_]+)_/g, "<em>$1</em>")
    .replace(/^# (.*)$/gm, "<h2 style='margin:6px 0'>$1</h2>")
    .replace(/^- \[ \] (.*)$/gm, "☐ $1")
    .replace(/^- \[x\] (.*)$/gm, "☑ $1")
    .replace(/^- (.*)$/gm, "• $1")
    .replace(/^&gt; (.*)$/gm, "<blockquote style='border-left:3px solid var(--accent,#d4af37);padding-left:8px;opacity:.85;margin:4px 0'>$1</blockquote>");
  const pre = el('div', { style: 'white-space:pre-wrap;line-height:1.6;padding:4px 2px;' });
  pre.innerHTML = html;
  body.append(pre);
}
  else if (m.type === 'link') body.append(el('p', { textContent: m.text }), btn('Open link', () => native ? native.open(m.text) : window.open(m.text, '_blank', 'noopener,noreferrer'), 'primary'));
  if (m.type === 'note' || m.type === 'link') tools.push(btn('Copy', () => copyText(m.text)), btn('Edit', () => textForm(m.type, m)));
  if (m.chunks) {
    const textual = /^text\/|json$/.test(m.mime) && m.mime !== 'text/html' && m.size < 1e6;
    const pdf = m.mime === 'application/pdf';
    if (['photo', 'video', 'audio'].includes(m.type) || pdf || textual) {
      const blob = await readBlob(m);
      if (textual) body.append(el('pre', { textContent: await blob.text() }));
      else {
        currentURL = URL.createObjectURL(blob);
        if (m.type === 'photo') {
          const img = el('img', { src: currentURL, alt: m.name });
          let deg = 0, z = 1;
          const apply = () => img.style.transform = `rotate(${deg}deg) scale(${z})`;
          body.append(img);
          tools.push(btn('Gallery Pro', () => window.SindukPro && SindukPro.openPhotoViewer(currentURL, m.name), 'primary'), btn('Rotate', () => { deg += 90; apply(); }), btn('Zoom', () => { z = z >= 3 ? 1 : z + .5; apply(); }));
        } else if (pdf) body.append(el('iframe', { src: currentURL }), el('small', { textContent: 'If the PDF does not show, download it.' }));
        else {
          if (m.type === 'video' && window.SindukPro && SindukPro.openVideoPlayer) { const _u = currentURL, _n = m.name; $('viewer').hidden = true; $('vBody').replaceChildren(); $('vTools').replaceChildren(); SindukPro.openVideoPlayer(_u, _n, { onDownload: () => download(m), onShare: () => share([m]), onClose: () => { if (_u) URL.revokeObjectURL(_u); currentURL = ''; current = null; } }); return; }
          const p = el(m.type, { src: currentURL, controls: true, autoplay: true, playsInline: true });
          p.onerror = () => toast('This format cannot be played. Download it instead.');
          body.append(p);
          tools.push(btn('-10s', () => p.currentTime -= 10), btn('+10s', () => p.currentTime += 10));
          const sp = btn('1x', () => { const s = [1, 1.25, 1.5, 2, .5]; p.playbackRate = s[(s.indexOf(p.playbackRate) + 1) % s.length]; sp.textContent = p.playbackRate + 'x'; });
          const loop = btn('Loop off', () => { p.loop = !p.loop; loop.textContent = p.loop ? 'Loop on' : 'Loop off'; });
          tools.push(sp, loop);
          if (m.type === 'video' && document.pictureInPictureEnabled) tools.push(btn('PiP', () => p.requestPictureInPicture().catch(() => toast('Picture-in-picture failed'))));
        }
      }
    } else body.append(icon(m.type), el('p', { textContent: `${fmt(m.size)}. No preview. Download to open.` }));
  }
  tools.push(
    btn('Download', () => download([m]), 'primary'),
    btn('Share', () => share([m])),
    btn('Rename', async () => { const n = await dialog('Rename', { input: 'text', value: m.name, ok: 'Save' }); if (n?.trim()) { m.name = n.trim(); await saveMeta(m); $('vName').textContent = m.name; render(); } }),
    btn('Delete', () => remove([m]), 'danger'));
  $('vTools').replaceChildren(...tools);
});
function step(d) {
  const l = visible(), i = l.indexOf(current);
  if (i >= 0 && l.length > 1) view(l[(i + d + l.length) % l.length]);
}

/* ---------- list ---------- */
function visible() {
  const q = $('search').value.toLowerCase(), s = $('sort').value;
  return items
    .filter(m => (tab === null || (tab === 'fav' ? m.fav : m.type === tab)) && (m.name + ' ' + (m.text || '')).toLowerCase().includes(q))
    .sort((a, b) => s === 'name' ? a.name.localeCompare(b.name) : s === 'size' ? b.size - a.size : b.date - a.date);
}
function openTab(k) {
  tab = k; selecting = false; selected.clear(); $('search').value = ''; render(); scrollTo(0, 0);
}
function render() {
  const home = tab === null && !$('search').value.trim();
  $('cats').hidden = !home; $('summary').hidden = !home;
  $('listHead').hidden = tab === null; $('listBar').hidden = home; $('list').hidden = home;
  $('listTitle').textContent = TABS.find(t => t[0] === tab)?.[1] || '';
  if (home) selecting = false;
  $('cats').replaceChildren(...TABS.map(([k, label]) => {
    const n = items.filter(m => k === 'fav' ? m.fav : m.type === k).length;
    return el('button', { onclick: () => openTab(k) }, icon(k), el('b', { textContent: label }), el('small', { textContent: `${n} ${n === 1 ? 'item' : 'items'}` }));
  }));
  const list = home ? [] : visible();
  $('list').replaceChildren(...list.map(m => {
    const th = el('div', { className: 'th' });
    th.append(m.thumb ? el('img', { src: m.thumb, alt: '' }) : icon(m.type));
    const tap = () => { if (!selecting) return view(m); selected.has(m) ? selected.delete(m) : selected.add(m); render(); };
    const info = el('div', { className: 'info', onclick: tap }, el('b', { textContent: m.name }), el('small', { textContent: `${fmt(m.size)} · ${new Date(m.date).toLocaleDateString('en-IN')}` }));
    th.onclick = tap;
    return el('li', { className: selected.has(m) ? 'sel' : '' }, th, info,
      el('button', { className: 'plain' + (m.fav ? ' fav' : ''), ariaLabel: 'Favorite', onclick: async () => { m.fav = !m.fav; await saveMeta(m); render(); } }, icon('star')),
      el('button', { className: 'plain', ariaLabel: 'More', onclick: () => sheet(m.name,
        btn('Download', () => { closeSheet(); download([m]); }), btn('Share', () => { closeSheet(); share([m]); }),
        btn('Delete', () => { closeSheet(); remove([m]); }, 'danger')) }, icon('more')));
  }));
  if (!list.length) $('list').append(el('li', { className: 'empty', textContent: $('search').value.trim() ? 'No matching title.' : 'Nothing here yet. Tap + to add.' }));
  const total = items.reduce((a, m) => a + m.size, 0);
  $('stats').textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'} · ${fmt(total)}`;
  navigator.storage?.estimate?.().then(e => { $('meter').style.width = Math.max(1, e.usage / e.quota * 100) + '%'; $('space').textContent = `${fmt(Math.max(0, e.quota - e.usage))} available`; });
  $('selBar').hidden = !selecting; $('selCount').textContent = `${selected.size} selected `;
  $('selectBtn').textContent = selecting ? 'Cancel' : 'Select';
}

/* ---------- backup / restore ---------- */
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const b64 = u => {
  let text = '';
  for (let i = 0; i < u.length; i += 0x8000) text += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(text);
};
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const backup = () => guard(async () => {
  const c = await dbGet('config', 'main');
  const head = enc.encode(JSON.stringify({ salt: b64(c.salt), iter: c.iter, wrapped: b64(c.wrapped), count: items.length }));
  const parts = ['SNDK1', u32(head.length), head];
  let n = 0;
  for (const m of items) {
    progress('Creating backup', n++ / items.length);
    const box = await dbGet('items', m.id), id = enc.encode(m.id);
    parts.push(u32(id.length), id, u32(box.length), new Blob([box]));
    for (let i = 0; i < (m.chunks || 0); i++) {
      const ch = await dbGet('chunks', `${m.id}:${i}`);
      parts.push(u32(ch.length), new Blob([ch]));
    }
  }
  const name = `sinduk-backup-${Date.now()}.sinduk`;
  native ? await sendNative(new Blob(parts), name, false) : saveAs(new Blob(parts), name);
  toast('Encrypted backup saved to Downloads');
});
const restore = file => guard(async () => {
  let pos = 0;
  const take = async n => { if (pos + n > file.size) throw new Error('The backup file is damaged'); const b = new Uint8Array(await file.slice(pos, pos + n).arrayBuffer()); pos += n; return b; };
  const block = async () => take(new DataView((await take(4)).buffer).getUint32(0));
  if (dec.decode(await take(5)) !== 'SNDK1') throw new Error('This is not a Sinduk backup');
  const h = JSON.parse(dec.decode(await block()));
  done();
  const p = await dialog('Backup PIN', { input: 'password', ok: 'Restore' });
  if (!p) return;
  let old;
  try { old = await importMaster(await unwrap(p, { salt: unb64(h.salt), iter: h.iter, wrapped: unb64(h.wrapped) })); }
  catch { throw new Error('Wrong backup PIN'); }
  for (let n = 0; n < h.count; n++) {
    progress('Restoring', n / h.count);
    const oid = dec.decode(await block());
    const m = JSON.parse(dec.decode(await open_(old, await block(), 'meta:' + oid)));
    m.id = crypto.randomUUID();
    for (let i = 0; i < (m.chunks || 0); i++) {
      const plain = await open_(old, await block(), `${oid}:${i}`);
      await dbPut('chunks', `${m.id}:${i}`, await seal(master, plain, `${m.id}:${i}`));
    }
    await saveMeta(m); items.push(m);
  }
  render(); toast(`Restored ${h.count} items`);
});

/* ---------- menus / tools ---------- */
function addMenu() {
  const pick = accept => () => { closeSheet(); $('pick').accept = accept; picking = Date.now(); $('pick').click(); };
  sheet('Add to vault',
    row('photo', 'Photos', pick('image/*')), row('video', 'Videos', pick('video/*')), row('audio', 'Audio', pick('audio/*')),
    row('file', 'Files and APKs', pick('')), row('link', 'Link', () => textForm('link')), row('note', 'Private note', () => textForm('note')));
}
function passwordTool() {
  const out = el('input', { readOnly: true });
  const make = () => {
    const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*?';
    const limit = 256 - (256 % set.length);
    let s = ''; while (s.length < 18) for (const b of rand(32)) if (b < limit && s.length < 18) s += set[b % set.length];
    out.value = s;
  };
  make();
  sheet('Password generator', out, btn('Generate new', make), btn('Copy', () => copyText(out.value), 'primary'));
}
const lockAfter = () => +(localStorage.getItem('sk-lock') ?? 30);
function settings() {
  const sel = el('select', {}, ...[[0, 'Immediately'], [30, '30 seconds'], [120, '2 minutes'], [600, '10 minutes']].map(([v, t]) => new Option(t, v)));
  sel.value = lockAfter(); sel.onchange = () => localStorage.setItem('sk-lock', sel.value);
  const secure = native && row('shield', '', () => { native.setSecure(!native.secure()); setTimeout(label, 100); });
  const label = () => secure && (secure.lastChild.textContent = 'Block screenshots: ' + (native.secure() ? 'On' : 'Off'));
  label();
  sheet('Settings',
    el('label', { className: 'item' }, icon('clock'), el('span', { textContent: 'Auto-lock' }), sel),
    row('key', 'Change PIN', changePin), row('backup', 'Create encrypted backup', () => { closeSheet(); backup(); }),
    row('restore', 'Restore from backup', () => { closeSheet(); picking = Date.now(); $('restorePick').click(); }),
    row('dice', 'Password generator', passwordTool), secure,
    row('shield', 'Pro features & Themes', () => { closeSheet(); window.SindukPro && SindukPro.openProHub(); }),
    native && row('refresh', 'Check for updates', checkUpdate),
    el('small', { textContent: 'Version ' + VERSION }));
}
async function changePin() {
  closeSheet();
  const old = await dialog('Current PIN', { input: 'password', ok: 'Next' });
  if (!old) return;
  guard(async () => {
    let raw;
    try { raw = await unwrap(old, await dbGet('config', 'main')); } catch { return toast('Wrong PIN'); }
    pinScreen('new', 'Enter a new PIN', async p => {
      await dbPut('config', 'main', await makeConfig(p, raw)); raw.fill(0);
      $('lock').hidden = true; $('app').hidden = false; toast('PIN changed');
    });
  });
}

/* ---------- updates ---------- */
async function checkUpdate() {
  try {
    const r = await (await fetch("https://api.github.com/repos/streetzone/sinduk/releases/latest", { cache: "no-store" })).json();
    const apk = r.assets[0].browser_download_url;
    if (r.tag_name === "v" + VERSION) return toast("You have the latest version");
    closeSheet();
    if (await dialog("Update available", { text: r.tag_name, ok: "Download" })) {
      if (native && window.Native && window.Native.downloadUpdate) {
        const bar = el("div", { style: "width:100%;height:10px;background:#333;border-radius:5px;overflow:hidden;margin:12px 0;" });
        const fill = el("div", { style: "width:0%;height:100%;background:#4caf50;transition:width .2s;" });
        bar.append(fill);
        const txt = el("small", { textContent: "Downloading... 0%" });
        const instBtn = btn("Install Update", () => window.Native.installUpdate(), "primary");
        instBtn.style.display = "none";
        instBtn.style.marginTop = "10px";
        sheet("Updating " + r.tag_name, bar, txt, instBtn);
        window.onUpdateProgress = (pct, done) => {
          if (pct < 0) { txt.textContent = "Download failed. Please try again."; return; }
          fill.style.width = pct + "%";
          txt.textContent = done ? "Download complete! Ready to install." : "Downloading... " + pct + "%";
          if (done) instBtn.style.display = "block";
        };
        window.Native.downloadUpdate(apk);
      } else {
        native.open(apk);
      }
    }
  } catch { toast("Could not check for updates"); }
}
window.goBack = () => {
  if (window.__closeProOverlay && window.__closeProOverlay()) return true;
  if (typeof answer !== "undefined" && answer) answer(null);
  else if (!$("sheet").hidden) closeSheet();
  else if (!$("viewer").hidden) closeViewer();
  else if (typeof selecting !== "undefined" && selecting) { selecting = false; selected.clear(); render(); }
  else if ($("search") && $("search").value) { $("search").value = ""; render(); }
  else if (typeof tab !== "undefined" && tab !== null) openTab(null);
  else return false;
  return true;
};

/* ---------- events ---------- */
$('pad').append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map(k => btn(k, () => press(k), k === 'OK' ? 'primary' : '')));
addEventListener('keydown', e => { if (!$('lock').hidden) { if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); if (e.key === 'Enter') { e.preventDefault(); press('OK'); } } });
$('lockBtn').onclick = lock;
$('settingsBtn').onclick = settings;
$('fab').onclick = addMenu;
$('search').oninput = render; $('backBtn').onclick = () => openTab(null); $('backBtn').append(icon('back')); $('sort').onchange = render;
$('selectBtn').onclick = () => { selecting = !selecting; selected.clear(); render(); };
$('selBar').onclick = e => {
  const a = e.target.dataset.sel, list = [...selected];
  if (!a || !list.length) return;
  if (a === 'download') download(list); else if (a === 'share') share(list); else remove(list);
};
$('pick').onchange = e => { const f = [...e.target.files]; e.target.value = ''; picking = 0; if (master && f.length) addFiles(f); else if (f.length) toast('The vault was locked. Please add the files again.'); };
$('restorePick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; picking = 0; if (master && f) restore(f); };
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
$('vClose').onclick = closeViewer;
$('vPrev').onclick = () => step(-1); $('vNext').onclick = () => step(1);
let hiddenAt = 0, hideTimer;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideTimer);
  const pip = !!document.pictureInPictureElement;
  if (document.hidden) {
    hiddenAt = Date.now();
    $('cover').hidden = !master;
    // the file picker and share sheet also hide the page, so allow them 5 minutes
    const wait = Date.now() - picking < 300000 ? 300 : lockAfter();
    if (!busy && !pip) wait ? hideTimer = setTimeout(lock, wait * 1000) : lock();
  } else {
    const wait = Date.now() - picking < 300000 ? 300 : lockAfter();
    if (hiddenAt && !busy && !pip && Date.now() - hiddenAt >= wait * 1000) lock();
    $('cover').hidden = true;
  }
});

(async () => {
  db = await openDB();
  (await dbGet('config', 'main')) ? pinScreen('unlock', 'Enter your PIN') : setup();
  if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
})().catch(e => { $('pinMsg').textContent = 'The vault could not start.'; console.error(e); });
