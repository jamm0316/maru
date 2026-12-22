'use strict';
// @MX:NOTE 메인 프로세스 조각: 자식 프로세스, 설정 점검, install.sh, 캘린더, 업그레이드, 공통 IPC, 답변 속 경로 열기, 파일 끼워 넣기, 원격 제어. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { app, ipcMain, systemPreferences, shell, dialog, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const L = require('../lib');
Object.assign(module.exports, {
  childEnv, tokenNote, exec, claudeOk, scanClaude, resolveClaude, settingsRows, openSettingsPane, previewInstall, runInstall, calMonthGet, calDayGet, readCalendar, readReminders, readRemindersTick, readListNames,
  readMcpList, mcpEnvFor, mcpKnownName, mcpKnownDomain, checkUpdates, finishPendingInstall, fromMain, escBackOf, openAnnotate, rcViewOf, trackRc
});
const ST = require('./state');
const MOB = require('./mobile');
const { APP_DIR, S, ROOT, MANAGED, SMOKE, VERSION, TEST_UI, FAKE_DAY, FAKE_PROJ, wss, wsOf, wsOrder, INDEX_URL } = ST;
const ASK = require('./ask');
const WS = require('./workspaces');
const OPEN = require('./open-past');
const READ = require('./read-send');
const KIDS = require('./children');
const TUI = require('./session-tui');
const INBOX = require('./inbox-setup');

// ---- 토큰 장부: 앱이 뒤에서 부른 모델 호출(claude -p --output-format json)의 사용량을 data/logs/tokens.jsonl 에 한 줄 남긴다 ----
// 돌려주는 값은 결과 글이다(결과 JSON 이 아니면 받은 글 그대로). 장부를 못 써도 호출한 일을 막지 않는다. 숫자와 종류 이름만 적는다
function tokenNote(kind, model, stdout, code, prompt) {
  const sp = L.modelJsonSplit(stdout);
  // 결과 JSON 이 버퍼 상한에서 잘리면 해석이 안 된다. 그 조각은 모델의 답이 아니므로 빈 글로 돌려준다
  if (!sp.outer && typeof stdout === 'string' && stdout.trimStart().startsWith('{"')) { try { JSON.parse(stdout); } catch { sp.text = ''; } }
  try {
    const line = ROOT && !TEST_UI && !SMOKE ? L.tokenLedgerLine(kind, model, sp.outer, code, typeof prompt === 'string' ? Buffer.byteLength(prompt, 'utf8') : undefined) : '';
    if (line) {
      const dir = path.join(ROOT, 'data', 'logs'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const f = path.join(dir, 'tokens.jsonl');
      let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
      if (!st || (st.isFile() && !st.isSymbolicLink())) {
        if (st && st.size > 4 * 1024 * 1024) fs.renameSync(f, `${f}.1`);
        const fd = fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW || 0), 0o600);
        try { fs.writeSync(fd, line); } finally { fs.closeSync(fd); }
      }
    }
  } catch { /* 기록 실패는 무시 */ }
  return sp.text;
}

// ---- 자식 프로세스 (고정 argv, 셸 문자열 보간 없음) ----
// spaceVars(선택): 칸 환경(L.spaceEnv 의 env). 회사 칸 자식 프로세스는 회사 CLAUDE_CONFIG_DIR·MARU_DATA 로만 돈다
const PERSONAL_AUTH_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE']; // spaces.js 의 같은 이름 목록과 같아야 한다(시험이 대조)
function childEnv(withClaude, spaceVars) {
  const env = L.sanitizeHostEnv(process.env);
  for (const k of Object.keys(env)) if (k.startsWith('ELECTRON_') || k.startsWith('MARU_APP') || k.startsWith('MARU_SPACE')) delete env[k];
  if (spaceVars && typeof spaceVars === 'object') for (const k of ['MARU_SPACE', 'MARU_SPACE_NAME', 'MARU_SPACE_READS', 'CLAUDE_CONFIG_DIR', 'MARU_DATA']) if (typeof spaceVars[k] === 'string') env[k] = spaceVars[k];
  // 회사 칸 환경이면 개인 인증 변수를 모두 뺀다(회사 칸 자식 프로세스가 개인 API 키·토큰을 받지 않게, 어느 호출이든 한 곳에서)
  if (typeof env.MARU_SPACE === 'string' && env.MARU_SPACE.startsWith('company/')) for (const k of PERSONAL_AUTH_ENV) delete env[k];
  const home = os.homedir();
  const extra = [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  env.PATH = L.childPath({ extra, current: env.PATH, claudeBin: withClaude ? S.claudeBin : null, isDir: (d) => fs.statSync(d).isDirectory() }); // withClaude: resolveClaude() 가 찾은 claude 폴더를 맨 앞에(install.sh·점검용)
  if (ROOT) env.MARU_HOME = ROOT;
  return env;
}
// -> { err, code, stdout, stderr } (실패해도 reject 하지 않는다)
// opts.closeStdin: 참이면 자식의 stdin 을 바로 닫는다(TTY 없는 자식이 입력을 기다리며 멈추지 않게)
function exec(file, args, o = {}) {
  const { closeStdin, ...opts } = o;
  return new Promise((resolve) => {
    const ch = execFile(file, args, { timeout: 10000, maxBuffer: 1 << 20, killSignal: 'SIGKILL', env: childEnv(), cwd: ROOT || os.homedir(), ...opts }, (err, stdout, stderr) => {
      resolve({ err: err || null, code: err ? (typeof err.code === 'number' ? err.code : null) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
    if (closeStdin === true && ch && ch.stdin) { try { ch.stdin.on('error', () => {}); ch.stdin.end(); } catch { /* 이미 닫힘 */ } }
  });
}
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms).unref())]);
const isFileSafe = (f) => { try { const st = fs.statSync(f); return st.isFile() && ST.safeOwned(st); } catch { return false; } };

// pty 가 쓰는 claude: 로그인 셸의 `command -v claude`(없으면 흔한 설치 위치)
let resolving = null; // 진행 중인 탐색(겹친 호출이 나눠 쓴다)
let probeMissAt = 0; // 셸 탐색이 아무것도 못 찾은 시각: 30초간 다시 돌리지 않는다(고정 후보는 매번 본다)
// 셸 탐색 한 번: stdin 은 닫고(spawn ignore) 출력은 64KB 까지만 받는다. 시간이 지나면 죽이고 지금까지의 출력을 낸다(백그라운드 프로세스가 stdout 을 쥐고 있어도 멈추지 않는다)
function shellProbe(sh, args, ms) {
  return withTimeout(new Promise((resolve) => {
    let out = ''; let done = false; let child = null;
    const fin = () => { if (done) return; done = true; clearTimeout(timer); try { child && child.kill('SIGKILL'); } catch { /* 이미 끝남 */ } resolve(out); };
    const timer = setTimeout(fin, ms);
    try {
      child = require('child_process').spawn(sh, args, { stdio: ['ignore', 'pipe', 'ignore'], env: childEnv(), cwd: os.homedir() });
      child.stdout.on('data', (d) => { if (out.length < 65536) out += d.toString('utf8'); });
      child.on('error', fin); child.on('close', fin);
    } catch { fin(); }
  }), ms + 1000, '');
}
// 후보가 실제로 쓸 수 있는 claude 인가(실행 권한 + 일반 파일)
function claudeOk(c) { try { fs.accessSync(c, fs.constants.X_OK); return fs.statSync(c).isFile(); } catch { return false; } }
// 고정 위치와 nvm 버전 폴더(이름만 읽고 500개까지)를 순서대로 본다. lines: 셸 탐색이 알려 준 경로들. 동기
function scanClaude(lines) {
  const home = os.homedir(); let nvmDirs = [];
  try { nvmDirs = fs.readdirSync(path.join(home, '.nvm', 'versions', 'node')).slice(0, 500); } catch { /* nvm 없음 */ }
  for (const c of L.claudeCandidates({ home, lines, nvmDirs })) if (claudeOk(c)) return c;
  return null;
}
async function probeClaude(force) {
  const sh = process.env.SHELL || '/bin/zsh';
  const lines = [];
  if (force || Date.now() - probeMissAt >= 30000) {
    lines.push(L.parseClaudeProbe(await shellProbe(sh, ['-l', '-c', L.CLAUDE_PROBE_CMD], 6000)));
    // 로그인 셸은 .zshrc 를 읽지 않는다: nvm·fnm·volta 나 .zshrc 에서만 PATH 를 잡은 설치는 대화형으로 한 번 더 본다
    if (!lines[0] && /^(zsh|bash)$/.test(path.basename(sh))) lines.push(L.parseClaudeProbe(await shellProbe(sh, ['-l', '-i', '-c', L.CLAUDE_PROBE_CMD], 8000)));
  }
  const c = scanClaude(lines);
  if (c) { S.claudeBin = c; probeMissAt = 0; return c; }
  if (lines.length) probeMissAt = Date.now();
  return null;
}
// force: 사용자가 "다시 확인"을 눌렀을 때(캐시와 부정 캐시를 건너뛴다). 저장된 경로는 매번 다시 검증한다. 동시 호출은 진행 중인 탐색을 나눠 쓴다
async function resolveClaude(force) {
  if (force) S.claudeBin = null;
  else if (S.claudeBin) { if (claudeOk(S.claudeBin)) return S.claudeBin; S.claudeBin = null; }
  while (resolving) { if (!force) return resolving; await resolving; }
  resolving = probeClaude(force === true).catch(() => null).finally(() => { resolving = null; });
  return resolving;
}

// ---- 설정 화면: 읽기 전용 점검 ----
const claudeDir = () => (process.env.CLAUDE_CONFIG_DIR && path.isAbsolute(process.env.CLAUDE_CONFIG_DIR) ? process.env.CLAUDE_CONFIG_DIR : path.join(os.homedir(), '.claude'));
const row = (id, status, key, params, action, extra) => ({ id, status, detail: { key, params: params || {} }, action: action || null, ...(extra || {}) });

async function checkAuth() {
  const bin = await resolveClaude();
  if (!bin) return row('auth', 'unknown', 'auth.noClaude', null, null);
  const r = await exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: childEnv(true) });
  const a = L.parseAuthStatus(r.stdout); // 이메일·조직 필드는 여기서 버려진다
  if (!a) return row('auth', 'unknown', 'auth.fail', null, 'login');
  if (!a.loggedIn) return row('auth', 'need', 'auth.out', null, 'login');
  if (a.state === 'expired') return row('auth', 'need', 'auth.expired', { date: a.expiresAt }, 'login');
  if (a.state === 'soon') return row('auth', 'need', 'auth.soon', { plan: a.plan, date: a.expiresAt, days: a.daysLeft }, 'login');
  return a.expiresAt ? row('auth', 'ok', 'auth.ok', { plan: a.plan, date: a.expiresAt }) : row('auth', 'ok', 'auth.okNoDate', { plan: a.plan });
}

// @MX:ANCHOR [mcp-read-list] 연결된 MCP 서버 목록을 읽는 하나뿐인 함수. 사용자 메뉴의 MCP 창과 첫 만남 연결 화면이 같이 쓴다
// @MX:SPEC docs/specs/user-menu.md
// @MX:WARN ~/.claude.json 이나 .mcp.json 을 직접 열어 파싱하지 않는다. `claude mcp list` 출력만 읽는다
// @MX:REASON 그 파일에는 토큰·환경 변수·헤더가 들어 있다. 출력에서도 명령 이름과 주소의 호스트만 남기고 나머지는 L.parseMcpList 가 버린다
// 읽기 전용이다(추가·삭제·끄기는 앱이 하지 않는다). 겹쳐 부르면 진행 중인 한 번을 나눠 쓴다.
// -> { ok: true, servers: [{ name, kind: 'stdio' | 'http' | 'sse', target, status }] } | { ok: false, reason: 'no-claude' | 'fail' }
// 칸마다 따로 겹침을 막는다(space 를 주지 않으면 지금 칸). 개인은 앱이 물려받은 환경, 회사는 그 회사 CLAUDE_CONFIG_DIR(개인 자격 증명 변수는 뺀다)
const mcpReading = new Map();
const mcpKnown = new Map(); // 칸 -> 마지막으로 읽은 서버 이름(연결 단추가 목록에 없는 이름을 받지 않게)
const mcpDomains = new Map(); // 칸 -> 마지막 목록의 로고 도메인(렌더러가 보낸 도메인이 여기서 나온 것인지 main 이 확인한다)
function mcpKnownDomain(space, domain) { const s = mcpDomains.get(space || 'me'); return !!(s && s.has(domain)); } // 함수 선언이어야 한다: 맨 위 module.exports 가 순환 require 때 먼저 읽는다(1.9.4 시작 오류)
function mcpKnownName(space, name) { const s = mcpKnown.get(space || 'me'); return !!(s && s.has(name)); }
function mcpEnvFor(space) {
  if (!space || space === 'me') return childEnv(true);
  const e = require('./spaces').envForSpace(space);
  return e && e.ok ? require('./spaces').companyAuthEnv(e.env) : null;
}
function readMcpList(spaceArg) {
  const space = spaceArg || require('./spaces').curSpace() || 'me';
  if (mcpReading.has(space)) return mcpReading.get(space);
  const p = (async () => {
    const bin = await resolveClaude();
    if (!bin) return { ok: false, reason: 'no-claude' };
    const env = mcpEnvFor(space);
    if (!env) return { ok: false, reason: 'space' };
    const r = await exec(bin, ['mcp', 'list'], { timeout: 45000, maxBuffer: 256 * 1024, cwd: os.homedir(), env });
    const servers = L.parseMcpList(r.stdout);
    if (servers.length) { mcpKnown.set(space, new Set(servers.map((x) => x.name))); mcpDomains.set(space, new Set(servers.map((x) => L.mcpLogoDomain(x.kind, x.target)).filter(Boolean))); }
    return r.code !== 0 && !servers.length ? { ok: false, reason: 'fail' } : { ok: true, servers, space };
  })().catch(() => ({ ok: false, reason: 'fail' })).finally(() => { mcpReading.delete(space); });
  mcpReading.set(space, p);
  return p;
}
ipcMain.handle('mcp:list', (e) => (fromMain(e) ? readMcpList() : { ok: false, reason: 'invalid' }));

function checkHome() {
  if (S.homeNotice === 'failed') return row('home', 'need', 'home.failed');
  if (S.homeNotice === 'newer') return row('home', 'need', 'home.newer');
  return row('home', 'ok', 'home.ok');
}
// 칸별 훅 점검: space 가 비었거나 'me' 면 개인 계정 폴더, 'company/<slug>' 면 그 회사 claude 폴더의 settings.json 을 본다. 행 모양은 같다
// 회사 칸에서 빠진 훅은 앱이 다시 쓴다(syncCompanySettings). 여기서는 action 을 두지 않고, 설정 창(settingsRows)이 「hooksSync」(다시 쓰기 단추)를 붙인다
async function checkHooksFor(space) {
  const company = typeof space === 'string' && space !== 'me' && space !== '';
  const installable = !company && !!ROOT && isFileSafe(path.join(ROOT, 'install.sh'));
  if (!ROOT) return row('hooks', 'unknown', 'hooks.noInstall');
  const f = path.join(company ? require('./spaces').claudeDirFor(space) : claudeDir(), 'settings.json');
  const res = ST.readRegular(f, 1 << 20, false);
  let settings = {};
  if (!res) {
    let exists = true;
    try { fs.lstatSync(f); } catch { exists = false; }
    if (exists) return row('hooks', 'unknown', 'hooks.fail');
  } else {
    if (res.truncated) return row('hooks', 'unknown', 'hooks.fail');
    try { settings = JSON.parse(res.text); } catch { return row('hooks', 'unknown', 'hooks.fail'); }
  }
  let real = ROOT; try { real = fs.realpathSync(ROOT); } catch { /* 그대로 */ }
  const st = L.hookStatus(settings, [ROOT, real]);
  const missing = L.HOOK_EVENTS.filter((e) => !st[e]);
  if (!missing.length) return row('hooks', 'ok', 'hooks.ok');
  return row('hooks', 'need', 'hooks.missing', { list: missing.join(', ') }, installable ? 'install' : null);
}
const checkHooks = () => checkHooksFor('me');

async function checkDream() {
  const r = await exec('/bin/launchctl', ['print', 'gui/' + process.getuid() + '/com.maru.dream'], { timeout: 5000 });
  if (r.code === 0) return row('dream', 'ok', 'dream.ok');
  if (r.code !== null) return row('dream', 'need', 'dream.no');
  return row('dream', 'unknown', 'set.fail');
}

function checkAccessibility() {
  let ok = false;
  try { ok = systemPreferences.isTrustedAccessibilityClient(false) === true; } catch { return row('acc', 'unknown', 'set.fail', null, 'openAccessibility'); }
  return ok ? row('acc', 'ok', 'acc.ok') : row('acc', 'need', 'acc.no', null, 'openAccessibility');
}
function checkScreen() {
  let s = 'unknown';
  try { s = systemPreferences.getMediaAccessStatus('screen'); } catch { /* unknown */ }
  if (s === 'granted') return row('screen', 'ok', 'screen.granted');
  if (s === 'denied' || s === 'restricted' || s === 'not-determined') return row('screen', 'need', 'screen.' + s, null, 'openScreen');
  return row('screen', 'unknown', 'screen.unknown', null, 'openScreen');
}
const checkAutomation = () => row('auto', 'unknown', 'auto.unknown', null, 'openAutomation');

function checkResume() {
  const on = L.resumeSessionsOn(S.profile);
  return row('resume', on ? 'ok' : 'optional', on ? 'resume.on' : 'resume.off', null, null, { toggle: { on, available: !!S.profile, kind: 'resume' } });
}
function checkWsPreview() {
  const on = L.wsPreviewOn(S.profile);
  return row('wspv', on ? 'ok' : 'optional', on ? 'wspv.on' : 'wspv.off', null, null, { toggle: { on, available: !!S.profile, kind: 'wspv' } });
}
function checkAutoChild() {
  const on = S.approved.auto;
  return row('autochild', on ? 'ok' : 'optional', on ? 'autochild.on' : 'autochild.off', null, null, { toggle: { on, available: true, kind: 'autochild' } });
}
function checkAnyChild() { // 처음 보는 폴더도 확인 없이 열기. 위 설정이 꺼져 있으면 쓸 수 없다(늘 확인)
  const on = S.approved.auto && S.approved.anyDir === true;
  return row('anychild', on ? 'ok' : 'optional', on ? 'anychild.on' : 'anychild.off', null, null, { toggle: { on, available: S.approved.auto === true, kind: 'anychild' } });
}
function checkAutoWake() { // 하위 세션 보고가 오면 쉬고 있는 마루를 깨운다(child R26)
  const on = S.approved.autoWake !== false;
  return row('autowake', on ? 'ok' : 'optional', on ? 'autowake.on' : 'autowake.off', null, null, { toggle: { on, available: true, kind: 'autowake' } });
}
function checkAutoDone() { // 일을 마치고 조용해진 하위 세션을 완료로 옮긴다(child R27)
  const on = S.approved.autoDone !== false;
  return row('autodone', on ? 'ok' : 'optional', on ? 'autodone.on' : 'autodone.off', null, null, { toggle: { on, available: true, kind: 'autodone' } });
}
function checkSchedules() { // 「예약 모두 멈춤」: 켜져 있으면(paused) 어떤 예약도 돌지 않는다
  const on = require('./schedules').current().paused;
  return row('sched', on ? 'optional' : 'ok', on ? 'sched.set.on' : 'sched.set.off', null, null, { toggle: { on, available: !!ROOT, kind: 'sched' } });
}
async function checkCalendar() {
  const on = !!(S.profile && S.profile.calendar);
  const toggle = { on, available: !!S.profile };
  if (!on) return row('cal', 'optional', 'cal.off', null, null, { toggle });
  if (S.cal.pending) return row('cal', 'unknown', 'cal.pending', null, null, { toggle });
  const helper = calHelperChoice(); // 도우미가 있으면 권한 상태를 직접 묻는다(권한 창은 띄우지 않는다)
  if (helper) {
    const r = await exec(helper, ['status'], { timeout: 5000, maxBuffer: 1 << 10, cwd: os.homedir() });
    const w = r.code === 0 ? L.calStatusWord(r.stdout) : 'unknown';
    if (w === 'denied') { calDropAll(); return row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle }); } // 거부되면 캐시한 일정도 버린다
    if (w === 'ask') return calLastFail ? row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle }) : row('cal', 'unknown', 'cal.ask', null, null, { toggle }); // 요청이 무시·시간 초과로 끝났으면 실패로 보인다
  }
  if (S.cal.ok) return row('cal', 'ok', 'cal.ok', { n: S.cal.events.length }, null, { toggle });
  return row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle });
}

// 칸별 기억 폴더 점검: 개인('me')은 개인 계정 폴더, 회사 칸은 그 회사 claudeDirFor 기준
function checkMemoryFor(space) {
  if (!ROOT) return row('mem', 'unknown', 'set.fail');
  let real; try { real = fs.realpathSync(ROOT); } catch { return row('mem', 'unknown', 'set.fail'); }
  const company = typeof space === 'string' && space !== 'me' && space !== '';
  const mem = path.join(company ? require('./spaces').claudeDirFor(space) : claudeDir(), 'projects', L.projectSlug(real), 'memory');
  let names;
  try { names = fs.readdirSync(mem, { withFileTypes: true }); } catch { return row('mem', 'need', 'mem.none'); }
  const n = names.filter((d) => d.isFile() && d.name.endsWith('.md') && d.name !== 'MEMORY.md').length;
  const d = new Date();
  const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  let journal = false;
  try { journal = fs.lstatSync(path.join(mem, 'journal', day + '.md')).isFile(); } catch { /* 없음 */ }
  return row('mem', 'ok', 'mem.ok', { n, j: journal ? 'yes' : 'no' });
}

// 회사 칸 Claude 로그인 줄: 그 회사 CLAUDE_CONFIG_DIR 의 auth status(spaces.checkCompanyLogin). 이메일은 싣지 않는다
async function checkCompanyAuth(slug) {
  const r = await require('./spaces').checkCompanyLogin(slug);
  if (!r || !r.ok || r.loggedIn === null) return row('auth', 'unknown', 'auth.fail', null, 'login');
  return r.loggedIn ? row('auth', 'ok', 'auth.co.ok') : row('auth', 'need', 'auth.out', null, 'login');
}
// 설정 창의 구획(칸). 반환 { sections: [{ id: 'mac'|'me'|'company/<slug>', title, rows, locked? }], cur, curName }
//   mac: 이 맥 전체(권한·새벽 정리·세션 설정). 개인 칸에서는 me + active 회사 모두, 회사 칸에서는 지금 회사 하나만 싣는다.
//   회사 칸에서는 개인 값을 읽지도 보내지도 않는다(me 구획은 locked 이고 rows 가 비어 있다). title 은 i18n 열쇠(회사는 이름을 name 에)
// 각 점검은 병렬·개별 타임아웃. 초과/예외는 '확인 불가'.
async function settingsRows(recheckCalendar) {
  const SP = require('./spaces');
  const cur = SP.curSpace();
  if (recheckCalendar && S.profile && S.profile.calendar) await readCalendar();
  const guard = (id, fn, ms, space) => withTimeout(Promise.resolve().then(fn).catch(() => row(id, 'unknown', 'set.fail')), ms, row(id, 'unknown', 'set.fail')).then((r) => (space ? { ...r, space } : r));
  const sp = SP.readSpaces();
  const vis = L.settingsShown({ cur, companies: sp ? sp.companies : [] }); // 회사 칸이면 개인 점검은 아예 돌리지 않는다
  const shown = vis.companies;
  const mac = Promise.all([
    ...(MANAGED ? [guard('home', checkHome, 1000)] : []), guard('dream', checkDream, 6000),
    guard('acc', checkAccessibility, 3000), guard('screen', checkScreen, 3000), guard('auto', checkAutomation, 1000),
    guard('cal', checkCalendar, 1000), guard('resume', checkResume, 1000), guard('wspv', checkWsPreview, 1000),
    guard('autochild', checkAutoChild, 1000), guard('anychild', checkAnyChild, 1000), guard('autowake', checkAutoWake, 1000), guard('autodone', checkAutoDone, 1000),
    guard('sched', checkSchedules, 1000),
  ]);
  const me = vis.me ? Promise.all([guard('auth', checkAuth, 20000), guard('hooks', checkHooks, 5000), guard('mem', () => checkMemoryFor('me'), 3000)]) : Promise.resolve([]);
  const cos = Promise.all(shown.map(async (c) => ({
    id: c.space, title: 'set.sec.co', name: c.name,
    rows: await Promise.all([guard('auth', () => checkCompanyAuth(c.slug), 20000, c.space), guard('hooks', async () => { const h = await checkHooksFor(c.space); return h.status === 'need' ? { ...h, action: 'hooksSync' } : h; }, 5000, c.space), guard('mem', () => checkMemoryFor(c.space), 3000, c.space)]),
  })));
  const [macRows, meRows, coSecs] = await Promise.all([mac, me, cos]);
  const cs = shown.find((c) => c.space === cur);
  return {
    sections: [{ id: 'mac', title: 'set.sec.mac', rows: macRows }, { id: 'me', title: 'set.sec.me', rows: meRows, locked: !vis.me }, ...coSecs],
    cur, curName: cs ? cs.name : '',
  };
}

// 시스템 설정 창 열기: 허용 목록(L.SETTINGS_PANES)의 딥링크만. 그 밖의 URL 은 열지 않는다.
function openSettingsPane(key) {
  const url = L.settingsPaneUrl(key);
  if (!url) return false;
  shell.openExternal(url).catch(() => { /* 열기 실패는 무시 */ });
  return true;
}

// ---- install.sh (미리보기 → 확인 → 실제 실행) ----
let installPreviewAt = 0;
let installPreviewHash = null; // 미리보기 때 install.sh 의 sha256
let installPreviewCount = 0;
const hashInstall = () => { try { return crypto.createHash('sha256').update(fs.readFileSync(installSh())).digest('hex'); } catch { return null; } };
let installBusy = false;
// install.sh 에 언어와 홈을 알린다(claude 폴더가 PATH 맨 앞). MARU_CLAUDE_THEME 은 Claude Code 화면 테마(theme 키)가 비어 있을 때만 쓰는 기본값으로, 앱 화면이 어두우면 dark 아니면 light 다
const installEnv = async () => { await resolveClaude(); return { ...childEnv(true), MARU_LANG: WS.curLang(), MARU_HOME: ROOT, MARU_CLAUDE_THEME: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' }; };
const installSh = () => (ROOT ? path.join(ROOT, 'install.sh') : null);
async function previewInstall() {
  if (!ROOT || !isFileSafe(installSh())) return { ok: false, reason: 'noInstall' };
  if (installBusy) return { ok: false, reason: 'busy' };
  installBusy = true;
  try {
    const r = await exec('/bin/bash', [installSh(), '--dry-run'], { timeout: 60000, maxBuffer: 1 << 20, env: await installEnv() });
    const output = L.cleanBlock(r.stdout + (r.stderr ? '\n' + r.stderr : ''));
    if (r.err) { installPreviewAt = 0; installPreviewHash = null; return { ok: false, reason: 'failed', output }; }
    installPreviewAt = Date.now(); installPreviewHash = hashInstall(); installPreviewCount = L.parseInstallSections(r.stdout).length;
    return { ok: true, output, sections: L.parseInstallSections(r.stdout) };
  } finally { installBusy = false; }
}
async function runInstall() {
  if (!ROOT || !isFileSafe(installSh())) return { ok: false, reason: 'noInstall' };
  if (installBusy) return { ok: false, reason: 'busy' };
  if (!installPreviewAt || Date.now() - installPreviewAt > 10 * 60 * 1000) return { ok: false, reason: 'expired' }; // 미리보기를 본 뒤에만
  const want = installPreviewHash; const count = installPreviewCount;
  installPreviewAt = 0; installPreviewHash = null;
  if (!want || hashInstall() !== want) return { ok: false, reason: 'changed' }; // 미리보기 이후 install.sh 가 바뀌면 거부
  installBusy = true;
  try {
    // main 에서도 한 번 더 확인(렌더러 대화상자와 별개)
    const ans = await dialog.showMessageBox(S.win, { type: 'question', buttons: [WS.tr('hooks.apply'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr('hooks.confirmTitle', { n: count }), detail: WS.tr('hooks.mainConfirm') });
    if (ans.response !== 0) return { ok: false, reason: 'cancelled' };
    const env = await installEnv(); // await 는 해시 확인 전에 끝낸다(확인과 실행 사이에 끼지 않게)
    if (hashInstall() !== want) return { ok: false, reason: 'changed' };
    const r = await exec('/bin/bash', [installSh()], { timeout: 120000, maxBuffer: 1 << 20, env });
    if (!r.err && S.setupState) INBOX.saveSetup({ connect: 'done' }); // 연결이 끝났음을 기록한다(첫 설정 상태)
    return { ok: !r.err, output: L.cleanBlock(r.stdout + (r.stderr ? '\n' + r.stderr : '')) };
  } finally { installBusy = false; }
}

// ---- 캘린더(opt-in, 메모리에만) ----
// 읽기 방식은 이 한 곳에서 고른다: 패키징된 앱(또는 소스 실행 + 개발용 옵트인 환경변수 MARU_APP_CAL_HELPER=1)이고 EventKit 도우미(maru-cal)가 심볼릭 링크 아닌 일반 파일·실행 가능·소유자가 현재 사용자나 root(group/other 쓰기 없음)이며 패키징 시 앱 Resources 안이면 그것을, 아니면 osascript(느리다)를 쓴다.
// 소스 실행에서는 macOS 가 권한 요청을 터미널/Electron 에 붙여 사용 목적 문구가 없으므로 옵트인 없이는 도우미를 쓰지 않는다. 원문 텍스트를 만드는 부분만 다르고 큐·캐시·파서는 같다.
// 도우미는 execFile 로 셸 없이 부르고 인자는 검증된 정수에서만 만든다. 일정 내용은 디스크·로그에 쓰지 않는다(종료 코드만 본다).
let calHelperOk = false; // 도우미가 한 번이라도 정상으로 읽었으면(권한 확인됨) 짧은 제한 시간을 쓴다
let calLastFail = false; // 마지막 도우미 읽기가 권한 문제가 아닌 실패(시간 초과·신호로 종료 등)였는지 — 설정 줄이 "처음 물어봅니다"를 계속 말하지 않게
const calAborts = new Set(); // 진행 중인 도우미 호출의 AbortController(끄면 모두 죽인다)
let calFirstGate = Promise.resolve(); // 권한을 아직 모를 때는 도우미 호출을 한 번에 하나씩(시스템 권한 창이 겹치지 않게)
function calHelperChoice() {
  if (!app.isPackaged && process.env.MARU_APP_CAL_HELPER !== '1') return null;
  const helper = app.isPackaged ? path.join(process.resourcesPath, 'native', 'maru-cal') : path.join(APP_DIR, 'native', 'bin', 'maru-cal');
  let isFile = false, executable = false, owned = false, realHelper = null, realResources = null;
  try {
    const st = fs.lstatSync(helper); // 심볼릭 링크는 따라가지 않는다
    isFile = st.isFile();
    owned = (st.uid === process.getuid() || st.uid === 0) && (st.mode & 0o022) === 0;
    fs.accessSync(helper, fs.constants.X_OK); executable = true;
    realHelper = fs.realpathSync(helper); if (app.isPackaged) realResources = fs.realpathSync(process.resourcesPath);
  } catch { /* 없음 */ }
  return L.calChooseReader({ helper, isFile, executable, owned, packaged: app.isPackaged, devOptIn: process.env.MARU_APP_CAL_HELPER === '1', realHelper, realResources }) === 'helper' ? helper : null;
}
// kind: 'today' | 'month' | 'day' -> { err, stdout, perm }
async function calRead(kind, y, m, d) {
  const helper = calHelperChoice();
  const hargs = helper ? L.calHelperArgs(kind, y, m, d) : null;
  if (helper && hargs) {
    const run = async () => {
      if (!calOn()) return { err: new Error('cal'), stdout: '', perm: false }; // 첫 읽기 대기열에서 기다리는 동안 꺼졌으면 띄우지 않는다
      const ac = new AbortController(); calAborts.add(ac);
      let r;
      try { r = await exec(helper, hargs, { timeout: calHelperOk ? L.CAL_HELPER_MS : L.CAL_HELPER_FIRST_MS, maxBuffer: 1 << 20, cwd: os.homedir(), signal: ac.signal }); } finally { calAborts.delete(ac); }
      if (ac.signal.aborted) return { err: new Error('cal'), stdout: '', perm: false }; // 꺼져서 죽인 호출: 결과를 버린다
      const st = L.calHelperExit(r.code);
      if (st === 'ok') { calHelperOk = true; calLastFail = false; } else if (st === 'perm') { calHelperOk = false; calLastFail = false; } else calLastFail = true;
      return { err: st === 'ok' ? null : (r.err || new Error('cal')), stdout: st === 'ok' ? r.stdout : '', perm: st === 'perm' };
    };
    if (calHelperOk) return run();
    const p = calFirstGate.then(run, run); calFirstGate = p.catch(() => {});
    return p;
  }
  const script = kind === 'today' ? L.CAL_SCRIPT : kind === 'month' ? L.calMonthScript(y, m) : kind === 'day' ? L.calDayScript(y, m, d) : null;
  if (!script) return { err: new Error('cal'), stdout: '', perm: false };
  const args = []; for (const line of script) args.push('-e', line);
  const r = await exec('/usr/bin/osascript', args, { timeout: L.CAL_OSA_MS, maxBuffer: 1 << 20, cwd: os.homedir() });
  return { err: r.err, stdout: r.stdout, perm: false };
}
// 달 단위 읽기(달력 카드·하루 보기): 'YYYY-MM' -> { state: 'pending'|'ok'|'fail', events, at, busy, used }. 최대 3달, 달마다 15분에 한 번만 다시 읽고, 읽기는 한 번에 하나(도우미 10초·osascript 90초 제한).
const calMonths = new Map(); let calMonthQueue = Promise.resolve();
const CAL_MONTH_TTL_MS = 15 * 60 * 1000; const CAL_MONTH_MAX = 3;
const calOn = () => FAKE_DAY || (!SMOKE && !FAKE_PROJ && !!(S.profile && S.profile.calendar)); // 스모크·설정 꺼짐이면 읽지 않는다
function ensureCalMonth(ym) {
  const p = L.parseYm(ym);
  if (!p || FAKE_DAY || !calOn()) return;
  let c = calMonths.get(ym);
  if (c && (c.busy || Date.now() - c.at < CAL_MONTH_TTL_MS)) return;
  if (!c) {
    while (calMonths.size >= CAL_MONTH_MAX) { let old = null; for (const [k, v] of calMonths) if (!v.busy && (!old || v.used < calMonths.get(old).used)) old = k; if (!old) return; calMonths.delete(old); }
    c = { state: 'pending', events: {}, at: 0, busy: false, used: Date.now() }; calMonths.set(ym, c);
  }
  c.busy = true;
  calMonthQueue = calMonthQueue.then(async () => {
    if (!calOn() || calMonths.get(ym) !== c) return;
    const r = await calRead('month', p.year, p.month);
    if (!calOn() || calMonths.get(ym) !== c) return; // 읽는 동안 꺼졌거나 밀려났으면 버린다
    c.busy = false; c.at = Date.now();
    c.perm = !!r.perm;
    if (r.perm) c.events = {}; // 권한이 없으면 옛 일정을 계속 보여 주지 않는다
    if (r.err) c.state = 'fail'; else { c.state = 'ok'; c.events = L.parseCalendarMonth(r.stdout, p.year, p.month); require('./spaces').noteLists('calendar', Object.values(c.events).flat().flatMap((x) => x.cals || [])); }
  }).catch(() => { c.busy = false; c.at = Date.now(); if (c.state === 'pending') c.state = 'fail'; });
}
// -> { state, events } (아직 읽지 않았으면 pending 이고 읽기를 시작한다)
function calMonthGet(ym) {
  if (FAKE_DAY) return { state: 'ok', events: ST.fakeMonthEvents(ym) };
  ensureCalMonth(ym);
  const c = calMonths.get(ym);
  if (c) c.used = Date.now();
  return c ? { state: c.state, events: c.events, perm: !!c.perm && c.state === 'fail' } : { state: 'pending', events: {} };
}
// 하루 상세 읽기(하루 보기가 열려 있을 때만): 'YYYY-MM-DD' -> { state, events, at, busy, started, used, fails, okAt }. 최대 5일, 하루마다 5분에 한 번만 다시 읽고, 달 읽기와 같은 큐를 쓴다(읽기는 한 번에 하나). 메모리에만 둔다.
// used = 그 날을 마지막으로 요청한 때(days:detail 마다 갱신). 큐에서 차례가 왔을 때 used 가 오래됐으면(이미 떠난 날) 읽지 않고 건너뛴다. 다시 읽기가 실패하면 이전 상세를 연속 2번·15분까지만 남기고 그 뒤에는 'fail' 이다.
const calDays = new Map();
const CAL_DAY_TTL_MS = 5 * 60 * 1000; const CAL_DAY_MAX = 5;
function ensureCalDay(day) {
  if (!L.validDay(day) || FAKE_DAY || !calOn()) return;
  const y = +day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
  if (!L.calDayScript(y, m, d)) return; // 날짜 검증
  let c = calDays.get(day);
  if (c) c.used = Date.now();
  if (c && (c.busy || Date.now() - c.at < CAL_DAY_TTL_MS)) return;
  if (!c) {
    while (calDays.size >= CAL_DAY_MAX) { const old = L.calDayVictim([...calDays]); if (old === null) return; calDays.delete(old); } // 가득 차면 쉬는 것, 없으면 아직 시작하지 않은 대기 중 가장 오래된 것을 밀어낸다
    c = { state: 'pending', events: [], at: 0, busy: false, started: false, used: Date.now(), fails: 0, okAt: 0 }; calDays.set(day, c);
  }
  c.busy = true; c.started = false;
  const fail = () => { c.busy = false; c.at = Date.now(); c.fails++; c.state = c.state === 'pending' ? 'fail' : L.calDayAfterFail(c, c.at); if (c.state === 'fail') c.events = []; };
  calMonthQueue = calMonthQueue.then(async () => {
    if (!calOn() || calDays.get(day) !== c) return;
    if (L.calDayJobStale(c.used, Date.now())) { c.busy = false; if (c.state === 'pending') calDays.delete(day); return; } // 이미 떠난 날: 읽지 않고(달 큐를 늦추지 않는다) 건너뛴다
    c.started = true;
    const r = await calRead('day', y, m, d);
    if (!calOn() || calDays.get(day) !== c) return; // 읽는 동안 꺼졌거나 밀려났으면 버린다
    c.perm = !!r.perm;
    if (r.perm) { c.busy = false; c.at = Date.now(); c.fails++; c.state = 'fail'; c.events = []; return; } // 권한 없음: 옛 상세를 남기지 않는다
    const evs = r.err ? null : L.parseCalendarDay(r.stdout, y, m, d); // null = 읽기 실패(상한 초과·형식 오류), []는 일정 없음
    if (!evs) { fail(); return; }
    c.busy = false; c.at = Date.now(); c.state = 'ok'; c.events = evs; c.fails = 0; c.okAt = c.at;
    require('./spaces').noteLists('calendar', evs.flatMap((x) => [x, ...(x.more || [])].map((b) => b.cal)));
  }).catch(() => { if (calDays.get(day) === c) fail(); });
}
// -> { state, events } (아직 읽지 않았으면 pending 이고 읽기를 시작한다)
function calDayGet(day) {
  if (FAKE_DAY) return { state: 'ok', events: ST.fakeDayDetail(day) };
  ensureCalDay(day);
  const c = calDays.get(day);
  if (c) c.used = Date.now();
  return c ? { state: c.state, events: c.events, perm: !!c.perm && c.state === 'fail' } : { state: 'pending', events: [] };
}
let calRun = null;
function calDropAll() { S.cal = { pending: false, ok: false, events: [] }; calMonths.clear(); calDays.clear(); }
function readCalendar() {
  if (!S.profile || !S.profile.calendar) { calDropAll(); S.rem = REM_OFF; for (const ac of calAborts) ac.abort(); calRun = null; remRun = null; return Promise.resolve(); } // 꺼지면 달·하루 캐시·미리 알림도 모두 버리고 진행 중인 도우미 호출은 죽인다
  if (FAKE_PROJ) return Promise.resolve();
  if (calRun) return calRun;
  S.cal = { ...S.cal, pending: true };
  const mine = calRun = calRead('today').then((r) => {
    if (!S.profile || !S.profile.calendar) S.cal = { pending: false, ok: false, events: [] }; // 읽는 동안 꺼졌으면 버림
    else if (r.perm) calDropAll(); // 권한이 없으면 메모리의 옛 일정도 모두 버린다
    else S.cal = r.err ? { pending: false, ok: false, events: [] } : { pending: false, ok: true, events: L.parseCalendarOutput(r.stdout) };
    if (S.cal.ok) require('./spaces').noteLists('calendar', S.cal.events.flatMap((x) => x.cals || [])); // 설정 화면의 목록 선택지
  }).then(readReminders).finally(() => { if (calRun === mine) calRun = null; }); // 미리 알림은 일정 뒤에 읽는다(처음 권한 창이 겹치지 않게)
  return mine;
}
// ---- 미리 알림: 캘린더 읽기를 켜면 함께 읽는다(도우미로만, 권한은 따로 묻는다). 마루가 넣은 알림이 알림 위젯에 보이게 한다. 메모리에만 둔다 ----
// S.rem.state: 'off'(꺼짐·도우미 없음) | 'ok' | 'perm'(권한 없음) | 'fail'
const REM_OFF = { state: 'off', items: [] };
let remHelperOk = false; // 미리 알림 권한이 확인되었으면 짧은 제한 시간(처음에는 권한 창 답을 기다린다)
let remRun = null; // 겹쳐 부르지 않는다(1분마다 + 캘린더 읽기 뒤)
// 1분 틱: 권한이 확인되기 전(처음 권한 창 무응답 등)에는 15분에 한 번만 다시 묻는다(창이 1분마다 다시 뜨지 않게). 캘린더 읽기 뒤에는 바로 읽는다
let remLastTry = 0;
function readRemindersTick() { return remHelperOk || Date.now() - remLastTry >= 15 * 60 * 1000 ? readReminders() : Promise.resolve(); }
function readReminders() {
  if (remRun) return remRun;
  const helper = calOn() && !FAKE_DAY ? calHelperChoice() : null;
  if (!helper) { S.rem = REM_OFF; return Promise.resolve(); }
  remLastTry = Date.now();
  const run = async () => {
    if (!calOn()) { S.rem = REM_OFF; return; }
    const ac = new AbortController(); calAborts.add(ac);
    let r;
    try { r = await exec(helper, L.calHelperArgs('reminders'), { timeout: remHelperOk ? L.CAL_HELPER_MS : L.CAL_HELPER_FIRST_MS, maxBuffer: 1 << 20, cwd: os.homedir(), signal: ac.signal }); } finally { calAborts.delete(ac); }
    if (ac.signal.aborted || !calOn()) { S.rem = REM_OFF; return; } // 읽는 동안 꺼졌으면 버림
    const st = L.calHelperExit(r.code);
    remHelperOk = st === 'ok';
    S.rem = st === 'ok' ? { state: 'ok', items: L.parseReminders(r.stdout) } : { state: st, items: [] }; // 권한이 없거나 실패면 옛 목록을 버린다
    require('./spaces').noteLists('reminders', S.rem.items.map((x) => x.list));
  };
  let p;
  if (remHelperOk) p = run();
  else { p = calFirstGate.then(run, run); calFirstGate = p.catch(() => {}); } // 권한을 아직 모르면 캘린더 읽기와 한 줄로 세운다(시스템 권한 창이 겹치지 않게)
  const mine = remRun = p.finally(() => { if (remRun === mine) remRun = null; });
  return mine;
}

// ---- 칸별 목록의 선택지: 맥에 있는 캘린더·미리 알림 목록 이름 전체(일정이 없는 캘린더도). 권한이 확인된 뒤에만 부른다(권한 창을 띄우지 않는다) ----
async function readListNames() {
  const helper = calOn() && !FAKE_DAY ? calHelperChoice() : null;
  if (!helper) return;
  for (const [kind, ok] of [['calendar', calHelperOk], ['reminders', remHelperOk]]) {
    if (!ok) continue;
    try {
      const r = await exec(helper, L.calHelperArgs('lists-' + kind), { timeout: L.CAL_HELPER_MS, maxBuffer: 1 << 20, cwd: os.homedir() });
      if (L.calHelperExit(r.code) === 'ok') require('./spaces').noteLists(kind, L.parseListNames(r.stdout));
    } catch { /* 못 읽으면 일정에서 본 이름만 */ }
  }
}

// ---- 업그레이드(다른 모듈 updater.js 계약에 연결만) ----
const upd = { raw: null, view: { status: 'unconfigured', current: VERSION }, dmgPath: null, busy: false, avail: false }; // avail: 마지막으로 성공한 확인 기준(error 는 유지)
async function checkUpdates(fetchRepo) {
  if (!S.updater || typeof S.updater.checkForUpdates !== 'function') { upd.raw = null; upd.view = { status: 'unconfigured', current: VERSION }; return upd.view; }
  try {
    const r = await withTimeout(S.updater.checkForUpdates({ currentVersion: VERSION, repoRoot: ROOT, fetchRepo: fetchRepo === true }), 30000, { status: 'error', current: VERSION });
    upd.raw = r; upd.view = L.sanitizeUpdate(r, VERSION);
  } catch { upd.raw = null; upd.view = { status: 'error', current: VERSION }; }
  if (upd.view.status !== 'available') upd.dmgPath = null;
  upd.avail = L.updKeepAvailable(upd.avail, upd.view.status);
  return upd.view;
}
// 이전 업데이트의 마무리 결과(한 번만 보여 준다)
async function finishPendingInstall() {
  if (!S.updater || typeof S.updater.finishPendingInstall !== 'function') return;
  try {
    const r = await withTimeout(Promise.resolve(S.updater.finishPendingInstall()), 15000, null);
    if (r && typeof r === 'object' && ['installed', 'rolledBack', 'failed'].includes(r.status)) {
      S.finishNotice = { status: r.status, version: L.cleanVersion(r.version), message: typeof r.message === 'string' ? L.cleanBlock(r.message, 400).split('\n')[0].slice(0, 200) : '' };
    }
  } catch { /* 무시 */ }
}
const errText = (e) => L.cleanBlock(String(e && e.message ? e.message : ''), 300).split('\n')[0].slice(0, 200);

// ---- IPC (좁은 API만, 입력 검증) ----
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// @MX:ANCHOR [shell-ipc-origin] IPC 를 보낸 창과 프레임을 확인한다
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 이 검사를 느슨하게 하지 않는다
// @MX:REASON 느슨해지면 다른 프레임이나 창이 모든 IPC 를 부를 수 있다
function fromMain(e) {
  // 폰 요청(main/mobile.js 가 만든 이벤트): 허용 목록·칸·인자 검사를 거친 것만 여기까지 온다(docs/specs/mobile.md R2·R6)
  if (e && Object.prototype.hasOwnProperty.call(e, MOB.mobileMark())) return MOB.eventOk(e);
  if (!S.win || S.win.isDestroyed() || e.sender !== S.win.webContents) return false;
  const fr = e.senderFrame;
  return !!fr && fr === S.win.webContents.mainFrame && fr.url === INDEX_URL;
}

// 모든 pty 채널은 작업 공간 id 를 받고, main 의 표에 없는 id 는 조용히 버린다
const wsFrom = (e, id) => (fromMain(e) ? wsOf(id) : null);
ipcMain.handle('pty:start', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000)) return false;
  if (w.term) { // 렌더러가 다시 붙은 경우(화면 복구): 이어서 흘려보내고, 크기를 한 번 흔들어 앱이 다시 그리게 한다
    try { w.term.resize(cols > 2 ? cols - 1 : cols + 1, rows); setTimeout(() => { try { if (w.term) w.term.resize(cols, rows); } catch { /* 종료 */ } }, 60); } catch { /* 종료 직후 */ }
    return true;
  }
  if (w.exited) return true; // 끝난 세션은 자동으로 되살리지 않는다(다시 시작은 pty:restart)
  return WS.spawnPty(w, cols, rows);
});
ipcMain.handle('pty:restart', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000)) return false;
  // 요청 표지(restartTicket): read:restart 와 ws:resume-prev 가 적는다. 한 번 쓰면 지운다. 표지가 없으면 restartResume 은 쓰지 않고 지운다(터미널의 다시 시작 등은 지금처럼 새 세션)
  const tk = w.restartTicket; w.restartTicket = null;
  let back = null;
  if (tk && tk.src === 'read') { // 읽기 화면의 다시 시작: 3초 안·같은 끝난 pty·여전히 끝난 상태일 때만. 어긋나면 아무것도 하지 않는다(살아 있는 세션을 끊지 않는다)
    const resumeSid = w.restartResume; w.restartResume = null;
    if (!L.restartTicketOk(tk, Date.now(), w.ptyGen, OPEN.readEndedOf(w, Date.now()))) return false;
    back = tk.mode === 'resume' && L.validSessionUuid(resumeSid) ? resumeSid : null;
  } else if (tk && tk.src === 'resume-prev' && Date.now() - tk.at < 10000) back = L.validSessionUuid(w.restartResume) ? w.restartResume : null; // 10초 넘게 남은 표지는 쓰지 않는다(렌더러가 요청을 받지 못한 경우) // "원래 세션 열기"(ws:resume-prev)가 정한 값을 그대로 쓴다
  w.restartResume = null;
  WS.killPty(w);
  w.fellBack = false; w.resumeFailed = false; w.fromTodo = false;
  w.claudeSid = null; w.claudeSidAt = null; w.resumeSid = null; w.pendingResume = back; w.prevSid = null; // 새 세션이면 새 uuid 는 spawnPty 가 만든다
  WS.saveWsLater();
  return WS.spawnPty(w, cols, rows);
});
ipcMain.on('pty:write', (e, id, data) => {
  const w = wsFrom(e, id);
  if (!w || typeof data !== 'string' || data.length > 1 << 20 || !w.term) return;
  if (L.isUserInput(data)) w.typedN = (w.typedN || 0) + 1; // 터미널이 스스로 보내는 응답은 입력으로 세지 않는다
  if (L.shouldDropPrev({ data, typedN: w.typedN || 0, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); } // 새 세션에서 첫 프롬프트를 보냈다
  w.draft = L.draftStep(w.draft, data); // 입력줄에 보내지 않은 글이 있을 것 같은가(원격 토글이 쓰던 글을 건드리지 않게)
  // 터미널의 자동 응답(포커스·커서 위치·장치 속성·상태 보고·시작 질문의 답)과 단추 없는 마우스 움직임 보고만 입력이 아니다(writeRaw). 조금이라도 다르면 입력(isUserInput 은 방향키까지 응답으로 봐서 쓰지 않는다)
  if (L.isPassiveTermInput(data)) TUI.writeRaw(w, data); else TUI.write(w, data, 'user');
});
// 터미널 Esc 로 끊은 턴의 직전 글. 대화 기록은 Esc 시각마다 한 번만 읽는다(1초 폴링마다 읽지 않는다)
function escBackOf(w, now) {
  if (!(w.escAt > 0) || now - w.escAt > L.ESC_BACK_MS) return null;
  const interrupted = L.escInterrupted(ST.readAgentState(w), w.escAt, now);
  if (!interrupted) return null;
  if (!w.escBack || w.escBack.at !== w.escAt) w.escBack = { at: w.escAt, text: READ.talkLastUserTextOf(w) };
  return L.escBackView(w.escAt, now, interrupted, w.escBack.text);
}
// 사용자가 이 작업 공간 터미널에서 Esc 를 눌렀다(렌더러가 신뢰된 keydown 만 보낸다). busy/waiting 일 때만 시각을 적는다. 상태 파일은 쓰지 않는다
ipcMain.on('pty:esc', (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !w.term) return;
  const now = Date.now();
  const st = L.effectiveAgent(ST.readAgentState(w), now, w.lastOutputAt, undefined, w.escAt);
  if (st === 'busy' || st === 'waiting') w.escAt = now;
});
ipcMain.on('pty:resize', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000) || !w.term) return;
  try { w.term.resize(cols, rows); } catch { /* 종료 직후 */ }
});
ipcMain.handle('ws:get', (e) => {
  if (!fromMain(e)) return null;
  const cur = wsOf(S.activeId);
  if (TEST_UI === 'readfill' && cur && cur.term && !cur.devFillSeeded) { // pty 가 뜬 뒤에만(spawnPty 가 띠를 비운다) // 시험 전용(MARU_APP_UI=readfill): 지어낸 띠 2개. pty·터미널에 쓰지 않는다
    cur.devFillSeeded = true; const en = WS.curLang() === 'en';
    cur.readFills = L.readFillPush([], { id: 'devfill1', text: en ? 'Continue the project. Start by listing what is left.' : '프로젝트를 이어서 하자. 남은 일부터 정리해 줘.' }, L.READ_FILL_MAX);
    cur.readFills = L.readFillPush(cur.readFills, { id: 'devfill2', text: en ? 'I opened a sub-session: docs-review (~/work/docs). Check its report when it arrives, and keep going from there with the next step.' : '하위 세션을 직접 열었어: 문서 점검 (~/work/docs). 보고가 오면 이어서 봐 줘. 그 결과에 따라 다음 단계도 같이 정하자.' }, L.READ_FILL_MAX);
  }
  const list = WS.wsView();
  if (cur && cur.noteKind && !cur.noteShownAt) cur.noteShownAt = Date.now(); // 활성 탭에 처음 보여 준 시각(그때부터 몇 초)
  return { list, active: S.activeId, collapsed: WS.wsCollapsed(), consent: KIDS.consentView() };
});
// 새로 시작한 탭의 안내에서 "원래 세션 열기": 남겨 둔 prevSid 를 main 이 다시 검증하고(폴더·기록·소유자·열려 있는 탭), 이 탭을 그 세션으로 다시 시작한다
ipcMain.handle('ws:resume-prev', async (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !L.validSessionUuid(w.prevSid) || !w.term || !ROOT || !WS.resumeActive()) return { ok: false, reason: 'invalid' };
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  if (!WS.claudeFound()) return { ok: false, reason: 'not-ready' };
  const dec = L.decideTodoOpen({ sid: w.prevSid, cwd: w.cwd }, { projectsDir: OPEN.projectsDirs(w.space)[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: OPEN.openWorkspacesForDecision().filter((x) => x.id !== w.id), fs: OPEN.decisionFs });
  if (dec.action === 'switch') { WS.activate(dec.wsId); return { ok: true, mode: 'switched' }; } // 이미 다른 탭에서 열려 있다
  if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-transcript' ? 'no-transcript' : 'no-folder' };
  if (dec.recent && !w.prevClearSid && !(await INBOX.confirmBox(WS.tr('dlg.resumeLive.title'), WS.tr('dlg.resumeLive.detail'), WS.tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
  if (wsOf(id) !== w || !w.term) return { ok: false, reason: 'invalid' };
  w.restartResume = dec.sid; w.restartTicket = { src: 'resume-prev', at: Date.now(), gen: w.ptyGen }; // 렌더러가 화면을 비우고 pty:restart 를 부르면 spawnPty 가 --resume 을 붙인다. 표지의 출처(resume-prev)로 읽기 화면 길과 구분한다
  WS.sendToRenderer('pty:restart-request', w.id);
  return { ok: true, mode: 'resuming' };
});
ipcMain.handle('ws:activate', (e, id) => { if (!wsFrom(e, id)) return false; WS.activate(id); return true; });

ipcMain.handle('ws:new-pick', (e) => (fromMain(e) ? WS.pickNewFolder() : { ok: false, reason: 'invalid' })); // 새 작업 공간 창의 「폴더 고르기」: 표시용 문자열과 표(token)만 돌려준다
ipcMain.handle('ws:new-default', (e) => (fromMain(e) ? WS.newFolderDefault() : { ok: false, reason: 'invalid' })); // 'new' 모드로 열 때만: 마루 폴더를 검사해 표를 만든다(인자 없음)
ipcMain.handle('ws:new-create', (e, p) => (fromMain(e) ? WS.createNewWorkspace(p) : { ok: false, reason: 'invalid' })); // 표·이름·강아지만 받는다(경로 없음)
// 작업 공간 강아지 바꾸기: 고를 수 있는 다섯 종류(DOG_SUB)만 받는다. 마루 작업 공간도 고른 종류로 보인다(고르지 않았으면 골든)
ipcMain.handle('ws:breed', (e, id, breed) => {
  const w = wsFrom(e, id);
  if (!w || !L.validBreed(breed)) return { ok: false, reason: 'invalid' };
  if (w.breed === breed) return { ok: true };
  w.breed = breed;
  WS.wsChanged(true);
  return { ok: true };
});
ipcMain.handle('ws:close', (e, id) => (wsFrom(e, id) ? WS.closeWorkspace(id) : { ok: false, reason: 'invalid' }));
// 작업 공간 이름 변경: 제목은 main 이 다시 무해화·40자 상한을 적용하고(비면 거부, 기존 제목 유지), 다른 작업 공간과 겹치면 " 2" 를 붙인다(자기 자신의 현재 제목은 겹침 대상이 아니다)
// 작업 공간 폴더를 Finder 에서 보인다. 렌더러는 작업 공간 id 만 보낸다(경로는 main 이 가진 w.cwd). pty 에는 아무것도 쓰지 않는다
ipcMain.handle('ws:reveal', (e, id) => {
  const w = wsFrom(e, id);
  if (!w || typeof w.cwd !== 'string' || !w.cwd) return { ok: false, reason: 'invalid' };
  if (ASK.ASK_FAKE()) return { ok: false, reason: 'invalid' }; // 시험·스모크 모드는 바깥 앱을 부르지 않는다
  let lst = null; let st = null; let real = '';
  try { lst = fs.lstatSync(w.cwd); real = fs.realpathSync(w.cwd); st = fs.statSync(real); } catch { /* 없음: 판정이 no-folder 로 거부한다 */ }
  const v = L.wsRevealVerdict({ lst, st, real, uid: process.getuid() });
  if (!v.ok) return { ok: false, reason: v.reason };
  try { shell.showItemInFolder(v.path); } catch { return { ok: false, reason: 'no-folder' }; }
  return { ok: true };
});
// ---- 답변 속 경로 열기 ----
// 후보 글(답변 속 코드 조각)을 작업 공간 폴더 기준으로 풀고 판정한다. 통과하면 { ok: true, path: realpath }
// 작업 공간 폴더 밖을 가리키는 글은 파일 시스템을 보지 않고 거부한다(응답 없는 볼륨의 경로로 읽기 화면을 멈추지 못하게)
async function openResolve(w, text, base) {
  try {
    if (!w || typeof w.cwd !== 'string' || !w.cwd) return { ok: false, reason: 'invalid' };
    const c = L.readPathCand(text);
    if (!c) return { ok: false, reason: 'invalid' };
    const abs = path.resolve(c.startsWith('/') ? c : c.startsWith('~/') ? path.join(os.homedir(), c.slice(2)) : path.join(w.cwd, c));
    const baseReal = typeof base === 'string' && base ? base : await fs.promises.realpath(w.cwd);
    if (!L.pathInside(abs, path.resolve(w.cwd)) && !L.pathInside(abs, baseReal)) return { ok: false, reason: 'outside' };
    const lst = await fs.promises.lstat(abs); const real = await fs.promises.realpath(abs); const st = await fs.promises.stat(real);
    return L.readOpenVerdict({ lst, st, real, baseReal, uid: process.getuid() });
  } catch { return { ok: false, reason: 'no-file' }; }
}
// 대화 항목의 경로 후보 가운데 지금 열 수 있는 것에 토큰(o)을 붙인다. 토큰은 작업 공간마다 따로이고 경로 글 하나에 하나다
async function openAnnotate(w, items) {
  const list = L.readPathPieces(items, L.READ_OPEN_MAX, true).map(({ piece, cand }) => ({ obj: piece, key: 'o', cand })).concat(L.surfPathSlots(items, L.READ_OPEN_MAX)); // 코드 조각(미리보기 범주의 확장자까지)과 화면 블록의 sub·kv 값
  if (!list.length || !w) return;
  if (!w.openTok) { w.openTok = new Map(); w.openByTok = new Map(); }
  const FILES = require('./files'); const known = FILES.knownPaths(w); // 이 세션이 만든 파일이면 작업 공간 밖이어도 미리보기를 연다(app-shell R18)
  const seen = new Map();
  for (const { obj, key, cand } of list) {
    let ok = seen.get(cand);
    if (ok === undefined) { ok = !!(await FILES.resolveCand(w, cand, known)); seen.set(cand, ok); }
    if (!ok) continue;
    let tok = w.openTok.get(cand);
    if (!tok) { tok = crypto.randomBytes(12).toString('hex'); L.readOpenTokPut(w.openTok, w.openByTok, cand, tok, L.READ_OPEN_TOKENS_MAX); }
    obj[key] = tok;
  }
}
// @MX:ANCHOR [read-open-path] 답변 속 파일을 기본 앱으로 연다
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 렌더러가 준 값은 작업 공간 id 와 토큰뿐이다. 경로는 main 이 토큰으로 찾고 누를 때 다시 판정한다
// @MX:REASON 답변 글은 신뢰할 수 없다. 판정 없이 열면 작업 공간 밖 파일이나 실행 파일이 열린다
ipcMain.handle('read:open-path', async (e, id, token) => {
  const w = wsFrom(e, id);
  if (!w || !L.validOpenToken(token)) return { ok: false, reason: 'invalid' };
  if (ASK.ASK_FAKE()) return { ok: false, reason: 'invalid' }; // 시험·스모크 모드는 바깥 앱을 부르지 않는다
  const cand = w.openByTok ? w.openByTok.get(token) : null;
  if (!cand) return { ok: false, reason: 'invalid' };
  const v = await openResolve(w, cand);
  if (!v.ok) return { ok: false, reason: v.reason };
  try { const err = await shell.openPath(v.path); if (err) return { ok: false, reason: 'open' }; } catch { return { ok: false, reason: 'open' }; }
  return { ok: true };
});
ipcMain.handle('ws:rename', (e, id, title) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  const clean = L.cleanWsTitle(title);
  if (!clean) return { ok: false, reason: 'title' };
  const next = L.uniqueTitle(clean, [...wss.values()].filter((o) => o !== w).map((o) => o.title));
  if (next === w.title) return { ok: true, title: w.title }; // 같은 제목이면 아무것도 하지 않는다
  w.title = next;
  WS.wsChanged(true); // 즉시 저장 + 화면·메뉴·트레이 갱신
  return { ok: true, title: next };
});
// 작업 공간 순서 바꾸기: beforeId 는 같은 형제 묶음(최상위끼리·한 부모의 자식끼리)의 id 이거나 null(묶음 맨 끝). 검증·계산은 L.reorderWs. 같은 Map 을 비우고 다시 넣어 순서만 바꾼다(객체는 그대로)
ipcMain.handle('ws:reorder', (e, id, beforeId) => {
  const w = wsFrom(e, id);
  if (!w || (beforeId !== null && (typeof beforeId !== 'string' || !wss.has(beforeId)))) return { ok: false, reason: 'invalid' };
  const next = L.reorderWs([...wss.values()].map((o) => ({ id: o.id, parentId: o.parentId })), id, beforeId);
  if (!next) return { ok: false, reason: 'invalid' };
  const all = new Map(wss); wss.clear(); for (const k of next) wss.set(k, all.get(k));
  WS.wsChanged(true); // 즉시 저장 + 화면·메뉴(⌘숫자 이름)·트레이 갱신
  return { ok: true };
});
ipcMain.handle('panels:get', (e) => (fromMain(e) ? ST.panels() : null));
// 렌더러가 본 항목(shown = 제목+"\n"+프롬프트)이 main 의 index 번 항목과 같을 때만 처리. 쓰는 문장은 항상 main 의 프롬프트.
// 대상은 활성 작업 공간뿐(id 가 활성이 아니면 거부).
ipcMain.handle('quest:fill', (e, id, index, shown) => {
  const w = wsFrom(e, id);
  if (!w || !int(index, 0, S.cache.todos.length - 1)) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const item = L.matchTodo(S.cache.todos, index, shown);
  if (!item) return { ok: false, reason: 'stale' };
  if (!item.prompt) return { ok: false, reason: 'no-prompt' }; // 사용자가 직접 할 일
  return OPEN.deliverPrompt(w, item.prompt);
});

// 읽기 화면 입력창에 파일 경로를 끼워 넣을 글(L.buildDropMessage: 경로마다 따옴표로 감싼 글)을 돌려준다. 터미널에는 아무것도 쓰지 않는다(markIn·draft 를 건드리지 않는다). 파일 내용은 읽지 않는다. 글만 돌려준다.
// 판정(순서·빈도 제한)은 L.readDropGate 가 한다: 그 작업 공간의 읽기 화면이 켜져 있다고 main 이 알고(w.readOn) pty 가 살아 있을 때만 받는다. 파일 시스템 확인(lstat)만 여기서 한다
ipcMain.handle('read:drop-paths', (e, id, paths) => {
  const w = wsFrom(e, id);
  const g = L.readDropGate({ hasWs: !!w, isArray: Array.isArray(paths), count: Array.isArray(paths) ? paths.length : 0, active: !!w && w.id === S.activeId, nativeBusy: !!(S.picking || S.closing || S.quitAsking || S.restarting), readOn: !!w && w.readOn === true, hasTerm: !!w && !!w.term, stamps: w ? w.readDropStamps : null, nowMs: KIDS.monoMs(), paths });
  if (w && Array.isArray(g.stamps)) w.readDropStamps = g.stamps.slice(-L.READ_DROP_RATE_MAX);
  if (!g.ok) return { ok: false, reason: g.reason };
  for (const p of paths) {
    try { const st = fs.lstatSync(p); if (!(st.isFile() || st.isDirectory() || st.isSymbolicLink())) return { ok: false, reason: 'missing' }; } catch { return { ok: false, reason: 'missing' }; }
  }
  return { ok: true, text: g.text };
});

// ---- 원격 제어(Remote Control) 토글 ----
// 사용자가 누르면 활성 작업 공간 세션 입력줄에 고정 문장 `/remote-control` 을 붙여넣기로 감싸 넣고 Enter 를 보낸다(켜기·끄기 모두 같은 명령). 렌더러가 준 글은 어디에도 쓰지 않는다.
// 처음 쓸 때 Claude Code 가 터미널에서 묻는 동의는 앱이 대신 답하지 않는다. 연결 여부는 확인된 증거(훅 기록의 rc, 터미널의 "/remote-control is active")로만 정한다.
const RC_COMMAND = '\x1b[200~/remote-control\x1b[201~\r';
function rcViewOf(w, rec, now) {
  const base = { hookRc: rec ? rec.rc === true : undefined, hookAt: rec ? rec.atMs : NaN, seenAt: w.rcSeenAt || 0, asked: w.rcAsked || null, askedAt: w.rcAskedAt || 0, now };
  return L.rcView(base);
}
// 입력줄에 문장을 써 넣어도 되는지 가리는 입력(rcToggle 과 읽기 화면 입력창이 같은 판정을 쓴다)
function sendCtxOf(w, now) {
  const state = ST.wsState(w); const quietMs = now - (w.lastOutputAt || 0); const bp = w.bracketed === true;
  // 훅 기록 전(none)의 준비 판정은 하위 세션 브리핑 채우기(prefillChild)와 같은 fillStep 이다: Claude 가 떴고(claudeUpNow) 붙여넣기 모드이며 출력이 READY_QUIET_MS 이상 조용하고 포그라운드가 셸이 아니다
  const ready = !!w.term && L.fillStep({ elapsedMs: 0, timeoutMs: 1, exists: true, active: true, hasTerm: true, state, claudeOnly: true, claudeUp: WS.claudeUpNow(w), bracketed: bp, quietMs, procName: OPEN.termProc(w), typed: false }).do === 'fill';
  return { hasTerm: !!w.term, shellFront: OPEN.shellFront(w), bracketed: bp, state, dirty: w.draft === true, quietMs, ready,
    cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: WS.claudeFound() }) };
}
// 문장을 쓴다(RC_COMMAND 고정 문장뿐). asked: 이번 요청의 방향
function rcSend(w, now, asked) {
  TUI.write(w, RC_COMMAND, 'rc'); // 원격 토글도 터미널 입력이다: 읽기 입력창은 다음 답변이 끝날 때까지 잠긴다
  // typedN 은 올리지 않는다: 이 문장은 사용자가 쓴 첫 프롬프트가 아니라서 shouldDropPrev(이전 세션 포인터 버리기)·sessionUuidOf(이어 열기 uuid 신뢰)가 달라지면 안 된다
  w.rcAsked = asked; w.rcAskedAt = now; w.draft = false;
  WS.wsChanged(false);
  return { ok: true, asked };
}
let rcConfirming = false; // 「원격 확인 중」 확인 창이 떠 있는 동안 다시 누르지 못하게
async function rcToggle(w) {
  if (!w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (S.picking || S.closing || S.quitAsking || S.restarting || rcConfirming) return { ok: false, reason: 'busy-ui' };
  const now = Date.now();
  const view = rcViewOf(w, ST.readAgentState(w), now);
  const can = L.rcCanSend({ ...sendCtxOf(w, now), view });
  if (can.ok) return rcSend(w, now, view === 'on' ? 'off' : 'on');
  if (can.reason !== 'unknown') return can;
  // 「원격 확인 중」: 나머지 조건이 모두 맞을 때만 확인 창을 띄우고, 승인하면 조건을 다시 보고 한 번 더 보낸다(rcCanSend 의 unknown 거부는 그대로다)
  const pre = L.rcCanSendConfirmed({ ...sendCtxOf(w, now), view });
  if (!pre.ok) return pre;
  rcConfirming = true;
  const term = w.term;
  let yes = false; let snap = null;
  try {
    yes = await INBOX.confirmBox(WS.tr('rc.confirm.title'), WS.tr('rc.confirm.detail'), WS.tr('rc.confirm.ok'));
    if (yes) snap = await READ.readSnapOf(w); // 터미널 화면(읽기 보내기와 같은 읽기). 확인 창이 떠 있던 동안 질문 창이 떴을 수 있다
  } finally { rcConfirming = false; }
  if (!yes) return { ok: false, reason: 'cancel' };
  // 아래에는 기다리는 곳이 하나도 없다: 화면을 받은 같은 틱에서 조건을 다시 보고 곧바로 쓴다(readSendChecked 와 같은 순서)
  const now2 = Date.now();
  if (!wss.has(w.id) || w.id !== S.activeId || w.term !== term || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'inactive' };
  const view2 = rcViewOf(w, ST.readAgentState(w), now2);
  const v = L.rcResendVerdict({ ctx: { ...sendCtxOf(w, now2), view: view2 }, boxOk: L.promptBoxCheck(snap).ok, rcAsked: w.rcAsked }); // 표시가 풀렸으면 보내지 않고, 화면에 빈 입력줄 상자가 없으면 쓰지 않는다
  if (v.act !== 'send') return { ok: false, reason: v.reason };
  return rcSend(w, now2, v.asked); // 앞 요청의 방향을 다시 요청한다
}
ipcMain.handle('rc:toggle', (e, id) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  return rcToggle(w);
});
// 켜기를 요청했는데 60초 뒤 꺼짐으로 확정되면 이유를 한 번 알린다(요청마다 한 번, 요청 뒤 3분까지). 켜짐을 본 기록은 요청이 걸린 모든 작업 공간에서 남기고, 알림은 활성 작업 공간 몫만 띄운다. 표시 값 rcView 는 바꾸지 않는다
function trackRc() {
  const now = Date.now();
  for (const w of wsOrder()) {
    if (!w.term || !w.rcAsked) continue;
    const view = rcViewOf(w, ST.readAgentState(w), now);
    if (view === 'on' && w.rcAsked === 'on') w.rcOnSeenAt = w.rcAskedAt; // 이 요청 동안 연결된 적이 있다: 나중에 꺼져도 「켜지지 않았다」고 알리지 않는다
    if (w.id !== S.activeId) continue;
    if (L.rcOnFailed({ asked: w.rcAsked, askedAt: w.rcAskedAt, view, now, seenOn: w.rcOnSeenAt === w.rcAskedAt, notedAt: w.rcNotedAt })) { w.rcNotedAt = w.rcAskedAt; WS.sendToRenderer('ui:rc-fail', w.id); }
  }
}

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  withTimeout, isFileSafe, claudeDir, calOn, upd, errText, int, wsFrom, checkHooksFor
});
