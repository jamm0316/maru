'use strict';
// @MX:NOTE 렌더러 시작 화면 강아지 무대(renderer-core.js 다음, renderer-read.js 앞에 실린다). 고르기·계획은 lib/workspace-data.js startDogPick·startDogPlan, 그림은 dogsprites.js paintStage
// @MX:SPEC docs/specs/reading-view.md
// ---- 시작 화면 강아지 무대(reading-view R51a): lib startDogPick·startDogPlan 이 정한 칸을 SDOG_TICK_MS(100ms) 마다 그리기만 한다 ----
// 동작 줄이기면 타이머 없이 wag0 한 장. 입력창에 글이 있거나 마지막 입력 뒤 5초 안이면 sit0 으로 멈춘다(소품은 남긴다).
// 창이 숨으면 멈추고, 다시 보이면 쉼부터. 시작 화면이 닫히면 타이머를 끄고 소품을 지운다. 60초 동안 입력이 없으면 잔다
const sdog = { t: 0, plan: [], i: 0, cur: null, kind: '', prev: null, poopX: null, poopUntil: 0, lastPoopAt: null, lastInput: 0, lastKey: 0, on: false };
const sdogMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const sdogCtx = () => $('read-start-dog').getContext('2d');
function sdogDraw(f) { try { window.MaruDogSprites.paintStage(sdogCtx(), 'golden', f, sdog.poopX, dogColorOf); } catch (x) { /* 그림만 건너뛴다 */ } }
function sdogNext(now) {
  const st = sdog.cur ? { x: sdog.cur.x, flip: sdog.cur.flip } : { x: Math.round((Lib.SDOG_W - Lib.SDOG_DOG_W) / 2), flip: false };
  let kind = 'rest'; // sdog.kind 는 방금 끝난 계획. 쉼 다음에만 행동을 고르고, 행동·멈춤 다음에는 늘 쉼
  if (now - sdog.lastInput >= Lib.SDOG_SLEEP_AFTER_MS) kind = 'sleep';
  else if (sdog.kind === 'rest') { kind = Lib.startDogPick(sdog.prev, sdog.lastPoopAt, now, Math.random); sdog.prev = kind; }
  sdog.kind = kind; sdog.plan = Lib.startDogPlan(kind, st, Math.random); sdog.i = 0;
}
function sdogTick() {
  sdog.t = 0;
  if (!sdog.on) return;
  if (document.hidden) { sdog.kind = ''; sdog.plan = []; return; } // 다시 보이면 visibilitychange 가 쉼부터 잇는다
  const now = Date.now();
  if (sdog.poopX !== null && now >= sdog.poopUntil) sdog.poopX = null;
  const typing = readTa.value !== '' || now - sdog.lastKey < Lib.SDOG_TYPE_HOLD_MS;
  if (typing) {
    sdog.lastInput = now;
    const f = Object.assign({}, sdog.cur || { x: Math.round((Lib.SDOG_W - Lib.SDOG_DOG_W) / 2), flip: false, props: [] }, { pose: 'sit0', dy: 0 });
    sdog.kind = ''; sdog.plan = []; sdogDraw(f);
  } else {
    if (sdog.i >= sdog.plan.length) { try { sdogNext(now); } catch (x) { sdog.kind = ''; sdog.plan = []; } } // 계획이 실패해도 타이머는 이어 돈다
    const f = sdog.plan[sdog.i++];
    if (f) {
      if (Number.isFinite(f.drop)) { sdog.poopX = f.drop; sdog.poopUntil = now + Lib.SDOG_POOP_KEEP_MS; sdog.lastPoopAt = now; }
      sdog.cur = f; sdogDraw(f);
    }
  }
  sdog.t = setTimeout(sdogTick, Lib.SDOG_TICK_MS);
}
function sdogStart() {
  sdog.on = true; sdog.lastInput = Date.now(); sdog.kind = ''; sdog.plan = []; sdog.cur = null; sdog.poopX = null;
  if (sdogMq && sdogMq.matches) { sdogDraw({ x: Math.round((Lib.SDOG_W - Lib.SDOG_DOG_W) / 2), flip: false, pose: 'wag0', props: [] }); return; }
  if (!sdog.t) sdogTick();
}
function sdogStop() {
  sdog.on = false; if (sdog.t) { clearTimeout(sdog.t); sdog.t = 0; }
  sdog.plan = []; sdog.cur = null; sdog.poopX = null;
  try { const c = sdogCtx(); c.clearRect(0, 0, c.canvas.width, c.canvas.height); } catch (x) { /* 무시 */ }
}
readTa.addEventListener('input', () => { sdog.lastKey = Date.now(); sdog.lastInput = sdog.lastKey; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && sdog.on && !sdog.t && !(sdogMq && sdogMq.matches)) { sdog.kind = ''; sdog.plan = []; sdogTick(); } });
if (sdogMq && sdogMq.addEventListener) sdogMq.addEventListener('change', () => { if (sdog.on) { sdogStop(); sdogStart(); } });
