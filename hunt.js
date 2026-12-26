import { renderPrint, STICKERS, W, H } from './render.js';
import { printBlobs, preparePrint, printPrepared, boothPrinter, sendToBoothPrinter, phoneShare, canShareFiles } from './print.js';
import { mountPrinting } from './printing.js';
import { mountConfetti } from './doodles.js';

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
const N = PROMPTS.length;
// a doodle for each prompt, shown in its empty photo box until the photo is added
const DOODLE = ['wreath', 'festive-camera', 'hot-cocoa', 'christmas-tree', 'gingerbread-man', 'snowman', 'stocking', 'gift'];
const MAX_EDGE = 1800;
const SAVE_ICON = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>';
const CAM = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg>';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const photos = new Array(N).fill(null); // { blob, url, img }
// H3 prints all eight: four two-photo sheets, photos paired in hunt order (1+2, 3+4, 5+6, 7+8)
const SHEETS = N / 2;
const P = { blobs: null };
let printing = null;

// ---------- Storage: photos stay on this phone ----------
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('phran-hunt', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(mode, fn) {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const tx = d.transaction('photos', mode); const req = fn(tx.objectStore('photos'));
      tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
    });
  } catch { return undefined; }
}
const save = (i, b) => store('readwrite', (s) => s.put(b, i));
const load = (i) => store('readonly', (s) => s.get(i));
const clearAll = () => store('readwrite', (s) => s.clear());

// ---------- Helpers ----------
let enterTimer;
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
  if (id === 'list') {
    // play the list's entrance each time it opens; drop the class afterwards so a new photo doesn't replay it
    const el = $('#screen-list');
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    clearTimeout(enterTimer); enterTimer = setTimeout(() => el.classList.remove('enter'), 1200);
  }
  if (id === 'print') renderPrintScreen();
}
let tt;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms); }
async function toImage(blob) { const url = URL.createObjectURL(blob); const img = new Image(); img.src = url; await img.decode(); return { img, url }; }
async function shrink(file) {
  const { img, url } = await toImage(file);
  const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
}
const found = () => photos.filter(Boolean).length;

// ---------- H1 + H2 ----------

function renderList() {
  const n = found();
  $('#count').textContent = `${n} of ${N} found · tap a prompt to take its photo`;
  $('#bar').style.width = (n / N * 100) + '%';
  $('#to-print').disabled = n < N;
  $('#to-print-label').textContent = n === N ? 'Review your hunt' : `Find ${N - n} more`;
  $('#hl').innerHTML = PROMPTS.map(([t], i) => {
    const p = photos[i];
    // a found photo gets a Save button on the right (to the camera roll, through the share menu)
    return `<div class="hitem"><button class="hrow ${p ? 'found' : ''}" data-take="${i}" style="--i:${i}">
      <span class="thumb" style="${p ? `background-image:url('${p.url}')` : ''}"><img class="hd" src="doodles/${DOODLE[i]}.svg" alt=""></span>
      <span class="tx"><b>${esc(t)}</b><span>${p ? 'found - tap to redo' : 'add a photo'}</span></span>
    </button>${p ? `<button class="hsave" data-act="save-one" data-i="${i}" aria-label="Save ${esc(t)} to camera roll">${SAVE_ICON}Save</button>` : ''}</div>`;
  }).join('');
}

let target = -1;
function take(i) { target = i; const f = $('#file'); f.value = ''; f.click(); }
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f || target < 0) return;
  const i = target;
  try {
    const blob = await shrink(f);
    await save(i, blob);
    if (photos[i]) URL.revokeObjectURL(photos[i].url);
    photos[i] = { blob, ...(await toImage(blob)) };
    P.blobs = null;
    renderList();
    const n = found();
    lastTaken = i;
    saveBar(n === N ? 'All eight found!' : `Got it · ${n} of ${N}`);
  } catch { toast('Couldn’t open that photo. Try another.'); }
});

// ---------- Save to the camera roll ----------
// A photo taken from the app isn't kept in the camera roll, so it can be saved through the share menu ("Save Image").
let lastTaken = -1, sbTimer;
function saveBar(msg) {
  clearTimeout(tt); $('#toast').classList.remove('show');
  $('#savebar-t').textContent = msg;
  $('#savebar').classList.add('show');
  clearTimeout(sbTimer); sbTimer = setTimeout(() => $('#savebar').classList.remove('show'), 7000);
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function savePhotos(idx) {
  const files = idx.filter((i) => photos[i]).map((i) => new File([photos[i].blob], `phran-hunt-${i + 1}-${slug(PROMPTS[i][0])}.jpg`, { type: 'image/jpeg' }));
  if (!files.length) return;
  if (canShareFiles() && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  // no share menu: download them instead
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
}

// ---------- H3: preview and print all four sheets ----------
const dateText = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
function cellHTML(i, k) {
  const p = photos[i];
  return p
    ? `<div class="cell c${k} full" style="background-image:url('${p.url}')" aria-label="${esc(PROMPTS[i][1])}"></div>`
    : `<div class="cell c${k}">${esc(PROMPTS[i][1])}</div>`;
}
// the Holiday stickers border (print border B), placed as on the print
const STICKER_HTML = STICKERS.twoup.map(([name, x, y, size, deg]) =>
  `<img class="pst" src="doodles/${name}.svg" alt="" style="left:${(x / W * 100).toFixed(2)}%;top:${(y / H * 100).toFixed(2)}%;width:${(size / W * 100).toFixed(2)}%;transform:rotate(${deg}deg)">`).join('');
function renderPrintScreen() {
  const date = esc(dateText());
  $('#sheets').innerHTML = Array.from({ length: SHEETS }, (_, s) =>
    `<div class="pv" aria-label="Sheet ${s + 1} of ${SHEETS}">${cellHTML(2 * s, 0)}${cellHTML(2 * s + 1, 1)}<div class="pcap"><b>A Phran Clan Christmas</b><i>${date}</i></div>${STICKER_HTML}</div>`).join('');
  $('#dots').innerHTML = Array.from({ length: SHEETS }, (_, s) => `<i data-dot="${s}"></i>`).join('');
  $('#sheets').scrollLeft = 0;
  onSheetScroll();
  const n = found(), ready = n === N;
  $('#print-label').textContent = ready ? (P.blobs ? `Print ${SHEETS} sheets` : 'Getting them ready…') : `Find ${N - n} more to print`;
  $('#print-btn').disabled = !(ready && P.blobs);
  $('#save-all').textContent = n === N ? 'Save all 8' : `Save ${n} photo${n === 1 ? '' : 's'}`;
  $('#save-all').disabled = !n;
  if (ready && !P.blobs) prerender();
}
function onSheetScroll() {
  const el = $('#sheets'), first = el.firstElementChild;
  if (!first) return;
  const step = first.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap || 16);
  const k = Math.max(0, Math.min(SHEETS - 1, Math.round(el.scrollLeft / step)));
  $('#sheet-label').textContent = `Sheet ${k + 1} of ${SHEETS}`;
  $('#h3-hint').textContent = `${PROMPTS[2 * k][1]} + ${PROMPTS[2 * k + 1][1]}` + (found() === N ? '' : ` · ${N - found()} still to find`);
  document.querySelectorAll('[data-dot]').forEach((d) => d.classList.toggle('on', Number(d.dataset.dot) === k));
}
$('#sheets').addEventListener('scroll', () => requestAnimationFrame(onSheetScroll), { passive: true });
let seq = 0;
async function prerender() {
  const s = ++seq;
  const blobs = [];
  for (let k = 0; k < SHEETS; k++) blobs.push(await renderPrint('twoup', [photos[2 * k].img, photos[2 * k + 1].img], { border: 'stickers' }));
  if (s !== seq) return;
  P.blobs = blobs;
  preparePrint(blobs);
  $('#print-label').textContent = `Print ${SHEETS} sheets`;
  $('#print-btn').disabled = false;
}

// Print: on a phone the share menu opens (choose Print, then the SELPHY); elsewhere AirPrint's print options open straight away
// (all four sheets), with the share menu if that isn't available.
async function doPrint(viaShare = false) {
  if (!P.blobs) return;
  const blobs = P.blobs;
  let r;
  if (phoneShare() && !boothPrinter()) {
    // phones: the share menu (choose Print there); opening it has to be the first thing the tap does
    toast('Choose Print, then the SELPHY', 6000);
    r = await printBlobs(blobs, 'phran-clan-hunt');
  } else if (boothPrinter() && !viaShare) {
    // the printer box sends it straight to the SELPHY; if it can't be reached, use the print window
    r = await sendToBoothPrinter(blobs);
    if (r === 'failed') { toast('Couldn’t reach the printer box, opening print options'); r = printPrepared(); }
  } else {
    r = viaShare ? 'failed' : printPrepared();
  }
  if (r === 'failed') r = await printBlobs(blobs, 'phran-clan-hunt');
  if (r === 'cancelled') return;
  if (r === 'failed') { toast('Printing isn’t available here.'); return; }
  const urls = blobs.map((b) => URL.createObjectURL(b));
  show('printing');
  printing = mountPrinting($('#printing-root'), { urls, homeLabel: 'Back to the hunt', onHome: () => { urls.forEach((u) => URL.revokeObjectURL(u)); printing = null; show('list'); } });
}

// ---------- Wiring ----------
document.addEventListener('click', async (e) => {
  const tk = e.target.closest('[data-take]'); if (tk) return take(Number(tk.dataset.take));
  const go = e.target.closest('[data-go]'); if (go && !go.disabled) { if (printing) { printing.stop(); printing = null; } return show(go.dataset.go); }
  const a = e.target.closest('[data-act]'); if (!a || a.disabled) return;
  if (a.dataset.act === 'print') doPrint();
  if (a.dataset.act === 'save-one') savePhotos([Number(a.dataset.i)]);
  if (a.dataset.act === 'save-last') { $('#savebar').classList.remove('show'); savePhotos([lastTaken]); }
  if (a.dataset.act === 'save-all') savePhotos(PROMPTS.map((_, i) => i));
  if (a.dataset.act === 'reset') {
    if (!a.dataset.armed) {
      a.dataset.armed = '1'; a.textContent = 'Tap again to clear all 8 photos';
      setTimeout(() => { delete a.dataset.armed; a.textContent = 'Start over'; }, 4000);
      return;
    }
    delete a.dataset.armed; a.textContent = 'Start over';
    await clearAll();
    photos.forEach((p, i) => { if (p) URL.revokeObjectURL(p.url); photos[i] = null; });
    P.blobs = null;
    renderList(); toast('Cleared. Good luck!');
  }
});

(async () => {
  for (let i = 0; i < N; i++) { const b = await load(i); if (b) { try { photos[i] = { blob: b, ...(await toImage(b)) }; } catch {} } }
  renderList();
  show('list'); // plays the checklist's entrance
})();
// Offline copy. updateViaCache 'none' makes Safari check for a new sw.js on every load instead of
// trusting its own cache; when a newer version takes over, reload once so it shows straight away
// (only from the checklist, so nobody is interrupted mid-print).
if ('serviceWorker' in navigator) {
  const hadOne = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadOne && !reloaded && document.querySelector('#screen-list')?.classList.contains('active')) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}

// a few small doodles in the margins of the checklist and the print preview
mountConfetti([[$('#screen-list'), 23], [$('#screen-print'), 29]]);
