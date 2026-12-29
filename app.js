import { renderPrint, LAYOUTS, PHOTO_RATIO, BORDERS, FILTERS, CAPTIONS } from './render.js';
import { printBlobs, preparePrint, printPrepared, boothPrinter, sendToBoothPrinter, phoneShare, canShareFiles } from './print.js';
import { mountPrinting } from './printing.js';
import { mountDoodles, mountConfetti } from './doodles.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = 4;
const MAX_EDGE = 2000;

const S = {
  source: 'booth',   // 'booth' or 'upload'
  photos: [],        // { img, url } in shot order
  mode: null,        // 'twoup' or 'strip'
  picks: { twoup: [], strip: [] },
  blobs: null,       // finished prints, ready before Print is tapped
  timer: 3,
  zoom: 1,          // viewfinder zoom: 1, 1.5 or 2
};

// ---------- Screens ----------
let printing = null;
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
  document.body.dataset.screen = id;
  document.querySelector('meta[name=theme-color]').content = id === 'booth' || (id === 'warm' && $('#screen-warm').classList.contains('ready')) ? '#0b0b0c' : '#f4f3ef';
}
let tt;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- Frame geometry (the viewfinder, PHOTO_RATIO wide:tall, same spot on both camera screens) ----------
function layoutFrame() {
  const vw = innerWidth, vh = innerHeight;
  const side = Math.max(16, vw * 0.086);
  let fw = Math.min(vw - 2 * side, 760);
  const top = Math.max(110, vh * 0.1675);
  // leave room under the frame for thumbnails and buttons
  const room = vh - top - 300;
  const k = 1 / PHOTO_RATIO;
  if (fw * k > room) fw = room / k;
  const r = document.documentElement.style;
  r.setProperty('--fw', fw + 'px'); r.setProperty('--fh', fw * k + 'px');
  r.setProperty('--fx', (vw - fw) / 2 + 'px'); r.setProperty('--fy', top + 'px');
}
addEventListener('resize', layoutFrame);
layoutFrame();

// ---------- Local gallery: booth shots stay on this iPad (IndexedDB) ----------
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('phran-booth', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('shots');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
// resolves to the new photo's key once it is stored (null if it couldn't be)
async function saveShot(blob) {
  try {
    const d = await db(), key = Date.now() + Math.random();
    await new Promise((res, rej) => { const tx = d.transaction('shots', 'readwrite'); tx.objectStore('shots').put(blob, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    return key;
  } catch { return null; }
}
async function recentShots(n = 12) {
  return (await recentEntries(n)).map((e) => e.blob);
}
async function recentEntries(n = 200) {
  try {
    const d = await db();
    return await new Promise((res) => {
      const out = [];
      const req = d.transaction('shots').objectStore('shots').openCursor(null, 'prev');
      req.onsuccess = () => { const c = req.result; if (c && out.length < n) { out.push({ key: c.key, blob: c.value }); c.continue(); } else res(out); };
      req.onerror = () => res(out);
    });
  } catch { return []; }
}
async function shotCount() {
  try { const d = await db(); return await new Promise((res) => { const r = d.transaction('shots').objectStore('shots').count(); r.onsuccess = () => res(r.result); r.onerror = () => res(0); }); } catch { return 0; }
}

// Phones take no booth photos, so their reel shows the photo hunt pictures saved on that phone.
async function huntShots() {
  try {
    const d = await new Promise((res, rej) => {
      const r = indexedDB.open('phran-hunt', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return await new Promise((res) => {
      const r = d.transaction('photos').objectStore('photos').getAll();
      r.onsuccess = () => res((r.result || []).filter(Boolean)); r.onerror = () => res([]);
    });
  } catch { return []; }
}

// Small copies for the reel: full-size photos (up to 2000 px) used as backgrounds 30+ times over made
// Safari drop decoded images while the reel scrolled, so photos blinked in and out.
async function toThumb(blob, h = 560) {
  try {
    const url = URL.createObjectURL(blob); const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, h / img.naturalHeight), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    return await new Promise((r) => c.toBlob((b) => r(b || blob), 'image/jpeg', 0.85));
  } catch { return blob; }
}

let reelUrls = [];
async function buildHome() {
  const phoneHome = document.body.classList.contains('phone');
  const shots = phoneHome ? await huntShots() : await recentShots(12);
  const n = phoneHome ? shots.length : await shotCount();
  reelUrls.forEach((u) => URL.revokeObjectURL(u));
  reelUrls = (await Promise.all(shots.map((b) => toThumb(b)))).map((b) => URL.createObjectURL(b));
  const useReel = reelUrls.length >= 3;
  // phones never show the striped cover: before there are photos, the reel runs with empty frames
  const emptyReel = !useReel && phoneHome;
  $('#reel').classList.toggle('hidden', !useReel && !emptyReel);
  $('#cover').classList.toggle('hidden', useReel || emptyReel);
  const tilt = (i) => [-1.5, 1, 0, 1.5, -1, 0.5][i % 6];
  if (useReel) {
    const a = reelUrls.filter((_, i) => i % 2 === 0), b = reelUrls.filter((_, i) => i % 2 === 1);
    // the lane is exactly two identical halves, so sliding it by half (-50%) loops with no jump
    const lane = (list) => {
      // each half must be wider than the screen, or a gap shows at the end (tiles can be small on a short carousel)
      const need = Math.max(6, Math.ceil(innerWidth / 90) + 1);
      let half = [...list]; while (half.length < need) half = half.concat(list);
      const html = half.map((u, i) => `<div class="ph" style="background-image:url('${u}');transform:rotate(${tilt(i)}deg)"></div>`).join('');
      return html + html;
    };
    document.querySelector('.lane.l').innerHTML = lane(a);
    document.querySelector('.lane.r').innerHTML = lane(b.length ? b : a);
  } else if (emptyReel) {
    const lane = () => Array.from({ length: 12 }, (_, i) => `<div class="ph" style="transform:rotate(${tilt(i)}deg)"></div>`).join('');
    document.querySelector('.lane.l').innerHTML = lane();
    document.querySelector('.lane.r').innerHTML = lane();
  }
  const phone = document.body.classList.contains('phone');
  // same layout on both: the reel and "From the gallery" once there are photos, the cover card before that
  $('#lead-eyebrow').textContent = useReel ? (phone ? 'From your photo hunt' : 'From the gallery') : 'A Phran Clan Christmas 2026';
  $('#lead-sub').textContent = useReel ? `${n} photos so far`
    : phone ? 'Print photos from your phone on the SELPHY.' : 'Take four, print your favourites.';
  $('#shots-count').textContent = 'ready';
}

// ---------- Camera ----------
// Sizes a camera video so it covers the viewfinder edge to edge (centred, no bars, never stretched),
// then zooms in by S.zoom. 1x shows the camera's whole view inside the frame.
// The iPad's front camera has one lens, so the zoom is digital unless Safari offers optical zoom.
function fitVideo(v) {
  const vw = v.videoWidth, vh = v.videoHeight;
  const frame = (v.id === 'warm-video' ? v.parentElement : $('#booth-frame')).getBoundingClientRect();
  const parent = v.parentElement.getBoundingClientRect();
  if (!vw || !vh || !frame.width || !frame.height) return;
  const z = nativeZoom ? 1 : S.zoom;
  // The box is the frame (times the zoom) and the browser crops the picture to cover it (object-fit: cover),
  // so it can never stretch, even when Safari reports the camera's size late or wrong (as after a restart).
  const w = Math.ceil(frame.width * z) + 2, h = Math.ceil(frame.height * z) + 2; // +2 px hides any hairline at the edges
  const cx = frame.left + frame.width / 2 - parent.left, cy = frame.top + frame.height / 2 - parent.top;
  Object.assign(v.style, { width: w + 'px', height: h + 'px', left: cx - w / 2 + 'px', top: cy - h / 2 + 'px' });
  v.dataset.fit = fitKey(v);
}
const fitKey = (v) => {
  const f = (v.id === 'warm-video' ? v.parentElement : $('#booth-frame')).getBoundingClientRect();
  return [v.videoWidth, v.videoHeight, Math.round(f.width), Math.round(f.height), Math.round(f.left), Math.round(f.top), S.zoom].join(',');
};
// Safari doesn't always say when the camera's picture changes shape (it can start landscape and turn portrait
// a moment later), which left the video stretched. While the camera is on, check a few times a second.
let fitWatch = null;
function watchFit() {
  clearInterval(fitWatch);
  fitWatch = setInterval(() => {
    if (!stream) { clearInterval(fitWatch); return; }
    for (const v of [$('#warm-video'), $('#booth-video')]) if (v.videoWidth && v.offsetParent && v.dataset.fit !== fitKey(v)) fitVideo(v);
  }, 300);
}
let nativeZoom = null; // { min, max } when the camera can zoom itself
async function setZoom(z) {
  if (booth.locked && z !== S.zoom) return;
  S.zoom = z;
  document.querySelectorAll('[data-zoom]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.zoom) === z));
  const track = stream && stream.getVideoTracks()[0];
  if (nativeZoom && track) {
    try { await track.applyConstraints({ advanced: [{ zoom: Math.min(nativeZoom.max, Math.max(nativeZoom.min, nativeZoom.min * z)) }] }); }
    catch { nativeZoom = null; }
  }
  fitAll();
}
const fitAll = () => { fitVideo($('#warm-video')); fitVideo($('#booth-video')); };
for (const v of [$('#warm-video'), $('#booth-video')]) {
  v.addEventListener('loadedmetadata', () => fitVideo(v));
  v.addEventListener('resize', () => fitVideo(v)); // fires when the camera's size or rotation changes
  v.addEventListener('playing', () => fitVideo(v));
}
addEventListener('resize', () => requestAnimationFrame(fitAll));
let stream = null;
async function startCamera() {
  stopCamera();
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1440 } } });
  for (const v of [$('#warm-video'), $('#booth-video')]) { v.srcObject = stream; v.play().catch(() => {}); }
  const v = $('#warm-video');
  if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
  try {
    const cap = stream.getVideoTracks()[0].getCapabilities?.();
    nativeZoom = cap && cap.zoom && cap.zoom.max >= cap.zoom.min * 2 ? { min: cap.zoom.min, max: cap.zoom.max } : null;
  } catch { nativeZoom = null; }
  await setZoom(S.zoom);
  watchFit();
}
// "Reset camera": stop it and start it again, without reloading the page
async function resetCamera() {
  const w = $('#screen-warm');
  $('#cam-status').textContent = 'Restarting camera…';
  w.classList.remove('ready');
  $('.warming').classList.remove('hidden');
  try { await startCamera(); } catch {
    return camError('This device could not start its camera.');
  }
  await sleep(700);
  if (document.body.dataset.screen !== 'warm') return;
  w.classList.add('ready');
  $('#cam-status').textContent = 'Camera ready';
  show('warm');
}
function stopCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  for (const v of [$('#warm-video'), $('#booth-video')]) v.srcObject = null;
  // leaving the booth unlocks the zoom again
  booth.locked = false;
  $('.bzoom').classList.remove('hidden');
}

// "Get ready!" in the viewfinder before the camera starts: four photos and the timer, plus (only when the
// browser is going to ask) a note about the camera request. The camera starts when they tap Ready.
// Resolves false if the person left the screen instead.
const WORDS = { 3: 'three', 5: 'five', 10: 'ten' };
let headsRun = 0;
async function headsUp() {
  const run = ++headsRun;
  let state = 'prompt';
  try { state = (await navigator.permissions.query({ name: 'camera' })).state; } catch {}
  const asks = state !== 'granted';
  const box = $('#cam-heads');
  $('#gr-line').textContent = `Four photos, ${WORDS[S.timer] || S.timer} second timer for each.`;
  $('#gr-note').classList.toggle('hidden', !asks);
  $('.warming').classList.add('hidden');
  box.classList.remove('hidden');
  $('#cam-status').textContent = asks ? 'Camera permission next' : 'Get ready';
  const ok = await new Promise((resolve) => {
    const btn = $('#gr-ready');
    const go = () => { btn.removeEventListener('click', go); clearInterval(watch); resolve(true); };
    // stop waiting if they leave the screen (Cancel) or the screen is opened again
    const watch = setInterval(() => {
      if (run !== headsRun || document.body.dataset.screen !== 'warm') { btn.removeEventListener('click', go); clearInterval(watch); resolve(false); }
    }, 300);
    btn.addEventListener('click', go);
  });
  if (!ok) { if (run === headsRun) box.classList.add('hidden'); return false; }
  box.classList.add('hidden');
  $('.warming').classList.remove('hidden');
  $('#cam-status').textContent = 'Starting camera…';
  return true;
}
async function openWarm() {
  const w = $('#screen-warm');
  w.classList.remove('ready');
  $('#cam-status').textContent = 'Starting camera…';
  $('#cam-error').classList.add('hidden');
  $('.warming').classList.remove('hidden');
  show('warm');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return camError('Open this page from its https:// address to use the camera.');
  if (!(await headsUp())) return; // left the screen during the heads-up
  const t0 = Date.now();
  try { await startCamera(); } catch (err) {
    return camError(err && err.name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings › Safari › Camera, then try again.' : 'This device could not start its camera.');
  }
  await sleep(Math.max(0, 1600 - (Date.now() - t0)));
  if (document.body.dataset.screen !== 'warm') return;
  w.classList.add('ready');
  $('#cam-status').textContent = 'Camera ready';
  show('warm');
}
function camError(text) {
  $('.warming').classList.add('hidden');
  $('#cam-error').classList.remove('hidden');
  $('#cam-error-text').textContent = text;
  $('#cam-status').textContent = 'Camera unavailable';
}

// ---------- Booth ----------
const booth = { run: 0, shots: [] };
function thumbs(n, next) {
  $('#bthumbs').innerHTML = Array.from({ length: SHOTS }, (_, i) => {
    const s = booth.shots[i];
    return `<div class="${s ? 'got' : i === next ? 'next' : ''}">${s ? `<img src="${s.url}" alt="">` : i + 1}</div>`;
  }).join('');
}
function frameMsg(html) { $('#booth-frame').innerHTML = html; }

async function runBooth() {
  const run = ++booth.run;
  booth.shots.forEach((s) => URL.revokeObjectURL(s.url));
  booth.shots = [];
  $('#bacts').classList.add('hidden');
  // the zoom is locked once the photos start: hide its switch until the booth closes
  booth.locked = true;
  $('.bzoom').classList.add('hidden');
  show('booth');
  const bv = $('#booth-video');
  bv.play().catch(() => {});
  requestAnimationFrame(() => fitVideo(bv));
  thumbs(0, 0);
  await sleep(600);
  for (let i = 0; i < SHOTS; i++) {
    $('#bprogress').textContent = `${i + 1} of ${SHOTS}`;
    for (let c = S.timer; c >= 1; c--) {
      if (run !== booth.run) return;
      frameMsg(`<span class="count">${c}</span>`);
      await sleep(1000);
    }
    if (run !== booth.run) return;
    frameMsg('<span class="flash"></span>');
    const shot = await capture();
    booth.shots[i] = shot;
    thumbs(i + 1, i + 1);
    saveShot(shot.blob);
    await sleep(900);
  }
  if (run !== booth.run) return;
  frameMsg(''); // nothing over the live camera once all photos are taken
  $('#bprogress').textContent = `${SHOTS} of ${SHOTS} taken`;
  $('#bacts').classList.remove('hidden');
}

// Grabs exactly what is inside the frame, mirrored like the preview.
async function capture() {
  const v = $('#booth-video');
  const vw = v.videoWidth, vh = v.videoHeight;
  const r = v.getBoundingClientRect(), f = $('#booth-frame').getBoundingClientRect();
  // the picture covers the video's box (object-fit: cover): its scale, and how far it spills past each edge
  const s = Math.max(r.width / vw, r.height / vh);
  const ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
  // the video is mirrored on screen, so measure the frame from the video's right edge
  let sx = (r.right - f.right - ox) / s, sy = (f.top - r.top - oy) / s, sw = f.width / s, sh = f.height / s;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(sw, vw - sx); sh = Math.min(sh, vh - sy);
  const k = Math.min(1, MAX_EDGE / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const ctx = c.getContext('2d');
  ctx.translate(c.width, 0); ctx.scale(-1, 1);
  ctx.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  return { blob, url: URL.createObjectURL(blob), img: c };
}

// ---------- Choose & print ----------
const MODES = {
  twoup: { name: 'Two photos', desc: () => 'pick 2 · 1 print', min: 2, max: 2 },
  strip: { name: 'Double photostrip', desc: () => 'pick the order · 1 print, cut in half', min: 4, max: 4 },
};
const ICONS = {
  single: '<span class="pc sm" style="grid-template-rows:24px"><i></i></span><span class="pc sm" style="grid-template-rows:24px"><i></i></span><span class="pc sm" style="grid-template-rows:24px"><i></i></span>',
  grid: '<span class="pc" style="grid-template-columns:repeat(2,1fr);grid-template-rows:18px 18px"><i></i><i></i><i></i><i></i></span>',
  strip: '<span class="pc" style="grid-template-columns:repeat(2,1fr);grid-template-rows:repeat(4,9px);gap:3px 4px"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>',
  twoup: '<span class="pc" style="grid-template-rows:20px 20px;gap:4px"><i></i><i></i></span>',
};

function openSelect(photos, source) {
  S.photos = photos; S.source = source; S.mode = null; S.blobs = null;
  S.picks = { twoup: [], strip: [] };
  $('#redo').textContent = source === 'booth' ? 'Retake' : 'Change photos';
  $('#shots').innerHTML = photos.map((p, i) => `<div class="shot drop" style="animation-delay:${0.1 + i * 0.12}s">
      <div class="pic" style="background-image:url('${p.url}')"></div>
      <button data-pick="${i}" aria-pressed="false" aria-label="Choose photo ${i + 1}"><span class="badge"></span></button>
    </div>`).join('');
  show('select');
  renderSelect();
  $('#screen-select').scrollTop = 0;
}

// Shrinks the photo grid until the whole choose screen (photos, print options, Print button) fits on screen.
function fitSelect() {
  const scr = $('#screen-select'), shots = $('#shots');
  if (!scr.classList.contains('active')) return;
  shots.style.maxWidth = '';
  const over = scr.scrollHeight - scr.clientHeight;
  if (over <= 0) return;
  const n = S.photos.length, cols = n === 1 ? 1 : 2, rows = Math.ceil(n / cols);
  const cs = getComputedStyle(shots);
  const gap = parseFloat(cs.rowGap) || 0, padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const mat = 20; // the white 10 px mat around each photo
  const h = shots.getBoundingClientRect().height - over - 4;
  const picH = Math.max(60, (h - (rows - 1) * gap - mat) / rows);
  shots.style.maxWidth = Math.floor(cols * picH * PHOTO_RATIO + (cols - 1) * gap + padX) + 'px';
}
addEventListener('resize', () => requestAnimationFrame(fitSelect));

function renderSelect() {
  const n = S.photos.length;
  const cfg = S.mode ? MODES[S.mode] : null;
  const picked = S.mode ? S.picks[S.mode] : [];
  const max = cfg ? Math.min(cfg.max, n) : 0;
  // Photos are drawn once in openSelect (with the drop-in animation); here only their state changes.
  const shots = $('#shots');
  shots.className = 'shots' + (n === 1 ? ' n1' : '') + (S.mode ? ' choosing' : '');
  shots.querySelectorAll('.shot').forEach((el, i) => {
    const k = picked.indexOf(i), on = k >= 0;
    el.classList.toggle('on', on);
    el.classList.toggle('dim', !!S.mode && !on && picked.length >= max);
    el.querySelector('button').setAttribute('aria-pressed', on);
    el.querySelector('.badge').textContent = on ? (S.mode === 'single' ? '✓' : k + 1) : '';
  });
  $('#cards').innerHTML = Object.entries(MODES).map(([id, m]) => {
    const ok = n >= m.min;
    return `<button class="card" data-mode="${id}" aria-pressed="${S.mode === id}" ${ok ? '' : 'disabled style="opacity:.4"'}>
      <span class="icon" aria-hidden="true">${ICONS[id]}</span>
      <span><span class="nm">${m.name}</span><span class="ds">${ok ? m.desc(n) : `needs ${m.min} photos`}</span></span>
    </button>`;
  }).join('');
  // hints and the Print button
  const k = picked.length;
  let title = 'Choose how to print', hint = 'Then select which photos to print', summary = 'Choose how to print';
  if (S.mode === 'single') {
    title = k ? `${k} photo${k > 1 ? 's' : ''} to print` : 'Choose photos to print';
    hint = 'Tap each photo you want as its own 4×6';
    summary = k ? `${k} separate print${k > 1 ? 's' : ''}` : 'Choose at least 1 photo';
  } else if (S.mode) {
    const need = cfg.min;
    title = `Choose ${need} in order`;
    hint = `${Math.min(k, need)} of ${need} selected`;
    summary = k < need ? `Choose ${need - k} more` : `1 print · ${cfg.name.toLowerCase()}`;
  }
  // once every photo is placed, a check mark goes after "Choose X in order"
  const done = S.mode && S.mode !== 'single' && k >= cfg.min;
  $('#hint-title').innerHTML = title + (done ? '<span class="tick" aria-hidden="true">✓</span>' : '');
  $('#hint').textContent = hint; $('#summary').textContent = summary;
  requestAnimationFrame(fitSelect);
  const ready = S.mode && k >= cfg.min;
  $('#print-btn').disabled = !ready;
}

// ---------- Choose effects: a border and a filter ----------
// The print is drawn every way as soon as this step opens (the chosen filter first), so the previews are the
// real prints and the Print tap can open the print options at once.
let renderSeq = 0;
S.border = 'stickers'; S.filter = 'color'; S.caption = 'date';
const fxKey = (b, f, c = S.caption) => b + '|' + f + '|' + c;
async function openBorder() {
  const seq = ++renderSeq;
  S.blobs = null; S.fxBlobs = {};
  $('#border-print').disabled = true;
  document.querySelectorAll('.bprev').forEach((el) => el.classList.remove('ready'));
  renderBorder();
  show('border');
  $('#screen-border').scrollTop = 0;
  const picked = S.picks[S.mode].map((i) => S.photos[i].img);
  // the chosen caption and filter first (both border previews), then the rest
  const first = (cur, all) => [cur, ...Object.keys(all).filter((x) => x !== cur)];
  const order = [];
  for (const c of first(S.caption, CAPTIONS)) for (const f of first(S.filter, FILTERS)) for (const b of first(S.border, BORDERS)) order.push([b, f, c]);
  for (const [b, f, c] of order) {
    const blobs = [await renderPrint(S.mode, picked, { border: b, filter: f, caption: c })];
    if (seq !== renderSeq) return;
    S.fxBlobs[fxKey(b, f, c)] = blobs;
    if (f === S.filter && c === S.caption) showPreview(b);
    if (b === S.border && f === S.filter && c === S.caption) useEffects();
  }
}
// the border previews show the print with the chosen filter
function showPreview(b) {
  const blobs = S.fxBlobs && S.fxBlobs[fxKey(b, S.filter)];
  const img = $(`.bopt[data-border="${b}"] img`), box = img.closest('.bprev');
  if (!blobs) { box.classList.remove('ready'); return; }
  if (img.dataset.key === fxKey(b, S.filter)) return;
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blobs[0]); img.dataset.key = fxKey(b, S.filter);
  box.classList.add('ready');
}
function renderBorder() {
  document.querySelectorAll('.bopt').forEach((el) => el.setAttribute('aria-pressed', el.dataset.border === S.border));
  document.querySelectorAll('[data-filter]').forEach((el) => el.setAttribute('aria-pressed', el.dataset.filter === S.filter));
  document.querySelectorAll('[data-caption]').forEach((el) => el.setAttribute('aria-pressed', el.dataset.caption === S.caption));
  const d = new Date();
  $('#cap-date-sw').textContent = d.toLocaleDateString('en-US', { month: 'short' }) + '\n' + d.getDate();
  $('.borders').classList.toggle('gray', S.filter === 'gray');
  $('#border-title').textContent = BORDERS[S.border] + ' · ' + FILTERS[S.filter] + ' · ' + CAPTIONS[S.caption];
  $('#border-hint').textContent = '1 print · ' + MODES[S.mode].name.toLowerCase();
}
function useEffects() {
  renderBorder();
  Object.keys(BORDERS).forEach(showPreview);
  const blobs = S.fxBlobs && S.fxBlobs[fxKey(S.border, S.filter)];
  S.blobs = blobs || null;
  $('#border-print').disabled = !blobs;
  if (blobs) preparePrint(blobs);
}
function useBorder(b) { S.border = b; useEffects(); }
function useFilter(f) { S.filter = f; useEffects(); }
function useCaption(c) { S.caption = c; useEffects(); }

function pick(i) {
  const cfg = MODES[S.mode], list = S.picks[S.mode];
  const at = list.indexOf(i);
  if (at >= 0) list.splice(at, 1);
  else if (list.length < Math.min(cfg.max, S.photos.length)) list.push(i);
  else { toast(`Up to ${cfg.max} for ${cfg.name.toLowerCase()} · tap one to take it out`); return; }
  S.blobs = null; renderSeq++;
  renderSelect();
}

// Print opens AirPrint's print options straight away; if that isn't available, the share menu opens instead.
async function doPrint(viaShare = false) {
  if (!S.blobs) return;
  const blobs = S.blobs;
  let r;
  if (phoneShare() && !boothPrinter()) {
    // phones: the share menu (choose Print there); opening it has to be the first thing the tap does
    toast('Choose Print, then the SELPHY', 6000);
    r = await printBlobs(blobs);
  } else if (boothPrinter() && !viaShare) {
    // the printer box sends it straight to the SELPHY; if it can't be reached, use the print window
    r = await sendToBoothPrinter(blobs);
    if (r === 'failed') { toast('Couldn’t reach the printer box, opening print options'); r = printPrepared(); }
  } else {
    r = viaShare ? 'failed' : printPrepared();
  }
  if (r === 'failed') r = await printBlobs(blobs);
  if (r === 'cancelled') return;
  if (r === 'failed') { toast('Printing isn’t available here.'); return; }
  const urls = blobs.map((b) => URL.createObjectURL(b));
  show('printing');
  printing = mountPrinting($('#screen-printing'), { urls, onHome: () => { urls.forEach((u) => URL.revokeObjectURL(u)); goHome(); } });
}

function goHome() {
  booth.run++;
  stopCamera();
  if (printing) { printing.stop(); printing = null; }
  buildHome();
  show('home');
}

// ---------- Gallery: every booth photo taken on this iPad ----------
const G = { items: [], picks: [] };
// ---------- Gallery reset (passcode) ----------
// Only a hash of the passcode is kept here, so reading the page's code doesn't reveal it.
const RESET_HASH = '761c4dad204ca98a9946bd9913d764667c8cb1a8217ba33c5d7fadf0a0277301';
async function passHash(code) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('phran-gallery:' + code));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// With photos chosen, the button deletes just those; with none, it clears the whole gallery. Both need the passcode.
let pcDelete = [];
function openPasscode() {
  pcDelete = G.picks.map((i) => G.items[i]?.key).filter((k) => k !== undefined);
  const n = pcDelete.length;
  $('#pc-title').textContent = n ? `Delete ${n} photo${n > 1 ? 's' : ''}?` : 'Clear the gallery?';
  $('.pc-go').textContent = n ? `Delete photo${n > 1 ? 's' : ''}` : 'Clear gallery';
  $('#pc-input').value = '';
  $('#pc-hint').textContent = n ? `Enter the passcode to delete the selected photo${n > 1 ? 's' : ''}` : 'Enter the passcode to clear the gallery';
  $('#pc-hint').classList.remove('bad');
  $('#passcode').classList.remove('hidden');
  setTimeout(() => $('#pc-input').focus(), 50);
}
function closePasscode() { $('#pc-input').blur(); $('#passcode').classList.add('hidden'); }
async function deleteShots(keys) {
  try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('shots', 'readwrite'); const st = tx.objectStore('shots'); keys.forEach((k) => st.delete(k)); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {}
}
async function phoneDelete() {
  const keys = G.picks.filter((i) => !G.items[i].hunt).map((i) => G.items[i].key);
  if (!keys.length) return;
  const kept = G.picks.length - keys.length;
  await deleteShots(keys);
  toast(`Deleted ${keys.length} photo${keys.length > 1 ? 's' : ''}` + (kept ? ' · photo hunt photos stay in the hunt' : ''));
  openGallery();
}
// Saves to the photo library through the share menu ("Save Images"); downloads them where there's no share menu.
// Has to run straight from the tap.
async function galSave() {
  const list = G.picks.length ? G.picks.map((i) => G.items[i]) : G.items;
  if (!list.length) return;
  const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const files = list.map((it, j) => new File([it.blob], `phran-clan-${stamp}-${String(j + 1).padStart(3, '0')}.jpg`, { type: 'image/jpeg' }));
  if (canShareFiles() && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
}
async function clearGallery() {
  try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('shots', 'readwrite'); tx.objectStore('shots').clear(); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {}
}
$('#pc-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#pc-input').value.trim();
  if (code && (await passHash(code)) === RESET_HASH) {
    closePasscode();
    if (pcDelete.length) {
      const n = pcDelete.length;
      await deleteShots(pcDelete);
      toast(`Deleted ${n} photo${n > 1 ? 's' : ''}`);
    } else {
      await clearGallery();
      toast('Gallery cleared');
    }
    openGallery();
  } else {
    const card = $('.pc-card');
    $('#pc-hint').textContent = 'That passcode isn’t right.';
    $('#pc-hint').classList.add('bad');
    $('#pc-input').value = '';
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
  }
});

const isPhone = () => document.body.classList.contains('phone');
// pick: keys of photos to start out chosen (the ones just added from the camera roll)
async function openGallery(pick = []) {
  G.items.forEach((it) => URL.revokeObjectURL(it.url));
  const phone = isPhone();
  // on a phone the booth store holds the photos added from its camera roll; the hunt photos come after them
  const entries = await recentEntries(200);
  const hunt = phone ? await huntShots() : [];
  G.items = [...entries.map((e) => ({ key: e.key, blob: e.blob, hunt: false })), ...hunt.map((b) => ({ blob: b, hunt: true }))]
    .map((it) => ({ ...it, url: URL.createObjectURL(it.blob) }));
  G.picks = pick.map((k) => G.items.findIndex((it) => !it.hunt && it.key === k)).filter((i) => i >= 0).slice(0, 4);
  const n = G.items.length;
  $('#gal-count').textContent = n ? `${n} photo${n === 1 ? '' : 's'}` : '';
  $('#gal-num').textContent = phone ? '01' : '02';
  $('#gal-h').textContent = phone ? 'Print my photos' : 'Gallery';
  $('#gal-sub').textContent = phone ? 'Add photos from your camera roll, then tap up to 4 to print' : 'Tap up to 4 photos to print, or add photos from this iPad';
  $('#gal-empty').classList.add('hidden'); // the add tile is always there
  $('.galreset').classList.toggle('hidden', !n);
  const tile = (it, i) => `<div class="shot drop" style="animation-delay:${Math.min(i, 9) * 0.05}s">
      <div class="pic" style="background-image:url('${it.url}')"></div>
      <button data-gpick="${i}" aria-pressed="false" aria-label="Choose ${it.hunt ? 'photo hunt ' : ''}photo ${i + 1}"><span class="badge"></span></button>
    </div>`;
  const own = G.items.filter((it) => !it.hunt).length;
  const add = `<div class="addw drop"><button class="galadd" data-act="gal-add"><span class="plus">+</span>Add photos<small>from your ${phone ? 'camera roll' : 'photo library'}</small></button></div>`;
  // the iPad can add photos too (say, ones AirDropped from a phone), as a backup way to print them
  $('#gal').innerHTML = !phone ? add + G.items.map(tile).join('')
    : '<p class="galsec">Your photos</p>'
      + add
      + G.items.slice(0, own).map(tile).join('')
      + (own < n ? '<p class="galsec">From your photo hunt</p>' + G.items.slice(own).map((it, j) => tile(it, own + j)).join('') : '');
  renderGallery();
  show('gallery');
  $('#screen-gallery').scrollTop = 0;
}
function renderGallery() {
  const k = G.picks.length;
  $('#gal').querySelectorAll('.shot').forEach((el, i) => {
    const at = G.picks.indexOf(i), on = at >= 0;
    el.classList.toggle('on', on);
    el.classList.toggle('dim', !on && k >= 4);
    el.querySelector('button').setAttribute('aria-pressed', on);
    el.querySelector('.badge').textContent = on ? at + 1 : '';
  });
  $('#gal-title').textContent = k ? `${k} photo${k > 1 ? 's' : ''} chosen` : 'Choose photos';
  $('#gal-hint').textContent = `${k} of 4 · then choose how to print`;
  $('#gal-go').disabled = !k;
  // the button next to the count: Delete when photos are chosen, Reset when none are. On a phone there is no
  // Reset, and Delete (no passcode: it's the guest's own phone) only removes added photos; hunt photos stay in the hunt.
  const rb = $('.galreset');
  rb.textContent = k ? 'Delete' : 'Reset';
  rb.classList.toggle('del', k > 0);
  if (isPhone()) rb.classList.toggle('hidden', !G.picks.some((i) => !G.items[i].hunt));
  // Save: the chosen photos, or every photo when none are chosen (to the photo library, through the share menu)
  const sv = $('#gal-save');
  sv.textContent = k ? `Save ${k}` : 'Save all';
  sv.classList.toggle('hidden', !G.items.length);
}
function galPick(i) {
  const at = G.picks.indexOf(i);
  if (at >= 0) G.picks.splice(at, 1);
  else if (G.picks.length < 4) G.picks.push(i);
  else { toast('Up to 4 at a time · tap one to take it out'); return; }
  renderGallery();
}
async function galGo() {
  const photos = [];
  for (const i of G.picks) {
    const it = G.items[i];
    const img = new Image(); img.src = it.url;
    try { await img.decode(); } catch { continue; }
    const blob = it.blob;
    photos.push({ img, blob, url: URL.createObjectURL(blob) });
  }
  if (photos.length) openSelect(photos, 'gallery');
}

// ---------- Crop (photos added to the gallery) ----------
// Each added photo is cropped to PHOTO_RATIO, the shape of a photo on the two-photo print (and the strip),
// so it prints exactly as framed here.
const C = { photos: [], i: 0, out: [], keep: [], z: 1, s0: 1, ox: 0, oy: 0, f: null };
function openCrop(photos) {
  C.photos = photos; C.i = 0; C.out = [];
  C.keep = G.picks.filter((i) => !G.items[i].hunt).map((i) => G.items[i].key); // photos already chosen stay chosen
  $('#crop-num').textContent = isPhone() ? '02' : '03';
  show('crop');
  cropLoad();
}
function cropLoad() {
  const p = C.photos[C.i], n = C.photos.length, last = C.i === n - 1;
  $('#crop-img').src = p.url;
  $('#crop-count').textContent = `Photo ${C.i + 1} of ${n}`;
  $('#crop-title').textContent = n > 1 ? `Crop photo ${C.i + 1} of ${n}` : 'Crop your photo';
  $('#crop-hint').textContent = last ? 'then it joins the gallery' : 'then the next one';
  $('#crop-go-lab').textContent = last ? (n > 1 ? `Add ${n} photos` : 'Add photo') : 'Next';
  C.z = 1; $('#crop-zoom').value = 1; C.f = null;
  requestAnimationFrame(() => cropLayout(true));
}
// lays out the frame to fit the stage, and keeps the photo covering it
function cropLayout(center = false) {
  const st = $('#crop-stage'), p = C.photos[C.i];
  if (!p || !st.clientWidth) return;
  const iw = p.img.width, ih = p.img.height, pad = 10;
  const sw = st.clientWidth, sh = st.clientHeight;
  const fw = Math.min(sw - 2 * pad, (sh - 2 * pad) * PHOTO_RATIO), fh = fw / PHOTO_RATIO;
  const prev = C.f;
  C.f = { x: (sw - fw) / 2, y: (sh - fh) / 2, w: fw, h: fh };
  C.s0 = Math.max(fw / iw, fh / ih);
  if (center || !prev) { const s = C.s0 * C.z; C.ox = (fw - iw * s) / 2; C.oy = (fh - ih * s) * 0.45; }
  else { const k = fw / prev.w; C.ox *= k; C.oy *= k; }
  const fr = $('#crop-frame').style;
  fr.left = C.f.x + 'px'; fr.top = C.f.y + 'px'; fr.width = fw + 'px'; fr.height = fh + 'px';
  cropDraw();
}
function cropClamp() {
  const p = C.photos[C.i], s = C.s0 * C.z;
  C.ox = Math.min(0, Math.max(C.f.w - p.img.width * s, C.ox));
  C.oy = Math.min(0, Math.max(C.f.h - p.img.height * s, C.oy));
}
function cropDraw() {
  if (!C.f) return;
  cropClamp();
  const p = C.photos[C.i], s = C.s0 * C.z, im = $('#crop-img').style;
  im.left = C.f.x + C.ox + 'px'; im.top = C.f.y + C.oy + 'px';
  im.width = p.img.width * s + 'px'; im.height = p.img.height * s + 'px';
}
// zoom to z, keeping the stage point (px, py) still
function cropZoom(z, px, py) {
  z = Math.min(4, Math.max(1, z));
  if (px == null) { px = C.f.x + C.f.w / 2; py = C.f.y + C.f.h / 2; }
  const k = z / C.z, fx = px - C.f.x, fy = py - C.f.y;
  C.ox = fx - (fx - C.ox) * k; C.oy = fy - (fy - C.oy) * k;
  C.z = z; $('#crop-zoom').value = z;
  cropDraw();
}
{
  const st = $('#crop-stage'), pts = new Map();
  let last = null;
  const local = (e) => { const r = st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const gesture = () => {
    const v = [...pts.values()];
    if (v.length === 1) return { x: v[0][0], y: v[0][1], d: 0 };
    return { x: (v[0][0] + v[1][0]) / 2, y: (v[0][1] + v[1][1]) / 2, d: Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]) };
  };
  st.addEventListener('pointerdown', (e) => { st.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); last = gesture(); });
  st.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !C.f) return;
    pts.set(e.pointerId, local(e));
    const g = gesture();
    if (last && pts.size >= 2 && last.d && g.d) cropZoom(C.z * g.d / last.d, g.x, g.y);
    if (last) { C.ox += g.x - last.x; C.oy += g.y - last.y; cropDraw(); }
    last = g;
  });
  const up = (e) => { pts.delete(e.pointerId); last = pts.size ? gesture() : null; };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  st.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); cropZoom(C.z * Math.exp(-e.deltaY / 400), x, y); }, { passive: false });
  $('#crop-zoom').addEventListener('input', (e) => cropZoom(Number(e.target.value)));
  addEventListener('resize', () => { if (document.body.dataset.screen === 'crop') cropLayout(); });
}
// the framed part of the photo as a JPEG (up to the photo's own detail, at most 2000 px wide)
async function cropBlob() {
  const p = C.photos[C.i], s = C.s0 * C.z;
  const sx = -C.ox / s, sy = -C.oy / s, sw = C.f.w / s, sh = C.f.h / s;
  const w = Math.round(Math.min(2000, sw)), h = Math.round(w / PHOTO_RATIO);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(p.img, sx, sy, sw, sh, 0, 0, w, h);
  return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
}
async function cropNext() {
  const btn = $('#crop-go'); if (btn.disabled) return;
  btn.disabled = true;
  try {
    C.out.push(await cropBlob());
    if (C.i < C.photos.length - 1) { C.i++; cropLoad(); return; }
    const keys = [];
    for (const b of C.out) { const k = await saveShot(b); if (k != null) keys.push(k); }
    C.photos.forEach((p) => URL.revokeObjectURL(p.url));
    C.photos = []; C.out = [];
    await openGallery([...keys, ...C.keep]);
    toast(keys.length > 1 ? `Added ${keys.length} photos` : 'Photo added');
  } finally { btn.disabled = false; }
}
function cropCancel() {
  C.photos.forEach((p) => URL.revokeObjectURL(p.url));
  C.photos = []; C.out = [];
  openGallery();
}

// ---------- Upload ----------
async function fileToPhoto(file) {
  const u = URL.createObjectURL(file);
  const img = new Image(); img.src = u; await img.decode();
  const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(u);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  return { img: c, blob, url: URL.createObjectURL(blob) };
}
$('#file').addEventListener('change', async (e) => {
  let files = [...e.target.files];
  if (!files.length) return;
  if (files.length > 4) { toast('Using the first 4 photos'); files = files.slice(0, 4); }
  const photos = [];
  for (const f of files) { try { photos.push(await fileToPhoto(f)); } catch {} }
  if (!photos.length) { toast('Couldn’t open those photos. Try JPEG or PNG.'); return; }
  if (isPhone() || addToGallery) {
    addToGallery = false;
    return openCrop(photos); // crop each to the print's photo shape, then they join the gallery
  }
  openSelect(photos, 'upload');
});
let addToGallery = false; // set by the gallery's Add photos tile
function pickFiles(toGallery = false) { addToGallery = toGallery; const f = $('#file'); f.value = ''; f.click(); }

// ---------- Wiring ----------
document.addEventListener('click', (e) => {
  const pk = e.target.closest('[data-pick]');
  if (pk) return pick(Number(pk.dataset.pick));
  const gp = e.target.closest('[data-gpick]');
  if (gp) return galPick(Number(gp.dataset.gpick));
  const zm = e.target.closest('[data-zoom]');
  if (zm) return setZoom(Number(zm.dataset.zoom));
  const bo = e.target.closest('[data-border]');
  if (bo) return useBorder(bo.dataset.border);
  const fo = e.target.closest('[data-filter]');
  if (fo) return useFilter(fo.dataset.filter);
  const co = e.target.closest('[data-caption]');
  if (co) return useCaption(co.dataset.caption);
  const md = e.target.closest('[data-mode]');
  if (md && !md.disabled) { S.mode = md.dataset.mode; S.blobs = null; renderSeq++; renderSelect(); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  ({
    take: openWarm,
    upload: pickFiles,
    home: goHome,
    start: () => runBooth(),
    'to-border': () => openBorder(),
    'border-back': () => { renderSeq++; show('select'); },
    'cam-reset': () => resetCamera(),
    'booth-close': goHome,
    timer: () => { const o = [3, 5, 10]; S.timer = o[(o.indexOf(S.timer) + 1) % o.length]; $('#timer').textContent = S.timer + 's'; },
    'retake-all': () => runBooth(),
    choose: () => { stopCamera(); openSelect(booth.shots.slice(), 'booth'); },
    'select-back': goHome,
    redo: () => { if (S.source === 'booth') openWarm(); else if (S.source === 'gallery') openGallery(); else pickFiles(); },
    gallery: () => openGallery(),
    'gal-go': galGo,
    'gal-reset': () => (isPhone() ? phoneDelete() : openPasscode()),
    'gal-add': () => pickFiles(true),
    'gal-save': galSave,
    'crop-next': cropNext,
    'crop-cancel': cropCancel,
    'pc-cancel': closePasscode,
    print: () => doPrint(),
  })[a.dataset.act]?.();
});

// Phones get the print-from-camera-roll home; the iPad gets the booth home from the design.
function setDevice() { document.body.classList.toggle('phone', location.hash === '#print' || Math.min(screen.width, screen.height) < 600); }
setDevice();
addEventListener('hashchange', () => { setDevice(); buildHome(); });
buildHome();
// Offline copy. updateViaCache 'none' makes Safari check for a new sw.js on every load instead of
// trusting its own cache; when a newer version takes over, reload once so it shows straight away
// (only from the start screen, so nobody is interrupted mid-way).
if ('serviceWorker' in navigator) {
  const hadOne = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadOne && !reloaded && document.querySelector('#screen-home')?.classList.contains('active')) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}
// Christmas doodles drifting behind the home and "Get ready!" screens
mountDoodles([[$('#screen-home'), 5], [$('#screen-warm'), 7]]);
// a few small ones in the margins of the choose photos and gallery screens
mountConfetti([[$('#screen-select'), 11], [$('#screen-gallery'), 17], [$('#screen-border'), 19]]);

window.__booth = { S, renderSelect, openSelect };
