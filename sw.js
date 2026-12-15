// 앱 파일을 캐시해 오프라인에서도 열리게 한다. 파일을 바꾸면 CACHE 버전을 올릴 것.
const CACHE_PREFIX = `closet:${self.registration.scope}:`;
const CACHE = `${CACHE_PREFIX}6`;
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/db.js',
  'js/extract.js',
  'js/images.js',
  'js/measures.js',
  'js/recommend.js',
  'js/records.js',
  'js/sizeParser.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
const SHELL_URLS = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // 'closet-v1'은 1차 배포 때의 캐시 이름
      .then((keys) => Promise.all(keys.filter((k) => k === 'closet-v1' || (k.startsWith(CACHE_PREFIX) && k !== CACHE)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 네트워크 우선, 실패하면 캐시 (업데이트가 바로 반영되도록)
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !SHELL_URLS.has(e.request.url)) return;
  e.respondWith(
    fetch(e.request).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(e.request)) ?? Response.error();
    })
  );
});
