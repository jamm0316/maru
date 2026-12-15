'use strict';
// @MX:NOTE 메인 프로세스 조각: 결정 후보(회고가 쌓은 대기열)를 알림과 승인함에 올리고 「결정으로 적기」·「버리기」를 처리한다. 읽기 화면의 「도움 안 됨」 표시도 받는다.
// @MX:SPEC docs/specs/memory-loop.md
// 후보는 대화에 넣지 않는다(memory-loop R24). 처리는 scripts/candidates.py 가 하고(설계 문서 쓰기는 maru decide 와 같은 경로), 여기서는 고정 argv 로 부르기만 한다.
const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
Object.assign(module.exports, { approvals, refresh });
const ST = require('./state');
const { ROOT, TEST_UI } = ST;
const SYS = require('./system');

const FAKE = TEST_UI === 'inbox' || TEST_UI === 'layout' || TEST_UI === 'start';
const ID_RE = /^[0-9a-f]{12}$/;
let list = []; // [{ kind:'decision', slug:id, name:문장, description:키 목록 }]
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
  if (!Array.isArray(arr)) return;
  list = arr.filter((x) => x && typeof x.id === 'string' && ID_RE.test(x.id) && typeof x.text === 'string' && Array.isArray(x.keys)).slice(0, 20)
    .map((x) => ({ kind: 'decision', slug: x.id, name: clean(x.text, 200), description: clean(x.keys.filter((k) => typeof k === 'string').join(', '), 200) }));
}
function approvals() { return list.slice(); }

// act: 'accept'(결정으로 적기) | 'reject'(버리기). id 는 main 이 가진 목록에 있어야 한다.
ipcMain.handle('inbox:candidate', async (e, act, id) => {
  if (!SYS.fromMain(e) || FAKE || !ROOT) return { ok: false, reason: 'invalid' };
  if ((act !== 'accept' && act !== 'reject') || typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'invalid' };
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    // 화면의 줄이 낡았으면(이미 처리했거나 회고가 바꿈) 묻거나 알리지 않고 목록만 새로 받는다. 화면에서는 그 줄이 사라진다
    if (!list.some((x) => x.slug === id)) { await refresh(); return { ok: true, gone: true }; }
    const r = await runPy([act, id]);
    await refresh();
    if (r && r.code === 0) return { ok: true };
    if (r && r.code === 3) return { ok: true, gone: true };
    return { ok: false, reason: 'cand-fail', detail: r ? clean(String(r.stderr || '').split('\n').filter(Boolean).pop() || '', 200) : '' }; // 표준오류의 마지막 한 줄(Traceback 머리 대신)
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
