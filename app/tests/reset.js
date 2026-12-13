'use strict';
// @MX:NOTE 처음부터 다시 시작(초기화) 순수 함수와 연결 점검(docs/specs/app-reset.md)
// @MX:SPEC docs/specs/app-reset.md
// 실제 폴더는 건드리지 않는다. 가짜 io 와 임시 폴더(helpers 의 tmp)만 쓴다.
const { assert, L, I, fs, path, t, srcText, tmp } = require('./helpers');

const NOW = new Date(2026, 11, 13, 9, 5, 7);
const planOf = (have) => L.resetPlan({ memDir: '/h/.claude/projects/x/memory', dataDir: '/r/data', trashRoot: '/t', now: NOW, exists: (p) => have.includes(p) });
const ALL = ['/h/.claude/projects/x/memory', '/r/data/profile.json', '/r/data/todos.txt', '/r/data/todo-done.txt', '/r/data/suggestions.txt', '/r/data/skill-proposals', '/r/data/squad-proposals'];

t('resetStamp 은 콜론 없이 분까지 쓴다', () => { assert.strictEqual(L.resetStamp(NOW), '2026-12-13 09.05'); });
t('koEulReul: 받침에 따라 을·를, 한글이 아니면 을(를)', () => {
  assert.strictEqual(L.koEulReul('이름'), '이름을'); assert.strictEqual(L.koEulReul('이름, 기억 3개'), '이름, 기억 3개를');
  assert.strictEqual(L.koEulReul('이름, 할 일 2개'), '이름, 할 일 2개를'); assert.strictEqual(L.koEulReul('제안'), '제안을');
  assert.strictEqual(L.koEulReul('abc'), 'abc을(를)'); assert.strictEqual(L.koEulReul(''), '을(를)');
});
t('resetItemsText: 개수 0인 항목은 빼고 이름은 늘 넣는다', () => {
  assert.strictEqual(L.resetItemsText('ko', { mems: 3, todos: 2, props: 1 }), '이름, 기억 3개, 할 일 2개, 제안 1개를');
  assert.strictEqual(L.resetItemsText('ko', { mems: 0, todos: 2, props: 0 }), '이름, 할 일 2개를');
  assert.strictEqual(L.resetItemsText('ko', { mems: 0, todos: 0, props: 0 }), '이름을');
  assert.strictEqual(L.resetItemsText('en', { mems: 3, todos: 0, props: 1 }), 'your name, memories (3), suggestions (1)');
  assert.strictEqual(L.resetItemsText('en', { mems: NaN, todos: -1 }), 'your name');
});
t('resetLabel·resetStuckLines: 되돌리지 못한 항목의 원래 자리', () => {
  const p = planOf(ALL);
  assert.strictEqual(L.resetLabel('ko', 'todos'), '할 일'); assert.strictEqual(L.resetLabel('en', 'trash'), 'Trash folder'); assert.strictEqual(L.resetLabel('ko', 'zzz'), 'zzz');
  assert.deepStrictEqual(L.resetStuckLines('ko', p, ['profile', 'memory'], '/h'), ['기억 폴더: ~/.claude/projects/x/memory', '이름(프로필): /r/data/profile.json']);
});
t('resetRun: 오류 코드를 보고한다(알 수 없으면 UNKNOWN)', () => {
  const mk = (e) => ({ mkdir() {}, rename(a) { if (a === '/r/data/todos.txt') throw e; } });
  const err = Object.assign(new Error('x'), { code: 'EXDEV' });
  assert.strictEqual(L.resetRun(planOf(ALL), mk(err)).code, 'EXDEV');
  assert.strictEqual(L.resetRun(planOf(ALL), mk(new Error('x'))).code, 'UNKNOWN');
  assert.strictEqual(L.resetRun(planOf(ALL), { mkdir() { throw err; }, rename() {} }).code, 'EXDEV');
});
t('resetPlan 은 있는 항목만 휴지통 폴더 하나 아래로 잡는다', () => {
  const p = planOf(ALL);
  assert.strictEqual(p.dir, '/t/마루 초기화 2026-12-13 09.05');
  assert.deepStrictEqual(p.items.map((x) => x.key), ['memory', 'profile', 'todos', 'todoDone', 'suggestions', 'skillProposals', 'squadProposals']);
  assert.ok(p.items.every((x) => x.to.startsWith(p.dir + '/')));
  assert.deepStrictEqual(planOf(['/r/data/todos.txt']).items.map((x) => x.key), ['todos']);
  assert.strictEqual(planOf([]).items.length, 0);
});
t('resetPlan 은 data/state·프로젝트·setup.json 을 옮기지 않는다', () => {
  const p = planOf([...ALL, '/r/data/state', '/r/data/projects', '/r/data/projects.txt', '/r/data/setup.json', '/r/data/workspaces.json']);
  assert.strictEqual(p.items.length, 7);
  assert.ok(!p.items.some((x) => /\/data\/(state|projects|setup|workspaces)/.test(x.from)));
});
t('resetPlan 은 memDir 이 null 이면 기억 폴더를 뺀다', () => {
  const p = L.resetPlan({ memDir: null, dataDir: '/r/data', trashRoot: '/t', now: NOW, exists: () => true });
  assert.ok(!p.items.some((x) => x.key === 'memory'));
});

const fakeIo = (failOn) => {
  const log = [];
  return { log, mkdir: (d) => { if (failOn === 'mkdir') throw new Error('x'); log.push(['mkdir', d]); }, rename: (a, b) => { if (failOn && (failOn === a || failOn === b)) throw new Error('x'); log.push(['mv', a, b]); } };
};
t('resetRun: 모두 옮기고 after 를 부른다', () => {
  const p = planOf(ALL); const io = fakeIo(null); let called = 0;
  const r = L.resetRun(p, io, () => { called++; return true; });
  assert.deepStrictEqual([r.ok, r.moved.length, called], [true, 7, 1]);
  assert.deepStrictEqual(io.log[0], ['mkdir', p.dir]);
});
t('resetRun: 중간에 실패하면 옮긴 것을 거꾸로 되돌리고 after 는 부르지 않는다', () => {
  const p = planOf(ALL); const io = fakeIo('/r/data/suggestions.txt'); let called = 0;
  const r = L.resetRun(p, io, () => { called++; return true; });
  assert.deepStrictEqual([r.ok, r.failed, called], [false, 'suggestions', 0]);
  assert.deepStrictEqual(r.rolledBack, ['todoDone', 'todos', 'profile', 'memory']);
  assert.deepStrictEqual(r.stuck, []);
  const back = io.log.filter((x) => x[0] === 'mv').slice(4);
  assert.deepStrictEqual(back.map((x) => x[2]), ['/r/data/todo-done.txt', '/r/data/todos.txt', '/r/data/profile.json', '/h/.claude/projects/x/memory']);
});
t('resetRun: 첫 항목 실패와 휴지통 폴더 실패', () => {
  const r1 = L.resetRun(planOf(ALL), fakeIo('/h/.claude/projects/x/memory'));
  assert.deepStrictEqual([r1.ok, r1.failed, r1.rolledBack.length], [false, 'memory', 0]);
  const r2 = L.resetRun(planOf(ALL), fakeIo('mkdir'));
  assert.deepStrictEqual([r2.ok, r2.failed], [false, 'trash']);
});
t('resetRun: after 가 실패하면(false·던짐) 모두 되돌리고 setup 으로 보고한다', () => {
  for (const after of [() => false, () => { throw new Error('x'); }]) {
    const io = fakeIo(null); const r = L.resetRun(planOf(ALL), io, after);
    assert.deepStrictEqual([r.ok, r.failed, r.rolledBack.length], [false, 'setup', 7]);
  }
});
t('resetRun: 되돌리기도 실패하면 stuck 에 남긴다', () => {
  const p = planOf(ALL); const moved = [];
  const io = { mkdir() {}, rename(a, b) { if (a === '/r/data/suggestions.txt') throw new Error('x'); if (a === p.items[1].to) throw new Error('back'); moved.push([a, b]); } };
  const r = L.resetRun(p, io);
  assert.deepStrictEqual([r.ok, r.failed, r.stuck], [false, 'suggestions', ['profile']]);
  assert.deepStrictEqual(r.rolledBack, ['todoDone', 'todos', 'memory']);
});
t('resetRun: 실제 임시 폴더에서 옮기고, 실패 때 제자리로 돌아온다', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'reset-'));
  const mem = path.join(root, 'mem'); const data = path.join(root, 'data'); const trash = path.join(root, 'trash');
  fs.mkdirSync(mem); fs.mkdirSync(data); fs.mkdirSync(trash); fs.writeFileSync(path.join(mem, 'a.md'), 'm');
  fs.writeFileSync(path.join(data, 'profile.json'), '{}'); fs.writeFileSync(path.join(data, 'todos.txt'), 't');
  const exists = (p) => fs.existsSync(p);
  const io = { mkdir: (d) => fs.mkdirSync(d, { recursive: true }), rename: (a, b) => fs.renameSync(a, b) };
  const bad = L.resetPlan({ memDir: mem, dataDir: data, trashRoot: trash, now: NOW, exists });
  const blocked = bad.items.find((x) => x.key === 'todos'); fs.mkdirSync(blocked.to, { recursive: true }); fs.writeFileSync(path.join(blocked.to, 'x'), 'x'); // 목적지가 비어 있지 않은 폴더 -> 파일을 옮기지 못한다
  const r = L.resetRun(bad, io);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.failed, 'todos');
  assert.ok(fs.existsSync(path.join(mem, 'a.md')) && fs.existsSync(path.join(data, 'profile.json')) && fs.existsSync(path.join(data, 'todos.txt')));
  fs.rmSync(bad.dir, { recursive: true, force: true });
  const good = L.resetPlan({ memDir: mem, dataDir: data, trashRoot: trash, now: new Date(NOW.getTime() + 5000), exists });
  const r2 = L.resetRun(good, io);
  assert.strictEqual(r2.ok, true);
  assert.ok(!fs.existsSync(mem) && !fs.existsSync(path.join(data, 'profile.json')));
  assert.strictEqual(fs.readFileSync(path.join(good.dir, 'memory', 'a.md'), 'utf8'), 'm');
});

t('resetSetupState 는 metAt·dismissedAt 만 비운다', () => {
  const st = { v: 1, homeAt: '2026-01-01T00:00:00.000Z', connect: 'later', doneAt: '2026-01-02T00:00:00.000Z', metAt: '2026-01-03T00:00:00.000Z', dismissedAt: '2026-01-04T00:00:00.000Z' };
  const r = L.resetSetupState(st);
  assert.deepStrictEqual(r, { ...st, metAt: null, dismissedAt: null });
  assert.ok(L.validateSetupState(r));
  assert.deepStrictEqual(L.resetSetupState(null), L.defaultSetupState());
});
t('resetAllowed: 패키지 앱은 관리형 홈만, 개발 실행은 모두 임시 폴더일 때만', () => {
  const base = { root: '/tmp/a/home', claudeDir: '/tmp/a/claude', userData: '/tmp/a/ud', tmpRoots: ['/tmp'] };
  assert.deepStrictEqual(L.resetAllowed({ ...base, packaged: true, managed: true, root: '/Users/x/.maru' }), { ok: true });
  assert.strictEqual(L.resetAllowed({ ...base, packaged: true, managed: false }).reason, 'dev');
  assert.deepStrictEqual(L.resetAllowed({ ...base, packaged: false, managed: true }), { ok: true });
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, root: '/Users/x/.maru' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, claudeDir: '/Users/x/.claude' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, userData: '/Users/x/Library' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: false }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, root: '/tmpx/a' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: true, managed: true, root: '' }).reason, 'no-root');
});
t('resetAtText 와 resetBlocksReflect', () => {
  assert.strictEqual(L.resetAtText(1781600123456), '1781600123\n');
  assert.strictEqual(L.resetBlocksReflect({ resetAtSec: 100, startedAtSec: 99 }), true);
  assert.strictEqual(L.resetBlocksReflect({ resetAtSec: 100, startedAtSec: 100 }), false);
  assert.strictEqual(L.resetBlocksReflect({ resetAtSec: 100, startedAtSec: 101 }), false);
  for (const bad of [{ resetAtSec: NaN, startedAtSec: 1 }, { resetAtSec: 100, startedAtSec: 0 }, { resetAtSec: 0, startedAtSec: 1 }, {}]) assert.strictEqual(L.resetBlocksReflect(bad), false);
});

t('초기화 연결: 메뉴·IPC·미리 불러오기·문구가 이어진다', () => {
  const main = srcText('main.js'); const rd = srcText('renderer/renderer.js'); const pre = srcText('preload.js');
  assert.ok(/ipcMain\.handle\('reset:start'/.test(main) && /resetStart: \(\) => ipcRenderer\.invoke\('reset:start'\)/.test(pre));
  assert.ok(main.includes("sendToRenderer('ui:reset')") && pre.includes("'ui:reset'") && rd.includes('window.maru.onReset'));
  assert.ok(!main.includes('menu.firstMeeting') && !rd.includes('menu.firstMeeting') && !main.includes("'ui:meet'"));
  assert.ok(rd.includes("T('menu.reset'), 'menuitem', startReset"));
  for (const lang of ['ko', 'en']) for (const k of ['menu.reset', 'reset.title', 'reset.detail', 'reset.ok', 'reset.failA.title', 'reset.failA.detail', 'reset.failB.title', 'reset.failB.detail', 'reset.failB.open', 'reset.failB.close', 'reset.busy.title', 'reset.busy.text', 'reset.nameNote', 'reset.note.dev']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
  const h = main.slice(main.indexOf("ipcMain.handle('reset:start'"));
  assert.ok(h.indexOf('defaultId: 1, cancelId: 1') > 0 && h.indexOf('defaultId: 1, cancelId: 1') < h.indexOf('L.resetRun'), '기본 단추는 취소(두 번째)');
  assert.ok(h.includes("ui:reset-busy") && h.includes('shell.showItemInFolder(plan.dir)') && pre.includes("'ui:reset-busy'") && rd.includes('onResetBusy'));
  assert.ok(srcText('renderer/index.html').includes('id="name-reset-note"') && srcText('renderer/index.html').includes('role="status"'));
  assert.ok(I.t('ko', 'reset.detail', { items: 'A', time: 'B' }).includes('「마루 초기화 B」') && I.t('en', 'menu.reset') === 'Start Over…');
  assert.ok(h.indexOf("fs.writeFileSync(rfile, L.resetAtText") < h.indexOf('L.resetRun('), 'reset-at 을 먼저 쓴다');
  assert.ok(!/rmSync|unlinkSync|rmdirSync/.test(h.slice(0, h.indexOf("ipcMain.handle('profile:get'")).replace(/fs\.rmSync\((rfile|nfile|path\.join\(ROOT, 'data', 'state', 'reset-note'\))[^;]*;/g, '')), '휴지통 이동 말고 지우지 않는다(reset-at·reset-note 되돌리기만 예외)');
});
