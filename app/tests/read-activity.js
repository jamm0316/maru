'use strict';
// 활동 기록 해석(actParse)·터미널 미리보기(termPeek)·작업 중 슬래시 명령 맡아 두기와 모델 바꾸기. read-context.js 가 2,000줄을 넘어 나눴다
const { assert, L, I, fs, path, t, srcText, APP_DIR } = require('./helpers');
// ---- actParse (활동 기록) ----
const al = (k, id, tool, extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000000.5, k, id, tool }, extra || {}));
t('actParse 정상: pre 와 post 를 합친다(순서는 pre 순서, at 은 밀리초)', () => {
  const r = L.actParse([al('pre', 'a', 'Bash', { sum: '가상 실행' }), al('pre', 'b', 'Read', { sum: 'x/y.txt' }), al('post', 'a', 'Bash', { ms: 1200 }), al('post', 'b', 'Read', { ms: 3, err: true })].join('\n') + '\n');
  assert.strictEqual(r.more, 0); assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(r.items[0], { id: 'a', tool: 'Bash', kind: 'cmd', sum: '가상 실행', at: 1700000000500, done: true, ms: 1200, err: false });
  assert.strictEqual(r.items[1].kind, 'read'); assert.strictEqual(r.items[1].err, true);
});
t('actParse post 만 있으면 버리고, pre 만 있으면 진행 중', () => {
  const r = L.actParse([al('post', 'z', 'Bash', { ms: 1 }), al('pre', 'p', 'Grep', { sum: '구역' })].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].id, 'p');
  assert.strictEqual(r.items[0].done, false); assert.strictEqual(r.items[0].ms, null); assert.strictEqual(r.items[0].err, false); assert.strictEqual(r.items[0].kind, 'find');
});
t('actParse 같은 id 의 pre 가 둘이면 첫 것만', () => {
  const r = L.actParse([al('pre', 'a', 'Bash', { sum: '첫째' }), al('pre', 'a', 'Read', { sum: '둘째' })].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].sum, '첫째'); assert.strictEqual(r.items[0].tool, 'Bash');
});
t('actParse 잘못된 id·tool·k·v·at 은 그 줄을 버린다', () => {
  const bad = [
    al('pre', 'a b', 'Bash'), al('pre', '', 'Bash'), al('pre', 'x'.repeat(81), 'Bash'), al('pre', 'ok1', 'Ba sh'), al('pre', 'ok2', ''), al('pre', 'ok3', 'T'.repeat(81)),
    al('mid', 'ok4', 'Bash'), JSON.stringify({ v: 2, at: 1, k: 'pre', id: 'ok5', tool: 'Bash' }), JSON.stringify({ at: 1, k: 'pre', id: 'ok6', tool: 'Bash' }),
    JSON.stringify({ v: 1, at: 0, k: 'pre', id: 'ok7', tool: 'Bash' }), JSON.stringify({ v: 1, at: -3, k: 'pre', id: 'ok8', tool: 'Bash' }), JSON.stringify({ v: 1, at: '5', k: 'pre', id: 'ok9', tool: 'Bash' }),
    JSON.stringify({ v: 1, at: Infinity, k: 'pre', id: 'oka', tool: 'Bash' }), JSON.stringify({ v: 1, at: 1, k: 'pre', id: 5, tool: 'Bash' }), '[1]', 'null',
  ];
  assert.strictEqual(L.actParse(bad.join('\n')).items.length, 0);
  assert.strictEqual(L.actParse(al('pre', 'a_B-1', 'mcp__x.y:z-1')).items.length, 1);
});
t('actParse kind 매핑', () => {
  const k = (tool) => L.actParse(al('pre', 'a', tool)).items[0].kind;
  for (const [tool, kind] of [['Bash', 'cmd'], ['Read', 'read'], ['NotebookRead', 'read'], ['Edit', 'edit'], ['Write', 'edit'], ['NotebookEdit', 'edit'], ['MultiEdit', 'edit'], ['Grep', 'find'], ['Glob', 'find'], ['WebFetch', 'web'], ['WebSearch', 'web'], ['Agent', 'agent'], ['Task', 'agent'], ['Skill', 'other'], ['toString', 'other'], ['__proto__', 'other']]) assert.strictEqual(k(tool), kind, tool);
});
t('actParse sum: 나쁜 글자 제거·줄바꿈은 공백·160자·문자열이 아니면 빈 글', () => {
  const s = (v) => L.actParse(al('pre', 'a', 'Bash', { sum: v })).items[0].sum;
  assert.strictEqual(s('가‮나​다\u0000'), '가나다');
  assert.strictEqual(s('위\n아래\r\n끝\t탭'), '위 아래 끝 탭');
  assert.strictEqual([...s('가'.repeat(500))].length, 160);
  assert.strictEqual(s(5), ''); assert.strictEqual(s(null), ''); assert.strictEqual(s({ a: 1 }), '');
  assert.strictEqual(L.actParse(al('pre', 'a', 'Bash')).items[0].sum, '');
});
t('actParse ms 범위와 err', () => {
  const m = (ms, err) => { const r = L.actParse([al('pre', 'a', 'Bash'), al('post', 'a', 'Bash', { ms, err })].join('\n')).items[0]; return [r.ms, r.err]; };
  assert.deepStrictEqual(m(0, true), [0, true]); assert.deepStrictEqual(m(86400000, undefined), [86400000, false]);
  assert.deepStrictEqual(m(86400001, 'true'), [null, false]); assert.deepStrictEqual(m(-1, 1), [null, false]);
  assert.deepStrictEqual(m(1.5, false), [null, false]); assert.deepStrictEqual(m('9', null), [null, false]);
});
t('actParse 200개 초과는 마지막 200개와 more', () => {
  const lines = []; for (let i = 0; i < 230; i++) lines.push(al('pre', 'i' + i, 'Read', { sum: String(i) }));
  const r = L.actParse(lines.join('\n'));
  assert.strictEqual(r.items.length, 200); assert.strictEqual(r.more, 30); assert.strictEqual(r.items[0].id, 'i30'); assert.strictEqual(r.items[199].id, 'i229');
});
t('actParse 깨진 줄·빈 입력·문자열 아닌 입력', () => {
  const r = L.actParse(['{깨짐', '', al('pre', 'a', 'Bash'), '{"v":1'].join('\n'));
  assert.strictEqual(r.items.length, 1);
  for (const v of [null, undefined, 5, {}, [], '']) assert.deepStrictEqual(L.actParse(v), { items: [], more: 0 });
});
t('actParse 512KB 초과는 뒤쪽만 읽고 첫 줄은 버린다', () => {
  const pad = al('pre', 'old', 'Bash', { sum: 'x'.repeat(100) }); const lines = []; let len = 0;
  while (len < L.ACT_TEXT_MAX + 5000) { const l = pad.replace('old', 'o' + lines.length); lines.push(l); len += l.length + 1; }
  lines.push(al('pre', 'newest', 'Read'));
  const r = L.actParse(lines.join('\n'));
  assert.ok(r.items.length > 0 && r.items.length <= 200); assert.strictEqual(r.items[r.items.length - 1].id, 'newest');
  assert.ok(!r.items.some((x) => x.id === 'o0'));
});

// ---- termPeek (터미널 미리보기) ----
const PEEK_BORDER = '─'.repeat(40);
const peek = (lines, n) => L.termPeek({ lines, cursorY: 0, rows: lines.length }, n).lines;
t('termPeek 입력줄 상자가 있으면 그 위 줄들만 고른다', () => {
  assert.deepStrictEqual(peek(['첫 줄', '둘째 줄   ', '', '셋째 줄', PEEK_BORDER, '> ', PEEK_BORDER, '  가상 상태 줄']), ['첫 줄', '둘째 줄', '', '셋째 줄']);
});
t('termPeek 상자가 없으면 화면 마지막 줄에서 올라간다(맨 아래 빈 줄은 건너뜀)', () => {
  assert.deepStrictEqual(peek(['가', '나', '', '', '']), ['가', '나']);
  assert.deepStrictEqual(peek(['가', PEEK_BORDER, '나']), ['가', PEEK_BORDER, '나']); // 경계선이 하나뿐이면 상자가 아니다
});
t('termPeek 경계선 사이가 0줄이거나 30줄 초과면 상자가 아니다', () => {
  assert.deepStrictEqual(peek(['가', PEEK_BORDER, PEEK_BORDER, '나']), ['가', PEEK_BORDER, PEEK_BORDER, '나']);
  const big = ['위', PEEK_BORDER].concat(Array(31).fill('칸'), [PEEK_BORDER]);
  assert.strictEqual(peek(big, 20).length, 20);
  const ok = ['위', PEEK_BORDER].concat(Array(30).fill('칸'), [PEEK_BORDER]);
  assert.deepStrictEqual(peek(ok), ['위']);
});
t('termPeek 빈 화면·빈 줄 줄이기·maxLines', () => {
  assert.deepStrictEqual(peek(['', '  ', '']), []);
  assert.deepStrictEqual(peek(['', '', '가', '', '', '', '나', '']), ['가', '', '나']);
  const many = Array.from({ length: 30 }, (_, i) => '줄' + i);
  assert.deepStrictEqual(peek(many, 3), ['줄27', '줄28', '줄29']);
  assert.strictEqual(peek(many).length, 8); assert.strictEqual(peek(many, 99).length, 20); assert.strictEqual(peek(many, 0).length, 8); assert.strictEqual(peek(many, 2.5).length, 8);
});
t('termPeek 200자 자름과 나쁜 글자 제거', () => {
  const r = peek(['가'.repeat(300), 'a‮b​c\t d']);
  assert.strictEqual([...r[0]].length, 200); assert.strictEqual(r[1], 'abc  d');
});

// ---- 작업 중 슬래시 명령 맡아 두기(R45)·모델 바꾸기(R46) ----
t('readModelCmd: `/model <별칭>` 한 줄만, 별칭은 다섯 개', () => {
  assert.deepStrictEqual(L.READ_MODEL_ALIASES, ['default', 'fable', 'opus', 'sonnet', 'haiku']);
  for (const a of L.READ_MODEL_ALIASES) assert.strictEqual(L.readModelCmd('/model ' + a), a);
  assert.strictEqual(L.readModelCmd('  /model Sonnet  '), 'sonnet');
  for (const bad of ['/model', '/model gpt', '/model sonnet now', '/model sonnet\n/clear', '/models sonnet', 'model sonnet', '/model claude-opus-5-5', '', null]) assert.strictEqual(L.readModelCmd(bad), null, String(bad));
});
t('cmdHoldAdd: 허용 목록의 명령만, /exit 은 거부, 다섯 개까지, 모델 바꾸기는 목록 밖에서 받는다', () => {
  const items = [{ name: 'clear', kind: 'builtin' }, { name: 'compact', kind: 'builtin' }, { name: 'exit', kind: 'builtin' }, { name: 'recall', kind: 'skill' }, { name: 'model', kind: 'skill' }];
  assert.deepStrictEqual(L.cmdHoldAdd([], '/compact', items), { ok: true, list: ['/compact'] });
  assert.deepStrictEqual(L.cmdHoldAdd(['/compact'], '/recall 지난번 일', items), { ok: true, list: ['/compact', '/recall 지난번 일'] });
  assert.strictEqual(L.cmdHoldAdd([], '/exit', items).reason, 'cmdexit');
  assert.strictEqual(L.cmdHoldAdd([], '/nope', items).reason, 'slash-unknown');
  assert.strictEqual(L.cmdHoldAdd([], '/compact', null).reason, 'slash-unknown');
  assert.strictEqual(L.cmdHoldAdd([], '/model', items).reason, 'slash-unknown'); // 인자 없는 /model(선택 창)은 목록에 있어도 막는다(SLASH_BLOCK)
  assert.strictEqual(L.cmdHoldAdd([], '/config', items).reason, 'slash-unknown');
  assert.deepStrictEqual(L.cmdHoldAdd([], '/recall https://a.b/c\n\n그리고 정리해줘', items), { ok: true, list: ['/recall https://a.b/c\n\n그리고 정리해줘'] }); // 여러 줄 슬래시 글도 맡는다(R8)
  assert.strictEqual(L.cmdHoldAdd([], '/nope\n더', items).reason, 'slash-unknown'); assert.strictEqual(L.cmdHoldAdd([], '/exit\n더', items).reason, 'cmdexit');
  assert.strictEqual(L.cmdHoldAdd([], '안녕', items).reason, 'invalid');
  assert.strictEqual(L.cmdHoldAdd([], '/clear/x', items).reason, 'invalid');
  assert.deepStrictEqual(L.cmdHoldAdd([], '/model haiku', []), { ok: true, list: ['/model haiku'] });
  const five = ['/clear', '/clear', '/clear', '/clear', '/clear'];
  assert.strictEqual(L.cmdHoldAdd(five, '/compact', items).reason, 'cmdmax');
  assert.strictEqual(L.READ_CMD_HOLD_MAX, 5);
});
t('readModelPending: 새 별칭이 이름에 보일 때까지, 30분까지. 기본값은 기다림으로 보지 않는다', () => {
  const now = 1e12;
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'opus', now + 1000), true);
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'sonnet', now + 1000), false);
  assert.strictEqual(L.readModelPending({ alias: 'default', from: 'opus', at: now }, 'opus', now + 1000), false); // 기본값은 무엇으로 풀리는지 모른다
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'opus', now + L.READ_MODEL_PENDING_MS + 1), false);
  assert.strictEqual(L.readModelPending({ alias: 'gpt', from: 'opus', at: now }, 'opus', now), false);
  assert.strictEqual(L.readModelPending(null, 'opus', now), false);
});
t('readModelAskKept: 모델 바꾸기 확인 카드에서 바꾸기만 허락이고, 취소·직접 입력·대화로 답하기면 기다림 표시를 지운다', () => {
  const yes = [{ q: 0, labels: [0], other: '' }]; const no = [{ q: 0, labels: [1], other: '' }];
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', yes), false);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', no), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', [{ q: 0, labels: [], other: '잠깐' }]), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'chat', []), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'terminal', []), false, '터미널로 넘기면 결과를 모른다');
  assert.strictEqual(L.readModelAskKept('toolu_01abc', 'answer', no), false, '다른 질문 카드는 건드리지 않는다');
  assert.strictEqual(L.readModelAskKept(null, 'chat', []), false);
  const core = srcText('renderer/renderer-core.js');
  assert.ok(core.includes('if (Lib.readModelAskKept(askId, action, picks) && readModelWant.delete(id) && id === readCurId) { readModelSig = \'\'; renderReadModel(readModelName); }'), '취소하면 렌더러가 기다림 표시를 지운다');
});
t('read:send 는 `/model <별칭>` 만 명령 목록 밖에서 받고, 작업 중 명령은 렌더러가 맡아 평소 길로 보낸다', () => {
  const main = srcText('main/read-send.js');
  assert.ok(/const modelPick = L\.readModelCmd\(c\.text\) !== null;/.test(main));
  assert.ok(/\(!modelPick && !L\.slashAllowed\(slash, cmdItemsOf\(w\)\)\)/.test(main));
  assert.ok(/L\.readForceOk\(scan, sc\) && arg\.auto !== true\) return readSendChecked/.test(main), '앱이 맡아 둔 명령을 보낼 때는 터미널 입력줄의 글을 지우지 않는다');
  assert.ok(/if \(auto === true\) a\.auto = true;/.test(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8')));
  const rr = srcText('renderer/renderer-read.js');
  assert.ok(/if \(readCmdHoldTry\(\)\) return;/.test(rr));
  const send = rr.slice(rr.indexOf('async function readCmdSend('), rr.indexOf('function readCmdTick('));
  assert.ok(/window\.maru\.readSend\(id, text, undefined, undefined, auto === true\)/.test(send) && !/readSendBusy|term\.write|TUI\.write/.test(send), '맡아 둔 명령은 평소 길(read:send)로만 보낸다');
  for (const k of ['read.hold.tag.busy', 'read.input.cmdhold', 'read.input.cmdheld', 'read.input.modelheld', 'read.input.cmdexit', 'read.input.cmdmax', 'read.input.cmdgiveup', 'read.model.foot', 'read.model.list', 'read.model.pend']) for (const l of ['ko', 'en']) assert.ok(I.t(l, k) !== k, l + ' ' + k);
  for (const a of L.READ_MODEL_ALIASES) for (const l of ['ko', 'en']) assert.ok(I.t(l, 'read.model.d.' + a) !== 'read.model.d.' + a);
});
t('autoCompactStep: 55% 경계·쉬는 5초·쓰던 글·압축 중·한 번만·40% 재무장', () => {
  const T = 1700000000000; const size = 200000;
  const c = (p) => ({ on: true, tok: 110000, size, ux: 'idle', draft: false, precompact: false, stale: false, ...p });
  const step = (st, p, at) => L.autoCompactStep(st, c(p), at);
  const s0 = step(null, {}, T); // 처음 쉬는 것을 본 때: 아직 보내지 않는다(5초를 기다린다)
  assert.strictEqual(s0.send, false); assert.strictEqual(s0.st.idleAt, T);
  assert.strictEqual(step(s0.st, {}, T + 4999).send, false);
  const s1 = step(s0.st, {}, T + 5000); assert.strictEqual(s1.send, true); assert.strictEqual(s1.st.sent, true);
  assert.strictEqual(step(s1.st, {}, T + 9000).send, false, '한 번 보낸 뒤에는 보내지 않는다');
  assert.strictEqual(step(s1.st, { tok: 90000 }, T + 9000).send, false, '40% 위에서는 다시 열리지 않는다');
  const re = step(s1.st, { tok: 70000 }, T + 9000); assert.strictEqual(re.st.sent, false, '40% 밑으로 내려가면 다시 연다');
  assert.strictEqual(step(re.st, {}, T + 20000).send, true); // 다시 연 뒤 55% 를 넘으면 쉰 시간(idleAt)이 이어져 바로 보낼 수 있다
  const ready = { idleAt: T, sent: false };
  assert.strictEqual(L.autoCompactStep(ready, c({ tok: 109999 }), T + 6000).send, false, '54.99% 는 보내지 않는다');
  assert.strictEqual(L.autoCompactStep(ready, c({ tok: 110000 }), T + 6000).send, true, '55% 는 보낸다');
  for (const p of [{ on: false }, { on: undefined }, { tok: null }, { size: null }, { size: 0 }, { ux: 'busy' }, { ux: 'waiting' }, { draft: true }, { precompact: true }, { stale: true }])
    assert.strictEqual(L.autoCompactStep(ready, c(p), T + 6000).send, false, JSON.stringify(p));
  assert.strictEqual(L.autoCompactStep({ idleAt: T, sent: false }, c({ ux: 'busy' }), T + 6000).st.idleAt, null, '쉬지 않으면 쉰 시각을 지운다');
  assert.strictEqual(L.autoCompactStep(null, null, T).send, false);
  assert.strictEqual(L.AUTO_COMPACT_PCT, 55); assert.strictEqual(L.AUTO_COMPACT_REARM_PCT, 40);
  assert.strictEqual(L.autoCompactOn(null), true); assert.strictEqual(L.autoCompactOn({}), true);
  assert.strictEqual(L.autoCompactOn({ autoCompact: false }), false); assert.strictEqual(L.autoCompactOn({ autoCompact: true }), true);
  const prof = { name: '가', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00.000Z' };
  assert.strictEqual(L.validateProfile({ ...prof, autoCompact: false }).autoCompact, false);
  assert.strictEqual('autoCompact' in L.validateProfile({ ...prof, autoCompact: 'x' }), false);
});
t('chatClearBlock: 일하는 중·압축 중·쓰던 글은 끄고 이유를 낸다', () => {
  const ok = { ux: 'idle', comp: false, lock: '', draft: false };
  assert.strictEqual(L.chatClearBlock(ok), '');
  for (const p of [{ ux: 'busy' }, { ux: 'waiting' }, { comp: true }, { lock: 'busy' }, { lock: 'wait' }, { lock: 'settling' }]) assert.strictEqual(L.chatClearBlock({ ...ok, ...p }), 'busy', JSON.stringify(p));
  for (const p of [{ draft: true }, { lock: 'draft' }, { lock: 'touched' }, { lock: 'first-touched' }]) assert.strictEqual(L.chatClearBlock({ ...ok, ...p }), 'draft', JSON.stringify(p));
  for (const p of [{ lock: 'ended' }, { lock: 'shell' }, { lock: 'notclaude' }]) assert.strictEqual(L.chatClearBlock({ ...ok, ...p }), 'off', JSON.stringify(p));
  assert.strictEqual(L.chatClearBlock({ ...ok, ux: 'busy', draft: true }), 'busy'); assert.strictEqual(L.chatClearBlock(null), 'off');
});
t('자동 압축·대화 지우기: 보내는 글은 /compact·/clear 한 줄, 문구는 두 언어, 규칙 예외 한 줄', () => {
  const rd = srcText('main/read-send.js'); const tick = rd.slice(rd.indexOf('async function autoCompactTick('), rd.indexOf('// 다른 파일이 쓰는 상수'));
  assert.ok(/readSendChecked\(w, '\/compact', \(cx\) => L\.readCanSend\(cx\), \{ upOk: true, auto: true \}\)/.test(tick) && !/term\.write|TUI\.write|pty\.write/.test(tick));
  assert.ok(/ctx\.tok/.test(tick) && !/\.pct\b/.test(tick), '세는 값은 tok/size 다');
  assert.ok(/READ\.autoCompactTick\(\)/.test(srcText('main.js')));
  const core = srcText('renderer/renderer-core.js'); assert.ok(/window\.maru\.readSend\(id, '\/clear'\)/.test(core) && /openModal\(\$\('dlg-clear'\)/.test(core));
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer/index.html'), 'utf8');
  assert.ok(/id="clr-ok" data-i18n="clear.ok"/.test(html) && /class="btn danger" id="clr-ok"/.test(html) && !/class="[^"]*danger[^"]*" id="clr-cancel"/.test(html) && !/class="read-clear[^"]*danger/.test(html));
  for (const k of ['read.ac', 'read.ac.tip', 'read.clear', 'read.clear.tip', 'read.clear.busy', 'read.clear.draft', 'read.clear.off', 'read.clear.fail', 'clear.title', 'clear.body', 'clear.ok']) for (const l of ['ko', 'en']) assert.ok(I.t(l, k) !== k, l + ' ' + k);
  assert.ok(!/\d/.test(I.t('ko', 'read.ac.tip')) && !/\d/.test(I.t('en', 'read.ac.tip')), '툴팁에 숫자를 쓰지 않는다');
  assert.ok(/R46\. 자동 압축/.test(fs.readFileSync(path.join(APP_DIR, 'CLAUDE.md'), 'utf8')));
});
t('autoCompactDraft: 터미널 입력줄이나 읽기 화면 입력창에 쓰던 글이 있으면 참', () => {
  assert.strictEqual(L.autoCompactDraft({ dirty: false }, { draft: false }), false);
  assert.strictEqual(L.autoCompactDraft({ dirty: true }, {}), true);
  assert.strictEqual(L.autoCompactDraft({ dirty: false }, { draft: true }), true);
  assert.strictEqual(L.autoCompactDraft({ dirty: false }, { readTaDraft: true }), true, '읽기 화면 입력창의 글');
  assert.strictEqual(L.autoCompactDraft(null, null), false);
  const c = (p) => ({ on: true, tok: 150000, size: 200000, ux: 'idle', draft: false, precompact: false, stale: false, ...p });
  assert.strictEqual(L.autoCompactStep({ idleAt: 0, sent: false }, c({ draft: L.autoCompactDraft({}, { readTaDraft: true }) }), 6000).send, false, '쓰던 글이 있으면 보내지 않는다');
  const core = srcText('renderer/renderer-core.js'); const pre = srcText('preload.js'); const op = srcText('main/open-past.js');
  assert.ok(/readTaDraft\(activeId, dv\)/.test(core) && /read:ta-draft/.test(pre) && /read:ta-draft/.test(op), '렌더러가 값이 바뀔 때 main 에 알린다');
});
