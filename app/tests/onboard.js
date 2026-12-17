'use strict';
// @MX:NOTE 설치부터 첫 만남까지의 새 흐름(1.6.3)의 판정 시험: 시작 때 열 것, 2단계 두 줄, 신뢰 질문 안내, 첫 만남 답 묶음, 연결, 말풍선 자리, 초기화
// @MX:SPEC docs/specs/app-shell.md
const { assert, L, I, fs, path, t, srcText, tmp, APP_DIR } = require('./helpers');
const { spawnSync } = require('child_process');

// ---- 시작 때 무엇을 열지(원인 고치기: 설정 덮개가 열려도 이름·환영이 사라지지 않는 흐름) ----
t('onboardRoute: 설정이 필요하면 덮개 하나, 아니고 프로필이 없으면 이름 창, 둘 다 아니면 없음', () => {
  assert.strictEqual(L.onboardRoute({ needed: true, profile: null }), 'setup');
  assert.strictEqual(L.onboardRoute({ needed: true, profile: { name: '하나' } }), 'setup');
  assert.strictEqual(L.onboardRoute({ needed: false, profile: null }), 'name');
  assert.strictEqual(L.onboardRoute({ needed: false, profile: { name: '하나' } }), 'none');
  assert.strictEqual(L.onboardRoute({}), 'name');
});
t('설정 덮개 단계는 넷이고 이름은 첫 단계에서 묻는다', () => {
  assert.deepStrictEqual(L.ONBOARD_STEPS, ['lang', 'account', 'home', 'connect']);
  for (const k of L.ONBOARD_STEPS) for (const lg of ['ko', 'en']) assert.ok(I.STR[lg]['su.step.' + k], lg + ' su.step.' + k);
});
t('시작 판정: 첫 실행은 덮개(setupStage needed)이고 setup.json 이 끝났으면 덮개 없이 이름 창만 남는다(처음부터 다시 시작 뒤)', () => {
  const found = { source: 'managed' };
  assert.strictEqual(L.onboardRoute({ needed: L.setupStage({ found, state: { homeAt: null, doneAt: null } }).needed, profile: null }), 'setup');
  assert.strictEqual(L.onboardRoute({ needed: L.setupStage({ found, state: { homeAt: '2026-12-13T00:00:00.000Z', doneAt: '2026-12-13T00:00:00.000Z' } }).needed, profile: null }), 'name');
});

// ---- 2단계 두 줄 ----
t('accountRows: 확인 중 → 필요 → 설치 중 → 로그인 대기 → 완료 순서의 줄 모양', () => {
  const k = (c) => L.accountRows(c).map((r) => r.k + ':' + r.key + ':' + r.acts.map((a) => a.id + (a.off ? '!' : '')).join(','));
  assert.deepStrictEqual(k({ claude: null, auth: null }), ['spin:checking:', 'ring:need:login!']);
  assert.deepStrictEqual(k({ claude: 'missing', auth: 'need' }), ['ring:need:install', 'ring:need:login!']);
  assert.deepStrictEqual(k({ claude: 'missing', auth: 'need', run: 'install' }), ['spin:installing:', 'ring:need:login!']);
  assert.deepStrictEqual(k({ claude: 'ok', auth: 'need' }), ['ok:installed:', 'ring:need:login']);
  assert.deepStrictEqual(k({ claude: 'ok', auth: 'need', run: 'login' }), ['ok:installed:', 'spin:loginWait:']);
  assert.deepStrictEqual(k({ claude: 'ok', auth: 'ok' }), ['ok:installed:', 'ok:loggedIn:']);
  assert.deepStrictEqual(k({ claude: 'missing', auth: 'need', fail: 'install' }), ['bad:installFail:retry,help', 'ring:need:login!']);
  assert.deepStrictEqual(k({ claude: 'ok', auth: 'need', fail: 'login' }), ['ok:installed:', 'bad:loginFail:retry,help']);
  assert.deepStrictEqual(k({ claude: 'ok', auth: 'unknown' }), ['ok:installed:', 'ring:need:login']);
});
t('accountReady: 두 줄이 모두 완료일 때만 참(로그인 확인 중·필요는 거짓)', () => {
  assert.strictEqual(L.accountReady(L.accountRows({ claude: 'ok', auth: 'ok' })), true);
  assert.strictEqual(L.accountReady(L.accountRows({ claude: 'ok', auth: 'need' })), false);
  assert.strictEqual(L.accountReady(L.accountRows({ claude: 'ok', auth: null })), false);
  assert.strictEqual(L.accountReady(L.accountRows({ claude: 'missing', auth: 'ok' })), false); // claude 가 없으면 로그인도 완료로 치지 않는다
  assert.strictEqual(L.accountReady(null), false);
});
t('setupRunSpec: 설치는 고정 명령, 로그인은 절대 경로의 claude 만, 그 밖은 null', () => {
  const i = L.setupRunSpec('install-claude', null);
  assert.deepStrictEqual(i.args, ['-o', 'pipefail', '-c', 'curl -fsSL https://claude.ai/install.sh | bash']);
  assert.strictEqual(i.file, '/bin/bash'); assert.strictEqual(i.timeoutMs, 300000);
  const l = L.setupRunSpec('login', '/Users/x/.local/bin/claude');
  assert.deepStrictEqual(l, { file: '/Users/x/.local/bin/claude', args: ['auth', 'login'], timeoutMs: 180000 });
  assert.strictEqual(L.setupRunSpec('login', 'claude'), null);
  assert.strictEqual(L.setupRunSpec('login', '/a/b\n; rm -rf'), null);
  assert.strictEqual(L.setupRunSpec('login', null), null);
  assert.strictEqual(L.setupRunSpec('rm', '/bin/rm'), null);
});

// ---- 신뢰 질문 안내: 앱은 대신 답하지 않는다 ----
t('trustTipView: 훅 상태가 없으면 말풍선, 생기면 답한 것으로 본다', () => {
  assert.strictEqual(L.trustTipView({ armed: false, hasWs: true, ux: 'none' }), 'off');
  assert.strictEqual(L.trustTipView({ armed: true, hasWs: false, ux: 'none' }), 'off');
  assert.strictEqual(L.trustTipView({ armed: true, hasWs: true, ux: 'none' }), 'show');
  assert.strictEqual(L.trustTipView({ armed: true, hasWs: true, ux: undefined }), 'show');
  for (const ux of ['idle', 'busy', 'waiting']) assert.strictEqual(L.trustTipView({ armed: true, hasWs: true, ux }), 'answered');
});
t('렌더러 소스: 첫 설정·신뢰 안내 코드는 pty 에 글을 쓰지 않고, 덮개가 열린 동안 첫 세션을 열지 않는다', () => {
  const src = fs.readFileSync(path.join(APP_DIR, 'renderer', 'renderer-onboard.js'), 'utf8');
  assert.ok(!/ptyWrite|ptyInput|termWrite|\.write\(/.test(src), '말풍선·덮개 코드가 터미널에 쓰지 않는다');
  assert.ok(/su\.open && !su\.fake\) return/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'renderer-core.js'), 'utf8')));
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(html.indexOf('src="renderer-onboard.js"') > html.indexOf('src="renderer-rail.js"') && html.indexOf('src="renderer-onboard.js"') < html.indexOf('src="renderer.js"'));
});

// ---- 연결 ----
t('claude.ai 연결: 주소는 고정 https 값이고, API 키·토큰·제3자 공급자 환경이면 막힌다', () => {
  assert.strictEqual(L.CLAUDE_AI_CONNECT_URL, 'https://claude.ai/customize/connectors');
  assert.strictEqual(L.claudeAiBlocked({}), false);
  assert.strictEqual(L.claudeAiBlocked({ ANTHROPIC_API_KEY: 'k' }), true);
  assert.strictEqual(L.claudeAiBlocked({ ANTHROPIC_AUTH_TOKEN: 'k' }), true);
  assert.strictEqual(L.claudeAiBlocked({ CLAUDE_CODE_OAUTH_TOKEN: 'k' }), true);
  assert.strictEqual(L.claudeAiBlocked({ ANTHROPIC_API_KEY: '' }), false);
  assert.strictEqual(L.claudeAiBlocked({ CLAUDE_CODE_USE_BEDROCK: '1' }), true);
  assert.strictEqual(L.claudeAiBlocked(null), false);
});
t('Notion: claude mcp add 인자는 사용자 범위 고정값', () => {
  assert.deepStrictEqual(L.NOTION_MCP_ARGS, ['mcp', 'add', '--scope', 'user', '--transport', 'http', 'notion', 'https://mcp.notion.com/mcp']);
});
t('main: 열 주소·명령은 렌더러 입력이 아니다(connect:claudeai-open 은 인자를 받지 않는다)', () => {
  const m = srcText('main.js');
  assert.ok(/ipcMain\.handle\('connect:claudeai-open', async \(e\) =>/.test(m));
  assert.ok(/shell\.openExternal\(L\.CLAUDE_AI_CONNECT_URL\)/.test(m));
  assert.ok(/ipcMain\.handle\('connect:notion', async \(e\) =>/.test(m) && /L\.NOTION_MCP_ARGS/.test(m));
  assert.ok(/ipcMain\.handle\('setup:run', async \(e, kind\) =>/.test(m) && /L\.SETUP_KINDS\.includes\(kind\)/.test(m));
});
t('calConnectState: 설정 줄의 상태를 대기·켜짐·막힘으로 옮긴다', () => {
  const row = (status, key) => ({ id: 'cal', status, detail: { key } });
  assert.strictEqual(L.calConnectState(row('ok', 'cal.ok')), 'ok');
  assert.strictEqual(L.calConnectState(row('need', 'cal.fail')), 'fail');
  assert.strictEqual(L.calConnectState(row('unknown', 'cal.ask')), 'ask');
  assert.strictEqual(L.calConnectState(row('unknown', 'cal.pending')), 'ask');
  assert.strictEqual(L.calConnectState(row('optional', 'cal.off')), 'off');
  assert.strictEqual(L.calConnectState(null), 'off');
  assert.strictEqual(L.calConnectState({ id: 'mem', status: 'ok' }), 'off');
});

// ---- 첫 만남 답 묶음 ----
const tt = (lg) => (k, p) => I.t(lg, k, p);
t('meetCleanAnswers: 모르는 옵션·중복은 버리고, 단일 선택은 하나만, 글이 빈 직접 입력은 뺀다', () => {
  const a = L.meetCleanAnswers({ work: ['hands', 'biz', 'x'], job: ['other'], task: ['code', 'code', 'other', 'nope'], len: ['long'], never: ['pay'], other: { job: '  ', task: '  블로그  글 ' } });
  assert.deepStrictEqual(a.work, ['biz']); // 단일: 옵션 순서의 첫째
  assert.deepStrictEqual(a.job, []); // 직접 입력인데 글이 비었다
  assert.deepStrictEqual(a.task, ['code', 'other']);
  assert.strictEqual(a.other.task, '블로그 글');
  assert.deepStrictEqual(a.len, ['long']); assert.deepStrictEqual(a.never, ['pay']);
  assert.deepStrictEqual(L.meetCleanAnswers(null).work, []);
  assert.strictEqual(L.meetCleanAnswers({ task: ['other'], other: { task: 'x'.repeat(200) } }).other.task.length, L.MEET_OTHER_MAX);
  assert.strictEqual(L.meetCleanAnswers({ task: ['other'], other: { task: '「나쁜」\n문장' } }).other.task, '나쁜 문장');
});
t('meetHasAnswer: 하나라도 골랐을 때만 참', () => {
  assert.strictEqual(L.meetHasAnswer({}), false);
  assert.strictEqual(L.meetHasAnswer({ len: ['short'] }), true);
  assert.strictEqual(L.meetHasAnswer({ job: ['other'], other: {} }), false);
});
t('meetPrompt: 슬래시로 시작하지 않고, 모달 답 묶음 모드와 자료 안내를 담고, 건너뛴 답을 밝힌다', () => {
  for (const lg of ['ko', 'en']) {
    const p = L.meetPrompt({ work: ['hands'], job: ['dev'], task: ['research', 'other'], other: { task: '번역' } }, tt(lg), '하나');
    assert.ok(!p.startsWith('/'), lg + ' 첫 글자');
    assert.ok(p.includes('first-meeting'), lg); assert.ok(p.split('\n').length >= 8, lg);
    assert.ok(p.includes(I.t(lg, 'meet.prompt.skip')), lg + ' 건너뜀 표시');
    assert.ok(p.includes('「번역」') && p.includes('「하나」'), lg + ' 직접 입력은 「」로 감싼다');
    assert.ok(p.includes(I.t(lg, 'meet.opt.job.dev')), lg);
  }
  assert.ok(L.meetPrompt({}, tt('ko'), '').includes('(건너뜀)'));
});
t('meetPrompt·meetCanSend: 지난 대화 동의 줄은 체크했을 때만 들어가고, 체크만으로도 보낼 수 있다', () => {
  for (const lg of ['ko', 'en']) {
    const line = I.t(lg, 'meet.prompt.past');
    assert.ok(line && !line.startsWith('- '), lg + ' 동의 줄은 답 줄(- )과 다른 꼴');
    assert.ok(!L.meetPrompt({ len: ['short'] }, tt(lg), '하나').includes(line), lg + ' 기본은 없음');
    assert.ok(!L.meetPrompt({ len: ['short'] }, tt(lg), '하나', 'yes').includes(line), lg + ' true 만 동의');
    const p = L.meetPrompt({ len: ['short'] }, tt(lg), '하나', true).split('\n');
    assert.ok(p.includes(line), lg + ' 체크하면 있음');
    assert.strictEqual(p[p.length - 1], I.t(lg, 'meet.prompt.tail'), lg + ' 끝줄은 그대로');
    for (const k of ['meet.s8.past', 'meet.s8.pastHint', 'meet.welcome.past']) assert.ok(I.STR[lg][k], lg + k);
  }
  assert.strictEqual(L.meetCanSend({}, false), false);
  assert.strictEqual(L.meetCanSend({}, true), true);
  assert.strictEqual(L.meetCanSend({ len: ['short'] }, false), true);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'renderer-onboard.js'), 'utf8');
  assert.ok(/past: false/.test(src), '창을 열 때마다 체크는 꺼짐');
  assert.ok(/Lib\.meetPrompt\(mt\.ans, T, [^\n]*mt\.past === true\)/.test(src), '렌더러가 체크 상태를 넘김');
  assert.ok(/meetCanSend\(mt\.ans, mt\.past\)/.test(src) && /'meet-past' : 'meet'/.test(src), '보내기 조건과 환영 모드');
});
t('첫 만남 문구: 질문·옵션·프롬프트·연결 글이 한국어·영어에 모두 있다', () => {
  for (const lg of ['ko', 'en']) {
    const S = I.STR[lg];
    for (const q of L.MEET_QUESTIONS) { assert.ok(S['meet.q.' + q.id], lg + q.id); assert.ok(S['meet.prompt.' + q.id], lg + ' prompt ' + q.id); for (const o of q.opts) assert.ok(S['meet.opt.' + q.id + '.' + o], lg + ' ' + q.id + '.' + o); }
    for (const k of ['head', 'data', 'name', 'skip', 'tail']) assert.ok(S['meet.prompt.' + k], lg + k);
    for (const k of ['meet.s1.title', 'meet.s7.title', 'meet.s8.send', 'meet.welcome.body', 'menu.meet', 'tip.trust', 'su.acct.box', 'su.term.title', 'su.conn.title', 'meet.g.key', 'meet.notion.okNote']) assert.ok(S[k], lg + k);
  }
  assert.strictEqual(I.t('ko', 'meet.step', { n: 3, total: 8 }), '3 / 8');
});
t('질문 다섯 개는 2~6번, 직군 옵션은 화면의 직군 칩 번호와 같다', () => {
  assert.deepStrictEqual(L.MEET_QUESTIONS.map((q) => q.n), [2, 3, 4, 5, 6]);
  const job = L.MEET_QUESTIONS.find((q) => q.id === 'job');
  assert.deepStrictEqual(job.opts, L.ROLE_IDS); // 보낸 직군 답이 시작 화면의 직군 칩(maru.role.v1)으로 이어진다
});
t('welcomeView: meet 모드는 첫 만남 직후의 환영 본문, rename 은 없음', () => {
  const T2 = tt('ko');
  const v = L.welcomeView('meet', '하나', T2);
  assert.strictEqual(v.title, '하나님, 반가워요'); assert.strictEqual(v.body, I.t('ko', 'meet.welcome.body')); assert.ok(v.body.includes('기억에 적고'));
  assert.strictEqual(L.welcomeView('onboard', '하나', T2).body, I.t('ko', 'ob.welcome.body', { name: '하나' }));
  assert.strictEqual(L.welcomeView('rename', '하나', T2), null);
  assert.strictEqual(L.welcomeView('meet', '', T2), null);
  assert.strictEqual(L.welcomeView('meet-past', '하나', T2).body, I.t('ko', 'meet.welcome.past'));
});

// ---- 말풍선 자리 ----
t('tipGeom: 방향·뒤집기·꼬리 위치·가장자리 여백', () => {
  const rect = { left: 400, right: 440, top: 300, bottom: 330 };
  const a = L.tipGeom({ rect, w: 200, h: 60, W: 1280, H: 800, dir: 'below' });
  assert.strictEqual(a.dir, 'below'); assert.strictEqual(a.y, 345); assert.strictEqual(a.x, 320); assert.strictEqual(a.tail, 100);
  const b = L.tipGeom({ rect: { left: 400, right: 440, top: 760, bottom: 790 }, w: 200, h: 60, W: 1280, H: 800, dir: 'below' }); // 아래에 자리가 없으면 위로
  assert.strictEqual(b.dir, 'above'); assert.strictEqual(b.y, 760 - 15 - 60);
  const c = L.tipGeom({ rect: { left: 1200, right: 1270, top: 100, bottom: 130 }, w: 280, h: 60, W: 1280, H: 800, dir: 'right' }); // 오른쪽에 자리가 없으면 왼쪽으로
  assert.strictEqual(c.dir, 'left'); assert.strictEqual(c.x, 1200 - 15 - 280);
  const d = L.tipGeom({ rect: { left: 0, right: 10, top: 100, bottom: 110 }, w: 200, h: 60, W: 1280, H: 800, dir: 'below' }); // 왼쪽 가장자리에서 8px 안, 꼬리는 모서리에서 14px 안쪽
  assert.strictEqual(d.x, 8); assert.strictEqual(d.tail, 14);
  assert.strictEqual(L.tipGeom({ rect, w: 100, h: 40, W: 1280, H: 800, dir: 'nope' }).dir, 'below');
  assert.strictEqual(L.tipGeom({ rect, w: 100, h: 40, W: 1280, H: 800, dir: 'right', alignBottom: true }).y, 290);
});
t('style.css: .tip 와 .tip.pin 은 변수 색만 쓴다', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const start = css.indexOf('/* 말풍선 .tip'); assert.ok(start > 0);
  const block = css.slice(start);
  assert.ok(/\.tip\.pin\{z-index:95\}/.test(block) && /\.tip\{position:fixed;z-index:45;max-width:280px/.test(block));
  assert.ok(!/#[0-9A-Fa-f]{3,8}\b/.test(block), '직접 색값 없음');
});

// ---- 처음부터 다시 시작: 첫 만남 상태도 지운다 ----
t('resetSetupState: 첫 만남 표시(metAt·dismissedAt)를 비우고 홈·연결·끝 표시는 남긴다', () => {
  const at = '2026-12-13T01:02:03.000Z';
  const r = L.resetSetupState({ v: 1, homeAt: at, connect: 'done', doneAt: at, metAt: at, dismissedAt: at });
  assert.deepStrictEqual(r, { v: 1, homeAt: at, connect: 'done', doneAt: at, metAt: null, dismissedAt: null });
  assert.strictEqual(L.firstMeetingBanner({ memories: { items: [], skipped: 0 }, probe: 'ok', state: r, profile: { name: 'x' } }), true); // 다시 시작하면 첫 만남 입구가 다시 보인다
});
t('초기화 뒤: 프로필이 없고 설정이 끝났으면 이름 창을 거쳐 첫 만남 창으로 이어진다(렌더러 소스)', () => {
  const src = srcText('renderer/renderer.js');
  assert.ok(/nameMode === 'onboard' && homeManaged\) \{ closeModal\(\$\('dlg-name'\)\); openMeet\(\)/.test(src));
  assert.ok(/localStorage\.removeItem\(Lib\.ROLE_KEY\)/.test(src)); // 직군 칩 표시도 초기화가 지운다
});

// ---- 설치 스크립트: theme 키는 비어 있을 때만 ----
t('maru_config.py theme-default: 비어 있을 때만 적고, 값이 있으면 건드리지 않고, 잘못된 값은 거절한다(임시 폴더)', () => {
  const py = spawnSync('python3', ['-I', '-c', 'print(1)']);
  if (py.status !== 0) return; // python3 가 없는 환경은 건너뛴다
  const dir = fs.mkdtempSync(path.join(tmp, 'theme-')); const cfg = path.join(path.dirname(APP_DIR), 'scripts', 'maru_config.py');
  const run = (file, theme, extra) => spawnSync('python3', ['-I', cfg, 'theme-default', '--settings', file, '--theme', theme, '--backup-dir', path.join(dir, 'bak'), ...(extra || [])], { encoding: 'utf8' });
  const f1 = path.join(dir, 's1.json'); fs.writeFileSync(f1, '{\n  "env": {"A": "1"}\n}\n');
  assert.strictEqual(run(f1, 'light', ['--dry-run']).status, 0); assert.ok(!('theme' in JSON.parse(fs.readFileSync(f1, 'utf8'))), 'dry-run 은 쓰지 않는다');
  assert.strictEqual(run(f1, 'light').status, 0);
  const j1 = JSON.parse(fs.readFileSync(f1, 'utf8')); assert.strictEqual(j1.theme, 'light'); assert.deepStrictEqual(j1.env, { A: '1' }); // 다른 키는 그대로
  assert.strictEqual(run(f1, 'dark').status, 0); assert.strictEqual(JSON.parse(fs.readFileSync(f1, 'utf8')).theme, 'light'); // 이미 있으면 그대로
  const f2 = path.join(dir, 's2.json'); assert.strictEqual(run(f2, 'dark').status, 0); assert.strictEqual(JSON.parse(fs.readFileSync(f2, 'utf8')).theme, 'dark'); // 파일이 없어도 만든다
  const f3 = path.join(dir, 's3.json'); fs.writeFileSync(f3, '{}\n'); run(f3, 'rainbow'); assert.ok(!('theme' in JSON.parse(fs.readFileSync(f3, 'utf8'))));
  assert.ok(/MARU_CLAUDE_THEME/.test(fs.readFileSync(path.join(path.dirname(APP_DIR), 'install.sh'), 'utf8')));
});
t('accountSig·setupRunAllowed: 같은 상태는 같은 서명, 첫 설정이 끝나면 setup:run 을 받지 않는다', () => {
  const a = { claude: 'ok', auth: 'need', others: [{ id: 'jq', status: 'missing' }], run: null, fail: null, ready: false };
  assert.strictEqual(L.accountSig(a), L.accountSig({ ...a, others: [{ id: 'jq', status: 'missing', detail: 'x' }] }));
  for (const p of [{ claude: 'missing' }, { auth: 'ok' }, { others: [] }, { run: 'login' }, { fail: 'login' }, { ready: true }]) assert.notStrictEqual(L.accountSig(a), L.accountSig({ ...a, ...p }), JSON.stringify(p));
  assert.strictEqual(L.setupRunAllowed(null), true);
  assert.strictEqual(L.setupRunAllowed({ homeAt: 'x' }), true);
  assert.strictEqual(L.setupRunAllowed({ doneAt: '2026-12-01T00:00:00Z' }), false);
  const m = srcText('main/inbox-setup.js'); const sys = srcText('main/system.js'); const rn = srcText('renderer/renderer-onboard.js');
  assert.ok(/setupRunAllowed\(S\.setupState\)/.test(m) && /closeStdin: true/.test(m) && /closeStdin/.test(sys), 'main 이 판정·stdin 닫기를 쓴다');
  assert.ok(/kind === 'install-claude' && !\(await confirmBox/.test(m), '설치는 main 확인 창을 거친다');
  assert.ok(/\.tip\.hov/.test(rn) && /dataset\.k/.test(rn) && /accountSig/.test(rn), '말풍선 정리·초점 복원·서명 비교');
  assert.ok(/ob\.armed/.test(srcText('renderer/renderer-tips.js')), '기능 소개는 신뢰 질문 말풍선이 떠 있을 때 막힌다');
  assert.ok(/mcpFillBusy/.test(m) && /reason: 'draft'/.test(m));
  assert.ok(/mcpFillPaste, parseOnboarded/.test(srcText('lib.js')));
});
