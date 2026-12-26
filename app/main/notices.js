'use strict';
// @MX:NOTE 메인 프로세스 조각: 앱 안 알림(단일 목록). 답 끝남·새 기억·예약 결과를 적고, 새 승인·실패 로그와 함께 토스트나 맥 알림으로 내보낸다.
// @MX:SPEC docs/specs/notices.md
const { ipcMain, Notification } = require('electron');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const L = require('../lib');
Object.assign(module.exports, { events, cleared, prefs, wsPrefs, turnEnded, startStuck, memAdded, recapDone, recapReady, startNotices });
const ST = require('./state');
const { S, ROOT, TEST_UI, PERSIST } = ST;
const WS = require('./workspaces');
const SYS = require('./system');

const file = () => path.join(ROOT, 'data', 'notices.json'); // 앱 전체 것: 읽음 기준(inbox-seen)과 같이 개인 data 에 둔다
const pidFile = () => path.join(ROOT, 'data', 'state', 'app.pid'); // 스크립트(lib.sh app_alive)가 앱이 켜져 있는지 본다
let st = L.noticeState(null);
const startedAt = Date.now(); const START_QUIET_MS = 60 * 1000; // 켠 뒤 1분은 승인 목록이 차오르는 중이라 기준만 잡는다
let apprKeys = null; let logAt = null; const schedAt = new Map(); let schedSeeded = false;
const osNotes = new Set(); // 맥 알림 객체를 클릭 전에 거둬 가지 않게 붙잡아 둔다
const live = () => !!ROOT && !TEST_UI && !ST.SMOKE && !ST.FAKE_PROJ && !ST.TEST_FX;

function load() {
  if (!ROOT || !PERSIST) return;
  const r = L.readNoticeFile(file());
  if (r.status === 'corrupt') { try { L.backupCorruptFile(file()); } catch { /* 무시 */ } }
  st = r.data;
}
function save() { if (ROOT && PERSIST) L.saveNoticeFile(file(), st); }
// 모아 보기 목록에 합칠 앱 알림(로그 알림과 같은 { at, code } 모양)
function events() { return L.noticeEvents(st); }
function cleared() { return st.cleared; }
// 종류마다 알리는 정도(R13). 모아 보기·승인함 목록과 렌더러가 같은 값을 본다
function prefs() { return st.prefs; }
// 세션별 알림 설정(R16). 끝난 1시간 끄기는 뺀 값
function wsPrefs() { return L.noticeWsPrefs(st.wsPrefs); }
const nowAt = () => L.fmtLogAt(new Date());
const newId = () => crypto.randomBytes(8).toString('hex');
const tr = (k, p) => WS.tr(k, p);

// 토스트 하나: 렌더러가 그리는 값(글은 렌더러가 noticeText 로 만든다)
function foreground() {
  const win = S.win && !S.win.isDestroyed() ? S.win : null;
  return L.noticeRoute({ visible: !!win && win.isVisible() && !win.isMinimized(), focused: !!win && win.isFocused(), locked: !!S.screenLocked }) === 'toast';
}
function deliver(e) {
  if (foreground()) { WS.sendToRenderer('notice:toast', e); return; }
  if (!Notification || !Notification.isSupported()) return;
  const tx = L.noticeText(e, tr);
  const n = new Notification({ title: tx.head, body: [tx.l1, tx.l2].filter(Boolean).join('\n'), silent: false });
  osNotes.add(n); if (osNotes.size > 20) osNotes.delete(osNotes.values().next().value); // 알림 센터에 남은 알림은 close 가 오지 않을 수 있다
  const drop = () => osNotes.delete(n);
  n.on('click', () => { drop(); WS.showWindow(); setTimeout(() => WS.sendToRenderer('notice:go', tx.target), 150); });
  n.on('close', drop); n.on('failed', drop);
  n.show();
}
const TURN_AGAIN_MS = 90 * 1000; // 같은 작업 공간의 답 알림이 이 안에 다시 오면 앞의 것을 바꾸고 맥 알림은 다시 울리지 않는다(조용한 구간을 대기로 잘못 본 경우)
// toast: true(앞이면 토스트, 뒤면 맥 알림) | 'os'(뒤에 있을 때만 맥 알림; 앞에서는 다른 토스트가 이미 띄운다) | false(목록에만)
function push(n, toast) {
  const v = L.validNotice({ ...n, id: n.id || newId(), at: nowAt() });
  if (!v) return;
  let again = false;
  if (v.kind === 'turn') {
    const prev = st.items.find((x) => x.kind === 'turn' && x.ws === v.ws && (x.cls || 'prog') === (v.cls || 'prog'));
    again = !!prev && Date.now() - L.logAtMs(prev.at) < TURN_AGAIN_MS;
    if (again) st = { ...st, items: st.items.filter((x) => x !== prev) };
  }
  const lv = L.noticeLevel({ ...v, code: 'notice.' + v.kind }, st.prefs);
  if (lv === 'off') { if (again) save(); return; } // 끈 종류는 남기지 않는다
  st = L.noticeAdd(st, v); save();
  if (!toast || lv !== 'on') return; // 「목록만」은 「전체」에만 조용히
  const e = { ...v, code: 'notice.' + v.kind };
  if (!again) require('./mobile').mobileNotify(e); // 폰 푸시(docs/specs/mobile.md 1c). 맥처럼 같은 일의 되풀이 알림은 다시 울리지 않는다
  if (toast === 'os' || again) { if (!foreground()) { if (!again) deliver(e); } else if (again) WS.sendToRenderer('notice:toast', e); return; }
  deliver(e);
}
// @MX:ANCHOR [notice-turn] 작업 공간의 답이 끝나 안 읽음이 켜진 순간(workspaces.js trackUnread 가 부른다)
// @MX:SPEC docs/specs/notices.md
function turnEnded(w, ux) {
  if (!live() || !w) return;
  const RS = require('./read-send');
  let lines = null; try { lines = RS.noticeLinesOf(w); } catch { lines = null; }
  let opener = null; try { opener = RS.noticeOpenerOf(w); } catch { opener = null; }
  const cls = L.noticeTurnClass(turnFacts(w, ux, opener));
  let wsLv = L.noticeWsLevel(cls, wsPrefs()[w.id]); // 세션별 설정이 있으면 그 단계를 알림에 찍는다(R16)
  if (wsLv === 'list' && L.noticeLevel({ code: 'notice.turn', cls }, st.prefs) === 'off') wsLv = null; // 세션을 줄여도 전체 설정에서 끈 종류는 그대로 끈다
  push({ ...(wsLv ? { wsLv } : {}), kind: 'turn', ws: w.id, space: w.space || 'me', breed: w.breed || null, name: w.title, l1: lines ? lines.l1 : '', l2: lines ? lines.l2 : '', wait: ux === 'waiting', cls, target: { t: 'ws', id: w.id } }, true);
}
// 하위 세션이 시작 질문에서 멈춰 사용자의 답을 기다린다(child R34a). 답 대기 알림(cls wait)과 같은 길·같은 설정을 쓴다
function startStuck(w) {
  if (!live() || !w) return;
  const wsLv = L.noticeWsLevel('wait', wsPrefs()[w.id]);
  push({ ...(wsLv ? { wsLv } : {}), kind: 'turn', ws: w.id, space: w.space || 'me', breed: w.breed || null, name: w.title, l1: WS.tr('notice.start.stuck'), l2: '', wait: true, cls: 'wait', target: { t: 'ws', id: w.id } }, true);
}
// 답 알림의 종류를 정할 사실(R13): 하위 세션인지, 사람이 앱에서 보낸 글로 시작했는지, 이 턴에서 하위 세션에 넘겼는지, 아직 일하는 하위 세션이 있는지
const SENT_BEFORE_MS = 30 * 60 * 1000; const SENT_AFTER_MS = 60 * 1000; // 보낸 글이 대기열에서 기다렸다 들어간 때까지 본다
function turnFacts(w, ux, opener) {
  const at = opener && Number.isFinite(opener.at) ? opener.at : null;
  const sent = Number.isFinite(w.userSentAt) && at !== null && w.userSentAt >= at - SENT_BEFORE_MS && w.userSentAt <= at + SENT_AFTER_MS;
  const kids = ST.wsOrder().filter((c) => c.parentId === w.id && c.done !== true);
  const since = (log, ok) => at !== null && (Array.isArray(log) ? log : []).some((x) => x && Number.isFinite(x.at) && x.at >= at && ok.includes(x.r));
  const handed = since(w.openLog, ['opened', 'asking']) || kids.some((c) => since(c.tellLog, ['sent', 'spawned', 'queued']));
  return { wait: ux === 'waiting', child: w.origin === 'child' || !!w.parentId, opener, sentByUser: sent, handed, kidsBusy: kids.some((c) => c.prevUx === 'busy') };
}
// 새 기억(inbox-setup.js memWatch). 앱이 앞이면 기억 토스트(renderer.js)가 이미 띄우므로 뒤에 있을 때만 맥 알림
function memAdded(items) {
  if (!live() || !Array.isArray(items) || !items.length) return;
  const v = L.memToastView(items, WS.curLang()); if (!v) return;
  const sp = /^company\/[a-z0-9][a-z0-9-]{0,39}(?=\/)/.exec(v.slug);
  push({ kind: 'mem', space: sp ? sp[0] : 'me', name: v.title, n: items.length, target: { t: 'mem', slug: v.slug } }, 'os');
}
// 마루 리캡 만들기가 끝남·실패(recap.js). 창을 닫고 기다리는 사람이 놓치지 않게 앞이면 토스트, 뒤면 맥 알림으로 알리고 목록에 남긴다
function recapDone(id, space, ok) { if (live()) push({ kind: 'recap', space, ok, target: { t: 'recap', id, space } }, true); }
// 리캡을 만들 때가 됐다(기간마다 한 번)
function recapReady(id, space) { if (live()) push({ kind: 'recap', space, ok: true, ask: true, target: { t: 'recap', id, space } }, true); }
// 새 승인 대기·실패 로그·예약 결과를 2초마다 본다(처음 한 번은 기준만 잡는다)
function tick() {
  if (!live()) return;
  try {
    const ib = require('./inbox-setup').inboxView();
    const a = L.noticeNewApprovals(apprKeys, ib.approvals); apprKeys = a.keys;
    if (logAt === null) logAt = L.fmtLogAt(new Date(startedAt)); // 앱을 켜기 전에 생긴 로그는 알리지 않는다(첫 읽기가 끝나기 전이라도)
    const apOn = L.noticeLevel({ code: 'appr' }, st.prefs) === 'on';
    for (const x of Date.now() - startedAt < START_QUIET_MS || !apOn ? [] : a.fresh.slice(0, 3)) deliver({ code: 'appr', kind: x.kind, slug: x.slug, name: x.name, key: 'appr:' + x.kind + ':' + x.slug });
    const ev = L.noticeNewEvents(logAt, ib.notifications.filter((e) => !String(e.code).startsWith('notice.')), Date.now(), st.prefs); logAt = ev.at;
    for (const e of ev.fresh.slice(0, 3)) deliver({ ...e, key: 'log:' + e.code + ':' + e.at });
  } catch { /* 다음 점검에서 다시 */ }
}
// ---- 익힌 절차(docs/specs/skill-learn.md R62·R63): 새벽 정리가 적은 상태 파일을 칸마다 읽어 알리고, 「보기」·「되돌리기」를 받는다
const skillSpaces = () => ['me', ...require('./spaces').companyDataDirs().map((c) => c.space)];
function skillState(space) {
  const r = L.readRegular(path.join(ST.dataRootOf(space), 'state', 'maru-skills.json'), 256 * 1024, false);
  return L.skillLearnedState(r && !r.truncated ? r.text : '');
}
const skillNoteId = (...k) => crypto.createHash('sha256').update(k.join('|')).digest('hex').slice(0, 16);
const SKILL_FRESH_SEC = 7 * 24 * 60 * 60; // 목록에서 밀려난 옛 것을 다시 알리지 않는다
function skillTick() {
  if (!live()) return;
  const now = Date.now() / 1000;
  const have = new Set(st.items.map((n) => n.id));
  for (const space of skillSpaces()) {
    const s = skillState(space);
    for (const e of s.skills) {
      const id = skillNoteId(space, e.name, e.created);
      if (!have.has(id) && now - e.created < SKILL_FRESH_SEC) push({ id, kind: 'skill', space, name: e.label, target: { t: 'skill', id: e.name, space } }, true);
    }
    const off = s.off === null ? '' : skillNoteId(space, 'off', s.off);
    if (off && !have.has(off) && now - s.off < SKILL_FRESH_SEC) push({ id: off, kind: 'skill', space, off: true, target: { t: 'bell' } }, true);
  }
}
let skillBusy = false;
async function skillRevertRun(space, name) {
  const script = ROOT ? path.join(ROOT, 'scripts', 'skill-learn.py') : null;
  const py = script && SYS.isFileSafe(script) ? ST.pythonBin() : null;
  if (!py) return 1;
  const env = { ...SYS.childEnv(false, ST.spaceVarsOf(space)), MARU_HOME: ROOT };
  const r = await SYS.exec(py, ['-I', script, 'revert', name, ST.dataRootOf(space), '--skills', ST.userSkillsDir(space)], { timeout: 15000, maxBuffer: 64 * 1024, env });
  return r ? r.code : 1;
}
const skillSay = (key, detail) => WS.box({ type: 'info', buttons: [tr('skill.learned.close')], noLink: true, message: tr(key), detail: detail || '' });
// act: 'view' 는 설치된 SKILL.md 를 창으로 보이고 거기서 되돌릴 수 있다. 'revert' 는 확인 창 뒤에 되돌린다
ipcMain.handle('notice:skill', async (e, act, space, name) => {
  if (!SYS.fromMain(e) || (act !== 'view' && act !== 'revert') || typeof space !== 'string' || typeof name !== 'string') return { ok: false, reason: 'invalid' };
  if (skillBusy) return { ok: false, reason: 'busy' };
  skillBusy = true;
  try {
    const it = skillSpaces().includes(space) ? skillState(space).skills.find((x) => x.name === name) : null;
    if (!it) { await skillSay('skill.learned.gone'); return { ok: false, reason: 'gone' }; }
    if (act === 'view') {
      const dir = path.join(ST.userSkillsDir(space), name);
      let real = false; try { real = fs.lstatSync(dir).isDirectory(); } catch { real = false; }
      const r = real ? L.readRegular(path.join(dir, 'SKILL.md'), 16 * 1024, false) : null;
      if (!r) { await skillSay('skill.learned.gone'); return { ok: false, reason: 'gone' }; }
      const body = r.text.split('\n').slice(0, 80).map((x) => L.cleanDisplay(x, 200)).join('\n');
      const v = await WS.box({ type: 'info', buttons: [tr('skill.learned.close'), tr('inbox.act.undo')], defaultId: 0, cancelId: 0, noLink: true, message: tr('notice.skill.done', { t: it.label }), detail: body });
      if (v.response !== 1) return { ok: true };
    } else if (!(await require('./inbox-setup').confirmBox(tr('skill.learned.undoAsk'), tr('skill.learned.undoDetail', { t: it.label }), tr('inbox.act.undo')))) return { ok: false, reason: 'cancel' };
    const code = await skillRevertRun(space, name);
    if (code !== 0) { await skillSay(code === 3 ? 'skill.learned.edited' : code === 2 ? 'skill.learned.gone' : 'skill.learned.fail'); return { ok: false, reason: 'revert' }; }
    const id = skillNoteId(space, name, it.created);
    st = { ...st, items: st.items.map((n) => (n.id === id ? { ...n, undone: true } : n)) }; save();
    ST.refresh().catch(() => { /* 스킬 목록은 다음 갱신에서 */ });
    return { ok: true };
  } finally { skillBusy = false; }
});
function schedTick() {
  if (!live()) return;
  let items = []; try { items = require('./schedules').viewItems(); } catch { return; }
  const first = !schedSeeded; schedSeeded = true;
  for (const it of items) {
    const at = it.last && Number.isFinite(it.last.at) ? it.last.at : 0;
    const had = schedAt.has(it.id); const prev = schedAt.get(it.id) || 0; schedAt.set(it.id, at);
    if (first || !had || !at || at <= prev) continue; // 처음 점검·새로 생긴 예약은 기준만 잡는다
    if (['skipped', 'missed'].includes(it.last.status)) continue; // 돌지 않은 예약은 알리지 않는다
    push({ kind: 'sched', name: it.title, ok: it.last.status === 'ok', target: { t: 'sched', id: it.id } }, true);
  }
}
function writePid() { if (!ROOT || !PERSIST) return; try { fs.mkdirSync(path.dirname(pidFile()), { recursive: true }); fs.writeFileSync(pidFile(), String(process.pid) + '\n'); } catch { /* 무시 */ } }
function startNotices() {
  load();
  if (!live()) return;
  writePid(); setInterval(writePid, 60 * 1000).unref(); // 스크립트는 3분 넘게 안 고친 표지를 꺼진 것으로 본다
  tick(); setInterval(tick, 2000).unref();
  schedTick(); setInterval(schedTick, 10 * 1000).unref();
  skillTick(); setInterval(skillTick, 30 * 1000).unref();
}
// 앱이 끝날 때 표지를 지운다(스크립트가 다시 맥 알림을 직접 띄운다)
require('electron').app.on('will-quit', () => { try { if (ROOT && PERSIST && fs.readFileSync(pidFile(), 'utf8').trim() === String(process.pid)) fs.unlinkSync(pidFile()); } catch { /* 무시 */ } });

// 「모두 지우기」: 지금까지의 알림을 목록에서 뺀다(승인 대기는 승인함에 그대로 남는다)
ipcMain.handle('notice:clear', (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  st = { ...st, cleared: nowAt() }; save();
  return { ok: true };
});
// 세션별 알림 설정(R16, 작업 공간 메뉴의 「알림」): mode 는 default(지우기)·need·all·list·mute(지금부터 1시간)
ipcMain.handle('notice:ws-prefs', (e, id, mode) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  if (typeof id !== 'string' || !ST.wsOf(id) || (mode !== 'default' && !L.NOTICE_WS_MODES.includes(mode))) return { ok: false, reason: 'invalid' };
  const keep = Object.fromEntries(Object.entries(wsPrefs()).filter(([k]) => k !== id && ST.wsOf(k))); // 닫힌 세션의 설정은 이때 치운다
  const mine = mode === 'mute' ? { m: 'mute', until: Date.now() + L.NOTICE_MUTE_MS } : mode !== 'default' ? { m: mode } : null;
  st = { ...st, wsPrefs: L.noticeWsPrefs(mine ? { [id]: mine, ...keep } : keep) }; save(); // 새 설정을 앞에 둔다(상한에 밀리지 않게)
  return { ok: true, wsPrefs: st.wsPrefs };
});
// 종류마다 알리는 정도 바꾸기(설정 화면). 끌 수 없는 종류의 off 는 noticePrefs 가 list 로 낮춘다. 끈 종류의 남은 알림은 목록에서 바로 뺀다
ipcMain.handle('notice:prefs', (e, cls, level) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  if (cls === 'reset') st = { ...st, prefs: L.noticePrefs(null) };
  else if (L.NOTICE_CLASSES.includes(cls) && L.NOTICE_LEVELS.includes(level)) st = { ...st, prefs: L.noticePrefs({ ...st.prefs, [cls]: level }) };
  else return { ok: false, reason: 'invalid' };
  save();
  return { ok: true, prefs: st.prefs };
});
