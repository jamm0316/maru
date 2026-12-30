'use strict';
// @MX:NOTE 칸(개인 me / 회사 company/<slug>): spaces.json 읽기·쓰기, 회사 등록·취소, 로그인 확인, 세션 환경. 판정은 lib/workspace-data.js
// @MX:SPEC docs/specs/spaces.md
const { ipcMain, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const L = require('../lib');
// 다른 파일이 쓰는 이름. 다른 조각을 읽기 전에 내보낸다(순환)
Object.assign(module.exports, {
  noteLists, spaceView, filterEvents, filterEventsFor, filterMonth, filterDay, filterReminders, listsView, saveSpaceLists, writeCompanyLists,
  spawnHidden, companyAuthEnv, hookSpecsOfRoot, syncCompanySettings, ensureCompanyFirstRun, claudeDirFor, companyDataDirs, companyRoot, readSpaces, writeSpaces, envForSpace, registerCompany, cancelCompany, checkCompanyLogin, startCompanyLogin, endCompanyLogin, setLastSpace, listView, spacesFile, curSpace, restoreCurSpace
});
const ST = require('./state');
const PLAT = require('./platform');
const { ROOT, TEST_UI } = ST;
// 시험 전용(MARU_APP_UI=...): 실제 data 를 읽지 않고 메모리의 지어낸 목록만 쓴다. spaces* 모드는 지어낸 회사 Acme, 그 밖의 시험 모드는 빈 목록
let fakeSp = null;
function fakeSpaces() {
  if (!fakeSp) {
    const co = ['spaces', 'spacesme', 'spacesmenu', 'spaceswarn', 'spacesread', 'spaceslogin', 'spacesrename', 'spacessame'].includes(TEST_UI);
    fakeSp = { v: 1, asked: TEST_UI !== 'spacesmeet' && TEST_UI !== 'spacesmeetread' && TEST_UI !== 'spacesreg' ? true : TEST_UI === 'spacesreg', last: ['spaces', 'spacesmenu', 'spaceswarn', 'spacesread'].includes(TEST_UI) ? 'company/acme' : 'me', companies: co ? [{ slug: 'acme', name: 'Acme', state: 'active', created: '2026-12-17T00:00:00.000Z' }] : [] };
  }
  return fakeSp;
}
let cur = 'me'; // 지금 칸. 새 작업 공간·새 채팅은 이 칸으로 만들어진다
function curSpace() { return cur; } // 위 Object.assign 이 먼저 내보내므로 함수 선언(끌어올림)이어야 한다

const sys = () => require('./system'); // 순환을 피하려고 쓸 때 읽는다
function spacesFile() { return ROOT ? path.join(ROOT, 'data', 'spaces.json') : null; }
// 회사 뿌리: MARU_COMPANY_ROOT(절대 경로) 아니면 ~/maru-company
function companyRoot() {
  const e = process.env.MARU_COMPANY_ROOT;
  return typeof e === 'string' && path.isAbsolute(e) && !e.includes('\0') ? e : path.join(os.homedir(), 'maru-company');
}
const realOrNull = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const personalClaudeDir = () => (process.env.CLAUDE_CONFIG_DIR && path.isAbsolute(process.env.CLAUDE_CONFIG_DIR) ? process.env.CLAUDE_CONFIG_DIR : path.join(os.homedir(), '.claude'));
// -> 정리된 spaces 객체. 파일이 없으면 빈 목록, 있는데 못 읽으면 null
function readSpaces() {
  if (TEST_UI) return fakeSpaces();
  const f = spacesFile();
  if (!f) return { v: 1, asked: false, last: 'me', companies: [] };
  let present = true;
  try { fs.lstatSync(f); } catch { present = false; }
  if (!present) return { v: 1, asked: false, last: 'me', companies: [] };
  const r = L.readRegular(f, 256 * 1024, false);
  return r && !r.truncated && typeof r.text === 'string' ? L.parseSpaces(r.text) : null;
}
function writeSpaces(sp) {
  if (TEST_UI) return true;
  const f = spacesFile();
  if (!f) return false;
  return L.writeJsonAtomic(f, JSON.parse(L.spacesJson(sp)), 'spaces');
}
// 작업 공간 하나의 칸 환경. -> { ok:true, env } | { ok:false, reason }. 회사 칸을 못 찾거나 active 가 아니면 ok:false(개인 계정으로 띄우지 않는다)
function envForSpace(space, opts) {
  if (space && space !== 'me' && !PLAT.features().companySpace) return { ok: false, reason: 'platform' }; // 회사 칸은 샌드박스가 있어야 한다: 윈도우에선 띄우지 않는다(platform R1)
  const sp = readSpaces();
  const home = ROOT ? realOrNull(ROOT) : null;
  if (!home) return space && space !== 'me' ? { ok: false, reason: 'no-root' } : { ok: true, env: {} };
  if (!sp && (!space || space === 'me')) return { ok: true, env: {} }; // spaces.json 을 못 읽으면 개인 칸 그대로
  return L.spaceEnv({ space, spaces: sp, root: companyRoot(), maruHomeReal: home, loginOnly: !!(opts && opts.loginOnly) });
}
// 그 칸의 계정 폴더(대화 기록 jsonl 이 있는 곳의 윗길). 개인(또는 모르는 칸)은 개인 계정 폴더, 회사 칸은 그 회사 claude 하나만
function claudeDirFor(space) {
  if (typeof space === 'string' && space !== 'me' && L.validSpace(space)) {
    const p = L.spacePaths({ root: companyRoot(), slug: space.slice(8), maruHomeReal: (ROOT && realOrNull(ROOT)) || '/' });
    if (p) return p.claude;
    return path.join(companyRoot(), 'none', 'claude'); // 경로를 못 만들어도 개인 폴더로 돌아가지 않는다
  }
  return sys().claudeDir();
}
// active 회사들의 { space, data }(회사 총괄 세션이 maru open/tell/schedule 요청을 쓰는 data). 앱이 훑는다
function companyDataDirs() {
  if (TEST_UI) return [];
  const sp = readSpaces();
  if (!sp || !ROOT) return [];
  const home = realOrNull(ROOT) || '/';
  const out = [];
  for (const c of sp.companies) {
    if (c.state !== 'active') continue;
    const p = L.spacePaths({ root: companyRoot(), slug: c.slug, maruHomeReal: home });
    if (p) out.push({ space: 'company/' + c.slug, data: p.data });
  }
  return out;
}
function listView() {
  const sp = readSpaces();
  return { ok: !!sp, root: companyRoot(), cur, spaces: sp || { v: 1, asked: false, last: 'me', companies: [] } };
}
// 앱 시작 때 마지막 칸을 복원한다(active 회사가 아니면 개인)
function restoreCurSpace() {
  const sp = readSpaces();
  if (sp) syncCompanySettings(sp); // 앱 시작: 모든 회사의 settings.json 을 지금 목록 기준으로
  syncPersonalAssets(); // 앱 시작: 개인 CLAUDE.md 마루 블록도 지금 문구로
  cur = sp && L.validSpace(sp.last) && (sp.last === 'me' || sp.companies.some((c) => 'company/' + c.slug === sp.last && c.state === 'active')) ? sp.last : 'me';
  return cur;
}
// 첫 만남 질문을 했다고 적는다(「건너뛰기」든 「예」든 한 번만 묻는다)
function markAsked() {
  const sp = readSpaces();
  if (!sp) return { ok: false };
  if (sp.asked === true) return { ok: true };
  sp.asked = true;
  return { ok: writeSpaces(sp) };
}
function mkdirPrivate(d) { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); }

// ---- 칸별 목록(맥 캘린더·미리 알림): 정하지 않은 목록은 개인. 회사 칸은 그 회사로 정한 목록만 읽는다 ----
// @MX:NOTE 개인 data/spaces.json 의 lists 가 원본. 회사 칸 스크립트·세션은 회사 data/state/lists.json(그 회사 몫만)을 본다
const seenLists = { calendar: new Set(), reminders: new Set() }; // 읽어 본 목록 이름(메모리에만): 설정 화면의 선택지
function noteLists(kind, names) {
  const set = seenLists[kind];
  if (!set) return;
  for (const n of Array.isArray(names) ? names : []) { const c = L.cleanListName(n); if (c && set.size < 200) set.add(c); }
}
let viewCache = { at: 0, v: null };
// 지금 보는 칸의 거르기 정보. 못 읽으면 개인(전부)
function spaceView() {
  if (Date.now() - viewCache.at < 1500 && viewCache.v) return viewCache.v;
  const sp = readSpaces();
  const labels = {}; if (sp) for (const c of sp.companies) labels['company/' + c.slug] = c.name;
  const last = sp && sp.last && sp.last !== 'me' && sp.companies.some((c) => 'company/' + c.slug === sp.last && c.state === 'active') ? sp.last : 'me';
  const v = { space: last, lists: (sp && sp.lists) || null, labels };
  viewCache = { at: Date.now(), v };
  return v;
}
const filterOf = (kind, items, names) => { const v = spaceView(); return L.spaceListFilter({ items, kind, names, space: v.space, lists: v.lists, labels: v.labels }); };
// -> { items, needLists }. 오늘·내일 일정 / 달 일정(맵) / 미리 알림
function filterEvents(items) { return filterOf('calendar', items, (e) => e.cals || []); }
// 아침 요약용: 보고 있는 칸이 아니라 그 예약의 칸으로 거른다(회사 칸은 회사 몫만, 개인 칸은 개인 몫만 = 회사 이름표가 붙은 것을 뺀다)
function filterEventsFor(space, items) {
  const v = spaceView();
  const r = L.spaceListFilter({ items, kind: 'calendar', names: (e) => e.cals || [], space, lists: v.lists, labels: v.labels });
  if (space && space !== 'me') return r.items;
  // 개인 칸: 이름표(src) 유무가 아니라 주인으로 거른다(이름표가 비거나 회사가 지워져도 회사 몫 목록이 새지 않게)
  return r.items.filter((e) => { const l = Array.isArray(e.cals) && e.cals.length ? e.cals : ['']; return l.every((x) => L.spaceListOwner(v.lists, 'calendar', x) === 'me'); });
}
function filterMonth(map) {
  const out = {}; let need = false;
  for (const d of Object.keys(map || {})) { const r = filterOf('calendar', map[d], (e) => e.cals || []); need = r.needLists; if (r.items.length) out[d] = r.items; }
  if (!Object.keys(map || {}).length) need = filterOf('calendar', [], () => []).needLists;
  return { items: out, needLists: need };
}
function filterDay(events) { const v = spaceView(); return { items: L.spaceDayFilter({ events, space: v.space, lists: v.lists, labels: v.labels }), needLists: v.space !== 'me' && L.spaceListsEmpty(v.lists, v.space) }; }
function filterReminders(items) { return filterOf('reminders', items, (r) => [r.list]); }
// 회사마다 data/state/lists.json 에 그 회사 몫만 쓴다(개인 목록 이름·다른 회사 몫이 들어가지 않는다)
function writeCompanyLists(sp) {
  if (!sp || !ROOT) return;
  const home = realOrNull(ROOT);
  for (const c of sp.companies) {
    const p = L.spacePaths({ root: companyRoot(), slug: c.slug, maruHomeReal: home || '' });
    if (!p || !fs.existsSync(p.data)) continue;
    try { mkdirPrivate(path.join(p.data, 'state')); L.writeJsonAtomic(path.join(p.data, 'state', 'lists.json'), L.companyListsJson(sp.lists, 'company/' + c.slug), 'lists'); } catch { /* 다음 저장 때 다시 쓴다 */ }
  }
}
function listsView() {
  const sp = readSpaces();
  const companies = sp ? sp.companies.filter((c) => c.state === 'active').map((c) => ({ space: 'company/' + c.slug, name: c.name })) : [];
  const lists = (sp && sp.lists) || { calendar: {}, reminders: {} };
  const names = { calendar: new Set(seenLists.calendar), reminders: new Set(seenLists.reminders) };
  for (const k of ['calendar', 'reminders']) for (const n of Object.keys(lists[k] || {})) names[k].add(n);
  const rows = (k) => [...names[k]].sort().map((n) => ({ name: n, space: lists[k] && lists[k][n] ? lists[k][n] : 'me' }));
  return { ok: !!sp, companies, calendar: rows('calendar'), reminders: rows('reminders') };
}
// 저장: 받은 값을 다시 정리한다(없는 회사·모르는 값은 개인). -> { ok }
function saveSpaceLists(raw) {
  const sp = readSpaces();
  if (!sp) return { ok: false };
  const n = L.normalizeSpaceLists(raw, sp.companies.filter((c) => c.state === 'active').map((c) => c.slug));
  if (Object.keys(n.calendar).length || Object.keys(n.reminders).length) sp.lists = n; else delete sp.lists;
  if (!writeSpaces(sp)) return { ok: false };
  viewCache = { at: 0, v: null };
  writeCompanyLists(sp);
  return { ok: true };
}
// @MX:NOTE 마루 공통 정책(CLAUDE.md 마루 블록, recall·korean-plain-writing 스킬)을 회사 claude 폴더에도 깐다. 원본은 마루 저장소(scripts/claude-assets.sh 가 install.sh 와 같은 코드로 만든다), 개인 ~/.claude 는 읽지 않는다
// 앱 프로세스가 쓰므로 회사 칸 샌드박스 deny 와 상관없다. 숨긴 자식 프로세스로 돌고(터미널 없음) 같은 회사가 이미 도는 중이면 건너뛴다. 실패해도 세션은 막지 않는다(다음 동기화 때 다시)
const assetsRunning = new Set();
function syncCompanyAssets(p) {
  if (!ROOT || assetsRunning.has(p.claude)) return;
  const script = path.join(ROOT, 'scripts', 'claude-assets.sh');
  if (!fs.existsSync(script)) return;
  assetsRunning.add(p.claude);
  try {
    require('child_process').execFile(PLAT.bashBin() || '/bin/bash', [script, p.claude, p.data, p.mem], { timeout: 30000, windowsHide: true, cwd: os.homedir(), env: { ...L.sanitizeHostEnv(process.env), MARU_HOME: ROOT, MARU_SPACE: '', MARU_PERSONAL_CLAUDE: personalClaudeDir(), MARU_PERSONAL_DATA: path.join(ROOT, 'data') } }, () => { assetsRunning.delete(p.claude); });
  } catch { assetsRunning.delete(p.claude); }
}
// @MX:NOTE 앱이 켜질 때 개인 ~/.claude/CLAUDE.md 의 마루 블록을 지금 저장소 문구로 다시 쓴다(cli-install R22). 앱 업데이트만 한 사용자도 새 규칙(R21 등)을 받게.
// 블록이 이미 있을 때만 바꾸고(claude-assets.sh --personal), 숨긴 자식 프로세스라 터미널이 없다. 실패해도 앱은 막지 않는다
let personalAssetsRunning = false;
function syncPersonalAssets() {
  if (!ROOT || TEST_UI || personalAssetsRunning) return;
  const script = path.join(ROOT, 'scripts', 'claude-assets.sh');
  if (!fs.existsSync(script)) return;
  personalAssetsRunning = true;
  let lang = '';
  try { lang = require('./workspaces').curLang() === 'en' ? 'en' : 'ko'; } catch { lang = ''; } // install.sh 를 돌릴 때(system.js)와 같은 언어 판정
  const env = { ...L.sanitizeHostEnv(process.env), MARU_HOME: ROOT, MARU_SPACE: '', MARU_DATA: path.join(ROOT, 'data'), CLAUDE_CONFIG_DIR: personalClaudeDir() };
  if (lang) env.MARU_LANG = lang;
  try {
    require('child_process').execFile(PLAT.bashBin() || '/bin/bash', [script, '--personal'], { timeout: 30000, windowsHide: true, cwd: os.homedir(), env }, () => { personalAssetsRunning = false; });
  } catch { personalAssetsRunning = false; }
}
// @MX:NOTE 모든 회사의 claude/settings.json 을 지금 회사 목록 기준으로 다시 합쳐 쓴다(R3). 나중에 등록한 회사의 폴더도 먼저 등록한 회사가 막는다. 취소된 회사 경로가 남아도 해는 없다
// 등록·취소·active 전환·앱 시작·회사 pty 를 띄우기 직전에 부른다. 내용이 같으면 쓰지 않는다. strict: 하나라도 못 쓰면 false
// 훅 정의의 단일 원본(scripts/maru-hooks.json, install.sh 도 같은 파일을 읽는다). 읽지 못하면 null 이라 회사 settings.json 의 훅은 건드리지 않는다
function hookSpecsOfRoot() {
  try { return ROOT ? JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'maru-hooks.json'), 'utf8')).hooks : null; } catch { return null; }
}
function syncCompanySettings(sp, opts) {
  if (!sp || !ROOT || TEST_UI) return true;
  const home = realOrNull(ROOT) || ROOT;
  const pClaude = personalClaudeDir();
  const extraDeny = [realOrNull(pClaude), realOrNull(path.join(ROOT, 'data'))].filter(Boolean);
  const personalFiles = [path.join(pClaude, '.claude.json')];
  if (!(process.env.CLAUDE_CONFIG_DIR && path.isAbsolute(process.env.CLAUDE_CONFIG_DIR))) personalFiles.push(path.join(os.homedir(), '.claude.json'));
  let ok = true;
  for (const c of sp.companies) {
    const p = L.spacePaths({ root: companyRoot(), slug: c.slug, maruHomeReal: home });
    if (!p) { ok = false; continue; }
    try {
      if (!fs.existsSync(p.claude)) { if (opts && opts.strict) mkdirPrivate(p.claude); else continue; } // 폴더가 없는 회사(지워졌다)는 만들지 않는다
      if (c.state === 'active') syncCompanyAssets(p);
      const file = path.join(p.claude, 'settings.json');
      let existing = null;
      try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { existing = null; }
      const others = sp.companies.filter((x) => x.slug !== c.slug).map((x) => path.join(companyRoot(), x.slug));
      const otherReal = sp.companies.filter((x) => x.slug !== c.slug).map((x) => realOrNull(path.join(companyRoot(), x.slug))).filter(Boolean); // 자기 폴더는 막지 않는다
      const merged = L.companySettingsMerge({ existing, claudeDir: p.claude, dataDir: p.data, personalClaude: pClaude, personalData: path.join(ROOT, 'data'), others, extraDeny: [...extraDeny, ...otherReal], personalFiles, maruHome: ROOT, maruRoots: [home], hookSpecs: hookSpecsOfRoot() });
      if (existing && JSON.stringify(existing) === JSON.stringify(merged)) continue;
      if (!L.writeJsonAtomic(file, merged, 'settings')) ok = false;
    } catch { ok = false; }
  }
  return ok;
}
// 회사 칸 첫 실행 화면(글자 스타일 고르기·폴더 신뢰 질문)이 회사 세션을 막지 않게, 회사 pty 를 띄우기 직전과 로그인 직후에 .claude.json 을 채운다.
// 신뢰는 마루 폴더와 그 세션의 작업 폴더만(실제 경로). 바꿀 것이 없으면 쓰지 않는다. 실패해도 세션은 띄운다(첫 화면이 다시 보일 뿐)
function ensureCompanyFirstRun(space, cwd) {
  if (TEST_UI || !ROOT || typeof space !== 'string' || space === 'me' || !L.validSpace(space)) return false;
  try {
    const p = L.spacePaths({ root: companyRoot(), slug: space.slice(8), maruHomeReal: realOrNull(ROOT) || ROOT });
    if (!p || !fs.existsSync(p.claude)) return false;
    const file = path.join(p.claude, '.claude.json');
    let existing = null;
    try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e && e.code !== 'ENOENT') return false; } // 읽을 수 없는 파일은 덮어쓰지 않는다
    if (existing !== null && (typeof existing !== 'object' || Array.isArray(existing))) return false;
    const trustDirs = [realOrNull(ROOT), typeof cwd === 'string' ? realOrNull(cwd) : null].filter(Boolean);
    const merged = L.companyFirstRunMerge(existing, { theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light', trustDirs });
    if (!merged) return true;
    return !!L.writeJsonAtomic(file, merged, 'claude-json');
  } catch { return false; }
}
// 회사 등록(로그인 전): 폴더 만들기 + settings.json + state pending. 로그인은 startCompanyLogin 자리
function registerCompany({ name, slug }) {
  if (!PLAT.features().companySpace) return { ok: false, reason: 'platform' };
  const sp = readSpaces();
  if (!sp) return { ok: false, reason: 'unreadable' };
  if (!ROOT) return { ok: false, reason: 'no-root' };
  const s = typeof slug === 'string' && slug ? slug : L.suggestCompanySlug(name);
  if (!L.validCompanySlug(s)) return { ok: false, reason: 'bad-slug' };
  if (sp.companies.some((c) => c.slug === s)) return { ok: false, reason: 'exists' };
  if (sp.companies.length >= L.COMPANY_MAX) return { ok: false, reason: 'full' };
  const home = realOrNull(ROOT);
  const p = L.spacePaths({ root: companyRoot(), slug: s, maruHomeReal: home || '' });
  if (!p) return { ok: false, reason: 'no-root' };
  try {
    if (fs.existsSync(p.base)) return { ok: false, reason: 'folder-exists' }; // 이미 있는 폴더를 덮지 않는다
    mkdirPrivate(p.claude); mkdirPrivate(p.data);
    const cleanName = typeof name === 'string' && name.trim() ? name : s;
    sp.companies.push({ slug: s, name: cleanName, state: 'pending', created: new Date().toISOString() });
    if (!syncCompanySettings(sp, { strict: true })) throw new Error('settings'); // 새 회사 것과 먼저 있던 회사들 것을 모두 지금 목록 기준으로 다시 쓴다
    if (!writeSpaces(sp)) throw new Error('spaces');
    writeCompanyLists(sp);
    return { ok: true, slug: s };
  } catch {
    return { ok: false, reason: 'write-failed' };
  }
}
// 이름 바꾸기: spaces.json 의 name 만 바꾼다. 폴더·slug·기억 소속은 그대로라 기억·설정은 이어진다. 새로 여는 세션부터 새 이름(MARU_SPACE_NAME)
function renameCompany(slug, name) {
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const chk = L.spaceRenameCheck(name, sp, slug);
  if (!chk.ok) return { ok: chk.reason === 'same', reason: chk.reason };
  const c = sp.companies.find((x) => x.slug === slug);
  c.name = chk.name;
  if (!writeSpaces(sp)) return { ok: false, reason: 'write-failed' };
  return { ok: true, name: chk.name };
}
// 등록 취소(pending 만): 폴더는 휴지통으로, 목록에서 뺀다
async function cancelCompany(slug) {
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const c = sp.companies.find((x) => x.slug === slug);
  if (!c) return { ok: false, reason: 'no-company' };
  if (c.state !== 'pending') return { ok: false, reason: 'not-pending' };
  const p = L.spacePaths({ root: companyRoot(), slug, maruHomeReal: (ROOT && realOrNull(ROOT)) || '' });
  if (!p) return { ok: false, reason: 'no-root' };
  try { if (fs.existsSync(p.base)) await shell.trashItem(p.base); } catch { return { ok: false, reason: 'trash-failed' }; }
  sp.companies = sp.companies.filter((x) => x.slug !== slug);
  if (sp.last === 'company/' + slug) sp.last = 'me';
  if (!writeSpaces(sp)) return { ok: false, reason: 'write-failed' };
  syncCompanySettings(sp);
  return { ok: true };
}
// 회사 로그인: 터미널을 보이지 않는다(app/CLAUDE.md 제품 전제). 앱이 그 회사 CLAUDE_CONFIG_DIR 로 `claude auth login` 을 숨긴 pty 에서 돌린다.
// claude 가 브라우저를 연다. 출력에서 로그인 주소(다시 열기용)·코드 붙여 넣기 요청을 읽어 렌더러 카드에 보이고, 코드는 카드의 입력칸으로 받는다.
// 끝 판정은 렌더러가 3초마다 부르는 checkCompanyLogin(auth status). 회사마다 하나, 10분이면 끝낸다
// 회사 계정만 쓰게: 개인 쪽에서 물려받았을 수 있는 자격 증명·주소 환경 변수를 뺀다(auth login·auth status 모두)
const PERSONAL_AUTH_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE'];
function companyAuthEnv(spaceVars) { const env = sys().childEnv(true, spaceVars); for (const k of PERSONAL_AUTH_ENV) delete env[k]; return env; }
const logins = new Map(); // slug -> { p, out, url, needCode, exited, code, timer }
const LOGIN_MS = 10 * 60 * 1000;
function loginStop(slug) {
  const x = logins.get(slug); if (!x) return;
  logins.delete(slug); clearTimeout(x.timer);
  if (!x.exited) { try { x.p.kill(); } catch { /* 이미 끝남 */ } }
}
// 개인 칸 로그인(키 '~me': 회사 slug 규칙으로는 만들 수 없는 이름이라 「Me」 회사와 겹치지 않는다): 첫 설정·설정 화면의 로그인도 같은 숨긴 pty·코드 입력칸을 쓴다(터미널을 열지 않는다). 개인 CLAUDE_CONFIG_DIR(앱이 물려받은 값 또는 ~/.claude)
const PERSONAL_LOGIN = '~me';
async function startPersonalLogin() {
  const have = logins.get(PERSONAL_LOGIN);
  if (have && !have.exited) return { ok: true };
  loginStop(PERSONAL_LOGIN);
  const S = sys();
  const bin = await S.resolveClaude();
  if (!bin || typeof bin !== 'string' || !bin.startsWith('/')) return { ok: false, reason: 'no-claude' };
  return spawnLogin(PERSONAL_LOGIN, bin, S.childEnv(true));
}
// 숨긴 pty 한 개를 띄운다(로그인 계열 공통: auth login, mcp login). 못 띄우면 null
function spawnHidden(bin, args, env) {
  try { return require('node-pty').spawn(bin, args, { name: 'xterm-256color', cols: 400, rows: 40, cwd: os.homedir(), env }); } catch { return null; }
}
function spawnLogin(key, bin, env) {
  const p = spawnHidden(bin, ['auth', 'login'], env);
  if (!p) return { ok: false, reason: 'launch' };
  const x = { p, out: '', url: '', needCode: false, exited: false, code: null, timer: null, entered: false };
  logins.set(key, x);
  p.onData((d) => { x.out = (x.out + d).slice(-20000); const r = L.authLoginParse(x.out); if (r.url) x.url = r.url; x.needCode = r.needCode && !r.success; if (r.success && !x.entered) { x.entered = true; try { p.write('\r'); } catch { /* 끝남 */ } } }); // 성공 뒤 Enter 를 기다리는 판이 있다
  p.onExit(({ exitCode }) => { x.exited = true; x.code = exitCode; x.needCode = false; });
  x.timer = setTimeout(() => loginStop(key), LOGIN_MS);
  return { ok: true };
}
async function startCompanyLogin(slug) {
  if (slug === PERSONAL_LOGIN) return startPersonalLogin();
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const c = sp.companies.find((x) => x.slug === slug);
  if (!c) return { ok: false, reason: 'no-company' };
  if (c.state === 'archived') return { ok: false, reason: 'archived' };
  const have = logins.get(slug);
  if (have && !have.exited) return { ok: true };
  loginStop(slug);
  const e = envForSpace('company/' + slug, { loginOnly: true }); // pending 회사도 로그인만은 허용(spaces R2 예외)
  if (!e.ok) return { ok: false, reason: e.reason || 'env' };
  const S = sys();
  const bin = await S.resolveClaude();
  if (!bin || typeof bin !== 'string' || !bin.startsWith('/')) return { ok: false, reason: 'no-claude' };
  return spawnLogin(slug, bin, companyAuthEnv(e.env));
}
require('electron').app.on('will-quit', () => { for (const k of [...logins.keys()]) loginStop(k); }); // 앱을 끄면 숨긴 로그인도 끝낸다
function loginState(slug) {
  const x = logins.get(slug);
  if (!x) return { ok: true, running: false };
  return { ok: true, running: !x.exited, url: x.url, needCode: x.needCode, failed: x.exited && x.code !== 0 };
}
function loginCode(slug, code) {
  const x = logins.get(slug);
  if (!x || x.exited || !x.needCode || !L.authCodeOk(code)) return { ok: false };
  try { x.p.write(code.trim() + '\r'); } catch { return { ok: false }; }
  x.needCode = false; x.out = ''; // 같은 요청 문구를 다시 읽지 않게 지금까지 출력을 비운다(주소는 x.url 에 남는다)
  return { ok: true };
}
function loginOpen(slug) {
  const x = logins.get(slug);
  if (!x || !L.authLoginUrlOk(x.url)) return { ok: false };
  shell.openExternal(x.url).catch(() => { /* 열기 실패는 무시 */ });
  return { ok: true };
}
function endCompanyLogin(slug) { if (slug !== PERSONAL_LOGIN && !L.validCompanySlug(slug)) return { ok: false }; loginStop(slug); return { ok: true }; }
// `claude auth status` 를 그 회사의 CLAUDE_CONFIG_DIR 로 확인하고, 로그인돼 있으면 state 를 active 로
async function checkPersonalLogin() {
  const S = sys();
  const bin = await S.resolveClaude();
  if (!bin) return { ok: false, reason: 'no-claude' };
  const r = await S.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: S.childEnv(true) });
  const a = L.parseAuthStatus(r.stdout);
  return { ok: true, loggedIn: a ? a.loggedIn === true && a.state === 'ok' : null }; // 만료·만료 임박은 다시 로그인하는 중이므로 끝난 것으로 보지 않는다
}
async function checkCompanyLogin(slug) {
  if (slug === PERSONAL_LOGIN) return TEST_UI ? { ok: true, loggedIn: TEST_UI !== 'melogin' } : checkPersonalLogin();
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const c = sp.companies.find((x) => x.slug === slug);
  if (!c) return { ok: false, reason: 'no-company' };
  if (c.state === 'archived') return { ok: false, reason: 'archived' };
  if (TEST_UI) return TEST_UI === 'spacessame' ? { ok: true, loggedIn: true, email: 'me@example.com', org: 'Example', same: true } : { ok: true, loggedIn: TEST_UI !== 'spaceswarn' && TEST_UI !== 'spaceslogin', email: 'kim@acme.example', org: 'Acme', same: false, plan: 'Team' }; // 시험 전용: 디스크·claude 를 부르지 않는다
  const p = L.spacePaths({ root: companyRoot(), slug, maruHomeReal: (ROOT && realOrNull(ROOT)) || '' });
  if (!p) return { ok: false, reason: 'no-root' };
  const S = sys();
  const bin = await S.resolveClaude();
  if (!bin) return { ok: false, reason: 'no-claude' };
  const r = await S.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: companyAuthEnv({ CLAUDE_CONFIG_DIR: p.claude, MARU_DATA: p.data, MARU_SPACE: 'company/' + slug, MARU_SPACE_NAME: c.name, MARU_SPACE_READS: '' }) });
  const a = L.parseAuthStatus(r.stdout);
  if (!a || a.loggedIn !== true) return { ok: true, loggedIn: a ? false : null };
  if (c.state !== 'active') { c.state = 'active'; if (!writeSpaces(sp)) return { ok: false, reason: 'write-failed' }; syncCompanySettings(sp); }
  ensureCompanyFirstRun('company/' + slug); // 로그인 직후: 첫 세션이 첫 실행 화면에서 멈추지 않게
  const acct = L.authAccount(r.stdout);
  const mine = await personalAccount();
  return { ok: true, loggedIn: true, email: acct ? acct.email : '', org: acct ? acct.org : '', same: L.authSameAccount(acct, mine), plan: a.state === 'expired' ? '' : L.planLabel(a.plan) };
}
// 개인 계정(비교용). 1분 동안 기억한다
let meAcct = { at: 0, v: null };
// 개인 계정 상태: { loggedIn: true, acct, plan } | { loggedIn: false } | null(모름: claude 없음·시간 초과·읽을 수 없는 출력). 아는 결과만 60초 둔다
async function personalStatus() {
  if (Date.now() - meAcct.at < 60000 && meAcct.v) return meAcct.v;
  const S = sys(); const bin = await S.resolveClaude(); if (!bin) return null;
  const r = await S.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: S.childEnv(true) });
  const a = L.parseAuthStatus(r.stdout);
  if (!a || typeof a.loggedIn !== 'boolean') return null;
  meAcct = { at: Date.now(), v: a.loggedIn ? { loggedIn: true, acct: L.authAccount(r.stdout), plan: a.state === 'expired' ? '' : L.planLabel(a.plan) } : { loggedIn: false } };
  return meAcct.v;
}
async function personalAccount() { const s = await personalStatus(); return s && s.loggedIn ? s.acct : null; }
// 로그인 계정 바꾸기: 확인 창 뒤 그 회사 CLAUDE_CONFIG_DIR 의 로그인만 지운다(`claude auth logout`). 개인 로그인은 다른 폴더라 그대로다.
// 지운 뒤 auth status 로 정말 풀렸는지 본다. 다시 로그인은 렌더러가 spLoginBegin(..., relogin) 으로 이어 간다
async function logoutCompany(slug) {
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const c = sp.companies.find((x) => x.slug === slug && x.state === 'active');
  if (!c) return { ok: false, reason: 'no-company' };
  const W = require('./workspaces');
  const ans = await W.box({ type: 'warning', buttons: [W.tr('sp.relogin.ok'), W.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: W.tr('sp.relogin.title', { name: c.name }), detail: W.tr('sp.relogin.detail') });
  if (ans.response !== 0) return { ok: false, reason: 'cancelled' };
  const p = L.spacePaths({ root: companyRoot(), slug, maruHomeReal: (ROOT && realOrNull(ROOT)) || '' });
  if (!p) return { ok: false, reason: 'no-root' };
  const S = sys(); const bin = await S.resolveClaude();
  if (!bin) return { ok: false, reason: 'no-claude' };
  const env = companyAuthEnv({ CLAUDE_CONFIG_DIR: p.claude, MARU_DATA: p.data, MARU_SPACE: 'company/' + slug, MARU_SPACE_NAME: c.name, MARU_SPACE_READS: '' });
  await S.exec(bin, ['auth', 'logout'], { timeout: 15000, cwd: os.homedir(), env });
  const r = await S.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env });
  const a = L.parseAuthStatus(r.stdout);
  if (!a || a.loggedIn !== false) return { ok: false, reason: 'still-in' };
  require('./state').clearCompanyUsage('company/' + slug);
  return { ok: true };
}
function setLastSpace(space) {
  const sp = readSpaces();
  if (!sp || !L.validSpace(space)) return { ok: false };
  if (space !== 'me' && !sp.companies.some((c) => 'company/' + c.slug === space && c.state === 'active')) return { ok: false };
  sp.last = space;
  cur = space;
  if (space !== 'me') syncCompanySettings(sp); // 칸 전환
  const ok = writeSpaces(sp);
  try { require('./workspaces').syncMenu(); } catch { /* ⌘숫자 대상은 다음 목록 갱신 때 맞춰진다 */ }
  try { require('./state').refresh(); } catch { /* 오늘 할 일은 다음 주기에 그 칸 것으로 바뀐다 */ }
  return { ok };
}

// ---- IPC: 렌더러가 보낸 값은 여기서 다시 검사한다 ----
const fromMain = (e) => sys().fromMain(e);
ipcMain.handle('spaces:list', (e) => (fromMain(e) ? listView() : null));
ipcMain.handle('spaces:register', (e, a) => (fromMain(e) && a && typeof a === 'object' && typeof a.name === 'string' && a.name.length <= 80 && (a.slug === undefined || typeof a.slug === 'string') ? registerCompany({ name: a.name, slug: a.slug }) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:logout', async (e, slug) => (fromMain(e) && typeof slug === 'string' && !TEST_UI ? logoutCompany(slug) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:rename', (e, a) => (fromMain(e) && a && typeof a === 'object' && typeof a.slug === 'string' && typeof a.name === 'string' && a.name.length <= 80 ? renameCompany(a.slug, a.name) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:cancel', async (e, slug) => (fromMain(e) && typeof slug === 'string' ? cancelCompany(slug) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:my-account', async (e) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  if (TEST_UI) return { ok: true, loggedIn: true, email: 'me@example.com', plan: 'Max' }; // 시험 전용: claude 를 부르지 않는다
  const s = await personalStatus();
  if (!s) return { ok: false, reason: 'unknown' }; // 모르면 렌더러는 「확인 중」을 둔다
  return s.loggedIn ? { ok: true, loggedIn: true, email: s.acct && s.acct.email ? s.acct.email : '', plan: s.plan || '' } : { ok: true, loggedIn: false };
});
ipcMain.handle('spaces:check-login', async (e, slug) => (fromMain(e) && typeof slug === 'string' ? checkCompanyLogin(slug) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:lists-get', async (e) => { if (!fromMain(e)) return null; try { await require('./system').readListNames(); } catch { /* 선택지는 본 이름만 */ } return listsView(); });
ipcMain.handle('spaces:lists-set', (e, raw) => (fromMain(e) && raw && typeof raw === 'object' && !Array.isArray(raw) ? saveSpaceLists(raw) : { ok: false }));
ipcMain.handle('spaces:asked', (e) => (fromMain(e) ? markAsked() : { ok: false }));
ipcMain.handle('spaces:login-start', (e, slug) => (fromMain(e) && typeof slug === 'string' && !TEST_UI ? startCompanyLogin(slug) : TEST_UI === 'spaceslogin' ? { ok: true } : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:login-state', (e, slug) => (fromMain(e) && typeof slug === 'string' ? (TEST_UI === 'spaceslogin' ? { ok: true, running: true, url: 'https://claude.ai/oauth/authorize', needCode: true, failed: false } : loginState(slug)) : { ok: false }));
ipcMain.handle('spaces:login-code', (e, a) => (fromMain(e) && a && typeof a === 'object' && typeof a.slug === 'string' && typeof a.code === 'string' && !TEST_UI ? loginCode(a.slug, a.code) : { ok: false }));
ipcMain.handle('spaces:login-open', (e, slug) => (fromMain(e) && typeof slug === 'string' && !TEST_UI ? loginOpen(slug) : { ok: false }));
ipcMain.handle('spaces:login-end', (e, slug) => (fromMain(e) && typeof slug === 'string' ? endCompanyLogin(slug) : { ok: false }));
ipcMain.handle('spaces:ensure-lead', (e, space) => (fromMain(e) && typeof space === 'string' && !TEST_UI ? require('./workspaces').ensureLead(space) : { ok: false }));
ipcMain.handle('spaces:set-last', (e, space) => (fromMain(e) && typeof space === 'string' ? setLastSpace(space) : { ok: false }));
