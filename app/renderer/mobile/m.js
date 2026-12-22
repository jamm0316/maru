'use strict';
// 마루 모바일 화면(폰). 맥 앱의 main/mobile.js 서버에 붙는다. 명세: docs/specs/mobile.md
// 바깥에서 온 글은 textContent 로만 그린다. 열쇠는 이 기기의 localStorage 에만 둔다.
(function () {
const KEY = 'maru.mobile.key';
const $app = document.getElementById('app');
// 화면 글(한국어·영어). 폰 언어가 한국어면 한국어, 아니면 영어
const STR = {
  ko: { offAt: '맥이 쉬는 중 · 마지막 {t}', waitN: '답을 기다리는 일이 {n}개', offPill: '맥이 깨면 바로 이어져요. 쓰던 글은 남겨 둘게요.', need: '답이 필요해요', waitsFor: '「{n}」가 답을 기다려요', answer: '답하기', empty: '아직 대화가 없어요.', memo: '메모 남기기', say: '마루에게 말하기', busyN: '{n}개 일하는 중', idle: '쉬는 중', work: '작업', doing: '하는 중', other: '그 밖', ended: '끝남', child: '하위 세션', maru: '마루', noWork: '열린 작업이 없어요.', askMac: '이 질문은 맥에서 답해 주세요', reading: '질문을 읽는 중이에요', readingNote: '맥 화면에 질문이 보이면 여기에도 나와요. 폴더 사용 허락은 맥에서 확인해 주세요.', allow: '이 일을 허락할까요?', pickNote: '고른 답만 맥으로 보내요. 마루가 대신 고르지 않아요.', macOff: '맥이 쉬는 중이에요', macOn: '맥과 연결됨', unpair: '이 폰 연결 끊기', unpairQ: '이 폰의 연결을 끊을까요? 다시 쓰려면 맥에서 QR 을 찍어야 해요.', pairing: '맥과 연결하는 중', pairingP: '맥의 마루 화면에서\n「연결」을 눌러 주세요.', pairFail: '연결하지 못했어요', pairFailP: '맥의 마루에서 「폰 연결」을 눌러 새 QR 을 찍어 주세요.', pairQ: '이 폰을 마루에 연결할까요?', pairGo: '연결하기', pairNeed: '마루와 연결해 주세요', pairNeedP: '맥의 마루에서 「폰 연결」을 누르고, 나오는 QR 을 이 폰 카메라로 찍어 주세요.', cantSend: '지금은 보낼 수 없어요. 잠시 뒤에 다시 보내 주세요.', lost: '연결이 끊겼어요.', sendFail: '보내지 못했어요.', changed: '질문이 바뀌었어요. 다시 확인해 주세요.', answerFail: '답을 보내지 못했어요.', notiOn: '알림 받기', notiOff: '알림 끄기', notiOnNow: '답이 필요할 때 이 폰에 알려 드려요.', notiInstall: '알림을 받으려면 공유 단추에서 「홈 화면에 추가」를 누르고, 홈 화면의 마루로 열어 주세요.', notiDenied: '알림이 꺼져 있어요. 폰 설정의 알림에서 마루를 켜 주세요.', notiFail: '알림을 켜지 못했어요.', notiNone: '이 브라우저는 알림을 받을 수 없어요.' },
  en: { offAt: 'Mac is resting · last {t}', waitN: '{n} waiting for your answer', offPill: 'This picks up as soon as your Mac wakes. Your draft stays here.', need: 'Needs your answer', waitsFor: '"{n}" is waiting for you', answer: 'Answer', empty: 'No messages yet.', memo: 'Leave a note', say: 'Message Maru', busyN: '{n} working', idle: 'Resting', work: 'Work', doing: 'In progress', other: 'Other', ended: 'Done', child: 'Sub-session', maru: 'Maru', noWork: 'No open work.', askMac: 'Please answer this one on your Mac', reading: 'Reading the question', readingNote: 'When the question shows on your Mac, it shows here too. Folder access is confirmed on the Mac.', allow: 'Allow this?', pickNote: 'Only the answer you pick goes to your Mac. Maru never picks for you.', macOff: 'Your Mac is resting', macOn: 'Connected to your Mac', unpair: 'Disconnect this phone', unpairQ: 'Disconnect this phone? To use it again, scan the QR on your Mac.', pairing: 'Connecting to your Mac', pairingP: 'Click Connect\nin Maru on your Mac.', pairFail: 'Could not connect', pairFailP: 'Open Connect phone in Maru on your Mac and scan the new QR.', pairQ: 'Connect this phone to Maru?', pairGo: 'Connect', pairNeed: 'Connect to Maru', pairNeedP: 'Open Connect phone in Maru on your Mac, then scan the QR with this phone\'s camera.', cantSend: 'Can\'t send right now. Please try again in a moment.', lost: 'Disconnected.', sendFail: 'Could not send.', changed: 'The question changed. Please check again.', answerFail: 'Could not send your answer.', notiOn: 'Get notifications', notiOff: 'Turn off notifications', notiOnNow: 'This phone will be notified when Maru needs your answer.', notiInstall: 'To get notifications, tap Share, choose Add to Home Screen, then open Maru from your Home Screen.', notiDenied: 'Notifications are off. Turn them on for Maru in your phone settings.', notiFail: 'Could not turn on notifications.', notiNone: 'This browser can\'t receive notifications.' },
};
const LANG = /^ko\b/i.test(navigator.language || '') ? 'ko' : 'en';
document.documentElement.lang = LANG;
function T(k, p) { let s = (STR[LANG][k] !== undefined ? STR[LANG][k] : STR.ko[k]) || k; if (p) for (const x in p) s = s.split('{' + x + '}').join(String(p[x])); return s; }
const st = { pushOn: false, key: localStorage.getItem(KEY) || '', list: [], active: null, cur: null, talk: [], perm: null, sheet: null, off: false, offAt: 0, draft: '', busy: false };

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function svg(d) { const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); for (const x of d) { const p = document.createElementNS(NS, x[0]); for (const k in x[1]) p.setAttribute(k, x[1][k]); s.appendChild(p); } return s; }
function dog(pose, scale) {
  const D = globalThis.MaruDogSprites; const c = document.createElement('canvas');
  c.width = D.W; c.height = D.H; c.className = 'dogc'; c.style.width = D.W * scale + 'px'; c.style.height = D.H * scale + 'px';
  try { const col = getComputedStyle(document.documentElement).getPropertyValue(st.off ? '--dogoff' : '--gold').trim() || 'gray'; D.paint(c.getContext('2d'), 'golden', pose, () => col); /* 시안대로 한 색(금색, 쉬는 중엔 회색) */ } catch { /* 그림 실패: 빈 칸 */ }
  return c;
}
function toast(t) { const x = el('div', 'toast', t); $app.appendChild(x); setTimeout(() => x.remove(), 2600); }
const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// ---- 서버 ----
async function call(name, ...args) {
  const r = await fetch('/api/call', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + st.key }, body: JSON.stringify({ name, args }) });
  if (r.status === 401) { forget(); throw new Error('key'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || 'error');
  return j.value;
}
function forget() { localStorage.removeItem(KEY); st.key = ''; render(); }
async function stream() {
  for (let wait = 1000; st.key; wait = Math.min(wait * 2, 30000)) {
    try {
      const r = await fetch('/api/events', { headers: { Authorization: 'Bearer ' + st.key } });
      if (r.status === 401) { forget(); return; }
      if (!r.ok || !r.body) throw new Error('events');
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      if (st.off) { st.off = false; await refresh(); }
      wait = 1000;
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { onEvent(JSON.parse(line)); } catch { /* 깨진 줄 */ } }
      }
    } catch { /* 끊김 */ }
    // 맥이 쉬는 중(R11): 마지막 화면을 흐리게, 입력은 막는다. 쓰던 글은 그대로 둔다
    if (!st.off) { st.off = true; st.offAt = Date.now(); render(); }
    await new Promise((r) => setTimeout(r, wait));
  }
}
let reloadT = 0;
function onEvent(ev) {
  if (ev.ch === 'ws:changed') { clearTimeout(reloadT); reloadT = setTimeout(refresh, 300); }
  else if (ev.ch === 'surf:changed' && ev.args[0] === st.cur) { clearTimeout(reloadT); reloadT = setTimeout(loadTalk, 200); }
  else if (ev.ch === 'notice:toast' && ev.args[0]) { const n = ev.args[0]; toast((n.name ? n.name + ' · ' : '') + (n.l1 || '')); refresh(); }
}

// ---- 데이터 ----
const lead = () => st.list.find((w) => w.depth === 0 && !w.done) || st.list[0] || null;
const waiting = () => st.list.filter((w) => w.state === 'waiting');
async function refresh() {
  try { const v = await call('mobile:ws-list'); st.list = v.list; st.active = v.active; } catch { return; }
  if (!st.cur || !st.list.some((w) => w.id === st.cur)) st.cur = lead() ? lead().id : null;
  await loadTalk();
}
async function loadTalk() {
  if (!st.cur) { st.talk = []; render(); return; }
  try { const v = await call('talk:get', { id: st.cur, key: '' }); st.talk = v && Array.isArray(v.items) ? v.items : []; } catch { /* 그대로 둔다 */ }
  render();
}
// 맥이 지금 보고 있는 작업 공간에서만 보내고 답할 수 있다. 다르면 먼저 그 작업 공간을 연다
async function focus(id) { if (st.active !== id) { await call('ws:activate', id); st.active = id; } }
async function sendText(text) {
  const id = st.cur; if (!id || st.busy) return;
  st.busy = true;
  try { await focus(id); const r = await call('read:send', { id, text }); if (r && r.ok === false) toast(T('cantSend')); else { st.draft = ''; await loadTalk(); } }
  catch (e) { toast(e.message === 'key' ? T('lost') : T('sendFail')); }
  finally { st.busy = false; render(); }
}
async function openAsk(w) {
  st.cur = w.id; st.perm = null; st.sheet = 'ask'; render();
  st.permTry = 0;
  try { await focus(w.id); } catch { /* 아래에서 다시 읽는다 */ }
  // 맥 화면이 막 바뀌었으면 질문이 아직 안 그려졌을 수 있다: 몇 번 더 읽고, 끝내 못 읽으면 맥에서 확인해 달라고 한다
  for (let i = 0; i < 5 && st.sheet === 'ask' && st.cur === w.id; i++) {
    try { st.perm = await call('mobile:perm', w.id); } catch { st.perm = null; }
    if (st.perm) break;
    st.permTry = i + 1; render(); await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  await loadTalk();
}
async function pick(i) {
  const p = st.perm; if (!p) return;
  try { const r = await call('read:perm-pick', st.cur, i, p.sig); if (r && r.ok === false) toast(T('changed')); }
  catch { toast(T('answerFail')); }
  st.sheet = null; st.perm = null; refresh();
}

// ---- 그리기 ----
function render() {
  $app.textContent = '';
  $app.className = 'app' + (st.off ? ' off' : '');
  if (!st.key) return renderPair();
  const th = el('div', 'th');
  const w = st.list.find((x) => x.id === st.cur);
  const wt = waiting();
  // 머리: 강아지(자세가 상태), 이름, 상태 글, 작업 단추
  const hd = el('div', 'hd top');
  const av = el('button', 'av'); av.appendChild(dog(st.off ? 'sleep0' : wt.length ? 'perk0' : 'sit0', 1)); av.onclick = () => { st.sheet = 'me'; render(); };
  const who = el('div', 'who'); who.appendChild(el('b', '', w && w.depth > 0 ? w.title : T('maru')));
  who.appendChild(el('small', '', st.off ? T('offAt', { t: hm(st.offAt) }) : wt.length ? T('waitN', { n: wt.length }) : busyText()));
  const ic = el('button', 'ic'); ic.appendChild(svg([['rect', { x: 4, y: 4, width: 16, height: 6, rx: 2 }], ['rect', { x: 4, y: 14, width: 16, height: 6, rx: 2 }]])); ic.onclick = () => { st.sheet = 'work'; render(); };
  hd.append(av, who, ic); th.appendChild(hd);
  if (st.off) th.appendChild(el('div', 'pill top', T('offPill')));
  else if (wt.length) {
    const now = el('div', 'now top'); const nc = el('div', 'nc');
    const lab = el('div', 'lab', T('need')); lab.appendChild(el('span', '', '1/' + wt.length)); nc.appendChild(lab);
    nc.appendChild(el('h3', '', T('waitsFor', { n: wt[0].title })));
    const acts = el('div', 'acts'); const b = el('button', 'b pri', T('answer')); b.onclick = () => openAsk(wt[0]); acts.appendChild(b); nc.appendChild(acts);
    now.appendChild(nc); th.appendChild(now);
  }
  const feed = el('div', 'feed');
  if (!st.talk.length) feed.appendChild(el('div', 'empty', T('empty')));
  for (const it of st.talk.slice(-60)) {
    if (it.role === 'user') feed.appendChild(el('div', 'u', String(it.text || '')));
    else if (it.role === 'assistant') {
      const m = el('div', 'm');
      for (const para of String(it.copy || '').replace(/\*\*|__|`/g, '').split(/\n{2,}/).slice(0, 40)) if (para.trim()) m.appendChild(el('p', '', para.trim()));
      if (m.childNodes.length) feed.appendChild(m);
    }
  }
  th.appendChild(feed); $app.appendChild(th);
  requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
  // 입력창
  $app.appendChild(el('div', 'fade'));
  const cmp = el('div', 'cmp'); const ta = el('textarea'); ta.rows = 1; ta.placeholder = st.off ? T('memo') : T('say'); ta.value = st.draft;
  ta.oninput = () => { st.draft = ta.value; };
  const sendB = el('button', 'send'); sendB.appendChild(svg([['path', { d: 'M12 19V5M6 11l6-6 6 6' }]]));
  sendB.disabled = st.off; sendB.onclick = () => { const t = ta.value.trim(); if (t && !st.off) sendText(t); };
  cmp.append(el('span', 'plus', '+'), ta, sendB); $app.appendChild(cmp);
  if (st.sheet) renderSheet();
}
function busyText() { const n = st.list.filter((w) => w.state === 'busy').length; return n ? T('busyN', { n }) : T('idle'); }
function sheetBox(cls) {
  const sc = el('div', 'scrim'); sc.onclick = () => { st.sheet = null; render(); };
  const sh = el('div', 'sheet' + (cls ? ' ' + cls : '')); sh.appendChild(el('div', 'grab'));
  $app.append(sc, sh); return sh;
}
function renderSheet() {
  if (st.sheet === 'work') {
    const sh = sheetBox('tall'); sh.appendChild(el('div', 'h1', T('work')));
    const groups = [[T('need'), (w) => w.state === 'waiting', 'need'], [T('doing'), (w) => w.state === 'busy', 'run'], [T('other'), (w) => w.state !== 'waiting' && w.state !== 'busy' && !w.done, 'done'], [T('ended'), (w) => w.done, 'done']];
    for (const [name, f, cls] of groups) {
      const xs = st.list.filter(f); if (!xs.length) continue;
      sh.appendChild(el('div', 'sec', name));
      for (const w of xs) {
        const row = el('div', 'row'); row.appendChild(el('i', 'st ' + cls));
        const t = el('div'); t.appendChild(el('b', '', w.title)); t.appendChild(el('small', '', w.depth > 0 ? T('child') : T('maru'))); row.appendChild(t);
        row.onclick = () => { if (w.state === 'waiting') openAsk(w); else { st.cur = w.id; st.sheet = null; loadTalk(); } };
        sh.appendChild(row);
      }
    }
    if (!st.list.length) sh.appendChild(el('div', 'empty', T('noWork')));
  } else if (st.sheet === 'ask') {
    const sh = sheetBox(); const w = st.list.find((x) => x.id === st.cur);
    if (w) sh.appendChild(el('span', 'chip', w.title));
    const p = st.perm;
    if (!p) { sh.appendChild(el('h2', '', st.permTry >= 5 ? T('askMac') : T('reading'))); sh.appendChild(el('div', 'note', T('readingNote'))); return; }
    sh.appendChild(el('h2', '', p.q || p.title || T('allow')));
    const body = [p.title].concat(Array.isArray(p.desc) ? p.desc : [], Array.isArray(p.body) ? p.body : []).filter(Boolean).join('\n');
    if (body) sh.appendChild(el('div', 'pbody', body));
    (p.opts || []).forEach((o, i) => {
      const b = el('button', 'opt' + (i === 0 ? ' pri' : o.kind === 'no' ? ' neg' : ''), (o.lines || []).join(' ').replace(/^\s*\d+\.\s*/, ''));
      b.onclick = () => pick(i); sh.appendChild(b);
    });
    sh.appendChild(el('div', 'note', T('pickNote')));
  } else if (st.sheet === 'me') {
    const sh = sheetBox('me'); const big = el('div', 'big'); big.appendChild(dog('sit0', 2)); sh.appendChild(big);
    sh.appendChild(el('div', 'h1', T('maru')));
    sh.appendChild(el('div', 'sub', st.off ? T('macOff') : T('macOn')));
    const out = el('button', 'opt neg', T('unpair')); out.onclick = async () => { if (!confirm(T('unpairQ'))) return; try { await call('mobile:forget-me'); } catch { /* 맥이 꺼져 있으면 폰에서만 지운다 */ } forget(); };
    renderNoti(sh);
    sh.appendChild(out);
  }
}
// ---- 알림(웹 푸시, 1c). iOS 는 홈 화면에 추가한 앱에서만, 사용자가 단추를 눌렀을 때만 허락을 묻는다 ----
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const pushable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function renderNoti(sh) {
  const note = el('div', 'note');
  if (!pushable()) { note.textContent = /iPhone|iPad/.test(navigator.userAgent) && !standalone() ? T('notiInstall') : T('notiNone'); sh.appendChild(note); return; }
  if (Notification.permission === 'denied') { note.textContent = T('notiDenied'); sh.appendChild(note); return; }
  const b = el('button', 'opt', st.pushOn ? T('notiOff') : T('notiOn'));
  b.onclick = async () => { b.disabled = true; try { if (st.pushOn) await pushOff(); else await pushOn(); } finally { render(); } };
  sh.appendChild(b);
  if (st.pushOn) { note.textContent = T('notiOnNow'); sh.appendChild(note); }
}
const keyBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function pushOn() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') { toast(T('notiDenied')); return; }
    const reg = await swReady();
    const k = await call('mobile:push-key');
    let sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k) });
    st.pushOn = (await call('mobile:push-sub', sub.toJSON())) === true;
    if (!st.pushOn) throw new Error('sub');
  } catch { toast(T('notiFail')); }
}
async function pushOff() {
  try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* 이미 없음 */ }
  try { await call('mobile:push-sub', null); } catch { /* 맥이 쉬는 중: 다음에 맥이 끝난 구독을 지운다 */ }
  st.pushOn = false;
}
async function pushState() {
  if (!pushable() || Notification.permission !== 'granted') return;
  // 맥이 끝난 구독을 지웠을 수 있으니, 이 폰의 구독을 열 때마다 다시 적는다
  try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); st.pushOn = !!sub && (await call('mobile:push-sub', sub.toJSON())) === true; } catch { st.pushOn = false; }
}
// 서비스 워커 등록이 실패하면 ready 가 끝나지 않는다: 8초 뒤에는 포기한다
function swReady() { return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('sw')), 8000))]); }
// 알림을 눌러 열면 그 작업으로 간다(#w=작업 id)
function goHash() {
  const m = /^#w=([A-Za-z0-9_-]{1,64})$/.exec(location.hash); if (!m || !st.key) return;
  st.cur = m[1]; history.replaceState(null, '', '/'); loadTalk();
}
// 짝짓기 화면: 맥의 QR 로 연 주소(#p=코드)를 쓴다. 맥에서 「연결」을 누를 때까지 기다린다
function renderPair(state) {
  const box = el('div', 'pair'); const big = el('div', 'big'); big.appendChild(dog('sit0', 3)); box.appendChild(big);
  const code = (/^#p=([A-Za-z0-9_-]{22,64})$/.exec(location.hash) || [])[1];
  if (state === 'wait') { box.appendChild(el('h1', '', T('pairing'))); box.appendChild(el('p', '', T('pairingP'))); const d = el('div', 'dots'); d.append(el('i'), el('i'), el('i')); box.appendChild(d); }
  else if (state === 'fail') { box.appendChild(el('h1', '', T('pairFail'))); box.appendChild(el('p', '', T('pairFailP'))); }
  else if (code) { box.appendChild(el('h1', '', T('pairQ'))); const b = el('button', 'b pri', T('pairGo')); b.style.marginTop = '24px'; b.onclick = () => doPair(code); box.appendChild(b); }
  else { box.appendChild(el('h1', '', T('pairNeed'))); box.appendChild(el('p', '', T('pairNeedP'))); }
  box.querySelector('p') && (box.querySelector('p').style.whiteSpace = 'pre-line');
  $app.textContent = ''; $app.className = 'app'; $app.appendChild(box);
}
async function doPair(code) {
  renderPair('wait');
  const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'phone';
  try {
    const r = await fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name }) });
    const j = await r.json();
    if (!j.ok || !j.key) throw new Error('pair');
    localStorage.setItem(KEY, j.key); st.key = j.key;
    history.replaceState(null, '', '/');
    start();
  } catch { renderPair('fail'); }
}
function start() { render(); refresh().finally(goHash); stream(); pushState(); }
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* 껍데기 담기 실패: 그냥 웹으로 쓴다 */ });
  navigator.serviceWorker.addEventListener('message', (e) => { const ws = e.data && typeof e.data.go === 'string' ? e.data.go : ''; if (ws && st.key && /^[A-Za-z0-9_-]{1,64}$/.test(ws)) { st.cur = ws; st.sheet = null; loadTalk(); } });
}
if (st.key) start(); else renderPair();
})();
