/* 빈티지 카세트 플레이어 — 앱 셸 5개 파일만 캐시하는 가벼운 서비스워커.
   blob:·외부 요청·비-GET 요청은 건드리지 않는다. */
const CACHE = 'cassette-shell-v3';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return; // blob:, data: 등은 그대로 통과
  if (url.origin !== self.location.origin) return;                    // 외부 요청은 그대로 통과
  if (req.headers.has('range')) return;                               // 미디어 구간 요청은 그대로 통과

  const path = url.pathname;
  const scopePath = new URL(self.registration.scope).pathname;

  // 페이지(내비게이션): network-first → 실패 시 캐시된 index.html
  const isNavigation = req.mode === 'navigate' || path === scopePath || path === scopePath + 'index.html';
  if (isNavigation) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put('./', copy.clone());
            cache.put('./index.html', copy);
          });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./index.html', { ignoreSearch: true });
        });
      })
    );
    return;
  }

  // 셸 파일(manifest·아이콘): stale-while-revalidate
  const shellUrls = SHELL.map(function (u) { return new URL(u, self.registration.scope).href; });
  if (shellUrls.indexOf(url.href) !== -1) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        const fresh = fetch(req).then(function (res) {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        }).catch(function () { return cached; });
        return cached || fresh;
      })
    );
    return;
  }

  // 그 밖의 같은 출처 GET 요청은 브라우저 기본 처리에 맡긴다.
});
