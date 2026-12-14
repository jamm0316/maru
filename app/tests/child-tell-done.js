'use strict';
// @MX:NOTE 하위 세션 이어 지시(maru tell, v=3)·완료 묶음·하위 세션의 2일 규칙 제외 시험
// @MX:SPEC docs/specs/child-sessions.md
const { assert, L, fs, path, t, tmp, APP_DIR } = require('./helpers');
const cp = require('child_process');
const crypto = require('crypto');

const KEY = 'a'.repeat(64); const SESS = 'sess-1234abcd'; const ME = '0123456789abcdef'; const KID = 'fedcba9876543210';
const NOW = 1.8e12;
function tellBody(o = {}) {
  const f = { v: 3, from: SESS, to: KID, prompt: '/push-pr-review 를 실행해 줘', at: NOW, ...o };
  if (!('mac' in o)) f.mac = L.tellMac(KEY, f);
  return JSON.stringify(f);
}
function tctx(text, o = {}) {
  return { name: NOW + '-0123abcd.json', size: Buffer.byteLength(text), mtimeMs: NOW, text, nowMs: NOW, monoMs: 1000,
    requester: (f) => (f === SESS ? { id: ME, running: true, maru: true, child: false, key: KEY } : null),
    target: (id) => (id === KID ? { parentId: ME, unavailable: false } : id === '1111111111111111' ? { parentId: 'other0000000000a', unavailable: false } : null),
    accepted: [], day: [], seen: [], ...o };
}
t('decideTellRequest: 서명·요청자·대상(이 마루의 하위 세션만)·한도', () => {
  const ok = L.decideTellRequest(tctx(tellBody()));
  assert.ok(ok.ok); assert.strictEqual(ok.req.to, KID); assert.strictEqual(ok.parentId, ME);
  assert.ok(L.isTellRequest(tellBody())); assert.ok(!L.isTellRequest(JSON.stringify({ v: 1 }))); assert.ok(!L.isTellRequest('{'));
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ mac: 'b'.repeat(64) }))).reason, 'auth'); // 틀린 서명
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ to: '1111111111111111' }))).reason, 'tell-target'); // 다른 마루의 하위 세션
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ to: '2222222222222222' }))).reason, 'tell-target'); // 없는 id
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ to: 'nothex' }))).reason, 'shape');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { requester: () => ({ id: KID, running: true, maru: false, child: true, key: KEY }) })).reason, 'child'); // 깊이 1
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { requester: () => ({ id: ME, running: true, maru: false, child: false, key: KEY }) })).reason, 'not-maru');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { target: () => ({ parentId: ME, unavailable: true }) })).reason, 'tell-gone');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { accepted: Array(L.TELL_RATE_MAX).fill(900) })).reason, 'rate');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { day: Array(L.TELL_DAY_MAX).fill(NOW - 1000) })).reason, 'budget');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody(), { seen: [[JSON.parse(tellBody()).mac, NOW]] })).reason, 'replay');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ at: NOW - 120000 }))).reason, 'stale');
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ extra: 1 }))).reason, 'shape'); // 계약 밖의 키
  assert.strictEqual(L.decideTellRequest(tctx(tellBody({ prompt: '  ' }))).reason, 'prompt');
  assert.strictEqual(L.childReasonCode('tell-target'), 'tell-target'); assert.strictEqual(L.childReasonCode('tell-timeout'), 'tell-timeout');
});
t('tellPromptText 는 고정 머리말 + 정리한 지시, tellRoute 는 pty 없음→이어 열기·보낼 수 있음→보냄·바쁨→대기·가득→거부', () => {
  const s = L.tellPromptText('ko', 'a\x1b[31mb\n줄2');
  assert.ok(s.startsWith(L.TELL_HEADER.ko + '\n\n')); assert.ok(!s.includes('\x1b')); assert.ok(s.endsWith('줄2'));
  assert.strictEqual(L.tellPromptText('ko', ' '), '');
  assert.strictEqual(L.tellRoute({ hasTerm: false }), 'spawn');
  assert.strictEqual(L.tellRoute({ hasTerm: true, canSend: true, draft: false, queued: 0 }), 'send');
  assert.strictEqual(L.tellRoute({ hasTerm: true, canSend: true, draft: true, queued: 0 }), 'queue'); // 사용자가 쓰던 글이 있으면 섞지 않는다
  assert.strictEqual(L.tellRoute({ hasTerm: true, canSend: false, queued: 1 }), 'queue');
  assert.strictEqual(L.tellRoute({ hasTerm: true, canSend: false, queued: L.TELL_QUEUE_MAX }), 'full');
});
t('child.py tell 의 서명은 앱의 tellMac 과 같다(같은 입력 → 같은 값)', () => {
  const py = 'import sys; sys.path.insert(0, sys.argv[1]); import child; print(child.tell_mac(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), sys.argv[6]))';
  const out = cp.execFileSync('python3', ['-I', '-c', py, path.join(APP_DIR, '..', 'scripts'), KEY, SESS, KID, String(NOW), '지시 ✓ 줄\n둘'], { encoding: 'utf8' }).trim();
  assert.strictEqual(out, L.tellMac(KEY, { from: SESS, to: KID, at: NOW, prompt: '지시 ✓ 줄\n둘' }));
});
t('doneGroups: 프로젝트 → 폴더 이름 → 기타로 묶고, 묶음·항목 모두 최근 순. done 아닌 것은 뺀다', () => {
  const g = L.doneGroups([
    { id: 'a', done: true, doneAt: 10, path: '~/w/datahub' }, { id: 'b', done: true, doneAt: 30, project: 'work/alarm' }, { id: 'c', done: true, doneAt: 20, project: 'work/alarm' },
    { id: 'd', done: false, doneAt: 99, path: '~/w/x' }, { id: 'e', done: true, doneAt: 5 }, null]);
  assert.deepStrictEqual(g.map((x) => [x.key, x.kind, x.items.map((i) => i.id)]), [['p:work/alarm', 'project', ['b', 'c']], ['f:datahub', 'folder', ['a']], ['o:', 'other', ['e']]]);
});
t('doneAllowed·doneExpired: 하위 세션만, 일하는 중·답 기다림 중엔 안 됨, 30일 기준', () => {
  assert.ok(L.doneAllowed({ parentId: ME }, 'idle')); assert.ok(L.doneAllowed({ origin: 'child' }, 'exited'));
  assert.ok(!L.doneAllowed({ parentId: ME }, 'busy')); assert.ok(!L.doneAllowed({ parentId: ME }, 'waiting'));
  assert.ok(!L.doneAllowed({}, 'idle')); assert.ok(!L.doneAllowed({ parentId: ME, done: true }, 'idle'));
  const day = 86400e3;
  assert.ok(!L.doneExpired({ doneAt: NOW - 29 * day }, NOW)); assert.ok(L.doneExpired({ doneAt: NOW - 31 * day }, NOW));
  assert.ok(!L.doneExpired({ doneAt: NOW - 31 * day, claudeSidAt: NOW - day }, NOW)); // 그 사이 다시 썼으면 늦은 쪽 기준
  assert.ok(!L.doneExpired({}, NOW));
  assert.strictEqual(L.DONE_KEEP_MS, 30 * day);
});
t('작업 공간 저장·읽기: 하위 세션의 완료 표시·시각·요약이 남고, 최상위에는 붙지 않는다', () => {
  const save = L.workspacesToSave([{ id: ME, cwd: '/h/m', title: 'm' }, { id: KID, cwd: '/h/k', title: 'k', parentId: ME, origin: 'child', done: true, doneAt: NOW, finalReport: 'PR 을 올렸다' },
    { id: '2222222222222222', cwd: '/h/t', title: 't', done: true, doneAt: NOW }], ME);
  assert.deepStrictEqual([save.list[1].done, save.list[1].doneAt, save.list[1].finalReport], [true, NOW, 'PR 을 올렸다']);
  assert.ok(!('done' in save.list[2]));
  const r = L.normalizeWorkspaces({ workspaces: save.list.map((x, i) => ({ ...x, id: [ME, KID, '2222222222222222'][i] })) }, { exists: () => true });
  assert.deepStrictEqual([r.list[1].done, r.list[1].doneAt, r.list[1].finalReport], [true, NOW, 'PR 을 올렸다']);
  const bad = L.normalizeWorkspaces({ workspaces: [{ cwd: '/h/k', origin: 'child', done: 'yes', doneAt: 'x' }] }, { exists: () => true });
  assert.ok(!('done' in bad.list[0]));
});
t('decideRestore: 하위 세션(origin child)은 2일이 지나도 원래 대화로 잇는다(최상위는 그대로 새로 시작)', () => {
  const RPD = '/h/.claude/projects'; const U1 = '11111111-1111-4111-8111-111111111111';
  const slug = RPD + '/' + L.projectSlug('/p/a');
  const spec = { [RPD]: { kind: 'dir' }, '/p/a': { kind: 'dir' }, [slug]: { kind: 'dir' }, [slug + '/' + U1 + '.jsonl']: { kind: 'file', mtimeMs: NOW - 5 * 86400e3 } };
  const mk = (e) => ({ isDirectory: () => e.kind === 'dir', isFile: () => e.kind === 'file', isSymbolicLink: () => false, mtimeMs: e.mtimeMs, uid: 501 });
  const fsx = { lstat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, stat: (p) => { if (!spec[p]) throw new Error('ENOENT'); return mk(spec[p]); }, realpath: (p) => p };
  const ctx = { enabled: true, projectsDir: RPD, nowMs: NOW, uid: 501, aliveAtMs: NOW, fs: fsx };
  assert.deepStrictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1, origin: 'child' }], ctx)[0], { action: 'resume', sid: U1 });
  assert.strictEqual(L.decideRestore([{ cwd: '/p/a', claudeSid: U1 }], ctx)[0].reason, 'too-old');
});
t('연결: maru tell·ws list 분기, 앱의 v=3 처리·완료 IPC·미리 불러오기·문구', () => {
  const REPO = path.resolve(APP_DIR, '..');
  const maru = fs.readFileSync(path.join(REPO, 'bin', 'maru'), 'utf8');
  assert.ok(/tell\|ws\)/.test(maru) && maru.includes('child.py" tell') && maru.includes('child.py" ws-list'));
  const kids = fs.readFileSync(path.join(APP_DIR, 'main', 'children.js'), 'utf8');
  assert.ok(kids.includes('if (L.isTellRequest(item.text)) { handleTellRequest(item); return; }'));
  assert.ok(kids.includes("ipcMain.handle('ws:done'") && kids.includes("ipcMain.handle('ws:undone'"));
  const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  assert.ok(pre.includes("markDone: (id) => ipcRenderer.invoke('ws:done'") && pre.includes("unmarkDone:"));
  const I = require(path.join(APP_DIR, 'i18n.js'));
  for (const k of ['ws.done.btn', 'ws.menu.done', 'ws.done.toast', 'ws.done.undo', 'ws.done.head', 'ws.done.more', 'child.note.told', 'child.note.tell-queued', 'child.reject.tell-target', 'child.reject.tell-timeout']) {
    for (const lg of ['ko', 'en']) assert.ok(typeof I.STR[lg][k] === 'string', lg + ' ' + k);
  }
});
t('완료 세션: 렌더러에는 목록째 넘기고(완료 구역이 그린다), 번호·다음·이전 이동에서만 뺀다(소스 점검)', () => {
  const ws = fs.readFileSync(path.join(APP_DIR, 'main', 'workspaces.js'), 'utf8');
  const view = ws.slice(ws.indexOf('const wsView = '), ws.indexOf('const wsView = ') + 400);
  assert.ok(view.includes('L.hierarchyOrder([...wss.values()])') && !/done !== true/.test(view.slice(0, 200)), 'wsView 는 완료 항목을 거르지 않는다');
  assert.ok(/const visibleWsIds = \(\) => L\.visibleWsIds\(L\.hierarchyOrder\(\[\.\.\.wss\.values\(\)\]\.filter\(\(w\) => w\.done !== true\)\)/.test(ws), '번호에서는 뺀다');
  assert.ok(/function activateOffset\(d\) \{\n  const order = wsOrder\(\)\.filter\(\(w\) => w\.done !== true\)/.test(ws), '다음·이전 이동에서는 뺀다');
});
t('child R22: report-write 가 브랜치를 담고, ws list 는 보고의 브랜치 → 폴더 브랜치(폴더) → - 순으로 보인다', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'wsbr-')); const data = path.join(root, 'data'); fs.mkdirSync(data, { mode: 0o700 });
  const repo = path.join(root, 'repo'); const plain = path.join(root, 'plain'); fs.mkdirSync(repo); fs.mkdirSync(plain);
  const genv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }; // 사용자 전역 git 설정(hooksPath 등)에 기대지 않는다
  const g = (...a) => cp.execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore', env: genv });
  g('init', '-q'); g('checkout', '-q', '-b', 'claude/folder-br');
  const K1 = 'aaaaaaaaaaaaaaa1', K2 = 'aaaaaaaaaaaaaaa2', K3 = 'aaaaaaaaaaaaaaa3', K4 = 'aaaaaaaaaaaaaaa4', K5 = 'aaaaaaaaaaaaaaa5';
  const rd = path.join(data, 'state', 'app', 'reports', ME); fs.mkdirSync(path.join(rd, 'read'), { recursive: true, mode: 0o700 });
  for (const d of [path.join(data, 'state'), path.join(data, 'state', 'app'), path.join(data, 'state', 'app', 'reports'), rd]) fs.chmodSync(d, 0o700);
  const put = (sub, at, from, o) => fs.writeFileSync(path.join(rd, sub, at + '-' + from + '.json'), JSON.stringify({ v: 1, from, at, bg: 0, text: '', ...o }), { mode: 0o600 });
  put('read', NOW, K4, { branch: 'claude/read-one' }); put('', NOW + 5, K4, { answered: { q: 'q', a: 'a', mac: '0'.repeat(64) } }); // 읽은 보고도 보고, 그 뒤 「답함」 표지는 하위 세션의 보고가 아니다
  put('read', NOW, K5, { branch: 'bad\tname' });
  fs.writeFileSync(path.join(data, 'workspaces.json'), JSON.stringify([
    { id: K1, parentId: ME, title: '보고 있음', cwd: repo }, { id: K2, parentId: ME, title: '보고 없음', cwd: repo }, { id: K3, parentId: ME, title: '깃 아님', cwd: plain },
    { id: K4, parentId: ME, title: '읽은 보고', cwd: plain }, { id: K5, parentId: ME, title: '나쁜 이름', cwd: plain }]));
  // 시험 안에서만 APP_DATA 를 바꾸고 report-write 로 보고를 쓴 뒤(그때의 브랜치를 담는다) 브랜치를 바꾸고 ws-list 를 부른다
  const py = [
    'import sys, os, io, json, subprocess; sys.path.insert(0, sys.argv[1]); import child; child.APP_DATA = sys.argv[2]',
    'repo = sys.argv[3]; os.environ.update(MARU_PARENT_WS=sys.argv[4], MARU_WS=sys.argv[5])',
    'sys.stdin = io.TextIOWrapper(io.BytesIO(json.dumps({"hook_event_name": "Stop", "cwd": repo, "last_assistant_message": "끝"}).encode()))',
    'child.cmd_report_write(sys.argv[2], ["/nonexistent", repo])',
    'subprocess.run(["git", "-C", repo, "checkout", "-q", "-b", "claude/later"], check=True)',
    'os.environ.update(MARU_APP_SESSION="' + SESS + '", MARU_REQ_KEY="' + KEY + '", MARU_WS=sys.argv[4])',
    'child.cmd_ws_list(sys.argv[2], [])'].join('\n');
  const out = cp.execFileSync('python3', ['-I', '-c', py, path.join(APP_DIR, '..', 'scripts'), data, repo, ME, K1], { encoding: 'utf8', env: genv });
  const rows = Object.fromEntries(out.trim().split('\n').map((l) => l.split('\t')).filter((c) => c.length === 7).map((c) => [c[0], c]));
  assert.deepStrictEqual(rows.id.slice(0, 5), ['id', '상태', '제목', '폴더', '브랜치']);
  assert.strictEqual(rows[K1][4], 'claude/folder-br', '보고를 쓸 때의 브랜치');
  assert.strictEqual(rows[K2][4], 'claude/later (폴더)', '보고가 없으면 폴더의 지금 브랜치');
  assert.strictEqual(rows[K3][4], '-');
  assert.strictEqual(rows[K4][4], 'claude/read-one', 'read/ 의 보고, 「답함」 표지는 건너뜀');
  assert.strictEqual(rows[K5][4], '-', '안전하지 않은 브랜치 이름은 버린다');
  assert.ok(/미검증/.test(out), '브랜치가 미검증 값이라고 알린다');
  const rep = fs.readdirSync(rd).filter((n) => n.endsWith('-' + K1 + '.json'));
  const parsed = L.parseReport(fs.readFileSync(path.join(rd, rep[0]), 'utf8'));
  assert.ok(parsed && parsed.from === K1, '앱의 보고 해석이 branch 키를 받아들인다');
});

t('wakeDue: 켜짐·pty·보낼 수 있음·초안 없음·새 보고가 3초 지남·간격·1시간 상한(R26)', () => {
  const base = { on: true, hasTerm: true, canSend: true, draft: false, newestAt: NOW - 5000, wokeFor: 0, lastWakeAt: 0, recent: [], nowMs: NOW };
  assert.ok(L.wakeDue(base));
  assert.ok(!L.wakeDue({ ...base, on: false }), '꺼짐');
  assert.ok(!L.wakeDue({ ...base, hasTerm: false }), 'pty 없음: 새로 띄우지 않는다');
  assert.ok(!L.wakeDue({ ...base, canSend: false }), '일하는 중');
  assert.ok(!L.wakeDue({ ...base, draft: true }), '사용자 초안');
  assert.ok(!L.wakeDue({ ...base, newestAt: 0 }), '안 읽은 보고 없음');
  assert.ok(!L.wakeDue({ ...base, newestAt: NOW - 1000 }), '3초 묶기');
  assert.ok(!L.wakeDue({ ...base, wokeFor: NOW - 5000 }), '이미 이 보고로 깨움');
  assert.ok(L.wakeDue({ ...base, wokeFor: NOW - 9000 }), '더 새 보고');
  assert.ok(!L.wakeDue({ ...base, lastWakeAt: NOW - 10000 }), '20초 간격');
  assert.ok(!L.wakeDue({ ...base, recent: Array.from({ length: L.WAKE_HOUR_MAX }, (_, i) => NOW - 60000 * (i + 1)) }), '1시간 상한');
  assert.ok(L.wakeDue({ ...base, recent: Array.from({ length: L.WAKE_HOUR_MAX }, () => NOW - 3700 * 1000) }), '한 시간 넘은 것은 세지 않는다');
  assert.ok(!L.wakeDue(null));
});
t('wakeText: 고정 문장이고 읽기 화면이 알림 줄로 알아본다(R26)', () => {
  for (const lang of ['ko', 'en']) {
    const s = L.wakeText(lang); assert.ok(s.length > 20 && !s.includes('\n'));
    assert.strictEqual(L.talkUserSys(s), 'wake'); assert.strictEqual(L.talkUserNote(s), null);
  }
  assert.strictEqual(L.wakeText('xx'), L.wakeText('ko'));
  assert.strictEqual(L.talkUserSys('마루 자동 알림 이라고 썼어'), null, '사용자가 쓴 글은 그대로');
});
t('autoDoneDue: 10분 조용·질문/백그라운드/대기/입력/보고 없음·보는 중이면 안 됨(R27)', () => {
  const w = { parentId: ME, toldAt: NOW - 3600e3 };
  const r = { at: NOW - L.AUTO_DONE_IDLE_MS - 1000, bg: 0, surf: '' };
  const base = { on: true, w, state: 'idle', report: r, ask: false, active: false, nowMs: NOW };
  assert.ok(L.autoDoneDue(base));
  assert.ok(!L.autoDoneDue({ ...base, on: false }), '꺼짐');
  assert.ok(!L.autoDoneDue({ ...base, active: true }), '보고 있는 세션');
  assert.ok(!L.autoDoneDue({ ...base, state: 'busy' })); assert.ok(!L.autoDoneDue({ ...base, state: 'waiting' })); assert.ok(!L.autoDoneDue({ ...base, state: 'exited' }));
  assert.ok(!L.autoDoneDue({ ...base, ask: true }), '질문을 남김');
  assert.ok(!L.autoDoneDue({ ...base, report: { ...r, bg: 1 } }), '백그라운드 일');
  assert.ok(!L.autoDoneDue({ ...base, report: null }), '보고 없음');
  assert.ok(!L.autoDoneDue({ ...base, report: { ...r, at: NOW - 60000 } }), '10분 전');
  assert.ok(!L.autoDoneDue({ ...base, w: { ...w, ptyInAt: r.at + 1 } }), '보고 뒤 입력');
  assert.ok(!L.autoDoneDue({ ...base, w: { ...w, tellQueue: [{ text: 'x', at: NOW }] } }), '대기 지시');
  assert.ok(!L.autoDoneDue({ ...base, w: { toldAt: 0 } }), '하위 세션 아님');
  assert.ok(!L.autoDoneDue({ ...base, w: { ...w, done: true } }), '이미 완료');
});
t('child-approved.json: autoWake·autoDone 은 없으면 켜짐, 끈 값은 저장 왕복', () => {
  const v = L.validateApproved({ version: 2, auto: true, dirs: [] }); assert.strictEqual(v.autoWake, true); assert.strictEqual(v.autoDone, true);
  const v2 = L.validateApproved({ version: 2, auto: true, autoWake: false, autoDone: false, dirs: [] }); assert.strictEqual(v2.autoWake, false); assert.strictEqual(v2.autoDone, false);
  const d = fs.mkdtempSync(path.join(tmp, 'ap-')); const f = path.join(d, 'child-approved.json');
  assert.strictEqual(L.readApprovedFile(f).autoWake, true, '파일 없음');
  L.saveApprovedFile(f, { auto: true, anyDir: true, autoWake: false, autoDone: true, list: [] });
  const r = L.readApprovedFile(f); assert.strictEqual(r.autoWake, false); assert.strictEqual(r.autoDone, true); assert.strictEqual(r.anyDir, true);
});
