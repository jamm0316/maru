'use strict';
// @MX:NOTE stale-busy 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 보내기 길(main/read-send.js)을 임시 홈에서 돌린다.
// @MX:SPEC docs/specs/reading-view.md
// 멈춘 턴의 「일하는 중」 기록이 남은 채 새 대화를 열거나 말을 보냈을 때, 앱이 붙여넣은 글의 화면 출력 때문에 Enter 를 누르지 않던 결함(2026-12-23)을 되살린다
const Module = require('module'); const fs = require('fs'); const path = require('path');
const orig = Module._load; const handlers = new Map();
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'handle' ? (ch, fn) => { handlers.set(ch, fn); } : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.MARU_HOME;
require('../main/mobile');
const ST = require('../main/state'); require('../main/read-send'); const TUI = require('../main/session-tui'); const OPEN = require('../main/open-past'); const SYS = require('../main/system');
const RULE = '─'.repeat(40);
async function run(kind) {
  const now = Date.now(); const dir = path.join(home, 'data', 'state', 'app'); fs.mkdirSync(dir, { recursive: true });
  const sid = 'app-session-' + kind; const put = (ext, o, ms) => { const f = path.join(dir, sid + ext); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); fs.utimesSync(f, ms / 1000, ms / 1000); };
  put('.json', { state: kind === 'waiting' ? 'waiting' : 'busy', at: new Date(now - 120000).toISOString() }, now - 120000); put('.hooked', '', now - 130000);
  if (kind === 'clear') put('.sess', { v: 1, at: (now - 60000) / 1000, sid: 'abcdef12-3456-7890', source: 'clear' }, now - 60000);
  let boxText = kind === 'filled' ? '앞에서 못 보낸 글' : ''; const wrote = [];
  const w = { id: 'w-' + kind, space: 'me', isRoot: true, cwd: home, sessionId: sid, claudeProc: 'claude', bracketed: true, claudeUp: false, ptyStartAt: now - 300000, ptyInAt: now - 61000, ptyInN: 5, lastOutputAt: now - 30000, escAt: 0, draft: false, term: null };
  w.term = { process: 'claude', write(d) { wrote.push(d); if (d === '\r') { boxText = ''; return; } if (d.startsWith('\x1b[200~')) boxText += d.slice(6, d.indexOf('\x1b[201~')); else if (d === '\x03') boxText = ''; setTimeout(() => { w.lastOutputAt = Date.now(); }, 20); } };
  ST.wss.set(w.id, w); ST.S.activeId = w.id;
  if (kind === 'asleep') w.term = null; if (kind === 'ended') { w.term = null; w.exited = true; } // 폰이 막 고른, 아직 켜지지 않은 대화와 끝난 세션(mobile R34)
  TUI.snapshot = async () => { const lines = [kind === 'working' || (kind === 'revive' && boxText) ? '✻ Working… (30s · esc to interrupt)' : '앞의 답', RULE, '❯ ' + boxText, RULE, '  ? for shortcuts']; return { lines, plain: lines.slice(), cursorX: 2 + boxText.length, cursorY: 2, rows: 24, cols: 80 }; };
  OPEN.termProc = () => 'claude'; SYS.wsFrom = () => w;
  const before = ST.wsState(w); const r = await handlers.get('read:send')(kind === 'asleep' || kind === 'ended' ? { mobile: true } : {}, { id: w.id, text: kind === 'slash' ? '/clear' : '안녕하세요' });
  return [kind, before, r.ok === true ? 'sent' : r.reason, wrote.filter((x) => x === '\r').length];
}
(async () => { const out = []; for (const k of ['stopped', 'clear', 'filled', 'slash', 'waiting', 'working', 'revive', 'asleep', 'ended']) out.push(await run(k)); process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0); })().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exit(1); });
