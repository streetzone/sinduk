'use strict';
const native = window.Native;
const VERSION = native ? native.version() : '3.0.0';
const CHUNK = 4 * 1024 * 1024, ITER = 310000, DAY = 864e5;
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
let master = null, vault = 'main', items = [], meta = { folders: [], word: '' };
let tab = null, selecting = false, busy = false, picking = 0, calc = '';
const selected = new Set(), opened = new Set();
const TYPES = [['photo', 'Photos'], ['video', 'Videos'], ['audio', 'Audio'], ['file', 'Files'], ['app', 'Apps'], ['link', 'Links'], ['note', 'Notes'], ['fav', 'Favorites']];
const THEMES = { blue: ['Midnight Blue', '#0a1020', '#121a30', '#223052', '#5aa2ff', '#eef2ff', '#8a96b8'], gold: ['Black Gold', '#000000', '#0e0e0e', '#242424', '#d8b56a', '#eeeeee', '#808080'],
  emerald: ['Emerald', '#06130f', '#0d211a', '#1b382d', '#35c98f', '#e8fff6', '#7fa597'], purple: ['Royal Purple', '#120b1f', '#1d1330', '#32224f', '#b08cff', '#f3edff', '#9c8fb8'],
  crimson: ['Crimson', '#110708', '#1e0e10', '#3a1c20', '#ef5466', '#ffecee', '#ab8589'], white: ['Clean White', '#f6f6f4', '#ffffff', '#dedcd6', '#1d4ed8', '#111111', '#666666'] };
const FONTS = { serif: ['Classic serif', 'serif'], modern: ['Modern', 'system-ui, sans-serif'], mono: ['Tech mono', 'monospace'] };
const pref = (k, d) => localStorage.getItem('sk-' + k) ?? d;
const setPref = (k, v) => localStorage.setItem('sk-' + k, v);
function applyLook() {
  const t = THEMES[pref('theme3', 'blue')] || THEMES.blue, s = document.documentElement.style;
  ['bg', 'card', 'line', 'accent', 'text', 'mute'].forEach((k, i) => s.setProperty('--' + k, t[i + 1]));
  s.setProperty('--font', (FONTS[pref('font', 'serif')] || FONTS.serif)[1]);
  s.colorScheme = t === THEMES.white ? 'light' : 'dark';
  native?.background(t[1]);
}

/* ---------- ui helpers ---------- */
const PATHS = {
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  audio: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', app: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5', fav: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  more: 'M12 5h.01M12 12h.01M12 19h.01', back: 'M15 5l-7 7 7 7', key: 'M11 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M11 12h10M17 12v4M21 12v3',
  backup: 'M12 15V4M7 9l5-5 5 5M5 15v5h14v-5', restore: 'M12 4v11M7 10l5 5 5-5M5 15v5h14v-5',
  dice: 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
  folder: 'M3 6h6l2 2h10v11H3z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  finger: 'M5 11a7 7 0 0 1 14 0v3M8 20c1-3 1-6 1-9a3 3 0 0 1 6 0c0 4 0 7-1 10M12 11v3c0 3-1 5-2 7',
  flip: 'M7 3h10v18H7zM11 18h2', calc: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  color: 'M12 3a9 9 0 1 0 0 18c2 0 1-2 2-3s7 1 7-6-4-9-9-9M8 10h.01M12 8h.01M16 10h.01', text: 'M5 6V4h14v2M12 4v16M9 20h6', plus: 'M12 5v14M5 12h14'
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); p.setAttribute('d', PATHS[name]); svg.append(p);
  return svg;
}
function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean)); return e;
}
let toastT;
function toast(msg) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 3500); }
function progress(text, p) { $('busy').hidden = false; $('busyText').textContent = text; $('busyBar').style.width = Math.round(p * 100) + '%'; }
const done = () => $('busy').hidden = true;
const fmt = n => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' KB';
const btn = (label, fn, cls) => el('button', { textContent: label, onclick: fn, className: cls || '' });
const row = (name, label, fn, cls) => el('button', { className: 'item ' + (cls || ''), onclick: fn }, icon(name), el('span', { textContent: label }));
const toggle = (name, label, on, fn) => el('button', { className: 'item', role: 'switch', ariaChecked: String(!!on), onclick: fn }, icon(name), el('span', { textContent: label }), el('i', { className: 'sw' + (on ? ' on' : '') }));
function sheet(title, ...nodes) {
  $('sheetBox').replaceChildren(el('h3', { textContent: title }), ...nodes.filter(Boolean), el('button', { textContent: 'Close', onclick: closeSheet }));
  $('sheet').hidden = false;
}
function closeSheet() { $('sheet').hidden = true; $('sheetBox').replaceChildren(); }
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
async function guard(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(e && e.name === 'QuotaExceededError' ? 'Not enough storage space' : 'Something went wrong: ' + (e.message || e.name)); }
  finally { busy = false; done(); }
}
const b64 = u => {
  let text = '';
  for (let i = 0; i < u.length; i += 0x8000) text += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(text);
};
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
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

/* ---------- PIN lock ---------- */
let pin = '', first = '', mode = 'unlock', onPin = null, checking = false;
const disguised = () => !!native?.disguised();
function pinScreen(m, title, handler) {
  mode = m; pin = ''; first = ''; calc = ''; onPin = handler || null;
  $('pinTitle').textContent = title; $('pinMsg').textContent = ''; dots();
  const asCalc = m === 'unlock' && disguised();
  $('pinBox').hidden = asCalc; $('calcBox').hidden = !asCalc; $('calcOut').textContent = '0';
  $('bioBtn').hidden = !(m === 'unlock' && native?.bioEnabled());
  $('app').hidden = true; $('lock').hidden = false;
}
const dots = () => $('dots').replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => el('i', { className: i < pin.length ? 'on' : '' })));
function press(k) {
  if (checking) return;
  if (k === '⌫') pin = pin.slice(0, -1);
  else if (k === 'OK') return void submit();
  else if (pin.length < 12) pin += k;
  dots();
}
const waitLeft = () => Math.ceil((+pref('until', 0) - Date.now()) / 1000);
function wrongPin() {
  const n = 1 + +pref('fail', 0);
  setPref('fail', n);
  if (n >= 5) setPref('until', Date.now() + Math.min(30 * 2 ** (n - 5), 3600) * 1000);
  setPref('log', JSON.stringify([Date.now(), ...JSON.parse(pref('log', '[]'))].slice(0, 50)));
}
// returns which vault a PIN opens, with its raw key
async function tryPin(p) {
  for (const name of ['main', 'decoy']) {
    const c = await dbGet('config', name);
    if (!c) continue;
    try { return { name, raw: await unwrap(p, c) }; } catch { /* not this vault */ }
  }
  return null;
}
async function unlockWith(p) {
  const hit = await tryPin(p);
  if (!hit) return false;
  localStorage.removeItem('sk-fail'); localStorage.removeItem('sk-until');
  vault = hit.name; master = await importMaster(hit.raw); hit.raw.fill(0);
  await enter();
  return true;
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
    if (waitLeft() > 0) return msg(`Wait ${waitLeft()} seconds`);
    msg('Checking…');
    if (!await unlockWith(p)) { wrongPin(); msg('Wrong PIN'); }
  } finally { checking = false; }
}
// calculator disguise: typing the PIN and then "=" opens the vault
function solve(text) {
  const t = text.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').match(/\d*\.?\d+|[-+*/]/g) || [];
  let i = 0;
  const num = () => { if (t[i] === '-') { i++; return -num(); } return parseFloat(t[i++]); };
  const term = () => { let v = num(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * num() : v / num(); return v; };
  let v = term();
  while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + term() : v - term();
  return Number.isFinite(v) ? String(+v.toFixed(8)) : 'Error';
}
async function calcPress(k) {
  if (checking) return;
  if (k === 'C') calc = '';
  else if (k === '⌫') calc = calc.slice(0, -1);
  else if (k === '=') {
    if (/^\d{4,12}$/.test(calc) && waitLeft() <= 0) {
      checking = true;
      const ok = await unlockWith(calc).finally(() => checking = false);
      if (ok) return void (calc = '');
      wrongPin();
    }
    calc = calc ? solve(calc) : '';
  } else calc = (calc === 'Error' ? '' : calc) + k;
  $('calcOut').textContent = calc || '0';
}
window.onBio = async p => { if (!master && !$('lock').hidden && !await unlockWith(p)) toast('Use your PIN, then turn fingerprint on again'); };
async function setup() {
  pinScreen('new', 'Create a PIN (4–12 digits). It cannot be recovered.', async p => {
    const raw = rand(32);
    await dbPut('config', 'main', await makeConfig(p, raw));
    vault = 'main'; master = await importMaster(raw); raw.fill(0);
    await enter();
  });
}
function lock() {
  if (!master) return;
  savePos();
  master = null; items = []; meta = { folders: [], word: '' }; selected.clear(); opened.clear(); selecting = false; tab = null;
  answer?.(null); closeViewer(); closeSheet(); $('list').replaceChildren(); $('tiles').replaceChildren(); $('folders').replaceChildren(); $('search').value = '';
  pinScreen('unlock', 'Welcome back');
}
async function enter() {
  items = [];
  for (const id of await dbKeys('items')) {
    try { items.push(JSON.parse(dec.decode(await open_(master, await dbGet('items', id), 'meta:' + id)))); }
    catch { /* belongs to the other vault */ }
  }
  meta = { folders: [], word: '' };
  const box = await dbGet('config', 'meta:' + vault);
  if (box) meta = JSON.parse(dec.decode(await open_(master, box, 'vaultmeta')));
  const earlier = vault === 'main' && JSON.parse(pref('folders', 'null'));
  if (earlier) {
    meta.folders.push(...earlier.filter(n => !meta.folders.some(f => f.name === n)).map(name => ({ id: crypto.randomUUID(), name: String(name), lock: null })));
    await saveVault(); localStorage.removeItem('sk-folders');
  }
  await sweep();
  await expire();
  $('lock').hidden = true; $('app').hidden = false; tab = null; render();
  navigator.storage?.persist?.();
  setTimeout(incoming, 100);
}
// remove chunks left behind by an import that was interrupted (keys of both vaults are kept)
async function sweep() {
  const ids = new Set(await dbKeys('items'));
  for (const k of await dbKeys('chunks')) if (!ids.has(k.split(':')[0])) await dbDel('chunks', k);
}

/* ---------- items and folders ---------- */
const saveMeta = async m => dbPut('items', m.id, await seal(master, enc.encode(JSON.stringify(m)), 'meta:' + m.id));
const saveVault = async () => dbPut('config', 'meta:' + vault, await seal(master, enc.encode(JSON.stringify(meta)), 'vaultmeta'));
const folderOf = m => meta.folders.find(f => f.id === m.folder);
const isPrivate = m => m.folder === 'secret' || !!folderOf(m)?.lock;
const live = () => items.filter(m => !m.deleted);
const public_ = () => live().filter(m => !isPrivate(m));
async function destroy(m) {
  await dbDel('items', m.id);
  for (let i = 0; i < (m.chunks || 0); i++) await dbDel('chunks', `${m.id}:${i}`);
  items.splice(items.indexOf(m), 1);
}
async function expire() {
  const now = Date.now();
  for (const m of [...items]) {
    if (m.deleted && now - m.deleted > 30 * DAY) await destroy(m);
    else if (!m.deleted && m.expires && m.expires <= now) { m.deleted = now; delete m.expires; await saveMeta(m); }
  }
}
async function remove(list) {
  for (const m of list) { m.deleted = Date.now(); await saveMeta(m); }
  selected.clear(); closeViewer(); render();
  toast('Moved to Recycle Bin for 30 days');
}
async function forever(list) {
  if (!await dialog('Delete forever?', { text: `${list.length} ${list.length === 1 ? 'item' : 'items'} cannot be recovered.`, ok: 'Delete', danger: true })) return;
  for (const m of list) await destroy(m);
  selected.clear(); closeViewer(); render();
}
async function undelete(list) {
  for (const m of list) { delete m.deleted; await saveMeta(m); }
  selected.clear(); closeViewer(); render(); toast('Restored');
}
function moveSheet(list) {
  const to = id => async () => { for (const m of list) { m.folder = id; await saveMeta(m); } selected.clear(); selecting = false; closeSheet(); closeViewer(); render(); toast('Moved'); };
  sheet('Move to folder', row('list', 'No folder', to('')),
    ...meta.folders.map(f => row(f.lock ? 'key' : 'folder', f.name, to(f.id))),
    meta.word && row('eye', 'Secret folder', to('secret')),
    row('plus', 'New folder', async () => { const f = await newFolder(); if (f) await to(f.id)(); }));
}
async function newFolder() {
  const name = (await dialog('New folder', { input: 'text', ok: 'Create' }))?.trim();
  if (!name) return null;
  const f = { id: crypto.randomUUID(), name, lock: null };
  meta.folders.push(f); await saveVault(); render();
  return f;
}
const folderKey = async (p, salt) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, await kek(p, salt, ITER), enc.encode('folder')))));
async function unlockFolder(f) {
  if (!f.lock || opened.has(f.id)) return true;
  const p = await dialog(f.name, { text: 'This folder is locked.', input: 'password', ok: 'Open' });
  if (!p) return false;
  if (await folderKey(p, unb64(f.lock.salt)) !== f.lock.hash) { toast('Wrong folder PIN'); return false; }
  opened.add(f.id); return true;
}
function folderMenu(f) {
  sheet(f.name,
    row('text', 'Rename', async () => { const n = (await dialog('Rename folder', { input: 'text', value: f.name, ok: 'Save' }))?.trim(); if (n) { f.name = n; await saveVault(); closeSheet(); render(); } }),
    row('key', f.lock ? 'Remove folder lock' : 'Lock this folder', async () => {
      if (f.lock) f.lock = null;
      else {
        const p = await dialog('Folder PIN', { input: 'password', ok: 'Lock' });
        if (!p || p.length < 4) return p === null ? null : toast('Use at least 4 digits');
        const salt = rand(16); f.lock = { salt: b64(salt), hash: await folderKey(p, salt) }; opened.add(f.id);
      }
      await saveVault(); closeSheet(); render();
    }),
    row('trash', 'Delete folder', async () => {
      if (!await dialog('Delete folder?', { text: 'The files inside are kept and leave the folder.', ok: 'Delete', danger: true })) return;
      for (const m of items.filter(m => m.folder === f.id)) { m.folder = ''; await saveMeta(m); }
      meta.folders.splice(meta.folders.indexOf(f), 1); await saveVault(); closeSheet(); openTab(null);
    }, 'danger'));
}

/* ---------- adding files ---------- */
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
        const c = el('canvas', { width: 640, height: 360 });
        const w = m.videoWidth || m.naturalWidth, h = m.videoHeight || m.naturalHeight, s = Math.max(640 / w, 360 / h);
        c.getContext('2d').drawImage(m, (640 - w * s) / 2, (360 - h * s) / 2, w * s, h * s);
        end(c.toDataURL('image/jpeg', .75));
      } catch { end(''); }
    };
    m.onerror = () => end('');
    if (type === 'photo') m.onload = draw;
    else { m.muted = true; m.preload = 'auto'; m.onloadeddata = () => { m.onseeked = draw; m.currentTime = Math.min(1, m.duration / 2 || 0); }; }
    m.src = url;
  });
}
const hashOf = async blob => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())));
async function importFiles(files) {
  const added = [], folder = tab?.startsWith('f:') ? tab.slice(2) : '';
  for (const f of files) {
    const id = crypto.randomUUID(), type = kind(f);
    const chunks = await writeBlob(id, f, `Encrypting ${added.length + 1} of ${files.length}`);
    // read every part back before the original may be deleted
    let bytes = 0;
    for (let i = 0; i < chunks; i++) bytes += (await open_(master, await dbGet('chunks', `${id}:${i}`), `${id}:${i}`)).byteLength;
    if (bytes !== f.size) throw new Error('Verification failed for ' + f.name);
    const m = { id, type, name: f.name, mime: f.type, size: f.size, chunks, date: Date.now(), fav: false, folder, tw: 640, thumb: await thumb(f, type) };
    await saveMeta(m); items.push(m); added.push({ name: f.name, size: f.size }); render();
  }
  return added;
}
const countText = n => `${n} ${n === 1 ? 'file' : 'files'}`;
const addFiles = files => guard(async () => {
  const added = await importFiles(files);
  done();
  if (!native) return void toast(`${countText(added.length)} added. The originals are still on your phone.`);
  if (await dialog('Remove originals?', { text: `${countText(added.length)} saved in the vault. Removing the originals deletes them permanently from the gallery and file manager. The vault will hold the only copy on this phone.`, ok: 'Remove', cancel: 'Keep' })) {
    picking = Date.now(); native.remove(JSON.stringify(added));
  }
});
window.onRemoved = (ok, bad) => {
  picking = 0;
  dialog(bad ? 'Some originals remain' : 'Originals removed', { text: bad ? `Removed: ${ok}. Not removed: ${bad}. Delete those yourself in your file manager.` : `Removed: ${ok}. Copies in cloud backups or other apps are not affected.`, cancel: 'Close' });
};
// files waiting from the camera or from another app's Share menu
async function incoming() {
  if (!native || !master || busy) return;
  const list = JSON.parse(native.incoming());
  if (!list.length) return;
  const shared = list.filter(x => x.from === 'share');
  if (shared.length && !await dialog('Add shared files?', { text: `${countText(shared.length)} shared to Sinduk. The originals stay where they are.`, ok: 'Add' })) {
    native.drop('share');
    if (shared.length === list.length) return;
  }
  await guard(async () => {
    const files = [];
    for (const x of JSON.parse(native.incoming())) {
      const res = await fetch(x.url);
      if (!res.ok) throw new Error('Could not read ' + x.name);
      files.push(new File([await res.blob()], x.name, { type: x.mime }));
    }
    const added = await importFiles(files);
    native.drop('');
    toast(`${countText(added.length)} added`);
  });
}
window.onIncoming = () => { picking = 0; incoming(); };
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
    const x = m || { id: crypto.randomUUID(), type, date: Date.now(), fav: false, folder: tab?.startsWith('f:') ? tab.slice(2) : '' };
    Object.assign(x, { name: name.value.trim() || text.slice(0, 40), text, size: enc.encode(text).length });
    await saveMeta(x); if (!m) items.push(x);
    closeSheet(); closeViewer(); render();
  }, 'primary'));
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
  if (list.length !== 1) return toast('Share one file at a time');
  const m = list[0];
  if (native) {
    picking = Date.now();
    return m.chunks ? sendNative(await asFile(m), m.name, true) : native.shareText(m.text);
  }
  const data = m.chunks ? { files: [await asFile(m)] } : { title: m.name, text: m.text };
  if (!navigator.share || (data.files && !navigator.canShare?.(data))) return toast('Sharing is not supported here. Download the file instead.');
  sheet('Ready to share', btn('Share now', () => navigator.share(data).then(closeSheet).catch(() => {}), 'primary'));
});

/* ---------- viewer / player ---------- */
let current = null, currentURL = '', player = null;
function savePos() {
  if (!player || !current || !master) return;
  const at = player.currentTime;
  current.pos = at > 3 && at < player.duration - 3 ? at : 0;
  saveMeta(current);
}
function closeViewer() {
  savePos(); player = null;
  for (const o of document.querySelectorAll('.mx-overlay')) { o.querySelector('video')?.pause(); o.remove(); }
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
  if (!m.chunks) tools.push(btn('Copy', () => copyText(m.text)), btn('Edit', () => textForm(m.type, m)));
  else {
    const textual = /^text\/|json$/.test(m.mime) && m.mime !== 'text/html' && m.size < 1e6;
    const pdf = m.mime === 'application/pdf';
    if (['photo', 'video', 'audio'].includes(m.type) || pdf || textual) {
      const blob = await readBlob(m);
      // older items have small previews; replace them the first time they are opened
      if (m.tw !== 640 && (m.type === 'photo' || m.type === 'video')) { const t = await thumb(blob, m.type); if (t) { m.thumb = t; m.tw = 640; await saveMeta(m); render(); } }
      if (textual) body.append(el('pre', { textContent: await blob.text() }));
      else {
        currentURL = URL.createObjectURL(blob);
        if (m.type === 'photo') {
          const img = el('img', { src: currentURL, alt: m.name });
          let deg = 0, z = 1;
          const apply = () => img.style.transform = `rotate(${deg}deg) scale(${z})`;
          body.append(img);
          tools.push(btn('Full screen', () => window.SindukPro && SindukPro.openPhotoViewer(currentURL, m.name, { onDownload: () => download([m]), onShare: () => share([m]) }), 'primary'), btn('Rotate', () => { deg += 90; apply(); }), btn('Zoom', () => { z = z >= 3 ? 1 : z + .5; apply(); }));
        } else if (m.type === 'video' && window.SindukPro) {
          $('viewer').hidden = true;
          player = SindukPro.openVideoPlayer(currentURL, m.name, { start: m.pos, onPause: savePos, onClose: closeViewer, onDownload: () => download([m]), onShare: () => share([m]) });
          return;
        } else if (pdf) body.append(el('iframe', { src: currentURL }), el('small', { textContent: 'If the PDF does not show, download it.' }));
        else {
          const p = el(m.type, { src: currentURL, controls: true, autoplay: true, playsInline: true });
          player = p;
          p.onloadedmetadata = () => { if (m.pos) { p.currentTime = m.pos; toast('Resumed where you stopped'); } };
          p.onpause = savePos;
          p.onerror = () => toast('This format cannot be played. Download it instead.');
          body.append(p);
          tools.push(btn('-10s', () => p.currentTime -= 10), btn('+10s', () => p.currentTime += 10));
          const sp = btn('1x', () => { const s = [1, 1.25, 1.5, 2, .5]; p.playbackRate = s[(s.indexOf(p.playbackRate) + 1) % s.length]; sp.textContent = p.playbackRate + 'x'; });
          const loop = btn('Loop off', () => { p.loop = !p.loop; loop.textContent = p.loop ? 'Loop on' : 'Loop off'; });
          tools.push(sp, loop);
        }
      }
    } else body.append(icon(m.type), el('p', { textContent: `${fmt(m.size)}. No preview. Download to open.` }));
  }
  if (m.deleted) tools.push(btn('Restore', () => undelete([m]), 'primary'), btn('Delete forever', () => forever([m]), 'danger'));
  else tools.push(
    btn('Download', () => download([m]), 'primary'),
    btn('Share', () => share([m])),
    btn('Move', () => moveSheet([m])),
    btn('Timer', () => timerSheet(m)),
    btn('Rename', async () => { const n = await dialog('Rename', { input: 'text', value: m.name, ok: 'Save' }); if (n?.trim()) { m.name = n.trim(); await saveMeta(m); $('vName').textContent = m.name; render(); } }),
    btn('Delete', () => remove([m]), 'danger'));
  $('vTools').replaceChildren(...tools);
});
function timerSheet(m) {
  const set = days => async () => { if (days) m.expires = Date.now() + days * DAY; else delete m.expires; await saveMeta(m); closeSheet(); toast(days ? `Moves to Recycle Bin after ${days} ${days === 1 ? 'day' : 'days'}` : 'Timer off'); };
  sheet('Self-destruct timer', el('small', { textContent: m.expires ? 'Set for ' + new Date(m.expires).toLocaleString('en-IN') : 'No timer set' }),
    row('clock', '1 day', set(1)), row('clock', '7 days', set(7)), row('clock', '30 days', set(30)), row('refresh', 'Turn off', set(0)));
}
function step(d) {
  const l = visible(), i = l.indexOf(current);
  if (i >= 0 && l.length > 1) view(l[(i + d + l.length) % l.length]);
}

/* ---------- home and list ---------- */
function visible() {
  const q = $('search').value.trim().toLowerCase(), s = $('sort').value;
  let base;
  if (tab === 'bin') base = items.filter(m => m.deleted && !isPrivate(m));
  else if (tab?.startsWith('f:')) base = live().filter(m => m.folder === tab.slice(2));
  else base = public_().filter(m => tab === null || (tab === 'fav' ? m.fav : m.type === tab));
  return base.filter(m => (m.name + ' ' + (m.text || '')).toLowerCase().includes(q))
    .sort((a, b) => s === 'name' ? a.name.localeCompare(b.name) : s === 'size' ? b.size - a.size : b.date - a.date);
}
function openTab(k) {
  tab = k; selecting = false; selected.clear(); $('search').value = ''; render(); scrollTo(0, 0);
}
const tile = (name, label, n, fn) => el('button', { className: 'tile', onclick: fn }, icon(name), el('b', { textContent: label }), el('small', { textContent: n }));
const items_ = n => `${n} ${n === 1 ? 'item' : 'items'}`;
function card(m) {
  const bin = tab === 'bin';
  const tap = () => { if (!selecting) return view(m); selected.has(m) ? selected.delete(m) : selected.add(m); render(); };
  const pic = el('div', { className: 'pic', onclick: tap }, m.thumb ? el('img', { src: m.thumb, alt: '' }) : icon(m.type),
    m.type === 'video' && el('span', { className: 'play', textContent: '▶' }));
  const info = el('div', { className: 'info', onclick: tap }, el('b', { textContent: m.name }), el('small', { textContent: `${fmt(m.size)} · ${new Date(m.date).toLocaleDateString('en-IN')}` }));
  const actions = bin ? [row('refresh', 'Restore', () => { closeSheet(); undelete([m]); }), row('trash', 'Delete forever', () => { closeSheet(); forever([m]); }, 'danger')]
    : [row('restore', 'Download', () => { closeSheet(); download([m]); }), row('link', 'Share', () => { closeSheet(); share([m]); }),
      row('folder', 'Move to folder', () => moveSheet([m])), row('clock', 'Self-destruct timer', () => timerSheet(m)), row('trash', 'Delete', () => { closeSheet(); remove([m]); }, 'danger')];
  return el('li', { className: selected.has(m) ? 'sel' : '' }, pic, el('div', { className: 'meta' }, info,
    !bin && el('button', { className: 'plain' + (m.fav ? ' fav' : ''), ariaLabel: 'Favorite', onclick: async () => { m.fav = !m.fav; await saveMeta(m); render(); } }, icon('fav')),
    el('button', { className: 'plain', ariaLabel: 'More', onclick: () => sheet(m.name, ...actions) }, icon('more'))));
}
function render() {
  if (!master) return;
  const q = $('search').value.trim();
  const home = tab === null && !q;
  $('home').hidden = !home; $('list').hidden = home; $('listBar').hidden = home; $('listHead').hidden = tab === null;
  const folder = tab?.startsWith('f:') ? meta.folders.find(f => f.id === tab.slice(2)) : null;
  $('listTitle').textContent = tab === 'bin' ? 'Recycle Bin' : tab === 'f:secret' ? 'Secret folder' : folder?.name || TYPES.find(t => t[0] === tab)?.[1] || '';
  $('folderBtn').hidden = !folder; $('folderBtn').onclick = () => folderMenu(folder);
  const pub = public_();
  if (home) {
    selecting = false;
    $('tiles').replaceChildren(...TYPES.map(([k, label]) => tile(k, label, items_(pub.filter(m => k === 'fav' ? m.fav : m.type === k).length), () => openTab(k))));
    $('folders').replaceChildren(...meta.folders.map(f => tile(f.lock ? 'key' : 'folder', f.name, f.lock ? 'Locked' : items_(live().filter(m => m.folder === f.id).length), async () => { if (await unlockFolder(f)) openTab('f:' + f.id); })),
      tile('plus', 'New folder', '', newFolder));
    const binN = items.filter(m => m.deleted && !isPrivate(m)).length;
    $('binRow').replaceChildren(row('trash', `Recycle Bin (${binN})`, () => openTab('bin')));
    $('remind').hidden = !(vault === 'main' && live().length && Date.now() - +pref('backup', 0) > 7 * DAY);
  }
  const list = home ? [] : visible();
  $('list').replaceChildren(...list.map(card));
  if (!home && !list.length) $('list').append(el('li', { className: 'empty', textContent: q ? 'No matching title.' : 'Nothing here yet.' }));
  $('stats').textContent = `${items_(live().length - live().filter(isPrivate).length)} · ${fmt(pub.reduce((a, m) => a + m.size, 0))}`;
  $('fab').hidden = tab === 'bin';
  $('selBar').hidden = !selecting; $('selCount').textContent = `${selected.size} selected `;
  for (const b of $('selBar').querySelectorAll('button')) b.hidden = (tab === 'bin') !== ['undelete', 'forever'].includes(b.dataset.sel);
  $('selectBtn').textContent = selecting ? 'Cancel' : 'Select';
}
function search() {
  if (meta.word && tab === null && $('search').value === meta.word) return openTab('f:secret');
  render();
}

/* ---------- backup / restore ---------- */
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const backup = () => guard(async () => {
  const c = await dbGet('config', vault);
  const head = enc.encode(JSON.stringify({ salt: b64(c.salt), iter: c.iter, wrapped: b64(c.wrapped), count: items.length,
    vault: b64(await seal(master, enc.encode(JSON.stringify(meta)), 'vaultmeta')) }));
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
  setPref('backup', Date.now()); render();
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
  if (h.vault) {
    const v = JSON.parse(dec.decode(await open_(old, unb64(h.vault), 'vaultmeta')));
    meta.folders.push(...v.folders.filter(f => !meta.folders.some(x => x.id === f.id)));
    meta.word ||= v.word;
    await saveVault();
  }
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
  const shoot = video => () => { closeSheet(); picking = Date.now(); native.capture(video); };
  sheet('Add to vault',
    native && row('camera', 'Take a photo', shoot(false)), native && row('video', 'Record a video', shoot(true)),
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
const duplicates = () => guard(async () => {
  closeSheet();
  const sizes = new Map(), groups = new Map(), extra = [];
  for (const m of public_().filter(m => m.chunks)) sizes.set(m.size, [...(sizes.get(m.size) || []), m]);
  for (const same of sizes.values()) {
    if (same.length < 2) continue;
    for (const m of same.sort((a, b) => a.date - b.date)) {
      if (!m.hash) { m.hash = await hashOf(await readBlob(m, 'Comparing files')); await saveMeta(m); }
      groups.has(m.hash) ? extra.push(m) : groups.set(m.hash, m);
    }
  }
  done();
  if (!extra.length) return toast('No duplicate files found');
  if (await dialog('Duplicates found', { text: `${countText(extra.length)} are extra copies: ${extra.map(m => m.name).join(', ')}. Move them to the Recycle Bin?`, ok: 'Move' })) await remove(extra);
});
const lockAfter = () => +pref('lock', 30);
function select(name, label, options, value, fn) {
  const s = el('select', { ariaLabel: label }, ...options.map(([v, t]) => new Option(t, v)));
  s.value = value; s.onchange = () => fn(s.value);
  return el('label', { className: 'item' }, icon(name), el('span', { textContent: label }), s);
}
const group = (title, ...rows) => [el('h4', { textContent: title }), el('div', { className: 'group' }, ...rows.filter(Boolean))];
function settings() {
  const main = vault === 'main';
  const flag = (name, label, key) => toggle(name, label, pref(key, '0') === '1', () => { setPref(key, pref(key, '0') === '1' ? '0' : '1'); settings(); });
  sheet('Settings',
    ...group('SECURITY',
      select('clock', 'Auto-lock', [[0, 'Immediately'], [30, '30 seconds'], [120, '2 minutes'], [600, '10 minutes']], lockAfter(), v => setPref('lock', v)),
      row('key', 'Change PIN', changePin),
      main && native && toggle('finger', 'Fingerprint unlock', native.bioEnabled(), fingerprint),
      main && row('shield', 'Decoy PIN', decoy),
      flag('flip', 'Flip phone to lock', 'flip'),
      flag('flip', 'Shake to lock', 'shake-lock'),
      native && toggle('eye', 'Block screenshots', native.secure(), () => { native.setSecure(!native.secure()); setTimeout(settings, 100); }),
      native && toggle('calc', 'Calculator disguise', disguised(), disguise),
      main && row('eye', meta.word ? 'Change secret word' : 'Set secret word', secretWord),
      main && row('list', 'Wrong PIN log', pinLog)),
    ...group('DATA',
      row('backup', 'Create encrypted backup', () => { closeSheet(); backup(); }),
      row('restore', 'Restore from backup', () => { closeSheet(); picking = Date.now(); $('restorePick').click(); }),
      row('copy', 'Find duplicates', duplicates),
      row('dice', 'Password generator', passwordTool),
      native && row('refresh', 'Check for updates', checkUpdate)),
    ...group('LOOK',
      select('color', 'Color theme', Object.entries(THEMES).map(([k, v]) => [k, v[0]]), pref('theme3', 'blue'), v => { setPref('theme3', v); applyLook(); }),
      select('text', 'Text style', Object.entries(FONTS).map(([k, v]) => [k, v[0]]), pref('font', 'serif'), v => { setPref('font', v); applyLook(); })),
    el('small', { textContent: 'Version ' + VERSION }));
}
function fingerprint() {
  closeSheet();
  if (native.bioEnabled()) { native.bioDisable(); return toast('Fingerprint unlock off'); }
  dialog('Enter your PIN', { input: 'password', ok: 'Next' }).then(async p => {
    if (!p) return;
    if ((await tryPin(p))?.name !== 'main') return toast('Wrong PIN');
    native.bioEnable(p);
  });
}
window.onBioSet = ok => toast(ok ? 'Fingerprint unlock on' : 'Fingerprint could not be set up');
async function disguise() {
  const on = !disguised();
  if (on && !await dialog('Calculator disguise', { text: 'The app icon and name change to Calculator. To open the vault, type your PIN and press =. The home screen shortcut may need to be added again.', ok: 'Turn on' })) return;
  native.setDisguise(on); closeSheet(); toast(on ? 'Disguise on' : 'Disguise off');
}
async function decoy() {
  closeSheet();
  const p = await dialog('Decoy PIN', { text: 'This PIN opens a separate, empty-looking vault. Add a few harmless files there. Enter a new decoy PIN, at least 4 digits.', input: 'password', ok: 'Save' });
  if (p === null) return;
  if (!/^\d{4,12}$/.test(p)) return toast('Use 4 to 12 digits');
  if ((await tryPin(p))?.name === 'main') return toast('It must differ from your real PIN');
  guard(async () => {
    if (await dbGet('config', 'decoy') && !await dialog('Replace decoy vault?', { text: 'Files now in the decoy vault will no longer open.', ok: 'Replace', danger: true })) return;
    const raw = rand(32);
    await dbPut('config', 'decoy', await makeConfig(p, raw)); raw.fill(0);
    await dbDel('config', 'meta:decoy');
    toast('Decoy PIN saved');
  });
}
async function secretWord() {
  closeSheet();
  const w = await dialog('Secret word', { text: 'Typing this exact word in search opens the Secret folder.', input: 'text', value: meta.word, ok: 'Save' });
  if (w === null) return;
  if (w.trim().length < 3) return toast('Use at least 3 characters');
  meta.word = w.trim(); await saveVault(); toast('Secret word saved');
}
function pinLog() {
  const log = JSON.parse(pref('log', '[]'));
  sheet('Wrong PIN log', ...(log.length ? log.map(t => el('p', { textContent: new Date(t).toLocaleString('en-IN') })) : [el('p', { textContent: 'No wrong attempts.' })]),
    log.length && btn('Clear log', () => { setPref('log', '[]'); pinLog(); }));
}
async function changePin() {
  closeSheet();
  const old = await dialog('Current PIN', { input: 'password', ok: 'Next' });
  if (!old) return;
  guard(async () => {
    let raw;
    try { raw = await unwrap(old, await dbGet('config', vault)); } catch { return toast('Wrong PIN'); }
    pinScreen('new', 'Enter a new PIN', async p => {
      const other = await dbGet('config', vault === 'main' ? 'decoy' : 'main');
      if (other && await unwrap(p, other).then(() => true, () => false)) { first = ''; $('pinTitle').textContent = 'Enter a new PIN'; return void ($('pinMsg').textContent = 'Choose a different PIN'); }
      await dbPut('config', vault, await makeConfig(p, raw)); raw.fill(0);
      if (vault === 'main') native?.bioDisable();
      $('lock').hidden = true; $('app').hidden = false; toast('PIN changed');
    });
  });
}

/* ---------- updates, sensors, back button ---------- */
async function checkUpdate() {
  try {
    const r = await (await fetch('https://api.github.com/repos/streetzone/sinduk/releases/latest', { cache: 'no-store' })).json();
    const apk = r.assets[0].browser_download_url;
    if (r.tag_name === 'v' + VERSION) return toast('You have the latest version');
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
  } catch { toast('Could not check for updates'); }
}
let lastShake = 0;
addEventListener('devicemotion', e => {
  const a = e.accelerationIncludingGravity;
  if (!a) return;
  const force = Math.abs(a.x) + Math.abs(a.y) + Math.abs(a.z);
  if (lastShake && Math.abs(force - lastShake) > 28 && pref('shake-lock', '0') === '1' && !busy) lock();
  lastShake = force;
});
window.onFlip = () => { if (pref('flip', '0') === '1' && !busy) lock(); };
window.goBack = () => {
  if (window.__closeProOverlay && window.__closeProOverlay()) return true;
  if (answer) answer(null);
  else if (!$('sheet').hidden) closeSheet();
  else if (!$('viewer').hidden) closeViewer();
  else if (tab !== null || $('search').value) openTab(null);
  else return false;
  return true;
};

/* ---------- events ---------- */
$('pad').append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map(k => btn(k, () => press(k), k === 'OK' ? 'primary' : '')));
$('calcPad').append(...['C', '⌫', '.', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '='].map(k => btn(k, () => calcPress(k), '÷×−+='.includes(k) ? 'op' : '')));
addEventListener('keydown', e => { if (!$('pinBox').hidden && !$('lock').hidden && $('dialog').hidden) { if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); if (e.key === 'Enter') { e.preventDefault(); press('OK'); } } });
$('bioBtn').onclick = () => native.bioUnlock();
$('lockBtn').onclick = lock;
$('settingsBtn').onclick = settings;
$('fab').onclick = addMenu;
$('search').oninput = search; $('sort').onchange = render;
$('backBtn').onclick = () => openTab(null); $('backBtn').append(icon('back')); $('folderBtn').append(icon('more'));
$('remind').onclick = backup;
$('selectBtn').onclick = () => { selecting = !selecting; selected.clear(); render(); };
$('selBar').onclick = e => {
  const a = e.target.dataset.sel, list = [...selected];
  if (!a || !list.length) return;
  ({ download, move: moveSheet, delete: remove, undelete, forever })[a](list);
};
$('pick').onchange = e => { const f = [...e.target.files]; e.target.value = ''; picking = 0; if (master && f.length) addFiles(f); else if (f.length) toast('The vault was locked. Please add the files again.'); };
$('restorePick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; picking = 0; if (master && f) restore(f); };
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
$('vClose').onclick = closeViewer;
$('vPrev').onclick = () => step(-1); $('vNext').onclick = () => step(1);
let hiddenAt = 0, hideTimer;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideTimer);
  // the file picker, camera and share sheet also hide the page, so allow them 5 minutes
  const wait = Date.now() - picking < 300000 ? 300 : lockAfter();
  if (document.hidden) {
    hiddenAt = Date.now();
    savePos();
    $('cover').hidden = !master;
    if (!busy) wait ? hideTimer = setTimeout(lock, wait * 1000) : lock();
  } else {
    if (hiddenAt && !busy && Date.now() - hiddenAt >= wait * 1000) lock();
    $('cover').hidden = true;
  }
});

(async () => {
  // the earlier decoy PIN was stored unencrypted and never opened anything
  localStorage.removeItem('sk-decoy-pin'); localStorage.removeItem('sk-trash');
  applyLook();
  db = await openDB();
  if (await dbGet('config', 'main')) { pinScreen('unlock', 'Welcome back'); if (native?.bioEnabled() && !disguised()) native.bioUnlock(); }
  else setup();
  if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
})().catch(e => { $('pinMsg').textContent = 'The vault could not start.'; console.error(e); });
