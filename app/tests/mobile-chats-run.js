'use strict';
// @MX:NOTE 「대화」 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 main/mobile-chats.js 를 임시 홈에서 돌린다
// @MX:SPEC docs/specs/mobile.md
const Module = require('module'); const fs = require('fs'); const path = require('path');
const orig = Module._load;
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const home = process.env.MARU_HOME; if (!home || !path.basename(home).startsWith('maru-chats-')) { console.error('임시 홈에서만 돌린다(tests/mobile.js 가 띄운다)'); process.exit(2); } // 실제 data 에 쓰지 않게
 const L = require('../lib');
require('../main/mobile');
const ST = require('../main/state'); const WS = require('../main/workspaces'); const SP = require('../main/spaces'); const { chatDo, nameFrom } = require('../main/mobile-chats'); const CHATS = new Proxy({}, { get: (t, k) => chatDo(k) });
WS.claudeFound(); // 임시 홈의 가짜 claude 를 찾는다
const sid = (n) => '00000000-0000-4000-8000-00000000000' + n;
const talk = (space, n, title, ageMs) => { // 그 칸의 대화 기록 파일 하나
  const dir = path.join(SP.claudeDirFor(space), 'projects', L.projectSlug(fs.realpathSync(home))); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, sid(n) + '.jsonl'); fs.writeFileSync(f, JSON.stringify({ type: 'user', sessionId: sid(n), message: { role: 'user', content: title } }) + '\n'); const t = (Date.now() - ageMs) / 1000; fs.utimesSync(f, t, t);
};
(async () => {
  const out = {}; const me = WS.addWorkspace(home, '마루', null, false, { space: 'me' }); const co = WS.addWorkspace(home, '회사 마루', null, false, { space: 'company/acme' });
  const kid = WS.addWorkspace(home, '하위', null, false, { parentId: me.id }); ST.S.activeId = me.id;
  const role = () => L.mobileWsView(WS.wsView(), { company: true }).map((w) => [w.title, w.role]);
  const a = CHATS['mobile:chat-new'](me.id); const w = ST.wsOf(a.id);
  out.made = [a.ok, w.cwd === fs.realpathSync(home), w.space, w.title, ST.S.activeId === a.id, w.parentId];
  nameFrom({ id: a.id, text: '/clear' }); out.slash = w.title; nameFrom({ id: a.id, text: '제주도 여행 일정을 같이 짜 보자 렌터카도\n둘째 줄' }); out.named = w.title; nameFrom({ id: a.id, text: '다른 말' }); out.kept = w.title;
  const c = CHATS['mobile:chat-new'](co.id); out.co = [c.ok, ST.wsOf(c.id).space]; out.roles = role();
  out.rename = [CHATS['mobile:chat-name'](a.id, '  여행 ').ok, w.title, CHATS['mobile:chat-name'](me.id, 'x').ok, CHATS['mobile:chat-name'](kid.id, 'x').ok];
  out.noClose = [(await CHATS['mobile:chat-close'](me.id, true)).ok, (await CHATS['mobile:chat-close'](kid.id, true)).ok];
  w.fx = null; const real = ST.wsState; ST.wsState = (x) => (x === w ? 'busy' : real(x));
  out.close = [(await CHATS['mobile:chat-close'](a.id)).reason, (await CHATS['mobile:chat-close'](a.id, true)).ok, !!ST.wsOf(a.id)]; ST.wsState = real;
  talk('me', 1, '냉장고 고르기', 5 * 86400000); talk('me', 2, '방금 쓴 대화', 60000); talk('company/acme', 3, '회사 대화', 3600000);
  out.past = [CHATS['mobile:past'](me.id).map((x) => x.title), CHATS['mobile:past'](co.id).map((x) => x.title)];
  const o = CHATS['mobile:past-open'](me.id, sid(1)); const ow = ST.wsOf(o.id); out.old = [o.ok, ow && ow.pendingResume === sid(1), ow && ow.title, ow && ow.space];
  out.again = CHATS['mobile:past-open'](me.id, sid(1)).id === o.id; out.listed = CHATS['mobile:past'](me.id).map((x) => x.title);
  out.live = [CHATS['mobile:past-open'](me.id, sid(2)).reason, CHATS['mobile:past-open'](me.id, sid(2), true).ok];
  out.cross = CHATS['mobile:past-open'](me.id, sid(3), true).reason;
  // 먼저 말 걸기에 권할 일(R27): 그 칸의 원본만, 완료한 것·맡길 문장이 없는 것은 뺀다
  const put = (dir, f, s) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f), s); }; const now = Math.floor(Date.now() / 1000);
  put(path.join(home, 'data'), 'todos.txt', 'maru|3|책상 정리|책상 정리를 도와줘\nmaru|9|직접 할 일|\nmaru|8|끝난 일|끝난 일을 해 줘\nmaru|7|발표 자료 정리|발표 자료를 정리해 줘\n'); put(path.join(home, 'data'), 'todo-done.txt', now + '|done|maru|끝난 일\n');
  put(path.join(home, 'data'), 'spaces.json', JSON.stringify({ v: 1, asked: true, last: 'me', companies: [{ slug: 'acme', name: 'Acme', state: 'active', created: '' }] }));
  put(ST.viewSources('company/acme').find((x) => x.space === 'company/acme').data, 'todos.txt', 'acme|5|회사 보고|회사 보고를 써 줘\n');
  out.greet = [CHATS['mobile:greet'](me.id), CHATS['mobile:greet'](co.id).map((x) => x.title)];
  ST.S.picking = true; out.busy = CHATS['mobile:chat-new'](me.id).reason;
  process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0);
})().catch((e) => { process.stdout.write('ERR ' + (e && e.stack) + '\n'); process.exit(1); });
