'use strict';
// @MX:NOTE Claude Code 터미널 화면 견본 회귀 시험(session-adapter R7). Claude Code 를 올린 뒤 이 시험이 깨지면 화면 모양이 바뀐 것이다.
// @MX:SPEC docs/specs/session-adapter.md
const { assert, L, t, srcText, fs, path, APP_DIR, PERM_B, PERM_D, permBash } = require('./helpers');
const CC = require('../lib/cc-screen');

const RULE = '─'.repeat(48);
const snapOf = (lines, cursorY) => ({ lines, plain: lines.slice(), cursorX: 2, cursorY, rows: lines.length, cols: 80 });
const boxSnap = (inner) => snapOf(['답변', RULE, ...inner, RULE, '  ? for shortcuts'], 2);

// 견본: 권한 상자(새 모양: 빈 줄·tab to amend 안내 / 옛 모양: 빈 줄 없음·Esc to cancel 안내)
const PERM_NEW = permBash();
const PERM_OLD = [' ⏺ Bash(date > sample.txt)', PERM_B, ' Bash command', ' Write current date to sample.txt', PERM_D, ' date > sample.txt', PERM_D, ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', ' Esc to cancel'];
// 견본: 선택 창
const MENU = ['이전 출력', RULE, ' 제목 줄', '', ' 설명 첫 줄', '', ' ❯ Apply (all models)', '   Keep 1M', '', ' Enter to confirm · Esc to close'];
// 견본: 평점 질문
const SURVEY = snapOf(['● How is Claude doing this session? (optional)', '  1: Bad    2: Fine   3: Good   0: Dismiss', '', RULE, '❯ ', RULE], 4);
// 견본: 입력줄 상자 빈 / 글 / 접힘 / 이미지
const BOX_EMPTY = boxSnap(['❯ ']);
const BOX_TEXT = boxSnap(['❯ hello']);
const BOX_FOLD = boxSnap(['❯ [Pasted text #1 +20 lines]']);
const BOX_IMG = boxSnap(['❯ [Image #1]']);
// 견본: 작업 중 표시와 대기열 표시
const BUSY = ['  ✻ Working… (esc to interrupt)', '', RULE, '❯ ', RULE, '  ? for shortcuts'];
const QUEUE = ['답변', RULE, '❯ ', RULE, '  ⎿  Queued · ctrl+x ctrl+s to send now'];

t('cc-screen: 권한 상자 옛·새 모양을 읽고 다른 판별기에는 걸리지 않는다', () => {
  const n = L.termPerm({ lines: PERM_NEW });
  assert.strictEqual(n.ok, true);
  assert.strictEqual(n.title, 'Bash command'); assert.strictEqual(n.q, 'Do you want to proceed?');
  assert.deepStrictEqual(n.opts.map((o) => o.kind), ['yes', 'broad', 'broad', 'no']);
  assert.strictEqual(n.cur, 0); assert.strictEqual(n.partial, false); assert.ok(n.foot.startsWith('Esc to cancel'));
  const o = L.termPerm({ lines: PERM_OLD });
  assert.strictEqual(o.ok, true); assert.strictEqual(o.foot, 'Esc to cancel'); assert.deepStrictEqual(o.opts.map((x) => x.kind), ['yes', 'no']);
  assert.ok(L.termPermSig(n) !== '' && L.termPermSig(n) !== L.termPermSig(o));
  assert.strictEqual(L.termPermCanPick(n, 0), true); assert.strictEqual(L.termPermKind('No, keep'), 'no');
  for (const lines of [PERM_NEW, PERM_OLD]) {
    assert.deepStrictEqual(L.termMenu({ lines }), { ok: false });
    assert.strictEqual(L.termSurvey(snapOf(lines, 0)).ok, false);
    assert.strictEqual(L.queueKeyShown(lines), false);
  }
});
t('cc-screen: 선택 창은 termMenu 만 읽는다', () => {
  const m = L.termMenu({ lines: MENU });
  assert.deepStrictEqual(m, { ok: true, head: ['제목 줄', '', '설명 첫 줄'], opts: ['Apply (all models)', 'Keep 1M'], cur: 0, foot: 'Enter to confirm · Esc to close' });
  assert.ok(L.termMenuSig(m).includes('Keep 1M'));
  assert.strictEqual(L.termPerm({ lines: MENU }).ok, false);
  assert.strictEqual(L.termSurvey(snapOf(MENU, 0)).ok, false);
});
// 폴더 신뢰 질문(Claude Code 2.1.358 실제 화면)
const trustOf = (what, pathRows, cur) => [RULE, ` Trust this ${what}?`, '', ...pathRows, '', ' Files here can run code without asking. Learn more', '', (cur ? '   ' : ' ❯ ') + 'No, exit', (cur ? ' ❯ ' : '   ') + `Yes, I trust this ${what}`, '', ' enter to confirm · esc to cancel', '', ''];
t('cc-screen: 폴더 신뢰 질문은 termTrust 만 읽는다(R19a)', () => {
  const a = L.termTrust({ lines: trustOf('folder', [' /Users/u/side/resume'], 0) });
  assert.strictEqual(a.ok, true); assert.strictEqual(a.path, '/Users/u/side/resume'); assert.strictEqual(a.cur, 0); assert.strictEqual(a.yes, 1); assert.deepStrictEqual(a.opts, ['No, exit', 'Yes, I trust this folder']);
  const b = L.termTrust({ lines: trustOf('repository', [' │ /Users/u/', ' │ 한글/폴더'], 1) });
  assert.strictEqual(b.ok, true); assert.strictEqual(b.what, 'repository'); assert.strictEqual(b.path, '/Users/u/\n한글/폴더'); assert.strictEqual(a.extra, ''); assert.strictEqual(b.cur, 1);
  assert.strictEqual(L.termMenuSig(a), L.termMenuSig(L.termTrust({ lines: trustOf('folder', [' /Users/u/side/resume'], 1) })), '방향키로 옮겨도 같은 창');
  assert.notStrictEqual(L.termMenuSig(a), L.termMenuSig(L.termTrust({ lines: trustOf('folder', [' /Users/u/other'], 0) })), '경로가 다르면 다른 창');
  assert.deepStrictEqual(L.termMenu({ lines: trustOf('folder', [' /a'], 0) }), { ok: false }); assert.strictEqual(L.termPick({ lines: trustOf('folder', [' /a'], 0) }).yes, 1); assert.strictEqual(L.termPick({ lines: MENU }).opts.length, 2);
  const bad = (f) => { const l = trustOf('folder', [' /a'], 0); f(l); assert.deepStrictEqual(L.termTrust({ lines: l }), { ok: false }); };
  bad((l) => { l[1] = ' Trust this server?'; }); bad((l) => { l[3] = ' a/b'; }); bad((l) => { l[8] = '   Yes, always'; }); bad((l) => { l[8] = ' ❯ Yes, I trust this folder'; }); bad((l) => { l[7] = '   No, exit'; }); bad((l) => { l[0] = ''; }); bad((l) => { l.push('❯ '); });
  bad((l) => { l.splice(4, 0, ' Parent is also trusted'); });
  { const l = trustOf('folder', [' /a'], 0); l.splice(5, 0, ' WARNING: pre-approves Bash(*)'); assert.ok(L.termTrust({ lines: l }).extra.includes('WARNING: pre-approves Bash(*)'), '더 적힌 경고는 숨기지 않는다'); }
  for (const lines of [MENU, PERM_NEW, PERM_OLD]) assert.deepStrictEqual(L.termTrust({ lines }), { ok: false });
  assert.deepStrictEqual(L.termTrust(null), { ok: false });
});
t('cc-screen: 평점 질문은 termSurvey 만 읽는다', () => {
  const s = L.termSurvey(SURVEY);
  assert.strictEqual(s.ok, true); assert.strictEqual(s.q, 'How is Claude doing this session? (optional)');
  assert.deepStrictEqual(s.opts.map((o) => o.key + o.label), ['1Bad', '2Fine', '3Good', '0Dismiss']);
  assert.strictEqual(L.promptBoxCheck(SURVEY).why, 'survey');
  assert.deepStrictEqual(L.termMenu(SURVEY), { ok: false });
  assert.strictEqual(L.termPerm(SURVEY).ok, false);
});
t('cc-screen: 입력줄 상자 빈·글 있는·접힘·이미지', () => {
  assert.deepStrictEqual(L.promptBoxCheck(BOX_EMPTY), { ok: true, why: 'empty' });
  assert.deepStrictEqual(L.promptBoxCheck(BOX_TEXT), { ok: false, why: 'notempty' });
  assert.deepStrictEqual(L.promptBoxCheck(BOX_TEXT, 'hello'), { ok: true, why: 'same' });
  assert.deepStrictEqual(L.promptBoxCheck(BOX_FOLD, 'a\nb\nc'), { ok: true, why: 'folded' });
  { // 끌어다 놓은 맥 파일 경로는 한글이 NFD 일 수 있고 Claude Code 는 NFC 로 그린다: 같은 글로 본다(12-17 「넣었지만 보내지 않았습니다」 버그)
    const nfc = '"/Users/u/Downloads/송재명_이력서.pdf"'; const nfd = nfc.normalize('NFD'); assert.notStrictEqual(nfc, nfd);
    assert.deepStrictEqual(L.promptBoxCheck(boxSnap(['❯ ' + nfc]), nfd), { ok: true, why: 'same' });
    assert.deepStrictEqual(L.promptBoxCheck(boxSnap(['❯ ' + nfc, '  두 번째 줄']), nfd + '\n두 번째 줄'), { ok: true, why: 'prefix' });
    assert.strictEqual(L.promptBoxCheck(boxSnap(['❯ ' + nfc]), '"/Users/u/Downloads/다른.pdf"').ok, false);
  }
  assert.deepStrictEqual(L.promptBoxImages(BOX_IMG, 1), { ok: true, why: 'images' });
  assert.strictEqual(L.promptBoxImages(BOX_EMPTY, 1).ok, false);
  assert.deepStrictEqual(L.termPeek({ lines: ['안녕', '', RULE, '❯ ', RULE] }), { lines: ['안녕'] });
  for (const s of [BOX_EMPTY, BOX_TEXT, BOX_FOLD, BOX_IMG]) {
    assert.deepStrictEqual(L.termMenu(s), { ok: false }); assert.strictEqual(L.termPerm(s).ok, false); assert.strictEqual(L.termSurvey(s).ok, false);
  }
});
t('cc-screen: 작업 중 표시와 대기열 표시', () => {
  assert.deepStrictEqual(L.stopScreenState({ lines: BUSY, plain: BUSY.slice(), cursorX: 2, cursorY: 3, rows: 6, cols: 80 }), { box: 'empty', key: true, any: true });
  assert.deepStrictEqual(L.stopScreenState(BOX_EMPTY), { box: 'empty', key: false, any: false });
  assert.strictEqual(CC.stopKeyShown(BUSY, 2, 4), true); assert.strictEqual(CC.stopKeyAnywhere(BOX_EMPTY.lines, 1, 3), false);
  assert.strictEqual(L.queueKeyShown(QUEUE), true);
  assert.strictEqual(L.queueKeyShown(['Queued ctrl+x ctrl+s to send now']), false);
  assert.strictEqual(L.queueKeyShown(BUSY), false);
  assert.strictEqual(CC.stopKeyShown(QUEUE, 1, 3), false);
});
t('cc-screen: 서술자와 구조(base 밖 파트를 쓰지 않는다)', () => {
  assert.strictEqual(L.CC_SCREEN.id, 'claude-code-tui'); assert.ok(typeof L.CC_SCREEN.checked === 'string' && L.CC_SCREEN.checked !== '');
  const src = srcText('lib/cc-screen.js');
  assert.ok(src.includes('const CC_SCREEN =') && src.includes('@MX:ANCHOR [cc-screen]'));
  const reqs = [...src.matchAll(/require\('(\.[^']*)'\)/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(reqs)], ['./base']);
  assert.ok(srcText('lib.js').indexOf("require('./lib/cc-screen')") === srcText('lib.js').indexOf("require('./lib/base')") + "require('./lib/base'),\n    ".length);
});
t('cc-screen: 슬래시 후보 줄, 추천 글 날 글, 입력란 끝까지 줄 수', () => {
  assert.strictEqual(L.slashPickName('❯ /Compact  요약'), 'compact');
  assert.strictEqual(L.slashPickName('│ > /model'), 'model');
  assert.strictEqual(L.slashPickName('❯ /'), '');
  assert.strictEqual(L.slashPickName('❯ hello'), null);
  assert.strictEqual(L.slashPickName(null), null);
  assert.strictEqual(L.promptGhostRaw(BOX_TEXT), '');
  assert.strictEqual(L.promptGhostRaw(null), '');
  const box = ['위', RULE, '❯ 첫 줄', '  둘째 줄', '  셋째 줄', RULE];
  assert.strictEqual(L.promptEdgeRows(box, 4, true), 2);
  assert.strictEqual(L.promptEdgeRows(box, 2, false), 2);
  assert.strictEqual(L.promptEdgeRows(box, 1, true), 0);
  assert.strictEqual(L.promptEdgeRows(box, 0, true), 0);
});

// 세션 어댑터 R8~R9: main 은 electron 을 require 하므로 불러오지 않고 소스만 검사한다
const mainFiles = () => fs.readdirSync(path.join(APP_DIR, 'main')).filter((f) => f.endsWith('.js'));
t('session-adapter R8: workspaces.js·session-tui.js 밖의 main 파일은 .term.write( 를 부르지 않는다', () => {
  const others = mainFiles().filter((f) => f !== 'workspaces.js' && f !== 'session-tui.js');
  assert.ok(others.length >= 8 && mainFiles().includes('session-tui.js'));
  // 로컬 변수로 받아 쓰는 모양(const term = w.term; term.write(…))도 막는다
  for (const f of others) assert.ok(!/(\.term|\b[A-Za-z_$]*[tT]erm)\.write\(/.test(fs.readFileSync(path.join(APP_DIR, 'main', f), 'utf8')), f + ' 에 터미널 직접 쓰기가 있다');
});
t('session-adapter R9: read:snap-req 는 session-tui.js 에만 있고, 어댑터 id 는 claude-code-tui 다', () => {
  const has = mainFiles().filter((f) => fs.readFileSync(path.join(APP_DIR, 'main', f), 'utf8').includes('read:snap-req'));
  assert.deepStrictEqual(has, ['session-tui.js']);
  const tui = srcText('main/session-tui.js');
  assert.ok(/const TUI_ADAPTER = \{ id: 'claude-code-tui' \};/.test(tui));
  assert.ok(/Object\.assign\(module\.exports, \{[^}]*\bTUI_ADAPTER\b[^}]*\bwrite\b[^}]*\bsnapshot\b[^}]*\bstate\b/.test(tui));
});
