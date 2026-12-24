'use strict';
// @MX:NOTE child-tell-done 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 이어 지시 길(main/children.js pumpTells -> main/read-send.js)을 임시 홈에서 돌린다.
// @MX:SPEC docs/specs/child-sessions.md
// 하위 세션 입력줄에 쓰던 글이나 앱이 넣다 만 지시가 있을 때(R28a) 글을 지키면서 지시만 보내는지 본다. 대역 화면은 Claude Code 2.1.358 의 Ctrl+S(맡아 두기·되돌리기) 동작을 흉내 낸다
const Module = require('module'); const fs = require('fs'); const path = require('path');
const orig = Module._load;
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.MARU_HOME;
require('../main/mobile');
const ST = require('../main/state'); require('../main/read-send'); const KIDS = require('../main/children'); const TUI = require('../main/session-tui'); const OPEN = require('../main/open-past');
const RULE = '─'.repeat(60); const TELL = '[머리말]\n심사해 줘';
const UUID = '0f0fe4db-a4b5-491a-8941-5ebd41bb169e';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(kind) {
  const busy = kind.startsWith('busy'); const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  const dir = path.join(home, 'data', 'state', 'app'); fs.mkdirSync(dir, { recursive: true });
  const sid = 'app-kid-' + kind; const put = (ext, o, ms) => { const f = path.join(dir, sid + ext); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); fs.utimesSync(f, ms / 1000, ms / 1000); };
  if (busy) { put('.json', { state: 'busy', at: iso(now - 20000) }, now - 20000); fs.writeFileSync(path.join(ST.STATE_DIR('me'), UUID + '.act.jsonl'), ''); }
  put('.hooked', '', now - 130000);
  let box = kind === 'clean' ? '' : '사용자가 쓰던 글'; let stash = kind === 'stashed' ? '먼저 맡긴 글' : ''; let hold = kind === 'left' || kind === 'left-typed'; let garble = kind === 'garble'; let race = kind === 'race'; const sent = [];
  if (hold || garble) box = '';
  const w = { id: 'k-' + kind, space: 'me', parentId: 'none', cwd: home, sessionId: sid, claudeSid: UUID, claudeProc: 'claude', bracketed: true, claudeUp: true, ptyStartAt: now - 300000, ptyInAt: kind === 'typing' ? now : now - 61000, ptyInN: 5, lastOutputAt: busy ? now : now - 30000, escAt: 0, draft: box !== '', term: null, tellQueue: [] };
  const draw = () => setTimeout(() => { w.lastOutputAt = Date.now(); }, 5);
  w.term = { process: 'claude', write(d) {
    if (d === '\r') { sent.push(box); box = stash; stash = ''; }
    else if (d === '\x13') { if (kind === 'nokey') return; if (box) { stash = box; box = ''; if (race) { race = false; setTimeout(() => { TUI.write(w, '급한 말', 'user'); TUI.write(w, '\r', 'user'); w.draft = false; w.ptyInAt = Date.now() - 6000; }, 10); } } else { box = stash; stash = ''; } }
    else if (d.startsWith('\x1b[200~')) box += d.slice(6, d.indexOf('\x1b[201~')); else box += d;
    draw();
  } };
  ST.wss.set(w.id, w); ST.S.activeId = 'other';
  TUI.snapshot = async () => {
    const working = busy && !box ? ' · esc to interrupt' : ''; const rows = box.split('\n');
    const lines = ['앞의 답', stash ? '      ◐ medium · /effort · draft stashed' : '', RULE, ...rows.map((x, i) => (i ? '  ' : '❯ ') + x), RULE, hold && box ? '숫자 고르기' : '  auto mode on' + working];
    if (garble && box) lines[3] = '❯ …'; // 글이 상자에 있지만 아직 다르게 그려진다
    if (hold && box) { lines[3] = '  '; } // 켜지는 중이라 글이 아직 그려지지 않는다: Enter 를 누르지 못한다
    return { lines, plain: lines.slice(), cursorX: 2 + rows[rows.length - 1].length, cursorY: 2 + rows.length, rows: 24, cols: 80 };
  };
  OPEN.termProc = () => 'claude';
  const first = KIDS.tellDeliver(w, TELL, now, 'inject');
  const limit = Date.now() + (['typing', 'stashed', 'nokey'].includes(kind) ? 900 : 15000); let step = 0;
  while (Date.now() < limit && w.tellQueue.length) {
    KIDS.pumpTells(); await sleep(50); if (garble && w.tellQueue[0] && w.tellQueue[0].leftN >= 2) garble = false;
    if (hold && step === 0 && w.tellLeft && !w.tellSending) { step = 1; if (kind === 'left-typed') { TUI.write(w, '!', 'user'); } hold = false; KIDS.tellDeliver(w, '[머리말]\n둘째 지시', now + 1, 'inject'); }
  }
  const last = (w.tellLog || []).slice(-1)[0] || {};
  return [kind, first, last.r || '', sent.map((x) => x.split('\n').pop()), box.split('\n').pop(), stash, w.draft];
}
(async () => { const only = process.env.KINDS ? process.env.KINDS.split(',') : ['clean', 'idle', 'busy', 'typing', 'stashed', 'nokey', 'left', 'left-typed', 'garble', 'race']; const out = []; for (const k of only) out.push(await run(k)); process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0); })().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exit(1); });
