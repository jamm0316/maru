'use strict';
// 살아 있는 읽기 화면 R25: 백그라운드 작업 항목(작업 id, 뒤 턴 patch, 끝남 알림 체크, 굳히기 예외). docs/specs/live-surface.md
const { assert, L, t, srcText } = require('./helpers');
const SJ = (o) => JSON.stringify(Object.assign({ v: 1, at: 1000 }, o));
const stepsPart = (items) => ({ id: 'plan', t: 'steps', title: '작업', items });
const LP = (st, parts, s) => L.surfApply(st, { op: 'put', s: s || 'a', at: 1, parts });

// ---- R25 백그라운드 작업 항목 ----
const bgOps = (extra) => [
  { op: 'put', s: 'bg', at: 100, parts: [stepsPart([{ id: 'b', label: '빌드', state: 'run', task: 'bash_1' }, { id: 'r', label: '조사', state: 'run', task: 'agent-x' }, { id: 'n', label: '정리', state: 'wait' }])] },
].concat(extra || []).map((o) => L.surfOpParse(SJ(o)));
t('R25 작업 id: put·patch 에서 형식이 맞을 때만 남고, 빈 글 patch 는 뗀다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [stepsPart([{ id: 'a', label: 'A', state: 'run', task: 'b1' }, { id: 'c', label: 'C', task: 'bad id!' }])]);
  const it = st.surfaces[0].parts[0].items; assert.strictEqual(it[0].task, 'b1'); assert.ok(!('task' in it[1]));
  L.surfApply(st, { op: 'patch', s: 'a', at: 2, patches: [{ id: 'plan.c', set: { task: 'agent_9' } }, { id: 'plan.a', set: { task: '' } }] });
  const it2 = st.surfaces[0].parts[0].items; assert.strictEqual(it2[1].task, 'agent_9'); assert.ok(!('task' in it2[0]));
});
t('R25 surfLate: 턴 창 뒤의 같은 s patch 를 백그라운드 서피스에만 이어 적용하고, 같은 s 의 put 이 오면 멈춘다', () => {
  const ops = bgOps([{ op: 'patch', s: 'bg', at: 500, patches: [{ id: 'plan.b', set: { note: '12초' } }] }, { op: 'put', s: 'bg', at: 600, parts: [stepsPart([{ id: 'b', label: '새 일', state: 'run' }])] }, { op: 'patch', s: 'bg', at: 700, patches: [{ id: 'plan.b', set: { state: 'fail' } }] }]);
  const snap = L.surfBuild(ops, 0, 200);
  const late = L.surfLate(snap, ops, 200);
  const b = late.surfaces[0].parts[0].items[0]; assert.strictEqual(b.note, '12초'); assert.strictEqual(b.state, 'run', 'put 뒤의 patch 는 새 서피스의 것');
  assert.ok(!('note' in snap.surfaces[0].parts[0].items[0]), '원본은 그대로');
  const plain = L.surfBuild([L.surfOpParse(SJ({ op: 'put', s: 'm', at: 100, parts: [stepsPart([{ id: 'x', label: 'X', state: 'run' }])] })), L.surfOpParse(SJ({ op: 'patch', s: 'm', at: 300, patches: [{ id: 'plan.x', set: { state: 'ok' } }] }))], 0, 200);
  assert.strictEqual(L.surfLate(plain, [L.surfOpParse(SJ({ op: 'patch', s: 'm', at: 300, patches: [{ id: 'plan.x', set: { state: 'ok' } }] }))], 200), plain, '작업 id 가 없는 서피스는 그대로(R8)');
});
t('R25 surfSettle: 끝남 알림으로 completed 는 ok, failed·killed·stopped 는 fail, running·모름은 그대로', () => {
  const snap = L.surfBuild(bgOps(), 0, 200);
  const st = L.surfSettle(snap, new Map([['bash_1', 'completed'], ['agent-x', 'running']]));
  const it = st.surfaces[0].parts[0].items; assert.deepStrictEqual(it.map((i) => i.state), ['ok', 'run', 'wait']);
  for (const k of ['failed', 'killed', 'stopped']) assert.strictEqual(L.surfSettle(snap, new Map([['agent-x', k]])).surfaces[0].parts[0].items[1].state, 'fail', k);
  assert.strictEqual(snap.surfaces[0].parts[0].items[0].state, 'run', '원본은 그대로');
  const done = L.surfBuild(bgOps([{ op: 'patch', s: 'bg', at: 150, patches: [{ id: 'plan.b', set: { state: 'skip' } }] }]), 0, 200);
  assert.strictEqual(L.surfSettle(done, new Map([['bash_1', 'failed']])).surfaces[0].parts[0].items[0].state, 'skip', '이미 정한 상태는 바꾸지 않는다');
  assert.strictEqual(L.surfSettle(snap, new Map()), snap);
});
t('R25 surfFreeze(keepTask): 작업 id 가 달린 wait·run 만 그대로, 나머지는 unk', () => {
  const snap = L.surfBuild(bgOps(), 0, 200);
  assert.deepStrictEqual(L.surfFreeze(snap, true).surfaces[0].parts[0].items.map((i) => i.state), ['run', 'run', 'unk']);
  assert.deepStrictEqual(L.surfFreeze(snap).surfaces[0].parts[0].items.map((i) => i.state), ['unk', 'unk', 'unk'], '6시간이 지나면(keepTask 거짓) 모두 굳힌다');
});
t('R25 talkTaskStates: task-notification 의 task-id 별 마지막 status', () => {
  const tn = (id, st) => ({ role: 'user', sys: 'task', at: 1, text: '<task-notification>\n<task-id>' + id + '</task-id>\n<status>' + st + '</status>\n<summary>Background command "npm test" completed</summary>\n</task-notification>' });
  const m = L.talkTaskStates([tn('bash_1', 'running'), tn('bash_1', 'completed'), tn('a2', 'failed'), { role: 'user', at: 2, text: '<task-notification><task-id>zz</task-id><status>completed</status></task-notification>' }, null]);
  assert.strictEqual(m.get('bash_1'), 'completed'); assert.strictEqual(m.get('a2'), 'failed'); assert.ok(!m.has('zz'), 'sys 표지가 없는 사용자 글은 보지 않는다');
});
t('R25 연결(원문 검사): main 의 surfOut 이 surfLate·surfSettle·keepTask 굳히기를 쓴다', () => {
  const ms = srcText('main/read-send.js'); const f = ms.slice(ms.indexOf('function surfOut('), ms.indexOf('function fakeSurfOut('));
  assert.ok(f.includes('x.at * 1000 >= t.since') && f.includes('L.talkTaskStates(') && f.includes('L.surfSettle(L.surfLate(snap, ops, t.until), tasks)') && f.includes('L.surfFreeze(snap, now - t.since < L.SURFP_BG_TTL_MS)'));
});
