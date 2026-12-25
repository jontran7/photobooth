// Parallax doodles: Christmas illustrations drifting right to left behind a screen, at three depths.
// Far ones are small, faint and slow; near ones are big, crisp and fast. Built for the screen's size,
// and rebuilt when it changes. With "reduce motion" on they hold still.
const NAMES = ['christmas-tree', 'ornament', 'stocking', 'gift', 'candy-cane', 'gingerbread-man', 'snowman', 'hot-cocoa', 'wreath', 'festive-camera'];

// a small seeded random, so each screen gets the same layout every time it opens
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function build(layer, seed) {
  const w = layer.clientWidth, h = layer.clientHeight;
  if (!w || !h) return;
  const r = rng(seed);
  const k = Math.max(0.5, Math.min(1.25, w / 834)); // doodle size follows the screen width
  const names = NAMES.slice().sort(() => r() - 0.5);
  const tiers = [
    ['far', 14, 44, 62, 110],
    ['mid', 10, 76, 110, 62],
    ['near', 5, 170, 250, 34],
  ];
  const frag = document.createDocumentFragment();
  let i = 0;
  for (const [tier, n, lo, hi, secs] of tiers) {
    for (let j = 0; j < n; j++) {
      const s = Math.round((lo + (hi - lo) * r()) * k);
      const y = Math.round(((j + 0.1 + 0.8 * r()) / n) * (h + s) - s * 0.7);
      const t = secs * (0.85 + 0.3 * r()) * Math.sqrt(w / 834);
      const a = w + 20, b = -s - 20, frac = r();
      const img = document.createElement('img');
      img.className = 'dd ' + tier;
      img.src = 'doodles/' + names[i++ % names.length] + '.svg';
      img.alt = '';
      img.decoding = 'async';
      img.style.cssText = `top:${y}px;width:${s}px;height:${s}px;--a:${a}px;--b:${b}px;--x0:${Math.round(a + (b - a) * frac)}px;` +
        `--t:${t.toFixed(1)}s;--delay:-${(frac * t).toFixed(1)}s;--r:${Math.round(-20 + 40 * r())}deg;` +
        `--spin:${(r() < 0.5 ? -1 : 1) * Math.round(6 + 14 * r())}deg;--bt:${(3 + 3 * r()).toFixed(1)}s;--bob:${Math.round(-10 + 20 * r())}px`;
      frag.appendChild(img);
    }
  }
  layer.replaceChildren(frag);
}

// Put a doodle layer at the back of each of these screens: [[sectionElement, seed], ...]
export function mountDoodles(screens) {
  const seeds = new Map(), sizes = new Map(), timers = new Map();
  // a hidden screen has no size: the observer builds its doodles the first time it shows, and again after a resize
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const layer = e.target, { width, height } = e.contentRect;
      if (!width || !height) continue;
      const key = Math.round(width) + 'x' + Math.round(height);
      if (sizes.get(layer) === key) continue;
      sizes.set(layer, key);
      clearTimeout(timers.get(layer));
      timers.set(layer, setTimeout(() => build(layer, seeds.get(layer)), layer.childElementCount ? 250 : 0));
    }
  });
  for (const [el, seed] of screens) {
    const layer = document.createElement('div');
    layer.className = 'doodles';
    layer.setAttribute('aria-hidden', 'true');
    el.classList.add('doodled');
    el.prepend(layer);
    seeds.set(layer, seed);
    ro.observe(layer);
  }
}

// Small doodle confetti: a few little illustrations sitting still in a screen's side margins, out of the way of
// the photos and words. [[sectionElement, seed], ...]
function buildConfetti(layer, seed) {
  const w = layer.clientWidth, h = layer.clientHeight;
  if (!w || !h) return;
  const r = rng(seed);
  const pad = Math.min(64, Math.max(20, w * 0.077));        // the screen's side padding
  const lo = w > 600 ? 30 : 20, hi = w > 600 ? 44 : 27;
  const n = w > 600 ? 14 : 10;
  const names = NAMES.slice().sort(() => r() - 0.5);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < n; i++) {
    const s = Math.round(lo + (hi - lo) * r());
    const left = i % 2 === 0;
    const slot = Math.floor(i / 2), rows = Math.ceil(n / 2);
    const band = h - (w > 600 ? 150 : 175);   // keep clear of the bar along the bottom
    const y = Math.round(((slot + 0.15 + 0.7 * r()) / rows) * band - s / 2 + (left ? 0 : band / rows / 2));
    const room = Math.max(4, pad - s - 4);    // stay inside the margin, never over the photos or words
    const x = Math.round(left ? -s * 0.15 + room * r() : w - pad + 4 + room * r());
    const img = document.createElement('img');
    img.className = 'cf';
    img.src = 'doodles/' + names[i % names.length] + '.svg';
    img.alt = ''; img.decoding = 'async';
    img.style.cssText = `left:${x}px;top:${Math.min(band - s, Math.max(4, y))}px;width:${s}px;height:${s}px;transform:rotate(${Math.round(-24 + 48 * r())}deg)`;
    frag.appendChild(img);
  }
  layer.replaceChildren(frag);
}
export function mountConfetti(screens) {
  const seeds = new Map(), sizes = new Map();
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const { width, height } = e.contentRect;
      if (!width || !height) continue;
      const key = Math.round(width) + 'x' + Math.round(height);
      if (sizes.get(e.target) === key) continue;
      sizes.set(e.target, key);
      buildConfetti(e.target, seeds.get(e.target));
    }
  });
  for (const [el, seed] of screens) {
    const layer = document.createElement('div');
    layer.className = 'confetti';
    layer.setAttribute('aria-hidden', 'true');
    el.classList.add('doodled');
    el.prepend(layer);
    seeds.set(layer, seed);
    ro.observe(layer);
  }
}
