import { printBlob, printDialog, canShareFiles } from './print.js';

const PROMPTS = [
  ['A photo of your family', 'Family'],
  ['A selfie with two other people in it', 'Selfie with two'],
  ['A photo of the food', 'The food'],
  ['A photo by the tree', 'By the tree'],
  ['A photo of four or more people', 'Four or more'],
  ['A photo with a plushie/stuffie', 'Plushie'],
  ['A photo of someone wearing a santa hat', 'Santa hat'],
  ['A photo of someone with a present', 'Present'],
];
// SELPHY 2-up template (framed): 1181 x 1748 px, 75 px border, 40 px gap, two 4:3 slots.
const PRINT = { w: 1181, h: 1748, slots: [{ x: 75, y: 75, w: 1031, h: 779 }, { x: 75, y: 894, w: 1031, h: 779 }] };
const MAX_EDGE = 1800;

const $ = (s) => document.querySelector(s);
const photos = new Array(PROMPTS.length).fill(null); // { blob, url, img }
let picks = [];
let made = null; // { blob, url }

// ---------- Storage: photos stay on this phone (IndexedDB) ----------
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('phran-hunt', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(mode, fn) {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const tx = d.transaction('photos', mode);
      const req = fn(tx.objectStore('photos'));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
    });
  } catch { return undefined; }
}
const save = (i, blob) => store('readwrite', (s) => s.put(blob, i));
const load = (i) => store('readonly', (s) => s.get(i));
const clearAll = () => store('readwrite', (s) => s.clear());

// ---------- Helpers ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
  window.scrollTo(0, 0);
  if (id === 'print') renderTray();
}
let tt;
function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms);
}
async function toImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode(); // the browser applies the photo's rotation
  return { img, url };
}
async function shrink(file) {
  const { img, url } = await toImage(file);
  const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
}
const found = () => photos.filter(Boolean).length;

// ---------- List ----------
function renderList() {
  const n = found();
  $('#count').textContent = `${n} of ${PROMPTS.length} found`;
  $('#bar').style.width = (n / PROMPTS.length * 100) + '%';
  $('#to-print').disabled = n < 2;
  $('#to-print').textContent = n < 2 ? 'Find 2 to print' : 'Pick 2 to print';
  $('#start-btn').textContent = n ? `Keep going (${n} of ${PROMPTS.length})` : 'Start the hunt';
  const ul = $('#list');
  ul.textContent = '';
  PROMPTS.forEach(([text], i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'row' + (photos[i] ? ' done' : '');
    const th = document.createElement('span'); th.className = 'th';
    if (photos[i]) th.style.backgroundImage = `url("${photos[i].url}")`; else th.textContent = i + 1;
    const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = text;
    if (photos[i]) { const sm = document.createElement('small'); sm.textContent = 'Found \u00b7 tap to redo'; tx.append(sm); }
    const st = document.createElement('span'); st.className = 'st'; st.textContent = photos[i] ? '\u2713' : '';
    b.append(th, tx, st);
    b.addEventListener('click', () => pick(i));
    li.append(b); ul.append(li);
  });
}

let target = -1;
function pick(i) {
  target = i;
  const input = $('#file');
  input.value = '';
  input.click(); // iPhone offers Take Photo or Photo Library
}
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f || target < 0) return;
  const i = target;
  try {
    const blob = await shrink(f);
    await save(i, blob);
    if (photos[i]) URL.revokeObjectURL(photos[i].url);
    photos[i] = { blob, ...(await toImage(blob)) };
    renderList();
    const n = found();
    toast(n === PROMPTS.length ? 'All 8 found! Pick your 2 favourites to print.' : `Got it \u2013 ${n} of ${PROMPTS.length}`);
  } catch {
    toast("Couldn't open that photo. Try another one.");
  }
});

// ---------- Pick two ----------
function renderTray() {
  picks = picks.filter((i) => photos[i]);
  const tray = $('#tray');
  tray.textContent = '';
  PROMPTS.forEach(([, short], i) => {
    if (!photos[i]) return;
    const b = document.createElement('button');
    const k = picks.indexOf(i);
    b.className = 'pick' + (k >= 0 ? ' on' : '') + (k < 0 && picks.length >= 2 ? ' dim' : '');
    const img = document.createElement('img'); img.src = photos[i].url; img.alt = short;
    const s = document.createElement('span'); s.textContent = short;
    const n = document.createElement('b'); n.textContent = k >= 0 ? k + 1 : '';
    b.append(img, s, n);
    b.addEventListener('click', () => {
      const at = picks.indexOf(i);
      if (at >= 0) picks.splice(at, 1);
      else if (picks.length < 2) picks.push(i);
      else { toast('Up to 2 \u00b7 deselect one first', 2200); return; }
      renderTray();
    });
    tray.append(b);
  });
  $('#hint').textContent = picks.length === 2 ? 'Looks good! Tap Print.' : picks.length === 1 ? 'Pick 1 more for the bottom.' : 'Pick 2 photos. The first goes on top.';
  $('#print-btn').disabled = picks.length !== 2;
  drawPrint($('#pv'));
}

// Draws the 2-up at any size: white paper, each photo centre-cropped to its 4:3 slot.
function drawPrint(canvas) {
  const k = canvas.width / PRINT.w;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  PRINT.slots.forEach((r, j) => {
    const p = photos[picks[j]];
    const x = r.x * k, y = r.y * k, w = r.w * k, h = r.h * k;
    if (!p) {
      ctx.fillStyle = '#eee8df'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#a99e93'; ctx.font = `600 ${Math.round(46 * k)}px -apple-system, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(j === 0 ? 'Top photo' : 'Bottom photo', x + w / 2, y + h / 2);
      return;
    }
    const iw = p.img.naturalWidth, ih = p.img.naturalHeight;
    const s = Math.max(w / iw, h / ih);
    const dw = iw * s, dh = ih * s;
    // Portrait photos: keep a little more of the top, where faces usually are.
    const dy = dh > h ? (h - dh) * 0.4 : (h - dh) / 2;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(p.img, x + (w - dw) / 2, y + dy, dw, dh);
    ctx.restore();
  });
}

async function make() {
  if (picks.length !== 2) return;
  const c = document.createElement('canvas'); c.width = PRINT.w; c.height = PRINT.h;
  drawPrint(c);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  if (made) URL.revokeObjectURL(made.url);
  made = { blob, url: URL.createObjectURL(blob) };
  $('#ready-img').src = made.url;
  $('#save-link').href = made.url;
  $('#ready-text').textContent = canShareFiles()
    ? 'Tap Print, choose Print in the menu, then pick the Canon SELPHY. You need to be on the house Wi-Fi.'
    : 'Tap Print and pick the Canon SELPHY. Paper size: Postcard (4 \u00d7 6).';
  show('ready');
}

// ---------- Wiring ----------
document.addEventListener('click', async (e) => {
  const go = e.target.closest('[data-go]');
  if (go && !go.disabled) { show(go.dataset.go); return; }
  const act = e.target.closest('[data-act]');
  if (!act || act.disabled) return;
  const a = act.dataset.act;
  if (a === 'make') make();
  if (a === 'print' && made) {
    const r = await printBlob(made.blob, 'phran-clan-hunt.jpg');
    if (r === 'failed') toast('Printing isn\u2019t available here. Save the image and print it from Photos.', 4000);
  }
  if (a === 'dialog' && made) printDialog(made.blob);
  if (a === 'reset') {
    const ok = await confirmReset(act);
    if (!ok) return;
    await clearAll();
    photos.forEach((p, i) => { if (p) URL.revokeObjectURL(p.url); photos[i] = null; });
    picks = []; renderList(); toast('Cleared. Good luck!');
  }
});
// A second tap confirms, since confirm() dialogs are easy to hit by accident.
function confirmReset(btn) {
  if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = 'Start over'; return Promise.resolve(true); }
  btn.dataset.armed = '1'; btn.textContent = 'Tap again to clear all 8 photos';
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Start over'; }, 4000);
  return Promise.resolve(false);
}

(async () => {
  for (let i = 0; i < PROMPTS.length; i++) {
    const blob = await load(i);
    if (blob) { try { photos[i] = { blob, ...(await toImage(blob)) }; } catch {} }
  }
  renderList();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
