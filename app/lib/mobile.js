'use strict';
// @MX:NOTE 모바일 화면(폰)에서 온 요청을 가리는 순수 함수: 허용 목록, 인자 다듬기, 짝짓기 코드·열쇠, 칸 가리기. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/mobile.md
// Electron·파일·네트워크에 기대지 않는다. 난수와 해시는 부르는 쪽(main/mobile.js)이 넘긴다. 시험: app/tests/mobile.js
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const PARTS = isNode ? require('./list-send') : globalThis.MaruLibParts; // 사용자 글 가르기(맥 화면과 같은 규칙)
const { isProjectKey } = isNode ? require('./base') : globalThis.MaruLibParts;
const { dogBreed } = isNode ? require('./workspace-data') : globalThis.MaruLibParts; // 작업 공간의 강아지 종류
const { doneGroups } = isNode ? require('./setup-children') : globalThis.MaruLibParts; // 완료 묶음(맥 띠 아래와 같은 규칙)
const MOBILE_ID_MAX = 64;
const MOBILE_TEXT_MAX = 20000; // 폰에서 보내는 한 번의 글. 맥 main 의 보내기 검사가 다시 본다
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const id64 = (v) => str(v, MOBILE_ID_MAX);
const picks = (a) => (Array.isArray(a) ? a.slice(0, 8).map((p) => ({ q: p && Number.isInteger(p.q) ? p.q : -1, labels: p && Array.isArray(p.labels) ? p.labels.slice(0, 8).map((n) => (Number.isInteger(n) ? n : -1)) : [], other: p && typeof p.other === 'string' ? p.other.slice(0, 4000) : '' })) : []);

// 사용자가 쓴 말: 붙여넣은 글 표지·답글 인용·그림 표시를 맥 화면과 같은 규칙으로 갈라 보낸다(R22). 폰은 표지를 모르고 그리기만 한다. 앱이 넣은 알림(sys)과 답은 그대로 둔다
function mobileUserItem(it) {
  if (!it || it.role !== 'user' || it.sys || typeof it.text !== 'string') return it;
  const p = PARTS.readUserParts(it.cut === true ? PARTS.readPasteCloseCut(it.text) : it.text);
  const o = { ...it, text: PARTS.readUserImgHide(p.text).trim() }; const imgs = PARTS.readUserImgNums(p.text).length;
  if (p.pastes.length) o.pastes = p.pastes.map((x) => ({ text: x.text, lines: x.lines, head: x.head }));
  if (p.reply) o.reply = PARTS.readReplyShow(p.reply);
  if (p.xs) o.from = p.xs.from || '';
  if (imgs) o.imgs = imgs;
  return o;
}

// 답 위의 하위 세션 라벨(child R41): 답 시각과 세션 id·제목·완료만
function mobileKidLabels(v) {
  return (Array.isArray(v) ? v : []).filter((x) => x && Number.isFinite(x.at) && Array.isArray(x.list)).map((x) => ({ at: x.at, list: x.list.slice(0, 20).map((k) => ({ id: id64(k && k.id), title: str(k && k.title, 200), done: !!k && k.done === true })).filter((k) => k.id) }));
}
// 폰이 부를 수 있는 IPC 채널의 전부(R6). args 는 폰이 보낸 배열, 돌려주는 것은 처리기에 넘길 인자 배열(거절이면 null).
// ws: 작업 공간 id 가 있는 인자의 자리(칸 가리기 R9 에 쓴다). 숫자는 배열 자리, 'id' 는 첫 인자 객체의 id.
// 터미널 입출력(pty*), 파일 목록·바깥 앱으로 열기, 설정, 위젯, 계정, 지우기는 여기에 없다(R1·R10). 메뉴 고르기(read:menu-pick)는 폴더 신뢰 질문에 닿을 수 있어 넣지 않는다(R4).
// out: 처리기의 답에서 폰에 보낼 것만 남긴다(R7). 없으면 성공 여부와 까닭만 보낸다(mobileCallOut).
// 1a 는 대화 읽기·보내기·멈추기·질문 답하기만 연다. 예약·프로필·하위 세션 질문은 응답 모양을 다듬은 뒤(1b·1c) 더한다.
const SID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/; const pjKeyOk = (k) => typeof k === 'string' && k.length <= 120 && isProjectKey(k);
const MOBILE_PAST_MAX = 30; const MOBILE_NAME_MAX = 20;
const chatOut = (v) => (v && typeof v === 'object' ? { ok: v.ok === true, reason: str(v.reason, 40), id: v.id ? id64(v.id) : '' } : null);
// 새 대화의 이름: 처음 보낸 말의 첫 줄 앞 20자(모델을 부르지 않는다). 명령이나 표지로 시작하면 짓지 않는다('')
function mobileChatName(text) {
  const l = String(text || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
  if (/^[/<]/.test(l)) return '';
  const c = [...l.replace(/\s+/g, ' ')]; return c.length > MOBILE_NAME_MAX ? c.slice(0, MOBILE_NAME_MAX).join('').trim() + '…' : c.join('');
}
// 칸마다 이어지는 마루 대화 하나(lead)와, 폰에서 이름을 바꾸고 닫을 수 있는 나머지 마루 대화(conv). list: wsView 순서. sub 는 맥이 매긴 「마루 세션」 자격이다
const pjOf = (w, pjName) => { const n = w.project && !w.parentId && w.sub !== true && pjName ? str(pjName(w.space || 'me', w.project), 120) : ''; return n ? { pj: n, pjk: str(w.project, 120) } : {}; };
function mobileChatRole(list, id, pjName) { // 프로젝트의 대화(R29)도 conv 다. 이어지는 마루(lead)는 되지 않는다
  const w = list.find((x) => x && x.id === id); if (w && w.done !== true && pjOf(w, pjName).pjk) return 'conv';
  if (!w || w.sub !== true || w.done === true) return '';
  const first = list.find((x) => x && x.sub === true && x.done !== true && (x.space || 'me') === (w.space || 'me'));
  return first === w ? 'lead' : 'conv';
}
// 큰 대화를 이어 열 때 Claude 가 묻는 창(요약으로 이을지, 전체로 이을지)만 폰에 준다. 권한 질문이 아니고, 셋째 「다시 묻지 않기」는 설정이라 빼 둔다(R10)
function mobileResumeMenu(m) {
  if (!m || m.ok !== true || !/^This session is /.test(m.head[0] || '')) return null;
  const at = (re) => m.opts.findIndex((o) => re.test(o)); const a = at(/resume from summary/i); const b = at(/resume full session/i);
  return a === 0 && b === 1 ? { kind: 'resume', title: '', desc: [], q: '', body: [], opts: [{ lines: [m.opts[0]], kind: 'sum' }, { lines: [m.opts[1]], kind: 'full' }] } : null;
}
// 폰에서 권할 할 일(R27): 맡길 문장이 있는 것만 중요한 순으로. 경로·주소가 든 것은 말로 권하기에 맞지 않아 뺀다
function mobileGreetList(todos) {
  return (Array.isArray(todos) ? todos : []).filter((t) => t && t.title && t.prompt && !/:\/\/|~\/|(^|[^\w가-힣])\/[\w.-]|\w(\/[\w.-]+)+\.\w|\b[\w-]+\.(com|net|org|io|kr|app|dev)\b/i.test(t.title + ' ' + t.prompt))
    .sort((a, b) => b.importance - a.importance).map((t) => ({ title: t.title, prompt: t.prompt }));
}
// 답 속 파일의 내용(R28): 맥의 files:read 답을 폰이 그릴 수 있는 것만으로. 경로는 보내지 않고, md 는 맥에서 블록으로, csv 는 줄로 나눠 보낸다
const MOBILE_PDF_MAX = 20 * 1024 * 1024; const MOBILE_FILE_TEXT_MAX = 200000; const MOBILE_FILE_ROWS = 300;
function mobileFileOut(v) {
  if (!v || typeof v !== 'object' || v.ok !== true) return { ok: false, reason: str(v && v.reason, 40) };
  const o = { ok: true, name: str(v.name, 255), kind: str(v.kind, 12), size: Number.isFinite(v.size) ? v.size : 0, mtime: Number.isFinite(v.mtime) ? v.mtime : 0, cut: v.cut === true };
  const card = (why) => ({ ...o, kind: 'card', why: str(why, 16) });
  const text = str(v.text, MOBILE_FILE_TEXT_MAX); if (typeof v.text === 'string' && v.text.length > text.length) o.cut = true;
  if (o.kind === 'gone') return o;
  if (o.kind === 'md') { const S = isNode ? require('./surface-talk') : PARTS; const m = S.mdParse(text); return { ...o, blocks: Array.isArray(m.blocks) ? m.blocks : [] }; }
  if (o.kind === 'text') return { ...o, text };
  if (o.kind === 'csv') { const D = isNode ? require('./read-display') : PARTS; const r = D.csvRows(text, v.sep, MOBILE_FILE_ROWS); return { ...o, cut: o.cut || r.more, rows: r.rows }; }
  if (o.kind === 'html') return { ...o, cut: v.cut === true, html: String(v.text || '') }; // 중간에서 자르면 문서가 깨진다. 맥이 1MB 로 잘라 준 그대로
  if (o.kind === 'img') return typeof v.data === 'string' && /^data:image\/[a-z+]+;base64,/.test(v.data) ? { ...o, data: v.data, thumb: v.thumb === true } : card('');
  if (o.kind === 'office') return Array.isArray(v.sheets) ? { ...o, sheets: v.sheets.filter((x) => x && typeof x.html === 'string').map((x) => ({ name: str(x.name, 80), html: x.html })) } : typeof v.html === 'string' ? { ...o, html: v.html } : card('');
  if (o.kind === 'pdf') return !(v.bytes instanceof Uint8Array) ? card('') : v.bytes.length > MOBILE_PDF_MAX ? card('big') : { ...o, pdf: Buffer.from(v.bytes.buffer, v.bytes.byteOffset, v.bytes.length).toString('base64') };
  return card(v.why);
}
const MOBILE_CALLS = {
  'mobile:ws-list': { ws: -1, args: () => [] },
  'talk:get': { ws: 'id', args: (a) => [{ id: id64(a[0] && a[0].id), key: str(a[0] && a[0].key, 160) }], out: (v) => (v && typeof v === 'object' ? { key: str(v.key, 160), same: v.same === true, items: Array.isArray(v.items) ? v.items.map(mobileUserItem) : [], more: v.more === true, live: typeof v.live === 'string' ? v.live : '', surf: v.surf === undefined ? null : v.surf, kids: mobileKidLabels(v.kids) } : null) },
  'ws:activate': { ws: 0, args: (a) => [id64(a[0])] },
  // 권한 질문 상자 읽기: 맥 main 이 터미널 화면에서 읽어 서명과 함께 준다(R4: 폴더 신뢰·원격 동의는 termPerm 이 고르지 않는다)
  'mobile:perm': { ws: 0, answer: true, args: (a) => [id64(a[0])], out: (v) => (v && typeof v === 'object' && typeof v.sig === 'string' ? { sig: str(v.sig, 64), kind: v.kind === 'resume' ? 'resume' : '', title: str(v.title, 400), desc: Array.isArray(v.desc) ? v.desc.slice(0, 20).map((x) => str(x, 400)) : [], q: str(v.q, 400), body: Array.isArray(v.body) ? v.body.slice(-40).map((x) => str(x, 400)) : [], opts: Array.isArray(v.opts) ? v.opts.slice(0, 6).map((o) => ({ lines: Array.isArray(o && o.lines) ? o.lines.slice(0, 4).map((x) => str(x, 200)) : [], kind: str(o && o.kind, 16) })) : [] } : null) },
  'read:send': { ws: 'id', args: (a) => { const o = a[0]; if (!o || typeof o !== 'object' || typeof o.text !== 'string' || o.text.length > MOBILE_TEXT_MAX) return null; const tk = Array.isArray(o.tokens) ? o.tokens : []; if (tk.length > MOBILE_ATT_MAX || !tk.every((t) => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t))) return null; if (!o.text.trim() && !tk.length) return null; const r = { id: id64(o.id), text: o.text }; if (tk.length) r.tokens = tk.slice(); if (o.now === true) r.now = true; return [r]; } }, // 사진은 read:paste-bytes 가 준 표(tokens)로만
  'read:paste-bytes': { ws: 0, args: (a) => { const b = mobileImgBytes(a[1]); return b ? [id64(a[0]), b] : null; }, out: (v) => (v && typeof v === 'object' ? { ok: v.ok === true, token: str(v.token, 64), reason: str(v.reason, 24), thumb: typeof v.thumb === 'string' && v.thumb.startsWith('data:image/png;base64,') ? v.thumb.slice(0, 400000) : '' } : null) }, // 폰 사진 붙이기: base64 JPEG·PNG 만
  'read:paste-drop': { ws: 0, args: (a) => (typeof a[1] === 'string' && /^[a-f0-9]{32}$/.test(a[1]) ? [id64(a[0]), a[1]] : null) },
  'read:stop': { ws: 0, args: (a) => [id64(a[0]), a[1] === true], out: (v) => (v === true || v === false ? v : v && typeof v === 'object' ? { ok: v.ok === true, reason: str(v.reason, 40), restored: typeof v.restored === 'string' ? v.restored : '' } : null) }, // 둘째 값: 폰 입력창이 비어 있다. 그때만 맥 입력줄에 되돌아온 글을 비우고 폰으로 돌려준다(남으면 다음 보내기가 막힌다)
  'read:perm-pick': { ws: 0, answer: true, args: (a) => [id64(a[0]), Number.isInteger(a[1]) ? a[1] : -1, str(a[2], 64)] }, // 셋째 값은 폰에 준 질문 표(해시), main 이 맥의 원문 sig 로 바꾼다
  // 답 속 파일 열어 보기(R28): 폰은 맥이 답에 붙인 표(토큰)만 낸다. 맥이 그 표로 경로를 찾아 다시 판정한다
  'files:read': { ws: 0, args: (a) => (typeof a[1] === 'string' && /^[0-9a-f]{24}$/.test(a[1]) ? [id64(a[0]), a[1]] : null), out: mobileFileOut },
  // 대화 만들기·관리(R26). 첫 값은 늘 그 칸의 작업 공간 id 다(칸 검사 R9 를 같은 길로 받는다). 폴더·경로는 받지 않는다
  'mobile:chat-new': { ws: 0, mac: true, args: (a) => [id64(a[0])], out: chatOut },
  'mobile:chat-name': { ws: 0, args: (a) => (typeof a[1] === 'string' && a[1].trim() ? [id64(a[0]), a[1].slice(0, 200)] : null), out: chatOut },
  'mobile:chat-close': { ws: 0, mac: true, args: (a) => [id64(a[0]), a[1] === true], out: chatOut }, // 둘째 값: 일하는 중이어도 닫겠다고 폰에서 골랐다
  'mobile:greet': { ws: 0, args: (a) => [id64(a[0])], out: (v) => (Array.isArray(v) ? v.slice(0, 12).map((x) => ({ title: str(x && x.title, 60), prompt: str(x && x.prompt, 120) })) : []) }, // 먼저 말 걸기에 권할 일(R27)
  'mobile:past': { ws: 0, args: (a) => [id64(a[0])], out: (v) => (Array.isArray(v) ? v.slice(0, MOBILE_PAST_MAX).map((x) => ({ sid: str(x && x.sid, 36), title: str(x && x.title, 120), at: x && Number.isFinite(x.at) ? x.at : 0 })) : []) },
  'mobile:past-open': { ws: 0, mac: true, args: (a) => (typeof a[1] === 'string' && SID_RE.test(a[1]) ? [id64(a[0]), a[1], a[2] === true] : null), out: chatOut }, // 셋째 값: 다른 곳에서 열려 있을 수 있어도 열겠다고 폰에서 골랐다
  // 프로젝트(R29): 폴더 경로·지침·메모리는 보내지 않는다. 폰이 보내는 것은 이름·설명·프로젝트 열쇠·세션 id 뿐이다
  'mobile:pj-list': { ws: 0, args: (a) => [id64(a[0])], out: (v) => (v && v.ok === true && Array.isArray(v.list) ? { ok: true, list: v.list.filter((x) => x && x.archived !== true).map((x) => ({ key: str(x.key, 120), name: str(x.name, 120), desc: str(x.desc, 120), at: Number.isFinite(x.at) ? x.at : 0, wait: x.wait | 0, busy: x.busy | 0 })) } : { ok: false, list: [] }) },
  'mobile:pj-one': { ws: 0, args: (a) => (pjKeyOk(a[1]) ? [id64(a[0]), a[1]] : null), out: (v) => (v && v.ok === true ? { ok: true, name: str(v.name, 120), desc: str(v.desc, 120), chats: (Array.isArray(v.chats) ? v.chats : []).slice(0, MOBILE_PAST_MAX).map((x) => ({ id: x.id ? id64(x.id) : '', sid: str(x.sid, 36), title: str(x.title, 120), at: Number.isFinite(x.at) ? x.at : 0 })) } : { ok: false, reason: str(v && v.reason, 40) }) },
  'mobile:pj-make': { ws: 0, mac: true, args: (a) => (typeof a[1] === 'string' && a[1].trim() ? [id64(a[0]), a[1].slice(0, 200), typeof a[2] === 'string' ? a[2].slice(0, 400) : ''] : null), out: (v) => ({ ok: !!v && v.ok === true, reason: str(v && v.reason, 40), key: str(v && v.key, 120) }) },
  'mobile:pj-chat': { ws: 0, mac: true, args: (a) => (pjKeyOk(a[1]) ? [id64(a[0]), a[1]] : null), out: chatOut },
  'mobile:pj-past': { ws: 0, mac: true, args: (a) => (pjKeyOk(a[1]) && SID_RE.test(String(a[2])) ? [id64(a[0]), a[1], String(a[2]), a[3] === true] : null), out: chatOut },
  'mobile:forget-me': { ws: -1, args: () => [] }, // 폰이 스스로 연결을 끊는다(맥 기기 목록에서도 지움)
  'mobile:push-key': { ws: -1, args: () => [] }, // 푸시 구독에 쓸 맥의 VAPID 공개 열쇠
  'mobile:push-sub': { ws: -1, args: (a) => (a[0] === null ? [null] : mobilePushSubOk(a[0]) ? [mobilePushSubOk(a[0])] : null) }, // 이 폰의 푸시 구독을 적거나(null 이면) 지운다
  'read:ask-answer': { ws: 0, answer: true, args: (a) => { const p = a[1]; if (!p || typeof p !== 'object') return null; if (p.action === 'terminal') return null; return [id64(a[0]), { askId: str(p.askId, 160), action: p.action === 'chat' ? 'chat' : 'answer', picks: picks(p.picks) }]; } },
  'mobile:conn-act': { ws: 0, answer: true, args: (a) => (['go', 'skip', 'stop', 'open', 'resume'].includes(a[2]) ? [id64(a[0]), str(a[1], 64), a[2]] : null), out: (v) => ({ ok: !!v && v.ok === true, reason: str(v && v.reason, 16) }) }, // 맥 창이 필요한 동작은 맥이 다시 거른다(connPhoneActOk)
  'mobile:conn-logo': { ws: 0, args: (a) => [id64(a[0]), str(a[1], 64)], out: (v) => (typeof v === 'string' && v.length <= 100000 && /^data:image\/(png|jpeg|gif|x-icon|vnd\.microsoft\.icon|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : '') }, // 연결 카드의 서비스 로고
  'mobile:conn-rows': { ws: 0, args: (a) => [id64(a[0])], out: (v) => (v && v.ok === true ? { ok: true, mac: (Array.isArray(v.mac) ? v.mac : []).map((x) => ({ k: str(x.k, 16), state: str(x.state, 8) })), svcOk: v.svcOk === true, svc: (Array.isArray(v.svc) ? v.svc : []).slice(0, 60).map((x) => ({ label: str(x.label, 60), state: str(x.state, 8), web: x.web === true })) } : { ok: false }) },
  'read:sask-answer': { ws: 0, answer: true, args: (a) => { const p = a[1]; if (!p || typeof p !== 'object') return null; const v = p.values && typeof p.values === 'object' && !Array.isArray(p.values) ? Object.fromEntries(Object.entries(p.values).slice(0, 4).map(([k, x]) => [String(k).slice(0, 32), String(x).slice(0, 400)])) : {}; return [id64(a[0]), { askId: str(p.askId, 64), action: p.action === 'skip' ? 'skip' : 'answer', values: v }]; } },
};
// Tailscale serve 상태(JSON 글)에서 이 포트가 아닌 다른 것이 「/」를 쓰고 있는지
function mobileServeBusy(out, port) {
  let j = null; try { j = JSON.parse(String(out || '')); } catch { return false; }
  const web = j && typeof j === 'object' && j.Web && typeof j.Web === 'object' ? j.Web : {};
  for (const k of Object.keys(web)) {
    const h = web[k] && web[k].Handlers && web[k].Handlers['/'];
    if (h && !(typeof h.Proxy === 'string' && h.Proxy.replace(/\/$/, '') === `http://127.0.0.1:${port}`)) return true;
  }
  return false;
}
// tailscale CLI 출력에서 Serve 켜기 주소를 뽑는다(login.tailscale.com 의 https 주소만)
function mobileTsEnableLink(out) {
  const m = String(out || '').match(/https:\/\/login\.tailscale\.com\/[A-Za-z0-9._~\/?&=%-]{1,300}/);
  return m ? m[0] : '';
}
// 폰 브라우저가 준 푸시 구독의 모양을 본다. 맥이 아무 주소로나 요청을 보내지 않게 알려진 푸시 서버만 받는다
const MOBILE_PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
function mobilePushSubOk(s) {
  if (!s || typeof s !== 'object' || typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || !s.keys || typeof s.keys !== 'object') return null;
  let u = null; try { u = new URL(s.endpoint); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !MOBILE_PUSH_HOSTS.some((re) => re.test(u.hostname))) return null;
  const { p256dh, auth } = s.keys;
  if (typeof p256dh !== 'string' || !/^[A-Za-z0-9_-]{86,88}={0,2}$/.test(p256dh) || typeof auth !== 'string' || !/^[A-Za-z0-9_-]{22,24}={0,2}$/.test(auth)) return null;
  return { endpoint: u.href, keys: { p256dh: p256dh.replace(/=+$/, ''), auth: auth.replace(/=+$/, '') } };
}
// 앱 알림 한 건을 폰 푸시로 보낼지와 그 내용. 답 기다림(wait)과 내가 맡긴 일의 끝(done)만, 그 기기가 볼 수 있는 칸만. b 는 답 미리 보기(R33)
function mobilePushPick(n, dev) {
  if (!n || typeof n !== 'object' || n.kind !== 'turn' || !dev || !mobilePushSubOk(dev.push)) return null;
  const k = n.cls === 'wait' || (!n.cls && n.wait === true) ? 'wait' : n.cls === 'mine' ? 'done' : null;
  if (!k || !mobileSpaceOk(n.space || 'me', dev)) return null;
  return { k, n: typeof n.name === 'string' ? n.name.slice(0, 80) : '', ws: typeof n.ws === 'string' ? n.ws.slice(0, 64) : '', b: String((typeof n.say === 'string' ? n.say : n.l1) || '').slice(0, 400) };
}
// 폰이 보낸 사진(base64)을 바이트로. JPEG·PNG 머리만, 3MB 까지(폰이 긴 변 2048 로 줄여 보낸다). node 에서만 쓴다(main 의 판정)
const MOBILE_ATT_MAX = 4; const MOBILE_IMG_MAX = 3 * 1024 * 1024;
function mobileImgBytes(s) {
  if (typeof s !== 'string' || s.length > Math.ceil(MOBILE_IMG_MAX / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s) || typeof Buffer === 'undefined') return null;
  const b = Buffer.from(s, 'base64');
  if (b.length < 8 || b.length > MOBILE_IMG_MAX) return null;
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return jpg || png ? new Uint8Array(b.buffer, b.byteOffset, b.length) : null;
}
function mobileCallOut(name, v) {
  const c = Object.prototype.hasOwnProperty.call(MOBILE_CALLS, name) ? MOBILE_CALLS[name] : null;
  if (c && c.out) return c.out(v);
  if (v === true || v === false) return v;
  return v && typeof v === 'object' ? { ok: v.ok === true, reason: str(v.reason, 40) } : null;
}
// 맥이 폰으로 흘려보내도 되는 알림 채널(R6). 값은 폰에 넘길 인자를 다듬는다.
const MOBILE_EVENTS = {
  'surf:changed': (a) => [id64(a[0])],
  'ws:changed': () => [],
  'notice:toast': (a) => [a[0] && typeof a[0] === 'object' ? { kind: str(a[0].kind, 32), ws: id64(a[0].ws), space: str(a[0].space, 64), name: str(a[0].name, 200), l1: str(a[0].l1, 400), l2: str(a[0].l2, 400), wait: a[0].wait === true } : null],
};

// 요청 한 건을 판정한다. req: { name, args }, dev: { company, answer }, wsSpace: id → 'me'|'company/…'|undefined
// 맥의 확인 창(종료·닫기·다시 시작)이 막는 부름: 보내기·멈추기·질문에 답하기(R24)
function mobileNeedsMac(name) { const c = Object.prototype.hasOwnProperty.call(MOBILE_CALLS, name) ? MOBILE_CALLS[name] : null; return !!c && (name === 'read:send' || name === 'read:stop' || c.answer === true || c.mac === true) && name !== 'mobile:perm'; }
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
  // 칸 판정: 작업 공간 알림은 그 작업 공간의 칸, 앱 알림은 적힌 칸(없으면 개인 칸)
  let sp = 'me';
  if (ch === 'surf:changed') sp = typeof wsSpace === 'function' ? wsSpace(out[0]) : undefined;
  else if (ch === 'notice:toast') { if (!out[0]) return null; sp = out[0].space || (out[0].ws ? (typeof wsSpace === 'function' ? wsSpace(out[0].ws) : undefined) : 'me'); }
  if (!sp || !mobileSpaceOk(sp, dev)) return null;
  return { ch, args: out };
}
// 작업 공간 목록: 폰에 보일 칸만, 경로·폴더는 빼고(R7) 보일 것만 남긴다
// 연결 카드(connect-card R9): 종류·이름·걸음만. 주소·서버 이름·계정은 보내지 않는다
function mobileConn(c) { return c && typeof c === 'object' ? { id: str(c.id, 64), k: str(c.k, 16), label: str(c.label, 40), step: str(c.step, 8), go: c.go === true, web: c.web === true, err: str(c.err, 8), pane: c.pane === true, wait: c.wait === true, logo: c.logo === true } : null; }
function mobileWsView(list, dev, pjName) { // pjName(칸, 열쇠): 사용자가 만든 프로젝트의 이름(R29). 일감(옛 분류)이면 ''
  return (Array.isArray(list) ? list : []).filter((w) => w && mobileSpaceOk(w.space || 'me', dev)).map((w) => ({
    id: id64(w.id), title: str(w.title, 200), space: w.space || 'me', breed: dogBreed(w), // 맥 띠와 같은 규칙으로 정한 강아지(폰은 계산하지 않는다)
   
    conn: mobileConn(w.conn), state: str(w.ux || w.state, 24), bg: Number.isInteger(w.bg) ? w.bg : 0, parentId: w.parentId ? id64(w.parentId) : null, depth: Number.isInteger(w.depth) ? w.depth : 0,
    role: mobileChatRole(list, w.id, pjName), done: w.done === true, doneAt: Number.isFinite(w.doneAt) ? w.doneAt : null, grp: w.done === true ? str((doneGroups([w])[0] || {}).label, 80) : '', reports: Number.isInteger(w.reports) ? w.reports : 0,
    ...pjOf(w, pjName),
  }));
}

// ---- 짝짓기와 열쇠 ----
const MOBILE_PAIR_CODE_MS = 5 * 60 * 1000; // QR 의 한 번 쓰는 코드는 5분
const MOBILE_TICKET_MS = 10 * 60 * 1000; // 맥에서 정한 짝짓기 결과를 폰이 받아 갈 수 있는 시간
const MOBILE_PAIR_CODE_RE = /^[A-Za-z0-9_-]{22,64}$/;
const MOBILE_KEY_RE = /^[A-Za-z0-9_-]{40,128}$/;
const MOBILE_DEV_NAME_MAX = 40;
const MOBILE_DEVICES_MAX = 8;
const MOBILE_KEY_IDLE_MS = 30 * 24 * 3600 * 1000; // 30일 동안 안 쓰면 열쇠가 만료된다
const MOBILE_FAIL_MAX = 5; const MOBILE_FAIL_WINDOW_MS = 60 * 1000; const MOBILE_LOCK_MS = 5 * 60 * 1000;
// 코드 하나를 쓴다: 맞고, 5분 안이고, 아직 안 썼을 때만. 돌려주는 pair 는 다음 상태(쓰면 비운다)
// 손으로 치는 짧은 코드(홈 화면 앱은 사파리와 저장소가 따로라 QR 로 연 사파리의 열쇠를 못 쓴다). 헷갈리는 0·O·1·I·L 은 뺀다
const MOBILE_PAIR_SHORT_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MOBILE_PAIR_SHORT_RE = /^[A-HJKMNP-Z2-9]{8}$/;
function mobilePairShortNorm(s) { return typeof s === 'string' ? s.toUpperCase().replace(/[\s-]/g, '').slice(0, 16) : ''; }
function mobilePairUse(pair, code, now) {
  const short = mobilePairShortNorm(code);
  const isShort = MOBILE_PAIR_SHORT_RE.test(short);
  if (!pair || typeof code !== 'string' || !(MOBILE_PAIR_CODE_RE.test(code) || isShort)) return { ok: false, pair };
  if (pair.used || !(now - pair.at >= 0 && now - pair.at <= MOBILE_PAIR_CODE_MS)) return { ok: false, pair: null };
  if (isShort ? !(typeof pair.short === 'string' && mobileSafeEq(pair.short, short)) : !mobileSafeEq(pair.code, code)) return { ok: false, pair };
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
    out.push({ id: d.id, name: mobileDevName(d.name), hash: d.hash, created: Number.isFinite(d.created) ? d.created : 0, last: Number.isFinite(d.last) ? d.last : 0, company: d.company === true, answer: d.answer !== false, ...(mobilePushSubOk(d.push) ? { push: mobilePushSubOk(d.push) } : {}) });
    if (out.length >= MOBILE_DEVICES_MAX) break;
  }
  return out;
}
function mobileSafeEq(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

const api = { MOBILE_CALLS, mobileGreetList, MOBILE_PAST_MAX, mobileChatName, mobileChatRole, mobileResumeMenu, mobileCallOut, MOBILE_ATT_MAX, mobileImgBytes, MOBILE_PAIR_SHORT_ABC, MOBILE_PAIR_SHORT_RE, mobilePairShortNorm, mobilePushSubOk, mobilePushPick, mobileServeBusy, mobileTsEnableLink, MOBILE_EVENTS, MOBILE_TEXT_MAX, MOBILE_PAIR_CODE_MS, MOBILE_TICKET_MS, MOBILE_PAIR_CODE_RE, MOBILE_KEY_RE, MOBILE_DEVICES_MAX, MOBILE_KEY_IDLE_MS, MOBILE_FAIL_MAX, MOBILE_LOCK_MS, mobileCallCheck, mobileNeedsMac, mobileSpaceOk, mobileEventOut, mobileWsView, mobilePairUse, mobileDevName, mobileKeyFind, mobileFailStep, mobileLocked, mobileDevicesClean, mobileSafeEq };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
