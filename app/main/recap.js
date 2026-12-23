'use strict';
// @MX:NOTE 메인 프로세스 조각: 마루 리캡. 일지를 읽어 모델에게 같은 일을 묶게 하고, 칸마다 <data>/recap/<기간>.json 에 저장한다. 수는 lib/recap.js 가 센다
// @MX:SPEC docs/specs/recap.md
const { app, ipcMain, clipboard, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const L = require('../lib');
const ST = require('./state');
const { S, ROOT, PERSIST, TEST_UI, todayStr, readHead } = ST;
const SYS = require('./system');
const WS = require('./workspaces');

const FAKE = /^recap/.test(TEST_UI || ''); // 시험 전용(MARU_APP_UI=recap|recappick|recapold|recapcta-<상태>): 지어낸 기록. 디스크도 모델도 쓰지 않는다
const TIMEOUT_MS = 300000;
const OUT_MAX = 256 * 1024;
const PARALLEL = 3;
let job = null; // { space, id, done, total, kids:Set, cancel }
let daysSeen = null; // 단추 판정: 기록한 날 수를 하루·칸마다 한 번만 센다
let staleSeen = null; // 단추 판정: 옛 모양인지를 파일이 바뀔 때만 다시 본다
let fake = null;

const spaceNow = () => require('./spaces').curSpace();
const recapDir = (space) => path.join(ST.dataRootOf(space), 'recap');
// 이 칸 하나의 출처(개인 칸이어도 회사 기록은 넣지 않는다). 못 찾으면 null
const srcOf = (space) => ST.viewSources(space).find((s) => s.space === space) || null;
const usable = () => FAKE || (!!ROOT && PERSIST && !!srcOf(spaceNow()));

function readJson(file, max) {
  const r = L.readRegular(file, max, false); if (!r || r.truncated) return null;
  try { return JSON.parse(r.text); } catch { return null; }
}
function loadRec(space, id) {
  if (FAKE) return fake && fake.id === id ? fake : null;
  return L.recapPeriod(id) ? L.validateRecap(readJson(path.join(recapDir(space), id + '.json'), L.RECAP_FILE_MAX)) : null;
}
function save(space, name, obj, tag) {
  if (FAKE) { if (tag === 'recap') fake = obj; return true; }
  const dir = recapDir(space);
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); if (fs.lstatSync(dir).isSymbolicLink()) return false; } catch { return false; }
  return L.writeJsonAtomic(path.join(dir, name + '.json'), obj, tag);
}
const loadPrefs = (space) => L.recapPrefs(FAKE ? null : readJson(path.join(recapDir(space), 'prefs.json'), 64 * 1024));
function savedIds(space) {
  if (FAKE) return fake ? [fake.id] : [];
  let ns = []; try { ns = fs.readdirSync(recapDir(space)); } catch { ns = []; }
  return ns.map((n) => n.replace(/\.json$/, '')).filter((n, i) => ns[i].endsWith('.json') && L.RECAP_ID_RE.test(n)).sort().reverse();
}
// 이 칸의 일지에서 그 기간의 줄과 프로젝트 이름
function material(space, period) {
  const src = srcOf(space); if (!src || !src.mem) return { lines: [], names: {} };
  const r = readHead(path.join(src.data, 'projects.txt'), L.PROJ_REG_MAX_BYTES);
  const reg = r ? L.parseProjectRegistry(r.text, r.truncated) : [];
  const lines = L.recapLines(L.readJournalEntries(src.mem, period), period, L.makeOwnerOf(reg, S.projState, S.projUi.unsorted, S.projUi.entrySort));
  const names = {}; for (const p of reg) { const st = S.projState[p.key]; names[p.key] = (st && st.title) || p.title; }
  return { lines, names };
}

// @MX:WARN 아래 claude -p 에 도구를 주지 않는다(--tools ""). 일지의 글은 데이터이고 모델은 답 줄만 낸다. 칸의 계정 환경으로만 돈다
// @MX:REASON 도구를 주면 일지에 섞인 문장이 파일·명령을 시킬 수 있고, 다른 칸의 환경이면 회사 기록이 개인 계정으로 나간다
function runModel(bin, prompt, env, j) {
  return new Promise((resolve) => {
    let out = ''; let done = false; let child = null; let over = false;
    const fin = (code) => {
      if (done) return; done = true; clearTimeout(timer); if (child) j.kids.delete(child);
      try { if (child && child.exitCode === null) child.kill('SIGKILL'); } catch { /* 이미 끝남 */ }
      const text = SYS.tokenNote('recap', 'sonnet', out, code, prompt);
      resolve({ ok: code === 0 && !over && text.length < OUT_MAX, text });
    };
    const timer = setTimeout(() => fin(-1), TIMEOUT_MS);
    try {
      const work = path.join(os.homedir(), '.maru-work'); // 저장소 밖 빈 폴더: 마루 저장소의 CLAUDE.md 를 싣지 않는다
      fs.mkdirSync(work, { recursive: true, mode: 0o700 });
      child = require('child_process').spawn(bin, ['-p', '--model', 'sonnet', '--output-format', 'json', '--no-session-persistence', '--permission-mode', 'dontAsk', '--tools', '', '--strict-mcp-config', '--setting-sources', ''],
        { cwd: work, stdio: ['pipe', 'pipe', 'ignore'], env: { ...env, AGENT_REFLECTING: '1' } }); // AGENT_REFLECTING: 마루 훅이 이 실행을 기록·회고하지 않는다
      j.kids.add(child);
      child.stdout.on('data', (d) => { if (out.length < OUT_MAX * 4) out += d.toString('utf8'); else over = true; });
      child.on('error', () => fin(-2)); child.on('close', (c) => fin(c === null ? -3 : c));
      child.stdin.on('error', () => { /* 일찍 끝나면 무시 */ });
      child.stdin.end(prompt);
    } catch { fin(-2); }
  });
}
const readPrompt = (n) => { const r = L.readRegular(path.join(ROOT, 'prompts', n), 64 * 1024, false); return r && !r.truncated ? r.text : ''; };
const sendState = (o) => WS.sendToRenderer('recap:state', o);

// 끝난 묶음은 바로 <기간>.part.json 에 적는다(그만두기·실패·앱 종료 뒤 이어서 한다). 완성본은 마지막에 한 번만 바꾼다
const draftName = (id) => id + '.part';
const loadDraft = (space, id) => (FAKE ? null : L.validateRecap(readJson(path.join(recapDir(space), draftName(id) + '.json'), L.RECAP_FILE_MAX)));
const hasDraft = (space, id) => !FAKE && fs.existsSync(path.join(recapDir(space), draftName(id) + '.json'));
function dropDraft(space, id) { try { fs.unlinkSync(path.join(recapDir(space), draftName(id) + '.json')); } catch { /* 없으면 그대로 */ } }

// @MX:ANCHOR [recap-build] 새 줄만 묶음으로 나눠 모델에 묻고, 검사한 답을 저장한다. 전에 묶은 줄은 다시 묻지 않아 이미 센 수가 흔들리지 않는다
// @MX:SPEC docs/specs/recap.md
async function build(j, rec, todo, before) { // before: 진행분에서 이어받아 아직 합치기를 거치지 않은 항목 id
  const env = SYS.childEnv(true, ST.spaceVarsOf(j.space));
  const ask = readPrompt('recap-group.md'); const askMerge = readPrompt('recap-merge.md'); const askMonth = readPrompt('recap-months.md');
  const bin = await SYS.resolveClaude();
  if (!bin) return 'claude';
  if (!ask || !askMerge || !askMonth) return 'run';
  const lang = S.profile && S.profile.lang === 'en' ? 'en' : 'ko';
  const parts = []; for (let i = 0; i < todo.length; i += L.RECAP_BATCH) parts.push(todo.slice(i, i + L.RECAP_BATCH));
  const old = new Set(before); const items = rec.items.filter((it) => old.has(it.i)); const base = rec.items.filter((it) => !old.has(it.i)); const skip = []; let next = 0; let fail = false;
  const keep = () => {
    const lines = {}; for (const id of [...items.flatMap((it) => it.l), ...skip]) lines[id] = rec.lines[id];
    return save(j.space, draftName(j.id), { ...L.recapNew(j.id, Date.now()), lines, items, skip }, 'recap-part');
  };
  const monthsOf = (r) => new Set(r.items.map((it) => it.l[it.l.length - 1]).concat(todo.map((l) => l.id)).map((id) => r.lines[id][0].slice(0, 7))).size;
  j.total = parts.length + (parts.length || before.length ? 1 : 0) + (parts.length || before.length ? monthsOf(rec) : L.recapMonthTodo(rec).length); sendState({ id: j.id, space: j.space, busy: true, done: 0, total: j.total });
  const worker = async () => {
    while (next < parts.length && !fail && !j.cancel) {
      const part = parts[next++];
      let r = await runModel(bin, L.recapPrompt(ask, part, lang), env, j); if (j.cancel) return;
      let got = L.recapParse(r.ok ? r.text : '', part);
      if (got.missing.length) { // 빠진 줄(실패면 전부)만 한 번 더 묻는다
        r = await runModel(bin, L.recapPrompt(ask, got.missing, lang), env, j); if (j.cancel) return;
        const more = L.recapParse(r.ok ? r.text : '', got.missing);
        if (!r.ok || (!got.items.length && !more.items.length)) fail = true; // 답을 못 받은 줄은 건너뛴 것으로 적지 않는다. 다음에 다시 묻는다
        got = { items: [...got.items, ...more.items], missing: fail ? [] : more.missing };
      }
      items.push(...got.items); skip.push(...got.missing.map((l) => l.id));
      if (!keep()) fail = true;
      if (fail) return;
      j.done++; sendState({ id: j.id, space: j.space, busy: true, done: j.done, total: j.total });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (j.cancel || fail) return j.cancel ? 'cancel' : 'run';
  let out = { ...rec, items: [...base, ...items], skip: [...rec.skip, ...skip] }; const fresh = items.map((it) => it.i);
  const cand = L.recapMergeAsk(out, fresh);
  if (cand.length) {
    const r = await runModel(bin, L.recapMergePrompt(askMerge, out, cand), env, j); if (j.cancel || !r.ok) return j.cancel ? 'cancel' : 'run';
    out = { ...out, items: L.recapMergeApply(out, cand, r.text, fresh) };
  }
  out = L.validateRecap(out);
  if (!out || !save(j.space, j.id, out, 'recap')) return 'save';
  if (parts.length || before.length) dropDraft(j.space, j.id); // 큰 일만 물을 때는 새 기록의 진행분을 그대로 둔다
  // 달마다 큰 일: 앞 달부터 하나씩 묻고 바로 저장한다. 여기서 끊기면 다시 눌렀을 때 남은 달만 묻는다
  const yms = L.recapMonthTodo(out); if (parts.length || before.length) j.done = parts.length + 1; j.total = j.done + yms.length;
  for (const ym of yms) {
    sendState({ id: j.id, space: j.space, busy: true, done: j.done, total: j.total });
    const all = L.recapMonthItems(out).get(ym); const its = all.slice(-L.RECAP_MONTH_ASK); const prior = Object.keys(out.months).filter((x) => x < ym).sort().pop(); let got = null;
    if (all.length < 2) got = { big: [], rest: all.map((it) => it.i) };
    for (let n = 0; n < 2 && !got; n++) {
      const r = await runModel(bin, L.recapMonthPrompt(askMonth, out, its, prior ? out.months[prior].big.map((b) => b.t) : [], lang), env, j); if (j.cancel) return 'cancel';
      const x = r.ok ? L.recapMonthParse(r.text, its, all) : null; if (x && (x.big.length || (n && all.length < 20))) got = x; // 이름을 하나도 못 받으면 한 번 더 묻고, 적은 달이면 큰 일 없이 넘어간다
    }
    if (!got) return 'run';
    out = L.validateRecap({ ...out, months: { ...out.months, [ym]: got } });
    if (!out || !save(j.space, j.id, out, 'recap')) return 'save';
    j.done++;
  }
  return '';
}
function stopJob() { if (!job) return; job.cancel = true; for (const c of job.kids) { try { c.kill('SIGKILL'); } catch { /* 이미 끝남 */ } } }
app.on('will-quit', stopJob);

const from = (e) => SYS.fromMain(e) && usable();
const BAD = { ok: false, reason: 'invalid' };
const MOVED = { ok: false, reason: 'moved' }; // 창을 연 뒤 칸이 바뀌었다. 렌더러가 준 칸은 비교에만 쓴다
// 메뉴와 시작 창이 쓰는 목록: 지금 만들 수 있는 기간과 만들어 둔 리캡
ipcMain.handle('recap:list', (e) => {
  if (!from(e)) return { ok: false };
  const space = spaceNow(); const open = L.recapOpenPeriod(FAKE ? '2026-12-30' : todayStr()); const saved = savedIds(space);
  return { ok: true, space, open: open ? open.id : '', saved, busy: job ? { id: job.id, space: job.space, done: job.done, total: job.total } : null };
});
// 만들기 전 고르기 창. 만들 수 있는 때이거나, 이미 만든 리캡이거나, 만들다 끊긴 진행분이 있어야 한다
function mayBuild(space, id) { const p = L.recapPeriod(id); if (!p) return null; const o = L.recapOpenPeriod(todayStr()); return (o && o.id === id) || savedIds(space).includes(id) || hasDraft(space, id) ? p : null; }
ipcMain.handle('recap:groups', (e, id, at) => {
  if (!from(e)) return BAD;
  if (at !== spaceNow()) return MOVED;
  if (FAKE) return { ok: true, id, days: 121, fresh: 0, groups: fakeGroups() };
  const space = spaceNow(); const p = mayBuild(space, id); if (!p) return BAD;
  const { lines, names } = material(space, p); const rec = loadRec(space, id); const pf = loadPrefs(space);
  const known = new Set(rec ? [...rec.items.flatMap((it) => it.l), ...rec.skip] : []);
  const groups = L.recapGroups(lines, names, rec ? rec.off : pf.off, rec ? [...new Set(Object.values(rec.lines).map((l) => l[1]))] : []);
  const offs = new Set(groups.filter((g) => !g.on).map((g) => g.key));
  return { ok: true, id, days: new Set(lines.map((l) => l.day)).size, fresh: lines.filter((l) => !known.has(l.id) && !offs.has(l.key)).length, groups: groups.slice(0, 300) };
});
// on: 사용자가 켠 프로젝트. 여기에 없는 것(목록을 연 뒤 새로 생긴 것 포함)은 보내지 않는다
ipcMain.handle('recap:start', (e, id, on, at) => {
  if (!from(e) || FAKE) return BAD;
  if (at !== spaceNow()) return MOVED;
  if (job) return { ok: false, reason: 'busy' };
  const space = spaceNow(); const p = mayBuild(space, id); const old = loadRec(space, id); if (!p || !(Array.isArray(on) || (on === null && old))) return BAD;
  const sp = require('./spaces').envForSpace(space); if (!sp || !sp.ok) return { ok: false, reason: 'space' }; // 회사를 못 찾으면 개인 계정으로 대신 돌리지 않는다
  if (on === null) return run(space, id, old, [], []); // 이미 묶은 일의 큰 일만 묻는다. 새 기록은 읽지도 보내지도 않는다
  const { lines, names } = material(space, p); const keys = new Set(lines.map((l) => l.key));
  const prev = old ? old.off : loadPrefs(space).off;
  const onSet = new Set(on); const offs = [...new Set([...[...keys].filter((k) => !onSet.has(k)), ...prev.filter((k) => !keys.has(k))])]; // 이번 목록에 없던 프로젝트의 끔은 그대로 둔다
  const dr = L.recapResume(old || L.recapNew(id, Date.now()), loadDraft(space, id)); const y = L.recapSync(dr.rec, lines, offs, names, todayStr()); const had = new Set(dr.fresh); const before = y.rec.items.filter((it) => had.has(it.i)).map((it) => it.i);
  const needMonths = L.recapMonthTodo(y.rec).length > 0;
  if (!y.todo.length && !before.length && !old) return { ok: false, reason: 'empty' };
  const pf = loadPrefs(space); save(space, 'prefs', { ...pf, off: offs }, 'recap-prefs');
  if (!y.todo.length && !before.length && !needMonths) return save(space, id, y.rec, 'recap') ? { ok: true, ready: true } : { ok: false, reason: 'save' };
  if (old && !save(space, id, { ...L.recapSync(old, lines, offs, names, todayStr()).rec, upto: old.upto }, 'recap')) return { ok: false, reason: 'save' }; // 끈 프로젝트의 글과 이름은 모델을 부르기 전에 지운다
  return run(space, id, y.rec, y.todo, before);
});
function run(space, id, rec, todo, before) {
  const j = { space, id, done: 0, total: Math.ceil(todo.length / L.RECAP_BATCH) + 1, kids: new Set(), cancel: false }; job = j;
  build(j, rec, todo, before).catch(() => 'run').then((reason) => { if (job === j) job = null; if (!reason) save(space, 'prefs', L.recapMark(loadPrefs(space), 'fresh', id, true), 'recap-prefs'); sendState({ id, space, busy: false, ok: !reason, reason }); if (reason !== 'cancel') require('./notices').recapDone(id, space, !reason); });
  return { ok: true, ready: false, total: j.total };
}
ipcMain.handle('recap:cancel', (e) => {
  if (!SYS.fromMain(e) || !job) return { ok: false };
  stopJob(); return { ok: true };
});
ipcMain.handle('recap:get', (e, id, at) => {
  if (!from(e)) return BAD;
  if (at !== spaceNow()) return MOVED;
  const space = spaceNow(); const rec = loadRec(space, id); if (!rec) return { ok: false, reason: 'none' };
  const pf = loadPrefs(space); if (pf.fresh.includes(id)) save(space, 'prefs', L.recapMark(pf, 'fresh', id, false), 'recap-prefs'); // 열어 봤다: 위쪽 단추를 거둔다
  return { ok: true, view: L.recapView(rec) };
});
ipcMain.handle('recap:edit', (e, id, item, ch, at) => {
  if (!from(e)) return BAD;
  if (at !== spaceNow()) return MOVED;
  const space = spaceNow(); if (job && job.space === space && job.id === id) return { ok: false, reason: 'busy' };
  const rec = loadRec(space, id); const n = rec && typeof item === 'string' ? L.recapEdit(rec, item, ch) : null;
  if (!n) return BAD;
  return save(space, id, n, 'recap') ? { ok: true, view: L.recapView(n) } : { ok: false, reason: 'save' };
});
// 위쪽 리캡 단추: 지금 칸의 상태. 「만들기」가 처음 뜰 때 알림도 한 번 남긴다
function staleOf(space, id) {
  let mt = 0; try { mt = fs.statSync(path.join(recapDir(space), id + '.json')).mtimeMs; } catch { return false; }
  const k = space + id + mt; if (!staleSeen || staleSeen.k !== k) { const rec = loadRec(space, id); staleSeen = { k, v: !!rec && L.recapStale(rec) }; }
  return staleSeen.v;
}
ipcMain.handle('recap:cta', (e) => {
  const none = { state: '', id: '' }; if (!from(e)) return none;
  const space = spaceNow();
  if (FAKE) return { state: /^recapcta-(make|resume|busy|ready|new)$/.test(TEST_UI) ? TEST_UI.slice(9) : '', id: '2026-Y', space, done: 2, total: 14 };
  const today = todayStr(); const p = L.recapOpenPeriod(today); const pf = loadPrefs(space); const saved = savedIds(space); const here = job && job.space === space;
  const q = { today, prefs: pf, saved, stale: p && saved.includes(p.id) && staleOf(space, p.id) ? [p.id] : [], draft: p && hasDraft(space, p.id) ? [p.id] : [], busy: here ? job.id : '' };
  let c = L.recapCta({ ...q, days: Infinity });
  if (c.state === 'make') {
    if (!daysSeen || daysSeen.k !== today + space) daysSeen = { k: today + space, n: new Set(material(space, p).lines.map((l) => l.day)).size };
    c = L.recapCta({ ...q, days: daysSeen.n });
    if (c.state === 'make' && !pf.told.includes(c.id) && save(space, 'prefs', L.recapMark(pf, 'told', c.id, true), 'recap-prefs')) require('./notices').recapReady(c.id, space);
  }
  return { ...c, space, done: here ? job.done : 0, total: here ? job.total : 0 };
});
ipcMain.handle('recap:hide', (e, id, at) => {
  if (!from(e) || !L.recapPeriod(id)) return BAD;
  if (at !== spaceNow()) return MOVED;
  return { ok: FAKE || save(at, 'prefs', L.recapMark(loadPrefs(at), 'hide', id, true), 'recap-prefs') };
});
ipcMain.handle('recap:copy', (e, text) => {
  if (!SYS.fromMain(e) || typeof text !== 'string' || !text || text.length > 20000) return { ok: false };
  try { clipboard.writeText(text); return { ok: true }; } catch { return { ok: false }; }
});
// 지금 보이는 카드 자리를 그림으로 저장한다. 자리는 렌더러가 주고 창 안으로 자른다. 저장할 곳은 사용자가 고른다
ipcMain.handle('recap:save-image', async (e, r, id) => {
  if (!SYS.fromMain(e) || !S.win || !L.recapPeriod(id) || !r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return BAD;
  const z = S.win.webContents.getZoomFactor(); r = { x: r.x * z, y: r.y * z, width: r.width * z, height: r.height * z }; // 렌더러의 CSS px 를 창 px 로(글자 크기 배율)
  const b = S.win.getContentBounds(); const x = Math.max(0, Math.round(r.x)); const y = Math.max(0, Math.round(r.y));
  const rect = { x, y, width: Math.min(Math.round(r.width), b.width - x), height: Math.min(Math.round(r.height), b.height - y) };
  if (rect.width < 50 || rect.height < 50) return BAD;
  try {
    const img = await S.win.webContents.capturePage(rect);
    const to = await dialog.showSaveDialog(S.win, { defaultPath: path.join(os.homedir(), 'Pictures', 'maru-recap-' + id + '.png'), filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (to.canceled || !to.filePath) return { ok: false, reason: 'cancel' };
    fs.writeFileSync(to.filePath, img.toPNG()); return { ok: true };
  } catch { return { ok: false, reason: 'save' }; }
});

// ---- 시험 전용: 지어낸 중립 기록 ----
const FAKE_NAMES = { 'shop/booking': '예약 페이지', 'shop/care': '고객 문의', 'shop/metrics': '주간 지표', 'shop/pay': '결제 화면', 'team/wiki': '사내 위키', 'team/hire': '채용 페이지' };
function fakeRec() {
  const keys = Object.keys(FAKE_NAMES);
  const T = { fix: ['예약 확인 문자 고치기', '깨진 위키 링크 고치기', '지표 합계 바로잡기', '결제 버튼 문구 고치기', '휴일 예약 문제 고치기'], make: ['예약 달력 만들기', '문의 자동 분류 만들기', '영수증 화면 만들기', '지원서 양식 만들기', '월요일 보고 초안 만들기'], write: ['환불 답장 문구 쓰기', '신입 첫 주 안내서 쓰기', '지표 용어 설명 쓰기'], learn: ['예약 페이지 다섯 곳 비교하기', '결제 실패 까닭 찾기'], tidy: ['문의를 일곱 가지로 나누기', '자주 쓰는 답변 모으기'], etc: ['회의 준비하기', '발표 연습하기', '자리 배치 바꾸기', '행사 장소 예약하기'], decide: ['입력 단계는 3개로', '결제 화면은 모바일부터', '지표 보고는 월요일 아침에'] };
  const mix = ['fix', 'make', 'fix', 'write', 'fix', 'learn', 'make', 'fix', 'tidy', 'write', 'fix', 'etc', 'decide']; const lines = {}; const items = []; const at = {};
  const hex = (n) => (n + 0x1000).toString(16).padStart(12, '0');
  const N = Math.max(3, Math.min(900, Number(process.env.MARU_APP_RECAP_N) || 330));
  for (let n = 0; n < N; n++) {
    const day = n % 29 === 7 ? '2026-10-14' : L.shiftDay('2026-03-02', Math.floor((n * 303) / N)); const k = mix[n % mix.length]; const key = keys[n % 9 === 1 ? 0 : (n * 7 + (n % 3)) % 6]; const id = 'j' + hex(n); const t = T[k][(at[k] = (at[k] || 0) + 1) % T[k].length];
    lines[id] = [day, key, k === 'decide' ? 1 : 0, t + ' (지어낸 기록)']; items.push({ i: 'i' + hex(n), t, k, l: [id] });
  }
  const rec = { v: 1, id: '2026-Y', upto: '2026-12-30', made: '', off: [], names: FAKE_NAMES, lines, skip: [], items }; const months = {};
  const big = { 'shop/booking': ['예약 페이지 새로 열기', '예약 달력 다시 그리기'], 'shop/care': ['문의 답장 빨리 하기', '자주 묻는 것 정리하기'], 'shop/metrics': ['주간 보고 자동으로 받기', '지표 이름 하나로 맞추기'], 'shop/pay': ['결제 화면 바꾸기', '휴대폰 결제 붙이기'], 'team/wiki': ['신입 안내서 쓰기', '사내 위키 옮기기'], 'team/hire': ['디자이너 뽑기', '채용 페이지 열기'] };
  if (TEST_UI !== 'recapold') for (const [ym, its] of L.recapMonthItems(rec)) { const by = keys.map((k) => its.filter((it) => lines[it.l[0]][1] === k)); const m = Number(ym.slice(5)); const pick = by.map((v, i) => ({ t: big[keys[i]][m % 2], i: v.map((it) => it.i) })).filter((b) => b.i.length > 1).sort((a, b) => b.i.length - a.i.length).slice(0, 2 + (m % 3)); const on = new Set(pick.flatMap((b) => b.i)); months[ym] = { big: pick, rest: its.map((it) => it.i).filter((i) => !on.has(i)) }; }
  return L.validateRecap({ ...rec, months });
}
function fakeGroups() { return L.recapGroups(Object.values(fake.lines).map((l) => ({ key: l[1] })), { ...FAKE_NAMES }, [], []).concat([{ key: 'me/health', name: '건강 기록', n: 14, hint: true, on: false }]); }
if (FAKE) fake = fakeRec();
