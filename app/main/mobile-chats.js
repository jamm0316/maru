'use strict';
// @MX:NOTE 메인 프로세스 조각: 폰의 「대화」 목록에서 하는 일(새 대화·이름 바꾸기·닫기·지난 대화 열기, R26), 프로젝트 목록·만들기·대화(R29)과 먼저 말 걸기에 권할 일(R27)
// @MX:SPEC docs/specs/mobile.md
// 폴더는 맥이 정한다: 보통 대화는 마루 폴더(ROOT), 프로젝트의 대화는 그 프로젝트의 폴더(main/projects.js). 폰은 작업 공간 id 와 세션 id 만 보내고, 칸은 그 작업 공간의 칸을 쓴다(칸 허락은 lib/mobile.js 가 먼저 본다).
const fs = require('fs');
const L = require('../lib');
Object.assign(module.exports, { nameFrom, chatDo });
const ST = require('./state');
const { S, ROOT, wss, wsOf, wsOrder } = ST;
const WS = require('./workspaces');
const OPEN = require('./open-past');

const spaceOf = (id) => wsOf(id).space || 'me';
const roleOf = (id) => L.mobileChatRole(WS.wsView(), id, require('./projects').nameOf);
const blocked = () => S.picking || S.closing || S.quitAsking || S.restarting || S.quitting;
function rootDir() { try { const r = ROOT ? fs.realpathSync(ROOT) : null; return r && WS.dirOk(r) ? r : null; } catch { return null; } }
// 이어지는 마루 대화 옆에 하나 더 연다. pty 는 맥 화면이 활성 작업 공간을 띄울 때 시작한다(새 작업 공간 만들기와 같은 길)
function open(space, title, sid) {
  if (blocked()) return { ok: false, reason: 'busy' };
  if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
  if (!WS.claudeFound()) return { ok: false, reason: 'not-ready' };
  const dir = rootDir(); if (!dir) return { ok: false, reason: 'dir' };
  const w = WS.addWorkspace(dir, title, null, false, { space }); w.expectClaude = true;
  if (sid) w.pendingResume = sid; else w.phoneNew = true; // phoneNew: 첫 말을 보내면 이름을 짓는다
  S.activeId = w.id; WS.wsChanged(true);
  return { ok: true, id: w.id };
}
function rename(w, title) {
  const clean = L.cleanWsTitle(title); if (!clean) return { ok: false, reason: 'title' };
  w.phoneNew = false; const next = L.uniqueTitle(clean, wsOrder().filter((o) => o !== w).map((o) => o.title));
  if (next !== w.title) { w.title = next; WS.wsChanged(true); }
  return { ok: true, id: w.id };
}
const scopeOf = (space) => { const real = rootDir(); return real ? { cwd: ROOT, real, space } : null; };
function past(id) {
  const sc = scopeOf(spaceOf(id)); if (!sc) return [];
  return OPEN.pastRows(null, sc).map((x) => ({ v: L.pastRowView(x.row, x.dec), x })).filter((r) => r.v && (r.v.chip === '' || r.v.chip === 'old')) // 열려 있는 대화는 위 목록에 있다
    .slice(0, L.MOBILE_PAST_MAX).map((r) => ({ sid: r.v.sid, title: r.v.title, at: r.v.atMs }));
}
function pastOpen(id, sid, sure) {
  const space = spaceOf(id); const sc = scopeOf(space); if (!sc) return { ok: false, reason: 'dir' };
  const hit = OPEN.pastRows(sid, sc).find((x) => x.row.sid === sid); if (!hit) return { ok: false, reason: 'stale' };
  const dec = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, OPEN.pastCtx(true, space)); // 목록에서 직접 골랐으니 2일이 지났어도 잇는다
  if (dec.action === 'switch') { const w = wsOf(dec.wsId); if (!w || (w.space || 'me') !== space) return { ok: false, reason: 'stale' }; WS.activate(w.id); return { ok: true, id: w.id }; }
  if (dec.action !== 'resume') return { ok: false, reason: 'stale' };
  if (dec.recent && sure !== true && !L.pastSkipRecent(hit.row.closedAt, dec.lastMs)) return { ok: false, reason: 'live' }; // 방금까지 쓴 대화: 다른 곳에서 열려 있을 수 있어 폰이 묻는다
  return open(space, L.cleanWsTitle(hit.row.title) || WS.tr('mobile.newChat'), dec.sid);
}
// 프로젝트(R29): 폰은 이름·설명·열쇠만 보내고, 폴더와 지침은 맥에서만 정한다. 칸은 함께 보낸 작업 공간의 칸이다
// @MX:ANCHOR [mobile-projects] 폰에서 프로젝트를 보고 만들고 그 안에서 대화를 연다
// @MX:SPEC docs/specs/mobile.md
const PJ = () => require('./projects');
function pjChat(id, key) {
  if (blocked()) return { ok: false, reason: 'busy' };
  const r = PJ().start(key, '', spaceOf(id)); const w = r.ok ? wsOf(r.id) : null;
  if (w) { rename(w, WS.tr('mobile.newChat')); w.phoneNew = true; }
  return r;
}
const pjLive = (id, key) => { const p = PJ().list(spaceOf(id)).list.find((x) => x.key === key); return !!p && !p.archived; }; // 보관한 프로젝트는 폰에서 열지 않는다
const CHATS = {
  'mobile:chat-new': (id) => open(spaceOf(id), WS.tr('mobile.newChat'), null),
  'mobile:chat-name': (id, title) => (roleOf(id) === 'conv' ? rename(wsOf(id), title) : { ok: false, reason: 'invalid' }),
  'mobile:chat-close': async (id, sure) => {
    if (roleOf(id) !== 'conv') return { ok: false, reason: 'invalid' }; // 이어지는 마루 대화와 하위 작업은 폰에서 닫지 않는다
    if (sure !== true && ['busy', 'waiting'].includes(ST.wsState(wsOf(id)))) return { ok: false, reason: 'working' };
    return WS.closeWorkspace(id, true);
  },
  'mobile:greet': (id) => L.mobileGreetList(ST.todosOf(spaceOf(id))),
  'mobile:past': past,
  'mobile:past-open': pastOpen,
  'mobile:pj-list': (id) => PJ().list(spaceOf(id)),
  'mobile:pj-one': (id, key) => (pjLive(id, key) ? PJ().detail(key, spaceOf(id)) : { ok: false, reason: 'gone' }),
  'mobile:pj-make': (id, name, desc) => (blocked() ? { ok: false, reason: 'busy' } : PJ().create({ name, desc }, spaceOf(id))),
  'mobile:pj-chat': (id, key) => (pjLive(id, key) ? pjChat(id, key) : { ok: false, reason: 'gone' }),
  'mobile:pj-past': (id, key, sid, sure) => (pjLive(id, key) ? PJ().openChat(key, sid, spaceOf(id), sure) : { ok: false, reason: 'gone' }),
};
// 폰에서 보낸 첫 말로 새 대화의 이름을 짓는다
function nameFrom(arg) {
  const w = arg && wsOf(arg.id); if (!w || w.phoneNew !== true) return;
  const n = L.mobileChatName(arg.text); if (n) rename(w, n);
}
function chatDo(name) { return Object.prototype.hasOwnProperty.call(CHATS, name) ? CHATS[name] : null; }
