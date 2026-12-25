'use strict';
// @MX:NOTE 메인 프로세스 조각: 앱 오류 기록(맥에만 둔다)과 진단 파일 저장. main.js 가 맨 먼저 읽어 들여 켜지는 도중의 오류도 남긴다
// @MX:SPEC docs/specs/diag.md
const { app, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const D = require('../lib/diag'); // lib.js 전체가 아니라 이 조각만: 다른 조각이 깨져도 기록은 남아야 한다

const env = process.env;
const FAKE = env.MARU_APP_UI === 'setdiag'; // 시험 전용: 지어낸 기록을 보인다
const gate = { at: 0, all: 0, same: new Map() };
let ended = false;
let shown = null; // 미리 보인 글 { id, text }: 저장하는 글이 본 글과 같게 한다
let shownSeq = 0;

const off = () => env.MARU_APP_SMOKE === '1' || (!app.isPackaged && !!(env.MARU_APP_UI || env.MARU_APP_TALK || env.MARU_APP_FX)); // 시험 실행은 적지 않는다
const logFile = () => path.join(app.getPath('userData'), 'logs', 'app-errors.log');

// @MX:ANCHOR [diag-note] 기록 한 줄 쓰기. 어디서 불러도 던지지 않고, 쓰지 못해도 앱을 막지 않는다
// @MX:SPEC docs/specs/diag.md
function note(kind, err, extra) {
  try {
    if (off()) return;
    const now = Date.now(); const e = D.diagEntry(kind, err, extra, now, app.getVersion());
    if (!e || !D.diagGate(gate, e, now)) return;
    const f = logFile(); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (st && !st.isFile()) return;
    if (st && st.size > D.DIAG_FILE_MAX) fs.renameSync(f, f + '.1');
    const fd = fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW || 0), 0o600);
    try { fs.writeSync(fd, JSON.stringify(e) + '\n'); } finally { fs.closeSync(fd); }
  } catch { /* 기록 실패는 무시 */ }
}
function readLog() {
  if (FAKE) return fakeLog();
  const out = [];
  for (const f of [logFile() + '.1', logFile()]) { try { if (fs.lstatSync(f).isFile()) out.push(...D.diagParse(fs.readFileSync(f, 'utf8'))); } catch { /* 없음 */ } }
  return out;
}

// uncaughtExceptionMonitor 는 보기만 한다: 오류 창을 띄우는 Electron 의 원래 동작이 그대로 남는다
process.on('uncaughtExceptionMonitor', (err) => note('main', err));
process.on('unhandledRejection', (err) => { note('promise', err); console.error('unhandledRejection', err); });
app.on('child-process-gone', (_e, d) => { if (d && d.reason !== 'clean-exit') note('helper-gone', null, d); });

function started() { try { if (!off() && D.diagUnclean(readLog())) note('unclean'); } catch { /* 무시 */ } note('start'); }
function end() { if (ended) return; ended = true; note('end'); }

// ---- 진단 글 ----
const within = (p, ms, dflt) => new Promise((res) => { const t = setTimeout(() => res(dflt), ms); Promise.resolve(p).then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(dflt); }); });
async function build() {
  const ST = require('./state'); const SYS = require('./system'); const WS = require('./workspaces');
  const bin = ST.S.claudeBin;
  const [cc, rows] = await Promise.all([
    FAKE ? '2.1.0' : bin ? within(SYS.exec(bin, ['--version'], { timeout: 5000, cwd: os.homedir(), env: SYS.childEnv(true) }).then((r) => (/\d+\.\d+\.\d+/.exec(r.stdout || '') || ['?'])[0]), 6000, '?') : '-',
    FAKE ? { sections: [{ rows: [{ id: 'auth', status: 'ok' }] }] } : within(SYS.settingsRows(false), 12000, null),
  ]);
  const wss = ST.wsOrder(); const checks = [];
  if (!rows) checks.push(['status checks', 'timeout']);
  for (const s of (rows && rows.sections) || []) for (const r of s.rows || []) if (r && r.status) checks.push([(r.space ? 'company ' : '') + r.id, r.status]); // 회사 이름은 넣지 않는다
  const text = D.diagText({
    now: Date.now(),
    env: [['Maru', app.getVersion()], ['macOS', process.getSystemVersion()], ['arch', process.arch], ['Electron', process.versions.electron], ['Claude Code', cc], ['language', WS.curLang()], ['memory', Math.round(os.totalmem() / 1073741824) + ' GB'], ['uptime', Math.round(process.uptime() / 60) + ' min']],
    procs: app.getAppMetrics().map((p) => ({ type: p.type, mb: Math.round(p.memory.workingSetSize / 1024), cpu: Math.round(p.cpu.percentCPUUsage * 10) / 10 })),
    counts: [['workspaces', wss.length], ['running', wss.filter((w) => w.term).length]],
    checks, log: readLog(),
  }, WS.tr);
  return { id: ++shownSeq, text };
}
// 저장할 곳을 고르게 하고 쓴다. 앱이 어디로 보내지는 않는다
async function saveText(text) {
  const ST = require('./state'); const WS = require('./workspaces');
  const opt = { title: WS.tr('set.diag.name'), defaultPath: path.join(app.getPath('downloads'), D.diagName(Date.now())), filters: [{ name: 'Text', extensions: ['txt'] }] };
  const w = ST.S.win; const to = await (w && !w.isDestroyed() ? dialog.showSaveDialog(w, opt) : dialog.showSaveDialog(opt));
  if (to.canceled || !to.filePath) return { ok: false, reason: 'cancel' };
  try { fs.writeFileSync(to.filePath, text, { mode: 0o600 }); } catch { return { ok: false, reason: 'save' }; }
  shell.showItemInFolder(to.filePath);
  return { ok: true };
}

// ---- 화면이 되풀이해 죽을 때(1분에 3번 넘게) ----
let asking = false;
async function screenDead() { // 다시 불러오기를 멈춘 뒤 까닭과 할 일을 알린다. 「나중에」면 창을 다시 열 때 또 묻는다
  const ST = require('./state'); const WS = require('./workspaces'); const { S } = ST;
  if (asking || S.quitting) return;
  asking = true; S.screenDead = true;
  try {
    for (let failed = false; ;) {
      const ans = await WS.box({ type: 'warning', buttons: [WS.tr('dlg.dead.reload'), WS.tr('dlg.dead.save'), WS.tr('dlg.dead.later')], defaultId: 0, cancelId: 2, noLink: true, message: WS.tr('dlg.dead.title'), detail: WS.tr(failed ? 'dlg.dead.saveFail' : 'dlg.dead.detail') });
      if (ans.response === 1) { failed = false; try { const r = await saveText((await build()).text); failed = r.reason === 'save'; } catch { failed = true; } continue; }
      if (ans.response === 0 && S.win && !S.win.isDestroyed()) { S.screenDead = false; S.reloads = []; S.win.webContents.reload(); }
      return;
    }
  } catch { /* 창이 사라짐 */ } finally { asking = false; }
}

function startDiag() { // 앱이 준비된 뒤 한 번: IPC 와 시작 표지
  const { ipcMain } = require('electron'); const SYS = require('./system');
  started();
  ipcMain.on('diag:err', (e, o) => { if (SYS.fromMain(e) && o && typeof o === 'object') note(o.kind === 'page-promise' ? 'page-promise' : 'page', o); });
  ipcMain.handle('diag:preview', async (e) => { if (!SYS.fromMain(e)) return { ok: false }; try { shown = await build(); return { ok: true, ...shown }; } catch (err) { note('main', err); return { ok: false }; } });
  ipcMain.handle('diag:save', async (e, id) => { if (!SYS.fromMain(e) || !shown || shown.id !== id) return { ok: false, reason: 'gone' }; return saveText(shown.text); });
}

// ---- 시험 전용 ----
function fakeLog() {
  const now = Date.now(); const at = (m) => now - m * 60000; const v = app.getVersion();
  return [D.diagEntry('start', null, null, at(300), v), D.diagEntry('page', { name: 'TypeError', message: "Cannot read properties of null (reading 'rows')", stack: 'x\n    at renderSettings (file:///a/renderer-settings.js:271:18)\n    at openSettings (file:///a/renderer-settings.js:38:5)' }, null, at(120), v), D.diagEntry('page-gone', null, { reason: 'oom', exitCode: 5 }, at(45), v)];
}

Object.assign(module.exports, { note, end, startDiag, screenDead });
