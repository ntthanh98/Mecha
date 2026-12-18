// @version v2026.12.19-multi-voice | @updated 2026-12-19 01:28+07
// Service Worker cho PWA An AI (tối ưu iPhone & Desktop: luôn ưu tiên bản mới nhất khi có mạng)
const CACHE_NAME = 'an-ai-pwa-v20261219d';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './assets/icon-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/ai-logo.png',
  './assets/dj-player.png',
  './js/config.js',
  './js/sync.js',
  './js/visuals-3d.js',
  './js/audio-speech.js',
  './js/ai-services.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Không can thiệp vào API bên ngoài (Gemini, Supabase, OpenWeatherMap, ElevenLabs, Nominatim...)
  if (url.origin !== self.location.origin) return;

  // Với file ảnh icon: ưu tiên cache để mở app tức thì, vẫn cập nhật ngầm
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const netFetch = fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        }).catch(() => cached);
        return cached || netFetch;
      })
    );
    return;
  }

  // Với HTML / CSS / JS cùng domain: Network-first để không bao giờ bị kẹt cache cũ trên Safari iPhone
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((cached) => cached || caches.match('./index.html')))
  );
});
