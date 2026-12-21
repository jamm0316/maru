'use strict';
// @MX:NOTE 메인 프로세스 조각: 사용자 위젯(자연어로 만든 위젯)의 제안 목록·승인·설치·빼기·데이터 읽기·격리 프레임 응답. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/widgets.md
const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const L = require('../lib');
Object.assign(module.exports, { approvals, refreshWidgets, handleWidgetFrame, frameAllowed, installedCount: () => installed.length });
const ST = require('./state');
const { S, ROOT, TEST_UI, PERSIST, APP_DIR } = ST;
const WS = require('./workspaces');
const SYS = require('./system');

// 시험 전용(MARU_APP_UI=widgets·widgetsappr): 저장소의 예시 꾸러미를 설치된 것처럼(승인 기록 없이) 보이고 표본 데이터를 쓴다
const FAKE = TEST_UI === 'widgets' || TEST_UI === 'widgetsappr' || /^widgetgen/.test(TEST_UI || ''); // widgetgen: 위젯 만들기 창(모델 없이 예시 꾸러미로 답한다)
const exampleDir = () => path.join(APP_DIR, '..', 'widgets');
const dataDir = () => ST.dataRootOf(require('./spaces').curSpace()); // 지금 칸의 data(회사 칸이면 그 회사 data)
const proposalsDir = () => path.join(dataDir(), 'widget-proposals');
const installedDir = () => path.join(dataDir(), 'widgets');
const proposalTrash = () => path.join(dataDir(), 'widget-proposals-trash'); // 앱 소유 휴지 폴더(영구 삭제 아님)
const installedTrash = () => path.join(dataDir(), 'widgets-trash');
const approvedFile = () => path.join(app.getPath('userData'), 'widget-approved.json'); // 승인 digest: 저장소 밖(에이전트가 데이터 폴더에 써서 승인을 만들 수 없다)
const home = () => { try { return fs.realpathSync(require('os').homedir()); } catch { return require('os').homedir(); } };
const realData = () => { try { return fs.realpathSync(dataDir()); } catch { return dataDir(); } };

function loadApprovals() { const r = L.readRegular(approvedFile(), 64 * 1024, false); return r && !r.truncated ? L.parseWidgetApprovals(r.text) : {}; }
const saveApprovals = (a) => L.writeJsonAtomic(approvedFile(), { version: 1, widgets: a }, 'widget-approved');

// 폴더 아래 id 이름의 진짜 폴더들(링크·남의 것 제외)
function idDirs(base) {
  let names; try { names = fs.readdirSync(base); } catch { return []; }
  const out = [];
  for (const n of names.sort()) {
    if (!L.validWidgetId(n)) continue;
    try { const st = fs.lstatSync(path.join(base, n)); if (st.isDirectory() && !st.isSymbolicLink() && ST.safeOwned(st)) out.push(n); } catch { /* 무시 */ }
  }
  return out;
}
const pkgDef = (dir, id, blobs) => L.parseWidgetManifest(blobs['widget.json'].toString('utf8'), id, home(), realData());

// ---- 설치된 위젯: 승인 기록과 digest 가 같은 것만 칩 선반에 붙는다 ----
let installed = []; // [{ id, name, description, size, refresh, digest, def }]
function scanInstalled() {
  if (FAKE) {
    const ids = TEST_UI === 'widgetsappr' || /^widgetgen/.test(TEST_UI || '') ? ['u-release-dday'] : ['u-release-dday', 'u-new-downloads'];
    return ids.map((id) => { const r = L.readWidgetPackage(path.join(exampleDir(), id)); if (r.error) return null; const def = pkgDef(null, id, r.blobs); return def && { id, name: def.name, description: def.description, size: def.size, refresh: def.refresh, digest: L.widgetDigest(r.blobs), def }; }).filter(Boolean);
  }
  if (!ROOT) return [];
  const ap = loadApprovals(); const out = [];
  for (const id of idDirs(installedDir())) {
    const r = L.readWidgetPackage(path.join(installedDir(), id)); if (r.error) continue;
    const digest = L.widgetDigest(r.blobs);
    if (!L.widgetApproved(ap, id, digest)) continue; // 승인 뒤 바뀐 꾸러미는 올리지 않는다(다시 승인해야 한다)
    const def = pkgDef(null, id, r.blobs); if (!def) continue;
    out.push({ id, name: def.name, description: def.description, size: def.size, refresh: def.refresh, digest, def });
    if (out.length >= L.WIDGET_MAX) break;
  }
  return out;
}
const installedView = () => installed.map((w) => ({ id: w.id, name: w.name, size: w.size, refresh: w.refresh, digest: w.digest }));

// ---- 제안: scripts/widgets.py check 로 검사한다(파일이 바뀌지 않았으면 다시 돌리지 않는다) ----
let pending = []; // [{ kind:'widget', slug, name, description, state, digest, sig }]
const checks = new Map(); // id -> { sig, c }
let cliQueue = Promise.resolve();
function widgetsCli(args) {
  const job = async () => {
    const script = ROOT ? path.join(ROOT, 'scripts', 'widgets.py') : null;
    const py = script && SYS.isFileSafe(script) ? ST.pythonBin() : null;
    if (!py) return null;
    const env = { ...SYS.childEnv(false, ST.spaceVarsOf()), MARU_DATA: dataDir(), MARU_LANG: WS.curLang() === 'en' ? 'en' : 'ko' };
    return SYS.exec(py, ['-I', script, ...args], { timeout: 8000, maxBuffer: 128 * 1024, env });
  };
  const p = cliQueue.then(job, job); cliQueue = p.then(() => {}, () => {}); return p;
}
function parseCheck(out, id) {
  let o; try { o = JSON.parse(out); } catch { return null; }
  if (!o || typeof o !== 'object' || o.id !== id || typeof o.ok !== 'boolean') return null;
  if (!o.ok) return { ok: false, errors: Array.isArray(o.errors) ? o.errors.slice(0, 20).map((e) => String(e && e.msg || '').slice(0, 200)) : [] };
  return typeof o.digest === 'string' && /^[0-9a-f]{64}$/.test(o.digest) ? { ok: true, digest: o.digest } : null;
}
async function checkProposal(id) { // 캐시 없이 새로 검사
  const r = await widgetsCli(['check', '--json', path.join(proposalsDir(), id)]);
  return r && (r.code === 0 || r.code === 1) ? parseCheck(r.stdout.trim(), id) : null;
}
const sigOf = (dir) => { try { return fs.readdirSync(dir).sort().map((n) => { const st = fs.lstatSync(path.join(dir, n)); return n + ':' + st.size + ':' + st.mtimeMs; }).join('|'); } catch { return ''; } };
const FAKE_PENDING = () => { const r = L.readWidgetPackage(path.join(exampleDir(), 'u-new-downloads')); const def = !r.error && pkgDef(null, 'u-new-downloads', r.blobs); return def ? [{ kind: 'widget', slug: def.id, name: def.name, description: def.description, state: 'ok', digest: L.widgetDigest(r.blobs) }] : []; };
let fakeGen = false; // 시험 화면 widgetgen: 만들기를 누른 뒤에만 예시 제안이 「초안」으로 있다
const drafts = new Set(); // 위젯 만들기 창이 만든 제안 id: 승인함에 올리지 않는다(창을 닫으면 휴지 폴더로, 앱이 그사이 꺼지면 다음 실행부터 승인함에 보인다)
function approvals() { return FAKE ? (TEST_UI === 'widgetsappr' ? FAKE_PENDING() : []) : pending.filter((x) => !drafts.has(x.slug)).map((x) => { const o = { ...x }; delete o.sig; return o; }); }
const pendingAll = () => (FAKE ? (/^widgetgen/.test(TEST_UI || '') ? (fakeGen ? FAKE_PENDING() : []) : approvals()) : pending); // 상세·미리보기 프레임이 찾는 목록(초안 포함)
let refreshQ = Promise.resolve(); // 갱신을 한 줄로 세운다: 늦게 끝난 낡은 갱신이 pending 을 덮지 않게
function refreshWidgets() { const p = refreshQ.then(refreshOnce, refreshOnce); refreshQ = p.catch(() => {}); return p; }
async function refreshOnce() {
  if (FAKE) { if (!installed.length) installed = scanInstalled(); return; }
  if (!ROOT) return;
  const was = JSON.stringify(installedView());
  installed = scanInstalled();
  if (JSON.stringify(installedView()) !== was) WS.sendToRenderer('widgets:changed');
  const ids = idDirs(proposalsDir()); const next = [];
  for (const id of ids) {
    if ((() => { try { fs.lstatSync(path.join(installedDir(), id)); return true; } catch { return false; } })()) continue; // 같은 id 의 폴더가 이미 설치 자리에 있으면 승인함에 올리지 않는다(앱은 덮어쓰지 않아 설치할 수 없다)
    const dir = path.join(proposalsDir(), id); const sig = sigOf(dir);
    let e = checks.get(id);
    if (!e || e.sig !== sig) { e = { sig, c: await checkProposal(id) }; checks.set(id, e); }
    const r = L.readWidgetPackage(dir); const def = !r.error && pkgDef(dir, id, r.blobs);
    const c = e.c;
    next.push({ kind: 'widget', slug: id, name: def ? def.name : id, description: def ? def.description : '', state: !c ? 'unknown' : c.ok && def ? 'ok' : 'invalid', digest: c && c.ok && def ? c.digest : '', sig });
  }
  for (const k of [...checks.keys()]) if (!ids.includes(k)) checks.delete(k);
  const nowIds = idDirs(proposalsDir()); for (const k of [...drafts]) if (!nowIds.includes(k)) drafts.delete(k); // 검사를 기다리는 사이 새로 쓴 초안을 지우지 않게 지금 목록으로 본다
  pending = next;
}

// ---- 데이터: main 이 출처에서 직접 읽는다. 갱신 주기 안에서는 저장해 둔 값을 준다. 모델을 부르지 않는다 ----
const dataCache = new Map(); // id -> { at, data }
function maruValues() {
  const d = new Date(); const today = { date: ST.todayStr(), weekday: d.getDay() };
  const todos = (S.cache && Array.isArray(S.cache.todos) ? S.cache.todos : []);
  let sched = { count: 0, on: 0 };
  try { const c = require('./schedules').current(); const es = Array.isArray(c.entries) ? c.entries : []; sched = { count: es.length, on: es.filter((e) => e && e.def && e.def.enabled !== false).length }; } catch { /* 없음 */ }
  let appr = 0; try { appr = require('./inbox-setup').inboxView().approvals.length; } catch { /* 없음 */ }
  return { today, todos: { count: todos.length, items: todos.slice(0, 5).map((t) => ({ title: String(t.title || '').slice(0, 120), tag: String(t.tag || '').slice(0, 40), importance: Number(t.importance) || 0 })) }, approvals: { count: appr }, schedules: sched };
}
function fakeData(w) {
  const data = { ...w.def.sample };
  for (const [k, s] of Object.entries(w.def.sources)) if (s.type === 'maru' && s.key === 'today') data[k] = { date: ST.todayStr(), weekday: new Date().getDay() };
  if (data.files && Array.isArray(data.files.items)) { const now = Date.now(); data.files = { ...data.files, items: data.files.items.map((x, i) => ({ ...x, mtime: now - [40, 300, 60 * 30][i % 3] * 60000 })) }; }
  return data;
}
function widgetData(id, force) {
  const w = installed.find((x) => x.id === id); if (!w) return null;
  const now = Date.now(); const c = dataCache.get(id);
  if (c && now - c.at < (force ? L.WIDGET_FORCE_MS : w.refresh * 1000)) return { data: c.data, at: c.at };
  const data = FAKE ? fakeData(w) : L.readWidgetSources(w.def, { home: home(), dataDir: realData(), maru: maruValues() });
  dataCache.set(id, { at: now, data });
  return { data, at: now };
}

// ---- 격리 프레임 응답(maru-mm://wg/…). 설치된 위젯은 승인 digest 와 같을 때만, 미리보기는 검사를 통과한 제안만 ----
const RT_FILES = { 'runtime.js': { file: path.join(APP_DIR, 'renderer', 'widget-runtime.js'), type: 'text/javascript; charset=utf-8' }, 'runtime.css': { file: path.join(APP_DIR, 'renderer', 'widget-runtime.css'), type: 'text/css; charset=utf-8' } };
function frameAllowed(u) { return !!L.widgetFrameKey(u); }
async function handleWidgetFrame(request) {
  if (request.method !== 'GET') return new Response('', { status: 405, headers: { Allow: 'GET' } });
  const k = L.widgetFrameKey(request.url); if (!k) return new Response('', { status: 404 });
  const base = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  if (k.kind === 'rt') {
    try { return new Response(await fs.promises.readFile(RT_FILES[k.file].file), { status: 200, headers: { ...base, 'Content-Type': RT_FILES[k.file].type } }); } catch { return new Response('', { status: 404 }); }
  }
  let blobs;
  if (k.kind === 'installed') {
    const w = installed.find((x) => x.id === k.id); if (!w) return new Response('', { status: 404 });
    const r = L.readWidgetPackage(path.join(FAKE ? exampleDir() : installedDir(), k.id)); if (r.error || L.widgetDigest(r.blobs) !== w.digest) return new Response('', { status: 404 });
    blobs = r.blobs;
  } else {
    const p = FAKE ? pendingAll().find((x) => x.slug === k.id) : pending.find((x) => x.slug === k.id && x.state === 'ok');
    if (!p) return new Response('', { status: 404 });
    const r = L.readWidgetPackage(path.join(FAKE ? exampleDir() : proposalsDir(), k.id)); if (r.error || L.widgetDigest(r.blobs) !== p.digest) return new Response('', { status: 404 });
    blobs = r.blobs;
  }
  return new Response(L.widgetWrapHtml(blobs['index.html'].toString('utf8')), { status: 200, headers: { ...base, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': L.WIDGET_FRAME_CSP } });
}

// ---- IPC ----
const srcText = (s) => s.type === 'maru' ? WS.tr('uw.src.maru', { key: WS.tr('uw.maru.' + s.key) }) : s.type === 'dir' ? WS.tr('uw.src.dir', { path: s.path, n: s.limit }) : WS.tr('uw.src.file', { path: s.path });
ipcMain.handle('widgets:list', (e) => (SYS.fromMain(e) ? installedView() : []));
ipcMain.handle('widgets:data', (e, id, force) => {
  if (!SYS.fromMain(e) || !L.validWidgetId(id)) return null;
  const w = installed.find((x) => x.id === id); const r = widgetData(id, force === true);
  return r && { data: r.data, options: w.def.options, at: r.at };
});
function detailOf(id) {
  const p = pendingAll().find((x) => x.slug === id); if (!p) return null;
  const r = L.readWidgetPackage(path.join(FAKE ? exampleDir() : proposalsDir(), id));
  const same = !r.error && (FAKE || L.widgetDigest(r.blobs) === p.digest); // 출처 목록은 digest 를 만든 바이트와 같은 바이트로만 보인다
  const def = same && pkgDef(null, id, r.blobs);
  const c = FAKE ? { ok: true } : (checks.get(id) || {}).c;
  return {
    id, name: p.name, description: p.description, state: p.state, digest: p.digest,
    errors: c && !c.ok ? c.errors : [], size: def ? def.size : '', refresh: def ? def.refresh : 0,
    sources: def ? Object.entries(def.sources).map(([k, s]) => ({ name: k, text: srcText(s) })) : [],
    sample: def ? def.sample : {}, options: def ? def.options : {},
    frame: p.state === 'ok' && def ? L.widgetFrameUrl(id, p.digest, true) : '',
  };
}
ipcMain.handle('widgets:detail', (e, id) => (SYS.fromMain(e) && L.validWidgetId(id) ? detailOf(id) : null));
let acting = false;
async function act(e, fn) {
  if (!SYS.fromMain(e) || FAKE) return { ok: false, reason: 'invalid' };
  if (acting) return { ok: false, reason: 'busy' };
  acting = true;
  try { return await fn(); } finally { acting = false; refreshWidgets().then(() => WS.sendToRenderer('widgets:changed'), () => {}); }
}
const confirmBox = async (message, detail, okLabel) => (await WS.box({ type: 'warning', buttons: [okLabel, WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message, detail })).response === 0;
const trashMove = (src, base, id) => { try { fs.mkdirSync(base, { recursive: true, mode: 0o700 }); fs.renameSync(src, path.join(base, id + '-' + Date.now())); return true; } catch { return false; } };
// shownDigest: 사용자가 미리 본 제안의 digest. 새 검사와 같고, 확인 창에서 출처를 보고 「설치」를 누를 때만 설치하며, 승인은 그 digest 에 묶인다
// @MX:ANCHOR [widget-approve] 출처 허가를 확인 창에서 받고 승인 digest 를 기록한다
// @MX:SPEC docs/specs/widgets.md
ipcMain.handle('widgets:install', (e, id, shownDigest) => (/^widgetgen/.test(TEST_UI || '') && fakeGen && id === 'u-new-downloads' && SYS.fromMain(e) ? fakeInstall(id) : act(e, async () => {
  if (!L.validWidgetId(id) || typeof shownDigest !== 'string' || !/^[0-9a-f]{64}$/.test(shownDigest)) return { ok: false, reason: 'invalid' };
  if (!pending.some((x) => x.slug === id)) return { ok: false, reason: 'invalid' };
  if (installed.length >= L.WIDGET_MAX) return { ok: false, reason: 'full' };
  const c = await checkProposal(id);
  if (!c) return { ok: false, reason: 'check-failed' };
  if (!c.ok) return { ok: false, reason: 'rejected', detail: c.errors.join('\n') };
  if (c.digest !== shownDigest) { checks.delete(id); return { ok: false, reason: 'changed' }; }
  const dir = path.join(proposalsDir(), id); const r = L.readWidgetPackage(dir);
  if (r.error || L.widgetDigest(r.blobs) !== c.digest) { checks.delete(id); return { ok: false, reason: 'changed' }; } // 확인 창의 출처는 설치할 바이트와 같은 바이트에서 만든다
  const def = pkgDef(dir, id, r.blobs); if (!def) return { ok: false, reason: 'rejected' };
  const yes = await confirmBox(WS.tr('uw.dlg.install.title', { name: def.name }), WS.tr('uw.dlg.install.detail', { id, srcs: Object.entries(def.sources).map(([k, s]) => '· ' + k + ': ' + srcText(s)).join('\n'), refresh: def.refresh }), WS.tr('inbox.act.install'));
  if (!yes) return { ok: false, reason: 'cancel' };
  const ins = L.installWidgetPackage(dir, installedDir(), id, c.digest); // 그사이 파일이 바뀌면 digest 가 달라 설치되지 않는다
  if (!ins.ok) return ins;
  const ap = loadApprovals(); ap[id] = { digest: c.digest, at: Date.now() };
  if (!saveApprovals(ap)) { trashMove(path.join(installedDir(), id), installedTrash(), id); return { ok: false, reason: 'store' }; }
  trashMove(dir, proposalTrash(), id); drafts.delete(id);
  return { ok: true, name: def.name };
})));
function fakeInstall(id) { // 시험 화면 widgetgen: 확인 창·파일 없이 예시를 설치된 것처럼 붙인다
  const r = L.readWidgetPackage(path.join(exampleDir(), id)); const def = !r.error && pkgDef(null, id, r.blobs); if (!def) return { ok: false, reason: 'invalid' };
  fakeGen = false; installed.push({ id, name: def.name, description: def.description, size: def.size, refresh: def.refresh, digest: L.widgetDigest(r.blobs), def });
  WS.sendToRenderer('widgets:changed'); return { ok: true, name: def.name };
}
ipcMain.handle('widgets:reject', (e, id) => act(e, async () => {
  const p = L.validWidgetId(id) && pending.find((x) => x.slug === id); if (!p) return { ok: false, reason: 'invalid' };
  if (!(await confirmBox(WS.tr('dlg.reject.title', { name: p.name }), WS.tr('uw.dlg.reject.detail'), WS.tr('inbox.act.reject')))) return { ok: false, reason: 'cancel' };
  return trashMove(path.join(proposalsDir(), id), proposalTrash(), id) ? { ok: true } : { ok: false, reason: 'trash' };
}));
ipcMain.handle('widgets:remove', (e, id) => act(e, async () => {
  const w = L.validWidgetId(id) && installed.find((x) => x.id === id); if (!w) return { ok: false, reason: 'invalid' };
  if (!(await confirmBox(WS.tr('uw.dlg.remove.title', { name: w.name }), WS.tr('uw.dlg.remove.detail'), WS.tr('uw.act.remove')))) return { ok: false, reason: 'cancel' };
  if (!trashMove(path.join(installedDir(), id), installedTrash(), id)) return { ok: false, reason: 'trash' };
  const ap = loadApprovals(); delete ap[id]; saveApprovals(ap); dataCache.delete(id);
  return { ok: true };
}));
// ---- 위젯 만들기 창(widgets R16~R19): 요청 → 화면 없는 모델(도구 없음)이 꾸러미 글을 낸다 → 앱이 초안 폴더에 쓰고 검사 → 창에 미리보기 ----
// @MX:WARN 아래 claude -p 에 도구를 주지 않는다(--tools ""). 모델은 두 블록의 글만 내고, 파일은 앱이 정한 초안 폴더에만 쓴다
// @MX:REASON 요청 글은 사용자가 쓴 것이지만 붙여 넣은 글이 섞일 수 있다. 도구를 주면 그 글이 파일·명령을 시킬 수 있다
const GEN_TIMEOUT_MS = 240000;
const GEN_OUT_MAX = 160 * 1024;
const GEN_TRIES = 2; // 검사에 걸리면 까닭을 주고 한 번 더 쓰게 한다
let genBusy = false; let genChild = null; let genCancel = false;
function runGenModel(bin, prompt) {
  return new Promise((resolve) => {
    let out = ''; let done = false; let child = null;
    const fin = (code) => { if (done) return; done = true; clearTimeout(timer); genChild = null; try { child && child.exitCode === null && child.kill('SIGKILL'); } catch { /* 이미 끝남 */ } resolve({ code, out: SYS.tokenNote('widget', 'sonnet', out, code, prompt).slice(0, GEN_OUT_MAX) }); };
    const timer = setTimeout(() => fin(-1), GEN_TIMEOUT_MS);
    try {
      const work = path.join(require('os').homedir(), '.maru-work'); // 저장소 밖 빈 폴더: 마루 저장소의 CLAUDE.md 를 싣지 않는다
      fs.mkdirSync(work, { recursive: true, mode: 0o700 });
      child = require('child_process').spawn(bin, ['-p', '--model', 'sonnet', '--output-format', 'json', '--no-session-persistence', '--permission-mode', 'dontAsk', '--tools', '', '--strict-mcp-config', '--setting-sources', ''],
        { cwd: work, stdio: ['pipe', 'pipe', 'ignore'], env: { ...SYS.childEnv(true), AGENT_REFLECTING: '1' } }); // AGENT_REFLECTING: 마루 훅이 이 실행을 기록·회고하지 않는다
      genChild = child;
      child.stdout.on('data', (d) => { if (out.length < GEN_OUT_MAX * 4 + 65536) out += d.toString('utf8'); });
      child.on('error', () => fin(-2)); child.on('close', (c) => fin(c));
      child.stdin.on('error', () => { /* 일찍 끝나면 무시 */ });
      child.stdin.end(prompt);
    } catch { fin(-2); }
  });
}
function draftTexts(id) { const r = L.readWidgetPackage(path.join(proposalsDir(), id)); return r.error ? null : { json: r.blobs['widget.json'].toString('utf8'), html: r.blobs['index.html'].toString('utf8') }; }
function writeDraft(id, pkg) {
  const dir = path.join(proposalsDir(), id);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir); if (!st.isDirectory() || st.isSymbolicLink()) return false;
    for (const [n, t] of [['widget.json', pkg.json], ['index.html', pkg.html]]) { const f = path.join(dir, n); try { fs.unlinkSync(f); } catch { /* 없음 */ } fs.writeFileSync(f, t, { mode: 0o600, flag: 'wx' }); } // wx: 그사이 놓인 링크를 따라 쓰지 않는다
    return true;
  } catch { return false; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// text: 요청(1~1000자). draftId: 고칠 초안(이 창이 만든 것만). -> { ok, detail } | { ok:false, reason }
ipcMain.handle('widgets:gen', async (e, text, draftId) => {
  if (!SYS.fromMain(e) || typeof text !== 'string') return { ok: false, reason: 'invalid' };
  const req = text.trim(); if (!req || [...req].length > L.WIDGET_GEN_REQ_MAX) return { ok: false, reason: 'long' };
  if (genBusy) return { ok: false, reason: 'busy' };
  if (/^widgetgen/.test(TEST_UI || '')) { genBusy = true; try { await sleep(900); fakeGen = true; return { ok: true, detail: detailOf('u-new-downloads') }; } finally { genBusy = false; } }
  if (FAKE || !ROOT) return { ok: false, reason: 'invalid' };
  if (draftId != null && !(L.validWidgetId(draftId) && drafts.has(draftId))) return { ok: false, reason: 'invalid' };
  if (installed.length >= L.WIDGET_MAX) return { ok: false, reason: 'full' };
  genBusy = true; genCancel = false;
  try {
    const bin = await SYS.resolveClaude(); if (!bin) return { ok: false, reason: 'claude' };
    const ins = L.readRegular(path.join(ROOT, 'prompts', 'widget-gen.md'), 64 * 1024, false); if (!ins || ins.truncated) return { ok: false, reason: 'run' };
    let prev = draftId ? draftTexts(draftId) : null; let errs = []; let id = draftId || null; let wrote = false;
    for (let i = 0; i < GEN_TRIES; i++) {
      const r = await runGenModel(bin, L.buildWidgetGenPrompt(ins.text, req, prev, errs, WS.curLang()));
      if (genCancel) break; // 아래에서 이번에 새로 만든 초안을 치우고 cancel 을 돌려준다
      if (r.code !== 0) return { ok: false, reason: r.code === -1 ? 'timeout' : 'run' };
      const first = L.parseWidgetGenOutput(r.out, 'u-tmp');
      if (!first) { errs = [WS.tr('uw.gen.model.format')]; continue; }
      if (!id) { const taken = new Set([...idDirs(proposalsDir()), ...idDirs(installedDir()), ...installed.map((w) => w.id)]); id = L.widgetGenId(first.name, taken, Date.now()); }
      const pkg = L.parseWidgetGenOutput(r.out, id); // 실제 id 가 더 길어 8KB 를 넘으면 null
      if (!pkg) { errs = [WS.tr('uw.gen.model.format')]; continue; }
      if (!writeDraft(id, pkg)) { if (!draftId) trashMove(path.join(proposalsDir(), id), proposalTrash(), id); return { ok: false, reason: 'store' }; } // 반쯤 쓴 새 폴더는 승인함에 남기지 않는다
      drafts.add(id); wrote = true;
      const c = await checkProposal(id); checks.delete(id); // refreshWidgets 가 다시 검사해 pending 에 digest 를 싣는다
      if (genCancel || (c && c.ok)) break;
      errs = c ? c.errors : []; prev = { json: pkg.json, html: pkg.html };
      if (!c) break;
    }
    if (genCancel) { if (!draftId && id && drafts.has(id)) { drafts.delete(id); checks.delete(id); trashMove(path.join(proposalsDir(), id), proposalTrash(), id); } return { ok: false, reason: 'cancel' }; } // 검사 중에 멈췄으면 이번에 새로 만든 초안을 치운다
    if (!wrote) return { ok: false, reason: 'format' };
    await refreshWidgets();
    if (genCancel) { if (!draftId && drafts.has(id)) { drafts.delete(id); checks.delete(id); trashMove(path.join(proposalsDir(), id), proposalTrash(), id); } return { ok: false, reason: 'cancel' }; }
    const d = detailOf(id); return d ? { ok: true, detail: d } : { ok: false, reason: 'run' };
  } finally { genBusy = false; genCancel = false; }
});
ipcMain.handle('widgets:gen-cancel', (e) => { if (!SYS.fromMain(e)) return false; if (genBusy) { genCancel = true; try { genChild && genChild.kill('SIGKILL'); } catch { /* 끝남 */ } } return true; });
// 창을 닫거나 처음부터 다시 만들 때: 그 창이 만든 초안만 휴지 폴더로 옮긴다(확인 창 없음, 영구 삭제 아님)
ipcMain.handle('widgets:gen-discard', (e, id) => {
  if (!SYS.fromMain(e) || !L.validWidgetId(id)) return false;
  if (/^widgetgen/.test(TEST_UI || '')) { fakeGen = false; return true; }
  if (!drafts.has(id)) return false;
  drafts.delete(id); checks.delete(id);
  const ok = trashMove(path.join(proposalsDir(), id), proposalTrash(), id);
  refreshWidgets().catch(() => {}); return ok;
});
if (PERSIST || FAKE) { refreshWidgets(); setInterval(() => { refreshWidgets().catch(() => {}); }, 5000).unref(); }
