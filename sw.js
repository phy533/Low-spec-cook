/* 저사양 키친 (Low-spec-cook) 오프라인 캐시 서비스 워커 — ALPHA v1.1.1 */
const CACHE = 'lsc-v1.1.1';
const CORE = [
  './',
  './index.html',
  './style.css?v=4',
  './js/recipes.js?v=4',
  './js/audio.js?v=4',
  './js/auth.js?v=4',
  './js/net.js?v=4',
  './js/world.js?v=4',
  './js/game.js?v=4',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // Supabase(계정·클라우드·Realtime) 요청은 캐시하지 않는다
  try {
    const u = new URL(req.url);
    if (u.hostname.endsWith('supabase.co')) return;
  } catch (err) {}
  // 페이지 이동은 네트워크 우선(업데이트 반영), 실패 시 캐시
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }
  // 정적 자산은 캐시 우선 + 백그라운드 갱신 (Three.js CDN 포함)
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
