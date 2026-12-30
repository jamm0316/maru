'use strict';
// 터미널 메뉴·멈추기·질문 카드·지난 대화·mermaid·main·renderer 조각 맞춤
const { assert, L, I, fs, path, t, srcText, LIB_PARTS, RENDERER_PARTS, MAIN_PARTS, tl, permBash, APP_DIR } = require('./helpers');
t('termPeek 잘못된 모양은 빈 줄 목록', () => {
  for (const v of [null, undefined, 5, 'x', {}, { lines: 'x' }, { lines: [] }, { lines: ['가', 5] }, { lines: Array(1001).fill('a') }]) assert.deepStrictEqual(L.termPeek(v), { lines: [] });
});
// ---- termMenu (터미널의 선택 창) ----
const MB = '─'.repeat(48);
const mbMenu = (o) => ['이전 출력', MB, ' 제목 줄', '', ' 설명 첫 줄', ' 설명 둘째 줄', '', ...o, '', ' Enter to confirm · Esc to close'];
const mbOpts = [' ❯ Apply (all models)', '   Apply (Sonnet 5.5 only)', '   Keep 1M'];
t('termMenu 예 화면을 읽는다', () => {
  const r = L.termMenu({ lines: mbMenu(mbOpts) });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.cur, 0);
  assert.deepStrictEqual(r.opts, ['Apply (all models)', 'Apply (Sonnet 5.5 only)', 'Keep 1M']);
  assert.deepStrictEqual(r.head, ['제목 줄', '', '설명 첫 줄', '설명 둘째 줄']);
  assert.strictEqual(r.foot, 'Enter to confirm · Esc to close');
  assert.strictEqual(L.termMenuSig(r), r.head.join('\n') + '\n\n' + r.opts.join('\n'));
});
t('termMenu ❯ 가 둘째 줄이어도 읽는다', () => {
  const r = L.termMenu({ lines: mbMenu(['   가', ' ❯ 나', '   다']) });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.cur, 1);
});
t('termMenu 어긋나면 거부한다', () => {
  const no = (lines) => assert.deepStrictEqual(L.termMenu({ lines }), { ok: false });
  no(mbMenu(mbOpts).slice(0, -1).concat([' Esc to cancel · Tab to amend']));
  no(mbMenu([' ❯ 1. Yes', '   2. No']));
  no(mbMenu(['   가', '   나']));
  no(mbMenu([' ❯ 가', ' ❯ 나']));
  no(mbMenu([' ❯ 가']));
  no(mbMenu(Array.from({ length: 10 }, (_, i) => (i ? '   ' : ' ❯ ') + '선택' + i)));
  no(mbMenu([' ❯ 가', '  나', '   다']));
  no(mbMenu(mbOpts).concat([MB, '> ', MB]).map((l, i, a) => (i === a.length - 4 ? ' Enter to confirm' : l)));
  no(mbMenu(mbOpts).slice(2));
  no(mbMenu([' ❯ 같은', '   같은']));
  no(mbMenu([' ❯ ' + '가'.repeat(121), '   나']));
  no(mbMenu([' ❯ 가', '   나', MB]));
});
t('termMenu 권한 확인 문구·번호 모양·바닥 줄 위치·상자 테두리를 거부한다', () => {
  const no = (lines) => assert.deepStrictEqual(L.termMenu({ lines }), { ok: false });
  no(['위', MB, ' Do you want to proceed?', '', ' ❯ Yes', '   No', '', ' Enter to confirm · Esc to close']);
  no(mbMenu([' ❯ Yes, and don\'t ask again', '   No']));
  no(mbMenu([' ❯ (1) Yes', '   (2) No']));
  no(mbMenu([' ❯ １ Yes', '   ２ No']));
  no(mbMenu([' ❯ 1 Yes', '   2 No']));
  no(mbMenu(mbOpts).slice(0, -1).concat([' Press Enter to confirm']));
  no(['╰' + '─'.repeat(30) + '╯', ' 제목', '', ' ❯ 가', '   나', '', ' Enter to confirm']);
  assert.strictEqual(L.termMenu({ lines: mbMenu(mbOpts) }).ok, true);
});
// 큰 세션 이어 열기 창(2026-12-21 실제 화면): 번호 선택지·소문자 바닥 줄·Don't ask again 을 이 창에서만 읽는다
const RESUME = ['이전 답변', MB, ' This session is 2h 24m old and 324.1k tokens.', '', ' Resuming the full session uses a lot of your usage limits. Resuming from a summary uses less.', '',
  ' ❯ 1. Resume from summary (instant, recommended)', '   2. Resume full session as-is', '   3. Don\'t ask again', '', ' enter to confirm · esc to cancel', ''];
t('termMenu 큰 세션 이어 열기 창을 읽는다', () => {
  const r = L.termMenu({ lines: RESUME });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.cur, 0);
  assert.deepStrictEqual(r.opts, ['1. Resume from summary (instant, recommended)', '2. Resume full session as-is', '3. Don\'t ask again']);
  assert.strictEqual(r.head[0], 'This session is 2h 24m old and 324.1k tokens.');
  assert.strictEqual(r.foot, 'enter to confirm · esc to cancel');
  const r2 = L.termMenu({ lines: RESUME.map((l) => l.replace(' ❯ 1.', '   1.').replace('   2.', ' ❯ 2.')) });
  assert.strictEqual(r2.ok, true); assert.strictEqual(r2.cur, 1); assert.strictEqual(L.termMenuSig(r), L.termMenuSig(r2));
  assert.strictEqual(L.termPerm({ lines: RESUME }).ok, false);
});
t('termMenu 번호 선택지는 이름 아는 창에서만, 이어진 번호일 때만 읽는다', () => {
  const no = (lines) => assert.deepStrictEqual(L.termMenu({ lines }), { ok: false });
  no(RESUME.map((l) => l.replace('This session is 2h 24m old and 324.1k tokens.', '제목 줄')));
  no(RESUME.map((l) => l.replace('This session is', 'Do you want: This session is')));
  no(RESUME.map((l) => l.replace('3. Don', '4. Don')));
  no(RESUME.map((l) => l.replace('   2. Resume full session as-is', '   Resume full session as-is')));
  no(RESUME.slice(2));
  no(mbMenu([' ❯ 1. Yes', '   2. No']).map((l) => l.replace('Enter to confirm', 'enter to confirm')));
});
t('termMenuSig 머리글이 다르면 sig 도 다르다', () => {
  const a = L.termMenu({ lines: mbMenu(mbOpts) });
  const b = L.termMenu({ lines: mbMenu(mbOpts).map((l) => l.replace('제목 줄', '다른 제목')) });
  assert.ok(a.ok && b.ok && L.termMenuSig(a) !== L.termMenuSig(b));
});
const SV = (over = {}) => {
  const lines = over.lines || ['● How is Claude doing this session? (optional)', '  1: Bad    2: Fine   3: Good   0: Dismiss', '', MB, over.input || '❯ ', MB];
  return { lines, plain: lines.slice(), cursorX: 2, cursorY: lines.indexOf(MB) + 1, rows: lines.length, cols: 80 };
};
t('termSurvey 평점 질문 줄을 읽는다', () => {
  const r = L.termSurvey(SV());
  assert.strictEqual(r.ok, true); assert.strictEqual(r.q, 'How is Claude doing this session? (optional)');
  assert.deepStrictEqual(r.opts, [{ key: '1', label: 'Bad' }, { key: '2', label: 'Fine' }, { key: '3', label: 'Good' }, { key: '0', label: 'Dismiss' }]);
  assert.strictEqual(r.sig, r.q + '\n1:Bad\n2:Fine\n3:Good\n0:Dismiss');
});
t('termSurvey 어긋나면 거부한다', () => {
  const no = (s) => assert.deepStrictEqual(L.termSurvey(s), { ok: false });
  no(SV({ input: '❯ 안녕' }));
  const l = ['● 질문', '  1: Bad    2: Fine', '  1: Bad    2: Fine', '', MB, '❯ ', MB];
  no(SV({ lines: l }));
  no(SV({ lines: ['● 질문', '  1: Bad', '', MB, '❯ ', MB] }));
  no(SV({ lines: ['● 질문', '  1: Bad    1: Fine', '', MB, '❯ ', MB] }));
  no(SV({ lines: ['  1: Bad    2: Fine', '', MB, '❯ ', MB] }));
  no(SV({ lines: ['● 질문', '  1: Bad    2: Fine    끝', '', MB, '❯ ', MB] }));
  no(SV({ lines: ['● Do you want to proceed?', '  1: Bad    2: Fine', '', MB, '❯ ', MB] }));
  no(SV({ lines: ['● 질문', '', MB, '❯ ', MB] }));
  for (const v of [null, undefined, 5, {}, { lines: 'x' }, { lines: ['a'], plain: 5 }]) no(v);
});
t('main: 선택 창·평점 질문 쓰기 길은 방향키·Enter·숫자 키만 쓴다(원문 고정)', () => {
  const src = srcText('main.js');
  const a = src.indexOf("ipcMain.handle('read:menu-pick'"); const b = src.indexOf("ipcMain.handle('read:survey-pick'"); const c = src.indexOf('\n});\n', b) + 4; // 평점 질문 처리기의 끝
  assert.ok(a > 0 && b > a && c > b);
  const menu = src.slice(a, b); const survey = src.slice(b, c);
  assert.ok(!/'\\x1b'/.test(menu) && !/'\\x1b'/.test(survey), 'Esc 단독 쓰기 없음');
  assert.ok(menu.indexOf('menuPickBlock(w, term)', menu.indexOf('menuSettle(')) > 0 && menu.indexOf('menuPickBlock(w, term)', menu.indexOf('menuSettle(')) < menu.indexOf("TUI.write(w, '\\r'"), 'Enter 앞에 menuPickBlock');
  assert.ok(/if \(SMOKE \|\| TEST_UI/.test(menu) && /if \(SMOKE \|\| TEST_UI/.test(survey), '시험 모드 거부');
  assert.ok(!/'\\r'/.test(survey) && /TUI\.write\(w, key, 'rate', term\)/.test(survey), '평점 길은 Enter 없이 key 한 글자');
  assert.ok(/cx\.hooked !== true/.test(src.slice(src.indexOf('function menuPickBlock'), a)), '훅 없는 세션 거부');
});
t('평점 질문은 늘 닫는다: 세션 환경에 공식 끄기 설정, 그래도 뜨면 앱이 0 을 넣고 작업 중에도 막지 않는다', () => {
  for (const sv of [undefined, { CLAUDE_CONFIG_DIR: '/tmp/x', MARU_SPACE: 'company/acme' }]) assert.strictEqual(L.ptyEnv({ host: { PATH: '/bin' }, ws: null, spaceVars: sv }).CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY, '1');
  const src = srcText('main.js');
  const blk = src.slice(src.indexOf('function menuPickBlock'), src.indexOf('async function menuSettle'));
  assert.ok(blk.indexOf("if (survey === true) return '';") > blk.indexOf("return 'waiting'") && blk.indexOf("if (survey === true) return '';") < blk.indexOf("return 'busy'"), '평점은 waiting 은 막고 busy 앞에서 통과');
  assert.ok(src.includes("if (pb.ok && pb.why === 'same') { try { TUI.write(w, '\\x7f', 'rate', term)"), '질문이 먼저 닫혀 남은 숫자는 지운다');
  const b = src.indexOf("ipcMain.handle('read:survey-pick'"); const survey = src.slice(b, src.indexOf('\n});\n', b));
  assert.ok(!survey.includes('menuSettle(') && (survey.match(/menuPickBlock\(w, term, true\)/g) || []).length === 2, '평점 길은 가라앉기를 기다리지 않는다');
  const r = srcText('renderer/renderer-core.js');
  assert.ok(/readSurveyPick\(id, '0', m\.sig\)/.test(r) && /readSurveyAutoN >= 3\) return false/.test(r) && /m\.kind === 'survey' && !readDevSurvey && readSurveyAuto\(m\)/.test(r));
});
t('termMenu 잘못된 모양의 입력은 예외 없이 거부한다', () => {
  for (const v of [null, undefined, 5, 'x', {}, { lines: 'x' }, { lines: [] }, { lines: ['가', 5] }, { lines: Array(1001).fill('a') }]) assert.deepStrictEqual(L.termMenu(v), { ok: false });
  assert.strictEqual(L.termMenuSig(null), '');
});
t('main: act:get 은 talk:get 과 같은 폴더·보통 파일·크기 검사를 거치고 작업 공간 정리에 act 파일이 들어 있다', () => {
  const main = srcText('main.js');
  const a = main.slice(main.indexOf('async function readAct'), main.indexOf("ipcMain.handle('act:get'"));
  assert.ok(a.includes('STATE_DIR(w.space)') && a.includes('actFileOf(sid, w.space)') && a.includes('isFile()') && a.includes('O_NONBLOCK') && a.includes('O_NOFOLLOW') && a.includes('L.ACT_FILE_MAX') && a.includes('talkKey(sid'));
  assert.ok(main.includes("ipcMain.handle('act:get'") && main.includes('wsFrom(e, arg.id)'));
  assert.ok(main.includes('[talkFileOf(sid, sp), act, ') && main.includes("name.endsWith('.files.lock') ? TALK_MAX_AGE_MS") && main.includes("name.endsWith('.act.jsonl') || name.endsWith('.act-past.jsonl') || name.endsWith('.act.lock') || name.endsWith('.files.jsonl') || name.endsWith('.files.lock') || name.endsWith('.subs')"));
  assert.ok(require('fs').readFileSync(require('path').join(APP_DIR, 'preload.js'), 'utf8').includes("ipcRenderer.invoke('act:get'"));
});
t('main·렌더러가 쓰는 lib 함수는 모두 내보낸다(빠지면 그 길이 오류로 끝난다)', () => {
  const miss = (file, re) => [...new Set([...srcText(file).matchAll(re)].map((m) => m[1]))].filter((n) => L[n] === undefined);
  assert.deepStrictEqual(miss('main.js', /\bL\.([A-Za-z_][A-Za-z0-9_]*)/g), []);
  assert.deepStrictEqual(miss('renderer/renderer.js', /\bLib\.([A-Za-z_][A-Za-z0-9_]*)/g), []);
});
t('Esc 로 멈추기: stopKeyShown·stopScreenState 화면 판독', () => {
  const B = '─'.repeat(40);
  const mk = (lines, cursorY, extra) => ({ lines, plain: lines.slice(), cursorX: 2, cursorY, rows: lines.length, cols: 80, ...extra });
  const busy = mk(['앞선 출력', '✻ 작업 중… (12s · esc to interrupt)', '', B, '❯ ', B, '  ? for shortcuts'], 4);
  assert.deepStrictEqual(L.stopScreenState(busy), { box: 'empty', key: true, any: true });
  assert.strictEqual(L.stopKeyShown(busy.lines, 3, 5), true);
  const bottom = mk(['앞선 출력', B, '❯ ', B, '  esc to interrupt'], 2);
  assert.deepStrictEqual(L.stopScreenState(bottom), { box: 'empty', key: true, any: true });
  const idle = mk(['앞선 출력', '', B, '❯ ', B, '  ? for shortcuts'], 3);
  assert.deepStrictEqual(L.stopScreenState(idle), { box: 'empty', key: false, any: false });
  const far = ['esc to interrupt', ...Array(12).fill('x'), B, '❯ ', B];
  assert.strictEqual(L.stopKeyShown(far, 13, 15), false); // 상자 밖이어도 너무 멀면(경계선 위 10줄 밖) 가까운 줄만 보는 판독은 보지 않는다
  assert.strictEqual(L.stopKeyAnywhere(far, 13, 15), true); // 멈춤 확인("사라졌다")은 상자 밖 모든 줄을 본다
  assert.strictEqual(L.stopKeyAnywhere(['x', B, '❯ esc to interrupt', B], 1, 3), false); // 상자 안의 글은 보지 않는다
  assert.strictEqual(L.stopKeyAnywhere(['x', B, '❯ ', B, 'y'], 1, 3), false);
  assert.strictEqual(L.stopKeyAnywhere(['x', B, '❯ ', B], 'a', 3), true); assert.strictEqual(L.stopKeyAnywhere(null, 1, 3), true); // 모르면 있는 것으로
  const farIdle = mk(['대화: esc to interrupt 가 뜨면', ...Array(12).fill('x'), B, '❯ ', B], 14); // 먼 줄에 낱말이 남아 있다
  assert.deepStrictEqual(L.stopScreenState(farIdle), { box: 'empty', key: false, any: true });
  assert.strictEqual(L.stopKeyShown(['x', B, '❯ esc to interrupt', B], 1, 3), false); // 상자 안의 글은 보지 않는다
  for (const x of [null, undefined, 5, 'x', {}]) { assert.strictEqual(L.stopKeyShown(x, 0, 1), false); assert.deepStrictEqual(L.stopScreenState(x), { box: 'none', key: false }); }
  assert.strictEqual(L.stopKeyShown(['a', 'b'], 'x', 1), false);
  // 상자 안에 글이 있으면 filled(여러 줄 포함)
  const filled = mk(['앞선 출력', '', B, '❯ 되돌아온 글', B, '  ? for shortcuts'], 3, { cursorX: 9 });
  assert.deepStrictEqual(L.stopScreenState(filled), { box: 'filled', key: false, any: false });
  const multi = mk(['출력', B, '❯ 첫 줄', '  둘째 줄', B], 3, { cursorX: 6 });
  assert.deepStrictEqual(L.stopScreenState(multi), { box: 'filled', key: false, any: false });
  // 흐린 글자(plain 이 비어 있음)는 비어 있는 것으로 본다
  const ghost = mk(['출력', B, '❯ 추천 글', B], 2); ghost.plain = ['출력', B, '❯ ', B];
  assert.strictEqual(L.stopScreenState(ghost).box, 'empty');
  // 선택 창 흔적이 있으면 none
  const choice = mk(['❯ 1. 예', '  2. 아니오', B, '❯ ', B], 3);
  assert.strictEqual(L.stopScreenState(choice).box, 'none');
  assert.strictEqual(L.stopScreenState(mk(['출력', '❯ '], 1)).box, 'none'); // 경계선 없음
});
t('Esc 로 멈추기: stopVerdict·stopConfirmVerdict', () => {
  const base = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'busy', rawState: 'busy', recAt: 2000, startAt: 1000, openPreAge: Infinity, precompact: false };
  assert.deepStrictEqual(L.stopVerdict(base), { ok: true });
  const no = (p, why) => assert.deepStrictEqual(L.stopVerdict({ ...base, ...p }), { ok: false, reason: why }, JSON.stringify(p));
  no({ hasTerm: false }, 'nosession'); no({ cc: false }, 'nosession'); no({ hooked: false }, 'nosession');
  no({ knownName: '' }, 'notclaude'); no({ procName: 'zsh' }, 'notclaude'); no({ procName: 'node' }, 'notclaude');
  no({ ux: 'waiting' }, 'waiting'); no({ rawState: 'waiting' }, 'waiting'); no({ ux: 'waiting', rawState: 'busy', openPreAge: 99999 }, 'waiting');
  no({ ux: 'idle' }, 'not-busy'); no({ rawState: 'idle' }, 'not-busy'); no({ precompact: true }, 'not-busy');
  no({ recAt: 500 }, 'first'); no({ recAt: NaN }, 'first');
  no({ openPreAge: 2999 }, 'busy-tool'); no({ openPreAge: 0 }, 'busy-tool'); assert.strictEqual(L.stopVerdict({ ...base, openPreAge: 3000 }).ok, true);
  no({ openPreAge: NaN }, 'busy-noact'); no({ openPreAge: undefined }, 'busy-noact');
  for (const x of [null, undefined, 5, 'x', []]) assert.strictEqual(L.stopVerdict(x).ok, false);
  assert.doesNotThrow(() => L.stopVerdict({ get hasTerm() { throw new Error('x'); } }));
  const s = { elapsedMs: 100, state: { box: 'empty', key: false, any: false }, sameWs: true, sameTerm: true, ptyInN: 5, writeInN: 5 };
  const v = (p) => L.stopConfirmVerdict({ ...s, ...p });
  assert.deepStrictEqual(v({}), { act: 'done', box: 'empty' });
  assert.deepStrictEqual(v({ state: { box: 'filled', key: false, any: false } }), { act: 'done', box: 'filled' });
  assert.deepStrictEqual(v({ state: { box: 'empty', key: true, any: true } }), { act: 'wait' });
  assert.deepStrictEqual(v({ state: { box: 'empty', key: false, any: true } }), { act: 'wait' }); // 가까운 줄에는 없어도 먼 줄에 남아 있으면 확인하지 않는다
  assert.deepStrictEqual(v({ state: { box: 'empty', key: false, any: true }, elapsedMs: 2000 }), { act: 'fail', why: 'timeout' });
  assert.deepStrictEqual(v({ state: { box: 'empty', key: false } }), { act: 'wait' }); // any 를 모르면 확인하지 않는다
  assert.deepStrictEqual(v({ state: { box: 'none', key: false } }), { act: 'wait' });
  assert.deepStrictEqual(v({ state: null }), { act: 'wait' });
  assert.deepStrictEqual(v({ state: null, elapsedMs: 2000 }), { act: 'fail', why: 'timeout' });
  assert.deepStrictEqual(v({ sameWs: false }), { act: 'fail', why: 'workspace' });
  assert.deepStrictEqual(v({ sameTerm: false }), { act: 'fail', why: 'pty' });
  assert.deepStrictEqual(v({ ptyInN: 6 }), { act: 'fail', why: 'input' });
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.stopConfirmVerdict(x).act, 'fail');
});
t('Esc 로 멈춘 뒤: stopValid·stoppedCtx·readCanSendStopped', () => {
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, bracketed: true, ux: 'busy', rawState: 'busy', bg: 0, recAt: 2000, startAt: 1000, inN: 7, quietMs: 1500, dirty: false, precompact: false };
  const stop = { okAt: 3000, inN: 7, sameTerm: true };
  assert.strictEqual(L.stopValid(ctx, stop), true);
  assert.strictEqual(L.stopValid({ ...ctx, recAt: 3000 }, stop), true); // 같은 시각은 유효
  assert.strictEqual(L.stopValid({ ...ctx, recAt: 3001 }, stop), false); // 새 상태 기록
  assert.strictEqual(L.stopValid({ ...ctx, inN: 8 }, stop), false); // 다른 입력
  assert.strictEqual(L.stopValid(ctx, { ...stop, sameTerm: false }), false); // 다른 pty
  assert.strictEqual(L.stopValid(ctx, { ...stop, okAt: 0 }), false); assert.strictEqual(L.stopValid(ctx, null), false);
  assert.strictEqual(L.stopValid({ ...ctx, rawState: 'idle' }, stop), false);
  assert.strictEqual(L.stopValid({ ...ctx, recAt: NaN }, stop), false);
  assert.strictEqual(L.stoppedCtx(ctx, stop).ux, 'idle'); assert.strictEqual(L.stoppedCtx(ctx, stop).rawState, 'busy');
  assert.strictEqual(L.stoppedCtx(ctx, null), ctx); assert.strictEqual(L.stoppedCtx(ctx, { ...stop, inN: 1 }), ctx);
  assert.strictEqual(L.readCanSend(ctx).ok, false); // 기존 판정은 busy 로 막는다(본문은 그대로)
  const r = (p, st) => L.readCanSendStopped({ ...ctx, ...p }, st || stop);
  assert.deepStrictEqual(r({}), { ok: true });
  assert.deepStrictEqual(r({}, { ...stop, inN: 1 }), { ok: false, reason: 'stop-invalid' });
  assert.deepStrictEqual(r({ ux: 'waiting' }), { ok: false, reason: 'waiting' }); assert.deepStrictEqual(r({ rawState: 'waiting' }), { ok: false, reason: 'stop-invalid' });
  assert.deepStrictEqual(r({ bg: 2 }), { ok: false, reason: 'busy' }); assert.deepStrictEqual(r({ precompact: true }), { ok: false, reason: 'busy' });
  assert.deepStrictEqual(r({ procName: 'zsh' }), { ok: false, reason: 'notclaude' }); assert.deepStrictEqual(r({ knownName: '' }), { ok: false, reason: 'notclaude' });
  assert.deepStrictEqual(r({ bracketed: false }), { ok: false, reason: 'nosession' }); assert.deepStrictEqual(r({ claudeUp: false }), { ok: false, reason: 'nosession' }); assert.deepStrictEqual(r({ hooked: false }), { ok: false, reason: 'nosession' });
  assert.deepStrictEqual(r({ hasTerm: false }), { ok: false, reason: 'nosession' });
  assert.deepStrictEqual(r({ quietMs: 999 }), { ok: false, reason: 'settling' }); assert.deepStrictEqual(r({ quietMs: NaN }), { ok: false, reason: 'settling' });
  assert.deepStrictEqual(r({ dirty: true }), { ok: false, reason: 'draft' });
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.readCanSendStopped(x, stop).ok, false);
  assert.doesNotThrow(() => L.readCanSendStopped({ get hasTerm() { throw new Error('x'); } }, stop));
  // 멈춘 뒤 붙여넣은 글의 판정(firstSendVerdict)은 합성한 ctx(ux idle)로 통과하고, 새 상태 기록이 오면 busy 로 막힌다
  const fv = (c, st) => L.firstSendVerdict({ elapsedMs: 100, now: 1000, pasteAt: 400, lastOutputAt: 500, snapAt: 600, boxOk: true, ctx: L.stoppedCtx(c, st), sameWs: true, sameTerm: true, ptyInN: 7, firstPasteInN: 7 });
  assert.deepStrictEqual(fv(ctx, stop), { act: 'send' });
  assert.strictEqual(fv({ ...ctx, recAt: 3500 }, stop).act, 'fail');
});
t('Esc 로 멈추기: talkLastUserText 와 연결(문자열 검사)', () => {
  const row = (at, role, text, extra) => JSON.stringify({ v: 1, at, role, text, ...extra });
  assert.strictEqual(L.talkLastUserText([row(1, 'assistant', '답'), row(2, 'user', '보낸 글')].join('\n') + '\n', true), '보낸 글');
  assert.strictEqual(L.talkLastUserText([row(1, 'user', '질문'), row(2, 'assistant', '답')].join('\n'), true), null);
  assert.strictEqual(L.talkLastUserText(row(2, 'user', '글', { cut: true }), true), null);
  assert.strictEqual(L.talkLastUserText(row(2, 'user', '글', { lost: true }), true), null);
  assert.strictEqual(L.talkLastUserText(row(2, 'user', '글'), false), null); // 앞이 잘렸을 수 있다
  for (const x of [null, undefined, 5, '', 'x']) assert.strictEqual(L.talkLastUserText(x, true), null);
  assert.strictEqual(L.READ_STOP_ESC, '\x1b'); assert.strictEqual(L.READ_STOP_CLEAR, '\x03');
  const fs = require('fs'); const path = require('path');
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const h0 = main.indexOf("ipcMain.handle('read:stop'"); assert.ok(h0 > 0); const body = main.slice(h0, main.indexOf('\n});\n', h0));
  assert.ok(body.indexOf('stopVerdict') > 0 && body.indexOf('stopVerdict') < body.indexOf('READ_STOP_ESC'), 'Esc 앞에 판정');
  assert.ok(body.indexOf('stopScreenState') < body.indexOf('READ_STOP_ESC'), 'Esc 앞에 화면 확인');
  assert.strictEqual(body.split('READ_STOP_ESC').length - 1, 1, 'Esc 는 한 번만 쓴다'); assert.strictEqual(body.split('READ_STOP_CLEAR').length - 1, 1, 'Ctrl+C 는 한 번만 쓴다');
  assert.ok(body.indexOf('stopClearOk(snap, txt)') > 0 && body.indexOf('stopClearOk(snap, txt)') < body.indexOf('READ_STOP_CLEAR'), 'Ctrl+C 앞에 글 일치 확인');
  assert.ok(/if \(!clean \|\| !txt \|\| !L\.stopClearOk\(snap, txt\)\) return leftover\(\)/.test(body), 'Ctrl+C 는 입력창 빈 표지가 참일 때만');
  assert.ok(body.includes("'stop-queued'") && body.indexOf('queueKeyShown') < body.indexOf('READ_STOP_ESC'), 'Esc 앞에 대기열 확인');
  assert.ok(body.includes("'stop-unsure'") && !body.slice(body.indexOf('READ_STOP_ESC')).includes("'stop-screen'"), 'Esc 를 쓴 뒤의 실패는 stop-unsure(stop-screen 은 아무것도 쓰지 않은 경우만)');
  assert.ok(/return cleared\(true\)[\s\S]*return cleared\(false\)/.test(body), 'Ctrl+C 뒤에는 어떻게 끝나도 restored');
  assert.ok(!/\\x1b'\s*\)|\\x1b"\s*\)/.test(body), '리터럴 Esc 쓰기 없음');
  assert.ok(pre.includes("'read:stop'") && /readStop: \(id, inputClean\)[^\n]*inputClean === true/.test(pre)); assert.ok(ren.includes('window.maru.readStop(id, clean)'));
  for (const k of ['stopped', 'stoprestored', 'stop-draft', 'stop-screen', 'stop-unsure', 'stop-tool', 'stop-queued', 'stop-kept', 'stop-send-screen', 'stop-send-unsent']) for (const lang of I.LANGS) assert.ok(typeof I.STR[lang]['read.input.' + k] === 'string' && I.STR[lang]['read.input.' + k].length > 0, lang + ':' + k);
  assert.strictEqual(I.STR.ko['read.input.stop-queued'], '대기열에 글이 있어 멈추지 않았습니다. 「세션 화면」 카드의 Esc 를 누르면 멈추고 대기열의 글을 보냅니다.');
  assert.strictEqual(I.STR.ko['read.input.stop-kept'], '요청을 멈췄습니다. 보낸 글은 위 대화에 남아 있습니다.');
  for (const k of ['stop-unsure', 'stop-tool', 'stop-queued', 'stop-kept', 'stop-send-screen', 'stop-send-unsent']) assert.ok(!/Claude/i.test(I.STR.ko['read.input.' + k] + I.STR.en['read.input.' + k]), '화면 문구에 제품 이름 없음: ' + k);
  assert.ok(ren.includes("r === 'busy-tool' ? 'stop-tool'") && ren.includes("'stop-kept'") && ren.includes('readDrafts.set(id, back)'));
  assert.ok(/readSendStopped[\s\S]*?const reasonScreen = slash \? 'slash-screen' : 'stop-send-screen'; const reasonUnsent = slash \? 'slash-unsent' : 'stop-send-unsent'/.test(main), '슬래시가 아닌 글에는 슬래시 문구를 쓰지 않는다');
  assert.ok(/wsMenu \|\| menuOpen \|\| updOpen \|\| detailOpen \|\| repOpenId \|\| colDrag[^\n]*\n\s*if \(!readDevStop/.test(ren), '다른 것이 Esc 로 닫히는 상태에서는 멈추기를 부르지 않는다');
  { const mt = main.slice(main.indexOf('function stopCtxOf'), main.indexOf('function subsCountOf')); assert.ok(/talkLastOf\(w\)/.test(mt) && /tl\.at >= w\.ptyStartAt/.test(mt) && /actMissing\(w\)/.test(mt), '활동 기록 파일이 없으면 이 pty 시작 뒤의 대화 기록 줄이 있을 때만 Infinity'); }
  assert.ok(main.includes('function subsCountOf') && (main.match(/L\.ctxWithSubs\(/g) || []).length >= 2, '멈춘 뒤 보내기 판정에 하위 작업 수를 넘긴다');
  assert.ok(main.includes("'readstop'") && /FAKE_READ_SEND = [^\n]*'readstop'/.test(main));
  const cs = srcText('lib.js'); const a = cs.indexOf('function readCanSend(c) {'); assert.ok(a > 0);
});
t('Esc 로 멈추기 점검: 기존 판정 본문 고정, Ctrl+C 앞 글 확인, 대기열, 하위 작업 수', () => {
  const crypto = require('crypto');
  const sha = (f) => crypto.createHash('sha1').update(Function.prototype.toString.call(f)).digest('hex');
  // 기존 판정 본문은 고치지 않는다(Function.prototype.toString 기준 sha1)
  assert.strictEqual(sha(L.readCanSend), '86f208bf4c925060ba24816c7e43753c7660af2f', 'readCanSend 본문이 바뀌었다');
  assert.strictEqual(sha(L.readCanSendFirst), '05250a7c5ce137a3f64d36746bafa6198d6fc425', 'readCanSendFirst 본문이 바뀌었다');
  assert.strictEqual(sha(L.readCanSendBusy), '17e388ff40d13047ef5f9429d375118fd1748723', 'readCanSendBusy 본문이 바뀌었다');
  // Ctrl+C 앞 글 확인: same 일 때만
  const B = '─'.repeat(40);
  const mk = (lines, cursorY, cursorX) => ({ lines, plain: lines.slice(), cursorX, cursorY, rows: lines.length, cols: 80 });
  const one = mk(['출력', B, '❯ 보낸 글', B], 2, 7);
  assert.deepStrictEqual(L.promptBoxCheck(one, '보낸 글'), { ok: true, why: 'same' });
  assert.strictEqual(L.stopClearOk(one, '보낸 글'), true);
  assert.strictEqual(L.stopClearOk(one, '다른 글'), false);
  const multi = mk(['출력', B, '❯ 첫 줄 글이 충분히 길게 이어집니다', '  둘째 줄은 다릅니다', B], 3, 8);
  assert.strictEqual(L.promptBoxCheck(multi, '첫 줄 글이 충분히 길게 이어집니다\n둘째 줄은 이렇습니다').why, 'prefix'); // 여러 줄은 앞머리만 비교한다
  assert.strictEqual(L.stopClearOk(multi, '첫 줄 글이 충분히 길게 이어집니다\n둘째 줄은 이렇습니다'), false);
  const folded = mk(['출력', B, '❯ [Pasted text #1 +12 lines]', B], 2, 8);
  assert.strictEqual(L.promptBoxCheck(folded, '가\n나\n다').why, 'folded');
  assert.strictEqual(L.stopClearOk(folded, '가\n나\n다'), false);
  for (const x of [null, undefined, 5, 'x']) assert.strictEqual(L.stopClearOk(x, '글'), false);
  assert.strictEqual(L.stopClearOk(one, undefined), false); assert.strictEqual(L.stopClearOk(one, ''), false);
  // 대기열 안내 줄이 있으면 queueKeyShown
  const q = ['출력', '  ⎿  Queued: 다음 글 · ctrl+x ctrl+s to send now', B, '❯ ', B, '  esc to interrupt'];
  assert.strictEqual(L.queueKeyShown(q), true);
  assert.strictEqual(L.queueKeyShown(q.filter((x, i) => i !== 1)), false);
  assert.strictEqual(L.queueKeyShown(['대화 글: ctrl+x ctrl+s to send now']), false);
  // 멈춘 턴의 기록은 busy 라 bgCount 가 0 이다: 하위 작업 수를 bg 로 합쳐 readCanSendStopped 가 거부한다
  assert.strictEqual(L.bgCount({ bg: 2, atMs: 1000 }, 'busy', 1500, 60000), 0);
  const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, bracketed: true, ux: 'busy', rawState: 'busy', bg: 0, recAt: 2000, startAt: 1000, inN: 7, quietMs: 1500, dirty: false, precompact: false };
  const stop = { okAt: 3000, inN: 7, sameTerm: true };
  assert.deepStrictEqual(L.readCanSendStopped(L.ctxWithSubs(ctx, 0), stop), { ok: true });
  assert.deepStrictEqual(L.readCanSendStopped(L.ctxWithSubs(ctx, 1), stop), { ok: false, reason: 'busy' });
  assert.deepStrictEqual(L.readCanSendStopped(L.ctxWithSubs(ctx, 3), stop), { ok: false, reason: 'busy' });
  assert.deepStrictEqual(L.readCanSendStopped(L.ctxWithSubs(ctx, NaN), stop), { ok: false, reason: 'busy' }); // 읽지 못하면 거부
  assert.strictEqual(L.ctxWithSubs(ctx, 0), ctx); assert.strictEqual(ctx.bg, 0); // 원본을 바꾸지 않는다
  assert.strictEqual(L.ctxWithSubs({ ...ctx, bg: 5 }, 2).bg, 5);
  assert.strictEqual(L.ctxWithSubs(null, 2), null);
  // 멈춤 확인("사라졌다")은 상자 밖 모든 줄: 먼 줄의 낱말이 남아 있으면 멈추지 않은 것으로 본다
  const far = ['esc to interrupt', ...Array(12).fill('x'), B, '❯ ', B];
  const sf = L.stopScreenState(mk(far, 14, 2));
  assert.deepStrictEqual(sf, { box: 'empty', key: false, any: true });
  assert.strictEqual(L.stopConfirmVerdict({ elapsedMs: 10, state: sf, sameWs: true, sameTerm: true, ptyInN: 1, writeInN: 1 }).act, 'wait');
});
t('세션이 끝났다 판정(readEnded): 모두 만족할 때만, 애매하면 거짓', () => {
  // pty 가 끝난 경우만 참이다(앱은 exec 로 Claude 를 띄우므로 Claude 가 끝나면 pty 도 끝난다)
  const gone = { busyUi: false, launched: true, sawUp: true, exited: true, exitCode: 0 };
  assert.strictEqual(L.readEnded(gone), true);
  assert.strictEqual(L.readEnded({ ...gone, exitCode: 1 }), true); assert.strictEqual(L.readEnded({ ...gone, exitCode: null }), true);
  assert.strictEqual(L.readEnded({ ...gone, exitCode: 127 }), false, '종료 코드 127 은 끝남이 아니다');
  for (const [k, v] of [['busyUi', true], ['busyUi', undefined], ['launched', false], ['sawUp', false], ['sawUp', undefined], ['exited', false], ['exited', undefined]]) assert.strictEqual(L.readEnded({ ...gone, [k]: v }), false, k + '=' + v);
  // "셸이 앞에 있음" 갈래는 없다: 예전 입력(pty 가 살아 있고 셸이 앞)은 모두 거짓
  assert.strictEqual(L.readEnded({ busyUi: false, launched: true, sawUp: true, hasTerm: true, exited: false, shellFront: true, knownName: 'claude', state: 'idle', quietMs: 5000 }), false);
  for (const x of [null, undefined, 5, 'x', {}]) assert.strictEqual(L.readEnded(x), false);
  assert.strictEqual(L.READ_ENDED_QUIET_MS, undefined);
});
t('claudeSeenStep: sawUp 표지는 claudeProc 와 따로 켜진다(awaitClaude 순서·셸의 붙여넣기 모드만 켜진 순서를 실제 입력으로)', () => {
  const ON = '\x1b[?2004h'; const OFF = '\x1b[?2004l';
  // 한 걸음씩 main 의 trackBracketed 와 같이 돌린다: bpStep -> claudeUpAfter -> claudeSeenStep. procName: 그 시점의 포그라운드 이름
  const run = (st0, chunks, { awaitClaude, procName, watchProc = true }) => {
    let st = { tail: '', bracketed: false, awaitClaude, sawOff: false, claudeUp: false, ...st0 }; let seen = { sawUp: false, sawOnSeen: false }; let claudeProc = '';
    for (const [i, c] of chunks.entries()) {
      const n = L.bpStep(st, c); st = { tail: n.tail, bracketed: n.bracketed, awaitClaude, sawOff: n.sawOff, claudeUp: n.claudeUp };
      if (!st.claudeUp && awaitClaude && n.sawOn) st.claudeUp = L.claudeUpAfter({ claudeUp: false, awaitClaude: true, sawOn: true, procName: procName[i] });
      const base = { watchProc, sawUp: seen.sawUp, claudeUp: st.claudeUp, sawOn: n.sawOn, sawOnSeen: seen.sawOnSeen, inWindow: true };
      let s = L.claudeSeenStep({ ...base, claudeProc });
      if (s.tryName) { const p = procName[i]; if (p && !L.isShellProcessName(p)) claudeProc = p; s = L.claudeSeenStep({ ...base, claudeProc }); }
      seen = s;
    }
    return { ...seen, claudeUp: st.claudeUp, claudeProc };
  };
  // awaitClaude: 줄을 받은 셸이 끄고(l) Claude 가 켠다(h): claudeUp 이 참이 되고 claudeProc 도 같이 채워진다 -> sawUp 참
  const a = run({}, [OFF, ON], { awaitClaude: true, procName: ['zsh', 'claude'] });
  assert.strictEqual(a.claudeUp, true); assert.strictEqual(a.sawUp, true); assert.strictEqual(a.claudeProc, 'claude');
  // claudeUp 이 먼저 채워지고 이름은 셸(래퍼)이라 기억하지 못해도 sawUp 은 참(예전에는 거짓으로 남았다)
  const b = run({}, [OFF, ON], { awaitClaude: true, procName: ['zsh', 'bash'] });
  assert.strictEqual(b.claudeUp, true); assert.strictEqual(b.claudeProc, ''); assert.strictEqual(b.sawUp, true);
  // 셸의 붙여넣기 모드 켬만 켜진 순서(awaitClaude 아님, 이름도 셸): 표지는 거짓
  const c = run({}, [ON], { awaitClaude: false, procName: ['zsh'] });
  assert.strictEqual(c.sawUp, false); assert.strictEqual(c.claudeProc, ''); assert.strictEqual(c.sawOnSeen, true);
  const c2 = run({}, [OFF, ON, 'prompt'], { awaitClaude: false, procName: ['zsh', 'zsh', 'zsh'] });
  assert.strictEqual(c2.sawUp, false);
  // awaitClaude 가 아니어도 켬을 본 뒤 Claude 이름을 기억하면 참(다음 출력에 이름을 다시 본다)
  const d = run({}, [ON, 'x'], { awaitClaude: false, procName: ['bash', 'claude'] });
  assert.strictEqual(d.claudeProc, 'claude'); assert.strictEqual(d.sawUp, true);
  // 앱이 claude 실행 줄을 쓰지 않았으면(watchProc 거짓) 늘 거짓
  const e = run({}, [OFF, ON], { awaitClaude: true, procName: ['zsh', 'claude'], watchProc: false });
  assert.strictEqual(e.sawUp, false); assert.strictEqual(e.sawOnSeen, false);
  // 한 번 참이면 유지, 이름 읽기는 시간 창 안에서만
  assert.strictEqual(L.claudeSeenStep({ watchProc: true, sawUp: true, claudeUp: false, claudeProc: '', sawOn: false, sawOnSeen: false, inWindow: false }).sawUp, true);
  assert.strictEqual(L.claudeSeenStep({ watchProc: true, sawUp: false, claudeUp: false, claudeProc: '', sawOn: true, sawOnSeen: false, inWindow: false }).tryName, false);
  assert.strictEqual(L.claudeSeenStep({ watchProc: true, sawUp: false, claudeUp: false, claudeProc: '', sawOn: true, sawOnSeen: false, inWindow: true }).tryName, true);
  assert.strictEqual(L.claudeSeenStep({ watchProc: true, sawUp: false, claudeUp: false, claudeProc: 'claude', sawOn: true, sawOnSeen: true, inWindow: true }).tryName, false);
  for (const x of [null, undefined, 5, {}]) assert.strictEqual(L.claudeSeenStep(x).sawUp, false);
  // 표지 없는 종료(sawUp 거짓)·종료 코드 127 은 끝남이 아니다
  assert.strictEqual(L.readEnded({ busyUi: false, launched: true, sawUp: c.sawUp, exited: true, exitCode: 0 }), false);
  assert.strictEqual(L.readEnded({ busyUi: false, launched: true, sawUp: a.sawUp, exited: true, exitCode: 0 }), true);
  const main = srcText('main.js');
  assert.ok(main.includes('function markClaudeSeen(w, sawOn)') && main.includes('L.claudeSeenStep(') && /markClaudeSeen\(w, false\); return true;/.test(main), 'claudeUpNow 도 표지를 켠다');
  assert.ok(/w\.endSid = w\.watchProc && w\.sawUp \?/.test(main), 'endSid 도 같은 표지');
});
t('restartTicketOk: 3초·세대·끝남을 다시 확인한다', () => {
  const tk = { src: 'read', mode: 'new', at: 10000, gen: 3 };
  assert.strictEqual(L.restartTicketOk(tk, 10000, 3, true), true);
  assert.strictEqual(L.restartTicketOk(tk, 13000, 3, true), true);
  assert.strictEqual(L.restartTicketOk(tk, 13001, 3, true), false, '3초 초과');
  assert.strictEqual(L.restartTicketOk(tk, 9999, 3, true), false, '시계가 거꾸로');
  assert.strictEqual(L.restartTicketOk(tk, 11000, 4, true), false, '세대 어긋남');
  assert.strictEqual(L.restartTicketOk(tk, 11000, undefined, true), false);
  assert.strictEqual(L.restartTicketOk(tk, 11000, 3, false), false, '끝나지 않음');
  assert.strictEqual(L.restartTicketOk(tk, 11000, 3, undefined), false);
  assert.strictEqual(L.restartTicketOk({ ...tk, gen: undefined }, 11000, undefined, true), false);
  for (const x of [null, undefined, 5, 'x', {}, { at: NaN, gen: 3 }]) assert.strictEqual(L.restartTicketOk(x, 11000, 3, true), false);
  assert.strictEqual(L.restartTicketOk(tk, NaN, 3, true), false);
  assert.strictEqual(L.RESTART_TICKET_MS, 3000);
});
t('endedResumeRecent: 끝난 뒤 앱 밖에서 다시 쓴 세션이면 확인을 묻는다', () => {
  assert.strictEqual(L.endedResumeRecent({ lastMs: 100000, endedAt: 100000 }), false);
  assert.strictEqual(L.endedResumeRecent({ lastMs: 102000, endedAt: 100000 }), false, '2초까지는 앱이 끝나며 쓴 것');
  assert.strictEqual(L.endedResumeRecent({ lastMs: 102001, endedAt: 100000 }), true);
  assert.strictEqual(L.endedResumeRecent({ lastMs: 50000, endedAt: 100000 }), false);
  for (const c of [{}, { lastMs: NaN, endedAt: 1 }, { lastMs: 5, endedAt: 0 }, { lastMs: 5 }, { endedAt: 5 }, undefined]) assert.strictEqual(L.endedResumeRecent(c), true, '모르면 묻는다');
  assert.strictEqual(L.ENDED_RESUME_SLACK_MS, 2000);
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'resume', sid: '11111111-2222-4333-8444-555555555555', lastMs: 77 }, '11111111-2222-4333-8444-555555555555'), { ok: true, mode: 'resume', sid: '11111111-2222-4333-8444-555555555555', lastMs: 77 });
});
t('끝난 세션 이어 열기 판정(endedResumeVerdict)', () => {
  const sid = '11111111-2222-4333-8444-555555555555';
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'resume', sid, cwd: '/x' }, sid), { ok: true, mode: 'resume', sid });
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'switch', wsId: 'abc' }, sid), { ok: true, mode: 'switch', wsId: 'abc' });
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'new', reason: 'no-transcript' }, sid), { ok: false, reason: 'no-transcript' });
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'new', reason: 'too-old' }, sid), { ok: false, reason: 'no-folder' });
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'resume', sid: '22222222-2222-4333-8444-555555555555' }, sid), { ok: false, reason: 'no-folder' }); // 다른 id 는 받지 않는다
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'resume', sid }, 'bad'), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(L.endedResumeVerdict(null, sid), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(L.endedResumeVerdict({ action: 'switch', wsId: '' }, sid), { ok: false, reason: 'no-folder' });
});
t('읽기 화면 다시 시작: main·렌더러·문구 연결', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const ren = srcText('renderer/renderer.js');
  const h = main.slice(main.indexOf("ipcMain.handle('read:restart'"), main.indexOf('const pendingFills = new Map()'));
  const pr = main.slice(main.indexOf("ipcMain.handle('pty:restart'"), main.indexOf("ipcMain.on('pty:write'"));
  assert.ok(/w\.restartTicket = \{ src: 'read'/.test(h) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?dirOk\(w\.cwd\)\) return \{ ok: false, reason: 'no-folder'/.test(h) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?confirmBox\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?tr\('dlg\.resumeLive\.title'\)/.test(h) && /reason: 'cancel'/.test(h) && /endedResumeRecent/.test(h), '요청 표지·폴더 확인·확인 창');
  assert.ok(/L\.restartTicketOk\(tk, Date\.now\(\), w\.ptyGen, (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readEndedOf\(w, Date\.now\(\)\)\)\) return false/.test(pr) && pr.indexOf('restartTicketOk') < pr.indexOf('killPty(w)') && /src === 'resume-prev'/.test(pr) && /w\.restartTicket = null/.test(pr), 'pty:restart: 표지를 다시 확인한 뒤에만 kill, 한 번 쓰면 지운다');
  assert.ok(/w\.restartTicket = \{ src: 'resume-prev'/.test(main), 'ws:resume-prev 표지의 출처');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?endedResumeCached\(w, now\)/.test(main) && (main.match(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readEndedOf\(w, now\)/g) || []).length >= 1 && !/endedResumeOf\(w\)\.ok\)\), \/\/ 읽기 화면/.test(main), 'wsView 는 캐시를 쓴다');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, arg\.id\)/.test(h) && /arg\.mode !== 'new' && arg\.mode !== 'resume'/.test(h) && /reason: 'busy-ui'/.test(h) && /reason: 'rate'/.test(h) && /reason: 'not-ended'/.test(h));
  assert.ok(/openingTodo/.test(h) && /w\.id !== S\.activeId/.test(h));
  assert.ok(h.includes("sendToRenderer('pty:restart-request', w.id)") && !/\.term\.write|\.write\(/.test(h), 'pty 에 직접 쓰지 않는다');
  assert.ok(!/arg\.sid|arg\.session/.test(h), '세션 id 는 렌더러에서 받지 않는다');
  assert.ok(h.indexOf('readEndedOf(w, t)') < h.indexOf('endedResumeOf(w)'), '이어 열기 검증 전에 끝났는지 다시 판정한다');
  assert.ok(/const ended = w\.id === S\.activeId && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readEndedOf\(w, now\); return \{ ended, endedResume:/.test(main));
  assert.ok(/TEST_UI === 'readended'\) return true/.test(main) && /TEST_UI === 'readended'\) return \{ ok: true/.test(main));
  assert.ok(/const TEST_UI = [^\n]*'readended'/.test(main) && /FAKE_TALK = [^\n]*'readended'/.test(main) && /FAKE_READ_SEND = [^\n]*'readended'/.test(main));
  assert.ok(/readRestart: \(id, mode\)[^\n]*'read:restart'/.test(pre) && !/readRestart:[^\n]*sid/i.test(pre));
  assert.ok(ren.includes("window.maru.readRestart(id, mode)") && ren.includes("if (readEndedFlag()) return 'ended'") && /readStopping \|\| readSending \|\| !activeId \|\| activeId !== readCurId \|\| readEndedFlag\(\)/.test(ren));
  assert.ok(ren.includes('readEndedPending') && ren.includes('readCmdHide(); //') && ren.includes("readNoteKey = ''; } // 끝남이 풀렸다") && ren.includes('if (readEndedFlag()) { if (!readEndedNew.disabled) readEndedNew.focus(); return; }') && ren.includes("readEndedFail = 'fail'; } // 요청은"), '렌더러: 작업 공간별 잠금·끝남 때 닫기·포커스·실패 문구');
  assert.ok(ren.includes('readEndedHeld') && ren.includes('Date.now() - readEndedAt < 500') && ren.includes("m === 'readended'"));
  for (const k of ['title', 'new', 'resume', 'noresume', 'fail', 'notended', 'nofolder']) for (const lang of I.LANGS) { const s = I.STR[lang]['read.ended.' + k]; assert.ok(typeof s === 'string' && s.length > 0 && !/Claude/i.test(s), lang + ':' + k); }
  assert.strictEqual(I.STR.ko['read.ended.title'], '세션이 끝났습니다.'); assert.strictEqual(I.STR.ko['read.ended.noresume'], '이어 열 세션 기록을 찾지 못했습니다.');
  assert.strictEqual(I.STR.ko['read.ended.fail'], '다시 시작하지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); assert.strictEqual(I.STR.ko['read.ended.notended'], '세션이 아직 실행 중입니다.');
});
t('채울 글 띠: 대기열 넣기·빼기·한도(순수)', () => {
  assert.strictEqual(L.READ_FILL_MAX, 3);
  let l = [];
  for (const k of ['a', 'b', 'c']) l = L.readFillPush(l, { id: k, text: '글 ' + k });
  assert.deepStrictEqual(l.map((x) => x.id), ['a', 'b', 'c']);
  const l2 = L.readFillPush(l, { id: 'd', text: '글 d' });
  assert.deepStrictEqual(l2.map((x) => x.id), ['b', 'c', 'd'], '넘으면 가장 오래된 것을 지운다');
  assert.deepStrictEqual(l.map((x) => x.id), ['a', 'b', 'c'], '입력은 바꾸지 않는다');
  assert.deepStrictEqual(L.readFillPush(l, { id: '', text: 'x' }).map((x) => x.id), ['a', 'b', 'c']);
  assert.deepStrictEqual(L.readFillPush(null, { id: 'z', text: 'x' }), [{ id: 'z', text: 'x' }]);
  const r = L.readFillTake(l2, 'c');
  assert.deepStrictEqual(r.item, { id: 'c', text: '글 c' }); assert.deepStrictEqual(r.list.map((x) => x.id), ['b', 'd']);
  assert.strictEqual(L.readFillTake(l2, 'zz'), null); assert.strictEqual(L.readFillTake(l2, 5), null); assert.strictEqual(L.readFillTake(null, 'a'), null);
  assert.deepStrictEqual(L.readFillView([{ id: 'a', text: 'x', extra: 1 }, { id: 3 }]), [{ id: 'a', text: 'x' }]);
});
t('채울 글 띠: 글 정리는 writePrompt 와 같은 검사', () => {
  assert.strictEqual(L.readFillClean('  안녕\u001b[2J 해 줘 '), '안녕[2J 해 줘');
  for (const bad of ['/exit', '!ls', '1번', '', '   ', 5, null]) assert.strictEqual(L.readFillClean(bad), '', String(bad));
  assert.strictEqual(L.readFillClean('x'.repeat(200000)), 'x'.repeat(200000)); // 길이 상한 없음
  assert.strictEqual(L.readFillClean('머리말\n\n본문 둘째 줄', true), '머리말\n\n본문 둘째 줄', '여러 줄 브리핑은 개행을 남긴다');
  assert.ok(!L.readFillClean('머리말\n본문').includes('\n'), '한 줄 글은 cleanQuestText 를 거친다');
  assert.strictEqual(L.readFillClean('/x\n본문', true), '');
});
t('채울 글 띠: 덧붙인 글 만들기', () => {
  assert.deepStrictEqual(L.readFillAppend('', '새 글'), { ok: true, mode: 'fill', text: '새 글' });
  assert.deepStrictEqual(L.readFillAppend('  \n ', '새 글'), { ok: true, mode: 'fill', text: '새 글' });
  assert.deepStrictEqual(L.readFillAppend('쓰던 글', '새 글'), { ok: true, mode: 'append', text: '쓰던 글\n새 글' });
  assert.deepStrictEqual(L.readFillAppend('쓰던 글  \n\n', '새 글'), { ok: true, mode: 'append', text: '쓰던 글\n새 글' });
  const big = 200000; // 길이 상한 없음(READ_SEND_MAX = Infinity)
  assert.deepStrictEqual(L.readFillAppend('a'.repeat(big), 'bb'), { ok: true, mode: 'append', text: 'a'.repeat(big) + '\nbb' });
  assert.strictEqual(L.readFillAppend('', 'b'.repeat(big)).ok, true);
  assert.strictEqual(L.readFillAppend('a', '').ok, false); assert.strictEqual(L.readFillAppend('a', 3).ok, false);
});
t('채울 글 띠: main·렌더러·preload·문구 연결(원문 검사)', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const ren = srcText('renderer/renderer.js');
  const calls = main.split('\n').filter((x) => /\b(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt\(/.test(x) && !/^function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt|^\s*\/\//.test(x));
  assert.ok(calls.every((x) => /return (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt\(w, raw\)|if \(d\.do === 'fill'\) \{ const r = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt\(w, text\)|else if \(line && par\.term && par\.bracketed/.test(x)), '앱의 채우기 길은 deliverPrompt 를 거친다: ' + calls.join('|'));
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(w, raw, opts\) \{\s*if \(w\.readOn !== true\) return (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt\(w, raw\);/.test(main) && /L\.readFillClean\(raw/.test(main) && /return \{ ok: true, held: true \}/.test(main));
  const dp = main.slice(main.indexOf('function deliverPrompt'), main.indexOf("ipcMain.on('read:on'"));
  assert.ok(!/term\.write|TUI\.write|w\.draft|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn|typedN/.test(dp), '띠는 터미널에 쓰지 않고 초안 표지·입력 집계를 건드리지 않는다');
  assert.ok(/ipcMain\.on\('read:on', \(e, id, on\) => \{\s*const w = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\);\s*if \(!w \|\| typeof on !== 'boolean'\) return;/.test(main));
  for (const ch of ['read:fill-take', 'read:fill-drop']) { const i = main.indexOf("ipcMain.handle('" + ch + "'"); assert.ok(i > 0, ch); const h = main.slice(i, i + 700); assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\)/.test(h) && /w\.id !== S\.activeId/.test(h) && /L\.readFillTake\(w\.readFills, fid\)/.test(h), ch); }
  assert.ok(main.includes('w.readFills = []; // 읽기 화면 "채울 글 띠": pty 가 새로 뜨면 비운다') && main.includes('w.readFills = []; // pty 가 끝났다: 띠를 비운다'));
  assert.ok(/fills: w\.id === S\.activeId \? L\.readFillView\(w\.readFills\) : \[\]/.test(main));
  assert.ok(/par\.term && par\.readOn === true\) notified = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(par, line\)\.ok/.test(main), 'sub:open 알림은 읽기 화면이면 일하는 중이어도 띠로 남긴다');
  assert.ok(/readOn: \(id, on\)[^\n]*'read:on'[^\n]*on === true/.test(pre) && /readFillTake: \(id, fid\)[^\n]*'read:fill-take'/.test(pre) && /readFillDrop: \(id, fid\)[^\n]*'read:fill-drop'/.test(pre));
  assert.ok(!/readFillTake:[^\n]*text/i.test(pre), '렌더러가 글을 보내지 않는다');
  assert.ok(ren.includes('window.maru.readFillTake(id, fid)') && ren.includes('function readNotify()') && ren.includes('Lib.readFillAppend(readTa.value, c.text, readPasteTexts())') && ren.includes("window.maru.readMark('fill')"));
  const rf = ren.slice(ren.indexOf('function renderReadFills'), ren.indexOf('async function readFillDrop'));
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(rf) && rf.includes("el('span', 'read-fill-text', f.text)"));
  assert.ok(ren.includes("readNoteKey = 'fillatt'") && ren.includes('readFillHeld = readEnterDown'));
  assert.ok(/'readended', 'readfill', 'readpaste', 'readpasteopen', 'menu'/.test(main) && /FAKE_TALK = [^\n]*'readfill'/.test(main) && /FAKE_READ_SEND = [^\n]*'readfill'/.test(main) && ren.includes("m === 'readfill'"));
  const keys = ['read.fill.aria', 'read.fill.tag', 'read.fill.go', 'read.fill.append', 'read.fill.drop', 'read.input.fillfull', 'read.input.fillstale', 'todo.open.held', 'squadnew.note.held', 'child.note.held'];
  for (const lg of I.LANGS) for (const k of keys) { const s = I.STR[lg][k]; assert.ok(typeof s === 'string' && s.length > 0 && !/Claude|마루|Maru/i.test(s), lg + ':' + k); }
  assert.strictEqual(I.STR.ko['read.fill.tag'], '앱이 만든 글'); assert.strictEqual(I.STR.ko['read.fill.go'], '입력창에 채우기'); assert.strictEqual(I.STR.ko['read.fill.append'], '뒤에 덧붙이기'); assert.strictEqual(I.STR.ko['read.fill.drop'], '버리기');
});
t('붙여넣은 글 카드: 접을지 판정·이름표 숫자(순수)', () => {
  assert.strictEqual(L.READ_PASTE_MIN_CHARS, 800); assert.strictEqual(L.READ_PASTE_MAX_CARDS, 5);
  assert.strictEqual(L.readPasteShouldFold('짧은 한 줄'), false);
  assert.strictEqual(L.readPasteShouldFold('짧은 한 줄\n'), false, '끝의 줄바꿈만으로는 접지 않는다');
  assert.strictEqual(L.readPasteShouldFold('a\nb'), true); assert.strictEqual(L.readPasteShouldFold('a\r\nb'), true);
  assert.strictEqual(L.readPasteShouldFold('x'.repeat(799)), false); assert.strictEqual(L.readPasteShouldFold('x'.repeat(800)), true);
  assert.strictEqual(L.readPasteShouldFold(''), false); assert.strictEqual(L.readPasteShouldFold(' \n\n '), false); assert.strictEqual(L.readPasteShouldFold(null), false);
  assert.strictEqual(L.readPasteNum(1234567), '1,234,567'); assert.strictEqual(L.readPasteNum(999), '999'); assert.strictEqual(L.readPasteNum(1000), '1,000'); assert.strictEqual(L.readPasteNum(-1), '0'); assert.strictEqual(L.readPasteNum(1.5), '0');
  const a = L.readPasteInfo('a\nb\nc\n'); assert.deepStrictEqual([a.kind, a.lines, a.chars, a.num], ['lines', 3, 5, '3']);
  const b = L.readPasteInfo('x'.repeat(1500)); assert.deepStrictEqual([b.kind, b.lines, b.chars, b.num, b.charsText], ['chars', 1, 1500, '1,500', '1,500']);
  assert.strictEqual(L.readPasteInfo('줄\n'.repeat(1200)).num, '1,200');
});
t('붙여넣은 글 카드: 합친 글·한도·명령 차단·풀기(순수)', () => {
  assert.strictEqual(L.readPasteJoin(['A1\nA2', 'B'], '입력창 글'), 'A1\nA2\n\nB\n\n입력창 글', '카드 순서대로 앞, 입력창 글은 맨 뒤, 사이는 빈 줄 하나');
  assert.strictEqual(L.readPasteJoin(['A\n'], ''), 'A'); assert.strictEqual(L.readPasteJoin([], '  글  '), '글'); assert.strictEqual(L.readPasteJoin(['A'], '  \n'), 'A');
  assert.strictEqual(L.readPasteJoin(['A\r\nB'], ''), 'A\nB');
  const big = 200000; // 길이 상한 없음(READ_SEND_MAX = Infinity)
  assert.deepStrictEqual(L.readPasteAccept(['a', 'b', 'c', 'd'], '', 'e'), { ok: true });
  assert.deepStrictEqual(L.readPasteAccept(['a', 'b', 'c', 'd', 'e'], '', 'f'), { ok: false, reason: 'max' });
  assert.deepStrictEqual(L.readPasteAccept(['x'.repeat(big)], 'y'.repeat(big), 'z'.repeat(big)), { ok: true }, '합친 글이 길어도 받는다');
  assert.strictEqual(L.readPasteSend(['A1\nA2', 'B'], '입력창 글'), '<PASTED1>\nA1\nA2\n</PASTED1>\n\n<PASTED2>\nB\n</PASTED2>\n\n입력창 글', '카드마다 위아래에 이름 줄, 입력창 글은 맨 뒤에 그대로');
  assert.strictEqual(L.readPasteSend(['A\n'], ''), '<PASTED1>\nA\n</PASTED1>'); assert.strictEqual(L.readPasteSend([], '  글  '), '글'); assert.strictEqual(L.readPasteName(0), 'PASTED1');
  assert.strictEqual(L.readPasteCmdBlock(['긴 글'], '/compact'), true); assert.strictEqual(L.readPasteCmdBlock([], '/compact'), false);
  assert.strictEqual(L.readPasteCmdBlock(['긴 글'], '평범한 글'), false); assert.strictEqual(L.readPasteCmdBlock(['/etc/hosts\n내용'], ''), true, '합친 글이 / 로 시작해도 막는다');
  assert.deepStrictEqual(L.readPasteUnfold('앞뒤', 1, 1, 'X\nY\n', []), { ok: true, value: '앞X\nY뒤', caret: 4 });
  assert.deepStrictEqual(L.readPasteUnfold('abc', 0, 3, 'Z', []), { ok: true, value: 'Z', caret: 1 }, '선택한 자리는 바뀐다');
  assert.deepStrictEqual(L.readPasteUnfold('abc', 99, 0, 'Z', []), { ok: true, value: 'abcZ', caret: 4 });
  assert.strictEqual(L.readPasteUnfold('a'.repeat(big), 0, 0, 'zz', []).ok, true, '길어도 푼다');
  assert.strictEqual(L.readPasteUnfold('a', 0, 0, 'zz', ['r'.repeat(big)]).ok, true, '남은 카드와 합쳐도 막지 않는다');
});
t('붙여넣은 글 카드: 렌더러·문구·보내기 연결(원문 검사)', () => {
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js'); const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const rp = ren.slice(ren.indexOf('function renderReadPastes'), ren.indexOf('function renderReadInput'));
  assert.ok(rp.length > 500 && !/innerHTML|insertAdjacentHTML/.test(rp) && rp.includes("el('span', 'read-pcard-pre'") && rp.includes('readPasteTitle.textContent') && rp.includes('readPastePre.textContent'));
  assert.ok(ren.includes('{ readPasteFromEvent(e); return; }') && ren.includes('window.maru.readPasteBytes(id, new Uint8Array'), '이미지 붙여넣기 길은 그대로');
  assert.ok(ren.includes('const out = cardTexts.length ? Lib.readPasteSend(cardTexts, raw) : raw') && ren.includes('window.maru.readSend(id, out)') && ren.includes('Lib.readPasteCmdBlock(cardTexts, raw)'));
  assert.ok(ren.includes('const rest = (readPastes.get(id) || []).filter((c) => !cardIds.includes(c.id))') && ren.indexOf('res && res.ok === true) {\n      { const rest') > 0, '보내기에 성공했을 때만 카드를 지운다');
  assert.ok(ren.includes('readPasteOpenId !== null) { e.preventDefault(); readPasteClose(true); return; }') && ren.indexOf('readPasteOpenId !== null) { e.preventDefault()') < ren.indexOf('readStopNow();\n'), 'Esc: 미리보기가 열려 있으면 닫기만 한다');
  assert.ok(ren.includes('readPasteCards().length === 0); //'), '카드가 있으면 입력창이 비어도 보내기 단추가 켜진다');
  assert.ok(!/localStorage[^\n]*readPastes|readPastes[^\n]*localStorage/.test(ren), '카드는 저장하지 않는다');
  assert.ok(html.includes('id="read-pastes"') && html.includes('id="read-paste-view"') && /<pre[^>]*id="read-paste-pre"/.test(html));
  assert.ok(/\.read-pcard\{[^}]*width:132px;height:96px/.test(css) && /\.read-pcard-pre\{[^}]*monospace/.test(css) && /\.read-paste-pre\{[^}]*max-height:220px;overflow:auto/.test(css));
  assert.ok(/\.read-fills\{/.test(css) && /\.read-fill-text\{[^}]*text-overflow:ellipsis/.test(css));
  assert.ok(/'readpaste', 'readpasteopen'/.test(main) && /FAKE_TALK = [^\n]*'readpasteopen'/.test(main) && /FAKE_READ_SEND = [^\n]*'readpasteopen'/.test(main) && ren.includes("m === 'readpasteopen'"));
  const keys = ['aria', 'label', 'labelc', 'remove', 'open', 'head', 'unfold', 'close', 'pre.aria'].map((k) => 'read.paste.' + k).concat(['read.input.pastemax', 'read.input.pastelong', 'read.input.pastecmd']);
  for (const lg of I.LANGS) for (const k of keys) { const s = I.STR[lg][k]; assert.ok(typeof s === 'string' && s.length > 0 && !/Claude|마루|Maru/i.test(s), lg + ':' + k); }
  assert.strictEqual(I.t('ko', 'read.paste.label', { name: 'PASTED1', n: '1,200' }), 'PASTED1 · 1,200줄'); assert.strictEqual(I.t('ko', 'read.paste.labelc', { name: 'PASTED2', n: '1,500' }), 'PASTED2 · 1,500자');
  assert.strictEqual(I.t('ko', 'read.paste.head', { lines: '24', chars: '1,030' }), '붙여넣은 글 · 24줄 · 1,030자');
  assert.strictEqual(I.STR.ko['read.paste.remove'], '붙여넣은 글 빼기'); assert.strictEqual(I.STR.ko['read.paste.unfold'], '입력창에 풀기');
  assert.ok(I.t('ko', 'read.input.pastelong', { max: '16,000' }).includes('16,000'));
});
t('띠·카드 보강: 터미널 길은 예전 검사를 그대로 하고, 읽기 화면 길은 띠로만 간다(원문 검사)', () => {
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js');
  const part = (a, b) => { const i = main.indexOf(a); assert.ok(i > 0, a); const j = main.indexOf(b, i + a.length); assert.ok(j > i, b); return main.slice(i, j); };
  // fillWhenReady: 띠 분기가 busy·stash·fill 보다 앞서고, 터미널 길(writePrompt·stashFill·agent-busy)은 그대로다
  const fw = part('async function fillWhenReady', 'async function fillNewSession');
  const iHeld = fw.indexOf("w.readOn === true && (d.do === 'busy' || d.do === 'stash' || d.do === 'fill')");
  assert.ok(iHeld > 0 && iHeld < fw.indexOf("if (d.do === 'busy') return { ok: true, filled: false, reason: 'agent-busy' }") && iHeld < fw.indexOf("if (d.do === 'fill') { const r = writePrompt(w, text)"), '띠 분기가 먼저');
  assert.ok(fw.includes("if (d.do === 'stash') return stashFill(w, text, d.reason)") && fw.includes("stashFill(w, text, r.reason || 'not-ready')") && fw.includes("if (d.do === 'cancel') return { ok: true, filled: false, reason: 'typed' }"));
  assert.ok(/exists && w\.term && w\.readOn === true/.test(fw) && /heldTitle/.test(fw) && /activeId !== w\.id/.test(fw), '활성이 아닌 작업 공간이면 제목을 실어 보낸다');
  // prefillChild: 띠 분기는 readOn 일 때만, 터미널 길은 bracketed·셸 검사와 붙여넣기 쓰기를 그대로 한다
  const pc = part('async function prefillChild', '// ---- 사용자가 직접 여는 하위 세션');
  assert.ok(pc.indexOf('w.readOn === true') > 0 && pc.indexOf('w.readOn === true') < pc.indexOf("d.do === 'abort' || d.do === 'cancel' || d.do === 'busy'") && pc.includes('OPEN.deliverPrompt(w, text, { lines: true })'));
  assert.ok(pc.includes("if (!w.term || OPEN.shellFront(w) || !w.bracketed) { note('prefill'); return; }") && pc.includes("TUI.write(w, '\\x1b[200~' + text + '\\x1b[201~', 'sub')") && pc.includes('w.draft = true'));
  // 다시 채우기: 읽기 화면이 아닐 때만 일하는 중 거부(agent-busy)
  const rf = part("ipcMain.handle('todos:retry-fill'", '// 할 일 완료/안 함');
  assert.ok(/const held = w\.readOn === true/.test(rf) && /if \(!held && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?agentBusy\(w\)\) return \{ ok: true, filled: false, reason: 'agent-busy' \}/.test(rf) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(w, p\.text\)/.test(rf) && rf.indexOf('const held') < rf.indexOf('deliverPrompt'));
  // sub:open 알림: 읽기 화면이면 일하는 중이어도 띠, 아니면 예전 조건(bracketed·agentBusy·squadAsking)
  assert.ok(main.includes('else if (line && par.term && par.bracketed && !OPEN.agentBusy(par) && !S.squadAsking) notified = OPEN.writePrompt(par, line).ok;'));
  // 좁은 창: 덮힌 동안은 거짓으로 알리고, 덮힘이 바뀌는 자리(applyReadLayout)에서 알린다
  assert.ok(ren.includes('&& !(w.id === activeId && readTermOver)') && ren.indexOf("if (!on || !narrow) readTermOver = false;\n    readNotify();") > 0);
  // readpasteopen: 읽기 화면이 숨은 동안 불려도 열림 표시를 지우지 않는다
  assert.ok(ren.includes('const all = readPasteCards(); const cards = on ? all : [];') && ren.includes('!all.some((c) => c.id === readPasteOpenId)) readPasteOpenId = null;'));
  assert.ok(ren.includes("if (readDevPasteOpen) readPasteOpenId = 'p' + (readPasteSeq - 1)") || ren.includes("if (readDevPasteOpen) readPasteOpenId = "), 'readpasteopen 은 첫 카드를 연다');
  assert.ok(ren.includes('readDevPasteOpen = m === \'readpasteopen\''));
  // 길이 판정: 카드 글까지 합친다. 붙여넣기 중복 처리·문구
  assert.ok(ren.includes('Lib.readFillAppend(readTa.value, item.text, readPasteTexts())') && ren.includes("readNoteKey = 'unfoldlong'") && ren.includes("'pastecmd2'") && ren.includes("readNoteKey = 'pastebusy'") && ren.includes("readNoteKey = 'sendlong'") && !ren.includes('READ_SEND_MAX * 2'));
  assert.ok(ren.includes("res && res.reason === 'stale' ? 'fillstale' : 'fillnow'") && ren.includes("readNoteKey = 'fillmoved'"));
  assert.ok(ren.includes("typeof res.heldTitle === 'string'") && ren.includes("typeof res.fallback === 'string') nodes.push"));
  for (const lg of I.LANGS) for (const k of ['read.input.fillnow', 'read.input.fillmoved', 'todo.open.held.ws', 'read.input.pastecmd2', 'read.input.pastebusy', 'read.input.unfoldlong', 'read.input.sendlong']) { const s = I.STR[lg][k]; assert.ok(typeof s === 'string' && s.length > 0 && !/Claude|마루|Maru/i.test(s), lg + ':' + k); }
  assert.strictEqual(I.STR.ko['read.input.pastecmd2'], '붙여넣은 글이 / 로 시작합니다. 입력창에 풀어서 앞에 글을 쓰세요.');
  assert.ok(I.t('ko', 'todo.open.held.ws', { title: '문서' }).includes('「문서」'));
});
t('띠: 덧붙이기 길이 판정에 카드 글이 들어간다(순수)', () => {
  const big = 200000; // 길이 상한 없음(READ_SEND_MAX = Infinity)
  assert.strictEqual(L.readFillAppend('쓰던 글', '새 글').ok, true);
  assert.strictEqual(L.readFillAppend('쓰던 글', '새 글', ['c'.repeat(big), 'd'.repeat(big)]).ok, true, '카드 글과 합쳐도 막지 않는다');
  assert.deepStrictEqual(L.readFillAppend('쓰던 글', '새 글', []), { ok: true, mode: 'append', text: '쓰던 글\n새 글' }, '카드 글은 만든 글에 들어가지 않는다');
  assert.strictEqual(L.readPasteCmdBlock(['긴 글'], '/compact'), true); assert.strictEqual(L.readPasteCmdBlock(['/경로\n내용'], '평범'), true);
});
t('질문 카드: 요청 검증(askParseRequest)', () => {
  const now = 1000;
  const good = () => ({ v: 2, id: 'toolu_01AbC', pid: 4242, at: 900, until: 1600, questions: [{ question: '어느 쪽?', header: '쪽', options: [{ label: '왼쪽', description: '설명' }, { label: '오른쪽' }], multiSelect: false }] });
  const p = (o, nw) => L.askParseRequest(typeof o === 'string' ? o : JSON.stringify(o), nw === undefined ? now : nw);
  const r = p(good()); assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.req.questions[0].options[1], { label: '오른쪽', description: '' });
  assert.strictEqual(r.req.questions[0].multi, false);
  assert.strictEqual(p(good(), 1600).reason, 'expired', 'until 이 지났으면 끝난 요청'); assert.strictEqual(p(good(), 1599).ok, true);
  const bad = (f) => { const o = good(); f(o); return p(o).ok === false; };
  assert.strictEqual(r.req.pid, 4242);
  assert.ok(bad((o) => { o.v = 1; }) && bad((o) => { delete o.pid; }) && bad((o) => { o.pid = 0; }) && bad((o) => { o.pid = 1.5; }) && bad((o) => { o.pid = -3; }) && bad((o) => { o.pid = '42'; }) && bad((o) => { o.pid = 2 ** 60; }), 'v 1·pid 없음·0·소수·음수·문자열·안전 정수 밖 거부');
  assert.ok(bad((o) => { o.id = ''; }) && bad((o) => { o.id = 'a'.repeat(129); }) && bad((o) => { o.id = 'a b'; }) && bad((o) => { o.id = '../x'; }));
  assert.ok(bad((o) => { o.at = '1'; }) && bad((o) => { o.until = null; }) && bad((o) => { o.questions = []; }) && bad((o) => { o.questions = Array(5).fill(o.questions[0]); }));
  assert.ok(bad((o) => { o.questions[0].question = ''; }) && bad((o) => { o.questions[0].question = 'x'.repeat(2001); }) && bad((o) => { o.questions[0].header = 'h'.repeat(41); }));
  assert.ok(bad((o) => { o.questions[0].options = [o.questions[0].options[0]]; }) && bad((o) => { o.questions[0].options = Array(5).fill({ label: 'a' }); }));
  assert.ok(bad((o) => { o.questions[0].options[0].label = ''; }) && bad((o) => { o.questions[0].options[0].label = 'l'.repeat(201); }) && bad((o) => { o.questions[0].options[0].description = 'd'.repeat(501); }));
  assert.ok(bad((o) => { o.questions[0].multiSelect = 'no'; }) && bad((o) => { o.questions[0].multiSelect = null; }) && bad((o) => { o.questions[0].multiSelect = 1; }), 'multiSelect 문자열·null·숫자 거부');
  const okp = (f) => { const o = good(); f(o); return p(o).ok === true; };
  assert.ok(okp((o) => { delete o.questions[0].multiSelect; }), 'multiSelect 없음 통과');
  assert.strictEqual((() => { const o = good(); delete o.questions[0].multiSelect; return p(o).req.questions[0].multi; })(), false, '없으면 false');
  assert.ok(okp((o) => { o.questions[0].question = '줄\n바꿈\t탭'; o.questions[0].options[0].description = '줄\n바꿈\t탭'; }), '질문 글·description 의 줄바꿈·탭 통과');
  assert.ok(okp((o) => { o.questions[0].options[1].description = null; o.questions[0].header = null; }), 'description·header null 통과');
  assert.ok(bad((o) => { o.questions[0].question = '줄\r바꿈'; }) && bad((o) => { o.questions[0].question = '뒤‮집힘'; }) && bad((o) => { o.questions[0].question = '문단 구분'; }) && bad((o) => { o.questions[0].question = '줄 구분'; }) && bad((o) => { o.questions[0].question = '뒤‮집힘'; }) && bad((o) => { o.questions[0].question = '제어\u0085'; }) && bad((o) => { o.questions[0].question = '쌍 없음\ud800'; }) && bad((o) => { o.questions[0].question = '쌍 없음\udc00x'; }), '\\r·U+202E·U+2028·U+2029·C1·짝 없는 서로게이트 거부');
  assert.ok(bad((o) => { o.questions[0].question = ' \n\t '; }) && bad((o) => { o.questions[0].options[0].label = '   '; }), '공백뿐인 글 거부');
  assert.ok(bad((o) => { o.questions[0].options[0].label = '줄\n바꿈'; }) && bad((o) => { o.questions[0].options[0].label = '탭\t'; }) && bad((o) => { o.questions[0].header = '머\n리'; }) && bad((o) => { o.questions[0].options[1].description = '제어\u0007'; }) && bad((o) => { o.questions[0].options[1].description = '뒤‮집'; }), 'label·header 의 줄바꿈·탭 거부, description 의 제어 문자 거부');
  assert.ok(bad((o) => { o.questions[0].options[1].label = o.questions[0].options[0].label; }), '같은 label 둘 거부');
  assert.ok(okp((o) => { o.questions.push({ ...o.questions[0], question: '다른 질문' }); }), '다른 질문의 같은 label 은 통과');
  assert.ok(bad((o) => { o.questions[0].options[0].description = '가'.repeat(501); }) && okp((o) => { o.questions[0].options[0].description = '가'.repeat(500); }), 'description 501 코드 포인트 거부, 500 통과');
  assert.ok(bad((o) => { o.questions[0].header = 'h'.repeat(41); }) && okp((o) => { o.questions[0].header = '😀'.repeat(40); }) && bad((o) => { o.questions[0].header = '😀'.repeat(41); }), 'header 는 코드 포인트로 센다');
  assert.ok(okp((o) => { o.questions[0].question = '😀'.repeat(2000); }) && bad((o) => { o.questions[0].question = '😀'.repeat(2001); }), '이모지 2000개 질문 통과(UTF-16 길이 4000), 2001 거부');
  assert.ok(okp((o) => { o.questions[0].options[0].label = '😀'.repeat(200); }) && bad((o) => { o.questions[0].options[0].label = '😀'.repeat(201); }), 'label 도 코드 포인트');
  assert.ok(bad((o) => { o.questions.push({ ...o.questions[0] }); }), '같은 질문 글이 둘이면 거부');
  assert.strictEqual(p(JSON.stringify(good()) + ' '.repeat(L.ASK_REQ_MAX_BYTES)).ok, false, '64KB 초과(바이트) 거부');
  assert.strictEqual(L.askRequestIdent(JSON.stringify({ ...good(), v: 1, questions: 5 })).id, 'toolu_01AbC', '받지 않는 요청에서 id·pid 만 읽는다');
  assert.deepStrictEqual(L.askRequestIdent(JSON.stringify({ id: 'a-1', pid: 7 })), { id: 'a-1', pid: 7 });
  for (const x of ['{깨진', '[]', JSON.stringify({ id: 'a b', pid: 7 }), JSON.stringify({ id: 'a' }), JSON.stringify({ id: 'a', pid: 0 }), JSON.stringify({ id: 'a', pid: 1.5 }), JSON.stringify({ id: '', pid: 5 }), null, 5]) assert.strictEqual(L.askRequestIdent(x), null, String(x));
  assert.strictEqual(p('{깨진').ok, false); assert.strictEqual(p('[]').ok, false); assert.strictEqual(p('x'.repeat(L.ASK_REQ_MAX_BYTES + 1)).ok, false);
  assert.strictEqual(L.askRemainingSec({ until: 1600 }, 1000), 600); assert.strictEqual(L.askRemainingSec({ until: 1600 }, 2000), 0);
});
t('질문 카드: 답 검증과 값 만들기(askBuildAnswer)', () => {
  const req = { id: 'q1', at: 0, until: 5000, questions: [
    { question: '무엇을?', header: '대상', multi: true, options: [{ label: 'A', description: '' }, { label: 'B', description: '' }, { label: 'C', description: '' }] },
    { question: '어떻게?', header: '', multi: false, options: [{ label: '빨리', description: '' }, { label: '천천히', description: '' }] }] };
  const b = (picks, now) => L.askBuildAnswer(req, picks, now === undefined ? 1000 : now);
  const ok = b([{ q: 0, labels: [2, 0], other: '' }, { q: 1, labels: [1], other: '' }]);
  assert.strictEqual(ok.ok, true); assert.deepStrictEqual({ ...ok.answers }, { '무엇을?': 'A, C', '어떻게?': '천천히' }, '여러 개는 번호순으로 ", " 로 잇는다');
  assert.deepStrictEqual(ok.summary, [{ head: '대상', value: 'A, C' }, { head: '어떻게?', value: '천천히' }], 'header 가 없으면 질문 글');
  assert.strictEqual(b([{ q: 0, labels: [1], other: '  내 글  ' }, { q: 1, labels: [], other: '직접' }]).answers['무엇을?'], 'B, 내 글', '직접 입력은 맨 뒤, 앞뒤 공백 제거');
  assert.strictEqual(b([{ q: 0, labels: [], other: '글' }, { q: 1, labels: [], other: '직접' }]).answers['어떻게?'], '직접');
  const why = (picks, now) => b(picks, now).reason;
  assert.strictEqual(why([{ q: 0, labels: [], other: '' }, { q: 1, labels: [0], other: '' }]), 'incomplete', '기본 선택이 없다: 빈 답은 거부');
  assert.strictEqual(why([{ q: 0, labels: [0], other: '' }]), 'invalid', '질문 수와 다르면 거부');
  assert.strictEqual(why([{ q: 0, labels: [0], other: '' }, { q: 0, labels: [0], other: '' }]), 'invalid', '같은 질문 번호가 둘');
  assert.strictEqual(why([{ q: 0, labels: [0], other: '' }, { q: 1, labels: [0, 1], other: '' }]), 'conflict', '한 개 고르기에 둘');
  assert.strictEqual(why([{ q: 0, labels: [0], other: '' }, { q: 1, labels: [0], other: '글' }]), 'conflict', '한 개 고르기에 선택지와 직접 입력');
  assert.strictEqual(why([{ q: 0, labels: [3], other: '' }, { q: 1, labels: [0], other: '' }]), 'invalid', '선택지 번호가 범위 밖');
  assert.strictEqual(why([{ q: 0, labels: [-1], other: '' }, { q: 1, labels: [0], other: '' }]), 'invalid');
  assert.strictEqual(why([{ q: 0, labels: [1, 1], other: '' }, { q: 1, labels: [0], other: '' }]), 'invalid', '번호 중복');
  assert.strictEqual(why([{ q: 0, labels: ['0'], other: '' }, { q: 1, labels: [0], other: '' }]), 'invalid');
  assert.strictEqual(why([{ q: 0, labels: [0], other: 5 }, { q: 1, labels: [0], other: '' }]), 'invalid');
  for (const bad of ['줄\n바꿈', '탭\t중간', '‮뒤집힘', '제어\u0001', '​‍', '\ud800']) assert.strictEqual(why([{ q: 0, labels: [0], other: bad }, { q: 1, labels: [0], other: '' }]), 'badtext', JSON.stringify(bad));
  assert.strictEqual(why([{ q: 0, labels: [0], other: 'x'.repeat(2001) }, { q: 1, labels: [0], other: '' }]), 'toolong', '직접 입력이 2000자를 넘는다');
  assert.strictEqual(why([{ q: 0, labels: [0], other: 'x'.repeat(2000) }, { q: 1, labels: [0], other: '' }]), 'toolong', '합친 값이 2000자를 넘는다');
  assert.strictEqual(b([{ q: 0, labels: [], other: '😀'.repeat(2000) }, { q: 1, labels: [0], other: '' }]).ok, true, '코드 포인트 2000 은 통과(UTF-16 길이 4000)');
  assert.strictEqual(why([{ q: 0, labels: [], other: '😀'.repeat(2001) }, { q: 1, labels: [0], other: '' }]), 'toolong');
  assert.strictEqual(b([{ q: 0, labels: [0], other: 'A' }, { q: 1, labels: [], other: '' }]).reason, 'incomplete');
  assert.strictEqual(b([{ q: 0, labels: [0], other: 'A' }, { q: 1, labels: [1], other: '' }]).answers['무엇을?'], 'A', '직접 입력이 이미 고른 선택지와 같으면 하나로 합친다("A, A" 방지)');
  assert.strictEqual(b([{ q: 0, labels: [1], other: ' C ' }, { q: 1, labels: [1], other: '' }]).answers['무엇을?'], 'B, C', '직접 입력이 고르지 않은 선택지와 같으면 그 선택지를 고른 것으로 본다(번호순)');
  assert.strictEqual(b([{ q: 0, labels: [0], other: '' }, { q: 1, labels: [], other: '빨리' }]).answers['어떻게?'], '빨리', '한 개 고르기: 직접 입력이 선택지와 같으면 그 선택지');
  assert.strictEqual(b([{ q: 0, labels: [0], other: '' }, { q: 1, labels: [1], other: '빨리' }]).reason, 'conflict', '한 개 고르기에서 다른 선택지와 같은 글을 겹쳐 쓰면 충돌');
  assert.strictEqual(why([{ q: 0, labels: [0], other: '' }, { q: 1, labels: [0], other: '' }], 5000), 'expired');
  const proto = { id: 'q2', at: 0, until: 5000, questions: [{ question: '__proto__', header: '', multi: false, options: [{ label: 'x', description: '' }, { label: 'y', description: '' }] }] };
  const pr = L.askBuildAnswer(proto, [{ q: 0, labels: [0], other: '' }], 1000); assert.strictEqual(pr.ok, true); assert.strictEqual(JSON.parse(L.askAnswerJson(proto, 'answer', pr.answers, 'ab12')).answers.__proto__, 'x');
});
t('질문 카드: 답 파일 글(askAnswerJson, v 2 + sig)', () => {
  const req = { id: 'q1' };
  const a = JSON.parse(L.askAnswerJson(req, 'answer', { '질문': '값' }, 'ab12')); assert.deepStrictEqual(a, { v: 2, id: 'q1', action: 'answer', answers: { '질문': '값' }, sig: 'ab12' });
  assert.deepStrictEqual(JSON.parse(L.askAnswerJson(req, 'terminal', { '질문': '값' }, 'ab12')), { v: 2, id: 'q1', action: 'terminal', answers: {}, sig: 'ab12' }, 'terminal 이면 answers 는 빈 객체');
  assert.ok(L.askAnswerJson(req, 'answer', {}, 'ab12').endsWith('\n'));
  assert.strictEqual(JSON.parse(L.askAnswerJson(req, 'bogus', {}, 'ab12')).action, 'terminal');
  for (const s of [undefined, '', 'AB12', 'xyz', 5, 'a']) assert.strictEqual(L.askAnswerJson(req, 'answer', {}, s), null, '서명이 16진수 소문자가 아니면 만들지 않는다: ' + String(s));
});
// 훅과 같은 방식의 검증(공개키 n 으로 sig^65537 mod n 을 BigInt 로 계산해 00 01 FF..FF 00 + DigestInfo + sha256(M) 과 통째로 비교)
function askHookVerify(nHex, sigHex, text) {
  const nb = BigInt('0x' + nHex); const k = nHex.length / 2;
  let m = 1n; let b = BigInt('0x' + sigHex) % nb; let e = 65537n;
  while (e > 0n) { if (e & 1n) m = (m * b) % nb; b = (b * b) % nb; e >>= 1n; }
  const em = m.toString(16).padStart(k * 2, '0');
  const di = '3031300d060960864801650304020105000420' + require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
  const want = '0001' + 'ff'.repeat(k - di.length / 2 - 3) + '00' + di;
  return em === want;
}
t('질문 카드: 서명할 글 M 과 서명·검증 왕복(askSignText·askPubHex)', () => {
  const crypto = require('crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 }); // 시험 안의 임시 키
  const nHex = L.askPubHex(publicKey.export({ format: 'jwk' })); assert.strictEqual(nHex.length, 512); assert.ok(/^[0-9a-f]{512}$/.test(nHex));
  assert.strictEqual(L.askPubHex({ n: 'AQAB' }), ''); assert.strictEqual(L.askPubHex(null), ''); assert.strictEqual(L.askPubHex({ n: '!!' }), '');
  const sign = (m) => crypto.sign('sha256', Buffer.from(m, 'utf8'), { key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('hex');
  const hx = (s) => Buffer.from(s, 'utf8').toString('hex');
  const req = { id: 'toolu_01Ex', questions: [{ question: '어느 쪽, "왼쪽"인가요? 😀\n둘째 줄' }, { question: "Q2 'quote', comma" }] };
  const answers = { [req.questions[0].question]: '왼쪽, "오른쪽" 😀', [req.questions[1].question]: "it's, fine" };
  const M = L.askSignText(req, 'answer', answers);
  assert.strictEqual(M, ['maru-ask-v2', 'toolu_01Ex', 'answer', hx(req.questions[0].question) + ':' + hx(answers[req.questions[0].question]), hx(req.questions[1].question) + ':' + hx(answers[req.questions[1].question])].join('\n'), '줄: 헤더 · id · action · 질문 순서대로 hex:hex');
  assert.ok(!M.endsWith('\n'));
  const sig = sign(M); assert.ok(/^[0-9a-f]{512}$/.test(sig));
  assert.strictEqual(askHookVerify(nHex, sig, M), true, '훅 방식 검증 통과');
  const M2 = L.askSignText({ ...req, questions: [req.questions[1], req.questions[0]] }, 'answer', answers); assert.notStrictEqual(M2, M, '질문 순서가 M 에 든다');
  assert.strictEqual(askHookVerify(nHex, sig, M2), false, '다른 M 은 실패');
  assert.strictEqual(askHookVerify(nHex, sig.replace(/.$/, (c) => (c === '0' ? '1' : '0')), M), false, '서명 한 글자가 바뀌면 실패');
  const Mt = L.askSignText(req, 'terminal', {}); assert.strictEqual(Mt, 'maru-ask-v2\ntoolu_01Ex\nterminal', 'terminal 은 세 줄');
  assert.strictEqual(L.askSignText({ id: 'toolu_01Ex' }, 'terminal', {}), Mt); assert.strictEqual(askHookVerify(nHex, sign(Mt), Mt), true);
  assert.strictEqual(L.askSignText(req, 'answer', { [req.questions[0].question]: 'x' }), null, '값이 빠지면 만들지 않는다'); assert.strictEqual(L.askSignText(req, 'bogus', {}), null); assert.strictEqual(L.askSignText(null, 'terminal', {}), null);
  const pr = { id: 'q', questions: [{ question: '__proto__' }] }; const o = Object.create(null); o.__proto__ = 'v'; assert.ok(L.askSignText(pr, 'answer', o).endsWith(hx('__proto__') + ':' + hx('v')));
});
t('질문 카드: 훅·앱 검증용 예시 한 벌(출력)', () => {
  const req = { id: 'toolu_01Example', questions: [{ question: '어느 쪽으로 갈까요?' }, { question: 'Pick "one", please 😀' }] };
  const answers = { '어느 쪽으로 갈까요?': '왼쪽, 오른쪽', 'Pick "one", please 😀': "it's 😀" };
  const M = L.askSignText(req, 'answer', answers); const h = require('crypto').createHash('sha256').update(M, 'utf8').digest('hex');
  assert.ok(/^[0-9a-f]{64}$/.test(h));
  if (process.env.MARU_ASK_SHOW) console.log('M=' + JSON.stringify(M) + '\nsha256=' + h);
});
t('질문 카드: pid 조상 판정(askAncestorStep·askAncestorOf)', () => {
  assert.strictEqual(L.askAncestorStep(100, 100), 'ok'); assert.strictEqual(L.askAncestorStep(200, 100), 'next');
  for (const x of [1, 0, -5, null, NaN, 1.5, '100', undefined, 2 ** 60]) assert.strictEqual(L.askAncestorStep(x, 100), 'fail', String(x));
  const tbl = new Map([[500, 400], [400, 300], [300, 200], [200, 100], [100, 1], [9000, 8000], [8000, 1]]); const f = (p) => (tbl.has(p) ? tbl.get(p) : null);
  assert.strictEqual(L.askAncestorOf(500, 200, f), true, '조상'); assert.strictEqual(L.askAncestorOf(500, 400, f), true, '바로 위 부모'); assert.strictEqual(L.askAncestorOf(500, 100, f), true);
  assert.strictEqual(L.askAncestorOf(9000, 100, f), false, '다른 계통(1 에 닿음)'); assert.strictEqual(L.askAncestorOf(500, 9000, f), false, '자손은 조상이 아니다');
  assert.strictEqual(L.askAncestorOf(500, 500, f), false, '자기 자신은 조상이 아니다'); assert.strictEqual(L.askAncestorOf(777, 100, f), false, '표에 없음(읽기 실패)');
  assert.strictEqual(L.askAncestorOf(500, 1, f), false); assert.strictEqual(L.askAncestorOf(500, 0, f), false); assert.strictEqual(L.askAncestorOf(1, 100, f), false); assert.strictEqual(L.askAncestorOf(500, 200, null), false);
  const chain = (n) => (p) => (p >= 1000 && p < 1000 + n ? p + 1 : null); // 1000 -> 1001 -> ... 사슬
  assert.strictEqual(L.askAncestorOf(1000, 1016, chain(40)), true, '16번째 부모까지'); assert.strictEqual(L.askAncestorOf(1000, 1017, chain(40)), false, '17번째는 한도 밖');
  assert.strictEqual(L.ASK_ANCESTOR_MAX, 16);
  const loop = (p) => (p === 10 ? 11 : p === 11 ? 10 : null); assert.strictEqual(L.askAncestorOf(10, 99, loop), false, '고리는 16번에서 멈춘다');
  // 실제 ps: 자기 프로세스의 부모는 ps 로 읽은 부모 pid 와 같다(조상 확인 한 번)
  const { execFileSync } = require('child_process');
  const ppidOf = (p) => { try { const x = execFileSync('/bin/ps', ['-o', 'ppid=', '-p', String(p)], { timeout: 1000, encoding: 'utf8' }).trim(); return /^\d+$/.test(x) ? Number(x) : null; } catch { return null; } };
  assert.strictEqual(ppidOf(process.pid), process.ppid); if (process.ppid > 1) assert.strictEqual(L.askAncestorOf(process.pid, process.ppid, ppidOf), true);
});
t('기억 그래프: 휠·트랙패드 확대 배율(graphWheelFactor)', () => {
  const f = L.graphWheelFactor;
  assert.strictEqual(f(0, false), 1); assert.strictEqual(f(NaN, true), 1); assert.strictEqual(f(undefined, false), 1);
  assert.ok(f(-5, true) > 1 && f(5, true) < 1, '위로(음수)는 확대, 아래로는 축소'); assert.ok(Math.abs(f(-5, true) * f(5, true) - 1) < 1e-9, '확대와 축소가 대칭');
  assert.ok(f(-5, true) > f(-5, false), '벌리기가 두 손가락 쓸기보다 민감하다'); assert.ok(f(-5, false) > Math.exp(5 * 0.0016), '예전(0.0016)보다 민감하다');
  assert.ok(Math.abs(f(-5, true) - Math.exp(0.1)) < 1e-9, '벌리기 deltaY 5 는 약 10%');
  assert.ok(Math.abs(f(-1000, false) - Math.exp(L.GRAPH_WHEEL_MAX_STEP)) < 1e-9 && Math.abs(f(1000, true) - Math.exp(-L.GRAPH_WHEEL_MAX_STEP)) < 1e-9, '한 번의 폭은 묶인다');
  const mv = require('fs').readFileSync(require('path').join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  assert.ok(mv.includes('zoomAt(Lib.graphWheelFactor(e.deltaY, e.ctrlKey === true), e.clientX - r.left, e.clientY - r.top);'));
});
t('기억 알림: 새 기억 파일만 고르고 토스트 한 줄을 만든다(memNewNames·memToastView)', () => {
  assert.deepStrictEqual(L.memNewNames(null, ['a.md']), [], '첫 점검은 알리지 않는다');
  assert.deepStrictEqual(L.memNewNames(new Set(['a.md']), ['b.md', 'a.md', 'MEMORY.md', 'Bad Name.md', 'c.txt', 'journal', 7]), ['b.md']);
  assert.deepStrictEqual(L.memFileNames(['a.md', 'MEMORY.md', 'x', 'b.md']), ['a.md', 'b.md']);
  assert.strictEqual(L.memToastView([], 'ko'), null); assert.strictEqual(L.memToastView([{ slug: '../x' }], 'ko'), null);
  const one = [{ slug: 'app-replace', type: 'feedback', name: 'app-replace', titles: { ko: '앱 교체 지시', en: 'App replace' } }];
  assert.deepStrictEqual(L.memToastView(one, 'ko'), { title: '앱 교체 지시', more: 0, type: 'feedback', slug: 'app-replace' });
  assert.strictEqual(L.memToastView(one, 'en').title, 'App replace');
  const v = L.memToastView(one.concat([{ slug: 'b', type: 'weird', name: 'b' }, { slug: 'c' }]), 'ko'); assert.strictEqual(v.more, 2);
  assert.strictEqual(L.memToastView([{ slug: 'b', type: 'weird', name: 'B 이름' }], 'ko').type, 'reference'); assert.strictEqual(L.memToastView([{ slug: 'b' }], 'ko').title, 'b');
  for (const k of ['mem.toast.one', 'mem.toast.many', 'mem.toast.go', 'mem.toast.close']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(APP_DIR, f), 'utf8');
  const main = srcText('main.js'); const pre = rd('preload.js'); const ren = srcText('renderer/renderer.js'); const html = rd('renderer/index.html');
  assert.ok(/if \(!stt\) \{ memWatchState\.set\(space, \{ known: new Set\(L\.memFileNames\(names\)\), mtimes: cur \}\); return; \}/.test(main), '켤 때 있던 기억은 알리지 않는다');
  assert.ok(/return it \? \{ slug: L\.memViewSlug\(space, it\.slug\), type: it\.type, name: it\.name, titles: it\.titles \} : null;/.test(main), '본문은 화면에 보내지 않는다');
  assert.ok(/if \(!\(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK\)\) setInterval\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?memWatch, L\.MEM_TOAST_POLL_MS\)/.test(main), '시험 실행은 실제 기억 폴더를 보지 않는다');
  assert.ok(/ipcRenderer\.on\('mem:new'/.test(pre) && /window\.maru\.onMemNew\(/.test(ren) && /id="mem-toast"[^>]*role="status"[^>]*hidden/.test(html));
  assert.ok(/\$\('mem-toast-t'\)\.textContent = /.test(ren) && !/mem-toast[^;]*innerHTML/.test(ren), '제목은 textContent 로만 그린다');
});
t('화면 확인 길(R34): 끊긴 턴·시작 전·백그라운드 작업만 남은 때를 넘기고, waiting·진행 중인 턴은 넘기지 않는다(readCanSendScreen·readScreenOk)', () => {
  const T0 = 1700000000000;
  const base = { claudeUp: false, hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: T0, talkRole: 'assistant', talkAt: T0, inAt: T0 - 60000, startAt: T0 - 600000, talkUserAt: T0 - 30000 };
  assert.strictEqual(L.readScreenOk(L.readCanSend(base), base), false, '평소 길이 통과하면 넘기지 않는다');
  const pass = [[{ rawState: 'busy' }, 'failed'], [{ talkRole: 'user' }, 'failed'], [{ ux: 'none', rawState: null }, 'first'], [{ recAt: T0 - 700000 }, 'first'], [{ talkRole: null }, 'first'], [{ bg: 2 }, 'busy'], [{ inAt: T0 + 5000, talkRole: 'user' }, 'failed'], [{ dirty: true, rawState: 'busy' }, 'failed']];
  for (const [over, why] of pass) {
    const c = { ...base, ...over };
    assert.strictEqual(L.readCanSend(c).reason, why, JSON.stringify(over));
    assert.deepStrictEqual(L.readCanSendScreen(c), { ok: true }, JSON.stringify(over));
    assert.strictEqual(L.readScreenOk(L.readCanSend(c), c), true, JSON.stringify(over));
    const q = { ...c, quietMs: 10 };
    assert.deepStrictEqual(L.readCanSendScreen(q), { ok: false, reason: 'settling' }); assert.strictEqual(L.readScreenOk(L.readCanSend(q), q), true, '가라앉기는 부르는 쪽이 다시 본다');
  }
  const keep = [[{ hasTerm: false }, 'nosession'], [{ cc: false }, 'nosession'], [{ procName: 'zsh' }, 'notclaude'], [{ knownName: '' }, 'notclaude'], [{ ux: 'waiting' }, 'waiting'], [{ ux: 'busy' }, 'busy'], [{ ux: 'busy', bg: 1 }, 'busy'], [{ rawState: 'waiting' }, 'waiting'], [{ ux: 'none', rawState: 'waiting' }, 'waiting'], [{ ux: 'none', rawState: 'busy' }, 'busy'],
    [{ ux: 'unknown' }, 'nosession'], [{ ux: 'turnEnded' }, 'nosession'], [{ hooked: false }, 'nosession'], [{ bracketed: false }, 'nosession'], [{ bg: NaN }, 'nosession'], [{ bg: -1 }, 'nosession']];
  for (const [over, why] of keep) {
    const c = { ...base, rawState: 'busy', ...over };
    assert.deepStrictEqual(L.readCanSendScreen(c), { ok: false, reason: why }, JSON.stringify(over));
    assert.strictEqual(L.readScreenOk(L.readCanSend(c), c), false, JSON.stringify(over));
  }
  assert.strictEqual(L.readScreenOk({ ok: false, reason: 'busy' }, { ...base, rawState: 'busy', ux: 'idle', bg: 1 }), false, '기록이 busy 인 턴은 백그라운드 작업만 남은 것이 아니다');
  assert.strictEqual(L.readScreenOk({ ok: false, reason: 'settling' }, base), false); assert.strictEqual(L.readScreenOk({ ok: false, reason: 'nosession' }, base), false); assert.strictEqual(L.readScreenOk(null, base), false); assert.strictEqual(L.readScreenOk({ ok: false, reason: 'failed' }, null), false);
  const main = srcText('main.js');
  const box = (inner) => { const lines = ['답변', '─'.repeat(40), ...inner, '─'.repeat(40), '  ? for shortcuts']; return { lines, plain: lines.slice(), cursorX: 2, cursorY: 2, rows: 24, cols: 80 }; };
  assert.strictEqual(L.stopScreenState(box(['> 쓰던 글'])).box, 'filled'); assert.strictEqual(L.stopScreenState(box(['❯ 1. Yes', '  2. No'])).box, 'none', '상자 안의 번호 선택지는 쓰던 글이 아니다'); assert.strictEqual(L.stopScreenState(box(['> 질문', '❯ 2) 아니오'])).box, 'none');
  for (const k of ['read.input.readyhold', 'read.input.readyblock', 'read.input.starting', 'read.hold.tag.ready']) { assert.ok(typeof I.STR.ko[k] === 'string' && I.STR.ko[k] && typeof I.STR.en[k] === 'string' && I.STR.en[k], k); assert.ok(!/claude/i.test(I.STR.ko[k] + I.STR.en[k])); }
  assert.ok(main.includes("return L.readSendRouteLock(cx, false); })() : '',") && srcText('lib.js').includes("return r.can.reason === 'nosession' && !(c && c.hooked === true) ? 'nohook' : r.can.reason;"), '훅이 없는 세션은 맡아 두기 대상이 아니다');
  const ren = srcText('renderer/renderer.js'); assert.ok(ren.includes("if (hh && r === 'settling' && (hh.tries || 0) < 5) { hh.tries = (hh.tries || 0) + 1; hh.endAt = null;"), '가라앉기 거부는 맡은 채로 다섯 번까지 다시 보낸다');
  assert.strictEqual(L.readScreenBase({ ...base, bg: 3 }), null); assert.strictEqual(L.readScreenBase(null), 'nosession');
  assert.ok(main.includes("if (rt === 'screen') return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: true, plain: true, screen: true });"), '화면 확인 길은 readSendChecked 로만 쓴다');
  assert.strictEqual((main.match(/readCanSendScreen\(/g) || []).length, 5, 'main 에서 readCanSendScreen 을 부르는 곳은 readSendChecked 의 gate 뿐이다(글과 슬래시 명령, 하위 세션 이어 지시, 자동 깨움, 연결 카드의 이어서 하기 다섯 길; 미리 잠금은 lib 의 readSendRouteLock 이 본다)');
  assert.ok(main.includes("READ.readSendChecked(w, head.text, gate, { plain: true, screen: true, tell: true })") && main.includes("const TELL_SCREEN_GATE = (cx) => L.readCanSendScreen(cx);"), '이어 지시도 readSendChecked 로만 쓴다(쓰던 글은 지우지 않는다, 끼워넣기 gate 도 readCanSendScreen 을 거친다)');
  assert.ok(main.includes("if (L.readScreenOk(scan, sc)) return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: arg.auto !== true, screen: true, auto: arg.auto === true });"), '슬래시 명령도 화면 확인 길로 보낸다. 맡아 둔 명령(auto)은 쓰던 글을 지우지 않는다');
  { // /compact·/clear 뒤 되살린 작업 공간(claudeUp 거짓)의 슬래시 명령(`/model opus` 등): 첫 메시지 길이 nosession 으로 막으므로 화면 확인 길로 가야 한다(보통 글과 같은 판정)
    const T1 = 1700000000000; const st = T1 - 600000;
    const cx = { ...base, claudeUp: false, rawState: 'idle', recAt: T1, ux: 'idle', inN: 7, startAt: st };
    const sc = L.sessCtx(cx, { at: T1 + 5000, sid: 'x', source: 'compact' }, { startAt: st, sessInN: 7, now: T1 + 6000 });
    assert.strictEqual(sc.ux, 'none'); assert.strictEqual(sc.rawState, null);
    assert.strictEqual(L.readCanSend(sc).reason, 'first'); assert.strictEqual(L.readCanSendFirst(sc).reason, 'nosession', '되살린 작업 공간은 첫 메시지 길이 받지 못한다');
    assert.strictEqual(L.readSendRoute(sc, false).route, 'screen', '압축 뒤에는 화면 확인 길');
    assert.ok(main.includes("if (L.readSendRoute(sc, false).route === 'first') return readSendChecked(w, c.text, (cx) => firstReasonOf(L.readCanSendFirst(cx)), { auto: arg.auto === true });"), '슬래시 명령의 첫 메시지 길도 readSendRoute 가 고른다');
    assert.ok(!main.includes("if (scan.reason === 'first' && sc.rawState == null && sc.ux === 'none') return readSendChecked("), '첫 메시지 꼴이라고 무조건 첫 메시지 길로 보내지 않는다');
  }
});
t('읽기 화면 우선 보내기: touched·draft 만 풀고 나머지 거부는 그대로다(readCanSendForce·readForceOk)', () => {
  const T0 = 1700000000000;
  const base = { claudeUp: true, hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', hooked: true, ux: 'idle', bg: 0, bracketed: true, quietMs: 5000, dirty: false, rawState: 'idle', recAt: T0, talkRole: 'assistant', talkAt: T0, inAt: T0 - 60000, startAt: T0 - 600000, talkUserAt: T0 - 30000 };
  assert.deepStrictEqual(L.readCanSend(base), { ok: true }, '바탕 문맥은 평소 길을 통과한다');
  const touched = { ...base, inAt: T0 + 5000 }; const draft = { ...base, dirty: true }; const both = { ...base, inAt: T0 + 5000, dirty: true };
  assert.strictEqual(L.readCanSend(touched).reason, 'touched'); assert.strictEqual(L.readCanSend(draft).reason, 'draft');
  for (const c of [touched, draft, both]) { assert.deepStrictEqual(L.readCanSendForce(c), { ok: true }); assert.strictEqual(L.readForceOk(L.readCanSend(c), c), true); }
  assert.strictEqual(L.readForceOk(L.readCanSend(base), base), false, '평소 길이 통과하면 우선 보내기로 넘기지 않는다');
  const keep = [[{ hasTerm: false }, 'nosession'], [{ cc: false }, 'nosession'], [{ procName: 'zsh' }, 'notclaude'], [{ ux: 'waiting' }, 'waiting'], [{ ux: 'busy' }, 'busy'], [{ bg: 1 }, 'busy'], [{ hooked: false }, 'nosession'],
    [{ ux: 'none', rawState: null }, 'first'], [{ rawState: 'busy' }, 'failed'], [{ bracketed: false }, 'nosession'], [{ recAt: T0 - 700000 }, 'first'], [{ talkRole: null }, 'first'], [{ talkRole: 'user' }, 'failed'], [{ quietMs: 10 }, 'settling']];
  for (const [over, why] of keep) {
    const c = { ...both, ...over };
    assert.deepStrictEqual(L.readCanSendForce(c), { ok: false, reason: why }, JSON.stringify(over));
    assert.strictEqual(L.readForceOk(L.readCanSend(c), c), false, JSON.stringify(over));
  }
  assert.strictEqual(L.readForceOk({ ok: false, reason: 'busy' }, touched), false, '이유가 touched·draft 가 아니면 넘기지 않는다'); assert.strictEqual(L.readForceOk(null, touched), false);
  assert.deepStrictEqual(L.readCanSendForce(null), { ok: false, reason: 'nosession' }); assert.deepStrictEqual(L.readCanSendForce('x'), { ok: false, reason: 'nosession' });
  for (const k of ['read.input.force', 'read.input.force-screen', 'read.input.force-unsent', 'read.input.force-cleared']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js');
  const rsc = main.slice(main.indexOf('async function readSendChecked'), main.indexOf('// ---- Esc 로 멈추기(read:stop)'));
  const iState = rsc.indexOf("if (clear && s0 && s0.box === 'filled')"); const iClear = rsc.indexOf('TUI.write(w, L.READ_STOP_CLEAR'); const iEmpty = rsc.indexOf('const pbv = L.promptBoxCheck(snap); if (!pbv.ok && !adopt)'); const iPaste = rsc.indexOf('TUI.write(w, paste');
  assert.ok(iState > 0 && iState < iClear && iClear < iEmpty && iEmpty < iPaste, '상자에 글이 있을 때만 지우고, 빈 상자를 확인한 뒤에 붙여넣는다');
  assert.ok(!/await/.test(rsc.slice(iState, iClear)), '화면을 읽은 뒤 Ctrl+C 를 쓰기까지 기다리는 곳이 없다');
  assert.ok(rsc.includes("if (s0 && s0.key) return { ok: false, reason: 'busy' };") && rsc.includes('if (w.ptyInN !== inN0) return { ok: false, reason: reasonScreen };') && (rsc.match(/w\.ptyInN !== clearInN\) return \{ ok: false, reason: 'force-cleared' \}/g) || []).length === 2 && (rsc.match(/READ_STOP_CLEAR[,)]/g) || []).length === 2, 'Ctrl+C 는 한 번만 쓴다');
  assert.ok(rsc.includes('const s0 = (clear || screen) && snap ? L.stopScreenState(snap) : null;') && rsc.includes("if (clear && s0 && s0.box === 'filled')"), '지우기는 opts.clear 일 때만, 화면 확인 길은 지우지 않아도 esc to interrupt 를 본다');
  const i0 = main.indexOf("ipcMain.handle('read:send'"); const h = main.slice(i0, main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기', i0));
  assert.strictEqual((h.match(/if \((?:L\.readForceOk\(scan, sc\)(?: && arg\.auto !== true)?|rt === 'force')\) return readSendChecked\(w, c\.text, \(cx\) => L\.readCanSendForce\(cx\), \{ clear: true/g) || []).length, 2, '우선 보내기는 화면을 확인하는 길로만 간다');
  assert.ok(h.indexOf("if (rt === 'force')") > h.indexOf('return readSendBusy(') && h.indexOf("if (rt === 'force')") < h.indexOf("const data = '\\x1b[200~'"), '확인 없이 쓰는 평소 길에는 섞이지 않는다');
  assert.ok(/if \(fw && fw\.sf === true && noteKey === ''\) noteKey = 'force';/.test(ren) && !ren.includes("noteKey = 'force-img'")); // 이미지를 붙인 글도 같은 길로 간다
  assert.strictEqual(L.readForceOk(L.readCanSend({ ...touched, claudeUp: false }), { ...touched, claudeUp: false }), true, '시작 때 되살린 작업 공간은 claudeUp 이 늘 거짓이다: 답변 기록이 있으면 넘긴다');
  assert.strictEqual(L.readForceOk(L.readCanSend({ ...touched, knownName: '' }), { ...touched, knownName: '' }), false, 'claude 이름을 기억하지 못했으면 넘기지 않는다');
  assert.strictEqual(L.readForceBase({ ...touched, claudeUp: false, bracketed: false }), 'nosession'); assert.strictEqual(L.readForceBase(null), 'nosession');
  assert.ok(/const baseOf = screen \? L\.readScreenBase : clear \|\| upOk \? L\.readForceBase : L\.readFirstBase;/.test(main) && main.includes('if (scan.ok) return readSendChecked(w, c.text, (cx) => L.readCanSend(cx), { upOk: true, auto: arg.auto === true });'), '답변 직후 판정을 통과한 슬래시 명령은 claudeUp 을 보지 않는다(되살린 작업 공간)');
  assert.ok(/ctx: screen \? L\.readScreenCtx\(readCtxOf\(w, n\)\) : clear \|\| upOk \? \{ \.\.\.readCtxOf\(w, n\), claudeUp: true \} : readCtxOf\(w, n\)/.test(main), '붙여넣은 뒤 확인도 같은 공통 조건을 쓴다');
  assert.ok(/const g = gate\(readCtxOf\(w, Date\.now\(\)\)\); if \(g\.ok\) \{ snap = sn; break; \} if \(g\.reason !== 'settling'\) return \{ ok: false, reason: 'force-cleared' \};/.test(main), '지운 뒤에는 출력이 조용해질 때까지 기다린다');
});
t('Finder에서 보기: 링크 폴더·없는 폴더·남의 폴더를 거부하고 렌더러가 준 경로를 쓰지 않는다(wsRevealVerdict)', () => {
  const dir = { isDirectory: () => true, isSymbolicLink: () => false, uid: 501 }; const link = { isDirectory: () => false, isSymbolicLink: () => true, uid: 501 }; const file = { isDirectory: () => false, isSymbolicLink: () => false, uid: 501 };
  assert.deepStrictEqual(L.wsRevealVerdict({ lst: dir, st: dir, real: '/a/b', uid: 501 }), { ok: true, path: '/a/b' });
  assert.strictEqual(L.wsRevealVerdict({ lst: link, st: dir, real: '/a/b', uid: 501 }).reason, 'link', '마지막 조각이 링크면 거부한다');
  assert.strictEqual(L.wsRevealVerdict({ lst: null, st: null, real: '', uid: 501 }).reason, 'no-folder');
  assert.strictEqual(L.wsRevealVerdict({ lst: file, st: file, real: '/a/b', uid: 501 }).reason, 'no-folder', '폴더가 아니면 거부한다');
  assert.strictEqual(L.wsRevealVerdict({ lst: dir, st: { ...dir, uid: 0 }, real: '/a/b', uid: 501 }).reason, 'owner');
  assert.strictEqual(L.wsRevealVerdict({ lst: dir, st: dir, real: 'a/b', uid: 501 }).reason, 'no-folder', '절대 경로만 받는다');
  assert.strictEqual(L.wsRevealVerdict().ok, false);
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('ws:reveal'"), main.indexOf('// ---- 답변 속 경로 열기 ----'));
  assert.ok(/^ipcMain\.handle\('ws:reveal', \(e, id\) => \{/.test(h), '인자는 작업 공간 id 하나다');
  assert.ok(/const w = wsFrom\(e, id\);/.test(h) && /fs\.lstatSync\(w\.cwd\)/.test(h) && /fs\.realpathSync\(w\.cwd\)/.test(h), '경로는 main 이 가진 w.cwd 다');
  assert.ok(/shell\.showItemInFolder\(v\.path\)/.test(h) && !/openPath|openExternal|term\.write|TUI\.write|markIn/.test(h), '판정한 실제 경로만 보이고, 열지 않고, pty 에 쓰지 않는다');
  assert.ok(h.indexOf('L.wsRevealVerdict(') < h.indexOf('shell.showItemInFolder('));
  assert.ok(/revealWorkspace: \(id\) => ipcRenderer\.invoke\('ws:reveal', String\(id\)\),/.test(pre));
  assert.strictEqual((main.match(/showItemInFolder\(/g) || []).length, 5, 'showItemInFolder 는 이 자리, 미리보기의 Finder 보기(files:reveal), 사용자가 고른 곳에 저장한 진단 파일(main/diag.js)과 백업(main/backup.js), 처음부터 다시 시작 실패 창(reset:start)에서만 부른다');
});
t('사용자 말풍선: 짝이 맞는 붙여넣기 표지만 가르고 나머지는 글자 그대로 둔다(readUserParts)', () => {
  const sent = L.readPasteSend(['메모 첫 줄\n둘째 줄', 'x'], '이걸 정리해 줘');
  const r = L.readUserParts(sent);
  assert.strictEqual(r.text, '이걸 정리해 줘'); assert.deepStrictEqual(r.pastes.map((p) => [p.text, p.lines, p.head]), [['메모 첫 줄\n둘째 줄', 2, '메모 첫 줄'], ['x', 1, 'x']]);
  const d = L.readUserParts('앞 글\n\n<pasted_content id="4d70">\n본문 a\n본문 b\n</pasted_content id="4d70">\n\n뒤 글');
  assert.strictEqual(d.text, '앞 글\n\n뒤 글'); assert.strictEqual(d.pastes[0].text, '본문 a\n본문 b');
  const whole = L.readUserParts('\n\n<pasted_content id="4628">\n' + sent + '\n</pasted_content id="4628">\n'); // Claude Code 가 입력 전체를 감싼 꼴: 겉을 벗기고 안의 카드만 가른다
  assert.strictEqual(whole.text, '이걸 정리해 줘'); assert.deepStrictEqual(whole.pastes.map((p) => p.text), ['메모 첫 줄\n둘째 줄', 'x']); assert.ok(!('wrap' in whole.pastes[0]));
  assert.deepStrictEqual(L.readUserParts('<pasted_content>\n여러 줄로\n친 글\n</pasted_content>'), { text: '여러 줄로\n친 글', pastes: [] }); // 전체가 한 덩이면 말풍선 글로 그린다
  const nest = L.readUserParts('<pasted_content id="aa">\n<pasted_content id="bb">\nz\n</pasted_content id="bb">\n</pasted_content id="aa">'); assert.strictEqual(nest.pastes.length, 0); assert.ok(nest.text.includes('<pasted_content id="bb">')); // 한 번만 벗긴다
  for (const raw of ['<PASTED1>\n닫는 줄 없음', '글 안의 <PASTED1> 은 그대로\n</PASTED1>', '<PASTED1>\n\n</PASTED1>', '<pasted_content id="4d70">\na\n</pasted_content id="ffff">', ' <PASTED1>\na\n</PASTED1>', '<PASTED0>\na\n</PASTED0>', '<b>\na\n</b>', '표지 없음']) {
    const x = L.readUserParts(raw); assert.strictEqual(x.text, raw, raw); assert.strictEqual(x.pastes.length, 0);
  }
  const many = Array.from({ length: L.READ_USER_PASTE_MAX + 2 }, (_, i) => '<PASTED' + (i + 1) + '>\nv' + i + '\n</PASTED' + (i + 1) + '>').join('\n\n');
  const m = L.readUserParts(many); assert.strictEqual(m.pastes.length, L.READ_USER_PASTE_MAX); assert.ok(m.text.includes('<PASTED' + (L.READ_USER_PASTE_MAX + 1) + '>'));
  assert.strictEqual([...L.readUserParts('<PASTED1>\n' + '가'.repeat(200) + '\n</PASTED1>').pastes[0].head].length, 61);
  const idc = L.readUserParts('앞\n<pasted_content id="ab12">\n본문\n</pasted_content>\n뒤'); assert.strictEqual(idc.pastes.length, 0); assert.ok(idc.text.includes('<pasted_content id="ab12">')); // id 가 있으면 같은 id 로만 닫는다
  const two = L.readUserParts('<pasted_content id="a1">\nx\n</pasted_content id="a1">\n<pasted_content id="b2">\ny\n</pasted_content id="b2">'); assert.strictEqual(two.pastes.length, 2); assert.strictEqual(two.text, '');
  assert.strictEqual(L.readUserParts('<PASTED1>\nz\n</PASTED1>\n이 그림 [Image #1] 을 봐').text, '이 그림 [Image #1] 을 봐'); // [Image #N] 표시는 지우지 않는다
  { // 그림을 붙여 보낸 글: Claude Code 가 감싼 덩이 앞에 [Image #N] 이 남아도 겉을 벗겨 카드와 사용자가 친 글을 나눈다
    const inside = '<PASTED1>\n첫 줄\n둘째 줄\n</PASTED1>\n\n이거 전에 고쳤나?';
    for (const raw of ['[Image #10]\n<pasted_content id="9c">\n' + inside + '\n</pasted_content id="9c">', '[Image #10] <pasted_content id="9c">\n' + inside + '\n</pasted_content id="9c">', '[Image #10] [Image #11]\n\n<pasted_content>\n' + inside + '\n</pasted_content>']) {
      const r = L.readUserParts(raw); assert.deepStrictEqual(r.pastes.map((p) => p.text), ['첫 줄\n둘째 줄'], raw);
      assert.strictEqual(L.readUserImgHide(r.text), '이거 전에 고쳤나?', raw); assert.ok(L.readUserImgNums(r.text).includes(10), raw);
    }
    const kept = L.readUserParts('[Image #1] 앞 글\n<pasted_content id="9c">\na\nb\n</pasted_content id="9c">'); assert.strictEqual(kept.pastes.length, 1); assert.strictEqual(kept.text, '[Image #1] 앞 글'); // 다른 글이 있으면 덩이를 카드로 둔다(전과 같다)
    assert.strictEqual(L.readUserImgHide('[Image #9]그리고 프론트한테는'), '그리고 프론트한테는'); assert.strictEqual(L.readUserImgHide('[Image #10]'), '');
    assert.strictEqual(L.readUserImgHide('[Image #1] [Image #2] 이 그림\n[Image #3]\n둘째'), '이 그림\n둘째'); assert.strictEqual(L.readUserImgHide('글 [Image #0] [Image x]'), '글 [Image #0] [Image x]');
    assert.strictEqual(L.readUserImgHide(null), ''); assert.strictEqual(L.readUserImgHide('그림 없음'), '그림 없음');
  }
  for (const lg of ['ko', 'en']) assert.ok(I.t(lg, 'read.qpaste.label1') !== 'read.qpaste.label1' && !/lines/.test(I.t(lg, 'read.qpaste.label1')));
  { // 잘린 글의 붙여넣은 글 표지 닫기(readPasteCloseCut)
    const C = L.readPasteCloseCut;
    assert.strictEqual(C('<pasted_content id="ab">\n<PASTED1>\nx\ny'), '<pasted_content id="ab">\n<PASTED1>\nx\ny\n</PASTED1>\n</pasted_content id="ab">');
    assert.strictEqual(C('<PASTED1>\nx\n</PAS'), '<PASTED1>\nx\n</PASTED1>'); // 잘린 닫는 줄 조각은 버린다
    assert.strictEqual(C('<pasted_content id="ab">\n<PASTED1>\nx\n</PASTED1>\n뒤'), '<pasted_content id="ab">\n<PASTED1>\nx\n</PASTED1>\n뒤\n</pasted_content id="ab">'); // 닫힌 것은 그대로
    assert.strictEqual(C('[Image #1] <pasted_content>\na'), '[Image #1] <pasted_content>\na\n</pasted_content>');
    for (const s of ['짝 맞음 <PASTED1>', '<PASTED1>\na\n</PASTED1>', '글만', '', null]) assert.strictEqual(C(s), typeof s === 'string' ? s : '');
    const U = (text) => JSON.stringify({ v: 1, at: 1, role: 'user', text });
    assert.strictEqual(L.TALK_USER_MAX, 200000); // 기록 훅의 글 상한(talk-log.sh MAXTEXT)과 같다: 기록한 글을 화면에서 다시 자르지 않는다
    const mid = 'ㄴ'.repeat(30000); const midR = L.talkParse(U(mid)).items[0]; assert.strictEqual(midR.text, mid); assert.strictEqual(midR.cut, undefined); // 2만 자를 넘는 붙여넣기도 그대로
    // 잘린 긴 붙여넣기(사용자 화면 12-21): 감싼 덩이와 <PASTED1> 의 닫는 줄이 잘려 나가도 카드로 갈라진다(표지 줄이 글자 그대로 보이지 않는다)
    const big = '<pasted_content id="fb73">\n<PASTED1>\n' + 'gradle 출력 줄\n'.repeat(30000) + '</PASTED1>\n\n빌드 통과했어\n</pasted_content id="fb73">';
    const bi = L.talkParse(U(big)).items[0]; assert.strictEqual(bi.cut, true);
    const bp = L.readUserParts(bi.text); assert.strictEqual(bp.pastes.length, 1); assert.ok(!/<\/?(PASTED|pasted_content)/.test(bp.text), bp.text.slice(0, 80)); assert.ok(bp.pastes[0].head.startsWith('gradle'));
    const r = L.readUserParts(C('<pasted_content id="fb73">\n<PASTED1>\nevan@mac % ./gradlew\n줄')); assert.strictEqual(r.pastes.length, 1); assert.strictEqual(r.text, '');
  }
  assert.deepStrictEqual(L.readUserParts(null), { text: '', pastes: [] }); assert.strictEqual(L.readUserParts('a\r\nb').text, 'a\nb');
  const rd = srcText('renderer/renderer.js'); const seg = rd.slice(rd.indexOf('function openReadPaste'), rd.indexOf("if (it.lost === true)"));
  assert.ok(/Lib\.readUserParts\(full\)/.test(seg) && !/innerHTML/.test(seg) && /\$\('rp-text'\)\.textContent = text/.test(seg));
  for (const k of ['read.qpaste.label', 'read.qpaste.open']) for (const lg of ['ko', 'en']) { assert.ok(I.t(lg, k) !== k); assert.ok(!/Claude/.test(I.t(lg, k))); }
});
t('사용자 말풍선의 그림: 번호 뽑기, 대화 기록 줄에서 그림 찾기, 시각으로 고르기', () => {
  assert.deepStrictEqual(L.readUserImgNums('[Image #2] 앞 [Image #1]뒤 [Image #2] [Image #0] [Image #x] [Image #123456]'), [2, 1]);
  assert.deepStrictEqual(L.readUserImgNums(null), []); assert.strictEqual(L.readUserImgNums(Array.from({ length: 20 }, (_, i) => '[Image #' + (i + 1) + ']').join(' ')).length, L.READ_USER_IMG_MAX);
  const data = 'iVBORw0KGgoAAAANSUhEUg=='; const mk = (o) => JSON.stringify(Object.assign({ type: 'user', timestamp: '2026-12-04T05:00:00.000Z', imagePasteIds: [3, 4], message: { role: 'user', content: [{ type: 'text', text: '[Image #3] [Image #4]' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAAAAAAAAAAAAAAAAAA' } }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }] } }, o));
  const at = Math.floor(Date.parse('2026-12-04T05:00:00.000Z') / 1000);
  assert.deepStrictEqual(L.transcriptImageOf(mk({}), 4), { at, media: 'image/jpeg', data });
  assert.strictEqual(L.transcriptImageOf(mk({}), 3).media, 'image/png');
  for (const bad of [mk({ type: 'assistant' }), mk({ isSidechain: true }), mk({ imagePasteIds: [3] }), mk({ imagePasteIds: 'x' }), '{', 'null', mk({}).replace('image/jpeg', 'image/svg+xml'), mk({}).replace(data, 'a b c d e f g h i j k l'), mk({}).replace('"base64","media_type":"image/jpeg"', '"url","media_type":"image/jpeg"')]) assert.strictEqual(L.transcriptImageOf(bad, 4), null, bad.slice(0, 60));
  assert.strictEqual(L.transcriptImageOf(mk({}), 5), null); assert.strictEqual(L.transcriptImageOf(mk({}), 0), null);
  const c = [{ at: 100, data: 'a' }, { at: 5000, data: 'b' }, { at: 0, data: 'z' }];
  assert.strictEqual(L.transcriptImagePick(c, 5010).data, 'b'); assert.strictEqual(L.transcriptImagePick(c, 90).data, 'a'); assert.strictEqual(L.transcriptImagePick(c, 2500), null); assert.strictEqual(L.transcriptImagePick(c, 0), null); assert.strictEqual(L.transcriptImagePick(null, 5), null);
  const edge = [{ at: 1000, data: 'x' }]; assert.strictEqual(L.transcriptImagePick(edge, 1600).data, 'x'); assert.strictEqual(L.transcriptImagePick(edge, 1601), null); // 정확히 600초까지
  assert.deepStrictEqual(L.transcriptImageMeta(mk({})), { at, ids: [3, 4] }); // 색인용: 번호와 시각만
  for (const bad of [mk({ type: 'assistant' }), mk({ isSidechain: true }), mk({ imagePasteIds: 'x' }), mk({ timestamp: 'x' }), '{', 'no ids']) assert.strictEqual(L.transcriptImageMeta(bad), null);
  const rows = [{ pos: 0, len: 9, at: 100, ids: [1, 2] }, { pos: 50, len: 9, at: 5000, ids: [1] }];
  assert.strictEqual(L.transcriptIndexPick(rows, 1, 5010).pos, 50); assert.strictEqual(L.transcriptIndexPick(rows, 2, 90).pos, 0); assert.strictEqual(L.transcriptIndexPick(rows, 2, 5010), null); assert.strictEqual(L.transcriptIndexPick(rows, 3, 100), null);
  const cm = new Map(); for (let i = 0; i < 9; i++) L.cachePut(cm, 'k' + i, i, 6); assert.deepStrictEqual([...cm.keys()], ['k3', 'k4', 'k5', 'k6', 'k7', 'k8']); // 상한을 넘으면 오래된 것부터
  L.cachePut(cm, 'k3', 33, 6); assert.strictEqual([...cm.keys()].pop(), 'k3'); assert.strictEqual(cm.size, 6);
  assert.strictEqual(L.readImgNoKeep(1000, 1005, 1010), true); assert.strictEqual(L.readImgNoKeep(1000, 1005, 1005 + L.READ_IMG_NO_HOLD), false); assert.strictEqual(L.readImgNoKeep(1000, 1005, 9000), true); assert.strictEqual(L.readImgNoKeep(NaN, 1, 2), false); // 방금 글의 「없음」은 잠깐만, 오래된 글은 계속
  assert.deepStrictEqual(L.readUserImgNums(L.readUserParts('<PASTED1>\n로그 [Image #7] 줄\n</PASTED1>\n질문 [Image #2]').text), [2]); // 붙여넣은 글 안의 표시는 그림으로 묻지 않는다
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const rd = srcText('renderer/renderer.js');
  const h = main.slice(main.indexOf('async function transcriptImage'), main.indexOf('// ---- 활동 기록 읽기(읽기 화면 3부)'));
  assert.ok(/L\.pathInside\(real, fs\.realpathSync\(path\.join\((?:(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?claudeDir\(\)|require\('\.\/spaces'\)\.claudeDirFor\(w && w\.space\)), 'projects'\)\)\) \|\| !real\.endsWith\('\.jsonl'\)/.test(h) && /O_NOFOLLOW/.test(h) && /st\.size > READ_IMG_FILE_MAX/.test(h)); // ~/.claude/projects 아래의 보통 .jsonl 만
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, arg\.id\)/.test(h) && /L\.imgHeaderPixels\(buf\)/.test(h) && /px > PASTE_PIXELS_MAX/.test(h) && /url\.startsWith\('data:image\/png;base64,'\)/.test(h) && !/arg\.(path|file|transcript)/.test(h)); // 경로는 받지 않고, 다시 인코딩한 PNG 만 내보낸다
  assert.ok(/L\.cachePut\(cache, key, res, big \? 6 : 60\)/.test(h) && /const cache = big \? readImgBigs : readImgThumbs/.test(h) && /readImgBusy\.size >= 4/.test(h)); // 큰 그림 캐시는 따로 6개, 동시에 4개까지
  assert.ok(/O_NONBLOCK/.test(h) && /!st\.isFile\(\)/.test(h) && /idx\.ino !== st\.ino \|\| st\.size < idx\.end/.test(h) && /row\.len > READ_IMG_LINE_MAX/.test(h) && /len <= READ_IMG_LINE_MAX/.test(main)); // 보통 파일만, 파일이 바뀌면 색인을 버린다, 긴 줄은 들지 않는다
  assert.ok(/readImg: \(id, n, at, big\) => ipcRenderer\.invoke\('read:img', \{ id: String\(id\)\.slice\(0, 64\)/.test(pre));
  const seg = rd.slice(rd.indexOf('const readImgs = new Map()'), rd.indexOf('function openReadPaste'));
  assert.ok(/READ_THUMB_RE\.test\(res\.url\)/.test(seg) && !/innerHTML/.test(seg) && /im\.src = url/.test(seg));
  assert.ok(/res\.url\.length <= Lib\.READ_IMG_URL_MAX/.test(seg) && /Lib\.readImgNoKeep\(/.test(seg) && !/'listitem'/.test(seg)); // 길이 상한, 「없음」 만료, 단추의 역할을 덮어쓰지 않는다
  assert.ok(/openModal\(\$\('dlg-readimg'\), \$\('ri-close'\), \{ close: closeReadImg \}\)/.test(rd) && /openModal\(\$\('dlg-readpaste'\), \$\('rp-close'\), \{ close: closeReadPaste \}\)/.test(rd)); // Esc 도 같은 정리 길로 닫는다
  assert.ok(/Lib\.readUserImgNums\(parts\.text\)/.test(rd)); assert.ok(/const text = Lib\.readUserImgHide\(parts\.text\)/.test(rd)); // 번호는 표시가 남은 글에서 뽑고, 그리는 글에서는 표시를 숨긴다
  for (const k of ['read.qimg.aria', 'read.qimg.title', 'read.qimg.fail']) for (const lg of ['ko', 'en']) { assert.ok(I.t(lg, k) !== k); assert.ok(!/Claude/.test(I.t(lg, k))); }
});
t('지난 대화: 닫은 대화 기록은 세션 id·폴더·제목·시각만 담고 꼴이 틀리면 버린다(pastRecOk·pastParse·pastPut·pastJson)', () => {
  const sid = (n) => '11111111-1111-4111-8111-11111111111' + n;
  const ok = { sid: sid(1), cwd: '/w/a', title: '가', at: 1000 };
  assert.strictEqual(L.pastRecOk(ok), true);
  for (const bad of [null, { ...ok, sid: 'x' }, { ...ok, cwd: 'rel/a' }, { ...ok, cwd: '/w/../a' }, { ...ok, cwd: '/w/a|b' }, { ...ok, title: '' }, { ...ok, title: 'a\nb' }, { ...ok, title: 'a‮b' }, { ...ok, title: 'x'.repeat(L.PAST_TITLE_MAX + 1) }, { ...ok, at: 0 }, { ...ok, at: 'x' }]) assert.strictEqual(L.pastRecOk(bad), false);
  assert.deepStrictEqual(L.pastParse('{'), []);
  assert.deepStrictEqual(L.pastParse(JSON.stringify({ version: 2, list: [ok] })), []);
  assert.deepStrictEqual(L.pastParse(JSON.stringify({ version: 1, list: [ok, { ...ok, at: 5 }, { sid: 'bad' }, { ...ok, sid: sid(2), text: '대화 내용' }] })), [ok, { sid: sid(2), cwd: '/w/a', title: '가', at: 1000 }], '같은 세션은 한 줄, 모르는 필드는 버린다');
  const a = L.pastPut([], ok);
  assert.deepStrictEqual(a, [ok]);
  assert.strictEqual(L.pastPut(a, { ...ok, sid: 'x' }), a, '꼴이 틀리면 목록을 그대로 돌려준다');
  const b = L.pastPut(L.pastPut(a, { ...ok, sid: sid(2), at: 2000 }), { ...ok, title: '나', at: 3000 });
  assert.deepStrictEqual(b.map((x) => [x.sid, x.title]), [[sid(1), '나'], [sid(2), '가']], '같은 세션은 합치고 새것이 앞');
  assert.strictEqual(L.pastPut(b, { ...ok, sid: sid(3) }, 2).length, 2, '상한을 넘으면 오래된 것을 버린다');
  assert.deepStrictEqual(L.pastParse(L.pastJson(b)), b);
  assert.ok(!/text|prompt|content/.test(L.pastJson(b)));
});
t('지난 대화: 대화 기록 조각에서 제목을 찾는다(pastTitleFromChunk)', () => {
  const j = (o) => JSON.stringify(o);
  const user = (text, extra) => j({ type: 'user', message: { role: 'user', content: text }, ...(extra || {}) });
  assert.strictEqual(L.pastTitleFromChunk([user('첫 질문\n둘째 줄'), user('나중 질문')].join('\n')), '첫 질문 둘째 줄');
  assert.strictEqual(L.pastTitleFromChunk([user('첫 질문'), j({ type: 'ai-title', aiTitle: '옛 제목' }), j({ type: 'ai-title', aiTitle: '새 제목' })].join('\n')), '새 제목');
  assert.strictEqual(L.pastTitleFromChunk([j({ type: 'custom-title', customTitle: '붙인 제목' }), j({ type: 'ai-title', aiTitle: '새 제목' })].join('\n')), '붙인 제목');
  assert.strictEqual(L.pastTitleFromChunk([user('<command-name>/clear</command-name>'), user('곁가지', { isSidechain: true }), user('메타', { isMeta: true }), j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }, { type: 'text', text: '배열 질문' }] } })].join('\n')), '배열 질문');
  assert.strictEqual(L.pastTitleFromChunk('itle","aiTitle":"잘린 줄"}\n' + j({ type: 'ai-title', aiTitle: '온전한 줄' }) + '\n{"type":"ai-title","aiTi'), '온전한 줄');
  assert.strictEqual([...L.pastTitleFromChunk(j({ type: 'ai-title', aiTitle: '가'.repeat(200) }))].length, L.PAST_TITLE_MAX);
  assert.strictEqual(L.pastTitleFromChunk(j({ type: 'ai-title', aiTitle: '제\u0007목\u001b[31m' })).includes('\u001b'), false);
  assert.strictEqual(L.pastTitleFromChunk([user('[Request interrupted by user for tool use]'), user('요약 글', { isCompactSummary: true }), user('진짜 질문')].join('\n')), '진짜 질문');
  assert.strictEqual(L.pastTitleFromChunk([user('중간 질문'), j({ type: 'ai-title', aiTitle: '끝 제목' })].join('\n'), true), '끝 제목');
  assert.strictEqual(L.pastTitleFromChunk(user('중간 질문'), true), ''); // 긴 파일의 끝 조각: 사용자 글은 제목이 아니다
  assert.strictEqual(L.pastTitleFromChunk([j({ type: 'custom-title', customTitle: '\u0007' }), j({ type: 'ai-title', aiTitle: '남는 제목' })].join('\n')), '남는 제목');
  for (const bad of [null, '', 'x', j({ type: 'ai-title', aiTitle: 5 }), j({ type: 'assistant', message: { content: '답' } })]) assert.strictEqual(L.pastTitleFromChunk(bad), '');
});
t('지난 대화: 대화 기록 파일의 제목이 앱 기록의 제목보다 앞선다(pastMerge files)', () => {
  const sid = (n) => '44444444-4444-4444-8444-44444444444' + n;
  const rows = L.pastMerge({
    files: [{ sid: sid(1), cwd: '/w/a', title: '파일 제목', atMs: 3000 }, { sid: sid(2), cwd: '/w/a', title: '파일만', atMs: 2000 }, { sid: 'bad', cwd: '/w/a', title: 'x', atMs: 1 }],
    open: [{ sid: sid(1), cwd: '/w/a', title: '열린 제목', atMs: 5000, wsId: 'a1b2c3d4e5f60718' }],
    closed: [{ sid: sid(2), cwd: '/w/a', title: '닫은 제목', at: 2500 }],
  });
  assert.deepStrictEqual(rows.map((r) => [r.sid, r.title, r.atMs, r.wsId, r.closedAt]), [[sid(1), '파일 제목', 5000, 'a1b2c3d4e5f60718', 0], [sid(2), '파일만', 2500, null, 2500]]);
  const many = Array.from({ length: 260 }, (_, i) => ({ sid: '55555555-5555-4555-8555-555555555' + String(i).padStart(3, '0'), cwd: '/w/a', title: 't', atMs: i + 1 }));
  assert.strictEqual(L.pastMerge({ files: many, max: L.PAST_SCAN_MAX }).length, L.PAST_SCAN_MAX);
  assert.strictEqual(L.pastMerge({ files: many }).length, L.PAST_LIST_MAX);
});
t('지난 대화: 목록은 세션마다 한 줄이고 마지막 시각 순이다(pastMerge)', () => {
  const sid = (n) => '22222222-2222-4222-8222-22222222222' + n;
  const rows = L.pastMerge({
    open: [{ sid: sid(1), cwd: '/w/a', title: '열린 제목', atMs: 5000, wsId: 'a1b2c3d4e5f60718' }, { sid: null, cwd: '/w/x', title: 'x', atMs: 9 }],
    closed: [{ sid: sid(1), cwd: '/w/old', title: '닫은 제목', at: 9000 }, { sid: sid(2), cwd: '/w/b', title: '둘', at: 7000 }],
    todos: [{ sid: sid(2), cwd: '/w/b', key: '할 일 제목', at: 8 }, { sid: sid(3), cwd: '/w/c', key: '셋', at: 1 }, { sid: sid(4), cwd: 'bad', key: '넷', at: 1 }],
  });
  assert.deepStrictEqual(rows.map((r) => [r.sid, r.cwd, r.title, r.atMs, r.wsId]), [[sid(1), '/w/a', '열린 제목', 9000, 'a1b2c3d4e5f60718'], [sid(2), '/w/b', '둘', 8000, null], [sid(3), '/w/c', '셋', 1000, null]]);
  assert.deepStrictEqual(L.pastMerge({}), []);
  const many = Array.from({ length: 80 }, (_, i) => ({ sid: '33333333-3333-4333-8333-3333333333' + String(i).padStart(2, '0'), cwd: '/w/a', title: 't', at: i + 1 }));
  assert.strictEqual(L.pastMerge({ closed: many }).length, L.PAST_LIST_MAX);
  assert.strictEqual(L.pastMerge({ closed: many, max: 3 }).length, 3);
});
t('지난 대화: 줄의 칩은 열기 판정에서 나오고 기록이 없는 대화는 줄을 만들지 않는다(pastRowView·pastAgo·pastNoticeKey)', () => {
  const row = { sid: '44444444-4444-4444-8444-444444444444', cwd: '/w/shop web', title: '가', atMs: 1000, wsId: null };
  assert.deepStrictEqual(L.pastRowView(row, { action: 'switch', wsId: 'x' }), { sid: row.sid, title: '가', folder: 'shop web', atMs: 1000, chip: 'open' });
  assert.strictEqual(L.pastRowView(row, { action: 'resume', lastMs: 5000 }).chip, '');
  assert.strictEqual(L.pastRowView(row, { action: 'resume', lastMs: 5000 }).atMs, 5000);
  assert.strictEqual(L.pastRowView(row, { action: 'new', reason: 'too-old' }).chip, 'old');
  assert.strictEqual(L.pastRowView(row, { action: 'new', reason: 'no-folder' }).chip, 'nofolder');
  for (const r of ['no-transcript', 'bad-source', 'no-source']) assert.strictEqual(L.pastRowView(row, { action: 'new', reason: r }), null);
  assert.strictEqual(L.pastRowView(null, { action: 'resume' }), null);
  const now = 10 * 86400000;
  assert.deepStrictEqual([L.pastAgo(now - 5000, now), L.pastAgo(now - 3 * 60000, now), L.pastAgo(now - 2 * 3600000, now), L.pastAgo(now - 3 * 86400000, now), L.pastAgo(0, now), L.pastAgo(now + 9000, now)], [{ unit: 'now', n: 0 }, { unit: 'min', n: 3 }, { unit: 'hour', n: 2 }, { unit: 'day', n: 3 }, null, { unit: 'now', n: 0 }]);
  for (const r of ['invalid', 'stale', 'busy-ui', 'max', 'not-ready', 'no-folder', 'no-transcript', 'dir']) { const k = L.pastNoticeKey(r); assert.strictEqual(k, 'past.err.' + r); assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k); }
  assert.strictEqual(L.pastNoticeKey('zzz'), 'past.err.invalid');
  for (const k of ['menu.past', 'past.title', 'past.open.aria', 'past.row.aria', 'past.chip.open', 'past.chip.old', 'past.chip.nofolder', 'past.empty', 'past.empty.1', 'past.empty.2', 'past.out', 'past.pick', 'past.old.title', 'past.old.detail', 'past.old.ok']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k, k);
});
t('지난 대화: 기록 파일은 내 파일만 읽고 0600 으로 쓰며 크기 상한 안에 든다(readPastFile·savePastFile·pastJson·pastSkipRecent)', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-past-')); const f = path.join(dir, 'past-sessions.json'); const uid = process.getuid();
  try {
    const rec = (i, cwd) => ({ sid: '66666666-6666-4666-8666-' + String(i).padStart(12, '0'), cwd: cwd || '/w/a', title: cwd ? '가'.repeat(L.PAST_TITLE_MAX) : '가', at: 1000 + i });
    assert.deepStrictEqual(L.readPastFile(f, uid), [], '없는 파일');
    assert.strictEqual(L.savePastFile(f, [rec(1), rec(2)]), true);
    assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
    assert.deepStrictEqual(L.readPastFile(f, uid), [rec(1), rec(2)]);
    assert.deepStrictEqual(L.readPastFile(f, uid + 1), [], '다른 사용자의 파일');
    fs.chmodSync(f, 0o664); assert.deepStrictEqual(L.readPastFile(f, uid), [], '남이 쓸 수 있는 파일'); fs.chmodSync(f, 0o600);
    const link = path.join(dir, 'link.json'); fs.symlinkSync(f, link); assert.deepStrictEqual(L.readPastFile(link, uid), [], '링크');
    fs.writeFileSync(f, 'x'.repeat(L.PAST_MAX_BYTES + 1)); assert.deepStrictEqual(L.readPastFile(f, uid), [], '크기 초과');
    const long = '/' + '가'.repeat(399);
    assert.ok(Buffer.byteLength(JSON.stringify({ version: 1, list: Array.from({ length: L.PAST_FILE_MAX }, (_, i) => rec(i, long)) }), 'utf8') > L.PAST_MAX_BYTES, '시험 입력이 상한을 넘는다');
    const big = Array.from({ length: L.PAST_FILE_MAX }, (_, i) => rec(i, long));
    const body = L.pastJson(big);
    assert.ok(Buffer.byteLength(body, 'utf8') <= L.PAST_MAX_BYTES && L.pastParse(body).length > 0 && L.pastParse(body)[0].sid === big[0].sid, '상한을 넘으면 오래된 줄부터 버린다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.strictEqual(L.pastSkipRecent(2000, 1000), true); assert.strictEqual(L.pastSkipRecent(1000, 2000), false);
  assert.strictEqual(L.pastSkipRecent(0, 0), false); assert.strictEqual(L.pastSkipRecent(undefined, 1000), false);
  const row = { sid: '44444444-4444-4444-8444-444444444444', cwd: '/w/a', title: '가', atMs: 9000, wsId: null };
  assert.strictEqual(L.pastRowView(row, { action: 'new', reason: 'too-old', lastMs: 100 }).atMs, 100, '닫은 시각이 아니라 기록의 마지막 시각');
  assert.strictEqual(L.pastRowView(row, { action: 'switch', wsId: 'x', lastMs: 100 }).atMs, 9000);
  assert.strictEqual([...L.pastMerge({ closed: [{ sid: row.sid, cwd: '/w/a', title: 'x'.repeat(81), at: 5 }] })[0].title].length, L.PAST_TITLE_MAX);
  assert.strictEqual(L.pastMerge({ closed: [{ sid: row.sid, cwd: '/w/a', title: '가', at: 5 }], todos: [{ sid: row.sid, cwd: '/w/a', key: '나', at: 9 }] })[0].closedAt, 5);
  const main = srcText('main.js');
  assert.ok(/else if \(!w\.exited\) sid = L\.validSessionUuid\(w\.pendingResume\) \? w\.pendingResume/.test(main) && /workspaces: pastOpenWs\(\)/.test(main), '아직 띄우지 않은 작업 공간의 세션도 열려 있음으로 본다');
  assert.ok(/const closed = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?resumeActive\(\) \? L\.readPastFile/.test(main) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?pastRemember\(w\); \/\/ 밀려나는/.test(main) && /w\.restartResume = dec\.sid; w\.restartTicket = \{ src: 'resume-prev'/.test(main) && !/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?addWorkspace\(real, L\.cleanWsTitle\(hit\.row\.title\)/.test(main));
  assert.ok(L.claudeLaunchCommand('s1', '/r/scripts/maru-claude.sh', null, null, '/opt/bin/claude', true).endsWith('exec /r/scripts/maru-claude.sh --resume ; exit 127\r'));
});
t('지난 대화: 세션 id 없는 이어 열기는 「고르기」 인자로만 만든다(claudeLaunchCommand)', () => {
  const u = '55555555-5555-4555-8555-555555555555';
  assert.ok(L.claudeLaunchCommand('s1', null, null, null, null, true).endsWith('exec claude --resume ; exit 127\r'));
  assert.strictEqual(L.claudeLaunchCommand('s1', null, u, null, null, true), null);
  assert.strictEqual(L.claudeLaunchCommand('s1', null, null, u, null, true), null);
  assert.ok(!/--resume/.test(L.claudeLaunchCommand('s1', null, null, null, null, 'true')), '참 값만 받는다');
});
t('지난 대화: main 은 세션 uuid 만 받고 폴더를 다시 찾으며 pty 에 쓰지 않는다(소스 구조)', () => {
  const fs = require('fs'); const path = require('path');
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rend = srcText('renderer/renderer.js'); const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  const a = main.indexOf('// ---- 지난 대화 창 ----'); const b = main.indexOf('// @MX:' + 'ANCHOR [todo-open-ipc]');
  assert.ok(a > 0 && b > a);
  const blk = main.slice(a, b);
  assert.ok(!/\.write\(|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt|fillWhenReady|readFileSync|shell\.open|shell\.show/.test(blk), '글을 쓰거나 채우지 않고 대화 내용을 읽지 않는다');
  assert.ok(/ipcMain\.handle\('past:open', async \(e, sid\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\) \|\| !L\.validSessionUuid\(sid\)\)/.test(blk));
  assert.ok(/pastRows\(sid\)\.find\(\(x\) => x\.row\.sid === sid\)/.test(blk), '폴더는 main 이 다시 만든 목록에서 찾는다');
  assert.ok(/ipcMain\.handle\('past:list', \(e\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\)/.test(blk) && /ipcMain\.handle\('past:pick', async \(e\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\)/.test(blk));
  assert.ok(/dialog\.showOpenDialog/.test(blk) && /w\.pendingPick = true/.test(blk) && !/askConsent/.test(blk));
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?pastRemember\(w\) \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?resumeActive\(\)/.test(blk) && /lstatSync\(L\.transcriptFind\(/.test(blk), '설정이 꺼져 있으면 적지 않고 기록 파일은 존재만 본다');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?pastRemember\(w\);\s*const tsid = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?talkSid\(w\); (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?killPty\(w\)/.test(main) && /if \(!on\) (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?pastForget\(\);/.test(main));
  assert.ok(/const pick = !resume && w\.pendingPick === true;/.test(main) && /const pick = pre\.pick; w\.pendingPick = false;/.test(main) && /!resume && !pick && !w\.fx/.test(main));
  assert.ok(/pastOpen: \(sid\) => ipcRenderer\.invoke\('past:open', String\(sid\)\.slice\(0, 64\)\)/.test(pre) && /pastPick: \(\) => ipcRenderer\.invoke\('past:pick'\)/.test(pre));
  const r0 = rend.indexOf('// ---- 지난 대화 창 ----'); const rb = rend.slice(r0, rend.indexOf("window.maru.onOpenPast", r0));
  assert.ok(r0 > 0 && !/innerHTML|readSurfFill|ptyWrite|readSend/.test(rb), '줄은 textContent 로 그리고 입력창을 채우지 않는다');
  assert.ok(/id="ws-past"[^>]*aria-haspopup="dialog"/.test(html) && /id="dlg-past"/.test(html) && /id="past-note" class="past-note" role="status"/.test(html));
});
t('답변 속 경로 열기: 후보는 허용 확장자의 경로 글뿐이다(readPathCand·readOpenExt)', () => {
  for (const ok of ['docs/plan.md', './out/시안 1.html', '/Users/x/a.PDF', '~/work/요구사항.xlsx', 'a.csv', 'mock/index.html:12', 'a.md:3-9']) assert.ok(L.readPathCand(ok), ok);
  assert.strictEqual(L.readPathCand('mock/index.html:12'), 'mock/index.html', '끝의 줄 번호는 뗀다');
  for (const bad of ['app/lib.js', 'run.sh', 'X.app', 'a.html.app', 'a.command', 'a.xlsm', 'a.docm', 'a.pptm', 'a.pkg', 'a.webloc', 'a.terminal', 'a.tool', 'https://x.test/a.html', 'file:///a.html', '-a.md', 'dir/', '*.md', 'a|b.md', '$HOME/a.md', '`a`.md', 'a\\b.md', 'md', '.md', 'a.', 'a\u202Egpj.md', 'a\u061Cb.md', 'a\u200Bb.md', 'a\uFEFFb.md', 'a\u2060.md', 'a\nb.md', 'a\u0000.md', '', null, 12]) assert.strictEqual(L.readPathCand(bad), '', String(bad));
  assert.strictEqual(L.readPathCand('a'.repeat(600) + '.md'), '', '너무 긴 글');
  assert.strictEqual(L.readOpenExt('/a/b.tar.GZ'), 'gz'); assert.strictEqual(L.readOpenExt('/a.b/c'), ''); assert.strictEqual(L.readOpenExt('.env'), '');
  assert.deepStrictEqual(L.READ_OPEN_EXTS, ['html', 'htm', 'pdf', 'csv', 'xlsx', 'xls', 'docx', 'pptx', 'md', 'txt', 'png', 'jpg', 'svg'], '허용 목록을 바꾸면 명세(app-shell R16)도 고친다');
});
t('답변 속 경로 열기: 답변의 코드 조각만 모으고 사용자 말·코드 블록·평문은 보지 않는다(readPathPieces)', () => {
  const c1 = { s: 'c', v: 'out/a.html' }; const c2 = { s: 'c', v: 'npm test' }; const c3 = { s: 'c', v: 'b.md' }; const c4 = { s: 'c', v: 't.csv' };
  const items = [
    { role: 'user', text: '`u.md`', blocks: [{ t: 'p', inl: [{ s: 'c', v: 'u.md' }] }] },
    { role: 'assistant', blocks: [{ t: 'p', inl: [{ s: 'text', v: 'plain.md ' }, c1, c2] }, { t: 'code', lang: 'sh', text: 'open x.html' }, { t: 'ul', items: [{ inl: [c3], sub: { t: 'ul', items: [{ inl: [c4] }] } }] }] }
  ];
  const got = L.readPathPieces(items, 60);
  assert.deepStrictEqual(got.map((x) => x.cand), ['out/a.html', 'b.md', 't.csv']);
  assert.ok(got[0].piece === c1, '원래 조각 객체를 돌려준다');
  assert.strictEqual(L.readPathPieces(items, 2).length, 2, '상한');
  const many = []; for (let i = 1; i <= 70; i++) many.push({ role: 'assistant', blocks: [{ t: 'p', inl: [{ s: 'c', v: 'f' + i + '.md' }, { s: 'c', v: 'f' + i + '.md' }] }] });
  const g2 = L.readPathPieces(many, 60); const set = new Set(g2.map((x) => x.cand));
  assert.ok(set.has('f70.md') && set.has('f11.md') && !set.has('f10.md') && set.size === 60 && g2.length === 120, '최근 답변부터 채우고, 상한은 서로 다른 경로 글로 센다');
  const bc = new Map(); const bt = new Map(); for (let i = 0; i < 5; i++) L.readOpenTokPut(bc, bt, 'p' + i, 't' + i, 3);
  assert.deepStrictEqual([...bc.keys()], ['p2', 'p3', 'p4']); assert.deepStrictEqual([...bt.keys()], ['t2', 't3', 't4'], '꽉 차면 가장 오래된 토큰부터 버린다');
  assert.deepStrictEqual(L.readPathPieces(null, 5), []); assert.deepStrictEqual(L.readPathPieces([{ role: 'assistant' }], 5), []);
});
t('답변 속 경로 열기: 링크·폴더·남의 파일·작업 공간 밖·허용 밖 확장자를 거부한다(readOpenVerdict)', () => {
  const file = { isFile: () => true, isSymbolicLink: () => false, uid: 501 }; const link = { isFile: () => false, isSymbolicLink: () => true, uid: 501 }; const dir = { isFile: () => false, isSymbolicLink: () => false, uid: 501 };
  const base = { lst: file, st: file, real: '/w/p/out/a.html', baseReal: '/w/p', uid: 501 };
  assert.deepStrictEqual(L.readOpenVerdict(base), { ok: true, path: '/w/p/out/a.html' });
  assert.strictEqual(L.readOpenVerdict({ ...base, lst: link }).reason, 'link', '마지막 조각이 링크');
  assert.strictEqual(L.readOpenVerdict({ ...base, st: dir }).reason, 'no-file', '폴더');
  assert.strictEqual(L.readOpenVerdict({ ...base, lst: null }).reason, 'no-file'); assert.strictEqual(L.readOpenVerdict({ ...base, real: 'out/a.html' }).reason, 'no-file');
  assert.strictEqual(L.readOpenVerdict({ ...base, st: { ...file, uid: 0 } }).reason, 'owner');
  assert.strictEqual(L.readOpenVerdict({ ...base, real: '/w/p2/a.html' }).reason, 'outside', '이름이 앞부분만 같은 이웃 폴더');
  assert.strictEqual(L.readOpenVerdict({ ...base, real: '/etc/a.html' }).reason, 'outside'); assert.strictEqual(L.readOpenVerdict({ ...base, real: '/w/p' }).reason, 'outside');
  assert.strictEqual(L.readOpenVerdict({ ...base, baseReal: '' }).reason, 'outside'); assert.strictEqual(L.readOpenVerdict({ ...base, baseReal: '/' }).reason, 'outside', '루트를 기준으로 삼지 않는다');
  for (const r of ['/w/p/a.html.app', '/w/p/run.command', '/w/p/a.xlsm', '/w/p/a.sh', '/w/p/noext']) assert.strictEqual(L.readOpenVerdict({ ...base, real: r }).reason, 'ext', r);
  assert.strictEqual(L.readOpenVerdict({ ...base, real: '/w/p/A.HTML' }).ok, true, '확장자는 소문자로 본다');
  assert.strictEqual(L.readOpenVerdict().ok, false);
  assert.ok(L.validOpenToken('0123456789abcdef01234567')); for (const bad of ['', 'x'.repeat(24), '0123456789abcdef0123456', '0123456789ABCDEF01234567', '../a', null, 5]) assert.strictEqual(L.validOpenToken(bad), false, String(bad));
});
t('답변 속 경로 열기: 통로는 작업 공간 id 와 토큰만 받고, 판정한 실제 경로만 연다(원문 검사)', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const rd = srcText('renderer/renderer.js');
  const h = main.slice(main.indexOf("ipcMain.handle('read:open-path'"), main.indexOf("ipcMain.handle('ws:rename'"));
  assert.ok(/^ipcMain\.handle\('read:open-path', async \(e, id, token\) => \{/.test(h), '인자는 작업 공간 id 와 토큰이다');
  assert.ok(/wsFrom\(e, id\)/.test(h) && /L\.validOpenToken\(token\)/.test(h) && /ASK_FAKE\(\)/.test(h));
  assert.ok(/w\.openByTok\.get\(token\)/.test(h), '경로 글은 main 이 토큰으로 찾는다');
  assert.ok(h.indexOf('await openResolve(w, cand)') > 0 && h.indexOf('await openResolve(w, cand)') < h.indexOf('shell.openPath(v.path)'), '누를 때 다시 판정하고, 판정한 경로만 연다');
  assert.ok(!/pty|\.write\(/.test(h), 'pty 에 쓰지 않는다');
  assert.ok(!/err\b[^;]*reason: err|message/.test(h), 'openPath 의 오류 글을 돌려주지 않는다');
  assert.strictEqual((main.match(/shell\.openPath\(/g) || []).length, 2, 'openPath 는 이 자리와 미리보기의 기본 앱으로 열기(files:open)에서만 부른다');
  const rs = main.slice(main.indexOf('async function openResolve('), main.indexOf('async function openAnnotate('));
  assert.ok(rs.indexOf("return { ok: false, reason: 'outside' }") > 0 && rs.indexOf("return { ok: false, reason: 'outside' }") < rs.indexOf('lstat(abs)'), '작업 공간 밖을 가리키는 글은 파일 시스템을 보기 전에 거부한다');
  assert.ok(/L\.readPathCand\(text\)/.test(rs) && /realpath\(w\.cwd\)/.test(rs) && /lstat\(abs\)/.test(rs) && /L\.readOpenVerdict\(\{ lst, st, real, baseReal, uid: process\.getuid\(\) \}\)/.test(rs), '기준은 main 이 가진 w.cwd 다');
  const an = main.slice(main.indexOf('async function openAnnotate('), main.indexOf("ipcMain.handle('read:open-path'"));
  assert.ok(/crypto\.randomBytes\(12\)\.toString\('hex'\)/.test(an) && /L\.readOpenTokPut\(w\.openTok, w\.openByTok, cand, tok, L\.READ_OPEN_TOKENS_MAX\)/.test(an) && /obj\[key\] = tok/.test(an) && !/obj\.(path|real|abs)|\] = (abs|real|cand)\b/.test(an) && /FILES\.resolveCand\(w, cand, known\)/.test(an) && /L\.surfPathSlots\(items/.test(an), '조각·화면 블록 칸에는 토큰만 붙인다(경로를 붙이지 않는다). 판정은 files 조각의 resolveCand');
  assert.ok(/readOpenPath: \(id, token\) => ipcRenderer\.invoke\('read:open-path', String\(id\), String\(token\)\.slice\(0, 64\)\),/.test(pre));
  const b = rd.slice(rd.indexOf('function readPathBtn('), rd.indexOf('function readInl('));
  assert.ok(/el\('button', 'read-c read-path', text\)/.test(b) && /await prevOpen\(readCurId, token\)/.test(b) && !/readOpenPath|innerHTML|cwd/.test(b), '글은 textContent 로만 그리고, 누르면 앱 안 미리보기 칸을 연다(app-shell R18)');
  assert.ok(/Lib\.validOpenToken\(p\.o\) \? readPathBtn\(p\.v, p\.o\) : el\('code', 'read-c', p\.v\)/.test(rd), '토큰이 없으면 예전처럼 코드 조각으로 그린다');
  const I = require('../i18n.js');
  for (const k of ['read.open', 'read.open.aria', 'read.open.fail']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k && !/claude/i.test(I.t('ko', k) + I.t('en', k)), k);
});
t('만든 파일: 범주·그리기 방식·비밀값 이름(fileCatOf·fileKindOf·fileSecretName)', () => {
  const cases = { 'a/보고서.md': ['doc', 'md'], 'notes.TXT': ['doc', 'text'], 'x.py': ['code', 'text'], 'Makefile': ['code', 'text'], 'cfg.yaml': ['code', 'text'], 'd.csv': ['table', 'csv'], 'd.tsv': ['table', 'csv'],
    'p.PNG': ['image', 'img'], 'i.svg': ['image', 'img'], 'w.html': ['html', 'html'], 'r.pdf': ['pdf', 'pdf'], 'k.docx': ['office', 'office'], 'k.rtf': ['office', 'office'], 'k.pages': ['office', 'card'], 'a.bin': ['other', 'card'], 'noext': ['other', 'card'] };
  for (const [n, [c, k]] of Object.entries(cases)) { assert.strictEqual(L.fileCatOf(n), c, n); assert.strictEqual(L.fileKindOf(n), k, n); }
  for (const n of ['.env', '.env.local', 'server.pem', 'a.key', 'id_rsa', 'id_ed25519.pub', '.netrc', 'credentials.json']) { assert.ok(L.fileSecretName('/x/' + n), n); assert.strictEqual(L.fileKindOf('/x/' + n), 'card', n + ' 은 내용을 보이지 않는다'); }
  for (const n of ['env.md', 'keynote.md', 'a.keys.txt']) assert.ok(!L.fileSecretName(n), n);
  const I = require('../i18n.js');
  for (const c of L.FILE_CATS) assert.ok(I.t('ko', 'files.cat.' + c) !== 'files.cat.' + c && I.t('en', 'files.cat.' + c) !== 'files.cat.' + c, c);
});
t('만든 파일: 열어도 되는 곳은 작업 공간 안이거나 홈 안의 비밀 폴더가 아닌 곳이다(fileOutsideOk·fileOpenVerdict)', () => {
  const file = { isFile: () => true, uid: 501 }; const lst = { isSymbolicLink: () => false }; const base = { lst, st: file, real: '/w/p/a.md', baseReal: '/w/p', home: '/Users/e', uid: 501 };
  assert.deepStrictEqual(L.fileOpenVerdict(base), { ok: true, path: '/w/p/a.md', out: false });
  assert.deepStrictEqual(L.fileOpenVerdict({ ...base, real: '/Users/e/Downloads/blog/a.md' }), { ok: true, path: '/Users/e/Downloads/blog/a.md', out: true }, '홈 안의 밖 파일');
  assert.strictEqual(L.fileOpenVerdict({ ...base, real: '/etc/passwd' }).reason, 'outside');
  for (const d of ['.ssh/id_rsa', '.aws/credentials', 'Library/Keychains/x.db', '.gnupg/a', '.config/gh/hosts.yml']) { assert.strictEqual(L.fileOpenVerdict({ ...base, real: '/Users/e/' + d }).reason, 'secret', d); assert.strictEqual(L.fileOpenVerdict({ ...base, baseReal: '/Users/e', real: '/Users/e/' + d }).reason, 'secret', d + ' (작업 공간이 홈이어도)'); }
  assert.ok(L.fileOutsideOk('/Users/e/.sshx/a', '/Users/e'), '이름이 앞부분만 같은 폴더는 막지 않는다');
  assert.ok(!L.fileOutsideOk('/Users/ee/a.md', '/Users/e') && !L.fileOutsideOk('/Users/e', '/Users/e') && !L.fileOutsideOk('/a', '/') && !L.fileOutsideOk('/a', ''));
  assert.strictEqual(L.fileOpenVerdict({ ...base, lst: { isSymbolicLink: () => true } }).reason, 'link');
  assert.strictEqual(L.fileOpenVerdict({ ...base, st: { isFile: () => false, uid: 501 } }).reason, 'no-file');
  assert.strictEqual(L.fileOpenVerdict({ ...base, st: { ...file, uid: 0 } }).reason, 'owner');
  assert.strictEqual(L.fileOpenVerdict({ ...base, real: 'a.md' }).reason, 'no-file'); assert.strictEqual(L.fileOpenVerdict().ok, false);
});
t('만든 파일: 훅 기록 해석은 새것부터, 같은 경로는 한 줄, 형식이 틀린 줄은 버린다(filesFromLog)', () => {
  const ln = (p, at, tool = 'Write') => JSON.stringify({ v: 1, at, tool, p });
  const text = [ln('/a/1.md', 10), ln('/a/2.py', 20, 'Edit'), 'not json', ln('rel/x.md', 30), ln('/a/bad‮.md', 31), ln('/a/c\n.md', 32), JSON.stringify({ v: 1, at: 33 }), ln('/a/1.md', 40, 'Edit'), ''].join('\n');
  assert.deepStrictEqual(L.filesFromLog(text), [{ p: '/a/1.md', at: 40, tool: 'Edit' }, { p: '/a/2.py', at: 20, tool: 'Edit' }]);
  assert.deepStrictEqual(L.filesFromLog(Array.from({ length: 10 }, (_, i) => ln('/f/' + i + '.md', i)).join('\n'), 3).map((x) => x.p), ['/f/9.md', '/f/8.md', '/f/7.md']);
  assert.deepStrictEqual(L.filesFromLog(null), []); assert.deepStrictEqual(L.filesFromLog(ln('/' + 'a'.repeat(1100) + '.md', 1)), []);
});
t('만든 파일: 폴더·시각·크기 표시와 csv 해석(fileShortDir·fileTimeLabel·fileSizeLabel·csvRows)', () => {
  assert.strictEqual(L.fileShortDir('/Users/e/Downloads/maru-blog', '/Users/e'), '~/Downloads/maru-blog');
  assert.strictEqual(L.fileShortDir('/Users/e/w/app/docs/plans', '/Users/e'), '…/docs/plans');
  assert.strictEqual(L.fileShortDir('/tmp/x', '/Users/e'), '/tmp/x'); assert.strictEqual(L.fileShortDir('/Users/ee/a', '/Users/e'), '/Users/ee/a');
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  assert.strictEqual(L.fileTimeLabel(new Date(2026, 11, 10, 9, 5).getTime(), now), '09:05'); assert.strictEqual(L.fileTimeLabel(new Date(2026, 11, 9, 23, 0).getTime(), now), '12/9'); assert.strictEqual(L.fileTimeLabel(0, now), '');
  assert.strictEqual(L.fileSizeLabel(512), '512B'); assert.strictEqual(L.fileSizeLabel(2048), '2.0KB'); assert.strictEqual(L.fileSizeLabel(3 * 1048576), '3.0MB');
  assert.deepStrictEqual(L.csvRows('﻿품목,금액\r\n차,"12,000"\n"따옴표 ""안""",1\n').rows, [['품목', '금액'], ['차', '12,000'], ['따옴표 "안"', '1']]);
  assert.deepStrictEqual(L.csvRows('a\tb\n1\t2', '\t').rows, [['a', 'b'], ['1', '2']]);
  const big = L.csvRows(Array.from({ length: 50 }, (_, i) => 'r' + i).join('\n'), ',', 10); assert.strictEqual(big.rows.length, 10); assert.strictEqual(big.more, true);
  assert.strictEqual(L.csvRows('a,"여러\n줄",c\n').rows[0][1], '여러\n줄');
  assert.ok(L.fileLooksBinary(Buffer.from([1, 0, 2])) && !L.fileLooksBinary(Buffer.from('글자')));
});
t('만든 파일: 답변 속 경로는 wide 일 때 미리보기 범주까지 받고, 화면 블록의 sub·kv 경로 글도 칸이 된다(readPathCand·surfPathSlots)', () => {
  assert.strictEqual(L.readPathCand('app/lib.js'), '', '기본은 예전 허용 목록 그대로'); assert.strictEqual(L.readPathCand('app/lib.js', true), 'app/lib.js');
  for (const bad of ['X.app', 'a.command', 'a.bin', 'run', '$HOME/a.py', 'https://x.test/a.py']) assert.strictEqual(L.readPathCand(bad, true), '', bad);
  const sub = { t: 'surface', sub: '/Users/e/Downloads/blog/글.md', parts: [{ t: 'kv', items: [{ k: '파일', v: 'docs/a.csv' }, { k: '설명', v: '두 낱말 글' }] }] };
  const items = [{ role: 'user', blocks: [{ t: 'surface', sub: '/x/u.md', parts: [] }] }, { role: 'assistant', blocks: [sub] }];
  assert.deepStrictEqual(L.surfPathSlots(items).map((x) => [x.key, x.cand]), [['subO', '/Users/e/Downloads/blog/글.md'], ['o', 'docs/a.csv']], '사용자 말은 보지 않는다');
  const r = L.talkParse(JSON.stringify({ v: 1, at: 1, role: 'assistant', text: '끝\n\n```maru-surface\ntitle: 다시 썼습니다\nsub: /Users/e/b/a.md\nkv: 파일 | docs/a.csv\n```\n' }));
  assert.deepStrictEqual(L.surfPathSlots(r.items).map((x) => x.cand), ['/Users/e/b/a.md', 'docs/a.csv'], '실제 화면 블록 해석 결과의 sub·kv');
});
t('PDF·오피스 보기: 시트 탭 읽기와 Quick Look html 묶기(qlSheetTabs·qlInline·pdfAssetName)', () => {
  const pv = '<div class="TabViewItem selected"><div class="TabHeader">매출 &amp; 비용</div><a href="Attachment4.html"></a></div><div class="TabViewItem"><div class="TabHeader"><b>비용</b></div><a href="Attachment6.html"></a></div><div class="TabHeader">x</div><a href="../evil.html"></a>';
  assert.deepStrictEqual(L.qlSheetTabs(pv), [{ name: '매출 & 비용', file: 'Attachment4.html' }, { name: '비용', file: 'Attachment6.html' }]);
  assert.deepStrictEqual(L.qlSheetTabs('<p>문서</p>'), []);
  const att = { 'Attachment8.css': { css: 'a{background:url(\'cid:abc/d.png\')} b{background:url(Attachment1.png)} c{background:url(http://e.com/x.png)}</style><script>x</script>' }, 'Attachment1.png': { data: 'data:image/png;base64,AA' } };
  const h = L.qlInline('<head><script src="Attachment1.js"></script><link href="Attachment8.css" rel="stylesheet"><link href="https://e.com/a.css"></head><body onload="x()" ONCLICK=\'y\'><img src="Attachment1.png"><img src="http://e.com/a.png"><img src="../../etc/x.png"><a href="https://x">y</a><iframe src="Attachment4.html"></iframe><script>z</script>', att);
  assert.ok(!/<script/i.test(h) && !/onload|onclick/i.test(h) && !/<iframe/i.test(h), h);
  assert.ok(!/http|cid:|\.\.\//.test(h), h);
  assert.ok(/<img src="data:image\/png;base64,AA">/.test(h) && /b\{background:url\("data:image\/png;base64,AA"\)\}/.test(h) && /a\{background:none\}/.test(h));
  assert.strictEqual((h.match(/<\/style/gi) || []).length, 1, '첨부 css 안의 </style 은 틀을 닫지 못한다');
  const h2 = L.qlInline("<base href='https://e/'><img src=Attachment1.png><img src=x.png><a href='https://x'>y</a><img srcset=\"http://e/a.png 2x\">", att);
  assert.ok(!/<base|https?:|x\.png/.test(h2) && /<img src="data:image\/png;base64,AA">/.test(h2), h2);
  for (const n of ['Attachment1.css', 'Attachment12.png', 'Attachment3.html']) assert.strictEqual(L.qlAttName(n), n);
  for (const n of ['../Attachment1.css', 'Attachment1.js', 'Preview.html', 'attachment1.png', 'Attachment1.png/x']) assert.strictEqual(L.qlAttName(n), null, n);
  assert.strictEqual(L.pdfAssetName('cmap', 'UniKS-UCS2-H'), 'cmaps/UniKS-UCS2-H.bcmap');
  assert.strictEqual(L.pdfAssetName('font', 'FoxitSerif.pfb'), 'standard_fonts/FoxitSerif.pfb');
  for (const [k, n] of [['cmap', '../x'], ['cmap', '.x'], ['font', 'a/b.pfb'], ['font', 'x.js'], ['other', 'a.pfb'], ['cmap', 'x'.repeat(90)]]) assert.strictEqual(L.pdfAssetName(k, n), null, n);
});
t('PDF·오피스 보기: main 은 셸 없이 시간 한도를 걸어 변환하고 임시 폴더를 지우며, PDF 는 앱에 실린 자원만 내준다(원문 검사)', () => {
  const src = srcText('main/files.js');
  assert.ok(/execFile\(bin, args, \{ timeout: ms, killSignal: 'SIGKILL'/.test(src) && /const end = Date\.now\(\) \+ L\.OFFICE_TIMEOUT_MS/.test(src));
  assert.ok(/readHead\(abs, L\.OFFICE_BYTES_MAX\)/.test(src) && /'-p', '-o', out, cp\]/.test(src), '판정한 파일의 복사본을 바꾼다');
  assert.ok(!/\bexec\(|spawn\(|shell: true/.test(src));
  assert.ok(/'\/usr\/bin\/qlmanage'/.test(src) && /'\/usr\/bin\/textutil'/.test(src));
  assert.ok(/mkdtemp\(path\.join\(os\.tmpdir\(\), 'maru-ql-'\)\)/.test(src) && /finally \{ fs\.promises\.rm\(dir, \{ recursive: true, force: true \}\)/.test(src));
  assert.ok(/process\.platform !== 'darwin'\) return \{ kind: 'card', why: 'mac' \}/.test(src));
  assert.ok(/L\.pdfAssetName\(kind, name\)/.test(src) && /path\.join\(PDF_ASSET_DIR, \.\.\.rel\.split\('\/'\)\)/.test(src));
  assert.ok(/v\.st\.size > L\.PDF_BYTES_MAX/.test(src) && /v\.st\.size > L\.OFFICE_BYTES_MAX/.test(src) && /'%PDF-'/.test(src));
  const rd = srcText('renderer/renderer.js');
  assert.ok(/f\.setAttribute\('sandbox', 'allow-scripts'\);[^\n]*\n\s*f\.src = 'maru-mm:\/\/pdf\/index\.html'/.test(rd), 'PDF 틀은 정해진 주소');
  assert.ok(/e\.source !== pp\.frame\.contentWindow/.test(rd), 'PDF 틀 메시지는 그 틀에서 온 것만');
  const off = rd.slice(rd.indexOf("} else if (r.kind === 'office') {"), rd.indexOf('out.push(prevFrameBox(f));', rd.indexOf("} else if (r.kind === 'office') {")));
  assert.ok(/setAttribute\('sandbox', ''\)/.test(off) && /Lib\.fileHtmlDoc\(/.test(off) && !/innerHTML/.test(off), '오피스는 스크립트 없는 틀');
  for (const k of ['prev.slow', 'prev.card.mac', 'prev.card.timeout', 'prev.card.noprev', 'prev.thumb', 'prev.sheets.aria', 'prev.pdf.loading', 'prev.pdf.fail', 'prev.pdf.more']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  const fr = srcText('renderer/pdf-frame.html'); assert.ok(fr.includes(L.PDF_FRAME_CSP), 'pdf 틀 메타 CSP 가 응답 머리와 같다');
});
t('만든 파일: 명령·하위 세션이 만든 파일은 이 대화가 시작한 뒤 바뀐 결과물만 연다(fileMadeCand·fileMadeOk)', () => {
  const home = '/Users/e'; const st = (m, b) => ({ mtimeMs: m, birthtimeMs: b === undefined ? m : b });
  for (const p of ['.resume-jd/jd/a/resume.md', 'Downloads/b.pdf', 'x/표.csv', 'x/그림.png', 'Library/Mobile Documents/com~apple~CloudDocs/a.md']) assert.ok(L.fileMadeCand(home + '/' + p, home), p);
  for (const p of ['.claude/projects/x/memory/a.md', '.claude.json', '.config/a/b.md', 'Library/Application Support/x/a.html', '.ssh/a.md', 'p/a.js', 'p/settings.json', 'p/.env', 'p/noext']) assert.ok(!L.fileMadeCand(home + '/' + p, home), p);
  for (const p of ['/etc/a.md', '/Users/other/a.md', '/Users/e2/a.md', '']) assert.ok(!L.fileMadeCand(p, home), p);
  const real = home + '/.resume-jd/jd/a/resume.md';
  assert.ok(L.fileMadeOk({ real, home, st: st(2000), since: 1000 })); assert.ok(L.fileMadeOk({ real, home, st: st(10, 2000), since: 1000 }), '옛 시각을 지킨 채 복사한 파일은 만들어진 때로 본다');
  assert.ok(!L.fileMadeOk({ real, home, st: st(999), since: 1000 }), '대화 전부터 있던 파일');
  for (const since of [0, NaN, undefined, Infinity]) assert.ok(!L.fileMadeOk({ real, home, st: st(2000), since }), '시작한 때를 모르면 열지 않는다');
  assert.ok(!L.fileMadeOk({ real: home + '/.claude/a.md', home, st: st(2000), since: 1000 })); assert.ok(!L.fileMadeOk());
  for (const p of ['Library/Mail/x.txt', 'library/mail/x.txt', '.SSH/a.md', '.codex/a.md', 'x/secrets.txt']) assert.ok(!L.fileMadeCand(home + '/' + p, home), p);
  assert.strictEqual(L.talkFirstAt('{"at":12,"role":"user"}\n{"at":5}'), 12); for (const x of ['', 'x', '{}', null]) assert.strictEqual(L.talkFirstAt(x), 0);
});
t('만든 파일: 미리보기 통로는 id 와 토큰만 받고, 읽기 전에 다시 판정하며, html 은 스크립트 없는 iframe 에만 그린다(원문 검사)', () => {
  const fsrc = fs.readFileSync(path.join(APP_DIR, 'main', 'files.js'), 'utf8'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const rd = srcText('renderer/renderer.js');
  for (const ch of ['files:list', 'files:read', 'files:open', 'files:reveal']) assert.ok(fsrc.includes("ipcMain.handle('" + ch + "', async (e, id"), ch);
  assert.strictEqual((fsrc.match(/SYS\.wsFrom\(e, id\)/g) || []).length, 4, '모든 통로가 보낸 창과 작업 공간을 확인한다');
  const rh = fsrc.slice(fsrc.indexOf("ipcMain.handle('files:read'"), fsrc.indexOf("ipcMain.handle('files:open'"));
  assert.ok(rh.indexOf('await judge(w, p)') > 0 && rh.indexOf('await judge(w, p)') < rh.indexOf('readHead(v.path'), '읽기 전에 다시 판정하고 판정한 realpath 만 읽는다');
  assert.ok(/L\.fileSecretName\(p\)/.test(rh) && /L\.fileLooksBinary/.test(rh) && /L\.FILE_IMG_MAX/.test(rh) && /L\.FILE_TEXT_MAX/.test(rh));
  const oh = fsrc.slice(fsrc.indexOf("ipcMain.handle('files:open'"), fsrc.indexOf("ipcMain.handle('files:reveal'"));
  assert.ok(/ASK\.ASK_FAKE\(\)/.test(oh) && /L\.READ_OPEN_EXTS\.includes\(L\.readOpenExt\(v\.path\)\)/.test(oh), '바깥 앱은 허용 확장자만, 시험 모드에서는 부르지 않는다');
  const rc = fsrc.slice(fsrc.indexOf('async function resolveCand('), fsrc.indexOf('async function pathOfTok('));
  const jd = fsrc.slice(fsrc.indexOf('async function judge('), fsrc.indexOf('async function resolveCand('));
  assert.ok(/if \(v\.ok && v\.out\) \{ const k = knownPaths\(w\); if \(!k\.has\(abs\) && !k\.has\(real\) && !L\.fileMadeOk\(\{ real, home: home\(\), st, since: sinceOf\(w\) \}\)\) return \{ ok: false, reason: 'outside' \}; \}/.test(jd), '작업 공간 밖(realpath)은 이 세션이 만든 파일이거나 이 대화가 시작한 뒤 바뀐 결과물일 때만: 폴더 링크로 밖을 열지 못한다');
  assert.ok(rc.indexOf('known.has(abs)') > 0 && rc.indexOf('known.has(abs)') < rc.indexOf('await judge(') && rc.indexOf('!L.fileMadeCand(abs, home())) return null') > 0 && rc.indexOf('!L.fileMadeCand(abs, home())) return null') < rc.indexOf('await judge('), '작업 공간 밖이고 이 세션이 만들지 않았고 결과물 자리도 아닌 경로는 파일 시스템을 보기 전에 거부한다');
  const lh = fsrc.slice(fsrc.indexOf("ipcMain.handle('files:list'"), fsrc.indexOf('const MIME'));
  assert.ok(!/\bp: x\.p|path: x\.p/.test(lh), '목록에는 절대 경로를 넣지 않는다');
  for (const k of ['filesList', 'filesRead', 'filesOpen', 'filesReveal']) assert.ok(new RegExp(k + ': \\(id[,)]').test(pre), k);
  assert.ok(/f\.setAttribute\('sandbox', ''\)/.test(rd) && /f\.srcdoc = Lib\.fileHtmlDoc\(/.test(rd), 'html 은 sandbox iframe 의 srcdoc 으로만');
  assert.ok(/default-src 'none'/.test(L.FILE_HTML_CSP) && !/script-src/.test(L.FILE_HTML_CSP) && L.fileHtmlDoc('<p>x</p>').startsWith('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"'));
  const pv = rd.slice(rd.indexOf('function prevDraw('), rd.indexOf('async function prevLoad('));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(pv) && pv.includes('/^data:image\\//'), '미리보기는 textContent·img data: 로만 그린다');
  const I = require('../i18n.js');
  for (const k of ['files.title', 'files.gone', 'files.out', 'prev.open', 'prev.reveal', 'prev.close', 'prev.list', 'prev.gone', 'prev.cut', 'prev.fail', 'prev.card.secret', 'prev.reloaded']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k, k);
  assert.ok(/\.files\.jsonl/.test(fs.readFileSync(path.join(APP_DIR, '..', 'scripts', 'talk-log.sh'), 'utf8')), '훅이 기록을 쓴다');
});
t('미리보기 칸 폭·확대(file-preview R1·R2): 폭은 대화 칼럼과 나눠 쓰고(둘 다 360px 이상, 좁으면 반씩), 저장값은 정수만, 배율은 50%~300% 단계로', () => {
  assert.strictEqual(L.prevWClamp(200, 1400), 360); assert.strictEqual(L.prevWClamp(700.4, 1400), 700); assert.strictEqual(L.prevWClamp(5000, 1400), 996, '대화 칼럼 360px 을 남긴다');
  assert.strictEqual(L.prevWClamp(480, 700), 328, '좁으면 반씩'); assert.strictEqual(L.prevWClamp(100, 700), 328); assert.strictEqual(L.prevWClamp(480, 590), 480, '나눌 수 없으면 덮는다');
  assert.strictEqual(L.prevWClamp(500, 300), 360, '무대가 좁아도 최소 폭'); assert.strictEqual(L.prevWClamp(NaN, 1400), null); assert.strictEqual(L.prevWClamp(800, undefined), 800);
  assert.strictEqual(L.prevWLoad('640'), 640); assert.strictEqual(L.prevWLoad('12'), null); assert.strictEqual(L.prevWLoad('6.5'), null); assert.strictEqual(L.prevWLoad(null), null); assert.strictEqual(L.prevWLoad('9999'), null);
  assert.strictEqual(L.prevZoomStep(1, 1), 1.1); assert.strictEqual(L.prevZoomStep(1, -1), 0.9); assert.strictEqual(L.prevZoomStep(3, 1), 3); assert.strictEqual(L.prevZoomStep(0.5, -1), 0.5);
  assert.strictEqual(L.prevZoomStep(2.2, -1), 2, '단계 사이 값은 가까운 아래 단계로'); assert.strictEqual(L.prevZoomStep(1.7, 0), 1); assert.strictEqual(L.prevZoomStep(NaN, 1), 1.1);
  assert.strictEqual(L.prevZoomLabel(1.25), '125%'); assert.strictEqual(L.prevZoomLabel(0.67), '67%');
});
t('짚기 인용(file-preview R3): 파일·위치·그 자리 글을 한 덩이로, 글은 한 줄로 자르고 치환 문자를 그대로 둔다', () => {
  const I = require('../i18n.js'); const lb = {}; for (const k of ['head', 'file', 'where', 'page', 'line', 'row', 'col', 'pos', 'view', 'text']) lb[k] = I.t('ko', 'prev.pin.q.' + k);
  const q = L.prevPinQuote({ name: '이력서.pdf', dir: '…/job/a/', page: 2, x: 0.421, y: 0.18, text: '  요약\n 3년  경력 ' }, lb);
  assert.strictEqual(q, '[파일 보기 창에서 짚은 곳]\n파일: …/job/a/이력서.pdf\n위치: 2쪽, 왼쪽에서 42% · 위에서 18%\n그 자리 글: 「요약 3년 경력」');
  const c = L.prevPinQuote({ name: 'a.csv', dir: '~', row: 3, col: '이름', x: 0.5, y: 0.5, text: '$& $1' }, lb);
  assert.ok(c.includes('3번째 행, 열 「이름」') && c.includes('「$& $1」'), '$& 가 치환되지 않는다');
  const h = L.prevPinQuote({ name: 'x.html', dir: '', x: 0.1, y: 0.9, view: true }, lb);
  assert.ok(h.includes('(보이는 화면 기준)') && !h.includes('그 자리 글'), 'html 은 보이는 화면 기준, 글 없음');
  assert.strictEqual(L.prevPinText('가'.repeat(300)).length, L.PREV_PIN_TEXT_MAX + 1, '200자 + …');
  assert.strictEqual(L.prevPinQuote(null, null), '', '이상한 값은 빈 글');
  assert.ok(L.readReplySend(q, '여기 고쳐').startsWith('<reply-to>\n[파일 보기 창에서 짚은 곳]'), '답글 인용 줄로 감싸 보낸다');
});
t('미리보기 칸 도구(원문 검사): 짚은 곳은 읽기 화면 보내기 길(readReplyPick·readSendNow)로만 보내고, PDF 틀은 부모에게만 알린다', () => {
  const rd = srcText('renderer/renderer.js'); const fj = srcText('renderer/pdf-frame.js'); const h = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  const ps = rd.slice(rd.indexOf('function prevPinSend('), rd.indexOf('prevBubS.addEventListener'));
  assert.ok(/readReplyPick\(had \? had\.text \+ .\\n\\n. \+ quote : quote\)/.test(ps) && /readSendNow\(\)/.test(ps) && !/termWrite|\.write\(|ptyWrite/.test(ps), '터미널에 직접 쓰지 않는다');
  assert.ok(/readDropNote\(T\('prev\.pin\.no'\)\)/.test(ps) && /readCurId !== activeId/.test(ps), '다른 작업 공간·읽기 화면이 꺼진 때는 보내지 않는다');
  assert.ok(/draft\.trim\(\) === ''/.test(ps), '쓰던 글이 있으면 보내지 않고 뒤에 붙인다');
  const bub = rd.slice(rd.indexOf("const prevBub = el('div', 'prev-bub')"), rd.indexOf('function prevBubClose('));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(bub), '말풍선은 textContent 로만');
  assert.ok(/m\.t === 'pdf-pick' && prevPinOn/.test(rd), '짚기가 켜졌을 때만 PDF 의 짚은 자리를 받는다');
  assert.ok(/m\.z >= 0\.5 && m\.z <= 3/.test(fj) && /e\.source !== parent/.test(fj), '틀은 부모가 보낸 범위 안 배율만 받는다');
  assert.strictEqual((fj.match(/postMessage\(/g) || []).length, (fj.match(/parent\.postMessage\(/g) || []).length, '틀은 부모에게만 보낸다');
  for (const id of ['prev-grip', 'prev-tools', 'prev-zin', 'prev-zout', 'prev-zval', 'prev-pin', 'prev-big']) assert.ok(h.includes('id="' + id + '"'), id);
  const I = require('../i18n.js');
  for (const k of ['prev.grip.aria', 'prev.big', 'prev.big.off', 'prev.zoom.in', 'prev.zoom.out', 'prev.pin', 'prev.pin.hint', 'prev.pin.ph', 'prev.pin.send', 'prev.pin.no', 'prev.pin.q.head', 'prev.pin.q.text']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
});
t('읽기 화면 단추: 중단은 작업 중에만, 터미널에서 답하기는 답 대기에만 보인다(readStopBtnShow·readWaitBtnShow)', () => {
  const b = { on: true, ux: 'busy', comp: false, ask: false, ended: false };
  assert.strictEqual(L.readStopBtnShow(b), true);
  for (const p of [{ ux: 'waiting' }, { ux: 'idle' }, { ux: '' }, { on: false }, { comp: true }, { ask: true }, { ended: true }]) assert.strictEqual(L.readStopBtnShow({ ...b, ...p }), false, JSON.stringify(p));
  assert.strictEqual(L.readStopBtnShow(null), false); assert.strictEqual(L.readStopBtnShow(), false);
  const w = { ...b, ux: 'waiting' };
  assert.strictEqual(L.readWaitBtnShow(w), true);
  for (const p of [{ ux: 'busy' }, { ux: 'idle' }, { on: false }, { ask: true }, { ended: true }]) assert.strictEqual(L.readWaitBtnShow({ ...w, ...p }), false, JSON.stringify(p));
  assert.strictEqual(L.readWaitBtnShow(null), false);
  assert.strictEqual(L.readStopBtnShow(w), false, '답 대기(권한 질문)에서는 중단 단추가 없다');
});
t('읽기 화면 단추: 모델 표시는 형식이 맞는 값만 짧은 이름으로 바꾼다(readModelLabel)', () => {
  assert.strictEqual(L.readModelLabel('claude-opus-5-5'), 'opus'); assert.strictEqual(L.readModelLabel('claude-sonnet-5-5[1m]'), 'sonnet');
  assert.strictEqual(L.readModelLabel('custom-model-x'), 'custom-model-x');
  for (const bad of ['', null, undefined, 7, '<synthetic>', '<b>x</b>', 'a b', 'x'.repeat(65)]) assert.strictEqual(L.readModelLabel(bad), '', String(bad));
  assert.ok(L.readModelLabel('y'.repeat(64)).length <= 24);
});
t('읽기 화면 단추: 자리와 연결(원문 검사). 새 길을 만들지 않고 pty 에 쓰지 않는다', () => {
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8'); const rd = srcText('renderer/renderer.js');
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const at = (id) => html.indexOf('id="' + id + '"');
  assert.ok(at('rc-toggle-read') > 0 && at('read-reveal') > at('rc-toggle-read') && at('read-term') > at('read-reveal') && at('read-close') > at('read-term'), 'Finder에서 보기는 원격 스위치와 터미널 열기 사이');
  assert.ok(at('read-ta') > 0 && at('read-stop') > at('read-ta') && at('read-send') > at('read-stop'), '중단은 보내기 왼쪽');
  assert.ok(at('read-wait-term') > at('read-input-note') && at('read-git') > at('read-wait-term'), '터미널에서 답하기는 입력창 아래 안내 옆');
  assert.ok(at('read-model') > at('read-git') && at('read-ctx') > at('read-model'), '모델 표시는 컨텍스트 표시 왼쪽');
  assert.ok(/<span class="read-model-w" id="read-model-w" hidden><span class="read-model-p"><button type="button" class="read-model" id="read-model" aria-haspopup="listbox" aria-expanded="false" aria-controls="read-models">/.test(html) && /<ul class="read-models" id="read-models" role="listbox" tabindex="-1" hidden><\/ul>/.test(html), '모델 표시는 목록을 여는 단추다(R46)');
  assert.ok(/id="read-stop"[^>]*hidden/.test(html) && /id="read-wait-term"[^>]*hidden/.test(html), '두 단추는 숨긴 채 시작한다');
  // 중단: read:stop 길 하나만. preload·main 에 새 중단 IPC 가 없다
  assert.strictEqual((pre.match(/invoke\('read:stop'/g) || []).length, 1); assert.strictEqual((main.match(/ipcMain\.handle\('read:stop'/g) || []).length, 1);
  assert.strictEqual((rd.match(/window\.maru\.readStop\(/g) || []).length, 1, '렌더러에서 read:stop 을 부르는 곳은 readStopNow 하나');
  const sb = rd.split("readStopBtn.addEventListener('click'")[1].split('\n  });')[0];
  assert.ok(/Lib\.readStopBtnShow\(/.test(sb) && /readStopNow\(\)/.test(sb) && !/window\.maru\./.test(sb));
  // 화면 보고 답하기: 터미널 대신 읽기 화면 안의 「Claude 화면」 카드만 연다(app/CLAUDE.md 제품 전제). 단추 자체는 pty 에 쓰지 않는다
  const wb = rd.split("readWaitTermBtn.addEventListener('click'")[1].split('\n')[0];
  assert.ok(/readScreenShow\(\)/.test(wb) && !/termOpenFocus/.test(wb) && !/window\.maru\./.test(wb) && !/write|readAskAnswer/.test(wb));
  // Finder에서 보기: 작업 공간 id 만 보낸다. 거부되면 문구 하나
  const rv = rd.split('async function wsRevealNow(id)')[1].split('\n  }')[0];
  assert.ok(/window\.maru\.revealWorkspace\(id\)/.test(rv) && /T\(Lib\.wsRevealFailKey\(\)\)/.test(rv) && !/cwd|path/.test(rv));
  assert.strictEqual(L.wsRevealFailKey(), 'ws.reveal.fail');
  assert.ok(/mk\('rename', T\('ws\.menu\.rename'\)[^\n]*\n(\s*mk\('breed'[^\n]*\n)?\s*mk\('reveal', T\('ws\.reveal'\)/.test(rd), '메뉴에서는 이름 변경 다음');
  // 모델: 훅 기록에서만, textContent 로만
  const mo = main.split('function readModelOf(w)')[1].split('\n}')[0];
  assert.ok(/readAgentState\(w\)/.test(mo) && /L\.readModelLabel\(/.test(mo) && /transcriptModel\(tp(?:, w)?\)/.test(mo) && !/projectModel|lastTranscript/.test(mo), '훅 기록의 값과 훅 기록이 가리키는 대화 기록만 쓴다');
  const rm = rd.split('function renderReadModel(m)')[1].split('\n  }')[0];
  assert.ok(/readModelT\.textContent = shown/.test(rm) && !/innerHTML/.test(rm));
  // 모양: 주황 없음
  assert.ok(!/\.read-(stop|wait-term|model)[^{]*\{[^}]*var\(--or/.test(css), '새 자리에 주황 없음');
  for (const k of ['ws.reveal', 'ws.reveal.aria', 'ws.reveal.fail', 'read.stop', 'read.stop.aria', 'read.wait.term', 'read.model.aria']) { assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k, k); if (k.startsWith('read.')) assert.ok(!/claude/i.test(I.t('ko', k) + I.t('en', k)), k); }
});
t('회고가 고친 기억: 있던 파일 중 수정 시각이 바뀐 것만, 최근 것부터(memChangedNames)', () => {
  const prev = new Map([['a.md', 1], ['b.md', 2], ['c.md', 3], ['MEMORY.md', 1]]);
  const cur = new Map([['a.md', 10], ['b.md', 2], ['c.md', 20], ['d.md', 30], ['MEMORY.md', 9], ['e.txt', 5]]);
  assert.deepStrictEqual(L.memChangedNames(prev, cur), ['c.md', 'a.md'], '새 파일(d)·색인·기억 파일이 아닌 것은 넣지 않는다');
  assert.deepStrictEqual(L.memChangedNames(prev, prev), []); assert.deepStrictEqual(L.memChangedNames(null, cur), []); assert.deepStrictEqual(L.memChangedNames(prev, new Map([['a.md', NaN]])), []);
  assert.deepStrictEqual(L.memChangedNames(new Map([['x.md', 1], ['y.md', 1]]), new Map([['y.md', 5], ['x.md', 5]])), ['x.md', 'y.md'], '같은 시각이면 이름 순');
});
t('회고 완료 알림이 가리킬 기억: 회고 완료 시각 앞 15분~뒤 60초에 고친 것, 최근 것부터(memUpdPick)', () => {
  const c = 10000000; const it = (slug) => ({ slug, type: 'feedback', name: slug });
  const list = [{ at: c - 4 * 60000, item: it('a') }, { at: c - 60000, item: it('b') }, { at: c - 20 * 60000, item: it('old') }, { at: c + 30000, item: it('late') }, { at: c + 5 * 60000, item: it('next') }, { at: c - 30000, item: it('a') }, null, { at: NaN, item: it('x') }, { at: c, item: null }];
  assert.deepStrictEqual(L.memUpdPick(list, c).map((m) => m.slug), ['late', 'a', 'b'], '받은 지 2분이 넘은 기억도 회고 중에 고친 것이면 고른다');
  assert.deepStrictEqual(L.memUpdPick(list, NaN), []); assert.deepStrictEqual(L.memUpdPick(null, c), []);
  const ren = srcText('renderer/renderer.js');
  assert.ok(/memUpdShow\(Lib\.MEM_TOAST_MS, Lib\.logAtMs\(v\.seen\)\)/.test(ren) && /return Lib\.memUpdPick\(memUpdList, memUpdAt\);/.test(ren), '받은 시각이 아니라 회고 완료 시각으로 고른다');
});
t('회고 완료 알림: 새 회고 완료만 한 번 알리고 새 기억 알림과 겹치면 알리지 않는다(memUpdVerdict)', () => {
  const now = new Date(2026, 11, 4, 12, 0, 0).getTime(); const at = (sec) => L.fmtLogAt(new Date(now - sec * 1000));
  const since = now - 3600 * 1000; const c = (sec) => ({ at: at(sec), code: 'reflect.commit' });
  assert.deepStrictEqual(L.memUpdVerdict(null, [c(5)], [], since, now), { seen: at(5), show: false }, '첫 점검은 알리지 않는다');
  assert.deepStrictEqual(L.memUpdVerdict(null, [], [], since, now), { seen: '', show: false });
  assert.deepStrictEqual(L.memUpdVerdict(at(300), [c(300), c(10)], [], since, now), { seen: at(10), show: true }, '이미 본 것보다 새로운 회고 완료');
  assert.deepStrictEqual(L.memUpdVerdict(at(10), [c(300), c(10)], [], since, now), { seen: at(10), show: false }, '같은 회고는 다시 알리지 않는다');
  assert.strictEqual(L.memUpdVerdict(at(300), [{ at: at(10), code: 'reflect.noChange' }, { at: at(8), code: 'dream.commit' }, { at: at(6), code: 'reflect.quests', n: 2 }], [], since, now).show, false, '변경 없는 회고와 다른 알림은 보지 않는다');
  assert.strictEqual(L.memUpdVerdict(at(300), [c(10)], [now - 40 * 1000], since, now).show, false, '60초 안에 새 기억 알림을 띄웠다');
  assert.strictEqual(L.memUpdVerdict(at(300), [c(10)], [now + 20 * 1000], since, now).show, false);
  assert.deepStrictEqual(L.memUpdVerdict(at(300), [c(-3600)], [], since, now), { seen: at(300), show: false }, '미래 시각의 회고 완료는 본 것으로 치지 않는다');
  assert.strictEqual(L.memUpdVerdict(at(300), [c(10)], [now - 200 * 1000, NaN, 'x'], since, now).show, true);
  assert.deepStrictEqual(L.memUpdVerdict('', [c(L.MEM_UPD_FRESH_MS / 1000 + 30)], [], since, now), { seen: at(L.MEM_UPD_FRESH_MS / 1000 + 30), show: false }, '오래된 회고 완료는 본 것으로만 친다');
  assert.deepStrictEqual(L.memUpdVerdict('', [c(10)], [], now - 5000, now), { seen: at(10), show: false }, '화면이 켜지기 전의 회고 완료는 알리지 않는다'); assert.strictEqual(L.memUpdVerdict('', [c(10)], [], undefined, now).show, false);
  assert.strictEqual(L.memUpdVerdict(at(300), [{ at: 'bad', code: 'reflect.commit' }, null, 7], [], since, now).show, false); assert.strictEqual(L.memUpdVerdict(at(300), null, null, since, now).show, false);
  for (const lg of I.LANGS) { for (const k of ['mem.toast.upd.some', 'mem.toast.upd.one', 'mem.toast.upd.many']) assert.ok(I.STR[lg][k], lg + k); assert.ok(I.STR[lg]['mem.toast.upd.many'].includes('{n}') && I.STR[lg]['mem.toast.upd.one'].includes('{t}'), lg); }
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(APP_DIR, f), 'utf8');
  const css = rd('renderer/style.css'); const ren = srcText('renderer/renderer.js');
  const rule = /\.mem-toast-dot\.t-upd\{([^}]*)\}/.exec(css); assert.ok(rule && /var\(--soft\)/.test(rule[1]) && !/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(rule[1]), '점 색은 :root 변수만 쓴다');
  assert.ok(/\$\('mem-toast-dot'\)\.className = 'mem-toast-dot t-upd'/.test(ren) && /\$\('mem-toast-t'\)\.textContent = v \? T\(v\.more > 0 \? 'mem\.toast\.upd\.many' : 'mem\.toast\.upd\.one'/.test(ren) && /: T\('mem\.toast\.upd\.some'\)/.test(ren), '고친 기억을 모르면 고정 문구');
  assert.ok(/Lib\.memToastView\(upd \? memUpdItems\(\) : memToastItems, lang\)/.test(ren) && /if \(v\) Promise\.resolve\(p\)\.then\(\(\) => memView\.selectSlug\(v\.slug\)\)/.test(ren), '회고 완료 알림도 고친 기억을 연다');
  assert.ok(/ipcRenderer\.on\('mem:upd'/.test(rd('preload.js')) && /window\.maru\.onMemUpd\(/.test(ren) && /sendToRenderer\('mem:upd', upd\)/.test(srcText('main.js')));
  assert.ok(/if \(v\.show && !memToastItems\.length\) memUpdShow\(/.test(ren), '새 기억 알림이 떠 있으면 띄우지 않는다');
});
t('2순위 문구: 맥락 가져오기, 작업 공간과 홈 폴더, 기억 빈 상태 문구가 두 언어에 있다', () => {
  for (const k of ['read.bring', 'ws.empty.hint', 'su.done.textHome', 'mem.empty.hint']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  assert.ok(/~\/\.maru/.test(I.STR.ko['su.done.textHome']) && /~\/\.maru/.test(I.STR.en['su.done.textHome']));
  assert.ok(/홈 폴더\(~\)/.test(I.STR.ko['su.connect.intro']) && /home folder/.test(I.STR.en['su.connect.intro']));
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(APP_DIR, f), 'utf8');
  const css = rd('renderer/style.css'); const ren = srcText('renderer/renderer.js'); const html = rd('renderer/index.html');
  assert.ok(/el\('p', 'read-bring', T\('read\.bring'\)\)/.test(ren) && /data-i18n="ws\.empty\.hint"/.test(html));
  assert.ok(css.includes('.growth-btn:hover{background:var(--box)}') && css.includes('.rail:not(.open) .growth-go{display:none}') && !css.includes('.mem-open{'), '기억 보기 단추는 성장도 덩어리 전체(.growth-btn)');
  const gb = html.match(/<button[^>]*id="mem-open"[^>]*>[\s\S]*?<\/button>/);
  assert.ok(gb && /class="growth-btn"/.test(gb[0]) && gb[0].includes('id="growth-bar"') && !gb[0].includes('<div') && !gb[0].includes('role="progressbar"'), '#mem-open 은 button.growth-btn, 안에 막대, div·progressbar 없음');
  const side = srcText('renderer/renderer.js');
  assert.ok(!side.includes('aria-valuenow\', String(lvPct)') && side.includes("$('mem-open').setAttribute('aria-label'"), '성장도 단추는 aria-label 에 값을 쓴다');
  assert.ok(/\.proj-toggle\{[^}]*font-size:13px;color:var\(--soft\)/.test(css) && /\.mv-empty \.hint\{font-size:13px\}/.test(css));
});
t('목록 줄 완료 단추(R17): 남은 일 0 인 열린 줄에만 만들고, 확인 없이 완료로 보내며 되돌리기를 6초 둔다(원문 검사)', () => {
  const side = srcText('renderer/renderer-side.js'); const css = srcText('renderer/style.css');
  assert.ok(/it\.status === 'open' && \(it\.needsCheck \|\| it\.openTodos === 0\)/.test(side) && /el\('button', 'proj-done'\)/.test(side));
  assert.ok(/setProjectStatus\(key, 'done'\)/.test(side) && /setProjectStatus\(key, 'open'\)/.test(side) && /modalOpen\(\) \|\| Date\.now\(\) < doneRowUntil/.test(side));
  assert.ok(/\.proj-row:hover \.proj-done,\.proj-row:has\(:focus-visible\) \.proj-done\{opacity:1/.test(css) && /\.proj-done\{[^}]*border:1px solid var\(--line2\);border-radius:6px/.test(css));
  assert.ok(/const had = document\.activeElement === btn && btn\.matches\(':focus-visible'\)/.test(side), '마우스로 누른 뒤에는 다음 줄로 포커스를 옮기지 않는다(그 줄의 완료 단추가 남지 않게)');
  for (const k of ['proj.doneRow', 'proj.doneRow.aria', 'proj.doneRow.moved']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
});
t('작업 중 대기열: 명령은 넣지 않고 이유를 알린다. 이미지는 글과 같이 넣는다(readBusyBlock)', () => {
  assert.strictEqual(L.readBusyBlock('/compact', 0), 'busycmd'); assert.strictEqual(L.readBusyBlock('  /clear', 2), 'busycmd', '명령이 먼저다');
  assert.strictEqual(L.readBusyBlock('글', 1), ''); assert.strictEqual(L.readBusyBlock('', 3), ''); assert.strictEqual(L.readBusyBlock('글 / 글', 0), ''); assert.strictEqual(L.readBusyBlock('', 0), ''); assert.strictEqual(L.readBusyBlock(null, 0), '');
  for (const k of ['read.input.busycmd']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  const rd = srcText('renderer/renderer.js');
  assert.ok(/readSendBtn\.disabled = readSending \|\| busyBlock !== '' \|\|/.test(rd) && /if \(busyMode && readBusyBlockOf\(raw, tokens\.length\) !== ''\)/.test(rd) && /function readBusyBlockOf\(raw, n\) \{ return Lib\.slashPathLike\(raw, .*\? '' : Lib\.readBusyBlock\(raw, n\); \}/.test(rd), '단추를 미리 잠그고, 보내기 직전에도 다시 막는다');
});
t('질문 카드: 답 없이 시간 한도를 넘기면 이유를 남긴다(askTimedOut)', () => {
  const a = { id: 'x', at: 100, until: 640 };
  assert.strictEqual(L.askTimedOut(a, true, false, 640), true); assert.strictEqual(L.askTimedOut(a, true, false, 638), true);
  assert.strictEqual(L.askTimedOut(a, true, false, 600), false, '한도 전에 사라진 요청은 시간 초과가 아니다');
  assert.strictEqual(L.askTimedOut(a, false, false, 700), false); assert.strictEqual(L.askTimedOut(a, true, true, 700), false, '답했거나 터미널로 넘긴 질문은 뺀다'); assert.strictEqual(L.askTimedOut(null, true, false, 700), false);
  assert.ok(L.ASK_WHYS.includes('timeout')); for (const lg of I.LANGS) assert.ok(I.STR[lg]['read.ask.why.timeout'], lg);
  assert.strictEqual(L.askWhyAt([{ at: 1, why: 'on' }], { at: 100000, why: 'timeout' }, 100500), 'timeout');
  const mn = srcText('main.js');
  assert.ok(/L\.askTimedOut\(w\.ask, !req, [^\n]*why: 'timeout' \};\n\s*w\.ask = null;/.test(mn), 'main 이 카드를 비우기 전에 판정한다');
});
t('질문 카드: askon 조건·남은 시간·답 확인 상태(askWantOn·askTimeLeftOk·askAckState)', () => {
  const ok = { readOn: true, active: true, winVisible: true, locked: false, hasTerm: true }; assert.strictEqual(L.askWantOn(ok), true);
  for (const k of ['readOn', 'winVisible', 'hasTerm']) assert.strictEqual(L.askWantOn({ ...ok, [k]: false }), false, k + ' 가 깨지면 거짓');
  assert.strictEqual(L.askWantOn({ ...ok, active: false }), true, '다른 작업 공간을 보고 있어도 참(질문을 맡아 둔다)'); { const o = { ...ok }; delete o.active; assert.strictEqual(L.askWantOn(o), true); }
  assert.strictEqual(L.askWantOn({ ...ok, locked: true }), false, '화면이 잠기면 거짓'); assert.strictEqual(L.askWantOn({ ...ok, locked: undefined }), true, '잠금을 모르면 잠기지 않은 것');
  for (const k of ['readOn', 'winVisible', 'hasTerm']) { const o = { ...ok }; delete o[k]; assert.strictEqual(L.askWantOn(o), false, k + ' 를 모르면 거짓'); }
  assert.strictEqual(L.askWantOn(), false); assert.strictEqual(L.askWantOn({ ...ok, readOn: 'true' }), false);
  assert.strictEqual(L.askTimeLeftOk(1010, 1000), true); assert.strictEqual(L.askTimeLeftOk(1003, 1000), true, '정확히 3초'); assert.strictEqual(L.askTimeLeftOk(1002.9, 1000), false, '3초 미만'); assert.strictEqual(L.askTimeLeftOk(999, 1000), false); assert.strictEqual(L.askTimeLeftOk(NaN, 1000), false); assert.strictEqual(L.askTimeLeftOk(1010, undefined), false);
  assert.strictEqual(L.askAckState(true, 100), 'ok'); assert.strictEqual(L.askAckState(true, 99999), 'ok'); assert.strictEqual(L.askAckState(false, 100), 'wait'); assert.strictEqual(L.askAckState(false, 2999), 'wait');
  assert.strictEqual(L.askAckState(false, 3000), 'lost'); assert.strictEqual(L.askAckState(false, 9000), 'lost'); assert.strictEqual(L.askAckState(false, NaN), 'wait');
});
t('질문 카드: pty 환경의 MARU_ASK_PUB(ptyEnv)', () => {
  const pub = 'ab'.repeat(256);
  assert.strictEqual(L.ptyEnv({ host: {}, ws: 'w1', askPub: pub }).MARU_ASK_PUB, pub);
  assert.strictEqual(L.ptyEnv({ host: { MARU_ASK_PUB: pub }, ws: 'w1' }).MARU_ASK_PUB, undefined, '물려받은 값은 지운다');
  for (const bad of ['', 'AB'.repeat(256), 'ab'.repeat(255), 'zz'.repeat(256), 5, null]) assert.strictEqual(L.ptyEnv({ host: {}, ws: 'w1', askPub: bad }).MARU_ASK_PUB, undefined, String(bad));
});
t('질문 카드: main·렌더러·preload·문구·스타일 연결(원문 검사)', () => {
  const fs = require('fs'); const path = require('path'); const rd = (...p) => fs.readFileSync(path.join(APP_DIR, ...p), 'utf8');
  const main = srcText('main.js'); const ren = srcText('renderer/renderer.js'); const pre = rd('preload.js'); const css = rd('renderer', 'style.css'); const html = rd('renderer', 'index.html');
  const h = main.slice(main.indexOf("ipcMain.handle('read:ask-answer'")); const hb = h.slice(0, h.indexOf('\n}\n', h.indexOf('function askAnswerFor('))); // 받는 곳 + 공용 검증 함수(하위 세션 질문 카드도 같은 함수를 쓴다, child R21a)
  const order = ['wsFrom(e, id)', "w.id !== S.activeId", 'S.picking || S.closing', 'ask.id !== payload.askId', 'L.askTimeLeftOk(ask.until', 'L.askBuildAnswer', 'talkSid(w) !== ask.sid', 'askReadReq(w, ask.sid', 'askSign(signText)', 'askWriteAns(', 'done.push(ask.id)'].map((s) => hb.indexOf(s));
  assert.ok(order.every((x) => x >= 0) && order.every((x, i) => i === 0 || x > order[i - 1]), '검증 순서: ' + order.join());
  assert.ok(!/payload\.picks[^;]*label/.test(hb) && !/\.label/.test(hb), '렌더러가 보낸 label 글자를 쓰지 않는다');
  assert.ok(/'\.ask\.ans\.json'/.test(main) && /flag: 'wx'/.test(main) && /mode: 0o600/.test(main) && /fs\.renameSync\(tmp, f\)/.test(main) && /st && !st\.isFile\(\)\) return false/.test(main), '답 파일: 임시 + rename, 모드 600, 자리의 링크·폴더 거부');
  assert.ok(/ASKON_MS = 10000/.test(main) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askPoll\(\);/.test(main) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?ASK_FAKE = \(\) => !!\(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK \|\| FAKE_HIER\)/.test(main));
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askonDrop\(w\); w\.askDone = \[\];/.test(main), 'removeStateFile 이 askon 을 지운다(pty 새로 뜸·끝남·닫기·앱 종료)');
  const ask = main.slice(main.indexOf('// ---- 읽기 화면 질문 카드'), main.indexOf('// 선택 창에 쓰기 전에 동기로 보는 조건'));
  assert.ok(!/term\.write|TUI\.write|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn|\.draft\b/.test(ask + hb), '질문 카드는 터미널에 쓰지 않는다');
  assert.ok(/L\.askWantOn\(\{ readOn: w\.readOn === true, winVisible: askWinVisible\(\), locked: S\.screenLocked, hasTerm: !!w\.term \}\)/.test(ask) && /const ux = \(w\.ask \|\| w\.sask \|\| CONN\(\)\.connWaiting\(w\)\) && w\.id !== S\.activeId \? 'waiting' : (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?derivedState\(w, state\);/.test(main) && /S\.win\.isVisible\(\) && !S\.win\.isMinimized\(\)/.test(ask) && /lstatSync\(f\)\.isFile\(\)\) fs\.unlinkSync/.test(ask), 'askon: 읽기 화면·창 보임·잠기지 않음·pty 있음일 때만(활성 여부는 보지 않고 목록에 확인 필요로 알린다), 지울 때는 일반 파일만');
  assert.ok(/powerMonitor\.on\('lock-screen'/.test(main) && /powerMonitor\.on\('unlock-screen'/.test(main) && /for \(const ev of \['show', 'hide', 'minimize', 'restore'\]\) S\.win\.on\(ev, \(\) => \{ try \{ (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askPoll\(\)/.test(main) && /if \(structural\) \{ try \{ (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askPoll\(\)/.test(main) && /if \(changed\) (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askPoll\(\)/.test(main) && /if \(readActLive\(\)\) \{ readActRender\(\); if \(readUx\(\) === 'waiting'\) renderReadStatus\(\); \}/.test(srcText('renderer/renderer.js')), '잠금·창 이벤트·작업 공간 변경·읽기 화면 켜고 끌 때 askPoll 을 바로 부른다');
  assert.ok(/ask: askViewOf\(w\), asked: askedViewOf\(w\), askLeft: askLeftOf\(w\)/.test(main) && !/hasAsk/.test(main) && /w\.id === S\.activeId && w\.ask \?/.test(main), 'ws:get: 질문 내용·답한 기록·안내는 활성 작업 공간만, 목록용 hasAsk 는 없다(ux 로 알린다)');
  assert.ok(/askPub: (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askPubHexNow\(\)/.test(main) && /crypto\.generateKeyPairSync\('rsa', \{ modulusLength: 2048, publicExponent: 65537 \}\)/.test(main) && /padding: crypto\.constants\.RSA_PKCS1_PADDING/.test(main) && !/privateKey\.export|export\(\{[^}]*pkcs/.test(main) && !/privateKey[^\n;]*(writeFile|console|send\(|webContents|process\.env)/.test(main), '공개키 n 만 pty 환경으로 나가고 개인키는 내보내지 않는다');
  assert.ok(/execFile\('\/bin\/ps', \['-o', 'ppid=', '-p', String\(pid\)\], \{ timeout: 1000/.test(main) && /askVerifyOf\(w, req\.id, req\.pid\) === 'ok'/.test(main) && /askVerifyOf\(w, bad\.id, bad\.pid\) === 'ok'/.test(main), 'pid 조상 확인(셸 없이 execFile, 1초 한도): 통과해야 카드·terminal 답');
  assert.ok(/L\.askSignText\(\{ id: bad\.id \}, 'terminal', \{\}\)/.test(main) && /if \(!req && bad && /.test(main), '받지 않는 요청에는 pid 확인이 통과했을 때만 terminal 답을 쓴다');
  assert.ok(/L\.askAckState\(gone, nowMs - r\.at\)/.test(main) && /state: \(byRead \|\| payload\.action === 'chat'\) && !(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?ASK_FAKE\(\) \? 'wait' : 'ok'/.test(main), '답한 뒤 요청 파일이 3초 안에 사라져야 「답했습니다」');
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askCleanFiles\(w\)/.test(main) && /function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?removeStateFile\(w\) \{ (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askCleanFiles\(w\);/.test(main) && /name\.endsWith\('\.askon'\)(?: \|\| name\.endsWith\('\.saskon'\))?(?: \|\| name\.endsWith\('\.phone'\))?\) \{ (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?askUnlinkFile/.test(main) && /name\.includes\('\.ask\.json\.tmp\.'\)/.test(main) && /name\.includes\('\.ask\.ans\.json\.tmp'\)/.test(main), '남은 요청·답·askon·임시 파일 정리');
  assert.ok(/readAskAnswer: \(id, payload\) => ipcRenderer\.invoke\('read:ask-answer'/.test(pre));
  assert.ok(/'readask', 'readasked'/.test(main) && /FAKE_TALK = [^\n]*'readasked'/.test(main) && /FAKE_READ_SEND = [^\n]*'readasked'/.test(main));
  assert.ok(/id="read-ask"/.test(html) && !/innerHTML/.test(ren.slice(ren.indexOf('const readAskEl'), ren.indexOf('function renderReadStatus'))), '질문 글은 textContent 로만');
  assert.ok(ren.includes("if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || comp.on || Date.now() - comp.end < 50) return;") && ren.includes("readAskSel[qi].otherOn && readAskComplete(cur)) readAskSend('answer');") && ren.includes('if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;') && /if \(readAskCur\(\)\) \{ if \(readUx\(\) === 'busy'/.test(ren), '글 칸 Enter 는 답이 다 있을 때만 보내고(조합 중·반복 입력 제외) Esc 멈추기는 막는다');
  assert.ok(!/hasAsk/.test(ren) && !/ws\.ask/.test(ren + main), '활성이 아닌 작업 공간에는 질문이 뜨지 않으므로 목록의 질문 알약은 없다');
  assert.ok(/white-space:pre-wrap/.test(css.slice(css.indexOf('.read-ask-qt{'), css.indexOf('.read-ask-qt{') + 160)) && /readAskLeftShow\(\) \? T\('read\.ask\.left'\)/.test(ren), '질문 글 줄바꿈은 pre-wrap, 카드가 사라진 안내는 상태 줄');
  const askCss = css.slice(css.indexOf('.read-ask{'), css.indexOf('.read-ask-av{') + 80);
  assert.ok(askCss.length > 500 && !/var\(--or/.test(askCss) && !/var\(--accent/.test(askCss) && /\.read-ask-opt\.on,\.read-ask-oth\.on\{border-color:var\(--soft\)/.test(askCss) && !/--warn/.test(askCss) && !/font-size:(11|13|16|18|20)px/.test(askCss) && (askCss.match(/font-size:15px/g) || []).length === 1 && /\.read-ask-qt\{font-size:15px;font-weight:600;/.test(askCss) && /\.read-ask-q:not\(:only-child\) \.read-ask-qt::before\{content:counter\(askq\) '\. ';color:var\(--mute\)/.test(askCss) && /\.read-ask-send\{border-color:var\(--ink\)/.test(askCss), '주황은 고른 선택지 세 곳에만, --warn 없음, 글자는 12·14px(질문 글만 읽기 화면 소제목과 같은 15px 굵게, 질문이 둘 이상이면 번호), 단추는 --ink 테두리');
  { // 선택 규칙(순수): 다시 누르면 풀림, 직접 입력은 글이 없어도 골라짐, 글이 있어야 보낼 수 있음
    const s0 = { labels: [], other: '', otherOn: false };
    const a1 = L.askPickStep(s0, false, 'opt', 1); assert.deepStrictEqual(a1, { labels: [1], other: '', otherOn: false });
    assert.deepStrictEqual(L.askPickStep(a1, false, 'opt', 1).labels, [], '하나 고르기: 다시 누르면 풀린다');
    assert.deepStrictEqual(L.askPickStep(a1, false, 'opt', 0).labels, [0]);
    const o1 = L.askPickStep(a1, false, 'other', 0); assert.deepStrictEqual(o1, { labels: [], other: '', otherOn: true }, '글이 없어도 골라지고 선택지는 풀린다');
    assert.strictEqual(L.askSelState(o1), 'needtext'); assert.strictEqual(L.askSelState(Object.assign({}, o1, { other: ' 답 ' })), 'ok'); assert.strictEqual(L.askSelState(s0), 'none'); assert.strictEqual(L.askSelState(a1), 'ok'); assert.strictEqual(L.askSelState(null), 'none');
    assert.strictEqual(L.askPickStep(o1, false, 'other', 0).otherOn, false, '직접 입력도 다시 누르면 풀린다');
    assert.deepStrictEqual(L.askPickStep({ labels: [], other: '글', otherOn: true }, false, 'opt', 2), { labels: [2], other: '글', otherOn: false }, '선택지를 고르면 직접 입력이 풀리고 글은 남는다');
    const m1 = L.askPickStep({ labels: [0], other: '', otherOn: false }, true, 'other', 0); assert.deepStrictEqual(m1, { labels: [0], other: '', otherOn: true }, '여러 개 고르기: 선택지는 남는다'); assert.strictEqual(L.askSelState(m1), 'needtext', '직접 입력이 비면 다른 선택지가 있어도 보낼 수 없다');
    assert.deepStrictEqual(L.askPickStep({ labels: [0, 2], other: '', otherOn: false }, true, 'opt', 0).labels, [2]);
    assert.deepStrictEqual(L.askPickStep({ labels: [1], other: '새 글', otherOn: false }, false, 'text', 0), { labels: [], other: '새 글', otherOn: true }, '글을 쓰면 골라진다');
    assert.strictEqual(L.askPickStep({ labels: [1], other: '  ', otherOn: false }, false, 'text', 0).otherOn, false); assert.strictEqual(L.askPickStep({ labels: [], other: '', otherOn: true }, false, 'text', 0).otherOn, true, '글을 지워도 선택은 남는다');
    assert.ok(ren.includes('Object.assign(s, Lib.askPickStep(s, q.multi === true, kind, oi))') && ren.includes("Lib.askSelState(readAskSel[i]) === 'ok'") && ren.includes("'read.ask.needtext'"));
    assert.ok(main.includes("(byRead || payload.action === 'chat') && !ASK.ASK_FAKE() ? 'wait' : 'ok'") && ren.includes("const wait = (!byTerm || byChat) && d.state === 'wait'; const lost = (!byTerm || byChat) && d.state === 'lost';"), '더 대화하기도 훅이 받았는지 3초 확인한다');
  }
  assert.strictEqual(L.askSignText({ id: 'toolu_1', questions: [{ question: 'q' }] }, 'chat', {}), 'maru-ask-v2\ntoolu_1\nchat', '더 대화하기도 서명한다(세 줄)');
  assert.strictEqual(L.askAnswerJson({ id: 'toolu_1' }, 'chat', {}, 'ab'), '{"v":2,"id":"toolu_1","action":"chat","answers":{},"sig":"ab"}\n'); assert.strictEqual(L.askSignText({ id: 'toolu_1' }, 'other', {}), null);
  for (const k of ['title', 'meta', 'min', 'sec', 'aria', 'single', 'multi', 'other', 'other.aria', 'foot', 'term', 'send', 'sending', 'termnote', 'done', 'doneby', 'termby', 'expired', 'err.expired', 'err.busy-ui', 'err.save', 'err.stale', 'err.incomplete', 'err.conflict', 'err.badtext', 'err.toolong', 'err.invalid', 'lost.title', 'lost', 'openterm', 'left', 'chat', 'chatnote', 'needtext']) { assert.ok(I.STR.ko['read.ask.' + k] && I.STR.en['read.ask.' + k], k); }
  assert.ok(I.STR.ko['read.ask.err.toolong'].includes('답이 너무 깁니다(2000자까지)') && I.STR.ko['read.ask.lost'].includes('답이 전달되지 않았을 수 있습니다. 「세션 화면」 카드에서 확인하세요.'));
  for (const k of ['read.input.ask', 'read.input.askesc']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.ok(I.t('ko', 'read.ask.meta', { n: 2, time: '9분' }) === '질문 2개 · 9분 안에 답하세요' && I.t('en', 'read.ask.meta', { n: 1, time: '9 min' }) === '1 question · answer within 9 min');
});

// ---- 읽기 화면의 mermaid 그림(§31) ----
t('mermaidDrawVerdict: 그릴 것과 코드로 둘 것', () => {
  const ok = { t: 'code', lang: 'mermaid', text: 'flowchart TD\n A-->B' };
  assert.deepStrictEqual(L.mermaidDrawVerdict(ok, 0), { draw: true, why: '' });
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { lang: ' Mermaid ' }), 0).draw, true);
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { lang: 'js' }), 0).why, 'lang');
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { lang: '' }), 0).why, 'lang');
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { open: true }), 0).why, 'open'); // 아직 닫히지 않은 블록
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { cut: true }), 0).why, 'cut');
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { text: '  \n' }), 0).why, 'empty');
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { text: 'a'.repeat(20000) }), 0).draw, true);
  assert.strictEqual(L.mermaidDrawVerdict(Object.assign({}, ok, { text: 'a'.repeat(20001) }), 0).why, 'size');
  assert.strictEqual(L.mermaidDrawVerdict(ok, 5).draw, true);
  assert.strictEqual(L.mermaidDrawVerdict(ok, 6).why, 'count');
  for (const bad of [-1, 1.5, NaN, undefined, '0']) assert.strictEqual(L.mermaidDrawVerdict(ok, bad).draw, false, String(bad));
  for (const bad of [null, undefined, 'x', { t: 'p' }]) assert.strictEqual(L.mermaidDrawVerdict(bad, 0).draw, false);
  assert.deepStrictEqual([L.MERMAID_CODE_MAX, L.MERMAID_PER_ANSWER, L.MERMAID_TIMEOUT_MS], [20000, 6, 5000]);
});
t('mermaidDrawVerdict: mdParse 의 열린·닫힌 펜스', () => {
  const closed = L.mdParse('```mermaid\nflowchart TD\n A-->B\n```\n').blocks;
  assert.strictEqual(closed[0].lang, 'mermaid'); assert.strictEqual(L.mermaidDrawVerdict(closed[0], 0).draw, true);
  const open = L.mdParse('```mermaid\nflowchart TD\n A-->B\n').blocks;
  assert.strictEqual(L.mermaidDrawVerdict(open[0], 0).why, 'open');
});
t('mermaidReply: 프레임 응답에서 수만 받는다', () => {
  assert.deepStrictEqual(L.mermaidReply({ id: 3, ok: true, width: 100.2, height: 50.5, svg: '<svg onload=x>', extra: 1 }, 3), { ok: true, width: 101, height: 51 });
  assert.deepStrictEqual(L.mermaidReply({ id: 3, ok: false, svg: 'x' }, 3), { ok: false });
  for (const bad of [null, 'x', [], { id: 4, ok: true, width: 1, height: 1 }, { id: 3 }, { id: 3, ok: 'yes', width: 1, height: 1 },
    { id: 3, ok: true, width: '10', height: 10 }, { id: 3, ok: true, width: NaN, height: 10 }, { id: 3, ok: true, width: 10, height: Infinity },
    { id: 3, ok: true, width: 0, height: 10 }, { id: 3, ok: true, width: 10, height: -5 }, { id: 3, ok: true, width: 20001, height: 10 }, { id: 3, ok: true, width: 10, height: 20001 }]) assert.strictEqual(L.mermaidReply(bad, 3), null, JSON.stringify(bad));
});
t('mermaidColors: 허용한 키와 16진 색만 남긴다', () => {
  const c = L.mermaidColors({ bg: '#0B0B0C', ink: ' #F2F2F3 ', or: 'red', warn: 'url(x)', box: '#fff', evil: '#000000', line: '#12345', neg: '#12345678' });
  assert.deepStrictEqual(c, { bg: '#0B0B0C', ink: '#F2F2F3', box: '#fff', neg: '#12345678' });
  assert.deepStrictEqual(L.mermaidColors(null), {});
});
t('mermaid vendor 파일의 sha256 을 고정한다', () => {
  const crypto = require('crypto');
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(APP_DIR, 'renderer', 'vendor', 'mermaid.min.js'))).digest('hex');
  assert.strictEqual(h, '336df803d87a38b70a01e736e666c8f7601d2ce42f5e47c8fafe5d721074b9a3');
});
t('mermaid 격리: 프레임 CSP·iframe sandbox·응답 사용 범위·메인 CSP', () => {
  const rdir = path.join(APP_DIR, 'renderer');
  const fh = fs.readFileSync(path.join(rdir, 'mermaid-frame.html'), 'utf8'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
  const rd = srcText('renderer/renderer.js'); const ih = fs.readFileSync(path.join(rdir, 'index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(fh); assert.ok(csp, '프레임에 CSP 메타');
  assert.strictEqual(csp[1], L.MERMAID_FRAME_CSP, '메타 CSP 는 응답 머리 CSP 와 같다');
  assert.strictEqual(L.MERMAID_FRAME_CSP, "default-src 'none'; script-src maru-mm://frame; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'");
  assert.ok(!/unsafe-eval|https?:|\*/.test(csp[1].replace(/'unsafe-inline'/g, '')), '프레임 CSP 에 eval·바깥 주소·와일드카드가 없다');
  assert.deepStrictEqual([...fh.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]), ['vendor/mermaid.min.js', 'mermaid-frame.js']);
  assert.ok(!/<script(?![^>]*src=)/.test(fh), '프레임에 인라인 스크립트가 없다');
  assert.ok(/'sandbox', 'allow-scripts'\)/.test(rd) && !/allow-same-origin/.test(rd) && !/allow-same-origin/.test(fh), 'iframe 은 allow-scripts 만');
  assert.ok(/frame\.src = 'maru-mm:\/\/frame\/index\.html'/.test(rd) && !/frame\.src = 'mermaid-frame\.html'/.test(rd), 'iframe src 는 전용 주소');
  assert.ok(!/mermaid\.min\.js/.test(ih) && !/mermaid\.min\.js/.test(rd), '메인 문서에는 mermaid 를 싣지 않는다');
  assert.strictEqual(/Content-Security-Policy" content="([^"]*)"/.exec(ih)[1], "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src maru-mm:; object-src 'none'; base-uri 'none'; form-action 'none'", '메인 CSP: frame-src maru-mm: 만 더했다');
  assert.ok(/postMessage\(\{ ready: true \}/.test(fj), '프레임이 ready 를 한 번 보낸다');
  // 메인은 프레임 응답에서 수(높이)만 쓴다: 메시지 처리 구역에서 svg·innerHTML·data 의 다른 필드를 쓰지 않는다
  const a = rd.indexOf("window.addEventListener('message', (ev) => {\n    const d = ev.data; if (!d || typeof d !== 'object') return;"); assert.ok(a > 0);
  const blk = rd.slice(a, rd.indexOf('function mmOpenModal', a));
  assert.ok(!/innerHTML|insertAdjacent|outerHTML|srcdoc|DOMParser/.test(rd.slice(rd.indexOf('function mmOpenModal'), rd.indexOf('function mmColors'))), '모달에 마크업 삽입이 없다');
  assert.ok(/ev\.source !== e\.frame\.contentWindow/.test(blk) && /Lib\.mermaidReply\(d, e\.id\)/.test(blk) && /r\.height/.test(blk) && !/innerHTML|insertAdjacent|\.svg|outerHTML|d\.(code|text|html|svg)/.test(blk), blk);
  const mm = rd.slice(rd.indexOf('function readMermaid(b, key)'), rd.indexOf('function readCode(b, ctx)'));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|srcdoc|DOMParser/.test(mm), 'readMermaid 에 마크업 삽입이 없다');
  assert.ok(/securityLevel: 'strict'/.test(fj) && /startOnLoad: false/.test(fj) && /htmlLabels: false/.test(fj) && /ev\.source !== parent/.test(fj));
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|importScripts|\beval\(|new Function/.test(fj));
});
t('mermaidFrameKey: 허용한 세 주소만 키로, 나머지는 null', () => {
  assert.strictEqual(L.mermaidFrameKey('maru-mm://frame/index.html'), 'index.html');
  assert.strictEqual(L.mermaidFrameKey('maru-mm://frame/mermaid-frame.js'), 'mermaid-frame.js');
  assert.strictEqual(L.mermaidFrameKey('maru-mm://frame/vendor/mermaid.min.js'), 'vendor/mermaid.min.js');
  for (const bad of ['maru-mm://other/index.html', 'maru-mm://frame/index.html?x=1', 'maru-mm://frame/index.html#a', 'maru-mm://frame/../main.js',
    'maru-mm://frame/vendor/../index.html', 'maru-mm://frame/%69ndex.html', 'maru-mm://frame/vendor/%6dermaid.min.js', 'maru-mm://frame/', 'maru-mm://frame',
    'maru-mm://frame/vendor/mermaid.LICENSE', 'maru-mm://frame//index.html', 'maru-mm://frame/Index.html', 'maru-mm://frame:80/index.html', 'maru-mm://u@frame/index.html',
    'file:///x/index.html', 'MARU-MM://frame/index.html', ' maru-mm://frame/index.html', 'maru-mm://frame/index.html ', '', null, undefined, 5, {}, ['maru-mm://frame/index.html'],
    'maru-mm://frame/__proto__', 'maru-mm://frame/constructor']) assert.strictEqual(L.mermaidFrameKey(bad), null, String(bad));
});
t('mermaidReadyMsg: {ready:true} 만', () => {
  assert.strictEqual(L.mermaidReadyMsg({ ready: true }), true);
  for (const bad of [{ ready: 1 }, { ready: true, id: 1 }, { ready: true, svg: 'x' }, {}, null, undefined, 'ready', [true], { id: 1, ok: true }]) assert.strictEqual(L.mermaidReadyMsg(bad), false, JSON.stringify(bad));
});
t('maru-mm 처리기: 고정 표만 쓰고, 체계 권한은 standard·secure 뿐', () => {
  const main = srcText('main.js');
  const reg = /protocol\.registerSchemesAsPrivileged\(\[\{ scheme: 'maru-mm', privileges: \{([^}]*)\} \}\]\)/.exec(main); assert.ok(reg, '체계 등록');
  assert.strictEqual(reg[1].replace(/\s/g, ''), 'standard:true,secure:true');
  assert.ok(!/bypassCSP|supportFetchAPI|corsEnabled|stream:|allowServiceWorkers|codeCache/.test(reg[0]));
  const i = main.indexOf('async function handleMermaidFrame'); assert.ok(i > 0);
  const h = main.slice(i, main.indexOf('// ---- 창 ----', i));
  assert.ok(/request\.method !== 'GET'/.test(h) && /status: 405/.test(h) && /status: 404/.test(h));
  assert.ok(/L\.mermaidFrameKey\(request\.url\) \|\| L\.pdfFrameKey\(request\.url\)/.test(h) && /MM_FRAME_FILES\[key\]/.test(h));
  assert.ok(!/path\.(join|resolve)|new URL|request\.url\s*[+.]|`/.test(h.replace('L.mermaidFrameKey(request.url)', '').replace('L.pdfFrameKey(request.url)', '')), '요청 주소로 경로를 만들지 않는다');
  assert.ok(/L\.MERMAID_FRAME_CSP/.test(h) && /L\.PDF_FRAME_CSP/.test(h) && /X-Content-Type-Options/.test(h));
  assert.deepStrictEqual([...main.slice(main.indexOf('const MM_FRAME_FILES'), i).matchAll(/^  '([^']+)': \{/gm)].map((m) => m[1]), ['index.html', 'mermaid-frame.js', 'vendor/mermaid.min.js', 'pdf:index.html', 'pdf:pdf-frame.js', 'pdf:vendor/pdfjs/pdf.min.js', 'pdf:vendor/pdfjs/pdf.worker.min.js']);
  for (const f of ['index.html', 'pdf-frame.js', 'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js']) assert.ok(L.pdfFrameKey('maru-mm://pdf/' + f));
  for (const u of ['maru-mm://pdf/../main.js', 'maru-mm://pdf/cmaps/UniKS-UCS2-H.bcmap', 'maru-mm://frame/pdf-frame.js', 'maru-mm://pdf/index.html?x']) assert.strictEqual(L.pdfFrameKey(u), null, u);
  assert.ok(/session\.defaultSession\.protocol\.handle\('maru-mm', handleMermaidFrame\)/.test(main));
  for (const f of ['index.html', 'mermaid-frame.js', 'vendor/mermaid.min.js']) assert.ok(L.mermaidFrameKey('maru-mm://frame/' + f));
});
t('mermaid 묶음: build.files 가 renderer/** 를 싣는다', () => {
  const pk = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
  assert.ok(pk.build.files.includes('renderer/**'));
});
t('mermaid i18n 짝과 시험 모드', () => {
  for (const k of ['read.mm.fail', 'read.mm.view.aria', 'read.mm.draw', 'read.mm.code', 'read.mm.big', 'read.mm.wait', 'read.mm.frame.aria', 'read.mm.close', 'read.mm.modal.aria']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.strictEqual(I.STR.ko['read.mm.fail'], '그림으로 그리지 못했습니다. 코드를 보입니다');
  const main = srcText('main.js'); const rd = srcText('renderer/renderer.js');
  assert.ok(/'readmermaid'/.test(main) && /m === 'readmermaid'/.test(rd));
  // 시험 화면의 가짜 답변이 세 블록(시퀀스·순서도·틀린 문법)을 만든다
  assert.ok(/'readmermaidbig'/.test(main) && /m === 'readmermaidbig'/.test(rd) && /readDevMmBig/.test(rd));
  const fakeSrc = main.slice(main.indexOf("TEST_UI === 'readmermaidbig')) { // 시험 전용"), main.indexOf("TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen')) {"));
  assert.ok(/sequenceDiagram/.test(fakeSrc) && /flowchart TD/.test(fakeSrc) && /loop/.test(fakeSrc) && /Note over/.test(fakeSrc));
});
t('mermaidOpenMsg: 키가 id 와 open 뿐이고 id 가 같고 open 이 true 일 때만', () => {
  assert.strictEqual(L.mermaidOpenMsg({ id: 3, open: true }, 3), true);
  for (const [v, id] of [[{ id: 3, open: true }, 4], [{ id: 3, open: 1 }, 3], [{ id: 3, open: 'true' }, 3], [{ id: 3, open: false }, 3], [{ id: 3 }, 3], [{ open: true }, 3], [{ id: 3, open: true, x: 1 }, 3], [{ id: '3', open: true }, 3], [null, 3], [undefined, 3], [[3, true], 3], ['x', 3], [5, 5]]) assert.strictEqual(L.mermaidOpenMsg(v, id), false, JSON.stringify(v));
});
t('mermaid 크게 보기 모달: 제자리 펼침 없음, 모달 프레임 격리, fit 처리, 그림 클릭 열기: 소스 점검', () => {
  const rdir = path.join(APP_DIR, 'renderer');
  const rd = srcText('renderer/renderer.js'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
  const css = fs.readFileSync(path.join(rdir, 'style.css'), 'utf8'); const fh = fs.readFileSync(path.join(rdir, 'mermaid-frame.html'), 'utf8'); const ih = fs.readFileSync(path.join(rdir, 'index.html'), 'utf8');
  // 제자리 펼침이 없어졌다
  assert.ok(!/\.read-mm\.big/.test(css) && !/\.read-mm\.big/.test(rd) && !/_mmFit/.test(rd) && !/classList\.toggle\('big'/.test(rd) && !/MM_BIG|mm-big/.test(rd));
  const rm = rd.slice(rd.indexOf('function readMermaid('), rd.indexOf('function readCode('));
  assert.ok(!/\bbig\b/.test(rm.replace(/read\.mm\.big/g, '')) && !/marginLeft/.test(rm) && !/aria-pressed', 'false'\);\s*acts/.test(rm));
  assert.ok(!/bigB\.setAttribute\('aria-pressed'/.test(rm), '크게 보기 단추는 일반 단추');
  // 모달: 같은 모달 방식, 격리 프레임, allow-same-origin 없음
  const mo = rd.slice(rd.indexOf('function mmOpenModal('), rd.indexOf('function mmCopyBtn('));
  assert.ok(mo.length > 200 && /openModal\(bd, cl,/.test(mo) && /role', 'dialog'/.test(mo) && /aria-modal', 'true'/.test(mo) && /aria-label', T\('read\.mm\.modal\.aria'\)/.test(mo));
  assert.ok(/sandbox', 'allow-scripts'\)/.test(mo) && !/allow-same-origin/.test(mo) && /maru-mm:\/\/frame\/index\.html/.test(mo) && /fit: true/.test(mo) && /MERMAID_TIMEOUT_MS/.test(mo));
  assert.ok(/if \(mmModal \|\| typeof text/.test(mo), '이미 열려 있으면 무시');
  assert.ok(/mmMap\.delete\(id\); frame\.remove\(\); bd\.replaceChildren\(\)/.test(mo) && /closeModal\(bd\)/.test(mo), '닫으면 프레임과 수신 항목을 없앤다');
  assert.ok(/m\.prev = opener/.test(mo), '닫으면 크게 보기 단추로 돌아간다');
  assert.ok(/function readMmDropAll\(\) \{ if \(mmModal\) mmModal\.close\(\);/.test(rd), '작업 공간을 바꾸거나 읽기 화면을 닫으면 모달도 닫는다');
  assert.ok(!/function readMmPrune\(\)[^\n]*mmModal/.test(rd) && !/readRender[^\n]*mmModal\.close/.test(rd), '다시 그려도 모달은 닫지 않는다');
  assert.ok(/id="dlg-mm"/.test(ih) && /\.dialog\.mm-modal\{[^}]*width:92vw;height:88vh/.test(css) && /\.dialog\.mm-modal\{[^}]*border:1px solid var\(--line2\)/.test(css));
  // 메시지 수신: 프레임이 맞고 모양이 맞을 때만, 모달 프레임은 열 수 없다
  assert.ok(/Lib\.mermaidOpenMsg\(d, e\.id\)\) \{ if \(!e\.modal/.test(rd) && /ev\.source !== e\.frame\.contentWindow/.test(rd));
  // 프레임 스크립트: fit 은 불리언 true 일 때만, 4배 상한, 0.5 미만이면 가로 맞춤, 크기가 바뀌면 다시 맞춤, 그림 클릭은 모달 프레임에서 보내지 않는다
  assert.ok(/fit = d\.fit === true/.test(fj) && /FIT_MAX = 4/.test(fj) && /FIT_MIN = 0\.5/.test(fj) && /s < FIT_MIN\) s = sw/.test(fj) && /Math\.min\(s, FIT_MAX\)/.test(fj));
  assert.ok(/if \(fit\) fitSize\(sv\); else capSize\(sv\)/.test(fj) && /if \(fit\) \{ var s2 = out\.querySelector\('svg'\); if \(s2 && !busy\) fitSize\(s2\)/.test(fj));
  assert.ok(/if \(!fit && curId !== null[^\n]*closest\('#out'\)/.test(fj) && /\{ id: curId, open: true \}/.test(fj));
  assert.ok(/#out svg\{[^}]*cursor:zoom-in/.test(fh) && /html\.fit #out svg\{cursor:default\}/.test(fh));
});
t('mermaidBoxKey: 세션·답변·순서·코드가 같을 때만 같은 열쇠', () => {
  const k = (s, a, i, c) => L.mermaidBoxKey(s, a, i, c);
  const base = k('w1', '100', 0, 'flowchart TD\n A-->B');
  assert.ok(base && base === k('w1', '100', 0, 'flowchart TD\n A-->B'));
  for (const o of [k('w2', '100', 0, 'flowchart TD\n A-->B'), k('w1', '101', 0, 'flowchart TD\n A-->B'), k('w1', '100', 1, 'flowchart TD\n A-->B'), k('w1', '100', 0, 'flowchart TD\n A-->C')]) assert.notStrictEqual(o, base);
  for (const bad of [['', '1', 0, 'x'], ['w', '', 0, 'x'], ['w', '1', -1, 'x'], ['w', '1', 1.5, 'x'], ['w', '1', 0, null], [null, '1', 0, 'x']]) assert.strictEqual(k(...bad), '', JSON.stringify(bad));
  assert.notStrictEqual(L.mermaidCodeHash('ab'), L.mermaidCodeHash('ba'));
  assert.ok(/^[0-9a-z]+\.[0-9a-z]+$/.test(L.mermaidCodeHash('x')));
});
t('mermaid 재사용·테두리·표지·링크 차단·크기 상한: 소스 점검', () => {
  const rdir = path.join(APP_DIR, 'renderer');
  const rd = srcText('renderer/renderer.js'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
  const css = fs.readFileSync(path.join(rdir, 'style.css'), 'utf8'); const main = srcText('main.js');
  // 1: 열쇠로 기억하고 같은 열쇠면 지난 상자를 쓴다. 다시 그린 끝에서 쓰지 않은 것을 치운다. 읽기 화면을 비울 때 모두 버린다
  assert.ok(/Lib\.mermaidBoxKey\(ctx\.sess, ctx\.ans, ctx\.mmDrawn \|\| 0/.test(rd) && /mmBoxes\.get\(key\)/.test(rd) && /old\.entry\.reattach\(\)/.test(rd) && /return old\.w/.test(rd));
  assert.ok(/for \(const n of frag\) \{ if \(n === cur\) cur = cur\.nextSibling; else readList\.insertBefore\(n, cur\); \}/.test(rd) && /readMmPrune\(\);/.test(rd) && !/readList\.replaceChildren\(frag\)/.test(rd));
  assert.ok(/readMmDropAll\(\); readList\.replaceChildren\(\)/.test(rd), 'readReset 이 기억을 버린다');
  assert.ok(/mmKeep\.get\(ik\)/.test(rd) && /kept\.node\.parentNode === readList/.test(rd), '그림이 든 지난 답변 항목은 그대로 둔다');
  assert.ok(/reattach: \(\) =>/.test(rd) && /entry\.sent = false/.test(rd) && /MERMAID_TIMEOUT_MS/.test(rd.slice(rd.indexOf('reattach: () =>'), rd.lastIndexOf('mmMap.set(id, entry)'))), '다시 실린 프레임에 코드를 다시 보내고 5초 한도를 다시 건다');
  // 2: 테두리와 표지(메인 문서의 요소, sticky, :root 변수만)
  assert.ok(/\.read-mm\{[^}]*border:1px solid var\(--line2\)/.test(css));
  assert.ok(/\.read-mm-srcw\{[^}]*position:sticky/.test(css) && /\.read-mm-src\{[^}]*var\(--/.test(css) && !/\.read-mm-src\{[^}]*#[0-9a-fA-F]{3}/.test(css));
  assert.ok(/'read-mm-src', T\('read\.mm\.src'\)/.test(rd));
  assert.ok(I.STR.ko['read.mm.src'] === 'mermaid 그림' && I.STR.en['read.mm.src']);
  // 3: 프레임 안 링크 속성을 지우고 클릭을 막는다. main 은 하위 프레임 이동을 전용 주소만 허용한다
  assert.ok(/removeAttribute\('href'\)/.test(fj) && /removeAttribute\('xlink:href'\)/.test(fj) && /removeAttribute\('target'\)/.test(fj) && /stripLinks\(\);/.test(fj));
  assert.ok(/addEventListener\('click', function \(ev\)[\s\S]*closest\('a'\)\) ev\.preventDefault\(\);[\s\S]*\}, true\)/.test(fj), 'capture 단계 click 수신기');
  assert.ok(/'will-frame-navigate', \(e\) => \{ if \(e\.isMainFrame\) return; if \(e\.url !== 'maru-mm:\/\/frame\/index\.html' && e\.url !== 'maru-mm:\/\/pdf\/index\.html' && e\.url !== 'about:srcdoc' && !\(L\.widgetFrameKey\(e\.url\) \|\| \{\}\)\.id\) e\.preventDefault\(\); else if \(L\.widgetFrameKey\(e\.url\) && e\.frame && L\.widgetFrameKey\(String\(e\.frame\.url \|\| ''\)\)\) e\.preventDefault\(\); \}/.test(main), '하위 프레임은 mermaid 전용 주소·미리보기 srcdoc·사용자 위젯 주소만(위젯 프레임이 다른 위젯 주소로 옮겨 가지 못한다)');
  assert.ok(/'will-navigate', \(e\) => e\.preventDefault\(\)/.test(main), '최상위 이동 처리는 그대로');
  // 5: 원래 크기보다 커지지 않는다
  assert.ok(/flowchart: \{ htmlLabels: false, useMaxWidth: false \}/.test(fj) && /sequence: \{ useMaxWidth: false \}/.test(fj) && /capSize\(sv\)/.test(fj) && /svg\.style\.maxWidth = '100%'/.test(fj));
  // 6: 개발 스모크에서만 프레임 프로세스를 찍는다
  const pl = main.slice(main.indexOf('function mermaidFramePidLine()'), main.indexOf('function checkSmoke()'));
  assert.ok(/app\.isPackaged \|\| process\.env\.MARU_APP_SMOKE !== '1' \|\| TEST_UI !== 'readmermaid'/.test(pl) && /framesInSubtree/.test(pl) && /MERMAID FRAME pid same=/.test(pl));
});
t('git 브랜치 표시: HEAD·gitdir 해석, 이름 검사, 캐시 판정', () => {
  assert.deepStrictEqual(L.gitHeadParse('ref: refs/heads/main\n'), { kind: 'branch', name: 'main' });
  assert.deepStrictEqual(L.gitHeadParse('ref: refs/heads/feature/a-b\r\n'), { kind: 'branch', name: 'feature/a-b' });
  assert.deepStrictEqual(L.gitHeadParse('0123456789abcdef0123456789abcdef01234567\n'), { kind: 'detached', name: '0123456' });
  assert.deepStrictEqual(L.gitHeadParse('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'), { kind: 'detached', name: '0123456' });
  for (const bad of ['', 'ref: refs/tags/v1', 'ref: refs/heads/', 'abc123', '0123456789ABCDEF0123456789ABCDEF01234567', 'ref: refs/heads/a\u0007b', 'ref: refs/heads/' + 'x'.repeat(201), 'x'.repeat(5000), null, 5]) assert.strictEqual(L.gitHeadParse(bad), null, String(bad).slice(0, 20));
  assert.strictEqual(L.gitHeadParse('ref: refs/heads/' + 'x'.repeat(200)).name.length, 200);
  assert.strictEqual(L.gitDirPointer('gitdir: /a/b/.git/worktrees/w\n'), '/a/b/.git/worktrees/w');
  assert.strictEqual(L.gitDirPointer('gitdir: ../x/.git/worktrees/w'), '../x/.git/worktrees/w');
  for (const bad of ['', 'gitdir:', 'dir: /a', 'gitdir: /a\u0000b', 'x'.repeat(5000), null]) assert.strictEqual(L.gitDirPointer(bad), null);
  assert.deepStrictEqual(L.gitRefLabel({ kind: 'branch', name: 'main' }, ''), { branch: 'main', worktree: '', detached: false });
  assert.deepStrictEqual(L.gitRefLabel({ kind: 'branch', name: 'main' }, 'wt1'), { branch: 'main', worktree: 'wt1', detached: false });
  assert.deepStrictEqual(L.gitRefLabel({ kind: 'detached', name: '0123456' }, 'wt1'), { branch: '0123456', worktree: 'wt1', detached: true });
  assert.strictEqual(L.gitRefLabel({ kind: 'branch', name: 'main' }, 'a\nb').worktree, '');
  assert.strictEqual(L.gitRefLabel(null, ''), null);
  assert.strictEqual(L.gitRefLabel({ kind: 'other', name: 'x' }, ''), null);
  assert.strictEqual(L.gitViewText({ branch: 'main', worktree: '', detached: false }), 'main');
  assert.strictEqual(L.gitViewText({ branch: 'main', worktree: 'wt1', detached: false }), 'main · wt1');
  assert.strictEqual(L.gitViewText({ branch: '', worktree: '' }), '');
  assert.strictEqual(L.gitViewText(null), '');
  assert.strictEqual(L.gitView({ branch: 'x', worktree: 5, detached: 'yes' }).detached, false);
  assert.strictEqual(L.GIT_UP_MAX, 12);
  assert.strictEqual(L.gitCacheStale(null, '/a', 1000), true);
  assert.strictEqual(L.gitCacheStale({ dir: '/a', at: 1000 }, '/a', 5999), false);
  assert.strictEqual(L.gitCacheStale({ dir: '/a', at: 1000 }, '/a', 6000), true);
  assert.strictEqual(L.gitCacheStale({ dir: '/a', at: 1000 }, '/b', 1001), true);
  assert.strictEqual(L.gitCacheStale({ dir: '/a', at: 1000 }, '/a', 900), true);
});
t('git 브랜치 읽기: 임시 폴더의 일반 저장소·워크트리·분리된 HEAD(git 명령 없음)', () => {
  const os = require('os'); const fsx = require('fs'); const pth = require('path');
  const base = fsx.mkdtempSync(pth.join(os.tmpdir(), 'maru-git-'));
  try {
    const repo = pth.join(base, 'repo'); fsx.mkdirSync(pth.join(repo, '.git', 'worktrees', 'wt'), { recursive: true }); fsx.mkdirSync(pth.join(repo, 'a', 'b'), { recursive: true });
    fsx.writeFileSync(pth.join(repo, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    fsx.writeFileSync(pth.join(repo, '.git', 'worktrees', 'wt', 'HEAD'), '0123456789abcdef0123456789abcdef01234567\n');
    const wt = pth.join(base, 'wt-dir'); fsx.mkdirSync(wt);
    fsx.writeFileSync(pth.join(wt, '.git'), 'gitdir: ' + pth.join(repo, '.git', 'worktrees', 'wt') + '\n');
    const mainSrc = srcText('main.js');
    const fn = mainSrc.slice(mainSrc.indexOf('function gitReadHead('), mainSrc.indexOf('function gitOf('));
    const run = new Function('L', 'fs', 'path', 'readRegular', fn + '; return gitReadHead;')(L, fsx, pth, (f, m, e) => L.readRegular(f, m, e));
    assert.deepStrictEqual(run(pth.join(repo, 'a', 'b')), { branch: 'dev', worktree: '', detached: false });
    assert.deepStrictEqual(run(wt), { branch: '0123456', worktree: 'wt-dir', detached: true });
    assert.strictEqual(run(base), null);
    assert.strictEqual(run('relative/path'), null);
    assert.ok(!/execFile|spawn|exec\(/.test(fn), 'git 명령을 실행하지 않는다');
  } finally { fsx.rmSync(base, { recursive: true, force: true }); }
});
t('압축 중 맡아 둔 글: compHoldAdd·compHoldRestore·compHoldVerdict', () => {
  assert.deepStrictEqual(L.compHoldAdd('', '  첫 글  '), { ok: true, text: '첫 글' });
  assert.deepStrictEqual(L.compHoldAdd('첫 글', '둘째 글'), { ok: true, text: '첫 글\n\n둘째 글' });
  assert.deepStrictEqual(L.compHoldAdd(undefined, 'a'), { ok: true, text: 'a' });
  assert.deepStrictEqual(L.compHoldAdd('', '   '), { ok: false, reason: 'empty' });
  assert.deepStrictEqual(L.compHoldAdd('', null), { ok: false, reason: 'invalid' });
  assert.deepStrictEqual(L.compHoldAdd('', '/compact'), { ok: false, reason: 'slash' });
  assert.deepStrictEqual(L.compHoldAdd('앞 글', '  /clear'), { ok: false, reason: 'slash' });
  assert.strictEqual(L.compHoldAdd('', '글 /중간').ok, true);
  assert.strictEqual(L.compHoldAdd('', 'x'.repeat(200000)).ok, true); // 길이 상한 없음
  assert.deepStrictEqual(L.compHoldAdd('x'.repeat(200000), 'yy'), { ok: true, text: 'x'.repeat(200000) + '\n\nyy' });
  assert.strictEqual(L.compHoldRestore('맡김', ''), '맡김');
  assert.strictEqual(L.compHoldRestore('맡김', '  \n'), '맡김');
  assert.strictEqual(L.compHoldRestore('맡김', '쓰던 글'), '맡김\n쓰던 글');
  const ok = { comp: false, sinceEndMs: 2000, active: true, readOn: true, visible: true, modal: false, sending: false, ask: false, ended: false, lock: '' };
  assert.strictEqual(L.compHoldVerdict(ok), 'send');
  assert.strictEqual(L.compHoldVerdict({ ...ok, sinceEndMs: L.COMP_HOLD_SETTLE_MS }), 'send');
  assert.strictEqual(L.compHoldVerdict({ ...ok, sinceEndMs: L.COMP_HOLD_SETTLE_MS - 1 }), 'wait');
  assert.strictEqual(L.compHoldVerdict({ ...ok, sinceEndMs: null }), 'wait');
  assert.strictEqual(L.compHoldVerdict({ ...ok, comp: true }), 'wait');
  assert.strictEqual(L.compHoldVerdict({ ...ok, comp: true, sinceEndMs: 999999 }), 'wait');
  assert.strictEqual(L.compHoldVerdict({ ...ok, comp: undefined }), 'wait');
  for (const k of [{ active: false }, { readOn: false }, { visible: false }, { modal: true }, { sending: true }, { ask: true }, { ended: true }, { lock: 'busy' }, { lock: 'wait' }, { lock: undefined }, { modal: undefined }]) {
    assert.strictEqual(L.compHoldVerdict({ ...ok, ...k }), 'wait', JSON.stringify(k));
    assert.strictEqual(L.compHoldVerdict({ ...ok, ...k, sinceEndMs: L.COMP_HOLD_GIVEUP_MS }), 'wait', 'exactly 60s');
    assert.strictEqual(L.compHoldVerdict({ ...ok, ...k, sinceEndMs: L.COMP_HOLD_GIVEUP_MS + 1 }), 'giveup', JSON.stringify(k));
    assert.strictEqual(L.compHoldVerdict({ ...ok, ...k, sinceEndMs: null }), 'wait');
  }
  assert.strictEqual(L.compHoldVerdict(null), 'wait');
  assert.strictEqual(L.COMP_HOLD_GIVEUP_MS, 60000);
});
t('압축 중 맡아 둔 글: 렌더러·main 연결(원문 검사)', () => {
  const fsx = require('fs'); const pth = require('path');
  const rs = srcText('renderer/renderer.js'); const ms = srcText('main.js');
  const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i + a.length); assert.ok(j > i, b); return s.slice(i, j); };
  const sendNow = cut(rs, 'async function readSendNow(', 'let readComposing');
  assert.ok(sendNow.indexOf('readHoldMode()') > 0 && sendNow.indexOf('readHoldMode()') < sendNow.indexOf('window.maru.readSend('), '맡아 두기 판정이 readSend 보다 앞선다');
  assert.ok(/if \(readHoldMode\(\) \|\| \(readHolds\.has\(readCurId\) && readCurId === activeId && !readSending\)\) \{ readHoldAdd\(\); return; \}/.test(sendNow));
  const add = cut(rs, 'function readHoldAdd()', 'function readHoldRestore(');
  assert.ok(!/window\.maru\./.test(add) && !/readSend/.test(add), '맡아 둘 때는 어떤 IPC 도 부르지 않는다');
  const mode = cut(rs, 'function readHoldWhy()', 'function renderReadHolds()');
  assert.ok(/readSessSrc\(\) === 'precompact'\) return lock === 'busy' \? 'comp' : ''/.test(mode) && /readUx\(\) === 'waiting'\) return ''/.test(mode) && rs.includes("const READ_READY_HOLD = ['settling', 'notclaude', 'starting', 'first', 'first-touched', 'failed'];") && /READ_READY_HOLD\.includes\(lock\) \? 'ready' : ''/.test(mode));
  const lock = cut(rs, 'function readLock()', 'function readBusySend()');
  assert.ok(/if \(readSessSrc\(\) === 'precompact'\) return 'busy';/.test(lock) && /if \(ux === 'waiting'\) return 'wait';/.test(lock), 'readLock 은 그대로');
  assert.strictEqual((rs.match(/readHoldSend\(/g) || []).length, 2, '정의 하나와 호출 하나');
  const tick = cut(rs, 'function readHoldTick()', 'async function readFillDrop(');
  assert.ok(/Lib\.compHoldVerdict\(\{/.test(tick) && /if \(v === 'send'\) readHoldSend\(id\); else if \(v === 'giveup'\) readHoldRestore\(id, 'holdgiveup'\)/.test(tick));
  const send = cut(rs, 'async function readHoldSend(', 'function readHoldTick()');
  assert.ok((send.match(/window\.maru\.readSend\(id, h\.text\)/g) || []).length === 1 && /readHoldRestore\(id,/.test(send) && !/readHoldSend\(/.test(send.slice(send.indexOf('{') + 1)), '한 번 보내고 다시 시도하지 않는다');
  const pre = fsx.readFileSync(pth.join(APP_DIR, 'preload.js'), 'utf8');
  assert.ok(!/ipcMain\.(handle|on)\('read:hold/.test(ms) && !/hold/i.test(pre), '새 IPC 를 만들지 않는다');
  assert.ok(/ctx, git, model \}/.test(cut(ms, "ipcMain.handle('talk:get'", '// ---- 활동 기록 읽기')) && /renderReadGit\(res\.git\)/.test(rs));
  assert.ok(/'readasked', 'readhold', 'subnew'/.test(ms) && /FAKE_TALK = [^\n]*'readhold'/.test(ms) && /FAKE_READ_SEND = [^\n]*'readhold'/.test(ms) && /m === 'readhold'/.test(rs));
});
t('isDevAgentName: 정확히 dev-impl·dev-review·dev-scout 세 이름만 기본 팀에서 뺀다', () => {
  for (const n of ['dev-impl', 'dev-review', 'dev-scout']) assert.strictEqual(L.isDevAgentName(n), true, n);
  for (const n of ['dev-ops', 'Dev-Impl', 'dev-impl2', 'developer', 'scout', 'sq-dev-lead', 'dev', '', null, undefined, 5]) assert.strictEqual(L.isDevAgentName(n), false, String(n));
  const p = L.buildAgentParty([{ name: 'dev-impl', model: 'sonnet' }, { name: 'worker', model: 'sonnet' }, { name: 'dev-scout', model: 'haiku' }, { name: 'developer', model: 'opus' }, { name: 'dev-ops', model: 'sonnet' }]);
  assert.deepStrictEqual(p.map((a) => a.name), ['worker', 'developer', 'dev-ops']);
  // `/` 로 읽기 입력창에 커서 옮기기(readSlashFocus)
  const sf = (o) => L.readSlashFocus({ key: '/', inputShown: true, tag: 'BODY', ...o });
  assert.strictEqual(sf({}), true);
  assert.strictEqual(sf({ tag: 'BUTTON' }), true);
  for (const o of [{ key: 'a' }, { ctrl: true }, { meta: true }, { alt: true }, { composing: true }, { repeat: true }, { inputShown: false }, { inputDisabled: true }, { modal: true }, { tag: 'TEXTAREA' }, { tag: 'input' }, { tag: 'SELECT' }, { editable: true }]) assert.strictEqual(sf(o), false, JSON.stringify(o));
  assert.strictEqual(L.readSlashFocus(null), false);
  const rsrc = srcText('renderer/renderer.js');
  assert.ok(/Lib\.readSlashFocus\(\{/.test(rsrc) && /if \(!go\) return;\n\s+e\.preventDefault\(\);\n\s+readTa\.focus\(\);/.test(rsrc));
  assert.deepStrictEqual(L.buildAgentParty([{ name: 'dev-impl', model: 'sonnet' }]).map((a) => a.name), ['scout', 'worker', 'expert']); // 모두 빠지면 기본 3개
});
t('talkPreview: 답변·사용자 글·코드 블록·표·maru-surface·lost·표지·양방향 문자·80자·비밀값 모양', () => {
  const ln = (role, text, extra) => JSON.stringify({ role, at: 1800000000, text, ...extra });
  const tp = (...ls) => L.talkPreview(ls.join('\n') + '\n');
  assert.deepStrictEqual(tp(ln('user', '앞 질문'), ln('assistant', '작업을 마쳤습니다.')), { role: 'assistant', at: 1800000000, text: '작업을 마쳤습니다.' });
  assert.deepStrictEqual(tp(ln('user', '\n\n  지난주 일지를 요약해 줘\n둘째 줄')), { role: 'user', at: 1800000000, text: '지난주 일지를 요약해 줘' });
  assert.strictEqual(tp(ln('assistant', '## **요약** 입니다\n본문')).text, '요약 입니다');
  assert.strictEqual(tp(ln('assistant', '> - 1. `npm test` 를 돌렸습니다')).text, 'npm test 를 돌렸습니다');
  assert.strictEqual(tp(ln('assistant', '```js\nconst a = 1;\n```\n| a | b |\n|---|---|\n---\n결과는 이렇습니다')).text, '결과는 이렇습니다');
  assert.strictEqual(tp(ln('assistant', '```\nx\n```')), null);
  assert.strictEqual(tp(ln('assistant', '| a | b |\n|---|---|')), null);
  assert.strictEqual(tp(ln('assistant', '```maru-surface\n{"title":"가"}\n```')), null);
  assert.strictEqual(tp(ln('assistant', '', { lost: true })), null);
  assert.strictEqual(tp(ln('user', '   \n  ')), null);
  assert.strictEqual(tp(JSON.stringify({ role: 'mark', kind: 'compact', at: 1800000000 })), null);
  assert.strictEqual(tp(ln('system', '안내')), null);
  assert.strictEqual(tp('{깨진 줄'), null);
  assert.strictEqual(L.talkPreview(null), null); assert.strictEqual(L.talkPreview(''), null);
  assert.strictEqual(tp(ln('assistant', '답입니다'), JSON.stringify({ role: 'mark', kind: 'compact', at: 1800000001 })).text, '답입니다');
  const bidiCodes = [0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069, 0x200E, 0x200F, 0x2028, 0x2029, 0x07, 0x1b];
  const bidi = String.fromCharCode(...bidiCodes);
  const r = tp(ln('assistant', '가' + bidi + '나\t\t다   라'));
  assert.strictEqual(r.text, '가나 다 라');
  assert.ok(![...r.text].some((c) => bidiCodes.includes(c.charCodeAt(0)) || c.charCodeAt(0) < 32), '제어·양방향 문자 없음');
  assert.strictEqual(Array.from(tp(ln('assistant', '가'.repeat(100))).text).length, 80);
  assert.strictEqual(tp(ln('assistant', '😀'.repeat(81))).text, '😀'.repeat(80));
  assert.strictEqual(tp(ln('assistant', '가'.repeat(80))).text, '가'.repeat(80));
  assert.strictEqual(tp(ln('assistant', '키는 sk-abcdefghijklmnopqrstuv 입니다')), null);
  assert.strictEqual(tp(ln('user', 'a'.repeat(32))), null);
  assert.strictEqual(tp(ln('assistant', 'Zm9vYmFyYmF6' + 'q'.repeat(40))), null);
  assert.strictEqual(tp(ln('assistant', '짧은 영문 abc123 은 괜찮습니다')).text, '짧은 영문 abc123 은 괜찮습니다');
});
t('wsTimeLabel: 오늘 HH:MM·어제·그 전 M/D·자정 경계·틀린 값', () => {
  const sec = (y, mo, d, h, mi, s) => new Date(y, mo - 1, d, h, mi, s || 0).getTime() / 1000;
  const now = new Date(2030, 4, 15, 10, 30, 0).getTime();
  assert.deepStrictEqual(L.wsTimeLabel(sec(2030, 5, 15, 9, 5), now), { kind: 'time', text: '09:05' });
  assert.deepStrictEqual(L.wsTimeLabel(sec(2030, 5, 15, 0, 0, 0), now), { kind: 'time', text: '00:00' });
  assert.deepStrictEqual(L.wsTimeLabel(sec(2030, 5, 14, 23, 59, 59), now), { kind: 'yesterday', text: '' });
  assert.deepStrictEqual(L.wsTimeLabel(sec(2030, 5, 14, 0, 0, 0), now), { kind: 'yesterday', text: '' });
  assert.deepStrictEqual(L.wsTimeLabel(sec(2030, 5, 13, 23, 59, 59), now), { kind: 'date', text: '5/13' });
  assert.deepStrictEqual(L.wsTimeLabel(sec(2029, 12, 3, 8, 0), now), { kind: 'date', text: '12/3' });
  const justAfter = new Date(2030, 4, 15, 0, 0, 1).getTime();
  assert.strictEqual(L.wsTimeLabel(sec(2030, 5, 14, 23, 59, 59), justAfter).kind, 'yesterday');
  assert.strictEqual(L.wsTimeLabel(sec(2030, 5, 15, 0, 0, 0), justAfter).kind, 'time');
  assert.strictEqual(L.wsTimeLabel(sec(2030, 5, 15, 23, 0), now).kind, 'time');
  for (const bad of [0, -1, NaN, Infinity, '1', null, undefined]) assert.strictEqual(L.wsTimeLabel(bad, now), null, String(bad));
  assert.strictEqual(L.wsTimeLabel(1, NaN), null);
});
t('코드 서명 신원: 환경 변수가 없으면 임시 서명, 있으면 그 이름, 꼴이 틀리면 던진다(signIdentity)', () => {
  const S = require('../tools/sign-identity');
  for (const v of [undefined, null, '', '   ', '-']) assert.strictEqual(S.signIdentity(v), '-', String(v));
  assert.strictEqual(S.signIdentity(' Maru Local Signing '), 'Maru Local Signing');
  assert.strictEqual(S.isAdhoc(S.signIdentity('')), true); assert.strictEqual(S.isAdhoc(S.signIdentity('X')), false);
  for (const bad of ['--deep', '-x', 'a\nb', 'a\u0000b', 'x'.repeat(201), 5, {}]) assert.throws(() => S.signIdentity(bad), /MARU_SIGN_IDENTITY/, String(bad));
  assert.strictEqual(S.HELPER_ID, 'com.maru.app.maru-cal');
});
t('코드 서명 신원: 빌드 훅·도우미 빌드·검증 관문이 같은 신원과 같은 도우미 식별자를 쓴다(원문 검사)', () => {
  const rd = (f) => fs.readFileSync(path.join(APP_DIR, f), 'utf8');
  const ap = rd('tools/after-pack.js'); const bn = rd('scripts/build-native.sh'); const vb = rd('tools/verify-bundle.js'); const pkg = JSON.parse(rd('package.json'));
  assert.ok(/const id = signIdentity\(process\.env\.MARU_SIGN_IDENTITY\);/.test(ap));
  assert.ok(/\['--force', '--sign', id, '--identifier', HELPER_ID, '--timestamp=none', helper\]/.test(ap), '도우미는 고정 식별자로 서명한다');
  assert.ok(/\['--force', '--deep', '--sign', id, '--timestamp=none', bundle\]/.test(ap) && !/'--sign', '-'/.test(ap), '번들도 같은 신원으로 서명하고 임시 서명을 박아 두지 않는다');
  assert.ok(ap.indexOf("'--identifier', HELPER_ID") < ap.indexOf("'--deep', '--sign', id") && ap.indexOf("'--deep', '--sign', id") < ap.indexOf("'--verify', '--deep', '--strict'"), '도우미, 번들, 검증 순서');
  assert.ok(/codesign -s "\$\{MARU_SIGN_IDENTITY:--\}" --identifier com\.maru\.app\.maru-cal --force "\$OUT"/.test(bn));
  assert.ok(/signIdentity\(process\.env\.MARU_SIGN_IDENTITY\)/.test(vb) && /is ad-hoc signed/.test(vb) && /maru-cal identifier is not/.test(vb), '신원을 정했는데 임시 서명이면 관문이 막는다');
  assert.strictEqual(pkg.build.mac.identity, null, 'electron-builder 는 서명하지 않는다(after-pack 이 한다)');
  assert.ok(/CSC_IDENTITY_AUTO_DISCOVERY=false/.test(pkg.scripts.dist));
  for (const src of [ap, bn, vb, rd('tools/sign-identity.js')]) assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY|\.p12|security (import|add-trusted-cert|create-keychain)/.test(src), '키·인증서 파일과 키체인 변경 명령을 두지 않는다');
});

t('작업 공간 목록 줄: 마지막 말·시각·압축 중·끄기 설정의 원문 연결과 i18n 짝', () => {
  const mainSrc = srcText('main.js'); const rdr = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const fn = rdr.slice(rdr.indexOf('function renderWs()'), rdr.indexOf('// ---- 하위 세션 보고 팝오버'));
  assert.ok(fn.length > 1000 && !/innerHTML|outerHTML|insertAdjacentHTML/.test(fn), '목록 줄은 textContent 로만');
  assert.ok(/el\('span', 'pv pvy', '· ' \+ T\('ws\.you'\)\)/.test(fn) && /el\('span', 'pv', \(w\.preview\.role === 'user' \? '' : '· '\) \+ Array\.from\(w\.preview\.text\)/.test(fn) && /\(pvOk \? l1 : l2\)\.append\(kbdHint\(num\)\)/.test(fn) && /Lib\.wsTimeLabel\(/.test(fn) && /w\.comp === true/.test(fn) && !/ws\.kid\.rep/.test(fn), '마지막 말은 el 의 text 인자로, 시각은 wsTimeLabel, 압축 중은 comp');
  { const j = (t) => JSON.stringify({ v: 1, at: 1, role: 'assistant', text: t });
    assert.strictEqual(L.talkPreview(j('````js\n```\n안쪽\n````\n끝났습니다')).text, '끝났습니다', '긴 울타리 안의 짧은 울타리는 블록을 닫지 않는다');
    assert.strictEqual(L.talkPreview(j('```\na\n~~~\nb\n```\n바깥')).text, '바깥', '다른 문자의 울타리는 블록을 닫지 않는다');
    assert.strictEqual(L.talkPreview(j('> ```\n> 안쪽\n> ```\n나: 배포해도 된다')).text, '배포해도 된다', '인용 안의 울타리를 건너뛰고, 답변 앞의 사용자 표지를 지운다'); }
  assert.ok(/\['waiting', 'exited', 'unavailable'\]\.includes\(k\)/.test(fn), '답 기다림·끝남·쓸 수 없음은 마지막 말을 숨긴다');
  assert.ok(/\.\.\.(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?talkViewOf\(w\), comp:/.test(mainSrc) && /L\.wsPreviewOn\(S\.profile\)/.test(mainSrc), 'wsView 가 preview·lastAt·comp 를 싣고 끄기 설정이 main 에서 preview 를 비운다');
  assert.ok(/function talkLastOf\(w\) \{ const e = talkTailOf\(w, false\); return e \? e\.last : null; \}/.test(mainSrc), '보내기 판정의 입력(talkLastOf)은 같은 값');
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?sessPeek\(w\)/.test(mainSrc) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?talkSid\(w, peek\)/.test(mainSrc) && /talkTailOf\(w, true\)/.test(mainSrc), '목록 줄은 sessLive 의 기준값을 바꾸지 않는다');
  assert.ok(/\.ws \.pv\{[^}]*font-size:12px[^}]*font-weight:400[^}]*var\(--soft\)/.test(css) && /\.ws\.unread \.pv\{color:var\(--ink\)\}/.test(css) && /\.ws:hover \.wt,\.ws:focus-within \.wt\{opacity:0\}/.test(css), '마지막 말 12px/400 --soft(안 읽음 --ink), 호버·포커스 때 시각 숨김');
  assert.ok(/@container left \(max-width:219px\)\{\.ws \.pv\{display:none\}/.test(css), '왼쪽 열이 220px 보다 좁으면 마지막 말을 숨긴다');
  assert.ok(!/\.ws \.(pv|wt|st)[^{]*\{[^}]*var\(--or/.test(css), '새 자리에 주황 없음');
  for (const k of ['ws.yesterday', 'ws.you', 'ws.comp', 'set.wspv.name', 'set.wspv.desc', 'wspv.on', 'wspv.off']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k, k);
  assert.ok(/guard\('wspv', checkWsPreview/.test(mainSrc) && /ipcMain\.handle\('wspv:set'/.test(mainSrc) && /setWsPreview/.test(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8')));
  const base = { name: 'a', lang: 'ko', calendar: false, createdAt: '2030-01-01T00:00:00.000Z' };
  assert.strictEqual(L.wsPreviewOn(null), true); assert.strictEqual(L.wsPreviewOn(base), true); assert.strictEqual(L.wsPreviewOn({ ...base, wsPreview: false }), false);
  assert.strictEqual(L.validateProfile({ ...base, wsPreview: false }).wsPreview, false);
  assert.ok(!('wsPreview' in L.validateProfile({ ...base, wsPreview: 'no' })));
  assert.strictEqual(L.mergeProfile({ ...base, wsPreview: false }, 'b', 'en', 'x').wsPreview, false);
});

// ---- 잔일: 권한 카드 설명의 Tip 줄, 사용자가 쓰지 않은 사용자 기록 ----
t('termPerm: 설명에서 Tip 줄을 뺀다(서명도 같다)', () => {
  const a = permBash(); const b = permBash(); b.splice(4, 0, ' Tip: auto mode handles these prompts for you');
  const pa = L.termPerm({ lines: a, cursorY: 9 }); const pb = L.termPerm({ lines: b, cursorY: 10 });
  assert.strictEqual(pb.ok, true); assert.deepStrictEqual(pb.desc, pa.desc); assert.ok(!pb.desc.join('\n').includes('Tip:'));
  assert.strictEqual(L.termPermSig(pb), L.termPermSig(pa));
  const c = permBash(); c.splice(4, 0, ' Tip: auto mode handles these prompts for you — choose "switch to auto mode"', ' below');
  const pc = L.termPerm({ lines: c, cursorY: 11, cols: 80 }); assert.strictEqual(pc.ok, true); assert.deepStrictEqual(pc.desc, pa.desc); // 꺾인 둘째 줄도 뺀다
  const d = permBash(); d.splice(4, 0, ' Tip: short tip'); const pd = L.termPerm({ lines: d, cursorY: 10, cols: 80 }); assert.deepStrictEqual(pd.desc, pa.desc); // 짧은 Tip 뒤의 설명 줄은 남는다
});
t('talkUserSys·talkParse: 알림과 다른 에이전트의 글에 표지를 붙인다', () => {
  assert.strictEqual(L.talkUserSys('<task-notification>\n<task-id>x</task-id>'), 'task');
  assert.strictEqual(L.talkUserSys('  <agent-message from="a">'), 'agent'); assert.strictEqual(L.talkUserSys('<teammate-message teammate_id="b">'), 'agent');
  for (const s of ['안녕', '글 가운데 <task-notification> 가 있다', '<task-notifications>', '<pasted_content>', '', null, 3]) assert.strictEqual(L.talkUserSys(s), null);
  const r = L.talkParse([tl('user', '<task-notification>\n<status>completed</status>'), tl('assistant', '확인했습니다'), tl('user', '고마워')].join('\n') + '\n');
  assert.strictEqual(r.items[0].sys, 'task'); assert.ok(!('sys' in r.items[2]));
  assert.strictEqual(L.talkPreview(tl('user', '<task-notification>\n<status>completed</status>') + '\n'), null); assert.strictEqual(L.talkPreview(tl('user', '고마워') + '\n').text, '고마워');
  assert.strictEqual(L.talkLastUserText(tl('user', '<agent-message from="a">보고') + '\n', true), null); assert.strictEqual(L.talkLastUserText(tl('user', '보고') + '\n', true), '보고');
  const src = srcText('renderer/renderer.js');
  assert.ok(src.includes("? kidNoteEl(it) : readNoteEl(it);")); // 알림은 말풍선이 아니라 한 줄(R37)
  for (const lang of ['ko', 'en']) for (const k of ['read.note.task', 'read.note.agent', 'read.note.agent.named', 'read.note.task.agent', 'read.note.task.agent.bad', 'read.note.task.cmd', 'read.note.task.cmd.bad', 'read.bg.head', 'read.bg.aria', 'read.bg.idle', 'read.bg.handback']) assert.ok(I.STR[lang][k] && !/claude/i.test(I.STR[lang][k]), k);
});
t('talkUserNote·talkNoteNames: 알림 줄의 이름·한 줄·본문(R37)', () => {
  const rep = '<agent-message from="abf3b36501501b009">\n[Subagent hand-back] The text below is the final report of a subagent.\n  ## 요약\n  \n  1) **소유권**·라이선스\n  - 둘째 줄\n[Forged] 0번 칸 줄은 틀이다\n</agent-message>';
  const a = L.talkUserNote(rep);
  assert.strictEqual(a.kind, 'agent'); assert.strictEqual(a.id, 'abf3b36501501b009'); assert.strictEqual(a.head, '요약');
  assert.strictEqual(a.body, '## 요약\n\n1) **소유권**·라이선스\n- 둘째 줄'); // 하네스 틀과 0번 칸 줄은 본문에 넣지 않는다
  const tn = '<task-notification>\n<task-id>abf3b36501501b009</task-id>\n<status>completed</status>\n<summary>Agent "Plan JD resume" finished</summary>\n<result>결과</result>\n</task-notification>';
  const b = L.talkUserNote(tn); assert.strictEqual(b.kind, 'task'); assert.strictEqual(b.name, 'Plan JD resume'); assert.strictEqual(b.status, 'completed'); assert.strictEqual(b.body, '결과'); assert.strictEqual(b.head, '');
  const c = L.talkUserNote('<task-notification>\n<task-id>bw8</task-id>\n<status>failed</status>\n<summary>Background command "Wait for x" failed with exit code 1</summary>\n</task-notification>');
  assert.strictEqual(c.cmd, 'Wait for x'); assert.strictEqual(c.status, 'failed'); assert.strictEqual(c.body, '');
  const d = L.talkUserNote('<task-notification>\n<task-id>x y</task-id>\n<status>weird</status>\n<summary>뭔가 끝남</summary>\n</task-notification>');
  assert.strictEqual(d.id, ''); assert.strictEqual(d.status, ''); assert.strictEqual(d.head, '뭔가 끝남');
  const e = L.talkUserNote('<teammate-message teammate_id="lead" summary="둘째 회의 준비">본문</teammate-message>');
  assert.deepStrictEqual([e.kind, e.name, e.head, e.body], ['agent', 'lead', '둘째 회의 준비', '본문']);
  const f = L.talkUserNote('<agent-message from="z1">\n  ' + 'ㄱ'.repeat(300) + '\n</agent-message>'); assert.ok([...f.head].length <= L.TALK_NOTE_HEAD_MAX + 1 && f.head.endsWith('…'));
  const g = L.talkUserNote('<agent-message from="z2">\n  ' + 'x'.repeat(L.TALK_NOTE_BODY_MAX + 50) + '\n</agent-message>'); assert.ok(g.body.length <= L.TALK_NOTE_BODY_MAX + 1 && g.body.endsWith('…'));
  for (const s of ['안녕', '', null, 3]) assert.strictEqual(L.talkUserNote(s), null);
  const r = L.talkParse([tl('user', rep), tl('user', tn), tl('assistant', '확인')].join('\n') + '\n');
  assert.strictEqual(L.talkNoteNames(r.items).get('abf3b36501501b009'), 'Plan JD resume'); // 보고가 먼저 와도 뒤의 끝남 알림에서 이름을 찾는다
  assert.strictEqual(L.talkNoteNames(null).size, 0);
  assert.deepStrictEqual([...L.talkNoteReportIds(r.items)], ['abf3b36501501b009']); // 보고가 온 id: 같은 id 의 끝남 알림 줄은 그리지 않는다
  assert.strictEqual(L.talkNoteReportIds(L.talkParse(tl('user', '<teammate-message teammate_id="lead">x</teammate-message>') + '\n').items).size, 0);
});
t('작업 중 표시·에이전트 줄은 마지막 대화 바로 밑에 붙는다: 목록이 자라 입력창 위로 밀어내지 않는다(R44)', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const ren = srcText('renderer/renderer.js');
  assert.ok(/\.read-list\{flex:none;/.test(css), '.read-list 는 flex:none'); // flex-grow 가 있으면 빈 공간이 목록 안에 생겨 뒤의 표시가 맨 아래로 밀린다
  assert.ok(ren.includes('readList.after(readActEl)') && ren.includes('readActEl.after(readBgEl)'), '활동 상자·에이전트 줄은 목록 바로 뒤');
});
t('actParse·actAgents: 서브에이전트 칸(ag·st·sa)과 작업 중인 에이전트 줄(R44)', () => {
  const rec = (o) => JSON.stringify(Object.assign({ v: 1 }, o));
  const lines = [
    rec({ at: 100, k: 'pre', id: 'c1', tool: 'Agent', sum: '첫째 보고서', st: 'general-purpose' }), rec({ at: 100.1, k: 'post', id: 'c1', tool: 'Agent', sa: 'ag1' }),
    rec({ at: 101, k: 'pre', id: 'c2', tool: 'Agent', sum: '둘째 찾기', st: 'Explore' }),
    rec({ at: 102, k: 'pre', id: 'c3', tool: 'Agent', sum: '셋째 비교' }),
    rec({ at: 110, k: 'pre', id: 's1', tool: 'Read', sum: 'a.md', ag: 'ag1' }), rec({ at: 111, k: 'post', id: 's1', tool: 'Read', ag: 'ag1' }),
    rec({ at: 120, k: 'pre', id: 's2', tool: 'Write', sum: 'b.md', ag: 'ag1' }),
    rec({ at: 121, k: 'pre', id: 's3', tool: 'Grep', sum: 'x', ag: 'bad id!' }),
  ];
  const items = L.actParse(lines.join('\n')).items;
  assert.strictEqual(items.find((i) => i.id === 'c1').sa, 'ag1'); assert.strictEqual(items.find((i) => i.id === 'c1').st, 'general-purpose');
  assert.strictEqual(items.find((i) => i.id === 's1').ag, 'ag1'); assert.ok(!('ag' in items.find((i) => i.id === 's3'))); // 형식이 틀린 칸은 버린다
  const subs = [{ id: 'ag3', type: 'general-purpose', at: 102500 }, { id: 'ag1', type: 'general-purpose', at: 100500 }, { id: 'ag2', type: 'Explore', at: 101200 }, { id: 'bad id', type: 'x', at: 1 }];
  const out = L.actAgents(subs, items);
  assert.deepStrictEqual(out.map((a) => [a.id, a.desc]), [['ag1', '첫째 보고서'], ['ag2', '둘째 찾기'], ['ag3', '셋째 비교']]); // sa 로 짝, 종류·시각으로 짝, 종류 없는 호출은 general-purpose
  assert.deepStrictEqual([out[0].kind, out[0].sum, out[0].n, out[0].last], ['edit', 'b.md', 2, 120000]);
  assert.deepStrictEqual([out[1].kind, out[1].n, out[1].last], ['', 0, 101200]);
  assert.strictEqual(L.actAgents([{ id: 'q', type: 'Explore', at: 500000 }], items)[0].desc, ''); // 너무 먼 호출은 짝짓지 않는다
  assert.strictEqual(L.actAgents(Array.from({ length: 20 }, (_, i) => ({ id: 'a' + i, type: 't', at: i })), []).length, L.ACT_AGENTS_MAX);
  assert.deepStrictEqual(L.actAgents(null, null), []);
  assert.deepStrictEqual(L.actMcpName('mcp__claude_ai_Notion__notion-update-page'), { server: 'Notion', action: 'update page' });
  assert.deepStrictEqual(L.actMcpName('mcp__claude-in-chrome__navigate'), { server: 'claude in chrome', action: 'navigate' });
  assert.deepStrictEqual(L.actMcpName('mcp__Claude_Docs__batch'), { server: 'Claude Docs', action: 'batch' });
  for (const x of ['Read', 'mcp__', 'mcp__a', 'mcp____b', null, 3]) assert.strictEqual(L.actMcpName(x), null);
  const main = L.actParse(lines.join('\n'), { main: true }); assert.ok(main.items.every((i) => !i.ag) && main.items.length === 4); // 메인 목록용: 서브에이전트 호출은 자르기 전에 뺀다
  const many = Array.from({ length: L.ACT_ITEMS_MAX + 30 }, (_, i) => rec({ at: 200 + i, k: 'pre', id: 'x' + i, tool: 'Read', sum: 's', ag: 'ag1' })).concat([rec({ at: 900, k: 'pre', id: 'm1', tool: 'Read', sum: 'main' })]);
  const mr = L.actParse([rec({ at: 150, k: 'pre', id: 'm0', tool: 'Read', sum: 'first' }), ...many].join('\n'), { main: true });
  assert.deepStrictEqual([mr.items.map((i) => i.id), mr.more], [['m0', 'm1'], 0]); // 서브에이전트 호출이 메인 호출의 자리를 먹지 않는다
  assert.ok(srcText('main.js').includes('L.actParse(text, { main: true })'));
});
t('lib 조각: lib.js 의 require 순서, index.html 의 script 순서, LIB_PARTS, lib 폴더의 파일, 번들 목록이 서로 맞다', () => {
  const onDisk = fs.readdirSync(path.join(APP_DIR, 'lib')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  assert.deepStrictEqual([...LIB_PARTS].sort(), onDisk, 'LIB_PARTS 가 lib 폴더의 파일과 같다');
  const entry = fs.readFileSync(path.join(APP_DIR, 'lib.js'), 'utf8');
  assert.deepStrictEqual([...entry.matchAll(/require\('\.\/lib\/([^']+)'\)/g)].map((m) => m[1]), LIB_PARTS, 'lib.js 가 조각을 LIB_PARTS 순서로 읽는다');
  const h = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.deepStrictEqual([...h.matchAll(/<script src="\.\.\/(lib[^"]*)"><\/script>/g)].map((m) => m[1]), [...LIB_PARTS.map((n) => 'lib/' + n + '.js'), 'lib.js'], 'index.html 이 조각을 같은 순서로 읽고 lib.js 를 마지막에 읽는다');
  assert.ok(require('../package.json').build.files.includes('lib/**'), '번들 목록에 lib 폴더가 있다');
});
t('main 조각: main.js 와 main/*.js 의 상대 경로 require 가 모두 실제 파일을 가리킨다(try 로 감싼 require 포함)', () => {
  const missing = [];
  for (const f of ['main.js', ...MAIN_PARTS.map((n) => 'main/' + n + '.js')]) {
    const dir = path.dirname(path.join(APP_DIR, f));
    for (const m of fs.readFileSync(path.join(APP_DIR, f), 'utf8').matchAll(/require\('(\.{1,2}\/[^']+)'\)/g)) {
      try { require.resolve(path.join(dir, m[1])); } catch { missing.push(f + ' -> ' + m[1]); }
    }
  }
  assert.deepStrictEqual(missing, [], '찾지 못한 require');
});
t('main 조각: main.js 의 require 순서, MAIN_PARTS, main 폴더의 파일, 번들 목록이 서로 맞고, 다른 조각의 이름은 모두 내보낸 것이다', () => {
  const onDisk = fs.readdirSync(path.join(APP_DIR, 'main')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  assert.deepStrictEqual([...MAIN_PARTS].sort(), onDisk, 'MAIN_PARTS 가 main 폴더의 파일과 같다');
  const entry = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
  assert.deepStrictEqual([...entry.matchAll(/require\('\.\/main\/([^']+)'\)/g)].map((m) => m[1]), MAIN_PARTS, 'main.js 가 조각을 MAIN_PARTS 순서로 읽는다');
  const files = require('../package.json').build.files;
  assert.ok(files.includes('main/**') && files.includes('main.js'), '번들 목록에 main.js 와 main 폴더가 있다');
  const NSF = { ST: 'state', ASK: 'ask', WS: 'workspaces', TUI: 'session-tui', SYS: 'system', OPEN: 'open-past', READ: 'read-send', FILES: 'files', KIDS: 'children', INBOX: 'inbox-setup' };
  const exported = {};
  for (const n of MAIN_PARTS) {
    const t0 = fs.readFileSync(path.join(APP_DIR, 'main', n + '.js'), 'utf8');
    assert.ok(t0.startsWith("'use strict';\n// @" + 'MX:NOTE ') && new RegExp('\\n// @' + 'MX:SPEC docs/specs/[a-z-]+\\.md\\n').test(t0.slice(0, 600)), n + ' 머리에 NOTE·SPEC');
    exported[n] = new Set([...t0.matchAll(/Object\.assign\(module\.exports, \{([^}]*)\}\)/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()).filter(Boolean)));
    const head = t0.indexOf('Object.assign(module.exports');
    const firstNs = t0.search(/^const (ST|ASK|WS|TUI|SYS|OPEN|READ|KIDS|INBOX) = require\(/m);
    if (n !== 'state' && head >= 0 && firstNs >= 0) assert.ok(head < firstNs, n + ': 자기 함수를 먼저 내보내고 그 뒤에 다른 조각을 읽는다');
  }
  for (const f of ['main.js', ...MAIN_PARTS.map((n) => 'main/' + n + '.js')]) {
    const t0 = fs.readFileSync(path.join(APP_DIR, f), 'utf8');
    for (const m of t0.matchAll(/(?<![\w$.])(ST|ASK|WS|TUI|SYS|OPEN|READ|FILES|KIDS|INBOX)\.([A-Za-z_$][\w$]*)/g)) assert.ok(exported[NSF[m[1]]].has(m[2]), f + ': ' + m[0] + ' 는 ' + NSF[m[1]] + ' 조각이 내보내지 않는다');
    assert.ok(!/^const \{[^}]*\} = (ASK|WS|TUI|SYS|OPEN|READ|KIDS|INBOX);/m.test(t0), f + ': 다른 조각의 이름을 최상위에서 구조 분해하지 않는다(state 의 상수만 한다)');
  }
});
t('renderer 조각: index.html 의 script 순서, RENDERER_PARTS, renderer 폴더의 파일, 번들 목록이 서로 맞다', () => {
  const onDisk = fs.readdirSync(path.join(APP_DIR, 'renderer')).filter((f) => /^renderer(-[a-z]+)?\.js$/.test(f)).map((f) => 'renderer/' + f).sort();
  assert.deepStrictEqual([...RENDERER_PARTS].sort(), onDisk, 'RENDERER_PARTS 가 renderer 폴더의 renderer*.js 와 같다');
  const h = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.deepStrictEqual([...h.matchAll(/<script src="(renderer[^"/]*\.js)"><\/script>/g)].map((m) => 'renderer/' + m[1]), RENDERER_PARTS, 'index.html 이 조각을 RENDERER_PARTS 순서로 읽는다');
  assert.ok(require('../package.json').build.files.includes('renderer/**'), '번들 목록에 renderer 폴더가 있다');
});
t('readUserParts: 그림을 붙인 답글([Image #1] <reply-to>…)도 인용을 떼고 그림 표시는 남긴다(R43)', () => {
  const r = L.readUserParts('[Image #1] <reply-to>\n앞 글\n둘째 줄\n</reply-to>\n\n내 답');
  assert.strictEqual(r.reply, '앞 글\n둘째 줄');
  assert.strictEqual(r.text, '[Image #1]\n내 답');
  assert.deepStrictEqual(L.readUserImgNums(r.text), [1]);
  assert.strictEqual(L.readUserImgHide(r.text), '내 답');
  const r2 = L.readUserParts('[Image #1]\n[Image #2]\n<reply-to>\n인용\n</reply-to>\n\n답');
  assert.strictEqual(r2.reply, '인용'); assert.deepStrictEqual(L.readUserImgNums(r2.text), [1, 2]);
  assert.strictEqual(L.readUserParts('[Image #1] 그냥 글').reply, undefined);
});
