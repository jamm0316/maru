'use strict';
// @MX:NOTE 칸(개인 me / 회사 company/<slug>): spaces.json 읽기·쓰기, 회사 등록·취소, 로그인 확인, 세션 환경. 판정은 lib/workspace-data.js
// @MX:SPEC docs/specs/app-shell.md
const { ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const L = require('../lib');
// 다른 파일이 쓰는 이름. 다른 조각을 읽기 전에 내보낸다(순환)
Object.assign(module.exports, {
  companyRoot, readSpaces, writeSpaces, envForSpace, registerCompany, cancelCompany, checkCompanyLogin, startCompanyLogin, setLastSpace, listView, spacesFile
});
const ST = require('./state');
const { ROOT } = ST;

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
  const f = spacesFile();
  if (!f) return { v: 1, asked: false, last: 'me', companies: [] };
  let present = true;
  try { fs.lstatSync(f); } catch { present = false; }
  if (!present) return { v: 1, asked: false, last: 'me', companies: [] };
  const r = L.readRegular(f, 256 * 1024, false);
  return r && !r.truncated && typeof r.text === 'string' ? L.parseSpaces(r.text) : null;
}
function writeSpaces(sp) {
  const f = spacesFile();
  if (!f) return false;
  return L.writeJsonAtomic(f, JSON.parse(L.spacesJson(sp)), 'spaces');
}
// 작업 공간 하나의 칸 환경. -> { ok:true, env } | { ok:false, reason }. 회사 칸을 못 찾거나 active 가 아니면 ok:false(개인 계정으로 띄우지 않는다)
function envForSpace(space) {
  const sp = readSpaces();
  const home = ROOT ? realOrNull(ROOT) : null;
  if (!home) return space && space !== 'me' ? { ok: false, reason: 'no-root' } : { ok: true, env: {} };
  if (!sp && (!space || space === 'me')) return { ok: true, env: {} }; // spaces.json 을 못 읽으면 개인 칸 그대로
  return L.spaceEnv({ space, spaces: sp, root: companyRoot(), maruHomeReal: home });
}
function listView() {
  const sp = readSpaces();
  return { ok: !!sp, root: companyRoot(), spaces: sp || { v: 1, asked: false, last: 'me', companies: [] } };
}
function mkdirPrivate(d) { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); }
// 회사 등록(로그인 전): 폴더 만들기 + settings.json + state pending. 로그인은 startCompanyLogin 자리
function registerCompany({ name, slug }) {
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
    const others = sp.companies.map((c) => path.join(companyRoot(), c.slug));
    const file = path.join(p.claude, 'settings.json');
    let existing = null;
    try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { existing = null; }
    const merged = L.companySettingsMerge({ existing, claudeDir: p.claude, dataDir: p.data, personalClaude: personalClaudeDir(), personalData: path.join(ROOT, 'data'), others });
    if (!L.writeJsonAtomic(file, merged, 'settings')) throw new Error('settings');
    const cleanName = typeof name === 'string' && name.trim() ? name : s;
    sp.companies.push({ slug: s, name: cleanName, state: 'pending', created: new Date().toISOString() });
    if (!writeSpaces(sp)) throw new Error('spaces');
    return { ok: true, slug: s };
  } catch {
    return { ok: false, reason: 'write-failed' };
  }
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
  return writeSpaces(sp) ? { ok: true } : { ok: false, reason: 'write-failed' };
}
// 회사 로그인 시작(자리만): 로그인 화면은 시안 승인 뒤에 만든다
function startCompanyLogin() { return { ok: false, reason: 'not-implemented' }; }
// `claude auth status` 를 그 회사의 CLAUDE_CONFIG_DIR 로 확인하고, 로그인돼 있으면 state 를 active 로
async function checkCompanyLogin(slug) {
  const sp = readSpaces();
  if (!sp || !L.validCompanySlug(slug)) return { ok: false, reason: 'bad-slug' };
  const c = sp.companies.find((x) => x.slug === slug);
  if (!c) return { ok: false, reason: 'no-company' };
  if (c.state === 'archived') return { ok: false, reason: 'archived' };
  const p = L.spacePaths({ root: companyRoot(), slug, maruHomeReal: (ROOT && realOrNull(ROOT)) || '' });
  if (!p) return { ok: false, reason: 'no-root' };
  const S = sys();
  const bin = await S.resolveClaude();
  if (!bin) return { ok: false, reason: 'no-claude' };
  const r = await S.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: S.childEnv(true, { CLAUDE_CONFIG_DIR: p.claude, MARU_DATA: p.data, MARU_SPACE: 'company/' + slug, MARU_SPACE_NAME: c.name, MARU_SPACE_READS: '' }) });
  const a = L.parseAuthStatus(r.stdout);
  if (!a || a.loggedIn !== true) return { ok: true, loggedIn: a ? false : null };
  if (c.state !== 'active') { c.state = 'active'; if (!writeSpaces(sp)) return { ok: false, reason: 'write-failed' }; }
  return { ok: true, loggedIn: true };
}
function setLastSpace(space) {
  const sp = readSpaces();
  if (!sp || !L.validSpace(space)) return { ok: false };
  if (space !== 'me' && !sp.companies.some((c) => 'company/' + c.slug === space && c.state === 'active')) return { ok: false };
  sp.last = space;
  return { ok: writeSpaces(sp) };
}

// ---- IPC: 렌더러가 보낸 값은 여기서 다시 검사한다 ----
const fromMain = (e) => sys().fromMain(e);
ipcMain.handle('spaces:list', (e) => (fromMain(e) ? listView() : null));
ipcMain.handle('spaces:register', (e, a) => (fromMain(e) && a && typeof a === 'object' && typeof a.name === 'string' && a.name.length <= 80 && (a.slug === undefined || typeof a.slug === 'string') ? registerCompany({ name: a.name, slug: a.slug }) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:cancel', async (e, slug) => (fromMain(e) && typeof slug === 'string' ? cancelCompany(slug) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:check-login', async (e, slug) => (fromMain(e) && typeof slug === 'string' ? checkCompanyLogin(slug) : { ok: false, reason: 'invalid' }));
ipcMain.handle('spaces:set-last', (e, space) => (fromMain(e) && typeof space === 'string' ? setLastSpace(space) : { ok: false }));
