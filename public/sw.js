const CACHE_NAME = 'lan-file-share-shell-v1.2';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/css/tokens.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/files.css',
  '/css/clips.css',
  '/css/modals.css',
  '/js/main.js',
  '/js/state.js',
  '/js/utils.js',
  '/js/api.js',
  '/js/sse.js',
  '/js/ui/theme.js',
  '/js/ui/toast.js',
  '/js/ui/tabs.js',
  '/js/ui/modals.js',
  '/js/ui/host.js',
  '/js/features/files.js',
  '/js/features/upload.js',
  '/js/features/clips.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/d/') || url.pathname.startsWith('/p/')) {
    return;
  }

  // Network-first for shell files so LAN updates appear immediately, falling back to cache offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
