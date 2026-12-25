'use strict';
// @MX:NOTE 앱 오류 기록과 진단 파일(docs/specs/diag.md) 시험
// @MX:SPEC docs/specs/diag.md
const { assert, L, I, fs, path, t, srcText, tmp, APP_DIR } = require('./helpers');
const { spawnSync } = require('child_process');
const NOW = Date.parse('2026-01-02T03:04:05Z');

t('diag: 오류 글에서 대화·경로·비밀값이 될 수 있는 부분을 가린다(R3)', () => {
  const s = L.diagScrub;
  for (const m of ["Cannot read properties of undefined (reading 'rows')", 'foo.bar is not a function', "Cannot access 'mcpKnownName' before initialization", 'spawn ENOENT', 'Maximum call stack size exceeded']) assert.strictEqual(s(m), m);
  assert.strictEqual(s("ENOENT: no such file or directory, open '/Users/kim/비밀/a.txt'"), 'ENOENT: no such file or directory, open…');
  assert.strictEqual(s("Uncaught TypeError: Failed to execute 'insertBefore' on 'Node': secret"), "Failed to execute 'insertBefore' on 'Node'…");
  const leaks = ['Unexpected token \'s\', "secret talk" is not valid JSON', 'Command failed: claude -p secret talk', 'Error: Command failed: claude -p secret', 'first\nsecret talk', 'x “secret talk” y', '회의에서 secret 이라고', 'failed at /Users/kim/My secret Project/plan.md',
    'getaddrinfo ENOTFOUND jira.secret.com', 'unknown workspace secret', 'password=secret', "Failed to execute 'fetch' on 'Window': 'secret talk'", "Cannot read properties of null (reading 'secret talk')", 'ENOENT: no such file or directory, open secret', 'spawn /a/secret ENOENT', 'connect ECONNREFUSED secret.com:80'];
  for (const m of leaks) assert.ok(!/secret|kim|회의/.test(s(m)), m + ' -> ' + s(m));
  for (const v of [undefined, null, 3, {}]) assert.strictEqual(typeof s(v), 'string');
});
t('diag: 스택은 함수 이름과 파일 이름·자리만 남기고 폴더를 버린다(R3)', () => {
  const st = 'TypeError: secret\n    at renderX (file:///Applications/Maru.app/app.asar/renderer/renderer.js:12:3)\n    at async Object.<anonymous> (/Users/kim/maru/app/main/ask.js:4:5)\n    at /Users/kim/x/lib.js:7:8\n    at node:internal/process:1:2\n    at 비밀 이름 (/a/b.js:1:2)';
  const f = L.diagFrames(st);
  assert.deepStrictEqual(f.slice(0, 3), ['renderX renderer.js:12:3', 'async Object.<anonymous> ask.js:4:5', 'lib.js:7:8']);
  assert.ok(!/kim|비밀|Users|secret/.test(f.join()));
  assert.ok(L.diagFrames('    at a (/x/b.js:1:2)\n'.repeat(50)).length === 6);
});
t('diag: 기록 한 줄은 아는 종류와 낱말만 받는다', () => {
  assert.strictEqual(L.diagEntry('nope', new Error('x'), null, NOW, '1.0.0'), null);
  const e = L.diagEntry('page', { name: '이상한 이름', message: 'x', code: 'secret talk' }, { reason: '대화 글', exitCode: 'x' }, NOW, '1.0.0');
  assert.deepStrictEqual(e, { at: '2026-01-02T03:04:05.000Z', v: '1.0.0', kind: 'page', name: 'Error', msg: '…' });
  const m = L.diagEntry('page', { name: 'Error', message: 'a\n    at Acme.merger (/U/kim/secret.js:1:2)', stack: 'Error: a\n    at Acme.merger (/U/kim/secret.js:1:2)\n    at real (/x/ask.js:3:4)' }, null, NOW, '1.0.0');
  assert.deepStrictEqual(m.where, ['real ask.js:3:4'], '오류 글 안의 줄은 스택이 아니다');
  assert.deepStrictEqual(L.diagEntry('page-gone', null, { reason: 'oom', exitCode: 5 }, NOW, '1.0.0'), { at: '2026-01-02T03:04:05.000Z', v: '1.0.0', kind: 'page-gone', reason: 'oom', exitCode: 5 });
  assert.ok(L.diagEntry('promise', '그냥 글', null, NOW, '1.0.0'));
  assert.ok(L.diagEntry('promise', new Proxy({}, { get() { throw new Error('no'); } }), null, NOW, '1.0.0'));
});
t('diag: 같은 오류는 한 시간에 3번, 모두 200번까지. 시작·끝 표지는 거르지 않는다(R4)', () => {
  const st = { at: 0, all: 0, same: new Map() }; const e = L.diagEntry('main', new Error('a'), null, NOW, '1');
  const n = (k, at, en) => { let c = 0; for (let i = 0; i < k; i++) if (L.diagGate(st, en || e, at)) c++; return c; };
  assert.strictEqual(n(50, NOW), 3);
  assert.strictEqual(n(5, NOW + 3600 * 1000), 3);
  let all = 0; for (let i = 0; i < 500; i++) if (L.diagGate(st, { kind: 'main', name: 'Error', msg: 'm' + i }, NOW + 3600 * 1000 + 1)) all++;
  assert.strictEqual(all, L.DIAG_HOUR_MAX - 3);
  assert.strictEqual(n(5, NOW + 3600 * 1000 + 2, { kind: 'end' }), 5);
});
t('diag: 끝 표지 없이 시작 표지로 끝난 기록이면 정상으로 끝나지 않은 것이다(R2)', () => {
  const k = (...a) => a.map((kind) => ({ kind }));
  assert.strictEqual(L.diagUnclean([]), false);
  assert.strictEqual(L.diagUnclean(k('start', 'end')), false);
  assert.strictEqual(L.diagUnclean(k('start', 'end', 'main')), false);
  assert.strictEqual(L.diagUnclean(k('end', 'start', 'page')), true);
});
t('diag: 진단 글은 새것부터 500줄까지이고 두 언어 문구가 모두 있다(R6)', () => {
  const log = L.diagParse(Array.from({ length: 700 }, (_x, i) => JSON.stringify(L.diagEntry('main', new TypeError('e' + i + ' is not defined'), null, NOW + i * 1000, '1.0.0'))).join('\n') + '\n깨진 줄\n{"kind":"x"}\n');
  assert.strictEqual(log.length, 700);
  for (const lang of ['ko', 'en']) {
    const s = L.diagText({ now: NOW, env: [['Maru', '1.0.0']], procs: [{ type: 'Browser', cpu: 1, mb: 200 }], counts: [['workspaces', 3]], checks: [['auth', 'ok']], log }, (k) => I.t(lang, k));
    assert.ok(!/diag\.t\./.test(s)); assert.ok(s.includes('Browser: 200 MB, CPU 1%') && s.includes('workspaces: 3') && s.includes('auth: ok'));
    assert.strictEqual((s.match(/TypeError e\d+/g) || []).length, 500); assert.ok(s.indexOf('TypeError e699') < s.indexOf('TypeError e698')); assert.ok(!s.includes('TypeError e199'));
  }
  assert.ok(/^maru-diagnostics-\d{8}-\d{4}\.txt$/.test(L.diagName(NOW)));
});
t('diag: 켜지다 난 오류와 처리 안 된 약속이 실제 파일에 남고, 명령 인자는 남지 않는다(R3·R8)', () => {
  for (const [mode, kind] of [['throw', 'main'], ['reject', 'promise']]) {
    const dir = path.join(tmp, 'diag-' + mode); fs.mkdirSync(dir);
    const env = { ...process.env }; for (const k of Object.keys(env)) if (k.startsWith('MARU_APP')) delete env[k];
    const r = spawnSync(process.execPath, [path.join(__dirname, 'diag-run.js'), dir, mode], { env, encoding: 'utf8', timeout: 20000 });
    assert.strictEqual(r.status === 0, mode === 'reject', '던진 오류의 원래 동작(비정상 종료)은 그대로다');
    const f = path.join(dir, 'logs', 'app-errors.log'); const text = fs.readFileSync(f, 'utf8'); const list = L.diagParse(text);
    assert.strictEqual(list.length, 1); assert.strictEqual(list[0].kind, kind); assert.strictEqual(list[0].v, '9.9.9');
    assert.ok(list[0].where[0].includes('diag-run.js:')); assert.ok(!/지난번|claude -p/.test(text));
    assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  }
});
t('diag: 맨 먼저 읽어 들이고, 저장은 미리 본 번호로만, 밖으로 보내는 길이 없다(R1·R5·R7·R8)', () => {
  const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8'); const d = fs.readFileSync(path.join(APP_DIR, 'main', 'diag.js'), 'utf8');
  assert.ok(main.indexOf("require('./main/diag')") < main.indexOf("require('./lib')"));
  assert.ok(!/fetch\(|https?:|net\.|openExternal|uploadToServer/.test(d));
  assert.ok(d.includes('shown.id !== id')); assert.ok(!/read-send\.log|talk/i.test(d.replace(/MARU_APP_TALK/g, '')));
  assert.ok(/S\.reloads\.length >= 3\) \{[^}]*DIAG\.screenDead\(\)/.test(srcText('main.js')));
  assert.ok(!L.MOBILE_CALLS || !JSON.stringify(L.MOBILE_CALLS).includes('diag'));
});
