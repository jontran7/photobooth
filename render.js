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

// Caption under the photos: the day it's printed, or the holiday tag
export const CAPTIONS = { date: 'Date', tag: 'Holiday tag' };
export const TAG = 'A Phran Clan Christmas 2026';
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

  // Four photos down a 2 x 6 strip, printed twice side by side, to cut apart: 63 px (0.21 in) above the
  // photos and ~54 px (0.18 in) under the date, the only caption (the day it's printed). The photos are
  // PHOTO_RATIO and evenly spaced, with the same gap between them and before the date (~0.25 in).
  strip: { need: 4, draw(ctx, p, { caption = 'date', border = 'none' } = {}) {
    const half = W / 2, sx = 52, pw = half - 2 * sx, ph = pw / PHOTO_RATIO, top = 63;
    const dateBase = H - 54, capTop = dateBase - 15.3; // date cap height ~15.3 px
    const g = (capTop - top - 4 * ph) / 4;
    for (const ox of [0, half]) {
      // the top photo sits 12 px (0.04 in) higher than the even spacing
      p.forEach((img, i) => cover(ctx, img, ox + sx, top + i * (ph + g) - (i === 0 ? 12 : 0), pw, ph, 0.45));
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      if (caption === 'tag') {
        // the tag sits centred on the date's line, as big as fits (36 px, smaller if it would run into the
        // gingerbread sticker at the bottom right)
        const maxW = border === 'stickers' ? 452 - sx - 14 : pw;
        let size = 36;
        do { ctx.font = `300 ${size}px ${SANS}`; } while (ctx.measureText(TAG).width > maxW && --size > 20);
        ctx.fillStyle = INK;
        ctx.fillText(TAG, ox + sx, dateBase - 15.3 / 2 + size * 0.727 / 2);
      } else {
        ctx.fillStyle = MUTED; ctx.font = `400 21px ${MONO}`;
        ctx.fillText(dateText(), ox + sx, dateBase);
      }
    }
    // light grey dotted line down the middle: cut here to get two strips
    ctx.save();
    ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.setLineDash([0.1, 14]);
    ctx.beginPath(); ctx.moveTo(half, 8); ctx.lineTo(half, H - 8); ctx.stroke();
    ctx.restore();
  } },

  // Two photos with the date (the day it's printed) under them. 63 px (0.21 in) of white at the sides.
  // Down the sheet the white is split evenly: the same gap (~74.4 px, 0.25 in) above the top photo,
  // between the photos, before the date and below it. The photos are 1055 x 712 (PHOTO_RATIO), the shape
  // of the viewfinder.
  twoup: { need: 2, draw(ctx, p, { caption = 'date', border = 'none' } = {}) {
    const m = 63, pw = W - 2 * m, ph = 712;
    const capH = 26.3, g = (H - 2 * ph - capH) / 4; // date cap height ~26.3 px
    p.forEach((img, i) => cover(ctx, img, m, g + i * (ph + g), pw, ph, 0.45));
    const capTop = g + 2 * ph + 2 * g;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (caption === 'tag') {
      // the holiday tag, centred on the date's line so the photos stay put: 60 px, smaller if it would
      // crowd the cocoa sticker at the bottom left
      const maxW = W - 2 * (border === 'stickers' ? 225 : m);
      let size = 60;
      do { ctx.font = `400 ${size}px ${SANS}`; } while (ctx.measureText(TAG).width > maxW && --size > 30);
      ctx.fillStyle = INK;
      ctx.fillText(TAG, W / 2, capTop + capH / 2 + size * 0.727 / 2);
    } else {
      ctx.fillStyle = MUTED; ctx.font = `400 36px ${MONO}`;
      ctx.fillText(dateText(), W / 2, capTop + capH);
    }
  } },
};

// ---------- Borders ----------
// "Holiday stickers": die-cut doodle stickers (a white edge and a soft shadow) on the photo corners,
// as on the design canvas (Print border B). Positions are in print px: [doodle, left, top, size, degrees].
export const BORDERS = { stickers: 'Holiday stickers', none: 'Plain' };
export const STICKERS = {
  twoup: [['christmas-tree', 17, 34.4, 190, -14], ['gift', 968, 666.4, 180, 12], ['wreath', 19, 778.8, 160, 10],
          ['ornament', 988, 1440.8, 170, -10], ['hot-cocoa', 40, 1590, 132, -8]],
  strip: [0, W / 2].flatMap((ox) => [['snowman', ox + 22, 25, 128, -12], ['stocking', ox + 460, 794, 118, 12],
          ['gingerbread-man', ox + 452, 1628, 96, -8]]),
};
const doodleCache = new Map();
function doodle(name) {
  if (!doodleCache.has(name)) {
    doodleCache.set(name, new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img); img.onerror = () => res(null);
      img.src = 'doodles/' + name + '.svg';
    }));
  }
  return doodleCache.get(name);
}
async function drawSticker(ctx, name, x, y, size, deg) {
  const img = await doodle(name);
  if (!img) return;
  const edge = Math.round(size * 0.035) + 2, pad = edge + 14, n = size + 2 * pad;
  // the doodle, drawn sharp at its print size
  const art = document.createElement('canvas'); art.width = art.height = n;
  art.getContext('2d').drawImage(img, pad, pad, size, size);
  // its outline grown by `edge` px in white: the sticker's die-cut edge
  const cut = document.createElement('canvas'); cut.width = cut.height = n;
  const cc = cut.getContext('2d');
  for (let a = 0; a < 24; a++) cc.drawImage(art, Math.cos(a / 24 * 2 * Math.PI) * edge, Math.sin(a / 24 * 2 * Math.PI) * edge);
  cc.globalCompositeOperation = 'source-in'; cc.fillStyle = '#fff'; cc.fillRect(0, 0, n, n);
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2); ctx.rotate(deg * Math.PI / 180);
  ctx.shadowColor = 'rgba(20,20,30,0.22)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 6;
  ctx.drawImage(cut, -n / 2, -n / 2);
  ctx.shadowColor = 'transparent';
  ctx.drawImage(art, -n / 2, -n / 2);
  ctx.restore();
}

// "Grayscale": the photos (and the caption, already grey) in black and white; the stickers stay in colour.
export const FILTERS = { color: 'Color', gray: 'Grayscale' };
function grayscale(ctx) {
  const d = ctx.getImageData(0, 0, W, H), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const y = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
    p[i] = p[i + 1] = p[i + 2] = y;
  }
  ctx.putImageData(d, 0, 0);
}

export async function renderPrint(layout, photos, { border = 'none', filter = 'color', caption = 'date' } = {}) {
  const { c, ctx } = sheet();
  if (caption === 'tag') { try { await document.fonts.load(`400 60px ${SANS}`, TAG); await document.fonts.load(`300 36px ${SANS}`, TAG); } catch {} }
  LAYOUTS[layout].draw(ctx, photos, { caption, border });
  if (filter === 'gray') grayscale(ctx);
  if (border === 'stickers' && STICKERS[layout]) {
    for (const [name, x, y, size, deg] of STICKERS[layout]) await drawSticker(ctx, name, x, y, size, deg);
  }
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
}
