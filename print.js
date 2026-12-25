// Printing without a server: every device prints its own finished image over AirPrint.
//
// 1. Share sheet (iPhone, iPad): shares the JPEG; the sheet's "Print" opens AirPrint,
//    where you pick the Canon SELPHY. Remembers the printer after the first time.
// 2. Fallback: the browser's print dialog, with the image set to fill a 100 x 148 mm page.

let sheet;
function printSheet() {
  if (sheet) return sheet;
  sheet = document.createElement('div');
  sheet.id = 'print-sheet';
  sheet.innerHTML = '<img alt="">';
  document.body.append(sheet);
  const style = document.createElement('style');
  style.textContent = `
    #print-sheet { display: none; }
    @media print {
      @page { size: 100mm 148mm; margin: 0; }
      html, body { background: #fff !important; height: auto !important; }
      body > *:not(#print-sheet) { display: none !important; }
      #print-sheet { display: block !important; width: 100mm; height: 148mm; overflow: hidden; }
      #print-sheet img { width: 100mm; height: 148mm; object-fit: cover; display: block; }
    }`;
  document.head.append(style);
  return sheet;
}

export function canShareFiles() {
  try {
    const f = new File([new Blob(['x'], { type: 'image/jpeg' })], 'x.jpg', { type: 'image/jpeg' });
    return !!(navigator.canShare && navigator.canShare({ files: [f] }));
  } catch { return false; }
}

// Call straight from a tap: browsers only open the share sheet during a user gesture.
// Returns 'shared', 'cancelled', 'dialog' or 'failed'.
export async function printBlob(blob, name = 'phran-clan-print.jpg') {
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      // NotAllowedError means the tap expired; fall through to the print dialog.
    }
  }
  return printDialog(blob);
}

export async function printDialog(blob) {
  const s = printSheet();
  const img = s.querySelector('img');
  const url = URL.createObjectURL(blob);
  img.src = url;
  try { await img.decode(); } catch {}
  try {
    window.print();
    return 'dialog';
  } catch {
    return 'failed';
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
