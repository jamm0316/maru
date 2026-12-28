'use strict';
// @MX:NOTE 입력 부품(surface_ask) 시험: 요청 검증·답 만들기·서명 글·연결(live-surface R32~R37)과 선택지의 설명·출처(surface-block R16)
// @MX:SPEC docs/specs/live-surface.md
const { assert, L, fs, path, t, APP_DIR } = require('./helpers');
const SASK_REQ = { v: 1, id: '0123456789abcdef', pid: 4242, at: 1700000000, until: 1700000540, s: 'main', title: '배포', parts: [
  { id: 'env', t: 'select', label: '어디에 배포할까요?', options: ['staging', 'production'], rec: 'staging' },
  { id: 'note', t: 'field', label: '릴리스 메모', hint: '한 줄', opt: true }] };
t('saskParseRequest: 정상 요청은 통과하고 max·opt 기본값을 채운다, 형식이 틀리면 거부', () => {
  const r = L.saskParseRequest(JSON.stringify(SASK_REQ));
  assert.ok(r.ok); assert.strictEqual(r.req.parts[1].max, 200); assert.strictEqual(r.req.parts[1].opt, true); assert.strictEqual(r.req.parts[0].rec, 'staging');
  const bad = (f) => { const o = JSON.parse(JSON.stringify(SASK_REQ)); f(o); return L.saskParseRequest(JSON.stringify(o)).ok; };
  assert.strictEqual(bad((o) => { o.v = 2; }), false, '버전');
  assert.strictEqual(bad((o) => { o.id = 'XYZ'; }), false, 'id');
  assert.strictEqual(bad((o) => { o.pid = 1; }), false, 'pid');
  assert.strictEqual(bad((o) => { o.until = o.at + 900; }), false, '기다림 한도');
  assert.strictEqual(bad((o) => { o.parts = []; }), false, '부품 없음');
  assert.strictEqual(bad((o) => { o.parts = [o.parts[0], o.parts[0]]; }), false, 'id 중복');
  assert.strictEqual(bad((o) => { o.parts[0].options = ['a']; }), false, '선택지 1개');
  assert.strictEqual(bad((o) => { o.parts[0].options = ['a', 'a']; }), false, '선택지 중복');
  assert.strictEqual(bad((o) => { o.parts[0].rec = 'dev'; }), false, '추천이 선택지 밖');
  assert.strictEqual(bad((o) => { o.parts[1].label = '줄\n바꿈'; }), false, '줄바꿈');
  assert.strictEqual(bad((o) => { o.parts[1].label = 'a' + String.fromCodePoint(0x202E) + 'b'; }), false, '방향 전환 문자');
  assert.strictEqual(bad((o) => { o.parts[1].max = 301; }), false, '칸 상한');
  assert.strictEqual(bad((o) => { o.parts[1].t = 'choice'; }), false, '모르는 종류');
  assert.strictEqual(L.saskParseRequest('{').ok, false);
});
t('saskBuildAnswer: 기본 선택 없음, 고르기는 선택지 중 하나, 한 줄 칸은 앞뒤 공백을 떼고 필수·한도·제어 문자 확인', () => {
  const req = L.saskParseRequest(JSON.stringify(SASK_REQ)).req;
  assert.strictEqual(L.saskBuildAnswer(req, {}).ok, false, '고르지 않으면 보낼 수 없다(추천은 골라 주지 않는다)');
  assert.strictEqual(L.saskBuildAnswer(req, { env: 'dev' }).ok, false);
  const ok = L.saskBuildAnswer(req, { env: 'production', note: '  고침 ' });
  assert.deepStrictEqual(ok.values, { env: 'production', note: '고침' }); assert.deepStrictEqual(ok.summary[0], { label: '어디에 배포할까요?', value: 'production' });
  assert.deepStrictEqual(L.saskBuildAnswer(req, { env: 'staging' }).values, { env: 'staging', note: '' }, '비워 둘 수 있는 칸');
  const req2 = { ...req, parts: [{ id: 'n', t: 'field', label: 'x', max: 3, opt: false }] };
  assert.strictEqual(L.saskBuildAnswer(req2, { n: ' ' }).reason, 'empty');
  assert.strictEqual(L.saskBuildAnswer(req2, { n: 'abcd' }).reason, 'invalid');
  assert.strictEqual(L.saskBuildAnswer(req2, { n: 'a\tb' }).reason, 'invalid');
});
t('saskSignText·saskAnswerJson: 서버(surface_mcp.py sask_sign_text)와 같은 글, skip 은 세 줄', () => {
  const req = L.saskParseRequest(JSON.stringify(SASK_REQ)).req; const v = { env: 'staging', note: '한글 메모' };
  const js = L.saskSignText(req, 'answer', v);
  assert.strictEqual(js.split('\n')[0], 'maru-sask-v1'); assert.strictEqual(L.saskSignText(req, 'skip', {}), 'maru-sask-v1\n0123456789abcdef\nskip');
  assert.strictEqual(L.saskSignText(req, 'terminal', {}), null); assert.strictEqual(L.saskSignText(req, 'answer', { env: 'x' }), null);
  const py = require('child_process').spawnSync('python3', ['-I', '-c', 'import json,sys,importlib.util as u; s=u.spec_from_file_location("m", sys.argv[1]); m=u.module_from_spec(s); s.loader.exec_module(m); a=json.loads(sys.argv[2]); sys.stdout.write(m.sask_sign_text(a["id"], "answer", a["parts"], a["v"]).decode())', path.join(APP_DIR, '..', 'scripts', 'surface_mcp.py'), JSON.stringify({ id: req.id, parts: req.parts, v })], { encoding: 'utf8' });
  if (py.status === 0) assert.strictEqual(py.stdout, js);
  const j = JSON.parse(L.saskAnswerJson(req, 'answer', v, 'ab12'));
  assert.deepStrictEqual([j.v, j.id, j.action, j.values.note, j.sig], [1, req.id, 'answer', '한글 메모', 'ab12']);
  assert.deepStrictEqual(JSON.parse(L.saskAnswerJson(req, 'skip', v, 'ab12')).values, {});
  assert.strictEqual(L.saskAnswerJson(req, 'answer', v, 'NOTHEX'), null);
});
t('입력 부품 연결: 요청은 pid 조상 확인 뒤에만 카드, 답은 main 이 서명, 렌더러는 textContent 로만 그린다', () => {
  const askSrc = fs.readFileSync(path.join(APP_DIR, 'main/ask.js'), 'utf8');
  const opSrc = fs.readFileSync(path.join(APP_DIR, 'main/open-past.js'), 'utf8');
  const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rc = fs.readFileSync(path.join(APP_DIR, 'renderer/renderer-core.js'), 'utf8');
  assert.ok(askSrc.includes("askVerifyOf(w, 'sask:' + req.id, req.pid) === 'ok') w.sask = req"), '조상 확인');
  assert.ok(askSrc.includes("const want = !w.fx && L.askWantOn("), 'saskon 조건은 질문 카드와 같다');
  assert.ok(opSrc.includes("ipcMain.handle('read:sask-answer'") && opSrc.includes('L.saskSignText(req, payload.action, values)') && opSrc.includes('ASK.askSign(text)'), '서명은 main');
  assert.ok(opSrc.includes('live.pid !== req.pid'), '요청 파일이 그대로일 때만 쓴다');
  assert.ok(pre.includes("readSaskAnswer: (id, payload) => ipcRenderer.invoke('read:sask-answer'"));
  const build = rc.slice(rc.indexOf('function readSaskBuild(a) {'), rc.indexOf('function renderReadSask() {'));
  assert.ok(build.length > 100 && !/innerHTML/.test(build), 'innerHTML 없음');
  assert.ok(build.includes("el('span', 'read-ask-ol', String(op))") && build.includes("el('span', 'read-sask-qt', String(p.label))"));
  assert.ok(!/readSaskVals\[p\.id\] = p\.rec/.test(rc), '추천을 골라 두지 않는다');
});
const sp = (s) => L.surfaceParse(s);
t('surfaceParse choice 설명·출처(R16): 단추 글은 첫 칸뿐, 설명·출처는 notes, 없으면 옛 모양 그대로', () => {
  const o1 = '구현을 먼저 쓰는 규칙(D-16)은 두고 표만 고쳐 줘';
  let r = sp('choice: 어디까지 고칠까요?\n- ' + o1 + ' | 이미 정한 순서가 유지된다 | 이력서 설계 문서 D-16, 12-20\n- 순서도 바꿔 줘');
  assert.deepStrictEqual(r.parts, [{ t: 'choice', q: '어디까지 고칠까요?', options: [o1, '순서도 바꿔 줘'], notes: [{ desc: '이미 정한 순서가 유지된다', src: '이력서 설계 문서 D-16, 12-20' }, { desc: '', src: '' }] }]);
  assert.deepStrictEqual(L.surfOptNote(r.parts[0].notes, 0), { desc: '이미 정한 순서가 유지된다', src: '이력서 설계 문서 D-16, 12-20' });
  assert.strictEqual(L.surfOptNote(r.parts[0].notes, 1), null); assert.strictEqual(L.surfOptNote(undefined, 0), null);
  assert.ok(!('notes' in sp('choice: q\n- 가\n- 나').parts[0]) && !('notes' in sp('choice: q\n- 가 |\n- 나').parts[0]));
  assert.deepStrictEqual(sp('choice: q\n- 가 \\| 나 | | 출처만\n- 다').parts[0], { t: 'choice', q: 'q', options: ['가 | 나', '다'], notes: [{ desc: '', src: '출처만' }, { desc: '', src: '' }] });
  r = sp('choice: q\n- | 설명만\n- 나'); assert.ok(r.parts.every((p) => p.t === 'text') && r.parts.some((p) => p.text === '| 설명만')); // 첫 칸이 비면 단추로 만들지 않고 원문을 남긴다
  r = sp('choice: q\n- /clear | 설명\n- 나'); assert.ok(r.parts.every((p) => p.t === 'text') && r.parts.some((p) => p.text === '/clear | 설명'));
  r = sp('choice: q\n- 가 | 나 | 다 | 라\n- 마'); assert.strictEqual(r.parts[0].t, 'choice'); assert.ok(r.parts.some((p) => p.t === 'text' && p.text.includes('| 라'))); // 넷째 칸은 원문으로 남긴다
  const k = L.kidAskOf('choice: q\n- 가 | 왜 | 문서\n- 나'); assert.deepStrictEqual(k, { q: 'q', opts: ['가', '나'], notes: [{ desc: '왜', src: '문서' }, { desc: '', src: '' }] });
  const pr = fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'read-surface.md'), 'utf8');
  for (const w of ['"- option | why | source"', 'never a bare id', 'required when the option names an id']) assert.ok(pr.includes(w), w);
  assert.ok(/\.read-sb\.opt\{[^}]*height:auto;min-height:40px/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8')), '여러 줄 선택지가 상자 밖으로 나가지 않게 높이를 고정하지 않는다');
  const fill = fs.readFileSync(path.join(APP_DIR, 'renderer', 'renderer-fill.js'), 'utf8'); assert.ok(fill.includes('readSurfFill(b, text)'), '채우는 글은 선택지 글뿐');
});
