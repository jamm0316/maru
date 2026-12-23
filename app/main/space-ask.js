'use strict';
// @MX:NOTE 메인 프로세스 조각: 소속 질문. 개인 칸의 알림과 승인함에 「<태그> 일은 어디 소속인가요?」를 올리고, 답을 받아 `maru space adopt` 를 숨긴 자식 프로세스로 돌린다.
// @MX:SPEC docs/specs/spaces.md
// 파일(<개인 data>/state/space-ask.txt)은 셸이 덧붙이는 믿지 않는 데이터다. 렌더러는 태그와 회사 slug 만 보내고, 여기서 지금 파일·회사 목록과 대조한다.
const { ipcMain } = require('electron');
const path = require('path');
const L = require('../lib');
Object.assign(module.exports, { approvals });
const ST = require('./state');
const { ROOT, TEST_UI } = ST;
const SYS = require('./system');
const WS = require('./workspaces');

let busy = false;
const askFile = () => path.join(ROOT, 'data', 'state', 'space-ask.txt');
const answeredFile = () => path.join(ROOT, 'data', 'state', 'space-answered.txt');
function approvals() {
  if (TEST_UI || !ROOT) return [];
  const sp = require('./spaces');
  if (sp.curSpace() !== 'me') return []; // 회사 칸 화면은 개인 data 를 읽지 않는다
  const s = sp.readSpaces();
  if (!s || !s.companies.some((c) => c.state === 'active')) return [];
  return L.askApprovals(L.readAskRows(askFile()), s.companies);
}

// slug: 회사 slug, '' (개인), L.ASK_FORGET(지우기: 확인 창 뒤 `maru space forget`). 어느 쪽이든 끝나면 그 태그 줄을 뺀다
ipcMain.handle('inbox:space-ask', async (e, tag, slug) => {
  if (!SYS.fromMain(e) || TEST_UI || !ROOT) return { ok: false, reason: 'invalid' };
  if (typeof tag !== 'string' || (slug !== '' && typeof slug !== 'string')) return { ok: false, reason: 'invalid' };
  const sp = require('./spaces');
  if (sp.curSpace() !== 'me') return { ok: false, reason: 'invalid' };
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    const s = sp.readSpaces();
    const v = L.checkAskAnswer(L.readAskRows(askFile()), s ? s.companies : [], tag, slug);
    if (!v.ok) return v.reason === 'gone' ? { ok: true, gone: true } : { ok: false, reason: 'invalid' };
    if (slug === '') { if (!L.noteAskKept(answeredFile(), tag, Date.now())) return { ok: false, reason: 'save' }; L.removeAskTag(askFile(), tag); return { ok: true, kept: true }; }
    const bin = path.join(ROOT, 'bin', 'maru');
    if (!SYS.isFileSafe(bin)) return { ok: false, reason: 'space-fail', detail: '' };
    const forget = slug === L.ASK_FORGET;
    if (forget && !(await require('./inbox-setup').confirmBox(WS.tr('dlg.spaceForget.title', { tag }), WS.tr('dlg.spaceForget.detail'), WS.tr('inbox.space.forget')))) return { ok: false, reason: 'cancel' };
    // 잠금 대기(개인·회사 각 3회×5초)가 시간 한도 안에 끝나게 한다(한도에 걸려 bash 만 죽고 python 이 잠금 밖에서 쓰는 일을 막는다)
    const r = await SYS.exec(bin, forget ? ['space', 'forget', tag] : ['space', 'adopt', slug, tag], { timeout: 180000, closeStdin: true, env: { ...SYS.childEnv(false), MARU_SPACE_MOVE_TRIES: '3' } });
    const d = L.adoptVerdict(r.stdout, r.stderr);
    if (d.ok) L.removeAskTag(askFile(), tag); // 실패하면 질문을 남겨 다시 답할 수 있게
    if (!d.ok) return { ok: false, reason: forget ? 'space-forget-fail' : 'space-fail', detail: d.detail };
    return forget ? { ok: true, forgot: true } : { ok: true, moved: true };
  } finally { busy = false; }
});
