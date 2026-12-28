'use strict';
// @MX:NOTE 마루의 이름 바꾸기(maru ws rename·maru project rename, v=5) 시험
// @MX:SPEC docs/specs/rename.md
const { assert, L, fs, path, t, APP_DIR } = require('./helpers');
const cp = require('child_process');
const KEY = 'a'.repeat(64); const SESS = 'sess-1234abcd'; const ME = '0123456789abcdef'; const KID = 'fedcba9876543210'; const NOW = 1.8e12;
function body(o = {}) { const f = { v: 5, from: SESS, kind: 'ws', to: KID, title: '새 이름', at: NOW, ...o }; if (!('mac' in o)) f.mac = L.renameMac(KEY, f); return JSON.stringify(f); }
function ctx(text, o = {}) {
  return { name: NOW + '-0123abcd.json', size: Buffer.byteLength(text), mtimeMs: NOW, text, nowMs: NOW, monoMs: 1000,
    requester: (f) => (f === SESS ? { id: ME, running: true, maru: true, child: false, key: KEY } : null),
    target: (id) => (id === KID ? { parentId: ME } : id === '1111111111111111' ? { parentId: 'other0000000000a' } : null), accepted: [], seen: [], ...o };
}
const why = (o, c) => L.decideRenameRequest(ctx(body(o), c)).reason;
t('decideRenameRequest: 마루의 서명, 자기 자신·자기 하위 세션·일감 키만', () => {
  const ok = L.decideRenameRequest(ctx(body())); assert.ok(ok.ok && ok.req.title === '새 이름' && ok.parentId === ME);
  assert.ok(L.decideRenameRequest(ctx(body({ to: ME }))).ok, '자기 자신'); assert.ok(L.decideRenameRequest(ctx(body({ kind: 'project', to: 'career/apply' }))).ok);
  assert.ok(L.isRenameRequest(body()) && !L.isDoneRequest(body()) && !L.isTellRequest(body()) && !L.isRenameRequest('{'));
  assert.strictEqual(why({ to: '1111111111111111' }), 'rename-target'); assert.strictEqual(why({ to: '2222222222222222' }), 'rename-target');
  assert.strictEqual(why({ mac: 'b'.repeat(64) }), 'auth'); assert.strictEqual(L.decideRenameRequest(ctx(body().replace('새 이름', '딴 이름'))).reason, 'auth', '서명 뒤에 이름을 바꿈');
  assert.strictEqual(why({ kind: 'x' }), 'shape'); assert.strictEqual(why({ kind: 'project' , to: 'nokey' }), 'shape'); assert.strictEqual(why({ extra: 1 }), 'shape');
  for (const title of ['', ' 앞 공백', '가'.repeat(41), '줄\n바꿈', 3]) assert.strictEqual(why({ title }), 'title', JSON.stringify(title));
  assert.strictEqual(why({ kind: 'project', to: 'a/b', title: '<b>' }), 'title');
  assert.strictEqual(why({ at: NOW - 120000 }), 'stale'); assert.strictEqual(why({}, { seen: [[JSON.parse(body()).mac, NOW]] }), 'replay'); assert.strictEqual(why({}, { accepted: Array(L.RENAME_RATE_MAX).fill(900) }), 'rate');
  const who = (o) => ({ requester: () => ({ id: KID, running: true, maru: false, child: false, key: KEY, ...o }) });
  assert.strictEqual(why({}, who({ child: true })), 'child'); assert.strictEqual(why({}, who({})), 'not-maru'); assert.strictEqual(why({}, who({ running: false })), 'not-claude');
  assert.strictEqual(L.openLogClean([{ at: NOW, r: 'renamed' }]).length, 1, '결과가 저장에서 빠지지 않는다');
});
t('이름 바꾸기: child.py 요청부터 앱이 바꾸고 답하기까지(실제 main 길)', () => {
  const REPO = path.resolve(APP_DIR, '..'); const home = fs.mkdtempSync(path.join(fs.realpathSync(require('os').tmpdir()), 'maru-rn-')); const root = path.join(home, 'maru');
  try {
    for (const d of ['maru/data', '.local/bin', 'work']) fs.mkdirSync(path.join(home, d), { recursive: true, mode: 0o700 });
    fs.cpSync(path.join(REPO, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    for (const f of ['maru/CLAUDE.md', 'maru/scripts/maru-status.sh', 'maru/scripts/maru-claude.sh', '.local/bin/claude']) fs.writeFileSync(path.join(home, f), '#!/bin/sh\n', { mode: 0o755 });
    const co = path.join(home, 'maru-company'); const D = path.join(root, 'data'); const coData = path.join(co, 'acme', 'data'); fs.mkdirSync(coData, { recursive: true });
    fs.writeFileSync(path.join(D, 'projects.txt'), 'career|apply|옛 이름\nblog|blog|블로그\n'); fs.writeFileSync(path.join(coData, 'projects.txt'), 'work|sso|SSO\n');
    fs.writeFileSync(path.join(D, 'spaces.json'), JSON.stringify({ v: 1, asked: true, last: 'me', companies: [{ slug: 'acme', name: 'Acme', state: 'active' }] }));
    fs.writeFileSync(path.join(D, 'project-config.json'), JSON.stringify({ v: 1, items: { 'blog/blog': { name: '블로그', made: 1766700000000 } } }));
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'child-rename-run.js')], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: root, CO_DATA: coData } });
    const m = /RESULT (.*)/.exec(r.stdout || ''); assert.ok(m, (r.stdout || '') + (r.stderr || '').slice(0, 1500)); const o = JSON.parse(m[1]);
    assert.strictEqual(o.kid[0][0], 0, o.kid[0][1]); assert.ok(o.kid[0][1].startsWith('이름을 바꿨습니다: 맞춤 백엔드 채용 (')); assert.deepStrictEqual(o.kid.slice(1), ['맞춤 백엔드 채용', '맞춤 백엔드 채용']);
    assert.ok(o.dup[0][1].includes('남 2 (') && o.dup[1] === '남 2', '겹치면 붙은 번호까지 알린다: ' + o.dup[0][1]);
    assert.deepStrictEqual([o.me[0][0], o.me[1]], [0, '총괄']);
    assert.deepStrictEqual([o.other[0][0], o.other[1]], [2, '남 2'], '다른 마루의 하위 세션은 못 바꾼다');
    assert.strictEqual(o.long[0], 2); assert.strictEqual(o.nokey[0], 3);
    assert.strictEqual(o.proj[0][0], 0, o.proj[0][1]); assert.strictEqual(o.proj[1]['career/apply'].title, '맞춤 백엔드 채용 공고 지원');
    assert.deepStrictEqual([o.pj[0][0], o.pj[1], o.pj[2]], [0, '새 블로그', '새 블로그'], '직접 만든 프로젝트는 두 이름을 함께');
    assert.ok(o.gone[0] === 4 && o.gone[1].includes('목록에 없습니다'), o.gone[1]); assert.strictEqual(o.badname[0], 2);
    assert.strictEqual(o.co[0][0], 0, o.co[0][1]); assert.strictEqual(o.co[1]['work/sso'].title, 'SSO 교체'); assert.strictEqual(o.co[2], false, '회사 일감은 회사 칸에만 적는다');
    assert.deepStrictEqual(o.coOnly, ['gone', true], '회사 칸은 개인 일감을 못 바꾼다');
    assert.deepStrictEqual(o.broken, ['save', '새 블로그', '{깨짐'], '깨진 파일 위에 쓰지 않는다');
    assert.deepStrictEqual(o.cfgBroken, ['save', '{}'], '프로젝트 설정을 못 읽으면 둘 다 바꾸지 않는다');
    assert.deepStrictEqual(o.many, Array(12).fill(0), '한꺼번에 여러 건이어도 모두 결과를 읽는다');
    assert.ok(o.silent[0] === 4 && o.silent[1].includes('답이 아직 없습니다'));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
t('이름 바꾸기: 명령·허용 목록·지시문이 이어져 있다', () => {
  const REPO = path.resolve(APP_DIR, '..'); const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
  const maru = read('bin/maru'); assert.ok(maru.includes('child.py" ws-rename') && maru.includes('child.py" project-rename'));
  const allow = JSON.parse(read('.claude/settings.json')).permissions.allow; assert.ok(allow.includes('Bash(maru ws rename *)') && allow.includes('Bash(maru project rename *)'));
  for (const f of ['CLAUDE.md', 'CLAUDE.en.md']) assert.ok(read(f).includes('maru ws rename <id>') && read(f).includes('maru project rename <'), f);
});
