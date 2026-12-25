'use strict';
// @MX:NOTE 렌더러 시작 화면 보조: 마루 무대와 /clear 뒤 「이전 대화 다시 열기」 줄(renderer-core.js 다음, renderer-read.js 앞에 실린다. 함수는 실행 때 renderer-read.js 의 상태를 읽는다). 마루 그림은 maru3d.js
// @MX:SPEC docs/specs/reading-view.md
// ---- 시작 화면 마루 무대(reading-view R51a): lib startDogPick·startDogPlan·startDogStep 이 정한 자리와 상태를 maru3d.js 가 그린다 ----
// 동작 줄이기면 가운데에 선 한 장(소품 없음). 입력창의 글이 바뀐 뒤 3초 안이면 제자리에서 입력창을 내려다보며 꼬리를 친다. 글이 남아 있어도 3초가 지나면 다시 논다.
// 창이 숨거나 무대가 안 보이면 maru3d.js 가 멈춘다. 60초 동안 입력이 없으면 앉아서 존다
const sdog = { plan: [], i: 0, t: 0, x: 0, dir: 1, kind: '', prev: null, typing: false, lastInput: 0, lastKey: -Infinity, text: '', ref: null };
function sdogNext(now) {
  let kind = 'rest'; // sdog.kind 는 방금 끝난 계획. 쉼 다음에만 행동을 고르고, 행동·멈춤 다음에는 늘 쉼
  if (now - sdog.lastInput >= Lib.SDOG_SLEEP_AFTER_MS) kind = 'sleep';
  else if (sdog.kind === 'rest') { kind = Lib.startDogPick(sdog.prev, Math.random); sdog.prev = kind; }
  const first = sdog.kind === ''; sdog.kind = kind; sdog.plan = Lib.startDogPlan(kind, sdog, Math.random, first); sdog.i = 0; sdog.t = 0;
}
function sdogTick(dt) {
  const now = performance.now(); if (readTa.value !== sdog.text) { sdog.text = readTa.value; sdog.lastKey = now; } // 예시 단추·받아쓰기처럼 input 사건 없이 바뀐 글도 센다
  const typing = now - sdog.lastKey < Lib.SDOG_TYPE_HOLD_MS;
  if (typing) { sdog.lastInput = now; sdog.typing = true; sdog.ref.pose('listen'); return; }
  if (sdog.typing || (sdog.kind === 'sleep' && now - sdog.lastInput < Lib.SDOG_SLEEP_AFTER_MS)) { sdog.typing = false; sdog.kind = 'wake'; sdog.plan = []; sdog.i = 0; } // 하던 일은 잇지 않고 쉼부터
  if (sdog.i >= sdog.plan.length) sdogNext(now);
  const p = sdog.plan[sdog.i]; if (sdog.t === 0 && p.act) sdog.ref.play(p.act);
  const r = Lib.startDogStep(p, sdog.x, sdog.t, dt); sdog.x = r.x; sdog.t = r.t; sdog.dir = p.dir; sdog.ref.pose(p.s, p.dir);
  if (r.done) { sdog.i++; sdog.t = 0; }
}
const SDOG_BASE = 104; // 바닥 줄(무대 높이 110)
function sdogProp(c, q) {
  const col = (n) => dogColorOf('--dog-' + n); c.save(); c.translate(q.x, SDOG_BASE); c.lineWidth = 1.2; c.strokeStyle = dogColorOf('--mute'); c.beginPath();
  if (q.k === 'flower') {
    c.save(); c.strokeStyle = dogColorOf('--pos'); c.lineWidth = 2.4; c.moveTo(0, 0); c.lineTo(0, -25); c.stroke(); c.restore();
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4 - Math.PI / 2; c.beginPath(); c.arc(Math.cos(a) * 5.4, -30 + Math.sin(a) * 5.4, 4.4, 0, Math.PI * 2); c.stroke(); c.fillStyle = col('bg-maltese'); c.fill(); }
    c.beginPath(); c.arc(0, -30, 3.6, 0, Math.PI * 2); c.fillStyle = col('gold'); c.fill();
  } else if (q.k === 'ball') {
    c.translate(0, -8); c.rotate(q.r); c.arc(0, 0, 8, 0, Math.PI * 2); c.fillStyle = col('bg-corgi'); c.fill(); c.stroke();
    c.beginPath(); c.arc(-8, 0, 9, -0.9, 0.9); c.lineWidth = 2; c.strokeStyle = col('white'); c.stroke();
  } else {
    c.ellipse(0, -22, 10, 4.5, 0, 0, Math.PI * 2); c.fillStyle = col('brown'); c.fill();
    c.beginPath(); c.moveTo(-13, -22); c.quadraticCurveTo(-10, -11, 0, -11); c.quadraticCurveTo(10, -11, 13, -22); c.quadraticCurveTo(0, -16, -13, -22); c.fillStyle = col('bg-golden'); c.fill(); c.stroke();
  }
  c.restore();
}
function sdogScene(c, body, still) {
  const k = c.canvas.width / Lib.SDOG_W; c.setTransform(k, 0, 0, k, 0, 0);
  const x = still ? Lib.SDOG_W / 2 : sdog.x; const p = still || sdog.typing ? null : sdog.plan[sdog.i]; const props = p ? p.props.map((q) => Lib.startDogProp(q, sdog.t)) : [];
  for (const q of props) if (q.k !== 'bowl') sdogProp(c, q);
  c.save(); c.globalAlpha = 0.25; c.fillStyle = dogColorOf('--shade'); c.beginPath(); c.ellipse(x, SDOG_BASE, 20, 3.4, 0, 0, Math.PI * 2); c.fill(); c.restore();
  body(x - 46, SDOG_BASE - 88, 92);
  for (const q of props) if (q.k === 'bowl') sdogProp(c, q); // 그릇은 손에 든 것처럼 앞에
}
const activeBreed = () => { const w = spVisible(spAllWs()).find((x) => x.id === activeId); return w ? Lib.dogBreed(w) : 'golden'; }; // 지금 칸에서 고른 작업 공간의 친구. 없으면 마루
function sdogStart() {
  if (sdog.ref) sdog.ref.stop();
  Object.assign(sdog, { prev: 'food', plan: [], i: 0, t: 0, x: Lib.SDOG_W / 2, dir: 1, kind: '', typing: false, lastInput: performance.now(), lastKey: -Infinity, text: readTa.value }); // 남아 있던 초안은 입력으로 세지 않는다(작업 공간을 바꿀 때는 readDraftSwap 이 text 를 맞춘다). prev: 인사 다음은 걷는 놀이(꽃·공)부터
  sdog.ref = window.MaruBody.put($('read-start-dog'), { breed: activeBreed(), px: 184, far: true, tick: sdogTick, scene: sdogScene });
}
function sdogStop() { if (sdog.ref) { sdog.ref.stop(); sdog.ref = null; } }
readTa.addEventListener('input', () => { sdog.lastKey = performance.now(); sdog.lastInput = sdog.lastKey; });
// ---- /clear 뒤 「이전 대화 다시 열기」(reading-view R51) ----
async function readPrevOpen() {
  if (readPrevBusy || modalOpen()) return;
  const id = readCurId; if (!id || id !== activeId) return;
  readPrevBusy = true; readPrevErr = ''; readPrevErrId = id; readRender();
  let res = null; try { res = await window.maru.resumePrevious(id); } catch (x) { res = null; }
  readPrevBusy = false;
  if (res && res.ok === true) { readPrevHoldUntil = Date.now() + 3000; readPrevHoldId = id; setTimeout(() => { if (readCurId === id) readRender(); }, 3100); } // 이전 대화가 실릴 때까지 평소 빈 화면 문구로 바뀌지 않게 잠깐 붙든다
  if (!(res && res.ok === true) && !(res && res.reason === 'cancel')) readPrevErr = res && (res.reason === 'no-transcript' || res.reason === 'no-folder') ? 'gone' : 'fail';
  if (readCurId === id) readRender();
}
let readPrevSig = ''; // 시작 화면 안의 「대화를 비웠습니다 · 이전 대화 다시 열기」 줄. 바뀔 때만 다시 만든다(초점이 매초 날아가지 않게)
function readPrevSync() {
  const box = $('read-start-prev'); const hold = Date.now() < readPrevHoldUntil && readCurId === readPrevHoldId; const on = startShown && readLoaded && !readItems.length && (readPrevClear() || hold);
  readPrevShown = readPrevClear() && readLoaded && !readItems.length;
  const err = on && readPrevErr && readPrevErrId === readCurId ? readPrevErr : '';
  const sig = on ? [lang, readCurId, readPrevBusy || hold, err].join('|') : '';
  if (sig === readPrevSig) return;
  const refocus = box.contains(document.activeElement); readPrevSig = sig; box.replaceChildren(); box.hidden = !on; if (!on) return;
  const pb = el('button', 'read-start-prev-b', '↩ ' + T('read.prev.open')); pb.type = 'button'; if (readPrevBusy || hold) pb.setAttribute('aria-disabled', 'true'); pb.addEventListener('click', () => { if (!hold) readPrevOpen(); }); // disabled 대신 aria-disabled: 키보드 초점을 잃지 않는다(readPrevOpen 이 여는 중에는 다시 열지 않는다)
  box.append(el('span', '', T('read.cleared')), pb);
  if (err) { const pe = el('p', 'read-prev-err', T('read.prev.' + err)); pe.setAttribute('role', 'alert'); box.append(pe); }
  if (refocus) pb.focus(); // 다시 만든 단추로 초점을 옮긴다
}
