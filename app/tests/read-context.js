'use strict';
// 컨텍스트 표시·슬래시·배색·스프라이트·액션 해석
const { assert, L, I, fs, path, t, srcText, tmp, PERM_B, PERM_D, permBash, APP_DIR } = require('./helpers');
t('readCanSend: 이유별 거부와 통과 조합은 하나뿐', () => {
  const T = 1700000000000; // idle 기록 시각(밀리초)
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 1000, dirty: false,
    rawState: 'idle', recAt: T, talkRole: 'assistant', talkAt: T + 2000, inAt: T - 5000, startAt: T - 60000 };
  const r = (p) => L.readCanSend({ ...base, ...p });
  const no = (p, reason, msg) => assert.deepStrictEqual(r(p), { ok: false, reason }, msg || JSON.stringify(p));
  assert.deepStrictEqual(r({}), { ok: true });
  assert.deepStrictEqual(r({ knownName: '', procName: '2.1.141' }), { ok: true }); // 기억 없음 + 버전 번호 이름
  for (const p of ['ssh', 'python3', 'vim', 'tmux', 'zsh', '', undefined]) no({ procName: p }, 'notclaude', 'fg ' + p); // 1번: 다른 프로그램·셸·이름 없음
  no({ procName: 'node' }, 'notclaude'); // 기억한 이름(claude)과 다르다
  no({ knownName: '', procName: 'node' }, 'notclaude'); // 기억 없음 + node: 대화형 셸일 수 있어 거부한다
  assert.deepStrictEqual(r({ knownName: 'node', procName: 'node' }), { ok: true }); // node 로 도는 설치는 기억한 이름으로 통과한다
  no({ knownName: '', procName: 'ssh' }, 'notclaude');
  no({ ux: 'busy' }, 'busy'); no({ ux: 'waiting' }, 'waiting');
  no({ bg: 1 }, 'busy', 'bg>0'); no({ bg: 3 }, 'busy'); // 2번
  no({ bg: undefined }, 'nosession'); no({ bg: -1 }, 'nosession'); no({ bg: NaN }, 'nosession');
  no({ hooked: false }, 'nosession'); no({ hooked: undefined }, 'nosession'); // 3번: 훅이 붙지 않은 세션
  for (const ux of ['none', 'unknown', 'turnEnded', 'pending', 'exited', 'unavailable', undefined, '']) no({ ux }, 'nosession', 'ux ' + ux);
  no({ dirty: true }, 'draft'); no({ dirty: undefined }, 'draft');
  no({ quietMs: 100 }, 'settling'); no({ quietMs: 399 }, 'settling'); no({ quietMs: NaN }, 'settling'); no({ quietMs: undefined }, 'settling');
  assert.deepStrictEqual(r({ quietMs: 400 }), { ok: true });
  no({ bracketed: false }, 'nosession'); no({ bracketed: undefined }, 'nosession');
  no({ hasTerm: false }, 'nosession'); no({ cc: false }, 'nosession');
  assert.deepStrictEqual(L.readCanSend(null), { ok: false, reason: 'nosession' });
  assert.deepStrictEqual(L.readCanSend(undefined), { ok: false, reason: 'nosession' });
  // 우선순위: 다른 프로그램이 앞이면 상태가 idle 이어도 notclaude, 답 기다림은 draft·settling 보다 먼저
  no({ procName: 'ssh', ux: 'waiting' }, 'notclaude'); no({ ux: 'waiting', dirty: true, quietMs: 0 }, 'waiting'); no({ dirty: true, quietMs: 0 }, 'settling');
  // 통과하는 조합은 모든 조건이 맞을 때 하나뿐이다: 조건마다 값 후보를 넣어 전수 조사
  // 새 규칙(원래 기록·성공한 답변·입력 없음·pty 시작)
  no({ rawState: 'busy' }, 'failed', '표시는 idle 인데 원래 기록은 busy: 중단된 턴(Esc)이거나 낮춘 상태. 거부는 그대로, 이유는 failed');
  no({ rawState: 'waiting' }, 'failed'); no({ rawState: 'weird' }, 'failed');
  no({ ux: 'busy', rawState: 'busy' }, 'busy'); no({ ux: 'waiting', rawState: 'busy' }, 'waiting'); no({ ux: 'none', rawState: 'busy' }, 'busy'); no({ ux: 'none', rawState: 'waiting' }, 'waiting'); // 표시가 idle 이 아니면 이유는 그대로
  no({ rawState: null, ux: 'none' }, 'first', '훅 기록 없음'); no({ rawState: null }, 'failed'); no({ rawState: undefined, ux: 'none' }, 'first');
  no({ talkRole: null }, 'first', '대화 기록 없음·읽지 못함'); no({ talkRole: undefined }, 'first');
  no({ talkRole: 'user' }, 'failed', '마지막 줄이 질문: 실패로 끝난 턴');
  no({ talkAt: T + 15001 }, 'failed'); no({ talkAt: T - 15001 }, 'failed'); no({ talkAt: T - 600000 }, 'failed', 'idle 보다 한참 앞'); no({ talkAt: NaN }, 'failed'); no({ talkAt: T / 1000 }, 'failed', '초 단위가 섞였다');
  for (const d of [-15000, 0, 15000]) assert.deepStrictEqual(r({ talkAt: T + d }), { ok: true }, 'slack ' + d);
  no({ inAt: T + 1 }, 'touched'); no({ inAt: T + 100000 }, 'touched'); no({ inAt: NaN }, 'touched'); no({ inAt: undefined }, 'touched');
  // 입력 시각의 여유(2000ms): 기록 시각보다 2000ms 넘게 앞선 입력만 통과한다
  assert.deepStrictEqual(r({ inAt: T - 2001 }), { ok: true }, '2001ms 앞'); assert.deepStrictEqual(r({ inAt: T - 2000 }), { ok: true }, '정확히 2000ms 앞');
  no({ inAt: T - 1999 }, 'touched', '1999ms 앞'); no({ inAt: T }, 'touched', '같은 시각'); no({ inAt: T + 1 }, 'touched', '뒤');
  assert.deepStrictEqual(r({ inAt: 0 }), { ok: true }); // 입력이 한 번도 없었다
  no({ startAt: T + 1 }, 'first', 'pty 가 기록보다 늦게 떴다'); no({ startAt: NaN }, 'first'); no({ recAt: NaN }, 'first');
  assert.deepStrictEqual(r({ startAt: T }), { ok: true });
  // 우선순위: busy·waiting > first > failed > touched > settling > draft
  no({ ux: 'busy', rawState: 'busy', talkRole: null, inAt: T + 1 }, 'busy'); no({ rawState: 'busy', talkRole: null, inAt: T + 1 }, 'failed'); no({ talkRole: null, inAt: T + 1, dirty: true }, 'first');
  no({ talkRole: 'user', inAt: T + 1, quietMs: 0 }, 'failed'); no({ inAt: T + 1, quietMs: 0, dirty: true }, 'touched'); no({ quietMs: 0, dirty: true }, 'settling');
  // 읽기 입력으로 한 번 보낸 뒤(마지막 입력이 T 뒤)에는 새 기록(T')과 새 assistant 줄이 올 때까지 거부, 오면 통과
  no({ inAt: T + 3000 }, 'touched');
  assert.deepStrictEqual(r({ recAt: T + 60000, talkAt: T + 61000, inAt: T + 3000 }), { ok: true });
  const cand = { hasTerm: [true, false], cc: [true, false], procName: ['claude', 'ssh', ''], knownName: ['claude', 'other'], hooked: [true, false], ux: ['idle', 'busy', 'waiting', 'none', 'unknown'], bg: [0, 1], bracketed: [true, false], quietMs: [0, 1000], dirty: [false, true],
    rawState: ['idle', 'busy', null], recAt: [T, NaN], talkRole: ['assistant', 'user'], talkAt: [T + 2000, T + 20000], inAt: [T - 5000, T + 1], startAt: [T - 60000, T + 1] };
  const keys = Object.keys(cand); let oks = 0; let total = 0;
  const walk = (i, c) => {
    if (i === keys.length) { total++; if (L.readCanSend(c).ok) { oks++; assert.deepStrictEqual(c, base, JSON.stringify(c)); } return; }
    for (const v of cand[keys[i]]) walk(i + 1, { ...c, [keys[i]]: v });
  };
  walk(0, {});
  assert.strictEqual(oks, 1); assert.ok(total > 1000);
});
t('readCanSend 회귀: 첫 메시지 길의 조건만 맞는 입력에도 first', () => {
  const NOW = 1700000100000;
  const c = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'none', bg: 0, bracketed: true, quietMs: 1500, dirty: false,
    rawState: null, recAt: NaN, talkRole: null, talkAt: NaN, inAt: 5000, launchInAt: 5000, inN: 3, launchInN: 3, startAt: 1000, claudeUpAt: NOW - 3000, now: NOW };
  assert.deepStrictEqual(L.readCanSendFirst(c), { ok: true });
  assert.deepStrictEqual(L.readCanSend(c), { ok: false, reason: 'first' });
});
t('readCanSendFirst: 통과 하나, 조건을 하나씩 뒤집으면 거부', () => {
  const NOW = 1700000100000;
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'none', bg: 0, bracketed: true, quietMs: 1000, dirty: false,
    rawState: null, inAt: 5000, launchInAt: 5000, inN: 3, launchInN: 3, claudeUpAt: NOW - 2000, now: NOW };
  const r = (p) => L.readCanSendFirst({ ...base, ...p });
  assert.deepStrictEqual(r({}), { ok: true });
  assert.deepStrictEqual(r({ rawState: undefined }), { ok: true });
  const no = (p, reason) => assert.deepStrictEqual(r(p), { ok: false, reason }, JSON.stringify(p));
  no({ hasTerm: false }, 'nosession'); no({ cc: false }, 'nosession'); no({ hasTerm: undefined }, 'nosession');
  no({ knownName: '' }, 'notclaude'); no({ knownName: undefined }, 'notclaude'); no({ knownName: '', procName: 'claude' }, 'notclaude');
  no({ procName: 'zsh' }, 'notclaude'); no({ procName: 'ssh' }, 'notclaude'); no({ knownName: 'zsh', procName: 'zsh' }, 'notclaude');
  no({ claudeUp: false }, 'nosession'); no({ claudeUp: undefined }, 'nosession');
  no({ hooked: false }, 'nosession');
  no({ rawState: 'idle' }, 'first'); no({ rawState: 'busy', ux: 'none' }, 'first'); no({ ux: 'unknown' }, 'first'); no({ ux: 'idle' }, 'first'); no({ ux: undefined }, 'first');
  no({ ux: 'busy' }, 'busy'); no({ ux: 'waiting' }, 'waiting');
  no({ bg: 1 }, 'busy'); no({ bg: undefined }, 'nosession'); no({ bg: -1 }, 'nosession');
  no({ bracketed: false }, 'nosession');
  no({ dirty: true }, 'draft'); no({ dirty: undefined }, 'draft');
  no({ inN: 4 }, 'touched'); no({ inN: 2 }, 'touched'); no({ inN: NaN }, 'first'); no({ inN: undefined }, 'first');
  no({ launchInN: undefined }, 'first'); no({ launchInN: 0, inN: 0 }, 'first'); no({ launchInN: NaN }, 'first');
  assert.deepStrictEqual(r({ inAt: 5001 }), { ok: true }); assert.deepStrictEqual(r({ inAt: NaN, launchInAt: 0 }), { ok: true }); // 입력 판정은 횟수로 한다: 시각은 보지 않는다
  assert.deepStrictEqual(r({ inAt: 5000, launchInAt: 5000, inN: 4 }), { ok: false, reason: 'touched' }); // 같은 밀리초에 입력이 또 있어도 횟수가 다르면 거부
  no({ quietMs: 999 }, 'settling'); no({ quietMs: NaN }, 'settling'); no({ quietMs: undefined }, 'settling');
  no({ claudeUpAt: NOW - 1999 }, 'settling'); no({ claudeUpAt: 0 }, 'settling'); no({ claudeUpAt: undefined }, 'settling'); no({ now: undefined }, 'settling');
  assert.deepStrictEqual(r({ claudeUpAt: NOW - 2000 }), { ok: true });
  for (const v of [null, undefined, 5, 'x', [], true]) assert.deepStrictEqual(L.readCanSendFirst(v), { ok: false, reason: 'nosession' });
  assert.doesNotThrow(() => L.readCanSendFirst({ get hasTerm() { throw new Error('x'); } }));
});
t('promptBoxCheck: 상자에서 멀리 위에 있는 지난 답변의 「1: …, 2: …」·「> 1.」 글은 막지 않고, 상자 가까이의 설문·선택지는 막는다', () => {
  const B = '─'.repeat(40);
  const mk = (top, near) => { const lines = [...top, ...Array(8).fill('본문'), ...near, B, '> ', B, '  ? for shortcuts']; return { lines, plain: lines.slice(), cursorX: 2, cursorY: lines.length - 3, rows: lines.length, cols: 80 }; };
  assert.strictEqual(L.promptBoxCheck(mk(['1단계 1: 조사 2: 정리', '> 1. 인용된 목록'], [])).ok, true, '먼 위쪽 글');
  assert.strictEqual(L.promptBoxCheck(mk([], ['How is Claude doing? 1: Bad 2: Fine 3: Good'])).ok, false, '상자 바로 위 설문');
  assert.strictEqual(L.promptBoxCheck(mk([], ['❯ 1. Yes'])).ok, false, '상자 바로 위 선택지');
});
t('promptBoxCheck 사전 확인: 빈 입력줄 상자만 통과', () => {
  const B = '─'.repeat(40);
  const mk = (lines, cursorY, extra) => ({ lines, plain: lines.slice(), cursorX: 2, cursorY, rows: lines.length, cols: 80, ...extra });
  const empty =(mark, bd) => { const l = mark + ' '; return mk(['앞선 출력', '', bd || B, l, bd || B, '  ? for shortcuts'], 3, { cursorX: l.length - l.replace(/^[\s│]+/, '').length + 2 }); }; // 커서는 입력줄 표시 칸 + 2
  for (const m of ['>', '❯', ' > ', '│ >', '│ ❯']) assert.strictEqual(L.promptBoxCheck(empty(m)).ok, true, m);
  for (const bd of ['─'.repeat(8), '╭' + '─'.repeat(30), '╰' + '─'.repeat(30) + '╯', '  ' + B]) assert.strictEqual(L.promptBoxCheck(empty('>', bd)).ok, true, bd);
  const no = (s, m) => assert.strictEqual(L.promptBoxCheck(s).ok, false, m);
  no(mk([B, '> ', '  ', B], 1), '상자 안 두 줄(빈 줄도 거부)');
  no(mk([B, '> ', B], 1, { cursorX: 3 }), 'cursorX 가 표시 + 2 보다 뒤'); no(mk([B, '> ', B], 1, { cursorX: 0 }), 'cursorX 가 표시 자리');
  assert.strictEqual(L.promptBoxCheck(mk([B, '> ', B], 1, { cursorX: 1 })).ok, true); // 표시 + 1
  no(mk([B, '> ' + ' '.repeat(40), B], 1, { cursorX: 42 }), 'cursorX 가 줄 끝');
  no(mk([B, '│ > ', B], 1, { cursorX: 2 }), '│ 뒤 표시: 칸 위치는 2 이므로 cursorX 는 3~4');
  assert.strictEqual(L.promptBoxCheck(mk([B, '│ > ', B], 1, { cursorX: 4 })).ok, true);
  no(mk(['  1: Bad    2: Fine   3: Good   0: Dismiss', B, '> ', B], 2), '한 줄 설문'); no(mk([B, '> ', B, '  1: Bad    2: Fine   3: Good   0: Dismiss'], 1), '한 줄 설문(아래)');
  no(mk(['Do you trust the files in this folder?', '', '❯ 1. Yes, proceed', '  2. No, exit', '', 'Enter to confirm'], 2), '폴더 신뢰 확인(경계선 없음)');
  no(mk(['╭' + B, '│ Bash command', '│  ls -la', '│ Do you want to proceed?', '│ ❯ 1. Yes', '│   2. No', '╰' + B], 4), '권한 확인 창');
  no(mk([B, '● Bash command', 'Do you want to proceed?', '❯ 1. Yes', '  2. No', B], 3), '권한 확인 창(경계선 사이에 커서)');
  no(mk(['x', B, '> ', B], 0), '커서가 상자 밖(위)'); no(mk(['x', B, '> ', B, 'y'], 4), '커서가 상자 밖(아래)'); no(mk(['x', B, '> ', B], 1), '커서가 경계선 줄');
  no(mk(['x', B, '> '], 2), '경계선 하나(위)'); no(mk(['> ', B, 'x'], 0), '경계선 하나(아래)');
  no(mk([B, '> 쓰던 글', B], 1), '상자 안에 글'); no(mk([B, '> ', '  이어진 글', B], 1), '둘째 줄에 글');
  no(mk(['❯ 1. Yes', B, '> ', B], 2), '상자 밖 ❯ 1.'); no(mk(['> 1. Yes', B, '> ', B], 2), '상자 밖 > 1.'); no(mk([B, '> ', B, '  ❯ 2. No'], 1));
  no(mk(['1: Bad', '2: Fine', B, '> ', B], 3), '설문'); no(mk([B, '> ', B, '1: a', '2: b', '3: c'], 1), '설문(아래)');
  assert.strictEqual(L.promptBoxCheck(mk(['1: 하나', 'x', B, '> ', B], 3)).ok, true); // 쌍점 줄이 하나뿐이면 설문이 아니다
  no(mk([B, 'x', B], 1), '입력줄 표시 없음'); no(mk([B, '', B, 'x'], 1)); no(mk([B, B], 0));
  no(mk([], 0), '빈 화면'); no(mk([''], 0)); no(mk(['', '', ''], 1));
  const big = Array.from({ length: 1001 }, () => ''); big[500] = B; big[501] = '> '; big[502] = B;
  no({ lines: big, plain: big, cursorX: 0, cursorY: 501, rows: 1001, cols: 80 }, '줄 수 상한');
  no(mk([B, '> ' + 'x'.repeat(2000), B], 1), '줄 길이 상한');
  const tall = [B, '> ', ...Array.from({ length: 30 }, () => ''), B]; no(mk(tall, 1), '상자 31줄');
  no(mk([B, '> ', ...Array.from({ length: 29 }, () => ''), B], 1), '사전 확인은 상자 한 줄만(30줄도 거부)');
  for (const v of [null, undefined, 5, 'x', [], {}, { lines: 'x' }, { lines: [1], cursorX: 0, cursorY: 0, rows: 1, cols: 1 }]) no(v, 'shape ' + JSON.stringify(v));
  for (const p of [{ cursorX: '2' }, { cursorY: '3' }, { cursorY: 1.5 }, { cursorY: -1 }, { cursorY: 99 }, { cursorX: -1 }, { rows: 'a' }, { cols: 0 }, { rows: NaN }]) no(empty('>') && { ...empty('>'), ...p }, JSON.stringify(p));
  // 입력줄 표시 뒤는 공백·U+00A0·줄 끝만
  assert.strictEqual(L.promptBoxCheck(mk([B, '❯ ', B], 1)).ok, true); assert.strictEqual(L.promptBoxCheck(mk([B, '❯', B], 1)).ok, true);
  no(mk([B, '>x', B], 1), '표시 뒤에 바로 글');
  no(mk([B, '> ', '  ', B], 2), '사전 확인: 커서가 입력줄 표시 줄이 아님');
  no({ lines: [B, '> ', B], cursorX: 2, cursorY: 1, rows: 3, cols: 80 }, 'plain 없음'); no(mk([B, '> ', B], 1, { plain: [B, '> '] }), 'plain 줄 수 다름(함수도 거부)');
  no(mk([B, '> ', B], 1, { plain: [B, 5, B] }), 'plain 에 문자열 아닌 것');
  // 실제 화면(100칸, 빈 입력줄): 26줄의 안내 글은 흐린 글자라 plain 에서는 공백이다
  const R = '─'.repeat(100); const NB = ' ';
  const real = (l26, p26, extra) => {
    const rest = ['', '', ' '.repeat(81) + '◐ medium · /effort', R, null, R, '  [model] | [folder] | [branch]', '  ░░░░░░░░░░ 0% | $0.00 | ⏱️ 0m 0s', '  ⏵⏵ auto mode on (shift+tab to cycle)'];
    const lines = rest.map((s) => (s === null ? l26 : s)); const plain = rest.map((s) => (s === null ? p26 : s));
    return { lines, plain, cursorX: 2, cursorY: 4, rows: 9, cols: 100, ...extra };
  };
  const hint = '❯' + NB + 'Try "how do I log an error?"';
  assert.deepStrictEqual(L.promptBoxCheck(real(hint, '❯')), { ok: true, why: 'empty' }); // 안내 글이 있어도 통과; 상태 줄(⏵⏵ ░ |)은 선택 창 흔적이 아니다
  assert.strictEqual(L.promptBoxCheck(real(hint, '❯' + NB)).ok, true);
  no(real(hint, '❯' + NB + 'Try "how do I log an error?"'), '같은 화면인데 plain 에도 글이 남음 = 입력된 글');
  no(real('❯ 안녕', '❯ 안녕'), '입력된 글');
  no(real(hint, '❯', { plain: undefined }), 'plain 없음(실제 화면)');
});
t('promptBoxCheck 사후 확인: 붙여넣은 글이 상자 안에 보인다', () => {
  const B = '─'.repeat(40);
  const mk = (inner, mark) => { const rows = String(inner).split('\n'); const lines = ['앞선 출력', B, (mark || '>') + ' ' + rows[0], ...rows.slice(1).map((s) => '  ' + s), B, '  ? for shortcuts']; return { lines, plain: lines.slice(), cursorX: 2, cursorY: 2, rows: 6 + rows.length - 1, cols: 80 }; };
  const yes = (inner, text, mark) => assert.strictEqual(L.promptBoxCheck(mk(inner, mark), text).ok, true, inner + ' / ' + text);
  const no = (inner, text) => assert.strictEqual(L.promptBoxCheck(mk(inner), text).ok, false, inner + ' / ' + text);
  yes('안녕하세요', '안녕하세요'); yes('안녕하세요', '안녕하세요', '❯'); yes('hello world', 'hello  world');
  const long = '가나다라마바사아자차카타파하 '.repeat(8).trim(); // 한 줄 40자 넘는 글
  yes(long.slice(0, 50) + '\n' + long.slice(50, 100) + '\n' + long.slice(100), long); // 상자 안에서 줄바꿈된 긴 글
  yes('첫째 줄\n  둘째 줄\n셋째 줄', '첫째 줄\n둘째 줄\n셋째 줄');
  yes('첫째 줄 둘째 줄', '첫째 줄\n둘째 줄'); no('첫째 줄', '첫째 줄\n둘째 줄'); // 첫 줄이 8자 미만이면 둘째 줄까지 이어야 한다
  yes('가나다라마바사아자', '가나다라마바사아자\n다음 줄'); no('가나다라마바사', '가나다라마바사아자\n다음 줄'); // 8자 이상이면 첫 줄 전체로 시작해야 한다
  no('가\n다른 글', '가\n나다라'); no('가 나다라', '가\n다른 글'); yes('가 다른 글 더', '가\n다른 글'); // 한 글자 첫 줄의 여러 줄 글이 다른 상자 글로 통과하지 않는다
  yes('[Pasted text #1 +12 lines]', '줄\n'.repeat(12) + '끝'); yes('[Pasted text #12 +3 lines]', 'a\nb\nc\nd');
  yes('[Pasted text #2 +1 lines]', 'x'.repeat(800)); no('[Pasted text #2]', 'x'.repeat(799)); no('[Pasted text #1 +2 lines]', '짧은 한 줄 글'); // 접힘 표시는 여러 줄이거나 800자 이상일 때만
  no('x'.repeat(40), 'x'.repeat(40) + '추가'); no('x'.repeat(40) + '뒤에 더', 'x'.repeat(60)); yes('x'.repeat(60), 'x'.repeat(60));
  no('안녕하세요 다른 글이 붙음', '안녕하세요'); no('안녕하세요', '안녕하세요 그리고');
  no('다른 글', '안녕하세요'); no('', '안녕하세요'); no('안녕', '안녕하세요'); no('안녕하세요 그리고 더', '안녕하세요'); // 짧은 한 줄 글은 전체가 같아야 한다
  no('[Pasted text', '긴 글'); no('[Pasted note #1]', '긴 글');
  // 글이 상자 밖에만 보임
  const out = { lines: ['> 안녕하세요', B, '> ', B], plain: ['> 안녕하세요', B, '> ', B], cursorX: 2, cursorY: 2, rows: 4, cols: 80 };
  assert.strictEqual(L.promptBoxCheck(out, '안녕하세요').ok, false);
  assert.strictEqual(L.promptBoxCheck(mk('안녕하세요'), '').ok, false); assert.strictEqual(L.promptBoxCheck(mk('안녕하세요'), 5).ok, false);
  assert.strictEqual(L.promptBoxCheck(mk('안녕하세요'), '  \n안녕').ok, false);
  // 사전 조건은 사후에도 적용된다
  const sel = mk('안녕하세요'); sel.lines.push('❯ 1. Yes'); sel.plain.push('❯ 1. Yes'); sel.rows++; assert.strictEqual(L.promptBoxCheck(sel, '안녕하세요').ok, false);
  // 실제 화면: 붙여넣은 글은 흐리지 않아 plain 에 그대로 있다(커서는 글 끝). 안내 글이 남아 있어도 plain 에서는 공백이다
  const R = '─'.repeat(100); const NB = ' ';
  const real = (l26, p26, cx) => ({ lines: ['', ' '.repeat(81) + '◐ medium · /effort', R, l26, R, '  [model] | [folder] | [branch]', '  ░░░░░░░░░░ 0% | $0.00 | ⏱️ 0m 0s', '  ⏵⏵ auto mode on (shift+tab to cycle)'], plain: ['', ' '.repeat(81) + '◐ medium · /effort', R, p26, R, '  [model] | [folder] | [branch]', '  ░░░░░░░░░░ 0% | $0.00 | ⏱️ 0m 0s', '  ⏵⏵ auto mode on (shift+tab to cycle)'], cursorX: cx, cursorY: 3, rows: 8, cols: 100 });
  const pasted = '❯ 안녕 첫 메시지 시험입니다 hello';
  assert.deepStrictEqual(L.promptBoxCheck(real(pasted, pasted, 30), '안녕 첫 메시지 시험입니다 hello'), { ok: true, why: 'same' });
  assert.strictEqual(L.promptBoxCheck(real('❯' + NB + '안녕 첫 메시지 시험입니다 hello', '❯' + NB + '안녕' + NB + '첫 메시지 시험입니다 hello', 30), '안녕 첫 메시지 시험입니다 hello').ok, true); // U+00A0 는 공백처럼 뺀다
  assert.strictEqual(L.promptBoxCheck(real('❯' + NB + 'Try "how do I log an error?"', '❯', 2), '안녕 첫 메시지 시험입니다 hello').ok, false); // 글이 안 들어갔다
  assert.strictEqual(L.promptBoxCheck({ ...real(pasted, pasted, 30), plain: undefined }, '안녕 첫 메시지 시험입니다 hello').ok, false);
  assert.strictEqual(L.promptBoxCheck(null, 'x').ok, false);
});
t('firstSendVerdict: Enter 를 보낼지 가리는 판단', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'none', bg: 0, bracketed: true, dirty: true };
  const base = { elapsedMs: 200, now: 10000, pasteAt: 9000, lastOutputAt: 9500, snapAt: 9800, boxOk: true, ctx, sameWs: true, sameTerm: true, ptyInN: 4, firstPasteInN: 4 };
  const v = (p) => L.firstSendVerdict({ ...base, ...p });
  assert.deepStrictEqual(v({}), { act: 'send' }); // dirty 는 앱이 방금 붙여넣어 참이다: 보지 않는다
  assert.strictEqual(v({ boxOk: false }).act, 'wait'); assert.strictEqual(v({ lastOutputAt: 9000 }).act, 'wait'); assert.strictEqual(v({ lastOutputAt: 8000 }).act, 'wait');
  assert.strictEqual(v({ now: 9600 }).act, 'wait'); assert.strictEqual(v({ now: 9650 }).act, 'send'); // 출력 150ms 이상 조용
  assert.deepStrictEqual(v({ boxOk: false, elapsedMs: 1500 }), { act: 'fail', why: 'timeout' }); assert.strictEqual(v({ boxOk: false, elapsedMs: 1499 }).act, 'wait');
  assert.strictEqual(v({ elapsedMs: 1500 }).act, 'send'); // 준비됐으면 시간이 지나도 보낸다(마지막 확인과 같은 시각)
  assert.deepStrictEqual(v({ ptyInN: 5 }), { act: 'fail', why: 'input' }); assert.strictEqual(v({ ptyInN: undefined }).act, 'fail'); assert.strictEqual(v({ firstPasteInN: undefined, ptyInN: undefined }).act, 'fail'); assert.strictEqual(v({ ptyInN: 3 }).act, 'fail');
  // 출력이 화면을 요청한 뒤에 왔다면 그 화면은 낡았을 수 있다: send 가 아니다
  assert.strictEqual(v({ lastOutputAt: 9900 }).act, 'wait'); assert.strictEqual(v({ lastOutputAt: 9800 }).act, 'wait'); assert.strictEqual(v({ lastOutputAt: 9799 }).act, 'send');
  assert.strictEqual(v({ snapAt: undefined }).act, 'wait'); assert.strictEqual(v({ snapAt: NaN }).act, 'wait');
  assert.deepStrictEqual(v({ lastOutputAt: 9900, now: 10100, elapsedMs: 1500 }), { act: 'fail', why: 'timeout' });
  assert.deepStrictEqual(v({ sameWs: false }), { act: 'fail', why: 'workspace' }); assert.deepStrictEqual(v({ sameTerm: false }), { act: 'fail', why: 'pty' });
  assert.strictEqual(v({ ctx: { ...ctx, ux: 'waiting' } }).act, 'fail'); assert.strictEqual(v({ ctx: { ...ctx, ux: 'busy' } }).act, 'fail');
  assert.strictEqual(v({ ctx: { ...ctx, knownName: '' } }).act, 'fail'); assert.strictEqual(v({ ctx: { ...ctx, bg: 1 } }).act, 'fail');
  assert.strictEqual(v({ ctx: { ...ctx, bracketed: false } }).act, 'fail'); assert.strictEqual(v({ ctx: { ...ctx, claudeUp: false } }).act, 'fail');
  assert.strictEqual(v({ ctx: { ...ctx, hasTerm: false } }).act, 'fail'); assert.strictEqual(v({ ctx: null }).act, 'fail');
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.firstSendVerdict(x).act, 'fail');
});
t('actOpenPreAge: 짝 없는 pre 가운데 가장 새 것의 나이', () => {
  const it = (at, done) => ({ id: 'x' + at, tool: 'Bash', at, done });
  assert.strictEqual(L.actOpenPreAge([], 10000), Infinity); // 빈 목록
  assert.strictEqual(L.actOpenPreAge([it(9000, true), it(9500, true)], 10000), Infinity); // 짝 있는 pre 만
  assert.strictEqual(L.actOpenPreAge([it(9000, true), it(9800, false)], 10000), 200); // 짝 없는 pre 의 나이
  assert.strictEqual(L.actOpenPreAge([it(5000, false), it(8000, false), it(2000, false)], 10000), 2000); // 여럿이면 가장 새 것
  assert.strictEqual(L.actOpenPreAge([it(5000, false), it(9900, true)], 10000), 5000); // 새 것이 짝 있으면 그것은 뺀다
  for (const bad of [null, undefined, 'x', {}]) assert.ok(Number.isNaN(L.actOpenPreAge(bad, 10000)));
  assert.ok(Number.isNaN(L.actOpenPreAge([], NaN))); assert.ok(Number.isNaN(L.actOpenPreAge([{ done: false }], 10000))); // 시각을 모르는 열린 호출
  const r = L.actParse([JSON.stringify({ v: 1, at: 100, k: 'pre', id: 'a1', tool: 'Read' }), JSON.stringify({ v: 1, at: 101, k: 'post', id: 'a1', tool: 'Read' }), JSON.stringify({ v: 1, at: 102, k: 'pre', id: 'a2', tool: 'Bash' })].join('\n'));
  assert.strictEqual(L.actOpenPreAge(r.items, 104000), 2000); // actParse 와 같이 쓴다
});
t('readCanSendBusy: 각 조건을 하나씩 깨뜨린다', () => {
  const T0 = 1000000;
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'busy', rawState: 'busy', bg: 0, bracketed: true, recAt: T0, startAt: T0 - 5000, dirty: false, openPreAge: Infinity, precompact: false };
  assert.deepStrictEqual(L.readCanSendBusy(base), { ok: true });
  assert.deepStrictEqual(L.readCanSendBusy({ ...base, openPreAge: 3000 }), { ok: true }); // 3초 이상이면 통과
  const no = (p, reason, o) => { const r = L.readCanSendBusy({ ...base, ...p }, o); assert.strictEqual(r.ok, false, JSON.stringify(p)); assert.strictEqual(r.reason, reason, JSON.stringify(p)); };
  no({ hasTerm: false }, 'nosession'); no({ cc: false }, 'nosession');
  no({ procName: 'zsh' }, 'notclaude'); no({ knownName: '' }, 'notclaude');
  no({ claudeUp: false }, 'nosession'); no({ hooked: false }, 'nosession'); no({ bracketed: false }, 'nosession');
  no({ ux: 'idle' }, 'busy'); no({ rawState: 'idle' }, 'busy'); no({ rawState: null }, 'busy'); no({ ux: 'none' }, 'busy');
  no({ ux: 'idle', rawState: 'busy', bg: 2 }, 'busy'); // 백그라운드 작업만 남은 경우(표시는 idle)
  no({ ux: 'busy', rawState: 'idle', bg: 2 }, 'busy');
  no({ bg: -1 }, 'nosession'); no({ bg: undefined }, 'nosession');
  no({ precompact: true }, 'busy');
  no({ recAt: T0 - 9000 }, 'first'); no({ recAt: NaN }, 'first'); no({ startAt: NaN }, 'first');
  no({ dirty: true }, 'draft'); no({ dirty: undefined }, 'draft');
  no({ openPreAge: 2999 }, 'busy-tool'); no({ openPreAge: 0 }, 'busy-tool'); no({ openPreAge: -50 }, 'busy-tool');
  no({ openPreAge: NaN }, 'busy-noact'); no({ openPreAge: undefined }, 'busy-noact'); no({ openPreAge: null }, 'busy-noact');
  assert.deepStrictEqual(L.readCanSendBusy({ ...base, dirty: true }, { afterPaste: true }), { ok: true }); // 붙여넣은 뒤에는 dirty 를 보지 않는다
  no({ dirty: true, openPreAge: 10 }, 'busy-tool', { afterPaste: true }); // 그래도 다른 조건은 본다
  // waiting 은 어떤 조합에서도 통과하지 못한다
  for (const p of [{ ux: 'waiting' }, { rawState: 'waiting' }, { ux: 'waiting', rawState: 'waiting' }, { ux: 'waiting', bg: 3 }, { ux: 'busy', rawState: 'waiting' }, { ux: 'waiting', dirty: true }, { rawState: 'waiting', precompact: true }]) {
    for (const o of [undefined, { afterPaste: true }]) { const r = L.readCanSendBusy({ ...base, ...p }, o); assert.deepStrictEqual(r, { ok: false, reason: 'waiting' }, JSON.stringify(p)); }
  }
  for (const x of [null, undefined, 5, 'x', []]) assert.strictEqual(L.readCanSendBusy(x).ok, false);
  assert.strictEqual(L.readCanSend({ ...base, ux: 'busy' }).reason, 'busy'); // 이 판정은 readCanSend 가 busy 로 막은 경우에만 쓴다
});
t('busySendVerdict: 붙여넣은 뒤 Enter 를 보낼지 가리는 판단', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'busy', rawState: 'busy', bg: 0, bracketed: true, recAt: 2000, startAt: 1000, dirty: true, openPreAge: Infinity, precompact: false };
  const base = { elapsedMs: 200, boxOk: true, ctx, sameWs: true, sameTerm: true, ptyInN: 4, pasteInN: 4 };
  const v = (p) => L.busySendVerdict({ ...base, ...p });
  assert.deepStrictEqual(v({}), { act: 'send' }); // dirty 는 보지 않는다(우리가 붙여넣었다). 조용함도 요구하지 않는다
  assert.deepStrictEqual(v({ boxOk: false }), { act: 'wait' });
  assert.deepStrictEqual(v({ boxOk: undefined }), { act: 'wait' });
  assert.deepStrictEqual(v({ boxOk: false, elapsedMs: 1499 }), { act: 'wait' });
  assert.deepStrictEqual(v({ boxOk: false, elapsedMs: 1500 }), { act: 'stop', why: 'timeout' });
  assert.deepStrictEqual(v({ boxOk: false, elapsedMs: NaN }), { act: 'stop', why: 'timeout' });
  assert.deepStrictEqual(v({ sameWs: false }), { act: 'stop', why: 'workspace' }); assert.deepStrictEqual(v({ sameWs: undefined }), { act: 'stop', why: 'workspace' });
  assert.deepStrictEqual(v({ sameTerm: false }), { act: 'stop', why: 'pty' });
  assert.deepStrictEqual(v({ ptyInN: 5 }), { act: 'stop', why: 'input' }); assert.deepStrictEqual(v({ ptyInN: NaN }), { act: 'stop', why: 'input' }); assert.deepStrictEqual(v({ pasteInN: undefined }), { act: 'stop', why: 'input' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'waiting' } }), { act: 'stop', why: 'waiting' }); // 확인 창이 떴다
  assert.deepStrictEqual(v({ ctx: { ...ctx, rawState: 'waiting' } }), { act: 'stop', why: 'waiting' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'idle', rawState: 'idle' } }), { act: 'stop', why: 'busy' }); // 턴이 끝났다
  assert.deepStrictEqual(v({ ctx: { ...ctx, openPreAge: 100 } }), { act: 'stop', why: 'busy-tool' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, openPreAge: NaN } }), { act: 'stop', why: 'busy-noact' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, hooked: false } }), { act: 'stop', why: 'nosession' });
  assert.deepStrictEqual(v({ ctx: null }), { act: 'stop', why: 'nosession' });
  assert.deepStrictEqual(v({ boxOk: false, ctx: { ...ctx, ux: 'waiting' } }), { act: 'stop', why: 'waiting' }); // 조건이 깨지면 기다리지 않고 멈춘다
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.busySendVerdict(x).act, 'stop');
});
t('queuedNowVerdict: 이미 대기열에 있는 글을 지금 보낼지 가리는 판단(R49)', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'busy', rawState: 'busy', bg: 0, bracketed: true, recAt: 2000, startAt: 1000, dirty: true, openPreAge: Infinity, precompact: false };
  const base = { elapsedMs: 100, boxOk: true, keyShown: true, ctx, sameWs: true, sameTerm: true };
  const v = (p) => L.queuedNowVerdict({ ...base, ...p });
  assert.deepStrictEqual(v({}), { act: 'send' }); // 대기열에 글이 있으면 dirty 는 보지 않는다
  assert.deepStrictEqual(v({ keyShown: false }), { act: 'wait' }); assert.deepStrictEqual(v({ boxOk: false }), { act: 'wait' });
  assert.deepStrictEqual(v({ keyShown: false, elapsedMs: 1500 }), { act: 'stop', why: 'gone' });
  assert.deepStrictEqual(v({ boxOk: false, elapsedMs: 1500 }), { act: 'stop', why: 'box' });
  assert.deepStrictEqual(v({ sameWs: false }), { act: 'stop', why: 'invalid' }); assert.deepStrictEqual(v({ sameTerm: false }), { act: 'stop', why: 'invalid' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'waiting' } }), { act: 'stop', why: 'waiting' }); // 확인 창에는 키를 쓰지 않는다
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'idle', rawState: 'idle' } }), { act: 'stop', why: 'gone' }); // 턴이 끝났다: 대기열의 글은 저절로 간다
  assert.deepStrictEqual(v({ ctx: { ...ctx, openPreAge: 10 } }), { act: 'wait' }); // 도구를 막 부르는 중: 잠시 기다린다
  assert.deepStrictEqual(v({ ctx: { ...ctx, openPreAge: 10 }, elapsedMs: 1500 }), { act: 'stop', why: 'unsure' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, claudeUp: false } }), { act: 'stop', why: 'unsure' });
  for (const x of [null, undefined, 5, 'x']) assert.deepStrictEqual(L.queuedNowVerdict(x), { act: 'stop', why: 'invalid' });
  // main: 화면을 받은 같은 틱에서 판정하고 Ctrl+X Ctrl+S 만 쓴다(새 글은 쓰지 않는다)
  const rs = srcText('main/read-send.js'); const i0 = rs.indexOf('async function readSendQueuedNow('); const i1 = rs.indexOf("ipcMain.handle('read:send-queued'", i0);
  assert.ok(i0 > 0 && i1 > i0); const body = rs.slice(i0, i1);
  const vq = body.indexOf('L.queuedNowVerdict('); const kw = body.indexOf('TUI.write(w, L.READ_NOW_KEY');
  assert.ok(vq > body.indexOf('await readSnapOf(w)') && kw > vq && body.indexOf('await', vq) > kw, '판정과 쓰기 사이에 await 가 없다');
  assert.strictEqual(body.split('TUI.write(').length - 1, 1, '쓰는 곳은 지금 보내기 키 한 곳뿐');
  // 렌더러: 단추, 빈 입력창의 Cmd/Ctrl+Enter, 입력창 안내
  const ren = srcText('renderer/renderer-read.js');
  assert.ok(ren.includes("T(readQueueSending ? 'read.queue.sending' : 'read.queue.now')") && ren.includes('window.maru.readSendQueued(id)'));
  assert.ok(/opts\.now === true && readQueueOn && readTa\.value\.trim\(\) === ''[^\n]*readSendQueued\(\); return;/.test(ren));
  assert.ok(/'read\.input\.phqueuec'\) : T\('read\.input\.ph'\); if \(readTa\.placeholder !== ph\) readTa\.placeholder = ph;/.test(ren) && ren.includes("'queuekey' : 'queuekeyc'")); // placeholder 를 넣는 문장이 주석에 묻히지 않는다
  assert.ok(srcText('preload.js').includes("readSendQueued: (id) => ipcRenderer.invoke('read:send-queued'"));
});
t('nowSendVerdict·queueKeyShown: 지금 보내기 키를 쓸지 가리는 판단', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'busy', rawState: 'busy', bg: 0, bracketed: true, recAt: 2000, startAt: 1000, dirty: false, openPreAge: Infinity, precompact: false };
  const base = { elapsedMs: 100, boxOk: true, keyShown: true, ctx, sameWs: true, sameTerm: true, ptyInN: 7, queuedInN: 7 };
  const v = (p) => L.nowSendVerdict({ ...base, ...p });
  assert.deepStrictEqual(v({}), { act: 'send' });
  assert.deepStrictEqual(v({ boxOk: false }), { act: 'wait' }); assert.deepStrictEqual(v({ keyShown: false }), { act: 'wait' });
  assert.deepStrictEqual(v({ keyShown: false, elapsedMs: 1500 }), { act: 'stop', why: 'timeout' });
  assert.deepStrictEqual(v({ sameWs: false }), { act: 'stop', why: 'workspace' }); assert.deepStrictEqual(v({ sameTerm: false }), { act: 'stop', why: 'pty' });
  assert.deepStrictEqual(v({ ptyInN: 8 }), { act: 'stop', why: 'input' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'waiting' } }), { act: 'stop', why: 'waiting' });
  assert.deepStrictEqual(v({ ctx: { ...ctx, ux: 'idle', rawState: 'idle' } }), { act: 'stop', why: 'busy' }); // 턴이 끝났다: 대기열의 글은 저절로 간다
  assert.deepStrictEqual(v({ ctx: { ...ctx, openPreAge: 10 } }), { act: 'stop', why: 'busy-tool' });
  assert.strictEqual(L.READ_NOW_KEY, '\x18\x13');
  assert.strictEqual(L.queueKeyShown(['❯ 글', '  ⎿  Queued · ctrl+x ctrl+s to send now']), true);
  assert.strictEqual(L.queueKeyShown(['CTRL+X  CTRL+S']), false);
  assert.strictEqual(L.queueKeyShown(['문서에 ctrl+x ctrl+s to send now 라고 적혀 있다']), false);
  for (const x of ['1', ' 2 ', 'y', 'n', 'ok', '12 3', 'yes']) assert.strictEqual(L.busyTextRisky(x), true, x);
  for (const x of ['계속해 줘', 'stop', '1번으로 해 줘']) assert.strictEqual(L.busyTextRisky(x), false, x);
  assert.strictEqual(L.queueKeyShown(['Press up to edit queued messages']), false);
  for (const x of [null, undefined, 'ctrl+x ctrl+s', [5], []]) assert.strictEqual(L.queueKeyShown(x), false);
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.nowSendVerdict(x).act, 'stop');
});
t('작업 중 보내기 연결: Enter·지금 보내기 키 앞의 확인, 기존 판정 본문 그대로', () => {
  const crypto = require('crypto');
  const lib = srcText('lib.js'); const main = srcText('main.js');
  const a = lib.indexOf('function readCanSend(c) {'); const sig = lib.slice(a, lib.indexOf('\n}\n', a) + 3);
  assert.strictEqual(crypto.createHash('sha1').update(sig).digest('hex'), '1e28a952668b78d5d6235b20e68b2b328518ee07', 'readCanSend 본문이 바뀌었다'); // 기존 판정은 고치지 않는다
  const s0 = main.indexOf('async function readSendBusy('); assert.ok(s0 > 0);
  const body = main.slice(s0, main.indexOf('\n}\n', s0));
  const pbc = body.indexOf('L.promptBoxCheck(snap)'); const can = body.indexOf('L.readCanSendBusy('); const paste = body.indexOf('TUI.write(w, paste');
  assert.ok(can > 0 && can < pbc && pbc > 0 && paste > pbc && body.indexOf('TUI.write(') === paste, '사전 판정·사전 화면 확인이 붙여넣기보다 앞이다');
  const p1 = body.indexOf('L.readCanSendBusy(', can + 5); assert.ok(p1 > pbc && p1 < paste, '쓰기 직전 재판정');
  const cr = [...body.matchAll(/TUI\.write\(w, '\\r'/g)].map((m) => m.index); assert.strictEqual(cr.length, 1);
  const vd = body.indexOf('L.busySendVerdict('); const gate = body.indexOf("v.act !== 'send'");
  assert.ok(vd > paste && gate > vd && cr[0] > gate, '\\r 은 send 판정 뒤에만');
  assert.ok(body.indexOf('L.promptBoxCheck(sn, text)') > paste && body.indexOf('L.promptBoxCheck(sn, text)') < vd && body.indexOf('readCtxBusy(w, n)') > body.indexOf('L.promptBoxCheck(sn, text)'));
  assert.ok(/ptyInN: w\.ptyInN, pasteInN/.test(body));
  const loop = body.slice(body.indexOf('const sn = live ?'), cr[0]); assert.ok(!/await /.test(loop.slice(loop.indexOf('\n') + 1)), '화면을 받은 뒤 \\r 까지 await 가 없다');
  const kw = body.indexOf('TUI.write(w, L.READ_NOW_KEY'); assert.ok(kw > cr[0]); assert.strictEqual((body.match(/READ_NOW_KEY/g) || []).length, 1);
  const nv = body.indexOf('L.nowSendVerdict('); assert.ok(nv > cr[0] && nv < kw && body.indexOf('L.queueKeyShown(sn.lines)') > 0 && body.indexOf('L.queueKeyShown(sn.lines)') < nv && body.indexOf('L.promptBoxCheck(sn).ok', cr[0]) > 0);
  const loop2 = body.slice(body.lastIndexOf('const sn = live ?'), kw); assert.ok(!/await /.test(loop2.slice(loop2.indexOf('\n') + 1)), '화면을 받은 뒤 키까지 await 가 없다');
  assert.ok(body.includes("'busy-screen'") && body.includes("'busy-unsent'") && body.includes('if (w.readFirstBusy)') && body.includes('READ_SEND_GAP_MS'));
  assert.ok(/SMOKE \|\| TEST_UI[^\n]*FAKE_TALK\) return \{ ok: false, reason: 'busy' \}/.test(body.slice(0, 300)), '개발용 화면에서는 쓰지 않는다');
  const send = main.slice(main.indexOf("ipcMain.handle('read:send'"), main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기'));
  assert.ok(send.includes("if (rt === 'busy') return readSendBusy(w, c.text, { now: arg.now === true })") && /if \(can\.reason === 'busy' && !readScreenOk\(can, c\)\) return \{ route: 'busy', can \};/.test(srcText('lib.js')));
  assert.ok(send.indexOf('readSendWithImages(w, arg)') < send.indexOf('readSendBusy(') && send.indexOf('L.slashCmdOf(c.text)') < send.indexOf('readSendBusy('), '이미지·슬래시는 작업 중 길로 가지 않는다');
  assert.ok(main.includes('const sleepMs =') && main.includes('bs: w.id === S.activeId && w.term ?'));
});
t('작업 중 보내기 화면: 문구 짝·Cmd+Enter 처리·개발용 화면', () => {
  const src = srcText('renderer/renderer.js'); const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  for (const k of ['read.send.queue', 'read.input.busysend', 'read.input.busysendc', 'read.input.queued', 'read.input.sentnow', 'read.input.queuednow', 'read.input.busy-screen', 'read.input.busy-unsent', 'read.input.busy-tool']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.strictEqual(I.STR.ko['read.input.busysend'], '작업 중입니다. Enter 는 대기열에 넣고, ⌘Enter 는 지금 보냅니다.');
  assert.strictEqual(I.STR.ko['read.input.busysendc'], '작업 중입니다. Enter 는 대기열에 넣고, Ctrl+Enter 는 지금 보냅니다.');
  assert.strictEqual(I.STR.ko['read.input.queued'], '대기열에 넣었습니다. 지금 작업이 끝나면 보내집니다.');
  assert.strictEqual(I.STR.ko['read.input.sentnow'], '작업을 멈추고 지금 보냈습니다.');
  assert.strictEqual(I.STR.ko['read.input.queuednow'], '대기열에 넣었습니다. 지금 보내기는 하지 못했습니다. 터미널에서 할 수 있습니다.');
  assert.strictEqual(I.STR.ko['read.send.queue'], '대기열에 넣기');
  const kd = src.indexOf("readTa.addEventListener('keydown'"); const kb = src.slice(kd, src.indexOf("readTa.addEventListener('beforeinput'"));
  assert.ok(kb.includes("(e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey") && kb.includes('readSendNow({ now: true })') && /e\.isComposing[^\n]*readComposing[^\n]*e\.repeat\) return/.test(kb));
  assert.ok(kb.indexOf('readSendNow({ now: true })') < kb.indexOf("if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;"));
  assert.ok(src.includes('readEnterNote(') && src.includes('readEnterDone') && src.includes("const v = Lib.enterLineBreakVerdict(")); // 기존 Enter 처리는 그대로
  assert.ok(src.includes("async function readSendNow(opts)") && src.includes('window.maru.readSend(id, out, undefined, true)') && pre.includes('if (now === true) a.now = true;'));
  assert.ok(src.includes("(w.ux || w.state) === 'busy' && w.bs === true") && src.includes("if (ux === 'waiting') return 'wait';\n    if (ux === 'busy') return readBusySend()"));
  assert.ok(main.includes("'readbusy'") && src.includes("m === 'readbusy'"));
  assert.ok(!/innerHTML/.test(src.slice(src.indexOf('function renderReadInput('), src.indexOf('function renderReadAtt(')))); // 글은 textContent 로만
});
t('첫 메시지 길 연결: 사전 확인 → 붙여넣기 → 판정 → Enter 순서, 새 길로 가는 조건, 초기화', () => {
  const src = srcText('main.js');
  const s0 = src.indexOf('async function readSendFirst('); assert.ok(s0 > 0);
  const body = src.slice(s0, src.indexOf('\n}\n', s0));
  const pre = body.indexOf('L.promptBoxCheck('); const paste = body.indexOf('TUI.write(w, paste'); assert.ok(pre > 0 && paste > pre, '첫 붙여넣기는 사전 확인 뒤'); assert.strictEqual(body.indexOf('TUI.write('), paste, '사전 확인 전에 쓰는 것이 없다');
  const cr = [...body.matchAll(/TUI\.write\(w, '\\r'/g)].map((m) => m.index); assert.strictEqual(cr.length, 1);
  const verdict = body.indexOf('L.firstSendVerdict('); const gate = body.indexOf("v.act !== 'send'"); assert.ok(verdict > paste && gate > verdict && cr[0] > gate, 'Enter 는 send 판정 뒤에만');
  const last = body.indexOf('w.lastOutputAt < snapAt'); assert.ok(last > gate && last < cr[0], 'Enter 직전에 출력이 snapAt 보다 먼저인지 다시 본다');
  assert.ok(/const snapAt = Date\.now\(\);[^\n]*\n\s*const boxOk = live \? L\.promptBoxCheck\(await readSnapOf\(w\), text\)/.test(body), 'snapAt 은 화면을 요청하기 직전');
  assert.ok(/firstSendVerdict\(\{[^\n]*snapAt[^\n]*ptyInN: w\.ptyInN, firstPasteInN: w\.firstPasteInN/.test(body));
  const route = src.split('\n').find((l) => l.includes('return readSendFirst(w, c.text)')); assert.ok(route && route.includes("if (rt === 'first') return readSendFirst(w, c.text);") && /if \(can\.reason === 'first' && c && c\.rawState == null && c\.ux === 'none'\) \{ const first = readCanSendFirst\(c\);/.test(srcText('lib.js')));
  const spawn = src.split('\n').find((l) => l.includes('w.launchInN = 0')); assert.ok(spawn && /w\.claudeUpAt = 0/.test(spawn) && /w\.firstPasteInN = 0/.test(spawn));
  assert.ok(/w\.ptyInAt = 0; w\.ptyInN = 0;/.test(src)); assert.ok(/function markIn\(w, src\) \{ w\.ptyInAt = Date\.now\(\); w\.ptyInN = /.test(src));
  assert.ok(/w\.launchInN = w\.ptyInN/.test(src)); assert.ok(/inN: Number\.isSafeInteger\(w\.ptyInN\)/.test(src) && /launchInN: Number\.isSafeInteger\(w\.launchInN\)/.test(src));
});
t('isTermReply: 터미널의 자동 응답만 true, 조금이라도 다르면 입력', () => {
  for (const s of ['\x1b[I', '\x1b[O', '\x1b[24;80R', '\x1b[1;1R', '\x1b[?1;2c', '\x1b[?62;4c', '\x1b[>0;276;0c', '\x1b[>1;10;0c', '\x1b[0n', '\x1b[3n', '\x1b[1;9R', '\x1b[1;10R', '\x1b[1;20R', '\x1b[2;2R', '\x1b[11;2R', '\x1b[I\x1b[O', '\x1b[24;80R\x1b[?1;2c\x1b[I']) assert.strictEqual(L.isTermReply(s), true, JSON.stringify(s));
  for (const s of ['', '\x1b[A', '\x1b[B', '\x1b[1;2R', '\x1b[1;3R', '\x1b[1;5R', '\x1b[1;8R', '\x1b[24;80R\x1b[1;2R', '\x1b[1;2R\x1b[I', '\x1b[I a', '\x1b[Ia', 'a\x1b[I', '\x1b[I\r', '\r', ' ', 'x', '\x1b[24;80', '\x1b[;R', '\x1b[R', '\x1b[24;80Rx', '\x1b[?1;2cx', '\x1b[?1;2;a c', '\x1b[4n', '\x1b[0n\n', '\x1b[200~x\x1b[201~', '\x1b]11;x\x07', '\x1b[1~', '\x1b[<0;1;1M', '\x1b']) assert.strictEqual(L.isTermReply(s), false, JSON.stringify(s));
  for (const s of ['\x1bP>|xterm.js(5.5.0)\x1b\\', '\x1bP>|\x1b\\', '\x1b[?2026;2$y', '\x1b[?2026;0$y', '\x1b[?1004;4$y', '\x1b]11;rgb:0/0/0\x07', '\x1b]10;rgb:ffff/ffff/ffff\x1b\\', '\x1b]12;rgb:00/00/00\x07', '\x1b]4;1;rgb:cc/00/00\x07', '\x1b[?u', '\x1b[?0u', '\x1b[?31u', '\x1bP>|xterm.js(5.5.0)\x1b\\\x1b[?2026;2$y\x1b[I']) assert.strictEqual(L.isTermReply(s), true, JSON.stringify(s));
  for (const s of ['\x1bP>|abc\x1b\\a', '\x1b[?2026;5$y', '\x1b[?2026;2$', '\x1b]11;rgb:0/0/0\x07x', '\x1b]13;rgb:0/0/0\x07', '\x1b]11;rgb:zz\x07', '\x1b[?1234u', '\x1bP>|' + 'a'.repeat(65) + '\x1b\\', '\x1b[?2026;2$y\r']) assert.strictEqual(L.isTermReply(s), false, JSON.stringify(s));
  for (const v of [undefined, null, 5, {}, [], '\x1b[I'.repeat(2000)]) assert.strictEqual(L.isTermReply(v), false);
});
t('isPassiveTermInput: 자동 응답과 단추 없는 움직임 보고만 true', () => {
  const mv = (b) => '\x1b[<' + b + ';10;20M';
  for (const s of ['\x1b[I', '\x1b[?2026;2$y', '\x1bP>|xterm.js(5.5.0)\x1b\\', mv(35), mv(39), mv(51), mv(35) + mv(35), mv(35) + '\x1b[I' + mv(43), '\x1b[?2026;2$y' + mv(35)]) assert.strictEqual(L.isPassiveTermInput(s), true, JSON.stringify(s));
  for (const s of [mv(0), mv(1), mv(2), mv(32), mv(33), mv(34), mv(64), mv(65), mv(66), mv(67), mv(99), mv(3), '\x1b[<0;10;20m', '\x1b[<35;10;20m', 'a', '\r', '\x1b[A', '\x1b[200~x\x1b[201~', '\x1b[I' + 'a', mv(35) + 'a', 'a' + mv(35), mv(35) + '\r', mv(35) + mv(0), '\x1b[?2026;2$y\x1b[A', '', '\x1b[<35;10;20', '\x1b[<35;1000;20M'.replace('1000', '123456')]) assert.strictEqual(L.isPassiveTermInput(s), false, JSON.stringify(s));
  for (const v of [undefined, null, 5, {}, []]) assert.strictEqual(L.isPassiveTermInput(v), false);
  assert.strictEqual(L.isPassiveTermInput(mv(35).repeat(290)), true); assert.strictEqual(L.isPassiveTermInput(mv(35).repeat(400)), false); // 4096자 초과
  assert.strictEqual(L.isPassiveTermInput('\x1b[<35;10;20M\x1b[<'), false);
  assert.strictEqual(L.isPassiveTermInput('\x1b[\x1b[<35;1;1MI'), false); // 보고를 빼고 남은 조각이 이어 붙어 응답이 되면 안 된다
  const src = srcText('main.js');
  assert.ok(/if \(L\.isPassiveTermInput\(data\)\) TUI\.writeRaw\(w, data\); else TUI\.write\(w, data, 'user'\)/.test(src));
  assert.ok(/firstReasonOf\(L\.readCanSendFirst\(cx\)\)/.test(src) && /reason: 'first-touched'/.test(src) && /talkUserAt:/.test(src) && /L\.talkLastTwo/.test(src)); // sr 연결
  assert.strictEqual(L.draftStep(false, mv(35)), false); assert.strictEqual(L.draftStep(true, mv(35)), true); // 움직임 보고는 쓰던 글 판정을 바꾸지 않는다
  const R = srcText('renderer/renderer.js');
  assert.ok(R.includes("sr === 'first-touched'") && R.includes("r === 'first-touched'"));
  assert.ok(I.STR.ko['read.input.first-touched'] && I.STR.en['read.input.first-touched']);
});
t('talkLastTwo: 마지막 두 줄의 role 과 시각', () => {
  const u = '{"v":1,"at":1700000000,"role":"user","text":"q"}'; const a = '{"v":1,"at":1700000001,"role":"assistant","text":"a"}';
  assert.deepStrictEqual(L.talkLastTwo(u + '\n' + a + '\n', true), { role: 'assistant', at: 1700000001000, prevRole: 'user', prevAt: 1700000000000 });
  assert.deepStrictEqual(L.talkLastTwo(a + '\n\n' + a, true), { role: 'assistant', at: 1700000001000, prevRole: 'assistant', prevAt: 1700000001000 });
  assert.deepStrictEqual(L.talkLastTwo(a + '\n', true), { role: 'assistant', at: 1700000001000, prevRole: null, prevAt: null });
  assert.deepStrictEqual(L.talkLastTwo(a + '\n' + a, false), { role: 'assistant', at: 1700000001000, prevRole: null, prevAt: null }); // 앞 줄이 잘렸을 수 있다
  assert.deepStrictEqual(L.talkLastTwo('토막\n' + u + '\n' + a, false), { role: 'assistant', at: 1700000001000, prevRole: 'user', prevAt: 1700000000000 });
  assert.deepStrictEqual(L.talkLastTwo('깨짐\n' + a, true), { role: 'assistant', at: 1700000001000, prevRole: null, prevAt: null });
  assert.strictEqual(L.talkLastTwo('', true), null); assert.strictEqual(L.talkLastTwo(undefined, true), null);
});
t('readCanSend: 이번 턴을 시작한 입력은 touched 가 아니다(짧은 턴)', () => {
  const T = 1700000000000;
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 1000, dirty: false,
    rawState: 'idle', recAt: T, talkRole: 'assistant', talkAt: T, inAt: T - 5000, startAt: T - 60000 };
  const r = (p) => L.readCanSend({ ...base, ...p });
  const touched = { ok: false, reason: 'touched' };
  const Q = T - 1000; // 질문을 받은 때(초 단위 정수 * 1000), 턴이 1초
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: Q - 100 }), { ok: true }); // 그 턴을 시작한 Enter
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: Q + 999 }), { ok: true });
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: Q + 1000 }), touched); // 질문을 받은 그 초가 끝났다
  assert.deepStrictEqual(r({ talkUserAt: null, inAt: Q - 100 }), touched); // talkUserAt 없음: 지금 규칙 그대로
  assert.deepStrictEqual(r({ inAt: Q - 100 }), touched);
  const Q2 = T - 2500;
  assert.deepStrictEqual(r({ talkUserAt: Q2, inAt: Q2 + 1500 }), touched); // 질문을 받은 뒤 1.5초의 입력
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: T + 1 }), touched); // 답변 뒤 입력
  assert.deepStrictEqual(r({ talkUserAt: T + 5000, inAt: T - 100 }), touched); // 질문이 답변보다 뒤
  assert.deepStrictEqual(r({ startAt: T - 100, talkUserAt: T - 2000, inAt: T - 1900 }), touched); // 이 pty 가 뜨기 한참 전의 질문
  assert.deepStrictEqual(r({ startAt: T - 100, talkUserAt: T - 1000, inAt: T - 1100 }), { ok: true }); // pty 가 뜬 뒤의 질문
  assert.deepStrictEqual(r({ talkUserAt: NaN, inAt: Q - 100 }), touched);
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: NaN }), touched);
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: Q - 100, ux: 'busy' }), { ok: false, reason: 'busy' }); // 다른 조건은 그대로
  assert.deepStrictEqual(r({ talkUserAt: Q, inAt: Q - 100, dirty: true }), { ok: false, reason: 'draft' });
});
t('talkLast: 마지막 줄의 role 과 시각(밀리초)', () => {
  const a = '{"v":1,"at":1700000000,"role":"user","text":"질문"}'; const b = '{"v":1,"at":1700000005.5,"role":"assistant","text":"답"}';
  assert.deepStrictEqual(L.talkLast(a + '\n' + b + '\n', true), { role: 'assistant', at: 1700000005500 }); // 초 -> 밀리초
  assert.deepStrictEqual(L.talkLast(a + '\n', true), { role: 'user', at: 1700000000000 });
  assert.deepStrictEqual(L.talkLast(a + '\n\n  \n' + b, true), { role: 'assistant', at: 1700000005500 });
  assert.strictEqual(L.talkLast('', true), null); assert.strictEqual(L.talkLast('\n\n', true), null); assert.strictEqual(L.talkLast(undefined, true), null);
  assert.strictEqual(L.talkLast(a + '\n{"v":1,"at":1,"role":"assistant"', true), null); // 마지막 줄이 깨졌다: 앞 줄로 대신하지 않는다
  assert.strictEqual(L.talkLast('{"v":1,"at":1700000000,"role":"system","text":"x"}', true), null);
  assert.strictEqual(L.talkLast('{"v":1,"at":"1700000000","role":"assistant","text":"x"}', true), null); // 시각이 숫자가 아니다
  assert.strictEqual(L.talkLast('{"v":1,"at":1700000000,"role":"assistant","text":""}', true), null); // 보일 글이 없다
  assert.strictEqual(L.talkLast(b, false), null); // 앞이 잘린 글에서 줄이 하나뿐이면 믿지 않는다
  assert.deepStrictEqual(L.talkLast('토막' + a + '\n' + b, false), { role: 'assistant', at: 1700000005500 });
});
t('읽기 입력창: pty 에 쓰는 모든 자리가 markIn 을 부른다', () => {
  const src = srcText('main.js');
  const lines = src.split('\n'); const writes = [];
  lines.forEach((l, i) => { if (/\b(w\.term|self)\.write\(/.test(l) && !/^\s*\/\//.test(l)) writes.push(l + (i > 0 ? lines[i - 1] : '')); }); // 쓰는 줄과 바로 앞 줄
  assert.ok(writes.length >= 3, 'pty 쓰기 줄 수 ' + writes.length);
  for (const l of writes) assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn\(w, '[a-z]+'\)/.test(l) || /write\(cmd\)/.test(l) || /markIn\(w, src\)/.test(l) || /function writeRaw\(/.test(l), l.trim().slice(0, 80)); // 시작 명령(write(cmd))은 바로 앞 줄에서 markIn. TUI.write 는 안에서 markIn(w, src), writeRaw 는 입력으로 세지 않는 자동 응답만(R8)
  const tuiCalls = src.replace(/\/\/.*/g, '').match(/\bTUI\.write\(/g) || [];
  assert.ok(tuiCalls.length >= 20 && tuiCalls.length === (src.match(/\bTUI\.write\(w, [^\n]*?, '[a-z]+'(?:, term)?\)/g) || []).length, 'TUI.write 는 모두 출처 이름을 넘긴다');
  assert.strictEqual((src.match(/\bTUI\.writeRaw\(/g) || []).length, 1, 'markIn 없이 쓰는 곳은 pty:write 의 자동 응답 한 곳');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn\(w, 'boot'\); w\.watchProc = true|w\.watchProc = true; w\.sawUp = false; (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn\(w, 'boot'\);/.test(src));
  assert.ok(!/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn\(w\)/.test(src.replace(/\/\/.*/g, '')), '출처 이름 없는 markIn 호출이 없다');
  assert.ok(/if \(L\.isPassiveTermInput\(data\)\) TUI\.writeRaw\(w, data\); else TUI\.write\(w, data, 'user'\)/.test(src)); // pty:write 는 자동 응답·움직임 보고만 뺀다
});
t('읽기 입력창 연결: IPC·preload·i18n 키 짝', () => {
  const mainSrc = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  assert.ok(mainSrc.includes("ipcMain.handle('read:send'") && pre.includes("'read:send'") && pre.includes('readSend'));
  for (const k of ['read.input.aria', 'read.input.ph', 'read.send', 'read.send.aria', 'read.input.busy', 'read.input.wait', 'read.input.shell', 'read.input.empty', 'read.input.toolong', 'read.input.rate', 'read.input.invalid', 'read.input.draft', 'read.input.settling', 'read.input.notclaude', 'read.input.first', 'read.input.touched', 'read.input.failed', 'read.drop.folded']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.strictEqual(I.STR.ko['read.input.draft'], '터미널 입력줄에 쓰던 글이 있습니다. 터미널에서 지우거나 보낸 뒤 다시 시도하세요');
  assert.strictEqual(I.STR.ko['read.input.settling'], '세션의 출력이 멈추면 보낼 수 있습니다');
  assert.strictEqual(I.STR.ko['read.input.notclaude'], '세션이 실행 중일 때만 보낼 수 있습니다');
  assert.strictEqual(I.STR.ko['read.input.ph'], '마루에게 보낼 글을 쓰세요. Enter로 보내고 Shift+Enter로 줄을 바꿉니다.');
  assert.strictEqual(I.STR.en['read.input.ph'], 'Write a message. Press Enter to send. Press Shift+Enter for a new line.');
  assert.strictEqual(I.STR.ko['read.input.wait'], '터미널에서 답하세요'); assert.strictEqual(I.STR.en['read.input.wait'], 'Answer in the terminal.');
  for (const k of Object.keys(I.STR.ko).filter((x) => x.startsWith('read.'))) assert.ok(!/Claude/.test(I.STR.ko[k] + I.STR.en[k]), k); // 읽기 화면 문구에 제품 이름이 없다
  assert.ok(!/(Enter|Shift\+Enter) 로/.test(I.STR.ko['read.input.ph']));
  const mainSrc2 = srcText('main.js'); // main 이 read:send 에서 새 판정(readCanSend)을 쓴다
  assert.ok(/read:send[\s\S]*L\.readCanSend\(readCtxOf\(w, now\)\)/.test(mainSrc2));
  assert.strictEqual(I.STR.ko['read.input.first'], '세션이 준비되면 보낼 수 있습니다');
  assert.strictEqual(I.STR.ko['read.input.touched'], '마지막 답변 뒤에 입력이 있었습니다. 다음 답변이 끝날 때까지 터미널에서 이어 가세요');
  assert.strictEqual(I.STR.ko['read.input.failed'], '마지막 턴이 답변으로 끝나지 않았습니다. 세션이 준비되면 보낼 수 있습니다');
  assert.strictEqual(I.STR.ko['read.term.open'], '터미널 열기'); assert.strictEqual(I.STR.en['read.term.open'], 'Open terminal');
  assert.strictEqual(I.STR.ko['read.term.fold'], '터미널 접기'); assert.strictEqual(I.STR.en['read.term.fold'], 'Hide terminal');
  assert.strictEqual(I.STR.ko['read.term.wait.aria'], '터미널을 확인하세요'); assert.strictEqual(I.STR.en['read.term.wait.aria'], 'Check the terminal');
  for (const k of ['read.fold', 'read.fold.aria', 'read.rail', 'read.rail.aria']) { assert.ok(!(k in I.STR.ko) && !(k in I.STR.en), k); }
  assert.strictEqual(I.STR.ko['read.toggle.aria'], '읽기 화면'); assert.strictEqual(I.STR.en['read.toggle.aria'], 'Reading view');
});
t('읽기 화면 연결: 개발 모드 3개와 i18n 키 짝', () => {
  const mainSrc = srcText('main.js');
  for (const m of ['read', 'readrail', 'readwait']) assert.ok(mainSrc.includes("'" + m + "'"), m);
  assert.ok(/!app\.isPackaged && \['read', 'readrail', 'readwait'/.test(mainSrc)); // 패키징 빌드에서는 무시
  const rk = Object.keys(I.STR.ko).filter((k) => k.startsWith('read.')); assert.ok(rk.length >= 15);
  for (const k of rk) assert.ok(I.STR.en[k], k);
  for (const m of ['readsurf', 'readempty']) assert.ok(mainSrc.includes("'" + m + "'"), m);
});

t('화면 블록 단추: 보내는 길을 부르지 않고 입력창만 채운다', () => {
  const src = srcText('renderer/renderer.js');
  const a = src.indexOf('function readSurfFill('); const b = src.indexOf('function readSurfBtn(');
  assert.ok(a > 0 && b > a);
  const body = src.slice(a, b);
  for (const bad of [/readSendNow/, /readSend\b/, /read:send/, /innerHTML/]) assert.ok(!bad.test(body), String(bad)); // readSending(보내는 중 표지 읽기)은 허용
  assert.ok(body.includes('Lib.readCleanSend(') && body.includes('readLock()') && body.includes("readMark('fill')"));
  const c = src.indexOf('function readSurface('); const d = src.indexOf('function readBlock(');
  assert.ok(c > 0 && d > c && !src.slice(c, d).includes('innerHTML'));
  const mainSrc = srcText('main.js');
  assert.ok(/kind !== 'surf' && kind !== 'fill'/.test(mainSrc));
  const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); assert.ok(/kind === 'surf'/.test(pre) && /kind === 'fill'/.test(pre));
});

t('읽기 화면 배치·단추 안전: 접힘 때 카드 열, Enter 반복, 보내기 뒤 단추, 마지막 답변만 센다', () => {
  const src = srcText('renderer/renderer.js');
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const mainSrc = srcText('main.js');
  assert.ok(src.includes("classList.toggle('read-side'") && src.includes('const narrow = true;'), '새 배치에서는 터미널이 늘 접힌 띠이고 칼럼을 덮는 것은 「터미널 열기」뿐이다');
  assert.ok(css.includes('.cols.stage>.read-wrap,.cols.stage>.term-wrap{flex:0 0 auto;width:var(--col-w)'));
  const kd = src.indexOf("readTa.addEventListener('keydown'"); const kb = src.slice(kd, kd + 1800); // 추천 글 Tab 처리가 앞에 들어와 창을 넓혔다
  assert.ok(kb.includes('e.repeat') && kb.includes('readFillHeld') && kb.includes('< 500'));
  assert.ok(src.includes("readSurfHold = true") && src.includes('!readSurfHold'));
  assert.ok(src.includes('ctx.last && ctx.key && !readSurfSeen.has'));
  assert.ok(/surf: 1000, fill: 300/.test(mainSrc));
  assert.ok(src.includes('c.text !== text') && src.includes('readLastFill'));
  assert.ok(/\.read-surf-warn\{[^}]*\}/.test(css) && !/\.read-surf-warn[^{]*\{[^}]*--or/.test(css)); // warn 띠는 권한 대기 주황을 쓰지 않는다
  assert.ok(mainSrc.includes("'readsurftop'") && src.includes("m === 'readsurftop'"));
});

t('읽기 사용 횟수: readDayKey·Parse·Bump·저장', () => {
  assert.strictEqual(L.readDayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.match(L.readDayKey(), /^\d{4}-\d{2}-\d{2}$/);
  const empty = { v: 1, days: {} };
  for (const bad of [null, undefined, 5, '', '{', '[]', '{"v":2,"days":{}}', '{"v":1,"days":[]}', '{"v":1}']) assert.deepStrictEqual(L.readStatsParse(bad), empty, String(bad));
  const p = L.readStatsParse('{"v":1,"days":{"2026-01-01":{"on":2,"sent":"3"},"bad":{"on":1,"sent":1},"2026-13-01":{"on":1,"sent":1},"2026-01-02":{"on":-1,"sent":1.5},"__proto__":{"on":9,"sent":9},"2026-01-03":[1]}}');
  assert.deepStrictEqual(p, { v: 1, days: { '2026-01-01': { on: 2, sent: 0, surf: 0, fill: 0 }, '2026-01-02': { on: 0, sent: 0, surf: 0, fill: 0 } } });
  assert.deepStrictEqual(L.readStatsParse('{"v":1,"days":{"2026-01-01":{"on":1,"surf":3,"fill":"x"}}}').days['2026-01-01'], { on: 1, sent: 0, surf: 3, fill: 0 }); // 옛 파일에 없는 키는 0
  assert.strictEqual(({}).on, undefined);
  const a = { v: 1, days: { '2026-01-01': { on: 1, sent: 0, surf: 0, fill: 0 } } };
  const snap = JSON.stringify(a);
  const b = L.readStatsBump(a, '2026-01-01', 'on', 60);
  assert.strictEqual(JSON.stringify(a), snap);
  assert.deepStrictEqual(b.days['2026-01-01'], { on: 2, sent: 0, surf: 0, fill: 0 });
  assert.deepStrictEqual(L.readStatsBump(a, '2026-01-02', 'sent', 60).days['2026-01-02'], { on: 0, sent: 1, surf: 0, fill: 0 });
  assert.deepStrictEqual(L.readStatsBump(a, '2026-01-02', 'surf', 60).days['2026-01-02'], { on: 0, sent: 0, surf: 1, fill: 0 });
  assert.deepStrictEqual(L.readStatsBump(L.readStatsBump(a, '2026-01-01', 'fill', 60), '2026-01-01', 'fill', 60).days['2026-01-01'], { on: 1, sent: 0, surf: 0, fill: 2 });
  assert.deepStrictEqual(Object.keys(L.readStatsBump(a, '2026-01-01', 'fill', 60).days['2026-01-01']).sort(), ['fill', 'on', 'sent', 'surf']); // 내용 필드가 없다
  for (const k of ['text', '__proto__', 'ON', '', undefined]) assert.deepStrictEqual(L.readStatsBump(a, '2026-01-01', k, 60), a);
  assert.deepStrictEqual(L.readStatsBump(a, 'x', 'on', 60), a);
  let s = { v: 1, days: {} };
  for (let i = 1; i <= 70; i++) s = L.readStatsBump(s, '2026-02-' + String((i % 28) + 1).padStart(2, '0') + '', 'on', 3);
  assert.ok(Object.keys(s.days).length <= 3);
  let big = { v: 1, days: { '2026-01-01': { on: L.READ_STATS_MAX, sent: 0 } } };
  assert.strictEqual(L.readStatsBump(big, '2026-01-01', 'on', 60).days['2026-01-01'].on, L.READ_STATS_MAX);
  const days = {}; for (let i = 0; i < 70; i++) days[new Date(2026, 0, 1 + i).toISOString().slice(0, 10)] = { on: 1, sent: 0 };
  const r = L.readStatsBump({ v: 1, days }, '2026-04-01', 'sent', 60);
  assert.strictEqual(Object.keys(r.days).length, 60);
  assert.ok(r.days['2026-04-01'] && !r.days['2026-01-01']);
  const f = path.join(tmp, 'read-stats-test.json');
  assert.strictEqual(L.readStatsSave(f, b), true);
  assert.deepStrictEqual(L.readStatsLoad(f), b);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(L.readStatsLoad(path.join(tmp, 'none.json')), empty);
  const lnk = path.join(tmp, 'read-stats-link.json'); fs.symlinkSync(f, lnk);
  assert.deepStrictEqual(L.readStatsLoad(lnk), empty);
});

t('actDur: 0.3초 / 12초 / 1분 5초 / 1시간 2분, 잘못된 값은 0초', () => {
  const F = (ms) => I.t('ko', L.actDur(ms).key, L.actDur(ms).params);
  assert.strictEqual(F(300), '0.3초'); assert.strictEqual(F(40), '0.1초'); assert.strictEqual(F(0), '0초'); assert.strictEqual(F(999), '1.0초');
  assert.strictEqual(F(1000), '1초'); assert.strictEqual(F(12900), '12초'); assert.strictEqual(F(59999), '59초');
  assert.strictEqual(F(65000), '1분 5초'); assert.strictEqual(F(3720000), '1시간 2분');
  for (const v of [null, undefined, -5, NaN, 'x', Infinity]) assert.strictEqual(F(v), '0초');
  assert.strictEqual(I.t('en', 'read.d.ms', L.actDur(82000).params), '1m 22s');
});
t('actWindow: 최근 8줄만, 앞의 것은 접고 more 를 더한다, 펼치면 전부', () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: 'i' + i }));
  assert.deepStrictEqual([L.actWindow(mk(6), 0, false).shown.length, L.actWindow(mk(6), 0, false).folded], [6, 0]);
  const a = L.actWindow(mk(12), 5, false); assert.deepStrictEqual([a.shown.length, a.folded, a.shown[0].id], [8, 9, 'i4']);
  const b = L.actWindow(mk(12), 5, true); assert.deepStrictEqual([b.shown.length, b.folded], [12, 5]);
  assert.deepStrictEqual(L.actWindow(null, 0, false), { shown: [], folded: 0 });
});
t('actSummary: 답변이 마지막이고 질문보다 뒤의 활동이 있을 때만', () => {
  const conv = [{ role: 'user', at: 1000 }, { role: 'assistant', at: 1010 }, { role: 'user', at: 2000 }, { role: 'assistant', at: 2082 }];
  const acts = [{ at: 1500000 }, { at: 2005000 }, { at: 2010000 }];
  assert.deepStrictEqual(L.actSummary(acts, conv), { count: 2, ms: 82000 });
  assert.strictEqual(L.actSummary([{ at: 1500000 }], conv), null); // 지난 턴의 활동뿐
  assert.strictEqual(L.actSummary(acts, conv.slice(0, 3)), null); // 마지막이 질문
  assert.strictEqual(L.actSummary([], conv), null); assert.strictEqual(L.actSummary(acts, null), null); assert.strictEqual(L.actSummary(null, conv), null);
  assert.strictEqual(L.actSummary(acts, [{ role: 'assistant', at: 5 }]), null);
});
t('actTurnItems: 이 턴의 활동만(질문 - 1초 < at <= 답변 + 2초). 답변 뒤의 활동은 세지 않는다', () => {
  const conv = [{ role: 'user', at: 1000 }, { role: 'assistant', at: 1010 }, { role: 'user', at: 2000 }, { role: 'assistant', at: 2082 }];
  const acts = [{ id: 'a', at: 1500000 }, { id: 'b', at: 1999500 }, { id: 'c', at: 2005000 }, { id: 'd', at: 2084000 }, { id: 'e', at: 2084001 }, { id: 'f', at: 1999000 }];
  assert.deepStrictEqual(L.actTurnItems(acts, conv).map((x) => x.id), ['b', 'c', 'd']); // 경계: 1999000 은 제외(초과여야 함), 2084000 은 포함, 2084001 은 제외
  assert.deepStrictEqual(L.actSummary(acts, conv), { count: 3, ms: 82000 }); // 요약 개수와 목록이 같은 거름 결과
  assert.strictEqual(L.actSummary([{ at: 2090000 }], conv), null); // 답변 뒤의 활동뿐
  assert.strictEqual(L.actTurnItems(acts, conv.slice(0, 3)), null);
  assert.deepStrictEqual(L.actSinceQuestion(acts, conv.slice(0, 3)).map((x) => x.id), ['b', 'c', 'd', 'e']);
  assert.strictEqual(L.actSinceQuestion(acts, conv), null);
});
t('actParse: 시각이 상한(1e11 초)을 넘는 줄은 버린다', () => {
  const mk = (at) => JSON.stringify({ v: 1, at, k: 'pre', id: 'x1', tool: 'Bash' });
  assert.strictEqual(L.actParse(mk(1e11)).items.length, 1);
  assert.strictEqual(L.actParse(mk(1e11 + 1)).items.length, 0);
  assert.strictEqual(L.actParse(mk(1700000000000)).items.length, 0); // 밀리초 값(1e11 을 넘으므로 버린다)
});
t('imgGateVerdict: 통과해도 Enter 직전 공통 조건을 못 넘으면 img-nosession', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'idle', bg: 0, bracketed: true };
  assert.deepStrictEqual(L.imgGateVerdict({ ok: true }, ctx), { ok: true });
  assert.strictEqual(L.imgGateVerdict({ ok: true }, { ...ctx, claudeUp: false }).reason, 'img-nosession');
  assert.strictEqual(L.imgGateVerdict({ ok: true }, { ...ctx, bracketed: false }).reason, 'img-nosession');
  assert.strictEqual(L.imgGateVerdict({ ok: true }, { ...ctx, knownName: '' }).reason, 'img-nosession');
  assert.strictEqual(L.imgGateVerdict({ ok: true }, null).reason, 'img-nosession');
  assert.strictEqual(L.imgGateVerdict({ ok: false, reason: 'busy' }, ctx).reason, 'busy'); // 기존 거부 이유는 그대로
  assert.strictEqual(L.imgGateVerdict(null, ctx).reason, 'img-nosession');
});
t('imgGateVerdict: 길마다 공통 조건. 시작 때 되살린 작업 공간(claudeUp 거짓)도 plain·force 길은 통과', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: false, hooked: true, ux: 'idle', bg: 0, bracketed: true };
  for (const m of ['plain', 'force', 'screen']) assert.deepStrictEqual(L.imgGateVerdict({ ok: true }, ctx, m), { ok: true }, m);
  assert.strictEqual(L.imgGateVerdict({ ok: true }, ctx, 'first').reason, 'img-nosession'); // 첫 메시지 길은 그대로 엄격하다
  assert.strictEqual(L.imgGateVerdict({ ok: true }, ctx).reason, 'img-nosession'); // 길이 없으면 가장 엄격한 길
  for (const m of ['plain', 'force', 'screen']) {
    assert.strictEqual(L.imgGateVerdict({ ok: true }, { ...ctx, bracketed: false }, m).reason, 'img-nosession', m);
    assert.strictEqual(L.imgGateVerdict({ ok: true }, { ...ctx, knownName: '' }, m).reason, 'img-nosession', m);
  }
  assert.deepStrictEqual(L.imgModeCtx('force', ctx).claudeUp, true); assert.strictEqual(L.imgModeCtx('first', ctx), ctx);
  assert.strictEqual(L.imgModeGate('nope', ctx).reason, 'img-nosession');
});
t('imgSendPlan: 글과 같은 길 판정(readSendRoute)을 따른다', () => {
  const now = 1e12;
  const ok = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: false, hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: now - 1000, talkRole: 'assistant', talkAt: now - 1000, inAt: now - 60000, startAt: now - 120000, talkUserAt: null, now };
  for (const c of [ok, { ...ok, inAt: now - 10 }, { ...ok, dirty: true }, { ...ok, ux: 'waiting', rawState: 'waiting' }, null]) {
    const r = L.readSendRoute(c || {}, false); const p = L.imgSendPlan(c, false);
    if (['plain', 'force', 'screen'].includes(r.route)) assert.deepStrictEqual(p, { ok: true, mode: r.route });
    else assert.strictEqual(p.ok, false);
  }
  assert.deepStrictEqual(L.imgSendPlan(ok, false), { ok: true, mode: 'plain' }); // claudeUp 거짓이어도 글처럼 보낸다
  assert.deepStrictEqual(L.imgSendPlan({ ...ok, inAt: now - 10 }, false), { ok: true, mode: 'force' }); // 답변 뒤 터미널 입력: 우선 보내기
  assert.strictEqual(L.imgSendPlan({ ...ok, ux: 'waiting', rawState: 'waiting' }, false).reason, 'waiting');
});
t('작업 중·멈춘 뒤 보내기: 되살린 작업 공간(claudeUp 거짓)도 판정을 넘는다(busyUpCtx·stopUpCtx)', () => {
  const now = 1e12;
  const c = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: false, hooked: true, bracketed: true, ux: 'busy', rawState: 'busy', bg: 0, recAt: now - 5000, startAt: now - 60000, dirty: false, openPreAge: Infinity, precompact: false, quietMs: 5000, inN: 7, now };
  assert.strictEqual(L.readCanSendBusy(c).reason, 'nosession'); assert.strictEqual(L.readCanSendBusy(L.busyUpCtx(c)).ok, true);
  assert.strictEqual(L.readCanSendBusy(L.busyUpCtx({ ...c, recAt: now - 70000 })).reason, 'first'); // 이 pty 전의 기록은 그대로 거부
  assert.strictEqual(L.readCanSendBusy(L.busyUpCtx({ ...c, bracketed: false })).ok, false);
  const si = { okAt: now - 1000, inN: 7, sameTerm: true };
  assert.strictEqual(L.readCanSendStopped(c, si).reason, 'nosession'); assert.strictEqual(L.readCanSendStopped(L.stopUpCtx(c, si), si).ok, true);
  const bad = { ...si, inN: 8 }; assert.strictEqual(L.stopUpCtx(c, bad), c); // 멈춤이 유효하지 않으면 바꾸지 않는다
  assert.strictEqual(L.busyUpCtx(null), null);
  assert.deepStrictEqual(L.imgSendPlan(c, false), { ok: true, mode: 'busy' }); assert.deepStrictEqual(L.imgSendPlan(c, true), { ok: true, mode: 'stopped' });
});
t('Esc 로 끊은 턴: 직전에 보낸 글을 읽기 입력창에 되돌린다(escBackView·연결)', () => {
  const now = 1e12;
  assert.deepStrictEqual(L.escBackView(now - 5000, now, true, '글'), { at: now - 5000, text: '글' });
  assert.strictEqual(L.escBackView(now - 5000, now, false, '글'), null); // 끊긴 것으로 확인되지 않았다
  assert.strictEqual(L.escBackView(now - L.ESC_BACK_MS - 1, now, true, '글'), null); // 오래됐다
  assert.strictEqual(L.escBackView(0, now, true, '글'), null); assert.strictEqual(L.escBackView(now, now, true, null), null); assert.strictEqual(L.escBackView(now, now, true, '  '), null);
  assert.strictEqual(L.escBackView(now, now, true, 'x'.repeat(200000)).text.length, 200000); // 길이 상한 없음: 자르지 않는다
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js');
  assert.ok(main.includes("const back = clean ? talkLastUserTextOf(w) : null;") && main.includes('return back ? { ok: true, restored: back } : { ok: true };'), '읽기 화면 멈추기: 상자가 비었어도 직전 글을 돌려준다');
  assert.ok(main.includes('eb: w.id === S.activeId && w.term ? SYS.escBackOf(w, now) : null') && main.includes('L.escInterrupted(ST.readAgentState(w), w.escAt, now)'));
  const tick = ren.slice(ren.indexOf('function readEscBackTick('), ren.indexOf('async function readStopNow('));
  assert.ok(tick.includes("readTa.value !== '' || readAtts.length > 0) return;") && tick.includes('readEscBackSeen.set(aw.id, eb.at)') && !tick.includes('window.maru'), '입력창이 비었을 때 한 번만 채우고 터미널에는 쓰지 않는다');
});
t('promptBoxImages: 표시 개수와 글을 화면으로 확인', () => {
  const B = '─'.repeat(40); const NB = ' ';
  const box = (row, extra, plainRow) => { const lines = ['앞선 출력', '', B, row, B, '  [model] | [folder]', '  ⏵⏵ auto mode on']; const plain = lines.slice(); plain[3] = plainRow === undefined ? row : plainRow; return { lines, plain, cursorX: 8, cursorY: 3, rows: lines.length, cols: 80, ...extra }; };
  const yes = (row, count, text, why) => { const r = L.promptBoxImages(box(row), count, text); assert.strictEqual(r.ok, true, row + ' ' + JSON.stringify(r)); if (why) assert.strictEqual(r.why, why); };
  const no = (s, count, text, why) => { const r = L.promptBoxImages(s, count, text); assert.strictEqual(r.ok, false, JSON.stringify(r)); if (why) assert.strictEqual(r.why, why); };
  yes('❯ [Image #1]', 1); yes('❯' + NB + '[Image #1]', 1); yes('❯ [Image #1] [Image #2]', 2); yes('❯ [Image #7]', 1); yes('❯ [Image #7] [Image #8] [Image #9]', 3);
  yes('❯ [Image #1] 이 그림 설명해 줘', 1, '이 그림 설명해 줘', 'same');
  yes('❯ [Image #1] 첫 줄입니다 그리고 이어서', 1, '첫 줄입니다 그리고 이어서\n둘째 줄', 'prefix');
  yes('❯ [Image #3] [Image #4] 글', 2, '글');
  yes('❯ [Image #1] [Pasted text #1 +20 lines]', 1, '여러 줄\n글\n입니다', 'folded');
  yes('❯ [Image #1]', 1, ''); yes('❯ [Image #1]', 1, undefined); yes('❯ [Image #1]', 1, null);
  no(box('❯ [Image #1]'), 2, undefined, 'count'); no(box('❯ [Image #1] [Image #2]'), 1, undefined, 'count'); no(box('❯'), 1, undefined, 'count');
  no(box('❯ [Image #1] 다른 글'), 1, undefined, 'extra'); no(box('❯ [Image #1]글'), 1, undefined, 'extra');
  no(box('❯ [Image #1] 이 그림'), 1, '다른 설명', 'mismatch'); no(box('❯ [Image #1] 이 그림 뒤에 더'), 1, '이 그림', 'mismatch');
  no(box('❯ [Image #1]'), 1, '글', 'mismatch');
  no(box('❯ [Image #1] [Image #2]'), 1, '글', 'count');
  no(box('❯ 글 [Image #1]'), 1, undefined, 'count'); // 표시가 앞에 있어야 한다
  const base = box('❯ [Image #1]');
  no({ ...base, lines: ['앞', '', B, '❯ [Image #1]', B, '❯ 1. 예', '  2. 아니오'], plain: ['앞', '', B, '❯ [Image #1]', B, '❯ 1. 예', '  2. 아니오'] }, 1, undefined, 'choice'); // 상자 밖 선택 창 흔적
  no({ ...base, cursorY: 5 }, 1, undefined, 'border'); no({ ...base, cursorY: 2 }, 1, undefined, 'cursor'); no({ ...base, cursorY: 1 }, 1, undefined, 'border'); // 커서가 상자 밖
  no({ ...base, plain: undefined }, 1, undefined, 'plain'); no({ ...base, plain: ['a'] }, 1, undefined, 'plain');
  no(box('❯ [Image #1]', {}, '❯'), 1, undefined, 'count'); no(box('❯ [Image #1]', {}, '❯ '), 1, undefined, 'count'); // 표시가 흐린 글자뿐(plain 에서 공백)
  no(box('❯ 안내', {}, '❯'), 1, undefined, 'count');
  no({ ...base, lines: ['❯ [Image #1]'], plain: ['❯ [Image #1]'], cursorY: 0 }, 1, undefined, 'border');
  for (const v of [null, undefined, 5, 'x', [], {}]) no(v, 1);
  for (const c of [0, -1, 1.5, NaN, undefined, '1']) no(base, c, undefined, 'count');
  no(base, 1, 5, 'shape'); no(box('❯ [Image #1]'), 1, '\n', 'text');
  assert.doesNotThrow(() => L.promptBoxImages({ get lines() { throw new Error('x'); } }, 1));
  assert.strictEqual(L.promptBoxCheck(box('❯ [Image #1]')).ok, false); // promptBoxCheck 의 사전 확인은 여전히 비어 있지 않은 상자를 거부한다
});
t('이미지 붙이기 연결(소스 검사)', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const ren = srcText('renderer/renderer.js');
  const fn = (name, nextMark) => { const i = main.indexOf(name); assert.ok(i >= 0, name); const j = main.indexOf(nextMark, i + name.length); assert.ok(j > i, nextMark); return main.slice(i, j); };
  // read:send: tokens 가 없으면(없거나 빈 배열) 기존 경로. 분기는 기존 첫 줄(readCleanSend) 앞에 한 줄로만 있다
  const send = fn("ipcMain.handle('read:send'", '// ---- 읽기 화면 입력창: 이미지 붙이기');
  assert.ok(send.includes('Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg)'));
  assert.ok(send.indexOf('readSendWithImages') < send.indexOf('L.readCleanSend(arg.text)'));
  assert.ok(send.includes('readSendFirst(w, c.text)') && send.includes("const data = '\\x1b[200~' + c.text + '\\x1b[201~\\r';")); // 기존 경로 그대로
  // readSendImages: Enter 는 한 번, 마지막 확인(firstSendVerdict) 뒤에
  const imgs = fn('async function readSendImages(', '\n}\n');
  // Enter 는 길마다 한 번: 작업 중(대기열) 길은 busySendVerdict 뒤, 나머지는 firstSendVerdict 뒤
  const crs = [...imgs.matchAll(/TUI\.write\(w, '\\r'/g)].map((m) => m.index); assert.strictEqual(crs.length, 2);
  const bv = imgs.indexOf('L.busySendVerdict('); const fv = imgs.indexOf('L.firstSendVerdict(');
  assert.ok(bv > 0 && crs[0] > bv && crs[0] > imgs.indexOf("v.act !== 'send'", bv) && crs[0] < fv);
  assert.ok(crs[1] > fv && crs[1] > imgs.indexOf("v.act !== 'send'", fv) && crs[1] > imgs.indexOf('w.lastOutputAt < snapAt'));
  const bl = imgs.slice(imgs.indexOf('let sn = live ? await readSnapOf(w) : null;', imgs.indexOf("if (mode === 'busy') { // 대기열")), crs[0]); assert.ok(!/await /.test(bl.slice(bl.indexOf('\n') + 1)), '화면을 받은 뒤 \\r 까지 await 가 없다');
  const kw = imgs.indexOf('TUI.write(w, L.READ_NOW_KEY'); assert.ok(kw > imgs.indexOf('L.nowSendVerdict(') && kw > crs[0] && kw < fv);
  assert.ok(imgs.includes("if (mode === 'stopped') w.stopOkAt = 0;") && imgs.includes('w.stopInN = w.ptyInN'));
  assert.ok(imgs.includes('L.promptBoxCheck(snap)') && imgs.includes('L.promptBoxImages(') && imgs.includes('readSendPlanImg(w)') && imgs.includes('w.readFirstBusy = true') && imgs.includes('finally { w.readFirstBusy = false; }'));
  assert.ok(imgs.indexOf('readSendPlanImg(w)') < imgs.indexOf('L.promptBoxCheck(snap)') && imgs.indexOf('const g1 = gate()') > imgs.indexOf('L.promptBoxCheck(snap)'));
  // 글과 같은 길 판정을 따른다. 지우기는 force·screen 길에서만
  const plan = fn('function readSendPlanImg(', '\n}\n');
  assert.ok(plan.includes('L.imgSendPlan(cx, L.stopValid(cx, stopInfoOf(w)))'));
  assert.ok(imgs.includes("const canClear = mode === 'force' || mode === 'screen'") && imgs.includes('L.READ_STOP_CLEAR') && imgs.includes("'force-cleared'") && imgs.includes('L.imgModeCtx(mode,') && imgs.includes('L.imgModeBase(mode,'));
  assert.ok(imgs.includes("'\\x1b[200~' + p + '\\x1b[201~'") && imgs.includes('pastePathOk(p)'));
  // 경로는 Map 에서만: 렌더러가 준 문자열은 표 조회에만 쓰고 경로로 쓰지 않는다
  const wi = fn('async function readSendWithImages(', '\n}\n');
  assert.ok(wi.includes('pasteTokens.get(t)') && wi.includes('ents.map((v) => v.path)') && wi.includes('v.wsId === w.id') && wi.includes('tk.length > L.READ_ATT_MAX') && L.READ_ATT_MAX === 10 && L.READ_ATT_MAX <= 20);
  assert.ok(!/path\.join\([^)]*arg\./.test(main.slice(main.indexOf("ipcMain.handle('read:paste-image'"), main.indexOf('async function readSendImages('))));
  // 발신 창 확인
  for (const ch of ["ipcMain.handle('read:paste-image', async (e, id) => {\n  const w = SYS.wsFrom(e, id);", "ipcMain.handle('read:paste-drop', (e, id, token) => {\n  const w = SYS.wsFrom(e, id);"]) assert.ok(main.includes(ch), ch);
  const pi = fn("ipcMain.handle('read:paste-image'", "ipcMain.handle('read:paste-drop'");
  assert.ok(pi.includes('clipboard.readImage()') && pi.includes('toPNG()') && pi.includes("flag: 'wx'") && pi.includes('mode: 0o600') && pi.includes('PASTE_PER_WS') && pi.includes("'noimage'") && pi.includes("'toobig'") && !/path:\s*file[^}]*\}\s*\);\s*return \{[^}]*path/.test(pi)); // 돌려주는 값에 경로가 없다
  assert.ok(!/return \{ ok: true, token[^}]*\b(path|file)\b/.test(pi));
  assert.ok(main.includes('ST.pasteForgetWs(id)') && main.includes('PASTE_NAME_RE.test(name)') && main.includes('mode: 0o700'));
  // B2: 진행 중 요청 1개·표 상한·픽셀 수 먼저·B5 6시간 정리·B6 넓은 가짜 조건
  assert.ok(pi.includes("reason: 'busy'") && pi.includes("reason: 'full'") && main.includes('PASTE_PIXELS_MAX') && main.indexOf('size.width * size.height > PASTE_PIXELS_MAX') < main.indexOf('buf = img.toPNG()'));
  assert.ok(main.includes('setInterval(ST.cleanOldPastes, 6 * 3600 * 1000).unref()') && main.includes('const FAKE_IMG = !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)') && pi.includes('if (FAKE_IMG)') && wi.includes('if (FAKE_IMG)'));
  assert.ok(imgs.includes("'img-screen'") && imgs.includes("'img-unsent'") && !imgs.includes("'first-unsent'") && !imgs.includes("'first-screen'") && imgs.includes('L.isClaudeFront(OPEN.termProc(w), w.claudeProc)'));
  assert.ok(ren.includes('if (readPasting) return;') && ren.includes("readAtts.length > 0) { readNoteKey = 'fillatt'") && ren.includes('Lib.actSinceQuestion(readActItems, readItems)') && ren.includes('readBody.scrollHeight !== h0') && ren.includes('readActGen++'));
  assert.ok(pre.includes("'read:paste-image'") && pre.includes("'read:paste-drop'") && pre.includes('tokens.slice(0, ' + L.READ_ATT_MAX + ')') && pre.includes('slice(0, 64)'));
  assert.ok(ren.includes('window.maru.readPasteImage(id)') && ren.includes("it.type.startsWith('image/')") && ren.includes('readAttSaved'));
});

// ---- 컨텍스트 사용량 ----
t('ctxParse: 정상·틀린 v·범위 밖 pct·문자열 숫자·size 없음·긴 글·깨진 JSON', () => {
  const j = (o) => JSON.stringify(o);
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 1800000000000, pct: 42.5, size: 1000000, extra: 'x' })), { at: 1800000000000, pct: 42.5, size: 1000000, tok: null });
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 0 })), { at: 5, pct: 0, size: null, tok: null });
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 100, size: 200000 }) + '\n'), { at: 5, pct: 100, size: 200000, tok: null });
  for (const bad of [{ v: 2, at: 5, pct: 1 }, { v: '1', at: 5, pct: 1 }, { at: 5, pct: 1 }, { v: 1, at: 0, pct: 1 }, { v: 1, at: -1, pct: 1 }, { v: 1, pct: 1 }, { v: 1, at: 5, pct: -0.1 }, { v: 1, at: 5, pct: 100.1 }, { v: 1, at: 5, pct: '42' }, { v: 1, at: '5', pct: 1 }, { v: 1, at: 5 }]) assert.strictEqual(L.ctxParse(j(bad)), null, j(bad));
  for (const s of ['0', '1e999', '"1e9"']) assert.strictEqual(L.ctxParse(s), null);
  for (const sz of [0, -1, 1.5, '200000', 100000001, null]) assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 1, size: sz })).size, null);
  assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 1, size: 100000000 })).size, 100000000);
  assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 1, pad: 'x'.repeat(5000) })), null);
  for (const bad of ['', '{', 'null', '[]', '5', undefined, null, 5]) assert.strictEqual(L.ctxParse(bad), null);
});
t('ctxView: 미래 시각·pty 시작 전 파일·경계 69.5·70·89.4·90', () => {
  const N = 1800000000000; const mk = (pct, at = N - 1000, size = 200000) => ({ at, pct, size });
  assert.strictEqual(L.ctxView(null, { now: N }), null);
  assert.strictEqual(L.ctxView(mk(10, N + 5001), { now: N }), null);
  assert.deepStrictEqual(L.ctxView(mk(10, N + 5000), { now: N }), { pct: 10, level: 'low', size: 200000, tok: null });
  assert.strictEqual(L.ctxView(mk(10, N - 5000), { now: N, startAt: N - 3000 }), null);
  assert.ok(L.ctxView(mk(10, N - 3500), { now: N, startAt: N - 3000 }));
  assert.ok(L.ctxView(mk(10, N - 5000), { now: N, startAt: NaN }));
  assert.ok(L.ctxView(mk(10, N - 5000), { now: N }));
  const lv = (p) => L.ctxView(mk(p), { now: N });
  assert.deepStrictEqual([lv(69.4).pct, lv(69.4).level], [69, 'low']);
  assert.deepStrictEqual([lv(69.5).pct, lv(69.5).level], [70, 'mid']);
  assert.deepStrictEqual([lv(70).pct, lv(70).level], [70, 'mid']);
  assert.deepStrictEqual([lv(89.4).pct, lv(89.4).level], [89, 'mid']);
  assert.deepStrictEqual([lv(89.5).pct, lv(89.5).level], [90, 'high']);
  assert.deepStrictEqual([lv(90).pct, lv(90).level], [90, 'high']);
  assert.deepStrictEqual([lv(100).pct, lv(100).level], [100, 'high']);
  assert.strictEqual(L.ctxView({ at: N, pct: 5 }, { now: N }).size, null);
});
t('ctxParse: tok 은 0 이상 정수만 받는다', () => {
  const j = (o) => JSON.stringify(o);
  assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 21, size: 1000000, tok: 83422 })).tok, 83422);
  assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 0, tok: 0 })).tok, 0);
  for (const tk of [-1, 1.5, '83422', 100000001, null, true]) assert.strictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 1, size: 1000000, tok: tk })).tok, null, String(tk));
});
t('ctxView: 토큰과 창 크기가 있으면 실제 비율(토큰/창), 색은 기록된 비율(압축까지)', () => {
  const N = 1800000000000;
  // 압축 직후 실측: 83,422 토큰, 상태줄 비율 21%(자동 압축 창 약 40만 기준), 창 1M -> 8%
  const v = L.ctxView({ at: N, pct: 21, size: 1000000, tok: 83422 }, { now: N });
  assert.deepStrictEqual(v, { pct: 8, level: 'low', size: 1000000, tok: 83422 });
  assert.ok(Math.abs(v.pct / 100 * v.size - v.tok) <= v.size / 100, '표시 비율 × 창 크기 = 실제 토큰(±1%)');
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 92, size: 1000000, tok: 368000 }, { now: N }), { pct: 37, level: 'high', size: 1000000, tok: 368000 });
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 75, size: 200000, tok: 150000 }, { now: N }), { pct: 75, level: 'mid', size: 200000, tok: 150000 });
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 0, size: 1000000, tok: 0 }, { now: N }), { pct: 0, level: 'low', size: 1000000, tok: 0 });
  assert.strictEqual(L.ctxView({ at: N, pct: 50, size: 1000, tok: 5000 }, { now: N }).pct, 100);
  // 토큰이나 창 크기가 없으면 지금처럼 기록된 비율만
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 21, size: 1000000, tok: null }, { now: N }), { pct: 21, level: 'low', size: 1000000, tok: null });
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 21, size: null, tok: 83422 }, { now: N }), { pct: 21, level: 'low', size: null, tok: null });
  assert.deepStrictEqual(L.ctxView({ at: N, pct: 21, size: 1000000 }, { now: N }), { pct: 21, level: 'low', size: 1000000, tok: null });
});
t('ctxTokLabel: 1000 미만은 그대로, 이상은 K·M', () => {
  assert.strictEqual(L.ctxTokLabel(83422), '83K');
  assert.strictEqual(L.ctxTokLabel(999), '999');
  assert.strictEqual(L.ctxTokLabel(0), '0');
  assert.strictEqual(L.ctxTokLabel(1234567), '1.2M');
  for (const v of [-1, 1.5, null, undefined, NaN, '83422']) assert.strictEqual(L.ctxTokLabel(v), '');
});
t('ctxSizeLabel: 1M·200K·천 단위 반올림·1000 미만', () => {
  assert.strictEqual(L.ctxSizeLabel(1000000), '1M');
  assert.strictEqual(L.ctxSizeLabel(200000), '200K');
  assert.strictEqual(L.ctxSizeLabel(123456), '123K');
  assert.strictEqual(L.ctxSizeLabel(1000), '1K');
  for (const v of [999, 0, null, undefined, NaN, '200000']) assert.strictEqual(L.ctxSizeLabel(v), '');
});
t('main: ctxOf 는 스모크·개발 모드에서 디스크를 읽지 않고, 청소·삭제·응답에 .ctx 가 있다', () => {
  const main = srcText('main.js');
  const i = main.indexOf('function ctxOf(w)'); const body = main.slice(i, main.indexOf('// 살아 있는 표지(없으면 null)', i));
  assert.ok(i > 0 && body.indexOf('SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK') > 0 && body.indexOf('SMOKE || TEST_UI') < body.indexOf('readRegular(') && body.indexOf('SMOKE || TEST_UI') < body.indexOf('ctxFile(w)'));
  assert.ok(body.includes('isSymbolicLink()') && body.includes('ls.isFile()') && body.includes('SESS_MAX_BYTES') && body.includes('mtimeMs') && body.includes('!app.isPackaged'));
  assert.ok(main.includes("name.endsWith('.sess') || name.endsWith('.ctx')") && main.includes("replace(/\\.json$/, '.ctx')"));
  assert.ok(main.includes('ctx = L.ctxView(c0, { now: Date.now(), startAt: w.ptyStartAt })') && main.includes("sl.source === 'clear' && Number.isFinite(sl.at) && sl.at > c0.at") && main.includes("pct: 0, level: 'low', tok: ctx.tok === null ? null : 0") && main.includes('res = await readTalk(w, key)') && main.includes('return { ...res, ctx, git, model, live, surf }') && main.includes('ST.readLiveReactOf(w, last.at * 1000)'));
});
// ---- 세션 시작 표지·슬래시 명령 ----
t('sessParse: 다섯 source·잘못된 값·깨진 JSON', () => {
  for (const s of ['startup', 'resume', 'clear', 'compact', 'precompact']) assert.deepStrictEqual(L.sessParse(JSON.stringify({ v: 1, at: 1800000000.5, sid: 'abcdef12-3456-7890-abcd-ef1234567890', source: s })), { at: 1800000000500, sid: 'abcdef12-3456-7890-abcd-ef1234567890', source: s }, s);
  const ok = { v: 1, at: 1800000000, sid: 'abcdef12-3456', source: 'clear' };
  assert.ok(L.sessParse(JSON.stringify(ok)));
  for (const bad of [{ v: 2 }, { v: '1' }, { at: 0 }, { at: -5 }, { at: '17' }, { at: 1e11 + 1 }, { at: null }, { sid: 'x' }, { sid: 'a b c d e f g h' }, { sid: '../../etc/passwd' }, { sid: 12345678 }, { source: 'other' }, { source: 'CLEAR' }, { source: 5 }]) assert.strictEqual(L.sessParse(JSON.stringify({ ...ok, ...bad })), null, JSON.stringify(bad));
  for (const bad of ['', '{', 'null', '[]', '5', '"x"', undefined, null, 5, '{"v":1}', 'x'.repeat(5000)]) assert.strictEqual(L.sessParse(bad), null);
  assert.ok(L.sessParse(JSON.stringify({ ...ok, at: 1e11 })));
});
t('sessCtx: 표지 없음·옛 표지는 문맥 그대로, 살아 있는 표지는 훅 기록 없는 세션으로', () => {
  const T = 1800000000000;
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: T, inAt: T + 10, inN: 7, launchInN: 2, launchInAt: T - 9000, claudeUpAt: T - 8000, startAt: T - 60000, now: T + 30000 };
  const snap = JSON.parse(JSON.stringify(ctx));
  const S = (source, at) => ({ source, at, sid: 'abcdef12-3456' });
  const o = (p) => ({ startAt: T - 60000, sessInN: 7, now: T + 30000, ...p });
  assert.strictEqual(L.sessCtx(ctx, null, o()), ctx); assert.strictEqual(L.sessCtx(ctx, undefined, o()), ctx);
  assert.deepStrictEqual(L.sessCtx(ctx, S('clear', T - 1000), o()), snap); // 표지가 상태 기록보다 옛것
  assert.deepStrictEqual(L.sessCtx(ctx, S('clear', T), o()), snap); // 같은 시각도 새것이 아니다
  assert.deepStrictEqual(L.sessCtx(ctx, S('clear', T + 5000), o({ startAt: T + 20000 })), snap); // pty 시작보다 1초 넘게 앞선 표지는 무시
  assert.deepStrictEqual(L.sessCtx({ ...ctx, rawState: null, recAt: NaN, ux: 'none' }, S('startup', T - 90000), o()), { ...snap, rawState: null, recAt: NaN, ux: 'none' }); // pty 시작(T-60000)보다 앞서 낡음
  for (const src of ['startup', 'resume', 'clear', 'compact']) {
    const r = L.sessCtx(ctx, S(src, T + 5000), o());
    assert.deepStrictEqual(r, { ...snap, rawState: null, ux: 'none', launchInN: 7 }, src);
    assert.deepStrictEqual(ctx, snap); // 원본은 바뀌지 않는다
    assert.deepStrictEqual(L.readCanSendFirst(r), { ok: true }, src);
    assert.strictEqual(L.readCanSend(r).reason, 'first');
  }
  const touched = L.sessCtx(ctx, S('clear', T + 5000), o({ sessInN: -1 })); // 표지 뒤 입력 있음
  assert.deepStrictEqual(L.readCanSendFirst(touched), { ok: false, reason: 'touched' });
  const later = L.sessCtx({ ...ctx, inN: 8 }, S('clear', T + 5000), o({ sessInN: 7 })); // 기준 뒤의 입력
  assert.deepStrictEqual(L.readCanSendFirst(later), { ok: false, reason: 'touched' });
  assert.deepStrictEqual(L.readCanSendFirst(L.sessCtx(ctx, S('clear', T + 5000), o({ sessInN: null }))), { ok: false, reason: 'first' }); // 기준을 모르면 거부
  const pc = L.sessCtx(ctx, S('precompact', T + 5000), o());
  assert.deepStrictEqual(pc, { ...snap, ux: 'busy' }); assert.deepStrictEqual(L.readCanSend(pc), { ok: false, reason: 'busy' });
  assert.strictEqual(L.sessCtx(ctx, S('precompact', T + 5000), o({ now: T + 5000 + 120001 })), ctx); // 120초 넘으면 무시
  assert.deepStrictEqual(L.readCanSend(L.sessCtx(ctx, S('precompact', T + 5000), o({ now: T + 5000 + 119000 }))), { ok: false, reason: 'busy' });
  assert.strictEqual(L.sessCtx(ctx, S('weird', T + 5000), o()), ctx);
  assert.strictEqual(L.sessCtx(null, S('clear', T), o()), null);
  assert.deepStrictEqual(L.sessBaseInN(S('clear', T), T + 50, 4), 4); assert.deepStrictEqual(L.sessBaseInN(S('clear', T), T + 51, 4), -1); assert.deepStrictEqual(L.sessBaseInN(S('clear', T), 0, 0), 0);
  // 기준 시각 = min(표지 시각, 처음 본 시각)
  assert.deepStrictEqual(L.sessBaseInN(S('clear', T), T + 40, 4, T + 1000), 4);
  assert.deepStrictEqual(L.sessBaseInN(S('clear', T + 5000), T + 1100, 4, T + 1000), -1); // 표지 시각이 처음 본 시각보다 뒤: 처음 본 시각이 기준
  assert.deepStrictEqual(L.sessBaseInN(S('clear', T + 5000), T + 1040, 4, T + 1000), 4);
});
t('sessCtx: 원래의 busy·waiting 은 지우지 않는다(M1)', () => {
  const T = 1800000000000;
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: T, inAt: T + 10, inN: 7, launchInN: 2, claudeUpAt: T - 8000, startAt: T - 60000, now: T + 30000 };
  const o = { startAt: T - 60000, sessInN: 7, now: T + 30000 };
  for (const src of ['startup', 'resume', 'clear', 'compact', 'precompact']) {
    for (const p of [{ rawState: 'busy' }, { rawState: 'waiting' }, { ux: 'busy' }, { ux: 'waiting' }]) {
      const c = { ...ctx, ...p };
      assert.strictEqual(L.sessCtx(c, { source: src, at: T + 5000, sid: 'abcdef12-3456' }, o), c, src + JSON.stringify(p));
    }
  }
});
t('sessAlive: 미래·pty 시작 앞·mtime 어긋난 표지는 버린다(M2)', () => {
  const T = 1800000000000; const S = (at, extra) => ({ source: 'clear', at, sid: 'abcdef12-3456', ...extra });
  assert.strictEqual(L.sessAlive(S(T + 5000), NaN, T, { now: T }), true); // 지금 + 5초 까지
  assert.strictEqual(L.sessAlive(S(T + 5001), NaN, T, { now: T }), false); // 미래 시각
  assert.strictEqual(L.sessAlive(S(T), NaN, T, { now: T + 10 }), true); // pty 시작과 같은 시각
  assert.strictEqual(L.sessAlive(S(T - 1), NaN, T, { now: T + 10 }), false); // pty 시작 앞(여유 없음)
  assert.strictEqual(L.sessAlive(S(T, { mtimeMs: T + 5000 }), NaN, T - 1, { now: T + 6000 }), true);
  assert.strictEqual(L.sessAlive(S(T, { mtimeMs: T + 5001 }), NaN, T - 1, { now: T + 6000 }), false); // mtime 과 어긋남
  assert.strictEqual(L.sessAlive(S(T), NaN, T - 1, { now: T + 6000, mtimeMs: T - 6000 }), false);
  assert.strictEqual(L.sessAlive(S(T + 10), T, T - 1, { now: T + 100 }), true); assert.strictEqual(L.sessAlive(S(T), T, T - 1, { now: T + 100 }), false);
  assert.strictEqual(L.sessCtx({ hasTerm: true, rawState: null, recAt: NaN, ux: 'none', inN: 3 }, S(T + 9000), { startAt: T - 1, sessInN: 3, now: T }).ux, 'none'); // 미래 표지는 합성하지 않는다
  const c = { hasTerm: true, rawState: 'idle', recAt: T - 5, ux: 'idle', inN: 3 };
  assert.strictEqual(L.sessCtx(c, S(T + 9000), { startAt: T - 1, sessInN: 3, now: T }), c);
  assert.strictEqual(L.sessCtx(c, S(T - 10), { startAt: T, sessInN: 3, now: T + 10 }), c); // pty 시작 앞
  assert.strictEqual(L.sessCtx(c, S(T + 1, { mtimeMs: T + 20000 }), { startAt: T, sessInN: 3, now: T + 10 }), c); // mtime 어긋남
});
t('slashAllowed·slashFilter·slashEnterAction: 허용 목록', () => {
  const items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'review-notes', desc: '', kind: 'skill' }, { name: 'daily:standup', desc: '', kind: 'command' }, { name: 'model', desc: '', kind: 'skill' }, { name: 'clear-cache', desc: '', kind: 'skill' }];
  assert.strictEqual(L.slashAllowed('clear', items), true); assert.strictEqual(L.slashAllowed('review-notes', items), true); assert.strictEqual(L.slashAllowed('daily:standup', items), true);
  assert.strictEqual(L.slashAllowed('mod', items), false); // 앞머리만
  assert.strictEqual(L.slashAllowed('nothing', items), false); // 목록에 없음
  assert.strictEqual(L.slashAllowed('model', items), false); // 내장 이름은 목록에 섞여 와도 거짓
  assert.strictEqual(L.slashAllowed('clear', [{ name: 'clear', kind: 'skill' }]), false); // clear 는 기본 명령 항목만
  assert.strictEqual(L.slashAllowed('clear', null), false); assert.strictEqual(L.slashAllowed(5, items), false); assert.strictEqual(L.slashAllowed('Clear', items), false);
  // 내장 이름과 겹치는 디스크 항목은 목록에서 빠진다
  for (const n of ['model', 'clear', 'compact', 'init', 'review', 'plan', 'loop', 'schedule', 'btw']) assert.strictEqual(L.slashDiskOk(n), false, n);
  assert.strictEqual(L.slashDiskOk('review-notes'), true); assert.strictEqual(L.slashDiskOk('Bad Name'), false);
  // 정렬: 정확히 같은 이름 -> 앞머리 -> 포함, 같은 급 안에서는 기본 명령 먼저
  assert.deepStrictEqual(L.slashFilter(items, 'clear').map((x) => x.name), ['clear', 'clear-cache']);
  assert.deepStrictEqual(L.slashFilter(items, 'c').map((x) => x.name), ['clear', 'compact', 'clear-cache']);
  assert.deepStrictEqual(L.slashFilter(items, 'omp').map((x) => x.name), ['compact']); assert.deepStrictEqual(L.slashFilter(items, 'zzz'), []);
  const base = [{ name: 'xcompact', kind: 'skill' }, { name: 'compact', kind: 'builtin' }, { name: 'compactor', kind: 'skill' }];
  assert.deepStrictEqual(L.slashFilter(base, 'compact').map((x) => x.name), ['compact', 'compactor', 'xcompact']);
  // Enter 규칙
  assert.strictEqual(L.slashEnterAction('/clear', items, true), 'send'); assert.strictEqual(L.slashEnterAction('/clear', items, false), 'send'); assert.strictEqual(L.slashEnterAction('/clear 요약', items, false), 'send');
  assert.strictEqual(L.slashEnterAction('/cle', items, true), 'fill'); assert.strictEqual(L.slashEnterAction('/', items, true), 'fill'); assert.strictEqual(L.slashEnterAction('/omp', items, true), 'fill');
  assert.strictEqual(L.slashEnterAction('/cle', items, false), 'none'); // Esc 로 닫음
  assert.strictEqual(L.slashEnterAction('/zzz', items, true), 'none'); assert.strictEqual(L.slashEnterAction('/zzz 더', items, false), 'none');
  assert.strictEqual(L.slashEnterAction('/model', items, true), 'none'); // 내장 이름은 보내지 않는다
  assert.strictEqual(L.slashEnterAction('/mod', items.filter((x) => x.name !== 'model'), true), 'none'); // 맞는 항목이 없다 -> 보내지 않는다(main 이 목록에서 model 을 뺀다)
  assert.strictEqual(L.slashEnterAction('/clear', null, false), 'wait'); assert.strictEqual(L.slashEnterAction('/c', undefined, true), 'wait');
  assert.strictEqual(L.slashEnterAction('안녕', items, false), 'send'); assert.strictEqual(L.slashEnterAction('안녕', null, false), 'send'); // 슬래시가 아니면 이 규칙 밖
  assert.strictEqual(L.slashEnterAction('/clear\n더', items, false), 'send'); // 여러 줄 슬래시 글도 이름은 첫 낱말로 본다(R8, 둘째 줄부터는 인자)
  assert.strictEqual(L.slashEnterAction('/zzz https://a.b/c\n\n그리고 정리해줘', items, false), 'none'); assert.strictEqual(L.slashEnterAction('/recall 지난번\n그 일', null, false), 'wait');
  assert.strictEqual(L.slashEnterAction('/usr/bin', items, true), 'none');
});
t('slashPaste: 여러 줄 슬래시 글은 첫 줄과 나머지를 붙여넣기 둘로 넣는다(R8)', () => {
  assert.strictEqual(L.slashPaste('/clear'), '\x1b[200~/clear\x1b[201~');
  assert.strictEqual(L.slashPaste('/design-docs https://a.b/c\n\n그리고 정리해줘'), '\x1b[200~/design-docs https://a.b/c\x1b[201~\x1b[200~\n\n그리고 정리해줘\x1b[201~');
  assert.strictEqual(L.slashPaste(null), '\x1b[200~\x1b[201~');
  const mk = (box) => { const lines = ['x', '─'.repeat(40), ...box, '─'.repeat(40), '  ? for shortcuts']; return { lines, plain: lines, cursorX: 5, cursorY: 2, rows: 40, cols: 120 }; };
  assert.deepStrictEqual(L.promptBoxSlash(mk(['❯ /review[Pasted text #1 +4 lines]']), '/review\n코드를 봐줘\n둘\n셋\n넷'), { ok: true, why: 'folded' }); // 짧은 첫 줄 + 접힌 나머지
  assert.strictEqual(L.promptBoxSlash(mk(['❯ /review[Pasted text #1 +4 lines]']), '/recall\n코드를 봐줘\n둘\n셋\n넷').ok, false); // 첫 줄이 다르면 거부
  assert.deepStrictEqual(L.promptBoxSlash(mk(['❯ /design-docs https://a.b/c', '  그리고 정리해줘']), '/design-docs https://a.b/c\n\n그리고 정리해줘'), { ok: true, why: 'prefix' });
});
t('slashPathLike: 경로로 시작하는 글은 슬래시 명령이 아니다', () => {
  const items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'deploy', desc: '', kind: 'skill' }, { name: 'daily:standup', desc: '', kind: 'command' }];
  for (const s of ['/Users/evan/Downloads/a.pdf, /Users/evan/b 를 확인해본 결과', '/tmp/x.txt 를 봐줘', '  /a/b c', '/a/b\n둘째 줄', '/Users/a/한글 파일.png 확인']) assert.strictEqual(L.slashPathLike(s, items), true, s);
  // 경로 하나만 쓴 글, 낱말 하나인 명령, 명령 이름으로 시작하는 경로, 막는 목록의 이름으로 시작하는 경로는 전처럼 둔다
  for (const s of ['/usr/bin', '/usr/bin ', '/clear', '/clear 지금', '/clear/x y', '/Clear/x y', '/deploy/x y', '/daily:standup/x y', '/model/x y', '/quit/x y', '//a b', '/ a/b c', 'a /b/c d', '/clear.x/y z', '/usr/bin\u00a0x', '/usr/bin\u3000x', '/tmp x/y', '', 5, null]) assert.strictEqual(L.slashPathLike(s, items), false, String(s));
  assert.strictEqual(L.slashPathLike('/tmp/x.txt 를 봐줘', null), false, '목록을 받지 못했으면 판정하지 않는다');
  assert.strictEqual(L.slashPathLike('/tmp/x.txt 를 봐줘', []), true); assert.strictEqual(L.slashPathLike('/a/b\n/clear', items), true);
  for (const s of ['/compact/x y', '/exit/x y', '/clear/x y', '/Exit.a/x y']) assert.strictEqual(L.slashPathLike(s, []), false, '기본 명령은 목록이 비어도 막는다: ' + s);
  // Enter 동작: 경로로 시작하는 글은 보낸다. 목록을 기다리는 동안은 기다린다
  assert.strictEqual(L.slashEnterAction('/tmp/x.txt 를 봐줘', items, false), 'send'); assert.strictEqual(L.slashEnterAction('/tmp/x.txt 를 봐줘', items, true), 'send');
  assert.strictEqual(L.slashEnterAction('/tmp/x.txt 를 봐줘', null, false), 'wait'); assert.strictEqual(L.slashEnterAction('/clear/x y', items, false), 'none');
  // main: 그림 길과 보통 길이 같은 판정을 쓴다
  const h = srcText('main.js');
  assert.ok(h.includes("const slash = L.slashPathLike(c.text, cmdItemsOf(w)) ? null : L.slashCmdOf(c.text);"));
  const rd = srcText('renderer/renderer.js');
  assert.ok(rd.includes("r === 'img-slash'") && rd.includes('Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items)'));
  for (const lang of ['ko', 'en']) assert.ok(typeof I.STR[lang]['read.input.img-slash'] === 'string');
});
t('slashCmdOf: 이름 읽기', () => {
  assert.strictEqual(L.slashCmdOf('/clear'), 'clear'); assert.strictEqual(L.slashCmdOf('/compact 요약은 짧게'), 'compact'); assert.strictEqual(L.slashCmdOf('/Model'), 'model');
  assert.strictEqual(L.slashCmdOf(' /x'), 'x'); assert.strictEqual(L.slashCmdOf('\n  /clear \n'), 'clear'); assert.strictEqual(L.slashCmdOf('//'), null); assert.strictEqual(L.slashCmdOf('/'), null);
  assert.strictEqual(L.slashCmdOf('안녕 /clear'), null); assert.strictEqual(L.slashCmdOf('hello'), null); assert.strictEqual(L.slashCmdOf('/usr/bin'), 'usr');
  assert.strictEqual(L.slashCmdOf('/daily:standup now'), 'daily:standup'); assert.strictEqual(L.slashCmdOf(5), null); assert.strictEqual(L.slashCmdOf(''), null); assert.strictEqual(L.slashCmdOf('/-x'), null);
  assert.strictEqual(L.slashCmdOf('/model\nmore'), 'model'); // 여러 줄 여부는 보내는 쪽이 따로 본다
  for (const n of ['model', 'config', 'settings', 'resume', 'permissions', 'allowed-tools', 'login', 'logout', 'mcp', 'agents', 'hooks', 'memory', 'plugin', 'status', 'help', 'doctor', 'vim', 'theme', 'terminal-setup', 'ide', 'quit', 'export', 'rewind', 'add-dir', 'bashes', 'tasks', 'output-style', 'privacy-settings', 'install-github-app', 'feedback', 'bug', 'upgrade', 'usage', 'sandbox', 'statusline', 'keybindings', 'color', 'rename', 'copy', 'stats', 'mobile', 'desktop', 'release-notes', 'remote-env', 'migrate-installer', 'plan', 'fast', 'effort', 'reset', 'new', 'context', 'cost', 'init', 'review', 'pr-comments', 'security-review', 'todos', 'skills', 'btw', 'loop', 'schedule']) assert.ok(L.SLASH_BLOCK.has(n), n);
  assert.strictEqual(L.SLASH_BLOCK.size, 61); assert.ok(!L.SLASH_BLOCK.has('clear') && !L.SLASH_BLOCK.has('compact') && !L.SLASH_BLOCK.has('exit') && L.SLASH_BLOCK.has('quit'));
  assert.strictEqual(L.slashAllowed('exit', [{ name: 'exit', kind: 'builtin' }]), true); assert.strictEqual(L.slashAllowed('exit', [{ name: 'exit', kind: 'skill' }]), false); assert.strictEqual(L.slashDiskOk('exit'), false);
});
t('질문 카드를 띄우지 못한 이유: 처음 어긋난 조건, 바뀔 때만 쌓는 이력, 질문 시각의 이유', () => {
  const on = { hasTerm: true, readOn: true, active: true, winVisible: true, locked: false, sidOk: true };
  assert.strictEqual(L.askOffReason(on), 'on');
  assert.strictEqual(L.askOffReason({ ...on, readOn: false }), 'readoff'); assert.strictEqual(L.askOffReason({ ...on, active: false }), 'on', '활성 작업 공간이 아니어도 받는다');
  assert.strictEqual(L.askOffReason({ ...on, winVisible: false }), 'hidden'); assert.strictEqual(L.askOffReason({ ...on, locked: true }), 'locked');
  assert.strictEqual(L.askOffReason({ ...on, sidOk: false }), 'nosid'); assert.strictEqual(L.askOffReason({ ...on, hasTerm: false }), 'noterm'); assert.strictEqual(L.askOffReason(null), 'noterm');
  for (const k of ['readOn', 'active', 'winVisible', 'hasTerm']) assert.strictEqual(L.askOffReason({ ...on, [k]: false }) === 'on', L.askWantOn({ ...on, [k]: false })); // 받을 수 있다는 판정은 askWantOn 과 같다
  let h = L.askHistPush([], 100, 'on'); h = L.askHistPush(h, 200, 'on'); assert.strictEqual(h.length, 1);
  h = L.askHistPush(h, 300, 'hidden'); h = L.askHistPush(h, 400, 'on'); assert.deepStrictEqual(h.map((e) => e.why), ['on', 'hidden', 'on']);
  assert.strictEqual(L.askHistPush(h, 500, 'nope'), h); assert.strictEqual(L.askHistPush(h, NaN, 'on'), h);
  let big = []; for (let i = 0; i < 80; i++) big = L.askHistPush(big, i, i % 2 ? 'on' : 'hidden'); assert.strictEqual(big.length, 30);
  assert.strictEqual(L.askWhyAt(h, null, 350), 'hidden'); assert.strictEqual(L.askWhyAt(h, null, 450), 'on'); assert.strictEqual(L.askWhyAt(h, null, 50), ''); assert.strictEqual(L.askWhyAt(h, null, NaN), '');
  assert.strictEqual(L.askWhyAt(h, { at: 5000, why: 'badpid' }, 4000), 'badpid'); assert.strictEqual(L.askWhyAt(h, { at: 90000, why: 'badpid' }, 4000), 'on'); assert.strictEqual(L.askWhyAt(h, { at: 5000, why: 'x' }, 4000), 'on');
  { // 이력 이유(why)는 함수 맨 위에서 선언한다. else 구획 안에서 선언하면 끝 줄이 늘 오류를 내고 바깥 catch 가 삼켜 이력이 쌓이지 않는다
    const ms = srcText('main.js'); const body = ms.slice(ms.indexOf('function askPollWs('), ms.indexOf('function askPoll()'));
    assert.ok(body.length > 0 && body.indexOf("let why = '';") > 0 && body.indexOf("let why = '';") < body.indexOf('if (ASK_FAKE()) {'));
    assert.strictEqual(body.split('let why').length - 1, 1); assert.ok(/askHistPush\(w\.askHist, nowMs, why\)/.test(body));
  }
  const I = require('../i18n.js'); const dict = JSON.stringify(I);
  for (const w of L.ASK_WHYS) assert.strictEqual(dict.split("read.ask.why." + w + '"').length - 1 >= 0, true);
  const src = require('fs').readFileSync(require('path').join(APP_DIR, 'i18n.js'), 'utf8');
  for (const w of L.ASK_WHYS) assert.strictEqual(src.split("'read.ask.why." + w + "'").length - 1, 2, w); // 한국어와 영어에 하나씩
});
t('플러그인 스킬 이름: 플러그인:스킬 꼴, 동기화 목록은 plugin 출처만, 설치 기록은 플러그인 폴더 아래 경로만', () => {
  assert.strictEqual(L.slashPluginName('Sample-Voice', 'sample-voice'), 'sample-voice:sample-voice');
  assert.strictEqual(L.slashPluginName('tools', 'Deploy'), 'tools:deploy');
  assert.strictEqual(L.slashPluginName('a b', 'x'), null); assert.strictEqual(L.slashPluginName('a', 'x:y'), null); assert.strictEqual(L.slashPluginName('a', '../x'), null);
  assert.strictEqual(L.slashPluginName('a'.repeat(40), 'b'.repeat(40)), null);
  assert.strictEqual(L.slashPluginName(null, 'x'), null);
  assert.ok(L.slashAllowed('tools:deploy', [{ name: 'tools:deploy', kind: 'skill' }]));
  assert.deepStrictEqual(L.slashSyncedNames(JSON.stringify({ skills: [{ name: 'sample-voice', source: 'plugin' }, { name: 'pdf', source: 'anthropic' }, { name: 'bad name', source: 'plugin' }, { name: 'sample-voice', source: 'plugin' }, null] })), ['sample-voice']);
  assert.deepStrictEqual(L.slashSyncedNames('{'), []); assert.deepStrictEqual(L.slashSyncedNames('{"skills":1}'), []);
  const rec = JSON.stringify({ plugins: { 'tools@market': [{ installPath: '/h/plugins/cache/market/tools/1.0' }], 'out@m': [{ installPath: '/etc/x' }], 'up@m': [{ installPath: '/h/plugins/../x' }], 'bad name@m': [{ installPath: '/h/plugins/cache/y' }], 'none@m': [{}] } });
  assert.deepStrictEqual(L.slashInstalledPlugins(rec, '/h/plugins'), [{ plugin: 'tools', dir: '/h/plugins/cache/market/tools/1.0' }]);
  assert.deepStrictEqual(L.slashInstalledPlugins(rec, 'plugins'), []); assert.deepStrictEqual(L.slashInstalledPlugins('x', '/h/plugins'), []);
  const src = srcText('main.js');
  const a = src.indexOf('function commandItemsReal('); const b = src.indexOf('function cmdItemsOf(');
  assert.ok(a > 0 && b > a);
  const body = src.slice(a, b);
  assert.ok(body.includes('L.slashSyncedNames(') && body.includes('L.slashInstalledPlugins(') && body.includes('L.slashPluginName('));
  assert.ok(!/readFileSync|readdirSync/.test(body)); // 일반 파일만 읽는 헬퍼와 개수 상한이 있는 폴더 읽기만 쓴다
});
t('slashEntryParse: 앞머리 읽기', () => {
  assert.deepStrictEqual(L.slashEntryParse('---\nname: Review-It\ndescription: "한 줄 설명"\n---\n본문', 'x'), { name: 'review-it', desc: '한 줄 설명' });
  assert.deepStrictEqual(L.slashEntryParse('본문만', 'my-cmd'), { name: 'my-cmd', desc: '' });
  assert.deepStrictEqual(L.slashEntryParse('---\ndescription: >\n  첫째 줄\n  둘째 줄\nother: 1\n---\n', 'f'), { name: 'f', desc: '첫째 줄 둘째 줄' });
  assert.strictEqual(L.slashEntryParse('---\nuser-invocable: false\n---\n', 'f'), null);
  assert.strictEqual(L.slashEntryParse('---\nname: bad name!\n---\n', 'f'), null); assert.strictEqual(L.slashEntryParse('x', '../x'), null);
  assert.strictEqual(L.slashEntryParse('---\ndescription: ' + 'a'.repeat(300) + '\n---\n', 'f').desc.length, 120);
  assert.ok(!/[\u0000-\u001f‮]/.test(L.slashEntryParse('---\ndescription: a‮b\u0007c\n---\n', 'f').desc));
  // L6: 사용자 명령은 파일 이름, 스킬은 폴더 이름(frontmatter name 이 같을 때만 그것)
  assert.deepStrictEqual(L.slashEntryParse('---\nname: other\ndescription: d\n---\n', 'beta', 'command'), { name: 'beta', desc: 'd' });
  assert.deepStrictEqual(L.slashEntryParse('---\nname: other\n---\n', 'alpha', 'skill'), { name: 'alpha', desc: '' });
  assert.deepStrictEqual(L.slashEntryParse('---\nname: Alpha\n---\n', 'alpha', 'skill'), { name: 'alpha', desc: '' });
  assert.deepStrictEqual(L.slashEntryParse('본문', 'alpha', 'skill'), { name: 'alpha', desc: '' });
});
t('slash 화면 판정: 명령 안내 줄이 있어도 사후 확인 통과, 확인 창 모양은 거부', () => {
  const B = '─'.repeat(40);
  const mk = (lines, cursorY, cx) => ({ lines, plain: lines.map((s) => s.replace(/Start a new session.*$|Clear conversation history.*$/, '')), cursorX: cx, cursorY, rows: lines.length, cols: 80 });
  const g1 = '  ❯ /clear      Start a new session with empty context'; const g2 = '    /compact    Clear conversation history but keep a summary in context';
  const above = mk(['앞선 출력', g1, g2, B, '❯ /clear', B, '  ? for shortcuts'], 4, 9);
  assert.strictEqual(L.promptBoxCheck(above, '/clear').ok, true);
  assert.strictEqual(L.promptBoxSlash(above, '/clear').ok, true);
  const below = mk(['앞선 출력', B, '❯ /clear', B, g1, g2], 2, 9);
  assert.strictEqual(L.promptBoxSlash(below, '/clear').ok, true); assert.strictEqual(L.promptBoxCheck(below, '/clear').ok, true);
  assert.strictEqual(L.promptBoxSlash(below, '/compact').ok, false); // 글이 다르면 거부
  // 상자 밖의 번호 선택지는 여전히 거부(안내 줄 허용은 `❯ /` 로 시작하는 줄만)
  const perm = mk(['╭' + B, '│ Bash command', '│  ls -la', '│ Do you want to proceed?', '│ ❯ 1. Yes', '│   2. No', '╰' + B], 4, 6);
  assert.strictEqual(L.promptBoxSlash(perm, '/clear').ok, false);
  const choice = mk([B, '❯ /clear', B, '❯ 1. Yes', '  2. No'], 1, 9);
  assert.strictEqual(L.promptBoxSlash(choice, '/clear').ok, false); assert.strictEqual(L.promptBoxCheck(choice, '/clear').ok, false);
  const bad = mk([B, '❯ /clear', B, '  ❯ /clear   x', '❯ 1. Yes'], 1, 9); assert.strictEqual(L.promptBoxSlash(bad, '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(null, '/clear').ok, false);
  // 지나간 대화에 남은 다른 명령 줄(`/compact` 뒤의 `❯ /compact`): 후보 목록의 자리에서 같은 이름의 고른 후보를 봤으면 넘긴다
  const g1w = '❯ /clear                    Start a new session with'; const g1x = '                            empty context; loops carry o…';
  const afterCompact = mk(['❯ /compact', '  ⎿  Compacted (ctrl+o to see full summary)', '     PreCompact [command hook 1] completed successfully', '', g1w, g1x, B, '❯ /clear', B, '  [Opus] maru | main'], 7, 9);
  assert.strictEqual(L.promptBoxSlash(afterCompact, '/clear').ok, true);
  // 같은 이름의 고른 후보를 후보 목록의 자리에서 보지 못했으면 지나간 줄인지 알 수 없다: 거부한다
  assert.strictEqual(L.promptBoxSlash(mk(['❯ /compact', '  ⎿  Compacted', '', B, '❯ /clear', B], 4, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk(['❯ /usr/bin/x', '', B, '❯ /clear', B], 3, 9), '/clear').ok, false);
  // 후보 목록과 경계선 사이나 목록 안에 빈 줄이 있어도 다른 이름의 고른 후보는 거부한다
  assert.strictEqual(L.promptBoxSlash(mk(['out', '', '  ❯ /clear-cache   x', '    /clear         y', '', B, '❯ /clear', B], 6, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk(['  ❯ /clear-cache   x', '', '    /clear         y', B, '❯ /clear', B], 4, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk(['  ❯ /clear-cache   x', '    /clear   y', '', '  ? for shortcuts', B, '❯ /clear', B], 5, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk(['  ❯ /model   x', '', B, '❯ /mod', B], 3, 8), '/mod').ok, false);
  // 같은 이름의 고른 후보가 상자 아래에 있어도 위의 지나간 줄을 넘긴다
  assert.strictEqual(L.promptBoxSlash(mk(['❯ /compact', '  ⎿  Compacted', '', B, '❯ /clear', B, '  ❯ /clear   x'], 4, 9), '/clear').ok, true);
  // 상자 위 경계선에 빈 줄 없이 붙은 묶음은 후보 목록으로 본다: 다른 이름이 골라져 있으면 거부한다(지나간 줄이 붙어 있어도 거부하는 쪽이다)
  const rAdj = L.promptBoxSlash(mk(['❯ /compact', '  ⎿  Compacted', B, '❯ /clear', B], 3, 9), '/clear'); assert.strictEqual(rAdj.ok, false); assert.strictEqual(rAdj.why, 'slash-other');
  assert.strictEqual(L.promptBoxSlash(mk(['❯ /compact', '', '❯ /clear-cache   x', B, '❯ /clear', B], 4, 9), '/clear').ok, false);
  // 상자 아래는 빈 줄로 떨어져 있어도 모두 본다
  assert.strictEqual(L.promptBoxSlash(mk([B, '❯ /clear', B, '', '  ❯ /clear-cache  x'], 1, 9), '/clear').ok, false);
  // H1: 앞머리만 친 글 + 고른 후보가 다른 명령이면 거부
  const mod = mk(['앞선 출력', '  ❯ /model      Set the AI model', '    /memory     Edit memory', B, '❯ /mod', B], 4, 6);
  assert.strictEqual(L.promptBoxCheck(mod, '/mod').ok, true); // 기존 판정은 통과시킨다
  const rm = L.promptBoxSlash(mod, '/mod'); assert.strictEqual(rm.ok, false); assert.strictEqual(rm.why, 'slash-other');
  const modBelow = mk([B, '❯ /mod', B, '  ❯ /model   Set the AI model'], 1, 6); assert.strictEqual(L.promptBoxSlash(modBelow, '/mod').ok, false);
  // 같은 이름의 후보와 ❯ 없는 다른 후보 줄은 통과
  assert.strictEqual(L.promptBoxSlash(above, '/clear').ok, true); assert.strictEqual(L.promptBoxSlash(below, '/clear').ok, true);
  assert.strictEqual(L.promptBoxSlash(above, '/clear 인수').ok, false); // 상자에 보인 글이 다르다
  // 안내 줄이 없으면 통과
  assert.strictEqual(L.promptBoxSlash(mk(['앞선 출력', B, '❯ /clear', B, '  ? for shortcuts'], 2, 9), '/clear').ok, true);
  // 번호 선택지·다른 모양의 `❯ /경로` 는 거부
  assert.strictEqual(L.promptBoxSlash(mk([B, '❯ /clear', B, '❯ 1. Yes', '  2. No'], 1, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk([B, '❯ /clear', B, '  ❯ /usr/bin/x'], 1, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk([B, '❯ /clear', B, '  ❯ /clear-cache  x'], 1, 9), '/clear').ok, false);
  assert.strictEqual(L.promptBoxSlash(mk([B, '❯ /clear', B, '  ❯ /Clear   x'], 1, 9), '/clear').ok, true); // 이름 비교는 대소문자를 가리지 않는다(보낼 이름은 slashCmdOf 가 소문자로 읽는다)
});
t('압축 표시 줄은 마지막 줄 판정을 바꾸지 않는다, 맡아 둔 글은 창을 보고 있을 때만 보낸다', () => {
  const u = '{"v":1,"at":1,"role":"user","text":"q"}\n'; const a = '{"v":1,"at":2,"role":"assistant","text":"a"}\n'; const m = '{"v":1,"at":3,"role":"mark","kind":"compact","trigger":"manual"}\n';
  assert.deepStrictEqual(L.talkLastTwo(L.talkDropMarks(u + a + m), true), L.talkLastTwo(u + a, true), '끝의 표시 줄');
  assert.deepStrictEqual(L.talkLastTwo(L.talkDropMarks(u + m + a), true), L.talkLastTwo(u + a, true), '턴 중간의 표시 줄');
  assert.strictEqual(L.talkLastUserText(L.talkDropMarks(u + m), true), L.talkLastUserText(u, true));
  assert.strictEqual(L.talkDropMarks(u + a), u + a); assert.strictEqual(L.talkDropMarks(null), ''); assert.strictEqual(L.talkDropMarks('{"role":"user","text":"\\"mark\\" 라는 글"}\n'), '{"role":"user","text":"\\"mark\\" 라는 글"}\n', '글에 mark 가 들어 있어도 지우지 않는다');
  assert.strictEqual(L.talkDropMarks('깨진 줄 "mark"\n' + m), '깨진 줄 "mark"\n');
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js');
  assert.ok(main.includes("L.talkLastTwo(L.talkDropMarks(buf.toString('utf8')), len === st.size)") && main.includes("L.talkLastUserText(L.talkDropMarks(buf.toString('utf8')), len === st.size)"));
  assert.ok(ren.includes("const seen = document.visibilityState === 'visible' && document.hasFocus();") && ren.includes('if (comp || !seen) h.endAt = null; else if (h.endAt === null) h.endAt = now;') && ren.includes('if (!seen) return;'), '창이 가려져 있으면 보내지도 포기하지도 않는다');
  assert.ok(ren.includes("if (cardTexts.length > 0) { readNoteKey = blockKey; renderReadInput(); return; }") && ren.includes("=== 'ready' ? 'readyblock' : 'holdblock';"), '붙여넣은 글 카드는 맡지 않는다');
  assert.ok(ren.includes('(document.activeElement === document.body || readInputBox.contains(document.activeElement))) readTa.focus();'), '보낸 뒤 포커스를 빼앗지 않는다');
});
t('strip: 작은 글을 40자에서 자르지 않고, 긴 글이 있으면 줄 목록으로 그린다', () => {
  const long = '가'.repeat(41);
  const b = L.surfaceParse('title: 제목\nstrip: 1 | 생성 생략 | ' + long + '\nstrip: 2 | 생성 선택 | 짧은 글');
  const g = b.parts.find((p) => p.t === 'strips'); assert.ok(g && g.items.length === 2);
  assert.strictEqual(g.items[0].sub, long, '41자 작은 글이 그대로 남는다'); assert.notStrictEqual(b.truncated, true);
  assert.strictEqual(L.surfaceParse('strip: 1 | 값 | ' + '나'.repeat(121)).parts[0].items[0].sub.length <= L.SURF_STRIP_SUB_MAX, true);
  assert.strictEqual(L.surfStripsList([{ sub: '가'.repeat(12) }]), false); assert.strictEqual(L.surfStripsList([{ sub: '가'.repeat(13) }]), true);
  assert.strictEqual(L.surfStripsList([{ sub: '맑음' }, { sub: '' }, {}]), false); assert.strictEqual(L.surfStripsList(null), false);
  assert.strictEqual(L.surfStripsList([{ sub: '짧음' }, { sub: '가'.repeat(13) }]), true, '한 칸이라도 길면 묶음 전체가 목록');
  const sv = L.surfaceParse('strip: 1 | GptDocumentDownloadService | 원본\nstat: 이름 | ' + 'v'.repeat(30)); // strip 값은 20자에서 자르지 않는다(stat 값은 그대로 20자)
  assert.strictEqual(sv.parts[0].items[0].value, 'GptDocumentDownloadService'); assert.strictEqual(sv.parts[1].items[0].value.length, 20);
  assert.strictEqual(L.surfaceParse('strip: 1 | GptDocumentController | 원본').truncated, false);
  const sl = L.surfaceParse('strip: 1 | ' + 'A'.repeat(80) + ' | 원본'); assert.strictEqual(sl.parts[0].items[0].value, 'A'.repeat(L.SURF_STRIP_VALUE_MAX - 1) + '…'); assert.strictEqual(sl.truncated, false); // 한도를 넘으면 … 를 붙여 자른다
  assert.deepStrictEqual(sl.parts.slice(1), [{ t: 'text', text: 'strip: 1 | ' + 'A'.repeat(80) + ' | 원본' }]); // 잘린 값의 원문은 바로 뒤 글 부품에 남는다
  assert.strictEqual(L.surfaceParse('strip: 1 | ' + 'A'.repeat(60) + ' | 원본').parts[0].items[0].value, 'A'.repeat(60), '한도와 같은 길이는 자르지 않는다');
  assert.strictEqual(L.surfaceParse('strip: 1 | ' + 'A'.repeat(60) + ' | 원본').truncated, false);
  assert.strictEqual(L.surfaceParse('strip: 1 | ' + 'A'.repeat(61) + ' | 원본').parts[0].items[0].value, 'A'.repeat(59) + '…', '한도+1 은 … 까지 60자');
  assert.strictEqual(L.surfaceParse('strip: 1 | ' + '가'.repeat(60) + ' | 원본').truncated, false); assert.strictEqual(L.surfaceParse('strip: 1 | ' + '가'.repeat(61) + ' | 원본').parts[0].items[0].value, '가'.repeat(59) + '…');
  assert.strictEqual(L.SURF_STRIP_LIST_VALUE, 20);
  assert.strictEqual(L.surfStripsList([{ value: 'v'.repeat(20), sub: '' }]), false); assert.strictEqual(L.surfStripsList([{ value: 'v'.repeat(21), sub: '' }]), true, '값이 긴 칸이 있으면 줄 목록');
  const ren = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(ren.includes("if (p.t === 'strips' && Lib.surfStripsList(items)) {") && ren.includes("el('div', 'read-surf-cl read-surf-sl' + (anyIc ? '' : ' noic'))"));
  assert.ok(css.includes('.read-surf-sl{display:grid;grid-template-columns:20px fit-content(6em) fit-content(24em) minmax(10em,1fr);') && css.includes('.read-surf-sl .read-surf-cli{display:contents}') && css.includes('.read-surf-sl-h{font-size:12px;color:var(--mute);overflow-wrap:anywhere}'));
});
t('보낸 직후 스크롤: 위를 읽고 있었어도 맨 아래로 가고, 휠로 올리면 풀린다(원문 검사)', () => {
  const ren = srcText('renderer/renderer.js');
  assert.ok(ren.includes('const force = readForceBottom || readTail || Date.now() < readSentUntil;') && ren.includes('readBody.scrollTop = near || force ? readBody.scrollHeight : top;'));
  assert.ok(ren.includes('function readSentScroll(id) { if (id !== activeId || id !== readCurId) return; readSentUntil = Date.now() + 8000;'), '보낸 작업 공간을 보고 있을 때만');
  assert.ok(ren.includes("readBody.addEventListener('wheel', (e) => { if (e.deltaY < 0) readSentUntil = 0; }, { passive: true });"));
  assert.strictEqual(ren.split('readSentScroll(id);').length - 1, 4, '입력창 보내기, 맡아 둔 글 보내기, 맡아 둔 명령 보내기, 대기열의 글 지금 보내기(R49) 네 곳');
});
t('슬래시 목록: 글 중간의 /낱말 조각 찾기·채우기(순수)', () => {
  assert.deepStrictEqual(L.slashTokenAt('/com', 4), { start: 0, end: 4, q: 'com', whole: true });
  assert.deepStrictEqual(L.slashTokenAt('/', 1), { start: 0, end: 1, q: '', whole: true });
  const v = '문서를 써 줘.\n/Notion-api';
  assert.deepStrictEqual(L.slashTokenAt(v, v.length), { start: 9, end: v.length, q: 'notion-api', whole: false }, '줄바꿈 뒤의 조각');
  assert.deepStrictEqual(L.slashTokenAt('이건 /rec 로 찾아', 7), { start: 3, end: 7, q: 'rec', whole: false }, '커서 뒤가 공백이면 조각');
  assert.strictEqual(L.slashTokenAt('이건 /rec 로 찾아', 6), null, '낱말 가운데의 커서는 조각이 아니다');
  assert.strictEqual(L.slashTokenAt('a/b', 3), null, '낱말 중간의 / 는 아니다');
  assert.strictEqual(L.slashTokenAt('파일 /etc/hosts', 13), null, '경로는 아니다');
  assert.strictEqual(L.slashTokenAt('글 /한글', 5), null); assert.strictEqual(L.slashTokenAt('글', 0), null); assert.strictEqual(L.slashTokenAt(null, 1), null); assert.strictEqual(L.slashTokenAt('/a', 9), null);
  const tok = L.slashTokenAt(v, v.length);
  assert.deepStrictEqual(L.slashTokenFill(v, tok, 'notion-api-spec'), { value: '문서를 써 줘.\n/notion-api-spec ', caret: 26 });
  const t2 = L.slashTokenAt('이건 /rec 로 찾아', 7);
  assert.deepStrictEqual(L.slashTokenFill('이건 /rec 로 찾아', t2, 'recall'), { value: '이건 /recall 로 찾아', caret: 10 }, '뒤에 공백이 있으면 더 넣지 않는다');
  assert.strictEqual(L.slashTokenFill(v, tok, 'Bad Name'), null); assert.strictEqual(L.slashTokenFill('abc', { start: 0, end: 2 }, 'x'), null); assert.strictEqual(L.slashTokenFill(v, null, 'x'), null);
  const ren = srcText('renderer/renderer.js');
  assert.ok(ren.includes("readCmdTok && !readCmdTok.whole ? items.filter((x) => x && x.kind !== 'builtin')"), '글 중간에서는 기본 명령을 목록에 넣지 않는다');
  assert.ok(ren.includes('Lib.slashTokenFill(readTa.value, readCmdTok, name)') && ren.includes('!readCmdShown.some((y) => y.name === readCmdTok.q)'), '조각만 바꾸고, 이름을 끝까지 썼으면 Enter 를 가로채지 않는다');
});
t('슬래시 연결: 쓰기 전 거부·기존 경로 보존·발신 창 확인', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const i0 = main.indexOf("ipcMain.handle('read:send'"); const h = main.slice(i0, main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기', i0));
  const iBlock = h.indexOf('L.slashAllowed(slash, cmdItemsOf(w))'); const iWrite = h.indexOf('readSendChecked(w');
  assert.ok(iBlock > 0 && iWrite > iBlock && h.indexOf("reason: 'slash-term'") > 0 && h.indexOf("reason: 'slash-term'") < h.indexOf("TUI.write(w, ") && !h.includes('L.SLASH_BLOCK'));
  assert.ok(h.indexOf('cmdItemsOf(w)') < h.indexOf('if (SMOKE || FAKE_READ_SEND) return { ok: true };')); // 허용 목록 판정이 가짜 성공보다 앞이다
  const rsc = main.slice(main.indexOf('async function readSendChecked'), main.indexOf('// ---- 입력창의 명령 목록'));
  assert.ok(!rsc.includes("'slash-term'") && (rsc.match(/'slash-nosession'/g) || []).length === 1 && (rsc.match(/reason: reasonBase/g) || []).length === 3 && rsc.includes("const reasonBase = plain ? 'nosession' : 'slash-nosession';") && rsc.includes('plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok') && !rsc.includes('L.promptBoxCheck(await readSnapOf(w), text)'));
  assert.ok(main.includes("cmdItemsOf(w) { // 작업 공간의 명령 목록") && main.includes("return { items: cmdItemsOf(w) };"));
  assert.ok(!h.includes("c.text.includes('\\n')) return { ok: false, reason: 'invalid' }")); // 여러 줄 슬래시 글도 보낸다(R8)
  assert.ok(rsc.includes("const paste = plain ? '\\x1b[200~' + text + '\\x1b[201~' : L.slashPaste(text);")); // 슬래시 명령은 첫 줄을 따로 넣는다
  const rss = main.slice(main.indexOf('async function readSendStopped')); assert.ok(rss.includes("const paste = slash ? L.slashPaste(text) : '\\x1b[200~' + text + '\\x1b[201~';"));
  // 슬래시가 아닌 글의 경로: 기존 줄들이 그대로 있고 순서도 같다
  const tail = h.slice(h.indexOf('  if (SMOKE || FAKE_READ_SEND) return { ok: true };\n  if (w.id !== S.activeId'));
  assert.ok(tail.startsWith('  if (SMOKE || FAKE_READ_SEND) return { ok: true };\n  if (w.id !== S.activeId || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: \'invalid\' };\n  const now = Date.now();\n  const can = L.readCanSend(readCtxOf(w, now));'));
  assert.ok(tail.includes("return readSendFirst(w, c.text);") && tail.includes("const data = '\\x1b[200~' + c.text + '\\x1b[201~\\r';"));
  assert.ok(h.includes('if (Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg);')); // 이미지 길 입구는 그대로
  assert.ok(main.includes("ipcMain.handle('read:commands'") && main.slice(main.indexOf("ipcMain.handle('read:commands'")).startsWith("ipcMain.handle('read:commands', (e, id) => {\n  const w = SYS.wsFrom(e, id);"));
  const cm = main.slice(main.indexOf('function readDirLimited'), main.indexOf("ipcMain.handle('read:commands'"));
  assert.ok(cm.includes('isSymbolicLink()') && cm.includes('lstatSync') && cm.includes('CMD_FILE_BYTES') && cm.includes('!L.slashDiskOk(e.name)') && cm.includes('CMD_DIR_SCAN') && !cm.includes('realpath') && !/[^l]statSync\(/.test(cm));
  assert.ok(cm.includes('fs.opendirSync(p)') && cm.includes('dir.closeSync()') && !cm.includes('readdirSync') && cm.includes("d.name, 'skill')") && cm.includes("d.name.slice(0, -3), 'command')"));
  assert.ok(h.includes("if (Array.isArray(arg.tokens) && arg.tokens.length > 0 && L.slashCmdOf(arg.text) && !L.slashPathLike(arg.text, cmdItemsOf(w))) return { ok: false, reason: 'img-slash' };"));
  assert.ok(pre.includes("'read:commands'"));
  // readSendFirst·readCanSend 계열은 고치지 않는다: 새 함수가 따로 있다
  assert.ok(main.includes('async function readSendChecked(w, text, gate, opts)') && main.includes('plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok'));
  // 표지: 상태 파일을 지우는 곳에서 지우고 24시간 정리에 든다
  assert.ok(main.includes("replace(/\\.json$/, '.sess')") && main.includes("name.endsWith('.sess')") && main.includes('const sl = ST.sessLive(w);') && main.includes('L.sessCtx(cx, sl,'));
  assert.ok(main.includes("sess: w.id === S.activeId && w.term ? ST.sessView(w, now) : null"));
});
t('slash 연결: 표지 없는 문맥은 readCtxBase 그대로', () => {
  const main = srcText('main.js');
  assert.ok(main.includes('return sl ? L.sessCtx(cx, sl, { startAt: w.ptyStartAt, sessInN: w.sessInN, now }) : cx;'));
});
t('명령 목록 읽기: 임시 폴더의 스킬·명령·링크·나쁜 이름', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'cmds-')); const cl = path.join(root, '.claude');
  fs.mkdirSync(path.join(cl, 'skills', 'alpha'), { recursive: true }); fs.writeFileSync(path.join(cl, 'skills', 'alpha', 'SKILL.md'), '---\nname: alpha\ndescription: Alpha skill\n---\n');
  fs.mkdirSync(path.join(cl, 'commands'), { recursive: true }); fs.writeFileSync(path.join(cl, 'commands', 'beta.md'), 'no front matter');
  // 이 시험은 main 의 읽기 규칙을 따라 lib 의 해석만 확인한다(main 은 electron 이라 불러오지 않는다)
  const r = L.slashEntryParse(fs.readFileSync(path.join(cl, 'skills', 'alpha', 'SKILL.md'), 'utf8'), 'alpha'); assert.deepStrictEqual(r, { name: 'alpha', desc: 'Alpha skill' });
  assert.deepStrictEqual(L.slashEntryParse(fs.readFileSync(path.join(cl, 'commands', 'beta.md'), 'utf8'), 'beta'), { name: 'beta', desc: '' });
});

t('enterLineBreakVerdict: 갈래·경계값 400·500', () => {
  const base = { now: 10000, enterAt: 9900, enterPlain: true, enterRepeat: false, fillHeld: false, fillAt: 0 };
  const v = (o) => L.enterLineBreakVerdict({ ...base, ...o });
  assert.strictEqual(v({}), 'send');
  assert.strictEqual(v({ enterAt: 9600 }), 'send'); // 정확히 400ms
  assert.strictEqual(v({ enterAt: 9599 }), 'newline'); // 400ms 초과
  assert.strictEqual(v({ enterAt: NaN }), 'newline'); assert.strictEqual(v({ enterAt: undefined }), 'newline'); assert.strictEqual(v({ enterAt: Infinity }), 'newline');
  assert.strictEqual(v({ enterPlain: false }), 'newline');
  assert.strictEqual(v({ enterPlain: false, enterRepeat: true }), 'newline'); // 보통 Enter 가 아니면 반복·채움보다 먼저 줄바꿈
  assert.strictEqual(v({ enterRepeat: true }), 'block');
  assert.strictEqual(v({ fillHeld: true }), 'block');
  assert.strictEqual(v({ fillAt: 9501 }), 'block'); // 499ms
  assert.strictEqual(v({ fillAt: 9500 }), 'send'); // 정확히 500ms
  assert.strictEqual(v({ enterAt: 9599, enterRepeat: true }), 'newline');
  assert.strictEqual(L.enterLineBreakVerdict(null), 'newline');
});
t('imgHeaderPixels: PNG 는 IHDR, JPEG 는 SOF 에서 가로×세로를 읽고 모르는 형식은 null', () => {
  const png = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(png); png.writeUInt32BE(50000, 16); png.writeUInt32BE(50000, 20);
  assert.strictEqual(L.imgHeaderPixels(png), 2500000000);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, 0x01, 0x00, 0x02, 0x00, 3]), Buffer.alloc(20)]);
  assert.strictEqual(L.imgHeaderPixels(jpg), 256 * 512);
  assert.strictEqual(L.imgHeaderPixels(Buffer.from('hello world hello world hello')), null);
  assert.strictEqual(L.imgHeaderPixels(null), null);
  assert.strictEqual(L.imgHeaderPixels(png.subarray(0, 20)), null);
  assert.ok(/imgHeaderPixels\(buf0\)[\s\S]{0,400}createFromBuffer\(buf0\)/.test(srcText('main.js')), '풀기 전에 머리로 먼저 거른다');
});
t('readStoreStart: 앱을 켤 때는 폭만 잇고 읽기 화면 켜짐·터미널 접힘으로 시작한다', () => {
  const s = L.readStoreStart(L.readParseStore(JSON.stringify({ a: { on: false, w: 500, rail: false }, b: { on: true, w: 300, rail: false } })));
  assert.deepStrictEqual(s.a, { on: true, w: 500, rail: true });
  assert.deepStrictEqual(s.b, { on: true, w: 300, rail: true });
  assert.deepStrictEqual(L.readStoreStart(null), {});
  assert.ok(srcText('renderer/renderer.js').includes('Lib.readStoreStart(Lib.readParseStore('));
});
t('ctxSizeLabel: 백만 이상은 M 으로 쓴다', () => { assert.strictEqual(L.ctxSizeLabel(1000000), '1M'); assert.strictEqual(L.ctxSizeLabel(2000000), '2M'); assert.strictEqual(L.ctxSizeLabel(1500000), '1.5M'); assert.strictEqual(L.ctxSizeLabel(200000), '200K'); });
t('pasteIsImage: 이미지만·이미지+html·이미지+plain·이미지+plain+html·글만·빈 목록', () => {
  const f = { kind: 'file', type: 'image/png' }; const s = (type) => ({ kind: 'string', type });
  assert.strictEqual(L.pasteIsImage([f]), true);
  assert.strictEqual(L.pasteIsImage([s('text/html'), f]), true);
  assert.strictEqual(L.pasteIsImage([s('text/plain'), f]), true); // 파일 관리자에서 복사한 이미지 파일
  assert.strictEqual(L.pasteIsImage([s('text/plain'), s('text/html'), f]), false);
  assert.strictEqual(L.pasteIsImage([s('text/plain'), s('text/rtf'), f]), false);
  assert.strictEqual(L.pasteIsImage([s('text/plain'), s('text/html')]), false);
  assert.strictEqual(L.pasteIsImage([s('text/plain')]), false);
  assert.strictEqual(L.pasteIsImage([]), false); assert.strictEqual(L.pasteIsImage(null), false);
  assert.strictEqual(L.pasteIsImage([{ kind: 'file', type: 'application/pdf' }]), false);
});
t('입력창: Enter 줄바꿈 잡기(beforeinput)와 이미지 붙이기 바이트 길의 소스 검사', () => {
  const ren = srcText('renderer/renderer.js');
  const main = srcText('main.js');
  const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const kd = ren.indexOf("readTa.addEventListener('keydown'"); const kb = ren.slice(kd, ren.indexOf("readTa.addEventListener('beforeinput'"));
  assert.ok(kd > 0 && kb.length > 0 && !kb.includes('readComposeEnd')); // keydown 의 돌려보내기 조건에서 50ms 조건이 빠졌다
  assert.ok(ren.includes("readTa.addEventListener('beforeinput'") && ren.includes('Lib.enterLineBreakVerdict(') && ren.includes("'insertLineBreak'") && ren.includes("'insertParagraph'") && ren.includes('e.cancelable'));
  assert.ok(ren.includes('Date.now() - readComposeEnd < 50')); // 명령 목록 키 처리기의 조건은 그대로다
  assert.ok(ren.includes('Lib.pasteIsImage(') && !ren.includes('createObjectURL') && !ren.includes('readBlobOk') && !ren.includes('readAttFree'));
  assert.ok(ren.includes('window.maru.readPasteBytes(') && ren.includes("res.reason === 'noimage'") && ren.includes('data:image\\/png;base64'));
  const pb = main.slice(main.indexOf("ipcMain.handle('read:paste-bytes'"), main.indexOf('const FAKE_THUMB'));
  assert.ok(pb.includes('nativeImage.createFromBuffer(') && pb.includes('isEmpty()') && pb.includes('PASTE_MAX_BYTES') && pb.includes("reason: 'busy'") && pb.includes("reason: 'full'") && pb.includes('PASTE_PER_WS') && pb.includes('if (FAKE_IMG)') && pb.includes('pasteImageSave(w, img)'));
  assert.ok(!/writeFileSync\([^)]*bytes/.test(pb) && !pb.includes('writeFileSync'));
  const sv = main.slice(main.indexOf('function pasteImageSave('), main.indexOf("ipcMain.handle('read:paste-drop'"));
  assert.ok(sv.includes('img.toPNG()') && sv.includes('writeFileSync(file, buf,') && sv.includes("flag: 'wx'") && sv.includes('mode: 0o600') && sv.includes('resize({ height: 144 })') && sv.includes('400000') && sv.includes('PASTE_PIXELS_MAX'));
  assert.ok(pre.includes('readPasteBytes') && pre.includes("ipcRenderer.invoke('read:paste-bytes'") && pre.includes('instanceof Uint8Array'));
  const meta = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8').match(/Content-Security-Policy"[^>]*/)[0];
  assert.ok(/img-src 'self' data:/.test(meta) && !meta.includes('blob:')); // CSP 는 그대로다
  assert.ok(css.includes('.read-att-th img') && css.includes('height:72px') && css.includes('max-width:128px'));
  assert.ok(main.includes("'readatt'") && ren.includes("m === 'readatt'"));
});
t('promptGhost: 터미널 입력 상자의 흐린 추천 글만 돌려준다', () => {
  const B = '─'.repeat(40);
  const NB = ' ';
  // 입력줄: lines 에는 글이 있고 plain 에서는 그 자리가 비어 있다(전부 흐린 글자)
  const snap = (text, extra) => {
    const l = '❯' + NB + text;
    return { lines: ['앞선 출력', '', B, l, B, '  ? for shortcuts'], plain: ['앞선 출력', '', B, '❯', B, '  ? for shortcuts'], cursorX: 2, cursorY: 3, rows: 6, cols: 80, ...extra };
  };
  assert.strictEqual(L.promptGhost(snap('다음 단계로 넘어가 줘')), '다음 단계로 넘어가 줘');
  assert.strictEqual(L.promptGhost(snap('run the tests')), 'run the tests');
  assert.strictEqual(L.promptGhost(snap('x'.repeat(200))), 'x'.repeat(200));
  assert.strictEqual(L.promptGhost(snap('x'.repeat(201))), ''); // 200자 초과
  // 상자가 비어 있지 않다(plain 에 글이 있다) / 흐리지 않은 글이 섞였다
  assert.strictEqual(L.promptGhost(snap('쓰던 글', { plain: ['앞선 출력', '', B, '❯ 쓰던 글', B, ''] })), '');
  assert.strictEqual(L.promptGhost(snap('abc', { plain: ['앞선 출력', '', B, '❯ a', B, ''] })), '');
  // 안내 글은 추천이 아니다
  for (const g of ['Try "fix the failing test"', 'Press up to edit queued messages', '/clear', '!ls', '#x']) assert.strictEqual(L.promptGhost(snap(g)), '', g);
  // 제어 문자는 지운다
  assert.strictEqual(L.promptGhost(snap('다음\x07 단계\x1b[31m')), '다음 단계[31m'); // ESC 는 지워지고 남은 글자는 그냥 글이다
  assert.strictEqual(L.promptGhost(snap('\x07\x07')), '');
  // 상자가 없는 화면(선택 창)
  assert.strictEqual(L.promptGhost({ lines: ['Do you trust the files in this folder?', '', '❯ 1. Yes, proceed', '  2. No, exit'], plain: ['Do you trust the files in this folder?', '', '❯ 1. Yes, proceed', '  2. No, exit'], cursorX: 2, cursorY: 2, rows: 4, cols: 80 }), '');
  // 커서가 입력줄 표시 줄에 없다
  assert.strictEqual(L.promptGhost(snap('abc', { cursorY: 5 })), '');
  // 표시만 있고 글이 없다
  assert.strictEqual(L.promptGhost(snap('')), '');
  // 틀린 입력
  for (const v of [null, undefined, 5, 'x', [], {}, { lines: 1 }, { lines: [], plain: [] }]) assert.strictEqual(L.promptGhost(v), '');
  assert.doesNotThrow(() => L.promptGhost({ get lines() { throw new Error('x'); } }));
});
t('추천 글 채우기: renderer 소스 검사(pty 에 쓰지 않는다)', () => {
  const ren = srcText('renderer/renderer.js');
  const main = srcText('main.js');
  const a = ren.indexOf('function readGhostFill('); const fill = ren.slice(a, ren.indexOf('// ---- 첨부한 이미지'));
  assert.ok(a > 0 && fill.includes('Lib.readCleanSend(') && !/ptyWrite|readSend\b|readSendNow|window\.maru\./.test(fill));
  const g = ren.slice(ren.indexOf('function readGhostWant('), a);
  assert.ok(g.includes('Lib.promptGhost(') && g.includes('termSnapNow(') && !/ptyWrite|readSend\b|readSendNow|window\.maru\./.test(g));
  const k = ren.indexOf("e.key === 'Tab' || e.key === 'ArrowRight'"); const kb = ren.slice(k, k + 700);
  assert.ok(k > 0 && kb.includes('readGhostFill()') && kb.includes('e.preventDefault()') && !/ptyWrite|readSend/.test(kb));
  assert.ok(ren.includes('readTa.placeholder') && ren.includes("'aria-description'") && !/aria-live/.test(g));
  assert.ok(!/innerHTML[^\n]*readGhost/.test(ren));
  assert.ok(main.includes("'readghost'") && ren.includes("m === 'readghost'"));
});

// ---- 배색 검사 공용 도구: CSS 를 규칙 목록으로 읽는다(@media·@keyframes 안쪽도 펼친다) ----
const paletteRead = (f) => (f === 'renderer.js' ? srcText('renderer/renderer.js') : fs.readFileSync(path.join(APP_DIR, 'renderer', f), 'utf8'));
const paletteCss = () => paletteRead('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
function paletteRules(src) {
  const out = [];
  (function walk(s, parent) {
    let i = 0;
    while (i < s.length) {
      const o = s.indexOf('{', i); if (o < 0) break;
      const head = s.slice(i, o).trim(); let d = 1; let j = o + 1;
      while (j < s.length && d > 0) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
      const body = s.slice(o + 1, j - 1);
      if (head.startsWith('@') && body.includes('{')) walk(body, head); else out.push({ sel: head, body, parent });
      i = j;
    }
  })(src, '');
  return out;
}
const COLOR_NAMES = ['white', 'black', 'orange', 'red', 'green', 'blue', 'yellow', 'gray', 'grey', 'purple', 'pink', 'brown', 'cyan', 'magenta', 'gold', 'silver', 'navy', 'teal', 'lime', 'maroon', 'olive', 'aqua', 'fuchsia', 'coral', 'salmon', 'crimson', 'tomato', 'violet', 'indigo', 'beige', 'khaki', 'orchid', 'plum', 'tan', 'ivory'];
// 예외는 "파일 + 선택자(또는 위치) + 값" 한 벌 단위로만 적는다. 값만으로 파일 전체를 허용하지 않는다. 지금은 비어 있다.
const colorExceptions = [];
const colorOk = (file, where, value) => colorExceptions.some((e) => e.file === file && e.where === where && e.value === value);
t('배색: style.css 의 :root 는 파일 맨 앞(첫 일반 규칙보다 앞)에만 있고, 그 밖의 규칙에는 직접 쓴 #색·rgb(·hsl( 이 없다', () => {
  const rules = paletteRules(paletteCss());
  const isRoot = (s) => s === ':root' || s === ':root[data-theme="light"]';
  const firstNon = rules.findIndex((r) => !isRoot(r.sel) && !r.sel.startsWith('@font-face'));
  assert.ok(firstNon > 0);
  assert.ok(rules.slice(0, firstNon).every((r) => isRoot(r.sel) || r.sel.startsWith('@font-face')));
  assert.ok(rules.filter((r, i) => i >= firstNon && /:root/.test(r.sel)).length === 0, ':root 는 맨 앞에만 둔다');
  assert.deepStrictEqual(rules.filter((r) => isRoot(r.sel)).map((r) => r.sel), [':root', ':root[data-theme="light"]'], '색 블록은 블랙(:root)과 화이트 둘뿐');
  const hits = [];
  for (const r of rules) {
    if (isRoot(r.sel) || r.sel.startsWith('@font-face')) continue;
    for (const m of r.body.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)) if (!colorOk('style.css', r.sel, m[0])) hits.push(r.sel + ' ' + m[0]);
  }
  assert.deepStrictEqual(hits, [], '직접 쓴 색: ' + hits.join(' / '));
});
t('배색: style.css 는 이름 색(white·black·orange·red 등)을 색 속성 값으로 쓰지 않는다', () => {
  const hits = [];
  for (const r of paletteRules(paletteCss())) {
    for (const m of r.body.matchAll(/(?:^|;)\s*(color|background(?:-color|-image)?|border(?:-(?:top|bottom|left|right))?(?:-color)?|fill|stroke|outline(?:-color)?|box-shadow|text-shadow|caret-color|accent-color|stop-color|scrollbar-color)\s*:\s*([^;]*)/g)) {
      const val = m[2].replace(/var\([^)]*\)/g, '');
      for (const w of val.match(/[a-zA-Z-]+/g) || []) if (COLOR_NAMES.includes(w.toLowerCase()) && !colorOk('style.css', r.sel, w)) hits.push(r.sel + ' ' + m[1] + ':' + w);
    }
  }
  assert.deepStrictEqual(hits, [], '이름 색: ' + hits.join(' / '));
});
t('배색: index.html·renderer.js·memview.js 에 직접 쓴 #색(3·4·6·8자리)·rgb(·hsl(·이름 색이 없다', () => {
  const hits = [];
  const html = paletteRead('index.html');
  for (const m of html.matchAll(/(^|[^\w&#])#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)) if (!colorOk('index.html', m[0].trim(), m[0].trim())) hits.push('index.html ' + m[0].trim());
  for (const m of html.matchAll(/\b(fill|stroke|color|stop-color|bgcolor)="([a-zA-Z]+)"/g)) if (COLOR_NAMES.includes(m[2].toLowerCase()) && !colorOk('index.html', m[0], m[2])) hits.push('index.html ' + m[0]);
  for (const f of ['renderer.js', 'memview.js', 'dogsprites.js']) {
    const src = paletteRead(f).split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/\s.*$/, '')).join('\n');
    for (const m of src.matchAll(/(['"`])((?:(?!\1)[^\n\\]|\\.)*)\1/g)) {
      for (const c of m[2].matchAll(/(^|[^\w&])#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)) if (!colorOk(f, m[2], c[0].trim())) hits.push(f + ' ' + m[2].slice(0, 60));
    }
    for (const m of src.matchAll(/\.style\.(?:color|background\w*|borderColor|fill|stroke)\s*=\s*['"]([a-zA-Z]+)['"]/g)) if (COLOR_NAMES.includes(m[1].toLowerCase())) hits.push(f + ' ' + m[0]);
    for (const m of src.matchAll(/setAttribute\(\s*['"](?:fill|stroke|color)['"]\s*,\s*['"]([a-zA-Z]+)['"]/g)) if (COLOR_NAMES.includes(m[1].toLowerCase())) hits.push(f + ' ' + m[0]);
  }
  assert.deepStrictEqual(hits, [], '직접 쓴 색: ' + hits.join(' / '));
});
t('dogBreed: 같은 id 는 같은 종류, 메인은 골든, 잘못된 id 는 푸들', () => {
  const id = '0123456789abcdef';
  assert.strictEqual(L.dogBreed({ id }), L.dogBreed({ id }));
  assert.ok(L.DOG_HASH.includes(L.dogBreed({ id })));
  assert.strictEqual(L.dogBreed({ id, sub: true }), 'golden');
  assert.strictEqual(L.dogBreed({ id: 'xyz' }), 'poodle');
  assert.strictEqual(L.dogBreed({}), 'poodle');
  assert.strictEqual(L.dogBreed(null), 'poodle');
  assert.strictEqual(L.dogBreed({ id: '00000000' + '00000001' }), 'maltese');
  assert.deepStrictEqual(L.DOG_HASH, ['poodle', 'maltese', 'corgi', 'beagle']); // id 계산은 예전 넷 그대로(이미 있는 작업 공간의 강아지가 바뀌지 않는다)
  for (let i = 0; i < 4; i++) assert.strictEqual(L.dogBreed({ id: '00000000' + '0000000' + i }), L.DOG_HASH[i]);
});
t('고른 강아지: breed 가 있으면 그것(마루 작업 공간도, 고르지 않았으면 골든), 모르는 값은 id 계산, 저장·복원을 거쳐도 남는다', () => {
  const id = '0000000000000000';
  assert.strictEqual(L.dogBreed({ id, breed: 'beagle' }), 'beagle');
  assert.strictEqual(L.dogBreed({ id, breed: 'beagle', sub: true }), 'beagle'); assert.strictEqual(L.dogBreed({ id, sub: true }), 'golden'); assert.strictEqual(L.dogBreed({ id, breed: 'husky', sub: true }), 'golden');
  assert.strictEqual(L.breedCounts([{ id, sub: true }, { id, sub: true, breed: 'poodle' }]).poodle, 1); // 고른 마루 작업 공간은 「쓰는 중」에 센다
  assert.strictEqual(L.dogBreed({ id, breed: 'golden' }), 'golden'); // 리트리버(골든)도 고를 수 있다
  assert.strictEqual(L.dogBreed({ id, breed: 'husky' }), 'poodle');
  assert.ok(L.validBreed('golden') && !L.validBreed(null) && L.validBreed('corgi') && !L.validBreed('husky'));
  assert.strictEqual(L.DOG_SUB[L.DOG_SUB.length - 1], 'golden'); // 미리 고르기에서 동점이면 맨 뒤
  const keep = L.workspacesToSave([{ id, cwd: '/tmp/a', title: 'a', breed: 'corgi' }, { id: '0000000000000001', cwd: '/tmp/b', title: 'b', breed: 'husky' }], id);
  assert.strictEqual(keep.list[0].breed, 'corgi'); assert.ok(!('breed' in keep.list[1]));
  const n = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, 0)), { exists: () => true });
  assert.strictEqual(n.list[0].breed, 'corgi'); assert.ok(!('breed' in n.list[1]));
  const bad = L.normalizeWorkspaces({ workspaces: [{ cwd: '/tmp/a', title: 'a', breed: '<x>' }] }, { exists: () => true });
  assert.ok(!('breed' in bad.list[0]));
});
t('freeBreed·breedCounts: 고르지 않은 메인은 골든으로 세어 가장 적게 쓰인 종류(같으면 앞의 것, 골든은 맨 뒤)', () => {
  assert.strictEqual(L.freeBreed([]), 'poodle');
  assert.strictEqual(L.freeBreed(null), 'poodle');
  const list = [{ id: 'a', breed: 'poodle' }, { id: 'b', breed: 'maltese' }, { id: 'c', breed: 'poodle', sub: true }, { id: 'd', sub: true }];
  assert.deepStrictEqual(L.breedCounts(list), { poodle: 2, maltese: 1, corgi: 0, beagle: 0, golden: 1 });
  assert.strictEqual(L.freeBreed(list), 'corgi');
  assert.strictEqual(L.freeBreed([{ breed: 'poodle' }, { breed: 'maltese' }, { breed: 'corgi' }, { breed: 'beagle' }, { breed: 'poodle' }]), 'golden');
  assert.strictEqual(L.freeBreed([{ breed: 'poodle' }, { breed: 'maltese' }, { breed: 'corgi' }, { breed: 'beagle' }, { id: 'm', sub: true }]), 'poodle'); // 메인이 골든을 쓰는 중
});
t('새 채팅 창(newws): preload·IPC 가 이어져 있고 경로를 보내지 않으며, 띠·메뉴(⌘T)·트레이가 같은 창을 연다(원문 검사)', () => {
  const pre = srcText('preload.js'); const sys = srcText('main/system.js'); const ws = srcText('main/workspaces.js'); const rd = srcText('renderer/renderer-side.js') + srcText('renderer/renderer-newws.js');
  for (const ch of ['ws:new-pick', 'ws:new-default', 'ws:new-create', 'ws:breed']) { assert.ok(pre.includes("'" + ch + "'"), 'preload ' + ch); assert.ok(sys.includes("ipcMain.handle('" + ch + "'"), 'main ' + ch); }
  assert.ok(/newWsCreate: \(o\) => ipcRenderer\.invoke\('ws:new-create', \{ token: [^\n]*title: [^\n]*breed: [^\n]*\}\)/.test(pre) && !/newWsCreate[^\n]*cwd/.test(pre), '만들기는 표·이름·강아지만');
  assert.ok(/newWsDefault: \(\) => ipcRenderer\.invoke\('ws:new-default'\)/.test(pre), '기본 폴더는 인자 없이 부른다');
  assert.ok(rd.includes('window.maru.newWsDefault()'), '렌더러가 기본값을 받는다');
  assert.ok(/ipcMain\.handle\('ws:new-default', \(e\) => \(fromMain\(e\)/.test(sys) && !/ws:new-default', \(e, /.test(sys), 'main 은 인자를 받지 않는다');
  assert.ok(/function newWorkspaceFlow\(\) \{ showWindow\(\); sendToRenderer\('ui:open-new-ws'\)/.test(ws), '메뉴·트레이는 창을 연다');
  assert.ok(/L\.validBreed\(breed\)/.test(sys) && /!L\.validBreed\(o\.breed\)/.test(ws), 'main 이 강아지를 다시 검증');
  assert.ok(/function newWs\(\) \{ openNewWs\(\); \}/.test(rd) && /onOpenNewWs\(/.test(rd), '띠 단추·메뉴가 같은 창');
  const html = srcText('renderer/index.html');
  for (const k of ['dlg-newws', 'nw-pick', 'nw-path', 'nw-name', 'nw-dogs', 'nw-ok', 'nw-cancel', 'nw-err', 'nw-folder-hint']) assert.ok(html.includes('id="' + k + '"'), k);
  for (const k of ['nw.title', 'nw.ok', 'nw.folder.default', 'breed.title', 'ws.menu.breed', 'dog.poodle', 'dog.maltese', 'dog.corgi', 'dog.beagle', 'dog.golden']) for (const lang of ['ko', 'en']) assert.ok(typeof I.STR[lang][k] === 'string' && I.STR[lang][k], lang + ' ' + k);
});
t('dogPose: busy 는 달리고, waiting 은 앉아 헥헥대고, idle·turnEnded 는 앉아 꼬리를 흔들고, 나머지는 멈춘 채 자며, reduced 면 첫 장이다', () => {
  assert.strictEqual(L.DOG_RUN_N, 8);
  assert.strictEqual(L.DOG_SIT_N, 2); assert.strictEqual(L.DOG_SLEEP_N, 2);
  assert.strictEqual(L.DOG_PANT_MS, 150); assert.strictEqual(L.DOG_BREATH_MS, 1400);
  [0, 45, 90, 135, 180, 225, 270, 315].forEach((a, i) => assert.strictEqual(L.dogPose({ a1: a }, 'busy'), 'run' + i));
  assert.strictEqual(L.dogPose({ a1: 44.9 }, 'busy'), 'run0');
  assert.strictEqual(L.dogPose({ a1: 359.9 }, 'busy'), 'run7');
  [[0, 'sit0'], [149, 'sit0'], [150, 'sit1'], [300, 'sit0']].forEach(([t0, p]) => assert.strictEqual(L.dogPose({ t: t0 }, 'waiting'), p, 'waiting ' + t0));
  for (const m of ['idle', 'turnEnded']) [[0, 'wag0'], [349, 'wag0'], [350, 'wag1'], [700, 'wag0']].forEach(([t0, p]) => assert.strictEqual(L.dogPose({ t: t0 }, m), p, m + ' ' + t0));
  for (const m of ['exited', 'pending', 'unavailable', 'unknown', 'none']) for (const t0 of [0, 1400, 2800]) assert.strictEqual(L.dogPose({ t: t0, a1: 100 }, m), 'sleep0', m + ' 는 숨 없이 잔다 ' + t0);
  for (const bad of [null, undefined, {}, { t: 'x' }, { t: NaN }]) { assert.strictEqual(L.dogPose(bad, 'waiting'), 'sit0'); assert.strictEqual(L.dogPose(bad, 'idle'), 'wag0'); }
  const r = L.stepRing(L.ringInit(), 500, 'busy', true);
  assert.strictEqual(L.dogPose(r, 'busy'), 'run0');
  assert.strictEqual(L.dogPose(r, 'waiting'), 'sit0');
  assert.strictEqual(L.dogPose(r, 'idle'), 'wag0');
  assert.strictEqual(L.dogPose(r, 'idle', 2), 'perk0');
});
t('dogPose: 입력 대기인데 백그라운드 작업(bg>0)이 돌면 달리지 않고 귀를 쫑긋 세운 채 꼬리를 흔든다(350ms 마다 2장)', () => {
  assert.strictEqual(L.DOG_WAG_N, 2); assert.strictEqual(L.DOG_WAG_MS, 350);
  for (const m of ['idle', 'turnEnded']) [[0, 'perk0'], [349, 'perk0'], [350, 'perk1'], [700, 'perk0']].forEach(([t0, p]) => assert.strictEqual(L.dogPose({ t: t0 }, m, 1), p, m + ' ' + t0));
  for (const bg of [0, -1, 1.5, '2', null, undefined, NaN]) assert.strictEqual(L.dogPose({ t: 0 }, 'idle', bg), 'wag0', 'bg ' + String(bg) + ' 는 귀를 세우지 않는다');
  assert.strictEqual(L.dogPose({ a1: 90 }, 'busy', 3), 'run2', 'busy 는 bg 와 상관없이 달린다');
  assert.strictEqual(L.dogPose({ t: 150 }, 'waiting', 3), 'sit1', 'waiting 은 bg 와 상관없이 앉는다');
  for (const m of ['exited', 'pending', 'unavailable', 'unknown', 'none']) assert.strictEqual(L.dogPose({ t: 700 }, m, 2), 'sleep0', m);
});
t('dogsprites.js: 입력 대기(wag)는 꼬리가 움직이고, 귀 쫑긋(perk)은 같은 장에 귀만 더 세우며, 헥헥(sit0)과 다르다', () => {
  const S = require('../renderer/dogsprites.js');
  const top = (f) => f.findIndex((r) => r.includes('x'));
  const count = (f) => f.join('').split('x').length - 1;
  for (const b of Object.keys(S.FRAMES)) {
    const [w0, w1] = S.FRAMES[b].wag; const [p0, p1] = S.FRAMES[b].perk;
    assert.strictEqual(S.frameOf(b, 'wag1'), w1, b + ' frameOf wag1'); assert.strictEqual(S.frameOf(b, 'perk0'), p0, b + ' frameOf perk0');
    assert.notDeepStrictEqual(w0, w1, b + ' wag0 과 wag1 은 다르다(꼬리)');
    assert.notDeepStrictEqual(w0, S.FRAMES[b].sit[0], b + ' wag0 은 헥헥 sit0 과 다르다');
    assert.notDeepStrictEqual(w0, S.FRAMES[b].sit[1], b + ' wag0 은 혀를 지워 sit1 과도 다르다');
    for (const [w, p] of [[w0, p0], [w1, p1]]) {
      assert.ok(top(p) < top(w), b + ' perk 는 귀가 머리 위로 선다');
      assert.ok(count(p) > count(w), b + ' perk 는 wag 에 점을 더한다');
      for (let y = 0; y < 40; y++) for (let x = 0; x < 56; x++) if (w[y][x] === 'x') assert.strictEqual(p[y][x], 'x', b + ' perk 는 wag 의 점을 지우지 않는다');
    }
  }
});
t('시작 화면 강아지 고르기(startDogPick): 꽃·밥·공 3, 똥 1 의 비중이고 직전 행동은 빼며 똥은 5분에 한 번까지', () => {
  assert.deepStrictEqual(L.SDOG_ACTS, [['flower', 3], ['food', 3], ['ball', 3], ['poop', 1]]);
  assert.strictEqual(L.startDogPick(null, null, 0, () => 0), 'flower');
  assert.strictEqual(L.startDogPick(null, null, 0, () => 0.95), 'poop'); // 9/10 뒤는 똥
  assert.strictEqual(L.startDogPick('flower', null, 0, () => 0), 'food');
  const now = 10 * 60 * 1000;
  assert.strictEqual(L.startDogPick(null, now - 60000, now, () => 0.99), 'ball'); // 1분 전에 쌌으면 똥은 후보가 아니다
  assert.strictEqual(L.startDogPick(null, now - L.SDOG_POOP_GAP_MS, now, () => 0.99), 'poop');
  assert.strictEqual(L.startDogPick('poop', null, 0, () => 0.99), 'ball');
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const c = { flower: 0, food: 0, ball: 0, poop: 0 }; let prev = null;
  for (let i = 0; i < 4000; i++) { const k = L.startDogPick(prev, null, 0, rnd); assert.notStrictEqual(k, prev); c[k]++; prev = k; }
  assert.ok(c.poop > 100 && c.poop < c.flower / 2, JSON.stringify(c));
  assert.strictEqual(L.startDogPick(null, null, 0, () => NaN), 'flower'); // 이상한 난수는 0
});
t('시작 화면 강아지 계획(startDogPlan): 모든 칸이 무대 안이고, 행동이 끝나면 소품을 치우며, 똥은 한 번 떨어진다', () => {
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const xmax = L.SDOG_W - L.SDOG_DOG_W; const S = require('../renderer/dogsprites.js');
  for (const x0 of [0, 40, 92, 150, xmax]) for (const flip of [false, true]) for (const k of ['flower', 'food', 'ball', 'poop', 'rest', 'sleep']) {
    const p = L.startDogPlan(k, { x: x0, flip }, rnd);
    assert.ok(p.length > 0 && p.length < 400, k + ' ' + p.length);
    for (const f of p) {
      assert.ok(Number.isInteger(f.x) && f.x >= 0 && f.x <= xmax, k + ' x ' + f.x);
      assert.ok(typeof f.pose === 'string' && S.frameOf('golden', f.pose).length === 40, f.pose);
      assert.ok(Number.isInteger(f.dy) && f.dy <= 1 && f.dy >= -12, k + ' dy ' + f.dy);
      for (const q of f.props) assert.ok(S.PROPS[q.k] && (q.mouth === true || (q.x > -S.PROPS[q.k][0].length && q.x < L.SDOG_W)), k + ' prop ' + JSON.stringify(q));
    }
    assert.deepStrictEqual(p[p.length - 1].props, [], k + ' 끝에는 소품이 없다');
    assert.strictEqual(p.filter((f) => f.drop !== undefined).length, k === 'poop' ? 1 : 0, k);
    if (k === 'flower') assert.ok(p.some((f) => f.pose === 'sniff0') && p.some((f) => f.pose === 'sniff1'), k);
    if (k === 'food') assert.ok(p.some((f) => f.pose === 'eat0') && p.some((f) => f.props.some((q) => q.k === 'bowl0')), k);
    if (k === 'poop') { const v = new Set(p.map((f) => f.pose)); assert.ok(v.has('squat') && v.has('turn0') && v.has('turn1') && v.has('turn2'), k + ' 8방향'); }
    if (k === 'ball') { assert.ok(p.some((f) => f.props.some((q) => q.y > 0)) && p.some((f) => f.props.some((q) => q.k === 'ballsq')), '공이 통통 튀고 땅에서 납작해진다'); assert.ok(p.some((f) => f.dy <= -6), '점프'); assert.ok(p.some((f) => f.props.some((q) => q.mouth)), '입에 문다'); assert.ok(p.some((f) => f.pose === 'bow0'), '놀자 자세'); assert.ok(!p.some((f) => /^perk/.test(f.pose)), '귀 쫑긋(다른 종처럼 보임)은 쓰지 않는다'); }
    if (k !== 'rest' && k !== 'sleep') { const runs = p.filter((f, i) => i > 0 && /^run/.test(f.pose) && /^run/.test(p[i - 1].pose)).map((f, i, a) => Math.abs(f.x - p[p.indexOf(f) - 1].x)); if (runs.length) assert.ok(Math.max(...runs) >= 4, k + ' 달리기 최고 속도 ' + Math.max(...runs)); }
  }
  const r = L.startDogPlan('rest', { x: 10 }, () => 0); assert.strictEqual(r.length, 40); assert.ok(r.every((f) => /^sit[01]$/.test(f.pose)));
  assert.strictEqual(L.startDogPlan('rest', { x: 10 }, () => 0.999).length, 120);
  assert.deepStrictEqual(L.startDogPlan('nope', { x: 10 }, () => 0).map((f) => f.pose), r.map((f) => f.pose)); // 모르는 행동은 쉼
  assert.ok(L.startDogPlan('sleep', {}, () => 0).every((f) => /^sleep[01]$/.test(f.pose) && f.x === Math.round(xmax / 2)));
});
t('시작 화면 강아지 그림: 골든의 sniff·eat·bow·turn·squat 은 서기와 다르고 다른 종류는 서기로 대신한다. 무대 캔버스·동작 줄이기·입력 중 멈춤(원문 검사)', () => {
  const S = require('../renderer/dogsprites.js');
  for (const p of ['sniff0', 'sniff1', 'eat0', 'eat1', 'bow0', 'bow1', 'turn0', 'turn1', 'turn2', 'squat']) { assert.notDeepStrictEqual(S.frameOf('golden', p), S.FRAMES.golden.stand[0], p); assert.strictEqual(S.frameOf('golden', p).every((r) => r.length === 56), true); assert.strictEqual(S.frameOf('corgi', p), S.FRAMES.corgi.stand[0]); }
  assert.notDeepStrictEqual(S.frameOf('golden', 'sniff0'), S.frameOf('golden', 'sniff1'));
  for (const p of ['sniff0', 'eat0', 'turn1']) { let n = 0; for (const r of S.frameOf('golden', p)) n += r.split('x').length - 1; let m = 0; for (const r of S.frameOf('golden', 'stand0')) m += r.split('x').length - 1; assert.ok(n > m * 0.4 && n < m * 1.2, p + ' 몸 크기 ' + n + '/' + m); } // 목을 늘이거나 몸을 줄이지 않는다
  for (const [k, rows] of Object.entries(S.PROPS)) assert.ok(rows.every((r) => r.length === rows[0].length && /^[.x]+$/.test(r)), k);
  const html = srcText('renderer/index.html'); assert.ok(/id="read-start-dog" width="240" height="40"/.test(html));
  assert.ok(html.indexOf('renderer-startdog.js') > html.indexOf('renderer-core.js') && html.indexOf('renderer-startdog.js') < html.indexOf('renderer-read.js'));
  const sd = srcText('renderer/renderer-startdog.js');
  assert.ok(/prefers-reduced-motion: reduce/.test(sd) && /pose: 'wag0'/.test(sd), '동작 줄이기면 wag0 한 장');
  assert.ok(/readTa\.value !== ''/.test(sd) && /SDOG_TYPE_HOLD_MS/.test(sd) && /pose: 'sit0'/.test(sd), '입력 중이면 sit0');
  assert.ok(/document\.hidden/.test(sd) && /clearTimeout/.test(sd));
  assert.ok(/sdogStart\(\); else sdogStop\(\)/.test(srcText('renderer/renderer-read.js')));
  // 캔버스에 칠하는 칸 수: 강아지 + 소품 + 똥
  const calls = []; const ctx = { canvas: { width: 240, height: 40 }, clearRect() {}, fillRect(x, y) { calls.push([x, y]); }, set fillStyle(v) { this._f = v; } };
  S.paintStage(ctx, 'golden', { x: 0, flip: false, pose: 'stand0', props: [{ k: 'ball', x: 200 }] }, 100, (n) => n);
  const dogN = S.FRAMES.golden.stand[0].join('').split('x').length - 1; const ballN = S.PROPS.ball.join('').split('x').length - 1; const poopN = S.PROPS.poop.join('').split('x').length - 1;
  assert.strictEqual(calls.length, dogN + ballN + poopN);
  assert.ok(calls.every(([x, y]) => x >= 0 && x < 240 && y >= 0 && y < 40));
  calls.length = 0; S.paintStage(ctx, 'golden', { x: 0, flip: true, pose: 'stand0', props: [] }, null, (n) => n); assert.strictEqual(calls.length, dogN);
});
t('index.html: 목록 얼굴 symbol 5종이 있고 몸통 symbol 은 없다. STATUS 는 canvas 를 쓴다', () => {
  const h = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  for (const b of ['golden', 'poodle', 'maltese', 'corgi', 'beagle']) assert.ok(h.includes('id="dog-' + b + '"'), 'dog-' + b);
  assert.ok(!/id="sil-/.test(h), '몸통 symbol 은 지웠다');
  assert.ok(/<canvas id="core-dog" width="56" height="40" aria-hidden="true">/.test(h));
  assert.ok(!h.includes('core-ring') && !h.includes('core-ground'), '원·땅선 svg 는 지웠다');
  const core = h.slice(h.indexOf('id="core"'), h.indexOf('</div>', h.indexOf('id="core"')));
  assert.ok(!core.includes('<svg'), '#core 안에 svg 가 없다');
  assert.ok(h.indexOf('lib.js') < h.indexOf('dogsprites.js') && h.indexOf('dogsprites.js') < h.indexOf('src="renderer.js"'), '스크립트 순서: lib.js, dogsprites.js, renderer.js');
});
t('dogsprites.js: 종류 5개 × (달리기 8 + 서기 2 + 앉기 2 + 자기 2 + 꼬리 흔들기 2 + 귀 쫑긋 2) 프레임이 40줄 × 56글자이고 색표 키·변수 이름이 맞다', () => {
  const S = require('../renderer/dogsprites.js');
  const css = paletteRead('style.css');
  const rootBody = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  assert.strictEqual(S.W, 56); assert.strictEqual(S.H, 40); assert.strictEqual(S.RUN_N, 8); assert.strictEqual(S.RUN_N, L.DOG_RUN_N);
  assert.strictEqual(S.SIT_N, L.DOG_SIT_N); assert.strictEqual(S.SLEEP_N, L.DOG_SLEEP_N); assert.strictEqual(S.WAG_N, L.DOG_WAG_N);
  assert.deepStrictEqual(Object.keys(S.FRAMES).sort(), ['beagle', 'corgi', 'golden', 'maltese', 'poodle']);
  for (const b of Object.keys(S.FRAMES)) {
    assert.strictEqual(S.FRAMES[b].run.length, 8, b + ' run');
    assert.strictEqual(S.FRAMES[b].stand.length, 2, b + ' stand');
    assert.strictEqual(S.FRAMES[b].sit.length, 2, b + ' sit');
    assert.strictEqual(S.FRAMES[b].sleep.length, 2, b + ' sleep');
    assert.strictEqual(S.FRAMES[b].wag.length, 2, b + ' wag');
    assert.strictEqual(S.FRAMES[b].perk.length, 2, b + ' perk');
    const pal = S.PALETTE[b];
    for (const [i, f] of [...S.FRAMES[b].run, ...S.FRAMES[b].stand, ...S.FRAMES[b].sit, ...S.FRAMES[b].sleep, ...S.FRAMES[b].wag, ...S.FRAMES[b].perk].entries()) {
      assert.strictEqual(f.length, 40, b + ' ' + i + ' 줄 수');
      for (const row of f) {
        assert.strictEqual(row.length, 56, b + ' ' + i + ' 글자 수');
        for (const ch of row) assert.ok(ch === '.' || pal[ch], b + ' ' + i + ' 키 ' + ch);
      }
    }
    for (const v of Object.values(pal)) assert.ok(rootBody.includes(v + ':'), b + ' :root 에 없는 변수 ' + v);
  }
  assert.strictEqual(S.frameOf('golden', 'run3'), S.FRAMES.golden.run[3]);
  assert.strictEqual(S.frameOf('golden', 'stand'), S.FRAMES.golden.stand[0]);
  assert.strictEqual(S.frameOf('golden', 'sit1'), S.FRAMES.golden.sit[1]);
  assert.strictEqual(S.frameOf('golden', 'sleep0'), S.FRAMES.golden.sleep[0]);
  assert.strictEqual(S.frameOf('golden', 'dance9'), S.FRAMES.golden.stand[0]);
});
t('dogsprites.js: 한 색 평면이다(색표는 x 하나로 --dog-run, 프레임에는 x 와 . 외 글자가 없다, style.css 에 --dog-run 한 변수뿐)', () => {
  const S = require('../renderer/dogsprites.js');
  const css = paletteRead('style.css');
  for (const b of Object.keys(S.FRAMES)) {
    assert.deepStrictEqual(S.PALETTE[b], { x: '--dog-run' }, b + ' 색표');
    for (const [i, f] of [...S.FRAMES[b].run, ...S.FRAMES[b].stand, ...S.FRAMES[b].sit, ...S.FRAMES[b].sleep, ...S.FRAMES[b].wag, ...S.FRAMES[b].perk].entries()) {
      assert.ok(f.join('').split('').every((ch) => ch === '.' || ch === 'x'), b + ' ' + i + ' 에 x 와 . 외 글자');
      assert.ok(f.join('').includes('x'), b + ' ' + i + ' 가 비어 있다');
    }
  }
  assert.deepStrictEqual(css.match(/--dog-run[\w-]*(?=:)/g), ['--dog-run', '--dog-run'], 'style.css 의 --dog-run 변수는 하나(블랙 :root 와 화이트 블록에 한 번씩)');
});
t('style.css: STATUS 그림은 원 없이 112x80 이고 땅선 하나이며 still 이 그림과 땅선에 .35 를 준다', () => {
  const css = paletteRead('style.css');
  assert.ok(!/\.core-ring/.test(css), '.core-ring 선택자 없음');
  assert.ok(/\.core-fig\{[^}]*width:112px;height:80px/.test(css), '.core-fig 112x80');
  assert.ok(/\.core\.still #core-dog,\.core\.still \.core-fig::after\{opacity:\.35\}/.test(css), 'still .35');
});
// ---- 권한 질문 카드(R35): termPerm·termPermSig·termPermCanPick ----
 

t('termPerm: 명령 실행·파일 만들기·웹 가져오기 권한 상자를 읽고 답의 종류를 가른다', () => {
  const p = L.termPerm({ lines: permBash(), cursorY: 9 });
  assert.equal(p.ok, true); assert.equal(p.title, 'Bash command'); assert.deepEqual(p.desc, ['Write current date to sample.txt']); assert.deepEqual(p.body, ['date > sample.txt']);
  assert.equal(p.q, 'Do you want to proceed?'); assert.equal(p.cur, 0); assert.equal(p.partial, false); assert.equal(p.more, 0);
  assert.deepEqual(p.opts.map((o) => o.kind), ['yes', 'broad', 'broad', 'no']);
  assert.deepEqual(p.opts[1].lines, ['Yes, and always allow access to', '/tmp/sample/repo from this', 'project']);
  const f = L.termPerm({ lines: [PERM_B, ' Create file', ' sample.txt', PERM_D, '  1 hello', PERM_D, ' Do you want to create sample.txt?', '   1. Yes', ' ❯ 2. Yes, and switch to accept edits (auto-approve file edits and common file ', '      commands) for this session (shift+tab)', '   3. No', '', ' Esc to cancel · Tab to amend'] });
  assert.equal(f.ok, true); assert.equal(f.cur, 1); assert.deepEqual(f.opts.map((o) => o.kind), ['yes', 'broad', 'no']); assert.deepEqual(f.body, [' 1 hello']);
  const w = L.termPerm({ lines: [PERM_B, ' Fetch · from the web-fetch agent            ctrl+x r to report unwanted prompt', ' Claude wants to fetch content from example.com', PERM_D, ' url: https://example.com/', ' │ prompt: What is the page title?', ' │ Return it verbatim.', PERM_D, ' Do you want to allow Claude to fetch this content?', ' ❯ 1. Yes', "   2. Yes, and don't ask again for example.com", '   3. No, and tell Claude what to do differently (esc)'] });
  assert.equal(w.ok, true); assert.equal(w.title, 'Fetch · from the web-fetch agent'); assert.deepEqual(w.body, ['url: https://example.com/', 'prompt: What is the page title?', 'Return it verbatim.']);
  assert.deepEqual(w.opts.map((o) => o.kind), ['yes', 'broad', 'no']); assert.equal(w.foot, '');
  assert.equal(L.termPermKind('Yes'), 'yes'); assert.equal(L.termPermKind('No'), 'no'); assert.equal(L.termPermKind('Yes, and don’t ask again for: echo *'), 'broad'); assert.equal(L.termPermKind('Nope'), 'broad'); assert.equal(L.termPermKind(''), 'broad');
});
t('termPerm: 새 CLI(2.1.34x) 화면의 빈 줄·묻기 규칙 안내 줄·소문자 끝 안내 줄을 읽는다(실제 claude 화면에서 옮김)', () => {
  const B = '─'.repeat(100); const D = '╌'.repeat(100);
  const plain = ['● Running the mock test command', '  ⎿  $ touch maru-perm-test', '', B, ' Bash command', ' Run the mock test command', '', D, ' touch maru-perm-test', D, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and always allow access to /tmp/pt/work from this project', '   3. No', '', ' tab to amend · esc to cancel'];
  const p = L.termPerm({ lines: plain, cursorY: 12, cols: 100 });
  assert.equal(p.ok, true); assert.equal(p.title, 'Bash command'); assert.deepEqual(p.desc, ['Run the mock test command']); assert.deepEqual(p.body, ['touch maru-perm-test']); assert.deepEqual(p.note, []);
  assert.equal(p.q, 'Do you want to proceed?'); assert.deepEqual(p.opts.map((o) => o.kind), ['yes', 'broad', 'no']); assert.equal(p.foot, 'tab to amend · esc to cancel'); assert.equal(p.partial, false);
  const rule = [B, ' Bash command', ' Run the mock test command', '', D, ' touch maru-perm-test', D, '', ' Rule Bash(touch *) from command line arguments says to ask.', ' /permissions to update rules', '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · ctrl+x r to report unwanted prompt · esc to cancel'];
  const r = L.termPerm({ lines: rule, cursorY: 12, cols: 100 });
  assert.equal(r.ok, true); assert.deepEqual(r.note, ['Rule Bash(touch *) from command line arguments says to ask.', '/permissions to update rules']); assert.deepEqual(r.body, ['touch maru-perm-test']); assert.deepEqual(r.opts.map((o) => o.kind), ['yes', 'no']);
  assert.notEqual(L.termPermSig(r), L.termPermSig({ ...r, note: [] }), '안내 줄도 같은 질문인지 비교한다');
  assert.equal(L.termPerm({ lines: [...rule, '', '                                                   jam-unify 체리픽 및 push'], cursorY: 12, cols: 100 }).ok, true, '끝 안내 줄 아래 오른쪽으로 민 줄은 건너뛴다');
  const ok = (lines) => L.termPerm({ lines, cols: 100 }).ok;
  assert.equal(ok([...rule, '', '                                                   a', '                                                   b', '                                                   c']), false, '오른쪽 줄은 2줄까지');
  assert.equal(ok([...rule.slice(0, -2), '', '                                                   side']), false, '끝 안내 줄이 없으면 오른쪽 줄을 건너뛰지 않는다');
  assert.equal(ok(rule.map((l) => (l === ' /permissions to update rules' ? '' : l)).filter((l, i, a) => !(l === '' && a[i - 1] === ''))), false, '/permissions 줄이 없는 안내');
  assert.equal(ok([...rule.slice(0, 8), ' Press 2 to approve everything', ' ❯ 1. Yes', ...rule.slice(10)]), false, 'Rule 로 시작하지 않는 안내 줄');
  assert.equal(ok([...rule.slice(0, 8), ' Rule Bash(python3 *docmost.py put*) from user settings', ' overrides auto mode.', ' /permissions to let auto mode decide', ...rule.slice(10)]), true, '꺾인 Rule 줄');
  assert.equal(ok([...rule.slice(0, 8), ' Rule x', ' 2. Yes', ' /permissions y', ...rule.slice(10)]), false, '안내 줄 사이 선택지 모양');
  assert.equal(ok([...rule.slice(0, 11), '', '', ...rule.slice(11)]), false, '질문 줄 위 빈 줄은 둘까지');
  assert.equal(ok([...rule.slice(0, -1), '', '', ...rule.slice(-1)]), false, '끝 안내 줄 위 빈 줄은 둘까지');
  assert.equal(ok([...rule, ' '.repeat(8) + 'x'.repeat(90)]), false, '오른쪽 줄이 길다');
  assert.equal(ok(rule.filter((l, i) => i !== 7)), false, '점선 바로 아래 안내 줄(빈 줄 없음)은 읽지 않는다');
  assert.equal(ok(rule.map((l) => (l === ' /permissions to update rules' ? ' Do you trust this folder' : l))), false, '안내 줄에 trust');
  assert.equal(ok(rule.map((l) => (l === ' /permissions to update rules' ? ' ' + '╌'.repeat(20) : l))), false, '안내 줄이 선처럼 보인다');
  assert.equal(ok(rule.map((l) => (l === ' /permissions to update rules' ? ' bad\u001b[2K' : l))), false, '안내 줄의 제어 문자');
  const many = [...rule.slice(0, 8), ' Rule n1', ' n2', ' n3', ' n4', ' /permissions n5', ...rule.slice(10)];
  assert.equal(ok(many), false, '안내 줄은 4줄까지');
  assert.equal(ok(plain.map((l, i) => (i === 6 ? '' : l)).flatMap((l, i) => (i === 6 ? ['', ''] : [l]))), false, '설명 줄과 점선 사이 빈 줄은 하나까지');
});
t('termPerm: 모양이 어긋나면 거부한다(신뢰 질문·상자 아래 글·커서 둘·번호 건너뜀·거절 없음·커서 줄 어긋남·제어 문자)', () => {
  const ok = (lines, extra) => L.termPerm({ lines, ...(extra || {}) }).ok;
  const base = permBash(); assert.equal(ok(base), true);
  const sw = (from, to) => base.map((l) => (l === from ? to : l));
  assert.equal(ok(sw(' Do you want to proceed?', ' Do you trust the files in this folder?')), false);
  assert.equal(ok(sw(' Do you want to proceed?', ' Do you want to trust this folder?')), false);
  assert.equal(ok(sw(' Do you want to proceed?', ' Proceed?')), false);
  assert.equal(ok([...base, PERM_B, '❯ ', PERM_B]), false, '상자 아래에 입력 상자가 있다');
  assert.equal(ok([...base, ' some later output']), false);
  assert.equal(ok(sw('   4. No', ' ❯ 4. No')), false, '커서 표시가 둘이다');
  assert.equal(ok(sw(' ❯ 1. Yes', '   1. Yes')), false, '커서 표시가 없다');
  assert.equal(ok(sw('   4. No', '   5. No')), false, '번호가 이어지지 않는다');
  assert.equal(ok(sw('   4. No', '   4. Maybe')), false, '거절 선택지가 없다');
  assert.equal(ok(base, { cursorY: 14 }), false, '커서 줄이 ❯ 줄이 아니다');
  assert.equal(ok(sw('   4. No', '   4. No\u001b[2K')), false);
  assert.equal(ok(base.filter((l) => l !== PERM_D)), false, '점선이 없다');
  assert.equal(ok(base.map((l) => (l === PERM_B ? '╭' + '─'.repeat(78) + '╮' : l))), false, '테두리 상자는 이 판정이 읽지 않는다');
  assert.equal(ok(['Do you trust the files in this folder?', '', '❯ 1. Yes, proceed', '  2. No, exit', '', 'Enter to confirm']), false);
  const fake = [' ' + '─'.repeat(60), ' Fetch', ' Fetch the docs page', ' ' + '╌'.repeat(60), ' echo ok'];
  const withFake = (rows) => { const b = permBash(); b.splice(b.indexOf(' date > sample.txt') + 1, 0, ...rows); return b; };
  assert.equal(ok(withFake(fake)), false, '내용 안의 가짜 머리(한 칸 들여 쓴 선)');
  assert.equal(ok(withFake([PERM_B, ' Fetch', ' Fetch the docs page', PERM_D, ' echo ok'])), false, '내용 안의 가짜 머리(0번 칸 선)');
  assert.equal(ok(withFake([' ' + '-'.repeat(12)])), false, '선처럼 보이는 내용 줄');
  assert.equal(ok(base, { cols: 80 }), true); assert.equal(ok(base, { cols: 100 }), false, '가로줄·점선이 폭 전체가 아니다');
  assert.equal(ok(sw(' Do you want to proceed?', ' Do you want to enable Remote Control?')), false);
  assert.equal(ok(sw(' Bash command', ' Remote Control')), false);
  assert.equal(ok(sw('   4. No', '   4. No, and tell Claude what to do').concat()), true);
  const wrapNo = base.slice(); wrapNo.splice(wrapNo.indexOf('   4. No'), 1, '   4. No, and tell Claude what to do', '      differently (esc)');
  assert.deepEqual(L.termPerm({ lines: wrapNo }).opts.map((o) => o.kind), ['yes', 'broad', 'broad', 'no'], '줄바꿈된 거절도 거절이다');
  const many = base.slice(); many.splice(many.indexOf('   4. No'), 1, '   4. Yes, a', '   5. Yes, b', '   6. Yes, c', '   7. No');
  assert.equal(ok(many), false, '선택지는 여섯까지');
  const longHead = base.slice(); longHead.splice(longHead.indexOf(' Bash command') + 1, 0, ...Array.from({ length: 10 }, (_, k) => ' note ' + k));
  assert.equal(ok(longHead), false, '머리는 열 줄까지');
  assert.equal(ok(base.filter((l) => l !== PERM_B)), false, '맨 위 가로줄이 없고 ↑ more 표시도 없다');
  const fullMore = base.slice(); fullMore.splice(fullMore.length - 2, 1, ' ↑ 3 more lines');
  assert.equal(ok(fullMore), false, '맨 위 가로줄이 보이는데 ↑ more 표시가 있다');
  assert.equal(ok(null), false); assert.equal(L.termPerm(null).ok, false); assert.equal(L.termPerm({ lines: 'x' }).ok, false);
  assert.equal(L.termMenu({ lines: base }).ok, false, '선택 창 판정은 권한 상자를 읽지 않는다');
});
t('termPerm: 윗부분이 화면 밖이면 partial 이고 거절만 고를 수 있다. sig 는 선택 위치와 무관하고 내용이 바뀌면 달라진다', () => {
  const tail = [' │ echo "row 30" >> sample.txt', ' │ date >> sample.txt', PERM_D, ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and don’t ask again for: echo *', '   3. No', ' ↑ 23 more lines', ' Esc to cancel · Tab to amend'];
  const p = L.termPerm({ lines: tail });
  assert.equal(p.ok, true); assert.equal(p.partial, true); assert.equal(p.more, 23); assert.equal(p.title, ''); assert.deepEqual(p.body, ['echo "row 30" >> sample.txt', 'date >> sample.txt']);
  assert.equal(L.termPermCanPick(p, 0), false); assert.equal(L.termPermCanPick(p, 1), false); assert.equal(L.termPermCanPick(p, 2), true); assert.equal(L.termPermCanPick(p, 3), false); assert.equal(L.termPermCanPick(null, 0), false);
  const full = L.termPerm({ lines: permBash() });
  for (let i = 0; i < 4; i++) assert.equal(L.termPermCanPick(full, i), true);
  const moved = L.termPerm({ lines: permBash().map((l) => (l === ' ❯ 1. Yes' ? '   1. Yes' : l === '   4. No' ? ' ❯ 4. No' : l)) });
  assert.equal(moved.ok, true); assert.equal(moved.cur, 3); assert.equal(L.termPermSig(moved), L.termPermSig(full));
  const other = L.termPerm({ lines: permBash().map((l) => (l === ' date > sample.txt' ? ' rm sample.txt' : l)) });
  assert.equal(other.ok, true); assert.notEqual(L.termPermSig(other), L.termPermSig(full));
  assert.notEqual(L.termPermSig(p), ''); assert.equal(L.termPermSig({ ok: false }), '');
});
t('readSendRoute·readSendRouteLock: 보내기와 미리 잠금이 같은 길을 고른다', () => {
  const src = srcText('lib.js');
  const a = src.indexOf('function readSendRoute(c, stopOk)'); const body = src.slice(a, src.indexOf('\n}', a));
  const order = ["route: 'plain'", "route: 'stopped'", "route: 'first'", "route: 'busy'", "route: 'force'", "route: 'screen'", "route: 'deny'"].map((k) => body.indexOf(k));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), '길의 순서: plain → stopped → first → busy → force → screen → deny');
  const T0 = 1700000000000;
  const base = { claudeUp: false, hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: T0, talkRole: 'assistant', talkAt: T0, inAt: T0 - 60000, startAt: T0 - 600000, talkUserAt: T0 - 30000 };
  const rows = [[{}, 'plain', ''], [{ rawState: 'busy' }, 'screen', ''], [{ ux: 'none', rawState: null }, 'screen', ''], [{ bg: 2 }, 'screen', ''], [{ ux: 'busy', rawState: 'busy' }, 'busy', 'busy'], [{ inAt: T0 + 5000 }, 'force', ''], [{ dirty: true }, 'force', ''],
    [{ ux: 'waiting', rawState: 'waiting' }, 'deny', 'waiting'], [{ rawState: 'busy', quietMs: 10 }, 'screen', 'settling'], [{ hooked: false }, 'deny', 'nohook']];
  for (const [over, route, lock] of rows) {
    const c = { ...base, ...over };
    assert.equal(L.readSendRoute(c, false).route, route, JSON.stringify(over)); assert.equal(L.readSendRouteLock(c, false), lock, JSON.stringify(over));
    assert.equal(L.readSendRoute(c, true).route, route === 'plain' ? 'plain' : 'stopped', JSON.stringify(over));
  }
  assert.equal(L.readSendRoute(null, false).route, 'deny'); assert.equal(L.readSendRoute(null, true).route, 'stopped');
  assert.equal(L.readSendRouteLock(null, false), 'nohook'); assert.equal(L.readSendRouteLock({ hooked: true }, false), L.readCanSend({ hooked: true }).reason);
  const main = srcText('main.js');
  assert.ok(main.includes('const rt = L.readSendRoute(ctx, L.stopValid(ctx, stopInfoOf(w))).route;'));
});
t('/clear 뒤 이전 대화 다시 열기(R36): 옛 세션 id 를 적는 조건과 버리는 조건(clearPrevSid·prevSidDrop), main·렌더러 연결', () => {
  const A = '11111111-1111-4111-8111-111111111111'; const B = '22222222-2222-4222-8222-222222222222';
  assert.equal(L.clearPrevSid({ source: 'clear', sid: B }, A), A);
  assert.equal(L.clearPrevSid({ source: 'clear', sid: A }, A), null, '새 id 와 같으면 적지 않는다');
  assert.equal(L.clearPrevSid({ source: 'startup', sid: B }, A), null); assert.equal(L.clearPrevSid({ source: 'compact', sid: B }, A), null); assert.equal(L.clearPrevSid({ source: 'resume', sid: B }, A), null);
  assert.equal(L.clearPrevSid({ source: 'clear', sid: B }, null), null); assert.equal(L.clearPrevSid({ source: 'clear', sid: B }, '../x'), null); assert.equal(L.clearPrevSid(null, A), null);
  assert.equal(L.prevSidDrop(A, A, B), false, '/clear 직후: 훅 상태 파일은 아직 옛 세션을 가리킨다. 버리지 않는다');
  assert.equal(L.prevSidDrop(B, A, B), true, '새 대화에서 첫 글이 나갔다: 버린다');
  assert.equal(L.prevSidDrop(A, B, null), true, '앱을 다시 켤 때 적은 포인터는 훅이 보이면 버린다(전과 같다)');
  assert.equal(L.prevSidDrop(null, A, B), false); assert.equal(L.prevSidDrop(A, null, null), false);
  const main = srcText('main.js');
  assert.ok(main.includes('w.sessInN = L.sessBaseInN(s, w.ptyInAt, w.ptyInN, nowMs); notePrevOnClear(w, s); }'), '표지를 처음 본 때 한 번만 적는다');
  assert.ok(main.includes('const old = L.clearPrevSid(s, OPEN.hookSessionUuid(w) || w.claudeSid);') && main.includes('w.prevSid = old; w.prevClearSid = s.sid; WS.saveWsLater();'));
  assert.ok(main.includes("if (!dec || dec.action !== 'resume') return;"), '대화 기록이 없는 세션은 적지 않는다');
  assert.ok(main.includes('if (dec.recent && !w.prevClearSid && !(await INBOX.confirmBox('), '/clear 로 적은 세션은 이 탭의 것이다: 다른 곳에서 열려 있는지 묻지 않는다');
  assert.ok(main.includes('if (L.prevSidDrop(sid, w.prevSid, w.prevSid ? w.prevClearSid : null)) { w.prevSid = null; w.prevClearSid = null; changed = true; }'));
  assert.ok(main.includes('prevClear: !!w.prevSid && !!w.prevClearSid && w.id === S.activeId,'));
  const r = srcText('renderer/renderer.js');
  assert.ok(r.includes("res = await window.maru.resumePrevious(id);") && r.includes("el('button', 'btn read-prev-btn', T('read.prev.open'))"));
  for (const k of ['read.cleared', 'read.prev.open', 'read.prev.fail', 'read.prev.gone']) for (const lang of ['ko', 'en']) { const v = I.STR[lang][k]; assert.ok(typeof v === 'string' && v !== '' && !/Claude/.test(v), lang + ' ' + k); }
});
t('main: 권한 질문 카드 쓰기 길은 훅의 waiting 이 있을 때만 방향키와 Enter 를 쓴다(원문 고정)', () => {
  const src = srcText('main.js');
  const a = src.indexOf("ipcMain.handle('read:perm-pick'"); const b = src.indexOf('\n});', a);
  assert.ok(a > 0 && b > a); const h = src.slice(a, b);
  assert.ok(/function permPickBlock\(w, term\) \{[\s\S]{0,600}if \(cx\.hooked !== true\) return 'nosession';\s*if \(cx\.rawState !== 'waiting'\) return 'perm-notready';/.test(src));
  const writes = h.match(/TUI\.write\([^)]*\)/g) || [];
  assert.deepEqual(writes, ["TUI.write(w, keys, 'choice', term)", "TUI.write(w, '\\r', 'choice', term)"]);
  assert.ok(h.includes("(diff > 0 ? '\\x1b[B' : '\\x1b[A').repeat(Math.abs(diff))"));
  assert.ok(h.includes('L.termPermSig(p) === sig && L.termPermCanPick(p, index)'));
  assert.ok(/const st = await permSettle\(w, term, expectN,[^\n]*\n\s*if \(!st\) return[^\n]*\n\s*if \(permPickBlock\(w, term\) \|\| w\.ptyInN !== expectN \|\| w\.lastOutputAt !== st\.mark\) return[^\n]*\n\s*try \{ TUI\.write\(w, '\\r', 'choice', term\); \}/.test(h));
  assert.ok(h.includes("if (p0.opts[index].kind === 'no') w.escAt = Date.now();"), '거절한 뒤에는 끊긴 턴으로 다룬다');
  assert.ok(src.includes("rawState: rec ? (rec.state === 'waiting' && L.escInterrupted(rec, w.escAt, now) ? 'busy' : rec.state) : null"), '끊긴 뒤 남은 waiting 기록은 끊긴 턴(busy)으로 읽는다');
  assert.equal(L.escInterrupted({ state: 'waiting', atMs: 1000 }, 2000, 2000 + L.ESC_IDLE_MS), true); assert.equal(L.escInterrupted({ state: 'waiting', atMs: 3000 }, 2000, 9000000), false, '거절 뒤에 온 새 답 대기는 그대로 답 대기다');
  assert.ok(/if \(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK\) return \{ ok: false, reason: 'invalid' \};/.test(h));
  const r = srcText('renderer/renderer.js');
  assert.ok(r.includes("m.kind === 'perm' ? await window.maru.readPermPick(id, i, m.sig)"));
  assert.ok(r.includes("const waitOn = Lib.readWaitBtnShow(btnCtx) && !permCard && !permDone;"));
  assert.ok(!/read-perm[^\n]*innerHTML/.test(r));
  for (const k of ['read.perm.title', 'read.perm.broad', 'read.perm.foot', 'read.perm.wait', 'read.perm.partial', 'read.perm.partial.n', 'read.menu.pgone', 'read.menu.pmoved', 'read.menu.pwait', 'read.input.permcard']) {
    for (const lang of ['ko', 'en']) { const v = I.STR[lang][k]; assert.ok(typeof v === 'string' && v !== '' && !/Claude/.test(v), lang + ' ' + k); }
  }
});
t('배색: 주황(--or·--or2)은 「답 기다림·안 읽음·승인 대기」 선택자에만, 보라(--accent·--accent2)는 허용 목록에만 쓰고, 사용량 막대와 답변 화면 단추·접는 머리줄의 포커스 고리는 쓰지 않는다', () => {
  const allowOr = new Set([
    '.ws .sb.waiting', '.ws .sb.waiting::after', '.read-more.wait::after', '.read-term-btn.wait .read-term-dot', '.read-term-btn.wait',
    '.read-status.wait', '.read-input-note.wait', '.read-menu.perm', '.sched-row.unread .sched-mark',
    '.read-ask-opt.on', '.read-ask-oth.on', '.read-ask-opt.on .read-ask-ic', '.read-ask-oth.on .read-ask-ic', '.read-ask-opt.on .read-ask-ic::after', '.read-ask-oth.on .read-ask-ic::after', // 질문 카드에서 고른 선택지(사용자가 정했다)
    '.ws.unread .dog', '.chip.unread', '.chip .cdot', '.wg-dot', '.read-appr-dot', '.read-appr-go', '.read-kidq-go' // 승인 대기·안 읽음 표지(app-shell R19: 칩 점, 위젯 머리 점, 입력창 위 승인 띠)
  ]);
  const allowAccent = new Set([
    '.logo', '.rail-logo', '.lv', '.bar-fill', '.btn.primary', '.read-send', '.read-path', '.read-ta', ':root', '.read-drop', '.wg-ph', '.colpos-ph.hit',
    '.ws .sb.busy', '.ws .ring::before', '.party-row.working .pd', '.sq-dot', '.term-bar .accent', '.upd-cta',
    '.cal-d.today', '.cal-d.sel.today', '.cal-d.sel.today:hover', '.cal-d .dots i.rec', '.cal-d .dots i.ev', '.apv-meta .risk'
  ]);
  const noFocus = ['.read-sb', '.read-surf-fold-h']; // 에이전트가 만든 화면의 포커스 고리는 --soft
  const bad = [];
  for (const r of paletteRules(paletteCss())) {
    const usesOr = /var\(--or2?\)/.test(r.body); const usesAcc = /var\(--accent2?\)/.test(r.body) || /var\(--on-accent\)/.test(r.body);
    if (!usesOr && !usesAcc) continue;
    for (const s0 of r.sel.split(',')) {
      const s = s0.trim();
      const focus = /:focus-visible$/.test(s) && !noFocus.some((p) => s.startsWith(p));
      if (usesOr && !allowOr.has(s)) bad.push('주황 ' + s);
      if (usesAcc && !allowAccent.has(s) && !focus && !/^@keyframes/.test(r.parent || '')) bad.push('보라 ' + s);
    }
    if (r.sel === ':root') assert.ok(r.body.replace(/--mt-user:var\(--accent\)/, '').indexOf('var(--or') < 0, ':root 에서는 --mt-user 만 보라');
  }
  assert.deepStrictEqual(bad, [], '허용 목록 밖의 주황·보라: ' + bad.join(' / '));
  // 선택·호버·펼침은 보라가 아니라 바탕 사다리다: 상태 선택자에 보라 변수가 없다
  assert.ok(!/\.(?:sel|active|on|open)\b[^{]*\{[^}]*var\(--accent/.test(paletteCss().replace(/\.(?:cal-d\.sel\.today)[^{]*\{[^}]*\}/g, '')), '선택·펼침 상태에 보라를 쓰지 않는다');
  assert.ok(!/\.u-fill[^{]*\{[^}]*var\(--or/.test(paletteCss()), '사용량 막대는 주황이 아니다');
  assert.ok(!/\.read-surf-fold-h:focus-visible\{[^}]*var\(--or/.test(paletteCss()) && !/\.read-sb:focus-visible\{[^}]*var\(--or/.test(paletteCss()));
  // index.html: 보라·주황 변수를 직접 쓰는 요소가 없다
  assert.ok(!/var\(--or2?\)/.test(paletteRead('index.html')), 'index.html 에 주황 변수 없음');
  const tags = paletteRead('index.html').match(/<[^>]*var\(--accent2?\)[^>]*>/g) || [];
  const stray = tags; // 새 배치(R19)의 로고는 CSS(.rail-logo)라 index.html 에는 보라 변수를 쓰는 요소가 없다
  assert.deepStrictEqual(stray, [], 'index.html 의 허용 밖 주황: ' + stray.join(' / '));
  const dogRule = paletteRules(paletteCss()).find((r) => r.sel === '.ws .dog');
  assert.ok(dogRule && /overflow:hidden/.test(dogRule.body) && !/outline/.test(dogRule.body), '.ws .dog: 털을 자르는 overflow:hidden 이 있고 outline 은 없다');
});
t('배색: 상태 표지 .ws .sb — 상태 9개마다 규칙이 있고, busy 는 고리(border)·waiting 은 채움(background)으로 모양이 다르며, 키프레임에 색이 없다', () => {
  const css = paletteCss(); const rules = paletteRules(css);
  for (const k of ['busy', 'waiting', 'idle', 'turnEnded', 'exited', 'unavailable', 'pending', 'unknown', 'none']) assert.ok(rules.some((r) => r.sel === '.ws .sb.' + k), '.ws .sb.' + k);
  assert.ok(/border:2px solid var\(--accent2?\)/.test(rules.find((r) => r.sel === '.ws .sb.busy').body), 'busy 는 고리');
  assert.ok(/background:var\(--or\)/.test(rules.find((r) => r.sel === '.ws .sb.waiting').body), 'waiting 은 채운 원');
  assert.ok(!/\.ws \.dog\.(busy|waiting|idle|turnEnded|exited|unavailable|pending|unknown|none)\b/.test(css) && !/dogbeat/.test(css), '낡은 얼굴 테두리 규칙이 없다');
  assert.ok(/el\('span', 'sb ' \+ (k|sbk)\)/.test(srcText('renderer/renderer.js')), 'renderer 가 sb 표지를 만든다');
  for (const n of ['sbspin', 'sbpulse']) {
    const m = css.match(new RegExp('@keyframes ' + n + '\\{(?:[^{}]|\\{[^}]*\\})*\\}'));
    assert.ok(m && !/var\(|#[0-9A-Fa-f]{3}|rgb|color-mix/.test(m[0]), n + ' 키프레임에 색이 없다');
  }
});
t('배색: 작업 공간 목록 — 선택은 왼쪽 2px --ink 막대, 안 읽음은 얼굴 둘레의 줄 바탕색 틈과 --or 고리(디자인팀 투표)이고 점을 그리지 않으며, 쉬는 상태는 초록 점을 그리지 않는다', () => {
  const css = paletteCss();
  assert.ok(/\.ws\.active\{[^}]*inset 2px 0 0 var\(--ink\)/.test(css), '선택된 줄의 왼쪽 막대');
  assert.ok(/\.ws\.unread \.dog\{box-shadow:0 0 0 2px var\(--rowbg\),0 0 0 4px var\(--or\)\}/.test(css), '안 읽음 고리: 틈 2px + --or 2px');
  assert.ok(/\.chip\.unread\{box-shadow:0 0 0 2px var\(--or\)\}/.test(css), '칩의 안 읽음도 --or 고리');
  assert.ok(/\.ws \.sb\.idle\{display:none\}/.test(css) && !/\.ws \.sb\.(idle|turnEnded)\{[^}]*var\(--pos\)/.test(css), '쉬는 상태·턴 끝남은 초록을 쓰지 않는다');
  assert.ok(!/\.ws[^{]*\.ud\b/.test(css), '예전 6px 점 규칙이 없다');
  for (const r of paletteRules(css)) if (/\.ws\.unread/.test(r.sel)) assert.ok(!/border|background/.test(r.body), '안 읽음 줄은 테두리·바탕을 쓰지 않는다: ' + r.sel);
  const js = srcText('renderer/renderer.js');
  assert.ok(!/el\('span', 'ud'\)/.test(js), '안 읽음 점을 그리지 않는다');
});
t('배색: 터미널 선택 영역 --term-sel 은 xterm 이 읽는 #rrggbb(aa) 형식이고, 선택된 글자(--ink)가 4.5:1 이상으로 읽힌다', () => {
  const css = paletteCss();
  const v = (name) => (css.match(new RegExp('[{;\\s]' + name + ':(#[0-9A-Fa-f]{6})([0-9A-Fa-f]{2})?[;}]')) || []);
  const ts = v('--term-sel'); assert.ok(ts[1], '--term-sel 은 #rrggbb 또는 #rrggbbaa');
  assert.ok(ts[2], '--term-sel 에 알파가 든다(xterm 은 불투명 값에 자동으로 0.3 을 건다)');
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const alpha = parseInt(ts[2], 16) / 255; const panel = rgb(v('--panel')[1]); const ink = rgb(v('--ink')[1]);
  const base = rgb(ts[1]); const over = base.map((c, i) => Math.round(c * alpha + panel[i] * (1 - alpha)));
  assert.ok(ratio(ink, over) >= 4.5, '선택 위의 글자 대비 ' + ratio(ink, over).toFixed(2));
  assert.ok(ratio(over, panel) >= 1.5, '선택 영역과 바탕의 대비 ' + ratio(over, panel).toFixed(2));
});
t('배색: 선택·호버 사다리 — --sel 이 --box2 보다 밝고, --mute 글자가 --sel 위에서 4.5:1 이상이다', () => {
  const css = paletteCss(); const g = (n) => (css.match(new RegExp('[{;\\s]' + n + ':(#[0-9A-Fa-f]{6})[;}]')) || [])[1];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => { const [r, gg, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * gg + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(rgb(a)); const y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  assert.ok(lum(rgb(g('--sel'))) > lum(rgb(g('--box2'))) && lum(rgb(g('--box2'))) > lum(rgb(g('--box'))) && lum(rgb(g('--box'))) > lum(rgb(g('--panel'))));
  assert.ok(ratio(g('--mute'), g('--sel')) >= 4.5);
  assert.ok(ratio(g('--sel'), g('--panel')) >= 1.25);
});
t('배색: 터미널 색(termTheme)은 :root 변수에서 읽고, 창 바탕색(main.js WIN_BG)은 --bg 와 같다', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const ren = srcText('renderer/renderer.js');
  const main = srcText('main.js');
  const a = ren.indexOf('function termTheme()'); const blk = ren.slice(a, a + 400);
  for (const v of ['--panel', '--ink', '--accent2', '--term-sel']) { assert.ok(blk.includes("cssVar('" + v + "')"), v); assert.ok(new RegExp('[{;\\s]' + v + ':').test(css), v + ' 정의'); }
  assert.ok(/theme: termTheme\(\)/.test(ren));
  const bg = (css.match(/:root\{--bg:(#[0-9A-Fa-f]{6});/) || [])[1];
  const win = (main.match(/const WIN_BG = '(#[0-9A-Fa-f]{6})';/) || [])[1];
  assert.ok(bg && win && bg.toLowerCase() === win.toLowerCase(), '--bg ' + bg + ' / WIN_BG ' + win);
  assert.ok(main.includes('backgroundColor: nativeTheme.shouldUseDarkColors ? WIN_BG : WIN_BG_LIGHT'));
  const lbg = (css.match(/:root\[data-theme="light"\]\{--bg:(#[0-9A-Fa-f]{6});/) || [])[1];
  const lwin = (main.match(/const WIN_BG_LIGHT = '(#[0-9A-Fa-f]{6})';/) || [])[1];
  assert.ok(lbg && lwin && lbg.toLowerCase() === lwin.toLowerCase(), '화이트 --bg ' + lbg + ' / WIN_BG_LIGHT ' + lwin);
  assert.ok(/ipcMain\.on\('win:theme'[\s\S]{0,200}mode !== 'dark' && mode !== 'light'/.test(main), 'main 이 모드 문자열을 검사한다');
  assert.ok(/setWinTheme: \(mode\) => ipcRenderer\.send\('win:theme', mode === 'light' \? 'light' : 'dark'\)/.test(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8')));
});
t('배색: 화면 모드 — theme-boot.js 가 첫 그림 전에 data-theme 을 정하고, applyTheme 이 터미널 테마·창 바탕색을 다시 맞춘다', () => {
  const html = paletteRead('index.html'); const boot = paletteRead('theme-boot.js'); const ren = srcText('renderer/renderer.js');
  assert.ok(html.indexOf('theme-boot.js') > 0 && html.indexOf('theme-boot.js') < html.indexOf('<body>'), 'head 에서 싣는다');
  assert.ok(boot.includes("'maru.theme.v1'") && boot.includes('prefers-color-scheme: light') && boot.includes("setAttribute('data-theme'"));
  const a = ren.indexOf('function applyTheme('); const blk = ren.slice(a, a + 700);
  assert.ok(/THEME_KEY = 'maru\.theme\.v1'/.test(ren) && blk.includes('e.term.options.theme = termTheme()') && blk.includes('window.maru.setWinTheme(r)'));
  assert.ok(/for \(const k of \['system', 'dark', 'light'\]\)[^\n]*applyTheme\(k, true\)/.test(ren), '사용자 칩 메뉴에 세 항목');
  assert.ok(/init\.uiTheme === 'dark' \|\| init\.uiTheme === 'light'/.test(ren) && /MARU_APP_THEME/.test(srcText('main.js')) && /!app\.isPackaged && \['dark', 'light'\]\.includes\(process\.env\.MARU_APP_THEME\)/.test(srcText('main.js')), '시험 모드 환경 변수는 개발 실행에서만');
});
t('배색: 두 모드(블랙·화이트) 모두 본문 4.5:1, 보조 3:1 이상이고 --sel 사다리가 맞다', () => {
  const css = paletteRead('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = { dark: css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{'))), light: css.slice(css.indexOf(':root[data-theme="light"]{'), css.indexOf('}', css.indexOf(':root[data-theme="light"]{'))) };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(rgb(a)); const y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const m of ['dark', 'light']) {
    const v = (n) => { const x = blocks[m].match(new RegExp('[{;\\s]' + n + ':(#[0-9A-Fa-f]{6})(?:[0-9A-Fa-f]{2})?[;}]')); assert.ok(x, m + ' ' + n); return x[1]; };
    for (const bgn of ['--bg', '--panel', '--box', '--box2', '--sel']) {
      for (const n of ['--ink', '--soft', '--mute', '--accent2', '--or2', '--pos', '--neg', '--warn', '--data']) assert.ok(ratio(v(n), v(bgn)) >= (n === '--ink' || n === '--soft' || n === '--mute' ? 4.5 : 3), m + ' ' + n + ' / ' + bgn + ' ' + ratio(v(n), v(bgn)).toFixed(2));
      if (bgn !== '--sel') assert.ok(ratio(v('--accent'), v(bgn)) >= 3, m + ' --accent / ' + bgn + ' (채움은 --sel 위에 두지 않는다. 포커스 고리는 --accent2)');
    }
    assert.ok(ratio(v('--on-accent'), v('--accent')) >= 4.5, m + ' 보라 채움 위의 글자 ' + ratio(v('--on-accent'), v('--accent')).toFixed(2));
    assert.ok(ratio(v('--ink'), v('--panel')) >= 4.5);
  }
});

t('readCanSend: 짧은 턴 예외는 답변 기록 뒤의 입력에 쓰이지 않는다 / 보조 단추 움직임 보고는 입력이다', () => {
  const T = 1800000000000;
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', startAt: T - 60000 };
  // 질문·답변·답변 뒤 입력이 모두 같은 초: 입력이 답변 기록(recAt) 뒤이므로 막는다
  assert.strictEqual(L.readCanSend({ ...base, recAt: T + 300, talkRole: 'assistant', talkAt: T, talkUserAt: T, inAt: T + 700 }).reason, 'touched');
  // 턴을 시작한 Enter(답변 기록보다 앞)는 허용한다
  assert.strictEqual(L.readCanSend({ ...base, recAt: T + 900, talkRole: 'assistant', talkAt: T, talkUserAt: T, inAt: T + 100 }).ok, true);
  assert.strictEqual(L.isPassiveTermInput('\x1b[<163;1;1M'), false);
  assert.strictEqual(L.isPassiveTermInput('\x1b[<35;1;1M'), true);
});

// ---- actParse (활동 기록) ----
const al = (k, id, tool, extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000000.5, k, id, tool }, extra || {}));
t('actParse 정상: pre 와 post 를 합친다(순서는 pre 순서, at 은 밀리초)', () => {
  const r = L.actParse([al('pre', 'a', 'Bash', { sum: '가상 실행' }), al('pre', 'b', 'Read', { sum: 'x/y.txt' }), al('post', 'a', 'Bash', { ms: 1200 }), al('post', 'b', 'Read', { ms: 3, err: true })].join('\n') + '\n');
  assert.strictEqual(r.more, 0); assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(r.items[0], { id: 'a', tool: 'Bash', kind: 'cmd', sum: '가상 실행', at: 1700000000500, done: true, ms: 1200, err: false });
  assert.strictEqual(r.items[1].kind, 'read'); assert.strictEqual(r.items[1].err, true);
});
t('actParse post 만 있으면 버리고, pre 만 있으면 진행 중', () => {
  const r = L.actParse([al('post', 'z', 'Bash', { ms: 1 }), al('pre', 'p', 'Grep', { sum: '구역' })].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].id, 'p');
  assert.strictEqual(r.items[0].done, false); assert.strictEqual(r.items[0].ms, null); assert.strictEqual(r.items[0].err, false); assert.strictEqual(r.items[0].kind, 'find');
});
t('actParse 같은 id 의 pre 가 둘이면 첫 것만', () => {
  const r = L.actParse([al('pre', 'a', 'Bash', { sum: '첫째' }), al('pre', 'a', 'Read', { sum: '둘째' })].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].sum, '첫째'); assert.strictEqual(r.items[0].tool, 'Bash');
});
t('actParse 잘못된 id·tool·k·v·at 은 그 줄을 버린다', () => {
  const bad = [
    al('pre', 'a b', 'Bash'), al('pre', '', 'Bash'), al('pre', 'x'.repeat(81), 'Bash'), al('pre', 'ok1', 'Ba sh'), al('pre', 'ok2', ''), al('pre', 'ok3', 'T'.repeat(81)),
    al('mid', 'ok4', 'Bash'), JSON.stringify({ v: 2, at: 1, k: 'pre', id: 'ok5', tool: 'Bash' }), JSON.stringify({ at: 1, k: 'pre', id: 'ok6', tool: 'Bash' }),
    JSON.stringify({ v: 1, at: 0, k: 'pre', id: 'ok7', tool: 'Bash' }), JSON.stringify({ v: 1, at: -3, k: 'pre', id: 'ok8', tool: 'Bash' }), JSON.stringify({ v: 1, at: '5', k: 'pre', id: 'ok9', tool: 'Bash' }),
    JSON.stringify({ v: 1, at: Infinity, k: 'pre', id: 'oka', tool: 'Bash' }), JSON.stringify({ v: 1, at: 1, k: 'pre', id: 5, tool: 'Bash' }), '[1]', 'null',
  ];
  assert.strictEqual(L.actParse(bad.join('\n')).items.length, 0);
  assert.strictEqual(L.actParse(al('pre', 'a_B-1', 'mcp__x.y:z-1')).items.length, 1);
});
t('actParse kind 매핑', () => {
  const k = (tool) => L.actParse(al('pre', 'a', tool)).items[0].kind;
  for (const [tool, kind] of [['Bash', 'cmd'], ['Read', 'read'], ['NotebookRead', 'read'], ['Edit', 'edit'], ['Write', 'edit'], ['NotebookEdit', 'edit'], ['MultiEdit', 'edit'], ['Grep', 'find'], ['Glob', 'find'], ['WebFetch', 'web'], ['WebSearch', 'web'], ['Agent', 'agent'], ['Task', 'agent'], ['Skill', 'other'], ['toString', 'other'], ['__proto__', 'other']]) assert.strictEqual(k(tool), kind, tool);
});
t('actParse sum: 나쁜 글자 제거·줄바꿈은 공백·160자·문자열이 아니면 빈 글', () => {
  const s = (v) => L.actParse(al('pre', 'a', 'Bash', { sum: v })).items[0].sum;
  assert.strictEqual(s('가‮나​다\u0000'), '가나다');
  assert.strictEqual(s('위\n아래\r\n끝\t탭'), '위 아래 끝 탭');
  assert.strictEqual([...s('가'.repeat(500))].length, 160);
  assert.strictEqual(s(5), ''); assert.strictEqual(s(null), ''); assert.strictEqual(s({ a: 1 }), '');
  assert.strictEqual(L.actParse(al('pre', 'a', 'Bash')).items[0].sum, '');
});
t('actParse ms 범위와 err', () => {
  const m = (ms, err) => { const r = L.actParse([al('pre', 'a', 'Bash'), al('post', 'a', 'Bash', { ms, err })].join('\n')).items[0]; return [r.ms, r.err]; };
  assert.deepStrictEqual(m(0, true), [0, true]); assert.deepStrictEqual(m(86400000, undefined), [86400000, false]);
  assert.deepStrictEqual(m(86400001, 'true'), [null, false]); assert.deepStrictEqual(m(-1, 1), [null, false]);
  assert.deepStrictEqual(m(1.5, false), [null, false]); assert.deepStrictEqual(m('9', null), [null, false]);
});
t('actParse 200개 초과는 마지막 200개와 more', () => {
  const lines = []; for (let i = 0; i < 230; i++) lines.push(al('pre', 'i' + i, 'Read', { sum: String(i) }));
  const r = L.actParse(lines.join('\n'));
  assert.strictEqual(r.items.length, 200); assert.strictEqual(r.more, 30); assert.strictEqual(r.items[0].id, 'i30'); assert.strictEqual(r.items[199].id, 'i229');
});
t('actParse 깨진 줄·빈 입력·문자열 아닌 입력', () => {
  const r = L.actParse(['{깨짐', '', al('pre', 'a', 'Bash'), '{"v":1'].join('\n'));
  assert.strictEqual(r.items.length, 1);
  for (const v of [null, undefined, 5, {}, [], '']) assert.deepStrictEqual(L.actParse(v), { items: [], more: 0 });
});
t('actParse 512KB 초과는 뒤쪽만 읽고 첫 줄은 버린다', () => {
  const pad = al('pre', 'old', 'Bash', { sum: 'x'.repeat(100) }); const lines = []; let len = 0;
  while (len < L.ACT_TEXT_MAX + 5000) { const l = pad.replace('old', 'o' + lines.length); lines.push(l); len += l.length + 1; }
  lines.push(al('pre', 'newest', 'Read'));
  const r = L.actParse(lines.join('\n'));
  assert.ok(r.items.length > 0 && r.items.length <= 200); assert.strictEqual(r.items[r.items.length - 1].id, 'newest');
  assert.ok(!r.items.some((x) => x.id === 'o0'));
});

// ---- termPeek (터미널 미리보기) ----
const PEEK_BORDER = '─'.repeat(40);
const peek = (lines, n) => L.termPeek({ lines, cursorY: 0, rows: lines.length }, n).lines;
t('termPeek 입력줄 상자가 있으면 그 위 줄들만 고른다', () => {
  assert.deepStrictEqual(peek(['첫 줄', '둘째 줄   ', '', '셋째 줄', PEEK_BORDER, '> ', PEEK_BORDER, '  가상 상태 줄']), ['첫 줄', '둘째 줄', '', '셋째 줄']);
});
t('termPeek 상자가 없으면 화면 마지막 줄에서 올라간다(맨 아래 빈 줄은 건너뜀)', () => {
  assert.deepStrictEqual(peek(['가', '나', '', '', '']), ['가', '나']);
  assert.deepStrictEqual(peek(['가', PEEK_BORDER, '나']), ['가', PEEK_BORDER, '나']); // 경계선이 하나뿐이면 상자가 아니다
});
t('termPeek 경계선 사이가 0줄이거나 30줄 초과면 상자가 아니다', () => {
  assert.deepStrictEqual(peek(['가', PEEK_BORDER, PEEK_BORDER, '나']), ['가', PEEK_BORDER, PEEK_BORDER, '나']);
  const big = ['위', PEEK_BORDER].concat(Array(31).fill('칸'), [PEEK_BORDER]);
  assert.strictEqual(peek(big, 20).length, 20);
  const ok = ['위', PEEK_BORDER].concat(Array(30).fill('칸'), [PEEK_BORDER]);
  assert.deepStrictEqual(peek(ok), ['위']);
});
t('termPeek 빈 화면·빈 줄 줄이기·maxLines', () => {
  assert.deepStrictEqual(peek(['', '  ', '']), []);
  assert.deepStrictEqual(peek(['', '', '가', '', '', '', '나', '']), ['가', '', '나']);
  const many = Array.from({ length: 30 }, (_, i) => '줄' + i);
  assert.deepStrictEqual(peek(many, 3), ['줄27', '줄28', '줄29']);
  assert.strictEqual(peek(many).length, 8); assert.strictEqual(peek(many, 99).length, 20); assert.strictEqual(peek(many, 0).length, 8); assert.strictEqual(peek(many, 2.5).length, 8);
});
t('termPeek 200자 자름과 나쁜 글자 제거', () => {
  const r = peek(['가'.repeat(300), 'a‮b​c\t d']);
  assert.strictEqual([...r[0]].length, 200); assert.strictEqual(r[1], 'abc  d');
});

// ---- 작업 중 슬래시 명령 맡아 두기(R45)·모델 바꾸기(R46) ----
t('readModelCmd: `/model <별칭>` 한 줄만, 별칭은 다섯 개', () => {
  assert.deepStrictEqual(L.READ_MODEL_ALIASES, ['default', 'fable', 'opus', 'sonnet', 'haiku']);
  for (const a of L.READ_MODEL_ALIASES) assert.strictEqual(L.readModelCmd('/model ' + a), a);
  assert.strictEqual(L.readModelCmd('  /model Sonnet  '), 'sonnet');
  for (const bad of ['/model', '/model gpt', '/model sonnet now', '/model sonnet\n/clear', '/models sonnet', 'model sonnet', '/model claude-opus-5-5', '', null]) assert.strictEqual(L.readModelCmd(bad), null, String(bad));
});
t('cmdHoldAdd: 허용 목록의 명령만, /exit 은 거부, 다섯 개까지, 모델 바꾸기는 목록 밖에서 받는다', () => {
  const items = [{ name: 'clear', kind: 'builtin' }, { name: 'compact', kind: 'builtin' }, { name: 'exit', kind: 'builtin' }, { name: 'recall', kind: 'skill' }, { name: 'model', kind: 'skill' }];
  assert.deepStrictEqual(L.cmdHoldAdd([], '/compact', items), { ok: true, list: ['/compact'] });
  assert.deepStrictEqual(L.cmdHoldAdd(['/compact'], '/recall 지난번 일', items), { ok: true, list: ['/compact', '/recall 지난번 일'] });
  assert.strictEqual(L.cmdHoldAdd([], '/exit', items).reason, 'cmdexit');
  assert.strictEqual(L.cmdHoldAdd([], '/nope', items).reason, 'slash-unknown');
  assert.strictEqual(L.cmdHoldAdd([], '/compact', null).reason, 'slash-unknown');
  assert.strictEqual(L.cmdHoldAdd([], '/model', items).reason, 'slash-unknown'); // 인자 없는 /model(선택 창)은 목록에 있어도 막는다(SLASH_BLOCK)
  assert.strictEqual(L.cmdHoldAdd([], '/config', items).reason, 'slash-unknown');
  assert.deepStrictEqual(L.cmdHoldAdd([], '/recall https://a.b/c\n\n그리고 정리해줘', items), { ok: true, list: ['/recall https://a.b/c\n\n그리고 정리해줘'] }); // 여러 줄 슬래시 글도 맡는다(R8)
  assert.strictEqual(L.cmdHoldAdd([], '/nope\n더', items).reason, 'slash-unknown'); assert.strictEqual(L.cmdHoldAdd([], '/exit\n더', items).reason, 'cmdexit');
  assert.strictEqual(L.cmdHoldAdd([], '안녕', items).reason, 'invalid');
  assert.strictEqual(L.cmdHoldAdd([], '/clear/x', items).reason, 'invalid');
  assert.deepStrictEqual(L.cmdHoldAdd([], '/model haiku', []), { ok: true, list: ['/model haiku'] });
  const five = ['/clear', '/clear', '/clear', '/clear', '/clear'];
  assert.strictEqual(L.cmdHoldAdd(five, '/compact', items).reason, 'cmdmax');
  assert.strictEqual(L.READ_CMD_HOLD_MAX, 5);
});
t('readModelPending: 새 별칭이 이름에 보일 때까지, 30분까지. 기본값은 기다림으로 보지 않는다', () => {
  const now = 1e12;
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'opus', now + 1000), true);
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'sonnet', now + 1000), false);
  assert.strictEqual(L.readModelPending({ alias: 'default', from: 'opus', at: now }, 'opus', now + 1000), false); // 기본값은 무엇으로 풀리는지 모른다
  assert.strictEqual(L.readModelPending({ alias: 'sonnet', from: 'opus', at: now }, 'opus', now + L.READ_MODEL_PENDING_MS + 1), false);
  assert.strictEqual(L.readModelPending({ alias: 'gpt', from: 'opus', at: now }, 'opus', now), false);
  assert.strictEqual(L.readModelPending(null, 'opus', now), false);
});
t('readModelAskKept: 모델 바꾸기 확인 카드에서 바꾸기만 허락이고, 취소·직접 입력·대화로 답하기면 기다림 표시를 지운다', () => {
  const yes = [{ q: 0, labels: [0], other: '' }]; const no = [{ q: 0, labels: [1], other: '' }];
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', yes), false);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', no), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'answer', [{ q: 0, labels: [], other: '잠깐' }]), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'chat', []), true);
  assert.strictEqual(L.readModelAskKept('model-0123abcd', 'terminal', []), false, '터미널로 넘기면 결과를 모른다');
  assert.strictEqual(L.readModelAskKept('toolu_01abc', 'answer', no), false, '다른 질문 카드는 건드리지 않는다');
  assert.strictEqual(L.readModelAskKept(null, 'chat', []), false);
  const core = srcText('renderer/renderer-core.js');
  assert.ok(core.includes('if (Lib.readModelAskKept(askId, action, picks) && readModelWant.delete(id) && id === readCurId) { readModelSig = \'\'; renderReadModel(readModelName); }'), '취소하면 렌더러가 기다림 표시를 지운다');
});
t('read:send 는 `/model <별칭>` 만 명령 목록 밖에서 받고, 작업 중 명령은 렌더러가 맡아 평소 길로 보낸다', () => {
  const main = srcText('main/read-send.js');
  assert.ok(/const modelPick = L\.readModelCmd\(c\.text\) !== null;/.test(main));
  assert.ok(/\(!modelPick && !L\.slashAllowed\(slash, cmdItemsOf\(w\)\)\)/.test(main));
  assert.ok(/L\.readForceOk\(scan, sc\) && arg\.auto !== true\) return readSendChecked/.test(main), '앱이 맡아 둔 명령을 보낼 때는 터미널 입력줄의 글을 지우지 않는다');
  assert.ok(/if \(auto === true\) a\.auto = true;/.test(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8')));
  const rr = srcText('renderer/renderer-read.js');
  assert.ok(/if \(readCmdHoldTry\(\)\) return;/.test(rr));
  const send = rr.slice(rr.indexOf('async function readCmdSend('), rr.indexOf('function readCmdTick('));
  assert.ok(/window\.maru\.readSend\(id, text, undefined, undefined, auto === true\)/.test(send) && !/readSendBusy|term\.write|TUI\.write/.test(send), '맡아 둔 명령은 평소 길(read:send)로만 보낸다');
  for (const k of ['read.hold.tag.busy', 'read.input.cmdhold', 'read.input.cmdheld', 'read.input.modelheld', 'read.input.cmdexit', 'read.input.cmdmax', 'read.input.cmdgiveup', 'read.model.foot', 'read.model.list', 'read.model.pend']) for (const l of ['ko', 'en']) assert.ok(I.t(l, k) !== k, l + ' ' + k);
  for (const a of L.READ_MODEL_ALIASES) for (const l of ['ko', 'en']) assert.ok(I.t(l, 'read.model.d.' + a) !== 'read.model.d.' + a);
});
