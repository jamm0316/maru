'use strict';
// 가게 카드(surface-block R17~R19): 주소 확인, 파서, 날짜 글, 화면 연결. 가게와 번호는 모두 지어낸 것이다
const { assert, L, t, srcText, fs, path, APP_DIR } = require('./helpers');
const sp = (...a) => L.surfaceParse(a.join('\n'));
const BOOK = 'https://booking.naver.com/booking/13/bizes/100001'; const SHOP = 'https://map.naver.com/p/entry/place/200002';

t('placeLink: 네이버 예약·가게·지도 검색만 받고 쿼리와 조각을 버려 다시 만든다', () => {
  assert.deepStrictEqual(L.placeLink(BOOK + '?area=bmp#x'), { url: BOOK, kind: 'book' });
  assert.deepStrictEqual(L.placeLink('https://m.booking.naver.com/booking/13/bizes/100001/items/5/'), { url: 'https://m.booking.naver.com/booking/13/bizes/100001/items/5', kind: 'book' });
  assert.deepStrictEqual(L.placeLink(SHOP + '?placePath=/stylist'), { url: SHOP, kind: 'shop' });
  assert.deepStrictEqual(L.placeLink('https://map.naver.com/p/search/' + encodeURIComponent('예시 미용실')), { url: 'https://map.naver.com/p/search/' + encodeURIComponent('예시 미용실'), kind: 'find' });
  for (const u of ['', null, 5, 'http://booking.naver.com/booking/13/bizes/1', 'https://booking.naver.com.example.com/booking/13/bizes/1', 'https://a@booking.naver.com/booking/13/bizes/1', 'https://booking.naver.com:444/booking/13/bizes/1', 'https://booking.naver.com/login', 'https://naver.me/abc', 'https://nid.naver.com/x', SHOP + '/../../x', ' ' + BOOK, BOOK + '\n', 'javascript:alert(1)', 'https://map.naver.com/p/search/', 'https://map.naver.com/p/search/%', 'https://map.naver.com/p/search/%2e%2e', 'https://map.naver.com/p/search/a/b', 'https://map.naver.com/p/search/a?x=1', 'https://map.naver.com/p/search/a%0Ab%00', 'https://map.naver.com/p/search/' + 'a'.repeat(61), BOOK + '?' + 'x'.repeat(700)]) assert.strictEqual(L.placeLink(u), null, String(u).slice(0, 60));
});
t('place 줄: 칸을 읽고, 링크가 비었거나 지도 검색이면 보이는 이름으로 검색하며, 다른 주소면 단추가 없다', () => {
  const r = sp('place: 예시 미용실 | 예시구 예시로 1 | 02-000-0000 | hair | ' + BOOK); assert.ok(r.ok);
  assert.deepStrictEqual(r.parts, [{ t: 'place', name: '예시 미용실', addr: '예시구 예시로 1', tel: '02-000-0000', cat: 'hair', url: BOOK, kind: 'book' }]);
  const f = 'https://map.naver.com/p/search/' + encodeURIComponent('예시 식당');
  for (const x of ['place: 예시 식당', 'place: 예시 식당 | | | 식당 | https://map.naver.com/p/search/other']) { const p = sp(x).parts[0]; assert.strictEqual(p.url, f); assert.strictEqual(p.kind, 'find'); }
  const bad = sp('place: 예시 가게 | | | 모름 | https://example.com/a').parts; assert.strictEqual(bad.length, 1); assert.strictEqual(bad[0].url, ''); assert.strictEqual(bad[0].cat, 'shop');
  assert.deepStrictEqual(sp('title: 가', 'place: | 주소').parts.map((p) => p.t), ['text']);
  const many = sp(...Array.from({ length: 6 }, (_, i) => 'place: 예시 ' + i)); assert.deepStrictEqual(many.parts.map((p) => p.t), ['place', 'place', 'place', 'place', 'place', 'text']);
  assert.deepStrictEqual(sp('place: ' + '가'.repeat(70)).parts.map((p) => p.t), ['place', 'text'], '잘린 이름은 원문을 덧붙인다');
  assert.strictEqual(L.placeCat('constructor'), 'shop'); assert.ok(L.PLACE_ICON.shop);
});
t('booked 줄: 달력에 있는 날짜만 카드로, 글은 두 언어로', () => {
  const r = sp('booked: 예시 미용실 | 2026-12-31 15:00 | 예시구 예시로 1'); assert.deepStrictEqual(r.parts, [{ t: 'booked', name: '예시 미용실', date: '2026-12-31', time: '15:00', addr: '예시구 예시로 1' }]);
  assert.deepStrictEqual(L.placeWhenText(r.parts[0], 'ko'), { mon: '12월', day: '31', line: '목요일 오후 3시' });
  assert.deepStrictEqual(L.placeWhenText(r.parts[0], 'en'), { mon: 'Dec', day: '31', line: 'Thursday, 3:00 PM' });
  assert.strictEqual(sp('booked: 예시 | 2026-12-31 9:00').parts[0].time, '09:00'); assert.strictEqual(L.placeCardLink('가', '<' + BOOK + '>').url, BOOK);
  assert.strictEqual(sp('booked: 예시 | 내일').ok, false, '카드가 하나도 없으면 블록을 바꾸지 않는다(R2)');
  assert.strictEqual(L.placeWhenText({ date: '2027-01-01', time: '00:05' }, 'ko').line, '금요일 오전 12시 5분');
  for (const d of ['내일 3시', '2026-02-30 10:00', '2026-13-01 10:00', '2026-12-31 24:00', '2026-12-31']) assert.strictEqual(sp('title: 가', 'booked: 예시 | ' + d).parts[0].t, 'text', d);
});
t('가게 카드 연결: 카드뿐이면 출처 표지를 빼고, main 이 주소를 다시 확인하며, 폰은 누른 때만 연다(소스 점검)', () => {
  assert.ok(L.placeOnly(sp('place: 가')) && !L.placeOnly(sp('title: 나', 'place: 가')) && !L.placeOnly(sp('place: 가', 'next: 다음')) && !L.placeOnly(sp('place: 가', 'note: 다')));
  const m = srcText('main/files.js'); const h = m.slice(m.indexOf("ipcMain.handle('files:place-open'")).slice(0, 320);
  assert.ok(/SYS\.fromMain\(e\) \? L\.placeLink\(url\) : null; if \(!l \|\| ASK\.ASK_FAKE\(\)\) return false;/.test(h) && /openExternal\(l\.url\)/.test(h));
  const f = srcText('renderer/renderer-fill.js'); const c = f.slice(f.indexOf('function surfPlace('), f.indexOf('// ---- 그래프(chart 부품)'));
  assert.ok(/addEventListener\('click', async \(\) => \{[^\n]*placeOpen\(l\.url\)/.test(c) && !/innerHTML/.test(c)); assert.strictEqual((c.match(/placeOpen/g) || []).length, 1);
  const p = srcText('renderer/mobile/m.js'); assert.ok(/const l = PL\.placeLink\(p\.url\)/.test(p) && /b\.onclick = \(\) => window\.open\(l\.url, '_blank', 'noopener'\)/.test(p));
  assert.ok(srcText('renderer/mobile/index.html').includes('src="/place.js"') && srcText('renderer/mobile/sw.js').includes("'/place.js'") && srcText('main/mobile.js').includes("'/place.js'"));
  for (const lang of ['ko', 'en']) for (const k of ['book', 'shop', 'find', 'findHint', 'bad', 'out', 'cal', 'fail']) assert.ok(L.placeText(lang, k), lang + ' ' + k);
});
t('가게 카드 키는 늘 붙는 지시문(크기 한도)이 아니라 스킬 place-booking 이 가르친다(R17·R18)', () => {
  const sk = fs.readFileSync(path.join(APP_DIR, '..', '.claude', 'skills', 'place-booking', 'SKILL.md'), 'utf8'); const pr = fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'read-surface.md'), 'utf8');
  for (const k of ['place', 'booked']) assert.ok(new RegExp('^' + k + ': ', 'm').test(sk) && !new RegExp('^' + k + ': ', 'm').test(pr), k);
});
