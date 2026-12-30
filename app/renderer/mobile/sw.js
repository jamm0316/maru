'use strict';
// 마루 모바일 서비스 워커(docs/specs/mobile.md 1c): 홈 화면 앱의 껍데기를 담아 두고, 맥이 보낸 푸시를 알림으로 띄운다.
// /api/ 는 담지 않는다(대화·열쇠는 늘 맥에서 새로 받는다). 알림 글은 여기서 만든다(푸시에는 종류·대화 이름·답 미리 보기가 암호화돼 온다).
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
// 제목은 대화 이름, 본문은 답 미리 보기(R33). iOS 가 제목 아래에 「from 마루」를 붙이므로 이름이 앱 이름과 같으면 제목에 되풀이하지 않는다
const TEXT = {
  ko: { wait: '답이 필요해요', done: '답이 왔어요', waitB: '확인할 것이 있어요. 눌러서 답해 주세요.', doneB: '눌러서 확인해 보세요.' },
  en: { wait: 'Needs your answer', done: 'New reply', waitB: 'I have a question for you. Tap to answer.', doneB: 'Tap to read it.' },
};
function noteText(p, ko) {
  const T = ko ? TEXT.ko : TEXT.en; const k = p.k === 'done' ? 'done' : 'wait';
  const name = typeof p.n === 'string' ? p.n.trim().slice(0, 80) : ''; const n = /^(마루|maru)$/i.test(name) ? '' : name;
  const b = typeof p.b === 'string' ? p.b.trim().slice(0, 400) : '';
  return { title: !n ? T[k] : k === 'wait' ? n + ' · ' + T.wait : n, body: b || (k === 'done' && n ? T.done + '. ' : '') + T[k + 'B'] };
}
self.addEventListener('push', (e) => {
  let p = {}; try { p = (e.data && e.data.json()) || {}; } catch { p = {}; }
  const t = noteText(p, /^ko\b/i.test(self.navigator.language || ''));
  e.waitUntil(self.registration.showNotification(t.title, { body: t.body, tag: 'maru-' + (p.ws || (p.k === 'done' ? 'done' : 'wait')), icon: '/icon-192.png', data: { ws: typeof p.ws === 'string' ? p.ws : '' } }));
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
