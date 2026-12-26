'use strict';
// @MX:NOTE 메인 프로세스 조각: 설정 「익힌 일」. scripts/skill-learn.py 를 뒤에서 부른다(터미널 없음). 인자는 여기서 다시 확인한다.
// @MX:SPEC docs/specs/skill-learn.md
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, { learnedRun, learnedList, learnedBefore, learnedAdopt, routineHold, routineAsk, routineStopped, routineView });
const ST = require('./state');
const { S, ROOT, TEST_UI, PERSIST } = ST;
const WS = require('./workspaces');
const SYS = require('./system');
const OPEN = require('./open-past');

const curSpace = () => require('./spaces').curSpace();
const installedFile = (space, name) => path.join(ST.userSkillsDir(space), name, 'SKILL.md');

// skill-learn.py <cmd> [name] <그 칸 data> --skills <그 칸 스킬 폴더>
async function learnedRun(space, cmd, name, extra = []) {
  const script = ROOT ? path.join(ROOT, 'scripts', 'skill-learn.py') : null;
  const py = script && SYS.isFileSafe(script) ? ST.pythonBin() : null;
  if (!py) return { code: 1, stdout: '' };
  const env = { ...SYS.childEnv(false, ST.spaceVarsOf(space)), MARU_HOME: ROOT };
  const args = ['-I', script, cmd, ...(name ? [name] : []), ST.dataRootOf(space), '--skills', ST.userSkillsDir(space), ...extra];
  const r = await SYS.exec(py, args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024, env });
  return r ? { code: r.code, stdout: r.stdout } : { code: 1, stdout: '' };
}
async function learnedList(space) {
  const r = await learnedRun(space, 'list');
  return r.code === 0 ? L.learnedParse(r.stdout) : null;
}
// 승인함에서 설치하기 전에 지금 설치된 판의 해시를 잡아 두고, 설치한 뒤 마루 절차면 상태를 잇는다(R66). 실패해도 설치에는 영향이 없다
// 빈 값은 「그 이름의 폴더가 없었다」는 뜻이다. 폴더는 있는데 읽지 못하면 'other'(마루 것으로 잇지 않는다)
function learnedBefore(space, name) {
  const file = installedFile(space, name);
  const r = L.readRegular(file, 64 * 1024, false);
  if (r && !r.truncated) return crypto.createHash('sha256').update(r.text, 'utf8').digest('hex');
  try { fs.lstatSync(path.dirname(file)); return 'other'; } catch { return ''; }
}
async function learnedAdopt(space, name, before) {
  if (!L.LEARNED_NAME_RE.test(name)) return;
  try { await learnedRun(space, 'adopt', name, before ? ['--before', before] : []); } catch { /* 다음 다듬기에서는 사용자 것으로 본다 */ }
}
// ---- 맡긴다 1차(R71~R80): 스위치·질문·맡기기. 예약(routine)은 실행기 없이 알림만 한다(main/schedules.js) ----
const routineFile = (space) => path.join(ST.dataRootOf(space), 'state', 'skill-routine.json');
const readText = (file, max) => { const r = L.readRegular(file, max, false); return r && !r.truncated ? r.text : ''; };
// 상태 파일이 없거나 깨졌으면 null(꺼짐). 여기서는 만들지 않는다
const routineRead = (space) => L.routineParse(readText(routineFile(space), 64 * 1024));
function routineWrite(space, st) {
  const file = routineFile(space);
  try { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); } catch { /* 아래 쓰기가 실패한다 */ }
  return L.writeJsonAtomic(file, st, 'skill-routine');
}
const routineSkillsOf = (space) => L.routineSkills(readText(path.join(ST.dataRootOf(space), 'state', 'maru-skills.json'), 256 * 1024));
// 설치한 그대로인가(skill-learn.py untouched 와 같다): 폴더에 SKILL.md 하나뿐이고 sha 가 상태의 것이다
function asInstalled(space, k) {
  try {
    const top = ST.userSkillsDir(space); const dir = path.join(top, k.name);
    if (fs.lstatSync(top).isSymbolicLink() || !fs.lstatSync(dir).isDirectory()) return false;
    const names = fs.readdirSync(dir).filter((n) => !((n === '.DS_Store' || n.startsWith('._')) && fs.lstatSync(path.join(dir, n)).isFile()));
    if (names.length !== 1 || names[0] !== 'SKILL.md') return false;
    const r = L.readRegular(path.join(dir, 'SKILL.md'), 100 * 1024, false);
    return !!r && !r.truncated && k.shas.includes(crypto.createHash('sha256').update(r.text, 'utf8').digest('hex'));
  } catch { return false; }
}
// 맡긴 절차가 지금 돌 수 없는 까닭: 'off'(스위치 꺼짐·상태 없음) | 'gone'(수습·검증됨이 아님) | 'edited' | null
function routineHold(space, name) {
  const st = routineRead(space);
  if (!st || !st.on) return 'off';
  const k = routineSkillsOf(space).find((x) => x.name === name);
  if (!k || (k.status !== 'trial' && k.status !== 'verified')) return 'gone';
  return asInstalled(space, k) ? null : 'edited';
}
const routineSpaces = () => ['me', ...require('./spaces').companyDataDirs().map((c) => c.space)];
const readyOf = (space) => routineSkillsOf(space).filter((k) => k.status === 'verified' && asInstalled(space, k));
const useText = (space) => readText(path.join(ST.dataRootOf(space), 'state', 'skill-use.jsonl'), 1024 * 1024);
const givenOf = (list, space) => new Set(list.filter((r) => r.space === space).map((r) => r.skill));
// 오늘 물을 것 하나를 골라 물은 것으로 적는다(R73). 알림은 notices.js 가 낸다. -> { space, name, label, dow, at } | null
function routineAsk() {
  if (!ROOT || !PERSIST || TEST_UI) return null;
  const spaces = routineSpaces().map((space) => ({ space, st: routineRead(space) }));
  if (!spaces.some((s) => s.st && s.st.on)) return null; // 모두 꺼졌으면 판정하지 않는다
  const SCH = require('./schedules');
  const given = SCH.routineList(); const now = Date.now();
  const q = L.routineChoose(spaces.map((s) => ({ ...s, skills: s.st && s.st.on ? readyOf(s.space) : [], use: s.st && s.st.on ? useText(s.space) : '', given: givenOf(given, s.space) })), SCH.scheduleCount(), L.SCHED_MAX, now);
  if (!q) return null;
  const st = spaces.find((s) => s.space === q.space).st;
  return routineWrite(q.space, L.routineSet(st, q.name, null, now)) ? { ...q, at: now } : null;
}
// 답을 기다리는 물음의 요일. 더는 물을 것이 아니면 null
function openDow(space, st, k, now, use) {
  if (!L.routineOpen(st.items[k.name], now)) return null;
  const d = L.routineDay(use.get(k.name), L.localDay(now));
  return d ? d.dow : null;
}
// 화면 「익힌 일」에 보일 것. 꺼짐이면 { on: false } 뿐이다
function routineView(space) {
  const st = routineRead(space);
  if (!st || !st.on) return { on: false, ask: {}, given: {} };
  const SCH = require('./schedules'); const now = Date.now();
  const list = SCH.routineList(); const given = {};
  for (const r of list.filter((x) => x.space === space)) given[r.skill] = { id: r.id, days: r.days, times: r.times, hold: !r.ready ? 'check' : !r.enabled ? 'disabled' : routineHold(space, r.skill) };
  const ask = {}; const count = SCH.scheduleCount();
  if (count !== null && count < L.SCHED_MAX) {
    const use = L.routineUse(useText(space));
    for (const k of readyOf(space)) {
      const dow = given[k.name] ? null : openDow(space, st, k, now, use);
      if (dow !== null) ask[k.name] = dow;
    }
  }
  return { on: true, ask, given };
}
function answer(space, name, ans, sched) {
  const st = routineRead(space);
  if (st) routineWrite(space, L.routineSet(st, name, ans, Date.now(), sched));
  require('./notices').dropAsk(space, name);
}
// 맡긴 예약을 지웠을 때(「그만 맡기기」·예약 화면의 삭제). 30일 동안 다시 묻지 않는다
function routineStopped(space, name) { if (L.LEARNED_NAME_RE.test(String(name))) answer(space, name, 'stop'); }
// 「맡기기」: 확인 창에 올리기만 한다. 예약은 그 창의 「등록」으로만 생긴다(R74)
function take(space, name) {
  const st = routineRead(space); const now = Date.now(); const SCH = require('./schedules');
  const k = st && st.on ? readyOf(space).find((x) => x.name === name) : null;
  if (!k || givenOf(SCH.routineList(), space).has(name)) return { ok: false, reason: 'gone' };
  const dow = openDow(space, st, k, now, L.routineUse(useText(space)));
  if (dow === null) return { ok: false, reason: 'gone' };
  const id = 'routine-' + crypto.createHash('sha256').update(space + '|' + name).digest('hex').slice(0, 12);
  const def = L.schedRoutineDef({ id, title: k.label, dow, time: L.ROUTINE_TIME, skill: name, space });
  if (!def) return { ok: false, reason: 'fail' };
  // 「등록」을 누른 때에도 스위치·절차 상태·물음이 그대로여야 한다(R74)
  const still = () => { const cur = routineRead(space); return !!cur && !routineHold(space, name) && L.routineOpen(cur.items[name], Date.now()); };
  const done = (res) => {
    if (res === 'fail') askAgain(space, name); else answer(space, name, res === 'saved' ? 'yes' : 'cancel', res === 'saved' ? id : null);
  };
  const r = SCH.offerRoutine(def, done, still);
  return r === 'ok' ? { ok: true } : { ok: false, reason: r };
}
// 저장 실패는 답으로 적지 않는다: 줄의 물음은 남고, 알림은 다음 날 다시 물을 수 있다(R78)
function askAgain(space, name) {
  const st = routineRead(space);
  if (st) routineWrite(space, L.routineSet(st, name, null, Date.now(), null, true));
}
// 깨진 상태 파일에서 켜기: 백업을 남기고 모든 절차를 「30일 묻지 않음」으로 새로 쓴다(R80). 백업을 못 만들면 덮어쓰지 않는다
function recoverOn(space) {
  const file = routineFile(space);
  let there = true; try { fs.lstatSync(file); } catch { there = false; }
  if (!there) return routineWrite(space, L.routineNew());
  if (!L.backupCorruptFile(file)) return false;
  return routineWrite(space, L.routineRecovered(routineSkillsOf(space).map((k) => k.name), Date.now()));
}
function routineAct(act, space, name) {
  const NT = require('./notices'); const SCH = require('./schedules');
  if (act === 'on' || act === 'off') {
    const st = routineRead(space);
    if (act === 'off' && !st) return { ok: true }; // 상태 파일이 없거나 깨졌으면 이미 꺼진 것이라 만들지 않는다
    if (!(st ? routineWrite(space, { ...st, on: act === 'on' }) : recoverOn(space))) return { ok: false, reason: 'fail' };
    if (act === 'off') { NT.dropAsk(space); SCH.closeRoutineConsent(space); }
    // 꺼져 있다가 켤 때만, 이 칸의 routine 만 꺼진 동안의 시각을 건너뛴다
    SCH.touchRoutines(act === 'on' && !(st && st.on) ? space : null);
    return { ok: true };
  }
  if (typeof name !== 'string' || !L.LEARNED_NAME_RE.test(name)) return { ok: false, reason: 'invalid' };
  if (act === 'take') return take(space, name);
  if (act === 'no') {
    const st = routineRead(space);
    if (!st || !st.on || !L.routineOpen(st.items[name], Date.now())) return { ok: false, reason: 'gone' };
    answer(space, name, 'no');
    SCH.closeRoutineConsent(space, name);
    return { ok: true };
  }
  if (act === 'stop') {
    const r = SCH.routineList().find((x) => x.space === space && x.skill === name);
    return r && SCH.removeRoutine(r.id) ? { ok: true } : { ok: false, reason: 'gone' };
  }
  return { ok: false, reason: 'invalid' };
}
ipcMain.handle('learned:routine', (e, act, space, name) => {
  if (!SYS.fromMain(e) || TEST_UI || !PERSIST || !ROOT || typeof space !== 'string' || space !== (curSpace() || 'me')) return { ok: false, reason: 'invalid' };
  try { return routineAct(act, space, name); } catch { return { ok: false, reason: 'fail' }; }
});

// 화면 확인용 지어낸 목록(MARU_APP_UI=setlearned). 디스크를 읽지 않는다
function fakeList() {
  const at = Math.floor(Date.now() / 1000);
  const it = (name, label, description, status, uses, day, made, more = {}) => ({ name, label, description, body: '1. 이번 주 일지와 끝낸 할 일을 모은다\n2. 한 일, 다음 할 일, 막힌 것 순서로 적는다\n3. 초안만 만들고 보내지 않는다\n\n## 완료 확인\n- 빠진 날이 없다', status, uses, last_used: day ? new Date((at - day * 86400) * 1000).toISOString().slice(0, 10) : null, pinned: false, made: at - made * 86400, n: 3, edited: false, ...more });
  return { skills: [it('weekly-draft', '주간 보고 초안 쓰기', '이번 주에 한 일을 모아 초안을 만들어요', 'trial', 1, 1, 2, { n: 4 }),
    it('link-gather', '자료 링크 모으기', '주제를 말하면 읽을 자료를 모아요', 'trial', 0, 0, 3),
    it('meeting-notes', '회의록 정리', '메모를 결정과 할 일로 나눠요', 'verified', 7, 2, 20, { pinned: true }),
    it('expense-sheet', '지출 내역 정리', '영수증을 항목별 표로 묶어요', 'verified', 5, 4, 45),
    it('downloads-look', '내려받기 폴더 살펴보기', '오래된 파일을 종류별로 묶어 알려 줘요', 'resting', 2, 37, 60)],
  others: [{ name: 'slide-outline', description: '발표 자료 뼈대' }, { name: 'reading-notes', description: '독서 메모' }] };
}
// 스위치 켜짐 + 질문이 뜬 줄 + 맡긴 줄(캡처용)
const fakeRoutine = () => ({ on: true, ask: { 'meeting-notes': 2 }, given: { 'expense-sheet': { id: 'routine-fake', days: [5], times: ['09:00'], hold: null } } });

let busy = false;
ipcMain.handle('learned:list', async (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const space = curSpace() || 'me';
  const data = TEST_UI === 'setlearned' ? fakeList() : TEST_UI ? null : await learnedList(space);
  let routine = { on: false, ask: {}, given: {} };
  try { if (TEST_UI === 'setlearned') routine = fakeRoutine(); else if (!TEST_UI) routine = routineView(space); } catch { /* 꺼진 것으로 보인다 */ }
  return data ? { ok: true, space, ...data, routine } : { ok: false, space, reason: 'fail', routine };
});
ipcMain.handle('learned:act', async (e, act, space, name) => {
  if (!SYS.fromMain(e) || TEST_UI || !L.learnedActCheck(act, space, name, curSpace() || 'me')) return { ok: false, reason: 'invalid' };
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    const data = await learnedList(space);
    if (!data || !data.skills.some((x) => x.name === name)) return { ok: false, reason: 'gone' };
    const r = await learnedRun(space, act, name);
    if (r.code !== 0) return { ok: false, reason: L.learnedReason(r.code) };
    ST.refresh().catch(() => { /* 스킬 목록은 다음 갱신에서 */ });
    return { ok: true };
  } finally { busy = false; }
});
// 「말로 고치기」: 고정 문장을 마루 입력줄에 채운다(Enter 는 사용자). 고친 판은 제안함에 쓰이고 승인함의 「설치」를 거친다(user-menu R17)
// @MX:ANCHOR [learned-revise] 익힌 절차 「말로 고치기」
// @MX:SPEC docs/specs/skill-learn.md
// @MX:WARN 앱은 스킬 파일도 제안 파일도 쓰지 않는다. 문장이 ~/.claude/skills 에 쓰지 말라고 시킨다
// @MX:REASON 고친 판의 설치는 사용자 승인 뒤에만 한다는 약속(memory-loop R7)이 깨진다
ipcMain.handle('learned:revise', async (e, id, name, ask) => {
  const w = !TEST_UI && SYS.fromMain(e) ? SYS.wsFrom(e, id) : null;
  const space = curSpace() || 'me';
  const text = L.cleanReviseAsk(ask);
  if (!w || !text || typeof name !== 'string' || !L.LEARNED_NAME_RE.test(name)) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  let maru; try { maru = require('fs').realpathSync(w.cwd) === require('fs').realpathSync(ROOT); } catch { maru = false; }
  if (!maru) return { ok: false, reason: 'not-maru' };
  if (!w.term) return { ok: false, reason: 'no-term' };
  if (!w.bracketed && w.readOn !== true) return { ok: false, reason: 'not-ready' };
  const data = await learnedList(space);
  if (!data || !data.skills.some((x) => x.name === name && !x.edited && x.status !== 'reverted' && x.status !== 'archived')) return { ok: false, reason: 'gone' };
  if (ST.wsOf(id) !== w || w.id !== S.activeId || (curSpace() || 'me') !== space) return { ok: false, reason: 'inactive' };
  const to = path.join(ST.dataRootOf(space), 'skill-proposals', name, 'SKILL.md');
  const r = OPEN.deliverPrompt(w, WS.tr('learned.revise.send', { slug: name, from: installedFile(space, name), to, ask: text }));
  return r.ok ? { ok: true, held: r.held === true } : r;
});
