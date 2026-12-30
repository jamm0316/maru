'use strict';
// @MX:NOTE 메인 프로세스 조각: 알림과 승인함, 기억 보기, 프로젝트 IPC, 첫 설정·첫 만남, 업데이트 IPC. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { app, ipcMain, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const L = require('../lib');
const I18N = require('../i18n');
Object.assign(module.exports, {
  memDirect, memDirOfScope, memRoom,
  loadInboxSeen, inboxView, refreshInbox, memWatch, commitProjUi, loadSetup, saveSetup, checkSortAnswer, autoSortTick
});
const ST = require('./state');
const { S, MANAGED_HOME, PAYLOAD_DIR, found, ROOT, MANAGED, HOME_BLOCK, SMOKE, VERSION, TEST_UI, FAKE_DAY, FAKE_PROJ, TEST_FX, PERSIST, wsOf, wsOrder, proj, memMetasCache, todayStr, projStateFile, projUiFile, fakeDayStr, FAKE_DAY_OFF, findProject, projectMetas, nowSec, DEV_COLS } = ST;
const WS = require('./workspaces');
const SYS = require('./system');
const TUI = require('./session-tui');
const OPEN = require('./open-past');
const KIDS = require('./children');

// ---- 알림과 승인함: 승인 대기(스쿼드·스킬 제안) + 알림(dream·reflect 로그 이벤트). 제안 폴더·로그는 모두 믿지 않는다(lib.js 가 엄격히 훑는다) ----
// 제안·휴지·이전판·스쿼드는 지금 칸의 data 아래(회사 칸은 그 회사 data). 승인 알림 읽음 표시(inbox-seen)는 앱 전체 것이라 개인 data 에 둔다
const curSp = () => require('./spaces').curSpace();
const spData = () => ST.dataRootOf(curSp());
const proposalBase = (kind) => (ROOT ? path.join(spData(), kind === 'squad' ? 'squad-proposals' : 'skill-proposals') : null);
const skillTrashDir = () => path.join(spData(), 'skill-proposals-trash'); // 앱 소유 휴지 폴더(영구 삭제 아님)
const skillHistDir = () => path.join(spData(), 'skill-proposals-history'); // 「수정」 전 이전판(slug 마다 최대 5개, user-menu R10)
const inboxSeenFile = () => path.join(ROOT, 'data', 'inbox-seen.json');
let inboxSeen = '';
function loadInboxSeen() {
  if (!ROOT) return;
  const r = L.readInboxSeenFile(inboxSeenFile(), Date.now()); // 하루 넘게 미래인 값은 손상으로 본다
  if (r.status === 'corrupt' && PERSIST) L.backupCorruptFile(inboxSeenFile()); // 망가진 파일은 .bak 으로 옮기고 새로 시작
  inboxSeen = r.data; S.inboxSeenLoaded = true;
}
// checks: slug -> { sig, at, c, p } — c: 검증 결과(undefined=실행 중, null=실행·형식 실패), p: 그 Promise.
// 제안 파일이 바뀌지 않았으면(sig 같음) 검증을 다시 돌리지 않고, 실행 중이면 같은 Promise 를 나눠 쓴다(목록·상세가 같은 검증을 공유).
const inbox = { approvals: [], checks: new Map(), gone: new Map() }; // gone: 'kind:slug' -> 처리한 제안의 sig. 갱신이 늦거나 겹쳐도 처리한 카드가 다시 뜨지 않게 거른다
// 설치·거절을 마친 제안을 승인함에서 바로 뺀다(같은 sig 일 때만: 같은 이름의 새 제안은 다시 뜬다)
function dropApproval(kind, slug, sig) {
  inbox.gone.set(kind + ':' + slug, sig || '');
  inbox.approvals = inbox.approvals.filter((x) => !(x.kind === kind && x.slug === slug));
}
const notGone = (kind) => (x) => { const g = inbox.gone.get(kind + ':' + x.slug); return g === undefined || (g !== '' && g !== x.sig); };
const fmtLogAt = L.fmtLogAt;
// 시험 전용(MARU_APP_UI=inbox): 가짜 승인·알림. 동작 버튼은 아무것도 하지 않는다.
const fakeInbox = () => {
  const ago = (min) => fmtLogAt(new Date(Date.now() - min * 60000));
  return {
    approvals: [
      { kind: 'squad', slug: 'research-desk', name: '조사 데스크', description: '여러 출처를 나눠 조사하고 한 장으로 합쳐 보고하는 팀', members: 3, state: 'ok', digest: 'a'.repeat(64), builtin: false },
      { kind: 'squad', slug: 'ops-runner', name: '운영 도우미', description: '반복 점검 스크립트를 돌리는 팀', members: 2, state: 'risk', digest: 'b'.repeat(64), builtin: true },
      { kind: 'skill', slug: 'weekly-review', name: 'weekly-review', description: '한 주의 일지를 모아 회고 문서 초안을 만든다', invalid: false },
    ],
    notifs: [{ at: ago(12), code: 'reflect.commit' }, { at: ago(95), code: 'reflect.quests', n: 3 }, { at: ago(60 * 9), code: 'dream.commit' }, { at: ago(60 * 9 + 2), code: 'dream.sweep', n: 2 }, { at: ago(60 * 30), code: 'dream.noChange' }],
    seen: ago(60 * 5),
    reminders: { state: 'ok', items: L.parseReminders([[0, '18:00', '택배 반품 맡기기'], [1, '', '관리비 내기'], [30, '09:00', '연말정산 간소화 서류 내려받기']].map(([d, t, ti]) => {
      const x = new Date(); x.setDate(x.getDate() + d);
      return [x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'), t, ti, 'Reminders'].join('\x1f') + '\x1e';
    }).join(''), new Date(new Date().setHours(9, 0, 0, 0))) },
  };
};
const INBOX_FAKE = TEST_UI === 'inbox' || TEST_UI === 'layout' || TEST_UI === 'start'; // layout(화면 배치 캡처)와 start(새 시작 화면)는 승인 1건만 보인다
// 알림 = 새벽 정리·회고 로그 + 마루가 적은 결정(되돌리기 단추, memory-loop R24). 결정 알림은 로그 알림의 개수 상한에 밀리지 않는다
function allNotifs() {
  let dn = []; try { dn = require('./candidates').notifs(); } catch { /* 결정 후보 모듈이 없으면 빈 목록 */ }
  let nv = []; let cl = ''; let pf = null; try { const N = require('./notices'); nv = N.events(); cl = N.cleared(); pf = N.prefs(); } catch { /* 알림 모듈이 없으면 빈 목록 */ }
  return L.noticeAfter(L.mergeBriefing([S.cache.notifs || [], dn, nv], L.INBOX_NOTIF_MAX + dn.length + nv.length), cl).filter((e) => L.noticeLevel(e, pf) !== 'off'); // 끈 종류는 목록에서도 뺀다(notices R13) // 앱 알림(notices)은 상한에 밀리지 않는다. 「모두 지우기」 뒤의 것만
}
function inboxView() {
  const f = INBOX_FAKE ? fakeInbox() : null;
  if (f && (TEST_UI === 'layout' || TEST_UI === 'start')) f.approvals = f.approvals.slice(0, 1);
  const m = L.markUnseen(f ? f.notifs : allNotifs(), f ? f.seen : inboxSeen);
  let uw = []; try { uw = require('./widgets').approvals(); } catch { /* 위젯 모듈이 없으면 빈 목록 */ }
  let dc = []; try { dc = require('./candidates').approvals(); } catch { /* 결정 후보 모듈이 없으면 빈 목록 */ }
  let sa = []; try { sa = require('./space-ask').approvals(); } catch { /* 소속 질문 모듈이 없으면 빈 목록 */ }
  const rem0 = f ? (f.reminders || { state: 'off', items: [] }) : (S.rem || { state: 'off', items: [] }); // 미리 알림 앱의 다가오는 알림(메모리에만, system.js readReminders)
  const fr = f ? { items: rem0.items, needLists: false } : require('./spaces').filterReminders(rem0.items); // 칸별 목록
  const rem = { ...rem0, items: fr.items, needLists: fr.needLists };
  let pf = null; let wp = {}; try { const N = require('./notices'); pf = N.prefs(); wp = N.wsPrefs(); } catch { /* 기본값 */ }
  return { approvals: [...(f ? f.approvals : inbox.approvals), ...uw, ...dc, ...(f ? [] : sa)], notifications: m.list, unseen: m.unseen, reminders: rem, noticePrefs: L.noticePrefs(pf), noticeWsPrefs: wp };
}
// 알림을 본 것으로 표시: 기준은 main 이 가진 가장 최근 알림 시각(렌더러가 시각을 보내지 않는다)
ipcMain.handle('inbox:mark-seen', (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const now = Date.now();
  const at = L.seenToStore(allNotifs(), now); // min(가장 최근 알림 시각, 지금): 미래 시각이 기준으로 박히지 않게 한다
  if (INBOX_FAKE || !at || at <= inboxSeen) return { ok: true };
  if (PERSIST && !L.saveInboxSeen(inboxSeenFile(), at)) return { ok: false, reason: 'save' };
  inboxSeen = at;
  return { ok: true };
});
// squads.py 호출: 고정 argv·셸 없음·python3 -I·시간/출력 상한·한 번에 하나씩(큐). 데이터 위치는 환경변수로 명시한다.
let squadsQueue = Promise.resolve();
function squadsCli(args) {
  const job = async () => {
    const script = ROOT ? path.join(ROOT, 'scripts', 'squads.py') : null;
    const py = script && SYS.isFileSafe(script) ? ST.pythonBin() : null;
    if (!py) return null;
    const env = { ...SYS.childEnv(false, ST.spaceVarsOf()), MARU_DATA: spData(), MARU_SKILLS_DIR: ST.userSkillsDir(), MARU_SQUAD_PROPOSALS: proposalBase('squad'), MARU_SQUADS_BUILTIN: path.join(ROOT, 'squads') };
    return SYS.exec(py, ['-I', script, ...args], { timeout: 8000, maxBuffer: 128 * 1024, env });
  };
  const p = squadsQueue.then(job, job);
  squadsQueue = p.then(() => {}, () => {});
  return p;
}
async function checkSquad(slug) { // -> L.parseSquadCheck 결과 | null(실행·형식 실패)
  if (!L.validProposalSlug('squad', slug)) return null;
  const r = await squadsCli(['check', '--json', path.join(proposalBase('squad'), slug)]);
  return r && (r.code === 0 || r.code === 1) ? L.parseSquadCheck(r.stdout.trim(), slug) : null;
}
const checkState = (c) => (!c ? 'unknown' : !c.ok ? 'invalid' : c.risks.length ? 'risk' : 'ok');
const CHECK_RETRY_MS = 30000; // 실행·형식 실패(null)는 이 시간이 지나면 다시 시도한다
function checkCached(slug, sig) { // -> Promise<검증 결과 | null>
  const e = inbox.checks.get(slug);
  if (e && e.sig === sig && (e.c !== null || Date.now() - e.at < CHECK_RETRY_MS)) return e.p;
  const ent = { sig, at: Date.now(), c: undefined, p: null };
  ent.p = checkSquad(slug).then((c) => { ent.c = c; ent.at = Date.now(); return c; }, () => { ent.c = null; ent.at = Date.now(); return null; });
  inbox.checks.set(slug, ent);
  return ent.p;
}
const approvalOfSquad = (x) => {
  const e = inbox.checks.get(x.slug); const c = e && e.sig === x.sig ? e.c : undefined;
  return { kind: 'squad', slug: x.slug, name: x.name, description: x.description, members: x.members, state: c === undefined ? 'unknown' : checkState(c),
    digest: c && c.ok ? c.digest : '', builtin: !!(c && c.ok && c.existsBuiltin) }; // digest: 이 행이 그려진 검증 결과의 것(설치 때 main 이 다시 대조한다)
};
let inboxRefreshing = false; let inboxRefreshAgain = false;
async function refreshInbox(again) { // again: 동작이 끝난 뒤 호출 — 이미 도는 중이면 끝난 뒤 한 번 더 돈다(처리한 항목이 남아 있지 않게)
  if (!ROOT || INBOX_FAKE) return;
  if (inboxRefreshing) { if (again) inboxRefreshAgain = true; return; }
  inboxRefreshing = true;
  try {
    do {
      inboxRefreshAgain = false;
      try { await refreshInboxOnce(); } catch { /* 다음 주기에 재시도 */ }
    } while (inboxRefreshAgain);
  } finally { inboxRefreshing = false; }
}
// 이미 설치된 것과 겹치는 제안은 승인함에 올리지 않는다: 앱은 설치된 스쿼드를 덮어쓰지 않으므로 알려도 「이미 설치돼 있습니다」로 막힐 뿐이다.
// 스쿼드: 같은 slug 의 개인·내장 폴더가 있거나, 검사 결과가 slug·이름 겹침을 말하면 숨기고 제안을 휴지 폴더(squads-trash)로 옮긴다(영구 삭제 아님).
// 스킬: 설치된 SKILL.md 와 바이트가 같으면 숨기고 앱 휴지 폴더로 옮긴다. 다르면 「수정안」으로 표시해 올린다.
const builtinSquadExists = (slug) => [path.join(ROOT, 'squads', slug), path.join(ROOT, 'squads-en', slug)].some((p) => { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } });
// 설치된 스쿼드 목록(개인·내장 폴더 이름)이 바뀌면 이름 겹침 판정이 낡으므로 검사 캐시를 비운다
let installedSquadsSig = '';
const squadsSigNow = () => ['data/squads', 'squads', 'squads-en'].map((d) => { try { return fs.readdirSync(path.join(ROOT, d)).sort().join(','); } catch { return ''; } }).join('|');
const squadClash = (slug) => {
  if (personalSquadExists(slug) || builtinSquadExists(slug)) return true;
  const e = inbox.checks.get(slug); const c = e ? e.c : null;
  return !!(c && c.ok && (c.existsPersonal || c.existsBuiltin || c.existsName));
};
const installedSkillDir = (slug) => path.join(ST.userSkillsDir(), slug); // 읽기만 한다(비교용)
async function refreshInboxOnce() {
  try { await require('./candidates').refresh(); } catch { /* 결정 후보는 다음 갱신에서 */ }
  const uid = process.getuid();
  const isig = squadsSigNow();
  if (isig !== installedSquadsSig) { installedSquadsSig = isig; inbox.checks.clear(); }
  const sq = L.listProposals('squad', proposalBase('squad'), uid);
  const sk = L.listProposals('skill', proposalBase('skill'), uid).map((x) => ({ ...x, installed: L.skillInstalledState(path.join(proposalBase('skill'), x.slug), installedSkillDir(x.slug)) }));
  const checked = (slug) => { const e = inbox.checks.get(slug); return !!e && e.c !== undefined; }; // 검사 전에는 이름 겹침을 모르므로 올리지 않는다(실패(null)면 올린다)
  for (const [k] of inbox.gone) { const [kd, sl] = k.split(':'); if (!(kd === 'squad' ? sq : sk).some((x) => x.slug === sl)) inbox.gone.delete(k); } // 폴더가 사라졌으면 더 거를 것이 없다
  const view = () => [...sq.filter(notGone('squad')).filter((x) => checked(x.slug) && !squadClash(x.slug)).map(approvalOfSquad),
    ...sk.filter(notGone('skill')).filter((x) => x.installed !== 'same').map((x) => ({ kind: 'skill', slug: x.slug, name: x.name, description: x.description, sig: x.sig, invalid: x.invalid === true, revision: x.installed === 'diff' }))]; // sig: 제안 파일의 이름·크기·시각 요약. 수정으로 바뀌면 열어 둔 상세를 다시 받는 기준이다
  inbox.approvals = view();
  for (const x of sq) {
    if (personalSquadExists(x.slug) || builtinSquadExists(x.slug)) continue; // 검사할 것 없이 겹친다
    const e = inbox.checks.get(x.slug);
    if (e && e.sig === x.sig && (e.c !== null || Date.now() - e.at < CHECK_RETRY_MS)) continue;
    await checkCached(x.slug, x.sig);
    inbox.approvals = view();
  }
  if (!inboxActing) { // 확인 창·설치 중에는 옮기지 않는다(다음 갱신에서)
    for (const x of sq) if (squadClash(x.slug)) await squadsCli(['remove', '--proposal', x.slug]);
    for (const x of sk) if (x.installed === 'same' && L.skillInstalledState(path.join(proposalBase('skill'), x.slug), installedSkillDir(x.slug)) === 'same') L.trashProposalDir(proposalBase('skill'), skillTrashDir(), x.slug, uid);
  }
  for (const k of [...inbox.checks.keys()]) if (!sq.some((x) => x.slug === k)) inbox.checks.delete(k);
  inbox.approvals = view();
}
// 렌더러가 보낸 {kind, slug} 는 문자열 형식만 보고, main 이 지금 폴더를 다시 훑어 있는 것만 인정한다
const currentApproval = (kind, slug) => {
  if (!ROOT || !L.validProposalSlug(kind, slug)) return null;
  return L.listProposals(kind, proposalBase(kind), process.getuid()).find((x) => x.slug === slug) || null;
};
ipcMain.handle('inbox:detail', async (e, kind, slug) => {
  if (!SYS.fromMain(e)) return null;
  if (INBOX_FAKE) {
    const a = fakeInbox().approvals.find((x) => x.kind === kind && x.slug === slug);
    if (!a) return null;
    return { kind, slug, name: a.name, description: a.description, files: [{ name: a.kind === 'squad' ? 'squad.md' : 'SKILL.md', size: 120 }], skipped: 0,
      sections: [{ name: a.kind === 'squad' ? 'squad.md' : 'SKILL.md', text: '---\nname: ' + a.name + '\ndescription: ' + a.description + '\n---\n\n(smoke)' }],
      check: a.kind === 'squad' ? { state: a.state, reason: '', warns: [], risks: a.state === 'risk' ? ['lead.md: 총괄 도구에 Bash 가 있음'] : [], existsPersonal: false, existsBuiltin: !!a.builtin, digest: a.digest, summary: { members: a.members, models: ['sonnet'], tools: ['Agent', 'Read'] } } : null };
  }
  const it = currentApproval(kind, slug);
  const d = it ? L.proposalDetail(kind, proposalBase(kind), slug, process.getuid()) : null;
  if (!d) return null;
  let check = null;
  if (kind === 'squad') {
    const c = await checkCached(slug, it.sig); // 목록과 같은 검증(진행 중이면 그것을 기다린다)을 쓴다. 설치 때는 main 이 따로 새로 검사한다
    check = { state: checkState(c), reason: c && !c.ok ? c.reason : '', warns: c && c.ok ? c.warns : [], risks: c && c.ok ? c.risks : [], existsPersonal: !!(c && c.ok && c.existsPersonal), existsBuiltin: !!(c && c.ok && c.existsBuiltin), digest: c && c.ok ? c.digest : '', summary: c && c.ok ? L.summarizeSquadCheck(c) : null };
  }
  const skillExtra = kind === 'skill' ? { sig: it.sig, history: L.skillHistoryList(skillHistDir(), slug, process.getuid()).map((h) => ({ n: h.n, at: fmtLogAt(new Date(h.at)) })), recheck: L.skillRecheck(proposalBase('skill'), slug, process.getuid()) } : {};
  return { kind, slug, name: it.name, description: it.description, ...d, check, ...skillExtra };
});
// 스킬 「수정」: 지금 판과 이전판 n 의 차이(읽기 전용). 렌더러는 {slug, n} 만 보내고 main 이 폴더를 다시 훑는다.
ipcMain.handle('inbox:skill-diff', (e, slug, n) => {
  if (!SYS.fromMain(e) || INBOX_FAKE || !ROOT || !currentApproval('skill', slug) || !Number.isInteger(n)) return { ok: false };
  return L.skillDiff(proposalBase('skill'), skillHistDir(), slug, n, process.getuid());
});
let inboxActing = false; // 확인 창이 떠 있거나 설치·거절을 하는 동안은 다른 동작을 받지 않는다
async function inboxAction(e, fn) {
  if (!SYS.fromMain(e) || INBOX_FAKE) return { ok: false, reason: 'invalid' };
  if (inboxActing) return { ok: false, reason: 'busy' };
  inboxActing = true;
  try { return await fn(); } finally { inboxActing = false; await refreshInbox(true); } // 렌더러가 결과 뒤에 바로 다시 받으므로 목록을 새로 만든 뒤 돌려준다
}
const confirmBox = async (message, detail, okLabel) => (await WS.box({ type: 'warning', buttons: [okLabel, WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message, detail })).response === 0;
const personalSquadExists = (slug) => { try { const st = fs.lstatSync(path.join(spData(), 'squads', slug)); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } };
// shownDigest: 렌더러가 마지막으로 보여 준 검증 결과의 digest. 형식(64 hex)만 보고, main 이 새로 돌린 검사와 같을 때만 확인 창으로 간다(범위를 좁히기만 한다).
ipcMain.handle('inbox:install-squad', (e, slug, shownDigest) => inboxAction(e, async () => {
  if (typeof shownDigest !== 'string' || !/^[0-9a-f]{64}$/.test(shownDigest)) return { ok: false, reason: 'invalid' };
  if (!currentApproval('squad', slug)) return { ok: false, reason: 'invalid' };
  const c = await checkSquad(slug); // 캐시를 쓰지 않는 새 검사
  if (!c) return { ok: false, reason: 'check-failed' };
  if (!c.ok) return { ok: false, reason: 'rejected', detail: c.reason };
  if (c.digest !== shownDigest) { inbox.checks.delete(slug); return { ok: false, reason: 'changed' }; } // 사용자가 본 것과 다르다: 목록·상세를 다시 그리게 한다
  if (c.existsBuiltin) return { ok: false, reason: 'builtin' }; // 내장 스쿼드를 같은 이름의 개인 스쿼드가 덮어쓰게 되므로 앱에서는 설치하지 않는다(터미널에서만)
  if (c.risks.length) return { ok: false, reason: 'risky', risks: c.risks }; // 위험 신호가 있으면 앱은 설치하지 않는다(터미널에서 --ack-warnings 는 사용자가 직접)
  if (c.existsPersonal) return { ok: false, reason: 'exists' }; // 앱은 --replace 를 쓰지 않는다
  const sum = L.summarizeSquadCheck(c);
  const roster = sum.roster.map((x) => x.role + ' (' + x.model + '): ' + (x.tools.join(', ') || '-') + (x.skills && x.skills.length ? ' · skills: ' + x.skills.join(', ') : '')).join('\n');
  const yes = await confirmBox(WS.tr('dlg.sqInstall.title', { name: c.name }), WS.tr('dlg.sqInstall.detail', { slug, n: sum.members, roster }), WS.tr('inbox.act.install'));
  if (!yes) return { ok: false, reason: 'cancel' };
  if (!currentApproval('squad', slug)) return { ok: false, reason: 'invalid' };
  // --expect-digest: 확인 창에 보인 내용 그대로일 때만 설치된다(그사이 파일이 바뀌면 squads.py 가 거부). 위험 신호가 있으면 squads.py 도 거부한다.
  const r = await squadsCli(['install', path.join(proposalBase('squad'), slug), '--expect-digest', c.digest]);
  if (!r) return { ok: false, reason: 'check-failed' };
  if (r.code === 3) return { ok: false, reason: 'changed' };
  // 시간 초과·비정상 종료여도 설치가 이미 끝났을 수 있다: 개인 스쿼드 폴더가 생겼는지 다시 보고 그대로 알린다(없던 폴더였음을 위에서 확인했다)
  if (r.code !== 0 && !personalSquadExists(slug)) return { ok: false, reason: 'install-failed' };
  const rm = await squadsCli(['remove', '--proposal', slug]);
  dropApproval('squad', slug, ''); // 설치된 스쿼드와 겹치는 제안은 어차피 올리지 않는다
  ST.refreshSquads();
  return { ok: true, name: c.name, removed: !!rm && rm.code === 0 };
}));
ipcMain.handle('inbox:reject', (e, kind, slug) => inboxAction(e, async () => {
  const it = currentApproval(kind, slug);
  if (!it) return { ok: false, reason: 'invalid' };
  const isSquad = kind === 'squad';
  const yes = await confirmBox(WS.tr('dlg.reject.title', { name: it.name }), WS.tr(isSquad ? 'dlg.reject.detail.squad' : 'dlg.reject.detail.skill'), WS.tr('inbox.act.reject'));
  if (!yes) return { ok: false, reason: 'cancel' };
  if (!currentApproval(kind, slug)) return { ok: false, reason: 'invalid' };
  if (isSquad) { const r = await squadsCli(['remove', '--proposal', slug]); if (r && r.code === 0) { dropApproval('squad', slug, it.sig); return { ok: true }; } return { ok: false, reason: 'trash' }; }
  const r = L.trashProposalDir(proposalBase('skill'), skillTrashDir(), slug, process.getuid());
  if (!r.ok) return { ok: false, reason: r.reason === 'missing' ? 'invalid' : 'trash' };
  dropApproval('skill', slug, it.sig); // 제안 폴더는 이미 휴지 폴더로 갔다(같은 이름의 새 제안은 sig 가 달라 다시 뜬다)
  if (!L.skillHistoryTrash(skillHistDir(), skillTrashDir(), slug, process.getuid())) return { ok: false, reason: 'trash' }; // 이전판 폴더도 휴지 폴더로(지우지 않는다)
  return { ok: true };
}));
// 스킬 「설치」: 앱이 바로 설치한다(프롬프트를 거치지 않는다). 다시 검사(skillRecheck)에서 문제·위험이 있으면 설치하지 않고, 주의는 확인 창에 적는다.
// 확인 창에서 「설치」를 눌러야 ~/.claude/skills/<slug> 에 쓴다(memory-loop R7 의 사용자 승인). 확인하는 동안 제안이 바뀌면(sig) 설치하지 않는다.
// @MX:ANCHOR [inbox-install-skill] 스킬 「설치」: 검사 → 확인 창 → skillInstall(임시 폴더 → rename, 설치본·제안은 휴지 폴더로)
// @MX:SPEC docs/specs/user-menu.md
const isMaruWs = (w) => { try { return !!ROOT && fs.realpathSync(w.cwd) === fs.realpathSync(ROOT); } catch { return false; } };
ipcMain.handle('inbox:install-skill', (e, slug) => inboxAction(e, async () => {
  const it = currentApproval('skill', slug);
  if (!it || it.invalid) return { ok: false, reason: 'invalid' };
  const files = it; // 검사보다 먼저 잡은 sig: 검사한 뒤·확인 창을 보는 동안 바뀌면 아래에서 거부한다
  const rc = L.skillRecheck(proposalBase('skill'), slug, process.getuid());
  if (rc.problems.length) return { ok: false, reason: 'sk-problem' };
  if (rc.risks.length) return { ok: false, reason: 'sk-risky' };
  const warnLines = rc.warns.map((w) => WS.tr('dlg.skInstall.warn.' + (typeof w === 'string' ? w : w.code), { file: typeof w === 'string' ? '' : w.file }));
  const revision = L.skillInstalledState(path.join(proposalBase('skill'), slug), installedSkillDir(slug)) !== 'none';
  const spaceAtAsk = curSp();
  const destDir = path.join(ST.userSkillsDir(spaceAtAsk), slug);
  const dest = spaceAtAsk === 'me' ? '~/.claude/skills/' + slug : WS.tr('dlg.skInstall.destCo', { dest: L.shortenPath(destDir, os.homedir(), 60) });
  const detail = WS.tr('dlg.skInstall.detail', { dest })
    + (revision ? '\n\n' + WS.tr('dlg.skInstall.replace') : '')
    + (warnLines.length ? '\n\n' + WS.tr('dlg.skInstall.warns') + '\n' + warnLines.map((x) => '· ' + x).join('\n') : '');
  if (!(await confirmBox(WS.tr('dlg.skInstall.title', { name: it.name }), detail, WS.tr('inbox.act.install')))) return { ok: false, reason: 'cancel' };
  const now = currentApproval('skill', slug);
  if (!now) return { ok: false, reason: 'invalid' };
  if (!files || now.sig !== files.sig) return { ok: false, reason: 'changed' }; // 확인 창을 보는 동안 제안 파일이 바뀌었다
  if (curSp() !== spaceAtAsk) return { ok: false, reason: 'changed' }; // 확인 창을 보는 동안 칸이 바뀌었다(다른 칸의 스킬 폴더에 쓰지 않는다)
  const LN = require('./learned'); const before = LN.learnedBefore(spaceAtAsk, slug); // 마루가 익힌 절차의 수정안이면 설치 뒤에도 마루 것으로 잇는다(skill-learn R66)
  const r = L.skillInstall(proposalBase('skill'), ST.userSkillsDir(spaceAtAsk), skillHistDir(), skillTrashDir(), slug, process.getuid());
  if (!r.ok) return { ok: false, reason: r.reason === 'layout' ? 'sk-layout' : r.reason === 'invalid' ? 'invalid' : 'install-failed' };
  await LN.learnedAdopt(spaceAtAsk, slug, before);
  dropApproval('skill', slug, now.sig);
  ST.refresh().catch(() => { /* 스킬 목록은 다음 갱신에서 */ });
  return { ok: true, name: it.name, replaced: r.replaced, removed: !r.kept };
}));
// 스킬 「수정」: 사용자가 쓴 고칠 점을 고정 문장에 끼워 입력줄에 채운다(Enter 는 사용자). 앱은 스킬을 고치지 않고, 채우기 전에 지금 판을 이전판으로 보관만 한다.
// 고치는 일은 에이전트가 제안 폴더 안에서만 한다(문장이 그렇게 시킨다). 설치는 여전히 「설치 요청」과 사용자 승인 뒤에만 한다.
// @MX:ANCHOR [inbox-revise-skill] 스킬 「수정」 요청: 이전판 보관 + 고정 문장 채우기
// @MX:SPEC docs/specs/user-menu.md
// @MX:WARN 이 길에서 ~/.claude/skills 에 쓰거나 스킬 파일을 앱이 직접 고치지 않는다. 보관은 data/skill-proposals-history 에만 한다
// @MX:REASON 설치는 사용자 승인 뒤에만 한다는 약속(memory-loop R7)이 깨진다
ipcMain.handle('inbox:revise-skill', (e, id, slug, ask) => inboxAction(e, async () => {
  const w = SYS.wsFrom(e, id);
  const it = w ? currentApproval('skill', slug) : null;
  if (!w || !it || it.invalid) return { ok: false, reason: 'invalid' };
  const text = L.skillReviseText(WS.tr, slug, ask);
  if (!text) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!isMaruWs(w)) return { ok: false, reason: 'not-maru' };
  if (!w.term) return { ok: false, reason: 'no-term' };
  if (!w.bracketed && w.readOn !== true) return { ok: false, reason: 'not-ready' };
  const snap = L.skillSnapshot(proposalBase('skill'), skillHistDir(), skillTrashDir(), slug, process.getuid());
  if (!snap.ok) return { ok: false, reason: snap.reason === 'invalid' ? 'invalid' : 'save' };
  if (wsOf(id) !== w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const r = OPEN.deliverPrompt(w, text);
  return r.ok ? { ok: true, held: r.held === true } : r;
}));
// 이전 판으로 되돌리기: 확인 창 뒤, 지금 판도 이전판으로 보관하고 휴지 폴더로 옮긴 다음 복사한다(되돌리기도 되돌릴 수 있다).
ipcMain.handle('inbox:revert-skill', (e, slug, n) => inboxAction(e, async () => {
  const it = currentApproval('skill', slug);
  if (!it || !Number.isInteger(n) || !L.skillHistoryList(skillHistDir(), slug, process.getuid()).some((h) => h.n === n)) return { ok: false, reason: 'invalid' };
  if (!(await confirmBox(WS.tr('dlg.skRevert.title', { name: it.name }), WS.tr('dlg.skRevert.detail', { n }), WS.tr('inbox.act.revert')))) return { ok: false, reason: 'cancel' };
  if (!currentApproval('skill', slug)) return { ok: false, reason: 'invalid' };
  const r = L.skillRevert(proposalBase('skill'), skillHistDir(), skillTrashDir(), slug, n, process.getuid());
  return r.ok ? { ok: true } : { ok: false, reason: r.reason === 'invalid' ? 'invalid' : 'save' };
}));
// "스쿼드 만들기" 요청: 앱은 스쿼드 파일을 쓰지 않는다. 사용자가 적은 일(정리·검사를 통과한 한 줄)을 고정 문장에 끼워 마루 작업 공간의 입력줄에 채울 뿐이다(Enter 는 보내지 않는다).
// 대상은 마루 세션(저장소 루트, 하위 세션 아님)이고 준비 조건은 스킬 "설치 요청" 과 같다: pty 가 있고, 셸이 전경이 아니고, 붙여넣기 모드(bracketed)가 켜져 있다. 렌더러는 글만 준다(작업 공간 id·경로는 받지 않는다)
ipcMain.handle('squads:request-create', (e, text) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const ask = L.cleanSquadAsk(text);
  if (!ask) return { ok: false, reason: 'invalid' };
  if (S.squadAsking || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy' };
  S.squadAsking = true;
  try {
    const maru = [wsOf(S.activeId), ...wsOrder()].filter((w, i, a) => w && !w.fx && a.indexOf(w) === i && L.maruEligible(w) && isMaruWs(w)); // 활성 탭이 마루면 그것부터
    if (!maru.length) return { ok: false, reason: 'no-maru' };
    const w = maru.find((x) => x.term);
    if (!w) return { ok: false, reason: 'no-term' };
    const held = w.readOn === true; // 읽기 화면이 켜져 있으면 터미널에 쓰지 않고 띠로 남긴다: 붙여넣기 모드·일하는 중 여부를 따지지 않는다
    if (!held && !w.bracketed) return { ok: false, reason: 'not-ready' };
    if (!held && OPEN.agentBusy(w)) return { ok: false, reason: 'agent-busy' }; // 마루가 일하는 중이면 입력줄을 건드리지 않는다
    const line = WS.tr('squadnew.askLine', { ask });
    const r = OPEN.deliverPrompt(w, line);
    if (!r.ok) return { ok: false, reason: r.reason === 'no-term' ? 'no-term' : 'not-ready' };
    WS.activate(w.id); // 그 탭으로 옮긴다(이미 활성이면 아무 일도 없다)
    return { ok: true, id: w.id, ...(r.held ? { held: true } : {}) };
  } finally { S.squadAsking = false; }
});
// "마루에게 분류 맡기기": 단추 한 번으로 뒤에서 끝까지 한다(사용자 결정 2026-12-10: 입력줄에 채우지 않고 바로 실행). 마루 세션의 대화·입력줄은 건드리지 않는다.
// 앱이 분류 안 된 기록·할 일 목록(id 포함)을 data/state/sort/snapshot.json 에 쓰고, 화면 없는 claude -p(도구 없음)에 prompts/unsorted-sort.md 와 목록을 준다.
// 출력의 `+|태그|슬러그|제목` 줄은 셸의 `maru project add` 로 등록하고(앱은 projects.txt 를 쓰지 않는다, R1), `<id>|…` 줄은 answer.txt 로 둔다.
// 반영은 갱신 때 checkSortAnswer 가 한다(새로 등록한 프로젝트가 목록에 들어온 뒤). 일지·할 일 파일(셸 소유)은 고치지 않는다.
const sortDir = () => path.join(ROOT, 'data', 'state', 'sort');
const SORT_TIMEOUT_MS = 600000; // claude -p 하드 제한(한 묶음 100건은 보통 1~2분, 다른 claude 가 함께 돌 때를 넉넉히)
const SORT_OUT_MAX = 256 * 1024;
let sortRunning = false;
// @MX:WARN 아래 claude -p 에 도구를 주지 않는다(--tools ""). 목록의 글은 데이터이고, 모델은 답 줄만 낸다
// @MX:REASON 도구를 주면 일지 글에 섞인 문장이 헤드리스 모델에게 파일·명령을 시킬 수 있다
function runSortModel(bin, prompt) {
  return new Promise((resolve) => {
    let out = ''; let done = false; let child = null; let cut = false;
    const fin = (code) => { // 한도에서 잘렸으면 반쯤 받은 마지막 줄을 버린다(짧아진 슬러그가 다른 프로젝트 키가 되지 않게)
      if (done) return; done = true; clearTimeout(timer); try { child && child.kill('SIGKILL'); } catch { /* 이미 끝남 */ }
      // 결과 JSON 에서 사용량을 토큰 장부에 적고 결과 글만 남긴다(SYS.tokenNote). 그 글에 예전과 같은 상한·잘림 규칙을 쓴다
      let text = SYS.tokenNote('sort', 'sonnet', out, code, prompt);
      if (cut || text.length >= SORT_OUT_MAX) { text = text.slice(0, SORT_OUT_MAX); text = text.slice(0, text.lastIndexOf('\n') + 1); }
      resolve({ code, out: text });
    };
    const timer = setTimeout(() => fin(-1), SORT_TIMEOUT_MS);
    try {
      const work = path.join(os.homedir(), '.maru-work'); // 저장소 밖 빈 폴더(회고와 같은 곳): 마루 저장소의 CLAUDE.md 를 싣지 않는다
      fs.mkdirSync(work, { recursive: true, mode: 0o700 });
      child = require('child_process').spawn(bin, ['-p', '--model', 'sonnet', '--output-format', 'json', '--no-session-persistence', '--permission-mode', 'dontAsk', '--tools', '', '--strict-mcp-config', '--setting-sources', ''],
        { cwd: work, stdio: ['pipe', 'pipe', 'ignore'], env: { ...SYS.childEnv(true), AGENT_REFLECTING: '1' } }); // AGENT_REFLECTING: 마루 훅이 이 실행을 기록·회고하지 않는다
      child.stdout.on('data', (d) => { if (out.length < SORT_OUT_MAX * 4 + 65536) out += d.toString('utf8'); else cut = true; });
      child.on('error', () => fin(-2)); child.on('close', (c) => fin(c));
      child.stdin.on('error', () => { /* 일찍 끝나면 무시 */ });
      child.stdin.end(prompt);
    } catch { fin(-2); }
  });
}
const SORT_ROUNDS_MAX = 30; // 한 번 누름에 도는 묶음 수 상한(100건씩, 3000건)
// 묶음마다 한 줄 기록: data/logs/sort.log(앱이 쓰는 파일, 256KB 넘으면 .1 로 밀어낸다). 실패 까닭을 나중에 볼 수 있게
function sortLog(line) {
  try {
    const dir = path.join(ROOT, 'data', 'logs'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const f = path.join(dir, 'sort.log');
    try { if (fs.statSync(f).size > 256 * 1024) fs.renameSync(f, `${f}.1`); } catch { /* 없음 */ }
    fs.appendFileSync(f, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
  } catch { /* 기록 실패는 분류를 막지 않는다 */ }
}
let sortBatch = null; // 뒤에서 도는 동안 checkSortAnswer 가 남기는 묶음 결과(알림은 실행이 끝날 때 한 번)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 한 번 누르면 남은 것이 없어질 때까지 묶음(300건)을 이어서 돌린다. 한 실행에서 넘긴 id 는 다시 넘기지 않는다(답하지 않은 항목만 되풀이하지 않게)
async function sortInBackground(first) {
  const fail = (reason) => WS.sendToRenderer('proj:sorted', { ok: false, reason });
  const bin = await SYS.resolveClaude();
  if (!bin) { sortLog('claude not found'); fail('claude'); return; }
  const ins = L.readRegular(path.join(ROOT, 'prompts', 'unsorted-sort.md'), 64 * 1024, false);
  if (!ins || ins.truncated) { fail('run'); return; }
  const tot = { moved: 0, hidden: 0, added: 0, left: 0 }; const tried = new Set();
  let snap = first; let round = 0; let err = '';
  while (snap && snap.items.length && round < SORT_ROUNDS_MAX) {
    round++;
    for (const x of snap.items) tried.add(x.id);
    WS.sendToRenderer('proj:sort-progress', { round, done: tot.moved + tot.hidden, n: snap.items.length, more: snap.left | 0 });
    if (round > 1 && !L.writeJsonAtomic(path.join(sortDir(), 'snapshot.json'), { made: new Date().toISOString(), ...snap }, 'sort-snapshot')) { err = 'save'; break; }
    const t0 = Date.now(); const r = await runSortModel(bin, L.buildSortPrompt(ins.text, snap));
    sortLog(`round=${round} items=${snap.items.length} rc=${r.code} ms=${Date.now() - t0} out=${r.out.length}${r.code === -1 ? ' timeout' : ''}`);
    if (r.code !== 0) { err = 'run'; break; }
    const o = L.parseSortOutput(r.out, new Set(snap.items.map((x) => x.tag)));
    for (const a of o.adds) { // 셸이 검증·잠금·기록한다(인자 정확히 셋, 고정 argv). 이미 있는 프로젝트면 거부되고 그 키는 그대로 쓴다
      const x = await SYS.exec(path.join(ROOT, 'bin', 'maru'), ['project', 'add', a.tag, a.slug, a.title], { timeout: 30000, env: { ...SYS.childEnv(), MARU_PROJECT_LOCK_TRIES: '5' } }); // 뒤에서 도는 분류는 잠금을 25초 안쪽 기다려 이 차례에 등록한다(대화 세션은 기다리지 않는다, child R29)
      if (x.code === 0) tot.added++;
    }
    const ans = path.join(sortDir(), 'answer.txt'); const tmp = `${ans}.tmp`;
    try { fs.writeFileSync(tmp, `${o.answer}\n`, { mode: 0o600 }); fs.renameSync(tmp, ans); } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } err = 'save'; break; }
    sortBatch = null;
    for (let i = 0; i < 20; i++) { // 새 프로젝트를 목록에 읽은 뒤 반영한다. 다른 갱신이 돌던 중이라 건너뛰었으면 잠깐 뒤 다시
      await ST.refresh();
      if (!fs.existsSync(ans)) break;
      await sleep(500);
    }
    checkSortAnswer(); // 그래도 남았으면 여기서 반영한다(답 파일이 없으면 아무 일도 없다)
    const b = sortBatch; sortBatch = null;
    if (!b || !b.ok) { err = 'save'; sortLog(`round=${round} apply failed`); break; }
    sortLog(`round=${round} moved=${b.moved} hidden=${b.hidden} left=${b.left} adds=${o.adds.length}`);
    tot.moved += b.moved; tot.hidden += b.hidden; tot.left += Math.max(0, snap.items.length - b.moved - b.hidden);
    snap = L.unsortedSnapshot({ ...personalSortInput(), state: S.projState, sorted: S.projUi.unsorted, picks: S.projUi.entrySort, list: proj.list, skip: tried });
  }
  if (snap && snap.items.length) tot.left += snap.items.length + (snap.left | 0); // 묶음 상한·오류로 이번에 반영하지 못한 것(오류 난 묶음 포함)
  if (err && round === 1 && !tot.moved && !tot.hidden) { fail(err); return; }
  WS.sendToRenderer('proj:sorted', { ok: true, moved: tot.moved, hidden: tot.hidden, added: tot.added, left: tot.left, ...(err ? { partial: err } : {}) });
}
// 분류 맡기기는 개인 칸에서만, 개인 기록만 개인 계정 모델에 보낸다(회사 기록은 회사 칸 밖으로 나가지 않는다)
function personalSortInput() {
  if (!Array.isArray(proj.raw.parts)) return { registry: proj.raw.registry, entries: proj.raw.entries, todos: S.cache.todos }; // 시험용 가짜 데이터
  const me = proj.raw.parts.find((p) => p.space === 'me');
  return { registry: me ? me.registry : [], entries: me ? me.entries : [], todos: S.cache.todos.filter((t) => (t.space || 'me') === 'me') };
}
function startSort() {
  if (sortRunning) return { ok: false, reason: 'running' };
  if (curSp() !== 'me') return { ok: false, reason: 'space' };
  const snap = L.unsortedSnapshot({ ...personalSortInput(), state: S.projState, sorted: S.projUi.unsorted, picks: S.projUi.entrySort, list: proj.list });
  if (!snap.items.length) return { ok: false, reason: 'empty' };
  if (!PERSIST || !ROOT) return { ok: false, reason: 'save' }; // 시험·스모크는 실제 data 에 쓰지 않고 claude 도 띄우지 않는다
  try { fs.mkdirSync(sortDir(), { recursive: true, mode: 0o700 }); } catch { return { ok: false, reason: 'save' }; }
  try { fs.unlinkSync(path.join(sortDir(), 'answer.txt')); } catch { /* 없으면 그만 */ } // 지난 답이 새 목록에 섞이지 않게
  if (!L.writeJsonAtomic(path.join(sortDir(), 'snapshot.json'), { made: new Date().toISOString(), ...snap }, 'sort-snapshot')) return { ok: false, reason: 'save' };
  sortRunning = true;
  sortInBackground(snap).catch(() => WS.sendToRenderer('proj:sorted', { ok: false, reason: 'run' })).finally(() => { sortRunning = false; sortBatch = null; });
  return { ok: true, n: snap.items.length + (snap.left | 0) };
}
ipcMain.handle('projects:ask-maru-sort', (e) => (SYS.fromMain(e) ? startSort() : { ok: false, reason: 'invalid' }));
// 새벽 정리 뒤 하루 한 번 저절로 돈다(사용자 요청 2026-12-10): 새벽 정리(launchd 03:30)가 끝났을 04:00 이후, 그날 아직 안 돌았으면 갱신 때 시작한다.
// 그 시각에 앱이 꺼져 있었으면 다음에 앱을 열 때 돈다. 하루에 한 번만 시도한다(실패해도 다음 날). 기록: data/state/sort/auto.json {"day"}
const SORT_AUTO_HOUR = 4;
function autoSortTick(now = new Date()) {
  if (!PERSIST || !ROOT || sortRunning || !S.refreshed || now.getHours() < SORT_AUTO_HOUR) return;
  if (fs.existsSync(path.join(ROOT, 'data', 'state', 'lock.d'))) return; // 새벽 정리·회고가 아직 기억을 쓰는 중: 끝난 뒤의 갱신에서 시작한다
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; const f = path.join(sortDir(), 'auto.json');
  const cur = L.readRegular(f, 4096, false);
  let last = ''; try { last = cur && !cur.truncated ? String(JSON.parse(cur.text).day || '') : ''; } catch { last = ''; }
  if (last === day) return;
  try { fs.mkdirSync(sortDir(), { recursive: true, mode: 0o700 }); } catch { return; }
  if (!L.writeJsonAtomic(f, { day }, 'sort-auto')) return; // 먼저 적는다: 실패하거나 앱을 껐다 켜도 같은 날 다시 돌지 않는다
  const r = startSort();
  if (r.ok) WS.sendToRenderer('proj:sort-auto', { n: r.n });
}
// 갱신 때 부른다: 답 파일이 있으면 스냅샷과 대조해 반영하고, 답 파일을 지운다. 뒤에서 도는 중이면 결과를 sortBatch 에 남기고(알림은 실행 끝에 한 번),
// 그 밖(마루 세션이 직접 쓴 답)이면 바로 화면에 알린다(문장은 앱의 i18n 문구뿐).
function checkSortAnswer() {
  if (!PERSIST || !ROOT) return;
  const ans = path.join(sortDir(), 'answer.txt');
  try { fs.lstatSync(ans); } catch { return; }
  const r = L.readRegular(ans, L.SORT_ANSWER_MAX_BYTES, false);
  const sn = L.readRegular(path.join(sortDir(), 'snapshot.json'), 1024 * 1024, false);
  let snap; try { snap = sn && !sn.truncated ? JSON.parse(sn.text) : null; } catch { snap = null; }
  try { fs.unlinkSync(ans); } catch { /* 다음 갱신에 다시 본다 */ }
  let out = { ok: false };
  if (r && !r.truncated && snap && Array.isArray(snap.items)) {
    ST.loadProjUi();
    const items = snap.items.filter((x) => x && typeof x.id === 'string' && L.ENTRY_ID_RE.test(x.id) && typeof x.tag === 'string');
    const res = L.applySortAnswer(S.projUi, L.parseSortAnswer(r.text), { items }, proj.list);
    const c = res ? commitProjUi(res.ui) : { ok: false };
    if (c.ok) out = { ok: true, moved: res.moved, hidden: res.hidden, left: Math.max(0, items.length - res.moved - res.hidden) };
  }
  if (sortRunning) { sortBatch = out; return; }
  WS.sendToRenderer('proj:sorted', out);
}
// "새 프로젝트" 요청: 앱은 projects.txt 를 쓰지 않는다(docs/specs/todos.md R1). 고정 문장을 마루 작업 공간의 입력줄에 채울 뿐이다(Enter 는 보내지 않는다).
// 대상과 준비 조건은 "스쿼드 만들기" 요청과 같다. 렌더러는 아무 값도 주지 않는다(이름은 사용자가 입력창에서 이어 적고, 태그·슬러그는 마루가 정한다)
ipcMain.handle('projects:request-new', (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  if (S.squadAsking || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy' };
  S.squadAsking = true;
  try {
    const maru = [wsOf(S.activeId), ...wsOrder()].filter((w, i, a) => w && !w.fx && a.indexOf(w) === i && L.maruEligible(w) && isMaruWs(w));
    if (!maru.length) return { ok: false, reason: 'no-maru' };
    const w = maru.find((x) => x.term);
    if (!w) return { ok: false, reason: 'no-term' };
    const held = w.readOn === true;
    if (!held && !w.bracketed) return { ok: false, reason: 'not-ready' };
    if (!held && OPEN.agentBusy(w)) return { ok: false, reason: 'agent-busy' };
    const r = OPEN.deliverPrompt(w, WS.tr('proj.new.askLine'));
    if (!r.ok) return { ok: false, reason: r.reason === 'no-term' ? 'no-term' : 'not-ready' };
    WS.activate(w.id);
    return { ok: true, id: w.id, ...(r.held ? { held: true } : {}) };
  } finally { S.squadAsking = false; }
});
// ---- 기억 보기(읽기 전용) ----
// 시험 전용(MARU_APP_UI=memory|memgraph): 지어낸 중립 기억 25개. 실제 기억 폴더는 읽지 않는다.
function fakeMemories() {
  const day = 86400000; const base = Date.UTC(2026, 5, 20);
  // 화면용 한국어 제목·설명(영어는 아래 name·description 을 그대로 쓴다): 언어를 바꾸면 같은 기억이 다른 글로 보이는지 확인하는 용도
  const KO = {
    'likes-short-answers': ['짧은 답을 선호함', '결론을 먼저 말하고 자세한 내용은 물을 때만'],
    'works-night-hours': ['저녁 시간에 작업함', '세션이 주로 저녁 식사 뒤라서 아침 일정은 피함'],
    'knows-typescript': ['타입스크립트에 익숙함', '타입과 도구의 기본 설명은 건너뜀'],
    'uses-two-monitors': ['모니터 두 대를 씀', '왼쪽 화면에 터미널, 오른쪽 화면에 브라우저'],
    'weekly-review-habit': ['금요일마다 한 주를 돌아봄', '금요일 오후에 짧은 글로 주간 회고'],
    'reply-format': ['답변 형식', '대화 답변은 일반 문단으로, 무거운 제목은 쓰지 않음'],
    'ask-before-delete': ['지우기 전에 먼저 물음', '확인 없이는 파일을 지우지 않음'],
    'dry-run-first': ['먼저 시험 실행', '일괄 변경은 실행 전에 무엇이 바뀌는지 보여 줌'],
    'no-emoji': ['커밋에 이모지 쓰지 않음', '커밋 메시지는 글자만 씀'],
    'test-before-claim': ['끝났다고 하기 전에 시험', '테스트를 돌리고 정확한 결과를 보고함'],
    'small-commits': ['작은 커밋', '커밋 하나에 논리적 변경 하나'],
    'commit-style': ['커밋 메시지 형식', '명령형 제목 60자 이내, 본문에는 이유를 씀'],
    'note-template': ['노트 양식', '주간·프로젝트 노트에 쓰는 제목들'],
    'flaky-test-notes': ['불안정한 테스트 메모', '간헐적으로 실패하는 테스트와 다시 돌리는 법'],
    'ci-pipeline-overview': ['CI 파이프라인 개요', '단계: 린트, 단위 테스트, 패키징, 배포'],
    'backup-before-migrate': ['옮기기 전에 백업', '형식을 바꾸기 전에 데이터 폴더를 따로 복사함'],
    'release-checklist': ['릴리스 점검표', '릴리스 후보를 만드는 순서'],
    'changelog-rules': ['변경 기록 규칙', '사용자 입장의 문장, 추가·변경·수정으로 묶음'],
    'garden-app-redesign': ['정원 앱 다시 설계', '식물 관리 앱을 달력 중심 화면으로 바꾸는 중'],
    'garden-watering-model': ['물 주기 일정 모델', '식물별 간격에 계절 보정을 더함'],
    'design-tokens': ['디자인 토큰', '앱들이 함께 쓰는 색과 간격'],
    'recipe-site-launch': ['레시피 사이트 공개', '정적 레시피 사이트, 다음 달 공개 목표'],
    'recipe-import-script': ['레시피 가져오기 스크립트', '글자 파일 레시피를 사이트 형식으로 바꿈'],
    'budget-tracker': ['가계부', '분류별 차트가 있는 월별 예산 표'],
    'travel-plan-autumn': ['가을 여행 계획', '대략의 일정과 짐 목록'],
  };
  const M = (slug, type, name, description, tags, links, body, ago) => ({ slug, type, name, description, tags, links, body, modified: base - ago * day, titles: { ko: KO[slug][0], en: name }, descs: { ko: KO[slug][1], en: description } });
  return L.buildMemoryModel([
    M('likes-short-answers', 'user', 'Prefers short answers', 'Wants the conclusion first and details only when asked', ['style'], ['reply-format'], 'Lead with the result.\nKeep explanations to a few lines unless asked for more.\nSee [[reply-format]] for the layout.', 2),
    M('works-night-hours', 'user', 'Works in the evening', 'Most sessions happen after dinner, so avoid morning-only schedules', ['routine'], ['weekly-review-habit'], 'Sessions are usually between 20:00 and 24:00.\nRelated: [[weekly-review-habit]].', 9),
    M('knows-typescript', 'user', 'Comfortable with TypeScript', 'Skip basic explanations of types and tooling', ['style', 'tooling'], [], 'Strong with TypeScript and Node.\nLess familiar with native build chains.', 30),
    M('uses-two-monitors', 'user', 'Uses two monitors', 'Terminal on the left screen, browser on the right', ['routine'], [], 'Keep terminal output narrow enough for half a screen.', 41),
    M('weekly-review-habit', 'user', 'Reviews the week on Fridays', 'A short written review every Friday afternoon', ['routine', 'notes'], ['works-night-hours', 'note-template'], 'Friday review: what shipped, what slipped, what next.\nTemplate lives in [[note-template]].', 12),
    M('reply-format', 'feedback', 'Reply format', 'Plain paragraphs, no heavy headings in chat answers', ['style'], ['likes-short-answers'], 'Use plain paragraphs.\nAvoid nested bullets.\nWhy: long structured replies were skipped.\nSee [[likes-short-answers]].', 3),
    M('ask-before-delete', 'feedback', 'Ask before deleting', 'Never remove files without confirmation', ['safety'], ['dry-run-first'], 'Deleting needs an explicit yes.\nPrefer moving to trash.\nRelated: [[dry-run-first]].', 5),
    M('dry-run-first', 'feedback', 'Dry run first', 'Show what a bulk change would do before doing it', ['safety', 'tooling'], ['ask-before-delete', 'backup-before-migrate'], 'For bulk edits print a dry run.\nHow to apply: run the same command with the apply flag.', 7),
    M('no-emoji', 'feedback', 'No emoji in commits', 'Commit messages stay plain text', ['style', 'git'], ['commit-style'], 'Plain text only in commit messages.\nSee [[commit-style]].', 16),
    M('test-before-claim', 'feedback', 'Test before claiming done', 'Run the suite and report the exact result', ['testing'], ['flaky-test-notes'], 'Never say it works without running it.\nQuote the count printed by the runner.\nSee [[flaky-test-notes]].', 1),
    M('small-commits', 'feedback', 'Small commits', 'One logical change per commit', ['git'], ['commit-style'], 'Split unrelated changes.\nSee [[commit-style]].', 22),
    M('commit-style', 'reference', 'Commit message style', 'Imperative subject under 60 characters, body explains why', ['git', 'style'], ['small-commits', 'no-emoji'], 'Subject: imperative mood.\nBody: why, not what.\nRelated: [[small-commits]], [[no-emoji]].', 25),
    M('note-template', 'reference', 'Note template', 'Headings used for weekly and project notes', ['notes'], [], 'Sections: Goal, Done, Open, Next.\nKeep each under five lines.', 33),
    M('flaky-test-notes', 'reference', 'Flaky test notes', 'Known intermittent tests and how to rerun them', ['testing'], ['ci-pipeline-overview'], 'Two timing tests fail under load.\nRerun once before investigating.\nPipeline: [[ci-pipeline-overview]].', 11),
    M('ci-pipeline-overview', 'reference', 'CI pipeline overview', 'Stages: lint, unit tests, package, publish', ['testing', 'tooling'], ['flaky-test-notes', 'release-checklist'], 'Stages run in order.\nPublishing is manual.\nSee [[release-checklist]].', 14),
    M('backup-before-migrate', 'reference', 'Backup before migrating', 'Copy the data folder aside before any format change', ['safety', 'tooling'], ['dry-run-first'], 'cp the data folder to a dated copy first.\nSee [[dry-run-first]].', 19),
    M('release-checklist', 'reference', 'Release checklist', 'Steps to cut a release candidate', ['release'], ['ci-pipeline-overview', 'changelog-rules'], 'Bump the version, run tests, write notes.\nSee [[changelog-rules]].', 8),
    M('changelog-rules', 'reference', 'Changelog rules', 'User-facing wording, grouped by added/changed/fixed', ['release', 'notes'], ['release-checklist'], 'Write for users.\nGroup entries.\nRelated: [[release-checklist]].', 27),
    M('garden-app-redesign', 'project', 'Garden app redesign', 'Moving the plant tracker to a calendar-first layout', ['garden', 'design'], ['garden-watering-model', 'design-tokens'], 'Goal: calendar-first home screen.\nDepends on [[garden-watering-model]] and [[design-tokens]].', 4),
    M('garden-watering-model', 'project', 'Watering schedule model', 'Per-plant intervals with seasonal adjustment', ['garden'], ['garden-app-redesign'], 'Intervals are stored per plant.\nSeasonal factor applies in summer.\nUsed by [[garden-app-redesign]].', 6),
    M('design-tokens', 'project', 'Design tokens', 'Shared colours and spacing for the apps', ['design', 'tooling'], ['garden-app-redesign', 'recipe-site-launch'], 'Tokens exported as JSON.\nConsumers: [[garden-app-redesign]], [[recipe-site-launch]].', 10),
    M('recipe-site-launch', 'project', 'Recipe site launch', 'Static recipe site, target launch next month', ['recipes', 'release'], ['design-tokens', 'recipe-import-script'], 'Static generator, no server.\nImport recipes with [[recipe-import-script]].', 13),
    M('recipe-import-script', 'project', 'Recipe import script', 'Converts plain text recipes to the site format', ['recipes', 'tooling'], ['recipe-site-launch', 'dry-run-first'], 'Reads text files, writes JSON.\nAlways dry run first: [[dry-run-first]].\nMissing target: [[no-such-memory]].', 17),
    M('budget-tracker', 'project', 'Budget tracker', 'Monthly budget spreadsheet with category charts', ['finance'], [], 'Three tabs: income, spending, summary.\nCharts refresh on open.', 35),
    M('travel-plan-autumn', 'project', 'Autumn trip plan', 'Rough itinerary and packing list', ['travel'], ['note-template'], 'Itinerary draft in progress.\nUses [[note-template]].', 44),
  ]);
}
let fakeMemCache = null;
// 비동기 읽기: 캐시에는 Promise 가 들어가므로 읽는 중에 온 요청은 같은 Promise 를 나눠 쓴다(중복 읽기 없음). 실패해도 거부하지 않고 빈 목록을 준다.
// 기억 보기(spaces.md): 어느 칸에서 열든 개인 + active 회사들을 하나로(앱 화면만. Claude 세션의 읽기 규칙은 따로다)
const memScopesNow = () => { const sp = require('./spaces'); const r = sp.readSpaces(); return L.memScopes(sp.curSpace(), r ? r.companies : []); };
function memDirOfScope(space) {
  if (space === 'me') return ST.memDir();
  let real; try { real = fs.realpathSync(ROOT); } catch { return null; }
  return path.join(require('./spaces').claudeDirFor(space), 'projects', L.projectSlug(real), 'memory');
}
const memListCache0 = L.ttlCache(L.MEMV_CACHE_TTL_MS, () => {
  const none = { items: [], skipped: 0 };
  return Promise.all(memScopesNow().map(async (s) => { const md = memDirOfScope(s.space); const r = md ? await L.readMemoryFiles(md).catch(() => none) : none; return { ...s, items: r.items, skipped: r.skipped, failed: !!r.failed }; }))
    .then((parts) => L.mergeMemoryScopes(parts)).catch(() => none);
});
const memListCache = { get() { return memListCache0.get(); }, reset() { memListCache0.reset(); } }; // 칸과 상관없이 하나의 목록
// 기억 알림: 기억 폴더(개인 + active 회사)의 파일 이름을 주기로 보고, 새로 생긴 파일만 화면에 알린다(제목·종류·slug 만 보낸다. 본문은 보내지 않는다)
const memWatchState = new Map(); const memTries = new Map(); // 칸마다 { known, mtimes }
// 기억 파일 하나를 읽어 화면에 보낼 값(제목·종류·slug)으로. 링크·하드링크·읽기 실패는 null
function memToastItem(md, n, space) {
  try { const p = path.join(md, n); const st = fs.lstatSync(p); if (st.isFile() && st.nlink === 1) { const r = L.readRegular(p, L.MEMV_FILE_MAX_BYTES, false); const it = r ? L.parseMemoryFile(r.text, n.slice(0, -3), st.mtimeMs) : null; return it ? { slug: L.memViewSlug(space, it.slug), type: it.type, name: it.name, titles: it.titles } : null; } } catch {}
  return null;
}
function memWatchScope(space, out, upd) {
  const md = memDirOfScope(space); if (!md) return;
  let names; try { names = fs.readdirSync(md); } catch { return; }
  const cur = new Map(); // 수정 시각: 회고가 고친 기억을 「기억 보러가기」가 바로 열게 한다
  for (const n of L.memFileNames(names)) { try { const st = fs.lstatSync(path.join(md, n)); if (st.isFile()) cur.set(n, st.mtimeMs); } catch {} }
  const stt = memWatchState.get(space);
  if (!stt) { memWatchState.set(space, { known: new Set(L.memFileNames(names)), mtimes: cur }); return; } // 첫 점검: 켤 때 있던 기억은 알리지 않는다
  const fresh = L.memNewNames(stt.known, names);
  const changed = L.memChangedNames(stt.mtimes, cur).filter((n) => stt.known.has(n)); stt.mtimes = cur;
  fresh.forEach((n, k) => {
    if (k >= L.MEM_TOAST_MAX) { stt.known.add(n); return; }
    const it = memToastItem(md, n, space);
    const key = space + '/' + n;
    if (!it) { const c = (memTries.get(key) || 0) + 1; if (c < L.MEM_TOAST_TRIES) { memTries.set(key, c); return; } } // 쓰는 중일 수 있다: 다음 점검에서 다시 본다
    memTries.delete(key); stt.known.add(n);
    if (it) out.push(it);
  });
  for (const n of changed.slice(0, L.MEM_TOAST_MAX)) { const it = memToastItem(md, n, space); if (it) upd.push(it); }
}
function memWatch() {
  if (!S.win || S.win.isDestroyed()) return;
  const out = []; const upd = [];
  for (const s of memScopesNow()) memWatchScope(s.space, out, upd);
  if (!out.length && !upd.length) return;
  memListCache.reset(); memMetasCache.reset(); // 「기억 보러가기」가 새 기억·고친 기억을 바로 찾게 한다
  if (out.length) { WS.sendToRenderer('mem:new', out); try { require('./notices').memAdded(out); } catch { /* 무시 */ } }
  if (upd.length) WS.sendToRenderer('mem:upd', upd); // 본문은 보내지 않는다(렌더러가 MEM_TOAST_MAX 로 자른다)
}
// 화면은 이 목록만 받는다(경로·파일 이름은 보내지 않는다). 기억 내용은 로그에 남기지 않는다.
ipcMain.handle('memories:list', (e) => {
  if (!SYS.fromMain(e)) return null;
  if (TEST_UI === 'memory' || TEST_UI === 'memgraph' || TEST_UI === 'memtoast' || TEST_UI === 'memupd') { if (!fakeMemCache) fakeMemCache = fakeMemories(); return { items: fakeMemCache, skipped: 0 }; }
  return memListCache.get();
});
// @MX:ANCHOR [mem-edit-ipc] 기억 보기 「말로 고치기」: 고른 기억 1건을 scripts/mem-edit.sh 로 고치고 직전 1건을 되돌린다
// @MX:SPEC docs/specs/memory-loop.md
// 화면은 slug 와 지시만 보낸다. main 이 지금 기억 목록에 있는 slug 인지 대조하고 파일 이름을 만든다(경로는 화면에서 오지 않는다).
// 한 번에 하나만 돈다. 결과는 { ok, code, msg, before, after } (before/after 는 그 기억 파일의 글, 바뀐 줄을 보이는 데 쓴다).
const MEMEDIT_TIMEOUT_MS = 300 * 1000; // 스크립트의 모델 한도(180초) + 잠금 기다림(최대 25초) + 검사보다 넉넉히. 넘으면 프로세스 묶음에 TERM(스크립트의 EXIT 가 되돌린다)
let memEditBusy = false;
function memEditFile(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug)) return null;
  return `${slug}.md`;
}
function memEditRead(md, f) { try { const r = L.readRegular(path.join(md, f), L.MEMV_FILE_MAX_BYTES, false); return r && !r.truncated ? r.text : null; } catch { return null; } }
function memEditFake(mode, slug, text) { // 시험 화면(MARU_APP_UI=memory): 가짜 목록의 본문만 바꾼다(파일·모델 없음)
  if (!fakeMemCache) fakeMemCache = fakeMemories();
  const m = fakeMemCache.find((x) => x.slug === slug); if (!m) return { ok: false, code: 2, msg: 'unknown' };
  const before = m.body || '';
  if (mode === 'undo') { if (typeof m.prevBody !== 'string') return { ok: false, code: 2, msg: I18N.t(S.lang, 'mem.edit.noUndo') }; m.body = m.prevBody; delete m.prevBody; return { ok: true, code: 0, msg: I18N.t(S.lang, 'mem.edit.undone'), before, after: m.body }; }
  m.prevBody = before; m.body = `${before.replace(/\n+$/, '')}\n${text.split('\n')[0].slice(0, 80)}`;
  return { ok: true, code: 0, msg: I18N.t(S.lang, 'mem.edit.fakeDone'), before, after: m.body };
}
// 스크립트 한 번 -> { code, last }. code -1 은 시간 초과, -2 는 띄우지 못함. last 는 마지막 출력 줄(사용자에게 보일 까닭)
function memScript(space, mode, f, input, o = {}) { // o: { script, env }
  return new Promise((resolve) => {
    let out = ''; let done = false; let child = null;
    const fin = (code) => { if (done) return; done = true; clearTimeout(timer); try { if (code === -1 && child && child.pid) process.kill(-child.pid, 'SIGTERM'); } catch { /* 끝남 */ } resolve({ code, last: out.split('\n').map((s) => s.trim()).filter(Boolean).pop() || '' }); }; // 묶음째 TERM: 모델도 멈추고 스크립트의 EXIT 가 되돌린다
    const timer = setTimeout(() => fin(-1), MEMEDIT_TIMEOUT_MS);
    try {
      child = require('child_process').spawn(require('./platform').bashBin() || '/bin/bash', [path.join(ROOT, 'scripts', o.script || 'mem-edit.sh'), mode, f], { cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], env: { ...SYS.childEnv(true, ST.spaceVarsOf(space)), ...(o.env || {}) }, detached: true });
      child.stdout.on('data', (d) => { if (out.length < 8192) out += d.toString('utf8'); });
      child.on('error', () => fin(-2)); child.on('close', (c) => fin(c));
      child.stdin.on('error', () => { /* 일찍 끝나면 무시 */ });
      child.stdin.end(input);
    } catch { fin(-2); }
  });
}
// 프로젝트의 메모리 창(projects R14)이 쓰는 길: 모델 없이 set·drop·undo. 「말로 고치기」와 한 번에 하나만 돈다
// room: 메모리를 따로 두는 프로젝트면 그 폴더를 가리키는 환경(project-memory)
async function memDirect(space, mode, slug, input, room) {
  const f = memEditFile(slug); if (!f || !ROOT || !PERSIST || TEST_UI) return { code: 2, last: '' };
  if (memEditBusy) return { code: 12, last: I18N.t(S.lang, 'mem.edit.busy') };
  memEditBusy = true;
  try { return await memScript(space, mode, f, input, { env: room }); } finally { memEditBusy = false; memListCache.reset(); memMetasCache.reset(); }
}
// 「전체 메모리 사용」 스위치(project-memory): 쌓인 기억과 일지를 옮긴다. mode: off(따로 두기) | on(합치기) | sync(설정에 맞춰 마저 옮기기)
async function memRoom(space, mode, key = '') {
  if (!ROOT || !PERSIST || TEST_UI) return { code: 2, last: '' };
  if (memEditBusy) return { code: 12, last: '' };
  memEditBusy = true;
  try { return await memScript(space, mode, key, '', { script: 'mem-room.sh' }); } finally { memEditBusy = false; memListCache.reset(); memMetasCache.reset(); }
}
async function memEditRun(mode, slug, text) {
  if (memEditBusy) return { ok: false, code: 12, msg: I18N.t(S.lang, 'mem.edit.busy') };
  if (TEST_UI) return TEST_UI === 'memory' || TEST_UI === 'memgraph' ? memEditFake(mode, slug, text) : { ok: false, code: 2, msg: I18N.t(S.lang, 'mem.edit.fail') }; // 시험 화면은 실제 data 를 쓰지 않는다
  const ps = L.memSlugParse(slug, memScopesNow()); // 보이는 칸(개인 + active 회사)의 기억만. 실행 환경은 기억의 주인 칸(ps.space)이다
  const f = ps ? memEditFile(ps.slug) : null; const md = ps ? memDirOfScope(ps.space) : null;
  if (!f || !md || !ROOT || !PERSIST) return { ok: false, code: 2, msg: I18N.t(S.lang, 'mem.edit.fail') };
  memEditBusy = true; // 목록을 기다리는 동안 들어온 두 번째 요청도 막는다
  try {
    const cur = await memListCache.get();
    if (!cur || !Array.isArray(cur.items) || !cur.items.some((m) => m.slug === slug)) return { ok: false, code: 2, msg: I18N.t(S.lang, 'mem.edit.gone') };
    const before = memEditRead(md, f);
    const r = await memScript(ps.space, mode, f, mode === 'edit' ? text : '');
    memListCache.reset(); memMetasCache.reset();
    const after = memEditRead(md, f);
    const msg = r.code === -1 ? I18N.t(S.lang, 'mem.edit.timeout') : r.code === -2 ? I18N.t(S.lang, 'mem.edit.fail') : L.memvLine(r.last, 420); // 질문의 답은 300자 안쪽 한 줄로 온다
    return { ok: r.code === 0, code: r.code, msg, before, after };
  } finally { memEditBusy = false; }
}
ipcMain.handle('memories:edit', (e, slug, text) => {
  if (!SYS.fromMain(e) || typeof text !== 'string') return { ok: false, code: 2, msg: '' };
  const t = text.trim(); if (!t || t.length > 2000) return { ok: false, code: 2, msg: I18N.t(S.lang, 'mem.edit.tooLong') };
  return memEditRun('edit', slug, t);
});
ipcMain.handle('memories:undo', (e, slug) => (SYS.fromMain(e) ? memEditRun('undo', slug, '') : { ok: false, code: 2, msg: '' }));
// 기억의 출처 'url:' 항목을 바깥 브라우저로 연다. https 만, main 이 읽은 기억 목록에 있는 출처만(화면이 임의 주소를 보낼 수 없다).
ipcMain.handle('memories:open-url', (e, src) => {
  if (!SYS.fromMain(e) || typeof src !== 'string' || src.length > 200) return false;
  const url = L.memSourceUrl(src);
  if (!url) return false;
  const cur = memListCache.get();
  const known = cur && Array.isArray(cur.items) && cur.items.some((m) => m.okf && Array.isArray(m.okf.sources) && m.okf.sources.includes(src));
  if (!known) return false;
  shell.openExternal(url).catch(() => { /* 열기 실패는 무시 */ });
  return true;
});
// ---- 프로젝트 IPC: 키는 main 의 요약 목록과 대조하고, 문장·이름·상태는 main 이 가진 값으로 다시 만든다 ----
ipcMain.handle('projects:detail', (e, key) => {
  if (!SYS.fromMain(e)) return null;
  const s = findProject(key);
  if (!s) return null;
  const d = L.buildProjectDetail({ summary: s, registry: proj.raw.registry, entries: proj.raw.entries, state: S.projState, todos: S.cache.todos, memories: projectMetas(), list: proj.list, today: todayStr(), sorted: S.projUi.unsorted, picks: S.projUi.entrySort });
  if (d) { d.space = s.space || 'me'; if (s.spaceName) d.spaceName = s.spaceName; } // 주인 칸(렌더러가 꼬리표·분류 맡기기 단추에 쓴다)
  if (d && Array.isArray(d.todos)) { // 눌러서 원래 세션으로 갈 수 있는 항목 표시(프롬프트가 있을 때)와 출처 힌트
    const src = OPEN.srcCache.get();
    d.todos = d.todos.map((t) => { const it = S.cache.todos[t.idx]; const h = it && (!it.space || it.space === 'me') ? L.todoSrcHint(L.findTodoSrc(src, it)) : null; return { ...t, canOpen: !!(it && it.prompt), ...(h ? { src: h } : {}) }; });
  }
  return d;
});
// 달력 카드·하루 보기: 인자는 'YYYY-MM' / 'YYYY-MM-DD' 문자열뿐이고 main 이 다시 검증한다. 일지·회고는 이미 읽어 둔 캐시(proj)만 쓰고 디스크를 다시 읽지 않는다.
ipcMain.handle('days:month', (e, ym) => {
  if (!SYS.fromMain(e) || !L.parseYm(ym)) return null;
  const on = SYS.calOn();
  const fm = on ? require('./spaces').filterMonth(SYS.calMonthGet(ym).events) : null; // 칸별 목록: 회사 칸은 그 회사로 정한 목록의 일정만
  return { ym, today: todayStr(), days: L.buildMonthSummary({ entries: proj.raw.entries, diaries: proj.diaries, events: fm ? fm.items : null, ym }), calendarOn: on, calNeedLists: !!(fm && fm.needLists) };
});
ipcMain.handle('days:detail', (e, day) => {
  if (!SYS.fromMain(e) || !L.validDay(day) || !L.parseYm(day.slice(0, 7))) return null;
  const on = SYS.calOn();
  let events = { state: 'off', items: [] };
  if (on) { // 상세(day 읽기)가 준비되면 그것을, 아니면 달 캐시의 가벼운 목록을 detail 표지와 함께 준다(렌더러가 행을 먼저 그리고 상세는 나중에 채운다)
    const dd = SYS.calDayGet(day);
    const SP = require('./spaces');
    if (dd.state === 'ok') { const fd = SP.filterDay(dd.events); events = { state: 'ok', detail: 'ok', items: fd.items, needLists: fd.needLists }; }
    else { const r = SYS.calMonthGet(day.slice(0, 7)); const fe = SP.filterEvents(r.state === 'ok' ? (r.events[day] || []) : []); events = { state: r.state, detail: dd.state, perm: !!(r.perm || dd.perm), items: fe.items, needLists: fe.needLists }; }
  }
  const d = proj.diaries.get(day) || null;
  return { day, isToday: day === todayStr(), diary: d ? { title: d.title, body: d.body } : null, groups: L.buildDayGroups({ entries: proj.raw.entries, day, registry: proj.raw.registry, state: S.projState, sorted: S.projUi.unsorted, picks: S.projUi.entrySort }), calendarOn: on, events };
});
// 상태 쓰기는 프로젝트(key)의 주인 칸 project-state.json 한 곳에만 한다(합친 상태에서 주인이 그 칸인 키만 잘라 쓴다)
function commitProjState(next, key) {
  const owner = ST.projSpaceOf(key);
  const slice = L.projectStateSlice(next, proj.owners, owner, 'me');
  if (!next || !L.projectStateFits(slice)) return { ok: false, reason: 'size' }; // 읽기 상한을 넘는 상태는 쓰지 않는다(다음 읽기에서 손상으로 치워지므로)
  const f = ST.projStateFile(owner);
  if (FAKE_PROJ || !ROOT || !f || S.projStateBad.has(owner) || !L.saveProjectState(f, slice)) return { ok: false, reason: 'save' }; // 시험용 가짜 데이터는 저장하지 않는다
  S.projStateBy = { ...S.projStateBy, [owner]: slice }; ST.recomputeProjects();
  return { ok: true };
}
// "완료로 옮기기": 남은 일이 있으면 네이티브 창으로 먼저 알리고, 승인하면 그 항목들을 '안 함'으로 기록한 뒤 완료 처리한다.
// "다시 열기"는 그 기록을 되돌리지 않는다(되돌아오려면 회고가 다시 올려야 하고, 기록은 7일 뒤 풀린다).
let projDoneAsking = false;
const todoMarkId = (item) => item.tag + '\n' + (item.project || '') + '\n' + L.todoKey(item); // 같은 항목인지 가르는 키(태그·프로젝트·제목·프롬프트)
ipcMain.handle('projects:set-status', async (e, key, status) => {
  const s = SYS.fromMain(e) ? findProject(key) : null;
  if (!s || s.kind !== 'project' || (status !== 'open' && status !== 'done')) return { ok: false, reason: 'invalid' };
  ST.loadProjState(); // 파일을 직접 고친 경우를 반영
  const pend = status === 'done' ? L.projectOpenTodos({ summary: s, registry: proj.raw.registry, state: S.projState, todos: S.cache.todos, sorted: S.projUi.unsorted, picks: S.projUi.entrySort }) : [];
  if (!pend.length) return commitProjState(L.stateWithStatus(S.projState, s.key, status, todayStr()), s.key);
  if (projDoneAsking) return { ok: false, reason: 'busy' };
  projDoneAsking = true;
  try {
    const shownKeys = new Set(pend.map((p) => todoMarkId(p.item))); // 창을 띄운 시점에 보여 준 항목만 기록한다
    const ans = await WS.box({ type: 'warning', buttons: [WS.tr('dlg.projDone.ok'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr('dlg.projDone.title', { n: pend.length }), detail: WS.tr('dlg.projDone.detail') });
    if (ans.response !== 0) return { ok: false, reason: 'cancel' };
    const s2 = findProject(key); // 묻는 동안 목록이 바뀌었을 수 있다: 다시 대조하고 그 시점의 남은 일을 쓴다
    if (!s2 || s2.kind !== 'project') return { ok: false, reason: 'invalid' };
    ST.loadProjState();
    const t = nowSec();
    const nextState = L.stateWithStatus(S.projState, s2.key, 'done', todayStr());
    if (!nextState || !L.projectStateFits(nextState)) return { ok: false, reason: 'size' }; // 저장할 수 없는 상태면 표시를 쓰기 전에 거부한다
    const bySpace = new Map(); // 표시는 할 일의 주인 칸 todo-done.txt 에 쓴다
    L.projectOpenTodos({ summary: s2, registry: proj.raw.registry, state: S.projState, todos: S.cache.todos, sorted: S.projUi.unsorted, picks: S.projUi.entrySort }).filter((p) => shownKeys.has(todoMarkId(p.item))).forEach((p) => {
      const en = L.makeTodoDone(p.item, 'skip', t); if (!en) return;
      const sp = p.item.space || 'me'; bySpace.set(sp, [...(bySpace.get(sp) || []), en]);
    });
    if (PERSIST) ST.loadTodoDone();
    const written = [];
    for (const [sp, es] of bySpace) {
      if (!ST.commitTodoDone(sp, L.addTodoDone(S.todoDone[sp], es, t))) { for (const [wsp, wes] of written) ST.commitTodoDone(wsp, L.removeTodoDone(S.todoDone[wsp], wes)); return { ok: false, reason: 'save' }; }
      written.push([sp, es]);
    }
    const r = commitProjState(nextState, s2.key);
    if (!r.ok && written.length) { // 완료 처리가 실패하면 방금 쓴 줄을 거둔다. 거두지도 못하면 따로 알린다
      if (PERSIST) ST.loadTodoDone();
      for (const [wsp, wes] of written) if (!ST.commitTodoDone(wsp, L.removeTodoDone(S.todoDone[wsp], wes))) return { ok: false, reason: 'rollback' };
    }
    return r;
  } finally { projDoneAsking = false; }
});
ipcMain.handle('projects:rename', (e, key, title) => {
  const s = SYS.fromMain(e) ? findProject(key) : null;
  if (!s || s.kind !== 'project') return { ok: false, reason: 'invalid' };
  if (!L.cleanProjectTitle(title)) return { ok: false, reason: 'title' }; // 1~40자, 무해화 후에도 비면 거부
  ST.loadProjState();
  return commitProjState(L.stateWithTitle(S.projState, s.key, title), s.key);
});
ipcMain.handle('projects:merge', (e, key, into) => {
  if (!SYS.fromMain(e) || !findProject(key) || !findProject(into) || !L.canMerge(proj.list, key, into)) return { ok: false, reason: 'invalid' };
  ST.loadProjState();
  if (!L.sameProjectSpace(proj.owners, key, into)) return { ok: false, reason: 'space' }; // 칸이 다른 두 프로젝트는 합치지 않는다
  return commitProjState(L.stateWithMerge(S.projState, key, into), key);
});
// 순서·접힘: 렌더러가 보낸 태그·키는 main 이 가진 목록과 대조하고, 다른 카테고리로의 이동은 거부한다. 저장은 pruneProjectUi 를 거친다.
function commitProjUi(next) {
  const v = L.pruneProjectUi(next, proj.list);
  if (!L.projectUiFits(v)) return { ok: false, reason: 'size' };
  if (PERSIST && (!ROOT || S.projUiBad || !L.saveProjectUi(projUiFile(), v))) return { ok: false, reason: 'save' };
  S.projUi = v; ST.recomputeProjects();
  return { ok: true };
}
// 분류 안 된 작업 정리: key 는 '분류 안 됨' 묶음(태그), into 는 같은 카테고리의 열린 프로젝트 키 또는 ''(목록에서 빼기).
// 일지·할 일 파일(셸 소유)은 고치지 않는다. 오늘까지의 기록을 옮기거나 빼는 규칙 하나를 data/project-ui.json 에 더한다. 빼기는 네이티브 창으로 먼저 묻는다.
let projSortAsking = false;
ipcMain.handle('projects:sort-unsorted', async (e, key, into) => {
  const s = SYS.fromMain(e) ? findProject(key) : null;
  if (!s || s.kind !== 'unclassified' || typeof into !== 'string' || (into && !L.canSortInto(proj.list, s.key, into))) return { ok: false, reason: 'invalid' };
  if (!into) {
    if (projSortAsking) return { ok: false, reason: 'busy' };
    projSortAsking = true;
    try {
      const ans = await WS.box({ type: 'warning', buttons: [WS.tr('dlg.unsortedHide.ok'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr('dlg.unsortedHide.title', { tag: s.tag }), detail: WS.tr('dlg.unsortedHide.detail') });
      if (ans.response !== 0) return { ok: false, reason: 'cancel' };
    } finally { projSortAsking = false; }
    if (!findProject(key)) return { ok: false, reason: 'invalid' }; // 묻는 동안 사라졌으면
  }
  if (PERSIST) ST.loadProjUi();
  const next = L.uiWithUnsorted(S.projUi, s.tag, todayStr(), into || null);
  return next ? commitProjUi(next) : { ok: false, reason: 'rules' };
});
ipcMain.handle('projects:set-collapsed', (e, tag, on) => {
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || typeof tag !== 'string' || !proj.list.some((x) => x.tag === tag)) return { ok: false, reason: 'invalid' };
  if (PERSIST) ST.loadProjUi(); // 파일을 직접 고친 경우를 반영
  const set = new Set(S.projUi.collapsed);
  if (on) set.add(tag); else set.delete(tag);
  return commitProjUi({ ...S.projUi, collapsed: [...set] });
});
// kind 'cat': id=태그를 beforeId(태그, null=맨 끝) 앞으로. kind 'proj': id=프로젝트 키를 같은 카테고리의 beforeId(키, null=프로젝트 줄 맨 끝) 앞으로.
ipcMain.handle('projects:reorder', (e, kind, id, beforeId) => {
  if (!SYS.fromMain(e) || typeof id !== 'string' || (beforeId !== null && typeof beforeId !== 'string')) return { ok: false, reason: 'invalid' };
  if (PERSIST) ST.loadProjUi();
  let next = null;
  if (kind === 'cat') {
    const order = L.moveInOrder(proj.view.open.map((g) => g.tag), id, beforeId);
    if (order) next = { ...S.projUi, catOrder: order };
  } else if (kind === 'proj') {
    const g = proj.view.open.find((x) => x.items.some((it) => it.kind === 'project' && it.key === id));
    const order = g ? L.moveInOrder(g.items.filter((it) => it.kind === 'project').map((it) => it.key), id, beforeId) : null; // beforeId 가 다른 카테고리 키이면 null
    if (order) next = { ...S.projUi, projOrder: { ...S.projUi.projOrder, [g.tag]: order } };
  }
  return next ? commitProjUi(next) : { ok: false, reason: 'invalid' };
});
// 프로젝트 "이어서 하기": 지시문은 i18n 템플릿 + main 이 가진 제목뿐(모델이 쓴 일지 문장은 섞지 않는다). 대상은 활성 작업 공간뿐.
ipcMain.handle('projects:continue', (e, id, key, shown) => {
  const w = SYS.wsFrom(e, id);
  const s = w ? findProject(key) : null;
  if (!w || !s || s.kind !== 'project') return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (typeof shown !== 'string' || shown !== s.title) return { ok: false, reason: 'stale' };
  return OPEN.deliverPrompt(w, WS.tr('project.continue', { title: s.title }));
});
// ---- 첫 설정·첫 만남 (상태는 <홈>/data/setup.json, 프로필과 따로) ----
const SETUP_FAKE = TEST_UI === 'setup'; // 시험 전용: 가짜 상태로 화면만 그린다(아무것도 만들지 않음)
const setupFile = () => path.join(ROOT, 'data', 'setup.json');
function loadSetup() {
  if (!ROOT) { S.setupState = null; return; }
  // setup.json 이 없거나 망가졌어도 마커와 유효한 프로필이 있으면 홈은 이미 만든 것으로 본다(첫 설정을 처음부터 다시 하지 않는다)
  S.setupState = L.loadSetupState(setupFile()) || (MANAGED ? L.deriveSetupState({ marker: L.readMarker(ROOT), profile: S.profile }) : null) || L.defaultSetupState();
}
// 관리형 홈에만 파일로 저장한다. 개발 checkout·~/maru 에는 새 파일을 만들지 않고 메모리에만 둔다.
function saveSetup(patch) {
  if (!ROOT || !S.setupState) return false;
  const next = { ...S.setupState, ...patch };
  const v = L.validateSetupState(next);
  if (!v) return false;
  if (MANAGED && !L.saveSetupState(setupFile(), v)) return false;
  S.setupState = v;
  return true;
}
const nowIso = () => new Date().toISOString();
const isExecFile = (p) => { try { const st = fs.statSync(p); fs.accessSync(p, fs.constants.X_OK); return st.isFile(); } catch { return false; } };
// 도구를 실제로 실행해 본다(install.sh 와 같은 기준). CLT 가 없을 때 /usr/bin 의 git·python3 은 설치 창을 띄우므로 실행하지 않고 '없음' 으로 본다.
async function runTool(name, args, cltOk) {
  const p = L.findInPath(name, SYS.childEnv().PATH, isExecFile);
  if (!p) return 'missing';
  if (p.startsWith('/usr/bin/') && (name === 'git' || name === 'python3') && !cltOk) return 'missing';
  const r = await SYS.exec(p, args, { timeout: 8000, cwd: os.homedir() });
  return r.code === 0 ? 'ok' : 'broken';
}
async function checkPrereqs(force) {
  const clt = (await SYS.exec('/usr/bin/xcode-select', ['-p'], { timeout: 4000, cwd: os.homedir() })).code === 0;
  const bin = await SYS.resolveClaude(force === true);
  const claudeP = bin ? SYS.exec(bin, ['--version'], { timeout: 15000, cwd: os.homedir(), env: SYS.childEnv(true) }).then((r) => (r.code === 0 ? 'ok' : 'broken')) : Promise.resolve('missing');
  const [claude, git, python3, jq, perl] = await Promise.all([claudeP, runTool('git', ['--version'], clt), runTool('python3', ['--version'], clt), runTool('jq', ['--version'], clt), runTool('perl', ['-e', 'exit 0'], clt)]);
  let auth = null;
  if (claude === 'ok') { const r = await SYS.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: SYS.childEnv(true) }); auth = L.parseAuthStatus(r.stdout); }
  let macosVersion = null; try { macosVersion = process.getSystemVersion(); } catch { /* 모름 */ }
  const list = L.modelPrereqs({ macos: process.platform === 'darwin', macosVersion, claude, auth, git, python3, jq, perl });
  return { list, ready: L.prereqsReady(list) };
}
let prereqRun = null; // 점검이 겹쳐 돌지 않게 같은 약속을 나눠 쓴다
const FAKE_CLAUDE = ['missing', 'broken'].includes(process.env.MARU_APP_SETUP_CLAUDE) ? process.env.MARU_APP_SETUP_CLAUDE : 'ok'; // 시험 전용: claude 없음·고장 화면
const FAKE_PREREQS = L.modelPrereqs({ macos: true, macosVersion: '15.2', claude: FAKE_CLAUDE, auth: { loggedIn: false }, git: 'ok', python3: 'ok', jq: FAKE_CLAUDE === 'ok' ? 'missing' : 'ok', perl: 'ok' });
const SETUP_STEPS = ['lang', 'account', 'prereq', 'home', 'connect', 'done']; // prereq·done 은 옛 이름(각각 account·connect 로 읽는다)
ipcMain.handle('setup:get', (e) => {
  if (!SYS.fromMain(e)) return null;
  if (SETUP_FAKE) { const st = SETUP_STEPS.includes(process.env.MARU_APP_SETUP_STEP) ? process.env.MARU_APP_SETUP_STEP : 'prereq'; return { needed: true, stage: st === 'connect' || st === 'done' ? 'connect' : 'welcome', step: st, unfinished: false, fake: true }; }
  const sg = L.setupStage({ found, state: S.setupState });
  return { needed: sg.needed, stage: sg.stage, unfinished: L.setupUnfinished({ found, state: S.setupState }) && !sg.needed, blocked: HOME_BLOCK, fake: false };
});
ipcMain.handle('setup:prereqs', async (e, force) => {
  if (!SYS.fromMain(e)) return null;
  if (SETUP_FAKE) return { list: FAKE_PREREQS, ready: false };
  try { if (force === true && prereqRun) await prereqRun.catch(() => {}); if (!prereqRun) prereqRun = checkPrereqs(force === true).finally(() => { prereqRun = null; }); return await prereqRun; } catch { return null; }
});
// ---- 첫 설정 2단계(1.6.3): 터미널 창 없이 설치·로그인 ----
// 설치는 고정 명령(curl | bash), 로그인은 claude auth login 을 자식 프로세스로 돌린다. 브라우저 승인은 사용자가 한다. 끝나면 { ok, output(끝 1500자) }.
// 실패하면 렌더러가 「도움말」 화면을 보인다(허용 확인 → 다시 시도 → 설치 안내). 터미널은 열지 않는다(app/CLAUDE.md 제품 전제). 입력은 종류(enum)뿐이다.
let setupRunBusy = false;
ipcMain.handle('setup:run', async (e, kind) => {
  if (!SYS.fromMain(e) || SETUP_FAKE || typeof kind !== 'string' || !L.SETUP_KINDS.includes(kind)) return { ok: false, reason: 'invalid' };
  if (!L.setupRunAllowed(S.setupState)) return { ok: false, reason: 'invalid' }; // 첫 설정이 끝난 뒤에는 받지 않는다
  if (setupRunBusy) return { ok: false, reason: 'busy' };
  setupRunBusy = true;
  try {
    const bin = kind === 'login' ? await SYS.resolveClaude() : null;
    const spec = L.setupRunSpec(kind, bin);
    if (!spec) return { ok: false, reason: kind === 'login' ? 'prereq' : 'invalid' };
    if (kind === 'install-claude' && !(await confirmBox(WS.tr('setup.run.confirmTitle'), WS.tr('setup.run.confirmInstall') + '\n\n' + L.SETUP_INSTALL_CMD, WS.tr('setup.run.install')))) return { ok: false, reason: 'cancelled' }; // 내려받은 스크립트를 돌리므로 main 이 확인 창을 한 번 거친다
    const r = await SYS.exec(spec.file, spec.args, { timeout: spec.timeoutMs, maxBuffer: 1 << 20, cwd: os.homedir(), env: SYS.childEnv(true), closeStdin: true }); // 자식에게 TTY 가 없으므로 입력 대기에 묶이지 않게 stdin 을 닫는다
    if (kind === 'install-claude') await SYS.resolveClaude(true); // 새로 깔린 claude 를 찾는다
    const output = L.cleanBlock(r.stdout + (r.stderr ? '\n' + r.stderr : '')).slice(-1500);
    return { ok: !r.err, output };
  } catch { return { ok: false, reason: 'launch' }; } finally { setupRunBusy = false; }
});
// Command Line Tools: `xcode-select --install` 은 macOS 설치 창을 띄우고 바로 끝난다(터미널을 열지 않는다). 이미 깔려 있으면 실패로 끝나지만 점검이 알아본다
let cltBusy = false;
ipcMain.handle('setup:install-clt', async (e) => {
  if (!SYS.fromMain(e) || SETUP_FAKE || cltBusy) return { ok: false };
  cltBusy = true;
  try { const r = await SYS.exec('/usr/bin/xcode-select', ['--install'], { timeout: 30000, cwd: os.homedir(), closeStdin: true }); return { ok: !r.err || /already installed/i.test(String(r.stderr)) }; } catch { return { ok: false }; } finally { cltBusy = false; }
});
let homeBusy = false;
// 홈 만들기: 입력(이름·언어)은 main 이 다시 검증한다. 네이티브 확인 뒤 payload 를 풀고 프로필·상태를 저장한 다음 앱을 다시 띄운다(ROOT 가 모듈 상수라서 가장 단순하고 안정적인 방법).
ipcMain.handle('setup:create-home', async (e, input) => {
  if (!SYS.fromMain(e) || SETUP_FAKE || homeBusy) return { ok: false, reason: 'invalid' };
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((k) => k !== 'name' && k !== 'lang')) return { ok: false, reason: 'invalid' };
  const name = typeof input.name === 'string' ? L.cleanName(input.name) : '';
  if (!name) return { ok: false, reason: 'name' };
  if (!I18N.isLang(input.lang)) return { ok: false, reason: 'invalid' };
  if (ROOT && !(MANAGED && S.setupState && !S.setupState.homeAt)) return { ok: false, reason: 'exists' }; // 이미 쓸 수 있는 홈이 있으면 만들지 않는다
  const lg = input.lang; const t = (k, p) => I18N.t(lg, k, p);
  homeBusy = true; let keepBusy = false;
  try {
    const home = MANAGED_HOME;
    if (HOME_BLOCK) return { ok: false, reason: HOME_BLOCK }; // 마루가 만들지 않은 ~/.maru 는 덮어쓰지 않는다
    if (!(await SYS.resolveClaude())) return { ok: false, reason: 'prereq' }; // 렌더러의 점검 결과를 믿지 않고 main 이 한 번 더 확인
    const ans = await WS.box({ type: 'question', buttons: [t('su.home.create'), t('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: t('su.home.confirmTitle'), detail: t('su.home.confirmDetail', { path: L.shortenPath(home, os.homedir()) }) });
    if (ans.response !== 0) return { ok: false, reason: 'cancelled' };
    const r = L.syncPayload({ payloadDir: PAYLOAD_DIR, home, lang: lg });
    if (!r.ok) return { ok: false, reason: r.reason };
    const at = nowIso();
    const pfile = path.join(home, 'data', 'profile.json'); const sfile = path.join(home, 'data', 'setup.json');
    const merged = L.mergeProfile(L.loadProfile(pfile), name, lg, at); // 기존 유효한 프로필(캘린더 설정·만든 날짜)은 지킨다
    if (!L.saveProfile(pfile, merged)) return { ok: false, reason: 'save' };
    const prev = L.loadSetupState(sfile) || L.deriveSetupState({ marker: null, profile: null }) || L.defaultSetupState();
    if (!L.saveSetupState(sfile, { ...prev, homeAt: prev.homeAt || at })) return { ok: false, reason: 'save' };
    keepBusy = true; // 앱이 다시 시작될 때까지 다른 요청을 받지 않는다
    require('./projects').forget(true);
    setTimeout(() => { S.quitting = true; WS.cleanup(); require('./diag').end(); app.relaunch(); app.exit(0); }, 400);
    return { ok: true, relaunch: true };
  } finally { if (!keepBusy) homeBusy = false; }
});
ipcMain.handle('setup:connect-later', (e) => (SYS.fromMain(e) && !SETUP_FAKE && ROOT && MANAGED && S.setupState && S.setupState.connect !== 'done' ? { ok: saveSetup({ connect: 'later' }) } : { ok: false }));
ipcMain.handle('setup:finish', (e) => (SYS.fromMain(e) && !SETUP_FAKE && ROOT && MANAGED && S.setupState ? { ok: S.setupState.doneAt ? true : saveSetup({ doneAt: nowIso() }) } : { ok: false }));
// 첫 만남: 기억 파일이 0개이고 metAt·dismissedAt 이 없을 때만 배너
ipcMain.handle('meet:get', async (e) => {
  if (!SYS.fromMain(e)) return { show: false, fresh: false };
  if (TEST_UI === 'start') return { show: true, fresh: true }; // 시험 전용(MARU_APP_UI=start): 첫 만남 미완료
  if (SETUP_FAKE) return { show: false, fresh: false };
  if (!ROOT || !S.profile || !S.setupState) return { show: false, fresh: false };
  if (require('./spaces').curSpace() !== 'me') return { show: false, fresh: false, met: !!S.setupState.metAt }; // 첫 만남은 개인 칸 일: 회사 칸에서 개인 기억 폴더를 읽지 않는다
  const probe = L.probeMemoryDir(ST.memDir()); // 읽지 못한 것(링크·권한)은 "비어 있음"으로 보지 않는다
  const memories = probe === 'ok' ? await L.readMemoryFiles(ST.memDir()) : null; // 개인 기억만(회사 기억이 있어도 첫 만남 판정은 개인 기준)
  return { show: L.firstMeetingBanner({ memories, probe, state: S.setupState, profile: S.profile }), fresh: L.memoryFresh({ memories, probe }), met: !!S.setupState.metAt }; // fresh: 기억 0개·건너뛴 0개(직군별 예시, R54). met: 첫 만남 창으로 답을 보낸 적이 있다(사용자 메뉴 「나를 소개하기」는 met 이 거짓일 때만)
});
ipcMain.handle('meet:dismiss', (e) => (SYS.fromMain(e) && S.setupState ? { ok: S.setupState.dismissedAt ? true : saveSetup({ dismissedAt: nowIso() }) } : { ok: false }));
// 첫 만남 창에서 「마루에게 보내기」가 성공한 뒤: metAt 을 적는다(나중에 눌러 둔 dismissedAt 은 지운다)
ipcMain.handle('meet:done', (e) => (SYS.fromMain(e) && S.setupState && !SETUP_FAKE ? { ok: S.setupState.metAt ? true : saveSetup({ metAt: nowIso(), dismissedAt: null }) } : { ok: false }));
// ---- 첫 만남 창 7번: 도구 연결 ----
// Notion: claude mcp add 만 한다(사용자 범위, 고정 인자). 로그인 승인은 새 채팅의 /mcp 에서 사용자가 한다(claude mcp login 은 터미널이 아니면 되지 않는 것을 확인했다)
let notionBusy = false;
ipcMain.handle('connect:notion', async (e) => {
  if (!SYS.fromMain(e) || SETUP_FAKE || notionBusy) return { ok: false, reason: notionBusy ? 'busy' : 'invalid' };
  notionBusy = true;
  try {
    const bin = await SYS.resolveClaude();
    if (!bin) return { ok: false, reason: 'prereq' };
    const r = await SYS.exec(bin, L.NOTION_MCP_ARGS, { timeout: 30000, cwd: os.homedir(), env: SYS.childEnv(true) });
    const out = r.stdout + '\n' + r.stderr;
    return { ok: !r.err || /already exists/i.test(out) }; // 이미 있으면 된 것으로 본다
  } catch { return { ok: false, reason: 'launch' }; } finally { notionBusy = false; }
});
// Gmail·Google 캘린더: claude.ai 연결 화면을 기본 브라우저로 연다(고정 주소). blocked: API 키·토큰으로 로그인한 환경이면 연결을 CLI 가 불러오지 않는다
ipcMain.handle('connect:claudeai-info', (e) => (SYS.fromMain(e) ? { blocked: L.claudeAiBlocked(process.env) } : null));
ipcMain.handle('connect:claudeai-open', async (e) => {
  if (!SYS.fromMain(e) || SETUP_FAKE || L.claudeAiBlocked(process.env)) return { ok: false };
  try { await shell.openExternal(L.CLAUDE_AI_CONNECT_URL); return { ok: true }; } catch { return { ok: false }; }
});
// 첫 만남 준비 판단: 비동기 사실 모으기(설정 파일·auth status)와 동기 판정(meetGate)을 나눈다. 판정은 lib.js firstMeetingGate(순수)
// configDir(선택): 칸의 CLAUDE_CONFIG_DIR. 없으면 지금처럼 환경변수·홈을 본다
const claudeConfigJson = (configDir) => {
  const d = typeof configDir === 'string' && path.isAbsolute(configDir) ? configDir : process.env.CLAUDE_CONFIG_DIR;
  return d && path.isAbsolute(d) ? path.join(d, '.claude.json') : path.join(os.homedir(), '.claude.json');
};
const CLAUDE_CFG_MAX = 4 << 20; // 설정 파일 읽기 상한(넘으면 모름). readRegular 는 O_NOFOLLOW 로 연다
// -> { onboarded: true|false|null, loggedIn: true|false|null }. 파일이 없으면 모름(null): 셸 프로필에만 CLAUDE_CONFIG_DIR 가 있어 엉뚱한 파일을 볼 수 있다. auth status 는 onboarded 가 true 가 아닐 때만 부른다
async function meetFacts(spaceVars) {
  const cfg = ST.readRegular(claudeConfigJson(spaceVars && spaceVars.CLAUDE_CONFIG_DIR), CLAUDE_CFG_MAX, false);
  const onboarded = !cfg || cfg.truncated ? null : L.parseOnboarded(cfg.text);
  let loggedIn = null;
  if (onboarded !== true) {
    const bin = await SYS.resolveClaude();
    if (bin) { const r = await SYS.exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: SYS.childEnv(true, spaceVars) }); const a = L.parseAuthStatus(r.stdout); loggedIn = a ? a.loggedIn : null; }
  }
  return { onboarded, loggedIn };
}
// 동기 판정: 호출한 시점의 작업 공간·터미널 상태를 그대로 본다(await 가 끼지 않는다). term: 사실을 모으기 전에 잡아 둔 pty 객체
function meetGate(id, w, term, facts) {
  if (wsOf(id) !== w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!term || w.term !== term) return { ok: false, reason: 'no-term' };
  return L.firstMeetingGate({ hasTerm: true, procName: OPEN.termProc(w), bracketed: w.bracketed === true, awaitClaude: w.awaitClaude === true, claudeUp: WS.claudeUpNow(w), quietMs: Date.now() - (w.lastOutputAt || 0), onboarded: facts.onboarded, hookState: !!ST.readAgentState(w), loggedIn: facts.loggedIn });
}
// 출력이 막 있었던 것(quiet)만 걸렸으면 350ms 간격으로 최대 3번 다시 본다(터미널 상태·term 신원은 매번 다시 읽는다). meetBusy 는 그동안 유지된다
async function meetGateWait(id, w, term, facts) {
  let g = meetGate(id, w, term, facts);
  for (let i = 0; i < 3 && !g.ok && g.reason === 'not-ready' && g.why === 'quiet'; i++) { await OPEN.delay(350); g = meetGate(id, w, term, facts); }
  return g;
}
let meetBusy = false; // 확인 창·검사가 진행 중이면 두 번째 요청은 무시(더블 클릭으로 확인 창·붙여넣기가 둘 되지 않게)
// 시작/다시 하기: 스킬 "설치 요청" 과 같은 보호(활성 마루 작업 공간만, 붙여넣기 준비, 네이티브 확인, Enter 는 보내지 않음). 고정 문장 /first-meeting 만 쓴다.
ipcMain.handle('meet:start', async (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w || !ROOT) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!isMaruWs(w)) return { ok: false, reason: 'not-maru' };
  if (meetBusy) return { ok: false, reason: 'busy' };
  meetBusy = true;
  try {
    const text = L.FIRST_MEETING_TEXT;
    const paste = L.firstMeetingPaste(text); // 고정 문장일 때만(일반 퀘스트 필터는 '/' 로 시작하는 문장을 거부한다)
    if (!paste) return { ok: false, reason: 'invalid' };
    const term0 = w.term;
    const f0 = await meetFacts();
    const g0 = await meetGateWait(id, w, term0, f0); // 첫 설정(테마·로그인) 화면에는 입력줄이 없다: 준비가 확인될 때만 확인 창을 띄운다
    if (!g0.ok) return { ok: false, reason: g0.reason, why: g0.why };
    if (!(await confirmBox(WS.tr('meet.confirm.title'), WS.tr('meet.confirm.detail', { text }), WS.tr('meet.start')))) return { ok: false, reason: 'cancel' };
    const facts = await meetFacts(); // 비동기 일은 여기까지. 아래 판정과 쓰기 사이에는 await 가 없다
    const g = await meetGateWait(id, w, term0, facts); // 성공하면 바로 아래 쓰기까지 await 가 없다
    if (!g.ok) return { ok: false, reason: g.reason, why: g.why };
    TUI.write(w, paste, 'meet'); w.draft = true; // Enter 는 보내지 않는다
    if (S.setupState && !S.setupState.metAt) saveSetup({ metAt: nowIso() });
    return { ok: true };
  } finally { meetBusy = false; }
});
// MCP 창의 「/mcp 열기」: 고정 문장 /mcp 만 입력줄에 채운다(Enter·끄기·다시 연결·로그인은 사용자가 Claude Code 안에서). 활성 작업 공간 어디서나 된다.
// 준비 조건은 첫 만남과 같다(pty 있음, 셸이 전경이 아님, 붙여넣기 모드, 출력이 잠잠함). 앱은 MCP 설정을 바꾸지 않는다.
let mcpFillBusy = false; // 확인·기다림이 겹치지 않게 한 번에 하나만 받는다
ipcMain.handle('mcp:fill', async (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (mcpFillBusy) return { ok: false, reason: 'busy' };
  if (w.draft === true || w.readTaDraft === true) return { ok: false, reason: 'draft' }; // 쓰던 글이 있으면 덧붙이지 않는다
  const paste = L.mcpFillPaste(L.MCP_FILL_TEXT);
  if (!paste) return { ok: false, reason: 'invalid' };
  mcpFillBusy = true;
  try {
  const gate = () => L.firstMeetingGate({ hasTerm: !!w.term, procName: OPEN.termProc(w), bracketed: w.bracketed === true, awaitClaude: w.awaitClaude === true, claudeUp: WS.claudeUpNow(w), quietMs: Date.now() - (w.lastOutputAt || 0), onboarded: true, hookState: true, loggedIn: true });
  let g = gate();
  for (let i = 0; i < 3 && !g.ok && g.reason === 'not-ready' && g.why === 'quiet'; i++) { await OPEN.delay(350); g = gate(); }
  if (!g.ok) return { ok: false, reason: g.reason, why: g.why };
  if (wsOf(id) !== w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  TUI.write(w, paste, 'mcp'); w.draft = true; // Enter 는 보내지 않는다
  return { ok: true };
  } finally { mcpFillBusy = false; }
});
let resetBusy = false; // 확인 창·옮기기가 진행 중이면 두 번째 요청은 무시
const resetTrashRoot = () => (!app.isPackaged && process.env.MARU_APP_TRASH && path.isAbsolute(process.env.MARU_APP_TRASH) ? process.env.MARU_APP_TRASH : path.join(os.homedir(), '.Trash')); // 개발 실행의 시험용 휴지통 위치
const realOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const resetNoteTime = () => { try { const s = fs.readFileSync(path.join(ROOT, 'data', 'state', 'reset-note'), 'utf8').trim(); return /^\d{4}-\d{2}-\d{2} \d{2}\.\d{2}( \d{1,2})?$/.test(s) ? s : null; } catch { return null; } }; // 초기화 직후 첫 이름 창 안내에 쓸 시각
const resetLockIo = { // 기억 쓰기 잠금(scripts/lib.sh acquire_lock 의 lock.d)을 같은 방식으로 쥔다
  mkdir: (d) => fs.mkdirSync(d, { mode: 0o700 }), writePid: (d, pid) => fs.writeFileSync(path.join(d, 'pid'), pid + '\n'),
  readPid: (d) => fs.readFileSync(path.join(d, 'pid'), 'utf8'), ageMin: (d) => (Date.now() - fs.lstatSync(d).mtimeMs) / 60000,
  alive: (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; } },
  rename: (a, b) => fs.renameSync(a, b), rmrf: (p) => fs.rmSync(p, { recursive: true, force: true }), rand: () => Math.floor(Math.random() * 32768),
};
const dirCount = (d) => { try { return fs.readdirSync(d).filter((n) => !n.startsWith('.')).length; } catch { return 0; } };
// @MX:ANCHOR [shell-reset-start] 「처음부터 다시 시작」: 확인 1번 → 휴지통 폴더로 옮기기(실패하면 되돌리기) → setup.json 두 칸 비우기 → 앱 다시 시작
// @MX:SPEC docs/specs/app-reset.md
// @MX:WARN 옮기기는 data/ 와 기억 폴더의 사용자 파일을 건드린다. 확인 창 없이, 휴지통 이동 말고 지우기로, 실패 때 되돌리기 없이 바꾸지 않는다
// @MX:REASON 기억·이름은 되살릴 길이 휴지통뿐이다. 시험은 임시 폴더(MARU_APP_USERDATA, MARU_APP_MANAGED_HOME, CLAUDE_CONFIG_DIR, MARU_APP_TRASH)만 쓴다
// 칸 고르기(app-reset R11): 개인 칸에서는 개인과 active 회사들 중에서, 회사 칸에서는 그 회사 하나만. 렌더러가 보낸 칸은 resetScopesPick 이 다시 거른다
const resetActives = () => { const sp = require('./spaces').readSpaces(); return (sp ? sp.companies : []).filter((c) => c.state === 'active').map((c) => ({ space: 'company/' + c.slug, name: c.name })); };
const memDirOfSpace = (space) => {
  if (space === 'me') return ST.memDir();
  let real; try { real = fs.realpathSync(ROOT); } catch { return null; }
  return path.join(require('./spaces').claudeDirFor(space), 'projects', L.projectSlug(real), 'memory');
};
ipcMain.handle('reset:scopes', (e) => {
  if (!SYS.fromMain(e) || !ROOT) return { ok: false };
  const cur = curSp(); const acts = resetActives();
  const pick = L.resetScopesPick({ cur, req: [cur, ...acts.map((a) => a.space)], actives: acts.map((a) => a.space) });
  return { ok: true, cur, scopes: pick.map((s) => ({ space: s, name: s === 'me' ? '' : (acts.find((a) => a.space === s) || {}).name || '' })) };
});
ipcMain.handle('reset:start', async (e, reqScopes) => {
  if (!SYS.fromMain(e) || !ROOT || SETUP_FAKE || TEST_UI || SMOKE) return { ok: false, reason: 'invalid' };
  if (resetBusy || meetBusy || homeBusy) return { ok: false, reason: 'busy' };
  resetBusy = true; let keepBusy = false; const lockDirs = [];
  try {
    const acts = resetActives();
    const picked = L.resetScopesPick({ cur: curSp(), req: reqScopes, actives: acts.map((a) => a.space) });
    if (!picked.length) return { ok: false, reason: 'none' };
    const hasMe = picked.includes('me');
    const coNames = picked.filter((s) => s !== 'me').map((s) => (acts.find((a) => a.space === s) || {}).name || s.slice(8)).join(', ');
    const tmp = [os.tmpdir(), '/tmp', '/private/tmp'].map(realOr);
    const allow = L.resetAllowed({ packaged: app.isPackaged, managed: MANAGED, root: realOr(ROOT), claudeDir: realOr(SYS.claudeDir()), userData: realOr(app.getPath('userData')), tmpRoots: tmp });
    if (!allow.ok) return { ok: false, reason: allow.reason };
    const dataDir = path.join(ROOT, 'data');
    const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
    const stamp = new Date(); // 확인 창과 휴지통 폴더 이름이 같은 시각을 쓴다
    const scopeOf = (s) => ({ space: s, memDir: memDirOfSpace(s), dataDir: s === 'me' ? dataDir : ST.dataRootOf(s) });
    const mkPlan = () => L.resetPlan({ trashRoot: resetTrashRoot(), now: stamp, exists, scopes: picked.map(scopeOf) });
    const lg = WS.curLang();
    let detail = '';
    if (hasMe) {
      let mems = 0; try { mems = (await memListCache.get()).items.filter((m) => !m.space).length; } catch { mems = 0; }
      const readText = (f) => { try { return fs.readFileSync(f, 'utf8').slice(0, L.SUGGESTIONS_MAX_BYTES); } catch { return ''; } };
      const todos = L.resolveTodos({ text: readText(path.join(dataDir, 'todos.txt')), truncated: false }, null).length; // todos.txt 항목만 센다(todo-done.txt 는 옮기되 세지 않는다)
      const props = L.parseSuggestions(readText(path.join(dataDir, 'suggestions.txt')), false).length + dirCount(path.join(dataDir, 'skill-proposals')) + dirCount(path.join(dataDir, 'squad-proposals'));
      detail = WS.tr('reset.detail', { items: L.resetItemsText(lg, { mems, todos, props }), time: L.resetStamp(stamp) });
      if (coNames) detail += '\n\n' + WS.tr('reset.detail.also', { names: coNames });
    } else detail = WS.tr('reset.co.detail', { names: coNames, time: L.resetStamp(stamp) });
    const ans = await WS.box({ type: 'warning', buttons: [WS.tr('reset.ok'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr(hasMe ? 'reset.title' : 'reset.co.title', { names: coNames }), detail });
    if (ans.response !== 0) return { ok: false, reason: 'cancel' };
    const sfile = path.join(dataDir, 'setup.json');
    const stateDir = path.join(dataDir, 'state');
    const stateOf = (s) => path.join(s === 'me' ? dataDir : ST.dataRootOf(s), 'state');
    // 고른 칸마다 기억 쓰기 잠금을 쥔다(그 칸 data/state/lock.d). 하나라도 못 얻으면 아무것도 옮기지 않는다
    const relLocks = () => { while (lockDirs.length) L.resetLockRelease({ lockDir: lockDirs.pop(), pid: process.pid, io: resetLockIo }); };
    const prevAts = new Map(); // 칸 -> 이전 reset-at 내용(없으면 null)
    const restoreAt = () => { for (const [s, v] of prevAts) { const f = path.join(stateOf(s), 'reset-at'); try { if (v === null) fs.rmSync(f, { force: true }); else fs.writeFileSync(f, v); } catch { /* 무시 */ } } };
    for (const s of picked) {
      try { fs.mkdirSync(stateOf(s), { recursive: true }); } catch { relLocks(); return { ok: false, reason: 'fail', failed: 'state' }; }
      const lk = L.resetLockTry({ lockDir: path.join(stateOf(s), 'lock.d'), pid: process.pid, io: resetLockIo }); // 회고·새벽 정리가 기억을 쓰는 중이면 옮기지 않는다
      if (!lk.ok) {
        relLocks();
        if (lk.reason === 'held') { await WS.box({ type: 'warning', buttons: [WS.tr('common.confirm')], defaultId: 0, noLink: true, message: WS.tr('reset.locked.title'), detail: WS.tr('reset.locked.detail') }); return { ok: false, reason: 'locked' }; }
        return { ok: false, reason: 'fail', failed: 'state' };
      }
      lockDirs.push(path.join(stateOf(s), 'lock.d'));
    }
    const plan = mkPlan(); // 확인 창이 떠 있던 동안 바뀐 것을 반영한다
    const io = { mkdir: (d) => { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.mkdirSync(d, { mode: 0o700 }); }, rename: (a, b) => fs.renameSync(a, b), exists, rmdir: (d) => fs.rmdirSync(d) };
    for (const s of picked) { // 회고가 이전 대화를 건너뛰는 기준 시각(칸마다). 이것이 없으면 옮기지 않는다
      const f = path.join(stateOf(s), 'reset-at');
      let pv = null; try { pv = fs.readFileSync(f, 'utf8'); } catch { pv = null; }
      prevAts.set(s, pv);
      try { fs.writeFileSync(f, L.resetAtText(Date.now())); } catch { restoreAt(); return { ok: false, reason: 'fail', failed: 'state' }; }
    }
    const prev = hasMe ? (L.loadSetupState(sfile) || L.deriveSetupState({ marker: L.readMarker(ROOT), profile: S.profile }) || L.defaultSetupState()) : null;
    const nfile = path.join(stateDir, 'reset-note'); // 이름 창 안내용: 휴지통 폴더 이름의 시각. 이름을 새로 저장하면 지운다(profile:set)
    WS.sendToRenderer('ui:reset-busy', true);
    // 개인을 고르지 않으면 첫 만남 표시(setup.json)와 이름 창 안내는 건드리지 않는다
    const r = L.resetRun(plan, io, hasMe ? () => { fs.writeFileSync(nfile, path.basename(plan.dir).replace(/^마루 초기화 /, '') + '\n'); return L.saveSetupState(sfile, L.resetSetupState(prev)); } : undefined);
    relLocks(); // 옮기기가 끝났다: 회고가 다시 쓸 수 있다
    if (!r.ok) {
      restoreAt(); if (hasMe) { try { fs.rmSync(nfile, { force: true }); } catch { /* 무시 */ } }
      WS.sendToRenderer('ui:reset-busy', false);
      if (r.stuck.length) {
        const lines = L.resetStuckLines(lg, plan, r.stuck, os.homedir()).join('\n');
        const ans2 = await WS.box({ type: 'error', buttons: [WS.tr('reset.failB.open'), WS.tr('reset.failB.close')], defaultId: 0, cancelId: 1, noLink: true, message: WS.tr('reset.failB.title'), detail: WS.tr('reset.failB.detail', { lines, code: r.code }) });
        if (ans2.response === 0) { try { shell.showItemInFolder(plan.dir); } catch { /* 무시 */ } } // 폴더를 보여 주기만 한다(열거나 옮기지 않는다)
      } else {
        await WS.box({ type: 'warning', buttons: [WS.tr('common.confirm')], defaultId: 0, noLink: true, message: WS.tr('reset.failA.title'), detail: WS.tr('reset.failA.detail', { item: L.resetLabel(lg, r.failed), code: r.code }) });
      }
      return { ok: false, reason: 'fail', failed: r.failed, code: r.code };
    }
    keepBusy = true; // 앱이 다시 시작될 때까지 다른 요청을 받지 않는다
    require('./projects').forget(true);
    setTimeout(() => { S.quitting = true; WS.cleanup(); require('./diag').end(); app.relaunch(); app.exit(0); }, 600);
    return { ok: true, relaunch: true, me: hasMe };
  } finally { while (lockDirs.length) L.resetLockRelease({ lockDir: lockDirs.pop(), pid: process.pid, io: resetLockIo }); if (!keepBusy) resetBusy = false; }
});
ipcMain.handle('profile:get', (e) => (SYS.fromMain(e) ? {
  colPos: !app.isPackaged && ['L', 'C', 'R'].includes(process.env.MARU_APP_COLPOS) ? process.env.MARU_APP_COLPOS : null, cols: DEV_COLS, colsStore: !SMOKE && !TEST_UI && !TEST_FX && !DEV_COLS, uiUnsorted: !app.isPackaged && process.env.MARU_APP_UNSORTED === 'open', uiDoneOpen: !app.isPackaged && process.env.MARU_APP_DONE === 'open', uiDay: FAKE_DAY ? fakeDayStr(FAKE_DAY_OFF) : null, uiDayOpen: FAKE_DAY && !app.isPackaged && process.env.MARU_APP_DAY_OPEN === '1',
  resetNote: !SETUP_FAKE && ROOT && !S.profile ? resetNoteTime() : null, homeNotice: S.homeNotice, managed: MANAGED, profile: SETUP_FAKE ? null : S.profile, defaultLang: SETUP_FAKE && I18N.isLang(process.env.MARU_APP_LANG) ? process.env.MARU_APP_LANG : L.defaultLang(app.getLocale()), version: VERSION, uiOpen: TEST_UI, uiRecap: TEST_UI === 'recap' ? Number(process.env.MARU_APP_RECAP) || 0 : 0, uiOnboard: TEST_UI === 'onboard' ? (process.env.MARU_APP_ONBOARD || '1') : null, prevN: TEST_UI === 'readfiles' ? Math.max(-2, Math.min(9, parseInt(process.env.MARU_APP_PREV_N || '0', 10) || 0)) : -1, // 시험 전용(readfiles): 미리보기로 열 목록 번호(-2 는 목록 보기)
  uiTheme: !app.isPackaged && ['dark', 'light'].includes(process.env.MARU_APP_THEME) ? process.env.MARU_APP_THEME : null,
  uiLang: !app.isPackaged && (TEST_UI === 'memory' || TEST_UI === 'memgraph') && I18N.isLang(process.env.MARU_APP_LANG) ? process.env.MARU_APP_LANG : null, uiLangSwitch: !app.isPackaged && TEST_UI === 'memgraph' && I18N.isLang(process.env.MARU_APP_LANGSWITCH) ? process.env.MARU_APP_LANGSWITCH : null, uiMemZoom: !app.isPackaged && TEST_UI === 'memgraph' && Number(process.env.MARU_APP_MEMZOOM) >= 0.5 && Number(process.env.MARU_APP_MEMZOOM) <= 6 ? Number(process.env.MARU_APP_MEMZOOM) : 0, uiMemSel: !app.isPackaged && TEST_UI === 'memgraph' && process.env.MARU_APP_MEMSEL === '1', uiMemHover: !app.isPackaged && TEST_UI === 'memgraph' && process.env.MARU_APP_MEMHOVER === '1',
} : null));
// patch: { name?: string, lang?: 'ko'|'en' } 만 허용. 이름은 main 이 다시 정리·검증한다. 첫 저장에는 name 이 필요하다.
// @MX:ANCHOR [shell-profile-save] 이름과 언어만 받아 프로필을 검증해 저장한다
// @MX:SPEC docs/specs/app-shell.md
ipcMain.handle('profile:set', (e, patch) => {
  if (!SYS.fromMain(e) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, reason: 'invalid' };
  if (Object.keys(patch).some((k) => k !== 'name' && k !== 'lang')) return { ok: false, reason: 'invalid' };
  let name = S.profile ? S.profile.name : '';
  let lang = S.profile ? S.profile.lang : L.defaultLang(app.getLocale());
  if ('name' in patch) name = typeof patch.name === 'string' ? L.cleanName(patch.name) : '';
  if ('lang' in patch) { if (!I18N.isLang(patch.lang)) return { ok: false, reason: 'invalid' }; lang = patch.lang; }
  if (!name) return { ok: false, reason: 'name' };
  if (!ROOT) return { ok: false, reason: 'save' };
  const next = { ...(S.profile && typeof S.profile.resumeSessions === 'boolean' ? { resumeSessions: S.profile.resumeSessions } : {}), ...(S.profile && typeof S.profile.wsPreview === 'boolean' ? { wsPreview: S.profile.wsPreview } : {}), ...(S.profile && typeof S.profile.autoCompact === 'boolean' ? { autoCompact: S.profile.autoCompact } : {}), name, lang, calendar: S.profile ? S.profile.calendar : false, createdAt: S.profile ? S.profile.createdAt : new Date().toISOString() };
  if (!L.saveProfile(WS.profilePath(), next)) return { ok: false, reason: 'save' };
  if (!S.profile) { try { fs.rmSync(path.join(ROOT, 'data', 'state', 'reset-note'), { force: true }); } catch { /* 무시 */ } } // 이름을 새로 정했으면 초기화 안내는 한 번 보인 것이다
  const langChanged = !!S.profile && S.profile.lang !== lang;
  S.profile = next; WS.buildMenu(); WS.refreshTray(true);
  let claudeMd = null; // 관리형 홈에서 언어가 바뀌면 CLAUDE.md 만 다시 쓴다(새 세션부터 적용)
  if (langChanged && MANAGED) claudeMd = L.syncClaudeMd({ payloadDir: PAYLOAD_DIR, home: ROOT, lang }).ok ? 'synced' : 'failed';
  return { ok: true, profile: S.profile, claudeMd };
});
ipcMain.handle('calendar:set', async (e, on) => {
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, calendar: on };
  if (!L.saveProfile(WS.profilePath(), next)) return { ok: false };
  S.profile = next;
  await SYS.readCalendar();
  return { ok: true };
});
ipcMain.handle('autochild:set', (e, on) => { // 마루가 여는 하위 세션: 연 적 있는 폴더는 확인 없이 열기. 앱 소유 파일 child-approved.json 의 auto(파일이 없으면 켜짐)
  if (!SYS.fromMain(e) || typeof on !== 'boolean') return { ok: false };
  KIDS.setApproved({ auto: on }); WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('kidauto:set', (e, kind, on) => { // 하위 세션 보고로 마루 깨우기(autoWake)·조용해진 하위 세션 자동 완료(autoDone). child-approved.json, 없으면 켜짐
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || (kind !== 'autoWake' && kind !== 'autoDone')) return { ok: false };
  KIDS.setApproved({ [kind]: on }); WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('anychild:set', (e, on) => { // 마루가 여는 하위 세션: 처음 보는 폴더도 확인 없이 열기(child-approved.json 의 anyDir, 없으면 켜짐). 마루 저장소는 언제나 확인
  if (!SYS.fromMain(e) || typeof on !== 'boolean') return { ok: false };
  KIDS.setApproved({ anyDir: on }); WS.wsChanged(false);
  return { ok: true };
});
// 설정 화면의 연 적 있는 폴더 목록: 렌더러는 경로가 아니라 main 이 만든 임의 id 로 빼기를 요청한다
// @MX:ANCHOR [child-dirs-ipc] 설정 화면의 폴더 목록, 빼기, 비우기 IPC
// @MX:SPEC docs/specs/child-sessions.md
// 설정 구획이 칸을 정한다: space 를 안 주면 지금 칸. 개인 칸에서는 어느 칸이든, 회사 칸에서는 그 회사 하나만(한 방향 공유). 아니면 null
const dirsSpace = (space) => {
  const cur = curSp();
  if (space === undefined || space === null) return cur;
  if (typeof space !== 'string' || !L.validSpace(space)) return null;
  return cur !== 'me' && space !== cur ? null : space;
};
ipcMain.handle('childdirs:list', (e, space) => { const sp = dirsSpace(space); return SYS.fromMain(e) && sp ? { ok: true, dirs: [...KIDS.dirsOf(sp)].reverse().map((x) => ({ id: KIDS.dirIdOf(x.real), path: x.real, at: x.at })) } : { ok: false }; });
ipcMain.handle('childdirs:remove', (e, id, space) => {
  const sp = dirsSpace(space);
  if (!SYS.fromMain(e) || !sp) return { ok: false };
  const real = KIDS.dirRealOfId(id, sp); if (!real) return { ok: false };
  KIDS.setDirs(sp, L.approvedRemove(KIDS.dirsOf(sp), real)); KIDS.dirIds.delete(real); WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('childdirs:clear', (e, space) => {
  const sp = dirsSpace(space);
  if (!SYS.fromMain(e) || !sp) return { ok: false };
  KIDS.setDirs(sp, []); KIDS.dirIds.clear(); WS.wsChanged(false);
  return { ok: true };
});
// 하위 세션 줄의 메뉴 "이 폴더는 열 때마다 확인": 렌더러는 작업 공간 id 만 준다. 폴더는 main 이 그 작업 공간에서 직접 구한 실제 경로(활성 여부와 무관). 목록에서 빼는 것과 같다
ipcMain.handle('child:forget-dir', (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w || !w.parentId || w.origin !== 'child' || w.fx) return { ok: false };
  const reals = new Set([KIDS.approvalReal(w.cwd), typeof w.cwdReal === 'string' ? w.cwdReal.normalize('NFC') : null].filter((r) => typeof r === 'string' && L.validAbsDir(r)));
  if (reals.size === 0) return { ok: false };
  let list = KIDS.dirsOf(w.space);
  for (const r of reals) { list = L.approvedRemove(list, r); KIDS.dirIds.delete(r); }
  KIDS.setDirs(w.space, list); WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('resume:set', (e, on) => { // 다시 열 때 세션 이어 가기. profile.json 의 선택 항목 resumeSessions(없으면 켜짐)
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, resumeSessions: on };
  if (!L.saveProfile(WS.profilePath(), next)) return { ok: false };
  S.profile = next;
  if (!on) OPEN.pastForget();
  if (!on) for (const w of wsOrder()) { w.claudeSid = null; w.claudeSidAt = null; w.prevSid = null; } // 끄면 저장된 세션도 지운다(다음 저장에서 파일에서 빠진다)
  WS.saveWsLater();
  return { ok: true };
});
ipcMain.handle('wspv:set', (e, on) => { // 작업 공간 목록에 마지막 말 보이기. profile.json 의 선택 항목 wsPreview(없으면 켜짐)
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, wsPreview: on };
  if (!L.saveProfile(WS.profilePath(), next)) return { ok: false };
  S.profile = next; WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('autocompact:get', (e) => (SYS.fromMain(e) ? L.autoCompactOn(S.profile) : true)); // 읽기 화면의 「자동 압축」 토글 값. profile.json 의 선택 항목 autoCompact(없으면 켜짐)
ipcMain.handle('autocompact:set', (e, on) => {
  if (!SYS.fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, autoCompact: on };
  if (!L.saveProfile(WS.profilePath(), next)) return { ok: false };
  S.profile = next;
  return { ok: true, on };
});
ipcMain.handle('settings:get', async (e, recheckCalendar) => (SYS.fromMain(e) ? SYS.settingsRows(recheckCalendar === true) : null));
// 회사 훅 「설치」: 그 회사 settings.json 을 지금 목록 기준으로 다시 합친다(syncCompanySettings). 회사 칸에서는 그 회사만
ipcMain.handle('settings:company-hooks', (e, space) => {
  const SP = require('./spaces'); const sp = SP.readSpaces();
  if (!SYS.fromMain(e) || typeof space !== 'string' || !L.validSpace(space) || space === 'me' || !sp) return { ok: false };
  if (SP.curSpace() !== 'me' && space !== SP.curSpace()) return { ok: false };
  if (!sp.companies.some((c) => 'company/' + c.slug === space && c.state === 'active')) return { ok: false };
  if (!TEST_UI && !SP.hookSpecsOfRoot()) return { ok: false, reason: 'hooks-source' }; // 훅 원본(scripts/maru-hooks.json)을 못 읽으면 훅은 건드리지 않으므로 성공이라 하지 않는다
  let done = false; try { done = SP.syncCompanySettings(sp) === true; } catch { done = false; }
  return done ? { ok: true } : { ok: false, reason: 'write' };
});
ipcMain.handle('settings:open-pane', (e, key) => SYS.fromMain(e) && SYS.openSettingsPane(key));
ipcMain.handle('hooks:preview', (e) => (SYS.fromMain(e) ? SYS.previewInstall() : { ok: false, reason: 'invalid' }));
ipcMain.handle('hooks:install', (e) => (SYS.fromMain(e) ? SYS.runInstall() : { ok: false, reason: 'invalid' }));
ipcMain.handle('update:check', (e) => (SYS.fromMain(e) ? SYS.checkUpdates(true) : null)); // 사용자가 업그레이드를 눌렀을 때만 저장소 fetch
ipcMain.handle('update:notice', (e) => { if (!SYS.fromMain(e)) return null; const n = S.finishNotice; S.finishNotice = null; return n; });
ipcMain.handle('update:download', async (e) => {
  if (!SYS.fromMain(e) || SYS.upd.busy || SYS.upd.view.status !== 'available' || !SYS.upd.raw || !S.updater || typeof S.updater.downloadAndVerify !== 'function') return { ok: false };
  SYS.upd.busy = true; SYS.upd.dmgPath = null;
  let last = -1;
  try {
    const r = await S.updater.downloadAndVerify(SYS.upd.raw, (p) => {
      const pct = Math.max(0, Math.min(100, Math.round((Number(p) || 0) * 100)));
      if (pct !== last && S.win && !S.win.isDestroyed()) { last = pct; S.win.webContents.send('update:progress', pct); }
    });
    if (!r || typeof r.dmgPath !== 'string' || !path.isAbsolute(r.dmgPath)) throw new Error('invalid result');
    SYS.upd.dmgPath = r.dmgPath;
    return { ok: true };
  } catch (err) { return { ok: false, message: SYS.errText(err) }; } finally { SYS.upd.busy = false; }
});
ipcMain.handle('update:install', async (e) => {
  if (!SYS.fromMain(e) || SYS.upd.busy || !SYS.upd.dmgPath || !S.updater || typeof S.updater.installAndRelaunch !== 'function') return { ok: false };
  SYS.upd.busy = true;
  try { await S.updater.installAndRelaunch(SYS.upd.dmgPath, { beforeQuit: () => { S.quitting = true; } }); return { ok: true }; } catch (err) { return { ok: false, message: SYS.errText(err) }; } finally { SYS.upd.busy = false; }
});
ipcMain.handle('update:pull', async (e) => {
  if (!SYS.fromMain(e) || SYS.upd.busy || !ROOT || !SYS.upd.view.repoBehind || !S.updater || typeof S.updater.pullRepo !== 'function') return { ok: false };
  SYS.upd.busy = true;
  try {
    const r = await S.updater.pullRepo(ROOT);
    return { ok: !!(r && r.ok), message: L.cleanBlock(r && typeof r.message === 'string' ? r.message : '', 400).split('\n')[0].slice(0, 200) };
  } catch (err) { return { ok: false, message: SYS.errText(err) }; } finally { SYS.upd.busy = false; }
});

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  confirmBox, isMaruWs, memDirOfSpace, resetLockIo
});
