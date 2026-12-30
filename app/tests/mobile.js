'use strict';
// @MX:NOTE 모바일 화면(폰) 요청 판정: 허용 목록, 인자 다듬기, 칸 가리기, 짝짓기 코드·열쇠, 잠깐 막기
// @MX:SPEC docs/specs/mobile.md
const { assert, L, t, ta, srcText, fs, path, APP_DIR } = require('./helpers');

const me = (id) => (id === 'w1' ? 'me' : id === 'c1' ? 'company/acme' : undefined);
const dev = { id: 'abcdef0123456789', company: false, answer: true };

t('모바일: 허용 목록에 없는 채널은 거절한다(터미널·파일·설정·메뉴 고르기 포함)', () => {
  for (const name of ['agents:get', 'profile:get', 'schedules:get', 'kidask:answer', 'pty:write', 'pty:start', 'ws:close', 'read:menu-pick', 'read:survey-pick', 'mobile:revoke', 'mobile:set-device', 'files:list', 'toString', '__proto__', 'constructor']) {
    assert.strictEqual(L.mobileCallCheck({ name, args: ['w1'] }, dev, me).reason, 'not-allowed', name);
  }
  assert.strictEqual(L.mobileCallCheck(null, dev, me).ok, false);
});
t('모바일: 작업 공간 인자는 칸을 본다(회사 칸은 기기에서 켠 때만, 없는 id 는 거절)', () => {
  assert.strictEqual(L.mobileCallCheck({ name: 'talk:get', args: [{ id: 'w1', key: '' }] }, dev, me).ok, true);
  assert.strictEqual(L.mobileCallCheck({ name: 'talk:get', args: [{ id: 'c1' }] }, dev, me).reason, 'space');
  assert.strictEqual(L.mobileCallCheck({ name: 'talk:get', args: [{ id: 'c1' }] }, { ...dev, company: true }, me).ok, true);
  assert.strictEqual(L.mobileCallCheck({ name: 'read:stop', args: ['zz'] }, dev, me).reason, 'no-ws');
});
t('모바일: 보내기는 빈 글·너무 긴 글을 거절하고, 이미지 표는 맥이 준 모양만, auto 는 넘기지 않는다', () => {
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '  ' }] }, dev, me).reason, 'bad-args');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: 'x'.repeat(L.MOBILE_TEXT_MAX + 1) }] }, dev, me).reason, 'bad-args');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '안녕', tokens: ['a'] }] }, dev, me).reason, 'bad-args', '이상한 표는 거절');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '', tokens: Array(5).fill(0).map((_, i) => String(i).repeat(32)) }] }, dev, me).reason, 'bad-args', '사진은 4장까지');
  const tk = 'ab'.repeat(16);
  const r = L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '안녕', tokens: [tk], auto: true, now: true }] }, dev, me);
  assert.deepStrictEqual(r.args, [{ id: 'w1', text: '안녕', tokens: [tk], now: true }]);
  assert.ok(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '', tokens: [tk] }] }, dev, me).ok, '사진만 보내기');
});

t('모바일: 답 위의 하위 세션 라벨은 시각·id·제목·완료만 넘긴다(child R41)', () => {
  const o = L.mobileCallOut('talk:get', { key: 'k', items: [], kids: [{ at: 5, list: [{ id: 'kid-0001', title: '제목', done: true, cwd: '/secret' }, { title: 'x' }] }, { at: 'x', list: [] }, null] });
  assert.deepStrictEqual(o.kids, [{ at: 5, list: [{ id: 'kid-0001', title: '제목', done: true }] }]);
  assert.deepStrictEqual(L.mobileCallOut('talk:get', { key: 'k', items: [] }).kids, []);
});
t('모바일: 사진 붙이기는 base64 JPEG·PNG 머리만, 3MB 까지 받는다', () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]).toString('base64');
  const r = L.mobileCallCheck({ name: 'read:paste-bytes', args: ['w1', jpg] }, dev, me);
  assert.ok(r.ok && r.args[1] instanceof Uint8Array && r.args[1].length === 104);
  assert.strictEqual(L.mobileImgBytes(Buffer.from('GIF89a' + 'x'.repeat(20)).toString('base64')), null, 'GIF 등은 거절');
  assert.strictEqual(L.mobileImgBytes('not base64!'), null);
  assert.strictEqual(L.mobileImgBytes(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3 * 1024 * 1024)]).toString('base64')), null, '3MB 넘으면 거절');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:paste-bytes', args: ['c1', jpg] }, dev, me).reason, 'space', '회사 칸은 켠 기기만');
  const o = L.mobileCallOut('read:paste-bytes', { ok: true, token: 'ab'.repeat(16), w: 10, path: '/secret', thumb: 'data:image/png;base64,AA' });
  assert.deepStrictEqual(Object.keys(o).sort(), ['ok', 'reason', 'thumb', 'token']);
});
t('모바일: 질문 답하기는 기기에서 허용한 때만, 「터미널에서」 답은 거절한다', () => {
  assert.strictEqual(L.mobileCallCheck({ name: 'read:perm-pick', args: ['w1', 0, 'sig'] }, { ...dev, answer: false }, me).reason, 'no-answer');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:perm-pick', args: ['w1', 0, 'sig'] }, dev, me).ok, true);
  assert.strictEqual(L.mobileCallCheck({ name: 'read:ask-answer', args: ['w1', { askId: 'a', action: 'terminal' }] }, dev, me).reason, 'bad-args');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:stop', args: ['w1', true] }, dev, me).args[1], true); // 폰 입력창이 비었을 때만 맥 입력줄에 되돌아온 글을 비운다(R18). 글자 그대로의 true 만 받는다
  for (const v of ['true', 1, {}, undefined]) assert.strictEqual(L.mobileCallCheck({ name: 'read:stop', args: ['w1', v] }, dev, me).args[1], false);
});
t('모바일: 작업 공간 목록은 경로를 빼고, 회사 칸은 켠 기기에만 보인다', () => {
  const list = [{ id: 'w1', title: 'A', space: 'me', path: '~/x', ux: 'busy', loc: '/Users/x' }, { id: 'c1', title: 'B', space: 'company/acme', path: '~/y' }];
  const v = L.mobileWsView(list, dev);
  assert.strictEqual(v.length, 1); assert.strictEqual(v[0].state, 'busy');
  assert.ok(!('path' in v[0]) && !('loc' in v[0]));
  assert.strictEqual(L.mobileWsView(list, { ...dev, company: true }).length, 2);
  const brd = (o) => { const w = { id: '00000000000000ab', title: 'K', space: 'me', depth: 0, ...o }; const b = L.mobileWsView([w], dev)[0].breed; assert.strictEqual(b, L.dogBreed(w)); return b; }; // 강아지(R16): 맥 띠와 같은 규칙
  assert.strictEqual(brd({ breed: 'corgi' }), 'corgi'); assert.ok(L.DOG_SUB.includes(brd({}))); assert.ok(L.DOG_SUB.includes(brd({ breed: '../x' })));
  const grp = (o) => L.mobileWsView([{ id: 'k', title: 'K', space: 'me', depth: 0, ...o }], dev)[0].grp; // 완료 묶음 이름(R26): 맥과 같은 규칙, 경로는 폴더 이름만
  assert.deepStrictEqual([grp({ done: true, project: 'maru/mobile', path: '~/work/x' }), grp({ done: true, path: '~/work/iam' }), grp({ done: true }), grp({ path: '~/work/iam' })], ['maru/mobile', 'iam', '', '']);
});
t('모바일: 맥 알림은 허용된 채널만, 회사 칸 작업 공간의 알림은 막는다', () => {
  assert.strictEqual(L.mobileEventOut('pty:data', ['w1', 'x'], dev, me), null);
  assert.deepStrictEqual(L.mobileEventOut('surf:changed', ['w1'], dev, me), { ch: 'surf:changed', args: ['w1'] });
  assert.strictEqual(L.mobileEventOut('surf:changed', ['c1'], dev, me), null);
  assert.deepStrictEqual(L.mobileEventOut('ws:changed', [], dev, me).args, []);
  const n = { kind: 'turn', ws: 'w1', space: 'me', name: '정리', l1: '끝났어요', l2: '', wait: false, target: { t: 'ws' } };
  assert.deepStrictEqual(L.mobileEventOut('notice:toast', [n], dev, me).args[0], { kind: 'turn', ws: 'w1', space: 'me', name: '정리', l1: '끝났어요', l2: '', wait: false });
  assert.strictEqual(L.mobileEventOut('notice:toast', [{ ...n, ws: 'c1', space: 'company/acme' }], dev, me), null);
  assert.strictEqual(L.mobileEventOut('notice:toast', [{ kind: 'mem', space: 'company/acme' }], dev, me), null);
  assert.ok(L.mobileEventOut('notice:toast', [{ kind: 'mem' }], dev, me));
  assert.strictEqual(L.mobileEventOut('notice:toast', [null], dev, me), null);
});
t('모바일: 답은 채널마다 보낼 것만 남긴다(대화의 브랜치·컨텍스트는 빼고, 그 밖은 성공 여부만)', () => {
  const v = L.mobileCallOut('talk:get', { key: 'k', items: [{ role: 'user' }], more: false, ctx: { pct: 3 }, git: 'main', model: 'opus', live: '', surf: null });
  assert.deepStrictEqual(Object.keys(v).sort(), ['items', 'key', 'kids', 'live', 'more', 'same', 'surf']);
  assert.strictEqual(L.mobileCallOut('talk:get', { key: 'k', same: true }).same, true); // 폰이 2초마다 다시 읽을 때 기록이 그대로면 목록을 다시 받지 않는다
  assert.strictEqual(L.mobileCallCheck({ name: 'talk:get', args: [{ id: 'w1', key: 'x'.repeat(100) }] }, dev, me).args[0].key.length, 100); // 맥의 기록 key(세션 id·시각·크기)를 자르지 않는다
  assert.deepStrictEqual(L.mobileCallOut('read:send', { ok: false, reason: 'busy', path: '/Users/x' }), { ok: false, reason: 'busy' });
  assert.strictEqual(L.mobileCallOut('read:stop', true), true); assert.deepStrictEqual(L.mobileCallOut('read:stop', { ok: true, restored: '글', path: '/x' }), { ok: true, reason: '', restored: '글' });
  assert.strictEqual(L.mobileCallOut('read:stop', '/Users/x'), null);
});
t('모바일: 짝짓기 코드는 5분 안에 한 번만 쓴다', () => {
  const code = 'A'.repeat(32); const p = { code, at: 1000, used: false };
  assert.strictEqual(L.mobilePairUse(p, 'B'.repeat(32), 2000).ok, false);
  assert.strictEqual(L.mobilePairUse(p, 'B'.repeat(32), 2000).pair, p);
  const ok = L.mobilePairUse(p, code, 2000); assert.strictEqual(ok.ok, true); assert.strictEqual(ok.pair, null);
  assert.strictEqual(L.mobilePairUse(ok.pair, code, 2000).ok, false);
  assert.strictEqual(L.mobilePairUse(p, code, 1000 + L.MOBILE_PAIR_CODE_MS + 1).ok, false);
  assert.strictEqual(L.mobilePairUse(p, 'short', 2000).ok, false);
});
t('모바일: 열쇠는 해시로 찾고 30일 안 쓰면 만료, 틀리면 다섯 번에 잠깐 막는다', () => {
  const h = 'a'.repeat(64); const ds = [{ id: 'abcdef0123456789', hash: h, created: 0, last: 1000 }];
  assert.strictEqual(L.mobileKeyFind(ds, h, 2000).id, 'abcdef0123456789');
  assert.strictEqual(L.mobileKeyFind(ds, 'b'.repeat(64), 2000), null);
  assert.strictEqual(L.mobileKeyFind(ds, h, 1000 + L.MOBILE_KEY_IDLE_MS + 1), null);
  let st = null; for (let i = 0; i < L.MOBILE_FAIL_MAX; i++) st = L.mobileFailStep(st, 5000 + i, true);
  assert.strictEqual(L.mobileLocked(st, 6000), true);
  assert.strictEqual(L.mobileLocked(st, 5000 + L.MOBILE_LOCK_MS + 10), false);
});
t('모바일: 저장된 기기 목록의 모양을 다시 본다(깨진 줄은 버리고 회사 칸은 기본 끔)', () => {
  const v = L.mobileDevicesClean([{ id: 'abcdef01', hash: 'f'.repeat(64), name: '<b>내 폰</b>' }, { id: 'X', hash: 'f'.repeat(64) }, null, { id: 'abcdef02', hash: 'zz' }]);
  assert.strictEqual(v.length, 1); assert.strictEqual(v[0].company, false); assert.strictEqual(v[0].answer, true); assert.strictEqual(v[0].name, 'b내 폰/b');
});
t('모바일: fromMain 은 모바일 표지 이벤트를 mobile.js 의 확인에만 맡기고, 맥 화면용 mobile:* IPC 는 폰 이벤트를 받지 않는다', () => {
  const s = srcText('main.js');
  assert.ok(/function fromMain\(e\) \{\n[^\n]*\n  const mv = MOB\.mobileEventVerdict\(e\); if \(mv !== null\) return mv;/.test(s));
  assert.ok(/const fromMac = \(e\) => \{[^\n]*SYS\.fromMain\(e\) && !\(e && e\[MARK\]\)/.test(s));
  assert.ok(!/mobileMark|MARK,/.test(s.slice(s.indexOf('Object.assign(module.exports, { mobileEventVerdict'), s.indexOf('Object.assign(module.exports, { mobileEventVerdict') + 120)), '표지 자체는 내보내지 않는다');
  assert.ok(/tailscale-funnel-request/.test(s), 'funnel 요청은 받지 않는다');
  assert.ok(/server\.listen\(cfg\.port, '127\.0\.0\.1'\)/.test(s), '서버는 루프백에만 귀를 연다(R5)');
});

t('모바일: 권한 질문은 원문 sig 대신 짧은 표만 폰에 주고, 설명(desc 줄들)은 줄 그대로 보낸다', () => {
  const o = L.mobileCallOut('mobile:perm', { sig: 'a'.repeat(32), title: 'T', desc: ['줄1', '줄2'], q: 'Q', body: [], opts: [{ lines: ['Yes'], kind: 'yes' }] });
  assert.deepStrictEqual(o.desc, ['줄1', '줄2']);
  assert.strictEqual(L.mobileCallOut('mobile:perm', { sig: 'x'.repeat(5000), desc: [] }).sig.length, 64, '긴 sig 는 잘린다');
  const r = L.mobileCallCheck({ name: 'read:perm-pick', args: ['w1', 0, 'z'.repeat(9000)] }, { id: 'd', company: false, answer: true }, () => 'me');
  assert.ok(r.ok && r.args[2].length === 64, '폰이 보낸 셋째 값도 짧은 표만 받는다');
  const s = require('fs').readFileSync(require('path').join(__dirname, '..', 'main', 'mobile.js'), 'utf8');
  assert.ok(/permSigs\.set\(w\.id, \{ tok, raw \}\)/.test(s) && /chk\.args\[2\] = k\.raw/.test(s), 'main 이 표를 맥의 원문 sig 로 바꿔 넘긴다');
  assert.ok(/default-src 'none'/.test(s.match(/\nconst CSP = "([^"]*)"/)[1]) && !/unsafe-/.test(s.match(/\nconst CSP = "([^"]*)"/)[1]), '화면의 CSP 에 unsafe-inline 이 없다');
});

t('모바일: Tailscale serve 는 남의 「/」를 덮지 않고, 켜기 주소는 login.tailscale.com 만 뽑는다', () => {
  assert.strictEqual(L.mobileServeBusy('', 47321), false);
  assert.strictEqual(L.mobileServeBusy(JSON.stringify({ Web: { 'm.x.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47321' } } } } }), 47321), false);
  assert.strictEqual(L.mobileServeBusy(JSON.stringify({ Web: { 'm.x.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } }), 47321), true);
  assert.strictEqual(L.mobileTsEnableLink('Serve is not enabled. To enable, visit:\n\n https://login.tailscale.com/f/serve?node=abc123\n'), 'https://login.tailscale.com/f/serve?node=abc123');
  assert.strictEqual(L.mobileTsEnableLink('visit https://evil.example.com/x'), '');
});

t('모바일 푸시: 알려진 푸시 서버의 https 구독만 받고, 답 기다림·내 일 끝남만 볼 수 있는 칸에 보낸다', () => {
  const k = { p256dh: 'B' + 'A'.repeat(86), auth: 'C'.repeat(22) };
  assert.ok(L.mobilePushSubOk({ endpoint: 'https://web.push.apple.com/QF', keys: k }));
  assert.ok(L.mobilePushSubOk({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: k }));
  for (const e of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://evil.com/x', 'https://web.push.apple.com.evil.com/x', 'https://web.push.apple.com:8443/x', 'https://u:p@web.push.apple.com/x']) assert.strictEqual(L.mobilePushSubOk({ endpoint: e, keys: k }), null, e);
  assert.strictEqual(L.mobilePushSubOk({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'x', auth: k.auth } }), null);
  const sub = L.mobilePushSubOk({ endpoint: 'https://web.push.apple.com/QF', keys: k });
  const d = { id: 'abcdef0123456789', company: false, answer: true, push: sub };
  assert.deepStrictEqual(L.mobilePushPick({ kind: 'turn', cls: 'wait', ws: 'w1', space: 'me', name: 'A' }, d), { k: 'wait', n: 'A', ws: 'w1', b: '' });
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'mine', ws: 'w1', space: 'me', name: 'A', l1: '첫 줄', say: '답 미리 보기' }, d).b, '답 미리 보기');
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'mine', ws: 'w1', space: 'me', name: 'A' }, d).k, 'done');
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'prog', ws: 'w1', space: 'me' }, d), null, '진행 알림은 보내지 않는다');
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'wait', ws: 'c1', space: 'company/acme' }, d), null, '회사 칸은 기본 끔');
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'wait', ws: 'w1', space: 'me' }, { ...d, push: undefined }), null, '구독 없으면 안 보냄');
  assert.strictEqual(L.mobileDevicesClean([{ ...d, hash: 'a'.repeat(64), push: { endpoint: 'https://evil.com/x', keys: k } }])[0].push, undefined, '저장된 이상한 구독은 버린다');
  const r = L.mobileCallCheck({ name: 'mobile:push-sub', args: [{ endpoint: 'https://evil.com/x', keys: k }] }, d, me);
  assert.strictEqual(r.reason, 'bad-args');
  assert.ok(L.mobileCallCheck({ name: 'mobile:push-sub', args: [null] }, d, me).ok, 'null 은 구독 지우기');
});

t('모바일 푸시: 알림 제목은 대화 이름, 본문은 답 미리 보기(R33)', () => {
  const tl = (role, text) => JSON.stringify({ role, at: 1798588800, text });
  const say = (x) => L.noticeTurnSay(tl('user', '해 줘') + '\n' + tl('assistant', x) + '\n');
  assert.strictEqual(say('<!-- maru-react: 👍 -->\n<!-- maru-kid: a1 -->\n고쳤어요 🐾\n\n**로그인**이 [이 파일](/a/b.js)에서 막혔어요.\n```js\nx\n```\n| a | b |\n끝.'), '고쳤어요 🐾 로그인이 이 파일에서 막혔어요. 끝.');
  assert.strictEqual(say('## 결과\n- 하나\n- 둘'), '결과\n하나\n둘');
  const long = say('가'.repeat(300)); assert.ok(Array.from(long).length === 160 && long.endsWith('…'));
  assert.strictEqual(say('열쇠는 sk-ant-api03-' + 'a1B2'.repeat(20)), '', '비밀은 보내지 않는다');
  assert.strictEqual(L.noticeTurnSay(tl('user', '안녕')), null); assert.strictEqual(L.noticeTurnSay(null), null);
  assert.strictEqual(say('고쳤어요.\n\n    DB_PASS=hunter2\n- 가\n    - 나'), '고쳤어요. 가\n나', '들여쓴 코드는 빼고 안쪽 목록은 둔다');
  assert.strictEqual(say('표예요.\n이름 | 값\n--- | ---\nDB | prod\n\n끝.'), '표예요. 끝.');
  assert.strictEqual(say('[위키](https://a.b/x_(y)) 참고'), '위키 참고');
  assert.strictEqual(say('고쳤어요.\nsk-ant-api03-' + 'a1B2'.repeat(20)), '고쳤어요.', '비밀 줄만 뺀다');
  assert.strictEqual(say('```\nx\n```'), null);
  assert.strictEqual(L.mobilePushPick({ kind: 'turn', cls: 'mine', ws: 'w1', space: 'me', l1: '[a](https://x)', say: '' }, { push: { endpoint: 'https://web.push.apple.com/Q', keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'C'.repeat(22) } } }).b, '', '비밀이라 비운 본문은 첫 줄로 되살리지 않는다');
  const on = {}; const shown = [];
  const self = { navigator: { language: 'ko-KR' }, addEventListener: (k, f) => { on[k] = f; }, registration: { showNotification: (t, o) => shown.push([t, o.body, o.tag]) } };
  require('vm').runInNewContext(srcText('renderer/mobile/sw.js'), { self });
  const show = (p) => { on.push({ data: { json: () => p }, waitUntil() {} }); return shown.pop(); };
  assert.deepStrictEqual(show({ k: 'done', n: 'maru2', ws: 'w1', b: '고쳤어요.' }), ['maru2', '고쳤어요.', 'maru-w1']);
  assert.deepStrictEqual(show({ k: 'wait', n: 'maru2', ws: 'w1', b: '지울까요?' }).slice(0, 2), ['maru2 · 답이 필요해요', '지울까요?']);
  assert.deepStrictEqual(show({ k: 'done', n: '마루', b: '내일 회의는 10시예요.' }).slice(0, 2), ['답이 왔어요', '내일 회의는 10시예요.']);
  assert.deepStrictEqual(show({ k: 'done', n: 'maru2' }).slice(0, 2), ['maru2', '답이 왔어요. 눌러서 확인해 보세요.'], '옛 맥 앱이 보낸 푸시');
  assert.strictEqual(show(null)[0], '답이 필요해요');
});

t('모바일 푸시: aes128gcm 본문은 폰 열쇠로 풀리고(RFC 8291), VAPID 서명은 공개 열쇠로 맞는다', () => {
  const crypto = require('crypto');
  const P = require('../main/mobile-push');
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16);
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: P.b64u(ua.getPublicKey()), auth: P.b64u(auth) } };
  const body = P.encrypt(sub, '{"k":"wait"}');
  // 받는 쪽(폰 브라우저)과 같은 순서로 푼다
  const salt = body.subarray(0, 16); const idlen = body[20]; const asPub = body.subarray(21, 21 + idlen); const ct = body.subarray(21 + idlen);
  const h = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const ikm = h(h(auth, ua.computeSecret(asPub)), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const dc = crypto.createDecipheriv('aes-128-gcm', h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
  dc.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([dc.update(ct.subarray(0, ct.length - 16)), dc.final()]);
  assert.strictEqual(pt.subarray(0, pt.length - 1).toString(), '{"k":"wait"}'); assert.strictEqual(pt[pt.length - 1], 2);
  const v = P.vapidNew(); assert.ok(P.vapidOk(v));
  const a = P.vapidAuth(v, sub.endpoint, 'https://github.com/jamm0316/maru');
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(a); assert.ok(m);
  assert.strictEqual(JSON.parse(P.unb64u(m[2])).aud, 'https://web.push.apple.com');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: v.x, y: v.y }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key: pub, dsaEncoding: 'ieee-p1363' }, P.unb64u(m[3])));
  assert.strictEqual(m[4], P.vapidPublic(v));
  const n = require('fs').readFileSync(require('path').join(__dirname, '..', 'main', 'notices.js'), 'utf8');
  assert.ok(/require\('\.\/mobile'\)\.mobileNotify\(\{ \.\.\.e, say: n\.say \}\)/.test(n), '앱 알림이 폰 푸시로도 간다');
});

t('모바일: 홈 화면 앱용 짧은 코드(8자, 헷갈리는 글자 없음)로도 짝짓고, 틀리면 코드를 태우지 않는다', () => {
  const now = 1e12; const pair = { code: 'A'.repeat(32), short: 'K7M2P9QX', at: now, used: false };
  assert.strictEqual(L.mobilePairUse(pair, 'k7m2-p9qx', now + 1000).ok, true, '소문자·하이픈은 맞춘다');
  assert.strictEqual(L.mobilePairUse(pair, 'K7M2P9QY', now).ok, false);
  assert.strictEqual(L.mobilePairUse(pair, 'K7M2P9QY', now).pair, pair, '틀려도 코드는 남는다(잠금이 막는다)');
  assert.strictEqual(L.mobilePairUse(pair, 'K7M2P9QX', now + L.MOBILE_PAIR_CODE_MS + 1).ok, false, '5분 지나면 못 쓴다');
  assert.strictEqual(L.mobilePairUse({ code: 'A'.repeat(32), at: now }, 'K7M2P9QX', now).ok, false, '짧은 코드가 없는 짝짓기는 긴 코드만');
  assert.ok(!/[01ILO]/.test(L.MOBILE_PAIR_SHORT_ABC));
  const s = require('fs').readFileSync(require('path').join(__dirname, '..', 'main', 'mobile.js'), 'utf8');
  assert.ok(!/reason: 'streams'/.test(s) && /endStream\(mine\[k\]\)/.test(s), '흐름 한도에 닿으면 거절하지 않고 오래된 흐름을 닫는다');
});
t('모바일 짝짓기: 답을 놓쳐도 같은 표로 열쇠를 받고, 앱을 다시 켜도 연결이 남는다(실제 서버)', () => {
  const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'mobile-pair-run.js')], { encoding: 'utf8', timeout: 30000 });
  assert.ok(/PAIR-OK/.test(r.stdout || ''), (r.stdout || '') + (r.stderr || '').slice(0, 800));
});
t('폰 연결 창: 닫기가 이어져 있고, 기기가 바뀌면 바로 다시 읽는다. 다른 창의 닫기 단추도 모두 이어져 있다', () => {
  const fs = require('fs'); const dir = require('path').join(__dirname, '..', 'renderer');
  const src = fs.readdirSync(dir).filter((f) => /^(renderer.*|memview)\.js$/.test(f)).map((f) => fs.readFileSync(require('path').join(dir, f), 'utf8')).join('\n');
  const ids = [...fs.readFileSync(require('path').join(dir, 'index.html'), 'utf8').matchAll(/<button[^>]*\bid="([a-z]+-close)"/g)].map((m) => m[1]);
  assert.ok(ids.includes('mob-close') && ids.length > 4);
  for (const id of ids) assert.ok(src.includes("$('" + id + "').addEventListener('click'") || src.includes("$('" + id + "').onclick"), id + ' 에 누름 처리가 없다');
  assert.ok(/onMobileChanged\(\(v\) => \{[\s\S]{0,400}mobLoad\(false\)/.test(src));
});
t('모바일 말풍선: 문단마다 하나, 목록은 앞 문단에, 제목은 한 덩어리, 화면 블록은 넓게, 최대 12개(mobile R17)', () => {
  const B = require('../renderer/mobile/bubbles.js');
  const kinds = (xs) => B.bubblesOf(xs).map((b) => (b.wide ? 'W:' : '') + b.blocks.map((x) => x.t).join('+'));
  const p = { t: 'p' }; const h = { t: 'h' }; const ul = { t: 'ul' }; const sf = { t: 'surface' };
  assert.deepStrictEqual(kinds([p, p, ul, p]), ['p', 'p+ul', 'p']);
  assert.deepStrictEqual(kinds([h, p, p, ul, h, h, p]), ['h+p+p+ul', 'h+h+p']);
  assert.deepStrictEqual(kinds([p, sf, ul, p]), ['p', 'W:surface', 'ul', 'p']);
  assert.deepStrictEqual(kinds([h, p, { t: 'hr' }, p]), ['h+p', 'p']);
  assert.deepStrictEqual(kinds(null), []); assert.deepStrictEqual(kinds([null, 'x', p]), ['p']);
  const many = B.bubblesOf([...Array(30).fill(p), sf]);
  assert.strictEqual(many.length, B.MAX); assert.ok(many[many.length - 1].wide); assert.strictEqual(many.reduce((n, b) => n + b.blocks.length, 0), 31, '합쳐도 블록을 잃지 않는다');
  assert.strictEqual(B.bubblesOf(Array(20).fill(sf)).length, 20, '화면 블록은 합치지 않는다');
});
t('모바일 강아지: 상태 우선순위와 동작이 처음 자세로 돌아온다(mobile R16)', () => {
  const { stageOf } = require('../renderer/mobile/bubbles.js'); const { ACTS } = require('../renderer/mobile/dog3d.js');
  const all = { off: true, waiting: 1, busy: true, steps: true, done: true, typing: true };
  const seen = [stageOf(all), stageOf({ ...all, off: false }), stageOf({ ...all, off: false, waiting: 0 }), stageOf({ busy: true }), stageOf({ done: true, typing: true }), stageOf({ typing: true }), stageOf({}), stageOf(null)];
  assert.deepStrictEqual(seen, ['off', 'need', 'work', 'think', 'done', 'listen', 'idle', 'idle']);
  for (const [n, [T, f]] of Object.entries(ACTS)) {
    const a = f(T); const turns = (a.spin || 0) / (Math.PI * 2);
    assert.ok(Math.abs(a.lean || 0) < 1e-6 && Math.abs(a.hop || 0) < 1e-6 && Math.abs((a.sq || 1) - 1) < 1e-6 && Math.abs(turns - Math.round(turns)) < 1e-6, n + ' 이 끝나면 튀지 않는다');
    for (let x = 0; x <= T; x += 50) for (const v of Object.values(f(x))) assert.ok(typeof v === 'boolean' || Number.isFinite(v), n);
  }
});
t('모바일 화면: 새 파일이 서버·서비스 워커·화면에 모두 있고 화면은 바깥 글을 HTML 로 넣지 않는다', () => {
  for (const f of ['/m.js', '/m.css', '/dog3d.js', '/bubbles.js', '/greet.js', '/file.js', '/dogsprites.js']) for (const s of ['main/mobile.js', 'renderer/mobile/sw.js']) assert.ok(srcText(s).includes("'" + f + "'"), s + ' ' + f);
  const h = srcText('renderer/mobile/index.html'); assert.ok(h.indexOf('/dog3d.js') > 0 && h.indexOf('/bubbles.js') > 0 && h.indexOf('/bubbles.js') < h.indexOf('/m.js') && h.indexOf('/dog3d.js') < h.indexOf('/m.js'));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(srcText('renderer/mobile/m.js')));
});
t('모바일 화면: 하는 말과 하는 일이 같다(소스 점검, mobile R11·R14·R15)', () => {
  const m = srcText('renderer/mobile/m.js');
  assert.ok(m.includes("T('backLead')") && m.includes("child ? 'sayChild' : 'say'"), '하위 세션: 돌아가기와 받는 곳을 말하는 입력창');
  assert.ok(m.includes('st.offAt = lastLineAt') && !m.includes('st.offAt = Date.now()'), '끊긴 시각은 마지막으로 이어졌던 때');
  assert.ok(/localStorage\.setItem\(DRAFT/.test(m) && /function forget\(\) \{[^\n]*removeItem\(DRAFT\)/.test(m), '쓰던 글은 남기고, 연결을 끊으면 지운다');
  assert.ok(m.includes('st.drafts.get(draftKey())') && m.includes("setDraft('', dk)"), '초안은 대화마다 따로');
  assert.ok((m.match(/goTalk\(/g) || []).length >= 6, '대화를 옮기는 곳은 모두 goTalk 을 거친다');
  assert.ok(m.includes("el('button', 'opt pick'") && !/'opt' \+ \(i === 0/.test(m), '권한 답은 모두 같은 모양');
  assert.ok(m.includes("it.sys ? el('div', 'note'"), '사용자가 쓰지 않은 기록은 말풍선으로 그리지 않는다');
  assert.ok(/\(display-mode:standalone\)[^{]*\{html,body\{height:100vh\}\}/.test(srcText('renderer/mobile/m.css')), '홈 화면 앱은 화면 전체 높이');
  assert.ok(/if \(coOff\) \{[^\n]*return; \}/.test(m), '꺼진 칸에는 입력창이 없다');
});
t('폰에서 보낸 말의 표지: 폰 보내기는 새로 쓰고 맥 보내기는 지운다. 링크는 따라가지 않는다(mobile R19)', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path'); const Module = require('module');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-phone-')); const dir = path.join(root, 'state', 'app');
  const at = require.resolve('../main/ask.js'); const orig = Module._load; const old = require.cache[at]; delete require.cache[at];
  try {
    Module._load = function (req, parent) {
      if (parent && parent.filename === at && req === 'electron') return { ipcMain: { handle() {}, on() {} } };
      if (parent && parent.filename === at && req === './state') return { S: {}, ROOT: root, wsOrder: [], STATE_DIR: () => dir };
      if (parent && parent.filename === at && /^\.\/(?!.*lib)/.test(req)) return {};
      return orig.apply(this, arguments);
    };
    const { phoneMark } = require(at); const w = { sessionId: 'abcd1234-0000-0000-0000-000000000000', space: 'me' }; const f = path.join(dir, w.sessionId + '.phone');
    assert.strictEqual(phoneMark(w, true), false); assert.ok(fs.lstatSync(f).isFile());
    fs.utimesSync(f, 1, 1); phoneMark(w, true); assert.ok(Date.now() - fs.statSync(f).mtimeMs < 60000, '다시 보내면 때가 새로 적힌다');
    assert.strictEqual(phoneMark(w, false), true, '거절되면 되돌릴 값'); assert.ok(!fs.existsSync(f));
    const out = path.join(root, 'out'); fs.writeFileSync(out, '그대로'); fs.symlinkSync(out, f); phoneMark(w, true); assert.strictEqual(fs.readFileSync(out, 'utf8'), '그대로');
    phoneMark({ sessionId: '../x' }, true); assert.deepStrictEqual(fs.readdirSync(dir), [path.basename(f)]);
  } finally { Module._load = orig; delete require.cache[at]; if (old) require.cache[at] = old; fs.rmSync(root, { recursive: true, force: true }); }
  const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'read-send.js'), 'utf8'); const h = src.slice(src.indexOf("ipcMain.handle('read:send',"));
  const k = h.indexOf('ASK.phoneMark(w, !!(e && e.mobile))'); assert.ok(k > 0 && k < h.indexOf('await readSendAny(e, arg)'), '보내기 전에 적는다');
  assert.ok(/finally \{\n    if \(w\) w\.sendGo = false;\n    if \(w && !\(r && r\.ok === true\)\) \{ ASK\.phoneMark\(w, was\);/.test(h), '거절되면 되돌린다');
});
t('폰 화면 블록: 아이콘 이름이 맥과 같고 띠의 덧붙임·접힌 묶음을 그린다(소스 점검, mobile R20)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'mobile', 'm.js'), 'utf8');
  const icons = (t, n) => { const m = new RegExp('const ' + n + ' = \\{([\\s\\S]*?)\\n *\\};').exec(t); return Object.fromEntries([...m[1].matchAll(/([a-z]+): '([^']+)'/g)].map((x) => [x[1], x[2]])); };
  const pc = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'renderer-read.js'), 'utf8');
  assert.deepStrictEqual(icons(src, 'SF_ICON'), icons(pc, 'SURF_ICON_D')); assert.deepStrictEqual(Object.keys(icons(src, 'SF_ICON')).sort(), [...L.SURF_ICONS].sort());
  assert.ok(/left = p\.len/.test(src) && /p\.cond/.test(src) && /p\.t === 'project'/.test(src), '접힌 묶음은 맥이 센 만큼만, 위험의 조건·Project 전달도 그린다');
  assert.ok(/if \(c\.sub\)/.test(src) && /el\('details', 'sf-fold'\)/.test(src) && /foldOpen\.has\(key\)/.test(src));
});
t('폰 누름과 보내기: 거절은 알리고 다시 보내며, 누르면 색이 바뀌고, 두 번 눌러 확대되지 않는다(소스 점검, mobile R21)', () => {
  const fs = require('fs'); const path = require('path'); const m = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'mobile', 'm.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'mobile', 'm.css'), 'utf8');
  assert.ok(/function toast\([^\n]*document\.body\.appendChild/.test(m), '알림은 다시 그려도 남는 자리에 둔다');
  assert.ok(m.includes("const SEND_AGAIN = ['settling', 'rate', 'waking'];"), '아무것도 쓰지 않은 거절만 다시 보낸다');
  const send = m.slice(m.indexOf('async function sendText('), m.indexOf('async function stopWork(')); assert.ok(send.indexOf('await reach(id, t0)') > 0 && send.indexOf('await reach(id, t0)') < send.indexOf("call('read:send'"), '보내기 전에 늘 작업 공간을 맞춘다');
  // 기다리는 까닭(R30): 금방 가면 조용하고, 첫 말은 막 연 대화가 아니어도 오래 기다린다
  const cut = (a, b) => m.slice(m.indexOf(a), m.indexOf(b, m.indexOf(a))); const S = { talkFor: 'w', talk: [] };
  const n = new Function('st', 'T', cut('const NOTE_MS', 'function noteSync(') + cut('const isFirst', '\n') + '\nreturn { pendNote, isFirst };')(S, (k) => k);
  assert.deepStrictEqual([500, 2000, 11000].map((d) => n.pendNote({ at: 0, first: true, okAt: 0 }, d)), ['', 'pdFirst', 'pdLong']); assert.deepStrictEqual([n.pendNote({ at: 0, okAt: 0 }, 2000), n.pendNote({ at: 0, okAt: 1 }, 2000)], ['pdSend', '']);
  assert.ok(n.isFirst('w') && !n.isFirst('x')); S.talk.push({ role: 'user', at: 1 }); assert.ok(!n.isFirst('w'));
  assert.ok(/let limit = first \? YOUNG_MS : SEND_AGAIN_MS/.test(send), '첫 말은 6초 만에 포기하지 않는다');
  assert.ok(/touch-action:manipulation/.test(css) && /\.send\.press\{background:var\(--gold\)/.test(css) && /\.toast\{position:fixed/.test(css));
  // 보내는 중인 글은 저장해 두고, 기록에 오른 말만 임시 말풍선을 거둔다
  const st = { drafts: new Map([['a', '이어 쓴 글']]), pends: [{ id: 'w', dk: 'a', text: '보내는 글', since: 5, okAt: 0 }], talkFor: 'w', talk: [], cur: 'w' }; const store = {};
  const pick = (a, b) => m.slice(m.indexOf(a), m.indexOf(b, m.indexOf(a)));
  const f = new Function('st', 'localStorage', 'DRAFT', 'curBusy', pick('function saveDrafts(', 'const hm =') + pick('const PEND_MS', 'async function stopWork(') + 'return { saveDrafts, pendOn };')(st, { setItem: (k, v) => { store[k] = v; } }, 'd', () => true);
  f.saveDrafts(); assert.deepStrictEqual(JSON.parse(store.d), { a: '보내는 글\n이어 쓴 글' }); st.pends[0].okAt = 1; f.saveDrafts(); assert.deepStrictEqual(JSON.parse(store.d), { a: '이어 쓴 글' });
  st.talk = [{ role: 'user', at: 4, text: '보내는 글' }, { role: 'user', at: 9, sys: true, text: '보내는 글' }, { role: 'user', at: 8, text: '다른 말' }]; assert.strictEqual(f.pendOn().length, 1, '옛 말·알림·다른 말로는 거두지 않는다');
  st.talk.push({ role: 'user', at: 10, text: '보내는  글' }); assert.strictEqual(f.pendOn().length, 0);
});
ta('오랜만에 연 대화: 한 번 누르면 켜질 때까지 기다렸다 보낸다(mobile R34)', async () => {
  const s = (o) => ({ hasTerm: true, exited: false, startedAt: 1e6, now: 1e6 + 5000, ...o });
  assert.ok(L.sendWaking('nosession', s({ hasTerm: false })) && L.sendWaking('first-screen', s()) && L.sendWaking('img-nosession', s()));
  assert.ok(!L.sendWaking('nosession', s({ now: 1e6 + 60000 })) && !L.sendWaking('nosession', s({ hasTerm: false, exited: true })) && !L.sendWaking('nosession', s({ hasTerm: false, unavailable: true })), '오래 켜져 있던 것과 끝난 세션은 바로 알린다');
  for (const r of ['waiting', 'invalid', 'busy-unsent', 'force-cleared', 'img-unsent', 'macbox', undefined]) assert.ok(!L.sendWaking(r, s()), String(r));
  const m = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'mobile', 'm.js'), 'utf8');
  const run = async (answer) => { // answer(이름, 몇 번째) -> 값, 던지면 그 부름이 실패한다
    const log = []; const toasts = []; const n = {}; const talk = [{ role: 'user', at: 1, text: '옛 말' }, { role: 'assistant', at: 2, text: '옛 답' }];
    const st = { cur: 'w', key: 'k', busy: false, atts: [], pends: [], drafts: new Map(), talkFor: 'w', talk, young: null };
    const call = async (name, a) => { n[name] = (n[name] || 0) + 1; const v = await answer(name, n[name]); log.push(name); if (name === 'read:send' && v && v.ok) talk.push({ role: 'user', at: 9, text: a.text }); return v; };
    const env = { st, call, T: (k) => k, toast: (x) => toasts.push(x), greetOpen: () => null, myAtts: () => [], G: {}, draftKey: () => 'w', onLead: () => false, setDraft: (v, k) => (v ? st.drafts.set(k, v) : st.drafts.delete(k)), revealStop() {}, render() {}, saveDrafts() {}, pollLater() {}, refresh() {}, loadTalk: async () => {}, askResume: () => log.push('askResume'), curBusy: () => false, document: { querySelectorAll: () => [] }, setTimeout: (f, ms) => (ms < 1100 ? setImmediate(f) : 0) };
    const go = new Function(...Object.keys(env), m.slice(m.indexOf('const SEND_AGAIN ='), m.indexOf('async function stopWork(')) + 'return sendText;')(...Object.values(env));
    await go('안녕'); return { log, toasts, n, left: st.drafts.get('w') || '', busy: st.busy, note: st.pends[0] && st.pends[0].wake };
  };
  const a = await run((name, i) => (name === 'read:send' ? (i <= 3 ? { ok: false, reason: 'waking' } : { ok: true }) : null));
  assert.deepStrictEqual([a.n['read:send'], a.toasts, a.left, a.busy, a.note], [4, [], '', false, true], '켜지는 동안의 거절은 알리지 않고 이어서 보낸다');
  const b = await run((name, i) => { if (name === 'ws:activate' && i <= 2) throw new TypeError('Load failed'); return name === 'read:send' ? { ok: true } : null; });
  assert.deepStrictEqual([b.n['ws:activate'], b.n['read:send'], b.toasts, b.left], [3, 1, [], ''], '망이 붙기 전의 실패는 글을 싣기 전에 되풀이한다');
  const c = await run((name) => { if (name === 'read:send') throw new TypeError('Load failed'); return null; });
  assert.deepStrictEqual([c.n['read:send'], c.toasts, c.left], [1, ['sendUnsure'], '안녕'], '글을 실은 부름은 되풀이하지 않는다(두 번 들어가지 않게)');
  const d = await run((name) => (name === 'read:send' ? { ok: false, reason: 'waking' } : name === 'mobile:perm' ? { kind: 'resume' } : null));
  assert.deepStrictEqual([d.n['read:send'], d.toasts, d.left, d.log.includes('askResume')], [4, ['noWait'], '안녕', true], '이어 열기 질문이 뜨면 글을 돌려주고 질문을 보인다');
  const x = await run((name) => { if (name === 'ws:activate') throw new Error('not-allowed'); return null; }); assert.deepStrictEqual([x.n['ws:activate'], x.n['read:send'], x.toasts], [1, undefined, ['sendFail']]);
});
t('폰 말풍선: 붙여넣은 글·답글·그림 표지를 맥과 같은 규칙으로 갈라 보낸다(mobile R22)', () => {
  const f = (text, more) => L.mobileCallOut('talk:get', { key: 'k', items: [{ role: 'user', at: 1, text, ...more }] }).items[0];
  assert.deepStrictEqual(f('<pasted_content id="12ad">\n정리해 줘\n\n파일.zip\n</pasted_content id="12ad">'), { role: 'user', at: 1, text: '정리해 줘\n\n파일.zip' }, '전체를 감싼 겉은 벗긴다');
  const p = f('이 글 봐 줘\n<pasted_content id="ab">\n첫 줄\n둘째 줄\n</pasted_content id="ab">'); assert.strictEqual(p.text, '이 글 봐 줘'); assert.deepStrictEqual(p.pastes, [{ text: '첫 줄\n둘째 줄', lines: 2, head: '첫 줄' }]);
  const r = f('[Image #1] <pasted_content id="ab">\n<reply-to>\n앞의 답\n</reply-to>\n\n고마워\n</pasted_content id="ab">'); assert.deepStrictEqual([r.text, r.reply, r.imgs], ['고마워', '앞의 답', 1]);
  const im = f('[Image #1] [Image #2]'); assert.deepStrictEqual([im.text, im.imgs], ['', 2]);
  assert.ok(!f('<pasted_content id="ab">\n잘린 글', { cut: true }).text.includes('pasted_content'), '잘린 글도 표지가 남지 않는다');
  assert.strictEqual(f('<pasted_content id="ab"> 이게 뭐야?').text, '<pasted_content id="ab"> 이게 뭐야?', '직접 쓴 글은 지우지 않는다');
  const sys = { role: 'user', at: 1, sys: 'task', text: '<pasted_content>\n가\n</pasted_content>' }; const an = { role: 'assistant', at: 2, copy: '<PASTED1>' };
  assert.deepStrictEqual(L.mobileCallOut('talk:get', { key: 'k', items: [sys, an] }).items, [sys, an]);
});
t('readReactOf: 답 맨 앞의 분류 표지([유형 N → 양식])는 그리지 않는다(R42)', () => {
  assert.deepStrictEqual(L.readReactOf('<!-- maru-react: 👍 -->\n[유형 1 → 양식 없음]\n\n네, 맞아요.'), { text: '네, 맞아요.', react: '👍' });
  assert.strictEqual(L.readReactOf('**[유형 3 -> 비교표]** 본문').text, '본문'); assert.strictEqual(L.readReactOf('`[유형 2 → 보고]`\n본문').text, '본문');
  for (const keep of ['[유형 1 → 양식 없음]', '본문\n[유형 1 → 양식 없음]\n끝', '[유형별 표](a.md)를 봐요', '[유형 1] 은 버그예요', '```\n[유형 1 → 가]\n```\n끝']) assert.strictEqual(L.readReactOf(keep).text, keep, keep);
  const a = L.talkParse(JSON.stringify({ v: 1, at: 1, role: 'assistant', text: '[유형 1 → 양식 없음]\n\n답' })).items[0]; assert.strictEqual(a.copy, '답'); assert.ok(!JSON.stringify(a.blocks).includes('유형'));
});
ta('맥의 확인 창이 폰을 막지 않는다: 취소로 거두고 보내며, 거절한 까닭을 말한다(mobile R24)', async () => {
  const fs = require('fs'); const path = require('path'); const rd = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.deepStrictEqual(['read:send', 'read:stop', 'read:perm-pick', 'read:ask-answer', 'read:sask-answer', 'talk:get', 'mobile:perm', 'ws:activate', 'toString'].map((n) => L.mobileNeedsMac(n)), [true, true, true, true, true, false, false, false, false]);
  const w = rd('main/workspaces.js'); const src = w.slice(w.indexOf('const askCuts = '), w.indexOf('function newWorkspaceFlow('));
  const mk = () => { const S = { quitting: false }; const box = (o) => new Promise((k) => o.signal.addEventListener('abort', () => k({ response: o.cancelId }))); return { S, ...new Function('S', 'box', src + 'return { askBox, phoneUnask };')(S, box) }; };
  const a = mk(); assert.strictEqual(await a.phoneUnask(), '', '창이 없으면 그대로 보낸다');
  a.S.quitAsking = true; const q = a.askBox({ cancelId: 1 }).then((r) => { a.S.quitAsking = false; return r; });
  assert.strictEqual(await a.phoneUnask(), ''); assert.strictEqual((await q).response, 1, '종료하지 않고 취소로 거둔다');
  const b = mk(); b.S.picking = true; assert.strictEqual(await b.phoneUnask(), 'macbox', '거둘 수 없는 창이면 막힌 채로 알린다');
  b.S.picking = false; b.S.quitting = true; assert.strictEqual(await b.phoneUnask(), 'quitting');
  for (const k of ['close', 'quit', 'restart']) assert.ok(w.includes("await askBox({ type: 'warning', buttons: [tr('dlg." + k + ".ok')"), k);
  const m = rd('main/mobile.js'); assert.ok(m.indexOf('WS.phoneUnask()') > 0 && m.indexOf('WS.phoneUnask()') < m.indexOf('await fn(mobileEvent(dev)'));
  const p = rd('renderer/mobile/m.js'); assert.ok(p.includes("back(whyNot(r, 'cantSend'))") && /macbox: 'noMacbox'/.test(p));
});
t('끊긴 턴 뒤·/clear 뒤에도 말이 보내진다: 옛 busy 기록이 되살아나지 않는다(reading-view R34, 실제 보내기 길)', () => {
  const fs = require('fs'); const path = require('path'); const home = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maru-stale-'));
  try {
    fs.mkdirSync(path.join(home, 'scripts')); fs.mkdirSync(path.join(home, 'data')); fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'x'); fs.writeFileSync(path.join(home, 'scripts', 'maru-status.sh'), 'x');
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'stale-busy-run.js')], { encoding: 'utf8', timeout: 30000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: home } });
    const m = /RESULT (.*)/.exec(r.stdout || ''); assert.ok(m, (r.stdout || '') + (r.stderr || '').slice(0, 600));
    assert.deepStrictEqual(JSON.parse(m[1]), [['stopped', 'idle', 'sent', 1], ['clear', 'idle', 'sent', 1], ['filled', 'idle', 'sent', 1], ['slash', 'idle', 'sent', 1], ['waiting', 'waiting', 'waiting', 0], ['working', 'idle', 'busy', 0], ['revive', 'idle', 'sent', 1], ['asleep', 'pending', 'waking', 0], ['ended', 'exited', 'nosession', 0]]);
    const log = fs.readFileSync(path.join(home, 'data', 'logs', 'read-send.log'), 'utf8'); assert.ok(/ waiting why=mac/.test(log) && !log.includes('안녕하세요'), '까닭만 남기고 글은 적지 않는다');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  const rec = { state: 'busy', atMs: 1e6 }; const s = (source, at) => ({ source, at, sid: 'abcdef12-3456' });
  assert.strictEqual(L.clearedRec(rec, s('clear', 2e6), 0, 3e6).state, 'idle'); assert.strictEqual(L.clearedRec({ ...rec, state: 'waiting' }, s('clear', 2e6), 0, 3e6).state, 'idle');
  for (const x of [s('compact', 2e6), s('resume', 2e6), s('clear', 5e5), null]) assert.strictEqual(L.clearedRec(rec, x, 0, 3e6), rec, '압축·이어 열기·옛 표지는 도는 턴을 지우지 않는다');
  assert.strictEqual(L.effectiveAgent(rec, 9e6, 9e6, 20000, 0, 1e6), 'idle'); assert.strictEqual(L.effectiveAgent({ state: 'busy', atMs: 2e6 }, 2e6, 2e6, 20000, 0, 1e6), 'busy', '새 기록이 오면 풀린다');
});
t('폰의 「대화」 목록: 새 대화·이름·닫기·지난 대화가 마루 폴더와 그 칸 안에서만 된다(R26, 실제 main 길)', () => {
  const fs = require('fs'); const path = require('path'); const home = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maru-chats-'));
  try {
    for (const d of ['scripts', 'data', '.local/bin']) fs.mkdirSync(path.join(home, d), { recursive: true });
    for (const f of ['CLAUDE.md', 'scripts/maru-status.sh', '.local/bin/claude']) fs.writeFileSync(path.join(home, f), '#!/bin/sh\n', { mode: 0o755 });
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'mobile-chats-run.js')], { encoding: 'utf8', timeout: 30000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: home } });
    const m = /RESULT (.*)/.exec(r.stdout || ''); assert.ok(m, (r.stdout || '') + (r.stderr || '').slice(0, 600)); const o = JSON.parse(m[1]); const nw = o.slash; const nm = '제주도 여행 일정을 같이 짜 보자 렌…';
    assert.deepStrictEqual(o.made, [true, true, 'me', nw, true, null], '마루 폴더·같은 칸에 최상위로 열고 활성으로');
    assert.deepStrictEqual([o.named, o.kept], [nm, nm], '첫 말로 한 번만 이름을 짓는다(명령은 건너뛴다)');
    assert.deepStrictEqual(o.co, [true, 'company/acme']); assert.deepStrictEqual(o.roles, [['마루', 'lead'], ['하위', ''], ['회사 마루', 'lead'], [nm, 'conv'], [nw, 'conv']], '이어지는 마루는 칸마다 하나');
    assert.deepStrictEqual(o.rename, [true, '여행', false, false]); assert.deepStrictEqual(o.noClose, [false, false], '이어지는 마루와 하위 작업은 폰에서 닫지 않는다');
    assert.deepStrictEqual(o.close, ['working', true, false], '일하는 중이면 폰이 묻고 나서 닫는다');
    assert.deepStrictEqual(o.past, [['방금 쓴 대화', '냉장고 고르기'], ['회사 대화']], '지난 대화는 그 칸의 것만');
    assert.deepStrictEqual(o.old, [true, true, '냉장고 고르기', 'me']); assert.strictEqual(o.again, true, '이미 연 대화는 두 번 열지 않는다'); assert.deepStrictEqual(o.listed, ['방금 쓴 대화']);
    assert.deepStrictEqual(o.live, ['live', true]); assert.strictEqual(o.cross, 'stale', '다른 칸의 대화는 열지 않는다'); assert.deepStrictEqual(o.greet, [[{ title: '발표 자료 정리', prompt: '발표 자료를 정리해 줘' }, { title: '책상 정리', prompt: '책상 정리를 도와줘' }], ['회사 보고']], '권할 일은 그 칸 것만, 중요한 순'); assert.strictEqual(o.busy, 'busy');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
t('폰의 프로젝트(R29): 인자를 가리고 칸을 보고, 보일 것만 보낸다', () => {
  const sp = (id) => ({ w1: 'me', c1: 'company/acme' })[id]; const chk = (name, args, dev) => L.mobileCallCheck({ name: 'mobile:pj-' + name, args }, dev || {}, sp); const sid = '00000000-0000-4000-8000-000000000001';
  for (const [n, a] of [['list', []], ['one', ['a/b']], ['make', ['이름', '']], ['chat', ['a/b']], ['past', ['a/b', sid]]]) { assert.ok(chk(n, ['w1', ...a]).ok, n); assert.strictEqual(chk(n, ['c1', ...a]).reason, 'space', n); assert.ok(chk(n, ['c1', ...a], { company: true }).ok, n); assert.strictEqual(chk(n, ['none', ...a]).reason, 'no-ws', n); }
  for (const [n, a] of [['one', ['../x']], ['one', [null]], ['chat', ['a']], ['chat', ['a/b/c']], ['past', ['a/b', 'x']], ['past', ['a/b', null]], ['make', ['  ']], ['make', [{}]]]) assert.strictEqual(chk(n, ['w1', ...a]).reason, 'bad-args', n + JSON.stringify(a));
  for (const n of ['make', 'chat', 'past']) assert.ok(L.mobileNeedsMac('mobile:pj-' + n), n); assert.ok(!L.mobileNeedsMac('mobile:pj-list'));
  assert.ok(!Object.keys(L.MOBILE_CALLS).some((k) => k.startsWith('pj:')), '맥 화면의 프로젝트 길(폴더 고르기·지침·메모리)은 폰에 열지 않는다');
  assert.deepStrictEqual(L.mobileCallOut('mobile:pj-list', { ok: true, list: [{ key: 'a/b', name: 'n', desc: 'd', at: 1, wait: 1, busy: 0, dir: '/Users/x' }, { key: 'c/d', name: 'z', archived: true }] }), { ok: true, list: [{ key: 'a/b', name: 'n', desc: 'd', at: 1, wait: 1, busy: 0 }] });
  const w = { id: 'x', title: 't', project: 'a/b' }; const nm = (s, k) => (s === 'me' && k === 'a/b' ? '여행' : ''); const one = (o) => { const v = L.mobileWsView([{ ...w, ...o }], {}, nm)[0]; return [v.pj, v.pjk]; };
  assert.deepStrictEqual([one({}), one({ project: 'old/tag' }), one({ parentId: 'p' })], [['여행', 'a/b'], [undefined, undefined], [undefined, undefined]], '사용자가 만든 프로젝트의 대화에만 이름이 붙는다(일감·하위 작업은 아님)');
});
t('폰을 열면 먼저 말을 거는 때와 권할 일(R27)', () => {
  const G = require('../renderer/mobile/greet.js'); const H = 3600000; const now = new Date(2026, 11, 24, 15, 20).getTime(); const due = (last, lastAt, askAt) => G.due({ now, last: last && now - last * H, lastAt: lastAt && now - lastAt * H, askAt: askAt && now - askAt * H });
  assert.strictEqual(G.GAP_MS, H, '1시간(사용자 결정 2026-12-24)');
  assert.deepStrictEqual([due(2, 3, 3), due(0.5, 3, 3), due(2, 0.5, 3), due(0, 0, 0), due(0, 3, 3)], [true, false, false, true, true]);
  assert.strictEqual(due(5, 4, 6), false, '폰에서 묻고 나간 뒤 온 답은 그 답이 먼저다'); assert.strictEqual(due(5, 3, 4), true, '그 뒤 맥에서 이어 말했으면 이미 읽었다');
  assert.strictEqual(G.due({ now, last: now - 5 * H, askAt: now - 5 * H + 2000, lastAt: now - 5 * H + 60000, sentAt: now - 5 * H - 1000 }), false, '보내고 바로 잠가 기록이 한발 늦게 올라와도 못 읽은 답이다');
  const hi = (h, ago) => { const n = new Date(2026, 11, 24, h).getTime(); return G.hello({ now: n, last: ago && n - ago * H }); };
  assert.deepStrictEqual([hi(15, 2), hi(15, 72), hi(15, 0), hi(8, 10)], ['grBack', 'grLong', 'grHi', 'grMorning']);
  const xs = [{ title: '가', prompt: 'a' }, { title: '나', prompt: 'b' }]; const rest = G.restAdd({ old: now - 1 }, 'me', '가', now + H, now); assert.deepStrictEqual(Object.keys(rest), ['me\n가'], '지난 것은 버린다');
  assert.deepStrictEqual([G.pick(xs, rest, 'me', now).title, G.pick(xs, rest, 'co', now).title, G.pick(xs, rest, 'me', now + 2 * H).title, G.pick([], {}, 'me', now)], ['나', '가', '가', null]);
  for (const y of ['응', '네!', '좋아요', '해 줘', '그래 해줘', '그래 좋아', '좋아👍', 'ㅇㅋㅇㅋ', 'ok']) assert.ok(G.isYes(y), y); for (const n of ['응 근데 내일 하자', '아니', '해 줘 메일 정리', '']) assert.ok(!G.isYes(n), n);
  const m = (title, prompt, importance) => ({ title, prompt, importance }); assert.deepStrictEqual(L.mobileGreetList([m('a', '정리해 줘', 1), m('b', '', 9), m('c', '/Users/x/a.md 봐 줘', 9), m('d', 'https://x.y 봐 줘', 9), m('e', 'PC/폰 비교해 줘', 5), m('f', 'app/main/state.js 고쳐 줘', 9), m('g', 'example.com/x 봐 줘', 9), m('h', '/tmp 봐 줘', 9), m('i', '경로:/Users/x 봐 줘', 9)]).map((x) => x.title), ['e', 'a']);
  const sp = (id) => ({ w1: 'me', c1: 'company/acme' })[id]; assert.strictEqual(L.mobileCallCheck({ name: 'mobile:greet', args: ['c1'] }, { company: false }, sp).reason, 'space'); assert.deepStrictEqual(L.mobileCallOut('mobile:greet', [{ title: 't', prompt: 'p', src: 'x' }]), [{ title: 't', prompt: 'p' }]);
});
t('「대화」 시트의 차례: 하위 대화는 맡긴 대화 아래, 답 대기가 있는 묶음이 먼저, 맡긴 대화가 없으면 홀로(R26)', () => {
  const { chatTree } = require('../renderer/mobile/bubbles.js'); const w = (id, parentId, state, o) => ({ id, parentId: parentId || null, depth: parentId ? 1 : 0, state: state || 'idle', done: false, ...o });
  const of = (xs, l) => chatTree(xs, l).map((g) => [g.w.id, ...g.kids.map((k) => k.id)].join('>'));
  const l = w('lead'); const b = w('b');
  assert.deepStrictEqual(of([b, l, w('k1', 'lead'), w('k2', 'lead', 'busy'), w('k3', 'lead', 'waiting'), w('kb', 'b')], l), ['lead>k3>k2>k1', 'b>kb']);
  assert.deepStrictEqual(of([l, b, w('c'), w('kc', 'c', 'waiting'), w('d', null, 'busy')], l), ['lead', 'c>kc', 'd', 'b'], '하위가 답을 기다리면 그 묶음이 올라온다');
  assert.deepStrictEqual(of([l, w('x', 'lead', 'idle', { done: true }), w('p', null, 'idle', { done: true }), w('kp', 'p'), w('kn', 'none')], l), ['lead', 'kp', 'kn'], '끝난 것은 빼고, 맡긴 대화가 끝났거나 없는 하위는 홀로 남는다');
  assert.deepStrictEqual(of([w('a', null, 'idle', { done: true })], null), []); assert.deepStrictEqual(chatTree(null, null), []);
});
t('폰의 「대화」 부름은 칸 허락을 지나고 세션 id 꼴만 받는다, 이어 열기 창만 폰에 준다(R26)', () => {
  const sid = '00000000-0000-4000-8000-000000000001'; const sp = (id) => ({ w1: 'me', c1: 'company/acme' })[id]; const chk = (name, args, d) => L.mobileCallCheck({ name, args }, d || { company: false }, sp);
  assert.strictEqual(chk('mobile:chat-new', ['w1']).ok, true); assert.strictEqual(chk('mobile:chat-new', ['c1']).reason, 'space'); assert.strictEqual(chk('mobile:past', ['c1']).reason, 'space'); assert.strictEqual(chk('mobile:chat-new', []).reason, 'no-ws');
  assert.strictEqual(chk('mobile:past-open', ['w1', '../x']).reason, 'bad-args'); assert.deepStrictEqual(chk('mobile:past-open', ['w1', sid, 1]).args, ['w1', sid, false]);
  assert.deepStrictEqual(L.mobileCallOut('mobile:past', [{ sid, title: 't', at: 5, path: '/Users/x' }]), [{ sid, title: 't', at: 5 }]);
  for (const n of ['mobile:chat-new', 'mobile:chat-close', 'mobile:past-open']) assert.strictEqual(L.mobileNeedsMac(n), true); assert.strictEqual(L.mobileNeedsMac('mobile:past'), false);
  assert.strictEqual(L.mobileChatName('\n  안녕  하세요 \n둘째'), '안녕 하세요'); assert.strictEqual(L.mobileChatName('<x>'), '');
  const rule = '─'.repeat(40); const menu = (head, opts) => L.termMenu({ lines: [rule, ' ' + head, '', ...opts.map((o, i) => (i ? '   ' : ' ❯ ') + o), '', ' enter to confirm · esc to cancel'] });
  const big = menu('This session is 2h 24m old and 324.1k tokens.', ['1. Resume from summary (recommended)', '2. Resume full session as-is', "3. Don't ask again"]);
  const p = L.mobileResumeMenu(big); assert.strictEqual(p.opts.length, 2, '설정을 바꾸는 셋째는 빼 둔다'); assert.strictEqual(L.mobileCallOut('mobile:perm', { ...p, sig: 'a' }).kind, 'resume');
  assert.strictEqual(L.mobileResumeMenu(menu('Pick a model', ['Opus', 'Sonnet'])), null); assert.strictEqual(L.mobileResumeMenu({ ok: false }), null);
});
t('마루의 얼굴은 하나: 맥 앱 아이콘·띠 로고·랜딩 로고가 같은 도구에서 나온 폰 강아지 그림이다', () => {
  const size = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepStrictEqual(size(path.join(APP_DIR, 'renderer', 'brand.png')), [96, 96]);
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(/<img class="rail-logo" src="brand\.png" alt=""/.test(html), '띠 위의 로고는 brand.png');
  // 도구는 도안의 사본 없이 dog3d.js 를 읽어 바꾼다: 바꿀 자리가 그대로 있어야 다시 그릴 수 있다
  const tool = fs.readFileSync(path.join(APP_DIR, 'tools', 'make-icon.js'), 'utf8'); const dog = fs.readFileSync(path.join(APP_DIR, 'renderer', 'mobile', 'dog3d.js'), 'utf8');
  for (const from of ['zoom=1.08,cy=.3', '.02+(5.4-D)*.125', 'vec2(0.,cy)', 'vec3(.34,-.84,-.22)']) assert.ok(tool.includes("'" + from + "'") && dog.split(from).length === 2, from);
});
t('icns: 머리의 전체 길이가 파일 크기와 같고 맥이 쓰는 크기의 PNG 가 모두 있다', () => {
  const b = fs.readFileSync(path.join(APP_DIR, 'build', 'icon.icns')); const got = {};
  assert.strictEqual(b.readUInt32BE(4), b.length);
  for (let i = 8; i < b.length; i += b.readUInt32BE(i + 4)) got[b.toString('latin1', i, i + 4)] = b.readUInt32BE(i + 8 + 16);
  assert.deepStrictEqual(got, { ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 });
});
t('모바일 파일 보기(R28): 표 모양만 받고 칸을 본다. 경로·짧은 폴더는 보내지 않는다', () => {
  const tk = 'ab'.repeat(12); const ck = (args, d) => L.mobileCallCheck({ name: 'files:read', args }, d || dev, me);
  assert.deepStrictEqual(ck(['w1', tk, 'key']).args, ['w1', tk]);
  for (const x of ['/etc/passwd', '', tk + '0', tk.toUpperCase(), null, 5]) assert.strictEqual(ck(['w1', x]).reason, 'bad-args', String(x));
  assert.strictEqual(ck(['c1', tk]).reason, 'space'); assert.ok(ck(['c1', tk], { ...dev, company: true }).ok);
  for (const n of ['files:list', 'files:open', 'files:reveal', 'files:pdf-asset', 'read:open-path']) assert.strictEqual(L.mobileCallCheck({ name: n, args: ['w1', tk] }, dev, me).reason, 'not-allowed', n);
  const out = (v) => L.mobileCallOut('files:read', { ok: true, name: 'a', dir: '~/secret', key: 'k', path: '/x', size: 3, mtime: 5, ...v });
  const md = out({ kind: 'md', text: '# 제목\n\n글' }); assert.strictEqual(md.blocks[0].t, 'h'); assert.ok(!('dir' in md) && !('path' in md) && !('key' in md) && !('text' in md));
  assert.deepStrictEqual(out({ kind: 'csv', text: 'a,b\n1,2\n', sep: ',' }).rows, [['a', 'b'], ['1', '2']]);
  assert.strictEqual(out({ kind: 'text', text: 'x'.repeat(300000) }).cut, true);
  assert.strictEqual(Buffer.from(out({ kind: 'pdf', bytes: new Uint8Array([37, 80]) }).pdf, 'base64').toString(), '%P');
  assert.deepStrictEqual([out({ kind: 'pdf', bytes: new Uint8Array(21 * 1024 * 1024) })].map((x) => [x.kind, x.why, 'pdf' in x]), [['card', 'big', false]]);
  assert.strictEqual(out({ kind: 'img', data: 'https://x/a.png' }).kind, 'card'); assert.strictEqual(out({ kind: 'card', why: 'secret' }).why, 'secret'); assert.strictEqual(out({ kind: 'nope', text: 's' }).kind, 'card');
  assert.deepStrictEqual(L.mobileCallOut('files:read', { ok: false, reason: 'invalid' }), { ok: false, reason: 'invalid' }); assert.strictEqual(L.mobileCallOut('files:read', null).ok, false);
});
t('모바일 파일 보기(R28): html·PDF 는 격리 틀에만 그리고, 답의 경로 자리(글 조각·sub·kv)가 모두 단추가 된다(소스 점검)', () => {
  const f = srcText('renderer/mobile/file.js'); const m = srcText('renderer/mobile/m.js'); const s = srcText('main/mobile.js');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|srcdoc|allow-same-origin/.test(f)); assert.ok(f.includes("setAttribute('sandbox', 'allow-scripts')") && f.includes('e.source !== f.contentWindow'));
  assert.ok(m.includes('FV.link(x.v, x.o)') && m.includes("FV.row('', b.sub, b.subO)") && m.includes('FV.row(c.k, c.v, c.o)'));
  assert.ok(/sandbox allow-scripts; default-src 'none'; script-src \$\{h\}/.test(s) && /connect-src 'none'/.test(s), '틀의 응답 머리도 격리한다');
  const F = require('../renderer/mobile/file.js'); assert.strictEqual(F.nameOf('/a/b/보고서.md:12'), '보고서.md'); assert.deepStrictEqual(Object.keys(F.STR.ko), Object.keys(F.STR.en));
});
t('모바일 파일 보기(R7·R9·R28): 마루 기록·기억·비밀값과 닫힌 회사 폴더의 내용은 폰에 보내지 않는다', () => {
  const b = { home: '/U/e', dataDir: '/U/e/maru/data', blocked: ['/U/e/maru-company', '/U/e/work/co'] }; const ok = (real) => L.filePhoneOk({ ...b, real });
  for (const p of ['/U/e/.resume-jd/a/resume.md', '/U/e/maru/README.md', '/U/e/maru/data/projects/x/y/design.md', '/U/e/work/cozy/a.md']) assert.ok(ok(p), p);
  for (const p of ['/U/e/maru/data/mobile.json', '/U/e/Maru/Data/log.md', '/U/e/.claude/projects/x/memory/a.md', '/U/e/p/.claude/a.md', '/U/e/p/.env', '/U/e/.ssh/a.md', '/U/e/maru-company/acme/plan.md', '/U/e/work/co/plan.md', 'a.md']) assert.ok(!ok(p), p);
  assert.ok(L.filePhoneOk({ ...b, blocked: [], real: '/U/e/work/co/plan.md' })); assert.ok(!L.filePhoneOk());
  const s = srcText('main/files.js'); assert.ok(s.indexOf('if (e.mobile && !phoneOk(e, w, v.path))') > 0 && s.indexOf('if (e.mobile && !phoneOk(e, w, v.path))') < s.indexOf('readHead(v.path, L.FILE_IMG_MAX)'), '읽기 전에 본다');
  assert.ok(srcText('main/mobile.js').includes('company: dev.company === true }'));
});
t('모바일 글 상자(R31): 초안·프롬프트는 줄을 바꿔 위아래로만 읽고, 선으로 그린 그림만 그대로 둔다', () => {
  const css = srcText('renderer/mobile/m.css'); const m = srcText('renderer/mobile/m.js');
  const pre = css.match(/^\.m pre\{([^}]*)\}/m)[1]; assert.ok(/white-space:pre-wrap;overflow-wrap:anywhere/.test(pre) && !/overflow-x/.test(pre));
  assert.ok(/^\.m pre\.art\{white-space:pre;overflow-wrap:normal;overflow-x:auto\}/m.test(css));
  const isArt = new Function(m.match(/^const isArt = .*$/m)[0] + ' return isArt;')();
  assert.strictEqual(isArt('안녕하세요.\n\n────────\n긴 초안입니다'), false, '구분선은 그림이 아니다');
  assert.strictEqual(isArt('grep a | sort\ncat b | wc -l'), false);
  assert.strictEqual(isArt('app\n├── lib\n└── main'), true);
  assert.ok(m.includes("el('pre', isArt(s) ? 'art' : '')"));
});
