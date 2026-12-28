'use strict';
// @MX:NOTE send-finish 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 보내기 길(main/read-send.js)을 임시 홈에서 돌린다.
// @MX:SPEC docs/specs/reading-view.md
// 글을 입력줄에 넣은 뒤 Enter 직전에 세션이 움직여도(도구 시작·턴 끝·확인 창·작업 공간 바뀜) 끝까지, 딱 한 번 보내는지 본다(R56). 2026-12-28 실기: 넣은 지 0.2초 안에 도구가 시작돼 Enter 를 포기했다
const Module = require('module'); const fs = require('fs'); const path = require('path');
const orig = Module._load; const handlers = new Map();
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'handle' ? (ch, fn) => { handlers.set(ch, fn); } : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.MARU_HOME;
require('../main/mobile');
const ST = require('../main/state'); require('../main/read-send'); const TUI = require('../main/session-tui'); const OPEN = require('../main/open-past'); const SYS = require('../main/system');
const RULE = '─'.repeat(60); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UUID = '0f0fe4db-a4b5-491a-8941-5ebd41bb169e'; const MULTI = '<PASTED1>\n한계: 꼭 필요한\n기억의 절반\n</PASTED1>\n\n마루에 이건 필요없을것 같다';
async function run(kind) {
  const now = Date.now(); const dir = ST.STATE_DIR('me'); fs.mkdirSync(dir, { recursive: true });
  const sid = 'app-fin-' + kind; const state = (st, ms) => { const f = path.join(dir, sid + '.json'); fs.writeFileSync(f, JSON.stringify({ state: st, at: new Date(ms).toISOString() })); fs.utimesSync(f, ms / 1000, ms / 1000); };
  state('busy', now - 20000); fs.writeFileSync(path.join(dir, sid + '.hooked'), '');
  const act = path.join(dir, UUID + '.act.jsonl'); fs.writeFileSync(act, ''); const tool = (k) => fs.appendFileSync(act, JSON.stringify({ v: 1, at: Date.now() / 1000, k, id: 'toolu_x', tool: 'Bash' }) + '\n');
  let box = kind === 'draft' ? '터미널에 쓰던 글' : ''; let stash = ''; let dialog = false; const sent = []; const late = []; let enters = 0;
  const w = { id: 'w-' + kind, space: 'me', isRoot: true, cwd: home, sessionId: sid, claudeSid: UUID, claudeProc: 'claude', bracketed: true, claudeUp: true, ptyStartAt: now - 300000, ptyInAt: now - 61000, ptyInN: 5, lastOutputAt: now, escAt: 0, draft: box !== '', term: null };
  const submit = () => { sent.push(box); box = stash; stash = ''; };
  const pasted = () => { // 글이 들어간 바로 뒤에 세션이 움직인다
    if (kind === 'tool' || kind === 'switch' || kind === 'img') { tool('pre'); setTimeout(() => tool('post'), 700); }
    if (kind === 'switch') ST.S.activeId = 'other';
    if (kind === 'turnend') state('idle', Date.now());
    if (kind === 'ask') { state('waiting', Date.now()); dialog = true; setTimeout(() => { TUI.write(w, '1', 'user'); dialog = false; state('busy', Date.now()); }, 5000); } // 확인 창이 5초 떠 있다가 사용자가 답한다
    if (kind === 'entered') { tool('pre'); setTimeout(() => { fs.writeFileSync(path.join(dir, UUID + '.talk.jsonl'), JSON.stringify({ v: 1, at: Math.floor(Date.now() / 1000), role: 'user', text: box }) + '\n'); TUI.write(w, '\r', 'user'); }, 400); } // 사용자가 「세션 화면」 카드에서 Enter
    if (kind === 'cleared') { tool('pre'); setTimeout(() => TUI.write(w, '\x15', 'user'), 400); }
  };
  let first = true;
  w.term = { process: 'claude', write(d) {
    if (dialog) { if (d === '\r') sent.push('DIALOG'); return; }
    if (d === '\r') { enters++; submit(); } else if (d === '\x15') box = ''; else if (d === '\x13') { if (box) { stash = box; box = ''; } else { box = stash; stash = ''; } }
    else if (d.startsWith('\x1b[200~')) { const x = d.slice(6, d.indexOf('\x1b[201~')); box += /\.png$/.test(x) ? '[Image #1] ' : x; if (first) { first = false; pasted(); } } else box += d;
    w.lastOutputAt = Date.now();
  } };
  ST.wss.set(w.id, w); ST.S.activeId = w.id;
  ST.S.win = { isDestroyed: () => false, webContents: { send: (ch, id, r) => { if (ch === 'read:send-late') late.push([id === w.id, r.ok, r.text ? 'text' : '']); } } };
  TUI.snapshot = async () => {
    if (dialog) { const l = ['Do you want to proceed?', '❯ 1. Yes', '  2. No']; return { lines: l, plain: l.slice(), cursorX: 0, cursorY: 1, rows: 24, cols: 80 }; }
    const shown = kind === 'garble' && box ? '다르게 그려진 글' : box.includes('\n') ? '[Pasted text #1 +5 lines]' : box; w.lastOutputAt = Date.now(); // 출력이 쉬지 않는다
    const lines = ['✻ Working…', stash ? '      draft stashed' : '', RULE, '❯ ' + shown, RULE, '  auto mode on' + (box ? '' : ' · esc to interrupt')]; if (kind === 'turnend') lines[5] = '  auto mode on';
    return { lines, plain: lines.slice(), cursorX: 2 + shown.length, cursorY: 3, rows: 24, cols: 80 };
  };
  OPEN.termProc = () => 'claude'; SYS.wsFrom = () => w;
  if (kind === 'away') setTimeout(() => { ST.S.activeId = 'other'; }, 300); // 다시 하는 사이 다른 작업 공간을 본다
  if (kind === 'before' || kind === 'away') { tool('pre'); setTimeout(() => tool('post'), 700); }
  const arg = { id: w.id, text: kind === 'short' ? '응' : kind === 'garble' ? '안녕하세요 여러분' : MULTI };
  if (kind === 'img') { const d = path.join(dir, 'paste'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'a'.repeat(32) + '.png'); fs.writeFileSync(f, 'x'); ST.pasteTokens.set('tk', { wsId: w.id, path: f, at: Date.now() }); arg.tokens = ['tk']; arg.text = '이 그림 봐 줘'; }
  const r = await handlers.get('read:send')({}, arg);
  const end = Date.now() + 9000; while (w.sendPend && Date.now() < end) await sleep(50);
  await sleep(300);
  return [kind, r.ok === true ? (r.later ? 'later' : 'sent') : r.reason, enters, sent.includes('DIALOG'), box, late, w.readFirstBusy === true];
}
(async () => { const out = []; for (const k of process.env.KINDS.split(',')) out.push(await run(k)); process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0); })().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exit(1); });
