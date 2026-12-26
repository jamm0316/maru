'use strict';
// @MX:NOTE 앱 안 알림 시험: 모양 검사·정리·두 줄 뽑기·새것 비교·경로·글·묶기 판정과 연결 구역(docs/specs/notices.md)
// @MX:SPEC docs/specs/notices.md
// 실제 폴더는 건드리지 않는다. 임시 폴더(helpers 의 tmp)만 쓴다.
const { assert, L, I, fs, path, t, srcText, tmp, tl } = require('./helpers');

const NOW = new Date(2026, 11, 21, 10, 0, 0).getTime();
const at = (minAgo) => L.fmtLogAt(new Date(NOW - minAgo * 60000));
const turn = (o) => ({ id: 'abcdef012345', at: at(1), kind: 'turn', ws: 'w1', space: 'me', name: '로그인 화면 고치기', l1: '첫 줄', l2: '', target: { t: 'ws', id: 'w1' }, ...(o || {}) });
const ko = (k, p) => I.t('ko', k, p);

t('로그 파서: 회고 멈춤과 틀린 기억 파일은 실패 알림이 된다', () => {
  const r = ['2026-12-21 12:08:00 [e78a16cc] 기억 폴더 검증 실패 — 회고 건너뜀(고쳐질 때까지 계속 건너뜀): x', '2026-12-21 12:08:00 [e78a16cc] 회고 멈춤: x', '2026-12-21 12:09:00 [e78a16cc] 기억 파일 형식 오류 — 그 파일만 빼고 계속: bad.md:x'].join('\n');
  assert.deepStrictEqual(L.parseLogEvents(r, 'reflect').map(x => x.code), ['reflect.failInvalid', 'reflect.badFile']);
  for (const k of ['reflect', 'dream']) assert.deepStrictEqual(L.parseLogEvents('2026-12-21 12:10:00 이력 저장 실패: index.lock\n', k).map(x => x.code), ['reflect.histFail']);
  assert.ok(ko('ev.reflect.histFail').includes('이력'));
  for (const c of ['reflect.failInvalid', 'reflect.badFile', 'reflect.histFail']) assert.strictEqual(L.noticeClass({ code: c }), 'fail');
});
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

t('notices: 익힌 절차 — 상태 파일 읽기·알림 글·단추·되돌린 뒤·연결(skill-learn R62)', () => {
  const state = JSON.stringify({ v: 1, off: 5, skills: [{ name: 'meeting-notes', label: '회의록 정리', status: 'trial', created: 100 }, { name: 'gone', label: 'x', status: 'reverted', created: 1 }, { name: '../x', label: 'x', status: 'trial', created: 1 }, { name: 'p', label: 'x', status: 'proposed', created: 1 }] });
  assert.deepStrictEqual(L.skillLearnedState(state), { off: 5, skills: [{ name: 'meeting-notes', label: '회의록 정리', created: 100 }] });
  assert.deepStrictEqual(L.skillLearnedState('{깨짐'), { off: null, skills: [] });
  // 승인함에서 설치해 들인 것(approved)은 알리지 않는다
  assert.deepStrictEqual(L.skillLearnedState(JSON.stringify({ v: 1, skills: [{ name: 'ok-one', label: 'x', status: 'trial', created: 1, approved: true }] })).skills, []);
  const n = { id: 'abcdef012345', at: at(1), kind: 'skill', space: 'me', name: '회의록 정리', target: { t: 'skill', id: 'meeting-notes', space: 'me' } };
  const v = L.validNotice(n); assert.ok(v && !v.off && !v.undone);
  assert.strictEqual(L.validNotice({ ...n, target: { t: 'skill', id: '../x', space: 'me' } }), null);
  assert.strictEqual(L.noticeClass({ ...v, code: 'notice.skill' }), 'mine');
  const tx = L.noticeText({ ...v, code: 'notice.skill' }, ko);
  assert.ok(tx.l1.includes('회의록 정리') && tx.l1.includes('익혔어요') && tx.act === ko('notice.act.view') && tx.act2 === ko('inbox.act.undo') && tx.target.t === 'skill');
  for (const o of [{ undone: true }, { off: true }]) { const x = L.noticeText({ ...v, ...o, code: 'notice.skill' }, ko); assert.ok(!x.act && !x.act2 && x.target.t === 'bell'); }
  for (const k of ['notice.skill.head', 'notice.skill.done', 'notice.skill.undone', 'notice.skill.off', 'skill.learned.close', 'skill.learned.undoAsk', 'skill.learned.undoDetail', 'skill.learned.edited', 'skill.learned.fail', 'skill.learned.gone']) for (const lg of ['ko', 'en']) { assert.notStrictEqual(I.t(lg, k), k); assert.ok(!/터미널|terminal/i.test(I.t(lg, k))); }
  const main = srcText('main.js'); const pre = srcText('preload.js'); const rn = srcText('renderer/renderer-notices.js');
  assert.ok(/ipcMain\.handle\('notice:skill', async \(e, act, space, name\) => \{\n  if \(!SYS\.fromMain\(e\)/.test(main) && /ipcRenderer\.invoke\('notice:skill'/.test(pre));
  assert.ok(/if \(t\.t === 'skill'\) \{[^\n]*await spGo\(t\.space\)[^\n]*openLearned\(t\.id\)/.test(rn) && /window\.maru\.noticeSkill\(t\.space, t\.id\)/.test(rn), '「보기」는 설정 「익힌 일」, 「되돌리기」는 main');
  assert.ok(/function openLearned\(name\) \{\n    openSettings\('learned'\);/.test(srcText('renderer/renderer-learned.js')));
  assert.ok(/act !== 'revert' \|\| typeof space/.test(main), 'notice:skill 은 되돌리기만');
});

t('learned: skill-learn list 답 읽기 — 꼴 밖은 버리고 깨진 답은 null', () => {
  const s = (name, status, x) => ({ name, label: '이름', description: 'd', body: 'b', status, uses: 2, last_used: '2026-12-23', made: 100, n: 3, pinned: false, edited: false, ...x });
  const got = L.learnedParse(JSON.stringify({ ok: true, skills: [s('a-one', 'trial'), s('../x', 'trial'), s('p', 'proposed'), s('b', 'reverted'), s('c', 'archived', { last_used: 'x', n: 'y' })], others: [{ name: 'mine', description: 'm' }, { description: 'no-name' }] }));
  assert.deepStrictEqual(got.skills.map((x) => x.name), ['a-one', 'b', 'c']);
  assert.deepStrictEqual([got.skills[2].last_used, got.skills[2].n], [null, null]);
  assert.deepStrictEqual(got.others, [{ name: 'mine', description: 'm' }]);
  for (const bad of ['', '{', '{"ok":false}', '{"ok":true,"skills":1,"others":[]}']) assert.strictEqual(L.learnedParse(bad), null);
});

t('learned: 조작 인자 검증 — 정한 조작·지금 칸·이름 꼴만', () => {
  for (const act of ['rest', 'wake', 'pin', 'unpin', 'restore', 'revert']) assert.ok(L.learnedActCheck(act, 'me', 'meeting-notes', 'me'));
  assert.ok(L.learnedActCheck('rest', 'company/acme', 'a', 'company/acme'));
  for (const a of [['make', 'me', 'a', 'me'], ['list', 'me', 'a', 'me'], ['rest', 'company/acme', 'a', 'me'], ['rest', 'me', '../a', 'me'], ['rest', 'me', 'A', 'me'], ['rest', 'me', 'a b', 'me'], ['rest', 'me', ['a'], 'me'], ['rest', undefined, 'a', undefined]]) assert.ok(!L.learnedActCheck(...a), JSON.stringify(a));
  assert.deepStrictEqual([2, 3, 4, 1, null].map(L.learnedReason), ['gone', 'edited', 'name', 'fail', 'fail']);
  const main = srcText('main.js');
  assert.ok(/ipcMain\.handle\('learned:act'[^\n]*\n  if \(!SYS\.fromMain\(e\) \|\| TEST_UI \|\| !L\.learnedActCheck\(/.test(main) && /data\.skills\.some\(\(x\) => x\.name === name\)\) return/.test(main), '상태 파일에 있는 이름만');
});

t('learned: 목록 모양 — 상태 알약 3종·새로 익힘·되돌린 줄·접힌 구역·빈 상태', () => {
  const at0 = Math.floor(new Date(2026, 11, 24, 12).getTime() / 1000);
  const s = (name, status, x) => ({ name, label: name, description: 'd', body: 'b', status, uses: 0, last_used: null, made: at0, n: 3, pinned: false, edited: false, ...x });
  const T = (k, p) => I.t('ko', k, p);
  const v = L.learnedView({ skills: [s('a', 'trial'), s('b', 'verified', { uses: 7, last_used: '2026-12-23', made: at0 - 100 }), s('c', 'resting', { made: at0 - 200 }), s('d', 'reverted'), s('e', 'trial', { edited: true, made: at0 - 300 })], others: [{ name: 'mine', description: 'm' }] }, { T, lang: 'ko', seen: at0 - 100, now: (at0 + 3600) * 1000 });
  assert.deepStrictEqual(v.rows.map((r) => [r.kind, r.pill, r.on, r.sw]), [['row', 'try', true, true], ['row', 'ok', true, true], ['row', 'rest', false, true], ['done', undefined, undefined, undefined], ['row', 'try', true, false]]);
  assert.strictEqual(v.count, 4); assert.strictEqual(v.newCount, 1); assert.ok(!v.empty);
  assert.strictEqual(L.learnedView({ skills: [s('a', 'trial')] , others: [] }, { T, lang: 'ko', seen: 0, now: (at0 + 8 * 86400) * 1000 }).newCount, 0, '익힌 지 7일이 지나면 새것으로 세지 않는다');
  assert.strictEqual(L.learnedView({ skills: [s('c', 'resting')], others: [] }, { T, lang: 'ko', seen: 0, now: (at0 + 3600) * 1000 }).newCount, 0, '쉬는 것은 새것으로 세지 않는다');
  assert.strictEqual(v.rows[1].meta, '7번 씀 · 마지막 12월 23일 · 같은 부탁 3번에서 익힘');
  assert.ok(v.rows[0].meta.startsWith('아직 안 씀 · 12월 24일에 익힘'));
  assert.strictEqual(v.others.length, 1);
  assert.ok(L.learnedView({ skills: [], others: [] }, { T, lang: 'ko' }).empty && !L.learnedView(null, { T, lang: 'ko' }).empty && !L.learnedView({ skills: [], others: [{ name: 'x' }] }, { T, lang: 'ko' }).empty);
});

t('learned: 문구(ko·en, 터미널 안내 없음)와 화면 연결', () => {
  const src = srcText('renderer/renderer-learned.js'); const i18n = require('fs').readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8');
  const keys = [...new Set([...i18n.matchAll(/'((?:learned\.[a-z.-]+)|set\.g\.learned)':/g)].map((m) => m[1]))];
  assert.ok(keys.length > 40);
  for (const k of keys) for (const lg of ['ko', 'en']) { assert.notStrictEqual(I.t(lg, k), k, lg + ' ' + k); assert.ok(!/터미널|terminal/i.test(I.t(lg, k))); }
  assert.ok(!/innerHTML/.test(src), '절차 글은 textContent 로만');
  const pre = srcText('preload.js'); const set = srcText('renderer/renderer-settings.js');
  for (const c of ['learned:list', 'learned:act', 'learned:revise']) assert.ok(pre.includes("'" + c + "'") && srcText('main.js').includes("ipcMain.handle('" + c + "'"), c);
  assert.ok(/if \(g\.id === 'learned'\) out\.push\(\.\.\.learnedRows\(\)\);/.test(set));
});

t('notices: 「꺼내 둘까요」 질문 한 줄 — 모양 검사·글(ko·en)·단추, 요일이 틀리면 버린다(skill-learn R73)', () => {
  const n = { id: 'abcdef012346', at: at(1), kind: 'skill', space: 'me', ask: true, dow: 1, name: '회의록 정리', target: { t: 'skill', id: 'meeting-notes', space: 'me' } };
  const v = L.validNotice(n); assert.ok(v && v.ask && v.dow === 1);
  assert.strictEqual(L.noticeClass({ ...v, code: 'notice.skill' }), 'mine');
  const tx = L.noticeText({ ...v, code: 'notice.skill' }, (k, p) => I.t('ko', k, p));
  assert.strictEqual(tx.l1, '「회의록 정리」 일은 월요일마다 하시던데, 월요일 아침에 꺼내 둘까요?');
  assert.ok(tx.act && !tx.act2 && tx.target.t === 'skill', '되돌리기 단추는 없다');
  assert.ok(L.noticeText({ ...v, code: 'notice.skill' }, (k, p) => I.t('en', k, p)).l1.includes('Monday'));
  for (const dow of [-1, 7, '1', undefined]) assert.strictEqual(L.validNotice({ ...n, dow }), null);
});

t('learned: 맡긴다 — 스위치·질문·맡김 문구(ko·en, 터미널·경로 없음)와 화면 연결', () => {
  const i18n = require('fs').readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8');
  const keys = [...new Set([...i18n.matchAll(/'((?:learned\.auto|sched\.hold|sched\.routine|sched\.dlg\.routine|routine)\.[a-z0-9.-]+|notice\.routine\.ask|sched\.dlg\.(?:what|count|go)\.routine|sched\.state\.hold|sched\.edit\.err\.changed)':/g)].map((m) => m[1]))];
  assert.ok(keys.length > 30, String(keys.length));
  for (const k of keys) for (const lg of ['ko', 'en']) { const s = I.t(lg, k); assert.notStrictEqual(s, k, lg + ' ' + k); assert.ok(!/터미널|terminal|\/Users|\/home|~\//i.test(s), k); }
  const pre = srcText('preload.js'); const main = srcText('main.js');
  for (const c of ['learned:routine', 'schedules:routine-start']) assert.ok(pre.includes("'" + c + "'") && main.includes("ipcMain.handle('" + c + "'"), c);
  assert.ok(/ipcMain\.handle\('learned:routine'[^\n]*\n  if \(!SYS\.fromMain\(e\)/.test(main));
  assert.ok(/lrSwitch\(\)/.test(srcText('renderer/renderer-learned.js')));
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
  assert.ok(/if \(!SYS\.fromMain\(e\)\) return \{ ok: false, reason: 'invalid' \};\n  st = \{ \.\.\.st, cleared: nowAt\(\) \}/.test(main), 'notice:clear 는 main 창에서만');
});

t('notices: 종류(R13) — noticeClass·noticeLevel·기본값, 끌 수 없는 넷은 목록만까지', () => {
  assert.strictEqual(L.noticeClass({ code: 'appr' }), 'appr');
  assert.strictEqual(L.noticeClass({ code: 'notice.turn', cls: 'mine' }), 'mine');
  assert.strictEqual(L.noticeClass({ code: 'notice.turn', wait: true }), 'wait', '종류가 없는 옛 답 알림: 답 기다림');
  assert.strictEqual(L.noticeClass({ code: 'notice.turn' }), 'prog', '종류가 없는 옛 답 알림: 나머지는 진행 소식');
  assert.strictEqual(L.noticeClass({ code: 'notice.turn', cls: 'nope', wait: false }), 'prog');
  assert.strictEqual(L.noticeClass({ code: 'notice.mem' }), 'mem'); assert.strictEqual(L.noticeClass({ code: 'decision.auto' }), 'mem');
  assert.strictEqual(L.noticeClass({ code: 'notice.sched', ok: true }), 'bg'); assert.strictEqual(L.noticeClass({ code: 'notice.sched', ok: false }), 'fail');
  for (const c of ['reflect.fail', 'dream.rollback', 'reflect.failAuth', 'dream.snapshotFail']) assert.strictEqual(L.noticeClass({ code: c }), 'fail', c);
  for (const c of ['reflect.commit', 'dream.noChange', 'reflect.quests']) assert.strictEqual(L.noticeClass({ code: c }), 'bg', c);
  assert.deepStrictEqual(L.noticePrefs(null), L.NOTICE_PREFS_DEFAULT);
  assert.deepStrictEqual(L.NOTICE_CLASSES.filter((c) => L.NOTICE_PREFS_DEFAULT[c] === 'on'), ['wait', 'appr', 'fail', 'mine']);
  const p = L.noticePrefs({ wait: 'off', prog: 'off', mem: 'on', bg: 'weird', mine: 'list', x: 'on' });
  assert.strictEqual(p.wait, 'list', '답 기다림은 끌 수 없다'); assert.strictEqual(p.prog, 'off'); assert.strictEqual(p.mem, 'on'); assert.strictEqual(p.bg, 'list'); assert.strictEqual(p.mine, 'list'); assert.ok(!('x' in p));
  assert.strictEqual(L.noticeLevel({ code: 'notice.turn', cls: 'prog' }, null), 'list');
  assert.strictEqual(L.noticeLevel({ code: 'notice.turn', cls: 'prog' }, { prog: 'on' }), 'on');
  for (const c of L.NOTICE_CLASSES) for (const k of ['notice.cls.' + c, 'notice.cls.' + c + '.d', 'notice.tag.' + c]) { assert.ok(I.t('ko', k) !== k, k); assert.ok(I.t('en', k) !== k, k); }
});

t('notices: 종류(R13) — noticeTurnOpener 는 답을 시작한 사용자 줄을 가린다', () => {
  assert.deepStrictEqual(L.noticeTurnOpener(tl('user', '해 줘') + '\n' + tl('assistant', '했어요') + '\n').by, 'user');
  assert.strictEqual(L.noticeTurnOpener(tl('user', L.TELL_HEADER.ko + '\n\n이것도') + '\n' + tl('assistant', '네') + '\n').by, 'tell');
  assert.strictEqual(L.noticeTurnOpener(tl('user', '<task-notification>\n<task-id>a</task-id>\n</task-notification>') + '\n' + tl('assistant', '네') + '\n').by, 'task');
  assert.strictEqual(L.noticeTurnOpener(tl('user', '[Cross-session idle notice] "x", finished a turn at 10:00.') + '\n' + tl('assistant', '전할게요') + '\n').by, 'idle');
  assert.strictEqual(L.noticeTurnOpener(tl('assistant', '혼자') + '\n'), null);
  assert.strictEqual(L.noticeTurnOpener(null), null);
});

t('notices: 종류(R13) — noticeTurnClass: 넘긴 턴·중간 보고는 진행, 하위까지 끝나면 내가 시킨 일', () => {
  const U = { by: 'user', at: 1 }; const W = { by: 'idle', at: 1 };
  assert.strictEqual(L.noticeTurnClass({ wait: true, child: true, opener: W }), 'wait', '질문은 어디서든 답 기다림');
  assert.strictEqual(L.noticeTurnClass({ opener: U }), 'mine');
  assert.strictEqual(L.noticeTurnClass({ opener: U, handed: true }), 'prog', '「~세션에 넘겼어요」');
  assert.strictEqual(L.noticeTurnClass({ opener: W, kidsBusy: true }), 'prog', '하위 세션 중간 보고를 전한 턴');
  assert.strictEqual(L.noticeTurnClass({ opener: W, kidsBusy: false }), 'mine', '하위 세션이 다 끝나 마루가 전하는 턴');
  assert.strictEqual(L.noticeTurnClass({ opener: U, kidsBusy: true }), 'mine', '사람이 묻고 바로 답한 턴은 다른 하위 세션이 돌아도 알린다');
  assert.strictEqual(L.noticeTurnClass({ child: true, opener: { by: 'tell', at: 1 } }), 'prog');
  assert.strictEqual(L.noticeTurnClass({ child: true, opener: U, sentByUser: false }), 'prog', '마루가 맡긴 첫 지시');
  assert.strictEqual(L.noticeTurnClass({ child: true, opener: U, sentByUser: true }), 'mine', '하위 세션에 사람이 직접 보낸 일');
  assert.strictEqual(L.noticeTurnClass({ opener: null }), 'mine');
});

t('notices: 종류(R13) — 설정 저장·끈 종류는 남기지 않음·토스트는 「알림」만·연결', () => {
  const f = path.join(tmp, 'notices-prefs.json');
  assert.ok(L.saveNoticeFile(f, { items: [turn({ cls: 'prog' })], prefs: { prog: 'off', wait: 'off' } }, NOW));
  const r = L.readNoticeFile(f, NOW); assert.strictEqual(r.data.prefs.prog, 'off'); assert.strictEqual(r.data.prefs.wait, 'list'); assert.strictEqual(r.data.items[0].cls, 'prog');
  assert.strictEqual(L.noticeAdd(r.data, turn({ id: 'abcdef999999' }), NOW).prefs.prog, 'off', '알림을 더해도 설정은 그대로');
  assert.strictEqual(L.validNotice(turn({ cls: 'nope' })).cls, undefined);
  const ev = [{ at: at(20), code: 'reflect.commit' }];
  const e0 = L.noticeNewEvents(null, ev, NOW);
  const e1 = L.noticeNewEvents(e0.at, [...ev, { at: at(2), code: 'decision.auto' }, { at: at(1), code: 'dream.fail' }], NOW, null);
  assert.deepStrictEqual(e1.fresh.map((e) => e.code), ['dream.fail'], '결정은 기본 목록만');
  const e2 = L.noticeNewEvents(e0.at, [...ev, { at: at(2), code: 'decision.auto' }, { at: at(1), code: 'reflect.commit' }], NOW, { mem: 'on', bg: 'on' });
  assert.strictEqual(e2.fresh.length, 2, '「알림」으로 올리면 토스트');
  const main = srcText('main.js'); const pre = srcText('preload.js'); const html = srcText('renderer/index.html'); const rn = srcText('renderer/renderer-notices.js');
  assert.ok(/if \(lv === 'off'\)/.test(main) && /if \(!toast \|\| lv !== 'on'\) return;/.test(main), 'push: 끈 종류는 적지 않고, 「알림」만 토스트·맥 알림');
  assert.ok(/ipcMain\.handle\('notice:prefs', \(e, cls, level\) => \{\n  if \(!SYS\.fromMain\(e\)\)/.test(main) && /ipcRenderer\.invoke\('notice:prefs', cls, level\)/.test(pre));
  assert.ok(/noticeLevel\(e, pf\) !== 'off'/.test(main), '끈 종류는 모아 보기 목록에서도 뺀다');
  assert.ok(/w\.userSentAt = Date\.now\(\);/.test(main) && /noticeOpenerOf/.test(main));
  assert.ok(/id="nt-tab-need"[^>]*aria-selected="true"/.test(html) && /id="nt-gear"[^>]*aria-controls="nt-prefs"/.test(html) && /id="nt-prefs"/.test(html));
  assert.ok(/Lib\.noticeLevel\(e, pf\) === 'on'\)\.length \+ \(pf\.appr === 'on' \? ib\.approvals\.length : 0\)/.test(rn), '종 점은 「알림」 종류만, 승인을 낮추면 승인 대기도 세지 않는다');
  assert.ok(/const apShow = \(ntTab === 'all' \|\| pf\.appr === 'on'\)/.test(rn), '낮춘 승인은 「전체」에만');
  assert.ok(/if \(again\) st = \{ \.\.\.st, items:/.test(main), '답 알림을 합칠 때 설정(prefs)을 잃지 않는다');
  assert.ok(/ntClearToasts\(\); ntTab = 'need';/.test(rn), '열 때마다 「나에게 필요한 것」');
});

t('notices: 세션별 알림(R16) — noticeWsPrefs·noticeWsLevel·찍힌 단계(wsLv)를 따른다', () => {
  const now = NOW;
  const p = L.noticeWsPrefs({ w1: { m: 'need' }, w2: { m: 'mute', until: now + 1000 }, w3: { m: 'mute', until: now - 1 }, 'a/b': { m: 'all' }, w4: { m: 'x' }, w5: { m: 'mute', until: now + 99 * 3600000 } }, now);
  assert.deepStrictEqual(p, { w1: { m: 'need' }, w2: { m: 'mute', until: now + 1000 } }, '끝난 mute·나쁜 id·모르는 값·너무 먼 until 은 버린다');
  assert.strictEqual(L.noticeWsLevel('prog', { m: 'all' }, now), 'on');
  assert.strictEqual(L.noticeWsLevel('wait', { m: 'need' }, now), 'on'); assert.strictEqual(L.noticeWsLevel('mine', { m: 'need' }, now), 'list');
  assert.strictEqual(L.noticeWsLevel('wait', { m: 'list' }, now), 'list');
  assert.strictEqual(L.noticeWsLevel('mine', { m: 'mute', until: now + 5 }, now), 'list'); assert.strictEqual(L.noticeWsLevel('mine', { m: 'mute', until: now - 5 }, now), null);
  assert.strictEqual(L.noticeWsLevel('prog', null, now), null); assert.strictEqual(L.noticeWsLevel('appr', { m: 'all' }, now), null, '답 알림만');
  assert.strictEqual(L.noticeLevel({ code: 'notice.turn', cls: 'mine', wsLv: 'list' }, null), 'list');
  assert.strictEqual(L.noticeLevel({ code: 'notice.turn', cls: 'prog', wsLv: 'on' }, null), 'on');
  assert.strictEqual(L.validNotice(turn({ wsLv: 'on' })).wsLv, 'on'); assert.strictEqual(L.validNotice(turn({ wsLv: 'off' })).wsLv, undefined);
  const f = path.join(tmp, 'notices-ws.json');
  assert.ok(L.saveNoticeFile(f, { items: [], wsPrefs: { w1: { m: 'all' } } }, NOW));
  assert.deepStrictEqual(L.readNoticeFile(f, NOW).data.wsPrefs, { w1: { m: 'all' } });
  const main = srcText('main.js'); const side = srcText('renderer/renderer-side.js');
  assert.ok(/ipcMain\.handle\('notice:ws-prefs', \(e, id, mode\) => \{\n  if \(!SYS\.fromMain\(e\)\)/.test(main) && /!ST\.wsOf\(id\)/.test(main), '세션 설정은 main 창에서, 있는 작업 공간에만');
  assert.ok(/st = \{ \.\.\.st, cleared: nowAt\(\) \}/.test(main), '「모두 지우기」가 설정을 잃지 않는다');
  assert.ok(/mk\('notice', T\('ws\.menu\.notice'/.test(side) && /role', 'menuitemradio'/.test(srcText('renderer/renderer-notices.js')) && /'ws-nmode'/.test(srcText('renderer/renderer-notices.js')) && /function wsNoticeOpts\(/.test(srcText('renderer/renderer-notices.js')) && /const ni = ntWsTag\(w\.id\); if \(ni\) \{ main\.append\(ni\)/.test(side), '표시는 접힌 띠에도 보이는 이름(rn) 옆에');
  for (const k of ['ws.menu.notice', 'ws.notice.head', 'ws.notice.until', ...['default', 'need', 'all', 'list', 'mute'].map((m) => 'ws.notice.m.' + m), ...['need', 'all', 'list', 'mute'].map((m) => 'ws.notice.tag.' + m)]) { assert.ok(I.t('ko', k) !== k, k); assert.ok(I.t('en', k) !== k, k); }
});

t('notices: 거르기(R17) — noticeFilter·noticeFilterOpts, 칸 없는 알림은 개인', () => {
  const list = [{ code: 'notice.turn', ws: 'w1', name: 'A', space: 'company/acme', cls: 'prog' }, { code: 'notice.turn', ws: 'w2', name: 'B', cls: 'wait' }, { code: 'reflect.fail' }, { code: 'notice.turn', ws: 'w1', name: 'A old', cls: 'mine', space: 'company/acme' }];
  assert.strictEqual(L.noticeFilter(list, {}).length, 4);
  assert.strictEqual(L.noticeFilter(list, { space: 'me' }).length, 2);
  assert.strictEqual(L.noticeFilter(list, { ws: 'w1' }).length, 2);
  assert.deepStrictEqual(L.noticeFilter(list, { cls: 'fail' }).map((e) => e.code), ['reflect.fail']);
  assert.strictEqual(L.noticeFilter(list, { space: 'company/acme', cls: 'mine' }).length, 1);
  const o = L.noticeFilterOpts(list);
  assert.deepStrictEqual(o.spaces, ['company/acme', 'me']); assert.deepStrictEqual(o.ws, [{ id: 'w1', name: 'A' }, { id: 'w2', name: 'B' }], '세션 이름은 최근 것');
  const html = srcText('renderer/index.html'); const rn = srcText('renderer/renderer-notices.js');
  assert.ok(/id="nt-f-space"/.test(html) && /id="nt-f-ws"/.test(html) && /id="nt-f-cls"/.test(html));
  assert.ok(/ntF = \{ space: '', ws: '', cls: '' \}; ntTabsSync\(\)/.test(rn), '열 때마다 거르기를 비운다');
  for (const k of ['notice.f.space', 'notice.f.ws', 'notice.f.cls', 'notice.f.all', 'notice.f.me']) { assert.ok(I.t('ko', k) !== k, k); assert.ok(I.t('en', k) !== k, k); }
});

t('notices: 세션별 알림(R16) — 새 설정은 앞에(상한에 밀리지 않음), 닫힌 세션은 치움, 전체에서 끈 종류는 그대로 끔', () => {
  const main = srcText('main.js');
  assert.ok(/L\.noticeWsPrefs\(mine \? \{ \[id\]: mine, \.\.\.keep \} : keep\)/.test(main) && /filter\(\(\[k\]\) => k !== id && ST\.wsOf\(k\)\)/.test(main));
  assert.ok(/if \(wsLv === 'list' && L\.noticeLevel\(\{ code: 'notice\.turn', cls \}, st\.prefs\) === 'off'\) wsLv = null;/.test(main));
  const many = {}; for (let i = 0; i < 205; i++) many['w' + i] = { m: 'list' };
  assert.strictEqual(Object.keys(L.noticeWsPrefs({ wnew: { m: 'all' }, ...many }, NOW)).length, 200);
  assert.ok('wnew' in L.noticeWsPrefs({ wnew: { m: 'all' }, ...many }, NOW), '앞에 둔 새 설정은 남는다');
});
