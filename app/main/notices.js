'use strict';
// @MX:NOTE 메인 프로세스 조각: 앱 안 알림(단일 목록). 답 끝남·새 기억·예약 결과를 적고, 새 승인·실패 로그와 함께 토스트나 맥 알림으로 내보낸다.
// @MX:SPEC docs/specs/notices.md
const { ipcMain, Notification } = require('electron');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const L = require('../lib');
Object.assign(module.exports, { events, cleared, turnEnded, memAdded, startNotices });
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
  const v = L.validNotice({ ...n, id: newId(), at: nowAt() });
  if (!v) return;
  let again = false;
  if (v.kind === 'turn') {
    const prev = st.items.find((x) => x.kind === 'turn' && x.ws === v.ws);
    again = !!prev && Date.now() - L.logAtMs(prev.at) < TURN_AGAIN_MS;
    if (again) st = { cleared: st.cleared, items: st.items.filter((x) => x !== prev) };
  }
  st = L.noticeAdd(st, v); save();
  if (!toast) return;
  const e = { ...v, code: 'notice.' + v.kind };
  if (toast === 'os' || again) { if (!foreground()) { if (!again) deliver(e); } else if (again) WS.sendToRenderer('notice:toast', e); return; }
  deliver(e);
}
// @MX:ANCHOR [notice-turn] 작업 공간의 답이 끝나 안 읽음이 켜진 순간(workspaces.js trackUnread 가 부른다)
// @MX:SPEC docs/specs/notices.md
function turnEnded(w, ux) {
  if (!live() || !w) return;
  let lines = null; try { lines = require('./read-send').noticeLinesOf(w); } catch { lines = null; }
  push({ kind: 'turn', ws: w.id, space: w.space || 'me', breed: w.breed || null, name: w.title, l1: lines ? lines.l1 : '', l2: lines ? lines.l2 : '', wait: ux === 'waiting', target: { t: 'ws', id: w.id } }, true);
}
// 새 기억(inbox-setup.js memWatch). 앱이 앞이면 기억 토스트(renderer.js)가 이미 띄우므로 뒤에 있을 때만 맥 알림
function memAdded(items) {
  if (!live() || !Array.isArray(items) || !items.length) return;
  const v = L.memToastView(items, WS.curLang()); if (!v) return;
  const sp = /^company\/[a-z0-9][a-z0-9-]{0,39}(?=\/)/.exec(v.slug);
  push({ kind: 'mem', space: sp ? sp[0] : 'me', name: v.title, n: items.length, target: { t: 'mem', slug: v.slug } }, 'os');
}
// 새 승인 대기·실패 로그·예약 결과를 2초마다 본다(처음 한 번은 기준만 잡는다)
function tick() {
  if (!live()) return;
  try {
    const ib = require('./inbox-setup').inboxView();
    const a = L.noticeNewApprovals(apprKeys, ib.approvals); apprKeys = a.keys;
    if (logAt === null) logAt = L.fmtLogAt(new Date(startedAt)); // 앱을 켜기 전에 생긴 로그는 알리지 않는다(첫 읽기가 끝나기 전이라도)
    for (const x of Date.now() - startedAt < START_QUIET_MS ? [] : a.fresh.slice(0, 3)) deliver({ code: 'appr', kind: x.kind, slug: x.slug, name: x.name, key: 'appr:' + x.kind + ':' + x.slug });
    const ev = L.noticeNewEvents(logAt, ib.notifications.filter((e) => !String(e.code).startsWith('notice.'))); logAt = ev.at;
    for (const e of ev.fresh.slice(0, 3)) deliver({ ...e, key: 'log:' + e.code + ':' + e.at });
  } catch { /* 다음 점검에서 다시 */ }
}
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
}
// 앱이 끝날 때 표지를 지운다(스크립트가 다시 맥 알림을 직접 띄운다)
require('electron').app.on('will-quit', () => { try { if (ROOT && PERSIST && fs.readFileSync(pidFile(), 'utf8').trim() === String(process.pid)) fs.unlinkSync(pidFile()); } catch { /* 무시 */ } });

// 「모두 지우기」: 지금까지의 알림을 목록에서 뺀다(승인 대기는 승인함에 그대로 남는다)
ipcMain.handle('notice:clear', (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  st = { cleared: nowAt(), items: st.items }; save();
  return { ok: true };
});
