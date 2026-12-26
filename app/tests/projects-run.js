'use strict';
// @MX:NOTE 프로젝트 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 main/projects.js 를 임시 홈에서 돌린다
// @MX:SPEC docs/specs/projects.md
const Module = require('module'); const fs = require('fs'); const path = require('path'); const orig = Module._load; let picked = [];
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'isPackaged' ? false : k === 'showOpenDialog' ? async () => ({ canceled: false, filePaths: picked }) : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.HOME; if (!home || !path.basename(home).startsWith('maru-pj-')) { console.error('임시 홈에서만 돌린다(tests/projects.js 가 띄운다)'); process.exit(2); }
const L = require('../lib'); require('../main/mobile');
const ST = require('../main/state'); const WS = require('../main/workspaces'); const SP = require('../main/spaces'); const PJ = require('../main/projects'); const { S, wsOf } = ST;
const root = process.env.MARU_HOME; const D = path.join(root, 'data'); const read = (f) => fs.readFileSync(f, 'utf8').trim(); const rel = (p) => path.relative(home, p); const sess = () => JSON.parse(read(path.join(D, 'project-sessions.json'))).rows;
const pick = async (p) => { picked = [p]; return PJ.pickFolder(); };
(async () => {
  WS.claudeFound(); const out = {}; const lead = WS.addWorkspace(root, '마루', null, false, { space: 'me' }); const kid = WS.addWorkspace(path.join(home, 'work'), '하위', null, false, { parentId: lead.id }); S.activeId = lead.id;
  out.folder = []; for (const p of [root, D, home, '/', path.join(home, 'work/blog')]) out.folder.push((await pick(p)).reason || null);
  const tok = (await pick(path.join(home, 'work/blog'))).token; const a = await PJ.create({ name: '기술 블로그', rules: '짧게', token: tok }); out.key = a.key; out.made = [a.ok, a.key]; out.log = read(process.env.MARU_LOG); out.answered = read(path.join(D, 'state/space-answered.txt'));
  out.bad = []; for (const o of [{ name: ' ' }, { name: 'x', rules: '가'.repeat(4001) }, { name: '기술 블로그' }, { name: 'y', token: tok }]) out.bad.push((await PJ.create(o)).reason);
  fs.writeFileSync(process.env.MARU_LOG + '.rc', '5'); const q = await PJ.create({ name: 'Plan' }); out.queued = [q.ok, q.key];
  fs.writeFileSync(process.env.MARU_LOG + '.rc', '1'); out.fail = [(await PJ.create({ name: '안 됨' })).reason, PJ.list().list.some((x) => x.name === '안 됨')];
  const c = PJ.start(a.key, '첫 글을 쓰자\n둘째 줄'); const w = wsOf(c.id); out.chat = [c.ok, w.title, rel(w.cwd), w.project, w.origin, fs.readFileSync(w.childPromptFile, 'utf8'), S.activeId === w.id && w.pjTrust === true];
  const n = PJ.start(q.key, ''); out.none = [n.ok, rel(wsOf(n.id).cwd)]; out.long = PJ.start(a.key, '가'.repeat(9000)).reason;
  const sid = '00000000-0000-4000-8000-000000000001'; w.claudeSid = sid; w.claudeSidAt = Date.now(); WS.wsChanged(true); const r0 = sess().find((x) => x.sid === sid); out.noted = [r0.key, r0.title];
  const o1 = PJ.setChat(sid, ''); WS.wsChanged(true); out.out = [o1.ok, w.project, sess().find((x) => x.sid === sid).key, sess().find((x) => x.sid === sid).key]; const o2 = PJ.setChat(sid, a.key); out.back = [o2.ok, w.project, sess().find((x) => x.sid === sid).key];
  lead.claudeSid = '00000000-0000-4000-8000-000000000002'; kid.claudeSid = '00000000-0000-4000-8000-000000000003'; out.lead = [PJ.setChat(lead.claudeSid, a.key).reason, PJ.setChat(kid.claudeSid, a.key).reason];
  kid.project = a.key; WS.wsChanged(true); out.kid = [sess().some((x) => x.sid === kid.claudeSid), PJ.detail(a.key).chats.some((x) => x.id === kid.id)]; kid.project = null;
  { const z = wsOf(n.id); const s1 = '00000000-0000-4000-8000-000000000011'; const s2 = '00000000-0000-4000-8000-000000000012'; z.claudeSid = s1; z.claudeSidAt = Date.now(); WS.wsChanged(true); PJ.setChat(s1, ''); z.claudeSid = s2; WS.wsChanged(true); out.cleared = [(sess().find((x) => x.sid === s2) || {}).key, z.project]; }
  { const IS = require('../main/inbox-setup'); const md = IS.memDirOfScope('me'); fs.mkdirSync(md, { recursive: true }); const tag = a.key.split('/')[0]; const put = (n, name, extra, at) => { const f = path.join(md, n + '.md'); fs.writeFileSync(f, `---\nname: ${name}\ndescription: ${name} 한 줄\nmetadata:\n  type: project\n${extra}---\n\n${name} 본문\n`); fs.utimesSync(f, at, at); };
    put('scope-one', '범위', `  scope: project:${a.key}\n`, 1000); put('tag-one', '태그', `  tags: [${tag}, x]\n`, 2000); put('dead', '지움', `  tags: [${tag}]\n  status: deprecated\n`, 3000); put('other', '남', '  tags: [다른]\n  scope: project:다른/일\n', 4000); put('glob', '전역', '  scope: global\n', 5000);
    out.mems = PJ.memList(a.key).items.map((m) => [m.slug, m.title, m.desc]); const one = PJ.memOne(a.key, 'tag-one'); out.mem = [one.body, one.hash.length, PJ.memOne(a.key, 'other').reason, PJ.memOne(a.key, 'dead').reason, PJ.memOne(a.key, '../x').reason];
    const real = IS.memDirect; const calls = []; let code = 0; IS.memDirect = async (...x) => { calls.push(x); return { code, last: '' }; };
    const w1 = (mode, slug, o) => PJ.memWrite(a.key, mode, slug, o); out.memw = [(await w1('set', 'tag-one', { hash: 'h', desc: '태그 한 줄', body: '새 글' })).ok, (await w1('set', 'tag-one', { hash: 'h', desc: '새 줄', body: '새 글' })).ok, (await w1('undo', 'dead', {})).ok]; out.memc = calls.map((x) => [x[0], x[1], x[2], x[3]]);
    out.memno = []; for (const [mode, slug, o] of [['set', 'tag-one', { desc: 'a', body: ' ' }], ['set', 'tag-one', { desc: '', body: 'a' }], ['drop', 'glob', {}], ['rm', 'tag-one', {}]]) out.memno.push((await w1(mode, slug, o)).reason); for (code of [4, 6, 12, 11]) out.memno.push((await w1('drop', 'tag-one', {})).reason); out.memn = calls.length; IS.memDirect = real; }
  { const IS = require('../main/inbox-setup'); const md = IS.memDirOfScope('me'); const rm = path.join(D, 'rooms', L.pjRoomId(a.key), 'memory'); const flag = () => JSON.parse(read(path.join(D, 'project-config.json'))).items[a.key].room === true; const real = IS.memRoom; const bad = [];
    for (const code of [12, 5, 11, -1]) { IS.memRoom = async () => { bad.push(flag()); return { code, last: '' }; }; bad.push((await PJ.memShare(a.key, false)).reason, flag()); } IS.memRoom = real; out.shareBad = bad;
    fs.writeFileSync(path.join(md, 'MEMORY.md'), '- [범위](scope-one.md) — 한 줄\n- [전역](glob.md) — 한 줄\n');
    const has = (dir) => ['scope-one', 'glob'].map((n) => fs.existsSync(path.join(dir, n + '.md'))); const l0 = PJ.memList(a.key); const off = await PJ.memShare(a.key, false); const l1 = PJ.memList(a.key); out.share = [l0.share, off.ok, l1.share, l1.items.map((m) => m.slug), has(md), has(rm), flag()];
    const m1 = PJ.memOne(a.key, 'scope-one'); const wr = await PJ.memWrite(a.key, 'set', 'scope-one', { hash: m1.hash, desc: '새 한 줄', body: '방의 새 글' }); out.shareW = [wr.ok, wr.reason || null, PJ.memOne(a.key, 'scope-one').body, /방의 새 글/.test(read(path.join(rm, 'scope-one.md')))];
    const on = await PJ.memShare(a.key, true); out.shareOn = [on.ok, PJ.memList(a.key).share, PJ.memOne(a.key, 'scope-one').body, has(md), fs.existsSync(path.join(rm, 'scope-one.md')), flag()]; out.shareNo = [(await PJ.memShare(a.key, 'x')).reason, (await PJ.memShare('없는/것', false)).reason, PJ.patch(a.key, { room: true }).ok, flag()]; }
  { const cf = path.join(D, 'project-config.json'); const o = JSON.parse(read(cf)); o.items[a.key].room = true; fs.writeFileSync(cf, JSON.stringify(o)); PJ.forget(); const at = () => [require('../main/inbox-setup').memDirOfScope('me'), path.join(D, 'rooms', L.pjRoomId(a.key), 'memory')].map((x) => fs.existsSync(path.join(x, 'scope-one.md')));
    await PJ.roomSync('me'); const x = at(); delete o.items[a.key].room; fs.writeFileSync(cf, JSON.stringify(o)); PJ.forget(); await PJ.roomSync('me'); out.sync = [x, at()]; }
  const d = PJ.detail(a.key); out.detail = [d.ok, d.name, d.rules, d.folder.shown, d.folder.ok, d.chats.length];
  const jd = path.join(SP.claudeDirFor('me'), 'projects', L.projectSlug(w.cwd)); fs.mkdirSync(jd, { recursive: true }); fs.writeFileSync(path.join(jd, sid + '.jsonl'), JSON.stringify({ type: 'user', sessionId: sid, message: { role: 'user', content: '첫 글을 쓰자' } }) + '\n');
  const old = Date.now() / 1000 - 5 * 86400; fs.utimesSync(path.join(jd, sid + '.jsonl'), old, old);
  await WS.closeWorkspace(w.id, true); const d2 = PJ.detail(a.key); out.closed = [d2.chats.length, d2.chats[0] && d2.chats[0].open];
  const re = await PJ.openChat(a.key, sid); const w2 = wsOf(re.id) || {}; out.reopen = [re.ok, w2.pendingResume === sid, w2.project, (await PJ.openChat(a.key, sid)).id === re.id];
  { const other = path.join(home, 'work'); const s3 = '00000000-0000-4000-8000-000000000021'; const od = path.join(SP.claudeDirFor('me'), 'projects', L.projectSlug(other)); fs.mkdirSync(od, { recursive: true }); fs.writeFileSync(path.join(od, s3 + '.jsonl'), JSON.stringify({ type: 'user', sessionId: s3, cwd: other, message: { role: 'user', content: 'x' } }) + '\n'); fs.utimesSync(path.join(od, s3 + '.jsonl'), old, old);
    const x = WS.addWorkspace(other, '밖', null, false, { space: 'me' }); x.claudeSid = s3; x.claudeSidAt = Date.now(); PJ.setChat(s3, a.key); await WS.closeWorkspace(x.id, true); const rx = await PJ.openChat(a.key, s3); out.trust = [w2.pjTrust === true, rx.ok, (wsOf(rx.id) || {}).pjTrust === true]; }
  fs.rmSync(path.join(home, 'work/blog'), { recursive: true }); out.gone = PJ.start(a.key, '').reason;
  fs.writeFileSync(path.join(D, 'project-config.json'), '{broken'); PJ.forget(); out.broken = [PJ.patch(a.key, { pin: true }).reason, read(path.join(D, 'project-config.json'))];
  process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0);
})().catch((e) => { process.stdout.write('ERR ' + (e && e.stack) + '\n'); process.exit(1); });
