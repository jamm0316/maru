'use strict';
// 칸(개인 me / 회사 company/<slug>) 순수 함수: slug, 경로, 세션 환경, settings 합치기, spaces.json 정규화, 하위 세션 칸 상속
const { assert, L, t, fs, path, srcText } = require('./helpers');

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
  assert.deepStrictEqual(m.sandbox.filesystem.allowWrite, [ROOT + '/acme/claude', ROOT + '/acme/data']);
  assert.deepStrictEqual(m.permissions.allow, ['Bash(ls)']);
  assert.ok(m.permissions.deny.includes('Read(/tmp/**)') && m.permissions.deny.includes('Read(/' + HOME + '/.claude/**)') && m.permissions.deny.includes('Edit(/' + ROOT + '/beta/**)'));
  const again = L.companySettingsMerge({ ...args, existing: m });
  assert.deepStrictEqual(again, m);
  assert.strictEqual(L.companySettingsMerge({ ...args, existing: null }).sandbox.enabled, true);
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
