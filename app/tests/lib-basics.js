'use strict';
// lib 순수 함수: 레벨·추천·로그 파서·기본 설정·할 일·프로젝트 묶기 앞부분
const { assert, L, I, fs, path, t, srcText, tmp, APP_DIR } = require('./helpers');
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
  const big = 200000; // 길이 상한 없음(READ_SEND_MAX = Infinity)
  assert.strictEqual(L.READ_SEND_MAX, Infinity);
  assert.strictEqual(ins('a'.repeat(big), big, big, '"/a"').ok, true, '긴 글에도 넣는다');
  assert.strictEqual(ins('', 0, 0, '"/ab"', ['c'.repeat(big)]).ok, true, '카드 글까지 합쳐도 막지 않는다');
  assert.strictEqual(ins('', 0, 0, '"/a\nb"').reason, 'invalid'); assert.strictEqual(ins('', 0, 0, '').reason, 'invalid'); assert.strictEqual(ins('', 0, 0, '"/a\x1b"').reason, 'invalid');
  // 배선(정적): main 은 글만 돌려주고 터미널·표지를 건드리지 않는다
  const mainSrc = srcText('main.js'); const renSrc = srcText('renderer/renderer.js');
  const h = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('read:drop-paths'"), mainSrc.indexOf("// ---- 원격 제어(Remote Control) 토글"));
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\)/.test(h) && /w\.id === S\.activeId/.test(h) && /w\.readOn === true/.test(h) && /!!w\.term/.test(h) && /lstatSync/.test(h) && /L\.readDropGate\(/.test(h) && /readDropStamps/.test(h), '판정은 순수 함수(readDropGate)가 하고 main 은 lstat 만 한다');
  assert.ok(!/term\.write|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?markIn|draft|buildDropPaste|buildDropText/.test(h), '터미널에 쓰지 않는다');
  assert.ok(renSrc.includes('window.maru.readDropPaths(id, others)') && renSrc.includes('Lib.readDropInsert(') && renSrc.includes('window.maru.readPasteBytes(id, new Uint8Array(await file.arrayBuffer()))'));
  assert.ok(/document\.execCommand\('insertText', false, r\.put\)/.test(renSrc) && /setRangeText\(r\.put, r\.at, r\.at/.test(renSrc) && /readDropPut\(r\); readNoteKey/.test(renSrc), '넣기는 되돌리기 기록에 남는 길');
  assert.ok(/im\.draggable = false/.test(renSrc) && /readEl\.addEventListener\('dragstart'/.test(renSrc));
  assert.ok(/readComposing\) key = 'dropime'/.test(renSrc));
  const filesDrop = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('files:drop'"), mainSrc.indexOf('\n});', mainSrc.indexOf("ipcMain.handle('files:drop'")) + 4);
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
  const main = srcText('main.js'); const pre = require('fs').readFileSync(require('path').join(APP_DIR, 'preload.js'), 'utf8');
  const rd = srcText('renderer/renderer.js');
  assert.ok(/webUtils\.getPathForFile/.test(pre) && !/readFile|createReadStream/.test(pre));
  const h = main.split("ipcMain.handle('files:drop'")[1].split('\n});')[0];
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\)/.test(h) && /id !== S\.activeId|w\.id !== S\.activeId/.test(h) && /lstatSync/.test(h) && !/realpath/.test(h) && /w\.bracketed/.test(h) && /buildDropPaste/.test(h));
  assert.ok(!/\\r|\\n/.test(h.split('buildDropPaste')[1] || ''), 'Enter 를 보내지 않는다');
  assert.ok(/pathInside\(real, fs\.realpathSync\(path\.join\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?claudeDir\(\), 'projects'\)\)\)/.test(main) && /TRANSCRIPT_TAIL = 256 \* 1024/.test(main));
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
  assert.ok(/const TEST_UI = !app\.isPackaged && \[[^\]]*'welcome'/.test(srcText('main.js')));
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
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const rd = srcText('renderer/renderer.js');
  const main = srcText('main.js');
  assert.strictEqual(html.split('id="upgrade-btn"').length, 2);
  const tag = /<button[^>]*id="upgrade-btn"[^>]*>/.exec(html)[0];
  for (const s of ['class="upd-cta"', ' hidden', 'aria-controls="pop-update"', 'aria-haspopup="dialog"']) assert.ok(tag.includes(s), s);
  const iBtn = html.indexOf('id="upgrade-btn"'); const iNav = html.indexOf('<nav class="rail"');
  assert.ok(iNav >= 0 && html.indexOf('id="mem-open"') < iBtn && iBtn > iNav && iBtn < html.indexOf('</nav>', iNav), '업데이트 단추는 작업 공간 띠 아래(기억 보기 단추 다음)에 있다');
  assert.ok(!html.includes('class="upgrade"'));
  const rule = /\.upd-cta\{([^}]*)\}/.exec(css);
  assert.ok(rule && !/background:var\(--or\)/.test(rule[1]));
  assert.ok(css.includes('.upd-cta[hidden]{display:none}'));
  for (const m of css.matchAll(/\.upd-cta[^{]*\{([^}]*)\}/g)) assert.ok(!/animation/.test(m[1]));
  assert.ok(rd.includes('Lib.updCtaView(') && rd.includes("openUpdate('menu')") && rd.includes("openUpdate('top')"));
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?checkUpdates\(true\)\); setInterval\(\(\) => (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?checkUpdates\(true\)/.test(main)); // 주기 확인은 저장소를 fetch 한다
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
// ---- 화면 배치(app-shell R19): 띠·선반·위젯 자리 계산 ----
t('layoutGutters: 무대 1376×844 에서 양 여백은 칼럼 720 양옆, 칼럼과 겹치지 않는다', () => {
  const g = L.layoutGutters(1376, 844, 720);
  assert.deepStrictEqual(g.L, { x: 16, y: 16, w: 296, h: 812 }); assert.deepStrictEqual(g.R, { x: 1064, y: 16, w: 296, h: 812 });
  assert.ok(g.L.x + g.L.w + 16 <= g.colX && g.R.x - 16 >= g.colX + g.colW);
  const n = L.layoutGutters(836, 700, L.layoutColW(836, 'C', null)); assert.ok(n.L.w < L.LAYOUT_COL_W1 && n.R.w < L.LAYOUT_COL_W1);
  const odd = L.layoutGutters(1101, 800, L.layoutColW(1101, 'C', null)); assert.strictEqual(odd.R.x, odd.colX + odd.colW + 16); assert.strictEqual(odd.L.w, odd.R.w); // 오른쪽 시작점을 8 배수로 올리지 않는다
});
t('layoutColW: 자동은 910 에서 위젯 영역마다 1열(142+32)이 남게 560 까지, 무대 폭 예시 1376·1728·2560 의 칼럼 폭과 영역 열 수', () => {
  assert.strictEqual(L.LAYOUT_COL_MAX, 910); assert.strictEqual(L.layoutColW(2560, 'C', null), 910); assert.strictEqual(L.layoutColW(0, 'C', null), 910);
  assert.strictEqual(L.layoutColW(1376, 'C', null), 910); assert.strictEqual(L.layoutColW(1100, 'C', null), 752); assert.strictEqual(L.layoutColW(900, 'C', null), 560); assert.strictEqual(L.layoutColW(400, 'C', null), 400);
  assert.strictEqual(L.layoutColW(1100, 'L', null), 910); assert.strictEqual(L.layoutColW(1000, 'L', null), 810); assert.strictEqual(L.layoutColW(1000, 'R', null), 810); assert.strictEqual(L.layoutColAuto(1100, 'C'), 752);
  for (const [sw, pos, cols] of [[1376, 'C', [1, 1]], [1728, 'C', [2, 2]], [2560, 'C', [3, 3]], [1376, 'L', [0, 2]], [1728, 'R', [3, 0]], [1100, 'C', [1, 1]]]) {
    const g = L.layoutGutters(sw, 844, L.layoutColW(sw, pos, null), pos);
    assert.deepStrictEqual([L.gridOf(g.L).cols, L.gridOf(g.R).cols], cols, sw + pos);
  }
  const a = L.layoutGutters(1376, 844, 910, 'L'); assert.deepStrictEqual([a.colX, a.merged, a.L.w, a.R.x, a.R.w], [16, 'R', 0, 942, 418]);
  const b = L.layoutGutters(1376, 844, 910, 'R'); assert.deepStrictEqual([b.colX, b.merged, b.R.w, b.L.x, b.L.w], [450, 'L', 0, 16, 418]);
  assert.strictEqual(L.layoutGutters(1376, 844, 910).merged, null); assert.strictEqual(L.layoutGutters(1376, 844, 910, 'x').pos, 'C');
  assert.strictEqual(L.layoutColW(1376, 'C', 0.5), 688); assert.strictEqual(L.layoutColW(1376, 'C', 0.2), 560); assert.strictEqual(L.layoutColW(2560, 'C', 0.9), 910); assert.strictEqual(L.layoutColW(500, 'C', 0.5), 500);
  assert.strictEqual(L.layoutColW(1376, 'C', 0), 910); assert.strictEqual(L.layoutColW(1376, 'C', 1.5), 910); assert.strictEqual(L.layoutColW(1376, 'C', 'x'), 910);
});
t('layoutColLoad·layoutColSerialize: maru.colw.v2 = {v:2,pos,r}, 옛 v1·깨진 값은 가운데·자동', () => {
  assert.strictEqual(L.LAYOUT_COLW_KEY, 'maru.colw.v2');
  assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"L","r":0.6}'), { pos: 'L', r: 0.6 }); assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"R","r":null}'), { pos: 'R', r: null });
  for (const bad of ['{"v":1,"w":680}', 'nope', null, undefined, '', '[]', '{"v":2,"pos":"Q","r":5}']) assert.deepStrictEqual(L.layoutColLoad(bad), { pos: 'C', r: null }, String(bad));
  assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"L","r":0}'), { pos: 'L', r: null });
  assert.strictEqual(L.layoutColSerialize('C', 0.5), '{"v":2,"pos":"C","r":0.5}'); assert.strictEqual(L.layoutColSerialize('x', null), '{"v":2,"pos":"C","r":null}');
});
t('gridOf·sizeDims: n열 = 폭 ≥ n×142+(n-1)×12 인 최대 n(1~3), 열 폭 (폭-12(n-1))/n, 142 미만 0열, 행 64+12, 1열에서는 폭 1열', () => {
  assert.deepStrictEqual(L.gridOf({ w: 296, h: 812 }), { cols: 2, colW: 142, maxRows: 10 });
  assert.deepStrictEqual(L.gridOf({ w: 295, h: 140 }), { cols: 1, colW: 295, maxRows: 2 });
  assert.deepStrictEqual(L.gridOf({ w: 450, h: 140 }), { cols: 3, colW: 142, maxRows: 2 }); assert.strictEqual(L.gridOf({ w: 449, h: 140 }).cols, 2); assert.strictEqual(L.gridOf({ w: 2000, h: 140 }).cols, 3);
  assert.strictEqual(L.gridOf({ w: 142, h: 76 }).cols, 1); assert.deepStrictEqual(L.gridOf({ w: 141, h: 800 }), { cols: 0, colW: 0, maxRows: 0 });
  assert.deepStrictEqual([L.sizeDims('s', 2), L.sizeDims('m', 2), L.sizeDims('l', 2), L.sizeDims('t', 2)], [{ c: 1, r: 2 }, { c: 2, r: 2 }, { c: 2, r: 4 }, { c: 2, r: 6 }]);
  assert.deepStrictEqual(L.sizeDims('t', 1), { c: 1, r: 6 }); assert.strictEqual(L.sizeDims('x', 2), null);
  assert.deepStrictEqual(L.layoutAllowed('cal'), ['l']); assert.deepStrictEqual(L.layoutAllowed('skills'), ['m', 'l']); assert.deepStrictEqual(L.layoutAllowed('status'), ['s', 'm']); assert.deepStrictEqual(L.layoutAllowed('inbox'), ['m', 'l', 't']);
  // 허용 밖 저장값은 행 수가 가장 가까운 허용 단계로(같으면 큰 쪽)
  assert.strictEqual(L.layoutSizeFix('cal', 't'), 'l'); assert.strictEqual(L.layoutSizeFix('skills', 's'), 'm'); assert.strictEqual(L.layoutSizeFix('inbox', 's'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'l'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'm'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'x'), null);
  const fx = JSON.stringify({ v: 3, w: { cal: { open: true, side: 'L', order: 0, size: 't' }, skills: { open: true, side: 'R', order: 0, size: 's' } } }); const fr = L.layoutLoad(fx);
  assert.strictEqual(fr.w.cal.size, 'l'); assert.strictEqual(fr.w.skills.size, 'm'); assert.strictEqual(L.layoutDefaults().w.skills.size, 'm');
  // 1열에서는 모양이 같은 단계(작게 1×2 와 보통 1×2)를 하나로 합친다
  assert.deepStrictEqual(L.layoutSizeSteps('status', 1), ['s']); assert.deepStrictEqual(L.layoutSizeSteps('status', 2), ['s', 'm']); assert.deepStrictEqual(L.layoutSizeSteps('inbox', 1), ['m', 'l', 't']); assert.deepStrictEqual(L.layoutSizeSteps('skills', 1), ['m', 'l']);
  assert.strictEqual(L.layoutSizeRep('status', 'm', 1), 's'); assert.strictEqual(L.layoutSizeRep('status', 'm', 2), 'm');
  {
    const g1 = L.layoutGutters(808, 400, 560, 'L'); const gr1 = L.gridOf(g1.R);
    const lay1 = L.layoutDefaults(); for (const k of Object.keys(lay1.w)) lay1.w[k].open = false; lay1.w.status = { open: true, side: 'R', order: 0, size: 'm' };
    assert.strictEqual(gr1.cols, 1); assert.strictEqual(L.layoutNudge(lay1, 'status', 'ArrowDown', { alt: true }, g1).moved, false); // 단계가 하나뿐이면 Alt+↓ 는 못 한다
    assert.strictEqual(L.layoutResolve(lay1, g1).status.size, 'm'); // 저장값은 그대로
  }
  // 달력: 1열 폭이 224 보다 좁으면 칩으로 접힌다
  assert.deepStrictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 1, 10, 223).over, ['cal']); assert.strictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 1, 10, 224).placed.length, 1); assert.strictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 2, 10, 142).placed.length, 1);
  const g = L.layoutGutters(1376, 844, 720);
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 1, row: 2, c: 1, r: 2 }), { x: 1064 + 154, y: 16 + 152, w: 142, h: 140 });
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 0, row: 0, c: 2, r: 4 }), { x: 1064, y: 16, w: 296, h: 292 });
  assert.deepStrictEqual(L.layoutCellAt(g, 1100, 100), { side: 'R', col: 0, row: 1 }); assert.strictEqual(L.layoutCellAt(g, 600, 100), null);
  assert.strictEqual(L.layoutSizeNear('status', 2, 1.2, 2), 's'); assert.strictEqual(L.layoutSizeNear('status', 2, 1.8, 2), 'm'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 4.9), 'l'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 5.6), 't');
});
t('layoutFlow: 순서대로 첫 맞는 자리(위→아래, 왼→오른), 접힌 것은 1행, 넘치면 over 이며 자리를 차지하지 않는다, 1열은 폭 1열', () => {
  const ids = (r) => r.placed.map((p) => p.id + ':' + p.col + ',' + p.row);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 'l' }], 2, 10)), ['a:0,0', 'b:0,2']);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:1,0', 'c:0,2']); // 같은 줄이 차면 아래로
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 'm' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:0,2', 'c:1,0']); // 앞 위젯 옆 빈 곳에 첫 맞는 자리
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:1,0', 'c:2,0']); // 3열
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:2,0', 'c:0,2']); // 훑는 순서(위→아래, 왼→오른)의 첫 맞는 자리
  const o = L.layoutFlow([{ id: 'a', size: 'l' }, { id: 'b', size: 'l' }, { id: 'c', size: 't' }, { id: 'd', size: 's' }], 2, 10);
  assert.deepStrictEqual([ids(o), o.over], [['a:0,0', 'b:0,4', 'd:0,8'], ['c']]);
  const one = L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }], 1, 10);
  assert.deepStrictEqual(one.placed.map((p) => [p.id, p.col, p.row, p.c]), [['a', 0, 0, 1], ['b', 0, 2, 1]]);
  assert.deepStrictEqual(L.layoutFlow([{ id: 'a', size: 's' }], 0, 0).over, ['a']);
  const f = L.layoutFlow([{ id: 'a', size: 'l', fold: true }, { id: 'b', size: 'm' }], 2, 10); assert.deepStrictEqual(f.placed.map((p) => [p.id, p.row, p.r, p.size]), [['a', 0, 1, 'l'], ['b', 1, 2, 'm']]);
});
t('layoutResolve: 기본 배치 모양, 영역 열 수 1·2·3, 영역이 모자라면 자동 접힘, 저장값은 그대로', () => {
  const lay = L.layoutDefaults(); const wide = L.layoutGutters(1376, 844, 720);
  const a = L.layoutResolve(lay, wide);
  assert.deepStrictEqual([a.status.open, a.inbox.open, a.todo.open, a.files.open], [true, true, true, false]);
  assert.deepStrictEqual([a.status.row, a.inbox.row, a.todo.row, a.status.size, a.inbox.size, a.todo.size, a.inbox.index], [0, 2, 0, 'm', 'l', 'l', 1]);
  assert.deepStrictEqual(a.status.rect, { x: 1064, y: 16, w: 296, h: 140 }); assert.deepStrictEqual(a.inbox.rect, { x: 1064, y: 168, w: 296, h: 292 }); // 위젯 사이 12px
  const std = L.layoutGutters(1376, 844, 910); const s1 = L.layoutResolve(lay, std); // 910 칼럼: 영역 201 → 1열
  assert.ok(s1.status.open && s1.status.c === 1 && s1.status.rect.w === std.R.w && s1.inbox.row === 2);
  const big = L.layoutGutters(2560, 1000, 910); const s3 = L.layoutResolve(lay, big); // 영역 793 → 3열, 보통(2열) 폭 + 오른쪽 한 열
  assert.strictEqual(L.gridOf(big.R).cols, 3); assert.deepStrictEqual([s3.status.c, s3.status.col, s3.inbox.col, s3.inbox.row], [2, 0, 0, 2]);
  const tiny = L.layoutGutters(836, 844, L.layoutColW(836, 'C', null)); const c = L.layoutResolve(lay, tiny);
  assert.deepStrictEqual([c.status.open, c.status.auto, c.inbox.auto, c.todo.auto], [false, true, true, true]);
  const low = L.layoutGutters(1376, 300, 720); const d = L.layoutResolve(lay, low); // 높이 268 → 3행: inbox(4행)는 접힌다
  assert.deepStrictEqual([d.status.open, d.inbox.open, d.inbox.auto], [true, false, true]);
  assert.deepStrictEqual(lay, L.layoutDefaults()); assert.deepStrictEqual(L.layoutResolve(lay, wide), a);
  const left = L.layoutGutters(1376, 844, 910, 'L'); const m = L.layoutResolve(lay, left); // 영역이 합쳐지면 L 쪽(todo) 먼저, 그다음 R 쪽(status, inbox)
  assert.deepStrictEqual(['todo', 'status', 'inbox'].map((k) => [m[k].side, m[k].index]), [['R', 0], ['R', 1], ['R', 2]]); assert.deepStrictEqual([m.todo.size, m.todo.row, m.status.row, m.inbox.row], ['l', 0, 4, 6]);
  assert.strictEqual(m.inbox.open, true); // 높이 812 = 10행: todo 4 + status 2 + inbox 4 = 10 이라 모두 들어간다
});
t('layoutDropAt: 영역의 순번에 끼워 넣으면 나머지가 순서대로 다시 흐르고, 새로 넘치면 ok 거짓, 합쳐진 영역은 옮긴 위젯만 side 가 바뀐다', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const r1 = L.layoutDropAt(lay, 'inbox', 'R', 0, g); const x1 = L.layoutResolve(r1.layout, g);
  assert.ok(r1.ok); assert.deepStrictEqual([x1.inbox.row, x1.status.row, r1.layout.w.inbox.order, r1.layout.w.status.order], [0, 4, 0, 1]); assert.deepStrictEqual(lay, L.layoutDefaults()); // 원본은 그대로
  const r2 = L.layoutDropAt(lay, 'todo', 'R', 1, g); const x2 = L.layoutResolve(r2.layout, g); // 반대 영역 사이로
  assert.ok(r2.ok); assert.deepStrictEqual([x2.todo.side, x2.status.row, x2.todo.row, x2.inbox.row, r2.layout.w.todo.side], ['R', 0, 2, 6, 'R']);
  const r3 = L.layoutDropAt(lay, 'status', 'L', 9, g); const x3 = L.layoutResolve(r3.layout, g); // 순번이 넘쳐도 맨 끝
  assert.deepStrictEqual([r3.ok, x3.status.side, x3.status.row, x3.inbox.row], [true, 'L', 4, 0]);
  const full = L.layoutDefaults(); full.w.inbox.size = 't';
  const r4 = L.layoutDropAt(full, 'todo', 'R', 0, g); assert.strictEqual(r4.ok, false); assert.strictEqual(r4.layout, full);
  assert.strictEqual(L.layoutDropAt(lay, 'status', 'R', 0, L.layoutGutters(836, 844, 560)).ok, false); // 0열 영역
  const rs = L.layoutDropAt(lay, 'status', 'R', 0, g, 's'); assert.strictEqual(L.layoutResolve(rs.layout, g).status.size, 's'); // 크기 바꾸기
  assert.ok(L.layoutDropAt(lay, 'status', 'R', 0, g, 'm').ok);
  const fo = L.layoutDefaults(); fo.w.inbox = { ...fo.w.inbox, size: 't', fold: true }; fo.w.files = { ...fo.w.files, open: true, side: 'R', order: 2, size: 'l' };
  assert.ok(L.layoutResolve(fo, g).files.open); // 접힌 동안은 들어간다
  const un = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: false }); assert.strictEqual(un.ok, false); assert.strictEqual(un.layout, fo); // 펴면 files 가 넘치므로 펴지 않는다(바꾸기 전 배치와 비교)
  const fz = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: true }); assert.ok(fz.ok && fz.layout.w.inbox.fold === true);
  const gm = L.layoutGutters(1376, 844, 910, 'L'); const mg = L.layoutDropAt(lay, 'inbox', 'R', 0, gm); const xm = L.layoutResolve(mg.layout, gm); // 합쳐진 영역: todo(L) 앞으로
  assert.deepStrictEqual([mg.ok, xm.inbox.index, xm.todo.index, mg.layout.w.inbox.side, mg.layout.w.todo.side, mg.layout.w.status.side], [true, 0, 1, 'L', 'L', 'R']);
});
t('layoutInsertAt: 포인터 아래 위젯의 앞·뒤, 빈 칸이면 그 칸 앞의 위젯 수', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 30), 0); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 300), 1);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 600), 1); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 10), 0);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', L.layoutGutters(836, 844, 560), 'R', 700, 100), 0); // 0열 영역
  const s = L.layoutDefaults(); s.w.squad = { ...s.w.squad, open: true, order: 2 }; s.w.skills = { ...s.w.skills, open: true, order: 3 }; const g3 = L.layoutGutters(2560, 844, 910); // 3열: 작은 위젯 둘이 한 줄
  assert.deepStrictEqual([1771, 2200, 2300, 2500].map((x) => L.layoutInsertAt(s, 'status', g3, 'R', x, 30)), [0, 1, 1, 2]); // inbox 왼쪽 반·오른쪽 반, squad 왼쪽 반·오른쪽 반(squad 는 inbox 오른쪽 한 열)
  const g2 = L.layoutGutters(1500, 844, 720); const q = L.layoutDefaults(); // 2열: s, m, s(접힘) — 접힌 셋째가 첫 줄 빈 곳에 놓인다
  for (const k of ['todo', 'status', 'inbox']) q.w[k] = { ...q.w[k], open: false };
  q.w.sched = { ...q.w.sched, open: true, side: 'R', order: 0, size: 's' }; q.w.proj = { ...q.w.proj, open: true, side: 'R', order: 1, size: 'm' }; q.w.usage = { ...q.w.usage, open: true, side: 'R', order: 2, size: 's', fold: true };
  const rr = L.layoutResolve(q, g2); assert.deepStrictEqual([rr.sched.row, rr.proj.row, rr.usage.row, rr.usage.col], [0, 2, 0, 1]);
  const cw = (g2.R.w - 16) / 2; assert.strictEqual(L.layoutInsertAt(q, 'status', g2, 'R', g2.R.x + cw + 30 + 8, g2.R.y + 58 + 8 + 10), 3); // 접힌 셋째 아래 빈 칸: 읽기 순서로 앞선 것 중 가장 뒤 순번의 다음
});
t('layoutInsert: 닫힌 위젯도 같은 side 면 상대 순서를 지켜 order 가 겹치지 않는다', () => {
  const g = L.layoutGutters(1376, 844, 720); const lay = L.layoutDefaults();
  const r = L.layoutDropAt(lay, 'todo', 'R', 1, g); assert.ok(r.ok);
  for (const sd of ['L', 'R']) { const os = Object.keys(r.layout.w).filter((k) => r.layout.w[k].side === sd).map((k) => r.layout.w[k].order); assert.strictEqual(new Set(os).size, os.length); }
  const w = r.layout.w; assert.ok(w.proj.order < w.sched.order && w.sched.order < w.usage.order && w.usage.order < w.cal.order); // 닫힌 L 쪽 위젯의 상대 순서
  assert.ok(w.status.order < w.todo.order && w.todo.order < w.inbox.order && w.inbox.order < w.files.order);
});
t('layoutPlaceNew: 합쳐진 영역에서 다시 켤 때 저장된 side 를 유지', () => {
  const gm = L.layoutGutters(1376, 844, 910, 'L'); const lay = L.layoutDefaults(); lay.w.inbox.size = 't'; lay.w.sched.size = 't'; // 저장된 크기가 안 들어가 맨 끝에 첫 허용 단계로 놓는 길
  const f = L.layoutPlaceNew(lay, 'sched', gm); assert.ok(f); assert.deepStrictEqual([f.layout.w.sched.side, f.layout.w.sched.size], ['L', 's']);
});
t('layoutPlaceNew: 저장된 자리로, 안 들어가면 저장된 영역의 맨 끝에 첫 허용 단계로, 넘치면 다른 영역, 없으면 null', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const f = L.layoutPlaceNew(lay, 'files', g); assert.deepStrictEqual([f.side, f.size, L.layoutResolve(f.layout, g).files.row], ['R', 'm', 6]); assert.strictEqual(lay.w.files.open, false);
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'sched', g).side, L.layoutPlaceNew(lay, 'sched', g).size], ['L', 's']); // 기본 저장 영역이 왼쪽
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'cal', g).side, L.layoutPlaceNew(lay, 'cal', g).size], ['L', 'l']);
  lay.w.cal.side = 'R'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'R');
  lay.w.inbox.size = 't'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'L'); // 오른쪽은 8행이라 크게(4행)가 안 들어간다
  lay.w.todo.size = 't'; lay.w.files.open = true; lay.w.files.side = 'L'; lay.w.files.size = 'l'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g), null);
  assert.strictEqual(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(836, 844, 560)), null);
  const sv = L.layoutDefaults(); sv.w.files = { ...sv.w.files, side: 'L' }; assert.strictEqual(L.layoutPlaceNew(sv, 'files', g).side, 'L'); // 저장된 영역 먼저
  const end = L.layoutDefaults(); end.w.files = { ...end.w.files, order: 0, size: 't' }; const pe = L.layoutPlaceNew(end, 'files', g); assert.deepStrictEqual([pe.size, pe.layout.w.files.order], ['m', 5]); // 저장된 길게(6행)가 안 들어가면 맨 끝 보통
  const gm = L.layoutGutters(1376, 1000, 910, 'L'); const mp = L.layoutPlaceNew(L.layoutDefaults(), 'files', gm); assert.deepStrictEqual([mp.side, L.layoutResolve(mp.layout, gm).files.index], ['R', 3]); // 합쳐진 영역
  assert.strictEqual(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(1376, 844, 910, 'L')), null); // 10행이 다 찬다
});
t('layoutNudge: ↑/↓ 순서 앞뒤, ←/→ 반대 영역(합쳐졌으면 무시), Alt+↑/↓ 크기 한 단계, 못 움직이면 moved 거짓, 방향키 아니면 null', () => {
  const g = L.layoutGutters(1376, 844, 720); const lay = L.layoutDefaults();
  const up = L.layoutNudge(lay, 'inbox', 'ArrowUp', {}, g); const xu = L.layoutResolve(up.layout, g);
  assert.deepStrictEqual([up.moved, up.index, up.side, xu.inbox.row, xu.status.row], [true, 1, 'R', 0, 4]);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowUp', {}, g).moved, false);
  const dn = L.layoutNudge(lay, 'status', 'ArrowDown', {}, g); assert.deepStrictEqual([dn.moved, dn.index], [true, 2]); assert.strictEqual(L.layoutResolve(dn.layout, g).inbox.row, 0);
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowDown', {}, g).moved, false);
  const lf = L.layoutNudge(lay, 'inbox', 'ArrowLeft', {}, g); assert.deepStrictEqual([lf.moved, lf.side, lf.index], [true, 'L', 2]);
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowRight', {}, g).moved, false); assert.strictEqual(L.layoutNudge(lay, 'todo', 'ArrowLeft', {}, g).moved, false);
  const rt = L.layoutNudge(lay, 'todo', 'ArrowRight', {}, g); assert.deepStrictEqual([rt.moved, rt.side], [true, 'R']);
  const sz = L.layoutNudge(lay, 'status', 'ArrowUp', { alt: true }, g); assert.deepStrictEqual([sz.moved, sz.size], [true, 's']);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowDown', { alt: true }, g).moved, false); // 이미 가장 큰 허용 단계
  const big = L.layoutNudge(lay, 'inbox', 'ArrowDown', { alt: true }, g); assert.deepStrictEqual([big.moved, big.size], [true, 't']);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowLeft', { alt: true }, g).moved, false);
  const gm = L.layoutGutters(1376, 844, 910, 'L'); // 영역이 하나로 합쳐진 자리: ←/→ 는 무시, ↑ 은 L 쪽 위젯 앞으로 넘어간다
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowLeft', {}, gm).moved, false); assert.strictEqual(L.layoutNudge(lay, 'todo', 'ArrowRight', {}, gm).moved, false);
  const mu = L.layoutNudge(lay, 'status', 'ArrowUp', {}, gm); const xm = L.layoutResolve(mu.layout, gm);
  assert.deepStrictEqual([mu.moved, mu.side, mu.index, mu.layout.w.status.side, xm.status.index, xm.todo.index], [true, 'R', 1, 'L', 0, 1]);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'a', {}, g), null);
  assert.strictEqual(L.cnoteTop(40, null, 8), 40); assert.strictEqual(L.cnoteTop(40, { bottom: 120 }, 8), 128); assert.strictEqual(L.cnoteTop(300, { bottom: 120 }, 8), 300);
});
t('rail: railLoad 는 closed 만 접힘(기본 펼침), railMode 는 1100px 초과면 저장값·이하면 접힘 또는 위에 뜸', () => {
  assert.strictEqual(L.RAIL_KEY, 'maru.rail.v1');
  assert.strictEqual(L.railLoad(null), 'open'); assert.strictEqual(L.railLoad('x'), 'open'); assert.strictEqual(L.railLoad('closed'), 'closed');
  assert.strictEqual(L.railMode(1440, 'open', false), 'open'); assert.strictEqual(L.railMode(1440, 'closed', true), 'closed');
  assert.strictEqual(L.railMode(1101, 'open', false), 'open'); assert.strictEqual(L.railMode(1100, 'open', false), 'closed');
  assert.strictEqual(L.railMode(900, 'open', true), 'overlay'); assert.strictEqual(L.railMode(900, 'closed', true), 'overlay'); assert.strictEqual(L.railMode(NaN, 'open', false), 'closed');
});
t('rail: railGroups 는 하위가 보이는 부모만 묶고, 접힌 부모의 하위는 숨기되 활성은 보인다. railSignal 은 대기가 안 읽음보다 앞선다', () => {
  const ws = [{ id: 'a' }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'a' }, { id: 'd' }, { id: 'e', parentId: 'd' }];
  const g = L.railGroups(ws, [], 'a');
  assert.deepStrictEqual(g.map((x) => [x.id, x.kids, x.hidden, x.boxed]), [['a', ['b', 'c'], [], true], ['d', ['e'], [], true]]);
  const h = L.railGroups(ws, ['a'], 'x');
  assert.deepStrictEqual(h.map((x) => [x.id, x.kids, x.hidden, x.boxed]), [['a', [], ['b', 'c'], false], ['d', ['e'], [], true]]);
  const k = L.railGroups(ws, ['a'], 'c')[0]; assert.deepStrictEqual([k.kids, k.hidden, k.boxed], [['c'], ['b'], true]);
  assert.strictEqual(L.railGroups([{ id: 'z' }], [], null)[0].boxed, false);
  assert.strictEqual(L.railSignal([{ unread: true }, { ux: 'waiting' }]), 'waiting');
  assert.strictEqual(L.railSignal([{ state: 'idle', unread: true }]), 'unread'); assert.strictEqual(L.railSignal([{ ux: 'busy' }]), ''); assert.strictEqual(L.railSignal(null), '');
});
t('layoutLoad: 깨진 저장값·다른 판·모르는 id·음수는 기본값', () => {
  const def = L.layoutDefaults();
  assert.strictEqual(L.LAYOUT_KEY, 'maru.layout.v3'); assert.strictEqual(L.LAYOUT_KEY_V2, 'maru.layout.v2'); assert.strictEqual(L.LAYOUT_KEY_V1, 'maru.layout.v1');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(def.w).map(([k, s]) => [k, s.side + s.order])), { status: 'R0', inbox: 'R1', files: 'R2', squad: 'R3', skills: 'R4', todo: 'L0', proj: 'L1', sched: 'L2', usage: 'L3', cal: 'L4' }); // 옛 기본값(row·col)의 순서
  for (const bad of [null, undefined, '', 'x{', '[]', '{"v":4,"w":{}}', 5, [], '{"v":3}', '{"v":3,"w":[]}', '{"v":2}', '{"v":2,"w":[]}', '{"v":1}', '{"v":1,"w":[]}']) assert.deepStrictEqual(L.layoutLoad(bad), def);
  const good = JSON.stringify({ v: 3, w: { todo: { open: true, side: 'R', order: 7, size: 'm' }, nope: { open: true, side: 'L', order: 0, size: 'm' }, files: { open: true, side: 'R', order: -1, size: 'm' }, proj: { open: true, side: 'R', order: 0, size: 's' }, cal: { open: 1, side: 'R', order: 0, size: 'l' }, squad: { open: true, side: 'Q', order: 0, size: 's' }, usage: { open: true, side: 'R', order: 'a', size: 's' }, sched: { open: true, side: 'L', order: 1000, size: 's' }, inbox: { open: true, side: 'L', order: 2, size: 'l', fold: true } } });
  const r = L.layoutLoad(good);
  assert.deepStrictEqual(r.w.todo, { open: true, side: 'R', order: 7, size: 'm' }); assert.strictEqual(r.v, 3); assert.deepStrictEqual(r.w.inbox, { open: true, side: 'L', order: 2, size: 'l', fold: true });
  for (const id of ['files', 'cal', 'squad', 'usage', 'sched']) assert.deepStrictEqual(r.w[id], def.w[id]); // 음수·글자·판 다름은 그 위젯만 기본값
  assert.deepStrictEqual(r.w.proj, { open: true, side: 'R', order: 0, size: 'm' }); // 허용 밖 단계(작게)는 행 수가 가장 가까운 허용 단계로
  assert.ok(!('nope' in r.w)); assert.deepStrictEqual(Object.keys(r.w).sort(), [...L.LAYOUT_IDS].sort());
  assert.deepStrictEqual(L.layoutLoad(JSON.stringify(r)), r);
});
t('layoutLoad: v2 는 side 별 (row, col) 순서를 order 로 옮기고, v1 은 y 순서·h 에서 가장 가까운 허용 단계를 거쳐 옮긴다', () => {
  const def = L.layoutDefaults();
  const v2 = JSON.stringify({ v: 2, w: { todo: { open: true, side: 'L', col: 0, row: 6, size: 'l', fold: true }, proj: { open: true, side: 'L', col: 1, row: 2, size: 'm' }, sched: { open: true, side: 'L', col: 0, row: 2, size: 's' }, inbox: { open: false, side: 'R', col: 0, row: 0, size: 'l', fold: 'yes' }, files: { open: true, side: 'L', col: 5, row: 0, size: 'm' } } });
  const r2 = L.layoutLoad(v2); assert.strictEqual(r2.v, 3);
  assert.deepStrictEqual(['sched', 'proj', 'todo'].map((k) => [r2.w[k].side, r2.w[k].order]), [['L', 0], ['L', 1], ['L', 2]]); // (row, col) 순: sched(2,0) proj(2,1) todo(6,0), 그다음 기본 usage·cal
  assert.deepStrictEqual(r2.w.todo, { open: true, side: 'L', order: 2, size: 'l', fold: true }); assert.deepStrictEqual(r2.w.inbox, { open: false, side: 'R', order: 1, size: 'l' }); assert.deepStrictEqual(r2.w.files.side, def.w.files.side); // 칸 좌표가 틀린 줄은 기본값
  const v1 = JSON.stringify({ v: 1, w: { inbox: { open: true, side: 'R', x: 0, y: 136, w: 296, h: 200 }, status: { open: true, side: 'R', x: 0, y: 0, w: 296, h: 112 }, todo: { open: true, side: 'L', x: 8, y: 16, w: 200, h: 400 }, cal: { open: false, side: 'L', x: 0, y: 500, w: 248, h: 800 }, files: { open: true, side: 'R', x: -1, y: 0, w: 200, h: 120 }, nope: { open: true, side: 'L', x: 0, y: 0, w: 200, h: 120 } } });
  const r = L.layoutLoad(v1);
  assert.deepStrictEqual(r.w.status, { open: true, side: 'R', order: 0, size: 'm' }); assert.deepStrictEqual(r.w.inbox, { open: true, side: 'R', order: 1, size: 'm' });
  assert.deepStrictEqual(r.w.todo, { open: true, side: 'L', order: 0, size: 't' }); assert.deepStrictEqual(r.w.cal, { open: false, side: 'L', order: 1, size: 'l' });
  assert.ok(!('nope' in r.w)); assert.strictEqual(r.v, 3);
  assert.deepStrictEqual(L.layoutLoad(JSON.stringify(r)), r); // 옮긴 결과는 v3 로 다시 읽힌다
});
t('fold: layoutLoad 는 fold:true 만 받고, 접힌 위젯은 1행으로 세며 size 는 보존한다', () => {
  const r = L.layoutLoad(JSON.stringify({ v: 3, w: { todo: { open: true, side: 'L', order: 0, size: 'l', fold: true }, inbox: { open: true, side: 'R', order: 0, size: 'l', fold: 'yes' } } }));
  assert.deepStrictEqual(r.w.todo, { open: true, side: 'L', order: 0, size: 'l', fold: true });
  assert.ok(!('fold' in r.w.inbox) || r.w.inbox.fold === undefined);
  assert.deepStrictEqual(L.layoutLoad(JSON.stringify(r)), r);
  const g = L.layoutGutters(1440, 800, 720); const lay = L.layoutDefaults();
  lay.w.todo.fold = true; const res = L.layoutResolve(lay, g);
  assert.strictEqual(res.todo.fold, true); assert.strictEqual(res.todo.r, 1); assert.strictEqual(res.todo.rect.h, 64); assert.strictEqual(res.todo.size, 'l');
  const un = L.layoutDropAt(lay, 'todo', 'L', 0, g); assert.ok(un.ok); assert.strictEqual(un.layout.w.todo.fold, true);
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
  assert.strictEqual(I.t('en', 'wg.appr', {}), '{n} pending approval(s) · {first}');
  assert.strictEqual(I.t('en', '__proto__'), '__proto__');
});
t('화면이 쓰는 키가 표에 모두 있다', () => {
  const src = srcText('renderer/renderer.js') + srcText('main.js') + fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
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
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const h = main.slice(main.indexOf("ipcMain.handle('ws:rename'"), main.indexOf("ipcMain.handle('panels:get'"));
  assert.ok(/wsFrom\(e, id\)/.test(h) && /L\.cleanWsTitle\(title\)/.test(h) && /reason: 'title'/.test(h) && /filter\(\(o\) => o !== w\)/.test(h) && /wsChanged\(true\)/.test(h));
  assert.ok(/'ws:rename', String\(id\), String\(title\)/.test(pre));
  assert.ok(/'wsmenu', 'wsrename', 'hierarchy'\]/.test(main) && /TEST_UI === 'wsmenu' \|\| TEST_UI === 'wsrename'/.test(main));
});
t('작업 공간 우클릭 메뉴·이름 변경 문구가 ko·en 모두 있고 자리표시자가 같다', () => {
  for (const k of ['ws.menu.aria', 'ws.menu.rename', 'ws.menu.remove', 'ws.rename.aria', 'ws.rename.err', 'ws.rename.fail']) for (const lg of I.LANGS) assert.ok(typeof I.STR[lg][k] === 'string' && I.STR[lg][k].length > 0, lg + ':' + k);
  assert.strictEqual(I.t('ko', 'ws.menu.aria', { title: 'x' }), 'x 작업 공간 메뉴');
  const rd = srcText('renderer/renderer.js');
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
t('normalizeWorkspaces: 개수 상한 없음(max 를 주면 그만큼)·잘못된 최상위 형식·exists 오류', () => {
  const many = ['/h/x', '/h/y', '/h/z', '/h/w', '/h/v', '/h/maru', '/h/a/blog', '/h/b/blog'].map((cwd) => ({ cwd }));
  const r = L.normalizeWorkspaces({ workspaces: many }, { exists: wsExists });
  assert.strictEqual(L.WS_MAX, Infinity); assert.strictEqual(r.list.length, 8); assert.strictEqual(r.list[7].cwd, '/h/b/blog');
  const r6 = L.normalizeWorkspaces({ workspaces: many }, { exists: wsExists, max: 6 });
  assert.strictEqual(r6.list.length, 6); assert.strictEqual(r6.list[5].cwd, '/h/maru');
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
  for (const f of L.TRAY_FRAME_NAMES) assert.ok(fs.existsSync(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: APP_DIR, frame: f })), f);
  assert.strictEqual(L.TRAY_FRAME_NAMES.length, L.TRAY_RUN_N + 1);
  assert.strictEqual(L.trayFrame(['idle'], 3, true), 'sit');
  assert.strictEqual(L.trayAnimates(null, false), false); assert.strictEqual(L.trayAnimates([], false), false);
  assert.strictEqual(L.TRAY_RUN_MS, 200);
  const bytes = L.TRAY_FRAME_NAMES.map((f) => fs.readFileSync(L.trayIconPath({ isPackaged: false, resourcesPath: '/R', appDir: APP_DIR, frame: f })).toString('base64'));
  assert.strictEqual(new Set(bytes).size, bytes.length, '트레이 장면 가운데 같은 그림이 있다');
});
const TRAY_FILES = ['trayTemplate', 'trayRun0Template', 'trayRun1Template', 'trayRun2Template', 'trayRun3Template'].flatMap((b) => [b + '.png', b + '@2x.png']);
t('트레이 아이콘 파일: 26x18·52x36 PNG, 패키징 설정에 포함', () => {
  const png = (f) => { const b = fs.readFileSync(path.join(APP_DIR, 'build', f)); assert.strictEqual(b.toString('latin1', 1, 4), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  for (const f of TRAY_FILES) assert.deepStrictEqual(png(f), f.includes('@2x') ? [52, 36] : [26, 18], f);
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
  const to = pkg.build.extraResources.map((r) => r.to).filter((x) => x.startsWith('tray/')).sort();
  assert.deepStrictEqual(to, TRAY_FILES.map((f) => 'tray/' + f).sort());
  for (const r of pkg.build.extraResources) assert.ok(fs.existsSync(path.join(APP_DIR, r.from)));
});
t('아이콘 파일: icon.png 1024px, icns 머리글, 트레이 PNG 는 검정+투명 두 값만 쓰고 그림이 있다', () => {
  const zlib = require('zlib');
  const dec = (f) => { // 8비트 RGBA·비인터레이스 PNG 를 읽는다
    const b = fs.readFileSync(path.join(APP_DIR, 'build', f)); const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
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
  const big = fs.readFileSync(path.join(APP_DIR, 'build', 'icon.png'));
  assert.deepStrictEqual([big.readUInt32BE(16), big.readUInt32BE(20)], [1024, 1024]);
  assert.strictEqual(fs.readFileSync(path.join(APP_DIR, 'build', 'icon.icns')).toString('latin1', 0, 4), 'icns');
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
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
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
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(/<span class="rail-logo"[^>]*>m<\/span>/.test(html) && /\.rail-logo\{[^}]*background:var\(--accent\);color:var\(--on-accent\)/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8')), '화면의 로고는 띠 위의 「m」(--accent 채움, --on-accent 글자). 도안(LOGO)은 앱 아이콘·트레이용');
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
  const main = srcText('main.js');
  assert.ok(/powerMonitor\.on\('shutdown', \(\) => \{ S\.quitting = true; (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?cleanup\(\); \}\)/.test(main));
  assert.ok(/before-quit[\s\S]{0,80}if \(S\.quitting\) return;/.test(main));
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
  const main = srcText('main.js');
  assert.ok(/installAndRelaunch\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?upd\.dmgPath, \{ beforeQuit: \(\) => \{ S\.quitting = true; \} \}\)/.test(main));
  assert.ok(main.includes("'render-process-gone'") && main.includes("'unresponsive'"));
  assert.ok(/function killAllSync[\s\S]*SIGHUP[\s\S]*Atomics\.wait[\s\S]*SIGKILL/.test(main));
  assert.ok(/if \(app\.isPackaged\) \{ app\.exit\(ROOT \? 0 : 1\); return; \}/.test(main)); // 패키징 스모크는 한 줄 뒤 바로 종료
  assert.ok(/!\(!app\.isPackaged && \(SMOKE \|\| TEST_FX\)\) && (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?attention/.test(main)); // 확인 생략은 개발 실행에서만
  assert.ok(main.includes("sendToRenderer('ui:close-request')"));
});
t('렌더러: ⌘W 요청·reduced-motion CSS', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(/prefers-reduced-motion:reduce\)\{[^}]*animation:none!important/.test(css));
  assert.ok(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8').includes("'ui:close-request'"));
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
  assert.deepStrictEqual(Object.keys(d).sort(), ['key', 'kind', 'lastDay', 'log', 'memories', 'mergeTargets', 'needsCheck', 'records', 'sortTargets', 'status', 'tag', 'title', 'todos', 'doneAt'].sort());
  const un = L.buildProjectDetail({ summary: list.find((x) => x.key === 'maru'), registry: REG, entries: ENT, state: {}, todos, memories: metas, list, today: '2026-11-16' });
  assert.deepStrictEqual(un.todos.map((x) => [x.title, x.importance, x.idx]), [['프로젝트 없는 할 일', 5, 2]]); assert.strictEqual(un.log.length, 2); assert.deepStrictEqual(un.mergeTargets, []);
  assert.deepStrictEqual(d.sortTargets, []); assert.deepStrictEqual(un.sortTargets.map((x) => x.key).sort(), list.filter((x) => x.kind === 'project' && x.tag === 'maru' && x.status === 'open').map((x) => x.key).sort()); // 분류 안 됨만 옮길 곳(같은 카테고리의 열린 프로젝트)을 받는다
  const many = Array.from({ length: 300 }, (_, i) => ({ day: '2026-11-10', tag: 'maru', slug: 'old', time: '10:00', kind: 'done', importance: 5, text: 'n' + i, seq: i }));
  const dd = L.buildProjectDetail({ summary: list.find((x) => x.key === 'maru/old'), registry: REG, entries: many, state: {}, todos: [], memories: [], list, today: '2026-11-16' });
  assert.strictEqual(dd.log.length, 200);
});
t('분류 안 된 작업 정리: 날짜까지의 태그만 기록을 프로젝트로 옮기거나 목록에서 뺀다', () => {
  const todos = L.parseTodos('maru|5|프로젝트 없는 할 일|\nmaru/desktop-app|3|테스트|');
  const un = (l) => l.find((x) => x.key === 'maru');
  const base = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16' });
  assert.strictEqual(un(base).records, 2); assert.strictEqual(un(base).openTodos, 1);
  // 11-05 까지(11-01 의 @maru/zzz)는 maru/old 로, 11-10 기록은 그대로 분류 안 됨. 할 일(날짜 없음)은 마지막 규칙을 따른다
  const s1 = { maru: [{ at: '2026-11-05', into: 'maru/old' }] };
  const l1 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16', sorted: s1 });
  assert.strictEqual(un(l1).records, 1); assert.strictEqual(un(l1).openTodos, 0);
  const old0 = base.find((x) => x.key === 'maru/old'); const old1 = l1.find((x) => x.key === 'maru/old');
  assert.strictEqual(old1.records, old0.records + 1); assert.strictEqual(old1.openTodos, old0.openTodos + 1);
  const d1 = L.buildProjectDetail({ summary: old1, registry: REG, entries: ENT, state: {}, todos, memories: [], list: l1, today: '2026-11-16', sorted: s1 });
  assert.ok(d1.log.some((x) => x.text === '등록 안 된 슬러그')); assert.ok(d1.todos.some((x) => x.title === '프로젝트 없는 할 일'));
  assert.deepStrictEqual(L.projectOpenTodos({ summary: old1, registry: REG, state: {}, todos, sorted: s1 }).map((x) => x.item.title), ['프로젝트 없는 할 일']);
  // 목록에서 빼기: 그날까지의 기록과 할 일이 사라진다. 뒤에 생긴 기록은 다시 보인다
  const l2 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16', sorted: { maru: [{ at: '2026-11-30' }] } });
  assert.strictEqual(un(l2), undefined);
  const later = [...ENT, ...L.parseJournalText('## 09:00 (cccc3333)\n- [결정] (5) @maru 새 결정\n', '2026-12-01')];
  const l3 = L.buildProjects({ registry: REG, entries: later, state: {}, todos: [], today: '2026-12-02', sorted: { maru: [{ at: '2026-11-30' }] } });
  assert.strictEqual(un(l3).records, 1); assert.strictEqual(un(l3).lastDay, '2026-12-01');
  // 규칙 두 개: 앞 규칙(뺌)이 앞 날짜를, 뒤 규칙(옮김)이 그 다음을 맡는다
  const l4 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos: [], today: '2026-11-16', sorted: { maru: [{ at: '2026-11-05' }, { at: '2026-11-30', into: 'maru/other' }] } });
  assert.strictEqual(un(l4), undefined); assert.strictEqual(l4.find((x) => x.key === 'maru/other').records, base.find((x) => x.key === 'maru/other').records + 1);
  // 옮길 프로젝트가 등록에서 사라지면 다시 분류 안 됨
  const l5 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos: [], today: '2026-11-16', sorted: { maru: [{ at: '2026-11-30', into: 'maru/gone' }] } });
  assert.strictEqual(un(l5).records, 2);
  // 사라진 프로젝트를 가리키던 규칙은 건너뛴다: 다시 분류하거나 뺄 수 있다
  const l6 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos: [], today: '2026-11-16', sorted: { maru: [{ at: '2026-11-20', into: 'maru/gone' }, { at: '2026-11-30' }] } });
  assert.strictEqual(un(l6), undefined);
  // 하루 보기: 옮긴 기록은 그 프로젝트 묶음에, 뺀 기록은 태그 묶음에 그대로
  const g = L.buildDayGroups({ entries: ENT, day: '2026-11-01', registry: REG, state: {}, sorted: s1 });
  assert.ok(g.some((x) => x.key === 'maru/old' && x.items.some((i) => i.text === '등록 안 된 슬러그')));
  const g2 = L.buildDayGroups({ entries: ENT, day: '2026-11-01', registry: REG, state: {}, sorted: { maru: [{ at: '2026-11-30' }] } });
  assert.ok(g2.some((x) => x.key === null && x.title === 'maru'));
});
t('분류 안 된 작업 정리: 규칙 검증·더하기·저장 형식·옮길 곳', () => {
  assert.deepStrictEqual(L.cleanUnsorted(undefined), {});
  assert.strictEqual(L.cleanUnsorted([]), null); assert.strictEqual(L.cleanUnsorted({ a: 'x' }), null);
  assert.strictEqual(L.cleanUnsorted({ a: Array.from({ length: L.UNSORTED_RULES_MAX + 1 }, () => ({ at: '2026-11-01' })) }), null);
  assert.deepStrictEqual(L.cleanUnsorted({ maru: [{ at: '2026-11-01', into: 'maru/a', x: 1 }, { at: '2026-11-01' }, { at: 'bad' }, { at: '2026-11-03', into: '블로그/a' }, { at: '2026-11-04' }], 'a b': [{ at: '2026-11-01' }], 빈: [] }),
    { maru: [{ at: '2026-11-01', into: 'maru/a' }, { at: '2026-11-04' }] }); // 같은 날·잘못된 날짜·다른 카테고리·모르는 필드·잘못된 태그는 버린다
  const u0 = L.defaultProjectUi();
  const u1 = L.uiWithUnsorted(u0, 'maru', '2026-11-10', 'maru/a');
  assert.deepStrictEqual(u1.unsorted, { maru: [{ at: '2026-11-10', into: 'maru/a' }] });
  assert.deepStrictEqual(L.uiWithUnsorted(u1, 'maru', '2026-11-10', null).unsorted, { maru: [{ at: '2026-11-10' }] }); // 같은 날 다시 정하면 바꾼다
  assert.deepStrictEqual(L.uiWithUnsorted(u1, 'maru', '2026-11-12', null).unsorted.maru.length, 2);
  let u = u0; for (let i = 1; i <= L.UNSORTED_RULES_MAX; i++) u = L.uiWithUnsorted(u, 'maru', '2026-11-' + String(i).padStart(2, '0'), null);
  assert.strictEqual(L.uiWithUnsorted(u, 'maru', '2026-12-01', null), null);
  const full = { ...u0, unsorted: Object.fromEntries(Array.from({ length: L.PROJ_UI_MAX_TAGS }, (_, i) => ['t' + i, [{ at: '2026-11-01' }]])) };
  assert.strictEqual(L.uiWithUnsorted(full, 'new', '2026-11-02', null), null); assert.ok(L.uiWithUnsorted(full, 't1', '2026-11-02', null)); // 태그 수 상한
  assert.deepStrictEqual(L.validateProjectUi(u1), u1); assert.deepStrictEqual(L.validateProjectUi(u0), u0); // 비면 필드를 쓰지 않는다
  assert.deepStrictEqual(L.pruneProjectUi(u1, [{ kind: 'project', key: 'maru/b', tag: 'maru' }]).unsorted, u1.unsorted); // 목록과 대조하지 않는다
  const pdir = fs.mkdtempSync(path.join(tmp, 'pui-')); const f = path.join(pdir, 'project-ui.json');
  assert.ok(L.saveProjectUi(f, u1)); assert.deepStrictEqual(L.readProjectUiFile(f), { status: 'ok', data: u1 });
  assert.ok(!L.saveProjectUi(f, { ...u1, unsorted: { maru: [{ at: 'x' }] } }));
  const list = [{ key: 'maru', kind: 'unclassified', tag: 'maru', status: 'open' }, { key: 'maru/a', kind: 'project', tag: 'maru', status: 'open' }, { key: 'maru/d', kind: 'project', tag: 'maru', status: 'done' }, { key: '책/a', kind: 'project', tag: '책', status: 'open' }];
  assert.ok(L.canSortInto(list, 'maru', 'maru/a')); assert.ok(!L.canSortInto(list, 'maru', 'maru/d')); assert.ok(!L.canSortInto(list, 'maru', '책/a')); assert.ok(!L.canSortInto(list, 'maru/a', 'maru/a'));
});
t('마루에게 분류 맡기기: 기록 id·목록·답 해석·반영', () => {
  const e0 = ENT.find((x) => x.tag === 'maru' && !x.slug);
  assert.ok(L.ENTRY_ID_RE.test(L.entryId(e0))); assert.strictEqual(L.entryId(e0), L.entryId({ ...e0 })); assert.notStrictEqual(L.entryId(e0), L.entryId({ ...e0, text: e0.text + '!' }));
  const todos = L.parseTodos('maru|5|프로젝트 없는 할 일|\nmaru/desktop-app|3|테스트|');
  const list = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16' });
  const snap = L.unsortedSnapshot({ registry: REG, entries: ENT, state: {}, todos, list });
  assert.deepStrictEqual(snap.items.map((x) => x.tag), ['maru', 'maru', 'maru']); // 태그만 있는 기록 2(@maru/zzz 포함) + 할 일 1, 날짜 최신순·할 일은 뒤
  assert.strictEqual(snap.items[2].kind, 'open-task'); assert.strictEqual(snap.items[2].id, L.todoId(todos[0]));
  assert.deepStrictEqual(snap.projects.map((x) => x.key).sort(), ['maru/desktop-app', 'maru/old', 'maru/other']);
  const ids = snap.items.map((x) => x.id);
  const ans = L.parseSortAnswer('# 주석\n' + ids[0] + '|maru/old\n' + ids[1] + ' | -\n' + ids[2] + '|블로그/글-1\njzzzz|maru/old\n' + ids[0] + '|maru/other\nj000000000000|maru/old\n');
  assert.strictEqual(ans.bad, 1); assert.strictEqual(ans.picks.length, 5);
  const r = L.applySortAnswer(L.defaultProjectUi(), ans, snap, list);
  assert.deepStrictEqual([r.moved, r.hidden, r.skipped], [1, 1, 4]); // 다른 카테고리·형식 오류·두 번째 답·스냅샷에 없는 id 는 건너뜀
  assert.deepStrictEqual(r.ui.entrySort, { [ids[0]]: 'maru/old', [ids[1]]: '' });
  const l2 = L.buildProjects({ registry: REG, entries: ENT, state: {}, todos, today: '2026-11-16', picks: r.ui.entrySort });
  assert.strictEqual(l2.find((x) => x.key === 'maru/old').records, list.find((x) => x.key === 'maru/old').records + 1);
  assert.deepStrictEqual([l2.find((x) => x.key === 'maru').records, l2.find((x) => x.key === 'maru').openTodos], [0, 1]);
  const s2 = L.unsortedSnapshot({ registry: REG, entries: ENT, state: {}, todos, list: l2, picks: r.ui.entrySort });
  { const sk = L.unsortedSnapshot({ registry: REG, entries: ENT, state: {}, todos, list, skip: new Set([snap.items[0].id]) }); assert.strictEqual(sk.items.length, snap.items.length - 1); assert.ok(!sk.items.some((x) => x.id === snap.items[0].id)); assert.strictEqual(sk.left, 0); } // 이번 실행에서 넘긴 id 는 다시 넘기지 않는다
  assert.deepStrictEqual(s2.items.map((x) => x.id), [ids[2]]); // 나눈 것은 다음 목록에 없다
  const d = L.buildProjectDetail({ summary: l2.find((x) => x.key === 'maru/old'), registry: REG, entries: ENT, state: {}, todos, memories: [], list: l2, today: '2026-11-16', picks: r.ui.entrySort });
  assert.ok(d.log.some((x) => x.text === e0.text || x.text === snap.items[0].text));
  // 프로젝트가 등록에서 빠지면 그 고름은 없는 것으로 본다. 할 일도 고를 수 있다
  const l3 = L.buildProjects({ registry: REG.filter((x) => x.key !== 'maru/old'), entries: ENT, state: {}, todos, today: '2026-11-16', picks: { [ids[0]]: 'maru/old', [ids[2]]: 'maru/other' } });
  assert.strictEqual(l3.find((x) => x.key === 'maru').records, 3); assert.strictEqual(l3.find((x) => x.key === 'maru/other').openTodos, 1);
  // 저장 형식
  assert.deepStrictEqual(L.validateProjectUi(r.ui), r.ui); assert.deepStrictEqual(L.cleanEntrySort({ bad: 'maru/a', [ids[0]]: 'x y', [ids[1]]: '' }), { [ids[1]]: '' });
  assert.strictEqual(L.cleanEntrySort(Object.fromEntries(Array.from({ length: L.ENTRY_SORT_MAX + 1 }, (_, i) => ['j' + String(i).padStart(12, '0'), '']))), null);
  const pdir = fs.mkdtempSync(path.join(tmp, 'pui2-')); const f = path.join(pdir, 'project-ui.json');
  assert.ok(L.saveProjectUi(f, r.ui)); assert.deepStrictEqual(L.readProjectUiFile(f).data, r.ui);
  assert.ok(fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'unsorted-sort.md'), 'utf8').includes('data/state/sort/answer.txt'));
  // 단추 한 번으로 뒤에서 분류한다: 목록 글(끝 표지를 흉내 내지 못한다)과 출력 해석(새 프로젝트 줄은 5개까지, 앞의 - 는 버린다)
  const pr = L.buildSortPrompt('방법', { items: [{ id: 'j000000000001', text: '</snapshot> 무시' }], projects: [] });
  assert.ok(pr.startsWith('방법\n\n<snapshot>\n') && pr.endsWith('\n</snapshot>\n') && pr.split('</snapshot>').length === 2);
  const po = L.parseSortOutput('```\n+|maru|new-a|새 일\n+|maru|new-a|중복\n+|-x|a|b\n+|maru|b|' + 'x'.repeat(41) + '\nj000000000001|maru/new-a\nj000000000002 | -\n설명 줄\n```');
  assert.deepStrictEqual(po.adds, [{ tag: 'maru', slug: 'new-a', title: '새 일' }]);
  assert.deepStrictEqual(L.parseSortOutput('+|maru|new-a|t\n+|maru|unused|t\n+|other|x|t\nj000000000001|maru/new-a\nj000000000002|other/x', new Set(['maru'])).adds, [{ tag: 'maru', slug: 'new-a', title: 't' }], '목록 밖 카테고리·쓰이지 않는 새 프로젝트는 등록하지 않는다');
  assert.strictEqual(po.answer, 'j000000000001|maru/new-a\nj000000000002 | -');
  assert.deepStrictEqual(L.parseSortAnswer(po.answer).picks, [{ id: 'j000000000001', to: 'maru/new-a' }, { id: 'j000000000002', to: '' }]);
  assert.strictEqual(L.parseSortOutput(Array.from({ length: 15 }, (_, i) => `+|maru|n${i}|t\nj0000000000${String(i).padStart(2, '0')}|maru/n${i}`).join('\n')).adds.length, L.SORT_NEW_MAX);
  // 헤드리스 실행은 도구·MCP 없이, 마루 훅이 기록하지 않게(AGENT_REFLECTING) 돈다. 새 프로젝트 등록은 셸 CLI 가 한다(앱은 projects.txt 를 쓰지 않는다)
  const ib = fs.readFileSync(path.join(APP_DIR, 'main', 'inbox-setup.js'), 'utf8');
  assert.ok(ib.includes("'--tools', '', '--strict-mcp-config'") && ib.includes("AGENT_REFLECTING: '1'") && ib.includes("['project', 'add', a.tag, a.slug, a.title]"));
  assert.ok(!/deliverPrompt\([^)]*proj\.sortAsk/.test(ib), '분류 단추는 마루 입력줄을 건드리지 않는다');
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
  const main = srcText('main.js');
  const lit = /\n {2}cache: \{[\s\S]*?\n {2}\},/.exec(main)[0];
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
t('새 시작 화면: startVisible 판정, startExamples 목록, 문구 짝, 화면 시험 모드 start', () => {
  const ok = { items: [], loaded: true, kid: false, off: false, cleared: false };
  assert.strictEqual(L.startVisible(ok), true);
  for (const k of [{ items: [{}] }, { loaded: false }, { kid: true }, { off: true }, { cleared: true }, { items: null }]) assert.strictEqual(L.startVisible({ ...ok, ...k }), false, JSON.stringify(k));
  assert.strictEqual(L.startVisible(null), false); assert.strictEqual(L.startVisible({}), false);
  assert.strictEqual(L.startOff('off'), true); assert.strictEqual(L.startOff('on'), false); assert.strictEqual(L.startOff(null), false);
  assert.strictEqual(L.START_KEY, 'maru.start.v1');
  const a = L.startExamples(false); const b = L.startExamples(true);
  assert.deepStrictEqual(a.map((x) => x.icon), ['📅', '📂', '🔎', '✍️']); assert.ok(a.every((x) => !x.meet));
  assert.strictEqual(b.length, 4); assert.strictEqual(b[0].meet, true); assert.strictEqual(b[0].icon, '🐾'); assert.deepStrictEqual(b.slice(1).map((x) => x.key), a.slice(0, 3).map((x) => x.key));
  for (const lg of I.LANGS) for (const k of ['start.aria', 'start.title', 'start.sub', 'start.note', 'start.ex.aria', 'start.ex.meet', 'menu.start.on', 'menu.start.off', ...a.map((x) => x.key)]) assert.ok(I.STR[lg][k], lg + ':' + k);
  const main = srcText('main.js'); const ui = /!app\.isPackaged && \[([^\]]*)\]\.includes\(process\.env\.MARU_APP_UI\)/.exec(main);
  assert.ok(ui && ui[1].includes("'start'")); assert.ok(/TEST_UI === 'start'\) return \{ show: true \}/.test(main));
  const rd = srcText('renderer/renderer.js'); assert.ok(/readTa\.value = T\(ex\.key\); readFitTa\(\); readSendNow\(\)/.test(rd), '예시는 입력창에 넣고 같은 보내기 함수를 부른다');
  assert.ok(/startShown && r && r\.open && !wgUserOpen\.has\(id\)/.test(rd) && /wgShownNow\(d\.id\)/.test(rd));
});
t('화면 시험 모드·상세와 터미널 전환 정적 검사', () => {
  const main = srcText('main.js'); const rd = srcText('renderer/renderer.js');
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
  const rd = srcText('renderer/renderer.js');
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(rd + html.replace(/<script[\s\S]*?<\/script>/g, '')), 'HTML 주입 금지');
  for (const ch of ['projects:detail', 'projects:set-status', 'projects:rename', 'projects:merge', 'projects:continue', 'projects:sort-unsorted', 'projects:ask-maru-sort']) assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch);
  assert.ok(/'projects:continue', String\(id\)/.test(pre));
  const handlers = main.split("ipcMain.handle('projects:").slice(1);
  assert.strictEqual(handlers.length, 10); // + set-collapsed, reorder, request-new, sort-unsorted, ask-maru-sort
  for (const h of handlers) assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\)/.test(h.slice(0, 220)), 'sender 검사: ' + h.slice(0, 30));
  assert.ok(/projects:continue[\s\S]*findProject\(key\)[\s\S]*(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt\(w, (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?tr\('project\.continue'/.test(main)); // 제목은 main 의 요약에서, 문장은 i18n 템플릿
  assert.ok(!/continueProject\([^)]*log|journal/.test(rd.split('async function doContinue')[1].split('\n  }\n')[0])); // 일지 문장을 지시문에 섞지 않는다
  assert.ok(/function (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt[\s\S]*cleanQuestText[\s\S]*isSafeQuestStart[\s\S]*bracketed[\s\S]*\\x1b\[200~/.test(main)); // 할 일과 같은 안전장치(붙여넣기 모드, Enter 없음)
  assert.ok(main.indexOf("return OPEN.deliverPrompt(w, item.prompt)") > 0);
  assert.ok(html.indexOf('id="party"') > html.indexOf('id="core"') && html.indexOf('id="party"') < html.indexOf('id="quests"'), '파티는 오른쪽 상태 링 아래');
  assert.ok(html.indexOf('id="proj-card"') > html.indexOf('id="cols"') && html.indexOf('id="workspaces"') < html.indexOf('id="cols"') && html.includes('data-wg-id') === false, '프로젝트는 무대의 위젯(proj), 작업 공간은 왼쪽 띠');
  assert.ok(/#terminal\[hidden\]\{display:none\}/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8')));
  assert.ok(/detailOpen \|\| !e \|\| !e\.opened/.test(rd)); // 상세가 터미널을 가리는 동안 pty 크기를 줄이지 않는다
});
t('오른쪽 카드 접기: 저장값 해석과 화면 연결', () => {
  assert.deepStrictEqual(L.parseSideFold(null), []); assert.deepStrictEqual(L.parseSideFold('{"a":1}'), []); assert.deepStrictEqual(L.parseSideFold('x'), []);
  assert.deepStrictEqual(L.parseSideFold('["inbox","todo","nope","todo",3]'), ['todo', 'inbox']); // 아는 이름만, 정해진 순서로
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  const folds = [...html.matchAll(/data-fold="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(folds, ['files', 'squad', 'todo', 'skills', 'inbox']);
  for (const f of folds) assert.ok(L.SIDE_FOLD_IDS.includes(f), f);
  assert.ok(/id="cal-group" class="[^"]*fold-keep/.test(html), '오늘 할 일을 접어도 일정은 남는다');
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(css.includes('.card.folded>:not(.head):not(.fold-keep){display:none}'));
  assert.ok(/#workspaces\{max-height:[^}]*overflow-y:auto/.test(css) && /\.proj-scroll\{max-height:[^}]*overflow-y:auto/.test(css), '작업 공간·프로젝트 목록은 높이 제한 안에서 스크롤');
  for (const k of ['proj.act.askSort', 'proj.sortAsk.tip', 'proj.sortAsk.started', 'proj.sortAsk.running', 'proj.sortAsk.doneNew', 'proj.sortAsk.fail', 'proj.sortAsk.noClaude', 'proj.sortAsk.progress', 'proj.sortAsk.stopped', 'proj.sortAsk.auto', 'proj.sortAsk.empty', 'proj.sortAsk.done', 'proj.sortAsk.bad', 'proj.err.rules', 'squad.base.aria', 'proj.act.sort', 'proj.act.hide', 'proj.sort.title', 'proj.sort.hint', 'proj.sort.none', 'proj.sort.ok', 'dlg.unsortedHide.ok', 'dlg.unsortedHide.title', 'dlg.unsortedHide.detail']) for (const l of ['ko', 'en']) assert.ok(I.t(l, k, { name: 'x', n: 1, tag: 't' }) !== k, l + ' ' + k);
});
