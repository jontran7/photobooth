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

let sheet;
export async function printDialog(blobs) {
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'print-sheet';
    document.body.append(sheet);
    const style = document.createElement('style');
    style.textContent = `
      #print-sheet { display: none; }
      @media print {
        @page { size: 100mm 148mm; margin: 0; }
        html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
        body > *:not(#print-sheet) { display: none !important; }
        #print-sheet { display: block !important; }
        #print-sheet img { width: 100mm; height: 148mm; object-fit: cover; display: block; break-after: page; }
      }`;
    document.head.append(style);
  }
  sheet.innerHTML = '';
  const urls = blobs.map((b) => URL.createObjectURL(b));
  for (const u of urls) { const img = new Image(); img.src = u; img.alt = ''; sheet.append(img); try { await img.decode(); } catch {} }
  setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 120000);
  try { window.print(); return 'dialog'; } catch { return 'failed'; }
}
