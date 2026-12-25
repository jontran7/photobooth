import { LAYOUTS, FRAMES, FONTS, PRESETS, layoutById } from './layouts.js';
import { renderPrint, hitSlot, slotGeometry } from './render.js';
import { printBlob, printDialog, canShareFiles } from './print.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_PHOTO_EDGE = 2400; // keep memory in check on phones; still 2x the print resolution

// ---------- State ----------
const S = {
  mode: 'booth',            // how the session started: 'booth' or 'upload'
  layoutId: 'twoup',
  photos: [],               // one per slot: { src, w, h, zoom, ox, oy, rot }
  filter: 'original',
  adj: { brightness: 0, contrast: 1, saturation: 1, warmth: 0 },
  frame: 'white',
  font: 'serif',
  caption: '',
  showDate: true,
  copies: 1,
  selected: -1,
  lastPrint: null,          // { blob, url }
};
const layout = () => layoutById(S.layoutId);

// ---------- Screens & toast ----------
function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${id}`));
  document.body.dataset.screen = id;
  if (id === 'editor') requestAnimationFrame(sizePreview);
}
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- Printer status ----------
// There is no print server: each device prints over AirPrint, so just say how.
function checkPrinter() {
  const pill = $('#printer-pill');
  pill.textContent = navigator.onLine === false ? 'Offline \u00b7 prints over AirPrint' : 'Prints over AirPrint to the SELPHY';
  pill.dataset.state = 'ready';
}

// ---------- Photos ----------
function newPhoto(src, w, h) {
  return { src, w, h, zoom: 1, ox: 0, oy: 0, rot: 0 };
}

function toCanvas(source, sw, sh, mirror = false) {
  const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d');
  if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

async function fileToPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // browsers apply the EXIF orientation for us
    const c = toCanvas(img, img.naturalWidth, img.naturalHeight);
    return newPhoto(c, c.width, c.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// File picker: fills the given slots in order.
let pickTargets = [];
function pickFiles(slots, { camera = false } = {}) {
  pickTargets = slots;
  const input = $('#file-input');
  input.multiple = !camera && slots.length > 1;
  if (camera) input.setAttribute('capture', 'user'); else input.removeAttribute('capture');
  input.value = '';
  input.click();
}
$('#file-input').addEventListener('change', async (e) => {
  const files = [...e.target.files].slice(0, pickTargets.length);
  if (!files.length) return;
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    try {
      S.photos[pickTargets[i]] = await fileToPhoto(files[i]);
    } catch {
      failed++;
    }
  }
  if (failed) toast(`Couldn't open ${failed === 1 ? 'that photo' : failed + ' photos'}. Try a JPEG or PNG.`);
  if (document.body.dataset.screen !== 'editor') show('editor');
  draw();
});

// ---------- Layout picker ----------
function thumbCanvas(l, size) {
  const c = document.createElement('canvas');
  const k = size / Math.max(l.w, l.h);
  c.width = Math.round(l.w * k);
  c.height = Math.round(l.h * k);
  renderPrint(c.getContext('2d'), l, { ...S, photos: [], caption: '', showDate: false }, { k, preview: true, selected: -1 });
  return c;
}

function buildLayoutPicker() {
  const grid = $('#layout-grid');
  grid.innerHTML = '';
  for (const l of LAYOUTS) {
    const b = document.createElement('button');
    b.className = 'layout-card';
    b.append(thumbCanvas(l, 220));
    const label = document.createElement('span');
    label.innerHTML = `<strong>${l.name}</strong><small>${l.hint}</small>`;
    b.append(label);
    b.addEventListener('click', () => startSession(l.id));
    grid.append(b);
  }
}

function startSession(layoutId) {
  S.layoutId = layoutId;
  S.photos = [];
  S.selected = -1;
  const slots = layout().slots.map((_, i) => i);
  if (S.mode === 'booth') {
    openBooth(slots);
  } else {
    show('editor');
    draw();
    pickFiles(slots);
  }
}

// ---------- Photo booth ----------
const booth = { stream: null, facing: 'user', timer: 3, targets: [], running: false, cancelled: false };
const video = $('#video');

function boothMessage(title, text) {
  $('#booth-msg-title').textContent = title;
  $('#booth-msg-text').textContent = text;
  $('#booth-msg').classList.remove('hidden');
}

async function startCamera() {
  stopCamera();
  booth.stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: booth.facing, width: { ideal: 1920 }, height: { ideal: 1440 } },
  });
  video.srcObject = booth.stream;
  video.classList.toggle('mirror', booth.facing === 'user');
  await video.play().catch(() => {});
  if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  updateGuide();
}

function stopCamera() {
  if (booth.stream) booth.stream.getTracks().forEach((t) => t.stop());
  booth.stream = null;
  video.srcObject = null;
}

async function openBooth(targets) {
  booth.targets = targets;
  booth.cancelled = false;
  $('#booth-thumbs').innerHTML = '';
  $('#booth-msg').classList.add('hidden');
  $('#countdown').textContent = '';
  setCounter(0);
  show('booth');
  $('#toast').classList.remove('show');
  updateGuide();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    boothMessage(
      'Live camera needs a secure link',
      'The live camera only works when this page is opened from its https:// address. You can still take photos with your camera app.'
    );
    return;
  }
  try {
    await startCamera();
  } catch (err) {
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    boothMessage(
      denied ? 'Camera permission is off' : 'Camera unavailable',
      denied
        ? 'Allow camera access for this page in your browser settings, then try again. Or use your camera app instead.'
        : 'This device or browser could not start the camera. You can use your camera app instead.'
    );
  }
}

function closeBooth() {
  booth.cancelled = true;
  booth.running = false;
  stopCamera();
  document.body.classList.remove('booth-running');
}

function setCounter(done) {
  const n = booth.targets.length;
  $('#shot-counter').textContent = n === 1 ? 'Retake' : `Photo ${Math.min(done + 1, n)} of ${n}`;
}

// Sizes the viewfinder to the slot's shape. The video fills it with object-fit: cover,
// which is the same centred crop the print uses, so the preview matches the photo.
function updateGuide() {
  if (!booth.targets.length) return;
  const slot = layout().slots[booth.targets[0]];
  const a = slot.w / slot.h;
  const vf = $('#viewfinder');
  const W = window.innerWidth, H = window.innerHeight;
  const top = 76, bottom = 130, side = 12;
  const aw = W - side * 2, ah = H - top - bottom;
  let w = aw, h = aw / a;
  if (h > ah) { h = ah; w = ah * a; }
  vf.style.width = `${w}px`;
  vf.style.height = `${h}px`;
  vf.style.left = `${(W - w) / 2}px`;
  vf.style.top = `${top + (ah - h) / 2}px`;
}
window.addEventListener('resize', updateGuide);
new ResizeObserver(() => sizePreview()).observe(document.getElementById('preview-wrap'));

function captureFrame() {
  // Keep the whole frame; the slot's centred cover-fit crop matches the on-screen guide,
  // and people can still re-frame it in the editor.
  const c = toCanvas(video, video.videoWidth, video.videoHeight, booth.facing === 'user');
  return newPhoto(c, c.width, c.height);
}

async function countdown(seconds) {
  const el = $('#countdown');
  for (let s = seconds; s > 0; s--) {
    if (booth.cancelled) return false;
    el.textContent = s;
    el.classList.remove('tick');
    void el.offsetWidth; // restart the animation
    el.classList.add('tick');
    await sleep(1000);
  }
  el.textContent = '';
  return !booth.cancelled;
}

async function runBooth() {
  if (booth.running || !booth.stream) return;
  booth.running = true;
  document.body.classList.add('booth-running');
  const thumbs = $('#booth-thumbs');
  for (let i = 0; i < booth.targets.length; i++) {
    setCounter(i);
    const ok = await countdown(booth.timer);
    if (!ok) return;
    const flash = $('#flash');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    const photo = captureFrame();
    S.photos[booth.targets[i]] = photo;
    const t = document.createElement('canvas');
    t.width = 96; t.height = Math.round(96 * photo.h / photo.w);
    t.getContext('2d').drawImage(photo.src, 0, 0, t.width, t.height);
    thumbs.append(t);
    await sleep(900);
  }
  closeBooth();
  S.selected = -1;
  show('editor');
  draw();
  toast(booth.targets.length > 1 ? 'Looking good! Tap any photo to adjust or retake it.' : 'Retaken');
}

$('#shutter').addEventListener('click', runBooth);
$('#booth-close').addEventListener('click', () => {
  const hadPhotos = S.photos.some(Boolean);
  closeBooth();
  if (hadPhotos) { show('editor'); draw(); } else show('layouts');
});
$('#timer-btn').addEventListener('click', () => {
  const opts = [3, 5, 10];
  booth.timer = opts[(opts.indexOf(booth.timer) + 1) % opts.length];
  $('#timer-btn').textContent = `${booth.timer}s`;
});
$('#flip-btn').addEventListener('click', async () => {
  if (booth.running) return;
  booth.facing = booth.facing === 'user' ? 'environment' : 'user';
  try { await startCamera(); } catch { toast('Could not switch camera'); }
});

// ---------- Editor preview ----------
const preview = $('#preview');
const pctx = preview.getContext('2d', { willReadFrequently: true });
let pk = 0.5; // print pixels -> preview canvas pixels

function sizePreview() {
  if (document.body.dataset.screen !== 'editor') return;
  const l = layout();
  const wrap = $('#preview-wrap');
  const maxW = wrap.clientWidth;
  const maxH = wrap.clientHeight || window.innerHeight * 0.5;
  const cssScale = Math.min(maxW / l.w, maxH / l.h);
  const cssW = l.w * cssScale, cssH = l.h * cssScale;
  preview.style.width = `${cssW}px`;
  preview.style.height = `${cssH}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  pk = Math.min(1, cssScale * dpr);
  preview.width = Math.round(l.w * pk);
  preview.height = Math.round(l.h * pk);
  draw();
}

let drawQueued = false;
function draw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    const l = layout();
    if (preview.width !== Math.round(l.w * pk) || preview.height !== Math.round(l.h * pk)) {
      sizePreview();
      return;
    }
    renderPrint(pctx, l, S, { k: pk, preview: true, selected: S.selected });
    updateEditorUI();
  });
}

function missingCount() {
  return layout().slots.filter((_, i) => !S.photos[i]).length;
}

function updateEditorUI() {
  const l = layout();
  $('#editor-title').textContent = l.name;
  const missing = missingCount();
  const btn = $('#print-btn');
  btn.disabled = missing > 0;
  btn.textContent = missing ? `Add ${missing} more photo${missing > 1 ? 's' : ''}` : 'Print';
  $('#copies').textContent = S.copies;
  $('#copies').nextElementSibling.textContent = S.copies === 1 ? 'copy' : 'copies';
  const sel = S.selected >= 0 ? S.photos[S.selected] : null;
  $('#slot-tools').classList.toggle('hidden', !sel);
  $('#edit-panels').classList.toggle('hidden', !!sel);
  $('#preview-hint').classList.toggle('hidden', !!sel);
  if (sel) $('#zoom').value = sel.zoom;
}

// Pointer handling: tap to select, drag to pan, pinch to zoom.
const pointers = new Map();
let gesture = null;

function toPrintCoords(e) {
  const r = preview.getBoundingClientRect();
  const l = layout();
  return { u: ((e.clientX - r.left) / r.width) * l.w, v: ((e.clientY - r.top) / r.height) * l.h };
}

preview.addEventListener('pointerdown', (e) => {
  preview.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const { u, v } = toPrintCoords(e);
  const hit = hitSlot(layout(), u, v);
  if (pointers.size === 1) {
    gesture = { type: 'tap', hit, x: e.clientX, y: e.clientY, moved: false };
    if (hit >= 0 && hit === S.selected && S.photos[hit]) {
      const p = S.photos[hit];
      gesture.type = 'pan';
      gesture.ox = p.ox; gesture.oy = p.oy;
    }
  } else if (pointers.size === 2 && S.selected >= 0 && S.photos[S.selected]) {
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: S.photos[S.selected].zoom };
  }
});

preview.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    S.photos[S.selected].zoom = clamp(gesture.z0 * (d / gesture.d0), 1, 4);
    draw();
  } else if (gesture.type === 'pan') {
    const p = S.photos[S.selected];
    const rect = layout().slots[S.selected];
    const r = preview.getBoundingClientRect();
    const cssToCanvas = preview.width / r.width;
    const g = slotGeometry(p, rect, pk);
    const dx = (e.clientX - gesture.x) * cssToCanvas;
    const dy = (e.clientY - gesture.y) * cssToCanvas;
    if (g.maxX > 0.5) p.ox = clamp(gesture.ox + dx / g.maxX, -1, 1);
    if (g.maxY > 0.5) p.oy = clamp(gesture.oy + dy / g.maxY, -1, 1);
    gesture.moved = true;
    draw();
  } else if (gesture.type === 'tap' && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 8) {
    gesture.moved = true;
  }
});

function endPointer(e) {
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.type === 'tap' && !gesture.moved && pointers.size === 0) {
    const hit = gesture.hit;
    if (hit < 0) S.selected = -1;
    else if (!S.photos[hit]) openSheet(hit);
    else S.selected = hit;
    draw();
  }
  if (pointers.size === 0) gesture = null;
}
preview.addEventListener('pointerup', endPointer);
preview.addEventListener('pointercancel', endPointer);
preview.addEventListener('wheel', (e) => {
  if (S.selected < 0 || !S.photos[S.selected]) return;
  e.preventDefault();
  const p = S.photos[S.selected];
  p.zoom = clamp(p.zoom * Math.exp(-e.deltaY * 0.002), 1, 4);
  draw();
}, { passive: false });

$('#zoom').addEventListener('input', (e) => {
  const p = S.photos[S.selected];
  if (p) { p.zoom = Number(e.target.value); draw(); }
});

// Add-photo sheet for an empty slot
let sheetSlot = -1;
function openSheet(slot) {
  sheetSlot = slot;
  $('#sheet').classList.remove('hidden');
}
function closeSheet() { $('#sheet').classList.add('hidden'); }

// ---------- Editor panels ----------
function buildPanels() {
  const sw = $('#frame-swatches');
  for (const f of FRAMES) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.setProperty('--c', f.bg);
    b.title = f.name;
    b.setAttribute('aria-label', `${f.name} frame`);
    b.dataset.frame = f.id;
    b.addEventListener('click', () => { S.frame = f.id; syncPanels(); draw(); });
    sw.append(b);
  }
  const fc = $('#font-chips');
  for (const f of FONTS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = f.name;
    b.style.fontFamily = f.css;
    b.dataset.font = f.id;
    b.addEventListener('click', () => { S.font = f.id; syncPanels(); draw(); });
    fc.append(b);
  }
  const pc = $('#preset-chips');
  for (const p of PRESETS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = p.name;
    b.dataset.preset = p.id;
    b.addEventListener('click', () => { S.filter = p.id; syncPanels(); draw(); });
    pc.append(b);
  }
  const lc = $('#layout-chips');
  for (const l of LAYOUTS) {
    const b = document.createElement('button');
    b.className = 'layout-mini';
    b.dataset.layout = l.id;
    b.append(thumbCanvas(l, 84));
    const s = document.createElement('span');
    s.textContent = l.name;
    b.append(s);
    b.addEventListener('click', () => {
      S.layoutId = l.id;
      S.selected = -1;
      syncPanels();
      sizePreview();
      const missing = missingCount();
      if (missing) toast(`This layout needs ${l.slots.length} photos. Tap an empty spot to add one.`);
    });
    lc.append(b);
  }
  $$('[data-adj]').forEach((input) => {
    input.addEventListener('input', () => { S.adj[input.dataset.adj] = Number(input.value); draw(); });
  });
  $('#caption').addEventListener('input', (e) => { S.caption = e.target.value; draw(); });
  $('#show-date').addEventListener('change', (e) => { S.showDate = e.target.checked; draw(); });
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${t.dataset.tab}`));
  }));
  syncPanels();
}

function syncPanels() {
  $$('[data-frame]').forEach((b) => b.classList.toggle('active', b.dataset.frame === S.frame));
  $$('[data-font]').forEach((b) => b.classList.toggle('active', b.dataset.font === S.font));
  $$('[data-preset]').forEach((b) => b.classList.toggle('active', b.dataset.preset === S.filter));
  $$('[data-layout]').forEach((b) => b.classList.toggle('active', b.dataset.layout === S.layoutId));
  $$('[data-adj]').forEach((i) => { i.value = S.adj[i.dataset.adj]; });
}

// ---------- Printing ----------
async function renderFullPrint() {
  const l = layout();
  const c = document.createElement('canvas');
  c.width = l.w;
  c.height = l.h;
  renderPrint(c.getContext('2d', { willReadFrequently: true }), l, S, { k: 1, preview: false, selected: -1 });
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
}

function setStatus(title, text, state) {
  $('#status-title').textContent = title;
  $('#status-text').textContent = text || '';
  $('#screen-status').dataset.state = state;
}

async function print() {
  if (missingCount()) return;
  S.selected = -1;
  const btn = $('#print-btn');
  btn.disabled = true;
  btn.textContent = 'Preparing\u2026';
  const blob = await renderFullPrint();
  if (S.lastPrint) URL.revokeObjectURL(S.lastPrint.url);
  S.lastPrint = { blob, url: URL.createObjectURL(blob) };
  $('#status-img').src = S.lastPrint.url;
  $('#download-link').href = S.lastPrint.url;
  show('status');
  setStatus('Ready to print', canShareFiles()
    ? 'Tap Print, then choose Print in the menu and pick the Canon SELPHY.'
    : 'Tap Print and pick the Canon SELPHY. Paper size: Postcard (4 \u00d7 6).', 'done');
  updateEditorUI();
}

async function sendToPrinter() {
  if (!S.lastPrint) return;
  const r = await printBlob(S.lastPrint.blob);
  if (r === 'failed') toast('Printing isn\u2019t available here. Use Save image, then print it from Photos.', 4000);
}

// ---------- Actions ----------
const actions = {
  home: () => show('home'),
  booth: () => { S.mode = 'booth'; buildLayoutPicker(); show('layouts'); },
  upload: () => { S.mode = 'upload'; buildLayoutPicker(); show('layouts'); },
  'start-over': () => { closeBooth(); S.photos = []; S.selected = -1; show('home'); checkPrinter(); },
  'booth-cancel': () => { closeBooth(); if (S.photos.some(Boolean)) { show('editor'); draw(); } else show('layouts'); },
  'camera-fallback': () => {
    const targets = booth.targets.filter((i) => !S.photos[i]);
    closeBooth();
    show('editor');
    draw();
    pickFiles(targets.length ? [targets[0]] : [booth.targets[0]], { camera: true });
  },
  rotate: () => { const p = S.photos[S.selected]; if (p) { p.rot = (p.rot + 90) % 360; p.ox = p.oy = 0; draw(); } },
  retake: () => { if (S.selected >= 0) { const i = S.selected; S.selected = -1; openBooth([i]); } },
  replace: () => { if (S.selected >= 0) pickFiles([S.selected]); },
  'reset-slot': () => { const p = S.photos[S.selected]; if (p) { Object.assign(p, { zoom: 1, ox: 0, oy: 0, rot: 0 }); draw(); } },
  deselect: () => { S.selected = -1; draw(); },
  'reset-adj': () => { S.adj = { brightness: 0, contrast: 1, saturation: 1, warmth: 0 }; syncPanels(); draw(); },
  'copies-down': () => { S.copies = clamp(S.copies - 1, 1, 5); updateEditorUI(); },
  'copies-up': () => { S.copies = clamp(S.copies + 1, 1, 5); updateEditorUI(); },
  print,
  'print-again': sendToPrinter,
  'print-dialog': () => { if (S.lastPrint) printDialog(S.lastPrint.blob); },
  'edit-again': () => { show('editor'); draw(); },
  'sheet-camera': () => { closeSheet(); openBooth([sheetSlot]); },
  'sheet-library': () => { closeSheet(); pickFiles([sheetSlot]); },
  'sheet-close': closeSheet,
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) actions[el.dataset.action](e);
});

// ---------- Start ----------
buildPanels();
checkPrinter();
show('home');

// Handy for testing in a desktop browser console.
window.__tapPrint = { S, draw, renderFullPrint };

// Works offline once it has loaded (add it to the Home Screen on the iPad).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
