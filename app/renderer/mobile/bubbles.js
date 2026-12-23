'use strict';
// @MX:NOTE 답 하나를 메신저 말풍선 여러 개로 나누는 규칙(mobile R17)과 가운데 강아지의 상태 판정(R16). 순수 함수라 시험에서 본다
// @MX:SPEC docs/specs/mobile.md
/* global module */
(function () {
const MAX = 12; // 말풍선 수 상한. 넘으면 이웃한 글 말풍선을 합친다
const JOIN = ['ul', 'ol', 'table', 'code', 'quote']; // 바로 앞 문단에 딸린 것으로 보는 블록
// 맥이 나눈 블록 목록 → [{ wide, blocks }]. 문단마다 하나, 제목은 다음 제목 전까지 한 덩어리, 목록·표·코드는 앞 문단에 붙고, 마루 화면 블록은 넓은 말풍선 하나
function bubblesOf(blocks) {
  let out = []; let cur = null; let head = false;
  const open = (b, wide) => { cur = { wide, blocks: [b] }; out.push(cur); };
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== 'object') continue;
    if (b.t === 'hr') { cur = null; head = false; continue; }
    if (b.t === 'surface') { open(b, true); cur = null; head = false; continue; }
    if (b.t === 'h') { if (cur && head && cur.blocks.every((x) => x.t === 'h')) cur.blocks.push(b); else open(b, false); head = true; continue; }
    if (cur && (head || (JOIN.includes(b.t) && !JOIN.includes(cur.blocks[cur.blocks.length - 1].t)))) cur.blocks.push(b); else open(b, false);
  }
  while (out.length > MAX) { // 가장 짧은 이웃 둘부터 합친다. 넓은 말풍선은 합치지 않는다
    let at = -1; let best = Infinity;
    for (let i = 0; i + 1 < out.length; i++) { if (out[i].wide || out[i + 1].wide) continue; const n = out[i].blocks.length + out[i + 1].blocks.length; if (n < best) { best = n; at = i; } }
    if (at < 0) break;
    out = [...out.slice(0, at), { wide: false, blocks: [...out[at].blocks, ...out[at + 1].blocks] }, ...out.slice(at + 2)];
  }
  return out;
}
// 강아지가 지금 보일 상태 하나(위가 우선). 폰이 실제로 아는 신호만 쓴다: 연결, 답 대기, 보고 있는 대화가 일하는 중인지, 도는 진행 항목, 방금 답이 왔는지, 입력 중인지
function stageOf(o) {
  if (!o || typeof o !== 'object') return 'idle';
  if (o.off) return 'off';
  if (o.waiting > 0) return 'need';
  if (o.busy) return o.steps ? 'work' : 'think';
  if (o.done) return 'done';
  return o.typing ? 'listen' : 'idle';
}
const api = { bubblesOf, stageOf, MAX };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.MaruBubbles = api;
})();
