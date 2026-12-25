// Print layouts for the Canon SELPHY CP1500 postcard size (100 x 148 mm, ~4x6 in).
// All coordinates are print pixels at 300 dpi: 1200 x 1800 portrait or 1800 x 1200 landscape.

export const LAYOUTS = [
  {
    // Matches the SELPHY 2-up template: two 4:3 photos, even 75 px white border, 40 px gap.
    // Drawn at the SELPHY's own postcard size, 1181 x 1748 px.
    id: 'twoup',
    name: '2-up',
    hint: '2 photos, one above the other',
    w: 1181, h: 1748,
    slots: [
      { x: 75, y: 75, w: 1031, h: 779 },
      { x: 75, y: 894, w: 1031, h: 779 },
    ],
    caption: null,
  },
  {
    id: 'classic',
    name: 'Classic',
    hint: '1 photo, caption below',
    w: 1200, h: 1800,
    slots: [{ x: 60, y: 60, w: 1080, h: 1440 }],
    caption: { x: 60, y: 1500, w: 1080, h: 240 },
  },
  {
    id: 'instant',
    name: 'Instant',
    hint: '1 square photo, wide caption',
    w: 1200, h: 1800,
    slots: [{ x: 70, y: 70, w: 1060, h: 1060 }],
    caption: { x: 70, y: 1160, w: 1060, h: 560 },
  },
  {
    id: 'wide',
    name: 'Wide',
    hint: '1 landscape photo',
    w: 1800, h: 1200,
    slots: [{ x: 60, y: 60, w: 1680, h: 930 }],
    caption: { x: 60, y: 1000, w: 1680, h: 140 },
  },
  {
    id: 'grid',
    name: 'Grid',
    hint: '4 photos',
    w: 1200, h: 1800,
    slots: [
      { x: 50, y: 50, w: 535, h: 700 },
      { x: 615, y: 50, w: 535, h: 700 },
      { x: 50, y: 780, w: 535, h: 700 },
      { x: 615, y: 780, w: 535, h: 700 },
    ],
    caption: { x: 50, y: 1500, w: 1100, h: 250 },
  },
  {
    id: 'strip',
    name: 'Photo strip',
    hint: '4 shots, prints 2 strips to cut',
    w: 1200, h: 1800,
    slots: [
      { x: 40, y: 40, w: 520, h: 380 },
      { x: 40, y: 450, w: 520, h: 380 },
      { x: 40, y: 860, w: 520, h: 380 },
      { x: 40, y: 1270, w: 520, h: 380 },
    ],
    caption: { x: 40, y: 1665, w: 520, h: 105 },
    // The left strip is drawn, then copied to the right half so one print gives two strips.
    repeat: { src: { x: 0, y: 0, w: 600, h: 1800 }, dx: 600 },
    cutGuideX: 600,
  },
];

export const FRAMES = [
  { id: 'white', name: 'White', bg: '#ffffff', ink: '#222222' },
  { id: 'black', name: 'Black', bg: '#141414', ink: '#f3f1ec' },
  { id: 'cream', name: 'Cream', bg: '#f3ead8', ink: '#4a3b2a' },
  { id: 'blush', name: 'Blush', bg: '#f5d6da', ink: '#5a2e35' },
  { id: 'sky', name: 'Sky', bg: '#d4e6f4', ink: '#1f3b57' },
  { id: 'sage', name: 'Sage', bg: '#d9e4d3', ink: '#2f4229' },
];

export const FONTS = [
  { id: 'serif', name: 'Serif', css: 'Georgia, "Times New Roman", serif', weight: '400' },
  { id: 'sans', name: 'Sans', css: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif', weight: '600' },
  { id: 'hand', name: 'Hand', css: '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive', weight: '400' },
];

// Filter presets. Sliders on the Filter tab are combined with these.
export const PRESETS = [
  { id: 'original', name: 'Original', p: {} },
  { id: 'vivid', name: 'Vivid', p: { contrast: 1.12, saturation: 1.35 } },
  { id: 'warm', name: 'Warm', p: { warmth: 0.6, saturation: 1.08, brightness: 0.02 } },
  { id: 'cool', name: 'Cool', p: { warmth: -0.6, saturation: 0.95 } },
  { id: 'bw', name: 'B&W', p: { saturation: 0, contrast: 1.15 } },
  { id: 'fade', name: 'Fade', p: { fade: 0.6, contrast: 0.9, saturation: 0.85 } },
];

export const layoutById = (id) => LAYOUTS.find((l) => l.id === id) || LAYOUTS[0];
export const frameById = (id) => FRAMES.find((f) => f.id === id) || FRAMES[0];
export const fontById = (id) => FONTS.find((f) => f.id === id) || FONTS[0];
export const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];
