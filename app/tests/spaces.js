'use strict';
// 칸(개인 me / 회사 company/<slug>) 순수 함수: slug, 경로, 세션 환경, settings 합치기, spaces.json 정규화, 하위 세션 칸 상속
const { assert, L, t, fs, path, srcText, APP_DIR } = require('./helpers');

const HOME = '/Users/kim';
const MARU = '/Users/kim/maru';
const ROOT = '/Users/kim/maru-company';
const mk = (c) => JSON.stringify({ v: 1, asked: true, last: 'me', companies: c });
const SP = L.parseSpaces(mk([
  { slug: 'acme', name: 'Acme', state: 'active', created: '2026-12-01T00:00:00Z' },
  { slug: 'beta', name: 'Beta', state: 'pending', created: '2026-12-02T00:00:00Z' },
  { slug: 'old', name: 'Old', state: 'archived', created: '2026-01-01T00:00:00Z' },
  { slug: 'zeta', name: 'Zeta', state: 'active', created: '2026-12-03T00:00:00Z' },
]));

t('회사 slug 검사', () => {
  for (const s of ['a', 'acme', 'a-1', 'a'.repeat(32)]) assert.ok(L.validCompanySlug(s), s);
  for (const s of ['', '1a', '-a', 'A', 'a_b', 'a b', 'a'.repeat(33), '../x', 'a/b', null, 5]) assert.ok(!L.validCompanySlug(s), String(s));
});
t('이름 -> slug 제안', () => {
  assert.strictEqual(L.suggestCompanySlug('Acme Corp.'), 'acme-corp');
  assert.strictEqual(L.suggestCompanySlug('  My  Co  '), 'my-co');
  assert.strictEqual(L.suggestCompanySlug('123 Labs'), 'co-123-labs');
  assert.strictEqual(L.suggestCompanySlug('주식회사 마루'), '');
  assert.strictEqual(L.suggestCompanySlug('A'.repeat(50)).length, 32);
  assert.ok(L.validCompanySlug(L.suggestCompanySlug('Naïve Café 2')));
});
t('칸 이름 검사', () => {
  assert.ok(L.validSpace('me') && L.validSpace('company/acme'));
  for (const s of ['', 'company/', 'company/A', 'company/a/b', 'x', 'company/../me']) assert.ok(!L.validSpace(s), s);
});
t('칸 경로 계산과 maruSlug', () => {
  assert.strictEqual(L.maruSlug('/Users/kim/maru'), '-Users-kim-maru');
  assert.strictEqual(L.maruSlug('/Users/김/my app_1'), '-Users---my-app-1');
  const p = L.spacePaths({ root: ROOT + '/', slug: 'acme', maruHomeReal: MARU });
  assert.deepStrictEqual(p, { base: ROOT + '/acme', claude: ROOT + '/acme/claude', data: ROOT + '/acme/data', mem: ROOT + '/acme/claude/projects/-Users-kim-maru/memory' });
  assert.strictEqual(L.spacePaths({ root: 'rel', slug: 'acme', maruHomeReal: MARU }), null);
  assert.strictEqual(L.spacePaths({ root: ROOT, slug: '../x', maruHomeReal: MARU }), null);
});
t('spaces.json 정규화: 모르는 값은 버린다', () => {
  const sp = L.parseSpaces(JSON.stringify({ v: 1, asked: 'yes', last: 'company/ghost', extra: 1, companies: [
    { slug: 'ok', name: 'OK', state: 'active', created: '2026-12-01T00:00:00Z', evil: 1 },
    { slug: 'ok', name: 'dup', state: 'active' }, { slug: 'Bad', name: 'x', state: 'active' }, { slug: 'x1', name: 'x', state: 'weird' }, null, 7,
    { slug: 'noname', state: 'pending', created: 'garbage' }] }));
  assert.deepStrictEqual(sp, { v: 1, asked: false, last: 'me', companies: [
    { slug: 'ok', name: 'OK', state: 'active', created: '2026-12-01T00:00:00Z' }, { slug: 'noname', name: 'noname', state: 'pending', created: '' }] });
  assert.strictEqual(L.parseSpaces('not json'), null);
  assert.strictEqual(L.parseSpaces('{"v":2,"companies":[]}'), null);
  assert.strictEqual(L.parseSpaces(mk([{ slug: 'a', name: 'A', state: 'active' }]).replace('"me"', '"company/a"')).last, 'company/a');
  assert.strictEqual(L.parseSpaces(mk([{ slug: 'a', name: 'A', state: 'pending' }]).replace('"me"', '"company/a"')).last, 'me');
  assert.deepStrictEqual(L.parseSpaces(L.spacesJson(sp)), sp);
});
t('개인 칸 env: active 회사만 MARU_SPACE_READS', () => {
  const r = L.spaceEnv({ space: 'me', spaces: SP, root: ROOT, maruHomeReal: MARU });
  assert.ok(r.ok);
  assert.strictEqual(r.env.MARU_SPACE, 'me'); assert.strictEqual(r.env.MARU_SPACE_NAME, '');
  assert.strictEqual('CLAUDE_CONFIG_DIR' in r.env || 'MARU_DATA' in r.env, false);
  const reads = JSON.parse(r.env.MARU_SPACE_READS);
  assert.deepStrictEqual(reads.map((x) => x.space), ['company/acme', 'company/zeta']);
  assert.deepStrictEqual(reads[0], { space: 'company/acme', name: 'Acme', mem: ROOT + '/acme/claude/projects/-Users-kim-maru/memory', data: ROOT + '/acme/data' });
  assert.strictEqual(L.spaceEnv({ space: 'me', spaces: null, root: ROOT, maruHomeReal: MARU }).env.MARU_SPACE_READS, '');
  assert.strictEqual(L.spaceEnv({ space: undefined, spaces: SP, root: ROOT, maruHomeReal: MARU }).env.MARU_SPACE, 'me');
});
t('회사 칸 env: 모든 값에 개인 경로가 없다', () => {
  const r = L.spaceEnv({ space: 'company/acme', spaces: SP, root: ROOT, maruHomeReal: MARU });
  assert.ok(r.ok);
  assert.deepStrictEqual(r.env, { MARU_SPACE: 'company/acme', MARU_SPACE_NAME: 'Acme', CLAUDE_CONFIG_DIR: ROOT + '/acme/claude', MARU_DATA: ROOT + '/acme/data', MARU_SPACE_READS: '' });
  for (const v of Object.values(r.env)) { assert.ok(!v.includes(HOME + '/.claude')); assert.ok(!v.includes(MARU + '/data')); }
  const e = L.ptyEnv({ host: { HOME, PATH: '/usr/bin', CLAUDE_CONFIG_DIR: HOME + '/.claude', MARU_DATA: MARU + '/data', MARU_SPACE: 'me', MARU_SPACE_READS: '[{"x":1}]' }, ws: 'abcd1234abcd1234', spaceVars: r.env });
  assert.strictEqual(e.CLAUDE_CONFIG_DIR, ROOT + '/acme/claude'); assert.strictEqual(e.MARU_DATA, ROOT + '/acme/data');
  assert.strictEqual(e.MARU_SPACE, 'company/acme'); assert.strictEqual(e.MARU_SPACE_READS, '');
  for (const [k, v] of Object.entries(e)) { if (k === 'HOME') continue; assert.ok(!String(v).includes(HOME + '/.claude'), k); assert.ok(!String(v).includes(MARU + '/data'), k); }
  const me = L.ptyEnv({ host: { HOME, MARU_SPACE: 'company/acme', MARU_SPACE_READS: 'x', MARU_SPACE_NAME: 'x' }, ws: 'abcd1234abcd1234' });
  assert.deepStrictEqual(Object.keys(me).filter((k) => k.startsWith('MARU_SPACE')), []);
});
t('회사를 못 찾거나 active 가 아니면 세션을 띄우지 않는다', () => {
  for (const space of ['company/ghost', 'company/beta', 'company/old', 'company/BAD']) {
    const r = L.spaceEnv({ space, spaces: SP, root: ROOT, maruHomeReal: MARU });
    assert.strictEqual(r.ok, false, space); assert.ok(r.reason);
  }
  assert.strictEqual(L.spaceEnv({ space: 'company/acme', spaces: null, root: ROOT, maruHomeReal: MARU }).ok, false);
});
t('회사 settings.json 합치기', () => {
  const args = { claudeDir: ROOT + '/acme/claude', dataDir: ROOT + '/acme/data', personalClaude: HOME + '/.claude', personalData: MARU + '/data', others: [ROOT + '/beta'] };
  const m = L.companySettingsMerge({ ...args, existing: { model: 'opus', env: { A: '1' }, sandbox: { network: { x: 1 }, enabled: false }, permissions: { allow: ['Bash(ls)'], deny: ['Read(/tmp/**)'] } } });
  assert.strictEqual(m.model, 'opus'); assert.deepStrictEqual(m.env, { A: '1' }); assert.deepStrictEqual(m.sandbox.network, { x: 1 });
  assert.strictEqual(m.sandbox.enabled, true); assert.strictEqual(m.sandbox.allowUnsandboxedCommands, false); assert.strictEqual(m.sandbox.failIfUnavailable, true);
  assert.deepStrictEqual(m.sandbox.credentials.files, [HOME + '/.claude', MARU + '/data', ROOT + '/beta'].map((p) => ({ path: p, mode: 'deny' })));
  assert.deepStrictEqual(m.sandbox.filesystem.allowWrite, [ROOT + '/acme/claude', ROOT + '/acme/data', '~/.gradle/caches', '~/.gradle/wrapper', '~/.gradle/native', '~/.gradle/daemon', '~/.gradle/.tmp', '~/.gradle/notifications', '~/.gradle/jdks', '~/.m2/repository', '~/.npm/_cacache']);
  // R10: 작업 트리를 바꾸는 git 은 밖에서, 사용자가 넣은 제외 명령은 그대로 두고 앞에 둔다. 개인 폴더 가림은 그대로
  assert.ok(m.sandbox.excludedCommands.includes('git switch *') && m.sandbox.excludedCommands.includes('git stash *'));
  assert.ok(!m.sandbox.excludedCommands.some((x) => /^git (push|pull|clone|show|log|diff|rebase|merge|reset|cherry-pick|config|-C|-c)/.test(x)));
  const own = L.companySettingsMerge({ ...args, existing: { sandbox: { excludedCommands: ['./gradlew *', 7], filesystem: { allowWrite: ['/w'] } } } });
  assert.strictEqual(own.sandbox.excludedCommands[0], './gradlew *'); assert.ok(!own.sandbox.excludedCommands.includes(7));
  assert.strictEqual(own.sandbox.filesystem.allowWrite[0], '/w');
  assert.ok(!m.sandbox.filesystem.allowWrite.some((w) => w === '~' || w === '~/' || w.startsWith('~/.claude') || w.startsWith('~/maru') || /init\.d|settings\.xml|^~\/\.cache$|^~\/\.(gradle|m2|npm)$/.test(w)));
  assert.deepStrictEqual(m.permissions.allow, ['Bash(ls)']);
  assert.ok(m.permissions.deny.includes('Read(/tmp/**)') && m.permissions.deny.includes('Read(/' + HOME + '/.claude/**)') && m.permissions.deny.includes('Edit(/' + ROOT + '/beta/**)'));
  const again = L.companySettingsMerge({ ...args, existing: m });
  assert.deepStrictEqual(again, m);
  assert.strictEqual(L.companySettingsMerge({ ...args, existing: null }).sandbox.enabled, true);
  // 붙여넣은 그림 폴더(<칸 data>/state/app/paste): 개인 것은 회사 세션에 막히고 회사 것은 막히지 않는다(그래서 칸 폴더에 쓴다)
  const covers = (rule, f) => { const mm = /^Read\(\/(.+)\/\*\*\)$/.exec(rule); return !!mm && (f + '/').startsWith(mm[1] + '/'); };
  const pasted = (d) => d + '/state/app/paste/' + 'a'.repeat(32) + '.png';
  assert.ok(m.permissions.deny.some((r) => covers(r, pasted(MARU + '/data'))));
  assert.ok(!m.permissions.deny.some((r) => covers(r, pasted(ROOT + '/acme/data'))));
});
t('회사 settings.json 에 마루 훅이 들어가고 사용자 훅은 남는다(멱등)', () => {
  const SPECS = JSON.parse(fs.readFileSync(path.join(APP_DIR, '..', 'scripts', 'maru-hooks.json'), 'utf8')).hooks; // install.sh 와 같은 단일 원본
  const args = { claudeDir: ROOT + '/acme/claude', dataDir: ROOT + '/acme/data', personalClaude: HOME + '/.claude', personalData: MARU + '/data', others: [], maruHome: MARU, hookSpecs: SPECS };
  const want = L.maruHooks(MARU, SPECS);
  assert.strictEqual(L.maruHooks(MARU), null); assert.strictEqual(L.maruHooks(MARU, [{ event: 'Stop', script: '../x.sh' }]), null);
  // 원본 = install.sh 가 읽는 목록(hook-list)과 maruHooks 결과가 같은 7개
  const cp = require('child_process').spawnSync('python3', ['-I', path.join(APP_DIR, '..', 'scripts', 'maru_config.py'), 'hook-list', '--file', path.join(APP_DIR, '..', 'scripts', 'maru-hooks.json')], { encoding: 'utf8' });
  if (cp.status === 0) {
    const rows = cp.stdout.trim().split('\n').map((l) => l.split(':'));
    const flat = []; for (const ev of Object.keys(want)) for (const g of want[ev]) flat.push(ev + ':' + g.hooks[0].command.replace(/^bash "[^"]*\/scripts\//, '').replace(/"$/, '') + ':' + (g.matcher || ''));
    assert.deepStrictEqual(flat.sort(), rows.map((r) => r[0] + ':' + r[1] + ':' + (r[2] || '')).sort());
    assert.strictEqual(rows.length, 7);
    for (const [ev, sc] of Object.entries(L.HOOK_SCRIPTS)) assert.ok(rows.some((r) => r[0] === ev && r[1] === sc), '설정 점검용 HOOK_SCRIPTS 도 원본 안: ' + ev);
  }
  assert.ok(/hook-list --file "\$HOOKS_JSON"/.test(fs.readFileSync(path.join(APP_DIR, '..', 'install.sh'), 'utf8')));
  assert.deepStrictEqual(Object.keys(want).sort(), ['PreCompact', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  assert.strictEqual(want.SessionEnd[0].hooks[0].command, 'bash "' + MARU + '/scripts/reflect.sh"');
  assert.deepStrictEqual(want.SessionStart.map((g) => g.matcher), ['startup|clear|compact', 'resume']);
  assert.deepStrictEqual(want.PreToolUse.map((g) => g.matcher), ['Bash']);
  assert.strictEqual(L.maruHooks('relative'), null); assert.strictEqual(L.maruHooks(MARU + '/a"b'), null);
  const user = { hooks: [{ type: 'command', command: 'echo mine' }] };
  const stale = { matcher: 'x', hooks: [{ type: 'command', command: 'bash "' + MARU + '/scripts/journal-tick.sh"' }, { type: 'command', command: 'echo keep' }] };
  const other = { hooks: [{ type: 'command', command: 'bash "/other/project/scripts/journal-tick.sh"' }] }; // 다른 프로젝트의 같은 이름 스크립트는 사용자 훅이라 보존
  const m = L.companySettingsMerge({ ...args, existing: { model: 'opus', hooks: { Stop: [user, stale, other], Notification: [user] } } });
  assert.ok(m.hooks.Stop.some((g) => JSON.stringify(g) === JSON.stringify(other)), '다른 경로의 같은 이름 훅 보존');
  assert.deepStrictEqual(m.hooks.Notification, [user]);
  assert.deepStrictEqual(m.hooks.Stop[0], user);
  assert.deepStrictEqual(m.hooks.Stop[1], { matcher: 'x', hooks: [{ type: 'command', command: 'echo keep' }] });
  assert.strictEqual(m.hooks.Stop.filter((g) => g.hooks.some((h) => h.command.includes(MARU + '/scripts/journal-tick.sh'))).length, 1);
  for (const ev of Object.keys(want)) for (const g of want[ev]) assert.ok(m.hooks[ev].some((x) => JSON.stringify(x) === JSON.stringify(g)), ev);
  assert.strictEqual(m.model, 'opus');
  assert.deepStrictEqual(L.companySettingsMerge({ ...args, existing: m }), m);
  assert.strictEqual(m.hooks.SessionEnd.length, 1);
  assert.strictEqual(L.hookStatus(m, [MARU]).SessionEnd, true);
  assert.deepStrictEqual(L.companySettingsMerge({ ...args, maruHome: undefined, existing: { hooks: { Stop: [user] } } }).hooks, { Stop: [user] });
});
t('작업 공간 space: 저장·불러오기·하위 세션 상속', () => {
  const ex = () => true;
  const n = L.normalizeWorkspaces({ workspaces: [
    { cwd: '/a', title: 'p', id: '0123456789abcdef', space: 'company/acme' },
    { cwd: '/b', title: 'c', id: 'fedcba9876543210', parentId: '0123456789abcdef', space: 'me' },
    { cwd: '/c', title: 'x', space: 'company/BAD' }, { cwd: '/d', title: 'y', space: 'me' }] }, { exists: ex });
  assert.strictEqual(n.list[0].space, 'company/acme'); assert.strictEqual(n.list[1].space, 'company/acme');
  assert.strictEqual(n.list[2].space, undefined); assert.strictEqual(n.list[3].space, undefined);
  const items = [{ id: '0123456789abcdef', cwd: '/a', title: 'p', space: 'company/acme' }, { id: 'fedcba9876543210', cwd: '/b', title: 'c', parentId: '0123456789abcdef' }];
  const s = L.workspacesToSave(items, items[0].id);
  assert.strictEqual(s.list[0].space, 'company/acme');
  const back = JSON.parse(L.workspacesJson(s.list, s.active));
  assert.strictEqual(back.workspaces[1].space, 'company/acme');
});
t('main 연결: 칸 env 가 pty·자식에 들어가고 개인 data 를 쓰지 않는다', () => {
  assert.ok(/spaceVars: sp\.env/.test(srcText('main/workspaces.js')));
  assert.ok(/function childEnv\(withClaude, spaceVars\)/.test(srcText('main/system.js')));
  assert.ok(/space: parent\.space/.test(srcText('main/children.js')));
  assert.ok(!/usage\.json/.test(srcText('main/spaces.js')));
});

// ---- 칸 화면(띠·첫 만남 카드·표지) 판정 ----
t('띠에 보일 작업 공간: 지금 칸만', () => {
  const l = [{ id: 'a' }, { id: 'b', space: 'company/acme' }, { id: 'c', space: 'company/acme' }, { id: 'd', space: 'bad' }];
  assert.deepStrictEqual(L.spaceRailList(l, 'me').map((w) => w.id), ['a', 'd']);
  assert.deepStrictEqual(L.spaceRailList(l, 'company/acme').map((w) => w.id), ['b', 'c']);
  assert.deepStrictEqual(L.spaceRailList(null, 'me'), []);
});
t('칸 단추 표지: 숨은 칸의 답 대기가 안 읽음보다 앞선다', () => {
  const l = [{ id: 'a', unread: true }, { id: 'b', space: 'company/acme', unread: true }, { id: 'c', space: 'company/acme', ux: 'waiting' }, { id: 'd', space: 'company/zeta', unread: true }, { id: 'e', space: 'company/zeta', done: true, ux: 'waiting' }];
  assert.deepStrictEqual(L.spaceBadges(l, 'me', SP), { me: '', 'company/acme': 'wait', 'company/beta': '', 'company/old': '', 'company/zeta': 'unread' });
  assert.strictEqual(L.spaceBadges(l, 'company/acme', SP).me, 'unread');
  assert.strictEqual(L.spaceBadges(l, 'company/acme', SP)['company/acme'], '');
});
t('칸 단추 표지: 연결 안 된 작업 공간·쉬는 작업 공간·저절로 나가는 이어 지시에는 켜지 않는다', () => {
  const co = 'company/acme'; const of = (w) => L.spaceBadges([{ id: 'a', space: co, ...w }], 'me', SP)[co];
  for (const ux of ['pending', 'unavailable', 'exited', 'idle', 'busy', 'unknown', 'turnEnded', 'none']) assert.strictEqual(of({ ux }), '', ux);
  for (const why of ['busy', 'settling', 'checking', 'after']) assert.strictEqual(of({ ux: 'busy', tq: { n: 1, why } }), '', why);
  for (const why of ['draft', 'failed', 'waiting']) { assert.strictEqual(of({ ux: 'idle', tq: { n: 1, why } }), 'wait', why); assert.strictEqual(of({ ux: 'pending', tq: { n: 1, why } }), '', 'pending ' + why); }
  assert.strictEqual(of({ ux: 'pending', unread: true }), '');
  assert.strictEqual(of({ ux: 'idle', unread: true }), 'unread'); assert.strictEqual(of({ ux: 'waiting', unread: true }), 'wait');
});
t('건물 단추의 회사: 지금 > 마지막 > 첫 active', () => {
  assert.strictEqual(L.spaceCompanyShown(SP, 'company/zeta').slug, 'zeta');
  assert.strictEqual(L.spaceCompanyShown(SP, 'me').slug, 'acme');
  assert.strictEqual(L.spaceCompanyShown(L.parseSpaces(mk([{ slug: 'b', name: 'B', state: 'pending', created: '2026-12-01T00:00:00Z' }])), 'me'), null);
});
t('첫 만남 카드: 설정이 끝난 뒤 한 번만(물었으면·회사가 있으면 안 보임)', () => {
  const sp = (asked, cs) => ({ asked, companies: cs || [] });
  const ok = { setupNeeded: false, setupUnfinished: false, hasProfile: true };
  assert.ok(L.spaceMeetShow({ spaces: sp(false), ...ok }));
  assert.ok(!L.spaceMeetShow({ spaces: sp(true), ...ok }));
  assert.ok(!L.spaceMeetShow({ spaces: sp(false, [{ slug: 'a' }]), ...ok }));
  assert.ok(!L.spaceMeetShow({ spaces: sp(false), ...ok, setupNeeded: true }));
  assert.ok(!L.spaceMeetShow({ spaces: sp(false), ...ok, setupUnfinished: true }));
  assert.ok(!L.spaceMeetShow({ spaces: sp(false), ...ok, hasProfile: false }));
  assert.ok(!L.spaceMeetShow({ spaces: null, ...ok }));
});
t('로그인 풀림: active 회사 중 확인 결과가 false 인 것만', () => {
  assert.deepStrictEqual(L.spaceExpired(SP, { acme: false, beta: false, zeta: true }), ['acme']);
  assert.deepStrictEqual(L.spaceExpired(SP, { acme: null }), []);
});
t('회사 등록 입력 검사: 빈 이름·중복·모양', () => {
  assert.strictEqual(L.spaceRegisterCheck('  ', SP).reason, 'empty');
  assert.strictEqual(L.spaceRegisterCheck('Acme', SP).reason, 'exists');
  assert.strictEqual(L.spaceRegisterCheck('acme', SP).reason, 'exists');
  assert.strictEqual(L.spaceRegisterCheck('Other Co', SP, 'acme').reason, 'exists');
  assert.strictEqual(L.spaceRegisterCheck('주식회사 마루', SP).reason, 'bad-slug');
  assert.deepStrictEqual(L.spaceRegisterCheck('주식회사 마루', SP, 'maru-co'), { ok: true, slug: 'maru-co', reason: '' });
  assert.strictEqual(L.spaceRegisterCheck('Acme', SP).slug, 'acme');
});
t('로그인 전용 작업 공간만 pending 회사를 쓴다', () => {
  const a = { space: 'company/beta', spaces: SP, root: ROOT, maruHomeReal: MARU };
  assert.strictEqual(L.spaceEnv(a).ok, false);
  assert.strictEqual(L.spaceEnv({ ...a, loginOnly: true }).ok, true);
  assert.strictEqual(L.spaceEnv({ ...a, space: 'company/old', loginOnly: true }).ok, false);
});
t('칸 화면 연결: 새 작업 공간은 지금 칸, 로그인은 작업 공간을 만들지 않는다, 띠는 칸으로 거른다', () => {
  const w = srcText('main/workspaces.js'); const sp = srcText('main/spaces.js'); const rn = srcText('renderer/renderer-side.js'); const pre = srcText('preload.js');
  assert.ok(/SPACES\.curSpace\(\)/.test(w) && !/loginFor/.test(w) && !/loginFor|addWorkspace/.test(sp));
  assert.ok(/spaces:asked/.test(sp) && /spaces:login-start/.test(sp) && /spaces:ensure-lead/.test(sp));
  for (const n of ['spacesAsked', 'spacesLoginStart', 'spacesLoginEnd', 'spacesEnsureLead', 'spacesLoginState', 'spacesLoginCode', 'spacesLoginOpen', 'spacesRename', 'onSpaceStep']) assert.ok(pre.includes(n + ':'), n);
  assert.ok(/const wsList = spVisible\(spAllWs\(\)\)/.test(rn));
});
t('칸 화면 색: .space-* 만의 규칙에는 --or/--accent 를 쓰지 않고, 모두 :root 변수', () => {
  const css = srcText('renderer/style.css');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const mine = rules.filter((r) => r.sel.split(',').every((s) => /^(\.rail(\.open|:not\(\.open\))? )?\.space-/.test(s.trim()) && !/\.sb\b/.test(s)) || /^\.space-(sw|note|menu)\b/.test(r.sel));
  assert.ok(mine.length >= 8);
  for (const r of mine) { assert.ok(!/--or\b|--or2|--accent/.test(r.body), r.sel); assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(r.body), r.sel); }
  assert.ok(!/--attn/.test(css));
});
t('칸 화면 파일 목록: index.html 에 renderer-spaces.js 가 rail 다음 onboard 앞', () => {
  const html = srcText('renderer/index.html');
  assert.ok(html.indexOf('src="renderer-spaces.js"') > html.indexOf('src="renderer-rail.js"') && html.indexOf('src="renderer-spaces.js"') < html.indexOf('src="renderer-onboard.js"'));
});
t('칸별 목록: 정규화는 모르는 값·없는 회사·개인을 버리고 기본은 개인', () => {
  const n = L.normalizeSpaceLists({ calendar: { 'Work': 'company/acme', 'Home': 'me', 'X': 'company/ghost', 'Bad': 'company/BAD', '__proto__': 'company/acme', '': 'company/acme', 'N': 5 }, reminders: { 'R': 'company/acme' }, extra: 1 }, ['acme']);
  assert.deepStrictEqual(n, { calendar: { Work: 'company/acme' }, reminders: { R: 'company/acme' } });
  assert.deepStrictEqual(L.normalizeSpaceLists(null, ['acme']), { calendar: {}, reminders: {} });
  assert.deepStrictEqual(L.normalizeSpaceLists({ calendar: [1] }, ['acme']), { calendar: {}, reminders: {} });
  const sp = L.parseSpaces(JSON.stringify({ v: 1, asked: true, last: 'me', companies: [{ slug: 'acme', name: 'Acme', state: 'active' }], lists: { calendar: { Work: 'company/acme', Z: 'company/zzz' } } }));
  assert.deepStrictEqual(sp.lists, { calendar: { Work: 'company/acme' }, reminders: {} });
  assert.strictEqual(L.parseSpaces(mk([{ slug: 'a', name: 'A', state: 'active' }])).lists, undefined);
  assert.deepStrictEqual(L.parseSpaces(L.spacesJson(sp)), sp);
  assert.strictEqual(L.spaceListOwner(sp.lists, 'calendar', 'Work'), 'company/acme');
  assert.strictEqual(L.spaceListOwner(sp.lists, 'calendar', 'Other'), 'me');
  assert.strictEqual(L.spaceListOwner(sp.lists, 'calendar', 'constructor'), 'me');
});
t('칸별 목록: 개인 칸은 전부(회사 목록엔 출처), 회사 칸은 정한 목록만, 없으면 읽지 않음', () => {
  const lists = { calendar: { Work: 'company/acme' }, reminders: {} };
  const labels = { 'company/acme': 'Acme' };
  const evs = [{ title: 'a', cals: ['Home'] }, { title: 'b', cals: ['Work'] }, { title: 'c' }];
  const me = L.spaceListFilter({ items: evs, kind: 'calendar', names: (e) => e.cals || [], space: 'me', lists, labels });
  assert.strictEqual(me.items.length, 3); assert.strictEqual(me.items[1].src, 'Acme'); assert.strictEqual(me.items[0].src, undefined); assert.strictEqual(me.needLists, false);
  const co = L.spaceListFilter({ items: evs, kind: 'calendar', names: (e) => e.cals || [], space: 'company/acme', lists, labels });
  assert.deepStrictEqual(co.items.map((e) => e.title), ['b']); assert.strictEqual(co.needLists, false);
  const none = L.spaceListFilter({ items: evs, kind: 'calendar', names: (e) => e.cals || [], space: 'company/acme', lists: null, labels });
  assert.deepStrictEqual(none.items, []); assert.strictEqual(none.needLists, true);
  const rem = L.spaceListFilter({ items: [{ list: 'Work' }, { list: 'Home' }], kind: 'reminders', names: (r) => [r.list], space: 'company/acme', lists, labels });
  assert.deepStrictEqual(rem.items, []); assert.strictEqual(rem.needLists, false);
  const day = [{ title: 't', time: '09:00', allDay: false, endDay: '', endTime: '10:00', cal: 'Home', loc: 'L', notes: 'secret', more: [{ endDay: '', endTime: '10:00', cal: 'Work', loc: '', notes: 'ok' }] }];
  const cd = L.spaceDayFilter({ events: day, space: 'company/acme', lists, labels });
  assert.strictEqual(cd.length, 1); assert.strictEqual(cd[0].cal, 'Work'); assert.strictEqual(cd[0].notes, 'ok'); assert.strictEqual(cd[0].more, undefined);
  assert.ok(!JSON.stringify(cd).includes('secret'));
  assert.strictEqual(L.spaceDayFilter({ events: day, space: 'me', lists, labels })[0].src, 'Acme');
});
t('칸별 목록: 회사 몫 사본에는 그 회사 목록만', () => {
  const lists = { calendar: { Work: 'company/acme', Other: 'company/beta' }, reminders: { R: 'company/acme' } };
  assert.deepStrictEqual(L.companyListsJson(lists, 'company/acme'), { v: 1, space: 'company/acme', calendar: ['Work'], reminders: ['R'] });
  assert.ok(!JSON.stringify(L.companyListsJson(lists, 'company/beta')).includes('Work'));
  assert.strictEqual(L.spaceListsEmpty(lists, 'company/zzz'), true);
});
t('캘린더 파서: 5번째 칸은 캘린더 이름(cals), 같은 일정이 여러 캘린더에 있으면 모은다', () => {
  const US = '\x1f'; const RS = '\x1e'; const now = new Date(2026, 10, 30, 9, 0);
  const out = ['2026-11-30', '14:00', '0', '회의', 'Home'].join(US) + RS + ['2026-11-30', '14:00', '0', '회의', 'Work'].join(US) + RS + ['2026-11-30', '15:00', '0', '옛 형식'].join(US) + RS;
  const r = L.parseCalendarOutput(out, now);
  assert.deepStrictEqual(r.map((e) => e.cals), [['Home', 'Work'], undefined]);
  const m = L.parseCalendarMonth(out, 2026, 11);
  assert.deepStrictEqual(m['2026-11-30'].map((e) => e.cals), [['Home', 'Work'], undefined]);
});
t('예약 space: 아침 요약만 회사 칸을 가질 수 있고 me 는 키를 두지 않는다', () => {
  const base = { id: 'b1', title: 't', kind: 'brief', days: 'weekdays', times: ['08:30'], inputs: ['todos'] };
  assert.strictEqual(L.schedNormalize({ ...base, space: 'company/acme' }, false).def.space, 'company/acme');
  assert.strictEqual('space' in L.schedNormalize({ ...base, space: 'me' }, false).def, false);
  assert.strictEqual(L.schedNormalize({ ...base, space: 'company/BAD' }, false).ok, false);
  assert.strictEqual(L.schedNormalize({ id: 'j', title: 't', kind: 'jobs', days: 'daily', times: ['08:00'], criteria: 'c', sources: [], links: [], space: 'company/acme' }, false).ok, false);
  assert.strictEqual(L.schedSpaceOf({ space: 'company/acme' }), 'company/acme'); assert.strictEqual(L.schedSpaceOf({}), 'me'); assert.strictEqual(L.schedSpaceOf({ space: 'x' }), 'me');
  const mkw = (id, space) => ({ id, space, parentId: null, reqKey: 'k' });
  const order = [mkw('m1', 'me'), mkw('c1', 'company/acme')];
  assert.strictEqual(L.schedReportTarget(order[0], order, (i) => order.find((w) => w.id === i), () => true, 'company/acme').id, 'c1');
  assert.strictEqual(L.schedReportTarget(order[1], order, (i) => order.find((w) => w.id === i), () => true).id, 'm1');
  assert.strictEqual(L.schedReportTarget(order[0], [order[0]], () => null, () => true, 'company/acme'), null);
});
t('main 연결: 예약이 칸 env 로 돌고 목록 거르기가 위젯 길에 걸려 있다', () => {
  assert.ok(/childEnv\(true, spEnv\.env\)/.test(srcText('main/schedules.js')));
  assert.ok(/keyOk, r\.space\)/.test(srcText('main/schedules.js')));
  assert.ok(/filterEvents/.test(srcText('main/state.js')) && /filterReminders/.test(srcText('main/inbox-setup.js')) && /filterMonth/.test(srcText('main/inbox-setup.js')) && /filterDay/.test(srcText('main/inbox-setup.js')));
  assert.ok(/openSpaceListsSettings/.test(srcText('renderer/renderer.js')));
});
t('설정: 「목록마다 쓸 칸」은 「캘린더」 묶음에 있어 회사 칸에서도 보인다', () => {
  const src = srcText('renderer/renderer.js');
  assert.ok(src.includes("if (g.id === 'cal') out.push(...spaceListsRows());"), '칸을 가리지 않고 「캘린더」 묶음에 둔다');
  assert.ok(!/if \(cur === 'me'\) await loadSpaceLists\(\)/.test(src), '회사 칸에서도 목록을 읽어야 한다');
});
t('claude 실행 줄: 칸 변수를 명령 바로 앞에 붙인다(셸 프로필이 덮지 못하게), 없으면 예전 그대로', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null, null, null, null, false, undefined), L.claudeLaunchCommand(sid, null));
  const c = L.claudeLaunchCommand(sid, null, null, null, null, false, { CLAUDE_CONFIG_DIR: '/co/acme/claude', MARU_DATA: '/co/acme/data', MARU_SPACE: 'company/acme', MARU_SPACE_NAME: 'Acme Co', MARU_SPACE_READS: '', EVIL: 'x' });
  assert.ok(c.includes('exec env CLAUDE_CONFIG_DIR=/co/acme/claude MARU_DATA=/co/acme/data MARU_SPACE=company/acme MARU_SPACE_NAME=Acme\\ Co MARU_SPACE_READS=\'\' claude'), c);
  assert.ok(!c.includes('EVIL'));
  const me = L.claudeLaunchCommand(sid, '/r/maru-claude.sh', null, null, null, false, { MARU_SPACE: 'me', MARU_SPACE_NAME: '', MARU_SPACE_READS: '[{"a":"b c"}]' });
  assert.ok(me.includes('exec env MARU_SPACE=me MARU_SPACE_NAME=\'\' MARU_SPACE_READS=\\[\\{\\"a\\":\\"b\\ c\\"\\}\\] /r/maru-claude.sh'), me);
  assert.ok(!/CLAUDE_CONFIG_DIR|MARU_DATA/.test(me)); // 개인 칸은 계정 폴더·data 를 바꾸지 않는다
  assert.ok(/claudeLaunchCommand\(sid, wrapper, resume, fresh, bin, pick, sp\.env(?:, forkLaunch)?\)/.test(srcText('main/workspaces.js')));
});
t('회사 settings: 개인 계정 파일은 /** 없이, realpath 별칭·다른 회사 폴더는 폴더 규칙으로', () => {
  const m = L.companySettingsMerge({ existing: null, claudeDir: '/co/a/claude', dataDir: '/co/a/data', personalClaude: '/Users/kim/.claude', personalData: '/Users/kim/maru/data', others: ['/co/b'], extraDeny: ['/priv/Users/kim/maru/data'], personalFiles: ['/Users/kim/.claude.json'] });
  const d = m.permissions.deny;
  assert.ok(d.includes('Read(//Users/kim/.claude.json)') && d.includes('Edit(//Users/kim/.claude.json)'));
  assert.ok(d.includes('Read(//priv/Users/kim/maru/data/**)') && d.includes('Read(//co/b/**)'));
  assert.ok(m.sandbox.credentials.files.some((x) => x.path === '/Users/kim/.claude.json' && x.mode === 'deny'));
  const again = L.companySettingsMerge({ existing: m, claudeDir: '/co/a/claude', dataDir: '/co/a/data', personalClaude: '/Users/kim/.claude', personalData: '/Users/kim/maru/data', others: ['/co/b'], extraDeny: ['/priv/Users/kim/maru/data'], personalFiles: ['/Users/kim/.claude.json'] });
  assert.deepStrictEqual(again, m); // 다시 합쳐도 같다(앱 시작·칸 전환마다 불러도 쓸데없이 바뀌지 않는다)
  const later = L.companySettingsMerge({ existing: m, claudeDir: '/co/a/claude', dataDir: '/co/a/data', personalClaude: '/Users/kim/.claude', personalData: '/Users/kim/maru/data', others: ['/co/b', '/co/c'] });
  assert.ok(later.permissions.deny.includes('Read(//co/c/**)')); // 나중에 등록한 회사도 먼저 있던 회사의 settings 에 들어간다
});
t('main 연결: 회사 settings 는 모든 회사를 목록 기준으로 다시 쓰고, 총괄은 active 회사에만', () => {
  const sp = srcText('main/spaces.js');
  assert.ok(/function syncCompanySettings/.test(sp) && /\.claude\.json/.test(sp) && /realOrNull\(path\.join\(ROOT, 'data'\)\)/.test(sp));
  assert.ok((sp.match(/syncCompanySettings\(/g) || []).length >= 6); // 등록·취소·로그인 확인·칸 전환·시작
  assert.ok(/SPACES\.syncCompanySettings\(/.test(srcText('main/workspaces.js')));
  assert.ok(/c\.state === 'active'/.test(srcText('main/workspaces.js').split('function ensureLead')[1].slice(0, 400)));
});
t('main 연결: 개인 -> 회사 사본(me--) 은 개인 경로를 env 로 받고, 레벨 개수에서 회사 쪽 me-- 를 뺀다', () => {
  const sp = srcText('main/spaces.js');
  assert.ok(/MARU_PERSONAL_CLAUDE: personalClaudeDir\(\)/.test(sp) && /MARU_PERSONAL_DATA: path\.join\(ROOT, 'data'\)/.test(sp));
  assert.ok(/s\.space !== 'me' && e\.name\.startsWith\('me--'\)/.test(srcText('main/state.js')));
});
t('main 연결: 할 일은 개인 칸, 대화 기록 폴더는 작업 공간의 칸, 회사 요청 채널', () => {
  const op = srcText('main/open-past.js');
  assert.ok(/fillNewSession\(text, dec\.reason, false, 'me'\)/.test(op) && /\(x\.space \|\| 'me'\) === sp/.test(op) && /addWorkspace\(real, undefined, null, false, \{ space: 'me' \}\)/.test(op));
  assert.ok(/projectsDirs\(w\.space \|\| 'me'\)/.test(op) && /claudeDirFor/.test(op));
  assert.ok(/projDirOf\(w\)/.test(srcText('main/state.js')) && !/SYS\.claudeDir\(\), 'projects'\)\)\) \|\| !real/.test(srcText('main/state.js')) && !/SYS\.claudeDir\(\), 'projects'/.test(srcText('main/read-send.js')));
  assert.ok(/companyDataDirs\(\)/.test(srcText('main/children.js')) && /L\.companyRequestOk\(item\.space/.test(srcText('main/children.js')));
  // 회사 칸 총괄의 maru open --project 는 회사 projects.txt 로 확인한다(개인 목록만 보면 project-unknown 으로 거절됐다, 2026-12-21)
  assert.ok(/registryKeys\(item\.space \|\| \(at0 \? at0\.space : null\)\)/.test(srcText('main/children.js')) && /registry: read\(ST\.dataRootOf\(space\)\)/.test(srcText('main/children.js')));
  assert.ok(/companyDataDirs\(\)\) parts\.push/.test(srcText('main/children.js')) && /L\.openProjectKeys\(parts, own\)/.test(srcText('main/children.js')));
  const sc = srcText('main/schedules.js');
  assert.ok(/companyDataDirs\(\)/.test(sc) && /company-jobs/.test(sc) && /space: item\.space/.test(sc));
});
t('개인 칸 총괄의 maru open --project: 회사 소속 프로젝트도 받는다(셸 owner 와 같은 규칙, 2026-12-25)', () => {
  const reg = (...keys) => keys.map((key) => ({ key }));
  const parts = [{ space: 'me', registry: reg('blog/post', 'dev/mine') }, { space: 'company/acme', registry: reg('api/fix', 'dev/theirs', 'both/a') }, { space: 'company/beta', registry: reg('both/b') }];
  const me = L.openProjectKeys(parts, 'me');
  assert.ok(me.has('blog/post') && me.has('dev/mine') && me.has('api/fix'));
  assert.ok(!me.has('dev/theirs'), '개인에도 있는 태그는 개인 것');
  assert.ok(!me.has('both/a') && !me.has('both/b'), '두 회사에 있는 태그는 소속을 모른다');
  assert.ok(!me.has('api/none'));
  assert.deepStrictEqual([...L.openProjectKeys(parts, 'company/acme')], ['api/fix', 'dev/theirs', 'both/a'], '회사 칸은 그 회사 목록만');
  assert.strictEqual(L.openProjectKeys(null, 'me').size, 0);
});
t('회사 data 의 요청: 칸이 다른 보낸 작업 공간·대상은 버린다', () => {
  assert.ok(L.companyRequestOk('company/acme', 'company/acme', null));
  assert.ok(L.companyRequestOk('company/acme', 'company/acme', 'company/acme'));
  assert.ok(!L.companyRequestOk('company/acme', 'me', null)); // 개인 칸 작업 공간 id 를 쓴 요청
  assert.ok(!L.companyRequestOk('company/acme', null, null)); // 모르는 작업 공간
  assert.ok(!L.companyRequestOk('company/acme', 'company/beta', null));
  assert.ok(!L.companyRequestOk('company/acme', 'company/acme', 'me')); // 대상이 개인 칸
  assert.ok(!L.companyRequestOk('company/acme', 'company/acme', 'company/beta'));
  assert.ok(!L.companyRequestOk('me', 'me', null) && !L.companyRequestOk('company/BAD', 'company/BAD', null));
});
t('회사 칸 상태 폴더: 프롬프트·보고·상태 파일·작업 공간 사본은 그 칸 data 기준', () => {
  const st = srcText('main/state.js');
  assert.ok(/function dataRootOf\(space\)/.test(st) && /STATE_DIR = \(space\)/.test(st) && /PROMPT_DIR = \(space\)/.test(st));
  assert.ok(/STATE_DIR\(w\.space\), w\.sessionId \+ '\.json'/.test(st));
  const ch = srcText('main/children.js');
  assert.ok(/PROMPT_DIR\(parent\.space\)/.test(ch) && /STATE_DIR\(w\.space\), 'reports', w\.id/.test(ch));
  assert.ok(/function saveCompanyWs/.test(srcText('main/workspaces.js')) && /e\.space === cd\.space/.test(srcText('main/workspaces.js')));
});

t('세션 id 로 칸을 정한다(훅 파일 읽기): 작업 공간의 칸, 못 찾으면 개인', () => {
  const list = [{ id: 'a', space: 'me', claudeSid: 'sid-me-1' }, { id: 'b', space: 'company/acme', claudeSid: 'sid-co-1', resumeSid: 'sid-co-r' }, { id: 'c', space: 'company/acme' }];
  assert.strictEqual(L.spaceOfSid(list, 'sid-co-1'), 'company/acme');
  assert.strictEqual(L.spaceOfSid(list, 'sid-co-r'), 'company/acme');
  assert.strictEqual(L.spaceOfSid(list, 'sid-me-1'), 'me');
  assert.strictEqual(L.spaceOfSid(list, 'sid-none'), 'me');
  assert.strictEqual(L.spaceOfSid(list, 'hook-uuid', (w) => (w.id === 'c' ? 'hook-uuid' : null)), 'company/acme');
  assert.strictEqual(L.spaceOfSid(null, 'x'), 'me');
  assert.strictEqual(L.spaceOfSid(list, ''), 'me');
});
t('읽기 쪽 훅 파일(대화·활동·질문·파일목록·표면·ctx)은 칸 state 폴더로 연결된다', () => {
  const st = srcText('main/state.js'); const rs = srcText('main/read-send.js'); const ak = srcText('main/ask.js');
  assert.ok(/talkFileOf = \(sid, space\)/.test(st) && /actFileOf = \(sid, space\)/.test(st) && /stateDirOfSid/.test(st));
  assert.ok(/talkFileOf\(sid, w\.space\)/.test(rs) && /actFileOf\(ST\.talkSid\(w\), w\.space\)/.test(rs) && /STATE_DIR\(w\.space\), w\.sessionId \+ '\.surf\.jsonl'|const dir = STATE_DIR\(w\.space\)/.test(rs));
  assert.ok(!/STATE_DIR\(\)/.test(rs.replace(/\/\/.*$/gm, '')));
  assert.ok(/askDirOf\(sid\)/.test(ak) && !/STATE_DIR\(\)/.test(ak));
  assert.ok(/ctxFile = \(w\) => .*STATE_DIR\(w\.space\)/.test(st));
});

t('플랜 이름: auth status 의 값을 보기 좋게 바꾸고, 모르면 빈 글이며 지금 칸 계정 것만 쓴다', () => {
  assert.deepStrictEqual(['max', 'team', 'pro', 'enterprise', 'team_premium'].map(L.planLabel), ['Max', 'Team', 'Pro', 'Enterprise', 'Team Premium']);
  for (const bad of ['?', '', null, undefined, 5, '<b>', 'x'.repeat(30)]) assert.strictEqual(L.planLabel(bad), '');
  const src = srcText('renderer/renderer-spaces.js'); const line = src.split('\n').find((l) => l.includes('function spPlanNow()'));
  const at = (spCur, spChecks, spAcct, spMeAcct) => new Function('spCur', 'spChecks', 'spAcct', 'spMeAcct', line + '; return spPlanNow();')(spCur, spChecks, spAcct, spMeAcct);
  const co = { acme: { plan: 'Team' } }; const me = { plan: 'Max' };
  assert.strictEqual(at('me', {}, co, me), 'Max'); assert.strictEqual(at('company/acme', {}, co, me), 'Team');
  assert.strictEqual(at('company/acme', { acme: false }, co, me), ''); assert.strictEqual(at('company/zed', {}, co, me), ''); assert.strictEqual(at('me', {}, co, false), '');
  assert.ok(/function spRenderAll\(\) \{[^\n]*wgSetPlan\(spPlanNow\(\)\)/.test(src));
  assert.ok(/d\.id === 'usage' && wgPlan \? t \+ ' \(' \+ wgPlan \+ '\)' : t/.test(srcText('renderer/renderer-widgets.js')));
  assert.ok(/spacesSetLast\(k\)\.then\(\(\) => poll\(\)/.test(src), '⌘숫자로 칸이 바뀌어도 바로 다시 읽는다');
});
t('플랜 사용량은 지금 칸 data 에서 읽고, 값이 없으면 개인 값 대신 없다고 적는다', () => {
  const st = srcText('main/state.js'); const fn = st.slice(st.indexOf('function readUsage()'), st.indexOf('const memCountCache'));
  const files = { '/p/usage.json': 7, '/c/usage.json': 61 }; let cur = 'me'; let reads = 0;
  const run = new Function('env', 'with (env) { const usageCache = { file: "", mtime: -1, size: -1, val: null }; let fakeUsage = null; ' + fn + '; return readUsage; }')({
    FAKE_USAGE: null, ROOT: '/r', SMOKE: false, TEST_UI: null, TEST_FX: null, FAKE_PROJ: false, path,
    dataRootOf: (s) => (s === 'me' ? '/p' : s === 'company/a' ? '/c' : '/none'),
    require: () => ({ curSpace: () => cur }),
    fs: { lstatSync: (f) => { if (!(f in files)) throw new Error('ENOENT'); return { isFile: () => true, mtimeMs: 1, size: 9 }; } },
    readHead: (f) => { reads++; return { text: String(files[f]) }; },
    L: { USAGE_MAX_BYTES: 4096, parseUsage: (x) => Number(x) },
  });
  assert.strictEqual(run(), 7); assert.strictEqual(run(), 7); assert.strictEqual(reads, 1, '같은 칸은 캐시');
  cur = 'company/a'; assert.strictEqual(run(), 61, '시각·크기가 같아도 칸이 바뀌면 다시 읽는다');
  cur = 'company/b'; assert.strictEqual(run(), null, '값이 없는 회사는 null');
  cur = 'me'; assert.strictEqual(run(), 7);
  const cl = st.slice(st.indexOf('function clearCompanyUsage('), st.indexOf('// 레벨·「기억 N개」')); const gone = [];
  const clear = new Function('fs', 'path', 'ROOT', 'dataRootOf', cl + '; return clearCompanyUsage;')({ unlinkSync: (f) => gone.push(f) }, path, '/r', (s) => '/co/' + s.slice(8));
  clear('company/a'); clear('me'); clear(undefined); assert.deepStrictEqual(gone, ['/co/a/usage.json'], '로그인을 지운 회사 것만 지운다');
  assert.ok(/still-in[^\n]*\n[^\n]*clearCompanyUsage\('company\/' \+ slug\)/.test(srcText('main/spaces.js')));
  const side = srcText('renderer/renderer-side.js');
  assert.ok(/\$\('u-none'\)\.hidden = !!v/.test(side) && /\$\('usage'\)\.hidden = false/.test(side));
  assert.ok(/spacesSetLast\(space\)[^\n]*\n[^\n]*poll\(\)/.test(srcText('renderer/renderer-spaces.js')));
});

t('읽기 화면 캡처 모드(spacesread·spacesmeetread)와 풀림 띠 자리·첫 만남 카드 자리', () => {
  for (const f of ['main/state.js', 'main/read-send.js', 'renderer/renderer-side.js']) assert.ok(srcText(f).includes('spacesmeetread') && srcText(f).includes('spacesread'), f);
  assert.ok(/'spacesread'/.test(srcText('main/spaces.js')) && /spacesmeetread/.test(srcText('main/spaces.js')));
  const html = srcText('renderer/index.html'); assert.ok(html.indexOf('id="space-exp"') > html.indexOf('class="read-top"') && html.indexOf('id="space-exp"') < html.indexOf('id="read-drop"'));
  assert.ok(/\.space-exp\{[^}]*position:static/.test(srcText('renderer/style.css')));
  assert.ok(/getBoundingClientRect/.test(srcText('renderer/renderer-spaces.js').split('function spMeetPaint')[1].split('async function spMeetAnswer')[0]));
});

t('main 조각의 먼저 내보내는 이름은 모두 함수 선언이다(const 화살표면 시작 때 TDZ 로 앱이 안 뜬다)', () => {
  for (const f of ['main/spaces.js']) {
    const src = srcText(f);
    const m = src.match(/Object\.assign\(module\.exports, \{([\s\S]*?)\}\);/);
    assert.ok(m, f);
    for (const n of m[1].split(/[\s,]+/).filter(Boolean)) assert.ok(new RegExp('function ' + n + '\\b').test(src), f + ': ' + n);
  }
});

// ---- 터미널 없는 회사 로그인·이름 바꾸기·칸 옮기기 ----
t('회사 로그인 출력 읽기: 허용 주소만, 코드 요청, 성공', () => {
  const r = L.authLoginParse('\x1b[1mOpening browser…\x1b[0m\r\nIf it did not open: https://claude.ai/oauth/authorize?code=true&state=x)\r\nPaste code here if prompted > ');
  assert.strictEqual(r.url, 'https://claude.ai/oauth/authorize?code=true&state=x'); assert.strictEqual(r.needCode, true); assert.strictEqual(r.success, false);
  assert.strictEqual(L.authLoginParse('https://evil.example/claude.ai Login successful').url, '');
  assert.strictEqual(L.authLoginParse('Login successful. Press Enter').success, true);
  for (const u of ['https://platform.claude.com/x', 'https://console.anthropic.com/a']) assert.ok(L.authLoginUrlOk(u), u);
  for (const u of ['http://claude.ai/x', 'https://claude.ai.evil.com/x', 'https://u:p@claude.ai/', 'https://claude.ai:444/', 'javascript:alert(1)', 'https://xclaude.ai/']) assert.ok(!L.authLoginUrlOk(u), u);
  assert.ok(L.authCodeOk(' abc#def ') && !L.authCodeOk('') && !L.authCodeOk('a\nb') && !L.authCodeOk('x'.repeat(513)) && !L.authCodeOk(5));
});
t('회사 이름 바꾸기 검사: 폴더는 그대로, 빈 이름·같은 이름·겹치는 이름', () => {
  assert.deepStrictEqual(L.spaceRenameCheck('  Acme Korea ', SP, 'acme'), { ok: true, name: 'Acme Korea', reason: '' });
  assert.strictEqual(L.spaceRenameCheck('  ', SP, 'acme').reason, 'empty');
  assert.strictEqual(L.spaceRenameCheck('Acme', SP, 'acme').reason, 'same');
  assert.strictEqual(L.spaceRenameCheck('zeta', SP, 'acme').reason, 'exists');
  assert.strictEqual(L.spaceRenameCheck('New', SP, 'nope').reason, 'no-company');
  assert.strictEqual(L.spaceRenameCheck('가'.repeat(50), SP, 'acme').name.length, 40);
});
t('칸 옮기기(⌘⌥←/→): 개인 → active 회사 순서, 끝에서는 그대로', () => {
  assert.strictEqual(L.spaceStep(SP, 'me', 1), 'company/acme');
  assert.strictEqual(L.spaceStep(SP, 'company/acme', 1), 'company/zeta');
  assert.strictEqual(L.spaceStep(SP, 'company/zeta', 1), null);
  assert.strictEqual(L.spaceStep(SP, 'company/acme', -1), 'me');
  assert.strictEqual(L.spaceStep(SP, 'me', -1), null);
  assert.strictEqual(L.spaceStep(null, 'me', 1), null);
  const w = srcText('main/workspaces.js'); assert.ok(/CmdOrCtrl\+Alt\+Right/.test(w) && /CmdOrCtrl\+Alt\+Left/.test(w));
});
// ---- 회사 칸 로그인 계정 보이기·바꾸기 ----
t('auth status 에서 계정 표시 값만 거른다, 같은 계정은 이메일로', () => {
  const j = (o) => JSON.stringify({ loggedIn: true, ...o });
  assert.deepStrictEqual(L.authAccount(j({ email: 'kim@acme.example', orgName: 'Acme', orgId: 'o-1' })), { email: 'kim@acme.example', org: 'Acme', orgId: 'o-1' });
  assert.strictEqual(L.authAccount(JSON.stringify({ loggedIn: false, email: 'a@b.c' })), null);
  assert.strictEqual(L.authAccount('nope'), null);
  assert.strictEqual(L.authAccount(j({ email: 'bad\nmail@x.y' })).email, '');
  assert.strictEqual(L.authAccount(j({ email: 'no-at' })).email, '');
  assert.strictEqual(L.authAccount(j({ orgName: 'x'.repeat(81) })).org, '');
  const a = { email: 'Kim@Acme.example' }; const b = { email: 'kim@acme.example' };
  assert.ok(L.authSameAccount(a, b) && !L.authSameAccount(a, { email: 'lee@acme.example' }) && !L.authSameAccount(a, { email: '' }) && !L.authSameAccount(null, b));
});
t('로그인 계정 바꾸기: 확인 창 뒤 그 회사 폴더만 auth logout, 풀렸는지 다시 본다', () => {
  const sp = srcText('main/spaces.js'); const pre = srcText('preload.js'); const rs = srcText('renderer/renderer-spaces.js');
  assert.ok(/ipcMain\.handle\('spaces:logout'/.test(sp) && /\['auth', 'logout'\]/.test(sp) && /W\.box\(/.test(sp) && /still-in/.test(sp));
  assert.ok(/companyAuthEnv\(\{ CLAUDE_CONFIG_DIR: p\.claude/.test(sp));
  assert.ok(pre.includes('spacesLogout:') && /spRelogin\(/.test(rs) && /sp\.menu\.relogin/.test(rs) && /'sp\.same'/.test(rs));
});
t('회사 칸 첫 실행 화면 없애기: 첫 실행 완료·테마 기본값·폴더 신뢰를 채우고 있는 값은 그대로', () => {
  const m = L.companyFirstRunMerge(null, { theme: 'light', trustDirs: ['/Users/x/maru', '/Users/x/work', 'rel', 5] });
  assert.strictEqual(m.hasCompletedOnboarding, true); assert.strictEqual(m.theme, 'light');
  assert.deepStrictEqual(Object.keys(m.projects).sort(), ['/Users/x/maru', '/Users/x/work']);
  assert.strictEqual(m.projects['/Users/x/maru'].hasTrustDialogAccepted, true);
  const keep = L.companyFirstRunMerge({ theme: 'dark-daltonized', oauthAccount: { a: 1 }, projects: { '/Users/x/maru': { allowedTools: ['x'] } } }, { theme: 'light', trustDirs: ['/Users/x/maru'] });
  assert.strictEqual(keep.theme, 'dark-daltonized'); assert.deepStrictEqual(keep.oauthAccount, { a: 1 });
  assert.deepStrictEqual(keep.projects['/Users/x/maru'], { allowedTools: ['x'], hasTrustDialogAccepted: true });
  assert.strictEqual(L.companyFirstRunMerge(keep, { trustDirs: ['/Users/x/maru'] }), null); // 바꿀 것이 없으면 쓰지 않는다
  const sp = srcText('main/spaces.js'); const ws = srcText('main/workspaces.js');
  assert.ok(/SPACES\.ensureCompanyFirstRun\(w\.space, w\.cwd\)/.test(ws) && /ensureCompanyFirstRun\('company\/' \+ slug\)/.test(sp));
});
t('⌘숫자 이동은 지금 칸의 세션만 센다(칸 전환 때 메뉴를 다시 맞춘다)', () => {
  const ws = srcText('main/workspaces.js'); const sp = srcText('main/spaces.js');
  assert.ok(/const visibleWsIds = \(\) => L\.visibleWsIds\(L\.hierarchyOrder\(L\.spaceRailList\(\[\.\.\.wss\.values\(\)\]\.filter\(\(w\) => w\.done !== true\), SPACES\.curSpace\(\)\)\)/.test(ws));
  assert.ok(/cur = space;[\s\S]{0,200}syncMenu\(\)/.test(sp));
  const list = [{ id: 'a', space: 'me' }, { id: 'b', space: 'company/acme' }, { id: 'c' }];
  assert.deepStrictEqual(L.spaceRailList(list, 'company/acme').map((w) => w.id), ['b']);
  assert.deepStrictEqual(L.spaceRailList(list, 'me').map((w) => w.id), ['a', 'c']);
});
t('⌘숫자 힌트·⌘⇧↑↓ 도 지금 칸 목록으로 센다, 객체가 아닌 .claude.json 은 덮어쓰지 않는다', () => {
  assert.ok(srcText('renderer/renderer-side.js').includes('Lib.visibleWsIds(Lib.hierarchyOrder(spVisible(wsList)), wsCollapsedIds, activeId)'));
  assert.ok(srcText('renderer/renderer.js').includes('Lib.visibleWsIds(Lib.hierarchyOrder(spVisible(wsList)), wsCollapsedIds, activeId)'));
  for (const bad of [[], 'x', 5]) assert.strictEqual(L.companyFirstRunMerge(bad, { trustDirs: ['/a'] }), null);
});
t('「개인」 단추는 개인 칸으로 간다(로그인 키 ~me 와 섞이지 않는다)', () => {
  const rs = srcText('renderer/renderer-spaces.js');
  assert.ok(rs.includes("me.addEventListener('click', () => spGo('me'));") && !/spGo\('~me'\)/.test(rs));
  assert.ok(!L.validSpace('~me'));
});
// ---- 칸을 따르는 영역(회사 칸에서 개인 자료를 보거나 개인 쪽에 쓰지 않는다): 소스 시험 ----
t('칸 따르기: 위젯·결정 후보·스쿼드는 지금 칸의 data 와 환경으로 돈다', () => {
  const w = srcText('main/widgets.js'); const c = srcText('main/candidates.js'); const i = srcText('main/inbox-setup.js');
  assert.ok(/const dataDir = \(\) => ST\.dataRootOf\(require\('\.\/spaces'\)\.curSpace\(\)\)/.test(w) && w.includes('ST.spaceVarsOf()') && !w.includes("path.join(ROOT, 'data')"));
  assert.ok(c.includes('ST.spaceVarsOf()') && c.includes("ST.dataRootOf(require('./spaces').curSpace())") && !c.includes("MARU_DATA: path.join(ROOT, 'data')"));
  const a = i.indexOf('function squadsCli('); const b = i.indexOf('async function checkSquad(');
  assert.ok(a > 0 && b > a);
  const body = i.slice(a, b);
  assert.ok(body.includes('ST.spaceVarsOf()') && body.includes('MARU_DATA: spData()') && body.includes('MARU_SKILLS_DIR: ST.userSkillsDir()') && !body.includes("path.join(ROOT, 'data')"));
});
t('칸 따르기: 스킬 제안·휴지·이전판·설치는 지금 칸, 설치 확인 창은 칸 경로를 쓴다', () => {
  const i = srcText('main/inbox-setup.js'); const s = srcText('main/state.js');
  assert.ok(/const proposalBase = .*spData\(\)/.test(i) && /const skillTrashDir = .*spData\(\)/.test(i) && /const skillHistDir = .*spData\(\)/.test(i));
  assert.ok(i.includes("path.join(spData(), 'squads', slug)"));
  assert.ok(!i.includes("'~/.claude/skills/' + slug })") && i.includes('dlg.skInstall.destCo') && i.includes('ST.userSkillsDir(spaceAtAsk)') && i.includes('curSp() !== spaceAtAsk'));
  assert.ok(/function userSkillsDir\(space\)[^\n]*claudeDirFor/.test(s) && !/function userSkillsDir\([^\n]*homedir/.test(s));
});
t('칸 따르기: 입력창 명령 목록은 그 작업 공간 칸의 계정 폴더만 읽는다', () => {
  const r = srcText('main/read-send.js');
  const a = r.indexOf('function commandItemsReal('); const b = r.indexOf('function cmdItemsOf(');
  const body = r.slice(a, b);
  assert.ok(a > 0 && b > a && body.includes('claudeDirFor(space)') && !body.includes('os.homedir()') && !body.includes("path.join(home, '.claude')"));
  assert.ok(r.includes('commandItemsReal(w.cwd, w.space)'));
});
t('칸 따르기: 연 적 있는 폴더 목록은 칸별(회사 칸은 그 회사 data), 읽기·빼기·비우기·신뢰 판정이 같은 칸을 쓴다', () => {
  const k = srcText('main/children.js'); const i = srcText('main/inbox-setup.js'); const w = srcText('main/workspaces.js');
  assert.ok(k.includes("path.join(app.getPath('userData'), `child-dirs-${space.slice(8)}.json`)") && k.includes('function dirsOf(space)') && k.includes('function setDirs(space, list)'));
  assert.ok(k.includes('approved: dirsOf((wsOf(parentId) || {}).space)') && k.includes('approveDir(keyNow, stampNow, par && par.space)'));
  assert.ok(i.includes('const dirsSpace') && i.includes('KIDS.dirsOf(sp)') && i.includes('KIDS.setDirs(sp, [])') && i.includes('KIDS.setDirs(w.space, list)'), '설정 구획이 정한 칸(없으면 지금 칸)을 쓴다');
  assert.ok(/cur !== 'me' && space !== cur \? null/.test(i), '회사 칸에서는 그 회사 밖 칸을 거절한다(한 방향 공유)');
  assert.ok(!/S\.approved\.list/.test(i) && w.includes('KIDS.dirsOf(w.space)'));
});
t('칸 따르기: 읽기 보내기 로그·피드백은 그 작업 공간 칸의 data 에 쓴다', () => {
  const r = srcText('main/read-send.js');
  assert.ok(r.includes("path.join(ST.dataRootOf(space), 'logs')") && r.includes("path.join(ST.dataRootOf(w.space), 'state')"));
});
t('칸 따르기: lead-guard 는 CLAUDE_CONFIG_DIR 를 마루 자기 폴더로 보고 MARU_DATA 의 profile.json 을 읽는다, 첫 만남은 계정 폴더 변수를 따른다', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'lead-guard.sh'), 'utf8');
  assert.ok(g.includes("os.environ.get('CLAUDE_CONFIG_DIR'") && g.includes("OWN.append(os.path.realpath(cc))") && g.includes("os.environ.get('MARU_DATA'") && !g.includes("os.path.join(root, 'data', 'profile.json')"));
  const f = fs.readFileSync(path.join(__dirname, '..', '..', '.claude', 'skills', 'first-meeting', 'SKILL.md'), 'utf8');
  assert.ok(f.includes('$CLAUDE_CONFIG_DIR/CLAUDE.md'));
});

t('회사 칸에도 마루 블록·스킬을 같은 원본으로 깐다(claude-assets.sh)', () => {
  const root = path.join(__dirname, '..', '..');
  const m = srcText('main/spaces.js');
  assert.ok(/function syncCompanyAssets\(p\)/.test(m) && /claude-assets\.sh/.test(m));
  assert.ok(/c\.state === 'active'\) syncCompanyAssets\(p\)/.test(m));
  assert.ok(!/personalClaudeDir\(\)[^\n]*claude-assets/.test(m));
  const i = fs.readFileSync(path.join(root, 'install.sh'), 'utf8');
  assert.ok(i.includes('claude-assets.sh') && i.includes('maru_claude_block') && i.includes('maru_skill_copy'));
  const u = fs.readFileSync(path.join(root, 'uninstall.sh'), 'utf8');
  assert.ok(u.includes('maru-company') && u.includes('claude-md-remove --file "$cdir/CLAUDE.md"'));
  assert.ok(u.includes('hook-remove --settings "$cdir/settings.json"') && u.includes('hook-list --file'), '회사 settings.json 의 마루 훅도 제거');
});
t('회사 칸 점검 지적: 인증 변수 정리·승인 목록 위치·로고 도메인·초기화 수·훅 결과', () => {
  const sys = srcText('main/system.js'); const sp = srcText('main/spaces.js');
  const list = (s) => (s.match(/PERSONAL_AUTH_ENV = (\[[^\]]*\])/) || [])[1];
  assert.ok(list(sys) && list(sys) === list(sp), '개인 인증 변수 목록이 system.js 와 spaces.js 에서 같다');
  const a = sys.indexOf('function childEnv('); const body = sys.slice(a, a + 1600);
  assert.ok(body.includes("startsWith('company/')") && body.includes('PERSONAL_AUTH_ENV'), 'childEnv 가 회사 칸이면 개인 인증 변수를 뺀다');
  assert.ok(!srcText('main/children.js').includes("ST.dataRootOf(space), 'state', 'child-dirs.json'"), '승인 목록은 회사 data 에 두지 않는다');
  assert.ok(sys.includes('mcpKnownDomain') && srcText('main/mcp-connect.js').includes('SYS.mcpKnownDomain(space, d)'));
  assert.ok(srcText('main/inbox-setup.js').includes('.filter((m) => !m.space).length'), '개인 초기화의 기억 수는 개인 것만');
  assert.ok(srcText('main/inbox-setup.js').includes("reason: 'hooks-source'"));
});
t('사용자 칩 둘째 줄: 지금 칸 로그인 계정을 괄호로(긴 로컬 부분은 앞 8자…@도메인)', () => {
  assert.strictEqual(L.acctShort('kim@acme.example'), 'kim@acme.example');
  assert.strictEqual(L.acctShort('averyveryverylongname@acme.example'), 'averyver…@acme.example');
  assert.strictEqual(L.acctShort('bad'), ''); assert.strictEqual(L.acctShort(null), '');
  const rs = srcText('renderer/renderer-spaces.js'); const html = srcText('renderer/index.html'); const css = srcText('renderer/style.css');
  assert.ok(/function spAcctPaint\(\)/.test(rs) && /spAcctPaint\(\); \}/.test(rs) && /spacesMyAccount\(\)/.test(rs));
  assert.ok(html.includes('id="user-acct"') && html.includes('aria-describedby="user-acct"'));
  assert.ok(css.includes('.rail .uname,.rail .uwho{display:none}') && css.includes('.rail.open .uwho{display:flex}'));
  assert.ok(/ipcMain\.handle\('spaces:my-account'/.test(srcText('main/spaces.js')) && srcText('preload.js').includes('spacesMyAccount:'));
});
t('오늘 할 일은 지금 칸의 data 에서 읽는다(회사 칸에 개인 할 일을 보이지 않음), 칸 전환 때 다시 읽는다', () => {
  const st = srcText('main/state.js'); const sp = srcText('main/spaces.js');
  assert.ok(/function readTodoParts\(\)/.test(st) && /path\.join\(src\.data, 'todos\.txt'\)/.test(st) && !/path\.join\(ROOT, 'data', 'todos\.txt'\)/.test(st));
  assert.ok(/L\.viewSourceScopes\(cur, r \? r\.companies : \[\]\)/.test(st), '출처는 viewSourceScopes 가 정한다(회사를 못 찾으면 개인 것으로 대신 보이지 않는다)');
  assert.ok(/cur = space;[\s\S]{0,400}require\('\.\/state'\)\.refresh\(\)/.test(sp));
});
t('modelJsonSplit: 결과 JSON 이면 글과 바깥 JSON, 아니면 받은 글 그대로', () => {
  const outer = { type: 'result', result: '첫 줄\n둘째', usage: { input_tokens: 1 }, num_turns: 2 };
  assert.deepStrictEqual(L.modelJsonSplit(`${JSON.stringify(outer)}\n`), { text: '첫 줄\n둘째', outer });
  assert.deepStrictEqual(L.modelJsonSplit('그냥 글'), { text: '그냥 글', outer: null });
  assert.deepStrictEqual(L.modelJsonSplit('{"type":"result","result":"x"}'), { text: '{"type":"result","result":"x"}', outer: null });
  assert.deepStrictEqual(L.modelJsonSplit('{"a":'), { text: '{"a":', outer: null });
  assert.deepStrictEqual(L.modelJsonSplit(null), { text: '', outer: null });
  assert.strictEqual(L.modelJsonSplit(JSON.stringify({ type: 'result', usage: {}, result: 3 })).text, '');
});
t('tokenLedgerLine: 숫자와 종류 이름만, 실패·형식 밖 값', () => {
  const outer = { type: 'result', result: '비밀 글', session_id: 'SID', is_error: false, num_turns: 2, duration_ms: 900, usage: { input_tokens: 5, cache_creation_input_tokens: 6, cache_read_input_tokens: 7, output_tokens: 8 } };
  const at = new Date('2026-12-17T00:00:00Z');
  const line = L.tokenLedgerLine('done-judge', 'haiku', outer, 0, 123, at);
  assert.deepStrictEqual(JSON.parse(line), { t: '2026-12-17T00:00:00.000Z', kind: 'done-judge', model: 'haiku', in: 5, cw: 6, cr: 7, out: 8, turns: 2, ms: 900, ok: true, rc: 0, var: 123 });
  assert.ok(line.endsWith('\n') && !/비밀|SID/.test(line));
  assert.strictEqual(L.tokenLedgerLine('Bad Kind', 'haiku', outer, 0, 1, at), '');
  assert.strictEqual(L.tokenLedgerLine(null, 'haiku', outer, 0, 1, at), '');
  const fail = JSON.parse(L.tokenLedgerLine('sort', 'son net', null, -1, undefined, at));
  assert.deepStrictEqual(fail, { t: '2026-12-17T00:00:00.000Z', kind: 'sort', ok: false, nojson: true, rc: 255 });
  assert.strictEqual(JSON.parse(L.tokenLedgerLine('widget', 'sonnet', { ...outer, is_error: true }, 0, 1, at)).ok, false);
  assert.strictEqual(JSON.parse(L.tokenLedgerLine('widget', 'sonnet', outer, 1, 1, at)).ok, false);
  assert.strictEqual(JSON.parse(L.tokenLedgerLine('widget', 'sonnet', { usage: { input_tokens: -3, output_tokens: '9' } }, 0, 1, at)).in, 0);
});
t('viewSourceScopes: 개인 칸은 개인 + active 회사, 회사 칸은 그 회사 하나(개인·보관·대기 없음)', () => {
  const cs = SP.companies;
  assert.deepStrictEqual(L.viewSourceScopes('me', cs).map((s) => s.space), ['me', 'company/acme', 'company/zeta']);
  assert.deepStrictEqual(L.viewSourceScopes('company/acme', cs), [{ space: 'company/acme', name: 'Acme', company: true }]);
  assert.deepStrictEqual(L.viewSourceScopes('company/beta', cs), []); // 대기
  assert.deepStrictEqual(L.viewSourceScopes('company/old', cs), []); // 보관
  assert.deepStrictEqual(L.viewSourceScopes('company/nope', cs), []);
  for (const bad of [undefined, null, '', 'x', 'company/', 'me/../x']) assert.deepStrictEqual(L.viewSourceScopes(bad, cs), []);
  assert.ok(!L.viewSourceScopes('company/zeta', cs).some((s) => s.space === 'me'));
});
t('오늘 할 일 합치기: 항목에 주인 칸, 완료 표시는 출처별 파일로만 거른다', () => {
  const p = (txt) => L.parseTodos(txt);
  const me = { space: 'me', name: '', company: false };
  const co = { space: 'company/acme', name: 'Acme', company: true };
  const parts = [
    { space: 'me', items: L.annotateTodos(p('home|5|Water plants|run it'), me) },
    { space: 'company/acme', items: L.annotateTodos(p('home|5|Water plants|run it\nacme|6|Ship report|'), co) },
  ];
  assert.deepStrictEqual(parts[0].items.map((x) => [x.space, x.spaceName]), [['me', undefined]]);
  assert.deepStrictEqual(parts[1].items.map((x) => [x.space, x.spaceName]), [['company/acme', 'Acme'], ['company/acme', 'Acme']]);
  const now = 1800000000;
  const mark = L.makeTodoDone(parts[1].items[0], 'done', now); // 회사 쪽 표시
  const all = L.filterTodosBySource(parts, { me: [], 'company/acme': [mark] }, now, L.filterTodos);
  assert.deepStrictEqual(all.map((x) => x.title), ['Water plants', 'Ship report']); // 개인의 같은 제목은 남는다
  assert.strictEqual(all[0].space, 'me');
  const both = L.filterTodosBySource(parts, { me: [mark] }, now, L.filterTodos); // 주인이 아닌 파일의 표시는 다른 칸 항목을 가리지 않는다
  assert.strictEqual(both.length, 3 - 1);
  assert.strictEqual(L.annotateTodos(p('home|5|x|'), me)[0].spaceName, undefined);
});
t('프로젝트 주인 칸: 레지스트리·일지·상태 순, 개인이 먼저, 합치기·쓰기 몫·칸이 다른 합치기 거절', () => {
  const reg = (k, title) => { const [tag, slug] = k.split('/'); return { key: k, tag, slug, title }; };
  const parts = [
    { space: 'me', registry: [reg('home/garden', 'Garden')], entries: [{ tag: 'misc', slug: null }], todos: [], state: { 'home/garden': { status: 'done' } } },
    { space: 'company/acme', registry: [reg('acme/site', 'Site'), reg('home/garden', 'Dup')], entries: [{ tag: 'acme', slug: 'site' }, { tag: 'ops', slug: null }], todos: [{ tag: 'team', title: 't' }], state: { 'acme/site': { status: 'done', doneAt: '2026-12-01' }, 'home/garden': { status: 'open' } } },
  ];
  const own = L.projectOwnerMap(parts);
  assert.strictEqual(own.get('home/garden'), 'me'); // 겹치면 개인
  assert.strictEqual(own.get('acme/site'), 'company/acme');
  assert.strictEqual(own.get('misc'), 'me'); assert.strictEqual(own.get('ops'), 'company/acme'); assert.strictEqual(own.get('team'), 'company/acme');
  const merged = L.mergeProjectStates(parts, own);
  assert.deepStrictEqual(merged, { 'home/garden': { status: 'done' }, 'acme/site': { status: 'done', doneAt: '2026-12-01' } }); // 주인 아닌 파일의 값은 버림
  const next = { ...merged, 'acme/site': { status: 'open' } };
  assert.deepStrictEqual(L.projectStateSlice(next, own, 'company/acme', 'me'), { 'acme/site': { status: 'open' } });
  assert.deepStrictEqual(L.projectStateSlice(next, own, 'me', 'me'), { 'home/garden': { status: 'done' } });
  assert.strictEqual(L.sameProjectSpace(own, 'acme/site', 'home/garden'), false);
  assert.strictEqual(L.sameProjectSpace(own, 'home/garden', 'home/garden'), true);
  const list = [{ key: 'a/x', kind: 'project', status: 'open', tag: 'a', space: 'me' }, { key: 'a/y', kind: 'project', status: 'open', tag: 'a', space: 'company/acme' }, { key: 'a/z', kind: 'project', status: 'open', tag: 'a', space: 'me' }];
  assert.strictEqual(L.canMerge(list, 'a/x', 'a/y'), false);
  assert.strictEqual(L.canMerge(list, 'a/x', 'a/z'), true);
});
t('일지·하루 회고 합치기: 날짜 내림차순, 개인 칸에서만 회사 회고에 [이름] 꼬리표, 회사 칸(출처 하나)은 그대로', () => {
  const e = (day, tag) => ({ day, tag, time: '09:00', kind: 'done', importance: 5, slug: null, text: 'x', seq: 0 });
  assert.deepStrictEqual(L.mergeSourceEntries([[e('2026-12-01', 'a'), e('2026-11-30', 'a')], [e('2026-12-02', 'b')]]).map((x) => x.day), ['2026-12-02', '2026-12-01', '2026-11-30']);
  const m = (o) => new Map(Object.entries(o));
  const both = L.mergeDiaries([{ company: false, name: '', diaries: m({ '2026-12-01': { title: 'Mine', body: 'a' } }) }, { company: true, name: 'Acme', diaries: m({ '2026-12-01': { title: 'Work', body: 'b' }, '2026-12-02': { title: 'Only', body: '' } }) }]);
  assert.deepStrictEqual(both.get('2026-12-01'), { title: 'Mine', body: 'a\n\n[Acme] Work\nb' });
  assert.deepStrictEqual(both.get('2026-12-02'), { title: '[Acme] Only', body: '' });
  const solo = L.mergeDiaries([{ company: true, name: 'Acme', diaries: m({ '2026-12-02': { title: 'Only', body: '' } }) }]);
  assert.deepStrictEqual(solo.get('2026-12-02'), { title: 'Only', body: '' });
});
t('칸 규칙 소스 검사: 상태·완료 표시는 주인 칸 파일에, 회사 항목은 출처 세션을 찾지 않고, 분류 맡기기는 개인 기록만', () => {
  const st = srcText('main/state.js'); const ib = srcText('main/inbox-setup.js'); const op = srcText('main/open-past.js'); const rd = srcText('renderer/renderer-side.js');
  assert.ok(/function viewSources\(space\)/.test(st) && /L\.viewSourceScopes\(cur,/.test(st));
  assert.ok(/ST\.projStateFile\(owner\)/.test(ib) && /sameProjectSpace\(proj\.owners, key, into\)/.test(ib));
  assert.ok(/curSp\(\) !== 'me'\) return \{ ok: false, reason: 'space' \}/.test(ib) && /function personalSortInput\(\)/.test(ib));
  assert.ok(/item\.space && item\.space !== 'me'\) return fillNewSession\(/.test(op) && /commitTodoDone\(owner,/.test(op) && /recentMarks\.get\(id\)/.test(op));
  assert.ok(/it\.spaceName/.test(rd) && /d\.space === 'me'/.test(rd));
  assert.ok(!/path\.join\(ROOT, 'data', 'project-state\.json'\)|path\.join\(ROOT, 'data', 'todo-done\.txt'\)/.test(st), '개인 data 경로를 칸과 상관없이 쓰지 않는다');
});
