'use strict';
const VERSION = '1.0.0';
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
let master = null, items = [], tab = 'all', selecting = false, busy = false, picking = 0;
const selected = new Set();
const TABS = [['all', 'Shob'], ['fav', '⭐ Favourite'], ['photo', '🖼 Photo'], ['video', '🎬 Video'], ['audio', '🎵 Audio'], ['file', '📄 File'], ['app', '📦 App'], ['link', '🔗 Link'], ['note', '📝 Note']];
const ICON = { photo: '🖼', video: '🎬', audio: '🎵', file: '📄', app: '📦', link: '🔗', note: '📝' };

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
  $('sheetBox').replaceChildren(el('h3', { textContent: title }), ...nodes, el('button', { textContent: 'Bondho', onclick: closeSheet }));
  $('sheet').hidden = false;
}
function closeSheet() { $('sheet').hidden = true; $('sheetBox').replaceChildren(); }
const btn = (label, fn, cls) => el('button', { textContent: label, onclick: fn, className: cls || '' });
async function guard(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(e && e.name === 'QuotaExceededError' ? 'Phone storage e jayga nei' : 'Kaj ta holo na: ' + (e.message || e.name)); }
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
  if (p.length < 4) return msg('Komkhe 4 ta digit din');
  checking = true;
  try {
    if (mode === 'new') {
      if (!first) { first = p; $('pinTitle').textContent = 'PIN abar din'; msg(''); return; }
      if (p !== first) { first = ''; $('pinTitle').textContent = 'Notun PIN din'; return msg('Duto PIN mileni'); }
      return await onPin(p);
    }
    const wait = Math.ceil((+localStorage.getItem('sk-until') - Date.now()) / 1000);
    if (wait > 0) return msg(`${wait} second opekkha korun`);
    msg('Check hocche…');
    let raw;
    try { raw = await unwrap(p, await dbGet('config', 'main')); }
    catch {
      const n = 1 + +localStorage.getItem('sk-fail');
      localStorage.setItem('sk-fail', n);
      if (n >= 5) localStorage.setItem('sk-until', Date.now() + Math.min(30 * 2 ** (n - 5), 3600) * 1000);
      return msg('Bhul PIN');
    }
    localStorage.removeItem('sk-fail'); localStorage.removeItem('sk-until');
    master = await importMaster(raw); raw.fill(0);
    await enter();
  } finally { checking = false; }
}
async function setup() {
  pinScreen('new', 'Notun PIN din (4–12 digit). Bhulle data ferot asbe na!', async p => {
    const raw = rand(32);
    await dbPut('config', 'main', await makeConfig(p, raw));
    master = await importMaster(raw); raw.fill(0);
    await enter();
  });
}
function lock() {
  if (!master) return;
  master = null; items = []; selected.clear(); selecting = false;
  closeViewer(); closeSheet(); $('list').replaceChildren(); $('search').value = '';
  pinScreen('unlock', 'PIN din');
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
    progress(label || 'Unlock hocche…', i / m.chunks);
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
  let n = 0;
  for (const f of files) {
    const id = crypto.randomUUID(), type = kind(f);
    const chunks = await writeBlob(id, f, `Lock hocche ${++n}/${files.length}: ${f.name}`);
    const m = { id, type, name: f.name, mime: f.type, size: f.size, chunks, date: Date.now(), fav: false, thumb: await thumb(f, type) };
   
    await saveMeta(m); items.push(m); render();
  }
  sheet(`${n} ta jinis vault e lock holo ✅`, el('p', { textContent: 'Mone rakhben: asol file ta ekhono Gallery / File Manager e ache. Sheta lukate hole oikhan theke (ar Trash theke) nije delete korun. Delete korar age ekbar vault e khule dekhe nin.' }));
});
function textForm(type, m) {
  const name = el('input', { placeholder: 'Title', value: m?.name || '' });
  const body = type === 'link' ? el('input', { placeholder: 'https://…', type: 'url', value: m?.text || '' }) : el('textarea', { placeholder: 'Ekhane likhun…', value: m?.text || '' });
  sheet(type === 'link' ? 'Link' : 'Gopon note', name, body, btn('Save', async () => {
    let text = body.value.trim();
    if (!text) return toast('Khali rakha jabe na');
    if (type === 'link') {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
      if (!/^https?:\/\//i.test(text)) return toast('Shudhu http / https link');
    }
    const x = m || { id: crypto.randomUUID(), type, date: Date.now(), fav: false };
    Object.assign(x, { name: name.value.trim() || text.slice(0, 40), text, size: enc.encode(text).length });
    await saveMeta(x); if (!m) items.push(x);
    closeSheet(); closeViewer(); render();
  }, 'gold'));
}
async function remove(list) {
  if (!confirm(`${list.length} ta jinis chirokaler moto delete hobe. Nishchit?`)) return;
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
  for (const m of list) { const f = await asFile(m); saveAs(f, f.name); }
  toast('Download folder e unlock kora copy gelo');
});
const share = list => guard(async () => {
  const single = list.length === 1 && list[0];
  let data;
  if (single && single.type === 'link') data = { title: single.name, url: single.text };
  else if (single && single.type === 'note') data = { title: single.name, text: single.text };
  else { const files = []; for (const m of list) files.push(await asFile(m)); data = { files }; }
  if (!navigator.share || (data.files && !navigator.canShare?.(data))) return toast('Ei file share support nei. Download kore share korun.');
  const go = () => { picking = Date.now(); navigator.share(data).then(closeSheet).catch(e => { if (e.name !== 'AbortError') toast('Share holo na'); }); };
  // big files take long to unlock, and the browser then needs a fresh tap
  sheet('Share korar jonyo ready', btn('↗ Ekhon share koro', go, 'gold'));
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
  if (m.type === 'note') body.append(el('pre', { textContent: m.text }));
  else if (m.type === 'link') body.append(el('p', { textContent: m.text }), btn('🌐 Link kholo', () => window.open(m.text, '_blank', 'noopener,noreferrer'), 'gold'));
  if (m.type === 'note' || m.type === 'link') tools.push(btn('📋 Copy', () => navigator.clipboard.writeText(m.text).then(() => toast('Copy holo'))), btn('✏️ Edit', () => textForm(m.type, m)));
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
          tools.push(btn('⟳ Ghorao', () => { deg += 90; apply(); }), btn('🔍 Zoom', () => { z = z >= 3 ? 1 : z + .5; apply(); }));
        } else if (pdf) body.append(el('iframe', { src: currentURL }), el('small', { textContent: 'PDF na dekha gele Download korun.' }));
        else {
          const p = el(m.type, { src: currentURL, controls: true, autoplay: true, playsInline: true });
          p.onerror = () => toast('Ei format phone e play hoy na. Download korun.');
          body.append(p);
          tools.push(btn('⏪ 10s', () => p.currentTime -= 10), btn('10s ⏩', () => p.currentTime += 10));
          const sp = btn('1x', () => { const s = [1, 1.25, 1.5, 2, .5]; p.playbackRate = s[(s.indexOf(p.playbackRate) + 1) % s.length]; sp.textContent = p.playbackRate + 'x'; });
          const loop = btn('🔁 Off', () => { p.loop = !p.loop; loop.textContent = p.loop ? '🔁 On' : '🔁 Off'; });
          tools.push(sp, loop);
          if (m.type === 'video' && document.pictureInPictureEnabled) tools.push(btn('⧉ PiP', () => p.requestPictureInPicture().catch(() => toast('PiP holo na'))));
        }
      }
    } else body.append(el('h1', { textContent: ICON[m.type] }), el('p', { textContent: `${fmt(m.size)} — preview nei. Download kore khulun.` }));
  }
  tools.push(
    btn('⬇ Download', () => download([m]), 'gold'),
    btn('↗ Share', () => share([m])),
    btn('🏷 Rename', async () => { const n = prompt('Notun naam', m.name); if (n?.trim()) { m.name = n.trim(); await saveMeta(m); $('vName').textContent = m.name; render(); } }),
    btn('🗑 Delete', () => remove([m])));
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
    .filter(m => (tab === 'all' || (tab === 'fav' ? m.fav : m.type === tab)) && (m.name + ' ' + (m.text || '')).toLowerCase().includes(q))
    .sort((a, b) => s === 'name' ? a.name.localeCompare(b.name) : s === 'size' ? b.size - a.size : b.date - a.date);
}
function render() {
  $('tabs').replaceChildren(...TABS.map(([k, label]) => btn(label, () => { tab = k; render(); }, k === tab ? 'on' : '')));
  const list = visible();
  $('list').replaceChildren(...list.map(m => {
    const th = el('div', { className: 'th' });
    th.append(m.thumb ? el('img', { src: m.thumb, alt: '' }) : ICON[m.type]);
    const tap = () => { if (!selecting) return view(m); selected.has(m) ? selected.delete(m) : selected.add(m); render(); };
    const info = el('div', { className: 'info', onclick: tap }, el('b', { textContent: m.name }), el('small', { textContent: `${fmt(m.size)} · ${new Date(m.date).toLocaleDateString('en-IN')}` }));
    th.onclick = tap;
    return el('li', { className: selected.has(m) ? 'sel' : '' }, th, info,
      btn(m.fav ? '★' : '☆', async () => { m.fav = !m.fav; await saveMeta(m); render(); }),
      btn('⬇', () => download([m])), btn('↗', () => share([m])));
  }));
  if (!list.length) $('list').append(el('li', { className: 'empty', textContent: 'Ekhane kichu nei. ＋ chepe add korun.' }));
  const total = items.reduce((a, m) => a + m.size, 0);
  $('stats').textContent = `${items.length} ta jinis · ${fmt(total)}`;
  navigator.storage?.estimate?.().then(e => { $('meter').style.width = Math.max(1, e.usage / e.quota * 100) + '%'; $('space').textContent = `${fmt(Math.max(0, e.quota - e.usage))} jayga khali (browser limit)`; });
  $('selBar').hidden = !selecting; $('selCount').textContent = `${selected.size} selected `;
  $('selectBtn').textContent = selecting ? 'Cancel' : 'Select';
}

/* ---------- backup / restore ---------- */
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const b64 = u => btoa(String.fromCharCode(...u));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const backup = () => guard(async () => {
  const c = await dbGet('config', 'main');
  const head = enc.encode(JSON.stringify({ salt: b64(c.salt), iter: c.iter, wrapped: b64(c.wrapped), count: items.length }));
  const parts = ['SNDK1', u32(head.length), head];
  let n = 0;
  for (const m of items) {
    progress('Backup toiri hocche…', n++ / items.length);
    const box = await dbGet('items', m.id), id = enc.encode(m.id);
    parts.push(u32(id.length), id, u32(box.length), new Blob([box]));
    for (let i = 0; i < (m.chunks || 0); i++) {
      const ch = await dbGet('chunks', `${m.id}:${i}`);
      parts.push(u32(ch.length), new Blob([ch]));
    }
  }
  saveAs(new Blob(parts), `sinduk-backup-${new Date().toISOString().slice(0, 10)}.sinduk`);
  toast('Encrypted backup Download folder e gelo');
});
const restore = file => guard(async () => {
  let pos = 0;
  const take = async n => { if (pos + n > file.size) throw new Error('Backup file ta bhanga'); const b = new Uint8Array(await file.slice(pos, pos + n).arrayBuffer()); pos += n; return b; };
  const block = async () => take(new DataView((await take(4)).buffer).getUint32(0));
  if (dec.decode(await take(5)) !== 'SNDK1') throw new Error('Eta Sinduk backup file noy');
  const h = JSON.parse(dec.decode(await block()));
  const p = prompt('Ei backup er PIN din');
  if (!p) return;
  let old;
  try { old = await importMaster(await unwrap(p, { salt: unb64(h.salt), iter: h.iter, wrapped: unb64(h.wrapped) })); }
  catch { throw new Error('Backup er PIN bhul'); }
  for (let n = 0; n < h.count; n++) {
    progress('Restore hocche…', n / h.count);
    const oid = dec.decode(await block());
    const m = JSON.parse(dec.decode(await open_(old, await block(), 'meta:' + oid)));
    m.id = crypto.randomUUID();
    for (let i = 0; i < (m.chunks || 0); i++) {
      const plain = await open_(old, await block(), `${oid}:${i}`);
      await dbPut('chunks', `${m.id}:${i}`, await seal(master, plain, `${m.id}:${i}`));
    }
    await saveMeta(m); items.push(m);
  }
  render(); toast(`${h.count} ta jinis restore holo`);
});

/* ---------- menus / tools ---------- */
function addMenu() {
  const pick = accept => () => { closeSheet(); $('pick').accept = accept; picking = Date.now(); $('pick').click(); };
  sheet('Vault e add korun',
    btn('🖼 Photo', pick('image/*')), btn('🎬 Video', pick('video/*')), btn('🎵 Audio', pick('audio/*')),
    btn('📄 File / 📦 App (APK)', pick('')),
    btn('🔗 Link', () => textForm('link')), btn('📝 Gopon note', () => textForm('note')));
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
  sheet('Password generator', out, btn('Notun', make), btn('📋 Copy', () => navigator.clipboard.writeText(out.value).then(() => toast('Copy holo')), 'gold'));
}
const lockAfter = () => +(localStorage.getItem('sk-lock') ?? 30);
function settings() {
  const sel = el('select', {}, ...[[0, 'Sathe sathe'], [30, '30 second'], [120, '2 minute'], [600, '10 minute']].map(([v, t]) => new Option(t, v)));
  sel.value = lockAfter(); sel.onchange = () => localStorage.setItem('sk-lock', sel.value);
  sheet('Settings & Tools',
    el('small', { textContent: 'App theke beriye gele auto-lock:' }), sel,
    btn('🔑 PIN bodlao', changePin), btn('💾 Encrypted backup', () => { closeSheet(); backup(); }),
    btn('♻️ Backup theke restore', () => { closeSheet(); picking = Date.now(); $('restorePick').click(); }),
    btn('🎲 Password generator', passwordTool),
    installEvt && btn('📲 Phone e install koro', () => { installEvt.prompt(); installEvt = null; closeSheet(); }),
    btn('🔄 Update check', checkUpdate),
    el('small', { textContent: 'Version ' + VERSION }));
}
function changePin() {
  closeSheet();
  const back = () => { $('lock').hidden = true; $('app').hidden = false; };
  const old = prompt('Ekhonkar PIN din');
  if (!old) return;
  guard(async () => {
    let raw;
    try { raw = await unwrap(old, await dbGet('config', 'main')); } catch { return toast('Bhul PIN'); }
    pinScreen('new', 'Notun PIN din', async p => {
      await dbPut('config', 'main', await makeConfig(p, raw)); raw.fill(0);
      back(); toast('PIN bodle gelo');
    });
  });
}

/* ---------- in-app update ---------- */
let reg = null, installEvt = null, updating = false;
async function checkUpdate() {
  try {
    const v = (await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json()).version;
    await reg?.update();
    if (v !== VERSION) { $('updateBar').hidden = false; closeSheet(); toast('Notun version ' + v); }
    else toast('App up to date ✅');
  } catch { toast('Internet nei, pore check korun'); }
}
function applyUpdate() {
  if (busy) return toast('Ager kaj ta shesh hok');
  updating = true;
  if (reg?.waiting) reg.waiting.postMessage('skip'); else location.reload();
}

/* ---------- events ---------- */
$('pad').append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map(k => btn(k, () => press(k), k === 'OK' ? 'gold' : '')));
addEventListener('keydown', e => { if (!$('lock').hidden) { if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); if (e.key === 'Enter') { e.preventDefault(); press('OK'); } } });
$('lockBtn').onclick = lock;
$('settingsBtn').onclick = settings;
$('fab').onclick = addMenu;
$('search').oninput = render; $('sort').onchange = render;
$('selectBtn').onclick = () => { selecting = !selecting; selected.clear(); render(); };
$('selBar').onclick = e => {
  const a = e.target.dataset.sel, list = [...selected];
  if (!a || !list.length) return;
  if (a === 'download') download(list); else if (a === 'share') share(list); else remove(list);
};
$('pick').onchange = e => { const f = [...e.target.files]; e.target.value = ''; picking = 0; if (master && f.length) addFiles(f); else if (f.length) toast('Vault lock hoye giyechilo, abar add korun'); };
$('restorePick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; picking = 0; if (master && f) restore(f); };
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
$('vClose').onclick = closeViewer;
$('vPrev').onclick = () => step(-1); $('vNext').onclick = () => step(1);
$('updateNow').onclick = applyUpdate;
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
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });

(async () => {
  db = await openDB();
  (await dbGet('config', 'main')) ? pinScreen('unlock', 'PIN din') : setup();
  if ('serviceWorker' in navigator) {
    reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) $('updateBar').hidden = false; });
    });
    if (reg.waiting) $('updateBar').hidden = false;
  }
})().catch(e => { $('pinMsg').textContent = 'Ei browser e vault chalu holo na. Chrome e https link theke khulun.'; console.error(e); });
