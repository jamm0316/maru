'use strict';
// @MX:NOTE routine 시험이 따로 띄우는 자식 프로세스: electron 을 대역으로 바꾸고 main.js 를 읽은 뒤, 임시 저장소·홈·앱 설정 폴더에서
// 맡긴다 1차(skill-learn R71~R80)를 끝까지 돌린다. 가짜 시계를 쓰고 claude·실행기를 띄우지 않았는지 센다. 인자: <임시 폴더>
// @MX:SPEC docs/specs/skill-learn.md
const Module = require('module');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const dir = fs.realpathSync(process.argv[2]);
const home = path.join(dir, 'home'); const repo = path.join(dir, 'repo'); const userData = path.join(dir, 'userData');
const data = path.join(repo, 'data');
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
for (const d of [home, userData, path.join(data, 'state', 'app')]) fs.mkdirSync(d, { recursive: true });
put(path.join(repo, 'CLAUDE.md'), '# test\n'); put(path.join(repo, 'scripts', 'maru-status.sh'), '#!/bin/sh\n');
process.env.HOME = home; process.env.MARU_HOME = repo; delete process.env.CLAUDE_CONFIG_DIR; delete process.env.MARU_APP_UI; delete process.env.MARU_APP_SMOKE;
// 가짜 claude: 불리면 파일에 남긴다
const calls = path.join(dir, 'claude-calls');
put(path.join(home, '.local', 'bin', 'claude'), '#!/bin/sh\necho called >> "' + calls + '"\n'); fs.chmodSync(path.join(home, '.local', 'bin', 'claude'), 0o755);
process.env.PATH = path.join(home, '.local', 'bin') + ':' + process.env.PATH;
const spawned = [];
for (const k of ['spawn', 'execFile', 'exec', 'spawnSync', 'execFileSync', 'execSync']) { const o = cp[k]; cp[k] = function (...a) { spawned.push(String(a[0]) + ' ' + JSON.stringify(Array.isArray(a[1]) ? a[1] : [])); return o.apply(this, a); }; }

// 가짜 시계: 2026-01-19(월) 10:00 에서 시작
const RealDate = Date; let offset = new RealDate(2026, 0, 19, 10, 0).getTime() - RealDate.now();
global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } };
const setClock = (d, h, m, s) => { offset = new RealDate(2026, 0, d, h, m, s || 0).getTime() - RealDate.now(); };

const handlers = {};
const deep = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? () => deep() : deep()),
  apply: () => deep(), construct: () => deep(),
});
const over = (base, o) => new Proxy(base, { get: (t, k) => (k in o ? o[k] : t[k]) });
const electron = over(deep(), {
  app: over(deep(), { isPackaged: false, getPath: () => userData, getVersion: () => '9.9.9', getLocale: () => 'ko', on: () => {} }),
  ipcMain: over(deep(), { handle: (k, f) => { handlers[k] = f; }, on: () => {} }),
});
const orig = Module._load;
Module._load = function (req) { if (req === 'electron') return electron; if (req === 'node-pty') return deep(); return orig.apply(this, arguments); };

const appDir = path.resolve(__dirname, '..');
const timers = [];
const realInterval = global.setInterval; const realTimeout = global.setTimeout;
require(path.join(appDir, 'main.js'));
const ST = require(path.join(appDir, 'main', 'state.js'));
const SCH = require(path.join(appDir, 'main', 'schedules.js'));
const NT = require(path.join(appDir, 'main', 'notices.js'));
const skillsFile = path.join(data, 'state', 'maru-skills.json');
const LN = require(path.join(appDir, 'main', 'learned.js'));
const mainFrame = { url: require('url').pathToFileURL(path.join(appDir, 'renderer', 'index.html')).href };
const win = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, isFocused: () => false, webContents: { send: () => {}, mainFrame } };
ST.S.win = win;
const ev = { sender: win.webContents, senderFrame: mainFrame };
const call = (name, ...a) => handlers[name](ev, ...a);

// 임시 기록: 월요일 4번 쓴 검증됨 절차
const skillBody = '---\nname: meeting-notes\ndescription: "x"\n---\n1. a\n';
const skillFile = path.join(home, '.claude', 'skills', 'meeting-notes', 'SKILL.md');
put(skillFile, skillBody);
put(path.join(data, 'state', 'maru-skills.json'), JSON.stringify({ v: 1, off: null, skills: [{ name: 'meeting-notes', label: '회의록 정리', status: 'verified', created: 1, refs: [], sha256: crypto.createHash('sha256').update(skillBody).digest('hex') }] }));
put(path.join(data, 'state', 'skill-use.jsonl'), ['2025-12-22', '2025-12-29', '2026-01-05', '2026-01-12'].map((d) => JSON.stringify({ d, v: 1, s: { 'meeting-notes': { user: 1, model: 0, sessions: 1 } } })).join('\n') + '\n{깨진 줄\n');
const stateFile = path.join(data, 'state', 'skill-routine.json');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const state = () => readJson(stateFile);
const sched = () => (readJson(path.join(data, 'schedules.json')) || { schedules: [] }).schedules;
const asks = () => ((readJson(path.join(data, 'notices.json')) || { items: [] }).items || []).filter((n) => n.ask);

const out = [];
const ok = (cond, label) => out.push((cond ? 'ok ' : 'FAIL ') + label);
const flush = () => new Promise((r) => realTimeout(r, 20));

(async () => {
  global.setInterval = (f) => { timers.push(f); return { unref() {} }; };
  global.setTimeout = () => ({ unref() {} });
  NT.startNotices(); const skillTick = timers[timers.length - 1]; const schedTick = timers[timers.length - 2];
  const before = timers.length; SCH.startScheduler(); const [scan, tick] = timers.slice(before);
  global.setInterval = realInterval; global.setTimeout = realTimeout;
  const mark = spawned.length;

  // 꺼짐: 상태 파일 없음 · on:false · 깨짐
  skillTick();
  ok(!fs.existsSync(stateFile) && !asks().length && LN.routineView('me').on === false, '상태 파일 없음: 만들지 않고 묻지 않는다');
  for (const body of ['{"v":1,"on":false,"items":{}}', '{깨짐']) {
    put(stateFile, body); skillTick();
    ok(fs.readFileSync(stateFile, 'utf8') === body && !asks().length, '꺼짐·깨짐: 파일을 건드리지 않고 묻지 않는다 ' + body);
  }
  fs.unlinkSync(stateFile);
  ok(call('learned:routine', 'off', 'me').ok && !fs.existsSync(stateFile), '끄기: 상태 파일이 없으면 만들지 않는다');
  ok(!fs.existsSync(path.join(data, 'schedule-runs')) && !fs.existsSync(path.join(data, 'state', 'app', 'reports')), '꺼짐: 실행 기록·보고 없음');

  ok(!call('learned:routine', 'on', 'company/acme').ok, '다른 칸의 조작은 거절');
  ok(call('learned:routine', 'on', 'me').ok && state().on === true, '켜기');
  setClock(19, 7, 59); skillTick();
  ok(!asks().length, '08:00 전에는 묻지 않는다');
  setClock(19, 10, 0); skillTick(); skillTick();
  ok(asks().length === 1 && asks()[0].dow === 1 && state().items['meeting-notes'].answer === null, '묻기 한 번');
  ok(LN.routineView('me').ask['meeting-notes'] === 1, '줄에 질문');

  // 맡기기 -> 확인 창 -> 취소
  ok(call('learned:routine', 'take', 'me', 'meeting-notes').ok, '확인 창에 올림');
  ok(!sched().length, '확인 전에는 예약이 없다');
  let c = call('schedules:get').consent;
  ok(c && c.kind === 'routine' && c.title === '회의록 정리' && c.times[0] === '09:00', '확인 창 내용');
  ok(call('learned:routine', 'take', 'me', 'meeting-notes').reason === 'busy', '확인 창이 떠 있으면 busy');
  call('schedules:answer', c.token, 'cancel');
  ok(!sched().length && state().items['meeting-notes'].answer === 'cancel' && !asks().length, '취소: 만들지 않고 cancel');
  setClock(20, 10, 0); skillTick();
  ok(!asks().length, '취소 뒤 30일 안에는 다시 묻지 않는다');

  // 다시 열린 물음에서 「등록」
  setClock(19, 10, 0);
  put(stateFile, JSON.stringify({ v: 1, on: true, items: { 'meeting-notes': { at: Date.now(), answer: null, no: 0, sched: null } } }));
  call('learned:routine', 'take', 'me', 'meeting-notes');
  c = call('schedules:get').consent; call('schedules:answer', c.token, 'open');
  const def = sched()[0];
  ok(def && def.kind === 'routine' && def.skill === 'meeting-notes' && !('space' in def) && state().items['meeting-notes'].answer === 'yes' && state().items['meeting-notes'].sched === def.id, '「등록」으로만 생긴다');
  ok(!JSON.stringify(state()).includes('회의록'), '상태 파일에 사용자 글·이름표를 남기지 않는다');

  // 등록 요청 파일로는 못 넣는다
  put(path.join(data, 'state', 'app', 'schedule-requests', Date.now() + '-0011aabb.json'), JSON.stringify({ id: 'sneaky', title: 't', kind: 'routine', days: 'daily', times: ['09:00'], skill: 'meeting-notes' }));
  scan();
  ok(!call('schedules:get').consent && sched().length === 1, '요청 파일의 routine 은 확인 창에 오르지 않는다');

  // 마루 작업 공간(가짜)
  const typed = [];
  const w = { id: 'w1', title: 'maru', isRoot: true, space: 'me', reqKey: 'a'.repeat(64), readOn: true, readFills: [], term: { write: (s) => typed.push(s) }, cwd: repo };
  ST.wss.set(w.id, w);
  const reports = () => { try { return fs.readdirSync(path.join(ST.STATE_DIR('me'), 'reports', w.id)).filter((n) => n.endsWith('.json')); } catch { return []; } };
  const runs = () => { try { return fs.readdirSync(path.join(data, 'schedule-runs', def.id)).filter((n) => n.endsWith('.json')); } catch { return []; } };

  // 때가 됨: 앱 알림만. 자동 깨움(maybeWake)이 읽는 보고 폴더에는 아무것도 생기지 않는다
  const dues = () => ((readJson(path.join(data, 'notices.json')) || { items: [] }).items || []).filter((n) => n.due);
  const results = () => ((readJson(path.join(data, 'notices.json')) || { items: [] }).items || []).filter((n) => n.kind === 'sched' && !n.due);
  schedTick();
  setClock(26, 8, 59, 30); tick(); setClock(26, 9, 0, 30); tick(); await flush();
  ok(runs().length === 1 && readJson(path.join(data, 'schedule-runs', def.id, runs()[0])).status === 'ok', '기록 1건');
  ok(!fs.existsSync(path.join(ST.STATE_DIR('me'), 'reports')) && !reports().length && !typed.length && !w.readFills.length, '깨움 채널(보고 파일)이 생기지 않는다');
  schedTick();
  ok(dues().length === 1 && dues()[0].name === '회의록 정리' && dues()[0].target.id === def.id && !dues()[0].late && !results().length, '앱 알림 1건, 「예약이 끝났어요」 없음');

  // 이미 켜진 칸을 다시 켜도 막 때가 된 알림은 사라지지 않는다
  setClock(33, 8, 59, 30); tick(); setClock(33, 9, 0, 30); call('learned:routine', 'on', 'me'); tick(); await flush();
  ok(runs().length === 2 && dues().length === 2, '켜진 것을 다시 켜기: 때가 된 알림 유지');
  ok(!spawned.slice(mark).some((s) => /claude|schedule_run|brief_run|skill-learn/.test(s)) && !fs.existsSync(calls), '실행기·claude 호출 0');

  // 「시작」: 채우기만
  let r = call('schedules:routine-start', def.id);
  ok(r.ok && w.readFills.length === 1 && w.readFills[0].text === '익힌 절차 「회의록 정리」(meeting-notes) 를 해 줘' && !typed.length, '「시작」은 채우기만 하고 Enter 를 보내지 않는다');

  // 끄면 돌지 않고 놓침도 없다
  ok(call('learned:routine', 'off', 'me').ok, '끄기');
  setClock(38, 12, 0); tick(); await flush();
  setClock(40, 8, 59, 30); tick(); setClock(40, 9, 0, 30); tick(); await flush();
  ok(runs().length === 2 && !reports().length && dues().length === 2 && sched().length === 1, '끈 뒤: 기록·알림·놓침 없음, 정의는 남는다');
  ok(call('schedules:routine-start', def.id).reason === 'off', '끈 뒤 「시작」 거절');
  ok(call('learned:routine', 'on', 'me').ok, '다시 켜기');

  // 사용자가 고치면 돌지 않는다
  put(skillFile, skillBody + '2. b\n');
  ok(call('schedules:routine-start', def.id).reason === 'edited' && w.readFills.length === 1, '고친 절차는 「시작」 거절');
  setClock(47, 8, 59, 30); tick(); setClock(47, 9, 0, 30); tick(); await flush();
  ok(runs().length === 2 && dues().length === 2, '고친 절차는 돌지 않는다');
  ok(call('schedules:get').items[0].state === 'hold', '화면에 쉬는 까닭');
  put(skillFile, skillBody);

  // 편집은 요일·시각만, skill 을 바꾼 파일은 「확인 필요」이고 저장으로 다시 승인하지 않는다
  ok(call('schedules:update', def.id, { days: [2], times: ['10:00'], enabled: true, title: '바꿈', skill: 'other' }).ok, '편집 저장');
  ok(sched()[0].title === '회의록 정리' && sched()[0].skill === 'meeting-notes' && sched()[0].days[0] === 2, '편집은 요일·시각만');
  const good = fs.readFileSync(path.join(data, 'schedules.json'), 'utf8');
  put(path.join(data, 'schedules.json'), good.replace('"meeting-notes"', '"other-skill"'));
  ok(call('schedules:get').items[0].state === 'check' && call('schedules:update', def.id, { days: [2], times: ['10:00'], enabled: true }).reason === 'changed', 'skill 을 바꾸면 확인 필요');
  put(path.join(data, 'schedules.json'), good);

  // 그만 맡기기
  ok(call('learned:routine', 'stop', 'me', 'meeting-notes').ok && !sched().length, '그만 맡기기');
  ok(fs.readdirSync(path.join(data, 'schedule-runs', '.trash')).length === 1 && state().items['meeting-notes'].answer === 'stop', '휴지 폴더에 남고 stop');

  // 「맞지 않음」
  put(stateFile, JSON.stringify({ v: 1, on: true, items: { 'meeting-notes': { at: Date.now(), answer: null, no: 0, sched: null } } }));
  ok(call('learned:routine', 'no', 'me', 'meeting-notes').ok && state().items['meeting-notes'].no === 1, '맞지 않음');
  ok(!call('learned:routine', 'no', 'me', 'meeting-notes').ok, '답한 물음에는 다시 답하지 않는다');

  // 「등록」을 누른 때의 재확인, 끄기·「맞지 않음」은 확인 창을 닫는다
  setClock(19, 10, 0);
  const openAsk = () => put(stateFile, JSON.stringify({ v: 1, on: true, items: { 'meeting-notes': { at: Date.now(), answer: null, no: 0, sched: null } } }));
  const takeC = () => { openAsk(); call('learned:routine', 'take', 'me', 'meeting-notes'); return call('schedules:get').consent; };
  const item = () => state().items['meeting-notes'];
  const register = (tok) => call('schedules:answer', tok, 'open');
  const closed = () => !call('schedules:get').consent && !sched().length;
  c = takeC(); call('learned:routine', 'off', 'me');
  ok(!!c && closed() && !register(c.token).ok && !sched().length && item().answer === null, '끄기는 확인 창을 닫는다');
  c = takeC(); call('learned:routine', 'no', 'me', 'meeting-notes');
  ok(!!c && closed() && item().answer === 'no' && item().no === 1, '「맞지 않음」은 확인 창을 닫는다');
  const skills = fs.readFileSync(skillsFile, 'utf8');
  c = takeC(); put(skillFile, skillBody + '2. b\n');
  ok(!register(c.token).ok && closed() && item().answer === null, '그사이 고친 절차는 등록하지 않는다');
  put(skillFile, skillBody);
  c = takeC(); put(skillsFile, skills.replace('"verified"', '"resting"'));
  ok(!register(c.token).ok && closed(), '그사이 쉼이 된 절차는 등록하지 않는다');
  put(skillsFile, skills);
  c = takeC(); put(stateFile, JSON.stringify({ v: 1, on: true, items: { 'meeting-notes': { at: Date.now(), answer: 'cancel', no: 0, sched: null } } }));
  ok(!register(c.token).ok && closed() && item().answer === 'cancel', '답이 끝난 물음은 등록하지 않는다');

  // 저장 실패: 거절·취소로 적지 않고 다음 날 다시 물을 수 있다
  const store = path.join(data, 'schedules.json'); const kept = fs.readFileSync(store, 'utf8');
  c = takeC(); fs.unlinkSync(store); fs.mkdirSync(store);
  ok(!register(c.token).ok && !call('schedules:get').consent && item().answer === null && item().retry === true, '저장 실패: 확인 창을 닫고 답을 비워 둔다');
  fs.rmdirSync(store); put(store, kept);
  skillTick();
  ok(!asks().length, '실패한 날에는 다시 알리지 않는다');
  setClock(20, 10, 0); skillTick();
  ok(asks().length === 1 && item().answer === null && !item().retry, '다음 날 다시 묻는다');

  // 요청 파일로 routine 을 바꿔치기할 수 없다
  c = takeC(); register(c.token);
  const made = fs.readFileSync(store, 'utf8');
  put(path.join(data, 'state', 'app', 'schedule-requests', Date.now() + '-0022aabb.json'), JSON.stringify({ id: sched()[0].id, title: 't', kind: 'brief' }));
  scan();
  ok(sched().length === 1 && !call('schedules:get').consent && fs.readFileSync(store, 'utf8') === made, '같은 id 의 요청은 거부');

  // 되돌림·쉼·보관 뒤에는 돌지 않고 「시작」도 거절
  const fills = w.readFills.length; const ran = runs().length; const alerted = dues().length;
  const listed = JSON.parse(skills).skills[0];
  let week = 26;
  for (const [label, list] of [['되돌림', []], ['쉼', [{ ...listed, status: 'resting' }]], ['보관', [{ ...listed, status: 'archived' }]]]) {
    put(skillsFile, JSON.stringify({ v: 1, off: null, skills: list }));
    ok(call('schedules:routine-start', def.id).reason === 'gone', label + ' 뒤 「시작」 거절');
    setClock(week, 8, 59, 30); tick(); setClock(week, 9, 0, 30); tick(); await flush(); week += 7;
    ok(runs().length === ran && dues().length === alerted && w.readFills.length === fills && !reports().length, label + ' 뒤 실행 없음');
  }
  put(skillsFile, skills);

  // 메인 창이 아닌 보낸 쪽은 거절
  const other = { sender: { id: 99 }, senderFrame: { url: 'https://example.com/' } };
  const onBefore = fs.readFileSync(stateFile, 'utf8');
  ok(handlers['learned:routine'](other, 'off', 'me').ok === false && fs.readFileSync(stateFile, 'utf8') === onBefore, '다른 보낸 쪽: 스위치');
  ok(handlers['schedules:routine-start'](other, def.id).ok === false && w.readFills.length === fills, '다른 보낸 쪽: 「시작」');
  call('learned:routine', 'stop', 'me', 'meeting-notes');
  setClock(20, 10, 0);
  c = takeC();
  ok(handlers['schedules:answer'](other, c.token, 'open').ok === false && !sched().length, '다른 보낸 쪽: 「등록」');
  call('schedules:answer', c.token, 'cancel');

  // 깨진 상태 파일에서 켜기: 백업을 남기고 모든 절차를 30일 동안 묻지 않는다
  put(stateFile, '{깨짐');
  ok(call('learned:routine', 'on', 'me').ok && fs.readFileSync(stateFile + '.bak', 'utf8') === '{깨짐' && state().on === true && item().answer === 'cancel', '깨진 파일: 백업 뒤 보수적으로 새로 쓴다');

  process.stdout.write(out.join('\n') + '\nDONE\n');
  process.exit(out.some((l) => l.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { process.stdout.write(out.join('\n') + '\nERR ' + (e && e.stack) + '\n'); process.exit(1); });
