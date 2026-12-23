'use strict';
// 소속 질문: space-ask.txt 줄 검사, 회사 목록·답 대조, 줄 빼기(원자적), 결과 판정. 지어낸 회사 Acme 만 쓴다
const { assert, L, t, fs, path, tmp, srcText } = require('./helpers');

const COS = [
  { slug: 'acme', name: 'Acme', state: 'active' },
  { slug: 'beta', name: 'Beta', state: 'pending' },
];

t('소속 질문: 줄 형식 검사(틀린 줄·중복 버림, 20줄 상한)', () => {
  const rows = L.parseAskLines('1700000000|garden\nbad line\n12|a/b\n1700000001|garden\n1700000002|가나-1\n|x\n123456789012345|zz\n9|toolongtagname123\r\n');
  assert.deepStrictEqual(rows, [{ at: 1700000000, tag: 'garden' }, { at: 1700000002, tag: '가나-1' }]);
  const many = Array.from({ length: 30 }, (_, i) => '1|t' + i).join('\n');
  assert.strictEqual(L.parseAskLines(many).length, 20);
  assert.deepStrictEqual(L.parseAskLines(null), []);
});
t('소속 질문: active 회사마다 단추, active 회사가 없으면 띄우지 않는다', () => {
  const rows = [{ at: 1, tag: 'garden' }];
  const a = L.askApprovals(rows, COS);
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].kind, a[0].slug, a[0].companies], ['space', 'garden', [{ slug: 'acme', name: 'Acme' }]]);
  assert.deepStrictEqual(L.askApprovals(rows, [COS[1]]), []);
  assert.deepStrictEqual(L.askApprovals(rows, []), []);
});
t('소속 질문: 렌더러가 보낸 태그·slug 를 지금 줄·회사와 대조', () => {
  const rows = [{ at: 1, tag: 'garden' }];
  assert.deepStrictEqual(L.checkAskAnswer(rows, COS, 'garden', 'acme'), { ok: true });
  assert.deepStrictEqual(L.checkAskAnswer(rows, COS, 'garden', ''), { ok: true });
  assert.strictEqual(L.checkAskAnswer(rows, COS, 'other', 'acme').reason, 'gone');
  assert.strictEqual(L.checkAskAnswer(rows, COS, 'garden', 'beta').reason, 'invalid');
  assert.strictEqual(L.checkAskAnswer(rows, COS, 'garden', '../x').reason, 'invalid');
  assert.strictEqual(L.checkAskAnswer(rows, COS, 5, 'acme').reason, 'gone');
});
t('소속 질문: 그 태그 줄만 뺀다', () => {
  assert.strictEqual(L.dropAskTag('1|garden\n2|recipes\n', 'garden'), '2|recipes\n');
  assert.strictEqual(L.dropAskTag('1|garden\n', 'garden'), '');
  assert.strictEqual(L.dropAskTag('1|garden\n2|recipes\n', 'none'), '1|garden\n2|recipes\n');
});
t('소속 질문: 파일에서 빼기는 다시 읽어 그 태그만 빼고, 기호 링크·없는 파일은 건드리지 않는다', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'ask-'));
  const f = path.join(d, 'space-ask.txt');
  fs.writeFileSync(f, '1|garden\n');
  fs.appendFileSync(f, '2|recipes\n'); // 읽은 뒤 셸이 덧붙인 줄을 흉내
  assert.ok(L.removeAskTag(f, 'garden'));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '2|recipes\n');
  assert.deepStrictEqual(fs.readdirSync(d), ['space-ask.txt']);
  assert.ok(L.removeAskTag(path.join(d, 'none.txt'), 'x'));
  fs.symlinkSync(f, path.join(d, 'ln.txt'));
  assert.ok(!L.removeAskTag(path.join(d, 'ln.txt'), 'recipes'));
  assert.deepStrictEqual(L.readAskRows(path.join(d, 'ln.txt')), []);
  assert.deepStrictEqual(L.readAskRows(f), [{ at: 2, tag: 'recipes' }]);
});
t('소속 질문: adopt 결과 첫 줄 ok 만 성공, 실패는 이유 한 줄', () => {
  assert.deepStrictEqual(L.adoptVerdict('ok\nmoved 3\n', ''), { ok: true, detail: '' });
  assert.deepStrictEqual(L.adoptVerdict('ok acme: 프로젝트 1; acme: 할 일 2\n', ''), { ok: true, detail: '' }); // space_move.py 실제 출력 모양
  assert.strictEqual(L.adoptVerdict('okay\n', '').ok, false);
  assert.strictEqual(L.adoptVerdict('', 'x\nno such company\n').detail, 'no such company');
  assert.strictEqual(L.adoptVerdict('fail: busy\n', '').ok, false);
  assert.ok(L.adoptVerdict('a\u0000b', '').detail === 'a b');
});
t('소속 질문: main 은 회사 칸에서 읽지 않고, 렌더러는 태그·slug 만 보낸다', () => {
  const m = fs.readFileSync(path.join(__dirname, '..', 'main', 'space-ask.js'), 'utf8');
  assert.ok(/curSpace\(\) !== 'me'\) return \[\]/.test(m) && /\['space', 'adopt', slug, tag\]/.test(m) && /confirmBox\([\s\S]*\['space', 'forget', tag\]/.test(m) && /childEnv\(false\)/.test(m));
  assert.ok(/inboxSpaceAsk\(a\.slug, slug\)/.test(srcText('renderer/renderer.js')));
});
t('소속 질문: 칸 이름 태그는 묻지 않고, 「지우기」도 지금 줄과 대조하며, 「개인」 답을 남긴다', () => {
  assert.deepStrictEqual(L.parseAskLines('1|개인\n2|me\n3|garden\n').map((r) => r.tag), ['garden']);
  const rows = [{ at: 1, tag: 'garden' }];
  assert.deepStrictEqual(L.checkAskAnswer(rows, COS, 'garden', L.ASK_FORGET), { ok: true });
  assert.strictEqual(L.checkAskAnswer(rows, COS, 'other', L.ASK_FORGET).reason, 'gone');
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'ans-')), 'space-answered.txt');
  assert.ok(L.noteAskKept(f, 'garden', 5000));
  assert.ok(!L.noteAskKept(f, 'a|b', 5000));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '5|garden|me\n');
});
