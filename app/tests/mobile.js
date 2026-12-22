'use strict';
// @MX:NOTE 모바일 화면(폰) 요청 판정: 허용 목록, 인자 다듬기, 칸 가리기, 짝짓기 코드·열쇠, 잠깐 막기
// @MX:SPEC docs/specs/mobile.md
const { assert, L, t, srcText } = require('./helpers');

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
t('모바일: 보내기는 빈 글·너무 긴 글을 거절하고, 이미지 표·auto 는 넘기지 않는다', () => {
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '  ' }] }, dev, me).reason, 'bad-args');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: 'x'.repeat(L.MOBILE_TEXT_MAX + 1) }] }, dev, me).reason, 'bad-args');
  const r = L.mobileCallCheck({ name: 'read:send', args: [{ id: 'w1', text: '안녕', tokens: ['a'], auto: true, now: true }] }, dev, me);
  assert.deepStrictEqual(r.args, [{ id: 'w1', text: '안녕', now: true }]);
});
t('모바일: 질문 답하기는 기기에서 허용한 때만, 「터미널에서」 답은 거절한다', () => {
  assert.strictEqual(L.mobileCallCheck({ name: 'read:perm-pick', args: ['w1', 0, 'sig'] }, { ...dev, answer: false }, me).reason, 'no-answer');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:perm-pick', args: ['w1', 0, 'sig'] }, dev, me).ok, true);
  assert.strictEqual(L.mobileCallCheck({ name: 'read:ask-answer', args: ['w1', { askId: 'a', action: 'terminal' }] }, dev, me).reason, 'bad-args');
  assert.strictEqual(L.mobileCallCheck({ name: 'read:stop', args: ['w1', true] }, dev, me).args[1], false);
});
t('모바일: 작업 공간 목록은 경로를 빼고, 회사 칸은 켠 기기에만 보인다', () => {
  const list = [{ id: 'w1', title: 'A', space: 'me', path: '~/x', ux: 'busy', loc: '/Users/x' }, { id: 'c1', title: 'B', space: 'company/acme', path: '~/y' }];
  const v = L.mobileWsView(list, dev);
  assert.strictEqual(v.length, 1); assert.strictEqual(v[0].state, 'busy');
  assert.ok(!('path' in v[0]) && !('loc' in v[0]));
  assert.strictEqual(L.mobileWsView(list, { ...dev, company: true }).length, 2);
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
  assert.deepStrictEqual(Object.keys(v).sort(), ['items', 'key', 'live', 'more', 'surf']);
  assert.deepStrictEqual(L.mobileCallOut('read:send', { ok: false, reason: 'busy', path: '/Users/x' }), { ok: false, reason: 'busy' });
  assert.strictEqual(L.mobileCallOut('read:stop', true), true);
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
  assert.ok(!/unsafe-inline/.test(s), 'CSP 에 unsafe-inline 이 없다');
});

t('모바일: Tailscale serve 는 남의 「/」를 덮지 않고, 켜기 주소는 login.tailscale.com 만 뽑는다', () => {
  assert.strictEqual(L.mobileServeBusy('', 47321), false);
  assert.strictEqual(L.mobileServeBusy(JSON.stringify({ Web: { 'm.x.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47321' } } } } }), 47321), false);
  assert.strictEqual(L.mobileServeBusy(JSON.stringify({ Web: { 'm.x.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } }), 47321), true);
  assert.strictEqual(L.mobileTsEnableLink('Serve is not enabled. To enable, visit:\n\n https://login.tailscale.com/f/serve?node=abc123\n'), 'https://login.tailscale.com/f/serve?node=abc123');
  assert.strictEqual(L.mobileTsEnableLink('visit https://evil.example.com/x'), '');
});
