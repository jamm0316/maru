'use strict';
// @MX:NOTE 메인 프로세스 조각: 세션(pty)에 쓰고, 터미널 화면을 읽고, 상태를 보는 한 곳(어댑터 claude-code-tui). main 의 다른 파일은 w.term.write 를 직접 부르지 않는다
// @MX:SPEC docs/specs/session-adapter.md
const { ipcMain } = require('electron');
const crypto = require('crypto');
// @MX:ANCHOR [session-tui] 세션 어댑터 서술자. 약속의 이름은 id·write·snapshot·state 다(다음 어댑터가 같은 뜻으로 채운다)
// @MX:SPEC docs/specs/session-adapter.md
const TUI_ADAPTER = { id: 'claude-code-tui' };
Object.assign(module.exports, { TUI_ADAPTER, write, writeRaw, snapshot, state });
// 다른 main 파일과 서로 require 해도 되도록 Object.assign 뒤에 싣고, 모두 부를 때 ST·WS·SYS 의 이름을 읽는다
const ST = require('./state');
const WS = require('./workspaces');
const SYS = require('./system');

// 세션에 쓴다: 입력 집계(markIn)를 하고 pty 에 쓴다. term 은 부르는 쪽이 앞서 확인해 둔 같은 터미널을 쓰고 싶을 때만 넘긴다(없으면 w.term).
// w.term 이 없으면 TypeError 를 던진다(옮기기 전 w.term.write 와 같다: 부르는 쪽의 try 가 받는다)
function write(w, data, src, term) {
  if (src === 'read') { const rec = ST.readAgentState(w); if (rec && rec.state === 'busy' && ST.wsState(w) === 'idle') w.staleRecAt = rec.atMs; } // 끊긴 턴의 옛 busy 기록(R34): 지금 넣는 글의 화면 출력으로 되살아나지 않게 적어 둔다
  WS.markIn(w, src);
  (term || w.term).write(data);
}
// markIn 없이 쓴다: 터미널의 자동 응답처럼 사용자 입력으로 세지 않는 글(pty:write 의 passive 입력)
function writeRaw(w, data) {
  w.term.write(data);
}

// 터미널의 보이는 화면을 렌더러에 요청한다(nonce 가 맞는 답만 받는다). 300ms 안에 답이 없으면 null. 판정은 부르는 쪽 몫
const snapWait = new Map(); // nonce -> { id, res, timer }
function snapshot(w) {
  return new Promise((res) => {
    const S = ST.S;
    if (!S.win || S.win.isDestroyed()) { res(null); return; }
    const nonce = crypto.randomBytes(12).toString('hex');
    const timer = setTimeout(() => { snapWait.delete(nonce); res(null); }, 300);
    snapWait.set(nonce, { id: w.id, res, timer });
    try { S.win.webContents.send('read:snap-req', w.id, nonce); } catch { clearTimeout(timer); snapWait.delete(nonce); res(null); }
  });
}
ipcMain.on('read:snap', (e, id, nonce, snap) => {
  if (!SYS.fromMain(e) || typeof nonce !== 'string') return;
  const p = snapWait.get(nonce);
  if (!p || p.id !== id) return;
  snapWait.delete(nonce); clearTimeout(p.timer);
  const strs = (a) => Array.isArray(a) && a.length <= 1000 && a.every((s) => typeof s === 'string' && s.length <= 2000); // lib 의 PB_MAX_LINES·PB_MAX_LINE 과 같은 제한
  p.res(snap && typeof snap === 'object' && strs(snap.lines) && strs(snap.plain) && snap.plain.length === snap.lines.length ? snap : null); // plain(흐린 글자를 공백으로 바꾼 같은 줄들)
});

// 세션 상태(busy·idle·waiting 등). 지금은 state.js 의 wsState 를 그대로 부른다
function state(w) {
  return ST.wsState(w);
}
