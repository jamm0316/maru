'use strict';
// @MX:NOTE ⌘F 화면 글 찾기의 맞추기 계산. 순수 함수. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/find.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

const FIND_Q_MAX = 200; // 찾을 글 최대 길이(입력창 maxlength 와 같다)
const FIND_MAX = 1000; // 한 번에 칠하는 맞은 곳 최대 개수(넘으면 「1000+」)
const FIND_DEBOUNCE_MS = 120; // 글이 바뀐 뒤 다시 찾기까지 기다리는 시간

// 대소문자를 가리지 않는 비교용 글. 소문자로 바꿔 길이가 달라지는 글자(드문 경우)가 있으면 원래 글을 그대로 쓴다(위치가 어긋나지 않게)
function findFold(s) {
  const lo = String(s).toLowerCase();
  return lo.length === s.length ? lo : s;
}

// @MX:ANCHOR [find-match] 글 조각들에서 찾을 글이 나오는 자리를 구한다
// @MX:SPEC docs/specs/find.md
// segs: [{ text, brk }] 화면 순서의 글 조각. brk 가 참이면 앞 조각과 다른 덩어리(문단·말풍선)라 둘을 잇지 않는다.
// 한 덩어리 안에서는 조각을 이어 찾는다(굵은 글씨처럼 요소가 나뉜 글도 맞는다).
// 돌려주는 것: { hits: [{ a: [조각 번호, 자리], b: [조각 번호, 끝 자리] }], more: 최대 개수를 넘었는지 }
function findInSegments(segs, q, max) {
  const lim = Number.isInteger(max) && max > 0 ? max : FIND_MAX;
  const out = { hits: [], more: false };
  if (!Array.isArray(segs) || typeof q !== 'string' || q === '' || q.length > FIND_Q_MAX || /[\r\n]/.test(q)) return out;
  const fq = findFold(q);
  let i = 0;
  while (i < segs.length) {
    // 한 덩어리를 모은다
    let j = i; const starts = []; let buf = '';
    do {
      const t = segs[j] && typeof segs[j].text === 'string' ? segs[j].text : '';
      starts.push(buf.length); buf += t; j++;
    } while (j < segs.length && !(segs[j] && segs[j].brk));
    const hay = findFold(buf); const needle = hay === buf ? q : fq; // 덩어리 글이 접기에 실패하면 찾을 글도 그대로
    let from = 0;
    while (from <= hay.length - needle.length) {
      const at = hay.indexOf(needle, from);
      if (at < 0) break;
      if (out.hits.length >= lim) { out.more = true; return out; }
      out.hits.push({ a: findLocate(starts, i, at, false), b: findLocate(starts, i, at + needle.length, true) });
      from = at + needle.length; // 겹치는 자리는 세지 않는다(브라우저 찾기와 같다)
    }
    i = j;
  }
  return out;
}
// 덩어리 안의 위치 pos 를 [조각 번호, 조각 안 자리] 로 바꾼다. end 가 참이면 조각 경계에서 앞 조각의 끝을 고른다
function findLocate(starts, base, pos, end) {
  let k = starts.length - 1;
  while (k > 0 && (end ? starts[k] >= pos : starts[k] > pos)) k--;
  return [base + k, pos - starts[k]];
}

// 지금 고른 번호에서 dir(1/-1)만큼 옮긴다. 끝에서 처음으로 돈다. n 이 0 이면 -1
function findStep(cur, n, dir) {
  if (!Number.isInteger(n) || n <= 0) return -1;
  if (!Number.isInteger(cur) || cur < 0 || cur >= n) return dir < 0 ? n - 1 : 0;
  return ((cur + (dir < 0 ? -1 : 1)) % n + n) % n;
}

// 개수 표시: 「3/12」, 맞은 곳이 없으면 null(문구는 렌더러가 고른다), 넘치면 「3/1000+」
function findCountLabel(cur, n, more) {
  if (!Number.isInteger(n) || n <= 0) return null;
  return (cur >= 0 ? cur + 1 : 0) + '/' + n + (more ? '+' : '');
}

const api = { FIND_Q_MAX, FIND_MAX, FIND_DEBOUNCE_MS, findFold, findInSegments, findStep, findCountLabel };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
