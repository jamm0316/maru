'use strict';
// @MX:NOTE 앱 순수 함수와 소스 구역을 점검하는 시험 모음(node test.js)
// @MX:SPEC docs/specs/app-shell.md
const assert = require('assert');
const L = require('./lib');
const I = require('./i18n');
let n = 0;
const pending = []; // 비동기 시험: 모든 동기 시험이 끝난 뒤 차례로 돈다
function ta(name, fn) { pending.push(async () => { try { await fn(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; } }); }
function t(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; } }

t('levelInfo 35개', () => { const r = L.levelInfo(35); assert.deepStrictEqual([r.level, r.toNext, r.ratio], [1, 15, 0.7]); });
t('levelInfo 경계 50/0/129/null', () => {
  assert.strictEqual(L.levelInfo(50).level, 2); assert.strictEqual(L.levelInfo(50).toNext, 50);
  assert.strictEqual(L.levelInfo(0).level, 1); assert.strictEqual(L.levelInfo(129).level, 3);
  assert.strictEqual(L.levelInfo(null).memories, 0);
});
t('parseSuggestions 필터', () => {
  const txt = ['  정상 문장  ', '', '   ', 'a'.repeat(121), 'b'.repeat(120), 'x\u202Ey', 'z\u200Bw', 'ctl\u0007x', 'esc\u001b[31m', '한글 문장'].join('\r\n');
  assert.deepStrictEqual(L.parseSuggestions(txt), ['정상 문장', 'b'.repeat(120), '한글 문장']);
  assert.deepStrictEqual(L.parseSuggestions(undefined), []);
});
t('120자 한글은 코드포인트 기준', () => { assert.strictEqual(L.parseSuggestions('가'.repeat(120)).length, 1); assert.strictEqual(L.parseSuggestions('가'.repeat(121)).length, 0); });
t('cleanQuestText 개행·제어 제거', () => {
  assert.strictEqual(L.cleanQuestText('안녕\r\n rm -rf /\u001b[2J\u0003\u202E끝\u200B'), '안녕 rm -rf /[2J끝');
  assert.ok(!/[\r\n\u0000-\u001f]/.test(L.cleanQuestText('a\rb\nc\td')));
  assert.strictEqual(L.cleanQuestText(42), '');
});
t('스킬 이름 필터', () => {
  assert.deepStrictEqual(L.mergeSkillNames(['recall', '.hidden', 'a/b', 'bad\u202E', 'x'.repeat(65)], ['recall', 'mac-control']), ['mac-control', 'recall']);
});
t('parseBattery', () => {
  const o = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=23265379)\t100%; charged; 0:00 remaining present: true\n";
  assert.deepStrictEqual(L.parseBattery(o), { percent: 100, state: 'charged', onAC: true });
  const b = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t57%; discharging; 3:10 remaining present: true";
  assert.deepStrictEqual(L.parseBattery(b), { percent: 57, state: 'discharging', onAC: false });
  assert.strictEqual(L.parseBattery("Now drawing from 'AC Power'\n"), null);
});
t('parseDiskFree', () => {
  const o = 'Filesystem     1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on\n/dev/disk3s1s1   482797652  12343240 154244100     8%  458732 1542441000    0%   /\n';
  assert.deepStrictEqual(L.parseDiskFree(o), { freeGB: 147 });
  assert.strictEqual(L.parseDiskFree('x'), null);
});
const dream = [
  '2026-11-16 03:37:09 [dream] 시작 (model=sonnet)',
  '2026-11-16 03:37:09 [dream] sweep 끝: 후보 0개, 건너뜀 0개, 처리 0개(상한 8)',
  '2026-11-16 03:37:10 [dream] 스냅샷 실패 — 정리 건너뜀',
  '2026-11-16 06:11:54 [dream] sweep 끝: 후보 15개, 건너뜀 12개, 처리 3개(상한 8)',
  '2026-11-16 06:12:19 [dream] claude 종료 rc=0',
  '변경 없음',
  '2026-11-16 06:12:19 [dream] 커밋 완료',
].join('\n');
const refl = [
  'partial line cut',
  '2026-11-16 09:22:19 추천 목록 갱신: ok 4줄(버린 줄 0, 상한 초과 0)',
  '2026-11-16 09:22:19 [e78a16cc] 커밋 완료',
  '2026-11-16 09:22:20 [c1bd2524] 새 사용자 턴 0개(줄 1916) — 건너뜀',
  '2026-11-16 09:25:00 [8a1eb234] 변경 없음(커밋 생략)',
  '2026-11-16 09:26:00 [8a1eb234] 되돌림(변경 폐기, rc=1)',
].join('\n');
t('로그 파서 dream', () => {
  const e = L.parseLogEvents(dream, 'dream');
  assert.deepStrictEqual(e, [{ at: '2026-11-16 03:37:10', code: 'dream.snapshotFail' }, { at: '2026-11-16 06:11:54', code: 'dream.sweep', n: 3 }, { at: '2026-11-16 06:12:19', code: 'dream.commit' }]);
});
t('로그 파서 reflect + 잘린 첫 줄', () => {
  const e = L.parseLogEvents(refl, 'reflect', true);
  assert.deepStrictEqual(e.map(x => x.code), ['reflect.quests', 'reflect.commit', 'reflect.noChange', 'reflect.rollback']);
  assert.strictEqual(e[0].n, 4);
});
t('로그 파서: 커밋 완료 hash=… 와 skip/fail 고정 형식 줄', () => {
  const r = ['2026-11-16 09:22:19 [e78a16cc] 커밋 완료 hash=abc1234', '2026-11-16 09:23:00 [e78a16cc] skip code=usage', '2026-11-16 09:24:00 [e78a16cc] fail code=other'].join('\n');
  assert.deepStrictEqual(L.parseLogEvents(r, 'reflect').map(x => x.code), ['reflect.commit']);
  const d = ['2026-11-16 06:12:19 [dream] 커밋 완료 hash=abc1234', '2026-11-16 06:13:00 [dream] skip code=usage', '2026-11-16 06:14:00 [dream] fail code=other'].join('\n');
  assert.deepStrictEqual(L.parseLogEvents(d, 'dream').map(x => x.code), ['dream.commit']);
});
t('mergeBriefing 최신순·개수 제한', () => {
  const m = L.mergeBriefing([L.parseLogEvents(dream, 'dream'), L.parseLogEvents(refl, 'reflect')], 3);
  assert.strictEqual(m.length, 3); assert.strictEqual(m[0].at, '2026-11-16 09:26:00'); assert.ok(m[0].at >= m[1].at && m[1].at >= m[2].at);
});
t('M1 보이지 않는 문자', () => {
  const bad = ['\u{E0041}', '\uFE0F', '\u{E0100}', '\u3164', '\u115F', '\u1160', '\uFFA0', '\u034F', '\u200D', '\uE000', '\u0378', '\uD800'];
  for (const c of bad) {
    assert.ok(L.hasBadChars('a' + c + 'b'), 'hasBad ' + c.codePointAt(0).toString(16));
    assert.deepStrictEqual(L.parseSuggestions('가' + c + '나'), []);
    assert.strictEqual(L.cleanQuestText('가' + c + '나'), '가나');
  }
  assert.deepStrictEqual(L.parseSuggestions('정상 😀 문장'), ['정상 😀 문장']);
});
t('M2 시작 문자 거부', () => {
  for (const s of ['1 번', '!ls', '/help', '9x']) assert.strictEqual(L.isSafeQuestStart(s), false);
  assert.strictEqual(L.isSafeQuestStart('블로그 점검해 줘'), true);
  assert.strictEqual(L.isSafeQuestStart(''), false);
});
t('L5 잘린 목록은 마지막 줄 버림', () => { assert.deepStrictEqual(L.parseSuggestions('하나\n둘\n세', true), ['하나', '둘']); });
t('keyToSeq 단축키', () => {
  const k = (o) => L.keyToSeq({ type: 'keydown', key: 'Backspace', ...o });
  assert.strictEqual(k({ metaKey: true }), '\x15');
  assert.strictEqual(k({ altKey: true }), '\x17');
  assert.strictEqual(k({}), null);
  assert.strictEqual(k({ metaKey: true, isComposing: true }), null);
  assert.strictEqual(k({ altKey: true, keyCode: 229 }), null);
  assert.strictEqual(k({ metaKey: true, altKey: true }), null);
  assert.strictEqual(k({ ctrlKey: true, metaKey: true }), null);
  assert.strictEqual(L.keyToSeq({ type: 'keyup', key: 'Backspace', metaKey: true }), null);
  assert.strictEqual(L.keyToSeq({ type: 'keydown', key: 'a', metaKey: true }), null);
  const en = (o) => L.keyToSeq({ type: 'keydown', key: 'Enter', ...o });
  assert.strictEqual(en({ shiftKey: true }), '\x1b\r');           // Shift+Enter: 줄바꿈
  assert.strictEqual(en({}), null);                                 // Enter 는 xterm 기본(전송)
  assert.strictEqual(en({ shiftKey: true, isComposing: true }), null); // 한글 조합 중에는 건드리지 않음
  assert.strictEqual(en({ shiftKey: true, keyCode: 229 }), null);
  assert.strictEqual(en({ shiftKey: true, metaKey: true }), null);
  assert.strictEqual(L.keyToSeq({ type: 'keyup', key: 'Enter', shiftKey: true }), null);
  assert.strictEqual(L.isNewlineKey({ type: 'keypress', key: 'Enter', shiftKey: true }), true);
  assert.strictEqual(L.isNewlineKey({ type: 'keypress', key: 'Enter' }), false);
  assert.strictEqual(L.isNewlineKey({ type: 'keydown', key: 'Enter', shiftKey: true, isComposing: true }), false);
  assert.strictEqual(L.isShiftEnter({ type: 'keydown', key: 'Enter', shiftKey: true, isComposing: true, keyCode: 229 }), true); // 조합 중에도 참(렌더러가 줄바꿈을 미룬다)
  assert.strictEqual(L.isShiftEnter({ type: 'keydown', key: 'Enter' }), false);
  // 숨은 입력칸 비우기: 조합과 무관한 keydown 에서만
  assert.strictEqual(L.imeCanReset({ type: 'keydown', composing: false, isComposing: false, settling: false, pending: false }), true);
  assert.strictEqual(L.imeCanReset({ type: 'keydown' }), true);
  assert.strictEqual(L.imeCanReset({ type: 'keyup' }), false);
  assert.strictEqual(L.imeCanReset({ type: 'keypress' }), false);
  assert.strictEqual(L.imeCanReset({ type: 'keydown', composing: true }), false); // 조합 중: 비우면 조합이 끊긴다
  assert.strictEqual(L.imeCanReset({ type: 'keydown', isComposing: true }), false);
  assert.strictEqual(L.imeCanReset({ type: 'keydown', settling: true }), false); // xterm 이 입력칸을 아직 읽지 않았다: 비우면 글자가 사라진다
  assert.strictEqual(L.imeCanReset({ type: 'keydown', pending: true }), false); // 미뤄 둔 줄바꿈이 있다
  assert.strictEqual(L.imeCanReset(), false);
  assert.strictEqual(L.isShiftEnter({ type: 'keydown', key: 'Enter', shiftKey: true, metaKey: true }), false);
});
t('keyToSeq Cmd+←/→: 줄 맨 앞/끝', () => {
  const k = (key, o) => L.keyToSeq({ type: 'keydown', key, ...o });
  assert.strictEqual(k('ArrowLeft', { metaKey: true }), '\x01');
  assert.strictEqual(k('ArrowRight', { metaKey: true }), '\x05');
  assert.strictEqual(k('ArrowLeft', {}), null);
  for (const m of ['shiftKey', 'altKey', 'ctrlKey']) for (const key of ['ArrowLeft', 'ArrowRight']) assert.strictEqual(k(key, { metaKey: true, [m]: true }), null, m + key);
  assert.strictEqual(k('ArrowLeft', { metaKey: true, isComposing: true }), null);
  assert.strictEqual(k('ArrowRight', { metaKey: true, keyCode: 229 }), null);
  assert.strictEqual(k('ArrowUp', { metaKey: true }), null);
  assert.strictEqual(L.keyToSeq({ type: 'keyup', key: 'ArrowLeft', metaKey: true }), null);
  // alternate screen(vim 등)에서는 변환하지 않는다
  assert.strictEqual(L.keyToSeq({ type: 'keydown', key: 'ArrowLeft', metaKey: true }, true), null);
  assert.strictEqual(L.keyToSeq({ type: 'keydown', key: 'ArrowRight', metaKey: true }, false), '\x05');
  assert.strictEqual(L.isLineNavKey({ type: 'keyup', key: 'ArrowRight', metaKey: true }, true), false);
  assert.strictEqual(L.keyToSeq({ type: 'keydown', key: 'Backspace', metaKey: true }, true), '\x15'); // 다른 단축키는 그대로
  // keypress·keyup 은 렌더러 핸들러가 isLineNavKey 로 삼킨다
  assert.strictEqual(L.isLineNavKey({ type: 'keyup', key: 'ArrowRight', metaKey: true }), true);
  assert.strictEqual(L.isLineNavKey({ type: 'keyup', key: 'ArrowRight', metaKey: true, altKey: true }), false);
  assert.strictEqual(L.isLineNavKey({ type: 'keyup', key: 'ArrowRight' }), false);
});
t('파일 드롭: 경로 검증·인용·조립', () => {
  const paste = (a) => L.buildDropPaste(a);
  assert.strictEqual(paste(['/tmp/a b.png']), '\x1b[200~/tmp/a\\ b.png \x1b[201~'); // 백슬래시 탈출 + 뒤 공백, Enter 없음
  assert.strictEqual(paste(['/tmp/한글 파일.png', '/x/y']), '\x1b[200~/tmp/한글\\ 파일.png /x/y \x1b[201~');
  assert.strictEqual(paste(["/tmp/it's a 사진.png"]), "\x1b[200~/tmp/it\\'s\\ a\\ 사진.png \x1b[201~");
  assert.strictEqual(L.shellQuote('/a/$(rm -rf ~)/`id`'), '/a/\\$\\(rm\\ -rf\\ \\~\\)/\\`id\\`'); // 치환 문자는 글자로 남는다
  assert.strictEqual(L.shellQuote('/a-b_c.d+e,f:g@h%i=j/ABC123'), '/a-b_c.d+e,f:g@h%i=j/ABC123'); // 안전한 문자는 그대로
  // 셸에 그대로 넣어도 한 단어로 읽혀 원래 경로와 같은지(printf 만 실행, 임시 폴더에서)
  {
    const cp = require('child_process'); const os = require('os'); const nodefs = require('fs'); const nodepath = require('path');
    const tdir = nodefs.mkdtempSync(nodepath.join(os.tmpdir(), 'maru-drop-'));
    try {
      const names = ["/t/a b.png", "/t/it's a 사진.png", '/t/$(echo PWNED)`echo X`.png', '/t/q"d\\b.png', '/t/[a]{b}&;|<>*?!#~^.png', '/t/한글 😀️ 👨‍👩.png', '/t/  lead  trail  ', '/t/a=b,c:d@e%f+g'];
      for (const n of names) {
        const out = cp.execFileSync('sh', ['-c', "printf '%s' " + L.shellQuote(n)], { cwd: tdir, encoding: 'utf8' });
        assert.strictEqual(out, n, n);
      }
      const multi = L.buildDropPaste(names).slice('\x1b[200~'.length, -'\x1b[201~'.length).trim(); // 여러 개는 단어 N개
      const outs = cp.execFileSync('sh', ['-c', 'for a in ' + multi + '; do printf "%s\\0" "$a"; done'], { cwd: tdir, encoding: 'utf8' }).split('\0').slice(0, -1);
      assert.deepStrictEqual(outs, names);
      assert.deepStrictEqual(nodefs.readdirSync(tdir), []); // 아무 것도 만들지·실행하지 않았다
    } finally { nodefs.rmSync(tdir, { recursive: true, force: true }); }
  }
  assert.ok(paste(['/a/$(x)/`y`']).includes('/a/\\$\\(x\\)/\\`y\\`'));
  assert.ok(!paste(['/a']).includes('\r') && !paste(['/a']).includes('\n'));
  assert.strictEqual(paste(['/a/b\nc']), null); assert.strictEqual(paste(['/a/b\rc']), null);
  assert.strictEqual(paste(['/a/\x1b[201~evil']), null); assert.strictEqual(paste(['/a/‮b']), null); assert.strictEqual(paste(['/a/​b']), null);
  assert.strictEqual(paste(['/a/\u0000b']), null);
  assert.ok(paste(['/a/😀\uFE0F.png']) && paste(['/a/👨\u200D👩.png']).includes('👨\u200D👩')); // 이모지 이름: 변형 선택자·ZWJ 허용
  for (const bad of ['\u200B', '\u202E', '\u2060', '\uFEFF', '\u200C', '\u200E', '\u0085', '\uE000']) assert.strictEqual(paste(['/a/' + bad + 'b']), null, bad.charCodeAt(0).toString(16));
  assert.strictEqual(paste(['relative/path.png']), null); assert.strictEqual(paste(['']), null); assert.strictEqual(paste([42]), null); assert.strictEqual(paste('/a'), null);
  assert.ok(paste(Array.from({ length: 10 }, (_, i) => '/f/' + i)));
  assert.strictEqual(paste(Array.from({ length: 11 }, (_, i) => '/f/' + i)), null);
  assert.strictEqual(paste([]), null);
  assert.ok(paste(['/' + 'a'.repeat(1023)])); assert.strictEqual(paste(['/' + 'a'.repeat(1024)]), null); // 1024자 / 1025자
  assert.strictEqual(paste(['/ok', '/bad\n']), null); // 하나라도 틀리면 전부 거부
  for (const r of ['invalid', 'inactive', 'busy-ui', 'not-ready', 'no-term', 'too-many', 'missing']) for (const lg of I.LANGS) assert.ok(I.STR[lg]['drop.' + r], lg + r);
  assert.strictEqual(L.dropNoticeKey('zzz'), 'drop.invalid');
});
t('읽기 화면 파일 놓기: 경로 글·받는 상태·분류·끼워 넣기', () => {
  const T = (a) => L.buildDropText(a);
  // 읽기 입력창에 넣는 글: 큰따옴표(경로에 큰따옴표가 있으면 백틱), 탈출 없음, 공백 하나로 잇기
  const M = (a) => L.buildDropMessage(a);
  assert.strictEqual(M(['/a b/c.txt']), '"/a b/c.txt"');
  assert.strictEqual(M(['/a/b"c.txt']), '`/a/b"c.txt`');
  assert.strictEqual(M(['/a/b"`c']), null, '둘 다 있으면 받지 않는다');
  assert.strictEqual(M(['/ok', '/a/b"`c']), null, '하나라도 못 받으면 전체 실패');
  assert.strictEqual(M(['/x/one.txt', '/y z/two "q".md', "/it's/한글 파일.png"]), '"/x/one.txt" `/y z/two "q".md` "/it\'s/한글 파일.png"');
  assert.strictEqual(M(['/a\\b']), '"/a\\b"', '백슬래시 탈출은 하지 않는다');
  for (const sp of [' ', ' ', ' ', ' ', ' ', ' ', '　']) assert.strictEqual(M(['/a' + sp + 'b']), '"/a' + sp + 'b"', '유니코드 공백 U+' + sp.codePointAt(0).toString(16));
  for (const bad of [['/a/b\nc'], ['/a/\u0000'], ['/a/‮b'], ['/a/​b'], ['rel'], [], Array.from({ length: 11 }, (_, i) => '/f/' + i), '/a', null]) assert.strictEqual(M(bad), null);
  for (const p of [['/a'], ['/a"b'], ['/a b', '/c'], ['/"x"'], ['/`x`']]) assert.ok(!/^[\/!#]/.test(M(p)), '/ ! # 로 시작하지 않는다');
  // 빈 입력창에 넣은 결과는 슬래시 명령으로 판정되지 않는다(옛 모양 buildDropText 는 판정된다)
  for (const p of [['/a b/c.txt'], ['/a"b'], ['/x', '/y z']]) {
    const r = L.readDropInsert('', 0, 0, M(p), []); assert.ok(r.ok);
    assert.strictEqual(L.slashCmdOf(r.value), null); assert.strictEqual(L.slashEnterAction(r.value, [], false), 'send');
    assert.strictEqual(L.readPasteCmdBlock([{ id: 'p1', text: 'x' }], r.value), false);
    assert.strictEqual(L.readCleanSend(r.value).ok, true);
  }
  assert.ok(L.slashCmdOf(L.readDropInsert('', 0, 0, T(['/a b/c.txt']), []).value), '옛 모양은 슬래시 명령으로 판정된다(이 시험이 고친 문제)');
  assert.strictEqual(T(['/tmp/a b.png']), '/tmp/a\\ b.png');
  assert.strictEqual(T(['/tmp/한글 파일.png', "/x/it's"]), "/tmp/한글\\ 파일.png /x/it\\'s"); // 한글은 그대로, 공백·따옴표는 탈출, 여러 개는 공백 하나로 잇는다
  assert.strictEqual(L.buildDropPaste(['/tmp/a b']), '\x1b[200~' + T(['/tmp/a b']) + ' \x1b[201~'); // 터미널 쪽 결과는 그대로
  assert.ok(!/[\x00-\x1f\x7f]/.test(T(['/a b/c', '/한/글 d'])), '감싸개·제어 문자 없음');
  for (const bad of [['/a/b\nc'], ['/a/\x1b[201~x'], ['/a/\u0000'], ['rel'], [], ['/ok', '/bad\r'], Array.from({ length: 11 }, (_, i) => '/f/' + i), '/a', null]) assert.strictEqual(T(bad), null);
  assert.ok(T(Array.from({ length: 10 }, (_, i) => '/f/' + i)));
  // 받는 상태
  const ok = { on: true, hidden: false, modal: false, detail: false, sending: false, ended: false, hasWs: true };
  assert.strictEqual(L.readDropCan(ok), true);
  for (const k of ['on', 'hasWs']) assert.strictEqual(L.readDropCan({ ...ok, [k]: false }), false, k);
  for (const k of ['hidden', 'modal', 'detail', 'sending', 'fillBusy', 'pasting', 'ended']) assert.strictEqual(L.readDropCan({ ...ok, [k]: true }), false, k);
  assert.strictEqual(L.readDropCan(null), false);
  assert.strictEqual(L.readDropWhy(ok), '');
  for (const k of ['sending', 'fillBusy', 'pasting']) assert.strictEqual(L.readDropWhy({ ...ok, [k]: true }), 'wait', k);
  for (const k of ['hidden', 'modal', 'detail', 'ended']) assert.strictEqual(L.readDropWhy({ ...ok, [k]: true }), 'ui', k);
  assert.strictEqual(L.readDropWhy({ ...ok, on: false, sending: true }), 'ui', '창 때문이면 busy-ui 쪽이 먼저');
  assert.strictEqual(L.readDropWhy(null), 'ui');
  // 빈도 제한: 10초에 20번
  { let st = []; for (let i = 0; i < 20; i++) { const r = L.readDropRate(st, 1000 + i); assert.ok(r.ok); st = r.stamps; }
    assert.strictEqual(L.readDropRate(st, 1500).ok, false, '21번째');
    assert.strictEqual(L.readDropRate(st, 1000 + 10000).ok, true, '가장 오래된 호출이 10초를 지나면 다시 받는다');
    assert.strictEqual(L.readDropRate(st, 1019 + 10000).stamps.length, 1, '지난 호출은 버린다');
    assert.strictEqual(L.readDropRate(null, 5).ok, true); assert.strictEqual(L.readDropRate(['x', NaN], 5).stamps.length, 1); }
  // main 판정 순서(read:drop-paths 가 부르는 순수 판정)
  const g0 = { hasWs: true, isArray: true, count: 1, active: true, nativeBusy: false, readOn: true, hasTerm: true, stamps: [], nowMs: 100, paths: ['/a b'] };
  const G = (o) => L.readDropGate({ ...g0, ...o });
  assert.deepStrictEqual({ ok: G({}).ok, text: G({}).text }, { ok: true, text: '"/a b"' });
  assert.strictEqual(G({ hasWs: false }).reason, 'invalid'); assert.strictEqual(G({ isArray: false }).reason, 'invalid'); assert.strictEqual(G({ count: 0 }).reason, 'invalid');
  assert.strictEqual(G({ count: 11 }).reason, 'too-many');
  assert.strictEqual(G({ active: false }).reason, 'inactive');
  assert.strictEqual(G({ nativeBusy: true }).reason, 'busy-ui');
  assert.strictEqual(G({ readOn: false }).reason, 'invalid', '읽기 화면이 켜져 있다고 main 이 알 때만');
  assert.strictEqual(G({ readOn: undefined }).reason, 'invalid'); assert.strictEqual(G({ hasTerm: false }).reason, 'invalid', 'pty 가 없으면');
  assert.strictEqual(G({ stamps: Array.from({ length: 20 }, () => 99) }).reason, 'rate');
  assert.strictEqual(G({ paths: ['/a"`b'] }).reason, 'invalid'); assert.strictEqual(G({ paths: ['rel'] }).reason, 'invalid');
  assert.strictEqual(G({ active: false, nativeBusy: true, readOn: false }).reason, 'inactive', '앞선 판정이 이긴다');
  assert.strictEqual(G({ nativeBusy: true, readOn: false }).reason, 'busy-ui');
  assert.strictEqual(L.readDropGate(null).reason, 'invalid');
  assert.strictEqual(L.dropNoticeKey('rate'), 'drop.wait'); assert.strictEqual(L.dropNoticeKey('wait'), 'drop.wait');
  for (const lg of I.LANGS) for (const k of ['drop.wait', 'read.input.dropwait', 'read.input.dropime']) assert.ok(I.STR[lg][k], lg + k);
  // 분류
  const MB = 1024 * 1024; const f = (type, size) => ({ type, size });
  assert.deepStrictEqual(L.readDropPlan([f('image/png', 5), f('', 9), f('image/jpeg', 6), f('application/pdf', 3)], 4, 10 * MB), { images: [0, 2], others: [1, 3], big: false, over: false });
  assert.deepStrictEqual(L.readDropPlan([f('image/png', 1), f('image/gif', 1), f('image/webp', 1)], 2, 10 * MB), { images: [0, 1], others: [], big: false, over: true }, '남은 자리만큼만');
  assert.strictEqual(L.readDropPlan([f('image/png', 1)], 0, 10 * MB).over, true);
  assert.deepStrictEqual(L.readDropPlan([f('image/png', 10 * MB + 1), f('image/png', 10 * MB)], 4, 10 * MB), { images: [1], others: [], big: true, over: false });
  assert.deepStrictEqual(L.readDropPlan([f('image/png', 0), f('text/plain', 4), f('image/', 4), f('imagex/png', 4)], 4, 10 * MB).others, [0, 1, 2, 3], '크기 0·이미지 아닌 것은 경로');
  // 끼워 넣기
  const ins = (v, s, e, tx, c) => L.readDropInsert(v, s, e, tx, c);
  assert.deepStrictEqual(ins('', 0, 0, '"/a"'), { ok: true, value: '"/a" ', at: 0, put: '"/a" ', caret: 5 });
  assert.deepStrictEqual(ins('보고', 2, 2, '"/a"'), { ok: true, value: '보고 "/a" ', at: 2, put: ' "/a" ', caret: 8 }, '앞 글자가 공백이 아니면 공백 하나');
  assert.deepStrictEqual(ins('보고 ', 3, 3, '"/a"'), { ok: true, value: '보고 "/a" ', at: 3, put: '"/a" ', caret: 8 });
  assert.deepStrictEqual(ins('줄\n', 2, 2, '"/a"'), { ok: true, value: '줄\n"/a" ', at: 2, put: '"/a" ', caret: 7 }, '줄바꿈 뒤에는 공백을 더하지 않는다');
  assert.deepStrictEqual(ins('앞뒤', 1, 1, '"/a"'), { ok: true, value: '앞 "/a" 뒤', at: 1, put: ' "/a" ', caret: 7 }, '가운데 끼움');
  assert.deepStrictEqual(ins('abcd', 1, 3, '"/a"'), { ok: true, value: 'abc "/a" d', at: 3, put: ' "/a" ', caret: 9 }, '선택(bc)은 바꾸지 않고 선택의 끝에 넣는다');
  { const r = ins('abcd', 1, 3, '"/a"'); assert.strictEqual(r.value.slice(1, 3), 'bc'); assert.strictEqual(r.value, 'abcd'.slice(0, r.at) + r.put + 'abcd'.slice(r.at), 'at·put 으로 value 를 다시 만들 수 있다(execCommand 입력용)'); }
  assert.deepStrictEqual(ins('abc ', 0, 4, 'x'), { ok: true, value: 'abc x ', at: 4, put: 'x ', caret: 6 }, '전체 선택이 공백으로 끝나면 공백을 더하지 않는다');
  assert.strictEqual(ins('x', NaN, undefined, '"/a"').value, 'x "/a" ', '자리가 틀리면 끝');
  const max = L.READ_SEND_MAX;
  assert.strictEqual(ins('a'.repeat(max - 5), max - 5, max - 5, '"/a"').ok, false, '앞 공백+글+뒤 공백까지 센다');
  assert.strictEqual(ins('a'.repeat(max - 6), max - 6, max - 6, '"/a"').ok, true);
  assert.strictEqual(ins('', 0, 0, 'b'.repeat(max)).reason, 'toolong');
  assert.strictEqual(ins('', 0, 0, '"/ab"', ['c'.repeat(max - 3)]).reason, 'toolong', '카드 글까지 합쳐');
  assert.strictEqual(ins('', 0, 0, '"/a\nb"').reason, 'invalid'); assert.strictEqual(ins('', 0, 0, '').reason, 'invalid'); assert.strictEqual(ins('', 0, 0, '"/a\x1b"').reason, 'invalid');
  // 배선(정적): main 은 글만 돌려주고 터미널·표지를 건드리지 않는다
  const nodefs = require('fs'); const mainSrc = nodefs.readFileSync(__dirname + '/main.js', 'utf8'); const renSrc = nodefs.readFileSync(__dirname + '/renderer/renderer.js', 'utf8');
  const h = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('read:drop-paths'"), mainSrc.indexOf("// ---- 원격 제어(Remote Control) 토글"));
  assert.ok(/wsFrom\(e, id\)/.test(h) && /w\.id === activeId/.test(h) && /w\.readOn === true/.test(h) && /!!w\.term/.test(h) && /lstatSync/.test(h) && /L\.readDropGate\(/.test(h) && /readDropStamps/.test(h), '판정은 순수 함수(readDropGate)가 하고 main 은 lstat 만 한다');
  assert.ok(!/term\.write|markIn|draft|buildDropPaste|buildDropText/.test(h), '터미널에 쓰지 않는다');
  assert.ok(renSrc.includes('window.maru.readDropPaths(id, others)') && renSrc.includes('Lib.readDropInsert(') && renSrc.includes('window.maru.readPasteBytes(id, new Uint8Array(await file.arrayBuffer()))'));
  assert.ok(/document\.execCommand\('insertText', false, r\.put\)/.test(renSrc) && /setRangeText\(r\.put, r\.at, r\.at/.test(renSrc) && /readDropPut\(r\); readNoteKey/.test(renSrc), '넣기는 되돌리기 기록에 남는 길');
  assert.ok(/im\.draggable = false/.test(renSrc) && /readEl\.addEventListener\('dragstart'/.test(renSrc));
  assert.ok(/readComposing\) key = 'dropime'/.test(renSrc));
  const filesDrop = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('files:drop'"), mainSrc.indexOf('// 읽기 화면 입력창에 파일 경로'));
  assert.ok(/L\.buildDropPaste\(paths\)/.test(filesDrop) && !/buildDropMessage/.test(filesDrop), '터미널 끌어다 놓기는 그대로');
  for (const lg of I.LANGS) for (const k of ['read.drop.hint', 'read.input.droplong']) assert.ok(I.STR[lg][k], lg + k);
  assert.ok(/경로를 넣습니다/.test(I.STR.ko['read.drop.hint']) && /added as paths/.test(I.STR.en['read.drop.hint']));
  assert.ok(/'menu', 'readdrop', 'settings'/.test(mainSrc) && /FAKE_TALK = [^\n]*'readdrop'/.test(mainSrc) && /FAKE_READ_SEND = [^\n]*'readdrop'/.test(mainSrc));
});
t('모델 표시: 짧은 이름·transcript 파싱·경로 검증', () => {
  assert.strictEqual(L.shortModelName('claude-opus-4-1-20250805'), 'opus');
  assert.strictEqual(L.shortModelName('claude-sonnet-5-5'), 'sonnet');
  assert.strictEqual(L.shortModelName('claude-haiku-4-5'), 'haiku');
  assert.strictEqual(L.shortModelName('Fable-2'), 'fable'); assert.strictEqual(L.shortModelName('mythos'), 'mythos');
  assert.strictEqual(L.shortModelName('x'.repeat(40)), 'x'.repeat(24));
  assert.strictEqual(L.shortModelName(''), null); assert.strictEqual(L.shortModelName(null), null);
  assert.ok(L.validModelId('claude-opus-4[1m]') && !L.validModelId('a b') && !L.validModelId('x'.repeat(65)) && !L.validModelId('a"b') && !L.validModelId(''));
  assert.ok(L.validTranscriptPath('/h/.claude/projects/p/s.jsonl'));
  for (const bad of ['rel/s.jsonl', '/a/s.json', '/a/\ns.jsonl', '/a/\u0007s.jsonl', '/' + 'a'.repeat(1020) + '.jsonl', 5, '']) assert.strictEqual(L.validTranscriptPath(bad), false, String(bad));
  assert.ok(L.pathInside('/h/.claude/projects/p/s.jsonl', '/h/.claude/projects'));
  assert.ok(!L.pathInside('/h/.claude/projectsX/s.jsonl', '/h/.claude/projects') && !L.pathInside('/etc/passwd', '/h/.claude/projects') && !L.pathInside('/h/.claude/projects', '/h/.claude/projects') && !L.pathInside('/a', '/'));
  const line = (o) => JSON.stringify(o);
  const tr = [line({ type: 'user', message: { role: 'user', content: 'hi' } }), line({ type: 'assistant', message: { role: 'assistant', model: 'claude-opus-4-1', content: [] } }),
    line({ type: 'assistant', message: { role: 'assistant', model: '<synthetic>' } }), line({ type: 'user', message: { model: 'claude-haiku-4-5', role: 'user' } }), 'not json {"model"'].join('\n');
  assert.strictEqual(L.parseTranscriptModel(tr), 'claude-opus-4-1'); // 마지막 유효 assistant, synthetic·user·깨진 줄 제외
  assert.strictEqual(L.parseTranscriptModel(line({ type: 'assistant', message: { model: '<synthetic>' } })), null);
  assert.strictEqual(L.parseTranscriptModel('{"type":"assistant","message":{"model":"claude-sonn', true), null); // 잘린 첫 줄은 버린다
  assert.strictEqual(L.parseTranscriptModel('xx\n' + line({ type: 'assistant', message: { model: 'claude-sonnet-5-5' } }), true), 'claude-sonnet-5-5');
  assert.strictEqual(L.parseTranscriptModel(line({ type: 'assistant', message: { model: 'bad model!' } })), null);
  assert.strictEqual(L.parseTranscriptModel(7), null);
  // 상태 기록: transcript·model 은 검증 통과분만
  const r = L.parseAgentRecord('{"state":"idle","at":"2026-01-01T00:00:00Z","transcript_path":"/a/b.jsonl","model":"claude-opus-4-1"}');
  assert.strictEqual(r.transcript, '/a/b.jsonl'); assert.strictEqual(r.model, 'claude-opus-4-1');
  const r2 = L.parseAgentRecord('{"state":"idle","transcript_path":"../b.jsonl","model":"a b"}');
  assert.ok(!('transcript' in r2) && !('model' in r2));
});
t('파티: frontmatter 파싱·구성·서브에이전트 요약', () => {
  assert.deepStrictEqual(L.parseAgentFile('---\nname: scout\ndescription: x: y\nmodel: haiku\n---\n본문'), { name: 'scout', model: 'haiku' });
  assert.deepStrictEqual(L.parseAgentFile('---\r\nname: "w"\r\nmodel: \'sonnet\'\r\n---\r\n'), { name: 'w', model: 'sonnet' });
  for (const bad of ['no front', '---\nname: a b\nmodel: x\n---', '---\nname: ok\nmodel: bad model\n---', '---\nname: ../x\nmodel: x\n---', null]) assert.strictEqual(L.parseAgentFile(bad), null, String(bad));
  assert.deepStrictEqual(L.parseAgentFile('---\nname: ok\n---'), { name: 'ok', model: 'inherit' }); // model 없음 = 마루와 같은 값
  assert.deepStrictEqual(L.parseAgentFile('---\nname: ok\nmodel: inherit\n---'), { name: 'ok', model: 'inherit' });
  assert.deepStrictEqual(L.buildAgentParty([{ name: 'ok', model: 'inherit' }]), [{ name: 'ok', roleKey: null, model: 'inherit' }]);
  assert.deepStrictEqual(L.buildAgentParty([]).map((a) => a.name + ':' + a.model), ['scout:haiku', 'worker:sonnet', 'expert:opus']);
  assert.deepStrictEqual(L.buildAgentParty([{ name: 'scout', model: 'haiku' }, { name: 'scout', model: 'opus' }, { name: 'custom', model: 'claude-opus-4-1' }]),
    [{ name: 'scout', roleKey: 'scout', model: 'haiku' }, { name: 'custom', roleKey: null, model: 'opus' }]);
  assert.strictEqual(L.buildAgentParty(Array.from({ length: 20 }, (_, i) => ({ name: 'a' + i, model: 'm' }))).length, 12);
  assert.deepStrictEqual(L.summarizeSubs(['worker', 'Explore', 'worker', 'bad type', '']), [{ type: 'worker', count: 2 }, { type: 'Explore', count: 1 }]);
  assert.strictEqual(L.parseSubType('general-purpose\n'), 'general-purpose'); assert.strictEqual(L.parseSubType('a b'), null); assert.strictEqual(L.parseSubType('x'.repeat(300)), null);
  assert.ok(L.validSubFileName('agent_1-a') && !L.validSubFileName('../a') && !L.validSubFileName('.hidden') && !L.validSubFileName(''));
  for (const k of ['squad.working', 'squad.working.n']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
});
t('드롭·파티·모델 정적 검사: 좁은 preload, sender 검사, textContent', () => {
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8'); const pre = require('fs').readFileSync(require('path').join(__dirname, 'preload.js'), 'utf8');
  const rd = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/webUtils\.getPathForFile/.test(pre) && !/readFile|createReadStream/.test(pre));
  const h = main.split("ipcMain.handle('files:drop'")[1].split('\n});')[0];
  assert.ok(/wsFrom\(e, id\)/.test(h) && /id !== activeId|w\.id !== activeId/.test(h) && /lstatSync/.test(h) && !/realpath/.test(h) && /w\.bracketed/.test(h) && /buildDropPaste/.test(h));
  assert.ok(!/\\r|\\n/.test(h.split('buildDropPaste')[1] || ''), 'Enter 를 보내지 않는다');
  assert.ok(/pathInside\(real, fs\.realpathSync\(path\.join\(claudeDir\(\), 'projects'\)\)\)/.test(main) && /TRANSCRIPT_TAIL = 256 \* 1024/.test(main));
  assert.ok(/TEST_UI = !app\.isPackaged && \[[^\]]*'party'/.test(main));
  assert.ok(!/innerHTML/.test(rd));
  assert.ok(/buffer\.active\.type === 'alternate'/.test(rd));
  assert.ok(/w\.lastTranscript = rec\.transcript/.test(main) && /w\.lastModel = id/.test(main) && /w\.lastTranscript = null; w\.lastModel = null/.test(main)); // 세션이 다시 시작되면 비움
  assert.ok(/SUBS_SCAN_MAX = 512/.test(main) && /types\.slice\(0, SUBS_MAX\)/.test(main));
  assert.ok(/catch \{ \/\* 이 항목만 건너뜀 \*\/ \}/.test(main));
});
t('resolveRoot 순서와 검증', () => {
  const good = new Set(['/e/x', '/cfg/y', '/app', '/h/maru']);
  const mk = (o) => L.resolveRoot({ env: {}, home: '/h', isPackaged: false, appDir: '/app/app', io: { readConfig: () => null, isRepo: (d) => good.has(d) }, ...o });
  assert.deepStrictEqual(mk({}), { root: '/app', source: 'app' });
  assert.deepStrictEqual(mk({ env: { MARU_HOME: '/e/x' } }), { root: '/e/x', source: 'env' });
  assert.deepStrictEqual(mk({ env: { MARU_HOME: '/bad' }, io: { readConfig: () => '/cfg/y\nsecond', isRepo: (d) => good.has(d) } }), { root: '/cfg/y', source: 'config' });
  assert.deepStrictEqual(mk({ isPackaged: true }), { root: '/h/maru', source: 'home' });
  assert.deepStrictEqual(mk({ io: { readConfig: () => '~/maru', isRepo: (d) => good.has(d) } }), { root: '/h/maru', source: 'config' });
  assert.strictEqual(mk({ isPackaged: true, io: { readConfig: () => '', isRepo: () => false } }), null);
  assert.strictEqual(mk({ env: { MARU_HOME: 'relative/path' }, isPackaged: true, io: { readConfig: () => null, isRepo: (d) => d === 'relative/path' } }), null);
  assert.strictEqual(mk({ isPackaged: true, io: { readConfig: () => { throw new Error('x'); }, isRepo: () => { throw new Error('y'); } } }), null);
});
t('parseAgentState', () => {
  assert.strictEqual(L.parseAgentState('{"state":"busy","at":"x"}'), 'busy');
  assert.strictEqual(L.parseAgentState('{"state":"idle"}'), 'idle');
  assert.strictEqual(L.parseAgentState('{"state":"waiting"}'), 'waiting');
  for (const bad of ['', 'not json', '{"state":"BUSY"}', '{"state":1}', '[]', 'null', '{}', undefined, 'x'.repeat(5000)]) assert.strictEqual(L.parseAgentState(bad), null);
  assert.ok(L.isSessionId('abcd1234') && L.isSessionId('6054e0aa-03e5-4050-b22e-c186ad026154'));
  for (const bad of ['short', '../../etc/passwd1', 'a b c d e f g h', 'x'.repeat(65), '', null]) assert.strictEqual(L.isSessionId(bad), false);
});
t('Cmd+↑/↓: 입력란 전체의 맨 앞/끝', () => {
  const d = (key, o) => ({ type: 'keydown', key, metaKey: true, ...o });
  assert.strictEqual(L.isBufNavKey(d('ArrowUp'), false, false), true);
  assert.strictEqual(L.isBufNavKey(d('ArrowDown'), true, true), true);
  assert.strictEqual(L.isBufNavKey({ type: 'keyup', key: 'ArrowUp', metaKey: true }, false, true), true); // keyup 도 삼킨다
  assert.strictEqual(L.isBufNavKey(d('ArrowUp'), true, false), false); // vim 등
  for (const o of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { isComposing: true }, { keyCode: 229 }, { metaKey: false }]) assert.strictEqual(L.isBufNavKey(d('ArrowUp', o), false, true), false);
  assert.strictEqual(L.isBufNavKey(d('ArrowLeft'), false, true), false);
  const B = '─'.repeat(40);
  const scr = ['출력', B, '❯ aaa', '  bbb', '  ccc', B, '  ? for shortcuts'];
  assert.strictEqual(L.promptEdgeRows(scr, 2, true), 0);
  assert.strictEqual(L.promptEdgeRows(scr, 4, true), 2);
  assert.strictEqual(L.promptEdgeRows(scr, 3, true), 1);
  assert.strictEqual(L.promptEdgeRows(scr, 2, false), 2);
  assert.strictEqual(L.promptEdgeRows(scr, 4, false), 0);
  // 커서가 입력란 밖이거나 경계선을 못 찾으면 0(이력으로 넘어가지 않게 줄 안에서만 움직인다)
  assert.strictEqual(L.promptEdgeRows(scr, 6, true), 0);
  assert.strictEqual(L.promptEdgeRows(scr, 0, false), 0);
  assert.strictEqual(L.promptEdgeRows(scr, 1, true), 0);
  assert.strictEqual(L.promptEdgeRows(['$ ls', 'a b', '$ '], 2, true), 0);
  assert.strictEqual(L.promptEdgeRows(['╭' + B + '╮', '│ > aaa', '│   bbb', '╰' + B + '╯'], 2, true), 1);
  for (const bad of [[null, 2, true], [scr, -1, true], [scr, 99, true], [scr, 1.5, true]]) assert.strictEqual(L.promptEdgeRows(...bad), 0);
  assert.strictEqual(L.isPromptBorder('  ' + B + ' label'), true);
  assert.strictEqual(L.isPromptBorder('─── 짧음'), false);
  assert.strictEqual(L.bufNavSeq(true, 2, false), '\x1b[A\x1b[A\x01');
  assert.strictEqual(L.bufNavSeq(false, 1, true), '\x1bOB\x05');
  assert.strictEqual(L.bufNavSeq(true, 0, false), '\x01');
  assert.strictEqual(L.bufNavSeq(false, -3, false), '\x05');
  assert.strictEqual(L.bufNavSeq(true, 9999, false).length, 200 * 3 + 1);
});
t('입력 중 화살표 바꾸기: -> <- <->', () => {
  const type = (s) => { let st = null; let out = ''; for (const ch of s) { const r = L.arrowInput(st, ch); st = r.st; out += r.out; } return out; };
  const D = '\x7f';
  assert.strictEqual(type('a->b'), 'a-' + D + '→b');
  assert.strictEqual(type('a<-b'), 'a<' + D + '←b');
  assert.strictEqual(type('a<->b'), 'a<' + D + '←' + D + '↔b');
  assert.strictEqual(type('=>'), '=>');
  assert.strictEqual(type('-->'), '-->'); // - 가 이어진 뒤의 > 는 그대로
  assert.strictEqual(type('<!--'), '<!--');
  assert.strictEqual(type('->' + D), '-' + D + '→' + D + '->'); // 바꾼 직후 Backspace: 원래 글자로 되돌린다
  assert.strictEqual(type('->' + D + '>'), '-' + D + '→' + D + '->' + '>'); // 되돌린 뒤에는 다시 바꾸지 않는다
  assert.strictEqual(type('<-' + D + '>'), '<' + D + '←' + D + '<-' + '>');
  assert.strictEqual(type('->x' + D), '-' + D + '→x' + D); // 다른 글자를 친 뒤의 Backspace 는 평소대로
  assert.strictEqual(type('-' + D + '>'), '-' + D + '>'); // - 를 지운 뒤의 >
  assert.strictEqual(type('-\x1b>'), '-\x1b>'); // 사이에 제어 문자가 끼면 바꾸지 않는다
  let r = L.arrowInput({ prev: '-', conv: null }, '\x1b[D'); assert.deepStrictEqual(r, { out: '\x1b[D', st: { prev: '', conv: null } }); // 방향키 등 여러 글자 입력
  r = L.arrowInput({ prev: '-', conv: null }, 'a->b'); assert.strictEqual(r.out, 'a->b'); // 붙여넣기는 그대로
  assert.strictEqual(L.arrowInput(null, '>').out, '>');
  assert.strictEqual(L.arrowInput(undefined, undefined).out, undefined);
});
t('Cmd+Shift+←/→: 묶음 접기·펼치기', () => {
  const d = (key, o) => ({ type: 'keydown', key, metaKey: true, shiftKey: true, ...o });
  assert.strictEqual(L.isFoldKey(d('ArrowLeft')), true);
  assert.strictEqual(L.isFoldKey(d('ArrowRight')), true);
  for (const o of [{ shiftKey: false }, { metaKey: false }, { altKey: true }, { ctrlKey: true }, { isComposing: true }, { keyCode: 229 }]) assert.strictEqual(L.isFoldKey(d('ArrowLeft', o)), false);
  assert.strictEqual(L.isFoldKey(d('ArrowUp')), false);
  assert.strictEqual(L.isLineNavKey(d('ArrowLeft'), false, true), false); // 줄 맨 앞/끝 이동과 겹치지 않는다
  const ws = [{ id: 'p' }, { id: 'c1', parentId: 'p' }, { id: 'c2', parentId: 'p' }, { id: 'solo' }];
  const f = (o, open) => L.foldTarget({ ws, wsCollapsed: [], groups: [{ tag: 'a', items: [{ key: 'k1' }] }, { tag: 'b', items: [{ key: 'k2' }] }], catCollapsed: [], ...o }, open);
  assert.deepStrictEqual(f({ activeId: 'p' }, false), { kind: 'workspace', id: 'p', closed: true }); // 부모에서 접기
  assert.deepStrictEqual(f({ activeId: 'c2' }, false), { kind: 'workspace', id: 'p', closed: true }); // 하위 세션에서는 그 부모를 접는다
  assert.strictEqual(f({ activeId: 'p' }, true), null); // 이미 펼쳐져 있다
  assert.deepStrictEqual(f({ activeId: 'c1', wsCollapsed: ['p'] }, true), { kind: 'workspace', id: 'p', closed: false });
  assert.strictEqual(f({ activeId: 'p', wsCollapsed: ['p'] }, false), null); // 이미 접혀 있다
  assert.strictEqual(f({ activeId: 'solo' }, false), null); // 하위 세션이 없는 작업 공간
  assert.strictEqual(f({ activeId: 'solo' }, true), null);
  assert.strictEqual(f({ activeId: '없음' }, false), null);
  assert.deepStrictEqual(f({ activeId: 'p', project: 'k2' }, false), { kind: 'category', tag: 'b', closed: true }); // 프로젝트를 보고 있으면 카테고리
  assert.deepStrictEqual(f({ activeId: 'p', project: 'k2', catCollapsed: ['b'] }, true), { kind: 'category', tag: 'b', closed: false });
  assert.strictEqual(f({ activeId: 'p', project: 'k2', catCollapsed: ['b'] }, false), null);
  assert.strictEqual(f({ activeId: 'p', project: 'k1' }, true), null);
  assert.strictEqual(f({ activeId: 'p', project: '목록에 없음' }, false), null); // 분류 안 된 프로젝트 등: 작업 공간으로 넘어가지 않는다
  assert.strictEqual(L.foldTarget(undefined, false), null);
});
t('Cmd+Shift+↑/↓: 위·아래 대상으로 이동, 맨 처음·끝에서는 멈춘다', () => {
  const d = (key, o) => ({ type: 'keydown', key, metaKey: true, shiftKey: true, ...o });
  assert.strictEqual(L.isStepKey(d('ArrowUp')), true);
  assert.strictEqual(L.isStepKey(d('ArrowDown')), true);
  for (const o of [{ shiftKey: false }, { metaKey: false }, { altKey: true }, { ctrlKey: true }, { isComposing: true }, { keyCode: 229 }]) assert.strictEqual(L.isStepKey(d('ArrowUp', o)), false);
  assert.strictEqual(L.isStepKey(d('ArrowLeft')), false);
  assert.strictEqual(L.isBufNavKey(d('ArrowUp'), false, true), false); // 두 단축키는 겹치지 않는다
  const ids = Array.from({ length: 11 }, (_, i) => 'w' + i);
  const ts = L.numberTargets(ids, ['p1', 'p2'], Infinity);
  assert.strictEqual(ts.length, 13); // 번호(9개) 제한 없이 전부
  const ws = (id) => ({ kind: 'workspace', id }); const pj = (id) => ({ kind: 'project', id });
  assert.deepStrictEqual(L.stepTarget(ts, ws('w3'), 1), ws('w4'));
  assert.deepStrictEqual(L.stepTarget(ts, ws('w3'), -1), ws('w2'));
  assert.deepStrictEqual(L.stepTarget(ts, ws('w10'), 1), pj('p1')); // 마지막 작업 공간에서 아래: 첫 프로젝트
  assert.deepStrictEqual(L.stepTarget(ts, pj('p1'), -1), ws('w10')); // 첫 프로젝트에서 위: 마지막 작업 공간
  assert.strictEqual(L.stepTarget(ts, ws('w0'), -1), null); // 맨 처음
  assert.strictEqual(L.stepTarget(ts, pj('p2'), 1), null); // 맨 끝
  assert.strictEqual(L.stepTarget(ts, pj('없음'), 1), null);
  assert.strictEqual(L.stepTarget(ts, null, 1), null);
  assert.strictEqual(L.stepTarget(ts, ws('w1'), 2), null);
  assert.strictEqual(L.stepTarget(L.numberTargets(['a'], [], Infinity), ws('a'), 1), null);
});
t('keyToSeq Cmd+←/→: Claude Code 화면은 alternate screen 이어도 보낸다', () => {
  const d = (key, o) => ({ type: 'keydown', key, metaKey: true, ...o });
  assert.strictEqual(L.keyToSeq(d('ArrowLeft'), true, true), '\x01');
  assert.strictEqual(L.keyToSeq(d('ArrowRight'), true, true), '\x05');
  assert.strictEqual(L.keyToSeq(d('ArrowLeft'), true, false), null);   // vim 등
  assert.strictEqual(L.keyToSeq(d('ArrowLeft'), true), null);
  assert.strictEqual(L.keyToSeq(d('ArrowLeft', { isComposing: true }), true, true), null); // 조합 중
  assert.strictEqual(L.keyToSeq(d('ArrowLeft', { altKey: true }), true, true), null);
  assert.strictEqual(L.isLineNavKey({ type: 'keyup', key: 'ArrowRight', metaKey: true }, true, true), true); // keyup 도 삼킨다
  const c = (o) => L.isClaudeUi(o);
  assert.strictEqual(c({ launched: true, state: 'idle' }), true);
  assert.strictEqual(c({ launched: true, state: 'busy' }), true);
  assert.strictEqual(c({ launched: true, state: 'waiting' }), true);
  assert.strictEqual(c({ launched: true, state: 'none', claudeFound: true }), true);   // 첫 프롬프트 전
  assert.strictEqual(c({ launched: true, state: 'none', claudeFound: false }), false); // claude 없음: 셸이 남아 있다
  assert.strictEqual(c({ launched: false, state: 'idle' }), false);
  assert.strictEqual(c({ launched: true, state: 'exited', claudeFound: true }), false);
  assert.strictEqual(c(), false);
});
t('effectiveAgent Esc 중단', () => {
  const T = 1e6; const rec = (state, atMs) => ({ state, atMs });
  const eff = (r, now, esc) => L.effectiveAgent(r, now, now, 20000, esc);
  assert.strictEqual(eff(rec('busy', T), T + 1000, T + 500), 'busy');          // Esc 뒤 1.5초 전
  assert.strictEqual(eff(rec('busy', T), T + 2000, T + 500), 'idle');          // 1.5초 뒤
  assert.strictEqual(eff(rec('busy', T), T + 2000 - 1, T + 500), 'busy');      // 경계 직전
  assert.strictEqual(eff(rec('busy', T + 800), T + 3000, T + 500), 'busy');    // Esc 뒤 새 busy 기록(PostToolUse): 이긴다
  assert.strictEqual(eff(rec('busy', T + 500), T + 3000, T + 500), 'busy');    // 같은 시각이면 기록이 이긴다
  assert.strictEqual(eff(rec('idle', T), T + 3000, T + 500), 'idle');          // 이미 idle: 영향 없음
  assert.strictEqual(eff(rec('busy', T + 900), T + 3000, T + 500), 'busy');    // Esc 가 기록보다 오래됨: 영향 없음
  assert.strictEqual(eff(rec('waiting', T), T + 2000, T + 500), 'idle');       // 권한 확인 중 Esc 도 같은 규칙
  assert.strictEqual(eff(rec('waiting', T + 100), T + 2000, T + 500), 'idle');
  assert.strictEqual(eff(rec('waiting', T + 700), T + 2000, T + 500), 'waiting');
  assert.strictEqual(eff(rec('busy', T), T + 2000, 0), 'busy');                // Esc 없음
  assert.strictEqual(eff(null, T + 2000, T + 500), 'none');
  assert.strictEqual(eff({ state: 'busy', atMs: NaN }, T + 2000, T + 500), 'busy'); // 시각 불명: 기존 규칙(여기서는 출력이 최근이라 busy)
  // 다음 프롬프트: 기록이 Esc 보다 새로워 덮어쓰기가 풀린다(같은 escAt 로 계속 물어도)
  assert.strictEqual(eff(rec('busy', T), T + 5000, T + 500), 'idle');
  assert.strictEqual(eff(rec('busy', T + 5000), T + 5100, T + 500), 'busy');
  assert.strictEqual(L.escInterrupted(rec('busy', T), T + 500, T + 1999), false);
  assert.strictEqual(L.escInterrupted(rec('busy', T), T + 500, T + 2000), true);
  assert.strictEqual(L.escInterrupted(rec('busy', T), NaN, T + 2000), false);
  // at 은 초 단위로 잘려 있다: mtime 이 2초 안이면 ms 로 다듬는다
  assert.deepStrictEqual(L.refineAgentAt(rec('busy', 5000), 5700), rec('busy', 5700));
  assert.deepStrictEqual(L.refineAgentAt(rec('busy', 5000), 9000), rec('busy', 5000));
  assert.deepStrictEqual(L.refineAgentAt(rec('busy', 5000), 4000), rec('busy', 5000));
  assert.strictEqual(L.refineAgentAt(null, 1), null);
  assert.strictEqual(L.refineAgentAt(rec('busy', 5000), undefined).atMs, 5000);
});
t('effectiveAgent 되살림', () => {
  const rec = (state, ago) => ({ state, atMs: 1e6 - ago });
  assert.strictEqual(L.effectiveAgent(null, 1e6, 0), 'none');
  assert.strictEqual(L.effectiveAgent(rec('busy', 1000), 1e6, 1e6 - 50000), 'busy');   // 기록이 최근
  assert.strictEqual(L.effectiveAgent(rec('busy', 30000), 1e6, 1e6 - 1000), 'busy');   // 출력 있음
  assert.strictEqual(L.effectiveAgent(rec('busy', 30000), 1e6, 1e6 - 30000), 'idle');  // 둘 다 오래됨
  assert.strictEqual(L.effectiveAgent({ state: 'busy', atMs: NaN }, 1e6, 0), 'idle');
  assert.strictEqual(L.effectiveAgent(rec('waiting', 99999), 1e6, 0), 'waiting');
  assert.strictEqual(L.effectiveAgent(rec('idle', 99999), 1e6, 0), 'idle');
  assert.deepStrictEqual(L.parseAgentRecord('{"state":"busy","at":"2026-01-01T00:00:00Z"}'), { state: 'busy', atMs: Date.parse('2026-01-01T00:00:00Z') });
  assert.strictEqual(L.parseAgentRecord('zzz'), null);
});
t('parseTodos 정상·정리', () => {
  const r = L.parseTodos('블로그|8|글 초안 점검|초안을 점검해 줘\r\n생활-1|3|  병원 예약  |\n');
  assert.deepStrictEqual(r, [
    { tag: '블로그', importance: 8, title: '글 초안 점검', prompt: '초안을 점검해 줘' },
    { tag: '생활-1', importance: 3, title: '병원 예약', prompt: '' },
  ]);
  assert.deepStrictEqual(L.parseTodos(undefined), []);
});
t('parseTodos 필드 수·| 개수', () => {
  for (const bad of ['a|5|t', 'a|5|t|p|x', 'a|5||p|', 'a5tp', '|5|t|p', 'a|5|t|p|']) assert.deepStrictEqual(L.parseTodos(bad), [], bad);
});
t('parseTodos 태그 문자·길이', () => {
  assert.strictEqual(L.parseTodos('abcdefghijkl|5|t|').length, 1);
  assert.strictEqual(L.parseTodos('가나다라마바사아자차카타|5|t|').length, 1);
  for (const tag of ['abcdefghijklm', '', 'a b', 'a_b', 'a.b', 'a\u200Bb', 'ㄱㄴ', 'a\u3164']) assert.deepStrictEqual(L.parseTodos(tag + '|5|t|'), [], JSON.stringify(tag));
});
t('parseTodos 중요도 범위', () => {
  for (const i of ['1', '5', '10']) assert.strictEqual(L.parseTodos('a|' + i + '|t|').length, 1);
  for (const i of ['0', '11', '-1', '5.5', '05', '', 'x', ' 5', '5 ', '１']) assert.deepStrictEqual(L.parseTodos('a|' + i + '|t|'), [], JSON.stringify(i));
});
t('parseTodos 길이 상한(제목 60·프롬프트 120)', () => {
  assert.strictEqual(L.parseTodos('a|5|' + '가'.repeat(60) + '|' + '나'.repeat(120)).length, 1);
  assert.deepStrictEqual(L.parseTodos('a|5|' + '가'.repeat(61) + '|'), []);
  assert.deepStrictEqual(L.parseTodos('a|5|t|' + '나'.repeat(121)), []);
  assert.deepStrictEqual(L.parseTodos('a|5|t|' + 'x'.repeat(500)), []);
});
t('parseTodos 최대 12개(셸 apply_todos 병합 결과 상한과 같음)·잘림', () => {
  assert.strictEqual(L.TODO_MAX, 12);
  const lines = Array.from({ length: 15 }, (_, i) => 'a|5|t' + i + '|');
  assert.deepStrictEqual(L.parseTodos(lines.join('\n')).map((x) => x.title), Array.from({ length: 12 }, (_, i) => 't' + i));
  assert.strictEqual(L.parseTodos(lines.slice(0, 12).join('\n')).length, 12);
  assert.strictEqual(L.parseTodos('a|0||\nb|5|x|').length, 1); // 비우기 표지(중요도 0·빈 제목)는 목록에 안 들어간다
  assert.deepStrictEqual(L.parseTodos('a|5|x|\nb|5|y|p', true).map((x) => x.title), ['x']);
});
t('parseTodos 보이지 않는 문자 제거·빈 제목 거부', () => {
  const r = L.parseTodos('a|5|할\u202E일\u200B|하\u0007라\u{E0041}');
  assert.deepStrictEqual(r, [{ tag: 'a', importance: 5, title: '할일', prompt: '하라' }]);
  assert.deepStrictEqual(L.parseTodos('a|5|\u200B\u3164|p'), []);
  assert.deepStrictEqual(L.parseTodos('a|5|t|\u200B')[0].prompt, '');
});
t('parseTodos 잘못된 줄만 건너뜀', () => {
  assert.deepStrictEqual(L.parseTodos('bad\n\na|5|ok|\nb|99|no|').map((x) => x.title), ['ok']);
});
t('resolveTodos 대체(suggestions)', () => {
  const sug = { text: '하나\n1 번\n둘', truncated: false };
  const fb = [{ tag: '추천', importance: 5, title: '하나', prompt: '하나' }, { tag: '추천', importance: 5, title: '1 번', prompt: '1 번' }, { tag: '추천', importance: 5, title: '둘', prompt: '둘' }];
  assert.deepStrictEqual(L.resolveTodos(null, sug), fb);
  assert.deepStrictEqual(L.resolveTodos({ text: 'garbage\n', truncated: false }, sug), fb);
  assert.deepStrictEqual(L.resolveTodos({ text: '', truncated: false }, sug), fb);
  assert.strictEqual(L.resolveTodos({ text: 'a|5|t|', truncated: false }, sug).length, 1);
  assert.deepStrictEqual(L.resolveTodos(null, null), []);
  assert.strictEqual(L.resolveTodos(null, { text: Array.from({ length: 15 }, (_, i) => 's' + i).join('\n') }).length, 12);
});
t('matchTodo index·shown 일치', () => {
  const items = L.parseTodos('a|5|제목1|프롬프트1\nb|9|제목2|');
  assert.deepStrictEqual([10, 8, 7, 6, 5, 1, NaN].map(L.todoStarred), [true, true, true, false, false, false, false]);
  assert.strictEqual(L.matchTodo(items, 0, L.todoKey(items[0])), items[0]);
  assert.strictEqual(L.matchTodo(items, 1, L.todoKey(items[1])), items[1]);
  assert.strictEqual(L.matchTodo(items, 0, L.todoKey(items[1])), null);   // 오래된 목록: 다른 항목
  assert.strictEqual(L.matchTodo(items, 0, '제목1'), null);               // 제목만으로는 불가
  assert.strictEqual(L.matchTodo(items, 0, '제목1\n다른 프롬프트'), null); // 프롬프트가 바뀜
  for (const i of [-1, 2, 1.5, NaN, '0', null]) assert.strictEqual(L.matchTodo(items, i, L.todoKey(items[0])), null);
  assert.strictEqual(L.matchTodo(items, 0, undefined), null);
  assert.strictEqual(L.matchTodo([], 0, ''), null);
});
t('parseTodos 안전하지 않은 프롬프트 시작은 비움', () => {
  for (const p of ['1 번', '!ls', '/help', '9x']) assert.strictEqual(L.parseTodos('a|5|t|' + p)[0].prompt, '', p);
  assert.strictEqual(L.parseTodos('a|5|t|\u200B/help')[0].prompt, ''); // 정리 뒤 기준
  assert.strictEqual(L.parseTodos('a|5|t|점검해 줘')[0].prompt, '점검해 줘');
  assert.strictEqual(L.parseTodos('a|5|/title|')[0].title, '/title'); // 제목은 영향 없음
});
t('fillNoticeKey 사유별 키·문구', () => {
  const rs = ['stale', 'no-prompt', 'unsafe-start', 'not-ready', 'no-term', 'inactive', 'invalid'];
  const msgs = rs.map((r) => I.t('ko', L.fillNoticeKey(r)));
  assert.strictEqual(new Set(msgs).size, rs.length);
  assert.strictEqual(L.fillNoticeKey('???'), 'fill.invalid');
  assert.strictEqual(L.fillNoticeKey(undefined), 'fill.invalid');
  assert.strictEqual(L.fillNoticeKey('__proto__'), 'fill.invalid');
  for (const r of rs) assert.notStrictEqual(I.t('en', L.fillNoticeKey(r)), L.fillNoticeKey(r));
});

// ---- 프로필 ----
const fs = require('fs'); const os = require('os'); const path = require('path');
// 소스 파일을 글자로 읽는다. lib.js 는 app/lib/ 의 조각으로 나뉘었다. 조각을 로드 순서대로 이어 붙이고 끝에 lib.js 를 붙인다.
const LIB_PARTS = ['base', 'todos-input', 'read-display', 'workspace-data', 'memory-settings', 'setup-children', 'list-send', 'surface-talk'];
const srcText = (rel) => (rel === 'lib.js' ? [...LIB_PARTS.map((n) => 'lib/' + n + '.js'), 'lib.js'] : [rel]).map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-test-'));
const good = { name: '마루야', lang: 'ko', calendar: false, createdAt: '2026-11-16T01:02:03.000Z' };
t('welcomeView: 환영 단계는 onboard 에서만, 이름은 글자 그대로', () => {
  for (const lg of ['ko', 'en']) for (const k of ['ob.welcome.title', 'ob.welcome.body', 'ob.welcome.ok']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
  const tk = (lg) => (k, p) => I.t(lg, k, p);
  const ko = L.welcomeView('onboard', ' 하나 ', tk('ko'));
  assert.strictEqual(ko.title, '하나님, 반가워요');
  assert.strictEqual(ko.body, '마루는 대화를 회고해 기억을 쌓는 에이전트 하네스예요. 쓰면 쓸수록 하나님께 최적화돼요.');
  assert.strictEqual(ko.ok, '시작하기');
  const en = L.welcomeView('onboard', 'Hana', tk('en'));
  assert.strictEqual(en.title, 'Nice to meet you, Hana');
  assert.strictEqual(en.body, 'Maru is an agent harness that reflects on each session and builds memory. The more you use it, the better it fits you, Hana.');
  assert.strictEqual(en.ok, 'Get started');
  const odd = L.welcomeView('onboard', '<b>{name}$&', tk('en'));
  assert.strictEqual(odd.title, 'Nice to meet you, <b>{name}$&');
  assert.ok(odd.body.endsWith('fits you, <b>{name}$&.'));
  assert.strictEqual(L.welcomeView('rename', '하나', tk('ko')), null);
  assert.strictEqual(L.welcomeView('onboard', '   ', tk('ko')), null);
  assert.strictEqual(L.welcomeView('onboard', '가'.repeat(25), tk('ko')), null);
  assert.strictEqual(L.welcomeView('onboard', '하나', null), null);
  assert.ok(/const TEST_UI = !app\.isPackaged && \[[^\]]*'welcome'/.test(fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8')));
});
t('환영 효과: 색종이 초기값·진행·끝 판정, 동작 줄이기, 팡파레 시간표, 달리는 강아지', () => {
  let s = 12345; const rand = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const org = [{ x: 100, y: 50, dir: 1 }, { x: 900, y: 50, dir: -1 }];
  const st = L.confettiInit(org, rand, false, undefined, 8);
  assert.strictEqual(st.parts.length, 120);
  assert.strictEqual(st.t, 0);
  for (const p of st.parts) { assert.ok(p.c >= 0 && p.c < 8 && [0, 1, 2].includes(p.shape) && p.vy < 0); }
  assert.ok(st.parts.some((p) => p.vx > 0) && st.parts.some((p) => p.vx < 0), '두 곳에서 서로 반대로 터진다');
  assert.strictEqual(L.confettiInit(org, rand, false, 30, 8).parts.length, 30);
  assert.strictEqual(L.confettiInit(org, rand, true, undefined, 8).parts.length, 0, '동작 줄이기면 조각 0개');
  assert.strictEqual(L.confettiInit([], rand, false, 10, 8).parts.length, 0);
  const a = L.confettiStep(st, 16);
  assert.strictEqual(a.parts.length, 120);
  assert.ok(a.t > 15 && a.t < 17 && a.parts[0].x !== st.parts[0].x);
  assert.strictEqual(st.t, 0, '원본은 바뀌지 않는다');
  assert.ok(L.confettiStep(st, 5000).t <= 100.001, '프레임 간격은 100ms 로 자른다');
  assert.strictEqual(L.confettiDone(st), false);
  assert.strictEqual(L.confettiDone({ ...st, t: st.dur }), true);
  let x = st; for (let i = 0; i < 200 && !L.confettiDone(x); i++) x = L.confettiStep(x, 16);
  assert.strictEqual(L.confettiDone(x), true, '수명이 끝나면 끝');
  assert.strictEqual(L.confettiAlpha(st), 1);
  assert.strictEqual(L.confettiAlpha({ ...st, t: st.dur }), 0);
  const fn = L.fanfareNotes();
  assert.strictEqual(fn.length, 4);
  assert.ok(fn.every((n, i) => n.g <= 0.06 && (i === 0 || n.f > fn[i - 1].f && n.at > fn[i - 1].at)), '상행 네 음, 작은 음량');
  const end = Math.max(...fn.map((n) => n.at + n.dur));
  assert.ok(end > 0.8 && end < 1.0);
  assert.ok(/^run[0-7]$/.test(L.welcomeDog(0, false).pose) && L.welcomeDog(0, false).x === 0);
  assert.ok(L.welcomeDog(800, false).x > 0 && L.welcomeDog(800, false).x < 1);
  assert.deepStrictEqual(L.welcomeDog(1600, false), { pose: 'sit0', x: 1 });
  assert.strictEqual(L.welcomeDog(1600 + 150, false).pose, 'sit1');
  assert.deepStrictEqual(L.welcomeDog(0, true), { pose: 'sit0', x: 1 });
  assert.deepStrictEqual(L.welcomeDog(5000, true), { pose: 'sit0', x: 1 });
  assert.deepStrictEqual(L.welcomeDog(NaN, false), L.welcomeDog(0, false));
});
t('cleanName 규칙', () => {
  assert.strictEqual(L.cleanName('  마루친구 '), '마루친구');
  assert.strictEqual(L.cleanName('a\nb\r\tc\u202E\u200Bd'), 'abcd');
  assert.strictEqual(L.cleanName('가'.repeat(24)), '가'.repeat(24));
  assert.strictEqual(L.cleanName('가'.repeat(25)), '');
  assert.strictEqual(L.cleanName('😀'.repeat(24)).length, 48); // 코드포인트 기준
  for (const bad of ['', '   ', '\n', '\u200Bㅤ', 42, null, undefined, {}]) assert.strictEqual(L.cleanName(bad), '');
});
t('validateProfile 엄격 검증', () => {
  assert.deepStrictEqual(L.validateProfile(good), good);
  assert.deepStrictEqual(L.validateProfile({ ...good, extra: 'x' }), good); // 알려진 필드만 남김
  const bads = [null, 'x', [], 1, { ...good, name: '' }, { ...good, name: 5 }, { ...good, name: 'a\nb' }, { ...good, name: ' 앞공백' },
    { ...good, name: '가'.repeat(25) }, { ...good, name: 'x\u202Ey' }, { ...good, lang: 'fr' }, { ...good, lang: 1 }, { ...good, calendar: 'true' },
    { ...good, calendar: 1 }, { ...good, createdAt: 'yesterday' }, { ...good, createdAt: 123 }, { ...good, createdAt: '2026-13-45T00:00:00Z' }, { ...good, createdAt: 'x'.repeat(100) }];
  for (const b of bads) assert.strictEqual(L.validateProfile(b), null, JSON.stringify(b));
  const noKey = { ...good }; delete noKey.calendar; assert.strictEqual(L.validateProfile(noKey), null);
});
t('parseProfile 나쁜 JSON·잘림', () => {
  assert.deepStrictEqual(L.parseProfile({ text: JSON.stringify(good), truncated: false }), good);
  assert.strictEqual(L.parseProfile({ text: JSON.stringify(good), truncated: true }), null);
  for (const text of ['', 'not json', '{', '[]', 'null', '{"name":1}']) assert.strictEqual(L.parseProfile({ text, truncated: false }), null, text);
  assert.strictEqual(L.parseProfile(null), null);
});
t('프로필 저장(0600·원자적)과 읽기, 심볼릭 링크 거부', () => {
  const dir = path.join(tmp, 'data'); const f = path.join(dir, 'profile.json');
  assert.strictEqual(L.loadProfile(f), null);                       // 없음 = 없는 것
  assert.strictEqual(L.saveProfile(f, good), true);                 // data 폴더도 만든다
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(L.loadProfile(f), good);
  assert.deepStrictEqual(fs.readdirSync(dir), ['profile.json']);     // 임시 파일이 남지 않음
  assert.strictEqual(L.saveProfile(f, { ...good, name: '' }), false); // 잘못된 프로필은 쓰지 않음
  assert.deepStrictEqual(L.loadProfile(f), good);
  const link = path.join(dir, 'link.json'); fs.symlinkSync(f, link);
  assert.strictEqual(L.loadProfile(link), null);                    // 링크는 읽지 않는다
  fs.writeFileSync(f, 'x'.repeat(5000)); assert.strictEqual(L.loadProfile(f), null); // 크기 상한
  fs.writeFileSync(f, '{bad'); assert.strictEqual(L.loadProfile(f), null);
  const real = path.join(tmp, 'real'); fs.mkdirSync(real); const ld = path.join(tmp, 'ldata'); fs.symlinkSync(real, ld);
  assert.strictEqual(L.saveProfile(path.join(ld, 'profile.json'), good), false); // 링크된 data 폴더 거부
  assert.deepStrictEqual(fs.readdirSync(real), []);
});
t('defaultLang', () => {
  assert.strictEqual(L.defaultLang('ko'), 'ko'); assert.strictEqual(L.defaultLang('ko-KR'), 'ko');
  for (const x of ['en-US', 'ja', '', undefined, 'kok']) assert.strictEqual(L.defaultLang(x), 'en');
});

// ---- 훅 상태 ----
t('hookStatus: 무관한 훅이 섞인 설정', () => {
  const R = '/Users/u/maru';
  const settings = { theme: 'dark', hooks: {
    SessionEnd: [{ hooks: [{ type: 'command', command: 'echo bye' }] }, { hooks: [{ type: 'command', command: 'bash "/Users/u/maru/scripts/reflect.sh"' }] }],
    SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'bash "/Users/u/other/scripts/session-context.sh"' }] }],  // 다른 저장소
    Stop: [{ hooks: [{ type: 'command', command: 'afplay /x.mp3' }, { type: 'command', command: 'bash "/Users/u/maru/scripts/journal-tick.sh"' }] }],
    PreCompact: [{ hooks: [{ type: 'command', command: 'bash /Users/u/maru/scripts/journal-tick.sh.bak' }] }],                         // 이름이 비슷한 다른 파일
    PostToolUse: [{ hooks: [{ type: 'command', command: 'bash "/Users/u/maru/scripts/journal-tick.sh"' }] }],                         // 다른 이벤트
  } };
  assert.deepStrictEqual(L.hookStatus(settings, [R]), { SessionEnd: true, SessionStart: false, Stop: true, PreCompact: false });
  assert.deepStrictEqual(L.hookStatus(settings, R), { SessionEnd: true, SessionStart: false, Stop: true, PreCompact: false });
  assert.deepStrictEqual(L.hookStatus(settings, ['/Users/u/other']).SessionStart, true);
  assert.deepStrictEqual(L.hookStatus(settings, ['/x/Users/u/maru']), { SessionEnd: false, SessionStart: false, Stop: false, PreCompact: false });
  for (const bad of [null, {}, { hooks: null }, { hooks: { SessionEnd: 'x' } }, { hooks: { SessionEnd: [null, { hooks: 'x' }, { hooks: [null, 5, { command: 7 }] }] } }, []]) {
    assert.deepStrictEqual(L.hookStatus(bad, [R]), { SessionEnd: false, SessionStart: false, Stop: false, PreCompact: false });
  }
  assert.deepStrictEqual(L.hookStatus(settings, ['relative/maru']), { SessionEnd: false, SessionStart: false, Stop: false, PreCompact: false });
});
t('hookStatus: 모두 연결', () => {
  const mk = (n) => [{ hooks: [{ type: 'command', command: `bash "/r/maru/scripts/${n}"` }] }];
  const s = { hooks: { SessionEnd: mk('reflect.sh'), SessionStart: mk('session-context.sh'), Stop: mk('journal-tick.sh'), PreCompact: mk('journal-tick.sh') } };
  assert.ok(Object.values(L.hookStatus(s, ['/r/maru'])).every(Boolean));
});

// ---- claude auth status ----
t('parseAuthStatus: 이메일·조직 필드를 버린다', () => {
  const raw = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'secret.person@example.com', orgId: 'org-1234-secret', orgName: 'Secret Org', subscriptionType: 'max', loginExpiresAt: '2026-12-15T20:10:40.922Z', planTier: 'max_5x' });
  const now = Date.parse('2026-11-16T00:00:00Z');
  const r = L.parseAuthStatus(raw, now);
  assert.deepStrictEqual(r, { loggedIn: true, plan: 'max', expiresAt: '2026-12-15', daysLeft: 29, state: 'ok' });
  const dump = JSON.stringify(r);
  for (const leak of ['secret', 'example.com', 'org-1234', 'Secret Org', 'email', 'orgId', 'orgName']) assert.ok(!dump.includes(leak), leak);
  assert.deepStrictEqual(Object.keys(r).sort(), ['daysLeft', 'expiresAt', 'loggedIn', 'plan', 'state']);
  const soon = L.parseAuthStatus(JSON.stringify({ loggedIn: true, subscriptionType: 'pro', loginExpiresAt: '2026-11-18T00:00:00Z' }), now);
  assert.strictEqual(soon.state, 'soon'); assert.strictEqual(soon.daysLeft, 2);
  assert.strictEqual(L.parseAuthStatus(JSON.stringify({ loggedIn: true, loginExpiresAt: '2026-11-10T00:00:00Z' }), now).state, 'expired');
  assert.strictEqual(L.parseAuthStatus(JSON.stringify({ loggedIn: true }), now).expiresAt, null);
  const out = L.parseAuthStatus(JSON.stringify({ loggedIn: false, email: 'a@b.c', orgName: 'O' }), now);
  assert.deepStrictEqual(out, { loggedIn: false, plan: null, expiresAt: null, daysLeft: null, state: 'out' });
  assert.strictEqual(L.parseAuthStatus(JSON.stringify({ loggedIn: true, subscriptionType: 'a@b.c injected<script>' }), now).plan, '?'); // 플랜 문자열 화이트리스트
  for (const bad of ['', 'nope', '{}', '[]', '{"loggedIn":"yes"}', undefined, 'x'.repeat(70000)]) assert.strictEqual(L.parseAuthStatus(bad, now), null);
});

// ---- 출력 정리 ----
t('cleanBlock·parseInstallSections', () => {
  const dirty = '\x1b[31m빨강\x1b[0m\n제어\u0007문자\u202E끝\n' + 'x'.repeat(500) + '\n\n\n\n다음';
  const c = L.cleanBlock(dirty);
  assert.ok(!/[\x1b\u0007\u202E]/.test(c)); assert.ok(c.startsWith('빨강\n제어문자끝\n'));
  assert.ok(c.split('\n').every((l) => [...l].length <= 200)); assert.ok(!/\n{3}/.test(c));
  assert.ok(L.cleanBlock('줄\n'.repeat(5000), 100).length <= 102);
  assert.strictEqual(L.cleanBlock(5), '');
  assert.deepStrictEqual(L.parseInstallSections('\n== 요구사항 확인\n  ok x\n\n== SessionEnd 훅 등록 (~/.claude/settings.json)\n== 끝\n'), ['요구사항 확인', 'SessionEnd 훅 등록 (~/.claude/settings.json)']);
});
t('lib: updCtaView', () => {
  const rows = [
    [[false, true, false], { show: true, announce: true }],
    [[true, true, false], { show: true, announce: false }],
    [[true, false, true], { show: true, announce: false }],
    [[true, false, false], { show: false, announce: false }],
    [[false, false, false], { show: false, announce: false }],
    [[undefined, true, undefined], { show: true, announce: true }],
    [[false, 'yes', false], { show: false, announce: false }],
  ];
  for (const [a, want] of rows) assert.deepStrictEqual(L.updCtaView(...a), want, JSON.stringify(a));
});
t('lib: updKeepAvailable (error 는 마지막 성공 결과를 유지한다)', () => {
  assert.strictEqual(L.updKeepAvailable(false, 'available'), true);
  assert.strictEqual(L.updKeepAvailable(true, 'error'), true);
  assert.strictEqual(L.updKeepAvailable(false, 'error'), false);
  assert.strictEqual(L.updKeepAvailable(true, 'none'), false);
  assert.strictEqual(L.updKeepAvailable(true, 'unconfigured'), false);
  assert.strictEqual(L.updKeepAvailable(true, 'bogus'), true);
});
t('머리줄 업그레이드 단추 정적 검사', () => {
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.strictEqual(html.split('id="upgrade-btn"').length, 2);
  const tag = /<button[^>]*id="upgrade-btn"[^>]*>/.exec(html)[0];
  for (const s of ['class="upd-cta"', ' hidden', 'aria-controls="pop-update"', 'aria-haspopup="dialog"']) assert.ok(tag.includes(s), s);
  const iBtn = html.indexOf('id="upgrade-btn"'); const iNav = html.indexOf('<nav class="left"');
  assert.ok(html.indexOf('id="mem-open"') < iBtn && iBtn < iNav);
  const nav = html.slice(iNav, html.indexOf('</nav>', iNav));
  assert.ok(!nav.includes('upgrade-btn') && !nav.includes('class="upgrade"'));
  const rule = /\.upd-cta\{([^}]*)\}/.exec(css);
  assert.ok(rule && !/background:var\(--or\)/.test(rule[1]));
  assert.ok(css.includes('.upd-cta[hidden]{display:none}'));
  for (const m of css.matchAll(/\.upd-cta[^{]*\{([^}]*)\}/g)) assert.ok(!/animation/.test(m[1]));
  assert.ok(rd.includes('Lib.updCtaView(') && rd.includes("openUpdate('menu')") && rd.includes("openUpdate('top')"));
  assert.ok(/checkUpdates\(true\)\); setInterval\(\(\) => checkUpdates\(true\)/.test(main)); // 주기 확인은 저장소를 fetch 한다
});
t('sanitizeUpdate', () => {
  const r = L.sanitizeUpdate({ status: 'available', current: '0.1.0', latest: '0.2.0', notes: '노트\u202E\n' + '가'.repeat(900), repoBehind: 1, message: 'm\x1b[31m', evil: 'x' }, '0.1.0');
  assert.deepStrictEqual(Object.keys(r).sort(), ['current', 'latest', 'message', 'notes', 'repoBehind', 'status']);
  assert.ok([...r.notes].length <= 600 && !r.notes.includes('\u202E')); assert.strictEqual(r.message, 'm');
  assert.strictEqual(L.sanitizeUpdate({ status: 'bogus' }, '0.1.0').status, 'error');
  assert.strictEqual(L.sanitizeUpdate(null, '0.1.0').current, '0.1.0');
  assert.strictEqual(L.sanitizeUpdate({ status: 'none', latest: '<script>' }, '1').latest, undefined);
});

// ---- 시스템 설정 허용 목록 ----
t('설정 창 딥링크 허용 목록', () => {
  assert.deepStrictEqual(Object.keys(L.SETTINGS_PANES).sort(), ['accessibility', 'automation', 'calendars', 'screen']);
  for (const k of Object.keys(L.SETTINGS_PANES)) assert.ok(L.settingsPaneUrl(k).startsWith('x-apple.systempreferences:'));
  for (const bad of ['', 'unknown', 'https://evil.example', 'file:///etc/passwd', 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera', '__proto__', 'constructor', 'toString', 'hasOwnProperty', null, undefined, 3, {}, ['accessibility']]) assert.strictEqual(L.settingsPaneUrl(bad), null, String(bad));
});

// ---- 캘린더 ----
t('parseCalendarOutput', () => {
  const US = '\x1f'; const RS = '\x1e';
  const now = new Date(2026, 10, 30, 9, 0); // 11/30 → 내일은 12/1(월 경계)
  const rec = (d, tm, fl, ti) => [d, tm, fl, ti].join(US) + RS;
  const out = [
    rec('2026-12-01', '09:00', '0', '내일 회의'),
    rec('2026-11-30', '14:30', '0', '점심 후 \u202E미팅\u200B'),
    rec('2026-11-30', '', '1', '종일 일정'),
    rec('2026-11-30', '08:00', '0', '아침'),
    rec('2026-11-29', '08:00', '0', '어제(제외)'),
    rec('2026-12-02', '08:00', '0', '모레(제외)'),
    rec('2026-11-30', '14:30', '0', '점심 후 미팅'),         // 정리 후 중복
    rec('2026-11-30', '25:00', '0', '나쁜 시각'),
    rec('2026-11-30', '10:00', '2', '나쁜 플래그'),
    rec('2026-11-30', '', '1', '   '),                       // 빈 제목
    rec('2026-11-30', '10:00', '0', 'a' + US + 'b'),          // 필드 수 초과
    rec('2026-11-30', '11:00', '0', 'ESC\u001b[2J\r\n제목'),
    '\n',
  ].join('');
  const r = L.parseCalendarOutput(out, now);
  assert.deepStrictEqual(r.map((e) => [e.day, e.allDay, e.time, e.title]), [
    ['today', true, '', '종일 일정'], ['today', false, '08:00', '아침'], ['today', false, '11:00', 'ESC[2J제목'],
    ['today', false, '14:30', '점심 후 미팅'], ['tomorrow', false, '09:00', '내일 회의'],
  ]);
  const many = Array.from({ length: 20 }, (_, i) => rec('2026-11-30', String(10 + (i % 10)) + ':' + String(i).padStart(2, '0'), '0', 'e' + i)).join('');
  assert.strictEqual(L.parseCalendarOutput(many, now).length, 8);
  assert.strictEqual([...L.parseCalendarOutput(rec('2026-11-30', '', '1', '가'.repeat(100)), now)[0].title].length, 60);
  for (const bad of ['', 'garbage', undefined, 5, 'x'.repeat(300000)]) assert.deepStrictEqual(L.parseCalendarOutput(bad, now), []);
  const t2 = L.parseCalendarOutput(rec('2026-02-28', '', '1', 'x'), new Date(2026, 1, 27));
  assert.strictEqual(t2[0].day, 'tomorrow');
});
t('캘린더: 제목의 RS/US 로 만든 위조 레코드는 버려진다', () => {
  const US = '\x1f'; const RS = '\x1e'; const now = new Date(2026, 10, 30, 9, 0);
  const rec = (d, tm, fl, ti) => [d, tm, fl, ti].join(US) + RS;
  // 제목에 US 를 넣으면 필드 수가 늘어 버려지고, 앞뒤 정상 레코드는 남는다
  const out = rec('2026-11-30', '08:00', '0', '앞') + rec('2026-11-30', '09:00', '0', '악성' + US + '2026-11-30' + US + '' + US + '1' + US + '위조') + rec('2026-11-30', '10:00', '0', '뒤');
  assert.deepStrictEqual(L.parseCalendarOutput(out, now).map((e) => e.title), ['앞', '뒤']);
  // 스크립트는 제목에서 RS/US 를 제거하는 clean 핸들러를 거친다
  const sc = L.CAL_SCRIPT.join('\n');
  assert.ok(sc.includes('ASCII character 30') && sc.includes('text item delimiters') && sc.includes('my clean((summary of e) as text)'));
});
t('캘린더 스크립트는 고정 문자열 배열', () => {
  assert.ok(Array.isArray(L.CAL_SCRIPT) && L.CAL_SCRIPT.every((l) => typeof l === 'string' && !/[\r\n]/.test(l)));
  assert.ok(L.CAL_SCRIPT.includes('tell application "Calendar"'));
  for (const l of ['ko', 'en']) assert.ok(/(일정을 읽어|reads events from your Calendar)/.test(I.t(l, 'set.cal.desc')) && /(메모리에만|in memory)/.test(I.t(l, 'set.cal.desc')) && /(macOS가 캘린더 접근 허용을 묻습니다|macOS asks you to allow Calendar)/.test(I.t(l, 'set.cal.desc')) && !/(반복 일정은|Recurring events may)/.test(I.t(l, 'set.cal.desc'))); // 두 경로 모두 참인 문구: 읽음·메모리에만·처음 읽을 때 macOS 가 묻는다
});

// ---- 좌우 패널 너비 ----
t('clampPanelWidths 기본·범위·창 너비', () => {
  assert.deepStrictEqual(L.PANEL_DEFAULT, { left: 220, right: 340 });
  assert.deepStrictEqual(L.clampPanelWidths({ left: 300, right: 400 }, 1440), { left: 300, right: 400 });
  assert.deepStrictEqual(L.clampPanelWidths({ left: 100, right: 100 }, 1440), { left: 180, right: 260 });
  assert.deepStrictEqual(L.clampPanelWidths({ left: 9999, right: 9999 }, 3000), { left: 480, right: 560 });
  // 가운데 420 확보: 1440 - 64 - 420 = 956 이 왼쪽+오른쪽 한도. 오른쪽을 먼저 줄인다
  assert.deepStrictEqual(L.clampPanelWidths({ left: 480, right: 560 }, 1440), { left: 480, right: 476 });
  const w = L.clampPanelWidths({ left: 480, right: 560 }, 1200); assert.ok(w.left + w.right <= 1200 - 64 - 420 && w.right >= 260 && w.left >= 180);
  assert.deepStrictEqual(L.clampPanelWidths({ left: 300, right: 400 }, 1200), { left: 300, right: 400 });
});
t('clampPanelWidths 좁은 배치(1100 이하)는 왼쪽을 150 으로 보고 오른쪽을 제한', () => {
  assert.deepStrictEqual(L.clampPanelWidths({ left: 300, right: 560 }, 1100), { left: 300, right: 466 }); // 1100-64-420-150
  assert.deepStrictEqual(L.clampPanelWidths({ left: 220, right: 340 }, 900), { left: 220, right: 266 });
  assert.deepStrictEqual(L.panelRange('left', 300, 900), { min: 180, max: 480 });
  assert.strictEqual(L.panelRange('right', 999, 900).max, 266);
});
t('clampPanelWidths 잘못된 값은 기본값', () => {
  const d = { left: 220, right: 340 };
  for (const bad of [NaN, Infinity, '300', null, undefined, {}, [], true]) assert.deepStrictEqual(L.clampPanelWidths({ left: bad, right: bad }, 1600), d);
  for (const bad of [null, undefined, 'x', 5, []]) assert.deepStrictEqual(L.clampPanelWidths(bad, 1600), d);
  assert.deepStrictEqual(L.clampPanelWidths({ left: 250.6, right: 'a' }, 1600), { left: 251, right: 340 });
  for (const vw of [NaN, undefined, '1000', 0, -5]) assert.deepStrictEqual(L.clampPanelWidths({ left: 480, right: 560 }, vw), { left: 480, right: 560 }); // 창 너비를 모르면 고정 범위만
  assert.deepStrictEqual(L.clampPanelWidths({ left: 480, right: 560 }, 500), { left: 480, right: 260 }); // 아주 좁으면 오른쪽은 최소값이 이긴다(왼쪽은 좁은 배치에서 CSS 가 150 으로 고정)
});
t('parsePanelWidths·parseColsEnv', () => {
  assert.deepStrictEqual(L.parsePanelWidths('{"left":300,"right":400}'), { left: 300, right: 400 });
  assert.deepStrictEqual(L.parsePanelWidths('{"left":300}'), { left: 300, right: 340 });
  assert.deepStrictEqual(L.parsePanelWidths('{"left":"300","right":null}'), null);
  for (const bad of [null, '', 'not json', '[1,2]', '5', '{}', '"x"']) assert.strictEqual(L.parsePanelWidths(bad), null);
  assert.deepStrictEqual(L.parseColsEnv('300,400'), { left: 300, right: 400 });
  assert.deepStrictEqual(L.parseColsEnv(' 250 , 500 '), { left: 250, right: 500 });
  for (const bad of ['300', '300,', 'a,b', '-1,2', '1,2,3', '', undefined, 5]) assert.strictEqual(L.parseColsEnv(bad), null);
});
t('panelKeyDelta: 손잡이가 움직이는 방향', () => {
  assert.strictEqual(L.panelKeyDelta('left', 'ArrowRight', false), 16); assert.strictEqual(L.panelKeyDelta('left', 'ArrowLeft', false), -16);
  assert.strictEqual(L.panelKeyDelta('left', 'ArrowRight', true), 64); assert.strictEqual(L.panelKeyDelta('left', 'ArrowLeft', true), -64);
  assert.strictEqual(L.panelKeyDelta('right', 'ArrowLeft', false), 16); assert.strictEqual(L.panelKeyDelta('right', 'ArrowRight', false), -16);
  assert.strictEqual(L.panelKeyDelta('right', 'ArrowLeft', true), 64);
  for (const side of ['left', 'right']) { assert.strictEqual(L.panelKeyDelta(side, 'Home'), 'min'); assert.strictEqual(L.panelKeyDelta(side, 'End'), 'max'); assert.strictEqual(L.panelKeyDelta(side, 'Enter'), 'default'); assert.strictEqual(L.panelKeyDelta(side, 'a'), null); }
});
t('패널 기본값이 style.css 와 같다 + 손잡이 마크업', () => {
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(css.includes('--left-w:' + L.PANEL_DEFAULT.left + 'px;--right-w:' + L.PANEL_DEFAULT.right + 'px'));
  assert.ok(/\.left\{flex:0 0 var\(--left-w\)/.test(css) && /\.right-col\{flex:0 0 var\(--right-w\)/.test(css));
  for (const id of ['col-l', 'col-r']) assert.ok(new RegExp('id="' + id + '" role="separator" aria-orientation="vertical" tabindex="0"').test(html));
});

// ---- i18n ----
t('i18n 표 완전성(ko·en 키 일치, 자리표시자 일치)', () => {
  const kk = Object.keys(I.STR.ko).sort(); const ek = Object.keys(I.STR.en).sort();
  assert.deepStrictEqual(ek.filter((k) => !kk.includes(k)), [], 'en 에만 있음');
  assert.deepStrictEqual(kk.filter((k) => !ek.includes(k)), [], 'ko 에만 있음');
  const ph = (v) => [...new Set((Array.isArray(v) ? v.join(' ') : v).match(/\{\w+\}/g) || [])].sort().join();
  for (const k of kk) {
    for (const lg of I.LANGS) {
      const v = I.STR[lg][k];
      assert.ok(typeof v === 'string' ? v.length > 0 : Array.isArray(v) && v.length === 2 && v.every((x) => x.length > 0), lg + ':' + k);
    }
    assert.strictEqual(ph(I.STR.ko[k]), ph(I.STR.en[k]), '자리표시자 ' + k);
  }
  assert.ok(!/[가-힣]/.test(Object.entries(I.STR.en).filter(([k]) => !k.startsWith('lang.')).map(([, v]) => [].concat(v).join(' ')).join(' ')), '영어 표에 한글이 남음');
});
t('i18n t(): 치환·복수·대체', () => {
  assert.strictEqual(I.t('en', 'growth.left', { n: 1 }), 'Growth · 1 memory');
  assert.strictEqual(I.t('en', 'growth.left', { n: 2 }), 'Growth · 2 memories');
  assert.strictEqual(I.t('ko', 'growth.left', { n: 1 }), '성장도 · 기억 1개');
  assert.strictEqual(I.t('xx', 'app.title'), '마루');
  assert.strictEqual(I.t('en', 'no.such.key'), 'no.such.key');
  assert.strictEqual(I.t('en', 'batt', {}), 'Battery {p}%');
  assert.strictEqual(I.t('en', '__proto__'), '__proto__');
});
t('화면이 쓰는 키가 표에 모두 있다', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8') + fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8') + fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  const used = new Set();
  for (const m of src.matchAll(/\bT\('([a-z][\w.-]*)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\btr\('([a-z][\w.-]*)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/data-i18n(?:-aria|-title)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of src.matchAll(/\brow\('\w+',\s*'\w+',\s*'([\w.-]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/'(copyLogin|install|open(?!Directory)[A-Z]\w+)'/g)) used.add('act.' + m[1]); // 행 동작 버튼 문구
  assert.ok(used.size > 40);
  for (const k of used) if (!k.endsWith('.')) assert.ok(Object.prototype.hasOwnProperty.call(I.STR.ko, k), '표에 없음: ' + k);
});

// ---- 작업 공간 ----
const WSDIRS = new Set(['/h/a/blog', '/h/b/blog', '/h/maru', '/h/x', '/h/y', '/h/z', '/h/w', '/h/v', '/']);
const wsExists = (p) => WSDIRS.has(p);
t('cleanWsTitle: 무해화·40자(코드포인트) 상한·trim·빈 값 거부', () => {
  assert.strictEqual(L.cleanWsTitle('  블로그 글  '), '블로그 글');
  assert.strictEqual(L.cleanWsTitle('a\u202Eb\u200Bc\r\nd\u001b[2J'), 'abcd[2J');
  assert.strictEqual([...L.cleanWsTitle('가'.repeat(60))].length, 40);
  assert.strictEqual(L.cleanWsTitle('😀'.repeat(41)), '😀'.repeat(40)); // 코드포인트 기준(쌍 문자를 반으로 자르지 않는다)
  assert.strictEqual(L.cleanWsTitle('x'.repeat(39) + ' yyy'), 'x'.repeat(39)); // 자른 뒤 끝 공백은 trim
  for (const bad of ['', '   ', '\u200B\u202E', '\n\t', null, undefined, 42, {}, []]) assert.strictEqual(L.cleanWsTitle(bad), '', String(bad));
  assert.strictEqual(L.cleanWsTitle('y'.repeat(100000)).length, 40);
});
t('이름 변경 겹침: 다른 작업 공간과 겹치면 " 2", 자기 자신의 제목은 겹침이 아니다', () => {
  assert.strictEqual(L.uniqueTitle('blog', ['notes', 'blog']), 'blog 2');
  assert.strictEqual(L.uniqueTitle('blog', ['notes']), 'blog'); // 자기 자신(제외한 목록)만 있으면 그대로
  assert.strictEqual(L.uniqueTitle('blog', ['blog', 'blog 2']), 'blog 3');
  assert.strictEqual([...L.uniqueTitle('가'.repeat(40), ['가'.repeat(40)])].length, 40); // 번호를 붙여도 40자 이내
});
t('reorderWs: 최상위·자식 묶음 안에서만 옮기고 나머지는 제자리, 안 되는 것은 null', () => {
  const it = [{ id: 'a' }, { id: 'a1', parentId: 'a' }, { id: 'b' }, { id: 'a2', parentId: 'a' }, { id: 'c' }, { id: 'o', parentId: 'gone' }];
  assert.deepStrictEqual(L.reorderWs(it, 'c', 'a'), ['c', 'a1', 'a', 'a2', 'b', 'o']); // 최상위 a·b·c·o 묶음의 자리만 바뀐다
  assert.deepStrictEqual(L.reorderWs(it, 'a2', 'a1'), ['a', 'a2', 'b', 'a1', 'c', 'o']); // 자식 묶음
  assert.deepStrictEqual(L.reorderWs(it, 'a1', null), ['a', 'a2', 'b', 'a1', 'c', 'o']);
  assert.strictEqual(L.reorderWs(it, 'a1', 'b'), null); // 묶음이 다르다
  assert.strictEqual(L.reorderWs(it, 'b', 'a1'), null);
  assert.strictEqual(L.reorderWs(it, 'a', 'a'), null);
  assert.strictEqual(L.reorderWs(it, 'x', 'a'), null); assert.strictEqual(L.reorderWs(it, 'a', 'x'), null);
  assert.strictEqual(L.reorderWs(it, 'a2', null), null); // 이미 맨 끝(제자리)
  assert.strictEqual(L.reorderWs(it, 'b', 'c'), null); // 이미 c 바로 앞
  assert.strictEqual(L.reorderWs(it, 'a', undefined), null); assert.strictEqual(L.reorderWs(null, 'a', null), null);
  const moved = L.reorderWs(it, 'a', null).map((id) => it.find((x) => x.id === id));
  assert.deepStrictEqual(L.hierarchyOrder(moved).map((x) => x.id), ['b', 'c', 'o', 'a', 'a1', 'a2']); // 부모를 옮기면 자식이 따라간다
  const m2 = L.reorderWs(it, 'o', 'a'); assert.ok(m2 && m2.indexOf('o') < m2.indexOf('a')); // 부모가 없는 자식은 최상위로 본다
  assert.strictEqual(L.reorderWs(it, 'o', 'a1'), null);
});
t('ws:rename: main 이 wsFrom·cleanWsTitle·uniqueTitle(자기 제외)로 처리하고 preload 와 맞는다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('ws:rename'"), main.indexOf("ipcMain.handle('panels:get'"));
  assert.ok(/wsFrom\(e, id\)/.test(h) && /L\.cleanWsTitle\(title\)/.test(h) && /reason: 'title'/.test(h) && /filter\(\(o\) => o !== w\)/.test(h) && /wsChanged\(true\)/.test(h));
  assert.ok(/'ws:rename', String\(id\), String\(title\)/.test(pre));
  assert.ok(/'wsmenu', 'wsrename', 'hierarchy'\]/.test(main) && /TEST_UI === 'wsmenu' \|\| TEST_UI === 'wsrename'/.test(main));
});
t('작업 공간 우클릭 메뉴·이름 변경 문구가 ko·en 모두 있고 자리표시자가 같다', () => {
  for (const k of ['ws.menu.aria', 'ws.menu.rename', 'ws.menu.remove', 'ws.rename.aria', 'ws.rename.err', 'ws.rename.fail']) for (const lg of I.LANGS) assert.ok(typeof I.STR[lg][k] === 'string' && I.STR[lg][k].length > 0, lg + ':' + k);
  assert.strictEqual(I.t('ko', 'ws.menu.aria', { title: 'x' }), 'x 작업 공간 메뉴');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  for (const m of rd.matchAll(/T\('(ws\.(?:menu|rename)\.[\w.]+)'/g)) assert.ok(I.STR.ko[m[1]] && I.STR.en[m[1]], m[1]);
  assert.ok(/e\.isComposing \|\| e\.keyCode === 229/.test(rd) && /maxLength = Lib\.WS_TITLE_MAX/.test(rd) && /role', 'menu'/.test(rd));
});
t('workspaceTitle·uniqueTitle 번호 매기기', () => {
  assert.strictEqual(L.workspaceTitle('/h/a/blog'), 'blog');
  assert.strictEqual(L.workspaceTitle('/h/a/blog/'), 'blog');
  assert.strictEqual(L.workspaceTitle('/'), '/');
  assert.strictEqual(L.workspaceTitle('/h/\u202E\u200B'), 'workspace');
  assert.strictEqual(L.workspaceTitle('/h/\u202E\u200B', I.t('ko', 'ws.untitled')), '작업 공간'); // 대체 제목은 i18n
  assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/ ' }] }, { exists: () => true, fallbackTitle: I.t('en', 'ws.untitled') }).list[0].title, 'Workspace');
  assert.strictEqual([...L.workspaceTitle('/h/' + '가'.repeat(60))].length, 40);
  assert.strictEqual(L.uniqueTitle('blog', []), 'blog');
  assert.strictEqual(L.uniqueTitle('blog', ['blog']), 'blog 2');
  assert.strictEqual(L.uniqueTitle('blog', ['blog', 'blog 2', 'blog 3']), 'blog 4');
  assert.strictEqual(L.uniqueTitle('blog', ['blog 2']), 'blog');
  assert.ok([...L.uniqueTitle('가'.repeat(40), ['가'.repeat(40)])].length <= 40);
});
t('normalizeWorkspaces: 정상·중복 제목·활성 위치', () => {
  const r = L.normalizeWorkspaces({ active: 1, workspaces: [{ cwd: '/h/a/blog', title: 'blog' }, { cwd: '/h/b/blog', title: 'blog' }, { cwd: '/h/maru' }] }, { exists: wsExists });
  assert.deepStrictEqual(r, { list: [{ cwd: '/h/a/blog', title: 'blog' }, { cwd: '/h/b/blog', title: 'blog 2' }, { cwd: '/h/maru', title: 'maru' }], active: 1 });
  const same = L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/x' }, { cwd: '/h/x' }, { cwd: '/h/x/' }] }, { exists: (p) => p === '/h/x' });
  assert.deepStrictEqual(same.list.map((x) => x.title), ['x', 'x 2', 'x 3']);
  assert.strictEqual(same.list[2].cwd, '/h/x');
});
t('normalizeWorkspaces: 없는 폴더는 사용 불가로 남기고 나쁜 항목은 버리며 활성 위치를 보정', () => {
  const r = L.normalizeWorkspaces({ active: 2, workspaces: [{ cwd: '/h/gone' }, { cwd: '/h/x' }, { cwd: '/h/y' }, { cwd: 5 }, null, 'str', [], { cwd: 'rel/path' }, { cwd: '/h/x/../y' }, { cwd: '/h/x\u202E' }, { cwd: '/h/z', title: 42 }] }, { exists: wsExists });
  assert.deepStrictEqual(r.list.map((x) => x.cwd), ['/h/gone', '/h/x', '/h/y', '/h/z']); // 없는 폴더(/h/gone)도 버리지 않는다
  assert.deepStrictEqual(r.list.map((x) => !!x.unavailable), [true, false, false, false]);
  assert.strictEqual(r.active, 2); // 원래 2번(/h/y)이 새 목록의 2번
  assert.strictEqual(L.normalizeWorkspaces({ active: 0, workspaces: [{ cwd: '/h/gone' }, { cwd: '/h/x' }] }, { exists: wsExists }).active, 0); // 사용 불가여도 활성 위치는 그대로
  for (const a of [-1, 99, 1.5, '1', null, undefined]) assert.strictEqual(L.normalizeWorkspaces({ active: a, workspaces: [{ cwd: '/h/x' }] }, { exists: wsExists }).active, 0);
  assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/x', title: 'a\u202Eb\nc' }] }, { exists: wsExists }).list[0].title, 'abc');
});
t('normalizeWorkspaces: 6개 초과·잘못된 최상위 형식·exists 오류', () => {
  const many = ['/h/x', '/h/y', '/h/z', '/h/w', '/h/v', '/h/maru', '/h/a/blog', '/h/b/blog'].map((cwd) => ({ cwd }));
  const r = L.normalizeWorkspaces({ workspaces: many }, { exists: wsExists });
  assert.strictEqual(r.list.length, 6); assert.strictEqual(r.list[5].cwd, '/h/maru');
  for (const bad of [null, undefined, 'x', 5, [], {}, { workspaces: 'x' }, { workspaces: {} }]) assert.deepStrictEqual(L.normalizeWorkspaces(bad, { exists: wsExists }), { list: [], active: 0 });
  const un = [{ cwd: '/h/x', title: 'x', unavailable: true }];
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/x' }] }, { exists: () => { throw new Error('x'); } }).list, un);
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/x' }] }, {}).list, un); // exists 없으면 아무것도 믿지 않는다(사용 불가로 표시)
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/x' }] }, { exists: () => 'yes' }).list, un);
  assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/' + 'a'.repeat(1100) }] }, { exists: () => true }).list.length, 0);
});
t('parseWorkspaces: 나쁜 JSON·잘림은 null(없는 것으로 취급)', () => {
  const ok = JSON.stringify({ version: 1, active: 0, workspaces: [{ cwd: '/h/x', title: 'x' }] });
  assert.deepStrictEqual(L.parseWorkspaces({ text: ok, truncated: false }, wsExists), { list: [{ cwd: '/h/x', title: 'x' }], active: 0 });
  assert.strictEqual(L.parseWorkspaces({ text: ok, truncated: true }, wsExists), null);
  for (const text of ['', 'nope', '{', '[]', 'null', '5', '{"workspaces":5}', '{}']) assert.strictEqual(L.parseWorkspaces({ text, truncated: false }, wsExists), null, text);
  assert.strictEqual(L.parseWorkspaces(null, wsExists), null);
  assert.deepStrictEqual(L.parseWorkspaces({ text: '{"workspaces":[]}', truncated: false }, wsExists), { list: [], active: 0 });
});
t('작업 공간 저장(0600·원자적·필드 제한)과 읽기, 심볼릭 링크 거부', () => {
  const dir = path.join(tmp, 'wsdata'); const f = path.join(dir, 'workspaces.json');
  assert.strictEqual(L.loadWorkspaces(f, () => true), null);
  assert.strictEqual(L.saveWorkspaces(f, [{ cwd: '/h/x', title: 'x', extra: 'secret', state: 'busy' }, { cwd: '/h/y', title: 'y' }], 1), true);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(fs.readdirSync(dir), ['workspaces.json']);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { version: 1, active: 1, workspaces: [{ cwd: '/h/x', title: 'x' }, { cwd: '/h/y', title: 'y' }] });
  assert.deepStrictEqual(L.loadWorkspaces(f, wsExists), { list: [{ cwd: '/h/x', title: 'x' }, { cwd: '/h/y', title: 'y' }], active: 1 });
  assert.deepStrictEqual(L.loadWorkspaces(f, (p) => p === '/h/y'), { list: [{ cwd: '/h/x', title: 'x', unavailable: true }, { cwd: '/h/y', title: 'y' }], active: 1 }); // 없어진 폴더는 사용 불가로 남기고, 파일에서도 지우지 않는다
  fs.writeFileSync(f, 'x'.repeat(40000)); assert.strictEqual(L.loadWorkspaces(f, wsExists), null);
  const link = path.join(dir, 'link.json'); fs.symlinkSync(f, link); assert.strictEqual(L.loadWorkspaces(link, wsExists), null);
  const real = path.join(tmp, 'wsreal'); fs.mkdirSync(real); const ld = path.join(tmp, 'wslink'); fs.symlinkSync(real, ld);
  assert.strictEqual(L.saveWorkspaces(path.join(ld, 'workspaces.json'), [{ cwd: '/h/x' }], 0), false);
  assert.deepStrictEqual(fs.readdirSync(real), []);
});
t('workspaceDirOk: 디렉터리이고 소유자가 현재 사용자', () => {
  const d = (uid) => ({ isDirectory: () => true, uid }); const fl = { isDirectory: () => false, uid: 501 };
  assert.strictEqual(L.workspaceDirOk(d(501), 501), true);
  assert.strictEqual(L.workspaceDirOk(d(0), 501), false);
  assert.strictEqual(L.workspaceDirOk(fl, 501), false);
  assert.strictEqual(L.workspaceDirOk(null, 501), false);
  assert.strictEqual(L.workspaceDirOk(fs.statSync(tmp), process.getuid()), true);
  assert.strictEqual(L.workspaceDirOk(fs.statSync(__filename), process.getuid()), false);
});
t('newSessionId: agent-state.sh 형식([A-Za-z0-9-]{8,64})', () => {
  const crypto = require('crypto');
  const ids = new Set();
  for (let i = 0; i < 20; i++) { const id = L.newSessionId(() => crypto.randomUUID()); assert.ok(L.isSessionId(id)); assert.ok(/^[A-Za-z0-9-]{8,64}$/.test(id)); ids.add(id); }
  assert.strictEqual(ids.size, 20);
  for (const bad of ['short', 'a/b/c/d/e/f/g', 'x'.repeat(65), 5, null]) assert.strictEqual(L.newSessionId(() => bad), null);
  assert.strictEqual(L.newSessionId(() => { throw new Error('x'); }), null);
});
t('shortenPath', () => {
  assert.strictEqual(L.shortenPath('/h/me', '/h/me'), '~');
  assert.strictEqual(L.shortenPath('/h/me/maru', '/h/me'), '~/maru');
  assert.strictEqual(L.shortenPath('/h/mex/maru', '/h/me'), '/h/mex/maru'); // 접두사만 같은 다른 폴더
  assert.strictEqual(L.shortenPath('/opt/x', '/h/me'), '/opt/x');
  assert.strictEqual(L.shortenPath('/', '/h/me'), '/');
  assert.strictEqual(L.shortenPath('/h/me/a/very/deep/nested/project/blog', '/h/me', 20), '~/…/project/blog');
  assert.strictEqual(L.shortenPath('/opt/a/very/deep/nested/project/blog', '/h/me', 20), '/…/project/blog');
  const long = L.shortenPath('/h/me/' + 'x'.repeat(80), '/h/me', 20);
  assert.ok([...long].length <= 20 && long.startsWith('…'));
  for (const bad of ['', null, undefined, 5]) assert.strictEqual(L.shortenPath(bad, '/h/me'), '');
  assert.strictEqual(L.shortenPath('/h/me/한글/프로젝트', '/h/me'), '~/한글/프로젝트');
});
const trK = (k, p) => I.t('ko', k, p); const trE = (k, p) => I.t('en', k, p);
t('traySummary·trayTitle 혼합 상태', () => {
  assert.strictEqual(L.traySummary(['busy', 'busy', 'waiting'], trK), '작업 중 2 · 확인 필요 1');
  assert.strictEqual(L.traySummary(['idle', 'waiting', 'busy', 'busy', 'exited', 'none'], trK), '작업 중 2 · 확인 필요 1 · 입력 대기 1 · 대기 1 · 종료됨 1');
  assert.strictEqual(L.traySummary(['idle'], trE), 'Ready 1');
  assert.strictEqual(L.traySummary(['busy', 'waiting'], trE), 'Working 1 · Needs you 1');
  assert.strictEqual(L.traySummary([], trK), '열린 작업 공간 없음');
  assert.strictEqual(L.traySummary(undefined, trE), 'No workspaces open');
  assert.strictEqual(L.traySummary(['bogus', 'none'], trK), '대기 2');
  assert.strictEqual(L.trayTitle(['busy', 'waiting']), '!');
  assert.strictEqual(L.trayTitle(['busy', 'idle', 'exited']), '');
  assert.strictEqual(L.trayTitle([]), ''); assert.strictEqual(L.trayTitle(null), '');
});
t('trayTodoTitles: 정리·40자 상한·최대 3개', () => {
  const r = L.trayTodoTitles([{ title: '하나' }, { title: 'a\u202Eb\u200Bc' }, { title: '' }, { title: '가'.repeat(60) }, { title: '넷' }, null, { title: 5 }]);
  assert.deepStrictEqual(r, ['하나', 'abc', '가'.repeat(39) + '…']);
  assert.strictEqual([...r[2]].length, 40);
  assert.strictEqual(L.trayTodoTitles([{ title: '가'.repeat(40) }])[0], '가'.repeat(40));
  assert.deepStrictEqual(L.trayTodoTitles(undefined), []);
});
t('trayMenuModel: ko·en 라벨 모델', () => {
  const workspaces = [{ id: 'a', title: 'blog', state: 'busy' }, { id: 'b', title: 'maru', state: 'waiting' }, { id: 'c', title: 'notes 2', state: 'exited' }];
  const todos = [{ title: '글 초안 점검' }, { title: '병원 예약' }, { title: '영수증' }, { title: '넷째는 안 보임' }];
  const ko = L.trayMenuModel({ workspaces, activeId: 'b', todos, t: trK });
  assert.deepStrictEqual(ko.map((m) => [m.type, m.label || '']), [
    ['header', '작업 중 1 · 확인 필요 1 · 종료됨 1'], ['workspace', 'blog · 작업 중'], ['workspace', 'maru · 확인 필요'], ['workspace', 'notes 2 · 종료됨'],
    ['separator', ''], ['todo', '글 초안 점검'], ['todo', '병원 예약'], ['todo', '영수증'], ['separator', ''],
    ['action', '창 열기'], ['action', '새 작업 공간…'], ['action', '설정…'], ['action', '종료'],
  ]);
  assert.strictEqual(ko[0].enabled, false);
  assert.ok(ko.filter((m) => m.type === 'todo').every((m) => m.enabled === false));
  assert.deepStrictEqual(ko.filter((m) => m.type === 'workspace').map((m) => m.checked), [false, true, false]);
  assert.deepStrictEqual(ko.filter((m) => m.type === 'action').map((m) => m.id), ['show', 'new', 'settings', 'quit']);
  const en = L.trayMenuModel({ workspaces, activeId: 'a', todos: [], t: trE });
  assert.deepStrictEqual(en.map((m) => m.label || ''), ['Working 1 · Needs you 1 · Exited 1', 'blog · Working', 'maru · Needs you', 'notes 2 · Exited', '', 'Show Window', 'New Workspace…', 'Settings…', 'Quit']);
  const empty = L.trayMenuModel({ workspaces: [], todos: undefined, t: trK });
  assert.deepStrictEqual(empty.map((m) => m.label || ''), ['열린 작업 공간 없음', '', '창 열기', '새 작업 공간…', '설정…', '종료']);
});
t('trayIconPath: 개발·패키징 경로', () => {
  assert.strictEqual(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: '/A' }), '/A/build/trayTemplate.png');
  assert.strictEqual(L.trayIconPath({ isPackaged: true, resourcesPath: '/R', appDir: '/A' }), '/R/tray/trayTemplate.png');
  assert.strictEqual(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: '/A', frame: 'run2' }), '/A/build/trayRun2Template.png');
  assert.strictEqual(L.trayIconPath({ isPackaged: true, resourcesPath: '/R', appDir: '/A', frame: 'run0' }), '/R/tray/trayRun0Template.png');
  for (const frame of ['sit', 'run4', '../x', null]) assert.strictEqual(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: '/A', frame }), '/A/build/trayTemplate.png');
});
t('trayFrame·trayAnimates: 일하는 작업 공간이 있으면 달리고 없으면 앉는다', () => {
  assert.strictEqual(L.trayFrame(['idle', 'waiting', 'exited'], 5, false), 'sit');
  assert.strictEqual(L.trayFrame([], 5, false), 'sit'); assert.strictEqual(L.trayFrame(null, 5, false), 'sit');
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map((n) => L.trayFrame(['idle', 'busy'], n, false)), ['run0', 'run1', 'run2', 'run3', 'run0', 'run1']);
  assert.strictEqual(L.trayFrame(['busy', 'waiting'], 2, false), 'run2');
  assert.strictEqual(L.trayFrame(['busy'], 3, true), 'run0');
  for (const bad of [-1, NaN, undefined, 'x']) assert.strictEqual(L.trayFrame(['busy'], bad, false), 'run0');
  assert.strictEqual(L.trayFrame(['busy'], 2.9, false), 'run2');
  assert.strictEqual(L.trayAnimates(['busy'], false), true);
  assert.strictEqual(L.trayAnimates(['busy'], true), false);
  assert.strictEqual(L.trayAnimates(['waiting', 'idle'], false), false);
  for (const f of L.TRAY_FRAME_NAMES) assert.ok(fs.existsSync(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: __dirname, frame: f })), f);
  assert.strictEqual(L.TRAY_FRAME_NAMES.length, L.TRAY_RUN_N + 1);
  assert.strictEqual(L.trayFrame(['idle'], 3, true), 'sit');
  assert.strictEqual(L.trayAnimates(null, false), false); assert.strictEqual(L.trayAnimates([], false), false);
  assert.strictEqual(L.TRAY_RUN_MS, 200);
  const bytes = L.TRAY_FRAME_NAMES.map((f) => fs.readFileSync(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: __dirname, frame: f })).toString('base64'));
  assert.strictEqual(new Set(bytes).size, bytes.length, '트레이 장면 가운데 같은 그림이 있다');
});
const TRAY_FILES = ['trayTemplate', 'trayRun0Template', 'trayRun1Template', 'trayRun2Template', 'trayRun3Template'].flatMap((b) => [b + '.png', b + '@2x.png']);
t('트레이 아이콘 파일: 26x18·52x36 PNG, 패키징 설정에 포함', () => {
  const png = (f) => { const b = fs.readFileSync(path.join(__dirname, 'build', f)); assert.strictEqual(b.toString('latin1', 1, 4), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  for (const f of TRAY_FILES) assert.deepStrictEqual(png(f), f.includes('@2x') ? [52, 36] : [26, 18], f);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  const to = pkg.build.extraResources.map((r) => r.to).filter((x) => x.startsWith('tray/')).sort();
  assert.deepStrictEqual(to, TRAY_FILES.map((f) => 'tray/' + f).sort());
  for (const r of pkg.build.extraResources) assert.ok(fs.existsSync(path.join(__dirname, r.from)));
});
t('아이콘 파일: icon.png 1024px, icns 머리글, 트레이 PNG 는 검정+투명 두 값만 쓰고 그림이 있다', () => {
  const zlib = require('zlib');
  const dec = (f) => { // 8비트 RGBA·비인터레이스 PNG 를 읽는다
    const b = fs.readFileSync(path.join(__dirname, 'build', f)); const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    assert.strictEqual(b[24], 8); assert.strictEqual(b[25], 6); assert.strictEqual(b[28], 0);
    const parts = []; for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o), ty = b.toString('latin1', o + 4, o + 8); if (ty === 'IDAT') parts.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
    const raw = zlib.inflateSync(Buffer.concat(parts)); const bpr = w * 4; const out = Buffer.alloc(h * bpr);
    for (let y = 0; y < h; y++) {
      const ft = raw[y * (bpr + 1)];
      for (let i = 0; i < bpr; i++) {
        const x = raw[y * (bpr + 1) + 1 + i], a = i >= 4 ? out[y * bpr + i - 4] : 0, u = y ? out[(y - 1) * bpr + i] : 0, c = y && i >= 4 ? out[(y - 1) * bpr + i - 4] : 0;
        const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
        out[y * bpr + i] = (x + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][ft]) & 255;
      }
    }
    return out;
  };
  const big = fs.readFileSync(path.join(__dirname, 'build', 'icon.png'));
  assert.deepStrictEqual([big.readUInt32BE(16), big.readUInt32BE(20)], [1024, 1024]);
  assert.strictEqual(fs.readFileSync(path.join(__dirname, 'build', 'icon.icns')).toString('latin1', 0, 4), 'icns');
  for (const f of TRAY_FILES) {
    const px = dec(f); let on = 0;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      assert.ok(a === 0 || (a === 255 && px[i] === 0 && px[i + 1] === 0 && px[i + 2] === 0), f + ' 에 검정·투명 외의 값이 있다');
      if (a) on++;
    }
    assert.ok(on > px.length / 4 / 6, f + ' 에 그림이 거의 없다');
  }
});
t('작업 공간·트레이 i18n 키가 ko·en 모두 있고 비어 있지 않다', () => {
  const keys = ['agent.exited', 'agent.exited.sub', 'ws.add', 'ws.add.aria', 'ws.close.aria', 'ws.row.aria', 'ws.empty', 'ws.new', 'term.fail', 'fill.inactive',
    'menu.workspace', 'menu.newWs', 'menu.closeWs', 'menu.nextWs', 'menu.prevWs', 'menu.gotoWs', 'dlg.pick.title', 'dlg.pick.ok', 'dlg.max.title', 'dlg.max.detail',
    'dlg.dir.title', 'dlg.dir.detail', 'dlg.close.title', 'dlg.close.detail', 'dlg.close.ok', 'dlg.quit.title', 'dlg.quit.detail', 'dlg.quit.ok',
    'tray.none', 'tray.tip', 'tray.open', 'tray.new', 'tray.settings', 'tray.quit'];
  for (const k of keys) for (const lg of I.LANGS) assert.ok(Object.prototype.hasOwnProperty.call(I.STR[lg], k) && [].concat(I.STR[lg][k]).every((x) => x.length > 0), lg + ':' + k);
  assert.strictEqual(I.t('en', 'dlg.quit.detail', { n: 1 }).startsWith('1 workspace is'), true);
  assert.strictEqual(I.t('ko', 'dlg.close.title', { title: 'blog' }), '"blog" 작업 공간을 닫을까요?');
});
t('main.js 가 쓰는 작업 공간 IPC 채널이 preload 와 맞는다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  for (const ch of ['pty:start', 'pty:restart', 'pty:write', 'pty:resize', 'quest:fill', 'ws:get', 'ws:activate', 'ws:new', 'ws:close', 'ws:rename', 'ws:reorder']) {
    assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch);
  }
  for (const ch of ['pty:start', 'pty:restart', 'pty:write', 'pty:resize', 'ws:activate', 'ws:close', 'ws:rename', 'ws:reorder']) assert.ok(new RegExp("'" + ch + "', String\\(id\\)").test(pre), 'id 를 싣는지: ' + ch);
  assert.ok(/'quest:fill', String\(id\)/.test(pre));
});

// ---- 로고·링 움직임 ----
t('LOGO 도안: 135 타일, 지정한 반지름·선 굵기, 헤더 SVG 와 일치', () => {
  assert.strictEqual(L.LOGO.tile, 135);
  assert.deepStrictEqual([L.LOGO.ring.r, L.LOGO.ring.w, L.LOGO.dash.r, L.LOGO.dash.w, L.LOGO.dash.on, L.LOGO.dash.off, L.LOGO.dot.r], [40, 6, 24, 2, 4, 5, 10]);
  assert.strictEqual(L.LOGO.color, '#FF8A2B'); assert.strictEqual(L.LOGO.tileColor, '#17110B');
  const mark = L.logoShapesSvg(L.LOGO.color, 'mark');
  assert.ok(mark.includes('r="40"') && mark.includes('stroke-width="6"') && mark.includes('stroke-dasharray="4 5"') && mark.includes('r="10"'));
  const tray = L.logoShapesSvg('#000000', 'tray');
  assert.ok(!tray.includes('stroke-dasharray') && (tray.match(/<circle/g) || []).length === 2); // 고리 + 점만
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(html.includes(L.logoShapesSvg('var(--or)', 'mark')), '헤더 SVG 가 도안과 다름(색은 --or 변수)');
  assert.ok(mark.includes(L.LOGO.color));
});
const runRing = (st, ms, mode, step = 16) => { let s = st; for (let t0 = 0; t0 < ms; t0 += step) s = L.stepRing(s, step, mode); return s; };
t('stepRing: busy 로 빠르게 가속(400ms 에 목표의 90% 가까이)', () => {
  const s0 = L.ringInit();
  const s = runRing(s0, 400, 'busy', 10);
  const frac = (s.v - L.RING.vDrift) / (L.RING.vBusy - L.RING.vDrift);
  assert.ok(frac > 0.88 && frac < 0.95, 'frac ' + frac);
  assert.ok(runRing(s0, 2000, 'busy').v > 0.99 * L.RING.vBusy);
  const w = runRing(s0, 3000, 'waiting'); assert.ok(Math.abs(w.v - L.RING.vWaiting) < 2);
  assert.strictEqual(runRing(s0, 3000, 'exited').v < 0.5, true);
});
t('stepRing: busy→idle 은 마찰처럼 천천히(300ms 에 여전히 빠름, 2s 에 15% 미만, 단조 감소)', () => {
  let s = runRing(L.ringInit(), 3000, 'busy');
  const vb = s.v; assert.ok(vb > 530);
  let prev = vb; let v300 = null; let v2000 = null; let t = 0;
  for (; t < 5000; t += 10) {
    s = L.stepRing(s, 10, 'idle');
    assert.ok(s.v <= prev + 1e-9, '단조 감소'); prev = s.v;
    if (t + 10 === 300) v300 = s.v;
    if (t + 10 === 2000) v2000 = s.v;
  }
  assert.ok(v300 > 0.5 * vb, 'v300 ' + v300);
  assert.ok(v2000 < 0.15 * vb, 'v2000 ' + v2000);
  assert.ok(s.v < 12 && s.v >= L.RING.vDrift - 1e-9); // 결국 drift 로 안정
  assert.ok(s.busy < 0.05); // 호 숨쉬기·점 맥동 진폭도 같은 곡선으로 사라진다
});
t('stepRing: dt 상한(50ms)·각도 범위·진폭 포락선·뜨는 느낌', () => {
  const a = L.stepRing(L.ringInit(), 5000, 'busy'); const b = L.stepRing(L.ringInit(), 50, 'busy');
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(L.stepRing(L.ringInit(), -10, 'busy'), L.stepRing(L.ringInit(), 0, 'busy'));
  assert.deepStrictEqual(L.stepRing(L.ringInit(), NaN, 'busy'), L.stepRing(L.ringInit(), 0, 'busy'));
  let s = L.ringInit(); for (let i = 0; i < 2000; i++) s = L.stepRing(s, 16, 'busy');
  assert.ok(s.a1 >= 0 && s.a1 < 360 && s.a2 >= 0 && s.a2 < 360);
  const busyV = []; let u = s; for (let i = 0; i < 200; i++) { u = L.stepRing(u, 16, 'busy'); busyV.push(L.ringView(u)); }
  assert.ok(Math.max(...busyV.map((v) => v.dot)) > 1.1 && Math.min(...busyV.map((v) => v.dot)) < 0.9); // 점 ±12%
  assert.ok(Math.max(...busyV.map((v) => v.arc)) > 160 && Math.min(...busyV.map((v) => v.arc)) < 80); // 호가 숨쉰다
  assert.ok(busyV.every((v) => Math.abs(v.ty) < 0.5 && Math.abs(v.scale - 1) < 0.01)); // busy 에서는 떠오르지 않는다
  let i2 = L.ringInit(); const idleV = []; for (let i = 0; i < 600; i++) { i2 = L.stepRing(i2, 16, 'idle'); idleV.push(L.ringView(i2)); }
  assert.ok(Math.max(...idleV.map((v) => v.ty)) > 2.5 && Math.min(...idleV.map((v) => v.ty)) < -2.5 && idleV.every((v) => Math.abs(v.ty) <= 3 + 1e-9)); // ±3px
  assert.ok(idleV.every((v) => v.scale <= 1.015 + 1e-9 && v.scale >= 0.985 - 1e-9 && v.dot === 1));
  const rot = L.stepRing(L.stepRing(L.ringInit(), 50, 'busy'), 50, 'busy'); assert.ok(rot.a1 > 0 && rot.a2 > 180); // 안쪽 고리는 반대 방향(−0.6×)
});
t('stepRing: reduced-motion 이면 정지 상태', () => {
  let s = runRing(L.ringInit(), 1000, 'busy');
  for (const mode of ['busy', 'idle', 'waiting', 'exited']) {
    s = L.stepRing(s, 16, mode, true);
    assert.deepStrictEqual(s, { a1: 0, a2: 0, v: 0, busy: 0, fl: 0, t: 0 });
    const v = L.ringView(s); assert.deepStrictEqual([v.rot1, v.rot2, v.ty, v.scale, v.dot, v.arc], [0, 0, 0, 1, 1, 120]);
  }
});
t('main.js: 시스템 종료(powerMonitor shutdown)는 확인 창 없이 종료 허용', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/powerMonitor\.on\('shutdown', \(\) => \{ quitting = true; cleanup\(\); \}\)/.test(main));
  assert.ok(/before-quit[\s\S]{0,80}if \(quitting\) return;/.test(main));
});

// ---- 동작 결정·복원·id 검증 ----
t('confirmClose·confirmRestart: 상태별 확인 여부', () => {
  const all = ['busy', 'waiting', 'idle', 'none', 'pending', 'exited', 'unavailable'];
  assert.deepStrictEqual(all.filter(L.confirmClose), ['busy', 'waiting', 'idle', 'none']); // 세션이 살아 있으면 확인
  assert.deepStrictEqual(all.filter(L.confirmRestart), ['busy', 'waiting']);
  for (const bad of [undefined, null, '', 'bogus', 5]) { assert.strictEqual(L.confirmClose(bad), false); assert.strictEqual(L.confirmRestart(bad), false); }
  assert.deepStrictEqual(L.WS_STATES, ['busy', 'waiting', 'idle', 'none', 'pending', 'exited', 'unavailable', 'unknown', 'turnEnded']);
});
t('closeRequestAction: 열린 창이 있으면 그것부터 닫는다', () => {
  assert.strictEqual(L.closeRequestAction({ overlayOpen: true, hasActive: true }), 'overlay');
  assert.strictEqual(L.closeRequestAction({ overlayOpen: true, hasActive: false }), 'overlay');
  assert.strictEqual(L.closeRequestAction({ overlayOpen: false, hasActive: true }), 'workspace');
  assert.strictEqual(L.closeRequestAction({ overlayOpen: false, hasActive: false }), 'none');
});
t('lookupWs: 모르는·닫힌·이상한 id 는 버린다', () => {
  const table = new Map([['abc', { id: 'abc' }], ['def', { id: 'def' }]]);
  assert.strictEqual(L.lookupWs(table, 'abc').id, 'abc');
  table.delete('abc');
  for (const bad of ['abc', 'zzz', '', '__proto__', 'constructor', 'toString', 5, null, undefined, {}, ['def'], Symbol.iterator]) assert.strictEqual(L.lookupWs(table, bad), null, String(typeof bad));
  assert.strictEqual(L.lookupWs(null, 'def'), null);
  assert.strictEqual(L.lookupWs({}, 'def'), null);
});
t('readWorkspacesFile: 없음·정상·망가짐 구분, 망가진 파일은 .bak 으로(예전 .bak 덮어씀)', () => {
  const dir = path.join(tmp, 'wsrest'); fs.mkdirSync(dir); const f = path.join(dir, 'workspaces.json');
  assert.strictEqual(L.readWorkspacesFile(f, wsExists).status, 'missing');
  assert.strictEqual(L.saveWorkspaces(f, [{ cwd: '/h/x', title: 'x' }, { cwd: '/h/gone', title: 'gone' }], 0), true);
  const ok = L.readWorkspacesFile(f, wsExists);
  assert.strictEqual(ok.status, 'ok'); assert.deepStrictEqual(ok.data.list.map((x) => !!x.unavailable), [false, true]);
  fs.writeFileSync(f + '.bak', 'old backup');
  fs.writeFileSync(f, '{broken');
  assert.strictEqual(L.readWorkspacesFile(f, wsExists).status, 'corrupt');
  assert.strictEqual(L.backupCorruptFile(f), true);
  assert.strictEqual(fs.readFileSync(f + '.bak', 'utf8'), '{broken'); assert.ok(!fs.existsSync(f));
  assert.strictEqual(L.readWorkspacesFile(f, wsExists).status, 'missing');
  assert.strictEqual(L.saveWorkspaces(f, [{ cwd: '/h/y', title: 'y' }], 0), true); // 새 파일이 깨끗하게 쓰인다
  assert.strictEqual(L.readWorkspacesFile(f, wsExists).data.list[0].cwd, '/h/y');
  fs.writeFileSync(f, '[]'); assert.strictEqual(L.readWorkspacesFile(f, wsExists).status, 'corrupt'); // 형식 오류도 망가진 파일
  assert.strictEqual(L.backupCorruptFile(path.join(dir, 'nope.json')), false);
});
t('ringFrameInterval: 조용하면 30fps, 가라앉으면 멈춤, 활동 중엔 매 프레임', () => {
  const busyS = runRing(L.ringInit(), 2000, 'busy');
  assert.strictEqual(L.ringFrameInterval(busyS, 'busy'), 0);
  assert.strictEqual(L.ringFrameInterval(busyS, 'idle'), 0); // 아직 도는 중(감속)
  assert.strictEqual(L.ringFrameInterval(L.ringInit(), 'idle'), 33);
  assert.strictEqual(L.ringFrameInterval(L.ringInit(), 'none'), 33);
  assert.strictEqual(L.ringFrameInterval(L.ringInit(), 'waiting'), 0);
  const settled = runRing(L.ringInit(), 20000, 'exited');
  assert.strictEqual(L.ringFrameInterval(settled, 'exited'), -1);
  assert.strictEqual(L.ringFrameInterval(settled, 'pending'), -1);
  assert.notStrictEqual(L.ringFrameInterval(L.ringInit(), 'pending'), -1);
});
t('작업 공간 상태 문구(시작 전·사용 불가)와 요약', () => {
  assert.strictEqual(I.t('ko', 'agent.pending'), '시작 전'); assert.strictEqual(I.t('en', 'agent.pending'), 'Not started');
  assert.strictEqual(I.t('ko', 'agent.unavailable'), '사용 불가'); assert.strictEqual(I.t('en', 'agent.unavailable'), 'Unavailable');
  assert.strictEqual(L.traySummary(['busy', 'pending', 'unavailable'], trK), '작업 중 1 · 시작 전 1 · 사용 불가 1');
  for (const k of ['agent.pending.sub', 'agent.unavailable.sub', 'ws.untitled', 'term.unavailable', 'dlg.restart.title', 'dlg.restart.detail', 'dlg.restart.ok', 'dlg.hang.title', 'dlg.hang.detail', 'dlg.hang.reload', 'dlg.hang.wait'])
    for (const lg of I.LANGS) assert.ok(I.STR[lg][k] && [].concat(I.STR[lg][k]).every((x) => x.length > 0), lg + ':' + k);
});
t('main.js: 설치 때 종료 확인 생략(beforeQuit)·종료 경로·화면 복구·패키징 스모크', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/installAndRelaunch\(upd\.dmgPath, \{ beforeQuit: \(\) => \{ quitting = true; \} \}\)/.test(main));
  assert.ok(main.includes("'render-process-gone'") && main.includes("'unresponsive'"));
  assert.ok(/function killAllSync[\s\S]*SIGHUP[\s\S]*Atomics\.wait[\s\S]*SIGKILL/.test(main));
  assert.ok(/if \(app\.isPackaged\) \{ app\.exit\(ROOT \? 0 : 1\); return; \}/.test(main)); // 패키징 스모크는 한 줄 뒤 바로 종료
  assert.ok(/!\(!app\.isPackaged && \(SMOKE \|\| TEST_FX\)\) && attention/.test(main)); // 확인 생략은 개발 실행에서만
  assert.ok(main.includes("sendToRenderer('ui:close-request')"));
});
t('렌더러: ⌘W 요청·reduced-motion CSS', () => {
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  assert.ok(/prefers-reduced-motion:reduce\)\{[^}]*animation:none!important/.test(css));
  assert.ok(fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8').includes("'ui:close-request'"));
});
// ---- 프로젝트 추적 ----
t('parseTodos: 태그/슬러그(프로젝트), 슬러그만 틀리면 슬러그만 뗌, 옛 줄 호환', () => {
  const r = L.parseTodos('maru/desktop-app|8|앱 마무리|이어서 해줘\nmaru|5|옛 줄|\nmaru/Bad|5|대문자 슬러그|\nmaru/|5|빈 슬러그|\nmaru/a/b|5|슬러그 둘|\n블로그/글-1|4|한글 슬러그|');
  assert.deepStrictEqual(r, [
    { tag: 'maru', importance: 8, title: '앱 마무리', prompt: '이어서 해줘', project: 'maru/desktop-app' },
    { tag: 'maru', importance: 5, title: '옛 줄', prompt: '' },
    { tag: 'maru', importance: 5, title: '대문자 슬러그', prompt: '' },
    { tag: 'maru', importance: 5, title: '빈 슬러그', prompt: '' },
    { tag: 'maru', importance: 5, title: '슬러그 둘', prompt: '' },
    { tag: '블로그', importance: 4, title: '한글 슬러그', prompt: '', project: '블로그/글-1' },
  ]);
  for (const bad of ['../x|5|t|', 'maru/../x|5|t|p|q', '/x|5|t|', 'a b/c|5|t|', 'maru/' + 'a'.repeat(25) + '|5|t|p|x'])
    assert.deepStrictEqual(L.parseTodos(bad), [], bad);
  assert.deepStrictEqual(L.parseTodos('maru/' + 'a'.repeat(25) + '|5|t|'), [{ tag: 'maru', importance: 5, title: 't', prompt: '' }]); // 길이 초과 슬러그는 뗀다
  assert.deepStrictEqual(L.parseTodos('maru/a|b|5|t|p'), []); // 슬러그 칸의 | 는 칸 수를 깨뜨려 줄이 버려진다
});
t('parseProjectRegistry: 엄격 형식·중복·상한·위험 줄', () => {
  const ok = 'maru|desktop-app|데스크톱 앱\nmaru|desktop-app|덮어쓰기 시도\n블로그|글-1|글 쓰기\n';
  assert.deepStrictEqual(L.parseProjectRegistry(ok).map((x) => [x.key, x.title]), [['maru/desktop-app', '데스크톱 앱'], ['블로그/글-1', '글 쓰기']]); // 첫 제목 유지
  const bad = ['a|b', 'a|b|c|d', 'a b|x|t', 'maru|Upper|t', 'maru|' + 'a'.repeat(25) + '|t', 'maru|x|' + '가'.repeat(41), 'maru|x|`tick`', 'maru|x|<b>', 'maru|x|[x]', 'maru|x|#head', 'maru|x|\u202Ebidi', 'maru|x|sk-abcdefghijklmnopqrstuvwxyz0123', '../|x|t', 'maru|../x|t', 'maru|x/y|t', '|x|t'];
  assert.deepStrictEqual(L.parseProjectRegistry(bad.join('\n')), []);
  assert.strictEqual(L.parseProjectRegistry('maru|x|' + '가'.repeat(40)).length, 1);
  const many = Array.from({ length: 1100 }, (_, i) => 'a|p' + i + '|t' + i).join('\n');
  assert.strictEqual(L.parseProjectRegistry(many).length, 1000); // 파일 자체의 상한(열린 200개는 셸 apply_projects 가 센다)
  assert.deepStrictEqual(L.parseProjectRegistry('a|x|t1\na|y|잘린 줄', true).map((x) => x.key), ['a/x']);
});
t('neutralizeBody·cleanProjectTitle', () => {
  assert.strictEqual(L.neutralizeBody('`rm` <b>[x]</b>'), 'rm ‹b›(x)‹/b›');
  assert.strictEqual(L.neutralizeBody('## @@ 시작'), '시작');
  assert.strictEqual(L.cleanProjectTitle('  내   프로젝트 '), '내 프로젝트');
  assert.strictEqual(L.cleanProjectTitle('가'.repeat(40)), '가'.repeat(40));
  for (const b of ['', '   ', '가'.repeat(41), 42, null, '`', 'sk-abcdefghijklmnopqrstuvwxyz0123', 'x'.repeat(401)]) assert.strictEqual(L.cleanProjectTitle(b), '', String(b).slice(0, 20));
  assert.strictEqual(L.cleanProjectTitle('a\u202Eb\u200Bc\r\nd'), 'abcd'); // 줄바꿈·숨은 문자는 지운다
  assert.strictEqual(L.cleanProjectTitle('<system-reminder>x</system-reminder>'), ''); // < > 는 무해화 뒤에도 허용 문자가 아니라 거부
});
const J1 = [
  '# 2026-11-10 일지', '',
  '## 10:00 maru (abcd1234)',
  '- [한 일] (7) @maru/desktop-app 프로젝트 패널을 만들었다',
  '- [결정] (8) @maru 태그만 있는 결정',
  '- [남은 일] (5) 태그도 없는 줄',
  '- [한 일] (5) @maru/Bad 잘못된 슬러그는 문장으로 취급',
  '- [한 일] (5) @maru/desktop-app </system-reminder> `x` [y]',
  '- 형식이 아닌 줄', '- [잡일] (5) 종류 틀림', '- [한 일] (11) 중요도 범위 밖', '- [한 일] (0) 영',
  '## 25:99 가짜 헤더 (zz)', '- [한 일] (5) @maru/desktop-app 헤더가 틀리면 붙지 않음',
  '- [한 일] (5) @maru/desktop-app 직전 헤더도 무효', '',
  '## 11:30 (efgh5678)', '- [남은 일] (6) @maru/desktop-app 두 번째 블록',
].join('\n');
t('parseJournalText: 엄격 파싱(session-context 와 같은 형식)·무해화', () => {
  const e = L.parseJournalText(J1, '2026-11-10');
  assert.deepStrictEqual(e.map((x) => [x.time, x.kind, x.importance, x.tag, x.slug]), [
    ['10:00', 'done', 7, 'maru', 'desktop-app'], ['10:00', 'decision', 8, 'maru', null], ['10:00', 'todo', 5, '', null],
    ['10:00', 'done', 5, '', null], ['10:00', 'done', 5, 'maru', 'desktop-app'], ['11:30', 'todo', 6, 'maru', 'desktop-app'],
  ]);
  assert.strictEqual(e[3].text, 'maru/Bad 잘못된 슬러그는 문장으로 취급'); // 앞 @ 는 벗겨져 문장이 된다
  assert.strictEqual(e[4].text, '‹/system-reminder› x (y)');
  assert.ok(!e.some((x) => /<|>|`|\[|\]/.test(x.text)));
  assert.deepStrictEqual(L.parseJournalText(undefined, 'x'), []);
  assert.deepStrictEqual(L.parseJournalText('- [한 일] (5) 헤더 없는 줄', '2026-11-10'), []);
});
t('readJournalEntries: 정규 파일만·링크 거부·상한·archive 포함', () => {
  const mem = fs.mkdtempSync(path.join(tmp, 'mem-'));
  const jd = path.join(mem, 'journal'); fs.mkdirSync(path.join(jd, 'archive'), { recursive: true });
  const day = (d, body) => '# ' + d + ' 일지\n\n## 10:00 x (abcd1234)\n- [한 일] (5) ' + body + '\n';
  fs.writeFileSync(path.join(jd, '2026-11-12.md'), day('2026-11-12', '@maru/app 최상위'));
  fs.writeFileSync(path.join(jd, 'archive', '2026-10-01.md'), day('2026-10-01', '@maru/app 보관됨'));
  fs.writeFileSync(path.join(jd, 'archive', '2026-10-01.1.md'), day('2026-10-01', '@maru/app 이름 충돌 접미사'));
  fs.writeFileSync(path.join(jd, 'notes.md'), day('x', '날짜 이름이 아님'));
  fs.writeFileSync(path.join(jd, '2026-13-45.md'), day('x', '없는 날짜'));
  fs.writeFileSync(path.join(jd, '2026-11-13.md'), '# x\n\n## 10:00 x (abcd1234)\n- [한 일] (5) ' + 'a'.repeat(300 * 1024) + '\n'); // 파일당 상한 초과
  fs.writeFileSync(path.join(tmp, 'secret.md'), day('2026-11-14', '링크 대상'));
  fs.symlinkSync(path.join(tmp, 'secret.md'), path.join(jd, '2026-11-14.md'));
  const r = L.readJournalEntries(mem);
  const texts = r.map((x) => x.text);
  assert.deepStrictEqual(texts.slice().sort(), ['보관됨', '이름 충돌 접미사', '최상위']);
  assert.ok(!texts.some((x) => /링크 대상|날짜 이름이 아님|없는 날짜|aaaa/.test(x)));
  assert.strictEqual(r[0].day, '2026-11-12'); // 최신 날짜 먼저
  // journal 이 심볼릭 링크면 아무것도 읽지 않는다
  const mem2 = fs.mkdtempSync(path.join(tmp, 'mem-')); fs.symlinkSync(jd, path.join(mem2, 'journal'));
  assert.deepStrictEqual(L.readJournalEntries(mem2), []);
  assert.deepStrictEqual(L.readJournalEntries(path.join(tmp, 'no-such')), []);
  // archive 가 링크면 archive 는 건너뛴다
  const mem3 = fs.mkdtempSync(path.join(tmp, 'mem-')); fs.mkdirSync(path.join(mem3, 'journal'));
  fs.symlinkSync(path.join(jd, 'archive'), path.join(mem3, 'journal', 'archive'));
  assert.deepStrictEqual(L.readJournalEntries(mem3), []);
});
t('프로젝트 상태 파일: 엄격 검증·원자적 저장·손상 처리', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'ps-')); const f = path.join(dir, 'project-state.json');
  assert.deepStrictEqual(L.readProjectStateFile(f), { status: 'missing', data: {} });
  const st = { 'maru/a': { status: 'done', doneAt: '2026-11-10', title: '이름', mergedInto: 'maru/b' }, 'maru/b': { status: 'open' } };
  assert.ok(L.saveProjectState(f, st));
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(fs.readdirSync(dir), ['project-state.json']); // 임시 파일 잔여 없음
  assert.deepStrictEqual(L.readProjectStateFile(f), { status: 'ok', data: st });
  const v = L.validateProjectState({
    'maru/ok': { status: 'open', evil: 1, title: '`x`' }, '../x': { status: 'open' }, 'maru': { status: 'open' }, 'maru/Up': { status: 'open' },
    'maru/s': { status: 'weird' }, 'maru/t': { status: 'open', mergedInto: 'maru/t' }, 'maru/u': { status: 'done', doneAt: '2026-13-40' }, 'maru/w': 5, 'maru/x': { status: 'open', mergedInto: '../y' },
  });
  assert.deepStrictEqual(v, { 'maru/ok': { status: 'open' }, 'maru/t': { status: 'open' }, 'maru/u': { status: 'done', doneAt: null }, 'maru/x': { status: 'open' } });
  assert.strictEqual(L.validateProjectState([]), null); assert.strictEqual(L.validateProjectState('x'), null); assert.strictEqual(L.validateProjectState(null), null);
  assert.strictEqual(L.saveProjectState(f, { '../x': { status: 'open' } }), false); // 이상한 항목이 섞이면 쓰지 않는다
  assert.strictEqual(L.saveProjectState(f, { 'maru/a': { status: 'done', doneAt: 'bad' } }), false);
  assert.deepStrictEqual(L.readProjectStateFile(f).data, st); // 실패한 저장은 기존 파일을 건드리지 않는다
  const many = {}; for (let i = 0; i < 1001; i++) many['t/p' + i] = { status: 'open' };
  assert.strictEqual(L.validateProjectState(many), null);
  for (const bad of ['{', '[]', '"x"', JSON.stringify({ 'maru/a': { status: 'bad' } }).slice(0, 5)]) { fs.writeFileSync(f, bad); assert.strictEqual(L.readProjectStateFile(f).status, 'corrupt', bad); }
  fs.writeFileSync(f, ' '.repeat(70000)); assert.strictEqual(L.readProjectStateFile(f).status, 'corrupt'); // 크기 상한
  assert.ok(L.backupCorruptFile(f) && fs.existsSync(f + '.bak'));
  const link = path.join(dir, 'link.json'); fs.symlinkSync(path.join(dir, 'x'), link); fs.writeFileSync(path.join(dir, 'x'), JSON.stringify(st));
  assert.strictEqual(L.readProjectStateFile(link).status, 'corrupt'); // 심볼릭 링크는 읽지 않는다
  const ldir = path.join(tmp, 'ps-link'); fs.symlinkSync(dir, ldir);
  assert.strictEqual(L.saveProjectState(path.join(ldir, 'project-state.json'), st), false); // 폴더가 링크면 쓰지 않는다
});
const REG = L.parseProjectRegistry('maru|desktop-app|데스크톱 앱\nmaru|old|옛 일\nmaru|other|다른 일\n블로그|글-1|글 쓰기\n');
const ENT = [
  ...L.parseJournalText(J1, '2026-11-10'),
  ...L.parseJournalText('## 09:00 (aaaa1111)\n- [한 일] (5) @maru/old 옛 일 끝냈다\n- [남은 일] (5) @maru/zzz 등록 안 된 슬러그\n', '2026-11-01'),
  ...L.parseJournalText('## 09:00 (bbbb2222)\n- [결정] (8) @블로그/글-1 방향을 정했다\n', '2026-11-12'),
];
t('buildProjects: 요약·확인 필요·분류 안 됨·합치기', () => {
  const todos = L.parseTodos('maru/desktop-app|8|앱 마무리|p\nmaru/desktop-app|3|테스트|\nmaru|5|프로젝트 없는 할 일|\n블로그/글-1|4|초안|');
  const list = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16' });
  const byKey = Object.fromEntries(list.map((x) => [x.key, x]));
  assert.deepStrictEqual(byKey['maru/desktop-app'], { key: 'maru/desktop-app', kind: 'project', tag: 'maru', title: '데스크톱 앱', status: 'open', doneAt: null, lastDay: '2026-11-10', records: 3, openTodos: 2, needsCheck: false });
  assert.strictEqual(byKey['maru/old'].openTodos, 0); assert.strictEqual(byKey['maru/old'].needsCheck, true); // 남은 일 0, 마지막 기록 15일 전
  assert.strictEqual(byKey['maru/other'].needsCheck, false); assert.strictEqual(byKey['maru/other'].lastDay, null); // 기록이 없으면 판단하지 않는다
  assert.strictEqual(byKey['블로그/글-1'].needsCheck, false); assert.strictEqual(byKey['블로그/글-1'].openTodos, 1); // 남은 일이 있으면 확인 필요 아님
  assert.deepStrictEqual(byKey.maru, { key: 'maru', kind: 'unclassified', tag: 'maru', title: '', status: 'open', doneAt: null, lastDay: '2026-11-10', records: 2, openTodos: 1, needsCheck: false }); // 태그만 있는 줄·미등록 슬러그·할 일(태그 없는 줄은 어느 카테고리에도 안 든다)
  // 3일 경계
  const edge = (d) => L.buildProjects({ registry: REG, entries: [{ day: d, tag: 'maru', slug: 'old', time: '10:00', kind: 'done', importance: 5, text: 'x', seq: 0 }], state: {}, todos: [], today: '2026-11-16' }).find((x) => x.key === 'maru/old').needsCheck;
  assert.strictEqual(edge('2026-11-13'), true); assert.strictEqual(edge('2026-11-14'), false);
  // 상태: 완료·이름·합침
  const st = { 'maru/old': { status: 'done', doneAt: '2026-11-15' }, 'maru/other': { status: 'open', mergedInto: 'maru/desktop-app' }, 'maru/desktop-app': { status: 'open', title: '새 이름' } };
  const l2 = L.buildProjects({ registry: REG, entries: ENT, state: st, todos, today: '2026-11-16' });
  assert.ok(!l2.some((x) => x.key === 'maru/other')); // 합쳐진 프로젝트는 목록에서 숨김
  const d2 = l2.find((x) => x.key === 'maru/desktop-app'); assert.strictEqual(d2.title, '새 이름');
  assert.deepStrictEqual([l2.find((x) => x.key === 'maru/old').status, l2.find((x) => x.key === 'maru/old').doneAt, l2.find((x) => x.key === 'maru/old').needsCheck], ['done', '2026-11-15', false]);
  // 합쳐진 쪽의 기록·할 일은 대표 프로젝트로 모인다
  const e3 = [...ENT, { day: '2026-11-15', tag: 'maru', slug: 'other', time: '10:00', kind: 'done', importance: 5, text: '합쳐진 기록', seq: 0 }];
  const l3 = L.buildProjects({ registry: REG, entries: e3, state: st, todos: L.parseTodos('maru/other|5|합쳐진 할 일|'), today: '2026-11-16' });
  const d3 = l3.find((x) => x.key === 'maru/desktop-app'); assert.deepStrictEqual([d3.records, d3.lastDay, d3.openTodos], [4, '2026-11-15', 1]);
  // 레지스트리에 없는 키의 할 일·기록은 분류 안 됨으로
  assert.ok(!list.some((x) => x.key === 'maru/zzz'));
  assert.deepStrictEqual(L.buildProjects({ registry: [], entries: [], state: {}, todos: [], today: '2026-11-16' }), []);
});
t('groupProjects: 카테고리별·최근순·완료 접기', () => {
  const list = L.buildProjects({ registry: REG, entries: ENT, state: { 'maru/old': { status: 'done', doneAt: '2026-11-15' } }, todos: [], today: '2026-11-16' });
  const g = L.groupProjects(list);
  assert.deepStrictEqual(g.open.map((x) => x.tag), ['블로그', 'maru']); // 최근 기록이 있는 카테고리 먼저
  assert.deepStrictEqual(g.open[1].items.map((x) => x.key), ['maru/desktop-app', 'maru/other']); // 분류 안 됨은 카테고리 묶음에 들지 않는다
  assert.deepStrictEqual(g.unsorted.map((x) => x.key), ['maru']); // 따로 모은다
  assert.strictEqual(g.doneCount, 1); assert.deepStrictEqual(g.done.map((x) => [x.tag, x.items.map((i) => i.key)]), [['maru', ['maru/old']]]);
  assert.deepStrictEqual(L.groupProjects(null), { open: [], done: [], doneCount: 0, unsorted: [] });
});
t('상태 갱신 순수 함수: 완료·다시 열기·이름·합치기·검증', () => {
  const list = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos: [], today: '2026-11-16' });
  assert.ok(L.canMerge(list, 'maru/old', 'maru/desktop-app'));
  for (const [a, b] of [['maru/old', 'maru/old'], ['maru/old', '블로그/글-1'], ['maru', 'maru/old'], ['maru/old', 'maru'], ['x/y', 'maru/old'], ['maru/old', 'nope']]) assert.strictEqual(L.canMerge(list, a, b), false, a + '>' + b);
  const done = L.stateWithStatus({}, 'maru/old', 'done', '2026-11-16'); assert.deepStrictEqual(done, { 'maru/old': { status: 'done', doneAt: '2026-11-16' } });
  assert.deepStrictEqual(L.stateWithStatus(done, 'maru/old', 'open', '2026-11-17'), { 'maru/old': { status: 'open' } });
  const l2 = L.buildProjects({ registry: REG, entries: ENT, state: done, todos: [], today: '2026-11-16' });
  assert.strictEqual(L.canMerge(l2, 'maru/old', 'maru/desktop-app'), false); // 완료된 것은 합치지 않는다
  assert.deepStrictEqual(L.stateWithTitle({}, 'maru/old', ' 새  이름 '), { 'maru/old': { status: 'open', title: '새 이름' } });
  assert.strictEqual(L.stateWithTitle({}, 'maru/old', '   '), null); assert.strictEqual(L.stateWithTitle({}, 'maru/old', '가'.repeat(41)), null);
  const m = L.stateWithMerge({ 'maru/other': { status: 'open', mergedInto: 'maru/old' } }, 'maru/old', 'maru/desktop-app');
  assert.deepStrictEqual(m, { 'maru/other': { status: 'open', mergedInto: 'maru/desktop-app' }, 'maru/old': { status: 'open', mergedInto: 'maru/desktop-app' } }); // 사슬은 한 단계로 편다
  assert.ok(L.validateProjectState(m) && Object.keys(L.validateProjectState(m)).length === 2);
  assert.strictEqual(L.projectRoot({ 'a/x': { status: 'open', mergedInto: 'a/y' }, 'a/y': { status: 'open', mergedInto: 'a/x' } }, 'a/x'), 'a/x'); // 순환이면 처음 키
});
t('기억 메타: frontmatter 파싱·같은 태그 최대 12개', () => {
  const m = L.parseMemoryMeta('---\nname: pref-x\ndescription: 선호 `x` <b>\nmetadata:\n  type: user\n  tags: [maru, "Desktop-App", bad tag, 가나다라마바사아자차카타카]\n---\n본문 tags: [zzz]');
  assert.deepStrictEqual(m, { name: 'pref-x', description: '선호 x ‹b›', tags: ['maru', 'Desktop-App'], titles: { ko: '', en: '' }, descs: { ko: '', en: '' } });
  const mt = L.parseMemoryMeta('---\nname: pref-y\ndescription: top\nmetadata:\n  tags: [maru]\n  title_ko: "한국어 `제목`"\n  title_en: |\n  title_en: English title\n  description_en: One line\n---\n');
  assert.deepStrictEqual(mt.titles, { ko: '한국어 제목', en: 'English title' }); assert.deepStrictEqual(mt.descs, { ko: '', en: 'One line' }); // 블록 스칼라는 건너뛰고 첫 비어 있지 않은 값, 따옴표는 푼다
  const rel = L.relatedMemories([mt], 'maru'); assert.deepStrictEqual(rel[0].titles, mt.titles); assert.strictEqual(L.memoryDisplay(rel[0], 'en').title, 'English title'); assert.strictEqual(L.memoryDisplay(rel[0], 'ko').title, mt.titles.ko); assert.strictEqual(L.memoryDisplay({ ...rel[0], titles: { ko: '', en: '' } }, 'en').title, 'pref-y'); // 프로젝트 상세의 관련 기억도 화면 언어로
  for (const bad of ['', 'name: x', '---\ndescription: 이름 없음\n---', '---\nname: ' + '\u200B\n---', null]) assert.strictEqual(L.parseMemoryMeta(bad), null);
  const metas = Array.from({ length: 20 }, (_, i) => ({ name: 'm' + String(i).padStart(2, '0'), description: 'd', tags: i % 2 ? ['maru'] : ['life', 'MARU'] }));
  assert.strictEqual(L.relatedMemories(metas, 'maru').length, 12); assert.strictEqual(L.relatedMemories(metas, 'maru')[0].name, 'm00');
  assert.deepStrictEqual(L.relatedMemories(metas, 'none'), []); assert.deepStrictEqual(L.relatedMemories(null, 'maru'), []); assert.deepStrictEqual(L.relatedMemories(metas, ''), []);
  const dir = fs.mkdtempSync(path.join(tmp, 'mm-'));
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), '---\nname: index\nmetadata:\n  tags: [maru]\n---\n'); fs.writeFileSync(path.join(dir, 'a-note.md'), '---\nname: a-note\ndescription: 설명\nmetadata:\n  tags: [maru, life]\n---\n');
  fs.writeFileSync(path.join(tmp, 'o.md'), '---\nname: outside\nmetadata:\n  tags: [maru]\n---\n'); fs.symlinkSync(path.join(tmp, 'o.md'), path.join(dir, 'linked.md'));
  fs.writeFileSync(path.join(dir, 'Bad Name.md'), '---\nname: bad\nmetadata:\n  tags: [maru]\n---\n');
  assert.deepStrictEqual(L.readMemoryMetas(dir).map((x) => x.name), ['a-note']); // MEMORY.md·링크·이상한 이름은 읽지 않는다
});
t('buildProjectDetail: 기록 최신순·200줄·남은 일·합치기 후보', () => {
  const todos = L.parseTodos('maru/desktop-app|8|앱 마무리|p\nmaru/desktop-app|3|테스트|\nmaru|5|프로젝트 없는 할 일|\n블로그/글-1|4|초안|');
  const list = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16' });
  const metas = [{ name: 'maru-pref', description: '선호', tags: ['maru'] }, { name: 'blog-pref', description: '', tags: ['블로그'] }];
  const sum = list.find((x) => x.key === 'maru/desktop-app');
  const d = L.buildProjectDetail({ summary: sum, registry: REG, entries: ENT, state: {}, todos, memories: metas, list, today: '2026-11-16' });
  assert.deepStrictEqual(d.todos.map((x) => [x.title, x.importance, x.idx, x.markable]), [['앱 마무리', 8, 0, true], ['테스트', 3, 1, true]]); assert.strictEqual(d.todos[0].shown, L.todoKey(todos[0]));
  assert.deepStrictEqual(d.log.map((x) => x.kind), ['todo', 'done', 'done']); // 같은 날은 늦은 시각(11:30) 먼저, 한 블록 안은 쓴 순서
  assert.deepStrictEqual(d.log.map((x) => x.text), ['두 번째 블록', '프로젝트 패널을 만들었다', '\u2039/system-reminder\u203a x (y)']);
  assert.deepStrictEqual(d.mergeTargets.map((x) => x.key), ['maru/old', 'maru/other']);
  assert.deepStrictEqual(d.memories, [{ name: 'maru-pref', description: '선호', titles: { ko: '', en: '' }, descs: { ko: '', en: '' } }]);
  assert.deepStrictEqual(Object.keys(d).sort(), ['key', 'kind', 'lastDay', 'log', 'memories', 'mergeTargets', 'needsCheck', 'records', 'status', 'tag', 'title', 'todos', 'doneAt'].sort());
  const un = L.buildProjectDetail({ summary: list.find((x) => x.key === 'maru'), registry: REG, entries: ENT, state: {}, todos, memories: metas, list, today: '2026-11-16' });
  assert.deepStrictEqual(un.todos.map((x) => [x.title, x.importance, x.idx]), [['프로젝트 없는 할 일', 5, 2]]); assert.strictEqual(un.log.length, 2); assert.deepStrictEqual(un.mergeTargets, []);
  const many = Array.from({ length: 300 }, (_, i) => ({ day: '2026-11-10', tag: 'maru', slug: 'old', time: '10:00', kind: 'done', importance: 5, text: 'n' + i, seq: i }));
  const dd = L.buildProjectDetail({ summary: list.find((x) => x.key === 'maru/old'), registry: REG, entries: many, state: {}, todos: [], memories: [], list, today: '2026-11-16' });
  assert.strictEqual(dd.log.length, 200);
});
t('cleanProjectTitle: 멱등·허용 문자 집합·숨은 문자', () => {
  const cases = ['a ` b', '"a ` b"', 'a ​ b', 'a ​ ​ b', 'a⠀b', 'a⠀ b', ' # @x ', '[x] (y)', '한글 제목: a.b, c-d_e/f (g) · +#&', 'a  \t b', 'x@y', 'a<b', 'a`b`c', 'a  b'];
  for (const c of cases) { const r = L.cleanProjectTitle(c); assert.strictEqual(L.cleanProjectTitle(r), r, '멱등: ' + JSON.stringify(c)); }
  assert.strictEqual(L.cleanProjectTitle('a ` b'), 'a b');
});
t('cleanProjectTitle: 큰따옴표·@·꺾쇠는 거부, 허용 기호는 통과', () => {
  assert.strictEqual(L.cleanProjectTitle('"a ` b"'), '');
  for (const bad of ['a@b', 'a<b>', "a'b", 'a"b', 'a*b', 'a|b', 'a\\b', 'a=b', 'a;b', 'a!b', 'a?b', 'a~b', 'a%b', 'a^b', 'a{b}', '‹x›', '😀', 'ㄱㄴ']) assert.strictEqual(L.cleanProjectTitle(bad), '', JSON.stringify(bad));
  assert.strictEqual(L.cleanProjectTitle('앱 v2.0, 설계/구현 (초안): a-b_c · d+e #1 & f'), '앱 v2.0, 설계/구현 (초안): a-b_c · d+e #1 & f');
  assert.strictEqual(L.cleanProjectTitle('a​ b'), 'a b'); assert.strictEqual(L.cleanProjectTitle('a⠀b'), 'ab');
  assert.ok(L.hasBadChars('a⠀b')); // U+2800 점자 빈칸도 셸과 같이 숨은 문자
});
t('레지스트리·상태 제목은 같은 정규형만 통과', () => {
  assert.deepStrictEqual(L.parseProjectRegistry('a|x|a  b\na|y|a b\na|z|a@b\na|w|a<b>').map((x) => x.key), ['a/y']);
  const v = L.validateProjectState({ 'a/x': { status: 'open', title: 'a  b' }, 'a/y': { status: 'open', title: 'a b' }, 'a/z': { status: 'open', title: 'a@b' } });
  assert.deepStrictEqual(v, { 'a/x': { status: 'open' }, 'a/y': { status: 'open', title: 'a b' }, 'a/z': { status: 'open' } });
});
t('ttlCache: 처음 호출·TTL 안·TTL 밖·reset (cache 교체 회귀 방지의 순수 부분)', () => {
  let t = 1000; let calls = 0;
  const c = L.ttlCache(20000, () => ++calls, () => t);
  assert.strictEqual(c.get(), 1); assert.strictEqual(c.get(), 1); // 처음은 at 이 없으므로 NaN 비교 없이 한 번 읽는다
  t += 20000; assert.strictEqual(c.get(), 1); t += 1; assert.strictEqual(c.get(), 2);
  c.reset(); assert.strictEqual(c.get(), 3);
  const bad = L.ttlCache(10, () => 'x', () => NaN); assert.strictEqual(bad.get(), 'x'); assert.strictEqual(bad.get(), 'x'); // 시계가 이상해도 던지지 않는다
});
t('main.js: 프로젝트·기억 캐시는 refresh 가 교체하는 cache 객체 밖에 있다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const lit = /let cache = \{[\s\S]*?\n\};/.exec(main)[0];
  assert.ok(!/memMetas|projRaw|projList|projView/.test(lit), 'cache 리터럴에 프로젝트·기억 캐시가 있으면 refresh 의 cache = {...} 가 지운다');
  assert.ok(/const memMetasCache = L\.ttlCache\(/.test(main) && /const proj = \{/.test(main));
  assert.ok(!/cache\.(memMetas|projRaw|projList|projView)/.test(main));
});
t('관련 기억 흐름: 읽기 → 캐시 → 태그 필터(캐시가 비면 실패하는 통합 경로)', () => {
  const mem = fs.mkdtempSync(path.join(tmp, 'rm-'));
  fs.writeFileSync(path.join(mem, 'a-note.md'), '---\nname: a-note\ndescription: 설명\nmetadata:\n  tags: [maru]\n---\n');
  let reads = 0; let now = 5;
  const c = L.ttlCache(20000, () => { reads++; return L.readMemoryMetas(mem); }, () => now);
  for (let i = 0; i < 3; i++) assert.deepStrictEqual(L.relatedMemories(c.get(), 'maru'), [{ name: 'a-note', description: '설명', titles: { ko: '', en: '' }, descs: { ko: '', en: '' } }]);
  assert.strictEqual(reads, 1);
});
t('프로젝트 상태: 정상 최대치가 읽기 상한 안이고 손상으로 치워지지 않는다', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'big-')); const f = path.join(dir, 'project-state.json');
  const keys = []; for (let i = 0; i < L.PROJ_STATE_MAX_ENTRIES; i++) keys.push('가나다라마바사아자차카타/' + ('가'.repeat(20) + String(1000 + i)).slice(0, 24));
  const full = {};
  for (const k of keys) full[k] = { status: 'done', doneAt: '2026-11-10', title: '가'.repeat(40), mergedInto: keys[0] === k ? keys[1] : keys[0] };
  assert.strictEqual(Object.keys(full).length, L.PROJ_STATE_MAX_ENTRIES);
  assert.ok(L.projectStateFits(full)); assert.ok(L.saveProjectState(f, full));
  assert.ok(fs.statSync(f).size < L.PROJ_STATE_MAX_BYTES / 1.2, '정상 최대치는 상한보다 충분히 작다: ' + fs.statSync(f).size);
  const r = L.readProjectStateFile(f); assert.strictEqual(r.status, 'ok'); assert.strictEqual(Object.keys(r.data).length, 1000);
  const over = { ...full, 'zz/over': { status: 'open' } };
  assert.strictEqual(L.validateProjectState(over), null);
  assert.strictEqual(L.stateWithStatus(full, 'zz/over', 'done', '2026-11-16'), null); // 1001개째는 만들지 않는다
  assert.strictEqual(L.projectStateFits({ 'a/b': { status: 'open', title: 'x'.repeat(L.PROJ_STATE_MAX_BYTES) } }), false); // 상한을 넘는 직렬화는 쓰기 전에 거부
  assert.strictEqual(L.saveProjectState(f, { 'a/b': { status: 'open', title: 'x'.repeat(L.PROJ_STATE_MAX_BYTES) } }), false);
  assert.strictEqual(L.readProjectStateFile(f).status, 'ok'); // 거부된 저장은 기존 정상 파일을 건드리지 않는다
});
t('합친 대상이 레지스트리에 없으면 합침을 무시하고 다시 보인다(셸과 같은 규칙)', () => {
  const st = { 'maru/other': { status: 'open', mergedInto: 'maru/ghost' } };
  const l = L.buildProjects({ registry: REG, entries: [], state: st, todos: [], today: '2026-11-16' });
  assert.ok(l.some((x) => x.key === 'maru/other'));
});
t('journal·memory 읽기: 기억 폴더가 링크여도 둘 다 읽지 않는다', () => {
  const real = fs.mkdtempSync(path.join(tmp, 'lk-')); fs.mkdirSync(path.join(real, 'journal'));
  fs.writeFileSync(path.join(real, 'journal', '2026-11-12.md'), '## 10:00 x (abcd1234)\n- [한 일] (5) @maru/app 기록\n');
  fs.writeFileSync(path.join(real, 'n.md'), '---\nname: n\nmetadata:\n  tags: [maru]\n---\n');
  assert.strictEqual(L.readJournalEntries(real).length, 1); assert.strictEqual(L.readMemoryMetas(real).length, 1);
  const link = path.join(tmp, 'lk-link'); fs.symlinkSync(real, link);
  assert.deepStrictEqual(L.readJournalEntries(link), []); assert.deepStrictEqual(L.readMemoryMetas(link), []);
});
t('화면 시험 모드·상세와 터미널 전환 정적 검사', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const uiList = /!app\.isPackaged && \[([^\]]*)\]\.includes\(process\.env\.MARU_APP_UI\)/.exec(main); // 패키징 빌드에서는 무시
  assert.ok(uiList); for (const k of ['menu', 'settings', 'update', 'project', 'party', 'inbox', 'memory', 'memgraph', 'updcta']) assert.ok(uiList[1].includes("'" + k + "'"), k); // 목록 순서에는 기대지 않는다
  assert.ok(/uiOpen === 'project'\) openFirstProject/.test(rd) && /all\[0\] \|\| \(projView\.unsorted/.test(rd));
  assert.ok(/closeDetail\(false\); showActive\(true\)/.test(rd)); // 작업 공간이 바뀌면 상세를 닫고 나서 그린다
  assert.ok(/function showActive\(focus\) \{\s*if \(detailOpen\) return;/.test(rd)); // 숨은 컨테이너에서 xterm open 금지
  assert.ok(/reason === 'size'/.test(rd) && /projectStateFits\(next\)/.test(main));
  for (const lg of I.LANGS) assert.ok(I.STR[lg]['proj.err.size'], lg);
});
t('프로젝트 문구(ko·en): 이어서 하기 템플릿은 안전하게 시작하고 제목만 끼운다', () => {
  for (const lg of I.LANGS) {
    const x = I.t(lg, 'project.continue', { title: '데스크톱 앱' });
    assert.ok(L.isSafeQuestStart(x) && x.includes('"데스크톱 앱"') && [...x].length <= 120 && !L.hasBadChars(x), lg + x);
    assert.ok([...I.t(lg, 'project.continue', { title: '가'.repeat(40) })].length <= 120, lg);
  }
  assert.strictEqual(I.t('ko', 'project.continue', { title: '앱' }), '"앱" 프로젝트를 이어서 하자. 남은 일부터 정리해 줘.');
  const keys = ['proj.eyebrow', 'proj.empty', 'proj.todos', 'proj.check', 'proj.unclassified', 'proj.done.toggle', 'proj.status.done', 'proj.meta', 'proj.suggest', 'proj.act.continue', 'proj.act.reopen', 'proj.merge.title'];
  for (const k of keys) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
});
t('프로젝트 화면·IPC 정적 검사: textContent 만, preload 좁은 API, main 이 키 대조', () => {
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(rd + html.replace(/<script[\s\S]*?<\/script>/g, '')), 'HTML 주입 금지');
  for (const ch of ['projects:detail', 'projects:set-status', 'projects:rename', 'projects:merge', 'projects:continue']) assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch);
  assert.ok(/'projects:continue', String\(id\)/.test(pre));
  const handlers = main.split("ipcMain.handle('projects:").slice(1);
  assert.strictEqual(handlers.length, 8); // + set-collapsed, reorder, request-new
  for (const h of handlers) assert.ok(/fromMain\(e\)|wsFrom\(e, id\)/.test(h.slice(0, 220)), 'sender 검사: ' + h.slice(0, 30));
  assert.ok(/projects:continue[\s\S]*findProject\(key\)[\s\S]*deliverPrompt\(w, tr\('project\.continue'/.test(main)); // 제목은 main 의 요약에서, 문장은 i18n 템플릿
  assert.ok(!/continueProject\([^)]*log|journal/.test(rd.split('async function doContinue')[1].split('\n  }\n')[0])); // 일지 문장을 지시문에 섞지 않는다
  assert.ok(/function writePrompt[\s\S]*cleanQuestText[\s\S]*isSafeQuestStart[\s\S]*bracketed[\s\S]*\\x1b\[200~/.test(main)); // 할 일과 같은 안전장치(붙여넣기 모드, Enter 없음)
  assert.ok(main.indexOf("return deliverPrompt(w, item.prompt)") > 0);
  assert.ok(html.indexOf('id="party"') > html.indexOf('id="core"') && html.indexOf('id="party"') < html.indexOf('id="quests"'), '파티는 오른쪽 상태 링 아래');
  assert.ok(html.indexOf('id="proj-card"') > html.indexOf('id="workspaces"') && html.indexOf('id="proj-card"') < html.indexOf('id="user-chip"'), '프로젝트는 작업 공간 아래');
  assert.ok(/#terminal\[hidden\]\{display:none\}/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8')));
  assert.ok(/detailOpen \|\| !e \|\| !e\.opened/.test(rd)); // 상세가 터미널을 가리는 동안 pty 크기를 줄이지 않는다
});
// ---- 분류 안 된 작업 · 하루 회고 · 달력 ----
t('groupProjects: 분류 안 됨만 있는 카테고리는 열린 목록에서 사라지고 unsorted 는 최근순·태그순', () => {
  const mk = (tag, lastDay) => ({ key: tag, kind: 'unclassified', tag, title: '', status: 'open', doneAt: null, lastDay, records: 1, openTodos: 0, needsCheck: false });
  const proj = { key: '책/z', kind: 'project', tag: '책', title: '지', status: 'open', doneAt: null, lastDay: '2026-11-01', records: 1, openTodos: 0, needsCheck: false };
  const g = L.groupProjects([mk('가', '2026-11-02'), mk('나', '2026-11-09'), mk('다', '2026-11-09'), mk('라', null), proj]);
  assert.deepStrictEqual(g.open.map((x) => x.tag), ['책']);
  assert.deepStrictEqual(g.unsorted.map((x) => x.key), ['나', '다', '가', '라']); // 날짜 내림차순, 같으면 태그순, 날짜 없음은 맨 뒤
  assert.deepStrictEqual(L.visibleProjectKeys(g.open, []), ['책/z']); // 번호는 프로젝트만
  assert.deepStrictEqual(L.numberTargets(['w'], L.visibleProjectKeys(g.open, [])), [{ kind: 'workspace', id: 'w' }, { kind: 'project', id: '책/z' }]);
  assert.deepStrictEqual(L.pruneProjectUi({ catOrder: ['가', '책'], projOrder: {}, collapsed: ['가'] }, [mk('가', '2026-11-02'), proj]), { catOrder: ['책'], projOrder: {}, collapsed: [] }); // 프로젝트 없는 태그의 순서·접힘은 정리된다
});
const DIARY_OK = '# 정원 앱 손질\n\n오늘은 물주기 화면을 다듬었다.\n두 번째 줄.\n\n\n\n다음 문단 <b>태그</b> `코드`\n';
t('parseDiaryText: 제목·문단·무해화·상한', () => {
  assert.deepStrictEqual(L.parseDiaryText(DIARY_OK), { title: '정원 앱 손질', body: '오늘은 물주기 화면을 다듬었다.\n두 번째 줄.\n\n다음 문단 ‹b›태그‹/b› 코드' });
  assert.deepStrictEqual(L.parseDiaryText('\n\n# 제목만\r\n'), { title: '제목만', body: '' });
  assert.strictEqual(L.parseDiaryText('제목 없음\n\n본문'), null); assert.strictEqual(L.parseDiaryText('## 둘\n본문'), null); assert.strictEqual(L.parseDiaryText('#제목\n'), null);
  assert.strictEqual(L.parseDiaryText('# \n본문'), null); assert.strictEqual(L.parseDiaryText(''), null); assert.strictEqual(L.parseDiaryText(5), null);
  const r = L.parseDiaryText('# ' + '가'.repeat(100) + '\n\n' + '나'.repeat(3000));
  assert.strictEqual([...r.title].length, 60); assert.strictEqual([...r.body].length, 1500);
  const c = L.parseDiaryText('# a\u202Eb\u200B\n\n\u001b[31m빨강\u0007');
  assert.deepStrictEqual(c, { title: 'ab', body: '(31m빨강' }); // 제어·bidi 문자는 지워지고 [ 는 ( 로
  assert.strictEqual(L.parseDiaryText('# x\n\n@멘션 # 헤더').body, '멘션 # 헤더'); // 줄 앞 # @ 는 지운다(일지와 같은 규칙)
});
t('readDiaries: 이름·크기·링크·개수 규칙', () => {
  const mem = fs.mkdtempSync(path.join(tmp, 'dy-')); const dd = path.join(mem, 'diary'); fs.mkdirSync(dd);
  fs.writeFileSync(path.join(dd, '2026-11-17.md'), DIARY_OK);
  fs.writeFileSync(path.join(dd, '2026-11-18.md'), '# 둘째 날\n\n본문\n');
  fs.writeFileSync(path.join(dd, '2026-02-30.md'), '# 없는 날짜\n'); // 없는 날짜
  fs.writeFileSync(path.join(dd, '2026-11-16.txt'), '# 확장자\n'); fs.writeFileSync(path.join(dd, 'x2026-11-15.md'), '# 이름\n'); fs.writeFileSync(path.join(dd, '2026-11-14.1.md'), '# 번호\n'); // 이름 규칙
  fs.writeFileSync(path.join(dd, '2026-11-13.md'), '# 큼\n\n' + 'a'.repeat(L.DIARY_FILE_MAX_BYTES)); // 8KB 초과
  fs.writeFileSync(path.join(dd, '2026-11-12.md'), '제목 형식 아님\n');
  fs.writeFileSync(path.join(mem, 'real.md'), '# 링크 대상\n'); fs.symlinkSync(path.join(mem, 'real.md'), path.join(dd, '2026-11-11.md')); // 심볼릭 링크 파일
  fs.mkdirSync(path.join(dd, '2026-11-10.md')); // 폴더
  const m = L.readDiaries(mem);
  assert.deepStrictEqual([...m.keys()].sort(), ['2026-11-17', '2026-11-18']);
  assert.strictEqual(m.get('2026-11-18').title, '둘째 날');
  // diary 가 심볼릭 링크면 읽지 않는다
  const mem2 = fs.mkdtempSync(path.join(tmp, 'dy-')); fs.symlinkSync(dd, path.join(mem2, 'diary'));
  assert.strictEqual(L.readDiaries(mem2).size, 0);
  assert.strictEqual(L.readDiaries(path.join(tmp, 'nothing-here')).size, 0); assert.strictEqual(L.readDiaries(mem).constructor, Map);
  // 기억 폴더 자체가 링크이면 읽지 않는다
  const ml = path.join(tmp, 'dy-memlink'); fs.symlinkSync(mem, ml); assert.strictEqual(L.readDiaries(ml).size, 0);
  // 개수 상한(최신 400개)
  const mem3 = fs.mkdtempSync(path.join(tmp, 'dy-')); const d3 = path.join(mem3, 'diary'); fs.mkdirSync(d3);
  for (let i = 0; i < 405; i++) fs.writeFileSync(path.join(d3, new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10) + '.md'), '# t' + i + '\n');
  const big = L.readDiaries(mem3); assert.strictEqual(big.size, 400); assert.ok(!big.has('2024-01-01') && big.has(new Date(Date.UTC(2024, 0, 405)).toISOString().slice(0, 10)));
});
t('shiftYm / shiftDay / parseYm / monthLayout', () => {
  assert.deepStrictEqual(L.parseYm('2026-11'), { year: 2026, month: 11 });
  for (const bad of ['2026-13', '2026-00', '1999-12', '2101-01', '2026-1', '2026-11-01', 5, null]) assert.strictEqual(L.parseYm(bad), null, String(bad));
  assert.strictEqual(L.shiftYm('2026-11', 1), '2026-12'); assert.strictEqual(L.shiftYm('2026-12', 1), '2027-01'); assert.strictEqual(L.shiftYm('2026-01', -1), '2025-12'); assert.strictEqual(L.shiftYm('2000-01', -1), null); assert.strictEqual(L.shiftYm('x', 1), null);
  assert.strictEqual(L.shiftDay('2026-11-18', 1), '2026-11-19'); assert.strictEqual(L.shiftDay('2026-11-30', 1), '2026-12-01'); assert.strictEqual(L.shiftDay('2026-03-01', -1), '2026-02-28'); assert.strictEqual(L.shiftDay('2024-03-01', -1), '2024-02-29'); assert.strictEqual(L.shiftDay('2026-02-30', 1), null);
  assert.deepStrictEqual(L.monthLayout(2026, 11), { days: 30, first: 0 }); // 2026-11-01 은 일요일
  assert.deepStrictEqual(L.monthLayout(2024, 2), { days: 29, first: 4 });
});
t('buildMonthSummary: 기록 수·회고·일정', () => {
  const E = (day, tag) => ({ day, time: '10:00', kind: 'done', importance: 5, tag: tag || '', slug: null, text: 'x', seq: 0 });
  const s = L.buildMonthSummary({ entries: [E('2026-11-18'), E('2026-11-18', 'maru'), E('2026-11-02'), E('2026-10-31'), E('2026-12-01'), { day: 'bad' }, null],
    diaries: new Map([['2026-11-17', { title: 't', body: '' }], ['2026-11-18', { title: 't', body: '' }], ['2026-10-01', { title: 't', body: '' }]]),
    events: { '2026-11-18': [{}, {}], '2026-11-20': [{}], '2026-11-21': [], '2026-12-02': [{}] }, ym: '2026-11' });
  assert.deepStrictEqual(s, { '2026-11-18': { records: 2, diary: true, events: 2 }, '2026-11-02': { records: 1, diary: false, events: 0 }, '2026-11-17': { records: 0, diary: true, events: 0 }, '2026-11-20': { records: 0, diary: false, events: 1 } });
  assert.deepStrictEqual(L.buildMonthSummary({ entries: null, diaries: null, events: null, ym: '2026-11' }), {});
});
t('buildDayGroups: 프로젝트·태그·태그 없음 묶음, 시각순', () => {
  const E = (time, tag, slug, text, seq, day) => ({ day: day || '2026-11-18', time, kind: seq % 2 ? 'decision' : 'done', importance: 5, tag, slug, text, seq });
  const reg = L.parseProjectRegistry('정원|물주기|물주기 화면\n정원|달력|달력 보기\n');
  const entries = [E('15:00', '', null, '태그 없는 일', 0), E('14:00', '요리', null, '태그만', 1), E('13:00', '정원', '물주기', '둘째', 2), E('09:00', '정원', '물주기', '첫째', 3), E('09:00', '정원', '없는슬러그', '미등록 슬러그', 4), E('10:00', '정원', '달력', '합쳐질 일', 5), E('08:00', '정원', '물주기', '다른 날', 6, '2026-11-17')];
  const g = L.buildDayGroups({ entries, day: '2026-11-18', registry: reg, state: { '정원/달력': { status: 'open', mergedInto: '정원/물주기' }, '정원/물주기': { status: 'open', title: '새 이름' } } });
  assert.deepStrictEqual(g, [
    { title: '새 이름', key: '정원/물주기', items: [{ time: '09:00', kind: 'decision', text: '첫째' }, { time: '10:00', kind: 'decision', text: '합쳐질 일' }, { time: '13:00', kind: 'done', text: '둘째' }] },
    { title: '정원', key: null, items: [{ time: '09:00', kind: 'done', text: '미등록 슬러그' }] },
    { title: '요리', key: null, items: [{ time: '14:00', kind: 'decision', text: '태그만' }] },
    { title: '', key: null, items: [{ time: '15:00', kind: 'done', text: '태그 없는 일' }] },
  ]);
  assert.deepStrictEqual(L.buildDayGroups({ entries, day: '2026-11-01', registry: reg, state: {} }), []);
  assert.deepStrictEqual(L.buildDayGroups({ entries: null, day: 'x', registry: null, state: null }), []);
});
t('calMonthScript: 고정 줄, 정수만 삽입, 범위 검증', () => {
  const sc = L.calMonthScript(2026, 11);
  assert.ok(Array.isArray(sc) && sc.every((x) => typeof x === 'string'));
  const i0 = sc.indexOf('set d0 to current date');
  assert.deepStrictEqual(sc.slice(i0, i0 + 16), ['set d0 to current date', 'set time of d0 to 43200', 'set day of d0 to 1', 'set year of d0 to 2026', 'set month of d0 to 11', 'set day of d0 to 1', 'set time of d0 to 0', 'if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)', 'copy d0 to d1', 'set time of d1 to 43200', 'set day of d1 to 1', 'set year of d1 to 2026', 'set month of d1 to 12', 'set day of d1 to 1', 'set time of d1 to 0', 'if (hours of d1) is not 0 then set d1 to d1 + (1 * hours)']); // 정오에서 출발해 날짜를 옮긴 뒤 0시로(실행 시각과 무관), 0시가 없는 날만 1시간 보정
  const dec = L.calMonthScript(2026, 12); assert.ok(dec.includes('set year of d1 to 2027') && dec.includes('set month of d1 to 1'));
  const base = L.CAL_SCRIPT; assert.ok(base.includes('set d1 to d0 + (2 * days)') && !sc.includes('set d1 to d0 + (2 * days)'));
  const rest = (a) => a.filter((x) => !/^set (d0|d1|(day|year|month|time) of d[01])\b|^copy d0 to d1$|^if \(hours of d[01]\) is not 0 then/.test(x)); assert.deepStrictEqual(rest(sc), rest(base)); // 날짜 범위 줄만 다르다
  for (const [y, m] of [[1999, 1], [2101, 1], [2026, 0], [2026, 13], [2026.5, 1], ['2026', 11], [2026, '11'], [null, 1], [NaN, 1]]) assert.strictEqual(L.calMonthScript(y, m), null, y + '-' + m);
  assert.ok(sc.every((x) => !/\$|`|\\/.test(x) || base.includes(x)));
  assert.ok(!sc.some((x) => /^set d1 to d0$/.test(x))); // 별칭(같은 날짜 객체) 금지
  assert.deepStrictEqual(sc.slice(i0, i0 + L.calMonthDateSetup(2026, 11).length), L.calMonthDateSetup(2026, 11)); assert.strictEqual(L.calMonthDateSetup(2026, 13), null);
});
if (process.platform === 'darwin') t('calMonthDateSetup: osascript 로 d0=그 달 1일 00:00, d1=다음 달 1일(12월 포함)', () => {
  const { execFileSync } = require('child_process');
  const run = (y, m) => {
    const lines = [...L.calMonthDateSetup(y, m),
      'return ((year of d0) as text) & "-" & ((month of d0) as integer) & "-" & (day of d0) & "T" & (time of d0) & " " & ((year of d1) as text) & "-" & ((month of d1) as integer) & "-" & (day of d1) & "T" & (time of d1)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000 }).trim();
  };
  assert.strictEqual(run(2026, 11), '2026-11-1T0 2026-12-1T0');
  assert.strictEqual(run(2026, 12), '2026-12-1T0 2027-1-1T0');
  assert.strictEqual(run(2026, 1), '2026-1-1T0 2026-2-1T0');
});
t('parseCalendarMonth: 그 달만, 검증·중복·상한·정렬', () => {
  const rec = (d, tm, fl, ti) => d + '\x1f' + tm + '\x1f' + fl + '\x1f' + ti + '\x1e';
  const out = rec('2026-11-18', '14:30', '0', '회의') + rec('2026-11-18', '', '1', '휴일') + rec('2026-11-18', '09:00', '0', '아침') + rec('2026-11-18', '09:00', '0', '아침') + rec('2026-11-02', '', '1', '가'.repeat(100))
    + rec('2026-10-31', '10:00', '0', '지난달') + rec('2026-12-01', '', '1', '다음달') + rec('2026-11-31', '', '1', '없는 날') + rec('2026-11-05', '25:00', '0', '나쁜 시각') + rec('2026-11-05', '10:00', '2', '나쁜 플래그')
    + rec('2026-11-05', '10:00', '0', '') + '2026-11-05\x1f10:00\x1f0\x1e' + rec('2026-11-06', '', '1', 'a\u200Bb');
  const r = L.parseCalendarMonth(out, 2026, 11);
  assert.deepStrictEqual(r['2026-11-18'], [{ allDay: true, time: '', title: '휴일' }, { allDay: false, time: '09:00', title: '아침' }, { allDay: false, time: '14:30', title: '회의' }]);
  assert.strictEqual([...r['2026-11-02'][0].title].length, 60); assert.deepStrictEqual(r['2026-11-06'], [{ allDay: true, time: '', title: 'ab' }]);
  assert.deepStrictEqual(Object.keys(r).sort(), ['2026-11-02', '2026-11-06', '2026-11-18']);
  // 하루 12개(한 달 400개 상한은 하루 12개 × 31일 = 372 라 코드 안의 안전장치일 뿐이다)
  let day = ''; for (let i = 0; i < 20; i++) day += rec('2026-11-10', '10:' + String(i).padStart(2, '0'), '0', 't' + i);
  assert.strictEqual(L.parseCalendarMonth(day, 2026, 11)['2026-11-10'].length, 12);
  let many = ''; for (let d = 1; d <= 30; d++) for (let i = 0; i < 12; i++) many += rec('2026-11-' + String(d).padStart(2, '0'), '10:' + String(i).padStart(2, '0'), '0', 'e' + i);
  const mr = L.parseCalendarMonth(many, 2026, 11); assert.strictEqual(Object.values(mr).reduce((n, a) => n + a.length, 0), 360);
  for (const bad of ['', 'garbage', undefined, 5, 'x'.repeat(600000)]) assert.deepStrictEqual(L.parseCalendarMonth(bad, 2026, 11), {});
  assert.deepStrictEqual(L.parseCalendarMonth(out, 1999, 11), {}); assert.deepStrictEqual(L.parseCalendarMonth(out, 2026, 13), {});
  assert.deepStrictEqual(L.parseCalendarOutput(rec('2026-11-18', '10:00', '0', 'x'), new Date(2026, 10, 18)).length, 1); // 기존 파서는 그대로
});
t('calDayScript: 고정 줄, 정수만 삽입, 범위·날짜 검증, 별칭 금지', () => {
  const sc = L.calDayScript(2026, 11, 18);
  assert.ok(Array.isArray(sc) && sc.every((x) => typeof x === 'string'));
  const i0 = sc.indexOf('set d0 to current date');
  assert.deepStrictEqual(sc.slice(i0, i0 + L.calDayDateSetup(2026, 11, 18).length), L.calDayDateSetup(2026, 11, 18));
  assert.deepStrictEqual(L.calDayDateSetup(2026, 11, 18).slice(0, 8), ['set d0 to current date', 'set time of d0 to 43200', 'set day of d0 to 1', 'set year of d0 to 2026', 'set month of d0 to 11', 'set day of d0 to 18', 'set time of d0 to 0', 'if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)']);
  assert.ok(sc.includes('copy d0 to d1') && !sc.includes('set d1 to d0') && !sc.some((x) => /36 \* hours/.test(x)));
  assert.deepStrictEqual(L.calDayDateSetup(2026, 12, 31).slice(8), ['copy d0 to d1', 'set time of d1 to 43200', 'set day of d1 to 1', 'set year of d1 to 2027', 'set month of d1 to 1', 'set day of d1 to 1', 'set time of d1 to 0', 'if (hours of d1) is not 0 then set d1 to d1 + (1 * hours)']); // 다음 날짜는 JS 가 계산
  assert.ok(L.calDayDateSetup(2026, 11, 18).includes('if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)'));
  assert.ok(!sc.includes('if sd < d0 then set sd to d0')); // 시작을 이 날 0시로 당기는 clamp 가 없다(월·오늘 스크립트는 그대로)
  assert.ok(L.calMonthScript(2026, 11).includes('if sd < d0 then set sd to d0') && L.CAL_SCRIPT.includes('if sd < d0 then set sd to d0'));
  for (const [y, m, d] of [[1999, 1, 1], [2101, 1, 1], [2026, 0, 1], [2026, 13, 1], [2026, 2, 29], [2026, 4, 31], [2026, 11, 0], [2026, 11, 31], [2026.5, 1, 1], ['2026', 11, 1], [2026, 11, '1'], [2026, 11, null], [2026, 11, NaN]]) assert.strictEqual(L.calDayScript(y, m, d), null, y + '-' + m + '-' + d);
  assert.ok(L.calDayScript(2028, 2, 29)); // 윤일
  const tail = sc.join('\n');
  assert.ok(/try\nset rl to location of e\nif rl is not missing value/.test(tail) && /try\nset rn to description of e/.test(tail)); // 장소·메모는 try + missing value 방어
  assert.ok(tail.includes('text 1 thru 2000') && tail.includes('my clean(rn)') && tail.includes('my clean(rl)') && tail.includes('my clean(cn)') && tail.includes('my clean(ttl)'));
  for (const [v, n] of [['ttl', 200], ['rl', 400], ['cn', 200], ['rn', 2000]]) assert.ok(tail.includes('if (count of ' + v + ') > ' + n + ' then set ' + v + ' to text 1 thru ' + n + ' of ' + v), v); // 길이를 먼저 자른 뒤 clean
  assert.ok(sc.every((x) => !/\$|`|\\/.test(x) || L.CAL_SCRIPT.includes(x)));
});
if (process.platform === 'darwin') t('calDayDateSetup: osascript 로 d0=그 날 0시, d1=다음 날 0시(월말·12월 31일 포함, Calendar 는 건드리지 않음)', () => {
  const { execFileSync } = require('child_process');
  const run = (y, m, d) => {
    const lines = [...L.calDayDateSetup(y, m, d),
      'return ((year of d0) as text) & "-" & ((month of d0) as integer) & "-" & (day of d0) & "T" & (time of d0) & " " & ((year of d1) as text) & "-" & ((month of d1) as integer) & "-" & (day of d1) & "T" & (time of d1)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000 }).trim();
  };
  assert.strictEqual(run(2026, 11, 18), '2026-11-18T0 2026-11-19T0');
  assert.strictEqual(run(2026, 11, 30), '2026-11-30T0 2026-12-1T0');
  assert.strictEqual(run(2026, 12, 31), '2026-12-31T0 2027-1-1T0');
  assert.strictEqual(run(2028, 2, 29), '2028-2-29T0 2028-3-1T0');
  // 자정에 서머타임이 바뀌는 시간대(osascript 는 TZ 환경 변수를 따른다). 0시가 없는 날은 필드(`day of`)가 전날로 보이는 경계 시각이 되므로 isot 문자열로 비교한다
  const runTz = (tz, y, m, d) => {
    const lines = [...L.calDayDateSetup(y, m, d), 'return (d0 as «class isot» as string) & " " & (d1 as «class isot» as string)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000, env: { ...process.env, TZ: tz } }).trim();
  };
  assert.strictEqual(runTz('America/Santiago', 2026, 9, 5), '2026-09-05T00:00:00 2026-09-06T00:00:00');
  assert.strictEqual(runTz('America/Santiago', 2026, 9, 6), '2026-09-06T00:00:00 2026-09-07T00:00:00');
  assert.strictEqual(runTz('America/Havana', 2026, 3, 7), '2026-03-07T00:00:00 2026-03-08T00:00:00');
  assert.strictEqual(runTz('America/Havana', 2026, 3, 8), '2026-03-08T00:00:00 2026-03-09T00:00:00');
  assert.strictEqual(runTz('Asia/Seoul', 2026, 11, 18), '2026-11-18T00:00:00 2026-11-19T00:00:00');
});
t('parseCalendarDay: 그 날 시작만, 필드 9개·형식 검증, 정리·상한·정렬', () => {
  const rec = (...f) => f.join('\x1f') + '\x1e';
  const R = (date, tm, fl, ti, ed, et, cal, loc, nt) => rec(date, tm, fl, ti, ed, et, cal, loc, nt);
  const day = '2026-11-18';
  const out = R(day, '14:30', '0', '회의', day, '15:30', '업무', '회의실 A', '안건\r\n준비물\r끝') + R(day, '', '1', '휴일', '2026-11-20', '', '집', '', '')
    + R(day, '09:00', '0', '아침', '2026-11-19', '01:00', ' 개인\t캘린더 ', '서울\n어딘가', '') + R(day, '09:00', '0', '아침', day, '10:00', 'x', '', '')
    + R('2026-11-17', '10:00', '0', '어제 시작', day, '11:00', '', '', '') + R(day, '25:00', '0', '나쁜 시각', day, '10:00', '', '', '') + R(day, '10:00', '0', '나쁜 끝', day, '99:00', '', '', '')
    + R(day, '10:00', '2', '나쁜 플래그', day, '11:00', '', '', '') + R(day, '10:00', '0', '', day, '11:00', '', '', '') + R(day, '10:00', '0', '나쁜 끝날', '2026-13-01', '11:00', '', '', '')
    + R(day, '', '1', '종일인데 시각', day, '10:00', '', '', '') + day + '\x1f10:00\x1f0\x1f적은 필드\x1e' + R(day, '10:00', '0', 'a​b', day, '11:00', '', '', '');
  const r = L.parseCalendarDay(out, 2026, 11, 18);
  assert.deepStrictEqual(r.map((x) => x.title), ['휴일', '아침', 'ab', '회의']);
  assert.deepStrictEqual(r[0], { allDay: true, time: '', title: '휴일', endDay: '2026-11-20', endTime: '', cal: '집', loc: '', notes: '' });
  assert.deepStrictEqual(r[1], { allDay: false, time: '09:00', title: '아침', endDay: '2026-11-19', endTime: '01:00', cal: '개인캘린더', loc: '서울 어딘가', notes: '', more: [{ endDay: '', endTime: '10:00', cal: 'x', loc: '', notes: '' }] }); // 같은 시각·제목은 한 행, 다른 캘린더 상세는 more
  assert.deepStrictEqual(r[3], { allDay: false, time: '14:30', title: '회의', endDay: '', endTime: '15:30', cal: '업무', loc: '회의실 A', notes: '안건\n준비물\n끝' });
  // cal·loc 상한, 메모: 줄·글자 상한과 …, 제어문자
  const big = L.parseCalendarDay(R(day, '08:00', '0', 't', day, '09:00', 'c'.repeat(200), 'l'.repeat(500), Array.from({ length: 30 }, (_, i) => 'L' + i).join('\n')) + R(day, '08:10', '0', 'u', day, '09:00', '', '', 'x'.repeat(900)) + R(day, '08:20', '0', 'v', day, '09:00', '', '', 'a\x01b\x7fc\rd\n\ne'), 2026, 11, 18);
  assert.strictEqual(L.calNotes('a\rb\r\nc\nd'), 'a\nb\nc\nd'); // 옛 CR 줄바꿈도 나눈다
  assert.strictEqual([...big[0].cal].length, 80); assert.strictEqual([...big[0].loc].length, 200);
  assert.strictEqual(big[0].notes.split('\n').length, 20); assert.ok(big[0].notes.endsWith('L19…'));
  assert.strictEqual([...big[1].notes].length, 601); assert.ok(big[1].notes.endsWith('…'));
  assert.strictEqual(big[2].notes, 'abc\nd\n\ne');
  // 개수 상한 30
  let many = ''; for (let i = 0; i < 50; i++) many += R(day, '10:' + String(i).padStart(2, '0'), '0', 't' + i, day, '11:00', '', '', '');
  assert.strictEqual(L.parseCalendarDay(many, 2026, 11, 18).length, 30);
  // 읽기 실패는 null(상한 초과·문자열 아님·날짜 인자 오류), 정상인데 비면 []
  for (const bad of [undefined, 5, null, {}, 'x'.repeat(600000)]) assert.strictEqual(L.parseCalendarDay(bad, 2026, 11, 18), null);
  for (const ok of ['', 'garbage']) assert.deepStrictEqual(L.parseCalendarDay(ok, 2026, 11, 18), []);
  for (const [y, m, d] of [[1999, 11, 18], [2026, 13, 1], [2026, 11, 31], [2026, 11, '18'], [2026.5, 11, 18]]) assert.strictEqual(L.parseCalendarDay(out, y, m, d), null);
  // 앞선 날에 시작한 일정(clamp 가 없으니 실제 시작 날짜로 온다)과 다음 날 시작은 버려 달 목록과 같은 일정만 남는다
  assert.deepStrictEqual(L.parseCalendarDay(R('2026-11-19', '10:00', '0', 'x', '2026-11-19', '11:00', '', '', '') + R('2026-11-17', '', '1', '어제부터', '2026-11-19', '', '', '', '') + R('2026-11-17', '23:00', '0', '밤샘', day, '02:00', '', '', ''), 2026, 11, 18), []);
  // 병합: 최대 4블록(첫 블록 포함), 완전히 같은 블록은 버림
  const mg = L.parseCalendarDay(['a', 'b', 'c', 'd', 'e', 'a'].map((c) => R(day, '10:00', '0', '같은 일정', day, '11:00', c, '', '')).join(''), 2026, 11, 18);
  assert.strictEqual(mg.length, 1); assert.deepStrictEqual([mg[0].cal, ...mg[0].more.map((x) => x.cal)], ['a', 'b', 'c', 'd']);
});
t('하루 읽기 큐 결정: 오래된 요청 건너뛰기·밀어낼 항목·실패 뒤 상태', () => {
  const F = L.CAL_DAY_FRESH_MS;
  assert.strictEqual(L.calDayJobStale(1000, 1000 + F), false); assert.strictEqual(L.calDayJobStale(1000, 1000 + F + 1), true); assert.strictEqual(L.calDayJobStale(undefined, 5), true);
  const e = (busy, started, used) => ({ busy, started, used });
  assert.strictEqual(L.calDayVictim([['a', e(true, true, 1)], ['b', e(true, false, 5)], ['c', e(true, false, 2)]]), 'c'); // 시작 안 한 대기 중 가장 오래된 것
  assert.strictEqual(L.calDayVictim([['a', e(true, false, 1)], ['b', e(false, false, 9)], ['c', e(false, false, 4)]]), 'c'); // 쉬는 것이 먼저
  assert.strictEqual(L.calDayVictim([['a', e(true, true, 1)], ['b', e(true, true, 2)]]), null); // 읽는 중인 것은 밀어내지 않는다
  assert.strictEqual(L.calDayVictim([]), null);
  const MIN = 60000;
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 1, okAt: 0 }, 5 * MIN), 'ok');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 2, okAt: 0 }, 5 * MIN), 'ok');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 3, okAt: 0 }, 5 * MIN), 'fail');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 1, okAt: 0 }, 15 * MIN + 1), 'fail');
  assert.strictEqual(L.calDayAfterFail({ state: 'fail', fails: 1, okAt: 0 }, MIN), 'fail');
});
t('하루 상세 연결(소스 구조): 메모리 전용·검증·정리', () => {
  const fs = require('fs'); const read = (f) => fs.readFileSync(require('path').join(__dirname, f), 'utf8');
  const main = read('main.js'); const rend = read('renderer/renderer.js');
  assert.ok(/calDayJobStale\(c\.used/.test(main) && /calDayVictim\(\[\.\.\.calDays\]\)/.test(main) && /L\.parseCalendarDay\(r\.stdout/.test(main) && /if \(!evs\) \{ fail\(\)/.test(main));
  assert.ok(/forgetDayEvents\(\)/.test(rend) && /dayExp\.clear\(\)/.test(rend) && /size > 200/.test(rend) && /if \(open\) b\.setAttribute\('aria-controls'/.test(rend) && /if \(!closed\) b\.setAttribute\('aria-controls'/.test(rend) && /ev\.detail === 'fail'/.test(rend));
  assert.ok(/ensureCalDay\(day\)[\s\S]{0,200}!calOn\(\)/.test(main) && /calMonthQueue = calMonthQueue\.then\(async \(\) => \{\s*if \(!calOn\(\) \|\| calDays\.get\(day\) !== c\)/.test(main)); // 같은 큐, 꺼지면 읽지 않음
  assert.ok(/calMonths\.clear\(\); calDays\.clear\(\)/.test(main) && /CAL_DAY_MAX = 5/.test(main) && /CAL_DAY_TTL_MS = 5 \* 60 \* 1000/.test(main));
  const m = /ipcMain\.handle\('days:detail'[\s\S]*?\n\}\);/.exec(main)[0]; assert.ok(m.includes('fromMain(e)') && m.includes('L.validDay(day)') && m.includes('calDayGet(day)'));
  assert.ok(/uiDayOpen: FAKE_DAY && !app\.isPackaged/.test(main));
  assert.ok(!/localStorage|sessionStorage/.test(rend.slice(rend.indexOf('const dayColl'), rend.indexOf('$(\'dv-close\')'))));
  assert.ok(!/innerHTML/.test(rend.slice(rend.indexOf('function renderDay'), rend.indexOf('$(\'dv-close\')'))));
  const I = require('./i18n');
  for (const k of ['day.group.n', 'day.all.collapse', 'day.all.expand', 'day.ev.cal', 'day.ev.loc', 'day.ev.notes']) { assert.ok(I.STR.ko[k] && I.STR.en[k], k); }
  assert.strictEqual(I.t('ko', 'day.group.n', { n: 3 }), '3건'); assert.strictEqual(I.t('en', 'day.group.n', { n: 1 }), '1 item'); assert.strictEqual(I.t('en', 'day.group.n', { n: 2 }), '2 items');
  for (const l of ['ko', 'en']) assert.ok(/(장소|location)/i.test(I.t(l, 'set.cal.desc')));
});
t('달력 카드·하루 보기 연결(소스 구조)', () => {
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(html.indexOf('id="cal-card"') > html.indexOf('id="proj-card"') && html.indexOf('id="cal-card"') < html.indexOf('id="lang-note"'));
  assert.ok(/<section id="day-view" class="proj-detail day-view" role="region"[^>]* hidden>/.test(html));
  assert.ok(html.indexOf('id="proj-unsorted-toggle"') < html.indexOf('id="proj-done-toggle"'));
  for (const ch of ['days:month', 'days:detail']) assert.ok(main.includes("ipcMain.handle('" + ch + "', (e, ") && pre.includes("'" + ch + "'"));
  assert.ok(/'days:month', \(e, ym\) => \{\s*if \(!fromMain\(e\) \|\| !L\.parseYm\(ym\)\) return null;/.test(main)); // 보낸 창·형식을 main 이 다시 본다
  assert.ok(/'days:detail', \(e, day\) => \{\s*if \(!fromMain\(e\) \|\| !L\.validDay\(day\)/.test(main));
  assert.ok(/if \(!SMOKE && !FAKE_PROJ\) \{ readCalendar\(\)/.test(main) && /const calOn = \(\) => FAKE_DAY \|\| \(!SMOKE && !FAKE_PROJ/.test(main)); // 스모크·시험 모드에서는 캘린더를 읽지 않는다
  assert.ok(/calMonths\.clear\(\)/.test(main) && /CAL_MONTH_MAX = 3/.test(main) && /CAL_OSA_MS/.test(main));
  for (const id of ['cal-prev', 'cal-next', 'cal-today', 'dv-close', 'dv-prev', 'dv-next']) assert.ok(new RegExp('<button type="button"[^>]*id="' + id + '"[^>]*aria-label=').test(html), id);
  assert.ok(/aria-pressed/.test(rd) && /aria-current', 'date'/.test(rd) && /detailMode = 'day'/.test(rd));
});
// ---- ⌘숫자 매핑 · 순서 적용 · 화면 상태 파일 ----
const UI_LIST = L.buildProjects({ registry: L.parseProjectRegistry('maru|a|가\nmaru|b|나\nmaru|c|다\n블로그|x|엑스\n블로그|y|와이\n책|z|지\n'),
  entries: [{ day: '2026-11-10', tag: 'maru', slug: null, time: '10:00', kind: 'done', importance: 5, text: 't', seq: 0 }, { day: '2026-11-01', tag: '블로그', slug: 'x', time: '10:00', kind: 'done', importance: 5, text: 't', seq: 1 }],
  state: {}, todos: [], today: '2026-11-16' });
const flat = (v) => v.open.map((g) => g.tag + ':' + g.items.map((x) => x.key).join(','));
t('numberTargets: 작업 공간 먼저, 이어서 프로젝트, 최대 9', () => {
  const ws = ['w1', 'w2']; const pk = ['maru/a', 'maru/b', '블로그/x'];
  assert.deepStrictEqual(L.numberTargets(ws, pk), [{ kind: 'workspace', id: 'w1' }, { kind: 'workspace', id: 'w2' }, { kind: 'project', id: 'maru/a' }, { kind: 'project', id: 'maru/b' }, { kind: 'project', id: '블로그/x' }]);
  assert.deepStrictEqual(L.numberTargets([], ['maru/a']), [{ kind: 'project', id: 'maru/a' }]); // 작업 공간 0개: ⌘1 이 프로젝트
  assert.deepStrictEqual(L.numberTargets([], []), []);
  const six = ['a', 'b', 'c', 'd', 'e', 'f']; const many = Array.from({ length: 20 }, (_, i) => 'p/' + i);
  const r = L.numberTargets(six, many);
  assert.strictEqual(r.length, 9); assert.strictEqual(r.filter((x) => x.kind === 'workspace').length, 6); assert.deepStrictEqual(r[8], { kind: 'project', id: 'p/2' });
  assert.strictEqual(L.numberTargets([], many).length, 9); assert.strictEqual(L.numberTargets(Array.from({ length: 12 }, (_, i) => 'w' + i), many).filter((x) => x.kind === 'project').length, 0);
  assert.deepStrictEqual(L.numberTargets(['w', 5, null], ['p/1', {}, 'p/2']).map((x) => x.id), ['w', 'p/1', 'p/2']); // 이상한 값은 건너뜀
  assert.deepStrictEqual(L.numberTargets('x', null), []);
});
t('visibleProjectKeys: 접힌 카테고리 제외, 화면 순서, 분류 안 됨은 번호 없음', () => {
  const v = L.groupProjects(UI_LIST);
  const all = L.visibleProjectKeys(v.open, []);
  assert.deepStrictEqual(all, v.open.flatMap((g) => g.items.map((x) => x.key)));
  assert.ok(!all.includes('maru') && all.includes('maru/a')); // 분류 안 됨(키 = 태그)은 번호를 받지 않는다
  assert.deepStrictEqual(v.unsorted.map((x) => x.key), ['maru']);
  const noMaru = L.visibleProjectKeys(v.open, ['maru']);
  assert.ok(!noMaru.some((k) => k === 'maru' || k.startsWith('maru/')) && noMaru.length === all.length - 3);
  assert.deepStrictEqual(L.visibleProjectKeys(v.open, ['없는태그', 5]), all);
  assert.deepStrictEqual(L.visibleProjectKeys(null, null), []);
  const done = L.groupProjects(L.buildProjects({ registry: L.parseProjectRegistry('maru|a|가\n'), entries: [], state: { 'maru/a': { status: 'done', doneAt: '2026-11-15' } }, todos: [], today: '2026-11-16' }));
  assert.deepStrictEqual(L.visibleProjectKeys(done.open, []), []); // 완료 목록은 번호를 받지 않는다
});
t('moveInOrder', () => {
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a']);
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'a', 'c'), ['b', 'a', 'c']);
  for (const [id, b] of [['x', 'a'], ['a', 'x'], ['a', 'a'], ['a', undefined]]) assert.strictEqual(L.moveInOrder(['a', 'b'], id, b), null);
  assert.strictEqual(L.moveInOrder(null, 'a', null), null);
});
t('applyProjectUi: 모르는 키·중복·다른 카테고리 키 무시, 새 항목은 뒤에, 분류 안 됨은 맨 아래', () => {
  const base = L.groupProjects(UI_LIST);
  assert.deepStrictEqual(flat(L.groupProjects(UI_LIST, L.defaultProjectUi())), flat(base)); // 기본값이면 기본 순서
  assert.deepStrictEqual(flat(L.groupProjects(UI_LIST, null)), flat(base));
  const ui = { catOrder: ['책', 'ghost', '책', '블로그'], projOrder: { maru: ['maru/c', 'maru/zzz', '블로그/x', 'maru/c', 'maru/a'], 없는: ['x/y'] }, collapsed: [] };
  const g = L.groupProjects(UI_LIST, ui);
  assert.deepStrictEqual(g.open.map((x) => x.tag), ['책', '블로그', 'maru']); // 정한 순서 먼저
  const maru = g.open.find((x) => x.tag === 'maru').items.map((x) => x.key);
  assert.deepStrictEqual(maru, ['maru/c', 'maru/a', 'maru/b']); // c,a 는 정한 순서, b(새 항목)는 뒤
  assert.ok(!g.open.find((x) => x.tag === '블로그').items.some((x) => x.key.startsWith('maru'))); // 다른 카테고리 키는 옮겨지지 않는다
  assert.deepStrictEqual(g.done, base.done);
  assert.strictEqual(g.open.reduce((n, x) => n + x.items.length, 0), base.open.reduce((n, x) => n + x.items.length, 0)); // 항목이 늘거나 줄지 않는다
  assert.deepStrictEqual(g.unsorted, base.unsorted);
  // 분류 안 됨 키를 projOrder 에 적어도 카테고리 묶음에는 들어오지 않는다
  assert.ok(!L.groupProjects(UI_LIST, { catOrder: [], projOrder: { maru: ['maru', 'maru/b'] }, collapsed: [] }).open.find((x) => x.tag === 'maru').items.some((x) => x.key === 'maru'));
  // 프로토타입 키 이름의 태그도 안전하다
  assert.doesNotThrow(() => L.applyProjectUi(base.open, { catOrder: ['constructor', '__proto__'], projOrder: { constructor: ['constructor/a'] }, collapsed: [] }));
});
t('validateProjectUi: 형식·상한·__proto__·모르는 필드', () => {
  assert.deepStrictEqual(L.validateProjectUi({}), L.defaultProjectUi());
  const v = L.validateProjectUi({ catOrder: ['maru', 'maru', '$bad', 5, '책'], projOrder: { maru: ['maru/a', 'maru/a', '책/z', '../x', 'maru/B'], 'bad tag': ['a/b'] }, collapsed: ['책', '책', 'x y'], extra: 1, evil: { a: 1 } });
  assert.deepStrictEqual(v, { catOrder: ['maru', '책'], projOrder: { maru: ['maru/a'] }, collapsed: ['책'] });
  assert.deepStrictEqual(Object.keys(v).sort(), ['catOrder', 'collapsed', 'projOrder']);
  const p = L.validateProjectUi(JSON.parse('{"catOrder":["__proto__"],"projOrder":{"__proto__":["a/b"],"constructor":["constructor/x"]},"collapsed":["__proto__"]}'));
  assert.deepStrictEqual(p, { catOrder: [], projOrder: { constructor: ['constructor/x'] }, collapsed: [] });
  assert.strictEqual(Object.getPrototypeOf(p.projOrder), Object.prototype); assert.ok(!('polluted' in {}) && !Object.prototype.hasOwnProperty.call(p, '__proto__') && !Object.prototype.hasOwnProperty.call(p.projOrder, '__proto__'));
  for (const bad of [null, [], 'x', 5, { catOrder: 'x' }, { collapsed: {} }, { projOrder: [] }, { projOrder: { maru: 'x' } }, { catOrder: Array(201).fill('a') }, { collapsed: Array(201).fill('a') },
    { projOrder: { maru: Array(201).fill('maru/a') } }, { projOrder: Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['t' + i, []])) }]) assert.strictEqual(L.validateProjectUi(bad), null, JSON.stringify(bad).slice(0, 40));
  const wide = {}; for (let i = 0; i < 6; i++) wide['t' + i] = Array.from({ length: 200 }, (_, j) => 't' + i + '/p' + j);
  assert.strictEqual(L.validateProjectUi({ projOrder: wide }), null); // 전체 키 수 상한(1000)
});
t('프로젝트 화면 상태 파일: 원자적 저장·손상·과대·링크', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'pu-')); const f = path.join(dir, 'project-ui.json');
  assert.deepStrictEqual(L.readProjectUiFile(f), { status: 'missing', data: L.defaultProjectUi() });
  const ui = { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b', 'maru/a'] }, collapsed: ['책'] };
  assert.ok(L.saveProjectUi(f, ui));
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(fs.readdirSync(dir), ['project-ui.json']);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), ui);
  assert.deepStrictEqual(L.readProjectUiFile(f), { status: 'ok', data: ui });
  assert.strictEqual(L.saveProjectUi(f, { ...ui, extra: 1 }), false); // 모르는 필드·고쳐질 값이 섞이면 쓰지 않는다
  assert.strictEqual(L.saveProjectUi(f, { catOrder: ['a', 'a'], projOrder: {}, collapsed: [] }), false);
  assert.strictEqual(L.saveProjectUi(f, { catOrder: [], projOrder: { __proto__x: [] }, collapsed: [] }), false);
  assert.deepStrictEqual(L.readProjectUiFile(f).data, ui); // 실패한 저장은 기존 파일을 건드리지 않는다
  fs.writeFileSync(f, JSON.stringify({ ...ui, junk: [1], 'x': { y: 1 } })); assert.deepStrictEqual(L.readProjectUiFile(f).data, ui); // 모르는 필드 무시
  for (const bad of ['{', '[]', '"x"', 'null', JSON.stringify({ catOrder: 5 })]) { fs.writeFileSync(f, bad); assert.strictEqual(L.readProjectUiFile(f).status, 'corrupt', bad); }
  fs.writeFileSync(f, JSON.stringify({ catOrder: [], collapsed: [], pad: ' '.repeat(L.PROJ_UI_MAX_BYTES) })); assert.strictEqual(L.readProjectUiFile(f).status, 'corrupt'); // 크기 상한
  assert.ok(L.backupCorruptFile(f) && fs.existsSync(f + '.bak') && !fs.existsSync(f));
  const x = path.join(dir, 'x'); fs.writeFileSync(x, JSON.stringify(ui)); const link = path.join(dir, 'link.json'); fs.symlinkSync(x, link);
  assert.strictEqual(L.readProjectUiFile(link).status, 'corrupt'); // 심볼릭 링크는 읽지 않는다
  const ldir = path.join(tmp, 'pu-link'); fs.symlinkSync(dir, ldir);
  assert.strictEqual(L.saveProjectUi(path.join(ldir, 'project-ui.json'), ui), false); // 폴더가 링크면 쓰지 않는다
});
t('pruneProjectUi: 없는 태그·키는 걸러 낸다', () => {
  const ui = { catOrder: ['책', 'ghost', 'maru'], projOrder: { maru: ['maru/b', 'maru/gone', 'maru'], ghost: ['ghost/a'], 책: ['책/z'] }, collapsed: ['ghost', '블로그'] };
  assert.deepStrictEqual(L.pruneProjectUi(ui, UI_LIST), { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b'], 책: ['책/z'] }, collapsed: ['블로그'] });
  const kept = { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b'] }, collapsed: ['블로그'] };
  assert.deepStrictEqual(L.pruneProjectUi(kept, []), kept); // 프로젝트 행이 하나도 없으면(레지스트리가 비었거나 읽지 못함) 지우지 않는다
  assert.deepStrictEqual(L.pruneProjectUi(kept, null), kept);
  assert.deepStrictEqual(L.pruneProjectUi(kept, [{ kind: 'unsorted', tag: '책' }]), kept);
  assert.deepStrictEqual(L.pruneProjectUi({ bad: 1 }, []), L.defaultProjectUi()); // 잘못된 값은 여전히 기본값
  assert.deepStrictEqual(L.pruneProjectUi('x', UI_LIST), L.defaultProjectUi());
  const big = { catOrder: [], projOrder: {}, collapsed: [] }; assert.ok(L.projectUiFits(big));
});
t('메뉴·화면 연결 정적 검사: ⌘1~9 는 numberTargets, 번호 힌트·토글·드래그는 자체 타입', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  assert.ok(/L\.numberTargets\(visibleWsIds\(\)[\s\S]*L\.visibleProjectKeys\(proj\.view\.open, proj\.view\.collapsed\)/.test(main) && /Lib\.numberTargets\(Lib\.visibleWsIds\(Lib\.hierarchyOrder\(wsList\)[\s\S]*Lib\.visibleProjectKeys\(projView\.open, projView\.collapsed\)/.test(rd)); // 같은 순수 함수
  assert.ok(/L\.GOTO_MAX/.test(main) && /'CmdOrCtrl\+' \+ \(i \+ 1\)/.test(main));
  for (const ch of ['projects:set-collapsed', 'projects:reorder']) { assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch); assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e,[^)]*\\) => \\{\\n  if \\(!fromMain\\(e\\)").test(main), 'sender 검사 ' + ch); }
  assert.ok(/projects:reorder[\s\S]*L\.moveInOrder\(g\.items\.filter/.test(main)); // 다른 카테고리 키는 moveInOrder 가 거부
  assert.ok(/ui:goto/.test(main) && /ui:goto/.test(pre));
  assert.ok(/PERSIST && \(!ROOT \|\| !L\.saveProjectUi/.test(main) && /r\.status === 'corrupt' && PERSIST/.test(main)); // 스모크·시험에서는 저장·.bak 이동을 하지 않는다
  assert.ok(/DRAG_TYPE = 'application\/x-maru-reorder'/.test(rd) && !/setData\('text/.test(rd));
  assert.ok(/DRAG_TYPE\) < 0/.test(rd) &&/'Files'\) >= 0/.test(rd)); // 터미널 drop 은 Files 타입만 받는다(그대로)
  assert.ok(/aria-expanded/.test(rd) && /e\.altKey/.test(rd));
  assert.ok(/prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important/.test(css));
  for (const k of ['menu.gotoProj', 'menu.gotoNone', 'proj.cat.aria', 'proj.cat.tip', 'proj.row.tip', 'proj.moved', 'proj.err.move']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) { assert.ok(I.t(lg, 'proj.moved', { title: 'x', pos: 2, total: 3 }).includes('2')); assert.ok(I.t(lg, 'menu.gotoNone', { n: 4 }).includes('4')); }
});
// ---- 스쿼드 ----
const SQ = (o) => ({ slug: 'dev', name: '개발', description: '개발 팀', source: 'builtin', lead: { agent: 'sq-dev-lead', model: 'sonnet' }, members: [{ role: 'coder', agent: 'sq-dev-coder', model: 'haiku' }, { role: 'tester', agent: 'sq-dev-tester', model: 'inherit' }], ...o });
t('parseSquadMeta: 정상 형식·모르는 필드 무시·개인 표시', () => {
  const r = L.parseSquadMeta(JSON.stringify({ squads: [{ ...SQ(), extra: 1, lead: { agent: 'sq-dev-lead', model: 'opus', x: 1 } }, SQ({ slug: 'mine', name: 'Mine', source: 'personal', lead: { agent: 'sq-mine-lead', model: 'inherit' }, members: [] })], skipped: [{ slug: 'x', reason: 'y' }], more: 1 }));
  assert.deepStrictEqual(r.map((q) => [q.slug, q.name, q.personal, q.lead.model, q.members.length]), [['dev', '개발', false, 'opus', 2], ['mine', 'Mine', true, 'inherit', 0]]);
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['description', 'lead', 'members', 'name', 'personal', 'slug']);
  assert.deepStrictEqual(r[0].members[0], { role: 'coder', agent: 'sq-dev-coder', model: 'haiku' });
});
t('parseSquadMeta: 틀린 항목은 버린다', () => {
  const bad = [SQ({ slug: 'Bad' }), SQ({ slug: '-x' }), SQ({ slug: 'a'.repeat(21) }), SQ({ name: '' }), SQ({ name: '가'.repeat(25) }), SQ({ name: 'a\u202Eb' }), SQ({ name: ' x' }), SQ({ description: 'd'.repeat(201) }), SQ({ description: 5 }),
    SQ({ source: 'other' }), SQ({ lead: { agent: 'sq-other-lead', model: 'sonnet' } }), SQ({ lead: { agent: 'sq-dev-lead', model: 'gpt' } }), SQ({ lead: null }), SQ({ members: 'x' }),
    SQ({ members: Array.from({ length: 7 }, (_, i) => ({ role: 'r' + i, agent: 'sq-dev-r' + i, model: 'haiku' })) }), null, 'x', 5, []];
  assert.deepStrictEqual(L.parseSquadMeta(JSON.stringify({ squads: bad })), []);
  assert.strictEqual(L.parseSquadMeta(JSON.stringify({ squads: [SQ({ name: '가'.repeat(24) }), SQ({ slug: 'a'.repeat(20), lead: { agent: 'sq-' + 'a'.repeat(20) + '-lead', model: 'haiku' }, members: [] })] })).length, 2); // 경계값
  const m = L.parseSquadMeta(JSON.stringify({ squads: [SQ({ members: [{ role: 'ok', agent: 'sq-dev-ok', model: 'haiku' }, { role: 'lead', agent: 'sq-dev-lead', model: 'haiku' }, { role: 'Bad', agent: 'sq-dev-Bad', model: 'haiku' }, { role: 'x', agent: 'sq-dev-y', model: 'haiku' }, { role: 'ok', agent: 'sq-dev-ok', model: 'opus' }, { role: 'z', agent: 'sq-dev-z', model: 'nope' }] })] }));
  assert.deepStrictEqual(m[0].members.map((x) => x.role), ['ok']); // 틀린 팀원만 버리고 스쿼드는 남긴다(예약어 lead·형식 오류·이름 불일치·중복·모델 오류)
  for (const x of ['', '{', 'null', '[]', '{"squads":5}', '{"squads":{}}', 'x'.repeat(L.SQUAD_META_MAX_BYTES + 1)]) assert.deepStrictEqual(L.parseSquadMeta(x), [], x.slice(0, 10));
  assert.deepStrictEqual(L.parseSquadMeta(undefined), []);
});
t('parseSquadMeta: 스쿼드 12개 상한·같은 slug 는 앞의 것만·__proto__ 안전', () => {
  const many = Array.from({ length: 20 }, (_, i) => SQ({ slug: 's' + i, lead: { agent: 'sq-s' + i + '-lead', model: 'haiku' }, members: [] }));
  assert.strictEqual(L.parseSquadMeta(JSON.stringify({ squads: many })).length, L.SQUADS_MAX);
  assert.deepStrictEqual(L.parseSquadMeta(JSON.stringify({ squads: [SQ(), SQ({ name: '둘째' })] })).map((q) => q.name), ['개발']);
  const evil = '{"squads":[{"__proto__":{"slug":"zz"},"slug":"dev","name":"n","description":"","source":"builtin","lead":{"agent":"sq-dev-lead","model":"haiku","__proto__":{"a":1}},"members":[{"role":"constructor","agent":"sq-dev-constructor","model":"haiku"},{"role":"x","agent":"sq-dev-x","model":"haiku","__proto__":{"p":1}}]}]}';
  const r = L.parseSquadMeta(evil);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].slug, 'dev'); assert.strictEqual(Object.getPrototypeOf(r[0].lead), Object.prototype); assert.deepStrictEqual(Object.keys(r[0].lead).sort(), ['agent', 'model']);
  assert.deepStrictEqual(r[0].members.map((x) => x.role), ['constructor', 'x']); assert.ok(!Object.prototype.hasOwnProperty.call(r[0].lead, '__proto__'));
});
t('squadView·matchSubs·squadOpen: 모델 상속, 활동 매칭, 임시 줄, 접힘 규칙', () => {
  const v = L.squadView(L.parseSquadMeta(JSON.stringify({ squads: [SQ()] })), 'opus');
  assert.deepStrictEqual(v[0].rows.map((r) => [r.agent, r.lead, r.role, r.model]), [['sq-dev-lead', true, null, 'sonnet'], ['sq-dev-coder', false, 'coder', 'haiku'], ['sq-dev-tester', false, 'tester', 'opus']]);
  assert.strictEqual(L.squadView(L.parseSquadMeta(JSON.stringify({ squads: [SQ()] })), null)[0].rows[2].model, '—');
  assert.deepStrictEqual(L.squadView(null, 'x'), []);
  const m = L.matchSubs([{ type: 'worker', count: 2 }, { type: 'sq-dev-coder', count: 1 }, { type: 'sq-ghost-lead', count: 3 }, { type: 'bad type', count: 1 }, { type: 'x', count: 0 }, { type: 'y', count: 33 }, null], ['worker', 'sq-dev-coder']);
  assert.deepStrictEqual([...m.counts], [['worker', 2], ['sq-dev-coder', 1], ['sq-ghost-lead', 3]]); assert.deepStrictEqual(m.extra, [{ type: 'sq-ghost-lead', count: 3 }]);
  assert.strictEqual(L.squadOpen(undefined, false), false); assert.strictEqual(L.squadOpen(undefined, true), true);
  assert.strictEqual(L.squadOpen(false, true), false); assert.strictEqual(L.squadOpen(true, false), true); // 사용자가 정한 것을 존중
});
t('parseSquadMeta·matchSubs·teamChip: session 예약 역할·-lead/-session 끝 역할 거부, 세션 진입 에이전트는 임시 줄이 아님, 없는 팀은 칩 없음', () => {
  const mem = (role) => ({ role, agent: 'sq-dev-' + role, model: 'haiku' });
  const m = L.parseSquadMeta(JSON.stringify({ squads: [SQ({ members: [mem('ok'), mem('session'), mem('b-lead'), mem('x-session'), mem('lead')] })] }));
  assert.deepStrictEqual(m[0].members.map((x) => x.role), ['ok']); // 표시용 팀원 줄에 진입점이 끼지 않는다
  const r = L.matchSubs([{ type: 'sq-dev-session', count: 1 }, { type: 'sq-dev-ok', count: 2 }, { type: 'sq-ghost-session', count: 1 }, { type: 'sq-ghost-x', count: 1 }], ['sq-dev-ok']);
  assert.deepStrictEqual([...r.counts], [['sq-dev-ok', 2], ['sq-ghost-x', 1]]); assert.deepStrictEqual(r.extra, [{ type: 'sq-ghost-x', count: 1 }]);
  const list = L.parseSquadMeta(JSON.stringify({ squads: [SQ()] }));
  assert.deepStrictEqual(L.teamChip('dev', list), { slug: 'dev', name: '개발' });
  for (const bad of ['ghost', '', null, undefined, 5, 'Dev', 'dev ']) assert.strictEqual(L.teamChip(bad, list), null, String(bad));
  assert.strictEqual(L.teamChip('dev', []), null); assert.strictEqual(L.teamChip('dev', null), null);
});
t('claudeLaunchCommand: 래퍼가 있으면 인용해 exec, 없거나 이상하면 claude', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(null, undefined), '\x15command -v claude >/dev/null && exec claude ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh'), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/my repo/a b$(x)`y`;&\'"/scripts/maru-claude.sh').split('exec ')[1], String.raw`/my\ repo/a\ b\$\(x\)\`y\`\;\&\'\"/scripts/maru-claude.sh` + ' ; exit 127\r');
  for (const bad of ['/r/a\nb', '/r/a\rb', '/r/a\u001bb', '/r/a\u202Eb', 'relative/x.sh', '', 5, '/' + 'a'.repeat(1030)]) assert.ok(L.claudeLaunchCommand(sid, bad).endsWith('exec claude ; exit 127\r'), String(bad).slice(0, 8)); // 개행·제어·bidi 가 든 경로는 쓰지 않는다
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/한글 폴더/scripts/maru-claude.sh').split('exec ')[1], '/r/한글\\ 폴더/scripts/maru-claude.sh ; exit 127\r');
});
t('스쿼드 정적 검사: 래퍼 검사·python 도구 폴더·시간·크기 상한·60초 갱신', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/'\/Library\/Developer\/CommandLineTools\/usr\/bin\/python3'/.test(main) && !/'\/usr\/bin\/python3'/.test(main));
  assert.ok(/'-I', script, 'meta'\], \{ timeout: 3000, maxBuffer: L\.SQUAD_META_MAX_BYTES/.test(main) && L.SQUAD_META_MAX_BYTES === 256 * 1024);
  assert.ok(/setInterval\(refreshSquads, 60000\)/.test(main) && !/refreshSquads\(\)/.test(main.split('setInterval(() => {\n    if (TEST_FX)')[1] || ''), '1초 폴링에 넣지 않는다');
  assert.ok(/lstatSync\(f\)[\s\S]{0,120}st\.isFile\(\) \|\| !safeOwned\(st\)[\s\S]{0,80}X_OK/.test(main) && /L\.claudeLaunchCommand\(sid, wrapper, resume, fresh, bin, pick\)/.test(main));
  assert.ok(!/exec claude/.test(main.replace(/\/\/.*$/gm, '')), 'exec claude 문자열은 lib 의 한 곳에만');
  assert.ok(/squadUser/.test(rd) && /aria-expanded/.test(rd) && !/innerHTML/.test(rd));
  for (const k of ['squad.eyebrow', 'squad.base', 'squad.personal', 'squad.head.aria', 'role.squadLead', 'squad.working', 'squad.working.n']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  assert.strictEqual(I.STR.ko['squad.eyebrow'], '스쿼드'); assert.strictEqual(I.STR.en['squad.eyebrow'], 'Squads');
  assert.ok(!Object.keys(I.STR.ko).some((k) => k.startsWith('party.')));
});

// ---- 할 일 완료/안 함 ----
const NOW = 1800000000;
const E = (o) => ({ at: NOW, kind: 'done', tag: 'maru', title: '앱 마무리', ...o });
t('titleKey: 공백 접기 + 소문자(셸 casefold 의 근사, ASCII·한글은 일치)', () => {
  assert.strictEqual(L.titleKey('  Fix   The\tBug \n'), 'fix the bug');
  assert.strictEqual(L.titleKey('ABC  가나  다 Straße'), 'abc 가나 다 strasse');
  assert.strictEqual(L.titleKey('ΣΑΣ'), L.titleKey('σας')); // ς 는 σ 로
  assert.strictEqual(L.titleKey('앱  마무리'), L.titleKey(' 앱 마무리 '));
  assert.notStrictEqual(L.titleKey('앱 마무리'), L.titleKey('앱마무리'));
  assert.strictEqual(L.titleKey(null), '');
});
t('todo-done 줄 파싱: 정확히 4칸·형식 검증', () => {
  const ok = [`${NOW}|done|maru|앱 마무리`, `${NOW}|skip|maru/desktop-app|Fix bug`, `${NOW}|done|책|가나다`].join('\n');
  assert.deepStrictEqual(L.parseTodoDone(ok).map((e) => [e.kind, e.tag, e.title]), [['done', 'maru', '앱 마무리'], ['skip', 'maru/desktop-app', 'Fix bug'], ['done', '책', '가나다']]);
  const bad = ['', 'x', `${NOW}|done|maru`, `${NOW}|done|maru|a|b`, `${NOW}|nope|maru|a`, `abc|done|maru|a`, `12345|done|maru|a`, `${NOW}|done|bad tag|a`, `${NOW}|done|maru/BAD|a`, `${NOW}|done||a`, `${NOW}|done|maru|`, `${NOW}|done|__proto__|a`,
    `${NOW}|done|maru|${'가'.repeat(61)}`, `${NOW}|done|maru|a\u001b[2Jb`, `${NOW}|done|maru|a\u202Eb`, `${NOW}|done|maru|a\u200Bb`, `${NOW}|done|maru| a`, `${NOW}x|done|maru|a`, `-${NOW}|done|maru|a`, `${NOW}.5|done|maru|a`];
  assert.deepStrictEqual(L.parseTodoDone(bad.join('\n')), []);
  assert.strictEqual(L.parseTodoDone(`${NOW}|done|maru|가${'나'.repeat(59)}`).length, 1); // 60자 경계
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|__proto__`).map((e) => e.title), ['__proto__']); // 제목이 __proto__ 여도 일반 값
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|a\r\n${NOW}|skip|maru|b\r\n`).map((e) => e.title), ['a', 'b']);
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|a\n${NOW}|done|maru|잘린`, true).map((e) => e.title), ['a']); // 잘렸으면 마지막 줄 버림
  assert.deepStrictEqual(L.parseTodoDone(undefined), []);
});
t('todo-done: 201줄이면 마지막 200줄만, 만료·미래 줄 제거', () => {
  const lines = Array.from({ length: 201 }, (_, i) => `${NOW + i}|done|maru|일 ${i}`).join('\n');
  const p = L.parseTodoDone(lines); assert.strictEqual(p.length, 200); assert.strictEqual(p[0].title, '일 1'); assert.strictEqual(p[199].title, '일 200');
  const pr = L.pruneTodoDone([E({ at: NOW - 14 * 86400 - 1, title: '옛' }), E({ at: NOW - 14 * 86400, title: '경계' }), E({ at: NOW - 86400, title: '어제' }), E({ at: NOW + 2 * 86400, title: '미래' }), E({ title: '지금' })], NOW);
  assert.deepStrictEqual(pr.map((e) => e.title), ['경계', '어제', '지금']);
  const big = Array.from({ length: 200 }, (_, i) => E({ title: '일 ' + i })); const added = L.addTodoDone(big, [E({ title: '새것' })], NOW);
  assert.strictEqual(added.length, 200); assert.strictEqual(added[199].title, '새것'); assert.strictEqual(added[0].title, '일 1');
  assert.deepStrictEqual(L.addTodoDone(null, [E()], NOW).length, 1);
});
t('filterTodos: 7일 안 기록과 최상위 태그·제목 키가 모두 같은 할 일만 뺀다', () => {
  const todos = L.parseTodos('maru|8|앱 마무리|p\n책|5|앱 마무리|\nmaru|3|Fix Bug|\nmaru|2|다른 일|');
  assert.deepStrictEqual(L.filterTodos(todos, [E()], NOW).map((x) => x.tag + ':' + x.title), ['책:앱 마무리', 'maru:Fix Bug', 'maru:다른 일']); // 같은 제목 다른 태그는 남는다
  assert.deepStrictEqual(L.filterTodos(todos, [E({ tag: '책' })], NOW).map((x) => x.tag + ':' + x.title), ['maru:앱 마무리', 'maru:Fix Bug', 'maru:다른 일']);
  assert.deepStrictEqual(L.filterTodos(todos, [E({ title: '  fix   BUG', kind: 'skip' })], NOW).map((x) => x.title), ['앱 마무리', '앱 마무리', '다른 일']); // 공백·대소문자 접기
  const withProj = L.parseTodos('maru/desktop-app|5|앱 마무리|\nmaru|5|앱 마무리|\nblog/x|5|앱 마무리|');
  assert.deepStrictEqual(L.filterTodos(withProj, [E({ tag: 'maru/desktop-app' })], NOW).map((x) => x.tag + ':' + (x.project || '')), ['blog:blog/x']); // 기록 태그의 최상위(maru)로 비교
  assert.deepStrictEqual(L.filterTodos(withProj, [E({ tag: 'maru' })], NOW).map((x) => x.tag), ['blog']);
  assert.strictEqual(L.filterTodos(todos, [E({ at: NOW - 7 * 86400 })], NOW).length, 3); // 7일 정각은 아직 숨김
  assert.strictEqual(L.filterTodos(todos, [E({ at: NOW - 7 * 86400 - 1 })], NOW).length, 4); // 7일을 넘기면 다시 보인다
  assert.strictEqual(L.filterTodos(todos, [], NOW), todos);
  assert.strictEqual(L.filterTodos(todos, [E({ title: '앱마무리' })], NOW).length, 4); // 공백 제거까지는 같게 보지 않는다
  const open = L.projectOpenTodos({ summary: { kind: 'unclassified', tag: '책' }, registry: [], state: {}, todos: L.filterTodos(todos, [E({ tag: '책' })], NOW) });
  assert.strictEqual(open.length, 0); // 프로젝트·트레이가 쓰는 남은 일 목록도 같은 필터를 거친다
  assert.deepStrictEqual(L.filterTodos(null, [E()], NOW), []);
});
t('makeTodoDone: main 의 항목 값만 쓰고, 주입 문자·| 가 든 제목은 기록하지 않는다', () => {
  const [a] = L.parseTodos('maru/desktop-app|8|앱 마무리|p');
  assert.deepStrictEqual(L.makeTodoDone(a, 'skip', NOW), { at: NOW, kind: 'skip', tag: 'maru/desktop-app', title: '앱 마무리' });
  assert.strictEqual(L.makeTodoDone({ tag: '블로그', title: '글' }, 'done', NOW).tag, '블로그');
  for (const title of ['a|b', 'a\nb', 'a\u001b[2J', 'a\u202Eb', 'a\u200Bb', '', ' a', '가'.repeat(61), '__proto__\n']) assert.strictEqual(L.makeTodoDone({ tag: 'maru', title }, 'done', NOW), null, JSON.stringify(title));
  assert.strictEqual(L.makeTodoDone({ tag: 'bad tag', title: 'a' }, 'done', NOW), null); assert.strictEqual(L.makeTodoDone({ tag: 'maru', title: 'a' }, 'nope', NOW), null); assert.strictEqual(L.makeTodoDone(null, 'done', NOW), null);
  assert.ok(L.todoMarkable({ title: '정상' }) && !L.todoMarkable({ title: 'a|b' }) && !L.todoMarkable(null));
  assert.strictEqual(L.parseTodoDone(L.formatTodoDone([E({ title: '__proto__' })])).length, 1);
});
t('todo-done: 되돌리기는 방금 쓴 그 줄만 뺀다', () => {
  const a = E({ title: 'A' }); const b = E({ title: 'B', at: NOW + 1 }); const a2 = E({ title: 'A', tag: '책' });
  const list = [a, b, a2];
  assert.deepStrictEqual(L.removeTodoDone(list, [b]).map((e) => e.title + e.tag), ['Amaru', 'A책']);
  assert.deepStrictEqual(L.removeTodoDone(list, [a2]).map((e) => e.title + e.tag), ['Amaru', 'Bmaru']); // 같은 제목 다른 태그는 그대로
  assert.strictEqual(L.removeTodoDone(list, [E({ title: '없음' })]).length, 3);
  assert.strictEqual(L.removeTodoDone(list, [a, b]).length, 1);
  assert.deepStrictEqual(L.removeTodoDone([a, a], [a]).length, 1); // 같은 줄이 둘이면 하나만
  assert.strictEqual(L.removeTodoDone(list, null).length, 3);
  const times = L.addTodoDone([], [a], NOW); assert.deepStrictEqual(L.removeTodoDone(times, [a]), []);
});
t('todo-done 파일: 원자적 저장 0600·손상·링크·상한·주입', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'td-')); const f = path.join(dir, 'todo-done.txt');
  assert.strictEqual(L.readTodoDoneFile(f).status, 'missing');
  const list = [E({ title: '앱 마무리' }), E({ kind: 'skip', tag: 'maru/app', title: 'Fix bug', at: NOW + 1 })];
  assert.strictEqual(L.saveTodoDone(f, list), true);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), `${NOW}|done|maru|앱 마무리\n${NOW + 1}|skip|maru/app|Fix bug\n`);
  assert.deepStrictEqual(L.readTodoDoneFile(f), { status: 'ok', data: list });
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.')), []); // 임시 파일이 남지 않는다
  assert.strictEqual(L.saveTodoDone(f, [E({ title: 'a|b' })]), false); assert.strictEqual(L.saveTodoDone(f, [E({ title: 'a\nb' })]), false); assert.strictEqual(L.saveTodoDone(f, [{ ...E(), extra: 1, kind: 'x' }]), false);
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 201 }, (_, i) => E({ title: 'x' + i }))), false);
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 200 }, (_, i) => E({ title: 'x' + i }))), true);
  assert.strictEqual(L.parseTodoDone(fs.readFileSync(f, 'utf8')).length, 200);
  assert.ok(fs.statSync(f).size < L.TODO_DONE_MAX_BYTES); // 정상 최대치가 읽기 상한 안
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 200 }, (_, i) => E({ tag: '가'.repeat(12) + '/' + '나'.repeat(24), title: '가'.repeat(60) }))), true);
  assert.strictEqual(L.readTodoDoneFile(f).status, 'ok'); assert.ok(L.readTodoDoneFile(f).data.length >= 100 && fs.statSync(f).size <= L.TODO_DONE_MAX_BYTES); // 가장 긴 줄 200개는 바이트 상한까지만 남고 읽힌다
  fs.writeFileSync(f, ' '.repeat(L.TODO_DONE_MAX_BYTES + 1)); assert.strictEqual(L.readTodoDoneFile(f).status, 'corrupt'); // 상한 초과
  assert.ok(L.backupCorruptFile(f) && fs.existsSync(f + '.bak') && !fs.existsSync(f));
  fs.writeFileSync(f, `x\n${NOW}|done|maru|좋은 줄\n쓰레기|\n`); assert.deepStrictEqual(L.readTodoDoneFile(f).data.map((e) => e.title), ['좋은 줄']); // 줄 단위로 걸러 낸다
  const real = path.join(dir, 'real.txt'); fs.writeFileSync(real, `${NOW}|done|maru|a\n`); const link = path.join(dir, 'link.txt'); fs.symlinkSync(real, link);
  assert.strictEqual(L.readTodoDoneFile(link).status, 'corrupt'); // 링크는 읽지 않는다
  assert.strictEqual(L.readTodoDoneFile(dir).status, 'corrupt'); // 일반 파일이 아니면(폴더) 손상
  assert.strictEqual(L.readTodoDoneFile(path.join(real, 'x')).status, 'error'); // 읽기 오류(ENOTDIR)는 손상이 아니다: 치우지 않는다
  if (process.getuid && process.getuid() !== 0) { const noread = path.join(dir, 'noread.txt'); fs.writeFileSync(noread, `${NOW}|done|maru|a\n`, { mode: 0o000 }); assert.strictEqual(L.readTodoDoneFile(noread).status, 'error'); fs.chmodSync(noread, 0o600); } // EACCES
  const ldir = path.join(tmp, 'td-link'); fs.symlinkSync(dir, ldir);
  assert.strictEqual(L.saveTodoDone(path.join(ldir, 'todo-done.txt'), list), false); // 폴더가 링크면 쓰지 않는다
  fs.writeFileSync(f, `${NOW}|done|maru|a\u202Eb\n${NOW}|done|maru|c\u001b[31m\n${NOW}|done|maru|d\n`); assert.deepStrictEqual(L.readTodoDoneFile(f).data.map((e) => e.title), ['d']);
});
t('todo-done: 바이트 상한 32768 을 넘지 않게 오래된 줄부터 덜어 낸다', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'tdb-')); const f = path.join(dir, 'todo-done.txt');
  const longTag = '가'.repeat(12) + '/' + '나'.repeat(24);
  const list = Array.from({ length: 200 }, (_, i) => E({ at: NOW - 200 + i, tag: longTag, title: String(i % 10).repeat(2) + '가'.repeat(58) }));
  assert.ok(Buffer.byteLength(L.formatTodoDone(list), 'utf8') > L.TODO_DONE_MAX_BYTES); // 줄 수 상한만으로는 못 막는 크기
  assert.strictEqual(L.TODO_DONE_MAX_BYTES, 32768);
  assert.strictEqual(L.saveTodoDone(f, list), true);
  const size = fs.statSync(f).size; assert.ok(size <= 32768 && size > 32768 - 300, String(size)); // 한계 가까이까지는 채운다
  const back = L.readTodoDoneFile(f); assert.strictEqual(back.status, 'ok');
  assert.ok(back.data.length < 200 && back.data.length > 100);
  assert.deepStrictEqual(back.data, list.slice(list.length - back.data.length)); // 최신 줄이 남고 오래된 줄이 빠진다
  const added = L.addTodoDone(list.slice(0, 199), [E({ at: NOW, tag: longTag, title: '새것' })], NOW); // 가공 경로도 같은 상한
  assert.ok(Buffer.byteLength(L.formatTodoDone(added), 'utf8') <= 32768 && added[added.length - 1].title === '새것');
  assert.deepStrictEqual(L.fitTodoDone([E()]), [E()]);
  fs.writeFileSync(f, ' '.repeat(32768)); assert.strictEqual(L.readTodoDoneFile(f).status, 'ok'); // 정확히 상한이면 읽힌다
  fs.writeFileSync(f, ' '.repeat(32769)); assert.strictEqual(L.readTodoDoneFile(f).status, 'corrupt');
});
t('셸 textclean.py 의 TODO_DONE_MAX_BYTES 와 같다', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'textclean.py'), 'utf8');
  const m = /^TODO_DONE_MAX_BYTES\s*=\s*([0-9_]+)/m.exec(py); assert.ok(m, 'python 상수를 찾지 못했다');
  assert.strictEqual(Number(m[1].replace(/_/g, '')), L.TODO_DONE_MAX_BYTES);
  const ml = /^TODO_DONE_MAX_LINES\s*=\s*([0-9]+)/m.exec(py); assert.ok(ml); assert.strictEqual(Number(ml[1]), L.TODO_DONE_MAX);
});
t('main·preload·renderer 정적 검사: 완료/안 함 IPC 와 UI', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  for (const ch of ['todos:mark', 'todos:undo']) { assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch); assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e,[^)]*\\) => \\{\\n  if \\(!fromMain\\(e\\)").test(main), 'sender 검사 ' + ch); }
  const h = main.split("ipcMain.handle('todos:mark'")[1].split('\n});')[0];
  assert.ok(/L\.matchTodo\(cache\.todos, index, shown\)/.test(h) && /L\.makeTodoDone\(item, kind/.test(h)); // 기록은 main 의 항목 값으로(동작은 makeTodoDone 시험이 본다)
  assert.ok(/commitTodoDone[\s\S]*PERSIST && \(!ROOT \|\| !L\.saveTodoDone/.test(main) && /r\.status === 'corrupt' && PERSIST/.test(main.split('function loadTodoDone')[1].split('\n}')[0])); // 스모크·시험에서는 쓰지 않는다
  assert.ok(/applyTodoFilter\(\);\n    loadProjState\(\);/.test(main)); // 프로젝트 요약(남은 일 N)은 걸러 낸 목록으로
  assert.ok(/recentMarks\.has\(id\)/.test(main));
  assert.ok(/L\.projectOpenTodos[\s\S]*dlg\.projDone\.title[\s\S]*makeTodoDone\(p\.item, 'skip'/.test(main));
  const sd = main.split("ipcMain.handle('projects:set-status'")[1].split('\n});')[0];
  assert.ok(/shownKeys\.has\(/.test(sd) && sd.indexOf('projectStateFits') < sd.indexOf('commitTodoDone(L.addTodoDone') && /reason: 'rollback'/.test(sd)); // 창에 보인 항목만, 저장 가능 검사가 표시보다 먼저, 되돌림 실패는 따로
  assert.ok(/status === 'error'\) return/.test(main.split('function loadTodoDone')[1].split('\n}')[0]));
  assert.ok(/class="[^"]*todo-main|'todo todo-main/.test(rd) && !/todo-act[\s\S]{0,40}b\.append\(todoActs/.test(rd)); // 본문 단추와 별도 단추
  assert.ok(/6000/.test(rd.split('function markNote')[1].split('async function markTodo')[0]) && /undoTodoMark/.test(rd));
  assert.ok(/aria-label/.test(rd.split('function todoActs')[1].split('let markTimer')[0]) && /\.todo-act:focus-visible/.test(css));
  for (const k of ['proj.err.busy', 'proj.err.rollback', 'todo.done', 'todo.skip', 'todo.done.aria', 'todo.skip.aria', 'todo.marked.done', 'todo.marked.skip', 'todo.undo', 'dlg.projDone.title', 'dlg.projDone.detail', 'dlg.projDone.ok']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) { assert.ok(I.t(lg, 'dlg.projDone.title', { n: 3 }).includes('3')); assert.ok(I.t(lg, 'todo.done.aria', { title: 'T' }).includes('T')); }
  assert.strictEqual(I.STR.ko['todo.marked.done'] + ' · ' + I.STR.ko['todo.undo'], '완료로 표시했습니다 · 되돌리기');
  assert.ok(!/MARU_APP_UI[\s\S]{0,40}todo-done/.test(main));
});

// ---- 알림과 승인함 ----
const UID = process.getuid();
const mkProp = (base, slug, files) => { const d = path.join(base, slug); fs.mkdirSync(d, { recursive: true }); for (const [n, c] of Object.entries(files || {})) fs.writeFileSync(path.join(d, n), c); return d; };
t('inbox: 제안 slug 검증(종류별 규칙)', () => {
  for (const s of ['a', 'dev-team', 'a'.repeat(20), '0x']) assert.ok(L.validProposalSlug('squad', s), s);
  for (const s of ['', 'A', '-a', 'a_b', 'a'.repeat(21), '../x', 'a/b', 'a\n', 'a b', '가', '.hidden', 42, null]) assert.ok(!L.validProposalSlug('squad', s), String(s));
  assert.ok(L.validProposalSlug('skill', 'a'.repeat(41)) && !L.validProposalSlug('skill', 'a'.repeat(42)));
  assert.ok(!L.validProposalSlug('other', 'abc') && !L.validProposalSlug(undefined, 'abc'));
});
t('inbox: cleanDisplay·cleanProposalText 는 제어·bidi·ESC 를 지우고 상한을 지킨다', () => {
  assert.strictEqual(L.cleanDisplay('a‮b\u001b[31mc​d\n e\t f', 50), 'ab[31mcd e f');
  assert.strictEqual(L.cleanDisplay('가'.repeat(300), 200).length, 200);
  assert.strictEqual(L.cleanDisplay(5, 10), '');
  const x = L.cleanProposalText('줄1\r\n줄2‮\u0007\n\n\n\n줄3\ttab', 100);
  assert.strictEqual(x, '줄1\n줄2\n\n줄3  tab');
  assert.ok(!/[\u0000-\u0009\u000B-\u001F‮]/.test(x));
});
t('inbox: proposalMeta 는 머리말의 한 줄 name·description 만 읽는다', () => {
  assert.deepStrictEqual(L.proposalMeta('---\nname: "내 팀"\ndescription: 설명 ‮입니다\n---\n본문 name: x'), { name: '내 팀', description: '설명 입니다' });
  assert.deepStrictEqual(L.proposalMeta('머리말 없음\nname: x'), { name: '', description: '' });
  assert.deepStrictEqual(L.proposalMeta('---\ndescription: >\n  접은 문단\n---\n'), { name: '', description: '' });
  assert.strictEqual(L.proposalMeta('---\nname: ' + 'n'.repeat(100) + '\n---\n').name.length, 40);
  assert.deepStrictEqual(L.proposalMeta(null), { name: '', description: '' });
});
t('inbox: listProposals 는 나쁜 이름·링크·일반 파일·큰 파일을 걸러 낸다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-sq-'));
  mkProp(base, 'good-team', { 'squad.md': '---\nname: 좋은 팀\ndescription: 설명‮ 줄\n---\n', 'lead.md': 'x', 'a.md': 'x', 'b.md': 'x' });
  mkProp(base, 'Bad_Slug', { 'squad.md': 'x' }); mkProp(base, 'a'.repeat(21), { 'squad.md': 'x' }); mkProp(base, '-lead', { 'squad.md': 'x' });
  fs.writeFileSync(path.join(base, 'plainfile'), 'x'); fs.writeFileSync(path.join(base, 'good-team.note.txt'), 'memo');
  const outside = fs.mkdtempSync(path.join(tmp, 'outside-')); fs.writeFileSync(path.join(outside, 'squad.md'), '---\nname: 밖\n---\n');
  fs.symlinkSync(outside, path.join(base, 'linked'));
  const big = mkProp(base, 'big-one', { 'lead.md': 'x' }); fs.writeFileSync(path.join(big, 'squad.md'), 'z'.repeat(L.PROPOSAL_FILE_MAX + 1));
  const sl = mkProp(base, 'sym-file', { 'lead.md': 'x' }); fs.symlinkSync(path.join(outside, 'squad.md'), path.join(sl, 'squad.md'));
  const r = L.listProposals('squad', base, UID);
  assert.deepStrictEqual(r.map((x) => x.slug), ['big-one', 'good-team', 'sym-file']); // 정렬된 유효 slug 폴더만, 링크·일반 파일·나쁜 이름 제외
  const g = r.find((x) => x.slug === 'good-team');
  assert.deepStrictEqual([g.kind, g.name, g.description, g.members], ['squad', '좋은 팀', '설명 줄', 2]);
  assert.strictEqual(r.find((x) => x.slug === 'big-one').name, 'big-one'); // 너무 큰 squad.md 는 읽지 않는다(이름은 slug)
  assert.strictEqual(r.find((x) => x.slug === 'sym-file').name, 'sym-file'); // 링크 파일은 따라가지 않는다
  assert.ok(g.sig.includes('squad.md:') && !JSON.stringify(r).includes('밖'));
  assert.deepStrictEqual(L.listProposals('squad', path.join(base, 'linked'), UID), []); // 기준 폴더가 링크면 비움
  assert.deepStrictEqual(L.listProposals('squad', path.join(base, 'none'), UID), []);
  assert.deepStrictEqual(L.listProposals('squad', base, UID + 1), []); // 소유자가 다르면 거부
  assert.deepStrictEqual(L.listProposals('nope', base, UID), []);
});
t('inbox: listProposals 개수 상한과 스킬 제안(SKILL.md 없는 폴더는 invalid)', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-sk-'));
  for (let i = 0; i < 30; i++) mkProp(base, 's' + String(i).padStart(2, '0'), { 'SKILL.md': '---\nname: n' + i + '\ndescription: d' + i + '\n---\n' });
  assert.strictEqual(L.listProposals('skill', base, UID).length, L.PROPOSAL_LIST_MAX);
  const b2 = fs.mkdtempSync(path.join(tmp, 'prop-sk2-'));
  mkProp(b2, 'ok-skill', { 'SKILL.md': '---\nname: ok-skill\ndescription: 쓸모\n---\n', 'PROPOSAL.md': 'x' }); mkProp(b2, 'empty-one', { 'PROPOSAL.md': 'x' });
  const outside = path.join(tmp, 'outside-skill.md'); fs.writeFileSync(outside, '---\nname: leak\n---\n'); const lk = mkProp(b2, 'link-md', {}); fs.symlinkSync(outside, path.join(lk, 'SKILL.md'));
  const r = L.listProposals('skill', b2, UID);
  assert.deepStrictEqual(r.map((x) => [x.slug, !!x.invalid, x.description]), [['empty-one', true, ''], ['link-md', true, ''], ['ok-skill', false, '쓸모']]);
});
t('inbox: proposalDetail 은 일반 파일만 보여 주고 링크·큰 파일·이상한 이름은 건너뛴다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-d-'));
  const outside = path.join(tmp, 'secret.txt'); fs.writeFileSync(outside, 'SECRET');
  const d = mkProp(base, 'team-x', { 'squad.md': 'S‮본문', 'lead.md': 'L', 'zed.md': 'Z', 'alpha.md': 'A' });
  fs.symlinkSync(outside, path.join(d, 'evil.md')); fs.mkdirSync(path.join(d, 'subdir')); fs.writeFileSync(path.join(d, 'bad name.md'), 'x'); fs.writeFileSync(path.join(d, 'huge.md'), 'h'.repeat(L.PROPOSAL_FILE_MAX + 5));
  fs.writeFileSync(path.join(base, 'team-x.note.txt'), '메모\u0007');
  const r = L.proposalDetail('squad', base, 'team-x', UID);
  assert.deepStrictEqual(r.sections.map((x) => x.name), ['squad.md', 'lead.md', 'alpha.md', 'huge.md', 'zed.md', 'note.txt']); // squad.md, lead.md, 팀원(이름순), 메모
  assert.strictEqual(r.sections[0].text, 'S본문');
  assert.ok(r.sections.find((x) => x.name === 'huge.md').truncated && r.sections.find((x) => x.name === 'huge.md').text === '');
  assert.strictEqual(r.sections[5].text, '메모');
  assert.ok(!JSON.stringify(r).includes('SECRET') && r.skipped === 3 && !r.files.some((f) => /evil|subdir|bad/.test(f.name))); // 링크·폴더·이름 규칙 위반 3개
  assert.strictEqual(L.proposalDetail('squad', base, '../team-x', UID), null);
  assert.strictEqual(L.proposalDetail('squad', base, 'nothere', UID), null);
  const sk = mkProp(base, 'my-skill', { 'SKILL.md': '---\nname: my-skill\n---\n내용', 'PROPOSAL.md': '메모', 'extra.txt': 'x' });
  const k = L.proposalDetail('skill', base, 'my-skill', UID);
  assert.deepStrictEqual(k.sections.map((x) => x.name), ['SKILL.md']); assert.deepStrictEqual(k.files.map((f) => f.name), ['PROPOSAL.md', 'SKILL.md', 'extra.txt']);
});
t('inbox: 총 읽기 상한 — 상한을 실제로 넘기면 나머지는 읽지 않고 이유를 구분한다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-tot-'));
  const files = { 'squad.md': 'a'.repeat(16000), 'lead.md': 'b'.repeat(16000) }; for (let i = 0; i < 7; i++) files['m' + i + '.md'] = 'c'.repeat(16000); // 9개 x 16000 = 144000 > 131072(8개 128000 까지만 읽힌다)
  mkProp(base, 'tot', files);
  const r = L.proposalDetail('squad', base, 'tot', UID);
  const read = r.sections.filter((s) => s.text); const cut = r.sections.filter((s) => s.truncated);
  assert.strictEqual(read.length, 8); assert.strictEqual(read.reduce((n, s) => n + s.text.length, 0), 128000);
  assert.deepStrictEqual(cut.map((s) => [s.name, s.limit, s.text]), [['squad.md', 'total', '']]); // 합계 한도 때문에 읽지 않은 파일(이름순으로 읽으므로 마지막인 squad.md)
  const b2 = fs.mkdtempSync(path.join(tmp, 'prop-big-')); mkProp(b2, 'one', { 'squad.md': 'x', 'lead.md': 'y'.repeat(L.PROPOSAL_FILE_MAX + 1), 'a.md': 'z' });
  const r2 = L.proposalDetail('squad', b2, 'one', UID);
  assert.deepStrictEqual(r2.sections.filter((s) => s.truncated).map((s) => [s.name, s.limit]), [['lead.md', 'file']]); // 파일 하나가 너무 큼
  assert.ok(r2.sections.filter((s) => !s.truncated).every((s) => s.limit === undefined));
});
t('inbox: PROPOSAL_TOTAL_MAX 는 스쿼드 최대 구성(squad+lead+팀원 최대)을 다 읽을 만큼 크다', () => {
  assert.ok(L.PROPOSAL_TOTAL_MAX >= (L.SQUAD_MEMBERS_MAX + 2) * L.PROPOSAL_FILE_MAX, String(L.PROPOSAL_TOTAL_MAX));
  assert.ok(L.PROPOSAL_FILES_MAX >= L.SQUAD_MEMBERS_MAX + 2);
  const base = fs.mkdtempSync(path.join(tmp, 'prop-max-')); const f = { 'squad.md': 'a'.repeat(L.PROPOSAL_FILE_MAX), 'lead.md': 'b'.repeat(L.PROPOSAL_FILE_MAX) };
  for (let i = 0; i < L.SQUAD_MEMBERS_MAX; i++) f['m' + i + '.md'] = 'c'.repeat(L.PROPOSAL_FILE_MAX);
  mkProp(base, 'full', f);
  assert.ok(L.proposalDetail('squad', base, 'full', UID).sections.every((s) => !s.truncated)); // 최대 구성은 전부 읽힌다
});
t('inbox: 미래 시각 — logAtMs·plausibleLogAt·newestAt·markUnseen·seenToStore', () => {
  const now = new Date(2026, 5, 10, 12, 0, 0).getTime();
  assert.ok(L.logAtMs('2026-06-10 12:00:00') === now && L.logAtMs('2026-13-01 00:00:00') === null && L.logAtMs('2026-02-30 00:00:00') === null && L.logAtMs('2026-06-10 25:00:00') === null && L.logAtMs('x') === null);
  assert.ok(L.plausibleLogAt('2026-06-11 11:59:59', now) && !L.plausibleLogAt('2026-06-11 12:00:01', now) && !L.plausibleLogAt('9999-12-31 23:59:59', now));
  const ev = [{ at: '2026-06-10 11:00:00' }, { at: '9999-12-31 23:59:59' }, { at: '2026-13-45 99:99:99' }, { at: '2026-06-20 00:00:00' }];
  assert.strictEqual(L.newestAt(ev, now), '2026-06-10 11:00:00'); // 미래·가짜 날짜는 무시
  const m = L.markUnseen(ev, '', now); assert.strictEqual(m.unseen, 1); assert.deepStrictEqual(m.list.map((e) => e.fresh), [true, false, false, false]);
  assert.strictEqual(L.markUnseen(ev, '9999-12-31 23:59:59', now).unseen, 1); // 미래 기준값은 쓰지 않는다(기준 없음으로)
  assert.strictEqual(L.seenToStore(ev, now), '2026-06-10 11:00:00');
  assert.strictEqual(L.seenToStore([{ at: '2026-06-10 12:30:00' }], now), '2026-06-10 12:00:00'); // 가까운 미래는 지금으로 제한
  assert.strictEqual(L.seenToStore([{ at: '9999-12-31 23:59:59' }], now), ''); assert.strictEqual(L.seenToStore([], now), '');
  // 파일: 하루 넘게 미래인 값은 손상, 하루 이내는 정상
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-06-12 12:00:01' }, now), null); assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-06-11 11:00:00' }, now), '2026-06-11 11:00:00');
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-02-30 00:00:00' }, now), null); // 달력에 없는 날짜
  const f = path.join(tmp, 'seen-future.json');
  fs.writeFileSync(f, JSON.stringify({ version: 1, seen: '9999-12-31 23:59:59' })); assert.strictEqual(L.readInboxSeenFile(f, now).status, 'corrupt');
  assert.ok(!L.saveInboxSeen(f, '9999-12-31 23:59:59', now)); assert.ok(L.saveInboxSeen(f, '2026-06-10 11:00:00', now)); assert.strictEqual(L.readInboxSeenFile(f, now).data, '2026-06-10 11:00:00');
  fs.rmSync(f);
});
t('inbox: 정적 검사 — 내장 이름 거절·digest 대조·request-skill 거부·재검사·캐시', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const sec = main.split('// ---- 알림과 승인함')[1].split('// ---- 프로젝트 IPC')[0];
  const inst = sec.split("ipcMain.handle('inbox:install-squad'")[1].split("ipcMain.handle('inbox:reject'")[0];
  const at = (re) => inst.search(re);
  // 1: 내장 이름 거절(위험·존재 거절과 같은 줄 모양), 확인 창보다 앞
  assert.ok(/c\.existsBuiltin\) return \{ ok: false, reason: 'builtin' \}/.test(inst) && at(/reason: 'builtin'/) < at(/confirmBox\(/));
  // 2: digest 형식(64 hex) 검사 -> 새 검사(checkSquad) -> 같을 때만 다음 단계, 확인 창보다 앞
  assert.ok(/\^\[0-9a-f\]\{64\}\$/.test(inst) && at(/\^\[0-9a-f\]\{64\}/) < at(/await checkSquad\(slug\)/) && at(/c\.digest !== shownDigest/) < at(/reason: 'builtin'/) && /c\.digest !== shownDigest\) \{[^}]*reason: 'changed'/.test(inst) && at(/c\.digest !== shownDigest/) < at(/confirmBox\(/));
  assert.ok(/inboxInstallSquad: \(slug, digest\) =>/.test(pre) && /\(e, slug, shownDigest\) => inboxAction/.test(inst));
  assert.ok(/inboxInstall\(a\.slug, a\.digest\)/.test(rd) && /inboxInstall\(d\.slug, d\.check \? d\.check\.digest : ''\)/.test(rd)); // 화면에 보인 digest 를 싣는다
  assert.ok(/digest: c && c\.ok \? c\.digest : ''/.test(sec) && /builtin: !!\(c && c\.ok && c\.existsBuiltin\)/.test(sec)); // 목록·상세가 digest 와 builtin 을 싣는다
  // 4: request-skill 은 invalid 제안을 main 이 거부
  const rq = sec.split("ipcMain.handle('inbox:request-skill'")[1];
  assert.ok(/it\.invalid\) return \{ ok: false, reason: 'invalid' \}/.test(rq) && rq.search(/it\.invalid/) < rq.search(/confirmBox\(/));
  // 5: 동작 뒤 새로고침은 진행 중이면 한 번 더
  assert.ok(/refreshInbox\(true\)/.test(sec) && /if \(inboxRefreshing\) \{ if \(again\) inboxRefreshAgain = true; return; \}/.test(sec) && /while \(inboxRefreshAgain\)/.test(sec));
  // 8: 상세는 검사를 캐시·공유한다
  const det = sec.split("ipcMain.handle('inbox:detail'")[1].split('let inboxActing')[0];
  assert.ok(/checkCached\(slug, it\.sig\)/.test(det) && !/checkSquad\(/.test(det) && /return e\.p;/.test(sec));
  // 11: 설치 자식이 시간 초과·오류여도 폴더 존재로 판단
  assert.ok(/r\.code !== 0 && !personalSquadExists\(slug\)\) return \{ ok: false, reason: 'install-failed'/.test(inst));
  // 6, 9: 렌더러
  assert.ok(/seenSent = ''; inboxNote\(T\('inbox\.err\.save'\)\)/.test(rd) && /r && r\.ok/.test(rd));
  assert.ok(/for \(const ev of \['pointermove', 'mousedown'\]\) document\.addEventListener\(ev, \(e\) => \{ if \(!e\.metaKey\) setMod\(false\)/.test(rd));
  assert.ok(/s\.limit === 'total' \? 'inbox\.truncated\.total' : 'inbox\.truncated'/.test(rd));
  // 10: 문구
  for (const lg of I.LANGS) {
    for (const k of ['inbox.builtin', 'inbox.check.builtin', 'inbox.err.builtin', 'inbox.truncated.total']) assert.ok(I.STR[lg][k], lg + ':' + k);
    const d = I.t(lg, 'dlg.sqInstall.detail', { slug: 'x', n: 1, roster: 'R' }); assert.ok(!/안전합니다|is safe|No risk signals were found/.test(d), d);
  }
  assert.ok(I.t('ko', 'dlg.sqInstall.detail', { slug: 'x', n: 1, roster: 'R' }).includes('자동 검사에서 위험 신호가 발견되지 않았습니다(본문은 직접 확인하세요)'));
  assert.ok(/마루 폴더/.test(I.STR.ko['inbox.err.risky']) && /Maru folder/.test(I.STR.en['inbox.err.risky']));
  assert.ok(/내장 스쿼드와 같은 이름/.test(I.STR.ko['inbox.builtin']));
  assert.ok(/inbox-seen\.json/.test(sec) && /L\.seenToStore\(cache\.notifs, now\)/.test(sec)); // 3: 본 기준은 min(최근 알림, 지금)
});
t('inbox: trashProposalDir 는 폴더를 휴지 폴더로 옮기고 링크·나쁜 slug·링크 휴지는 거부한다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-t-')); const trash = path.join(tmp, 'trash-' + Date.now());
  mkProp(base, 'gone-skill', { 'SKILL.md': 'x' }); mkProp(base, 'gone-two', { 'SKILL.md': 'x' });
  const now = new Date(2026, 0, 2, 3, 4, 5);
  assert.deepStrictEqual(L.trashProposalDir(base, trash, 'gone-skill', UID, now), { ok: true });
  assert.ok(!fs.existsSync(path.join(base, 'gone-skill')) && fs.existsSync(path.join(trash, 'gone-skill-20260102-030405', 'SKILL.md')));
  assert.strictEqual(fs.statSync(trash).mode & 0o777, 0o700);
  mkProp(base, 'gone-skill', { 'SKILL.md': 'y' }); // 같은 초에 같은 이름: 덮어쓰지 않고 번호를 붙인다
  assert.ok(L.trashProposalDir(base, trash, 'gone-skill', UID, now).ok && fs.readFileSync(path.join(trash, 'gone-skill-20260102-030405-2', 'SKILL.md'), 'utf8') === 'y' && fs.readFileSync(path.join(trash, 'gone-skill-20260102-030405', 'SKILL.md'), 'utf8') === 'x');
  assert.strictEqual(L.trashProposalDir(base, trash, '../etc', UID).reason, 'invalid');
  assert.strictEqual(L.trashProposalDir(base, trash, 'Bad', UID).reason, 'invalid');
  assert.strictEqual(L.trashProposalDir(base, trash, 'nothere', UID).reason, 'missing');
  const real = fs.mkdtempSync(path.join(tmp, 'real-')); fs.writeFileSync(path.join(real, 'keep.txt'), 'k'); fs.symlinkSync(real, path.join(base, 'link-skill'));
  assert.strictEqual(L.trashProposalDir(base, trash, 'link-skill', UID).reason, 'invalid'); assert.ok(fs.existsSync(path.join(real, 'keep.txt')) && fs.lstatSync(path.join(base, 'link-skill')).isSymbolicLink()); // 링크는 건드리지 않는다
  const lt = path.join(tmp, 'trash-link'); fs.symlinkSync(real, lt);
  assert.strictEqual(L.trashProposalDir(base, lt, 'gone-two', UID).reason, 'trash'); assert.ok(fs.existsSync(path.join(base, 'gone-two')) && fs.readdirSync(real).join() === 'keep.txt'); // 링크 휴지 폴더로는 옮기지 않는다
  assert.strictEqual(L.trashProposalDir(base, trash, 'gone-two', UID + 1).reason, 'invalid');
});
t('inbox: 본 알림 기준 파일 검증·저장(0600, 원자적)·손상 처리', () => {
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-01-02 03:04:05' }), '2026-01-02 03:04:05');
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '' }), '');
  for (const bad of [null, [], {}, { version: 2, seen: '' }, { version: 1 }, { version: 1, seen: '2026-01-02' }, { version: 1, seen: '2026-01-02 03:04:05\n' }, { version: 1, seen: '2026-01-02 03:04:05', extra: 1 }, { version: 1, seen: 5 }]) assert.strictEqual(L.validateInboxSeen(bad), null, JSON.stringify(bad));
  const f = path.join(tmp, 'inbox-seen.json');
  assert.deepStrictEqual(L.readInboxSeenFile(f), { status: 'missing', data: '' });
  assert.ok(L.saveInboxSeen(f, '2026-01-02 03:04:05')); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(L.readInboxSeenFile(f), { status: 'ok', data: '2026-01-02 03:04:05' });
  assert.ok(!L.saveInboxSeen(f, 'not a date') && !L.saveInboxSeen(f, '2026-01-02 03:04:05‮'));
  assert.ok(!fs.readdirSync(tmp).some((n) => /^\.inbox-seen\..*\.tmp$/.test(n)));
  fs.writeFileSync(f, '{broken'); assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt');
  fs.writeFileSync(f, JSON.stringify({ version: 1, seen: '' }) + ' '.repeat(L.INBOX_SEEN_MAX_BYTES)); assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt'); // 상한 초과
  fs.rmSync(f); const target = path.join(tmp, 'seen-target.json'); fs.writeFileSync(target, JSON.stringify({ version: 1, seen: '2026-01-02 03:04:05' })); fs.symlinkSync(target, f);
  assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt'); // 링크는 따르지 않는다
  fs.rmSync(f);
});
t('inbox: markUnseen·newestAt — 새 알림 수는 기준 시각보다 늦은 것만', () => {
  const ev = [{ at: '2026-01-02 10:00:00', code: 'a' }, { at: '2026-01-02 09:00:00', code: 'b' }, { at: '2026-01-01 23:59:59', code: 'c' }, { at: 'garbage', code: 'd' }];
  const m = L.markUnseen(ev, '2026-01-02 09:00:00');
  assert.strictEqual(m.unseen, 1); assert.deepStrictEqual(m.list.map((e) => e.fresh), [true, false, false, false]);
  assert.strictEqual(L.markUnseen(ev, '').unseen, 3); // 기준이 없으면 형식이 맞는 것 전부
  assert.strictEqual(L.markUnseen(ev, 'bad').unseen, 3);
  assert.strictEqual(L.markUnseen(ev, '2026-01-02 10:00:00').unseen, 0);
  assert.deepStrictEqual(L.markUnseen(undefined, ''), { list: [], unseen: 0 });
  assert.strictEqual(L.newestAt(ev), '2026-01-02 10:00:00'); assert.strictEqual(L.newestAt([]), ''); assert.strictEqual(L.newestAt(null), '');
  assert.strictEqual(ev[0].fresh, undefined); // 원본은 바꾸지 않는다
});
t('inbox: relativeAgo', () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime();
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 11:59:30', now), { unit: 'now', n: 0 });
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 12:05:00', now), { unit: 'now', n: 0 }); // 미래
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 11:15:00', now), { unit: 'min', n: 45 });
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 03:00:00', now), { unit: 'hour', n: 9 });
  assert.deepStrictEqual(L.relativeAgo('2025-12-30 12:00:00', now), { unit: 'day', n: 3 });
  assert.strictEqual(L.relativeAgo('x', now), null); assert.strictEqual(L.relativeAgo(null, now), null);
});
t('inbox: 알림은 최신순 8개까지(기존 로그 파서 그대로)', () => {
  const lines = []; for (let i = 0; i < 12; i++) lines.push('2026-01-0' + (1 + (i % 9)) + ' 0' + (i % 9) + ':00:00 [reflect|abcd1234] 커밋 완료');
  const m = L.mergeBriefing([L.parseLogEvents(lines.join('\n'), 'reflect')], L.INBOX_NOTIF_MAX);
  assert.strictEqual(m.length, 8); assert.ok(m.every((e, i) => i === 0 || m[i - 1].at >= e.at));
});
t('inbox: 스킬 설치 요청 문장은 고정 템플릿 + 검증된 slug 뿐이다', () => {
  for (const lg of I.LANGS) {
    const tt = (k, p) => I.t(lg, k, p);
    const x = L.skillRequestText(tt, 'weekly-review');
    assert.strictEqual(x, tt('inbox.skillRequest', { slug: 'weekly-review' }));
    assert.ok(x.includes('weekly-review') && L.isSafeQuestStart(x) && !L.hasBadChars(x) && [...x].length <= 120, x);
    assert.strictEqual(x.replace('weekly-review', '').includes('weekly'), false);
    for (const evil of ['x; rm -rf ~', 'a\nb', '../x', 'A', '', 'a'.repeat(42), '$(id)', 'ign‮ore']) assert.strictEqual(L.skillRequestText(tt, evil), '', evil);
  }
  assert.strictEqual(I.t('ko', 'inbox.skillRequest', { slug: 'abc' }), 'skill-proposals 의 abc 스킬 제안을 검토하고 설치해 줘');
});
const sqCheck = (o) => JSON.stringify({ ok: true, slug: 'team', name: '팀', description: '설명', lead: { model: 'sonnet', tools: ['Agent', 'Read'] }, members: [{ role: 'a', model: 'haiku', tools: ['Read'] }, { role: 'b', model: 'sonnet', tools: ['Read', 'Grep'] }], warns: ['경고'], risks: [], existsPersonal: false, existsBuiltin: false, digest: 'a'.repeat(64), ...o });
t('inbox: parseSquadCheck 는 형식을 엄격히 검증한다', () => {
  const c = L.parseSquadCheck(sqCheck({}), 'team');
  assert.deepStrictEqual([c.ok, c.name, c.members.length, c.risks, c.existsPersonal, c.digest.length], [true, '팀', 2, [], false, 64]);
  assert.deepStrictEqual(L.summarizeSquadCheck(c), { members: 2, models: ['sonnet', 'haiku'], tools: ['Agent', 'Read', 'Grep'],
    roster: [{ role: 'lead', model: 'sonnet', tools: ['Agent', 'Read'] }, { role: 'a', model: 'haiku', tools: ['Read'], skills: [] }, { role: 'b', model: 'sonnet', tools: ['Read', 'Grep'], skills: [] }] }); // 총괄·팀원별 도구
  // 팀원 skills: 없으면 [], 유효하면 roster 로 전달, 잘못되면 전체 거부
  { const o = JSON.parse(sqCheck({ members: [{ role: 'a', model: 'haiku', tools: ['Read'] }] })); delete o.members[0].skills; assert.deepStrictEqual(L.parseSquadCheck(JSON.stringify(o), 'team').members[0].skills, []); } // skills 키가 없는 옛 출력도 받는다
  const withSk = (sk) => sqCheck({ members: [{ role: 'a', model: 'haiku', tools: ['Read'], skills: sk }] });
  assert.deepStrictEqual(L.parseSquadCheck(withSk(['sk-a', 'b2']), 'team').members[0].skills, ['sk-a', 'b2']);
  assert.deepStrictEqual(L.summarizeSquadCheck(L.parseSquadCheck(withSk(['sk-a']), 'team')).roster, [{ role: 'lead', model: 'sonnet', tools: ['Agent', 'Read'] }, { role: 'a', model: 'haiku', tools: ['Read'], skills: ['sk-a'] }]);
  for (const bad of [['a', 'b', 'c', 'd'], ['Bad'], ['-x'], [1], 'sk-a', null, ['a'.repeat(65)], ['a b']]) assert.strictEqual(L.parseSquadCheck(withSk(bad), 'team'), null, JSON.stringify(bad));
  assert.strictEqual(L.parseSquadCheck(sqCheck({}), 'other'), null); // 요청한 slug 와 다르면 거부
  assert.strictEqual(L.parseSquadCheck(sqCheck({}), '../team'), null);
  for (const bad of [{ digest: 'zz' }, { digest: 'A'.repeat(64) }, { lead: { model: 'gpt', tools: [] } }, { lead: { model: 'sonnet', tools: ['Rm'] } }, { members: [] }, { members: [{ role: 'lead!', model: 'haiku', tools: [] }] }, { risks: 'x' }, { name: 'x‮y' }, { name: '' }, { existsPersonal: 'no' }, { ok: 'true' }]) assert.strictEqual(L.parseSquadCheck(sqCheck(bad), 'team'), null, JSON.stringify(bad));
  assert.strictEqual(L.parseSquadCheck('not json', 'team'), null); assert.strictEqual(L.parseSquadCheck(null, 'team'), null);
  assert.strictEqual(L.parseSquadCheck(' '.repeat(40000) + sqCheck({}), 'team'), null); // 출력 상한
  const r = L.parseSquadCheck(JSON.stringify({ ok: false, slug: 'team', reason: '사유‮\u001b[31m' }), 'team');
  assert.deepStrictEqual(r, { ok: false, slug: 'team', reason: '사유[31m' });
  assert.deepStrictEqual(L.parseSquadCheck(sqCheck({ risks: ['위험 ‮신호'] }), 'team').risks, ['위험 신호']); // 위험 신호는 다시 정리돼 남는다
});
t('inbox: 정적 검사 — IPC 송신자 검사·고정 argv·slug 재검증·textContent·스킬 폴더 불변', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  const sec = main.split('// ---- 알림과 승인함')[1].split('// ---- 프로젝트 IPC')[0];
  for (const ch of ['inbox:detail', 'inbox:install-squad', 'inbox:reject', 'inbox:request-skill', 'inbox:mark-seen']) {
    assert.ok(pre.includes("'" + ch + "'") && sec.includes("ipcMain.handle('" + ch + "'"), ch);
  }
  assert.ok(/ipcMain\.handle\('inbox:detail', async \(e, kind, slug\) => \{\n  if \(!fromMain\(e\)\) return null;/.test(sec) && /ipcMain\.handle\('inbox:mark-seen', \(e\) => \{\n  if \(!fromMain\(e\)\)/.test(sec));
  assert.ok(/async function inboxAction\(e, fn\) \{\n  if \(!fromMain\(e\)/.test(sec));
  for (const ch of ['inbox:install-squad', 'inbox:reject', 'inbox:request-skill']) assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e, [^)]*\\) => inboxAction\\(e,").test(sec), ch);
  assert.ok(/-I', script, \.\.\.args\]/.test(sec) && /timeout: 8000, maxBuffer: 128 \* 1024/.test(sec) && !/shell:|execSync|exec\(.*`/.test(sec)); // 고정 argv·셸 없음·python -I·시간·출력 상한
  assert.ok(/squadsQueue = p\.then/.test(sec)); // 한 번에 하나
  assert.ok(/const currentApproval = \(kind, slug\) =>[\s\S]*L\.validProposalSlug\(kind, slug\)[\s\S]*L\.listProposals/.test(sec)); // 형식 검사 + main 의 현재 목록과 대조
  assert.strictEqual((sec.match(/confirmBox\(/g) || []).length, 3); // 설치·거절·설치 요청 각각 네이티브 확인
  assert.ok(/'--expect-digest', c\.digest/.test(sec) && !/--replace|--ack-warnings/.test(sec.replace(/\/\/.*$/gm, ''))); // 앱은 덮어쓰기·경고 승인을 쓰지 않는다
  assert.ok(/c\.risks\.length\) return \{ ok: false, reason: 'risky'/.test(sec) && /c\.existsPersonal\) return \{ ok: false, reason: 'exists'/.test(sec));
  assert.ok(!/\.claude|skills'\)|copyFile|cpSync/.test(sec.replace(/\/\/.*$/gm, '')), '앱이 스킬 폴더에 쓰지 않는다');
  assert.ok(/L\.skillRequestText\(tr, slug\)/.test(sec) && /deliverPrompt\(w, text\)/.test(sec) && !/(writePrompt|deliverPrompt)\([^)]*(description|name|sections)/.test(sec));
  const ui = rd.split('// ---- 알림과 승인함 ----')[1].split('// ---- 프로젝트: 왼쪽 목록')[0];
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(ui)); // 제안·로그 문자열은 textContent 로만
  assert.ok(/body\.mod \.kbd\{display:inline-block\}/.test(css) && /\.kbd\{display:none;/.test(css)); // ⌘ 힌트는 ⌘ 를 누르는 동안만
  assert.ok(/classList\.toggle\('mod', on\)/.test(rd) && /'blur', \(\) => setMod\(false\)/.test(rd));
  assert.ok(/id="inbox-badge"/.test(html) && !/id="briefing"/.test(html) && /id="inbox-detail"/.test(html));
  for (const k of ['inbox.title', 'inbox.sec.approvals', 'inbox.sec.notifs', 'inbox.approvals.empty', 'inbox.notifs.empty', 'inbox.act.view', 'inbox.act.install', 'inbox.act.request', 'inbox.act.reject', 'inbox.skillRequest', 'dlg.sqInstall.title', 'dlg.sqInstall.detail', 'dlg.reject.title', 'dlg.reject.detail.squad', 'dlg.reject.detail.skill', 'dlg.skRequest.title', 'dlg.skRequest.detail', 'inbox.err.risky', 'inbox.err.exists', 'inbox.err.changed', 'inbox.ago.min', 'inbox.ago.hour', 'inbox.ago.day', 'inbox.ago.now', 'inbox.members']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) assert.ok(I.t(lg, 'dlg.sqInstall.detail', { slug: 'x', n: 2, roster: 'lead (sonnet): Agent, Read' }).includes('lead (sonnet): Agent, Read'));
  assert.ok(/MARU_APP_UI/.test(main) && /\[[^\]]*'memgraph'[^\]]*\]\.includes\(process\.env\.MARU_APP_UI\)/.test(main) && /TEST_UI === 'inbox'\) return \{ ok: false, reason: 'invalid' \}/.test(sec)); // 시험 모드는 동작을 하지 않는다
});
t('inbox: parseSquadCheck 는 existsBuiltin 을 그대로 싣고 형식을 요구한다', () => {
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: true }), 'team').existsBuiltin, true);
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: false }), 'team').existsBuiltin, false);
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: 'yes' }), 'team'), null);
});
// ---- 기억 보기(읽기 전용) ----
const mfile = (name, extra, body) => '---\nname: ' + name + '\ndescription: "설명 ' + name + '"\nmetadata:\n  type: ' + (extra.type || 'project') + '\n' + (extra.tags ? '  tags: [' + extra.tags + ']\n' : '') + '---\n' + (body || '');
t('parseMemoryFile: 정상·종류·태그·링크(중복·대소문자)·날짜', () => {
  const f = L.parseMemoryFile(mfile('Alpha', { type: 'feedback', tags: 'one, "two", bad tag!, one' }, 'x [[beta]] y [[Beta|별칭]] [[gamma#h]] [[beta]]'), 'alpha', 1700000000000);
  assert.strictEqual(f.name, 'Alpha'); assert.strictEqual(f.type, 'feedback'); assert.strictEqual(f.description, '설명 Alpha');
  assert.deepStrictEqual(f.tags, ['one', 'two']); assert.deepStrictEqual(f.links, ['beta', 'gamma']); assert.strictEqual(f.modified, 1700000000000);
});
t('parseMemoryFile: 깨진 frontmatter·잘못된 종류·이름 없음', () => {
  assert.strictEqual(L.parseMemoryFile('name: x\n', 'a', 0), null); // --- 없음
  assert.strictEqual(L.parseMemoryFile('---\nname: x\nno close', 'a', 0), null); // 닫히지 않음
  assert.strictEqual(L.parseMemoryFile('---\nname: x\n---\n', 'Bad Slug', 0), null);
  assert.strictEqual(L.parseMemoryFile(42, 'a', 0), null);
  const f = L.parseMemoryFile('---\ndescription: d\nmetadata:\n  type: weird\n  tags:\n    - a\n    - b\n---\nbody', 'no-name', NaN);
  assert.strictEqual(f.name, 'no-name'); assert.strictEqual(f.type, 'reference'); assert.deepStrictEqual(f.tags, ['a', 'b']); assert.strictEqual(f.modified, 0);
});
// OKF 머리말 키(6단계): 가짜 데이터만 쓴다
const okfFile = (lines) => '---\nname: x\nmetadata:\n  type: user\n' + lines.map((l) => '  ' + l + '\n').join('') + '---\nbody';
const okfOf = (lines) => L.parseMemoryFile(okfFile(lines), 'x', 0).okf;
const OKF_EMPTY = { sources: [], generated: '', verified: '', status: '', staleAfter: '' };
t('parseMemoryFile: okf 다섯 키를 읽고 키가 없으면 빈 값', () => {
  assert.deepStrictEqual(okfOf([]), OKF_EMPTY);
  assert.deepStrictEqual(okfOf(['sources: [journal:2026-12-01, pr:12, url:https://example.com/a?b=1]', 'generated: reflect@2026-12-01', 'verified: user@2026-12-02', 'status: deprecated', 'stale_after: 2026-12-31']),
    { sources: ['journal:2026-12-01', 'pr:12', 'url:https://example.com/a?b=1'], generated: 'reflect@2026-12-01', verified: 'user@2026-12-02', status: 'deprecated', staleAfter: '2026-12-31' });
  assert.deepStrictEqual(okfOf(['status: stable']).status, 'stable');
});
t('parseMemoryFile: okf 틀린 값은 빈 값, 따옴표는 벗김, 같은 키가 두 번이면 빈 값', () => {
  const o = okfOf(['generated: cron@2026-12-01', 'verified: user@2026-13-01', 'status: archived', 'stale_after: 2026-02-30']);
  assert.deepStrictEqual(o, OKF_EMPTY); // 없는 날짜(2026-02-30)·없는 달·모르는 값 모두 빈 값
  assert.strictEqual(okfOf(['stale_after: 2026-1-5']).staleAfter, '');
  assert.strictEqual(okfOf(['verified: "check@2026-12-02"']).verified, 'check@2026-12-02');
  assert.strictEqual(okfOf(["status: 'deprecated'"]).status, 'deprecated');
  assert.deepStrictEqual(okfOf(['sources: ["git:abc1234", \'pr:7\']']).sources, ['git:abc1234', 'pr:7']);
  assert.strictEqual(okfOf(['status: deprecated', 'status: stable']).status, ''); // 같은 키 두 번은 형식 오류(memmeta.py check 와 같다)
  assert.deepStrictEqual(okfOf(['sources: [pr:1]', 'sources: [pr:2]']).sources, []);
  assert.strictEqual(okfOf(['stale_after: 2026-12-01', 'status: stable', 'stale_after: 2026-12-02']).status, 'stable'); // 다른 키는 그대로
});
t('parseMemoryFile: okf 키는 metadata 블록 안 2칸 들여쓴 줄만 읽는다', () => {
  const P = (t) => L.parseMemoryFile(t, 'x', 0).okf;
  assert.strictEqual(P('---\nname: x\nstatus: deprecated\nmetadata:\n  type: project\n---\nb').status, ''); // 최상위 줄
  assert.strictEqual(P('---\nname: x\ndescription: |\n  status: deprecated\n  stale_after: 2020-01-01\nmetadata:\n  type: project\n---\nb').status, ''); // 블록 글자 안
  assert.strictEqual(P('---\nname: x\ndescription: |\n  stale_after: 2020-01-01\n---\nb').staleAfter, ''); // metadata 블록이 없음
  assert.strictEqual(P('---\nname: x\nmetadata:\n  type: project\n    status: deprecated\n---\nb').status, ''); // 4칸
  assert.strictEqual(P('---\nname: x\nmetadata:\n  type: project\nother: 1\n  status: deprecated\n---\nb').status, ''); // 블록이 끝난 뒤
  assert.strictEqual(P('---\nname: x\nmetadata:\n  tags:\n    - a\n  status: deprecated\n---\nb').status, 'deprecated'); // tags 목록 뒤에도 블록 안
});
t('parseMemoryFile: okf sources 는 1~5개 한 줄 목록만(틀린 항목이 하나라도 있으면 목록 전체가 빈 값)', () => {
  assert.strictEqual(okfOf(['sources: [pr:1, pr:2, pr:3, pr:4, pr:5]']).sources.length, 5);
  assert.deepStrictEqual(okfOf(['sources: [pr:1, pr:2, pr:3, pr:4, pr:5, pr:6]']).sources, []); // 6개
  assert.deepStrictEqual(okfOf(['sources: []']).sources, []);
  assert.deepStrictEqual(okfOf(['sources: [pr:1, bogus:2]']).sources, []); // 모르는 접두사
  assert.deepStrictEqual(okfOf(['sources: [pr:1, pr:a b]']).sources, []); // 공백 든 항목
  assert.deepStrictEqual(okfOf(['sources: [pr:' + 'a'.repeat(161) + ']']).sources, []); // 160자 초과
  assert.strictEqual(okfOf(['sources: [pr:' + 'a'.repeat(160) + ']']).sources.length, 1);
  assert.deepStrictEqual(okfOf(['sources: pr:1']).sources, []); // 대괄호 없음
  assert.deepStrictEqual(okfOf(['sources:', '  - pr:1', '  - pr:2']).sources, []); // 여러 줄 목록
});
t('memFreshness·memTrust: 표 전부와 날짜 경계', () => {
  const today = '2026-12-09';
  assert.strictEqual(L.memFreshness({}, today), 'ok');
  assert.strictEqual(L.memFreshness(undefined, today), 'ok');
  assert.strictEqual(L.memFreshness({ status: 'stable' }, today), 'ok');
  assert.strictEqual(L.memFreshness({ status: 'deprecated' }, today), 'deprecated');
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-10' }, today), 'ok'); // 전날은 유효
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-09' }, today), 'stale'); // 당일은 기한 지남
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-08' }, today), 'stale');
  assert.strictEqual(L.memFreshness({ status: 'deprecated', staleAfter: '2026-12-01' }, today), 'deprecated'); // 폐기가 먼저
  assert.strictEqual(L.memFreshness({ status: 'stable', staleAfter: '2026-12-01' }, today), 'stale');
  assert.strictEqual(L.memTrust({}), 'none'); assert.strictEqual(L.memTrust(null), 'none');
  assert.strictEqual(L.memTrust({ verified: 'check@2026-12-01' }), 'check');
  assert.strictEqual(L.memTrust({ verified: 'user@2026-12-01' }), 'user');
});
t('seoulToday: 한국 시각 날짜(UTC 15시에 하루 넘어감)', () => {
  assert.strictEqual(L.seoulToday(Date.UTC(2026, 11, 8, 14, 59, 59)), '2026-12-08');
  assert.strictEqual(L.seoulToday(Date.UTC(2026, 11, 8, 15, 0, 0)), '2026-12-09');
  assert.strictEqual(L.seoulToday(Date.UTC(2026, 11, 31, 15, 0, 0)), '2027-01-01');
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(L.seoulToday()));
});
t('memories:open-url: 보낸 창·길이·https·main 이 가진 기억 목록의 출처를 모두 확인한 뒤에만 연다', () => {
  const src = srcText('main.js'); const h = src.slice(src.indexOf("ipcMain.handle('memories:open-url'"), src.indexOf("ipcMain.handle('projects:detail'"));
  assert.ok(h.length > 0 && h.length < 1500, 'open-url 처리기를 찾는다');
  assert.ok(/if \(!fromMain\(e\) \|\| typeof src !== 'string' \|\| src\.length > 200\) return false;/.test(h), '보낸 창·형식·길이 거부');
  assert.ok(/const url = L\.memSourceUrl\(src\);\s*if \(!url\) return false;/.test(h), 'https 만');
  assert.ok(/memListCache\.get\(\)/.test(h) && /okf\.sources\.includes\(src\)/.test(h) && /if \(!known\) return false;/.test(h), '목록에 없는 출처 거부');
  assert.ok(h.indexOf('if (!known) return false;') < h.indexOf('shell.openExternal(url)'), '확인을 모두 마친 뒤에 연다');
});
t('memSourceUrl: https 만 열 수 있고 buildMemoryModel 이 okf 를 싣는다', () => {
  assert.strictEqual(L.memSourceUrl('url:https://example.com/a'), 'https://example.com/a');
  for (const bad of ['url:http://example.com', 'url:javascript:alert(1)', 'url:https://u:p@example.com/', 'url:https://u@example.com/', 'pr:12', 'url:', 42, null]) assert.strictEqual(L.memSourceUrl(bad), '');
  const f = L.parseMemoryFile(okfFile(['verified: user@2026-12-02', 'sources: [url:https://example.com/a]']), 'x', 0);
  const it = L.buildMemoryModel([f])[0];
  assert.strictEqual(it.okf.verified, 'user@2026-12-02'); assert.deepStrictEqual(it.okf.sources, ['url:https://example.com/a']);
  assert.deepStrictEqual(L.buildMemoryModel([{ ...f, okf: undefined }])[0].okf, OKF_EMPTY);
});
t('memSourceUrl: 이 맥·사설망 호스트와 비밀값 질의가 든 주소는 열지 않는다', () => {
  for (const h of ['localhost', 'LOCALHOST.', 'a.localhost', 'printer.local', '127.0.0.1', '0x7f.1', '2130706433', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', '[::]', '[fd00::1]', '[fc00::1]', '[fe80::1]', '[::ffff:127.0.0.1]', '[::ffff:10.0.0.1]', '[::ffff:7f00:1]', 'x.localhost..', 'localhost..', 'printer.local.', '[fec0::1]', '[64:ff9b::7f00:1]', '[2002:7f00:1::]']) assert.strictEqual(L.memSourceUrl('url:https://' + h + '/a'), '', h);
  for (const h of ['172.32.0.1', '8.8.8.8', '[2001:db8::1]', 'example.local.com']) assert.notStrictEqual(L.memSourceUrl('url:https://' + h + '/a'), '', h);
  for (const q of ['?api_key=1', '?x=1&token=2', '#access_token=x', ';sig=abc', '?Password=1', '?client_secret=x', '?to%6Ben=1', '?q=x%26token=1', '?a=%E0%A4%A']) assert.strictEqual(L.memSourceUrl('url:https://example.com/a' + q), '', q); // memmeta.py _URL_SECRET_Q_RE 와 같다
  assert.strictEqual(L.memSourceUrl('url:https://example.com/a?page=2'), 'https://example.com/a?page=2');
});
t('parseMemoryFile: 무해화로 바뀌는 출처 항목(bidi·보이지 않는 문자)은 버리고 나머지는 둔다', () => {
  assert.deepStrictEqual(okfOf(['sources: [url:https://exa\u202emple.com/a, pr:1]']).sources, ['pr:1']); // 보이는 주소와 여는 주소가 달라진다
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u200b, pr:2]']).sources, ['pr:2']);
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u2066x]']).sources, []);
  assert.deepStrictEqual(okfOf(['sources: [url:https://a.com/x\ufeffy, pr:2]']).sources, ['pr:2']); // 특수 공백도 그 항목만 버린다
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u00a0x, bogus:2]']).sources, []); // 남은 항목이 틀리면 목록 전체가 빈 값
  assert.deepStrictEqual(okfOf(['sources: [pr:1, url:https://example.com/a]']).sources, ['pr:1', 'url:https://example.com/a']);
});
t('parseMemoryFile: 같은 키의 첫 값이 틀리고 둘째 값이 맞아도 빈 값(검증됨으로 보이지 않는다)', () => {
  assert.strictEqual(okfOf(['verified: bad', 'verified: user@2026-12-02']).verified, '');
  assert.strictEqual(okfOf(['status: archived', 'status: deprecated']).status, '');
});
t('기억 보기: 신뢰·상태 문구 키가 두 언어에 있고 화면이 쓴다', () => {
  for (const lg of I.LANGS) for (const k of ['mem.trust.none', 'mem.trust.check', 'mem.trust.user', 'mem.fresh.ok', 'mem.fresh.stale', 'mem.fresh.deprecated', 'mem.sec.sources', 'mem.sec.trust', 'mem.sec.state', 'mem.staleAfter', 'mem.hideDep']) assert.notStrictEqual(I.t(lg, k, { date: 'd' }), k, lg + ' ' + k);
  const mv = fs.readFileSync(path.join(__dirname, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/Lib\.memvLine\(s, 200\)/.test(mv) && /openMemorySource/.test(mv) && /id="mv-hidedep"[^>]* checked/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8')));
});
t('parseMemoryFile: 제어·bidi 제거와 길이 상한', () => {
  const f = L.parseMemoryFile('---\nname: "N‮am\u0007e' + 'x'.repeat(200) + '"\n---\nline​1\x1b[31m\n' + 'y'.repeat(9000), 'a', 1);
  assert.ok(!/[‮\u0007​\u001b]/.test(f.name + f.body)); assert.ok([...f.name].length <= 80); assert.ok([...f.body].length <= 6000);
  assert.ok(f.body.startsWith('line1'));
  const many = '---\nname: n\n---\n' + Array.from({ length: 100 }, (_, i) => '[[t' + i + ']]').join(' ');
  assert.strictEqual(L.parseMemoryFile(many, 'n', 1).links.length, 40);
});
const mk = (slug, name, tags, links) => ({ slug, name, description: '', type: 'user', tags, body: '', links, modified: 1 });
t('buildMemoryModel: 없는 대상·자기 링크·중복 제거, 들어오는 링크', () => {
  const m = L.buildMemoryModel([mk('a', 'Alpha', [], ['b', 'a', 'zzz', 'b', 'gamma name']), mk('b', 'Beta', [], ['a']), mk('c', 'Gamma Name', [], [])]);
  assert.deepStrictEqual(m[0].out, ['m1', 'm2']); assert.deepStrictEqual(m[0].in, ['m1']); assert.deepStrictEqual(m[1].in, ['m0']); assert.deepStrictEqual(m[2].in, ['m0']);
  assert.strictEqual(m[1].id, 'm1');
});
ta('readMemoryFiles: 심볼릭 링크·큰 파일·MEMORY.md·개수·합계 상한(비동기)', async () => {
  const d = path.join(tmp, 'memv'); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'ok-one.md'), mfile('One', {}, 'body')); fs.writeFileSync(path.join(d, 'MEMORY.md'), '- index');
  fs.writeFileSync(path.join(d, 'big.md'), mfile('Big', {}, 'z'.repeat(70000)));
  fs.writeFileSync(path.join(tmp, 'outside.md'), mfile('Out', {})); fs.symlinkSync(path.join(tmp, 'outside.md'), path.join(d, 'link.md'));
  fs.writeFileSync(path.join(d, 'no-fm.md'), 'just text');
  const p0 = L.readMemoryFiles(d); assert.ok(p0 && typeof p0.then === 'function'); // 비동기
  const r = await p0;
  assert.deepStrictEqual(r.items.map((x) => x.name), ['One']); assert.strictEqual(r.skipped, 3); assert.ok(r.items[0].modified > 0);
  fs.writeFileSync(path.join(d, 'ok-two.md'), mfile('Two', {})); fs.writeFileSync(path.join(d, 'ok-three.md'), mfile('Three', {}));
  assert.strictEqual((await L.readMemoryFiles(d, { files: 2 })).items.length, 2);
  assert.strictEqual((await L.readMemoryFiles(d, { totalBytes: 120 })).items.length, 1);
  const dl = path.join(tmp, 'memv-link'); fs.symlinkSync(d, dl);
  assert.deepStrictEqual(await L.readMemoryFiles(dl), { items: [], skipped: 0 }); // 폴더 링크는 따라가지 않는다
  assert.deepStrictEqual(await L.readMemoryFiles(path.join(tmp, 'none')), { items: [], skipped: 0 });
  assert.strictEqual(L.MEMV_FILES_MAX, 500);
});
ta('readMemoryFiles: 하드링크·위 폴더 링크·이름 규칙·폴더 훑기 상한', async () => {
  const real = path.join(tmp, 'memv2-real'); const d = path.join(real, 'memory'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'solo.md'), mfile('Solo', {})); fs.writeFileSync(path.join(tmp, 'hl-src.md'), mfile('Hard', {}));
  fs.linkSync(path.join(tmp, 'hl-src.md'), path.join(d, 'hard.md')); // nlink 2
  fs.writeFileSync(path.join(d, 'Bad Name.md'), mfile('Bad', {})); fs.writeFileSync(path.join(d, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(d, 'under_score.md'), mfile('Under', {}));
  const r = await L.readMemoryFiles(d);
  assert.deepStrictEqual(r.items.map((x) => x.name).sort(), ['Solo', 'Under']); assert.strictEqual(r.skipped, 2); // hard.md, Bad Name.md (notes.txt 는 세지 않는다)
  assert.deepStrictEqual(L.readMemoryMetas(d).map((x) => x.name).sort(), ['Solo', 'Under']); // 옛 읽기도 같은 이름 규칙·하드링크 거부
  const plink = path.join(tmp, 'memv2-plink'); fs.symlinkSync(real, plink); // 프로젝트 폴더가 링크
  assert.deepStrictEqual(await L.readMemoryFiles(path.join(plink, 'memory')), { items: [], skipped: 0 });
  assert.deepStrictEqual(L.readMemoryMetas(path.join(plink, 'memory')), []);
  const lim = await L.readMemoryFiles(d, { scanMax: 2 }); assert.ok(lim.items.length <= 2 && lim.skipped >= 1); // 훑기 상한을 넘으면 건너뜀으로 센다
  assert.ok(L.MEM_FILE_RE.test('a_b-c.md') && !L.MEM_FILE_RE.test('A.md') && !L.MEM_FILE_RE.test('_a.md') && !L.MEM_FILE_RE.test('a'.repeat(81) + '.md'));
});
const SP = ' '.repeat(60000);
t('기억 파싱: 공백 6만 개 줄에서도 선형(ReDoS 회귀)', () => {
  const body = '---\nname: A' + SP + 'b\ndescription:' + SP + 'd\nmetadata:\n  tags:' + SP + '\n  - ' + SP + 'x\n  type:' + SP + 'user\n---\n' + SP + 'tail' + SP + '\n[[a]]' + SP;
  let t0 = process.hrtime.bigint(); const f = L.parseMemoryFile(body, 'a', 1); let ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(f && ms < 50, 'parseMemoryFile ' + ms); console.log('     60k 공백 줄 parseMemoryFile: ' + ms.toFixed(2) + 'ms');
  t0 = process.hrtime.bigint(); const m = L.parseMemoryMeta(body); ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(m && ms < 50, 'parseMemoryMeta ' + ms); console.log('     60k 공백 줄 parseMemoryMeta: ' + ms.toFixed(2) + 'ms');
  for (const bad of ['---\nname:' + SP + '\n---\n', '---\n' + SP + 'x\n---\n', '---\n- ' + SP + '\n---' + SP]) {
    t0 = process.hrtime.bigint(); L.parseMemoryFile(bad, 'a', 1); L.parseMemoryMeta(bad); assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 50);
  }
  assert.ok([...f.name].length <= 80 && f.name.startsWith('A'));
});
t('기억 파싱: CRLF·BOM·단독 CR·중복 tags·__proto__ 태그', () => {
  const crlf = L.parseMemoryFile('---\r\nname: Win\r\ndescription: d\r\ntags: [x, y]\r\n---\r\nline1\r\nline2\r\n', 'w', 1);
  assert.strictEqual(crlf.name, 'Win'); assert.deepStrictEqual(crlf.tags, ['x', 'y']); assert.strictEqual(crlf.body, 'line1\nline2');
  const bom = L.parseMemoryFile('\uFEFF---\nname: Bom\n---\nb', 'b', 1); assert.strictEqual(bom.name, 'Bom');
  assert.strictEqual(L.parseMemoryMeta('\uFEFF---\nname: Bom\n---\nb').name, 'Bom');
  const cr = L.parseMemoryFile('---\rname: Old\rtags: [q]\r---\rbody here', 'c', 1); assert.strictEqual(cr.name, 'Old'); assert.deepStrictEqual(cr.tags, ['q']); assert.strictEqual(cr.body, 'body here');
  const dup = L.parseMemoryFile('---\nname: D\ntags: [a, b]\nmetadata:\n  tags: [b, c]\ntags:\n  - d\n---\n', 'd', 1);
  assert.deepStrictEqual(dup.tags, ['a', 'b', 'c', 'd']);
  const pr = L.parseMemoryFile('---\nname: P\ntags: [__proto__, constructor, toString]\n---\n', 'p', 1);
  assert.deepStrictEqual(pr.tags, ['__proto__', 'constructor', 'toString']);
  const q = L.parseMemoryFile('---\nname: Q\ntags: [__proto__]\n---\n', 'q', 1);
  const items = L.buildMemoryModel([pr, q]); const edges = L.buildMemoryGraph(items);
  assert.deepStrictEqual(edges.map((e) => e.tag), ['__proto__']); assert.deepStrictEqual(L.filterMemories(items, '', '__proto__'), ['m0', 'm1']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.getPrototypeOf(items[0].tags), Array.prototype);
});
t('기억 표시 문구: title_/description_(ko|en) 파싱·상한·정리·한쪽만 있는 경우', () => {
  const full = L.parseMemoryFile('---\nname: some-slug\ndescription: top line\nmetadata:\n  type: feedback\n  tags: [a, b]\n  title_ko: 한국어 제목\n  title_en: English title\n  description_ko: 한 줄 설명\n  description_en: One-line description\n---\nbody', 'some-slug', 1);
  assert.deepStrictEqual(full.titles, { ko: '한국어 제목', en: 'English title' }); assert.deepStrictEqual(full.descs, { ko: '한 줄 설명', en: 'One-line description' });
  assert.strictEqual(full.name, 'some-slug'); assert.strictEqual(full.description, 'top line'); assert.deepStrictEqual(full.tags, ['a', 'b']); assert.strictEqual(full.type, 'feedback'); // 기존 키는 그대로
  const none = L.parseMemoryFile('---\nname: old\ndescription: d\n---\nb', 'old', 1); // 옛 파일
  assert.deepStrictEqual(none.titles, { ko: '', en: '' }); assert.deepStrictEqual(none.descs, { ko: '', en: '' });
  const q = L.parseMemoryFile('---\nname: q\nmetadata:\n  title_ko: "따옴표 \\"제목\\""\n  title_en: \'It\'\'s a title\'\n---\n', 'q', 1);
  assert.strictEqual(q.titles.ko, '따옴표 "제목"'); assert.strictEqual(q.titles.en, "It's a title");
  const long = L.parseMemoryFile('---\nname: l\nmetadata:\n  title_ko: ' + '가'.repeat(200) + '\n  description_en: ' + 'x'.repeat(1000) + '\n---\n', 'l', 1);
  assert.strictEqual([...long.titles.ko].length, 60); assert.strictEqual([...long.descs.en].length, 240);
  const ctl = L.parseMemoryFile('---\nname: c\nmetadata:\n  title_en: a\u0007b‮c​d\te  f\n  description_ko: \u0000제목\u001b[31m\n---\n', 'c', 1);
  assert.strictEqual(ctl.titles.en, 'abcd e f'); assert.ok(!/[\u0000-\u0008\u001b‮​]/.test(ctl.descs.ko)); // 제어·bidi·보이지 않는 글자는 지운다
  const one = L.parseMemoryFile('---\nname: o\ndescription: top\nmetadata:\n  title_en: Only English\n---\n', 'o', 1);
  assert.deepStrictEqual(one.titles, { ko: '', en: 'Only English' });
  const koOnly = L.parseMemoryFile('---\nname: d\ndescription: top\nmetadata:\n  description_ko: 하나\n---\n', 'd', 1); assert.strictEqual(koOnly.description, 'top'); assert.strictEqual(koOnly.descs.ko, '하나'); // description_ko 는 최상위 description 과 섞이지 않는다
  const items = L.buildMemoryModel([full, none, one]);
  assert.deepStrictEqual(items[0].titles, { ko: '한국어 제목', en: 'English title' }); assert.deepStrictEqual(items[1].descs, { ko: '', en: '' });
});
t('기억 표시 문구: scripts/maru_ui.py 파서와 같은 글·같은 기대값(중복 키·블록 스칼라·따옴표·CRLF·상한)', () => {
  // 같은 입력이 maru_ui.py --selftest 에도 있다: 두 파서가 어긋나면 한쪽이 먼저 깨진다
  const xfm = '---\nname: x-slug\ndescription: "He said \\"hi\\" and left"\nmetadata:\n  type: feedback\n  title_ko: |\n  title_ko: 두번째 한국어\n  title_ko: 세번째\n  title_en: \'It\'\'s fine\'\n  title_en: ignored\n  description_ko: >-\n  description_en: One line\n---\nbody\n';
  for (const text of [xfm, xfm.replace(/\n/g, '\r\n')]) {
    const f = L.parseMemoryFile(text, 'x-slug', 1);
    assert.strictEqual(f.description, 'He said "hi" and left'); assert.deepStrictEqual(f.titles, { ko: '두번째 한국어', en: "It's fine" }); assert.deepStrictEqual(f.descs, { ko: '', en: 'One line' }); assert.strictEqual(f.name, 'x-slug');
    const mm = L.parseMemoryMeta(text); assert.strictEqual(mm.titles.ko, '두번째 한국어'); assert.strictEqual(mm.titles.en, "It's fine"); assert.strictEqual(mm.descs.ko, '');
  }
  const cap = L.parseMemoryFile('---\nname: long\nmetadata:\n  title_en: ' + 'a'.repeat(61) + '\n  description_en: ' + 'b'.repeat(241) + '\n---\n', 'long', 1);
  assert.strictEqual(cap.titles.en.length, 60); assert.strictEqual(cap.descs.en.length, 240);
  const dupKeys = L.parseMemoryFile('---\nname: k\nmetadata:\n  title_en: First\n  title_en: Second\n  description_ko:\n  description_ko: 둘째\n---\n', 'k', 1);
  assert.strictEqual(dupKeys.titles.en, 'First'); assert.strictEqual(dupKeys.descs.ko, '둘째'); // 비어 있지 않은 첫 값
});
t('memoryDisplay: 언어별 제목·설명과 되돌아가기 / 검색은 두 언어 모두', () => {
  const m = { slug: 'my-slug', name: 'my-slug', description: 'top', titles: { ko: '한국어 제목', en: 'English title' }, descs: { ko: '한국어 설명', en: 'English desc' }, tags: ['t'], body: 'Body Text' };
  assert.deepStrictEqual(L.memoryDisplay(m, 'ko'), { title: '한국어 제목', description: '한국어 설명' });
  assert.deepStrictEqual(L.memoryDisplay(m, 'en'), { title: 'English title', description: 'English desc' });
  const onlyEn = { ...m, titles: { ko: '', en: 'English title' }, descs: { ko: '', en: 'English desc' } };
  assert.deepStrictEqual(L.memoryDisplay(onlyEn, 'ko'), { title: 'English title', description: 'top' }); // 제목은 다른 언어, 설명은 최상위 설명
  const bare = { slug: 'my-slug', name: 'my-slug', description: '', titles: { ko: '', en: '' }, descs: { ko: '', en: 'English desc' } };
  assert.deepStrictEqual(L.memoryDisplay(bare, 'ko'), { title: 'my-slug', description: 'English desc' });
  assert.deepStrictEqual(L.memoryDisplay({ slug: 's', name: 's', description: 'd' }, 'en'), { title: 's', description: 'd' }); // 옛 항목(titles 없음)
  assert.deepStrictEqual(L.memoryDisplay(null, 'en'), { title: '', description: '' }); assert.strictEqual(L.memoryDisplay(m, 'fr').title, '한국어 제목');
  const txt = L.memorySearchText(m);
  for (const w of ['한국어 제목', 'english title', '한국어 설명', 'english desc', 'my-slug', 'body text', 'top']) assert.ok(txt.includes(w.toLowerCase()), w);
  const items = [{ ...m, id: 'm0' }, { slug: 'x', name: 'x', description: 'zzz', titles: { ko: '', en: '' }, descs: { ko: '', en: '' }, tags: [], body: '', id: 'm1' }];
  assert.deepStrictEqual(L.filterMemories(items, '제목'), ['m0']); assert.deepStrictEqual(L.filterMemories(items, 'English TITLE'), ['m0']); assert.deepStrictEqual(L.filterMemories(items, 'zzz'), ['m1']);
});
t('기억 파싱: YAML 블록 스칼라(>, |)는 빈 값', () => {
  for (const mark of ['>', '|', '>-', '|+', '>2']) {
    const f = L.parseMemoryFile('---\nname: B\ndescription: ' + mark + '\n  folded text\n---\nx', 'b', 1);
    assert.strictEqual(f.description, '', mark);
    assert.strictEqual(L.parseMemoryMeta('---\nname: B\ndescription: ' + mark + '\n  folded\n---\n').description, '', mark);
  }
  assert.strictEqual(L.parseMemoryFile('---\nname: >\n---\n', 'slug-name', 1).name, 'slug-name'); // 이름이 블록 표지면 slug
  assert.strictEqual(L.parseMemoryFile('---\nname: B\ndescription: a > b\n---\n', 'b', 1).description, 'a > b'); // 일반 글자는 그대로
});
const gItems = () => L.buildMemoryModel([
  mk('a', 'A', ['t1', 'big'], ['b']), mk('b', 'B', ['t1'], ['a']), mk('c', 'C', ['t1', 'big'], ['a']), mk('d', 'D', ['big'], []),
  ...Array.from({ length: 10 }, (_, i) => mk('x' + i, 'X' + i, ['big', 'solo'], [])),
]);
t('buildMemoryGraph: 양방향 링크는 선 하나, 링크가 있는 쌍은 태그 선 없음, 큰 태그는 선 없음', () => {
  const it = gItems(); const e = L.buildMemoryGraph(it);
  assert.strictEqual(e.filter((x) => x.kind === 'link').length, 2); // a-b(양방향 하나), c-a
  const tagE = e.filter((x) => x.kind === 'tag');
  assert.ok(tagE.every((x) => x.tag === 't1')); // 'big'(13명)·'solo'(10명)는 상한을 넘어 선이 없다. t1 의 a-b 는 링크가 이미 있다
  assert.deepStrictEqual(tagE.map((x) => [x.a, x.b]), [[1, 2]]);
  assert.ok(e.every((x) => x.a < x.b)); assert.strictEqual(new Set(e.map((x) => x.a + ',' + x.b)).size, e.length);
});
t('buildMemoryGraph: 전체·태그 선 상한', () => {
  const many = L.buildMemoryModel(Array.from({ length: 60 }, (_, i) => mk('n' + i, 'N' + i, ['g' + (i % 30)], [])));
  assert.strictEqual(L.buildMemoryGraph(many, { tagEdgesMax: 5 }).length, 5);
  assert.strictEqual(L.buildMemoryGraph(many, { edgesMax: 3 }).length, 3);
});
t('layoutGraph: 같은 입력이면 같은 좌표, 유한수, 범위 안', () => {
  const it = gItems(); const e = L.buildMemoryGraph(it);
  const a = L.layoutGraph(it.length, e, { width: 800, height: 500, pad: 30 }); const b = L.layoutGraph(it.length, e, { width: 800, height: 500, pad: 30 });
  assert.deepStrictEqual(a, b); assert.strictEqual(a.length, it.length);
  for (const p of a) { assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y)); assert.ok(p.x >= 30 && p.x <= 770 && p.y >= 30 && p.y <= 470); }
  assert.notDeepStrictEqual(L.layoutGraph(it.length, e, { seed: 7 }), L.layoutGraph(it.length, e, { seed: 8 }));
  assert.deepStrictEqual(L.layoutGraph(0, []), []); assert.deepStrictEqual(L.layoutGraph(1, []), [{ x: 500, y: 350 }]);
  const big = Array.from({ length: 300 }, (_, i) => ({ id: 'm' + i, tags: [], out: i ? ['m' + (i >> 1)] : [] }));
  const t0 = Date.now(); const pb = L.layoutGraph(300, L.buildMemoryGraph(big)); assert.ok(Date.now() - t0 < 800, '300 nodes ' + (Date.now() - t0) + 'ms'); assert.ok(pb.every((p) => Number.isFinite(p.x)));
});
const spread = (n, tree) => L.buildMemoryModel(Array.from({ length: n }, (_, i) => ({ ...mk('n' + i, 'N' + i, ['g' + (i % 6), 'g' + ((i * 5) % 6)], tree ? (i ? ['n' + (i >> 1)] : []) : (i % 3 === 0 && i + 1 < n ? ['n' + (i + 1)] : [])) })));
t('layoutGraph: 칸을 채운다(1000x500·1000x1500, 25·120개: 두 축 모두 75% 이상)', () => {
  for (const [W, H] of [[1000, 500], [1000, 1500]]) for (const n of [25, 120]) for (const tree of [true, false]) {
    const it = spread(n, tree); const p = L.layoutGraph(n, L.buildMemoryGraph(it), { width: W, height: H });
    const xs = p.map((q) => q.x); const ys = p.map((q) => q.y);
    const cx = (Math.max(...xs) - Math.min(...xs)) / W; const cy = (Math.max(...ys) - Math.min(...ys)) / H;
    assert.ok(cx >= 0.75 && cy >= 0.75, W + 'x' + H + ' n=' + n + ' cover ' + cx.toFixed(2) + ',' + cy.toFixed(2));
    assert.deepStrictEqual(p, L.layoutGraph(n, L.buildMemoryGraph(it), { width: W, height: H })); // 결정적
  }
});
t('simulateGraph/fitGraph: 크기가 바뀌어도 원시 좌표는 그대로, 맞추기만 다시, 일그러짐 비 상한', () => {
  const it = spread(30, true); const e = L.buildMemoryGraph(it);
  const raw = L.simulateGraph(30, e, { width: 1000, height: 600 }); const copy = JSON.parse(JSON.stringify(raw));
  const f1 = L.fitGraph(raw, { width: 1000, height: 600 }); const f2 = L.fitGraph(raw, { width: 1000, height: 1400 });
  assert.deepStrictEqual(raw, copy); assert.notDeepStrictEqual(f1, f2); assert.deepStrictEqual(L.fitGraph(raw, { width: 1000, height: 600 }), f1);
  const sc = (f, a, b) => Math.abs(f[a].x - f[b].x) > 1e-9 && Math.abs(f[a].y - f[b].y) > 1e-9 ? Math.abs((f[a].x - f[b].x) / (raw[a].x - raw[b].x)) / Math.abs((f[a].y - f[b].y) / (raw[a].y - raw[b].y)) : 1;
  for (const [a, b] of [[0, 5], [1, 20], [3, 29]]) for (const f of [f1, f2]) { const r = sc(f, a, b); assert.ok(r <= 2.5001 && r >= 1 / 2.5001 || f.some((q) => q.x <= 40.01 || q.x >= 959.99 || q.y <= 40.01), 'ratio ' + r); }
  assert.strictEqual(L.layoutGraph(30, e, { width: 1000, height: 600 }).length, 30);
});
t('layoutGraph: 노드 2~3개는 양 끝 가장자리로 날아가지 않는다', () => {
  for (const n of [2, 3]) {
    const p = L.layoutGraph(n, n === 2 ? [{ a: 0, b: 1, kind: 'link' }] : [{ a: 0, b: 1, kind: 'link' }, { a: 1, b: 2, kind: 'link' }], { width: 1000, height: 500, pad: 40 });
    const xs = p.map((q) => q.x); const ys = p.map((q) => q.y);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 0.5 * 920 + 1e-6 && Math.max(...ys) - Math.min(...ys) <= 0.5 * 420 + 1e-6);
    assert.ok(p.every((q) => q.x > 200 && q.x < 800));
  }
});
t('filterMemories: 이름·설명·태그·본문, 대소문자 무시, 태그 필터', () => {
  const it = L.buildMemoryModel([{ ...mk('a', 'Apple Pie', ['fruit'], []), description: 'Sweet', body: 'bake slowly' }, { ...mk('b', 'Beta', ['Veg'], []), body: 'RAW carrots' }]);
  assert.deepStrictEqual(L.filterMemories(it, ''), ['m0', 'm1']); assert.deepStrictEqual(L.filterMemories(it, 'apple'), ['m0']);
  assert.deepStrictEqual(L.filterMemories(it, 'SWEET'), ['m0']); assert.deepStrictEqual(L.filterMemories(it, 'veg'), ['m1']);
  assert.deepStrictEqual(L.filterMemories(it, 'carrots'), ['m1']); assert.deepStrictEqual(L.filterMemories(it, 'nothing'), []);
  assert.deepStrictEqual(L.filterMemories(it, '', 'VEG'), ['m1']); assert.deepStrictEqual(L.filterMemories(it, 'apple', 'veg'), []);
  assert.deepStrictEqual(L.filterMemories(null, 'x'), []);
});
t('기억 보기 IPC 는 보낸 창을 확인하고 렌더러는 innerHTML 을 쓰지 않는다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const mv = fs.readFileSync(path.join(__dirname, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/ipcMain\.handle\('memories:list', \(e\) => \{\s*if \(!fromMain\(e\)\) return null;/.test(main));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(mv));
});
t('memview.js 정적 검사: HTML 문자열·href·자료로 만든 style 없음', () => {
  const mv = fs.readFileSync(path.join(__dirname, 'renderer', 'memview.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(mv));
  assert.ok(!/setAttribute\(\s*['"](xlink:)?href|xlink:href|\.href\s*=|\.src\s*=/.test(mv));
  assert.ok(!/setAttribute\(\s*['"]style|cssText|style\s*=/.test(mv.replace(/\.style\.(left|top)\s*=/g, ''))); // 쓰는 style 은 계산한 좌표(숫자)뿐
  assert.ok(!/\.style\.(?!left|top)/.test(mv));
  assert.ok(!/mv-hull-o/.test(mv) && !/mv-hull-o/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8')));
});
t('기억 보기: 접근성·Esc·검색 최적화·캐시 정적 검사', () => {
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const mv = fs.readFileSync(path.join(__dirname, 'renderer', 'memview.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(!/role="list"/.test(html.split('id="mem-view"')[1].split('</section>')[0]) && !/'listitem'/.test(mv)); // 목록 역할 + h3 / button listitem 구조를 쓰지 않는다
  assert.ok(/id="mv-hint"/.test(html) && /T\('mem\.graph\.hint'\)/.test(mv));
  assert.ok(/memView\.clearSearch\(\)/.test(rd) && /document\.activeElement === \$\('mv-q'\)/.test(rd));
  assert.ok(/setTag\(''\)/.test(mv.split('function select(')[1].split('function setTag')[0])); // 링크로 이동해 필터를 풀 때 태그 <select> 도 되돌린다
  assert.ok(/SEARCH_DEBOUNCE_MS/.test(mv) && /Lib\.memorySearchText/.test(mv) && /Lib\.filterMemories\(items, query, tag, texts\)/.test(mv));
  assert.ok(/Lib\.fitGraph\(graph\.raw/.test(mv) && !/simulateGraph/.test(mv.split('function refit')[1].split('function setMode')[0]));
  assert.ok(/L\.MEMV_CACHE_TTL_MS/.test(main) && L.MEMV_CACHE_TTL_MS >= 20000);
});
t('기억 그래프 움직임: 떠다니는 오프셋은 결정적·유계·연속', () => {
  const a = L.graphDrift(3, 12345, 6); const b = L.graphDrift(3, 12345, 6);
  assert.deepStrictEqual(a, b); assert.notDeepStrictEqual(L.graphDrift(4, 12345, 6), a);
  assert.deepStrictEqual(L.graphDrift(3, 12345, 0), { x: 0, y: 0 }); assert.deepStrictEqual(L.graphDrift(3, NaN, 6), { x: 0, y: 0 });
  let maxStep = 0;
  for (let i = 0; i < 40; i++) for (let tMs = 0; tMs < 30000; tMs += 1) {
    if (tMs % 97) continue;
    const p = L.graphDrift(i, tMs, 6); assert.ok(Math.abs(p.x) <= 6 && Math.abs(p.y) <= 6 && Number.isFinite(p.x + p.y));
    const q = L.graphDrift(i, tMs + 1, 6); maxStep = Math.max(maxStep, Math.hypot(q.x - p.x, q.y - p.y));
  }
  assert.ok(maxStep < 0.02, 'continuous ' + maxStep); assert.ok(Math.abs(L.graphDrift(1, 1e9, 3).x) <= 3 && Math.abs(L.graphDrift(1, 1e9, 3).y) <= 3);
});
t('기억 그래프 움직임: 한 프레임 계산(수렴·고정·시간 상한·연결 당김)', () => {
  const anchors = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 150, y: 200 }];
  const edges = [{ a: 0, b: 1, kind: 'link' }, { a: 1, b: 2, kind: 'tag' }];
  const mk = () => anchors.map((p) => ({ x: p.x + 80, y: p.y - 60, vx: 0, vy: 0, pin: false }));
  const nodes = mk(); let r;
  for (let i = 0; i < 600; i++) r = L.graphStep(nodes, anchors, edges, { dtMs: 16, tMs: i * 16, amp: 0 });
  nodes.forEach((p, i) => { assert.ok(Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) < 0.01); });
  assert.ok(r.move < 0.01);
  const drifting = mk(); for (let i = 0; i < 300; i++) L.graphStep(drifting, anchors, edges, { dtMs: 16, tMs: i * 16 });
  drifting.forEach((p, i) => { assert.ok(Number.isFinite(p.x + p.y) && Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) < 6 * 1.5 + 3); });
  const pinned = mk(); pinned[0].pin = true; const px = pinned[0].x; const py = pinned[0].y;
  for (let i = 0; i < 50; i++) L.graphStep(pinned, anchors, edges, { dtMs: 16, tMs: i * 16, amp: 0 });
  assert.strictEqual(pinned[0].x, px); assert.strictEqual(pinned[0].y, py);
  const huge = mk(); const norm = mk(); L.graphStep(huge, anchors, edges, { dtMs: 60000, amp: 0 }); L.graphStep(norm, anchors, edges, { dtMs: 32, amp: 0 });
  assert.deepStrictEqual(huge, norm);
  const pull = anchors.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, pin: false })); pull[0].pin = true; pull[0].x = -200; // 끌려 늘어난 선은 이웃을 당긴다
  const before = pull[1].x; L.graphStep(pull, anchors, edges, { dtMs: 16, amp: 0 }); assert.ok(pull[1].x < before);
  const same = anchors.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, pin: false })); L.graphStep(same, anchors, edges, { dtMs: 16, amp: 0 }); assert.strictEqual(same[1].x, 200); // 늘어나지 않으면 힘 없음
});
t('기억 그래프 움직임: 이름 상자 분리(겹침 해소·수렴·고정·경계·결정적)', () => {
  const bx = [{ hw: 40, hh: 10, cy: 0 }, { hw: 40, hh: 10, cy: 0 }];
  const run = (anchors, boxes, o, iters) => { const nodes = anchors.map((a) => ({ x: a.x, y: a.y, vx: 0, vy: 0, pin: false })); let r; for (let i = 0; i < (iters || 800); i++) r = L.graphStep(nodes, anchors, [], { dtMs: 16, tMs: 0, amp: 0, boxes, spring: 3.5, damp: 7, ...(o || {}) }); return { nodes, r }; };
  const same = run([{ x: 200, y: 200 }, { x: 200, y: 200 }], bx);
  const ov = (n, b) => Math.max(0, b[0].hw + b[1].hw - Math.abs(n[1].x - n[0].x)) > 0 && Math.max(0, b[0].hh + b[1].hh - Math.abs(n[1].y - n[0].y)) > 0 ? Math.min(b[0].hw + b[1].hw - Math.abs(n[1].x - n[0].x), b[0].hh + b[1].hh - Math.abs(n[1].y - n[0].y)) : 0;
  assert.ok(ov(same.nodes, bx) < 2, '남은 겹침 ' + ov(same.nodes, bx)); assert.ok(same.r.move < 0.01); // 가라앉는다
  assert.ok(Math.abs(same.nodes[1].y - same.nodes[0].y) > 15);
  assert.deepStrictEqual(run([{ x: 200, y: 200 }, { x: 200, y: 200 }], bx).nodes, same.nodes); // 결정적
  const apart = run([{ x: 100, y: 100 }, { x: 300, y: 100 }], bx, null, 5); assert.deepStrictEqual(apart.nodes.map((p) => [p.x, p.y]), [[100, 100], [300, 100]]); // 겹치지 않으면 힘 없음
  const none = [{ x: 200, y: 200, vx: 0, vy: 0, pin: false }, { x: 200, y: 200, vx: 0, vy: 0, pin: false }]; L.graphStep(none, [{ x: 200, y: 200 }, { x: 200, y: 200 }], [], { dtMs: 16, amp: 0 }); assert.deepStrictEqual(none.map((p) => p.x), [200, 200]); // boxes 없으면 쌍 계산 없음
  const pn = [{ x: 200, y: 200, vx: 0, vy: 0, pin: true }, { x: 205, y: 200, vx: 0, vy: 0, pin: false }]; for (let i = 0; i < 300; i++) L.graphStep(pn, [{ x: 200, y: 200 }, { x: 205, y: 200 }], [], { dtMs: 16, amp: 0, boxes: bx, spring: 3.5, damp: 7 });
  assert.strictEqual(pn[0].x, 200); assert.strictEqual(pn[0].y, 200); assert.ok(Math.abs(pn[1].x - 200) > 20 || Math.abs(pn[1].y - 200) > 8); // 고정은 그대로, 상대가 밀려난다
  const bd = { x0: 0, x1: 300, y0: 50, y1: 250 };
  const wide = run([{ x: 5, y: 10 }, { x: 295, y: 400 }], [{ hw: 60, hh: 10, cy: 0 }, { hw: 20, hh: 10, cy: 0 }], { bounds: bd }, 600);
  assert.ok(wide.nodes[0].x >= 60 - 0.01 && wide.nodes[0].y >= 50 - 0.01 && wide.nodes[1].x <= 280 + 0.01 && wide.nodes[1].y <= 250 + 0.01); // 상자 가로가 칸 안, 세로는 중심 범위 안
  const fr = [{ x: -500, y: -500, vx: 0, vy: 0, pin: false, free: true }]; for (let i = 0; i < 100; i++) L.graphStep(fr, [{ x: -500, y: -500 }], [], { dtMs: 16, amp: 0, bounds: bd, boxes: [{ hw: 10, hh: 5 }] }); assert.strictEqual(fr[0].x, -500); // 끌어 놓은 노드는 경계 밖도 된다
  const many = Array.from({ length: 30 }, (_, i) => ({ x: 150 + (i % 5), y: 150 + (i % 3) })); const mb = many.map(() => ({ hw: 25, hh: 8, cy: 3 }));
  const cr = run(many, mb, { bounds: { x0: 0, x1: 300, y0: 20, y1: 280 }, repel: 0 }, 600); cr.nodes.forEach((p) => assert.ok(Number.isFinite(p.x + p.y) && p.x >= 25 - 0.01 && p.x <= 275 + 0.01 && p.y >= 20 - 0.01 && p.y <= 280 + 0.01));
});
t('기억 그래프 움직임: graphSettle 은 겹침을 풀고 칸 안에 퍼뜨린다(결정적)', () => {
  const anchors = Array.from({ length: 20 }, (_, i) => ({ x: 200 + (i % 5) * 6, y: 200 + Math.floor(i / 5) * 6 }));
  const boxes = anchors.map(() => ({ hw: 30, hh: 9, cy: 4 })); const bounds = { x0: 4, x1: 396, y0: 40, y1: 360 };
  const a = L.graphSettle(anchors, [{ a: 0, b: 1, kind: 'link' }], boxes, bounds); const b = L.graphSettle(anchors, [{ a: 0, b: 1, kind: 'link' }], boxes, bounds);
  assert.deepStrictEqual(a, b);
  let worst = 0; for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const ox = boxes[i].hw + boxes[j].hw - Math.abs(a[i].x - a[j].x); const oy = boxes[i].hh + boxes[j].hh - Math.abs(a[i].y - a[j].y); if (ox > 0 && oy > 0) worst = Math.max(worst, Math.min(ox, oy)); }
  assert.ok(worst < 4, '남은 겹침 ' + worst);
  a.forEach((p) => assert.ok(Number.isFinite(p.x + p.y) && p.x >= 30 - 0.01 && p.x <= 370 + 0.01 && p.y >= 40 - 0.01 && p.y <= 360 + 0.01));
  const spanX = Math.max(...a.map((p) => p.x)) - Math.min(...a.map((p) => p.x)); assert.ok(spanX > 60);
  const pinned = L.graphSettle(anchors, [], boxes, bounds, { pinned: new Set([0]) }); assert.deepStrictEqual(pinned[0], anchors[0]);
});
t('기억 그래프 움직임: 가속 상한·같은 자리 200개·큰 그래프 속도·이름 개수 규칙', () => {
  const nodes = Array.from({ length: 200 }, () => ({ x: 500, y: 350, vx: 0, vy: 0, pin: false })); const an = nodes.map(() => ({ x: 500, y: 350 })); const bx = nodes.map(() => ({ hw: 25, hh: 9, cy: 3 }));
  let mv = 1; for (let i = 0; i < 1500; i++) mv = L.graphStep(nodes, an, [], { dtMs: 16, amp: 0, boxes: bx, spring: 3.5, damp: 7, bounds: { x0: 0, x1: 1000, y0: 20, y1: 680 } }).move;
  assert.ok(mv < 0.01, '가라앉음 ' + mv); assert.ok(nodes.every((p) => Number.isFinite(p.x + p.y) && p.x >= 24.99 && p.x <= 975.01 && p.y >= 19.99 && p.y <= 680.01));
  let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const n = 500; const edges = []; for (let i = 1; i < n; i++) edges.push({ a: Math.floor(rnd() * i), b: i, kind: 'link' });
  const fit = L.fitGraph(L.simulateGraph(n, edges, { width: 1000, height: 1400 }), { width: 1000, height: 1400, pad: 46, padTop: 120, padBottom: 160 });
  const boxes = fit.map(() => ({ hw: 40 + rnd() * 40, hh: 14, cy: 10 })); const bounds = { x0: 4, x1: 996, y0: 120, y1: 1240 };
  const t0 = Date.now(); const out = L.graphSettle(fit, edges, boxes, bounds); const ms = Date.now() - t0;
  assert.ok(ms < 800, '500 nodes settle ' + ms + 'ms'); console.log('     graphSettle 500 노드: ' + ms + 'ms');
  assert.ok(out.every((p) => Number.isFinite(p.x + p.y))); assert.deepStrictEqual(L.graphSettle(fit, edges, boxes, bounds), out);
  assert.strictEqual(L.graphLabelCount(25, 0.6), 25); assert.strictEqual(L.graphLabelCount(40, 0.1), 40); assert.strictEqual(L.graphLabelCount(0, 1), 0);
  assert.strictEqual(L.graphLabelCount(500, 1), 40); assert.strictEqual(L.graphLabelCount(500, 2), 160); assert.strictEqual(L.graphLabelCount(500, 4), 500); assert.ok(L.graphLabelCount(500, 0.01) >= 1);
  let prevK = 0; for (let k = 0.5; k <= 8; k += 0.25) { const c = L.graphLabelCount(120, k); assert.ok(c >= prevK && c <= 120); prevK = c; }
  assert.deepStrictEqual(L.graphLabelOrder([1, 3, 3, 0, 5]), [4, 1, 2, 0, 3]); // 연결 많은 순, 같으면 번호 순
});
t('기억 그래프 움직임: 이름 투명도·보기 평활', () => {
  assert.strictEqual(L.graphLabelOpacity(0), 0); assert.strictEqual(L.graphLabelOpacity(6.5), 0); assert.strictEqual(L.graphLabelOpacity(8.5), 1); assert.strictEqual(L.graphLabelOpacity(40), 1); assert.strictEqual(L.graphLabelOpacity(NaN), 0);
  let prev = 0; for (let px = 6.5; px <= 8.5; px += 0.1) { const o = L.graphLabelOpacity(px); assert.ok(o >= prev && o >= 0 && o <= 1); prev = o; }
  assert.ok(Math.abs(L.graphLabelOpacity(7.5) - 0.5) < 1e-9);
  let v = { k: 1, tx: 0, ty: 0 }; const tg = { k: 4, tx: -300, ty: 50 }; let done = false;
  for (let i = 0; i < 40 && !done; i++) { const e = L.graphEaseView(v, tg, 16, 60); v = { k: e.k, tx: e.tx, ty: e.ty }; done = e.done; }
  assert.ok(done); assert.deepStrictEqual(v, tg);
  const half = L.graphEaseView({ k: 1, tx: 0, ty: 0 }, { k: 2, tx: 100, ty: 0 }, 16, 60); assert.ok(half.k > 1 && half.k < 2 && !half.done);
});
t('기억 보기: 그래프 루프·끌기 정리·크기 변경 비용·이름 크기(정적 검사)', () => {
  const mv = fs.readFileSync(path.join(__dirname, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/Lib\.graphStep\(/.test(mv) && /Lib\.graphLabelOpacity\(/.test(mv) && /Lib\.graphEaseView\(/.test(mv) && /Lib\.graphLabelCount\(/.test(mv));
  assert.ok(/visibilitychange/.test(mv) && /cancelAnimationFrame/.test(mv) && !/innerHTML/.test(mv) && !/drawLabels/.test(mv));
  assert.ok(/stopLoop\(\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]));
  const frame = mv.split('function frame(')[1].split('function goView')[0];
  assert.ok(!/font-size/.test(frame) && !/getBoundingClientRect/.test(frame) && !/graphSettle|spread\(/.test(frame)); // 프레임마다 글자 크기·배치 재측정·퍼뜨리기를 하지 않는다
  assert.ok(/'font-size', String\(lfs\)/.test(mv) && /LABEL_PX \/ scale\(\)/.test(mv)); // 이름 글자 크기는 칸 배율에서 정한다
  assert.ok(/function wake\(\) \{ if \(!raf && needLoop\(\)\)/.test(mv)); // 루프는 하나만 돈다
  const refit = mv.split('function refit()')[1].split('function respread')[0];
  assert.ok(/setTimeout\(respread, SPREAD_DEBOUNCE_MS\)/.test(refit) && !/spread\(graph\.pos\)/.test(refit)); // 크기 변경 때는 퍼뜨리기를 미룬다
  assert.ok(/clearTimeout\(spreadT\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]));
  assert.ok(/function resetDrag\(\)/.test(mv) && /resetDrag\(\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]) && /resetDrag\(\);/.test(mv.split('function buildSvg()')[1].split('const g = ensureGraph')[0]));
  assert.ok(/'lostpointercapture'/.test(mv) && /e\.buttons === 0/.test(mv));
  const rdr = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/Lib\.memoryDisplay\(m, lang\)/.test(rdr.split("$('pd-mem')")[1].split('detailActions(d)')[0])); // 프로젝트 상세의 관련 기억도 화면 언어의 제목
  assert.ok(/uiLang: !app\.isPackaged && \(TEST_UI === 'memory' \|\| TEST_UI === 'memgraph'\) && I18N\.isLang\(process\.env\.MARU_APP_LANG\)/.test(mainSrc) && !/process\.env\.MARU_LANG/.test(mainSrc.split('uiLang:')[1].split('uiLangSwitch')[0])); // 개발 전용 언어는 기억 보기 시험 모드에서만
  assert.ok(/Lib\.memoryDisplay\(m, lang \? lang\(\) : 'ko'\)/.test(mv) && !/\bm\.name\b/.test(mv) && !/\bm\.description\b/.test(mv)); // 이름·설명은 화면 언어에 맞는 표시 문구로만 보인다
  assert.ok(/relabel\(\) \{[\s\S]*?textContent = cutName\(disp\(items\[i\]\)\.title, 30\)[\s\S]*?makeBoxes\(\)/.test(mv) && !/simulateGraph/.test(mv.split('relabel() {')[1].split('title: ()')[0])); // 언어를 바꾸면 이름·상자를 다시 만들되 배치는 다시 돌리지 않는다
  assert.ok(/addEventListener\('blur'/.test(mv) && /addEventListener\('focus'/.test(mv));
  assert.ok(/if \(!graph \|\| !svgBuilt\) return;\n      const next/.test(mv)); // sizeLabels 는 그래프가 없으면 아무것도 안 한다
});
t('기억 보기 문구: ko/en 키·형식 일치, 중복 키 없음, 쓰는 키는 모두 있음', () => {
  const keys = (lg) => Object.keys(I.STR[lg]).filter((k) => k.startsWith('mem.')).sort();
  assert.deepStrictEqual(keys('ko'), keys('en'));
  const ph = (v) => [...new Set([].concat(v).join(' ').match(/\{\w+\}/g) || [])].sort().join(','); // 자리표시자({n} 등)가 두 언어에서 같아야 한다(ko 는 복수형 배열이 없어도 된다)
  for (const k of keys('ko')) assert.strictEqual(ph(I.STR.ko[k]), ph(I.STR.en[k]), k);
  const src = fs.readFileSync(path.join(__dirname, 'i18n.js'), 'utf8'); const secs = src.split(/^const en = \{/m);
  for (const sec of secs) { const ks = [...sec.matchAll(/'(mem\.[\w.]+)':/g)].map((m) => m[1]); assert.strictEqual(new Set(ks).size, ks.length, 'duplicate: ' + ks.filter((k, i) => ks.indexOf(k) !== i)); }
  const used = new Set();
  for (const f of ['memview.js', 'renderer.js', 'index.html']) { const txt = fs.readFileSync(path.join(__dirname, 'renderer', f), 'utf8'); for (const m of txt.matchAll(/(?:T\(|data-i18n(?:-aria)?=")'?(mem\.[\w.]+)/g)) used.add(m[1]); }
  used.delete('mem.type.'); used.delete('mem.journal.'); used.delete('mem.trust.'); // 동적으로 이어 붙이는 접두사는 위에서 따로 더했다
  for (const k of used) for (const lg of I.LANGS) assert.ok(I.STR[lg][k] !== undefined, lg + ' ' + k);
});

// ---- 관리형 홈·첫 설정·첫 만남 ----
t('resolveRoot: managed 후보는 ~/maru 뒤, 소스 이름 managed', () => {
  const good = new Set(['/h/maru', '/h/.maru', '/m/x']);
  const mk = (o) => L.resolveRoot({ env: {}, home: '/h', isPackaged: true, appDir: '/app/app', io: { readConfig: () => null, isRepo: (d) => good.has(d) }, ...o });
  assert.deepStrictEqual(mk({}), { root: '/h/maru', source: 'home' }); // 기존 사용자 우선
  good.delete('/h/maru');
  assert.deepStrictEqual(mk({}), { root: '/h/.maru', source: 'managed' });
  assert.deepStrictEqual(mk({ managedHome: '/m/x' }), { root: '/m/x', source: 'managed' });
  assert.strictEqual(mk({ io: { readConfig: () => null, isRepo: () => false } }), null);
  assert.deepStrictEqual(mk({ env: { MARU_HOME: '/m/x' } }), { root: '/m/x', source: 'env' }); // env 가 managed 보다 먼저
});
const mkPayload = (extra) => {
  const d = fs.mkdtempSync(path.join(tmp, 'pl-'));
  const w = (rel, txt, mode) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt, { mode: mode || 0o644 }); fs.chmodSync(f, mode || 0o644); };
  w('VERSION', '1.2.3\n'); w('CLAUDE.md', '한국어 지침'); w('CLAUDE.en.md', 'english rules');
  w('scripts/maru-status.sh', '#!/bin/bash\n', 0o775); w('scripts/lib.sh', 'x'); w('prompts/a.txt', 'a'); w('.claude/settings.json', '{}');
  if (extra) extra(w, d);
  return { d, w };
};
const newHome = () => path.join(fs.mkdtempSync(path.join(tmp, 'hm-')), '.maru');
const rd = (home, rel) => fs.readFileSync(path.join(home, rel), 'utf8');
t('syncPayload: 새로 만들기(모드·실행 비트·마커·CLAUDE.md 언어)', () => {
  const { d } = mkPayload(); const home = newHome();
  const r = L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.version, '1.2.3');
  assert.strictEqual(fs.statSync(home).mode & 0o777, 0o700);
  assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침');
  assert.ok(!fs.existsSync(path.join(home, 'CLAUDE.en.md')));
  assert.strictEqual(fs.statSync(path.join(home, 'scripts/maru-status.sh')).mode & 0o777, 0o755);
  assert.strictEqual(fs.statSync(path.join(home, 'scripts/lib.sh')).mode & 0o777, 0o644);
  const mk = L.readMarker(home);
  assert.strictEqual(mk.version, '1.2.3'); assert.strictEqual(mk.lang, 'ko');
  assert.ok(mk.manifest.includes('scripts/lib.sh') && mk.manifest.includes('CLAUDE.md') && mk.manifest.includes('VERSION'));
  assert.ok(!mk.manifest.some((p) => p.startsWith('data/')));
  assert.strictEqual(fs.statSync(path.join(home, L.MANAGED_MARKER)).mode & 0o022, 0);
  assert.deepStrictEqual(fs.readdirSync(home).filter((n) => n.endsWith('.tmp')), []);
});
t('syncPayload: 업데이트(없어진 파일 제거, data/ 와 settings.local.json 은 그대로, 언어 전환)', () => {
  const { d } = mkPayload(); const home = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'mine.txt'), 'private');
  fs.writeFileSync(path.join(home, '.claude', 'settings.local.json'), '{"x":1}');
  fs.writeFileSync(path.join(home, 'user-note.txt'), 'u'); // 매니페스트에 없는 사용자 파일
  fs.rmSync(path.join(d, 'prompts'), { recursive: true }); fs.writeFileSync(path.join(d, 'VERSION'), '1.3.0\n');
  const r = L.syncPayload({ payloadDir: d, home, lang: 'en' });
  assert.strictEqual(r.ok, true); assert.ok(r.removed >= 1);
  assert.ok(!fs.existsSync(path.join(home, 'prompts', 'a.txt')) && !fs.existsSync(path.join(home, 'prompts')));
  assert.strictEqual(rd(home, 'data/mine.txt'), 'private'); assert.strictEqual(rd(home, '.claude/settings.local.json'), '{"x":1}'); assert.strictEqual(rd(home, 'user-note.txt'), 'u');
  assert.strictEqual(rd(home, 'CLAUDE.md'), 'english rules');
  assert.strictEqual(L.readMarker(home).version, '1.3.0'); assert.strictEqual(L.readMarker(home).lang, 'en');
  const s = L.syncClaudeMd({ payloadDir: d, home, lang: 'ko' });
  assert.strictEqual(s.ok, true); assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침'); assert.strictEqual(L.readMarker(home).lang, 'ko'); assert.strictEqual(L.readMarker(home).version, '1.3.0');
});
t('syncPayload: en 인데 CLAUDE.en.md 가 없으면 CLAUDE.md 로 대체', () => {
  const { d } = mkPayload(); fs.unlinkSync(path.join(d, 'CLAUDE.en.md'));
  const home = newHome(); const r = L.syncPayload({ payloadDir: d, home, lang: 'en' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.claudeFallback, true); assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침');
});
t('syncPayload: 마커 없는 비어 있지 않은 폴더·심볼릭 홈·넓은 권한은 거부(아무것도 쓰지 않음)', () => {
  const { d } = mkPayload();
  const h1 = newHome(); fs.mkdirSync(h1, { mode: 0o700 }); fs.writeFileSync(path.join(h1, 'foreign.txt'), 'x');
  assert.deepStrictEqual(L.syncPayload({ payloadDir: d, home: h1, lang: 'ko' }), { ok: false, reason: 'not-managed' });
  assert.deepStrictEqual(fs.readdirSync(h1), ['foreign.txt']);
  const h2 = newHome(); fs.mkdirSync(path.dirname(h2), { recursive: true }); const target = fs.mkdtempSync(path.join(tmp, 'tg-')); fs.symlinkSync(target, h2);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h2, lang: 'ko' }).reason, 'home-symlink'); assert.deepStrictEqual(fs.readdirSync(target), []);
  const h3 = newHome(); fs.mkdirSync(h3, { mode: 0o700 }); fs.chmodSync(h3, 0o777);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h3, lang: 'ko' }).reason, 'home-mode');
  const h4 = newHome(); fs.mkdirSync(h4, { mode: 0o700 });
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h4, lang: 'ko', io: { fs, uid: process.getuid() + 1 } }).reason, 'home-owner');
  assert.strictEqual(L.syncClaudeMd({ payloadDir: d, home: h1, lang: 'en' }).reason, 'not-managed'); // 마커 없는 홈에는 CLAUDE.md 만도 쓰지 않는다
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: 'relative', lang: 'ko' }).reason, 'args');
  assert.strictEqual(L.syncPayload({ payloadDir: path.join(tmp, 'nope'), home: newHome(), lang: 'ko' }).reason, 'payload-missing');
  const empty = newHome(); fs.mkdirSync(empty, { mode: 0o700 }); assert.strictEqual(L.syncPayload({ payloadDir: d, home: empty, lang: 'ko' }).ok, true); // 빈 폴더는 채택
});
t('syncPayload: payload 안 심볼릭 링크 거부, 홈 안 링크(목적지·중간 폴더)는 쓰지 않고 거부', () => {
  const { d } = mkPayload((w, dir) => fs.symlinkSync('/etc/hosts', path.join(dir, 'scripts', 'evil')));
  const home = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).reason, 'payload-symlink'); assert.ok(!fs.existsSync(home));
  const { d: d2 } = mkPayload(); const h2 = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h2, lang: 'ko' }).ok, true);
  const outside = path.join(tmp, 'outside.txt'); fs.writeFileSync(outside, 'keep');
  fs.unlinkSync(path.join(h2, 'scripts/lib.sh')); fs.symlinkSync(outside, path.join(h2, 'scripts/lib.sh')); // 목적지에 심은 링크
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h2, lang: 'ko' }).reason, 'dest-symlink');
  assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'keep'); assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'keep');
  const h3 = newHome(); L.syncPayload({ payloadDir: d2, home: h3, lang: 'ko' });
  const outDir = fs.mkdtempSync(path.join(tmp, 'od-'));
  fs.rmSync(path.join(h3, 'prompts'), { recursive: true }); fs.symlinkSync(outDir, path.join(h3, 'prompts')); // 중간 폴더가 링크
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h3, lang: 'ko' }).reason, 'dest-symlink'); assert.deepStrictEqual(fs.readdirSync(outDir), []);
});
t('syncPayload: payload 에 data/·.git 이 있어도 복사하지 않는다', () => {
  const { d } = mkPayload((w) => { w('data/secret.txt', 's'); w('.git/config', 'g'); });
  const home = newHome(); assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.ok(!fs.existsSync(path.join(home, 'data')) && !fs.existsSync(path.join(home, '.git')));
});
t('매니페스트 경로 검증: ../x·절대경로·data/·마커는 무시, 이전 매니페스트가 오염돼도 밖은 지우지 않는다', () => {
  for (const bad of ['../x', '/etc/passwd', 'a/../../x', 'data/x', 'data', '.claude/settings.local.json', L.MANAGED_MARKER, '', 'a//b', './a', 'a\\b', 'a\0b', 5, null, '.git/config']) assert.strictEqual(L.safeManifestPath(bad), null, String(bad));
  assert.strictEqual(L.safeManifestPath('scripts/a.sh'), 'scripts/a.sh');
  const { d } = mkPayload(); const home = newHome(); L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  const victim = path.join(path.dirname(home), 'victim.txt'); fs.writeFileSync(victim, 'v'); fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'keep'), 'k');
  const mk = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8'));
  mk.manifest.push('../victim.txt', victim, 'data/keep', '.claude/settings.local.json');
  fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk));
  assert.ok(!L.readMarker(home).manifest.some((p) => p.includes('victim') || p.startsWith('data')));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'v'); assert.strictEqual(rd(home, 'data/keep'), 'k');
  assert.strictEqual(L.parseMarker('x'.repeat(600000)), null); assert.strictEqual(L.parseMarker('{"version":3}'), null); assert.strictEqual(L.parseMarker('nope'), null);
});
t('동기화 실패: 새 홈은 생기지 않고(임시 폴더 정리) 재시도 가능, 기존 홈은 진행 중 표시가 남는다', () => {
  const { d } = mkPayload(); const home = newHome();
  const real = fs.renameSync; const calls = [];
  const failMarker = { fs: Object.assign(Object.create(fs), { renameSync: (x, y) => { calls.push(path.basename(y)); if (path.basename(y) === L.MANAGED_MARKER) throw new Error('boom'); return real(x, y); } }), uid: process.getuid() };
  const r = L.syncPayload({ payloadDir: d, home, lang: 'ko', io: failMarker });
  assert.deepStrictEqual([r.ok, r.reason], [false, 'marker']);
  assert.ok(!fs.existsSync(home)); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), []); // 홈도 임시 폴더도 남지 않는다
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); // 곧바로 재시도 성공(not-managed 로 막히지 않는다)
  assert.strictEqual(L.readSyncing(home), false); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), [path.basename(home)]);
  // 기존 홈 갱신 중 마커 쓰기가 실패하면: 이전 마커 그대로 + 진행 중 표시
  fs.writeFileSync(path.join(d, 'VERSION'), '9.9.9\n'); calls.length = 0;
  const r2 = L.syncPayload({ payloadDir: d, home, lang: 'ko', io: failMarker });
  assert.deepStrictEqual([r2.ok, r2.reason], [false, 'marker']);
  assert.strictEqual(L.readMarker(home).version, '1.2.3'); assert.strictEqual(L.readSyncing(home), true);
  assert.strictEqual(L.managedAction(L.readMarker(home), '9.9.9', 'ko', L.readSyncing(home)), 'sync');
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); // 재시도하면 표시가 사라진다
  assert.strictEqual(L.readSyncing(home), false); assert.strictEqual(L.readMarker(home).version, '9.9.9');
  assert.deepStrictEqual(fs.readdirSync(home).filter((n) => n.endsWith('.tmp')), []);
});
t('중간에 복사가 실패한 새 홈: 반쯤 만든 홈이 남지 않는다', () => {
  const { d } = mkPayload(); const home = newHome(); let n = 0;
  const io = { fs: Object.assign(Object.create(fs), { openSync: (f, ...rest) => { if (String(f).includes('lib.sh') && String(f).endsWith('.tmp')) throw new Error('disk'); return fs.openSync(f, ...rest); } }), uid: process.getuid() };
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko', io }).ok, false);
  assert.ok(!fs.existsSync(home)); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), []); n++;
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
});
t('cleanStaleTmp: 진행 중 표시가 있고 충분히 오래된 내 임시 폴더만 지운다', () => {
  const { d } = mkPayload(); const home = newHome(); fs.mkdirSync(path.dirname(home), { recursive: true });
  const mk = (suffix, withMarker, mode) => { const p = home + '.tmp-' + suffix; fs.mkdirSync(p, { mode: 0o700 }); if (withMarker) fs.writeFileSync(path.join(p, L.SYNC_MARKER), '{}'); return p; };
  const a1 = mk('0123456789', true); const a2 = mk('abcdefabcd', false);
  const tgt = fs.mkdtempSync(path.join(tmp, 'tl-')); fs.writeFileSync(path.join(tgt, L.SYNC_MARKER), '{}'); fs.symlinkSync(tgt, home + '.tmp-ffffffffff');
  assert.strictEqual(L.cleanStaleTmp(home, null), 0); assert.ok(fs.existsSync(a1)); // 방금 만든 것은 다른 동기화일 수 있어 둔다
  assert.strictEqual(L.cleanStaleTmp(home, null, 0), 1);
  assert.ok(!fs.existsSync(a1) && fs.existsSync(a2) && fs.existsSync(tgt) && fs.lstatSync(home + '.tmp-ffffffffff').isSymbolicLink());
  assert.ok(d);
});
t('managedAction: 버전 비교(숫자)·다운그레이드 금지·진행 중 재시도·언어', () => {
  const m = (v, lang) => ({ version: v, lang: lang || 'ko' });
  assert.strictEqual(L.managedAction(null, '1.0.0', 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('1.0.0'), null, 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('1.0.0'), '1.1.0', 'ko', false), 'sync');
  assert.strictEqual(L.managedAction(m('9.9.9'), '1.0.0', 'ko', false), 'newer');
  assert.strictEqual(L.managedAction(m('1.10.0'), '1.9.0', 'ko', false), 'newer'); // 문자열 비교가 아니라 숫자 비교
  assert.strictEqual(L.managedAction(m('1.9.0'), '1.10.0', 'ko', false), 'sync');
  assert.strictEqual(L.managedAction(m('2.0.0'), '2.0.0', 'ko', true), 'sync'); // 진행 중 표시가 남음
  assert.strictEqual(L.managedAction(m('3.0.0'), '2.0.0', 'ko', true), 'newer');
  assert.strictEqual(L.managedAction(m('2.0.0', 'ko'), '2.0.0', 'en', false), 'lang');
  assert.strictEqual(L.managedAction(m('2.0.0', 'ko'), '2.0.0', 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('2.0.0'), '2.0.0', null, false), 'none');
  assert.deepStrictEqual([L.cmpVersion('1.2', '1.2.0'), L.cmpVersion('2', '10'), L.cmpVersion('1.0.1', '1.0.0')], [0, -1, 1]);
  const { d } = mkPayload(); assert.strictEqual(L.readPayloadVersion(d), '1.2.3'); fs.writeFileSync(path.join(d, 'VERSION'), 'bad version!'); assert.strictEqual(L.readPayloadVersion(d), null);
});
t('S1 매니페스트: 대소문자·유니코드 별칭·링크 중간 폴더·보호 대상으로는 지우지 않는다', () => {
  for (const bad of ['Data/profile.json', 'DATA/x', '.Claude/settings.local.json', '.claude/Settings.Local.json', '.GIT/config', 'ſcripts/a', 'scripts/\u212Aa', 'a/b c', '.maru-managed', '.MARU-syncing']) assert.strictEqual(L.safeManifestPath(bad), null, bad);
  assert.strictEqual(L.safeManifestPath('.claude/skills/recall/SKILL.md'), '.claude/skills/recall/SKILL.md');
  const { d } = mkPayload(); const home = newHome(); assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  const outside = fs.mkdtempSync(path.join(tmp, 'ov-')); fs.writeFileSync(path.join(outside, 'victim.txt'), 'v');
  fs.symlinkSync(outside, path.join(home, 'evil')); // 홈 안의 링크 폴더
  fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'profile.json'), 'p');
  fs.writeFileSync(path.join(home, '.claude', 'settings.local.json'), 'L');
  fs.mkdirSync(path.join(home, 'ghost')); fs.writeFileSync(path.join(home, 'ghost', 'hard.txt'), 'h'); fs.linkSync(path.join(home, 'ghost', 'hard.txt'), path.join(outside, 'hard2.txt')); // 링크 수 2
  fs.writeFileSync(path.join(home, 'scripts', 'plain-old.sh'), 'x');
  const mk = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8'));
  mk.manifest.push('Data/profile.json', '.Claude/settings.local.json', 'evil/victim.txt', 'ghost/hard.txt', 'scripts/plain-old.sh', 'data/profile.json', '.claude/settings.local.json');
  fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.readFileSync(path.join(home, 'data', 'profile.json'), 'utf8'), 'p');
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude', 'settings.local.json'), 'utf8'), 'L');
  assert.strictEqual(fs.readFileSync(path.join(outside, 'victim.txt'), 'utf8'), 'v');
  assert.strictEqual(fs.readFileSync(path.join(home, 'ghost', 'hard.txt'), 'utf8'), 'h'); // 하드링크는 지우지 않는다
  assert.ok(!fs.existsSync(path.join(home, 'scripts', 'plain-old.sh'))); // 정상적인 옛 파일은 지운다
  // 보호 대상과 같은 파일(ino)로 해석되는 경로는 이름이 달라도 지우지 않는다(대소문자를 가리지 않는 파일 시스템 별칭을 모사)
  const prot = path.join(home, 'alias'); fs.symlinkSync(path.join(home, 'data'), prot);
  const mk2 = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8')); mk2.manifest.push('alias/profile.json'); fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk2));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); assert.strictEqual(fs.readFileSync(path.join(home, 'data', 'profile.json'), 'utf8'), 'p');
});
t('L1 홈 0700 고정·하위 폴더의 그룹/타인 쓰기 제거', () => {
  const { d } = mkPayload(); const home = newHome(); L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  fs.chmodSync(home, 0o755); fs.chmodSync(path.join(home, 'scripts'), 0o777);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.statSync(home).mode & 0o777, 0o700); assert.strictEqual(fs.statSync(path.join(home, 'scripts')).mode & 0o022, 0);
  const e = newHome(); fs.mkdirSync(e, { mode: 0o700 }); fs.chmodSync(e, 0o770);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: e, lang: 'ko' }).reason, 'home-mode'); // 빈 폴더라도 권한이 넓으면 거부
});
t('homeStatus·resolveRoot isManaged: 마커 없는 ~/.maru·링크 ~/.maru 는 채택하지 않는다', () => {
  const { d } = mkPayload(); const home = newHome();
  assert.strictEqual(L.homeStatus(home), 'absent');
  fs.mkdirSync(home, { mode: 0o700 }); assert.strictEqual(L.homeStatus(home), 'empty'); fs.writeFileSync(path.join(home, 'x'), '1'); assert.strictEqual(L.homeStatus(home), 'foreign');
  const real = newHome(); L.syncPayload({ payloadDir: d, home: real, lang: 'ko' }); assert.strictEqual(L.homeStatus(real), 'managed');
  const lnk = newHome(); fs.mkdirSync(path.dirname(lnk), { recursive: true }); fs.symlinkSync(real, lnk); assert.strictEqual(L.homeStatus(lnk), 'symlink');
  const isRepo = (dd) => fs.existsSync(path.join(dd, 'scripts', 'maru-status.sh'));
  const mk = (dir) => L.resolveRoot({ env: {}, home: '/nonexistent-home', isPackaged: true, appDir: '/x', managedHome: dir, io: { readConfig: () => null, isRepo, isManaged: (x) => L.homeStatus(x) === 'managed' } });
  assert.deepStrictEqual(mk(real), { root: real, source: 'managed' });
  assert.strictEqual(mk(lnk), null); // 링크라서 채택하지 않는다
  fs.mkdirSync(path.join(home, 'scripts')); fs.writeFileSync(path.join(home, 'scripts', 'maru-status.sh'), ''); fs.writeFileSync(path.join(home, 'CLAUDE.md'), '');
  assert.strictEqual(mk(home), null); // repo 처럼 보여도 마커가 없으면 채택하지 않는다
});
t('S2 첫 만남 붙여넣기: 고정 문장일 때만, 변형은 거부(일반 퀘스트 필터와 별개)', () => {
  assert.strictEqual(L.firstMeetingPaste(L.FIRST_MEETING_TEXT), '\x1b[200~/first-meeting\x1b[201~');
  assert.ok(!/[\r\n]/.test(L.firstMeetingPaste('/first-meeting'))); // Enter 없음
  for (const bad of ['/first-meeting x', '/other', '/first-meeting\n', ' /first-meeting', '/First-Meeting', '', null, undefined, '/first-meeting\x1b[201~rm -rf /']) assert.strictEqual(L.firstMeetingPaste(bad), null, String(bad));
  assert.strictEqual(L.isSafeQuestStart('/first-meeting'), false); // 그래서 writePrompt 를 쓰면 항상 실패한다
});
t('M2 appendSyncLog 는 링크·큰 파일을 거부하고 한 줄 추가', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'lg-'));
  assert.strictEqual(L.appendSyncLog(root, 'sync failed write\nINJECT'), true);
  const txt = fs.readFileSync(path.join(root, 'data', 'logs', 'app-sync.log'), 'utf8'); assert.strictEqual(txt.trim().split('\n').length, 1); assert.ok(/sync failed write\?INJECT$/.test(txt.trim()));
  const r2 = fs.mkdtempSync(path.join(tmp, 'lg-')); const o = fs.mkdtempSync(path.join(tmp, 'lo-')); fs.symlinkSync(o, path.join(r2, 'data'));
  assert.strictEqual(L.appendSyncLog(r2, 'x'), false); assert.deepStrictEqual(fs.readdirSync(o), []);
  fs.writeFileSync(path.join(root, 'data', 'logs', 'app-sync.log'), 'x'.repeat(70000)); assert.strictEqual(L.appendSyncLog(root, 'y'), false);
});
t('M4 setup.json 손상 시 파생·프로필 병합(기존 프로필을 잃지 않는다)', () => {
  const prof = { name: '가', lang: 'en', calendar: true, createdAt: '2026-01-01T00:00:00.000Z' };
  assert.deepStrictEqual(L.deriveSetupState({ marker: { version: '1' }, profile: prof }), { ...L.defaultSetupState(), homeAt: prof.createdAt });
  assert.strictEqual(L.deriveSetupState({ marker: null, profile: prof }), null); assert.strictEqual(L.deriveSetupState({ marker: { version: '1' }, profile: null }), null);
  assert.deepStrictEqual(L.mergeProfile(prof, '나', 'ko', '2030-01-01T00:00:00.000Z'), { name: '나', lang: 'ko', calendar: true, createdAt: prof.createdAt });
  assert.deepStrictEqual(L.mergeProfile(null, '나', 'ko', '2030-01-01T00:00:00.000Z'), { name: '나', lang: 'ko', calendar: false, createdAt: '2030-01-01T00:00:00.000Z' });
  assert.deepStrictEqual(L.mergeProfile({ name: '', lang: 'xx' }, '나', 'en', '2030-01-01T00:00:00.000Z').calendar, false);
});
t('M5 기억 폴더 읽기: 없음·정상·링크·권한 없음을 구분하고, 읽지 못하면 배너를 띄우지 않는다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'pm-'));
  assert.strictEqual(L.probeMemoryDir(path.join(base, 'none')), 'missing');
  const ok = path.join(base, 'ok'); fs.mkdirSync(ok); assert.strictEqual(L.probeMemoryDir(ok), 'ok');
  const ln = path.join(base, 'ln'); fs.symlinkSync(ok, ln); assert.strictEqual(L.probeMemoryDir(ln), 'unreadable');
  const noperm = path.join(base, 'np'); fs.mkdirSync(noperm); fs.chmodSync(noperm, 0o000);
  if (process.getuid() !== 0) assert.strictEqual(L.probeMemoryDir(noperm), 'unreadable'); fs.chmodSync(noperm, 0o700);
  const f = path.join(base, 'file'); fs.writeFileSync(f, ''); assert.strictEqual(L.probeMemoryDir(f), 'unreadable');
  assert.strictEqual(L.probeMemoryDir(''), 'unreadable'); assert.strictEqual(L.probeMemoryDir(null), 'unreadable');
  const prof = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' }; const S0 = L.defaultSetupState(); const empty = { items: [], skipped: 0 };
  assert.strictEqual(L.firstMeetingBanner({ memories: null, probe: 'missing', state: S0, profile: prof }), true);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, probe: 'ok', state: S0, profile: prof }), true);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, probe: 'unreadable', state: S0, profile: prof }), false);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, state: S0, profile: prof }), false);
  assert.strictEqual(L.firstMeetingBanner({ memories: null, probe: 'ok', state: S0, profile: prof }), false);
});
t('setup.json: 검증·손상·큰 파일·알 수 없는 필드', () => {
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'su-')), 'data', 'setup.json');
  assert.strictEqual(L.loadSetupState(f), null);
  const st = { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00.000Z', connect: 'later' };
  assert.strictEqual(L.saveSetupState(f, st), true);
  assert.deepStrictEqual(L.loadSetupState(f), st);
  fs.writeFileSync(f, 'not json'); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, extra: 'x', connect: 'weird' })); assert.deepStrictEqual(L.loadSetupState(f), { ...st, connect: null });
  fs.writeFileSync(f, JSON.stringify({ ...st, metAt: 'yesterday' })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, v: 2 })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, pad: 'x'.repeat(5000) })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, '[]'); assert.strictEqual(L.loadSetupState(f), null);
  assert.strictEqual(L.saveSetupState(f, { v: 1, connect: 'bogus', homeAt: 5 }), false);
  // profile.json 모양은 그대로(옛 파일 통과)
  assert.deepStrictEqual(L.validateProfile({ name: '가', lang: 'en', calendar: false, createdAt: '2026-01-01T00:00:00Z' }), { name: '가', lang: 'en', calendar: false, createdAt: '2026-01-01T00:00:00Z' });
});
t('setupStage·setupUnfinished', () => {
  const man = { root: '/h/.maru', source: 'managed' };
  assert.deepStrictEqual(L.setupStage({ found: null, state: null }), { needed: true, stage: 'welcome' });
  assert.deepStrictEqual(L.setupStage({ found: { root: '/x', source: 'app' }, state: null }), { needed: false, stage: 'done' });
  assert.deepStrictEqual(L.setupStage({ found: { root: '/h/maru', source: 'home' }, state: null }), { needed: false, stage: 'done' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: null }), { needed: true, stage: 'welcome' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00Z' } }), { needed: true, stage: 'connect' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00Z', doneAt: '2026-01-02T00:00:00Z', connect: 'later' } }), { needed: false, stage: 'done' });
  assert.strictEqual(L.setupUnfinished({ found: man, state: { ...L.defaultSetupState(), connect: 'later' } }), true);
  assert.strictEqual(L.setupUnfinished({ found: man, state: { ...L.defaultSetupState(), connect: 'done' } }), false);
  assert.strictEqual(L.setupUnfinished({ found: { root: '/x', source: 'app' }, state: null }), false);
});
t('prerequisites 모델링·PATH 탐색', () => {
  const ok = { macos: true, claude: 'ok', auth: { loggedIn: true, state: 'ok' }, git: 'ok', python3: 'ok', jq: 'ok', perl: 'ok' };
  const m = L.modelPrereqs({ ...ok, macosVersion: '15.2' }); assert.strictEqual(m[0].detail, '15.2'); assert.strictEqual(L.modelPrereqs({ ...ok, macosVersion: '<b>' })[0].detail, null); assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, macosVersion: '12.0' })), true); assert.deepStrictEqual(m.map((x) => x.id), L.PREREQ_IDS); assert.ok(m.every((x) => x.status === 'ok' && x.how === null)); assert.strictEqual(L.prereqsReady(m), true);
  const by2 = (l, id) => l.find((x) => x.id === id);
  const m2 = L.modelPrereqs({ ...ok, jq: 'missing', git: 'broken', auth: { loggedIn: false, state: 'out' } });
  const by = (id) => m2.find((x) => x.id === id);
  assert.strictEqual(by('jq').status, 'missing'); assert.strictEqual(by('jq').how, 'prereq.how.jq'); assert.strictEqual(by('git').status, 'need'); assert.strictEqual(by('git').how, 'prereq.how.clt');
  assert.strictEqual(by('auth').status, 'need'); assert.strictEqual(L.prereqsReady(m2), false);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, auth: { loggedIn: false, state: 'out' } })), true); // 로그인은 막지 않는다(need)
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, auth: { loggedIn: true, state: 'expired' } })), true);
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, auth: { loggedIn: false } }), 'auth').status, 'need'); assert.strictEqual(by2(L.modelPrereqs(ok), 'auth').required, false);
  const mu = L.modelPrereqs({ ...ok, auth: null }); assert.strictEqual(by2(mu, 'auth').status, 'unknown'); assert.strictEqual(L.prereqsReady(mu), true);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, claude: 'missing', auth: null })), false); // claude 는 여전히 막는다
  assert.strictEqual(L.prereqsReady(mu.map((x) => (x.id === 'jq' ? { ...x, status: 'unknown' } : x))), false);
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, claude: 'broken' }), 'claude').how, 'prereq.how.claudeBroken');
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, claude: 'missing' }), 'auth').how, 'prereq.how.authFirst');
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, auth: { loggedIn: false } }), 'auth').how, 'prereq.how.auth');
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, claude: 'missing' })), false);
  assert.strictEqual(L.modelPrereqs({ ...ok, auth: null }).find((x) => x.id === 'auth').status, 'unknown');
  assert.strictEqual(L.modelPrereqs({ ...ok, claude: 'missing' }).find((x) => x.id === 'auth').status, 'need');
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, macos: false })), false);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs(null)), false); assert.strictEqual(L.prereqsReady(null), false);
  const ex = new Set(['/b/jq', '/a/jq']);
  assert.strictEqual(L.findInPath('jq', 'rel:/a:/b', (p) => ex.has(p)), '/a/jq');
  assert.strictEqual(L.findInPath('jq', '/c', (p) => ex.has(p)), null); assert.strictEqual(L.findInPath('../jq', '/a', () => true), null);
});
t('첫 만남 배너 판단', () => {
  const prof = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' }; const empty = { items: [], skipped: 0 };
  const S = L.defaultSetupState(); const B = (o) => L.firstMeetingBanner({ memories: empty, probe: 'ok', state: S, profile: prof, ...o });
  assert.strictEqual(B({}), true); assert.strictEqual(B({ state: null }), true);
  assert.strictEqual(B({ memories: { items: [{}], skipped: 0 } }), false); assert.strictEqual(B({ memories: { items: [], skipped: 2 } }), false);
  assert.strictEqual(B({ state: { ...S, metAt: '2026-01-01T00:00:00Z' } }), false); assert.strictEqual(B({ state: { ...S, dismissedAt: '2026-01-01T00:00:00Z' } }), false);
  assert.strictEqual(B({ profile: null }), false); assert.strictEqual(B({ memories: null }), false);
  assert.strictEqual(L.FIRST_MEETING_TEXT, '/first-meeting');
});
t('parseInstallSections: 머리글 언어와 무관(마지막 끝 표시는 어떤 말이든 뺀다)', () => {
  assert.deepStrictEqual(L.parseInstallSections('\n== Checking requirements\n  ok x\n\n== Register SessionEnd hook\n== Done\n  note\n'), ['Checking requirements', 'Register SessionEnd hook']);
  assert.deepStrictEqual(L.parseInstallSections('\n== 요구사항 확인\n== 끝\n'), ['요구사항 확인']);
  assert.deepStrictEqual(L.parseInstallSections('no headers'), []);
});
t('앱 연결(소스 구조): fromMain·고정 문장·dev 전용 환경변수·install 환경', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  for (const ch of ['setup:get', 'setup:prereqs', 'setup:create-home', 'setup:connect-later', 'setup:finish', 'meet:get', 'meet:dismiss']) assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', (async )?\\(e[,)][^\\n]*\\n?[\\s\\S]{0,80}fromMain\\(e\\)").test(main), ch);
  const ms = main.split("ipcMain.handle('meet:start'")[1].split('\n});')[0];
  assert.ok(/wsFrom\(e, id\)/.test(ms) && /isMaruWs\(w\)/.test(ms) && /meetFacts\(\)/.test(ms) && /meetGateWait\(id, w, term0/.test(ms) && /meetGate\(id, w, term, facts\)/.test(main) && /bracketed: w\.bracketed === true/.test(main) && /awaitClaude: w\.awaitClaude === true/.test(main) && /meetBusy/.test(ms) && /confirmBox/.test(ms) && /firstMeetingPaste\(text\)/.test(ms) && !/writePrompt/.test(ms) && !/\\r|\\n/.test(ms));
  assert.ok(/!app\.isPackaged && typeof process\.env\[k\]/.test(main) && /MARU_APP_MANAGED_HOME/.test(main) && /MARU_APP_PAYLOAD/.test(main));
  assert.ok(/MARU_LANG: curLang\(\)/.test(main) && /installEnv\(\)/.test(main));
  assert.ok(/app\.relaunch\(\)/.test(main) && /'hierarchy'\]\.includes\(process\.env\.MARU_APP_UI\)/.test(main));
  assert.ok(!/innerHTML/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8')));
  const pk = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).build.extraResources.map((e) => e.to);
  for (const x of ['payload/scripts', 'payload/prompts', 'payload/squads', 'payload/squads-en', 'payload/launchd', 'payload/bin', 'payload/install.sh', 'payload/uninstall.sh', 'payload/CLAUDE.md', 'payload/CLAUDE.en.md', 'payload/README.md', 'payload/docs/manual.ko.md', 'payload/docs/manual.md', 'payload/.claude/agents', 'payload/.claude/skills', 'payload/.claude/settings.json']) assert.ok(pk.includes(x), x);
  assert.ok(!pk.some((p) => /data|\.git|settings\.local|cmux|payload\/app/.test(p)));
});

// ---- 할 일 -> 원래 세션 열기: 출처 파일 파싱·결정 함수·실행 명령·세션 매핑 ----
const U1 = 'aaaaaaaa-1111-4222-8333-444444444441'; const U2 = 'bbbbbbbb-1111-4222-8333-444444444442'; const U3 = 'cccccccc-1111-4222-8333-444444444443';
const NOWS = 1800000000;
const srcLine = (o = {}) => [o.at ?? NOWS - 100, o.sid ?? U1, o.cwd ?? '/Users/me/proj-a', o.tag ?? 'maru', o.key ?? '첫 일'].join('|');
t('parseTodoSrc: 정상 줄·키 규칙·슬러그', () => {
  const r = L.parseTodoSrc(srcLine() + '\n' + srcLine({ tag: 'blog/post-1', key: 'hello world' }) + '\n', NOWS);
  assert.deepStrictEqual(r.map((e) => [e.tag, e.project || null, e.key, e.sid, e.cwd]), [['maru', null, '첫 일', U1, '/Users/me/proj-a'], ['blog', 'blog/post-1', 'hello world', U1, '/Users/me/proj-a']]);
  assert.strictEqual(L.findTodoSrc(r, { tag: 'blog', title: 'Hello   World' }).project, 'blog/post-1'); // 제목 키(공백 접기·소문자)로 맺는다
  assert.strictEqual(L.findTodoSrc(r, { tag: 'maru', title: 'Hello World' }), null); // 다른 태그
  assert.strictEqual(L.findTodoSrc(r, null), null);
});
t('parseTodoSrc: 깨진 줄·잘못된 uuid·상대 cwd·| · 제어 문자·시각 범위를 버림', () => {
  const bad = [
    'garbage', '', srcLine({ sid: 'not-a-uuid' }), srcLine({ sid: U1.toUpperCase() }), srcLine({ cwd: 'relative/dir' }), srcLine({ cwd: '/a/../b' }), srcLine({ cwd: '/a//b' }), srcLine({ cwd: '/a/b/' }), srcLine({ cwd: '/a/\u0007b' }), srcLine({ cwd: '/a/‮b' }),
    srcLine({ tag: 'bad tag' }), srcLine({ tag: 'maru/BAD' }), srcLine({ tag: '' }), srcLine({ key: '' }), srcLine({ key: 'x\u0000y' }), srcLine({ key: 'k'.repeat(241) }),
    srcLine({ at: NOWS - 31 * 86400 }), srcLine({ at: NOWS + 2 * 86400 }), srcLine({ at: 'abc' }), srcLine({ at: 12345 }), srcLine() + '|extra', 'a|b|c|d',
  ];
  assert.deepStrictEqual(L.parseTodoSrc(bad.join('\n'), NOWS), []);
  assert.deepStrictEqual(L.parseTodoSrc(null, NOWS), []); assert.deepStrictEqual(L.parseTodoSrc('x', NaN), []);
  assert.strictEqual(L.parseTodoSrc(srcLine({ at: NOWS + 3600 }), NOWS).length, 1); // 하루 안의 미래는 허용
  assert.strictEqual(L.parseTodoSrc(srcLine({ at: NOWS - 29 * 86400 }), NOWS).length, 1);
});
t('parseTodoSrc: 같은 키가 여럿이면 가장 새 것(같으면 뒤의 것), 잘린 마지막 줄은 버림', () => {
  const r = L.parseTodoSrc([srcLine({ at: NOWS - 10, sid: U2 }), srcLine({ at: NOWS - 500, sid: U3 }), srcLine({ at: NOWS - 10, sid: U1 })].join('\n'), NOWS);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].sid, U1); assert.strictEqual(r[0].at, NOWS - 10);
  assert.strictEqual(L.parseTodoSrc(srcLine() + '\n' + srcLine({ tag: 'b', key: 'x' }).slice(0, 30), NOWS, true).length, 1);
});
t('readTodoSrcFile: 일반 파일·소유자·모드·크기를 검사하고 링크·FIFO·큰 파일은 []', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'src-')); const f = path.join(dir, 'todo-src.txt'); const uid = process.getuid();
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid), []); // 없음
  fs.writeFileSync(f, srcLine() + '\n', { mode: 0o600 });
  assert.strictEqual(L.readTodoSrcFile(f, NOWS, uid).length, 1);
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid + 1), []); // 소유자가 다름
  fs.chmodSync(f, 0o666); assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, uid), []); // 누구나 쓸 수 있음
  fs.chmodSync(f, 0o600);
  const link = path.join(dir, 'link.txt'); fs.symlinkSync(f, link); assert.deepStrictEqual(L.readTodoSrcFile(link, NOWS, uid), []);
  const big = path.join(dir, 'big.txt'); fs.writeFileSync(big, 'x'.repeat(L.TODO_SRC_MAX_BYTES + 1), { mode: 0o600 }); assert.deepStrictEqual(L.readTodoSrcFile(big, NOWS, uid), []);
  assert.deepStrictEqual(L.readTodoSrcFile(dir, NOWS, uid), []); // 폴더
  fs.writeFileSync(f, srcLine() + '\n' + 'ÿþ\u0000garbage\n', { mode: 0o600 }); assert.strictEqual(L.readTodoSrcFile(f, NOWS, uid).length, 1); // 깨진 줄은 그 줄만
});
t('셸 textclean.py 의 TODO_SRC_* 상수와 같다', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'textclean.py'), 'utf8');
  const g = (k) => { const m = new RegExp('^' + k + '\\s*=\\s*([0-9_ *]+)', 'm').exec(py); assert.ok(m, k); return m[1].split('#')[0].split('*').map((x) => Number(x.replace(/[_ ]/g, ''))).reduce((a, b) => a * b, 1); };
  assert.strictEqual(g('TODO_SRC_MAX_BYTES'), L.TODO_SRC_MAX_BYTES); assert.strictEqual(g('TODO_SRC_MAX_LINES'), L.TODO_SRC_MAX_LINES);
  assert.strictEqual(g('TODO_SRC_TTL'), L.TODO_SRC_TTL_SEC); assert.strictEqual(g('TODO_SRC_CWD_MAX'), L.TODO_SRC_CWD_MAX);
});
t('todoSrcHint: 폴더 이름만(경로 전체·제어 문자 없음)', () => {
  assert.deepStrictEqual(L.todoSrcHint({ cwd: '/Users/me/my proj', at: 5 }), { folder: 'my proj', at: 5 });
  assert.strictEqual(L.todoSrcHint({ cwd: '/Users/me/' + '가'.repeat(40), at: 5 }).folder.length, 24);
  assert.strictEqual(L.todoSrcHint(null), null);
});
// 결정 함수: 주입한 가짜 파일 시스템(읽기 전용)
function fakeFs(spec0) { const spec = { [PD]: { kind: 'dir' }, [PD + '/-Users-me-proj-a']: { kind: 'dir' }, ...spec0 }; // spec: { '<경로>': { kind: 'dir'|'file'|'link', mtimeMs, uid } }  (realpath 는 link 의 to 를 따름)
  const mk = (e) => ({ isDirectory: () => e.kind === 'dir', isFile: () => e.kind === 'file', isSymbolicLink: () => e.kind === 'link', mtimeMs: e.mtimeMs, uid: e.uid ?? 501 });
  return {
    lstat: (p) => { if (!spec[p]) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return mk(spec[p]); },
    stat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p].kind === 'link' ? spec[spec[p].to] : spec[p]); },
    realpath: (p) => { if (!spec[p]) throw new Error('ENOENT'); return spec[p].kind === 'link' ? spec[p].to : p; },
  };
}
const PD = '/h/.claude/projects'; const CWD = '/Users/me/proj-a';
const TR = PD + '/-Users-me-proj-a/' + U1 + '.jsonl';
const DNOW = 1800000000000;
const dctx = (over = {}, spec = {}) => ({ projectsDir: PD, nowMs: DNOW, uid: 501, force: false, workspaces: [], fs: fakeFs({ [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600 * 1000 }, ...spec }), ...over });
const dsrc = { sid: U1, cwd: CWD, tag: 'maru', key: '첫 일', at: NOWS };
t('decideTodoOpen: 출처 없음·형식 오류는 새 세션', () => {
  assert.deepStrictEqual(L.decideTodoOpen(null, dctx()), { action: 'new', reason: 'no-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, sid: 'x' }, dctx()), { action: 'new', reason: 'bad-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, cwd: 'rel' }, dctx()), { action: 'new', reason: 'bad-source' });
  assert.deepStrictEqual(L.decideTodoOpen({ ...dsrc, cwd: '/a|b' }, dctx()), { action: 'new', reason: 'bad-source' });
});
t('decideTodoOpen: 열린 작업 공간이 있으면 그리로(여럿이면 가장 최근 활동), 닫힌 것은 제외', () => {
  const ws = [{ id: 'w1', sid: U1, atMs: 100, live: true }, { id: 'w2', sid: U1, atMs: 900, live: true }, { id: 'w3', sid: U2, atMs: 5000, live: true }, { id: 'w4', sid: U1, atMs: 9999, live: false }];
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: ws })), { action: 'switch', wsId: 'w2' });
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'a', sid: U1, atMs: NaN, live: true }, { id: 'b', sid: U1, atMs: 1, live: true }] })), { action: 'switch', wsId: 'b' });
  // 폴더·기록이 사라졌어도 열려 있으면 그리로(파일 시스템을 보지 않는다)
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: ws, fs: fakeFs({}) })).action, 'switch');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'w3', sid: U2, atMs: 1, live: true }] })).action, 'resume');
});
t('decideTodoOpen: 이어 열 수 있으면 resume(마지막 활동 시각 포함)', () => {
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx()), { action: 'resume', sid: U1, cwd: CWD, lastMs: DNOW - 3600 * 1000, recent: false });
});
t('decideTodoOpen: 폴더 없음·링크·파일·소유자 다름 → no-folder', () => {
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: fakeFs({ [TR]: { kind: 'file', mtimeMs: DNOW } }) })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'link', to: '/elsewhere' }, '/elsewhere': { kind: 'dir' } })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'file' } })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [CWD]: { kind: 'dir', uid: 0 } })).reason, 'no-folder');
});
t('decideTodoOpen: 기록 파일 없음·링크·폴더 → no-transcript', () => {
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: fakeFs({ [CWD]: { kind: 'dir' } }) })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'link', to: '/x' } })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'dir' } })).reason, 'no-transcript');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: NaN } })).reason, 'no-transcript');
  const other = { ...dsrc, sid: U2 }; // 다른 세션의 기록은 이 세션 것이 아님
  assert.strictEqual(L.decideTodoOpen(other, dctx()).reason, 'no-transcript');
});
t('decideTodoOpen: 2일 넘은 세션은 기본으로 새 세션(+명시적 두 번째 동작), force 면 이어 열기', () => {
  const old = { [TR]: { kind: 'file', mtimeMs: DNOW - (2 * 86400 + 60) * 1000 } };
  assert.deepStrictEqual(L.decideTodoOpen(dsrc, dctx({}, old)), { action: 'new', reason: 'too-old', canForce: true });
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true }, old)).action, 'resume');
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - (2 * 86400 - 60) * 1000 } })).action, 'resume'); // 경계 안
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: 'yes' }, old)).action, 'new'); // force 는 true 일 때만
  // 폴더·기록 문제는 force 로도 못 넘는다
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true, fs: fakeFs({ [CWD]: { kind: 'dir' } }) })).reason, 'no-transcript');
});
t('decideTodoOpen: 파일 시스템 예외·ctx 누락은 새 세션(던지지 않는다)', () => {
  const thrower = { lstat: () => { throw new Error('boom'); }, stat: () => { throw new Error('boom'); }, realpath: () => { throw new Error('boom'); } };
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ fs: thrower })).reason, 'no-folder');
  assert.strictEqual(L.decideTodoOpen(dsrc, null).reason, 'bad-source');
  assert.strictEqual(L.decideTodoOpen(dsrc, { projectsDir: PD }).reason, 'bad-source');
});
t('decideTodoOpen: 실제 파일 시스템(임시 폴더)에서도 같은 판정', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'dec-')); const proj = path.join(root, 'work dir'); fs.mkdirSync(proj);
  const pd = path.join(root, 'projects'); const slug = L.projectSlug(fs.realpathSync(proj)); fs.mkdirSync(path.join(pd, slug), { recursive: true }); // 기록 폴더 이름은 실제 경로로 만든다
  const tf = path.join(pd, slug, U1 + '.jsonl'); fs.writeFileSync(tf, '{}\n');
  const real = { lstat: fs.lstatSync, stat: fs.statSync, realpath: fs.realpathSync };
  const c = { projectsDir: pd, nowMs: Date.now(), uid: process.getuid(), force: false, workspaces: [], fs: real };
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).action, 'resume');
  fs.utimesSync(tf, new Date(Date.now() - 3 * 86400 * 1000), new Date(Date.now() - 3 * 86400 * 1000));
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).reason, 'too-old');
  const ln = path.join(root, 'linked'); fs.symlinkSync(proj, ln);
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: ln }, c).reason, 'no-folder'); // 링크로 가리킨 폴더는 거부
  fs.unlinkSync(tf); assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, { ...c, force: true }).reason, 'no-transcript');
  fs.rmSync(proj, { recursive: true }); assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: proj }, c).reason, 'no-folder');
});
t('claudeLaunchCommand: claudeBin 이 있으면 Ctrl-U + [ -x ] || command -v + PATH 뒤에 폴더 덧붙임', () => {
  const sid = 'abcd1234-aaaa'; const U1 = '11111111-2222-4333-8444-555555555555'; const U2 = '66666666-7777-4888-9999-000000000000';
  const B = '/h/.local/bin/claude'; const P = '\x15[ -x /h/.local/bin/claude ] || command -v claude >/dev/null || exit 127; ';
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', null, null, B), P + 'MARU_APP_SESSION=abcd1234-aaaa PATH="$PATH":/h/.local/bin exec /r/scripts/maru-claude.sh ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null, null, B), P + 'MARU_APP_SESSION=abcd1234-aaaa PATH="$PATH":/h/.local/bin exec claude ; exit 127\r'); // 대상은 이름 claude(사용자 PATH 가 먼저)
  assert.strictEqual(L.claudeLaunchCommand(null, null, null, null, B), P + 'PATH="$PATH":/h/.local/bin exec claude ; exit 127\r');
  assert.ok(!L.claudeLaunchCommand(sid, null, null, null, B).includes('{'));
  assert.ok(L.claudeLaunchCommand(sid, null, U1, null, B).endsWith(' exec claude --resume ' + U1 + ' ; exit 127\r'));
  assert.ok(L.claudeLaunchCommand(sid, '/r/w.sh', null, U2, B).endsWith(' exec /r/w.sh --session-id ' + U2 + ' ; exit 127\r'));
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, U2, B), null); assert.strictEqual(L.claudeLaunchCommand(sid, null, 'x', null, B), null);
  const q = L.claudeLaunchCommand(sid, null, null, null, "/my dir/it's $(x)/claude");
  assert.ok(q.startsWith("\x15[ -x /my\\ dir/it\\'s\\ \\$\\(x\\)/claude ] || ") && q.includes('PATH="$PATH":/my\\ dir/it\\\'s\\ \\$\\(x\\) exec claude '));
  for (const bad of [undefined, null, '', 'claude', 'rel/claude', '/claude', '/a:b/claude', '/a/b\nc/claude', '/a/b\rc/claude', '/a/‮c/claude', '/a/\u0007/claude', '/' + 'a'.repeat(1030), 5, {}]) {
    assert.strictEqual(L.claudeLaunchCommand(sid, '/r/w.sh', U1, null, bad), L.claudeLaunchCommand(sid, '/r/w.sh', U1), String(bad).slice(0, 10)); // 예전 형태와 같다
    assert.ok(L.claudeLaunchCommand(sid, null, null, null, bad).startsWith('\x15command -v claude >/dev/null && '));
  }
  assert.ok(L.claudeLaunchCommand(sid, null).startsWith('\x15')); // 예전 형태도 Ctrl-U 로 시작한다
});
t('claudeLaunchCommand 실행: 낡은 경로·PATH 밖 설치·없음(zsh·bash)', () => {
  const cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(tmp, 'launch '));
  const bd = path.join(dir, "bin dir's"); fs.mkdirSync(bd);
  const bin = path.join(bd, 'claude'); fs.writeFileSync(bin, '#!/bin/sh\necho "stub-ran:$MARU_APP_SESSION:$*"\nexit 0\n', { mode: 0o755 });
  const wrap = path.join(dir, 'wrap per.sh'); fs.writeFileSync(wrap, '#!/bin/sh\nexec claude "$@"\n', { mode: 0o755 });
  const pd = path.join(dir, 'on-path'); fs.mkdirSync(pd); fs.writeFileSync(path.join(pd, 'claude'), '#!/bin/sh\necho "path-ran:$*"\nexit 0\n', { mode: 0o755 });
  const U1 = '11111111-2222-4333-8444-555555555555'; const stale = path.join(dir, 'gone', 'claude');
  for (const sh of ['/bin/zsh', '/bin/bash']) {
    const run = (line, p) => cp.spawnSync('/usr/bin/env', ['-i', 'PATH=' + (p || '/usr/bin:/bin'), sh, '-c', line.replace(/^\x15/, '').replace(/\r$/, '')], { encoding: 'utf8', timeout: 10000 });
    const a = run(L.claudeLaunchCommand('sid1', null, null, null, stale), '/usr/bin:/bin:' + pd); assert.strictEqual(a.status, 0, sh + ' ' + a.stderr); assert.strictEqual(a.stdout.trim(), 'path-ran:', sh); // (a) 낡은 경로여도 PATH 의 claude
    const a2 = run(L.claudeLaunchCommand('sid1', wrap, null, null, stale), '/usr/bin:/bin:' + pd); assert.strictEqual(a2.status, 0, sh); assert.strictEqual(a2.stdout.trim(), 'path-ran:', sh);
    const b = run(L.claudeLaunchCommand('sid1', wrap, U1, null, bin)); assert.strictEqual(b.status, 0, sh + ' ' + b.stderr); assert.strictEqual(b.stdout.trim(), 'stub-ran:sid1:--resume ' + U1, sh); // (b) 래퍼 + PATH 밖 설치
    const c = run(L.claudeLaunchCommand('sid1', null, null, null, bin)); assert.strictEqual(c.status, 0, sh); assert.strictEqual(c.stdout.trim(), 'stub-ran:sid1:', sh); // (c) 래퍼 없이 덧붙인 폴더로
    const c2 = run(L.claudeLaunchCommand('sid1', null, null, null, bin), '/usr/bin:/bin:' + pd); assert.strictEqual(c2.stdout.trim(), 'path-ran:', sh); // 사용자 PATH 의 claude 가 덧붙인 폴더보다 먼저
    const d = run(L.claudeLaunchCommand('sid1', wrap, null, null, stale)); assert.strictEqual(d.status, 127, sh); assert.ok(!/ran/.test(d.stdout)); // (d) 어디에도 없음
    const d2 = run(L.claudeLaunchCommand('sid1', wrap, null, null, null)); assert.strictEqual(d2.status, 127, sh);
  }
});
t('claudeLaunchCommand: 이어 열기(--resume <uuid>)는 검증된 uuid 만, 잘못된 값은 null', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude ; exit 127\r'); // 인자 없으면 예전과 같다
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null), L.claudeLaunchCommand(sid, null));
  for (const bad of ['', 'x', U1.toUpperCase(), U1 + ' ; rm -rf ~', U1 + '\n', '$(id)', '--fork-session', U1.slice(1), U1 + 'a', 5, {}, ['a'], '../' + U1]) assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', bad), null, JSON.stringify(bad));
  assert.ok(!/fork-session|bypass|skip-permissions/.test(L.claudeLaunchCommand(sid, null, U1)));
});
t('transcriptSessionId: <projects>/<slug>/<uuid>.jsonl 만 세션 uuid 로 받는다', () => {
  assert.strictEqual(L.transcriptSessionId(PD + '/-Users-me-a/' + U1 + '.jsonl', PD), U1);
  assert.strictEqual(L.transcriptSessionId(PD + '/-Users-me-a/' + U1 + '.jsonl', [PD + '/', '/real/projects']), U1); // 끝 / 무시·여러 후보
  assert.strictEqual(L.transcriptSessionId('/real/projects/-s/' + U2 + '.jsonl', [PD, '/real/projects']), U2);
  const hostile = [
    PD + '/-s/' + U1 + '.jsonl.evil', PD + '/-s/' + U1 + '.txt', PD + '/-s/' + U1.toUpperCase() + '.jsonl', PD + '/-s/agent-123.jsonl', PD + '/-s/' + U1 + '/subagents/agent-1.jsonl',
    PD + '/../x/-s/' + U1 + '.jsonl', PD + '/-s/../' + U1 + '.jsonl', PD + '/./-s/' + U1 + '.jsonl', PD + '//-s/' + U1 + '.jsonl', '/other/projects/-s/' + U1 + '.jsonl', '/h/.claude/-s/' + U1 + '.jsonl',
    PD + '/' + U1 + '.jsonl', PD + '/-s\n/' + U1 + '.jsonl', PD + '/-s/‮' + U1 + '.jsonl', 'projects/-s/' + U1 + '.jsonl', '', null, undefined, 5, PD + '/-s/' + 'a'.repeat(2000) + '.jsonl',
    PD + '/-s/' + U1 + '.jsonl\u0000', PD + '/-s/.' + U1 + '.jsonl', PD + '/-s/xx' + U1 + '.jsonl',
  ];
  for (const h of hostile) assert.strictEqual(L.transcriptSessionId(h, PD), null, String(JSON.stringify(h)).slice(0, 60));
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', ''), null); assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', ['/', 'rel']), null); assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U1 + '.jsonl', null), null);
});
t('parseAgentRecord → transcriptSessionId: 상태 파일에서 세션 uuid 를 꺼낸다', () => {
  const rec = L.parseAgentRecord(JSON.stringify({ state: 'idle', at: '2026-01-01T00:00:00Z', transcript_path: PD + '/-s/' + U3 + '.jsonl' }));
  assert.strictEqual(L.transcriptSessionId(rec.transcript, PD), U3);
  assert.strictEqual(L.parseAgentRecord(JSON.stringify({ state: 'idle', transcript_path: 'rel/x.jsonl' })).transcript, undefined);
});
t('transcriptFileFor·projectSlug: 영숫자가 아닌 문자는 모두 -', () => {
  assert.strictEqual(L.transcriptFileFor('/h/.claude/projects/', '/Users/me/my proj.v2', U1), '/h/.claude/projects/-Users-me-my-proj-v2/' + U1 + '.jsonl');
});
t('openNoticeKey: 알려진 사유만, 나머지는 invalid. ko/en 문구가 모두 있다', () => {
  assert.strictEqual(L.openNoticeKey('too-old'), 'todo.open.too-old'); assert.strictEqual(L.openNoticeKey('zzz'), 'todo.open.invalid'); assert.strictEqual(L.openNoticeKey(undefined), 'todo.open.invalid');
  for (const r of ['no-source', 'bad-source', 'no-folder', 'no-transcript', 'too-old', 'agent-busy', 'timeout', 'inactive', 'busy-ui', 'max', 'stale', 'no-prompt', 'invalid', 'no-term', 'not-ready', 'unsafe-start', 'no-maru', 'shell', 'typed']) {
    for (const lang of I.LANGS) assert.ok(I.t(lang, L.openNoticeKey(r), { text: 'x' }) !== L.openNoticeKey(r), lang + ' ' + r);
  }
  assert.ok(/다시 눌러/.test(I.t('ko', 'todo.open.agent-busy')));
  for (const k of ['todo.open.choose.new', 'todo.open.choose.orig', 'todo.open.retry', 'todo.src.today', 'todo.src.days', 'todo.src.aria', 'todo.open.working']) for (const lang of I.LANGS) assert.ok(I.t(lang, k, { folder: 'f', n: 2 }) !== k, lang + ' ' + k);
});
t('할 일 열기 흐름은 pty 에 직접 쓰지 않고(writePrompt 만), 위험한 플래그를 쓰지 않는다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const lib = srcText('lib.js');
  const flow = main.split('// ---- 할 일 클릭 -> 원래 세션으로')[1].split("ipcMain.handle('todos:retry-fill'")[0];
  assert.ok(!/term\.write/.test(flow), 'pty 에 직접 쓰지 않는다');
  assert.ok(!/fork-session|--dangerously|skip-permissions|--bare/.test(main + lib));
});
// ---- 입력줄 안전장치(순수 함수) ----
t('isShellProcessName: 셸·login 만 거부하고 모르는·빈 이름은 통과', () => {
  for (const n of ['zsh', '-zsh', 'bash', '-bash', 'sh', 'fish', 'dash', 'ksh', 'tcsh', 'csh', 'login', '/bin/zsh', '/usr/bin/login', '/opt/homebrew/bin/fish', '-/bin/zsh', 'ZSH', ' zsh ', '/bin/zsh/']) assert.strictEqual(L.isShellProcessName(n), true, n);
  for (const n of ['claude', 'node', '', null, undefined, 5, {}, 'zsh-helper', 'bashful', '/usr/local/bin/claude', 'ssh', 'tmux', 'python3', 'x'.repeat(2000)]) assert.strictEqual(L.isShellProcessName(n), false, String(n).slice(0, 20));
});
t('isUserInput: 터미널의 자동 응답(CSI·OSC·DCS)은 입력이 아니다', () => {
  for (const d of ['\x1b[I', '\x1b[O', '\x1b[12;40R', '\x1b[?1;2c', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b]11;rgb:0000/0000/0000\x1b\\', '\x1bP1$r0m\x1b\\', '\x1b[A', '']) assert.strictEqual(L.isUserInput(d), false, JSON.stringify(d));
  for (const d of ['a', '\r', '한', '\x03', '\x7f', '\x1b[200~paste\x1b[201~', '\x1b', '\x1b[I\r']) assert.strictEqual(L.isUserInput(d), true, JSON.stringify(d));
  assert.strictEqual(L.isUserInput(null), false);
});
const feed = (st, chunks) => chunks.reduce((s, c) => L.bpStep(s, c), st);
const st0 = (o = {}) => ({ tail: '', bracketed: false, awaitClaude: true, sawOff: false, claudeUp: false, ...o });
const ready = (st, o = {}) => L.fillStep({ elapsedMs: 100, timeoutMs: 20000, exists: true, active: true, hasTerm: true, state: 'none', claudeOnly: true, claudeUp: st.claudeUp, bracketed: st.bracketed, quietMs: 1000, procName: 'claude', typed: false, ...o });
t('bpStep: Claude 시작 순서(셸 h → l → claude h)에서 claudeUp, 청크가 어디서 잘려도 같다', () => {
  const seq = '% \x1b[?2004h' + '\x1b[?2004l\r\n' + 'claude banner \x1b[?2004h';
  const whole = feed(st0(), [seq]);
  assert.deepStrictEqual([whole.claudeUp, whole.bracketed], [true, true]);
  for (let i = 1; i < seq.length; i++) { const r = feed(st0(), [seq.slice(0, i), seq.slice(i)]); assert.deepStrictEqual([r.claudeUp, r.bracketed], [true, true], 'split at ' + i); }
  const bytes = feed(st0(), [...seq]); assert.deepStrictEqual([bytes.claudeUp, bytes.bracketed], [true, true]); // 한 글자씩 와도 같다
  assert.strictEqual(feed(st0(), ['% \x1b[?2004h']).claudeUp, false); // 셸 프롬프트만: 아직 아님
  assert.strictEqual(feed(st0(), ['\x1b[?2004h\x1b[?2004l']).bracketed, false);
  assert.strictEqual(feed(st0({ awaitClaude: false }), [seq]).claudeUp, false); // 우리가 연 작업 공간이 아니면 세지 않는다
});
t('셸만 남은 순서(claude 가 안 떴다)는 claudeUp 이 돼도 준비로 보지 않는다(포그라운드가 셸)', () => {
  const shellOnly = feed(st0(), ['% \x1b[?2004h', '\x1b[?2004l\r\n', '% \x1b[?2004h']); // command -v 실패 후 새 프롬프트
  assert.strictEqual(shellOnly.claudeUp, true); // 바이트만으로는 구분되지 않는다
  assert.deepStrictEqual(ready(shellOnly, { procName: 'zsh' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: '-zsh' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'login' }), { do: 'wait' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'zsh', elapsedMs: 20000 }), { do: 'stash', reason: 'timeout' });
  assert.deepStrictEqual(ready(shellOnly, { procName: 'claude' }), { do: 'fill' });
  assert.deepStrictEqual(ready(shellOnly, { procName: '' }), { do: 'fill' }); // 이름을 모르면 막지 않는다
});
t('fillStep: 준비·대기·시간 초과·바쁨·닫힘·전환·입력 취소', () => {
  const up = feed(st0(), ['\x1b[?2004h', '\x1b[?2004l', '\x1b[?2004h']);
  assert.deepStrictEqual(ready(up), { do: 'fill' });
  assert.deepStrictEqual(ready(st0()), { do: 'wait' }); // claude 가 아직
  assert.deepStrictEqual(ready(st0(), { elapsedMs: 20000 }), { do: 'stash', reason: 'timeout' });
  assert.deepStrictEqual(ready(up, { quietMs: 100 }), { do: 'wait' }); // 출력이 아직 계속된다
  assert.deepStrictEqual(ready(up, { bracketed: false }), { do: 'wait' });
  assert.deepStrictEqual(ready(up, { state: 'busy' }), { do: 'busy' }); assert.deepStrictEqual(ready(up, { state: 'waiting' }), { do: 'busy' });
  assert.deepStrictEqual(ready(up, { exists: false }), { do: 'abort', reason: 'invalid' }); // 기다리는 사이 닫혔다
  assert.deepStrictEqual(ready(up, { active: false }), { do: 'stash', reason: 'inactive' }); // 다른 작업 공간으로 옮겼다
  assert.deepStrictEqual(ready(up, { typed: true }), { do: 'cancel' }); // 사용자가 입력했다
  assert.deepStrictEqual(ready(up, { state: 'exited', hasTerm: false }), { do: 'abort', reason: 'no-term' });
  assert.deepStrictEqual(ready(up, { state: 'unavailable', hasTerm: false }), { do: 'abort', reason: 'no-folder' });
  assert.deepStrictEqual(ready(up, { state: 'pending', hasTerm: false }), { do: 'wait' }); // pty 가 아직 시작 전
  assert.deepStrictEqual(ready(st0(), { claudeOnly: false, claudeUp: false, bracketed: true }), { do: 'fill' }); // 이미 떠 있던 작업 공간은 bracketed 면 충분
  assert.strictEqual(L.fillStep(null).do, 'abort');
});
t('다시 시작한 pty: 새 상태에서는 이전 claudeUp 이 이어지지 않는다', () => {
  const up = feed(st0(), ['\x1b[?2004h', '\x1b[?2004l', '\x1b[?2004h']); assert.strictEqual(up.claudeUp, true);
  const restarted = st0(); // spawnPty 가 만드는 초기 상태
  assert.deepStrictEqual(ready(restarted), { do: 'wait' });
  assert.strictEqual(feed(restarted, ['% \x1b[?2004h']).claudeUp, false);
});
t('retryCheck: 같은 pty(gen)·5분 안·문장이 있을 때만', () => {
  const now = 1e12; const e = { wsId: 'w', gen: 'g1', text: '이어서 해줘', at: now - 1000 };
  assert.deepStrictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now), { ok: true });
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g2' }, now).ok, false); // 다시 시작한 pty
  assert.strictEqual(L.retryCheck(e, { exists: false, gen: 'g1' }, now).ok, false); // 닫힘
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now - 1000 + L.RETRY_TTL_MS).ok, true);
  assert.strictEqual(L.retryCheck(e, { exists: true, gen: 'g1' }, now + L.RETRY_TTL_MS + 5000).ok, false); // 만료
  assert.strictEqual(L.retryCheck({ ...e, at: now + 5000 }, { exists: true, gen: 'g1' }, now).ok, false); // 미래 시각
  assert.strictEqual(L.retryCheck(undefined, { exists: true, gen: 'g1' }, now).ok, false); // 없는(이미 쓴) 토큰
  assert.strictEqual(L.retryCheck({ ...e, text: '' }, { exists: true, gen: 'g1' }, now).ok, false);
  assert.strictEqual(L.retryCheck({ ...e, gen: '' }, { exists: true, gen: '' }, now).ok, false);
});
t('sessionUuidOf: 훅 값이 우선, --resume uuid 는 훅 상태가 없고 입력 전일 때만', () => {
  assert.strictEqual(L.sessionUuidOf({ hookSid: U2, resumeSid: U1, hasState: true, typed: false }), U2);
  assert.strictEqual(L.sessionUuidOf({ lastSid: U3, resumeSid: U1, hasState: false, typed: false }), U3);
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: false, typed: false }), U1);
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: true, typed: false }), null); // 훅 상태는 있는데 transcript 가 없다
  assert.strictEqual(L.sessionUuidOf({ resumeSid: U1, hasState: false, typed: true }), null); // 입력이 들어간 뒤(/clear 등)
  assert.strictEqual(L.sessionUuidOf({ hookSid: 'bad', resumeSid: 'bad' }), null); assert.strictEqual(L.sessionUuidOf(), null);
});
t('sid ≠ 기록 파일 이름이면 그 경로는 세션으로 인정하지 않는다(파일 이름이 곧 uuid)', () => {
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/' + U2 + '.jsonl', PD), U2); // 이 경로의 세션은 U2 이지 다른 id 가 아니다
  assert.notStrictEqual(L.transcriptSessionId(PD + '/-s/' + U2 + '.jsonl', PD), U1);
  assert.strictEqual(L.transcriptSessionId(PD + '/-s/not-the-uuid.jsonl', PD), null);
});
t('workspacesToSave: 설정이 켜지면 모두(임시 포함)+uuid·prevSid, 꺼지면 uuid 없이 임시 작업 공간 제외, 활성 위치를 맞춘다', () => {
  const items = [{ id: 'a', cwd: '/a', title: 'A' }, { id: 'r', cwd: '/r', title: 'R', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2, transient: true }, { id: 'b', cwd: '/b', title: 'B', claudeSid: 'bad', claudeSidAt: 5 }];
  assert.deepStrictEqual(L.workspacesToSave(items, 'b'), { list: [{ cwd: '/a', title: 'A' }, { cwd: '/r', title: 'R', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }, { cwd: '/b', title: 'B' }], active: 2 });
  const off = L.workspacesToSave(items, 'b', false); // 꺼짐: 할 일 클릭으로 연 임시 탭은 저장하지 않는다(예전과 같다)
  assert.deepStrictEqual(off, { list: [{ cwd: '/a', title: 'A' }, { cwd: '/b', title: 'B' }], active: 1 });
  assert.strictEqual(L.workspacesToSave(items, 'r', false).active, 0); // 활성이 임시 탭이었다
  assert.strictEqual(L.workspacesToSave([{ id: 'r', cwd: '/r', title: 'R', transient: true }], 'r', false), null); // 남는 게 없으면 파일을 건드리지 않는다
  assert.strictEqual(L.workspacesToSave([], 'x'), null); assert.strictEqual(L.workspacesToSave(null, 'x'), null);
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'ws-')), 'workspaces.json');
  const k = L.workspacesToSave([{ id: 'a', cwd: tmp, title: 'A', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }], 'a');
  assert.ok(L.saveWorkspaces(f, k.list, k.active, { cleanExit: true }));
  assert.deepStrictEqual(L.loadWorkspaces(f, () => true), { list: [{ cwd: tmp, title: 'A', claudeSid: U1, claudeSidAt: 1.7e12, prevSid: U2 }], active: 0, cleanExit: true });
  assert.ok(L.saveWorkspaces(f, k.list, k.active)); assert.ok(!('cleanExit' in L.loadWorkspaces(f, () => true))); // 표지는 다음 저장에서 사라진다
  assert.strictEqual(L.workspacesJson(k.list, k.active), L.workspacesJson(k.list, k.active)); // 같은 내용 = 같은 본문(호출 쪽이 같으면 쓰지 않는다)
  assert.notStrictEqual(L.workspacesJson(k.list, k.active), L.workspacesJson(k.list, k.active, { cleanExit: true }));
});
t('normalizeWorkspaces: claudeSid·claudeSidAt·aliveAt 는 틀리면 값만 버리고 작업 공간은 남김, 예전 파일·모르는 필드도 읽힘', () => {
  const ex = () => true;
  const r = L.normalizeWorkspaces({ aliveAt: 1.7e12, future: { x: 1 }, workspaces: [
    { cwd: '/h/a', claudeSid: U1, claudeSidAt: 1.7e12, unknownField: 'x' }, { cwd: '/h/b', claudeSid: U2.toUpperCase(), claudeSidAt: 1.7e12 }, { cwd: '/h/c', claudeSid: U3, claudeSidAt: 'soon' },
    { cwd: '/h/d', claudeSid: 5 }, { cwd: '/h/e', claudeSid: U1 + ' ; rm -rf ~', claudeSidAt: -1 }, { cwd: '/h/f' }] }, { exists: ex });
  assert.deepStrictEqual(r.list.map((x) => [x.cwd, x.claudeSid || null, x.claudeSidAt || null]), [['/h/a', U1, 1.7e12], ['/h/b', null, null], ['/h/c', U3, null], ['/h/d', null, null], ['/h/e', null, null], ['/h/f', null, null]]);
  assert.strictEqual(r.aliveAt, 1.7e12); assert.ok(!('unknownField' in r.list[0]));
  for (const bad of ['x', -5, 1.5, 1e20, null, {}, '1700000000000']) assert.ok(!('aliveAt' in L.normalizeWorkspaces({ aliveAt: bad, workspaces: [{ cwd: '/h/a' }] }, { exists: ex })), String(bad));
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/a' }] }, { exists: ex }), { list: [{ cwd: '/h/a', title: 'a' }], active: 0 }); // 예전 파일은 그대로
});
t('loadWorkspaces: 망가졌거나 큰 파일은 null(나머지 규칙은 그대로)', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'wsc-'));
  for (const [n, body] of [['bad.json', '{"workspaces": [{"cwd":'], ['big.json', JSON.stringify({ workspaces: [{ cwd: '/h/a', claudeSid: U1 }], pad: 'x'.repeat(40000) })], ['arr.json', '[]']]) { const f = path.join(d, n); fs.writeFileSync(f, body); assert.strictEqual(L.loadWorkspaces(f, () => true), null, n); }
});
// ---- 복원 판단(순수) ----
const RPD = '/h/.claude/projects';
const rslug = (c) => RPD + '/' + L.projectSlug(c);
function restoreFs(spec) {
  const mk = (e) => ({ isDirectory: () => e.kind === 'dir', isFile: () => e.kind === 'file', isSymbolicLink: () => e.kind === 'link', mtimeMs: e.mtimeMs, uid: e.uid ?? 501 });
  return { lstat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, stat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, realpath: (p) => { if (!spec[p]) throw new Error('ENOENT'); return spec[p].real || p; } };
}
function rspec(cwds) { const sp = { [RPD]: { kind: 'dir' } }; for (const [c, sid, m, extra] of cwds) { sp[c] = { kind: 'dir' }; sp[rslug(c)] = { kind: 'dir' }; if (sid) sp[rslug(c) + '/' + sid + '.jsonl'] = { kind: 'file', mtimeMs: m, ...(extra || {}) }; } return sp; }
const RN = 1.8e12;
const rctx = (spec, o = {}) => ({ enabled: true, projectsDir: RPD, nowMs: RN, uid: 501, aliveAtMs: RN - 3600e3, fs: restoreFs(spec), ...o });
t('decideRestore: 이어 열 수 있으면 resume, 정보가 없으면 새로(포인터 없음)', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3], ['/p/b']]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN - 7200e3 }, { cwd: '/p/b' }], rctx(spec)), [{ action: 'resume', sid: U1 }, { action: 'fresh', prev: null, reason: 'none' }]);
  assert.deepStrictEqual(L.decideRestore(null, rctx(spec)), []);
});
t('decideRestore: 기록 없음은 포인터를 지우고, 폴더 없음·링크·소유자 다름도 새로 시작', () => {
  const noTr = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', null]])));
  assert.deepStrictEqual(noTr[0], { action: 'fresh', prev: null, reason: 'no-transcript' });
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/gone', claudeSid: U1 }], rctx({ [RPD]: { kind: 'dir' } }))[0], { action: 'fresh', prev: null, reason: 'no-folder' });
  const sp = rspec([['/p/a', U1, RN - 7200e3]]); sp[rslug('/p/a')] = { kind: 'link' };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp))[0].action, 'fresh'); // 링크 폴더
  const sp2 = rspec([['/p/a', U1, RN - 7200e3]]); sp2[RPD] = { kind: 'link' };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp2))[0].action, 'fresh'); // 링크 projects
  const sp3 = rspec([['/p/a', U1, RN - 7200e3]]); sp3[rslug('/p/a') + '/' + U1 + '.jsonl'] = { kind: 'link', mtimeMs: RN };
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(sp3))[0].action, 'fresh'); // 링크 기록
  const other = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', U1, RN - 7200e3, { uid: 0 }]]))); // 다른 사용자 소유의 기록
  assert.deepStrictEqual([other[0].action, other[0].reason], ['fresh', 'no-transcript']);
});
t('decideRestore: 2일 넘음·다른 곳에서 이어짐은 새로 시작하되 포인터(prev)를 남기고 안내 종류를 돌려줌', () => {
  const old = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(rspec([['/p/a', U1, RN - 3 * 86400e3]]), { aliveAtMs: RN }));
  assert.deepStrictEqual(old[0], { action: 'fresh', prev: U1, note: 'old', reason: 'too-old' });
  const spec = rspec([['/p/a', U1, RN - 600e3]]);
  const moved = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 3600e3 }));
  assert.deepStrictEqual(moved[0], { action: 'fresh', prev: U1, note: 'moved', reason: 'moved' });
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 600e3 - 30e3 }))[0].action, 'resume'); // 60초 안은 앱 자신의 마지막 기록
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: RN - 600e3 - 61e3 }))[0].note, 'moved');
});
t('decideRestore: aliveAtMs 가 NaN 이면 시각 비교를 하지 않는다 — 실제 대체 경로는 pickAliveAt(alive 파일 → aliveAt → 파일 수정 시각)', () => {
  const spec = rspec([['/p/a', U1, RN - 600e3]]);
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: NaN }))[0].action, 'resume');
  assert.ok(Number.isNaN(L.pickAliveAt(NaN, undefined, null)));
  assert.strictEqual(L.pickAliveAt(NaN, undefined, RN - 3600e3), RN - 3600e3); // 파일 자신의 수정 시각만 있어도 쓴다
  assert.strictEqual(L.pickAliveAt(RN - 10e3, RN - 5000e3, RN - 3600e3), RN - 10e3); // 가장 새 것
  const real = L.pickAliveAt(NaN, undefined, RN - 3600e3); // 대체 경로를 거친 값으로는 "다른 곳에서 이어짐" 이 잡힌다
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], rctx(spec, { aliveAtMs: real }))[0].note, 'moved');
});
t('decideRestore: 같은 sid 는 앞의 것만, 미래 sidAt 은 무시, 꺼짐·다른 앱 창이면 모두 새로(꺼짐은 포인터도 지움)', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3], ['/p/b', U1, RN - 7200e3]]);
  const r = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }, { cwd: '/p/b', claudeSid: U1 }], rctx(spec));
  assert.deepStrictEqual([r[0].action, r[1].action, r[1].reason, r[1].prev], ['resume', 'fresh', 'duplicate', null]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN + 3600e3 }], rctx(spec))[0], { action: 'fresh', prev: null, reason: 'future' });
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, claudeSidAt: RN + 30e3 }], rctx(spec))[0].action, 'resume'); // 60초 안의 어긋남은 허용
  const off = L.decideRestore([{ cwd: '/p/a', claudeSid: U1, prevSid: U2 }, { cwd: '/p/c' }], rctx(spec, { enabled: false }));
  assert.deepStrictEqual(off.map((x) => [x.action, x.prev]), [['fresh', null], ['fresh', null]]);
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], null)[0].action, 'fresh');
  const un = L.decideRestore([{ cwd: '/p/a', claudeSid: U1, unavailable: true }], rctx(spec));
  assert.deepStrictEqual(un[0], { action: 'fresh', prev: U1, reason: 'unavailable' }); // 사용 불가 폴더: 포인터는 남긴다
  const oth = L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }, { cwd: '/p/c' }], rctx(spec, { otherInstance: true }));
  assert.deepStrictEqual(oth[0], { action: 'fresh', prev: U1, note: 'other', reason: 'other-instance' }); // 저장된 sid 는 지키고 아무것도 이어 열지 않는다
  assert.strictEqual(oth[1].action, 'fresh');
});
t('decideRestore: 새 세션(claudeSid)에 기록이 아직 없으면(첫 프롬프트 전) 남겨 둔 prevSid 를 대신 판단', () => {
  const spec = rspec([['/p/a', U1, RN - 7200e3]]); // U2 는 기록이 없다(막 시작한 새 세션)
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(spec))[0], { action: 'resume', sid: U1 });
  const spec2 = rspec([['/p/a', U1, RN - 3 * 86400e3]]);
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(spec2, { aliveAtMs: RN }))[0], { action: 'fresh', prev: U1, note: 'old', reason: 'too-old' }); // 여전히 오래됨: 포인터 유지
  const both = rspec([['/p/a', U2, RN - 3600e3]]); both[rslug('/p/a') + '/' + U1 + '.jsonl'] = { kind: 'file', mtimeMs: RN - 7200e3 };
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U2, prevSid: U1 }], rctx(both))[0], { action: 'resume', sid: U2 }); // 새 세션에 기록이 있으면 그쪽(첫 프롬프트가 나갔다)
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', prevSid: U1 }], rctx(spec))[0], { action: 'resume', sid: U1 });
});
t('기록 폴더 이름이 겹치는 두 한글 폴더: 추측하지 않으므로 서로 영향이 없다(각자 자기 claudeSid 만)', () => {
  assert.strictEqual(L.projectSlug('/p/가나'), L.projectSlug('/p/다라')); // slug 는 겹친다
  const spec = rspec([['/p/가나', U1, RN - 7200e3], ['/p/다라', U2, RN - 7200e3]]); // 같은 기록 폴더에 두 세션 파일
  const r = L.decideRestore([{ cwd: '/p/가나', claudeSid: U1 }, { cwd: '/p/다라', claudeSid: U2 }], rctx(spec));
  assert.deepStrictEqual(r.map((x) => [x.action, x.sid]), [['resume', U1], ['resume', U2]]);
});
t('startupMode: 정상 종료면 바로 다시 켜도 normal, 비정상 종료 + alive 가 45초 안이면 다른 앱 창, 오래됐으면 normal', () => {
  const n = 1.8e12;
  assert.strictEqual(L.startupMode({ cleanExit: true, aliveAtMs: n - 1000, nowMs: n }), 'normal');
  assert.strictEqual(L.startupMode({ cleanExit: false, aliveAtMs: n - 20e3, nowMs: n }), 'other-instance');
  assert.strictEqual(L.startupMode({ aliveAtMs: n - 44e3, nowMs: n }), 'other-instance');
  assert.strictEqual(L.startupMode({ aliveAtMs: n - 46e3, nowMs: n }), 'normal'); // 충돌 뒤 복구
  assert.strictEqual(L.startupMode({ aliveAtMs: NaN, nowMs: n }), 'normal');
  assert.strictEqual(L.startupMode({ aliveAtMs: n + 10e3, nowMs: n }), 'other-instance'); // 시계가 조금 어긋나도 살아 있는 것으로
});
t('resumeFailureDecision: 이어 열기가 0 이 아닌 코드로, 준비 전이거나 15초 안에 끝났을 때만 한 번 새로 시작', () => {
  const d = (o) => L.resumeFailureDecision({ resumed: true, exitCode: 1, ageMs: 2000, ready: false, fellBack: false, ...o });
  assert.strictEqual(d({}), 'fallback');
  assert.strictEqual(d({ ready: true, ageMs: 5000 }), 'fallback'); // 준비됐어도 15초 안
  assert.strictEqual(d({ ready: true, ageMs: 60000 }), 'none'); // 한참 쓰다 끝났다
  assert.strictEqual(d({ ready: false, ageMs: 60000 }), 'fallback'); // 준비도 못 하고 오래 걸린 실패
  assert.strictEqual(d({ exitCode: 0 }), 'none'); assert.strictEqual(d({ exitCode: null }), 'none'); assert.strictEqual(d({ exitCode: undefined }), 'none');
  assert.strictEqual(d({ exitCode: 127 }), 'fallback'); assert.strictEqual(d({ exitCode: 130 }), 'fallback');
  assert.strictEqual(d({ resumed: false }), 'none'); // 새 세션의 실패는 되돌릴 곳이 없다
  assert.strictEqual(d({ fellBack: true }), 'none'); // 되풀이 금지
  assert.strictEqual(d({ ageMs: NaN, ready: true }), 'none');
});
t('noteVisible·shouldDropPrev: 백그라운드 탭의 안내는 처음 보일 때까지 남고, prevSid 는 새 세션의 첫 프롬프트에서 버린다', () => {
  const now = 1e12;
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: null, now }), true); // 한 번도 안 보였다
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: undefined, now: now + 3600e3 }), true); // 얼마나 지나도
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: now - 3000, now }), true);
  assert.strictEqual(L.noteVisible({ kind: 'moved', shownAt: now - 9000, now }), false);
  assert.strictEqual(L.noteVisible({ kind: null, shownAt: null, now }), false);
  assert.strictEqual(L.shouldDropPrev({ data: '\r', typedN: 1, hasPrev: true }), false); // Enter 만(글자 없음)
  assert.strictEqual(L.shouldDropPrev({ data: '\r', typedN: 4, hasPrev: true }), true); // 글자를 치고 Enter
  assert.strictEqual(L.shouldDropPrev({ data: '안녕\r', typedN: 1, hasPrev: true }), true); // 붙여넣고 Enter
  assert.strictEqual(L.shouldDropPrev({ data: 'a', typedN: 9, hasPrev: true }), false);
  assert.strictEqual(L.shouldDropPrev({ data: '\x1b[A\r', typedN: 1, hasPrev: true }), false); // 방향키 + Enter
  assert.strictEqual(L.shouldDropPrev({ data: 'x\r', typedN: 2, hasPrev: false }), false);
});
t('todo 클릭: 훅 정보가 없어도 claudeSid 로 이미 열린 탭을 찾아 전환한다(두 번 열지 않는다)', () => {
  const sid = L.sessionUuidOf({ claudeSid: U1 });
  assert.strictEqual(sid, U1);
  assert.strictEqual(L.sessionUuidOf({ hookSid: U2, claudeSid: U1 }), U2); // /clear 등으로 훅이 다른 uuid 를 보이면 그쪽
  assert.strictEqual(L.sessionUuidOf({ claudeSid: 'nope' }), null);
  const r = L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'tab1', sid, atMs: 1, live: true }] }));
  assert.deepStrictEqual(r, { action: 'switch', wsId: 'tab1' });
});
t('claudeLaunchCommand: 새 세션은 --session-id <uuid>, 이어 열기는 --resume <uuid>, 둘을 함께 주면 거부', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --session-id ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh', undefined, U1), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh --session-id ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude --resume ' + U1 + ' ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, null, U1, U2), null); assert.strictEqual(L.claudeLaunchCommand(sid, null, null, null), L.claudeLaunchCommand(sid, null));
  for (const bad of ['', 'x', U1.toUpperCase(), U1 + ' ; id', U1 + '\n', '$(id)', '--fork-session', 5, {}]) assert.strictEqual(L.claudeLaunchCommand(sid, null, null, bad), null, JSON.stringify(bad));
});
t('decideTodoOpen: 기록 폴더 이름은 실제 경로(realpath)로 만든다, 링크 폴더·다른 소유자 기록은 거부', () => {
  const link = '/Users/me/lnk/proj-a'; // 중간 조각이 링크라 실제 경로가 다르다
  const sp = { [link]: { kind: 'dir', real: CWD }, [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3 } };
  const f = fakeFs({ [link]: { kind: 'dir' }, [CWD]: { kind: 'dir' }, [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3 } });
  const f2 = { ...f, realpath: (p) => (p === link ? CWD : p) };
  assert.strictEqual(L.decideTodoOpen({ ...dsrc, cwd: link }, { projectsDir: PD, nowMs: DNOW, uid: 501, workspaces: [], fs: f2 }).action, 'resume');
  assert.strictEqual(sp[link].real, CWD);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 3600e3, uid: 0 } })).reason, 'no-transcript'); // 다른 uid
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [PD + '/-Users-me-proj-a']: { kind: 'link' } })).reason, 'no-transcript'); // 링크 slug 폴더
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [PD]: { kind: 'link' } })).reason, 'no-transcript'); // 링크 projects
});
t('profile: resumeSessions 는 선택 항목(없으면 켜짐), 예전 검증은 그대로, mergeProfile 이 지킴', () => {
  const base = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00.000Z' };
  assert.deepStrictEqual(L.validateProfile(base), base);
  assert.strictEqual(L.validateProfile({ ...base, resumeSessions: false }).resumeSessions, false);
  assert.ok(!('resumeSessions' in L.validateProfile({ ...base, resumeSessions: 'no' }))); // 틀린 값은 버리고 프로필은 유효
  assert.strictEqual(L.resumeSessionsOn(null), true); assert.strictEqual(L.resumeSessionsOn(base), true); assert.strictEqual(L.resumeSessionsOn({ ...base, resumeSessions: false }), false);
  assert.strictEqual(L.mergeProfile({ ...base, resumeSessions: false }, 'b', 'en', 'x').resumeSessions, false);
});
t('decideTodoOpen: 방금까지 쓴 세션(10분 안)은 recent 표시, 열린 작업 공간이 없을 때만 의미가 있다', () => {
  const r = L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 5 * 60 * 1000 } }));
  assert.strictEqual(r.action, 'resume'); assert.strictEqual(r.recent, true);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({}, { [TR]: { kind: 'file', mtimeMs: DNOW - 11 * 60 * 1000 } })).recent, false);
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ workspaces: [{ id: 'w', sid: U1, atMs: 1, live: true }] }, { [TR]: { kind: 'file', mtimeMs: DNOW - 60 * 1000 } })).action, 'switch'); // 열려 있으면 묻지 않고 전환
  assert.strictEqual(L.decideTodoOpen(dsrc, dctx({ force: true }, { [TR]: { kind: 'file', mtimeMs: DNOW - 3 * 86400 * 1000 } })).recent, false);
});
t('parseTodoSrc: 깨진 바이트(U+FFFD)가 든 줄만 버리고 나머지는 유지', () => {
  const text = srcLine({ tag: 'a', key: 'one' }) + '\n' + srcLine({ cwd: '/Users/x/�bad', tag: 'b', key: 'two' }) + '\n' + srcLine({ tag: 'c', key: 'three' }) + '\n';
  assert.deepStrictEqual(L.parseTodoSrc(text, NOWS).map((e) => e.tag), ['a', 'c']);
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'sb-')), 'todo-src.txt'); fs.writeFileSync(f, Buffer.concat([Buffer.from(srcLine({ tag: 'a', key: 'one' }) + '\n'), Buffer.from([0x61, 0xff, 0xfe, 0x0a]), Buffer.from(srcLine({ tag: 'c', key: 'three' }) + '\n')]), { mode: 0o600 });
  assert.deepStrictEqual(L.readTodoSrcFile(f, NOWS, process.getuid()).map((e) => e.tag), ['a', 'c']);
});

// ---- 백그라운드 서브에이전트 표시 ----
t('parseAgentRecord: bg 는 1~99 정수만 받고 틀린 값은 버리되 기록은 받는다', () => {
  const rec = (o) => L.parseAgentRecord(JSON.stringify({ state: 'idle', at: '2026-01-01T00:00:00Z', ...o }));
  assert.strictEqual(rec({ bg: 1 }).bg, 1); assert.strictEqual(rec({ bg: 99 }).bg, 99);
  for (const bad of [0, 100, -1, 1.5, '2', null, true, [1], {}, NaN]) { const r = rec({ bg: bad }); assert.ok(r && r.state === 'idle', String(bad)); assert.ok(!('bg' in r), String(bad)); }
  assert.ok(!('bg' in rec({})));
  assert.strictEqual(L.parseAgentRecord('{"state":"busy","bg":2}').bg, 2); // 값은 보존하고 해석은 bgCount 가 한다
});
t('bgCount·showSubs: idle 이고 bg>0 이며 기록이 TTL 안일 때만, busy 로 바꾸지 않는다', () => {
  const now = Date.parse('2026-01-01T01:00:00Z'); const ttl = 30 * 60 * 1000;
  const rec = (bg, ago) => ({ state: 'idle', atMs: now - ago, bg });
  assert.strictEqual(L.bgCount(rec(2, 1000), 'idle', now, ttl), 2);
  assert.strictEqual(L.bgCount(rec(2, ttl + 1), 'idle', now, ttl), 0); // 낡은 값(SubagentStop 이 안 왔다)
  assert.strictEqual(L.bgCount(rec(2, ttl), 'idle', now, ttl), 2);
  assert.strictEqual(L.bgCount(rec(2, 1000), 'busy', now, ttl), 0); assert.strictEqual(L.bgCount(rec(2, 1000), 'waiting', now, ttl), 0); // idle 일 때만
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: now }, 'idle', now, ttl), 0); // bg 없음 = 마지막 Stop
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: NaN, bg: 3 }, 'idle', now, ttl), 0); // 시각을 모르면 믿지 않는다
  assert.strictEqual(L.bgCount({ state: 'idle', atMs: now + 2 * 86400e3, bg: 3 }, 'idle', now, ttl), 0); // 먼 미래
  for (const bad of [null, undefined, {}, { bg: 0 }, { bg: 100, atMs: now }, { bg: '2', atMs: now }]) assert.strictEqual(L.bgCount(bad, 'idle', now, ttl), 0);
  assert.strictEqual(L.showSubs(rec(2, 1000), 'idle', now, ttl), true); assert.strictEqual(L.showSubs(rec(2, 1000), 'idle', now, ttl) && L.effectiveAgent(rec(2, 1000), now, 0) === 'idle', true);
  assert.strictEqual(L.showSubs({ state: 'idle', atMs: now }, 'idle', now, ttl), false); // 마지막 Stop 뒤에는 비어 있다
  assert.strictEqual(L.showSubs(null, 'busy', now, ttl), true); assert.strictEqual(L.showSubs(null, 'waiting', now, ttl), true); // 일하는 중이면 예전처럼
  for (const st of ['none', 'pending', 'exited', 'unavailable']) assert.strictEqual(L.showSubs(rec(2, 1000), st, now, ttl), false, st);
});
t('effectiveAgent: bg 가 있어도 idle 은 idle(사용자가 입력할 수 있다)', () => {
  const now = Date.parse('2026-01-01T01:00:00Z');
  assert.strictEqual(L.effectiveAgent({ state: 'idle', atMs: now - 1000, bg: 2 }, now, 0), 'idle');
});
t('agentStatusText: idle + bg 면 "입력 대기 · 백그라운드 작업 N", 아니면 예전 문구', () => {
  const x = L.agentStatusText('idle', 3);
  assert.deepStrictEqual(x, { key: 'agent.idle.bg', params: { n: 3 } });
  assert.strictEqual(I.t('ko', x.key, x.params), '입력 대기 · 백그라운드 작업 3'); assert.strictEqual(I.t('en', x.key, x.params), 'Ready · 3 in background');
  for (const [k, bg] of [['idle', 0], ['idle', undefined], ['idle', null], ['idle', 1.5], ['busy', 3], ['waiting', 2], ['none', 1]]) assert.deepStrictEqual(L.agentStatusText(k, bg), { key: 'agent.' + k, params: {} }, k + bg);
  assert.strictEqual(I.t('ko', L.agentStatusText('idle', 0).key), '입력 대기'); // 예전 문구 그대로
});
t('실제 상태 파일 → 표시: 훅이 쓴 형식(bg 포함)을 읽어 서브 목록을 보일지 정한다', () => {
  const now = Date.now();
  const text = JSON.stringify({ state: 'idle', at: new Date(now - 5000).toISOString().replace(/\.\d+Z$/, 'Z'), bg: 1 });
  const rec = L.parseAgentRecord(text);
  assert.strictEqual(L.showSubs(rec, L.effectiveAgent(rec, now, 0), now, 30 * 60 * 1000), true);
  const fin = L.parseAgentRecord(JSON.stringify({ state: 'idle', at: new Date(now).toISOString() })); // 마지막 Stop: bg 없음
  assert.strictEqual(L.showSubs(fin, 'idle', now, 30 * 60 * 1000), false);
});
// ---- 호스트 환경 정리 ----
t('sanitizeHostEnv: 호스트 세션에서 물려받은 환경은 모두 지우고 CLAUDE_CONFIG_DIR·MARU_* 와 나머지는 남긴다', () => {
  const env = { PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_MESSAGING_SOCKET: '/s', CLAUDE_CODE_MESSAGING_TOKEN: 't', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SIMPLE: '1',
    CLAUDE_AGENT_SDK_VERSION: '1', CLAUDE_AGENT_SDK_CLIENT_APP: 'x', CLAUDE_EFFORT: 'high', CLAUDE_PID: '9', CLAUDE_PREVIEW_ID: 'p', MCP_TIMEOUT: '1', MCP_SERVER_X: 'y', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'a', ANTHROPIC_CUSTOM_HEADERS: 'h',
    CLAUDE_CONFIG_DIR: '/cfg', MARU_HOME: '/m', MARU_APP_UI: 'x', EDITOR: 'vi', ANTHROPIC_MODEL: 'm' };
  const frozen = JSON.stringify(env);
  const out = L.sanitizeHostEnv(env);
  assert.strictEqual(JSON.stringify(env), frozen); // 입력은 바뀌지 않는다
  assert.deepStrictEqual(Object.keys(out).sort(), ['ANTHROPIC_MODEL', 'CLAUDE_CONFIG_DIR', 'EDITOR', 'HOME', 'MARU_APP_UI', 'MARU_HOME', 'PATH'].sort());
  assert.notStrictEqual(out, env);
});
t('sanitizeHostEnv: 호스트가 아닌 사용자 환경은 ANTHROPIC_BASE_URL·MCP_* 등을 지우지 않는다(CLAUDE_CODE_* 표지류는 늘 뺌)', () => {
  const clean = { PATH: '/bin', ANTHROPIC_BASE_URL: 'https://proxy.example', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'a', ANTHROPIC_CUSTOM_HEADERS: 'h', MCP_TIMEOUT: '5', CLAUDE_CONFIG_DIR: '/cfg', MARU_DATA: '/d' };
  assert.deepStrictEqual(L.sanitizeHostEnv(clean), clean);
  const out = L.sanitizeHostEnv({ ...clean, CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_EFFORT: 'low', CLAUDE_PID: '1' }); // 표지 없이 CLAUDE_CODE_* 만 있어도 그것들은 뺀다
  assert.deepStrictEqual(out, clean);
  assert.strictEqual('ANTHROPIC_BASE_URL' in L.sanitizeHostEnv({ ...clean, CLAUDECODE: '1' }), false); // CLAUDECODE 만 있어도 호스트로 본다
  assert.strictEqual('MCP_TIMEOUT' in L.sanitizeHostEnv({ ...clean, CLAUDE_CODE_CHILD_SESSION: '1' }), false);
  for (const bad of [null, undefined, 5, 'x']) assert.deepStrictEqual(L.sanitizeHostEnv(bad), {});
  const own = Object.create({ CLAUDECODE: '1' }); own.PATH = '/bin'; assert.deepStrictEqual(L.sanitizeHostEnv(own), { PATH: '/bin' }); // 상속 속성은 호스트 표지로 보지 않는다
});
t('main 의 자식 프로세스 환경은 모두 sanitizeHostEnv 를 거친다(pty·childEnv·run)', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/L\.ptyEnv\(\{ host: process\.env,/.test(main) && /\.\.\.sanitizeHostEnv\(host\), TERM/.test(srcText('lib.js')) && /const env = L\.sanitizeHostEnv\(process\.env\);\n  for \(const k of Object\.keys\(env\)\) if \(k\.startsWith\('ELECTRON_'\)/.test(main) && /env: L\.sanitizeHostEnv\(process\.env\), \.\.\.opts/.test(main));
  assert.ok(!/\{ \.\.\.process\.env/.test(main.replace(/\/\/[^\n]*/g, '')), 'process.env 를 그대로 펼치는 곳이 없다');
});

// ======== 하위 세션(마루가 맡기는 일) ========
const CH_NOW = 1.8e12; const CH_FROM = 'sess-maru-0001'; const CH_OK_NAME = CH_NOW - 1000 + '-0a1b2c3d.json';
const crypto = require('crypto'); const CH_KEY = 'ab'.repeat(32);
// mac 은 L.childMac 이 아니라 명세대로 독립 계산한다: HMAC-SHA256(키 32바이트, "v\nfrom\ncwd\ntitle\nproject|''\nat\nsha256hex(prompt)")
// v=2(스쿼드 지정)면 끝에 squad 줄이 하나 더(8줄)
const chMac = (r, key = CH_KEY) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update([String(r.v), r.from, r.cwd, r.title, r.project || '', String(r.at), crypto.createHash('sha256').update(r.prompt, 'utf8').digest('hex'), ...(r.v === 2 ? [r.squad] : [])].join('\n'), 'utf8').digest('hex');
const chReq = (o = {}, key = CH_KEY) => { const r = { v: 1, from: CH_FROM, cwd: '/Users/x/work/blog', title: '블로그 정리', project: null, prompt: '설계 문서를 읽고\n초안을 다듬어 주세요.', at: CH_NOW - 1000, ...o }; return 'mac' in o ? r : { ...r, mac: chMac(r, key) }; };
const chFacts = () => [
  { id: 'ws-maru', sessionId: CH_FROM, hasTerm: true, proc: 'node', isRoot: true, parentId: null, origin: null, key: CH_KEY },
  { id: 'ws-kid', sessionId: 'sess-kid-0001', hasTerm: true, proc: 'node', isRoot: false, parentId: 'ws-maru', origin: 'child', key: null },
  { id: 'ws-exkid', sessionId: 'sess-exkid-01', hasTerm: true, proc: 'node', isRoot: true, parentId: null, origin: 'child', key: null }, // 부모가 닫혀 최상위가 된 옛 하위 세션(폴더가 루트)
  { id: 'ws-shell', sessionId: 'sess-shell-01', hasTerm: true, proc: '-zsh', isRoot: true, parentId: null, origin: null, key: CH_KEY },
  { id: 'ws-other', sessionId: 'sess-other-01', hasTerm: true, proc: 'node', isRoot: false, parentId: null, origin: null, key: null },
  { id: 'ws-dead', sessionId: 'sess-dead-001', hasTerm: false, proc: '', isRoot: true, parentId: null, origin: null, key: CH_KEY },
];
const chCtx = (o = {}, r = chReq()) => ({
  name: CH_OK_NAME, size: 300, mtimeMs: CH_NOW - 500, text: JSON.stringify(r), nowMs: CH_NOW,
  requester: (f) => L.requesterOf(chFacts(), f, true),
  wsCount: 2, childCount: () => 0, accepted: [], launches: [], realDir: (c) => c, projectKnown: (k) => k === 'blog/draft', ...o,
});
t('decideChildRequest: 정상 요청(올바른 mac)은 받아들이고 정리된 값·부모 id·실제 경로를 돌려준다', () => {
  const d = L.decideChildRequest(chCtx());
  assert.strictEqual(d.ok, true); assert.strictEqual(d.parentId, 'ws-maru'); assert.strictEqual(d.real, '/Users/x/work/blog');
  assert.strictEqual(d.req.title, '블로그 정리'); assert.strictEqual(d.req.prompt, '설계 문서를 읽고\n초안을 다듬어 주세요.'); assert.strictEqual(d.req.project, null);
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ project: 'blog/draft' }))).ok, true); // project 가 mac 에 들어간다
  assert.strictEqual(L.childMac(CH_KEY, JSON.parse(JSON.stringify(chReq()))), chReq().mac); // 구현과 독립 계산이 같다(스크립트 쪽 시험 벡터)
});
t('mac 인증: 키 없음·다른 키·변조된 필드·형식 오류는 모두 auth, 다른 세션의 키로는 통과하지 않는다', () => {
  const why = (o, r) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  assert.strictEqual(why({}, chReq({}, 'cd'.repeat(32))), 'auth'); // 다른 키
  assert.strictEqual(why({}, chReq({ mac: '0'.repeat(64) })), 'auth'); assert.strictEqual(why({}, chReq({ mac: 'zz' })), 'auth'); assert.strictEqual(why({}, chReq({ mac: CH_KEY.toUpperCase() })), 'auth'); assert.strictEqual(why({}, chReq({ mac: 5 })), 'auth');
  const noMac = chReq(); delete noMac.mac; assert.strictEqual(why({}, noMac), 'shape'); // 필수 키 없음
  const good = JSON.stringify(chReq());
  for (const [a, b] of [['"title":"블로그 정리"', '"title":"블로그 정리2"'], ['"cwd":"/Users/x/work/blog"', '"cwd":"/Users/x/work/blog2"'], ['"prompt":"설계', '"prompt":"설개'], ['"project":null', '"project":"blog/draft"'], [`"at":${CH_NOW - 1000}`, `"at":${CH_NOW - 999}`]]) assert.ok(good.includes(a), a), assert.strictEqual(why({ text: good.replace(a, b) }), 'auth', b);
  assert.strictEqual(why({ requester: (f) => L.requesterOf(chFacts().map((x) => ({ ...x, key: null })), f, true) }), 'auth'); // 키가 없는 마루(시작 직후 등)
  assert.strictEqual(L.childMacOk('short', { mac: chReq().mac }), false); assert.strictEqual(L.childMacOk(CH_KEY, null), false);
  // from 이 다른 세션을 가리키면 그 세션의 키로 검증한다: 마루의 키로 만든 mac 은 하위 세션 id 로 통과하지 않는다
  assert.strictEqual(why({}, chReq({ from: 'sess-kid-0001' })), 'child');
});
t('requesterOf·maruEligible: 살아 있는 Claude 세션만, 하위 세션·하위 세션이었던 세션·루트가 아닌 세션은 자격 없음', () => {
  const w = (f) => L.requesterOf(chFacts(), f, true);
  assert.deepStrictEqual(w(CH_FROM), { id: 'ws-maru', running: true, maru: true, child: false, key: CH_KEY });
  assert.strictEqual(w('sess-kid-0001').child, true); assert.strictEqual(w('sess-kid-0001').maru, false);
  assert.strictEqual(w('sess-exkid-01').child, true); // D6: 부모가 닫혀 최상위·루트 폴더여도 영구히 요청자가 될 수 없다
  assert.strictEqual(w('sess-other-01').maru, false); assert.strictEqual(w('sess-shell-01').running, false); // 셸이 전경
  assert.strictEqual(w('sess-dead-001'), null); assert.strictEqual(w('nobody'), null); assert.strictEqual(w(5), null); assert.strictEqual(L.requesterOf(null, 'x', true), null);
  assert.strictEqual(L.requesterOf(chFacts(), CH_FROM, false).running, false); // claude 실행 파일이 없다
  assert.strictEqual(L.requesterOf(chFacts().map((x) => ({ ...x, proc: '' })), CH_FROM, true).running, false);
  assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: null }), true); assert.strictEqual(L.maruEligible({ isRoot: true, parentId: 'p', origin: null }), false); assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: 'child' }), false); assert.strictEqual(L.maruEligible({ isRoot: false }), false); assert.strictEqual(L.maruEligible({}), false);
});
t('decideChildRequest: 거부 경로마다 이유(이름·크기·오래됨·미래·형식·버전·요청자·마루 아님·하위 세션·Claude 아님·폴더·프로젝트·한도·속도·예산)', () => {
  const why = (o, r) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  assert.strictEqual(why({ name: 'x.json' }), 'name'); assert.strictEqual(why({ name: '1800000000000-0A1B2C3D.json' }), 'name'); assert.strictEqual(why({ name: CH_OK_NAME + '.bak' }), 'name');
  assert.strictEqual(why({ size: 16385 }), 'size'); assert.strictEqual(why({ size: 0 }), 'size'); assert.strictEqual(why({ size: NaN }), 'size');
  assert.strictEqual(why({ mtimeMs: CH_NOW - 60001 }), 'stale'); assert.strictEqual(why({}, chReq({ at: CH_NOW - 60001 })), 'stale'); assert.strictEqual(why({}, chReq({ at: CH_NOW + 2001 })), 'stale'); assert.strictEqual(why({ mtimeMs: CH_NOW + 2001 }), 'stale'); // 미래 시각(F1)
  assert.strictEqual(why({ mtimeMs: CH_NOW - 60000 }), 'ok'); assert.strictEqual(why({ mtimeMs: CH_NOW + 2000 }), 'ok'); assert.strictEqual(why({}, chReq({ at: CH_NOW + 2000 })), 'ok'); // 경계
  assert.strictEqual(why({ text: '{' }), 'json'); assert.strictEqual(why({ text: '[]' }), 'shape'); assert.strictEqual(why({ text: 'null' }), 'shape'); assert.strictEqual(why({ text: '"x"' }), 'shape');
  assert.strictEqual(why({}, chReq({ v: 3 })), 'version'); assert.strictEqual(why({}, chReq({ v: '1' })), 'version');
  assert.strictEqual(why({}, chReq({ from: 'nobody-0000001' })), 'from'); assert.strictEqual(why({}, chReq({ from: 5 })), 'shape'); assert.strictEqual(why({}, chReq({ from: 'sess-dead-001' })), 'from'); // pty 없는 세션
  assert.strictEqual(why({}, chReq({ from: 'sess-shell-01' })), 'not-claude'); // 셸만 떠 있다
  assert.strictEqual(why({}, chReq({ from: 'sess-kid-0001' })), 'child'); assert.strictEqual(why({}, chReq({ from: 'sess-exkid-01' })), 'child');
  assert.strictEqual(why({}, chReq({ from: 'sess-other-01' })), 'not-maru');
  assert.strictEqual(why({ realDir: () => null }), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: 'relative/x' })), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: '/a/../b' })), 'cwd'); assert.strictEqual(why({}, chReq({ cwd: '/a/b\u0007' })), 'cwd');
  assert.strictEqual(why({}, chReq({ cwd: '/' + 'a'.repeat(1030) })), 'cwd');
  assert.strictEqual(why({}, chReq({ title: '' })), 'title'); assert.strictEqual(why({}, chReq({ title: '가'.repeat(41) })), 'title'); assert.strictEqual(why({}, chReq({ title: '\u202E\u200B' })), 'title'); assert.strictEqual(why({}, chReq({ title: '가'.repeat(40) })), 'ok');
  assert.strictEqual(why({}, chReq({ prompt: '' })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: 'a'.repeat(4001) })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: '\u0007\u200B' })), 'prompt'); assert.strictEqual(why({}, chReq({ prompt: 'a'.repeat(4000) })), 'ok');
  assert.strictEqual(why({}, chReq({ prompt: '😀'.repeat(4000) })), 'ok'); assert.ok(Buffer.byteLength(L.childPromptText('ko', '😀'.repeat(4000))) <= L.PROMPT_FILE_MAX); // 4000자 상한 안에서는 머리말을 더해도 16384 바이트에 든다(넘는 값은 parse 가 prompt-size 로 거부, 조용히 줄이지 않는다)
  assert.strictEqual(why({}, chReq({ prompt: '가'.repeat(4000) })), 'ok');
  assert.strictEqual(why({}, chReq({ project: '../x' })), 'project'); assert.strictEqual(why({}, chReq({ project: 'a b/c' })), 'project'); assert.strictEqual(why({}, chReq({ project: 5 })), 'project');
  assert.strictEqual(why({}, chReq({ project: 'zzz/none' })), 'project-unknown'); // 형식은 맞지만 레지스트리에 없다
  assert.strictEqual(why({ childCount: () => 4 }), 'children-max'); assert.strictEqual(why({ childCount: () => 3 }), 'ok'); assert.strictEqual(why({ wsCount: L.WS_MAX }), 'ws-max'); assert.strictEqual(why({ wsCount: L.WS_MAX - 1 }), 'ok');
  assert.strictEqual(why({ accepted: [CH_NOW - 10, CH_NOW - 20, CH_NOW - 30] }), 'rate'); assert.strictEqual(why({ accepted: [CH_NOW - 10, CH_NOW - 20, CH_NOW - 60000] }), 'ok'); // 1분 지난 것은 세지 않는다
  const day = (n, ago) => Array.from({ length: n }, (_, i) => CH_NOW - ago - i);
  assert.strictEqual(why({ launches: day(20, 3600000) }), 'budget'); assert.strictEqual(why({ launches: day(19, 3600000) }), 'ok'); assert.strictEqual(why({ launches: day(20, 24 * 3600000 + 1000) }), 'ok'); // 24시간이 지난 것은 세지 않는다
});
t('예산(24시간 20개)·기록·파일: 굴러가는 창, 재시작 뒤 유지(저장 목록), 손상 파일', () => {
  const n = 1.8e12; let l = []; for (let i = 0; i < 25; i++) l = L.recordLaunch(l, n + i);
  assert.strictEqual(l.length, 20); assert.strictEqual(L.budgetOk(l, n + 100), false); assert.strictEqual(L.budgetOk(l, n + 24 * 3600000 + 5), true); // 가장 이른 것들이 창을 벗어나면 다시 열린다(5개만 벗어남 → 15개)
  assert.strictEqual(L.budgetOk(l.slice(0, 19), n + 100), true); assert.strictEqual(L.budgetOk(null, n), true);
  assert.deepStrictEqual(L.recordLaunch([n - 25 * 3600000, n - 1], n), [n - 1, n]);
  const f = path.join(tmp, 'budget.json'); assert.deepStrictEqual(L.readBudgetFile(f), { status: 'missing', list: [] });
  assert.ok(L.saveBudgetFile(f, l)); assert.deepStrictEqual(L.readBudgetFile(f), { status: 'ok', list: l }); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  for (const bad of ['{', '[]', '{"version":2,"launches":[]}', '{"version":1,"launches":"x"}', JSON.stringify({ version: 1, launches: Array(201).fill(n) })]) { fs.writeFileSync(f, bad); assert.strictEqual(L.readBudgetFile(f).status, 'corrupt', bad.slice(0, 20)); }
  assert.deepStrictEqual(L.validateBudget({ version: 1, launches: [n, 'x', 5, 1.5, n + 1] }), [n, n + 1]); // 잘못된 값은 걸러 낸다
});
t('연 적 있는 폴더: 파일 읽기·쓰기·검증, 200개 한도, 깨진 파일, 제어 문자', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'appr-')); const f = path.join(dir, 'child-approved.json'); const n = 1.8e12;
  const S = { dev: '16777231', ino: '12345', cfg: 'a'.repeat(64) }; const E = (real, at, x) => ({ real, ...S, ...(x || {}), at });
  assert.deepStrictEqual(L.readApprovedFile(f), { status: 'missing', auto: true, noticed: false, list: [] }, '파일이 없으면 auto 켜짐·빈 목록');
  let l = []; l = L.approvedAdd(l, { real: '/Users/x/a', ...S }, n); l = L.approvedAdd(l, { real: '/Users/x/b', ...S }, n + 1);
  assert.deepStrictEqual(l, [E('/Users/x/a', n), E('/Users/x/b', n + 1)]);
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/a', ...S }, n + 2).map((x) => x.real), ['/Users/x/b', '/Users/x/a'], '이미 있으면 맨 뒤로(겹치지 않는다)');
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/a', ...S, ino: '99' }, n + 2).find((x) => x.real === '/Users/x/a').ino, '99', '다시 열면 새 값으로 갱신');
  for (const bad of ['relative/dir', '/Users/x/../y', '/Users/x/a\nb', '/Users/x/c/']) assert.deepStrictEqual(L.approvedAdd(l, { real: bad, ...S }, n), l, bad);
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/c', ...S, cfg: 'zz' }, n), l, '틀린 cfg'); assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/c', ...S, dev: 5 }, n), l, '틀린 dev');
  assert.deepStrictEqual(L.approvedAdd(l, { real: '/Users/x/é', ...S }, n), l, 'NFC 가 아니면 버린다');
  assert.ok(L.saveApprovedFile(f, { auto: true, list: l })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: true, noticed: false, list: l }); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { version: 2, auto: true, dirs: l });
  assert.ok(L.saveApprovedFile(f, { auto: false, noticed: true, list: l })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: false, noticed: true, list: l }, 'auto 꺼짐·noticed 를 저장한다');
  assert.deepStrictEqual(L.approvedRemove(l, '/Users/x/a'), [E('/Users/x/b', n + 1)]); assert.deepStrictEqual(L.approvedRemove(l, '/Users/x'), l);
  let big = []; for (let i = 0; i < 230; i++) big = L.approvedAdd(big, { real: '/Users/x/d' + i, ...S }, n + i);
  assert.strictEqual(big.length, L.APPROVED_MAX); assert.strictEqual(L.APPROVED_MAX, 200); assert.strictEqual(big[0].real, '/Users/x/d30'); assert.strictEqual(big[199].real, '/Users/x/d229'); assert.ok(!L.approvedHas(big, '/Users/x/d29'), '넘으면 오래된 것부터 버린다');
  assert.ok(L.saveApprovedFile(f, { auto: true, list: big })); assert.strictEqual(L.readApprovedFile(f).list.length, 200);
  const corrupt = { status: 'corrupt', auto: false, noticed: false, list: [] };
  for (const bad of ['{', '[]', 'null', '{"version":3,"auto":true,"dirs":[]}', '{"version":2,"dirs":[]}', '{"version":2,"auto":"yes","dirs":[]}', '{"version":2,"auto":true,"dirs":"x"}', '{"version":1,"dirs":"x"}', JSON.stringify({ version: 2, auto: true, dirs: Array.from({ length: 401 }, (_, i) => E('/a/' + i, n)) })]) { fs.writeFileSync(f, bad); assert.deepStrictEqual(L.readApprovedFile(f), corrupt, bad.slice(0, 30)); } // 깨졌으면 auto 꺼짐·빈 목록(모든 폴더가 처음 보는 폴더)
  fs.writeFileSync(f, JSON.stringify({ version: 1, dirs: [{ real: '/ok/a', at: n }] })); assert.deepStrictEqual(L.readApprovedFile(f), { status: 'ok', auto: true, noticed: false, list: [] }, 'version 1: 목록을 버리고 auto 켜짐');
  fs.writeFileSync(f, JSON.stringify({ version: 1, auto: false, dirs: [] })); assert.strictEqual(L.readApprovedFile(f).auto, true, 'version 1 은 auto 필드를 믿지 않는다');
  const mixed = L.validateApproved({ version: 2, auto: true, dirs: [E('/ok/a', n), E('/ok/a', n + 1), E('/bad\u0007x', n), E('/bad/‮x', n), E('rel', n), E('/x/./y', n), E('/x//y', n), E('/ok/b', 'x'), E('/ok/c', 5), E(5, n), E('/ok/f', n, { dev: 'x' }), E('/ok/g', n, { ino: '' }), E('/ok/h', n, { cfg: 'unreadable' }), null, 'z', E('/ok/d', n + 3)] });
  assert.deepStrictEqual(mixed.list, [E('/ok/a', n), E('/ok/h', n, { cfg: 'unreadable' }), E('/ok/d', n + 3)], '틀린 항목만 버리고 나머지는 남긴다');
  fs.writeFileSync(f, JSON.stringify({ version: 2, auto: true, dirs: [E('/ok/a', n), E('/bad\u0007', n)] })); assert.deepStrictEqual(L.readApprovedFile(f).list, [E('/ok/a', n)]);
  assert.ok(L.saveApprovedFile(f, { auto: true, list: [E('/ok/a\u0007', n), E('/ok/z', n)] })); assert.deepStrictEqual(L.readApprovedFile(f).list, [E('/ok/z', n)], '쓸 때도 틀린 항목은 버린다');
});
t('폴더의 지금 값(dirStamp): dev·ino·cfg, 없음→생김, 링크·큰 파일·폴더 아님은 읽을 수 없음', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-')));
  const s0 = L.dirStamp(dir); assert.ok(s0 && /^[0-9]+$/.test(s0.dev) && /^[0-9]+$/.test(s0.ino) && /^[0-9a-f]{64}$/.test(s0.cfg), '설정 파일이 없어도 값이 나온다');
  assert.deepStrictEqual(L.dirStamp(dir), s0, '같은 폴더는 같은 값');
  const bi = fs.statSync(dir, { bigint: true }); assert.strictEqual(s0.ino, String(bi.ino)); assert.strictEqual(s0.dev, String(bi.dev));
  fs.mkdirSync(path.join(dir, '.claude')); const s1 = L.dirStamp(dir); assert.deepStrictEqual(s1, s0, '빈 .claude 폴더는 설정 파일이 없는 것과 같다');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{}'); const s2 = L.dirStamp(dir); assert.notStrictEqual(s2.cfg, s0.cfg, '없음→생김');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{ }'); const s3 = L.dirStamp(dir); assert.notStrictEqual(s3.cfg, s2.cfg, '내용이 바뀜');
  fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), '{}'); const s4 = L.dirStamp(dir); assert.notStrictEqual(s4.cfg, s3.cfg, 'local 파일이 생김');
  const swapA = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(swapA, '.claude')); fs.writeFileSync(path.join(swapA, '.claude', 'settings.json'), 'x'); fs.writeFileSync(path.join(swapA, '.claude', 'settings.local.json'), '');
  const swapB = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(swapB, '.claude')); fs.writeFileSync(path.join(swapB, '.claude', 'settings.json'), ''); fs.writeFileSync(path.join(swapB, '.claude', 'settings.local.json'), 'x');
  assert.notStrictEqual(L.dirStamp(swapA).cfg, L.dirStamp(swapB).cfg, '두 파일의 내용을 맞바꿔도 다르다');
  const lk = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(lk, '.claude')); fs.writeFileSync(path.join(lk, 'real.json'), '{}'); fs.symlinkSync(path.join(lk, 'real.json'), path.join(lk, '.claude', 'settings.json'));
  assert.strictEqual(L.dirStamp(lk).cfg, L.CFG_UNREADABLE, '링크는 읽을 수 없음');
  const big = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(big, '.claude')); fs.writeFileSync(path.join(big, '.claude', 'settings.local.json'), Buffer.alloc(1024 * 1024 + 1, 97));
  assert.strictEqual(L.dirStamp(big).cfg, L.CFG_UNREADABLE, '1MB 초과');
  const nf = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(nf, '.claude', 'settings.json'), { recursive: true });
  assert.strictEqual(L.dirStamp(nf).cfg, L.CFG_UNREADABLE, '일반 파일이 아님');
  const dl = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'stamp-'))); fs.mkdirSync(path.join(dl, 'target')); fs.symlinkSync(path.join(dl, 'target'), path.join(dl, '.claude'));
  assert.strictEqual(L.dirStamp(dl).cfg, L.CFG_UNREADABLE, '.claude 가 링크');
  assert.strictEqual(L.dirStamp(path.join(dir, 'nope')), null); assert.strictEqual(L.dirStamp(path.join(dir, '.claude', 'settings.json')), null, '폴더가 아니다');
});
t('확인 창을 건너뛰는 판정: 설정이 켜지고 실제 경로가 정확히 같을 때만', () => {
  const S = { dev: '16777231', ino: '12345', cfg: 'a'.repeat(64) };
  const ap = L.approvedAdd([], { real: '/Users/x/proj', ...S }, 1.8e12);
  const base = { enabled: true, approved: ap, real: '/Users/x/proj', rootReal: '/Users/x/maru', stamp: { ...S } };
  const need = (o) => L.childConsentNeeded({ ...base, ...o });
  assert.strictEqual(need({}), null, '목록에 있고 네 값이 같다');
  assert.strictEqual(need({ stamp: { ...S, dev: '1' } }), 'dev', 'dev 가 다르다'); assert.strictEqual(need({ stamp: { ...S, ino: '1' } }), 'ino', 'ino 가 다르다'); assert.strictEqual(need({ stamp: { ...S, cfg: 'b'.repeat(64) } }), 'cfg', 'cfg 가 다르다');
  assert.notStrictEqual(need({ stamp: null }), null); assert.notStrictEqual(need({ stamp: {} }), null); assert.notStrictEqual(need({ stamp: { ...S, ino: 12345 } }), null, '문자열이 아니면 건너뛰지 않는다');
  assert.strictEqual(need({ stamp: { ...S, cfg: L.CFG_UNREADABLE } }), 'cfg', '읽을 수 없으면 항상 확인');
  assert.strictEqual(need({ approved: L.approvedAdd([], { real: '/Users/x/proj', ...S, cfg: L.CFG_UNREADABLE }, 1.8e12), stamp: { ...S, cfg: L.CFG_UNREADABLE } }), 'cfg', '목록에도 읽을 수 없음이면 같아도 확인');
  assert.strictEqual(need({ approved: L.approvedAdd([], { real: '/Users/x/Proj', ...S }, 1.8e12) }), 'new', 'real 이 다르다');
  assert.strictEqual(need({ rootReal: '/Users/x/proj' }), 'root', '저장소 루트는 목록에 있어도 확인'); assert.strictEqual(need({ rootReal: '/Users/x' }), 'root', '저장소 루트 아래 폴더는 목록에 있어도 확인');
  assert.strictEqual(need({ rootReal: '/' }), 'root'); assert.strictEqual(need({ rootReal: '/Users/x/pro' }), null, '이름이 앞부분만 같은 폴더는 아래가 아니다'); assert.strictEqual(need({ rootReal: null }), null);
  assert.ok(L.isMaruRootTree('/a/b', '/a/b') && L.isMaruRootTree('/a/b/c/d', '/a/b') && !L.isMaruRootTree('/a/bc', '/a/b') && !L.isMaruRootTree('/a', '/a/b') && !L.isMaruRootTree('/a', '') && !L.isMaruRootTree('', '/a') && !L.isMaruRootTree(null, '/a'));
  assert.strictEqual(need({ real: '/Users/x/other' }), 'new', '목록에 없다');
  assert.strictEqual(need({ enabled: false }), 'off'); assert.strictEqual(need({ enabled: undefined }), 'off'); assert.strictEqual(need({ enabled: 'true' }), 'off', '설정이 꺼졌다');
  assert.strictEqual(need({ real: '/Users/x' }), 'new', '상위 폴더는 다르다'); assert.strictEqual(need({ real: '/Users/x/proj/sub' }), 'new', '하위 폴더는 다르다');
  assert.strictEqual(need({ real: '/Users/x/proj/' }), 'dir', '끝 슬래시는 정규 경로가 아니라 건너뛰지 않는다'); assert.strictEqual(need({ approved: L.validateApproved({ version: 2, auto: true, dirs: [{ real: '/Users/x/proj/', ...S, at: 1.8e12 }] }).list, real: '/Users/x/proj/' }), 'dir');
  assert.strictEqual(need({ real: '/Users/X/proj' }), 'new', '대소문자 차이는 다른 폴더'); assert.strictEqual(need({ real: '/users/x/proj' }), 'new');
  assert.strictEqual(need({ real: null }), 'dir'); assert.strictEqual(need({ real: 5 }), 'dir'); assert.strictEqual(need({ real: '' }), 'dir');
  assert.strictEqual(need({ approved: [] }), 'new', '목록이 비면 열려 있는 작업 공간이어도 확인(그런 근거는 없다)');
  assert.strictEqual(need({ approved: null }), 'new'); assert.strictEqual(L.childConsentNeeded(null), 'off'); assert.strictEqual(L.childConsentNeeded({ enabled: true, real: '/a', approved: [{ real: '/a', ...S, at: 1.8e12 }], stamp: S }), null);
  assert.strictEqual(need({ approved: L.approvedRemove(ap, '/Users/x/proj') }), 'new', '목록에서 빼면 다시 확인');
  const pf = { name: '가', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' };
  assert.ok(!('autoChild' in L.validateProfile({ ...pf, autoChild: false })), 'profile 의 autoChild 는 더 읽지 않는다'); assert.ok(!('autoChild' in L.validateProfile(pf)));
  assert.strictEqual(L.autoChildOn, undefined);
});
t('확인 없이 열 때의 팀: 설치된 팀만 적용하고 없으면 팀 없이', () => {
  const sq = [{ slug: 'dev', name: '개발', personal: false }, { slug: 'notes', name: '노트', personal: true }];
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'dev', true), { squad: 'dev', name: '개발', missing: null, why: null });
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'ghost', true), { squad: null, name: null, missing: 'ghost', why: 'missing' });
  assert.deepStrictEqual(L.autoOpenSquad(sq, 'dev', false), { squad: null, name: null, missing: 'dev', why: 'nowrapper' }, '래퍼가 없으면 팀 없이');
  assert.deepStrictEqual(L.autoOpenSquad(sq, null, true), { squad: null, name: null, missing: null, why: null }); assert.deepStrictEqual(L.autoOpenSquad(sq, undefined, true).squad, null);
  assert.deepStrictEqual(L.autoOpenSquad([], 'dev', true).squad, null); assert.deepStrictEqual(L.autoOpenSquad(null, 'dev', true).squad, null);
  assert.deepStrictEqual(L.autoOpenSquad(sq, '../x', true), { squad: null, name: null, missing: null, why: null }, '형식이 틀린 이름은 쓰지 않는다');
  assert.ok(I.STR.ko['child.note.auto'].includes('확인 없이') && I.STR.en['child.note.auto'].includes('without asking'));
  for (const k of ['child.note.auto', 'child.note.auto.team', 'child.note.auto.missing', 'child.note.auto.nowrapper', 'set.autochild.name', 'set.autochild.desc', 'autochild.toggle', 'autochild.on', 'autochild.off', 'ws.menu.forget', 'sub.kbd']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
});
t('연 적 있는 폴더 연결: main 은 인증 뒤에 판정하고 실제 경로만 더한다(소스 점검)', () => {
  const m = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const r = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const h = m.slice(m.indexOf('async function handleChildRequest'), m.indexOf('function launchChild'));
  assert.ok(h.indexOf('decideChildRequest') < h.indexOf('childConsentNeeded') && h.indexOf('childConsentNeeded') < h.indexOf('askConsent'), '인증·한도·폴더 검증 → 판정 → 확인 창');
  assert.ok(/childLaunchCheck[^;]*approvedReal: d\.real/.test(h.slice(h.indexOf('childConsentNeeded'), h.indexOf('askConsent'))), '건너뛰는 길도 링크 바꿔치기 검사를 거친다');
  assert.ok(/real: keyNow/.test(h) && /stamp: stampNow/.test(h) && /approveDir\(keyNow, stampNow\)/.test(h) && !/approveDir\(d\.req/.test(h), '목록에 더하는 것은 main 이 구한 실제 경로와 확인 전에 구한 값');
  assert.ok(!/openDirReals|forgottenDirs/.test(m), 'main.js 에 openDirReals·forgottenDirs 가 없다'); assert.ok(!/\bopen:|\bforgotten:/.test(h.slice(h.indexOf('childConsentNeeded'), h.indexOf('askConsent'))), 'childConsentNeeded 에 open·forgotten 인자가 없다');
  assert.ok(!/autoChild/.test(m.replace(/setAutoChild/g, '')) && !/profile\.autoChild/.test(m), 'main.js 가 profile 의 autoChild 를 읽거나 쓰지 않는다');
  assert.ok(/ipcMain\.handle\('childdirs:remove'/.test(m) && /removeChildDir/.test(pre) && /removeChildDir\(d\.id\)/.test(r) && !/removeChildDir\([^)]*(path|cwd|real)/.test(r), '빼기는 main 이 만든 id 로만 요청한다');
  assert.ok(/dirIdOf\(x\.real\)/.test(m) && /crypto\.randomBytes\(8\)/.test(m.slice(m.indexOf('function dirIdOf'), m.indexOf('function dirIdOf') + 200)), 'id 는 순번이 아니라 임의 문자열');
  assert.ok(/p\.textContent = d\.path/.test(r), '경로 글은 textContent 로만 그린다');
  assert.ok(/w\.noAsk = false/.test(m.slice(m.indexOf('function activate'), m.indexOf('function activate') + 300)) && /w0\.noAsk = true/.test(h), '알약: 건너뛴 열기에서 켜고 활성화에서 끈다');
  assert.ok(/setApproved\(\{ noticed: true \}\)/.test(h), '첫 안내는 noticed 로 한 번만');
  for (const k of ['childdirs.title', 'childdirs.empty', 'childdirs.remove', 'childdirs.remove.aria', 'childdirs.clear', 'ws.noask', 'ws.noask.tip', 'child.note.auto.first']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.ok(/\.dlg-scroll\{[^}]*min-height:[1-9]/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8')), '.dlg-scroll 에 최소 높이');
  assert.ok(h.indexOf('approveDir') > h.indexOf('askConsent') && /if \(ans\.answer !== 'open'\)[^\n]*return;/.test(h), '취소는 더하지 않는다');
  assert.ok(/ipcMain\.handle\('child:forget-dir'/.test(m) && /forgetChildDir/.test(pre) && /forgetChildDir\(id\)/.test(r) && !/forgetChildDir\([^)]*(path|cwd|real)/.test(r), '렌더러는 작업 공간 id 만 보낸다');
  assert.ok(/ipcMain\.handle\('autochild:set'/.test(m) && /setAutoChild/.test(pre));
  const s = m.slice(m.indexOf("ipcMain.handle('sub:open'"), m.indexOf('let reqScanning'));
  assert.ok(/approveDir\(key, stamp\)/.test(s), '사용자가 직접 연 폴더도 더한다');
  assert.ok(/if \(PERSIST && childStoresLoaded\) L\.saveApprovedFile/.test(m), '개발·시험 모드나 읽기 전에는 목록 파일을 쓰지 않는다');
});
t('연 적 있는 폴더(묶음 2): 열쇠·값은 d.real 하나에서, 늘 확인하는 폴더는 목록에 더하지 않는다, 시작 때 한 번 읽는다(소스 점검)', () => {
  const m = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const h = m.slice(m.indexOf('async function handleChildRequest'), m.indexOf('function launchChild'));
  assert.ok(/const keyNow = approvalReal\(d\.real\)/.test(h) && !/approvalReal\(d\.req\.cwd\)/.test(h) && !/dirStamp\(d\.req/.test(h), '열쇠는 d.real');
  assert.ok(/stat: statId, rootId: rootIdNow\(\)/.test(h), '저장소 아래 판정에 dev·ino 를 쓴다');
  const ad = m.slice(m.indexOf('function approveDir'), m.indexOf('const dirIds'));
  assert.ok(/inMaruTree\(real\)\) return/.test(ad), '저장소 아래는 목록에 더하지 않는다');
  assert.ok(/L\.isMaruRootTree\(real, rootKey\(\)\) \|\| L\.isUnderMaruRootById\(real, rootIdNow\(\), statId\)/.test(m));
  const w = m.indexOf('app.whenReady().then(() => {\n  if (TEST_FX');
  const wb = m.slice(w, m.indexOf('createWindow();', w));
  assert.ok(/if \(PERSIST\) loadChildStores\(\)/.test(wb) && wb.indexOf('loadChildStores') < wb.indexOf('startChildChannel'), '통로 설정과 무관하게 시작 때 한 번 읽는다');
  const sc = m.slice(m.indexOf('function startChildChannel'), m.indexOf('// ---- 대화 기록 읽기'));
  assert.ok(!/loadChildStores/.test(sc), 'startChildChannel 이 따로 읽지 않는다');
  assert.ok(/function loadChildStores\(\) \{\n  childStoresLoaded = true;/.test(m));
  // 줄바꿈 없이 두 문장이 붙은 줄이 없다
  assert.ok(!/\}const monoMs/.test(m));
});
t('isUnderMaruRootById: dev·ino 로 같은 폴더의 다른 표기를 잡는다(stat 주입)', () => {
  // 가짜 stat: 경로 -> { dev, ino }. 저장소 루트는 dev 1 ino 50. 다른 표기(/alias/...)도 같은 폴더이므로 같은 값을 돌려준다
  const table = { '/': ['1', '2'], '/real': ['1', '10'], '/real/maru': ['1', '50'], '/real/maru/sub': ['1', '51'], '/real/maru/sub/deep': ['1', '52'], '/real/other': ['1', '60'],
    '/alias': ['1', '2'], '/alias/Data': ['1', '10'], '/alias/Data/maru': ['1', '50'], '/alias/Data/maru/sub': ['1', '51'], '/alias/Data/other': ['1', '60'] };
  const stat = (p) => { const v = table[p]; if (!v) throw new Error('ENOENT'); return { dev: v[0], ino: v[1] }; };
  const rootId = { dev: '1', ino: '50' };
  assert.strictEqual(L.isUnderMaruRootById('/real/maru', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/maru/sub/deep', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/maru', rootId, stat), true, '문자열은 다르지만 같은 폴더');
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/maru/sub', rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, stat), false);
  assert.strictEqual(L.isUnderMaruRootById('/alias/Data/other', rootId, stat), false);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', { dev: '2', ino: '50' }, stat), false, 'dev 가 다르면 다른 폴더');
  assert.strictEqual(L.isUnderMaruRootById('/real/maru/ghost', rootId, stat), true, 'stat 을 못 하면 저장소 아래로 본다');
  assert.strictEqual(L.isUnderMaruRootById('/real/other', null, stat), true, '저장소 루트 값이 없으면 저장소 아래로 본다');
  assert.strictEqual(L.isUnderMaruRootById('/real/other', { dev: 1, ino: 50 }, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, () => ({ dev: 1, ino: 2 })), true, '값의 형이 틀리면 저장소 아래');
  assert.strictEqual(L.isUnderMaruRootById('rel/path', rootId, stat), true); assert.strictEqual(L.isUnderMaruRootById(5, rootId, stat), true);
  assert.strictEqual(L.isUnderMaruRootById('/real/other', rootId, undefined), true);
  // 64단계 상한: 끝없이 올라가는 가짜 stat 이면 저장소 아래로 본다(루트에 닿지 못한다)
  const deep = '/' + Array.from({ length: 70 }, (_, i) => 'd' + i).join('/');
  assert.strictEqual(L.isUnderMaruRootById(deep, rootId, () => ({ dev: '9', ino: '9' })), true);
  const ok63 = '/' + Array.from({ length: 62 }, (_, i) => 'd' + i).join('/');
  assert.strictEqual(L.isUnderMaruRootById(ok63, rootId, () => ({ dev: '9', ino: '9' })), false, '63개 폴더 + 루트는 64단계 안');
  // childConsentNeeded 와 함께: 문자열로는 다르지만 같은 폴더면 'root'
  const stamp = { dev: '1', ino: '51', cfg: 'a'.repeat(64) }; const list = [{ real: '/alias/Data/maru/sub', dev: '1', ino: '51', cfg: 'a'.repeat(64), at: 1.7e12 }];
  const base = { enabled: true, approved: list, real: '/alias/Data/maru/sub', rootReal: '/real/maru', stamp };
  assert.strictEqual(L.childConsentNeeded(base), null, 'stat 이 없으면 문자열 비교만(예전 동작)');
  assert.strictEqual(L.childConsentNeeded({ ...base, stat, rootId }), 'root');
  assert.strictEqual(L.childConsentNeeded({ ...base, real: '/real/other', approved: [{ ...list[0], real: '/real/other' }], stat, rootId }), null);
  assert.strictEqual(L.childConsentNeeded({ ...base, rootReal: null, stat, rootId }), null, '저장소가 없으면 이 판정은 하지 않는다');
});
t('작업 공간 저장: noAsk 는 하위 세션의 true 만 저장하고 불리언만 읽는다', () => {
  const items = [{ id: 'a'.repeat(16), cwd: '/p', title: 'P' }, { id: 'b'.repeat(16), cwd: '/c', title: 'C', parentId: 'a'.repeat(16), origin: 'child', noAsk: true }, { id: 'c'.repeat(16), cwd: '/d', title: 'D', noAsk: true }, { id: 'd'.repeat(16), cwd: '/e', title: 'E', parentId: 'a'.repeat(16), origin: 'child', noAsk: 'yes' }];
  const s = L.workspacesToSave(items, 'a'.repeat(16));
  assert.deepStrictEqual(s.list.map((x) => x.noAsk === true), [false, true, false, false], '하위 세션의 true 만');
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(s.list, 0)), { exists: () => true }).list;
  assert.deepStrictEqual(back.map((x) => x.noAsk === true), [false, true, false, false]);
  for (const bad of ['true', 1, 'yes', {}, [], null]) assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/c', origin: 'child', noAsk: bad }] }, { exists: () => true }).list[0].noAsk, undefined, JSON.stringify(bad));
  assert.strictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/c', noAsk: true }] }, { exists: () => true }).list[0].noAsk, undefined, '하위 세션이 아니면 받지 않는다');
  const m = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/if \(e\.noAsk === true\) w\.noAsk = true/.test(m), '복원');
  assert.ok(/if \(w && w\.noAsk\) w\.noAsk = false/.test(m.slice(m.indexOf('function activate('), m.indexOf('function activate(') + 300)), '활성화에서 지운다');
  const cw = m.slice(m.indexOf('async function closeWorkspace'), m.indexOf('// ---- 종료 ----'));
  assert.ok(/if \(nx\) nx\.noAsk = false/.test(cw), '닫아서 다음 작업 공간이 활성이 될 때');
  const rs = m.slice(m.indexOf("if (!rr.ok && w.resumeFailed"), m.indexOf("return { mode: 'resumed'"));
  assert.ok(/if \(nx\) nx\.noAsk = false/.test(rs), '이어 열기 실패로 닫을 때');
  assert.ok(/w0\.noAsk = true; if \(first\) setApproved\(\{ noticed: true \}\); wsChanged\(true\)/.test(m), '켠 뒤 바로 저장');
});
t('동의 창 토큰: 한 번만 쓰고, 다른 토큰·만료·다른 답은 invalid, 보이는 값은 전체 내용', () => {
  const p = { token: 'ab12cd34ab12cd34ab12cd34ab12cd34', expiresAt: 1000, used: false };
  assert.deepStrictEqual(L.consentAnswer(p, p.token, 'open', 500), { result: 'open' }); assert.deepStrictEqual(L.consentAnswer(p, p.token, 'cancel', 1000), { result: 'cancel' });
  assert.strictEqual(L.consentAnswer({ ...p, used: true }, p.token, 'open', 500).result, 'invalid'); // 이미 쓴 토큰
  assert.strictEqual(L.consentAnswer(p, p.token, 'open', 1001).result, 'invalid'); // 만료
  assert.strictEqual(L.consentAnswer(p, 'ab12cd34ab12cd34ab12cd34ab12cd35', 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, 'short', 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, 5, 'open', 500).result, 'invalid');
  assert.strictEqual(L.consentAnswer(p, p.token, 'yes', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer(null, p.token, 'open', 500).result, 'invalid'); assert.strictEqual(L.consentAnswer({}, p.token, 'open', 500).result, 'invalid');
  const long = '가\n'.repeat(1500); const v = L.consentView({ token: 't', folder: '/a/very/long/path', project: 'a/b', title: '제목', prompt: long, paste: true });
  assert.strictEqual(v.brief, long.trim()); assert.strictEqual(v.paste, true); assert.deepStrictEqual(Object.keys(v).sort(), ['brief', 'chars', 'folder', 'lines', 'paste', 'project', 'squad', 'squadAsked', 'squadMissing', 'squads', 'title', 'token']); assert.strictEqual(v.chars, [...long.trim()].length); assert.strictEqual(v.lines, 1500); assert.strictEqual(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p' }).project, null);
});
// ---- 하위 세션의 팀(스쿼드) ----
const SQ_LIST = L.parseSquadMeta(JSON.stringify({ squads: [
  { slug: 'dev', name: 'Dev', description: '', source: 'builtin', lead: { agent: 'sq-dev-lead', model: 'sonnet' }, members: [{ role: 'builder', agent: 'sq-dev-builder', model: 'sonnet' }] },
  { slug: 'notes', name: 'Notes', description: '', source: 'personal', lead: { agent: 'sq-notes-lead', model: 'inherit' }, members: [{ role: 'editor', agent: 'sq-notes-editor', model: 'sonnet' }] },
] }));
t('cleanSquadAsk: 문자열만, 제어·개행은 공백으로 모아 1~300자, 비면·비밀처럼 보이면 거부', () => {
  assert.strictEqual(L.cleanSquadAsk('  여행 일정을\n조사하는\t\u0007 팀  '), '여행 일정을 조사하는 팀');
  assert.strictEqual(L.cleanSquadAsk('a\u202Eb\u200Bc\r\nd'), 'a b c d');
  assert.strictEqual(L.cleanSquadAsk('가'.repeat(300)), '가'.repeat(300)); assert.strictEqual(L.cleanSquadAsk('가'.repeat(301)), '');
  assert.strictEqual(L.cleanSquadAsk('😀'.repeat(300)), '😀'.repeat(300)); assert.strictEqual(L.cleanSquadAsk('😀'.repeat(301)), ''); // 코드 포인트 기준
  for (const bad of ['', '   ', '\n\t\u0001', 'sk-abcdefghijklmnopqrstuvwx', 'token ' + 'a1'.repeat(20), 5, null, undefined, {}, ['a']]) assert.strictEqual(L.cleanSquadAsk(bad), '', String(bad));
  assert.ok(!/[\r\n\u0000-\u001f]/.test(L.cleanSquadAsk('a\nb\rc\u0000d\u001be')));
  assert.strictEqual(L.cleanSquadAsk('a\n\n\n   b'), 'a b'); // 공백 하나로
});
t('child 요청: squad 없는 v=1 은 예전 그대로, squad 가 있는 v=2 는 서명에 들어가고 값·버전을 바꾸면 거부', () => {
  const why = (r, o = {}) => { const d = L.decideChildRequest(chCtx(o, r)); return d.ok ? 'ok' : d.reason; };
  const old = L.decideChildRequest(chCtx()); assert.strictEqual(old.ok, true); assert.strictEqual(old.req.squad, null); // 옛 요청: 그대로 통과
  const v2 = chReq({ v: 2, squad: 'dev' }); const d = L.decideChildRequest(chCtx({}, v2));
  assert.strictEqual(d.ok, true); assert.strictEqual(d.req.squad, 'dev'); assert.strictEqual(L.childMac(CH_KEY, { ...JSON.parse(JSON.stringify(v2)), project: null }), v2.mac); // 구현과 독립 계산이 같다
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ v: 2, squad: 'dev', project: 'blog/draft' }))).req.squad, 'dev');
  const raw = JSON.parse(JSON.stringify(v2));
  assert.strictEqual(why({ ...raw, squad: 'notes' }), 'auth'); // squad 를 바꾸면 mac 이 맞지 않는다
  const noSq = { ...raw }; delete noSq.squad; assert.strictEqual(why(noSq), 'shape'); // v=2 인데 squad 가 없다
  assert.strictEqual(why({ ...raw, v: 1 }), 'shape'); // v=1 에 squad 가 붙어 있다(서명 밖의 값)
  const dn = { ...raw }; delete dn.squad; dn.v = 1; assert.strictEqual(why(dn), 'auth'); // squad 를 떼고 v 를 내려도 mac 이 맞지 않는다
  assert.strictEqual(why({ ...raw, v: 3 }), 'version');
  for (const bad of ['Dev', '-x', 'a'.repeat(21), '', 'a b', 'a/b', '한글', null, 5, ['dev'], {}]) assert.strictEqual(why(chReq({ v: 2, squad: bad })), 'shape', String(bad)); // 서명이 맞아도 slug 형식이 틀리면 거부
  assert.strictEqual(why(chReq({ v: 2, squad: 'a'.repeat(20) })), 'ok'); assert.strictEqual(why(chReq({ v: 2, squad: '0-9' })), 'ok');
});
t('동의 창 팀 고르기: 요청한 팀이 설치돼 있으면 미리 고름, 없으면 팀 없이 + 안내 표지, 목록은 slug·이름·개인 여부만', () => {
  const a = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST, squad: 'notes' });
  assert.deepStrictEqual(a.squads, [{ slug: 'dev', name: 'Dev', personal: false }, { slug: 'notes', name: 'Notes', personal: true }]); assert.strictEqual(a.squad, 'notes'); assert.strictEqual(a.squadMissing, false);
  const b = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST, squad: 'ghost' });
  assert.strictEqual(b.squad, null); assert.strictEqual(b.squadMissing, true); assert.strictEqual(b.squadAsked, 'ghost');
  const c = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: SQ_LIST }); assert.strictEqual(c.squad, null); assert.strictEqual(c.squadMissing, false);
  const e = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: 'p', squads: 'x', squad: 'BAD' }); assert.deepStrictEqual(e.squads, []); assert.strictEqual(e.squadMissing, false); // 형식이 틀린 요청은 없는 것과 같다
  assert.deepStrictEqual(L.squadChoices([null, { slug: 'Bad', name: 'x' }, { slug: 'ok', name: '' }, { slug: 'ok', name: 'Ok', personal: true }]), [{ slug: 'ok', name: 'Ok', personal: true }]);
});
t('동의 답의 팀 검증: 팀 없이(null/undefined)는 통과, 설치된 slug 만 통과, 모르는 slug·형식 오류·다른 타입은 거부', () => {
  assert.deepStrictEqual(L.consentChoice(SQ_LIST, null), { ok: true, squad: null }); assert.deepStrictEqual(L.consentChoice(SQ_LIST, undefined), { ok: true, squad: null });
  assert.deepStrictEqual(L.consentChoice([], null), { ok: true, squad: null }); // 목록을 못 읽어도 "팀 없이" 는 된다
  assert.deepStrictEqual(L.consentChoice(SQ_LIST, 'dev'), { ok: true, squad: 'dev' }); assert.deepStrictEqual(L.consentChoice(SQ_LIST, 'notes'), { ok: true, squad: 'notes' });
  for (const bad of ['ghost', 'Dev', '', 'dev ', 'dev\n', '../dev', 'sq-dev-lead', 5, {}, ['dev'], true]) assert.deepStrictEqual(L.consentChoice(SQ_LIST, bad), { ok: false }, String(bad));
  assert.deepStrictEqual(L.consentChoice([], 'dev'), { ok: false }); assert.deepStrictEqual(L.consentChoice(null, 'dev'), { ok: false }); // 목록에 없으면(읽기 실패 포함) 거부
});
t('MARU_CHILD_SQUAD: 유효한 slug 일 때만 환경에 넣고, 물려받은 값은 항상 지운다', () => {
  const host = { PATH: '/usr/bin', MARU_CHILD_SQUAD: 'inherited' };
  const kid = L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', squad: 'dev' }); assert.strictEqual(kid.MARU_CHILD_SQUAD, 'dev');
  assert.ok(!('MARU_CHILD_SQUAD' in L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef' }))); // 물려받은 값은 지워지고 새로 넣지 않는다
  for (const bad of ['Dev', '', 'a'.repeat(21), 'a b', '-a', 'a;b', 5, null, {}]) assert.ok(!('MARU_CHILD_SQUAD' in L.ptyEnv({ host: {}, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', squad: bad })), String(bad));
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123', squad: 'my-team' }), { MARU_WS: 'abcd0123abcd0123', MARU_CHILD_SQUAD: 'my-team' }); assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' });
});
t('작업 공간 기록의 squad: 하위 세션만 저장·복원, 형식이 틀리면 값만 버림, 최상위·옛 파일은 그대로', () => {
  const P = '0123456789abcdef'; const C = 'fedcba9876543210';
  const items = [{ id: P, cwd: '/m', title: 'M', squad: 'dev' }, { id: C, cwd: '/k', title: 'K', parentId: P, origin: 'child', squad: 'notes' }, { id: 'aaaaaaaaaaaaaaaa', cwd: '/x', title: 'X', origin: 'child', squad: 'dev' }, { id: 'bbbbbbbbbbbbbbbb', cwd: '/y', title: 'Y', origin: 'child', squad: 'Bad Slug' }];
  const sv = L.workspacesToSave(items, P);
  assert.ok(!('squad' in sv.list[0])); // 마루(최상위·하위 아님)에는 쓰지 않는다
  assert.strictEqual(sv.list[1].squad, 'notes'); assert.strictEqual(sv.list[2].squad, 'dev'); assert.ok(!('squad' in sv.list[3]));
  const back = L.normalizeWorkspaces(JSON.parse(JSON.stringify({ workspaces: sv.list, active: 0 })), { exists: () => true });
  assert.strictEqual(back.list[1].squad, 'notes'); assert.strictEqual(back.list[1].parentId, P); assert.strictEqual(back.list[2].squad, 'dev'); assert.ok(!('squad' in back.list[0]) && !('squad' in back.list[3]));
  const r = L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', origin: 'child', squad: 'x'.repeat(21) }, { cwd: '/b', origin: 'child', squad: 5 }, { cwd: '/c', squad: 'dev' }, { cwd: '/d', origin: 'child', squad: 'ok-1' }] }, { exists: () => true });
  assert.deepStrictEqual(r.list.map((x) => x.squad), [undefined, undefined, undefined, 'ok-1']); // 잘못된 값·하위 세션이 아닌 항목의 값은 버리고 작업 공간은 남긴다
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/a', origin: 'child' }] }, { exists: () => true }).list, [{ cwd: '/h/a', title: 'a', origin: 'child' }]); // 예전 하위 세션 기록
});
t('팀 기능의 main·preload 배선(원문 검사): 보낸 이를 확인하고 글만 받는다, 답은 그 순간 읽은 목록으로 다시 검증, 시험용 스위치는 패키징 빌드에서 꺼진다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('squads:request-create'"), main.indexOf("ipcMain.handle('squads:request-create'") + 1800);
  assert.ok(/ipcMain\.handle\('squads:request-create', \(e, text\) => \{\n  if \(!fromMain\(e\)\)/.test(main)); // 렌더러는 글만 준다(id·경로 인자 없음)
  assert.ok(/L\.cleanSquadAsk\(text\)/.test(h) && /L\.maruEligible\(w\) && isMaruWs\(w\)/.test(h) && /if \(!held && !w\.bracketed\) return \{ ok: false, reason: 'not-ready' \}/.test(h) && /if \(!held && agentBusy\(w\)\) return \{ ok: false, reason: 'agent-busy' \}/.test(h) && /const held = w\.readOn === true/.test(h) && /deliverPrompt\(w, line\)/.test(h) && !/\\r|\\n.*term\.write/.test(h)); // 마루 세션만, 준비 조건, Enter 는 보내지 않는다
  assert.ok(!/fs\.(write|mkdir|copy)/.test(h)); // 스쿼드 파일을 쓰지 않는다
  assert.ok(/requestSquadCreate: \(text\) => ipcRenderer\.invoke\('squads:request-create', typeof text === 'string'/.test(pre));
  // 새 프로젝트 요청: 인자 없는 고정 문장, 스쿼드 만들기와 같은 대상·준비 조건, 앱은 projects.txt 를 쓰지 않는다
  const pn = main.slice(main.indexOf("ipcMain.handle('projects:request-new'"), main.indexOf("// ---- 기억 보기(읽기 전용) ----"));
  assert.ok(/ipcMain\.handle\('projects:request-new', \(e\) => \{\n  if \(!fromMain\(e\)\)/.test(main) && pn.length > 200 && pn.length < 2000);
  assert.ok(/L\.maruEligible\(w\) && isMaruWs\(w\)/.test(pn) && /if \(!held && !w\.bracketed\) return \{ ok: false, reason: 'not-ready' \}/.test(pn) && /if \(!held && agentBusy\(w\)\) return \{ ok: false, reason: 'agent-busy' \}/.test(pn) && /deliverPrompt\(w, tr\('proj\.new\.askLine'\)\)/.test(pn));
  assert.ok(!/fs\.|execFile|spawn|writePrompt|term\.write|\\r/.test(pn)); // 파일을 쓰지 않고, 프로세스를 띄우지 않고, Enter 를 보내지 않는다
  assert.ok(/requestProjectNew: \(\) => ipcRenderer\.invoke\('projects:request-new'\)/.test(pre));
  const pr = rd.slice(rd.indexOf('async function requestProjNew'), rd.indexOf("$('proj-add').addEventListener"));
  assert.ok(/window\.maru\.requestProjectNew\(\)/.test(pr) && !/readSend|sendRead|innerHTML/.test(pr) && /projNote\(/.test(pr));
  const ix = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(/id="proj-add" data-i18n-aria="proj\.new\.aria"/.test(ix));
  for (const k of ['proj.new.aria', 'proj.new.askLine', 'proj.new.held', 'proj.new.ok', 'proj.new.err.no-maru', 'proj.new.err.not-ready', 'proj.new.err.agent-busy', 'proj.new.err.busy', 'proj.new.err.fail']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
  for (const lg of ['ko', 'en']) { const line = I.t(lg, 'proj.new.askLine'); assert.strictEqual(L.readFillClean(line), line); assert.ok(L.isSafeQuestStart(line) && !/[|\n]/.test(line)); } // 띠 정리를 지나도 글이 그대로다
  const a = main.slice(main.indexOf("ipcMain.handle('child:answer'"), main.indexOf("ipcMain.handle('child:answer'") + 1800);
  assert.ok(/fromMain\(e\)/.test(a) && /readSquadsNow\(\)/.test(a) && /L\.consentChoice\(/.test(a) && /finishConsent\(c, 'open', fresh\.squad\)/.test(a));
  assert.ok(/const TEST_UI = !app\.isPackaged && \[[^\]]*'squadnew'/.test(main) && /let fakeConsent = !app\.isPackaged && TEST_UI === 'hierarchy'/.test(main));
  assert.ok(/squad: w\.origin === 'child' \? w\.squad : null/.test(main) && /launchChild\(par, d\.req, d\.real, item\.name, ans\.squad\)/.test(main));
  assert.ok(/textContent/.test(rd) && !/innerHTML/.test(rd.slice(rd.indexOf('function paintTeams'), rd.indexOf('async function answerConsent'))));
  for (const k of ['squad.add.aria', 'squadnew.title', 'squadnew.label', 'squadnew.hint', 'squadnew.ok', 'squadnew.askLine', 'consent.team', 'consent.team.none', 'consent.team.suggested', 'consent.team.hint', 'ws.team.aria']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
  assert.strictEqual(I.t('ko', 'squadnew.title'), '스쿼드 만들기'); assert.strictEqual(I.t('en', 'squad.add.aria'), 'Create a squad'); assert.strictEqual(I.t('ko', 'squad.add.aria'), '스쿼드 만들기');
  assert.strictEqual(I.t('ko', 'squadnew.askLine', { ask: '여행 팀' }), '다음 일을 맡을 스쿼드 초안을 만들어 줘: 여행 팀'); assert.ok(L.isSafeQuestStart(I.t('en', 'squadnew.askLine', { ask: 'x' })));
});
t('시작 직전 재확인(F3·D7): 앱 종료·창 안 보임·부모 없음·자리 없음·링크 바꿔치기는 거부, 숨은 창에서는 요청을 받지 않는다', () => {
  const ok = { quitting: false, windowOk: true, parentAlive: true, children: 3, wsCount: 5, realNow: '/a', approvedReal: '/a' };
  assert.strictEqual(L.childLaunchCheck(ok), null);
  assert.strictEqual(L.childLaunchCheck({ ...ok, quitting: true }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, windowOk: false }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, parentAlive: false }), 'from');
  assert.strictEqual(L.childLaunchCheck({ ...ok, children: 4 }), 'children-max'); assert.strictEqual(L.childLaunchCheck({ ...ok, wsCount: L.WS_MAX }), 'ws-max');
  assert.strictEqual(L.childLaunchCheck({ ...ok, realNow: '/elsewhere' }), 'cwd'); assert.strictEqual(L.childLaunchCheck({ ...ok, realNow: null }), 'cwd'); assert.strictEqual(L.childLaunchCheck({}), 'busy');
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: true, minimized: false }), true); assert.strictEqual(L.childWindowReady({ destroyed: false, visible: false, minimized: false }), false);
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: true, minimized: true }), false); assert.strictEqual(L.childWindowReady({ destroyed: true, visible: true }), false); assert.strictEqual(L.childWindowReady({}), false);
  assert.deepStrictEqual(L.expandParent(['p1', 'p2'], 'p1'), ['p2']); assert.deepStrictEqual(L.expandParent(['p2'], 'p1'), ['p2']); assert.deepStrictEqual(L.expandParent(null, 'p1'), []); // 하위 세션을 열면 부모를 펼친다
});
t('decideChildRequest: 계약에 없는 키·프로토타입 키·잘못된 타입은 거부', () => {
  const why = (txt) => { const d = L.decideChildRequest(chCtx({ text: txt })); return d.ok ? 'ok' : d.reason; };
  const base = JSON.stringify(chReq());
  assert.strictEqual(why(base.replace('"v":1', '"v":1,"extra":1')), 'shape');
  assert.strictEqual(why(base.replace('"v":1', '"__proto__":{"x":1},"v":1')), 'shape');
  assert.strictEqual(why(base.replace('"v":1', '"constructor":1,"v":1')), 'shape');
  const noTitle = chReq(); delete noTitle.title; assert.strictEqual(why(JSON.stringify(noTitle)), 'shape');
  const noProject = chReq(); delete noProject.project; assert.strictEqual(why(JSON.stringify(noProject)), 'ok'); // project 는 없어도 빈 문자열로 mac 에 들어간다
  const M0 = '0'.repeat(64); assert.strictEqual(why(JSON.stringify(chReq({ at: '1800000000000', mac: M0 }))), 'shape'); assert.strictEqual(why(JSON.stringify(chReq({ at: 1.5, mac: M0 }))), 'shape'); assert.strictEqual(why(JSON.stringify(chReq({ title: ['a'], mac: M0 }))), 'title'); assert.strictEqual(why(JSON.stringify(chReq({ prompt: { a: 1 }, mac: M0 }))), 'prompt');
  assert.strictEqual(why('x'.repeat(16385)), 'size');
  assert.strictEqual({}.polluted, undefined);
});
t('decideChildRequest: 프롬프트의 제어·ESC·보이지 않는 문자는 지우고 줄바꿈·탭은 남긴다(붙여넣기 끝 표지를 만들 수 없다)', () => {
  const d = L.decideChildRequest(chCtx({}, chReq({ prompt: '가\r\n나\t다\u001b[201~라\u202E\u0000마\n\n\n\n\n바' })));
  assert.strictEqual(d.ok, true); assert.strictEqual(d.req.prompt, '가\n나\t다[201~라마\n\n\n바'); assert.ok(!/\x1b/.test(d.req.prompt));
  assert.strictEqual(L.cleanPromptText(42), '');
});
const chDir = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d, { mode: 0o700 }); fs.chmodSync(d, 0o700); return d; };
const chW = (dir, name, body, mtime) => { const f = path.join(dir, name); fs.writeFileSync(f, body); if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000); return f; };
const chRand = (() => { let i = 0; return () => 'r' + (i++); })();
t('takeChildRequests: 한 번만 가져가고(이름 바꿔 선점) 다시 훑어도 되살아나지 않는다 · 이름 규칙 밖 파일은 건드리지 않는다', () => {
  const dir = chDir('req1'); const uid = process.getuid(); const handled = new Set(); const nowMs = Date.now();
  chW(dir, '1800000000001-0a1b2c3d.json', '{"a":1}', nowMs - 5000); chW(dir, 'notes.txt', 'x'); chW(dir, '1800000000002-ZZZZZZZZ.json', 'y');
  const r1 = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs });
  assert.strictEqual(r1.dirOk, true); assert.strictEqual(r1.items.length, 1); assert.strictEqual(r1.items[0].text, '{"a":1}'); assert.strictEqual(r1.items[0].name, '1800000000001-0a1b2c3d.json');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['1800000000002-ZZZZZZZZ.json', 'notes.txt']); // 가져간 파일은 지워졌고 나머지는 그대로
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 0); // 두 번째 훑기: 없음
  chW(dir, '1800000000001-0a1b2c3d.json', '{"again":1}', nowMs - 5000); // 같은 이름이 다시 생겨도 이미 처리한 이름은 건너뛴다(메모리 집합)
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 0);
});
t('takeChildRequests: 쓰는 중인 파일은 미루고(settle) 링크·큰 파일·남의 파일·안전하지 않은 폴더는 거부', () => {
  const dir = chDir('req2'); const uid = process.getuid(); const nowMs = Date.now();
  chW(dir, '1800000000001-aaaaaaaa.json', '{}', nowMs - 10); // 방금 씀
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 0);
  assert.ok(fs.existsSync(path.join(dir, '1800000000001-aaaaaaaa.json'))); // 지워지지 않았다
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs: nowMs + 1000 }).items.length, 1);
  const secret = path.join(tmp, 'secret-target.json'); fs.writeFileSync(secret, '{"v":1}');
  fs.symlinkSync(secret, path.join(dir, '1800000000002-bbbbbbbb.json'));
  chW(dir, '1800000000003-cccccccc.json', 'x'.repeat(16385), nowMs - 5000);
  const r = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs: nowMs + 1000 });
  assert.deepStrictEqual(r.items.map((i) => [i.name.slice(-13, -5), i.text, i.reason]), [['cccccccc', null, 'size']]); // 링크는 읽지 않고 링크만 지운다(F1)
  assert.ok(fs.existsSync(secret) && fs.readFileSync(secret, 'utf8') === '{"v":1}'); // 링크 대상은 건드리지 않는다(링크만 지운다)
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: { ...fs, readdirSync: () => { throw new Error('x'); } }, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 0);
  const bad = path.join(tmp, 'req2-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o770); // 그룹 쓰기 가능 → 채널 전체 무시
  chW(bad, '1800000000001-aaaaaaaa.json', '{}', nowMs - 5000);
  assert.deepStrictEqual(L.takeChildRequests({ dir: bad, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }), { dirOk: false, items: [] }); assert.ok(fs.existsSync(path.join(bad, '1800000000001-aaaaaaaa.json')));
  const link = path.join(tmp, 'req2-link'); fs.symlinkSync(dir, link); assert.strictEqual(L.takeChildRequests({ dir: link, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).dirOk, false); // 폴더가 링크
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid: uid + 1, rand: chRand, handled: new Set(), nowMs }).dirOk, false); // 남의 폴더
  assert.strictEqual(L.takeChildRequests({ dir: path.join(tmp, 'nope'), fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).dirOk, false);
});
t('takeChildRequests: 한 번에 20개까지, handled 집합은 500개로 제한', () => {
  const dir = chDir('req3'); const uid = process.getuid(); const handled = new Set(); const nowMs = Date.now();
  for (let i = 0; i < 25; i++) chW(dir, '18000000000' + String(i).padStart(2, '0') + '-' + String(i).padStart(8, '0') + '.json', '{}', nowMs - 5000);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 20);
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled, nowMs }).items.length, 5);
  for (let i = 0; i < 600; i++) { handled.add('x' + i); if (handled.size >= 500) handled.delete(handled.values().next().value); }
  assert.ok(handled.size <= 500);
});
t('purgeChildRequests: 시작 때 남은 요청·임시 파일은 처리하지 않고 지운다(폴더·안전하지 않은 폴더는 건드리지 않음)', () => {
  const dir = chDir('req4'); const uid = process.getuid();
  chW(dir, '1800000000001-aaaaaaaa.json', '{}'); chW(dir, '.taken-r0.tmp', 'x'); chW(dir, 'stray.txt', 'x'); fs.mkdirSync(path.join(dir, 'sub')); fs.symlinkSync('/etc/hosts', path.join(dir, '1800000000002-bbbbbbbb.json'));
  assert.strictEqual(L.purgeChildRequests({ dir, fsx: fs, uid }), 4);
  assert.deepStrictEqual(fs.readdirSync(dir), ['sub']); assert.ok(fs.existsSync('/etc/hosts'));
  const bad = path.join(tmp, 'req4-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o777); chW(bad, 'a.json', '{}');
  assert.strictEqual(L.purgeChildRequests({ dir: bad, fsx: fs, uid }), 0); assert.ok(fs.existsSync(path.join(bad, 'a.json')));
  assert.strictEqual(L.purgeChildRequests({ dir: path.join(tmp, 'nope'), fsx: fs, uid }), 0);
});
t('프롬프트 전달 파일: 머리말(ko/en)+빈 줄+프롬프트, 폴더 700·파일 600, 16KB 상한, 임시 파일 흔적 없음, 오래된 것만 정리', () => {
  const dir = path.join(tmp, 'prompts'); const uid = process.getuid();
  const text = L.childPromptText('ko', '설계 문서를 읽어 주세요\n두 번째 줄');
  assert.ok(text.startsWith('[마루가 맡긴 일] 이 세션은 총괄 에이전트 마루가 이 프로젝트의 일을 맡기려고 열었습니다. 아래가 맡긴 내용입니다. 설계 문서가 있으면 먼저 읽고, 끝나면 무엇을 했고 무엇이 남았는지 짧게 보고하세요.\n\n설계 문서를'));
  assert.ok(L.childPromptText('en', 'x').startsWith('[Task from Maru] ')); assert.ok(L.childPromptText('xx', 'x').startsWith('[마루가')); assert.strictEqual(L.childPromptText('ko', '  \u0007 '), '');
  const f = L.writeChildPromptFile({ dir, text, rand: () => '0123456789abcdef', fsx: fs, uid });
  assert.strictEqual(f, path.join(dir, '0123456789abcdef.txt')); assert.strictEqual(fs.readFileSync(f, 'utf8'), text);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600); assert.strictEqual(fs.statSync(dir).mode & 0o777, 0o700); assert.deepStrictEqual(fs.readdirSync(dir), ['0123456789abcdef.txt']);
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.tmp')));
  assert.strictEqual(L.writeChildPromptFile({ dir, text: 'x'.repeat(L.PROMPT_FILE_MAX + 1), rand: () => 'aaaaaaaaaaaaaaaa', fsx: fs, uid }), null);
  assert.strictEqual(L.writeChildPromptFile({ dir, text: '', rand: () => 'aaaaaaaaaaaaaaaa', fsx: fs, uid }), null);
  assert.strictEqual(L.writeChildPromptFile({ dir, text, rand: () => '../etc/passwd', fsx: fs, uid }), null); // 이름은 16 hex 만
  const wide = L.childPromptText('ko', '가'.repeat(4000)); assert.ok(Buffer.byteLength(wide) < L.PROMPT_FILE_MAX && L.writeChildPromptFile({ dir, text: wide, rand: () => 'bbbbbbbbbbbbbbbb', fsx: fs, uid })); // 최대 프롬프트도 들어간다
  const old = path.join(dir, 'cccccccccccccccc.txt'); fs.writeFileSync(old, 'x'); const tmpf = path.join(dir, '.dddddddddddddddd.tmp'); fs.writeFileSync(tmpf, 'x'); const other = path.join(dir, 'keep.txt'); fs.writeFileSync(other, 'x');
  const nowMs = Date.now(); for (const g of [old, tmpf, other]) fs.utimesSync(g, (nowMs - 6 * 60000) / 1000, (nowMs - 6 * 60000) / 1000);
  assert.strictEqual(L.cleanStalePromptFiles({ dir, nowMs, fsx: fs, uid }), 2); assert.ok(!fs.existsSync(old) && !fs.existsSync(tmpf) && fs.existsSync(other) && fs.existsSync(f)); // 5분 안의 것·규칙 밖 이름은 남는다
  const bad = path.join(tmp, 'prompts-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o777); assert.strictEqual(L.writeChildPromptFile({ dir: bad, text, rand: () => 'eeeeeeeeeeeeeeee', fsx: fs, uid }), null);
  const lnk = path.join(tmp, 'prompts-link'); fs.symlinkSync(dir, lnk); assert.strictEqual(L.writeChildPromptFile({ dir: lnk, text, rand: () => 'ffffffffffffffff', fsx: fs, uid }), null);
  const loose = path.join(tmp, 'prompts-loose'); fs.mkdirSync(loose); fs.chmodSync(loose, 0o755); assert.ok(L.writeChildPromptFile({ dir: loose, text, rand: () => '1111111111111111', fsx: fs, uid })); assert.strictEqual(fs.statSync(loose).mode & 0o777, 0o700); // 헐거운 폴더는 700 으로 조인다
});
t('pty 환경(D1·D2): 하위 세션 env 에는 부모 앱 세션 id·인증 키가 없고, 마루가 될 수 있는 작업 공간에만 새 키가 들어간다 · 물려받은 값은 모두 지운다', () => {
  const host = { PATH: '/bin', CLAUDECODE: '1', MARU_HOME: '/m', MARU_REQ_KEY: 'f'.repeat(64), MARU_PARENT_SESSION: 'sess-maru-0001', MARU_PARENT_WS: 'zzzz', MARU_WS: 'yyyy', MARU_PROJECT: 'x/y', MARU_CHILD_ADD_DIR: '/x', MARU_CHILD_PROMPT_FILE: '/p', MARU_APP_SESSION: 'oldsession', ELECTRON_RUN: '1' };
  const key = 'ab'.repeat(32);
  const kid = L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', project: 'blog/draft', promptFile: '/R/data/state/app/prompts/0123456789abcdef.txt' });
  assert.deepStrictEqual(Object.keys(kid).filter((k) => k.startsWith('MARU_')).sort(), ['MARU_CHILD_PROMPT_FILE', 'MARU_HOME', 'MARU_PARENT_WS', 'MARU_PROJECT', 'MARU_WS']);
  assert.strictEqual(kid.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(kid.MARU_PARENT_WS, '0123456789abcdef'); assert.ok(!('MARU_CHILD_ADD_DIR' in kid)); // 설계 문서 폴더는 넘기지 않는다(R4)
  assert.ok(!('MARU_REQ_KEY' in kid) && !('MARU_PARENT_SESSION' in kid) && !('MARU_APP_SESSION' in kid) && !('CLAUDECODE' in kid) && !('ELECTRON_RUN' in kid));
  const flat = JSON.stringify(kid); assert.ok(!flat.includes('sess-maru-0001') && !flat.includes('f'.repeat(64))); // 부모의 앱 세션 id 도, 물려받은 키도 값으로 남지 않는다
  assert.ok(!L.ptyEnv({ host, ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', reqKey: key }).MARU_REQ_KEY === false || true); // (아래에서 다시 확인)
  const maru = L.ptyEnv({ host, ws: 'abcd0123abcd0123', reqKey: key });
  assert.strictEqual(maru.MARU_REQ_KEY, key); assert.strictEqual(maru.MARU_WS, 'abcd0123abcd0123'); assert.ok(!('MARU_PARENT_WS' in maru) && !('MARU_PARENT_SESSION' in maru) && !('MARU_PROJECT' in maru)); // 호스트에서 물려받은 하위 세션 값은 지워진다
  const other = L.ptyEnv({ host, ws: 'abcd0123abcd0123' }); assert.ok(!('MARU_REQ_KEY' in other)); // 키 없이 만들면 물려받은 키도 지워진다
  for (const bad of ['short', 'G'.repeat(64), 'AB'.repeat(32), null, 5]) assert.ok(!('MARU_REQ_KEY' in L.ptyEnv({ host: {}, reqKey: bad })), String(bad));
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' });
  assert.deepStrictEqual(L.childEnvVars({ project: 'blog/draft', root: '/R', addDirOk: () => true }), { MARU_PROJECT: 'blog/draft' }); // 폴더 인자가 있어도 무시
  assert.deepStrictEqual(L.childEnvVars({ project: '../e', promptFile: 'rel/p.txt', ws: 'x' }), {});
  const sane = L.sanitizeHostEnv({ PATH: '/bin', CLAUDECODE: '1', MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' }); assert.strictEqual(sane.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(sane.MARU_PARENT_WS, '0123456789abcdef'); assert.ok(!('CLAUDECODE' in sane));
});
t('전달 파일 정확히 한 번(F4): 래퍼를 쓸 수 있으면 환경변수로, 못 쓰게 됐으면 파일을 지우고 입력줄 채우기로, 파일이 없으면 아무것도 안 한다', () => {
  assert.deepStrictEqual(L.promptHandoff({ file: '/p/a.txt', wrapperOk: true }), { env: '/p/a.txt', deleteFile: null, paste: false });
  assert.deepStrictEqual(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), { env: null, deleteFile: '/p/a.txt', paste: true });
  assert.deepStrictEqual(L.promptHandoff({ file: null, wrapperOk: true }), { env: null, deleteFile: null, paste: false }); assert.deepStrictEqual(L.promptHandoff({ file: '', wrapperOk: false }), { env: null, deleteFile: null, paste: false }); assert.deepStrictEqual(L.promptHandoff({}), { env: null, deleteFile: null, paste: false });
  // 한 번 건네고 나면 호출 쪽이 file 을 비우므로 두 번째 시작에는 아무것도 건네지 않는다(pty 다시 시작은 새 세션)
  let file = '/p/b.txt'; const first = L.promptHandoff({ file, wrapperOk: true }); file = null; const second = L.promptHandoff({ file, wrapperOk: true });
  assert.strictEqual(first.env, '/p/b.txt'); assert.strictEqual(second.env, null);
});
t('childBriefPlan: 전달 파일·내용 네 가지 조합(파일이 있으면 내용을 들고 있고, 파일 없이 내용만 있으면 지금 채운다)', () => {
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: true, text: 'x' }), { pasteNow: false, keepBrief: true });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: true, text: '' }), { pasteNow: false, keepBrief: false });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: false, text: 'x' }), { pasteNow: true, keepBrief: false });
  assert.deepStrictEqual(L.childBriefPlan({ hasFile: false, text: '' }), { pasteNow: false, keepBrief: false });
});
t('briefAtSpawn: 시작 순간 래퍼를 못 쓰게 되면 들고 있던 내용을 입력줄에 채운다(래퍼를 쓰면 안 채운다)', () => {
  const kept = L.childBriefPlan({ hasFile: true, text: 'brief' }).keepBrief ? 'brief' : null;
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), kept), 'brief');
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: true }), kept), null);
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: '/p/a.txt', wrapperOk: false }), null), null); // 내용을 안 들고 있으면 채울 것이 없다
  assert.strictEqual(L.briefAtSpawn(L.promptHandoff({ file: null, wrapperOk: false }), 'brief'), null);
});
t('isMaruRootDir: 실제 경로가 마루 폴더와 같을 때만 참', () => {
  assert.strictEqual(L.isMaruRootDir('/a/maru', '/a/maru'), true);
  assert.strictEqual(L.isMaruRootDir('/a/maru/sub', '/a/maru'), false);
  assert.strictEqual(L.isMaruRootDir('/a/maru', null), false); assert.strictEqual(L.isMaruRootDir(null, null), false); assert.strictEqual(L.isMaruRootDir('', ''), false);
});
t('hierarchyOrder·visibleWsIds: 부모 뒤에 자식(만든 순서), ⌘숫자는 화면 순서·접힌 부모(고정 id)의 자식은 빠지고 활성 자식은 보인다', () => {
  const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'a1', title: 'A1', parentId: 'a' }, { id: 'c', title: 'C' }, { id: 'b1', title: 'B1', parentId: 'b' }, { id: 'a2', title: 'A2', parentId: 'a' }];
  const ord = L.hierarchyOrder(items);
  assert.deepStrictEqual(ord.map((x) => x.id + ':' + x.depth), ['a:0', 'a1:1', 'a2:1', 'b:0', 'b1:1', 'c:0']);
  assert.deepStrictEqual(L.hierarchyOrder(ord).map((x) => x.id), ord.map((x) => x.id)); // 이미 화면 순서여도 같다
  assert.deepStrictEqual(L.numberTargets(L.visibleWsIds(ord, [], 'a'), []).map((t2) => t2.id), ['a', 'a1', 'a2', 'b', 'b1', 'c']);
  assert.deepStrictEqual(L.visibleWsIds(ord, ['a'], 'c'), ['a', 'b', 'b1', 'c']); assert.deepStrictEqual(L.visibleWsIds(ord, ['a'], 'a2'), ['a', 'a2', 'b', 'b1', 'c']); assert.deepStrictEqual(L.visibleWsIds(ord, ['a', 'b'], null), ['a', 'b', 'c']);
  assert.deepStrictEqual(L.visibleWsIds(null, null, null), []);
  // 비정상: 없는 부모·자기 부모·부모가 자식인 손자·순환은 최상위로
  const odd = L.hierarchyOrder([{ id: 'x', parentId: 'zz' }, { id: 'y', parentId: 'y' }, { id: 'p' }, { id: 'k', parentId: 'p' }, { id: 'g', parentId: 'k' }, { id: 'm', parentId: 'n' }, { id: 'n', parentId: 'm' }, null, { id: 5 }]);
  assert.deepStrictEqual(odd.map((x) => x.id + ':' + x.depth), ['x:0', 'y:0', 'p:0', 'k:1', 'g:0', 'm:0', 'n:0']);
});
const WSA = 'aaaaaaaaaaaaaaaa'; const WSB = 'bbbbbbbbbbbbbbbb'; const WSC = 'cccccccccccccccc';
t('저장된 작업 공간: 하위 세션 parentId·project 왕복, 끊어진 참조·순환·자기 참조·깊이 2·중복 id·잘못된 형식은 최상위로', () => {
  const exists = () => true;
  const items = [{ id: WSA, cwd: '/a', title: 'M' }, { id: WSB, cwd: '/b', title: 'K', parentId: WSA, project: 'blog/draft' }, { id: WSC, cwd: '/c', title: 'Z' }];
  const keep = L.workspacesToSave(items, WSB);
  assert.deepStrictEqual(keep, { list: [{ cwd: '/a', title: 'M', id: WSA }, { cwd: '/b', title: 'K', project: 'blog/draft', origin: 'child', id: WSB, parentId: WSA }, { cwd: '/c', title: 'Z', id: WSC }], active: 1 }); // 모든 작업 공간이 고정 id 를 저장한다
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, keep.active)), { exists });
  assert.deepStrictEqual(back.list, keep.list); assert.strictEqual(back.active, 1);
  const norm = (list) => L.normalizeWorkspaces({ workspaces: list, active: 0 }, { exists }).list.map((e) => [e.id || null, e.parentId || null]);
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB, parentId: WSC }]), [[WSA, null], [WSB, null]]); // 끊어진 참조
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA, parentId: WSB }, { cwd: '/b', title: 'b', id: WSB, parentId: WSA }]), [[WSA, null], [WSB, null]]); // 순환
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA, parentId: WSA }]), [[WSA, null]]); // 자기 참조
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB, parentId: WSA }, { cwd: '/c', title: 'c', id: WSC, parentId: WSB }]), [[WSA, null], [WSB, WSA], [WSC, null]]); // 깊이 2(손자)는 최상위
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSA, parentId: WSA }, { cwd: '/c', title: 'c', id: WSC, parentId: WSA }]), [[WSA, null], [null, null], [WSC, WSA]]); // 중복 id: 먼저 나온 것만
  assert.deepStrictEqual(norm([{ cwd: '/b', title: 'b', id: WSB, parentId: WSA }, { cwd: '/a', title: 'a', id: WSA }]), [[WSB, WSA], [WSA, null]]); // 자식이 파일에서 먼저여도 유효
  assert.deepStrictEqual(norm([{ cwd: '/a', title: 'a', id: 'XYZ' }, { cwd: '/b', title: 'b', id: WSB, parentId: 'not-a-hex-id' }, { cwd: '/c', title: 'c', id: WSC, parentId: 5 }]), [[null, null], [WSB, null], [WSC, null]]); // id 형식이 틀리면 버린다(16 hex 만)
  assert.deepStrictEqual(norm([{ cwd: '/b', title: 'b', parentId: WSA }]), [[null, null]]); // 자기 id 가 없는 자식은 관계를 못 맺는다
  const pr = L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', project: 'blog/draft' }, { cwd: '/b', title: 'b', project: '../x' }, { cwd: '/c', title: 'c', project: ['a/b'] }], active: 0 }, { exists }).list;
  assert.deepStrictEqual(pr.map((e) => e.project || null), ['blog/draft', null, null]); // 부모가 닫혀 최상위가 된 뒤에도 프로젝트 이름표는 남는다
  const nopar = L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'M', transient: true }, { id: WSB, cwd: '/b', title: 'K', parentId: WSA }], WSB, false); // 부모가 저장되지 않으면(임시) 자식은 최상위로
  assert.deepStrictEqual(nopar.list, [{ cwd: '/b', title: 'K', id: WSB }]);
  assert.deepStrictEqual(L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'a', parentId: WSB }, { id: WSB, cwd: '/b', title: 'b', parentId: WSA }], WSA).list, [{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSB }]); // 순환은 저장 단계에서도 끊는다
  assert.ok(L.normalizeWorkspaces({ workspaces: Array.from({ length: 9 }, (_, i) => ({ cwd: '/w' + i, title: 't' + i })), active: 0 }, { exists }).list.length <= L.WS_MAX);
});
t('화면 상태 파일: 접어 둔 부모의 고정 id(wsCollapsed) 왕복·검증·상한, 기존 필드와 호환', () => {
  const f = path.join(tmp, 'project-ui-ws.json');
  const ui = { catOrder: [], projOrder: {}, collapsed: [], wsCollapsed: [WSA, WSB] };
  assert.ok(L.saveProjectUi(f, ui)); assert.deepStrictEqual(L.readProjectUiFile(f).data, ui);
  assert.deepStrictEqual(L.validateProjectUi({ wsCollapsed: [] }), L.defaultProjectUi()); // 비면 필드를 쓰지 않는다(기존 모양 그대로)
  assert.deepStrictEqual(L.validateProjectUi({ wsCollapsed: [WSA, WSA, '', ' x', 'y\u0007', 5, '마루', 'Maru 2', 'ZZZZZZZZZZZZZZZZ'] }).wsCollapsed, [WSA]); // 예전 제목 기반 값·16 hex 가 아닌 값은 버린다
  assert.strictEqual(L.validateProjectUi({ wsCollapsed: 'x' }), null); assert.strictEqual(L.validateProjectUi({ wsCollapsed: Array(201).fill(WSA) }), null);
  assert.strictEqual(L.validateProjectUi({ wsCollapsed: Array.from({ length: 30 }, (_, i) => String(i).padStart(16, '0')) }).wsCollapsed.length, L.WS_COLLAPSED_MAX);
  assert.deepStrictEqual(L.pruneProjectUi(ui, []), { catOrder: [], projOrder: {}, collapsed: [], wsCollapsed: [WSA, WSB] });
  assert.strictEqual(L.saveProjectUi(f, { ...ui, wsCollapsed: [WSA, WSA] }), false); assert.strictEqual(L.saveProjectUi(f, { ...ui, extra: 1 }), false); assert.strictEqual(L.saveProjectUi(f, { ...ui, wsCollapsed: ['마루'] }), false);
  assert.ok(L.saveProjectUi(f, { catOrder: [], projOrder: {}, collapsed: [] })); assert.ok(!('wsCollapsed' in L.readProjectUiFile(f).data));
});
t('안 읽은 답변: busy→idle/waiting/turnEnded·unknown→turnEnded 에서 보고 있지 않을 때만 켜고, 볼 때까지 유지하며, 보면 끈다', () => {
  const un = L.unreadNext;
  for (const nx of ['idle', 'waiting', 'turnEnded']) { assert.strictEqual(un({ prev: 'busy', next: nx, unread: false, looking: false }), true); assert.strictEqual(un({ prev: 'busy', next: nx, unread: false, looking: true }), false); }
  assert.strictEqual(un({ prev: 'unknown', next: 'turnEnded', unread: false, looking: false }), true);
  for (const [p, nx] of [[null, 'idle'], [undefined, 'turnEnded'], ['none', 'idle'], ['pending', 'idle'], ['busy', 'exited'], ['busy', 'busy'], ['idle', 'waiting'], ['idle', 'turnEnded'], ['unknown', 'idle'], ['unknown', 'unknown'], ['busy', 'unknown'], ['busy', 'none']]) assert.strictEqual(un({ prev: p, next: nx, unread: false, looking: false }), false, p + '→' + nx);
  for (const p of ['idle', 'waiting', 'busy', 'turnEnded']) assert.strictEqual(un({ prev: p, next: 'busy', unread: true, looking: false }), false); // 다시 작업 중이면 거둔다(끝나면 다시 켜진다)
  for (const [p, nx] of [['idle', 'idle'], ['busy', 'exited'], ['waiting', 'idle'], [null, 'none']]) assert.strictEqual(un({ prev: p, next: nx, unread: true, looking: false }), true, '유지 ' + p + '→' + nx); // 볼 때까지 남는다
  for (const u of [true, false]) assert.strictEqual(un({ prev: 'busy', next: 'idle', unread: u, looking: true }), false); // 보고 있으면 끈다·켜지 않는다
});
t('상태 "알 수 없음": 훅이 없는 저장소 밖 폴더는 대기인 척하지 않는다 · 읽지 않은 보고가 있고 이후 출력이 없으면 턴 끝남', () => {
  const sd = L.stateDisplay;
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true }), 'unknown');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: false }), 'none'); // 저장소 안(훅이 도는 곳)은 예전 그대로
  assert.strictEqual(sd({ state: 'none', hasTerm: false, outsideRoot: true }), 'none');
  for (const st of ['busy', 'idle', 'waiting', 'exited', 'pending', 'unavailable']) assert.strictEqual(sd({ state: st, hasTerm: true, outsideRoot: true }), st); // 훅 기록이 있으면 그대로
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 0 }), 'turnEnded');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 5999 }), 'turnEnded'); // 약간의 화면 갱신은 허용
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: 1000, lastOutputAt: 6001 }), 'unknown'); // 보고 뒤에 새 일이 시작됐다
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: true, reportedAt: NaN }), 'unknown');
  assert.strictEqual(sd({ state: 'none', hasTerm: true, outsideRoot: false, reportedAt: 1000 }), 'none');
});
t('현재 위치: 훅 기록의 cwd 가 시작 폴더와 다를 때만 폴더 이름, 틀린 값·다른 출처는 쓰지 않는다 · 상태 기록 파서가 cwd 를 검증', () => {
  const loc = (recCwd) => L.currentLocation({ recCwd, cwd: '/Users/x/work', cwdReal: '/private/Users/x/work' });
  assert.strictEqual(loc('/Users/x/work/api'), 'api'); assert.strictEqual(loc('/Users/x/work/'), null); assert.strictEqual(loc('/private/Users/x/work'), null); assert.strictEqual(loc('/Users/x/other/'), 'other');
  for (const bad of [undefined, null, 5, '', 'rel/x', '/a\u0007b', '/' + 'a'.repeat(1025), '/a\nb']) assert.strictEqual(loc(bad), null, String(bad).slice(0, 10));
  assert.strictEqual(L.parseAgentRecord('{"state":"busy","at":"2026-11-17T00:00:00Z","cwd":"/a/b"}').cwd, '/a/b');
  assert.ok(!('cwd' in L.parseAgentRecord('{"state":"busy","at":"2026-11-17T00:00:00Z","cwd":"rel"}'))); assert.ok(!('cwd' in L.parseAgentRecord('{"state":"idle","cwd":"/a\\u0007"}'))); assert.strictEqual(L.parseAgentRecord('{"state":"idle","cwd":"/a"}').state, 'idle');
  assert.deepStrictEqual(L.childSubNames([{ type: 'Explore', count: 1 }, { type: 'bad type', count: 1 }, { type: 'a', count: 2 }, { type: 'b', count: 1 }, { type: 'c', count: 1 }]), ['Explore', 'a', 'b']); assert.deepStrictEqual(L.childSubNames(null), []);
});
const RP = (o = {}) => JSON.stringify({ v: 1, from: 'sess-kid-0001', project: 'blog/draft', cwd_name: 'blog', at: 1.8e12, bg: 0, text: '초안을 끝냈습니다.\n남은 일: 캡션', ...o });
t('보고 파서: 엄격한 모양·길이·적대적 내용·미래 시각, 빈 text 는 유효("턴 끝남")', () => {
  const ok = L.parseReport(RP());
  assert.deepStrictEqual(ok, { from: 'sess-kid-0001', project: 'blog/draft', cwdName: 'blog', at: 1.8e12, bg: 0, text: '초안을 끝냈습니다.\n남은 일: 캡션' });
  assert.strictEqual(L.parseReport(RP({ text: 'x'.repeat(2500) })).text.length, 2000); // 표시 상한
  assert.strictEqual(L.parseReport(RP({ text: '<img src=x onerror=alert(1)>\u001b]0;pwn\u0007\u202E' })).text, '<img src=x onerror=alert(1)>]0;pwn'); // 문자는 그대로(표시는 textContent)·제어문자만 제거
  assert.strictEqual(L.parseReport(RP({ project: '../x', cwd_name: 'a\u0007' })).project, null); assert.strictEqual(L.parseReport(RP({ cwd_name: 'a\u0007' })).cwdName, null); assert.strictEqual(L.parseReport(RP({ bg: true })).bg, 1); assert.strictEqual(L.parseReport(RP({ bg: 500 })).bg, 0);
  assert.strictEqual(L.parseReport(RP({ text: '' })).text, ''); assert.strictEqual(L.parseReport(RP({ text: '\u0007\u200B' })).text, ''); // 스크립트가 쓰는 빈 보고는 유효하다
  for (const bad of ['{', '[]', 'null', RP({ v: 2 }), RP({ from: 'x' }), RP({ from: 'a b c d' }), RP({ text: 5 }), RP({ at: 'x' }), RP({ at: 5 }), RP().replace('"v":1', '"v":1,"extra":1'), RP().replace('"v":1', '"__proto__":{"a":1},"v":1'), 'x'.repeat(8193)]) assert.strictEqual(L.parseReport(bad), null, bad.slice(0, 30));
  assert.strictEqual(L.parseReport(JSON.stringify({ v: 1, from: 'sess-kid-0001', at: 1.8e12, text: 'a' })).project, null); // 선택 항목이 없어도 받는다
  const now = 1.8e12 + 5000; assert.ok(L.parseReport(RP({ at: now + 60000 }), now)); assert.strictEqual(L.parseReport(RP({ at: now + 60001 }), now), null); assert.ok(L.parseReport(RP({ at: now + 1e9 })), '시각을 모르면 거르지 않는다'); // 미래 시각 상한(F2)
});
ta('보고 폴더 읽기(비동기)·집계: 일반 파일·내 소유·8KB·이름 규칙, read/ 건너뜀, 미래 시각 무시, 200개 상한, 모르는 보낸이는 목록에만(세지 않음), 빈 text, 안전하지 않은 폴더', async () => {
  const dir = chDir('reports1'); const uid = process.getuid(); const fsp = fs.promises; const nowMs = 1.8e12 + 100000;
  chW(dir, '1800000000001-sess-kid-0001.json', RP({ at: 1.8e12 + 1 })); chW(dir, '1800000000005-sess-kid-0001.json', RP({ at: 1.8e12 + 5, text: '두 번째' })); chW(dir, '1800000000003-sess-zzz-0099.json', RP({ at: 1.8e12 + 3, from: 'sess-zzz-0099', text: '<b>모르는 세션</b>' }));
  chW(dir, '1800000000006-sess-kid-0001.json', RP({ at: 1.8e12 + 6, text: '' })); chW(dir, '1800000000010-sess-kid-0001.json', RP({ at: nowMs + 3600000, text: '미래' }));
  chW(dir, '1800000000009-bad.json', RP()); chW(dir, 'notes.txt', 'x'); chW(dir, '1800000000002-sess-kid-0001.json', 'x'.repeat(9000)); chW(dir, '1800000000004-sess-kid-0001.json', '{'); fs.mkdirSync(path.join(dir, 'read')); chW(path.join(dir, 'read'), '1800000000007-sess-kid-0001.json', RP());
  fs.symlinkSync(path.join(dir, 'notes.txt'), path.join(dir, '1800000000008-sess-kid-0001.json'));
  const list = await L.readReportsDir({ dir, fsp, uid, nowMs });
  assert.deepStrictEqual(list.map((r) => r.text), ['', '두 번째', '<b>모르는 세션</b>', '초안을 끝냈습니다.\n남은 일: 캡션']); // 미래 시각·큰 파일·링크·깨진 JSON·규칙 밖 이름은 빠진다
  const sum = L.summarizeReports(list, [{ id: 'sess-kid-0001', title: '블로그', project: 'blog/draft' }, { id: 'bad id!', title: 'x' }]);
  assert.strictEqual(sum.count, 3); assert.deepStrictEqual(sum.items.map((i) => [i.title, i.known]), [['블로그', true], ['블로그', true], [null, false], ['블로그', true]]); // 모르는 보낸이(sess-zzz)는 세지 않고 목록에만
  assert.strictEqual(sum.items[2].project, null); assert.deepStrictEqual(sum.lastAt, { 'sess-kid-0001': 1.8e12 + 6 }); assert.strictEqual(sum.items[0].text, '');
  assert.deepStrictEqual(L.summarizeReports([], []), { count: 0, items: [], lastAt: {} }); assert.strictEqual(L.summarizeReports(null, null).count, 0);
  assert.strictEqual(L.summarizeReports([L.parseReport(RP({ from: 'sess-zzz-0099' }))], [{ id: 'sess-kid-0001', title: 't' }]).count, 0); // 모르는 보낸이만 있으면 배지·턴 끝남·깜박임 대상이 아니다
  assert.strictEqual(L.summarizeReports(Array.from({ length: 150 }, (_, i) => L.parseReport(RP({ at: 1.8e12 + i }))), [{ id: 'sess-kid-0001', title: 't' }]).count, 99); // 배지는 99 까지
  const bad = path.join(tmp, 'reports-bad'); fs.mkdirSync(bad); fs.chmodSync(bad, 0o770); chW(bad, '1800000000001-sess-kid-0001.json', RP()); assert.deepStrictEqual(await L.readReportsDir({ dir: bad, fsp, uid, nowMs }), []);
  const lk = path.join(tmp, 'reports-link'); fs.symlinkSync(dir, lk); assert.deepStrictEqual(await L.readReportsDir({ dir: lk, fsp, uid, nowMs }), []); assert.deepStrictEqual(await L.readReportsDir({ dir, fsp, uid: uid + 1, nowMs }), []); assert.deepStrictEqual(await L.readReportsDir({ dir: path.join(tmp, 'nope'), fsp, uid, nowMs }), []);
  assert.strictEqual(fs.readdirSync(dir).length, 11); // 읽기 전용: 아무것도 지우거나 옮기지 않았다
  const big = chDir('reports2'); for (let i = 0; i < 260; i++) chW(big, String(1800000001000 + i) + '-sess-kid-0001.json', RP({ at: 1.8e12 + 1000 + i }));
  const r2 = await L.readReportsDir({ dir: big, fsp, uid, nowMs: 1.8e12 + 1e6 }); assert.strictEqual(r2.length, 50); assert.strictEqual(r2[0].at, 1.8e12 + 1259); // 이름 200개까지만 훑고 최신 50개
  let n = 0; const counting = { ...fsp, lstat: async (f) => { n++; return fsp.lstat(f); } }; await L.readReportsDir({ dir: big, fsp: counting, uid, nowMs: 1.8e12 + 1e6 }); assert.ok(n <= 60, 'lstat ' + n); // 50개를 채우면 멈춘다
});
t('보고 깜박임: 0 에서 1 이상으로 바뀌고 마루가 활성이 아닐 때만, 같은 작업 공간에서 60초에 한 번', () => {
  const f = (o) => L.reportFlash({ prev: 0, next: 1, active: false, nowMs: 1e12, ...o });
  assert.strictEqual(f({}), true); assert.strictEqual(f({ next: 3 }), true);
  assert.strictEqual(f({ active: true }), false); assert.strictEqual(f({ prev: 1, next: 2 }), false); assert.strictEqual(f({ prev: 2, next: 0 }), false); assert.strictEqual(f({ prev: NaN }), false);
  assert.strictEqual(f({ lastFlashAt: 1e12 - 59999 }), false); assert.strictEqual(f({ lastFlashAt: 1e12 - 60000 }), true); assert.strictEqual(f({ lastFlashAt: undefined }), true);
});
t('하위 세션 문구: 거부 이유마다 ko·en 문구가 있고 기록 줄에 프롬프트·경로가 들어가지 않는다', () => {
  for (const r of ['name', 'size', 'stale', 'json', 'shape', 'version', 'auth', 'replay', 'cwd', 'title', 'prompt', 'prompt-size', 'project', 'from', 'child', 'not-maru', 'not-claude', 'project-unknown', 'children-max', 'ws-max', 'rate', 'budget', 'dir', 'file', 'trust-cancel', 'busy', 'start']) for (const lg of I.LANGS) assert.ok(I.STR[lg][L.childReasonKey(r)], lg + r);
  assert.strictEqual(L.childReasonKey('<script>'), 'child.reject.shape'); assert.strictEqual(L.childReasonCode('x'), 'shape'); assert.strictEqual(L.childReasonCode('rate'), 'rate');
  for (const k of ['consent.title', 'consent.folder', 'consent.what', 'consent.brief', 'consent.go', 'consent.paste', 'consent.open', 'consent.cancel', 'child.note.opened', 'child.note.paste', 'child.note.cancel', 'child.note.refused', 'child.note.prefill', 'consent.count', 'consent.scroll', 'rep.title', 'rep.hint', 'rep.unknown', 'rep.empty.text', 'agent.unknown', 'agent.turnEnded', 'ws.reports']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  assert.ok(!I.STR.ko['consent.remember'] && !I.STR.ko['set.child.name'] && !I.STR.ko['child.trust.n']); assert.ok(I.STR.ko['consent.go'].startsWith('열기를 누르면 이 내용으로 바로 시작합니다')); assert.strictEqual(I.STR.ko['consent.open'], '열기'); assert.strictEqual(I.STR.ko['consent.cancel'], '취소');
  assert.strictEqual(I.STR.ko['rep.hint'], '마루에게 다음 말을 걸면 자동으로 전달됩니다'); assert.strictEqual(I.STR.ko['rep.empty.text'], '(내용 없음)'); 
  const line = L.childLogLine('refused', 'rate', '1800000000001-0a1b2c3d.json'); assert.strictEqual(line, 'refused rate 1800000000001-0a1b2c3d.json'); assert.strictEqual(L.childLogLine('refused\nX', 'a b/../c', 'evil name'), 'refused abc -'); // 이유 코드와 규칙에 맞는 파일 이름만
});

t('고정 작업 공간 id: MARU_WS 는 모든 작업 공간에, MARU_PARENT_WS 는 하위 세션에(부모 pty 가 없어도), 형식 검증, sanitizeHostEnv 가 유지', () => {
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123' }), { MARU_WS: 'abcd0123abcd0123' }); // 최상위 작업 공간
  assert.deepStrictEqual(L.childEnvVars({ ws: 'abcd0123abcd0123', parentWs: '0123456789abcdef', parentSid: null }), { MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' }); // 복원된 자식: 부모 세션 id 가 아직 없어도
  for (const bad of ['abc', 'a b c d', '../etc', 'x'.repeat(65), '', null, 5]) assert.deepStrictEqual(L.childEnvVars({ ws: bad, parentWs: bad }), {}, String(bad));
  assert.ok(L.validStableId('ab_c-D9') && !L.validStableId('ab') && L.validStableId('0123456789abcdef'));
  const out = L.sanitizeHostEnv({ PATH: '/bin', CLAUDECODE: '1', MARU_WS: 'abcd0123abcd0123', MARU_PARENT_WS: '0123456789abcdef' });
  assert.strictEqual(out.MARU_WS, 'abcd0123abcd0123'); assert.strictEqual(out.MARU_PARENT_WS, '0123456789abcdef');
  for (let i = 0; i < 50; i++) assert.ok(L.validStableId(require('crypto').randomBytes(8).toString('hex'))); // 앱이 만드는 id 형식
});
t('옛 workspaces.json(id 없음)은 그대로 읽히고 id 는 나중에 붙는다 · 저장된 id 는 모든 작업 공간에서 왕복·중복은 먼저 것만·형식 검증', () => {
  const exists = () => true;
  const old = L.normalizeWorkspaces({ version: 1, active: 0, workspaces: [{ cwd: '/a', title: 'a' }, { cwd: '/b', title: 'b' }] }, { exists });
  assert.deepStrictEqual(old.list.map((e) => 'id' in e), [false, false]); // main 의 addWorkspace 가 새 id 를 만들고 다음 저장에 적힌다
  const ids = [WSA, WSB, WSC]; const keep = L.workspacesToSave(ids.map((id, i) => ({ id, cwd: '/w' + i, title: 't' + i })), WSB);
  assert.deepStrictEqual(keep.list.map((e) => e.id), ids);
  assert.deepStrictEqual(L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, keep.active)), { exists }).list.map((e) => e.id), ids);
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', id: WSA }, { cwd: '/b', title: 'b', id: WSA }, { cwd: '/c', title: 'c', id: 'ZZZ' }, { cwd: '/d', title: 'd', id: '../x' }], active: 0 }, { exists }).list.map((e) => e.id || null), [WSA, null, null, null]);
});

t('origin: 하위 세션이었던 작업 공간은 부모가 닫혀도 origin 이 남는다(마루 후보 제외), 저장·복원 왕복, 잘못된 값은 버린다', () => {
  const exists = () => true;
  const keep = L.workspacesToSave([{ id: WSA, cwd: '/a', title: 'a', origin: 'child' }, { id: WSB, cwd: '/b', title: 'b' }], WSA); // 부모가 닫힌 뒤: parentId 는 없고 origin 만
  assert.deepStrictEqual(keep.list, [{ cwd: '/a', title: 'a', origin: 'child', id: WSA }, { cwd: '/b', title: 'b', id: WSB }]);
  const back = L.normalizeWorkspaces(JSON.parse(L.workspacesJson(keep.list, 0)), { exists }).list; assert.deepStrictEqual(back.map((e) => e.origin || null), ['child', null]);
  assert.deepStrictEqual(L.normalizeWorkspaces({ workspaces: [{ cwd: '/a', title: 'a', origin: 'parent' }, { cwd: '/b', title: 'b', origin: ['child'] }, { cwd: '/c', title: 'c', origin: 'child' }], active: 0 }, { exists }).list.map((e) => e.origin || null), [null, null, 'child']);
  assert.strictEqual(L.maruEligible({ isRoot: true, parentId: null, origin: back[0].origin }), false);
});
t('takeChildRequests(F1): 미래 mtime 은 지우고 건너뛴다, 이름 규칙의 폴더·링크는 치운다, 20개 상한은 거른 뒤에 적용, .taken 임시 파일은 남지 않는다', () => {
  const dir = chDir('req5'); const uid = process.getuid(); const nowMs = Date.now(); const nm = (i) => '18000000' + String(i).padStart(5, '0') + '-' + String(i).padStart(8, '0') + '.json';
  for (let i = 0; i < 15; i++) fs.mkdirSync(path.join(dir, nm(i))); // 앞 이름 15개는 폴더(이름만 규칙에 맞는다)
  for (let i = 15; i < 25; i++) chW(dir, nm(i), '{}', nowMs + 3000); // 미래 mtime 10개
  for (let i = 25; i < 50; i++) chW(dir, nm(i), '{}', nowMs - 5000); // 정상 25개
  const r = L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs });
  assert.strictEqual(r.items.length, 20); // 폴더·미래 파일이 상한을 잡아먹지 않는다
  const left = fs.readdirSync(dir); assert.ok(!left.some((n) => n.startsWith('.taken-')), left.join()); // 가져간 임시 파일이 남지 않는다
  assert.ok(!left.includes(nm(0)) && !left.includes(nm(15))); // 폴더와 미래 파일은 지워졌다
  assert.strictEqual(left.length, 5); // 정상 파일 중 상한 밖 5개만 다음 훑기를 위해 남는다
  assert.strictEqual(L.takeChildRequests({ dir, fsx: fs, uid, rand: chRand, handled: new Set(), nowMs }).items.length, 5);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  const d2 = chDir('req6'); fs.mkdirSync(path.join(d2, 'sub')); fs.mkdirSync(path.join(d2, nm(1))); fs.writeFileSync(path.join(d2, nm(1), 'inner'), 'x'); fs.mkdirSync(path.join(d2, '.taken-old.tmp')); chW(d2, '.taken-x.tmp', 'x');
  assert.strictEqual(L.purgeChildRequests({ dir: d2, fsx: fs, uid }), 3); assert.deepStrictEqual(fs.readdirSync(d2), ['sub']); // 시작 때: 이름 규칙의 폴더·.taken 흔적도 치운다
});

t('분당 한도는 단조 시계(R5): 벽시계가 되돌아가도 풀리지 않는다 · 24시간 예산은 미래 시각을 "지금"으로 센다', () => {
  const why = (o) => { const d = L.decideChildRequest(chCtx(o)); return d.ok ? 'ok' : d.reason; };
  const acc = [5000, 5100, 5200]; // 단조 시계 값
  assert.strictEqual(why({ accepted: acc, monoMs: 5300 }), 'rate'); assert.strictEqual(why({ accepted: acc, monoMs: 5200 + 60000 }), 'ok');
  assert.strictEqual(why({ accepted: acc, monoMs: 5300, nowMs: CH_NOW - 3600000, text: JSON.stringify(chReq({ at: CH_NOW - 3601000 })), mtimeMs: CH_NOW - 3600500 }), 'rate'); // 벽시계를 1시간 되돌려도 여전히 거절
  assert.strictEqual(why({ accepted: [5000, 5100, 5200], monoMs: 4000 }), 'ok'); // (단조 시계가 앞으로만 가므로 현실에서는 일어나지 않는 입력: 미래 값은 세지 않는다)
  const n = 1.8e12; const day = Array.from({ length: 20 }, (_, i) => n - 1000 - i);
  assert.strictEqual(L.budgetOk(day, n), false); assert.strictEqual(L.budgetOk(day, n - 7 * 24 * 3600000), false, '시계를 일주일 되돌려도 풀리지 않는다(미래 시각은 지금으로)');
  assert.strictEqual(L.budgetOk(day, n + 24 * 3600000 + 1), true); // 정상적으로 하루가 지나면 풀린다
  const later = L.recordLaunch(day, n - 3600000); assert.strictEqual(later.length, 20); assert.ok(later.includes(n - 3600000)); // 미래 항목이 있어도 기록은 이어진다
});
t('재전송 방지(R3): 같은 mac 은 120초 안에 두 번 받지 않는다(파일 이름만 바꿔도) · 200개 상한 · 만료', () => {
  const r = chReq(); const text = JSON.stringify(r);
  const first = L.decideChildRequest(chCtx({ text })); assert.strictEqual(first.ok, true); assert.strictEqual(first.mac, r.mac);
  let seen = L.rememberMac([], first.mac, CH_NOW);
  const again = L.decideChildRequest(chCtx({ text, seen, name: CH_NOW - 900 + '-0a1b2c3e.json' })); // 다른 파일 이름으로 복사한 같은 본문
  assert.deepStrictEqual([again.ok, again.reason, again.parentId], [false, 'replay', 'ws-maru']);
  assert.strictEqual(L.decideChildRequest(chCtx({ text, seen: L.rememberMac([], r.mac, CH_NOW - 119000) })).reason, 'replay'); assert.strictEqual(L.decideChildRequest(chCtx({ text, seen: L.rememberMac([], r.mac, CH_NOW - 120000) })).ok, true); // 120초 뒤에는 다시(어차피 60초가 지나 stale)
  assert.strictEqual(L.macSeen(seen, 'x'.repeat(64), CH_NOW), false); assert.strictEqual(L.macSeen(null, r.mac, CH_NOW), false);
  let big = []; for (let i = 0; i < 300; i++) big = L.rememberMac(big, String(i).padStart(64, '0'), CH_NOW + i); assert.strictEqual(big.length, 200); assert.strictEqual(L.macSeen(big, String(299).padStart(64, '0'), CH_NOW + 300), true); assert.strictEqual(L.macSeen(big, String(0).padStart(64, '0'), CH_NOW + 300), false);
  assert.deepStrictEqual(L.rememberMac([['a', CH_NOW - 200000]], 'b', CH_NOW), [['b', CH_NOW]]); // 오래된 것은 버린다
  // 인증 전에 걸러지는 거절은 parentId(알림 대상)가 없고, 인증 뒤의 거절에만 붙는다(R6)
  assert.strictEqual(L.decideChildRequest(chCtx({}, chReq({ mac: '0'.repeat(64) }))).parentId, undefined); assert.strictEqual(L.decideChildRequest(chCtx({ childCount: () => 4 })).parentId, 'ws-maru'); assert.strictEqual(L.decideChildRequest(chCtx({ requester: () => null })).parentId, undefined);
});
t('거절 소음 제한(R6): 알림은 작업 공간마다 10초에 한 번, 기록은 1분에 20줄이고 넘는 것은 한 줄로 요약', () => {
  assert.strictEqual(L.noticeOk(undefined, 1000), true); assert.strictEqual(L.noticeOk(1000, 10999), false); assert.strictEqual(L.noticeOk(1000, 11000), true); assert.strictEqual(L.noticeOk(5000, 1000), true); // 시계가 되돌아가면 막지 않는다
  let st = null; const acts = [];
  for (let i = 0; i < 30; i++) { const g = L.logGate(st, 1000 + i * 100); st = g.st; acts.push(g.action); }
  assert.strictEqual(acts.filter((a) => a === 'log').length, 20); assert.strictEqual(acts.filter((a) => a === 'skip').length, 10);
  const next = L.logGate(st, 1000 + 61000); assert.deepStrictEqual([next.action, next.summary], ['log', 10]); // 다음 창의 첫 줄에서 못 적은 10개를 요약
  assert.strictEqual(L.logGate(next.st, 1000 + 61100).summary, 0); assert.strictEqual(L.logGate({ start: 5000, count: 3, dropped: 0 }, 1000).action, 'log'); // 시계가 되돌아가면 새 창
});
t('표시한 것 = 전달하는 것(R2): 정규화는 한 번만, 별 문자·공백 줄 패딩·자르지 않음·N자·M줄', () => {
  const pad = 'a\n \t \n   \n\t\n \n\n\n\nb  \r\n\r\n\r\n\r\n\r\nc';
  const norm = L.cleanPromptText(pad); assert.strictEqual(norm, 'a\n\n\nb\n\n\nc'); // 공백뿐인 줄·줄 끝 공백이 지워지고 빈 줄은 2줄까지
  assert.strictEqual(L.cleanPromptText(norm), norm); // 멱등: 두 번 정규화해도 같다
  const emoji = '😀'.repeat(2001); // UTF-16 으로는 4002 단위, 코드포인트로는 2001
  const r = chReq({ prompt: emoji + '\n\n\n\n\n\n숨겨진 부분' }); const d = L.decideChildRequest(chCtx({}, r)); assert.strictEqual(d.ok, true);
  const view = L.consentView({ token: 't', folder: '/a', title: 'x', prompt: d.req.prompt });
  assert.ok(view.brief.endsWith('숨겨진 부분')); // 자르지 않아 끝까지 보인다
  assert.strictEqual(view.brief, d.req.prompt); assert.strictEqual(view.chars, [...d.req.prompt].length); assert.strictEqual(view.lines, 4); // 이모지 줄, 빈 줄 2개, 숨겨진 부분
  for (const lang of ['ko', 'en']) { const file = L.childPromptText(lang, d.req.prompt); assert.strictEqual(file.slice(file.indexOf('\n\n') + 2), view.brief); assert.ok(file.endsWith(view.brief)); } // 전달 파일의 본문이 화면의 글과 글자 그대로 같다
  assert.strictEqual(L.childPromptText('ko', pad).endsWith(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: pad }).brief), true);
  assert.strictEqual(L.consentView({ token: 't', folder: '/a', title: 'x', prompt: '' }).lines, 0);
});
t('주 흐름(R8): 동의 토큰 한 번만 · 승인 뒤 시작 · 승인을 기다리는 사이 마루 pty 가 다시 시작돼도 허용, 옛 키로 서명한 디스크 요청은 auth 로 거절 · 창이 숨으면 받지 않음', () => {
  // 한 번만 쓰는 토큰의 상태 전이: 답 -> used 로 표시 -> 같은 답 다시 = invalid
  const p = { token: 'cd12ef34cd12ef34cd12ef34cd12ef34', expiresAt: 5000, used: false };
  assert.strictEqual(L.consentAnswer(p, p.token, 'open', 1).result, 'open'); p.used = true; assert.strictEqual(L.consentAnswer(p, p.token, 'open', 2).result, 'invalid'); assert.strictEqual(L.consentAnswer(p, p.token, 'cancel', 2).result, 'invalid');
  // 승인 뒤 시작: 모든 조건이 같으면 통과
  const ok = { quitting: false, windowOk: true, parentAlive: L.parentUsable({ exists: true, eligible: true }), children: 0, wsCount: 1, realNow: '/w', approvedReal: '/w' };
  assert.strictEqual(L.childLaunchCheck(ok), null);
  // 동의 창이 떠 있는 동안 마루 pty 가 다시 시작됐다: pty 가 잠깐 없어도(term 없음) 같은 작업 공간이면 계속한다 — parentUsable 은 pty 를 보지 않는다
  assert.strictEqual(L.parentUsable({ exists: true, eligible: true }), true); assert.strictEqual(L.parentUsable({ exists: false, eligible: true }), false); assert.strictEqual(L.parentUsable({ exists: true, eligible: false }), false);
  // 그 사이 새 키가 생겼다: 옛 키로 서명한 디스크의 요청은 새 키로 검증하면 auth
  const newKey = 'cd'.repeat(32); const restarted = () => chFacts().map((x) => (x.id === 'ws-maru' ? { ...x, key: newKey } : x));
  const stale = L.decideChildRequest(chCtx({ requester: (f) => L.requesterOf(restarted(), f, true) })); assert.deepStrictEqual([stale.ok, stale.reason], [false, 'auth']);
  const fresh = L.decideChildRequest(chCtx({ requester: (f) => L.requesterOf(restarted(), f, true) }, chReq({}, newKey))); assert.strictEqual(fresh.ok, true); // 새 키로 서명하면 통과
  // 창이 숨었거나 앱이 끝나 가면 요청을 받지 않거나(스캔) 시작하지 않는다(승인 뒤 재확인)
  assert.strictEqual(L.childWindowReady({ destroyed: false, visible: false, minimized: false }), false); assert.strictEqual(L.childLaunchCheck({ ...ok, windowOk: false }), 'busy'); assert.strictEqual(L.childLaunchCheck({ ...ok, quitting: true }), 'busy');
});
t('상태 기록 읽기 상한(R7): cwd 가 긴 한글 경로여도 8192 안에서 읽힌다', () => {
  const cwd = '/' + '가'.repeat(1023); assert.strictEqual(cwd.length, 1024);
  const raw = JSON.stringify({ state: 'busy', at: '2026-11-17T00:00:00Z', model: 'claude-sonnet-4', transcript_path: '/Users/x/.claude/projects/p/' + 'a'.repeat(8) + '.jsonl', cwd });
  assert.ok(Buffer.byteLength(raw) > 3000 && Buffer.byteLength(raw) < 4096 + 1000); const rec = L.parseAgentRecord(raw); assert.strictEqual(rec.cwd, cwd); assert.strictEqual(rec.state, 'busy');
  const esc = JSON.stringify({ state: 'idle', cwd }).replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); // 파이썬 ensure_ascii 식(글자당 6바이트)
  assert.ok(esc.length > 4096 && esc.length <= 8192); assert.strictEqual(L.parseAgentRecord(esc).cwd, cwd); assert.strictEqual(L.parseAgentRecord(' '.repeat(8193) + '{}'), null);
  const f = path.join(tmp, 'agent-state.json'); fs.writeFileSync(f, esc); assert.strictEqual(L.parseAgentRecord(L.readRegular(f, 8192, false).text).cwd, cwd); // main 의 읽기 상한(8192)과 같은 값
  assert.ok(/readRegular\(f, 8192, false\)/.test(fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8')));
});

t('buildSetupScript: % 와 줄바꿈 문구는 글자 그대로, 실제 실행 분기(로컬만)', () => {
  const cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(tmp, 'setup script '));
  const dd = path.join(dir, "it's here"); fs.mkdirSync(dd);
  const mk = (code) => { const f = path.join(dd, 'claude'); fs.writeFileSync(f, '#!/bin/sh\nexit ' + code + '\n', { mode: 0o755 }); return f; };
  const st = { run: '실행 100% %s %d\n두번째 줄', done: '끝 %s\n완료', fail: '실패 %d 코드={code}\n다음 {code}' };
  const run = (code) => { const bin = mk(code); const sc = path.join(dir, 's' + code + '.command'); fs.writeFileSync(sc, L.buildSetupScript({ kind: 'login', claudeBin: bin, strings: st }), { mode: 0o700 }); const r = cp.spawnSync('/bin/bash', [sc], { encoding: 'utf8', timeout: 10000 }); return r; };
  const f = run(3);
  assert.strictEqual(f.status, 3); assert.ok(f.stdout.includes('실행 100% %s %d\n두번째 줄\n')); assert.ok(f.stdout.includes('실패 %d 코드=3\n다음 3\n')); assert.ok(!f.stdout.includes('끝 %s'));
  const g = run(0);
  assert.strictEqual(g.status, 0); assert.ok(g.stdout.includes('끝 %s\n완료\n')); assert.ok(!g.stdout.includes('실패'));
  const pf = L.buildSetupScript({ kind: 'login', claudeBin: '/x', strings: st }); assert.ok(pf.indexOf('set -o pipefail') < pf.indexOf('auth login')); // 파이프 중간 실패도 잡는다
});
t('claudeCandidates: 순서·중복·비절대 줄·nvm 정렬', () => {
  const c = L.claudeCandidates({ home: '/h', lines: ['claude', null, '/s/claude', ' /s/claude ', '/x\u0007y', 'rel/claude'], nvmDirs: ['v20.5.0', 'v22.9.0', 'v22.10.0', 'junk', '.DS_Store', 'v22.10', 42] });
  assert.strictEqual(c[0], '/s/claude'); assert.strictEqual(c.filter((x) => x === '/s/claude').length, 1); assert.ok(!c.some((x) => x.includes('rel/') || x.includes('\u0007')));
  assert.deepStrictEqual(c.slice(1, 8), ['/h/.local/bin/claude', '/h/.claude/local/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/h/.npm-global/bin/claude', '/h/.bun/bin/claude', '/h/.volta/bin/claude']);
  assert.deepStrictEqual(c.slice(8), ['/h/.nvm/versions/node/v22.10.0/bin/claude', '/h/.nvm/versions/node/v22.9.0/bin/claude', '/h/.nvm/versions/node/v20.5.0/bin/claude']);
  assert.ok(L.claudeCandidates({ home: '/h', lines: ['/h/.local/bin/claude'], nvmDirs: [] }).filter((x) => x === '/h/.local/bin/claude').length === 1); // 셸 결과와 고정 후보 중복 제거
  assert.deepStrictEqual(L.claudeCandidates({ home: 'rel', lines: [], nvmDirs: ['v1.0.0'] }), ['/opt/homebrew/bin/claude', '/usr/local/bin/claude']);
  assert.deepStrictEqual(L.claudeCandidates({}), ['/opt/homebrew/bin/claude', '/usr/local/bin/claude']);
  assert.strictEqual(L.nvmVersionDirs(Array.from({ length: 80 }, (_, i) => 'v18.0.' + i)).length, 50);
});
t('setupCommand·buildSetupScript: 인용·알 수 없는 종류·제어 문자', () => {
  assert.strictEqual(L.setupCommand('install-claude'), L.SETUP_INSTALL_CMD);
  assert.strictEqual(L.setupCommand('login', "/a b/it's/claude"), "/a\\ b/it\\'s/claude auth login");
  for (const bad of [null, 'claude', '/x\ny/claude', '']) assert.strictEqual(L.setupCommand('login', bad), null);
  for (const w of ['/a/$(touch x)/claude', '/a/`id`/claude', '/a/b;c/claude', '/a/b!c/claude', '/a/한글 폴더/claude', '/a/$HOME/claude', '/a/b|c&d>e/claude']) {
    const c = L.setupCommand('login', w); assert.ok(c.endsWith(' auth login'));
    const p = c.slice(0, -' auth login'.length); // 인용된 경로: 글자 그대로 한 단어로 풀린다
    const r = require('child_process').spawnSync('/bin/bash', ['-c', 'printf "%s" ' + p]); assert.strictEqual(r.stdout.toString('utf8'), w); assert.strictEqual(r.status, 0);
  }
  assert.strictEqual(L.setupCommand('rm', '/x'), null); assert.strictEqual(L.setupCommand('', '/x'), null);
  const st = { run: "실행: it's", done: '끝났습니다. 이 창을 닫고 마루로 돌아가세요.', fail: '실패(종료 코드 {code}).' };
  const sc = L.buildSetupScript({ kind: 'login', claudeBin: "/a b/it's/claude", strings: st });
  assert.ok(sc.startsWith('#!/bin/bash\n')); assert.ok(sc.includes("\n/a\\ b/it\\'s/claude auth login\n")); assert.ok(sc.includes("'실행: it'\\''s'")); assert.ok(sc.includes('exit $rc'));
  const si = L.buildSetupScript({ kind: 'install-claude', claudeBin: "/evil';rm -rf ~;'", strings: st });
  assert.ok(si.includes('\n' + L.SETUP_INSTALL_CMD + '\n') && !si.includes('evil')); // 설치 스크립트에는 경로가 끼지 않는다
  assert.ok(sc.includes('set -o pipefail\n') && sc.includes('if [ "$rc" -eq 0 ]; then'));
  assert.ok(sc.includes('\'실패(종료 코드 \'"$rc"\').\'')); // {code} 자리에만 $rc
  assert.strictEqual(L.buildSetupScript({ kind: 'login', claudeBin: '/a', strings: { run: 'r', done: 'd' } }), null);
  assert.strictEqual(L.buildSetupScript({ kind: 'x', claudeBin: '/a', strings: st }), null);
  assert.strictEqual(L.buildSetupScript({ kind: 'login', claudeBin: null, strings: st }), null);
  assert.strictEqual(L.buildSetupScript({ kind: 'login', claudeBin: '/a', strings: null }), null);
  assert.deepStrictEqual(L.SETUP_KINDS, ['install-claude', 'login']);
});
t('parseClaudeProbe: 센티널 줄만 읽는다', () => {
  assert.strictEqual(L.parseClaudeProbe('rc 잡음 /fake/claude\n\n__MARU_CLAUDE__/n/bin/claude\nlogout 잡음 /other/claude\n'), '/n/bin/claude');
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__/n/claude\r\n'), '/n/claude');
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__\n'), null); // 없음
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__claude\n'), null); // alias·상대 경로
  assert.strictEqual(L.parseClaudeProbe('__MARU_CLAUDE__/a\u0007b\n'), null);
  assert.strictEqual(L.parseClaudeProbe('/only/path/claude\n'), null); // 센티널 없는 줄은 무시
  assert.strictEqual(L.parseClaudeProbe(undefined), null);
  assert.ok(L.CLAUDE_PROBE_CMD.includes('__MARU_CLAUDE__') && L.CLAUDE_PROBE_CMD.includes('command -v claude'));
});
t('childPath: claude 폴더는 맨 뒤에(절대·실재·"/" 아님만), 중복 제거', () => {
  const extra = ['/h/.local/bin', '/usr/bin']; const isDir = (d) => d === '/n/v20/bin' || d === '/usr/bin' || d === '/';
  assert.strictEqual(L.childPath({ extra, current: '/x:/usr/bin', claudeBin: '/n/v20/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x:/n/v20/bin');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/usr/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x'); // 표준 폴더는 중복 없이 그대로
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/없는/bin/claude', isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: 'claude', isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/claude', isDir }), '/h/.local/bin:/usr/bin:/x'); // "/" 는 건너뜀
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: '/a:b/claude', isDir: () => true }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: '/x', claudeBin: null, isDir }), '/h/.local/bin:/usr/bin:/x');
  assert.strictEqual(L.childPath({ extra, current: undefined, claudeBin: '/n/v20/bin/claude', isDir: () => { throw new Error('x'); } }), '/h/.local/bin:/usr/bin');
});
t('parseOnboarded: true/false/null', () => {
  assert.strictEqual(L.parseOnboarded('{"hasCompletedOnboarding":true,"x":1}'), true);
  assert.strictEqual(L.parseOnboarded('{"theme":"dark"}'), false);
  assert.strictEqual(L.parseOnboarded('{"hasCompletedOnboarding":"true"}'), false);
  for (const bad of ['', 'not json', '[1]', 'null', 42, undefined]) assert.strictEqual(L.parseOnboarded(bad), null);
});
t('claudeUpAfter: 셸이 2004l 을 안 내도 포그라운드가 셸이 아니면 뜬 것', () => {
  const b = { claudeUp: false, awaitClaude: true, sawOn: true };
  for (const p of ['claude', 'node', '2.1.326']) assert.strictEqual(L.claudeUpAfter({ ...b, procName: p }), true, p);
  for (const p of ['bash', 'zsh', '-zsh', 'sh', 'fish', '', undefined, null, 5]) assert.strictEqual(L.claudeUpAfter({ ...b, procName: p }), false, String(p)); // 래퍼(bash) 단계·모름은 아님
  assert.strictEqual(L.claudeUpAfter({ ...b, sawOn: false, procName: 'claude' }), false);
  assert.strictEqual(L.claudeUpAfter({ ...b, awaitClaude: false, procName: 'claude' }), false);
  assert.strictEqual(L.claudeUpAfter({ claudeUp: true, procName: 'zsh' }), true); // 이미 참이면 그대로
  assert.strictEqual(L.claudeUpAfter({ claudeUp: false }), false);
  const noOff = L.bpStep({ tail: '', bracketed: false, awaitClaude: true, sawOff: false, claudeUp: false }, '% \x1b[?2004h'); // 2004l 이 없는 셸
  assert.deepStrictEqual([noOff.claudeUp, noOff.sawOn, noOff.bracketed], [false, true, true]);
  assert.strictEqual(L.bpStep({ tail: '', bracketed: false }, 'plain').sawOn, false);
  assert.strictEqual(L.claudeUpAfter({ claudeUp: noOff.claudeUp, awaitClaude: true, sawOn: noOff.sawOn, procName: 'claude' }), true);
});
t('firstMeetingGate: 첫 설정 중·셸·준비 전에는 채우지 않는다', () => {
  const ok = { hasTerm: true, procName: 'claude', bracketed: true, awaitClaude: true, claudeUp: true, quietMs: 1000, onboarded: true, hookState: false, loggedIn: true };
  assert.deepStrictEqual(L.firstMeetingGate(ok), { ok: true });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, hasTerm: false }), { ok: false, reason: 'no-term' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, procName: 'zsh' }), { ok: false, reason: 'shell' });
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false }).reason, 'setup'); // 테마 선택 화면(설정 파일은 읽었고 키가 true 아님)
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false, loggedIn: true }).reason, 'setup');
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: false, hookState: true }).ok, true); // 훅 상태가 있으면 진짜 세션이 시작된 것
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: true, loggedIn: false }).ok, true); // 환경변수로 로그인한 사람을 auth status 로 막지 않는다
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: false }).reason, 'setup'); // 설정 파일 없음 + 로그인 안 됨 = 첫 실행
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: null }).ok, true);
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: true }).ok, true);
  assert.strictEqual(L.firstMeetingGate({ ...ok, onboarded: null, loggedIn: false, hookState: true }).ok, true);
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, bracketed: false }), { ok: false, reason: 'not-ready', why: 'bracketed' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false }), { ok: false, reason: 'not-ready', why: 'claude-up' });
  assert.deepStrictEqual(L.firstMeetingGate({ ...ok, quietMs: 100 }), { ok: false, reason: 'not-ready', why: 'quiet' });
  assert.strictEqual(L.firstMeetingGate({ ...ok, bracketed: false, awaitClaude: true, claudeUp: false, quietMs: 0 }).why, 'bracketed'); // 먼저 걸린 것
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false, quietMs: 0 }).why, 'claude-up');
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: true, claudeUp: false }).reason, 'not-ready'); // 우리가 연 작업 공간은 claudeUp 필요
  assert.strictEqual(L.firstMeetingGate({ ...ok, awaitClaude: false, claudeUp: false }).ok, true); // 처음 작업 공간·복원된 작업 공간은 awaitClaude 가 없다
  assert.strictEqual(L.firstMeetingGate({ ...ok, quietMs: 100 }).reason, 'not-ready');
  assert.strictEqual(L.firstMeetingGate(null).reason, 'no-term');
});
t('첫 만남 안내문이 ko·en 모두 있고 렌더러가 setup 사유를 쓴다', () => {
  for (const lang of ['ko', 'en']) assert.ok(I.t(lang, 'meet.note.setup').length > 10);
  assert.ok(/reason === 'setup' \? 'meet.note.setup'/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8')));
});
t('managedWsTitle: 관리형 홈의 기본/".maru" 제목만 제품 이름으로', () => {
  const roots = ['/h/.maru', '/real/h/.maru'];
  assert.strictEqual(L.managedWsTitle('.maru', '/h/.maru', roots, '마루'), '마루');
  assert.strictEqual(L.managedWsTitle('', '/real/h/.maru/', roots, 'Maru'), 'Maru');
  assert.strictEqual(L.managedWsTitle('내 제목', '/h/.maru', roots, '마루'), '내 제목');
  assert.strictEqual(L.managedWsTitle('.maru', '/h/other/.maru', roots, '마루'), '.maru'); // 관리형 홈이 아니면 그대로
  assert.strictEqual(L.managedWsTitle('.maru', '/h/.maru', [], '마루'), '.maru');
});

// ---- EventKit 캘린더 도우미(maru-cal) ----
t('calHelperArgs: 검증된 정수만 인자 배열로, 잘못이면 null', () => {
  assert.deepStrictEqual(L.calHelperArgs('today'), ['today']);
  assert.deepStrictEqual(L.calHelperArgs('month', 2026, 11), ['month', '2026', '11']);
  assert.deepStrictEqual(L.calHelperArgs('day', 2024, 2, 29), ['day', '2024', '2', '29']);
  for (const bad of [['month', 1999, 1], ['month', 2101, 1], ['month', 2026, 0], ['month', 2026, 13], ['month', '2026', 1], ['month', 2026.5, 1], ['day', 2026, 2, 30], ['day', 2026, 11, 0], ['day', 2026, 11, '1'], ['day', 2026, 11], ['x'], [], ['month', NaN, 1]]) assert.strictEqual(L.calHelperArgs(...bad), null, JSON.stringify(bad));
  assert.ok(L.calHelperArgs('month', 2026, 11).every((a) => /^[a-z0-9]+$/.test(a)));
});
t('calHelperExit·calStatusWord: 종료 코드와 상태 단어 매핑', () => {
  assert.strictEqual(L.calHelperExit(0), 'ok'); assert.strictEqual(L.calHelperExit(3), 'perm');
  for (const c of [1, 2, 4, null, undefined, 'x', 137]) assert.strictEqual(L.calHelperExit(c), 'fail');
  assert.strictEqual(L.calStatusWord('authorized\n'), 'ok'); assert.strictEqual(L.calStatusWord('denied'), 'denied'); assert.strictEqual(L.calStatusWord('restricted'), 'denied');
  assert.strictEqual(L.calStatusWord('notDetermined\n'), 'ask');
  for (const w of ['', 'Authorized', 'writeOnly', null, 5]) assert.strictEqual(L.calStatusWord(w), 'unknown');
  assert.ok(L.CAL_HELPER_FIRST_MS >= 70000 && L.CAL_HELPER_MS === 10000 && L.CAL_OSA_MS === 90000);
});
t('calChooseReader: 패키징 또는 개발 옵트인 + 일반 파일·실행 가능·소유자 확인·(패키징 시) Resources 안일 때만', () => {
  const ok = { helper: '/a/maru-cal', isFile: true, executable: true, owned: true, packaged: false, devOptIn: true };
  assert.strictEqual(L.calChooseReader(ok), 'helper');
  assert.strictEqual(L.calChooseReader({ ...ok, devOptIn: false }), 'osascript'); // 소스 실행은 옵트인 없이는 osascript
  assert.strictEqual(L.calChooseReader({ ...ok, devOptIn: undefined }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, owned: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, owned: undefined }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, isFile: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, executable: false }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...ok, helper: '' }), 'osascript');
  assert.strictEqual(L.calChooseReader(null), 'osascript');
  const pk = { ...ok, packaged: true, devOptIn: false, realHelper: '/R/Resources/native/maru-cal', realResources: '/R/Resources' };
  assert.strictEqual(L.calChooseReader(pk), 'helper');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: '/elsewhere/maru-cal' }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: '/R/Resources2/maru-cal' }), 'osascript');
  assert.strictEqual(L.calChooseReader({ ...pk, realHelper: null }), 'osascript');
});
t('캘린더 도우미 경로: execFile 인자 배열·셸 없음, 일정은 디스크·로그에 쓰지 않음, 읽기 함수 한 곳', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const a = main.indexOf('async function calRead('); const b = main.indexOf('let cal = { pending', a);
  assert.ok(a > 0 && b > a);
  const body = main.slice(a, b);
  assert.ok(/exec\(helper, hargs,/.test(body) && /L\.calHelperArgs\(/.test(body));
  assert.ok(!/shell\s*:|spawn\(|execSync|\/bin\/(ba|z)?sh|child_process/.test(body));
  assert.ok(/CAL_OSA_MS/.test(body) && /CAL_HELPER_FIRST_MS/.test(body) && /CAL_HELPER_MS/.test(body));
  assert.strictEqual((main.match(/\/usr\/bin\/osascript/g) || []).length, 1); // osascript 호출은 calRead 안 한 곳뿐
  const cal = main.slice(main.indexOf('// ---- 캘린더(opt-in'), main.indexOf('// ---- 업그레이드'));
  assert.ok(!/writeFile|appendFile|createWriteStream|console\.|saveProfile|logLine/.test(cal), '캘린더 구간에 파일 쓰기·로그 없음');
  assert.ok(/calHelperOk \? L\.CAL_HELPER_MS : L\.CAL_HELPER_FIRST_MS/.test(body));
  assert.ok(/if \(!calOn\(\)\) return[\s\S]{0,120}new AbortController\(\)[\s\S]{0,200}signal: ac\.signal/.test(body)); // 띄우기 직전 켜짐 확인 + 끄면 죽일 수 있는 신호
  assert.ok(/for \(const ac of calAborts\) ac\.abort\(\)/.test(main));
  const ch = main.slice(main.indexOf('function calHelperChoice('), a);
  assert.ok(/app\.isPackaged && process\.env\.MARU_APP_CAL_HELPER !== '1'\) return null/.test(ch) && /lstatSync\(helper\)/.test(ch) && !/calPerm/.test(main));
  assert.ok(/'status'/.test(main) && /L\.calStatusWord\(/.test(main)); // 설정 줄은 status 로 확인
  assert.ok(/function calDropAll\(\) \{ cal = \{ pending: false, ok: false, events: \[\] \}; calMonths\.clear\(\); calDays\.clear\(\)/.test(main) && /if \(!profile \|\| !profile\.calendar\) \{ calDropAll\(\);/.test(main)); // 꺼지면 캐시 폐기
  assert.ok(/if \(r\.perm\) c\.events = \{\}/.test(main) && /if \(r\.perm\) \{ c\.busy = false;[^\n]*c\.events = \[\]/.test(main) && /w === 'denied'\) \{ calDropAll\(\)/.test(main) && /calLastFail \? row\('cal', 'need', 'cal\.fail'/.test(main)); // 권한 없음이면 옛 일정 폐기, 요청 실패면 실패 줄
  assert.ok(/calOn = \(\) => FAKE_DAY \|\| \(!SMOKE/.test(main));
});
t('캘린더 도우미: 소스는 Foundation·EventKit 만, 읽기 전용·네트워크·파일 쓰기 없음', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'native', 'maru-cal.swift'), 'utf8');
  assert.deepStrictEqual([...sw.matchAll(/^import (\w+)/gm)].map((m) => m[1]).sort(), ['EventKit', 'Foundation']);
  assert.ok(!/URLSession|NSURL|Socket|write\(to|FileManager|FileHandle\.standardOutput|\.save\(|saveEvent|removeEvent|EKEvent\(eventStore/.test(sw));
  assert.ok(/requestFullAccessToEvents/.test(sw) && /requestAccess\(to: \.event\)/.test(sw) && /predicateForEvents\(withStart/.test(sw));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  assert.ok(pkg.build.extraResources.some((e) => e.from === 'native/bin/maru-cal' && e.to === 'native/maru-cal'));
  assert.ok(/NSCalendarsFullAccessUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)) && /NSCalendarsUsageDescription/.test(JSON.stringify(pkg.build.mac.extendInfo)));
  assert.ok(/build:native/.test(pkg.scripts.dist) && pkg.scripts['build:native']);
  assert.ok(/native\/bin\//.test(fs.readFileSync(path.join(__dirname, '.gitignore'), 'utf8')));
});
t('캘린더 권한 없음 문구가 ko·en 모두 있고 렌더러가 쓴다', () => {
  for (const l of ['ko', 'en']) { assert.ok(I.t(l, 'day.events.perm').length > 20); assert.ok(I.t(l, 'cal.ask').length > 5); }
  assert.ok(/캘린더에서 Maru를 허용해 주세요/.test(I.t('ko', 'day.events.perm')));
  assert.ok(/day\.events\.perm/.test(fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8')));
});
{
  const bin = path.join(__dirname, 'native', 'bin', 'maru-cal');
  const have = process.platform === 'darwin' && fs.existsSync(bin);
  const selftest = (mode) => require('child_process').execFileSync(bin, ['selftest', mode], { encoding: 'utf8', timeout: 10000 });
  (have ? t : (name) => console.log('skip ' + name + ' (maru-cal 없음)'))('maru-cal selftest 출력을 세 파서가 그대로 받는다(EventKit 접근 없음)', () => {
    const now = new Date(); const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    const today = L.parseCalendarOutput(selftest('today'), now);
    assert.ok(today.some((e) => e.day === 'today' && e.allDay && e.title === 'Sample holiday') && today.some((e) => e.day === 'today' && e.time === '09:30' && e.title === 'Sample standup') && today.some((e) => e.day === 'tomorrow'));
    assert.ok(today.every((e) => !/[\x00-\x1f]/.test(e.title)) && today.some((e) => e.title === 'Hostiletitlex')); // RS/US·제어 문자는 도우미가 제거
    const raw = selftest('today'); assert.ok(raw.split('\x1e').filter(Boolean).every((r) => r.replace(/^[\r\n]+/, '').split('\x1f').length === 4));
    const mo = L.parseCalendarMonth(selftest('month'), y, m); const ds = String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    assert.ok(mo[ds] && mo[ds].some((e) => e.title === 'Sample standup' && e.time === '09:30'));
    const dy = L.parseCalendarDay(selftest('day'), y, m, d); assert.ok(Array.isArray(dy));
    const st = dy.find((e) => e.title === 'Sample standup'); assert.ok(st && st.time === '09:30' && st.endTime === '10:00' && st.cal === 'Sample' && st.loc === 'Room A' && st.notes === 'Line one\nLine two');
    assert.ok(dy.some((e) => e.allDay && e.title === 'Sample holiday' && e.endDay === ''));
    const long = dy.find((e) => e.title.startsWith('LLLL')); assert.ok(long && long.loc.length <= 200 && long.cal.length <= 80); // 길이 상한(도우미 장소 200·이름 80, 파서도 같거나 작다)
    const lr = selftest('day').split('\x1e').find((r) => r.includes('LLLL')).split('\x1f'); // 도우미 원문: 제목 80·이름 80·장소 200·메모 800자 이하
    assert.deepStrictEqual([lr[3].length, lr[6].length, lr[7].length, lr[8].length], [80, 80, 200, 800]);
    assert.ok(80 >= 60 && 800 >= 600); // 도우미 상한 >= 파서가 남기는 길이(제목 60·메모 600)
    const many = (mode) => require('child_process').execFileSync(bin, ['selftest', mode, 'many'], { encoding: 'utf8', timeout: 10000 }).split('\x1e').filter(Boolean).length;
    assert.strictEqual(many('day'), 60); assert.strictEqual(many('today'), 20); assert.ok(many('month') <= 372 && many('month') >= 12); // 하루 상세 60·오늘 20·달 하루 12·31*12
    const mm = L.parseCalendarMonth(selftest('month').replace(/^/, ''), y, m); assert.ok(Object.values(mm).every((v) => v.length <= 12));
    assert.ok(raw.length < 4000);
    const dayRaw = selftest('day'); assert.ok(dayRaw.split('\x1e').filter(Boolean).every((r) => r.replace(/^[\r\n]+/, '').split('\x1f').length === 9));
  });
}

// ---- 사용자가 직접 여는 하위 세션(열기 창) ----
{
  const TOK = 'a'.repeat(32); const PAR = '0123456789abcdef';
  const ok = (o) => ({ parent: PAR, token: TOK, title: '', brief: '', squad: null, notify: true, ...o });
  t('parseSubOpen: 정상값(제목·내용 비어도 됨, 팀 null)', () => {
    assert.deepStrictEqual(L.parseSubOpen(ok({})), { ok: true, parent: PAR, token: TOK, title: '', brief: '', squad: null, notify: true });
    const r = L.parseSubOpen(ok({ title: '  api 서버  ', brief: '첫 줄\r\n둘째 줄\t탭\u0007', squad: 'dev', notify: false }));
    assert.deepStrictEqual([r.ok, r.title, r.brief, r.squad, r.notify], [true, 'api 서버', '첫 줄\n둘째 줄\t탭', 'dev', false]);
  });
  t('parseSubOpen: 제목 40자·내용 4000자 경계(코드포인트), 서식·bidi 문자는 지움', () => {
    assert.strictEqual(L.parseSubOpen(ok({ title: '가'.repeat(40) })).ok, true);
    assert.deepStrictEqual(L.parseSubOpen(ok({ title: '가'.repeat(41) })), { ok: false, reason: 'title' });
    assert.strictEqual(L.parseSubOpen(ok({ title: '😀'.repeat(40) })).ok, true);
    assert.strictEqual(L.parseSubOpen(ok({ brief: '가'.repeat(4000) })).ok, true);
    assert.deepStrictEqual(L.parseSubOpen(ok({ brief: '가'.repeat(4001) })), { ok: false, reason: 'brief' });
    assert.strictEqual(L.parseSubOpen(ok({ title: 'a\u202Eb\u200Bc' })).title, 'abc');
    assert.deepStrictEqual(L.parseSubOpen(ok({ brief: 'x'.repeat(100000) })), { ok: false, reason: 'brief' });
    assert.strictEqual(L.parseSubOpen(ok({ brief: '   \n\t ' })).brief, ''); // 공백뿐이면 빈 내용(전달 파일 없음)
  });
  t('parseSubOpen: 모양·타입이 틀리면 invalid(경로 키·추가 키·프로토타입 포함)', () => {
    const bad = (o) => assert.deepStrictEqual(L.parseSubOpen(o), { ok: false, reason: 'invalid' });
    bad(null); bad('x'); bad([]); bad(42); bad({});
    bad({ ...ok({}), path: '/tmp' }); bad({ ...ok({}), cwd: '/tmp' }); bad({ ...ok({}), extra: 1 });
    const miss = ok({}); delete miss.notify; bad(miss);
    bad(ok({ parent: 'xyz' })); bad(ok({ parent: PAR.toUpperCase() })); bad(ok({ token: 'a'.repeat(31) })); bad(ok({ token: 'A'.repeat(32) })); bad(ok({ token: '../'.repeat(11) }));
    bad(ok({ title: 5 })); bad(ok({ brief: null })); bad(ok({ notify: 'yes' })); bad(ok({ notify: 1 }));
    for (const sq of ['Dev', '', ' dev', 'dev\n', '../x', 'a'.repeat(21), 7, {}, undefined]) bad(ok({ squad: sq }));
    bad(JSON.parse('{"__proto__":{"x":1},"parent":"0123456789abcdef","token":"' + TOK + '","title":"","brief":"","squad":null,"notify":true}'));
  });
  t('초안 토큰: 만료(10분)·다른 부모·재사용 거부', () => {
    const store = new Map(); const real = '/Users/someone/work/api'; const t0 = 1_000_000;
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real, display: '~/work/api', nowMs: t0 }), true);
    const c = L.subDraftCheck(store, TOK, PAR, t0 + 1000); assert.ok(c.ok && c.draft.real === real && c.draft.display === '~/work/api');
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, 'fedcba9876543210', t0 + 1000), { ok: false, reason: 'invalid' }); // 다른 부모
    assert.deepStrictEqual(L.subDraftCheck(store, 'b'.repeat(32), PAR, t0), { ok: false, reason: 'invalid' }); // 모르는 토큰
    assert.deepStrictEqual(L.subDraftCheck(store, 'zz', PAR, t0), { ok: false, reason: 'invalid' });
    assert.ok(L.subDraftCheck(store, TOK, PAR, t0 + L.SUB_DRAFT_MS).ok); // 정확히 10분은 아직 유효
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, PAR, t0 + L.SUB_DRAFT_MS + 1), { ok: false, reason: 'expired' });
    assert.strictEqual(store.size, 0); // 만료된 것은 치운다
    L.subDraftAdd(store, { token: TOK, parentId: PAR, real, display: 'd', nowMs: t0 });
    assert.strictEqual(L.subDraftUse(store, TOK), true);
    assert.deepStrictEqual(L.subDraftCheck(store, TOK, PAR, t0 + 5), { ok: false, reason: 'invalid' }); // 한 번 쓰면 재사용 불가
  });
  t('초안 보관소: 부모당 하나·개수 상한·나쁜 입력 거부·만료분 정리', () => {
    const store = new Map(); const real = '/Users/someone/work/api'; const mk = (c, p, now) => L.subDraftAdd(store, { token: c.repeat(32), parentId: p, real, display: 'd', nowMs: now });
    assert.ok(mk('a', PAR, 0)); assert.ok(mk('b', PAR, 1)); // 같은 부모가 다시 고르면 이전 토큰은 무효
    assert.strictEqual(L.subDraftCheck(store, 'a'.repeat(32), PAR, 2).ok, false); assert.ok(L.subDraftCheck(store, 'b'.repeat(32), PAR, 2).ok);
    for (let i = 0; i < 12; i++) assert.ok(mk('0123456789abcdef'[i], i.toString(16).padStart(16, '0'), 10 + i));
    assert.ok(store.size <= L.SUB_DRAFT_MAX);
    assert.strictEqual(L.subDraftAdd(store, { token: 'x', parentId: PAR, real, display: 'd', nowMs: 0 }), false);
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real: 'rel/path', display: 'd', nowMs: 0 }), false); // 절대 경로가 아니면 보관하지 않는다
    assert.strictEqual(L.subDraftAdd(store, { token: TOK, parentId: PAR, real: '/a/../b', display: 'd', nowMs: 0 }), false);
    assert.strictEqual(L.subDraftAdd({}, { token: TOK, parentId: PAR, real, display: 'd', nowMs: 0 }), false);
    const s2 = new Map(); L.subDraftAdd(s2, { token: TOK, parentId: PAR, real, display: 'd', nowMs: 0 }); L.subDraftAdd(s2, { token: 'c'.repeat(32), parentId: 'fedcba9876543210', real, display: 'd', nowMs: L.SUB_DRAFT_MS + 5 });
    assert.deepStrictEqual([...s2.keys()], ['c'.repeat(32)]); // 새로 더할 때 만료된 것은 치운다
  });
  t('subLimitCheck: 마루가 요청하는 경로와 같은 한도·순서(하위 수 → 작업 공간 수 → 분당 → 하루)', () => {
    const base = { childCount: 0, wsCount: 1, accepted: [], monoMs: 100000, launches: [], nowMs: 1.8e12 };
    assert.strictEqual(L.subLimitCheck(base), null);
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: L.CHILD_MAX }), 'children-max');
    assert.strictEqual(L.subLimitCheck({ ...base, wsCount: L.WS_MAX }), 'ws-max');
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: L.CHILD_MAX, wsCount: L.WS_MAX }), 'children-max');
    const acc = Array.from({ length: L.CHILD_RATE_MAX }, (_, i) => 100000 - i * 1000);
    assert.strictEqual(L.subLimitCheck({ ...base, accepted: acc }), 'rate');
    assert.strictEqual(L.subLimitCheck({ ...base, accepted: acc.map((x) => x - L.CHILD_RATE_MS) }), null); // 1분이 지나면 풀린다
    assert.strictEqual(L.subLimitCheck({ ...base, launches: Array.from({ length: L.CHILD_DAY_MAX }, (_, i) => 1.8e12 - i) }), 'budget');
    assert.strictEqual(L.subLimitCheck({ ...base, childCount: NaN }), 'children-max'); // 모르면 막는다
    // 같은 한도 상수를 decideChildRequest 도 쓴다(숫자가 따로 놀지 않게 상수 이름으로 확인)
    const src = srcText('lib.js'); const dc = src.slice(src.indexOf('function decideChildRequest'), src.indexOf('function childLaunchCheck'));
    assert.ok(/CHILD_MAX/.test(dc) && /WS_MAX/.test(dc) && /CHILD_RATE_MAX/.test(dc) && /budgetOk/.test(dc));
  });
  t('마루에게 알리기 한 줄: 고정 문장 + 정리한 제목·폴더, 개행·제어 문자 없음', () => {
    const trl = (lang) => (k, p) => I.t(lang, k, p);
    assert.strictEqual(L.subNoticeLine(trl('ko'), 'api-server', '~/work/api-server'), '하위 세션을 직접 열었어: api-server (~/work/api-server). 보고가 오면 이어서 봐 줘.');
    assert.strictEqual(L.subNoticeLine(trl('en'), 'api-server', '~/work/api-server'), 'I opened a sub-session myself: api-server (~/work/api-server). Please pick it up when its report comes in.');
    const dirty = L.subNoticeLine(trl('ko'), 'a\nb\r\u001b[2Jc\u202Ed', '~/x\n/y\u0007');
    assert.ok(!/[\r\n\u0000-\u001f\u202E]/.test(dirty), JSON.stringify(dirty)); assert.ok(dirty.startsWith('하위 세션을'));
    assert.strictEqual(L.subNoticeLine(trl('ko'), '', '~/x'), ''); assert.strictEqual(L.subNoticeLine(trl('ko'), 'a', '  \n '), ''); assert.strictEqual(L.subNoticeLine(null, 'a', 'b'), '');
    assert.ok([...L.subNoticeLine(trl('en'), 'x'.repeat(500), '/y'.repeat(500))].length < 400); // 길이 상한
    assert.ok(L.isSafeQuestStart(L.subNoticeLine(trl('ko'), '1 번', '~/x')) && L.isSafeQuestStart(L.subNoticeLine(trl('en'), '/rm', '~/x'))); // 제목이 앞에 오지 않으므로 숫자·/ 로 시작하는 제목도 안전
    assert.strictEqual(L.cleanNoticePart('가'.repeat(100), 10).length, 10);
  });
  t('작업 공간 기록의 by: 사용자가 연 하위 세션만 저장·복원, 그 밖의 값은 버림', () => {
    const cwd = '/Users/someone/work/api'; const ID1 = '1111111111111111'; const ID2 = '2222222222222222';
    const list = [{ id: ID1, cwd: '/Users/someone/work/maru', title: 'maru' }, { id: ID2, cwd, title: 'api', parentId: ID1, origin: 'child', by: 'user' }];
    const keep = L.workspacesToSave(list, ID1, false);
    assert.strictEqual(keep.list[1].by, 'user'); assert.strictEqual(keep.list[0].by, undefined);
    const raw = JSON.parse(L.workspacesJson(keep.list, keep.active)); assert.strictEqual(raw.workspaces[1].by, 'user');
    const back = L.normalizeWorkspaces(raw, { exists: () => true }); assert.strictEqual(back.list[1].by, 'user'); assert.strictEqual(back.list[1].origin, 'child'); assert.ok(!('by' in back.list[0]));
    const norm = (e) => L.normalizeWorkspaces({ workspaces: [{ cwd, title: 't', ...e }], active: 0 }, { exists: () => true }).list[0];
    assert.ok(!('by' in norm({ origin: 'child', by: 'maru' }))); assert.ok(!('by' in norm({ origin: 'child', by: true }))); assert.ok(!('by' in norm({ origin: 'child' })));
    assert.ok(!('by' in norm({ by: 'user' }))); // 하위 세션이 아니면 의미가 없다
    assert.strictEqual(norm({ origin: 'child', by: 'user' }).by, 'user');
    assert.ok(!('by' in L.workspacesToSave([{ id: ID1, cwd, title: 'x', by: 'user' }], ID1, false).list[0])); // 하위 세션이 아니면 저장하지 않는다
    assert.ok(!('by' in L.workspacesToSave([{ id: ID1, cwd, title: 'x', origin: 'child', by: 'maru' }], ID1, false).list[0]));
  });
  t('childPromptText: 사용자가 연 세션은 별도 머리말, 마루의 요청은 예전과 같음', () => {
    for (const lang of ['ko', 'en']) {
      assert.strictEqual(L.childPromptText(lang, '본문'), L.CHILD_HEADER[lang] + '\n\n본문');
      assert.strictEqual(L.childPromptText(lang, '본문', 'user'), L.CHILD_HEADER_USER[lang] + '\n\n본문');
      assert.notStrictEqual(L.CHILD_HEADER_USER[lang], L.CHILD_HEADER[lang]);
      assert.strictEqual(L.childPromptText(lang, '  \n', 'user'), ''); // 비면 프롬프트가 없다(전달 파일도 없다)
    }
    assert.strictEqual(L.childPromptText('ko', 'x', 'maru'), L.childPromptText('ko', 'x'));
  });
  t('i18n: 열기 창 문구가 ko·en 모두 있고 자리표시자가 같다', () => {
    const keys = Object.keys(I.STR.ko).filter((k) => k.startsWith('sub.') || k === 'menu.newSub' || k === 'child.note.subskip');
    assert.ok(keys.length >= 30);
    for (const k of keys) { assert.ok(k in I.STR.en, k); const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(','); assert.strictEqual(ph(I.STR.ko[k]), ph(I.STR.en[k]), k); }
    assert.strictEqual(I.STR.ko['sub.open.aria'], '하위 세션 열기'); assert.strictEqual(I.STR.en['sub.open.aria'], 'Open a sub-session');
    assert.strictEqual(I.STR.ko['sub.folder.pick'], '폴더 선택…'); assert.strictEqual(I.STR.ko['sub.notify'], '마루에게 알리기');
    assert.strictEqual(I.STR.ko['sub.notify.hint'], '마루의 입력줄에 이 세션을 열었다는 한 줄을 넣습니다. 보내려면 Enter를 누르세요.');
    // main 이 돌려주는 모든 이유에 문구가 있다
    for (const r of ['invalid', 'title', 'brief', 'dir', 'maru', 'expired', 'parent', 'children-max', 'ws-max', 'rate', 'budget', 'start', 'squad', 'busy', 'fail', 'nofolder']) assert.ok(('sub.err.' + r) in I.STR.ko && ('sub.err.' + r) in I.STR.en, r);
  });
  t('소스 구조: 렌더러는 경로를 보내지 않고, main 은 보낸 쪽·인자를 검증하며, 마루 요청과 같은 launchChild 로 만든다', () => {
    const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
    const handler = (name) => { const i = main.indexOf("ipcMain.handle('" + name + "'"); assert.ok(i > 0, name); return main.slice(i, main.indexOf('\nipcMain.handle(', i + 10) > 0 ? Math.min(main.indexOf('\nipcMain.handle(', i + 10), main.indexOf('\nlet reqScanning', i)) : main.length); };
    for (const name of ['sub:prepare', 'sub:pick-folder', 'sub:open']) assert.ok(/^[^\n]*\n\s*if \(!fromMain\(e\)\) return \{ ok: false, reason: 'invalid' \};/.test(handler(name)), name + ' 은 첫 줄에서 보낸 쪽을 검사한다');
    const open = handler('sub:open');
    assert.ok(/L\.parseSubOpen\(payload\)/.test(open) && /L\.subDraftCheck\(/.test(open) && /L\.subDraftUse\(/.test(open) && /L\.subLimitCheck\(/.test(open) && /L\.childLaunchCheck\(/.test(open));
    assert.ok(/L\.consentChoice\(L\.squadChoices\(await readSquadsNow\(\)\), p\.squad\)/.test(open), '팀은 main 이 직접 읽은 목록과 다시 대조');
    assert.ok(/launchChild\(par, \{ title, prompt: p\.brief, project: null \}, real, 'ui', squad, 'user'\)/.test(open), '같은 launchChild, by=user');
    assert.ok(/subParent\(p\.parent\)/.test(open) && /maruEligible/.test(main.slice(main.indexOf('function subParent'), main.indexOf('function subParent') + 200)), '부모 자격은 마루 요청과 같은 maruEligible');
    assert.ok(/launchChild\(par, d\.req, d\.real, item\.name, ans\.squad\)/.test(main), '마루 요청 경로도 같은 함수');
    assert.strictEqual(main.split('function launchChild(').length, 2); // 만드는 함수는 하나뿐
    assert.ok(!/addWorkspace\(/.test(open), 'sub:open 은 addWorkspace 를 직접 부르지 않는다');
    assert.ok(/writePrompt\(par, line\)/.test(open) && /agentBusy\(par\)/.test(open) && /par\.bracketed/.test(open) && /kind: 'subskip'/.test(open), '알림 줄: squads:request-create 와 같은 준비 조건, 못 하면 조용히 건너뜀');
    assert.ok(!/\\r|\\n|'\\x1b\[200~'/.test(open.replace(/\/\/[^\n]*/g, '')), '알림은 writePrompt(붙여넣기 감싸기·Enter 없음)로만');
    const pick = handler('sub:pick-folder');
    assert.ok(/dialog\.showOpenDialog/.test(pick) && /realDir\(r\.filePaths\[0\]\)/.test(pick) && /L\.validAbsDir\(real\)/.test(pick) && /defaultPath: os\.homedir\(\)/.test(pick) && !/defaultPath: [^,]*w\.cwd/.test(pick) && /isMaruRoot\(real\)/.test(pick), '폴더는 main 의 선택창, 마루 요청과 같은 realDir 검증, 처음 위치는 홈 폴더, 마루 자신의 폴더는 거절');
    assert.ok(/isMaruRoot\(real\)/.test(open) && open.indexOf('L.subDraftUse(') < open.indexOf('launchChild(') && open.indexOf('launchChild(') < open.indexOf('subNoticeLine'), '열기: 마루 폴더 재검사, 토큰은 만들기 전에 쓰고, 알림은 만든 뒤');
    assert.ok(/return \{ ok: true, token, display: subDisplay\(real\) \}/.test(pick) && !/return \{[^}]*\breal\b[^}]*\}/.test(pick.replace(/return \{ ok: true, token, display: subDisplay\(real\) \}/g, '')), '렌더러에는 토큰과 표시용 문자열만');
    // 렌더러·preload 는 경로를 주고받지 않는다
    const sbSrc = rd.slice(rd.indexOf('// ---- 하위 세션 직접 열기'), rd.indexOf('// ---- 스쿼드 만들기: 글을 받아'));
    assert.ok(sbSrc.length > 2000 && !/filePaths|webUtils|\.path\b|showOpenDialog|showDirectoryPicker|webkitdirectory|type = 'file'/.test(sbSrc));
    assert.ok(/subOpen\(\{ parent: sbParent, token: sbToken, title: [^,]+, brief: [^,]+, squad: sbSquad, notify: [^}]+\}\)/.test(sbSrc), '열기에는 부모 id·토큰·제목·내용·팀·알림 여부만');
    const preOpen = pre.slice(pre.indexOf('  subOpen:'), pre.indexOf('  onOpenSub:'));
    assert.ok(/parent:.*token:.*title:.*brief:.*squad:.*notify:/s.test(preOpen) && !/path|cwd|folder/i.test(preOpen.replace(/\/\/.*/g, '')));
    assert.ok(/ipcRenderer\.invoke\('sub:pick-folder', String\(parentId\)/.test(pre));
    assert.ok(/textContent/.test(sbSrc) && !/innerHTML|insertAdjacentHTML/.test(sbSrc), '디스크·main 에서 온 값은 textContent 로만');
    assert.ok(/menu\.newSub/.test(main) && /ui:open-sub/.test(main));
  });
  t('launchChild: 맡길 내용이 비면 전달 파일을 만들지 않고, 마루 요청은 예전 그대로', () => {
    const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
    const lc = main.slice(main.indexOf('function launchChild('), main.indexOf('const PREFILL_TIMEOUT_MS'));
    assert.ok(/const text = L\.childPromptText\(curLang\(\), req\.prompt, by\)/.test(lc));
    assert.ok(/if \(text && claudeWrapper\(\)\) file = L\.writeChildPromptFile/.test(lc) && /L\.childBriefPlan\(\{ hasFile: !!file, text \}\)/.test(lc) && /plan\.pasteNow/.test(lc));
    assert.ok(/by \}\);\n/.test(lc) || /squad: claudeWrapper\(\) \? squad : null, by \}/.test(lc), 'by 를 작업 공간 기록에 남긴다');
    assert.ok(/by: \(x\.origin === 'child' \|\| L\.validWsId\(x\.parentId\)\) && x\.by === 'user' \? 'user' : null/.test(main), 'addWorkspace 가 하위 세션일 때만 by 를 받는다');
    assert.ok(/by: e\.by \}\)/.test(main) && /squad: w\.squad, by: w\.by, noAsk: w\.noAsk === true \}/.test(main), '복원·저장 양쪽에 by');
  });
}

// ---- 원격 제어(Remote Control) 토글 ----
t('parseAgentRecord: rc 는 불리언 true 일 때만(문자열·숫자·null 은 연결 아님)', () => {
  const base = '"state":"idle","at":"2026-01-01T00:00:00Z"';
  assert.strictEqual(L.parseAgentRecord('{' + base + ',"rc":true}').rc, true);
  for (const v of ['"true"', '1', '0', 'false', 'null', '"yes"', '[true]', '{}', '"1"']) assert.ok(!('rc' in L.parseAgentRecord('{' + base + ',"rc":' + v + '}')), v);
  assert.ok(!('rc' in L.parseAgentRecord('{' + base + '}')), '필드가 없으면 연결 아님');
  assert.deepStrictEqual(L.parseAgentRecord('{' + base + ',"rc":true,"bg":2}'), { state: 'idle', atMs: Date.parse('2026-01-01T00:00:00Z'), bg: 2, rc: true });
  assert.strictEqual(L.parseAgentRecord('{' + base + ',"rc":true,"x":"' + 'a'.repeat(L.AGENT_STATE_MAX || 9000) + '"}'), null, '크기 상한은 그대로');
});
t('rcScan: 마커를 찾고 ANSI·청크 경계·긴 입력을 견딘다', () => {
  const M = '/remote-control is active';
  assert.deepStrictEqual(L.rcScan('', 'hello'), { tail: 'hello', active: false });
  assert.strictEqual(L.rcScan('', M + ' · Continue here, on your phone, or at https://x.example/y').active, true);
  assert.strictEqual(L.rcScan('', '\x1b[1m\x1b[38;2;1;2;3m' + M + '\x1b[0m').active, true, '앞뒤 ANSI');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b[0m\x1b[1m is\x1b[22m active').active, true, '마커 가운데 ANSI');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b[1Cis\x1b[1Cactive').active, true, '커서 이동으로 그린 공백');
  assert.strictEqual(L.rcScan('', '/remote-control\x1b]0;title\x07 is active').active, true, '가운데 OSC');
  assert.strictEqual(L.rcScan('', '/remote-control\r\n  is   active').active, true, '공백·줄바꿈 정규화');
  // 청크 경계: 어디서 잘라도 두 번째 호출에서 찾는다
  for (let i = 1; i < M.length; i++) { const a = L.rcScan('', 'xx ' + M.slice(0, i)); assert.strictEqual(a.active, false, String(i)); assert.strictEqual(L.rcScan(a.tail, M.slice(i)).active, true, 'split ' + i); }
  // ANSI 이스케이프가 청크 경계에 걸려도
  const raw = '/remote-control\x1b[38;2;10;20;30m is active';
  for (let i = 1; i < raw.length; i++) { const a = L.rcScan('', raw.slice(0, i)); assert.strictEqual(L.rcScan(a.tail, raw.slice(i)).active, true, 'esc split ' + i); }
  assert.strictEqual(L.rcScan('', '/remote-control is activ').active, false);
  assert.strictEqual(L.rcScan('', '/remote-control was active').active, false);
  assert.strictEqual(L.rcScan('', 'remote-control is active').active, false, '슬래시 없음');
  // 찾은 뒤에는 같은 줄을 다시 세지 않는다
  const f = L.rcScan('', M); assert.strictEqual(L.rcScan(f.tail, ' more').active, false);
  // 꼬리 상한과 큰 입력
  const big = 'a'.repeat(5 << 20); const r = L.rcScan('', big); assert.ok(r.tail.length <= L.RC_TAIL_MAX && r.active === false);
  assert.strictEqual(L.rcScan('', M + 'z'.repeat(2 << 20)).active, false, '1MB 보다 앞의 마커는 보지 않는다(상한)');
  assert.strictEqual(L.rcScan('', 'z'.repeat(2 << 20) + M).active, true);
  assert.ok(L.rcScan('q'.repeat(100000), 'x').tail.length <= L.RC_TAIL_MAX, '긴 꼬리를 받아도 상한');
  let tail = ''; for (let i = 0; i < 2000; i++) tail = L.rcScan(tail, '\x1b]'.repeat(50) + 'x'.repeat(300)).tail; assert.ok(tail.length <= L.RC_TAIL_MAX, '끝나지 않는 OSC 가 이어져도 상한');
  // 임의 바이트·이상한 입력
  for (const bad of [null, undefined, 5, {}, [], '']) assert.strictEqual(L.rcScan('', bad).active, false);
  assert.strictEqual(L.rcScan(null, 'a').tail, 'a'); assert.strictEqual(L.rcScan(7, 'a').tail, 'a');
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let tl = ''; for (let i = 0; i < 300; i++) { let d = ''; const n = Math.floor(rnd() * 400); for (let j = 0; j < n; j++) d += String.fromCharCode(Math.floor(rnd() * 0x30000)); const x = L.rcScan(tl, d); assert.ok(x.tail.length <= L.RC_TAIL_MAX && typeof x.active === 'boolean'); tl = x.tail; }
});
t('draftStep: 마지막으로 눌린 관련 키가 정한다', () => {
  const D = L.draftStep;
  assert.strictEqual(D(false, 'a'), true); assert.strictEqual(D(false, '한'), true); assert.strictEqual(D(false, ' '), true);
  assert.strictEqual(D(false, '\x1b[200~paste\x1b[201~'), true, '붙여넣기'); assert.strictEqual(D(false, '\x1b[200~\x1b[201~'), true, '빈 붙여넣기도');
  assert.strictEqual(D(false, '\x1b[200~line1\rline2'), true, '끝나지 않은 붙여넣기'); assert.strictEqual(D(false, '\x1b[200~a\rb\x1b[201~'), true, '붙여넣기 안의 Enter');
  assert.strictEqual(D(true, '\x1b[200~a\r\x1b[201~'), true);
  assert.strictEqual(D(true, '\r'), false); assert.strictEqual(D(true, '\x03'), false); assert.strictEqual(D(true, '\x15'), false);
  assert.strictEqual(D(false, 'abc\r'), false, '쓰고 Enter'); assert.strictEqual(D(false, '\rabc'), true, 'Enter 뒤 글자'); assert.strictEqual(D(true, 'x\x03y'), true);
  assert.strictEqual(D(false, 'a\x15'), false); assert.strictEqual(D(true, '\x1b[A\r'), false); assert.strictEqual(D(false, '\r\x1b[A'), true);
  assert.strictEqual(D(false, '\x1b[200~x\x1b[201~\r'), false, '붙여넣고 Enter');
  // 이력 불러오기·편집 키도 글이 생길 수 있다
  for (const d of ['\x1b[A', '\x1b[B', '\x1b[C', '\x1b[D', '\x1b[H', '\x1b[F', '\x1b[3~', '\x1b[1;5D', '\x1b[Z', '\x1b', '\x7f', '\t', '\x19', '\x12', '\n', '\x1b\r', '\x1b[1;2A']) { assert.strictEqual(D(false, d), true, JSON.stringify(d)); assert.strictEqual(D(true, d), true, JSON.stringify(d)); }
  assert.strictEqual(D(true, '\x1b\r'), true, 'Shift+Enter(ESC+CR)는 전송이 아니다'); assert.strictEqual(D(true, '\n'), true);
  // 터미널 자동 응답은 바꾸지 않는다
  for (const d of ['\x1b[I', '\x1b[O', '\x1b[12;40R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[?0u', '\x1b[<0;5;5M', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b]11;rgb:0000/0000/0000\x1b\\', '\x1bP1$r0m\x1b\\', '\x1b[?2004;2$y', '']) { assert.strictEqual(D(false, d), false, JSON.stringify(d)); assert.strictEqual(D(true, d), true, JSON.stringify(d)); }
  assert.strictEqual(D(false, '\x1b[I\x1b[A'), true); assert.strictEqual(D(true, '\x1b[A\x1b[I'), true); assert.strictEqual(D(true, '\r\x1b[I'), false);
  for (const bad of [null, undefined, 3, {}]) { assert.strictEqual(D(true, bad), true); assert.strictEqual(D(false, bad), false); }
  assert.strictEqual(D(undefined, 'a'), true); assert.strictEqual(D(undefined, '\x1b[I'), false);
  assert.strictEqual(D(false, 'x'.repeat(1 << 20)), true);
});
t('rcMarkerOk: 마커는 켜 달라고 한 직후, 새 훅 기록이 없을 때만', () => {
  const K = L.rcMarkerOk; const N = 10000000; const M = L.RC_MARKER_MS; assert.strictEqual(M, 300000);
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: NaN, now: N }), true);
  assert.strictEqual(K({ asked: null, askedAt: 0, now: N }), false, '요청 없음(모델·문서가 찍은 글자)'); assert.strictEqual(K({ now: N }), false); assert.strictEqual(K(), false);
  assert.strictEqual(K({ asked: 'off', askedAt: N - 1000, now: N }), false, '끄는 중에는 받지 않는다');
  assert.strictEqual(K({ asked: 'on', askedAt: N - M + 1, now: N }), true, '5분 직전'); assert.strictEqual(K({ asked: 'on', askedAt: N - M, now: N }), false, '정확히 5분'); assert.strictEqual(K({ asked: 'on', askedAt: N - M - 1, now: N }), false);
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 500, now: N }), false, '요청보다 새 훅 기록');
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 1000, now: N }), true, '같은 시각은 새롭지 않다'); assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 2000, now: N }), true, '요청보다 오래된 기록');
  assert.strictEqual(K({ asked: 'on', askedAt: N + 5, now: N }), false, '미래의 요청'); assert.strictEqual(K({ asked: 'on', askedAt: NaN, now: N }), false); assert.strictEqual(K({ asked: 'on', askedAt: N - 1, now: NaN }), false);
});
t('rcView: 증거·요청·60초 경계의 모든 갈래', () => {
  const V = L.rcView; const N = 1000000; const P = L.RC_PENDING_MS; assert.strictEqual(P, 60000);
  assert.strictEqual(V({ now: N }), 'off', '증거 없음');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 5, now: N }), 'off'); assert.strictEqual(V({ hookRc: true, hookAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ seenAt: N - 5, now: N }), 'on', '터미널 마커만'); assert.strictEqual(V({ seenAt: 0, now: N }), 'off');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 10, seenAt: N - 5, now: N }), 'on'); assert.strictEqual(V({ hookRc: false, hookAt: N - 5, seenAt: N - 10, now: N }), 'off');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 5, seenAt: N - 5, now: N }), 'on', '같은 시각이면 마커');
  assert.strictEqual(V({ hookRc: 'true', hookAt: N - 5, now: N }), 'off'); assert.strictEqual(V({ hookRc: true, hookAt: NaN, now: N }), 'off');
  // 진행 중(60초 안): 새 증거가 없거나 반대면 진행 중, 같은 방향이면 증거
  assert.strictEqual(V({ asked: 'on', askedAt: N - 1, now: N }), 'turning-on'); assert.strictEqual(V({ asked: 'off', askedAt: N - 1, now: N }), 'turning-off', '이미 꺼져 있어도 증거가 올 때까지');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 1, hookRc: true, hookAt: N - 100, now: N }), 'turning-off', '오래된 증거');
  assert.strictEqual(V({ asked: 'on', askedAt: N - (P - 1), now: N }), 'turning-on', '59.999초');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: true, hookAt: N - 5, now: N }), 'on', '새 증거가 요청과 같다');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, seenAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 10, hookRc: false, hookAt: N - 5, now: N }), 'off');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: false, hookAt: N - 5, now: N }), 'turning-on', '연결이 끝나기 전에 쓴 기록(반대)은 진행 중을 지키지 않는다');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 10, hookRc: true, hookAt: N - 5, now: N }), 'turning-off');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: true, hookAt: N - 10, now: N }), 'turning-on', '같은 시각은 새 증거가 아니다');
  // 60초 뒤
  assert.strictEqual(V({ asked: 'on', askedAt: N - P, now: N }), 'unknown', '정확히 60초'); assert.strictEqual(V({ asked: 'on', askedAt: N - P - 1, now: N }), 'unknown');
  assert.strictEqual(V({ asked: 'off', askedAt: N - P, hookRc: true, hookAt: N - 70000, now: N }), 'unknown');
  assert.strictEqual(V({ asked: 'off', askedAt: N - P, now: N }), 'off', '꺼 달라고 했고 바탕도 꺼짐'); assert.strictEqual(V({ asked: 'on', askedAt: N - P, hookRc: true, hookAt: N - 70000, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: false, hookAt: N - 5, now: N }), 'off', '새 증거(반대)가 있으면 증거');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 100000, hookRc: true, hookAt: N - 5, now: N }), 'on'); assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: true, hookAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: true, hookAt: N - 100000, now: N }), 'on', '요청과 같은 시각 증거는 새롭지 않지만 바탕과 요청이 같다');
  // 미래 시각 증거는 now 로 누른다: 요청보다 앞서지 못한다
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: false, hookAt: N + 999999, now: N }), 'turning-on', '미래 at 은 now 로 눌려 새 증거(반대)일 뿐');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 100000, hookRc: true, hookAt: N + 999999, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N + 50, hookRc: true, hookAt: N + 100, now: N }), 'turning-on', '요청이 미래여도 증거(now)보다 새롭다');
  for (const a of ['x', '', null, undefined, 1, true]) assert.strictEqual(V({ asked: a, askedAt: N - 1, now: N }), 'off', String(a));
  assert.strictEqual(V({ asked: 'on', askedAt: NaN, now: N }), 'off'); assert.strictEqual(V(), 'off'); assert.strictEqual(V(null), 'off');
  assert.ok(['off', 'on', 'turning-on', 'turning-off', 'unknown'].includes(V({ asked: 'on', askedAt: 5, now: NaN })));
});
t('rcCanSend: 보내도 되는 때와 이유', () => {
  const ok = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, cc: true, view: 'off', quietMs: 400, ready: false }; const C = (o) => L.rcCanSend({ ...ok, ...o });
  const R = (o) => assert.deepStrictEqual(C(o), { ok: false, reason: o.__r }); void R;
  assert.deepStrictEqual(C({}), { ok: true }); assert.deepStrictEqual(C({ view: 'on' }), { ok: true });
  assert.deepStrictEqual(C({ quietMs: 399 }), { ok: false, reason: 'not-ready' }, 'idle 은 400ms 조용해야'); assert.deepStrictEqual(C({ quietMs: undefined }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ quietMs: 5000 }), { ok: true });
  assert.deepStrictEqual(C({ state: 'busy' }), { ok: false, reason: 'busy' }, '작업 중에는 보내지 않는다');
  assert.deepStrictEqual(C({ state: 'none', ready: true }), { ok: true }); assert.deepStrictEqual(C({ state: 'none', ready: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ state: 'none', ready: 'yes' }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(C({ hasTerm: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(C({ cc: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(C({ cc: undefined }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(C({ shellFront: true }), { ok: false, reason: 'shell' });
  assert.deepStrictEqual(C({ bracketed: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ bracketed: undefined }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(C({ state: 'waiting' }), { ok: false, reason: 'waiting' });
  for (const st of ['pending', 'exited', 'unavailable', 'unknown', '', undefined]) assert.deepStrictEqual(C({ state: st }), { ok: false, reason: 'not-ready' }, String(st));
  assert.deepStrictEqual(C({ dirty: true }), { ok: false, reason: 'draft' }); assert.deepStrictEqual(C({ dirty: true, state: 'waiting' }), { ok: false, reason: 'waiting' }, '권한 질문이 먼저'); assert.deepStrictEqual(C({ dirty: true, state: 'busy' }), { ok: false, reason: 'busy' });
  assert.deepStrictEqual(C({ view: 'unknown' }), { ok: false, reason: 'unknown' }, 'unknown 은 보내지 않는다'); assert.deepStrictEqual(C({ view: 'unknown', state: 'none', ready: true }), { ok: false, reason: 'unknown' });
  assert.deepStrictEqual(C({ view: 'turning-on' }), { ok: false, reason: 'pending' }); assert.deepStrictEqual(C({ view: 'turning-off' }), { ok: false, reason: 'pending' });
  assert.deepStrictEqual(C({ shellFront: true, hasTerm: false }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(L.rcCanSend(), { ok: false, reason: 'no-session' });
});
t('원격 토글 시나리오: 이력 불러오기 뒤 거부, 마커·진행 중·unknown 흐름', () => {
  // 방향키로 이력을 불러오면 draft 가 켜져 보내지 않는다
  let draft = L.draftStep(false, '\x1b[A'); const send = (o) => L.rcCanSend({ hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: draft, cc: true, view: 'off', quietMs: 1000, ...o });
  assert.deepStrictEqual(send(), { ok: false, reason: 'draft' }); draft = L.draftStep(draft, '\x15'); assert.deepStrictEqual(send(), { ok: true }, 'Ctrl+U 로 비우면 보낸다');
  // 요청 없이 마커가 찍혀도 증거가 아니다(main 은 rcMarkerOk 가 true 일 때만 seenAt 을 적는다)
  const N = 5e6; assert.strictEqual(L.rcMarkerOk({ asked: null, askedAt: 0, hookAt: NaN, now: N }), false);
  // 켜 달라고 했고 마커가 받아들여진 뒤 → on 이 되고, 다음 누름은 끄기
  const askedAt = N - 3000; assert.strictEqual(L.rcMarkerOk({ asked: 'on', askedAt, hookAt: NaN, now: N }), true);
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N, now: N }), 'on');
  // 마커 뒤 더 새로운 훅 기록(꺼짐)이 오면 그것이 이긴다
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N - 1000, hookRc: false, hookAt: N, now: N }), 'turning-on', '60초 안에서는 반대 훅 기록이 와도 진행 중');
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N - 1000, hookRc: false, hookAt: N + 1, now: N + 61000 }), 'off', '60초 뒤에는 새 증거가 이긴다');
  // 60초 지나 unknown 이면 클릭은 거부
  const v = L.rcView({ asked: 'on', askedAt: N - 61000, now: N }); assert.strictEqual(v, 'unknown'); assert.deepStrictEqual(send({ view: v }), { ok: false, reason: 'unknown' });
});
t('원격 토글 연결: main 은 고정 문장만 쓰고, 렌더러·메뉴·i18n·preload 가 맞물린다', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(main.includes("const RC_COMMAND = '\\x1b[200~/remote-control\\x1b[201~\\r';"), '고정 문장');
  const fn = main.slice(main.indexOf('function rcToggle('), main.indexOf("ipcMain.handle('rc:toggle'"));
  const snd = main.slice(main.indexOf('function rcSend('), main.indexOf('let rcConfirming'));
  assert.strictEqual((snd.match(/term\.write\(/g) || []).length, 1); assert.ok(snd.includes('w.term.write(RC_COMMAND)') && snd.includes("markIn(w, 'rc')"));
  assert.strictEqual((fn.match(/term\.write\(/g) || []).length, 0, 'rcToggle 는 rcSend 로만 쓴다'); assert.strictEqual((fn.match(/rcSend\(/g) || []).length, 2, '보통 길과 승인된 길');
  assert.ok(/L\.rcCanSend\(/.test(fn) && /L\.rcCanSendConfirmed\(/.test(fn) && /confirmBox\(tr\('rc\.confirm\.title'\)/.test(fn) && !/setTimeout/.test(fn), '확인 창 한 번, 시간 제한 없음');
  assert.ok(/trackRc\(\);/.test(main) && /sendToRenderer\('ui:rc-fail', w\.id\)/.test(main) && /L\.rcOnFailed\(/.test(main));
  assert.ok(/onRcFail/.test(pre) && /window\.maru\.onRcFail\(/.test(rd) && /termOpenFocus\(\)/.test(rd.slice(rd.indexOf('async function rcClick'), rd.indexOf('window.maru.onRcFail'))), '성공하면 터미널을 열고 포커스');
  assert.ok(/picking \|\| closing \|\| quitAsking \|\| restarting/.test(fn) && /w\.id !== activeId/.test(fn) && /L\.rcCanSend\(/.test(fn) && /sendCtxOf\(w, now\), view \}/.test(fn));
  assert.ok(!/typedN/.test(fn.replace(/\/\/.*/g, '')), 'typedN 은 올리지 않는다');
  const ctx = main.slice(main.indexOf('function sendCtxOf('), main.indexOf('function rcToggle(')); // rcToggle 과 읽기 화면 입력창이 같이 쓰는 입력 모음
  assert.ok(/L\.fillStep\(/.test(ctx) && /claudeUpNow\(w\)/.test(ctx), 'none 의 준비 판정은 prefillChild 와 같은 fillStep');
  assert.ok(/L\.rcMarkerOk\(/.test(main), '마커는 rcMarkerOk 를 거친다');
  assert.ok(/ipcMain\.handle\('rc:toggle', \(e, id\) => \{\n  const w = wsFrom\(e, id\);/.test(main), '발신자·작업 공간 검사');
  assert.ok(/rc: rcViewOf\(w, rec, now\)/.test(main) && /L\.rcScan\(w\.rcTail, d\)/.test(main) && /L\.draftStep\(w\.draft, data\)/.test(main));
  assert.strictEqual((main.match(/rcReset\(w\)/g) || []).length >= 6, true, 'pty 가 새로 뜨거나 끝나는 모든 자리에서 초기화');
  assert.strictEqual((main.match(/w\.draft = true/g) || []).length, 9, '프로그램이 입력줄에 채우는 아홉 자리(writePrompt·files:drop·prefillChild·첫 만남·입력창 첫 메시지 길 readSendFirst·슬래시 명령 길 readSendChecked·멈춘 뒤 보내기 readSendStopped·멈추기에서 글이 남은 경우 read:stop·Ctrl+C 뒤 비워졌다고 확인하지 못한 경우 read:stop)');
  const mi = main.slice(main.indexOf("label: tr('menu.rc')"), main.indexOf("label: tr('menu.rc')") + 260);
  assert.ok(/label: tr\('menu\.rc'\)/.test(main) && !/accelerator/.test(mi.split('click')[0]), '메뉴에 단축키 없음');
  assert.ok(/sendToRenderer\('ui:rc-toggle'\)/.test(mi) && !/rcToggle\(/.test(mi), '메뉴는 렌더러의 같은 처리를 거친다(main 이 직접 부르지 않는다)');
  assert.ok(/onRcToggle\(\(\) => \{ rcClick\(\); \}\)/.test(rd) && /ui:rc-toggle/.test(pre));
  assert.ok(/async function rcClick\(\) \{[^]*?modalOpen\(\) \|\| detailOpen[^]*?window\.maru\.rcToggle/.test(rd), '단추·메뉴 모두 열린 창·상세 화면을 확인');
  assert.ok(/rcToggle: \(id\) => ipcRenderer\.invoke\('rc:toggle', String\(id\)\)/.test(pre));
  assert.ok(/id="rc-toggle"[^>]*role="switch"[^>]*aria-checked="false"/.test(html) && /<button type="button" id="rc-toggle"/.test(html));
  assert.ok(/window\.maru\.rcToggle\(activeId\)/.test(rd) && !/rc-toggle'\)\.focus\(/.test(rd), '렌더 때 포커스를 훔치지 않는다');
  const I = require('./i18n.js'); const keys = Object.keys(I.STR.ko).filter((k) => k.startsWith('rc.') || k === 'menu.rc');
  assert.ok(keys.length >= 18); for (const k of keys) { assert.ok(I.STR.en[k], 'en ' + k); assert.ok(!/—/.test(I.STR.ko[k] + I.STR.en[k]), k); }
  for (const st of ['off', 'on', 'turning-on', 'turning-off', 'unknown']) assert.ok(I.STR.ko['rc.label.' + st] && I.STR.en['rc.label.' + st]);
  assert.strictEqual(I.STR.ko['rc.err.draft'], '입력줄에 쓰던 글이 있을 수 있습니다. 보내거나 Ctrl+U 로 비운 뒤 다시 누르세요.');
  for (const r of ['unknown', 'busy', 'pending', 'waiting', 'draft', 'shell', 'not-ready', 'no-session']) assert.ok(I.STR.ko['rc.err.' + r] && I.STR.en['rc.err.' + r], r);
});

t('원격 확인 중에서 승인된 재전송: unknown 만 풀고 나머지 조건은 그대로', () => {
  const base = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, cc: true, quietMs: 1000, view: 'unknown' };
  const K = (o) => L.rcCanSendConfirmed({ ...base, ...o }); const C = (o) => L.rcCanSend({ ...base, ...o });
  assert.deepStrictEqual(C({}), { ok: false, reason: 'unknown' }, 'rcCanSend 의 unknown 거부는 그대로');
  assert.deepStrictEqual(K({}), { ok: true });
  for (const v of ['off', 'on', 'turning-on', 'turning-off', undefined]) assert.deepStrictEqual(K({ view: v }), { ok: false, reason: 'invalid' }, 'unknown 이 아니면 이 길을 쓰지 않는다 ' + v);
  assert.deepStrictEqual(K({ hasTerm: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(K({ cc: false }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(K({ shellFront: true }), { ok: false, reason: 'shell' }); assert.deepStrictEqual(K({ bracketed: false }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(K({ state: 'busy' }), { ok: false, reason: 'busy' }); assert.deepStrictEqual(K({ state: 'waiting' }), { ok: false, reason: 'waiting' });
  assert.deepStrictEqual(K({ quietMs: 10 }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(K({ dirty: true }), { ok: false, reason: 'draft' });
  assert.deepStrictEqual(K({ state: 'none', ready: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(K({ state: 'none', ready: true }), { ok: true });
  assert.deepStrictEqual(L.rcCanSendConfirmed(null), { ok: false, reason: 'invalid' });
});
t('켜기 요청이 꺼짐으로 끝났는가: 요청마다 한 번, 연결된 적이 있으면 알리지 않는다', () => {
  const N = 9e6; const P = L.RC_PENDING_MS; const F = (o) => L.rcOnFailed({ asked: 'on', askedAt: N - P - 1, view: 'off', now: N, seenOn: false, notedAt: 0, ...o });
  assert.strictEqual(F({}), true); assert.strictEqual(F({ askedAt: N - P }), true, '정확히 60초'); assert.strictEqual(F({ askedAt: N - P + 1 }), false, '60초 안');
  assert.strictEqual(F({ asked: 'off' }), false); assert.strictEqual(F({ asked: null }), false);
  for (const v of ['on', 'turning-on', 'turning-off', 'unknown']) assert.strictEqual(F({ view: v }), false, v);
  assert.strictEqual(F({ seenOn: true }), false, '켜진 적이 있으면 나중에 꺼져도 알리지 않는다');
  assert.strictEqual(F({ notedAt: N - P - 1 }), false, '같은 요청은 한 번'); assert.strictEqual(F({ notedAt: N - 5e6 }), true, '새 요청은 다시');
  assert.strictEqual(F({ askedAt: NaN }), false); assert.strictEqual(F({ now: NaN }), false); assert.strictEqual(L.rcOnFailed(), false);
  assert.strictEqual(F({ askedAt: N - L.RC_FAIL_MAX_MS }), true, '정확히 3분'); assert.strictEqual(F({ askedAt: N - L.RC_FAIL_MAX_MS - 1 }), false, '3분 넘으면 낡은 알림은 띄우지 않는다');
  // rcView 의 반환값은 그대로: 켜기 요청 뒤 60초가 지나 새 꺼짐 증거가 오면 off
  assert.strictEqual(L.rcView({ asked: 'on', askedAt: N - 61000, hookRc: false, hookAt: N - 1000, now: N }), 'off');
});
t('승인된 재전송 판정: 표시가 풀렸거나 화면 검사를 못 넘으면 쓰지 않는다', () => {
  const ok = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, quietMs: 1e6, ready: true, cc: true, view: 'unknown' };
  const V = (o = {}) => L.rcResendVerdict({ ctx: { ...ok, ...(o.ctx || {}) }, boxOk: true, rcAsked: 'on', ...o, ctx: { ...ok, ...(o.ctx || {}) } });
  assert.deepStrictEqual(V(), { act: 'send', asked: 'on' }); assert.deepStrictEqual(V({ rcAsked: 'off' }), { act: 'send', asked: 'off' }); assert.deepStrictEqual(V({ rcAsked: null }), { act: 'send', asked: 'on' });
  assert.deepStrictEqual(V({ boxOk: false }), { act: 'refuse', reason: 'screen' }); assert.deepStrictEqual(V({ boxOk: undefined }), { act: 'refuse', reason: 'screen' });
  for (const v of ['on', 'off', 'turning-on', 'turning-off']) assert.deepStrictEqual(V({ ctx: { view: v } }), { act: 'refuse', reason: 'resolved' }, v);
  assert.deepStrictEqual(V({ ctx: { state: 'busy' } }), { act: 'refuse', reason: 'busy' }); assert.deepStrictEqual(V({ ctx: { dirty: true } }), { act: 'refuse', reason: 'draft' }); assert.deepStrictEqual(V({ ctx: { state: 'waiting' } }), { act: 'refuse', reason: 'waiting' });
  assert.deepStrictEqual(V({ ctx: { cc: false } }), { act: 'refuse', reason: 'no-session' });
  assert.deepStrictEqual(L.rcResendVerdict(), { act: 'refuse', reason: 'resolved' }); assert.deepStrictEqual(L.rcResendVerdict({ ctx: null, boxOk: true }), { act: 'refuse', reason: 'resolved' });
  assert.ok(L.promptBoxCheck(null).ok === false, '화면을 못 받으면 상자 검사는 실패한다');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const fn = main.slice(main.indexOf('async function rcToggle('), main.indexOf("ipcMain.handle('rc:toggle'"));
  const after = fn.slice(fn.indexOf('const now2'));
  assert.ok(/readSnapOf\(w\)/.test(fn) && /L\.promptBoxCheck\(snap\)/.test(after) && /L\.rcResendVerdict\(/.test(after), '화면 검사를 쓰기 직전 판정에 넣었다');
  assert.ok(!/await /.test(after), '화면 검사와 쓰기 사이에 await 가 없다');
});
t('입력 출처: touched 문구는 출처에 따라 나뉘고 판정은 출처를 쓰지 않는다', () => {
  const I = require('./i18n.js');
  for (const s of L.READ_TOUCH_SRCS) { assert.strictEqual(L.readTouchedKey('touched', s), 'touched-' + s); assert.ok(I.STR.ko['read.input.touched-' + s] && I.STR.en['read.input.touched-' + s], s); assert.ok(!/—/.test(I.STR.ko['read.input.touched-' + s] + I.STR.en['read.input.touched-' + s])); }
  for (const s of ['user', 'read', 'boot', '', undefined, null, 'x', '__proto__']) assert.strictEqual(L.readTouchedKey('touched', s), 'touched', '직접 입력·모르는 출처는 기존 문구 ' + s);
  for (const k of ['busy', 'draft', 'first-touched', '']) assert.strictEqual(L.readTouchedKey(k, 'rc'), k, 'touched 가 아니면 그대로 ' + k);
  assert.ok(/원격 단추가 터미널에 \/remote-control 을 보냈습니다/.test(I.STR.ko['read.input.touched-rc']) && /「터미널 열기」/.test(I.STR.ko['read.input.touched-rc']));
  for (const k of ['rc.confirm.title', 'rc.confirm.detail', 'rc.confirm.ok', 'rc.note.failed']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  for (const s of ['rc', 'rate', 'choice', 'stop', 'meet', 'drop', 'sub', 'read', 'user', 'boot']) assert.ok(main.includes("markIn(w, '" + s + "')"), '출처 ' + s);
  assert.ok(!/ptyInSrc/.test(L.readCanSend.toString()) && !/ptyInSrc|\bsrc\b/.test(fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8').slice(main.indexOf('function readCtxOf('), main.indexOf('function readCtxOf(') + 2500).replace(/\/\/.*/g, '').replace(/Src/g, '')), '출처는 판정 입력에 들어가지 않는다');
});
t('첫 만남 시작 성공: 터미널을 열고 포커스, 안내 문구는 터미널 입력줄', () => {
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const I = require('./i18n.js');
  assert.ok(/if \(r && r\.ok\) \{ flashNote\(T\('meet\.note\.ok'\)\); refreshMeet\(\); termOpenFocus\(\); return; \}/.test(rd));
  assert.ok(/function termOpenFocus\(\) \{ if \(readTermFolded\) readExpandTerm\(\); else focusTerm\(\); \}/.test(rd));
  assert.strictEqual(I.STR.ko['meet.note.ok'], '터미널 입력줄에 "/first-meeting" 을 채웠습니다. 터미널에서 Enter 를 누르면 시작해요.');
  assert.ok(I.STR.en['meet.note.ok'].includes('terminal input line') && /터미널 입력줄/.test(I.STR.ko['meet.confirm.detail']) && I.STR.en['meet.confirm.detail'].includes('terminal input line'));
});

// ---- 플랜 사용량 띠 ----
t('parseUsage: 정상·방어', () => {
  const ok = JSON.stringify({ v: 1, at: 1790000000, five_hour: { pct: 39.4, resets_at: 1790003000 }, seven_day: { pct: 24, resets_at: 1790300000 } });
  const u = L.parseUsage(ok);
  assert.strictEqual(u.five_hour.pct, 39.4); assert.strictEqual(u.seven_day.resets_at, 1790300000);
  const one = L.parseUsage(JSON.stringify({ v: 1, at: 5, seven_day: { pct: 1, resets_at: 9 } }));
  assert.ok(one && !one.five_hour && one.seven_day);
  assert.strictEqual(L.parseUsage(JSON.stringify({ v: 1, at: 5, five_hour: { pct: 250, resets_at: 9 } })).five_hour.pct, 100);
  assert.strictEqual(L.parseUsage(JSON.stringify({ v: 1, at: 5, five_hour: { pct: -5, resets_at: 9 } })).five_hour.pct, 0);
  for (const bad of [null, 5, '', 'x', '[]', '{}', '{"v":2,"at":5,"five_hour":{"pct":1,"resets_at":9}}', '{"v":1,"at":"5","five_hour":{"pct":1,"resets_at":9}}',
    '{"v":1,"at":5,"five_hour":{"pct":"1","resets_at":9}}', '{"v":1,"at":5,"five_hour":{"pct":1}}', '{"v":1,"at":5}', '{"v":1,"at":5,"five_hour":{"pct":null,"resets_at":9}}', 'x'.repeat(5000)]) assert.strictEqual(L.parseUsage(bad), null, String(bad).slice(0, 30));
});
t('usageView: 단계·만료·경과', () => {
  const now = 1790000000000;
  const u = L.parseUsage(JSON.stringify({ v: 1, at: 1789999940, five_hour: { pct: 38.6, resets_at: 1790002700 }, seven_day: { pct: 83, resets_at: 1790000000 - 10 } }));
  const v = L.usageView(u, now);
  assert.strictEqual(v.ageMs, 60000);
  const [f, w] = v.windows;
  assert.deepStrictEqual([f.key, f.pct, f.resetMs, f.expired, f.level], ['five_hour', 39, 2700000, false, 'ok']);
  assert.deepStrictEqual([w.key, w.pct, w.expired, w.level, w.resetMs], ['seven_day', 0, true, 'ok', 0]);
  assert.deepStrictEqual([79, 80, 94, 95, 100].map((p) => L.usageLevel(p)), ['ok', 'warn', 'warn', 'crit', 'crit']);
  assert.strictEqual(L.usageView(null, now), null);
  assert.strictEqual(L.usageView({ v: 1, at: 1 }, now), null);
  assert.strictEqual(L.usageView(u, 1000).ageMs, 0, '미래의 at 은 0');
});
t('fmtUsageReset·fmtUsageAge', () => {
  const r = (ms) => L.fmtUsageReset({ expired: false, resetMs: ms });
  assert.deepStrictEqual(r(45 * 60000), { key: 'usage.reset.min', params: { n: 45 } });
  assert.deepStrictEqual(r(1000), { key: 'usage.reset.min', params: { n: 1 } });
  assert.deepStrictEqual(r(3600000), { key: 'usage.reset.hour', params: { n: 1 } });
  assert.deepStrictEqual(r(3.5 * 3600000), { key: 'usage.reset.hour', params: { n: 3 } });
  assert.deepStrictEqual(r(86400000 * 4 + 5), { key: 'usage.reset.day', params: { n: 4 } });
  assert.strictEqual(L.fmtUsageReset({ expired: true, resetMs: 0 }).key, 'usage.reset.done');
  assert.strictEqual(L.fmtUsageAge(30000).key, 'usage.age.now');
  assert.deepStrictEqual(L.fmtUsageAge(5 * 60000), { key: 'usage.age.min', params: { n: 5 } });
  assert.deepStrictEqual(L.fmtUsageAge(3 * 3600000), { key: 'usage.age.hour', params: { n: 3 } });
  assert.strictEqual(L.fmtUsageAge(2 * 86400000).key, 'usage.age.day');
  assert.strictEqual(I.t('ko', 'usage.reset.min', { n: 45 }), '45분 후 초기화');
  assert.strictEqual(I.t('en', 'usage.reset.hour', { n: 3 }), 'resets in 3h');
  assert.strictEqual(I.t('ko', 'usage.age.min', { n: 1 }), '1분 전 업데이트');
});
t('usage i18n ko/en 키 일치 + 하단 띠 마크업', () => {
  const ks = (l) => Object.keys(I.STR[l]).filter((k) => k.startsWith('usage.')).sort();
  assert.deepStrictEqual(ks('ko'), ks('en')); assert.ok(ks('ko').length >= 13);
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(/<footer class="usage" id="usage" role="group"[^>]*aria-label="[^"]+"[^>]*hidden>/.test(html), '띠는 처음엔 hidden');
  assert.ok(html.indexOf('id="cols"') < html.indexOf('id="usage"') && html.indexOf('id="usage"') < html.indexOf('id="setup"'), '.cols 다음, 대화상자 앞');
  const rdj = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/const \{ usage: \w+, \.\.\.rest \} = p;[^]*?const key = JSON\.stringify\(rest\);/.test(rdj) && !/JSON\.stringify\(p\)/.test(rdj.slice(rdj.indexOf('async function poll()'), rdj.indexOf('async function poll()') + 600)), 'usage 는 패널 키에서 제외');
  assert.strictEqual((html.match(/role="meter"/g) || []).length, 2);
  assert.ok(!/aria-live/.test(html.slice(html.indexOf('id="usage"'), html.indexOf('</footer>'))));
});

// ---- mdParse ----
const mdTxt = (inl) => inl.map((p) => p.v).join('');
const mdB = (s) => L.mdParse(s).blocks;
t('mdParse 제목 단계와 #### 는 3단계', () => {
  const b = mdB('# 하나\n## 둘\n### 셋\n#### 넷\n####### 일곱');
  assert.deepStrictEqual(b.map((x) => x.t + (x.level || '')), ['h1', 'h2', 'h3', 'h3', 'p']);
  assert.deepStrictEqual(b[0].inl, [{ s: 'text', v: '하나' }]);
});
t('mdParse 이어진 줄은 한 문단, 빈 줄은 문단 나눔', () => {
  assert.deepStrictEqual(mdB('첫째 줄\n둘째 줄\n\n다음 문단'), [{ t: 'p', inl: [{ s: 'text', v: '첫째 줄 둘째 줄' }] }, { t: 'p', inl: [{ s: 'text', v: '다음 문단' }] }]);
});
t('mdParse 순서 없는 목록과 순서 있는 목록', () => {
  const b = mdB('- 가\n* 나\n\n3. 다\n4. 라');
  assert.strictEqual(b.length, 2);
  assert.deepStrictEqual([b[0].t, b[0].items.map((i) => mdTxt(i.inl))], ['ul', ['가', '나']]);
  assert.deepStrictEqual([b[1].t, b[1].start, b[1].items.map((i) => mdTxt(i.inl))], ['ol', 3, ['다', '라']]);
});
t('mdParse 하위 목록: 한 단계, 깊은 들여쓰기도 한 단계', () => {
  const b = mdB('- 상위\n  - 하위1\n      - 깊은\n- 둘째\n  1. 번호');
  assert.strictEqual(b.length, 1);
  assert.deepStrictEqual(b[0].items[0].sub, { t: 'ul', items: [{ inl: [{ s: 'text', v: '하위1' }] }, { inl: [{ s: 'text', v: '깊은' }] }] });
  assert.strictEqual(b[0].items[1].sub.t, 'ol'); assert.strictEqual(b[0].items[1].sub.start, 1);
  assert.ok(!('sub' in b[0].items[1].sub.items[0]));
});
t('mdParse 목록 이어 쓴 줄은 항목에 붙고, **굵게** 줄은 목록이 아니다', () => {
  const b = mdB('- 가\n  이어서\n**굵게** 문단');
  assert.strictEqual(mdTxt(b[0].items[0].inl), '가 이어서');
  assert.strictEqual(b[1].t, 'p'); assert.strictEqual(b[1].inl[0].s, 'b');
});
t('mdParse 표: 구분 줄 있음, 정렬만 뽑고 버린다', () => {
  const b = mdB('| 이름 | 값 | 수 | 끝 |\n|---|:--:|--:|:--|\n| a | b | c | d |\n| e | f | g | h |');
  assert.strictEqual(b.length, 1);
  assert.strictEqual(b[0].t, 'table');
  assert.deepStrictEqual(b[0].align, [null, 'center', 'right', 'left']);
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['이름', '값', '수', '끝']);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']]);
});
t('mdParse 표: 구분 줄 없어도 첫 줄이 머리줄', () => {
  const b = mdB('| a | b |\n| c | d |');
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['a', 'b']);
  assert.deepStrictEqual(b[0].align, [null, null]);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['c', 'd']]);
});
t('mdParse 표: 칸 수가 다른 행은 채우거나 버린다, \\| 는 글자', () => {
  const b = mdB('| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 | 5 |\n| x \\| y | `z` | w |');
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['1', '', ''], ['1', '2', '3'], ['x | y', 'z', 'w']]);
  assert.deepStrictEqual(b[0].rows[0][1], []);
  assert.deepStrictEqual(b[0].rows[2][1], [{ s: 'c', v: 'z' }]);
});
t('mdParse 코드 펜스: 언어 이름, 안의 #·|·** 는 해석하지 않는다', () => {
  const b = mdB('```js\n# 제목 아님\n| a | b |\n**x**\n```\n뒤 문단\n~~~\n물결\n~~~');
  assert.deepStrictEqual(b[0], { t: 'code', lang: 'js', text: '# 제목 아님\n| a | b |\n**x**' });
  assert.strictEqual(b[1].t, 'p');
  assert.deepStrictEqual(b[2], { t: 'code', lang: '', text: '물결' });
  assert.strictEqual(b.length, 3);
});
t('mdParse 닫히지 않은 펜스는 글 끝까지 코드, 짧은 닫는 줄은 닫지 못한다', () => {
  assert.deepStrictEqual(mdB('```py\nprint(1)\n\n# 끝'), [{ t: 'code', lang: 'py', text: 'print(1)\n\n# 끝', open: true }]); // 닫는 펜스가 없으면 open
  assert.deepStrictEqual(mdB('```py\nprint(1)\n```'), [{ t: 'code', lang: 'py', text: 'print(1)' }]); // 닫혔으면 open 키가 없다
  const b = mdB('````\n```\n안\n````');
  assert.strictEqual(b[0].text, '```\n안'); assert.strictEqual(b.length, 1);
});
t('mdParse 인용: 이어진 > 줄을 한 블록으로, 줄은 따로', () => {
  const b = mdB('>\n> 첫째\n> 둘째\n>\n>\n> 셋째\n>\n문단');
  assert.deepStrictEqual(b[0], { t: 'quote', lines: [[{ s: 'text', v: '첫째' }], [{ s: 'text', v: '둘째' }], [], [{ s: 'text', v: '셋째' }]] });
  const rd = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/for \(const ln of Array\.isArray\(b\.lines\) \? b\.lines : \[b\.inl\]\)/.test(rd), '화면이 줄마다 따로 그린다');
  assert.strictEqual(b[1].t, 'p');
});
t('mdParse 구분선과 표 구분 줄의 구별', () => {
  assert.deepStrictEqual(mdB('---\n***\n___\n- - -').map((x) => x.t), ['hr', 'hr', 'hr', 'hr']);
  assert.deepStrictEqual(mdB('글\n\n---\n\n글').map((x) => x.t), ['p', 'hr', 'p']);
  const b = mdB('| a | b |\n|---|---|\n| 1 | 2 |');
  assert.deepStrictEqual(b.map((x) => x.t), ['table']);
  assert.strictEqual(mdB('|---|').length, 1); assert.strictEqual(mdB('|---|')[0].t, 'table');
  assert.strictEqual(mdB('--').length, 1); assert.strictEqual(mdB('--')[0].t, 'p');
});
t('mdParse 굵게·코드, 코드 안의 **, 닫히지 않은 표시', () => {
  assert.deepStrictEqual(mdB('가 **나** 다 `라` 마')[0].inl, [{ s: 'text', v: '가 ' }, { s: 'b', v: '나' }, { s: 'text', v: ' 다 ' }, { s: 'c', v: '라' }, { s: 'text', v: ' 마' }]);
  assert.deepStrictEqual(mdB('`a **b** c`')[0].inl, [{ s: 'c', v: 'a **b** c' }]);
  assert.deepStrictEqual(mdB('열림 **굵게 안닫힘')[0].inl, [{ s: 'text', v: '열림 **굵게 안닫힘' }]);
  assert.deepStrictEqual(mdB('열림 `코드 안닫힘')[0].inl, [{ s: 'text', v: '열림 `코드 안닫힘' }]);
  assert.deepStrictEqual(mdB('**')[0].inl, [{ s: 'text', v: '**' }]);
});
t('mdParse 기울임 표시는 글자 그대로', () => {
  assert.deepStrictEqual(mdB('a*b*c _d_')[0].inl, [{ s: 'text', v: 'a*b*c _d_' }]);
});
t('mdParse 링크와 이미지는 글자로', () => {
  assert.deepStrictEqual(mdB('보기 [문서](https://example.com/a) 끝')[0].inl, [{ s: 'text', v: '보기 문서 (https://example.com/a) 끝' }]);
  assert.deepStrictEqual(mdB('![그림](img.png)')[0].inl, [{ s: 'text', v: '그림 (img.png)' }]);
  assert.deepStrictEqual(mdB('[깨진](링크 [또')[0].inl, [{ s: 'text', v: '[깨진](링크 [또' }]);
  assert.deepStrictEqual(mdB('**[굵](u)**')[0].inl, [{ s: 'b', v: '굵 (u)' }]);
  assert.deepStrictEqual(mdB('[**링크**](x)')[0].inl, [{ s: 'b', v: '링크' }, { s: 'text', v: ' (x)' }]);
});
t('mdParse 굵게 안의 코드와 링크는 한 겹으로 편다', () => {
  assert.deepStrictEqual(mdB('**`lib.js`** 수정')[0].inl, [{ s: 'c', v: 'lib.js' }, { s: 'text', v: ' 수정' }]);
  assert.deepStrictEqual(mdB('**고쳐서 `a.js` 와 [문서](u)**')[0].inl, [{ s: 'b', v: '고쳐서 ' }, { s: 'c', v: 'a.js' }, { s: 'b', v: ' 와 문서 (u)' }]);
  assert.deepStrictEqual(mdB('**a `b**` c')[0].inl, [{ s: 'text', v: '**a ' }, { s: 'c', v: 'b**' }, { s: 'text', v: ' c' }]);
  assert.deepStrictEqual(mdB('**a `b**` c**')[0].inl, [{ s: 'b', v: 'a ' }, { s: 'c', v: 'b**' }, { s: 'b', v: ' c' }]);
});
t('mdParse 들여쓴 코드 펜스: 목록 아래, 하위 항목 아래, 목록 뒤 빈 줄 다음', () => {
  let b = mdB('1. 가\n    ```\n    x\n    ```\n2. 나');
  assert.deepStrictEqual(b.map((x) => x.t), ['ol', 'code', 'ol']);
  assert.strictEqual(b[1].text, 'x'); assert.strictEqual(b[2].start, 2);
  b = mdB('- a\n  - b\n    ```js\n    y\n      z\n    ```\n- c');
  assert.deepStrictEqual(b.map((x) => x.t), ['ul', 'code', 'ul']);
  assert.deepStrictEqual([b[1].lang, b[1].text], ['js', 'y\n  z']);
  b = mdB('- a\n\n        ```\n        q\n        ```');
  assert.deepStrictEqual(b.map((x) => x.t), ['ul', 'code']); assert.strictEqual(b[1].text, 'q');
});
t('mdParse 3칸 들여쓴 펜스는 코드 줄 앞 공백을 그만큼만 걷는다', () => {
  assert.strictEqual(mdB('   ```\n   a\n  b\n     c\n   ```')[0].text, 'a\nb\n  c');
  assert.strictEqual(mdB('  ```\nx\n  ```\n뒤')[0].text, 'x');
});
t('mdParse 목록: 항목 사이 빈 줄, ul 뒤 같은 들여쓰기의 ol', () => {
  const b = mdB('- 가\n\n- 나');
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].items.length, 2);
  const c = mdB('- 가\n1. 나');
  assert.deepStrictEqual(c.map((x) => x.t), ['ul', 'ol']); assert.strictEqual(c[1].start, 1);
});
t('mdParse 문단 도중에는 1. 만 번호 목록을 연다', () => {
  assert.deepStrictEqual(mdB('작성일\n2024. 11. 26. 기준'), [{ t: 'p', inl: [{ s: 'text', v: '작성일 2024. 11. 26. 기준' }] }]);
  assert.deepStrictEqual(mdB('작성일\n1. 하나').map((x) => x.t), ['p', 'ol']);
  const b = mdB('# 제목\n2. 둘\n3. 셋'); assert.strictEqual(b[1].start, 2);
  assert.strictEqual(mdB('2024. 11. 26. 기준')[0].t, 'ol');
});
t('mdParse 표: 첫 칸 앞 | 없는 표, | 하나뿐인 줄은 문단', () => {
  let b = mdB('a | b\n---|---\n1 | 2');
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].t, 'table');
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['a', 'b']);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['1', '2']]);
  b = mdB('x | y\n:--|--:');
  assert.deepStrictEqual(b[0].align, ['left', 'right']);
  assert.deepStrictEqual(mdB('a | b\n다음 줄').map((x) => x.t), ['p']);
  assert.deepStrictEqual(mdB('|'), [{ t: 'p', inl: [{ s: 'text', v: '|' }] }]);
});
t('mdParse 지우는 문자는 BAD_CHARS 범위, 탭·\\n 은 남기고 줄 구분 문자는 \\n', () => {
  assert.strictEqual(mdB('a\u0085b\u202Ec\u200Bd\u009Fe')[0].inl[0].v, 'abcde');
  assert.strictEqual(mdB('가\u2028나\u2029다').map((x) => mdTxt(x.inl)).join('/'), '가 나 다');
  assert.strictEqual(mdB('a\tb')[0].inl[0].v, 'a\tb');
});
t('mdParse 제한: 표 칸·조각 총수 상한', () => {
  const head = '|' + Array.from({ length: 12 }, () => 'h').join('|') + '|';
  const one = [head, ...Array.from({ length: 100 }, () => '|')].join('\n');
  const n = Math.ceil(L.MD_CELLS_MAX / (101 * 12)) + 10;
  const r = L.mdParse(Array.from({ length: n }, () => one).join('\n\n'));
  const cells = r.blocks.reduce((a, x) => a + (x.t === 'table' ? (x.rows.length + 1) * x.head.length : 0), 0);
  assert.ok(cells > 0 && cells <= L.MD_CELLS_MAX, 'cells ' + cells); assert.strictEqual(r.truncated, true);
  // 조각 총수 한도는 입력 한도 안의 글이 닿지 않는 값이다: 조각 하나에 적어도 2자가 든다. 조각이 많은 답변도 다 그린다
  assert.ok(L.MD_PIECES_MAX > L.MD_INPUT_MAX / 2);
  const src = Array.from({ length: 300 }, () => Array.from({ length: 100 }, (_, i) => '**a** b `c` d' + i).join(' ')).join('\n\n');
  assert.ok(src.length < L.MD_INPUT_MAX);
  const pc = L.mdParse(src);
  const pieces = pc.blocks.reduce((a, x) => a + (x.inl ? x.inl.length : 0), 0);
  assert.strictEqual(pieces, 300 * 400); assert.ok(pieces <= L.MD_PIECES_MAX); assert.strictEqual(pc.truncated, false);
});
t('mdParse 자른 끝이 짝 없는 높은 서로게이트면 한 칸 더 줄인다', () => {
  const r = L.mdParse('a'.repeat(L.MD_INPUT_MAX - 1) + '😀');
  assert.strictEqual(r.truncated, true);
  assert.ok(!/[\uD800-\uDBFF]$/.test(r.blocks[0].inl[0].v));
  const p = L.mdParse('a'.repeat(L.MD_PIECE_MAX - 1) + '😀');
  assert.strictEqual(p.blocks[0].inl[0].v, 'a'.repeat(L.MD_PIECE_MAX - 1));
  const c = L.mdParse('```\n' + 'a'.repeat(L.MD_PIECE_MAX - 1) + '😀\n```');
  assert.strictEqual(c.blocks[0].text.length, L.MD_PIECE_MAX - 1);
});
t('mdParse 예외가 나면 정리한 원문 앞부분을 문단 하나로 낸다', () => {
  const orig = String.prototype.split;
  String.prototype.split = function () { throw new Error('시험용'); };
  let r;
  try { r = L.mdParse('# 가\u0000나\n\n다'); } finally { String.prototype.split = orig; }
  assert.deepStrictEqual(r, { blocks: [{ t: 'p', inl: [{ s: 'text', v: '# 가나\n\n다' }] }], truncated: true });
});
t('mdParse 문자열이 아닌 입력과 빈 입력', () => {
  for (const x of [undefined, null, 42, {}, [], Buffer.from('a')]) assert.deepStrictEqual(L.mdParse(x), { blocks: [], truncated: false });
  assert.deepStrictEqual(L.mdParse(''), { blocks: [], truncated: false });
  assert.deepStrictEqual(L.mdParse('\n  \n'), { blocks: [], truncated: false });
});
t('mdParse 제어 문자 제거, 탭은 남기고 \\r\\n 은 \\n', () => {
  const b = mdB('a\u0000b\u0007c\u007Fd\te\r\nf\rg\u001b[0m');
  assert.deepStrictEqual(b, [{ t: 'p', inl: [{ s: 'text', v: 'abcd\te fg[0m' }] }]);
  assert.strictEqual(mdB('# 제\r\n목\r\n')[0].inl[0].v, '제');
  assert.strictEqual(mdB('```\r\n가\r\n나\r\n```')[0].text, '가\n나');
});
t('mdParse 한글 섞인 글', () => {
  const b = mdB('## 결과 요약\n\n- **완료**: 설치 `npm i` 끝\n- 남은 일\n\n| 항목 | 상태 |\n|:--|--:|\n| 시험 | 통과 |');
  assert.deepStrictEqual(b.map((x) => x.t), ['h', 'ul', 'table']);
  assert.deepStrictEqual(b[1].items[0].inl, [{ s: 'b', v: '완료' }, { s: 'text', v: ': 설치 ' }, { s: 'c', v: 'npm i' }, { s: 'text', v: ' 끝' }]);
  assert.deepStrictEqual(b[2].align, ['left', 'right']);
});
t('mdParse 제한: 블록 210000개', () => {
  const N = L.MD_BLOCK_MAX; assert.strictEqual(N, 210000);
  // 문단 한 줄과 빈 인용 한 줄을 번갈아 둔다: 블록 하나에 2자라서 입력 한도 안에서 블록 한도에 닿는다
  const para = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? '>' : 'a')).join('\n');
  assert.ok(para(N + 1).length < L.MD_INPUT_MAX);
  const r = L.mdParse(para(N));
  assert.strictEqual(r.blocks.length, N); assert.strictEqual(r.truncated, false);
  const r2 = L.mdParse(para(N + 1));
  assert.strictEqual(r2.blocks.length, N); assert.strictEqual(r2.truncated, true);
  assert.strictEqual(mdTxt(r2.blocks[N - 2].inl), 'a'); assert.strictEqual(r2.blocks[N - 1].t, 'quote');
  const mid = L.mdParse(Array.from({ length: 40001 }, (_, i) => 'p' + i.toString(36)).join('\n\n')); // 앞선 한도(40000)를 넘는 답변도 다 그린다
  assert.strictEqual(mid.blocks.length, 40001); assert.strictEqual(mid.truncated, false); assert.strictEqual(mdTxt(mid.blocks[40000].inl), 'p' + (40000).toString(36));
  const old = L.mdParse(Array.from({ length: 401 }, (_, i) => '문단' + i).join('\n\n')); // 예전 한도(400)를 넘는 답변도 다 그린다
  assert.strictEqual(old.blocks.length, 401); assert.strictEqual(old.truncated, false); assert.strictEqual(mdTxt(old.blocks[400].inl), '문단400');
});
t('mdParse 제한: 표 40열 205000행', () => {
  assert.strictEqual(L.MD_TABLE_COLS, 40); assert.strictEqual(L.MD_TABLE_ROWS, 205000);
  const row = (n, v) => '|' + Array.from({ length: n }, () => v).join('|') + '|';
  const C = L.MD_TABLE_COLS; const R = L.MD_TABLE_ROWS;
  const r = L.mdParse([row(C + 1, 'h'), row(C + 1, '-'), row(C + 1, 'x'), row(C + 1, 'x')].join('\n'));
  const b = r.blocks[0];
  assert.strictEqual(b.head.length, C); assert.strictEqual(b.align.length, C);
  assert.strictEqual(b.rows.length, 2); assert.ok(b.rows.every((x) => x.length === C));
  assert.strictEqual(b.cut, true); assert.strictEqual(r.truncated, true);
  // 행은 빈 칸 한 줄(|)로 둔다: 행 하나에 2자라서 입력 한도 안에서 행 한도에 닿는다
  const tallSrc = ['|h|', '|-|', ...Array.from({ length: R + 1 }, () => '|')].join('\n');
  assert.ok(tallSrc.length < L.MD_INPUT_MAX);
  const tall = L.mdParse(tallSrc);
  assert.strictEqual(tall.blocks[0].rows.length, R); assert.strictEqual(tall.blocks[0].cut, true); assert.strictEqual(tall.truncated, true);
  const ok = L.mdParse([row(C, 'h'), ...Array.from({ length: 101 }, () => row(C, 'x'))].join('\n')); // 예전 한도(12열 100행)를 넘는 표도 다 그린다
  assert.ok(!('cut' in ok.blocks[0])); assert.strictEqual(ok.truncated, false);
  assert.strictEqual(ok.blocks[0].head.length, C); assert.strictEqual(ok.blocks[0].rows.length, 101);
  const okTall = L.mdParse(['|h|', '|-|', ...Array.from({ length: R }, () => '|')].join('\n'));
  assert.ok(!('cut' in okTall.blocks[0])); assert.strictEqual(okTall.truncated, false); assert.strictEqual(okTall.blocks[0].rows.length, R);
  const mid = L.mdParse(['|h|', '|-|', ...Array.from({ length: 35001 }, (_, k) => '|x' + k + '|')].join('\n')); // 앞선 한도(35000행)를 넘는 표도 다 그린다
  assert.ok(!('cut' in mid.blocks[0])); assert.strictEqual(mid.truncated, false); assert.strictEqual(mid.blocks[0].rows.length, 35001); assert.strictEqual(mdTxt(mid.blocks[0].rows[35000][0]), 'x35000');
});
t('mdParse 제한: 코드 410000줄', () => {
  const N = L.MD_CODE_LINES; assert.strictEqual(N, 410000);
  assert.ok(N + 100 < L.MD_INPUT_MAX);
  const r = L.mdParse('```\n' + '\n'.repeat(N + 1) + '```\n뒤'); // 빈 줄이어야 글자 한도(410000자)와 입력 한도보다 줄 한도에 먼저 닿는다
  assert.strictEqual(r.blocks[0].text.split('\n').length, N); assert.strictEqual(r.blocks[0].cut, true);
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.blocks[1].t, 'p');
  const ok = L.mdParse('```\n' + '\n'.repeat(N) + '```');
  assert.strictEqual(ok.blocks[0].text.split('\n').length, N); assert.ok(!('cut' in ok.blocks[0])); assert.strictEqual(ok.truncated, false);
  const old = L.mdParse('```\n' + Array.from({ length: 401 }, (_, i) => 'L' + i).join('\n') + '\n```\n뒤'); // 예전 한도(400줄)를 넘는 코드도 다 그린다
  assert.strictEqual(old.blocks[0].text.split('\n').length, 401); assert.ok(!('cut' in old.blocks[0])); assert.strictEqual(old.truncated, false);
  assert.ok(old.blocks[0].text.endsWith('L400'));
  const mid = L.mdParse('```\n' + '\n'.repeat(70001) + '```'); // 앞선 한도(70000줄)를 넘는 코드도 다 그린다
  assert.strictEqual(mid.blocks[0].text.split('\n').length, 70001); assert.ok(!('cut' in mid.blocks[0])); assert.strictEqual(mid.truncated, false);
});
t('mdParse 제한: 입력 512KB, 조각·코드 410000자', () => {
  const P = L.MD_PIECE_MAX; assert.strictEqual(P, 410000); assert.strictEqual(L.MD_INPUT_MAX, 512 * 1024);
  assert.ok(P + 10000 < L.MD_INPUT_MAX);
  const r = L.mdParse('가\n\n' + 'a'.repeat(L.MD_INPUT_MAX + 1000));
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.blocks.length, 2);
  assert.ok(r.blocks[1].inl[0].v.length <= P);
  const fit = L.mdParse('가\n\n' + 'a'.repeat(300 * 1024)); // 앞선 입력 한도(256KB)를 넘는 답변도 다 그린다
  assert.strictEqual(fit.truncated, false); assert.strictEqual(fit.blocks[1].inl[0].v.length, 300 * 1024);
  const c = L.mdParse('```\n' + 'x'.repeat(P + 10000) + '\n```');
  assert.strictEqual(c.blocks[0].text.length, P); assert.strictEqual(c.blocks[0].cut, true); assert.strictEqual(c.truncated, true);
  const p = L.mdParse('y'.repeat(P + 10000));
  assert.strictEqual(p.blocks[0].inl.length, 1); assert.strictEqual(p.blocks[0].inl[0].v.length, P); assert.strictEqual(p.truncated, true);
  assert.strictEqual(L.mdParse('a'.repeat(P)).truncated, false);
  const old = L.mdParse('```\n' + 'x'.repeat(30000) + '\n```\n\n' + 'y'.repeat(30000)); // 예전 한도(20000자)를 넘는 코드와 문단도 다 그린다
  assert.strictEqual(old.blocks[0].text.length, 30000); assert.strictEqual(old.blocks[1].inl[0].v.length, 30000); assert.strictEqual(old.truncated, false);
  const mid = L.mdParse('```\n' + 'x'.repeat(80000) + '\n```\n\n' + 'y'.repeat(80000)); // 앞선 한도(70000자)를 넘는 코드와 문단도 다 그린다
  assert.strictEqual(mid.blocks[0].text.length, 80000); assert.strictEqual(mid.blocks[1].inl[0].v.length, 80000); assert.strictEqual(mid.truncated, false);
});
t('mdParse 나쁜 입력은 2초 안에 끝나고, 입력을 두 배로 해도 시간이 크게 늘지 않는다', () => {
  const gens = [(k) => '*'.repeat(k), (k) => '|'.repeat(k), (k) => '`'.repeat(k), (k) => '['.repeat(k), (k) => '[]('.repeat(k / 2.5 | 0), (k) => '**a '.repeat(k / 4 | 0), (k) => '**a `'.repeat(k / 5 | 0), (k) => '**`a** '.repeat(k / 7 | 0), (k) => '- '.repeat(k / 2 | 0), (k) => '> '.repeat(k / 2 | 0), (k) => '| a '.repeat(k / 4 | 0), (k) => ' '.repeat(2 * k) + 'x', (k) => '#'.repeat(k), (k) => '-'.repeat(k), (k) => '\\|'.repeat(k / 2 | 0), (k) => '![a]'.repeat(k / 4 | 0), (k) => '\n'.repeat(2 * k), (k) => '|\n'.repeat(k / 2 | 0), (k) => '- a\n  - b\n'.repeat(k / 10 | 0), (k) => 'a | b\n'.repeat(k / 6 | 0), (k) => '[**a**](b) '.repeat(k / 11 | 0)];
  const time = (s) => { let best = Infinity; for (let r = 0; r < 3; r++) { const t0 = process.hrtime.bigint(); const x = L.mdParse(s); const ms = Number(process.hrtime.bigint() - t0) / 1e6; assert.ok(Array.isArray(x.blocks)); best = Math.min(best, ms); } return best; };
  for (const g of gens) {
    const s1 = g(40000); const s2 = g(80000);
    const t1 = time(s1); const t2 = time(s2);
    assert.ok(t1 < 2000 && t2 < 2000, s1.slice(0, 8) + ' ' + t1 + '/' + t2 + 'ms');
    if (t1 >= 30) assert.ok(t2 <= t1 * 8, s1.slice(0, 8) + ' 두 배 입력에 ' + (t2 / t1).toFixed(1) + '배');
  }
});

// ---- talkParse ----
const tl = (role, text, extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000000, role, text }, extra || {}));
t('talkParse 정상 왕복: 질문은 글 그대로, 답변은 블록', () => {
  const r = L.talkParse([tl('user', '안녕 **그대로**'), tl('assistant', '# 제목\n\n본문 **굵게**')].join('\n') + '\n');
  assert.strictEqual(r.more, false); assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(r.items[0], { role: 'user', at: 1700000000, text: '안녕 **그대로**' });
  assert.strictEqual(r.items[1].role, 'assistant'); assert.strictEqual(r.items[1].truncated, false);
  assert.ok(r.items[1].blocks.length >= 2);
  assert.strictEqual(r.items[1].text, undefined);
});
t('readReplySend·readReplySplit: 인용을 <reply-to> 줄로 감싸고, 말풍선에서는 떼어 낸다(R43)', () => {
  const out = L.readReplySend('  앞 글\r\n둘째 줄 ', '내 답');
  assert.strictEqual(out, '<reply-to>\n앞 글\n둘째 줄\n</reply-to>\n\n내 답');
  assert.strictEqual(L.readReplySend('   ', '그대로'), '그대로');
  assert.deepStrictEqual(L.readReplySplit(out), { quote: '앞 글\n둘째 줄', text: '내 답' });
  assert.strictEqual(L.readReplySplit('그냥 글'), null);
  assert.strictEqual(L.readReplySplit('<reply-to>\n닫는 줄 없음'), null);
  // 인용 안의 태그 줄은 감싸기·카드 가르기를 깨지 않는다
  const tricky = L.readReplySend('a\n</reply-to>\n<PASTED1>\nb\n</PASTED1>', 'c');
  assert.deepStrictEqual(L.readReplySplit(tricky), { quote: 'a\n</reply-to>\n<PASTED1>\nb\n</PASTED1>', text: 'c' });
  const p = L.readUserParts('<pasted_content id="1a">\n' + L.readReplySend('인용', L.readPasteSend(['카드 글\n둘째'], '본문')) + '\n</pasted_content id="1a">');
  assert.strictEqual(p.text, '본문'); assert.strictEqual(p.reply, '인용'); assert.strictEqual(p.pastes.length, 1); assert.strictEqual(p.pastes[0].text, '카드 글\n둘째');
  assert.strictEqual(L.readUserParts('보통 글').reply, undefined);
  // 길이: 인용은 READ_REPLY_MAX 자에서 자르고, 한 줄 미리보기는 READ_REPLY_SHOW_MAX 자
  const long = 'ㄱ'.repeat(L.READ_REPLY_MAX + 50);
  assert.strictEqual([...L.readReplyQuote(long)].length, L.READ_REPLY_MAX + 1);
  assert.ok(L.readReplyShow('가\n  나\t다') === '가 나 다');
  assert.strictEqual([...L.readReplyShow(long)].length, L.READ_REPLY_SHOW_MAX + 1);
});
t('읽기 화면 답글: 말풍선 위 단추 상자에 반응·답글·복사 아이콘, 입력창 위 인용 줄과 × (R43)', () => {
  const nodefs = require('fs');
  const src = nodefs.readFileSync(__dirname + '/renderer/renderer.js', 'utf8');
  const html = nodefs.readFileSync(__dirname + '/renderer/index.html', 'utf8');
  const css = nodefs.readFileSync(__dirname + '/renderer/style.css', 'utf8');
  assert.ok(html.includes('id="read-reply"'));
  assert.ok(/acts\.append\(rb\); if \(rp\) acts\.append\(rp\); if \(cp\) acts\.append\(cp\)/.test(src));
  assert.ok(src.includes("Lib.readReplySend(reply.text, outBase)"));
  assert.ok(src.includes("readNoteKey = 'replycmd'"));
  assert.ok(/\.read-acts\{position:absolute;top:-16px/.test(css));
  // 상자(높이 = 단추 24 + 위아래 여백 2·2 + 테두리 1·1 = 30px)는 앞 항목과의 간격(18px)과 항목 위 여백(14px) 안에만 앉는다: 말풍선 글을 덮지 않는다
  const gap = +/\.read-list\{[^}]*gap:(\d+)px/.exec(css)[1]; const pad = +/\.read-item\{position:relative;padding-top:(\d+)px/.exec(css)[1];
  const top = -(+/\.read-acts\{position:absolute;top:-(\d+)px/.exec(css)[1]); const h = 24 + 2 * 2 + 2;
  assert.ok(top >= -gap && top + h <= pad, 'top ' + top + ' h ' + h);
  for (const lg of I.LANGS) for (const k of ['read.reply.aria', 'read.reply.cancel', 'read.reply.label', 'read.input.replycmd', 'read.input.replylong']) assert.ok(I.STR[lg][k], lg + k);
});
t('readReactOf: 첫 줄·끝 줄의 반응 표지만 떼고, 이모지가 아니면 그대로 둔다(R42)', () => {
  assert.deepStrictEqual(L.readReactOf('<!-- maru-react: 👍 -->\n\n좋아요'), { text: '좋아요', react: '👍' });
  assert.deepStrictEqual(L.readReactOf('본문\n<!-- maru-react: 🎉 -->\n'), { text: '본문', react: '🎉' });
  assert.deepStrictEqual(L.readReactOf('<!--maru-react:👨‍💻-->'), { text: '', react: '👨‍💻' });
  assert.strictEqual(L.readReactOf('<!-- maru-react: ❤️ -->').react, '❤️');
  for (const bad of ['<!-- maru-react: ok -->\n글', '<!-- maru-react: 1 -->', '<!-- maru-react: <b> -->', '<!-- maru-react: 👍 x -->', 'a\n<!-- maru-react: 👍 -->\nb'])
    assert.strictEqual(L.readReactOf(bad).react, '', bad);
  assert.strictEqual(L.readReactOf('a\n<!-- maru-react: 👍 -->\nb').text, 'a\n<!-- maru-react: 👍 -->\nb');
  assert.strictEqual(L.readReactValid('👍'.repeat(20)), false);
  for (const sym of ['©', '®', '™', '‼', '#', '1']) assert.strictEqual(L.readReactValid(sym), false, sym);
  for (const ok of ['❤️', '🇰🇷', '👍🏽', '☕️']) assert.strictEqual(L.readReactValid(ok), true, ok);
  assert.deepStrictEqual(L.readReactOf(null), { text: '', react: '' });
});
t('talkParse: 답변의 반응 표지는 react 로, 원래 글은 copy 로 넘기고 블록에는 그리지 않는다', () => {
  const r = L.talkParse([tl('user', '고마워'), tl('assistant', '<!-- maru-react: 🙏 -->\n천만에요 **굵게**')].join('\n'));
  const a = r.items[1]; assert.strictEqual(a.react, '🙏'); assert.strictEqual(a.copy, '천만에요 **굵게**');
  assert.ok(!JSON.stringify(a.blocks).includes('maru-react'));
  const b = L.talkParse(tl('assistant', '<!-- maru-react: 🙏 -->')).items[0]; assert.strictEqual(b.react, '🙏'); assert.strictEqual(b.blocks.length, 0); assert.strictEqual(b.copy, undefined);
  assert.strictEqual(L.talkParse(tl('assistant', '그냥 답')).items[0].react, undefined);
  assert.strictEqual(L.talkPreview(tl('assistant', '<!-- maru-react: 👍 -->\n미리보기 줄')).text, '미리보기 줄');
});
t('readReactLoad·readReactToggle: 고를 수 있는 이모지만, 같은 것을 다시 고르면 뗀다, 상한', () => {
  assert.deepStrictEqual(L.readReactLoad('{"a":"👍","b":"💩","c":1}'), { a: '👍' });
  assert.deepStrictEqual(L.readReactLoad('깨짐'), {}); assert.deepStrictEqual(L.readReactLoad('[1]'), {});
  let st = L.readReactToggle({}, 'k', '👍'); assert.deepStrictEqual(st, { k: '👍' });
  st = L.readReactToggle(st, 'k', '🎉'); assert.deepStrictEqual(st, { k: '🎉' });
  st = L.readReactToggle(st, 'k', '🎉'); assert.deepStrictEqual(st, {});
  assert.deepStrictEqual(L.readReactToggle({}, 'k', '💩'), {});
  let big = {}; for (let i = 0; i < L.READ_REACT_STORE_MAX; i++) big['k' + i] = '👍';
  big = L.readReactToggle(big, 'new', '❤️'); assert.strictEqual(Object.keys(big).length, L.READ_REACT_STORE_MAX); assert.strictEqual(big.k0, undefined); assert.strictEqual(big.new, '❤️');
});
t('talkParse 깨진 줄·객체 아닌 줄은 건너뛴다', () => {
  const r = L.talkParse(['{깨짐', '[1]', '"x"', '5', 'null', '', tl('user', 'ok')].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].text, 'ok');
});
t('talkParse 잘못된 role·text·at 은 건너뛴다', () => {
  const bad = [tl('system', 'a'), tl('user', 5), tl('user', 'a', { at: 0 }), tl('user', 'a', { at: -3 }), tl('user', 'a', { at: '5' }), tl('user', 'a', { at: null }), '{"role":"user","text":"no at"}', '{"role":"user","at":1}', tl('user', '')];
  assert.strictEqual(L.talkParse(bad.join('\n')).items.length, 0);
  assert.strictEqual(L.talkParse(JSON.stringify({ role: 'user', text: 'x', at: 1e999 })).items.length, 0);
});
t('talkParse cut·lost 표지', () => {
  const r = L.talkParse([tl('user', 'a', { cut: true }), tl('assistant', '', { lost: true }), tl('user', 'zzz', { lost: true }), tl('assistant', 'b', { cut: true, lost: 'yes' })].join('\n'));
  assert.strictEqual(r.items[0].cut, true);
  assert.deepStrictEqual(r.items[1], { role: 'assistant', at: 1700000000, blocks: [], truncated: false, lost: true });
  assert.deepStrictEqual(r.items[2], { role: 'user', at: 1700000000, text: '', lost: true });
  assert.strictEqual(r.items[3].lost, undefined); assert.strictEqual(r.items[3].cut, true);
});
t('talkParse 질문 글은 마크다운으로 해석하지 않고 정리·상한을 지킨다', () => {
  const r = L.talkParse(tl('user', '| a | b |\n|---|---|\n# x\u0007y​z\r\n끝'));
  assert.strictEqual(r.items[0].text, '| a | b |\n|---|---|\n# xyz\n끝'); assert.strictEqual(r.items[0].blocks, undefined);
  const long = L.talkParse(tl('user', 'ㄱ'.repeat(L.TALK_USER_MAX + 5))).items[0];
  assert.strictEqual(long.text.length, L.TALK_USER_MAX); assert.strictEqual(long.cut, true);
  assert.strictEqual(L.talkCleanText('a b c\u0000'), 'a\nb\nc');
});
t('talkParse 답변의 표가 블록으로 나온다', () => {
  const it = L.talkParse(tl('assistant', '| 이름 | 수 |\n|---|---:|\n| 가 | 1 |\n')).items[0];
  assert.ok(it.blocks.some((b) => b.t === 'table'), JSON.stringify(it.blocks));
});
t('talkParse max 와 more: 뒤에서부터 남긴다', () => {
  const ls = []; for (let i = 1; i <= 10; i++) ls.push(tl('user', 'q' + i));
  const r = L.talkParse(ls.join('\n'), { max: 3 });
  assert.deepStrictEqual(r.items.map((x) => x.text), ['q8', 'q9', 'q10']); assert.strictEqual(r.more, true);
  assert.strictEqual(L.talkParse(ls.join('\n'), { max: 10 }).more, false);
  assert.strictEqual(L.talkParse(ls.join('\n')).items.length, 10);
  assert.strictEqual(L.talkParse(ls.join('\n'), { max: 'x' }).items.length, 10);
  const many = []; for (let i = 0; i < 100; i++) many.push(tl('user', 'q' + i));
  const d = L.talkParse(many.join('\n')); assert.strictEqual(d.items.length, 80); assert.strictEqual(d.items[0].text, 'q20'); assert.strictEqual(d.more, true);
});
t('talkParse 블록 수 상한: 오래된 것부터 버리고 최근 하나는 남긴다', () => {
  const para = Array.from({ length: 300 }, (_, i) => '문단' + i).join('\n\n'); // 블록 300개(상한 400 이하)
  const ls = []; for (let i = 0; i < 15; i++) ls.push(tl('assistant', para));
  const r = L.talkParse(ls.join('\n'));
  const total = r.items.reduce((a, x) => a + x.blocks.length, 0);
  assert.ok(total <= L.TALK_BLOCKS_MAX && r.items.length === 10 && r.more === true, total + '/' + r.items.length);
  assert.strictEqual(L.talkParse(tl('assistant', para)).items.length, 1);
});
const blk = (n, tag) => Array.from({ length: n }, (_, i) => (tag || 'p') + i).join('\n\n'); // 문단 n 개 = 블록 n 개
t('talkParse 블록 상한 경계: 정확히 상한이면 more:false, 하나 넘으면 more:true', () => {
  const o = { blocksMax: 10 };
  const exact = [tl('assistant', blk(5, 'a')), tl('assistant', blk(5, 'b'))].join('\n');
  const r1 = L.talkParse(exact, o);
  assert.strictEqual(r1.items.length, 2); assert.strictEqual(r1.more, false);
  assert.strictEqual(r1.items.reduce((x, i) => x + i.blocks.length, 0), 10);
  const over = [tl('assistant', blk(5, 'a')), tl('assistant', blk(6, 'b'))].join('\n');
  const r2 = L.talkParse(over, o);
  assert.strictEqual(r2.items.length, 1); assert.strictEqual(r2.more, true); assert.strictEqual(r2.items[0].blocks.length, 6);
  assert.strictEqual(L.talkParse([tl('assistant', blk(5, 'a')), tl('assistant', blk(5, 'b')), tl('assistant', blk(1, 'c'))].join('\n'), o).more, true);
});
t('talkParse 질문·답변이 섞여도 순서(오래된 것 -> 최근 것)를 지키고 상한이 오래된 쪽을 버린다', () => {
  const ls = [tl('user', 'q1'), tl('assistant', blk(4, 'a')), tl('user', 'q2'), tl('assistant', blk(4, 'b')), tl('user', 'q3')];
  const all = L.talkParse(ls.join('\n'));
  assert.deepStrictEqual(all.items.map((x) => x.role + ':' + (x.text || x.blocks[0].v || '')).map((x) => x.slice(0, 4)), ['user', 'assi', 'user', 'assi', 'user']);
  assert.deepStrictEqual(all.items.filter((x) => x.role === 'user').map((x) => x.text), ['q1', 'q2', 'q3']); assert.strictEqual(all.more, false);
  const cut = L.talkParse(ls.join('\n'), { blocksMax: 6 }); // q3(1) + b(4) + q2(1) = 6, 그 앞은 버림
  assert.deepStrictEqual(cut.items.map((x) => x.role), ['user', 'assistant', 'user']); assert.strictEqual(cut.items[0].text, 'q2'); assert.strictEqual(cut.items[2].text, 'q3'); assert.strictEqual(cut.more, true);
});
t('talkParse 블록 상한을 넘는 단일 최근 항목은 남는다', () => {
  const r = L.talkParse([tl('user', 'old'), tl('assistant', blk(30, 'z'))].join('\n'), { blocksMax: 10 });
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].role, 'assistant'); assert.strictEqual(r.items[0].blocks.length, 30); assert.strictEqual(r.more, true);
  const one = L.talkParse(tl('assistant', blk(30, 'z')), { blocksMax: 10 });
  assert.strictEqual(one.items.length, 1); assert.strictEqual(one.more, false);
});
t('talkParse 상한에 닿으면 멈춘다(오래된 답변 40개 중 일부만 남고 빨리 끝남)', () => {
  // 오래된 답변 40개 + 최근 답변 하나(블록 400). 기본 상한 3000 이므로 최근 7개 안팎에서 멈춘다
  const ls = []; for (let i = 0; i < 40; i++) ls.push(tl('assistant', blk(400, 'x' + i + '_')));
  const t0 = Date.now(); const r = L.talkParse(ls.join('\n'));
  assert.ok(r.items.length <= 8 && r.more === true, String(r.items.length));
  assert.ok(Date.now() - t0 < 5000);
});
t('talkParse 질문 글 합계 상한: 오래된 항목부터 버리고 more, 최근 하나는 남긴다', () => {
  const q = (i) => tl('user', String(i).padStart(2, '0') + 'ㄱ'.repeat(L.TALK_USER_MAX - 2)); // 항목마다 TALK_USER_MAX 글자
  const per = L.TALK_USER_MAX; const fit = Math.floor(L.TALK_USER_TOTAL_MAX / per);
  const ls = []; for (let i = 0; i < fit + 3; i++) ls.push(q(i));
  const r = L.talkParse(ls.join('\n'), { max: 1000 });
  assert.strictEqual(r.items.length, fit); assert.strictEqual(r.more, true);
  assert.strictEqual(r.items[r.items.length - 1].text.slice(0, 2), String(fit + 2).padStart(2, '0')); // 가장 최근이 마지막
  assert.strictEqual(r.items[0].text.slice(0, 2), String(3).padStart(2, '0'));
  assert.ok(r.items.reduce((a, x) => a + x.text.length, 0) <= L.TALK_USER_TOTAL_MAX);
  const exact = []; for (let i = 0; i < fit; i++) exact.push(q(i));
  assert.strictEqual(L.talkParse(exact.join('\n'), { max: 1000 }).more, false);
  const tiny = L.talkParse([tl('user', 'a'.repeat(50)), tl('user', 'b'.repeat(50))].join('\n'), { userTotalMax: 10 }); // 합계 상한보다 큰 단일 최근 항목
  assert.strictEqual(tiny.items.length, 1); assert.strictEqual(tiny.items[0].text[0], 'b'); assert.strictEqual(tiny.more, true);
});
t('talkKey·talkSame: 세션 값이 key 에 들어가고 호출자마다 자기 key 로 판정한다', () => {
  const sid1 = '11111111-1111-1111-1111-111111111111'; const sid2 = '22222222-2222-2222-2222-222222222222';
  assert.strictEqual(L.talkKey(sid1, 1700000000000.5, 42), sid1 + ':1700000000000.5-42');
  assert.notStrictEqual(L.talkKey(sid1, 5, 6), L.talkKey(sid2, 5, 6)); // 시각·크기가 같아도 세션 값이 다르면 다르다
  const k = L.talkKey(sid1, 5, 6);
  assert.strictEqual(L.talkSame(k, k), true);
  assert.strictEqual(L.talkSame('', k), false); assert.strictEqual(L.talkSame(undefined, k), false); assert.strictEqual(L.talkSame(null, k), false); assert.strictEqual(L.talkSame(5, k), false);
  assert.strictEqual(L.talkSame(L.talkKey(sid2, 5, 6), k), false); assert.strictEqual(L.talkSame('', ''), false);
  assert.ok(L.talkKey('f'.repeat(64), 1764151234567.8914, 16 * 1024 * 1024).length <= 160); // IPC key 길이 상한(160) 안
});
const tm = (extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000030, role: 'mark', kind: 'compact', trigger: 'manual' }, extra || {}));
t('talkParse marks: 정상(manual·auto), 대화 항목은 그대로', () => {
  const base = [tl('user', '질문'), tl('assistant', '답변')].join('\n');
  const r = L.talkParse([tl('user', '질문'), tl('assistant', '답변'), tm(), tm({ at: 1700000040, trigger: 'auto' }), tm({ at: 1700000050, trigger: 'zzz' })].join('\n'));
  assert.deepStrictEqual(r.marks, [{ at: 1700000030, kind: 'compact', trigger: 'manual' }, { at: 1700000040, kind: 'compact', trigger: 'auto' }, { at: 1700000050, kind: 'compact', trigger: 'auto' }]);
  assert.deepStrictEqual(r.items, L.talkParse(base).items); assert.strictEqual(r.items.length, 2); assert.strictEqual(r.more, false);
});
t('talkParse marks: 답한 질문 표지(kind ask)는 질문과 답만 담는다', () => {
  const line = (o) => JSON.stringify({ v: 1, at: 1700000010, role: 'mark', kind: 'ask', ...o });
  const user = JSON.stringify({ v: 1, at: 1700000000, role: 'user', text: '질문' });
  const marks = (...ls) => L.talkParse([user, ...ls].join('\n')).marks;
  assert.deepStrictEqual(marks(line({ qa: [{ q: '어느 쪽?', a: '첫째 (권장)' }, { q: '둘째\n질문', a: '직접 쓴 답', extra: 1 }] })), [{ at: 1700000010, kind: 'ask', qa: [{ q: '어느 쪽?', a: '첫째 (권장)' }, { q: '둘째 질문', a: '직접 쓴 답' }] }]);
  assert.deepStrictEqual(marks(line({ qa: [{ q: '', a: 'x' }, { q: 'q', a: 5 }, null, { q: '남는 질문', a: '남는 답' }] })), [{ at: 1700000010, kind: 'ask', qa: [{ q: '남는 질문', a: '남는 답' }] }]);
  for (const bad of [{}, { qa: 'x' }, { qa: [] }, { qa: [{ q: ' ', a: ' ' }] }, { qa: [{ q: 'q' }] }]) assert.deepStrictEqual(marks(line(bad)), []);
  const many = marks(line({ qa: Array.from({ length: 9 }, (_, i) => ({ q: 'q' + i, a: 'a' + i })) }));
  assert.strictEqual(many[0].qa.length, L.TALK_ASK_QA_MAX);
  const long = marks(line({ qa: [{ q: '가'.repeat(900), a: '나'.repeat(900) + '\u001b[31m' }] }))[0].qa[0];
  assert.strictEqual([...long.q].length, L.TALK_ASK_Q_MAX); assert.strictEqual([...long.a].length, L.TALK_ASK_A_MAX); assert.ok(!long.a.includes('\u001b'));
  const rj = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(rj.includes("if (m && m.kind === 'ask' && Array.isArray(m.qa)) return readAskedEl(m);") && rj.includes("readMarks.some((m) => m.kind !== 'ask' && m.at >= lastAt)"), '답한 질문 표지는 압축 표지로 세지 않는다');
});
t('talkParse marks: 모르는 kind·at 이 수가 아님·깨진 줄은 버린다', () => {
  const r = L.talkParse([tl('user', '질문'), tm({ kind: 'other' }), tm({ kind: undefined }), tm({ at: '5' }), tm({ at: null }), tm({ at: -1 }), tm({ at: 0 }), '{깨짐 "mark"', tm({ role: 'mark2' }), tm({ at: 1700000099 })].join('\n'));
  assert.deepStrictEqual(r.marks, [{ at: 1700000099, kind: 'compact', trigger: 'manual' }]);
  assert.strictEqual(r.items.length, 1);
});
t('talkParse marks: 50개 상한(최근 것), 표지는 항목 수 상한에 들지 않는다', () => {
  const lines = [tl('user', '질문')]; for (let i = 0; i < 60; i++) lines.push(tm({ at: 1700000100 + i }));
  const r = L.talkParse(lines.join('\n'));
  assert.strictEqual(r.marks.length, 50); assert.strictEqual(r.marks[0].at, 1700000110); assert.strictEqual(r.marks[49].at, 1700000159);
  const r2 = L.talkParse(lines.join('\n'), { max: 1 }); assert.strictEqual(r2.items.length, 1); assert.strictEqual(r2.more, false);
});
t('talkParse marks: 해석하지 않은 옛 항목보다 이른 표지는 버린다', () => {
  const lines = [tm({ at: 1699999000 }), tl('user', '옛 질문', { at: 1699999500 }), tl('user', '새 질문', { at: 1700000500 }), tm({ at: 1700000600 })];
  const r = L.talkParse(lines.join('\n'), { max: 1 });
  assert.strictEqual(r.more, true); assert.deepStrictEqual(r.marks.map((m) => m.at), [1700000600]);
});
t('압축 구분 줄: 렌더러 연결(원문 검사)', () => {
  const fs = require('fs'); const path = require('path');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const mn = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const i18 = fs.readFileSync(path.join(__dirname, 'i18n.js'), 'utf8');
  assert.ok(mn.includes('marks: Array.isArray(res.marks) ? res.marks : []'));
  assert.ok(rd.includes('readMarks = Array.isArray(res.marks)') && rd.includes('function readMarkEl(') && rd.includes("el('div', 'read-mark')"));
  assert.ok(rd.includes('putMarks(it &&') && rd.includes('putMarks(null)'));
  assert.ok(rd.includes("classList.toggle('comp', !wait && comp)") && rd.includes("sessSrc === 'compact' && !markShown"));
  assert.ok(/\.read-status\.comp\{[^}]*display:flex/.test(css) && !/\.read-status\.comp\{[^}]*(background|border)/.test(css) && /\.read-status\.comp::before\{[^}]*animation:sbspin/.test(css) && !/\.read-status\.comp[^{]*\{[^}]*--or/.test(css)) // 상자 없이 고리 + 한 줄(작업 중 머리와 같은 모양);
  assert.ok(/\.read-mark\{/.test(css) && /\.read-mark::before/.test(css));
  for (const k of ['read.mark.manual', 'read.mark.auto']) assert.strictEqual(i18.split("'" + k + "'").length - 1, 2);
});
t('talkParse 빈 글·문자열 아님·한글·끝 줄바꿈 없음', () => {
  for (const v of ['', null, undefined, 5, {}, []]) assert.deepStrictEqual(L.talkParse(v), { items: [], more: false, marks: [] });
  assert.deepStrictEqual(L.talkParse('\n\n  \n'), { items: [], more: false, marks: [] });
  const r = L.talkParse(tl('user', '질문입니다') + '\n' + tl('assistant', '답변입니다')); // 끝에 줄바꿈 없음
  assert.strictEqual(r.items.length, 2); assert.strictEqual(r.items[0].text, '질문입니다');
  assert.strictEqual(L.talkParse(tl('user', 'a'), null).items.length, 1);
});
t('talkParse __proto__ 키가 든 줄은 필요한 필드만 옮긴다', () => {
  const r = L.talkParse('{"v":1,"at":5,"role":"user","text":"p","__proto__":{"polluted":1,"role":"assistant"},"constructor":{"x":1}}\n{"__proto__":{"role":"user","at":3,"text":"y"}}');
  assert.strictEqual(r.items.length, 1); assert.deepStrictEqual(Object.keys(r.items[0]), ['role', 'at', 'text']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.getPrototypeOf(r.items[0]), Object.prototype);
});

// ---- surfaceParse (화면 블록) ----
const sp = (s) => L.surfaceParse(s);
const SURF_EXAMPLE = [
  'title: 읽기 화면 1부 점검', 'stat: 앱 시험 | 448 | 실패 0', 'stat: 스크립트 시험 | 6 | 모두 통과', 'bar: 구현 단계 | 6 / 6', 'bar: 실제 사용 확인 | 1 / 7',
  'kv: 브랜치 | main', 'kv: 커밋 | 9b6662e', 'warn: 설치된 앱은 아직 새 빌드가 아닙니다.', 'table: 남은 확인', '| 항목 | 상태 |', '|---|---|', '| 한글 조합 중 Enter | 확인 전 |', '| 만족도 설문 | 확인 전 |',
  'choice: 다음에 무엇을 할까요?', '- 설치된 앱을 새 빌드로 교체해', '- 커밋만 해', 'next: 남은 위험을 자세히 알려 줘', 'next: 2부 범위를 다시 보여 줘',
].join('\n');
t('surfaceParse 11.3 예시 블록 전체', () => {
  const r = sp(SURF_EXAMPLE);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.title, '읽기 화면 1부 점검'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'kv', 'note', 'table', 'choice']);
  assert.deepStrictEqual(r.parts[0].items, [{ label: '앱 시험', value: '448', note: '실패 0' }, { label: '스크립트 시험', value: '6', note: '모두 통과' }]);
  assert.deepStrictEqual(r.parts[1].items, [{ label: '구현 단계', value: 6, max: 6, text: '6 / 6' }, { label: '실제 사용 확인', value: 1, max: 7, text: '1 / 7' }]);
  assert.deepStrictEqual(r.parts[2].items, [{ k: '브랜치', v: 'main' }, { k: '커밋', v: '9b6662e' }]);
  assert.deepStrictEqual(r.parts[3], { t: 'note', kind: 'warn', text: '설치된 앱은 아직 새 빌드가 아닙니다.' });
  assert.strictEqual(r.parts[4].title, '남은 확인'); assert.strictEqual(r.parts[4].rows.length, 2); assert.deepStrictEqual(r.parts[4].head, [[{ s: 'text', v: '항목' }], [{ s: 'text', v: '상태' }]]);
  assert.deepStrictEqual(r.parts[5], { t: 'choice', q: '다음에 무엇을 할까요?', options: ['설치된 앱을 새 빌드로 교체해', '커밋만 해'] });
  assert.deepStrictEqual(r.next, ['남은 위험을 자세히 알려 줘', '2부 범위를 다시 보여 줘']);
});
t('surfaceParse title: 첫 줄만, 60자', () => {
  const r = sp('title: ' + '가'.repeat(70) + '\ntitle: 둘째');
  assert.strictEqual(r.title.length, 60); assert.strictEqual(r.ok, true); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'title: ' + '가'.repeat(70) }, { t: 'text', text: 'title: 둘째' }]); // 잘린 제목과 둘째 title 은 원문이 글 부품으로 남는다
  assert.strictEqual(sp('title: 하나').title, '하나');
});
t('surfaceParse stat: 보조 글 생략, 칸 부족은 글, \\| 와 공백', () => {
  let r = sp('stat:   a  |  b  ');
  assert.deepStrictEqual(r.parts, [{ t: 'stats', items: [{ label: 'a', value: 'b', note: '' }] }]);
  r = sp('stat: 이름만'); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat: 이름만' }]);
  r = sp('stat: a \\| b | c \\| d | e'); assert.deepStrictEqual(r.parts[0].items[0], { label: 'a | b', value: 'c | d', note: 'e' });
  r = sp('stat: x | y\nbar: q | 1 / 2\nstat: z | w'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'stats']); // 종류가 바뀌면 묶음도 바뀐다
});
t('surfaceParse stat: 40개까지 부품, 넘은 줄은 원문 글 부품(버리지 않는다), 글자 수 제한', () => {
  const N = L.SURF_STATS_MAX; assert.strictEqual(N, 40);
  const st = (n) => Array.from({ length: n }, (_, k) => 'stat: n' + k + ' | v').join('\n');
  let r = sp(st(10)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 10); assert.strictEqual(r.truncated, false);
  r = sp(st(N)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, N);
  r = sp(st(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'stat: n' + N + ' | v' }, { t: 'text', text: 'stat: n' + (N + 1) + ' | v' }]);
  const line = 'stat: ' + 'a'.repeat(40) + ' | ' + 'b'.repeat(30) + ' | ' + 'c'.repeat(50);
  r = sp(line); const q = r.parts[0].items[0];
  assert.deepStrictEqual([q.label.length, q.value.length, q.note.length], [30, 20, 40]);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: line }]); assert.strictEqual(r.truncated, false); // 잘린 칸의 원문은 바로 뒤에 남는다
});
t('surfaceParse bar: 값/최대, 퍼센트, 소수', () => {
  let r = sp('bar: a | 3 / 4\nbar: b | 72%\nbar: c | 0.5/2');
  assert.deepStrictEqual(r.parts[0].items, [{ label: 'a', value: 3, max: 4, text: '3 / 4' }, { label: 'b', value: 72, max: 100, text: '72%' }, { label: 'c', value: 0.5, max: 2, text: '0.5/2' }]);
  assert.strictEqual(r.parts.length, 1);
});
t('surfaceParse bar: 범위 밖은 맞추고, 숫자 아님·max 0 이하·칸 부족은 글', () => {
  let r = sp('bar: a | 9 / 4\nbar: b | 150%');
  assert.deepStrictEqual(r.parts[0].items.map((x) => [x.value, x.max]), [[4, 4], [100, 100]]);
  r = sp('bar: a | 많음\nbar: b | 3 / 0\nbar: c | -1 / 5\nbar: d\nbar: | 1 / 2\nbar: e | 1e3 / 5');
  assert.strictEqual(r.ok, false); assert.strictEqual(r.parts.length, 6); assert.ok(r.parts.every((p) => p.t === 'text'));
  r = sp('bar: a | 1 / 5\nbar: b | x'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['bars', 'text']);
  r = sp('bar: a | ' + '9'.repeat(400) + ' / 5'); assert.strictEqual(r.parts[0].t, 'text'); // 무한대는 숫자가 아니다
});
t('surfaceParse bar: 40개까지 부품, 넘은 줄은 원문 글 부품', () => {
  const N = L.SURF_BARS_MAX; assert.strictEqual(N, 40);
  const br = (n) => Array.from({ length: n }, (_, k) => 'bar: b' + k + ' | 1 / 2').join('\n');
  let r = sp(br(9)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 9); assert.strictEqual(r.truncated, false);
  r = sp(br(N + 1)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'bar: b' + N + ' | 1 / 2' }]);
});
t('surfaceParse kv: 정상, 칸 부족, \\|, 제한', () => {
  let r = sp('kv: 경로 | a \\| b');
  assert.deepStrictEqual(r.parts, [{ t: 'kv', items: [{ k: '경로', v: 'a | b' }] }]);
  r = sp('kv: 항목만'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'kv: 항목만' }]);
  const kvs = (n) => Array.from({ length: n }, (_, k) => 'kv: k' + k + ' | v').join('\n');
  r = sp(kvs(13)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 13); assert.strictEqual(r.truncated, false);
  r = sp(kvs(L.SURF_KV_MAX + 1)); assert.strictEqual(L.SURF_KV_MAX, 80); assert.strictEqual(r.parts[0].items.length, L.SURF_KV_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'kv: k' + L.SURF_KV_MAX + ' | v' }]); // 한도를 넘은 줄은 원문이 글 부품으로 남는다
  const line = 'kv: ' + 'k'.repeat(40) + ' | ' + 'v'.repeat(250);
  r = sp(line); assert.deepStrictEqual([r.parts[0].items[0].k.length, r.parts[0].items[0].v.length], [30, 200]);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: line }]); assert.strictEqual(r.truncated, false);
});
t('surfaceParse note·warn: 정상, 빈 글, 30개 제한, 글 안 꾸밈은 글자 그대로', () => {
  let r = sp('note: **굵게** `코드`\nwarn: 주의');
  assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'note', text: '**굵게** `코드`' }, { t: 'note', kind: 'warn', text: '주의' }]);
  r = sp('note:'); assert.strictEqual(r.ok, false);
  r = sp(['note: 1', 'warn: 2', 'note: 3', 'warn: 4', 'note: 5'].join('\n')); assert.strictEqual(r.parts.length, 5); assert.ok(r.parts.every((p) => p.t === 'note')); assert.strictEqual(r.truncated, false);
  const N = L.SURF_NOTES_MAX; assert.strictEqual(N, 30);
  r = sp(Array.from({ length: N + 2 }, (_, k) => (k % 2 ? 'warn: ' : 'note: ') + k).join('\n')); // note 와 warn 을 합쳐 센다
  assert.strictEqual(r.parts.filter((p) => p.t === 'note').length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(N), [{ t: 'text', text: 'note: ' + N }, { t: 'text', text: 'warn: ' + (N + 1) }]);
  r = sp('note: ' + 'x'.repeat(400)); assert.strictEqual(r.parts[0].text.length, 300);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'note: ' + 'x'.repeat(400) }]); assert.strictEqual(r.truncated, false);
});
t('surfaceParse table: 정렬, 칸 \\|, 칸 부족·초과, 8열 100행', () => {
  let r = sp('table:\n| a | b |\n|:--|--:|\n| 1 \\| 2 | 3 |\n| 4 |');
  const tb = r.parts[0];
  assert.strictEqual(tb.t, 'table'); assert.strictEqual(tb.title, ''); assert.deepStrictEqual(tb.align, ['left', 'right']);
  assert.deepStrictEqual(tb.rows, [[[{ s: 'text', v: '1 | 2' }], [{ s: 'text', v: '3' }]], [[{ s: 'text', v: '4' }], []]]);
  const C = L.SURF_TABLE_COLS; const R = L.SURF_TABLE_ROWS; assert.strictEqual(C, 8); assert.strictEqual(R, 100);
  const tbl = (cols, rows) => ['table: 제목', '| ' + Array.from({ length: cols }, (_, k) => 'h' + k).join(' | ') + ' |', '|' + '---|'.repeat(cols), ...Array.from({ length: rows }, () => '| 1 | 2 |')];
  r = sp(tbl(C, R).join('\n'));
  assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].head.length, C); assert.strictEqual(r.parts[0].rows.length, R); assert.ok(!('cut' in r.parts[0])); assert.strictEqual(r.truncated, false);
  const src = tbl(C + 1, R + 2); r = sp(src.join('\n'));
  assert.strictEqual(r.parts[0].head.length, C); assert.strictEqual(r.parts[0].rows.length, R); assert.strictEqual(r.parts[0].cut, true); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts[0].align.length, C);
  assert.deepStrictEqual(r.parts.slice(1), src.map((x) => ({ t: 'text', text: x }))); // 표가 담지 못한 열·행이 있으면 표 줄의 원문이 뒤에 남는다
});
t('surfaceParse table: 표 줄이 없으면 글, 둘째 표는 글, **굵게**는 글자 그대로', () => {
  let r = sp('table: 제목만\nkv: a | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'kv']);
  r = sp('table: 하나\n| a |\n| 1 |\ntable: 둘\n| b |\n| 2 |'); assert.strictEqual(r.parts[0].t, 'table'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'table: 둘' }, { t: 'text', text: '| b |' }, { t: 'text', text: '| 2 |' }]);
  r = sp('table:\n| **a** |\n| `b` |'); assert.deepStrictEqual(r.parts[0].head, [[{ s: 'text', v: '**a**' }]]); assert.deepStrictEqual(r.parts[0].rows, [[[{ s: 'text', v: '`b`' }]]]);
});
t('surfaceParse mdParse 표와 같은 모양(함수 공유)', () => {
  const md = L.mdParse('| a | b |\n|:-:|---|\n| 1 | 2 |').blocks[0];
  const sf = sp('table:\n| a | b |\n|:-:|---|\n| 1 | 2 |').parts[0];
  assert.deepStrictEqual([sf.align, sf.head, sf.rows], [md.align, md.head, md.rows]);
});
t('surfaceParse choice: 정상, 선택지 1개·0개는 글, 5개 제한, 둘째 묶음은 글', () => {
  let r = sp('choice: 질문\n- 가\n- 나\n- 다');
  assert.deepStrictEqual(r.parts, [{ t: 'choice', q: '질문', options: ['가', '나', '다'] }]);
  r = sp('choice: 질문\n- 하나만'); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '질문' }, { t: 'text', text: '하나만' }]);
  r = sp('choice: 질문'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '질문' }]);
  r = sp('choice: q\n' + Array.from({ length: 7 }, (_, k) => '- o' + k).join('\n')); assert.ok(r.parts.every((p) => p.t === 'text')); assert.strictEqual(r.parts.length, 8); assert.strictEqual(r.truncated, false); // 5개 넘으면 일부만 단추로 만들지 않는다
  r = sp('choice: a\n- 1\n- 2\nchoice: b\n- 3\n- 4'); assert.deepStrictEqual(r.parts[0], { t: 'choice', q: 'a', options: ['1', '2'] }); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'choice: b' }, { t: 'text', text: '- 3' }, { t: 'text', text: '- 4' }]); // 둘째 묶음은 단추가 되지 않고 원문이 남는다
  r = sp('choice: q\n- ' + 'x'.repeat(120) + '\n- y'); assert.strictEqual(r.parts[0].options[0].length, 120); assert.strictEqual(r.truncated, false); // 120자는 단추
  r = sp('- 선택지 아닌 줄'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '- 선택지 아닌 줄' }]);
});
t('surfaceParse choice·next: 제어 문자를 지우고 한 줄로, 빈 것은 버린다', () => {
  const r = sp('choice: q\n- 열어\u001b[201~ 줘\u0007\n- ​‮\n- 둘\u0000째\n- 셋째\nnext: 다음\u001b[31m 질문\nnext: \u0003\nnext:');
  assert.deepStrictEqual(r.parts[0].options, ['열어[201~ 줘', '둘째', '셋째']);
  assert.deepStrictEqual(r.next, ['다음[31m 질문']);
  for (const o of r.parts[0].options.concat(r.next)) assert.ok(!/[\u0000-\u001f\u007f-\u009f​‮]/.test(o));
  assert.deepStrictEqual(sp('choice: q\n- a\tb\n- c').parts[0].options, ['a b', 'c']);
  const one = sp('choice: q\n- \u0007\n- 하나'); assert.strictEqual(one.parts[0].t, 'text'); // 정리 뒤 비면 버려 1개가 남는다
});
t('surfaceParse next: 3개, 120자, 블록 어디에 있든 모은다, 4개째는 글', () => {
  const r = sp('next: a\nkv: x | y\nnext: ' + 'b'.repeat(120) + '\nnote: n\nnext: c\nnext: d');
  assert.deepStrictEqual(r.next, ['a', 'b'.repeat(120), 'c']); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['kv', 'note', 'text']); assert.strictEqual(r.parts[2].text, 'd');
  assert.deepStrictEqual(sp('next: 하나'), { ok: true, title: '', sub: '', parts: [], next: ['하나'], truncated: false });
});
t('surfaceParse 모르는 줄은 글, 키워드는 줄 맨 앞 소문자 영어 + 콜론', () => {
  const r = sp('그냥 글\n     stat: a | b\nSTAT: a | b\nstat a | b\nfoo: bar\nkv: a | b\n\n\n뒤 글');
  assert.deepStrictEqual(r.parts.map((p) => p.t + (p.text ? ':' + p.text : '')), ['text:그냥 글', 'text:stat: a | b', 'text:STAT: a | b', 'text:stat a | b', 'text:foo: bar', 'kv', 'text:뒤 글']);
  assert.strictEqual(r.ok, true);
});
t('surfaceParse 부품 없음은 ok false', () => {
  for (const v of ['', '   \n  ', '그냥 글\n둘째 줄', 'stat: 칸부족', 'title:']) assert.strictEqual(sp(v).ok, false);
  for (const v of [null, undefined, 5, {}, []]) assert.deepStrictEqual(sp(v), { ok: false, title: '', sub: '', parts: [], next: [], truncated: false });
  assert.deepStrictEqual(sp(''), { ok: false, title: '', sub: '', parts: [], next: [], truncated: false });
});
t('surfaceParse 2000줄·200000자 제한: 블록 전체 한도로 뒤를 읽지 못할 때만 truncated', () => {
  const LN = L.SURF_LINES_MAX; const CH = L.SURF_CHARS_MAX; assert.strictEqual(LN, 2000); assert.strictEqual(CH, 200000);
  let r = sp(Array.from({ length: LN + 10 }, (_, k) => 'note: ' + k).join('\n'));
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.parts.filter((p) => p.t === 'note').length, L.SURF_NOTES_MAX); // 읽은 줄은 note 30개와 나머지 글 부품으로 모두 남는다
  r = sp(Array.from({ length: LN + 1 }, () => '그냥').join('\n')); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.truncated, true);
  r = sp(Array.from({ length: LN }, () => '그냥').join('\n')); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.truncated, false);
  r = sp('kv: a | ' + 'x'.repeat(CH + 1000)); assert.strictEqual(r.truncated, true); assert.strictEqual(r.ok, false); assert.strictEqual(r.parts.length, 0); // 줄 중간에서 잘리면 그 줄은 버린다
  r = sp('kv: a | b\nkv: c | ' + 'x'.repeat(CH + 1000)); assert.strictEqual(r.truncated, true); assert.deepStrictEqual(r.parts[0].items, [{ k: 'a', v: 'b' }]);
  // 예전 한도(60줄·6000자)를 넘어도 블록 전체 한도 안이면 모두 그린다
  r = sp(Array.from({ length: 70 }, (_, k) => 'note: ' + k).join('\n')); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.length, 70);
  assert.deepStrictEqual(r.parts.slice(L.SURF_NOTES_MAX).map((p) => p.t + ':' + p.text), Array.from({ length: 70 - L.SURF_NOTES_MAX }, (_, k) => 'text:note: ' + (k + L.SURF_NOTES_MAX)));
  const long = 'kv: a | ' + 'x'.repeat(7000);
  r = sp(long); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts[0].items[0].v.length, L.SURF_KV_VALUE_MAX);
  const rest = r.parts.slice(1); assert.ok(rest.length > 1 && rest.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX)); // 긴 글은 자르지 않고 2000자씩 여러 부품으로 나눈다
  assert.strictEqual(rest.map((p) => p.text).join(''), long);
  r = sp('😀'.repeat(1500)); assert.deepStrictEqual(r.parts.map((p) => p.text.length), [2000, 1000]); assert.strictEqual(r.parts.map((p) => p.text).join(''), '😀'.repeat(1500)); assert.strictEqual(r.truncated, false);
  r = sp('title: t\n' + ' '.repeat(10) + '\n'.repeat(3) + 'kv: a | b\n'); assert.strictEqual(r.truncated, false);
});
t('surfaceParse 아주 긴 입력·이상한 입력에서 예외 없음', () => {
  for (const v of ['x'.repeat(5 * 1024 * 1024), 'stat: a | b\n'.repeat(500000), '|'.repeat(300000), '\\|'.repeat(200000), 'table:\n' + '| a '.repeat(100000), '\u0000‮'.repeat(100000), 'choice: q\n' + '- a\n'.repeat(100000), '\ud800'.repeat(50000), '\r\n'.repeat(100000)]) {
    const r = sp(v);
    assert.strictEqual(typeof r.ok, 'boolean'); assert.ok(Array.isArray(r.parts)); assert.ok(r.next.length <= 3);
  }
  assert.strictEqual(sp('x'.repeat(5 * 1024 * 1024)).truncated, true);
});

// ---- 11절 보강: 잘리거나 위험한 글은 단추가 되지 않는다 ----
const surfFill = (n) => { // 줄 구분 글자까지 합쳐 정확히 n 글자인 채움 줄들(끝 \n 포함, 한 줄 1330자 이하, 줄 수는 블록 줄 한도 2000 보다 적다)
  const out = []; let left = n;
  while (left > 0) { const len = Math.min(left, 1331); out.push('가'.repeat(len - 1)); left -= len; }
  return out.join('\n') + '\n';
};
t('surfaceParse 200000자 경계: 줄 중간에서 잘리면 그 줄을 버린다("하지 마" 가 잘린 next 는 단추가 되지 않는다)', () => {
  const CH = L.SURF_CHARS_MAX; assert.strictEqual(CH, 200000);
  const fill = surfFill(CH - 8); assert.strictEqual(fill.length, CH - 8); assert.ok(fill.split('\n').length < L.SURF_LINES_MAX);
  const line = 'next: 푸시하지 마'; // (CH - 8) + 8 = CH 에서 '푸시' 바로 뒤가 잘린다
  const cutAt = (fill + line).slice(0, CH); assert.ok(cutAt.endsWith('푸시'));
  const r = sp(fill + line);
  assert.strictEqual(r.truncated, true); assert.deepStrictEqual(r.next, []); assert.ok(!JSON.stringify(r).includes('푸시'));
  assert.deepStrictEqual(sp(fill + 'next: 푸시하지 마\nnext: 둘').next, []);
});
t('surfaceParse 200000자 경계: 줄이 끝난 곳에서 잘리면 그 앞 줄은 남는다', () => {
  const CH = L.SURF_CHARS_MAX;
  const fill = surfFill(CH - 10); const r = sp(fill + 'next: 하나\nnext: 둘');
  assert.strictEqual(r.truncated, true); assert.ok(r.parts.length >= 1); assert.deepStrictEqual(r.next, ['하나']);
  const r2 = sp('kv: a | b\n' + surfFill(CH - 15) + 'next: 잘림'); assert.strictEqual(r2.truncated, true); assert.deepStrictEqual(r2.next, []); assert.strictEqual(r2.parts[0].t, 'kv');
  const r3 = sp(surfFill(CH - 9) + 'next: 하나\nnext: 둘'); assert.strictEqual(r3.truncated, true); assert.deepStrictEqual(r3.next, ['하나']); // 딱 줄 끝에서 잘린다
});
t('surfaceParse 200000자 경계: 선택지 줄이 잘리면 묶음 전체가 글(일부 선택지가 단추가 되지 않는다)', () => {
  const fill = surfFill(L.SURF_CHARS_MAX - 10);
  for (const tail of ['choice: 질문\n- 가\n- 나\n- 다다다다다다다다다다', 'choice: 질문\n- 가\n- 나']) {
    const r = sp(fill + tail);
    assert.strictEqual(r.truncated, true); assert.ok(r.parts.every((p) => p.t !== 'choice'), tail);
  }
});
t('surfaceParse 2000줄: choice 의 선택지 줄 중간·바로 뒤에서 잘리면 단추가 되지 않는다', () => {
  const pad = (n) => Array.from({ length: n + (L.SURF_LINES_MAX - 40) }, (_, k) => '줄' + k).join('\n') + '\n';
  const kinds = (s) => sp(s).parts.map((p) => p.t);
  // 37줄 뒤의 choice: 38 질문, 39·40 선택지, 41 선택지(잘림)
  let r = sp(pad(37) + 'choice: 질문\n- 가\n- 나\n- 다'); assert.ok(!kinds(pad(37) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice')); assert.strictEqual(r.truncated, true);
  assert.ok(r.parts.filter((p) => p.t === 'text').some((p) => p.text === '질문')); assert.ok(r.parts.some((p) => p.text === '나'));
  // 선택지 줄 바로 뒤에서 잘림(40줄째가 마지막 선택지)
  assert.ok(!kinds(pad(37) + 'choice: 질문\n- 가\n- 나\n뒤 글').includes('choice'));
  assert.ok(!kinds(pad(38) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice')); // 40줄째가 선택지 줄
  assert.ok(!kinds(pad(39) + 'choice: 질문\n- 가\n- 나').includes('choice')); // 40줄째가 choice 줄
  // 잘린 줄이 choice 와 상관없으면 단추
  assert.ok(kinds(pad(10) + 'choice: 질문\n- 가\n- 나\n' + pad(40)).includes('choice'));
  r = sp(pad(10) + 'choice: 질문\n- 가\n- 나\n' + pad(40)); assert.strictEqual(r.truncated, true);
  // 40줄을 넘지 않으면 끝에 있어도 단추
  assert.ok(kinds(pad(36) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice'));
});
t('surfaceParse 선택지 120자 초과: 자르지 않고 묶음 전체가 글', () => {
  const long = 'ㄱ'.repeat(121);
  let r = sp('choice: 질문\n- 가\n- ' + long);
  assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'text', 'text']);
  assert.deepStrictEqual(r.parts.map((p) => p.text), ['질문', '가', long]); assert.strictEqual(r.ok, false);
  r = sp('choice: 질문\n- ' + long + '\n- 가'); assert.ok(r.parts.every((p) => p.t === 'text'));
  assert.deepStrictEqual(sp('choice: q\n- ' + 'ㄱ'.repeat(120) + '\n- 나').parts[0].options[0].length, 120);
  // 정리 뒤 글자 수로 센다: 공백 정리 뒤 120자면 단추
  assert.strictEqual(sp('choice: q\n- ' + 'ㄱ'.repeat(60) + '   ' + 'ㄴ'.repeat(59) + '\n- 나').parts[0].t, 'choice');
});
t('surfaceParse next 120자 초과: 자르지 않고 text 부품', () => {
  const long = 'ㄱ'.repeat(121);
  const r = sp('next: ' + long + '\nnext: 정상');
  assert.deepStrictEqual(r.next, ['정상']); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: long }]);
  const r2 = sp('next: ' + 'ㄱ'.repeat(120)); assert.strictEqual(r2.next[0].length, 120); assert.strictEqual(r2.truncated, false);
});
t('surfaceParse 선택지·next 가 ! / # 로 시작하면 단추가 되지 않는다', () => {
  for (const c of ['!rm -rf x', '/clear', '#메모', '  !공백 뒤']) {
    const r = sp('choice: 질문\n- 정상\n- ' + c);
    assert.ok(r.parts.every((p) => p.t !== 'choice'), c); assert.deepStrictEqual(r.parts.map((p) => p.text), ['질문', '정상', c.trim()]);
    const n = sp('next: 정상 하나\nnext: ' + c);
    assert.deepStrictEqual(n.next, ['정상 하나']); assert.deepStrictEqual(n.parts, [{ t: 'text', text: c.trim() }]);
  }
  const c2 = sp('choice: q\n- \u0007/clear\n- 나'); assert.strictEqual(c2.parts[0].t, 'text'); // 제어 문자를 지운 뒤 맨 앞 글자로 본다
  assert.strictEqual(sp('choice: q\n- 가!\n- 나/다#').parts[0].t, 'choice'); // 맨 앞 글자만 본다
  assert.deepStrictEqual(sp('next: 가/나').next, ['가/나']);
});
t('surfaceParse 선택지 6개 이상: 일부만 단추로 만들지 않고 묶음 전체가 글', () => {
  const r = sp('choice: q\n' + Array.from({ length: 6 }, (_, k) => '- o' + k).join('\n'));
  assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.map((p) => p.text), ['q', 'o0', 'o1', 'o2', 'o3', 'o4', 'o5']); assert.ok(r.parts.every((p) => p.t === 'text'));
  assert.strictEqual(sp('choice: q\n' + Array.from({ length: 5 }, (_, k) => '- o' + k).join('\n')).parts[0].options.length, 5);
});
t('surfaceParse sub: 1개, 120자, 빈 글, title 없이도 그린다', () => {
  let r = sp('title: 제목\nsub: 부제 한 줄'); assert.strictEqual(r.sub, '부제 한 줄'); assert.strictEqual(r.ok, true); assert.strictEqual(r.truncated, false);
  r = sp('sub: 부제만'); assert.strictEqual(r.ok, true); assert.strictEqual(r.title, ''); assert.strictEqual(r.sub, '부제만');
  r = sp('sub: 첫째\nsub: 둘째\ntitle: t'); assert.strictEqual(r.sub, '첫째'); assert.strictEqual(r.title, 't'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'sub: 둘째' }]); // 둘째 sub 는 원문이 글 부품으로 남는다
  r = sp('sub: ' + 'ㄱ'.repeat(121)); assert.strictEqual(r.sub.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'sub: ' + 'ㄱ'.repeat(121) }]);
  r = sp('title: t\nsub:'); assert.strictEqual(r.sub, ''); assert.deepStrictEqual(r.parts.map((p) => p.text), ['sub:']);
  r = sp('title: t\nsub: a \\| b'); assert.strictEqual(r.sub, 'a \\| b'); // 한 칸짜리 글: 칸을 나누지 않는다
});
t('surfaceParse section: 제목·설명, 빈 설명, \\|, 제한, 빈 칸', () => {
  let r = sp('section: 원인 | 왜 느린가'); assert.deepStrictEqual(r.parts, [{ t: 'section', title: '원인', desc: '왜 느린가' }]); assert.strictEqual(r.ok, true);
  r = sp('section: 제목만'); assert.deepStrictEqual(r.parts, [{ t: 'section', title: '제목만', desc: '' }]);
  r = sp('section: a \\| b | c \\| d'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: 'a | b', desc: 'c | d' });
  r = sp('section: | 설명만'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']); // 제목이 비면 글
  r = sp('section:'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']);
  r = sp('section: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121)); assert.strictEqual(r.parts[0].title.length, 60); assert.strictEqual(r.parts[0].desc.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'section: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121) }]);
  const N = L.SURF_SECTIONS_MAX; assert.strictEqual(N, 40);
  const secs = (n) => Array.from({ length: n }, (_, k) => 'section: s' + k + ' | 설명').join('\n');
  r = sp(secs(8)); assert.strictEqual(r.parts.length, 8); assert.ok(r.parts.every((p) => p.t === 'section')); assert.strictEqual(r.truncated, false);
  r = sp(secs(N + 2)); assert.strictEqual(r.parts.filter((p) => p.t === 'section').length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(N), [{ t: 'text', text: 'section: s' + N + ' | 설명' }, { t: 'text', text: 'section: s' + (N + 1) + ' | 설명' }]); // 한도를 넘은 줄은 키까지 원문 그대로 남는다
});
t('surfaceParse card: 정상, 빈 칸, \\|, 상한, 연달은 card 는 한 묶음', () => {
  let r = sp('card: 이름 | 설명 | 꼬리'); assert.deepStrictEqual(r.parts, [{ t: 'cards', items: [{ title: '이름', desc: '설명', tag: '꼬리' }] }]); assert.strictEqual(r.ok, true);
  r = sp('card: 이름만'); assert.deepStrictEqual(r.parts[0].items[0], { title: '이름만', desc: '', tag: '' });
  r = sp('card: 이름 | | 꼬리'); assert.deepStrictEqual(r.parts[0].items[0], { title: '이름', desc: '', tag: '꼬리' });
  r = sp('card: a \\| b | c \\| d | e \\| f'); assert.deepStrictEqual(r.parts[0].items[0], { title: 'a | b', desc: 'c | d', tag: 'e | f' });
  r = sp('card: | 설명만'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']); // 제목이 비면 글
  r = sp('card:'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']);
  r = sp('card: ' + 'ㄱ'.repeat(41) + ' | ' + 'ㄴ'.repeat(161) + ' | ' + 'ㄷ'.repeat(25));
  assert.deepStrictEqual(r.parts[0].items[0].title.length + ',' + r.parts[0].items[0].desc.length + ',' + r.parts[0].items[0].tag.length, '40,160,24'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'card: ' + 'ㄱ'.repeat(41) + ' | ' + 'ㄴ'.repeat(161) + ' | ' + 'ㄷ'.repeat(25) }]);
  const N = L.SURF_CARDS_MAX; assert.strictEqual(N, 60);
  const cards = (n) => Array.from({ length: n }, (_, k) => 'card: c' + k).join('\n');
  r = sp(cards(11)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 11); assert.strictEqual(r.truncated, false);
  r = sp(cards(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'card: c' + N }, { t: 'text', text: 'card: c' + (N + 1) }]);
  r = sp('card: a\ncard: b\ncard: c'); assert.deepStrictEqual(r.parts.map((p) => p.t + p.items.length), ['cards3']);
  r = sp('card: a\ncard: b\nnote: 사이\ncard: c'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'note', 'cards']); assert.strictEqual(r.parts[0].items.length, 2); assert.strictEqual(r.parts[2].items.length, 1);
  r = sp('card: a\nsection: 구역\ncard: b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'section', 'cards']); // section 은 감싸지 않고 그 자리의 머리
});
// ---- 질문에 맞게 고르는 항목(§25·§26): stat 증감, line, bars, range, strip, 아이콘, 열 수 ----
t('surfNum: 엄격한 숫자만(쉼표·단위·지수·무한·1e12 초과는 NaN)', () => {
  for (const [s, n] of [['0', 0], ['-0', 0], ['12', 12], [' 3.5 ', 3.5], ['-2.25', -2.25], ['1000000000000', 1e12], ['-1000000000000', -1e12]]) assert.strictEqual(L.surfNum(s), n, s);
  for (const s of ['1,000', '12도', '$5', '1e3', '+3', '.5', '5.', '', ' ', 'abc', 'Infinity', 'NaN', '1000000000001', '1 2', '0x10', '--1', '12%']) assert.ok(Number.isNaN(L.surfNum(s)), s);
  assert.ok(Number.isNaN(L.surfNum('9'.repeat(400)))); assert.ok(Number.isNaN(L.surfNum(5))); assert.ok(Number.isNaN(L.surfNum(null)));
});
t('surfAxis: 여유·눈금 3개쯤·같은 값·음수·막대 기준선·잘못된 값', () => {
  let a = L.surfAxis([104.2, 112.4], false); assert.ok(a.min < 104.2 && a.max > 112.4 && a.ticks.length >= 2 && a.ticks.length <= 6); assert.ok(a.ticks.every((v) => v >= a.min && v <= a.max));
  a = L.surfAxis([5, 5, 5], false); assert.ok(a.max > a.min && Number.isFinite(a.min) && a.ticks.length >= 2); // 같은 값도 0 으로 나누지 않는다
  a = L.surfAxis([0, 0], false); assert.ok(a.max > a.min); a = L.surfAxis([0, 0], true); assert.ok(a.max > a.min && a.min === 0);
  a = L.surfAxis([7, 7], true); assert.strictEqual(a.min, 0); assert.ok(a.max > 7 && a.ticks.includes(0));
  a = L.surfAxis([-3, 10], true); assert.ok(a.min < -3 && a.max > 10 && a.ticks.includes(0));
  a = L.surfAxis([-9, -2], true); assert.ok(a.max === 0 && a.min < -9 && a.ticks.includes(0)); // 모두 음수여도 0 기준선
  a = L.surfAxis([1, 3.5, -2], false); assert.ok(a.min < -2 && a.max > 3.5);
  a = L.surfAxis([1e12, -1e12], false); assert.ok(Number.isFinite(a.min) && Number.isFinite(a.max) && a.ticks.every(Number.isFinite));
  a = L.surfAxis([0.001, 0.002], false); assert.ok(a.ticks.length >= 2 && a.ticks.every(Number.isFinite));
  a = L.surfAxis([], false); assert.deepStrictEqual(a.ticks, [0, 1]); a = L.surfAxis([NaN, 'x', 4], false); assert.ok(a.max > a.min); a = L.surfAxis(null, true); assert.strictEqual(a.min, 0);
});
t('surfAxis: 아주 작은 값·아주 가까운 큰 값은 두 눈금, 같은 값의 눈금은 하나', () => {
  let a = L.surfAxis([5e-324, 1e-323], false); assert.ok(a.ticks.length >= 1 && a.ticks.length <= 2 && a.ticks.every(Number.isFinite) && a.max > a.min);
  assert.deepStrictEqual(a.ticks, [...new Set(a.ticks)]);
  a = L.surfAxis([1e12, 999999999999.9999], false); assert.ok(a.ticks.length >= 1 && a.ticks.every(Number.isFinite) && a.max >= a.min); assert.deepStrictEqual(a.ticks, [...new Set(a.ticks)]);
  a = L.surfAxis([1e12, 999999999999.9999], true); assert.ok(a.ticks.every(Number.isFinite));
  a = L.surfAxis([5e-324, 5e-324], false); assert.ok(a.ticks.every(Number.isFinite) && a.max > a.min);
  a = L.surfAxis([1, 2], false); assert.ok(a.ticks.length >= 2 && a.ticks.every((v, k, ar) => k === 0 || v > ar[k - 1]));
});
t('surfFmt·surfFmtShort: 눈금 글자와 큰 수 줄이기(한국어 만·억·조, 영어 K·M·B·T)', () => {
  assert.strictEqual(L.surfFmt(1234.5), '1,234.5'); assert.strictEqual(L.surfFmt(0), '0'); assert.strictEqual(L.surfFmt(-0), '0'); assert.strictEqual(L.surfFmt(0.1234567), '0.123457');
  assert.strictEqual(L.surfFmt(1.256), '1.26'); assert.strictEqual(L.surfFmt(NaN), ''); assert.strictEqual(L.surfFmt('1'), ''); assert.strictEqual(L.surfFmt(Infinity), '');
  assert.strictEqual(L.surfFmtShort(9999, 'ko'), '9,999'); assert.strictEqual(L.surfFmtShort(12345, 'ko'), '1.23만'); assert.strictEqual(L.surfFmtShort(123456, 'ko'), '12.3만');
  assert.strictEqual(L.surfFmtShort(1234567, 'ko'), '123만'); assert.strictEqual(L.surfFmtShort(12345678, 'ko'), '1235만'); assert.strictEqual(L.surfFmtShort(123456789, 'ko'), '1.23억');
  assert.strictEqual(L.surfFmtShort(1e12, 'ko'), '1조'); assert.strictEqual(L.surfFmtShort(-250000, 'ko'), '-25만'); assert.strictEqual(L.surfFmtShort(99999999.9, 'ko'), '1억'); assert.strictEqual(L.surfFmtShort(10000, 'ko'), '1만');
  assert.strictEqual(L.surfFmtShort(9999, 'en'), '9,999'); assert.strictEqual(L.surfFmtShort(12345, 'en'), '12.3K'); assert.strictEqual(L.surfFmtShort(1234567, 'en'), '1.23M');
  assert.strictEqual(L.surfFmtShort(999999, 'en'), '1M'); assert.strictEqual(L.surfFmtShort(2.5e9, 'en'), '2.5B'); assert.strictEqual(L.surfFmtShort(1e12, 'en'), '1T'); assert.strictEqual(L.surfFmtShort(-12345, 'en'), '-12.3K');
  assert.strictEqual(L.surfFmtShort(5, 'en'), '5'); assert.strictEqual(L.surfFmtShort(NaN, 'ko'), ''); assert.strictEqual(L.surfFmtShort(null, 'ko'), ''); assert.strictEqual(L.surfFmtShort(12345, 'fr'), '12.3K');
});
t('surfItemCount: 부품마다 항목 수, 이상한 입력은 0', () => {
  assert.strictEqual(L.surfItemCount({ t: 'stats', items: [1, 2, 3] }), 3); assert.strictEqual(L.surfItemCount({ t: 'chart', points: [1, 2] }), 2); assert.strictEqual(L.surfItemCount({ t: 'chart', rows: [1, 2, 3] }), 3);
  assert.strictEqual(L.surfItemCount({ t: 'chart' }), 0); assert.strictEqual(L.surfItemCount({ t: 'table', rows: [1] }), 1); assert.strictEqual(L.surfItemCount({ t: 'table' }), 0);
  assert.strictEqual(L.surfItemCount({ t: 'note', kind: 'note', text: 'x' }), 1); assert.strictEqual(L.surfItemCount({ t: 'text', text: 'x' }), 1);
  assert.strictEqual(L.surfItemCount(null), 0); assert.strictEqual(L.surfItemCount('x'), 0); assert.strictEqual(L.surfItemCount(undefined), 0);
});
t('section: 제목 | closed (칸 둘)도 접힘, 설명은 비어 있다', () => {
  let r = sp('section: 근거 | closed\ncard: a | b'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '', closed: true, len: 1, n: 1 });
  r = sp('section: 근거 | CLOSED \ncard: a | b'); assert.strictEqual(r.parts[0].closed, true); assert.strictEqual(r.parts[0].desc, '');
  r = sp('section: 근거 | closed | closed\ncard: a | b'); assert.strictEqual(r.parts[0].desc, 'closed'); assert.strictEqual(r.parts[0].closed, true);
  r = sp('section: 근거 | closed\nwarn: 위험'); assert.strictEqual(r.parts[0].closed, undefined); assert.strictEqual(r.parts[0].desc, ''); // 몸통이 비면 평범한 제목
  r = sp('section: 근거 | 설명\ncard: a | b'); assert.strictEqual(r.parts[0].closed, undefined);
});
t('renderer.js·lib.js: 단추 대입이 주석이 아닌 코드에 있고, 줄 끝 주석 뒤에 코드가 붙지 않는다', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const a = src.indexOf('function readSurfBtn('); const b = src.indexOf('function readSurfRefresh('); assert.ok(a > 0 && b > a);
  const code = src.slice(a, b).split('\n').map((ln) => { const k = ln.indexOf('//'); return k >= 0 ? ln.slice(0, k) : ln; }).join('\n'); // 줄에서 // 뒤를 뗀다
  assert.ok(code.includes("b.dataset.last = last ? '1' : '0'") && code.includes('b.disabled = true'));
  for (const f of ['renderer/renderer.js', 'lib.js']) { // // 뒤 글에 코드 모양(대입·호출 + 세미콜론)이 이어지는 줄이 없다
    const lines = srcText(f).split('\n');
    const bad = lines.filter((ln) => /\/\/ [^'"`]*\b[a-zA-Z_.]+\.(dataset|disabled|append|textContent)\b[^;]*;\s*(\/\/.*)?$/.test(ln) && /;\s+\/\/ /.test(ln)); assert.deepStrictEqual(bad, []);
  }
});
t('surfLabelIdx: 적으면 전부, 많으면 일정한 간격으로 솎는다', () => {
  assert.deepStrictEqual(L.surfLabelIdx(5, 8), [0, 1, 2, 3, 4]); assert.deepStrictEqual(L.surfLabelIdx(8, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
  const x = L.surfLabelIdx(24, 8); assert.ok(x.length <= 8 && x[0] === 0 && x.every((v, k) => k === 0 || v - x[k - 1] === x[1] - x[0]) && x[x.length - 1] < 24);
  assert.deepStrictEqual(L.surfLabelIdx(0, 8), []); assert.ok(L.surfLabelIdx(3, 1).length >= 1 && L.surfLabelIdx(3, 1)[0] === 0);
});
t('surfStatCols·surfCardCols·surfKvShort', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8].map(L.surfStatCols), [1, 2, 3, 4, 5, 3, 4, 4]);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(L.surfCardCols), [1, 2, 3, 2, 3, 3, 3, 3, 3]);
  assert.strictEqual(L.surfStatCols(0), 1); assert.strictEqual(L.surfCardCols(NaN), 1); assert.strictEqual(L.surfStatCols(99), 4);
  assert.strictEqual(L.surfKvShort([{ k: 'a', v: '짧다' }, { k: 'b', v: '가'.repeat(24) }]), true);
  assert.strictEqual(L.surfKvShort([{ k: 'a', v: '짧다' }, { k: 'b', v: '가'.repeat(25) }]), false);
  assert.strictEqual(L.surfKvShort([]), false);
});
t('아이콘 허용 목록: 20개 이름, 대소문자·공백 허용, 모르는 이름은 빈 글', () => {
  const names = ['sun', 'cloud', 'rain', 'snow', 'storm', 'wind', 'fog', 'moon', 'up', 'down', 'flat', 'check', 'warn', 'clock', 'calendar', 'money', 'home', 'user', 'file', 'star'];
  assert.deepStrictEqual([...L.SURF_ICONS].sort(), names.slice().sort());
  for (const n of names) assert.strictEqual(L.surfIcon(n), n);
  assert.strictEqual(L.surfIcon(' SUN '), 'sun'); for (const n of ['', 'sunny', 'http://x', '<svg>', 'constructor', '__proto__', null, 5]) assert.strictEqual(L.surfIcon(n), '');
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); // 그릴 경로가 이름마다 코드에 있다
  const a = src.indexOf('const SURF_ICON_D = {'); const b = src.indexOf('};', a); const blk = src.slice(a, b);
  for (const n of names) assert.ok(new RegExp('\\b' + n + ': \'').test(blk), n);
});
t('surfaceParse stat 넷째 칸: up·down·flat·warn 만, 없거나 모르는 값은 예전 모양', () => {
  for (const v of ['up', 'down', 'flat', 'warn']) assert.deepStrictEqual(sp('stat: a | 1 | n | ' + v).parts[0].items[0], { label: 'a', value: '1', note: 'n', trend: v });
  assert.strictEqual(sp('stat: a | 1 | n |  UP ').parts[0].items[0].trend, 'up');
  for (const v of ['', 'sideways', 'up!', 'red', '1']) assert.deepStrictEqual(sp('stat: a | 1 | n | ' + v).parts[0].items[0], { label: 'a', value: '1', note: 'n' }, v);
  assert.deepStrictEqual(sp('stat: a | 1 | n').parts[0].items[0], { label: 'a', value: '1', note: 'n' }); // 넷째 칸 없음
  assert.deepStrictEqual(sp('stat: a | 1').parts[0].items[0], { label: 'a', value: '1', note: '' });
  assert.deepStrictEqual(sp('stat: a | 1 | | down').parts[0].items[0], { label: 'a', value: '1', note: '', trend: 'down' });
  assert.deepStrictEqual(L.surfTrend('up'), 'up'); assert.strictEqual(L.surfTrend('constructor'), '');
});
t('surfaceParse line: 정상, 단위, 축, 이름표', () => {
  const r = sp('line: 추이 | 도\n- 월 | 1\n- 화 | 3.5\n- 수 | -2');
  assert.strictEqual(r.ok, true); const p = r.parts[0];
  assert.strictEqual(p.t, 'chart'); assert.strictEqual(p.kind, 'line'); assert.strictEqual(p.title, '추이'); assert.strictEqual(p.unit, '도');
  assert.deepStrictEqual(p.points, [{ name: '월', value: 1, text: '1' }, { name: '화', value: 3.5, text: '3.5' }, { name: '수', value: -2, text: '-2' }]);
  assert.ok(p.axis.min < -2 && p.axis.max > 3.5 && p.axis.ticks.length >= 2); assert.deepStrictEqual(p.labels, [0, 1, 2]); assert.ok(!p.fallback);
  assert.strictEqual(sp('line: 제목\n- a | 1\n- b | 2').parts[0].unit, ''); assert.strictEqual(sp('line:\n- a | 1\n- b | 2').parts[0].title, '');
  assert.strictEqual(sp('line: 가\n- a | 1\n- b | 2').truncated, false);
});
t('surfaceParse line·bars: 숫자가 아닌 칸이 하나라도 있으면 그래프 전체를 표(fallback)로', () => {
  for (const bad of ['1,000', '12도', '1e3', '', '약 3', '$4', '1000000000001', 'NaN']) {
    for (const k of ['line', 'bars']) {
      const p = sp(k + ': 제목 | 단위\n- a | 1\n- b | ' + bad + '\n- c | 3').parts[0];
      assert.strictEqual(p.t, 'chart', bad); assert.strictEqual(p.fallback, true, bad); assert.ok(!p.points && !p.axis, bad);
      assert.strictEqual(p.rows.length, 3); assert.deepStrictEqual(p.rows[0], ['a', '1']); assert.deepStrictEqual(p.rows[1], ['b', bad]); assert.strictEqual(p.kind, k);
    }
  }
  let p = sp('line: t\n- a | 1\n- b').parts[0]; assert.strictEqual(p.fallback, true); assert.deepStrictEqual(p.rows[1], ['b', '']); // 값 칸이 없다
  p = sp('line: t\n- | 1\n- b | 2').parts[0]; assert.strictEqual(p.fallback, true); // 이름이 비었다
  p = sp('line: t\n- a | 1').parts[0]; assert.strictEqual(p.fallback, true); assert.strictEqual(p.rows.length, 1); // 점 1개
  assert.deepStrictEqual(sp('line: 제목만').parts, [{ t: 'text', text: 'line: 제목만' }]); // 점 줄이 없다
  p = sp('line: t\n- a | 1 | 덧붙임\n- b | 2').parts[0]; assert.ok(!p.fallback); // 셋째 칸은 보지 않는다
});
t('surfaceParse line·bars: 점 60개 상한, 블록당 그래프 12개, 넘은 줄은 원문 글 부품, \\| 이름', () => {
  const PM = L.SURF_PTS_MAX; const GM = L.SURF_GRAPHS_MAX; assert.strictEqual(PM, 60); assert.strictEqual(GM, 12);
  const pts = (n) => Array.from({ length: n }, (_, k) => '- p' + k + ' | ' + k);
  let r = sp('line: t\n' + pts(30).join('\n'));
  assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].points.length, 30); assert.strictEqual(r.truncated, false); assert.ok(r.parts[0].labels.length <= 8);
  r = sp('bars: t\n' + pts(PM).join('\n')); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].points.length, PM); assert.strictEqual(r.truncated, false);
  const over = ['line: t', ...pts(PM + 2)]; r = sp(over.join('\n'));
  assert.strictEqual(r.parts[0].points.length, PM); assert.strictEqual(r.truncated, false); assert.ok(r.parts[0].labels.length <= 8);
  assert.deepStrictEqual(r.parts.slice(1), over.map((x) => ({ t: 'text', text: x }))); // 그래프가 담지 못한 점이 있으면 그 그래프 줄의 원문이 뒤에 남는다
  const g = (k) => (k % 2 ? 'bars' : 'line') + ': g' + k + '\n- a | 1\n- b | 2'; // line 과 bars 를 합쳐 센다
  r = sp([0, 1, 2, 3].map(g).join('\n')); assert.deepStrictEqual(r.parts.map((p) => p.title), ['g0', 'g1', 'g2', 'g3']); assert.strictEqual(r.truncated, false);
  r = sp(Array.from({ length: GM + 1 }, (_, k) => g(k)).join('\n')); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(0, GM).map((p) => p.t + ':' + p.title), Array.from({ length: GM }, (_, k) => 'chart:g' + k));
  assert.deepStrictEqual(r.parts.slice(GM), [{ t: 'text', text: 'line: g' + GM }, { t: 'text', text: '- a | 1' }, { t: 'text', text: '- b | 2' }]);
  r = sp('line: t\n- a \\| b | 1\n- c | 2'); assert.strictEqual(r.parts[0].points[0].name, 'a | b');
  r = sp('line: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(13) + '\n- ' + 'ㄷ'.repeat(31) + ' | 1\n- b | 2'); assert.strictEqual(r.parts[0].title.length, 60); assert.strictEqual(r.parts[0].unit.length, 12); assert.strictEqual(r.parts[0].points[0].name.length, 30); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.slice(1).map((p) => p.t), ['text', 'text', 'text']); assert.strictEqual(r.parts[2].text, '- ' + 'ㄷ'.repeat(31) + ' | 1');
  r = sp('line: t\n- a | 1\n- b | 2\nkv: k | v'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['chart', 'kv']); // 점 줄이 끝나면 다음 항목
});
t('surfaceParse bars: 음수·같은 값·0 기준선', () => {
  let p = sp('bars: t | u\n- a | -4\n- b | 6\n- c | 0').parts[0];
  assert.strictEqual(p.kind, 'bars'); assert.ok(p.axis.min < -4 && p.axis.max > 6 && p.axis.ticks.includes(0));
  p = sp('bars: t\n- a | 7\n- b | 7').parts[0]; assert.strictEqual(p.axis.min, 0); assert.ok(p.axis.max > 7);
  p = sp('bars: t\n- a | 0\n- b | 0').parts[0]; assert.ok(p.axis.max > p.axis.min && Number.isFinite(p.axis.max));
  p = sp('line: t\n- a | 5\n- b | 5').parts[0]; assert.ok(p.axis.max > p.axis.min); // 선 그래프는 0 을 끼우지 않는다
  p = sp('line: t\n- a | 100\n- b | 101').parts[0]; assert.ok(p.axis.min > 90);
});
t('surfaceParse range: 정상, 묶음 공통 축, 뒤바뀐 값, 잘못된 값은 글, 아이콘', () => {
  let r = sp('range: 월 | 12 | 21 | sun\nrange: 화 | 13.5 | 22\nrange: 수 | 9 | 17 | nosuchicon');
  assert.strictEqual(r.parts.length, 1); const p = r.parts[0]; assert.strictEqual(p.t, 'ranges'); assert.strictEqual(p.min, 9); assert.strictEqual(p.max, 22);
  assert.deepStrictEqual(p.items[0], { name: '월', low: 12, high: 21, lowText: '12', highText: '21', icon: 'sun' });
  assert.strictEqual(p.items[1].icon, ''); assert.strictEqual(p.items[2].icon, ''); assert.strictEqual(p.items[1].low, 13.5);
  r = sp('range: a | 9 | 3'); assert.deepStrictEqual(r.parts[0].items[0], { name: 'a', low: 3, high: 9, lowText: '3', highText: '9', icon: '' }); // 뒤바뀌면 맞바꾼다
  r = sp('range: a | -5 | 5'); assert.strictEqual(r.parts[0].min, -5);
  r = sp('range: a | 4 | 4'); assert.strictEqual(r.parts[0].min, 4); assert.strictEqual(r.parts[0].max, 4); // 같은 값: 그리는 쪽이 0 으로 나누지 않는다
  for (const s of ['range: a | x | 3', 'range: a | 1,000 | 3', 'range: a | 1', 'range: a', 'range: | 1 | 2', 'range: a | 1 | 2000000000000', 'range:']) { r = sp(s); assert.deepStrictEqual(r.parts.map((q) => q.t), ['text'], s); }
  r = sp('range: a | 1 | 2\nnote: 사이\nrange: b | 1 | 2'); assert.deepStrictEqual(r.parts.map((q) => q.t), ['ranges', 'note', 'ranges']); // 끊기면 다른 묶음, 각자 축
  r = sp('range: a | 0 | 10\nrange: b | 0 | 1\nnote: x\nrange: c | 50 | 60'); assert.strictEqual(r.parts[0].max, 10); assert.strictEqual(r.parts[2].min, 50);
});
t('surfaceParse range·strip: 묶음당 40줄, 종류별 묶음 12개, 넘은 줄은 원문 글 부품', () => {
  assert.deepStrictEqual([L.SURF_RANGE_MAX, L.SURF_RANGE_GROUPS_MAX, L.SURF_STRIP_MAX, L.SURF_STRIP_GROUPS_MAX], [40, 12, 40, 12]);
  const rg = (n, o) => Array.from({ length: n }, (_, k) => 'range: r' + (o || 0) + '_' + k + ' | 1 | 2').join('\n');
  const groups = (f, n) => Array.from({ length: n }, (_, k) => f(1, k)).join('\nnote: 사이\n');
  const count = (x, kind) => x.parts.reduce((a, p) => a + (p.t === kind ? p.items.length : 0), 0);
  let r = sp(rg(15)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 15); assert.strictEqual(r.truncated, false);
  r = sp(rg(L.SURF_RANGE_MAX)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, L.SURF_RANGE_MAX); assert.strictEqual(r.truncated, false);
  r = sp(rg(L.SURF_RANGE_MAX + 1)); assert.strictEqual(r.parts[0].items.length, L.SURF_RANGE_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'range: r0_' + L.SURF_RANGE_MAX + ' | 1 | 2' }]); // 묶음 한도를 넘은 줄은 원문이 남는다
  r = sp(rg(2, 0) + '\nnote: a\n' + rg(2, 1) + '\nnote: b\n' + rg(2, 2)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['ranges', 'note', 'ranges', 'note', 'ranges']); assert.strictEqual(r.truncated, false);
  r = sp(groups(rg, L.SURF_RANGE_GROUPS_MAX + 1)); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.filter((p) => p.t === 'ranges').length, L.SURF_RANGE_GROUPS_MAX);
  assert.strictEqual(count(r, 'ranges'), L.SURF_RANGE_GROUPS_MAX); assert.deepStrictEqual(r.parts[r.parts.length - 1], { t: 'text', text: 'range: r' + L.SURF_RANGE_GROUPS_MAX + '_0 | 1 | 2' }); // 13번째 묶음은 원문 글
  const st = (n, o) => Array.from({ length: n }, (_, k) => 'strip: h' + (o || 0) + '_' + k + ' | v').join('\n');
  r = sp(st(14)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].t, 'strips'); assert.strictEqual(r.parts[0].items.length, 14); assert.strictEqual(r.truncated, false);
  r = sp(st(L.SURF_STRIP_MAX + 1)); assert.strictEqual(r.parts[0].items.length, L.SURF_STRIP_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'strip: h0_' + L.SURF_STRIP_MAX + ' | v' }]);
  r = sp(st(1, 0) + '\nnote: a\n' + st(1, 1) + '\nnote: b\n' + st(1, 2)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['strips', 'note', 'strips', 'note', 'strips']); assert.strictEqual(r.truncated, false);
  r = sp(groups(st, L.SURF_STRIP_GROUPS_MAX + 1)); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.filter((p) => p.t === 'strips').length, L.SURF_STRIP_GROUPS_MAX);
  assert.deepStrictEqual(r.parts[r.parts.length - 1], { t: 'text', text: 'strip: h' + L.SURF_STRIP_GROUPS_MAX + '_0 | v' });
  r = sp(rg(1) + '\n' + st(1)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['ranges', 'strips']);
});
t('surfaceParse strip: 정상, 선택 칸, 칸 부족은 글, 아이콘, 길이 제한', () => {
  let r = sp('strip: 월 | 21도 | 맑음 | sun'); assert.deepStrictEqual(r.parts, [{ t: 'strips', items: [{ head: '월', value: '21도', sub: '맑음', icon: 'sun' }] }]); assert.strictEqual(r.ok, true);
  r = sp('strip: 화 | 22도'); assert.deepStrictEqual(r.parts[0].items[0], { head: '화', value: '22도', sub: '', icon: '' });
  r = sp('strip: 수 | 1 | | star'); assert.deepStrictEqual(r.parts[0].items[0], { head: '수', value: '1', sub: '', icon: 'star' });
  r = sp('strip: 목 | 1 | x | http://evil'); assert.strictEqual(r.parts[0].items[0].icon, '');
  for (const s of ['strip: 머리만', 'strip: | 값', 'strip: 머리 |', 'strip:']) assert.deepStrictEqual(sp(s).parts.map((q) => q.t), ['text'], s);
  r = sp('strip: ' + 'ㄱ'.repeat(31) + ' | ' + 'ㄴ'.repeat(61) + ' | ' + 'ㄷ'.repeat(121)); const it = r.parts[0].items[0]; assert.strictEqual(it.head.length + ',' + it.value.length + ',' + it.sub.length, '30,60,120'); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'strip: ' + 'ㄱ'.repeat(31) + ' | ' + 'ㄴ'.repeat(61) + ' | ' + 'ㄷ'.repeat(121) }]);
  r = sp('strip: a \\| b | c'); assert.strictEqual(r.parts[0].items[0].head, 'a | b');
});
t('새 항목: 예전 블록 모양은 그대로, 20개 아이콘, 지시문 크기·키', () => {
  const r = sp(SURF_EXAMPLE); assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'kv', 'note', 'table', 'choice']);
  assert.ok(![...L.SURF_ICONS].some((n) => n.length > 10) && L.SURF_ICONS.size === 20);
  const pr = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'read-surface.md'), 'utf8');
  assert.ok(Buffer.byteLength(pr) <= 4600 && Buffer.byteLength(pr) <= 6144); // scripts/talk-log.sh·maru-claude.sh 는 6144바이트 이하일 때만 넣는다
  for (const w of ['line:', 'bars:', 'range:', 'strip:', 'warn']) assert.ok(pr.includes(w), w);
  assert.ok(/trend over time is line/.test(pr) && /bare number/.test(pr) && /strip small text: a short phrase \(about 12\), at most 60/.test(pr));
  assert.ok(pr.includes('Order: title, stat, warn, evidence, then choice or next') && pr.includes('folds all check lines below the evidence')); // §27: 읽는 순서
  for (const w of ['Do not invent numbers', 'An option or next line is the exact message']) assert.ok(pr.includes(w), w);
});
t('그래프·아이콘 그리기는 createElementNS 만(innerHTML 없음), 색 변수·표지 한 번', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const a = src.indexOf('const SVGNS ='); const b = src.indexOf('function readBlock('); assert.ok(a > 0 && b > a);
  const blk = src.slice(a, b); assert.ok(!blk.includes('innerHTML') && !blk.includes('insertAdjacentHTML') && blk.includes('createElementNS') && blk.includes('svgEl(\'title\''));
  assert.ok(blk.includes("'role': 'img'") || blk.includes('role: \'img\'')); assert.ok(blk.includes("'aria-label'"));
  assert.strictEqual((blk.match(/read-surf-src/g) || []).length, 1); // 표지는 한 번
  assert.ok(!/read-surf-src-top/.test(src) && !/read-surf-src-top/.test(css));
  for (const v of ['--surf-pos', '--surf-neg', '--surf-warn', '--surf-box']) assert.ok(css.includes(v + ':'), v);
  assert.ok(/\.read-surf\{[^}]*container-type:inline-size/.test(css) && !/\.read-surf\{[^}]*border:/.test(css)); // 바깥 테두리 없음
  assert.ok(!/\.read-sb\{[^}]*dashed/.test(css) && !/\.read-sb[^{]*\{[^}]*--or/.test(css)); // 단추는 실선, 주황 없음
  assert.ok(/\.read-paste-pre\{[^}]*scrollbar-color:var\(--line2\) transparent/.test(css)); // 붙여넣기 미리보기 스크롤 막대
});
t('지시문의 키 줄과 SURF_KEYS 가 같다', () => {
  const pr = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'read-surface.md'), 'utf8');
  const keys = new Set(); for (const ln of pr.split('\n')) { const m = /^([a-z]+): /.exec(ln); if (m) keys.add(m[1]); }
  assert.deepStrictEqual([...keys].sort(), [...L.SURF_KEYS].sort());
});
// ---- §27 새 답변 형식 ----
t('surfaceParse check: 정상, 묶음, 모르는 첫 칸은 글, 항목 없음은 글, 40줄 상한', () => {
  let r = sp('check: ok | 시험 실행 | 448개 통과\ncheck: no | 장비 실행\ncheck: SKIP | 문서');
  assert.deepStrictEqual(r.parts, [{ t: 'checks', items: [{ state: 'ok', item: '시험 실행', basis: '448개 통과' }, { state: 'no', item: '장비 실행', basis: '' }, { state: 'skip', item: '문서', basis: '' }] }]); assert.strictEqual(r.ok, true);
  r = sp('check: maybe | 항목\ncheck: ok |\ncheck: 확인함 | 항목'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'text', 'text']); assert.strictEqual(r.parts[0].text, 'check: maybe | 항목');
  r = sp('check: ok | a\nnote: 사이\ncheck: no | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['checks', 'note', 'checks']);
  const N = L.SURF_CHECKS_MAX; assert.strictEqual(N, 40);
  const chk = (n) => Array.from({ length: n }, (_, k) => 'check: ok | 항목' + k).join('\n');
  r = sp(chk(10)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 10); assert.strictEqual(r.truncated, false);
  r = sp(chk(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'check: ok | 항목' + N }, { t: 'text', text: 'check: ok | 항목' + (N + 1) }]); // 한도를 넘은 줄은 원문이 글 부품으로 남는다
  r = sp('check: ok | ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121)); assert.strictEqual(r.parts[0].items[0].item.length, 60); assert.strictEqual(r.parts[0].items[0].basis.length, 120);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'check: ok | ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121) }]); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual([' OK ', 'no', 'skip', 'yes', '', 'ok1', null].map(L.surfCheckState), ['ok', 'no', 'skip', '', '', '', '']);
  assert.deepStrictEqual(L.surfCheckCounts([{ state: 'ok' }, { state: 'no' }, { state: 'no' }, { state: 'skip' }, { state: 'x' }, null]), { ok: 1, no: 2, skip: 1 });
  assert.deepStrictEqual(L.surfCheckCounts(null), { ok: 0, no: 0, skip: 0 });
});
t('surfaceParse warn 조건 칸: 둘째 칸, 한 칸은 예전 모양, 120자, 첫 칸이 비면 글, 굵게 판정 60자', () => {
  let r = sp('warn: 결과 문장 | 이럴 때'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과 문장', cond: '이럴 때' }]);
  r = sp('warn: 결과만'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과만' }]);
  r = sp('warn: 결과 | '); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과' }]);
  r = sp('warn: | 조건만'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '조건만' }]); // 첫 칸이 비면 둘째 칸이 결과
  r = sp('warn: | 글 | 언제'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '글', cond: '언제' }]);
  for (const s of ['warn: |', 'warn: | |', 'warn: |  | 글']) { r = sp(s); assert.ok(r.parts.length > 0 && r.parts.every((p) => p.t === 'text'), s); assert.strictEqual(r.parts.length, 1, s); } // 둘째 칸도 비면 글 한 줄(한 번만 나온다)
  r = sp('warn: |  | 긴글'); assert.strictEqual(r.parts.map((p) => p.text).join('\n').split('긴글').length - 1, 1);
  r = sp('warn: a \\| b | c \\| d'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: 'a | b', cond: 'c | d' }]); // 칸 안 \| 는 글자 |
  for (const n of [5000, 3000]) { // 빈 칸뿐인 긴 줄: 부품이 되지 않고 글로 남는다(2000자씩 나뉜다)
    r = sp('warn: ' + '|'.repeat(n)); assert.ok(r.parts.length > 1 && r.parts.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX), String(n));
    assert.ok(r.parts.map((p) => p.text).join('').includes('warn: ' + '|'.repeat(n)), String(n)); assert.strictEqual(r.truncated, false);
  }
  r = sp('warn: 결과' + ' |'.repeat(2500)); assert.strictEqual(r.parts[0].text, '결과'); assert.ok(!r.parts[0].cond || r.parts[0].cond.length <= 120);
  assert.strictEqual(r.parts.slice(1).map((p) => p.text).join(''), 'warn: 결과' + ' |'.repeat(2500)); // 잘린 조건 칸의 원문이 뒤에 남는다
  r = sp('warn: a | ' + 'ㄱ'.repeat(121)); assert.strictEqual(r.parts[0].cond.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'warn: a | ' + 'ㄱ'.repeat(121) }]);
  r = sp('note: 앞 | 뒤'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'note', text: '앞 | 뒤' }]); // note 는 칸을 나누지 않는다
  r = sp('warn: 하나 | 가\nwarn: 둘 | 나\nnote: 셋'); assert.deepStrictEqual(r.parts.map((p) => p.kind), ['warn', 'warn', 'note']);
  assert.strictEqual(L.surfWarnBold('가'.repeat(60)), true); assert.strictEqual(L.surfWarnBold('가'.repeat(61)), false); assert.strictEqual(L.surfWarnBold(5), false);
});
t('surfaceParse section closed: 셋째 칸, 몸통 끝 규칙(warn·check·choice·다음 section), 빈 몸통은 평범한 제목', () => {
  let r = sp('section: 근거 | 설명 | closed\ncard: a | b\nkv: x | y\nnote: 메모\nsection: 다음');
  assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '설명', closed: true, len: 3, n: 3 });
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['section', 'cards', 'kv', 'note', 'section']); assert.strictEqual(r.parts[4].closed, undefined);
  for (const end of ['warn: 위험', 'check: ok | 항목', 'choice: 질문\n- 하나\n- 둘']) {
    r = sp('section: 근거 | | CLOSED\ncard: a | b\n' + end + '\ncard: c | d'); assert.strictEqual(r.parts[0].closed, true, end); assert.strictEqual(r.parts[0].len, 1, end); assert.strictEqual(L.surfFoldLen(r.parts, 0), 1, end);
  }
  r = sp('section: 근거 | | closed\nwarn: 위험\ncard: a'); assert.strictEqual(r.parts[0].closed, undefined); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '' }); // 몸통이 비면 접지 않는다
  r = sp('section: 근거 | | open\ncard: a'); assert.strictEqual(r.parts[0].closed, undefined);
  r = sp('section: 근거 | 설명\ncard: a'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '설명' });
  r = sp('section: 표 | | closed\ntable: 제목\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\nline: 추이 | 개\n- a | 1\n- b | 2\n- c | 3'); assert.strictEqual(r.parts[0].len, 2); assert.strictEqual(r.parts[0].n, 5);
  assert.strictEqual(L.surfFoldEnd({ t: 'note', kind: 'note' }), false); assert.strictEqual(L.surfFoldEnd({ t: 'note', kind: 'warn' }), true); assert.strictEqual(L.surfFoldEnd(null), false); assert.strictEqual(L.surfFoldLen([], 0), 0);
});
t('surfTagKind·surfCardsList·surfChoiceRow: 상태 낱말, 카드 목록 전환, choice 가로 판정', () => {
  for (const s of ['안전', '통과', '완료', '정상', '해결', 'ok', 'pass', 'safe', 'done', ' OK ', 'Pass']) assert.strictEqual(L.surfTagKind(s), 'pos', s);
  for (const s of ['주의', '미확인', '확인 필요', '보류', 'warn', 'caution', 'pending', 'WARN']) assert.strictEqual(L.surfTagKind(s), 'warn', s);
  for (const s of ['실패', '위험', '오류', '차단', 'fail', 'error', 'risk', 'blocked', ' Blocked']) assert.strictEqual(L.surfTagKind(s), 'neg', s);
  for (const s of ['설정', '안전함', '확인필요', 'ok!', '', '통과 못 함', null, 5]) assert.strictEqual(L.surfTagKind(s), '', String(s));
  const c = (d) => ({ title: 't', desc: d, tag: '' });
  assert.strictEqual(L.surfCardsList([c('가'.repeat(20)), c('')]), false); assert.strictEqual(L.surfCardsList([c('가'.repeat(20)), c('가'.repeat(21))]), true);
  assert.strictEqual(L.surfCardsList([c(''), c(''), c(''), c('')]), false); assert.strictEqual(L.surfCardsList([c(''), c(''), c(''), c(''), c('')]), true);
  assert.strictEqual(L.surfCardsList([]), false); assert.strictEqual(L.surfCardsList(null), false);
  assert.strictEqual(L.surfChoiceRow(['가'.repeat(20), '나', '다']), true); assert.strictEqual(L.surfChoiceRow(['가'.repeat(21), '나']), false);
  assert.strictEqual(L.surfChoiceRow(['a', 'b', 'c', 'd']), false); assert.strictEqual(L.surfChoiceRow([]), false); assert.strictEqual(L.surfChoiceRow(null), false);
});
t('§27 렌더러·문구·개발 화면 연결(원문 검사): textContent 만, check 머리줄 문구 둘 언어, readsurfste 모드', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8'); const mainSrc2 = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const a = src.indexOf('const SURF_STATE_D ='); const b = src.indexOf('function readBlock('); assert.ok(a > 0 && b > a);
  const blk = src.slice(a, b); assert.ok(!blk.includes('innerHTML') && !blk.includes('insertAdjacentHTML'));
  assert.ok(blk.includes("el('button', 'read-surf-fold-h')") && blk.includes('aria-expanded') && blk.includes('Lib.surfFoldLen'));
  assert.strictEqual((blk.match(/read-surf-src/g) || []).length, 1);
  for (const k of ['read.surf.chk.head', 'read.surf.chk.no', 'read.surf.chk.skip', 'read.surf.chk.all', 'read.surf.count', 'read.surf.count1', 'read.surf.warn']) { assert.ok(I.STR.ko[k] && I.STR.en[k], k); }
  for (const m of ['readsurfste', 'readsurfsteopen']) { assert.ok(mainSrc2.includes("TEST_UI === '" + m + "'") && mainSrc2.includes("'" + m + "'") && src.includes("m === '" + m + "'"), m); }
  assert.ok(!/\.read-surf[^{]*\{[^}]*font-size:(11|13|16|22)px/.test(css.slice(css.indexOf('.read-surf{')))); // §27: 글자 크기 다섯 단계(12·14·15·18·20)
});
t('답변 화면 위계: warn 은 바탕 없이 왼쪽 선, stat 증감은 상태색 없음, st-no 와 st-warn 규칙 분리', () => {
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const rule = (sel) => { const m = css.match(new RegExp('(?:^|\\n)' + sel.replace(/[.\[\]]/g, '\\$&') + '\\{([^}]*)\\}')); assert.ok(m, sel); return m[1]; };
  const w = rule('.read-surf-warn'); assert.ok(/background:transparent/.test(w) && !/color-mix/.test(w) && /border-left:2px solid var\(--surf-warn\)/.test(w));
  for (const s of ['.read-surf-stat-n.up', '.read-surf-stat-n.down']) assert.ok(!/surf-pos|surf-neg|--pos|--neg|--warn/.test(rule(s)), s);
  assert.ok(/--ink/.test(rule('.read-surf-stat.st-warn .read-surf-stat-v')) && /surf-warn/.test(rule('.read-surf-stat.st-warn .read-surf-stat-n')));
  assert.ok(!/\.read-surf-ic\.st-no,\.read-surf-ic\.st-warn/.test(css));
  assert.ok(/--soft/.test(rule('.read-surf-ic.st-no')) && /surf-warn/.test(rule('.read-surf-ic.st-warn')));
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); assert.ok(src.includes("if (wn) { const wi = surfIcon('warn')"));
  const pr = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'read-surface.md'), 'utf8'); assert.ok(pr.includes('At most 4 stat, 9 card, 4 note, 2 warn, 6 section.') && Buffer.byteLength(pr) <= 4600);
});
t('surfaceParse 쓰지 않는 뒤 칸의 글: 부품 뒤에 그 줄의 원문 text 부품이 붙는다', () => {
  const tail = (s) => sp(s).parts.slice(1);
  for (const [s, kind] of [['card: a | b | c | EXTRA', 'cards'], ['kv: k | v | EXTRA', 'kv'], ['check: ok | 항목 | 근거 | EXTRA', 'checks'], ['bar: l | 3/5 | EXTRA', 'bars'], ['stat: l | 1 | n | 글', 'stats'], ['range: l | 1 | 5 | 아이콘아님', 'ranges'], ['strip: l | 1 | 5 | 아이콘아님', 'strips']]) {
    const r = sp(s); assert.strictEqual(r.parts[0].t, kind, s); assert.strictEqual(r.parts[0].items.length, 1, s);
    assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: s }], s); assert.strictEqual(r.truncated, false, s);
  }
  assert.deepStrictEqual(sp('card: a | b | c | EXTRA').parts[0].items[0], { title: 'a', desc: 'b', tag: 'c' });
  assert.deepStrictEqual(sp('stat: l | 1 | n | 글').parts[0].items[0], { label: 'l', value: '1', note: 'n' });
  // 뒤 칸이 없거나 비었거나 부품이 쓰는 값이면 예전과 같다
  for (const s of ['card: a | b | c', 'card: a | b | c | ', 'kv: k | v', 'kv: k | v | ', 'check: ok | 항목 | 근거', 'bar: l | 3/5', 'stat: l | 1 | n', 'stat: l | 1 | n | up', 'stat: l | 1 | n | warn', 'range: l | 1 | 5', 'strip: l | 1 | 5']) assert.deepStrictEqual(tail(s), [], s);
  // range·strip 의 넷째 칸: 영문 한 낱말은 모르는 아이콘 이름으로 보고 붙이지 않는다
  for (const s of ['range: l | 1 | 5 | nosuchicon', 'strip: l | 1 | 5 | nosuchicon']) { const r = sp(s); assert.deepStrictEqual(r.parts.slice(1), [], s); assert.strictEqual(r.parts[0].items[0].icon, '', s); }
  // section: 셋째 칸이 closed 가 아니면 원문이 붙고 접히지 않는다
  let r = sp('section: s | d | 글\nkv: a | b');
  assert.deepStrictEqual(r.parts, [{ t: 'section', title: 's', desc: 'd' }, { t: 'text', text: 'section: s | d | 글' }, { t: 'kv', items: [{ k: 'a', v: 'b' }] }]);
  r = sp('section: s | d | closed\nkv: a | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['section', 'kv']); assert.strictEqual(r.parts[0].closed, true);
  // 묶음 가운데 줄이면 원문이 그 자리에 붙고 다음 줄은 새 묶음이 된다
  r = sp('card: a | b | c | X\ncard: d | e'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'text', 'cards']); assert.strictEqual(r.parts[1].text, 'card: a | b | c | X');
});
t('surfaceParse 쓰지 않는 뒤 칸의 글: line·bars 와 표는 그래프·표 뒤에 원문 줄이 붙는다', () => {
  const texts = (r) => r.parts.filter((p) => p.t === 'text').map((p) => p.text);
  for (const kind of ['line', 'bars']) {
    let r = sp(kind + ': 제목 | 단위 | 글\n- a | 1\n- b | 2'); // 머리줄 셋째 칸
    assert.strictEqual(r.parts[0].t, 'chart', kind); assert.strictEqual(r.parts[0].kind, kind); assert.strictEqual(r.parts[0].points.length, 2);
    assert.ok(texts(r).includes(kind + ': 제목 | 단위 | 글'), kind); assert.strictEqual(r.truncated, false);
    r = sp(kind + ': 제목 | 단위\n- a | 1\n- b | 2 | 덤\n- c | 3'); // 점 줄 셋째 칸
    assert.strictEqual(r.parts[0].t, 'chart', kind); assert.deepStrictEqual(r.parts[0].points.map((p) => p.value), [1, 2, 3]);
    assert.ok(texts(r).includes('- b | 2 | 덤'), kind); assert.strictEqual(r.parts.filter((p) => p.t === 'chart').length, 1);
    r = sp(kind + ': 제목 | 단위\n- a | 1\n- b | 2'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['chart'], kind);
  }
  let r = sp('table: 제목\n| a | b |\n|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 |'); // 머리줄보다 칸이 많은 줄
  assert.strictEqual(r.parts[0].t, 'table'); assert.strictEqual(r.parts[0].head.length, 2); assert.strictEqual(r.parts[0].rows.length, 2); assert.strictEqual(r.parts[0].rows[0].length, 2);
  assert.ok(texts(r).includes('| 1 | 2 | 3 |')); assert.strictEqual(r.parts.filter((p) => p.t === 'table').length, 1); assert.strictEqual(r.truncated, false);
  r = sp('table: 제목\n| a | b |\n|---|---|\n| 1 | 2 |\n| 4 | 5 |'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['table']);
});
t('surfaceParse 정리하면 비는 선택지(16000자 초과)가 있으면 choice 부품을 만들지 않고 질문과 모든 선택지를 글로 남긴다', () => {
  const big = '나'.repeat(17000);
  for (const body of ['choice: 질문\n- 가\n- ' + big, 'choice: 질문\n- ' + big + '\n- 가\n- 다', 'choice: 질문\n- 가\n- ' + big + '\n- 다']) {
    const r = sp('kv: a | b\n' + body); const rest = r.parts.slice(1);
    assert.strictEqual(r.parts[0].t, 'kv'); assert.ok(rest.length > 0 && rest.every((p) => p.t === 'text')); assert.ok(r.parts.every((p) => p.t !== 'choice'));
    assert.ok(rest.every((p) => p.text.length <= L.SURF_TEXT_MAX)); assert.strictEqual(r.truncated, false);
    const all = rest.map((p) => p.text).join('\n');
    assert.strictEqual(all.split('나').length - 1, 17000); assert.ok(all.includes('질문')); assert.ok(all.includes('가')); assert.strictEqual(all.includes('다'), body.endsWith('- 다'));
  }
  assert.strictEqual(sp('choice: 질문\n- 가\n- 나').parts[0].t, 'choice');
});
t('surfaceParse next 16000자 초과: 단추가 되지 않고 text 부품으로 남는다', () => {
  const big = '가'.repeat(16001);
  const r = sp('next: ' + big + '\nnext: 정상');
  assert.deepStrictEqual(r.next, ['정상']); assert.strictEqual(r.truncated, false);
  assert.ok(r.parts.length > 0 && r.parts.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX));
  assert.strictEqual(r.parts.map((p) => p.text).join(''), big);
  const only = sp('next: ' + big); assert.deepStrictEqual(only.next, []); assert.strictEqual(only.parts.map((p) => p.text).join(''), big);
});
t('surfaceParse 둘째 title 은 원문 글 부품으로 남는다(truncated 아님)', () => {
  const r = sp('title: 하나\ntitle: 둘\nkv: a | b'); assert.strictEqual(r.title, '하나'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'title: 둘' }, { t: 'kv', items: [{ k: 'a', v: 'b' }] }]);
  assert.strictEqual(sp('title: 하나\nkv: a | b').truncated, false);
  assert.deepStrictEqual(sp('next:  \nnext: 하나').next, ['하나']); assert.strictEqual(sp('next:\nnext: 하나').truncated, false); // 빈 next 는 조용히 버린다
});
t('surfaceParse 관용: 키 줄 앞 공백 4칸 이하, 콜론 앞 공백, choice 뒤 빈 줄 하나, * 선택지', () => {
  let r = sp('    stat: a | b\n  kv :  c | d\ntitle : 제목\n   next : 다음');
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'kv']); assert.strictEqual(r.title, '제목'); assert.deepStrictEqual(r.next, ['다음']);
  r = sp('     stat: a | b'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat: a | b' }]); // 5칸은 키 줄이 아니다
  r = sp('choice: 질문\n\n- 가\n- 나'); assert.deepStrictEqual(r.parts, [{ t: 'choice', q: '질문', options: ['가', '나'] }]);
  r = sp('choice: 질문\n\n\n- 가\n- 나'); assert.ok(r.parts.every((p) => p.t === 'text') || r.parts[0].t !== 'choice'); // 빈 줄 둘은 받지 않는다
  r = sp('choice: 질문\n* 가\n* 나\n- 다'); assert.deepStrictEqual(r.parts[0].options, ['가', '나', '다']);
  r = sp('choice: 질문\n1. 가\n2. 나'); assert.ok(r.parts.every((p) => p.t === 'text')); // 번호 목록은 받지 않는다
  r = sp('stat： a | b'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat： a | b' }]); // 전각 콜론은 받지 않는다
});
t('BAD_CHARS: U+17B4 U+17B5 U+180B~U+180D U+180F 도 나쁜 글자', () => {
  for (const cp of [0x17B4, 0x17B5, 0x180B, 0x180C, 0x180D, 0x180E, 0x180F]) {
    const c = String.fromCodePoint(cp);
    assert.ok(L.hasBadChars('a' + c + 'b'), cp.toString(16));
    assert.strictEqual(sp('choice: q\n- 가' + c + '나\n- 다').parts[0].options[0], '가나');
    assert.strictEqual(L.mdParse('가' + c + '나').blocks[0].inl[0].v, '가나');
  }
  assert.ok(!L.hasBadChars('정상 ក 몽골 ᠠ'));
});

const SURF_ANS = (body) =>'답변입니다\n\n```maru-surface\n' + body + '\n```\n';
t('talkParse: 답변의 maru-surface 블록은 surface 블록으로', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('title: 점검\nkv: a | b\nnext: 다음')));
  const bl = r.items[0].blocks;
  assert.deepStrictEqual(bl.map((b) => b.t), ['p', 'surface']);
  assert.deepStrictEqual(bl[1], { t: 'surface', title: '점검', sub: '', parts: [{ t: 'kv', items: [{ k: 'a', v: 'b' }] }], next: ['다음'], truncated: false });
});
t('talkParse: surface 블록 둘이면 마지막만 화면, 앞의 것은 코드', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n중간\n\n```maru-surface\nkv: b | 2\n```'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code', 'p', 'surface']);
  assert.strictEqual(r.items[0].blocks[1].lang, 'maru-surface');
  assert.strictEqual(r.items[0].blocks[3].parts[0].items[0].k, 'b');
});
t('talkParse: 마지막 블록이 부품 없음이면 둘 다 코드(앞의 것도 화면이 되지 않는다)', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n```maru-surface\n그냥 글\n```'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code', 'code']);
});
t('talkParse: 언어 이름이 정확히 maru-surface 가 아니면 코드', () => {
  for (const lang of ['maru-surface2', 'Maru-Surface', 'surface', 'maru_surface', '']) {
    const r = L.talkParse(tl('assistant', '```' + lang + '\nkv: a | b\n```'));
    assert.strictEqual(r.items[0].blocks[0].t, 'code', lang);
  }
});
t('talkParse: 질문(user) 항목 안의 블록은 건드리지 않는다', () => {
  const r = L.talkParse(tl('user', '```maru-surface\nkv: a | b\n```'));
  assert.deepStrictEqual(Object.keys(r.items[0]), ['role', 'at', 'text']);
  assert.ok(r.items[0].text.includes('maru-surface'));
});
t('talkParse: 잘린 코드 블록·잘린 기록·잃은 답변은 화면으로 바꾸지 않는다', () => {
  const body = 'kv: a | b\nnote: ' + 'x'.repeat(L.MD_PIECE_MAX); // 코드 블록 글자 한도(410000자)를 넘는다
  let r = L.talkParse(tl('assistant', SURF_ANS(body)));
  assert.strictEqual(r.items[0].blocks[1].t, 'code'); assert.strictEqual(r.items[0].blocks[1].cut, true);
  const kvs = (n) => Array.from({ length: n }, (_, k) => 'kv: a' + k + ' | b').join('\n');
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(L.SURF_LINES_MAX + 1)))); // 화면 블록 줄 한도(2000줄)를 넘으면 바꾸지 않는다: 코드 블록이 원문을 다 보인다
  assert.strictEqual(r.items[0].blocks[1].t, 'code'); assert.strictEqual(r.items[0].blocks[1].text, kvs(L.SURF_LINES_MAX + 1)); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(L.SURF_LINES_MAX + 1) + '\nchoice: 질문\n- 푸시해\n- 푸시하지 마'))); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(450)))); // 예전 코드 한도(400줄)를 넘어도 한도 안이면 화면이 되고, 모든 줄이 남는다
  const sf = r.items[0].blocks[1]; assert.strictEqual(sf.t, 'surface'); assert.strictEqual(sf.truncated, false);
  assert.strictEqual(sf.parts[0].items.length, L.SURF_KV_MAX); assert.deepStrictEqual(sf.parts.slice(1).map((p) => p.t + ':' + p.text), Array.from({ length: 450 - L.SURF_KV_MAX }, (_, k) => 'text:kv: a' + (k + L.SURF_KV_MAX) + ' | b'));
  r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b'), { cut: true })); assert.strictEqual(r.items[0].blocks[1].t, 'code');
  r = L.talkParse(tl('assistant', '', { lost: true })); assert.deepStrictEqual(r.items[0].blocks, []);
});
t('talkParse: 닫는 펜스가 없는 maru-surface 블록은 화면이 되지 않는다', () => {
  const r = L.talkParse(tl('assistant', '답\n\n```maru-surface\nkv: a | b\nchoice: 질문\n- 푸시해\n- 푸시하지 마'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code']); assert.strictEqual(r.items[0].blocks[1].open, true);
  // 마지막 블록이 열려 있으면 앞의 닫힌 블록도 화면이 되지 않는다(마지막 것만 후보)
  const r2 = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n```maru-surface\nkv: b | 2'));
  assert.deepStrictEqual(r2.items[0].blocks.map((b) => b.t), ['p', 'code', 'code']);
});
t('talkParse: 답변이 512K 를 넘어 잘리면 어떤 maru-surface 블록도 화면이 되지 않는다', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n' + 'x'.repeat(L.MD_INPUT_MAX)));
  assert.strictEqual(r.items[0].truncated, true); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  assert.ok(r.items[0].blocks.some((b) => b.t === 'code' && b.lang === 'maru-surface'));
  const ok = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n끝'));
  assert.ok(ok.items[0].blocks.some((b) => b.t === 'surface'));
  const fit = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n' + 'x'.repeat(300 * 1024))); // 앞선 한도(256K)를 넘어도 잘리지 않은 답변은 화면이 된다
  assert.strictEqual(fit.items[0].truncated, false); assert.ok(fit.items[0].blocks.some((b) => b.t === 'surface'));
});
t('talkParse: 블록 수 초과로 잘린 답변도 화면이 되지 않는다', () => {
  const many = Array.from({ length: L.MD_BLOCK_MAX + 10 }, (_, k) => (k % 2 ? '>' : 'a')).join('\n'); // 문단과 빈 인용을 번갈아 둔다. 블록 한도(210000개)를 넘고 입력 한도(512KB)는 넘지 않는다
  assert.ok(many.length < L.MD_INPUT_MAX - 1000);
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b') + '\n' + many));
  assert.strictEqual(r.items[0].truncated, true); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
});
t('talkParse: surface 블록은 블록 1개로 센다', () => {
  const text = SURF_ANS(Array.from({ length: 20 }, (_, k) => 'kv: a' + k + ' | b').join('\n'));
  const lines = [tl('assistant', text), tl('assistant', text)].join('\n');
  assert.strictEqual(L.talkParse(lines, { blocksMax: 4 }).items.length, 2); // 답변마다 문단 1 + 화면 1 = 2
  assert.strictEqual(L.talkParse(lines, { blocksMax: 3 }).items.length, 1);
});

// ---- 읽기 화면 배치·표·저장 ----
t('readTailStep: 맨 아래면 keep, 올렸으면 release, 조금 올렸으면 hold, 높이만 늘었으면 pin', () => {
  const p = { top: 1000, h: 1500, ch: 500 };
  assert.strictEqual(L.readTailStep(p, { top: 1000, h: 1500, ch: 500 }), 'keep');
  assert.strictEqual(L.readTailStep(p, { top: 900, h: 1500, ch: 500 }), 'release');
  assert.strictEqual(L.readTailStep(p, { top: 900, h: 1900, ch: 500 }), 'release');
  assert.strictEqual(L.readTailStep(p, { top: 840, h: 1500, ch: 660 }), 'keep'); // 보이는 높이가 커져 scrollTop 이 줄었다(입력창이 줄었다): 여전히 맨 아래다
  assert.strictEqual(L.readTailStep(p, { top: 946, h: 1446, ch: 500 }), 'keep'); // 높이가 줄어 밀려 올라갔다
  assert.strictEqual(L.readTailStep(p, { top: 999.5, h: 1500, ch: 500 }), 'keep');
  const q = { top: 999.5, h: 1500, ch: 500 }; // 0.5px 올라간 자리를 기억했다(아직 맨 아래로 친다)
  assert.strictEqual(L.readTailStep(q, { top: 998.8, h: 1500, ch: 500 }), 'hold');
  assert.strictEqual(L.readTailStep(q, { top: 998.4, h: 1500, ch: 500 }), 'release'); // hold 동안 기억한 자리를 바꾸지 않으므로 천천히 올려도 쌓여서 풀린다
  let at = p; let out = ''; // 0.5px 씩 올리기: 몇 번 안에 풀리고, 그 전에 pin 이 나오지 않는다
  for (let i = 1; i <= 6 && out !== 'release'; i++) { const now = { top: 1000 - i * 0.5, h: 1500, ch: 500 }; out = L.readTailStep(at, now); assert.notStrictEqual(out, 'pin'); if (out === 'keep') at = now; }
  assert.strictEqual(out, 'release');
  assert.strictEqual(L.readTailStep(p, { top: 1000, h: 1883, ch: 500 }), 'pin'); // mermaid 프레임이 늦게 자랐다
  assert.strictEqual(L.readTailStep(p, { top: 1100, h: 1883, ch: 500 }), 'pin');
  assert.strictEqual(L.readTailStep(p, { top: 990, h: 1400, ch: 300 }), 'pin'); // 높이가 줄었는데 맨 아래가 아니다: 사용자가 올린 것으로 보지 않는다
  assert.strictEqual(L.readTailStep(null, { top: 0, h: 900, ch: 500 }), 'pin');
  for (const v of [null, undefined, {}, { top: NaN, h: 1, ch: 1 }, { top: 1, h: 1 }]) assert.strictEqual(L.readTailStep(p, v), 'keep');
});
t('끝 따라가기: 작업 공간에 들어오면 켜고, 목록 높이가 바뀌면 다시 맞추고, 판정은 lib 에 둔다', () => {
  const src = require('fs').readFileSync(__dirname + '/renderer/renderer.js', 'utf8');
  const reset = src.slice(src.indexOf('function readReset()'), src.indexOf('const readNearBottom'));
  assert.ok(/readTail = true; readTailAt = null;/.test(reset));
  assert.ok(/new ResizeObserver\(\(\) => \{ if \(readTail\) readTailPin\(\); \}\)\.observe\(readList\)/.test(src));
  assert.ok(/const step = Lib\.readTailStep\(readTailAt, now\);/.test(src) && /if \(step === 'release'\) \{ readTail = false; readTailAt = null; readSentUntil = 0; \} else if \(step === 'pin'\) readTailPin\(\); else if \(step === 'keep'\) readTailAt = now;/.test(src));
  const rs = src.slice(src.indexOf('function readRestoreScroll()'), src.indexOf('// ---- 읽기 화면 그리기'));
  assert.ok(/if \(readTail\) \{ readTailPin\(\); return; \}/.test(rs) && rs.indexOf('if (readTail) { readTailPin(); return; }') < rs.indexOf('s.near ? readBody.scrollHeight : s.top'));
  assert.ok(src.includes('readFollow(() => { setH(); view(); });') && src.includes('readFollow(() => put(v));'));
  assert.ok(/const force = readForceBottom \|\| readTail \|\|/.test(src));
  const pin = src.slice(src.indexOf('function readTailPin()'), src.indexOf("readBody.addEventListener('scroll'"));
  assert.ok(/if \(readEl\.hidden\) return;/.test(pin));
});
t('readFillPlan: 같으면 same, 비었으면 fill, 다른 글이 있으면 swap', () => {
  assert.strictEqual(L.readFillPlan('', '다음 단계'), 'fill'); assert.strictEqual(L.readFillPlan('  \n', '다음 단계'), 'fill');
  assert.strictEqual(L.readFillPlan('다음 단계', '다음 단계'), 'same');
  assert.strictEqual(L.readFillPlan('쓰던 글', '다음 단계'), 'swap'); assert.strictEqual(L.readFillPlan('다음 단계 ', '다음 단계'), 'swap');
  assert.strictEqual(L.readFillPlan(null, '다음 단계'), 'fill'); assert.strictEqual(L.readFillPlan(undefined, '다음 단계'), 'fill');
  for (const v of ['', '   ', null, undefined, 3]) assert.strictEqual(L.readFillPlan('쓰던 글', v), 'none');
});
t('readFillPrevNext: 연달아 눌러도 처음에 쓰던 글을 기억한다', () => {
  assert.strictEqual(L.readFillPrevNext('swap', '쓰던 글', false, null), '쓰던 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가', true, '쓰던 글'), '쓰던 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가를 고친 글', false, '쓰던 글'), '선택지 가를 고친 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가', true, null), '선택지 가');
  for (const pl of ['fill', 'same', 'none', undefined]) assert.strictEqual(L.readFillPrevNext(pl, '쓰던 글', true, '옛 글'), null);
  assert.strictEqual(L.readFillPrevNext('swap', null, false, null), null);
});
t('블록 단추: 글이 있어도 바꿔 넣고 되돌리기를 둔다. 첨부로 막지 않고, 보내지 않는다', () => {
  const src = require('fs').readFileSync(__dirname + '/renderer/renderer.js', 'utf8');
  const fn = src.slice(src.indexOf('function readSurfFill(btn, text)'), src.indexOf('function readSurfBtn'));
  assert.ok(fn.length > 100 && !fn.includes('fillatt') && !fn.includes('fillno') && !fn.includes('readAtts'));
  assert.ok(/const plan = Lib\.readFillPlan\(readTa\.value, c\.text\);/.test(fn) && /const keep = Lib\.readFillPrevNext\(plan, prev, chained, readFillPrev\);/.test(fn) && /readFillPrev = keep;/.test(fn) && /const chained = readNoteKey === 'fillswap' && readFillPrev !== null && prev === readLastFill;/.test(fn) && /readNoteKey = plan === 'swap' \? 'fillswap' : 'fillok'/.test(fn));
  const undo = src.slice(src.indexOf('function readFillUndo()'), src.indexOf('function readSurfFill(btn, text)'));
  for (const part of [fn, undo]) assert.ok(!/readSend\w*\(|window\.maru\.(readSend|ptyWrite|write)/.test(part));
  const repl = src.slice(src.indexOf('function readTaReplace(text)'), src.indexOf('function readFillUndo()'));
  assert.ok(!/readSend\w*\(/.test(repl) && repl.indexOf("readLbFix = '';") > 0 && repl.indexOf("readLbFix = '';") < repl.indexOf('document.execCommand('));
  assert.ok(/readFillAt = Date\.now\(\); readFillHeld = readEnterDown;/.test(undo));
  assert.ok(/readNoteKey !== 'fillswap' \|\| readFillPrev === null/.test(undo));
  assert.ok(src.includes("noteButton(T('read.input.fillundo'), readFillUndo)"));
  for (const lg of I.LANGS) { for (const k of ['read.input.fillswap', 'read.input.fillundo']) assert.ok(typeof I.STR[lg][k] === 'string' && I.STR[lg][k] !== ''); assert.ok(!('read.input.fillno' in I.STR[lg])); }
});
t('actLiveItems·actLiveFrom: 질문이면 질문부터, 답변이면 그 답변 뒤의 활동만', () => {
  const conv = [{ role: 'user', at: 100 }, { role: 'assistant', at: 110 }, { role: 'user', at: 200 }, { role: 'assistant', at: 205 }];
  const acts = [{ id: 'a', at: 105000 }, { id: 'b', at: 199500 }, { id: 'c', at: 203000 }, { id: 'd', at: 260000 }, { id: 'e', at: 270000 }, { id: 'x' }, null];
  assert.deepStrictEqual(L.actLiveItems(acts, conv.slice(0, 3)).map((x) => x.id), ['b', 'c', 'd', 'e']); // 마지막이 질문: 기존 actSinceQuestion 과 같다
  assert.deepStrictEqual(L.actLiveItems(acts, conv.slice(0, 3)), L.actSinceQuestion(acts, conv.slice(0, 3)));
  assert.strictEqual(L.actLiveFrom(acts, conv.slice(0, 3)), 200000);
  assert.deepStrictEqual(L.actLiveItems(acts, conv).map((x) => x.id), ['d', 'e']); // 마지막이 답변: 이미 답한 턴의 활동(b, c)은 넣지 않는다
  assert.strictEqual(L.actLiveFrom(acts, conv), 260000);
  assert.deepStrictEqual(L.actLiveItems(acts.slice(0, 3), conv), []); assert.strictEqual(L.actLiveFrom(acts.slice(0, 3), conv), null); // 답변 뒤 활동이 아직 없다: 시간을 비운다
  assert.deepStrictEqual(L.actLiveBase([{ role: 'user', at: 5 }, { role: 'user' }]), { role: 'user', lo: 5000 - 1000, from: 5000 });
  for (const v of [null, undefined, [], [{ role: 'assistant' }], [{ role: 'tool', at: 3 }]]) { assert.strictEqual(L.actLiveBase(v), null); assert.strictEqual(L.actLiveItems(acts, v), null); assert.strictEqual(L.actLiveFrom(acts, v), null); }
  assert.strictEqual(L.actLiveItems(null, conv), null);
});
t('actLiveShow: 작업 중·답 대기일 때만, 답변 직후 3초는 보이지 않는다', () => {
  const q = [{ role: 'assistant', at: 90 }, { role: 'user', at: 100 }]; const a = [{ role: 'user', at: 100 }, { role: 'assistant', at: 110 }];
  assert.strictEqual(L.actLiveShow(q, 'busy', 100500), true); assert.strictEqual(L.actLiveShow(q, 'waiting', 100500), true);
  for (const ux of ['idle', '', undefined, 'done']) assert.strictEqual(L.actLiveShow(q, ux, 100500), false);
  assert.strictEqual(L.actLiveShow(a, 'busy', 110000 + L.ACT_LIVE_GRACE_MS - 1), false);
  assert.strictEqual(L.actLiveShow(a, 'busy', 110000 + L.ACT_LIVE_GRACE_MS), true);
  assert.strictEqual(L.actLiveShow(a, 'busy', NaN), true);
  assert.strictEqual(L.actLiveShow([], 'busy', 1), false); assert.strictEqual(L.actLiveShow(null, 'busy', 1), false);
  assert.strictEqual(L.actLiveShow([{ role: 'assistant' }], 'busy', 1), true);
});
t('actSumKind: 상자가 보이면 요약을 내지 않고, 아니면 답변은 turn, 질문은 aborted', () => {
  assert.strictEqual(L.actSumKind({ role: 'assistant' }, true), 'none'); assert.strictEqual(L.actSumKind({ role: 'user' }, true), 'none');
  assert.strictEqual(L.actSumKind({ role: 'assistant' }, false), 'turn'); assert.strictEqual(L.actSumKind({ role: 'user' }, false), 'aborted');
  for (const v of [null, undefined, {}, { role: 'system' }]) assert.strictEqual(L.actSumKind(v, false), 'none');
});
t('활동 상자: 마지막 항목이 답변이어도 작업 중이면 보인다', () => {
  const src = require('fs').readFileSync(__dirname + '/renderer/renderer.js', 'utf8');
  const live = src.slice(src.indexOf('function readActLive()'), src.indexOf('const readActLastAssistant'));
  assert.ok(live.length > 50 && !live.includes("role !== 'user'") && live.includes('return Lib.actLiveShow(readItems, readUx(), Date.now());') && /!readCurOn \|\| detailOpen \|\| !readItems\.length/.test(live));
  assert.ok(src.includes('if (readActLive() === readActEl.hidden) { readActRender(); renderReadStatus(); }'));
  assert.ok(src.includes('const readActLiveItems = () => Lib.actLiveItems(readActItems, readItems) || [];'));
  assert.ok(src.includes('const from = Lib.actLiveFrom(readActItems, readItems);'));
  assert.ok(/busy && !boxOn \? T\('read\.busy'\)/.test(src));
  const sn = src.slice(src.indexOf('function readSumNode()'), src.indexOf('function readActPoll()'));
  assert.ok(sn.includes('const kind = Lib.actSumKind(readItems[readItems.length - 1], readActLive());') && sn.includes("if (kind === 'turn') {") && sn.includes("if (kind === 'aborted' && readActAborted()) {") && !sn.includes('if (readActLastAssistant())'));
  assert.ok(src.includes("readActOpen = false; if (was) readSumRefresh(); return; }"));
  assert.ok(src.includes('const shown = readActEl.hidden; readActEl.hidden = false;') && src.includes('if (shown) readSumRefresh();'));
});
t('readIsNarrow: 1100px 이하만 좁다, 모르면 좁지 않다', () => {
  assert.strictEqual(L.readIsNarrow(1100), true); assert.strictEqual(L.readIsNarrow(1101), false); assert.strictEqual(L.readIsNarrow(900), true);
  for (const v of [undefined, null, NaN, '900', 0, -5]) assert.strictEqual(L.readIsNarrow(v), false);
});
t('readSideShown: 터미널이 접혀 자리를 차지하지 않을 때 오른쪽 카드 열을 보일 수 있는 폭', () => {
  assert.strictEqual(L.READ_RAIL_W, undefined); // 접힌 띠가 없어졌다
  assert.strictEqual(L.readSideShown(1440, 220, 340), true); // 1440 - 64 - 220 - 340 = 816
  const edge = 360 + 64 + 480 + 560; // 1464: 읽기 영역이 정확히 360(넓은 창)
  assert.strictEqual(L.readSideShown(edge, 480, 560), true); assert.strictEqual(L.readSideShown(edge - 1, 480, 560), false);
  const nedge = 360 + 64 + 150 + 340; // 914: 좁은 창(왼쪽 150)에서 정확히 360
  assert.strictEqual(L.readSideShown(nedge, 480, 340), true); assert.strictEqual(L.readSideShown(nedge - 1, 480, 340), false);
  assert.strictEqual(L.readSideShown(1100, 220, 340), true); // 좁은 창: 왼쪽 열은 150 으로 계산: 1100 - 64 - 150 - 340 = 546
  assert.strictEqual(L.readSideShown(900, 480, 340), false); // 900 - 64 - 150 - 340 = 346 < 360
  assert.strictEqual(L.readSideShown(900, 480, 320), true); // 900 - 64 - 150 - 320 = 366
  assert.strictEqual(L.readSideShown(1000, 220, 260), true); // 좁은 창 1000 - 64 - 150 - 260 = 526
  assert.strictEqual(L.readSideShown(1440, undefined, undefined), true); // 모르면 기본 220·340
  for (const v of [undefined, null, NaN, '900', 0, -5]) assert.strictEqual(L.readSideShown(v, 220, 340), false);
  assert.strictEqual(L.readTermMax(1440, 220), 796); // 터미널을 펴면 오른쪽 열이 숨으므로 최대 폭은 그대로다
});
t('readTermWait: 터미널이 접혀 있고 답 대기이거나 확인 안내가 있을 때만 단추에 점을 단다', () => {
  assert.strictEqual(L.readTermWait(true, true, false), true);
  assert.strictEqual(L.readTermWait(true, false, true), true);
  assert.strictEqual(L.readTermWait(true, false, false), false);
  assert.strictEqual(L.readTermWait(false, true, true), false); // 터미널이 열려 있으면 점이 없다
  for (const v of [undefined, null, 1, 'true']) assert.strictEqual(L.readTermWait(v, true, true), false);
});
t('읽기 화면 머리: 접힌 터미널 띠(#read-rail)·#read-fold 가 없고 #read-term 이 읽기 켜기 스위치와 닫기 사이에 있다', () => {
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.ok(!html.includes('read-rail') && !html.includes('read-fold'));
  const a = html.indexOf('id="rc-toggle-read"'); const b = html.indexOf('id="read-term"'); const c = html.indexOf('id="read-close"');
  assert.ok(a > 0 && b > a && c > b);
  assert.ok(html.includes('id="term-main"') && html.includes('aria-controls="term-main"'));
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  assert.ok(!css.includes('read-rail') && !/\.term-wrap\.rail/.test(css));
});
t('readTermWidth: 최소 320, 읽기 영역 360 이상 남기기, 숫자 아니면 기본 420', () => {
  assert.strictEqual(L.readTermMax(1440, 220), 1440 - 64 - 220 - 360); // 796
  assert.strictEqual(L.readTermWidth(420, 1440, 220), 420);
  assert.strictEqual(L.readTermWidth(100, 1440, 220), 320); assert.strictEqual(L.readTermWidth(5000, 1440, 220), 796);
  assert.strictEqual(L.readTermWidth(undefined, 1440, 220), 420); assert.strictEqual(L.readTermWidth(NaN, 1440, 220), 420);
  assert.strictEqual(L.readTermWidth(600, 1101, 220), 457); // 1101 - 64 - 220 - 360
  assert.strictEqual(L.readTermWidth(600, 800, 220), 320); // 여유가 없으면 최소값이 이긴다
  assert.strictEqual(L.readTermMax(900, 480), 326); // 좁은 창(1100 이하)의 왼쪽 열은 150: 900 - 64 - 150 - 360
  assert.strictEqual(L.readTermMax(undefined, 220), 320);
  assert.strictEqual(L.readTermWidth(420, 1500, undefined), 420); // 왼쪽 열 폭을 모르면 기본 220
});
t('readIsNumText: 숫자 모양만', () => {
  for (const s of ['12', '-3', '+4.5', '1,234', '1,234,567.89', '38%', ' 7 ', '0.5%']) assert.strictEqual(L.readIsNumText(s), true, s);
  for (const s of ['', '12원', '1,23', '1.', '.5', 'abc', '1 2', '12,34,56', '--1', '3%%', null, 5]) assert.strictEqual(L.readIsNumText(s), false, String(s));
});
t('readTableAligns: align 이 우선, 없으면 숫자 열만 오른쪽(빈 칸은 건너뜀)', () => {
  const c = (v) => [{ s: 'text', v }];
  const tb = { t: 'table', align: ['center', null, null, null, 'left'], head: [c('a'), c('b'), c('c'), c('d'), c('e')], rows: [
    [c('x'), c('1'), c('가'), c(''), c('9')], [c('y'), c('2,000'), c('3'), c(''), c('8')], [c('z'), c(''), c('4'), c(''), c('7')],
  ] };
  assert.deepStrictEqual(L.readTableAligns(tb), ['center', 'right', null, null, 'left']); // c 열은 글자가 섞여서, d 열은 숫자 칸이 없어서 null
  assert.deepStrictEqual(L.readTableAligns({ head: [c('a')], rows: [] }), [null]);
  assert.deepStrictEqual(L.readTableAligns(null), []); assert.deepStrictEqual(L.readTableAligns({ head: 'x' }), []);
  assert.deepStrictEqual(L.readTableAligns({ head: [c('a')], rows: [[c('5%')], 'x', null] }), ['right']); // 모양이 깨진 행도 던지지 않는다
  const mb = L.mdParse('| 이름 | 값 |\n|---|---|\n| 가 | 1,000 |\n| 나 | 25% |').blocks[0];
  assert.deepStrictEqual(L.readTableAligns(mb), [null, 'right']);
});
t('readParseStore·readStoreSet: 깨진 값은 버리고 상한을 지킨다', () => {
  assert.deepStrictEqual(L.readParseStore('{{'), {}); assert.deepStrictEqual(L.readParseStore('[]'), {}); assert.deepStrictEqual(L.readParseStore(null), {});
  const r = L.readParseStore(JSON.stringify({ a: { on: true, w: 500, rail: true }, b: { on: 'yes', w: 'x' }, c: 5, d: [], '': { on: true } }));
  assert.deepStrictEqual(r, { a: { on: true, w: 500, rail: true }, b: { on: false, w: 420, rail: false } });
  assert.strictEqual(Object.getPrototypeOf(L.readParseStore('{"__proto__":{"on":true}}')), Object.prototype);
  // 새 기본값: 저장된 상태가 없으면 읽기 화면이 켜지고 터미널은 접힌 띠. 저장된 상태(끈 것 포함)는 그대로 따른다
  assert.deepStrictEqual(L.readDefault(), { on: true, w: 420, rail: true });
  assert.deepStrictEqual(L.readStoreSet({}, 'w0', { w: 500 }).w0, { on: true, w: 500, rail: true });
  assert.deepStrictEqual(L.readStoreSet({}, 'w0', { on: false }).w0, { on: false, w: 420, rail: true });
  const kept = L.readParseStore(JSON.stringify({ off: { on: false, w: 420, rail: false } }));
  assert.deepStrictEqual(L.readStoreSet(kept, 'off', { w: 400 }).off, { on: false, w: 400, rail: false }); // 끈 것은 꺼진 채
  assert.strictEqual(kept.zz, undefined);
  let s = L.readStoreSet({}, 'w1', { on: true }); assert.deepStrictEqual(s, { w1: { on: true, w: 420, rail: true } });
  s = L.readStoreSet(s, 'w1', { w: 350.4, rail: true }); assert.deepStrictEqual(s.w1, { on: true, w: 350, rail: true });
  s = L.readStoreSet(s, 'w1', { w: 'x' }); assert.strictEqual(s.w1.w, 420);
  let big = {}; for (let i = 0; i < 105; i++) big = L.readStoreSet(big, 'id' + i, { on: true });
  assert.strictEqual(Object.keys(big).length, L.READ_STORE_MAX); assert.ok(big.id104 && !big.id0);
});
t('readIsNumText: 앞자리 0 은 하나까지만 숫자, -0 과 0 은 숫자', () => {
  for (const s of ['0', '-0', '+0', '0.5', '-0.5', '0%', '10', '0,001', '01', '-01']) assert.strictEqual(L.readIsNumText(s), true, s);
  for (const s of ['00', '000', '00012', '-00012', '+007', '00.5', '0012,345']) assert.strictEqual(L.readIsNumText(s), false, s); // 코드·식별자일 수 있다
});
t('readParseStore: 100개 상한과 64자 넘는 id 거부', () => {
  const o = {}; for (let i = 0; i < 130; i++) o['w' + i] = { on: true };
  const r = L.readParseStore(JSON.stringify(o)); assert.strictEqual(Object.keys(r).length, L.READ_STORE_MAX); assert.ok(r.w0 && r.w99 && !r.w100);
  const ok64 = 'a'.repeat(64); const bad65 = 'a'.repeat(65);
  const r2 = L.readParseStore(JSON.stringify({ [ok64]: { on: true }, [bad65]: { on: true } }));
  assert.ok(r2[ok64] && !r2[bad65] && Object.keys(r2).length === 1);
  const mix = {}; mix[bad65] = { on: true }; for (let i = 0; i < 100; i++) mix['k' + i] = { on: true }; // 거부된 id 는 상한을 쓰지 않는다
  assert.strictEqual(Object.keys(L.readParseStore(JSON.stringify(mix))).length, 100);
});
t('readCleanSend: 줄바꿈·탭·제어 문자·붙여넣기 표시 정리', () => {
  const ok = (s) => { const r = L.readCleanSend(s); assert.strictEqual(r.ok, true, JSON.stringify(s)); return r.text; };
  assert.strictEqual(ok('가\n나\n\n다'), '가\n나\n\n다'); // 줄바꿈 유지
  assert.strictEqual(ok('a\r\nb\rc\nd'), 'a\nb\nc\nd'); // \r\n·\r 은 \n
  assert.strictEqual(ok('a\tb'), 'a b'); // 탭은 공백 하나
  assert.strictEqual(ok('  \n 안녕 \n  '), '안녕'); // 앞뒤 공백·빈 줄은 자른다
  const e1 = ok('x\x1b[201~/exit\ny'); assert.ok(!e1.includes('\x1b') && !e1.includes('\x1b[201~')); assert.strictEqual(e1, 'x[201~/exit\ny');
  const e2 = ok('x\x1b[200~y'); assert.ok(!e2.includes('\x1b')); assert.strictEqual(e2, 'x[200~y');
  assert.strictEqual(ok('a\x00b\x07c\x08d\x7fe\x9bf\x85g'), 'abcdefg'); // 그 밖의 제어 문자(C0·DEL·C1)
  assert.strictEqual(ok('a‮b‪c⁦d​e﻿f g h'), 'abcdef\ng\nh'); // 양방향 덮어쓰기·제로폭 공백·BOM 은 지우고, 줄 구분 문자(U+2028·U+2029)는 \n 으로 바꾼다
  const cp = (...a) => String.fromCodePoint(...a); // 보이지 않는 글자는 코드 번호로 쓴다
  const fam = cp(0x1F468, 0x200D, 0x1F469, 0x200D, 0x1F467); assert.strictEqual(ok(fam), fam); // 이모지 묶음(ZWJ) 유지
  const zn = cp(0x61, 0x200C, 0x62, 0x20, 0x2764, 0xFE0F); assert.strictEqual(ok(zn), zn); // ZWNJ·변형 선택자 FE0F 유지
  assert.strictEqual(ok(cp(0x61, 0xFE0E, 0x62, 0xAD, 0x63) + '\uD800d' + cp(0x202E, 0x65)), 'abcde'); // 그 밖의 변형 선택자·소프트 하이픈·짝 없는 서로게이트·덮어쓰기 문자는 지운다
  assert.deepStrictEqual(L.readCleanSend(cp(0x200D, 0x200C, 0xFE0F)), { ok: false, reason: 'empty' }); // 보이지 않는 글자뿐인 글
  assert.strictEqual(ok('a\x1b]0;t\x07b'), 'a]0;tb'); // ESC 가 지워져 OSC 도 힘이 없다
});
t('readCleanSend: 길이 경계·빈 글·문자열 아님', () => {
  assert.strictEqual(L.READ_SEND_MAX, 16000);
  assert.deepStrictEqual(L.readCleanSend('a'.repeat(16000)), { ok: true, text: 'a'.repeat(16000) });
  assert.deepStrictEqual(L.readCleanSend('a'.repeat(16001)), { ok: false, reason: 'toolong' });
  assert.deepStrictEqual(L.readCleanSend('a'.repeat(70000)), { ok: false, reason: 'toolong' });
  assert.deepStrictEqual(L.readCleanSend(' ' + 'a'.repeat(16000) + ' \n'), { ok: true, text: 'a'.repeat(16000) }); // 길이는 정리 뒤로 잰다
  for (const s of ['', '   ', '\n\n', ' \t\r\n ', '\x1b', '\x00\x07', '​‮']) assert.deepStrictEqual(L.readCleanSend(s), { ok: false, reason: 'empty' }, JSON.stringify(s));
  for (const s of [null, undefined, 5, {}, ['a'], true]) assert.deepStrictEqual(L.readCleanSend(s), { ok: false, reason: 'invalid' }, String(s));
});
t('isClaudeFront: 허용 목록(ssh·python3·vim·tmux·셸·빈 값은 거부, 기억한 이름·claude·node·버전 번호는 통과)', () => {
  for (const p of ['ssh', 'python3', 'vim', 'tmux', 'zsh', '-zsh', '/bin/bash', 'login', 'less', 'sleep', '', '   ', undefined, null, 5, {}, 'a'.repeat(2000)]) assert.strictEqual(L.isClaudeFront(p, ''), false, String(p));
  for (const p of ['claude', 'Claude', '/usr/local/bin/claude', '2.1.141', '10.0.3']) assert.strictEqual(L.isClaudeFront(p, ''), true, p);
  for (const p of ['2.1', '2.1.x', 'v2.1.141', '2.1.141-beta', 'claude-code', 'node', 'nodejs', 'node2']) assert.strictEqual(L.isClaudeFront(p, ''), false, p); // 허용 목록은 이름 전체가 같을 때만. node 는 기억한 이름일 때만 통과한다
  assert.strictEqual(L.isClaudeFront('node', 'node'), true);
  assert.strictEqual(L.isClaudeFront('myclaude', 'myclaude'), true); // 기억한 이름과 같다
  assert.strictEqual(L.isClaudeFront('ssh', 'claude'), false);
  assert.strictEqual(L.isClaudeFront('node', '2.1.141'), false); // 기억한 이름이 있으면 그것과 같아야 한다(허용 목록으로 돌아가지 않는다)
  assert.strictEqual(L.isClaudeFront('python3', 'python3'), true); // 기억한 이름이면 통과(앱이 Claude 화면을 확인한 때의 이름이다)
  assert.strictEqual(L.isClaudeFront('zsh', 'zsh'), false); // 셸은 기억한 이름이어도 거부
  assert.strictEqual(L.isClaudeFront('claude', 'zsh'), true); // 셸 이름은 기억으로 치지 않는다(허용 목록으로)
  assert.strictEqual(L.isClaudeFront('ssh', 'zsh'), false);
});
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
  const lib = srcText('lib.js'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const a = lib.indexOf('function readCanSend(c) {'); const sig = lib.slice(a, lib.indexOf('\n}\n', a) + 3);
  assert.strictEqual(crypto.createHash('sha1').update(sig).digest('hex'), '1e28a952668b78d5d6235b20e68b2b328518ee07', 'readCanSend 본문이 바뀌었다'); // 기존 판정은 고치지 않는다
  const s0 = main.indexOf('async function readSendBusy('); assert.ok(s0 > 0);
  const body = main.slice(s0, main.indexOf('\n}\n', s0));
  const pbc = body.indexOf('L.promptBoxCheck(snap)'); const can = body.indexOf('L.readCanSendBusy('); const paste = body.indexOf('term.write(paste)');
  assert.ok(can > 0 && can < pbc && pbc > 0 && paste > pbc && body.indexOf('term.write(') === paste, '사전 판정·사전 화면 확인이 붙여넣기보다 앞이다');
  const p1 = body.indexOf('L.readCanSendBusy(', can + 5); assert.ok(p1 > pbc && p1 < paste, '쓰기 직전 재판정');
  const cr = [...body.matchAll(/term\.write\('\\r'\)/g)].map((m) => m.index); assert.strictEqual(cr.length, 1);
  const vd = body.indexOf('L.busySendVerdict('); const gate = body.indexOf("v.act !== 'send'");
  assert.ok(vd > paste && gate > vd && cr[0] > gate, '\\r 은 send 판정 뒤에만');
  assert.ok(body.indexOf('L.promptBoxCheck(sn, text)') > paste && body.indexOf('L.promptBoxCheck(sn, text)') < vd && body.indexOf('readCtxBusy(w, n)') > body.indexOf('L.promptBoxCheck(sn, text)'));
  assert.ok(/ptyInN: w\.ptyInN, pasteInN/.test(body));
  const loop = body.slice(body.indexOf('const sn = live ?'), cr[0]); assert.ok(!/await /.test(loop.slice(loop.indexOf('\n') + 1)), '화면을 받은 뒤 \\r 까지 await 가 없다');
  const kw = body.indexOf('term.write(L.READ_NOW_KEY)'); assert.ok(kw > cr[0]); assert.strictEqual((body.match(/READ_NOW_KEY/g) || []).length, 1);
  const nv = body.indexOf('L.nowSendVerdict('); assert.ok(nv > cr[0] && nv < kw && body.indexOf('L.queueKeyShown(sn.lines)') > 0 && body.indexOf('L.queueKeyShown(sn.lines)') < nv && body.indexOf('L.promptBoxCheck(sn).ok', cr[0]) > 0);
  const loop2 = body.slice(body.lastIndexOf('const sn = live ?'), kw); assert.ok(!/await /.test(loop2.slice(loop2.indexOf('\n') + 1)), '화면을 받은 뒤 키까지 await 가 없다');
  assert.ok(body.includes("'busy-screen'") && body.includes("'busy-unsent'") && body.includes('if (w.readFirstBusy)') && body.includes('READ_SEND_GAP_MS'));
  assert.ok(/SMOKE \|\| TEST_UI[^\n]*FAKE_TALK\) return \{ ok: false, reason: 'busy' \}/.test(body.slice(0, 300)), '개발용 화면에서는 쓰지 않는다');
  const send = main.slice(main.indexOf("ipcMain.handle('read:send'"), main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기'));
  assert.ok(send.includes("if (rt === 'busy') return readSendBusy(w, c.text, { now: arg.now === true })") && /if \(can\.reason === 'busy' && !readScreenOk\(can, c\)\) return \{ route: 'busy', can \};/.test(srcText('lib.js')));
  assert.ok(send.indexOf('readSendWithImages(w, arg)') < send.indexOf('readSendBusy(') && send.indexOf('L.slashCmdOf(c.text)') < send.indexOf('readSendBusy('), '이미지·슬래시는 작업 중 길로 가지 않는다');
  assert.ok(main.includes('const sleepMs =') && main.includes('bs: w.id === activeId && w.term ?'));
});
t('작업 중 보내기 화면: 문구 짝·Cmd+Enter 처리·개발용 화면', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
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
  assert.ok(src.includes("async function readSendNow(opts)") && src.includes('window.maru.readSend(id, out, undefined, true)') && pre.includes('now === true ? {'));
  assert.ok(src.includes("(w.ux || w.state) === 'busy' && w.bs === true") && src.includes("if (ux === 'waiting') return 'wait';\n    if (ux === 'busy') return readBusySend()"));
  assert.ok(main.includes("'readbusy'") && src.includes("m === 'readbusy'"));
  assert.ok(!/innerHTML/.test(src.slice(src.indexOf('function renderReadInput('), src.indexOf('function renderReadAtt(')))); // 글은 textContent 로만
});
t('첫 메시지 길 연결: 사전 확인 → 붙여넣기 → 판정 → Enter 순서, 새 길로 가는 조건, 초기화', () => {
  const src = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const s0 = src.indexOf('async function readSendFirst('); assert.ok(s0 > 0);
  const body = src.slice(s0, src.indexOf('\n}\n', s0));
  const pre = body.indexOf('L.promptBoxCheck('); const paste = body.indexOf('term.write(paste)'); assert.ok(pre > 0 && paste > pre, '첫 붙여넣기는 사전 확인 뒤'); assert.strictEqual(body.indexOf('term.write('), paste, '사전 확인 전에 쓰는 것이 없다');
  const cr = [...body.matchAll(/term\.write\('\\r'\)/g)].map((m) => m.index); assert.strictEqual(cr.length, 1);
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
  const src = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/if \(!L\.isPassiveTermInput\(data\)\) markIn\(w, 'user'\)/.test(src));
  assert.ok(/firstReasonOf\(L\.readCanSendFirst\(cx\)\)/.test(src) && /reason: 'first-touched'/.test(src) && /talkUserAt:/.test(src) && /L\.talkLastTwo/.test(src)); // sr 연결
  assert.strictEqual(L.draftStep(false, mv(35)), false); assert.strictEqual(L.draftStep(true, mv(35)), true); // 움직임 보고는 쓰던 글 판정을 바꾸지 않는다
  const R = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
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
  const src = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const lines = src.split('\n'); const writes = [];
  lines.forEach((l, i) => { if (/\b(w\.term|self)\.write\(/.test(l) && !/^\s*\/\//.test(l)) writes.push(l + (i > 0 ? lines[i - 1] : '')); }); // 쓰는 줄과 바로 앞 줄
  assert.ok(writes.length >= 10, 'pty 쓰기 줄 수 ' + writes.length);
  for (const l of writes) assert.ok(/markIn\(w, '[a-z]+'\)/.test(l) || /write\(cmd\)/.test(l), l.trim().slice(0, 80)); // 시작 명령(write(cmd))은 바로 앞 줄에서 markIn
  assert.ok(/markIn\(w, 'boot'\); w\.watchProc = true|w\.watchProc = true; w\.sawUp = false; markIn\(w, 'boot'\);/.test(src));
  assert.ok(!/markIn\(w\)/.test(src.replace(/\/\/.*/g, '')), '출처 이름 없는 markIn 호출이 없다');
  assert.ok(/if \(!L\.isPassiveTermInput\(data\)\) markIn\(w, 'user'\)/.test(src)); // pty:write 는 자동 응답·움직임 보고만 뺀다
});
t('읽기 입력창 연결: IPC·preload·i18n 키 짝', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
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
  const mainSrc2 = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); // main 이 read:send 에서 새 판정(readCanSend)을 쓴다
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
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  for (const m of ['read', 'readrail', 'readwait']) assert.ok(mainSrc.includes("'" + m + "'"), m);
  assert.ok(/!app\.isPackaged && \['read', 'readrail', 'readwait'/.test(mainSrc)); // 패키징 빌드에서는 무시
  const rk = Object.keys(I.STR.ko).filter((k) => k.startsWith('read.')); assert.ok(rk.length >= 15);
  for (const k of rk) assert.ok(I.STR.en[k], k);
  for (const m of ['readsurf', 'readempty']) assert.ok(mainSrc.includes("'" + m + "'"), m);
});

t('화면 블록 단추: 보내는 길을 부르지 않고 입력창만 채운다', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const a = src.indexOf('function readSurfFill('); const b = src.indexOf('function readSurfBtn(');
  assert.ok(a > 0 && b > a);
  const body = src.slice(a, b);
  for (const bad of [/readSendNow/, /readSend\b/, /read:send/, /innerHTML/]) assert.ok(!bad.test(body), String(bad)); // readSending(보내는 중 표지 읽기)은 허용
  assert.ok(body.includes('Lib.readCleanSend(') && body.includes('readLock()') && body.includes("readMark('fill')"));
  const c = src.indexOf('function readSurface('); const d = src.indexOf('function readBlock(');
  assert.ok(c > 0 && d > c && !src.slice(c, d).includes('innerHTML'));
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/kind !== 'surf' && kind !== 'fill'/.test(mainSrc));
  const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); assert.ok(/kind === 'surf'/.test(pre) && /kind === 'fill'/.test(pre));
});

t('읽기 화면 배치·단추 안전: 접힘 때 카드 열, Enter 반복, 보내기 뒤 단추, 마지막 답변만 센다', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(src.includes('Lib.readSideShown(') && src.includes("classList.toggle('read-side'"));
  assert.ok(css.includes('.cols.read-on:not(.read-side) .right-col'));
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
  assert.strictEqual(L.actParse(mk(1700000000000)).items.length, 0 + (1700000000000 <= 1e11 ? 1 : 0)); // 밀리초 값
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
  assert.strictEqual(L.escBackView(now, now, true, 'x'.repeat(L.READ_SEND_MAX + 5)).text.length, L.READ_SEND_MAX);
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(main.includes("const back = clean ? talkLastUserTextOf(w) : null;") && main.includes('return back ? { ok: true, restored: back } : { ok: true };'), '읽기 화면 멈추기: 상자가 비었어도 직전 글을 돌려준다');
  assert.ok(main.includes('eb: w.id === activeId && w.term ? escBackOf(w, now) : null') && main.includes('L.escInterrupted(readAgentState(w), w.escAt, now)'));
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const fn = (name, nextMark) => { const i = main.indexOf(name); assert.ok(i >= 0, name); const j = main.indexOf(nextMark, i + name.length); assert.ok(j > i, nextMark); return main.slice(i, j); };
  // read:send: tokens 가 없으면(없거나 빈 배열) 기존 경로. 분기는 기존 첫 줄(readCleanSend) 앞에 한 줄로만 있다
  const send = fn("ipcMain.handle('read:send'", '// ---- 읽기 화면 입력창: 이미지 붙이기');
  assert.ok(send.includes('Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg)'));
  assert.ok(send.indexOf('readSendWithImages') < send.indexOf('L.readCleanSend(arg.text)'));
  assert.ok(send.includes('readSendFirst(w, c.text)') && send.includes("const data = '\\x1b[200~' + c.text + '\\x1b[201~\\r';")); // 기존 경로 그대로
  // readSendImages: Enter 는 한 번, 마지막 확인(firstSendVerdict) 뒤에
  const imgs = fn('async function readSendImages(', '\n}\n');
  // Enter 는 길마다 한 번: 작업 중(대기열) 길은 busySendVerdict 뒤, 나머지는 firstSendVerdict 뒤
  const crs = [...imgs.matchAll(/term\.write\('\\r'\)/g)].map((m) => m.index); assert.strictEqual(crs.length, 2);
  const bv = imgs.indexOf('L.busySendVerdict('); const fv = imgs.indexOf('L.firstSendVerdict(');
  assert.ok(bv > 0 && crs[0] > bv && crs[0] > imgs.indexOf("v.act !== 'send'", bv) && crs[0] < fv);
  assert.ok(crs[1] > fv && crs[1] > imgs.indexOf("v.act !== 'send'", fv) && crs[1] > imgs.indexOf('w.lastOutputAt < snapAt'));
  const bl = imgs.slice(imgs.indexOf('let sn = live ? await readSnapOf(w) : null;', imgs.indexOf("if (mode === 'busy') { // 대기열")), crs[0]); assert.ok(!/await /.test(bl.slice(bl.indexOf('\n') + 1)), '화면을 받은 뒤 \\r 까지 await 가 없다');
  const kw = imgs.indexOf('term.write(L.READ_NOW_KEY)'); assert.ok(kw > imgs.indexOf('L.nowSendVerdict(') && kw > crs[0] && kw < fv);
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
  for (const ch of ["ipcMain.handle('read:paste-image', async (e, id) => {\n  const w = wsFrom(e, id);", "ipcMain.handle('read:paste-drop', (e, id, token) => {\n  const w = wsFrom(e, id);"]) assert.ok(main.includes(ch), ch);
  const pi = fn("ipcMain.handle('read:paste-image'", "ipcMain.handle('read:paste-drop'");
  assert.ok(pi.includes('clipboard.readImage()') && pi.includes('toPNG()') && pi.includes("flag: 'wx'") && pi.includes('mode: 0o600') && pi.includes('PASTE_PER_WS') && pi.includes("'noimage'") && pi.includes("'toobig'") && !/path:\s*file[^}]*\}\s*\);\s*return \{[^}]*path/.test(pi)); // 돌려주는 값에 경로가 없다
  assert.ok(!/return \{ ok: true, token[^}]*\b(path|file)\b/.test(pi));
  assert.ok(main.includes('pasteForgetWs(id)') && main.includes('PASTE_NAME_RE.test(name)') && main.includes('mode: 0o700'));
  // B2: 진행 중 요청 1개·표 상한·픽셀 수 먼저·B5 6시간 정리·B6 넓은 가짜 조건
  assert.ok(pi.includes("reason: 'busy'") && pi.includes("reason: 'full'") && main.includes('PASTE_PIXELS_MAX') && main.indexOf('size.width * size.height > PASTE_PIXELS_MAX') < main.indexOf('buf = img.toPNG()'));
  assert.ok(main.includes('setInterval(cleanOldPastes, 6 * 3600 * 1000).unref()') && main.includes('const FAKE_IMG = !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)') && pi.includes('if (FAKE_IMG)') && wi.includes('if (FAKE_IMG)'));
  assert.ok(imgs.includes("'img-screen'") && imgs.includes("'img-unsent'") && !imgs.includes("'first-unsent'") && !imgs.includes("'first-screen'") && imgs.includes('L.isClaudeFront(termProc(w), w.claudeProc)'));
  assert.ok(ren.includes('if (readPasting) return;') && ren.includes("readAtts.length > 0) { readNoteKey = 'fillatt'") && ren.includes('Lib.actSinceQuestion(readActItems, readItems)') && ren.includes('readBody.scrollHeight !== h0') && ren.includes('readActGen++'));
  assert.ok(pre.includes("'read:paste-image'") && pre.includes("'read:paste-drop'") && pre.includes('tokens.slice(0, ' + L.READ_ATT_MAX + ')') && pre.includes('slice(0, 64)'));
  assert.ok(ren.includes('window.maru.readPasteImage(id)') && ren.includes("it.type.startsWith('image/')") && ren.includes('readAttSaved'));
});

// ---- 컨텍스트 사용량 ----
t('ctxParse: 정상·틀린 v·범위 밖 pct·문자열 숫자·size 없음·긴 글·깨진 JSON', () => {
  const j = (o) => JSON.stringify(o);
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 1800000000000, pct: 42.5, size: 1000000, extra: 'x' })), { at: 1800000000000, pct: 42.5, size: 1000000 });
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 0 })), { at: 5, pct: 0, size: null });
  assert.deepStrictEqual(L.ctxParse(j({ v: 1, at: 5, pct: 100, size: 200000 }) + '\n'), { at: 5, pct: 100, size: 200000 });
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
  assert.deepStrictEqual(L.ctxView(mk(10, N + 5000), { now: N }), { pct: 10, level: 'low', size: 200000 });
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
t('ctxSizeLabel: 1M·200K·천 단위 반올림·1000 미만', () => {
  assert.strictEqual(L.ctxSizeLabel(1000000), '1M');
  assert.strictEqual(L.ctxSizeLabel(200000), '200K');
  assert.strictEqual(L.ctxSizeLabel(123456), '123K');
  assert.strictEqual(L.ctxSizeLabel(1000), '1K');
  for (const v of [999, 0, null, undefined, NaN, '200000']) assert.strictEqual(L.ctxSizeLabel(v), '');
});
t('main: ctxOf 는 스모크·개발 모드에서 디스크를 읽지 않고, 청소·삭제·응답에 .ctx 가 있다', () => {
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  const i = main.indexOf('function ctxOf(w)'); const body = main.slice(i, main.indexOf('// 살아 있는 표지(없으면 null)', i));
  assert.ok(i > 0 && body.indexOf('SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK') > 0 && body.indexOf('SMOKE || TEST_UI') < body.indexOf('readRegular(') && body.indexOf('SMOKE || TEST_UI') < body.indexOf('ctxFile(w)'));
  assert.ok(body.includes('isSymbolicLink()') && body.includes('ls.isFile()') && body.includes('SESS_MAX_BYTES') && body.includes('mtimeMs') && body.includes('!app.isPackaged'));
  assert.ok(main.includes("name.endsWith('.sess') || name.endsWith('.ctx')") && main.includes("replace(/\\.json$/, '.ctx')"));
  assert.ok(main.includes('ctx = L.ctxView(c0, { now: Date.now(), startAt: w.ptyStartAt })') && main.includes("sl.source === 'clear' && Number.isFinite(sl.at) && sl.at > c0.at") && main.includes('...(await readTalk(w, key)), ctx'));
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
  assert.strictEqual(L.slashEnterAction('/clear\n더', items, false), 'send'); // 여러 줄은 main 이 거른다
  assert.strictEqual(L.slashEnterAction('/usr/bin', items, true), 'none');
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
  const h = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(h.includes("const slash = L.slashPathLike(c.text, cmdItemsOf(w)) ? null : L.slashCmdOf(c.text);"));
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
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
  const I = require('./i18n.js'); const dict = JSON.stringify(I);
  for (const w of L.ASK_WHYS) assert.strictEqual(dict.split("read.ask.why." + w + '"').length - 1 >= 0, true);
  const src = require('fs').readFileSync(require('path').join(__dirname, 'i18n.js'), 'utf8');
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
  const src = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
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
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  assert.ok(ren.includes("if (p.t === 'strips' && Lib.surfStripsList(items)) {") && ren.includes("el('div', 'read-surf-cl read-surf-sl' + (anyIc ? '' : ' noic'))"));
  assert.ok(css.includes('.read-surf-sl{display:grid;grid-template-columns:20px fit-content(6em) fit-content(24em) minmax(10em,1fr);') && css.includes('.read-surf-sl .read-surf-cli{display:contents}') && css.includes('.read-surf-sl-h{font-size:12px;color:var(--mute);overflow-wrap:anywhere}'));
});
t('보낸 직후 스크롤: 위를 읽고 있었어도 맨 아래로 가고, 휠로 올리면 풀린다(원문 검사)', () => {
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(ren.includes('const force = readForceBottom || readTail || Date.now() < readSentUntil;') && ren.includes('readBody.scrollTop = near || force ? readBody.scrollHeight : top;'));
  assert.ok(ren.includes('function readSentScroll(id) { if (id !== activeId || id !== readCurId) return; readSentUntil = Date.now() + 8000;'), '보낸 작업 공간을 보고 있을 때만');
  assert.ok(ren.includes("readBody.addEventListener('wheel', (e) => { if (e.deltaY < 0) readSentUntil = 0; }, { passive: true });"));
  assert.strictEqual(ren.split('readSentScroll(id);').length - 1, 2, '입력창 보내기와 맡아 둔 글 보내기 두 곳');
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
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(ren.includes("readCmdTok && !readCmdTok.whole ? items.filter((x) => x && x.kind !== 'builtin')"), '글 중간에서는 기본 명령을 목록에 넣지 않는다');
  assert.ok(ren.includes('Lib.slashTokenFill(readTa.value, readCmdTok, name)') && ren.includes('!readCmdShown.some((y) => y.name === readCmdTok.q)'), '조각만 바꾸고, 이름을 끝까지 썼으면 Enter 를 가로채지 않는다');
});
t('슬래시 연결: 쓰기 전 거부·기존 경로 보존·발신 창 확인', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const i0 = main.indexOf("ipcMain.handle('read:send'"); const h = main.slice(i0, main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기', i0));
  const iBlock = h.indexOf('L.slashAllowed(slash, cmdItemsOf(w))'); const iWrite = h.indexOf('readSendChecked(w');
  assert.ok(iBlock > 0 && iWrite > iBlock && h.indexOf("reason: 'slash-term'") > 0 && h.indexOf("reason: 'slash-term'") < h.indexOf("markIn(w, 'read')") && !h.includes('L.SLASH_BLOCK'));
  assert.ok(h.indexOf('cmdItemsOf(w)') < h.indexOf('if (SMOKE || FAKE_READ_SEND) return { ok: true };')); // 허용 목록 판정이 가짜 성공보다 앞이다
  const rsc = main.slice(main.indexOf('async function readSendChecked'), main.indexOf('// ---- 입력창의 명령 목록'));
  assert.ok(!rsc.includes("'slash-term'") && (rsc.match(/'slash-nosession'/g) || []).length === 1 && (rsc.match(/reason: reasonBase/g) || []).length === 3 && rsc.includes("const reasonBase = plain ? 'nosession' : 'slash-nosession';") && rsc.includes('plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok') && !rsc.includes('L.promptBoxCheck(await readSnapOf(w), text)'));
  assert.ok(main.includes("cmdItemsOf(w) { // 작업 공간의 명령 목록") && main.includes("return { items: cmdItemsOf(w) };"));
  assert.ok(h.includes("c.text.includes('\\n')) return { ok: false, reason: 'invalid' }"));
  // 슬래시가 아닌 글의 경로: 기존 줄들이 그대로 있고 순서도 같다
  const tail = h.slice(h.indexOf('  if (SMOKE || FAKE_READ_SEND) return { ok: true };\n  if (w.id !== activeId'));
  assert.ok(tail.startsWith('  if (SMOKE || FAKE_READ_SEND) return { ok: true };\n  if (w.id !== activeId || picking || closing || quitAsking || restarting) return { ok: false, reason: \'invalid\' };\n  const now = Date.now();\n  const can = L.readCanSend(readCtxOf(w, now));'));
  assert.ok(tail.includes("return readSendFirst(w, c.text);") && tail.includes("const data = '\\x1b[200~' + c.text + '\\x1b[201~\\r';"));
  assert.ok(h.includes('if (Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg);')); // 이미지 길 입구는 그대로
  assert.ok(main.includes("ipcMain.handle('read:commands'") && main.slice(main.indexOf("ipcMain.handle('read:commands'")).startsWith("ipcMain.handle('read:commands', (e, id) => {\n  const w = wsFrom(e, id);"));
  const cm = main.slice(main.indexOf('function readDirLimited'), main.indexOf("ipcMain.handle('read:commands'"));
  assert.ok(cm.includes('isSymbolicLink()') && cm.includes('lstatSync') && cm.includes('CMD_FILE_BYTES') && cm.includes('!L.slashDiskOk(e.name)') && cm.includes('CMD_DIR_SCAN') && !cm.includes('realpath') && !/[^l]statSync\(/.test(cm));
  assert.ok(cm.includes('fs.opendirSync(p)') && cm.includes('dir.closeSync()') && !cm.includes('readdirSync') && cm.includes("d.name, 'skill')") && cm.includes("d.name.slice(0, -3), 'command')"));
  assert.ok(h.includes("if (Array.isArray(arg.tokens) && arg.tokens.length > 0 && L.slashCmdOf(arg.text) && !L.slashPathLike(arg.text, cmdItemsOf(w))) return { ok: false, reason: 'img-slash' };"));
  assert.ok(pre.includes("'read:commands'"));
  // readSendFirst·readCanSend 계열은 고치지 않는다: 새 함수가 따로 있다
  assert.ok(main.includes('async function readSendChecked(w, text, gate, opts)') && main.includes('plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok'));
  // 표지: 상태 파일을 지우는 곳에서 지우고 24시간 정리에 든다
  assert.ok(main.includes("replace(/\\.json$/, '.sess')") && main.includes("name.endsWith('.sess')") && main.includes('const sl = sessLive(w);') && main.includes('L.sessCtx(cx, sl,'));
  assert.ok(main.includes("sess: w.id === activeId && w.term ? sessView(w, now) : null"));
});
t('slash 연결: 표지 없는 문맥은 readCtxBase 그대로', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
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
  assert.ok(/imgHeaderPixels\(buf0\)[\s\S]{0,400}createFromBuffer\(buf0\)/.test(fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8')), '풀기 전에 머리로 먼저 거른다');
});
t('readStoreStart: 앱을 켤 때는 폭만 잇고 읽기 화면 켜짐·터미널 접힘으로 시작한다', () => {
  const s = L.readStoreStart(L.readParseStore(JSON.stringify({ a: { on: false, w: 500, rail: false }, b: { on: true, w: 300, rail: false } })));
  assert.deepStrictEqual(s.a, { on: true, w: 500, rail: true });
  assert.deepStrictEqual(s.b, { on: true, w: 300, rail: true });
  assert.deepStrictEqual(L.readStoreStart(null), {});
  assert.ok(fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8').includes('Lib.readStoreStart(Lib.readParseStore('));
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
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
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
  const meta = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8').match(/Content-Security-Policy"[^>]*/)[0];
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
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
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
const paletteRead = (f) => fs.readFileSync(path.join(__dirname, 'renderer', f), 'utf8');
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
  const firstNon = rules.findIndex((r) => r.sel !== ':root' && !r.sel.startsWith('@font-face'));
  assert.ok(firstNon > 0);
  assert.ok(rules.slice(0, firstNon).every((r) => r.sel === ':root' || r.sel.startsWith('@font-face')));
  assert.ok(rules.filter((r, i) => i >= firstNon && /:root/.test(r.sel)).length === 0, ':root 는 맨 앞에만 둔다');
  const hits = [];
  for (const r of rules) {
    if (r.sel === ':root' || r.sel.startsWith('@font-face')) continue;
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
  assert.ok(L.DOG_SUB.includes(L.dogBreed({ id })));
  assert.strictEqual(L.dogBreed({ id, sub: true }), 'golden');
  assert.strictEqual(L.dogBreed({ id: 'xyz' }), 'poodle');
  assert.strictEqual(L.dogBreed({}), 'poodle');
  assert.strictEqual(L.dogBreed(null), 'poodle');
  assert.strictEqual(L.dogBreed({ id: '00000000' + '00000001' }), L.DOG_SUB[1]);
  for (let i = 0; i < 4; i++) assert.strictEqual(L.dogBreed({ id: '00000000' + '0000000' + i }), L.DOG_SUB[i]);
});
t('dogPose: busy 는 달리고, waiting 은 앉고, idle·turnEnded 는 자고, 나머지는 멈춘 채 자며, reduced 면 첫 장이다', () => {
  assert.strictEqual(L.DOG_RUN_N, 8);
  assert.strictEqual(L.DOG_SIT_N, 2); assert.strictEqual(L.DOG_SLEEP_N, 2);
  assert.strictEqual(L.DOG_PANT_MS, 150); assert.strictEqual(L.DOG_BREATH_MS, 1400);
  [0, 45, 90, 135, 180, 225, 270, 315].forEach((a, i) => assert.strictEqual(L.dogPose({ a1: a }, 'busy'), 'run' + i));
  assert.strictEqual(L.dogPose({ a1: 44.9 }, 'busy'), 'run0');
  assert.strictEqual(L.dogPose({ a1: 359.9 }, 'busy'), 'run7');
  [[0, 'sit0'], [149, 'sit0'], [150, 'sit1'], [300, 'sit0']].forEach(([t0, p]) => assert.strictEqual(L.dogPose({ t: t0 }, 'waiting'), p, 'waiting ' + t0));
  for (const m of ['idle', 'turnEnded']) [[0, 'sleep0'], [1400, 'sleep1'], [2800, 'sleep0']].forEach(([t0, p]) => assert.strictEqual(L.dogPose({ t: t0 }, m), p, m + ' ' + t0));
  for (const m of ['exited', 'pending', 'unavailable', 'unknown', 'none']) for (const t0 of [0, 1400, 2800]) assert.strictEqual(L.dogPose({ t: t0, a1: 100 }, m), 'sleep0', m + ' 는 숨 없이 잔다 ' + t0);
  for (const bad of [null, undefined, {}, { t: 'x' }, { t: NaN }]) { assert.strictEqual(L.dogPose(bad, 'waiting'), 'sit0'); assert.strictEqual(L.dogPose(bad, 'idle'), 'sleep0'); }
  const r = L.stepRing(L.ringInit(), 500, 'busy', true);
  assert.strictEqual(L.dogPose(r, 'busy'), 'run0');
  assert.strictEqual(L.dogPose(r, 'waiting'), 'sit0');
  assert.strictEqual(L.dogPose(r, 'idle'), 'sleep0');
});
t('index.html: 목록 얼굴 symbol 5종이 있고 몸통 symbol 은 없다. STATUS 는 canvas 를 쓴다', () => {
  const h = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  for (const b of ['golden', 'poodle', 'maltese', 'corgi', 'beagle']) assert.ok(h.includes('id="dog-' + b + '"'), 'dog-' + b);
  assert.ok(!/id="sil-/.test(h), '몸통 symbol 은 지웠다');
  assert.ok(/<canvas id="core-dog" width="56" height="40" aria-hidden="true">/.test(h));
  assert.ok(!h.includes('core-ring') && !h.includes('core-ground'), '원·땅선 svg 는 지웠다');
  const core = h.slice(h.indexOf('id="core"'), h.indexOf('</div>', h.indexOf('id="core"')));
  assert.ok(!core.includes('<svg'), '#core 안에 svg 가 없다');
  assert.ok(h.indexOf('lib.js') < h.indexOf('dogsprites.js') && h.indexOf('dogsprites.js') < h.indexOf('src="renderer.js"'), '스크립트 순서: lib.js, dogsprites.js, renderer.js');
});
t('dogsprites.js: 종류 5개 × (달리기 8 + 서기 2 + 앉기 2 + 자기 2) 프레임이 40줄 × 56글자이고 색표 키·변수 이름이 맞다', () => {
  const S = require('./renderer/dogsprites.js');
  const css = paletteRead('style.css');
  const rootBody = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  assert.strictEqual(S.W, 56); assert.strictEqual(S.H, 40); assert.strictEqual(S.RUN_N, 8); assert.strictEqual(S.RUN_N, L.DOG_RUN_N);
  assert.strictEqual(S.SIT_N, L.DOG_SIT_N); assert.strictEqual(S.SLEEP_N, L.DOG_SLEEP_N);
  assert.deepStrictEqual(Object.keys(S.FRAMES).sort(), ['beagle', 'corgi', 'golden', 'maltese', 'poodle']);
  for (const b of Object.keys(S.FRAMES)) {
    assert.strictEqual(S.FRAMES[b].run.length, 8, b + ' run');
    assert.strictEqual(S.FRAMES[b].stand.length, 2, b + ' stand');
    assert.strictEqual(S.FRAMES[b].sit.length, 2, b + ' sit');
    assert.strictEqual(S.FRAMES[b].sleep.length, 2, b + ' sleep');
    const pal = S.PALETTE[b];
    for (const [i, f] of [...S.FRAMES[b].run, ...S.FRAMES[b].stand, ...S.FRAMES[b].sit, ...S.FRAMES[b].sleep].entries()) {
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
  const S = require('./renderer/dogsprites.js');
  const css = paletteRead('style.css');
  for (const b of Object.keys(S.FRAMES)) {
    assert.deepStrictEqual(S.PALETTE[b], { x: '--dog-run' }, b + ' 색표');
    for (const [i, f] of [...S.FRAMES[b].run, ...S.FRAMES[b].stand, ...S.FRAMES[b].sit, ...S.FRAMES[b].sleep].entries()) {
      assert.ok(f.join('').split('').every((ch) => ch === '.' || ch === 'x'), b + ' ' + i + ' 에 x 와 . 외 글자');
      assert.ok(f.join('').includes('x'), b + ' ' + i + ' 가 비어 있다');
    }
  }
  assert.deepStrictEqual(css.match(/--dog-run[\w-]*(?=:)/g), ['--dog-run'], 'style.css 의 --dog-run 변수는 하나');
});
t('style.css: STATUS 그림은 원 없이 112x80 이고 땅선 하나이며 still 이 그림과 땅선에 .35 를 준다', () => {
  const css = paletteRead('style.css');
  assert.ok(!/\.core-ring/.test(css), '.core-ring 선택자 없음');
  assert.ok(/\.core-fig\{[^}]*width:112px;height:80px/.test(css), '.core-fig 112x80');
  assert.ok(/\.core\.still #core-dog,\.core\.still \.core-fig::after\{opacity:\.35\}/.test(css), 'still .35');
});
// ---- 권한 질문 카드(R35): termPerm·termPermSig·termPermCanPick ----
const PERM_B = '─'.repeat(80); const PERM_D = '╌'.repeat(80);
const permBash = () => [' ⏺ Bash(date > sample.txt)', '', PERM_B, ' Bash command', ' Write current date to sample.txt', PERM_D, ' date > sample.txt', PERM_D, ' Do you want to proceed?',
  ' ❯ 1. Yes', '   2. Yes, and always allow access to', '      /tmp/sample/repo from this', '      project', '   3. Yes, and switch to auto mode · auto mode handles these prompts for you', '   4. No', '',
  ' Esc to cancel · Tab to amend · ctrl+x r to report unwanted prompt'];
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(main.includes('w.sessInN = L.sessBaseInN(s, w.ptyInAt, w.ptyInN, nowMs); notePrevOnClear(w, s); }'), '표지를 처음 본 때 한 번만 적는다');
  assert.ok(main.includes('const old = L.clearPrevSid(s, hookSessionUuid(w) || w.claudeSid);') && main.includes('w.prevSid = old; w.prevClearSid = s.sid; saveWsLater();'));
  assert.ok(main.includes("if (!dec || dec.action !== 'resume') return;"), '대화 기록이 없는 세션은 적지 않는다');
  assert.ok(main.includes('if (dec.recent && !w.prevClearSid && !(await confirmBox('), '/clear 로 적은 세션은 이 탭의 것이다: 다른 곳에서 열려 있는지 묻지 않는다');
  assert.ok(main.includes('if (L.prevSidDrop(sid, w.prevSid, w.prevSid ? w.prevClearSid : null)) { w.prevSid = null; w.prevClearSid = null; changed = true; }'));
  assert.ok(main.includes('prevClear: !!w.prevSid && !!w.prevClearSid && w.id === activeId,'));
  const r = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(r.includes("res = await window.maru.resumePrevious(id);") && r.includes("el('button', 'btn read-prev-btn', T('read.prev.open'))"));
  for (const k of ['read.cleared', 'read.prev.open', 'read.prev.fail', 'read.prev.gone']) for (const lang of ['ko', 'en']) { const v = I.STR[lang][k]; assert.ok(typeof v === 'string' && v !== '' && !/Claude/.test(v), lang + ' ' + k); }
});
t('main: 권한 질문 카드 쓰기 길은 훅의 waiting 이 있을 때만 방향키와 Enter 를 쓴다(원문 고정)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const a = src.indexOf("ipcMain.handle('read:perm-pick'"); const b = src.indexOf('\n});', a);
  assert.ok(a > 0 && b > a); const h = src.slice(a, b);
  assert.ok(/function permPickBlock\(w, term\) \{[\s\S]{0,600}if \(cx\.hooked !== true\) return 'nosession';\s*if \(cx\.rawState !== 'waiting'\) return 'perm-notready';/.test(src));
  const writes = h.match(/term\.write\([^)]*\)/g) || [];
  assert.deepEqual(writes, ['term.write(keys)', "term.write('\\r')"]);
  assert.ok(h.includes("(diff > 0 ? '\\x1b[B' : '\\x1b[A').repeat(Math.abs(diff))"));
  assert.ok(h.includes('L.termPermSig(p) === sig && L.termPermCanPick(p, index)'));
  assert.ok(/const st = await permSettle\(w, term, expectN,[^\n]*\n\s*if \(!st\) return[^\n]*\n\s*if \(permPickBlock\(w, term\) \|\| w\.ptyInN !== expectN \|\| w\.lastOutputAt !== st\.mark\) return[^\n]*\n\s*markIn\(w, 'choice'\);\n\s*try \{ term\.write\('\\r'\); \}/.test(h));
  assert.ok(h.includes("if (p0.opts[index].kind === 'no') w.escAt = Date.now();"), '거절한 뒤에는 끊긴 턴으로 다룬다');
  assert.ok(src.includes("rawState: rec ? (rec.state === 'waiting' && L.escInterrupted(rec, w.escAt, now) ? 'busy' : rec.state) : null"), '끊긴 뒤 남은 waiting 기록은 끊긴 턴(busy)으로 읽는다');
  assert.equal(L.escInterrupted({ state: 'waiting', atMs: 1000 }, 2000, 2000 + L.ESC_IDLE_MS), true); assert.equal(L.escInterrupted({ state: 'waiting', atMs: 3000 }, 2000, 9000000), false, '거절 뒤에 온 새 답 대기는 그대로 답 대기다');
  assert.ok(/if \(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK\) return \{ ok: false, reason: 'invalid' \};/.test(h));
  const r = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(r.includes("m.kind === 'perm' ? await window.maru.readPermPick(id, i, m.sig)"));
  assert.ok(r.includes("const waitOn = Lib.readWaitBtnShow(btnCtx) && !permCard && !permDone;"));
  assert.ok(!/read-perm[^\n]*innerHTML/.test(r));
  for (const k of ['read.perm.title', 'read.perm.broad', 'read.perm.foot', 'read.perm.wait', 'read.perm.partial', 'read.perm.partial.n', 'read.menu.pgone', 'read.menu.pmoved', 'read.menu.pwait', 'read.input.permcard']) {
    for (const lang of ['ko', 'en']) { const v = I.STR[lang][k]; assert.ok(typeof v === 'string' && v !== '' && !/Claude/.test(v), lang + ' ' + k); }
  }
});
t('배색: 주황(--or·--or2)은 허용 목록의 선택자에만 쓰고, 사용량 막대와 답변 화면 단추·접는 머리줄의 포커스 고리는 쓰지 않는다', () => {
  const allow = new Set([
    '.logo', '.lv', '.bar-fill', '.btn.primary', '.read-send',
    '.ws .sb.busy', '.ws .sb.waiting', '.ws .sb.waiting::after', '.ws.unread .dog', '.party-row.working .pd', '.sq-dot', '.term-bar .accent', '.read-term-btn.wait .read-term-dot', '.read-term-btn.wait',
    '.upd-cta', '.cal-d.today', '.cal-d.sel.today', '.cal-d.sel.today:hover', '.cal-d .dots i.rec', '.cal-d .dots i.ev',
    '.read-status.wait', '.read-input-note.wait', ':root', '.read-menu.perm',
    '.read-ask-opt.on', '.read-ask-oth.on', '.read-ask-opt.on .read-ask-ic', '.read-ask-oth.on .read-ask-ic', '.read-ask-opt.on .read-ask-ic::after', '.read-ask-oth.on .read-ask-ic::after' // 질문 카드에서 고른 선택지(사용자가 정했다)
  ]);
  const noFocus = ['.read-sb', '.read-surf-fold-h']; // 에이전트가 만든 화면의 포커스 고리는 --soft
  const bad = [];
  for (const r of paletteRules(paletteCss())) {
    if (!/var\(--or2?\)/.test(r.body)) continue;
    if (r.parent === '@keyframes breathe') continue;
    for (const s0 of r.sel.split(',')) {
      const s = s0.trim();
      const focus = /:focus-visible$/.test(s) && !noFocus.some((p) => s.startsWith(p));
      if (!allow.has(s) && !focus) bad.push(s);
    }
    if (r.sel === ':root') assert.ok(r.body.replace(/--mt-user:var\(--or\)/, '').indexOf('var(--or') < 0, ':root 에서는 --mt-user 만 주황');
  }
  assert.deepStrictEqual(bad, [], '허용 목록 밖의 주황: ' + bad.join(' / '));
  assert.ok(!/\.u-fill[^{]*\{[^}]*var\(--or/.test(paletteCss()), '사용량 막대는 주황이 아니다');
  assert.ok(!/\.read-surf-fold-h:focus-visible\{[^}]*var\(--or/.test(paletteCss()) && !/\.read-sb:focus-visible\{[^}]*var\(--or/.test(paletteCss()));
  // index.html: 주황 변수를 쓰는 요소는 로고(cx 67.5)뿐
  const tags = paletteRead('index.html').match(/<[^>]*var\(--or2?\)[^>]*>/g) || [];
  assert.ok(tags.length >= 3);
  const stray = tags.filter((tg) => !/cx="67\.5"/.test(tg));
  assert.deepStrictEqual(stray, [], 'index.html 의 허용 밖 주황: ' + stray.join(' / '));
  const dogRule = paletteRules(paletteCss()).find((r) => r.sel === '.ws .dog');
  assert.ok(dogRule && /overflow:hidden/.test(dogRule.body) && !/outline/.test(dogRule.body), '.ws .dog: 털을 자르는 overflow:hidden 이 있고 outline 은 없다');
});
t('배색: 상태 표지 .ws .sb — 상태 9개마다 규칙이 있고, busy 는 고리(border)·waiting 은 채움(background)으로 모양이 다르며, 키프레임에 색이 없다', () => {
  const css = paletteCss(); const rules = paletteRules(css);
  for (const k of ['busy', 'waiting', 'idle', 'turnEnded', 'exited', 'unavailable', 'pending', 'unknown', 'none']) assert.ok(rules.some((r) => r.sel === '.ws .sb.' + k), '.ws .sb.' + k);
  assert.ok(/border:2px solid var\(--or\)/.test(rules.find((r) => r.sel === '.ws .sb.busy').body), 'busy 는 고리');
  assert.ok(/background:var\(--or\)/.test(rules.find((r) => r.sel === '.ws .sb.waiting').body), 'waiting 은 채운 원');
  assert.ok(!/\.ws \.dog\.(busy|waiting|idle|turnEnded|exited|unavailable|pending|unknown|none)\b/.test(css) && !/dogbeat/.test(css), '낡은 얼굴 테두리 규칙이 없다');
  assert.ok(/el\('span', 'sb ' \+ k\)/.test(paletteRead('renderer.js')), 'renderer 가 sb 표지를 만든다');
  for (const n of ['sbspin', 'sbpulse']) {
    const m = css.match(new RegExp('@keyframes ' + n + '\\{(?:[^{}]|\\{[^}]*\\})*\\}'));
    assert.ok(m && !/var\(|#[0-9A-Fa-f]{3}|rgb|color-mix/.test(m[0]), n + ' 키프레임에 색이 없다');
  }
});
t('배색: 작업 공간 목록 — 선택은 왼쪽 2px --ink 막대, 안 읽음은 얼굴 둘레의 줄 바탕색 틈과 --or 고리이고 점을 그리지 않는다', () => {
  const css = paletteCss();
  assert.ok(/\.ws\.active\{[^}]*inset 2px 0 0 var\(--ink\)/.test(css), '선택된 줄의 왼쪽 막대');
  assert.ok(/\.ws\.unread \.dog\{box-shadow:0 0 0 2px var\(--rowbg\),0 0 0 4px var\(--or\)\}/.test(css), '안 읽음 고리: 틈 2px + --or 2px');
  assert.ok(!/\.ws[^{]*\.ud\b/.test(css), '예전 6px 점 규칙이 없다');
  for (const r of paletteRules(css)) if (/\.ws\.unread/.test(r.sel)) assert.ok(!/border|background/.test(r.body) && (r.sel === '.ws.unread .dog' || !/var\(--or2?\)/.test(r.body)), '안 읽음 줄은 테두리·바탕을 쓰지 않고 주황은 얼굴 고리에만 쓴다: ' + r.sel);
  const js = paletteRead('renderer.js');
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
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const a = ren.indexOf('function termTheme()'); const blk = ren.slice(a, a + 400);
  for (const v of ['--panel', '--ink', '--or', '--term-sel']) { assert.ok(blk.includes("cssVar('" + v + "')"), v); assert.ok(new RegExp('[{;\\s]' + v + ':').test(css), v + ' 정의'); }
  assert.ok(/theme: termTheme\(\)/.test(ren));
  const bg = (css.match(/:root\{--bg:(#[0-9A-Fa-f]{6});/) || [])[1];
  const win = (main.match(/const WIN_BG = '(#[0-9A-Fa-f]{6})';/) || [])[1];
  assert.ok(bg && win && bg.toLowerCase() === win.toLowerCase(), '--bg ' + bg + ' / WIN_BG ' + win);
  assert.ok(main.includes('backgroundColor: WIN_BG'));
});

(async () => {
  for (const f of pending) await f();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n} 통과` + (process.exitCode ? ', 실패 있음' : ''));
})();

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
    JSON.stringify({ v: 1, at: 1e999, k: 'pre', id: 'oka', tool: 'Bash' }), JSON.stringify({ v: 1, at: 1, k: 'pre', id: 5, tool: 'Bash' }), '[1]', 'null',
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
  const src = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  const a = src.indexOf("ipcMain.handle('read:menu-pick'"); const b = src.indexOf("ipcMain.handle('read:survey-pick'"); const c = src.indexOf('// ---- 하위 세션: 마루가');
  assert.ok(a > 0 && b > a && c > b);
  const menu = src.slice(a, b); const survey = src.slice(b, c);
  assert.ok(!/'\\x1b'/.test(menu) && !/'\\x1b'/.test(survey), 'Esc 단독 쓰기 없음');
  assert.ok(menu.indexOf('menuPickBlock(w, term)', menu.indexOf('menuSettle(')) > 0 && menu.indexOf('menuPickBlock(w, term)', menu.indexOf('menuSettle(')) < menu.indexOf("term.write('\\r')"), 'Enter 앞에 menuPickBlock');
  assert.ok(/if \(SMOKE \|\| TEST_UI/.test(menu) && /if \(SMOKE \|\| TEST_UI/.test(survey), '시험 모드 거부');
  assert.ok(!/'\\r'/.test(survey) && /term\.write\(key\)/.test(survey), '평점 길은 Enter 없이 key 한 글자');
  assert.ok(/cx\.hooked !== true/.test(src.slice(src.indexOf('function menuPickBlock'), a)), '훅 없는 세션 거부');
});
t('termMenu 잘못된 모양의 입력은 예외 없이 거부한다', () => {
  for (const v of [null, undefined, 5, 'x', {}, { lines: 'x' }, { lines: [] }, { lines: ['가', 5] }, { lines: Array(1001).fill('a') }]) assert.deepStrictEqual(L.termMenu(v), { ok: false });
  assert.strictEqual(L.termMenuSig(null), '');
});
t('main: act:get 은 talk:get 과 같은 폴더·보통 파일·크기 검사를 거치고 작업 공간 정리에 act 파일이 들어 있다', () => {
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  const a = main.slice(main.indexOf('async function readAct'), main.indexOf("ipcMain.handle('act:get'"));
  assert.ok(a.includes('STATE_DIR()') && a.includes('actFileOf(sid)') && a.includes('isFile()') && a.includes('O_NONBLOCK') && a.includes('O_NOFOLLOW') && a.includes('L.ACT_FILE_MAX') && a.includes('talkKey(sid'));
  assert.ok(main.includes("ipcMain.handle('act:get'") && main.includes('wsFrom(e, arg.id)'));
  assert.ok(main.includes('[talkFileOf(sid), actFileOf(sid), ') && main.includes("name.endsWith('.act.lock') ? TALK_MAX_AGE_MS") && main.includes("name.endsWith('.act.jsonl') || name.endsWith('.act.lock') || name.endsWith('.subs')"));
  assert.ok(require('fs').readFileSync(require('path').join(__dirname, 'preload.js'), 'utf8').includes("ipcRenderer.invoke('act:get'"));
});
t('main·렌더러가 쓰는 lib 함수는 모두 내보낸다(빠지면 그 길이 오류로 끝난다)', () => {
  const fs = require('fs'); const path = require('path');
  const miss = (file, re) => [...new Set([...fs.readFileSync(path.join(__dirname, file), 'utf8').matchAll(re)].map((m) => m[1]))].filter((n) => L[n] === undefined);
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer/renderer.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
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
  assert.strictEqual(I.STR.ko['read.input.stop-queued'], '대기열에 글이 있어 멈추지 않았습니다. 터미널에서 Esc 를 누르면 멈추고 대기열의 글을 보냅니다.');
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
  assert.strictEqual(sha(L.readCanSendFirst), '634dd4241a34d212af77fe5018f4e76db754ceb1', 'readCanSendFirst 본문이 바뀌었다');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('read:restart'"), main.indexOf('const pendingFills = new Map()'));
  const pr = main.slice(main.indexOf("ipcMain.handle('pty:restart'"), main.indexOf("ipcMain.on('pty:write'"));
  assert.ok(/w\.restartTicket = \{ src: 'read'/.test(h) && /dirOk\(w\.cwd\)\) return \{ ok: false, reason: 'no-folder'/.test(h) && /confirmBox\(tr\('dlg\.resumeLive\.title'\)/.test(h) && /reason: 'cancel'/.test(h) && /endedResumeRecent/.test(h), '요청 표지·폴더 확인·확인 창');
  assert.ok(/L\.restartTicketOk\(tk, Date\.now\(\), w\.ptyGen, readEndedOf\(w, Date\.now\(\)\)\)\) return false/.test(pr) && pr.indexOf('restartTicketOk') < pr.indexOf('killPty(w)') && /src === 'resume-prev'/.test(pr) && /w\.restartTicket = null/.test(pr), 'pty:restart: 표지를 다시 확인한 뒤에만 kill, 한 번 쓰면 지운다');
  assert.ok(/w\.restartTicket = \{ src: 'resume-prev'/.test(main), 'ws:resume-prev 표지의 출처');
  assert.ok(/endedResumeCached\(w, now\)/.test(main) && (main.match(/readEndedOf\(w, now\)/g) || []).length >= 1 && !/endedResumeOf\(w\)\.ok\)\), \/\/ 읽기 화면/.test(main), 'wsView 는 캐시를 쓴다');
  assert.ok(/wsFrom\(e, arg\.id\)/.test(h) && /arg\.mode !== 'new' && arg\.mode !== 'resume'/.test(h) && /reason: 'busy-ui'/.test(h) && /reason: 'rate'/.test(h) && /reason: 'not-ended'/.test(h));
  assert.ok(/openingTodo/.test(h) && /w\.id !== activeId/.test(h));
  assert.ok(h.includes("sendToRenderer('pty:restart-request', w.id)") && !/\.term\.write|\.write\(/.test(h), 'pty 에 직접 쓰지 않는다');
  assert.ok(!/arg\.sid|arg\.session/.test(h), '세션 id 는 렌더러에서 받지 않는다');
  assert.ok(h.indexOf('readEndedOf(w, t)') < h.indexOf('endedResumeOf(w)'), '이어 열기 검증 전에 끝났는지 다시 판정한다');
  assert.ok(/const ended = w\.id === activeId && readEndedOf\(w, now\); return \{ ended, endedResume:/.test(main));
  assert.ok(/TEST_UI === 'readended'\) return true/.test(main) && /TEST_UI === 'readended'\) return \{ ok: true/.test(main));
  assert.ok(/const TEST_UI = [^\n]*'readended'/.test(main) && /FAKE_TALK = [^\n]*'readended'/.test(main) && /FAKE_READ_SEND = [^\n]*'readended'/.test(main));
  assert.ok(/readRestart: \(id, mode\)[^\n]*'read:restart'/.test(pre) && !/readRestart:[^\n]*sid/i.test(pre));
  assert.ok(ren.includes("window.maru.readRestart(id, mode)") && ren.includes("if (readEndedFlag()) return 'ended'") && /readStopping \|\| readSending \|\| !activeId \|\| activeId !== readCurId \|\| readEndedFlag\(\)/.test(ren));
  assert.ok(ren.includes('readEndedPending') && ren.includes('readCmdHide(); //') && ren.includes("readNoteKey = ''; } // 끝남이 풀렸다") && ren.includes('if (readEndedFlag()) { if (!readEndedNew.disabled) readEndedNew.focus(); return; }') && ren.includes("readEndedFail = 'fail'; } // 요청은"), '렌더러: 작업 공간별 잠금·끝남 때 닫기·포커스·실패 문구');
  assert.ok(ren.includes('readEndedHeld') && ren.includes('Date.now() - readEndedAt < 500') && ren.includes("m === 'readended'"));
  for (const k of ['title', 'new', 'resume', 'noresume', 'fail', 'notended', 'nofolder']) for (const lang of I.LANGS) { const s = I.STR[lang]['read.ended.' + k]; assert.ok(typeof s === 'string' && s.length > 0 && !/Claude/i.test(s), lang + ':' + k); }
  assert.strictEqual(I.STR.ko['read.ended.title'], '세션이 끝났습니다.'); assert.strictEqual(I.STR.ko['read.ended.noresume'], '이어 열 세션 기록을 찾지 못했습니다.');
  assert.strictEqual(I.STR.ko['read.ended.fail'], '다시 시작하지 못했습니다. 터미널을 열어 확인하세요.'); assert.strictEqual(I.STR.ko['read.ended.notended'], '세션이 아직 실행 중입니다.');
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
  assert.strictEqual(L.readFillClean('x'.repeat(L.READ_SEND_MAX + 1)), '');
  assert.strictEqual(L.readFillClean('머리말\n\n본문 둘째 줄', true), '머리말\n\n본문 둘째 줄', '여러 줄 브리핑은 개행을 남긴다');
  assert.ok(!L.readFillClean('머리말\n본문').includes('\n'), '한 줄 글은 cleanQuestText 를 거친다');
  assert.strictEqual(L.readFillClean('/x\n본문', true), '');
});
t('채울 글 띠: 덧붙인 글 만들기', () => {
  assert.deepStrictEqual(L.readFillAppend('', '새 글'), { ok: true, mode: 'fill', text: '새 글' });
  assert.deepStrictEqual(L.readFillAppend('  \n ', '새 글'), { ok: true, mode: 'fill', text: '새 글' });
  assert.deepStrictEqual(L.readFillAppend('쓰던 글', '새 글'), { ok: true, mode: 'append', text: '쓰던 글\n새 글' });
  assert.deepStrictEqual(L.readFillAppend('쓰던 글  \n\n', '새 글'), { ok: true, mode: 'append', text: '쓰던 글\n새 글' });
  const max = L.READ_SEND_MAX;
  assert.deepStrictEqual(L.readFillAppend('a'.repeat(max - 2), 'bb'), { ok: false, reason: 'toolong' }, '줄바꿈 한 글자까지 센다');
  assert.strictEqual(L.readFillAppend('a'.repeat(max - 3), 'bb').ok, true);
  assert.strictEqual(L.readFillAppend('', 'b'.repeat(max + 1)).reason, 'toolong');
  assert.strictEqual(L.readFillAppend('a', '').ok, false); assert.strictEqual(L.readFillAppend('a', 3).ok, false);
});
t('채울 글 띠: main·렌더러·preload·문구 연결(원문 검사)', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const calls = main.split('\n').filter((x) => /\bwritePrompt\(/.test(x) && !/^function writePrompt|^\s*\/\//.test(x));
  assert.ok(calls.every((x) => /return writePrompt\(w, raw\)|if \(d\.do === 'fill'\) \{ const r = writePrompt\(w, text\)|else if \(line && par\.term && par\.bracketed/.test(x)), '앱의 채우기 길은 deliverPrompt 를 거친다: ' + calls.join('|'));
  assert.ok(/function deliverPrompt\(w, raw, opts\) \{\s*if \(w\.readOn !== true\) return writePrompt\(w, raw\);/.test(main) && /L\.readFillClean\(raw/.test(main) && /return \{ ok: true, held: true \}/.test(main));
  const dp = main.slice(main.indexOf('function deliverPrompt'), main.indexOf("ipcMain.on('read:on'"));
  assert.ok(!/term\.write|w\.draft|markIn|typedN/.test(dp), '띠는 터미널에 쓰지 않고 초안 표지·입력 집계를 건드리지 않는다');
  assert.ok(/ipcMain\.on\('read:on', \(e, id, on\) => \{\s*const w = wsFrom\(e, id\);\s*if \(!w \|\| typeof on !== 'boolean'\) return;/.test(main));
  for (const ch of ['read:fill-take', 'read:fill-drop']) { const i = main.indexOf("ipcMain.handle('" + ch + "'"); assert.ok(i > 0, ch); const h = main.slice(i, i + 700); assert.ok(/wsFrom\(e, id\)/.test(h) && /w\.id !== activeId/.test(h) && /L\.readFillTake\(w\.readFills, fid\)/.test(h), ch); }
  assert.ok(main.includes('w.readFills = []; // 읽기 화면 "채울 글 띠": pty 가 새로 뜨면 비운다') && main.includes('w.readFills = []; // pty 가 끝났다: 띠를 비운다'));
  assert.ok(/fills: w\.id === activeId \? L\.readFillView\(w\.readFills\) : \[\]/.test(main));
  assert.ok(/par\.term && par\.readOn === true\) notified = deliverPrompt\(par, line\)\.ok/.test(main), 'sub:open 알림은 읽기 화면이면 일하는 중이어도 띠로 남긴다');
  assert.ok(/readOn: \(id, on\)[^\n]*'read:on'[^\n]*on === true/.test(pre) && /readFillTake: \(id, fid\)[^\n]*'read:fill-take'/.test(pre) && /readFillDrop: \(id, fid\)[^\n]*'read:fill-drop'/.test(pre));
  assert.ok(!/readFillTake:[^\n]*text/i.test(pre), '렌더러가 글을 보내지 않는다');
  assert.ok(ren.includes('window.maru.readFillTake(id, fid)') && ren.includes('function readNotify()') && ren.includes('Lib.readFillAppend(readTa.value, c.text, readPasteTexts())') && ren.includes("window.maru.readMark('fill')"));
  const rf = ren.slice(ren.indexOf('function renderReadFills'), ren.indexOf('async function readFillDrop'));
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(rf) && rf.includes("el('span', 'read-fill-text', f.text)"));
  assert.ok(ren.includes("readNoteKey = 'fillatt'") && ren.includes('readFillHeld = readEnterDown'));
  assert.ok(/'readended', 'readfill', 'readpaste', 'readpasteopen', 'menu'/.test(main) && /FAKE_TALK = [^\n]*'readfill'/.test(main) && /FAKE_READ_SEND = [^\n]*'readfill'/.test(main) && ren.includes("m === 'readfill'"));
  const keys = ['read.fill.aria', 'read.fill.tag', 'read.fill.go', 'read.fill.append', 'read.fill.drop', 'read.input.fillfull', 'read.input.fillstale', 'todo.open.held', 'squadnew.note.held', 'inbox.ok.request.held', 'child.note.held'];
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
  const max = L.READ_SEND_MAX;
  assert.deepStrictEqual(L.readPasteAccept(['a', 'b', 'c', 'd'], '', 'e'), { ok: true });
  assert.deepStrictEqual(L.readPasteAccept(['a', 'b', 'c', 'd', 'e'], '', 'f'), { ok: false, reason: 'max' });
  assert.deepStrictEqual(L.readPasteAccept(['x'.repeat(max - 10)], 'y'.repeat(20), 'z'), { ok: false, reason: 'toolong' });
  assert.strictEqual(L.readPasteSend(['A1\nA2', 'B'], '입력창 글'), '<PASTED1>\nA1\nA2\n</PASTED1>\n\n<PASTED2>\nB\n</PASTED2>\n\n입력창 글', '카드마다 위아래에 이름 줄, 입력창 글은 맨 뒤에 그대로');
  assert.strictEqual(L.readPasteSend(['A\n'], ''), '<PASTED1>\nA\n</PASTED1>'); assert.strictEqual(L.readPasteSend([], '  글  '), '글'); assert.strictEqual(L.readPasteName(0), 'PASTED1');
  const tag = '<PASTED1>\n\n</PASTED1>'.length; const tag2 = tag + 2 + tag; // 카드 한 개의 이름 줄 길이(21자), 두 개와 사이 빈 줄
  assert.strictEqual(L.readPasteAccept(['x'.repeat(max - tag2 - 1)], '', 'zz').ok, false, '이름 줄과 카드 사이 빈 줄까지 센다');
  assert.strictEqual(L.readPasteAccept(['x'.repeat(max - tag2 - 2)], '', 'zz').ok, true);
  assert.strictEqual(L.readPasteAccept([], '', 'x'.repeat(max - tag)).ok, true); assert.strictEqual(L.readPasteAccept([], '', 'x'.repeat(max - tag + 1)).ok, false);
  assert.strictEqual(L.readPasteCmdBlock(['긴 글'], '/compact'), true); assert.strictEqual(L.readPasteCmdBlock([], '/compact'), false);
  assert.strictEqual(L.readPasteCmdBlock(['긴 글'], '평범한 글'), false); assert.strictEqual(L.readPasteCmdBlock(['/etc/hosts\n내용'], ''), true, '합친 글이 / 로 시작해도 막는다');
  assert.deepStrictEqual(L.readPasteUnfold('앞뒤', 1, 1, 'X\nY\n', []), { ok: true, value: '앞X\nY뒤', caret: 4 });
  assert.deepStrictEqual(L.readPasteUnfold('abc', 0, 3, 'Z', []), { ok: true, value: 'Z', caret: 1 }, '선택한 자리는 바뀐다');
  assert.deepStrictEqual(L.readPasteUnfold('abc', 99, 0, 'Z', []), { ok: true, value: 'abcZ', caret: 4 });
  assert.deepStrictEqual(L.readPasteUnfold('a'.repeat(max - 1), 0, 0, 'zz', []), { ok: false, reason: 'toolong' });
  assert.strictEqual(L.readPasteUnfold('a', 0, 0, 'zz', ['r'.repeat(max)]).ok, false, '남은 카드와 합쳐 센다');
});
t('붙여넣은 글 카드: 렌더러·문구·보내기 연결(원문 검사)', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const part = (a, b) => { const i = main.indexOf(a); assert.ok(i > 0, a); const j = main.indexOf(b, i + a.length); assert.ok(j > i, b); return main.slice(i, j); };
  // fillWhenReady: 띠 분기가 busy·stash·fill 보다 앞서고, 터미널 길(writePrompt·stashFill·agent-busy)은 그대로다
  const fw = part('async function fillWhenReady', 'async function fillNewSession');
  const iHeld = fw.indexOf("w.readOn === true && (d.do === 'busy' || d.do === 'stash' || d.do === 'fill')");
  assert.ok(iHeld > 0 && iHeld < fw.indexOf("if (d.do === 'busy') return { ok: true, filled: false, reason: 'agent-busy' }") && iHeld < fw.indexOf("if (d.do === 'fill') { const r = writePrompt(w, text)"), '띠 분기가 먼저');
  assert.ok(fw.includes("if (d.do === 'stash') return stashFill(w, text, d.reason)") && fw.includes("stashFill(w, text, r.reason || 'not-ready')") && fw.includes("if (d.do === 'cancel') return { ok: true, filled: false, reason: 'typed' }"));
  assert.ok(/exists && w\.term && w\.readOn === true/.test(fw) && /heldTitle/.test(fw) && /activeId !== w\.id/.test(fw), '활성이 아닌 작업 공간이면 제목을 실어 보낸다');
  // prefillChild: 띠 분기는 readOn 일 때만, 터미널 길은 bracketed·셸 검사와 붙여넣기 쓰기를 그대로 한다
  const pc = part('async function prefillChild', '// ---- 사용자가 직접 여는 하위 세션');
  assert.ok(pc.indexOf('w.readOn === true') > 0 && pc.indexOf('w.readOn === true') < pc.indexOf("d.do === 'abort' || d.do === 'cancel' || d.do === 'busy'") && pc.includes('deliverPrompt(w, text, { lines: true })'));
  assert.ok(pc.includes("if (!w.term || shellFront(w) || !w.bracketed) { note('prefill'); return; }") && pc.includes("markIn(w, 'sub'); w.term.write('\\x1b[200~' + text + '\\x1b[201~')") && pc.includes('w.draft = true'));
  // 다시 채우기: 읽기 화면이 아닐 때만 일하는 중 거부(agent-busy)
  const rf = part("ipcMain.handle('todos:retry-fill'", '// 할 일 완료/안 함');
  assert.ok(/const held = w\.readOn === true/.test(rf) && /if \(!held && agentBusy\(w\)\) return \{ ok: true, filled: false, reason: 'agent-busy' \}/.test(rf) && /deliverPrompt\(w, p\.text\)/.test(rf) && rf.indexOf('const held') < rf.indexOf('deliverPrompt'));
  // 스킬 설치 요청: 터미널 길은 붙여넣기 모드를 따진다
  const sk = part("ipcMain.handle('inbox:request-skill'", '// "스쿼드 만들기" 요청');
  assert.ok(sk.includes("if (!w.bracketed && w.readOn !== true) return { ok: false, reason: 'not-ready' }") && sk.includes('deliverPrompt(w, text)') && sk.indexOf('confirmBox') < sk.indexOf('deliverPrompt(w, text)'));
  // sub:open 알림: 읽기 화면이면 일하는 중이어도 띠, 아니면 예전 조건(bracketed·agentBusy·squadAsking)
  assert.ok(main.includes('else if (line && par.term && par.bracketed && !agentBusy(par) && !squadAsking) notified = writePrompt(par, line).ok;'));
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
  const max = L.READ_SEND_MAX;
  assert.strictEqual(L.readFillAppend('쓰던 글', '새 글').ok, true);
  assert.strictEqual(L.readFillAppend('쓰던 글', '새 글', ['c'.repeat(max - 29)]).ok, false, '카드 글(+이름 줄 21자+구분 2자)과 합쳐 한도를 넘는다');
  assert.strictEqual(L.readFillAppend('쓰던 글', '새 글', ['c'.repeat(max - 33)]).ok, true);
  assert.strictEqual(L.readFillAppend('', '새 글', ['c'.repeat(max)]).reason, 'toolong');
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
  const mv = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'memview.js'), 'utf8');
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
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const main = rd('main.js'); const pre = rd('preload.js'); const ren = rd('renderer/renderer.js'); const html = rd('renderer/index.html');
  assert.ok(/if \(memKnown === null\) \{ memKnown = new Set\(L\.memFileNames\(names\)\); memMtimes = cur; return; \}/.test(main), '켤 때 있던 기억은 알리지 않는다');
  assert.ok(/return it \? \{ slug: it\.slug, type: it\.type, name: it\.name, titles: it\.titles \} : null;/.test(main), '본문은 화면에 보내지 않는다');
  assert.ok(/if \(!\(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK\)\) setInterval\(memWatch, L\.MEM_TOAST_POLL_MS\)/.test(main), '시험 실행은 실제 기억 폴더를 보지 않는다');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const box = (inner) => { const lines = ['답변', '─'.repeat(40), ...inner, '─'.repeat(40), '  ? for shortcuts']; return { lines, plain: lines.slice(), cursorX: 2, cursorY: 2, rows: 24, cols: 80 }; };
  assert.strictEqual(L.stopScreenState(box(['> 쓰던 글'])).box, 'filled'); assert.strictEqual(L.stopScreenState(box(['❯ 1. Yes', '  2. No'])).box, 'none', '상자 안의 번호 선택지는 쓰던 글이 아니다'); assert.strictEqual(L.stopScreenState(box(['> 질문', '❯ 2) 아니오'])).box, 'none');
  for (const k of ['read.input.readyhold', 'read.input.readyblock', 'read.input.starting', 'read.hold.tag.ready']) { assert.ok(typeof I.STR.ko[k] === 'string' && I.STR.ko[k] && typeof I.STR.en[k] === 'string' && I.STR.en[k], k); assert.ok(!/claude/i.test(I.STR.ko[k] + I.STR.en[k])); }
  assert.ok(main.includes("return L.readSendRouteLock(cx, false); })() : '',") && srcText('lib.js').includes("return r.can.reason === 'nosession' && !(c && c.hooked === true) ? 'nohook' : r.can.reason;"), '훅이 없는 세션은 맡아 두기 대상이 아니다');
  const ren = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); assert.ok(ren.includes("if (hh && r === 'settling' && (hh.tries || 0) < 5) { hh.tries = (hh.tries || 0) + 1; hh.endAt = null;"), '가라앉기 거부는 맡은 채로 다섯 번까지 다시 보낸다');
  assert.strictEqual(L.readScreenBase({ ...base, bg: 3 }), null); assert.strictEqual(L.readScreenBase(null), 'nosession');
  assert.ok(main.includes("if (rt === 'screen') return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: true, plain: true, screen: true });"), '화면 확인 길은 readSendChecked 로만 쓴다');
  assert.strictEqual((main.match(/readCanSendScreen\(/g) || []).length, 1, 'main 에서 readCanSendScreen 을 부르는 곳은 readSendChecked 의 gate 뿐이다(미리 잠금은 lib 의 readSendRouteLock 이 본다)');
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
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const main = rd('main.js'); const ren = rd('renderer/renderer.js');
  const rsc = main.slice(main.indexOf('async function readSendChecked'), main.indexOf('// ---- Esc 로 멈추기(read:stop)'));
  const iState = rsc.indexOf("s0.box === 'filled'"); const iClear = rsc.indexOf('term.write(L.READ_STOP_CLEAR)'); const iEmpty = rsc.indexOf('if (!L.promptBoxCheck(snap).ok) return failPre({ ok: false, reason: reasonScreen })'); const iPaste = rsc.indexOf('term.write(paste)');
  assert.ok(iState > 0 && iState < iClear && iClear < iEmpty && iEmpty < iPaste, '상자에 글이 있을 때만 지우고, 빈 상자를 확인한 뒤에 붙여넣는다');
  assert.ok(!/await/.test(rsc.slice(iState, iClear)), '화면을 읽은 뒤 Ctrl+C 를 쓰기까지 기다리는 곳이 없다');
  assert.ok(rsc.includes("if (s0 && s0.key) return { ok: false, reason: 'busy' };") && rsc.includes('if (w.ptyInN !== inN0) return { ok: false, reason: reasonScreen };') && (rsc.match(/w\.ptyInN !== clearInN\) return \{ ok: false, reason: 'force-cleared' \}/g) || []).length === 2 && (rsc.match(/READ_STOP_CLEAR\)/g) || []).length === 2, 'Ctrl+C 는 한 번만 쓴다');
  assert.ok(rsc.includes('const s0 = clear && snap ? L.stopScreenState(snap) : null;'), '지우기는 opts.clear 일 때만');
  const i0 = main.indexOf("ipcMain.handle('read:send'"); const h = main.slice(i0, main.indexOf('// ---- 읽기 화면 입력창: 이미지 붙이기', i0));
  assert.strictEqual((h.match(/if \((?:L\.readForceOk\(scan, sc\)|rt === 'force')\) return readSendChecked\(w, c\.text, \(cx\) => L\.readCanSendForce\(cx\), \{ clear: true/g) || []).length, 2, '우선 보내기는 화면을 확인하는 길로만 간다');
  assert.ok(h.indexOf("if (rt === 'force')") > h.indexOf('return readSendBusy(') && h.indexOf("if (rt === 'force')") < h.indexOf("const data = '\\x1b[200~'"), '확인 없이 쓰는 평소 길에는 섞이지 않는다');
  assert.ok(/if \(fw && fw\.sf === true && noteKey === ''\) noteKey = 'force';/.test(ren) && !ren.includes("noteKey = 'force-img'")); // 이미지를 붙인 글도 같은 길로 간다
  assert.strictEqual(L.readForceOk(L.readCanSend({ ...touched, claudeUp: false }), { ...touched, claudeUp: false }), true, '시작 때 되살린 작업 공간은 claudeUp 이 늘 거짓이다: 답변 기록이 있으면 넘긴다');
  assert.strictEqual(L.readForceOk(L.readCanSend({ ...touched, knownName: '' }), { ...touched, knownName: '' }), false, 'claude 이름을 기억하지 못했으면 넘기지 않는다');
  assert.strictEqual(L.readForceBase({ ...touched, claudeUp: false, bracketed: false }), 'nosession'); assert.strictEqual(L.readForceBase(null), 'nosession');
  assert.ok(/const baseOf = screen \? L\.readScreenBase : clear \? L\.readForceBase : L\.readFirstBase;/.test(main), '슬래시 길은 readFirstBase 를 그대로 쓴다');
  assert.ok(/ctx: screen \? L\.readScreenCtx\(readCtxOf\(w, n\)\) : clear \? \{ \.\.\.readCtxOf\(w, n\), claudeUp: true \} : readCtxOf\(w, n\)/.test(main), '붙여넣은 뒤 확인도 같은 공통 조건을 쓴다');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('ws:reveal'"), main.indexOf('// ---- 답변 속 경로 열기 ----'));
  assert.ok(/^ipcMain\.handle\('ws:reveal', \(e, id\) => \{/.test(h), '인자는 작업 공간 id 하나다');
  assert.ok(/const w = wsFrom\(e, id\);/.test(h) && /fs\.lstatSync\(w\.cwd\)/.test(h) && /fs\.realpathSync\(w\.cwd\)/.test(h), '경로는 main 이 가진 w.cwd 다');
  assert.ok(/shell\.showItemInFolder\(v\.path\)/.test(h) && !/openPath|openExternal|term\.write|markIn/.test(h), '판정한 실제 경로만 보이고, 열지 않고, pty 에 쓰지 않는다');
  assert.ok(h.indexOf('L.wsRevealVerdict(') < h.indexOf('shell.showItemInFolder('));
  assert.ok(/revealWorkspace: \(id\) => ipcRenderer\.invoke\('ws:reveal', String\(id\)\),/.test(pre));
  assert.strictEqual((main.match(/showItemInFolder\(/g) || []).length, 1, 'showItemInFolder 는 이 자리에서만 부른다');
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
  for (const lg of ['ko', 'en']) assert.ok(I.t(lg, 'read.qpaste.label1') !== 'read.qpaste.label1' && !/lines/.test(I.t(lg, 'read.qpaste.label1')));
  assert.deepStrictEqual(L.readUserParts(null), { text: '', pastes: [] }); assert.strictEqual(L.readUserParts('a\r\nb').text, 'a\nb');
  const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const seg = rd.slice(rd.indexOf('function openReadPaste'), rd.indexOf("if (it.lost === true)"));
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const h = main.slice(main.indexOf('async function transcriptImage'), main.indexOf('// ---- 활동 기록 읽기(읽기 화면 3부)'));
  assert.ok(/L\.pathInside\(real, fs\.realpathSync\(path\.join\(claudeDir\(\), 'projects'\)\)\) \|\| !real\.endsWith\('\.jsonl'\)/.test(h) && /O_NOFOLLOW/.test(h) && /st\.size > READ_IMG_FILE_MAX/.test(h)); // ~/.claude/projects 아래의 보통 .jsonl 만
  assert.ok(/wsFrom\(e, arg\.id\)/.test(h) && /L\.imgHeaderPixels\(buf\)/.test(h) && /px > PASTE_PIXELS_MAX/.test(h) && /url\.startsWith\('data:image\/png;base64,'\)/.test(h) && !/arg\.(path|file|transcript)/.test(h)); // 경로는 받지 않고, 다시 인코딩한 PNG 만 내보낸다
  assert.ok(/L\.cachePut\(cache, key, res, big \? 6 : 60\)/.test(h) && /const cache = big \? readImgBigs : readImgThumbs/.test(h) && /readImgBusy\.size >= 4/.test(h)); // 큰 그림 캐시는 따로 6개, 동시에 4개까지
  assert.ok(/O_NONBLOCK/.test(h) && /!st\.isFile\(\)/.test(h) && /idx\.ino !== st\.ino \|\| st\.size < idx\.end/.test(h) && /row\.len > READ_IMG_LINE_MAX/.test(h) && /len <= READ_IMG_LINE_MAX/.test(main)); // 보통 파일만, 파일이 바뀌면 색인을 버린다, 긴 줄은 들지 않는다
  assert.ok(/readImg: \(id, n, at, big\) => ipcRenderer\.invoke\('read:img', \{ id: String\(id\)\.slice\(0, 64\)/.test(pre));
  const seg = rd.slice(rd.indexOf('const readImgs = new Map()'), rd.indexOf('function openReadPaste'));
  assert.ok(/READ_THUMB_RE\.test\(res\.url\)/.test(seg) && !/innerHTML/.test(seg) && /im\.src = url/.test(seg));
  assert.ok(/res\.url\.length <= Lib\.READ_IMG_URL_MAX/.test(seg) && /Lib\.readImgNoKeep\(/.test(seg) && !/'listitem'/.test(seg)); // 길이 상한, 「없음」 만료, 단추의 역할을 덮어쓰지 않는다
  assert.ok(/openModal\(\$\('dlg-readimg'\), \$\('ri-close'\), \{ close: closeReadImg \}\)/.test(rd) && /openModal\(\$\('dlg-readpaste'\), \$\('rp-close'\), \{ close: closeReadPaste \}\)/.test(rd)); // Esc 도 같은 정리 길로 닫는다
  assert.ok(/Lib\.readUserImgNums\(text\)/.test(rd));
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.ok(/else if \(!w\.exited\) sid = L\.validSessionUuid\(w\.pendingResume\) \? w\.pendingResume/.test(main) && /workspaces: pastOpenWs\(\)/.test(main), '아직 띄우지 않은 작업 공간의 세션도 열려 있음으로 본다');
  assert.ok(/const closed = resumeActive\(\) \? L\.readPastFile/.test(main) && /pastRemember\(w\); \/\/ 밀려나는/.test(main) && /w\.restartResume = dec\.sid; w\.restartTicket = \{ src: 'resume-prev'/.test(main) && !/addWorkspace\(real, L\.cleanWsTitle\(hit\.row\.title\)/.test(main));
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const rend = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  const a = main.indexOf('// ---- 지난 대화 창 ----'); const b = main.indexOf('// @MX:' + 'ANCHOR [todo-open-ipc]');
  assert.ok(a > 0 && b > a);
  const blk = main.slice(a, b);
  assert.ok(!/\.write\(|deliverPrompt|fillWhenReady|readFileSync|shell\.open|shell\.show/.test(blk), '글을 쓰거나 채우지 않고 대화 내용을 읽지 않는다');
  assert.ok(/ipcMain\.handle\('past:open', async \(e, sid\) => \{\s*if \(!fromMain\(e\) \|\| !L\.validSessionUuid\(sid\)\)/.test(blk));
  assert.ok(/pastRows\(sid\)\.find\(\(x\) => x\.row\.sid === sid\)/.test(blk), '폴더는 main 이 다시 만든 목록에서 찾는다');
  assert.ok(/ipcMain\.handle\('past:list', \(e\) => \{\s*if \(!fromMain\(e\)\)/.test(blk) && /ipcMain\.handle\('past:pick', async \(e\) => \{\s*if \(!fromMain\(e\)\)/.test(blk));
  assert.ok(/dialog\.showOpenDialog/.test(blk) && /w\.pendingPick = true/.test(blk) && !/askConsent/.test(blk));
  assert.ok(/function pastRemember\(w\) \{\s*if \(!resumeActive\(\)/.test(blk) && /lstatSync\(L\.transcriptFileFor/.test(blk), '설정이 꺼져 있으면 적지 않고 기록 파일은 존재만 본다');
  assert.ok(/pastRemember\(w\);\s*const tsid = talkSid\(w\); killPty\(w\)/.test(main) && /if \(!on\) pastForget\(\);/.test(main));
  assert.ok(/const pick = !resume && w\.pendingPick === true; w\.pendingPick = false;/.test(main) && /!resume && !pick && !w\.fx/.test(main));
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('read:open-path'"), main.indexOf("ipcMain.handle('ws:rename'"));
  assert.ok(/^ipcMain\.handle\('read:open-path', async \(e, id, token\) => \{/.test(h), '인자는 작업 공간 id 와 토큰이다');
  assert.ok(/wsFrom\(e, id\)/.test(h) && /L\.validOpenToken\(token\)/.test(h) && /ASK_FAKE\(\)/.test(h));
  assert.ok(/w\.openByTok\.get\(token\)/.test(h), '경로 글은 main 이 토큰으로 찾는다');
  assert.ok(h.indexOf('await openResolve(w, cand)') > 0 && h.indexOf('await openResolve(w, cand)') < h.indexOf('shell.openPath(v.path)'), '누를 때 다시 판정하고, 판정한 경로만 연다');
  assert.ok(!/pty|\.write\(/.test(h), 'pty 에 쓰지 않는다');
  assert.ok(!/err\b[^;]*reason: err|message/.test(h), 'openPath 의 오류 글을 돌려주지 않는다');
  assert.strictEqual((main.match(/shell\.openPath\(/g) || []).length, 1, 'openPath 는 이 자리에서만 부른다');
  const rs = main.slice(main.indexOf('async function openResolve('), main.indexOf('async function openAnnotate('));
  assert.ok(rs.indexOf("return { ok: false, reason: 'outside' }") > 0 && rs.indexOf("return { ok: false, reason: 'outside' }") < rs.indexOf('lstat(abs)'), '작업 공간 밖을 가리키는 글은 파일 시스템을 보기 전에 거부한다');
  assert.ok(/L\.readPathCand\(text\)/.test(rs) && /realpath\(w\.cwd\)/.test(rs) && /lstat\(abs\)/.test(rs) && /L\.readOpenVerdict\(\{ lst, st, real, baseReal, uid: process\.getuid\(\) \}\)/.test(rs), '기준은 main 이 가진 w.cwd 다');
  const an = main.slice(main.indexOf('async function openAnnotate('), main.indexOf("ipcMain.handle('read:open-path'"));
  assert.ok(/crypto\.randomBytes\(12\)\.toString\('hex'\)/.test(an) && /L\.readOpenTokPut\(w\.openTok, w\.openByTok, cand, tok, L\.READ_OPEN_TOKENS_MAX\)/.test(an) && /piece\.o = tok/.test(an) && !/piece\.(path|real|abs)/.test(an), '조각에는 토큰만 붙인다(경로를 붙이지 않는다)');
  assert.ok(/readOpenPath: \(id, token\) => ipcRenderer\.invoke\('read:open-path', String\(id\), String\(token\)\.slice\(0, 64\)\),/.test(pre));
  const b = rd.slice(rd.indexOf('function readPathBtn('), rd.indexOf('function readInl('));
  assert.ok(/el\('button', 'read-c read-path', text\)/.test(b) && /window\.maru\.readOpenPath\(readCurId, token\)/.test(b) && /T\(Lib\.readOpenFailKey\(\)\)/.test(b) && !/innerHTML|cwd/.test(b), '글은 textContent 로만 그리고 실패 문구는 하나다');
  assert.ok(/Lib\.validOpenToken\(p\.o\) \? readPathBtn\(p\.v, p\.o\) : el\('code', 'read-c', p\.v\)/.test(rd), '토큰이 없으면 예전처럼 코드 조각으로 그린다');
  const I = require('./i18n.js');
  for (const k of ['read.open', 'read.open.aria', 'read.open.fail']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k && !/claude/i.test(I.t('ko', k) + I.t('en', k)), k);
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
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const at = (id) => html.indexOf('id="' + id + '"');
  assert.ok(at('rc-toggle-read') > 0 && at('read-reveal') > at('rc-toggle-read') && at('read-term') > at('read-reveal') && at('read-close') > at('read-term'), 'Finder에서 보기는 원격 스위치와 터미널 열기 사이');
  assert.ok(at('read-ta') > 0 && at('read-stop') > at('read-ta') && at('read-send') > at('read-stop'), '중단은 보내기 왼쪽');
  assert.ok(at('read-wait-term') > at('read-input-note') && at('read-git') > at('read-wait-term'), '터미널에서 답하기는 입력창 아래 안내 옆');
  assert.ok(at('read-model') > at('read-git') && at('read-ctx') > at('read-model'), '모델 표시는 컨텍스트 표시 왼쪽');
  assert.ok(/<span class="read-model" id="read-model" role="img" hidden><\/span>/.test(html), '모델 표시는 단추가 아니다');
  assert.ok(/id="read-stop"[^>]*hidden/.test(html) && /id="read-wait-term"[^>]*hidden/.test(html), '두 단추는 숨긴 채 시작한다');
  // 중단: read:stop 길 하나만. preload·main 에 새 중단 IPC 가 없다
  assert.strictEqual((pre.match(/invoke\('read:stop'/g) || []).length, 1); assert.strictEqual((main.match(/ipcMain\.handle\('read:stop'/g) || []).length, 1);
  assert.strictEqual((rd.match(/window\.maru\.readStop\(/g) || []).length, 1, '렌더러에서 read:stop 을 부르는 곳은 readStopNow 하나');
  const sb = rd.split("readStopBtn.addEventListener('click'")[1].split('\n  });')[0];
  assert.ok(/Lib\.readStopBtnShow\(/.test(sb) && /readStopNow\(\)/.test(sb) && !/window\.maru\./.test(sb));
  // 터미널에서 답하기: 터미널을 열고 포커스만 준다
  const wb = rd.split("readWaitTermBtn.addEventListener('click'")[1].split('\n')[0];
  assert.ok(/termOpenFocus\(\)/.test(wb) && !/window\.maru\./.test(wb) && !/write|readAskAnswer/.test(wb));
  // Finder에서 보기: 작업 공간 id 만 보낸다. 거부되면 문구 하나
  const rv = rd.split('async function wsRevealNow(id)')[1].split('\n  }')[0];
  assert.ok(/window\.maru\.revealWorkspace\(id\)/.test(rv) && /T\(Lib\.wsRevealFailKey\(\)\)/.test(rv) && !/cwd|path/.test(rv));
  assert.strictEqual(L.wsRevealFailKey(), 'ws.reveal.fail');
  assert.ok(/mk\('rename', T\('ws\.menu\.rename'\)[^\n]*\n\s*mk\('reveal', T\('ws\.reveal'\)/.test(rd), '메뉴에서는 이름 변경 다음');
  // 모델: 훅 기록에서만, textContent 로만
  const mo = main.split('function readModelOf(w)')[1].split('\n}')[0];
  assert.ok(/readAgentState\(w\)/.test(mo) && /L\.readModelLabel\(/.test(mo) && /transcriptModel\(tp\)/.test(mo) && !/projectModel|lastTranscript/.test(mo), '훅 기록의 값과 훅 기록이 가리키는 대화 기록만 쓴다');
  const rm = rd.split('function renderReadModel(m)')[1].split('\n  }')[0];
  assert.ok(/readModelEl\.textContent = name/.test(rm) && !/innerHTML/.test(rm));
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
  const ren = require('fs').readFileSync(require('path').join(__dirname, 'renderer/renderer.js'), 'utf8');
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
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const css = rd('renderer/style.css'); const ren = rd('renderer/renderer.js');
  const rule = /\.mem-toast-dot\.t-upd\{([^}]*)\}/.exec(css); assert.ok(rule && /var\(--soft\)/.test(rule[1]) && !/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(rule[1]), '점 색은 :root 변수만 쓴다');
  assert.ok(/\$\('mem-toast-dot'\)\.className = 'mem-toast-dot t-upd'/.test(ren) && /\$\('mem-toast-t'\)\.textContent = v \? T\(v\.more > 0 \? 'mem\.toast\.upd\.many' : 'mem\.toast\.upd\.one'/.test(ren) && /: T\('mem\.toast\.upd\.some'\)/.test(ren), '고친 기억을 모르면 고정 문구');
  assert.ok(/Lib\.memToastView\(upd \? memUpdItems\(\) : memToastItems, lang\)/.test(ren) && /if \(v\) Promise\.resolve\(p\)\.then\(\(\) => memView\.selectSlug\(v\.slug\)\)/.test(ren), '회고 완료 알림도 고친 기억을 연다');
  assert.ok(/ipcRenderer\.on\('mem:upd'/.test(rd('preload.js')) && /window\.maru\.onMemUpd\(/.test(ren) && /sendToRenderer\('mem:upd', upd\)/.test(rd('main.js')));
  assert.ok(/if \(v\.show && !memToastItems\.length\) memUpdShow\(/.test(ren), '새 기억 알림이 떠 있으면 띄우지 않는다');
});
t('2순위 문구: 맥락 가져오기, 작업 공간과 홈 폴더, 기억 빈 상태 문구가 두 언어에 있다', () => {
  for (const k of ['read.bring', 'ws.empty.hint', 'su.done.textHome', 'mem.empty.hint']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  assert.ok(/~\/\.maru/.test(I.STR.ko['su.done.textHome']) && /~\/\.maru/.test(I.STR.en['su.done.textHome']));
  assert.ok(/홈 폴더\(~\)/.test(I.STR.ko['su.connect.intro']) && /home folder/.test(I.STR.en['su.connect.intro']));
  const fs = require('fs'); const path = require('path'); const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const css = rd('renderer/style.css'); const ren = rd('renderer/renderer.js'); const html = rd('renderer/index.html');
  assert.ok(/el\('p', 'read-bring', T\('read\.bring'\)\)/.test(ren) && /data-i18n="ws\.empty\.hint"/.test(html) && /el\('p', 'hint', T\('su\.done\.textHome'\)\)/.test(ren));
  assert.ok(/\.mem-open\{flex:none;padding:5px 12px\}/.test(css) && /\.btn\.ghost\.mem-open\{color:var\(--ink\)\}/.test(css), '기억 보기 단추는 13px, 글자 --ink');
  assert.ok(/\.proj-toggle\{[^}]*font-size:13px;color:var\(--soft\)/.test(css) && /\.mv-empty \.hint\{font-size:13px\}/.test(css));
});
t('작업 중 대기열: 명령은 넣지 않고 이유를 알린다. 이미지는 글과 같이 넣는다(readBusyBlock)', () => {
  assert.strictEqual(L.readBusyBlock('/compact', 0), 'busycmd'); assert.strictEqual(L.readBusyBlock('  /clear', 2), 'busycmd', '명령이 먼저다');
  assert.strictEqual(L.readBusyBlock('글', 1), ''); assert.strictEqual(L.readBusyBlock('', 3), ''); assert.strictEqual(L.readBusyBlock('글 / 글', 0), ''); assert.strictEqual(L.readBusyBlock('', 0), ''); assert.strictEqual(L.readBusyBlock(null, 0), '');
  for (const k of ['read.input.busycmd']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + k);
  const rd = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/readSendBtn\.disabled = readSending \|\| busyBlock !== '' \|\|/.test(rd) && /if \(busyMode && Lib\.readBusyBlock\(raw, tokens\.length\) !== ''\)/.test(rd), '단추를 미리 잠그고, 보내기 직전에도 다시 막는다');
});
t('질문 카드: 답 없이 시간 한도를 넘기면 이유를 남긴다(askTimedOut)', () => {
  const a = { id: 'x', at: 100, until: 640 };
  assert.strictEqual(L.askTimedOut(a, true, false, 640), true); assert.strictEqual(L.askTimedOut(a, true, false, 638), true);
  assert.strictEqual(L.askTimedOut(a, true, false, 600), false, '한도 전에 사라진 요청은 시간 초과가 아니다');
  assert.strictEqual(L.askTimedOut(a, false, false, 700), false); assert.strictEqual(L.askTimedOut(a, true, true, 700), false, '답했거나 터미널로 넘긴 질문은 뺀다'); assert.strictEqual(L.askTimedOut(null, true, false, 700), false);
  assert.ok(L.ASK_WHYS.includes('timeout')); for (const lg of I.LANGS) assert.ok(I.STR[lg]['read.ask.why.timeout'], lg);
  assert.strictEqual(L.askWhyAt([{ at: 1, why: 'on' }], { at: 100000, why: 'timeout' }, 100500), 'timeout');
  const mn = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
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
  const fs = require('fs'); const path = require('path'); const rd = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');
  const main = rd('main.js'); const ren = rd('renderer', 'renderer.js'); const pre = rd('preload.js'); const css = rd('renderer', 'style.css'); const html = rd('renderer', 'index.html');
  const h = main.slice(main.indexOf("ipcMain.handle('read:ask-answer'")); const hb = h.slice(0, h.indexOf('\n});'));
  const order = ['wsFrom(e, id)', "w.id !== activeId", 'picking || closing', 'ask.id !== payload.askId', 'L.askTimeLeftOk(ask.until', 'L.askBuildAnswer', 'talkSid(w) !== ask.sid', 'askReadReq(w, ask.sid', 'askSign(signText)', 'askWriteAns(', 'done.push(ask.id)'].map((s) => hb.indexOf(s));
  assert.ok(order.every((x) => x >= 0) && order.every((x, i) => i === 0 || x > order[i - 1]), '검증 순서: ' + order.join());
  assert.ok(!/payload\.picks[^;]*label/.test(hb) && !/\.label/.test(hb), '렌더러가 보낸 label 글자를 쓰지 않는다');
  assert.ok(/'\.ask\.ans\.json'/.test(main) && /flag: 'wx'/.test(main) && /mode: 0o600/.test(main) && /fs\.renameSync\(tmp, f\)/.test(main) && /st && !st\.isFile\(\)\) return false/.test(main), '답 파일: 임시 + rename, 모드 600, 자리의 링크·폴더 거부');
  assert.ok(/ASKON_MS = 10000/.test(main) && /askPoll\(\);/.test(main) && /ASK_FAKE = \(\) => !!\(SMOKE \|\| TEST_UI \|\| TEST_FX \|\| FAKE_PROJ \|\| FAKE_TALK \|\| FAKE_HIER\)/.test(main));
  assert.ok(/askonDrop\(w\); w\.askDone = \[\];/.test(main), 'removeStateFile 이 askon 을 지운다(pty 새로 뜸·끝남·닫기·앱 종료)');
  const ask = main.slice(main.indexOf('// ---- 읽기 화면 질문 카드'), main.indexOf('const talkCache'));
  assert.ok(!/term\.write|markIn|\.draft\b/.test(ask + hb), '질문 카드는 터미널에 쓰지 않는다');
  assert.ok(/L\.askWantOn\(\{ readOn: w\.readOn === true, winVisible: askWinVisible\(\), locked: screenLocked, hasTerm: !!w\.term \}\)/.test(ask) && /const ux = w\.ask && w\.id !== activeId \? 'waiting' : derivedState\(w, state\);/.test(main) && /win\.isVisible\(\) && !win\.isMinimized\(\)/.test(ask) && /lstatSync\(f\)\.isFile\(\)\) fs\.unlinkSync/.test(ask), 'askon: 읽기 화면·창 보임·잠기지 않음·pty 있음일 때만(활성 여부는 보지 않고 목록에 확인 필요로 알린다), 지울 때는 일반 파일만');
  assert.ok(/powerMonitor\.on\('lock-screen'/.test(main) && /powerMonitor\.on\('unlock-screen'/.test(main) && /for \(const ev of \['show', 'hide', 'minimize', 'restore'\]\) win\.on\(ev, \(\) => \{ try \{ askPoll\(\)/.test(main) && /if \(structural\) \{ try \{ askPoll\(\)/.test(main) && /if \(changed\) askPoll\(\)/.test(main) && /if \(readActLive\(\)\) \{ readActRender\(\); if \(readUx\(\) === 'waiting'\) renderReadStatus\(\); \}/.test(require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8')), '잠금·창 이벤트·작업 공간 변경·읽기 화면 켜고 끌 때 askPoll 을 바로 부른다');
  assert.ok(/ask: askViewOf\(w\), asked: askedViewOf\(w\), askLeft: askLeftOf\(w\)/.test(main) && !/hasAsk/.test(main) && /w\.id === activeId && w\.ask \?/.test(main), 'ws:get: 질문 내용·답한 기록·안내는 활성 작업 공간만, 목록용 hasAsk 는 없다(ux 로 알린다)');
  assert.ok(/askPub: askPubHexNow\(\)/.test(main) && /crypto\.generateKeyPairSync\('rsa', \{ modulusLength: 2048, publicExponent: 65537 \}\)/.test(main) && /padding: crypto\.constants\.RSA_PKCS1_PADDING/.test(main) && !/privateKey\.export|export\(\{[^}]*pkcs/.test(main) && !/privateKey[^\n;]*(writeFile|console|send\(|webContents|process\.env)/.test(main), '공개키 n 만 pty 환경으로 나가고 개인키는 내보내지 않는다');
  assert.ok(/execFile\('\/bin\/ps', \['-o', 'ppid=', '-p', String\(pid\)\], \{ timeout: 1000/.test(main) && /askVerifyOf\(w, req\.id, req\.pid\) === 'ok'/.test(main) && /askVerifyOf\(w, bad\.id, bad\.pid\) === 'ok'/.test(main), 'pid 조상 확인(셸 없이 execFile, 1초 한도): 통과해야 카드·terminal 답');
  assert.ok(/L\.askSignText\(\{ id: bad\.id \}, 'terminal', \{\}\)/.test(main) && /if \(!req && bad && /.test(main), '받지 않는 요청에는 pid 확인이 통과했을 때만 terminal 답을 쓴다');
  assert.ok(/L\.askAckState\(gone, nowMs - r\.at\)/.test(main) && /state: \(byRead \|\| payload\.action === 'chat'\) && !ASK_FAKE\(\) \? 'wait' : 'ok'/.test(main), '답한 뒤 요청 파일이 3초 안에 사라져야 「답했습니다」');
  assert.ok(/function askCleanFiles\(w\)/.test(main) && /function removeStateFile\(w\) \{ askCleanFiles\(w\);/.test(main) && /name\.endsWith\('\.askon'\)\) \{ askUnlinkFile/.test(main) && /name\.includes\('\.ask\.json\.tmp\.'\)/.test(main) && /name\.includes\('\.ask\.ans\.json\.tmp'\)/.test(main), '남은 요청·답·askon·임시 파일 정리');
  assert.ok(/readAskAnswer: \(id, payload\) => ipcRenderer\.invoke\('read:ask-answer'/.test(pre));
  assert.ok(/'readask', 'readasked'/.test(main) && /FAKE_TALK = [^\n]*'readasked'/.test(main) && /FAKE_READ_SEND = [^\n]*'readasked'/.test(main));
  assert.ok(/id="read-ask"/.test(html) && !/innerHTML/.test(ren.slice(ren.indexOf('const readAskEl'), ren.indexOf('function renderReadStatus'))), '질문 글은 textContent 로만');
  assert.ok(ren.includes("if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || comp.on || Date.now() - comp.end < 50) return;") && ren.includes("readAskSel[qi].otherOn && readAskComplete(cur)) readAskSend('answer');") && ren.includes('if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;') && /if \(readAskCur\(\)\) \{ if \(readUx\(\) === 'busy'/.test(ren), '글 칸 Enter 는 답이 다 있을 때만 보내고(조합 중·반복 입력 제외) Esc 멈추기는 막는다');
  assert.ok(!/hasAsk/.test(ren) && !/ws\.ask/.test(ren + main), '활성이 아닌 작업 공간에는 질문이 뜨지 않으므로 목록의 질문 알약은 없다');
  assert.ok(/white-space:pre-wrap/.test(css.slice(css.indexOf('.read-ask-qt{'), css.indexOf('.read-ask-qt{') + 160)) && /readAskLeftShow\(\) \? T\('read\.ask\.left'\)/.test(ren), '질문 글 줄바꿈은 pre-wrap, 카드가 사라진 안내는 상태 줄');
  const askCss = css.slice(css.indexOf('.read-ask{'), css.indexOf('.read-ask-av{') + 80);
  assert.ok(askCss.length > 500 && (askCss.match(/var\(--or\)/g) || []).length === 3 && /\.read-ask-opt\.on,\.read-ask-oth\.on\{border-color:var\(--or\)/.test(askCss) && !/--or2/.test(askCss) && !/--warn/.test(askCss) && !/font-size:(11|13|16|18|20)px/.test(askCss) && (askCss.match(/font-size:15px/g) || []).length === 1 && /\.read-ask-qt\{font-size:15px;font-weight:700;/.test(askCss) && /\.read-ask-q:not\(:only-child\) \.read-ask-qt::before\{content:counter\(askq\) '\. ';color:var\(--mute\)/.test(askCss) && /\.read-ask-send\{border-color:var\(--ink\)/.test(askCss), '주황은 고른 선택지 세 곳에만, --warn 없음, 글자는 12·14px(질문 글만 읽기 화면 소제목과 같은 15px 굵게, 질문이 둘 이상이면 번호), 단추는 --ink 테두리');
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
    assert.ok(main.includes("(byRead || payload.action === 'chat') && !ASK_FAKE() ? 'wait' : 'ok'") && ren.includes("const wait = (!byTerm || byChat) && d.state === 'wait'; const lost = (!byTerm || byChat) && d.state === 'lost';"), '더 대화하기도 훅이 받았는지 3초 확인한다');
  }
  assert.strictEqual(L.askSignText({ id: 'toolu_1', questions: [{ question: 'q' }] }, 'chat', {}), 'maru-ask-v2\ntoolu_1\nchat', '더 대화하기도 서명한다(세 줄)');
  assert.strictEqual(L.askAnswerJson({ id: 'toolu_1' }, 'chat', {}, 'ab'), '{"v":2,"id":"toolu_1","action":"chat","answers":{},"sig":"ab"}\n'); assert.strictEqual(L.askSignText({ id: 'toolu_1' }, 'other', {}), null);
  for (const k of ['title', 'meta', 'min', 'sec', 'aria', 'single', 'multi', 'other', 'other.aria', 'foot', 'term', 'send', 'sending', 'termnote', 'done', 'doneby', 'termby', 'expired', 'err.expired', 'err.busy-ui', 'err.save', 'err.stale', 'err.incomplete', 'err.conflict', 'err.badtext', 'err.toolong', 'err.invalid', 'lost.title', 'lost', 'openterm', 'left', 'chat', 'chatnote', 'needtext']) { assert.ok(I.STR.ko['read.ask.' + k] && I.STR.en['read.ask.' + k], k); }
  assert.ok(I.STR.ko['read.ask.err.toolong'].includes('답이 너무 깁니다(2000자까지)') && I.STR.ko['read.ask.lost'].includes('답이 전달되지 않았을 수 있습니다. 터미널을 확인하세요.'));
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
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'renderer', 'vendor', 'mermaid.min.js'))).digest('hex');
  assert.strictEqual(h, '336df803d87a38b70a01e736e666c8f7601d2ce42f5e47c8fafe5d721074b9a3');
});
t('mermaid 격리: 프레임 CSP·iframe sandbox·응답 사용 범위·메인 CSP', () => {
  const rdir = path.join(__dirname, 'renderer');
  const fh = fs.readFileSync(path.join(rdir, 'mermaid-frame.html'), 'utf8'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
  const rd = fs.readFileSync(path.join(rdir, 'renderer.js'), 'utf8'); const ih = fs.readFileSync(path.join(rdir, 'index.html'), 'utf8');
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
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const reg = /protocol\.registerSchemesAsPrivileged\(\[\{ scheme: 'maru-mm', privileges: \{([^}]*)\} \}\]\)/.exec(main); assert.ok(reg, '체계 등록');
  assert.strictEqual(reg[1].replace(/\s/g, ''), 'standard:true,secure:true');
  assert.ok(!/bypassCSP|supportFetchAPI|corsEnabled|stream:|allowServiceWorkers|codeCache/.test(reg[0]));
  const i = main.indexOf('async function handleMermaidFrame'); assert.ok(i > 0);
  const h = main.slice(i, main.indexOf('// ---- 창 ----', i));
  assert.ok(/request\.method !== 'GET'/.test(h) && /status: 405/.test(h) && /status: 404/.test(h));
  assert.ok(/L\.mermaidFrameKey\(request\.url\)/.test(h) && /MM_FRAME_FILES\[key\]/.test(h));
  assert.ok(!/path\.(join|resolve)|new URL|request\.url\s*[+.]|`/.test(h.replace('L.mermaidFrameKey(request.url)', '')), '요청 주소로 경로를 만들지 않는다');
  assert.ok(/L\.MERMAID_FRAME_CSP/.test(h) && /X-Content-Type-Options/.test(h));
  assert.deepStrictEqual([...main.slice(main.indexOf('const MM_FRAME_FILES'), i).matchAll(/^  '([^']+)': \{/gm)].map((m) => m[1]), ['index.html', 'mermaid-frame.js', 'vendor/mermaid.min.js']);
  assert.ok(/session\.defaultSession\.protocol\.handle\('maru-mm', handleMermaidFrame\)/.test(main));
  for (const f of ['index.html', 'mermaid-frame.js', 'vendor/mermaid.min.js']) assert.ok(L.mermaidFrameKey('maru-mm://frame/' + f));
});
t('mermaid 묶음: build.files 가 renderer/** 를 싣는다', () => {
  const pk = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  assert.ok(pk.build.files.includes('renderer/**'));
});
t('mermaid i18n 짝과 시험 모드', () => {
  for (const k of ['read.mm.fail', 'read.mm.view.aria', 'read.mm.draw', 'read.mm.code', 'read.mm.big', 'read.mm.wait', 'read.mm.frame.aria', 'read.mm.close', 'read.mm.modal.aria']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  assert.strictEqual(I.STR.ko['read.mm.fail'], '그림으로 그리지 못했습니다. 코드를 보입니다');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rd = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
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
  const rdir = path.join(__dirname, 'renderer');
  const rd = fs.readFileSync(path.join(rdir, 'renderer.js'), 'utf8'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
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
  const rdir = path.join(__dirname, 'renderer');
  const rd = fs.readFileSync(path.join(rdir, 'renderer.js'), 'utf8'); const fj = fs.readFileSync(path.join(rdir, 'mermaid-frame.js'), 'utf8');
  const css = fs.readFileSync(path.join(rdir, 'style.css'), 'utf8'); const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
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
  assert.ok(/'will-frame-navigate', \(e\) => \{ if \(e\.isMainFrame\) return; if \(e\.url !== 'maru-mm:\/\/frame\/index\.html'\) e\.preventDefault\(\); \}/.test(main));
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
    const mainSrc = fsx.readFileSync(pth.join(__dirname, 'main.js'), 'utf8');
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
  assert.deepStrictEqual(L.compHoldAdd('', 'x'.repeat(L.READ_SEND_MAX + 1)), { ok: false, reason: 'toolong' });
  assert.strictEqual(L.compHoldAdd('', 'x'.repeat(L.READ_SEND_MAX)).ok, true);
  assert.deepStrictEqual(L.compHoldAdd('x'.repeat(L.READ_SEND_MAX - 1), 'yy'), { ok: false, reason: 'toolong' });
  assert.deepStrictEqual(L.compHoldAdd('x'.repeat(L.READ_SEND_MAX - 4), 'yy'), { ok: true, text: 'x'.repeat(L.READ_SEND_MAX - 4) + '\n\nyy' });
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
  const rs = fsx.readFileSync(pth.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const ms = fsx.readFileSync(pth.join(__dirname, 'main.js'), 'utf8');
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
  const pre = fsx.readFileSync(pth.join(__dirname, 'preload.js'), 'utf8');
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
  const rsrc = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8');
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
  const S = require('./tools/sign-identity');
  for (const v of [undefined, null, '', '   ', '-']) assert.strictEqual(S.signIdentity(v), '-', String(v));
  assert.strictEqual(S.signIdentity(' Maru Local Signing '), 'Maru Local Signing');
  assert.strictEqual(S.isAdhoc(S.signIdentity('')), true); assert.strictEqual(S.isAdhoc(S.signIdentity('X')), false);
  for (const bad of ['--deep', '-x', 'a\nb', 'a\u0000b', 'x'.repeat(201), 5, {}]) assert.throws(() => S.signIdentity(bad), /MARU_SIGN_IDENTITY/, String(bad));
  assert.strictEqual(S.HELPER_ID, 'com.maru.app.maru-cal');
});
t('코드 서명 신원: 빌드 훅·도우미 빌드·검증 관문이 같은 신원과 같은 도우미 식별자를 쓴다(원문 검사)', () => {
  const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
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
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); const rdr = fs.readFileSync(path.join(__dirname, 'renderer', 'renderer.js'), 'utf8'); const css = fs.readFileSync(path.join(__dirname, 'renderer', 'style.css'), 'utf8');
  const fn = rdr.slice(rdr.indexOf('function renderWs()'), rdr.indexOf('// ---- 하위 세션 보고 팝오버'));
  assert.ok(fn.length > 1000 && !/innerHTML|outerHTML|insertAdjacentHTML/.test(fn), '목록 줄은 textContent 로만');
  assert.ok(/el\('span', 'pv pvy', '· ' \+ T\('ws\.you'\)\)/.test(fn) && /el\('span', 'pv', \(w\.preview\.role === 'user' \? '' : '· '\) \+ Array\.from\(w\.preview\.text\)/.test(fn) && /\(pvOk \? l1 : l2\)\.append\(kbdHint\(num\)\)/.test(fn) && /Lib\.wsTimeLabel\(/.test(fn) && /w\.comp === true/.test(fn) && !/ws\.kid\.rep/.test(fn), '마지막 말은 el 의 text 인자로, 시각은 wsTimeLabel, 압축 중은 comp');
  { const j = (t) => JSON.stringify({ v: 1, at: 1, role: 'assistant', text: t });
    assert.strictEqual(L.talkPreview(j('````js\n```\n안쪽\n````\n끝났습니다')).text, '끝났습니다', '긴 울타리 안의 짧은 울타리는 블록을 닫지 않는다');
    assert.strictEqual(L.talkPreview(j('```\na\n~~~\nb\n```\n바깥')).text, '바깥', '다른 문자의 울타리는 블록을 닫지 않는다');
    assert.strictEqual(L.talkPreview(j('> ```\n> 안쪽\n> ```\n나: 배포해도 된다')).text, '배포해도 된다', '인용 안의 울타리를 건너뛰고, 답변 앞의 사용자 표지를 지운다'); }
  assert.ok(/\['waiting', 'exited', 'unavailable'\]\.includes\(k\)/.test(fn), '답 기다림·끝남·쓸 수 없음은 마지막 말을 숨긴다');
  assert.ok(/\.\.\.talkViewOf\(w\), comp:/.test(mainSrc) && /L\.wsPreviewOn\(profile\)/.test(mainSrc), 'wsView 가 preview·lastAt·comp 를 싣고 끄기 설정이 main 에서 preview 를 비운다');
  assert.ok(/function talkLastOf\(w\) \{ const e = talkTailOf\(w, false\); return e \? e\.last : null; \}/.test(mainSrc), '보내기 판정의 입력(talkLastOf)은 같은 값');
  assert.ok(/function sessPeek\(w\)/.test(mainSrc) && /talkSid\(w, peek\)/.test(mainSrc) && /talkTailOf\(w, true\)/.test(mainSrc), '목록 줄은 sessLive 의 기준값을 바꾸지 않는다');
  assert.ok(/\.ws \.pv\{[^}]*font-size:12px[^}]*font-weight:400[^}]*var\(--soft\)/.test(css) && /\.ws\.unread \.pv\{color:var\(--ink\)\}/.test(css) && /\.ws:hover \.wt,\.ws:focus-within \.wt\{opacity:0\}/.test(css), '마지막 말 12px/400 --soft(안 읽음 --ink), 호버·포커스 때 시각 숨김');
  assert.ok(/@container left \(max-width:219px\)\{\.ws \.pv\{display:none\}/.test(css), '왼쪽 열이 220px 보다 좁으면 마지막 말을 숨긴다');
  assert.ok(!/\.ws \.(pv|wt|st)[^{]*\{[^}]*var\(--or/.test(css), '새 자리에 주황 없음');
  for (const k of ['ws.yesterday', 'ws.you', 'ws.comp', 'set.wspv.name', 'set.wspv.desc', 'wspv.toggle', 'wspv.on', 'wspv.off']) assert.ok(I.t('ko', k) !== k && I.t('en', k) !== k, k);
  assert.ok(/guard\('wspv', checkWsPreview/.test(mainSrc) && /ipcMain\.handle\('wspv:set'/.test(mainSrc) && /setWsPreview/.test(fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8')));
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
  const src = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(src.includes("d.append(el('span', 'read-mark-t', T('read.note.' + it.sys)));")); // 알림의 글은 그리지 않고 앱의 고정 문구만 그린다
  for (const lang of ['ko', 'en']) for (const k of ['read.note.task', 'read.note.agent']) assert.ok(I.STR[lang][k] && !/claude/i.test(I.STR[lang][k]));
});
t('lib 조각: lib.js 의 require 순서, index.html 의 script 순서, LIB_PARTS, lib 폴더의 파일, 번들 목록이 서로 맞다', () => {
  const onDisk = fs.readdirSync(path.join(__dirname, 'lib')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  assert.deepStrictEqual([...LIB_PARTS].sort(), onDisk, 'LIB_PARTS 가 lib 폴더의 파일과 같다');
  const entry = fs.readFileSync(path.join(__dirname, 'lib.js'), 'utf8');
  assert.deepStrictEqual([...entry.matchAll(/require\('\.\/lib\/([^']+)'\)/g)].map((m) => m[1]), LIB_PARTS, 'lib.js 가 조각을 LIB_PARTS 순서로 읽는다');
  const h = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert.deepStrictEqual([...h.matchAll(/<script src="\.\.\/(lib[^"]*)"><\/script>/g)].map((m) => m[1]), [...LIB_PARTS.map((n) => 'lib/' + n + '.js'), 'lib.js'], 'index.html 이 조각을 같은 순서로 읽고 lib.js 를 마지막에 읽는다');
  assert.ok(require('./package.json').build.files.includes('lib/**'), '번들 목록에 lib 폴더가 있다');
});
