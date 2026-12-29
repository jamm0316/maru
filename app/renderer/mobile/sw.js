'use strict';
// 마루 모바일 서비스 워커(docs/specs/mobile.md 1c): 홈 화면 앱의 껍데기를 담아 두고, 맥이 보낸 푸시를 알림으로 띄운다.
// /api/ 는 담지 않는다(대화·열쇠는 늘 맥에서 새로 받는다). 알림 글은 여기서 만든다(푸시에는 종류·작업 이름만 온다).
const SHELL = 'maru-shell-v5';
const FILES = ['/', '/m.js', '/connect.js', '/place.js', '/m.css', '/dogsprites.js', '/dog3d.js', '/maru3d.js', '/dogs/face-golden.png', '/dogs/face-poodle.png', '/dogs/face-maltese.png', '/dogs/face-corgi.png', '/dogs/face-beagle.png', '/bubbles.js', '/greet.js', '/file.js', '/manifest.webmanifest', '/icon-192.png', '/apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// 껍데기: 먼저 맥에서 받고(새 판), 맥이 쉬는 중이면 담아 둔 것을 쓴다
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !FILES.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
const TEXT = {
  ko: { wait: '답이 필요해요', done: '맡긴 일이 끝났어요', waitB: (n) => (n ? '「' + n + '」가 답을 기다려요' : '마루가 답을 기다려요'), doneB: (n) => (n ? '「' + n + '」' : '마루') },
  en: { wait: 'Needs your answer', done: 'Your task is done', waitB: (n) => (n ? '"' + n + '" is waiting for you' : 'Maru is waiting for you'), doneB: (n) => (n ? '"' + n + '"' : 'Maru') },
};
self.addEventListener('push', (e) => {
  let p = {}; try { p = e.data ? e.data.json() : {}; } catch { p = {}; }
  const T = /^ko\b/i.test(self.navigator.language || '') ? TEXT.ko : TEXT.en;
  const k = p.k === 'done' ? 'done' : 'wait'; const n = typeof p.n === 'string' ? p.n.slice(0, 80) : '';
  e.waitUntil(self.registration.showNotification(T[k], { body: k === 'wait' ? T.waitB(n) : T.doneB(n), tag: 'maru-' + (p.ws || k), icon: '/icon-192.png', data: { ws: typeof p.ws === 'string' ? p.ws : '' } }));
});
// 알림을 누르면 열린 화면을 앞으로(없으면 새로) 하고 그 작업으로 간다
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const ws = e.notification.data && /^[A-Za-z0-9_-]{1,64}$/.test(e.notification.data.ws || '') ? e.notification.data.ws : '';
  const url = '/' + (ws ? '#w=' + ws : '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({ go: ws }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
// 브라우저가 구독을 바꾸면(pushsubscriptionchange) 다음에 폰 화면을 열 때 m.js pushState 가 새 구독을 맥에 다시 적는다(서비스 워커에는 열쇠가 없다)
