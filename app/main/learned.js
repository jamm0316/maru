'use strict';
// @MX:NOTE 메인 프로세스 조각: 설정 「익힌 일」. scripts/skill-learn.py 를 뒤에서 부른다(터미널 없음). 인자는 여기서 다시 확인한다.
// @MX:SPEC docs/specs/skill-learn.md
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, { learnedRun, learnedList, learnedBefore, learnedAdopt });
const ST = require('./state');
const { S, ROOT, TEST_UI } = ST;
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
// 화면 확인용 지어낸 목록(MARU_APP_UI=setlearned). 디스크를 읽지 않는다
function fakeList() {
  const at = Math.floor(Date.now() / 1000);
  const it = (name, label, description, status, uses, day, made, more = {}) => ({ name, label, description, body: '1. 이번 주 일지와 끝낸 할 일을 모은다\n2. 한 일, 다음 할 일, 막힌 것 순서로 적는다\n3. 초안만 만들고 보내지 않는다\n\n## 완료 확인\n- 빠진 날이 없다', status, uses, last_used: day ? new Date((at - day * 86400) * 1000).toISOString().slice(0, 10) : null, pinned: false, made: at - made * 86400, n: 3, edited: false, ...more });
  return { skills: [it('weekly-draft', '주간 보고 초안 쓰기', '이번 주에 한 일을 모아 초안을 만들어요', 'trial', 1, 1, 2, { n: 4 }),
    it('link-gather', '자료 링크 모으기', '주제를 말하면 읽을 자료를 모아요', 'trial', 0, 0, 3),
    it('meeting-notes', '회의록 정리', '메모를 결정과 할 일로 나눠요', 'verified', 7, 2, 20, { pinned: true }),
    it('downloads-look', '내려받기 폴더 살펴보기', '오래된 파일을 종류별로 묶어 알려 줘요', 'resting', 2, 37, 60)],
  others: [{ name: 'slide-outline', description: '발표 자료 뼈대' }, { name: 'reading-notes', description: '독서 메모' }] };
}

let busy = false;
ipcMain.handle('learned:list', async (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const space = curSpace() || 'me';
  const data = TEST_UI === 'setlearned' ? fakeList() : TEST_UI ? null : await learnedList(space);
  return data ? { ok: true, space, ...data } : { ok: false, space, reason: 'fail' };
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
