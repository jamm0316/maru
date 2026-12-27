'use strict';
// 사용자가 만드는 프로젝트(docs/specs/projects.md): 설정 기록, 새 태그 고르기, 대화 기록, 실제 main 길(tests/projects-run.js)
const { assert, L, t, tmp, fs, path, srcText } = require('./helpers');
const NOW = 1766700000000;
const SID = (n) => '00000000-0000-4000-8000-00000000000' + n;
const one = (extra) => ({ v: 1, items: { 'blog/blog': { name: '블로그', made: NOW, ...extra } } });
t('프로젝트: 새 태그는 쓰는 태그와 겹치지 않고 형식에 맞다', () => {
  assert.strictEqual(L.pjKeyFor('기술 블로그', []), '기술-블로그/기술-블로그');
  assert.strictEqual(L.pjKeyFor('기술 블로그', ['기술-블로그']), '기술-블로그-2/기술-블로그');
  assert.strictEqual(L.pjKeyFor('Blog', ['blog']), 'blog-2/blog');
  assert.strictEqual(L.pjKeyFor('BLOG', ['Blog', 'blog-2']), 'blog-3/blog', '대소문자만 다른 태그도 같은 것으로 본다');
  assert.ok(!L.pjKeyFor('개인', []).startsWith('개인/') && !L.pjKeyFor('me', []).startsWith('me/'), '칸 이름은 태그로 쓰지 않는다');
  const used = []; for (let i = 0; i < 120; i++) { const k = L.pjKeyFor('아주 긴 이름의 프로젝트 하나를 만들어 봅니다', used); assert.ok(L.isProjectKey(k), k); assert.ok(!used.includes(k.split('/')[0])); used.push(k.split('/')[0]); }
  for (const n of ['!!!', '###', '日本', '---']) assert.ok(L.isProjectKey(L.pjKeyFor(n, [])), n);
});
t('프로젝트: 지침은 줄바꿈을 두고, 4,000자를 넘으면 자르지 않고 거절한다', () => {
  assert.strictEqual(L.pjCleanRules('\n가\r\n나\u0007\n\n'), '가\n나');
  assert.strictEqual(L.pjCleanRules('가'.repeat(4000)).length, 4000);
  assert.strictEqual(L.pjCleanRules('가'.repeat(4001)), null);
  assert.strictEqual(L.pjPatch(one(), 'blog/blog', { rules: '가'.repeat(4001) }).reason, 'rules');
});
t('프로젝트: 고치기는 아는 칸만 받고, 빈 값은 지운다', () => {
  const r = L.pjPatch(one({ rules: '짧게', dir: '/a/b' }), 'blog/blog', { rules: '', dir: null, pin: true, name: '새 이름' });
  assert.deepStrictEqual(r.data.items['blog/blog'], { name: '새 이름', made: NOW, pin: true });
  assert.strictEqual(L.pjPatch(one(), 'blog/blog', { made: 1 }).ok, false); assert.strictEqual(L.pjPatch(one(), 'x/y', { pin: true }).reason, 'gone');
  assert.strictEqual(L.pjPatch(one(), 'blog/blog', { name: '  ' }).reason, 'name'); assert.strictEqual(L.pjPatch(one(), 'blog/blog', { dir: '/a/../b' }).reason, 'dir');
});
t('프로젝트: 깨졌거나 새 판의 설정은 저장도 막고, 없으면 빈 기록이다', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'pj-')); const f = path.join(d, 'project-config.json');
  assert.deepStrictEqual(L.pjRead(f), { ok: true, data: { v: 1, items: {} } });
  assert.ok(L.pjSave(f, one({ rules: '짧게' }))); assert.strictEqual(L.pjRead(f).data.items['blog/blog'].rules, '짧게');
  for (const s of ['{', '{"v":2,"items":{}}', '[]']) { fs.writeFileSync(f, s); assert.strictEqual(L.pjRead(f).ok, false, s); }
  assert.strictEqual(L.pjSave(f, { v: 1, items: { 'blog/blog': { name: '', made: NOW } } }), false, '틀린 항목이 섞이면 쓰지 않는다');
  for (const bad of [{ 'blog/blog': { name: '블로그', made: NOW }, 'x/x': { name: '', made: NOW } }, { 'blog/blog': { name: '블로그', made: NOW, rules: '가'.repeat(4001) } }]) { fs.writeFileSync(f, JSON.stringify({ v: 1, items: bad })); const r = L.pjRead(f); assert.deepStrictEqual([r.ok, r.data.items['blog/blog'].name], [false, '블로그'], '일부만 틀리면 보이기만 하고 저장을 막는다'); }
  const s = path.join(d, 'project-sessions.json'); fs.writeFileSync(s, JSON.stringify({ v: 1, rows: [{ sid: 'x' }] })); assert.strictEqual(L.pjSessRead(s).ok, false);
  fs.rmSync(f); fs.symlinkSync('/etc/hosts', f); assert.strictEqual(L.pjRead(f).ok, false, '링크는 읽지 않는다');
});
t('프로젝트: 대화 기록은 사용자가 뺀 대화를 되살리지 않는다', () => {
  const row = (n, x) => ({ sid: SID(n), key: 'blog/blog', cwd: '/w', title: '글', at: NOW, ...x });
  let d = L.pjSessPut({ v: 1, rows: [] }, row(1), true); assert.strictEqual(d.rows.length, 1);
  assert.strictEqual(L.pjSessPut(d, row(1, { at: NOW + 1000 }), true), d, '1분 안의 때 변화는 쓰지 않는다');
  d = L.pjSessPut(d, row(1, { key: '' }), false); assert.strictEqual(d.rows[0].key, '');
  d = L.pjSessPut(d, row(1, { at: NOW + 120000 }), true); assert.deepStrictEqual([d.rows.length, d.rows[0].key, d.rows[0].at], [1, '', NOW + 120000]);
  assert.strictEqual(L.pjSessPut(d, row(2, { sid: 'x' }), true), d);
});
t('프로젝트: 목록은 고정 먼저, 최근 순, 보관은 끝', () => {
  const items = {}; const mk = (k, x) => { items[k] = { name: k, made: NOW, ...x }; };
  mk('a/a', { usedAt: NOW + 5 }); mk('b/b', { pin: true }); mk('c/c', { usedAt: NOW + 9 }); mk('d/d', { archived: true, pin: true });
  const l = L.pjList({ v: 1, items }, { 'a/a': { wait: 1 } }); assert.deepStrictEqual(l.map((x) => x.key), ['b/b', 'c/c', 'a/a', 'd/d']); assert.strictEqual(l[2].wait, 1);
  assert.strictEqual(L.pjChatTitle('\n  첫 줄 \n둘째'), '첫 줄'); assert.ok([...L.pjChatTitle('가'.repeat(90))].length <= 40);
});
t('프로젝트: 마지막으로 쓴 때는 7일 안이면 지난 시간, 그 앞은 날짜', () => {
  const now = new Date(2026, 11, 26, 12).getTime(); const w = (ms) => L.pjWhen(now - ms, now);
  assert.deepStrictEqual([w(5e3), w(120e3), w(7200e3), w(3 * 864e5)], [{ unit: 'now' }, { unit: 'min', n: 2 }, { unit: 'hour', n: 2 }, { unit: 'day', n: 3 }]);
  assert.deepStrictEqual(w(10 * 864e5), { unit: 'date', m: 12, d: 16 }); assert.strictEqual(w(400 * 864e5).unit, 'year'); assert.strictEqual(L.pjWhen(0, now), null);
});
t('프로젝트: 백업에 설정과 대화 기록이 들어간다', () => { const k = L.BACKUP_ITEMS.map((x) => x[1]); assert.ok(k.includes('project-config.json') && k.includes('project-sessions.json') && !k.includes('project-files') && k.includes('rooms')); });
t('프로젝트: 신뢰 질문에 앱이 답하는 것은 하위 세션과 프로젝트에서 연 대화뿐이다', () => {
  assert.ok(/w\.origin !== 'child' && w\.pjTrust !== true/.test(srcText('main.js')));
  assert.strictEqual((srcText('main.js').match(/pjTrust = true/g) || []).length, 1);
});
t('프로젝트: 만들기·대화 열기·넣고 빼기(R1~R8, 실제 main 길)', () => {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(require('os').tmpdir()), 'maru-pj-')); const root = path.join(home, 'maru');
  try {
    for (const d of ['maru/scripts', 'maru/data', 'maru/bin', '.local/bin', 'work/blog']) fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.cpSync(path.join(__dirname, '..', '..', 'scripts'), path.join(root, 'scripts'), { recursive: true }); // 메모리를 따로 두기·합치기는 실제 스크립트로 돌린다
    if (process.platform !== 'darwin') fs.writeFileSync(path.join(home, '.local/bin/md5'), '#!/bin/sh\nm=$1; shift; if [ "$m" = -r ]; then md5sum "$@" | sed "s/  / /"; else md5sum "$@" | cut -d" " -f1; fi\n', { mode: 0o755 }); // 맥의 md5 -q·-r 흉내
    for (const f of ['maru/CLAUDE.md', 'maru/scripts/maru-status.sh', 'maru/scripts/maru-claude.sh', '.local/bin/claude']) fs.writeFileSync(path.join(home, f), '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(path.join(root, 'bin', 'maru'), '#!/bin/sh\necho "$1|$2|$3|$4|$5" >> "$MARU_LOG"\n[ -f "$MARU_LOG.rc" ] && exit $(cat "$MARU_LOG.rc")\n[ "$3" ] && echo "$3|$4|$5" >> "$(dirname "$0")/../data/projects.txt"\nexit 0\n', { mode: 0o755 });
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'projects-run.js')], { encoding: 'utf8', timeout: 40000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: root, MARU_LOG: path.join(home, 'log') } });
    const m = /RESULT (.*)/.exec(r.stdout || ''); assert.ok(m, (r.stdout || '') + (r.stderr || '').slice(0, 900)); const o = JSON.parse(m[1]);
    assert.deepStrictEqual(o.folder, ['maru', 'maru', 'wide', 'wide', null], '마루 폴더·그 안·홈·뿌리는 고를 수 없다');
    assert.deepStrictEqual(o.made, [true, '기술-블로그/기술-블로그']); assert.deepStrictEqual(o.log, 'project|add|기술-블로그|기술-블로그|기술 블로그'); assert.ok(/\|기술-블로그\|me$/.test(o.answered), '소속을 묻지 않게 답을 남긴다');
    assert.deepStrictEqual(o.bad, ['name', 'rules', 'same', 'expired']); assert.deepStrictEqual(o.queued, [true, 'plan/plan'], '등록 대기도 성공'); assert.deepStrictEqual(o.fail, ['register', false]);
    assert.deepStrictEqual(o.chat, [true, '첫 글을 쓰자', 'work/blog', '기술-블로그/기술-블로그', null, '첫 글을 쓰자\n둘째 줄', true]);
    assert.deepStrictEqual(o.phMake, [true, '폰에서 만든 것', '한 줄 설명', 'at,busy,desc,key,name,wait', 'same', 'desc'], '폰에서 만들기(mobile R29)'); assert.strictEqual(o.phDraft, true, '폰에서 만들어도 맥에서 고르던 폴더는 남는다');
    assert.deepStrictEqual(o.phChat, [true, true, true, '짐 목록 정리해 줘', true, '폰에서 만든 것', true]); assert.deepStrictEqual(o.phOne, [true, ['짐 목록 정리해 줘'], 'chats,desc,name,ok', false], '지침과 폴더 경로는 폰에 보내지 않는다');
    assert.deepStrictEqual(o.phPast, ['live', true, true, true], '방금 쓴 대화는 폰이 묻고 나서 잇는다'); assert.deepStrictEqual(o.phSpace, [0, 'gone', 'gone', 'gone'], '다른 칸의 프로젝트는 보이지도 열리지도 않는다');
    assert.deepStrictEqual(o.phRole, ['conv', 'lead', true, true, false], '프로젝트의 대화도 폰에서 이름을 바꾸고 닫는다');
    assert.deepStrictEqual(o.phArch, [false, 'gone']); assert.deepStrictEqual(o.phBusy, ['busy', 'busy']);
    assert.deepStrictEqual(o.none, [true, 'maru/data/project-files/plan/plan']); assert.strictEqual(o.long, 'long'); assert.strictEqual(o.gone, 'dir', '폴더가 없어지면 열지 않는다');
    assert.deepStrictEqual(o.noted, [o.key, '첫 글을 쓰자']); assert.deepStrictEqual(o.out, [true, null, '', '']); assert.deepStrictEqual(o.back, [true, o.key, o.key]);
    assert.deepStrictEqual(o.lead, ['kind', 'kind'], '마루 총괄과 하위 세션은 넣지 않는다'); assert.deepStrictEqual(o.kid, [false, false], '하위 세션은 프로젝트의 대화로 적지도 보이지도 않는다');
    assert.deepStrictEqual(o.cleared, ['', null], '뺀 대화에서 /clear 해도 밖에 남는다'); assert.deepStrictEqual(o.trust, [true, true, false], '신뢰 질문에 답하는 것은 프로젝트의 폴더에서 연 대화뿐이다');
    assert.deepStrictEqual(o.mems, [['tag-one', '태그', '태그 한 줄'], ['scope-one', '범위', '범위 한 줄']], '이 프로젝트의 기억만, 지운 것 빼고, 최근 것 먼저'); assert.deepStrictEqual(o.mem, ['태그 본문', 64, 'memgone', 'memgone', 'memgone']);
    assert.deepStrictEqual(o.memw, [true, true, true]); assert.deepStrictEqual(o.memc, [['me', 'set', 'tag-one', '{"hash":"h","body":"새 글"}'], ['me', 'set', 'tag-one', '{"hash":"h","body":"새 글","desc":"새 줄"}'], ['me', 'undo', 'dead', '']], '바뀐 설명만 보내고, 지운 기억도 되돌린다');
    // 「전체 메모리 사용」: 실패하면 설정을 되돌리고, 끄면 그 프로젝트의 것만 옮겨 거기서 읽고 고치고, 켜면 합친다(project-memory R1·R2)
    // 시간 초과(-1)는 스크립트가 끝났는지 알 수 없으므로 설정을 되돌린 뒤 sync 를 한 번 더 부른다(마지막 줄의 둘째 false)
    assert.deepStrictEqual(o.shareBad, [true, 'membusy', false, true, 'memmany', false, true, 'mem', false, true, false, 'mem', false]);
    assert.deepStrictEqual(o.share, [true, true, false, ['tag-one', 'scope-one'], [false, true], [true, false], true]);
    assert.deepStrictEqual(o.shareW, [true, null, '방의 새 글', true]); assert.deepStrictEqual(o.shareOn, [true, true, '방의 새 글', [true, true], false, false]);
    assert.deepStrictEqual(o.sync, [[false, true], [true, false]], '옛 백업 되살리기나 중단으로 어긋나면 설정에 맞춘다');
    assert.deepStrictEqual(o.shareNo, ['invalid', 'gone', true, false], '다른 고치기 길로는 바꾸지 못한다');
    assert.deepStrictEqual(o.memno, ['membody', 'memdesc', 'memgone', 'invalid', 'memchanged', 'memsecret', 'membusy', 'mem']); assert.strictEqual(o.memn, 7, '틀린 요청은 스크립트를 부르지 않는다');
    assert.deepStrictEqual(o.detail, [true, '기술 블로그', '짧게', '~/work/blog', true, 1]); assert.deepStrictEqual(o.closed, [1, false]); assert.deepStrictEqual(o.reopen, [true, true, o.key, true]);
    assert.deepStrictEqual(o.broken, ['read', '{broken'], '깨진 설정 파일은 덮어쓰지 않는다');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
t('띠 순서: 프로젝트는 작업 공간과 「완료」 묶음 아래(projects R9)', () => {
  const html = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
  const at = ['id="workspaces"', 'id="ws-done"', 'id="pjx-rail"', 'class="rail-sp"'].map((k) => html.indexOf(k));
  assert.ok(at[0] > 0 && at.every((v, i) => i === 0 || v > at[i - 1]), String(at));
});
