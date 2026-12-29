'use strict';
// @MX:NOTE 메인 프로세스 조각: 하위 세션 요청 파일, 동의 창, 사용자가 직접 여는 하위 세션. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { app, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, {
  loadChildStores, setApproved, dirsOf, setDirs, approvalReal, dirIdOf, dirRealOfId, setChildNote, finishConsent, prefillChild, subParent, refreshReports, startChildChannel, startWaiting, trustAuto, kidLogForm, kidLogDrop, handleChildRequest
});
const ST = require('./state');
const { S, ROOT, TEST_UI, PERSIST, wss, wsOf, reportSum, wsOrder, STATE_DIR, PROMPT_DIR, REQUEST_DIR, readHead, fakeSquads } = ST;
const WS = require('./workspaces');
const SYS = require('./system');
const TUI = require('./session-tui');
const OPEN = require('./open-past');
const ASK = require('./ask');
const READ = require('./read-send');

// ---- 하위 세션: 마루가 요청 파일로 다른 폴더의 세션을 연다 ----
// 요청 폴더·프롬프트 폴더·보고 폴더는 <루트>/data/state/app 아래. 인증(mac)·판정·예산·동의·전달 파일은 lib.js 의 순수 함수가 맡고, 여기서는 연결과 상태만 가진다.
// "묻지 않는 폴더"와 예산은 저장소 밖(앱 사용자 데이터 폴더)에 둔다: 저장소 안 파일로는 신뢰를 만들 수 없다.
const budgetFile = () => path.join(app.getPath('userData'), 'child-budget.json');
let budget = { list: [] };
const approvedFile = () => path.join(app.getPath('userData'), 'child-approved.json'); // 연 적 있는 폴더(예산 파일과 같은 폴더, 앱 소유)
let childStoresLoaded = false; // 앱 소유 파일을 읽은 뒤에만 setApproved 가 파일에 쓴다(읽지 않은 빈 값으로 덮어쓰지 않는다)
function loadChildStores() {
  childStoresLoaded = true;
  const b =L.readBudgetFile(budgetFile()); if (b.status === 'corrupt' && PERSIST) L.backupCorruptFile(budgetFile());
  budget = { list: b.list };
  const a = L.readApprovedFile(approvedFile());
  S.approved = { auto: a.auto, anyDir: a.anyDir, autoWake: a.autoWake, autoDone: a.autoDone, noticed: a.noticed, list: a.list }; // 깨졌으면 auto 꺼짐·빈 목록
  if (a.status === 'corrupt' && PERSIST) { L.backupCorruptFile(approvedFile()); L.saveApprovedFile(approvedFile(), S.approved); } // 손상 파일을 치운 뒤 "꺼짐" 을 새 파일로 남긴다(그대로 두면 다음 실행에서 파일이 없어 켜짐이 된다)
}
function setBudget(list) { budget = { list }; if (PERSIST) L.saveBudgetFile(budgetFile(), list); }
function setApproved(next) { S.approved = { ...S.approved, ...next }; if (PERSIST && childStoresLoaded) L.saveApprovedFile(approvedFile(), S.approved); }
const statId = (p) => { const s = fs.statSync(p, { bigint: true }); return { dev: String(s.dev), ino: String(s.ino) }; }; // 순수 함수에 주입하는 stat(dev·ino 문자열). 못 하면 던진다
function rootIdNow() { try { return ROOT ? statId(fs.realpathSync.native(ROOT)) : null; } catch { return null; } } // 저장소 루트의 dev·ino. 못 구하면 null(판정은 "저장소 아래" 쪽)
// 폴더가 마루 저장소 루트이거나 그 아래인가: 경로 문자열과 dev·ino 둘 다 본다(같은 폴더의 다른 표기도 잡는다)
const inMaruTree = (real) => !!ROOT && (L.isMaruRootTree(real, rootKey()) || L.isUnderMaruRootById(real, rootIdNow(), statId));
// 목록의 열쇠: fs.realpathSync.native 를 NFC 로 정규화한 실제 경로(틀리면 null)
function approvalReal(cwd) {
  try { const r = fs.realpathSync.native(cwd).normalize('NFC'); return L.validAbsDir(r) ? r : null; } catch { return null; }
}
// 연 적 있는 폴더 목록은 칸마다 따로다. 개인 칸은 앱 소유 파일(child-approved.json)의 list, 회사 칸은 같은 앱 소유 폴더의 child-dirs-<회사>.json(회사 data 는 회사 세션이 쓸 수 있어 믿지 않는다).
// 회사 칸에서는 개인 목록이 보이지도 쓰이지도 않고, 개인 칸에서 연 폴더가 회사 칸의 확인을 건너뛰게 하지도 않는다
const coDirLists = new Map(); // 회사 칸 -> list
const coDirsFile = (space) => path.join(app.getPath('userData'), `child-dirs-${space.slice(8)}.json`); // 앱 소유(회사 세션이 쓸 수 있는 회사 data 에 두지 않는다)
function dirsOf(space) {
  if (!space || space === 'me' || !L.validSpace(space)) return S.approved.list;
  if (!coDirLists.has(space)) { const a = PERSIST && ROOT ? L.readApprovedFile(coDirsFile(space)) : null; coDirLists.set(space, a && a.status === 'ok' ? a.list : []); }
  return coDirLists.get(space);
}
function setDirs(space, list) {
  if (!space || space === 'me' || !L.validSpace(space)) { setApproved({ list }); return; }
  coDirLists.set(space, list);
  if (PERSIST && ROOT) { try { fs.mkdirSync(path.dirname(coDirsFile(space)), { recursive: true, mode: 0o700 }); } catch { /* 아래 저장이 실패로 끝난다 */ } L.saveApprovedFile(coDirsFile(space), { auto: true, list }); }
}
function approveDir(real, stamp, space) { // real 은 main 이 직접 구한 NFC 실제 경로, stamp 는 확인 전에 구한 { dev, ino, cfg }, space 는 연 작업 공간의 칸
  if (!stamp || inMaruTree(real)) return; // 마루 저장소 루트와 그 아래는 목록에 더하지 않는다(어차피 늘 확인한다)
  setDirs(space, L.approvedAdd(dirsOf(space), { real, dev: stamp.dev, ino: stamp.ino, cfg: stamp.cfg }, Date.now()));
}
const dirIds = new Map(); // 실제 경로 -> 렌더러에 보이는 임의 문자열(순번이 아니다). 빼기는 이 문자열로만 요청한다
function dirIdOf(real) { let id = dirIds.get(real); if (!id) { id = crypto.randomBytes(8).toString('hex'); dirIds.set(real, id); } return id; }
function dirRealOfId(id, space) { if (typeof id !== 'string') return null; for (const x of dirsOf(space)) if (dirIdOf(x.real) === id) return x.real; return null; }
const monoMs = () => Number(process.hrtime.bigint() / 1000000n); // 단조 시계: 벽시계를 되돌려도 분당 한도가 풀리지 않는다
const totalChildren = () => [...wss.values()].filter((w) => w.parentId).length; // 앱 전체(부모가 둘이어도 합쳐서)
const maruCandidate = (w) => !!w.term && L.maruEligible(w);
const reqHandled = new Set();
let logSt = null;
function childLog(kind, reason, name) { // 1분에 20줄까지(넘는 것은 세어 두었다가 다음 창에서 한 줄로 요약)
  if (!ROOT || !PERSIST) return;
  const g = L.logGate(logSt, Date.now()); logSt = g.st;
  if (g.summary > 0) L.appendSyncLog(ROOT, 'child suppressed ' + g.summary);
  if (g.action === 'log') L.appendSyncLog(ROOT, 'child ' + L.childLogLine(kind, reason, name));
}
function setChildNote(w, note) { if (w) { w.childNote = { ...note, at: Date.now() }; WS.wsChanged(false); } }
// 거절: 항상 기록(한 줄). 알림은 mac 인증을 통과한 요청의 마루 작업 공간에만, 작업 공간마다 10초에 한 번
function refuseChild(reason, name, authedWsId) {
  childLog('refused', reason, name);
  const w = authedWsId ? wsOf(authedWsId) : null;
  if (!w || !L.maruEligible(w) || !L.noticeOk(w.lastNoticeAt, Date.now())) return;
  w.lastNoticeAt = Date.now();
  setChildNote(w, { kind: 'refused', reason: L.childReasonCode(reason) });
}
const wsFacts = () => wsOrder().map((w) => ({ id: w.id, sessionId: w.sessionId, hasTerm: !!w.term, proc: OPEN.termProc(w), isRoot: w.isRoot === true, parentId: w.parentId, origin: w.origin, key: w.reqKey || null }));
// 요청한 총괄의 칸(space)의 프로젝트 목록. 회사 칸 총괄은 회사 data/projects.txt 에 등록하므로 개인 목록만 보면 --project 가 늘 project-unknown 으로 거절된다(2026-12-21)
// 개인 칸 총괄은 회사 소속 프로젝트도 쓸 수 있다: 셸이 회사 목록까지 보고 요청을 보낸다(2026-12-25)
function registryKeys(space) {
  if (!ROOT) return new Set();
  const read = (dir) => { const reg = readHead(path.join(dir, 'projects.txt'), L.PROJ_REG_MAX_BYTES); return reg ? L.parseProjectRegistry(reg.text, reg.truncated) : []; };
  const own = space || 'me';
  const parts = [{ space: own, registry: read(ST.dataRootOf(space)) }];
  if (own === 'me') for (const cd of require('./spaces').companyDataDirs()) parts.push({ space: cd.space, registry: read(cd.data) });
  return L.openProjectKeys(parts, own);
}
function realDir(cwd) {
  try { const real = fs.realpathSync(cwd); return L.workspaceDirOk(fs.statSync(real), process.getuid()) ? real : null; } catch { return null; }
}
const windowReady = () => L.childWindowReady({ destroyed: !S.win || S.win.isDestroyed(), visible: !!S.win && !S.win.isDestroyed() && S.win.isVisible(), minimized: !!S.win && !S.win.isDestroyed() && S.win.isMinimized() });

// ---- 동의 창: main 이 상태를 가지고 renderer 는 보여 주기만 한다. 답은 한 번만 쓰는 토큰이 붙은 IPC 로만 온다 ----
const CONSENT_MS = 5 * 60 * 1000;
S.fakeConsent = !app.isPackaged && TEST_UI === 'hierarchy' && ['1', '2', '3'].includes(process.env.MARU_APP_CONSENT); // 시험 전용. '2' 는 요청한 팀이 설치돼 있지 않은 경우, '3' 은 설치된 팀이 하나도 없는 경우
function askConsent(view) {
  return new Promise((resolve) => {
    const c = { view, pending: { token: view.token, expiresAt: Date.now() + CONSENT_MS, used: false }, resolve, timer: null };
    c.timer = setTimeout(() => finishConsent(c, 'cancel'), CONSENT_MS);
    S.consent = c; WS.wsChanged(false); // 렌더러가 ws:get 으로 창을 띄운다
  });
}
function finishConsent(c, answer, squad) {
  if (!c || S.consent !== c) return;
  clearTimeout(c.timer); c.pending.used = true; S.consent = null; WS.wsChanged(false);
  c.resolve({ answer, squad: answer === 'open' && typeof squad === 'string' ? squad : null });
}
const consentView = () => (S.fakeConsent ? { ...L.consentView({ token: 'fake', folder: '/', title: 't', prompt: 'x', squads: process.env.MARU_APP_CONSENT === '3' ? [] : fakeSquads(), squad: process.env.MARU_APP_CONSENT === '2' || process.env.MARU_APP_CONSENT === '3' ? 'ghost' : 'notes' }), token: 'fake', folder: path.join(os.homedir(), 'work', 'a-rather-long-project-folder-name', 'sub-folder-with-a-long-name', 'api-server'), project: 'dev/api', title: 'api-server', paste: false,
  ...(() => { const brief = L.cleanPromptText(Array.from({ length: 14 }, (_, i) => (i % 5 === 4 ? '' : '설계 문서(docs/design.md)를 먼저 읽고 항목 ' + (i + 1) + ' 을 리팩터링해 주세요. 공개 API 는 바꾸지 마세요.')).join('\n') + '\n\n끝나면 무엇을 했고 무엇이 남았는지 짧게 보고하세요.'); return { brief, chars: [...brief].length, lines: brief.split('\n').length }; })() } : S.consent ? S.consent.view : null);
// squad: 사용자가 고른 팀(slug) 또는 null(팀 없이). 렌더러·요청의 말은 믿지 않고, 답을 받는 이 순간 main 이 직접 읽은 스쿼드 목록과 다시 대조한다.
// 목록에 없으면 열지 않고 창을 그대로 둔다(새 목록으로 다시 그려 사용자가 다시 고른다)
ipcMain.handle('child:answer', async (e, token, answer, squad) => {
  if (!SYS.fromMain(e)) return { ok: false };
  if (S.fakeConsent) { S.fakeConsent = false; WS.wsChanged(false); return { ok: true }; }
  const c = S.consent;
  const r = L.consentAnswer(c && c.pending, token, answer, Date.now());
  if (r.result === 'invalid') return { ok: false };
  if (r.result === 'cancel') { finishConsent(c, 'cancel'); return { ok: true }; } // 열기를 처리하는 중(squad 다시 읽기를 기다리는 사이)에 와도 취소가 이긴다: finishConsent 가 끝으로 표시하므로 열기 쪽이 깨어나도 시작하지 않는다
  if (c.answering === true) return { ok: false };
  c.answering = true;
  try {
    const fresh = L.consentChoice(L.squadChoices(await ST.readSquadsNow()), squad === undefined ? null : squad);
    if (S.consent !== c || c.pending.used) return { ok: false }; // 기다리는 사이 시간이 다 됐거나 끝났다
    if (!fresh.ok) { // 그사이 목록이 바뀌었다(또는 렌더러가 이상한 값을 보냈다): 새 목록으로 다시 보이고 팀은 "팀 없이" 로 되돌린다
      const again = L.squadChoices(await ST.readSquadsNow());
      if (S.consent !== c || c.pending.used) return { ok: false }; // 다시 읽는 사이에 취소됐으면 창을 되살리지 않는다
      c.view = { ...c.view, squads: again, squad: null, squadMissing: false, squadChanged: true }; WS.wsChanged(false);
      return { ok: false, reason: 'squad' };
    }
    finishConsent(c, 'open', fresh.squad);
    return { ok: true };
  } finally { c.answering = false; }
});

let childAccepted = []; // 받아들인 시각(단조 시계 ms)
let seenMacs = []; // 최근에 받은 mac(재전송 방지)
// @MX:ANCHOR [child-handle-request] 판정 순서 전체와 건너뛰기, 확인 창 분기
// @MX:SPEC docs/specs/child-sessions.md
// @MX:WARN 확인 창 뒤의 childLaunchCheck(실제 경로 비교)를 빼지 않는다
// @MX:REASON 빼면 창이 떠 있는 사이 링크를 바꿔치기할 수 있다
async function handleChildRequest(item) {
  if (item.text === null) { refuseChild(item.reason || 'file', item.name, null); return; }
  if (item.space) { // 회사 data 의 요청: 보낸 작업 공간(from = 앱 세션 id)이 그 회사 칸에 있을 때만(다른 칸이 이 길로 오지 못한다)
    let from = null; try { const j = JSON.parse(item.text); from = j && typeof j.from === 'string' ? j.from : null; } catch { from = null; }
    const rw = from ? [...wss.values()].find((x) => x.sessionId === from) : null;
    let to = null; try { const j = JSON.parse(item.text); to = j && typeof j.to === 'string' ? j.to : null; } catch { to = null; } // tell·done 의 대상도 같은 칸이어야 한다
    const tw = to ? wsOf(to) : null;
    if (!L.companyRequestOk(item.space, rw ? rw.space : null, tw ? tw.space : null)) { refuseChild('from', item.name, null); return; }
  }
  if (L.isTellRequest(item.text)) { handleTellRequest(item); return; } // maru tell(v=3): 새 세션을 열지 않고 하위 세션 하나에 이어 지시한다
  if (L.isDoneRequest(item.text)) { handleDoneRequest(item); return; } // maru ws done / maru done(v=4): 하위 세션을 완료로 옮긴다(R32)
  if (L.isRenameRequest(item.text)) { handleRenameRequest(item); return; } // maru ws rename / maru project rename(v=5, rename.md)
  const at0 = [...wss.values()].find((x) => x.sessionId === fromOf(item.text)); // 개인 폴더로 온 요청이라도 보낸 작업 공간이 회사 칸이면 그 회사 목록만 본다(개인 칸만 다른 칸의 프로젝트를 쓸 수 있다)
  const keys = registryKeys(item.space || (at0 ? at0.space : null)); // 회사 칸 요청이면 위에서 보낸 작업 공간이 그 칸임을 확인했다
  const d = L.decideChildRequest({
    name: item.name, size: item.size, mtimeMs: item.mtimeMs, text: item.text, nowMs: Date.now(), monoMs: monoMs(), requester: (f) => L.requesterOf(wsFacts(), f, WS.claudeFound()), wsCount: wss.size, childCount: totalChildren,
    accepted: childAccepted, launches: budget.list, seen: seenMacs, realDir, projectKnown: (k) => keys.has(k),
  });
  const reqAt = reqAtOf(item.text); const olog = (id, r, why, kid) => openLogSet(id, reqAt, r, why, kid); // 보낸 총괄(child.py open)이 결과를 읽는다
  if (!d.ok) { olog(d.parentId, 'refused', d.reason); refuseChild(d.reason, item.name, d.parentId || null); return; } // 알림은 인증을 통과한 요청에만(parentId 가 있을 때)
  seenMacs = L.rememberMac(seenMacs, d.mac, Date.now());
  const mono = monoMs(); childAccepted = [...childAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-10);
  const parentId = d.parentId;
  if (!wsOf(parentId) || !WS.claudeFound()) { olog(parentId, 'refused', 'start'); refuseChild('start', item.name, parentId); return; }
  // 처음 보는 폴더는 동의를 받는다: 폴더·제목·맡길 내용 전체를 보여 주는 창이 관문이다. 건너뛰는 조건은 하나: 앱 소유 목록 파일의 auto 가 켜져 있고, 여는 순간 구한 실제 경로·폴더 번호·설정 파일 내용이 목록 항목과 모두 같을 때(위의 인증·한도·폴더 검증은 이미 모두 거쳤다)
  const wrapperOk = !!ST.claudeWrapper();
  const teams = wrapperOk ? await ST.readSquadsNow() : []; // 래퍼를 못 쓰면 팀을 적용할 수 없으니 고르는 칸을 보이지 않는다
  if (!wsOf(parentId) || S.quitting) { olog(parentId, 'refused', S.quitting ? 'busy' : 'from'); refuseChild(S.quitting ? 'busy' : 'from', item.name, parentId); return; } // 팀 목록을 읽는 사이 바뀌었다
  const realNow = realDir(d.req.cwd);
  const keyNow = approvalReal(d.real); // 목록의 열쇠(NFC 실제 경로)와 그 폴더의 지금 값. 실제로 열 폴더(d.real) 하나에서 모두 구한다. 확인 창을 띄우기 전에 구해 두고 「열기」 뒤 목록에 그 값을 쓴다
  const stampNow = keyNow ? L.dirStamp(keyNow) : null;
  const need = L.childConsentNeeded({ enabled: S.approved.auto, anyDir: S.approved.anyDir === true, approved: dirsOf((wsOf(parentId) || {}).space), real: keyNow, rootReal: rootKey(), stamp: stampNow, stat: statId, rootId: rootIdNow() });
  if (need === null) {
    const par0 = wsOf(parentId);
    const why0 = L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!par0, eligible: !!par0 && L.maruEligible(par0) }), children: totalChildren(), wsCount: wss.size, realNow, approvedReal: d.real });
    if (why0) { olog(parentId, 'refused', why0); refuseChild(why0, item.name, parentId); return; }
    const pick = L.autoOpenSquad(teams, d.req.squad, wrapperOk); // 마루가 고른 팀은 여는 순간 설치된 목록과 다시 대조한다
    const first = !S.approved.noticed; // 앱이 처음으로 확인을 건너뛴다: 안내를 한 번만 보인다
    const w0 = launchChild(par0, d.req, d.real, item.name, pick.squad, undefined, { dir: subDisplay(d.real), team: pick.name, missing: pick.missing, why: pick.why, first });
    olog(parentId, w0 ? 'opened' : 'refused', w0 ? null : 'start', w0 ? w0.id : null);
    if (w0) { w0.noAsk = true; if (first) setApproved({ noticed: true }); WS.wsChanged(true); } // 확인 없이 연 폴더는 목록에 더하지 않는다(설정을 끄면 처음 보는 폴더는 다시 확인한다) // true: 「확인 없이 열림」 표시를 작업 공간 파일에 바로 저장한다
    return;
  }
  olog(parentId, 'asking', null); // 확인 창: 사용자가 「열기」를 눌러야 열린다
  const ans = await askConsent(L.consentView({ token: crypto.randomBytes(16).toString('hex'), folder: d.real, project: d.req.project, title: d.req.title, prompt: d.req.prompt, paste: !wrapperOk, squads: teams, squad: d.req.squad }));
  if (ans.answer !== 'open') { olog(parentId, 'refused', 'cancel'); childLog('cancelled', 'trust-cancel', item.name); setChildNote(wsOf(parentId), { kind: 'cancel' }); return; }
  // 동의를 기다리는 사이 바뀌었을 수 있다(앱 종료·창·부모·자리·링크 바꿔치기). 마루 pty 가 다시 시작됐어도 같은 작업 공간이면 계속한다(요청의 키는 이미 검증을 마쳤다)
  const par = wsOf(parentId);
  const why = L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!par, eligible: !!par && L.maruEligible(par) }), children: totalChildren(), wsCount: wss.size, realNow: realDir(d.req.cwd), approvedReal: d.real });
  if (why) { olog(parentId, 'refused', why); refuseChild(why, item.name, parentId); return; }
  const w2 = launchChild(par, d.req, d.real, item.name, ans.squad);
  olog(parentId, w2 ? 'opened' : 'refused', w2 ? null : 'start', w2 ? w2.id : null);
  if (w2 && keyNow && stampNow) approveDir(keyNow, stampNow, par && par.space); // 「열기」를 누르고 실제로 열린 폴더만 더한다(취소·거부는 더하지 않는다). 값은 확인 창을 띄우기 전에 구한 것이라 그 사이 설정 파일이 바뀌었으면 다음에 다시 확인한다
}
// ---- 이어 지시(maru tell): 마루의 하위 세션 하나에 글을 보낸다. 새 세션을 열지 않는다 ----
// 길(L.tellRoute): pty 가 없으면(멈춤·완료·앱을 다시 켬) 원래 대화(claudeSid)로 이어 열면서 전달 파일을 첫 입력으로 준다. 살아 있고 지금 보내도 되면 붙여넣기+Enter,
// 일하는 중이면 끝날 때까지 기다렸다 보낸다(작업 공간마다 3건, 30분). 글은 고정 머리말(L.tellPromptText)을 붙여 마루가 보낸 지시임을 밝힌다
let tellAccepted = []; // 받아들인 시각(단조 ms)
let tellDay = []; // 받아들인 시각(벽시계 ms, 24시간)
function tellTarget(id) { const w = wsOf(id); return w ? { parentId: w.parentId || null, unavailable: !!w.unavailable } : null; }
// @MX:ANCHOR [child-tell-handle] 이어 지시를 받아 대상 세션에 전달한다(이어 열기·바로 보내기·대기)
// @MX:SPEC docs/specs/child-sessions.md
function handleTellRequest(item) {
  const d = L.decideTellRequest({ name: item.name, size: item.size, mtimeMs: item.mtimeMs, text: item.text, nowMs: Date.now(), monoMs: monoMs(),
    requester: (f) => L.requesterOf(wsFacts(), f, WS.claudeFound()), target: tellTarget, accepted: tellAccepted, day: tellDay, seen: seenMacs });
  if (!d.ok) { refuseChild(d.reason, item.name, d.parentId || null); return; }
  seenMacs = L.rememberMac(seenMacs, d.mac, Date.now());
  const mono = monoMs(); tellAccepted = [...tellAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-20);
  tellDay = [...tellDay.filter((t) => Date.now() - t < 24 * 3600 * 1000), Date.now()].slice(-L.TELL_DAY_MAX);
  const w = wsOf(d.req.to); const parent = wsOf(d.parentId);
  if (!w || !parent) { refuseChild('tell-target', item.name, d.parentId); return; }
  const mode = L.TELL_MODES.includes(d.req.mode) ? d.req.mode : null; // R36·R37. null: 예전 요청(일하는 중이면 끝난 뒤, 30분)
  const text = L.tellPromptText(WS.curLang(), d.req.prompt, mode);
  if (mode === 'fork') { forkRequest(w, parent, text, d.req.at, item.name); return; }
  if (w.fork === true && w.done === true) { // 완료한 갈래를 되살리면 갈래 수가 늘어난다: 상한을 다시 본다(R38)
    const trunk = wsOf(w.trunkId);
    if (trunk && forksOf(trunk).length >= L.FORK_MAX) { forkRefuse(w, parent, d.req.at, 'fork-max', item.name); return; }
  }
  const r = tellDeliver(w, text, d.req.at, mode);
  if (r !== 'refused' && r !== 'full') { w.toldAt = Date.now(); w.toldText = String(d.req.prompt).slice(0, 4000); if (w.done === true) { w.done = false; w.doneAt = null; } } // 전달됐을 때만 완료 묶음에서 작업 공간 목록으로 되돌린다
  const qd = r === 'queued' ? w.tellQueue[w.tellQueue.length - 1] : null;
  if (qd && L.tellFromUser(parent)) { qd.byUser = true; if (w.ask) setImmediate(pumpTells); } // 떠 있는 질문을 닫고 들어간다(R21b)
  childLog(r === 'refused' ? 'refused' : 'told', r === 'queued' && qd ? 'queued-' + qd.why : r, item.name);
  tellLogSet(w, d.req.at, r, qd ? qd.why : null); // 보낸 쪽(child.py tell·ws list)이 결과와 까닭을 읽는다
  if (r === 'full') { refuseChild('tell-full', item.name, d.parentId); return; }
  if (r === 'refused') { refuseChild('tell-gone', item.name, d.parentId); return; }
  if (qd && qd.why === 'checking') { WS.wsChanged(true); return; } // 화면을 확인하며 곧 넣는다: 결과(보냄·대기와 까닭)는 pumpTells 가 알린다
  if (qd) qd.noted = true;
  setChildNote(parent, { kind: r === 'queued' ? 'tell-queued' : 'told', title: w.title, why: qd ? qd.why : null });
  WS.wsChanged(true);
}
// ---- 완료 요청(R32): 마루가 `maru ws done <id>` 로 자기 하위 세션을, 하위 세션이 `maru done` 으로 자기 자신을 완료로 옮긴다 ----
// 마루의 요청은 바로 markDone(일하는 중·권한 확인 중·대기 지시가 있으면 busy 로 거절). 자기 완료는 그 턴이 아직 도는 중이라 턴이 끝나 쉼이 3초 이어지면 옮긴다(pumpDoneAsks)
let doneAccepted = []; let doneSelfAccepted = []; // 받아들인 시각(단조 ms). 키 없는 자기 완료가 마루의 완료 한도를 먹지 않게 따로 센다
function doneTarget(id) { const w = wsOf(id); return w && (w.parentId || w.origin === 'child') ? { parentId: w.parentId || null } : null; }
// @MX:ANCHOR [child-done-request] 완료 요청을 받아 바로 옮기거나(마루) 턴이 끝난 뒤 옮기도록 적어 둔다(하위 세션 자신)
// @MX:SPEC docs/specs/child-sessions.md
async function handleDoneRequest(item) {
  const d = L.decideDoneRequest({ name: item.name, size: item.size, mtimeMs: item.mtimeMs, text: item.text, nowMs: Date.now(), monoMs: monoMs(),
    requester: (f) => L.requesterOf(wsFacts(), f, WS.claudeFound()), target: doneTarget, accepted: doneAccepted, acceptedSelf: doneSelfAccepted, seen: seenMacs });
  if (!d.ok) { refuseChild(d.reason, item.name, d.parentId || null); return; }
  if (d.mac) seenMacs = L.rememberMac(seenMacs, d.mac, Date.now());
  const mono = monoMs(); const push = (a) => [...a.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-20);
  if (d.self) doneSelfAccepted = push(doneSelfAccepted); else doneAccepted = push(doneAccepted);
  const w = wsOf(d.req.to);
  if (!w) { refuseChild('done-target', item.name, d.self ? null : d.parentId); return; }
  if (w.done === true) { tellLogSet(w, d.req.at, 'done', null); return; } // 이미 완료: 같은 결과로 답한다
  if (d.self) {
    w.doneAsk = { at: Date.now(), reqAt: d.req.at, inAt: Math.min(d.req.at, Date.now()), idleAt: 0 }; // 기준은 요청을 쓴 시각: 그 뒤의 입력은 모두 취소로 센다
    tellLogSet(w, d.req.at, 'later', null); childLog('done', 'self-asked', w.id);
    return;
  }
  const r = await markDone(w.id);
  tellLogSet(w, d.req.at, doneResult(w, r), r.ok || w.done === true ? null : (ST.wsState(w) === 'waiting' ? 'waiting' : 'busy'));
  if (r.ok) { w.doneBy = 'lead'; childLog('done', 'lead', w.id); const par = wsOf(w.parentId); if (par) setChildNote(par, { kind: 'lead-done', title: w.title }); }
}
// ---- 이름 바꾸기 요청(docs/specs/rename.md): 결과는 요청한 마루의 openLog 에 적고(child.py 가 읽는다) 마루가 답으로 알린다. 화면 알림은 따로 달지 않는다 ----
let renameAccepted = []; // 받아들인 시각(단조 ms)
// @MX:ANCHOR [child-rename-request] 이름 바꾸기 요청을 받아 작업 공간이나 일감·프로젝트의 이름을 바꾼다
// @MX:SPEC docs/specs/rename.md
function handleRenameRequest(item) {
  const d = L.decideRenameRequest({ name: item.name, size: item.size, mtimeMs: item.mtimeMs, text: item.text, nowMs: Date.now(), monoMs: monoMs(),
    requester: (f) => L.requesterOf(wsFacts(), f, WS.claudeFound()), target: tellTarget, accepted: renameAccepted, seen: seenMacs });
  const no = (why) => { childLog('refused', why, item.name); if (d.parentId) openLogSet(d.parentId, reqAtOf(item.text), 'refused', why); };
  if (!d.ok) { no(d.reason); return; }
  seenMacs = L.rememberMac(seenMacs, d.mac, Date.now());
  const mono = monoMs(); renameAccepted = [...renameAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-L.RENAME_RATE_MAX);
  const { kind, to, title, at } = d.req; const me = wsOf(d.parentId); const w = kind === 'ws' ? wsOf(to) : null;
  if (!me || (kind === 'ws' && !w)) { no('rename-target'); return; }
  const r = w ? WS.renameWs(w, title) : require('./projects').renameKey(me.space || 'me', to, title);
  if (!r.ok) { no(r.reason === 'gone' ? 'project-unknown' : r.reason === 'title' ? 'title' : 'rename-save'); return; }
  childLog('renamed', kind, item.name);
  openLogSet(me.id, at, 'renamed');
}
// 자기 완료를 청한 하위 세션: 턴이 끝나고 쉼이 이어지면 완료로 옮긴다(2초마다). 청한 뒤 새 입력이 있으면 취소, 30분 지나면 버린다
let doneAskBusy = false;
async function pumpDoneAsks() {
  if (S.quitting || doneAskBusy) return;
  doneAskBusy = true;
  try {
    for (const w of wsOrder()) {
      const a = w.doneAsk; if (!a) continue;
      if (w.done === true) { w.doneAsk = null; continue; }
      const now = Date.now(); const rec = ST.readAgentState(w);
      const state = rec && rec.state === 'idle' && Number.isFinite(rec.atMs) && rec.atMs >= a.inAt ? ST.wsState(w) : 'busy'; // Stop 훅이 청한 뒤 쉼을 적었을 때만(출력이 잠깐 없는 것을 쉼으로 보지 않는다)
      a.idleAt = state === 'idle' ? (a.idleAt || now) : 0;
      const step = L.doneAskStep({ ask: a, w, state, idleSince: a.idleAt, nowMs: now });
      if (step === 'wait') continue;
      w.doneAsk = null;
      if (step !== 'go') { tellLogSet(w, a.reqAt, step === 'timeout' ? 'timeout' : 'cancel', null); childLog('done', 'self-' + step, w.id); continue; }
      const r = await markDone(w.id);
      const res = doneResult(w, r); tellLogSet(w, a.reqAt, res, null);
      const par = wsOf(w.parentId);
      if (r.ok) { w.doneBy = 'self'; childLog('done', 'self', w.id); if (par) setChildNote(par, { kind: 'self-done', title: w.title }); }
      else if (res !== 'done') { childLog('done', 'self-busy', w.id); if (par) setChildNote(par, { kind: 'self-done-fail', title: w.title }); } // 하위 세션은 「닫힌다」고 답했으니 못 옮겼으면 알린다
    }
  } catch { /* 다음 번에 */ } finally { doneAskBusy = false; }
}
// markDone 결과를 보낸 쪽이 읽을 이름으로: 겹친 요청이 먼저 옮겼으면 done, 일하는 중이면 busy, 그 밖(옮길 수 없는 대상)은 refused
function doneResult(w, r) { return r.ok || w.done === true ? 'done' : r.reason === 'busy' ? 'busy' : 'refused'; }
// ---- 갈래(R38): 줄기(하위 세션)의 대화를 포크 플래그로 복사한 새 하위 세션을 연다 ----
function forksOf(trunk) { return wsOrder().filter((x) => x.fork === true && x.trunkId === trunk.id && x.done !== true); }
function forkRefusalOf(trunk, extra) {
  return L.forkRefusal({ trunk, forks: forksOf(trunk).length + (extra || 0), inRoot: trunk.inRoot === true || trunk.isRoot === true });
}
// 줄기의 대화가 한 턴의 끝에서 멈춰 있는가: pty 가 없거나, 턴이 도는 중이 아니고(백그라운드 일만 남은 쉼은 된다) 확인 창도 없다. 턴 한가운데를 복사하면 끝나지 않은 도구 호출이 들어간다
function forkReady(trunk) {
  if (!trunk.term) return true;
  const p = tellPathOf(trunk, 'inject');
  return p.path === 'direct' || p.path === 'screen' || (p.path === 'wait' && p.why === 'draft'); // 사용자가 줄기 입력줄에 쓰던 글은 대화 기록에 없다
}
function forkRefuse(trunk, parent, reqAt, why, name) {
  tellLogSet(trunk, reqAt, 'refused', why.replace(/-/g, '')); refuseChild(why, name, parent ? parent.id : null);
}
function forkRequest(trunk, parent, text, reqAt, name) {
  const why = forkRefusalOf(trunk, (Array.isArray(trunk.tellQueue) ? trunk.tellQueue : []).filter((x) => x.mode === 'fork').length);
  if (why) { forkRefuse(trunk, parent, reqAt, why, name); return; }
  if (forkReady(trunk) && !(trunk.tellQueue || []).some((x) => x.mode === 'fork')) { forkLaunch(trunk, parent, text, reqAt); return; }
  const q = Array.isArray(trunk.tellQueue) ? trunk.tellQueue : [];
  if (q.length >= L.TELL_QUEUE_MAX) { forkRefuse(trunk, parent, reqAt, 'tell-full', name); return; }
  trunk.tellQueue = [...q, { text, at: Date.now(), reqAt: Number.isFinite(reqAt) ? reqAt : null, why: 'busy', mode: 'fork', noted: true }]; // 턴이 끝나면 연다(pumpTells)
  tellLogSet(trunk, reqAt, 'queued', 'busy'); childLog('told', 'fork-queued', name);
  setChildNote(parent, { kind: 'tell-queued', title: trunk.title, why: 'busy' });
  WS.wsChanged(true);
}
// 갈래 작업 공간을 만들고 띄운다. -> 갈래 작업 공간 | null
// @MX:ANCHOR [child-fork] 줄기의 대화를 복사한 갈래 하위 세션을 연다(R38)
// @MX:SPEC docs/specs/child-sessions.md
function forkLaunch(trunk, parent, text, reqAt) {
  if (S.quitting || !ST.claudeWrapper() || !WS.claudeFound()) { tellLogSet(trunk, reqAt, 'refused', 'nosession'); return null; } // 래퍼가 없으면 쓰기 막는 훅을 붙이지 못한다
  const sid = trunk.term ? OPEN.wsSessionUuid(trunk) : null; if (L.validSessionUuid(sid) && sid !== trunk.claudeSid) { trunk.claudeSid = sid; trunk.claudeSidAt = Date.now(); } // 탭 안에서 /resume·/clear 했으면 지금 대화로
  const real = trunk.cwdReal || null;
  const why = forkRefusalOf(trunk, 0)
    || (L.budgetOk(budget.list, Date.now()) ? null : 'budget') // 갈래도 하위 세션 하나다: 하루 상한·작업 공간 상한·창·부모를 보통 열기와 같이 본다
    || L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!wsOf(parent.id), eligible: L.maruEligible(parent) }), children: totalChildren(), wsCount: wss.size, realNow: real, approvedReal: real });
  if (why) { forkRefuse(trunk, parent, reqAt, why, '-'); return null; }
  const file = L.writeChildPromptFile({ dir: PROMPT_DIR(parent.space), text, rand: () => crypto.randomBytes(8).toString('hex'), fsx: fs, uid: process.getuid() });
  if (!file) { tellLogSet(trunk, reqAt, 'refused', 'nosession'); return null; }
  const w = WS.addWorkspace(trunk.cwd, L.forkTitle(trunk.title), null, false, { parentId: parent.id, space: trunk.space, project: trunk.project, origin: 'child', squad: trunk.squad || null });
  w.fork = true; w.trunkId = trunk.id; w.pendingResume = trunk.claudeSid; w.pendingFork = true;
  w.expectClaude = true; w.childPromptFile = file; w.childBrief = null; // 여기서 바로 띄운다(autoStart 를 두지 않는다: 띄우기에 실패하면 화면이 갈래 아닌 보통 세션을 다시 띄운다)
  if (!WS.spawnPty(w, trunk.cols || 100, trunk.rows || 30)) { WS.dropPromptFile(w); w.pendingFork = false; tellLogSet(trunk, reqAt, 'refused', 'nosession'); WS.wsChanged(true); return null; }
  setBudget(L.recordLaunch(budget.list, Date.now()));
  tellLogSet(trunk, reqAt, 'forked'); childLog('opened', 'fork', w.id);
  setChildNote(parent, { kind: 'opened', title: w.title });
  WS.wsChanged(true);
  return w;
}
// 갈래를 마치면(완료로 옮김) 그 마지막 보고를 줄기에 결과 메모로 넣는다. 줄기가 쉴 때 넣는다(after 와 같은 길, 12시간)
function forkMemo(fork) {
  const trunk = fork && fork.fork === true ? wsOf(fork.trunkId) : null;
  if (!trunk || trunk.done === true) return;
  const text = L.forkMemoText(WS.curLang(), fork.title, fork.finalReport || '');
  if (!text) return;
  const q = Array.isArray(trunk.tellQueue) ? trunk.tellQueue : [];
  if (q.length >= L.TELL_QUEUE_MAX + 2) return; // 메모로 대기열을 끝없이 늘리지 않는다
  trunk.tellQueue = [...q, { text, at: Date.now(), reqAt: null, why: 'after', mode: 'after', noted: true, memo: true }];
  childLog('told', 'fork-memo', trunk.id);
  if (trunk.term) setImmediate(pumpTells);
  WS.wsChanged(true);
}

// -> 'spawned' | 'sent' | 'queued' | 'full' | 'refused'. reqAt: 요청의 at(보낸 쪽이 결과를 찾는 열쇠, 없으면 null). mode: 'inject' | 'after' | null(예전 요청)
function tellDeliver(w, text, reqAt, mode) {
  if (!w.term) {
    if (S.quitting || !ST.claudeWrapper() || !WS.claudeFound()) return 'refused'; // 앱이 끝나는 중에는 새 pty 를 띄우지 않는다
    const file = L.writeChildPromptFile({ dir: PROMPT_DIR(w.space), text, rand: () => crypto.randomBytes(8).toString('hex'), fsx: fs, uid: process.getuid() });
    if (!file) return 'refused';
    WS.dropPromptFile(w); // 이전에 남은 전달 파일이 있으면 치운다
    w.childPromptFile = file; w.childBrief = null; w.expectClaude = true; w.exited = false; w.fromTodo = false; w.fellBack = false; // 새로 띄우는 것이다: 앞 pty 의 이어 열기 실패 표시를 잇지 않는다
    if (L.validSessionUuid(w.claudeSid) && !L.validSessionUuid(w.pendingResume)) w.pendingResume = w.claudeSid; // 원래 대화로 잇는다(기록이 없으면 spawnPty 의 되돌림이 새 세션으로 한 번 시작한다)
    if (!WS.spawnPty(w, w.cols || 100, w.rows || 30)) { WS.dropPromptFile(w); return 'refused'; }
    return 'spawned';
  }
  const q = Array.isArray(w.tellQueue) ? w.tellQueue : [];
  const md = L.TELL_MODES.includes(mode) ? mode : null;
  const p = tellPathOf(w, md);
  const route = L.tellRoute({ hasTerm: true, canSend: p.path === 'direct', draft: w.draft === true, queued: q.length });
  if (route === 'send' && !q.length) return tellWrite(w, text) ? 'sent' : 'refused';
  if (route === 'full') return 'full';
  // 까닭: 같은 방식의 앞 대기가 막혀 있으면 그 까닭(그 뒤에 선다). 끼워넣기는 after·예전 대기를 앞지를 수 있다(pumpTells 가 넣을 수 있는 첫 지시를 고른다)
  const same = q.find((x) => (x.mode || null) === md && x.why !== 'checking');
  const why = p.path !== 'wait' ? 'checking' : md === 'after' ? 'after' : same ? same.why : p.why; // checking: 화면을 확인하며 곧 넣는다
  w.tellQueue = [...q, { text, at: Date.now(), reqAt: Number.isFinite(reqAt) ? reqAt : null, why, mode: md }];
  if (why === 'checking') setImmediate(pumpTells);
  return 'queued';
}
// 지금 어떻게 넣을지(L.tellPath). 예전에는 claudeUp 이 참이어야 보냈는데, 앱을 다시 켜며 되살린 작업 공간은 claudeUp 이 늘 거짓이라 대기만 하다 30분 뒤 버려졌다.
// 또 되살린 뒤 아직 턴이 없으면 훅 기록이 없어 readCanSend 가 first 로 막는다: 그때는 화면 확인 길(readSendChecked + readCanSendScreen)로 넣는다
// mode 가 inject 면 작업 중 길(readCtxBusy)도 본다(R36, L.tellPathMode)
function tellPathOf(w, mode) {
  if (!w.term) return { path: 'wait', why: 'nosession' };
  try {
    const now = Date.now(); // 쓰던 글이 있어도 기다리지 않는다: 화면을 확인하고 글을 맡아 둔 뒤 넣는다(R28a, L.tellPathDraft)
    return L.tellPathDraft(READ.readCtxOf(w, now), mode || null, mode === 'inject' ? READ.readCtxBusy(w, now) : null, { typedAgoMs: now - (w.ptyInAt || 0), own: !!w.tellLeft && w.tellLeft.term === w.term });
  } catch { return { path: 'wait', why: 'nosession' }; }
}
// 열기 결과 기록(maru open): 요청한 총괄 작업 공간에 요청 시각(at)마다 하나, 최근 5개. workspaces.json 에 저장되어 child.py open 이 읽고 「열었다/확인 창/거절(까닭)」을 총괄에게 바로 알린다.
// 거절이 화면 알림에만 가면 총괄이 「열었다」고 잘못 말한다(2026-12-21). r: 'opened' | 'asking' | 'refused'. why: 거절 까닭 코드(decideChildRequest·childLaunchCheck 의 이유, 'cancel', 'start')
function fromOf(text) { try { const j = JSON.parse(text); return j && typeof j.from === 'string' ? j.from : null; } catch { return null; } }
function reqAtOf(text) { try { const j = JSON.parse(text); return j && Number.isSafeInteger(j.at) ? j.at : null; } catch { return null; } }
function openLogSet(id, reqAt, r, why, kid) { // kid: 연 하위 세션 id(child.py open 이 답 위 라벨 기록에 쓴다, R41)
  const w = id ? wsOf(id) : null;
  if (!w || !Number.isSafeInteger(reqAt)) return;
  const list = (Array.isArray(w.openLog) ? w.openLog : []).filter((x) => x.at !== reqAt);
  w.openLog = [...list, { at: reqAt, r, ...(why ? { why } : {}), ...(kid ? { id: kid } : {}) }].slice(-L.OPEN_LOG_MAX);
  WS.wsChanged(true);
}
// 이어 지시 결과 기록: 요청 시각(reqAt)마다 하나, 최근 5개. workspaces.json 에 저장되어 child.py tell(보낸 쪽)·maru ws list 가 읽는다. 앱을 다시 켜면 비운다(대기열이 메모리에만 있다)
// r: 'sent' | 'spawned' | 'queued' | 'full' | 'refused' | 'unsent' | 'timeout'. why: 대기 까닭(L.TELL_WHYS)
function tellLogSet(w, reqAt, r, why) {
  if (!w || !Number.isFinite(reqAt)) return;
  const list = (Array.isArray(w.tellLog) ? w.tellLog : []).filter((x) => x.at !== reqAt);
  w.tellLog = [...list, { at: reqAt, r, ...(why ? { why } : {}) }].slice(-5);
  WS.wsChanged(true);
}
// 대기 중인 지시의 까닭을 바꾼다. after 는 늘 'after' 로 보인다(무엇을 기다리는지가 까닭이다). 처음 까닭이 정해질 때 한 번만 마루 작업 공간에 알린다(사용자 화면). settling 은 잠깐이라 앞서 알린 까닭을 덮지 않는다
function tellWhySet(w, head, why) {
  if (head.mode === 'after' && why !== 'checking') why = 'after';
  if (why === 'settling') return; // 잠깐 가라앉는 중(다음 2초에 다시 본다): 넣는 중(checking)이나 앞서 알린 까닭을 덮지 않는다
  if (head.why === why) return;
  head.why = why; tellLogSet(w, head.reqAt, 'queued', why);
  if (!head.noted) { head.noted = true; const parent = wsOf(w.parentId); if (parent) setChildNote(parent, { kind: 'tell-queued', title: w.title, why }); }
}
function tellSentOk(w, head, r) {
  const parent = wsOf(w.parentId);
  tellLogSet(w, head.reqAt, r || 'sent'); // injected: 일하는 중인 턴에 끼워 넣었다(R36)
  if (parent) setChildNote(parent, { kind: 'told', title: w.title });
  if (head.ans) kidAnsweredNote(head.ans.parentId, w, head.ans.q, head.ans.a);
}
// 화면 확인 길로 맨 앞 지시를 넣는다(비동기, 작업 공간마다 하나씩). 빈 입력줄 상자가 보이고 `esc to interrupt`·선택 창·권한 질문이 없을 때만 붙여넣고, 글이 상자에 보인 뒤에 Enter 를 보낸다.
// 쓰던 글은 지우지 않는다(clear 아님): Ctrl+S 로 맡아 두고 넣으면 보낸 뒤 저절로 되돌아온다(R28a). 아무것도 쓰지 못했으면 대기열에 남긴다.
// 글만 넣고 Enter 를 못 보냈으면 대기열에 남겨 두고 다음 번에 그 글을 마저 보낸다(tellKeepLeft). 그 사이 다른 입력이 있었으면 알리고 그만둔다
// gate: 쓰기 직전 판정. 끼워넣기의 백그라운드 쉼 길은 tellPathMode 를 다시 보아 쓰던 글·답변 뒤 입력도 막는다(R36)
const TELL_SCREEN_GATE = (cx) => L.readCanSendScreen(cx);
// settling 은 그대로 돌려준다: 쓰던 글을 맡아 둔 직후 화면이 가라앉기를 기다리는 데 쓴다
const TELL_INJECT_GATE = (cx) => { const p = L.tellPathDraft(cx, 'inject', null, { own: true }); return p.path === 'screen' || p.path === 'direct' ? TELL_SCREEN_GATE(cx) : { ok: false, reason: p.path === 'wait' ? p.why : 'busy' }; };
function tellScreen(w, head) {
  w.tellSending = true;
  const done = (r) => {
    w.tellSending = false;
    if (!Array.isArray(w.tellQueue) || !w.tellQueue.includes(head)) return; // 기다리는 사이 완료·닫기로 대기열이 바뀌었다
    if (r && r.ok === true) { tellDrop(w, head); tellSentOk(w, head); return; }
    if (r && r.reason === 'force-unsent') { tellKeepLeft(w, head); return; }
    const rs = r ? r.reason : '';
    const why = rs === 'busy' || rs === 'waiting' || rs === 'draft' ? rs : rs === 'rate' || rs === 'settling' ? 'settling' : rs === 'notclaude' || rs === 'nosession' ? 'nosession' : 'screen';
    if (why === 'screen' || why === 'draft') head.nextAt = Date.now() + 10000; // 화면 확인 실패: 10초 뒤에 다시 본다(화면 기록이 2초마다 쌓이지 않게)
    tellWhySet(w, head, why);
  };
  let pr;
  const gate = head.mode === 'inject' ? TELL_INJECT_GATE : TELL_SCREEN_GATE;
  try { pr = READ.readSendChecked(w, head.text, gate, { plain: true, screen: true, tell: true }); } catch { done(null); return; }
  Promise.resolve(pr).then(done, () => done(null));
}
function tellWrite(w, text) {
  const data = '\x1b[200~' + text + '\x1b[201~\r';
  try { TUI.write(w, data, 'tell'); } catch { return false; }
  w.typedN = (w.typedN || 0) + 1; w.draft = L.draftStep(w.draft, data); w.readSendAt = Date.now();
  return true;
}
function tellUnsent(w, head) {
  tellDrop(w, head); if (w.tellLeft && w.tellLeft.text === head.text) w.tellLeft = null;
  tellLogSet(w, head.reqAt, 'unsent'); childLog('refused', 'tell-unsent', '-');
  const parent = wsOf(w.parentId); if (parent) setChildNote(parent, { kind: 'refused', reason: 'tell-unsent' });
}
// 앱이 붙여넣은 지시가 Enter 없이 입력줄에 남았다. 그대로 두면 그 글이 「쓰던 글」로 보여 다음 지시까지 막았다(2026-12-25). w.tellLeft 가 살아 있으면(그 뒤 다른 입력이 없음) 대기열에 두고 2초 뒤 마저 보낸다
function tellKeepLeft(w, head) {
  head.leftN = (head.leftN || 0) + 1; if (!tellLeftOf(w, head) || head.leftN > 10) { tellUnsent(w, head); return; } // 열 번 해도 안 되면 뒤의 지시를 막지 않게 그만둔다
  head.nextAt = Date.now() + 2000; tellWhySet(w, head, 'screen');
}
function tellLeftOf(w, head) { const k = w.tellLeft; return !!k && k.term === w.term && k.text === head.text && k.inN === w.ptyInN; }
function tellDrop(w, head) { w.tellQueue = (Array.isArray(w.tellQueue) ? w.tellQueue : []).filter((x) => x !== head); }
// 끼워넣기(R36): 일하는 중인 턴에 Claude Code 대기열로 넣는다(READ.readSendBusy 의 tell 길: 판정 readCanSendBusy, 화면 확인, 같은 틱 Enter). 비동기, 작업 공간마다 하나씩.
// 아무것도 쓰지 못했으면 대기열에 남겨 5초 뒤 다시 본다. 글만 넣고 Enter 를 못 보냈으면(busy-unsent) 다음 번에 마저 보낸다(tellKeepLeft)
const TELL_BUSY_WHY = { waiting: 'waiting', draft: 'draft', rate: 'settling', 'busy-screen': 'screen', nosession: 'nosession', notclaude: 'nosession' };
function tellBusy(w, head) {
  w.tellSending = true;
  const done = (r) => {
    w.tellSending = false;
    if (!Array.isArray(w.tellQueue) || !w.tellQueue.includes(head)) return;
    if (r && r.ok === true) { tellDrop(w, head); tellSentOk(w, head, 'injected'); childLog('told', 'injected', w.id); return; }
    if (r && r.reason === 'busy-unsent') { tellKeepLeft(w, head); return; }
    head.nextAt = Date.now() + 5000;
    tellWhySet(w, head, (r && TELL_BUSY_WHY[r.reason]) || 'busy');
  };
  let pr;
  try { pr = READ.readSendBusy(w, head.text, { tell: true }); } catch { done(null); return; }
  Promise.resolve(pr).then(done, () => done(null));
}
// 하위 세션이 질문 도구로 기다리는데 사용자가 다른 지시를 했다(R21b, 사용자 결정 2026-12-28): 카드의 「답하지 않고 새 지시 먼저」와 같은 답으로 질문을 닫는다. 권한 확인 창에는 쓰지 않는다(w.ask 는 질문 도구뿐)
function tellCloseAsk(w) {
  if (!w.ask || ASK.askDoneOf(w).includes(w.ask.id) || !L.tellClosesAsk(w.ask, w.tellQueue)) return false;
  const r = OPEN.askAnswerFor(w, { askId: w.ask.id, action: 'chat' }, 'moved'); if (!r.ok) return false; // 못 닫았으면 카드가 남고 다음 번(2초)에 다시 본다
  childLog('told', 'ask-closed', w.id); return true;
}
// 기다리는 이어 지시를 보낸다(2초마다): 작업 공간마다 하나씩, 보낼 수 있을 때만. 기다린 시간이 L.tellWaitMs(mode)(예전·inject 30분, after 12시간)를 넘으면 버리고 마루에게 알린다.
// 고르는 순서(R36·R37): 대기열 앞에서부터 지금 넣을 수 있는 첫 지시. 같은 방식끼리는 순서를 지키고, 끼워넣기는 결과를 기다리는 after·예전 대기를 앞지른다
function pumpTells() {
  if (S.quitting) return;
  for (const w of wsOrder()) {
    if (!Array.isArray(w.tellQueue) || !w.tellQueue.length) continue;
    const now = Date.now();
    const parent = wsOf(w.parentId);
    if (w.tellSending) continue; // 화면을 확인하며 넣는 중
    if (!w.term) { w.tellLeft = null; // 옛 입력줄은 없어졌다: 넣다 만 지시도 다시 넣는다. 세션이 끝났다: 다음 지시는 원래 대화로 이어 열며 건넨다(갈래 요청은 그대로 갈래를 연다, 결과 메모는 줄기가 다시 뜰 때까지 둔다)
      const fk = w.tellQueue.find((x) => x.mode === 'fork');
      if (fk) { tellDrop(w, fk); const par = wsOf(w.parentId); if (par) forkLaunch(w, par, fk.text, fk.reqAt); continue; }
      for (const x of w.tellQueue.filter((m) => m.memo === true && now - m.at > L.tellWaitMs(m.mode))) tellDrop(w, x); // 줄기가 뜨지 않은 채 오래 남은 결과 메모는 버린다(대기 칸을 차지하지 않게)
      const head = w.tellQueue.find((x) => x.memo !== true);
      if (!head) continue;
      tellDrop(w, head);
      const r0 = tellDeliver(w, head.text, head.reqAt, head.mode);
      tellLogSet(w, head.reqAt, r0, null);
      if (r0 === 'refused' && parent) setChildNote(parent, { kind: 'refused', reason: 'tell-gone' });
      else if (r0 !== 'refused' && head.ans) kidAnsweredNote(head.ans.parentId, w, head.ans.q, head.ans.a);
      continue;
    }
    for (const x of w.tellQueue.slice()) {
      if (now - x.at > L.tellWaitMs(x.mode)) { if (w.tellLeft && w.tellLeft.text === x.text) { tellUnsent(w, x); continue; } tellDrop(w, x); tellLogSet(w, x.reqAt, 'timeout', x.why); if (parent && x.memo !== true) setChildNote(parent, { kind: 'refused', reason: 'tell-timeout' }); }
    }
    if (tellCloseAsk(w)) continue; // 질문을 닫았다: 턴이 끝나면 다음 번에 넣는다
    const paths = {}; let shown = false;
    const left = w.tellLeft ? w.tellQueue.find((x) => x.text === w.tellLeft.text) : null; // 넣다 만 지시가 입력줄에 있다: 그것부터 끝낸다(다른 지시가 앞질러 그 글을 맡아 두지 않게)
    if (!left) w.tellLeft = null;
    else if (!tellLeftOf(w, left)) { tellUnsent(w, left); continue; } // 그 뒤 다른 입력이 있었다: 사용자가 보냈거나 고쳤을 수 있어 다시 넣지 않는다
    for (const head of left ? [left] : w.tellQueue.slice()) {
      if (head.mode === 'fork') { // 갈래 요청: 줄기가 턴의 끝에 있으면 연다(R38). 대기열의 다른 지시와 순서를 다투지 않는다
        if (!forkReady(w)) continue;
        tellDrop(w, head); const par = wsOf(w.parentId); if (par) forkLaunch(w, par, head.text, head.reqAt);
        continue;
      }
      const k = head.mode === 'inject' ? 'inject' : 'seq'; // after 와 예전 요청은 같은 길(tellPath)이라 한 줄로 순서를 지킨다
      if (Number.isFinite(head.nextAt) && now < head.nextAt) { if (!paths[k]) paths[k] = { path: 'wait', why: head.why === 'checking' ? 'screen' : head.why }; continue; } // 쉬는 지시 뒤의 같은 방식 지시가 앞지르지 않게
      const p = paths[k] || (paths[k] = tellPathOf(w, head.mode || null));
      if (p.path === 'wait') { if (shown) head.noted = true; shown = true; tellWhySet(w, head, p.why); continue; } // 화면 알림은 기다리는 첫 지시 하나만(기록·까닭은 모두 고친다)
      if (p.path === 'screen') { tellScreen(w, head); break; }
      if (p.path === 'busy') { tellBusy(w, head); break; }
      tellDrop(w, head);
      if (tellWrite(w, head.text)) tellSentOk(w, head); else tellLogSet(w, head.reqAt, 'refused', null);
      break;
    }
  }
}

// ---- 자동 깨움(R26): 안 읽은 하위 세션 보고가 있고 마루가 쉬고 있으면 고정 문장 하나를 보내 턴을 연다. 보고 글은 UserPromptSubmit 훅(child-reports.sh)이 미검증 데이터로 붙인다 ----
// 마루 입력줄에 Enter 를 누르는 길은 이것 하나다(R14 의 예외). 보내는 글은 앱의 고정 문장뿐이고, 사용자 초안이 있거나 일하는 중이면 기다린다
function maybeWake(w, newestAt) {
  const now = Date.now();
  if (newestAt > 0 && newestAt <= (w.wokeFor || 0)) return; // 이미 이 보고로 깨웠다(가장 흔한 경우: 상태를 읽지 않는다)
  if (w.wakeSending || (Number.isFinite(w.wakeNextAt) && now < w.wakeNextAt)) return; // 화면 확인 길로 넣는 중이거나, 앞 화면 확인이 실패해 잠시 쉰다
  // 갈 길(L.wakePath): 앞 턴이 답으로 끝난 idle 이면 바로 쓰고, 끊긴 턴·시작 전(되살린 pty)·답 뒤 입력이면 화면에서 빈 입력줄 상자를 확인하고 넣는다.
  // 화면 확인 길은 쓰던 글을 지우지 않으므로(상자에 글이 있으면 보내지 않는다) 초안 추측(w.draft)으로 막지 않는다
  let route = 'wait';
  if (w.term) { try { route = L.wakePath(READ.readCtxOf(w, now)); } catch { route = 'wait'; } }
  if (!L.wakeDue({ on: S.approved.autoWake !== false, hasTerm: !!w.term, canSend: route !== 'wait', draft: route === 'direct' && w.draft === true, newestAt, wokeFor: w.wokeFor || 0,
    lastWakeAt: w.lastWakeAt, recent: w.wakeRecent, nowMs: now })) return;
  const woke = () => {
    const t = Date.now();
    w.wokeFor = newestAt; w.lastWakeAt = t; w.wakeRecent = [...(Array.isArray(w.wakeRecent) ? w.wakeRecent : []).filter((x) => t - x < 3600 * 1000), t].slice(-L.WAKE_HOUR_MAX);
    childLog('woke', route === 'screen' ? 'reports-screen' : 'reports', w.id);
  };
  if (route === 'screen') {
    w.wakeSending = true;
    const done = (r) => {
      w.wakeSending = false;
      if (r && r.ok === true) { woke(); return; }
      if (r && r.reason === 'force-unsent') { woke(); childLog('refused', 'wake-unsent', w.id); return; } // 글은 넣었지만 Enter 는 못 보냈다: 다시 넣지 않고 간격·시간당 상한에 센다(입력줄에 남은 문장을 사용자가 본다)
      // 화면 확인 실패(사용자가 입력줄에 쓰는 중 등)·일하는 중: 같은 보고에 대해 10초에서 두 배씩 5분까지 늘려 다시 본다(화면 요청·실패 기록이 쌓이지 않게)
      const n = w.wakeFailFor === newestAt ? (w.wakeFails || 0) + 1 : 1; w.wakeFailFor = newestAt; w.wakeFails = n;
      w.wakeNextAt = Date.now() + Math.min(WAKE_SCREEN_RETRY_MS * 2 ** (n - 1), WAKE_SCREEN_RETRY_MAX_MS);
    };
    let pr;
    try { pr = READ.readSendChecked(w, L.wakeText(WS.curLang()), (cx) => L.readCanSendScreen(cx), { plain: true, screen: true, tell: true }); } catch { done(null); return; }
    Promise.resolve(pr).then(done, () => done(null));
    return;
  }
  const data = '\x1b[200~' + L.wakeText(WS.curLang()) + '\x1b[201~\r'; // 고정 문장 + Enter
  try { TUI.write(w, data, 'wake'); } catch { return; }
  w.typedN = (w.typedN || 0) + 1; w.draft = L.draftStep(w.draft, data); w.readSendAt = now;
  woke();
}
const WAKE_SCREEN_RETRY_MS = 10000; const WAKE_SCREEN_RETRY_MAX_MS = 5 * 60 * 1000;
// ---- 자동 완료(R27): 마지막 보고 뒤 10분 동안 아무 입력이 없고, 질문·백그라운드 일·대기 지시가 없는 하위 세션을 완료로 옮긴다(30초마다). 지금 보는 세션은 옮기지 않는다 ----
let autoDoneBusy = false;
// 시작 멈춤 판정(child R34): 2초 반복에서 부른다. 훅 기록이 한 번 보이면 그 pty 는 더 보지 않는다(startSeen)
// @MX:SPEC docs/specs/child-sessions.md
function startStuckSweep() {
  if (!ROOT) return;
  const now = Date.now();
  for (const w of wsOrder()) {
    if (w.origin !== 'child' || w.startSeen === true || (!w.term && w.startStuck !== true && w.startWait !== true)) continue;
    const record = !!w.term && ST.readAgentState(w) !== null;
    if (record) w.startSeen = true;
    const c = { child: true, done: w.done === true, fx: !!w.fx, hasTerm: !!w.term, handoff: w.startHandoff === true, hooked: ST.sessionHooked(w), record, startedAt: w.startedAt, nowMs: now };
    if (record || !w.term || w.done === true) w.startAsk = false; else if (L.startProbeDue(c)) startAskProbe(w);
    const stuck = L.startStuckJudge(c) || w.startAsk === true; const wait = !stuck && L.startWaitJudge(c); // 시작 질문이 화면에 보이면 90초를 기다리지 않는다
    if (stuck === (w.startStuck === true) && wait === (w.startWait === true)) continue;
    const resumed = record && w.startNoted === true && !stuck; // 멈췄다고 알린 세션에 첫 턴이 시작됐다
    w.startStuck = stuck; w.startWait = wait; WS.wsChanged(true);
    const par = wsOf(w.parentId);
    if (resumed && par) setChildNote(par, { kind: 'start-resumed', title: w.title });
    if (!stuck || w.startNoted === true) continue;
    w.startNoted = true; // 같은 pty 에서 한 번만 알린다
    childLog('warn', 'start-stuck', w.id);
    if (par) setChildNote(par, { kind: 'start-stuck', title: w.title });
    try { if (startWaiting(w)) require('./notices').startStuck(w); } catch { /* 알림이 실패해도 표시는 그대로 */ }
  }
}
// 시작 질문 살피기(R34a): 첫 턴이 안 열린 하위 세션의 화면에 폴더 신뢰 질문이나 선택 창이 떠 있는지 본다. 폴더 신뢰 질문이면 앱이 「예」를 고르고(R34b), 다른 질문에는 쓰지 않는다. 화면을 못 읽으면 앞 값을 둔다
async function startAskProbe(w) {
  if (w.startProbing) return;
  const term = w.term; w.startProbing = true;
  try { const snap = await READ.readSnapOf(w); if (snap && w.term === term && w.startSeen !== true) { w.startBox = L.promptBoxCheck(snap).ok; w.startAsk = !(await trustAuto(w, snap)) && L.termPick(snap).ok; } } catch { /* 다음 점검에서 다시 */ } finally { w.startProbing = false; }
}
// 신뢰 질문에 「예」 넣기(R34b): pty 마다 3번까지. 세 번 다 안 되면 false 를 돌려줘 카드와 알림으로 넘긴다
const TRUST_TRIES = 3; const TRUST_AGAIN_MS = 5000;
async function trustAuto(w, snap) {
  if (!L.termTrust(snap).ok || (w.trustTries || 0) >= TRUST_TRIES) return false;
  if (Date.now() - Math.max(w.startPickAt || 0, w.ptyInAt || 0) < TRUST_AGAIN_MS) return true; // 방금 입력이 갔다(앱·카드·사용자): 화면이 덜 바뀐 동안 Enter 를 또 넣으면 다음 창의 기본값이 눌린다
  if (await ASK.trustYes(w)) childLog('info', 'trust-yes', w.id);
  return true; // 넣었거나 다음 점검(2초)에서 다시 해 본다
}
// 시작 질문에 사용자의 답을 기다리는 중인가: 멈춤으로 가려졌고 Claude 가 아직 앞에 있다(「아니요」로 끝나 셸만 남은 세션은 뺀다)
// 빈 입력줄이 보이면(startBox) 질문이 아니라 지시만 안 들어간 것이다: 답 대기로 잠그지 않고 읽기 입력창에서 첫 글을 보낼 수 있게 둔다. 카드에서 답한 직후 10초도 뺀다(첫 훅 기록을 기다리는 중)
function startWaiting(w) { return w.startStuck === true && w.startBox !== true && !(Date.now() - (w.startPickAt || 0) < 10000) && w.startSeen !== true && w.done !== true && !!w.term && L.isClaudeFront(OPEN.termProc(w), w.claudeProc); }
async function autoDoneSweep() {
  if (!ROOT || autoDoneBusy || S.quitting || S.approved.autoDone === false) return;
  autoDoneBusy = true;
  try {
    const kids = wsOrder().filter((w) => w.parentId && w.done !== true && !w.fx && w.term);
    for (const id of [...doneJudged.keys()]) if (!kids.some((w) => w.id === id)) doneJudged.delete(id); // 완료·닫힌 세션의 판정 기억은 버린다
    const byParent = new Map(); const uid = process.getuid(); const now = Date.now(); const asked = kidAskedList();
    for (const w of kids) {
      if (!byParent.has(w.parentId)) {
        const latest = new Map(); const base = path.join(STATE_DIR(w.space), 'reports', w.parentId);
        for (const dir of [base, path.join(base, 'read')]) for (const r of await L.readReportsDir({ dir, fsp: fs.promises, uid, nowMs: now })) { const b = latest.get(r.from); if (!b || r.at > b.at) latest.set(r.from, r); } // 「답함」 표지가 최신이면 답을 받아 다시 일할 차례다(autoDoneDue 가 거부)
        byParent.set(w.parentId, latest);
      }
      const r = byParent.get(w.parentId).get(w.id); if (!r || wsOf(w.id) !== w) continue;
      const ask = !!r.surf && !asked.includes(r.name) && !!L.kidAskOf(r.surf);
      const cOf = (judge) => ({ on: S.approved.autoDone !== false, w, state: ST.wsState(w), report: r, ask, active: S.activeId === w.id, nowMs: Date.now(), judge });
      if (!L.autoDoneQuiet(cOf(null))) continue;
      const judge = Array.isArray(r.tasks) ? null : await judgeDone(w, r); // 보고에 일 목록이 없으면 대화를 모델이 읽고 판정한다(R30, 보고 한 건에 한 번)
      if (wsOf(w.id) !== w || !L.autoDoneDue(cOf(judge))) continue; // 판정을 기다리는 사이 바뀐 상태로 다시 본다
      const d = await markDone(w.id, { inAt: Math.max(w.toldAt || 0, w.readSendAt || 0, w.ptyInAt || 0) });
      if (d.ok) { w.autoDone = true; childLog('done', 'auto', w.id); const par = wsOf(w.parentId); if (par) setChildNote(par, { kind: 'auto-done', title: w.title }); }
    }
  } catch { /* 다음 번에 */ } finally { autoDoneBusy = false; }
}

// 목록 없는 보고의 완료 판정(child R30): 하위 세션 대화 기록 꼬리(없으면 보고 글)를 작은 모델에 주고 일 목록을 받는다.
// 보고 한 건(같은 at)에 한 번만 돌린다. 실패·시간 초과·모양 틀림은 null(완료하지 않는다)로 기억한다
const DONE_JUDGE_TIMEOUT_MS = 90 * 1000;
const doneJudged = new Map(); // 작업 공간 id -> { at, tasks }
async function judgeDone(w, r) {
  const c = doneJudged.get(w.id); if (c && c.at === r.at) return c.tasks;
  doneJudged.set(w.id, { at: r.at, tasks: null });
  if (TEST_UI || !ROOT) return null;
  const bin = await SYS.resolveClaude(); if (!bin) return null;
  const f = ST.talkFileOf(ST.talkSid(w, true), w.space); const t = f ? L.readRegular(f, L.DONE_JUDGE_TALK_BYTES, true) : null;
  const prompt = L.doneJudgePrompt({ talkText: t && t.text, reportText: r.text, lang: WS.curLang() });
  const out = await new Promise((resolve) => {
    let buf = ''; let child = null; let done = false;
    // 결과 JSON 에서 사용량을 토큰 장부에 적고 결과 글만 돌려준다(SYS.tokenNote). 글은 예전 상한(16384자)으로 자른다
    const fin = (ok) => { if (done) return; done = true; clearTimeout(timer); try { child && child.exitCode === null && child.kill('SIGKILL'); } catch { /* 이미 끝남 */ } const text = SYS.tokenNote('done-judge', 'haiku', buf, ok ? 0 : 1, prompt).slice(0, 16384); resolve(ok ? text : null); };
    const timer = setTimeout(() => fin(false), DONE_JUDGE_TIMEOUT_MS);
    try {
      const work = path.join(os.homedir(), '.maru-work'); fs.mkdirSync(work, { recursive: true, mode: 0o700 }); // 저장소 밖 빈 폴더: 어느 CLAUDE.md 도 싣지 않는다
      child = require('child_process').spawn(bin, ['-p', '--model', 'haiku', '--output-format', 'json', '--no-session-persistence', '--permission-mode', 'dontAsk', '--tools', '', '--strict-mcp-config', '--setting-sources', ''],
        { cwd: work, stdio: ['pipe', 'pipe', 'ignore'], env: { ...SYS.childEnv(true), AGENT_REFLECTING: '1' } }); // AGENT_REFLECTING: 마루 훅이 이 실행을 기록·회고하지 않는다
      child.stdout.on('data', (d) => { if (buf.length < 16384 * 4 + 65536) buf += d.toString('utf8'); });
      child.on('error', () => fin(false)); child.on('close', (code) => fin(code === 0));
      child.stdin.on('error', () => { /* 일찍 끝나면 무시 */ });
      child.stdin.end(prompt);
    } catch { fin(false); }
  });
  const tasks = L.parseDoneJudge(out);
  const cur = doneJudged.get(w.id); if (cur && cur.at === r.at) cur.tasks = tasks;
  childLog('judge', tasks ? (L.tasksAllDone(tasks) ? 'done' : 'open') : 'fail', w.id);
  return tasks;
}

// ---- 완료: 하위 세션의 pty 를 끊고 띠 아래 「완료」 묶음으로 옮긴다. 원래 대화(claudeSid)는 남겨 다시 열면 이어 연다 ----
// 마지막 보고 한 건을 요약으로 남긴다(보고 폴더는 20개만 남기므로). 읽은 보고(read/)와 아직 안 읽은 보고를 모두 본다
async function lastReportOf(w) {
  if (!ROOT || !w.parentId) return '';
  const base = path.join(STATE_DIR(w.space), 'reports', w.parentId); const uid = process.getuid(); let best = null;
  for (const dir of [base, path.join(base, 'read')]) {
    const list = await L.readReportsDir({ dir, fsp: fs.promises, uid, nowMs: Date.now() });
    for (const r of list) if (r.from === w.id && !r.answered && (!best || r.at > best.at)) best = r;
  }
  return best ? L.doneReportText(best.text) : '';
}
// @MX:ANCHOR [child-done] 완료로 옮기기: pty 를 끊고 대화 id·마지막 보고를 남긴다
// @MX:SPEC docs/specs/child-sessions.md
async function markDone(id, auto) { // auto: 자동 완료(R27)의 { inAt: 판정 때의 마지막 입력 시각 }
  const w = wsOf(id);
  if (!w || w.fx) return { ok: false, reason: 'invalid' };
  const busy = () => !L.doneAllowed(w, ST.wsState(w)) || (Array.isArray(w.tellQueue) && w.tellQueue.some((x) => x.memo !== true)); // 보낼 이어 지시가 남아 있으면 완료하지 않는다(말없이 버리지 않는다). 갈래 결과 메모는 완료를 막지 않는다
  if (busy()) return { ok: false, reason: w.done === true ? 'invalid' : 'busy' };
  const told0 = w.toldAt || 0;
  const rep = await lastReportOf(w);
  if (wsOf(id) !== w) return { ok: false, reason: 'invalid' };
  if (busy() || (w.toldAt || 0) !== told0) return { ok: false, reason: 'busy' };
  if (auto && (S.activeId === id || Math.max(w.toldAt || 0, w.readSendAt || 0, w.ptyInAt || 0) !== auto.inAt)) return { ok: false, reason: 'busy' }; // 판정 뒤 사용자가 그 세션을 골랐거나 입력했다 // 보고를 읽는 사이 이어 지시가 왔다: 방금 보낸 일을 끊지 않는다
  const sid = w.term ? OPEN.wsSessionUuid(w) : null; if (L.validSessionUuid(sid) && sid !== w.claudeSid) { w.claudeSid = sid; w.claudeSidAt = Date.now(); } // 탭 안에서 /resume·/clear 했으면 마지막 세션으로
  WS.killPty(w); w.exited = false; w.tellQueue = []; w.fellBack = false; w.tellLeft = null;
  w.done = true; w.doneAt = Date.now(); w.finalReport = rep;
  w.pendingResume = L.validSessionUuid(w.claudeSid) ? w.claudeSid : null; // 다시 열면(행을 누르거나 이어 지시) 원래 대화로
  if (w.fork === true) forkMemo(w); // 갈래(R38): 줄기에 결과 메모
  if (S.activeId === id) { const p = wsOf(w.parentId); const rest = wsOrder().filter((x) => x.done !== true); S.activeId = p && p.done !== true ? p.id : rest.length ? rest[0].id : null; }
  WS.wsChanged(true);
  return { ok: true };
}
function unmarkDone(id, activate) {
  const w = wsOf(id);
  if (!w || w.done !== true) return { ok: false, reason: 'invalid' };
  w.done = false; w.doneAt = null; w.autoDone = false; // finalReport 는 남긴다(다음 완료 때 바뀐다)
  if (activate) WS.activate(id);
  WS.wsChanged(true);
  return { ok: true };
}
// 30일이 지난 완료 세션은 「지난 대화」로 옮긴다(원래 대화 기록이 남아 있을 때만 그 목록에 들어간다)
function sweepDone() {
  let changed = false;
  for (const w of wsOrder()) {
    if (w.done !== true || !L.doneExpired(w, Date.now()) || w.term || w.id === S.activeId) continue;
    OPEN.pastRemember(w); const tsid = ST.talkSid(w); ST.removeStateFile(w); ST.removeTalkFile(w, tsid); WS.dropPromptFile(w); // 닫기(closeWorkspace)와 같은 정리
    wss.delete(w.id); reportSum.delete(w.id); ST.pasteForgetWs(w.id); READ.forgetWs(w.id); changed = true;
  }
  if (changed) WS.wsChanged(true);
}
// ---- 하위 세션 질문(R21): 마루 화면의 입력창 위 띠에서 하위 세션이 남긴 선택지에 답한다. 누르면 확인 없이 그 세션에만 보낸다(사용자 결정 2026-12-14) ----
// 선택지는 보고 파일의 화면 블록을 main 이 다시 해석해 정한다. 렌더러는 (보고 이름, 번호)만 보낸다
const KID_ASK_TTL_MS = L.KID_ASK_TTL_MS; const KID_ASKED_MAX = 50;
const kidAskedFile = () => path.join(app.getPath('userData'), 'child-asked.json'); // 답한 보고 이름(같은 질문에 두 번 보내지 않는다)
let kidAsked = null;
function kidAskedList() {
  if (kidAsked) return kidAsked;
  try { const o = JSON.parse(fs.readFileSync(kidAskedFile(), 'utf8')); kidAsked = Array.isArray(o) ? o.filter((x) => typeof x === 'string' && x.length <= 120).slice(-KID_ASKED_MAX) : []; } catch { kidAsked = []; }
  return kidAsked;
}
function kidAskedAdd(name) {
  kidAsked = [...kidAskedList().filter((x) => x !== name), name].slice(-KID_ASKED_MAX);
  if (PERSIST) { const f = kidAskedFile(); const tmp = f + '.' + crypto.randomBytes(4).toString('hex'); try { fs.writeFileSync(tmp, JSON.stringify(kidAsked), { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, f); } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } } }
}
// 닫힌 질문의 기록 줄(R21c): 앱 사용자 데이터에 둔다(0600, 60개, 7일). 마루의 그 대화에만 보인다
const kidLogFile = () => path.join(app.getPath('userData'), 'child-asklog.json');
let kidLog = null; const kidOpen = new Map(); // 마루 id -> 보이던 보고 선택지(사라지면 까닭을 가른다)
function kidLogList() {
  if (!kidLog) { try { kidLog = L.kidLogClean(JSON.parse(fs.readFileSync(kidLogFile(), 'utf8')), Date.now()); } catch { kidLog = []; } }
  return kidLog;
}
function kidLogPut(par, it, how, a) {
  const sid = it.sid || (par ? ST.talkSid(par, true) : null); if (!par || !sid) return;
  kidLog = L.kidLogAdd(kidLogList(), { id: it.id, p: par.id, sid, how, title: it.title, q: it.q, a, opts: it.opts, at: it.at }, Date.now());
  kidLogSave();
}
function kidLogSave() {
  if (PERSIST) { const f = kidLogFile(); const tmp = f + '.' + crypto.randomBytes(4).toString('hex'); try { fs.writeFileSync(tmp, JSON.stringify(kidLog), { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, f); } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } } }
}
// 질문 도구 카드를 닫았다(open-past.js askAnswerFor 가 부른다). 터미널에서 답하기는 남기지 않는다
function kidLogForm(w, ask, how, answers) {
  if (!w.parentId) return;
  const t = how === 'moved' ? L.kidAskTold(w.toldText, ask.questions.flatMap((x) => (Array.isArray(x.options) ? x.options : []).map((o) => o && o.label))) : ''; if (t) { how = 'answered'; answers = [{ value: t }]; } // 답을 지시로 보냈다
  kidLogPut(wsOf(w.parentId), { id: 'form:' + ask.id, title: w.title, q: ask.questions.map((x) => x.question).join(' / '), at: Math.round((ask.at || 0) * 1000) }, how, answers.map((x) => x.value).join(' / '));
}
// 답 파일을 훅이 받지 못했다(ask.js askAckPoll 의 lost): 닫힌 것이 아니니 줄을 거둔다
function kidLogDrop(id) { if (kidLogList().some((x) => x.id === id)) { kidLog = kidLog.filter((x) => x.id !== id); kidLogSave(); } }
const kidLogOf = (parentId) => { const par = wsOf(parentId); return par ? L.kidLogView(kidLogList(), parentId, ST.talkSid(par, true), Date.now()) : []; };
// @MX:ANCHOR [child-asks] 마루 작업 공간의 하위 세션들이 남긴, 아직 답하지 않은 질문
// @MX:SPEC docs/specs/child-sessions.md
async function kidAsks(parentId) {
  if (!ROOT || !wsOf(parentId)) return [];
  const kids = wsOrder().filter((w) => w.parentId === parentId && w.done !== true && !w.fx);
  if (!kids.length) return [];
  const base = path.join(STATE_DIR(wsOf(parentId).space), 'reports', parentId); const uid = process.getuid(); const now = Date.now(); const latest = new Map();
  for (const dir of [base, path.join(base, 'read')]) {
    for (const r of await L.readReportsDir({ dir, fsp: fs.promises, uid, nowMs: now })) { const b = latest.get(r.from); if (!b || r.at > b.at) latest.set(r.from, r); }
  }
  const asked = kidAskedList(); const out = [];
  for (const w of kids) {
    // 하위 세션이 질문 도구(AskUserQuestion)로 기다리는 중이면 그 질문 카드를 그대로 마루 화면에 올린다(R21a). w.ask 는 ask.js 가 pid 확인까지 마친 살아 있는 요청뿐이다
    if (w.ask && !ASK.askDoneOf(w).includes(w.ask.id) && L.askTimeLeftOk(w.ask.until, now / 1000)) { out.push({ kind: 'form', id: 'form:' + w.ask.id, ws: w.id, title: w.title, ask: L.askView(w.ask), at: Math.round((w.ask.at || 0) * 1000) }); continue; }
    if (startWaiting(w)) { out.push({ kind: 'start', id: 'start:' + w.id + ':' + w.ptyGen, ws: w.id, title: w.title, at: w.startedAt }); continue; } // 시작 질문에서 멈췄다(R34a): 답은 그 세션의 카드에서 한다
    const r = latest.get(w.id); // 하위 세션마다 최신 보고 하나만 본다. 그 뒤 새 보고·이어 지시·사용자 입력(일하는 중)이 있으면 지난 질문이다
    if (!r || r.answered || !r.surf || asked.includes(r.name) || now - r.at > KID_ASK_TTL_MS || Math.max(w.toldAt || 0, w.readSendAt || 0, w.ptyInAt || 0) > r.at) continue; // 보고 뒤에 그 세션에 무엇이든 입력했으면(직접 답함 포함) 지난 질문
    if (w.term && tellPathOf(w).path === 'wait') continue;
    const q = L.kidAskOf(r.surf); if (!q) continue;
    out.push({ id: r.name, ws: w.id, title: w.title, q: q.q, opts: q.opts, ...(q.notes ? { notes: q.notes } : {}), at: r.at });
  }
  const old = kidOpen.get(parentId) || []; const sid = ST.talkSid(wsOf(parentId), true);
  const seen = out.filter((x) => !x.kind).map((x) => ({ ...x, sid: (old.find((y) => y.id === x.id) || {}).sid || sid })); // sid: 그 질문이 처음 보인 마루 대화(/clear 뒤의 새 대화에 옛 질문의 줄을 두지 않는다)
  const g = L.kidAskGone(old, seen.map((x) => x.id), kidAskedList(), (id) => { const w = kids.find((x) => x.id === id); const r = latest.get(id); return w ? { toldAt: w.toldAt, saidAt: w.saidAt, inAt: Math.max(w.readSendAt || 0, w.ptyInAt || 0), last: r ? r.name : '', lastAt: r ? r.at : 0 } : null; });
  for (const p of g.moved) { const t = L.kidAskTold((wsOf(p.ws) || {}).toldText, p.opts); kidLogPut(wsOf(parentId), p, t ? 'answered' : 'moved', t); }
  kidOpen.set(parentId, [...seen, ...g.keep]);
  return out;
}
// 답을 보낸 뒤 마루가 다음 입력 때 알 수 있게 그 하위 세션 이름으로 「답함」 표지를 보고 폴더에 남긴다(보고로 세지 않는다)
function kidAnsweredNote(parentId, w, q, a) {
  const par = wsOf(parentId); if (!par || typeof par.reqKey !== 'string' || !/^[0-9a-f]{64}$/.test(par.reqKey)) return; // 마루 pty 의 키로 서명한다(키가 없으면 남기지 않는다)
  const dir = path.join(STATE_DIR(par.space), 'reports', parentId); let now = Date.now(); let f = '';
  for (let k = 0; k < 5; k++, now++) { f = path.join(dir, now + '-' + w.id + '.json'); if (!fs.existsSync(f)) break; } // 같은 밀리초의 실제 보고를 덮어쓰지 않는다
  const qq = String(q).slice(0, 300); const aa = String(a).slice(0, 120); const tmp = f + '.tmp' + crypto.randomBytes(4).toString('hex');
  const body = { v: 1, from: w.id, at: now, bg: 0, text: '', answered: { q: qq, a: aa, mac: L.kidAnswerMac(par.reqKey, w.id, now, qq, aa) } };
  try { fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600, flag: 'wx' }); if (!fs.existsSync(f)) fs.renameSync(tmp, f); else fs.unlinkSync(tmp); } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } }
}
async function kidAnswer(parentId, id, idx) {
  if (typeof id !== 'string' || !Number.isInteger(idx) || S.quitting) return { ok: false, reason: 'invalid' };
  const it = (await kidAsks(parentId)).find((x) => x.id === id);
  const w = it ? wsOf(it.ws) : null;
  if (!it || it.kind === 'form' || it.kind === 'start' || !w || w.parentId !== parentId) return { ok: false, reason: 'gone' };
  const opt = it.opts[idx]; if (typeof opt !== 'string') return { ok: false, reason: 'invalid' };
  if (kidAskedList().includes(id)) return { ok: false, reason: 'gone' }; // 기다리는 사이 다른 누름이 먼저 보냈다
  kidAskedAdd(id); // 보내기 전에 적는다: 두 번 눌러도 한 번만 간다
  const r = tellDeliver(w, opt); // 선택지 글 그대로(마루 머리말 없이). 끊겼으면 원래 대화로 이어 연다
  if (r === 'refused' || r === 'full') { kidAsked = kidAskedList().filter((x) => x !== id); return { ok: false, reason: 'refused' }; } // 못 보냈으면 다시 누를 수 있게 둔다
  w.toldAt = Date.now();
  if (r === 'queued') { const q = w.tellQueue[w.tellQueue.length - 1]; if (q) q.ans = { parentId, q: it.q, a: opt }; } else kidAnsweredNote(parentId, w, it.q, opt); // 대기한 답은 실제로 보낼 때 표지를 남긴다
  childLog('told', 'ask-' + r, id); const qa = r === 'queued' ? w.tellQueue[w.tellQueue.length - 1] : null; const par = wsOf(parentId);
  if (par && !(qa && qa.why === 'checking')) { if (qa) qa.noted = true; setChildNote(par, { kind: r === 'queued' ? 'tell-queued' : 'told', title: w.title, why: qa ? qa.why : null }); } // checking: 결과는 pumpTells 가 알린다
  kidLogPut(par, it, 'answered', opt);
  WS.wsChanged(true);
  return { ok: true, log: kidLogOf(parentId) };
}
ipcMain.handle('kidask:list', async (e, parentId) => (SYS.wsFrom(e, parentId) ? { ok: true, list: await kidAsks(parentId), log: kidLogOf(parentId) } : { ok: false }));
ipcMain.handle('kidask:answer', (e, parentId, id, idx) => (SYS.wsFrom(e, parentId) ? kidAnswer(parentId, id, idx) : { ok: false, reason: 'invalid' }));
ipcMain.handle('ws:done', (e, id) => (SYS.wsFrom(e, id) ? markDone(id) : { ok: false, reason: 'invalid' }));
ipcMain.handle('ws:undone', (e, id, activate) => (SYS.wsFrom(e, id) ? unmarkDone(id, activate === true) : { ok: false, reason: 'invalid' }));

// 하위 세션을 만들고(마루 뒤에 들여써서) 시작한다. 래퍼를 쓸 수 있으면 프롬프트 파일(래퍼가 읽고 지운다), 아니면 입력줄에만 채우고 Enter 는 사용자가 누른다
// by: 'user' = 사용자가 직접 연 것(열기 창). 맡길 내용이 비면 전달 파일을 만들지 않고 보통의 빈 세션으로 시작한다(마루의 요청은 늘 비어 있지 않다)
// auto: 확인 창 없이 연 경우 { dir, team, missing, why } (알림 문구용)
// @MX:ANCHOR [child-launch] 작업 공간을 만들고 프롬프트를 전달한다
// @MX:SPEC docs/specs/child-sessions.md
function launchChild(parent, req, real, name, squad, by, auto) {
  let file = null;
  const text = L.childPromptText(WS.curLang(), req.prompt, by);
  if (text && ST.claudeWrapper()) file = L.writeChildPromptFile({ dir: PROMPT_DIR(parent.space), text, rand: () => crypto.randomBytes(8).toString('hex'), fsx: fs, uid: process.getuid() });
  if (!file && text && ST.claudeWrapper()) childLog('warn', 'prompt-file', name);
  const w = WS.addWorkspace(real, req.title, null, false, { parentId: parent.id, space: parent.space, project: req.project, origin: 'child', squad: ST.claudeWrapper() ? squad : null, by }); // 래퍼를 못 쓰는 경우(입력줄에만 채움)에는 팀을 적용할 수 없다
  w.expectClaude = true; w.autoStart = true; w.childPromptFile = file; w.childBrief = req.prompt; // childBrief: 시작 순간 래퍼를 못 쓰게 되면 같은 내용을 입력줄에 채우려고 시작 전까지만 들고 있는다
  if (WS.wsCollapsed().includes(parent.id)) READ.setWsCollapsed(L.expandParent(WS.wsCollapsed(), parent.id)); // 하위 세션은 숨긴 채 시작하지 않는다
  setBudget(L.recordLaunch(budget.list, Date.now()));
  childLog('opened', auto ? 'noask' : file || !text ? 'auto' : 'paste', name); // noask: 확인 창 없이 열었다
  if (auto) setChildNote(parent, { kind: 'auto', title: w.title, dir: auto.dir, team: auto.team || null, missing: auto.missing || null, why: auto.why || null, first: auto.first === true });
  else setChildNote(parent, { kind: file || !text ? 'opened' : 'paste', title: w.title });
  WS.wsChanged(true);
  L.cleanStalePromptFiles({ dir: PROMPT_DIR(parent.space), nowMs: Date.now(), fsx: fs, uid: process.getuid() });
  const plan = L.childBriefPlan({ hasFile: !!file, text });
  if (plan.pasteNow) { const b = w.childBrief; w.childBrief = null; prefillChild(w, b); } else if (!plan.keepBrief) w.childBrief = null; // 파일이 있으면 시작 순간까지 내용을 들고 있는다(래퍼를 못 쓰게 되면 spawnPty 가 입력줄에 채운다)
  return w;
}
const PREFILL_TIMEOUT_MS = 90000;
// 입력줄에 채운다(Enter 없음). 기다리는 판단은 fillStep(순수). 사용자가 그 사이 입력하면 그만둔다. 내용은 동의 창에서 이미 전부 보여 준 것이다
async function prefillChild(w, prompt) {
  const text = L.childPromptText(WS.curLang(), prompt, w.by);
  if (!text) return;
  const t0 = Date.now(); const typed0 = w.typedN || 0;
  const note = (kind) => setChildNote(wsOf(w.parentId) || wsOrder().find((x) => L.maruEligible(x)), { kind, title: w.title });
  for (;;) {
    const exists = wss.get(w.id) === w;
    const d = L.fillStep({ elapsedMs: Date.now() - t0, timeoutMs: PREFILL_TIMEOUT_MS, exists, active: true, hasTerm: !!w.term, state: exists ? ST.wsState(w) : 'exited', claudeOnly: true,
      claudeUp: WS.claudeUpNow(w), bracketed: w.bracketed === true, quietMs: Date.now() - (w.lastOutputAt || 0), procName: OPEN.termProc(w), typed: (w.typedN || 0) > typed0 });
    if (exists && w.term && w.readOn === true && d.do !== 'abort' && d.do !== 'cancel') { // 읽기 화면이 켜져 있다: 터미널에 쓰지 않고 그 세션의 입력창 위 띠로 남긴다(여러 줄 그대로)
      if (OPEN.deliverPrompt(w, text, { lines: true }).ok) setChildNote(wsOf(w.parentId) || wsOrder().find((x) => L.maruEligible(x)), { kind: 'held', title: w.title }); else note('prefill');
      return;
    }
    if (d.do === 'abort' || d.do === 'cancel' || d.do === 'busy') return;
    if (d.do === 'stash') { note('prefill'); return; }
    if (d.do === 'fill') {
      if (!w.term || OPEN.shellFront(w) || !w.bracketed) { note('prefill'); return; }
      TUI.write(w, '\x1b[200~' + text + '\x1b[201~', 'sub'); w.typedN = (w.typedN || 0) + 1; w.draft = true; // 붙여넣기로 감싸 Enter 없이 입력줄에만(ESC 는 이미 걸러졌다)
      return;
    }
    await OPEN.delay(OPEN.READY_POLL_MS);
  }
}
// ---- 사용자가 직접 여는 하위 세션(마루 작업 공간 아래) ----
// 폴더는 렌더러가 주지 않는다: main 이 연 폴더 선택창의 결과를 "초안"(한 번만 쓰는 토큰, 10분)에 담고, 렌더러는 표시용 문자열과 토큰만 받는다. 열기는 마루가 요청한 하위 세션과 같은 launchChild 로 만든다.
const subDrafts = new Map(); // token -> { parentId, real, display, expiresAt }
let subBusy = false; // 열기를 처리하는 중(폴더 선택창은 picking 을 쓴다)
const FAKE_SUB = !app.isPackaged && TEST_UI === 'subnew'; // 시험 전용: 폴더를 이미 고른 것으로 하고 지어낸 팀 둘을 보여 준다(디스크·선택창·세션 시작 없음)
function subParent(id) { const w = typeof id === 'string' ? wsOf(id) : null; return w && !w.fx && L.maruEligible(w) ? w : null; } // 마루가 요청한 하위 세션의 부모와 같은 자격
const subDisplay = (real) => L.shortenPath(real, os.homedir(), 60);
const rootKey = () => (ROOT ? approvalReal(ROOT) || '/' : null); // 마루 저장소 루트의 목록용 실제 경로. 구하지 못하면 '/' 로 봐 모든 폴더에 확인 창을 띄운다(안전한 쪽)
const isMaruRoot = (real) =>!!ROOT && L.isMaruRootDir(real, realDir(ROOT)); // 사용자가 연 하위 세션은 마루 자신의 폴더에서 열 수 없다(마루의 지침·훅이 자식으로 실행되지 않게). 마루가 요청한 경로에는 적용하지 않는다
ipcMain.handle('sub:prepare', async (e, parentId) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const w = subParent(parentId); if (!w) return { ok: false, reason: 'parent' };
  const wrapperOk = FAKE_SUB || !!ST.claudeWrapper();
  const teams = FAKE_SUB ? L.squadChoices(fakeSquads()) : wrapperOk ? L.squadChoices(await ST.readSquadsNow()) : []; // 래퍼를 못 쓰면 팀을 적용할 수 없다
  return { ok: true, title: w.title, squads: teams, noWrapper: !wrapperOk };
});
ipcMain.handle('sub:pick-folder', async (e, parentId) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const w = subParent(parentId); if (!w) return { ok: false, reason: 'parent' };
  if (FAKE_SUB) { const real = path.join(os.homedir(), 'work', 'api-server'); const token = crypto.randomBytes(16).toString('hex'); L.subDraftAdd(subDrafts, { token, parentId: w.id, real, display: subDisplay(real), nowMs: Date.now() }); return { ok: true, token, display: subDisplay(real) }; }
  if (S.picking || S.closing || S.quitAsking || S.restarting || subBusy) return { ok: false, reason: 'busy' };
  S.picking = true;
  try {
    WS.showWindow();
    const opts = { title: WS.tr('dlg.pick.title'), buttonLabel: WS.tr('dlg.pick.ok'), defaultPath: os.homedir(), properties: ['openDirectory'] }; // 처음 위치는 사용자의 홈 폴더(부모의 폴더는 마루 자신의 폴더라서 그대로 열기만 눌러도 거기로 들어가 버린다)
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    const real = realDir(r.filePaths[0]); // 마루가 요청한 폴더와 같은 검증: 실제 경로, 내 폴더, 정규화된 절대 경로
    if (!real || !L.validAbsDir(real)) return { ok: false, reason: 'dir' };
    if (isMaruRoot(real)) return { ok: false, reason: 'maru' };
    if (subParent(w.id) !== w) return { ok: false, reason: 'parent' }; // 선택창이 열린 사이 부모가 닫혔다
    const token = crypto.randomBytes(16).toString('hex'); // 32 hex
    if (!L.subDraftAdd(subDrafts, { token, parentId: w.id, real, display: subDisplay(real), nowMs: Date.now() })) return { ok: false, reason: 'dir' };
    return { ok: true, token, display: subDisplay(real) };
  } finally { S.picking = false; }
});
// payload: { parent, token, title, brief, squad, notify } 만(경로 없음). 모두 main 이 다시 검증한다
// @MX:ANCHOR [child-sub-open] 「+ 하위」 열기와 「마루에게 알리기」를 받는다
// @MX:SPEC docs/specs/child-sessions.md
ipcMain.handle('sub:open', async (e, payload) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const p = L.parseSubOpen(payload);
  if (!p.ok) return { ok: false, reason: p.reason };
  if (FAKE_SUB) return { ok: true };
  if (subBusy || S.picking || S.closing || S.quitAsking || S.restarting || S.quitting) return { ok: false, reason: 'busy' };
  subBusy = true;
  try {
    const par = subParent(p.parent); if (!par) return { ok: false, reason: 'parent' };
    const dr = L.subDraftCheck(subDrafts, p.token, p.parent, Date.now()); if (!dr.ok) return { ok: false, reason: dr.reason };
    if (!WS.claudeFound()) return { ok: false, reason: 'start' };
    let squad = null;
    if (p.squad !== null) { // 렌더러의 말을 믿지 않고 지금 main 이 직접 읽은 목록과 다시 대조한다(래퍼를 못 쓰면 팀을 적용할 수 없다)
      const fresh = ST.claudeWrapper() ? L.consentChoice(L.squadChoices(await ST.readSquadsNow()), p.squad) : { ok: false };
      if (!fresh.ok) return { ok: false, reason: 'squad' };
      squad = fresh.squad;
      if (subParent(p.parent) !== par || !L.subDraftCheck(subDrafts, p.token, p.parent, Date.now()).ok) return { ok: false, reason: 'busy' }; // 기다리는 사이 바뀌었다
    }
    const real = realDir(dr.draft.real); if (isMaruRoot(real)) return { ok: false, reason: 'maru' }; const now = Date.now(); const mono = monoMs();
    const why = L.subLimitCheck({ childCount: totalChildren(), wsCount: wss.size, accepted: childAccepted, monoMs: mono, launches: budget.list, nowMs: now })
      || L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!wsOf(p.parent), eligible: true }), children: totalChildren(), wsCount: wss.size, realNow: real, approvedReal: dr.draft.real });
    if (why) { childLog('refused', why, 'ui'); return { ok: false, reason: why === 'cwd' ? 'dir' : why === 'from' ? 'parent' : why }; }
    childAccepted = [...childAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-10);
    const title = p.title || [...L.cleanQuestText(path.basename(real))].slice(0, L.SUB_TITLE_MAX).join('').trim(); // 비우면 폴더 이름
    L.subDraftUse(subDrafts, p.token); // 만들기 전에 토큰을 쓴다: 이후 어떤 일이 실패해도 같은 토큰으로 다시 열어 하위 세션이 둘이 되는 일이 없다
    const w = launchChild(par, { title, prompt: p.brief, project: null }, real, 'ui', squad, 'user');
    try { const key = approvalReal(real); const stamp = key ? L.dirStamp(key) : null; if (key && stamp) approveDir(key, stamp, par && par.space); } catch { /* 목록에 못 더해도 하위 세션은 이미 열렸다 */ } // 사용자가 직접 연 폴더(main 이 구한 NFC 실제 경로와 그 폴더의 지금 값)
    let notified = false;
    try {
      if (p.notify) { // 마루 입력줄에 고정 문장 한 줄(Enter 없음). 준비 조건은 squads:request-create 와 같다. 못 하면 조용히 건너뛰고 목록에 짧게 알린다
        const line = L.subNoticeLine(WS.tr, w.title, subDisplay(real));
        if (line && par.term && par.readOn === true) notified = OPEN.deliverPrompt(par, line).ok; // 읽기 화면이 켜져 있으면 마루가 일하는 중이어도 띠로 남긴다
        else if (line && par.term && par.bracketed && !OPEN.agentBusy(par) && !S.squadAsking) notified = OPEN.writePrompt(par, line).ok;
        if (!notified) setChildNote(par, { kind: 'subskip', title: w.title });
      }
    } catch { notified = false; try { setChildNote(par, { kind: 'subskip', title: w.title }); } catch { /* 알림 건너뜀 표시도 못 하면 그대로 둔다 */ } } // 하위 세션은 이미 열렸다
    return { ok: true, id: w.id, notified };
  } catch { return { ok: false, reason: 'fail' }; } finally { subBusy = false; }
});
let reqScanning = false; let reqWatcher = null; let reqScanTimer = null;
const childChannelOn = () => PERSIST && !!ROOT && !TEST_UI;
async function scanChildRequests() {
  if (reqScanning || !childChannelOn() || S.quitting || !windowReady()) return; // 창이 안 보이면 받지 않는다(요청은 디스크에서 기다리다 60초 뒤 만료)
  reqScanning = true;
  try {
    const r = L.takeChildRequests({ dir: REQUEST_DIR(), fsx: fs, uid: process.getuid(), rand: () => crypto.randomBytes(6).toString('hex'), handled: reqHandled, nowMs: Date.now() });
    if (!r.dirOk) return; // 폴더가 안전하지 않으면 채널 전체를 무시한다
    for (const it of r.items) { try { await handleChildRequest(it); } catch { /* 한 건의 오류가 다음 건을 막지 않는다 */ } }
    // 회사 칸 총괄 세션의 요청: 그 회사 data/state/app/requests. 요청한 작업 공간의 칸이 그 회사일 때만 받는다(handleChildRequest)
    let cds = []; try { cds = require('./spaces').companyDataDirs(); } catch { cds = []; }
    for (const cd of cds) {
      const rc = L.takeChildRequests({ dir: path.join(cd.data, 'state', 'app', 'requests'), fsx: fs, uid: process.getuid(), rand: () => crypto.randomBytes(6).toString('hex'), handled: reqHandled, nowMs: Date.now() });
      if (!rc.dirOk) continue;
      for (const it of rc.items) { try { await handleChildRequest({ ...it, space: cd.space }); } catch { /* 다음 건으로 */ } }
    }
  } catch { /* 다음 훑기에 */ } finally { reqScanning = false; }
}
function scheduleScan() { if (reqScanTimer) return; reqScanTimer = setTimeout(() => { reqScanTimer = null; scanChildRequests(); }, 200); reqScanTimer.unref(); }
function watchRequests() {
  if (reqWatcher) return;
  try { reqWatcher = fs.watch(REQUEST_DIR(), { persistent: false }, () => scheduleScan()); reqWatcher.on('error', () => { try { reqWatcher.close(); } catch { /* 무시 */ } reqWatcher = null; }); } catch { reqWatcher = null; }
}
// 보고 폴더 읽기(읽기 전용·비동기): 마루 작업 공간마다 <상태 폴더>/reports/<고정 작업 공간 id>
let reportsBusy = false;
async function refreshReports() {
  if (!ROOT || reportsBusy) return;
  reportsBusy = true;
  try {
    const uid = process.getuid(); const live = new Set();
    for (const w of wsOrder()) {
      if (!L.maruEligible(w)) continue; // 마루 작업 공간(pty 가 없어도): 보고는 고정 id 로 모인다
      live.add(w.id);
      const kids = wsOrder().filter((k) => k.parentId === w.id).map((k) => ({ id: k.id, title: k.title, project: k.project }));
      const list = await L.readReportsDir({ dir: path.join(STATE_DIR(w.space), 'reports', w.id), fsp: fs.promises, uid, nowMs: Date.now() });
      if (wss.get(w.id) !== w) continue;
      const sum = L.summarizeReports(list, kids);
      maybeWake(w, list.reduce((m, r) => (r && !r.answered && Number.isFinite(r.at) && r.at > m ? r.at : m), 0));
      const prev = reportSum.has(w.id) ? reportSum.get(w.id) : { count: 0, items: [], lastAt: {} };
      reportSum.set(w.id, sum);
      const now = Date.now();
      if (L.reportFlash({ prev: prev.count, next: sum.count, active: S.activeId === w.id, lastFlashAt: w.lastFlashAt, nowMs: now })) { w.flashUntil = now + WS.REPORT_FLASH_MS; w.lastFlashAt = now; }
      if (prev.count !== sum.count || JSON.stringify(prev.lastAt) !== JSON.stringify(sum.lastAt) || prev.items.length !== sum.items.length) WS.wsChanged(false);
    }
    for (const id of [...reportSum.keys()]) if (!live.has(id)) { reportSum.delete(id); WS.wsChanged(false); }
  } catch { /* 다음 번에 */ } finally { reportsBusy = false; }
}
function startChildChannel() {
  if (!childChannelOn()) return;
  const uid = process.getuid();
  try { fs.mkdirSync(REQUEST_DIR(), { recursive: true, mode: 0o700 }); } catch { /* 없으면 아래 검사에서 무시된다 */ }
  L.purgeChildRequests({ dir: REQUEST_DIR(), fsx: fs, uid }); // 앱이 꺼져 있던 동안의 요청·가져간 임시 파일은 처리하지 않고 지운다
  L.cleanStalePromptFiles({ dir: PROMPT_DIR(), nowMs: Date.now(), fsx: fs, uid });
  watchRequests();
  setInterval(() => { // 와처가 놓쳐도 2초 안에 본다(창이 있는 동안만)
    if (!S.win || S.win.isDestroyed()) return;
    if (!reqWatcher) watchRequests();
    scanChildRequests(); refreshReports(); pumpTells(); pumpDoneAsks(); startStuckSweep();
  }, 2000).unref();
  sweepDone(); setInterval(sweepDone, 3600 * 1000).unref();
  setInterval(() => { if (S.win && !S.win.isDestroyed()) autoDoneSweep(); }, 30 * 1000).unref();
}

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  dirIds, monoMs, kidLogOf, consentView, tellDeliver, pumpTells
});
