'use strict';
// @MX:NOTE 메인 프로세스 조각: 읽기 화면 입력창 붙여넣기·보내기·멈추기·명령 목록·이미지, 대화·활동 기록 읽기. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { ipcMain, nativeImage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, {
  talkViewOf, noticeLinesOf, noticeSayOf, noticeOpenerOf, readCtxOf, readSnapOf, readSendChecked, readSendBusy, readCtxBusy, stopInfoOf, talkLastUserTextOf, subsCountOf, setWsCollapsed
});
const ST = require('./state');
const { S, ROOT, SMOKE, TEST_UI, FAKE_HIER, FAKE_PROJ, FAKE_TALK, TEST_FX, PERSIST, wss, reportSum, STATE_DIR, talkFileOf, talkCache, actFileOf, actCache, SUBS_TTL_MS, PASTE_NAME_RE, PASTE_MAX_BYTES, PASTE_PER_WS, pasteTokens, pasteDir } = ST;
const WS = require('./workspaces');
const SYS = require('./system');
const OPEN = require('./open-past');
const KIDS = require('./children');
const INBOX = require('./inbox-setup');
const ASK = require('./ask');
const TUI = require('./session-tui');

// ---- 읽기 화면 입력창: 글을 붙여넣기로 감싸 넣고 Enter 를 보낸다 ----
// 렌더러의 판단을 믿지 않는다. 순서: 보낸 창·작업 공간 -> 글 정리(L.readCleanSend) -> 세션 검사(L.readCanSend: Claude 가 앞에 있고(포그라운드 이름 허용 목록) 훅의 원래 기록이 idle 이고 그 시각에 assistant 줄이 있고 그 뒤 터미널 입력이 없고 백그라운드 작업이 없고 출력이 조용하고 입력줄이 비어 있을 때만) -> 500ms 빈도 제한 -> 쓰기.
// 원칙: "방금 답변이 정상으로 끝났고 그 뒤로 터미널에 아무 입력도 없었다"가 확인될 때만 보낸다. 애매하면 거부한다(사용자는 터미널에 직접 치면 된다). 거부 이유: nosession·notclaude·waiting·busy·first·failed·touched·settling·draft
// 시각은 모두 밀리초다: 상태 기록의 atMs(훅의 초 단위 at 을 파일 mtime 으로 다듬은 값), 대화 기록의 at(초)은 L.talkLast 가 밀리초로 바꾼다, w.ptyInAt·w.ptyStartAt 은 Date.now()
// 쓰기는 RC_COMMAND 와 같은 모양(붙여넣기 시작·끝 표시 + \r 을 한 번에)이고, 입력 집계·초안 추적은 pty:write 와 같다(사용자가 쓴 프롬프트이므로 typedN 을 올린다)
const READ_SEND_GAP_MS = 500;
// 보내도 되는지 가리는 입력(L.readCanSend 의 c). 화면에 그리는 상태(derivedState)와 같은 값을 쓴다. 훅이 도는 곳: 저장소 루트(프로젝트 설정)와 래퍼가 훅을 붙인 세션(표지)
// 대화 기록 파일의 마지막 줄 { role, at(밀리초) } | null. 끝 2MB 만 동기로 읽고(기록 한 줄은 글 200000자까지라 2MB 를 넘지 않는다)(마지막 줄 하나만 필요하다) 파일의 mtime·크기가 같으면 캐시를 쓴다(sr 이 1초마다 불린다).
// 줄 해석·단위 변환(초 -> 밀리초)은 L.talkLast. 파일이 없거나 일반 파일이 아니거나 읽지 못하면 null(= 거부 쪽)
const TALK_TAIL_BYTES = 1 << 21;
const talkTailCache = new Map(); // 작업 공간 id -> { sid, mtime, size, last, pv(L.talkPreview 의 결과 | null) }
function talkLastOf(w) { const e = talkTailOf(w, false); return e ? e.last : null; } // 보내기 판정의 입력: 이전과 같은 값
function talkCompactOf(w) { const e = talkTailOf(w, false); return e && Number.isFinite(e.compactAt) ? e.compactAt : NaN; } // 대화 기록이 압축 표시로 끝나면 그 시각(이어 지시 tellAfterCompact)
// @MX:ANCHOR [shell-ws-row-talk] 작업 공간 목록 줄의 마지막 말과 시각을 만든다
// @MX:SPEC docs/specs/app-shell.md
// 작업 공간 목록 줄의 값: { preview: { role, text } | null, lastAt(밀리초) | null }. 끄기 설정(profile.wsPreview)이 꺼져 있으면 main 이 preview 를 비운다(시각은 남는다)
function talkViewOf(w) {
  const e = talkTailOf(w, true);
  const pv = e && e.pv && L.wsPreviewOn(S.profile) ? { role: e.pv.role, text: e.pv.text } : null;
  return { preview: pv, lastAt: e && e.last ? e.last.at : null };
}
// 앱 안 알림의 두 줄(화면 블록 제목·첫 문장, notices R3). 파일이 바뀔 때 한 번만 계산한다
function noticeLinesOf(w) {
  const e = talkTailOf(w, true);
  if (!e || !e.buf) return null;
  if (e.nl === undefined) e.nl = L.noticeTurnLines(e.buf);
  return e.nl;
}
// 폰 푸시 본문(mobile R33)
function noticeSayOf(w) { const e = talkTailOf(w, true); return e && e.buf ? L.noticeTurnSay(e.buf) : null; }
// 알림 종류(notices R13): 답을 시작한 사용자 기록 { by, at }
function noticeOpenerOf(w) {
  const e = talkTailOf(w, true);
  if (!e || !e.buf) return null;
  if (e.op === undefined) e.op = L.noticeTurnOpener(e.buf);
  return e.op;
}
function talkTailOf(w, peek) {
  const sid = ST.talkSid(w, peek); const file = talkFileOf(sid, w.space);
  if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return null;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size < 1 || ls.size > L.TALK_FILE_MAX) return null;
    const c = talkTailCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return c;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size < 1 || st.size > L.TALK_FILE_MAX) return null;
    const len = Math.min(st.size, TALK_TAIL_BYTES); const buf = Buffer.alloc(len);
    const got = fs.readSync(fd, buf, 0, len, st.size - len);
    const last = got === len ? L.talkLastTwo(L.talkDropMarks(buf.toString('utf8')), len === st.size) : null; // 마지막 두 줄(앞 줄이 읽은 범위 밖이면 prev 는 null)
    const ent = { sid, mtime: st.mtimeMs, size: st.size, last, compactAt: got === len ? L.talkCompactAt(buf.toString('utf8'), len === st.size) : NaN, pv: got === len ? L.talkPreview(buf.toString('utf8')) : null, buf: got === len ? buf.toString('utf8') : null }; // 미리 보기는 파일이 바뀔 때 한 번만 계산한다
    talkTailCache.set(w.id, ent);
    return ent;
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
function readCtxOf(w, now) {
  const cx = readCtxBase(w, now);
  const sl = ST.sessLive(w);
  return sl ? L.sessCtx(cx, sl, { startAt: w.ptyStartAt, sessInN: w.sessInN, now }) : cx; // 표지가 없거나 살아 있지 않으면 cx 그대로(같은 객체)
}
function readCtxBase(w, now) {
  const state = ST.wsState(w); const rec = ST.readAgentState(w);
  const last = talkLastOf(w);
  return {
    rawState: rec ? (rec.state === 'waiting' && L.escInterrupted(rec, w.escAt, now) ? 'busy' : rec.state) : null, recAt: rec ? rec.atMs : NaN, talkRole: last ? last.role : null, talkAt: last ? last.at : NaN, compactAt: talkCompactOf(w), talkUserAt: last && last.role === 'assistant' && last.prevRole === 'user' && Number.isFinite(last.prevAt) ? last.prevAt : null, inAt: Number.isFinite(w.ptyInAt) ? w.ptyInAt : NaN, startAt: Number.isFinite(w.ptyStartAt) ? w.ptyStartAt : NaN, // 새 규칙의 입력: 원래 기록(낮추지 않은 값)·시각(밀리초)·마지막 대화 줄·마지막 pty 입력·pty 시작
    hasTerm: !!w.term, cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: WS.claudeFound() }),
    procName: OPEN.termProc(w), knownName: w.claudeProc || '', hooked: !!ROOT && (w.isRoot === true || ST.sessionHooked(w)), ux: WS.derivedState(w, state),
    bg: L.bgCount(rec, state, now, SUBS_TTL_MS), bracketed: w.bracketed === true, quietMs: now - (w.lastOutputAt || 0), dirty: w.draft === true || (!!w.stashHeld && w.stashHeld === w.term), // 앱이 맡아 둔 글은 사용자가 Enter 를 쳐도 입력줄로 되돌아온다(child R28a)
    inN: Number.isSafeInteger(w.ptyInN) ? w.ptyInN : 0, launchInN: Number.isSafeInteger(w.launchInN) ? w.launchInN : 0,
    launchInAt: Number.isFinite(w.launchInAt) ? w.launchInAt : 0, claudeUpAt: Number.isFinite(w.claudeUpAt) ? w.claudeUpAt : 0, claudeUp: w.claudeUp === true, now }; // 뒤 셋은 첫 메시지 길(L.readCanSendFirst)만 쓴다
}
// 첫 메시지 길의 화면 읽기: 렌더러에 그 작업 공간 xterm 의 보이는 화면을 요청한다(nonce 가 맞는 답만 받는다). 300ms 안에 답이 없으면 null. 판정은 main 이 L.promptBoxCheck 로 한다
function readSnapOf(w) { return TUI.snapshot(w); } // 요청·답 처리는 session-tui.js(R9)
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// 첫 메시지(훅 기록이 아직 없는 세션)를 입력창으로 보낸다. 붙여넣기만 쓰고 화면에서 글이 상자 안에 보이는 것을 확인한 뒤에야 Enter 를 보낸다.
// 반환: { ok:true } | { ok:false, reason }. 이유 first-screen(화면 사전 확인 실패: 아무것도 쓰지 않았다), first-unsent(글은 넣었지만 Enter 는 보내지 않았다), 그 밖에는 L.readCanSendFirst 의 이유
function firstReasonOf(r) { return r && r.ok === false && r.reason === 'touched' ? { ok: false, reason: 'first-touched' } : r; } // 첫 메시지 길의 touched 는 "마지막 답변 뒤"가 아니라 "claude 를 띄운 뒤" 입력이 있었다는 뜻이다: 이름을 따로 준다
// ---- 넣은 글을 끝까지 보내기(R56) ----
// 글을 입력줄에 넣었는데 Enter 를 바로 누르지 못한 모든 길이 여기로 온다. 누를 수 있을 때까지 화면을 되풀이해 읽고, 넣은 글이 상자에 보이는 화면을 받은 같은 틱에서 Enter 를 한 번 쓴다.
// o = { term, inN(글을 넣은 직후의 입력 횟수), text(실패하면 입력창에 돌려줄 글), match(sn) -> { ok, why }, loose(다르게 그려져도 다른 입력이 없었으면 보낸다), done(sn)(Enter 뒤의 기록), reason }
// 반환: { ok:true[, queued:true] } | { ok:false, reason }. READ_FINISH_INLINE_MS 안에 끝나지 않으면 { ok:true, later:true } 를 먼저 돌려주고 뒤에서 이어 간다(w.sendPend). 끝나면 렌더러에 read:send-late 로 알린다.
// 이어 가는 동안 readFirstBusy 를 잡고 있어 다른 글·지시가 끼어들지 않는다. 다른 작업 공간을 보고 있어도 이어 간다(글은 이미 그 세션의 입력줄에 있다)
function readFinish(w, o) {
  let late = false; const p = finishLoop(w, o).catch(() => ({ ok: false, reason: o.reason })); w.sendPend = p;
  p.then((r) => {
    if (w.sendPend === p) w.sendPend = null;
    if (!r.ok) w.staleRecAt = 0;
    if (!late) return; // 부른 쪽이 답을 받는다(readFirstBusy 도 그쪽이 푼다)
    w.readFirstBusy = false; if (!r.ok) screenFailLog(o.reason, 'late-' + r.why, null, w.space);
    try { if (S.win && !S.win.isDestroyed()) S.win.webContents.send('read:send-late', w.id, r.ok ? { ok: true, queued: r.queued === true } : { ok: false, text: o.text }); } catch { /* 창이 없다 */ }
  });
  return Promise.race([p, sleepMs(w.sendPhone === true ? L.READ_FINISH_PHONE_MS : L.READ_FINISH_INLINE_MS).then(() => { late = true; return { ok: true, later: true }; })]);
}
async function finishLoop(w, o) {
  const term = o.term;
  const since = w.readSendAt || 0; let inN = o.inN; let sig = null; let last; let asked = false; let lastAt = Date.now(); let freeAt = Date.now(); // asked: 앞 화면이 확인 창이었다
  for (;;) {
    await sleepMs(L.READ_BUSY_POLL_MS);
    const same = !!term && w.term === term; const rq = Date.now();
    const sn = same && !S.closing && !S.quitAsking && !S.restarting ? await readSnapOf(w) : null;
    // 아래에는 기다리는 곳이 없다: 화면을 받은 같은 틱에서 판정하고 곧바로 쓴다
    const n = Date.now(); const txt = sn ? L.promptBoxText(sn) : null;
    if (asked && last === null) inN = w.ptyInN; // 입력 상자가 없는 확인 창에 넣은 답이다: 우리 글이 든 상자는 건드리지 않았다
    const moved = w.ptyInN !== inN;
    if (txt !== last) { last = txt; lastAt = n; }
    const m = sn ? o.match(sn) : { ok: false }; if (m.ok && !moved) sig = txt;
    const mine = m.ok && (!moved || m.why === 'same' || txt === sig); // 그 뒤 다른 입력(확인 창의 답 등)이 있었으면 상자의 글이 그대로일 때만 우리 글로 본다
    const box = txt === null ? 'none' : txt === '' ? 'empty' : mine ? 'mine' : o.loose && !moved ? 'filled' : 'other';
    const v = L.finishSendVerdict({ sameTerm: same && w.term === term, ctx: readCtxBusy(w, n), box, stableMs: n - lastAt, fresh: n - rq <= READ_BUSY_SNAP_MS, freeMs: n - freeAt, typedMs: moved ? n - w.ptyInAt : Infinity, idleOnly: o.slash === true });
    asked = v.hold === true;
    if (v.act === 'wait') { if (v.hold) freeAt = n; continue; }
    if (v.act === 'stop') {
      if (v.why === 'gone' && moved && finishedElsewhere(w, sn, o.text, since)) return { ok: true }; // 사용자가 그 사이 「세션 화면」 카드에서 Enter 를 눌렀다: 또 보내지 않는다
      return { ok: false, reason: o.reason, why: v.why };
    }
    const queued = readCtxOf(w, n).ux === 'busy';
    try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: o.reason, why: 'write' }; }
    o.done(sn); return queued ? { ok: true, queued: true, now: false } : { ok: true };
  }
}
function finishedElsewhere(w, sn, text, since) { // 상자가 빈 까닭이 「보내짐」인가: 대기열 줄이 보이거나 대화 기록의 마지막 질문이 이 글이다
  if (sn && L.queueKeyShown(sn.lines)) return true;
  const last = talkLastOf(w); if (last && last.role === 'assistant' && last.prevRole === 'user' && last.prevAt >= since - 1000) return true; // 그 사이 새 질문에 답까지 끝났다(기록 시각은 초 단위)
  if (text === '' && last && last.role === 'user' && last.at >= since - 1000) return true; // 이미지만 보낸 글
  const nows = (x) => String(x || '').normalize('NFC').replace(/\s+/g, ''); const a = nows(talkLastUserTextOf(w)); const b = nows(text).slice(0, 200);
  return b !== '' && a.includes(b);
}
const inView = (w) => w.id === S.activeId || w.sendGo === true;
const freeFirst = (w) => { w.readFirstBusy = !!w.sendPend; }; // 뒤에서 이어 보내는 중이면 계속 잡고 있는다
async function readSendFirst(w, text) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => inView(w) && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const p0 = firstReasonOf(L.readCanSendFirst(readCtxOf(w, Date.now())));
    if (!p0.ok) return p0;
    const snap = await readSnapOf(w);
    const pbf = L.promptBoxCheck(snap); if (!pbf.ok) { screenFailLog('first-screen', pbf.why, snap, w.space); return { ok: false, reason: 'first-screen' }; } // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = firstReasonOf(L.readCanSendFirst(readCtxOf(w, Date.now()))); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (!p1.ok) return p1;
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    try { TUI.write(w, paste, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1;
    const data = paste + '\r';
    const done = () => {
      ST.bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
    };
    const finish = () => readFinish(w, { term, inN: w.firstPasteInN, text, match: (sn) => L.promptBoxCheck(sn, text), loose: true, done, reason: 'first-unsent' }); // 넣은 글은 끝까지 보낸다(R56)
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now(); // 화면을 요청하기 직전 시각: 그 뒤에 출력이 있었다면 화면이 낡았을 수 있다
      const boxOk = live ? L.promptBoxCheck(await readSnapOf(w), text).ok : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: readCtxOf(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return await finish();
      if (!(w.lastOutputAt < snapAt)) return await finish(); // Enter 직전에 한 번 더: 그 화면을 요청한 뒤로 출력이 없어야 한다
      try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: 'first-unsent' }; }
      done();
      return { ok: true };
    }
  } finally { freeFirst(w); }
}
// ---- 작업 중 보내기(Claude Code 의 대기열에 넣기)와 지금 보내기 ----
// 가장 중요한 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다. 확신이 없으면 보내지 않는다(Enter 가 들어가면 기본 선택지가 눌린다).
// 순서: 판정(L.readCanSendBusy) -> 화면 사전 확인(상자가 비고 커서가 입력줄) -> 쓰기 직전 재판정 -> 글만 붙여넣기 -> 화면을 되풀이해 읽다가
// 넷(같은 작업 공간·pty, 글이 상자 안, 판정 유지, 다른 입력 없음)이 참인 화면을 받은 같은 틱에서 곧바로 \r. 시간이 다 되면 Enter 없이 busy-unsent.
// 지금 보내기(opts.now)는 대기열에 넣은 뒤 같은 방식으로 화면(상자 비어 있음 + 안내 글에 ctrl+x ctrl+s)을 확인하고 같은 틱에서 Ctrl+X Ctrl+S 를 쓴다.
// 남는 위험: 화면을 확인한 직후부터 Enter 가 닿기 전의 짧은 틈에 확인 창이 뜨면 그 창에 Enter 가 들어갈 수 있다. 짝 없는 pre 3초 규칙과 같은 틱 쓰기가 이 틈을 줄인다
// 활동 기록(.act.jsonl)에서 짝 없는 pre 의 가장 새 것의 나이(밀리초). 동기로 읽는다(화면을 받은 같은 틱에서 쓰려면 await 가 없어야 한다). 못 읽으면 NaN
function actOpenAgeOf(w, now) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return NaN;
  const file = actFileOf(ST.talkSid(w), w.space); if (!file) return NaN;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size > L.ACT_FILE_MAX) return NaN;
    if (path.dirname(fs.realpathSync(file)) !== fs.realpathSync(STATE_DIR(w.space))) return NaN;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd); if (!st.isFile() || st.size > L.ACT_FILE_MAX) return NaN;
    return L.actOpenPreAge(L.actParse(fs.readFileSync(fd, 'utf8')).items, now);
  } catch { return NaN; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
// R27: 활동 기록(.act.jsonl)의 항목과 캐시 key(mtime·크기). 동기로 읽는다. 못 읽으면 빈 목록
function actItemsOf(w) {
  const none = { key: '-', items: [] };
  const file = actFileOf(ST.talkSid(w), w.space); if (!file) return none;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size > L.ACT_FILE_MAX) return none;
    if (path.dirname(fs.realpathSync(file)) !== fs.realpathSync(STATE_DIR(w.space))) return none;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd); if (!st.isFile() || st.size > L.ACT_FILE_MAX) return none;
    return { key: st.mtimeMs + '/' + st.size, items: L.actParse(fs.readFileSync(fd, 'utf8'), { main: true }).items };
  } catch { return none; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
function readCtxBusy(w, now) {
  const s = ST.sessView(w, now);
  return L.busyUpCtx({ ...readCtxOf(w, now), openPreAge: actOpenAgeOf(w, now), precompact: !!s && s.source === 'precompact' }); // claudeUp 은 보지 않는다(L.busyUpCtx 의 설명)
}
const BUSY_PASS = new Set(['nosession', 'notclaude', 'waiting', 'draft', 'busy-tool', 'busy-short']);
const busyReasonOf = (r) => ({ ok: false, reason: BUSY_PASS.has(r.reason) ? r.reason : 'busy' }); // 그 밖의 이유(작업 중이 아님·낡은 기록·활동 기록 없음 등)는 모두 busy
const READ_BUSY_SNAP_MS = 60;
async function readSendBusy(w, text, opts) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'busy' };
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const tell = !!(opts && opts.tell === true); // 이어 지시 끼워넣기(child R36): 보이지 않는 하위 세션에 넣는다. 지금 보는 작업 공간이 아니어도 된다
  const wsOk = tell ? () => !S.picking && !S.closing && !S.quitAsking && !S.restarting && w.done !== true : () => inView(w) && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  const wantNow = !tell && !!(opts && opts.now === true);
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const pre = { afterPaste: true }; // 쓰던 글은 맡아 두고 넣는다(child R28a, reading-view R56): 쓰던 글 추측으로 막지 않고 화면에서 본다
    const p0 = L.readCanSendBusy(readCtxBusy(w, Date.now()), pre);
    if (!p0.ok) return busyReasonOf(p0);
    const inN0 = w.ptyInN; let snap = await readSnapOf(w); let stashN = -1;
    const adopt = tell && !!snap && tellLeftIn(w, term, text, snap);
    if (!adopt && snap && L.stopScreenState(snap).box === 'filled') {
      const st = await tellStash(w, term, snap, inN0, wsOk, () => L.readCanSendBusy(readCtxBusy(w, Date.now()), pre));
      if (!st.snap) return st.reason === 'left' ? { ok: false, reason: tell ? 'busy-unsent' : 'busy-screen' } : st.reason === 'screen' ? { ok: false, reason: 'busy-screen' } : busyReasonOf(st);
      snap = st.snap; stashN = w.ptyInN;
    }
    if (!adopt && L.busyTextRisky(text)) { // 아주 짧은 글·숫자는 확인 창의 답으로 읽힐 수 있다: 빈 입력 상자가 잠시 뒤에도 그대로인지 한 번 더 본다
      const n1 = w.ptyInN; const ok1 = L.promptBoxCheck(snap).ok; await sleepMs(300); snap = ok1 && w.term === term && w.ptyInN === n1 ? await readSnapOf(w) : null;
    }
    if (!adopt && !L.promptBoxCheck(snap).ok) { if (stashN >= 0) await tellUnstash(w, term, stashN); return { ok: false, reason: 'busy-screen' }; } // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    if (!adopt && !L.stashShown(snap)) w.stashHeld = null;
    const p1 = L.readCanSendBusy(readCtxBusy(w, Date.now()), pre); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (!p1.ok) { if (stashN >= 0) await tellUnstash(w, term, stashN); return busyReasonOf(p1); }
    if (!adopt && stashN < 0 && w.ptyInN !== inN0) return { ok: false, reason: 'draft' }; // 화면을 읽는 사이 사용자가 쳤다
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    if (!adopt) {
      try { TUI.write(w, paste, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
      w.typedN = (w.typedN || 0) + 1;
    }
    if (tell) w.tellLeft = { term, text, inN: w.ptyInN, at: adopt ? w.tellLeft.at : pasteAt };
    w.draft = L.draftStep(w.draft, paste); w.readSendAt = pasteAt; // 붙여넣기는 초안이 있는 것으로 센다
    const pasteInN = w.ptyInN; let back = false; // back: 맡아 둔 글이 있어 보낸 뒤 입력줄로 되돌아온다
    const done = (sn) => {
      back = !!w.stashHeld || L.stashShown(sn); w.stashHeld = null; if (tell) w.tellLeft = null;
      if (!tell) ST.bumpReadStat('sent');
      if (L.shouldDropPrev({ data: paste + '\r', typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); }
      w.draft = L.draftStep(w.draft, paste + '\r') || back;
    };
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_BUSY_POLL_MS);
      const live = w.term === term && wsOk();
      const rq = Date.now();
      let sn = live ? await readSnapOf(w) : null;
      if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다: 버리고 다시 읽는다
      // 아래에는 기다리는 곳이 하나도 없다: 화면을 받은 같은 틱에서 판정하고 곧바로 쓴다
      const n = Date.now();
      const boxOk = live && sn ? L.promptBoxCheck(sn, text).ok : false;
      const v = L.busySendVerdict({ elapsedMs: n - t0, boxOk, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, pasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') {
        if (tell) return { ok: false, reason: 'busy-unsent' }; // 이어 지시는 children.js 가 다음 번에 마저 보낸다(tellKeepLeft)
        const r = await readFinish(w, { term, inN: pasteInN, text, match: (x) => L.promptBoxCheck(x, text), loose: true, done, reason: 'busy-unsent' }); // 도구가 막 시작됐거나 턴이 막 끝났다: 넣은 글은 끝까지 보낸다(R56)
        if (!(r.ok && r.queued)) return r;
        break;
      }
      try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: 'busy-unsent' }; }
      done(sn);
      break;
    }
    const queuedInN = w.ptyInN;
    if (!wantNow) return { ok: true, queued: true, now: false };
    const t1 = Date.now();
    for (;;) {
      await sleepMs(L.READ_BUSY_POLL_MS);
      const live = w.term === term && wsOk();
      const rq = Date.now();
      let sn = live ? await readSnapOf(w) : null;
      if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다: 버리고 다시 읽는다
      // 아래에도 기다리는 곳이 없다
      const n = Date.now();
      const boxOk = live && sn ? L.promptBoxCheck(sn).ok : false;
      const keyShown = live && sn ? L.queueKeyShown(sn.lines) : false;
      const v = L.nowSendVerdict({ elapsedMs: n - t1, boxOk, keyShown, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, queuedInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: true, queued: true, now: false }; // 글은 대기열에 있다. 키는 쓰지 않았다
      try { TUI.write(w, L.READ_NOW_KEY, 'read', term); } catch { return { ok: true, queued: true, now: false }; }
      return { ok: true, queued: true, now: true };
    }
  } finally { freeFirst(w); }
}
// 이미 대기열에 있는 글을 지금 보낸다(R49): 새 글은 쓰지 않는다. 화면(입력 상자 비어 있음 + 대기열 줄의 ctrl+x ctrl+s 안내)을 받은 같은 틱에서 Ctrl+X Ctrl+S 만 쓴다
// 이유: gone(대기열이 없다·작업이 끝났다), waiting(확인 창), box(터미널 입력줄에 쓰다 만 글), unsure, invalid, rate, nosession. 확신이 없으면 아무것도 쓰지 않는다
async function readSendQueuedNow(w) {
  if (FAKE_READ_SEND) return { ok: true };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'gone' };
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  const term = w.term;
  if (!term) return { ok: false, reason: 'nosession' };
  if (!wsOk()) return { ok: false, reason: 'invalid' };
  w.readFirstBusy = true;
  try {
    const t0 = Date.now();
    for (;;) {
      const live = w.term === term && wsOk();
      const rq = Date.now();
      let sn = live ? await readSnapOf(w) : null;
      if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다
      // 아래에는 기다리는 곳이 없다: 화면을 받은 같은 틱에서 판정하고 곧바로 쓴다
      const n = Date.now();
      const boxOk = live && sn ? L.promptBoxCheck(sn).ok : false;
      const keyShown = live && sn ? L.queueKeyShown(sn.lines) : false;
      const v = L.queuedNowVerdict({ elapsedMs: n - t0, boxOk, keyShown, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term });
      if (v.act === 'stop') return { ok: false, reason: v.why };
      if (v.act === 'send') {
        try { TUI.write(w, L.READ_NOW_KEY, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
        w.readSendAt = n;
        return { ok: true };
      }
      await sleepMs(L.READ_BUSY_POLL_MS);
    }
  } finally { w.readFirstBusy = false; }
}
ipcMain.handle('read:send-queued', async (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  return readSendQueuedNow(w);
});
// 슬래시 명령을 화면을 확인하며 보낸다(readSendFirst 와 같은 순서: 화면 사전 확인 -> 글만 붙여넣기 -> 화면 사후 확인 -> Enter 직전 확인 -> Enter). readSendFirst 는 답변 직후 상태에서 진입 판정(readCanSendFirst)을 넘지 못하므로 따로 둔다.
// gate(ctx) -> { ok } | { ok:false, reason }: 진입 판정과 쓰기 직전 재판정(답변 직후는 L.readCanSend, 훅 기록이 없는 세션은 L.readCanSendFirst). 이유 slash-nosession(공통 조건 불통과), slash-screen(아무것도 쓰지 않았다), slash-unsent(넣었으나 Enter 는 보내지 않았다)
// opts.plain: 슬래시 명령이 아닌 보통 글(사후 확인은 L.promptBoxCheck, 이유는 force-screen·force-unsent). opts.clear: 읽기 화면 우선 보내기. 입력줄 상자에 글이 남아 있으면 Ctrl+C 한 번으로 지우고, 상자가 빈 것을 화면에서 확인한 뒤에 이어 간다
// @MX:WARN opts.clear 의 Ctrl+C 는 화면에서 입력줄 상자에 글이 있고 `esc to interrupt` 가 없는 것을 본 같은 틱에서만 쓴다
// @MX:REASON 상자가 빈 화면의 Ctrl+C 는 종료 안내를 띄우고, 작업 중의 Ctrl+C 는 턴을 멈춘다
// 끊긴 줄 알았던 턴이 다시 돌면(`esc to interrupt`) 옛 기록을 쉬는 중으로 보던 것(staleRecAt)을 푼다
function backToWork(w, sn) { const s = sn ? L.stopScreenState(sn) : null; if (!s || !s.key) return false; w.staleRecAt = 0; return true; }
// ---- 이어 지시(child R28a): 입력줄에 쓰던 글을 맡아 두고 넣기 ----
// 쓰던 글이 든 화면(snap)을 받은 같은 틱에서 Ctrl+S 를 한 번 쓴다. 상자가 비고 「draft stashed」 표시가 보이고 gate 가 통과하면 { snap }, 아니면 { reason }.
// 맡아 두는 자리는 하나다: 이미 맡아 둔 글이 있으면 쓰지 않는다. 키가 듣지 않는 pty(옛 판·키 설정 바꿈)는 w.stashBad 에 적어 다시 쓰지 않는다
// @MX:WARN Ctrl+S 는 상자에 글이 있고 `draft stashed` 표시가 없는 것을 본 같은 틱에서만 쓴다
// @MX:REASON 빈 상자의 Ctrl+S 는 맡아 둔 글을 되돌리고, 맡아 둔 글이 있을 때 또 맡기면 사용자의 앞 글이 사라진다
const TELL_STASH_KEY = '\x13';
async function tellStash(w, term, snap, inN, wsOk, gate) {
  if (tellLeftHere(w, term)) return { reason: 'left' }; // 상자의 글은 앱이 넣다 만 지시다: 맡아 두고 또 넣으면 두 벌이 된다
  const s = L.stopScreenState(snap);
  if (s.box !== 'filled') return { reason: 'screen' };
  if (s.key) return { reason: 'busy' };
  if (L.stashShown(snap) || w.stashBad === term) return { reason: 'draft' };
  if (w.term !== term || !wsOk() || w.ptyInN !== inN) return { reason: 'draft' };
  const g0 = gate(); if (!g0.ok) return { reason: g0.reason }; // 화면을 읽는 사이 확인 창이 떴으면 쓰지 않는다
  try { TUI.write(w, TELL_STASH_KEY, 'read', term); } catch { return { reason: 'nosession' }; }
  w.stashHeld = term; const n = w.ptyInN; const t0 = Date.now(); let last = null; let why = 'draft';
  for (;;) {
    await sleepMs(L.READ_FIRST_POLL_MS);
    if (w.term !== term || !wsOk() || w.ptyInN !== n) return { reason: 'draft' }; // 그 사이 다른 입력: 더 쓰지 않는다
    const sn = await readSnapOf(w);
    if (w.term !== term || !wsOk() || w.ptyInN !== n) return { reason: 'draft' };
    if (sn) last = sn;
    if (sn && L.promptBoxCheck(sn).ok && L.stashShown(sn)) { const g = gate(); if (g.ok) return { snap: sn }; why = g.reason; if (why !== 'settling') break; }
    if (Date.now() - t0 >= L.READ_FIRST_WAIT_MS) break;
  }
  if (last && L.stopScreenState(last).box === 'filled') { w.stashBad = term; w.stashHeld = null; w.draft = L.draftStep(w.draft, TELL_STASH_KEY); } // 키가 듣지 않았다: 쓰던 글은 그대로 있다
  else await tellUnstash(w, term, n);
  return { reason: why };
}
// 맡아 둔 글을 되돌린다: 맡은 뒤 다른 입력이 없고, 상자가 비고 표시가 보이는 화면을 받은 같은 틱에서만 Ctrl+S 를 쓴다
async function tellUnstash(w, term, inN) {
  const sn = w.term === term ? await readSnapOf(w) : null;
  if (!sn || w.term !== term || w.ptyInN !== inN || !L.promptBoxCheck(sn).ok || !L.stashShown(sn)) return;
  try { TUI.write(w, TELL_STASH_KEY, 'read', term); w.stashHeld = null; w.draft = L.draftStep(w.draft, TELL_STASH_KEY); } catch { /* 맡아 둔 채로 남는다: 다음 글을 보내면 되돌아온다 */ }
}
// 앞 번에 넣고 Enter 를 못 보낸 바로 그 지시가 입력줄에 그대로 있는가(그 뒤 다른 입력이 없고 화면의 글이 같다)
function tellLeftHere(w, term) { const k = w.tellLeft; return !!k && k.term === term && k.inN === w.ptyInN; }
function tellLeftIn(w, term, text, snap) { return tellLeftHere(w, term) && w.tellLeft.text === text && L.promptBoxCheck(snap, text).ok; }
async function readSendChecked(w, text, gate, opts) {
  const plain = !!(opts && opts.plain === true); const clear = !!(opts && opts.clear === true);
  const screen = !!(opts && opts.screen === true); // 화면 확인 길(R34): 공통 조건에서 claudeUp 과 백그라운드 작업 수를 보지 않는다(L.readScreenBase 의 설명)
  const tell = !!(opts && opts.tell === true); // 하위 세션 이어 지시(children.js tellScreen): 활성 작업 공간이 아니어도 보낸다. 읽기 화면 통계에 세지 않는다
  const upOk = !!(opts && opts.upOk === true); // 답변 직후 판정(L.readCanSend)이 통과한 슬래시 명령: 이 pty 가 뜬 뒤의 Stop 기록과 답변 줄이 claude 가 떠 있었다는 근거다(R26 과 같은 까닭). 시작 때 되살린 작업 공간은 claudeUp 이 늘 거짓이다
  const baseOf = screen ? L.readScreenBase : clear || upOk ? L.readForceBase : L.readFirstBase; // 우선 보내기는 claudeUp 을 보지 않는다(L.readForceBase 의 설명)
  const reasonBase = plain ? 'nosession' : 'slash-nosession'; const reasonScreen = plain ? 'force-screen' : 'slash-screen'; const reasonUnsent = plain ? 'force-unsent' : 'slash-unsent';
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true; let sent = false;
  const wsOk = () => (tell || inView(w)) && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const c0 = readCtxOf(w, Date.now());
    const p0 = gate(c0); if (!p0.ok) return p0;
    if (baseOf(c0)) return { ok: false, reason: reasonBase };
    const inN0 = w.ptyInN; let cleared = false; // 화면을 읽는 동안 터미널에 다른 입력이 들어오면 그 화면은 낡았다: 입력 횟수로 알아챈다
    let snap = await readSnapOf(w);
    if (w.ptyInN !== inN0) return { ok: false, reason: reasonScreen }; // 아무것도 쓰지 않았다
    const s0 = (clear || screen) && snap ? L.stopScreenState(snap) : null; // 화면 확인 길은 지우지 않을 때(맡아 둔 명령)도 `esc to interrupt` 를 본다
    if (s0 && s0.key) return { ok: false, reason: 'busy' }; // `esc to interrupt` 가 보인다: 작업 중일 수 있다. 아무것도 쓰지 않았다
    if (clear && s0 && s0.box === 'filled') { // 터미널 입력줄에 쓰던 글이 있다: 읽기 화면의 글이 우선이므로 지운다. 이 블록에서 화면을 읽은 뒤 쓰기까지 기다리는 곳이 없다
      if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
      const cc = readCtxOf(w, Date.now()); // 입력 횟수는 위에서 화면을 받은 직후에 확인했고, 그 뒤로 기다리는 곳이 없다
      const pc = gate(cc); if (!pc.ok) return pc;
      if (baseOf(cc)) return { ok: false, reason: reasonBase };
      try { TUI.write(w, L.READ_STOP_CLEAR, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
      w.draft = L.draftStep(w.draft, L.READ_STOP_CLEAR);
      const clearInN = w.ptyInN; const tc = Date.now(); snap = null; cleared = true;
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' }; // 지운 뒤 다른 입력이 있었다: 더 쓰지 않는다
        const sn = await readSnapOf(w);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' }; // 화면을 받는 동안 들어온 입력도 본다
        if (sn && L.promptBoxCheck(sn).ok) { const g = gate(readCtxOf(w, Date.now())); if (g.ok) { snap = sn; break; } if (g.reason !== 'settling') return { ok: false, reason: 'force-cleared' }; } // 지우면 화면이 다시 그려진다: 출력이 조용해질 때까지(settling) 기다린다. 다른 거부는 기다리지 않는다
        if (Date.now() - tc >= L.READ_FIRST_WAIT_MS) return { ok: false, reason: 'force-cleared' };
      }
    }
    let stashN = -1; // 이어 지시: 쓰던 글을 맡아 둔 직후의 입력 횟수(-1 이면 맡아 두지 않았다). 넣기 전에 그만두면 되돌린다
    const failPre = async (r) => { if (stashN >= 0) await tellUnstash(w, term, stashN); return cleared ? { ok: false, reason: 'force-cleared' } : r; }; // 지운 뒤의 거부는 지웠다는 사실을 알린다(Ctrl+C 한 번만 썼다)
    const adopt = tell && !!snap && tellLeftIn(w, term, text, snap);
    if (tell && !adopt && snap && L.stopScreenState(snap).box === 'filled') {
      const st = await tellStash(w, term, snap, inN0, wsOk, () => { const cx = readCtxOf(w, Date.now()); return baseOf(cx) ? { ok: false, reason: reasonBase } : gate(cx); });
      if (!st.snap) return { ok: false, reason: st.reason === 'screen' ? reasonScreen : st.reason === 'left' ? reasonUnsent : st.reason };
      snap = st.snap; stashN = w.ptyInN;
      if (L.stopScreenState(snap).key) { await tellUnstash(w, term, stashN); return { ok: false, reason: 'busy' }; } // 글이 있으면 `esc to interrupt` 가 가려진다: 비운 뒤에 다시 본다
    }
    const pbv = L.promptBoxCheck(snap); if (!pbv.ok && !adopt) { screenFailLog(reasonScreen, pbv.why, snap, w.space); return await failPre({ ok: false, reason: reasonScreen }); } // 아무것도 쓰지 않았다
    if (pbv.ok && !L.stashShown(snap)) w.stashHeld = null; // 빈 상자에 맡아 둔 표시도 없다
    if (w.term !== term || !wsOk()) return await failPre({ ok: false, reason: 'invalid' });
    const c1 = readCtxOf(w, Date.now());
    const p1 = gate(c1); if (!p1.ok) return await failPre(p1); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (baseOf(c1)) return await failPre({ ok: false, reason: reasonBase });
    const paste = plain ? '\x1b[200~' + text + '\x1b[201~' : L.slashPaste(text); // 슬래시 명령은 첫 줄을 따로 넣는다(R8)
    const pasteAt = adopt ? w.tellLeft.at : Date.now();
    if (!adopt) {
      try { TUI.write(w, paste, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
      w.typedN = (w.typedN || 0) + 1;
    }
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = Date.now();
    if (tell) w.tellLeft = { term, text, inN: w.ptyInN, at: pasteAt }; // Enter 를 보내면 지운다. 남으면 다음 번에 마저 보낸다
    const done = (sn) => {
      const data = paste + '\r';
      if (!tell) ST.bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); }
      const back = !!w.stashHeld || (tell && L.stashShown(sn)); w.stashHeld = null; // 맡아 둔 글이 입력줄로 되돌아온다
      w.draft = L.draftStep(w.draft, data) || back; sent = true;
      if (tell) w.tellLeft = null;
    };
    const unsent = async () => (tell || (opts && opts.auto === true) ? { ok: false, reason: reasonUnsent } : readFinish(w, { term, inN: w.firstPasteInN, text, match: (x) => (plain ? L.promptBoxCheck(x, text) : L.promptBoxSlash(x, text)), loose: plain, slash: !plain, done, reason: reasonUnsent })); // 넣은 글은 끝까지 보낸다(R56). 이어 지시와 맡아 둔 명령은 부른 쪽이 다시 한다
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const sn = live ? await readSnapOf(w) : null;
      if ((clear || screen) && backToWork(w, sn)) return await unsent(); // 붙여넣은 사이에 멎었던 턴이 다시 돈다: 작업 중으로 보고 이어 간다
      const boxOk = sn ? (plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok) : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: screen ? L.readScreenCtx(readCtxOf(w, n)) : clear || upOk ? { ...readCtxOf(w, n), claudeUp: true } : readCtxOf(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return await unsent(); // 넣은 글은 지우지 않는다
      if (!(w.lastOutputAt < snapAt)) return await unsent();
      try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: reasonUnsent }; }
      done(sn);
      return { ok: true };
    }
  } finally { freeFirst(w); if (!sent) w.staleRecAt = 0; }
}
// ---- Esc 로 멈추기(read:stop)와 멈춘 뒤 보내기 ----
// 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다(그 창에서 Esc 는 거절이다). 확신이 없으면 \x1b 을 쓰지 않는다.
// 멈추기: 판정(L.stopVerdict: waiting·짝 없는 도구 호출 3초 이내 거부) -> 화면 확인(`esc to interrupt` 가 보이고 상자가 비어 있음) -> 같은 틱에서 Esc 한 번 -> 2초 안에 화면 재확인.
// 멈춘 턴에는 Stop 훅이 없어 상태 기록이 busy 로 남는다: 멈춤 확인 시각(w.stopOkAt)과 그때의 입력 횟수(w.stopInN)를 적고, 그 뒤 새 상태 기록·다른 입력이 없으면 "멈춤 유효"로 본다
function stopInfoOf(w) { return w && w.stopOkAt > 0 && w.term ? { okAt: w.stopOkAt, inN: w.stopInN, sameTerm: w.stopTerm === w.term } : null; }
function talkLastUserTextOf(w) { // 대화 기록 꼬리의 마지막 줄이 user 일 때 그 글(없으면 null). 끝 1MB 만 동기로 읽는다
  const sid = ST.talkSid(w); const file = talkFileOf(sid, w.space);
  if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return null;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size < 1 || ls.size > L.TALK_FILE_MAX) return null;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size < 1 || st.size > L.TALK_FILE_MAX) return null;
    const len = Math.min(st.size, TALK_TAIL_BYTES); const buf = Buffer.alloc(len);
    const got = fs.readSync(fd, buf, 0, len, st.size - len);
    return got === len ? L.talkLastUserText(L.talkDropMarks(buf.toString('utf8')), len === st.size) : null;
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
// 읽기 화면 보내기가 화면 판정으로 거부되면 까닭과 화면 아래 12줄을 data/logs/read-send.log 에 남긴다(맥 실제 화면에서 원인을 찾기 위해). 시험·가짜 모드는 쓰지 않는다. 200KB 넘으면 .1 로 돌린다
function screenFailLog(reason, why, snap, space) { // space: 그 작업 공간의 칸. 화면 글이 든 로그라 회사 칸이면 그 회사 data 에 쓴다
  if (!ROOT || !PERSIST || TEST_UI || FAKE_TALK) return;
  try {
    const dir = path.join(ST.dataRootOf(space), 'logs'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = path.join(dir, 'read-send.log');
    let st = null; try { st = fs.lstatSync(f); } catch { st = null; }
    if (st && !st.isFile()) return;
    if (st && st.size > 200000) fs.renameSync(f, f + '.1');
    const ls = snap && Array.isArray(snap.lines) ? snap.lines.slice(-12).map((x) => String(x).slice(0, 200)) : [];
    const head = `${new Date().toISOString()} ${reason} why=${why || '?'} cur=${snap ? snap.cursorX + ',' + snap.cursorY : '?'} size=${snap ? snap.cols + 'x' + snap.rows : '?'} lines=${snap && snap.lines ? snap.lines.length : 0}`;
    fs.appendFileSync(f, head + '\n' + ls.map((x) => '  | ' + x).join('\n') + '\n', { mode: 0o600 });
  } catch { /* 기록 실패는 보내기 결과에 영향을 주지 않는다 */ }
}
// 답변 짜임(live-surface.md R21)의 판정을 data/logs/reveal.log 에 한 줄씩 남긴다(맥 실제 앱에서 짜임이 왜 안 걸렸는지 보기 위해). 렌더러가 보낸 글은 정해진 낱말·숫자만 남긴다. 시험·가짜 모드는 쓰지 않는다. 50KB 넘으면 .1 로 돌린다
let revealLogMin = 0; let revealLogN = 0;
ipcMain.on('read:diag', (e, line) => {
  if (!SYS.fromMain(e) || typeof line !== 'string' || !ROOT || !PERSIST || TEST_UI || FAKE_TALK) return;
  const now = Date.now(); const m = Math.floor(now / 60000); if (m !== revealLogMin) { revealLogMin = m; revealLogN = 0; } if (++revealLogN > 30) return; // 1분에 30줄까지
  const safe = line.slice(0, 160).replace(/[^\w .=:-]/g, '?');
  try {
    const dir = path.join(ROOT, 'data', 'logs'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = path.join(dir, 'reveal.log');
    let st = null; try { st = fs.lstatSync(f); } catch { st = null; }
    if (st && !st.isFile()) return;
    if (st && st.size > 50000) fs.renameSync(f, f + '.1');
    fs.appendFileSync(f, new Date(now).toISOString() + ' ' + safe + '\n', { mode: 0o600 });
  } catch { /* 기록 실패는 화면에 영향을 주지 않는다 */ }
});
// 코드 블록의 복사 단추: 발신 창을 확인하고 글(20만 자 이하)만 클립보드에 쓴다
// 사용자가 답변에 반응을 달거나 뗐다(reading-view R47): data/state/feedback.jsonl 에 한 줄 덧붙인다. 세션 id 는 main 이 가진 값만 쓴다. 넘치면 .1 로 한 번 돌린다
ipcMain.handle('read:react', (e, id, at, emoji) => {
  if (!SYS.fromMain(e) || !ROOT || !PERSIST || TEST_UI || FAKE_TALK || typeof id !== 'string') return false;
  const w = wss.get(id); if (!w) return false;
  const line = L.feedbackLine(ST.talkSid(w), at, typeof emoji === 'string' ? emoji : '', Date.now());
  if (!line) return false;
  try {
    const dir = path.join(ST.dataRootOf(w.space), 'state');
    if (fs.lstatSync(dir).isSymbolicLink()) return false;
    const f = path.join(dir, 'feedback.jsonl');
    let st = null; try { st = fs.lstatSync(f); } catch { st = null; }
    if (st && !st.isFile()) return false;
    if (st && st.size > L.FEEDBACK_FILE_MAX) fs.renameSync(f, f + '.1');
    fs.appendFileSync(f, line, { mode: 0o600 });
    return true;
  } catch { return false; }
});
ipcMain.handle('read:copy', (e, text) => {
  if (!SYS.fromMain(e) || typeof text !== 'string' || text === '' || text.length > 200000) return false;
  try { clipboard.writeText(text); return true; } catch { return false; }
});
// 활동 기록 파일이 아직 없는가(이 세션에서 도구를 한 번도 쓰지 않았다). 읽지 못한 것과 구분한다
function actMissing(w) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return false;
  const file = actFileOf(ST.talkSid(w), w.space); if (!file) return false;
  try { fs.lstatSync(file); return false; } catch (x) { return !!x && x.code === 'ENOENT'; }
}
// 멈추기 판정용 문맥: 활동 기록 파일이 없다는 것만으로는 "열린 도구 호출 없음"으로 보지 않는다(기록 훅이 이 세션에서 안 도는 것일 수도 있다).
// 이 pty 를 시작한 뒤에 쓰인 대화 기록 줄이 있을 때만(기록 훅이 실제로 돈다는 증거) Infinity 로 본다. 아니면 NaN 그대로라 거부된다
function stopCtxOf(w) {
  const c = readCtxBusy(w, Date.now());
  if (!Number.isNaN(c.openPreAge) || !actMissing(w)) return c;
  const tl = talkLastOf(w);
  return tl && Number.isFinite(tl.at) && Number.isFinite(w.ptyStartAt) && tl.at >= w.ptyStartAt ? { ...c, openPreAge: Infinity } : c;
}
// 하위 작업 폴더의 항목 수(읽지 못하면 1: 거부 쪽). 멈춘 턴의 기록은 busy 라 bgCount 가 늘 0 이어서 따로 센다
function subsCountOf(w) { try { let n = 0; for (const s of ST.readSubs(w)) n += Number.isInteger(s.count) && s.count > 0 ? s.count : 1; return n; } catch { return 1; } }
ipcMain.handle('read:stop', async (e, id, inputClean) => { // inputClean: 렌더러의 "읽기 입력창이 비어 있고 첨부가 없다" 표지(불리언만 받는다). 참일 때만 Ctrl+C 를 쓴다
  const clean = inputClean === true;
  const w = SYS.wsFrom(e, typeof id === 'string' ? id : '');
  if (!w) return { ok: false, reason: 'invalid' };
  if (TEST_UI === 'readstop') return { ok: true, restored: '둘째 구역의 항목을 하나씩 확인하고 결과를 알려 줘.' }; // 시험 전용: 아무것도 쓰지 않고 가짜 성공과 되돌린 글(가상)을 돌려준다
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'stop-screen' };
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  if (!wsOk()) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term) return { ok: false, reason: 'nosession' };
  const t = Date.now();
  if (w.readFirstBusy || t - (w.stopReqAt || 0) < L.READ_STOP_GAP_MS) return { ok: false, reason: 'rate' };
  w.stopReqAt = t; w.readFirstBusy = true; // 보내기 길과 같은 잠금: 동시에 쓰지 않는다
  const snapOnce = async () => { const rq = Date.now(); const sn = await readSnapOf(w); return sn && Date.now() - rq <= L.READ_STOP_SNAP_MS ? sn : null; }; // 60ms 보다 오래 걸린 화면은 낡았을 수 있어 버린다
  try {
    const p0 = L.stopVerdict(stopCtxOf(w));
    if (!p0.ok) return { ok: false, reason: p0.reason };
    let sn = await snapOnce(); if (!sn) sn = await snapOnce(); // 한 번 더 읽는다
    if (sn && L.queueKeyShown(sn.lines)) return { ok: false, reason: 'stop-queued' }; // 대기열에 글이 있으면 Esc 가 멈추고 그 글을 보낸다: 아무것도 쓰지 않는다
    const s0 = sn ? L.stopScreenState(sn) : null;
    if (!s0 || s0.key !== true || s0.box !== 'empty') return { ok: false, reason: 'stop-screen' }; // 아무것도 쓰지 않았다
    // 아래에는 기다리는 곳이 없다: 화면을 받은 같은 틱에서 다시 판정하고 곧바로 쓴다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = L.stopVerdict(stopCtxOf(w));
    if (!p1.ok) return { ok: false, reason: p1.reason };
    if (L.queueKeyShown(sn.lines)) return { ok: false, reason: 'stop-queued' }; // 쓰기 직전에도 같은 화면으로 다시 본다
    w.stopOkAt = 0; // 새 멈춤을 확인하기 전까지 앞의 멈춤 정보는 쓰지 않는다
    try { TUI.write(w, L.READ_STOP_ESC, 'stop', term); } catch { return { ok: false, reason: 'nosession' }; }
    const writeInN = w.ptyInN; const t0 = Date.now();
    let box = ''; let snap = null;
    for (;;) {
      await sleepMs(L.READ_STOP_POLL_MS);
      const live = w.term === term && wsOk();
      const sn2 = live ? await snapOnce() : null;
      const v = L.stopConfirmVerdict({ elapsedMs: Date.now() - t0, state: sn2 ? L.stopScreenState(sn2) : null, sameWs: live, sameTerm: w.term === term, ptyInN: w.ptyInN, writeInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'done') return { ok: false, reason: 'stop-unsure' }; // Esc 는 이미 썼지만 멈춤을 확인하지 못했다
      box = v.box; snap = sn2; break;
    }
    const okAt = Date.now();
    // 멈춤 확인을 적는다. 앱이 쓴 것(expN 번째 입력까지) 말고 pty 입력이 있었으면 적지 않는다(stopOkAt = 0)
    const confirm = (expN) => { if (w.ptyInN === expN) { w.stopOkAt = okAt; w.stopInN = w.ptyInN; w.stopTerm = term; w.draft = false; } else w.stopOkAt = 0; };
    if (box === 'empty') { // 답이 나온 뒤에 멈추면 Claude Code 는 글을 상자에 되돌리지 않는다: 읽기 화면 입력창에만 직전에 보낸 글을 돌려준다(터미널에는 쓰지 않는다)
      confirm(writeInN);
      const back = clean ? talkLastUserTextOf(w) : null;
      return back ? { ok: true, restored: back } : { ok: true };
    }
    // 되돌아온 글(답이 한 글자도 나오기 전에 멈추면 Claude Code 가 방금 보낸 글을 상자에 되돌린다). 같은 틱에서 이어 간다
    const txt = talkLastUserTextOf(w);
    const leftover = () => { if (w.term === term) { confirm(writeInN); w.draft = true; } return { ok: true, reason: 'stop-draft' }; }; // 멈추기는 성공했고 터미널 입력줄에 글이 남았다(보내기는 draft 로 막힌다)
    if (!clean || !txt || !L.stopClearOk(snap, txt)) return leftover(); // 입력창이 비어 있지 않거나, 글이 "같다"고 확인되지 않으면 Ctrl+C 를 쓰지 않는다
    try { TUI.write(w, L.READ_STOP_CLEAR, 'stop', term); } catch { return leftover(); }
    const clearInN = w.ptyInN; const t1 = Date.now();
    // Ctrl+C 를 쓴 뒤에는 확인이 어떻게 끝나든 글을 돌려준다(글이 사라지지 않게). 비워졌다고 확인하지 못했으면 터미널에 글이 남았을 수 있어 draft 로 막는다
    const cleared = (emptied) => { if (w.term === term) { confirm(clearInN); if (!emptied) w.draft = true; } return { ok: true, restored: txt }; };
    for (;;) {
      await sleepMs(L.READ_STOP_POLL_MS);
      const live = w.term === term && wsOk();
      const sn3 = live ? await snapOnce() : null;
      const emptied = !!sn3 && L.promptBoxCheck(sn3).ok;
      if (live && emptied && w.ptyInN === clearInN) return cleared(true);
      if (!live || w.ptyInN !== clearInN || Date.now() - t1 >= L.READ_STOP_WAIT_MS) return cleared(false);
    }
  } finally { w.readFirstBusy = false; }
});
// 멈춘 뒤 보내기(readSendChecked 와 같은 순서: 화면 사전 확인 -> 글만 붙여넣기 -> 화면 사후 확인 -> Enter 직전 확인 -> Enter).
// 진입 판정은 L.readCanSendStopped, 붙여넣은 뒤의 판정은 L.firstSendVerdict(멈춤이 유효하면 표시 상태를 idle 로 합성한 값). 화면에 `esc to interrupt` 가 보이면 보내지 않는다
async function readSendStopped(w, text, slash) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => inView(w) && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  const reasonScreen = slash ? 'slash-screen' : 'stop-send-screen'; const reasonUnsent = slash ? 'slash-unsent' : 'stop-send-unsent'; // 슬래시 글이 아니면 슬래시 문구를 쓰지 않는다
  const gate = (n) => { const si = stopInfoOf(w); const r = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(readCtxOf(w, n), subsCountOf(w)), si), si); return r.ok ? r : { ok: false, reason: r.reason === 'stop-invalid' ? 'busy' : r.reason }; };
  const boxIs = (sn) => { if (!sn) return false; const s = L.stopScreenState(sn); return s.key === false && (slash ? L.promptBoxSlash(sn, text).ok : L.promptBoxCheck(sn, text).ok); };
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const p0 = gate(Date.now()); if (!p0.ok) return p0;
    const snap = await readSnapOf(w);
    const s0 = snap ? L.stopScreenState(snap) : null;
    if (!s0 || s0.box !== 'empty' || s0.key) return { ok: false, reason: reasonScreen }; // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = gate(Date.now()); if (!p1.ok) return p1;
    const paste = slash ? L.slashPaste(text) : '\x1b[200~' + text + '\x1b[201~'; // 슬래시 명령은 첫 줄을 따로 넣는다(R8)
    const pasteAt = Date.now();
    try { TUI.write(w, paste, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
    w.stopInN = w.ptyInN; // 앱 자신의 붙여넣기는 멈춤을 깨지 않는다(다른 입력은 아래 firstSendVerdict 가 본다)
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1;
    const done = () => {
      w.stopOkAt = 0; // 새 턴이 시작된다: 멈춤 정보는 끝났다
      const data = paste + '\r';
      ST.bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
    };
    const finish = () => readFinish(w, { term, inN: w.firstPasteInN, text, match: (sn) => (slash ? L.promptBoxSlash(sn, text) : L.promptBoxCheck(sn, text)), loose: !slash, slash, done, reason: reasonUnsent }); // 넣은 글은 끝까지 보낸다(R56)
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const boxOk = live ? boxIs(await readSnapOf(w)) : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: L.stopUpCtx(L.stoppedCtx(readCtxOf(w, n), stopInfoOf(w)), stopInfoOf(w)), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return await finish();
      if (!(w.lastOutputAt < snapAt)) return await finish();
      try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: reasonUnsent }; }
      done();
      return { ok: true };
    }
  } finally { freeFirst(w); }
}
// ---- 입력창의 명령 목록: 기본(/clear·/compact) + 작업 폴더·사용자 폴더의 .claude/skills/<이름>/SKILL.md, .claude/commands/<이름>.md + 플러그인의 스킬·명령(`플러그인:이름`) ----
// 보통 파일·폴더만(링크는 따라가지 않는다), 파일마다 앞 4KB, 폴더 항목은 각 200개까지(opendirSync 로 열어 200개에서 멈춘다), 200개까지. 작업 공간별로 30초 캐시. 알려진 내장 명령(L.SLASH_BLOCK)·clear·compact 와 이름이 겹치는 스킬·명령은 뺀다(L.slashDiskOk)
// 이 목록이 허용 목록이다: read:send 의 슬래시 명령은 이름이 여기에 정확히 있을 때만 쓴다
const CMD_MAX = 200; const CMD_DIR_SCAN = 200; const CMD_FILE_BYTES = 4096; const CMD_MANIFEST_BYTES = 262144; const CMD_CACHE_MS = 30000;
const cmdCache = new Map(); // 작업 공간 id -> { at, cwd, items }
const plainDirOf = (p) => { try { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } };
function readDirLimited(p, max) { // 폴더 항목을 max 개까지만 읽는다
  const out = []; let dir = null;
  try { dir = fs.opendirSync(p); for (let i = 0; i < max; i++) { const d = dir.readSync(); if (!d) break; out.push(d); } } catch { /* 읽은 데까지 */ } finally { if (dir) { try { dir.closeSync(); } catch { /* 무시 */ } } }
  return out;
}
function commandItemsReal(cwd, space) { // space: 그 작업 공간의 칸(w.space). 사용자 폴더는 그 칸의 계정 폴더(회사 칸은 개인 ~/.claude 를 읽지 않는다)
  const items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }, { name: 'send-to-project', desc: '', kind: 'builtin' }];
  const seen = new Set(items.map((x) => x.name));
  const add = (e, kind) => { if (!e || items.length >= CMD_MAX || seen.has(e.name) || !L.slashDiskOk(e.name)) return; seen.add(e.name); items.push({ name: e.name, desc: e.desc, kind }); };
  const SPC = require('./spaces');
  const hc = SPC.claudeDirFor(space); // 그 칸의 계정 폴더
  const personalHc = space && space !== 'me' ? SPC.claudeDirFor('me') : null;
  const cds = [];
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) cds.push(path.join(cwd, '.claude'));
  if (!cds.includes(hc)) cds.push(hc);
  for (const cd of cds) { // 작업 폴더가 먼저
    if (personalHc && cd !== hc && (cd === personalHc || cd.startsWith(personalHc + path.sep))) continue; // 회사 칸 작업 폴더가 홈이어도 개인 .claude 는 안 읽는다
    if (!plainDirOf(cd)) continue;
    const sd = path.join(cd, 'skills');
    if (plainDirOf(sd)) {
      const ents = readDirLimited(sd, CMD_DIR_SCAN);
      for (const d of ents) {
        if (items.length >= CMD_MAX) break;
        if (!d.isDirectory() || d.isSymbolicLink()) continue;
        const f = path.join(sd, d.name, 'SKILL.md');
        try { if (!fs.lstatSync(f).isFile()) continue; } catch { continue; }
        const r = ST.readRegular(f, CMD_FILE_BYTES, false); if (!r) continue;
        add(L.slashEntryParse(r.text, d.name, 'skill'), 'skill'); // 이름은 폴더 이름(frontmatter name 이 같을 때만 그것)
      }
    }
    const md = path.join(cd, 'commands');
    if (plainDirOf(md)) {
      const ents = readDirLimited(md, CMD_DIR_SCAN);
      for (const d of ents) {
        if (items.length >= CMD_MAX) break;
        if (!d.isFile() || d.isSymbolicLink() || !d.name.endsWith('.md')) continue;
        const r = ST.readRegular(path.join(md, d.name), CMD_FILE_BYTES, false); if (!r) continue;
        add(L.slashEntryParse(r.text, d.name.slice(0, -3), 'command'), 'command'); // 이름은 파일 이름(frontmatter name 은 쓰지 않는다)
      }
    }
  }
  // 플러그인으로 들어온 스킬·명령: 이름은 `플러그인:스킬` 이다. 작업 폴더와 사용자 폴더의 것 뒤에 넣는다
  const pluginDir = (dir, plugin) => { // <dir>/skills/<이름>/SKILL.md 와 <dir>/commands/<이름>.md
    if (!plainDirOf(dir)) return;
    const sd = path.join(dir, 'skills');
    if (plainDirOf(sd)) {
      for (const d of readDirLimited(sd, CMD_DIR_SCAN)) {
        if (items.length >= CMD_MAX) break;
        if (!d.isDirectory() || d.isSymbolicLink()) continue;
        const name = L.slashPluginName(plugin, d.name); if (!name) continue;
        const r = ST.readRegular(path.join(sd, d.name, 'SKILL.md'), CMD_FILE_BYTES, false); if (!r) continue;
        const e = L.slashEntryParse(r.text, d.name, 'skill'); if (e) add({ name, desc: e.desc }, 'skill');
      }
    }
    const md = path.join(dir, 'commands');
    if (plainDirOf(md)) {
      for (const d of readDirLimited(md, CMD_DIR_SCAN)) {
        if (items.length >= CMD_MAX) break;
        if (!d.isFile() || d.isSymbolicLink() || !d.name.endsWith('.md')) continue;
        const name = L.slashPluginName(plugin, d.name.slice(0, -3)); if (!name) continue;
        const r = ST.readRegular(path.join(md, d.name), CMD_FILE_BYTES, false); if (!r) continue;
        const e = L.slashEntryParse(r.text, d.name.slice(0, -3), 'command'); if (e) add({ name, desc: e.desc }, 'command');
      }
    }
  };
  const syncedOf = (p) => (plainDirOf(p) ? readDirLimited(p, 8).filter((d) => d.isDirectory() && !d.isSymbolicLink()).map((d) => path.join(p, d.name)) : []);
  for (const sdir of syncedOf(path.join(hc, 'skills', 'synced'))) { // 동기화된 스킬(claude.ai 계정의 스킬): `anthropic-skills:이름`
    const mf = ST.readRegular(path.join(sdir, 'manifest.json'), CMD_MANIFEST_BYTES, false); if (!mf) continue;
    for (const nm of L.slashSyncedNames(mf.text)) {
      if (items.length >= CMD_MAX) break;
      const name = L.slashPluginName(L.SLASH_SYNCED_PLUGIN, nm); if (!name || !plainDirOf(path.join(sdir, nm))) continue;
      const r = ST.readRegular(path.join(sdir, nm, 'SKILL.md'), CMD_FILE_BYTES, false); if (!r) continue;
      const e = L.slashEntryParse(r.text, nm, 'skill'); if (e) add({ name, desc: e.desc }, 'skill');
    }
  }
  const pr = path.join(hc, 'plugins');
  for (const sdir of syncedOf(path.join(pr, 'synced'))) { // 동기화된 플러그인: 폴더 이름이 플러그인 이름
    for (const d of readDirLimited(sdir, 50)) { if (d.isDirectory() && !d.isSymbolicLink()) pluginDir(path.join(sdir, d.name), d.name); }
  }
  const ip = ST.readRegular(path.join(pr, 'installed_plugins.json'), CMD_MANIFEST_BYTES, false); // 설치한 플러그인
  if (ip) { for (const p of L.slashInstalledPlugins(ip.text, pr)) pluginDir(p.dir, p.plugin); }
  return items;
}
function cmdItemsOf(w) { // 작업 공간의 명령 목록(캐시 사용). read:commands 와 read:send 의 허용 목록이 같은 함수를 쓴다
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }, { name: 'send-to-project', desc: '', kind: 'builtin' }, { name: 'review-notes', desc: 'Sample skill: summarize the notes of the day', kind: 'skill' }, { name: 'deploy-check', desc: 'Sample skill: check a release before shipping', kind: 'skill' }, { name: 'daily:standup', desc: 'Sample command: draft the daily stand-up', kind: 'command' }]; // 가짜 목록(디스크를 읽지 않는다)
  const now = Date.now(); const c = cmdCache.get(w.id);
  if (c && c.cwd === w.cwd && now - c.at < CMD_CACHE_MS) return c.items;
  let items = [];
  try { items = commandItemsReal(w.cwd, w.space); } catch { items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }, { name: 'send-to-project', desc: '', kind: 'builtin' }]; }
  cmdCache.set(w.id, { at: now, cwd: w.cwd, items });
  return items;
}
ipcMain.handle('read:commands', (e, id) => {
  const w = SYS.wsFrom(e, id); // 발신 창·작업 공간 확인
  if (!w) return { items: [] };
  return { items: cmdItemsOf(w) };
});
// 읽기 화면을 사용자가 단추로 켰다는 표지. 같은 창에서 2초 안의 반복은 한 번만 센다
// 화면 블록을 그렸다('surf')·단추로 입력창을 채웠다('fill') 표지도 받는다. 횟수만 세고 내용은 받지 않는다
const readMarkAt = { on: 0, surf: 0, fill: 0 }; const READ_MARK_GAP = { on: 2000, surf: 1000, fill: 300 };
ipcMain.on('read:mark', (e, kind) => {
  if (!SYS.fromMain(e) || (kind !== 'on' && kind !== 'surf' && kind !== 'fill')) return;
  const now = Date.now();
  if (now - readMarkAt[kind] < READ_MARK_GAP[kind]) return;
  readMarkAt[kind] = now;
  ST.bumpReadStat(kind);
});
const FAKE_READ_SEND = !!TEST_UI && (TEST_UI === 'readmermaid' || TEST_UI === 'readmermaidbig' || TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen' || TEST_UI === 'read' || TEST_UI === 'readrail' || TEST_UI === 'readwait' || TEST_UI === 'readsurf' || TEST_UI === 'readsurftop' || TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx' || TEST_UI === 'readempty' || TEST_UI === 'start' || TEST_UI === 'readcmd' || TEST_UI === 'readatt' || TEST_UI === 'readghost' || TEST_UI === 'readbusy' || TEST_UI === 'readqueue' || TEST_UI === 'readstop' || TEST_UI === 'readended' || TEST_UI === 'readfill' || TEST_UI === 'readhold' || TEST_UI === 'readpaste' || TEST_UI === 'readpasteopen' || TEST_UI === 'readdrop' || TEST_UI === 'readask' || TEST_UI === 'readasked' || TEST_UI === 'readmenu' || TEST_UI === 'readperm' || TEST_UI === 'readpermpart' || TEST_UI === 'readsurvey' || TEST_UI === 'spacesread' || TEST_UI === 'spacesmeetread'); // 시험 전용: 실제로 쓰지 않고 성공만 돌려준다
// @MX:ANCHOR [read-send-ipc] 보내기 입구: 슬래시, 이미지, 세 길을 가른다
// @MX:SPEC docs/specs/reading-view.md
// 폰에서 보낸 말이면 답을 채팅 말투로(mobile R19): 훅이 제출 때 읽으므로 보내기 전에 적고, 거절되면 되돌린다. e.mobile 은 mobile.js 가 만든 이벤트에만 있다
ipcMain.handle('read:send', async (e, arg) => {
  const w = arg && typeof arg === 'object' && arg.auto !== true ? SYS.wsFrom(e, arg.id) : null; // 맡아 둔 명령을 앱이 보낼 때(auto)는 표지를 그대로 둔다
  const was = w ? ASK.phoneMark(w, !!(e && e.mobile)) : false;
  let r = null;
  try {
    const t0 = Date.now(); if (w) { w.sendPhone = !!(e && e.mobile); w.sendGo = w.id === S.activeId; } // sendGo: 누른 때 보고 있던 작업 공간이면, 다시 하는 사이 다른 곳을 봐도 이어 보낸다
    for (let i = 0; ; i++) { // 아무것도 쓰지 않은 거절 가운데 곧 풀릴 것은 사용자에게 돌려주지 않고 스스로 다시 한다(R56)
      r = await readSendAny(e, arg); if (!w || r.ok === true) return r;
      const ms = L.sendRetryMs(r.reason, i, Date.now() - t0); if (!ms || !w.term) return r;
      await sleepMs(ms);
    }
  } finally {
    if (w) w.sendGo = false;
    if (w && !(r && r.ok === true)) { ASK.phoneMark(w, was); w.staleRecAt = 0; } // 못 보냈으면 옛 기록의 판정도 되돌린다
    if (w && !(r && (r.ok === true || r.reason === 'rate' || r.reason === 'settling'))) screenFailLog((r && r.reason) || 'error', e && e.mobile ? 'phone' : 'mac', null, w.space); // 못 보낸 까닭을 남긴다(글은 적지 않는다)
    if (w) { // 가라앉기를 기다리느라 5초 넘게 거절만 했으면 그것도 한 번 남긴다(첫 글이 왜 늦었는지 나중에 볼 수 있게)
      const slow = !!r && r.reason === 'settling'; const now = Date.now();
      if (!slow || now - (w.settleSeenAt || 0) > 3000) { w.settleAt = slow ? now : 0; w.settleLogged = false; }
      w.settleSeenAt = slow ? now : 0;
      if (slow && !w.settleLogged && now - w.settleAt > 5000) { w.settleLogged = true; screenFailLog('settling', `quiet=${now - (w.lastOutputAt || 0)},up=${w.claudeUpAt ? now - w.claudeUpAt : '?'}`, null, w.space); }
    }
    if (w && r && r.ok === true && !(e && e.mobile)) w.phoneNew = false; // 첫 말을 맥에서 보냈다: 나중에 폰이 보낸 말로 이름을 짓지 않는다(mobile R26)
  }
});
async function readSendAny(e, arg) {
  const w = arg && typeof arg === 'object' ? SYS.wsFrom(e, arg.id) : null;
  if (!w) return { ok: false, reason: 'invalid' };
  w.userSentAt = Date.now(); // 알림 종류(notices R13): 사람이 앱에서 보낸 글로 시작한 턴인지 본다(메모리에만)
  if (Array.isArray(arg.tokens) && arg.tokens.length > 0 && L.slashCmdOf(arg.text) && !L.slashPathLike(arg.text, cmdItemsOf(w))) return { ok: false, reason: 'img-slash' }; // 이미지와 슬래시 명령은 함께 보내지 않는다. 경로로 시작하는 글은 명령이 아니므로 보낸다
  if (Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg); // 이미지가 있을 때만 따로 가는 길. tokens 가 없거나 비면 아래 기존 경로 그대로
  const c = L.readCleanSend(arg.text);
  if (!c.ok) return c;
  const slash = L.slashPathLike(c.text, cmdItemsOf(w)) ? null : L.slashCmdOf(c.text);
  if (slash) { // 슬래시 명령: 여러 줄도 보낸다(둘째 줄부터는 인자, 붙여넣기는 L.slashPaste). 이름이 이 작업 공간의 명령 목록(main 이 구한 것)에 정확히 있을 때만 보낸다(허용 목록). 없으면 아무것도 쓰지 않고 거부. 화면을 확인하며 보내는 길로
    const word = /^\/(\S+)/.exec(c.text); // 첫 낱말 전체가 이름과 같아야 한다(`/clear/x` 거부)
    const modelPick = L.readModelCmd(c.text) !== null; // 모델 바꾸기(R46): `/model <별칭>` 한 줄만 목록 밖에서 받는다. 인자 없는 `/model`(선택 창)은 그대로 막는다
    if (!word || word[1].toLowerCase() !== slash || (!modelPick && !L.slashAllowed(slash, cmdItemsOf(w)))) return { ok: false, reason: 'slash-term' };
    const alias = modelPick ? null : L.slashSyncedAlias(slash, cmdItemsOf(w)); // 회사 칸: `/anthropic-skills:<이름>`·`/<이름>:<이름>` 을 사본 스킬 `/<이름>` 으로 바꿔 보낸다
    if (alias) c.text = '/' + alias + c.text.slice(1 + word[1].length);
    if (SMOKE || FAKE_READ_SEND) return { ok: true };
    if (!inView(w) || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
    const sc = readCtxOf(w, Date.now());
    const scan = L.readCanSend(sc);
    if (scan.ok) return readSendChecked(w, c.text, (cx) => L.readCanSend(cx), { upOk: true, auto: arg.auto === true });
    if (L.readSendRoute(sc, false).route === 'first') return readSendChecked(w, c.text, (cx) => firstReasonOf(L.readCanSendFirst(cx)), { auto: arg.auto === true }); // 첫 메시지 길은 그 길이 받을 수 있을 때만 먼저다(보통 글과 같은 판정). /compact·/clear 뒤(표지가 문맥을 첫 메시지 꼴로 바꾼다) 되살린 작업 공간은 claudeUp 이 거짓이라 그 길이 nosession 으로 막는다: 그때는 아래 화면 확인 길로 간다
    if (L.stopValid(sc, stopInfoOf(w))) return readSendStopped(w, c.text, true); // Esc 로 멈춘 턴이 아직 유효하면 화면을 확인하며 보내는 길로(허용 목록 검사는 위에서 끝났다)
    if (L.readForceOk(scan, sc) && arg.auto !== true) return readSendChecked(w, c.text, (cx) => L.readCanSendForce(cx), { clear: true }); // 읽기 화면 우선 보내기: 답변 뒤 터미널 입력·쓰던 글이 있어도 화면을 확인하고 보낸다. 맡아 둔 명령을 앱이 보낼 때(auto, R45)는 사용자가 터미널에 쓰던 글을 지우지 않으려고 이 길로 가지 않는다
    if (L.readScreenOk(scan, sc)) return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: arg.auto !== true, screen: true, auto: arg.auto === true }); // 화면 확인 길(R34)을 슬래시 명령에도: 백그라운드 에이전트만 남은 때·끊긴 턴·시작 전에도 빈 입력줄 상자를 화면에서 확인하고 보낸다. 맡아 둔 명령(auto, R45)은 쓰던 글을 지우지 않고, 상자에 글이 있으면 보내지 않는다
    return scan;
  }
  if (SMOKE || FAKE_READ_SEND) return { ok: true };
  if (!inView(w) || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
  const now = Date.now();
  const can = L.readCanSend(readCtxOf(w, now));
  if (!can.ok) {
    const ctx = readCtxOf(w, now);
    const rt = L.readSendRoute(ctx, L.stopValid(ctx, stopInfoOf(w))).route; // 갈 길은 lib 이 고른다. 미리 잠금(sr)과 같은 판정이다
    if (rt === 'stopped') return readSendStopped(w, c.text, false); // Esc 로 멈춘 턴이 아직 유효하면 거부 이유(busy·failed·touched)와 상관없이 화면을 확인하며 보내는 길로
    if (rt === 'first') return readSendFirst(w, c.text); // 훅 기록이 하나도 없는 세션의 첫 메시지: 화면을 확인하는 따로의 길
    if (rt === 'busy') return readSendBusy(w, c.text, { now: arg.now === true }); // 지금 턴이 진행 중: 대기열에 넣는 따로의 길(판정은 L.readCanSendBusy). 이미지·슬래시 명령은 위에서 이미 갈라졌다
    if (rt === 'force') return readSendChecked(w, c.text, (cx) => L.readCanSendForce(cx), { clear: true, plain: true }); // 읽기 화면 우선 보내기(R26): 답변 뒤 터미널 입력·쓰던 글이 있어도 화면을 확인하고 보낸다
    if (rt === 'screen') return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: true, plain: true, screen: true }); // 화면 확인 길(R34): 끊긴 턴·시작 전·백그라운드 작업만 남은 때도 터미널 화면에서 빈 입력줄 상자를 확인하고 보낸다
    return can;
  }
  if (now - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  const data = '\x1b[200~' + c.text + '\x1b[201~\r';
  // 읽기 입력도 터미널 입력이다: 다음 답변(새 idle 기록 + 새 assistant 줄)이 올 때까지 다시 보낼 수 없다(쓰기가 실패해도 적는다: 안전한 쪽). TUI.write 가 먼저 markIn 을 한다
  try { TUI.write(w, data, 'read'); } catch { return { ok: false, reason: 'nosession' }; }
  w.readSendAt = now;
  ST.bumpReadStat('sent');
  w.typedN = (w.typedN || 0) + 1;
  if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); } // 새 세션에서 첫 프롬프트를 보냈다
  w.draft = L.draftStep(w.draft, data); // 붙여넣기 뒤의 Enter 가 초안을 비운다
  return { ok: true };
}

// ---- 읽기 화면 입력창: 이미지 붙이기 ----
// 클립보드의 이미지를 main 이 직접 읽어 파일로 쓰고 표(token)만 돌려준다. 경로는 렌더러에 주지 않는다
const FAKE_IMG = !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK); // 시험 전용: 어떤 개발용 화면 모드에서도 실제 클립보드·디스크·세션 쓰기를 건드리지 않는다
const PASTE_PIXELS_MAX = 100000000; // 풀기 전 픽셀 수 상한(1억: 1억 화소 폰 사진까지)
// Claude 는 긴 변 2576px(고해상도 모델) 넘는 그림을 어차피 줄여 읽고, 한 장 크기 한도도 있다(API 10MB base64, Bedrock 5MB base64).
// 그래서 저장 전에 긴 변을 PASTE_EDGE_MAX 로 줄이고, 파일은 PASTE_OUT_MAX(5MB base64 안쪽) 이하로 맞춘다
const PASTE_EDGE_MAX = 2576; const PASTE_OUT_MAX = Math.floor(3.75 * 1024 * 1024); const PASTE_TOTAL_MAX = 48;
const PASTE_TOKEN_MS = 24 * 3600 * 1000;
function pastePurgeOld() { const now = Date.now(); for (const [k, v] of [...pasteTokens]) if (!v || !Number.isFinite(v.at) || now - v.at > PASTE_TOKEN_MS) ST.pasteForget(k); } // 파일을 지우는 기한(24시간)과 같다. 렌더러가 잃어버린 표가 상한을 계속 채우지 않게 한다
const pasteBusy = new Set(); // 진행 중인 붙여넣기 요청이 있는 작업 공간 id
// @MX:ANCHOR [read-image-paste] 클립보드 이미지를 파일로 쓰고 토큰을 준다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('read:paste-image', async (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (pasteBusy.has(w.id)) return { ok: false, reason: 'busy' };
  pastePurgeOld();
  if (pasteTokens.size >= PASTE_TOTAL_MAX || [...pasteTokens.values()].filter((v) => v.wsId === w.id).length >= PASTE_PER_WS) return { ok: false, reason: 'full' }; // 오래된 표를 지우지 않고 새 요청을 거부한다
  pasteBusy.add(w.id);
  try {
    await new Promise((r) => setImmediate(r)); // 같은 작업 공간의 되풀이 요청이 겹칠 수 있게 한 번 양보한다(busy 가 막는다)
    if (FAKE_IMG) return pasteFake(w);
    let img = null;
    try { img = clipboard.readImage(); } catch { img = null; }
    if (!img || img.isEmpty()) return { ok: false, reason: 'noimage' };
    return pasteImageSave(w, img);
  } finally { pasteBusy.delete(w.id); }
});
// 렌더러가 paste 이벤트의 파일 바이트를 보낸다. 받은 바이트는 파일로 쓰지 않는다: nativeImage 로 풀어 다시 인코딩한 PNG 만 쓴다
ipcMain.handle('read:paste-bytes', async (e, id, bytes) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (pasteBusy.has(w.id)) return { ok: false, reason: 'busy' };
  pastePurgeOld();
  if (pasteTokens.size >= PASTE_TOTAL_MAX || [...pasteTokens.values()].filter((v) => v.wsId === w.id).length >= PASTE_PER_WS) return { ok: false, reason: 'full' };
  const isBytes = bytes instanceof Uint8Array || (bytes && bytes.buffer instanceof ArrayBuffer && typeof bytes.byteLength === 'number' && ArrayBuffer.isView(bytes));
  if (!isBytes) return { ok: false, reason: 'invalid' };
  if (bytes.byteLength < 1) return { ok: false, reason: 'noimage' };
  if (bytes.byteLength > PASTE_MAX_BYTES) return { ok: false, reason: 'toobig' };
  pasteBusy.add(w.id);
  try {
    await new Promise((r) => setImmediate(r));
    const buf0 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const px = L.imgHeaderPixels(buf0); // 풀기 전에 머리의 가로×세로로 먼저 거른다(작게 압축된 아주 큰 이미지)
    if (px !== null && (!Number.isFinite(px) || px < 1 || px > PASTE_PIXELS_MAX)) return { ok: false, reason: px >= 1 ? 'toobig' : 'noimage' };
    let img = null;
    try { img = nativeImage.createFromBuffer(buf0); } catch { img = null; }
    if (!img || img.isEmpty()) return { ok: false, reason: 'noimage' };
    if (FAKE_IMG) return pasteFake(w); // 시험 모드도 해석까지는 실제와 같이 한다(디스크에는 쓰지 않는다)
    return pasteImageSave(w, img);
  } finally { pasteBusy.delete(w.id); }
});
const FAKE_THUMB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; // 개발용 가짜 응답의 미리보기
function pasteFake(w) { // 개발용 가짜 응답: 클립보드도 디스크도 건드리지 않는다
  const token = 'fake' + crypto.randomBytes(8).toString('hex');
  pasteTokens.set(token, { path: null, wsId: w.id, at: Date.now() });
  return { ok: true, token, w: 64, h: 48, bytes: 1234, thumb: FAKE_THUMB };
}
function pasteImageSave(w, img) { // 두 길(클립보드·바이트)이 같이 쓴다: 픽셀 수 검사 -> 긴 변 줄이기 -> PNG(크면 JPEG) 로 다시 인코딩 -> 크기 검사 -> wx·0600 저장 -> 표 발급
  let buf = null; let size = null;
  try { size = img.getSize(); } catch { return { ok: false, reason: 'noimage' }; }
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width * size.height > PASTE_PIXELS_MAX) return { ok: false, reason: 'toobig' }; // 인코딩 전에 픽셀 수로 먼저 거른다
  if (Math.max(size.width, size.height) > PASTE_EDGE_MAX) { // 긴 변을 줄인다(비율 유지). 모델이 읽는 해상도는 그대로다
    try { img = size.width >= size.height ? img.resize({ width: PASTE_EDGE_MAX, quality: 'best' }) : img.resize({ height: PASTE_EDGE_MAX, quality: 'best' }); size = img.getSize(); } catch { return { ok: false, reason: 'noimage' }; }
  }
  let ext = 'png';
  try { buf = img.toPNG(); } catch { return { ok: false, reason: 'noimage' }; }
  if (!buf || !buf.length) return { ok: false, reason: 'noimage' };
  for (const q of [90, 80, 70]) { // PNG 가 크면(사진) JPEG 로 다시 인코딩한다
    if (buf.length <= PASTE_OUT_MAX) break;
    try { buf = img.toJPEG(q); ext = 'jpg'; } catch { return { ok: false, reason: 'noimage' }; }
    if (!buf || !buf.length) return { ok: false, reason: 'noimage' };
  }
  if (buf.length > PASTE_OUT_MAX) return { ok: false, reason: 'toobig' };
  const dir = ST.pasteDirReady(w.space); // 세션이 읽을 수 있는 그 칸의 폴더
  if (!dir) return { ok: false, reason: 'invalid' };
  const file = path.join(dir, crypto.randomBytes(16).toString('hex') + '.' + ext);
  try { fs.writeFileSync(file, buf, { flag: 'wx', mode: 0o600 }); } catch { return { ok: false, reason: 'invalid' }; }
  const token = crypto.randomBytes(16).toString('hex');
  pasteTokens.set(token, { path: file, wsId: w.id, at: Date.now() });
  const out = { ok: true, token, w: size && Number.isInteger(size.width) ? size.width : 0, h: size && Number.isInteger(size.height) ? size.height : 0, bytes: buf.length };
  try { // 입력 상자 안 미리보기: 높이 144(원본이 더 작으면 그대로)의 data: PNG. 너무 길면 뺀다
    const th = size.height > 144 ? img.resize({ height: 144 }) : img;
    const url = th.toDataURL();
    if (typeof url === 'string' && url.startsWith('data:image/png;base64,') && url.length <= 400000) out.thumb = url;
  } catch { /* 미리보기는 없어도 된다 */ }
  return out;
}
ipcMain.handle('read:paste-drop', (e, id, token) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof token !== 'string' || token.length > 64) return { ok: false, reason: 'invalid' };
  const t = pasteTokens.get(token);
  if (!t || t.wsId !== w.id) return { ok: false, reason: 'invalid' };
  ST.pasteForget(token);
  return { ok: true };
});
// 쓰기 직전의 경로 확인(동기): main 이 만든 이름의 보통 파일이고 그 작업 공간 칸의 paste 폴더 안이며 제어 문자가 없다
function pastePathOk(p, space) {
  try {
    const bad = '\u0000-\u001f\u007f\u0080-\u009f  '; // 거부할 글자의 범위: 제어 문자와 줄 구분(U+2028·U+2029)
    if (typeof p !== 'string' || !p || !path.isAbsolute(p) || new RegExp('[' + bad + ']').test(p)) return false;
    if (!PASTE_NAME_RE.test(path.basename(p))) return false;
    if (!fs.lstatSync(p).isFile()) return false;
    const dirReal = fs.realpathSync(pasteDir(space));
    return fs.realpathSync(p) === path.join(dirReal, path.basename(p));
  } catch { return false; }
}
// 이미지가 있는 보내기의 입구. tokens 는 이 작업 공간의 살아 있는 표여야 한다. 경로는 pasteTokens 에서만 나온다
async function readSendWithImages(w, arg) {
  const tk = arg.tokens;
  if (tk.length > L.READ_ATT_MAX || !tk.every((t) => typeof t === 'string' && t.length <= 64) || new Set(tk).size !== tk.length) return { ok: false, reason: 'invalid' };
  const ents = tk.map((t) => pasteTokens.get(t));
  if (!ents.every((v) => v && v.wsId === w.id)) return { ok: false, reason: 'invalid' };
  if (typeof arg.text !== 'string') return { ok: false, reason: 'invalid' };
  let text = '';
  if (arg.text.trim() !== '') { const c = L.readCleanSend(arg.text); if (!c.ok) return c; text = c.text; }
  if (FAKE_IMG) { for (const t of tk) pasteTokens.delete(t); return { ok: true }; }
  if (!inView(w) || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
  const res = await readSendImages(w, text, ents.map((v) => v.path), { now: arg.now === true });
  const drop = () => { for (const t of tk) pasteTokens.delete(t); };
  if (res.later && w.sendPend) w.sendPend.then((r) => { if (r.ok) drop(); }); // 뒤에서 이어 보내는 중: 끝내 못 보내면 렌더러가 첨부를 되돌리므로 표를 남긴다
  else if (res.ok) drop(); // 파일은 세션이 읽어야 하므로 남긴다(24시간 정리)
  return res;
}
// 이미지 보내기의 길: 글과 같은 길 판정(L.readSendRoute)을 따른다. 읽기 화면에서 보내면 글과 똑같이 터미널 입력줄로 간다(원칙). 반환 { ok:true, mode } | { ok:false, reason }
function readSendPlanImg(w) {
  const cx = readCtxOf(w, Date.now());
  const p = L.imgSendPlan(cx, L.stopValid(cx, stopInfoOf(w)));
  if (!p.ok) return p;
  const g = readSendGate(w, p.mode); return g.ok || (p.mode === 'first' && g.reason === 'settling') ? { ok: true, mode: p.mode } : g; // 첫 메시지 길의 settling 은 readSendImages 가 기다린다
}
// 고른 길의 진입 판정. plain·first·force·screen 은 통과해도 그 길의 공통 조건(L.imgModeBase)을 넘어야 한다: 못 넘으면 img-nosession.
// busy·stopped 는 글의 readSendBusy·readSendStopped 와 같은 판정이다
function readSendGate(w, mode) {
  const n = Date.now();
  if (mode === 'busy') { const r = L.readCanSendBusy(readCtxBusy(w, n), { afterPaste: true }); return r.ok ? r : busyReasonOf(r); }
  if (mode === 'stopped') { const si = stopInfoOf(w); const r = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(readCtxOf(w, n), subsCountOf(w)), si), si); return r.ok ? r : { ok: false, reason: r.reason === 'stop-invalid' ? 'busy' : r.reason }; }
  const cx = readCtxOf(w, n);
  return L.imgGateVerdict(L.imgModeGate(mode, cx), cx, mode);
}
// 반환: { ok:true } | { ok:false, reason }. img-nosession: 진입 판정 거부. img-screen: 아무것도 쓰지 않았다. img-unsent: 일부를 넣었을 수 있으나 Enter 는 보내지 않았다(넣은 것은 지우지 않는다)
// force·screen 길(R26·R34)은 글과 같이 입력줄에 쓰던 글이 있으면 Ctrl+C 한 번으로 지우고 보낸다(지운 뒤 거부하면 force-cleared).
// busy 길은 글의 readSendBusy 처럼 대기열에 넣는다(화면을 받은 같은 틱에서 Enter, opts.now 면 이어서 지금 보내기 키). stopped 길은 readSendStopped 처럼 `esc to interrupt` 가 없는 빈 상자에서만 쓴다
async function readSendImages(w, text, paths, opts) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => inView(w) && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const plan = readSendPlanImg(w); if (!plan.ok) return plan;
    const mode = plan.mode; const canClear = mode === 'force' || mode === 'screen';
    const gate = () => readSendGate(w, mode);
    if (mode === 'first') { // 첫 메시지 길: Claude 화면이 막 떴으면 조용해질 때까지 기다린다(글의 readSendFirst 와 같은 한도)
      const tw = Date.now();
      for (;;) { const g = gate(); if (g.ok) break; if (g.reason !== 'settling' || Date.now() - tw >= L.READ_FIRST_WAIT_MS) return g; await sleepMs(L.READ_FIRST_POLL_MS); if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' }; }
    }
    const inN0 = w.ptyInN; let cleared = false;
    let snap = await readSnapOf(w);
    if (w.ptyInN !== inN0) return { ok: false, reason: 'img-screen' }; // 화면을 읽는 동안 다른 입력이 있었다. 아무것도 쓰지 않았다
    if (mode === 'stopped') { const st = snap ? L.stopScreenState(snap) : null; if (!st || st.box !== 'empty' || st.key) return { ok: false, reason: 'stop-send-screen' }; } // 아무것도 쓰지 않았다
    const s0 = canClear && snap ? L.stopScreenState(snap) : null;
    if (s0 && s0.key) return { ok: false, reason: 'busy' }; // `esc to interrupt` 가 보인다. 아무것도 쓰지 않았다
    if (s0 && s0.box === 'filled') { // 읽기 화면의 글이 우선이다: 입력줄에 쓰던 글을 지운다(readSendChecked 와 같은 순서)
      if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
      const pc = gate(); if (!pc.ok) return pc;
      try { TUI.write(w, L.READ_STOP_CLEAR, 'read', term); } catch { return { ok: false, reason: 'nosession' }; }
      w.draft = L.draftStep(w.draft, L.READ_STOP_CLEAR);
      const clearInN = w.ptyInN; const tc = Date.now(); snap = null; cleared = true;
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' };
        const sn = await readSnapOf(w);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' };
        if (sn && L.promptBoxCheck(sn).ok) { const g = gate(); if (g.ok) { snap = sn; break; } if (g.reason !== 'settling') return { ok: false, reason: 'force-cleared' }; }
        if (Date.now() - tc >= L.READ_FIRST_WAIT_MS) return { ok: false, reason: 'force-cleared' };
      }
    }
    let stashN = -1; let back = false; // 작업 중이고 입력줄에 쓰던 글이 있으면 맡아 두고 넣는다(글의 readSendBusy 와 같다)
    if (mode === 'busy' && snap && L.stopScreenState(snap).box === 'filled') {
      const st = await tellStash(w, term, snap, inN0, wsOk, gate); if (!st.snap) return st.reason === 'left' || st.reason === 'screen' ? { ok: false, reason: 'busy-screen' } : busyReasonOf(st);
      snap = st.snap; stashN = w.ptyInN;
    }
    const failPre = (r) => (cleared ? { ok: false, reason: 'force-cleared' } : r);
    if (!L.promptBoxCheck(snap).ok) return failPre({ ok: false, reason: mode === 'busy' ? 'busy-screen' : 'img-screen' }); // 입력줄 상자가 비어 있지 않거나 찾지 못했다. 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return failPre({ ok: false, reason: 'invalid' });
    const g1 = gate(); if (!g1.ok) { if (stashN >= 0) await tellUnstash(w, term, stashN); return failPre(g1); } // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    let lastN = -1; let lastAt = 0; let k = 0;
    const baseOk = () => { // 붙여넣은 뒤에도 유지돼야 하는 조건(초안 있음은 보지 않는다: 앱이 방금 붙여넣었다)
      const n = Date.now();
      if (mode === 'busy') return L.readCanSendBusy(readCtxBusy(w, n), { afterPaste: true }).ok;
      if (mode === 'stopped') { const si = stopInfoOf(w); const cx = readCtxOf(w, n); return L.stopValid(cx, si) && !L.readFirstBase(L.stopUpCtx(L.stoppedCtx(cx, si), si)); }
      return !L.imgModeBase(mode, readCtxOf(w, n));
    };
    const alive = () => w.term === term && !S.closing && !S.quitAsking && !S.restarting; // 넣기 시작한 뒤에는 다른 작업 공간을 봐도 이어 간다(R56)
    const stillOk = () => alive() && L.isClaudeFront(OPEN.termProc(w), w.claudeProc) && baseOk(); // 쓰기 직전마다 동기로 다시 본다
    const waitOk = async () => { // 도구가 막 시작된 순간처럼 곧 풀릴 까닭이면 기다린다(R56). 그 사이 다른 입력이 있으면 멈춘다
      const t0 = Date.now();
      for (;;) { if (stillOk()) return true; if (!alive() || w.ptyInN !== lastN || Date.now() - t0 >= L.READ_RETRY_MS) return false; await sleepMs(L.READ_FIRST_POLL_MS); }
    };
    const waitBox = async (count, txt, limitMs) => { // 상자 안 글이 표시 count 개(+ 글)로 보일 때까지. 그 사이 다른 입력·작업 공간 바뀜이 있으면 멈춘다
      const t0 = Date.now();
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (!(alive() && w.ptyInN === lastN)) return false;
        if (L.promptBoxImages(await readSnapOf(w), count, txt).ok) return true;
        if (Date.now() - t0 >= limitMs) return false;
      }
    };
    const unsent = mode === 'busy' ? 'busy-unsent' : 'img-unsent';
    const wrote = () => { lastN = w.ptyInN; if (mode === 'stopped') w.stopInN = w.ptyInN; }; // 앱 자신의 붙여넣기는 멈춤을 깨지 않는다(readSendStopped 와 같다)
    for (const p of paths) {
      if (!pastePathOk(p, w.space)) return k === 0 ? failPre({ ok: false, reason: 'invalid' }) : { ok: false, reason: unsent };
      if (k > 0 && !(await waitOk())) return { ok: false, reason: unsent };
      const pasted = '\x1b[200~' + p + '\x1b[201~';
      lastAt = Date.now();
      try { TUI.write(w, pasted, 'read', term); } catch { return k === 0 ? failPre({ ok: false, reason: 'nosession' }) : { ok: false, reason: unsent }; }
      w.draft = L.draftStep(w.draft, pasted); w.readSendAt = lastAt; wrote(); k++; // 붙여넣기는 초안이 있는 것으로 센다
      if (!(await waitBox(k, undefined, L.READ_RETRY_MS))) return { ok: false, reason: unsent };
    }
    if (text) {
      if (!(await waitOk())) return { ok: false, reason: unsent };
      const pasted = '\x1b[200~' + text + '\x1b[201~';
      lastAt = Date.now();
      try { TUI.write(w, pasted, 'read', term); } catch { return { ok: false, reason: unsent }; }
      w.draft = L.draftStep(w.draft, pasted); w.readSendAt = lastAt; wrote();
    }
    const data = '\x1b[200~' + (text || 'image') + '\x1b[201~\r';
    const done = (sn) => {
      back = !!w.stashHeld || (!!sn && L.stashShown(sn)); w.stashHeld = null; if (mode === 'stopped') w.stopOkAt = 0; // 새 턴이 시작된다: 멈춤 정보는 끝났다
      ST.bumpReadStat('sent');
      w.typedN = (w.typedN || 0) + 1;
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; WS.saveWsLater(); }
      w.draft = L.draftStep(w.draft, data) || back;
    };
    const finish = () => readFinish(w, { term, inN: lastN, text, match: (x) => L.promptBoxImages(x, k, text || undefined), loose: false, done, reason: unsent }); // 넣은 글은 끝까지 보낸다(R56)
    if (mode === 'busy') { // 대기열에 넣기: readSendBusy 와 같은 판정(busySendVerdict). 화면을 받은 같은 틱에서 Enter
      const t0 = Date.now();
      for (;;) {
        await sleepMs(L.READ_BUSY_POLL_MS);
        const live = w.term === term && wsOk();
        const rq = Date.now();
        let sn = live ? await readSnapOf(w) : null;
        if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다
        // 아래에는 기다리는 곳이 없다
        const n = Date.now();
        const boxOk = live && sn ? L.promptBoxImages(sn, k, text || undefined).ok : false;
        const v = L.busySendVerdict({ elapsedMs: n - t0, boxOk, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, pasteInN: lastN });
        if (v.act === 'wait') continue;
        if (v.act !== 'send') { const r = await finish(); if (!(r.ok && r.queued)) return r; break; }
        try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: 'busy-unsent' }; }
        done(sn);
        break;
      }
      const queuedInN = w.ptyInN;
      if (!(opts && opts.now === true)) return { ok: true, queued: true, now: false };
      const t1 = Date.now();
      for (;;) { // 지금 보내기: readSendBusy 와 같은 판정(nowSendVerdict)
        await sleepMs(L.READ_BUSY_POLL_MS);
        const live = w.term === term && wsOk();
        const rq = Date.now();
        let sn = live ? await readSnapOf(w) : null;
        if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null;
        // 아래에도 기다리는 곳이 없다
        const n = Date.now();
        const boxOk = live && sn ? L.promptBoxCheck(sn).ok : false;
        const keyShown = live && sn ? L.queueKeyShown(sn.lines) : false;
        const v = L.nowSendVerdict({ elapsedMs: n - t1, boxOk, keyShown, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, queuedInN });
        if (v.act === 'wait') continue;
        if (v.act !== 'send') return { ok: true, queued: true, now: false }; // 대기열에 있다. 키는 쓰지 않았다
        try { TUI.write(w, L.READ_NOW_KEY, 'read', term); } catch { return { ok: true, queued: true, now: false }; }
        return { ok: true, queued: true, now: true };
      }
    }
    const t0 = Date.now();
    for (;;) { // Enter 직전 확인: firstSendVerdict 와 같은 조건(공통 조건은 고른 길의 것)
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const sn = live ? await readSnapOf(w) : null;
      if (canClear && backToWork(w, sn)) return await finish();
      const boxOk = !!sn && L.promptBoxImages(sn, k, text || undefined).ok && (mode !== 'stopped' || L.stopScreenState(sn).key === false);
      const n = Date.now();
      const si = stopInfoOf(w);
      const ctx = mode === 'stopped' ? L.stopUpCtx(L.stoppedCtx(readCtxOf(w, n), si), si) : L.imgModeCtx(mode, readCtxOf(w, n));
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt: lastAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx, sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: lastN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return await finish();
      if (!(w.lastOutputAt < snapAt)) return await finish();
      try { TUI.write(w, '\r', 'read', term); } catch { return { ok: false, reason: 'img-unsent' }; }
      done(sn);
      break;
    }
    return { ok: true };
  } finally { freeFirst(w); }
}
// ---- 대화 기록 읽기(읽기 화면): <세션 값>.talk.jsonl -> { key, items, more }. mtime·size 가 같으면 캐시. 읽기는 비동기(최대 16MB) ----
let fakeTalk = null;
function fakeTalkRes() {
  if (!fakeTalk && (TEST_UI === 'readempty' || TEST_UI === 'start' || TEST_UI === 'spacesmeetread')) fakeTalk = { key: 'fake', items: [], more: false }; // 시험 전용: 대화가 빈 읽기 화면
  if (!fakeTalk && (TEST_UI === 'readsurf' || TEST_UI === 'readsurftop')) { // 시험 전용: 화면 블록이 든 답변 둘(지난 답변 하나, 마지막 답변 하나). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const prior = '가상 점검을 끝냈습니다. 요약을 화면으로 남깁니다.\n\n' + fence([
      'title: 지난 점검 요약', 'stat: 항목 수 | 12 | 점검함', 'stat: 오류 | 0', 'bar: 진행 | 3 / 4', 'kv: 구역 | 가', 'note: 나머지는 다음에 봅니다.',
      'choice: 지난 선택지입니다.', '- 지난 선택지 하나', '- 지난 선택지 둘', 'next: 지난 다음 질문']);
    const last = '이번 점검 결과입니다. 숫자와 결정할 일을 화면으로 정리했습니다.\n\n' + fence([
      'title: 가상 점검 결과', 'sub: 가상 구역 나를 오늘 한 번 훑은 결과입니다.',
      'stat: 시험 | 448 | 실패 0', 'stat: 스크립트 | 6 | 모두 통과', 'stat: 소요 | 12분', 'stat: 경고 | 2 | 확인 필요 | warn', 'stat: 열린 일 | 5',
      'section: 원인 후보 | 가능성이 높은 순서', 'card: 설정 누락 | 새 항목이 설정 파일에 없을 수 있습니다. | 설정', 'card: 오래된 캐시 | 이전 결과가 남아 같은 값이 보일 수 있습니다. | 캐시', 'card: 순서 문제 | 두 단계가 거꾸로 실행되었을 수 있습니다.', 'card: 이름 충돌 | 같은 이름의 두 항목이 서로 덮어쓸 수 있습니다. | 이름',
      'section: 진행 | 단계별 현황', 'bar: 구현 단계 | 6 / 6', 'bar: 실제 사용 확인 | 1 / 7', 'bar: 문서 | 40%',
      'kv: 구역 | 나', 'kv: 번호 | 0a1b2c3', 'kv: 상태 | 점검 중',
      'note: 시험 환경이 가상입니다.', 'warn: 새 상자는 아직 적용 전입니다.',
      'table: 남은 확인', '| 항목 | 상태 |', '|---|---|', '| 첫째 확인 | 확인 전 |', '| 둘째 확인 | 확인 전 |',
      'choice: 다음에 무엇을 할까요?', '- 다음 단계로 넘어가 줘', '- 남은 확인만 먼저 해 줘', '- 지금은 멈춰 줘',
      'next: 남은 위험을 자세히 알려 줘', 'next: 다음 범위를 다시 보여 줘']);
    const lines = [row(0, 'user', '이번 구역을 점검해 줘.'), row(1, 'assistant', prior), row(2, 'user', '결과를 한 화면으로 보여 줘.'), row(3, 'assistant', last)];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readmermaid' || TEST_UI === 'readmermaidbig')) { // 시험 전용: mermaid 코드 블록 셋(시퀀스 그림, 순서도, 문법이 틀린 블록)이 든 답변. 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```mermaid\n' + lines.join('\n') + '\n```\n';
    const seq = fence([
      'sequenceDiagram', '  participant U as 사용자', '  participant A as 앱', '  participant H as 훅', '  participant S as 저장소', '  participant R as 검토자',
      '  U->>A: 질문 입력', '  A->>H: 기록 요청', '  rect rgb(255, 243, 191)', '  loop 항목마다', '    H->>S: 한 줄 덧붙이기', '    S-->>H: 완료', '  end', '  end',
      '  Note over H,S: 기록은 훅만 쓴다', '  H-->>A: 기록 끝', '  A->>R: 검토 요청', '  R-->>U: 결과 알림']);
    const flow = fence([
      'flowchart TD', '  A[시작] --> B{입력이 비었나}', '  B -- 예 --> C[안내를 보인다]', '  B -- 아니오 --> D[글을 정리한다]',
      '  D --> E{16000자 이하인가}', '  E -- 예 --> F[보낸다]', '  E -- 아니오 --> G[거부한다]', '  C --> H[끝]', '  F --> H', '  G --> H', '  style F fill:#d3f9d8,stroke:#2f9e44', '  style G fill:#5c1a1a']);
    const bad = fence(['flowchart TD', '  A[시작] --> --> B{', '  B ---> ((']);
    const a1 = '가상 흐름을 그림으로 정리했습니다. 먼저 시퀀스 그림입니다.\n\n' + seq + '\n다음은 순서도입니다.\n\n' + flow + '\n마지막은 문법이 틀린 블록입니다. 코드로 보여야 합니다.\n\n' + bad;
    const lines = [row(0, 'user', '흐름을 그림으로 보여 줘.'), row(1, 'assistant', a1)];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen')) { // 시험 전용: 새 답변 형식(§27)의 "작업 결과 보고". readsurfsteopen 은 첫 closed 구역을 펼친 채로 그린다. 데이터는 모두 가상이다(지명·회사·제품 이름 없음)
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const a = '정리는 끝났지만 실제 장비에서는 아직 돌려 보지 못했습니다.\n\n' + fence([
      'title: 정리는 끝났고 확인 못 한 것이 둘 있다', 'sub: 가상 구역 나의 설정 파일 정리 결과입니다.',
      'stat: 바꾼 파일 | 14개 | 모두 저장됨', 'stat: 시험 | 448개 | 실패 0 | up', 'stat: 걸린 시간 | 12분 | 지난번보다 짧음',
      'check: no | 실제 장비에서 실행 | 가상 환경만 있음', 'check: no | 오래된 설정 파일 읽기 | 파일 형식이 달라 열지 못함', 'check: skip | 문서 갱신 | 요청 범위 밖',
      'warn: 오래된 설정 파일은 새 판에서 읽히지 않는다 | 이전 판에서 만든 파일을 그대로 쓸 때', 'warn: 이름이 같은 두 항목 중 하나가 사라질 수 있다 | 두 구역을 한꺼번에 합칠 때',
      'section: 바꾼 항목 | 판정에 영향 없음 | closed',
      'card: 설정 읽기 | 새 판은 예전 파일을 읽을 때 빈 칸을 기본값으로 채웁니다. | 안전', 'card: 이름 규칙 | 이름이 겹치면 뒤에 오는 항목이 앞의 항목을 덮어씁니다. | 주의', 'card: 캐시 비우기 | 시작할 때 한 번만 비우므로 실행 중에는 옛 값이 남습니다. | 캐시',
      'section: 시험 기록 | 통과한 시험의 범위 | closed',
      'card: 단위 시험 | 448개를 돌렸고 실패는 없었습니다. | 통과', 'card: 연결 시험 | 가상 서버로만 돌려서 실제 연결은 보지 못했습니다. | 미확인',
      'choice: 다음에 무엇을 할까요?', '- 장비에서 실행해 줘', '- 문서도 고쳐 줘', '- 여기서 마무리해 줘']);
    const r = L.talkParse([row(0, 'user', '방금 정리한 설정의 작업 결과를 보고해 줘.'), row(1, 'assistant', a)].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx')) { // 시험 전용: 질문에 맞게 고른 항목(수치 카드·strip·range·bars·line·table)이 든 답변. 데이터는 모두 가상이다(지명·회사·사람 이름 없음)
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const wx = TEST_UI === 'readsurfwx';
    const q = wx ? '가상 도시 하나시의 이번 주 날씨를 알려 줘.' : '가상 지역 둘레의 집값 추이를 알려 줘.';
    const a = wx ? '하나시는 주 초반에 맑고 주 중반에 비가 옵니다. 일주일 흐름을 화면으로 정리했습니다.\n\n' + fence([
      'title: 하나시 이번 주 날씨', 'sub: 가상 데이터입니다. 월요일부터 일요일까지입니다.',
      'stat: 오늘 | 21도 | 맑음', 'stat: 최고 | 27도 | 금요일 | up', 'stat: 최저 | 9도 | 수요일 | down', 'stat: 비 올 확률 | 70% | 목요일 | flat',
      'section: 요일별 | 하루씩 나열',
      'strip: 월 | 21도 | 맑음 | sun', 'strip: 화 | 22도 | 구름 | cloud', 'strip: 수 | 17도 | 비 | rain', 'strip: 목 | 15도 | 강한 비 | storm', 'strip: 금 | 27도 | 바람 | wind', 'strip: 토 | 24도 | 안개 | fog', 'strip: 일 | 12도 | 밤에 눈 | snow', 'strip: 다음 월 | 20도 | 맑음 | moon',
      'section: 일 최저~최고 기온 | 단위는 도입니다',
      'range: 월 | 12 | 21 | sun', 'range: 화 | 13 | 22 | cloud', 'range: 수 | 9 | 17 | rain', 'range: 목 | 10 | 15 | storm', 'range: 금 | 14 | 27 | wind',
      'bars: 요일별 강수량 | mm', '- 월 | 0', '- 화 | 1.5', '- 수 | 12', '- 목 | 34.5', '- 금 | 3', '- 토 | 0', '- 일 | 6',
      'next: 우산이 필요한 날만 알려 줘']) : '둘레 지역 집값은 최근 7개월 동안 꾸준히 올랐습니다. 추이를 화면으로 정리했습니다.\n\n' + fence([
      'title: 둘레 지역 집값 추이', 'sub: 가상 데이터입니다. 평균 매매가 지수입니다.',
      'stat: 평균 지수 | 112.4 | 지난달보다 1.8 | up', 'stat: 거래량 | 340건 | 지난달보다 22건 | down', 'stat: 전세 지수 | 98.0 | 변화 없음 | flat', 'stat: 매물 | 1,250건 | 지난달 대비',
      'line: 월별 평균 매매가 지수 | 지수', '- 4월 | 104.2', '- 5월 | 105.9', '- 6월 | 107.1', '- 7월 | 108.8', '- 8월 | 109.5', '- 9월 | 110.6', '- 10월 | 112.4',
      'bars: 구역별 거래액 | 원', '- 가구역 | 987654321000', '- 나구역 | 123456789000', '- 다구역 | 45678901234', '- 라구역 | 9876543210', '- 마구역 | 1234567', '- 바구역 | 98765',
      'bars: 열여덟 구간 거래 건수 | 건', ...Array.from({ length: 18 }, (_, k) => '- 구간' + (k + 1) + ' | ' + (100 + k * 37)),
      'table: 구역별 현황', '| 구역 | 지수 | 변화 | 거래량 |', '|---|---:|---:|---:|', '| 가구역 | 115.0 | 2.1 | 120 |', '| 나구역 | 110.3 | 1.5 | 140 |', '| 다구역 | 111.9 | 1.7 | 80 |',
      'warn: 지수는 가상 값이며 실제 시세가 아닙니다.', 'next: 구역별 변화를 자세히 알려 줘']);
    const r = L.talkParse([row(0, 'user', q), row(1, 'assistant', a)].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && TEST_UI === 'readlivedone') { // 시험 전용: 턴이 끝난 대화(마지막 항목이 답변). 질문 82초 뒤에 답변. 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 300; const row = (at, role, text) => JSON.stringify({ v: 1, at, role, text });
    const r = L.talkParse([row(t0, 'user', '가상 구역의 점검 목록을 만들어 줘.'), row(t0 + 20, 'assistant', '## 점검 목록\n\n- 첫째 구역\n'), row(t0 + 100, 'user', '둘째 구역의 항목을 확인해 줘.'), JSON.stringify({ v: 1, at: t0 + 130, role: 'mark', kind: 'ask', qa: [{ q: '둘째 구역에서 어느 항목부터 볼까요?', a: '출입문 (권장)' }, { q: '결과를 어디에 적을까요?', a: '점검 목록 문서에 바로 적는다' }] }), row(t0 + 182, 'assistant', '## 결과\n\n- 둘째 구역: 이상 없음\n')].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more, marks: r.marks };
  }
  if (!fakeTalk && TEST_UI === 'readbg') { // 시험 전용: 에이전트 보고·끝남 알림·명령 알림이 든 대화(R37)와 작업 중인 에이전트(R44). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 900; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 30, role, text });
    const rep = (id, body) => '<agent-message from="' + id + '">\n[Subagent hand-back] The text below is the final report of a subagent this session delegated to.\n' + body.split('\n').map((l) => '  ' + l).join('\n') + '\n</agent-message>';
    const tn = (id, sum, extra) => '<task-notification>\n<task-id>' + id + '</task-id>\n<status>completed</status>\n<summary>' + sum + '</summary>\n' + (extra || '') + '</task-notification>';
    const r = L.talkParse([
      row(0, 'user', '네 구역을 에이전트 넷에게 나눠 점검해 줘.'),
      row(1, 'assistant', '네 구역을 에이전트 넷에게 나눠 맡겼습니다. 보고가 오면 모아 드리겠습니다.'),
      row(2, 'user', rep('a0001aa', '## 첫째 구역 점검\n\n- 항목 12개 중 **11개 통과**\n- 하나는 `sample/첫째.md` 의 날짜가 비어 있음')),
      row(3, 'user', tn('a0001aa', 'Agent "첫째 구역 점검" finished')),
      row(4, 'user', rep('a0002bb', '둘째 구역은 모두 통과했습니다. 바꿀 것이 없습니다.')),
      row(5, 'user', tn('a0002bb', 'Agent "둘째 구역 점검" finished')),
      row(6, 'user', tn('b9xq', 'Background command "가상 점검 스크립트 실행" completed (exit code 0)')),
      row(7, 'assistant', '두 구역의 보고를 받았습니다. 나머지 셋은 아직 작업 중입니다.'),
    ].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && TEST_UI === 'readkids') { // 시험 전용: 답 위의 하위 세션 라벨(child R41). 하나·여럿·완료·긴 제목. 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const r = L.talkParse([row(0, 'user', '독서 모임 안내문은 어디까지 됐어?'), row(1, 'assistant', '초안을 마쳤어요. 날짜와 장소만 정하면 바로 보낼 수 있어요.'), row(2, 'user', '좋아. 나머지도 진행해 줘.'), row(3, 'assistant', '세 가지를 모두 맡겼어요. 끝나는 대로 결과를 알려 드릴게요.'),
      row(4, 'user', '사진 정리는 끝났어?'), row(5, 'assistant', '네, 끝났어요. 겹치는 사진 12장은 따로 모아 두었어요.'), row(6, 'user', '고마워. 오늘 날씨는 어때?'), row(7, 'assistant', '맑고 조금 쌀쌀해요.')].join('\n'));
    const at = (i) => (t0 + i * 60) * 1000;
    fakeTalk = { key: 'fake', items: r.items, more: r.more, kids: [{ id: 'kid-0001', title: '독서 모임 안내문 쓰기', done: false }, { id: 'kid-0002', title: '사진 폴더 정리', done: true }, { id: 'kid-0003', title: '가을 여행 일정과 숙소 후보를 비교해서 한 장으로 정리하고 예산까지 다시 계산하기', done: false }],
      turns: [{ at: at(0), k: 'report', ids: ['kid-0001'] }, { at: at(3) - 5000, k: 'tell', ids: ['kid-0003'] }, { at: at(3) - 4000, k: 'tell', ids: ['kid-0001'] }, { at: at(3) - 3000, k: 'tell', ids: ['kid-0002'] }, { at: at(5) - 3000, k: 'read', ids: ['kid-0002'] }] };
  }
  if (!fakeTalk && (TEST_UI === 'readsurflive' || TEST_UI === 'readsask' || TEST_UI === 'readconn')) { // 시험 전용: 끝난 턴 하나(서피스는 확인 안 됨으로 굳음)와 진행 중인 턴 하나(서피스가 시간에 따라 바뀜). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const r = L.talkParse([row(0, 'user', '가상 구역을 점검해 줘.'), row(1, 'assistant', '점검을 마쳤습니다. 가상 구역 두 곳을 확인했습니다.'), row(2, 'user', '이어서 빌드하고 시험까지 돌려 줘.')].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readlive' || TEST_UI === 'readbusy' || TEST_UI === 'readqueue' || TEST_UI === 'readstop')) { // readbusy·readstop 도 같은 가짜 대화(작업 중) // 시험 전용: 마지막 항목이 답 없는 질문인 대화(턴 도중). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - (FAKE_BUILD ? 122 : 600); const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text }); // FAKE_BUILD: 마지막 질문이 방금 보낸 것으로 보인다
    const r = L.talkParse([row(0, 'user', '가상 구역의 점검 목록을 만들어 줘.'), row(1, 'assistant', '## 점검 목록\n\n- 첫째 구역\n- 둘째 구역\n'), row(2, 'user', '둘째 구역의 항목을 하나씩 확인하고 결과를 알려 줘.')].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk) {
    const t0 =Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const lines = [
      row(0, 'user', '이번 주 독서 모임 준비 상황을 정리해 줘.'),
      row(1, 'assistant', '## 준비 현황\n\n**진행 중**인 일은 세 가지입니다. 먼저 `모임표.txt` 를 확인했습니다.\n\n- 장소 예약: 완료\n- 간식 주문: 대기\n- 발제문 공유: 초안 작성 중\n\n| 항목 | 담당 | 남은 일수 |\n|---|---|---:|\n| 장소 | 총무 | 0 |\n| 간식 | 살림 | 2 |\n| 발제문 | 발제자 | 12 |\n'),
      row(2, 'user', '발제문 마감을 줄이려면 어떻게 해야 해?'),
      row(3, 'assistant', '### 제안\n\n마감을 앞당기려면 **초안 공유 날짜**부터 정하세요.\n\n1. 초안을 이틀 안에 올린다\n2. 댓글은 하루 동안만 받는다\n3. 최종본을 고정한다\n\n공유 글 양식은 아래와 같습니다.\n\n```text\n제목: 이번 주 발제문\n마감: 목요일 저녁\n```\n'),
      row(4, 'user', '간식 예산도 표로 보여 줘.'),
      row(5, 'assistant', '<!-- maru-react: 👍 -->\n## 간식 예산\n\n합계는 **38,000원**이고 `예산.csv` 기준입니다.\n\n| 품목 | 수량 | 금액 |\n|---|---:|---:|\n| 차 | 6 | 12,000 |\n| 쿠키 | 4 | 14,000 |\n| 과일 | 2 | 12,000 |\n\n- 남는 돈: 2,000원\n- 다음 모임에 이월\n\n```text\n합계 = 12000 + 14000 + 12000\n```\n'),
    ];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (fakeTalk && !fakeTalk.openDone) { fakeTalk.openDone = true; for (const { piece } of L.readPathPieces(fakeTalk.items, L.READ_OPEN_MAX)) piece.o = '0'.repeat(24); } // 시험 전용: 경로 단추의 모양만 본다(눌러도 열지 않는다)
  return fakeTalk;
}
const talkInflight = new Map(); // 작업 공간 id -> { sid, job }: 진행 중인 읽기. 같은 세션 값의 겹친 호출만 한 번 읽는 것을 나눠 쓴다(job 은 호출자와 무관한 { key, res } 를 돌려준다)
async function readTalk(w, key) {
  const empty = { key: '', items: [], more: false };
  if (FAKE_TALK) { const f = fakeBuildDone() || fakeTalkRes(); return key === f.key ? { key: f.key, same: true } : f; }
  const sid = ST.talkSid(w); const file = talkFileOf(sid, w.space); if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return empty;
  const answer = (k, res) => (L.talkSame(key, k) ? { key: k, same: true } : { key: k, items: res.items, more: res.more, marks: Array.isArray(res.marks) ? res.marks : [] }); // 호출자마다 자기 key 로 판정
  try {
    const ls = await fs.promises.lstat(file); // 없으면 던진다
    if (!ls.isFile() || ls.size > L.TALK_FILE_MAX) return empty;
    const c = talkCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return answer(c.key, c.res);
    const inf = talkInflight.get(w.id);
    if (inf && inf.sid === sid) { const r = await inf.job; return r ? answer(r.key, r.res) : empty; }
    const job = (async () => {
      let fh = null;
      try {
        // O_NONBLOCK: lstat 과 open 사이에 파일이 FIFO 로 바뀌어도 open 이 막히지 않는다
        fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)); // 링크를 따라가지 않는다
        const st = await fh.stat(); // 읽는 파일 자체의 크기·시각(위 lstat 이후 바뀌었을 수 있다)
        if (!st.isFile() || st.size > L.TALK_FILE_MAX) return null;
        const text = await fh.readFile({ encoding: 'utf8' });
        const res = L.talkParse(text); const k = L.talkKey(sid, st.mtimeMs, st.size);
        require('./files').sinceNote(w, sid, L.talkFirstAt(text));
        try { await SYS.openAnnotate(w, res.items); } catch { /* 경로 단추 없이 그린다 */ }
        if (wss.get(w.id) === w && ST.talkSid(w) === sid) talkCache.set(w.id, { sid, mtime: st.mtimeMs, size: st.size, key: k, res });
        return { key: k, res };
      } finally { if (fh) { try { await fh.close(); } catch { /* 무시 */ } } }
    })();
    const rec = { sid, job }; talkInflight.set(w.id, rec);
    try { const r = await job; return r ? answer(r.key, r.res) : empty; } finally { if (talkInflight.get(w.id) === rec) talkInflight.delete(w.id); }
  } catch { return empty; } // 파일 없음·읽기 실패
}
// ---- 살아 있는 읽기 화면(maru-surf/1, docs/specs/live-surface.md): <MARU_APP_SESSION>.surf.jsonl 을 읽어 턴마다 서피스 스냅숏을 만든다 ----
const SURF_FILE_MAX = 1 << 20;
const SURF_TURNS_MAX = 20;
const surfCache = new Map(); // 작업 공간 id -> { sid, mtime, size, tkey, out }
// 턴 목록: 질문 항목마다 [그 질문 시각, 다음 질문 시각) 의 창과 끝났는지(답변 항목이 있거나 다음 질문이 있음)
function surfTurnsOf(items) {
  const turns = []; const us = [];
  // 턴 경계: 사용자가 쓴 질문만(알림 줄 sys 는 빼고). 앞 턴에 답변이 아직 없으면 끼워 넣은 글로 보고 경계로 삼지 않는다(진행 중인 서피스가 굳지 않게)
  items.forEach((it, i) => {
    if (!it || it.role !== 'user' || it.sys || !Number.isFinite(it.at)) return;
    if (us.length && !items.slice(us[us.length - 1] + 1, i).some((x) => x && x.role === 'assistant')) return;
    us.push(i);
  });
  us.forEach((i, k) => {
    const j = k + 1 < us.length ? us[k + 1] : items.length;
    const done = k + 1 < us.length || items.slice(i + 1, j).some((x) => x && x.role === 'assistant');
    turns.push({ at: items[i].at, since: items[i].at * 1000, until: k + 1 < us.length ? items[j].at * 1000 : Infinity, done });
  });
  return turns.slice(-SURF_TURNS_MAX);
}
// kids: Map(하위 세션 id -> { done, startStuck }) 이 작업 공간의 하위 세션. 턴이 끝났을 때 `ws-` 로 시작하는 task 는 열린 하위 세션(ws-<id>)일 때만 살리고, 그 밖의 task 는 예전처럼 6시간 살린다(R25)
function surfOut(ops, items, acts, kids) {
  const out = []; const now = Date.now(); const notes = L.talkTaskNotes(items); const used = new Set(); // 알림 하나는 한 줄에만(턴을 넘어서도)
  const keepTask = L.surfTaskKeep({ kids: kids instanceof Map ? kids : new Map(), stuckNote: WS.tr('surf.kid.stuck') });
  for (const t of surfTurnsOf(items)) {
    let snap = L.surfDedupe(L.surfBuild(ops, t.since, t.until), ops); // R31: 한 턴에 계획 체크리스트는 마지막 것 하나만
    const modelBg = snap.surfaces.some((sf) => sf.s === L.SURFP_APP_BG || sf.parts.some((p) => p.t === 'steps' && p.items.some((i) => i.task)));
    const appBg = modelBg ? null : L.surfAppBg(acts, notes, t.since, t.until, now, used); // R27: 모델이 작업 id 목록을 그렸으면 앱은 따로 그리지 않는다
    if (!snap.surfaces.length && !appBg) continue;
    const tasks = L.talkTaskStates(items.filter((x) => x && Number.isFinite(x.at) && x.at * 1000 >= t.since)); // 그 질문 뒤에 온 알림만(옛 실행의 같은 id 로 거짓 체크하지 않게)
    snap = L.surfSettle(L.surfLate(snap, ops, t.until), tasks); // R25: 백그라운드 서피스는 뒤 턴의 patch·끝남 알림까지 받는다
    if (t.done) snap = L.surfFreeze(snap, now - t.since < L.SURFP_BG_TTL_MS ? keepTask : false);
    if (appBg) snap = Object.assign({}, snap, { surfaces: snap.surfaces.concat([appBg]) }); // 앱이 만든 목록은 굳히지 않는다(상태를 알림으로만 정한다)
    out.push({ at: t.at, snap });
  }
  return out;
}
let fakeSurfT0 = 0;
function fakeSurfOut(items) { // 시험 전용(MARU_APP_UI=readsurflive): 지어낸 op 열을 시간에 맞춰 재생한다. 디스크를 읽지 않는다
  if (!(TEST_UI === 'readsurflive' || TEST_UI === 'readsask' || TEST_UI === 'readconn')) return [];
  if (!fakeSurfT0) fakeSurfT0 = Date.now();
  const el = Date.now() - fakeSurfT0;
  const us = items.filter((x) => x && x.role === 'user');
  if (us.length < 2) return [];
  const u1 = us[0].at * 1000; const u2 = us[1].at * 1000;
  const put = (s, at, parts, title) => JSON.stringify({ v: 1, op: 'put', s, at, title, parts });
  const patch = (s, at, patches) => JSON.stringify({ v: 1, op: 'patch', s, at, patches });
  const steps1 = [{ id: 'build', label: '빌드', state: 'run' }, { id: 'test', label: '시험', state: 'wait' }, { id: 'ship', label: '배포 준비', state: 'wait' }];
  const lines = [JSON.stringify({ v: 1, op: 'hello', pid: 1, at: u1 }), put('main', u1 + 1000, [{ id: 'plan', t: 'steps', title: '이전 작업', items: steps1 }], '가상 점검'), patch('main', u1 + 2000, [{ id: 'plan.build', set: { state: 'ok', note: '12초' } }, { id: 'plan.test', set: { state: 'run' } }])];
  const steps2 = [{ id: 'build', label: '빌드', state: 'run' }, { id: 'test', label: '시험', state: 'wait' }, { id: 'lint', label: '문법 검사', state: 'wait' }, { id: 'ship', label: '배포 준비', state: 'wait' }];
  lines.push(put('main', u2 + 1, [{ id: 'plan', t: 'steps', title: '작업 단계', items: steps2 }, { id: 'n1', t: 'note', text: '시험은 가상 데이터로만 돕니다.' },
    { id: 'done', t: 'stat', label: '통과한 시험', value: '0', note: '목표 120', trend: 'flat' },
    { id: 'tbl', t: 'table', title: '파일별 시간', head: ['파일', '초'], rows: [['a.js', '1.2'], ['b.js', '3.4']], align: [null, 'right'] },
    { id: 'ch', t: 'chart', kind: 'line', title: '시험 시간', unit: '초', points: [{ label: '1', value: 4 }, { label: '2', value: 3 }, { label: '3', value: 5 }] },
    { id: 'chk', t: 'check', items: [{ id: 'lint', state: 'no', label: '문법 검사', why: '아직 안 돌렸습니다' }, { id: 'sec', state: 'skip', label: '보안 점검' }] }], '가상 작업'));
  if (el > 3000) lines.push(patch('main', u2 + 2, [{ id: 'plan.build', set: { state: 'ok', note: '12초' } }, { id: 'plan.test', set: { state: 'run' } }, { id: 'done', set: { value: '64', trend: 'up' } }]));
  if (el > 5000) lines.push(put('side', u2 + 4, [{ id: 'cov', t: 'stat', label: '덮은 줄', value: '82%', trend: 'up' }, { id: 'nx', t: 'card', title: '다음 할 일', desc: '실패한 시험 2개를 고칩니다' }, { id: 'n2', t: 'note', text: '새 부품은 윤곽이 먼저 그려집니다.' }], '중간 결과')); // 중간에 새 서피스가 놓이는 연출(윤곽 → 채움)
  if (el > 7000) lines.push(patch('main', u2 + 3, [{ id: 'plan.test', set: { state: 'fail', note: '2개 실패' } }, { id: 'plan.lint', set: { state: 'skip' } }, { id: 'done', set: { value: '118', note: '2개 실패', trend: 'warn' } }, { id: 'chk.lint', set: { state: 'ok', why: '오류 없음' } }]));
  return surfOut(L.surfOpsOf(lines.join('\n')), items);
}
// @MX:ANCHOR [live-surf-watch] R24 작업 공간의 surf 파일 변경을 폴더 감시로 알아(80ms 묶음) 렌더러에 surf:changed 를 보낸다. 세션이 바뀌면 다시 걸고 작업 공간이 닫히면 푼다
// @MX:SPEC docs/specs/live-surface.md
const surfWatches = new Map(); // 작업 공간 id -> { sid, watcher, timer }
// 닫은 작업 공간: 감시를 멈추고 그 작업 공간의 캐시를 지운다(wss.delete 하는 곳이 부른다)
function forgetWs(id) { surfWatchDrop(id); talkTailCache.delete(id); cmdCache.delete(id); surfCache.delete(id); }
function surfWatchDrop(id) {
  const e = surfWatches.get(id); if (!e) return;
  surfWatches.delete(id);
  try { clearTimeout(e.timer); } catch { /* 무시 */ }
  try { if (e.watcher) e.watcher.close(); } catch { /* 무시 */ }
}
function surfWatchEnsure(w, dir) {
  const old = surfWatches.get(w.id);
  if (old && old.sid === w.sessionId) return; // 같은 세션이면 그대로(못 건 것도 다시 시도하지 않는다: 1초 poll 만 쓴다)
  surfWatchDrop(w.id);
  const e = { sid: w.sessionId, watcher: null, timer: null };
  surfWatches.set(w.id, e);
  const name = w.sessionId + '.surf.jsonl';
  try {
    e.watcher = fs.watch(dir, { persistent: false }, (_ev, fname) => { // 파일이 아직 없을 수 있어 폴더를 본다
      if (String(fname || '') !== name) return;
      if (wss.get(w.id) !== w) { surfWatchDrop(w.id); return; }
      if (e.timer) return;
      e.timer = setTimeout(() => {
        e.timer = null;
        try { if (S.win && !S.win.isDestroyed()) S.win.webContents.send('surf:changed', w.id); } catch { /* 무시 */ }
      }, 80);
    });
    e.watcher.on('error', () => surfWatchDrop(w.id));
  } catch { e.watcher = null; }
}
// @MX:ANCHOR [live-surf-main] 작업 공간의 surf 파일을 안전하게 읽고(링크·소유·크기·pid 조상 확인) 턴마다 스냅숏을 만든다
// @MX:SPEC docs/specs/live-surface.md
// @MX:WARN 첫 줄 hello 의 pid 가 그 작업 공간 pty 의 후손일 때만 믿는다
// @MX:REASON 확인하지 않으면 같은 계정의 다른 프로세스가 쓴 파일이 에이전트가 만든 화면으로 보인다
async function readSurfOf(w, items) {
  try {
    if (!w || !Array.isArray(items) || !items.length) return [];
    if (FAKE_TALK) return fakeSurfOut(items);
    if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || !ROOT || !w.term || !L.isSessionId(w.sessionId)) return [];
    const dir = STATE_DIR(w.space); const file = path.join(dir, w.sessionId + '.surf.jsonl');
    surfWatchEnsure(w, dir);
    const ds = await fs.promises.lstat(dir); if (!ds.isDirectory()) return [];
    const act = actItemsOf(w); // R27: 백그라운드 호출(bg)은 서피스 파일이 없어도 앱이 진행 목록으로 그린다
    let ls = null; try { ls = await fs.promises.lstat(file); } catch { ls = null; } // 없으면 모델 서피스 없이 진행 목록만
    const me = typeof process.getuid === 'function' ? process.getuid() : null;
    if (ls && (!ls.isFile() || ls.size > SURF_FILE_MAX || (me !== null && ls.uid !== me))) ls = null;
    const last = items[items.length - 1];
    const kids = new Map(); for (const k of wss.values()) if (k.parentId === w.id) kids.set(k.id, { done: k.done === true, startStuck: k.startStuck === true });
    const kidKey = [...kids].map(([id, k]) => id + (k.done ? 'd' : '') + (k.startStuck ? 's' : '')).join(',');
    const tkey = items.length + ':' + last.role + ':' + last.at + ':' + (w.term ? w.term.pid : 0) + ':' + Math.floor(Date.now() / 600000) + ':' + act.key + ':' + kidKey + ':' + WS.curLang(); // 10분마다 다시 만든다(R25 의 6시간 굳히기가 대화가 멈춰도 걸리게)
    const c = surfCache.get(w.id);
    if (c && c.sid === w.sessionId && c.mtime === (ls ? ls.mtimeMs : -1) && c.size === (ls ? ls.size : -1) && c.tkey === tkey) return c.out;
    let ops = [];
    if (ls) {
      let text = '';
      const fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
      try {
        const st = await fh.stat();
        if (st.isFile() && st.size <= SURF_FILE_MAX && (me === null || st.uid === me)) text = await fh.readFile({ encoding: 'utf8' });
      } finally { try { await fh.close(); } catch { /* 무시 */ } }
      const hello = L.surfHelloOf(text);
      if (hello) {
        const target = w.term.pid; const vk = hello.pid + ':' + hello.at;
        const v = w.surfVerify;
        let ok;
        if (v && v.key === vk && v.target === target) ok = v.ok;
        else { ok = await ASK.askAncestorWalk(hello.pid, target); w.surfVerify = { key: vk, target, ok }; } // hello 마다 한 번만 확인한다
        if (ok) ops = L.surfOpsOf(text);
      }
    }
    const out = surfOut(ops, items, act.items, kids);
    if (wss.get(w.id) === w) surfCache.set(w.id, { sid: w.sessionId, mtime: ls ? ls.mtimeMs : -1, size: ls ? ls.size : -1, tkey, out });
    return out;
  } catch { return []; } // 읽기 실패
}
// 이 총괄의 턴 기록(reports/<총괄>/turns.jsonl, child.py kid_turn 이 쓴다)과 지금 하위 세션 목록으로 답마다의 라벨을 만든다. 하위 세션의 대화면 빈 목록
const kidTurnCache = new Map(); // 작업 공간 id -> { mtime, size, turns }
async function kidLabelsOf(w, items) {
  if (FAKE_TALK) return TEST_UI === 'readkids' && fakeTalk ? L.kidLabels(items, fakeTalk.turns, fakeTalk.kids) : [];
  if (w.parentId || w.origin === 'child') return [];
  const kids = [...wss.values()].filter((x) => x.parentId === w.id).map((x) => ({ id: x.id, title: x.title, done: x.done === true }));
  if (!kids.length) return [];
  let turns = [];
  try {
    const file = path.join(STATE_DIR(w.space), 'reports', w.id, 'turns.jsonl'); const st = await fs.promises.lstat(file); const c = kidTurnCache.get(w.id);
    if (c && c.mtime === st.mtimeMs && c.size === st.size) turns = c.turns;
    else if (st.isFile() && st.uid === process.getuid() && st.size <= 256 * 1024) { turns = L.kidTurnParse(await fs.promises.readFile(file, { encoding: 'utf8', flag: fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0) })); kidTurnCache.set(w.id, { mtime: st.mtimeMs, size: st.size, turns }); }
  } catch { turns = []; } // 기록이 없으면 답의 표지만 본다
  return L.kidLabels(items, turns, kids);
}
// @MX:ANCHOR [read-talk-get] 기록 파일을 읽어 렌더러에 넘긴다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('talk:get', async (e, arg) => {
  const empty = { key: '', items: [], more: false };
  const w = arg && typeof arg === 'object' ? SYS.wsFrom(e, arg.id) : null;
  if (!w) return empty;
  const key = typeof arg.key === 'string' && arg.key.length <= 160 ? arg.key : '';
  let ctx = null; try { const c0 = ST.ctxOf(w); ctx = L.ctxView(c0, { now: Date.now(), startAt: w.ptyStartAt }); const sl = ctx ? ST.sessLive(w) : null; if (ctx && sl && sl.source === 'clear' && Number.isFinite(sl.at) && sl.at > c0.at) ctx = { ...ctx, pct: 0, level: 'low', tok: ctx.tok === null ? null : 0 }; } catch { ctx = null; } // /clear 뒤 새 값이 오기 전에는 앞 대화의 값을 보이지 않는다 // 컨텍스트 사용량: 대화가 그대로(same)여도 매번 같이 준다
  let git = null; try { git = ST.gitOf(w); } catch { git = null; } // 세션이 있는 폴더의 git 브랜치(없으면 null: 화면이 숨긴다)
  let model = ''; try { model = ST.readModelOf(w); } catch { model = ''; } // 모델 표시(없으면 빈 글: 화면이 숨긴다)
  let res; try { res = await readTalk(w, key); } catch { return { ...empty, ctx, git, model }; }
  // 답이 끝나기 전의 마루 반응(R42): 마지막 항목이 질문일 때만 대화 기록에서 찾는다(같은 key 의 답에도 실어 렌더러가 칩만 고친다)
  let live = '';
  try {
    const c = talkCache.get(w.id); const items = Array.isArray(res.items) ? res.items : (c && c.key === res.key ? c.res.items : null);
    const last = items && items.length ? items[items.length - 1] : null;
    if (last && last.role === 'user' && Number.isFinite(last.at)) live = ST.readLiveReactOf(w, last.at * 1000);
  } catch { live = ''; }
  let surf = []; // 살아 있는 화면: 대화가 그대로(same)여도 표 위의 항목으로 매번 만든다(파일 mtime·크기로 캐시)
  try {
    const c = talkCache.get(w.id); const items = Array.isArray(res.items) ? res.items : (c && c.key === res.key ? c.res.items : (FAKE_TALK && fakeTalk ? fakeTalk.items : null));
    if (items) surf = await readSurfOf(w, items);
  } catch { surf = []; }
  let kids = []; // 총괄 답 위의 하위 세션 라벨(child R41): 제목·완료가 바뀌므로 대화가 그대로여도 매번 만든다
  try {
    const c = talkCache.get(w.id); const items = Array.isArray(res.items) ? res.items : (c && c.key === res.key ? c.res.items : (FAKE_TALK && fakeTalk ? fakeTalk.items : null));
    if (items) kids = await kidLabelsOf(w, items);
  } catch { kids = []; }
  return { ...res, ctx, git, model, live, surf, kids };
});
// ---- 사용자 말풍선의 그림(읽기 화면): 훅 기록이 가리키는 대화 기록(.jsonl)에서 그림 n 을 찾아 PNG data: 글로 돌려준다 ----
// 렌더러는 작업 공간 id·그림 번호·말풍선 시각·크기 종류만 준다(경로는 받지 않는다). 대화 기록은 ~/.claude/projects 아래의 보통 .jsonl 파일일 때만 읽는다
// 풀기 전에 머리의 가로×세로로 거르고(붙여넣기와 같은 상한), nativeImage 로 다시 인코딩한 PNG 만 내보낸다(기록의 바이트를 그대로 내보내지 않는다)
const READ_IMG_FILE_MAX = 512 * 1024 * 1024; const READ_IMG_URL_MAX = L.READ_IMG_URL_MAX; const READ_IMG_BIG = 1600;
const READ_IMG_LINE_MAX = 4 * L.READ_IMG_DATA_MAX; const READ_IMG_ROWS_MAX = 2000; const READ_IMG_CHUNK = 1024 * 1024;
const readImgThumbs = new Map(); const readImgBigs = new Map(); const readImgBusy = new Set();
const readImgIdx = new Map(); // 실제 경로 -> { ino, end(색인한 바이트), rows: [{ pos, len, at, ids }], job }
// 대화 기록에서 그림이 든 줄의 자리만 색인한다. 파일이 늘면 늘어난 부분만 읽는다. 한 줄이 READ_IMG_LINE_MAX 를 넘으면 그 줄은 들지 않고 건너뛴다
async function transcriptIndexScan(fh, idx, size) {
  const buf = Buffer.allocUnsafe(READ_IMG_CHUNK); const mark = Buffer.from('"imagePasteIds"');
  let off = idx.end; let start = idx.end; let held = []; let heldLen = 0; let over = false;
  while (off < size) {
    const { bytesRead } = await fh.read(buf, 0, Math.min(READ_IMG_CHUNK, size - off), off); if (!bytesRead) break;
    let s = 0;
    for (;;) {
      const nl = buf.indexOf(10, s); if (nl < 0 || nl >= bytesRead) break;
      const len = off + nl - start;
      if (!over && len <= READ_IMG_LINE_MAX) {
        const line = held.length ? Buffer.concat([...held, buf.subarray(s, nl)]) : buf.subarray(s, nl);
        if (line.indexOf(mark) >= 0) { const m = L.transcriptImageMeta(line.toString('utf8')); if (m) { idx.rows.push({ pos: start, len, at: m.at, ids: m.ids }); if (idx.rows.length > READ_IMG_ROWS_MAX) idx.rows.shift(); } }
      }
      held = []; heldLen = 0; over = false; s = nl + 1; start = off + s;
    }
    if (s < bytesRead && !over) { heldLen += bytesRead - s; if (heldLen > READ_IMG_LINE_MAX) { over = true; held = []; } else held.push(Buffer.from(buf.subarray(s, bytesRead))); }
    off += bytesRead;
  }
  idx.end = start; // 끝나지 않은 마지막 줄은 다음에 다시 읽는다
}
async function transcriptImage(file, n, at, w) {
  const real = await fs.promises.realpath(file);
  if (!L.pathInside(real, fs.realpathSync(path.join(require('./spaces').claudeDirFor(w && w.space), 'projects'))) || !real.endsWith('.jsonl')) return null;
  const fh = await fs.promises.open(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = await fh.stat(); if (!st.isFile() || st.size > READ_IMG_FILE_MAX) return null;
    let idx = readImgIdx.get(real);
    if (!idx || idx.ino !== st.ino || st.size < idx.end) { idx = { ino: st.ino, end: 0, rows: [], job: Promise.resolve() }; L.cachePut(readImgIdx, real, idx, 8); }
    const mine = idx; // 같은 파일의 색인은 한 번에 하나만 돈다
    mine.job = mine.job.then(() => (st.size > mine.end ? transcriptIndexScan(fh, mine, st.size) : null)).catch(() => {});
    await mine.job;
    const row = L.transcriptIndexPick(mine.rows, n, at); if (!row || row.len > READ_IMG_LINE_MAX) return null;
    const lb = Buffer.allocUnsafe(row.len); const { bytesRead } = await fh.read(lb, 0, row.len, row.pos); if (bytesRead !== row.len) return null;
    const c = L.transcriptImageOf(lb.toString('utf8'), n);
    return c && c.at === row.at ? c : null;
  } finally { try { await fh.close(); } catch { /* 무시 */ } }
}
ipcMain.handle('read:img', async (e, arg) => {
  const no = { ok: false };
  const w = arg && typeof arg === 'object' ? SYS.wsFrom(e, arg.id) : null;
  const n = w && Number.isInteger(arg.n) && arg.n >= 1 && arg.n <= 99999 ? arg.n : 0; const at = w && typeof arg.at === 'number' && Number.isFinite(arg.at) && arg.at > 0 ? Math.floor(arg.at) : 0; const big = !!w && arg.big === true;
  if (!w || !n || !at) return no;
  if (FAKE_TALK) return { ok: true, url: FAKE_THUMB, w: 64, h: 48 };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return no;
  let tp = null; try { const rec = ST.readAgentState(w); tp = rec && rec.transcript ? rec.transcript : (w.lastTranscript || null); } catch { tp = null; }
  // 이어 연 세션은 첫 글을 보내기 전에는 훅이 경로를 알리지 않는다. 그때는 세션 id 로 대화 기록 파일을 찾는다
  if (!tp) { try { const sid = OPEN.wsSessionUuid(w); const f = sid && typeof w.cwd === 'string' ? L.transcriptFind(OPEN.projectsDirs(w.space)[0], fs.realpathSync(w.cwd), sid, OPEN.decisionFs) : null; if (f && fs.lstatSync(f).isFile()) tp = f; } catch { tp = null; } }
  if (!tp) return no;
  const key = tp + '|' + n + '|' + at + '|' + (big ? 'b' : 't');
  const cache = big ? readImgBigs : readImgThumbs; const hit = cache.get(key); if (hit) return hit;
  if (readImgBusy.size >= 4 || readImgBusy.has(key)) return { ok: false, retry: true }; // 한꺼번에 많이 풀지 않는다(화면이 다시 묻는다)
  readImgBusy.add(key);
  try {
    const c = await transcriptImage(tp, n, at, w); if (!c) return no;
    const buf = Buffer.from(c.data, 'base64');
    const px = L.imgHeaderPixels(buf); if (px === null || !Number.isFinite(px) || px < 1 || px > PASTE_PIXELS_MAX) return no;
    let img = null; try { img = nativeImage.createFromBuffer(buf); } catch { img = null; }
    if (!img || img.isEmpty()) return no;
    const size = img.getSize(); if (!size || !(size.width > 0) || !(size.height > 0)) return no;
    let out = img;
    if (!big) { if (size.height > 144) out = img.resize({ height: 144 }); }
    else if (Math.max(size.width, size.height) > READ_IMG_BIG) out = size.width >= size.height ? img.resize({ width: READ_IMG_BIG }) : img.resize({ height: READ_IMG_BIG });
    let url = out.toDataURL();
    if (big && url.length > READ_IMG_URL_MAX) url = (size.width >= size.height ? img.resize({ width: 800 }) : img.resize({ height: 800 })).toDataURL(); // 너무 크면 한 번 더 줄인다
    if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,') || url.length > READ_IMG_URL_MAX) return no;
    const res = { ok: true, url, w: size.width, h: size.height };
    L.cachePut(cache, key, res, big ? 6 : 60); // 큰 그림과 작은 그림은 캐시를 따로 둔다(큰 그림은 6개까지)
    return res;
  } catch { return no; } finally { readImgBusy.delete(key); }
});
// ---- 활동 기록 읽기(읽기 화면 3부): <세션 값>.act.jsonl -> { key, items, more }. readTalk 과 같은 안전 장치(폴더·보통 파일·크기·O_NONBLOCK·캐시 key) ----
let fakeAct = null;
function fakeActRes() { // 시험 전용(MARU_APP_UI=readlive): 가상 활동 6개(끝남 4, 실패 1, 진행 중 1). 데이터는 모두 가상이다
  if (!fakeAct) {
    const t0 = Math.floor(Date.now() / 1000) - 90; let n = 0;
    const rec = (k, id, tool, extra) => JSON.stringify(Object.assign({ v: 1, at: t0 + (n++) * 5, k, id, tool }, extra));
    const lines = [
      rec('pre', 'a1', 'Read', { sum: 'sample/목록.txt' }), rec('post', 'a1', 'Read', { ms: 40 }),
      rec('pre', 'a2', 'Grep', { sum: '구역 둘째' }), rec('post', 'a2', 'Grep', { ms: 120 }),
      rec('pre', 'a3', 'Bash', { sum: '가상 점검 스크립트 실행' }), rec('post', 'a3', 'Bash', { ms: 8400, err: true }),
      rec('pre', 'a4', 'Edit', { sum: 'sample/결과.txt' }), rec('post', 'a4', 'Edit', { ms: 15 }),
      rec('pre', 'a5', 'WebFetch', { sum: 'docs.example.test' }), rec('post', 'a5', 'WebFetch', { ms: 950 }),
      rec('pre', 'a7', 'mcp__claude_ai_Notion__notion-update-page', { sum: '가상 점검 기록' }), rec('post', 'a7', 'mcp__claude_ai_Notion__notion-update-page', { ms: 700 }),
      rec('pre', 'a6', 'Agent', { sum: '남은 항목 확인' }),
    ];
    const r = L.actParse(lines.join('\n'), { main: true });
    fakeAct = { key: 'fakeact', items: r.items, more: r.more };
  }
  return fakeAct;
}
// 시험 전용(MARU_APP_UI=readlive MARU_APP_BUILD=1): 조립 골격 재생. 약 2.5초마다 끝난 도구가 하나씩 늘다가 7개에서 멈춘다(그 뒤로 신호가 없다: 15초 뒤 조용함, 2분 뒤 오래 걸림). 데이터는 모두 가상이다
const FAKE_BUILD = FAKE_TALK && TEST_UI === 'readlive' && (process.env.MARU_APP_BUILD === '1' || process.env.MARU_APP_BUILD === '2'); const FAKE_BUILD_T0 = Date.now(); const FAKE_BUILD_STEP = 2500; const FAKE_BUILD_N = 7;
// 시험 전용(MARU_APP_BUILD=2): 도구 7개가 끝나고 약 4초 뒤 화면 블록이 든 답변이 와서 턴이 끝난다(답변 짜임, live-surface.md R21). 데이터는 모두 가상이다
let fakeBuildAns = null;
function fakeBuildDone() {
  if (!(FAKE_TALK && TEST_UI === 'readlive' && process.env.MARU_APP_BUILD === '2') || Date.now() - FAKE_BUILD_T0 < FAKE_BUILD_STEP * FAKE_BUILD_N + 4000) return null;
  if (fakeBuildAns) return fakeBuildAns;
  const base = fakeTalkRes(); const at = Math.floor(Date.now() / 1000);
  const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
  const text = '둘째 구역을 모두 확인했습니다. 결과를 화면으로 정리했습니다.\n\n' + fence(['title: 둘째 구역 확인 결과', 'stat: 항목 | 7 | 모두 확인', 'stat: 통과 | 6', 'stat: 확인 필요 | 1 | 다시 보기 | warn',
    'section: 항목별 결과', 'card: 설정 파일 | 새 항목이 들어 있습니다. | 통과', 'card: 캐시 | 오래된 값이 하나 남아 있습니다. | 확인 필요',
    'bar: 확인 진행 | 7 / 7', 'table: 세부', '| 항목 | 결과 |', '|---|---|', '| 첫째 | 통과 |', '| 둘째 | 통과 |', '| 셋째 | 확인 필요 |', 'note: 모두 가상 데이터입니다.']) + '\n남은 하나는 캐시를 비운 뒤 다시 보면 됩니다.';
  const r = L.talkParse(JSON.stringify({ v: 1, at, role: 'assistant', text }));
  fakeBuildAns = { key: 'fake-done', items: base.items.concat(r.items), more: base.more };
  return fakeBuildAns;
}
const fakeBuildCount = () => Math.min(FAKE_BUILD_N, Math.floor((Date.now() - FAKE_BUILD_T0) / FAKE_BUILD_STEP));
function fakeBuildRes(key) {
  const n = fakeBuildCount(); const k = 'fakebuild' + n;
  if (key === k) return { key: k, same: true };
  const lines = []; const tools = ['Read', 'Grep', 'Bash', 'Read', 'Edit', 'Bash', 'Read'];
  for (let i = 0; i < n; i++) { const at = Math.floor((FAKE_BUILD_T0 + i * FAKE_BUILD_STEP) / 1000); lines.push(JSON.stringify({ v: 1, at, k: 'pre', id: 'b' + i, tool: tools[i], sum: 'sample/항목' + i })); lines.push(JSON.stringify({ v: 1, at, k: 'post', id: 'b' + i, tool: tools[i], ms: 300 })); }
  const r = L.actParse(lines.join('\n'), { main: true }); return { key: k, items: r.items, more: r.more };
}
const fakeBuildSignalAt = () => FAKE_BUILD_T0 + Math.max(0, fakeBuildCount() - 1) * FAKE_BUILD_STEP;
const actInflight = new Map(); // 작업 공간 id -> { sid, job }
// 지난 턴 활동 파일(<세션>.act-past.jsonl, 훅이 새 질문 때 그 턴의 메인 세션 줄을 옮겨 둔다) -> 항목 목록. 지금 활동 파일과 같은 폴더의 일반 파일만, 상한을 넘거나 못 읽으면 []
async function readActPast(file) {
  const pf = file.replace(/\.act\.jsonl$/, '.act-past.jsonl'); if (pf === file) return [];
  let fh = null;
  try {
    const ls = await fs.promises.lstat(pf); if (!ls.isFile() || ls.size > L.ACT_PAST_FILE_MAX) return [];
    if (path.dirname(await fs.promises.realpath(pf)) !== path.dirname(await fs.promises.realpath(file))) return [];
    fh = await fs.promises.open(pf, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = await fh.stat(); if (!st.isFile() || st.size > L.ACT_PAST_FILE_MAX) return [];
    return L.actParse(await fh.readFile({ encoding: 'utf8' }), { main: true, max: L.ACT_PAST_ITEMS_MAX }).items;
  } catch { return []; } finally { if (fh) { try { await fh.close(); } catch { /* 무시 */ } } }
}
async function readAct(w, key) {
  const empty = { key: '', items: [], more: 0 };
  if (FAKE_BUILD) return fakeBuildRes(key);
  if (FAKE_TALK && TEST_UI === 'readlivedone') { // 시험 전용: 마지막 질문(t0+100) 뒤의 활동 7개(모두 끝남)
    if (!fakeAct) {
      const t0 = Math.floor(Date.now() / 1000) - 300 + 105; const tools = ['Read', 'Grep', 'Bash', 'Read', 'Edit', 'Bash', 'Read']; const lines = [];
      tools.forEach((tool, i) => { lines.push(JSON.stringify({ v: 1, at: t0 + i * 8, k: 'pre', id: 'd' + i, tool, sum: 'sample/항목' + i })); lines.push(JSON.stringify({ v: 1, at: t0 + i * 8 + 1, k: 'post', id: 'd' + i, tool, ms: 300 + i * 100 })); });
      const p0 = t0 - 105; const pl = []; ['Grep', 'Read', 'Bash'].forEach((tool, i) => { pl.push(JSON.stringify({ v: 1, at: p0 + 3 + i * 5, k: 'pre', id: 'p' + i, tool, sum: 'sample/첫째' + i })); pl.push(JSON.stringify({ v: 1, at: p0 + 4 + i * 5, k: 'post', id: 'p' + i, tool, ms: 200 + i * 150 })); }); // 지난 턴(첫 질문) 활동 3개(R33b)
      const r = L.actParse(lines.join('\n')); fakeAct = { key: 'fakeactdone', items: r.items, more: r.more, past: L.actParse(pl.join('\n')).items };
    }
    return key === fakeAct.key ? { key: fakeAct.key, same: true } : fakeAct;
  }
  if (FAKE_TALK) { if (TEST_UI !== 'readlive' && TEST_UI !== 'readbusy' && TEST_UI !== 'readqueue' && TEST_UI !== 'readstop') return empty; const f = fakeActRes(); return key === f.key ? { key: f.key, same: true } : f; }
  const sid = ST.talkSid(w); const file = actFileOf(sid, w.space); if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return empty;
  const answer = (k, res) => (L.talkSame(key, k) ? { key: k, same: true } : { key: k, items: res.items, more: res.more, past: Array.isArray(res.past) ? res.past : [] });
  try {
    const ls = await fs.promises.lstat(file); // 없으면 던진다
    if (!ls.isFile() || ls.size > L.ACT_FILE_MAX) return empty;
    const real = await fs.promises.realpath(file); const dirReal = await fs.promises.realpath(STATE_DIR(w.space));
    if (path.dirname(real) !== dirReal) return empty; // 실제 경로가 data/state/app 바로 아래가 아니면 읽지 않는다
    const c = actCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return answer(c.key, c.res);
    const inf = actInflight.get(w.id);
    if (inf && inf.sid === sid) { const r = await inf.job; return r ? answer(r.key, r.res) : empty; }
    const job = (async () => {
      let fh = null;
      try {
        fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = await fh.stat();
        if (!st.isFile() || st.size > L.ACT_FILE_MAX) return null;
        const text = await fh.readFile({ encoding: 'utf8' });
        const res = L.actParse(text, { main: true }); const k = L.talkKey(sid, st.mtimeMs, st.size);
        res.past = await readActPast(file); // 지난 턴 활동(R33b). 새 질문 때 훅이 옮기며 지금 파일도 비우므로 지금 파일의 key 가 바뀔 때만 다시 읽으면 된다
        if (wss.get(w.id) === w && ST.talkSid(w) === sid) actCache.set(w.id, { sid, mtime: st.mtimeMs, size: st.size, key: k, res });
        return { key: k, res };
      } finally { if (fh) { try { await fh.close(); } catch { /* 무시 */ } } }
    })();
    const rec = { sid, job }; actInflight.set(w.id, rec);
    try { const r = await job; return r ? answer(r.key, r.res) : empty; } finally { if (actInflight.get(w.id) === rec) actInflight.delete(w.id); }
  } catch { return empty; }
}
// ---- 작업 중인 에이전트(R44): 실행 중 서브에이전트 목록(훅의 .subs) + 활동 기록의 ag 줄 -> 에이전트마다 { type, desc, kind, tool, sum, at, last, n }. 서브에이전트가 없으면 활동 기록을 읽지 않는다 ----
function fakeAgentsRes() { // 시험 전용(MARU_APP_UI=readbg): 가상 에이전트 셋. 데이터는 모두 가상이다
  const now = Date.now();
  const subs = [{ id: 'aaaa1111', type: 'general-purpose', at: now - 66000 }, { id: 'bbbb2222', type: 'Explore', at: now - 41000 }, { id: 'cccc3333', type: 'general-purpose', at: now - 9000 }];
  const t = (s) => (now - s * 1000) / 1000; const rec = (o) => JSON.stringify(Object.assign({ v: 1 }, o));
  const lines = [
    rec({ at: t(67), k: 'pre', id: 'c1', tool: 'Agent', sum: '첫째 구역 점검 보고서 쓰기', st: 'general-purpose' }), rec({ at: t(67), k: 'post', id: 'c1', tool: 'Agent', ms: 30, sa: 'aaaa1111' }),
    rec({ at: t(42), k: 'pre', id: 'c2', tool: 'Agent', sum: '둘째 구역 파일 찾기', st: 'Explore' }),
    rec({ at: t(10), k: 'pre', id: 'c3', tool: 'Agent', sum: '셋째 구역 항목 비교', st: 'general-purpose' }),
    rec({ at: t(20), k: 'pre', id: 's1', tool: 'Read', sum: 'sample/첫째.md', ag: 'aaaa1111' }),
    rec({ at: t(5), k: 'pre', id: 's2', tool: 'Write', sum: 'sample/보고서.md', ag: 'aaaa1111' }),
    rec({ at: t(3), k: 'pre', id: 's3', tool: 'Grep', sum: '구역 둘째', ag: 'bbbb2222' }),
    rec({ at: t(2), k: 'pre', id: 's4', tool: 'mcp__claude_ai_Notion__notion-fetch', sum: '셋째 구역 기준표', ag: 'cccc3333' }),
  ];
  return L.actAgents(subs, L.actParse(lines.join('\n')).items);
}
function readAgentsOf(w) {
  if (FAKE_TALK && TEST_UI === 'readbg') return fakeAgentsRes();
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return [];
  const subs = ST.readSubList(w); if (!subs.length) return [];
  let items = []; let fd = null;
  const file = actFileOf(ST.talkSid(w), w.space);
  try {
    if (file) {
      const ls = fs.lstatSync(file);
      if (ls.isFile() && ls.size <= L.ACT_FILE_MAX && path.dirname(fs.realpathSync(file)) === fs.realpathSync(STATE_DIR(w.space))) {
        fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = fs.fstatSync(fd); if (st.isFile() && st.size <= L.ACT_FILE_MAX) items = L.actParse(fs.readFileSync(fd, 'utf8')).items;
      }
    }
  } catch { items = []; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
  return L.actAgents(subs, items);
}
ipcMain.handle('agents:get', (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return { list: [] };
  try { return { list: readAgentsOf(w) }; } catch { return { list: [] }; }
});
ipcMain.handle('act:get', async (e, arg) => {
  const empty = { key: '', items: [], more: 0 };
  const w = arg && typeof arg === 'object' ? SYS.wsFrom(e, arg.id) : null;
  if (!w) return empty;
  const key = typeof arg.key === 'string' && arg.key.length <= 160 ? arg.key : '';
  try { const r = await readAct(w, key); return { ...r, lastSignalAt: FAKE_BUILD ? fakeBuildSignalAt() : ST.readSignalAtOf(w) }; } catch { return empty; }
});
ipcMain.handle('reports:get', async (e, id) => {
  const w = SYS.wsFrom(e, id);
  if (!w) return null;
  if (FAKE_HIER) return w.fakeView && w.fakeView.reports ? { items: [
    { at: Date.now() - 180000, title: 'blog-draft', project: 'blog/draft', text: '초안 3편 정리를 끝냈습니다.\n남은 일: 마지막 편의 사진 캡션.', bg: 0, known: true },
    { at: Date.now() - 400000, title: 'api-server', project: 'dev/api', text: '', bg: 0, known: true },
    { at: Date.now() - 600000, title: null, project: null, text: 'unknown sender <b>not html</b>', bg: 1, known: false }] } : { items: [] };
  if (!L.maruEligible(w)) return { items: [] };
  await KIDS.refreshReports();
  const s = reportSum.get(w.id);
  return { items: s ? s.items.map((x) => ({ at: x.at, title: x.title, project: x.project, text: L.reportPlainText(x.text), bg: x.bg, known: x.known })) : [] };
});
function setWsCollapsed(ids) { // 접힘 상태는 부모의 고정 id 로 화면 상태 파일(project-ui.json)에 둔다
  if (PERSIST) ST.loadProjUi();
  const next = { ...S.projUi }; delete next.wsCollapsed;
  if (ids.length) next.wsCollapsed = ids.slice(-L.WS_COLLAPSED_MAX);
  const r = INBOX.commitProjUi(next);
  if (r.ok) WS.wsChanged(false);
  return r;
}
ipcMain.handle('ws:set-collapsed', (e, id, on) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof on !== 'boolean' || w.parentId || ![...wss.values()].some((k) => k.parentId === w.id)) return { ok: false, reason: 'invalid' };
  const set = new Set(WS.wsCollapsed());
  if (on) set.add(w.id); else set.delete(w.id);
  return setWsCollapsed([...set]);
});

// 자동 압축(1.6.3): 1초 주기(main.js)가 활성 작업 공간 하나를 본다. 판정은 L.autoCompactStep(순수), 보내기는 슬래시 명령과 같은 길(L.readCanSend 를 통과하고 화면을 확인하며 보낸다)
// 보내는 글은 `/compact` 한 줄뿐이다(app/CLAUDE.md 의 pty 규칙 예외). 활성 작업 공간만 본다: 화면 확인이 그 작업 공간의 터미널 화면을 읽기 때문이다
const SESS_STALE_SRC = ['clear', 'compact', 'precompact'];
async function autoCompactTick() {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK || !ROOT) return;
  const w = wss.get(S.activeId);
  if (!w || !w.term || S.picking || S.closing || S.quitAsking || S.restarting) return;
  const now = Date.now();
  let c0 = null; let ctx = null;
  try { c0 = ST.ctxOf(w); ctx = L.ctxView(c0, { now, startAt: w.ptyStartAt }); } catch { ctx = null; }
  const sp = ST.sessPeek(w);
  const stale = !!sp && SESS_STALE_SRC.includes(sp.source) && !!c0 && Number.isFinite(sp.at) && sp.at > c0.at; // /clear·압축 뒤 새 값이 오기 전의 값은 앞 대화의 것이다
  const sc = readCtxOf(w, now);
  const step = L.autoCompactStep(w.autoCompactSt, { on: L.autoCompactOn(S.profile), tok: ctx ? ctx.tok : null, size: ctx ? ctx.size : null, ux: sc.ux, draft: L.autoCompactDraft(sc, w), precompact: !!sp && sp.source === 'precompact', stale }, now);
  if (!step.send) { w.autoCompactSt = step.st; return; }
  if (!L.readCanSend(sc).ok) { w.autoCompactSt = { ...step.st, sent: false }; return; } // 평소의 보내기 판정이 막으면 보내지 않고 다음 주기에 다시 본다
  w.autoCompactSt = step.st;
  let res = null;
  try { res = await readSendChecked(w, '/compact', (cx) => L.readCanSend(cx), { upOk: true, auto: true }); } catch { res = null; }
  if (res && (res.reason === 'rate' || res.reason === 'busy')) w.autoCompactSt = { ...step.st, sent: false }; // 아무것도 쓰지 않고 거부됐다: 다음 주기에 다시 본다(보냈다 실패한 경우는 반복하지 않는다)
}

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  sleepMs, surfWatchDrop, forgetWs, autoCompactTick
});
