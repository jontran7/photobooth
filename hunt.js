import { renderPrint } from './render.js';
import { printBlobs, preparePrint, printPrepared } from './print.js';
import { mountPrinting } from './printing.js';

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
const MAX_EDGE = 1800;
const CAM = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg>';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const photos = new Array(N).fill(null); // { blob, url, img }
const P = { fills: [null, null], active: 0, sel: null, blob: null };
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
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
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
$('#plist').innerHTML = PROMPTS.map(([t], i) => `<li class="rise" style="animation-delay:${0.1 + i * 0.06}s"><span class="mono">0${i + 1}</span><span>${esc(t)}</span></li>`).join('');

function renderList() {
  const n = found();
  $('#list-title').textContent = n === N ? 'All eight found!' : 'Find them all';
  $('#count').textContent = `${n} of ${N} found · tap a prompt to take its photo`;
  $('#bar').style.width = (n / N * 100) + '%';
  $('#start-label').textContent = n ? `Keep going · ${n} of ${N}` : 'Start the hunt';
  $('#to-print').disabled = n < 2;
  $('#to-print-label').textContent = n >= 2 ? 'Print your two favourites' : `Find ${2 - n} more to print`;
  $('#hl').innerHTML = PROMPTS.map(([t], i) => {
    const p = photos[i];
    return `<button class="hrow ${p ? 'found' : ''}" data-take="${i}">
      <span class="thumb" style="${p ? `background-image:url('${p.url}')` : ''}">${CAM}</span>
      <span class="tx"><b>${esc(t)}</b><span>${p ? 'found · tap to retake' : 'take photo'}</span></span>
    </button>`;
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
    P.blob = null;
    renderList();
    const n = found();
    toast(n === N ? 'All eight found! Print your two favourites.' : `Got it · ${n} of ${N}`);
  } catch { toast('Couldn’t open that photo. Try another.'); }
});

// ---------- H3: pick two ----------
function nextEmpty(f, from) { for (let k = 1; k <= f.length; k++) { const j = (from + k) % f.length; if (f[j] === null) return j; } return null; }
function setFills(f, active, sel) {
  P.fills = f; P.active = active; P.sel = sel; P.blob = null;
  renderPrintScreen();
}
function tapCell(i) {
  const f = P.fills.slice();
  if (P.sel !== null && P.sel !== i) { const t = f[P.sel]; f[P.sel] = f[i]; f[i] = t; return setFills(f, f.includes(null) ? f.indexOf(null) : null, null); }
  if (P.sel === i) return setFills(f, f.includes(null) ? f.indexOf(null) : null, null);
  if (f[i] === null) return setFills(f, i, null);
  return setFills(f, null, i);
}
function pickPhoto(p) {
  let t = P.sel !== null ? P.sel : P.active;
  if (t === null) t = P.fills.indexOf(null);
  if (t === null || t < 0) { toast('Tap a spot first to replace it'); return; }
  const f = P.fills.slice();
  const was = f.indexOf(p);
  if (was >= 0 && was !== t) f[was] = f[t];
  f[t] = p;
  setFills(f, nextEmpty(f, t), null);
}

function renderPrintScreen() {
  const d = document.getElementById('pcap-date');
  if (d) d.textContent = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  P.fills = P.fills.map((x) => (x !== null && photos[x] ? x : null));
  if (P.active === null && P.sel === null && P.fills.includes(null)) P.active = P.fills.indexOf(null);
  document.querySelectorAll('[data-cell]').forEach((el) => {
    const i = Number(el.dataset.cell), p = P.fills[i];
    el.className = `cell c${i}` + (p !== null ? ' full' : '') + (P.active === i && P.sel === null ? ' active' : '') + (P.sel === i ? ' sel' : '');
    el.style.backgroundImage = p !== null ? `url('${photos[p].url}')` : 'none';
    el.textContent = p !== null ? '' : `+ ${i + 1}`;
    el.setAttribute('aria-label', p !== null ? `Spot ${i + 1}, ${PROMPTS[p][1]}` : `Spot ${i + 1}, empty`);
  });
  const filled = P.fills.filter((x) => x !== null).length;
  let title, hint;
  if (P.sel !== null) { title = `Photo ${P.sel + 1} selected`; hint = 'tap a photo below to replace it, or the other spot to swap'; }
  else if (P.active !== null) { title = `Choose photo ${P.active + 1}`; hint = `${filled} of 2 in · tap one of your hunt photos`; }
  else { title = 'Both photos in'; hint = 'tap a photo to swap or replace it'; }
  $('#h3-title').textContent = title; $('#h3-hint').textContent = hint;
  $('#rm').style.visibility = P.sel !== null ? 'visible' : 'hidden';
  $('#found-label').textContent = `${found()} of ${N} found`;
  $('#tray').innerHTML = PROMPTS.map(([, short], i) => {
    const p = photos[i]; if (!p) return '';
    const at = []; P.fills.forEach((x, j) => { if (x === i) at.push(j + 1); });
    return `<button class="tile" data-tile="${i}" style="background-image:url('${p.url}');opacity:${at.length ? 0.55 : 1}" aria-label="${esc(short)}">
      ${at.length ? `<span class="bd">${at.join(' ')}</span>` : ''}<span class="nm">${esc(short)}</span></button>`;
  }).join('');
  const ready = filled === 2;
  $('#print-label').textContent = ready ? (P.blob ? 'Print 1 sheet' : 'Getting it ready…') : `Fill ${2 - filled} more`;
  $('#print-btn').disabled = !(ready && P.blob);
  if (ready && !P.blob) prerender();
}
let seq = 0;
async function prerender() {
  const s = ++seq;
  const blob = await renderPrint('twoup', P.fills.map((i) => photos[i].img));
  if (s !== seq) return;
  P.blob = blob;
  preparePrint([blob]);
  $('#print-label').textContent = 'Print 1 sheet';
  $('#print-btn').disabled = false;
}

// Print opens AirPrint's print options straight away; if that isn't available, the share menu opens instead.
async function doPrint(viaShare = false) {
  if (!P.blob) return;
  const blob = P.blob;
  let r = viaShare ? 'failed' : printPrepared();
  if (r === 'failed') r = await printBlobs([blob], 'phran-clan-hunt');
  if (r === 'cancelled') return;
  if (r === 'failed') { toast('Printing isn’t available here.'); return; }
  const url = URL.createObjectURL(blob);
  show('printing');
  printing = mountPrinting($('#printing-root'), { urls: [url], homeLabel: 'Back to the hunt', onHome: () => { URL.revokeObjectURL(url); printing = null; show('list'); } });
}

// ---------- Wiring ----------
document.addEventListener('click', async (e) => {
  const tk = e.target.closest('[data-take]'); if (tk) return take(Number(tk.dataset.take));
  const ce = e.target.closest('[data-cell]'); if (ce) return tapCell(Number(ce.dataset.cell));
  const ti = e.target.closest('[data-tile]'); if (ti) return pickPhoto(Number(ti.dataset.tile));
  const go = e.target.closest('[data-go]'); if (go && !go.disabled) { if (printing) { printing.stop(); printing = null; } return show(go.dataset.go); }
  const a = e.target.closest('[data-act]'); if (!a || a.disabled) return;
  if (a.dataset.act === 'print') doPrint();
  if (a.dataset.act === 'remove' && P.sel !== null) { const f = P.fills.slice(); f[P.sel] = null; setFills(f, P.sel, null); }
  if (a.dataset.act === 'reset') {
    if (!a.dataset.armed) {
      a.dataset.armed = '1'; a.textContent = 'Tap again to clear all 8 photos';
      setTimeout(() => { delete a.dataset.armed; a.textContent = 'Start over'; }, 4000);
      return;
    }
    delete a.dataset.armed; a.textContent = 'Start over';
    await clearAll();
    photos.forEach((p, i) => { if (p) URL.revokeObjectURL(p.url); photos[i] = null; });
    P.fills = [null, null]; P.active = 0; P.sel = null; P.blob = null;
    renderList(); toast('Cleared. Good luck!');
  }
});

(async () => {
  for (let i = 0; i < N; i++) { const b = await load(i); if (b) { try { photos[i] = { blob: b, ...(await toImage(b)) }; } catch {} } }
  renderList();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
