'use strict';
// @MX:NOTE Claude Code 터미널 화면 글을 읽는 순수 함수와 상수(권한 질문 상자, 선택 창, 평점 질문, 입력줄 상자, 작업 중·대기열 표시). Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/session-adapter.md
// 이 파일은 base 뒤, 다른 lib 파일 앞에 온다. base 밖의 lib 파일을 쓰지 않는다(session-adapter R2).
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  BAD_CHARS_G,
} = isNode ? require('./base') : globalThis.MaruLibParts;

// @MX:ANCHOR [cc-screen] 어댑터 서술자: 화면 견본을 맞춘 Claude Code 판과 화면 읽기 함수 모음의 시작
// @MX:SPEC docs/specs/session-adapter.md
const CC_SCREEN = { id: 'claude-code-tui', checked: '2.1.34x' };

// Claude Code 입력란의 위·아래 경계선(─ 가 이어진 줄. 옛 모양의 ╭╰ 도 받는다)
function isPromptBorder(s) { return typeof s === 'string' && /^[╭╰]?─{8,}/.test(s.trim()); }
// 화면 줄(lines)과 커서 줄(cursorY)로, 커서에서 입력란 첫 줄(up) 또는 마지막 줄까지 몇 줄인지 센다.
// Claude Code 에는 입력 전체의 맨 앞·끝으로 가는 키가 없고, 첫 줄에서 ↑ 를 더 누르면 이전 입력 이력으로 넘어간다. 그래서 줄 수를 정확히 세어 그만큼만 보낸다.
// 커서가 입력란 안(위·아래 모두 경계선이 보임)이 아니면 0: 그때는 줄 안에서만 움직인다.
function promptEdgeRows(lines, cursorY, up) {
  if (!Array.isArray(lines) || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length || isPromptBorder(lines[cursorY])) return 0;
  let a = -1; let b = -1;
  for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
  for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
  if (a < 0 || b < 0) return 0;
  return up ? cursorY - a - 1 : b - cursorY - 1;
}

// 화면 판정(순수). snap = { lines:[문자열], plain:[문자열], cursorX, cursorY, rows, cols }. plain 은 lines 와 같은 줄 수이고 흐린 글자(안내 글) 칸을 공백으로 바꾼 글이다.
// 경계선·커서·선택 창 흔적은 lines 로, 비어 있음과 글 비교는 plain 으로 본다. text 가 없으면 사전 확인(상자 안이 비어 있고 커서가 입력줄 표시 줄에 있어야 한다), 있으면 사후 확인(붙여넣은 글이 상자 안에 보여야 한다) -> { ok, why }
const PB_MAX_LINES = 1000; const PB_MAX_LINE = 2000; const PB_BOX_MAX = 30; const PB_TRACE_ABOVE = 6; const PB_FOLD_MIN = 800;
// 비교 전에 NFC 로 맞춘다: 맥에서 끌어다 놓은 파일 경로는 한글이 풀어쓴(NFD) 꼴일 수 있는데, Claude Code 는 입력을 모아쓴(NFC) 꼴로 그린다(12-17 맥 실측)
const pbNoWs = (s) => s.normalize('NFC').replace(/\s+/g, '');
// 상자 밖의 선택 창 흔적: 커서 표시가 붙은 번호 선택지, 숫자+쌍점 줄이 둘 이상 이어진 설문. 이유 문자열 또는 null(promptBoxCheck·promptBoxImages 가 같이 쓴다)
function pbOutsideTrace(lines, a, b) {
  let run = 0;
  for (let i = Math.max(0, a - PB_TRACE_ABOVE); i < lines.length; i++) { // 상자 위로는 가까운 몇 줄만 본다: 설문·선택지는 상자 바로 위나 아래에 뜬다. 화면 위쪽의 지난 답변 글(「1단계: …, 2단계: …」)이 막지 않게
    if (i >= a && i <= b) { run = 0; continue; }
    const t = lines[i].replace(/^[\s│]+/, '');
    if (/^[❯>]\s*\d+\s*[.)]/.test(t)) return 'choice';
    if ((t.match(/(?:^|\s)\d+:\s/g) || []).length >= 2) return 'survey'; // 한 줄에 `숫자: ` 가 둘 이상
    if (/^\d+:\s/.test(t)) { run++; if (run >= 2) return 'survey'; } else run = 0;
  }
  return null;
}
function promptBoxCheck(snap, text) {
  const no = (why) => ({ ok: false, why });
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no('shape');
    const { lines, cursorX, cursorY, rows, cols } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES) return no('size');
    if (!Number.isInteger(cursorX) || cursorX < 0 || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return no('shape');
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) return no('shape');
    for (const s of lines) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const plain = snap.plain; // 흐린 글자 칸을 공백으로 바꾼 같은 줄들. 비어 있음·글 비교는 이것으로 본다(안내 글은 흐리고 입력된 글은 흐리지 않다)
    if (!Array.isArray(plain) || plain.length !== lines.length) return no('plain');
    for (const s of plain) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const post = text !== undefined && text !== null;
    if (post && typeof text !== 'string') return no('shape');
    if (isPromptBorder(lines[cursorY])) return no('cursor');
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0) return no('border');
    if (b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return no('border');
    // 입력줄 표시: 위 경계선 바로 다음 줄이 > 또는 ❯ 로 시작한다(앞의 공백·│ 는 허용)
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return no('marker');
    if (first.length > 1 && !/[  ]/.test(first[1])) return no('marker'); // 표시 뒤는 공백(U+00A0 포함)이거나 줄 끝
    if (!post) { // 사전 확인: 상자 안은 정확히 한 줄이고, 커서는 입력줄 표시 바로 뒤(표시 칸 + 1 또는 + 2)에 있다
      if (b - a - 1 !== 1) return no('box');
      if (cursorY !== a + 1) return no('cursor');
      const col = lines[a + 1].length - first.length; // 표시 앞은 공백·│ 뿐(한 칸 글자)이라 글자 위치가 칸 위치다
      if (cursorX !== col + 1 && cursorX !== col + 2) return no('cursor');
    }
    const trace = pbOutsideTrace(lines, a, b); if (trace) return no(trace);
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t; // 입력줄 표시(plain 에 없으면 글이 남은 것으로 본다)
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    const inner = pbNoWs(parts.join('\n'));
    if (!post) return inner === '' ? { ok: true, why: 'empty' } : no('notempty');
    const tl = text.split('\n'); const l1 = pbNoWs(tl[0]); if (!l1) return no('text');
    const oneLine = tl.length === 1;
    if (/^\[Pastedtext#\d+/.test(inner) && (!oneLine || Array.from(text).length >= PB_FOLD_MIN)) return { ok: true, why: 'folded' }; // 접힘 표시는 여러 줄이거나 800자 이상인 글에만
    if (oneLine) return inner === pbNoWs(text) ? { ok: true, why: 'same' } : no('mismatch'); // 한 줄 글: 공백을 뺀 전체가 같아야 한다(상자 안 줄바꿈은 이어 붙여 비교)
    if (inner.startsWith(l1) && /^\[Pastedtext#\d+/.test(inner.slice(l1.length))) return { ok: true, why: 'folded' }; // 첫 줄 뒤에 접힌 나머지(슬래시 명령은 첫 줄을 따로 넣는다, slashPaste R8)
    const pre = Array.from(l1).length < 8 ? l1 + pbNoWs(tl[1]) : l1; // 여러 줄 글: 첫 줄 전체(8자 미만이면 둘째 줄까지)로 시작해야 한다
    return inner.startsWith(pre) ? { ok: true, why: 'prefix' } : no('mismatch');
  } catch { return no('shape'); }
}
// 이미지 붙이기용 화면 판정(순수). 상자 안 글(plain, 공백 제외)이 `[Image #N]` 표시 count 개로만 이뤄졌는지(text 가 있으면 표시 count 개 + 글인지) 본다.
// 경계선·커서(상자 안)·상자 밖 선택 창 흔적은 promptBoxCheck 와 같다. 글 비교 규칙도 promptBoxCheck 의 사후 확인과 같다 -> { ok, why }
const PB_IMG_ONE = /^\[Image#\d+\]/;
function promptBoxImages(snap, count, text) {
  const no = (why) => ({ ok: false, why });
  try {
    if (!Number.isInteger(count) || count < 1 || count > 20) return no('count');
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no('shape');
    const { lines, cursorX, cursorY, rows, cols } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES) return no('size');
    if (!Number.isInteger(cursorX) || cursorX < 0 || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return no('shape');
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) return no('shape');
    for (const s of lines) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const plain = snap.plain;
    if (!Array.isArray(plain) || plain.length !== lines.length) return no('plain');
    for (const s of plain) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    if (text !== undefined && text !== null && typeof text !== 'string') return no('shape');
    const hasText = typeof text === 'string' && text !== '';
    if (isPromptBorder(lines[cursorY])) return no('cursor');
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0) return no('border');
    if (b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return no('border');
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return no('marker');
    if (first.length > 1 && !/[  ]/.test(first[1])) return no('marker');
    const trace =pbOutsideTrace(lines, a, b); if (trace) return no(trace);
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t;
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    let rest = pbNoWs(parts.join('\n')); let k = 0;
    for (let m = PB_IMG_ONE.exec(rest); m; m = PB_IMG_ONE.exec(rest)) { k++; rest = rest.slice(m[0].length); }
    if (k !== count) return no('count');
    if (!hasText) return rest === '' ? { ok: true, why: 'images' } : no('extra');
    const tl = text.split('\n'); const l1 = pbNoWs(tl[0]); if (!l1) return no('text');
    const oneLine = tl.length === 1;
    if (/^\[Pastedtext#\d+/.test(rest) && (!oneLine || Array.from(text).length >= PB_FOLD_MIN)) return { ok: true, why: 'folded' };
    if (oneLine) return rest === pbNoWs(text) ? { ok: true, why: 'same' } : no('mismatch');
    const pre = Array.from(l1).length < 8 ? l1 + pbNoWs(tl[1]) : l1;
    return rest.startsWith(pre) ? { ok: true, why: 'prefix' } : no('mismatch');
  } catch { return no('shape'); }
}

// 입력 상자 안의 글(공백을 뺀 것. 흐린 안내 글은 뺀다). 상자를 못 찾으면 null
function promptBoxText(snap) {
  try {
    const { lines, plain, cursorY } = snap; if (stopScreenState(snap).box === 'none') return null;
    let a = cursorY - 1; let b = cursorY + 1; while (!isPromptBorder(lines[a])) a--; while (!isPromptBorder(lines[b])) b++;
    return pbNoWs(plain.slice(a + 1, b).map((x, i) => { const t = x.replace(/^[\s│]+|[\s│]+$/g, ''); return i === 0 ? t.replace(/^[>❯]/, '') : t; }).join('\n'));
  } catch { return null; }
}
// 화면 글(lines)에 지금 보내기 키 안내(`ctrl+x ctrl+s`)가 있는가
const QUEUE_LINE_RE = /^\s*⎿\s+Queued\b.{0,40}ctrl\+x ctrl\+s to send now\s*$/; // 대기열 표시 줄의 모양 그대로일 때만(대화 글에 든 같은 낱말은 맞지 않는다)
function queueKeyShown(lines) {
  try { return Array.isArray(lines) && lines.length <= PB_MAX_LINES && lines.some((l) => typeof l === 'string' && l.length <= PB_MAX_LINE && QUEUE_LINE_RE.test(l)); } catch { return false; }
}

// 화면의 상자 밖 가까운 줄에 「맡아 둔 초안이 있다」는 Claude Code 표시(`draft stashed`, 옛 판 `Stashed (auto-restores after submit)`)가 있는가.
// Ctrl+S 는 쓰던 글을 맡아 두고 입력줄을 비우며, 다음 글을 보내면 저절로 되돌린다. 맡아 두는 자리는 하나뿐이라 이 표시가 있는데 또 맡기면 앞 글이 사라진다(2.1.358 실측)
const STASH_RE = /(?:^|[\s·])draft stashed\s*$|Stashed \(auto-restores/i;
function stashShown(snap) {
  try {
    const { lines, cursorY } = snap; if (!Array.isArray(lines) || lines.length > PB_MAX_LINES || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return false;
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0) return false;
    for (let i = Math.max(0, a - 2); i <= Math.min(lines.length - 1, b + 3); i++) if ((i < a || i > b) && typeof lines[i] === 'string' && lines[i].length <= PB_MAX_LINE && STASH_RE.test(lines[i])) return true;
    return false;
  } catch { return false; }
}

// ---- 작업 중 표시(esc to interrupt)와 멈추기용 화면 판독 ----
const STOP_KEY_RE = /esc to interrupt/i; const STOP_KEY_ABOVE = 10; const STOP_KEY_BELOW = 6; // 입력 상자 위 10줄·아래 6줄 안의 줄만 본다(대화 글의 같은 낱말을 줄이려는 거름)
// 화면 줄(lines)에서 상자 경계선(a: 위, b: 아래 줄 번호) 밖 가까운 줄에 `esc to interrupt` 가 있는가
function stopKeyShown(lines, a, b) {
  try {
    if (!Array.isArray(lines) || lines.length > PB_MAX_LINES || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b >= lines.length) return false;
    for (let i = Math.max(0, a - STOP_KEY_ABOVE); i <= Math.min(lines.length - 1, b + STOP_KEY_BELOW); i++) {
      if (i >= a && i <= b) continue;
      const s = lines[i];
      if (typeof s === 'string' && s.length <= PB_MAX_LINE && STOP_KEY_RE.test(s)) return true;
    }
    return false;
  } catch { return false; }
}
// 화면 줄(lines)의 상자 밖 모든 줄(가까운 줄만이 아니다)에 `esc to interrupt` 가 있는가. 멈춤 확인("사라졌다")이 쓴다
function stopKeyAnywhere(lines, a, b) {
  try {
    if (!Array.isArray(lines) || lines.length > PB_MAX_LINES || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b >= lines.length) return true; // 모르면 있는 것으로 본다
    for (let i = 0; i < lines.length; i++) {
      if (i >= a && i <= b) continue;
      const s = lines[i];
      if (typeof s !== 'string' || s.length > PB_MAX_LINE || STOP_KEY_RE.test(s)) return true;
    }
    return false;
  } catch { return true; }
}
// 화면 사진의 멈추기용 판독 -> { box: 'none'|'empty'|'filled', key, any }. key 는 상자 가까운 줄만 본 값(멈추기 전 "보인다"), any 는 상자 밖 모든 줄을 본 값(멈춤 확인 "사라졌다"). empty 는 promptBoxCheck(snap).ok 와 같다(상자가 비고 커서가 입력줄). filled 는 상자 안에 흐리지 않은 글이 있다. 그 밖(상자를 못 찾음·선택 창 흔적·모양 이상)은 { box:'none', key:false } (any 없음)
function stopScreenState(snap) {
  const none = { box: 'none', key: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain) || snap.plain.length !== snap.lines.length) return none;
    const { lines, plain, cursorY } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return none;
    for (let i = 0; i < lines.length; i++) if (typeof lines[i] !== 'string' || typeof plain[i] !== 'string' || lines[i].length > PB_MAX_LINE || plain[i].length > PB_MAX_LINE) return none;
    if (isPromptBorder(lines[cursorY])) return none;
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0 || b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return none;
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return none;
    if (pbOutsideTrace(lines, a, b)) return none;
    const key = stopKeyShown(lines, a, b); const any = stopKeyAnywhere(lines, a, b);
    if (promptBoxCheck(snap).ok) return { box: 'empty', key, any };
    for (let i = a + 1; i < b; i++) if (/^[❯>]\s*\d+\s*[.)]/.test(lines[i].replace(/^[\s│]+/, ''))) return none; // 상자 안에 커서 표시가 붙은 번호 선택지가 있다: 입력줄이 아니라 선택 창일 수 있다. 쓰던 글로 보지 않는다(지우는 Ctrl+C 를 쓰지 않게)
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t;
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    return pbNoWs(parts.join('\n')) !== '' ? { box: 'filled', key, any } : none;
  } catch { return none; }
}

// ---- 터미널 미리보기: 터미널 화면에서 입력줄 상자 위의 마지막 줄들 ----
const TERM_PEEK_DEFAULT = 8; const TERM_PEEK_MAX = 20; const TERM_PEEK_LINE = 200;
// snap = { lines:[문자열], cursorY, rows } (promptBoxCheck 가 받는 모양의 일부) -> { lines:[문자열] }. 예외를 던지지 않는다
function termPeek(snap, maxLines) {
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return { lines: [] };
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES) return { lines: [] };
    for (const s of src) if (typeof s !== 'string') return { lines: [] };
    const max = Number.isInteger(maxLines) && maxLines >= 1 ? Math.min(maxLines, TERM_PEEK_MAX) : TERM_PEEK_DEFAULT;
    let end = src.length; // 이 줄 앞까지가 후보
    for (let b = src.length - 1; b > 0; b--) {
      if (!isPromptBorder(src[b])) continue;
      let a = -1; for (let i = b - 1; i >= 0; i--) if (isPromptBorder(src[i])) { a = i; break; }
      if (a >= 0 && b - a - 1 >= 1 && b - a - 1 <= PB_BOX_MAX) { end = a; break; }
    }
    const out = [];
    for (let i = end - 1; i >= 0 && out.length < max; i--) {
      const l = src[i].slice(0, PB_MAX_LINE).replace(/\t/g, ' ').replace(BAD_CHARS_G, '').trimEnd();
      const c = [...l].slice(0, TERM_PEEK_LINE).join('').trimEnd();
      if (!c) { if (!out.length || out[out.length - 1] === '') continue; out.push(''); } else out.push(c);
    }
    out.reverse();
    while (out.length && out[0] === '') out.shift();
    return { lines: out };
  } catch { return { lines: [] }; }
}

// ---- 세션 화면 카드: 읽기 화면이 카드로 읽지 못한 질문·확인 창을 터미널 대신 앱 안에서 보여 주고 키 단추로 답하게 한다(app/CLAUDE.md 제품 전제) ----
const SCREEN_CARD_DEFAULT = 24; const SCREEN_CARD_MAX = 40; const SCREEN_CARD_LINE = 200;
// snap = { lines:[문자열] } -> { lines:[문자열] }: 화면 전체에서 끝 공백·제어 문자를 지우고, 빈 줄은 하나로 줄이고, 위아래 빈 줄을 뺀 마지막 max 줄. 예외를 던지지 않는다
function screenCard(snap, maxLines) {
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return { lines: [] };
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES) return { lines: [] };
    for (const s of src) if (typeof s !== 'string') return { lines: [] };
    const max = Number.isInteger(maxLines) && maxLines >= 1 ? Math.min(maxLines, SCREEN_CARD_MAX) : SCREEN_CARD_DEFAULT;
    const out = [];
    for (const s of src) {
      const l = [...s.slice(0, PB_MAX_LINE).replace(/\t/g, ' ').replace(BAD_CHARS_G, '')].slice(0, SCREEN_CARD_LINE).join('').trimEnd();
      if (!l) { if (out.length && out[out.length - 1] !== '') out.push(''); } else out.push(l);
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    const cut = out.slice(-max);
    while (cut.length && cut[0] === '') cut.shift();
    return { lines: cut };
  } catch { return { lines: [] }; }
}
// 카드의 키 단추가 pty 에 쓰는 글. appCursor: 터미널이 응용 커서 키 방식이면 방향키를 ESC O 로 보낸다. 모르는 키는 ''
const SCREEN_KEYS = ['up', 'down', 'enter', 'esc', 'tab'];
function screenKeySeq(key, appCursor) {
  if (key === 'up') return appCursor ? '\x1bOA' : '\x1b[A';
  if (key === 'down') return appCursor ? '\x1bOB' : '\x1b[B';
  if (key === 'enter') return '\r';
  if (key === 'esc') return '\x1b';
  if (key === 'tab') return '\t';
  return '';
}
// 카드의 글 칸에서 넣는 글(Enter 는 따로 누른다): 한 줄, 제어 문자 없음, 500자 안쪽만. 아니면 ''
function screenTypeText(s) {
  if (typeof s !== 'string') return '';
  const t = s.replace(/[\r\n]+/g, ' ');
  if (!t.trim() || t.length > 500 || /[\x00-\x1f\x7f]/.test(t)) return '';
  return t;
}

// ---- 터미널의 선택 창(❯ 표시가 붙은 목록): 읽기 화면이 카드로 그린다 ----
const TERM_PERM_RE = /do you want|don['’]t ask again|allow|proceed|permission|trust/i;
const TERM_MENU_HEAD_MAX = 12; const TERM_MENU_HEAD_LINE = 200; const TERM_MENU_OPT_LINE = 120;
// 번호 선택지를 받는 이름 아는 선택 창(머리글 첫 줄로 가린다). 권한 질문이 아닌 것만 둔다. 이 창들은 바닥 줄을 소문자(`enter to confirm`)로 쓰고 선택지에 `Don't ask again` 이 들 수 있다
// - 큰 세션 이어 열기(`claude --resume`): `This session is 2h 24m old and 324.1k tokens.` → 1. Resume from summary 2. Resume full session as-is 3. Don't ask again (2026-12-21 실제 화면)
const TERM_MENU_NUM_HEADS = [/^This session is \S.{0,40} old and \S.{0,40} tokens\.?$/u];
const TERM_MENU_NUM_OPT_RE = /^(\d)\. \S/u;
// snap = { lines:[문자열], … } -> { ok:true, head:[문자열], opts:[문자열], cur, foot } | { ok:false }. 예외를 던지지 않는다
function termMenu(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no;
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES) return no;
    for (const s of src) if (typeof s !== 'string' || s.length > PB_MAX_LINE) return no;
    let f = src.length - 1;
    while (f >= 0 && !src[f].trim()) f--;
    if (f < 1 || !/^enter to confirm\b/i.test(src[f].trim())) return no;
    let end = f - 1;
    while (end >= 0 && !src[end].trim()) end--;
    if (end < 0) return no;
    let start = end;
    while (start > 0 && src[start - 1].trim()) start--;
    const n = end - start + 1;
    if (n < 2 || n > 9) return no;
    let cur = -1; let col = -1;
    for (let i = start; i <= end; i++) {
      const m = /^(\s*)❯\s+(\S)/u.exec(src[i]);
      if (!m) continue;
      if (cur >= 0) return no;
      cur = i - start; col = src[i].length - src[i].replace(/^\s*❯\s+/u, '').length;
    }
    if (cur < 0) return no;
    const opts = [];
    for (let i = start; i <= end; i++) {
      const raw = src[i];
      let text;
      if (i - start === cur) text = raw.replace(/^\s*❯\s+/u, '');
      else {
        if (!/^\s/.test(raw)) return no;
        const lead = raw.length - raw.replace(/^\s+/, '').length;
        if (lead !== col) return no;
        text = raw.slice(lead);
      }
      text = text.replace(/[\s]+$/, '');
      if (!text || [...text].length > TERM_MENU_OPT_LINE) return no;
      if (text.replace(BAD_CHARS_G, '') !== text) return no;
      opts.push(text);
    }
    // 번호 선택지는 1부터 이어질 때만 번호 창 후보로 본다(머리글이 이름 아는 창인지는 아래에서 본다)
    const numbered = opts.every((o, i) => { const m = TERM_MENU_NUM_OPT_RE.exec(o); return !!m && Number(m[1]) === i + 1; });
    for (const o of opts) if (!numbered && (/^[(（[]?\s*[0-9０-９]/.test(o) || TERM_PERM_RE.test(o))) return no;
    if (new Set(opts).size !== opts.length) return no;
    for (let i = start; i <= f; i++) if (isPromptBorder(src[i])) return no;
    for (let i = end + 1; i < src.length; i++) if (isPromptBorder(src[i])) return no;
    let top = -1;
    for (let i = start - 1; i >= 0; i--) if (isPromptBorder(src[i])) { top = i; break; }
    if (top < 0 || /[╰╯╭╮│]/.test(src[top])) return no;
    const head = [];
    for (let i = top + 1; i < start; i++) {
      const l = src[i].replace(/\t/g, ' ').replace(BAD_CHARS_G, '').trim();
      head.push([...l].slice(0, TERM_MENU_HEAD_LINE).join('').trim());
    }
    while (head.length && head[0] === '') head.shift();
    while (head.length && head[head.length - 1] === '') head.pop();
    if (head.length < 1 || head.length > TERM_MENU_HEAD_MAX || head.some((l) => TERM_PERM_RE.test(l))) return no;
    if (numbered && !TERM_MENU_NUM_HEADS.some((re) => re.test(head[0]))) return no; // 번호 선택지는 이름 아는 창에서만 읽는다(머리가 잘린 권한 상자를 읽지 않게)
    return { ok: true, head, opts, cur, foot: src[f].replace(BAD_CHARS_G, '').trim() };
  } catch { return no; }
}
// 같은 선택 창인지 비교하는 값
function termMenuSig(m) { return m && Array.isArray(m.opts) && Array.isArray(m.head) ? m.head.join('\n') + '\n\n' + m.opts.join('\n') : ''; }

// ---- 시작할 때 뜨는 폴더 신뢰 질문: 읽기 화면이 카드로 그린다(R19a). 하위 세션에는 앱이 「예」를 넣고(child R34b), 그 밖에는 사용자가 카드에서 고른 것만 넣는다 ----
// 모양(2.1.358, 실제 화면으로 확인): 맨 위 ─ 가로줄, `Trust this folder?`(저장소의 아래 폴더에서는 `repository`), 경로, 설명, `No, exit`·`Yes, I trust this …` 두 선택지, `enter to confirm` 바닥 줄.
// 긴 경로는 줄마다 `│ ` 를 붙여 나눈다. Claude Code 2.1.232부터 안쪽 git 저장소는 상위 폴더를 신뢰했어도 따로 묻는다
// @MX:ANCHOR [term-trust] 터미널 화면에서 폴더 신뢰 질문을 읽는다
// @MX:SPEC docs/specs/session-adapter.md
// 모양이 하나라도 다르면 읽지 않는다. { ok:true, what:'folder'|'repository', path(나뉜 줄은 \n), extra, head, opts, cur, yes(신뢰 선택지의 번호) } | { ok:false }
const TERM_TRUST_NOTE_RE = /^Files here can run code without asking\.(?: Learn more(?:: https:\/\/code\.claude\.com\/docs\/\S+)?)?$/u;
function termTrust(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no;
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES || src.some((s) => typeof s !== 'string' || s.length > PB_MAX_LINE)) return no;
    let f = src.length - 1;
    while (f >= 0 && !src[f].trim()) f--;
    if (f < 1 || !/^enter to confirm\b/i.test(src[f].trim())) return no;
    let top = -1;
    for (let i = f; i >= 0; i--) if (isPromptBorder(src[i])) { top = i; break; }
    if (top < 0) return no;
    const rows = src.slice(top + 1, f).map((l) => l.replace(/\s+$/, ''));
    while (rows.length && !rows[0]) rows.shift();
    while (rows.length && !rows[rows.length - 1]) rows.pop();
    const t = /^Trust this (folder|repository)\?$/.exec((rows[0] || '').trim());
    if (!t || rows.length < 6 || rows.length > 40) return no;
    const opts = rows.slice(-2); let cur = -1;
    const labels = opts.map((l, i) => { const m = /^\s*❯\s+(.*)$/u.exec(l); if (m) cur = cur === -1 ? i : -2; return m ? m[1] : l.trim(); });
    const yes = labels.indexOf('Yes, I trust this ' + t[1]);
    if (cur < 0 || yes < 0 || labels[1 - yes] !== 'No, exit' || rows[rows.length - 3]) return no;
    let i = 1; while (i < rows.length - 3 && !rows[i]) i++;
    const parts = [];
    for (; i < rows.length - 3 && rows[i]; i++) parts.push(rows[i]);
    if (parts.length > 1 && !parts.every((l) => /^\s*│ /u.test(l))) return no; // 나뉜 경로는 줄마다 `│ ` 가 붙는다. 다른 글을 경로로 읽지 않는다
    const p = parts.map((l) => l.replace(parts.length > 1 ? /^\s*│ /u : /^\s*(?:│ )?/u, '')).join('\n'); // 나뉜 자리의 빈칸은 화면에서 알 수 없다: 이어 붙이지 않고 줄 그대로 둔다
    const note = rows.slice(i, -3).map((l) => l.trim()).filter(Boolean).join(' ');
    if (!/^[/~]/.test(p) || p.length > 2000 || [p.replace(/\n/g, ''), note].some((s) => s.replace(BAD_CHARS_G, '') !== s)) return no;
    // extra: 늘 있는 안내 말고 더 적힌 글(미리 허락된 규칙 등의 경고). 카드가 숨기지 않고 그대로 보인다
    const extra = TERM_TRUST_NOTE_RE.test(note) ? '' : note;
    return { ok: true, what: t[1], path: p, extra, head: rows.slice(0, -3).map((l) => l.trim()), opts: labels, cur, yes };
  } catch { return no; }
}
// 카드에서 고를 수 있는 창(폴더 신뢰 질문 또는 선택 창). main 의 고르기(read:menu-pick)와 시작 질문 살피기가 함께 쓴다
function termPick(snap) { const t = termTrust(snap); return t.ok ? t : termMenu(snap); }

// ---- 터미널의 권한 질문 상자: 읽기 화면이 카드로 그린다(R35) ----
// 권한 질문 상자는 termMenu 가 읽지 않는다(번호 선택지·권한 문구를 거부한다). 이 판정만 권한 질문을 읽는다.
// 상자 모양: 맨 위 ─ 가로줄, 제목 줄, 설명 줄들, ╌ 점선, 내용, ╌ 점선, `Do you want …?` 질문 줄, 번호 선택지(` ❯ 1. Yes`, 이어지는 줄은 6칸 들여쓰기), 끝 안내 줄(없을 수 있다). 상자 아래에는 아무것도 없다.
// 새 CLI(2.1.34x, 실제 claude 화면으로 확인)는 설명 줄과 점선 사이, 닫는 점선과 질문 줄 사이, 선택지와 끝 안내 줄 사이에 빈 줄을 두고, 끝 안내 줄을 `tab to amend · esc to cancel` 로 쓴다.
// 묻기 규칙이 걸리면 닫는 점선과 질문 줄 사이에 `Rule Bash(…) … says to ask.`·`/permissions to …` 안내 줄(note)이 빈 줄로 둘러싸여 들어간다. 끝 안내 줄 아래 오른쪽으로 민 짧은 줄(8칸 이상 들여쓰기, 2줄까지)은 상자 밖 표시로 보고 건너뛴다.
// 내용이 길면 CLI 가 상자 윗부분을 잘라 내고 선택지 아래에 `↑ N more lines` 만 남긴다(전체 화면 모드에서는 위로 감긴 줄에도 남지 않는다. 실제 세션에서 확인). 그때는 partial 이다: 읽은 만큼만 돌려준다.
const TERM_PERM_Q_RE = /^Do you want\b.{0,300}\?$/u;
const TERM_PERM_RULE_RE = /^─{8,}$/u; const TERM_PERM_DASH_RE = /^╌{8,}$/u;
const TERM_PERM_MORE_RE = /^ ↑ (\d{1,5}) more lines?$/u;
const TERM_PERM_OPT_RE = /^ ([❯ ]) (\d)\. (\S.*)$/u; const TERM_PERM_CONT_RE = /^ {6}(\S.*)$/u;
const TERM_PERM_OPTS_MAX = 6; const TERM_PERM_OPT_LINES = 8; const TERM_PERM_HEAD_MAX = 10; const TERM_PERM_BODY_MAX = 400; const TERM_PERM_NOTE_MAX = 4;
const TERM_PERM_FOOT_RE = /^ (?:Esc to cancel\b|tab to amend\b.*\besc to cancel$)/u; const TERM_PERM_FOOT_NEW_RE = /^ tab to amend\b.*\besc to cancel$/u; const TERM_PERM_SIDE_RE = /^ {8,}\S/u; const TERM_PERM_SIDE_MAX = 60;
const TERM_PERM_BLANK_MAX = 2; // 질문 줄 위·끝 안내 줄 위 빈 줄의 수 한도(새 CLI 는 하나)
// 선택지 첫 줄로 답의 종류를 가른다: 'yes'(이번만 허용) | 'no'(거절) | 'broad'(그 밖의 모든 답. 다음부터 묻지 않게 하거나 모드를 바꾼다)
function termPermKind(first) { return first === 'Yes' ? 'yes' : /^No(?:$|[,\s])/u.test(first) ? 'no' : 'broad'; }
// @MX:ANCHOR [term-perm] 터미널 화면에서 권한 질문 상자를 읽는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 모양이 조금이라도 어긋나면 { ok:false } 다. 넉넉하게 읽지 않는다
// @MX:REASON 이 결과로 카드를 그리고 방향키와 Enter 를 쓴다. 잘못 읽으면 사용자가 본 것과 다른 답이 들어간다
// snap = { lines, cursorY? } -> { ok:true, title, desc:[…], body:[…], note:[…], q, opts:[{ n, lines:[…], kind }], cur, partial, more, foot } | { ok:false }. 예외를 던지지 않는다
function termPerm(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no;
    const view = snap.lines;
    if (view.length < 4 || view.length > PB_MAX_LINES) return no;
    for (const s of view) if (typeof s !== 'string' || s.length > PB_MAX_LINE) return no;
    const src = view; const cols = Number.isInteger(snap.cols) && snap.cols >= 8 ? snap.cols : 0;
    const isRule = (l) => TERM_PERM_RULE_RE.test(l) && (cols === 0 || l.length === cols); const isDash = (l) => TERM_PERM_DASH_RE.test(l) && (cols === 0 || l.length === cols); // 가로줄·점선은 0번 칸에서 시작해 폭 전체를 채운 줄만 인정한다
    const ruleLike = (l) => /^[─╌━┄┈╍═-]{4,}$/u.test(l.trim()); // 내용·머리 안에 선처럼 보이는 줄이 있으면 읽지 않는다(내용 안의 가짜 머리를 진짜 머리로 읽지 않게)
    let f = src.length - 1;
    while (f >= 0 && !src[f].trim()) f--;
    if (f < 3) return no;
    let e = f; let foot = ''; let more = 0;
    const side = (l) => TERM_PERM_SIDE_RE.test(l) && [...l.trim()].length <= TERM_PERM_SIDE_MAX;
    const blanksDown = (k) => { let b = 0; while (k >= 0 && !src[k].trim()) { k--; b++; } return b > TERM_PERM_BLANK_MAX ? -1 : k; }; // 빈 줄을 건너뛴 자리. 한도를 넘으면 -1
    for (let k = 0; k < 2 && e > 0 && side(src[e]); k++) { const u = blanksDown(e - 1); if (u < 0 || !(TERM_PERM_FOOT_NEW_RE.test(src[u]) || side(src[u]))) break; e = u; } // 새 끝 안내 줄 아래 오른쪽으로 민 짧은 줄(상자 밖)
    if (TERM_PERM_SIDE_RE.test(src[e])) return no;
    if (TERM_PERM_FOOT_RE.test(src[e])) { foot = src[e].trim(); e = blanksDown(e - 1); if (e < 0) return no; }
    const mm = TERM_PERM_MORE_RE.exec(src[e]);
    if (mm) { more = Number(mm[1]); e--; }
    while (e >= 0 && !src[e].trim()) e--;
    const opts = []; let pend = []; let i = e; let curRow = -1;
    for (; i >= 0; i--) {
      const o = TERM_PERM_OPT_RE.exec(src[i]);
      if (o) {
        if (pend.length + 1 > TERM_PERM_OPT_LINES) return no;
        const text = [o[3].replace(/\s+$/u, ''), ...pend]; pend = [];
        if (o[1] === '❯') { if (curRow >= 0) return no; curRow = i; }
        opts.unshift({ n: Number(o[2]), lines: text, kind: text.length > 1 && termPermKind(text[0]) === 'yes' ? 'broad' : termPermKind(text[0]), cur: o[1] === '❯' });
        if (opts.length > TERM_PERM_OPTS_MAX) return no;
        continue;
      }
      const c = TERM_PERM_CONT_RE.exec(src[i]);
      if (c) { pend.unshift(c[1].replace(/\s+$/u, '')); continue; }
      break;
    }
    if (pend.length || opts.length < 2 || curRow < 0) return no;
    for (let k = 0; k < opts.length; k++) if (opts[k].n !== k + 1) return no;
    for (const o of opts) for (const l of o.lines) if (l.replace(BAD_CHARS_G, '') !== l) return no;
    if (!opts.some((o) => o.kind === 'no')) return no;
    if (typeof snap.cursorY === 'number' && snap.cursorY !== curRow) return no;
    const qi = i;
    if (qi < 1 || !/^ \S/u.test(src[qi])) return no;
    const q = src[qi].trim();
    if (!TERM_PERM_Q_RE.test(q) || /\btrust\b|remote control/iu.test(q) || q.replace(BAD_CHARS_G, '') !== q) return no;
    const clean = (l) => l.replace(/\t/g, ' ').replace(BAD_CHARS_G, '').replace(/\s+$/u, '');
    // 질문 줄 위: 빈 줄, (안내 줄들, 빈 줄), 닫는 점선. 안내 줄은 빈 줄로 둘러싸여 있을 때만 읽는다
    let d = qi - 1; const note = [];
    if (!isDash(src[d])) {
      if (src[d] === undefined || src[d].trim()) return no;
      d = blanksDown(d); if (d < 0) return no;
      if (!isDash(src[d])) {
        for (; d >= 0 && src[d].trim(); d--) {
          if (isDash(src[d]) || ruleLike(src[d]) || !/^ \S/u.test(src[d]) || note.length >= TERM_PERM_NOTE_MAX || clean(src[d]).trim() !== src[d].trim()) return no;
          note.unshift(src[d].trim());
        }
        d = blanksDown(d); if (d < 0) return no;
        // 안내 줄은 `Rule …` 로 시작해 `/permissions …` 로 끝난다(사이는 꺾인 줄). 선택지처럼 보이는 줄이 있으면 읽지 않는다
        if (note.length < 2 || !/^Rule \S/u.test(note[0]) || !/^\/permissions\b/u.test(note[note.length - 1]) || note.some((l) => /^(?:[❯›>]|\d+\.)/u.test(l)) || /\btrust\b|remote control/iu.test(note.join(' '))) return no;
      }
      if (d < 0 || !isDash(src[d]) || src[d + 1].trim()) return no;
    }
    const body = []; let partial = false; let j = d - 1;
    for (; j >= 0; j--) {
      if (isDash(src[j])) break;
      if (ruleLike(src[j]) || (src[j] !== '' && !/^ /u.test(src[j]))) return no;
      body.unshift(clean(src[j]).replace(/^ (?:│ ?)?/u, ''));
      if (body.length > TERM_PERM_BODY_MAX) { partial = true; break; }
    }
    if (j < 0) partial = true;
    let title = ''; const desc = [];
    if (!partial) {
      const head = []; let t = j - 1;
      if (t >= 0 && !src[t].trim()) { t--; if (t >= 0 && !src[t].trim()) return no; } // 설명 줄과 점선 사이의 빈 줄 하나(새 CLI)
      for (; t >= 0; t--) {
        if (isRule(src[t])) break;
        if (ruleLike(src[t]) || !/^ \S/u.test(src[t]) || head.length >= TERM_PERM_HEAD_MAX) return no;
        head.unshift(clean(src[t]).trim());
      }
      if (t < 0) partial = true;
      if (!partial) {
        if (head.length < 1) return no;
        title = head[0].split(/\s{3,}/u)[0].trim();
        if (!title || [...title].length > 80 || /\btrust\b|remote control/iu.test(title)) return no;
        // Tip 줄은 설명에 넣지 않는다. 낱말 단위로 꺾인 다음 줄(앞줄 끝에 그 줄의 첫 낱말이 들어갈 자리가 없었던 줄)도 Tip 의 일부로 보고 뺀다
        let tip = false;
        for (let k = 1; k < head.length; k++) {
          const wrapped = tip && cols > 0 && 1 + [...head[k - 1]].length + 1 + [...head[k].split(/\s/u)[0]].length > cols;
          tip = /^Tip:/u.test(head[k]) || wrapped;
          if (!tip) desc.push([...head[k]].slice(0, TERM_MENU_HEAD_LINE).join(''));
        }
        if (more > 0) return no;
        for (let u = t - 1; u >= 0; u--) if (/^╌{8,}$/u.test(src[u].trim())) return no; // 맨 위 가로줄 위에 점선이 또 있다: 지금 읽은 머리가 다른 상자의 내용 안에 있을 수 있다
      }
    }
    if (partial && more === 0) return no;
    return { ok: true, title, desc, body: partial ? body.slice(-TERM_PERM_BODY_MAX) : body, note, q, opts: opts.map((o) => ({ n: o.n, lines: o.lines, kind: o.kind })), cur: opts.findIndex((o) => o.cur), partial, more, foot };
  } catch { return no; }
}
// 같은 권한 질문인지 비교하는 값. 선택 위치(cur)는 넣지 않는다
function termPermSig(p) {
  if (!p || p.ok !== true || !Array.isArray(p.opts)) return '';
  return [p.partial ? 'partial' : 'full', p.title, p.desc.join('\n'), p.body.join('\n'), (Array.isArray(p.note) ? p.note : []).join('\n'), p.q, p.opts.map((o) => o.n + '. ' + o.lines.join('\n')).join('\n')].join('\n\n');
}
// 카드에서 그 선택지를 고를 수 있는가. 질문 전체를 읽지 못했으면(partial) 거절만 고를 수 있다
function termPermCanPick(p, index) {
  if (!p || p.ok !== true || !Number.isInteger(index) || index < 0 || index >= p.opts.length) return false;
  return p.partial !== true || p.opts[index].kind === 'no';
}

// ---- 터미널의 평점 질문(입력줄 상자 위의 `1: Bad  2: Fine` 줄): 읽기 화면이 카드로 그린다 ----
// snap -> { ok:true, q, opts:[{ key, label }], sig } | { ok:false }. promptBoxCheck 가 survey 로 막는 화면에서만 읽는다. 예외를 던지지 않는다
function termSurvey(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain)) return no;
    const pb = promptBoxCheck(snap);
    if (pb.ok || pb.why !== 'survey') return no;
    const src = snap.lines;
    let at = -1; let opts = null;
    for (let i = 0; i < src.length; i++) {
      const t = src[i].replace(/^[\s│]+/, '').replace(/[\s│]+$/, '');
      const m = t.match(/(?:^|\s)\d+:\s/g);
      if (!m || m.length < 2) continue;
      const parts = t.split(/\s{2,}/);
      const got = [];
      for (const p of parts) {
        const mm = /^(\d): (\S(?:.*\S)?)$/u.exec(p);
        if (!mm || [...mm[2]].length > 24 || /[0-9:]/.test(mm[2])) { got.length = 0; break; }
        got.push({ key: mm[1], label: mm[2] });
      }
      if (got.length < 2 || got.length > 6 || new Set(got.map((o) => o.key)).size !== got.length) return no;
      if (at >= 0) return no;
      at = i; opts = got;
    }
    if (at < 1) return no;
    const q = src[at - 1].replace(/^[\s│]+/, '').replace(/^●\s*/, '').replace(BAD_CHARS_G, '').trim();
    if (!q || [...q].length > 200 || TERM_PERM_RE.test(q) || TERM_PERM_RE.test(opts.map((o) => o.label).join(' '))) return no;
    const lines2 = src.slice(); const plain2 = snap.plain.slice();
    lines2[at] = ''; lines2[at - 1] = ''; plain2[at] = ''; plain2[at - 1] = '';
    const r = promptBoxCheck({ ...snap, lines: lines2, plain: plain2 });
    if (!(r.ok === true && r.why === 'empty')) return no;
    return { ok: true, q, opts, sig: q + '\n' + opts.map((o) => o.key + ':' + o.label).join('\n') };
  } catch { return no; }
}

// 입력 상자에 흐리게 뜬 추천 글의 날 글(화면 읽기만). 상자가 비어 있고 커서 줄의 표시(❯·>) 뒤가 plain 에서 모두 비어 있을 때 lines 의 그 뒤 글, 아니면 ''.
// 보낼 글로 다듬고 거르는 일은 promptGhost(list-send)가 한다. 예외를 던지지 않는다
function promptGhostRaw(snap) {
  try {
    if (!promptBoxCheck(snap).ok) return '';
    const { lines, plain, cursorY } = snap;
    const first = lines[cursorY].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return '';
    const rest = first.slice(1).replace(/[\s│]+$/, '').replace(/^[\s  ]+/, '');
    if (rest === '') return '';
    const pl = plain[cursorY].replace(/^[\s│]+/, ''); // 표지 뒤가 모두 비어 있어야 한다(흐리지 않은 글이 있으면 쓰던 글이다)
    if (pbNoWs((pl.startsWith('>') || pl.startsWith('❯')) ? pl.slice(1) : '?' + pl).replace(/│/g, '') !== '') return '';
    return rest;
  } catch { return ''; }
}
// 슬래시 명령 후보 목록의 고른 줄(`❯ /이름`)을 읽는다 -> null(그런 줄 아님) | ''(`❯ /` 로 시작하지만 이름 모양이 아님) | 소문자 이름
function slashPickName(s) {
  if (typeof s !== 'string' || !/^[\s│]*[❯>][  ]*\//.test(s)) return null;
  const m = /^[\s│]*[❯>][  ]+\/([A-Za-z0-9][A-Za-z0-9:_-]{0,63})(?=\s|$)/.exec(s);
  return m ? m[1].toLowerCase() : '';
}
const api = {
  CC_SCREEN, isPromptBorder, promptEdgeRows, promptGhostRaw, slashPickName, PB_MAX_LINES, PB_MAX_LINE, PB_BOX_MAX, PB_TRACE_ABOVE, PB_FOLD_MIN, pbNoWs, pbOutsideTrace, promptBoxCheck, promptBoxText, promptBoxImages,
  QUEUE_LINE_RE, stashShown, queueKeyShown, STOP_KEY_RE, stopKeyShown, stopKeyAnywhere, stopScreenState,
  TERM_PEEK_DEFAULT, TERM_PEEK_MAX, TERM_PEEK_LINE, termPeek, SCREEN_CARD_DEFAULT, SCREEN_CARD_MAX, screenCard, SCREEN_KEYS, screenKeySeq, screenTypeText, TERM_PERM_RE, TERM_MENU_HEAD_MAX, TERM_MENU_HEAD_LINE, TERM_MENU_OPT_LINE, TERM_MENU_NUM_HEADS, termMenu, termMenuSig,
  termTrust, termPick, termPermKind, termPerm, termPermSig, termPermCanPick, termSurvey,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
