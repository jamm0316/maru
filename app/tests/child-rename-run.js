'use strict';
// @MX:NOTE 이름 바꾸기 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고, 진짜 child.py 가 쓴 요청을 진짜 main 이 처리하게 한다
// @MX:SPEC docs/specs/rename.md
const Module = require('module'); const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process'); const orig = Module._load;
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.HOME; if (!home || !path.basename(home).startsWith('maru-rn-')) { console.error('임시 홈에서만 돌린다(tests/child-rename.js 가 띄운다)'); process.exit(2); }
const L = require('../lib'); require('../main/mobile');
const ST = require('../main/state'); const WS = require('../main/workspaces'); const KIDS = require('../main/children'); const { S } = ST;
const root = process.env.MARU_HOME; const D = path.join(root, 'data'); const CO = process.env.CO_DATA;
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
let answer = true; // false: 앱이 답하지 않는 때
async function run(args, lead, extra) {
  const dir = path.join(D, 'state', 'app', 'requests');
  const p = spawn('python3', ['-I', path.join(root, 'scripts', 'child.py'), ...args], { env: { PATH: process.env.PATH, HOME: home, MARU_DATA: D, MARU_LANG: 'ko', MARU_APP_SESSION: lead.sessionId, MARU_REQ_KEY: lead.reqKey, MARU_WS: lead.id, ...extra } });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const iv = setInterval(() => { // 앱의 훑기 대신: 요청 파일을 하나씩 처리한다
    if (!answer) return;
    let names = []; try { names = fs.readdirSync(dir).filter((n) => L.REQ_NAME_RE.test(n)); } catch { return; }
    for (const n of names) { const f = path.join(dir, n); const st = fs.statSync(f); const text = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f); KIDS.handleChildRequest({ name: n, size: st.size, mtimeMs: st.mtimeMs, text }); }
  }, 50);
  const code = await new Promise((r) => { p.on('close', r); }); clearInterval(iv);
  return [code, out.trim()];
}
(async () => {
  const out = {}; WS.claudeFound();
  const lead = WS.addWorkspace(root, '마루', null, false, { space: 'me' }); const kid = WS.addWorkspace(path.join(home, 'work'), '이력서 초안', null, false, { parentId: lead.id }); const top = WS.addWorkspace(path.join(home, 'work'), '남', null, false, { space: 'me' });
  for (const w of [lead, top]) { w.term = { process: 'claude', pid: 1, write() {}, kill() {} }; w.sessionId = w.sessionId || 'sess-' + w.id; w.reqKey = 'a'.repeat(64); }
  lead.isRoot = true; top.isRoot = true; S.activeId = lead.id; WS.wsChanged(true);
  const saved = (id) => { const o = json(path.join(D, 'workspaces.json')); return [].concat(...(Array.isArray(o) ? [o] : Object.values(o).filter(Array.isArray))).find((e) => e.id === id).title; };
  out.kid = [await run(['ws-rename', kid.id, '맞춤', '백엔드 채용'], lead), kid.title, saved(kid.id)];
  out.dup = [await run(['ws-rename', kid.id, '남'], lead), kid.title];
  out.me = [await run(['ws-rename', 'me', '총괄'], lead), lead.title];
  out.other = [await run(['ws-rename', kid.id, '훔침'], top), kid.title];
  out.long = await run(['ws-rename', kid.id, '가'.repeat(41)], lead);
  out.nokey = await run(['ws-rename', kid.id, 'x'], lead, { MARU_REQ_KEY: '' });
  out.proj = [await run(['project-rename', 'career/apply', '맞춤 백엔드 채용 공고 지원'], lead), json(path.join(D, 'project-state.json'))];
  out.pj = [await run(['project-rename', 'blog/blog', '새 블로그'], lead), json(path.join(D, 'project-config.json')).items['blog/blog'].name, json(path.join(D, 'project-state.json'))['blog/blog'].title];
  out.gone = await run(['project-rename', 'no/such', '이름'], lead);
  out.badname = await run(['project-rename', 'career/apply', '이름<b>'], lead);
  out.co = [await run(['project-rename', 'work/sso', 'SSO 교체'], lead), json(path.join(CO, 'project-state.json')), 'work/sso' in json(path.join(D, 'project-state.json'))];
  const PJ = require('../main/projects'); out.coOnly = [PJ.renameKey('company/acme', 'career/apply', '못 바꿈').reason, PJ.renameKey('company/acme', 'work/sso', 'SSO 다시').ok];
  fs.writeFileSync(path.join(D, 'project-state.json'), '{깨짐'); out.broken = [PJ.renameKey('me', 'blog/blog', '깨진 위').reason, json(path.join(D, 'project-config.json')).items['blog/blog'].name, fs.readFileSync(path.join(D, 'project-state.json'), 'utf8')];
  { const cf = path.join(D, 'project-config.json'); const was = fs.readFileSync(cf, 'utf8'); fs.writeFileSync(path.join(D, 'project-state.json'), '{}'); fs.writeFileSync(cf, '{broken'); PJ.forget(); out.cfgBroken = [PJ.renameKey('me', 'blog/blog', '못 바꿈').reason, fs.readFileSync(path.join(D, 'project-state.json'), 'utf8')]; fs.writeFileSync(cf, was); PJ.forget(); }
  out.many = (await Promise.all(Array.from({ length: 12 }, (_, i) => run(['ws-rename', kid.id, '한꺼번에 ' + i], lead)))).map((r) => r[0]);
  answer = false; out.silent = await run(['ws-rename', kid.id, '답 없음'], lead);
  console.log('RESULT ' + JSON.stringify(out)); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
