// Printing without a server: each device prints its own finished images over AirPrint.
//
// 1. Share sheet (iPhone, iPad): shares the JPEGs; choosing "Print" opens AirPrint, where you
//    pick the Canon SELPHY. iOS remembers the printer after the first time.
// 2. Fallback: the browser's print dialog, with each image filling a 100 x 148 mm page.

export function canShareFiles() {
  try {
    const f = new File([new Blob(['x'], { type: 'image/jpeg' })], 'x.jpg', { type: 'image/jpeg' });
    return !!(navigator.canShare && navigator.canShare({ files: [f] }));
  } catch { return false; }
}

// iPhone and iPad: every browser there uses Safari's engine, which ignores the 100 x 148 mm page size
// and shrinks the print to fit its own margins. Sharing the JPEG and choosing Print prints it as a photo,
// full size on the 4x6 card, so on these devices Print goes through the share sheet first.
export function preferShare() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && canShareFiles();
}

// ---------- Booth printer box (optional) ----------
// An ESP32 on the same Wi-Fi (arduino/selphy_bridge) prints straight to the SELPHY at full size, with no
// print screens. Turn it on for this device by opening the app once with ?printer=photobooth-printer.local
// (and off again with ?printer=off).
const PRINTER_KEY = 'phran-printer';
try {
  const q = new URLSearchParams(location.search).get('printer');
  if (q === 'off') localStorage.removeItem(PRINTER_KEY);
  else if (q) localStorage.setItem(PRINTER_KEY, q.replace(/^https?:\/\//, '').replace(/\/.*$/, ''));
} catch {}
export function boothPrinter() { try { return localStorage.getItem(PRINTER_KEY) || ''; } catch { return ''; } }

// Call straight from the tap (it opens a tab). The box's page takes the JPEGs, sends them on, and closes.
// Resolves 'sent' or 'failed'.
export function sendToBoothPrinter(blobs) {
  const host = boothPrinter();
  if (!host) return Promise.resolve('failed');
  const origin = 'http://' + host;
  let w = null;
  try { w = window.open(origin + '/send', 'phran-printer'); } catch {}
  if (!w) return Promise.resolve('failed');
  return new Promise((resolve) => {
    const done = (r) => { clearTimeout(timer); removeEventListener('message', onMsg); resolve(r); };
    const timer = setTimeout(() => { try { w.close(); } catch {} done('failed'); }, 20000);
    function onMsg(e) {
      if (e.origin !== origin || !e.data) return;
      if (e.data.ready) w.postMessage({ blobs }, origin);
      else if ('ok' in e.data) done(e.data.ok ? 'sent' : 'failed');
    }
    addEventListener('message', onMsg);
  });
}

// Call straight from a tap: browsers only open the share sheet during a user gesture,
// so render the images before the tap. Returns 'shared', 'cancelled', 'dialog' or 'failed'.
export async function printBlobs(blobs, base = 'phran-clan-print') {
  const files = blobs.map((b, i) => new File([b], `${base}${blobs.length > 1 ? '-' + (i + 1) : ''}.jpg`, { type: 'image/jpeg' }));
  if (canShareFiles() && navigator.canShare({ files })) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
    }
  }
  return printDialog(blobs);
}

// AirPrint directly: the finished prints are laid out as 100 x 148 mm pages ahead of time,
// so a tap on Print can open iPadOS's print options at once (the SELPHY is remembered after the first print).
let sheet, sheetUrls = [];
function ensureSheet() {
  if (sheet) return;
  sheet = document.createElement('div');
  sheet.id = 'print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  document.body.append(sheet);
  const style = document.createElement('style');
  style.textContent = `
    #print-sheet { position: fixed; left: -9999px; top: 0; width: 1px; height: 1px; overflow: hidden; }
    @media print {
      @page { size: 100mm 148mm; margin: 0; }
      html, body { background: #fff !important; height: auto !important; overflow: visible !important; margin: 0 !important; }
      body > *:not(#print-sheet) { display: none !important; }
      #print-sheet { position: static; display: block !important; width: auto; height: auto; overflow: visible; }
      #print-sheet img { width: 100mm; height: 148mm; object-fit: cover; display: block; break-after: page; page-break-after: always; }
      #print-sheet img:last-child { break-after: auto; page-break-after: auto; }
    }`;
  document.head.append(style);
}

// Call as soon as the prints are rendered, before the tap.
export function preparePrint(blobs) {
  ensureSheet();
  sheetUrls.forEach((u) => URL.revokeObjectURL(u));
  sheetUrls = blobs.map((b) => URL.createObjectURL(b));
  sheet.innerHTML = '';
  for (const u of sheetUrls) { const img = new Image(); img.src = u; img.alt = ''; img.decoding = 'sync'; sheet.append(img); }
}

// Call straight from the tap. Returns 'dialog' or 'failed'.
export function printPrepared() {
  if (!sheet || !sheet.children.length || typeof window.print !== 'function') return 'failed';
  try { window.print(); return 'dialog'; } catch { return 'failed'; }
}

export async function printDialog(blobs) {
  preparePrint(blobs);
  await Promise.all([...sheet.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  return printPrepared();
}
