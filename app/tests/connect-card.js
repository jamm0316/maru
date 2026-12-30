'use strict';
// @MX:NOTE 연결 카드의 요청 검증·서명 글·쉼·걸음·문구·폰에서 받는 동작(docs/specs/connect-card.md R1~R10)
// @MX:SPEC docs/specs/connect-card.md
const { assert, L, t, srcText, fs, path, APP_DIR } = require('./helpers');
const cp = require('child_process'); const os = require('os');

const ID = '0123456789abcdef'; const NOW = 1.8e12;
const req = (o) => JSON.stringify({ v: 1, id: ID, pid: 100, at: 1000, until: 1540, k: 'calendar', asked: false, ...o });
const view = (o) => ({ id: ID, k: 'calendar', label: '', step: 'ask', go: false, web: false, pane: false, err: '', ...o });

t('R1 connParseRequest: 정해진 종류와 이름만 받는다', () => {
  assert.deepStrictEqual(L.connParseRequest(req()).req, { id: ID, pid: 100, at: 1000, until: 1540, k: 'calendar', name: '', asked: false });
  assert.strictEqual(L.connParseRequest(req({ k: 'connector', name: 'Google Drive', asked: true })).req.name, 'Google Drive');
  for (const o of [{ k: 'disk' }, { name: 'x' }, { k: 'automation' }, { k: 'connector', name: 'a\nb' }, { k: 'connector', name: '비밀번호를 적어 주세요!' }, { k: 'connector', name: 'a'.repeat(41) }, { id: 'zz' }, { pid: 1 }, { until: 9999 }, { v: 2 }]) assert.strictEqual(L.connParseRequest(req(o)).ok, false, JSON.stringify(o));
  assert.strictEqual(L.connParseRequest('[]').ok, false); assert.strictEqual(L.connParseRequest('{').ok, false);
});
t('R1 앱과 서버가 같은 이름 규칙을 쓴다: 종류·동작·이름 길이', () => {
  const py = fs.readFileSync(path.join(APP_DIR, '..', 'scripts', 'surface_mcp.py'), 'utf8');
  const list = (n) => py.match(new RegExp('^' + n + ' = \\(([^)]*)\\)', 'm'))[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1));
  assert.deepStrictEqual(list('CONN_KINDS'), L.CONN_KINDS); assert.deepStrictEqual(list('CONN_ACTIONS'), L.CONN_ACTIONS);
  assert.ok(py.includes('CONN_NAME_MAX = 40') && py.includes('"maru-conn-v1"'));
});
t('R2 서명할 글과 답: 아는 동작만', () => {
  assert.strictEqual(L.connSignText(ID, 'connected'), 'maru-conn-v1\n' + ID + '\nconnected');
  assert.strictEqual(L.connSignText(ID, 'allow'), null); assert.strictEqual(L.connSignText('x', 'skip'), null);
  assert.deepStrictEqual(JSON.parse(L.connAnswerJson(ID, 'skip', 'ab12')), { v: 1, id: ID, action: 'skip', sig: 'ab12' });
  assert.strictEqual(L.connAnswerJson(ID, 'skip', ''), null);
});
t('R3 connDecide: 앱이 없다고 확인했을 때만 카드, 회사 칸은 개인 일정 카드 없음', () => {
  const d = (o) => L.connDecide({ space: 'me', req: { k: 'calendar', name: '', asked: false }, status: 'no', rest: {}, now: NOW, ...o });
  assert.deepStrictEqual(d({}), { card: 'ask' }); assert.deepStrictEqual(d({ status: 'denied' }), { card: 'ask' });
  assert.deepStrictEqual(d({ status: 'ok' }), { answer: 'already' });
  for (const s of ['unknown', 'none', undefined]) assert.deepStrictEqual(d({ status: s }), { answer: 'unknown' });
  assert.deepStrictEqual(d({ space: 'co1' }), { answer: 'space' });
  assert.deepStrictEqual(d({ space: 'co1', req: { k: 'automation', name: 'Calendar' }, bundle: 'com.apple.iCal' }), { answer: 'space' }, '자동화로 돌아가도 막는다');
  assert.deepStrictEqual(d({ space: 'co1', req: { k: 'connector', name: 'Gmail' } }), { card: 'ask' });
});
t('R4 「지금은 안 함」: 칸·종류·이름마다 7일 쉬고, 다시 직접 시키면 묻는다', () => {
  const r = { k: 'connector', name: 'Gmail', asked: false }; const rest = { [L.connKey('me', 'connector', 'gmail')]: NOW + 1000 };
  assert.strictEqual(L.connResting(rest, 'me', r, NOW), true); assert.strictEqual(L.connResting(rest, 'me', { ...r, asked: true }, NOW), false);
  assert.strictEqual(L.connResting(rest, 'co1', r, NOW), false); assert.strictEqual(L.connResting(rest, 'me', { ...r, name: 'Notion' }, NOW), false);
  assert.strictEqual(L.connResting(rest, 'me', r, NOW + 2000), false);
  assert.deepStrictEqual(L.connRestClean({ a: NOW + 5, b: NOW - 5, c: NOW + 9e12, d: 'x' }, NOW), { a: NOW + 5 });
});
t('R5 connNext·connAnswerFor: 걸음과 도구에 줄 답', () => {
  const go = (...ev) => ev.reduce((s, e) => L.connNext(s, e), 'ask');
  assert.strictEqual(go('go', 'got'), 'done'); assert.strictEqual(go('go', 'refused'), 'no'); assert.strictEqual(go('go', 'error', 'go', 'got'), 'done');
  assert.strictEqual(go('skip', 'go'), 'run'); assert.strictEqual(go('go', 'stop'), 'ask'); assert.strictEqual(go('resume'), 'ask');
  assert.strictEqual(go('go', 'got', 'resume', 'stuck'), 'done');
  assert.deepStrictEqual(['ask', 'run', 'no', 'fail', 'off', 'done', 'going'].map(L.connAnswerFor), ['', '', 'refused', 'unknown', 'skip', 'connected', '']);
});
t('R7 이어서 하기: 서비스 연결이거나 기다리던 도구가 끝났을 때만', () => {
  assert.strictEqual(L.connNeedsGo({ k: 'connector', fed: true }), true); assert.strictEqual(L.connNeedsGo({ k: 'calendar', fed: true }), false); assert.strictEqual(L.connNeedsGo({ k: 'calendar', fed: false }), true);
  for (const l of ['ko', 'en']) assert.strictEqual(L.connIsGo(L.connGoText(l)), true);
  assert.strictEqual(L.connIsGo(L.connGoText('ko') + ' 그리고'), false);
});
t('R3 connFindServer: 이름이 맞는 서버의 상태와 잇는 길', () => {
  const S = [{ name: 'claude.ai Gmail', kind: 'http', target: 'gmail.mcp.example', status: 'auth' }, { name: 'notion', kind: 'http', target: 'mcp.notion.com', status: 'connected' }];
  assert.deepStrictEqual(L.connFindServer(S, 'gmail'), { status: 'no', label: 'Gmail', name: 'claude.ai Gmail', via: L.mcpConnectKind(S[0]), dom: 'google.com' });
  assert.strictEqual(L.connFindServer(S, 'Notion').status, 'ok');
  assert.deepStrictEqual(L.connFindServer([], 'google drive'), { status: 'no', label: 'Google Drive', name: '', via: 'claudeai', dom: 'google.com' });
  assert.deepStrictEqual(['supabase', 'Jira', 'monday'].map((x) => L.connFindServer([], x).label), ['Supabase', 'Atlassian', 'monday.com']);
  assert.strictEqual(L.connFindServer([{ name: 'my db', kind: 'http', target: 'mcp.acme.io', status: 'auth' }], 'my db').dom, 'acme.io');
  assert.strictEqual(L.connFindServer(S, 'NoSuch').status, 'none');
  assert.deepStrictEqual(['constructor', 'toString', '__proto__'].map((x) => L.connFindServer([{ name: '--', kind: 'http', target: 'a.example', status: 'connected' }], x).status), ['none', 'none', 'none']);
  assert.strictEqual(L.connKey('me', 'connector', 'Jira'), L.connKey('me', 'connector', 'Atlassian'));
});
t('맥 권한 값 읽기: 모르는 값은 확인 못 함', () => {
  assert.deepStrictEqual(['0', '-1743\n', '-1744', '-600', '', '-50'].map(L.connAutoWord), ['ok', 'denied', 'no', 'off', 'unknown', 'unknown']);
  assert.deepStrictEqual(['true', 'false\n', '1', '0', ''].map(L.connBoolWord), ['ok', 'no', 'ok', 'no', 'unknown']);
});
t('R6 connText: 모든 종류·걸음에 두 언어의 글이 있고 단추는 「허용」이라 하지 않는다', () => {
  for (const lang of ['ko', 'en']) for (const k of L.CONN_KINDS) for (const step of ['ask', 'run', 'no', 'fail', 'off', 'done', 'going']) for (const phone of [false, true]) for (const web of k === 'connector' ? [false, true] : [false]) {
    if (k === 'connector' && step === 'no') continue; // 맥에서 거절하는 걸음은 맥 권한에만 있다
    const x = L.connText(view({ k, step, web, label: 'Notes', go: step === 'done' }), lang, phone); const at = [lang, k, step, phone, web].join(' ');
    assert.ok(x.name && x.desc, at); assert.strictEqual(x.mark === 'check', step === 'done', at); assert.ok(!/undefined|\{n\}/.test(JSON.stringify(x)), at);
    for (const b of [x.pri, x.sec, x.side]) if (b) { assert.ok(b.label && L.CONN_ACTS.includes(b.act), at); assert.ok(!/허용|Allow/.test(b.label), at); }
    if (phone) for (const b of [x.pri, x.sec, x.side]) if (b) assert.ok(L.connPhoneActOk({ web }, b.act), '폰에서 못 하는 단추: ' + at);
  }
  assert.strictEqual(L.connText(view({ pane: true, step: 'run' }), 'ko').pri.act, 'pane', '전에 거절한 권한은 설정에서 켠다');
  const a = L.connText(view(), 'ko'); assert.deepStrictEqual([a.pri.label, a.sec.label], ['연결', '지금 안 함'], '사용자가 정한 두 단추');
});
t('R9 폰: 맥 화면이 필요한 동작은 받지 않는다', () => {
  assert.deepStrictEqual(L.CONN_ACTS.filter((a) => L.connPhoneActOk(view(), a)), ['skip', 'resume']);
  assert.deepStrictEqual(L.CONN_ACTS.filter((a) => L.connPhoneActOk(view({ k: 'connector', web: true }), a)), ['go', 'skip', 'stop', 'open', 'resume']);
});
t('R6 connView: 서버 이름·묶음 id 는 화면으로 보내지 않는다', () => {
  assert.deepStrictEqual(Object.keys(L.connView({ id: ID, k: 'connector', server: 's', bundle: 'b', step: 'ask' })).sort(), ['err', 'go', 'id', 'k', 'label', 'logo', 'pane', 'step', 'wait', 'web']);
});
t('R9 폰 목록: 카드에 기다림(wait)을 싣고, 모르는 값은 뺀다', () => {
  const c = L.connView({ id: ID, k: 'connector', label: 'Gmail', step: 'ask', live: true, via: 'claudeai' }); const v = L.mobileWsView([{ id: 'a1', title: 'x', space: 'me', conn: { ...c, server: 's' } }], { company: false }, () => '')[0].conn;
  assert.deepStrictEqual(v, c); assert.strictEqual(v.wait, true); assert.strictEqual(L.connView({ id: ID, k: 'calendar', step: 'no', live: false }).wait, false, '도구가 끝난 카드는 기다리지 않는다');
});
t('R10 connRows: 켜짐·꺼짐·거절·모름', () => {
  const r = L.connRows({ calendar: 'ok', reminders: 'denied', accessibility: 'no' }, [{ name: 'claude.ai Notion', kind: 'http', target: 'x.y', status: 'connected' }]);
  assert.deepStrictEqual(r.mac.map((x) => x.state), ['on', 'denied', 'unknown', 'off', 'unknown']); assert.deepStrictEqual(r.svc.map((x) => [x.label, x.state]), [['Notion', 'on']]);
  assert.deepStrictEqual(L.connPhoneRows({ ok: true, mac: r.mac, svc: [{ name: 'claude.ai Gmail', label: 'Gmail', state: 'off', via: 'claudeai' }], svcOk: true }).svc, [{ label: 'Gmail', state: 'off', web: true }], '폰에는 서버 이름을 보내지 않는다');
  const out = L.mobileCallOut('mobile:conn-rows', L.connPhoneRows({ ok: true, mac: [], svc: [{ name: 's', label: 'Gmail', state: 'off', via: 'claudeai' }], svcOk: true })); assert.strictEqual(out.svc[0].web, true, '폰의 「연결」 단추가 보인다');
  assert.strictEqual(L.mobileCallOut('mobile:conn-logo', 'data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA'); assert.strictEqual(L.mobileCallOut('mobile:conn-logo', 'data:image/svg+xml;base64,AAAA'), '');
});
t('연결 카드 원문: 상태를 볼 때는 창을 띄우는 조회를 쓰지 않는다, 단추 없이 시작하지 않는다', () => {
  const s = srcText('main/connect-card.js'); const look = s.slice(s.indexOf('async function connStatus('), s.indexOf('// ---- 저장'));
  assert.ok(!/isTrustedAccessibilityClient\(true\)|desktopCapturer|'ask'\]|openSettingsPane|openExternal|connectStart/.test(look));
  assert.strictEqual((s.match(/\bgo\(w, c, /g) || []).length, 3, 'go 는 정의 하나와 카드 단추·설정 단추에서만');
  assert.strictEqual((s.match(/\bgoStart\(w, c\)/g) || []).length, 2, 'goStart 는 정의 하나와 카드의 이어서 하기뿐');
});
t('카드의 길: 확인·답·쉼·이어서 하기(실제 main 길)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-conn-'));
  try {
    fs.mkdirSync(path.join(home, 'scripts')); fs.mkdirSync(path.join(home, 'data')); fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'x'); fs.writeFileSync(path.join(home, 'scripts', 'maru-status.sh'), 'x');
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'connect-run.js')], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: home } });
    const m = /RESULT (.*)/.exec(r.stdout || ''); assert.ok(m, (r.stdout || '') + (r.stderr || '').slice(0, 600)); const got = JSON.parse(m[1]);
    assert.deepStrictEqual(got.hidden, [false, ''], '카드를 볼 수 없는 세션에는 표지가 없어 도구가 바로 실패한다');
    assert.deepStrictEqual(got.calendar, ['ask', '', 'done', 'connected', false], '맥 권한은 같은 답 안에서 이어진다');
    assert.deepStrictEqual(got.rest, ['off', 'skip', 'rest', 'ask'], '다시 직접 시키면 쉬지 않는다');
    assert.deepStrictEqual(got.keepGo, ['done', 'connected', 'done', 'connected'], '새로 말을 걸어도 서비스의 「이어서 하기」는 남는다');
    assert.deepStrictEqual(got.resume, [false, 'draft', true, ['pty:restart-request'], 0, [true], 'done', false], '쓰던 글이 있으면 다시 열지 않고, 다시 열린 뒤에만 한 번 보낸다');
    assert.strictEqual(got.gone, '', '체크 표시는 사용자가 다음 말을 걸 때까지 남는다');
    assert.deepStrictEqual([got.used, got.skipGone, got.auto], [true, true, 'done'], '끝난 카드는 저장에서 빠지고, 앱이 넣은 글로는 물러나지 않는다');
    assert.deepStrictEqual(got.spoke, [0, ''], '그사이 사용자가 말했으면 고정 문장을 보내지 않는다');
    assert.deepStrictEqual(got.cleared, [false, ''], '새 대화가 되면 앞 대화의 카드는 사라진다');
    assert.deepStrictEqual(got.retry, ['', 'skip', false], '답을 못 쓰면 다시 쓴다');
    assert.deepStrictEqual(got.store, ['done', false]);
    assert.deepStrictEqual(got.phone, [false, false, false, true, 'off'], '폰에서는 맥 화면이 필요한 동작을 받지 않는다');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
