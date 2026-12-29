'use strict';
// @MX:NOTE 메인 프로세스 조각: 읽기 화면 질문 카드(AskUserQuestion)와 입력창 선택 창 보호. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const L = require('../lib');
Object.assign(module.exports, {
  askKeyPair, askPubHexNow, askSign, askUnlinkFile, askonDrop, askCleanFiles, askReadReq, askWriteAns, askPoll, askAncestorWalk, phoneMark
});
const ST = require('./state');
const { S, ROOT, SMOKE, TEST_UI, FAKE_HIER, FAKE_PROJ, FAKE_TALK, TEST_FX, wsOrder, STATE_DIR } = ST;
const WS = require('./workspaces');
const SYS = require('./system');
const TUI = require('./session-tui');
const OPEN = require('./open-past');
const READ = require('./read-send');

// ---- 읽기 화면 질문 카드(AskUserQuestion) ----
// 훅(scripts/ask-hook.sh)이 <세션 id>.ask.json 에 질문을 쓰고, 앱이 <세션 id>.ask.ans.json 에 사용자가 고른 답을 쓴다. 터미널에는 아무것도 쓰지 않는다.
// <세션 id>.askon 은 "사용자가 지금 이 세션의 읽기 화면을 볼 수 있다"는 빈 표지다(10초마다 mtime 갱신; 훅은 30초 안일 때만 질문을 넘긴다). 조건은 L.askWantOn: 읽기 화면이 켜져 있고·앱 창이 보이고(숨김·최소화 아님)·화면이 잠겨 있지 않고·pty 가 살아 있다. 깨지면 바로 지운다. 활성 작업 공간이 아니어도 둔다: 다른 작업 공간을 보는 동안 나온 질문은 훅이 맡아 두고 목록에 확인 필요로 보이며, 그 작업 공간을 열면 카드가 뜬다.
// 약속 v2: 요청 <sid>.ask.json 은 훅이 쓰고(pid 포함), 답 <sid>.ask.ans.json 은 앱이 쓴다(RSA 서명 포함). 서명 개인키는 이 프로세스의 메모리에만 있고, 공개키 n 만 pty 환경 변수 MARU_ASK_PUB 로 나간다.
// 앱은 답을 스스로 만들지 않는다: 기본 선택·시간 초과 자동 답·이전 답 재사용이 없다. 예외는 action:"terminal"(답이 아니라 "터미널로 물러나라"는 신호)뿐이다. action:"chat" 은 사용자가 카드에서 누른 「더 대화하기」이며 앱이 스스로 만들지 않는다. 권한 확인(도구 실행 허락)과 관련된 파일에는 반응하지 않는다.
const ASKON_MS = 10000; const ASK_DONE_MAX = 8; const ASKED_SHOW_MS = 120000; const ASK_REQ_IDENT_MAX = 1 << 20;
let askKeys = null; // { publicKey, privateKey }: 앱이 시작할 때 만든다. 어디에도 쓰지 않고 내보내지 않는다
// @MX:ANCHOR [ask-keypair] 메모리 안에만 두는 RSA 키 쌍을 만든다
// @MX:SPEC docs/specs/ask-hook.md
// @MX:WARN 개인키를 파일, 환경 변수, 로그로 내보내지 않는다
// @MX:REASON 개인키가 밖으로 나가면 서명이 의미를 잃는다
function askKeyPair() { if (!askKeys) askKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 }); return askKeys; }
function askPubHexNow() { try { return L.askPubHex(askKeyPair().publicKey.export({ format: 'jwk' })); } catch { return ''; } }
function askSign(text) { try { return crypto.sign('sha256', Buffer.from(text, 'utf8'), { key: askKeyPair().privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('hex'); } catch { return ''; } }
const askWinVisible = () => !!S.win && !S.win.isDestroyed() && S.win.isVisible() && !S.win.isMinimized();
function askPsPpid(pid) { // execFile(셸 없음, 인자 배열, 1초 한도)로 부모 pid 를 읽는다. 실패하면 null
  return new Promise((resolve) => {
    try {
      execFile('/bin/ps', ['-o', 'ppid=', '-p', String(pid)], { timeout: 1000, maxBuffer: 4096, windowsHide: true, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } }, (err, out) => {
        if (err) return resolve(null);
        const t = String(out).trim(); resolve(/^\d{1,10}$/.test(t) ? Number(t) : null);
      });
    } catch { resolve(null); }
  });
}
// @MX:WARN 셸 없이 인자 배열로 ps 를 부르는 방식을 지킨다
// @MX:REASON 이 조상 확인이 가짜 요청을 막는다
async function askAncestorWalk(pid, target) { // pid 에서 부모를 따라 올라가 target(그 작업 공간의 pty pid)에 닿으면 true. 최대 L.ASK_ANCESTOR_MAX 번
  if (!Number.isSafeInteger(pid) || pid <= 1 || !Number.isSafeInteger(target) || target <= 1) return false;
  let cur = pid;
  for (let i = 0; i < L.ASK_ANCESTOR_MAX; i++) {
    const p = await askPsPpid(cur); const r = L.askAncestorStep(p, target);
    if (r === 'ok') return true;
    if (r === 'fail') return false;
    cur = p;
  }
  return false;
}
function askVerifyOf(w, id, pid) { // 요청(id+pid)마다 한 번만 확인해 기억한다: 'ok' | 'bad' | 'pending'. 끝나기 전에는 카드를 그리지 않는다
  const m = w.askVerify instanceof Map ? w.askVerify : (w.askVerify = new Map());
  const key = id + ':' + pid; const target = w.term ? w.term.pid : 0;
  const e = m.get(key);
  if (e && e.target === target) return e.state;
  const rec = { target, state: 'pending' }; m.set(key, rec);
  while (m.size > 16) m.delete(m.keys().next().value);
  askAncestorWalk(pid, target).then((ok) => { rec.state = ok ? 'ok' : 'bad'; askPoll(); }, () => { rec.state = 'bad'; });
  return 'pending';
}
const ASK_FAKE = () => !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK || FAKE_HIER); // 시험·스모크·가짜 데이터 모드: 실제 상태 폴더에 쓰지도 읽지도 않는다
const askDirOf = (sid) => ST.stateDirOfSid(sid); // 세션이 속한 칸의 state 폴더(회사 칸 훅은 회사 data 에 쓴다)
const askFileOf = (sid, ext) => (ROOT && L.isSessionId(sid) ? path.join(askDirOf(sid), sid + ext) : null);
const askDoneOf = (w) => (Array.isArray(w.askDone) ? w.askDone : (w.askDone = []));
function askDirReady(sid) { // 상태 폴더가 링크가 아닌 폴더인가(없으면 모드 700 으로 만든다)
  if (!ROOT) return false;
  const dir = askDirOf(sid);
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const st = fs.lstatSync(dir); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; }
}
function askUnlinkFile(f) { if (!f) return; try { if (fs.lstatSync(f).isFile()) fs.unlinkSync(f); } catch { /* 없음 */ } } // 일반 파일만 지운다(링크·폴더는 건드리지 않는다)
function askonDrop(w, keepRec) { // askon 을 지우고 이 작업 공간의 질문 상태를 비운다(askDone 은 남긴다: 같은 요청이 다시 보여도 두 번 답하지 않는다). keepRec: 답한 기록(askedRec)은 남긴다
  const f = w.askonFile; w.askonFile = null; w.askonAt = 0; w.ask = null; w.askCache = null; w.askBad = null; if (!keepRec) w.askedRec = null;
  askUnlinkFile(f);
}
function askCleanFiles(w) { // pty 가 끝나거나 새로 뜰 때: 그 세션의 요청·답 파일을 일반 파일일 때만 지운다
  const sids = new Set();
  if (L.isSessionId(w.askSid)) sids.add(w.askSid);
  try { const s = ST.talkSid(w); if (L.isSessionId(s)) sids.add(s); } catch { /* 세션 값을 모른다 */ }
  for (const s of sids) { askUnlinkFile(askFileOf(s, '.ask.json')); askUnlinkFile(askFileOf(s, '.ask.ans.json')); }
  w.askSid = null; w.askVerify = null; w.askLeft = null;
  saskCleanFiles(w); // 입력 부품의 요청·답·saskon 도 함께(live-surface R36)
}
// @MX:ANCHOR [ask-askon] askon 을 만들고 10초마다 갱신한다
// @MX:SPEC docs/specs/ask-hook.md
function askonKeep(w, sid, nowMs) { // askon 을 만들고 10초마다 mtime 을 갱신한다. 만들 수 없으면(링크·폴더가 자리에 있다 등) false
  const f = askFileOf(sid, '.askon'); if (!f) return false;
  if (w.askonFile && w.askonFile !== f) { askUnlinkFile(w.askonFile); w.askonFile = null; w.ask = null; w.askCache = null; w.askBad = null; w.askedRec = null; } // 세션 id 가 바뀌었다
  w.askSid = sid;
  if (w.askonFile === f && nowMs - w.askonAt < ASKON_MS) return true;
  if (!askDirReady(sid)) return false;
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (!st) fs.writeFileSync(f, '', { mode: 0o600, flag: 'wx' });
    else if (st.isFile()) { const t = new Date(); fs.utimesSync(f, t, t); } else return false;
  } catch { return false; }
  w.askonFile = f; w.askonAt = nowMs; return true;
}
// @MX:ANCHOR [ask-read-req] 요청 파일을 읽어 검증하고 캐시한다
// @MX:SPEC docs/specs/ask-hook.md
function askReadReq(w, sid, nowSec) { // <sid>.ask.json 을 검증해 읽는다. 살아 있는 요청이 아니면 null. 같은 파일(mtime·크기)은 다시 파싱하지 않는다
  const f = askFileOf(sid, '.ask.json'); if (!f) return null;
  let ls = null;
  w.askBad = null; // 받지 않은 요청의 { id, pid }(있으면 pid 확인 뒤 terminal 답으로 훅을 물러나게 한다)
  try { const dir = fs.lstatSync(askDirOf(sid)); if (dir.isSymbolicLink()) return null; ls = fs.lstatSync(f); } catch { w.askCache = null; return null; }
  if (!ls.isFile() || ls.size < 2 || ls.size > ASK_REQ_IDENT_MAX || (typeof process.getuid === 'function' && ls.uid !== process.getuid())) { w.askCache = null; return null; }
  let parsed; let ident = null;
  const c = w.askCache;
  if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) { parsed = c.parsed; ident = c.ident; }
  else {
    const big = ls.size > L.ASK_REQ_MAX_BYTES; // 64KB 를 넘으면 받지 않는다. id 만 읽어 둔다(1MB 까지)
    const rr = ST.readRegular(f, big ? ASK_REQ_IDENT_MAX : L.ASK_REQ_MAX_BYTES, false);
    parsed = rr && !rr.truncated && !big ? L.askParseRequest(rr.text, 0) : { ok: false, reason: 'invalid' }; // 시간 판정은 아래에서 따로 한다(캐시가 시간에 묶이지 않게)
    ident = !parsed.ok && rr && !rr.truncated ? L.askRequestIdent(rr.text) : null;
    w.askCache = { sid, mtime: ls.mtimeMs, size: ls.size, parsed, ident };
  }
  if (!parsed.ok) { w.askBad = ident; return null; }
  if (!(parsed.req.until > nowSec)) return null;
  return parsed.req;
}
function askReqFileExists(sid) { // 요청 파일이 아직 자리에 있는가(내용과 무관)
  const f = askFileOf(sid, '.ask.json'); if (!f) return false;
  try { fs.lstatSync(f); return true; } catch { return false; }
}
// @MX:ANCHOR [ask-write-ans] 답 파일을 임시 파일과 rename 으로 쓴다
// @MX:SPEC docs/specs/ask-hook.md
function askWriteAns(sid, text) { // 임시 파일 + rename, 모드 600. 자리에 링크·폴더가 있으면 쓰지 않는다
  const f = askFileOf(sid, '.ask.ans.json'); if (!f || !askDirReady(sid)) return false;
  const tmp = path.join(askDirOf(sid),'.ask.ans.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (st && !st.isFile()) return false;
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, f);
    return true;
  } catch { askUnlinkFile(tmp); return false; }
}
function askFakeReq(w) { // 시험 전용(MARU_APP_UI=readask): 지어낸 요청(디스크 없음)
  const en = WS.curLang() === 'en';
  if (!w.askFakeUntil) w.askFakeUntil = Date.now() / 1000 + 540;
  return { id: 'devask1', at: w.askFakeUntil - 600, until: w.askFakeUntil, sid: 'dev', questions: [
    { question: en ? 'Which sections should I check first?\n(Several changed recently, so I want to set an order.)' : '어느 구역부터 확인할까요?\n(최근에 바뀐 곳이 여럿이라 순서를 정하려고 합니다.)', header: en ? 'Sections' : '구역', multi: true, options: [
      { label: en ? 'Section A' : '첫째 구역', description: en ? 'Newest changes, most likely to have issues' : '가장 최근에 바뀐 곳이라 문제가 있을 가능성이 큽니다' },
      { label: en ? 'Section B' : '둘째 구역', description: en ? 'Shared by many other parts' : '다른 곳이 많이 가져다 씁니다' },
      { label: en ? 'Section C' : '셋째 구역', description: '' },
      { label: en ? 'Section D' : '넷째 구역', description: en ? 'Untouched for a long time' : '오랫동안 손대지 않았습니다' }] },
    { question: en ? 'How should I report the result?' : '확인 결과를 어떻게 정리할까요?', header: en ? 'Report' : '정리 방식', multi: false, options: [
      { label: en ? 'Short summary' : '짧은 요약', description: en ? 'A few lines in this chat' : '이 대화에 몇 줄로 적습니다' },
      { label: en ? 'Table' : '표로 정리', description: en ? 'One row per item' : '항목마다 한 줄씩 보여 줍니다' },
      { label: en ? 'Saved document' : '문서로 저장', description: en ? 'Write a file you can share' : '나눠 볼 수 있는 파일로 남깁니다' }] }] };
}
function askAckPoll(w, nowMs) { // 답 파일을 쓴 뒤: 요청 파일이 3초 안에 사라지면(훅이 받아 끝냈다) 'ok', 3초가 지나도 남아 있으면 'lost'
  const r = w.askedRec; if (!r || r.state !== 'wait' || !r.sid) return;
  let gone = !askReqFileExists(r.sid);
  if (!gone) { const live = askReadReq(w, r.sid, nowMs / 1000); gone = !!live && live.id !== r.id; } // 다른 요청으로 바뀌었으면 그 요청은 끝난 것이다
  r.state = L.askAckState(gone, nowMs - r.at); if (r.state === 'lost') require('./children').kidLogDrop('form:' + r.id);
}
// @MX:ANCHOR [ask-poll] 작업 공간마다 askon 유지와 요청 읽기를 되풀이한다
// @MX:SPEC docs/specs/ask-hook.md
function askPollWs(w, nowMs) { // 한 작업 공간: askon 유지·요청 읽기. 상태가 바뀌었는지(true) 돌려준다
  const nowSec = nowMs / 1000;
  const sigOf = () => (w.ask ? w.ask.id : '') + '|' + (w.askedRec ? w.askedRec.id + ':' + w.askedRec.state : '') + '|' + (w.askLeft ? 'L' : '') + '|' + (Array.isArray(w.askHist) && w.askHist.length ? w.askHist[w.askHist.length - 1].at : '') + '|' + (w.askRej ? w.askRej.id : '');
  const before = sigOf();
  if (w.askedRec && nowMs - w.askedRec.at > ASKED_SHOW_MS && !(TEST_UI === 'readasked')) w.askedRec = null; // 확인용 기록은 잠시만 둔다
  if (w.askLeft && !(nowSec < w.askLeft.until)) w.askLeft = null;
  let why = ''; // 질문 카드를 받을 수 없는 이유. 아래 else 구획이 정하고 함수 끝에서 이력(askHist)에 남긴다
  if (ASK_FAKE()) {
    if (TEST_UI === 'readask' && w.readOn === true && !askDoneOf(w).includes('devask1')) w.ask = askFakeReq(w);
    else if (TEST_UI === 'readasked' && !w.askedRec && w.readOn === true) {
      const en = WS.curLang() === 'en';
      w.askedRec = { id: 'devask1', by: 'read', at: nowMs, state: 'ok', sid: 'dev', answers: [{ head: en ? 'Sections' : '구역', value: en ? 'Section A, Section D' : '첫째 구역, 넷째 구역' }, { head: en ? 'Report' : '정리 방식', value: en ? 'Table' : '표로 정리' }] };
    }
  } else {
    askAckPoll(w, nowMs);
    // 사용자가 지금 그 읽기 화면을 볼 수 있을 때만 askon 을 둔다(좁은 창에서 터미널이 읽기 영역을 덮은 동안은 readOn 이 거짓)
    const want = !w.fx && L.askWantOn({ readOn: w.readOn === true, winVisible: askWinVisible(), locked: S.screenLocked, hasTerm: !!w.term });
    const flags = { readOn: w.readOn === true, winVisible: askWinVisible(), locked: S.screenLocked, hasTerm: !!w.term }; // 이유 기록용(판정은 위 줄이 한다)
    const sid = want ? ST.talkSid(w) : null;
    why = w.fx ? '' : L.askOffReason({ ...flags, sidOk: !want || (!!sid && L.isSessionId(sid)) }); // 질문 카드를 받을 수 있는 상태인가(받을 수 없으면 그 이유). 터미널로 넘어간 질문 아래에 이유를 보이는 데만 쓴다
    if (!want || !sid || !L.isSessionId(sid)) {
      if (w.ask && w.term && !w.fx) w.askLeft = { until: w.ask.until }; // 떠 있던 카드가 조건이 깨져 사라졌다: 돌아오면 터미널에서 답하게 된다고 알린다
      if (w.askonFile || w.ask || w.askBad) askonDrop(w, true);
    } else if (!askonKeep(w, sid, nowMs)) { if (w.ask) w.ask = null; why = 'askonfail'; }
    else {
      const req = askReadReq(w, sid, nowSec);
      if (req && !askDoneOf(w).includes(req.id)) {
        const vs = askVerifyOf(w, req.id, req.pid); // 'ok' | 'bad' | 'pending'. 아래 줄의 판정과 같은 값(한 요청은 한 번만 확인하고 기억한다)
        if (askVerifyOf(w, req.id, req.pid) === 'ok') { if (!w.ask || w.ask.id !== req.id) { w.askedRec = null; w.askLeft = null; } w.ask = { ...req, sid }; } // 새 질문이 오면 지난 답 기록을 지운다
        else { w.ask = null; if (vs === 'bad' && !(w.askRej && w.askRej.id === req.id)) w.askRej = { id: req.id, at: nowMs, why: 'badpid' }; } // 확인이 끝나기 전·실패: 카드를 그리지 않고 답도 쓰지 않는다
      } else {
        // 떠 있던 카드가 답 없이 시간 한도를 넘겼다: 훅이 물러나 질문이 터미널로 갔다. 이유 한 줄에 쓸 기록을 남긴다(at 은 질문이 나온 시각)
        if (L.askTimedOut(w.ask, !req, !!w.ask && askDoneOf(w).includes(w.ask.id), nowSec) && !(w.askRej && w.askRej.id === w.ask.id)) w.askRej = { id: w.ask.id, at: w.ask.at * 1000, why: 'timeout' };
        w.ask = null;
        const bad = w.askBad;
        if (!req && bad && !(w.askRej && w.askRej.id === bad.id)) w.askRej = { id: bad.id, at: nowMs, why: 'badreq' };
        // 훅은 통과시켰지만 앱이 받지 않는 요청: pid 조상 확인이 통과하면 terminal 답을 한 번 써서 훅을 물러나게 한다
        if (!req && bad && !askDoneOf(w).includes(bad.id) && askVerifyOf(w, bad.id, bad.pid) === 'ok') {
          const text = L.askSignText({ id: bad.id }, 'terminal', {}); const sig = text ? askSign(text) : ''; const json = sig ? L.askAnswerJson({ id: bad.id }, 'terminal', {}, sig) : null;
          if (json) askWriteAns(sid, json);
          const done = askDoneOf(w); done.push(bad.id); while (done.length > ASK_DONE_MAX) done.shift();
        }
      }
    }
  }
  if (!ASK_FAKE() && why) w.askHist = L.askHistPush(w.askHist, nowMs, why);
  return before !== sigOf();
}

// ---- 입력 부품(live-surface.md R32~R37): 마루 MCP 서버의 surface_ask 요청을 읽어 카드로 그리고, 서명한 답을 쓴다 ----
// 파일은 작업 공간의 앱 세션 id(MARU_APP_SESSION = w.sessionId)로 이름 붙는다: <id>.saskon(앱), <id>.sask.json(서버), <id>.sask.ans.json(앱)
const SASK_DONE_MAX = 8;
const saskFileOf = (w, ext) => (ROOT && w && L.isSessionId(w.sessionId) ? path.join(STATE_DIR(w.space), w.sessionId + ext) : null);
const saskDoneOf = (w) => (Array.isArray(w.saskDone) ? w.saskDone : (w.saskDone = []));
function saskDirReady(w) { // 상태 폴더가 링크가 아닌 내 폴더인가(없으면 모드 700 으로 만든다)
  if (!ROOT) return false;
  const dir = STATE_DIR(w.space);
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const st = fs.lstatSync(dir); return st.isDirectory() && !st.isSymbolicLink() && (typeof process.getuid !== 'function' || st.uid === process.getuid()); } catch { return false; }
}
function saskonDrop(w) { const f = w.saskonFile; w.saskonFile = null; w.saskonAt = 0; w.sask = null; w.saskCache = null; askUnlinkFile(f); }
function saskCleanFiles(w) { for (const ext of ['.sask.json', '.sask.ans.json', '.phone']) askUnlinkFile(saskFileOf(w, ext)); saskonDrop(w); w.saskDone = []; }
// 폰에서 보낸 말의 표지(mobile R19): 폰 보내기면 <id>.phone 을 새로 쓰고, 맥 보내기면 지운다. 훅(context-delta.sh)이 읽어 그 턴의 답을 채팅 말투로 쓰게 한다. 못 써도 보내기는 그대로 간다. 돌려주는 값: 전에 표지가 있었는지
function phoneMark(w, on) {
  if (w) w.byPhone = on; // 연결 카드가 맥 앞에 온 사용자를 그 대화로 옮길지 정한다(connect-card R9)
  const f = ASK_FAKE() ? null : saskFileOf(w, '.phone'); if (!f) return false;
  let was = false; try { was = fs.lstatSync(f).isFile(); } catch { /* 없음 */ }
  askUnlinkFile(f);
  if (on && saskDirReady(w)) { try { fs.writeFileSync(f, '', { mode: 0o600, flag: 'wx' }); } catch { /* 표지 없이 보통 답이 온다 */ } }
  return was;
}
// @MX:ANCHOR [sask-saskon] saskon 을 만들고 10초마다 갱신한다(서버는 30초 안에 갱신된 saskon 이 있을 때만 질문을 낸다)
// @MX:SPEC docs/specs/live-surface.md
function saskonKeep(w, nowMs) {
  const f = saskFileOf(w, '.saskon'); if (!f) return false;
  if (w.saskonFile && w.saskonFile !== f) saskonDrop(w); // 세션 값이 바뀌었다
  if (w.saskonFile === f && nowMs - w.saskonAt < ASKON_MS) return true;
  if (!saskDirReady(w)) return false;
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (!st) fs.writeFileSync(f, '', { mode: 0o600, flag: 'wx' });
    else if (st.isFile()) { const t = new Date(); fs.utimesSync(f, t, t); } else return false;
  } catch { return false; }
  w.saskonFile = f; w.saskonAt = nowMs; return true;
}
// @MX:ANCHOR [sask-read-req] 요청 파일을 검증해 읽는다(일반 파일·내 소유·64KB 이하·검증 통과). 같은 파일(mtime·크기)은 다시 파싱하지 않는다
// @MX:SPEC docs/specs/live-surface.md
function saskReadReq(w, nowSec) {
  const f = saskFileOf(w, '.sask.json'); if (!f) return null;
  let ls;
  try { ls = fs.lstatSync(f); } catch { w.saskCache = null; return null; }
  if (!ls.isFile() || ls.size < 2 || ls.size > L.SASK_REQ_MAX_BYTES || (typeof process.getuid === 'function' && ls.uid !== process.getuid())) { w.saskCache = null; return null; }
  const c = w.saskCache; let parsed;
  if (c && c.f === f && c.mtime === ls.mtimeMs && c.size === ls.size) parsed = c.parsed;
  else { const rr = ST.readRegular(f, L.SASK_REQ_MAX_BYTES, false); parsed = rr && !rr.truncated ? L.saskParseRequest(rr.text) : { ok: false }; w.saskCache = { f, mtime: ls.mtimeMs, size: ls.size, parsed }; }
  if (!parsed.ok || !(parsed.req.until > nowSec)) return null;
  return parsed.req;
}
// @MX:ANCHOR [sask-write-ans] 답 파일을 임시 파일 + rename(모드 600)으로 쓴다. 자리에 링크·폴더가 있으면 쓰지 않는다
// @MX:SPEC docs/specs/live-surface.md
function saskWriteAns(w, text) {
  const f = saskFileOf(w, '.sask.ans.json'); if (!f || !saskDirReady(w)) return false;
  const tmp = path.join(STATE_DIR(w.space), '.sask.ans.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (st && !st.isFile()) return false;
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, f);
    return true;
  } catch { askUnlinkFile(tmp); return false; }
}
function saskFakeReq(w) { // 시험 전용(MARU_APP_UI=readsask): 지어낸 요청(디스크 없음)
  const en = WS.curLang() === 'en';
  if (!w.saskFakeUntil) w.saskFakeUntil = Math.floor(Date.now() / 1000) + 580;
  return { id: '0123456789abcdef', pid: 2, at: w.saskFakeUntil - 600, until: w.saskFakeUntil, s: 'main', title: en ? 'Deploy target' : '배포 대상', parts: [
    { id: 'env', t: 'select', label: en ? 'Where should I deploy?' : '어디에 배포할까요?', options: ['staging', 'production'], rec: 'staging' },
    { id: 'note', t: 'field', label: en ? 'Release note' : '릴리스 메모', hint: en ? 'One line, optional' : '한 줄, 비워 둬도 됩니다', max: 200, opt: true }] };
}
// @MX:ANCHOR [sask-poll] 작업 공간마다 saskon 유지와 요청 읽기(조건은 질문 카드의 askWantOn 과 같다). 상태가 바뀌었는지(true) 돌려준다
// @MX:SPEC docs/specs/live-surface.md
function saskPollWs(w, nowMs) {
  const before = w.sask ? w.sask.id : '';
  if (ASK_FAKE()) {
    if (TEST_UI === 'readsask' && w.readOn === true && !saskDoneOf(w).includes('0123456789abcdef')) w.sask = saskFakeReq(w);
  } else {
    const want = !w.fx && L.askWantOn({ readOn: w.readOn === true, winVisible: askWinVisible(), locked: S.screenLocked, hasTerm: !!w.term }) && L.isSessionId(w.sessionId);
    if (!want) { if (w.saskonFile || w.sask) saskonDrop(w); }
    else if (!saskonKeep(w, nowMs)) w.sask = null;
    else {
      const req = saskReadReq(w, nowMs / 1000);
      if (req && !saskDoneOf(w).includes(req.id) && askVerifyOf(w, 'sask:' + req.id, req.pid) === 'ok') w.sask = req; // pid 가 이 작업 공간 pty 의 후손일 때만(확인이 끝나기 전에는 그리지 않는다)
      else w.sask = null;
    }
  }
  return before !== (w.sask ? w.sask.id : '');
}
function askPoll() {
  if (!ROOT && !ASK_FAKE()) return;
  const nowMs = Date.now(); let changed = false;
  for (const w of wsOrder()) { try { if (askPollWs(w, nowMs)) changed = true; } catch { /* 한 작업 공간의 실패가 다른 곳을 막지 않는다 */ } try { if (saskPollWs(w, nowMs)) changed = true; } catch { /* 입력 부품의 실패가 질문 카드를 막지 않는다 */ } }
  if (changed) WS.wsChanged(false);
}

// 선택 창에 쓰기 전에 동기로 보는 조건(작업 공간 활성·Claude 가 앞·권한 확인 중이 아님·작업 중이 아님). 막는 이유 또는 ''
// survey: 평점 질문은 작업 중(백그라운드 에이전트를 기다리는 동안 등)에도 뜨고 숫자 키를 받는다. 그래서 busy 로 막지 않는다(권한 확인 중 waiting 은 막는다)
function menuPickBlock(w, term, survey) {
  if (!(w.term === term && w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting)) return 'invalid';
  if (!L.isClaudeFront(OPEN.termProc(w), w.claudeProc)) return 'nosession';
  const cx = READ.readCtxOf(w, Date.now());
  if (cx.hooked !== true) return 'nosession';
  if (cx.ux === 'waiting' || cx.rawState === 'waiting') return 'waiting';
  if (survey === true) return '';
  if (cx.ux === 'busy' || cx.rawState === 'busy') return 'busy';
  return '';
}
// 출력이 300ms 가라앉은 뒤에도 화면이 check 를 통과하는지 본다(전체 한도 1500ms). 통과하면 그때의 출력 표지(lastOutputAt)를, 아니면 null 을 돌려준다.
// 출력 표지가 바뀌었으면 처음부터 다시 읽는다. 호출한 쪽이 쓰기 직전에 표지·입력 횟수를 동기로 다시 본다
async function menuSettle(w, term, expectN, check) {
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 >= 1500 || menuPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await READ.readSnapOf(w))) return null;
    const mark = w.lastOutputAt;
    await READ.sleepMs(300);
    if (w.lastOutputAt !== mark) continue;
    if (menuPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await READ.readSnapOf(w))) return null;
    if (w.lastOutputAt !== mark) continue;
    return { mark };
  }
}
// 하위 세션(또는 사용자가 만든 프로젝트에서 연 대화, projects R7)의 폴더 신뢰 질문에 「예」를 넣어도 되는 때인가. 지금 보는 작업 공간이 아니어도 된다. 첫 훅 기록이 생기기 전(시작 화면)에만 쓴다
function trustYesBlock(w, term) {
  if (!term || w.term !== term || (w.origin !== 'child' && w.pjTrust !== true) || w.done === true || w.startSeen === true || S.closing || S.quitAsking || S.restarting) return true;
  return !L.isClaudeFront(OPEN.termProc(w), w.claudeProc) || ST.readAgentState(w) !== null;
}
// @MX:ANCHOR [trust-yes] 하위 세션의 폴더 신뢰 질문에 앱이 「예」를 고른다(child R34b, 사용자 결정 2026-12-25)
// @MX:SPEC docs/specs/session-adapter.md
// @MX:WARN termTrust 가 정확히 읽은 화면에만, 방향키와 Enter 만 쓴다. 다른 시작 질문·권한 질문에는 쓰지 않는다
// @MX:REASON 신뢰는 그 폴더의 설정과 훅이 묻지 않고 실행되게 한다. 다른 창에 쓰면 사용자가 정하지 않은 것을 허락하게 된다
async function trustYes(w) {
  const term = w.term;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK || w.menuPickBusy || trustYesBlock(w, term)) return false;
  w.menuPickBusy = true;
  try {
    let expectN = w.ptyInN; const m0 = L.termTrust(await READ.readSnapOf(w)); // 입력 횟수를 화면보다 먼저 적어, 읽는 사이 들어온 사용자 입력을 놓치지 않는다
    if (!m0.ok || trustYesBlock(w, term) || w.ptyInN !== expectN) return false;
    w.trustTries = (w.trustTries || 0) + 1;
    const sig = L.termMenuSig(m0); const same = (m) => m.ok && L.termMenuSig(m) === sig;
    if (m0.cur !== m0.yes) { TUI.write(w, (m0.yes > m0.cur ? '\x1b[B' : '\x1b[A').repeat(Math.abs(m0.yes - m0.cur)), 'choice', term); expectN = w.ptyInN; }
    const t0 = Date.now(); let mark = -1; // 커서가 「예」에 있고 출력이 300ms 가라앉은 것을 두 번 읽어 확인한 뒤에만 Enter 를 넣는다
    for (;;) {
      if (Date.now() - t0 >= 3000) return false;
      const at = w.lastOutputAt; const m = L.termTrust(await READ.readSnapOf(w));
      if (trustYesBlock(w, term) || w.ptyInN !== expectN) return false;
      const on = same(m) && m.cur === m.yes && w.lastOutputAt === at;
      if (on && mark === at) break;
      mark = on ? at : -1; await READ.sleepMs(300);
    }
    if (trustYesBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== mark) return false;
    TUI.write(w, '\r', 'choice', term); w.startPickAt = Date.now();
    return true;
  } catch { return false; } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
}
// @MX:ANCHOR [read-menu-pick] 사용자가 읽기 화면에서 고른 선택지를 터미널의 선택 창에 넣는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 방향키와 Enter 말고는 쓰지 않는다. 권한 확인 창에는 쓰지 않는다. 폴더 신뢰 질문은 하위 세션이면 앱이 먼저 「예」를 고르고(trustYes), 여기서는 사용자가 카드에서 고른 답만 넣는다
// @MX:REASON 화면을 잘못 읽으면 다른 선택지가 눌린다. 권한 확인 창에 쓰면 사용자 대신 답하게 된다
ipcMain.handle('read:menu-pick', async (e, id, index, sig) => {
  const w = SYS.wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || !Number.isInteger(index) || index < 0 || index > 8 || typeof sig !== 'string' || sig.length > 6000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = menuPickBlock(w, term); if (b0) return { ok: false, reason: b0 };
    const n0 = w.ptyInN; let expectN = n0;
    const m0 = L.termPick(await READ.readSnapOf(w));
    if (!m0.ok || L.termMenuSig(m0) !== sig || index >= m0.opts.length) return { ok: false, reason: 'menu-gone' };
    const b1 = menuPickBlock(w, term); if (b1) return { ok: false, reason: b1 };
    if (m0.cur !== index) {
      const diff = index - m0.cur;
      const keys = (diff > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(diff));
      if (w.ptyInN !== n0) return { ok: false, reason: 'menu-gone' };
      const t0 = Date.now();
      try { TUI.write(w, keys, 'choice', term); } catch { return { ok: false, reason: 'nosession' }; }
      expectN = w.ptyInN; // 쓰기(markIn 포함) 바로 뒤 값
      for (;;) {
        await READ.sleepMs(L.READ_FIRST_POLL_MS);
        if (w.ptyInN !== expectN || menuPickBlock(w, term)) return { ok: false, reason: 'menu-moved' };
        const m = L.termPick(await READ.readSnapOf(w));
        if (m.ok && L.termMenuSig(m) === sig && m.cur === index) break;
        if (Date.now() - t0 >= 1500) return { ok: false, reason: 'menu-moved' };
      }
    }
    const ok = (s) => { const m = L.termPick(s); return m.ok && L.termMenuSig(m) === sig && m.cur === index; };
    const st = await menuSettle(w, term, expectN, ok);
    if (!st) return { ok: false, reason: 'menu-moved' };
    if (menuPickBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== st.mark) return { ok: false, reason: 'menu-moved' };
    try { TUI.write(w, '\r', 'choice', term); } catch { return { ok: false, reason: 'menu-moved' }; }
    w.startPickAt = Date.now(); // 시작 질문이었으면 답 대기 표시를 바로 거둔다(child R34a)
    return { ok: true };
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});
// 권한 질문 카드에 쓰기 전에 동기로 보는 조건(작업 공간 활성·Claude 가 앞·훅이 답 대기를 알림). 막는 이유 또는 ''.
// 선택 창(menuPickBlock)과 반대로 훅의 waiting 이 있어야 쓴다: 화면 글만으로는 쓰지 않는다
function permPickBlock(w, term) {
  if (!(w.term === term && w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting)) return 'invalid';
  if (!L.isClaudeFront(OPEN.termProc(w), w.claudeProc)) return 'nosession';
  const cx = READ.readCtxOf(w, Date.now());
  if (cx.hooked !== true) return 'nosession';
  if (cx.rawState !== 'waiting') return 'perm-notready';
  return '';
}
// menuSettle 과 같은 가라앉기 확인. 막는 조건만 permPickBlock 이다
async function permSettle(w, term, expectN, check) {
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 >= 1500 || permPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await READ.readSnapOf(w))) return null;
    const mark = w.lastOutputAt;
    await READ.sleepMs(300);
    if (w.lastOutputAt !== mark) continue;
    if (permPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await READ.readSnapOf(w))) return null;
    if (w.lastOutputAt !== mark) continue;
    return { mark };
  }
}
// @MX:ANCHOR [read-perm-pick] 사용자가 읽기 화면의 권한 질문 카드에서 고른 답을 터미널의 권한 질문 상자에 넣는다(R35)
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 방향키와 Enter 말고는 쓰지 않는다. 숫자 키를 쓰지 않는다. 사용자가 고른 선택지 말고는 넣지 않는다
// @MX:REASON 권한 질문의 답은 도구 실행을 허락한다. 화면을 잘못 읽거나 질문이 바뀐 뒤에 쓰면 사용자가 보지 않은 것을 허락하게 된다
ipcMain.handle('read:perm-pick', async (e, id, index, sig) => {
  const w = SYS.wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || !Number.isInteger(index) || index < 0 || index > 5 || typeof sig !== 'string' || sig.length > 200000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = permPickBlock(w, term); if (b0) return { ok: false, reason: b0 };
    const n0 = w.ptyInN; let expectN = n0;
    const same = (s, cur) => { const p = s && Number.isInteger(s.cursorY) && Number.isInteger(s.cols) ? L.termPerm(s) : { ok: false }; return p.ok && L.termPermSig(p) === sig && L.termPermCanPick(p, index) && (cur === undefined || p.cur === cur) ? p : null; };
    const p0 = same(await READ.readSnapOf(w));
    if (!p0) return { ok: false, reason: 'perm-gone' };
    const b1 = permPickBlock(w, term); if (b1) return { ok: false, reason: b1 };
    if (p0.cur !== index) {
      const diff = index - p0.cur;
      const keys = (diff > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(diff));
      if (w.ptyInN !== n0) return { ok: false, reason: 'perm-gone' };
      const t0 = Date.now();
      try { TUI.write(w, keys, 'choice', term); } catch { return { ok: false, reason: 'nosession' }; }
      expectN = w.ptyInN; // 쓰기(markIn 포함) 바로 뒤 값
      for (;;) {
        await READ.sleepMs(L.READ_FIRST_POLL_MS);
        if (w.ptyInN !== expectN || permPickBlock(w, term)) return { ok: false, reason: 'perm-moved' };
        if (same(await READ.readSnapOf(w), index)) break;
        if (Date.now() - t0 >= 1500) return { ok: false, reason: 'perm-moved' };
      }
    }
    const st = await permSettle(w, term, expectN, (s) => !!same(s, index));
    if (!st) return { ok: false, reason: 'perm-moved' };
    if (permPickBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== st.mark) return { ok: false, reason: 'perm-moved' };
    try { TUI.write(w, '\r', 'choice', term); } catch { return { ok: false, reason: 'perm-moved' }; }
    if (p0.opts[index].kind === 'no') w.escAt = Date.now(); // 거절은 턴을 끊는다. 훅은 이때 기록을 고치지 않아 waiting 이 남는다: Esc 로 끊은 턴과 같게 다룬다(escInterrupted)
    return { ok: true };
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});
// @MX:ANCHOR [read-survey-pick] 사용자가 읽기 화면에서 고른 평점 답을 터미널에 넣는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 숫자 키 한 글자만 쓴다. 입력줄이 비어 있지 않으면 쓰지 않는다
// @MX:REASON 숫자가 입력줄의 글로 들어가면 사용자가 쓰지 않은 글이 남는다
ipcMain.handle('read:survey-pick', async (e, id, key, sig) => {
  const w = SYS.wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || typeof key !== 'string' || !/^[0-9]$/.test(key) || typeof sig !== 'string' || sig.length > 6000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = menuPickBlock(w, term, true); if (b0) return { ok: false, reason: b0 };
    const expectN = w.ptyInN;
    const ok = (s) => { const m = L.termSurvey(s); return m.ok && m.sig === sig && m.opts.some((o) => o.key === key); };
    // 작업 중에는 시간 표시가 계속 바뀌어 출력이 가라앉지 않는다. 그래서 조용해지기를 기다리지 않고, 쓰기 바로 전에 화면에 같은 평점 질문이 있는지만 본다
    if (!ok(await READ.readSnapOf(w))) return { ok: false, reason: 'survey-gone' };
    if (menuPickBlock(w, term, true) || w.ptyInN !== expectN) return { ok: false, reason: 'survey-gone' };
    try { TUI.write(w, key, 'rate', term); } catch { return { ok: false, reason: 'nosession' }; }
    const t0 = Date.now();
    for (;;) {
      await READ.sleepMs(L.READ_FIRST_POLL_MS);
      const s = await READ.readSnapOf(w);
      if (s && !L.termSurvey(s).ok) {
        // 읽은 뒤 쓰기 전에 질문이 먼저 닫혔으면 숫자가 빈 입력줄의 글로 남는다: 그 한 글자만 지운다
        const pb = L.promptBoxCheck(s, key);
        if (pb.ok && pb.why === 'same') { try { TUI.write(w, '\x7f', 'rate', term); } catch { /* 세션이 끝남 */ } return { ok: false, reason: 'survey-gone' }; }
        return { ok: true };
      }
      if (Date.now() - t0 >= 1500) return { ok: false, reason: 'survey-stay' };
    }
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  ASK_DONE_MAX, ASK_FAKE, askVerifyOf, saskDirReady, askDoneOf, SASK_DONE_MAX, saskDoneOf, saskReadReq, saskWriteAns, saskCleanFiles, saskonDrop, trustYes
});
