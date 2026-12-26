// Keeps the app working with no internet once it has been opened (iPad Home Screen app).
// Bump VERSION whenever you change any file, so devices pick up the new copy.
const VERSION = 'phran-2026-69';
const FILES = ['./', 'index.html', 'hunt.html', 'app.js', 'hunt.js', 'print.js', 'printing.js', 'render.js',
  'styles.css', 'favicon.svg', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'doodles.js',
  'doodles/christmas-tree.svg', 'doodles/ornament.svg', 'doodles/stocking.svg', 'doodles/gift.svg', 'doodles/candy-cane.svg',
  'doodles/gingerbread-man.svg', 'doodles/snowman.svg', 'doodles/hot-cocoa.svg', 'doodles/wreath.svg', 'doodles/festive-camera.svg', 'doodles/printer.svg', 'doodles/phone.svg',
  'doodles/print-paper.svg', 'doodles/print-y.svg', 'doodles/print-m.svg', 'doodles/print-c.svg', 'doodles/print-k.svg'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own cache (GitHub Pages lets it keep files for 10 minutes)
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Fonts: saved copy first, so the look holds offline.
  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(VERSION).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (url.origin !== location.origin) return;
  // App files: network first, so updates show up when online; the saved copy when offline.
  // cache: 'no-cache' asks GitHub every time whether a file changed, so Safari can't keep showing an
  // old copy from its own cache for up to 10 minutes (Chrome usually checks again by itself).
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
      const copy = r.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
