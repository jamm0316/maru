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

const realIo = () => ({ mkdir: (d) => fs.mkdirSync(d), rename: (a, b) => fs.renameSync(a, b), exists: (p) => fs.existsSync(p), rmdir: (d) => fs.rmdirSync(d) });
t('resetRun: 같은 분에 두 번 해도 앞서 옮긴 것을 덮지 않고 「 2」 폴더를 만든다', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'reset-'));
  const data = path.join(root, 'data'); const trash = path.join(root, 'trash'); fs.mkdirSync(data); fs.mkdirSync(trash);
  const planNow = () => L.resetPlan({ memDir: null, dataDir: data, trashRoot: trash, now: NOW, exists: (p) => fs.existsSync(p) });
  fs.writeFileSync(path.join(data, 'profile.json'), 'first');
  const p1 = planNow(); assert.strictEqual(L.resetRun(p1, realIo()).ok, true);
  fs.writeFileSync(path.join(data, 'profile.json'), 'second');
  const p2 = planNow(); const r2 = L.resetRun(p2, realIo());
  assert.strictEqual(r2.ok, true); assert.strictEqual(path.basename(p2.dir), '마루 초기화 2026-12-13 09.05 2');
  assert.strictEqual(fs.readFileSync(path.join(p1.dir, 'profile.json'), 'utf8'), 'first');
  assert.strictEqual(fs.readFileSync(path.join(p2.dir, 'profile.json'), 'utf8'), 'second');
  assert.strictEqual(path.dirname(p2.items[0].to), p2.dir);
});
t('resetRun: 번호가 상한까지 차면 휴지통 실패로 끝낸다', () => {
  const p = planOf(ALL); let n = 0;
  const r = L.resetRun(p, { mkdir() { n++; const e = new Error('x'); e.code = 'EEXIST'; throw e; }, rename() { throw new Error('no'); } });
  assert.deepStrictEqual([r.ok, r.failed, r.code, n], [false, 'trash', 'EEXIST', 20]);
});
t('resetRun: 대상이 이미 있으면 덮지 않고 되돌린다, 되돌린 뒤 빈 휴지통 폴더는 지운다', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'reset-'));
  const data = path.join(root, 'data'); const trash = path.join(root, 'trash'); fs.mkdirSync(data); fs.mkdirSync(trash);
  fs.writeFileSync(path.join(data, 'profile.json'), 'p'); fs.writeFileSync(path.join(data, 'todos.txt'), 't');
  const p = L.resetPlan({ memDir: null, dataDir: data, trashRoot: trash, now: NOW, exists: (x) => fs.existsSync(x) });
  const todo = p.items.find((x) => x.key === 'todos'); const io = realIo();
  const inner = { ...io, exists: (x) => x === todo.to };
  const r = L.resetRun(p, inner);
  assert.deepStrictEqual([r.ok, r.failed, r.code, r.rolledBack, r.stuck], [false, 'todos', 'EEXIST', ['profile'], []]);
  assert.ok(fs.existsSync(path.join(data, 'profile.json')) && fs.existsSync(path.join(data, 'todos.txt')));
  assert.ok(!fs.existsSync(p.dir), '비어 있는 휴지통 폴더는 지운다');
  const keep = L.resetPlan({ memDir: null, dataDir: data, trashRoot: trash, now: new Date(NOW.getTime() + 120000), exists: (x) => fs.existsSync(x) });
  const r3 = L.resetRun(keep, { ...io, rename(a, b) { if (a === keep.items[1].from) throw new Error('x'); fs.renameSync(a, b); }, exists: () => false });
  assert.strictEqual(r3.ok, false); assert.ok(!fs.existsSync(keep.dir));
  const stuckPlan = L.resetPlan({ memDir: null, dataDir: data, trashRoot: trash, now: new Date(NOW.getTime() + 240000), exists: (x) => fs.existsSync(x) });
  const r4 = L.resetRun(stuckPlan, { ...io, rename(a, b) { if (a === stuckPlan.items[1].from || a === stuckPlan.items[0].to) throw new Error('x'); fs.renameSync(a, b); } });
  assert.deepStrictEqual(r4.stuck, ['profile']); assert.ok(fs.existsSync(stuckPlan.dir), '되돌리지 못했으면 폴더를 남긴다');
});
const lockIo = () => ({
  mkdir: (d) => fs.mkdirSync(d), writePid: (d, pid) => fs.writeFileSync(path.join(d, 'pid'), pid + '\n'), readPid: (d) => fs.readFileSync(path.join(d, 'pid'), 'utf8'),
  ageMin: (d) => (Date.now() - fs.lstatSync(d).mtimeMs) / 60000, alive: (pid) => pid === 4242, rename: (a, b) => fs.renameSync(a, b), rmrf: (p) => fs.rmSync(p, { recursive: true, force: true }), rand: () => 7,
});
t('resetLockTry: lib.sh 의 lock.d 와 같은 규칙(살아 있는 잠금은 못 얻고, 죽은·오래된 잠금은 넘겨받는다)', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'lock-')); const lockDir = path.join(root, 'lock.d'); const io = lockIo();
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: true });
  assert.strictEqual(fs.readFileSync(path.join(lockDir, 'pid'), 'utf8').trim(), '100');
  assert.strictEqual(L.resetLockRelease({ lockDir, pid: 999, io }), false); assert.ok(fs.existsSync(lockDir), '남의 잠금은 풀지 않는다');
  assert.strictEqual(L.resetLockRelease({ lockDir, pid: 100, io }), true); assert.ok(!fs.existsSync(lockDir));
  fs.mkdirSync(lockDir); fs.writeFileSync(path.join(lockDir, 'pid'), '4242\n');
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: false, reason: 'held' });
  assert.strictEqual(fs.readFileSync(path.join(lockDir, 'pid'), 'utf8').trim(), '4242');
  fs.writeFileSync(path.join(lockDir, 'pid'), '31337\n');
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: true }, 'pid 가 죽었으면 넘겨받는다');
  assert.ok(!fs.existsSync(lockDir + '.stale.100.7'));
  L.resetLockRelease({ lockDir, pid: 100, io });
  fs.mkdirSync(lockDir); const old = new Date(Date.now() - 121 * 60000); fs.writeFileSync(path.join(lockDir, 'pid'), '4242\n'); fs.utimesSync(lockDir, old, old);
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: true }, '2시간 넘은 잠금은 pid 가 살아 있어도 넘겨받는다');
  L.resetLockRelease({ lockDir, pid: 100, io });
  fs.mkdirSync(lockDir);
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: false, reason: 'held' }, 'pid 없는 새 빈 잠금은 아직 쥔 것으로 본다');
  const oldEmpty = new Date(Date.now() - 2 * 60000); fs.utimesSync(lockDir, oldEmpty, oldEmpty);
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io }), { ok: true }, 'pid 없이 1분 넘은 빈 잠금은 넘겨받는다');
  assert.deepStrictEqual(L.resetLockTry({ lockDir: path.join(root, 'none', 'lock.d'), pid: 100, io }), { ok: false, reason: 'error' });
  L.resetLockRelease({ lockDir, pid: 100, io });
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io: { ...io, writePid() { throw new Error('disk'); } } }), { ok: false, reason: 'error' });
  assert.ok(!fs.existsSync(lockDir), 'pid 를 못 쓰면 빈 잠금을 남기지 않는다');
  fs.mkdirSync(lockDir); fs.writeFileSync(path.join(lockDir, 'pid'), '4242\n'); let gone = 0;
  assert.deepStrictEqual(L.resetLockTry({ lockDir, pid: 100, io: { ...io, ageMin(d) { if (!gone++) { fs.rmSync(d, { recursive: true }); throw new Error('ENOENT'); } return io.ageMin(d); } } }), { ok: true }, '나이를 보기 전에 풀린 잠금은 다시 시도해 얻는다');
  L.resetLockRelease({ lockDir, pid: 100, io });
});
t('resetBlocksRestore: 초기화 이전 대화 기록의 세션은 이어 열지 않고 새로 시작한다', () => {
  const dec = [{ action: 'resume', sid: 'a' }, { action: 'resume', sid: 'b' }, { action: 'fresh', prev: 'c', note: 'old' }, { action: 'fresh', prev: null, reason: 'none' }, { action: 'resume', sid: 'd' }];
  const born = { a: 50, b: 150, c: 40, d: NaN };
  const ctx = { resetAtSec: 100, birthSecOf: (sid) => born[sid] };
  assert.deepStrictEqual(L.resetBlocksRestore(dec, [], ctx), [{ action: 'fresh', prev: null, reason: 'reset' }, dec[1], { action: 'fresh', prev: null, reason: 'reset' }, dec[3], dec[4]]);
  assert.deepStrictEqual(L.resetBlocksRestore(dec, [], { resetAtSec: NaN, birthSecOf: ctx.birthSecOf }), dec);
  assert.deepStrictEqual(L.resetBlocksRestore(dec, [], { resetAtSec: 100, birthSecOf() { throw new Error('x'); } }), dec);
});
t('resetSetupState 는 metAt·dismissedAt 만 비운다', () => {
  const st = { v: 1, homeAt: '2026-01-01T00:00:00.000Z', connect: 'later', doneAt: '2026-01-02T00:00:00.000Z', metAt: '2026-01-03T00:00:00.000Z', dismissedAt: '2026-01-04T00:00:00.000Z' };
  const r = L.resetSetupState(st);
  assert.deepStrictEqual(r, { ...st, metAt: null, dismissedAt: null });
  assert.ok(L.validateSetupState(r));
  assert.deepStrictEqual(L.resetSetupState(null), L.defaultSetupState());
});
t('resetAllowed: 패키지 앱은 관리형 홈과 ~/maru 홈, 개발 실행은 모두 임시 폴더일 때만', () => {
  const base = { root: '/tmp/a/home', claudeDir: '/tmp/a/claude', userData: '/tmp/a/ud', tmpRoots: ['/tmp'] };
  assert.deepStrictEqual(L.resetAllowed({ ...base, packaged: true, managed: true, root: '/Users/x/.maru' }), { ok: true });
  assert.deepStrictEqual(L.resetAllowed({ ...base, packaged: true, managed: false, root: '/Users/x/maru' }), { ok: true }, '패키지 앱은 ~/maru 홈에서도 된다(D-7)');
  assert.deepStrictEqual(L.resetAllowed({ ...base, packaged: false, managed: true }), { ok: true });
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, root: '/Users/x/.maru' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, claudeDir: '/Users/x/.claude' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, userData: '/Users/x/Library' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: false }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: false, managed: true, root: '/tmpx/a' }).reason, 'dev');
  assert.strictEqual(L.resetAllowed({ ...base, packaged: true, managed: true, root: '' }).reason, 'no-root');
});
t('resetAtText 와 resetBlocksReflect', () => {
  assert.strictEqual(L.resetAtText(1781600123456), '1781600124\n'); assert.strictEqual(L.resetAtText(1781600123000), '1781600123\n');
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
  assert.ok(!rd.includes("T('menu.reset'), 'menuitem'"), '사용자 메뉴에는 처음부터 다시 시작이 없다(user-menu R3)');
  assert.ok(rd.includes("b.addEventListener('click', () => startReset(true))") && rd.includes("T('set.danger.title')") && rd.includes('if (profile) box.append(dangerBlock())'), '설정 창 위험 칸에 단추가 있다(user-menu R4)');
  assert.ok(srcText('renderer/style.css').includes('.btn.danger{') && srcText('main/workspaces.js').includes('menu.reset'), '위험 단추 모양과 앱 메뉴 항목');
  for (const lang of ['ko', 'en']) for (const k of ['menu.reset', 'reset.title', 'reset.detail', 'reset.ok', 'reset.failA.title', 'reset.failA.detail', 'reset.failB.title', 'reset.failB.detail', 'reset.failB.open', 'reset.failB.close', 'reset.busy.title', 'reset.busy.text', 'reset.nameNote', 'reset.note.dev']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
  const h = main.slice(main.indexOf("ipcMain.handle('reset:start'"));
  assert.ok(h.indexOf('defaultId: 1, cancelId: 1') > 0 && h.indexOf('defaultId: 1, cancelId: 1') < h.indexOf('L.resetRun'), '기본 단추는 취소(두 번째)');
  assert.ok(h.includes("ui:reset-busy") && h.includes('shell.showItemInFolder(plan.dir)') && pre.includes("'ui:reset-busy'") && rd.includes('onResetBusy'));
  assert.ok(srcText('renderer/index.html').includes('id="name-reset-note"') && srcText('renderer/index.html').includes('role="status"'));
  assert.ok(I.t('ko', 'reset.detail', { items: 'A', time: 'B' }).includes('「마루 초기화 B」') && I.t('en', 'menu.reset') === 'Start Over…');
  assert.ok(h.indexOf("fs.writeFileSync(rfile, L.resetAtText") < h.indexOf('L.resetRun('), 'reset-at 을 먼저 쓴다');
  assert.ok(!/rmSync|unlinkSync|rmdirSync/.test(h.slice(0, h.indexOf("ipcMain.handle('profile:get'")).replace(/fs\.rmSync\((rfile|nfile|path\.join\(ROOT, 'data', 'state', 'reset-note'\))[^;]*;/g, '').replace('rmdir: (d) => fs.rmdirSync(d)', '')), '휴지통 이동 말고 지우지 않는다(reset-at·reset-note 되돌리기와 빈 휴지통 폴더 rmdir 만 예외)');
  assert.ok(h.includes('L.resetLockTry(') && h.indexOf('L.resetLockTry(') < h.indexOf("fs.writeFileSync(rfile, L.resetAtText") && h.includes('L.resetLockRelease(') && h.includes("path.join(stateDir, 'lock.d')"), '기억 쓰기 잠금을 쥔 뒤에만 옮긴다');
  assert.ok(h.includes('time: L.resetStamp(stamp)') && h.includes('now: stamp'), '확인 창과 폴더 이름이 같은 시각');
  for (const lang of ['ko', 'en']) for (const k of ['reset.locked.title', 'reset.locked.detail']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
  assert.ok(srcText('main/workspaces.js').includes('L.resetBlocksRestore('), '다시 켤 때 초기화 이전 세션은 이어 열지 않는다');
});
