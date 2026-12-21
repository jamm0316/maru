'use strict';
// @MX:NOTE 앱 안 알림 시험: 모양 검사·정리·두 줄 뽑기·새것 비교·경로·글·묶기 판정과 연결 구역(docs/specs/notices.md)
// @MX:SPEC docs/specs/notices.md
// 실제 폴더는 건드리지 않는다. 임시 폴더(helpers 의 tmp)만 쓴다.
const { assert, L, I, fs, path, t, srcText, tmp, tl } = require('./helpers');

const NOW = new Date(2026, 11, 21, 10, 0, 0).getTime();
const at = (minAgo) => L.fmtLogAt(new Date(NOW - minAgo * 60000));
const turn = (o) => ({ id: 'abcdef012345', at: at(1), kind: 'turn', ws: 'w1', space: 'me', name: '로그인 화면 고치기', l1: '첫 줄', l2: '', target: { t: 'ws', id: 'w1' }, ...(o || {}) });
const ko = (k, p) => I.t('ko', k, p);

t('notices: validNotice 는 형식 밖 값·모르는 대상·나쁜 id 를 버리고 글을 다듬는다', () => {
  assert.ok(L.validNotice(turn()));
  assert.strictEqual(L.validNotice(turn({ kind: 'x' })), null);
  assert.strictEqual(L.validNotice(turn({ id: '../x' })), null);
  assert.strictEqual(L.validNotice(turn({ at: 'yesterday' })), null);
  assert.strictEqual(L.validNotice(turn({ ws: 'a/b' })), null);
  assert.strictEqual(L.validNotice(turn({ target: { t: 'shell', id: 'x' } })), null);
  assert.strictEqual(L.validNotice(turn({ target: { t: 'ws', id: '../../etc' } })), null);
  const v = L.validNotice(turn({ name: 'a\u202eb\nc', l1: 'x'.repeat(500), space: 'company/../me', breed: 'Bad Breed' }));
  assert.strictEqual(v.name, 'ab c'); assert.strictEqual([...v.l1].length, 160); assert.strictEqual(v.space, 'me'); assert.strictEqual(v.breed, null);
  assert.deepStrictEqual(L.noticeTarget({ t: 'mem', slug: 'company/acme/app-replace' }), { t: 'mem', slug: 'company/acme/app-replace' });
  assert.deepStrictEqual(L.noticeTarget({ t: 'mem', slug: '../x' }), { t: 'mem', slug: '' });
  assert.strictEqual(L.noticeTarget({ t: 'appr', kind: 'root', slug: 'x' }), null);
});

t('notices: noticePrune 는 30일·200개 상한, 최신순, 같은 id 는 하나만', () => {
  const many = Array.from({ length: 230 }, (_, i) => turn({ id: 'id' + String(i).padStart(6, '0'), at: at(i) }));
  const p = L.noticePrune([...many, turn({ id: 'oldoldold1', at: at(31 * 24 * 60) }), many[0]], NOW);
  assert.strictEqual(p.length, 200); assert.strictEqual(p[0].id, 'id000000'); assert.ok(p.every((x, i) => i === 0 || p[i - 1].at >= x.at));
  assert.ok(!p.some((x) => x.id === 'oldoldold1'));
  const s = L.noticeAdd({ cleared: 'bad', items: [] }, turn(), NOW); assert.strictEqual(s.cleared, ''); assert.strictEqual(s.items.length, 1);
  assert.strictEqual(L.noticeAdd(s, turn({ kind: 'nope', id: 'zzzzzz' }), NOW).items.length, 1);
});

t('notices: 파일 읽기·쓰기(망가진 파일은 corrupt, 빈 상태로 시작)', () => {
  const f = path.join(tmp, 'notices.json');
  assert.strictEqual(L.readNoticeFile(f, NOW).status, 'missing');
  assert.ok(L.saveNoticeFile(f, { cleared: at(5), items: [turn()] }, NOW));
  const r = L.readNoticeFile(f, NOW); assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.data.items.length, 1); assert.strictEqual(r.data.cleared, at(5));
  fs.writeFileSync(f, '{nope'); assert.strictEqual(L.readNoticeFile(f, NOW).status, 'corrupt');
  fs.writeFileSync(f, JSON.stringify({ version: 2, items: [] })); assert.strictEqual(L.readNoticeFile(f, NOW).status, 'corrupt');
});

t('notices: noticeEvents·noticeAfter — 목록 모양과 「모두 지우기」 뒤의 것만', () => {
  const ev = L.noticeEvents({ items: [turn()] }); assert.strictEqual(ev[0].code, 'notice.turn');
  const list = [{ at: at(10), code: 'reflect.commit' }, { at: at(1), code: 'notice.turn' }];
  assert.deepStrictEqual(L.noticeAfter(list, at(5)).map((e) => e.code), ['notice.turn']);
  assert.strictEqual(L.noticeAfter(list, '').length, 2);
});

t('notices: noticeTurnLines — 화면 블록 제목 + 첫 문장, 없으면 첫 문장만, 사용자 줄·비밀은 null', () => {
  const surf = 'D-11 을 구현하고 커밋까지 마쳤습니다.\n\n```maru-surface\ntitle: D-11 구현과 U-7 체리픽 커밋 완료\n- 커밋 2건\n```\n';
  const a = L.noticeTurnLines(tl('user', '해 줘') + '\n' + tl('assistant', surf) + '\n');
  assert.ok(a); assert.strictEqual(a.l2, 'D-11 을 구현하고 커밋까지 마쳤습니다.');
  assert.ok(a.l1 === 'D-11 구현과 U-7 체리픽 커밋 완료' || a.l1 === a.l2, '화면 블록 형식이 맞으면 제목, 아니면 첫 문장');
  const b = L.noticeTurnLines(tl('assistant', '## 끝났어요\n표를 봐 주세요.') + '\n'); assert.deepStrictEqual(b, { l1: '끝났어요', l2: '' });
  assert.strictEqual(L.noticeTurnLines(tl('user', '안녕') + '\n'), null);
  assert.strictEqual(L.noticeTurnLines(null), null);
  assert.strictEqual(L.noticeTurnLines('not json\n'), null);
});

t('notices: 새 승인·새 로그 비교 — 처음은 기준만, 토스트 코드만 고른다', () => {
  const a0 = L.noticeNewApprovals(null, [{ kind: 'skill', slug: 'a' }]); assert.deepStrictEqual(a0.fresh, []);
  const a1 = L.noticeNewApprovals(a0.keys, [{ kind: 'skill', slug: 'a' }, { kind: 'squad', slug: 'b', name: 'B' }]); assert.deepStrictEqual(a1.fresh.map((x) => x.slug), ['b']);
  const ev = [{ at: at(30), code: 'reflect.commit' }, { at: at(20), code: 'reflect.rollback' }];
  const e0 = L.noticeNewEvents(null, ev, NOW); assert.deepStrictEqual(e0.fresh, []); assert.strictEqual(e0.at, at(20));
  const e1 = L.noticeNewEvents(e0.at, [...ev, { at: at(2), code: 'reflect.commit' }, { at: at(1), code: 'dream.fail' }], NOW);
  assert.deepStrictEqual(e1.fresh.map((x) => x.code), ['dream.fail']); assert.strictEqual(e1.at, at(1));
});

t('notices: noticeRoute — 앞에 있을 때만 토스트, 숨김·포커스 없음·잠김은 맥 알림', () => {
  assert.strictEqual(L.noticeRoute({ visible: true, focused: true, locked: false }), 'toast');
  for (const o of [{ visible: false, focused: true }, { visible: true, focused: false }, { visible: true, focused: true, locked: true }]) assert.strictEqual(L.noticeRoute(o), 'os');
});

t('notices: noticeText — 종류별 머리·두 줄·단추·갈 곳, 두 언어 키가 모두 있다', () => {
  const v = L.noticeText({ ...turn({ l1: '제목', l2: '첫 문장' }), code: 'notice.turn' }, ko);
  assert.deepStrictEqual([v.head, v.l1, v.l2, v.target.t], ['로그인 화면 고치기', '제목', '첫 문장', 'ws']);
  assert.strictEqual(L.noticeText({ ...turn({ l1: '', wait: true }), code: 'notice.turn' }, ko).l1, ko('notice.turn.wait'));
  const ap = L.noticeText({ code: 'appr', kind: 'skill', slug: 's', name: 'weekly' }, ko); assert.ok(ap.appr && ap.target.t === 'appr' && ap.l1.includes('weekly'));
  assert.strictEqual(L.noticeText({ code: 'dream.fail', at: at(1) }, ko).l1, ko('ev.dream.fail'));
  assert.strictEqual(L.noticeText({ code: 'notice.sched', ok: false, name: '공고', target: { t: 'sched', id: 'x' } }, ko).l1, ko('notice.sched.fail'));
  const keys = new Set();
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'notices.js'), 'utf8') + srcText('renderer/renderer-notices.js');
  for (const m of src.matchAll(/T\('((?:notice|ev)\.[a-zA-Z.]*[a-zA-Z])'/g)) keys.add(m[1]);
  for (const k of ['notice.day.today', 'notice.day.yesterday', 'notice.day.older', 'ev.reflect.fail', 'ev.dream.fail']) keys.add(k);
  for (const k of keys) for (const lg of ['ko', 'en']) assert.notStrictEqual(I.t(lg, k), k, lg + ' 에 ' + k + ' 가 없다');
});

t('notices: noticeDay·noticeToastMerge·조용한 알림', () => {
  assert.strictEqual(L.noticeDay(at(1), NOW), 'today'); assert.strictEqual(L.noticeDay(at(24 * 60), NOW), 'yesterday'); assert.strictEqual(L.noticeDay(at(3 * 24 * 60), NOW), 'older');
  const m = L.noticeToastMerge([{ ws: 'w1', key: 'ws:w1' }, { key: 'x' }], { ws: 'w1', key: 'ws:w1', n: 2 }); assert.deepStrictEqual(m.map((x) => x.key), ['ws:w1', 'x']); assert.strictEqual(m[0].n, 2);
  assert.ok(L.noticeQuiet({ code: 'reflect.commit' }) && !L.noticeQuiet({ code: 'reflect.rollback' }));
  assert.deepStrictEqual(L.parseLogEvents('2026-12-21 10:00:00 연속 실패 2회(reflect) — 알림 시도', 'reflect'), [{ at: '2026-12-21 10:00:00', code: 'reflect.fail' }]);
  assert.deepStrictEqual(L.parseLogEvents('2026-12-21 10:00:00 연속 실패 1회(reflect auth) — 알림 시도', 'reflect').map((e) => e.code), ['reflect.failAuth']);
  assert.deepStrictEqual(L.parseLogEvents('2026-12-21 10:00:00 [dream] 연속 실패 1회(dream env) — 알림 시도', 'dream').map((e) => e.code), ['dream.failEnv']);
  for (const k of ['ev.reflect.failAuth', 'ev.dream.failEnv']) for (const lg of ['ko', 'en']) { assert.notStrictEqual(I.t(lg, k), k); assert.ok(!/터미널|terminal|claude auth|maru doctor/i.test(I.t(lg, k)), '터미널 안내 없이'); }
});

t('notices: 연결 — IPC·script 태그·승인함 배지·답 알림 자리·맥 알림 경로', () => {
  const pre = srcText('preload.js'); const html = srcText('renderer/index.html'); const main = srcText('main.js'); const ren = srcText('renderer/renderer.js');
  assert.ok(/ipcRenderer\.invoke\('notice:clear'\)/.test(pre) && /ipcRenderer\.on\('notice:toast'/.test(pre) && /ipcRenderer\.on\('notice:go'/.test(pre));
  assert.ok(html.indexOf('lib/notices.js') > html.indexOf('lib/tips.js') && html.indexOf('lib/notices.js') < html.indexOf('../lib.js"'));
  assert.ok(html.indexOf('renderer-notices.js') > html.indexOf('renderer-done.js') && /id="nt-bell"[^>]*aria-controls="nt-panel"/.test(html) && /id="nt-stack"[^>]*role="region"/.test(html));
  assert.ok(/if \(u && !w\.unread\) \{ try \{ require\('\.\/notices'\)\.turnEnded\(w, ux\)/.test(main), '안 읽음이 켜지는 순간에만 답 알림');
  assert.ok(/const total = ib\.approvals\.length;/.test(ren) && /tg\.hidden = true;/.test(ren), '승인함 배지는 승인 대기만, 알림 목록은 모아 보기로');
  assert.ok(/L\.noticeRoute\(/.test(main) && /new Notification\(/.test(main) && /WS\.sendToRenderer\('notice:go'/.test(main));
  assert.ok(!/innerHTML/.test(srcText('renderer/renderer-notices.js')), '알림 글은 textContent 로만');
  assert.ok(/if \(!SYS\.fromMain\(e\)\) return \{ ok: false, reason: 'invalid' \};\n  st = \{ cleared: nowAt\(\)/.test(main), 'notice:clear 는 main 창에서만');
});
