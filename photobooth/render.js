// Draws a print (frame, photos, filter, caption) onto a 2D canvas context.
// The same code draws the small live preview (k < 1) and the full-size print (k = 1),
// so what you see is what prints.

import { frameById, fontById, presetById } from './layouts.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Size of a photo inside a slot after rotation, cover-fit and zoom.
export function slotGeometry(photo, rect, k) {
  const sw = rect.w * k;
  const sh = rect.h * k;
  const swap = photo.rot % 180 !== 0;
  const iw = swap ? photo.h : photo.w;
  const ih = swap ? photo.w : photo.h;
  const s = Math.max(sw / iw, sh / ih) * photo.zoom;
  const dw = iw * s;
  const dh = ih * s;
  return { sw, sh, s, maxX: (dw - sw) / 2, maxY: (dh - sh) / 2 };
}

function drawPhoto(ctx, photo, rect, k) {
  const g = slotGeometry(photo, rect, k);
  const cx = (rect.x + rect.w / 2) * k + clamp(photo.ox, -1, 1) * g.maxX;
  const cy = (rect.y + rect.h / 2) * k + clamp(photo.oy, -1, 1) * g.maxY;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x * k, rect.y * k, g.sw, g.sh);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate((photo.rot * Math.PI) / 180);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo.src, (-photo.w * g.s) / 2, (-photo.h * g.s) / 2, photo.w * g.s, photo.h * g.s);
  ctx.restore();
}

// Combined filter settings: preset values merged with the user's sliders.
export function filterParams(state) {
  const p = presetById(state.filter).p;
  const a = state.adj;
  return {
    brightness: (p.brightness || 0) + a.brightness,
    contrast: (p.contrast ?? 1) * a.contrast,
    saturation: (p.saturation ?? 1) * a.saturation,
    warmth: (p.warmth || 0) + a.warmth,
    fade: p.fade || 0,
  };
}

const isIdentity = (f) =>
  f.brightness === 0 && f.contrast === 1 && f.saturation === 1 && f.warmth === 0 && f.fade === 0;

// Per-pixel filter, done by hand so it looks the same in Safari, Chrome and Firefox.
function applyFilter(ctx, x, y, w, h, f) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  // Lookup tables for the per-channel parts (brightness, contrast, warmth, fade).
  const lut = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  const lift = f.fade * 45;
  for (let v = 0; v < 256; v++) {
    let base = ((v / 255 - 0.5) * f.contrast + 0.5 + f.brightness) * 255;
    base = lift + base * (1 - lift / 255);
    lut[0][v] = base + f.warmth * 22;
    lut[1][v] = base + f.warmth * 4;
    lut[2][v] = base - f.warmth * 22;
  }
  const sat = f.saturation;
  const [R, G, B] = lut;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (sat !== 1) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = clamp(l + (r - l) * sat, 0, 255) | 0;
      g = clamp(l + (g - l) * sat, 0, 255) | 0;
      b = clamp(l + (b - l) * sat, 0, 255) | 0;
    }
    d[i] = R[r]; d[i + 1] = G[g]; d[i + 2] = B[b];
  }
  ctx.putImageData(img, x, y);
}

function fitFont(ctx, text, size, maxW, font) {
  let s = size;
  ctx.font = `${font.weight} ${s}px ${font.css}`;
  while (s > 8 && ctx.measureText(text).width > maxW) {
    s *= 0.92;
    ctx.font = `${font.weight} ${s}px ${font.css}`;
  }
  return s;
}

function drawCaption(ctx, layout, state, frame, k) {
  const c = layout.caption;
  if (!c) return;
  const font = fontById(state.font);
  const main = state.caption.trim();
  const date = state.showDate
    ? new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    : '';
  if (!main && !date) return;
  const cx = (c.x + c.w / 2) * k;
  const maxW = c.w * k * 0.92;
  const bandH = c.h * k;
  ctx.fillStyle = frame.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Cap text height so tall caption bands (Instant layout) don't get huge type.
  const unit = Math.min(bandH, 260 * k);
  if (main && date) {
    const ms = fitFont(ctx, main, unit * 0.42, maxW, font);
    const ds = Math.min(ms * 0.55, unit * 0.22);
    const gap = ms * 0.25;
    const total = ms + gap + ds;
    const top = c.y * k + (bandH - total) / 2;
    ctx.font = `${font.weight} ${ms}px ${font.css}`;
    ctx.fillText(main, cx, top + ms / 2);
    ctx.globalAlpha = 0.75;
    fitFont(ctx, date, ds, maxW, font);
    ctx.fillText(date, cx, top + ms + gap + ds / 2);
    ctx.globalAlpha = 1;
  } else {
    const text = main || date;
    fitFont(ctx, text, unit * (main ? 0.42 : 0.3), maxW, font);
    if (!main) ctx.globalAlpha = 0.8;
    ctx.fillText(text, cx, (c.y + c.h / 2) * k);
    ctx.globalAlpha = 1;
  }
}

function drawEmptySlot(ctx, rect, k, frame) {
  const x = rect.x * k, y = rect.y * k, w = rect.w * k, h = rect.h * k;
  ctx.fillStyle = frame.id === 'black' ? '#2a2a2a' : 'rgba(0,0,0,0.07)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = frame.id === 'black' ? '#555' : 'rgba(0,0,0,0.25)';
  ctx.setLineDash([10 * Math.max(k, 0.3), 8 * Math.max(k, 0.3)]);
  ctx.lineWidth = Math.max(1, 3 * k);
  ctx.strokeRect(x + ctx.lineWidth, y + ctx.lineWidth, w - 2 * ctx.lineWidth, h - 2 * ctx.lineWidth);
  ctx.setLineDash([]);
  const s = Math.min(w, h) * 0.16;
  ctx.strokeStyle = frame.id === 'black' ? '#888' : 'rgba(0,0,0,0.4)';
  ctx.lineWidth = Math.max(1.5, s * 0.1);
  ctx.beginPath();
  ctx.moveTo(x + w / 2 - s / 2, y + h / 2); ctx.lineTo(x + w / 2 + s / 2, y + h / 2);
  ctx.moveTo(x + w / 2, y + h / 2 - s / 2); ctx.lineTo(x + w / 2, y + h / 2 + s / 2);
  ctx.stroke();
}

/**
 * Render the whole print.
 * opts.k: scale from print pixels to canvas pixels
 * opts.preview: draw empty-slot placeholders and the selected-slot outline
 */
export function renderPrint(ctx, layout, state, opts) {
  const k = opts.k;
  const frame = frameById(state.frame);
  const W = layout.w * k, H = layout.h * k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = frame.bg;
  ctx.fillRect(0, 0, W, H);

  const f = filterParams(state);
  layout.slots.forEach((rect, i) => {
    const photo = state.photos[i];
    if (photo) {
      drawPhoto(ctx, photo, rect, k);
      if (!isIdentity(f)) applyFilter(ctx, rect.x * k, rect.y * k, rect.w * k, rect.h * k, f);
    } else if (opts.preview) {
      drawEmptySlot(ctx, rect, k, frame);
    }
  });
  drawCaption(ctx, layout, state, frame, k);

  if (layout.repeat) {
    const r = layout.repeat.src;
    ctx.drawImage(ctx.canvas, r.x * k, r.y * k, r.w * k, r.h * k,
      (r.x + layout.repeat.dx) * k, r.y * k, r.w * k, r.h * k);
  }
  if (layout.cutGuideX) {
    // Small tick marks at top and bottom showing where to cut the two strips apart.
    const x = layout.cutGuideX * k;
    ctx.strokeStyle = frame.id === 'black' ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.3)';
    ctx.lineWidth = Math.max(1, 2 * k);
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x, 22 * k);
    ctx.moveTo(x, H - 22 * k); ctx.lineTo(x, H);
    ctx.stroke();
  }

  if (opts.preview && opts.selected >= 0 && layout.slots[opts.selected]) {
    const r = layout.slots[opts.selected];
    const copies = layout.repeat ? [0, layout.repeat.dx] : [0];
    ctx.strokeStyle = '#ff5a36';
    ctx.lineWidth = Math.max(2, 6 * k);
    for (const dx of copies) {
      ctx.strokeRect((r.x + dx) * k, r.y * k, r.w * k, r.h * k);
    }
  }
}

// Which slot (if any) is under a point given in print pixels.
export function hitSlot(layout, u, v) {
  const offsets = layout.repeat ? [0, layout.repeat.dx] : [0];
  for (const dx of offsets) {
    const i = layout.slots.findIndex((r) => u - dx >= r.x && u - dx <= r.x + r.w && v >= r.y && v <= r.y + r.h);
    if (i >= 0) return i;
  }
  return -1;
}
