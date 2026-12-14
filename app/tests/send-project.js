'use strict';
// Project 로 보내기(project: 줄, /send-to-project): 명령 글 만들기·파서·입력창 허용 목록·렌더러 채우기
const { assert, L, I, t, srcText } = require('./helpers');
// ---- Project 로 보내기(project: 줄, /send-to-project) ----
t('sendProjectCmd: 링크·전할 말 검사, 비밀값·명령 모양·긴 글은 만들지 않는다', () => {
  const K = L.sendProjectCmd; const LK = 'https://claude.ai/code/project/chan_013dUhU76MSj';
  assert.deepStrictEqual(K(LK, '결과를 노션에 남겨 줘'), { ok: true, cmd: '/send-to-project ' + LK + ' 결과를 노션에 남겨 줘' });
  assert.deepStrictEqual(K('', '  두 줄\n글  '), { ok: true, cmd: '/send-to-project 두 줄 글' }, '링크 없음, 한 줄로');
  for (const bad of ['http://claude.ai/code/project/chan_abcdef', 'https://claude.ai/code/project/chan_abcdef?x=1', 'https://evil.com/code/project/chan_abcdef', 'https://claude.ai/code/project/ab', 'https://claude.ai/code/project/chan_abcdef extra'])
    assert.strictEqual(K(bad, 'hi').reason, 'link', bad);
  assert.strictEqual(K('', '').reason, 'empty'); assert.strictEqual(K('', '   ').reason, 'empty'); assert.strictEqual(K('', null).reason, 'empty');
  assert.strictEqual(K('', 'x'.repeat(L.SEND_PROJECT_MSG_MAX)).ok, true); assert.strictEqual(K('', 'x'.repeat(L.SEND_PROJECT_MSG_MAX + 1)).reason, 'long');
  for (const c of ['/clear', '!rm -rf', '# 주석']) assert.strictEqual(K('', c).reason, 'cmd', c);
  for (const sec of ['sk-ant-api03-abcdefghijklmnop1234', 'ghp_' + 'a'.repeat(36), 'AKIA' + 'B'.repeat(16), 'password: hunter2xx', '토큰=abcdef123456', '-----BEGIN RSA PRIVATE KEY-----'])
    assert.strictEqual(K('', '이거 써 ' + sec).reason, 'secret', sec);
  assert.strictEqual(K('', '토큰 사용량을 줄이는 방법을 정리해 줘').ok, true, '낱말 토큰만으로는 비밀값이 아니다');
  for (const sec of ['sk_live_' + 'a'.repeat(24), 'Bearer ' + 'a1'.repeat(15), '비번은 hunter2hunter2', 'npm_' + 'x'.repeat(36)]) assert.strictEqual(K('', '이거 ' + sec).reason, 'secret', sec);
  assert.strictEqual(K('', '토큰: abcdefgh 갱신 일정 알려줘').ok, true, '숫자 없는 낱말은 값이 아니다');
  assert.strictEqual(K('', 'https://claude.ai/code/project/chan_abcdef 로 보내').reason, 'link', '링크 칸이 비면 첫머리 주소를 받지 않는다');
  assert.strictEqual(K('https://claude.ai/code/project/chan_abcdef', 'https://example.com 을 봐 줘').ok, true, '링크가 있으면 전할 말의 주소는 글');
});
t('surfaceParse project: 한 블록에 하나, 칸이 모자라면 글, 만들 수 없으면 이유만', () => {
  const P = (s) => L.surfaceParse(s).parts; const LK = 'https://claude.ai/code/project/chan_abcdef';
  assert.deepStrictEqual(P('project: Maru | 노션에 남겨 줘 | ' + LK), [{ t: 'project', name: 'Maru', msg: '노션에 남겨 줘', link: LK, cmd: '/send-to-project ' + LK + ' 노션에 남겨 줘' }]);
  assert.deepStrictEqual(P('project: Maru | 전해 줘'), [{ t: 'project', name: 'Maru', msg: '전해 줘', link: '', cmd: '/send-to-project 전해 줘' }]);
  assert.deepStrictEqual(P('project: Maru'), [{ t: 'text', text: 'project: Maru' }], '전할 말 없음');
  const two = P('project: A | 하나\nproject: B | 둘'); assert.strictEqual(two.filter((p) => p.t === 'project').length, 1); assert.ok(two.some((p) => p.t === 'text' && p.text.includes('B')));
  assert.deepStrictEqual(P('project: Maru | token=abcdef1234'), [{ t: 'project', name: 'Maru', msg: '', link: '', cmd: '', bad: 'secret' }]);
  assert.strictEqual(P('project: Maru | hi | https://evil.com/p')[0].bad, 'link');
  assert.ok(P('project: Maru | a \\| b')[0].cmd.endsWith('a | b'), '\\| 는 글자');
});
t('/send-to-project: 입력창이 보내는 내장 명령, 렌더러는 채우기만 하고 다시 검사한다', () => {
  assert.ok(L.SLASH_BASE.includes('send-to-project')); assert.ok(!L.SLASH_BLOCK.has('send-to-project')); assert.strictEqual(L.slashDiskOk('send-to-project'), false, '디스크의 같은 이름은 받지 않는다');
  const items = [{ name: 'send-to-project', desc: '', kind: 'builtin' }];
  assert.strictEqual(L.slashEnterAction('/send-to-project https://claude.ai/code/project/chan_abcdef 전해 줘', items, false), 'send');
  assert.strictEqual(L.slashAllowed('send-to-project', [{ name: 'send-to-project', kind: 'skill' }]), false, '기본 명령은 builtin 항목만');
  assert.strictEqual(L.cmdHoldAdd([], '/send-to-project 전해 줘', items).reason, 'cmdprj', '작업 중에 맡아 두었다가 앱이 대신 보내지 않는다');
  const rs = srcText('main/read-send.js'); assert.strictEqual((rs.match(/\{ name: 'send-to-project', desc: '', kind: 'builtin' \}/g) || []).length, 3, '명령 목록 세 곳');
  const rd = srcText('renderer/renderer-read.js'); assert.ok(/p\.t === 'project'\) \{\n\s*readSurfProject\(box, p, last, ctx\);/.test(rd), '읽기 화면이 부품을 넘긴다');
  const rr = srcText('renderer/renderer-fill.js'); const i = rr.indexOf('function readSurfProject('); assert.ok(i > 0); const seg = rr.slice(i);
  assert.ok(seg.includes('Lib.sendProjectCmd(') && seg.includes('readSurfFill(b, r.cmd)') && !/innerHTML|readSend\(|maru\.readSend/.test(seg), '다시 만들어 맞춰 보고, 채우기만 한다');
  for (const k of ['title', 'fill', 'hint', 'bad.secret', 'bad.long', 'bad.link', 'bad.cmd', 'bad.empty']) assert.ok(I.STR.ko['read.surf.prj.' + k] && I.STR.en['read.surf.prj.' + k], k);
  assert.ok(I.STR.ko['read.input.cmdprj'] && I.STR.en['read.input.cmdprj']);
});
