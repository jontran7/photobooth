// Draws finished 4x6 prints for the Canon SELPHY CP1500: 1181 x 1748 px (100 x 148 mm at 300 dpi).
// Every print comes out portrait; landscape layouts are drawn sideways onto the portrait sheet.
export const W = 1181, H = 1748;
// Every camera photo has this shape (wide:tall), the same as the photos on the two-photo print.
export const PHOTO_RATIO = 1055 / 712;

const INK = '#121214', MUTED = '#6a6a72';
const SANS = "'Inter', -apple-system, 'Helvetica Neue', sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace";

// Cover-fit an image into a box. ny is where to crop vertically (0 top, 0.5 centre).
function cover(ctx, img, x, y, w, h, ny = 0.5) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) * ny, dw, dh);
  ctx.restore();
}

function sheet() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  return { c, ctx };
}

// Turns the portrait sheet into a landscape drawing surface (1748 wide, 1181 tall).
function sideways(ctx) { ctx.translate(W, 0); ctx.rotate(Math.PI / 2); }

function dateText() {
  return new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export const LAYOUTS = {
  // One photo, as big as the paper allows, with a thin white border.
  single: { need: 1, draw(ctx, [a]) { sideways(ctx); cover(ctx, a, 50, 50, H - 100, W - 100, 0.45); } },

  // Four full 4:3 photos in a 2 x 2 grid, centred on the portrait sheet with even white space above and below.
  grid: { need: 4, draw(ctx, p) {
    const m = 50, g = 28, cw = (W - 2 * m - g) / 2, ch = cw * 0.75;
    const top = (H - (2 * ch + g)) / 2;
    p.forEach((img, i) => cover(ctx, img, m + (i % 2) * (cw + g), top + Math.floor(i / 2) * (ch + g), cw, ch, 0.5));
  } },

  // Four photos down a 2 x 6 strip, printed twice side by side, to cut apart.
  strip: { need: 4, draw(ctx, p) {
    // photos are PHOTO_RATIO, like the camera; the caption stays at the foot of each strip
    const half = W / 2, sx = 52, pw = half - 2 * sx, ph = pw / PHOTO_RATIO, top = 48, g = 18;
    for (const ox of [0, half]) {
      p.forEach((img, i) => cover(ctx, img, ox + sx, top + i * (ph + g), pw, ph, 0.45));
      const ty = H - 186.5;
      const title = 'A Phran Clan Christmas 2026';
      let fs = 40;
      ctx.font = `300 ${fs}px ${SANS}`;
      while (ctx.measureText(title).width > pw && fs > 20) { fs -= 1; ctx.font = `300 ${fs}px ${SANS}`; }
      ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(title, ox + sx, ty + 78);
      ctx.fillStyle = MUTED; ctx.font = `400 22px ${MONO}`;
      ctx.fillText(dateText(), ox + sx, ty + 120);
    }
    // light grey dotted line down the middle: cut here to get two strips
    ctx.save();
    ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.setLineDash([0.1, 14]);
    ctx.beginPath(); ctx.moveTo(half, 8); ctx.lineTo(half, H - 8); ctx.stroke();
    ctx.restore();
  } },

  // Two photos with a caption. 63 px (0.21 in) of white at the sides, above, between the photos,
  // before the caption and below. The photos are 1055 x 712 (PHOTO_RATIO), the shape of the viewfinder.
  twoup: { need: 2, draw(ctx, p) {
    const m = 63, pw = W - 2 * m, ph = 712;
    p.forEach((img, i) => cover(ctx, img, m, m + i * (ph + m), pw, ph, 0.45));
    // caption: title cap height ~34.9 px, 24 px gap (8 px on the 100 px/in board), date cap height ~21.9 px
    const capTop = m + 2 * ph + 2 * m;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK; ctx.font = `300 48px ${SANS}`;
    ctx.fillText('A Phran Clan Christmas', W / 2, capTop + 34.9);
    ctx.fillStyle = MUTED; ctx.font = `400 30px ${MONO}`;
    ctx.fillText(dateText(), W / 2, capTop + 34.9 + 24 + 21.9);
  } },
};

export function renderPrint(layout, photos) {
  const { c, ctx } = sheet();
  LAYOUTS[layout].draw(ctx, photos);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
}
