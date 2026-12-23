'use strict';
// 마루 모바일 화면(폰). 맥 앱의 main/mobile.js 서버에 붙는다. 명세: docs/specs/mobile.md
// 바깥에서 온 글은 textContent 로만 그린다. 열쇠는 이 기기의 localStorage 에만 둔다.
(function () {
const KEY = 'maru.mobile.key';
const DRAFT = 'maru.mobile.draft'; // 쓰던 글: 대화마다 따로, 앱을 다시 열어도 남긴다(R11). 이 기기에만 두고, 보내거나 연결을 끊으면 지운다
const CO_ON = 'maru.mobile.coOn'; // 이 폰에 회사 칸이 켜져 있었는지: 맥이 쉬는 중에 열어도 입력창을 보이려고 기억한다
const TICKET = 'maru.mobile.ticket'; const PAIR_WAIT_MS = 10 * 60 * 1000; // 맥의 「연결」을 기다리는 짝짓기 하나
let pairRun = null; // 지금 묻고 있는 짝짓기(그만두면 null)
const BUILD = '1223d'; // 폰에 새 화면이 닿았는지 「설정」 맨 아래에서 본다(화면 파일을 고칠 때 올린다)
const $app = document.getElementById('app');
// 화면 글(한국어·영어). 폰 언어가 한국어면 한국어, 아니면 영어
const STR = {
  ko: { noteWake: '보고가 와서 마루가 확인합니다', noteKid: '하위 세션 보고', noteTask: '백그라운드 작업 알림', noteAgent: '에이전트 보고', offAt: '맥이 쉬는 중 · 마지막 {t}', waitN: '답을 기다리는 일이 {n}개', offPill: '맥이 깨면 바로 이어져요. 쓰던 글은 남겨 둘게요.', need: '답이 필요해요', waitsFor: '「{n}」가 답을 기다려요', answer: '답하기', empty: '아직 대화가 없어요.', memo: '맥이 깨면 보낼 수 있어요', sayChild: '이 작업에 말하기', backLead: '마루로 돌아가기', loading: '대화를 불러오는 중이에요.', emptyOff: '지금은 대화를 불러올 수 없어요. 맥이 깨면 보여 드릴게요.', offNever: '맥이 쉬는 중', more: '모두 보기', lessTx: '접기', say: '마루에게 말하기', busyN: '{n}개 일하는 중', workList: '작업 목록', settings: '설정', working: '마루가 일하는 중',  idle: '쉬는 중', work: '작업', doing: '하는 중', other: '그 밖', ended: '끝남', child: '하위 세션', maru: '마루', noWork: '열린 작업이 없어요.', askMac: '이 질문은 맥에서 답해 주세요', reading: '질문을 읽는 중이에요', readingNote: '맥 화면에 질문이 보이면 여기에도 나와요. 폴더 사용 허락은 맥에서 확인해 주세요.', allow: '이 일을 허락할까요?', pickNote: '고른 답만 맥으로 보내요. 마루가 대신 고르지 않아요.', macOff: '맥이 쉬는 중이에요', macOn: '맥과 연결됨', unpair: '이 폰 연결 끊기', unpairQ: '이 폰의 연결을 끊을까요? 다시 쓰려면 맥에서 QR 을 찍어야 해요.', pairing: '맥과 연결하는 중', pairingP: '맥의 마루 화면에서\n「연결」을 눌러 주세요.', pairFar: '맥에 닿지 못하고 있어요.\n맥과 두 기기의 Tailscale 이 켜져 있는지 봐 주세요.', pairFail: '연결하지 못했어요', pairFailP: '맥의 마루에서 「폰 연결」을 눌러 새 QR 을 찍어 주세요.', pairQ: '이 폰을 마루에 연결할까요?', pairGo: '연결하기', spMe: '개인', spCo: '회사', coOff: '이 폰에는 회사 칸이 꺼져 있어요. 맥의 마루에서 설정의 「폰 연결」을 열고 이 기기의 「회사 칸 보기」를 켜 주세요.', attach: '사진 붙이기', attFail: '사진을 붙이지 못했어요.', attBig: '사진이 너무 커요.', attMax: '사진은 한 번에 4장까지예요.', theme: '화면', thSys: '기기 설정', thDark: '어둡게', thLight: '밝게', unattach: '사진 빼기', pairNeed: '마루와 연결해 주세요', pairNeedP: '맥의 마루에서 「폰 연결」을 누르고, 나오는 QR 을 이 폰 카메라로 찍어 주세요.', pairCodeP: '맥의 마루에서 「폰 연결」을 누르면 QR 아래에 8자리 코드가 나와요. 그 코드를 넣어 주세요.', codePh: '8자리 코드', orCode: '코드로 연결하기', badCode: '코드를 다시 확인해 주세요. 맥에서 「새 QR」을 누르면 새 코드가 나와요.', nextQ: '이어서 말하기', choose: '골라서 답하기', cantSend: '지금은 보낼 수 없어요. 잠시 뒤에 다시 보내 주세요.', lost: '연결이 끊겼어요.', sendFail: '보내지 못했어요.', changed: '질문이 바뀌었어요. 다시 확인해 주세요.', answerFail: '답을 보내지 못했어요.', notiOn: '알림 받기', notiOff: '알림 끄기', notiOnNow: '답이 필요할 때 이 폰에 알려 드려요.', notiInstall: '알림을 받으려면 공유 단추에서 「홈 화면에 추가」를 누르고 홈 화면의 마루로 열어 주세요. 홈 화면 앱은 사파리와 따로라서, 처음 한 번 맥의 8자리 코드로 다시 연결해요.', notiDenied: '알림이 꺼져 있어요. 폰 설정의 알림에서 마루를 켜 주세요.', notiFail: '알림을 켜지 못했어요.', notiNone: '이 브라우저는 알림을 받을 수 없어요.' },
  en: { noteWake: 'A report arrived, Maru is reading it', noteKid: 'Sub-session report', noteTask: 'Background task notice', noteAgent: 'Agent report', offAt: 'Mac is resting · last {t}', waitN: '{n} waiting for your answer', offPill: 'This picks up as soon as your Mac wakes. Your draft stays here.', need: 'Needs your answer', waitsFor: '"{n}" is waiting for you', answer: 'Answer', empty: 'No messages yet.', memo: 'You can send when your Mac wakes', sayChild: 'Message this task', backLead: 'Back to Maru', loading: 'Loading the conversation.', emptyOff: 'The conversation cannot be loaded now. It will show when your Mac wakes.', offNever: 'Mac is resting', more: 'Show all', lessTx: 'Show less', say: 'Message Maru', busyN: '{n} working', workList: 'Work list', settings: 'Settings', working: 'Maru is working',  idle: 'Resting', work: 'Work', doing: 'In progress', other: 'Other', ended: 'Done', child: 'Sub-session', maru: 'Maru', noWork: 'No open work.', askMac: 'Please answer this one on your Mac', reading: 'Reading the question', readingNote: 'When the question shows on your Mac, it shows here too. Folder access is confirmed on the Mac.', allow: 'Allow this?', pickNote: 'Only the answer you pick goes to your Mac. Maru never picks for you.', macOff: 'Your Mac is resting', macOn: 'Connected to your Mac', unpair: 'Disconnect this phone', unpairQ: 'Disconnect this phone? To use it again, scan the QR on your Mac.', pairing: 'Connecting to your Mac', pairingP: 'Click Connect\nin Maru on your Mac.', pairFar: 'Can\'t reach your Mac.\nCheck that the Mac is on and Tailscale is on for both.', pairFail: 'Could not connect', pairFailP: 'Open Connect phone in Maru on your Mac and scan the new QR.', pairQ: 'Connect this phone to Maru?', pairGo: 'Connect', spMe: 'Personal', spCo: 'Company', coOff: 'Company tasks are off on this phone. In Maru on your Mac, open Settings, then Connect phone, and turn on Show company tasks for this device.', attach: 'Attach photo', attFail: 'Could not attach the photo.', attBig: 'The photo is too large.', attMax: 'Up to 4 photos at a time.', theme: 'Appearance', thSys: 'System', thDark: 'Dark', thLight: 'Light', unattach: 'Remove photo', pairNeed: 'Connect to Maru', pairNeedP: 'Open Connect phone in Maru on your Mac, then scan the QR with this phone\'s camera.', pairCodeP: 'Open Connect phone in Maru on your Mac. An 8-character code shows under the QR. Enter it here.', codePh: '8-character code', orCode: 'Connect with a code', badCode: 'Please check the code. Click New QR on your Mac for a new one.', nextQ: 'Continue with', choose: 'Pick an answer', cantSend: 'Can\'t send right now. Please try again in a moment.', lost: 'Disconnected.', sendFail: 'Could not send.', changed: 'The question changed. Please check again.', answerFail: 'Could not send your answer.', notiOn: 'Get notifications', notiOff: 'Turn off notifications', notiOnNow: 'This phone will be notified when Maru needs your answer.', notiInstall: 'To get notifications, tap Share, choose Add to Home Screen, then open Maru from your Home Screen. The Home Screen app is separate from Safari, so connect it once with the 8-character code on your Mac.', notiDenied: 'Notifications are off. Turn them on for Maru in your phone settings.', notiFail: 'Could not turn on notifications.', notiNone: 'This browser can\'t receive notifications.' },
};
// 사용자가 쓰지 않은 기록(맥이 sys 로 표시)은 말풍선 대신 한 줄로 그린다(reading-view R37)
const NOTE = { wake: 'noteWake', idle: 'noteKid', task: 'noteTask', agent: 'noteAgent' };
const LANG = /^ko\b/i.test(navigator.language || '') ? 'ko' : 'en';
document.documentElement.lang = LANG;
function T(k, p) { let s = (STR[LANG][k] !== undefined ? STR[LANG][k] : STR.ko[k]) || k; if (p) for (const x in p) s = s.split('{' + x + '}').join(String(p[x])); return s; }
function readDrafts() { try { const o = JSON.parse(localStorage.getItem(DRAFT) || '{}'); return new Map(Object.entries(o && typeof o === 'object' ? o : {}).filter((x) => typeof x[1] === 'string')); } catch { return new Map(); } }
const st = { coOn: localStorage.getItem(CO_ON) === '1', atts: [], theme: ['dark', 'light'].includes(localStorage.getItem('maru.mobile.theme')) ? localStorage.getItem('maru.mobile.theme') : '', space: localStorage.getItem('maru.mobile.space') === 'co' ? 'co' : 'me', pushOn: false, key: localStorage.getItem(KEY) || '', list: [], active: null, cur: null, talk: [], perm: null, sheet: null, off: false, offAt: 0, drafts: readDrafts(), busy: false, talkFor: null, talkKey: '', surf: [], sentAt: 0 };

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function svg(d) { const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); for (const x of d) { const p = document.createElementNS(NS, x[0]); for (const k in x[1]) p.setAttribute(k, x[1][k]); s.appendChild(p); } return s; }
function dog(pose, scale) {
  const D = globalThis.MaruDogSprites; const c = document.createElement('canvas');
  c.width = D.W; c.height = D.H; c.className = 'dogc'; c.style.width = D.W * scale + 'px'; c.style.height = D.H * scale + 'px';
  try { const col = getComputedStyle(document.documentElement).getPropertyValue(st.off ? '--dogoff' : '--gold').trim() || 'gray'; D.paint(c.getContext('2d'), 'golden', pose, () => col); /* 시안대로 한 색(금색, 쉬는 중엔 회색) */ } catch { /* 그림 실패: 빈 칸 */ }
  return c;
}
function toast(t) { const x = el('div', 'toast', t); $app.appendChild(x); setTimeout(() => x.remove(), 2600); }
// 초안 열쇠: 그 칸의 마루 대화는 칸 이름(작업 목록을 받기 전에도 같다), 다른 작업은 작업 id. 다른 대화의 글이 입력창에 뜨지 않게 한다
function draftKey() { const l = lead(); return !st.cur || (l && l.id === st.cur) ? '@' + st.space : st.cur; }
function setDraft(v, k) {
  const key = k || draftKey(); st.drafts.delete(key); if (v) st.drafts.set(key, v);
  while (st.drafts.size > 20) st.drafts.delete(st.drafts.keys().next().value); // 끝난 작업의 초안이 쌓이지 않게 오래된 것부터 버린다
  try { localStorage.setItem(DRAFT, JSON.stringify(Object.fromEntries(st.drafts))); } catch { /* 저장 공간이 없으면 이번에만 남는다 */ }
}
const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// ---- 서버 ----
async function call(name, ...args) {
  const r = await fetch('/api/call', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + st.key }, body: JSON.stringify({ name, args }) });
  if (r.status === 401) { forget(); throw new Error('key'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || 'error');
  return j.value;
}
function forget() { localStorage.removeItem(KEY); localStorage.removeItem(DRAFT); localStorage.removeItem(CO_ON); st.drafts.clear(); st.coOn = false; st.key = ''; render(); }
// 맥에서 오는 알림 줄. 45초 동안 아무 줄(15초마다 ping)도 없으면 끊긴 것으로 보고 다시 붙는다.
// 폰이 앞으로 돌아오면 기다리지 않고 바로 다시 붙는다. 「맥이 쉬는 중」은 다시 붙기를 한 번 더 실패했을 때만 보인다(R11)
let evAbort = null; let wakeUp = null; let upAt = 0; let lastLineAt = 0;
async function stream() {
  let fails = 0;
  for (let wait = 1000; st.key; wait = Math.min(wait * 2, 15000)) {
    const ac = new AbortController(); evAbort = ac; let dog = 0;
    const pet = () => { clearTimeout(dog); dog = setTimeout(() => ac.abort(), 45000); };
    try {
      pet();
      const r = await fetch('/api/events', { headers: { Authorization: 'Bearer ' + st.key }, cache: 'no-store', signal: ac.signal });
      if (r.status === 401) { forget(); return; }
      if (!r.ok || !r.body) throw new Error('events');
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      upAt = Date.now(); lastLineAt = upAt;
      if (st.off) { st.off = false; await refresh(); } else refresh();
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        pet(); lastLineAt = Date.now();
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { onEvent(JSON.parse(line)); } catch { /* 깨진 줄 */ } }
      }
    } catch { /* 끊김 */ }
    clearTimeout(dog); evAbort = null;
    // 10초 넘게 붙어 있던 흐름이 끊긴 것만 처음 끊김으로 센다(곧바로 다시 끊기면 기다림을 늘려 맥을 두드리지 않는다)
    if (upAt && Date.now() - upAt > 10000) { fails = 0; wait = 1000; }
    upAt = 0; fails++;
    if (fails >= 2 && !st.off) { st.off = true; st.offAt = lastLineAt; render(); }
    await new Promise((r) => { const t = setTimeout(r, fails === 1 ? 300 : wait); wakeUp = () => { clearTimeout(t); r(); }; });
    wakeUp = null;
  }
}
// 폰이 앞으로 오면(앱 전환·화면 켜짐·망 바뀜) 바로 다시 붙는다
function nudge() {
  if (!st.key || document.visibilityState !== 'visible') return;
  if (wakeUp) wakeUp(); else if (evAbort && Date.now() - lastLineAt > 20000) evAbort.abort(); // 줄이 잘 오고 있으면 그대로 둔다
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { nudge(); runDogs(); } });
window.addEventListener('online', nudge);
window.addEventListener('pageshow', (e) => { if (e.persisted) nudge(); });
let reloadT = 0;
function onEvent(ev) {
  if (ev.ch === 'ws:changed') { clearTimeout(reloadT); reloadT = setTimeout(refresh, 300); }
  else if (ev.ch === 'surf:changed' && ev.args[0] === st.cur) { clearTimeout(reloadT); reloadT = setTimeout(loadTalk, 200); }
  else if (ev.ch === 'notice:toast' && ev.args[0]) { const n = ev.args[0]; toast((n.name ? n.name + ' · ' : '') + (n.l1 || '')); refresh(); }
}

// ---- 데이터 ----
// 칸: 개인(me)과 회사(company/…). 회사 칸은 맥의 「폰 연결」에서 그 기기에 켰을 때만 목록에 온다
const spaceOf = (w) => (w && typeof w.space === 'string' && w.space.startsWith('company/') ? 'co' : 'me');
const inSpace = () => st.list.filter((w) => spaceOf(w) === st.space);
const hasCo = () => st.list.some((w) => spaceOf(w) === 'co');
const lead = () => { const xs = inSpace(); return xs.find((w) => w.depth === 0 && !w.done) || xs[0] || null; };
const waiting = () => inSpace().filter((w) => w.state === 'waiting');
const waitingIn = (sp) => st.list.filter((w) => spaceOf(w) === sp && w.state === 'waiting').length;
// 맥 화면은 1초마다 대화를 다시 읽는다. 폰은 알림 줄만 믿으면 답·진행 표시를 놓치므로(대화 기록이 바뀌어도 알림이 없다) 스스로 다시 읽는다:
// 일하는 중·방금 보낸 뒤는 2초, 아니면 10초. 화면이 숨었거나 질문 창을 연 동안은 쉰다
let pollT = 0; let composing = false; // 한글을 조합하는 동안은 다시 그리지 않는다(조합 중인 글자가 끊기지 않게)
document.addEventListener('compositionstart', () => { composing = true; }); document.addEventListener('compositionend', () => { composing = false; });
function pollLater() { clearTimeout(pollT); const fast = !st.off && Date.now() - st.sentAt < 60000 || inSpace().some((w) => w.state === 'busy'); pollT = setTimeout(pollTick, fast ? 2000 : 10000); }
async function pollTick() { try { if (st.key && !document.hidden && !st.busy && !st.sheet && !composing) await refresh(); } finally { pollLater(); } }
async function refresh() {
  try { const v = await call('mobile:ws-list'); const ls = JSON.stringify([v.list, v.company]); if (ls !== st.listSig) { st.listSig = ls; st.dirty = true; } st.list = v.list; st.active = v.active; st.coOn = v.company === true; localStorage.setItem(CO_ON, st.coOn ? '1' : '0'); } catch { return; }
  if (!st.cur || !inSpace().some((w) => w.id === st.cur)) st.cur = lead() ? lead().id : null;
  await loadTalk();
  pollLater(); // 상태가 바뀌었을 수 있다: 다음 읽기 간격을 다시 정한다
}
// 다른 대화로 옮긴다: 앞 대화 글을 먼저 지우고 그려, 보이는 대화와 보내는 곳이 늘 같다
function goTalk(id) { if (st.cur !== id || st.talkFor !== id) { st.cur = id; st.talk = []; st.talkFor = null; st.talkKey = ''; st.surf = []; st.surfSig = ''; st.scroll = null; } render(); loadTalk(); }
async function loadTalk() {
  if (!st.cur) { const ch = st.talk.length > 0 || st.dirty || st.talkFor !== null; st.talk = []; st.talkFor = null; st.dirty = false; if (ch) render(); return; } // 그대로면 다시 그리지 않는다(쓰던 글 보호)
  const id = st.cur; const same0 = st.talkFor === id;
  try {
    const v = await call('talk:get', { id, key: same0 ? st.talkKey : '' });
    if (st.cur !== id || !v) return; // 그 사이 대화를 옮겼다
    const surf = Array.isArray(v.surf) ? v.surf : [];
    const sig = JSON.stringify(surf);
    const unchanged = v.same === true || (same0 && v.key === '' && st.talkKey === '' && !(Array.isArray(v.items) && v.items.length) && !st.talk.length); // 빈 대화는 key 가 늘 '' 다
    if (unchanged && same0 && sig === st.surfSig && !st.dirty && curBusy() === st.wasBusy) return; // 맥 기록이 그대로면 다시 그리지 않는다(쓰는 글·스크롤 유지)
    if (!unchanged || !same0) { st.talk = Array.isArray(v.items) ? v.items : []; st.talkKey = typeof v.key === 'string' ? v.key : ''; st.talkFor = id; }
    st.surf = surf; st.surfSig = sig;
  } catch { if (st.cur === id && st.talkFor !== id) { st.talk = []; st.talkFor = null; st.surf = []; } } // 같은 대화면 그대로 두고, 다른 대화의 글은 남기지 않는다
  st.dirty = false; st.wasBusy = curBusy();
  render();
}
// 맥이 지금 보고 있는 작업 공간에서만 보내고 답할 수 있다. 다르면 먼저 그 작업 공간을 연다
async function focus(id) { if (st.active !== id) { await call('ws:activate', id); st.active = id; } }
async function sendText(text) {
  const id = st.cur; if (st.busy) return;
  if (!id) { toast(T('noWork')); return; } // 보낼 대화가 없으면 말없이 넘기지 않는다
  st.busy = true; const dk = draftKey();
  try { await focus(id); const tokens = myAtts(id).map((a) => a.token); const r = await call('read:send', tokens.length ? { id, text, tokens } : { id, text }); if (r && r.ok === false) toast(T('cantSend')); else { st.sentAt = Date.now(); st.scroll = null; pollLater(); setDraft('', dk); st.atts = st.atts.filter((a) => !tokens.includes(a.token)); await loadTalk(); } }
  catch (e) { toast(e.message === 'key' ? T('lost') : T('sendFail')); }
  finally { st.busy = false; render(); }
}
async function openAsk(w) {
  if (st.cur !== w.id) { st.cur = w.id; st.talk = []; st.talkFor = null; st.talkKey = ''; st.surf = []; st.scroll = null; }
  st.perm = null; st.sheet = 'ask'; render();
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
  // 다시 그려도 쓰던 입력창의 초점·커서를 지킨다(맥 알림마다 다시 그린다)
  const ae = document.activeElement; const refocus = ae && ae.tagName === 'TEXTAREA' && ae.closest('.cmp') ? [ae.selectionStart, ae.selectionEnd] : null;
  // 위로 올려 읽는 중이면 그 자리를 지킨다. 자리는 사용자가 실제로 굴린 값(onscroll)으로만 기억한다: 한 프레임에 두 번 그리면 새 피드의 scrollTop 이 아직 0 이라 맨 위로 튀었다(12-23 실기)
  const keep = st.scroll && st.scroll.ws === String(st.cur) && !st.scroll.bottom ? st.scroll.top : null;
  $app.textContent = '';
  $app.className = 'app' + (st.off ? ' off' : '') + ($app.classList.contains('kb') ? ' kb' : '');
  if (!st.key) return renderPair();
  const th = el('div', 'th');
  const w = st.list.find((x) => x.id === st.cur);
  const wt = waiting();
  // 머리: 강아지(자세가 상태, 누르지 않는다), 이름, 상태 글, 오른쪽에 [작업 목록][설정](디자인 판정 12-22)
  const hd = el('div', 'hd top');
  const av = el('div', 'av'); av.setAttribute('aria-hidden', 'true'); { const run = !st.off && !wt.length && inSpace().some((w) => w.state === 'busy'); const c = dog(st.off ? 'sleep0' : wt.length ? 'perk0' : run ? 'run0' : 'sit0', 1); if (run) c.dataset.run = '1'; av.appendChild(c); }
  const who = el('div', 'who'); who.appendChild(el('b', '', w && w.depth > 0 ? w.title : T('maru')));
  who.appendChild(el('small', '', st.off ? st.offAt ? T('offAt', { t: hm(st.offAt) }) : T('offNever') : wt.length ? T('waitN', { n: wt.length }) : busyText()));
  const ic = el('button', 'ic'); ic.setAttribute('aria-label', T('workList')); ic.appendChild(svg([['path', { d: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01' }]])); ic.onclick = () => { st.sheet = 'work'; render(); };
  const gear = el('button', 'ic set'); gear.setAttribute('aria-label', T('settings')); gear.appendChild(svg([['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' }]])); gear.onclick = () => { st.sheet = 'me'; render(); };
  const child = !!(w && w.depth > 0);
  if (child && lead() && lead().id !== st.cur) { // 하위 세션을 보는 동안: 마루 대화로 바로 돌아간다
    const bk = el('button', 'back'); bk.setAttribute('aria-label', T('backLead')); bk.appendChild(svg([['path', { d: 'M15 5l-7 7 7 7' }]]));
    bk.onclick = () => { const l = lead(); if (!l) return; goTalk(l.id); };
    hd.appendChild(bk);
  }
  hd.append(av, who, ic, gear); th.appendChild(hd);
  { // 칸 탭(늘 보인다. 회사 칸을 이 폰에 켜지 않았으면 회사 탭에 켜는 법을 보인다): 개인·회사. 다른 칸에 답이 필요한 일이 있으면 점으로 알린다
    const tabs = el('div', 'tabs top'); tabs.setAttribute('role', 'tablist');
    for (const [sp, k] of [['me', 'spMe'], ['co', 'spCo']]) {
      const b = el('button', 'tab' + (st.space === sp ? ' on' : ''), T(k)); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(st.space === sp));
      if (st.space !== sp && waitingIn(sp)) b.appendChild(el('i', 'dot'));
      b.onclick = () => { if (st.space === sp) return; st.space = sp; localStorage.setItem('maru.mobile.space', sp); goTalk(lead() ? lead().id : null); };
      tabs.appendChild(b);
    }
    th.appendChild(tabs);
  }
  if (st.off) th.appendChild(el('div', 'pill top', T('offPill')));
  else if (wt.length) {
    const now = el('div', 'now top'); const nc = el('div', 'nc');
    const lab = el('div', 'lab', T('need')); lab.appendChild(el('span', '', '1/' + wt.length)); nc.appendChild(lab);
    nc.appendChild(el('h3', '', T('waitsFor', { n: wt[0].title })));
    const acts = el('div', 'acts'); const b = el('button', 'b pri', T('answer')); b.onclick = () => openAsk(wt[0]); acts.appendChild(b); nc.appendChild(acts);
    now.appendChild(nc); th.appendChild(now);
  }
  const feed = el('div', 'feed'); feed.dataset.ws = String(st.cur);
  feed.addEventListener('scroll', () => { if (feed.isConnected && feed.dataset.ready) st.scroll = { ws: feed.dataset.ws, top: feed.scrollTop, bottom: feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120 }; }, { passive: true });
  const coOff = st.space === 'co' && !st.coOn;
  if (coOff && st.listSig) feed.appendChild(el('div', 'empty', T('coOff')));
  else if (!st.talk.length) feed.appendChild(el('div', 'empty', T(st.off ? 'emptyOff' : !st.listSig || (st.cur && st.talkFor !== st.cur) ? 'loading' : 'empty'))); // 아직 못 읽은 것을 「대화가 없다」로 말하지 않는다
  for (const it of st.talk.slice(-60)) {
    if (it.role === 'user') { feed.appendChild(it.sys ? el('div', 'note', T(NOTE[it.sys] || 'noteAgent')) : el('div', 'u', String(it.text || ''))); const lv = st.surf.find((x) => x && x.at === it.at); if (lv) liveBox(feed, lv.snap); }
    else if (it.role === 'assistant') {
      const m = el('div', 'm');
      const bs = Array.isArray(it.blocks) ? it.blocks : [];
      for (const b of bs.slice(0, 80)) { try { block(m, b); } catch { /* 이 블록만 건너뛴다 */ } }
      if (!bs.length) for (const para of String(it.copy || '').split(/\n{2,}/).slice(0, 40)) if (para.trim()) m.appendChild(el('p', 'pre', para.trim()));
      if (m.childNodes.length) feed.appendChild(m);
    }
  }
  if (curBusy()) { const ty = el('div', 'typing'); const c = dog('run0', 1); c.dataset.run = '1'; ty.appendChild(c); ty.appendChild(el('span', '', T('working'))); feed.appendChild(ty); }
  th.appendChild(feed); $app.appendChild(th);
  runDogs();
  const pin = () => { feed.scrollTop = keep === null ? feed.scrollHeight : keep; };
  requestAnimationFrame(() => { pin(); feed.dataset.ready = '1'; requestAnimationFrame(() => { if (keep === null && st.scroll && st.scroll.bottom !== false) pin(); }); }); // 입력창 높이가 한 박자 늦게 바뀌면 한 번 더 바닥에 붙인다
  if (coOff) { if (st.sheet) renderSheet(); return; } // 꺼진 칸에는 보낼 곳이 없으니 입력창을 두지 않는다
  // 입력창
  $app.appendChild(el('div', 'fade'));
  const cmp = el('div', 'cmp');
  if (myAtts(st.cur).length) { // 붙인 사진: 지금 대화에 붙인 것만 작은 미리보기로, 눌러서 뺀다
    const row = el('div', 'atts');
    st.atts.forEach((a, k) => { if (a.ws !== st.cur) return; const b = el('button', 'att'); b.setAttribute('aria-label', T('unattach')); if (a.thumb) { const im = el('img'); im.src = a.thumb; im.alt = ''; b.appendChild(im); } b.appendChild(el('span', 'x', '×')); b.onclick = () => dropAtt(k); row.appendChild(b); });
    cmp.appendChild(row);
  }
  const line = el('div', 'line');
  const ta = el('textarea'); ta.rows = 1; ta.placeholder = T(st.off ? 'memo' : child ? 'sayChild' : 'say'); ta.value = st.drafts.get(draftKey()) || '';
  ta.oninput = () => { setDraft(ta.value); grow(ta); };
  const sendB = el('button', 'send'); sendB.setAttribute('aria-label', 'send'); sendB.appendChild(svg([['path', { d: 'M12 19V5M6 11l6-6 6 6' }]]));
  sendB.disabled = st.off; sendB.onclick = () => { const t = ta.value.trim(); if ((t || myAtts(st.cur).length) && !st.off) sendText(t); };
  // + : 사진 붙이기(사진 보관함·카메라). 맥에 올려 표를 받아 두고, 보낼 때 표만 낸다
  const plus = el('label', 'plus'); plus.setAttribute('aria-label', T('attach')); plus.appendChild(document.createTextNode('+'));
  const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = true; fi.hidden = true; fi.disabled = st.off;
  fi.onchange = () => { const fs = [...(fi.files || [])]; fi.value = ''; addAtts(fs); };
  plus.appendChild(fi);
  line.append(plus, ta, sendB); cmp.appendChild(line); $app.appendChild(cmp);
  requestAnimationFrame(() => { grow(ta); if (refocus) { ta.focus({ preventScroll: true }); try { ta.setSelectionRange(refocus[0], refocus[1]); } catch { /* 없음 */ } } });
  if (st.sheet) renderSheet();
}
// ---- 답 그리기: 맥이 읽기 화면용으로 나눈 블록(마크다운·마루 화면 블록)을 폰 크기로. 글은 textContent 로만 ----
function inl(p, xs) {
  if (!Array.isArray(xs)) { if (typeof xs === 'string') p.appendChild(document.createTextNode(xs)); return; }
  for (const x of xs) { if (!x || typeof x.v !== 'string') continue; p.appendChild(x.s === 'b' ? el('strong', '', x.v) : x.s === 'c' ? el('code', '', x.v) : document.createTextNode(x.v)); }
}
function list(b, depth) {
  const l = el(b.t === 'ol' ? 'ol' : 'ul');
  if (b.t === 'ol' && Number.isInteger(b.start) && b.start > 0 && b.start < 1e6) l.start = b.start;
  for (const x of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
    if (!x || typeof x !== 'object') continue;
    const li = el('li'); inl(li, x.inl);
    if (depth < 1 && x.sub && Array.isArray(x.sub.items)) li.appendChild(list({ t: x.sub.t, start: x.sub.start, items: x.sub.items }, depth + 1));
    l.appendChild(li);
  }
  return l;
}
function table(b) {
  const w = el('div', 'tw'); const t = el('table'); const head = Array.isArray(b.head) ? b.head : [];
  const hr = el('tr'); for (const c of head) { const th = el('th'); inl(th, c); hr.appendChild(th); } t.appendChild(hr);
  for (const r of (Array.isArray(b.rows) ? b.rows : []).slice(0, 60)) { if (!Array.isArray(r)) continue; const tr = el('tr'); for (let k = 0; k < head.length; k++) { const td = el('td'); inl(td, r[k]); tr.appendChild(td); } t.appendChild(tr); }
  w.appendChild(t); return w;
}
function block(host, b) {
  if (!b || typeof b !== 'object') return;
  const t = b.t;
  if (t === 'surface') return surface(host, b);
  if (t === 'h') { const h = el(b.level === 1 ? 'h3' : 'h4'); inl(h, b.inl); host.appendChild(h); }
  else if (t === 'ul' || t === 'ol') host.appendChild(list(b, 0));
  else if (t === 'quote') { const q = el('blockquote'); for (const ln of Array.isArray(b.lines) ? b.lines : [b.inl]) { const d = el('div'); inl(d, ln); q.appendChild(d); } host.appendChild(q); }
  else if (t === 'hr') host.appendChild(el('hr'));
  else if (t === 'table') host.appendChild(table(b));
  else if (t === 'code') { const pre = el('pre'); pre.appendChild(el('code', '', typeof b.text === 'string' ? b.text : '')); host.appendChild(pre); }
  else if (Array.isArray(b.inl)) { const p = el('p'); inl(p, b.inl); host.appendChild(p); }
}
const ST_MARK = { ok: '✓', no: '✕', skip: '–' };
// 마루 화면 블록(maru-surface): 제목·부품을 카드 하나로. 단추(선택지·이어서 말하기)는 입력창을 채우기만 한다
function surface(host, b) {
  const box = el('div', 'sf');
  if (b.title) box.appendChild(el('div', 'sf-t', String(b.title)));
  if (b.sub) box.appendChild(el('div', 'sf-s', String(b.sub)));
  for (const p of (Array.isArray(b.parts) ? b.parts : []).slice(0, 40)) {
    if (!p || typeof p !== 'object') continue;
    const items = Array.isArray(p.items) ? p.items.slice(0, 30) : [];
    if (p.t === 'section') { box.appendChild(el('div', 'sf-h', String(p.title || ''))); if (p.desc) box.appendChild(el('div', 'sf-s', String(p.desc))); }
    else if (p.t === 'text') box.appendChild(el('p', 'pre', String(p.text || '')));
    else if (p.t === 'note') box.appendChild(el('div', 'sf-note' + (p.kind === 'warn' ? ' warn' : ''), String(p.text || '')));
    else if (p.t === 'cards') for (const c of items) { const d = el('div', 'sf-card'); const top = el('div', 'sf-ct', String(c.title || '')); if (c.tag) top.appendChild(el('span', 'sf-tag', String(c.tag))); d.appendChild(top); if (c.desc) d.appendChild(el('div', 'sf-cd', String(c.desc))); box.appendChild(d); }
    else if (p.t === 'checks') for (const c of items) { const d = el('div', 'sf-row'); d.appendChild(el('span', 'sf-ck ' + (c.state || ''), ST_MARK[c.state] || '·')); const tx = el('div'); tx.appendChild(el('div', '', String(c.item || ''))); if (c.basis) tx.appendChild(el('div', 'sf-s', String(c.basis))); d.appendChild(tx); box.appendChild(d); }
    else if (p.t === 'stats') { const g = el('div', 'sf-stats'); for (const c of items) { const d = el('div', 'sf-stat'); d.appendChild(el('div', 'sf-s', String(c.label || ''))); d.appendChild(el('div', 'sf-v', String(c.value || ''))); if (c.note) d.appendChild(el('div', 'sf-s', String(c.note))); g.appendChild(d); } box.appendChild(g); }
    else if (p.t === 'kv') for (const c of items) { const d = el('div', 'sf-kv'); d.appendChild(el('span', 'sf-s', String(c.k || ''))); d.appendChild(el('span', '', String(c.v || ''))); box.appendChild(d); }
    else if (p.t === 'bars') for (const c of items) { const d = el('div', 'sf-kv'); d.appendChild(el('span', 'sf-s', String(c.label || ''))); d.appendChild(el('span', '', String(c.text || ''))); box.appendChild(d); }
    else if (p.t === 'strips' || p.t === 'ranges') for (const c of items) { const d = el('div', 'sf-kv'); d.appendChild(el('span', 'sf-s', String(c.head || c.name || ''))); d.appendChild(el('span', '', String(c.value || [c.lowText, c.highText].filter(Boolean).join(' – ')))); box.appendChild(d); }
    else if (p.t === 'table') { if (p.title) box.appendChild(el('div', 'sf-h', String(p.title))); box.appendChild(table(p)); }
    else if (p.t === 'chart') { if (p.title) box.appendChild(el('div', 'sf-h', String(p.title) + (p.unit ? ' (' + p.unit + ')' : ''))); for (const r of (Array.isArray(p.rows) ? p.rows : Array.isArray(p.points) ? p.points.map((x) => [x.label, String(x.text || x.v || '')]) : []).slice(0, 20)) { const d = el('div', 'sf-kv'); d.appendChild(el('span', 'sf-s', String(r[0] || ''))); d.appendChild(el('span', '', String(r[1] || ''))); box.appendChild(d); } }
    else if (p.t === 'choice') { if (p.q) box.appendChild(el('div', 'sf-h', String(p.q))); const w = el('div', 'sf-next'); for (const o of (Array.isArray(p.options) ? p.options : []).slice(0, 6)) { const s = typeof o === 'string' ? o : o && (o.label || o.text); if (s) w.appendChild(chip(String(s))); } box.appendChild(w); }
  }
  const nx = (Array.isArray(b.next) ? b.next : []).filter((s) => typeof s === 'string' && s).slice(0, 4);
  if (nx.length) { const w = el('div', 'sf-next'); for (const s of nx) w.appendChild(chip(s)); box.appendChild(w); }
  host.appendChild(box);
}
// 칩: 누르면 입력창에 채운다(바로 보내지 않는다)
function chip(s) { const c = el('button', 'sf-chip', s); c.onclick = () => { setDraft(s); render(); const ta = document.querySelector('.cmp textarea'); if (ta) { ta.focus(); ta.setSelectionRange(s.length, s.length); } }; return c; }
// 입력창: 글이 길어지면 화면 40% 까지 늘어난다
function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, Math.round(((window.visualViewport && visualViewport.height) || innerHeight) * 0.4)) + 'px'; const c = ta.closest('.cmp'); if (c) document.documentElement.style.setProperty('--cmph', c.offsetHeight + 'px'); }
// 사진: 긴 변 2048 의 JPEG 로 줄여(HEIC 도 브라우저가 풀어 준다) 맥에 올린다
function shrink(file) {
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { const s = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight)); const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.85).split(',')[1] || ''); };
    im.onerror = () => { URL.revokeObjectURL(u); no(new Error('img')); };
    im.src = u;
  });
}
async function addAtts(files) {
  const id = st.cur; if (!id || !files.length) return;
  try { await focus(id); } catch { /* 아래에서 실패를 알린다 */ }
  for (const f of files) {
    if (myAtts(id).length >= 4) { toast(T('attMax')); break; }
    try {
      const b64 = await shrink(f);
      const r = await call('read:paste-bytes', id, b64);
      if (!r || !r.ok || !r.token) { toast(r && r.reason === 'toobig' ? T('attBig') : T('attFail')); continue; }
      st.atts.push({ token: r.token, thumb: r.thumb || '', ws: id }); render();
    } catch { toast(T('attFail')); }
  }
}
// 사진은 붙인 대화에 묶인다(맥이 다른 대화로 보내기를 막는다). 대화를 옮겨도 남겨 두고, 돌아오면 다시 보인다
function myAtts(id) { return st.atts.filter((a) => a.ws === id); }
function dropAtt(k) { const a = st.atts[k]; st.atts.splice(k, 1); render(); if (a) call('read:paste-drop', a.ws, a.token).catch(() => { /* 맥이 하루 뒤 지운다 */ }); }
// 화면(테마): 기기 설정·어둡게·밝게
function applyTheme() {
  const t = st.theme; if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  const dark = t ? t === 'dark' : !(matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  for (const m of document.querySelectorAll('meta[name=theme-color]')) {
    if (!m.dataset.media) m.dataset.media = m.getAttribute('media') || '';
    if (t) { m.content = dark ? '#0d0d0f' : '#f6f4f0'; m.removeAttribute('media'); } else { m.content = /light/.test(m.dataset.media) ? '#f6f4f0' : '#0d0d0f'; if (m.dataset.media) m.setAttribute('media', m.dataset.media); }
  }
}
// 키보드: iOS 는 키보드가 떠도 화면 높이가 그대로라 입력창이 떠 보인다. 보이는 영역(visualViewport)에 화면을 맞춘다
function fitViewport() {
  const v = window.visualViewport; if (!v || v.scale > 1.01) return; // 손가락으로 확대한 동안은 키보드로 보지 않는다
  const kb = innerHeight - v.height > 120;
  // 키보드가 없을 땐 화면 전체(position:fixed; inset:0)를 쓴다. iOS 홈 화면 앱은 visualViewport 높이가 아래 안전 영역만큼 짧게 나와 바닥에 띠가 남았다(12-22 실기)
  document.documentElement.style.setProperty('--vvh', Math.round(v.height) + 'px');
  $app.style.transform = kb && v.offsetTop ? 'translateY(' + Math.round(v.offsetTop) + 'px)' : '';
  $app.classList.toggle('kb', kb);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
// 지금 대화가 일하는 중인가: 목록의 상태, 또는 방금 보낸 뒤 맥이 아직 상태를 바꾸지 않은 짧은 틈
function curBusy() { const w = st.list.find((x) => x.id === st.cur); return !st.off && !!w && (w.state === 'busy' || (Date.now() - st.sentAt < 8000 && w.state !== 'waiting')); }
// 달리는 강아지: data-run 이 붙은 캔버스를 run0~7 로 돌린다(화면에 하나라도 있을 때만)
let runT = 0; let runF = 0;
function runDogs() {
  if (runT || (matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return; // 움직임 줄이기를 켠 폰은 첫 장 그대로
  runT = setInterval(() => {
    const cs = document.querySelectorAll('canvas[data-run]');
    if (!cs.length || document.hidden) { clearInterval(runT); runT = 0; return; }
    runF = (runF + 1) % 8; const D = globalThis.MaruDogSprites;
    const col = getComputedStyle(document.documentElement).getPropertyValue('--gold').trim() || 'gray';
    for (const c of cs) { try { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); D.paint(g, 'golden', 'run' + runF, () => col); } catch { /* 이 그림만 건너뛴다 */ } }
  }, 110);
}
// 살아 있는 화면(맥 읽기 화면의 진행 체크리스트): 그 턴의 질문 바로 아래에 둔다
const LIVE_MARK = { ok: '✓', fail: '✕', skip: '–', run: '', wait: '○', unk: '?' };
function liveBox(host, snap) {
  const surfs = snap && Array.isArray(snap.surfaces) ? snap.surfaces.slice(0, 6) : [];
  for (const sf of surfs) {
    const box = el('div', 'sf live');
    if (sf.title) box.appendChild(el('div', 'sf-t', String(sf.title)));
    for (const p of (Array.isArray(sf.parts) ? sf.parts : []).slice(0, 12)) {
      if (p.t === 'steps') {
        if (p.title) box.appendChild(el('div', 'sf-st', String(p.title)));
        for (const it of (Array.isArray(p.items) ? p.items : []).slice(0, 30)) {
          const s = Object.prototype.hasOwnProperty.call(LIVE_MARK, it.state) ? it.state : 'wait';
          const row = el('div', 'lv-it st-' + s); row.appendChild(el('span', 'lv-mk', LIVE_MARK[s]));
          const tx = el('span', 'lv-tx'); tx.appendChild(el('span', '', String(it.label || ''))); if (typeof it.note === 'string' && it.note) tx.appendChild(el('small', '', it.note)); row.appendChild(tx);
          box.appendChild(row);
        }
      } else if (p.t === 'note' && p.text) box.appendChild(el('div', 'sf-note', String(p.text)));
    }
    if (box.childNodes.length) host.appendChild(box);
  }
}
// 화면 높이 진단(12-22 실기: 홈 화면 앱 바닥 띠). 설정 시트 맨 아래 작은 글로 보인다. 숫자만, 개인 정보 없음
function diagText() {
  const probe = (h) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none;height:' + h; document.body.appendChild(d); const v = Math.round(d.getBoundingClientRect().height); d.remove(); return v; };
  const v = window.visualViewport; const r = $app.getBoundingClientRect();
  const sb = probe('env(safe-area-inset-bottom)'); const stp = probe('env(safe-area-inset-top)');
  const sa = (navigator.standalone === true || (matchMedia && matchMedia('(display-mode: standalone)').matches)) ? 'app' : 'web';
  return ['v' + BUILD + ' ' + sa, 'scr ' + screen.width + 'x' + screen.height + ' in ' + innerWidth + 'x' + innerHeight + ' doc ' + document.documentElement.clientHeight,
    'vv ' + (v ? Math.round(v.height) + '@' + Math.round(v.offsetTop) + ' s' + v.scale.toFixed(2) : '-') + ' app ' + Math.round(r.top) + '-' + Math.round(r.bottom),
    'dvh ' + probe('100dvh') + ' lvh ' + probe('100lvh') + ' svh ' + probe('100svh') + ' safe ' + stp + '/' + sb].join('\n');
}
function busyText() { const n = inSpace().filter((w) => w.state === 'busy').length; return n ? T('busyN', { n }) : T('idle'); }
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
      const xs = inSpace().filter(f); if (!xs.length) continue;
      sh.appendChild(el('div', 'sec', name));
      for (const w of xs) {
        const row = el('div', 'row'); row.appendChild(el('i', 'st ' + cls));
        const t = el('div'); t.appendChild(el('b', '', w.title)); t.appendChild(el('small', '', w.depth > 0 ? T('child') : T('maru'))); row.appendChild(t);
        row.onclick = () => { if (w.state === 'waiting') openAsk(w); else { st.sheet = null; goTalk(w.id); } };
        sh.appendChild(row);
      }
    }
    if (!inSpace().length) sh.appendChild(el('div', 'empty', T('noWork')));
  } else if (st.sheet === 'ask') {
    const sh = sheetBox(); const w = st.list.find((x) => x.id === st.cur);
    if (w) sh.appendChild(el('span', 'chip', w.title));
    const p = st.perm;
    if (!p) { sh.appendChild(el('h2', '', st.permTry >= 5 ? T('askMac') : T('reading'))); sh.appendChild(el('div', 'note', T('readingNote'))); return; }
    sh.appendChild(el('h2', '', p.q || p.title || T('allow')));
    const body = [p.title].concat(Array.isArray(p.desc) ? p.desc : [], Array.isArray(p.body) ? p.body : []).filter(Boolean).join('\n');
    if (body) { // 긴 명령은 잘렸다는 것을 알리고 모두 볼 수 있게 한다(읽지 않고 허락하지 않게)
      const pb = el('div', 'pbody' + (st.permAll === p.sig ? ' all' : ''), body); sh.appendChild(pb);
      const mo = el('button', 'pmore', T(st.permAll === p.sig ? 'lessTx' : 'more')); mo.onclick = () => { st.permAll = st.permAll === p.sig ? '' : p.sig; render(); };
      sh.appendChild(mo); mo.hidden = st.permAll !== p.sig && pb.scrollHeight <= pb.clientHeight + 1;
    }
    (p.opts || []).forEach((o, i) => {
      const b = el('button', 'opt pick', (o.lines || []).join(' ').replace(/^\s*\d+\.\s*/, ''));
      b.onclick = () => pick(i); sh.appendChild(b);
    });
    sh.appendChild(el('div', 'note', T('pickNote')));
  } else if (st.sheet === 'me') {
    const sh = sheetBox('me');
    sh.appendChild(el('div', 'h1', T('settings')));
    sh.appendChild(el('div', 'sub', st.off ? T('macOff') : T('macOn')));
    setTimeout(() => { const d = sh.querySelector('.diag'); if (d) d.textContent = diagText(); }, 0);
    const out = el('button', 'opt neg', T('unpair')); out.onclick = async () => { if (!confirm(T('unpairQ'))) return; try { await call('mobile:forget-me'); } catch { /* 맥이 꺼져 있으면 폰에서만 지운다 */ } forget(); };
    const seg = el('div', 'seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', T('theme'));
    for (const [v, k] of [['', 'thSys'], ['dark', 'thDark'], ['light', 'thLight']]) { const b = el('button', st.theme === v ? 'on' : '', T(k)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(st.theme === v)); b.onclick = () => { st.theme = v; if (v) localStorage.setItem('maru.mobile.theme', v); else localStorage.removeItem('maru.mobile.theme'); applyTheme(); render(); }; seg.appendChild(b); }
    sh.appendChild(seg);
    renderNoti(sh);
    sh.appendChild(out);
    sh.appendChild(el('div', 'diag'));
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
  const w = st.list.find((x) => x.id === m[1]); if (w) st.space = spaceOf(w);
  history.replaceState(null, '', '/'); goTalk(m[1]);
}
// 짝짓기 화면: 맥의 QR 로 연 주소(#p=코드)를 쓴다. 맥에서 「연결」을 누를 때까지 기다린다
function renderPair(state) {
  const box = el('div', 'pair'); const big = el('div', 'big'); big.appendChild(dog('sit0', 3)); box.appendChild(big);
  const code = (/^#p=([A-Za-z0-9_-]{22,64})$/.exec(location.hash) || [])[1];
  if (state === 'wait' || state === 'far') { box.appendChild(el('h1', '', T('pairing'))); box.appendChild(el('p', '', T(state === 'far' ? 'pairFar' : 'pairingP'))); const d = el('div', 'dots'); d.append(el('i'), el('i'), el('i')); box.appendChild(d); const b = el('button', 'b', T('orCode')); b.style.marginTop = '24px'; b.onclick = () => { pairStop(); renderPair(); }; box.appendChild(b); }
  else if (state === 'fail') { box.appendChild(el('h1', '', T('pairFail'))); box.appendChild(el('p', '', T('pairFailP'))); const b = el('button', 'b', T('orCode')); b.style.marginTop = '20px'; b.onclick = () => { history.replaceState(null, '', '/'); renderPair(); }; box.appendChild(b); }
  else if (code) { box.appendChild(el('h1', '', T('pairQ'))); const b = el('button', 'b pri', T('pairGo')); b.style.marginTop = '24px'; b.onclick = () => doPair(code); box.appendChild(b); }
  else {
    box.appendChild(el('h1', '', T('pairNeed')));
    const inApp = standalone();
    box.appendChild(el('p', '', inApp ? T('pairCodeP') : T('pairNeedP')));
    // 코드로 연결: 홈 화면 앱(사파리와 저장소가 따로)이나 카메라를 못 쓸 때
    const f = el('form', 'codef'); const inp = el('input'); inp.placeholder = T('codePh'); inp.autocomplete = 'one-time-code'; inp.autocapitalize = 'characters'; inp.spellcheck = false; inp.maxLength = 9; inp.setAttribute('aria-label', T('codePh'));
    const go = el('button', 'b pri', inApp ? T('pairGo') : T('orCode')); go.type = 'submit';
    f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.toUpperCase().replace(/[\s-]/g, ''); if (/^[A-HJKMNP-Z2-9]{8}$/.test(v)) doPair(v); else toast(T('badCode')); };
    f.append(inp, go); box.appendChild(f);
  }
  box.querySelector('p') && (box.querySelector('p').style.whiteSpace = 'pre-line');
  $app.textContent = ''; $app.className = 'app'; $app.appendChild(box);
}
// 맥에서 「연결」을 누를 때까지 같은 요청을 되풀이해 묻는다. 요청이 끊기거나 화면이 꺼져도 다음 물음에서 열쇠를 받고, 앱을 다시 열어도 이어 묻는다
function pairSaved() { try { const p = JSON.parse(localStorage.getItem(TICKET) || 'null'); return p && typeof p.ticket === 'string' && typeof p.code === 'string' && Date.now() - p.at < PAIR_WAIT_MS ? p : null; } catch { return null; } }
// 기다리기를 그만둔다. 맥에도 알려 뒤늦게 「연결」을 눌러도 이 폰이 등록되지 않게 한다(못 알리면 맥이 10분 뒤 스스로 거절한다)
function pairStop() {
  const p = pairRun || pairSaved(); pairRun = null; localStorage.removeItem(TICKET);
  if (p) fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: p.ticket, cancel: true }) }).catch(() => { /* 맥에 닿지 않음 */ });
}
function doPair(code) {
  pairStop();
  const b = crypto.getRandomValues(new Uint8Array(32));
  const p = { code, ticket: btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), at: Date.now() };
  try { localStorage.setItem(TICKET, JSON.stringify(p)); } catch { /* 저장 공간이 없으면 이번에만 */ }
  history.replaceState(null, '', '/');
  return pairWait(p);
}
async function pairWait(p) {
  pairRun = p; renderPair('wait'); let far = 0;
  const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'phone';
  let key = '';
  while (!key && pairRun === p && Date.now() - p.at < PAIR_WAIT_MS) {
    const ac = new AbortController(); const cut = setTimeout(() => ac.abort(), 10000); let j = null;
    try { const r = await fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: p.code, ticket: p.ticket, name }), signal: ac.signal }); j = await r.json(); } catch { /* 끊김: 다시 묻는다 */ }
    clearTimeout(cut);
    if (pairRun !== p) return; // 그 사이 그만뒀다
    const was = far >= 2; far = j ? 0 : far + 1; if (was !== (far >= 2)) renderPair(far >= 2 ? 'far' : 'wait');
    if (j && j.ok === true && typeof j.key === 'string' && j.key) key = j.key;
    else if (j && j.ok === false && j.reason) break; // 맥이 거절했다(취소·틀린 코드·꽉 참)
    else await new Promise((r) => setTimeout(r, 1500));
  }
  if (pairRun !== p) return;
  if (!key) { pairStop(); renderPair('fail'); return; }
  pairRun = null; localStorage.removeItem(TICKET);
  localStorage.setItem(KEY, key); st.key = key;
  start();
}
function start() { render(); refresh().finally(goHash); stream(); pushState(); }
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* 껍데기 담기 실패: 그냥 웹으로 쓴다 */ });
  navigator.serviceWorker.addEventListener('message', (e) => { const ws = e.data && typeof e.data.go === 'string' ? e.data.go : ''; if (ws && st.key && /^[A-Za-z0-9_-]{1,64}$/.test(ws)) { const w = st.list.find((x) => x.id === ws); if (w) st.space = spaceOf(w); st.sheet = null; goTalk(ws); } });
}
applyTheme(); fitViewport(); pollLater();
const pairing = pairSaved();
if (st.key) start(); else if (pairing && !/^#p=/.test(location.hash)) pairWait(pairing); else renderPair();
})();
