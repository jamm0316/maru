'use strict';
// @MX:NOTE 모바일 화면(폰)에서 온 요청을 가리는 순수 함수: 허용 목록, 인자 다듬기, 짝짓기 코드·열쇠, 칸 가리기. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/mobile.md
// Electron·파일·네트워크에 기대지 않는다. 난수와 해시는 부르는 쪽(main/mobile.js)이 넘긴다. 시험: app/tests/mobile.js
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const MOBILE_ID_MAX = 64;
const MOBILE_TEXT_MAX = 20000; // 폰에서 보내는 한 번의 글. 맥 main 의 보내기 검사가 다시 본다
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const id64 = (v) => str(v, MOBILE_ID_MAX);
const picks = (a) => (Array.isArray(a) ? a.slice(0, 8).map((p) => ({ q: p && Number.isInteger(p.q) ? p.q : -1, labels: p && Array.isArray(p.labels) ? p.labels.slice(0, 8).map((n) => (Number.isInteger(n) ? n : -1)) : [], other: p && typeof p.other === 'string' ? p.other.slice(0, 4000) : '' })) : []);

// 폰이 부를 수 있는 IPC 채널의 전부(R6). args 는 폰이 보낸 배열, 돌려주는 것은 처리기에 넘길 인자 배열(거절이면 null).
// ws: 작업 공간 id 가 있는 인자의 자리(칸 가리기 R9 에 쓴다). 숫자는 배열 자리, 'id' 는 첫 인자 객체의 id.
// 터미널 입출력(pty*), 파일, 설정, 위젯, 계정, 지우기는 여기에 없다(R1·R10). 메뉴 고르기(read:menu-pick)는 폴더 신뢰 질문에 닿을 수 있어 넣지 않는다(R4).
const MOBILE_CALLS = {
  'mobile:ws-list': { ws: -1, args: () => [] },
  'talk:get': { ws: 'id', args: (a) => [{ id: id64(a[0] && a[0].id), key: str(a[0] && a[0].key, 64) }] },
  'act:get': { ws: 'id', args: (a) => [{ id: id64(a[0] && a[0].id), key: str(a[0] && a[0].key, 64) }] },
  'agents:get': { ws: 0, args: (a) => [id64(a[0])] },
  'read:send': { ws: 'id', args: (a) => { const o = a[0]; if (!o || typeof o !== 'object' || typeof o.text !== 'string' || !o.text.trim() || o.text.length > MOBILE_TEXT_MAX) return null; const r = { id: id64(o.id), text: o.text }; if (o.now === true) r.now = true; return [r]; } },
  'read:stop': { ws: 0, args: (a) => [id64(a[0]), false] },
  'read:perm-pick': { ws: 0, answer: true, args: (a) => [id64(a[0]), Number.isInteger(a[1]) ? a[1] : -1, str(a[2], 200000)] },
  'read:ask-answer': { ws: 0, answer: true, args: (a) => { const p = a[1]; if (!p || typeof p !== 'object') return null; if (p.action === 'terminal') return null; return [id64(a[0]), { askId: str(p.askId, 160), action: p.action === 'chat' ? 'chat' : 'answer', picks: picks(p.picks) }]; } },
  'read:sask-answer': { ws: 0, answer: true, args: (a) => { const p = a[1]; if (!p || typeof p !== 'object') return null; const v = p.values && typeof p.values === 'object' && !Array.isArray(p.values) ? Object.fromEntries(Object.entries(p.values).slice(0, 4).map(([k, x]) => [String(k).slice(0, 32), String(x).slice(0, 400)])) : {}; return [id64(a[0]), { askId: str(p.askId, 64), action: p.action === 'skip' ? 'skip' : 'answer', values: v }]; } },
  'kidask:list': { ws: 0, args: (a) => [id64(a[0])] },
  'kidask:answer': { ws: 0, answer: true, args: (a) => [id64(a[0]), id64(a[1]), Number.isInteger(a[2]) ? a[2] : -1] },
  'schedules:get': { ws: -1, args: () => [] },
  'profile:get': { ws: -1, args: () => [] },
  'tips:get': { ws: -1, args: () => [] },
};
// 맥이 폰으로 흘려보내도 되는 알림 채널(R6). 값은 폰에 넘길 인자를 다듬는다.
const MOBILE_EVENTS = {
  'surf:changed': (a) => [id64(a[0])],
  'ws:changed': () => [],
  'notice:toast': (a) => [a[0] && typeof a[0] === 'object' ? { kind: str(a[0].kind, 32), title: str(a[0].title, 200), body: str(a[0].body, 400), wsId: id64(a[0].wsId) } : null],
};

// 요청 한 건을 판정한다. req: { name, args }, dev: { company, answer }, wsSpace: id → 'me'|'company/…'|undefined
function mobileCallCheck(req, dev, wsSpace) {
  if (!req || typeof req !== 'object' || typeof req.name !== 'string' || !Object.prototype.hasOwnProperty.call(MOBILE_CALLS, req.name)) return { ok: false, reason: 'not-allowed' };
  const c = MOBILE_CALLS[req.name];
  if (c.answer && !(dev && dev.answer === true)) return { ok: false, reason: 'no-answer' };
  const raw = Array.isArray(req.args) ? req.args.slice(0, 4) : [];
  const args = c.args(raw);
  if (!args) return { ok: false, reason: 'bad-args' };
  if (c.ws !== -1) {
    const wid = c.ws === 'id' ? args[0] && args[0].id : args[c.ws];
    const sp = typeof wsSpace === 'function' ? wsSpace(wid) : undefined;
    if (!sp) return { ok: false, reason: 'no-ws' };
    if (!mobileSpaceOk(sp, dev)) return { ok: false, reason: 'space' };
  }
  return { ok: true, name: req.name, args };
}
// 회사 칸은 기기마다 켠 때만 보인다(R9, 기본 끔)
function mobileSpaceOk(space, dev) { return space === 'me' || (typeof space === 'string' && space.startsWith('company/') && !!dev && dev.company === true); }
// 맥에서 폰으로 보낼 알림 한 건(허용 밖이면 null). 작업 공간 알림은 칸도 본다
function mobileEventOut(ch, args, dev, wsSpace) {
  if (!Object.prototype.hasOwnProperty.call(MOBILE_EVENTS, ch)) return null;
  const out = MOBILE_EVENTS[ch](Array.isArray(args) ? args : []);
  const wid = ch === 'surf:changed' ? out[0] : ch === 'notice:toast' && out[0] ? out[0].wsId : '';
  if (wid) { const sp = typeof wsSpace === 'function' ? wsSpace(wid) : undefined; if (!sp || !mobileSpaceOk(sp, dev)) return null; }
  return { ch, args: out };
}
// 작업 공간 목록: 폰에 보일 칸만, 경로·폴더는 빼고(R7) 보일 것만 남긴다
function mobileWsView(list, dev) {
  return (Array.isArray(list) ? list : []).filter((w) => w && mobileSpaceOk(w.space || 'me', dev)).map((w) => ({
    id: id64(w.id), title: str(w.title, 200), space: w.space || 'me', breed: typeof w.breed === 'string' ? w.breed.slice(0, 16) : null,
    state: str(w.ux || w.state, 24), bg: Number.isInteger(w.bg) ? w.bg : 0, parentId: w.parentId ? id64(w.parentId) : null, depth: Number.isInteger(w.depth) ? w.depth : 0,
    done: w.done === true, doneAt: Number.isFinite(w.doneAt) ? w.doneAt : null, reports: Number.isInteger(w.reports) ? w.reports : 0,
  }));
}

// ---- 짝짓기와 열쇠 ----
const MOBILE_PAIR_CODE_MS = 5 * 60 * 1000; // QR 의 한 번 쓰는 코드는 5분
const MOBILE_PAIR_CODE_RE = /^[A-Za-z0-9_-]{22,64}$/;
const MOBILE_KEY_RE = /^[A-Za-z0-9_-]{40,128}$/;
const MOBILE_DEV_NAME_MAX = 40;
const MOBILE_DEVICES_MAX = 8;
const MOBILE_KEY_IDLE_MS = 30 * 24 * 3600 * 1000; // 30일 동안 안 쓰면 열쇠가 만료된다
const MOBILE_FAIL_MAX = 5; const MOBILE_FAIL_WINDOW_MS = 60 * 1000; const MOBILE_LOCK_MS = 5 * 60 * 1000;
// 코드 하나를 쓴다: 맞고, 5분 안이고, 아직 안 썼을 때만. 돌려주는 pair 는 다음 상태(쓰면 비운다)
function mobilePairUse(pair, code, now) {
  if (!pair || typeof code !== 'string' || !MOBILE_PAIR_CODE_RE.test(code)) return { ok: false, pair };
  if (pair.used || !(now - pair.at >= 0 && now - pair.at <= MOBILE_PAIR_CODE_MS)) return { ok: false, pair: null };
  if (!mobileSafeEq(pair.code, code)) return { ok: false, pair };
  return { ok: true, pair: null };
}
function mobileDevName(v) { const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, MOBILE_DEV_NAME_MAX) : ''; return s || 'phone'; }
// 열쇠 확인: 해시가 같은 기기 하나, 30일 안에 쓴 것만
function mobileKeyFind(devices, keyHash, now) {
  if (typeof keyHash !== 'string' || !keyHash) return null;
  for (const d of Array.isArray(devices) ? devices : []) {
    if (d && typeof d.hash === 'string' && mobileSafeEq(d.hash, keyHash)) return now - (d.last || d.created || 0) <= MOBILE_KEY_IDLE_MS ? d : null;
  }
  return null;
}
// 틀린 열쇠·코드를 여러 번 내면 잠깐 막는다. st: { fails:[시각…], lockUntil }
function mobileFailStep(st, now, failed) {
  const s = { fails: (st && Array.isArray(st.fails) ? st.fails : []).filter((t) => now - t < MOBILE_FAIL_WINDOW_MS), lockUntil: st && st.lockUntil > now ? st.lockUntil : 0 };
  if (failed) { s.fails.push(now); if (s.fails.length >= MOBILE_FAIL_MAX) { s.lockUntil = now + MOBILE_LOCK_MS; s.fails = []; } }
  return s;
}
function mobileLocked(st, now) { return !!st && st.lockUntil > now; }
// 저장된 기기 목록을 읽어 들일 때 모양을 다시 본다(손으로 고친 파일·깨진 파일)
function mobileDevicesClean(raw) {
  const out = [];
  for (const d of Array.isArray(raw) ? raw : []) {
    if (!d || typeof d.id !== 'string' || !/^[a-z0-9]{8,32}$/.test(d.id) || typeof d.hash !== 'string' || !/^[0-9a-f]{64}$/.test(d.hash)) continue;
    out.push({ id: d.id, name: mobileDevName(d.name), hash: d.hash, created: Number.isFinite(d.created) ? d.created : 0, last: Number.isFinite(d.last) ? d.last : 0, company: d.company === true, answer: d.answer !== false });
    if (out.length >= MOBILE_DEVICES_MAX) break;
  }
  return out;
}
function mobileSafeEq(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

const api = { MOBILE_CALLS, MOBILE_EVENTS, MOBILE_TEXT_MAX, MOBILE_PAIR_CODE_MS, MOBILE_PAIR_CODE_RE, MOBILE_KEY_RE, MOBILE_DEVICES_MAX, MOBILE_KEY_IDLE_MS, MOBILE_FAIL_MAX, MOBILE_LOCK_MS, mobileCallCheck, mobileSpaceOk, mobileEventOut, mobileWsView, mobilePairUse, mobileDevName, mobileKeyFind, mobileFailStep, mobileLocked, mobileDevicesClean, mobileSafeEq };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
