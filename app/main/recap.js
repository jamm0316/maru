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

const FAKE = /^recap/.test(TEST_UI || ''); // 시험 전용(MARU_APP_UI=recap|recappick|recapcard): 지어낸 기록. 디스크도 모델도 쓰지 않는다
const TIMEOUT_MS = 300000;
const OUT_MAX = 256 * 1024;
const PARALLEL = 3;
let job = null; // { space, id, done, total, kids:Set, cancel }
let daysSeen = null; // 알림 판정: 기록한 날 수를 하루·칸마다 한 번만 센다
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
function dropDraft(space, id) { try { fs.unlinkSync(path.join(recapDir(space), draftName(id) + '.json')); } catch { /* 없으면 그대로 */ } }

// @MX:ANCHOR [recap-build] 새 줄만 묶음으로 나눠 모델에 묻고, 검사한 답을 저장한다. 전에 묶은 줄은 다시 묻지 않아 이미 센 수가 흔들리지 않는다
// @MX:SPEC docs/specs/recap.md
async function build(j, rec, todo, before) { // before: 진행분에서 이어받아 아직 합치기를 거치지 않은 항목 id
  const env = SYS.childEnv(true, ST.spaceVarsOf(j.space));
  const ask = readPrompt('recap-group.md'); const askMerge = readPrompt('recap-merge.md');
  const bin = await SYS.resolveClaude();
  if (!bin) return 'claude';
  if (!ask || !askMerge) return 'run';
  const lang = S.profile && S.profile.lang === 'en' ? 'en' : 'ko';
  const parts = []; for (let i = 0; i < todo.length; i += L.RECAP_BATCH) parts.push(todo.slice(i, i + L.RECAP_BATCH));
  const old = new Set(before); const items = rec.items.filter((it) => old.has(it.i)); const base = rec.items.filter((it) => !old.has(it.i)); const skip = []; let next = 0; let fail = false;
  const keep = () => {
    const lines = {}; for (const id of [...items.flatMap((it) => it.l), ...skip]) lines[id] = rec.lines[id];
    return save(j.space, draftName(j.id), { ...L.recapNew(j.id, Date.now()), lines, items, skip }, 'recap-part');
  };
  j.total = parts.length + 1; sendState({ id: j.id, space: j.space, busy: true, done: 0, total: j.total });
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
  dropDraft(j.space, j.id); return '';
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
function mayBuild(space, id) { const p = L.recapPeriod(id); if (!p) return null; const o = L.recapOpenPeriod(todayStr()); return (o && o.id === id) || savedIds(space).includes(id) || fs.existsSync(path.join(recapDir(space), draftName(id) + '.json')) ? p : null; }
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
  const space = spaceNow(); const p = mayBuild(space, id); if (!p || !Array.isArray(on)) return BAD;
  const sp = require('./spaces').envForSpace(space); if (!sp || !sp.ok) return { ok: false, reason: 'space' }; // 회사를 못 찾으면 개인 계정으로 대신 돌리지 않는다
  const { lines, names } = material(space, p); const keys = new Set(lines.map((l) => l.key)); const old = loadRec(space, id);
  const prev = old ? old.off : loadPrefs(space).off;
  const onSet = new Set(on); const offs = [...new Set([...[...keys].filter((k) => !onSet.has(k)), ...prev.filter((k) => !keys.has(k))])]; // 이번 목록에 없던 프로젝트의 끔은 그대로 둔다
  const dr = L.recapResume(old || L.recapNew(id, Date.now()), loadDraft(space, id)); const y = L.recapSync(dr.rec, lines, offs, names, todayStr()); const had = new Set(dr.fresh); const before = y.rec.items.filter((it) => had.has(it.i)).map((it) => it.i);
  if (!y.todo.length && !before.length && !old) return { ok: false, reason: 'empty' };
  const pf = loadPrefs(space); save(space, 'prefs', { ...pf, off: offs }, 'recap-prefs');
  if (!y.todo.length && !before.length) return save(space, id, y.rec, 'recap') ? { ok: true, ready: true } : { ok: false, reason: 'save' };
  const j = { space, id, done: 0, total: Math.ceil(y.todo.length / L.RECAP_BATCH) + 1, kids: new Set(), cancel: false }; job = j;
  build(j, y.rec, y.todo, before).catch(() => 'run').then((reason) => { if (job === j) job = null; sendState({ id, space, busy: false, ok: !reason, reason }); if (reason !== 'cancel') require('./notices').recapDone(id, space, !reason); });
  return { ok: true, ready: false, total: j.total };
});
ipcMain.handle('recap:cancel', (e) => {
  if (!SYS.fromMain(e) || !job) return { ok: false };
  stopJob(); return { ok: true };
});
ipcMain.handle('recap:get', (e, id, at) => {
  if (!from(e)) return BAD;
  if (at !== spaceNow()) return MOVED;
  const rec = loadRec(spaceNow(), id); return rec ? { ok: true, view: L.recapView(rec) } : { ok: false, reason: 'none' };
});
ipcMain.handle('recap:edit', (e, id, item, ch, at) => {
  if (!from(e)) return BAD;
  if (at !== spaceNow()) return MOVED;
  const space = spaceNow(); if (job && job.space === space && job.id === id) return { ok: false, reason: 'busy' };
  const rec = loadRec(space, id); const n = rec && typeof item === 'string' ? L.recapEdit(rec, item, ch) : null;
  if (!n) return BAD;
  return save(space, id, n, 'recap') ? { ok: true, view: L.recapView(n) } : { ok: false, reason: 'save' };
});
// 채팅 알림 카드: 지금 띄울 기간 id | ''
ipcMain.handle('recap:offer', (e) => {
  if (!from(e)) return '';
  if (FAKE) return TEST_UI === 'recapcard' ? '2026-Y' : '';
  const space = spaceNow(); const today = todayStr(); const q = { today, now: Date.now(), prefs: loadPrefs(space), made: savedIds(space) };
  const id = job ? '' : L.recapOffer({ ...q, days: Infinity }); if (!id) return '';
  if (!daysSeen || daysSeen.k !== today + space) daysSeen = { k: today + space, n: new Set(material(space, L.recapPeriod(id)).lines.map((l) => l.day)).size };
  return L.recapOffer({ ...q, days: daysSeen.n });
});
ipcMain.handle('recap:offer-act', (e, id, act) => {
  if (!from(e) || !L.recapPeriod(id)) return { ok: false };
  const space = spaceNow(); const pf = loadPrefs(space);
  const n = act === 'never' ? { ...pf, quiet: true } : act === 'later' ? L.recapLater(pf, id, Date.now()) : null;
  return { ok: !!n && save(space, 'prefs', n, 'recap-prefs') };
});
ipcMain.handle('recap:copy', (e, text) => {
  if (!SYS.fromMain(e) || typeof text !== 'string' || !text || text.length > 20000) return { ok: false };
  try { clipboard.writeText(text); return { ok: true }; } catch { return { ok: false }; }
});
// 지금 보이는 카드 자리를 그림으로 저장한다. 자리는 렌더러가 주고 창 안으로 자른다. 저장할 곳은 사용자가 고른다
ipcMain.handle('recap:save-image', async (e, r, id) => {
  if (!SYS.fromMain(e) || !S.win || !L.recapPeriod(id) || !r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return BAD;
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
  return L.validateRecap({ v: 1, id: '2026-Y', upto: '2026-12-30', made: '', off: [], names: FAKE_NAMES, lines, skip: [], items });
}
function fakeGroups() { return L.recapGroups(Object.values(fake.lines).map((l) => ({ key: l[1] })), { ...FAKE_NAMES }, [], []).concat([{ key: 'me/health', name: '건강 기록', n: 14, hint: true, on: false }]); }
if (FAKE) fake = fakeRec();
