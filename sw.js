// Network first: siempre se intenta la red; la caché solo responde si la red falla o tarda.
const CACHE = 'bottle-game-v2';
const TIMEOUT = 4000;
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/camera.js', 'js/game.js', 'js/outline.js', 'js/vision.js', 'js/voice.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('bottle-game-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  const network = (async () => {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
    return response;
  })();
  // La actualización de la caché termina aunque ya se haya respondido desde ella.
  event.waitUntil(network.catch(() => {}));

  event.respondWith((async () => {
    const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT));
    const response = await Promise.race([network.catch(() => null), timeout]);
    if (response) return response;
    const cached = await caches.match(request, { ignoreSearch: true });
    return cached ?? network;
  })());
});
