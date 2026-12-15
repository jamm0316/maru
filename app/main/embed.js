'use strict';
// @MX:NOTE 메인 프로세스 조각: 의미 검색 모델(작은 로컬 모델)을 앱이 알아서 받는다. 첫 실행 뒤 뒤에서 받고, 처음 한 번 작은 카드로 알리며, 실패하면 「다시 받기」 버튼을 준다. 설정의 끄기 스위치는 data/state/embed-off 표지 파일이다(recall·embedc 도 이 파일을 본다)
// @MX:SPEC docs/specs/memory-search.md
const { ipcMain } = require('electron');
const fs = require('fs');
const net = require('net');
const { execFile } = require('child_process');
const path = require('path');
const ST = require('./state');
const { S, ROOT, SMOKE, TEST_UI, TEST_FX, FAKE_PROJ, FAKE_TALK } = ST;
const SYS = require('./system');

// 자동 받기를 켤지. 2026-12-15 맥 실측(154문항)에서 의미 검색을 더해도 낱말+맥락(nDCG 0.186)보다 낮아(안전 격자 최고 0.169) 꺼 둔다.
// 평가(eval-hybrid.py)로 낱말+맥락을 넘는 결합을 찾으면 true 로 바꾼다. 꺼져 있으면 받지 않고, 카드·설정 줄도 없다
const AUTO = false;
const MODEL = 'e5-small';
const FIRST_DELAY_MS = 60 * 1000; // 앱을 켠 뒤 1분 기다렸다 받는다(시작을 무겁게 하지 않게)
const RETRY_GAP_MS = 6 * 3600 * 1000; // 자동 재시도 간격
const AUTO_TRIES = 3; // 자동으로는 3번까지. 그 뒤로는 버튼으로만
const RUN_TIMEOUT_MS = 20 * 60 * 1000;
const DONE_CARD_MS = 6000; // 「준비됐어요」 카드를 보이는 시간(렌더러가 닫으며 알린다)

// 시험·스모크 실행에서는 실제 홈을 건드리지 않는다. MARU_EMBED=0 이면 받지 않는다(개발용)
const enabled = () => AUTO && !!ROOT && !(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) && process.env.MARU_EMBED !== '0';
const dataDir = () => path.join(ROOT, 'data');
const offFile = () => path.join(dataDir(), 'state', 'embed-off');
const stateFile = () => path.join(dataDir(), 'state', 'embed-auto.json');
const exists = (f) => { try { fs.statSync(f); return true; } catch { return false; } };
const isOff = () => !!ROOT && exists(offFile());
const installed = () => !!ROOT && exists(path.join(dataDir(), 'embed', 'model', 'manifest.json')) && exists(path.join(dataDir(), 'embed', 'venv', 'bin', 'python'));

// 상태 파일: { tries, lastTry(ms), cardDone(카드를 다시 띄우지 않음), dismissed(실패 카드를 닫음) }
function load() {
  try {
    const o = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (o && typeof o === 'object' && !Array.isArray(o)) return { tries: Number.isFinite(o.tries) ? o.tries : 0, lastTry: Number.isFinite(o.lastTry) ? o.lastTry : 0, cardDone: o.cardDone === true, dismissed: o.dismissed === true };
  } catch { /* 없음·망가짐 */ }
  return { tries: 0, lastTry: 0, cardDone: false, dismissed: false };
}
function save(st) {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true, mode: 0o700 });
    const tmp = stateFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(st), { mode: 0o600 });
    fs.renameSync(tmp, stateFile());
  } catch { /* 쓰기 실패는 다음 실행에서 다시 */ }
}

let running = false;
let abort = null; // 받는 중인 프로세스를 멈출 AbortController(끄기 스위치)
let justDone = false; // 이번 실행에서 받기를 마쳤다(완료 카드를 한 번 보인다)
let timer = null;

// 렌더러와 설정 줄이 보는 값. phase: off | ok | running | failed | pending
function status() {
  if (!enabled()) return { phase: 'unavailable', card: null };
  const st = load();
  if (isOff()) return { phase: 'off', card: null };
  if (running) return { phase: 'running', card: st.cardDone || st.dismissed ? null : 'running' };
  if (installed()) return { phase: 'ok', card: justDone && !st.cardDone ? 'done' : null, ms: DONE_CARD_MS };
  if (st.tries > 0) return { phase: 'failed', card: st.dismissed ? null : 'failed' };
  return { phase: 'pending', card: null };
}
function push() { if (S.win && !S.win.isDestroyed()) S.win.webContents.send('embed:state', status()); }

// manual: 「다시 받기」로 부른 것. 자동 횟수·간격에는 넣지 않고, 실패하면 실패 상태만 남긴다
async function run(manual) {
  if (running || !enabled() || isOff()) return false;
  const script = path.join(ROOT, 'scripts', 'embed.py');
  const py = SYS.isFileSafe(script) ? ST.pythonBin() : null;
  const st = load();
  if (manual) st.tries = Math.max(st.tries, 1); else { st.tries += 1; st.lastTry = Date.now(); }
  save(st);
  if (!py) { push(); return false; }
  running = true; abort = new AbortController(); push();
  const code = await new Promise((resolve) => {
    execFile(py, ['-I', script, 'install', '--data', dataDir(), '--model', MODEL], { timeout: RUN_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20, cwd: ROOT, env: SYS.childEnv(), signal: abort.signal },
      (err) => resolve(err ? 1 : 0));
  });
  running = false; abort = null;
  const ok = code === 0 && installed() && !isOff();
  const after = load();
  if (ok) { after.tries = 0; after.dismissed = false; justDone = !after.cardDone; } // 완료 카드는 렌더러가 보인 뒤 cardDone 을 적는다
  save(after);
  push();
  return ok;
}

// 자동 받기: 꺼져 있거나 이미 있으면 하지 않는다. 이미 받아 둔 사람(직접 설치)에게는 카드를 띄우지 않는다
function tick() {
  timer = null;
  if (!enabled() || isOff()) return;
  const st = load();
  if (installed()) { if (!st.cardDone && !justDone) { st.cardDone = true; save(st); } return; }
  if (st.tries >= AUTO_TRIES) { push(); return; }
  const wait = st.lastTry ? st.lastTry + RETRY_GAP_MS - Date.now() : 0;
  if (wait > 0) { timer = setTimeout(tick, Math.min(wait, RETRY_GAP_MS)); timer.unref(); push(); return; }
  run().then((ok) => { if (!ok && load().tries < AUTO_TRIES) { timer = setTimeout(tick, RETRY_GAP_MS); timer.unref(); } });
}
function start() {
  if (!enabled()) return;
  timer = setTimeout(tick, FIRST_DELAY_MS); timer.unref();
}

// 상주 도우미(embed.py serve)에 끝내라고 알린다. 없으면 아무 일도 없다
function stopServe() {
  try {
    const c = net.createConnection(path.join(dataDir(), 'embed', 'embed.sock'));
    c.on('error', () => {}); c.setTimeout(1000, () => c.destroy());
    c.on('connect', () => c.end('{"op":"quit"}\n'));
  } catch { /* 없음 */ }
}
// 끄기: 표지 파일을 두고, 받는 중이면 멈추고, 상주 도우미를 끝낸다(받아 둔 파일은 그대로 둔다. 다시 켜면 바로 쓴다)
// 다시 켜도 자동 횟수는 되돌리지 않는다(남은 횟수 안에서 6시간 간격을 지킨다)
function setOff(off) {
  if (!enabled()) return false;
  try {
    if (off) { fs.mkdirSync(path.dirname(offFile()), { recursive: true, mode: 0o700 }); fs.writeFileSync(offFile(), '', { mode: 0o600 }); } else fs.rmSync(offFile(), { force: true });
  } catch { return false; }
  if (off) { if (abort) abort.abort(); stopServe(); if (timer) { clearTimeout(timer); timer = null; } }
  else if (!installed() && !running && !timer) { timer = setTimeout(tick, 1000); timer.unref(); }
  push();
  return true;
}

ipcMain.handle('embed:get', (e) => (SYS.fromMain(e) ? status() : null));
ipcMain.handle('embed:install', async (e) => { // 카드·설정의 「다시 받기」: 자동 횟수와 상관없이 한 번 받는다
  if (!SYS.fromMain(e) || !enabled() || isOff()) return { ok: false };
  const st = load(); st.dismissed = false; save(st);
  return { ok: await run(true) };
});
ipcMain.handle('embed:card', (e, act) => { // 렌더러가 카드를 닫았다: done(완료 카드를 보였다) | dismiss(받는 중·실패 카드를 닫았다. 다시 띄우지 않는다)
  if (!SYS.fromMain(e) || !enabled() || (act !== 'done' && act !== 'dismiss')) return false;
  const st = load();
  if (act === 'done') { st.cardDone = true; justDone = false; } else st.dismissed = true;
  save(st);
  return true;
});
ipcMain.handle('embed:set', (e, on) => (SYS.fromMain(e) && typeof on === 'boolean' ? setOff(!on) : false));

module.exports = { start, status, DONE_CARD_MS, AUTO };
