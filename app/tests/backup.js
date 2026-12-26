'use strict';
// @MX:NOTE 백업과 되살리기(docs/specs/backup.md) 시험
// @MX:SPEC docs/specs/backup.md
const { assert, L, I, fs, path, t, tmp, APP_DIR } = require('./helpers');
const { spawnSync, execFileSync } = require('child_process');
const zlib = require('zlib');
const NOW = new Date(2026, 0, 2, 3, 4, 5).getTime(); const DAY = 86400000;
const F = (name, s) => ({ name, data: Buffer.from(s), mtime: NOW });
const pack = (files, space) => L.backupPack({ files, counts: {} }, { app: '1', now: NOW, space: space || 'me' });

t('backup: 묶고 풀면 그대로이고 보통 tar 로도 열린다(R5)', () => {
  const long = 'memory/' + '긴이름'.repeat(20) + '.md';
  const files = [F('memory/MEMORY.md', '색인'), F(long, 'x'.repeat(1500)), F('memory/journal/a.md', ''), F('todos.txt'.replace('.txt', ''), '할 일')];
  const buf = pack(files); const r = L.backupOpen(buf, 'me');
  assert.ok(r.ok, r.reason); assert.strictEqual(r.files.length, 4); assert.strictEqual(r.files[1].rel, long.slice(7)); assert.strictEqual(r.files[1].data.length, 1500); assert.strictEqual(r.files[0].data.toString(), '색인'); assert.strictEqual(r.memories, 1);
  const f = path.join(tmp, 'b.tar.gz'); fs.writeFileSync(f, zlib.gzipSync(buf)); const d = path.join(tmp, 'untar'); fs.mkdirSync(d); execFileSync('tar', ['-xzf', f, '-C', d]);
  assert.strictEqual(fs.readFileSync(path.join(d, long), 'utf8').length, 1500);
});
t('backup: 밖으로 나가는 이름, 모르는 항목, 링크, 잘린 파일, 다른 칸, 새 판은 거절한다(R8)', () => {
  for (const n of ['../x', 'memory/../../x', '/etc/x', 'memory', 'memory//x', 'memory/./x', 'mobile.json', 'state/x', 'profile/x', 'memory/a\\b', 'memory/a\0b', 'rooms/0123456789ab/history.git/config', 'rooms/zz/memory/a.md', 'rooms/0123456789ab/memory', 'rooms/0123456789ab/key/x', '']) assert.strictEqual(L.backupEntry(n), null, n);
  assert.deepStrictEqual([L.backupEntry('rooms/0123456789ab/key').rel, L.backupEntry('rooms/0123456789ab/memory/journal/a.md').rel], ['0123456789ab/key', '0123456789ab/memory/journal/a.md']);
  assert.deepStrictEqual(L.backupEntry('projects/a/b/design.md'), { key: 'projects', rel: 'a/b/design.md' });
  const why = (b, s) => L.backupOpen(b, s || 'me').reason;
  assert.strictEqual(why(pack([F('memory/../x', 'a')])), 'bad'); assert.strictEqual(why(pack([F('memory/A.md', 'a'), F('memory/a.md', 'b')])), 'bad', '맥에서 같은 이름');
  const ok = pack([F('memory/a.md', 'a')]); assert.strictEqual(why(ok.subarray(0, ok.length - 1024)), 'bad'); assert.strictEqual(why(Buffer.from('zzz')), 'bad'); assert.strictEqual(why(ok, 'company/acme'), 'space');
  const link = Buffer.from(ok); const h = 1024; link[h + 156] = 0x32; assert.strictEqual(why(link), 'bad');
  assert.strictEqual(why(L.tarPack([F('manifest.json', JSON.stringify({ v: 2, at: '2026-01-01T00:00:00Z', space: 'me', files: 0 }))])), 'newer');
  assert.strictEqual(why(L.tarPack([F('manifest.json', JSON.stringify({ v: 1, at: '2026-01-01T00:00:00Z', space: 'me', files: 3 }))])), 'bad');
});
t('backup: 읽을 때 링크를 따라가지 않고 목록 밖 파일을 넣지 않는다(R5)', () => {
  const d = path.join(tmp, 'bk'); const m = path.join(d, 'mem'); const da = path.join(d, 'data'); fs.mkdirSync(m, { recursive: true }); fs.mkdirSync(da);
  fs.writeFileSync(path.join(m, 'a.md'), 'a'); fs.writeFileSync(path.join(d, 'secret'), 's'); fs.symlinkSync(path.join(d, 'secret'), path.join(m, 'l.md')); fs.writeFileSync(path.join(da, 'mobile.json'), 's'); fs.writeFileSync(path.join(da, 'todos.txt'), 't');
  const c = L.backupCollect(fs, { memDir: m, dataDir: da });
  assert.deepStrictEqual(c.files.map((f) => f.name).sort(), ['memory/a.md', 'todos']); assert.strictEqual(c.skipped, 1);
  fs.symlinkSync(m, path.join(d, 'ml')); assert.throws(() => L.backupCollect(fs, { memDir: path.join(d, 'ml'), dataDir: da }), { code: 'link' }, '기억이 빠진 채 성공으로 알리지 않는다');
  assert.deepStrictEqual(L.backupCollect(fs, { memDir: null, dataDir: path.join(d, 'none') }).files, []);
});
t('backup: 옛 파일은 이 칸·이 번호의 것만, 7일치를 넘은 것만 고른다(R4)', () => {
  const mine = Array.from({ length: 9 }, (_x, i) => L.backupName('me', 'abcdef', NOW + i * DAY)); const others = [L.backupName('me', '123456', NOW - DAY), L.backupName('company/me', 'abcdef', NOW - DAY), 'maru-backup-me-abcdef-사본.tar.gz', 'before-restore-x.tar.gz', '사진.png'];
  assert.deepStrictEqual(L.backupPrune([...others, ...mine], 'me', 'abcdef').sort(), mine.slice(0, 2)); assert.deepStrictEqual(L.backupPrune(mine, 'me', ''), []);
  const today = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => L.backupName('me', 'abcdef', NOW + i * 1000)); assert.deepStrictEqual(L.backupPrune([...today, ...mine.slice(1, 3)], 'me', 'abcdef'), [], '같은 날 여러 번 눌러도 앞 날의 것이 남는다');
  const past = L.backupName('me', 'abcdef', NOW - 9 * DAY); assert.ok(!L.backupPrune([past, ...mine], 'me', 'abcdef', past).includes(past), '시계가 뒤로 가도 방금 쓴 것은 남긴다');
  assert.strictEqual(L.backupFewer(3, 100), true); assert.strictEqual(L.backupFewer(90, 100), false); assert.strictEqual(L.backupFewer(1, undefined), false);
});
t('backup: 하루 한 번, 실패하면 한 시간 뒤, 3일 넘게 실패하면 알린다(R3)', () => {
  const c = (o) => ({ dir: '/x', id: 'abcdef', on: true, ...o });
  assert.ok(L.backupDue(c(), NOW)); assert.ok(!L.backupDue(c({ on: false }), NOW)); assert.ok(!L.backupDue(null, NOW)); assert.ok(!L.backupDue(c({ okAt: NOW - 60000 }), NOW)); assert.ok(L.backupDue(c({ okAt: NOW - DAY }), NOW));
  assert.ok(!L.backupDue(c({ okAt: NOW - DAY, tryAt: NOW - 60000 }), NOW)); assert.ok(L.backupDue(c({ okAt: NOW - DAY, tryAt: NOW - 2 * 3600000 }), NOW)); assert.ok(L.backupDue(c({ tryAt: NOW + DAY }), NOW), '시계가 거꾸로 간 때');
  assert.ok(!L.backupLate(c({ okAt: NOW - DAY, fail: 'folder' }), NOW)); assert.ok(L.backupLate(c({ okAt: NOW - 4 * DAY, fail: 'folder' }), NOW)); assert.ok(!L.backupLate(c({ okAt: NOW - 4 * DAY }), NOW));
  assert.strictEqual(L.backupConf({ dir: 'rel', id: 'abcdef' }), null); assert.strictEqual(L.backupConf({ dir: '/a', id: '../../' }), null); assert.deepStrictEqual(L.backupConf({ dir: '/a', id: 'abcdef', on: 1, x: 2, okAt: 'z' }), { dir: '/a', id: 'abcdef', on: false });
});
t('backup: 바꿔 놓기는 하나라도 실패하면 모두 되돌린다(R10)', () => {
  const mk = (bad) => { const disk = new Set(['a', 'sa', 'b', 'sb', 'sc']); return { disk, io: { exists: (p) => disk.has(p), rename: (x, y) => { if (x === bad || !disk.has(x) || disk.has(y)) throw Object.assign(new Error('no'), { code: 'EIO' }); disk.delete(x); disk.add(y); } } }; };
  const items = ['a', 'b', 'c'].map((k) => ({ key: k, to: k, staged: 's' + k, hold: 'h' + k }));
  const g = mk(); assert.deepStrictEqual(L.backupSwap(items, g.io), { ok: true }); assert.deepStrictEqual([...g.disk].sort(), ['a', 'b', 'c', 'ha', 'hb']);
  for (const bad of ['a', 'b', 'sa', 'sb', 'sc']) { const m = mk(bad); const r = L.backupSwap(items, m.io); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.stuck, []); assert.deepStrictEqual([...m.disk].sort(), ['a', 'b', 'sa', 'sb', 'sc'], bad); }
});
t('backup: 바꾸는 도중 어디에서 꺼져도 다음에 앞 상태로 돌아간다(R10)', () => {
  const items = ['a', 'b', 'c'].map((k) => ({ key: k, had: k !== 'c', to: k, staged: 's' + k, hold: 'h' + k }));
  for (let stop = 0; stop <= 5; stop++) {
    const disk = new Map([['a', 1], ['b', 2], ['sa', 10], ['sb', 20], ['sc', 30]]); let n = 0;
    const io = { exists: (p) => disk.has(p), rename: (x, y) => { if (n++ >= stop) throw new Error('kill'); if (disk.has(y)) throw new Error('덮음'); disk.set(y, disk.get(x)); disk.delete(x); } };
    try { for (const it of items) { if (io.exists(it.to)) io.rename(it.to, it.hold); io.rename(it.staged, it.to); } } catch { /* 여기서 꺼짐 */ }
    n = -100; assert.deepStrictEqual(L.backupRecover(items, io), []); assert.strictEqual(disk.get('a'), 1, 'stop ' + stop); assert.strictEqual(disk.get('b'), 2); assert.ok(!disk.has('c')); assert.strictEqual(disk.size, 5);
    assert.deepStrictEqual(L.backupRecover(items, io), []); assert.strictEqual(disk.get('a'), 1, '두 번 해도 같다');
  }
});
t('backup: 켜기·저장·잠금·취소·상한 파일·되살리기를 실제 파일로 돌린다(R1·R5~R10)', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'bkrun-'))); /* 맥 /var → /private/var: 자식의 HOME 을 realpath 로 맞춘다 */ for (const n of ['home', 'maru', 'disk', 'ud', 'trash', 'maru/scripts', 'maru/data', 'maru/bin']) fs.mkdirSync(path.join(d, n), { recursive: true, mode: 0o700 });
  for (const f of ['scripts/maru-status.sh', 'CLAUDE.md']) fs.writeFileSync(path.join(d, 'maru', f), '', { mode: 0o600 }); // 마루 폴더로 보이는 최소 파일
  const env = { ...process.env }; for (const k of Object.keys(env)) if (k.startsWith('MARU') || k.startsWith('CLAUDE')) delete env[k];
  Object.assign(env, { HOME: path.join(d, 'home'), MARU_HOME: path.join(d, 'maru'), MARU_APP_USERDATA: path.join(d, 'ud'), MARU_APP_TRASH: path.join(d, 'trash'), MARU_APP_MANAGED_HOME: path.join(d, 'maru'), MARU_COMPANY_ROOT: path.join(d, 'co') });
  const r = spawnSync(process.execPath, [path.join(__dirname, 'backup-run.js'), d], { env, encoding: 'utf8', timeout: 30000 });
  const m = /^RESULT (.*)$/m.exec(r.stdout); assert.ok(m, r.stdout.slice(-600) + r.stderr.slice(-600)); const g = JSON.parse(m[1]);
  assert.deepStrictEqual(g.inside, { ok: false, reason: 'inside' }); assert.strictEqual(g.on.ok, true); assert.strictEqual(g.files.length, 1); assert.ok(/^maru-backup-me-[0-9a-f]{6}-\d{8}-\d{6}\.tar\.gz$/.test(g.files[0])); assert.strictEqual(g.view.on, true); assert.strictEqual(g.view.place, 'same');
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(d, 'disk', g.files[0]))).toString('utf8'); assert.ok(!raw.includes('SECRET')); assert.ok(raw.includes('할 일 1'));
  assert.strictEqual(g.locked.reason, 'locked'); assert.strictEqual(g.cancel.reason, 'cancel'); assert.strictEqual(g.afterCancel, '바뀜'); assert.strictEqual(g.bad.reason, 'bad');
  assert.deepStrictEqual(g.restore, { ok: true, relaunch: true }); assert.deepStrictEqual(g.after, { a: '하나', b: null, j: '일지', todos: '할 일 1', sug: '백업에 없던 것', mobile: 'SECRET' });
  assert.strictEqual(g.trash, '새것'); assert.strictEqual(g.kept.length, 1); assert.deepStrictEqual(g.left, []); assert.strictEqual(g.lock, false);
  assert.deepStrictEqual(g.recover, { a: '하나', left: ['memory'], j: null }, '끊긴 되살리기는 다음에 켤 때 앞 상태로 돌아간다');
  const keep = L.backupOpen(zlib.gunzipSync(fs.readFileSync(path.join(d, 'maru', 'data', 'backups', g.kept[0]))), 'me'); assert.ok(keep.ok && keep.files.some((f) => f.rel === 'b.md'), '보관한 파일로도 되살릴 수 있다');
});
t('backup: 까닭마다 두 언어 문구가 있고 폰에서는 부를 수 없다', () => {
  const src = fs.readFileSync(path.join(APP_DIR, 'renderer', 'renderer-settings.js'), 'utf8'); const known = /const known = \[([^\]]+)\]/.exec(src)[1].match(/[a-z]+/g);
  for (const k of known) for (const l of ['ko', 'en']) assert.ok(I.t(l, 'backup.e.' + k) !== 'backup.e.' + k, k);
  assert.ok(!JSON.stringify(L.MOBILE_CALLS || {}).includes('backup'));
});
