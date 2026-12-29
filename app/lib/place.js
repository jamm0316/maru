'use strict';
// @MX:NOTE 가게 카드(surface-block R17~R19): 화면 블록의 place·booked 줄이 쓰는 주소 확인, 날짜 풀기, 문구, 그림(순수). 폰 화면도 이 파일을 싣는다
// @MX:SPEC docs/specs/surface-block.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

const PLACE_NAME_MAX = 60; const PLACE_ADDR_MAX = 100; const PLACE_TEL_MAX = 30; const PLACE_MAX = 5; // place 와 booked 를 합친 개수
const PLACE_BOOK_RE = /^https:\/\/(m\.)?booking\.naver\.com\/booking\/(\d{1,4})\/bizes\/(\d{1,12})(?:\/items\/(\d{1,12}))?\/?(?:[?#][^\s]*)?$/;
const PLACE_SHOP_RE = /^https:\/\/map\.naver\.com\/p\/entry\/place\/(\d{1,14})\/?(?:[?#][^\s]*)?$/;
const PLACE_FIND = 'https://map.naver.com/p/search/';
const PLACE_BAD_RE = /[\p{Cc}\p{Cf}\p{Cs}]/u;
// @MX:ANCHOR [place-link] 가게 카드 단추로 열 주소 확인(파서와 main 이 같이 쓴다)
// @MX:SPEC docs/specs/surface-block.md
// 네이버 예약 화면·가게 화면·지도 검색만 받고, 맞는 조각으로 주소를 다시 만든다(쿼리·조각은 버린다) -> { url, kind: book|shop|find } | null
function placeLink(u) {
  if (typeof u !== 'string' || !u || u.length > 600) return null;
  let m = PLACE_BOOK_RE.exec(u);
  if (m) return { url: 'https://' + (m[1] || '') + 'booking.naver.com/booking/' + m[2] + '/bizes/' + m[3] + (m[4] ? '/items/' + m[4] : ''), kind: 'book' };
  m = PLACE_SHOP_RE.exec(u);
  if (m) return { url: 'https://map.naver.com/p/entry/place/' + m[1], kind: 'shop' };
  if (!u.startsWith(PLACE_FIND)) return null;
  const seg = u.slice(PLACE_FIND.length); if (!/^[^/?#\s]+$/.test(seg)) return null;
  let q; try { q = decodeURIComponent(seg); } catch { return null; }
  return placeFind(q);
}
// 가게 이름 -> 네이버 지도 검색 주소
function placeFind(name) {
  const q = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (!q || q === '.' || q === '..' || q.length > PLACE_NAME_MAX || PLACE_BAD_RE.test(q)) return null;
  return { url: PLACE_FIND + encodeURIComponent(q), kind: 'find' };
}
// 카드의 링크: 칸이 비었거나 지도 검색 주소면 카드에 보이는 이름으로 검색 주소를 만든다(보이는 것과 다른 말을 검색하지 않는다)
function placeCardLink(name, u) {
  const s = typeof u === 'string' ? u.trim().replace(/^<([^<>]*)>$/, '$1') : ''; // 모델이 주소를 꺾쇠로 감싸기도 한다
  if (!s || s.startsWith(PLACE_FIND)) return placeFind(name);
  return placeLink(s);
}
// 「2026-12-31 15:00」 -> { date, time } | null. 달력에 없는 날은 받지 않는다
function placeWhen(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(typeof s === 'string' ? s.trim() : ''); if (!m) return null;
  const y = +m[1]; const mo = +m[2]; const d = +m[3]; const x = new Date(Date.UTC(y, mo - 1, d));
  if (y < 2000 || x.getUTCFullYear() !== y || x.getUTCMonth() !== mo - 1 || x.getUTCDate() !== d || +m[4] > 23 || +m[5] > 59) return null;
  return { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4].padStart(2, '0') + ':' + m[5] };
}
const PLACE_DAY = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };
const PLACE_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 날짜 칸과 시각 줄의 글 -> { mon, day, line } | null
function placeWhenText(p, lang) {
  const w = placeWhen(p && p.date + ' ' + p.time); if (!w) return null;
  const [y, mo, d] = w.date.split('-').map(Number); const [h, mi] = w.time.split(':').map(Number);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); const h12 = h % 12 || 12; const mm = String(mi).padStart(2, '0');
  if (lang === 'en') return { mon: PLACE_MON[mo - 1], day: String(d), line: PLACE_DAY.en[wd] + ', ' + h12 + ':' + mm + (h < 12 ? ' AM' : ' PM') };
  return { mon: mo + '월', day: String(d), line: PLACE_DAY.ko[wd] + '요일 ' + (h < 12 ? '오전 ' : '오후 ') + h12 + '시' + (mi ? ' ' + mi + '분' : '') };
}
const PLACE_CAT = { hair: 'hair', '미용실': 'hair', food: 'food', '식당': 'food', cafe: 'cafe', '카페': 'cafe', clinic: 'clinic', '병원': 'clinic', stay: 'stay', '숙소': 'stay' };
function placeCat(s) { const k = typeof s === 'string' ? s.trim().toLowerCase() : ''; return Object.prototype.hasOwnProperty.call(PLACE_CAT, k) ? PLACE_CAT[k] : 'shop'; }
const PLACE_ICON = { // 24x24 선 그림
  hair: 'M6 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z M6 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z M20 4L8.1 15.9 M14.5 14.5L20 20 M8.1 8.1L12 12',
  food: 'M7 3v18 M4 3v5a3 3 0 0 0 6 0V3 M17 21v-7 M17 14c-2 0-3-2-3-5.5S15.5 3 17 3Z',
  cafe: 'M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z M16 10h1.5a2.5 2.5 0 0 1 0 5H16 M8.5 3v2.5 M12.5 3v2.5',
  clinic: 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5Z',
  stay: 'M3 19V6 M3 16h18v3 M21 16v-2a4 4 0 0 0-4-4h-6v6 M7 10.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3Z',
  shop: 'M4 10v10h16V10 M3 10l2-6h14l2 6Z M10 20v-5h4v5',
  out: 'M8 5h11v11 M19 5L5 19', done: 'M5 12.5l4.5 4.5L19 7',
};
const PLACE_TEXT = {
  ko: { book: '네이버 예약 열기', shop: '네이버 가게 보기', find: '네이버 지도에서 찾기', findHint: '지도에서 가게를 한 번 더 눌러 주세요', bad: '확인된 예약 주소가 아니어서 단추를 넣지 않았어요', out: '브라우저에서 열림', cal: '캘린더에 넣음', fail: '열지 못했어요. 다시 눌러 주세요' },
  en: { book: 'Open Naver booking', shop: 'View on Naver', find: 'Find on Naver Map', findHint: 'Tap the shop once more on the map', bad: 'No button: this is not a booking address Maru can open', out: 'opens in the browser', cal: 'Added to calendar', fail: 'Could not open it. Try again' },
};
function placeText(lang, k) { const t = PLACE_TEXT[lang === 'en' ? 'en' : 'ko']; return Object.prototype.hasOwnProperty.call(t, k) ? t[k] : ''; }
// 블록이 가게 카드만 담고 있는가(제목·부제·다른 부품 없음). 그러면 출처 표지와 끝 선을 그리지 않는다
function placeOnly(b) { return !!b && !b.title && !b.sub && !(Array.isArray(b.next) && b.next.length) && Array.isArray(b.parts) && b.parts.length > 0 && b.parts.every((p) => p && (p.t === 'place' || p.t === 'booked')); }

const api = {
  PLACE_NAME_MAX, PLACE_ADDR_MAX, PLACE_TEL_MAX, PLACE_MAX, PLACE_ICON, placeLink, placeFind, placeCardLink, placeWhen, placeWhenText, placeCat, placeText, placeOnly,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
