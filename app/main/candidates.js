'use strict';
// @MX:NOTE 메인 프로세스 조각: 중요한 결정 후보는 승인함에(「결정으로 적기」·「버리기」), 마루가 적은 결정은 알림에(「되돌리기」) 올린다. 읽기 화면의 「도움 안 됨」 표시도 받는다.
// @MX:SPEC docs/specs/memory-loop.md
// 후보는 대화에 넣지 않는다(memory-loop R24). 처리는 scripts/candidates.py 가 하고(설계 문서 쓰기는 maru decide 와 같은 경로), 여기서는 고정 argv 로 부르기만 한다.
const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
Object.assign(module.exports, { approvals, notifs, refresh });
const ST = require('./state');
const { ROOT, TEST_UI } = ST;
const SYS = require('./system');

const FAKE = TEST_UI === 'inbox' || TEST_UI === 'layout' || TEST_UI === 'start';
const ID_RE = /^[0-9a-f]{12}$/;
let list = []; // [{ kind:'decision', slug:id, name:문장, description:쉬운 말 맥락, keys:키 목록 }]
let autos = []; // 마루가 적은 결정 [{ at, code:'decision.auto', id, text, ctx, keys, undone }] — 알림에 되돌리기와 함께
let busy = false;

function runPy(args) {
  const script = ROOT ? path.join(ROOT, 'scripts', 'candidates.py') : null;
  const py = script && SYS.isFileSafe(script) ? ST.pythonBin() : null;
  if (!py) return Promise.resolve(null);
  return SYS.exec(py, ['-I', script, ...args], { timeout: args[0] === 'list' ? 15000 : 30000, maxBuffer: 256 * 1024, env: { ...SYS.childEnv(), MARU_DATA: path.join(ROOT, 'data'), MARU_LANG: require('./workspaces').curLang() === 'en' ? 'en' : 'ko' } });
}
const clean = (s, n) => String(s).replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
async function refresh() {
  if (FAKE || !ROOT) return;
  const r = await runPy(['list']);
  if (!r || r.code !== 0) return; // 실패하면 앞 목록을 그대로 둔다
  let arr = null; try { arr = JSON.parse(r.stdout); } catch { return; }
  if (!arr || typeof arr !== 'object' || !Array.isArray(arr.ask) || !Array.isArray(arr.auto)) return;
  const ok = (x) => x && typeof x.id === 'string' && ID_RE.test(x.id) && typeof x.text === 'string' && Array.isArray(x.keys);
  const keysOf = (x) => clean(x.keys.filter((k) => typeof k === 'string').join(', '), 200);
  list = arr.ask.filter(ok).slice(0, 20)
    .map((x) => ({ kind: 'decision', slug: x.id, name: clean(x.text, 200), description: clean(typeof x.ctx === 'string' ? x.ctx : '', 200), keys: keysOf(x) }));
  autos = arr.auto.filter((x) => ok(x) && typeof x.at === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(x.at)).slice(-20)
    .map((x) => ({ at: x.at, code: 'decision.auto', id: x.id, text: clean(x.text, 200), ctx: clean(typeof x.ctx === 'string' ? x.ctx : '', 200), keys: keysOf(x), undone: x.undone === true }));
}
function approvals() { return list.slice(); }
function notifs() { return autos.slice(); }

// act: 'accept'(결정으로 적기) | 'reject'(버리기) | 'undo'(마루가 적은 결정 되돌리기). id 는 main 이 가진 목록(undo 는 알림 목록)에 있어야 한다.
ipcMain.handle('inbox:candidate', async (e, act, id) => {
  if (!SYS.fromMain(e) || FAKE || !ROOT) return { ok: false, reason: 'invalid' };
  if (!['accept', 'reject', 'undo'].includes(act) || typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'invalid' };
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    // 화면의 줄이 낡았으면(이미 처리했거나 회고가 바꿈) 묻거나 알리지 않고 목록만 새로 받는다. 화면에서는 그 줄이 사라진다
    if (act === 'undo' ? !autos.some((x) => x.id === id && !x.undone) : !list.some((x) => x.slug === id)) { await refresh(); return { ok: true, gone: true }; }
    const r = await runPy([act, id]);
    await refresh();
    if (r && r.code === 0) return { ok: true };
    if (r && r.code === 3) return { ok: true, gone: true };
    // 5 = 다시 눌러도 같은 거부(완료·목록에 없는 프로젝트 등): 「잠시 뒤 다시」라고 하지 않고 까닭만 보인다. 그 밖(4 잠금·1 오류)은 다시 눌러 볼 수 있다
    return { ok: false, reason: r && r.code === 5 ? 'cand-reject' : 'cand-fail', detail: r ? clean(String(r.stderr || '').split('\n').filter(Boolean).pop() || '', 200) : '' }; // 표준오류의 마지막 한 줄(Traceback 머리 대신)
  } finally { busy = false; }
});

// 읽기 화면의 검색 항목 「도움 안 됨」: 내용 열쇠(12자)만 받아 data/state/recall-feedback.jsonl 에 한 줄 덧붙인다. 검색기가 그 줄의 점수를 낮춘다(memory-loop R27).
ipcMain.handle('read:relay-unhelpful', (e, key) => {
  if (!SYS.fromMain(e) || !ROOT || typeof key !== 'string' || !ID_RE.test(key)) return { ok: false };
  if (FAKE || TEST_UI) return { ok: true };
  const f = path.join(ROOT, 'data', 'state', 'recall-feedback.jsonl');
  try {
    try { const st = fs.lstatSync(f); if (!st.isFile() || st.size > 1 << 20) return { ok: false }; } catch { /* 없으면 만든다 */ }
    const C = fs.constants;
    const fd = fs.openSync(f, C.O_WRONLY | C.O_APPEND | C.O_CREAT | C.O_NOFOLLOW, 0o600);
    try { fs.writeSync(fd, JSON.stringify({ t: Math.floor(Date.now() / 1000), k: key, v: 'no' }) + '\n'); } finally { fs.closeSync(fd); }
    return { ok: true };
  } catch { return { ok: false }; }
});
