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
  assert.ok(/ipcMain\.handle\('reset:start'/.test(main) && /resetStart: \(spaces\) => ipcRenderer\.invoke\('reset:start'/.test(pre) && /ipcMain\.handle\('reset:scopes'/.test(main) && /resetScopes: \(\) => ipcRenderer\.invoke\('reset:scopes'\)/.test(pre));
  assert.ok(main.includes("sendToRenderer('ui:reset')") && pre.includes("'ui:reset'") && rd.includes('window.maru.onReset'));
  assert.ok(!main.includes('menu.firstMeeting') && !rd.includes('menu.firstMeeting') && !main.includes("'ui:meet'"));
  assert.ok(!rd.includes("T('menu.reset'), 'menuitem'"), '사용자 메뉴에는 처음부터 다시 시작이 없다(user-menu R3)');
  assert.ok(rd.includes("b.addEventListener('click', () => startReset(true))") && rd.includes("T('set.danger.title')") && rd.includes('if (profile) out.push(dangerRow())'), '설정 창 「고급」 맨 아래에 단추가 있다(user-menu R4)');
  assert.ok(srcText('renderer/style.css').includes('.btn.danger{') && srcText('main/workspaces.js').includes('menu.reset'), '위험 단추 모양과 앱 메뉴 항목');
  for (const lang of ['ko', 'en']) for (const k of ['menu.reset', 'reset.title', 'reset.detail', 'reset.ok', 'reset.failA.title', 'reset.failA.detail', 'reset.failB.title', 'reset.failB.detail', 'reset.failB.open', 'reset.failB.close', 'reset.busy.title', 'reset.busy.text', 'reset.nameNote', 'reset.note.dev']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
  const h = main.slice(main.indexOf("ipcMain.handle('reset:start'"));
  assert.ok(h.indexOf('defaultId: 1, cancelId: 1') > 0 && h.indexOf('defaultId: 1, cancelId: 1') < h.indexOf('L.resetRun'), '기본 단추는 취소(두 번째)');
  assert.ok(h.includes("ui:reset-busy") && h.includes('shell.showItemInFolder(plan.dir)') && pre.includes("'ui:reset-busy'") && rd.includes('onResetBusy'));
  assert.ok(srcText('renderer/index.html').includes('id="name-reset-note"') && srcText('renderer/index.html').includes('role="status"'));
  assert.ok(I.t('ko', 'reset.detail', { items: 'A', time: 'B' }).includes('「마루 초기화 B」') && I.t('en', 'menu.reset') === 'Start Over…');
  assert.ok(h.indexOf("fs.writeFileSync(f, L.resetAtText") < h.indexOf('L.resetRun('), 'reset-at 을 먼저 쓴다(칸마다)');
  assert.ok(!/rmSync|unlinkSync|rmdirSync/.test(h.slice(0, h.indexOf("ipcMain.handle('profile:get'")).replace(/fs\.rmSync\((f|nfile|path\.join\(ROOT, 'data', 'state', 'reset-note'\))[^;]*;/g, '').replace('rmdir: (d) => fs.rmdirSync(d)', '')), '휴지통 이동 말고 지우지 않는다(reset-at·reset-note 되돌리기와 빈 휴지통 폴더 rmdir 만 예외)');
  assert.ok(h.includes('L.resetLockTry(') && h.indexOf('L.resetLockTry(') < h.indexOf("fs.writeFileSync(f, L.resetAtText") && h.includes('L.resetLockRelease(') && h.includes("path.join(stateOf(s), 'lock.d')"), '기억 쓰기 잠금을 쥔 뒤에만 옮긴다');
  assert.ok(h.includes('time: L.resetStamp(stamp)') && h.includes('now: stamp'), '확인 창과 폴더 이름이 같은 시각');
  for (const lang of ['ko', 'en']) for (const k of ['reset.locked.title', 'reset.locked.detail']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
  assert.ok(srcText('main/workspaces.js').includes('L.resetBlocksRestore('), '다시 켤 때 초기화 이전 세션은 이어 열지 않는다');
});

// ---- 칸 고르기(app-reset R11)와 설정 구획(spaces.md) ----
const COS = [{ slug: 'acme', name: 'Acme', state: 'active' }, { slug: 'beta', name: 'Beta', state: 'active' }, { slug: 'old', name: 'Old', state: 'pending' }];
t('settingsShown: 개인 칸은 개인 + active 회사 모두, 회사 칸은 지금 회사 하나뿐이고 개인 값이 없다', () => {
  const me = L.settingsShown({ cur: 'me', companies: COS });
  assert.strictEqual(me.me, true);
  assert.deepStrictEqual(me.companies.map((c) => c.space), ['company/acme', 'company/beta']);
  const co = L.settingsShown({ cur: 'company/acme', companies: COS });
  assert.strictEqual(co.me, false);
  assert.deepStrictEqual(co.companies.map((c) => c.space), ['company/acme']);
  assert.deepStrictEqual(L.settingsShown({ cur: 'company/old', companies: COS }).companies, [], 'active 가 아닌 회사 칸은 구획이 없다');
});
t('settingsRows: 구획 모양 {sections, cur}, 회사 칸에서는 개인 점검을 돌리지 않는다(소스 점검)', () => {
  const s = srcText('main/system.js'); const h = s.slice(s.indexOf('async function settingsRows'));
  assert.ok(h.includes("id: 'mac'") && h.includes("id: 'me'") && h.includes('sections:') && h.includes('cur, curName'));
  assert.ok(h.includes('const me = vis.me ? Promise.all(') && h.includes('Promise.resolve([])'), '개인 점검(auth·hooks·mem)은 개인 칸일 때만 돈다');
  assert.ok(h.indexOf("guard('dream'") < h.indexOf('const me =') && !/mac = Promise\.all\(\[[^\]]*guard\('(auth|hooks|mem)'/.test(h), '이 맥 전체 구획에는 개인 값이 없다');
  assert.ok(h.includes('checkHooksFor(c.space)') && h.includes("checkMemoryFor(c.space)") && h.includes('checkCompanyAuth(c.slug)'), '회사 구획은 그 회사 기준');
  for (const lang of ['ko', 'en']) for (const k of ['set.sec.me', 'set.sec.co', 'set.sec.me.locked', 'set.sec.me.go', 'set.cur.me', 'set.cur.co', 'auth.co.ok', 'act.hooksSync', 'reset.pick.title', 'reset.pick.ok', 'reset.pick.me', 'reset.pick.co', 'reset.co.title', 'reset.co.detail', 'reset.detail.also']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, lang + ' ' + k);
});
t('settingsGroups: 묶음 8개로 나누고(「익힌 일」은 「기억」 다음), 고칠 것만 「!」, 새벽 정리는 자동 기억 한 줄로, 회사 줄은 같은 묶음의 뒤쪽', () => {
  const R = (id, status, x) => ({ id, status, ...x }); const allMac = ['home', 'dream', 'acc', 'screen', 'auto', 'cal', 'resume', 'wspv', 'autochild', 'anychild', 'autowake', 'autodone'].map((id) => R(id, 'ok'));
  const me = [R('auth', 'ok'), R('hooks', 'ok'), R('mem', 'ok')];
  const g = L.settingsGroups({ cur: 'me', sections: [{ id: 'mac', rows: allMac }, { id: 'me', rows: me }] });
  assert.deepStrictEqual(g.map((x) => x.id), L.SET_GROUPS); assert.strictEqual(g.length, 8); assert.ok(g.every((x) => !x.bad)); assert.strictEqual(L.SET_GROUPS.indexOf('learned'), L.SET_GROUPS.indexOf('memory') + 1);
  const shown = g.flatMap((x) => x.parts[0].rows.map((r) => r.id)); assert.deepStrictEqual([...shown, 'dream'].sort(), [...allMac, ...me].map((r) => r.id).sort(), '빠지거나 겹치는 줄이 없다');
  const m2 = allMac.map((r) => (r.id === 'dream' ? R('dream', 'need', { detail: { key: 'dream.no' }, action: 'install' }) : ['acc', 'screen'].includes(r.id) ? R(r.id, 'need') : r));
  const g2 = L.settingsGroups({ cur: 'me', sections: [{ id: 'mac', rows: m2 }, { id: 'me', rows: me }, { id: 'company/acme', name: 'Acme', rows: [R('auth', 'need'), R('hooks', 'ok'), R('mem', 'need')] }] });
  const by = (id) => g2.find((x) => x.id === id);
  assert.deepStrictEqual(g2.filter((x) => x.bad).map((x) => x.id), ['account', 'memory'], '권한을 안 준 것과 빈 기억은 고장이 아니다');
  const h = by('memory').parts[0].rows[0]; assert.strictEqual(h.id, 'hooks'); assert.strictEqual(h.detail.key, 'dream.no'); assert.strictEqual(h.action, 'install');
  assert.strictEqual(by('account').parts[1].name, 'Acme'); assert.strictEqual(by('perm').parts.length, 1);
  assert.ok(L.settingsGroups(null).every((x) => !x.bad && !x.parts[0].rows.length));
  assert.ok(L.settingsShows({ cur: 'me' }, 'company/acme') && !L.settingsShows({ cur: 'company/acme' }, 'me') && !L.settingsShows({ cur: 'company/acme' }, 'company/beta'));
  const rd = srcText('renderer/renderer-settings.js'); assert.ok(!/innerHTML/.test(rd) && !/dataset\.k = 'tog'/.test(rd));
  for (const lang of ['ko', 'en']) for (const k of [...L.SET_GROUPS.map((x) => 'set.g.' + x), 'set.bad.aria', 'set.count', 'set.perm.ok', 'set.perm.no', 'set.perm.unknown', 'sched.run.switch', 'mob.co.show', 'su.macos.update']) assert.ok(I.t(lang, k) !== k, lang + ' ' + k);
  assert.ok(!/brew/.test(I.t('ko', 'prereq.how.jq') + I.t('en', 'prereq.how.jq')), '사용자에게 명령을 시키지 않는다');
});
t('resetScopesPick: 개인 칸은 개인·active 회사 중에서, 회사 칸은 그 회사 하나만, 못 고르면 빈 배열', () => {
  const act = ['company/acme', 'company/beta'];
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'me', req: ['company/beta', 'me', 'me'], actives: act }), ['me', 'company/beta']);
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'me', req: undefined, actives: act }), ['me'], '안 보내면 지금 칸');
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'me', req: ['company/x', 5, null], actives: act }), [], '모르는 칸은 버린다');
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'company/acme', req: ['me', 'company/beta', 'company/acme'], actives: act }), ['company/acme'], '회사 칸에서는 개인·다른 회사를 못 고른다');
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'company/acme', req: undefined, actives: act }), ['company/acme']);
  assert.deepStrictEqual(L.resetScopesPick({ cur: 'company/acme', req: [], actives: act }), []);
});
t('resetPlan(scopes): 칸마다 휴지통 폴더 아래 하위 폴더에 같은 항목, 회사만 고르면 개인 항목이 없다', () => {
  const have = ['/h/.claude/projects/x/memory', '/r/data/todos.txt', '/c/acme/claude/projects/x/memory', '/c/acme/data/todos.txt', '/c/acme/data/profile.json'];
  const sc = (space, memDir, dataDir) => ({ space, memDir, dataDir });
  const me = sc('me', '/h/.claude/projects/x/memory', '/r/data'); const co = sc('company/acme', '/c/acme/claude/projects/x/memory', '/c/acme/data');
  const both = L.resetPlan({ trashRoot: '/t', now: NOW, exists: (p) => have.includes(p), scopes: [me, co] });
  assert.strictEqual(both.dir, '/t/마루 초기화 2026-12-13 09.05');
  assert.deepStrictEqual(both.items.map((i) => [i.key, i.from, i.to]), [
    ['memory', '/h/.claude/projects/x/memory', both.dir + '/개인/memory'],
    ['todos', '/r/data/todos.txt', both.dir + '/개인/todos.txt'],
    ['co:acme:memory', '/c/acme/claude/projects/x/memory', both.dir + '/회사-acme/memory'],
    ['co:acme:profile', '/c/acme/data/profile.json', both.dir + '/회사-acme/profile.json'],
    ['co:acme:todos', '/c/acme/data/todos.txt', both.dir + '/회사-acme/todos.txt'],
  ]);
  const only = L.resetPlan({ trashRoot: '/t', now: NOW, exists: (p) => have.includes(p), scopes: [co] });
  assert.ok(only.items.length === 3 && only.items.every((i) => i.space === 'company/acme' && !i.from.startsWith('/r/') && !i.from.startsWith('/h/')), '회사만 고르면 개인 경로가 없다');
  assert.ok(only.items.every((i) => !/settings\.json|spaces\.json|\.claude\.json/.test(i.from)), '로그인·등록·settings 는 옮기지 않는다');
  assert.strictEqual(L.resetLabel('ko', 'co:acme:memory'), '기억 폴더 (회사 acme)');
  assert.strictEqual(L.resetLabel('en', 'co:acme:todos'), 'to-dos (company acme)');
});
t('resetPlan(scopes) + resetRun: 임시 폴더에서 회사 칸만 옮기고 개인은 그대로', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'reset-sc-')); const trash = path.join(root, 'trash'); fs.mkdirSync(trash);
  const pd = path.join(root, 'data'); const cd = path.join(root, 'co', 'data'); const cm = path.join(root, 'co', 'claude', 'mem');
  for (const d of [pd, cd, cm]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(pd, 'todos.txt'), 'p\n'); fs.writeFileSync(path.join(cd, 'todos.txt'), 'c\n'); fs.writeFileSync(path.join(cm, 'a.md'), 'm\n');
  const plan = L.resetPlan({ trashRoot: trash, now: NOW, exists: (p) => fs.existsSync(p), scopes: [{ space: 'company/acme', memDir: cm, dataDir: cd }] });
  const io = { mkdir: (d) => fs.mkdirSync(d), rename: (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.renameSync(a, b); }, exists: (p) => fs.existsSync(p), rmdir: (d) => fs.rmdirSync(d) };
  const r = L.resetRun(plan, io);
  assert.strictEqual(r.ok, true);
  assert.ok(fs.existsSync(path.join(plan.dir, '회사-acme', 'todos.txt')) && fs.existsSync(path.join(plan.dir, '회사-acme', 'memory', 'a.md')));
  assert.ok(fs.existsSync(path.join(pd, 'todos.txt')) && !fs.existsSync(path.join(cd, 'todos.txt')), '개인 data 는 그대로');
});
t('초기화 칸 고르기·설정 구획 연결(소스 점검): 개인을 고르지 않으면 setup.json 을 건드리지 않고, 회사 칸의 폴더 IPC 는 그 회사만 받는다', () => {
  const main = srcText('main/inbox-setup.js'); const rd = srcText('renderer/renderer.js');
  const h = main.slice(main.indexOf("ipcMain.handle('reset:start'"), main.indexOf("ipcMain.handle('profile:get'"));
  assert.ok(h.includes('L.resetScopesPick(') && h.includes("reason: 'none'") && h.includes('hasMe ? () =>') && h.includes('hasMe ? (L.loadSetupState'), '개인이 없으면 첫 만남 표시를 비우지 않는다');
  assert.ok(rd.includes('resetPickDialog(') && rd.includes('r.me !== false') && srcText('renderer/index.html').includes('id="dlg-reset-pick"'));
  assert.ok(rd.includes('settingsSpaceChanged') && srcText('renderer/renderer-spaces.js').includes('settingsSpaceChanged()'), '설정 창이 열린 채 칸이 바뀌면 다시 그린다');
  assert.ok(main.includes("ipcMain.handle('settings:company-hooks'") && srcText('preload.js').includes('companyHooksSync'));
});
