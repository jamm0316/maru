'use strict';
// 살아 있는 읽기 화면 R25: 백그라운드 작업 항목(작업 id, 뒤 턴 patch, 끝남 알림 체크, 굳히기 예외). docs/specs/live-surface.md
const { assert, L, fs, path, t, srcText, APP_DIR } = require('./helpers');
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
  assert.ok(f.includes('x.at * 1000 >= t.since') && f.includes('L.talkTaskStates(') && f.includes('L.surfSettle(L.surfLate(snap, ops, t.until), tasks)') && f.includes('L.surfFreeze(snap, now - t.since < L.SURFP_BG_TTL_MS ? keepTask : false)') && f.includes('L.surfTaskKeep('));
});
// ---- R25 ws- 로 시작하는 task 만 하위 세션 상태로 가린다(2026-12-17) ----
t('R25 surfTaskKeep: ws- 가 아닌 task 는 예전처럼 살리고, 지어낸 ws-이름은 굳힌다', () => {
  const keep = L.surfTaskKeep({ kids: new Map(), stuckNote: 'n' });
  assert.strictEqual(keep('bash_1'), 'keep');
  assert.strictEqual(keep('agent-x'), 'keep');
  assert.strictEqual(keep('ws-job-apply'), null, 'ws-<짧은 이름> 은 실제 작업이 아니다');
});
t('R25 surfTaskKeep: ws-<id> 는 열린 하위 세션이면 살리고, 시작 멈춤이면 fail, 없거나 완료면 굳힌다', () => {
  const A = 'aaaaaaaaaaaaaaaa'; const B = 'bbbbbbbbbbbbbbbb'; const C = 'cccccccccccccccc'; const D = 'dddddddddddddddd';
  const keep = L.surfTaskKeep({ kids: new Map([[A, { done: false, startStuck: false }], [B, { done: false, startStuck: true }], [C, { done: true, startStuck: false }]]), stuckNote: '첫 지시 안 들어감' });
  assert.strictEqual(keep('ws-' + A), 'keep');
  assert.deepStrictEqual(keep('ws-' + B), { state: 'fail', note: '첫 지시 안 들어감' });
  assert.strictEqual(keep('ws-' + C), null);
  assert.strictEqual(keep('ws-' + D), null, '없는 하위 세션');
  assert.strictEqual(keep('ws-' + A + 'x'), null, '16자 hex 가 아니다');
});
t('R25 surfFreeze(함수): keep 은 그대로, fail 은 note 와 함께 fail, 그 밖은 unk, task 없는 항목은 unk', () => {
  const snap = L.surfBuild([L.surfOpParse(SJ({ op: 'put', s: 'k', at: 100, parts: [stepsPart([{ id: 'a', label: 'A', state: 'run', task: 'real' }, { id: 'b', label: 'B', state: 'run', task: 'ws-xx' }, { id: 'c', label: 'C', state: 'wait', task: 'stuck' }, { id: 'd', label: 'D', state: 'wait' }, { id: 'e', label: 'E', state: 'ok', task: 'real' }])] }))], 0, 200);
  const f = L.surfFreeze(snap, (task) => (task === 'real' ? 'keep' : task === 'stuck' ? { state: 'fail', note: '멈춤' } : null)).surfaces[0].parts[0].items;
  assert.deepStrictEqual(f.map((i) => i.state), ['run', 'unk', 'fail', 'unk', 'ok']);
  assert.strictEqual(f[2].note, '멈춤');
});
// ---- R27 앱이 직접 그리는 백그라운드 목록 ----
const actLine = (o) => JSON.stringify(Object.assign({ v: 1 }, o));
t('R27 actParse: pre 의 bg 와 post 의 bt 를 남기고, 형식이 틀리면 뺀다', () => {
  const r = L.actParse([actLine({ at: 100, k: 'pre', id: 'x1', tool: 'Bash', sum: 'gradle build', bg: true }), actLine({ at: 101, k: 'post', id: 'x1', tool: 'Bash', bg: true, bt: 'b7k2' }),
    actLine({ at: 102, k: 'pre', id: 'x2', tool: 'Bash', sum: 'ls', bg: 'yes' }), actLine({ at: 103, k: 'post', id: 'x2', tool: 'Bash', bt: 'a b' })].join('\n'), { main: true });
  assert.strictEqual(r.items[0].bg, true); assert.strictEqual(r.items[0].bt, 'b7k2');
  assert.ok(!('bg' in r.items[1]) && !('bt' in r.items[1]));
});
t('R27 surfAppBg: 창 안의 bg 호출마다 한 줄, id 로 먼저 짝짓고 없으면 설명으로, 알림이 없으면 run(6시간 뒤 unk)', () => {
  const acts = [
    { id: 'a', tool: 'Bash', sum: 'gradle build', at: 1000, bg: true, bt: 'b1' },
    { id: 'b', tool: 'Agent', sum: '브랜치 조사', at: 2000, bg: true, sa: 'ag9' },
    { id: 'c', tool: 'Bash', sum: 'npm test', at: 3000, bg: true },
    { id: 'd', tool: 'Bash', sum: 'lint', at: 4000, bg: true },
    { id: 'e', tool: 'Read', sum: 'x', at: 1500 },
    { id: 'f', tool: 'Bash', sum: 'old', at: 10, bg: true },
  ];
  const notes = [{ id: 'b1', status: 'completed', name: '', cmd: 'other', at: 5000 }, { id: 'ag9', status: 'failed', name: '', cmd: '', at: 6000 }, { id: 'zz', status: 'completed', name: '', cmd: 'npm test', at: 7000 }, { id: 'old', status: 'completed', name: '', cmd: 'lint', at: 2500 }];
  const sf = L.surfAppBg(acts, notes, 500, Infinity, 9000);
  assert.strictEqual(sf.s, L.SURFP_APP_BG); assert.strictEqual(sf.app, true);
  assert.deepStrictEqual(sf.parts[0].items.map((i) => [i.label, i.state]), [['gradle build', 'ok'], ['브랜치 조사', 'fail'], ['npm test', 'ok'], ['lint', 'run']], '시작보다 앞선 알림은 짝짓지 않는다');
  assert.strictEqual(L.surfAppBg(acts, [], 500, Infinity, 1000 + L.SURFP_BG_TTL_MS).parts[0].items[0].state, 'unk');
  assert.strictEqual(L.surfAppBg(acts, notes, 0, 5, 9000), null, '창 안에 bg 호출이 없으면 null');
  const two = [{ id: 'p', tool: 'Bash', sum: 'build', at: 100, bg: true, bt: 'x' }, { id: 'q', tool: 'Bash', sum: 'build', at: 200, bg: true, bt: 'y' }];
  assert.deepStrictEqual(L.surfAppBg(two, [{ id: 'y', status: 'completed', name: '', cmd: 'build', at: 300 }], 0, Infinity, 400).parts[0].items.map((i) => i.state), ['run', 'ok'], 'id 가 있으면 설명으로 짝짓지 않는다');
  const used = new Set(); const n1 = [{ id: '', status: 'completed', name: '', cmd: 'build', at: 300 }];
  const a1 = [{ id: 'p', tool: 'Bash', sum: 'build', at: 100, bg: true }]; const a2 = [{ id: 'q', tool: 'Bash', sum: 'build', at: 200, bg: true }];
  L.surfAppBg(a1, n1, 0, Infinity, 400, used); assert.strictEqual(L.surfAppBg(a2, n1, 0, Infinity, 400, used).parts[0].items[0].state, 'run', '한 알림은 턴을 넘어 두 번 쓰지 않는다');
  assert.strictEqual(L.surfAppBg([{ id: 'g', tool: 'Bash', sum: 's', at: 100, bg: true, ag: 'x' }], [], 0, Infinity, 200), null, '서브에이전트 안 호출은 뺀다');
});
t('R27 talkTaskNotes: 끝남 알림마다 id·status·이름·명령·시각(밀리초)', () => {
  const tn = { role: 'user', sys: 'task', at: 5, text: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>Background command "gradle build" completed (exit code 0)</summary>\n</task-notification>' };
  const n = L.talkTaskNotes([tn, { role: 'assistant', at: 6, text: 'x' }]);
  assert.deepStrictEqual(n, [{ id: 'b1', status: 'completed', name: '', cmd: 'gradle build', at: 5000 }]);
});
t('R27 연결(원문 검사): main 은 활동 기록을 읽어 서피스 파일이 없어도 앱 목록을 붙이고, 모델이 작업 id 목록을 그렸으면 붙이지 않는다. 렌더러는 앱 목록에 제목을 단다. 훅은 bg·bt 를 쓰고 bg 줄을 6시간 남긴다', () => {
  const ms = srcText('main/read-send.js'); const f = ms.slice(ms.indexOf('function surfOut('), ms.indexOf('function fakeSurfOut('));
  assert.ok(f.includes('L.surfAppBg(acts, notes, t.since, t.until, now, used)') && f.includes('modelBg ? null'));
  const r = ms.slice(ms.indexOf('async function readSurfOf('), ms.indexOf("ipcMain.handle('talk:get'"));
  assert.ok(r.includes('actItemsOf(w)') && r.includes('act.key') && r.includes('surfOut(ops, items, act.items, kids)'));
  assert.ok(srcText('renderer/renderer-read.js').includes("sf.app === true ? T('read.live.bg')"));
  const hook = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'scripts', 'talk-log.sh'), 'utf8');
  assert.ok(hook.includes('ti0.get("run_in_background") is True') && hook.includes('\'"bg":true\'') && hook.includes('"bt":') && hook.includes('blim = time.time() - 6 * 3600'));
});

// ---- 새 부품 연결·R24 바로 그리기(원문 검사). read-surface.js 가 2,000줄을 넘어 이리 옮겼다 ----
t('새 부품 연결(원문 검사): 렌더러는 readSurfPart 를 다시 쓰고 종류를 키에 넣으며, 개발 화면에 stat·table·chart·check 가 든다', () => {
  const src = srcText('renderer/renderer-read.js'); const a = src.indexOf('function readLiveFill('); const b = src.indexOf('function readLiveRootFor(');
  const fill = src.slice(a, b); assert.ok(fill.includes('Lib.surfLiveView(p)') && fill.includes('readSurfPart(d, v') && fill.includes("'p:' + p.t + ':' + p.id") && fill.includes('JSON.stringify(p)'));
  assert.ok(!fill.includes('innerHTML'));
  const ms = srcText('main/read-send.js'); const f = ms.slice(ms.indexOf('function fakeSurfOut('), ms.indexOf('live-surf-main'));
  for (const k of ["t: 'stat'", "t: 'table'", "t: 'chart'", "t: 'check'"]) assert.ok(f.includes(k), k);
  assert.ok(L.SURFP_KINDS.length === 12 && L.SURFP_GRAPHS_MAX === 3);
});
t('R24 바로 그리기 연결(원문 검사): main 은 폴더를 fs.watch 로 지켜 80ms 묶음으로 surf:changed 를 보내고, preload·렌더러가 readTick 을 부른다', () => {
  const ms = srcText('main/read-send.js'); const a = ms.indexOf('function surfWatchEnsure('); const w = ms.slice(a, ms.indexOf('live-surf-main'));
  assert.ok(w.includes('fs.watch(dir') && w.includes("'.surf.jsonl'") && w.includes("send('surf:changed', w.id)") && w.includes('}, 80)') && w.includes('old.sid === w.sessionId'));
  const rs = ms.slice(ms.indexOf('async function readSurfOf('), ms.indexOf('@MX:ANCHOR [read-talk-get]'));
  assert.ok(rs.indexOf('surfWatchEnsure(w, dir)') > rs.indexOf('FAKE_TALK') && rs.indexOf('surfWatchEnsure(w, dir)') > rs.indexOf('SMOKE'), '시험 모드에서는 걸지 않는다');
  assert.ok(srcText('main/workspaces.js').includes('READ.surfWatchDrop(id)') && srcText('main/open-past.js').includes('surfWatchDrop(w.id)'), '작업 공간을 닫으면 푼다');
  assert.ok(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8').includes("ipcRenderer.on('surf:changed'"));
  const rr = srcText('renderer/renderer-read.js'); const f = rr.slice(rr.indexOf('function readSurfChanged('), rr.indexOf("$('read-toggle')"));
  assert.ok(f.includes('id !== activeId') && f.includes('!readCurOn') && f.includes('readSurfAgain = true') && f.includes('readTick()') && f.includes('onSurfChanged(readSurfChanged)'));
});

// ---- R29 항목 id 만 쓴 patch(2026-12-17: 'find' 로 보낸 patch 가 버려져 끝난 항목이 「확인 안 됨」으로 굳었다) ----
t('R29 점 없는 patch id: 목록 항목 하나와만 맞으면 그 항목을 바꾸고, 부품 id 가 앞서며, 겹치면 버린다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [stepsPart([{ id: 'find', label: '찾기', state: 'run' }, { id: 'hand', label: '넘기기', state: 'wait' }])]);
  L.surfApply(st, { op: 'patch', s: 'a', at: 2, patches: [{ id: 'find', set: { state: 'ok' } }, { id: 'hand', set: { state: 'run' } }] });
  const it = st.surfaces[0].parts[0].items; assert.strictEqual(it[0].state, 'ok'); assert.strictEqual(it[1].state, 'run'); assert.strictEqual(st.dropped, 0);
  const fr = L.surfFreeze({ surfaces: st.surfaces, dropped: 0 }, true).surfaces[0].parts[0].items; assert.strictEqual(fr[0].state, 'ok'); assert.strictEqual(fr[1].state, 'unk');
  const st2 = { surfaces: [], dropped: 0 };
  LP(st2, [stepsPart([{ id: 'x', label: 'X', state: 'run' }]), { id: 'p2', t: 'steps', items: [{ id: 'x', label: 'X2', state: 'run' }] }]);
  L.surfApply(st2, { op: 'patch', s: 'a', at: 2, patches: [{ id: 'x', set: { state: 'ok' } }] });
  assert.strictEqual(st2.dropped, 1, '두 부품에 같은 항목 id 가 있으면 고르지 않는다');
});

// ---- R31 한 턴에 계획 체크리스트 하나(2026-12-21: 같은 계획을 main·bg-1 로 두 번, 1.10.0 에서 바뀐 계획을 새 id 로 다시 put) ----
t('R31 surfDedupe: 한 턴의 계획 서피스는 마지막 put 만 남기고, 도는 작업·steps 밖 부품·app-bg 는 남긴다', () => {
  const P = (o) => L.surfOpParse(SJ(o));
  const items = (task) => [{ id: 'a', label: '브랜치 확인', state: 'run' }, { id: 'b', label: 'PR 정리', state: 'wait', ...(task ? { task } : {}) }];
  const same = [P({ op: 'put', s: 'main', at: 100, parts: [stepsPart(items())] }), P({ op: 'put', s: 'bg-1', at: 200, parts: [stepsPart(items('ws-0123456789abcdef'))] })];
  const snap = L.surfBuild(same, 0, 1000);
  assert.deepStrictEqual(L.surfDedupe(snap, same).surfaces.map((x) => x.s), ['bg-1'], '같은 계획: 뒤 것만');
  assert.strictEqual(snap.surfaces.length, 2, '원본은 그대로');
  const re = [P({ op: 'put', s: 'bg-1', at: 100, parts: [stepsPart([{ id: 'a', label: '구조 파악', state: 'run' }, { id: 'b', label: 'KPI 고르기', state: 'wait' }])] }),
    P({ op: 'put', s: 'bg-2', at: 200, parts: [stepsPart([{ id: 'a', label: '구조 파악', state: 'ok' }, { id: 'c', label: 'Plane 대조', state: 'wait' }])] }),
    P({ op: 'put', s: 'bg-3', at: 300, parts: [stepsPart([{ id: 'p', label: '프로젝트 만들기', state: 'ok' }, { id: 'q', label: 'Plane 대조', state: 'run' }])] })];
  assert.deepStrictEqual(L.surfDedupe(L.surfBuild(re, 0, 1000), re).surfaces.map((x) => x.s), ['bg-3'], '이름이 바뀐 계획도 마지막 하나만');
  const back = re.concat([P({ op: 'put', s: 'bg-1', at: 400, parts: [stepsPart([{ id: 'a', label: '다시 짠 계획', state: 'run' }])] })]);
  assert.deepStrictEqual(L.surfDedupe(L.surfBuild(back, 0, 1000), back).surfaces.map((x) => x.s), ['bg-1'], '먼저 만든 id 에 다시 put 하면 그것이 마지막');
  const live = [P({ op: 'put', s: 'bg-1', at: 100, parts: [stepsPart([{ id: 'a', label: '조사', state: 'run', task: 'agent_1' }])] }), P({ op: 'put', s: 'bg-2', at: 200, parts: [stepsPart([{ id: 'b', label: '정리', state: 'run' }])] })];
  assert.strictEqual(L.surfDedupe(L.surfBuild(live, 0, 1000), live).surfaces.length, 2, '도는 작업 항목이 있는 앞 계획은 남긴다');
  const done = [P({ op: 'put', s: 'bg-1', at: 100, parts: [stepsPart([{ id: 'a', label: '조사', state: 'ok', task: 'agent_1' }])] }), live[1]];
  assert.deepStrictEqual(L.surfDedupe(L.surfBuild(done, 0, 1000), done).surfaces.map((x) => x.s), ['bg-2'], '끝난 작업 항목뿐이면 뺀다');
  const withNote = [P({ op: 'put', s: 'main', at: 100, parts: [stepsPart(items()), { id: 'n', t: 'note', text: '메모' }] }), same[1]];
  assert.strictEqual(L.surfDedupe(L.surfBuild(withNote, 0, 1000), withNote).surfaces.length, 2, 'steps 밖의 부품이 있는 서피스는 건드리지 않는다');
  const app = { surfaces: [{ s: 'main', title: '', parts: [stepsPart(items())] }, { s: L.SURFP_APP_BG, title: '', app: true, parts: [{ id: 'jobs', t: 'steps', items: items() }] }], dropped: 0 };
  assert.strictEqual(L.surfDedupe(app).surfaces.length, 2, '앱이 만든 목록과는 맞대지 않는다');
  assert.ok(srcText('main/read-send.js').includes('L.surfDedupe(L.surfBuild(ops, t.since, t.until), ops)'), 'surfOut 이 턴 스냅숏에 건다');
});
