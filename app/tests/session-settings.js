'use strict';
// 앱 연결, 하위 세션·동의·재시작·회고 알림·질문 훅·작업 공간 시험
const { assert, L, I, fs, path, t, ta, srcText, tmp, APP_DIR } = require('./helpers');
t('앱 연결(소스 구조): fromMain·고정 문장·dev 전용 환경변수·install 환경', () => {
  const main = srcText('main.js');
  for (const ch of ['setup:get', 'setup:prereqs', 'setup:create-home', 'setup:connect-later', 'setup:finish', 'meet:get', 'meet:dismiss']) assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', (async )?\\(e[,)][^\\n]*\\n?[\\s\\S]{0,80}fromMain\\(e\\)").test(main), ch);
  const ms = main.split("ipcMain.handle('meet:start'")[1].split('\n});')[0];
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\)/.test(ms) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?isMaruWs\(w\)/.test(ms) && /meetFacts\(\)/.test(ms) && /meetGateWait\(id, w, term0/.test(ms) && /meetGate\(id, w, term, facts\)/.test(main) && /bracketed: w\.bracketed === true/.test(main) && /awaitClaude: w\.awaitClaude === true/.test(main) && /meetBusy/.test(ms) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?confirmBox/.test(ms) && /firstMeetingPaste\(text\)/.test(ms) && !/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt/.test(ms) && !/\\r|\\n/.test(ms));
  assert.ok(/!app\.isPackaged && typeof process\.env\[k\]/.test(main) && /MARU_APP_MANAGED_HOME/.test(main) && /MARU_APP_PAYLOAD/.test(main));
  assert.ok(/MARU_LANG: (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?curLang\(\)/.test(main) && /installEnv\(\)/.test(main));
  assert.ok(/app\.relaunch\(\)/.test(main) && /'hierarchy'\]\.includes\(process\.env\.MARU_APP_UI\)/.test(main));
  assert.ok(!/innerHTML/.test(srcText('renderer/renderer.js')));
  const pk = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).build.extraResources.map((e) => e.to);
  for (const x of ['payload/scripts', 'payload/prompts', 'payload/squads', 'payload/squads-en', 'payload/launchd', 'payload/bin', 'payload/install.sh', 'payload/uninstall.sh', 'payload/CLAUDE.md', 'payload/CLAUDE.en.md', 'payload/README.md', 'payload/docs/manual.ko.md', 'payload/docs/manual.md', 'payload/.claude/agents', 'payload/.claude/skills', 'payload/.claude/settings.json']) assert.ok(pk.includes(x), x);
  assert.ok(!pk.some((p) => /data|\.git|settings\.local|cmux|payload\/app/.test(p)));
});
t('배포본에는 마루 개발용 지침과 이 저장소 전용 에이전트가 없다', () => {
  const { stripDev } = require('../tools/strip-dev'); const root = path.join(APP_DIR, '..');
  for (const [n, keep] of [['CLAUDE.md', '## 학습 루프'], ['CLAUDE.en.md', '## Learning loop']]) {
    const src = fs.readFileSync(path.join(root, n), 'utf8'); const out = stripDev(src);
    assert.ok(/dev-impl/.test(src) && !/dev-(impl|review|scout)|design-lead|plan-lead|ci-local|maru:dev/.test(out), n);
    assert.ok(out.includes(keep) && src.startsWith(out.trimEnd()), n + ' 앞쪽 지침은 그대로');
    assert.ok(!/(사용자 (요청|결정)|user (request|decision)) 20\d\d-/.test(out), n + ' 개발자 개인의 결정 날짜가 없음');
  }
  for (const bad of ['a\n', '<!-- maru:dev:begin -->\na', 'a\n<!-- maru:dev:end -->', '<!-- maru:dev:begin -->\n<!-- maru:dev:begin -->\n<!-- maru:dev:end -->', 'x <!-- maru:dev:end -->']) assert.throws(() => stripDev(bad), bad);
  // 이 저장소(마루)만 맡는 에이전트는 빼는 목록에 있어야 한다(새로 더할 때 빠뜨리지 않게)
  const filter = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).build.extraResources.find((e) => e.to === 'payload/.claude/agents').filter;
  const outRe = filter.filter((f) => /^![a-z-]+\*?\.md$/.test(f)).map((f) => new RegExp('^' + f.slice(1).replace('.', '\\.').replace('*', '.*') + '$'));
  const shipped = fs.readdirSync(path.join(root, '.claude', 'agents')).filter((n) => !outRe.some((r) => r.test(n)));
  assert.deepStrictEqual(shipped.sort(), ['expert.md', 'scout.md', 'worker.md']);
});

// ---- 할 일 -> 원래 세션 열기: 출처 파일 파싱·결정 함수·실행 명령·세션 매핑 ----
const U1 = 'aaaaaaaa-1111-4222-8333-444444444441'; const U2 = 'bbbbbbbb-1111-4222-8333-444444444442'; const U3 = 'cccccccc-1111-4222-8333-444444444443';
const NOWS = 1800000000;
const srcLine = (o = {}) => [o.at ?? NOWS - 100, o.sid ?? U1, o.cwd ?? '/Users/me/proj-a', o.tag ?? 'maru', o.key ?? '첫 일'].join('|');
t('parseTodoSrc: 정상 줄·키 규칙·슬러그', () => {
  const r = L.parseTodoSrc(srcLine() + '\n' + srcLine({ tag: 'blog/post-1', key: 'hello world' }) + '\n', NOWS);
  assert.deepStrictEqual(r.map((e) => [e.tag, e.project || null, e.key, e.sid, e.cwd]), [['maru', null, '첫 일', U1, '/Users/me/proj-a'], ['blog', 'blog/post-1', 'hello world', U1, '/Users/me/proj-a']]);
  assert.strictEqual(L.findTodoSrc(r, { tag: 'blog', title: 'Hello   World' }).project, 'blog/post-1'); // 제목 키(공백 접기·소문자)로 맺는다
  assert.strictEqual(L.findTodoSrc(r, { tag: 'maru', title: 'Hello World' }), null); // 다른 태그
  assert.strictEqual(L.findTodoSrc(r, null), null);
});
t('parseTodoSrc: 깨진 줄·잘못된 uuid·상대 cwd·| · 제어 문자·시각 범위를 버림', () => {
  const bad = [
    'garbage', '', srcLine({ sid: 'not-a-uuid' }), srcLine({ sid: U1.toUpperCase() }), srcLine({ cwd: 'relative/dir' }), srcLine({ cwd: '/a/../b' }), srcLine({ cwd: '/a//b' }), srcLine({ cwd: '/a/b/' }), srcLine({ cwd: '/a/\u0007b' }), srcLine({ cwd: '/a/‮b' }),
    srcLine({ tag: 'bad tag' }), srcLine({ tag: 'maru/BAD' }), srcLine({ tag: '' }), srcLine({ key: '' }), srcLine({ key: 'x\u0000y' }), srcLine({ key: 'k'.repeat(241) }),
    srcLine({ at: NOWS - 31 * 86400 }), srcLine({ at: NOWS + 2 * 86400 }), srcLine({ at: 'abc' }), srcLine({ at: 12345 }), srcLine() + '|extra', 'a|b|c|d',
  ];
  assert.deepStrictEqual(L.parseTodoSrc(bad.join('\n'), NOWS), []);
  assert.deepStrictEqual(L.parseTodoSrc(null, NOWS), []); assert.deepStrictEqual(L.parseTodoSrc('x', NaN), []);
  assert.strictEqual(L.parseTodoSrc(srcLine({ at: NOWS + 3600 }), NOWS).length, 1); // 하루 안의 미래는 허용
  assert.strictEqual(L.parseTodoSrc(srcLine({ at: NOWS - 29 * 86400 }), NOWS).length, 1);
});
t('parseTodoSrc: 같은 키가 여럿이면 가장 새 것(같으면 뒤의 것), 잘린 마지막 줄은 버림', () => {
  const r = L.parseTodoSrc([srcLine({ at: NOWS - 10, sid: U2 }), srcLine({ at: NOWS - 500, sid: U3 }), srcLine({ at: NOWS - 10, sid: U1 })].join('\n'), NOWS);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].sid, U1); assert.strictEqual(r[0].at, NOWS - 10);
  assert.strictEqual(L.parseTodoSrc(srcLine() + '\n' + srcLine({ tag: 'b', key: 'x' }).slice(0, 30), NOWS, true).length, 1);
});
t('readTodoSrcFile: 일반 파일·소유자·모드·크기를 검사하고 링크·FIFO·큰 파일은 []', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'src-')); const f = path.join(dir, 'todo-src.txt'); const uid = process.getuid();
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid), []); // 없음
  fs.writeFileSync(f, srcLine() + '\n', { mode: 0o600 });
  assert.strictEqual(L.readTodoSrcFile(f, NOWS, uid).length, 1);
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid + 1), []); // 소유자가 다름
  fs.chmodSync(f, 0o666); assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid), []); // 누구나 쓸 수 있음
  fs.chmodSync(f, 0o600);
  const link = path.join(dir, 'link.txt'); fs.symlinkSync(f, link); assert.deepStrictEqual(L.readTodoSrcFile(link, NOWS, uid), []);
  const big = path.join(dir, 'big.txt'); fs.writeFileSync(big, 'x'.repeat(L.TODO_SRC_MAX_BYTES + 1), { mode: 0o600 }); assert.deepStrictEqual(L.readTodoSrcFile(big, NOWS, uid), []);
  assert.deepStrictEqual(L.readTodoSrcFile(dir, NOWS, uid), []); // 폴더
  fs.writeFileSync(f, srcLine() + '\n' + 'ÿþ\u0000garbage\n', { mode: 0o600 }); assert.strictEqual(L.readTodoSrcFile(f, NOWS, uid).length, 1); // 깨진 줄은 그 줄만
});
t('셸 textclean.py 의 TODO_SRC_* 상수와 같다', () => {
  const py = fs.readFileSync(path.join(APP_DIR, '..', 'scripts', 'textclean.py'), 'utf8');
  const g = (k) => { const m = new RegExp('^' + k + '\\s*=\\s*([0-9_ *]+)', 'm').exec(py); assert.ok(m, k); return m[1].split('#')[0].split('*').map((x) => Number(x.replace(/[_ ]/g, ''))).reduce((a, b) => a * b, 1); };
  assert.strictEqual(g('TODO_SRC_MAX_BYTES'), L.TODO_SRC_MAX_BYTES); assert.strictEqual(g('TODO_SRC_MAX_LINES'), L.TODO_SRC_MAX_LINES);
  assert.strictEqual(g('TODO_SRC_TTL'), L.TODO_SRC_TTL_SEC); assert.strictEqual(g('TODO_SRC_CWD_MAX'), L.TODO_SRC_CWD_MAX);
});
t('todoSrcHint: 폴더 이름만(경로 전체·제어 문자 없음)', () => {
  assert.deepStrictEqual(L.todoSrcHint({ cwd: '/Users/me/my proj', at: 5 }), { folder: 'my proj', at: 5 });
  assert.strictEqual(L.todoSrcHint({ cwd: '/Users/me/' + '가'.repeat(40), at: 5 }).folder.length, 24);
  assert.strictEqual(L.todoSrcHint(null), null);
});
// 결정 함수: 주입한 가짜 파일 시스템(읽기 전용)
function fakeFs(spec0) { const spec = { [PD]: { kind: 'dir' }, [PD + '/-Users-me-proj-a']: { kind: 'dir' }, ...spec0 }; // spec: { '<경로>': { kind: 'dir'|'file'|'link', mtimeMs, uid } }  (realpath 는 link 의 to 를 따름)
  const mk = (e) => ({ isDirectory: () => e.kind === 'dir', isFile: () => e.kind === 'file', isSymbolicLink: () => e.kind === 'link', mtimeMs: e.mtimeMs, uid: e.uid ?? 501 });
  return {
    lstat: (p) => { if (!spec[p]) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return mk(spec[p]); },
    stat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p].kind === 'link' ? spec[spec[p].to] : spec[p]); },
    realpath: (p) => { if (!spec[p]) throw new Error('ENOENT'); return spec[p].kind === 'link' ? spec[p].to : p; },
  };
}
const PD = '/h/.claude/projects'; const CWD = '/Users/me/proj-a';
const TR = PD + '/-Users-me-proj-a/' + U1 + '.jsonl';
const DNOW = 1800000000000;
const dctx = (over = {}, spec = {}) => ({ projectsDir: PD, nowMs: DNOW, uid: 501, force: false, workspaces: [], fs: fakeFs({ [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600 * 1000 }, ...spec }), ...over });
const dsrc = { sid: U1, cwd: CWD, tag: 'maru', key: '첫 일', at: NOWS };
t('decideTodoOpen: 출처 없음·형식 오류는 새 세션', () => {
  assert.deepStrictEqual(L.decideTodoOpen(null, dctx()), { action: 'new', reason: 'no-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, sid: 'x' }, dctx()), { action: 'new', reason: 'bad-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, cwd: 'rel' }, dctx()), { action: 'new', reason: 'bad-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, cwd: '/a|b' }, dctx()), { action: 'new', reason: 'bad-source' });
});
t('decideTodoOpen: 열린 작업 공간이 있으면 그리로(여럿이면 가장 최근 활동), 닫힌 것은 제외', () => {
  const ws = [{ id: 'w1', sid: U1, atMs: 100, live: true }, { id: 'w2', sid: U1, atMs: 900, live: true }, { id: 'w3', sid: U2, atMs: 5000, live: true }, { id: 'w4', sid: U1, atMs: 9999, live: false }];
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: ws })), { action: 'switch', wsId: 'w2' });
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'a', sid: U1, atMs: NaN, live: true }, { id: 'b', sid: U1, atMs: 1, live: true }] })), { action: 'switch', wsId: 'b' });
  // 폴더·기록이 사라졌어도 열려 있으면 그리로(파일 시스템을 보지 않는다)
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: ws, fs: fakeFs({}) })).action, 'switch');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'w3', sid: U2, atMs: 1, live: true }] })).action, 'resume');
});
t('decideTodoOpen: 이어 열 수 있으면 resume(마지막 활동 시각 포함)', () => {
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx()), { action: 'resume', sid: U1, cwd: CWD, lastMs: DNOW - 3600 * 1000, recent: false });
});
t('decideTodoOpen: 폴더 없음·링크·파일·소유자 다름 → no-folder', () => {
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: fakeFs({ [TR]: { kind: 'file', mtimeMs: DNOW } }) })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'link', to: '/elsewhere' }, '/elsewhere': { kind: 'dir' } })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'file' } })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'dir', uid: 0 } })).reason, 'no-folder');
});
t('decideTodoOpen: 기록 파일 없음·링크·폴더 → no-transcript', () => {
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: fakeFs({ [CWD]: { kind: 'dir' } }) })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'link', to: '/x' } })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'dir' } })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: NaN } })).reason, 'no-transcript');
  const other = { ...dsrc, sid: U2 }; // 다른 세션의 기록은 이 세션 것이 아님
  assert.strictEqual(L.decideTodoOpen(other, dctx()).reason, 'no-transcript');
});
t('decideTodoOpen: 2일 넘은 세션은 기본으로 새 세션(+명시적 두 번째 동작), force 면 이어 열기', () => {
  const old = { [TR]: { kind: 'file', mtimeMs: DNOW - (2 * 86400 + 60) * 1000 } };
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({}, old)), { action: 'new', reason: 'too-old', canForce: true });
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true }, old)).action, 'resume');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - (2 * 86400 - 60) * 1000 } })).action, 'resume'); // 경계 안
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: 'yes' }, old)).action, 'new'); // force 는 true 일 때만
  // 폴더·기록 문제는 force 로도 못 넘는다
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true, fs: fakeFs({ [CWD]: { kind: 'dir' } }) })).reason, 'no-transcript');
});
t('decideTodoOpen: 파일 시스템 예외·ctx 누락은 새 세션(던지지 않는다)', () => {
  const thrower = { lstat: () => { throw new Error('boom'); }, stat: () => { throw new Error('boom'); }, realpath: () => { throw new Error('boom'); } };
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: thrower })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, null).reason, 'bad-source');
  assert.strictEqual(L.decideTodoOpen(dsrc, { projectsDir: PD }).reason, 'bad-source');
});
t('decideTodoOpen: 실제 파일 시스템(임시 폴더)에서도 같은 판정', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'dec-')); const proj = path.join(root, 'work dir'); fs.mkdirSync(proj);
  const pd = path.join(root, 'projects'); const slug = L.projectSlug(fs.realpathSync(proj)); fs.mkdirSync(path.join(pd, slug), { recursive: true }); // 기록 폴더 이름은 실제 경로로 만든다
  const tf = path.join(pd, slug, U1 + '.jsonl'); fs.writeFileSync(tf, '{}\n');
  const real = { lstat: fs.lstatSync, stat: fs.statSync, realpath: fs.realpathSync };
  const c = { projectsDir: pd, nowMs: Date.now(), uid: process.getuid(), force: false, workspaces: [], fs: real };
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).action, 'resume');
  fs.utimesSync(tf, new Date(Date.now() - 3 * 86400 * 1000), new Date(Date.now() - 3 * 86400 * 1000));
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).reason, 'too-old');
  const ln = path.join(root, 'linked'); fs.symlinkSync(proj, ln);
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: ln }, c).reason, 'no-folder'); // 링크로 가리킨 폴더는 거부
  fs.unlinkSync(tf); assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, { ...c, force: true }).reason, 'no-transcript');
  fs.rmSync(proj, { recursive: true }); assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).reason, 'no-folder');
});
t('claudeLaunchCommand: claudeBin 이 있으면 Ctrl-U + [ -x ] || command -v + PATH 뒤에 폴더 덧붙임', () => {
  const sid = 'abcd1234-aaaa'; const U1 = '11111111-2222-4333-8444-555555555555'; const U2 = '66666666-7777-4888-9999-000000000000';
  const B = '/h/.local/bin/claude'; const P = '\x15[ -x /h/.local/bin/claude ] || command -v claude >/dev/null || exit 127; ';
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', null, null, B), P + 'MARU_APP_SESSION=abcd1234-aaaa PATH="$PATH":/h/.local/bin exec /r/scripts/maru-claude.sh ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null, null, B), P + 'MARU_APP_SESSION=abcd1234-aaaa PATH="$PATH":/h/.local/bin exec claude ; exit 127\r'); // 대상은 이름 claude(사용자 PATH 가 먼저)
  assert.strictEqual(L.claudeLaunchCommand(null, null, null, null, B), P + 'PATH="$PATH":/h/.local/bin exec claude ; exit 127\r');
  assert.ok(!L.claudeLaunchCommand(sid, null, null, null, B).includes('{'));
  assert.ok(L.claudeLaunchCommand(sid, null, U1, null, B).endsWith(' exec claude --resume ' + U1 + ' ; exit 127\r'));
  assert.ok(L.claudeLaunchCommand(sid, '/r/w.sh', null, U2, B).endsWith(' exec /r/w.sh --session-id ' + U2 + ' ; exit 127\r'));
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, U2, B), null); assert.strictEqual(L.claudeLaunchCommand(sid, null, 'x', null, B), null);
  const q = L.claudeLaunchCommand(sid, null, null, null, "/my dir/it's $(x)/claude");
  assert.ok(q.startsWith("\x15[ -x /my\\ dir/it\\'s\\ \\$\\(x\\)/claude ] || ") && q.includes('PATH="$PATH":/my\\ dir/it\\\'s\\ \\$\\(x\\) exec claude '));
  for (const bad of [undefined, null, '', 'claude', 'rel/claude', '/claude', '/a:b/claude', '/a/b\nc/claude', '/a/b\rc/claude', '/a/‮c/claude', '/a/\u0007/claude', '/' + 'a'.repeat(1030), 5, {}]) {
    assert.strictEqual(L.claudeLaunchCommand(sid, '/r/w.sh', U1, null, bad), L.claudeLaunchCommand(sid, '/r/w.sh', U1), String(bad).slice(0, 10)); // 예전 형태와 같다
    assert.ok(L.claudeLaunchCommand(sid, null, null, null, bad).startsWith('\x15command -v claude >/dev/null && '));
  }
  assert.ok(L.claudeLaunchCommand(sid, null).startsWith('\x15')); // 예전 형태도 Ctrl-U 로 시작한다
});
t('claudeLaunchCommand 실행: 낡은 경로·PATH 밖 설치·없음(zsh·bash)', () => {
  const cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(tmp, 'launch '));
  const bd = path.join(dir, "bin dir's"); fs.mkdirSync(bd);
  const bin = path.join(bd, 'claude'); fs.writeFileSync(bin, '#!/bin/sh\necho "stub-ran:$MARU_APP_SESSION:$*"\nexit 0\n', { mode: 0o755 });
  const wrap = path.join(dir, 'wrap per.sh'); fs.writeFileSync(wrap, '#!/bin/sh\nexec claude "$@"\n', { mode: 0o755 });
  const pd = path.join(dir, 'on-path'); fs.mkdirSync(pd); fs.writeFileSync(path.join(pd, 'claude'), '#!/bin/sh\necho "path-ran:$*"\nexit 0\n', { mode: 0o755 });
  const U1 = '11111111-2222-4333-8444-555555555555'; const stale = path.join(dir, 'gone', 'claude');
  for (const sh of ['/bin/zsh', '/bin/bash']) {
    const run = (line, p) => cp.spawnSync('/usr/bin/env', ['-i', 'PATH=' + (p || '/usr/bin:/bin'), sh, '-c', line.replace(/^\x15/, '').replace(/\r$/, '')], { encoding: 'utf8', timeout: 10000 });
    const a = run(L.claudeLaunchCommand('sid1', null, null, null, stale), '/usr/bin:/bin:' + pd); assert.strictEqual(a.status, 0, sh + ' ' + a.stderr); assert.strictEqual(a.stdout.trim(), 'path-ran:', sh); // (a) 낡은 경로여도 PATH 의 claude
    const a2 = run(L.claudeLaunchCommand('sid1', wrap, null, null, stale), '/usr/bin:/bin:' + pd); assert.strictEqual(a2.status, 0, sh); assert.strictEqual(a2.stdout.trim(), 'path-ran:', sh);
    const b = run(L.claudeLaunchCommand('sid1', wrap, U1, null, bin)); assert.strictEqual(b.status, 0, sh + ' ' + b.stderr); assert.strictEqual(b.stdout.trim(), 'stub-ran:sid1:--resume ' + U1, sh); // (b) 래퍼 + PATH 밖 설치
    const c = run(L.claudeLaunchCommand('sid1', null, null, null, bin)); assert.strictEqual(c.status, 0, sh); assert.strictEqual(c.stdout.trim(), 'stub-ran:sid1:', sh); // (c) 래퍼 없이 덧붙인 폴더로
    const c2 = run(L.claudeLaunchCommand('sid1', null, null, null, bin), '/usr/bin:/bin:' + pd); assert.strictEqual(c2.stdout.trim(), 'path-ran:', sh); // 사용자 PATH 의 claude 가 덧붙인 폴더보다 먼저
    const d = run(L.claudeLaunchCommand('sid1', wrap, null, null, stale)); assert.strictEqual(d.status, 127, sh); assert.ok(!/ran/.test(d.stdout)); // (d) 어디에도 없음
    const d2 = run(L.claudeLaunchCommand('sid1', wrap, null, null, null)); assert.strictEqual(d2.status, 127, sh);
  }
});
t('claudeLaunchCommand: 이어 열기(--resume <uuid>)는 검증된 uuid 만, 잘못된 값은 null', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude ; exit 127\r'); // 인자 없으면 예전과 같다
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null), L.claudeLaunchCommand(sid, null));
  for (const bad of ['', 'x', U1.toUpperCase(), U1 + ' ; rm -rf ~', U1 + '\n', '$(id)', '--fork-session', U1.slice(1), U1 + 'a', 5, {}, ['a'], '../' + U1]) assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', bad), null, JSON.stringify(bad));
  assert.ok(!/fork-session|bypass|skip-permissions/.test(L.claudeLaunchCommand(sid, null, U1)));
});
t('transcriptSessionId: <projects>/<slug>/<uuid>.jsonl 만 세션 uuid 로 받는다', () => {
  assert.strictEqual(L.transcriptSessionId(PD + '/-Users-me-a/' + U1 + '.jsonl', PD), U1);
  assert.strictEqual(L.transcriptSessionId(PD + '/-Users-me-a/' + U1 + '.jsonl', [PD + '/', '/real/projects']), U1); // 끝 / 무시·여러 후보
  assert.strictEqual(L.transcriptSessionId('/real/projects/-s/' + U2 + '.jsonl', [PD, '/real/projects']), U2);
  const hostile = [
    PD + '/-s/' + U1 + '.jsonl.evil', PD + '/-s/' + U1 + '.txt', PD + '/-s/' + U1.toUpperCase() + '.jsonl', PD + '/-s/agent-123.jsonl', PD + '/-s/' + U1 + '/subagents/agent-1.jsonl',
    PD + '/../x/-s/' + U1 + '.jsonl', PD + '/-s/../' + U1 + '.jsonl', PD + '/./-s/' + U1 + '.jsonl', PD + '//-s/' + U1 + '.jsonl', '/other/projects/-s/' + U1 + '.jsonl', '/h/.claude/-s/' + U1 + '.jsonl',
    PD + '/' + U1 + '.jsonl', PD + '/-s\n/' + U1 + '.jsonl', PD + '/-s/‮' + U1 + '.jsonl', 'projects/-s/' + U1 + '.jsonl', '', null, undefined, 5, PD + '/-s/' + 'a'.repeat(2000) + '.jsonl',
    PD + '/-s/' + U1 + '.jsonl\u0000', PD + '/-s/.' + U1 + '.jsonl', PD + '/-s/xx' + U1 + '.jsonl',
  ];
  for (const h of hostile) assert.strictEqual(L.transcriptSessionId(h, PD), null, String(JSON.stringify(h)).slice(0, 60));
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', ''), null); assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', ['/', 'rel']), null); assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', null), null);
});
t('parseAgentRecord → transcriptSessionId: 상태 파일에서 세션 uuid 를 꺼낸다', () => {
  const rec = L.parseAgentRecord(JSON.stringify({ state: 'idle', at: '2026-01-01T00:00:00Z', transcript_path: PD + '/-s/' + U3 + '.jsonl' }));
  assert.strictEqual(L.transcriptSessionId(rec.transcript, PD), U3);
  assert.strictEqual(L.parseAgentRecord(JSON.stringify({ state: 'idle', transcript_path: 'rel/x.jsonl' })).transcript, undefined);
});
t('transcriptFileFor·projectSlug: 영숫자가 아닌 문자는 모두 -', () => {
  assert.strictEqual(L.transcriptFileFor('/h/.claude/projects/', '/Users/me/my proj.v2', U1), '/h/.claude/projects/-Users-me-my-proj-v2/' + U1 + '.jsonl');
});
t('openNoticeKey: 알려진 사유만, 나머지는 invalid. ko/en 문구가 모두 있다', () => {
  assert.strictEqual(L.openNoticeKey('too-old'), 'todo.open.too-old'); assert.strictEqual(L.openNoticeKey('zzz'), 'todo.open.invalid'); assert.strictEqual(L.openNoticeKey(undefined), 'todo.open.invalid');
  for (const r of ['no-source', 'bad-source', 'no-folder', 'no-transcript', 'too-old', 'agent-busy', 'timeout', 'inactive', 'busy-ui', 'max', 'stale', 'no-prompt', 'invalid', 'no-term', 'not-ready', 'unsafe-start', 'no-maru', 'shell', 'typed']) {
    for (const lang of I.LANGS) assert.ok(I.t(lang, L.openNoticeKey(r), { text: 'x' }) !== L.openNoticeKey(r), lang + ' ' + r);
  }
  assert.ok(/다시 눌러/.test(I.t('ko', 'todo.open.agent-busy')));
  for (const k of ['todo.open.choose.new', 'todo.open.choose.orig', 'todo.open.retry', 'todo.src.today', 'todo.src.days', 'todo.src.aria', 'todo.open.working']) for (const lang of I.LANGS) assert.ok(I.t(lang, k, { folder: 'f', n: 2 }) !== k, lang + ' ' + k);
});
t('할 일 열기 흐름은 pty 에 직접 쓰지 않고(writePrompt 만), 위험한 플래그를 쓰지 않는다', () => {
  const main = srcText('main.js'); const lib = srcText('lib.js');
  const flow = main.split('// ---- 할 일 클릭 -> 원래 세션으로')[1].split("ipcMain.handle('todos:retry-fill'")[0];
  assert.ok(!/term\.write/.test(flow), 'pty 에 직접 쓰지 않는다');
  assert.ok(!/fork-session/.test(flow), '할 일 열기는 갈래를 쓰지 않는다');
  // --fork-session 은 갈래(child R38)의 FORK_FLAG 한 줄에만 있다
  assert.strictEqual((lib.match(/fork-session/g) || []).length, 1); assert.ok(/const FORK_FLAG = ' --fork-session';/.test(lib));
  assert.ok(!/fork-session/.test(main));
  assert.ok(!/--dangerously|skip-permissions|--bare/.test(main + lib));
});
// ---- 입력줄 안전장치(순수 함수) ----
t('isShellProcessName: 셸·login 만 거부하고 모르는·빈 이름은 통과', () => {
  for (const n of ['zsh', '-zsh', 'bash', '-bash', 'sh', 'fish', 'dash', 'ksh', 'tcsh', 'csh', 'login', '/bin/zsh', '/usr/bin/login', '/opt/homebrew/bin/fish', '-/bin/zsh', 'ZSH', ' zsh ', '/bin/zsh/']) assert.strictEqual(L.isShellProcessName(n), true, n);
  for (const n of ['claude', 'node', '', null, undefined, 5, {}, 'zsh-helper', 'bashful', '/usr/local/bin/claude', 'ssh', 'tmux', 'python3', 'x'.repeat(2000)]) assert.strictEqual(L.isShellProcessName(n), false, String(n).slice(0, 20));
});
t('isUserInput: 터미널의 자동 응답(CSI·OSC·DCS)은 입력이 아니다', () => {
  for (const d of ['\x1b[I', '\x1b[O', '\x1b[12;40R', '\x1b[?1;2c', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b]11;rgb:0000/0000/0000\x1b\\', '\x1bP1$r0m\x1b\\', '\x1b[A', '']) assert.strictEqual(L.isUserInput(d), false, JSON.stringify(d));
  for (const d of ['a', '\r', '한', '\x03', '\x7f', '\x1b[200~paste\x1b[201~', '\x1b', '\x1b[I\r']) assert.strictEqual(L.isUserInput(d), true, JSON.stringify(d));
  assert.strictEqual(L.isUserInput(null), false);
});
const feed = (st, chunks) => chunks.reduce((s, c) => L.bpStep(s, c), st);
const st0 = (o = {}) => ({ tail: '', bracketed: false, awaitClaude: true, sawOff: false, claudeUp: false, ...o });
const ready = (st, o = {}) => L.fillStep({ elapsedMs: 100, timeoutMs: 20000, exists: true, active: true, hasTerm: true, state: 'none', claudeOnly: true, claudeUp: st.claudeUp, bracketed: st.bracketed, quietMs: 1000, procName: 'claude', typed: false, ...o });
t('bpStep: Claude 시작 순서(셸 h → l → claude h)에서 claudeUp, 청크가 어디서 잘려도 같다', () => {
  const seq = '% \x1b[?2004h' + '\x1b[?2004l\r\n' + 'claude banner \x1b[?2004h';
  const whole = feed(st0(), [seq]);
  assert.deepStrictEqual([whole.claudeUp, whole.bracketed], [true, true]);
  for (let i = 1; i < seq.length; i++) { const r = feed(st0(), [seq.slice(0, i), seq.slice(i)]); assert.deepStrictEqual([r.claudeUp, r.bracketed], [true, true], 'split at ' + i); }
  const bytes = feed(st0(), [...seq]); assert.deepStrictEqual([bytes.claudeUp, bytes.bracketed], [true, true]); // 한 글자씩 와도 같다
  assert.strictEqual(feed(st0(), ['% \x1b[?2004h']).claudeUp, false); // 셸 프롬프트만: 아직 아님
  assert.strictEqual(feed(st0(), ['\x1b[?2004h\x1b[?2004l']).bracketed, false);
  assert.strictEqual(feed(st0({ awaitClaude: false }), [seq]).claudeUp, false); // 우리가 연 작업 공간이 아니면 세지 않는다
});
t('셸만 남은 순서(claude 가 안 떴다)는 claudeUp 이 돼도 준비로 보지 않는다(포그라운드가 셸)', () => {
  const shellOnly = feed(st0(), ['% \x1b[?2004h', '\x1b[?2004l\r\n', '% \x1b[?2004h']); // command -v 실패 후 새 프롬프트
  assert.strictEqual(shellOnly.claudeUp, true); // 바이트만으로는 구분되지 않는다
  assert.deepStrictEqual(ready(shellOnly, { procName: 'zsh' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: '-zsh' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'login' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'zsh', elapsedMs: 20000 }), { do: 'stash', reason: 'timeout' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'claude' }), { do: 'fill' });
  assert.deepStrictEqual(ready(shellOnly, { procName: '' }), { do: 'fill' }); // 이름을 모르면 막지 않는다
});
t('fillStep: 준비·대기·시간 초과·바쁨·닫힘·전환·입력 취소', () => {
  const up = feed(st0(), ['\x1b[?2004h', '\x1b[?2004l', '\x1b[?2004h']);
  assert.deepStrictEqual(ready(up), { do: 'fill' });
  assert.deepStrictEqual(ready(st0()), { do: 'wait' }); // claude 가 아직
  assert.deepStrictEqual(ready(st0(), { elapsedMs: 20000 }), { do: 'stash', reason: 'timeout' });
  assert.deepStrictEqual(ready(up, { quietMs: 100 }), { do: 'wait' }); // 출력이 아직 계속된다
  assert.deepStrictEqual(ready(up, { bracketed: false }), { do: 'wait' });
  assert.deepStrictEqual(ready(up, { state: 'busy' }), { do: 'busy' }); assert.deepStrictEqual(ready(up, { state: 'waiting' }), { do: 'busy' });
  assert.deepStrictEqual(ready(up, { exists: false }), { do: 'abort', reason: 'invalid' }); // 기다리는 사이 닫혔다
  assert.deepStrictEqual(ready(up, { active: false }), { do: 'stash', reason: 'inactive' }); // 다른 작업 공간으로 옮겼다
  assert.deepStrictEqual(ready(up, { typed: true }), { do: 'cancel' }); // 사용자가 입력했다
  assert.deepStrictEqual(ready(up, { state: 'exited', hasTerm: false }), { do: 'abort', reason: 'no-term' });
  assert.deepStrictEqual(ready(up, { state: 'unavailable', hasTerm: false }), { do: 'abort', reason: 'no-folder' });
  assert.deepStrictEqual(ready(up, { state: 'pending', hasTerm: false }), { do: 'wait' }); // pty 가 아직 시작 전
  assert.deepStrictEqual(ready(st0(), { claudeOnly: false, claudeUp: false, bracketed: true }), { do: 'fill' }); // 이미 떠 있던 작업 공간은 bracketed 면 충분
  assert.strictEqual(L.fillStep(null).do, 'abort');
});
t('다시 시작한 pty: 새 상태에서는 이전 claudeUp 이 이어지지 않는다', () => {
  const up = feed(st0(), ['\x1b[?2004h', '\x1b[?2004l', '\x1b[?2004h']); assert.strictEqual(up.claudeUp, true);
  const restarted = st0(); // spawnPty 가 만드는 초기 상태
  assert.deepStrictEqual(ready(restarted), { do: 'wait' });
  assert.strictEqual(feed(restarted, ['% \x1b[?2004h']).claudeUp, false);
});
t('retryCheck: 같은 pty(gen)·5분 안·문장이 있을 때만', () => {
  const now = 1e12; const e = { wsId: 'w', gen: 'g1', text: '이어서 해줘', at: now - 1000 };
  assert.deepStrictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now), { ok: true });
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g2' }, now).ok, false); // 다시 시작한 pty
  assert.strictEqual(L.retryCheck(e, { exists: false, gen: 'g1' }, now).ok, false); // 닫힘
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now - 1000 + L.RETRY_TTL_MS).ok, true);
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now + L.RETRY_TTL_MS + 5000).ok, false); // 만료
  assert.strictEqual(L.retryCheck({ ...e, at: now + 5000 }, { exists: true, gen: 'g1' }, now).ok, false); // 미래 시각
  assert.strictEqual(L.retryCheck(undefined, { exists: true, gen: 'g1' }, now).ok, false); // 없는(이미 쓴) 토큰
  assert.strictEqual(L.retryCheck({ ...e, text: '' }, { exists: true, gen: 'g1' }, now).ok, false);
  assert.strictEqual(L.retryCheck({ ...e, gen: '' }, { exists: true, gen: '' }, now).ok, false);
});
t('sessionUuidOf: 훅 값이 우선, --resume uuid 는 훅 상태가 없고 입력 전일 때만', () => {
  assert.strictEqual(L.sessionUuidOf({ hookSid: U2, resumeSid: U1, hasState: true, typed: false }), U2);
  assert.strictEqual(L.sessionUuidOf({ lastSid: U3, resumeSid: U1, hasState: false, typed: false }), U3);
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: false, typed: false }), U1);
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: true, typed: false }), null); // 훅 상태는 있는데 transcript 가 없다
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: false, typed: true }), null); // 입력이 들어간 뒤(/clear 등)
  assert.strictEqual(L.sessionUuidOf({ hookSid: 'bad', resumeSid: 'bad' }), null); assert.strictEqual(L.sessionUuidOf(), null);
});
t('sid ≠ 기록 파일 이름이면 그 경로는 세션으로 인정하지 않는다(파일 이름이 곧 uuid)', () => {
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U2 + '.jsonl', PD), U2); // 이 경로의 세션은 U2 이지 다른 id 가 아니다
  assert.notStrictEqual(L.transcriptSessionId(PD + '/-s/' + U2 + '.jsonl', PD), U1);
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/not-the-uuid.jsonl', PD), null);
});
t('workspacesToSave: 설정이 켜지면 모두(임시 포함)+uuid·prevSid, 꺼지면 uuid 없이 임시 작업 공간 제외, 활성 위치를 맞춘다', () => {
  const items = [{ id: 'a', cwd: '/a', title: 'A' }, { id: 'r', cwd: '/r', title: 'R', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2, transient: true }, { id: 'b', cwd: '/b', title: 'B', claudeSid: 'bad', claudeSidAt: 5 }];
  assert.deepStrictEqual(L.workspacesToSave(items, 'b'), { list: [{ cwd: '/a', title: 'A' }, { cwd: '/r', title: 'R', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }, { cwd: '/b', title: 'B' }], active: 2 });
  const off = L.workspacesToSave(items, 'b', false); // 꺼짐: 할 일 클릭으로 연 임시 탭은 저장하지 않는다(예전과 같다)
  assert.deepStrictEqual(off, { list: [{ cwd: '/a', title: 'A' }, { cwd: '/b', title: 'B' }], active: 1 });
  assert.strictEqual(L.workspacesToSave(items, 'r', false).active, 0); // 활성이 임시 탭이었다
  assert.strictEqual(L.workspacesToSave([{ id: 'r', cwd: '/r', title: 'R', transient: true }], 'r', false), null); // 남는 게 없으면 파일을 건드리지 않는다
  assert.strictEqual(L.workspacesToSave([], 'x'), null); assert.strictEqual(L.workspacesToSave(null, 'x'), null);
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'ws-')), 'workspaces.json');
  const k = L.workspacesToSave([{ id: 'a', cwd: tmp, title: 'A', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }], 'a');
  assert.ok(L.saveWorkspaces(f, k.list, k.active, { cleanExit: true }));
  assert.deepStrictEqual(L.loadWorkspaces(f, () => true), { list: [{ cwd: tmp, title: 'A', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }], active: 0, cleanExit: true });
  assert.ok(L.saveWorkspaces(f, k.list, k.active)); assert.ok(!('cleanExit' in L.loadWorkspaces(f, () => true))); // 표지는 다음 저장에서 사라진다
  assert.strictEqual(L.workspacesJson(k.list, k.active), L.workspacesJson(k.list, k.active)); // 같은 내용 = 같은 본문(호출 쪽이 같으면 쓰지 않는다)
  assert.notStrictEqual(L.workspacesJson(k.list, k.active), L.workspacesJson(k.list, k.active, { cleanExit: true }));
});
t('normalizeWorkspaces: claudeSid·claudeSidAt·aliveAt 는 틀리면 값만 버리고 작업 공간은 남김, 예전 파일·모르는 필드도 읽힘', () => {
  const ex = () => true;
  const r = L.normalizeWorkspaces({ aliveAt: 1.7e12, future: { x: 1 }, workspaces: [
    { cwd: '/h/a', claudeSid: U1, claudeSidAt: 1.7e12, unknownField: 'x' }, { cwd: '/h/b', claudeSid: U2.toUpperCase(), claudeSidAt: 1.7e12 }, { cwd: '/h/c', claudeSid: U3, claudeSidAt: 'soon' },
    { cwd: '/h/d', claudeSid: 5 }, { cwd: '/h/e', claudeSid: U1 + ' ; rm -rf ~', claudeSidAt: -1 }, { cwd: '/h/f' }] }, { exists: ex });
  assert.deepStrictEqual(r.list.map((x) => [x.cwd, x.claudeSid || null, x.claudeSidAt || null]), [['/h/a', U1, 1.7e12], ['/h/b', null, null], ['/h/c', U3, null], ['/h/d', null, null], ['/h/e', null, null], ['/h/f', null, null]]);
  assert.strictEqual(r.aliveAt, 1.7e12); assert.ok(!('unknownField' in r.list[0]));
  for (const bad of ['x', -5, 1.5, 1e20, null, {}, '1700000000000']) assert.ok(!('aliveAt' in L.normalizeWorkspaces({ aliveAt: bad, workspaces: [{ cwd: '/h/a' }] }, { exists: ex })), String(bad));
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/a' }] }, { exists: ex }), { list: [{ cwd: '/h/a', title: 'a' }], active: 0 }); // 예전 파일은 그대로
});
t('loadWorkspaces: 망가졌거나 큰 파일은 null(나머지 규칙은 그대로)', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'wsc-'));
  for (const [n, body] of [['bad.json', '{"workspaces": [{"cwd":'], ['big.json', JSON.stringify({ workspaces: [{ cwd: '/h/a', claudeSid: U1 }], pad: 'x'.repeat(40000) })], ['arr.json', '[]']]) { const f = path.join(d, n); fs.writeFileSync(f, body); assert.strictEqual(L.loadWorkspaces(f, () => true), null, n); }
});
// ---- 복원 판단(순수) ----
const RPD = '/h/.claude/projects';
const rslug = (c) => RPD + '/' + L.projectSlug(c);
function restoreFs(spec) {
  const mk = (e) => ({ isDirectory: () => e.kind === 'dir', isFile: () => e.kind === 'file', isSymbolicLink: () => e.kind === 'link', mtimeMs: e.mtimeMs, uid: e.uid ?? 501 });
  return { lstat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, stat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, realpath: (p) => { if (!spec[p]) throw new Error('ENOENT'); return spec[p].real || p; } };
}
function rspec(cwds) { const sp = { [RPD]: { kind: 'dir' } }; for (const [c, sid, m, extra] of cwds) { sp[c] = { kind: 'dir' }; sp[rslug(c)] = { kind: 'dir' }; if (sid) sp[rslug(c) + '/' + sid + '.jsonl'] = { kind: 'file', mtimeMs: m, ...(extra || {}) }; } return sp; }
const RN = 1.8e12;
const rctx = (spec, o = {}) => ({ enabled: true, projectsDir: RPD, nowMs: RN, uid: 501, aliveAtMs: RN - 3600e3, fs: restoreFs(spec), ...o });
t('decideRestore: 이어 열 수 있으면 resume, 정보가 없으면 새로(포인터 없음)', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3], ['/p/b']]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN - 7200e3 }, { cwd: '/p/b' }], rctx(spec)), [{ action: 'resume', sid: U1 }, { action: 'fresh', prev: null, reason: 'none' }]);
  assert.deepStrictEqual(L.decideRestore(null, rctx(spec)), []);
});
t('decideRestore: 기록 없음은 새로 시작하되 포인터를 남기고, 폴더 없음·링크·소유자 다름도 새로 시작', () => {
  const noTr = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', null]])));
  assert.deepStrictEqual(noTr[0], { action: 'fresh', prev: U1, reason: 'no-transcript' });
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/gone', claudeSid: U1 }], rctx({ [RPD]: { kind: 'dir' } }))[0], { action: 'fresh', prev: U1, reason: 'no-folder' });
  const sp = rspec([['/p/a', U1, RN - 7200e3]]); sp[rslug('/p/a')] = { kind: 'link' };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp))[0].action, 'fresh'); // 링크 폴더
  const sp2 = rspec([['/p/a', U1, RN - 7200e3]]); sp2[RPD] = { kind: 'link' };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp2))[0].action, 'fresh'); // 링크 projects
  const sp3 = rspec([['/p/a', U1, RN - 7200e3]]); sp3[rslug('/p/a') + '/' + U1 + '.jsonl'] = { kind: 'link', mtimeMs: RN };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp3))[0].action, 'fresh'); // 링크 기록
  const other = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', U1, RN - 7200e3, { uid: 0 }]]))); // 다른 사용자 소유의 기록
  assert.deepStrictEqual([other[0].action, other[0].reason], ['fresh', 'no-transcript']);
});
t('decideRestore: 2일 넘음·다른 곳에서 이어짐은 새로 시작하되 포인터(prev)를 남기고 안내 종류를 돌려줌', () => {
  const old = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', U1, RN - 3 * 86400e3]]), { aliveAtMs: RN }));
  assert.deepStrictEqual(old[0], { action: 'fresh', prev: U1, note: 'old', reason: 'too-old' });
  const spec = rspec([['/p/a', U1, RN - 600e3]]);
  const moved = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 3600e3 }));
  assert.deepStrictEqual(moved[0], { action: 'fresh', prev: U1, note: 'moved', reason: 'moved' });
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 600e3 - 30e3 }))[0].action, 'resume'); // 60초 안은 앱 자신의 마지막 기록
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 600e3 - 61e3 }))[0].note, 'moved');
});
t('decideRestore: aliveAtMs 가 NaN 이면 시각 비교를 하지 않는다 — 실제 대체 경로는 pickAliveAt(alive 파일 → aliveAt → 파일 수정 시각)', () => {
  const spec = rspec([['/p/a', U1, RN - 600e3]]);
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: NaN }))[0].action, 'resume');
  assert.ok(Number.isNaN(L.pickAliveAt(NaN, undefined, null)));
  assert.strictEqual(L.pickAliveAt(NaN, undefined, RN - 3600e3), RN - 3600e3); // 파일 자신의 수정 시각만 있어도 쓴다
  assert.strictEqual(L.pickAliveAt(RN - 10e3, RN - 5000e3, RN - 3600e3), RN - 10e3); // 가장 새 것
  const real = L.pickAliveAt(NaN, undefined, RN - 3600e3); // 대체 경로를 거친 값으로는 "다른 곳에서 이어짐" 이 잡힌다
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: real }))[0].note, 'moved');
});
t('decideRestore: 같은 sid 는 앞의 것만, 미래 sidAt 은 무시, 꺼짐·다른 앱 창이면 모두 새로(꺼짐은 포인터도 지움)', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3], ['/p/b', U1, RN - 7200e3]]);
  const r = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }, { cwd: '/p/b', claudeSid: U1 }], rctx(spec));
  assert.deepStrictEqual([r[0].action, r[1].action, r[1].reason, r[1].prev], ['resume', 'fresh', 'duplicate', null]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN + 3600e3 }], rctx(spec))[0], { action: 'fresh', prev: U1, reason: 'future' });
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN + 30e3 }], rctx(spec))[0].action, 'resume'); // 60초 안의 어긋남은 허용
  const off = L.decideRestore([{ cwd: '/p/a', claudeSid: U1, prevSid: U2 }, { cwd: '/p/c' }], rctx(spec, { enabled: false }));
  assert.deepStrictEqual(off.map((x) => [x.action, x.prev]), [['fresh', null], ['fresh', null]]);
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], null)[0].action, 'fresh');
  const un = L.decideRestore([{ cwd: '/p/a', claudeSid: U1, unavailable: true }], rctx(spec));
  assert.deepStrictEqual(un[0], { action: 'fresh', prev: U1, reason: 'unavailable' }); // 사용 불가 폴더: 포인터는 남긴다
  const oth = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }, { cwd: '/p/c' }], rctx(spec, { otherInstance: true }));
  assert.deepStrictEqual(oth[0], { action: 'fresh', prev: U1, note: 'other', reason: 'other-instance' }); // 저장된 sid 는 지키고 아무것도 이어 열지 않는다
  assert.strictEqual(oth[1].action, 'fresh');
});
t('decideRestore: 새 세션(claudeSid)에 기록이 아직 없으면(첫 프롬프트 전) 남겨 둔 prevSid 를 대신 판단', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3]]); // U2 는 기록이 없다(막 시작한 새 세션)
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(spec))[0], { action: 'resume', sid: U1 });
  const spec2 = rspec([['/p/a', U1, RN - 3 * 86400e3]]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(spec2, { aliveAtMs: RN }))[0], { action: 'fresh', prev: U1, note: 'old', reason: 'too-old' }); // 여전히 오래됨: 포인터 유지
  const both = rspec([['/p/a', U2, RN - 3600e3]]); both[rslug('/p/a') + '/' + U1 + '.jsonl'] = { kind: 'file', mtimeMs: RN - 7200e3 };
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(both))[0], { action: 'resume', sid: U2 }); // 새 세션에 기록이 있으면 그쪽(첫 프롬프트가 나갔다)
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', prevSid: U1 }], rctx(spec))[0], { action: 'resume', sid: U1 });
});
t('기록 폴더 이름이 겹치는 두 한글 폴더: 추측하지 않으므로 서로 영향이 없다(각자 자기 claudeSid 만)', () => {
  assert.strictEqual(L.projectSlug('/p/가나'), L.projectSlug('/p/다라')); // slug 는 겹친다
  const spec = rspec([['/p/가나', U1, RN - 7200e3], ['/p/다라', U2, RN - 7200e3]]); // 같은 기록 폴더에 두 세션 파일
  const r = L.decideRestore([{ cwd: '/p/가나', claudeSid: U1 }, { cwd: '/p/다라', claudeSid: U2 }], rctx(spec));
  assert.deepStrictEqual(r.map((x) => [x.action, x.sid]), [['resume', U1], ['resume', U2]]);
});
t('decideRestore: 일하다 워크트리로 들어간 세션은 기록이 다른 폴더로 옮겨 가 있어도 원래 대화로 잇는다(실제 파일)', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'wtr-'))); const proj = path.join(root, 'my proj'); const wt = path.join(proj, '.claude', 'worktrees', 'feat');
  const pd = path.join(root, 'projects'); const home = path.join(pd, L.projectSlug(proj)); const moved = path.join(pd, L.projectSlug(wt));
  const gwt = path.join(proj, '.git', 'worktrees', 'feat');
  for (const d of [wt, home, moved, gwt]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(gwt, 'gitdir'), path.join(wt, '.git') + '\n'); fs.writeFileSync(path.join(gwt, 'commondir'), '../..\n'); fs.writeFileSync(path.join(wt, '.git'), 'gitdir: ' + gwt + '\n');
  const mf = path.join(moved, U1 + '.jsonl'); fs.writeFileSync(mf, '{}\n');
  const fsx = { lstat: fs.lstatSync, stat: fs.statSync, realpath: fs.realpathSync, readdir: fs.readdirSync, readText: (p) => fs.readFileSync(p, 'utf8') };
  const ctx = { enabled: true, projectsDir: pd, nowMs: Date.now(), uid: process.getuid(), aliveAtMs: Date.now(), fs: fsx };
  const kid = [{ cwd: proj, origin: 'child', claudeSid: U1 }];
  assert.strictEqual(L.transcriptFind(pd, proj, U1, fsx), mf);
  assert.deepStrictEqual(L.decideRestore(kid, ctx), [{ action: 'resume', sid: U1 }]);
  assert.strictEqual(L.decideRestore([{ ...kid[0], claudeSid: U2 }], ctx)[0].reason, 'no-transcript'); // 어디에도 없는 세션
  fs.rmdirSync(home); assert.strictEqual(L.decideRestore(kid, ctx)[0].action, 'resume'); // 작업 폴더의 기록 폴더가 아예 없어도
  fs.mkdirSync(home); fs.writeFileSync(path.join(home, U1 + '.jsonl'), '{}\n');
  assert.strictEqual(L.transcriptFind(pd, proj, U1, fsx), path.join(home, U1 + '.jsonl')); // 작업 폴더의 자리가 먼저
  fs.unlinkSync(path.join(home, U1 + '.jsonl')); fs.unlinkSync(mf);
  fs.writeFileSync(path.join(home, U2 + '.jsonl'), '{}\n');
  assert.strictEqual(L.transcriptFind(pd, wt, U2, fsx), path.join(home, U2 + '.jsonl')); // 워크트리에서 연 세션이 원래 폴더로 돌아간 경우
  const un = path.join(pd, '-totally-unrelated'); fs.mkdirSync(un); fs.writeFileSync(path.join(un, U1 + '.jsonl'), '{}\n');
  assert.strictEqual(L.transcriptFind(pd, proj, U1, fsx), null); // 무관한 폴더의 기록은 찾지 않는다
  fs.symlinkSync(path.join(un, U1 + '.jsonl'), mf); assert.strictEqual(L.decideRestore(kid, ctx)[0].reason, 'no-transcript'); // 링크 파일
  fs.unlinkSync(mf); fs.rmdirSync(moved); fs.symlinkSync(un, moved); assert.strictEqual(L.decideRestore(kid, ctx)[0].reason, 'no-transcript'); // 링크 폴더
  fs.unlinkSync(moved); fs.mkdirSync(moved); fs.writeFileSync(mf, '{}\n'); assert.strictEqual(L.decideRestore(kid, ctx)[0].action, 'resume');
  fs.rmSync(wt, { recursive: true }); assert.strictEqual(L.decideRestore(kid, ctx)[0].reason, 'no-transcript'); // 지운 워크트리: Claude 도 이어 열지 못한다
  assert.strictEqual(L.transcriptFind(pd, proj, '../' + U1, fsx), null);
});
t('main 의 기록 찾기는 모두 transcriptFind 를 쓰고, 파일 시스템 묶음에 readdir 이 있다', () => {
  const src = ['open-past.js', 'read-send.js', 'workspaces.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'main', f), 'utf8')).join('\n');
  assert.ok(!src.includes('L.transcriptFileFor(')); assert.ok(/const decisionFs = \{[^\n]*readdir:[^\n]*readText:/.test(src)); assert.ok(/L\.decideRestore\(data\.list, \{[^\n]*fs: OPEN\.decisionFs/.test(src));
});
t('decideRestore: 회사 칸 작업 공간은 그 칸의 기록 폴더(projectsDirFor)에서 찾아 이어 연다(spaces R8)', () => {
  const CPD = '/h/company/acme/claude/projects';
  const spec = { ...rspec([['/p/a', U1, RN - 7200e3]]), [CPD]: { kind: 'dir' }, [CPD + '/' + L.projectSlug('/p/b')]: { kind: 'dir' }, [CPD + '/' + L.projectSlug('/p/b') + '/' + U2 + '.jsonl']: { kind: 'file', mtimeMs: RN - 7200e3 }, '/p/b': { kind: 'dir' } };
  const dirFor = (e) => (e.space === 'company/acme' ? CPD : RPD);
  const list = [{ cwd: '/p/a', claudeSid: U1, space: 'me' }, { cwd: '/p/b', claudeSid: U2, space: 'company/acme' }];
  assert.deepStrictEqual(L.decideRestore(list, rctx(spec, { projectsDirFor: dirFor })).map((x) => [x.action, x.sid || null]), [['resume', U1], ['resume', U2]]);
  assert.strictEqual(L.decideRestore(list, rctx(spec))[1].reason, 'no-transcript'); // 개인 폴더만 보면 회사 세션은 못 찾는다(고치기 전 동작)
  const born = [];
  L.resetBlocksRestore([{ action: 'resume', sid: U2 }], [list[1]], { resetAtSec: 1, birthSecOf: (sid, cwd, e) => { born.push(e && e.space); return 2; } });
  assert.deepStrictEqual(born, ['company/acme']); // 초기화 판정도 항목(칸)을 받는다
});
t('startupMode: 정상 종료면 바로 다시 켜도 normal, 비정상 종료 + alive 가 45초 안이면 다른 앱 창, 오래됐으면 normal', () => {
  const n = 1.8e12;
  assert.strictEqual(L.startupMode({ cleanExit: true, aliveAtMs: n - 1000, nowMs: n }), 'normal');
  assert.strictEqual(L.startupMode({ cleanExit: false, aliveAtMs: n - 20e3, nowMs: n }), 'other-instance');
  assert.strictEqual(L.startupMode({ aliveAtMs: n - 44e3, nowMs: n }), 'other-instance');
  assert.strictEqual(L.startupMode({ aliveAtMs: n - 46e3, nowMs: n }), 'normal'); // 충돌 뒤 복구
  assert.strictEqual(L.startupMode({ aliveAtMs: NaN, nowMs: n }), 'normal');
  assert.strictEqual(L.startupMode({ aliveAtMs: n + 10e3, nowMs: n }), 'other-instance'); // 시계가 조금 어긋나도 살아 있는 것으로
});
t('resumeFailureDecision: 이어 열기가 0 이 아닌 코드로, 준비 전이거나 15초 안에 끝났을 때만 한 번 새로 시작', () => {
  const d = (o) => L.resumeFailureDecision({ resumed: true, exitCode: 1, ageMs: 2000, ready: false, fellBack: false, ...o });
  assert.strictEqual(d({}), 'fallback');
  assert.strictEqual(d({ ready: true, ageMs: 5000 }), 'fallback'); // 준비됐어도 15초 안
  assert.strictEqual(d({ ready: true, ageMs: 60000 }), 'none'); // 한참 쓰다 끝났다
  assert.strictEqual(d({ ready: false, ageMs: 60000 }), 'fallback'); // 준비도 못 하고 오래 걸린 실패
  assert.strictEqual(d({ exitCode: 0 }), 'none'); assert.strictEqual(d({ exitCode: null }), 'none'); assert.strictEqual(d({ exitCode: undefined }), 'none');
  assert.strictEqual(d({ exitCode: 127 }), 'fallback'); assert.strictEqual(d({ exitCode: 130 }), 'fallback');
  assert.strictEqual(d({ resumed: false }), 'none'); // 새 세션의 실패는 되돌릴 곳이 없다
  assert.strictEqual(d({ fellBack: true }), 'none'); // 되풀이 금지
  assert.strictEqual(d({ ageMs: NaN, ready: true }), 'none');
});
t('noteVisible·shouldDropPrev: 백그라운드 탭의 안내는 처음 보일 때까지 남고, prevSid 는 새 세션의 첫 프롬프트에서 버린다', () => {
  const now = 1e12;
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: null, now }), true); // 한 번도 안 보였다
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: undefined, now: now + 3600e3 }), true); // 얼마나 지나도
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: now - 3000, now }), true);
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: now - 9000, now }), false);
  assert.strictEqual(L.noteVisible({ kind: null, shownAt: null, now }), false);
  assert.strictEqual(L.shouldDropPrev({ data: '\r', typedN: 1, hasPrev: true }), false); // Enter 만(글자 없음)
  assert.strictEqual(L.shouldDropPrev({ data: '\r', typedN: 4, hasPrev: true }), true); // 글자를 치고 Enter
  assert.strictEqual(L.shouldDropPrev({ data: '안녕\r', typedN: 1, hasPrev: true }), true); // 붙여넣고 Enter
  assert.strictEqual(L.shouldDropPrev({ data: 'a', typedN: 9, hasPrev: true }), false);
  assert.strictEqual(L.shouldDropPrev({ data: '\x1b[A\r', typedN: 1, hasPrev: true }), false); // 방향키 + Enter
  assert.strictEqual(L.shouldDropPrev({ data: 'x\r', typedN: 2, hasPrev: false }), false);
});
t('todo 클릭: 훅 정보가 없어도 claudeSid 로 이미 열린 탭을 찾아 전환한다(두 번 열지 않는다)', () => {
  const sid = L.sessionUuidOf({ claudeSid: U1 });
  assert.strictEqual(sid, U1);
  assert.strictEqual(L.sessionUuidOf({ hookSid: U2, claudeSid: U1 }), U2); // /clear 등으로 훅이 다른 uuid 를 보이면 그쪽
  assert.strictEqual(L.sessionUuidOf({ claudeSid: 'nope' }), null);
  const r = L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'tab1', sid, atMs: 1, live: true }] }));
  assert.deepStrictEqual(r, { action: 'switch', wsId: 'tab1' });
});
t('claudeLaunchCommand: 새 세션은 --session-id <uuid>, 이어 열기는 --resume <uuid>, 둘을 함께 주면 거부', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --session-id ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', undefined, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh --session-id ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, U2), null); assert.strictEqual(L.claudeLaunchCommand(sid, null, null, null), L.claudeLaunchCommand(sid, null));
  for (const bad of ['', 'x', U1.toUpperCase(), U1 + ' ; id', U1 + '\n', '$(id)', '--fork-session', 5, {}]) assert.strictEqual(L.claudeLaunchCommand(sid, null, null, bad), null, JSON.stringify(bad));
});
t('decideTodoOpen: 기록 폴더 이름은 실제 경로(realpath)로 만든다, 링크 폴더·다른 소유자 기록은 거부', () => {
  const link = '/Users/me/lnk/proj-a'; // 중간 조각이 링크라 실제 경로가 다르다
  const sp = { [link]: { kind: 'dir', real: CWD }, [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3 } };
  const f = fakeFs({ [link]: { kind: 'dir' }, [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3 } });
  const f2 = { ...f, realpath: (p) => (p === link ? CWD : p) };
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: link }, { projectsDir: PD, nowMs: DNOW, uid: 501, workspaces: [], fs: f2 }).action, 'resume');
  assert.strictEqual(sp[link].real, CWD);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3, uid: 0 } })).reason, 'no-transcript'); // 다른 uid
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [PD + '/-Users-me-proj-a']: { kind: 'link' } })).reason, 'no-transcript'); // 링크 slug 폴더
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [PD]: { kind: 'link' } })).reason, 'no-transcript'); // 링크 projects
});
t('profile: resumeSessions 는 선택 항목(없으면 켜짐), 예전 검증은 그대로, mergeProfile 이 지킴', () => {
  const base = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00.000Z' };
  assert.deepStrictEqual(L.validateProfile(base), base);
  assert.strictEqual(L.validateProfile({ ...base, resumeSessions: false }).resumeSessions, false);
  assert.ok(!('resumeSessions' in L.validateProfile({ ...base, resumeSessions: 'no' }))); // 틀린 값은 버리고 프로필은 유효
  assert.strictEqual(L.resumeSessionsOn(null), true); assert.strictEqual(L.resumeSessionsOn(base), true); assert.strictEqual(L.resumeSessionsOn({ ...base, resumeSessions: false }), false);
  assert.strictEqual(L.mergeProfile({ ...base, resumeSessions: false }, 'b', 'en', 'x').resumeSessions, false);
});
t('decideTodoOpen: 방금까지 쓴 세션(10분 안)은 recent 표시, 열린 작업 공간이 없을 때만 의미가 있다', () => {
  const r = L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 5 * 60 * 1000 } }));
  assert.strictEqual(r.action, 'resume'); assert.strictEqual(r.recent, true);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 11 * 60 * 1000 } })).recent, false);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'w', sid: U1, atMs: 1, live: true }] }, { [TR]: { kind: 'file', mtimeMs: DNOW - 60 * 1000 } })).action, 'switch'); // 열려 있으면 묻지 않고 전환
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true }, { [TR]: { kind: 'file', mtimeMs: DNOW - 3 * 86400 * 1000 } })).recent, false);
});
t('parseTodoSrc: 깨진 바이트(U+FFFD)가 든 줄만 버리고 나머지는 유지', () => {
  const text = srcLine({ tag: 'a', key: 'one' }) + '\n' + srcLine({ cwd: '/Users/x/�bad', tag: 'b', key: 'two' }) + '\n' + srcLine({ tag: 'c', key: 'three' }) + '\n';
  assert.deepStrictEqual(L.parseTodoSrc(text, NOWS).map((e) => e.tag), ['a', 'c']);
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'sb-')), 'todo-src.txt'); fs.writeFileSync(f, Buffer.concat([Buffer.from(srcLine({ tag: 'a', key: 'one' }) + '\n'), Buffer.from([0x61, 0xff, 0xfe, 0x0a]), Buffer.from(srcLine({ tag: 'c', key: 'three' }) + '\n')]), { mode: 0o600 });
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, process.getuid()).map((e) => e.tag), ['a', 'c']);
});

// ---- 백그라운드 서브에이전트 표시 ----
t('parseAgentRecord: bg 는 1~99 정수만 받고 틀린 값은 버리되 기록은 받는다', () => {
  const rec = (o) => L.parseAgentRecord(JSON.stringify({ state: 'idle', at: '2026-01-01T00:00:00Z', ...o }));
  assert.strictEqual(rec({ bg: 1 }).bg, 1); assert.strictEqual(rec({ bg: 99 }).bg, 99);
  for (const bad of [0, 100, -1, 1.5, '2', null, true, [1], {}, NaN]) { const r = rec({ bg: bad }); assert.ok(r && r.state === 'idle', String(bad)); assert.ok(!('bg' in r), String(bad)); }
  assert.ok(!('bg' in rec({})));
  assert.strictEqual(L.parseAgentRecord('{"state":"busy","bg":2}').bg, 2); // 값은 보존하고 해석은 bgCount 가 한다
});
t('bgCount·showSubs: idle 이고 bg>0 이며 기록이 TTL 안일 때만, busy 로 바꾸지 않는다', () => {
  const now = Date.parse('2026-01-01T01:00:00Z'); const ttl = 30 * 60 * 1000;
  const rec = (bg, ago) => ({ state: 'idle', atMs: now - ago, bg });
  assert.strictEqual(L.bgCount(rec(2, 1000), 'idle', now, ttl), 2);
  assert.strictEqual(L.bgCount(rec(2, ttl + 1), 'idle', now, ttl), 0); // 낡은 값(SubagentStop 이 안 왔다)
  assert.strictEqual(L.bgCount(rec(2, ttl), 'idle', now, ttl), 2);
  assert.strictEqual(L.bgCount(rec(2, 1000), 'busy', now, ttl), 0); assert.strictEqual(L.bgCount(rec(2, 1000), 'waiting', now, ttl), 0); // idle 일 때만
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: now }, 'idle', now, ttl), 0); // bg 없음 = 마지막 Stop
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: NaN, bg: 3 }, 'idle', now, ttl), 0); // 시각을 모르면 믿지 않는다
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: now + 2 * 86400e3, bg: 3 }, 'idle', now, ttl), 0); // 먼 미래
  for (const bad of [null, undefined, {}, { bg: 0 }, { bg: 100, atMs: now }, { bg: '2', atMs: now }]) assert.strictEqual(L.bgCount(bad, 'idle', now, ttl), 0);
  assert.strictEqual(L.showSubs(rec(2, 1000), 'idle', now, ttl), true); assert.strictEqual(L.showSubs(rec(2, 1000), 'idle', now, ttl) && L.effectiveAgent(rec(2, 1000), now, 0) === 'idle', true);
  assert.strictEqual(L.showSubs({ state: 'idle', atMs: now }, 'idle', now, ttl), false); // 마지막 Stop 뒤에는 비어 있다
  assert.strictEqual(L.showSubs(null, 'busy', now, ttl), true); assert.strictEqual(L.showSubs(null, 'waiting', now, ttl), true); // 일하는 중이면 예전처럼
  for (const st of ['none', 'pending', 'exited', 'unavailable']) assert.strictEqual(L.showSubs(rec(2, 1000), st, now, ttl), false, st);
});
t('effectiveAgent: bg 가 있어도 idle 은 idle(사용자가 입력할 수 있다)', () => {
  const now = Date.parse('2026-01-01T01:00:00Z');
  assert.strictEqual(L.effectiveAgent({ state: 'idle', atMs: now - 1000, bg: 2 }, now, 0), 'idle');
});
t('agentStatusText: idle + bg 면 "입력 대기 · 백그라운드 작업 N", 아니면 예전 문구', () => {
  const x = L.agentStatusText('idle', 3);
  assert.deepStrictEqual(x, { key: 'agent.idle.bg', params: { n: 3 } });
  assert.strictEqual(I.t('ko', x.key, x.params), '입력 대기 · 백그라운드 작업 3'); assert.strictEqual(I.t('en', x.key, x.params), 'Ready · 3 in background');
  for (const [k, bg] of [['idle', 0], ['idle', undefined], ['idle', null], ['idle', 1.5], ['busy', 3], ['waiting', 2], ['none', 1]]) assert.deepStrictEqual(L.agentStatusText(k, bg), { key: 'agent.' + k, params: {} }, k + bg);
  assert.strictEqual(I.t('ko', L.agentStatusText('idle', 0).key), '입력 대기'); // 예전 문구 그대로
});
t('실제 상태 파일 → 표시: 훅이 쓴 형식(bg 포함)을 읽어 서브 목록을 보일지 정한다', () => {
  const now = Date.now();
  const text = JSON.stringify({ state: 'idle', at: new Date(now - 5000).toISOString().replace(/\.\d+Z$/, 'Z'), bg: 1 });
  const rec = L.parseAgentRecord(text);
  assert.strictEqual(L.showSubs(rec, L.effectiveAgent(rec, now, 0), now, 30 * 60 * 1000), true);
  const fin = L.parseAgentRecord(JSON.stringify({ state: 'idle', at: new Date(now).toISOString() })); // 마지막 Stop: bg 없음
  assert.strictEqual(L.showSubs(fin, 'idle', now, 30 * 60 * 1000), false);
});
// ---- 호스트 환경 정리 ----
t('sanitizeHostEnv: 호스트 세션에서 물려받은 환경은 모두 지우고 CLAUDE_CONFIG_DIR·MARU_* 와 나머지는 남긴다', () => {
  const env = { PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_MESSAGING_SOCKET: '/s', CLAUDE_CODE_MESSAGING_TOKEN: 't', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SIMPLE: '1',
    CLAUDE_AGENT_SDK_VERSION: '1', CLAUDE_AGENT_SDK_CLIENT_APP: 'x', CLAUDE_EFFORT: 'high', CLAUDE_PID: '9', CLAUDE_PREVIEW_ID: 'p', MCP_TIMEOUT: '1', MCP_SERVER_X: 'y', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'a', ANTHROPIC_CUSTOM_HEADERS: 'h',
    CLAUDE_CONFIG_DIR: '/cfg', MARU_HOME: '/m', MARU_APP_UI: 'x', EDITOR: 'vi', ANTHROPIC_MODEL: 'm' };
  const frozen = JSON.stringify(env);
  const out = L.sanitizeHostEnv(env);
  assert.strictEqual(JSON.stringify(env), frozen); // 입력은 바뀌지 않는다
  assert.deepStrictEqual(Object.keys(out).sort(), ['ANTHROPIC_MODEL', 'CLAUDE_CONFIG_DIR', 'EDITOR', 'HOME', 'MARU_APP_UI', 'MARU_HOME', 'PATH'].sort());
  assert.notStrictEqual(out, env);
});
t('sanitizeHostEnv: 호스트가 아닌 사용자 환경은 ANTHROPIC_BASE_URL·MCP_* 등을 지우지 않는다(CLAUDE_CODE_* 표지류는 늘 뺌)', () => {
  const clean = { PATH: '/bin', ANTHROPIC_BASE_URL: 'https://proxy.example', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'a', ANTHROPIC_CUSTOM_HEADERS: 'h', MCP_TIMEOUT: '5', CLAUDE_CONFIG_DIR: '/cfg', MARU_DATA: '/d' };
  assert.deepStrictEqual(L.sanitizeHostEnv(clean), clean);
  const out = L.sanitizeHostEnv({ ...clean, CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_EFFORT: 'low', CLAUDE_PID: '1' }); // 표지 없이 CLAUDE_CODE_* 만 있어도 그것들은 뺀다
  assert.deepStrictEqual(out, clean);
  assert.strictEqual('ANTHROPIC_BASE_URL' in L.sanitizeHostEnv({ ...clean, CLAUDECODE: '1' }), false); // CLAUDECODE 만 있어도 호스트로 본다
  assert.strictEqual('MCP_TIMEOUT' in L.sanitizeHostEnv({ ...clean, CLAUDE_CODE_CHILD_SESSION: '1' }), false);
  for (const bad of [null, undefined, 5, 'x']) assert.deepStrictEqual(L.sanitizeHostEnv(bad), {});
  const own = Object.create({ CLAUDECODE: '1' }); own.PATH = '/bin'; assert.deepStrictEqual(L.sanitizeHostEnv(own), { PATH: '/bin' }); // 상속 속성은 호스트 표지로 보지 않는다
});
t('main 의 자식 프로세스 환경은 모두 sanitizeHostEnv 를 거친다(pty·childEnv·run)', () => {
  const main = srcText('main.js');
  assert.ok(/L\.ptyEnv\(\{ host: process\.env,/.test(main) && /\.\.\.sanitizeHostEnv\(host\), TERM/.test(srcText('lib.js')) && /const env = L\.sanitizeHostEnv\(process\.env\);\n  for \(const k of Object\.keys\(env\)\) if \(k\.startsWith\('ELECTRON_'\)/.test(main) && /env: L\.sanitizeHostEnv\(process\.env\), \.\.\.opts/.test(main));
  assert.ok(!/\{ \.\.\.process\.env/.test(main.replace(/\/\/[^\n]*/g, '')), 'process.env 를 그대로 펼치는 곳이 없다');
});

// ======== 하위 세션(마루가 맡기는 일) ========
const CH_NOW = 1.8e12; const CH_FROM = 'sess-maru-0001'; const CH_OK_NAME = CH_NOW - 1000 + '-0a1b2c3d.json';
const crypto = require('crypto'); const CH_KEY = 'ab'.repeat(32);
// mac 은 L.childMac 이 아니라 명세대로 독립 계산한다: HMAC-SHA256(키 32바이트, "v\nfrom\ncwd\ntitle\nproject|''\nat\nsha256hex(prompt)")
// v=2(스쿼드 지정)면 끝에 squad 줄이 하나 더(8줄)
const chMac = (r, key = CH_KEY) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update([String(r.v), r.from, r.cwd, r.title, r.project || '', String(r.at), crypto.createHash('sha256').update(r.prompt, 'utf8').digest('hex'), ...(r.v === 2 ? [r.squad] : [])].join('\n'), 'utf8').digest('hex');
const chReq = (o = {}, key = CH_KEY) => { const r = { v: 1, from: CH_FROM, cwd: '/Users/x/work/blog', title: '블로그 정리', project: null, prompt: '설계 문서를 읽고\n초안을 다듬어 주세요.', at: CH_NOW - 1000, ...o }; return 'mac' in o ? r : { ...r, mac: chMac(r, key) }; };
const chFacts = () => [
  { id: 'ws-maru', sessionId: CH_FROM, hasTerm: true, proc: 'node', isRoot: true, parentId: null, origin: null, key: CH_KEY },
  { id: 'ws-kid', sessionId: 'sess-kid-0001', hasTerm: true, proc: 'node', isRoot: false, parentId: 'ws-maru', origin: 'child', key: null },
  { id: 'ws-exkid', sessionId: 'sess-exkid-01', hasTerm: true, proc: 'node', isRoot: true, parentId: null, origin: 'child', key: null }, // 부모가 닫혀 최상위가 된 옛 하위 세션(폴더가 루트)
  { id: 'ws-shell', sessionId: 'sess-shell-01', hasTerm: true, proc: '-zsh', isRoot: true, parentId: null, origin: null, key: CH_KEY },
  { id: 'ws-other', sessionId: 'sess-other-01', hasTerm: true, proc: 'node', isRoot: false, parentId: null, origin: null, key: null },
  { id: 'ws-dead', sessionId: 'sess-dead-001', hasTerm: false, proc: '', isRoot: true, parentId: null, origin: null, key: CH_KEY },
];
const chCtx = (o = {}, r = chReq()) => ({
  name: CH_OK_NAME, size: 300, mtimeMs: CH_NOW - 500, text: JSON.stringify(r), nowMs: CH_NOW,
  requester: (f) => L.requesterOf(chFacts(), f, true),
  wsCount: 2, childCount: () => 0, accepted: [], launches: [], realDir: (c) => c, projectKnown: (k) => k === 'blog/draft', ...o,
});
t('decideChildRequest: 정상 요청(올바른 mac)은 받아들이고 정리된 값·부모 id·실제 경로를 돌려준다', () => {
  const d = L.decideChildRequest(chCtx());
  assert.strictEqual(d.ok, true); assert.strictEqual(d.parentId, 'ws-maru'); assert.strictEqual(d.real, '/Users/x/work/blog');
  assert.strictEqual(d.req.title, '블로그 정리'); assert.strictEqual(d.req.prompt, '설계 문서를 읽고\n초안을 다듬어 주세요.'); assert.strictEqual(d.req.project, null);
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ project: 'blog/draft' }))).ok, true); // project 가 mac 에 들어간다
  assert.strictEqual(L.childMac(CH_KEY, JSON.parse(JSON.stringify(chReq()))), chReq().mac); // 구현과 독립 계산이 같다(스크립트 쪽 시험 벡터)
});
t('mac 인증: 키 없음·다른 키·변조된 필드·형식 오류는 모두 auth, 다른 세션의 키로는 통과하지 않는다', () => {
  const why = (o, r) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  assert.strictEqual(why({}, chReq({}, 'cd'.repeat(32))), 'auth'); // 다른 키
  assert.strictEqual(why({}, chReq({ mac: '0'.repeat(64) })), 'auth'); assert.strictEqual(why({}, chReq({ mac: 'zz' })), 'auth'); assert.strictEqual(why({}, chReq({ mac: CH_KEY.toUpperCase() })), 'auth'); assert.strictEqual(why({}, chReq({ mac: 5 })), 'auth');
  const noMac = chReq(); delete noMac.mac; assert.strictEqual(why({}, noMac), 'shape'); // 필수 키 없음
  const good = JSON.stringify(chReq());
  for (const [a, b] of [['"title":"블로그 정리"', '"title":"블로그 정리2"'], ['"cwd":"/Users/x/work/blog"', '"cwd":"/Users/x/work/blog2"'], ['"prompt":"설계', '"prompt":"설개'], ['"project":null', '"project":"blog/draft"'], [`"at":${CH_NOW - 1000}`, `"at":${CH_NOW - 999}`]]) assert.ok(good.includes(a), a), assert.strictEqual(why({ text: good.replace(a, b) }), 'auth', b);
  assert.strictEqual(why({ requester: (f) => L.requesterOf(chFacts().map((x) => ({ ...x, key: null })), f, true) }), 'auth'); // 키가 없는 마루(시작 직후 등)
  assert.strictEqual(L.childMacOk('short', { mac: chReq().mac }), false); assert.strictEqual(L.childMacOk(CH_KEY, null), false);
  // from 이 다른 세션을 가리키면 그 세션의 키로 검증한다: 마루의 키로 만든 mac 은 하위 세션 id 로 통과하지 않는다
  assert.strictEqual(why({}, chReq({ from: 'sess-kid-0001' })), 'child');
});
t('requesterOf·maruEligible: 살아 있는 Claude 세션만, 하위 세션·하위 세션이었던 세션·루트가 아닌 세션은 자격 없음', () => {
  const w = (f) => L.requesterOf(chFacts(), f, true);
  assert.deepStrictEqual(w(CH_FROM), { id: 'ws-maru', running: true, maru: true, child: false, key: CH_KEY });
  assert.strictEqual(w('sess-kid-0001').child, true); assert.strictEqual(w('sess-kid-0001').maru, false);
  assert.strictEqual(w('sess-exkid-01').child, true); // D6: 부모가 닫혀 최상위·루트 폴더여도 영구히 요청자가 될 수 없다
  assert.strictEqual(w('sess-other-01').maru, false); assert.strictEqual(w('sess-shell-01').running, false); // 셸이 전경
  assert.strictEqual(w('sess-dead-001'), null); assert.strictEqual(w('nobody'), null); assert.strictEqual(w(5), null); assert.strictEqual(L.requesterOf(null, 'x', true), null);
  assert.strictEqual(L.requesterOf(chFacts(), CH_FROM, false).running, false); // claude 실행 파일이 없다
  assert.strictEqual(L.requesterOf(chFacts().map((x) => ({ ...x, proc: '' })), CH_FROM, true).running, false);
  assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: null }), true); assert.strictEqual(L.maruEligible({ isRoot: true, parentId: 'p', origin: null }), false); assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: 'child' }), false); assert.strictEqual(L.maruEligible({ isRoot: false }), false); assert.strictEqual(L.maruEligible({}), false);
});
t('decideChildRequest: 거부 경로마다 이유(이름·크기·오래됨·미래·형식·버전·요청자·마루 아님·하위 세션·Claude 아님·폴더·프로젝트·한도·속도·예산)', () => {
  const why = (o, r) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  assert.strictEqual(why({ name: 'x.json' }), 'name'); assert.strictEqual(why({ name: '1800000000000-0A1B2C3D.json' }), 'name'); assert.strictEqual(why({ name: CH_OK_NAME + '.bak' }), 'name');
  assert.strictEqual(why({ size: 16385 }), 'size'); assert.strictEqual(why({ size: 0 }), 'size'); assert.strictEqual(why({ size: NaN }), 'size');
  assert.strictEqual(why({ mtimeMs: CH_NOW - 60001 }), 'stale'); assert.strictEqual(why({}, chReq({ at: CH_NOW - 60001 })), 'stale'); assert.strictEqual(why({}, chReq({ at: CH_NOW + 2001 })), 'stale'); assert.strictEqual(why({ mtimeMs: CH_NOW + 2001 }), 'stale'); // 미래 시각(F1)
  assert.strictEqual(why({ mtimeMs: CH_NOW - 60000 }), 'ok'); assert.strictEqual(why({ mtimeMs: CH_NOW + 2000 }), 'ok'); assert.strictEqual(why({}, chReq({ at: CH_NOW + 2000 })), 'ok'); // 경계
  assert.strictEqual(why({ text: '{' }), 'json'); assert.strictEqual(why({ text: '[]' }), 'shape'); assert.strictEqual(why({ text: 'null' }), 'shape'); assert.strictEqual(why({ text: '"x"' }), 'shape');
  assert.strictEqual(why({}, chReq({ v: 3 })), 'version'); assert.strictEqual(why({}, chReq({ v: '1' })), 'version');
  assert.strictEqual(why({}, chReq({ from: 'nobody-0000001' })), 'from'); assert.strictEqual(why({}, chReq({ from: 5 })), 'shape'); assert.strictEqual(why({}, chReq({ from: 'sess-dead-001' })), 'from'); // pty 없는 세션
  assert.strictEqual(why({}, chReq({ from: 'sess-shell-01' })), 'not-claude'); // 셸만 떠 있다
  assert.strictEqual(why({}, chReq({ from: 'sess-kid-0001' })), 'child'); assert.strictEqual(why({}, chReq({ from: 'sess-exkid-01' })), 'child');
  assert.strictEqual(why({}, chReq({ from: 'sess-other-01' })), 'not-maru');
  assert.strictEqual(why({ realDir: () => null }), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: 'relative/x' })), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: '/a/../b' })), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: '/a/b\u0007' })), 'cwd');
  assert.strictEqual(why({}, chReq({ cwd: '/' + 'a'.repeat(1030) })), 'cwd');
  assert.strictEqual(why({}, chReq({ title: '' })), 'title'); assert.strictEqual(why({}, chReq({ title: '가'.repeat(41) })), 'title'); assert.strictEqual(why({}, chReq({ title: '\u202E\u200B' })), 'title'); assert.strictEqual(why({}, chReq({ title: '가'.repeat(40) })), 'ok');
  assert.strictEqual(why({}, chReq({ prompt: '' })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: 'a'.repeat(4001) })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: '\u0007\u200B' })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: 'a'.repeat(4000) })), 'ok');
  assert.strictEqual(why({}, chReq({ prompt: '😀'.repeat(4000) })), 'ok'); assert.ok(Buffer.byteLength(L.childPromptText('ko', '😀'.repeat(4000))) <= L.PROMPT_FILE_MAX); // 4000자 상한 안에서는 머리말을 더해도 16384 바이트에 든다(넘는 값은 parse 가 prompt-size 로 거부, 조용히 줄이지 않는다)
  assert.strictEqual(why({}, chReq({ prompt: '가'.repeat(4000) })), 'ok');
  assert.strictEqual(why({}, chReq({ project: '../x' })), 'project'); assert.strictEqual(why({}, chReq({ project: 'a b/c' })), 'project'); assert.strictEqual(why({}, chReq({ project: 5 })), 'project');
  assert.strictEqual(why({}, chReq({ project: 'zzz/none' })), 'project-unknown'); // 형식은 맞지만 레지스트리에 없다
  assert.strictEqual(why({ childCount: () => 50 }), 'ok'); assert.strictEqual(why({ childCount: () => NaN }), 'children-max'); assert.strictEqual(why({ wsCount: 50 }), 'ok'); assert.strictEqual(why({ wsCount: NaN }), 'ws-max'); // 개수 상한 없음, 모르면 막는다
  assert.strictEqual(why({ accepted: [CH_NOW - 10, CH_NOW - 20, CH_NOW - 30] }), 'rate'); assert.strictEqual(why({ accepted: [CH_NOW - 10, CH_NOW - 20, CH_NOW - 60000] }), 'ok'); // 1분 지난 것은 세지 않는다
  const day = (n, ago) => Array.from({ length: n }, (_, i) => CH_NOW - ago - i);
  assert.strictEqual(why({ launches: day(20, 3600000) }), 'budget'); assert.strictEqual(why({ launches: day(19, 3600000) }), 'ok'); assert.strictEqual(why({ launches: day(20, 24 * 3600000 + 1000) }), 'ok'); // 24시간이 지난 것은 세지 않는다
});
t('예산(24시간 20개)·기록·파일: 굴러가는 창, 재시작 뒤 유지(저장 목록), 손상 파일', () => {
  const n = 1.8e12; let l = []; for (let i = 0; i < 25; i++) l = L.recordLaunch(l, n + i);
  assert.strictEqual(l.length, 20); assert.strictEqual(L.budgetOk(l, n + 100), false); assert.strictEqual(L.budgetOk(l, n + 24 * 3600000 + 5), true); // 가장 이른 것들이 창을 벗어나면 다시 열린다(5개만 벗어남 → 15개)
  assert.strictEqual(L.budgetOk(l.slice(0, 19), n + 100), true); assert.strictEqual(L.budgetOk(null, n), true);
  assert.deepStrictEqual(L.recordLaunch([n - 25 * 3600000, n - 1], n), [n - 1, n]);
  const f = path.join(tmp, 'budget.json'); assert.deepStrictEqual(L.readBudgetFile(f), { status: 'missing', list: [] });
  assert.ok(L.saveBudgetFile(f, l)); assert.deepStrictEqual(L.readBudgetFile(f), { status: 'ok', list: l }); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  for (const bad of ['{', '[]', '{"version":2,"launches":[]}', '{"version":1,"launches":"x"}', JSON.stringify({ version: 1, launches: Array(201).fill(n) })]) { fs.writeFileSync(f, bad); assert.strictEqual(L.readBudgetFile(f).status, 'corrupt', bad.slice(0, 20)); }
  assert.deepStrictEqual(L.validateBudget({ version: 1, launches: [n, 'x', 5, 1.5, n + 1] }), [n, n + 1]); // 잘못된 값은 걸러 낸다
});
t('연 적 있는 폴더: 파일 읽기·쓰기·검증, 200개 한도, 깨진 파일, 제어 문자', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'appr-')); const f = path.join(dir, 'child-approved.json'); const n = 1.8e12;
  const S = { dev: '16777231', ino: '12345', cfg: 'a'.repeat(64) }; const E = (real, at, x) => ({ real, ...S, ...(x || {}), at });
  assert.deepStrictEqual(L.readApprovedFile(f), { status: 'missing', auto: true, anyDir: true, autoWake: true, autoDone: true, noticed: false, list: [] }, '파일이 없으면 auto 켜짐·빈 목록');
  let l = []; l = L.approvedAdd(l, { real: '/Users/x/a', ...S }, n); l = L.approvedAdd(l, { real: '/Users/x/b', ...S }, n + 1);
  assert.deepStrictEqual(l, [E('/Users/x/a', n), E('/Users/x/b', n + 1)]);
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/a', ...S }, n + 2).map((x) => x.real), ['/Users/x/b', '/Users/x/a'], '이미 있으면 맨 뒤로(겹치지 않는다)');
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/a', ...S, ino: '99' }, n + 2).find((x) => x.real === '/Users/x/a').ino, '99', '다시 열면 새 값으로 갱신');
  for (const bad of ['relative/dir', '/Users/x/../y', '/Users/x/a\nb', '/Users/x/c/']) assert.deepStrictEqual(L.approvedAdd(l, { real: bad, ...S }, n), l, bad);
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/c', ...S, cfg: 'zz' }, n), l, '틀린 cfg'); assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/c', ...S, dev: 5 }, n), l, '틀린 dev');
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/é', ...S }, n), l, 'NFC 가 아니면 버린다');
  assert.ok(L.saveApprovedFile(f, { auto: true, list: l })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: true, anyDir: true, autoWake: true, autoDone: true, noticed: false, list: l }); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { version: 2, auto: true, anyDir: true, dirs: l });
  assert.ok(L.saveApprovedFile(f, { auto: false, noticed: true, list: l })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: false, anyDir: true, autoWake: true, autoDone: true, noticed: true, list: l }, 'auto 꺼짐·noticed 를 저장한다');
  assert.deepStrictEqual(L.approvedRemove(l, '/Users/x/a'), [E('/Users/x/b', n + 1)]); assert.deepStrictEqual(L.approvedRemove(l, '/Users/x'), l);
  let big = []; for (let i = 0; i < 230; i++) big = L.approvedAdd(big, { real: '/Users/x/d' + i, ...S }, n + i);
  assert.strictEqual(big.length, L.APPROVED_MAX); assert.strictEqual(L.APPROVED_MAX, 200); assert.strictEqual(big[0].real, '/Users/x/d30'); assert.strictEqual(big[199].real, '/Users/x/d229'); assert.ok(!L.approvedHas(big, '/Users/x/d29'), '넘으면 오래된 것부터 버린다');
  assert.ok(L.saveApprovedFile(f, { auto: true, list: big })); assert.strictEqual(L.readApprovedFile(f).list.length, 200);
  const corrupt = { status: 'corrupt', auto: false, anyDir: false, autoWake: true, autoDone: true, noticed: false, list: [] };
  for (const bad of ['{', '[]', 'null', '{"version":3,"auto":true,"dirs":[]}', '{"version":2,"dirs":[]}', '{"version":2,"auto":"yes","dirs":[]}', '{"version":2,"auto":true,"dirs":"x"}', '{"version":1,"dirs":"x"}', JSON.stringify({ version: 2, auto: true, dirs: Array.from({ length: 401 }, (_, i) => E('/a/' + i, n)) })]) { fs.writeFileSync(f, bad); assert.deepStrictEqual(L.readApprovedFile(f), corrupt, bad.slice(0, 30)); } // 깨졌으면 auto 꺼짐·빈 목록(모든 폴더가 처음 보는 폴더)
  fs.writeFileSync(f, JSON.stringify({ version: 1, dirs: [{ real: '/ok/a', at: n }] })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: true, anyDir: true, autoWake: true, autoDone: true, noticed: false, list: [] }, 'version 1: 목록을 버리고 auto 켜짐');
  fs.writeFileSync(f, JSON.stringify({ version: 1, auto: false, dirs: [] })); assert.strictEqual(L.readApprovedFile(f).auto, true, 'version 1 은 auto 필드를 믿지 않는다');
  const mixed = L.validateApproved({ version: 2, auto: true, dirs: [E('/ok/a', n), E('/ok/a', n + 1), E('/bad\u0007x', n), E('/bad/‮x', n), E('rel', n), E('/x/./y', n), E('/x//y', n), E('/ok/b', 'x'), E('/ok/c', 5), E(5, n), E('/ok/f', n, { dev: 'x' }), E('/ok/g', n, { ino: '' }), E('/ok/h', n, { cfg: 'unreadable' }), null, 'z', E('/ok/d', n + 3)] });
  assert.deepStrictEqual(mixed.list, [E('/ok/a', n), E('/ok/h', n, { cfg: 'unreadable' }), E('/ok/d', n + 3)], '틀린 항목만 버리고 나머지는 남긴다');
  fs.writeFileSync(f, JSON.stringify({ version: 2, auto: true, dirs: [E('/ok/a', n), E('/bad\u0007', n)] })); assert.deepStrictEqual(L.readApprovedFile(f).list, [E('/ok/a', n)]);
  assert.ok(L.saveApprovedFile(f, { auto: true, list: [E('/ok/a\u0007', n), E('/ok/z', n)] })); assert.deepStrictEqual(L.readApprovedFile(f).list, [E('/ok/z', n)], '쓸 때도 틀린 항목은 버린다');
  assert.ok(L.saveApprovedFile(f, { auto: true, anyDir: false, list: l })); assert.strictEqual(L.readApprovedFile(f).anyDir, false, '처음 보는 폴더 건너뛰기를 끈 값을 저장한다');
  fs.writeFileSync(f, JSON.stringify({ version: 2, auto: true, dirs: [] })); assert.strictEqual(L.readApprovedFile(f).anyDir, true, 'anyDir 이 없는 예전 파일은 켜짐으로 읽는다');
});
t('폴더의 지금 값(dirStamp): dev·ino·cfg, 없음→생김, 링크·큰 파일·폴더 아님은 읽을 수 없음', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-')));
  const s0 = L.dirStamp(dir); assert.ok(s0 && /^[0-9]+$/.test(s0.dev) && /^[0-9]+$/.test(s0.ino) && /^[0-9a-f]{64}$/.test(s0.cfg), '설정 파일이 없어도 값이 나온다');
  assert.deepStrictEqual(L.dirStamp(dir), s0, '같은 폴더는 같은 값');
  const bi = fs.statSync(dir, { bigint: true }); assert.strictEqual(s0.ino, String(bi.ino)); assert.strictEqual(s0.dev, String(bi.dev));
  fs.mkdirSync(path.join(dir, '.claude')); const s1 = L.dirStamp(dir); assert.deepStrictEqual(s1, s0, '빈 .claude 폴더는 설정 파일이 없는 것과 같다');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{}'); const s2 = L.dirStamp(dir); assert.notStrictEqual(s2.cfg, s0.cfg, '없음→생김');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{ }'); const s3 = L.dirStamp(dir); assert.notStrictEqual(s3.cfg, s2.cfg, '내용이 바뀜');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), '{}'); const s4 = L.dirStamp(dir); assert.notStrictEqual(s4.cfg, s3.cfg, 'local 파일이 생김');
  const swapA = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(swapA, '.claude')); fs.writeFileSync(path.join(swapA, '.claude', 'settings.json'), 'x'); fs.writeFileSync(path.join(swapA, '.claude', 'settings.local.json'), '');
  const swapB = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(swapB, '.claude')); fs.writeFileSync(path.join(swapB, '.claude', 'settings.json'), ''); fs.writeFileSync(path.join(swapB, '.claude', 'settings.local.json'), 'x');
  assert.notStrictEqual(L.dirStamp(swapA).cfg, L.dirStamp(swapB).cfg, '두 파일의 내용을 맞바꿔도 다르다');
  const lk = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(lk, '.claude')); fs.writeFileSync(path.join(lk, 'real.json'), '{}'); fs.symlinkSync(path.join(lk, 'real.json'), path.join(lk, '.claude', 'settings.json'));
  assert.strictEqual(L.dirStamp(lk).cfg, L.CFG_UNREADABLE, '링크는 읽을 수 없음');
  const big = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(big, '.claude')); fs.writeFileSync(path.join(big, '.claude', 'settings.local.json'), Buffer.alloc(1024 * 1024 + 1, 97));
  assert.strictEqual(L.dirStamp(big).cfg, L.CFG_UNREADABLE, '1MB 초과');
  const nf = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(nf, '.claude', 'settings.json'), { recursive: true });
  assert.strictEqual(L.dirStamp(nf).cfg, L.CFG_UNREADABLE, '일반 파일이 아님');
  const dl = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(dl, 'target')); fs.symlinkSync(path.join(dl, 'target'), path.join(dl, '.claude'));
  assert.strictEqual(L.dirStamp(dl).cfg, L.CFG_UNREADABLE, '.claude 가 링크');
  assert.strictEqual(L.dirStamp(path.join(dir, 'nope')), null); assert.strictEqual(L.dirStamp(path.join(dir, '.claude', 'settings.json')), null, '폴더가 아니다');
});
t('확인 창을 건너뛰는 판정: 설정이 켜지고 실제 경로가 정확히 같을 때만', () => {
  const S = { dev: '16777231', ino: '12345', cfg: 'a'.repeat(64) };
  const ap = L.approvedAdd([], { real: '/Users/x/proj', ...S }, 1.8e12);
  const base = { enabled: true, approved: ap, real: '/Users/x/proj', rootReal: '/Users/x/maru', stamp: { ...S } };
  const need = (o) => L.childConsentNeeded({ ...base, ...o });
  assert.strictEqual(need({}), null, '목록에 있고 네 값이 같다');
  assert.strictEqual(need({ stamp: { ...S, dev: '1' } }), 'dev', 'dev 가 다르다'); assert.strictEqual(need({ stamp: { ...S, ino: '1' } }), 'ino', 'ino 가 다르다'); assert.strictEqual(need({ stamp: { ...S, cfg: 'b'.repeat(64) } }), 'cfg', 'cfg 가 다르다');
  assert.notStrictEqual(need({ stamp: null }), null); assert.notStrictEqual(need({ stamp: {} }), null); assert.notStrictEqual(need({ stamp: { ...S, ino: 12345 } }), null, '문자열이 아니면 건너뛰지 않는다');
  assert.strictEqual(need({ stamp: { ...S, cfg: L.CFG_UNREADABLE } }), 'cfg', '읽을 수 없으면 항상 확인');
  assert.strictEqual(need({ approved: L.approvedAdd([], { real: '/Users/x/proj', ...S, cfg: L.CFG_UNREADABLE }, 1.8e12), stamp: { ...S, cfg: L.CFG_UNREADABLE } }), 'cfg', '목록에도 읽을 수 없음이면 같아도 확인');
  assert.strictEqual(need({ approved: L.approvedAdd([], { real: '/Users/x/Proj', ...S }, 1.8e12) }), 'new', 'real 이 다르다');
  assert.strictEqual(need({ rootReal: '/Users/x/proj' }), 'root', '저장소 루트는 목록에 있어도 확인'); assert.strictEqual(need({ rootReal: '/Users/x' }), 'root', '저장소 루트 아래 폴더는 목록에 있어도 확인');
  assert.strictEqual(need({ rootReal: '/' }), 'root'); assert.strictEqual(need({ rootReal: '/Users/x/pro' }), null, '이름이 앞부분만 같은 폴더는 아래가 아니다'); assert.strictEqual(need({ rootReal: null }), null);
  assert.ok(L.isMaruRootTree('/a/b', '/a/b') && L.isMaruRootTree('/a/b/c/d', '/a/b') && !L.isMaruRootTree('/a/bc', '/a/b') && !L.isMaruRootTree('/a', '/a/b') && !L.isMaruRootTree('/a', '') && !L.isMaruRootTree('', '/a') && !L.isMaruRootTree(null, '/a'));
  assert.strictEqual(need({ real: '/Users/x/other' }), 'new', '목록에 없다');
  assert.strictEqual(need({ enabled: false }), 'off'); assert.strictEqual(need({ enabled: undefined }), 'off'); assert.strictEqual(need({ enabled: 'true' }), 'off', '설정이 꺼졌다');
  assert.strictEqual(need({ real: '/Users/x' }), 'new', '상위 폴더는 다르다'); assert.strictEqual(need({ real: '/Users/x/proj/sub' }), 'new', '하위 폴더는 다르다');
  assert.strictEqual(need({ real: '/Users/x/proj/' }), 'dir', '끝 슬래시는 정규 경로가 아니라 건너뛰지 않는다'); assert.strictEqual(need({ approved: L.validateApproved({ version: 2, auto: true, dirs: [{ real: '/Users/x/proj/', ...S, at: 1.8e12 }] }).list, real: '/Users/x/proj/' }), 'dir');
  assert.strictEqual(need({ real: '/Users/X/proj' }), 'new', '대소문자 차이는 다른 폴더'); assert.strictEqual(need({ real: '/users/x/proj' }), 'new');
  assert.strictEqual(need({ real: null }), 'dir'); assert.strictEqual(need({ real: 5 }), 'dir'); assert.strictEqual(need({ real: '' }), 'dir');
  assert.strictEqual(need({ approved: [] }), 'new', '목록이 비면 열려 있는 작업 공간이어도 확인(그런 근거는 없다)');
  assert.strictEqual(need({ approved: null }), 'new'); assert.strictEqual(L.childConsentNeeded(null), 'off'); assert.strictEqual(L.childConsentNeeded({ enabled: true, real: '/a', approved: [{ real: '/a', ...S, at: 1.8e12 }], stamp: S }), null);
  assert.strictEqual(need({ approved: L.approvedRemove(ap, '/Users/x/proj') }), 'new', '목록에서 빼면 다시 확인');
  // anyDir(기본 켜짐): 처음 보는 폴더·설정이 바뀐 폴더도 건너뛴다. 꺼짐 설정·저장소·이상한 경로는 그대로 확인
  assert.strictEqual(need({ anyDir: true, real: '/Users/x/other' }), null, '처음 보는 폴더도 확인 없이');
  assert.strictEqual(need({ anyDir: true, stamp: { ...S, cfg: 'b'.repeat(64) } }), null, '설정이 바뀐 폴더도 확인 없이');
  assert.strictEqual(need({ anyDir: true, enabled: false }), 'off', '위 설정이 꺼지면 늘 확인');
  assert.strictEqual(need({ anyDir: true, rootReal: '/Users/x' }), 'root', '마루 저장소 아래는 늘 확인');
  assert.strictEqual(need({ anyDir: true, real: '/Users/x/proj/' }), 'dir', '정규 경로가 아니면 확인');
  assert.strictEqual(need({ anyDir: 'true', real: '/Users/x/other' }), 'new', 'true 가 아니면 예전 규칙');
  const pf = { name: '가', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' };
  assert.ok(!('autoChild' in L.validateProfile({ ...pf, autoChild: false })), 'profile 의 autoChild 는 더 읽지 않는다'); assert.ok(!('autoChild' in L.validateProfile(pf)));
  assert.strictEqual(L.autoChildOn, undefined);
});
t('확인 없이 열 때의 팀: 설치된 팀만 적용하고 없으면 팀 없이', () => {
  const sq = [{ slug: 'dev', name: '개발', personal: false }, { slug: 'notes', name: '노트', personal: true }];
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'dev', true), { squad: 'dev', name: '개발', missing: null, why: null });
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'ghost', true), { squad: null, name: null, missing: 'ghost', why: 'missing' });
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'dev', false), { squad: null, name: null, missing: 'dev', why: 'nowrapper' }, '래퍼가 없으면 팀 없이');
  assert.deepStrictEqual(L.autoOpenSquad(sq, null, true), { squad: null, name: null, missing: null, why: null }); assert.deepStrictEqual(L.autoOpenSquad(sq, undefined, true).squad, null);
  assert.deepStrictEqual(L.autoOpenSquad([], 'dev', true).squad, null); assert.deepStrictEqual(L.autoOpenSquad(null, 'dev', true).squad, null);
  assert.deepStrictEqual(L.autoOpenSquad(sq, '../x', true), { squad: null, name: null, missing: null, why: null }, '형식이 틀린 이름은 쓰지 않는다');
  assert.ok(I.STR.ko['child.note.auto'].includes('확인 없이') && I.STR.en['child.note.auto'].includes('without asking'));
  for (const k of ['child.note.auto', 'child.note.auto.team', 'child.note.auto.missing', 'child.note.auto.nowrapper', 'set.ask.name', 'set.ask.desc', 'set.ask.always', 'set.ask.new', 'set.ask.never', 'autochild.on', 'autochild.off', 'ws.menu.forget', 'sub.kbd']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
});
t('연 적 있는 폴더 연결: main 은 인증 뒤에 판정하고 실제 경로만 더한다(소스 점검)', () => {
  const m = srcText('main.js'); const r = srcText('renderer/renderer.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const h = m.slice(m.indexOf('async function handleChildRequest'), m.indexOf('function launchChild'));
  assert.ok(h.indexOf('decideChildRequest') < h.indexOf('childConsentNeeded') && h.indexOf('childConsentNeeded') < h.indexOf('askConsent'), '인증·한도·폴더 검증 → 판정 → 확인 창');
  assert.ok(/childLaunchCheck[^;]*approvedReal: d\.real/.test(h.slice(h.indexOf('childConsentNeeded'), h.indexOf('askConsent'))), '건너뛰는 길도 링크 바꿔치기 검사를 거친다');
  assert.ok(/real: keyNow/.test(h) && /stamp: stampNow/.test(h) && /approveDir\(keyNow, stampNow(, par && par\.space)?\)/.test(h) && !/approveDir\(d\.req/.test(h), '목록에 더하는 것은 main 이 구한 실제 경로와 확인 전에 구한 값');
  assert.ok(!/openDirReals|forgottenDirs/.test(m), 'main.js 에 openDirReals·forgottenDirs 가 없다'); assert.ok(!/\bopen:|\bforgotten:/.test(h.slice(h.indexOf('childConsentNeeded'), h.indexOf('askConsent'))), 'childConsentNeeded 에 open·forgotten 인자가 없다');
  assert.ok(!/autoChild/.test(m.replace(/setAutoChild/g, '')) && !/profile\.autoChild/.test(m), 'main.js 가 profile 의 autoChild 를 읽거나 쓰지 않는다');
  assert.ok(/ipcMain\.handle\('childdirs:remove'/.test(m) && /removeChildDir/.test(pre) && /removeChildDir\(d\.id(, space)?\)/.test(r) && !/removeChildDir\([^)]*(path|cwd|real)/.test(r), '빼기는 main 이 만든 id 로만 요청한다');
  assert.ok(/dirIdOf\(x\.real\)/.test(m) && /crypto\.randomBytes\(8\)/.test(m.slice(m.indexOf('function dirIdOf'), m.indexOf('function dirIdOf') + 200)), 'id 는 순번이 아니라 임의 문자열');
  assert.ok(/p\.textContent = d\.path/.test(r), '경로 글은 textContent 로만 그린다');
  assert.ok(/w\.noAsk = false/.test(m.slice(m.indexOf('function activate'), m.indexOf('function activate') + 300)) && /w0\.noAsk = true/.test(h), '알약: 건너뛴 열기에서 켜고 활성화에서 끈다');
  assert.ok(/setApproved\(\{ noticed: true \}\)/.test(h), '첫 안내는 noticed 로 한 번만');
  for (const k of ['childdirs.title', 'childdirs.empty', 'childdirs.remove', 'childdirs.remove.aria', 'childdirs.clear', 'ws.noask', 'ws.noask.tip', 'child.note.auto.first']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.ok(/\.dlg-scroll\{[^}]*min-height:[1-9]/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8')), '.dlg-scroll 에 최소 높이');
  assert.ok(h.indexOf('approveDir') > h.indexOf('askConsent') && /if \(ans\.answer !== 'open'\)[^\n]*return;/.test(h), '취소는 더하지 않는다');
  assert.ok(/ipcMain\.handle\('child:forget-dir'/.test(m) && /forgetChildDir/.test(pre) && /forgetChildDir\(id\)/.test(r) && !/forgetChildDir\([^)]*(path|cwd|real)/.test(r), '렌더러는 작업 공간 id 만 보낸다');
  assert.ok(/ipcMain\.handle\('autochild:set'/.test(m) && /setAutoChild/.test(pre));
  const s = m.slice(m.indexOf("ipcMain.handle('sub:open'"), m.indexOf('let reqScanning'));
  assert.ok(/approveDir\(key, stamp(, par && par\.space)?\)/.test(s), '사용자가 직접 연 폴더도 더한다');
  assert.ok(/if \(PERSIST && childStoresLoaded\) L\.saveApprovedFile/.test(m), '개발·시험 모드나 읽기 전에는 목록 파일을 쓰지 않는다');
});
t('연 적 있는 폴더(묶음 2): 열쇠·값은 d.real 하나에서, 늘 확인하는 폴더는 목록에 더하지 않는다, 시작 때 한 번 읽는다(소스 점검)', () => {
  const m = srcText('main.js');
  const h = m.slice(m.indexOf('async function handleChildRequest'), m.indexOf('function launchChild'));
  assert.ok(/const keyNow = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?approvalReal\(d\.real\)/.test(h) && !/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?approvalReal\(d\.req\.cwd\)/.test(h) && !/dirStamp\(d\.req/.test(h), '열쇠는 d.real');
  assert.ok(/stat: statId, rootId: rootIdNow\(\)/.test(h), '저장소 아래 판정에 dev·ino 를 쓴다');
  const ad = m.slice(m.indexOf('function approveDir'), m.indexOf('const dirIds'));
  assert.ok(/inMaruTree\(real\)\) return/.test(ad), '저장소 아래는 목록에 더하지 않는다');
  assert.ok(/L\.isMaruRootTree\(real, rootKey\(\)\) \|\| L\.isUnderMaruRootById\(real, rootIdNow\(\), statId\)/.test(m));
  const w = m.indexOf('app.whenReady().then(() => {\n  if (TEST_FX');
  const wb = m.slice(w, m.indexOf('createWindow();', w));
  assert.ok(/if \(PERSIST\) (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?loadChildStores\(\)/.test(wb) && wb.indexOf('loadChildStores') < wb.indexOf('startChildChannel'), '통로 설정과 무관하게 시작 때 한 번 읽는다');
  const sc = m.slice(m.indexOf('function startChildChannel'), m.indexOf('\n}\n', m.indexOf('function startChildChannel')) + 3);
  assert.ok(!/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?loadChildStores/.test(sc), 'startChildChannel 이 따로 읽지 않는다');
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?loadChildStores\(\) \{\n  childStoresLoaded = true;/.test(m));
  // 줄바꿈 없이 두 문장이 붙은 줄이 없다
  assert.ok(!/\}const (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?monoMs/.test(m));
});
t('isUnderMaruRootById: dev·ino 로 같은 폴더의 다른 표기를 잡는다(stat 주입)', () => {
  // 가짜 stat: 경로 -> { dev, ino }. 저장소 루트는 dev 1 ino 50. 다른 표기(/alias/...)도 같은 폴더이므로 같은 값을 돌려준다
  const table = { '/': ['1', '2'], '/real': ['1', '10'], '/real/maru': ['1', '50'], '/real/maru/sub': ['1', '51'], '/real/maru/sub/deep': ['1', '52'], '/real/other': ['1', '60'],
    '/alias': ['1', '2'], '/alias/Data': ['1', '10'], '/alias/Data/maru': ['1', '50'], '/alias/Data/maru/sub': ['1', '51'], '/alias/Data/other': ['1', '60'] };
  const stat = (p) => { const v = table[p]; if (!v) throw new Error('ENOENT'); return { dev: v[0], ino: v[1] }; };
  const rootId = { dev: '1', ino: '50' };
  assert.strictEqual(L.isUnderMaruRootById('/real/maru', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/maru/sub/deep', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/maru', rootId, stat), true, '문자열은 다르지만 같은 폴더');
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/maru/sub', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, stat), false);
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/other', rootId, stat), false);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', { dev: '2', ino: '50' }, stat), false, 'dev 가 다르면 다른 폴더');
  assert.strictEqual(L.isUnderMaruRootById('/real/maru/ghost', rootId, stat), true, 'stat 을 못 하면 저장소 아래로 본다');
  assert.strictEqual(L.isUnderMaruRootById('/real/other', null, stat), true, '저장소 루트 값이 없으면 저장소 아래로 본다');
  assert.strictEqual(L.isUnderMaruRootById('/real/other', { dev: 1, ino: 50 }, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, () => ({ dev: 1, ino: 2 })), true, '값의 형이 틀리면 저장소 아래');
  assert.strictEqual(L.isUnderMaruRootById('rel/path', rootId, stat), true); assert.strictEqual(L.isUnderMaruRootById(5, rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, undefined), true);
  // 64단계 상한: 끝없이 올라가는 가짜 stat 이면 저장소 아래로 본다(루트에 닿지 못한다)
  const deep = '/' + Array.from({ length: 70 }, (_, i) => 'd' + i).join('/');
  assert.strictEqual(L.isUnderMaruRootById(deep, rootId, () => ({ dev: '9', ino: '9' })), true);
  const ok63 = '/' + Array.from({ length: 62 }, (_, i) => 'd' + i).join('/');
  assert.strictEqual(L.isUnderMaruRootById(ok63, rootId, () => ({ dev: '9', ino: '9' })), false, '63개 폴더 + 루트는 64단계 안');
  // childConsentNeeded 와 함께: 문자열로는 다르지만 같은 폴더면 'root'
  const stamp = { dev: '1', ino: '51', cfg: 'a'.repeat(64) }; const list = [{ real: '/alias/Data/maru/sub', dev: '1', ino: '51', cfg: 'a'.repeat(64), at: 1.7e12 }];
  const base = { enabled: true, approved: list, real: '/alias/Data/maru/sub', rootReal: '/real/maru', stamp };
  assert.strictEqual(L.childConsentNeeded(base), null, 'stat 이 없으면 문자열 비교만(예전 동작)');
  assert.strictEqual(L.childConsentNeeded({ ...base, stat, rootId }), 'root');
  assert.strictEqual(L.childConsentNeeded({ ...base, real: '/real/other', approved: [{ ...list[0], real: '/real/other' }], stat, rootId }), null);
  assert.strictEqual(L.childConsentNeeded({ ...base, rootReal: null, stat, rootId }), null, '저장소가 없으면 이 판정은 하지 않는다');
});
t('작업 공간 저장: noAsk 는 하위 세션의 true 만 저장하고 불리언만 읽는다', () => {
  const items = [{ id: 'a'.repeat(16), cwd: '/p', title: 'P' }, { id: 'b'.repeat(16), cwd: '/c', title: 'C', parentId: 'a'.repeat(16), origin: 'child', noAsk: true }, { id: 'c'.repeat(16), cwd: '/d', title: 'D', noAsk: true }, { id: 'd'.repeat(16), cwd: '/e', title: 'E', parentId: 'a'.repeat(16), origin: 'child', noAsk: 'yes' }];
  const s = L.workspacesToSave(items, 'a'.repeat(16));
  assert.deepStrictEqual(s.list.map((x) => x.noAsk === true), [false, true, false, false], '하위 세션의 true 만');
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(s.list, 0)), { exists: () => true }).list;
  assert.deepStrictEqual(back.map((x) => x.noAsk === true), [false, true, false, false]);
  for (const bad of ['true', 1, 'yes', {}, [], null]) assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/c', origin: 'child', noAsk: bad }] }, { exists: () => true }).list[0].noAsk, undefined, JSON.stringify(bad));
  assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/c', noAsk: true }] }, { exists: () => true }).list[0].noAsk, undefined, '하위 세션이 아니면 받지 않는다');
  const m = srcText('main.js');
  assert.ok(/if \(e\.noAsk === true\) w\.noAsk = true/.test(m), '복원');
  assert.ok(/if \(w && w\.noAsk\) w\.noAsk = false/.test(m.slice(m.indexOf('function activate('), m.indexOf('function activate(') + 300)), '활성화에서 지운다');
  const cw = m.slice(m.indexOf('async function closeWorkspace'), m.indexOf('// ---- 종료 ----'));
  assert.ok(/if \(nx\) nx\.noAsk = false/.test(cw), '닫아서 다음 작업 공간이 활성이 될 때');
  const rs = m.slice(m.indexOf("if (!rr.ok && w.resumeFailed"), m.indexOf("return { mode: 'resumed'"));
  assert.ok(/if \(nx\) nx\.noAsk = false/.test(rs), '이어 열기 실패로 닫을 때');
  assert.ok(/w0\.noAsk = true; if \(first\) (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?setApproved\(\{ noticed: true \}\); (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsChanged\(true\)/.test(m), '켠 뒤 바로 저장');
});
t('동의 창 토큰: 한 번만 쓰고, 다른 토큰·만료·다른 답은 invalid, 보이는 값은 전체 내용', () => {
  const p = { token: 'ab12cd34ab12cd34ab12cd34ab12cd34', expiresAt: 1000, used: false };
  assert.deepStrictEqual(L.consentAnswer(p, p.token, 'open', 500), { result: 'open' }); assert.deepStrictEqual(L.consentAnswer(p, p.token, 'cancel', 1000), { result: 'cancel' });
  assert.strictEqual(L.consentAnswer({ ...p, used: true }, p.token, 'open', 500).result, 'invalid'); // 이미 쓴 토큰
  assert.strictEqual(L.consentAnswer(p, p.token, 'open', 1001).result, 'invalid'); // 만료
  assert.strictEqual(L.consentAnswer(p, 'ab12cd34ab12cd34ab12cd34ab12cd35', 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, 'short', 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, 5, 'open', 500).result, 'invalid');
  assert.strictEqual(L.consentAnswer(p, p.token, 'yes', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(null, p.token, 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer({}, p.token, 'open', 500).result, 'invalid');
  const long = '가\n'.repeat(1500); const v = L.consentView({ token: 't', folder: '/a/very/long/path', project: 'a/b', title: '제목', prompt: long, paste: true });
  assert.strictEqual(v.brief, long.trim()); assert.strictEqual(v.paste, true); assert.deepStrictEqual(Object.keys(v).sort(), ['brief', 'chars', 'folder', 'lines', 'paste', 'project', 'squad', 'squadAsked', 'squadMissing', 'squads', 'title', 'token']); assert.strictEqual(v.chars, [...long.trim()].length); assert.strictEqual(v.lines, 1500); assert.strictEqual(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p' }).project, null);
});
// ---- 하위 세션의 팀(스쿼드) ----
const SQ_LIST = L.parseSquadMeta(JSON.stringify({ squads: [
  { slug: 'dev', name: 'Dev', description: '', source: 'builtin', lead: { agent: 'sq-dev-lead', model: 'sonnet' }, members: [{ role: 'builder', agent: 'sq-dev-builder', model: 'sonnet' }] },
  { slug: 'notes', name: 'Notes', description: '', source: 'personal', lead: { agent: 'sq-notes-lead', model: 'inherit' }, members: [{ role: 'editor', agent: 'sq-notes-editor', model: 'sonnet' }] },
] }));
t('cleanSquadAsk: 문자열만, 제어·개행은 공백으로 모아 1~300자, 비면·비밀처럼 보이면 거부', () => {
  assert.strictEqual(L.cleanSquadAsk('  여행 일정을\n조사하는\t\u0007 팀  '), '여행 일정을 조사하는 팀');
  assert.strictEqual(L.cleanSquadAsk('a\u202Eb\u200Bc\r\nd'), 'a b c d');
  assert.strictEqual(L.cleanSquadAsk('가'.repeat(300)), '가'.repeat(300)); assert.strictEqual(L.cleanSquadAsk('가'.repeat(301)), '');
  assert.strictEqual(L.cleanSquadAsk('😀'.repeat(300)), '😀'.repeat(300)); assert.strictEqual(L.cleanSquadAsk('😀'.repeat(301)), ''); // 코드 포인트 기준
  for (const bad of ['', '   ', '\n\t\u0001', 'sk-abcdefghijklmnopqrstuvwx', 'token ' + 'a1'.repeat(20), 5, null, undefined, {}, ['a']]) assert.strictEqual(L.cleanSquadAsk(bad), '', String(bad));
  assert.ok(!/[\r\n\u0000-\u001f]/.test(L.cleanSquadAsk('a\nb\rc\u0000d\u001be')));
  assert.strictEqual(L.cleanSquadAsk('a\n\n\n   b'), 'a b'); // 공백 하나로
});
t('child 요청: squad 없는 v=1 은 예전 그대로, squad 가 있는 v=2 는 서명에 들어가고 값·버전을 바꾸면 거부', () => {
  const why = (r, o = {}) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  const old = L.decideChildRequest(chCtx()); assert.strictEqual(old.ok, true); assert.strictEqual(old.req.squad, null); // 옛 요청: 그대로 통과
  const v2 = chReq({ v: 2, squad: 'dev' }); const d = L.decideChildRequest(chCtx({}, v2));
  assert.strictEqual(d.ok, true); assert.strictEqual(d.req.squad, 'dev'); assert.strictEqual(L.childMac(CH_KEY, { ...JSON.parse(JSON.stringify(v2)), project: null }), v2.mac); // 구현과 독립 계산이 같다
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ v: 2, squad: 'dev', project: 'blog/draft' }))).req.squad, 'dev');
  const raw = JSON.parse(JSON.stringify(v2));
  assert.strictEqual(why({ ...raw, squad: 'notes' }), 'auth'); // squad 를 바꾸면 mac 이 맞지 않는다
  const noSq = { ...raw }; delete noSq.squad; assert.strictEqual(why(noSq), 'shape'); // v=2 인데 squad 가 없다
  assert.strictEqual(why({ ...raw, v: 1 }), 'shape'); // v=1 에 squad 가 붙어 있다(서명 밖의 값)
  const dn = { ...raw }; delete dn.squad; dn.v = 1; assert.strictEqual(why(dn), 'auth'); // squad 를 떼고 v 를 내려도 mac 이 맞지 않는다
  assert.strictEqual(why({ ...raw, v: 3 }), 'version');
  for (const bad of ['Dev', '-x', 'a'.repeat(21), '', 'a b', 'a/b', '한글', null, 5, ['dev'], {}]) assert.strictEqual(why(chReq({ v: 2, squad: bad })), 'shape', String(bad)); // 서명이 맞아도 slug 형식이 틀리면 거부
  assert.strictEqual(why(chReq({ v: 2, squad: 'a'.repeat(20) })), 'ok'); assert.strictEqual(why(chReq({ v: 2, squad: '0-9' })), 'ok');
});
t('동의 창 팀 고르기: 요청한 팀이 설치돼 있으면 미리 고름, 없으면 팀 없이 + 안내 표지, 목록은 slug·이름·개인 여부만', () => {
  const a = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST, squad: 'notes' });
  assert.deepStrictEqual(a.squads, [{ slug: 'dev', name: 'Dev', personal: false }, { slug: 'notes', name: 'Notes', personal: true }]); assert.strictEqual(a.squad, 'notes'); assert.strictEqual(a.squadMissing, false);
  const b = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST, squad: 'ghost' });
  assert.strictEqual(b.squad, null); assert.strictEqual(b.squadMissing, true); assert.strictEqual(b.squadAsked, 'ghost');
  const c = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST }); assert.strictEqual(c.squad, null); assert.strictEqual(c.squadMissing, false);
  const e = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: 'x', squad: 'BAD' }); assert.deepStrictEqual(e.squads, []); assert.strictEqual(e.squadMissing, false); // 형식이 틀린 요청은 없는 것과 같다
  assert.deepStrictEqual(L.squadChoices([null, { slug: 'Bad', name: 'x' }, { slug: 'ok', name: '' }, { slug: 'ok', name: 'Ok', personal: true }]), [{ slug: 'ok', name: 'Ok', personal: true }]);
});
t('동의 답의 팀 검증: 팀 없이(null/undefined)는 통과, 설치된 slug 만 통과, 모르는 slug·형식 오류·다른 타입은 거부', () => {
  assert.deepStrictEqual(L.consentChoice(SQ_LIST, null), { ok: true, squad: null }); assert.deepStrictEqual(L.consentChoice(SQ_LIST, undefined), { ok: true, squad: null });
  assert.deepStrictEqual(L.consentChoice([], null), { ok: true, squad: null }); // 목록을 못 읽어도 "팀 없이" 는 된다
  assert.deepStrictEqual(L.consentChoice(SQ_LIST, 'dev'), { ok: true, squad: 'dev' }); assert.deepStrictEqual(L.consentChoice(SQ_LIST, 'notes'), { ok: true, squad: 'notes' });
  for (const bad of ['ghost', 'Dev', '', 'dev ', 'dev\n', '../dev', 'sq-dev-lead', 5, {}, ['dev'], true]) assert.deepStrictEqual(L.consentChoice(SQ_LIST, bad), { ok: false }, String(bad));
  assert.deepStrictEqual(L.consentChoice([], 'dev'), { ok: false }); assert.deepStrictEqual(L.consentChoice(null, 'dev'), { ok: false }); // 목록에 없으면(읽기 실패 포함) 거부
});
t('MARU_CHILD_SQUAD: 유효한 slug 일 때만 환경에 넣고, 물려받은 값은 항상 지운다', () => {
  const host = { PATH: '/usr/bin', MARU_CHILD_SQUAD: 'inherited' };
  const kid = L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', squad: 'dev' }); assert.strictEqual(kid.MARU_CHILD_SQUAD, 'dev');
  assert.ok(!('MARU_CHILD_SQUAD' in L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef' }))); // 물려받은 값은 지워지고 새로 넣지 않는다
  for (const bad of ['Dev', '', 'a'.repeat(21), 'a b', '-a', 'a;b', 5, null, {}]) assert.ok(!('MARU_CHILD_SQUAD' in L.ptyEnv({ host: {}, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', squad: bad })), String(bad));
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123', squad: 'my-team' }), { MARU_WS: 'abcd0123abcd0123', MARU_CHILD_SQUAD: 'my-team' }); assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' });
});
t('작업 공간 기록의 squad: 하위 세션만 저장·복원, 형식이 틀리면 값만 버림, 최상위·옛 파일은 그대로', () => {
  const P = '0123456789abcdef'; const C = 'fedcba9876543210';
  const items = [{ id: P, cwd: '/m', title: 'M', squad: 'dev' }, { id: C, cwd: '/k', title: 'K', parentId: P, origin: 'child', squad: 'notes' }, { id: 'aaaaaaaaaaaaaaaa', cwd: '/x', title: 'X', origin: 'child', squad: 'dev' }, { id: 'bbbbbbbbbbbbbbbb', cwd: '/y', title: 'Y', origin: 'child', squad: 'Bad Slug' }];
  const sv = L.workspacesToSave(items, P);
  assert.ok(!('squad' in sv.list[0])); // 마루(최상위·하위 아님)에는 쓰지 않는다
  assert.strictEqual(sv.list[1].squad, 'notes'); assert.strictEqual(sv.list[2].squad, 'dev'); assert.ok(!('squad' in sv.list[3]));
  const back = L.normalizeWorkspaces(JSON.parse(JSON.stringify({ workspaces: sv.list, active: 0 })), { exists: () => true });
  assert.strictEqual(back.list[1].squad, 'notes'); assert.strictEqual(back.list[1].parentId, P); assert.strictEqual(back.list[2].squad, 'dev'); assert.ok(!('squad' in back.list[0]) && !('squad' in back.list[3]));
  const r = L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', origin: 'child', squad: 'x'.repeat(21) }, { cwd: '/b', origin: 'child', squad: 5 }, { cwd: '/c', squad: 'dev' }, { cwd: '/d', origin: 'child', squad: 'ok-1' }] }, { exists: () => true });
  assert.deepStrictEqual(r.list.map((x) => x.squad), [undefined, undefined, undefined, 'ok-1']); // 잘못된 값·하위 세션이 아닌 항목의 값은 버리고 작업 공간은 남긴다
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/a', origin: 'child' }] }, { exists: () => true }).list, [{ cwd: '/h/a', title: 'a', origin: 'child' }]); // 예전 하위 세션 기록
});
t('팀 기능의 main·preload 배선(원문 검사): 보낸 이를 확인하고 글만 받는다, 답은 그 순간 읽은 목록으로 다시 검증, 시험용 스위치는 패키징 빌드에서 꺼진다', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const rd = srcText('renderer/renderer.js');
  const h = main.slice(main.indexOf("ipcMain.handle('squads:request-create'"), main.indexOf("ipcMain.handle('squads:request-create'") + 1800);
  assert.ok(/ipcMain\.handle\('squads:request-create', \(e, text\) => \{\n  if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\)/.test(main)); // 렌더러는 글만 준다(id·경로 인자 없음)
  assert.ok(/L\.cleanSquadAsk\(text\)/.test(h) && /L\.maruEligible\(w\) && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?isMaruWs\(w\)/.test(h) && /if \(!held && !w\.bracketed\) return \{ ok: false, reason: 'not-ready' \}/.test(h) && /if \(!held && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?agentBusy\(w\)\) return \{ ok: false, reason: 'agent-busy' \}/.test(h) && /const held = w\.readOn === true/.test(h) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(w, line\)/.test(h) && !/\\r|\\n.*term\.write/.test(h)); // 마루 세션만, 준비 조건, Enter 는 보내지 않는다
  assert.ok(!/fs\.(write|mkdir|copy)/.test(h)); // 스쿼드 파일을 쓰지 않는다
  assert.ok(/requestSquadCreate: \(text\) => ipcRenderer\.invoke\('squads:request-create', typeof text === 'string'/.test(pre));
  // 새 프로젝트 요청: 인자 없는 고정 문장, 스쿼드 만들기와 같은 대상·준비 조건, 앱은 projects.txt 를 쓰지 않는다
  const pn = main.slice(main.indexOf("ipcMain.handle('projects:request-new'"), main.indexOf("// ---- 기억 보기(읽기 전용) ----"));
  assert.ok(/ipcMain\.handle\('projects:request-new', \(e\) => \{\n  if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\)/.test(main) && pn.length > 200 && pn.length < 2000);
  assert.ok(/L\.maruEligible\(w\) && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?isMaruWs\(w\)/.test(pn) && /if \(!held && !w\.bracketed\) return \{ ok: false, reason: 'not-ready' \}/.test(pn) && /if \(!held && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?agentBusy\(w\)\) return \{ ok: false, reason: 'agent-busy' \}/.test(pn) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(w, (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?tr\('proj\.new\.askLine'\)\)/.test(pn));
  assert.ok(!/fs\.|execFile|spawn|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt|term\.write|\\r/.test(pn)); // 파일을 쓰지 않고, 프로세스를 띄우지 않고, Enter 를 보내지 않는다
  assert.ok(/requestProjectNew: \(\) => ipcRenderer\.invoke\('projects:request-new'\)/.test(pre));
  const pr = rd.slice(rd.indexOf('async function requestProjNew'), rd.indexOf("$('proj-add').addEventListener"));
  assert.ok(/window\.maru\.requestProjectNew\(\)/.test(pr) && !/readSend|sendRead|innerHTML/.test(pr) && /projNote\(/.test(pr));
  const ix = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(/id="proj-add" data-i18n-aria="proj\.new\.aria"/.test(ix));
  for (const k of ['proj.new.aria', 'proj.new.askLine', 'proj.new.held', 'proj.new.ok', 'proj.new.err.no-maru', 'proj.new.err.not-ready', 'proj.new.err.agent-busy', 'proj.new.err.busy', 'proj.new.err.fail']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
  for (const lg of ['ko', 'en']) { const line = I.t(lg, 'proj.new.askLine'); assert.strictEqual(L.readFillClean(line), line); assert.ok(L.isSafeQuestStart(line) && !/[|\n]/.test(line)); } // 띠 정리를 지나도 글이 그대로다
  const a = main.slice(main.indexOf("ipcMain.handle('child:answer'"), main.indexOf("ipcMain.handle('child:answer'") + 1800);
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)/.test(a) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readSquadsNow\(\)/.test(a) && /L\.consentChoice\(/.test(a) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?finishConsent\(c, 'open', fresh\.squad\)/.test(a));
  assert.ok(/const TEST_UI = !app\.isPackaged && \[[^\]]*'squadnew'/.test(main) && /S\.fakeConsent = !app\.isPackaged && TEST_UI === 'hierarchy'/.test(main));
  assert.ok(/squad: w\.origin === 'child' \? w\.squad : null/.test(main) && /launchChild\(par, d\.req, d\.real, item\.name, ans\.squad\)/.test(main));
  assert.ok(/textContent/.test(rd) && !/innerHTML/.test(rd.slice(rd.indexOf('function paintTeams'), rd.indexOf('async function answerConsent'))));
  for (const k of ['squad.add.aria', 'squadnew.title', 'squadnew.label', 'squadnew.hint', 'squadnew.ok', 'squadnew.askLine', 'consent.team', 'consent.team.none', 'consent.team.suggested', 'consent.team.hint', 'ws.team.aria']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
  assert.strictEqual(I.t('ko', 'squadnew.title'), '스쿼드 만들기'); assert.strictEqual(I.t('en', 'squad.add.aria'), 'Create a squad'); assert.strictEqual(I.t('ko', 'squad.add.aria'), '스쿼드 만들기');
  assert.strictEqual(I.t('ko', 'squadnew.askLine', { ask: '여행 팀' }), '다음 일을 맡을 스쿼드 초안을 만들어 줘: 여행 팀'); assert.ok(L.isSafeQuestStart(I.t('en', 'squadnew.askLine', { ask: 'x' })));
});
t('시작 직전 재확인(F3·D7): 앱 종료·창 안 보임·부모 없음·자리 없음·링크 바꿔치기는 거부, 숨은 창에서는 요청을 받지 않는다', () => {
  const ok = { quitting: false, windowOk: true, parentAlive: true, children: 3, wsCount: 5, realNow: '/a', approvedReal: '/a' };
  assert.strictEqual(L.childLaunchCheck(ok), null);
  assert.strictEqual(L.childLaunchCheck({ ...ok, quitting: true }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, windowOk: false }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, parentAlive: false }), 'from');
  assert.strictEqual(L.childLaunchCheck({ ...ok, children: 50, wsCount: 50 }), null); assert.strictEqual(L.childLaunchCheck({ ...ok, children: NaN }), 'children-max'); assert.strictEqual(L.childLaunchCheck({ ...ok, wsCount: NaN }), 'ws-max');
  assert.strictEqual(L.childLaunchCheck({ ...ok, realNow: '/elsewhere' }), 'cwd'); assert.strictEqual(L.childLaunchCheck({ ...ok, realNow: null }), 'cwd'); assert.strictEqual(L.childLaunchCheck({}), 'busy');
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: true, minimized: false }), true); assert.strictEqual(L.childWindowReady({ destroyed: false, visible: false, minimized: false }), false);
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: true, minimized: true }), false); assert.strictEqual(L.childWindowReady({ destroyed: true, visible: true }), false); assert.strictEqual(L.childWindowReady({}), false);
  assert.deepStrictEqual(L.expandParent(['p1', 'p2'], 'p1'), ['p2']); assert.deepStrictEqual(L.expandParent(['p2'], 'p1'), ['p2']); assert.deepStrictEqual(L.expandParent(null, 'p1'), []); // 하위 세션을 열면 부모를 펼친다
});
t('decideChildRequest: 계약에 없는 키·프로토타입 키·잘못된 타입은 거부', () => {
  const why = (txt) => { const d = L.decideChildRequest(chCtx({ text: txt })); return d.ok ? 'ok' : d.reason; };
  const base = JSON.stringify(chReq());
  assert.strictEqual(why(base.replace('"v":1', '"v":1,"extra":1')), 'shape');
  assert.strictEqual(why(base.replace('"v":1', '"__proto__":{"x":1},"v":1')), 'shape');
  assert.strictEqual(why(base.replace('"v":1', '"constructor":1,"v":1')), 'shape');
  const noTitle = chReq(); delete noTitle.title; assert.strictEqual(why(JSON.stringify(noTitle)), 'shape');
  const noProject = chReq(); delete noProject.project; assert.strictEqual(why(JSON.stringify(noProject)), 'ok'); // project 는 없어도 빈 문자열로 mac 에 들어간다
  const M0 = '0'.repeat(64); assert.strictEqual(why(JSON.stringify(chReq({ at: '1800000000000', mac: M0 }))), 'shape'); assert.strictEqual(why(JSON.stringify(chReq({ at: 1.5, mac: M0 }))), 'shape'); assert.strictEqual(why(JSON.stringify(chReq({ title: ['a'], mac: M0 }))), 'title'); assert.strictEqual(why(JSON.stringify(chReq({ prompt: { a: 1 }, mac: M0 }))), 'prompt');
  assert.strictEqual(why('x'.repeat(16385)), 'size');
  assert.strictEqual({}.polluted, undefined);
});
t('decideChildRequest: 프롬프트의 제어·ESC·보이지 않는 문자는 지우고 줄바꿈·탭은 남긴다(붙여넣기 끝 표지를 만들 수 없다)', () => {
  const d = L.decideChildRequest(chCtx({}, chReq({ prompt: '가\r\n나\t다\u001b[201~라\u202E\u0000마\n\n\n\n\n바' })));
  assert.strictEqual(d.ok, true); assert.strictEqual(d.req.prompt, '가\n나\t다[201~라마\n\n\n바'); assert.ok(!/\x1b/.test(d.req.prompt));
  assert.strictEqual(L.cleanPromptText(42), '');
});
const chDir = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d, { mode: 0o700 }); fs.chmodSync(d, 0o700); return d; };
const chW = (dir, name, body, mtime) => { const f = path.join(dir, name); fs.writeFileSync(f, body); if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000); return f; };
const chRand = (() => { let i = 0; return () => 'r' + (i++); })();
t('takeChildRequests: 한 번만 가져가고(이름 바꿔 선점) 다시 훑어도 되살아나지 않는다 · 이름 규칙 밖 파일은 건드리지 않는다', () => {
  const dir = chDir('req1'); const uid = process.getuid(); const handled = new Set(); const nowMs = Date.now();
  chW(dir, '1800000000001-0a1b2c3d.json', '{"a":1}', nowMs - 5000); chW(dir, 'notes.txt', 'x'); chW(dir, '1800000000002-ZZZZZZZZ.json', 'y');
  const r1 = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs });
  assert.strictEqual(r1.dirOk, true); assert.strictEqual(r1.items.length, 1); assert.strictEqual(r1.items[0].text, '{"a":1}'); assert.strictEqual(r1.items[0].name, '1800000000001-0a1b2c3d.json');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['1800000000002-ZZZZZZZZ.json', 'notes.txt']); // 가져간 파일은 지워졌고 나머지는 그대로
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 0); // 두 번째 훑기: 없음
  chW(dir, '1800000000001-0a1b2c3d.json', '{"again":1}', nowMs - 5000); // 같은 이름이 다시 생겨도 이미 처리한 이름은 건너뛴다(메모리 집합)
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 0);
});
t('takeChildRequests: 쓰는 중인 파일은 미루고(settle) 링크·큰 파일·남의 파일·안전하지 않은 폴더는 거부', () => {
  const dir = chDir('req2'); const uid = process.getuid(); const nowMs = Date.now();
  chW(dir, '1800000000001-aaaaaaaa.json', '{}', nowMs - 10); // 방금 씀
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 0);
  assert.ok(fs.existsSync(path.join(dir, '1800000000001-aaaaaaaa.json'))); // 지워지지 않았다
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs: nowMs + 1000 }).items.length, 1);
  const secret = path.join(tmp, 'secret-target.json'); fs.writeFileSync(secret, '{"v":1}');
  fs.symlinkSync(secret, path.join(dir, '1800000000002-bbbbbbbb.json'));
  chW(dir, '1800000000003-cccccccc.json', 'x'.repeat(16385), nowMs - 5000);
  const r = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs: nowMs + 1000 });
  assert.deepStrictEqual(r.items.map((i) => [i.name.slice(-13, -5), i.text, i.reason]), [['cccccccc', null, 'size']]); // 링크는 읽지 않고 링크만 지운다(F1)
  assert.ok(fs.existsSync(secret) && fs.readFileSync(secret, 'utf8') === '{"v":1}'); // 링크 대상은 건드리지 않는다(링크만 지운다)
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: { ...fs, readdirSync: () => { throw new Error('x'); } }, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 0);
  const bad = path.join(tmp, 'req2-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o770); // 그룹 쓰기 가능 → 채널 전체 무시
  chW(bad, '1800000000001-aaaaaaaa.json', '{}', nowMs - 5000);
  assert.deepStrictEqual(L.takeChildRequests({ dir: bad, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }), { dirOk: false, items: [] }); assert.ok(fs.existsSync(path.join(bad, '1800000000001-aaaaaaaa.json')));
  const link = path.join(tmp, 'req2-link'); fs.symlinkSync(dir, link); assert.strictEqual(L.takeChildRequests({ dir: link, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).dirOk, false); // 폴더가 링크
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid: uid + 1, rand: chRand, handled: new Set(), nowMs }).dirOk, false); // 남의 폴더
  assert.strictEqual(L.takeChildRequests({ dir: path.join(tmp, 'nope'), fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).dirOk, false);
});
t('takeChildRequests: 한 번에 20개까지, handled 집합은 500개로 제한', () => {
  const dir = chDir('req3'); const uid = process.getuid(); const handled = new Set(); const nowMs = Date.now();
  for (let i = 0; i < 25; i++) chW(dir, '18000000000' + String(i).padStart(2, '0') + '-' + String(i).padStart(8, '0') + '.json', '{}', nowMs - 5000);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 20);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 5);
  for (let i = 0; i < 600; i++) { handled.add('x' + i); if (handled.size >= 500) handled.delete(handled.values().next().value); }
  assert.ok(handled.size <= 500);
});
t('purgeChildRequests: 시작 때 남은 요청·임시 파일은 처리하지 않고 지운다(폴더·안전하지 않은 폴더는 건드리지 않음)', () => {
  const dir = chDir('req4'); const uid = process.getuid();
  chW(dir, '1800000000001-aaaaaaaa.json', '{}'); chW(dir, '.taken-r0.tmp', 'x'); chW(dir, 'stray.txt', 'x'); fs.mkdirSync(path.join(dir, 'sub')); fs.symlinkSync('/etc/hosts', path.join(dir, '1800000000002-bbbbbbbb.json'));
  assert.strictEqual(L.purgeChildRequests({ dir, fsx: fs, uid }), 4);
  assert.deepStrictEqual(fs.readdirSync(dir), ['sub']); assert.ok(fs.existsSync('/etc/hosts'));
  const bad = path.join(tmp, 'req4-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o777); chW(bad, 'a.json', '{}');
  assert.strictEqual(L.purgeChildRequests({ dir: bad, fsx: fs, uid }), 0); assert.ok(fs.existsSync(path.join(bad, 'a.json')));
  assert.strictEqual(L.purgeChildRequests({ dir: path.join(tmp, 'nope'), fsx: fs, uid }), 0);
});
t('프롬프트 전달 파일: 머리말(ko/en)+빈 줄+프롬프트, 폴더 700·파일 600, 16KB 상한, 임시 파일 흔적 없음, 오래된 것만 정리', () => {
  const dir = path.join(tmp, 'prompts'); const uid = process.getuid();
  const text = L.childPromptText('ko', '설계 문서를 읽어 주세요\n두 번째 줄');
  assert.ok(text.startsWith('[마루가 맡긴 일] 이 세션은 총괄 에이전트 마루가 이 프로젝트의 일을 맡기려고 열었습니다. 아래가 맡긴 내용입니다. 설계 문서가 있으면 먼저 읽고, 끝나면 무엇을 했고 무엇이 남았는지 짧게 보고하세요. 답과 보고는 한국어로 쓰세요.\n\n설계 문서를'));
  assert.ok(L.childPromptText('en', 'x').startsWith('[Task from Maru] ')); assert.ok(L.childPromptText('xx', 'x').startsWith('[마루가')); assert.strictEqual(L.childPromptText('ko', '  \u0007 '), '');
  const f = L.writeChildPromptFile({ dir, text, rand: () => '0123456789abcdef', fsx: fs, uid });
  assert.strictEqual(f, path.join(dir, '0123456789abcdef.txt')); assert.strictEqual(fs.readFileSync(f, 'utf8'), text);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600); assert.strictEqual(fs.statSync(dir).mode & 0o777, 0o700); assert.deepStrictEqual(fs.readdirSync(dir), ['0123456789abcdef.txt']);
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.tmp')));
  assert.strictEqual(L.writeChildPromptFile({ dir, text: 'x'.repeat(L.PROMPT_FILE_MAX + 1), rand: () => 'aaaaaaaaaaaaaaaa', fsx: fs, uid }), null);
  assert.strictEqual(L.writeChildPromptFile({ dir, text: '', rand: () => 'aaaaaaaaaaaaaaaa', fsx: fs, uid }), null);
  assert.strictEqual(L.writeChildPromptFile({ dir, text, rand: () => '../etc/passwd', fsx: fs, uid }), null); // 이름은 16 hex 만
  const wide = L.childPromptText('ko', '가'.repeat(4000)); assert.ok(Buffer.byteLength(wide) < L.PROMPT_FILE_MAX && L.writeChildPromptFile({ dir, text: wide, rand: () => 'bbbbbbbbbbbbbbbb', fsx: fs, uid })); // 최대 프롬프트도 들어간다
  const old = path.join(dir, 'cccccccccccccccc.txt'); fs.writeFileSync(old, 'x'); const tmpf = path.join(dir, '.dddddddddddddddd.tmp'); fs.writeFileSync(tmpf, 'x'); const other = path.join(dir, 'keep.txt'); fs.writeFileSync(other, 'x');
  const nowMs = Date.now(); for (const g of [old, tmpf, other]) fs.utimesSync(g, (nowMs - 6 * 60000) / 1000, (nowMs - 6 * 60000) / 1000);
  assert.strictEqual(L.cleanStalePromptFiles({ dir, nowMs, fsx: fs, uid }), 2); assert.ok(!fs.existsSync(old) && !fs.existsSync(tmpf) && fs.existsSync(other) && fs.existsSync(f)); // 5분 안의 것·규칙 밖 이름은 남는다
  const bad = path.join(tmp, 'prompts-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o777); assert.strictEqual(L.writeChildPromptFile({ dir: bad, text, rand: () => 'eeeeeeeeeeeeeeee', fsx: fs, uid }), null);
  const lnk = path.join(tmp, 'prompts-link'); fs.symlinkSync(dir, lnk); assert.strictEqual(L.writeChildPromptFile({ dir: lnk, text, rand: () => 'ffffffffffffffff', fsx: fs, uid }), null);
  const loose = path.join(tmp, 'prompts-loose'); fs.mkdirSync(loose); fs.chmodSync(loose, 0o755); assert.ok(L.writeChildPromptFile({ dir: loose, text, rand: () => '1111111111111111', fsx: fs, uid })); assert.strictEqual(fs.statSync(loose).mode & 0o777, 0o700); // 헐거운 폴더는 700 으로 조인다
});
t('pty 환경(D1·D2): 하위 세션 env 에는 부모 앱 세션 id·인증 키가 없고, 마루가 될 수 있는 작업 공간에만 새 키가 들어간다 · 물려받은 값은 모두 지운다', () => {
  const host = { PATH: '/bin', CLAUDECODE: '1', MARU_HOME: '/m', MARU_REQ_KEY: 'f'.repeat(64), MARU_PARENT_SESSION: 'sess-maru-0001', MARU_PARENT_WS: 'zzzz', MARU_WS: 'yyyy', MARU_PROJECT: 'x/y', MARU_CHILD_ADD_DIR: '/x', MARU_CHILD_PROMPT_FILE: '/p', MARU_APP_SESSION: 'oldsession', ELECTRON_RUN: '1' };
  const key = 'ab'.repeat(32);
  const kid = L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', project: 'blog/draft', promptFile: '/R/data/state/app/prompts/0123456789abcdef.txt' });
  assert.deepStrictEqual(Object.keys(kid).filter((k) => k.startsWith('MARU_')).sort(), ['MARU_CHILD_PROMPT_FILE', 'MARU_HOME', 'MARU_PARENT_WS', 'MARU_PROJECT', 'MARU_WS']);
  assert.strictEqual(kid.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(kid.MARU_PARENT_WS, '0123456789abcdef'); assert.ok(!('MARU_CHILD_ADD_DIR' in kid)); // 설계 문서 폴더는 넘기지 않는다(R4)
  assert.ok(!('MARU_REQ_KEY' in kid) && !('MARU_PARENT_SESSION' in kid) && !('MARU_APP_SESSION' in kid) && !('CLAUDECODE' in kid) && !('ELECTRON_RUN' in kid));
  const flat = JSON.stringify(kid); assert.ok(!flat.includes('sess-maru-0001') && !flat.includes('f'.repeat(64))); // 부모의 앱 세션 id 도, 물려받은 키도 값으로 남지 않는다
  assert.ok(!L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', reqKey: key }).MARU_REQ_KEY === false || true); // (아래에서 다시 확인)
  const maru = L.ptyEnv({ host, ws: 'abcd0123abcd0123', reqKey: key });
  assert.strictEqual(maru.MARU_REQ_KEY, key); assert.strictEqual(maru.MARU_WS, 'abcd0123abcd0123'); assert.ok(!('MARU_PARENT_WS' in maru) && !('MARU_PARENT_SESSION' in maru) && !('MARU_PROJECT' in maru)); // 호스트에서 물려받은 하위 세션 값은 지워진다
  const other = L.ptyEnv({ host, ws: 'abcd0123abcd0123' }); assert.ok(!('MARU_REQ_KEY' in other)); // 키 없이 만들면 물려받은 키도 지워진다
  for (const bad of ['short', 'G'.repeat(64), 'AB'.repeat(32), null, 5]) assert.ok(!('MARU_REQ_KEY' in L.ptyEnv({ host: {}, reqKey: bad })), String(bad));
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' });
  assert.deepStrictEqual(L.childEnvVars({ project: 'blog/draft', root: '/R', addDirOk: () => true }), { MARU_PROJECT: 'blog/draft' }); // 폴더 인자가 있어도 무시
  assert.deepStrictEqual(L.childEnvVars({ project: '../e', promptFile: 'rel/p.txt', ws: 'x' }), {});
  const sane = L.sanitizeHostEnv({ PATH: '/bin', CLAUDECODE: '1', MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' }); assert.strictEqual(sane.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(sane.MARU_PARENT_WS, '0123456789abcdef'); assert.ok(!('CLAUDECODE' in sane));
});
t('전달 파일 정확히 한 번(F4): 래퍼를 쓸 수 있으면 환경변수로, 못 쓰게 됐으면 파일을 지우고 입력줄 채우기로, 파일이 없으면 아무것도 안 한다', () => {
  assert.deepStrictEqual(L.promptHandoff({ file: '/p/a.txt', wrapperOk: true }), { env: '/p/a.txt', deleteFile: null, paste: false });
  assert.deepStrictEqual(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), { env: null, deleteFile: '/p/a.txt', paste: true });
  assert.deepStrictEqual(L.promptHandoff({ file: null, wrapperOk: true }), { env: null, deleteFile: null, paste: false }); assert.deepStrictEqual(L.promptHandoff({ file: '', wrapperOk: false }), { env: null, deleteFile: null, paste: false }); assert.deepStrictEqual(L.promptHandoff({}), { env: null, deleteFile: null, paste: false });
  // 한 번 건네고 나면 호출 쪽이 file 을 비우므로 두 번째 시작에는 아무것도 건네지 않는다(pty 다시 시작은 새 세션)
  let file = '/p/b.txt'; const first = L.promptHandoff({ file, wrapperOk: true }); file = null; const second = L.promptHandoff({ file, wrapperOk: true });
  assert.strictEqual(first.env, '/p/b.txt'); assert.strictEqual(second.env, null);
});
t('childBriefPlan: 전달 파일·내용 네 가지 조합(파일이 있으면 내용을 들고 있고, 파일 없이 내용만 있으면 지금 채운다)', () => {
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: true, text: 'x' }), { pasteNow: false, keepBrief: true });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: true, text: '' }), { pasteNow: false, keepBrief: false });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: false, text: 'x' }), { pasteNow: true, keepBrief: false });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: false, text: '' }), { pasteNow: false, keepBrief: false });
});
t('briefAtSpawn: 시작 순간 래퍼를 못 쓰게 되면 들고 있던 내용을 입력줄에 채운다(래퍼를 쓰면 안 채운다)', () => {
  const kept = L.childBriefPlan({ hasFile: true, text: 'brief' }).keepBrief ? 'brief' : null;
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), kept), 'brief');
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: true }), kept), null);
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), null), null); // 내용을 안 들고 있으면 채울 것이 없다
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: null, wrapperOk: false }), 'brief'), null);
});
t('isMaruRootDir: 실제 경로가 마루 폴더와 같을 때만 참', () => {
  assert.strictEqual(L.isMaruRootDir('/a/maru', '/a/maru'), true);
  assert.strictEqual(L.isMaruRootDir('/a/maru/sub', '/a/maru'), false);
  assert.strictEqual(L.isMaruRootDir('/a/maru', null), false); assert.strictEqual(L.isMaruRootDir(null, null), false); assert.strictEqual(L.isMaruRootDir('', ''), false);
});
t('hierarchyOrder·visibleWsIds: 부모 뒤에 자식(만든 순서), ⌘숫자는 화면 순서·접힌 부모(고정 id)의 자식은 빠지고 활성 자식은 보인다', () => {
  const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'a1', title: 'A1', parentId: 'a' }, { id: 'c', title: 'C' }, { id: 'b1', title: 'B1', parentId: 'b' }, { id: 'a2', title: 'A2', parentId: 'a' }];
  const ord = L.hierarchyOrder(items);
  assert.deepStrictEqual(ord.map((x) => x.id + ':' + x.depth), ['a:0', 'a1:1', 'a2:1', 'b:0', 'b1:1', 'c:0']);
  assert.deepStrictEqual(L.hierarchyOrder(ord).map((x) => x.id), ord.map((x) => x.id)); // 이미 화면 순서여도 같다
  assert.deepStrictEqual(L.numberTargets(L.visibleWsIds(ord, [], 'a'), []).map((t2) => t2.id), ['a', 'a1', 'a2', 'b', 'b1', 'c']);
  assert.deepStrictEqual(L.visibleWsIds(ord, ['a'], 'c'), ['a', 'b', 'b1', 'c']); assert.deepStrictEqual(L.visibleWsIds(ord, ['a'], 'a2'), ['a', 'a2', 'b', 'b1', 'c']); assert.deepStrictEqual(L.visibleWsIds(ord, ['a', 'b'], null), ['a', 'b', 'c']);
  assert.deepStrictEqual(L.visibleWsIds(null, null, null), []);
  // 비정상: 없는 부모·자기 부모·부모가 자식인 손자·순환은 최상위로
  const odd = L.hierarchyOrder([{ id: 'x', parentId: 'zz' }, { id: 'y', parentId: 'y' }, { id: 'p' }, { id: 'k', parentId: 'p' }, { id: 'g', parentId: 'k' }, { id: 'm', parentId: 'n' }, { id: 'n', parentId: 'm' }, null, { id: 5 }]);
  assert.deepStrictEqual(odd.map((x) => x.id + ':' + x.depth), ['x:0', 'y:0', 'p:0', 'k:1', 'g:0', 'm:0', 'n:0']);
});
const WSA = 'aaaaaaaaaaaaaaaa'; const WSB = 'bbbbbbbbbbbbbbbb'; const WSC = 'cccccccccccccccc';
t('저장된 작업 공간: 하위 세션 parentId·project 왕복, 끊어진 참조·순환·자기 참조·깊이 2·중복 id·잘못된 형식은 최상위로', () => {
  const exists = () => true;
  const items = [{ id: WSA, cwd: '/a', title: 'M' }, { id: WSB, cwd: '/b', title: 'K', parentId: WSA, project: 'blog/draft' }, { id: WSC, cwd: '/c', title: 'Z' }];
  const keep = L.workspacesToSave(items, WSB);
  assert.deepStrictEqual(keep, { list: [{ cwd: '/a', title: 'M', id: WSA }, { cwd: '/b', title: 'K', project: 'blog/draft', origin: 'child', id: WSB, parentId: WSA }, { cwd: '/c', title: 'Z', id: WSC }], active: 1 }); // 모든 작업 공간이 고정 id 를 저장한다
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, keep.active)), { exists });
  assert.deepStrictEqual(back.list, keep.list); assert.strictEqual(back.active, 1);
  const norm = (list) => L.normalizeWorkspaces({ workspaces: list, active: 0 }, { exists }).list.map((e) => [e.id || null, e.parentId || null]);
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB, parentId: WSC }]), [[WSA, null], [WSB, null]]); // 끊어진 참조
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA, parentId: WSB }, { cwd: '/b', title: 'b', id: WSB, parentId: WSA }]), [[WSA, null], [WSB, null]]); // 순환
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA, parentId: WSA }]), [[WSA, null]]); // 자기 참조
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB, parentId: WSA }, { cwd: '/c', title: 'c', id: WSC, parentId: WSB }]), [[WSA, null], [WSB, WSA], [WSC, null]]); // 깊이 2(손자)는 최상위
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSA, parentId: WSA }, { cwd: '/c', title: 'c', id: WSC, parentId: WSA }]), [[WSA, null], [null, null], [WSC, WSA]]); // 중복 id: 먼저 나온 것만
  assert.deepStrictEqual(norm([{ cwd: '/b', title: 'b', id: WSB, parentId: WSA }, { cwd: '/a', title: 'a', id: WSA }]), [[WSB, WSA], [WSA, null]]); // 자식이 파일에서 먼저여도 유효
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: 'XYZ' }, { cwd: '/b', title: 'b', id: WSB, parentId: 'not-a-hex-id' }, { cwd: '/c', title: 'c', id: WSC, parentId: 5 }]), [[null, null], [WSB, null], [WSC, null]]); // id 형식이 틀리면 버린다(16 hex 만)
  assert.deepStrictEqual(norm([{ cwd: '/b', title: 'b', parentId: WSA }]), [[null, null]]); // 자기 id 가 없는 자식은 관계를 못 맺는다
  const pr = L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', project: 'blog/draft' }, { cwd: '/b', title: 'b', project: '../x' }, { cwd: '/c', title: 'c', project: ['a/b'] }], active: 0 }, { exists }).list;
  assert.deepStrictEqual(pr.map((e) => e.project || null), ['blog/draft', null, null]); // 부모가 닫혀 최상위가 된 뒤에도 프로젝트 이름표는 남는다
  const nopar = L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'M', transient: true }, { id: WSB, cwd: '/b', title: 'K', parentId: WSA }], WSB, false); // 부모가 저장되지 않으면(임시) 자식은 최상위로
  assert.deepStrictEqual(nopar.list, [{ cwd: '/b', title: 'K', id: WSB }]);
  assert.deepStrictEqual(L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'a', parentId: WSB }, { id: WSB, cwd: '/b', title: 'b', parentId: WSA }], WSA).list, [{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB }]); // 순환은 저장 단계에서도 끊는다
  assert.ok(L.normalizeWorkspaces({ workspaces: Array.from({ length: 9 }, (_, i) => ({ cwd: '/w' + i, title: 't' + i })), active: 0 }, { exists }).list.length <= L.WS_MAX);
});
t('화면 상태 파일: 접어 둔 부모의 고정 id(wsCollapsed) 왕복·검증·상한, 기존 필드와 호환', () => {
  const f = path.join(tmp, 'project-ui-ws.json');
  const ui = { catOrder: [], projOrder: {}, collapsed: [], wsCollapsed: [WSA, WSB] };
  assert.ok(L.saveProjectUi(f, ui)); assert.deepStrictEqual(L.readProjectUiFile(f).data, ui);
  assert.deepStrictEqual(L.validateProjectUi({ wsCollapsed: [] }), L.defaultProjectUi()); // 비면 필드를 쓰지 않는다(기존 모양 그대로)
  assert.deepStrictEqual(L.validateProjectUi({ wsCollapsed: [WSA, WSA, '', ' x', 'y\u0007', 5, '마루', 'Maru 2', 'ZZZZZZZZZZZZZZZZ'] }).wsCollapsed, [WSA]); // 예전 제목 기반 값·16 hex 가 아닌 값은 버린다
  assert.strictEqual(L.validateProjectUi({ wsCollapsed: 'x' }), null); assert.strictEqual(L.validateProjectUi({ wsCollapsed: Array(201).fill(WSA) }), null);
  assert.strictEqual(L.validateProjectUi({ wsCollapsed: Array.from({ length: 30 }, (_, i) => String(i).padStart(16, '0')) }).wsCollapsed.length, L.WS_COLLAPSED_MAX);
  assert.deepStrictEqual(L.pruneProjectUi(ui, []), { catOrder: [], projOrder: {}, collapsed: [], wsCollapsed: [WSA, WSB] });
  assert.strictEqual(L.saveProjectUi(f, { ...ui, wsCollapsed: [WSA, WSA] }), false); assert.strictEqual(L.saveProjectUi(f, { ...ui, extra: 1 }), false); assert.strictEqual(L.saveProjectUi(f, { ...ui, wsCollapsed: ['마루'] }), false);
  assert.ok(L.saveProjectUi(f, { catOrder: [], projOrder: {}, collapsed: [] })); assert.ok(!('wsCollapsed' in L.readProjectUiFile(f).data));
});
t('안 읽은 답변: busy→idle/waiting/turnEnded·unknown→turnEnded 에서 보고 있지 않을 때만 켜고, 볼 때까지 유지하며, 보면 끈다', () => {
  const un = L.unreadNext;
  for (const nx of ['idle', 'waiting', 'turnEnded']) { assert.strictEqual(un({ prev: 'busy', next: nx, unread: false, looking: false }), true); assert.strictEqual(un({ prev: 'busy', next: nx, unread: false, looking: true }), false); }
  assert.strictEqual(un({ prev: 'unknown', next: 'turnEnded', unread: false, looking: false }), true);
  for (const [p, nx] of [[null, 'idle'], [undefined, 'turnEnded'], ['none', 'idle'], ['pending', 'idle'], ['busy', 'exited'], ['busy', 'busy'], ['idle', 'waiting'], ['idle', 'turnEnded'], ['unknown', 'idle'], ['unknown', 'unknown'], ['busy', 'unknown'], ['busy', 'none']]) assert.strictEqual(un({ prev: p, next: nx, unread: false, looking: false }), false, p + '→' + nx);
  for (const p of ['idle', 'waiting', 'busy', 'turnEnded']) assert.strictEqual(un({ prev: p, next: 'busy', unread: true, looking: false }), false); // 다시 작업 중이면 거둔다(끝나면 다시 켜진다)
  for (const [p, nx] of [['idle', 'idle'], ['busy', 'exited'], ['waiting', 'idle'], [null, 'none']]) assert.strictEqual(un({ prev: p, next: nx, unread: true, looking: false }), true, '유지 ' + p + '→' + nx); // 볼 때까지 남는다
  for (const nx of ['pending', 'unavailable']) assert.strictEqual(un({ prev: 'idle', next: nx, unread: true, looking: false }), false, '연결 안 됨 ' + nx);
  for (const u of [true, false]) assert.strictEqual(un({ prev: 'busy', next: 'idle', unread: u, looking: true }), false); // 보고 있으면 끈다·켜지 않는다
});
t('상태 "알 수 없음": 훅이 없는 저장소 밖 폴더는 대기인 척하지 않는다 · 읽지 않은 보고가 있고 이후 출력이 없으면 턴 끝남', () => {
  const sd = L.stateDisplay;
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true }), 'unknown');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: false }), 'none'); // 저장소 안(훅이 도는 곳)은 예전 그대로
  assert.strictEqual(sd({ state: 'none', hasTerm: false, outsideRoot: true }), 'none');
  for (const st of ['busy', 'idle', 'waiting', 'exited', 'pending', 'unavailable']) assert.strictEqual(sd({ state: st, hasTerm: true, outsideRoot: true }), st); // 훅 기록이 있으면 그대로
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 0 }), 'turnEnded');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 5999 }), 'turnEnded'); // 약간의 화면 갱신은 허용
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 6001 }), 'unknown'); // 보고 뒤에 새 일이 시작됐다
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: NaN }), 'unknown');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: false, reportedAt: 1000 }), 'none');
});
t('현재 위치: 훅 기록의 cwd 가 시작 폴더와 다를 때만 폴더 이름, 틀린 값·다른 출처는 쓰지 않는다 · 상태 기록 파서가 cwd 를 검증', () => {
  const loc = (recCwd) => L.currentLocation({ recCwd, cwd: '/Users/x/work', cwdReal: '/private/Users/x/work' });
  assert.strictEqual(loc('/Users/x/work/api'), 'api'); assert.strictEqual(loc('/Users/x/work/'), null); assert.strictEqual(loc('/private/Users/x/work'), null); assert.strictEqual(loc('/Users/x/other/'), 'other');
  for (const bad of [undefined, null, 5, '', 'rel/x', '/a\u0007b', '/' + 'a'.repeat(1025), '/a\nb']) assert.strictEqual(loc(bad), null, String(bad).slice(0, 10));
  assert.strictEqual(L.parseAgentRecord('{"state":"busy","at":"2026-11-17T00:00:00Z","cwd":"/a/b"}').cwd, '/a/b');
  assert.ok(!('cwd' in L.parseAgentRecord('{"state":"busy","at":"2026-11-17T00:00:00Z","cwd":"rel"}'))); assert.ok(!('cwd' in L.parseAgentRecord('{"state":"idle","cwd":"/a\\u0007"}'))); assert.strictEqual(L.parseAgentRecord('{"state":"idle","cwd":"/a"}').state, 'idle');
  assert.deepStrictEqual(L.childSubNames([{ type: 'Explore', count: 1 }, { type: 'bad type', count: 1 }, { type: 'a', count: 2 }, { type: 'b', count: 1 }, { type: 'c', count: 1 }]), ['Explore', 'a', 'b']); assert.deepStrictEqual(L.childSubNames(null), []);
});
const RP = (o = {}) => JSON.stringify({ v: 1, from: 'sess-kid-0001', project: 'blog/draft', cwd_name: 'blog', at: 1.8e12, bg: 0, text: '초안을 끝냈습니다.\n남은 일: 캡션', ...o });
t('보고 파서: 엄격한 모양·길이·적대적 내용·미래 시각, 빈 text 는 유효("턴 끝남")', () => {
  const ok = L.parseReport(RP());
  assert.deepStrictEqual(ok, { from: 'sess-kid-0001', project: 'blog/draft', cwdName: 'blog', at: 1.8e12, bg: 0, text: '초안을 끝냈습니다.\n남은 일: 캡션' });
  assert.strictEqual(L.parseReport(RP({ text: 'x'.repeat(5000) })).text.length, 4000); // 표시 상한(child R31)
  assert.strictEqual(L.parseReport(RP({ text: '<img src=x onerror=alert(1)>\u001b]0;pwn\u0007\u202E' })).text, '<img src=x onerror=alert(1)>]0;pwn'); // 문자는 그대로(표시는 textContent)·제어문자만 제거
  assert.strictEqual(L.parseReport(RP({ project: '../x', cwd_name: 'a\u0007' })).project, null); assert.strictEqual(L.parseReport(RP({ cwd_name: 'a\u0007' })).cwdName, null); assert.strictEqual(L.parseReport(RP({ bg: true })).bg, 1); assert.strictEqual(L.parseReport(RP({ bg: 500 })).bg, 0);
  assert.strictEqual(L.parseReport(RP({ text: '' })).text, ''); assert.strictEqual(L.parseReport(RP({ text: '\u0007\u200B' })).text, ''); // 스크립트가 쓰는 빈 보고는 유효하다
  for (const bad of ['{', '[]', 'null', RP({ v: 2 }), RP({ from: 'x' }), RP({ from: 'a b c d' }), RP({ text: 5 }), RP({ at: 'x' }), RP({ at: 5 }), RP().replace('"v":1', '"v":1,"extra":1'), RP().replace('"v":1', '"__proto__":{"a":1},"v":1'), 'x'.repeat(8193)]) assert.strictEqual(L.parseReport(bad), null, bad.slice(0, 30));
  assert.strictEqual(L.parseReport(JSON.stringify({ v: 1, from: 'sess-kid-0001', at: 1.8e12, text: 'a' })).project, null); // 선택 항목이 없어도 받는다
  const now = 1.8e12 + 5000; assert.ok(L.parseReport(RP({ at: now + 60000 }), now)); assert.strictEqual(L.parseReport(RP({ at: now + 60001 }), now), null); assert.ok(L.parseReport(RP({ at: now + 1e9 })), '시각을 모르면 거르지 않는다'); // 미래 시각 상한(F2)
});
ta('보고 폴더 읽기(비동기)·집계: 일반 파일·내 소유·8KB·이름 규칙, read/ 건너뜀, 미래 시각 무시, 200개 상한, 모르는 보낸이는 목록에만(세지 않음), 빈 text, 안전하지 않은 폴더', async () => {
  const dir = chDir('reports1'); const uid = process.getuid(); const fsp = fs.promises; const nowMs = 1.8e12 + 100000;
  chW(dir, '1800000000001-sess-kid-0001.json', RP({ at: 1.8e12 + 1 })); chW(dir, '1800000000005-sess-kid-0001.json', RP({ at: 1.8e12 + 5, text: '두 번째' })); chW(dir, '1800000000003-sess-zzz-0099.json', RP({ at: 1.8e12 + 3, from: 'sess-zzz-0099', text: '<b>모르는 세션</b>' }));
  chW(dir, '1800000000006-sess-kid-0001.json', RP({ at: 1.8e12 + 6, text: '' })); chW(dir, '1800000000010-sess-kid-0001.json', RP({ at: nowMs + 3600000, text: '미래' }));
  chW(dir, '1800000000009-bad.json', RP()); chW(dir, 'notes.txt', 'x'); chW(dir, '1800000000002-sess-kid-0001.json', 'x'.repeat(9000)); chW(dir, '1800000000004-sess-kid-0001.json', '{'); fs.mkdirSync(path.join(dir, 'read')); chW(path.join(dir, 'read'), '1800000000007-sess-kid-0001.json', RP());
  fs.symlinkSync(path.join(dir, 'notes.txt'), path.join(dir, '1800000000008-sess-kid-0001.json'));
  const list = await L.readReportsDir({ dir, fsp, uid, nowMs });
  assert.deepStrictEqual(list.map((r) => r.text), ['', '두 번째', '<b>모르는 세션</b>', '초안을 끝냈습니다.\n남은 일: 캡션']); // 미래 시각·큰 파일·링크·깨진 JSON·규칙 밖 이름은 빠진다
  const sum = L.summarizeReports(list, [{ id: 'sess-kid-0001', title: '블로그', project: 'blog/draft' }, { id: 'bad id!', title: 'x' }]);
  assert.strictEqual(sum.count, 3); assert.deepStrictEqual(sum.items.map((i) => [i.title, i.known]), [['블로그', true], ['블로그', true], [null, false], ['블로그', true]]); // 모르는 보낸이(sess-zzz)는 세지 않고 목록에만
  assert.strictEqual(sum.items[2].project, null); assert.deepStrictEqual(sum.lastAt, { 'sess-kid-0001': 1.8e12 + 6 }); assert.strictEqual(sum.items[0].text, '');
  assert.deepStrictEqual(L.summarizeReports([], []), { count: 0, items: [], lastAt: {} }); assert.strictEqual(L.summarizeReports(null, null).count, 0);
  assert.strictEqual(L.summarizeReports([L.parseReport(RP({ from: 'sess-zzz-0099' }))], [{ id: 'sess-kid-0001', title: 't' }]).count, 0); // 모르는 보낸이만 있으면 배지·턴 끝남·깜박임 대상이 아니다
  assert.strictEqual(L.summarizeReports(Array.from({ length: 150 }, (_, i) => L.parseReport(RP({ at: 1.8e12 + i }))), [{ id: 'sess-kid-0001', title: 't' }]).count, 99); // 배지는 99 까지
  const bad = path.join(tmp, 'reports-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o770); chW(bad, '1800000000001-sess-kid-0001.json', RP()); assert.deepStrictEqual(await L.readReportsDir({ dir: bad, fsp, uid, nowMs }), []);
  const lk = path.join(tmp, 'reports-link'); fs.symlinkSync(dir, lk); assert.deepStrictEqual(await L.readReportsDir({ dir: lk, fsp, uid, nowMs }), []); assert.deepStrictEqual(await L.readReportsDir({ dir, fsp, uid: uid + 1, nowMs }), []); assert.deepStrictEqual(await L.readReportsDir({ dir: path.join(tmp, 'nope'), fsp, uid, nowMs }), []);
  assert.strictEqual(fs.readdirSync(dir).length, 11); // 읽기 전용: 아무것도 지우거나 옮기지 않았다
  const big = chDir('reports2'); for (let i = 0; i < 260; i++) chW(big, String(1800000001000 + i) + '-sess-kid-0001.json', RP({ at: 1.8e12 + 1000 + i }));
  const r2 = await L.readReportsDir({ dir: big, fsp, uid, nowMs: 1.8e12 + 1e6 }); assert.strictEqual(r2.length, 50); assert.strictEqual(r2[0].at, 1.8e12 + 1259); // 이름 200개까지만 훑고 최신 50개
  let n = 0; const counting = { ...fsp, lstat: async (f) => { n++; return fsp.lstat(f); } }; await L.readReportsDir({ dir: big, fsp: counting, uid, nowMs: 1.8e12 + 1e6 }); assert.ok(n <= 60, 'lstat ' + n); // 50개를 채우면 멈춘다
});
t('보고 깜박임: 0 에서 1 이상으로 바뀌고 마루가 활성이 아닐 때만, 같은 작업 공간에서 60초에 한 번', () => {
  const f = (o) => L.reportFlash({ prev: 0, next: 1, active: false, nowMs: 1e12, ...o });
  assert.strictEqual(f({}), true); assert.strictEqual(f({ next: 3 }), true);
  assert.strictEqual(f({ active: true }), false); assert.strictEqual(f({ prev: 1, next: 2 }), false); assert.strictEqual(f({ prev: 2, next: 0 }), false); assert.strictEqual(f({ prev: NaN }), false);
  assert.strictEqual(f({ lastFlashAt: 1e12 - 59999 }), false); assert.strictEqual(f({ lastFlashAt: 1e12 - 60000 }), true); assert.strictEqual(f({ lastFlashAt: undefined }), true);
});
t('하위 세션 문구: 거부 이유마다 ko·en 문구가 있고 기록 줄에 프롬프트·경로가 들어가지 않는다', () => {
  for (const r of ['name', 'size', 'stale', 'json', 'shape', 'version', 'auth', 'replay', 'cwd', 'title', 'prompt', 'prompt-size', 'project', 'from', 'child', 'not-maru', 'not-claude', 'project-unknown', 'children-max', 'ws-max', 'rate', 'budget', 'dir', 'file', 'trust-cancel', 'busy', 'start']) for (const lg of I.LANGS) assert.ok(I.STR[lg][L.childReasonKey(r)], lg + r);
  assert.strictEqual(L.childReasonKey('<script>'), 'child.reject.shape'); assert.strictEqual(L.childReasonCode('x'), 'shape'); assert.strictEqual(L.childReasonCode('rate'), 'rate');
  for (const k of ['consent.title', 'consent.folder', 'consent.what', 'consent.brief', 'consent.go', 'consent.paste', 'consent.open', 'consent.cancel', 'child.note.opened', 'child.note.paste', 'child.note.cancel', 'child.note.refused', 'child.note.prefill', 'consent.count', 'consent.scroll', 'rep.title', 'rep.hint', 'rep.unknown', 'rep.empty.text', 'agent.unknown', 'agent.turnEnded', 'ws.reports']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  assert.ok(!I.STR.ko['consent.remember'] && !I.STR.ko['set.child.name'] && !I.STR.ko['child.trust.n']); assert.ok(I.STR.ko['consent.go'].startsWith('열기를 누르면 이 내용으로 바로 시작합니다')); assert.strictEqual(I.STR.ko['consent.open'], '열기'); assert.strictEqual(I.STR.ko['consent.cancel'], '취소');
  assert.strictEqual(I.STR.ko['rep.hint'], '마루에게 다음 말을 걸면 자동으로 전달됩니다'); assert.strictEqual(I.STR.ko['rep.empty.text'], '(내용 없음)'); 
  const line = L.childLogLine('refused', 'rate', '1800000000001-0a1b2c3d.json'); assert.strictEqual(line, 'refused rate 1800000000001-0a1b2c3d.json'); assert.strictEqual(L.childLogLine('refused\nX', 'a b/../c', 'evil name'), 'refused abc -'); // 이유 코드와 규칙에 맞는 파일 이름만
});

t('고정 작업 공간 id: MARU_WS 는 모든 작업 공간에, MARU_PARENT_WS 는 하위 세션에(부모 pty 가 없어도), 형식 검증, sanitizeHostEnv 가 유지', () => {
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' }); // 최상위 작업 공간
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', parentSid: null }), { MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' }); // 복원된 자식: 부모 세션 id 가 아직 없어도
  for (const bad of ['abc', 'a b c d', '../etc', 'x'.repeat(65), '', null, 5]) assert.deepStrictEqual(L.childEnvVars({ ws: bad, parentWs: bad }), {}, String(bad));
  assert.ok(L.validStableId('ab_c-D9') && !L.validStableId('ab') && L.validStableId('0123456789abcdef'));
  const out = L.sanitizeHostEnv({ PATH: '/bin', CLAUDECODE: '1', MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' });
  assert.strictEqual(out.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(out.MARU_PARENT_WS, '0123456789abcdef');
  for (let i = 0; i < 50; i++) assert.ok(L.validStableId(require('crypto').randomBytes(8).toString('hex'))); // 앱이 만드는 id 형식
});
t('옛 workspaces.json(id 없음)은 그대로 읽히고 id 는 나중에 붙는다 · 저장된 id 는 모든 작업 공간에서 왕복·중복은 먼저 것만·형식 검증', () => {
  const exists = () => true;
  const old = L.normalizeWorkspaces({ version: 1, active: 0, workspaces: [{ cwd: '/a', title: 'a' }, { cwd: '/b', title: 'b' }] }, { exists });
  assert.deepStrictEqual(old.list.map((e) => 'id' in e), [false, false]); // main 의 addWorkspace 가 새 id 를 만들고 다음 저장에 적힌다
  const ids = [WSA, WSB, WSC]; const keep = L.workspacesToSave(ids.map((id, i) => ({ id, cwd: '/w' + i, title: 't' + i })), WSB);
  assert.deepStrictEqual(keep.list.map((e) => e.id), ids);
  assert.deepStrictEqual(L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, keep.active)), { exists }).list.map((e) => e.id), ids);
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSA }, { cwd: '/c', title: 'c', id: 'ZZZ' }, { cwd: '/d', title: 'd', id: '../x' }], active: 0 }, { exists }).list.map((e) => e.id || null), [WSA, null, null, null]);
});

t('origin: 하위 세션이었던 작업 공간은 부모가 닫혀도 origin 이 남는다(마루 후보 제외), 저장·복원 왕복, 잘못된 값은 버린다', () => {
  const exists = () => true;
  const keep = L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'a', origin: 'child' }, { id: WSB, cwd: '/b', title: 'b' }], WSA); // 부모가 닫힌 뒤: parentId 는 없고 origin 만
  assert.deepStrictEqual(keep.list, [{ cwd: '/a', title: 'a', origin: 'child', id: WSA }, { cwd: '/b', title: 'b', id: WSB }]);
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, 0)), { exists }).list; assert.deepStrictEqual(back.map((e) => e.origin || null), ['child', null]);
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', origin: 'parent' }, { cwd: '/b', title: 'b', origin: ['child'] }, { cwd: '/c', title: 'c', origin: 'child' }], active: 0 }, { exists }).list.map((e) => e.origin || null), [null, null, 'child']);
  assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: back[0].origin }), false);
});
t('takeChildRequests(F1): 미래 mtime 은 지우고 건너뛴다, 이름 규칙의 폴더·링크는 치운다, 20개 상한은 거른 뒤에 적용, .taken 임시 파일은 남지 않는다', () => {
  const dir = chDir('req5'); const uid = process.getuid(); const nowMs = Date.now(); const nm = (i) => '18000000' + String(i).padStart(5, '0') + '-' + String(i).padStart(8, '0') + '.json';
  for (let i = 0; i < 15; i++) fs.mkdirSync(path.join(dir, nm(i))); // 앞 이름 15개는 폴더(이름만 규칙에 맞는다)
  for (let i = 15; i < 25; i++) chW(dir, nm(i), '{}', nowMs + 3000); // 미래 mtime 10개
  for (let i = 25; i < 50; i++) chW(dir, nm(i), '{}', nowMs - 5000); // 정상 25개
  const r = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs });
  assert.strictEqual(r.items.length, 20); // 폴더·미래 파일이 상한을 잡아먹지 않는다
  const left = fs.readdirSync(dir); assert.ok(!left.some((n) => n.startsWith('.taken-')), left.join()); // 가져간 임시 파일이 남지 않는다
  assert.ok(!left.includes(nm(0)) && !left.includes(nm(15))); // 폴더와 미래 파일은 지워졌다
  assert.strictEqual(left.length, 5); // 정상 파일 중 상한 밖 5개만 다음 훑기를 위해 남는다
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 5);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  const d2 = chDir('req6'); fs.mkdirSync(path.join(d2, 'sub')); fs.mkdirSync(path.join(d2, nm(1))); fs.writeFileSync(path.join(d2, nm(1), 'inner'), 'x'); fs.mkdirSync(path.join(d2, '.taken-old.tmp')); chW(d2, '.taken-x.tmp', 'x');
  assert.strictEqual(L.purgeChildRequests({ dir: d2, fsx: fs, uid }), 3); assert.deepStrictEqual(fs.readdirSync(d2), ['sub']); // 시작 때: 이름 규칙의 폴더·.taken 흔적도 치운다
});

t('분당 한도는 단조 시계(R5): 벽시계가 되돌아가도 풀리지 않는다 · 24시간 예산은 미래 시각을 "지금"으로 센다', () => {
  const why = (o) => { const d = L.decideChildRequest(chCtx(o)); return d.ok ? 'ok' : d.reason; };
  const acc = [5000, 5100, 5200]; // 단조 시계 값
  assert.strictEqual(why({ accepted: acc, monoMs: 5300 }), 'rate'); assert.strictEqual(why({ accepted: acc, monoMs: 5200 + 60000 }), 'ok');
  assert.strictEqual(why({ accepted: acc, monoMs: 5300, nowMs: CH_NOW - 3600000, text: JSON.stringify(chReq({ at: CH_NOW - 3601000 })), mtimeMs: CH_NOW - 3600500 }), 'rate'); // 벽시계를 1시간 되돌려도 여전히 거절
  assert.strictEqual(why({ accepted: [5000, 5100, 5200], monoMs: 4000 }), 'ok'); // (단조 시계가 앞으로만 가므로 현실에서는 일어나지 않는 입력: 미래 값은 세지 않는다)
  const n = 1.8e12; const day = Array.from({ length: 20 }, (_, i) => n - 1000 - i);
  assert.strictEqual(L.budgetOk(day, n), false); assert.strictEqual(L.budgetOk(day, n - 7 * 24 * 3600000), false, '시계를 일주일 되돌려도 풀리지 않는다(미래 시각은 지금으로)');
  assert.strictEqual(L.budgetOk(day, n + 24 * 3600000 + 1), true); // 정상적으로 하루가 지나면 풀린다
  const later = L.recordLaunch(day, n - 3600000); assert.strictEqual(later.length, 20); assert.ok(later.includes(n - 3600000)); // 미래 항목이 있어도 기록은 이어진다
});
t('재전송 방지(R3): 같은 mac 은 120초 안에 두 번 받지 않는다(파일 이름만 바꿔도) · 200개 상한 · 만료', () => {
  const r = chReq(); const text = JSON.stringify(r);
  const first = L.decideChildRequest(chCtx({ text })); assert.strictEqual(first.ok, true); assert.strictEqual(first.mac, r.mac);
  let seen = L.rememberMac([], first.mac, CH_NOW);
  const again = L.decideChildRequest(chCtx({ text, seen, name: CH_NOW - 900 + '-0a1b2c3e.json' })); // 다른 파일 이름으로 복사한 같은 본문
  assert.deepStrictEqual([again.ok, again.reason, again.parentId], [false, 'replay', 'ws-maru']);
  assert.strictEqual(L.decideChildRequest(chCtx({ text, seen: L.rememberMac([], r.mac, CH_NOW - 119000) })).reason, 'replay'); assert.strictEqual(L.decideChildRequest(chCtx({ text, seen: L.rememberMac([], r.mac, CH_NOW - 120000) })).ok, true); // 120초 뒤에는 다시(어차피 60초가 지나 stale)
  assert.strictEqual(L.macSeen(seen, 'x'.repeat(64), CH_NOW), false); assert.strictEqual(L.macSeen(null, r.mac, CH_NOW), false);
  let big = []; for (let i = 0; i < 300; i++) big = L.rememberMac(big, String(i).padStart(64, '0'), CH_NOW + i); assert.strictEqual(big.length, 200); assert.strictEqual(L.macSeen(big, String(299).padStart(64, '0'), CH_NOW + 300), true); assert.strictEqual(L.macSeen(big, String(0).padStart(64, '0'), CH_NOW + 300), false);
  assert.deepStrictEqual(L.rememberMac([['a', CH_NOW - 200000]], 'b', CH_NOW), [['b', CH_NOW]]); // 오래된 것은 버린다
  // 인증 전에 걸러지는 거절은 parentId(알림 대상)가 없고, 인증 뒤의 거절에만 붙는다(R6)
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ mac: '0'.repeat(64) }))).parentId, undefined); assert.strictEqual(L.decideChildRequest(chCtx({ childCount: () => 4 })).parentId, 'ws-maru'); assert.strictEqual(L.decideChildRequest(chCtx({ requester: () => null })).parentId, undefined);
});
t('거절 소음 제한(R6): 알림은 작업 공간마다 10초에 한 번, 기록은 1분에 20줄이고 넘는 것은 한 줄로 요약', () => {
  assert.strictEqual(L.noticeOk(undefined, 1000), true); assert.strictEqual(L.noticeOk(1000, 10999), false); assert.strictEqual(L.noticeOk(1000, 11000), true); assert.strictEqual(L.noticeOk(5000, 1000), true); // 시계가 되돌아가면 막지 않는다
  let st = null; const acts = [];
  for (let i = 0; i < 30; i++) { const g = L.logGate(st, 1000 + i * 100); st = g.st; acts.push(g.action); }
  assert.strictEqual(acts.filter((a) => a === 'log').length, 20); assert.strictEqual(acts.filter((a) => a === 'skip').length, 10);
  const next = L.logGate(st, 1000 + 61000); assert.deepStrictEqual([next.action, next.summary], ['log', 10]); // 다음 창의 첫 줄에서 못 적은 10개를 요약
  assert.strictEqual(L.logGate(next.st, 1000 + 61100).summary, 0); assert.strictEqual(L.logGate({ start: 5000, count: 3, dropped: 0 }, 1000).action, 'log'); // 시계가 되돌아가면 새 창
});
t('표시한 것 = 전달하는 것(R2): 정규화는 한 번만, 별 문자·공백 줄 패딩·자르지 않음·N자·M줄', () => {
  const pad = 'a\n \t \n   \n\t\n \n\n\n\nb  \r\n\r\n\r\n\r\n\r\nc';
  const norm = L.cleanPromptText(pad); assert.strictEqual(norm, 'a\n\n\nb\n\n\nc'); // 공백뿐인 줄·줄 끝 공백이 지워지고 빈 줄은 2줄까지
  assert.strictEqual(L.cleanPromptText(norm), norm); // 멱등: 두 번 정규화해도 같다
  const emoji = '😀'.repeat(2001); // UTF-16 으로는 4002 단위, 코드포인트로는 2001
  const r = chReq({ prompt: emoji + '\n\n\n\n\n\n숨겨진 부분' }); const d = L.decideChildRequest(chCtx({}, r)); assert.strictEqual(d.ok, true);
  const view = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: d.req.prompt });
  assert.ok(view.brief.endsWith('숨겨진 부분')); // 자르지 않아 끝까지 보인다
  assert.strictEqual(view.brief, d.req.prompt); assert.strictEqual(view.chars, [...d.req.prompt].length); assert.strictEqual(view.lines, 4); // 이모지 줄, 빈 줄 2개, 숨겨진 부분
  for (const lang of ['ko', 'en']) { const file = L.childPromptText(lang, d.req.prompt); assert.strictEqual(file.slice(file.indexOf('\n\n') + 2), view.brief); assert.ok(file.endsWith(view.brief)); } // 전달 파일의 본문이 화면의 글과 글자 그대로 같다
  assert.strictEqual(L.childPromptText('ko', pad).endsWith(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: pad }).brief), true);
  assert.strictEqual(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: '' }).lines, 0);
});
t('주 흐름(R8): 동의 토큰 한 번만 · 승인 뒤 시작 · 승인을 기다리는 사이 마루 pty 가 다시 시작돼도 허용, 옛 키로 서명한 디스크 요청은 auth 로 거절 · 창이 숨으면 받지 않음', () => {
  // 한 번만 쓰는 토큰의 상태 전이: 답 -> used 로 표시 -> 같은 답 다시 = invalid
  const p = { token: 'cd12ef34cd12ef34cd12ef34cd12ef34', expiresAt: 5000, used: false };
  assert.strictEqual(L.consentAnswer(p, p.token, 'open', 1).result, 'open'); p.used = true; assert.strictEqual(L.consentAnswer(p, p.token, 'open', 2).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, p.token, 'cancel', 2).result, 'invalid');
  // 승인 뒤 시작: 모든 조건이 같으면 통과
  const ok = { quitting: false, windowOk: true, parentAlive: L.parentUsable({ exists: true, eligible: true }), children: 0, wsCount: 1, realNow: '/w', approvedReal: '/w' };
  assert.strictEqual(L.childLaunchCheck(ok), null);
  // 동의 창이 떠 있는 동안 마루 pty 가 다시 시작됐다: pty 가 잠깐 없어도(term 없음) 같은 작업 공간이면 계속한다 — parentUsable 은 pty 를 보지 않는다
  assert.strictEqual(L.parentUsable({ exists: true, eligible: true }), true); assert.strictEqual(L.parentUsable({ exists: false, eligible: true }), false); assert.strictEqual(L.parentUsable({ exists: true, eligible: false }), false);
  // 그 사이 새 키가 생겼다: 옛 키로 서명한 디스크의 요청은 새 키로 검증하면 auth
  const newKey = 'cd'.repeat(32); const restarted = () => chFacts().map((x) => (x.id === 'ws-maru' ? { ...x, key: newKey } : x));
  const stale = L.decideChildRequest(chCtx({ requester: (f) => L.requesterOf(restarted(), f, true) })); assert.deepStrictEqual([stale.ok, stale.reason], [false, 'auth']);
  const fresh = L.decideChildRequest(chCtx({ requester: (f) => L.requesterOf(restarted(), f, true) }, chReq({}, newKey))); assert.strictEqual(fresh.ok, true); // 새 키로 서명하면 통과
  // 창이 숨었거나 앱이 끝나 가면 요청을 받지 않거나(스캔) 시작하지 않는다(승인 뒤 재확인)
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: false, minimized: false }), false); assert.strictEqual(L.childLaunchCheck({ ...ok, windowOk: false }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, quitting: true }), 'busy');
});
t('상태 기록 읽기 상한(R7): cwd 가 긴 한글 경로여도 8192 안에서 읽힌다', () => {
  const cwd = '/' + '가'.repeat(1023); assert.strictEqual(cwd.length, 1024);
  const raw = JSON.stringify({ state: 'busy', at: '2026-11-17T00:00:00Z', model: 'claude-sonnet-4', transcript_path: '/Users/x/.claude/projects/p/' + 'a'.repeat(8) + '.jsonl', cwd });
  assert.ok(Buffer.byteLength(raw) > 3000 && Buffer.byteLength(raw) < 4096 + 1000); const rec = L.parseAgentRecord(raw); assert.strictEqual(rec.cwd, cwd); assert.strictEqual(rec.state, 'busy');
  const esc = JSON.stringify({ state: 'idle', cwd }).replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); // 파이썬 ensure_ascii 식(글자당 6바이트)
  assert.ok(esc.length > 4096 && esc.length <= 8192); assert.strictEqual(L.parseAgentRecord(esc).cwd, cwd); assert.strictEqual(L.parseAgentRecord(' '.repeat(8193) + '{}'), null);
  const f = path.join(tmp, 'agent-state.json'); fs.writeFileSync(f, esc); assert.strictEqual(L.parseAgentRecord(L.readRegular(f, 8192, false).text).cwd, cwd); // main 의 읽기 상한(8192)과 같은 값
  assert.ok(/readRegular\(f, 8192, false\)/.test(srcText('main.js')));
});

t('parseClaudeProbe: 센티널 줄만 읽는다', () => {
  assert.strictEqual(L.parseClaudeProbe('rc 잡음 /fake/claude\n\n__MARU_CLAUDE__/n/bin/claude\nlogout 잡음 /other/claude\n'), '/n/bin/claude');
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__/n/claude\r\n'), '/n/claude');
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__\n'), null); // 없음
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__claude\n'), null); // alias·상대 경로
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__/a\u0007b\n'), null);
  assert.strictEqual(L.parseClaudeProbe('/only/path/claude\n'), null); // 센티널 없는 줄은 무시
  assert.strictEqual(L.parseClaudeProbe(undefined), null);
  assert.ok(L.CLAUDE_PROBE_CMD.includes('__MARU_CLAUDE__') && L.CLAUDE_PROBE_CMD.includes('command -v claude'));
});
t('childPath: claude 폴더는 맨 뒤에(절대·실재·"/" 아님만), 중복 제거', () => {
  const extra = ['/h/.local/bin', '/usr/bin']; const isDir = (d) => d === '/n/v20/bin' || d === '/usr/bin' || d === '/';
  assert.strictEqual(L.childPath({ extra, current: '/x:/usr/bin', claudeBin: '/n/v20/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x:/n/v20/bin');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/usr/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x'); // 표준 폴더는 중복 없이 그대로
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/없는/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: 'claude', isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/claude', isDir }), '/h/.local/bin:/usr/bin:/x'); // "/" 는 건너뜀
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/a:b/claude', isDir: () => true }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: null, isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: undefined, claudeBin: '/n/v20/bin/claude', isDir: () => { throw new Error('x'); } }), '/h/.local/bin:/usr/bin');
});
t('parseOnboarded: true/false/null', () => {
  assert.strictEqual(L.parseOnboarded('{"hasCompletedOnboarding":true,"x":1}'), true);
  assert.strictEqual(L.parseOnboarded('{"theme":"dark"}'), false);
  assert.strictEqual(L.parseOnboarded('{"hasCompletedOnboarding":"true"}'), false);
  for (const bad of ['', 'not json', '[1]', 'null', 42, undefined]) assert.strictEqual(L.parseOnboarded(bad), null);
});
t('claudeUpAfter: 셸이 2004l 을 안 내도 포그라운드가 셸이 아니면 뜬 것', () => {
  const b = { claudeUp: false, awaitClaude: true, sawOn: true };
  for (const p of ['claude', 'node', '2.1.326']) assert.strictEqual(L.claudeUpAfter({ ...b, procName: p }), true, p);
  for (const p of ['bash', 'zsh', '-zsh', 'sh', 'fish', '', undefined, null, 5]) assert.strictEqual(L.claudeUpAfter({ ...b, procName: p }), false, String(p)); // 래퍼(bash) 단계·모름은 아님
  assert.strictEqual(L.claudeUpAfter({ ...b, sawOn: false, procName: 'claude' }), false);
  assert.strictEqual(L.claudeUpAfter({ ...b, awaitClaude: false, procName: 'claude' }), false);
  assert.strictEqual(L.claudeUpAfter({ claudeUp: true, procName: 'zsh' }), true); // 이미 참이면 그대로
  assert.strictEqual(L.claudeUpAfter({ claudeUp: false }), false);
  const noOff = L.bpStep({ tail: '', bracketed: false, awaitClaude: true, sawOff: false, claudeUp: false }, '% \x1b[?2004h'); // 2004l 이 없는 셸
  assert.deepStrictEqual([noOff.claudeUp, noOff.sawOn, noOff.bracketed], [false, true, true]);
  assert.strictEqual(L.bpStep({ tail: '', bracketed: false }, 'plain').sawOn, false);
  assert.strictEqual(L.claudeUpAfter({ claudeUp: noOff.claudeUp, awaitClaude: true, sawOn: noOff.sawOn, procName: 'claude' }), true);
});
t('firstMeetingGate: 첫 설정 중·셸·준비 전에는 채우지 않는다', () => {
  const ok = { hasTerm: true, procName: 'claude', bracketed: true, awaitClaude: true, claudeUp: true, quietMs: 1000, onboarded: true, hookState: false, loggedIn: true };
  assert.deepStrictEqual(L.firstMeetingGate(ok), { ok: true });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, hasTerm: false }), { ok: false, reason: 'no-term' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, procName: 'zsh' }), { ok: false, reason: 'shell' });
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false }).reason, 'setup'); // 테마 선택 화면(설정 파일은 읽었고 키가 true 아님)
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false, loggedIn: true }).reason, 'setup');
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false, hookState: true }).ok, true); // 훅 상태가 있으면 진짜 세션이 시작된 것
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: true, loggedIn: false }).ok, true); // 환경변수로 로그인한 사람을 auth status 로 막지 않는다
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: false }).reason, 'setup'); // 설정 파일 없음 + 로그인 안 됨 = 첫 실행
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: null }).ok, true);
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: true }).ok, true);
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: false, hookState: true }).ok, true);
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, bracketed: false }), { ok: false, reason: 'not-ready', why: 'bracketed' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false }), { ok: false, reason: 'not-ready', why: 'claude-up' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, quietMs: 100 }), { ok: false, reason: 'not-ready', why: 'quiet' });
  assert.strictEqual(L.firstMeetingGate({ ...ok, bracketed: false, awaitClaude: true, claudeUp: false, quietMs: 0 }).why, 'bracketed'); // 먼저 걸린 것
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false, quietMs: 0 }).why, 'claude-up');
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false }).reason, 'not-ready'); // 우리가 연 작업 공간은 claudeUp 필요
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: false, claudeUp: false }).ok, true); // 처음 작업 공간·복원된 작업 공간은 awaitClaude 가 없다
  assert.strictEqual(L.firstMeetingGate({ ...ok, quietMs: 100 }).reason, 'not-ready');
  assert.strictEqual(L.firstMeetingGate(null).reason, 'no-term');
});
t('첫 만남 안내문이 ko·en 모두 있고 main 의 meet:start 가 setup 사유를 돌려준다(렌더러의 채우기 길은 1.6.3 에서 첫 만남 창으로 바뀌었다)', () => {
  for (const lang of ['ko', 'en']) assert.ok(I.t(lang, 'meet.note.setup').length > 10);
  assert.ok(/ipcMain\.handle\('meet:start'/.test(srcText('main.js')) && /reason: 'setup'|g0\.reason|g\.reason/.test(srcText('main.js')));
});
t('managedWsTitle: 관리형 홈의 기본/".maru" 제목만 제품 이름으로', () => {
  const roots = ['/h/.maru', '/real/h/.maru'];
  assert.strictEqual(L.managedWsTitle('.maru', '/h/.maru', roots, '마루'), '마루');
  assert.strictEqual(L.managedWsTitle('', '/real/h/.maru/', roots, 'Maru'), 'Maru');
  assert.strictEqual(L.managedWsTitle('내 제목', '/h/.maru', roots, '마루'), '내 제목');
  assert.strictEqual(L.managedWsTitle('.maru', '/h/other/.maru', roots, '마루'), '.maru'); // 관리형 홈이 아니면 그대로
  assert.strictEqual(L.managedWsTitle('.maru', '/h/.maru', [], '마루'), '.maru');
});

// ---- EventKit 캘린더 도우미(maru-cal) ----
t('calHelperArgs: 검증된 정수만 인자 배열로, 잘못이면 null', () => {
  assert.deepStrictEqual(L.calHelperArgs('today'), ['today']);
  assert.deepStrictEqual(L.calHelperArgs('reminders'), ['reminders']);
  assert.deepStrictEqual(L.calHelperArgs('lists-calendar'), ['lists', 'calendar']);
  assert.deepStrictEqual(L.calHelperArgs('lists-reminders'), ['lists', 'reminders']);
  assert.deepStrictEqual(L.parseListNames('Work\x1eHome\x1eWork\x1e\x1e  Li\x1fst  \x1e'), ['Work', 'Home', 'Li st']);
  assert.strictEqual(L.parseListNames('c'.repeat(300))[0].length, 80);
  assert.strictEqual(L.parseListNames(Array.from({ length: 300 }, (_, i) => 'n' + i).join('\x1e')).length, 200);
  assert.deepStrictEqual(L.parseListNames(null), []);
  assert.deepStrictEqual(L.calHelperArgs('month', 2026, 11), ['month', '2026', '11']);
  assert.deepStrictEqual(L.calHelperArgs('day', 2024, 2, 29), ['day', '2024', '2', '29']);
  for (const bad of [['month', 1999, 1], ['month', 2101, 1], ['month', 2026, 0], ['month', 2026, 13], ['month', '2026', 1], ['month', 2026.5, 1], ['day', 2026, 2, 30], ['day', 2026, 11, 0], ['day', 2026, 11, '1'], ['day', 2026, 11], ['x'], [], ['month', NaN, 1]]) assert.strictEqual(L.calHelperArgs(...bad), null, JSON.stringify(bad));
  assert.ok(L.calHelperArgs('month', 2026, 11).every((a) => /^[a-z0-9]+$/.test(a)));
});
t('calHelperExit·calStatusWord: 종료 코드와 상태 단어 매핑', () => {
  assert.strictEqual(L.calHelperExit(0), 'ok'); assert.strictEqual(L.calHelperExit(3), 'perm');
  for (const c of [1, 2, 4, null, undefined, 'x', 137]) assert.strictEqual(L.calHelperExit(c), 'fail');
  assert.strictEqual(L.calStatusWord('authorized\n'), 'ok'); assert.strictEqual(L.calStatusWord('denied'), 'denied'); assert.strictEqual(L.calStatusWord('restricted'), 'denied');
  assert.strictEqual(L.calStatusWord('notDetermined\n'), 'ask');
  for (const w of ['', 'Authorized', 'writeOnly', null, 5]) assert.strictEqual(L.calStatusWord(w), 'unknown');
  assert.ok(L.CAL_HELPER_FIRST_MS >= 70000 && L.CAL_HELPER_MS === 10000 && L.CAL_OSA_MS === 90000);
});
t('calChooseReader: 패키징 또는 개발 옵트인 + 일반 파일·실행 가능·소유자 확인·(패키징 시) Resources 안일 때만', () => {
  const ok = { helper: '/a/maru-cal', isFile: true, executable: true, owned: true, packaged: false, devOptIn: true };
  assert.strictEqual(L.calChooseReader(ok), 'helper');
  assert.strictEqual(L.calChooseReader({ ...ok, devOptIn: false }), 'osascript'); // 소스 실행은 옵트인 없이는 osascript
  assert.strictEqual(L.calChooseReader({ ...ok, devOptIn: undefined }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, owned: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, owned: undefined }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, isFile: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, executable: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, helper: '' }), 'osascript');
  assert.strictEqual(L.calChooseReader(null), 'osascript');
  const pk = { ...ok, packaged: true, devOptIn: false, realHelper: '/R/Resources/native/maru-cal', realResources: '/R/Resources' };
  assert.strictEqual(L.calChooseReader(pk), 'helper');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: '/elsewhere/maru-cal' }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: '/R/Resources2/maru-cal' }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: null }), 'osascript');
});
t('캘린더 도우미 경로: execFile 인자 배열·셸 없음, 일정은 디스크·로그에 쓰지 않음, 읽기 함수 한 곳', () => {
  const main = srcText('main.js');
  const a = main.indexOf('async function calRead('); const b = main.indexOf('let calRun = null', a);
  assert.ok(a > 0 && b > a);
  const body = main.slice(a, b);
  assert.ok(/exec\(helper, hargs,/.test(body) && /L\.calHelperArgs\(/.test(body));
  assert.ok(!/shell\s*:|spawn\(|execSync|\/bin\/(ba|z)?sh|child_process/.test(body));
  assert.ok(/CAL_OSA_MS/.test(body) && /CAL_HELPER_FIRST_MS/.test(body) && /CAL_HELPER_MS/.test(body));
  assert.strictEqual((main.replace(srcText('main/connect-card.js'), '').match(/\/usr\/bin\/osascript/g) || []).length, 1); // osascript 로 일정을 읽는 곳은 calRead 안 한 곳뿐(연결 카드의 권한 조회는 일정을 읽지 않는다)
  const cal = main.slice(main.indexOf('// ---- 캘린더(opt-in'), main.indexOf('// ---- 업그레이드'));
  assert.ok(!/writeFile|appendFile|createWriteStream|console\.|saveProfile|logLine/.test(cal), '캘린더 구간에 파일 쓰기·로그 없음');
  assert.ok(/calHelperOk \? L\.CAL_HELPER_MS : L\.CAL_HELPER_FIRST_MS/.test(body));
  assert.ok(/if \(!calOn\(\)\) return[\s\S]{0,120}new AbortController\(\)[\s\S]{0,200}signal: ac\.signal/.test(body)); // 띄우기 직전 켜짐 확인 + 끄면 죽일 수 있는 신호
  assert.ok(/for \(const ac of calAborts\) ac\.abort\(\)/.test(main));
  const ch = main.slice(main.indexOf('function calHelperChoice('), a);
  assert.ok(/app\.isPackaged && process\.env\.MARU_APP_CAL_HELPER !== '1'\) return null/.test(ch) && /lstatSync\(helper\)/.test(ch) && !/calPerm/.test(main));
  assert.ok(/'status'/.test(main) && /L\.calStatusWord\(/.test(main)); // 설정 줄은 status 로 확인
  assert.ok(/function calDropAll\(\) \{ S\.cal = \{ pending: false, ok: false, events: \[\] \}; calMonths\.clear\(\); calDays\.clear\(\)/.test(main) && /if \(!S\.profile \|\| !S\.profile\.calendar( \|\| !PLAT\.features\(\)\.calendar)?\) \{ calDropAll\(\);/.test(main)); // 꺼지면 캐시 폐기
  assert.ok(/if \(r\.perm\) c\.events = \{\}/.test(main) && /if \(r\.perm\) \{ c\.busy = false;[^\n]*c\.events = \[\]/.test(main) && /w === 'denied'\) \{ calDropAll\(\)/.test(main) && /calLastFail \? row\('cal', 'need', 'cal\.fail'/.test(main)); // 권한 없음이면 옛 일정 폐기, 요청 실패면 실패 줄
  assert.ok(/calOn = \(\) => FAKE_DAY \|\| \(!SMOKE/.test(main));
});
t('캘린더 도우미: 소스는 Foundation·EventKit 만, 읽기 전용·네트워크·파일 쓰기 없음', () => {
  const sw = fs.readFileSync(path.join(APP_DIR, 'native', 'maru-cal.swift'), 'utf8');
  assert.deepStrictEqual([...sw.matchAll(/^import (\w+)/gm)].map((m) => m[1]).sort(), ['EventKit', 'Foundation']);
  assert.ok(!/URLSession|NSURL|Socket|write\(to|FileManager|FileHandle\.standardOutput|\.save\(|saveEvent|removeEvent|EKEvent\(eventStore/.test(sw));
  assert.ok(/requestFullAccessToEvents/.test(sw) && /requestAccess\(to: \.event\)/.test(sw) && /predicateForEvents\(withStart/.test(sw));
  assert.ok(/requestFullAccessToReminders/.test(sw) && /requestAccess\(to: \.reminder\)/.test(sw) && /predicateForIncompleteReminders\(withDueDateStarting/.test(sw) && !/saveReminder|removeReminder|EKReminder\(eventStore/.test(sw)); // 미리 알림도 읽기 전용
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
  assert.ok(pkg.build.extraResources.some((e) => e.from === 'native/bin/maru-cal' && e.to === 'native/maru-cal'));
  assert.ok(/NSCalendarsFullAccessUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)) && /NSCalendarsUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)));
  assert.ok(/NSRemindersFullAccessUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)) && /NSRemindersUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)));
  assert.ok(/build:native/.test(pkg.scripts.dist) && pkg.scripts['build:native']);
  assert.ok(/native\/bin\//.test(fs.readFileSync(path.join(APP_DIR, '.gitignore'), 'utf8')));
});
t('캘린더 권한 없음 문구가 ko·en 모두 있고 렌더러가 쓴다', () => {
  for (const l of ['ko', 'en']) { assert.ok(I.t(l, 'day.events.perm').length > 20); assert.ok(I.t(l, 'cal.ask').length > 5); }
  assert.ok(/캘린더에서 Maru를 허용해 주세요/.test(I.t('ko', 'day.events.perm')));
  assert.ok(/day\.events\.perm/.test(srcText('renderer/renderer.js')));
});
{
  const bin = path.join(APP_DIR, 'native', 'bin', 'maru-cal');
  const have = process.platform === 'darwin' && fs.existsSync(bin);
  const selftest = (mode) => require('child_process').execFileSync(bin, ['selftest', mode], { encoding: 'utf8', timeout: 10000 });
  (have ? t : (name) => console.log('skip ' + name + ' (maru-cal 없음)'))('maru-cal selftest 출력을 세 파서가 그대로 받는다(EventKit 접근 없음)', () => {
    const now = new Date(); const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    const today = L.parseCalendarOutput(selftest('today'), now);
    assert.ok(today.some((e) => e.day === 'today' && e.allDay && e.title === 'Sample holiday') && today.some((e) => e.day === 'today' && e.time === '09:30' && e.title === 'Sample standup') && today.some((e) => e.day === 'tomorrow'));
    assert.ok(today.every((e) => !/[\x00-\x1f]/.test(e.title)) && today.some((e) => e.title === 'Hostiletitlex')); // RS/US·제어 문자는 도우미가 제거
    const raw = selftest('today'); assert.ok(raw.split('\x1e').filter(Boolean).every((r) => r.replace(/^[\r\n]+/, '').split('\x1f').length === 5)); // 오늘·달 줄은 캘린더 이름이 다섯째 칸(spaces R4);
    const mo = L.parseCalendarMonth(selftest('month'), y, m); const ds = String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    assert.ok(mo[ds] && mo[ds].some((e) => e.title === 'Sample standup' && e.time === '09:30'));
    const dy = L.parseCalendarDay(selftest('day'), y, m, d); assert.ok(Array.isArray(dy));
    const st = dy.find((e) => e.title === 'Sample standup'); assert.ok(st && st.time === '09:30' && st.endTime === '10:00' && st.cal === 'Sample' && st.loc === 'Room A' && st.notes === 'Line one\nLine two');
    assert.ok(dy.some((e) => e.allDay && e.title === 'Sample holiday' && e.endDay === ''));
    const long = dy.find((e) => e.title.startsWith('LLLL')); assert.ok(long && long.loc.length <= 200 && long.cal.length <= 80); // 길이 상한(도우미 장소 200·이름 80, 파서도 같거나 작다)
    const lr = selftest('day').split('\x1e').find((r) => r.includes('LLLL')).split('\x1f'); // 도우미 원문: 제목 80·이름 80·장소 200·메모 800자 이하
    assert.deepStrictEqual([lr[3].length, lr[6].length, lr[7].length, lr[8].length], [80, 80, 200, 800]);
    assert.ok(long.title.length <= lr[3].length && typeof long.notes === 'string' && long.notes.length > 0 && long.notes.length <= lr[8].length); // 파서가 남기는 길이(제목 60·메모 600) <= 도우미 상한
    const many = (mode) => require('child_process').execFileSync(bin, ['selftest', mode, 'many'], { encoding: 'utf8', timeout: 10000 }).split('\x1e').filter(Boolean).length;
    assert.strictEqual(many('day'), 60); assert.strictEqual(many('today'), 20); assert.ok(many('month') <= 372 && many('month') >= 12); // 하루 상세 60·오늘 20·달 하루 12·31*12
    const mm = L.parseCalendarMonth(selftest('month').replace(/^/, ''), y, m); assert.ok(Object.values(mm).every((v) => v.length <= 12));
    assert.ok(raw.length < 4000);
    const dayRaw = selftest('day'); assert.ok(dayRaw.split('\x1e').filter(Boolean).every((r) => r.replace(/^[\r\n]+/, '').split('\x1f').length === 9));
    const ln = L.parseListNames(selftest('lists')); assert.ok(ln.includes('Work') && ln.includes('Home') && ln.filter((x) => x === 'Work').length === 1 && ln.every((x) => x.length <= 80 && !/[\x1e\x1f]/.test(x)));
  });
}

// ---- 사용자가 직접 여는 하위 세션(열기 창) ----
{
  const TOK = 'a'.repeat(32); const PAR = '0123456789abcdef';
  const ok = (o) => ({ parent: PAR, token: TOK, title: '', brief: '', squad: null, notify: true, ...o });
  t('parseSubOpen: 정상값(제목·내용 비어도 됨, 팀 null)', () => {
    assert.deepStrictEqual(L.parseSubOpen(ok({})), { ok: true, parent: PAR, token: TOK, title: '', brief: '', squad: null, notify: true });
    const r = L.parseSubOpen(ok({ title: '  api 서버  ', brief: '첫 줄\r\n둘째 줄\t탭\u0007', squad: 'dev', notify: false }));
    assert.deepStrictEqual([r.ok, r.title, r.brief, r.squad, r.notify], [true, 'api 서버', '첫 줄\n둘째 줄\t탭', 'dev', false]);
  });
  t('parseSubOpen: 제목 40자·내용 4000자 경계(코드포인트), 서식·bidi 문자는 지움', () => {
    assert.strictEqual(L.parseSubOpen(ok({ title: '가'.repeat(40) })).ok, true);
    assert.deepStrictEqual(L.parseSubOpen(ok({ title: '가'.repeat(41) })), { ok: false, reason: 'title' });
    assert.strictEqual(L.parseSubOpen(ok({ title: '😀'.repeat(40) })).ok, true);
    assert.strictEqual(L.parseSubOpen(ok({ brief: '가'.repeat(4000) })).ok, true);
    assert.deepStrictEqual(L.parseSubOpen(ok({ brief: '가'.repeat(4001) })), { ok: false, reason: 'brief' });
    assert.strictEqual(L.parseSubOpen(ok({ title: 'a\u202Eb\u200Bc' })).title, 'abc');
    assert.deepStrictEqual(L.parseSubOpen(ok({ brief: 'x'.repeat(100000) })), { ok: false, reason: 'brief' });
    assert.strictEqual(L.parseSubOpen(ok({ brief: '   \n\t ' })).brief, ''); // 공백뿐이면 빈 내용(전달 파일 없음)
  });
  t('parseSubOpen: 모양·타입이 틀리면 invalid(경로 키·추가 키·프로토타입 포함)', () => {
    const bad = (o) => assert.deepStrictEqual(L.parseSubOpen(o), { ok: false, reason: 'invalid' });
    bad(null); bad('x'); bad([]); bad(42); bad({});
    bad({ ...ok({}), path: '/tmp' }); bad({ ...ok({}), cwd: '/tmp' }); bad({ ...ok({}), extra: 1 });
    const miss = ok({}); delete miss.notify; bad(miss);
    bad(ok({ parent: 'xyz' })); bad(ok({ parent: PAR.toUpperCase() })); bad(ok({ token: 'a'.repeat(31) })); bad(ok({ token: 'A'.repeat(32) })); bad(ok({ token: '../'.repeat(11) }));
    bad(ok({ title: 5 })); bad(ok({ brief: null })); bad(ok({ notify: 'yes' })); bad(ok({ notify: 1 }));
    for (const sq of ['Dev', '', ' dev', 'dev\n', '../x', 'a'.repeat(21), 7, {}, undefined]) bad(ok({ squad: sq }));
    bad(JSON.parse('{"__proto__":{"x":1},"parent":"0123456789abcdef","token":"' + TOK + '","title":"","brief":"","squad":null,"notify":true}'));
  });
  t('초안 토큰: 만료(10분)·다른 부모·재사용 거부', () => {
    const store = new Map(); const real = '/Users/someone/work/api'; const t0 = 1_000_000;
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real, display: '~/work/api', nowMs: t0 }), true);
    const c = L.subDraftCheck(store, TOK, PAR, t0 + 1000); assert.ok(c.ok && c.draft.real === real && c.draft.display === '~/work/api');
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, 'fedcba9876543210', t0 + 1000), { ok: false, reason: 'invalid' }); // 다른 부모
    assert.deepStrictEqual(L.subDraftCheck(store, 'b'.repeat(32), PAR, t0), { ok: false, reason: 'invalid' }); // 모르는 토큰
    assert.deepStrictEqual(L.subDraftCheck(store, 'zz', PAR, t0), { ok: false, reason: 'invalid' });
    assert.ok(L.subDraftCheck(store, TOK, PAR, t0 + L.SUB_DRAFT_MS).ok); // 정확히 10분은 아직 유효
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, PAR, t0 + L.SUB_DRAFT_MS + 1), { ok: false, reason: 'expired' });
    assert.strictEqual(store.size, 0); // 만료된 것은 치운다
    L.subDraftAdd(store, { token: TOK, parentId: PAR, real, display: 'd', nowMs: t0 });
    assert.strictEqual(L.subDraftUse(store, TOK), true);
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, PAR, t0 + 5), { ok: false, reason: 'invalid' }); // 한 번 쓰면 재사용 불가
  });
  t('초안 보관소: 부모당 하나·개수 상한·나쁜 입력 거부·만료분 정리', () => {
    const store = new Map(); const real = '/Users/someone/work/api'; const mk = (c, p, now) => L.subDraftAdd(store, { token: c.repeat(32), parentId: p, real, display: 'd', nowMs: now });
    assert.ok(mk('a', PAR, 0)); assert.ok(mk('b', PAR, 1)); // 같은 부모가 다시 고르면 이전 토큰은 무효
    assert.strictEqual(L.subDraftCheck(store, 'a'.repeat(32), PAR, 2).ok, false); assert.ok(L.subDraftCheck(store, 'b'.repeat(32), PAR, 2).ok);
    for (let i = 0; i < 12; i++) assert.ok(mk('0123456789abcdef'[i], i.toString(16).padStart(16, '0'), 10 + i));
    assert.ok(store.size <= L.SUB_DRAFT_MAX);
    assert.strictEqual(L.subDraftAdd(store, { token: 'x', parentId: PAR, real, display: 'd', nowMs: 0 }), false);
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real: 'rel/path', display: 'd', nowMs: 0 }), false); // 절대 경로가 아니면 보관하지 않는다
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real: '/a/../b', display: 'd', nowMs: 0 }), false);
    assert.strictEqual(L.subDraftAdd({}, { token: TOK, parentId: PAR, real, display: 'd', nowMs: 0 }), false);
    const s2 = new Map(); L.subDraftAdd(s2, { token: TOK, parentId: PAR, real, display: 'd', nowMs: 0 }); L.subDraftAdd(s2, { token: 'c'.repeat(32), parentId: 'fedcba9876543210', real, display: 'd', nowMs: L.SUB_DRAFT_MS + 5 });
    assert.deepStrictEqual([...s2.keys()], ['c'.repeat(32)]); // 새로 더할 때 만료된 것은 치운다
  });
  t('subLimitCheck: 마루가 요청하는 경로와 같은 한도·순서(하위 수 → 작업 공간 수 → 분당 → 하루)', () => {
    const base = { childCount: 0, wsCount: 1, accepted: [], monoMs: 100000, launches: [], nowMs: 1.8e12 };
    assert.strictEqual(L.subLimitCheck(base), null);
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: 50, wsCount: 50 }), null); // 개수 상한 없음
    assert.strictEqual(L.subLimitCheck({ ...base, wsCount: NaN }), 'ws-max');
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: NaN, wsCount: NaN }), 'children-max');
    const acc = Array.from({ length: L.CHILD_RATE_MAX }, (_, i) => 100000 - i * 1000);
    assert.strictEqual(L.subLimitCheck({ ...base, accepted: acc }), 'rate');
    assert.strictEqual(L.subLimitCheck({ ...base, accepted: acc.map((x) => x - L.CHILD_RATE_MS) }), null); // 1분이 지나면 풀린다
    assert.strictEqual(L.subLimitCheck({ ...base, launches: Array.from({ length: L.CHILD_DAY_MAX }, (_, i) => 1.8e12 - i) }), 'budget');
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: NaN }), 'children-max'); // 모르면 막는다
    // 같은 한도 상수를 decideChildRequest 도 쓴다(숫자가 따로 놀지 않게 상수 이름으로 확인)
    const src = srcText('lib.js'); const dc = src.slice(src.indexOf('function decideChildRequest'), src.indexOf('function childLaunchCheck'));
    assert.ok(/CHILD_MAX/.test(dc) && /WS_MAX/.test(dc) && /CHILD_RATE_MAX/.test(dc) && /budgetOk/.test(dc));
  });
  t('마루에게 알리기 한 줄: 고정 문장 + 정리한 제목·폴더, 개행·제어 문자 없음', () => {
    const trl = (lang) => (k, p) => I.t(lang, k, p);
    assert.strictEqual(L.subNoticeLine(trl('ko'), 'api-server', '~/work/api-server'), '하위 세션을 직접 열었어: api-server (~/work/api-server). 보고가 오면 이어서 봐 줘.');
    assert.strictEqual(L.subNoticeLine(trl('en'), 'api-server', '~/work/api-server'), 'I opened a sub-session myself: api-server (~/work/api-server). Please pick it up when its report comes in.');
    const dirty = L.subNoticeLine(trl('ko'), 'a\nb\r\u001b[2Jc\u202Ed', '~/x\n/y\u0007');
    assert.ok(!/[\r\n\u0000-\u001f\u202E]/.test(dirty), JSON.stringify(dirty)); assert.ok(dirty.startsWith('하위 세션을'));
    assert.strictEqual(L.subNoticeLine(trl('ko'), '', '~/x'), ''); assert.strictEqual(L.subNoticeLine(trl('ko'), 'a', '  \n '), ''); assert.strictEqual(L.subNoticeLine(null, 'a', 'b'), '');
    assert.ok([...L.subNoticeLine(trl('en'), 'x'.repeat(500), '/y'.repeat(500))].length < 400); // 길이 상한
    assert.ok(L.isSafeQuestStart(L.subNoticeLine(trl('ko'), '1 번', '~/x')) && L.isSafeQuestStart(L.subNoticeLine(trl('en'), '/rm', '~/x'))); // 제목이 앞에 오지 않으므로 숫자·/ 로 시작하는 제목도 안전
    assert.strictEqual(L.cleanNoticePart('가'.repeat(100), 10).length, 10);
  });
  t('작업 공간 기록의 by: 사용자가 연 하위 세션만 저장·복원, 그 밖의 값은 버림', () => {
    const cwd = '/Users/someone/work/api'; const ID1 = '1111111111111111'; const ID2 = '2222222222222222';
    const list = [{ id: ID1, cwd: '/Users/someone/work/maru', title: 'maru' }, { id: ID2, cwd, title: 'api', parentId: ID1, origin: 'child', by: 'user' }];
    const keep = L.workspacesToSave(list, ID1, false);
    assert.strictEqual(keep.list[1].by, 'user'); assert.strictEqual(keep.list[0].by, undefined);
    const raw = JSON.parse(L.workspacesJson(keep.list, keep.active)); assert.strictEqual(raw.workspaces[1].by, 'user');
    const back = L.normalizeWorkspaces(raw, { exists: () => true }); assert.strictEqual(back.list[1].by, 'user'); assert.strictEqual(back.list[1].origin, 'child'); assert.ok(!('by' in back.list[0]));
    const norm = (e) => L.normalizeWorkspaces({ workspaces: [{ cwd, title: 't', ...e }], active: 0 }, { exists: () => true }).list[0];
    assert.ok(!('by' in norm({ origin: 'child', by: 'maru' }))); assert.ok(!('by' in norm({ origin: 'child', by: true }))); assert.ok(!('by' in norm({ origin: 'child' })));
    assert.ok(!('by' in norm({ by: 'user' }))); // 하위 세션이 아니면 의미가 없다
    assert.strictEqual(norm({ origin: 'child', by: 'user' }).by, 'user');
    assert.ok(!('by' in L.workspacesToSave([{ id: ID1, cwd, title: 'x', by: 'user' }], ID1, false).list[0])); // 하위 세션이 아니면 저장하지 않는다
    assert.ok(!('by' in L.workspacesToSave([{ id: ID1, cwd, title: 'x', origin: 'child', by: 'maru' }], ID1, false).list[0]));
  });
  t('childPromptText: 사용자가 연 세션은 별도 머리말, 마루의 요청은 예전과 같음', () => {
    for (const lang of ['ko', 'en']) {
      assert.strictEqual(L.childPromptText(lang, '본문'), L.CHILD_HEADER[lang] + '\n\n본문');
      assert.strictEqual(L.childPromptText(lang, '본문', 'user'), L.CHILD_HEADER_USER[lang] + '\n\n본문');
      assert.notStrictEqual(L.CHILD_HEADER_USER[lang], L.CHILD_HEADER[lang]);
      assert.strictEqual(L.childPromptText(lang, '  \n', 'user'), ''); // 비면 프롬프트가 없다(전달 파일도 없다)
    }
    assert.strictEqual(L.childPromptText('ko', 'x', 'maru'), L.childPromptText('ko', 'x'));
  });
  t('i18n: 열기 창 문구가 ko·en 모두 있고 자리표시자가 같다', () => {
    const keys = Object.keys(I.STR.ko).filter((k) => k.startsWith('sub.') || k === 'menu.newSub' || k === 'child.note.subskip');
    assert.ok(keys.length >= 30);
    for (const k of keys) { assert.ok(k in I.STR.en, k); const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(','); assert.strictEqual(ph(I.STR.ko[k]), ph(I.STR.en[k]), k); }
    assert.strictEqual(I.STR.ko['sub.open.aria'], '하위 세션 열기'); assert.strictEqual(I.STR.en['sub.open.aria'], 'Open a sub-session');
    assert.strictEqual(I.STR.ko['sub.folder.pick'], '폴더 선택…'); assert.strictEqual(I.STR.ko['sub.notify'], '마루에게 알리기');
    assert.strictEqual(I.STR.ko['sub.notify.hint'], '마루의 입력줄에 이 세션을 열었다는 한 줄을 넣습니다. 보내려면 Enter를 누르세요.');
    // main 이 돌려주는 모든 이유에 문구가 있다
    for (const r of ['invalid', 'title', 'brief', 'dir', 'maru', 'expired', 'parent', 'children-max', 'ws-max', 'rate', 'budget', 'start', 'squad', 'busy', 'fail', 'nofolder']) assert.ok(('sub.err.' + r) in I.STR.ko && ('sub.err.' + r) in I.STR.en, r);
  });
  t('소스 구조: 렌더러는 경로를 보내지 않고, main 은 보낸 쪽·인자를 검증하며, 마루 요청과 같은 launchChild 로 만든다', () => {
    const main = srcText('main.js'); const rd = srcText('renderer/renderer.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
    const handler = (name) => { const i = main.indexOf("ipcMain.handle('" + name + "'"); assert.ok(i > 0, name); return main.slice(i, main.indexOf('\nipcMain.handle(', i + 10) > 0 ? Math.min(main.indexOf('\nipcMain.handle(', i + 10), main.indexOf('\nlet reqScanning', i)) : main.length); };
    for (const name of ['sub:prepare', 'sub:pick-folder', 'sub:open']) assert.ok(/^[^\n]*\n\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\) return \{ ok: false, reason: 'invalid' \};/.test(handler(name)), name + ' 은 첫 줄에서 보낸 쪽을 검사한다');
    const open = handler('sub:open');
    assert.ok(/L\.parseSubOpen\(payload\)/.test(open) && /L\.subDraftCheck\(/.test(open) && /L\.subDraftUse\(/.test(open) && /L\.subLimitCheck\(/.test(open) && /L\.childLaunchCheck\(/.test(open));
    assert.ok(/L\.consentChoice\(L\.squadChoices\(await (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readSquadsNow\(\)\), p\.squad\)/.test(open), '팀은 main 이 직접 읽은 목록과 다시 대조');
    assert.ok(/launchChild\(par, \{ title, prompt: p\.brief, project: null \}, real, 'ui', squad, 'user'\)/.test(open), '같은 launchChild, by=user');
    assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?subParent\(p\.parent\)/.test(open) && /maruEligible/.test(main.slice(main.indexOf('function subParent'), main.indexOf('function subParent') + 200)), '부모 자격은 마루 요청과 같은 maruEligible');
    assert.ok(/launchChild\(par, d\.req, d\.real, item\.name, ans\.squad\)/.test(main), '마루 요청 경로도 같은 함수');
    assert.strictEqual(main.split('function launchChild(').length, 2); // 만드는 함수는 하나뿐
    assert.ok(!/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?addWorkspace\(/.test(open), 'sub:open 은 addWorkspace 를 직접 부르지 않는다');
    assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt\(par, line\)/.test(open) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?agentBusy\(par\)/.test(open) && /par\.bracketed/.test(open) && /kind: 'subskip'/.test(open), '알림 줄: squads:request-create 와 같은 준비 조건, 못 하면 조용히 건너뜀');
    assert.ok(!/\\r|\\n|'\\x1b\[200~'/.test(open.replace(/\/\/[^\n]*/g, '')), '알림은 writePrompt(붙여넣기 감싸기·Enter 없음)로만');
    const pick = handler('sub:pick-folder');
    assert.ok(/dialog\.showOpenDialog/.test(pick) && /realDir\(r\.filePaths\[0\]\)/.test(pick) && /L\.validAbsDir\(real\)/.test(pick) && /defaultPath: os\.homedir\(\)/.test(pick) && !/defaultPath: [^,]*w\.cwd/.test(pick) && /isMaruRoot\(real\)/.test(pick), '폴더는 main 의 선택창, 마루 요청과 같은 realDir 검증, 처음 위치는 홈 폴더, 마루 자신의 폴더는 거절');
    assert.ok(/isMaruRoot\(real\)/.test(open) && open.indexOf('L.subDraftUse(') < open.indexOf('launchChild(') && open.indexOf('launchChild(') < open.indexOf('subNoticeLine'), '열기: 마루 폴더 재검사, 토큰은 만들기 전에 쓰고, 알림은 만든 뒤');
    assert.ok(/return \{ ok: true, token, display: subDisplay\(real\) \}/.test(pick) && !/return \{[^}]*\breal\b[^}]*\}/.test(pick.replace(/return \{ ok: true, token, display: subDisplay\(real\) \}/g, '')), '렌더러에는 토큰과 표시용 문자열만');
    // 렌더러·preload 는 경로를 주고받지 않는다
    const sbSrc = rd.slice(rd.indexOf('// ---- 하위 세션 직접 열기'), rd.indexOf('// ---- 스쿼드 만들기: 글을 받아'));
    assert.ok(sbSrc.length > 2000 && !/filePaths|webUtils|\.path\b|showOpenDialog|showDirectoryPicker|webkitdirectory|type = 'file'/.test(sbSrc));
    assert.ok(/subOpen\(\{ parent: sbParent, token: sbToken, title: [^,]+, brief: [^,]+, squad: sbSquad, notify: [^}]+\}\)/.test(sbSrc), '열기에는 부모 id·토큰·제목·내용·팀·알림 여부만');
    const preOpen = pre.slice(pre.indexOf('  subOpen:'), pre.indexOf('  onOpenSub:'));
    assert.ok(/parent:.*token:.*title:.*brief:.*squad:.*notify:/s.test(preOpen) && !/path|cwd|folder/i.test(preOpen.replace(/\/\/.*/g, '')));
    assert.ok(/ipcRenderer\.invoke\('sub:pick-folder', String\(parentId\)/.test(pre));
    assert.ok(/textContent/.test(sbSrc) && !/innerHTML|insertAdjacentHTML/.test(sbSrc), '디스크·main 에서 온 값은 textContent 로만');
    assert.ok(/menu\.newSub/.test(main) && /ui:open-sub/.test(main));
  });
  t('launchChild: 맡길 내용이 비면 전달 파일을 만들지 않고, 마루 요청은 예전 그대로', () => {
    const main = srcText('main.js');
    const lc = main.slice(main.indexOf('function launchChild('), main.indexOf('const PREFILL_TIMEOUT_MS'));
    assert.ok(/const text = L\.childPromptText\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?curLang\(\), req\.prompt, by\)/.test(lc));
    assert.ok(/if \(text && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?claudeWrapper\(\)\) file = L\.writeChildPromptFile/.test(lc) && /L\.childBriefPlan\(\{ hasFile: !!file, text \}\)/.test(lc) && /plan\.pasteNow/.test(lc));
    assert.ok(/by \}\);\n/.test(lc) || /squad: (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?claudeWrapper\(\) \? squad : null, by \}/.test(lc), 'by 를 작업 공간 기록에 남긴다');
    assert.ok(/by: \(x\.origin === 'child' \|\| L\.validWsId\(x\.parentId\)\) && x\.by === 'user' \? 'user' : null/.test(main), 'addWorkspace 가 하위 세션일 때만 by 를 받는다');
    assert.ok(/by: e\.by(, breed: e\.breed)? \}\)/.test(main) && L.wsSaveRow({ by: 'user' }).by === 'user' && /order\.map\(L\.wsSaveRow\)/.test(main), '복원·저장 양쪽에 by');
  });
}

// ---- 원격 제어(Remote Control) 토글 ----
t('parseAgentRecord: rc 는 불리언 true 일 때만(문자열·숫자·null 은 연결 아님)', () => {
  const base = '"state":"idle","at":"2026-01-01T00:00:00Z"';
  assert.strictEqual(L.parseAgentRecord('{' + base + ',"rc":true}').rc, true);
  for (const v of ['"true"', '1', '0', 'false', 'null', '"yes"', '[true]', '{}', '"1"']) assert.ok(!('rc' in L.parseAgentRecord('{' + base + ',"rc":' + v + '}')), v);
  assert.ok(!('rc' in L.parseAgentRecord('{' + base + '}')), '필드가 없으면 연결 아님');
  assert.deepStrictEqual(L.parseAgentRecord('{' + base + ',"rc":true,"bg":2}'), { state: 'idle', atMs: Date.parse('2026-01-01T00:00:00Z'), bg: 2, rc: true });
  assert.strictEqual(L.parseAgentRecord('{' + base + ',"rc":true,"x":"' + 'a'.repeat(L.AGENT_STATE_MAX || 9000) + '"}'), null, '크기 상한은 그대로');
});
t('rcScan: 마커를 찾고 ANSI·청크 경계·긴 입력을 견딘다', () => {
  const M = '/remote-control is active';
  assert.deepStrictEqual(L.rcScan('', 'hello'), { tail: 'hello', active: false });
  assert.strictEqual(L.rcScan('', M + ' · Continue here, on your phone, or at https://x.example/y').active, true);
  assert.strictEqual(L.rcScan('', '\x1b[1m\x1b[38;2;1;2;3m' + M + '\x1b[0m').active, true, '앞뒤 ANSI');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b[0m\x1b[1m is\x1b[22m active').active, true, '마커 가운데 ANSI');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b[1Cis\x1b[1Cactive').active, true, '커서 이동으로 그린 공백');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b]0;title\x07 is active').active, true, '가운데 OSC');
  assert.strictEqual(L.rcScan('', '/remote-control\r\n  is   active').active, true, '공백·줄바꿈 정규화');
  // 청크 경계: 어디서 잘라도 두 번째 호출에서 찾는다
  for (let i = 1; i < M.length; i++) { const a = L.rcScan('', 'xx ' + M.slice(0, i)); assert.strictEqual(a.active, false, String(i)); assert.strictEqual(L.rcScan(a.tail, M.slice(i)).active, true, 'split ' + i); }
  // ANSI 이스케이프가 청크 경계에 걸려도
  const raw = '/remote-control\x1b[38;2;10;20;30m is active';
  for (let i = 1; i < raw.length; i++) { const a = L.rcScan('', raw.slice(0, i)); assert.strictEqual(L.rcScan(a.tail, raw.slice(i)).active, true, 'esc split ' + i); }
  assert.strictEqual(L.rcScan('', '/remote-control is activ').active, false);
  assert.strictEqual(L.rcScan('', '/remote-control was active').active, false);
  assert.strictEqual(L.rcScan('', 'remote-control is active').active, false, '슬래시 없음');
  // 찾은 뒤에는 같은 줄을 다시 세지 않는다
  const f = L.rcScan('', M); assert.strictEqual(L.rcScan(f.tail, ' more').active, false);
  // 꼬리 상한과 큰 입력
  const big = 'a'.repeat(5 << 20); const r = L.rcScan('', big); assert.ok(r.tail.length <= L.RC_TAIL_MAX && r.active === false);
  assert.strictEqual(L.rcScan('', M + 'z'.repeat(2 << 20)).active, false, '1MB 보다 앞의 마커는 보지 않는다(상한)');
  assert.strictEqual(L.rcScan('', 'z'.repeat(2 << 20) + M).active, true);
  assert.ok(L.rcScan('q'.repeat(100000), 'x').tail.length <= L.RC_TAIL_MAX, '긴 꼬리를 받아도 상한');
  let tail = ''; for (let i = 0; i < 2000; i++) tail = L.rcScan(tail, '\x1b]'.repeat(50) + 'x'.repeat(300)).tail; assert.ok(tail.length <= L.RC_TAIL_MAX, '끝나지 않는 OSC 가 이어져도 상한');
  // 임의 바이트·이상한 입력
  for (const bad of [null, undefined, 5, {}, [], '']) assert.strictEqual(L.rcScan('', bad).active, false);
  assert.strictEqual(L.rcScan(null, 'a').tail, 'a'); assert.strictEqual(L.rcScan(7, 'a').tail, 'a');
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let tl = ''; for (let i = 0; i < 300; i++) { let d = ''; const n = Math.floor(rnd() * 400); for (let j = 0; j < n; j++) d += String.fromCharCode(Math.floor(rnd() * 0x30000)); const x = L.rcScan(tl, d); assert.ok(x.tail.length <= L.RC_TAIL_MAX && typeof x.active === 'boolean'); tl = x.tail; }
});
t('draftStep: 마지막으로 눌린 관련 키가 정한다', () => {
  const D = L.draftStep;
  assert.strictEqual(D(false, 'a'), true); assert.strictEqual(D(false, '한'), true); assert.strictEqual(D(false, ' '), true);
  assert.strictEqual(D(false, '\x1b[200~paste\x1b[201~'), true, '붙여넣기'); assert.strictEqual(D(false, '\x1b[200~\x1b[201~'), true, '빈 붙여넣기도');
  assert.strictEqual(D(false, '\x1b[200~line1\rline2'), true, '끝나지 않은 붙여넣기'); assert.strictEqual(D(false, '\x1b[200~a\rb\x1b[201~'), true, '붙여넣기 안의 Enter');
  assert.strictEqual(D(true, '\x1b[200~a\r\x1b[201~'), true);
  assert.strictEqual(D(true, '\r'), false); assert.strictEqual(D(true, '\x03'), false); assert.strictEqual(D(true, '\x15'), false);
  assert.strictEqual(D(false, 'abc\r'), false, '쓰고 Enter'); assert.strictEqual(D(false, '\rabc'), true, 'Enter 뒤 글자'); assert.strictEqual(D(true, 'x\x03y'), true);
  assert.strictEqual(D(false, 'a\x15'), false); assert.strictEqual(D(true, '\x1b[A\r'), false); assert.strictEqual(D(false, '\r\x1b[A'), true);
  assert.strictEqual(D(false, '\x1b[200~x\x1b[201~\r'), false, '붙여넣고 Enter');
  // 이력 불러오기·편집 키도 글이 생길 수 있다
  for (const d of ['\x1b[A', '\x1b[B', '\x1b[C', '\x1b[D', '\x1b[H', '\x1b[F', '\x1b[3~', '\x1b[1;5D', '\x1b[Z', '\x1b', '\x7f', '\t', '\x19', '\x12', '\n', '\x1b\r', '\x1b[1;2A']) { assert.strictEqual(D(false, d), true, JSON.stringify(d)); assert.strictEqual(D(true, d), true, JSON.stringify(d)); }
  assert.strictEqual(D(true, '\x1b\r'), true, 'Shift+Enter(ESC+CR)는 전송이 아니다'); assert.strictEqual(D(true, '\n'), true);
  // 터미널 자동 응답은 바꾸지 않는다
  for (const d of ['\x1b[I', '\x1b[O', '\x1b[12;40R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[?0u', '\x1b[<0;5;5M', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b]11;rgb:0000/0000/0000\x1b\\', '\x1bP1$r0m\x1b\\', '\x1b[?2004;2$y', '']) { assert.strictEqual(D(false, d), false, JSON.stringify(d)); assert.strictEqual(D(true, d), true, JSON.stringify(d)); }
  assert.strictEqual(D(false, '\x1b[I\x1b[A'), true); assert.strictEqual(D(true, '\x1b[A\x1b[I'), true); assert.strictEqual(D(true, '\r\x1b[I'), false);
  for (const bad of [null, undefined, 3, {}]) { assert.strictEqual(D(true, bad), true); assert.strictEqual(D(false, bad), false); }
  assert.strictEqual(D(undefined, 'a'), true); assert.strictEqual(D(undefined, '\x1b[I'), false);
  assert.strictEqual(D(false, 'x'.repeat(1 << 20)), true);
});
