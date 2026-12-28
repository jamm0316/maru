'use strict';
// @MX:NOTE 메인 프로세스 조각: 사용자가 직접 만드는 「프로젝트」. 만들기, 고치기, 폴더 고르기, 프로젝트에서 대화 열기, 대화 넣고 빼기
// @MX:SPEC docs/specs/projects.md
// 렌더러는 키·글·폴더 표(token)만 보낸다. 폴더 경로는 main 이 고르고 검사한다. 기록은 지금 칸의 data 폴더에만 쓴다.
const { ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, { nameOf, memList, memOne, memWrite, memShare, roomSync, noteSessions, create, start, openChat, setChat, detail, list, patch, renameKey, forget, pickFolder });
const ST = require('./state');
const { S, ROOT, PERSIST, SMOKE, TEST_UI, wss, wsOf, wsOrder, PROMPT_DIR, proj } = ST;
const SYS = require('./system');
const WS = require('./workspaces');

const DRAFT_MS = 10 * 60 * 1000;
const CHATS_MAX = 60; // 한 화면에 보이는 대화 줄 수
const cache = new Map(); // 칸 -> { cfg, sess } (이 앱만 쓰는 파일이라 한 번 읽고 들고 있는다. 못 읽었으면 다음에 다시 읽는다)
let draft = null; // 고른 폴더 { token, real, at } 하나뿐
let creating = false;

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const spaceNow = () => require('./spaces').curSpace();
const usable = () => !!ROOT && PERSIST;
const cfgFile = (space) => path.join(ST.dataRootOf(space), 'project-config.json');
const sessFile = (space) => path.join(ST.dataRootOf(space), 'project-sessions.json');
let halted = false; // 되살리기·초기화가 파일을 바꿨다: 앱이 다시 켜질 때까지 옛 기록으로 덮지 않는다
function forget(stop) { cache.clear(); if (stop === true) halted = true; }
function load(space) {
  const c = cache.get(space); if (c && c.cfg.ok && c.sess.ok) return c;
  const n = { cfg: L.pjRead(cfgFile(space)), sess: L.pjSessRead(sessFile(space)) };
  cache.set(space, n); return n;
}
function saveCfg(space, data) {
  const c = load(space); if (!c.cfg.ok || !L.pjSave(cfgFile(space), data)) return false;
  c.cfg = { ok: true, data }; return true;
}
function saveSess(space, data) {
  const c = load(space); if (!c.sess.ok || !L.pjSessSave(sessFile(space), data)) return false;
  c.sess = { ok: true, data }; return true;
}
function nameOf(space, key) { const it = itemOf(space, key); return it ? it.name : ''; }
const itemOf = (space, key) => (L.isProjectKey(key) ? load(space).cfg.data.items[key] || null : null);
const wsSid = (w) => { let s = null; try { s = w.term ? require('./open-past').wsSessionUuid(w) : null; } catch { s = null; } return s || (L.validSessionUuid(w.pendingResume) ? w.pendingResume : null) || (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null); };

// 작업 공간 목록을 저장할 때마다 부른다: 프로젝트에 속한 대화의 id 를 적는다. 소속은 처음 볼 때만 정한다(사용자가 뺀 대화를 되살리지 않는다)
// @MX:ANCHOR [pj-sessions] 프로젝트의 대화를 기록한다
// @MX:SPEC docs/specs/projects.md
const kidOf = (w) => w.origin === 'child' || L.maruEligible(w); // 하위 세션과 마루 총괄은 프로젝트의 대화가 아니다(R6)
function noteSessions() {
  if (!usable() || halted) return;
  const next = new Map();
  for (const w of wsOrder()) {
    if ((!w.project && !w.pjOut) || w.fx || kidOf(w)) continue;
    const sid = wsSid(w); if (!sid) continue;
    const space = w.space || 'me'; if (w.project && !itemOf(space, w.project)) continue;
    const c = load(space); if (!c.sess.ok) continue;
    const rec = w.term ? ST.readAgentState(w) : null;
    const at = Math.max(rec && Number.isFinite(rec.atMs) ? Math.floor(rec.atMs) : 0, w.claudeSidAt || 0) || Date.now();
    const cur = next.get(space) || c.sess.data;
    const row = L.pjSessPut(cur, { sid, key: w.project || '', cwd: w.cwd, title: w.title, at }, true);
    if (row !== cur) next.set(space, row);
  }
  for (const [space, data] of next) saveSess(space, data);
}

function usedTags() {
  const out = new Set(); const sp = require('./spaces');
  const dirs = [path.join(ROOT, 'data')]; try { for (const c of sp.companyDataDirs()) dirs.push(c.data); } catch { /* 회사 목록을 못 읽으면 개인만 */ }
  for (const d of dirs) {
    const r = ST.readHead(path.join(d, 'projects.txt'), L.PROJ_REG_MAX_BYTES);
    if (r) for (const p of L.parseProjectRegistry(r.text)) out.add(p.key.split('/')[0]);
    for (const k of Object.keys(L.pjRead(path.join(d, 'project-config.json')).data.items)) out.add(k.split('/')[0]);
  }
  for (const e of (proj.raw && proj.raw.entries) || []) if (e.tag) out.add(e.tag);
  for (const t of S.cache.todos || []) if (t.tag) out.add(t.tag);
  return out;
}
// 고를 수 없는 폴더: 마루 폴더와 그 안(총괄 규칙이 실린다), 그 윗길과 홈·디스크 뿌리(믿는 폴더가 너무 넓어진다)
function folderReason(real) {
  if (!real) return 'dir';
  let home = os.homedir(); try { home = fs.realpathSync(home); } catch { /* 그대로 */ }
  if (real === home || real === '/' || L.pathInside(home, real)) return 'wide'; // 쓸 수 없는 뿌리 폴더도 「너무 넓다」로 알린다
  if (!WS.dirOk(real)) return 'dir';
  let root = null; try { root = fs.realpathSync(ROOT); } catch { root = null; }
  if (root && (real === root || L.pathInside(real, root) || L.pathInside(root, real))) return 'maru';
  return null;
}
async function pickFolder() {
  if (S.picking || S.closing || S.quitAsking) return { ok: false, reason: 'busy' };
  S.picking = true;
  try {
    const opts = { title: WS.tr('pj.pick.title'), buttonLabel: WS.tr('dlg.pick.ok'), defaultPath: os.homedir(), properties: ['openDirectory', 'createDirectory'] };
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    let real = null; try { real = fs.realpathSync(r.filePaths[0]); } catch { real = null; }
    const bad = folderReason(real); if (bad) return { ok: false, reason: bad };
    draft = { token: crypto.randomBytes(16).toString('hex'), real, at: Date.now() };
    return { ok: true, token: draft.token, display: L.shortenPath(real, os.homedir(), 48), name: path.basename(real) };
  } finally { S.picking = false; }
}
// 표 -> { ok, dir }. 표가 없으면(null) 폴더 없음
function draftDir(token) {
  if (token === null || token === undefined || token === '') return { ok: true, dir: null };
  if (!draft || token !== draft.token || Date.now() - draft.at > DRAFT_MS) return { ok: false, reason: 'expired' };
  const bad = folderReason(draft.real); return bad ? { ok: false, reason: bad } : { ok: true, dir: draft.real };
}

// 만들기: 새 태그로 등록(`maru project add`)하고 설정을 적는다. 등록 대기(5)도 성공으로 본다: 회고가 끝나면 합쳐진다
// @MX:ANCHOR [pj-create] 프로젝트를 만든다
// @MX:SPEC docs/specs/projects.md
async function create(o, sp) { // sp: 칸을 정해 부른다(폰). 없으면 지금 맥에서 보는 칸
  if (!usable() || !isObj(o)) return { ok: false, reason: 'invalid' };
  if (creating) return { ok: false, reason: 'busy' };
  const name = L.cleanProjectTitle(o.name); if (!name) return { ok: false, reason: 'name' };
  const rules = L.pjCleanRules(typeof o.rules === 'string' ? o.rules : ''); if (rules === null) return { ok: false, reason: 'rules' };
  const desc = L.pjCleanDesc(typeof o.desc === 'string' ? o.desc : ''); if (desc === null) return { ok: false, reason: 'desc' };
  const f = draftDir(o.token); if (!f.ok) return f;
  const space = sp || spaceNow(); const c = load(space);
  if (!c.cfg.ok) return { ok: false, reason: 'read' };
  if (Object.keys(c.cfg.data.items).length >= L.PJ_MAX) return { ok: false, reason: 'max' };
  if (Object.values(c.cfg.data.items).some((x) => x.name === name && !x.archived)) return { ok: false, reason: 'same' };
  const key = L.pjKeyFor(name, usedTags()); const bin = path.join(ROOT, 'bin', 'maru');
  const env = require('./spaces').envForSpace(space);
  if (!key || !env.ok || !SYS.isFileSafe(bin)) return { ok: false, reason: 'register' };
  const [tag, slug] = key.split('/'); creating = true;
  try {
    if (space === 'me') { try { fs.mkdirSync(path.join(ROOT, 'data', 'state'), { recursive: true }); } catch { /* 아래에서 실패로 드러난다 */ } L.noteAskKept(path.join(ROOT, 'data', 'state', 'space-answered.txt'), tag, Date.now()); } // 「이 일은 어디 소속인가요?」를 묻지 않게: 만든 칸이 답이다
    const r = await SYS.exec(bin, ['project', 'add', tag, slug, name], { timeout: 30000, closeStdin: true, env: SYS.childEnv(false, env.env) });
    if (r.code !== 0 && r.code !== 5) return { ok: false, reason: 'register' };
    const cur = load(space).cfg.data; const now = Date.now(); // 등록을 기다리는 동안 다른 프로젝트를 고쳤을 수 있다
    const pins = Object.values(cur.items).filter((x) => x.pin && !x.archived).length; // 새 프로젝트는 띠에 자리가 있으면(5개까지) 고정한다
    const it = { name, made: now, usedAt: now, ...(pins < 5 ? { pin: true } : {}), ...(desc ? { desc } : {}), ...(rules ? { rules } : {}), ...(f.dir ? { dir: f.dir } : {}) };
    if (!saveCfg(space, { v: 1, items: { ...cur.items, [key]: it } })) return { ok: false, reason: 'save' };
    if (f.dir) draft = null; changed(); ST.refresh();
    return { ok: true, key };
  } finally { creating = false; }
}
const changed = () => WS.sendToRenderer('pj:changed');

function patch(key, p) {
  const space = spaceNow(); if (!usable() || !isObj(p)) return { ok: false, reason: 'invalid' };
  const c = load(space); if (!c.cfg.ok) return { ok: false, reason: 'read' };
  const q = {}; for (const k of ['name', 'desc', 'rules', 'pin', 'archived']) if (hasOwn(p, k)) q[k] = p[k];
  if (hasOwn(p, 'token')) { const f = draftDir(p.token); if (!f.ok) return f; q.dir = f.dir; }
  const r = L.pjPatch(c.cfg.data, key, q); if (!r.ok) return r;
  if (!saveCfg(space, r.data)) return { ok: false, reason: 'save' };
  if (hasOwn(q, 'dir')) draft = null;
  changed(); return { ok: true };
}

// 마루가 말로 시켜 이름을 바꾼다(rename.md). space: 요청한 마루의 칸(지금 화면이 보는 칸이 아니다). 일감 이름은 주인 칸의 project-state.json, 직접 만든 프로젝트면 project-config.json 의 이름도 함께
// @MX:ANCHOR [pj-rename-key] 태그/슬러그로 일감과 프로젝트의 이름을 바꾼다
// @MX:SPEC docs/specs/projects.md
function renameKey(space, key, title) {
  if (!usable() || ST.FAKE_PROJ) return { ok: false, reason: 'save' };
  const t = L.cleanProjectTitle(title); if (!t) return { ok: false, reason: 'title' };
  const parts = ST.viewSources(space).map((s) => { const r = ST.readHead(path.join(s.data, 'projects.txt'), L.PROJ_REG_MAX_BYTES); return { space: s.space, data: s.data, registry: r ? L.parseProjectRegistry(r.text, r.truncated) : [] }; });
  const inReg = parts.some((p) => p.registry.some((r) => r.key === key));
  const owner = inReg ? L.projectOwnerMap(parts).get(key) : (parts.find((p) => itemOf(p.space, key)) || {}).space; // 등록을 기다리는 프로젝트는 설정에만 있다
  const src = parts.find((p) => p.space === owner); if (!src) return { ok: false, reason: 'gone' };
  const file = path.join(src.data, 'project-state.json'); const st = L.readProjectStateFile(file);
  if (st.status === 'error' || st.status === 'corrupt') return { ok: false, reason: 'save' }; // 못 읽은 파일 위에 쓰지 않는다
  if (st.data[key] && st.data[key].mergedInto) return { ok: false, reason: 'gone' }; // 합쳐진 일감은 목록에 없다
  const next = L.stateWithTitle(st.data, key, t);
  if (!next || !L.projectStateFits(next)) return { ok: false, reason: 'save' };
  if (!load(owner).cfg.ok) return { ok: false, reason: 'save' }; // 설정을 못 읽으면 직접 만든 프로젝트인지 알 수 없다
  const old = itemOf(owner, key);
  const cfg = old ? L.pjPatch(load(owner).cfg.data, key, { name: t }) : null;
  if (cfg && (!cfg.ok || !saveCfg(owner, cfg.data))) return { ok: false, reason: 'save' };
  if (!L.saveProjectState(file, next)) { if (cfg) saveCfg(owner, L.pjPatch(load(owner).cfg.data, key, { name: old.name }).data); return { ok: false, reason: 'save' }; }
  ST.loadProjState(); ST.recomputeProjects(); changed(); ST.refresh();
  return { ok: true, title: t };
}

// 대화를 여는 폴더: 고른 폴더, 없으면 이 칸 data 의 project-files/<태그>/<슬러그>(래퍼가 총괄의 CLAUDE.md 를 뺀다)
function folderOf(space, key, it) {
  if (it.dir) { let real = null; try { real = fs.realpathSync(it.dir); } catch { real = null; } const bad = folderReason(real); return bad ? { ok: false, reason: 'dir' } : { ok: true, dir: real }; }
  const d = path.join(ST.dataRootOf(space), 'project-files', ...key.split('/'));
  try { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return fs.lstatSync(d).isDirectory() ? { ok: true, dir: fs.realpathSync(d) } : { ok: false, reason: 'dir' }; } catch { return { ok: false, reason: 'dir' }; }
}
function ready() {
  if (!usable() || SMOKE || TEST_UI) return 'invalid';
  if (S.closing || S.quitAsking || S.restarting || S.picking) return 'busy';
  if (wss.size >= L.WS_MAX) return 'max';
  return !WS.claudeFound() || !ST.claudeWrapper() ? 'not-ready' : null;
}
function show(w, trust) { S.activeId = w.id; WS.wsChanged(true); if (trust) watchTrust(w); }
// 새 대화: 프로젝트 폴더에 작업 공간을 열고 첫 글을 바로 보낸다(하위 세션과 같은 전달 파일 길, 머리말 없음). 빈 글이면 빈 대화를 연다
// @MX:ANCHOR [pj-start] 프로젝트에서 새 대화를 연다
// @MX:SPEC docs/specs/projects.md
function start(key, text, sp) {
  const space = sp || spaceNow(); const it = itemOf(space, key); if (!it) return { ok: false, reason: 'gone' };
  const no = ready(); if (no) return { ok: false, reason: no };
  const f = folderOf(space, key, it); if (!f.ok) return f;
  const t = L.cleanPromptText(typeof text === 'string' ? text : ''); let file = null;
  if (Buffer.byteLength(t, 'utf8') > L.PROMPT_FILE_MAX) return { ok: false, reason: 'long' }; // 자르지 않고 알린다
  if (t) { file = L.writeChildPromptFile({ dir: PROMPT_DIR(space), text: t, rand: () => crypto.randomBytes(8).toString('hex'), fsx: fs, uid: process.getuid() }); if (!file) return { ok: false, reason: 'save' }; }
  const w = WS.addWorkspace(f.dir, L.pjChatTitle(t) || it.name, null, false, { space, project: key });
  w.expectClaude = true; w.autoStart = true; w.childPromptFile = file; w.childBrief = t || null;
  used(space, key); show(w, true); return { ok: true, id: w.id };
}
function used(space, key) { const r = L.pjPatch(load(space).cfg.data, key, { usedAt: Date.now() }); if (r.ok) saveCfg(space, r.data); }
// 이 폴더를 믿는다고 만들 때 정했다(사용자 결정 2026-12-26): 처음 여는 폴더의 신뢰 질문에 앱이 「예」를 고른다(child R34b 와 같은 길). 첫 훅 기록이 보이거나 90초가 지나면 그만 본다
function watchTrust(w) {
  w.pjTrust = true; const t0 = Date.now();
  const tick = async () => {
    if (!wss.has(w.id) || Date.now() - t0 > 90000 || (w.term && ST.readAgentState(w) !== null)) { w.pjTrust = false; return; }
    try { if (w.term) { const snap = await require('./read-send').readSnapOf(w); if (snap) await require('./children').trustAuto(w, snap); } } catch { /* 다음 차례에 */ }
    setTimeout(tick, 1500);
  };
  setTimeout(tick, 1500);
}
// 지난 대화 열기: 열려 있으면 그 작업 공간으로, 아니면 원래 대화를 이어 연다
async function openChat(key, sid, sp, sure) { // sp 가 있으면(폰) 맥 확인 창 대신 'live' 로 답해 폰이 묻는다
  const space = sp || spaceNow(); const it = itemOf(space, key); const PAST = require('./open-past');
  const row = L.validSessionUuid(sid) ? load(space).sess.data.rows.find((r) => r.sid === sid && r.key === key) : null;
  if (!it || !row) return { ok: false, reason: 'gone' };
  const hit = wsOrder().find((w) => !w.fx && wsSid(w) === sid); if (hit) { WS.activate(hit.id); return { ok: true, id: hit.id }; }
  const no = ready(); if (no) return { ok: false, reason: no };
  const dec = L.decideTodoOpen({ sid, cwd: row.cwd }, PAST.pastCtx(true, space));
  if (dec.action === 'switch' && wsOf(dec.wsId)) { WS.activate(dec.wsId); return { ok: true, id: dec.wsId }; }
  if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-folder' ? 'dir' : 'no-transcript' };
  if (sp && dec.recent && dec.lastMs - row.at > 60000 && sure !== true) return { ok: false, reason: 'live' };
  if (!sp && dec.recent && dec.lastMs - row.at > 60000 && !(await require('./inbox-setup').confirmBox(WS.tr('dlg.resumeLive.title'), WS.tr('dlg.resumeLive.detail'), WS.tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' }; // 앱이 모르는 사이 방금 쓰였다: 다른 곳에서 열려 있을 수 있다
  const again = wsOrder().find((w) => !w.fx && wsSid(w) === sid); if (again) { WS.activate(again.id); return { ok: true, id: again.id }; }
  const w = WS.addWorkspace(dec.cwd || row.cwd, row.title || it.name, null, false, { space, project: key });
  w.pendingResume = sid; w.claudeSid = sid; w.claudeSidAt = Date.now(); w.startNote = 'resumed'; w.autoStart = true;
  const f = folderOf(space, key, it); let real = null; try { real = fs.realpathSync(w.cwd); } catch { real = null; }
  used(space, key); show(w, f.ok && real === f.dir); return { ok: true, id: w.id };
}
// 대화를 프로젝트에 넣거나(key) 뺀다(''). 열린 대화면 다음 글부터 지침이 바뀐다(훅이 project-sessions.json 을 먼저 본다)
function setChat(sid, key) {
  const space = spaceNow(); const c = load(space);
  if (!usable() || !L.validSessionUuid(sid) || (key !== '' && !itemOf(space, key))) return { ok: false, reason: 'invalid' };
  if (!c.sess.ok) return { ok: false, reason: 'read' };
  const w = wsOrder().find((x) => !x.fx && (x.space || 'me') === space && wsSid(x) === sid); const old = c.sess.data.rows.find((r) => r.sid === sid);
  if (!w && !old) return { ok: false, reason: 'gone' };
  if (w && kidOf(w)) return { ok: false, reason: 'kind' }; // 마루 총괄과 하위 세션은 옮기지 않는다
  const next = L.pjSessPut(c.sess.data, { sid, key, cwd: w ? w.cwd : old.cwd, title: w ? w.title : old.title, at: old ? old.at : Date.now() }, false);
  if (next !== c.sess.data && !saveSess(space, next)) return { ok: false, reason: 'save' };
  if (w) { w.project = key || null; w.pjOut = !key; WS.wsChanged(true); }
  changed(); return { ok: true };
}

const uxOf = (w) => ((w.ask || w.sask) && w.id !== S.activeId ? 'waiting' : WS.derivedState(w, ST.wsState(w)));
function list(sp) {
  const space = sp || spaceNow(); const c = load(space); const counts = {};
  for (const w of wsOrder()) {
    if (!w.project || w.fx || kidOf(w) || (w.space || 'me') !== space || w.done === true) continue;
    const n = counts[w.project] || (counts[w.project] = { wait: 0, busy: 0 }); const u = uxOf(w);
    if (u === 'waiting') n.wait++; else if (u === 'busy') n.busy++;
  }
  return { ok: c.cfg.ok, list: L.pjList(c.cfg.data, counts) };
}
// 이 프로젝트에 넣을 수 있는 대화: 열려 있는 보통 대화(마루 총괄·하위 세션은 빼고)와 전에 뺀 대화
function othersOf(space, key) {
  const out = new Map();
  for (const w of wsOrder()) { if (w.fx || w.done === true || (w.space || 'me') !== space || w.project === key || kidOf(w)) continue; const sid = wsSid(w); if (sid) out.set(sid, { sid, title: w.title, at: Math.max(w.lastOutputAt || 0, w.claudeSidAt || 0) }); }
  for (const r of load(space).sess.data.rows) if (r.key === '' && !out.has(r.sid) && !wsOrder().some((w) => !w.fx && wsSid(w) === r.sid)) out.set(r.sid, { sid: r.sid, title: r.title || r.cwd.split('/').pop(), at: r.at });
  return [...out.values()].sort((a, b) => b.at - a.at).slice(0, CHATS_MAX);
}
function detail(key, sp) {
  const space = sp || spaceNow(); const it = itemOf(space, key); if (!it) return { ok: false, reason: 'gone' };
  const open = new Map(); for (const w of wsOrder()) { if (w.fx || kidOf(w) || (w.space || 'me') !== space || w.project !== key) continue; const sid = wsSid(w); open.set(sid || 'ws:' + w.id, w); }
  const chats = []; const ctx = require('./open-past').pastCtx(true, space);
  for (const [sid, w] of open) { const u = uxOf(w); chats.push({ id: w.id, sid: sid.startsWith('ws:') ? null : sid, title: w.title, at: Math.max(w.lastOutputAt || 0, w.claudeSidAt || 0, 0), open: true, state: u === 'waiting' ? 'wait' : u === 'busy' ? 'busy' : '' }); }
  const rows = load(space).sess.data.rows.filter((r) => r.key === key && !open.has(r.sid)).sort((a, b) => b.at - a.at);
  for (const r of rows) { // 대화 기록이 남아 있는 것만(첫 글을 보내기 전에 닫은 대화는 기록이 없다)
    if (chats.length >= CHATS_MAX) break;
    const dec = L.decideTodoOpen({ sid: r.sid, cwd: r.cwd }, ctx); if (dec.action === 'new' && dec.reason !== 'no-folder') continue;
    chats.push({ id: null, sid: r.sid, title: r.title || it.name, at: dec.lastMs || r.at, open: false, state: '' });
  }
  chats.sort((a, b) => b.at - a.at);
  const f = it.dir ? { shown: L.shortenPath(it.dir, os.homedir(), 60), ok: WS.dirOk(it.dir) } : null;
  return { ok: true, key, name: it.name, desc: it.desc || '', rules: it.rules || '', pin: it.pin === true, archived: it.archived === true, made: it.made, folder: f, chats, others: othersOf(space, key) };
}

// ---- 메모리: 이 프로젝트의 기억을 보이고, 사용자가 고치거나 지운 것을 scripts/mem-edit.sh 로 쓴다 ----
// 「전체 메모리 사용」을 끈 프로젝트의 기억은 <data>/rooms/<열쇠 해시>/memory 에 따로 있다(project-memory)
const roomOf = (space, key) => { const it = itemOf(space, key); return it && it.room === true ? path.join(ST.dataRootOf(space), 'rooms', L.pjRoomId(key), 'memory') : null; };
const memDir = (space, key) => roomOf(space, key) || require('./inbox-setup').memDirOfScope(space);
function roomEnv(space, key) { const r = roomOf(space, key); return r ? { MEM: r, MARU_ROOM: key, MARU_PROJECT: key, MARU_BASE_MEM: require('./inbox-setup').memDirOfScope(space) || r, TXN_HOME: path.dirname(r) } : {}; }
function memRead(space, key, slug) {
  const md = memDir(space, key); if (!md || typeof slug !== 'string' || !L.MEM_FILE_RE.test(slug + '.md')) return null;
  try {
    const p = path.join(md, slug + '.md'); const st = fs.lstatSync(p); if (!st.isFile() || st.nlink !== 1) return null;
    const r = L.readRegular(p, L.MEMV_FILE_MAX_BYTES, false); if (!r || r.truncated) return null;
    const m = L.pjMemOf(r.text, slug, st.mtimeMs, key, S.lang, roomOf(space, key) !== null); return m ? { ...m, hash: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') } : null;
  } catch { return null; }
}
function memList(key) {
  const space = spaceNow(); if (!itemOf(space, key)) return { ok: false, reason: 'gone' };
  const md = memDir(space, key); const share = roomOf(space, key) === null; if (!md) return { ok: false, reason: 'mem' };
  let names = []; try { names = fs.readdirSync(md); } catch (e) { return e && e.code === 'ENOENT' ? { ok: true, share, items: [] } : { ok: false, reason: 'mem' }; }
  const items = L.memFileNames(names).slice(0, L.MEMV_FILES_MAX).map((n) => memRead(space, key, n.slice(0, -3))).filter((m) => m && !m.dead);
  return { ok: true, share, items: items.sort((a, b) => b.at - a.at).map((m) => ({ slug: m.slug, title: m.title, desc: m.desc, at: m.at })) };
}
function memOne(key, slug) {
  const space = spaceNow(); const m = itemOf(space, key) ? memRead(space, key, slug) : null;
  return m && !m.dead ? { ok: true, slug, title: m.title, desc: m.desc, body: m.body, hash: m.hash } : { ok: false, reason: 'memgone' };
}
// mode: set(글 저장) · drop(지우기) · undo(직전 것 되돌리기). 모델을 부르지 않는다
// @MX:ANCHOR [pj-mem-write] 메모리 창에서 고친 것을 기억 파일에 쓴다
// @MX:SPEC docs/specs/projects.md
async function memWrite(key, mode, slug, o) {
  const space = spaceNow(); if (!usable() || !['set', 'drop', 'undo'].includes(mode) || !isObj(o)) return { ok: false, reason: 'invalid' };
  const m = itemOf(space, key) ? memRead(space, key, slug) : null; if (!m) return { ok: false, reason: 'memgone' };
  const q = { hash: String(o.hash || '') };
  if (mode === 'set') {
    if (typeof o.body !== 'string' || !o.body.trim() || o.body.length > L.PJ_MEM_BODY_MAX) return { ok: false, reason: 'membody' };
    q.body = o.body; const d = typeof o.desc === 'string' ? o.desc.trim() : ''; if (!d || [...d].length > L.PJ_MEM_DESC_MAX) return { ok: false, reason: 'memdesc' };
    if (d !== m.desc) q.desc = d; // 바뀌지 않은 설명은 보내지 않는다(언어별 설명과 색인 줄을 그대로 둔다)
  }
  const r = await require('./inbox-setup').memDirect(space, mode, slug, mode === 'undo' ? '' : JSON.stringify(q), roomEnv(space, key));
  if (r.code === 0) return { ok: true };
  return { ok: false, reason: r.code === 4 ? 'memchanged' : r.code === 6 ? 'memsecret' : r.code === 12 ? 'membusy' : 'mem' };
}

// 「전체 메모리 사용」. 설정을 먼저 바꾸고(그때부터 새 글과 회고가 새 자리를 쓴다) 쌓인 것을 옮긴다. 못 옮기면 설정을 되돌린다
// @MX:ANCHOR [pj-mem-share] 프로젝트의 메모리를 다른 대화와 함께 쓸지 바꾼다
// @MX:SPEC docs/specs/project-memory.md
let sharing = false;
// 옮기다 꺼졌거나 옛 백업을 되살려 설정과 자리가 어긋났으면 설정에 맞춘다. 앱이 켜질 때 칸마다 한 번, 시간 초과 뒤에 한 번
function roomSync(space) { return require('./inbox-setup').memRoom(space, 'sync').catch(() => null); }
async function memShare(key, on) {
  const space = spaceNow(); if (!usable() || typeof on !== 'boolean') return { ok: false, reason: 'invalid' };
  const it = itemOf(space, key); if (!it) return { ok: false, reason: 'gone' };
  if ((it.room !== true) === on) return { ok: true, share: on };
  if (sharing) return { ok: false, reason: 'membusy' };
  sharing = true;
  const put = (room) => { const r = L.pjPatch(load(space).cfg.data, key, { room }); return r.ok && saveCfg(space, r.data); };
  try {
    if (!put(!on)) return { ok: false, reason: 'save' };
    const r = await require('./inbox-setup').memRoom(space, on ? 'on' : 'off', key);
    if (r.code !== 0) { put(on); if (r.code < 0) roomSync(space); return { ok: false, reason: r.code === 12 ? 'membusy' : r.code === 5 ? (on ? 'memfull' : 'memmany') : 'mem' }; }
    changed(); return { ok: true, share: on };
  } finally { sharing = false; }
}

const guard = (fn) => async (e, ...a) => { if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' }; try { return await fn(...a); } catch { return { ok: false, reason: 'invalid' }; } };
ipcMain.handle('pj:list', guard(() => list()));
ipcMain.handle('pj:detail', guard((key) => detail(key)));
ipcMain.handle('pj:pick', guard(() => (usable() ? pickFolder() : { ok: false, reason: 'invalid' })));
ipcMain.handle('pj:create', guard((o) => create(o)));
ipcMain.handle('pj:patch', guard(patch));
ipcMain.handle('pj:start', guard((key, text) => start(key, text)));
ipcMain.handle('pj:open', guard((key, sid) => openChat(key, sid)));
ipcMain.handle('pj:chat', guard(setChat));
ipcMain.handle('pj:mems', guard(memList));
ipcMain.handle('pj:mem', guard(memOne));
ipcMain.handle('pj:mem-write', guard(memWrite));
ipcMain.handle('pj:mem-share', guard(memShare));
