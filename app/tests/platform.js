'use strict';
// @MX:NOTE 운영체제별 판정(윈도우 지원 1단계) 시험: 기능 켜짐표, 윈도우 claude 찾기·실행 모양, 셸 없이 띄우기, 빌드 설정
// @MX:SPEC docs/specs/platform.md
const { assert, L, fs, path, t, srcText: rawSrc, APP_DIR } = require('./helpers');
// 윈도우 checkout 은 줄 끝이 CRLF 일 수 있다(core.autocrlf): 소스 모양 시험은 LF 로 맞춰 본다
const lf = (x) => x.replace(/\r\n/g, '\n');
const srcText = (rel) => lf(rawSrc(rel));
const readSrc = (...a) => lf(fs.readFileSync(path.join(APP_DIR, ...a), 'utf8'));

const UUID = '12345678-1234-4234-8234-123456789abc';
const EXE = 'C:\\Users\\me\\.local\\bin\\claude.exe';
const CMD = 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd';
const COMSPEC = 'C:\\Windows\\System32\\cmd.exe';

t('platformFeatures: 맥은 모두 켜고, 윈도우는 회사 칸·래퍼·갈래·맥 도구를 끈다, 모르는 값은 리눅스(platform R1)', () => {
  const m = L.platformFeatures('darwin'); const w = L.platformFeatures('win32'); const x = L.platformFeatures('freebsd');
  assert.deepStrictEqual([m.calendar, m.officePreview, m.battery, m.launchd, m.companySpace, m.loginShell, m.wrapper, m.fork, m.modKey, m.modLabel], [true, true, true, true, true, true, true, true, 'meta', '⌘']);
  assert.deepStrictEqual([w.calendar, w.officePreview, w.battery, w.launchd, w.companySpace, w.loginShell, w.wrapper, w.fork, w.modKey, w.modLabel], [false, false, false, false, false, false, false, false, 'ctrl', 'Ctrl']);
  assert.strictEqual(x.platform, 'linux'); assert.strictEqual(x.companySpace, true); assert.strictEqual(x.calendar, false);
});

t('winPathOk: 드라이브 절대 경로만, 따옴표·cmd 특수 문자·제어 문자·.. 는 거절', () => {
  assert.ok(L.winPathOk(EXE) && L.winPathOk(CMD) && L.winPathOk('D:\\x\\'));
  for (const bad of ['/usr/bin/claude', 'claude.exe', 'C:/x', 'C:\\a"b', 'C:\\a&b', 'C:\\a|b', 'C:\\a%PATH%', 'C:\\a^b', 'C:\\a\nb', 'C:\\a\\..\\b', '\\\\server\\share\\x', null, 5, 'C:\\' + 'a'.repeat(1100)]) assert.ok(!L.winPathOk(bad), String(bad).slice(0, 30));
});

t('winClaudeCandidates: PATH 의 claude.exe → 네이티브 설치 → npm claude.cmd 순, 잘못된 폴더는 버린다', () => {
  const c = L.winClaudeCandidates({ home: 'C:\\Users\\me', appData: 'C:\\Users\\me\\AppData\\Roaming', localAppData: 'C:\\Users\\me\\AppData\\Local', pathStr: 'C:\\Tools\\;relative;C:\\a"b;D:\\bin' });
  assert.deepStrictEqual(c, ['C:\\Tools\\claude.exe', 'D:\\bin\\claude.exe', EXE, 'C:\\Users\\me\\.claude\\local\\claude.exe', 'C:\\Users\\me\\AppData\\Local\\Programs\\claude\\claude.exe', CMD, 'C:\\Tools\\claude.cmd', 'D:\\bin\\claude.cmd']);
  assert.deepStrictEqual(L.winClaudeCandidates({}), []);
});

t('winLaunchSpec: 맥 실행 줄과 같은 인자 규칙, 셸 없이 file·args·env 로(platform R2)', () => {
  assert.deepStrictEqual(L.winLaunchSpec({ claudeBin: EXE, sid: 'ab-12', freshId: UUID }), { file: EXE, args: ['--session-id', UUID], env: { MARU_APP_SESSION: 'ab-12' } });
  assert.deepStrictEqual(L.winLaunchSpec({ claudeBin: EXE, resumeId: UUID }).args, ['--resume', UUID]);
  assert.deepStrictEqual(L.winLaunchSpec({ claudeBin: EXE, pick: true }).args, ['--resume']);
  assert.deepStrictEqual(L.winLaunchSpec({ claudeBin: EXE }).args, []);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: EXE, resumeId: UUID, freshId: UUID }), null, '--resume 과 --session-id 는 함께 쓰지 않는다');
  assert.strictEqual(L.winLaunchSpec({ claudeBin: EXE, pick: true, resumeId: UUID }), null);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: EXE, resumeId: 'not-a-uuid' }), null);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: EXE, resumeId: UUID, fork: true }), null, '갈래는 래퍼가 있어야 한다');
  assert.strictEqual(L.winLaunchSpec({ claudeBin: EXE, sid: 'a b' }), null);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: '/usr/local/bin/claude' }), null);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: 'C:\\x\\claude.bat' }), null);
  const s = L.winLaunchSpec({ claudeBin: EXE, spaceVars: { CLAUDE_CONFIG_DIR: 'C:\\c', MARU_SPACE: 'me', EVIL: 'x', MARU_DATA: 'a\nb' } });
  assert.deepStrictEqual(s.env, { CLAUDE_CONFIG_DIR: 'C:\\c', MARU_SPACE: 'me' }, '칸 변수는 정해진 이름만, 줄바꿈은 버린다');
});

t('winLaunchSpec: npm 의 claude.cmd 는 cmd.exe /d /c 로 감싸고, comspec 이 이상하면 거절', () => {
  assert.deepStrictEqual(L.winLaunchSpec({ claudeBin: CMD, comspec: COMSPEC, resumeId: UUID }), { file: COMSPEC, args: ['/d', '/c', CMD, '--resume', UUID], env: {} });
  assert.strictEqual(L.winLaunchSpec({ claudeBin: CMD }), null);
  assert.strictEqual(L.winLaunchSpec({ claudeBin: CMD, comspec: 'C:\\Windows\\System32\\powershell.exe' }), null);
});

t('winChildPath: 지금 PATH 는 그대로, claude 폴더는 없을 때만 맨 뒤에(대소문자 무시)', () => {
  assert.strictEqual(L.winChildPath({ current: 'C:\\Windows;C:\\Tools', claudeBin: EXE }), 'C:\\Windows;C:\\Tools;C:\\Users\\me\\.local\\bin');
  assert.strictEqual(L.winChildPath({ current: 'c:\\users\\ME\\.local\\bin', claudeBin: EXE }), 'c:\\users\\ME\\.local\\bin');
  assert.strictEqual(L.winChildPath({ current: 'C:\\A;;C:\\B', claudeBin: null }), 'C:\\A;C:\\B');
});

t('spawnPty: 윈도우는 셸 없이 winLaunchSpec 로 띄우고, 이어 열기·새 id 는 띄우기 전에 정한다(platform R2)', () => {
  const s = srcText('main/workspaces.js');
  assert.ok(/const pre = launchPick\(w\);[\s\S]{0,400}if \(PLAT\.isWin\(\)\)[\s\S]{0,400}const bin = w\.fx \|\| SMOKE \? null : PLAT\.findWinClaude\(\);[\s\S]{0,200}L\.winLaunchSpec\(\{ claudeBin: bin,/.test(s));
  assert.ok(/const resume = pre\.resume;/.test(s) && /const fresh = pre\.fresh;/.test(s) && /const pick = pre\.pick; w\.pendingPick = false;/.test(s));
  assert.ok(/else self = pty\.spawn\(shellBin, \['-l'\]/.test(s), '맥·리눅스는 예전처럼 로그인 셸');
  assert.ok(/else if \(PLAT\.isWin\(\)\) \{[^\n]*\n[^\n]*w\.startedAt = Date\.now\(\);\n[^\n]*w\.watchProc = true;/.test(s), '윈도우도 맥의 실행 줄 뒤와 같은 표지를 세운다');
  assert.ok(/process\.platform === 'win32'\) return null; \/\/ 래퍼는 bash/.test(srcText('main/state.js')));
});

t('POSIX 검사 맞추기와 회사 칸·캘린더·새벽 정리 막기는 윈도우에서만(platform R1·R3)', () => {
  const p = readSrc('main', 'platform.js');
  assert.ok(/if \(WIN\) \{\n {2}if \(typeof process\.getuid !== 'function'\) process\.getuid = \(\) => 0;/.test(p));
  assert.ok(/st\.mode &= ~0o022/.test(p));
  assert.ok(/^require\('\.\/main\/platform'\);/m.test(readSrc('main.js').split("const DIAG = require('./main/diag')")[0]), 'main.js 가 platform 을 가장 먼저 읽는다');
  assert.ok(/if \(space && space !== 'me' && !PLAT\.features\(\)\.companySpace\) return \{ ok: false, reason: 'platform' \};/.test(srcText('main/spaces.js')));
  assert.ok(/!PLAT\.features\(\)\.calendar\) \{ calDropAll\(\);/.test(srcText('main/system.js')));
  for (const k of ['platform.noClaude', 'platform.noFork', 'platform.noCompany', 'platform.notHere', 'sp.err.platform']) assert.ok(require('../i18n').STR.ko[k] && require('../i18n').STR.en[k], k);
});

t('빌드 설정: 윈도우 nsis x64, node-pty 판은 운영체제마다 다른 쪽을 뺀다, postinstall 은 셸 문법 없이(platform R4)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts.postinstall, 'node tools/postinstall.js');
  assert.ok(/electron-builder --win nsis --x64/.test(pkg.scripts['dist:win']));
  // 운영체제별 files 에 빼기 규칙만 두면 electron-builder 가 모든 파일을 넣는다. 공통 목록 하나만 쓴다
  assert.ok(!pkg.build.mac.files && !pkg.build.win.files, '운영체제별 files 를 두지 않는다');
  assert.ok(pkg.build.files.includes('!**/node_modules/node-pty/prebuilds/!(${platform}-*)/**'));
  assert.deepStrictEqual(pkg.build.win.target, [{ target: 'nsis', arch: ['x64'] }]);
  assert.ok(/ctx\.electronPlatformName === 'win32'/.test(fs.readFileSync(path.join(APP_DIR, 'tools', 'after-pack.js'), 'utf8')));
});

t('modText·isModEvent: 맥은 ⌘ 그대로, 그 밖은 Ctrl+ 로 그리고 ctrlKey 로 판정한다(platform R6)', () => {
  assert.strictEqual(L.platformOfUA('MacIntel'), 'darwin'); assert.strictEqual(L.platformOfUA('Win32'), 'win32'); assert.strictEqual(L.platformOfUA('Linux x86_64'), 'linux'); assert.strictEqual(L.platformOfUA(undefined), 'linux');
  assert.strictEqual(L.modText('⌘Enter 로 보냅니다', 'darwin'), '⌘Enter 로 보냅니다');
  assert.strictEqual(L.modText('⌘Enter 로 보냅니다', 'win32'), 'Ctrl+Enter 로 보냅니다');
  assert.strictEqual(L.modText('⇧⌘G 이전', 'win32'), 'Ctrl+Shift+G 이전');
  assert.strictEqual(L.modText('⌘1', 'linux'), 'Ctrl+1');
  assert.strictEqual(L.modText('⌘+ 와 ⌘−', 'win32'), 'Ctrl+= 와 Ctrl+−'); assert.strictEqual(L.platformOfUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'win32');
  assert.strictEqual(L.modText('글자', 'win32'), '글자'); assert.strictEqual(L.modText(null, 'win32'), null);
  assert.ok(L.isModEvent({ metaKey: true }, 'darwin') && !L.isModEvent({ ctrlKey: true }, 'darwin'));
  assert.ok(L.isModEvent({ ctrlKey: true }, 'win32') && !L.isModEvent({ metaKey: true }, 'win32') && !L.isModEvent(null, 'win32'));
  assert.ok(L.isModKeyName('Meta', 'darwin') && L.isModKeyName('Control', 'win32') && !L.isModKeyName('Meta', 'win32'));
});

t('렌더러: 문구 함수 T 가 modText 로 ⌘ 를 바꾸고, ⌘ 힌트·프로젝트 저장 단축키도 운영체제를 본다(platform R6)', () => {
  const rd = srcText('renderer/renderer.js');
  assert.ok(/const PLATFORM = Lib\.platformOfUA\(navigator\.platform \|\| navigator\.userAgent\);/.test(rd));
  assert.ok(/const T = \(key, params\) => Lib\.modText\(I18N\.t\(lang, key, params\), PLATFORM\);/.test(rd));
  assert.ok(/Lib\.isModKeyName\(e\.key, PLATFORM\) \|\| Lib\.isModEvent\(e, PLATFORM\)\) setMod\(true\)/.test(rd));
  assert.ok(/function kbdHint\(n\) \{ const k = el\('span', 'kbd', Lib\.modText\('⌘' \+ n, PLATFORM\)\);/.test(rd));
  assert.ok(/e\.key === 'Enter' && Lib\.isModEvent\(e, PLATFORM\) && !e\.isComposing/.test(rd));
});

t('묶음 파일 검사: 개발용 파일과 다른 운영체제의 node-pty 판을 찾아낸다(platform R4)', () => {
  const { strayFiles } = require('../tools/check-files');
  const files = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).build.files;
  const pre = '/node_modules/node-pty/prebuilds/';
  const good = ['/main.js', '/lib', '/lib/a.js', '/renderer/index.html', '/package.json', '/node_modules/ws/index.js'];
  assert.deepStrictEqual(strayFiles(good.concat(pre + 'darwin-arm64/pty.node'), files, 'darwin'), []);
  assert.deepStrictEqual(strayFiles(['\\lib\\a.js', '\\node_modules\\node-pty\\prebuilds\\win32-x64\\pty.node'], files, 'win32'), []);
  assert.deepStrictEqual(strayFiles(good.concat('/tests/platform.js', '/test.js', '/CLAUDE.md', pre + 'win32-x64/pty.node', pre + 'darwin-x64/pty.node'), files, 'darwin').length, 5);
  assert.ok(/checkAsar\(/.test(fs.readFileSync(path.join(APP_DIR, 'tools', 'verify-bundle.js'), 'utf8')));
});

t('셸 도구: 크기·해시·시각을 운영체제에 맞는 도구로 읽고, 맥 전용 문법은 도우미 밖에 없다(platform R7)', () => {
  const root = path.join(APP_DIR, '..');
  const bad = /^[^#]*(stat -f %|md5 -[qr]|stat -f '%)/;
  for (const f of ['scripts/dream.sh', 'scripts/mem-edit.sh', 'scripts/reflect.sh', 'bin/maru']) {
    const src = lf(fs.readFileSync(path.join(root, f), 'utf8'));
    assert.ok(!src.split('\n').some((l) => bad.test(l) && !/maru_bsd/.test(l)), f);
  }
  const lib = lf(fs.readFileSync(path.join(root, 'scripts', 'lib.sh'), 'utf8'));
  assert.ok(lib.split('\n').filter((l) => bad.test(l)).every((l) => /maru_bsd/.test(l)));
  if (process.platform === 'win32') return;
  const { execFileSync } = require('child_process');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maru-plat-'));
  fs.writeFileSync(path.join(tmp, 'a.md'), 'hi\n');
  const out = execFileSync('bash', ['-c', 'MARU_LIB_SOFT=1 . "$1" 2>/dev/null; maru_fsize "$2/a.md"; maru_md5 < "$2/a.md"; mem_snap "$2"; maru_fsize "$2/없음"; MARU_OS=MINGW64_NT-10.0 maru_is_win && echo win', '_', path.join(root, 'scripts', 'lib.sh'), tmp], { encoding: 'utf8' }).split('\n');
  fs.rmSync(tmp, { recursive: true, force: true });
  assert.deepStrictEqual(out.slice(0, 5), ['3', '764efa883dda1e11db47671c4a3bbd9e', '764efa883dda1e11db47671c4a3bbd9e ./a.md', '0', 'win']);
});

t('winBashCandidates: Claude Code 변수 → Program Files → LocalAppData → PATH 의 git 옆, WSL bash 는 뺀다(platform R9)', () => {
  const c = L.winBashCandidates({ envPath: 'D:\\Tools\\Git\\bin\\bash.exe', programFiles: 'C:\\Program Files', programFilesX86: 'C:\\Program Files (x86)', localAppData: 'C:\\Users\\u\\AppData\\Local', pathStr: 'C:\\Windows\\System32;E:\\Git\\cmd;F:\\Git\\usr\\bin\\' });
  assert.deepStrictEqual(c, ['D:\\Tools\\Git\\bin\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', 'C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe', 'E:\\Git\\bin\\bash.exe', 'F:\\Git\\usr\\bin\\bash.exe']);
  assert.deepStrictEqual(L.winBashCandidates({ envPath: 'C:\\Windows\\System32\\bash.exe' }), []);
  assert.deepStrictEqual(L.winBashCandidates({ envPath: 'C:\\x\\evil.exe', pathStr: 'relative\\Git\\cmd' }), []);
  assert.deepStrictEqual(L.winBashCandidates({}), []);
  assert.deepStrictEqual(L.winBashCandidates({ envPath: 'C:/Program Files/Git/bin/bash.exe' }), ['C:\\Program Files\\Git\\bin\\bash.exe']);
});

t('윈도우 설치: bash 는 PLAT.bashBin, install.sh 는 윈도우를 받고 launchd 를 건너뛰며, jq.exe 를 싣는다(platform R9)', () => {
  const root = path.join(APP_DIR, '..');
  for (const f of ['main/system.js', 'main/spaces.js', 'main/inbox-setup.js']) assert.ok(!/['"]\/bin\/bash['"], \[/.test(readSrc(f).replace(/bashBin\(\) \|\| '\/bin\/bash'/g, '')), f);
  const inst = lf(fs.readFileSync(path.join(root, 'install.sh'), 'utf8'));
  assert.ok(/\{ \[ "\$\(uname\)" = Darwin \] \|\| maru_is_win; \}/.test(inst));
  assert.ok(/if maru_is_win; then echo .*\nelse\nclaude_path_note\ninstall_launchd /.test(inst));
  const lib = lf(fs.readFileSync(path.join(root, 'scripts', 'lib.sh'), 'utf8'));
  assert.ok(/if maru_is_win && \[ -d "\$MARU_HOME\/win" \]; then .*PATH="\$MARU_HOME\/win:\$PATH"/.test(lib));
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).build;
  assert.deepStrictEqual(pkg.win.extraResources, [{ from: 'native/win/jq.exe', to: 'payload/win/jq.exe' }]);
  const { JQ_URL, JQ_SHA256 } = require('../tools/win-prep');
  assert.ok(/^https:\/\/github\.com\/jqlang\/jq\/releases\/download\/jq-[\d.]+\/jq-windows-amd64\.exe$/.test(JQ_URL) && /^[0-9a-f]{64}$/.test(JQ_SHA256));
  assert.ok(/stripDev\(fs\.readFileSync\(f, 'utf8'\)\.replace\(\/\\r\\n\/g, '\\n'\)\)\); \} \/\/ 맥과 같이/.test(readSrc('tools', 'after-pack.js')));
});
