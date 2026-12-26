'use strict';
// @MX:NOTE 답 하나를 메신저 말풍선 여러 개로 나누는 규칙(mobile R17)·가운데 강아지의 상태 판정(R16)·「대화」 시트의 차례(R26). 순수 함수라 시험에서 본다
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
// 「대화」 시트의 차례(mobile R26): [{ w, kids }]. 이어지는 대화(lead)가 맨 앞, 끝나지 않은 하위 대화는 맡긴 대화 아래. 답 대기·일하는 중이 먼저이고 묶음은 하위까지 보고 정한다
// 맡긴 대화가 목록에 없거나 이미 끝났으면 하위 대화가 홀로 맨 바깥에 선다(사라지지 않는다)
function chatTree(list, lead) {
  const rank = (w) => (w.state === 'waiting' ? 0 : w.state === 'busy' ? 1 : 2);
  const xs = (Array.isArray(list) ? list : []).filter((w) => w === lead || !w.done);
  const isKid = (w) => w !== lead && w.depth > 0 && xs.some((p) => p.id === w.parentId && p !== w && (p === lead || !(p.depth > 0)));
  const gs = xs.filter((w) => !isKid(w)).map((w) => ({ w, kids: xs.filter((k) => isKid(k) && k.parentId === w.id).sort((a, b) => rank(a) - rank(b)) }));
  const top = (g) => (g.w === lead ? -1 : Math.min(rank(g.w), ...g.kids.map(rank)));
  return gs.sort((a, b) => top(a) - top(b));
}
const api = { bubblesOf, stageOf, chatTree, MAX };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.MaruBubbles = api;
})();
