'use strict';
// 프로젝트·달력·스쿼드·기억 파일·기억 그래프·읽기 큐
const { assert, L, I, fs, path, t, ta, srcText, tmp, APP_DIR } = require('./helpers');
// ---- 분류 안 된 작업 · 하루 회고 · 달력 ----
t('groupProjects: 분류 안 됨만 있는 카테고리는 열린 목록에서 사라지고 unsorted 는 최근순·태그순', () => {
  const mk = (tag, lastDay) => ({ key: tag, kind: 'unclassified', tag, title: '', status: 'open', doneAt: null, lastDay, records: 1, openTodos: 0, needsCheck: false });
  const proj = { key: '책/z', kind: 'project', tag: '책', title: '지', status: 'open', doneAt: null, lastDay: '2026-11-01', records: 1, openTodos: 0, needsCheck: false };
  const g = L.groupProjects([mk('가', '2026-11-02'), mk('나', '2026-11-09'), mk('다', '2026-11-09'), mk('라', null), proj]);
  assert.deepStrictEqual(g.open.map((x) => x.tag), ['책']);
  assert.deepStrictEqual(g.unsorted.map((x) => x.key), ['나', '다', '가', '라']); // 날짜 내림차순, 같으면 태그순, 날짜 없음은 맨 뒤
  assert.deepStrictEqual(L.visibleProjectKeys(g.open, []), ['책/z']); // 번호는 프로젝트만
  assert.deepStrictEqual(L.numberTargets(['w'], L.visibleProjectKeys(g.open, [])), [{ kind: 'workspace', id: 'w' }, { kind: 'project', id: '책/z' }]);
  assert.deepStrictEqual(L.pruneProjectUi({ catOrder: ['가', '책'], projOrder: {}, collapsed: ['가'] }, [mk('가', '2026-11-02'), proj]), { catOrder: ['책'], projOrder: {}, collapsed: [] }); // 프로젝트 없는 태그의 순서·접힘은 정리된다
});
const DIARY_OK = '# 정원 앱 손질\n\n오늘은 물주기 화면을 다듬었다.\n두 번째 줄.\n\n\n\n다음 문단 <b>태그</b> `코드`\n';
t('parseDiaryText: 제목·문단·무해화·상한', () => {
  assert.deepStrictEqual(L.parseDiaryText(DIARY_OK), { title: '정원 앱 손질', body: '오늘은 물주기 화면을 다듬었다.\n두 번째 줄.\n\n다음 문단 ‹b›태그‹/b› 코드' });
  assert.deepStrictEqual(L.parseDiaryText('\n\n# 제목만\r\n'), { title: '제목만', body: '' });
  assert.strictEqual(L.parseDiaryText('제목 없음\n\n본문'), null); assert.strictEqual(L.parseDiaryText('## 둘\n본문'), null); assert.strictEqual(L.parseDiaryText('#제목\n'), null);
  assert.strictEqual(L.parseDiaryText('# \n본문'), null); assert.strictEqual(L.parseDiaryText(''), null); assert.strictEqual(L.parseDiaryText(5), null);
  const r = L.parseDiaryText('# ' + '가'.repeat(100) + '\n\n' + '나'.repeat(3000));
  assert.strictEqual([...r.title].length, 60); assert.strictEqual([...r.body].length, 1500);
  const c = L.parseDiaryText('# a\u202Eb\u200B\n\n\u001b[31m빨강\u0007');
  assert.deepStrictEqual(c, { title: 'ab', body: '(31m빨강' }); // 제어·bidi 문자는 지워지고 [ 는 ( 로
  assert.strictEqual(L.parseDiaryText('# x\n\n@멘션 # 헤더').body, '멘션 # 헤더'); // 줄 앞 # @ 는 지운다(일지와 같은 규칙)
});
t('readDiaries: 이름·크기·링크·개수 규칙', () => {
  const mem = fs.mkdtempSync(path.join(tmp, 'dy-')); const dd = path.join(mem, 'diary'); fs.mkdirSync(dd);
  fs.writeFileSync(path.join(dd, '2026-11-17.md'), DIARY_OK);
  fs.writeFileSync(path.join(dd, '2026-11-18.md'), '# 둘째 날\n\n본문\n');
  fs.writeFileSync(path.join(dd, '2026-02-30.md'), '# 없는 날짜\n'); // 없는 날짜
  fs.writeFileSync(path.join(dd, '2026-11-16.txt'), '# 확장자\n'); fs.writeFileSync(path.join(dd, 'x2026-11-15.md'), '# 이름\n'); fs.writeFileSync(path.join(dd, '2026-11-14.1.md'), '# 번호\n'); // 이름 규칙
  fs.writeFileSync(path.join(dd, '2026-11-13.md'), '# 큼\n\n' + 'a'.repeat(L.DIARY_FILE_MAX_BYTES)); // 8KB 초과
  fs.writeFileSync(path.join(dd, '2026-11-12.md'), '제목 형식 아님\n');
  fs.writeFileSync(path.join(mem, 'real.md'), '# 링크 대상\n'); fs.symlinkSync(path.join(mem, 'real.md'), path.join(dd, '2026-11-11.md')); // 심볼릭 링크 파일
  fs.mkdirSync(path.join(dd, '2026-11-10.md')); // 폴더
  const m = L.readDiaries(mem);
  assert.deepStrictEqual([...m.keys()].sort(), ['2026-11-17', '2026-11-18']);
  assert.strictEqual(m.get('2026-11-18').title, '둘째 날');
  // diary 가 심볼릭 링크면 읽지 않는다
  const mem2 = fs.mkdtempSync(path.join(tmp, 'dy-')); fs.symlinkSync(dd, path.join(mem2, 'diary'));
  assert.strictEqual(L.readDiaries(mem2).size, 0);
  assert.strictEqual(L.readDiaries(path.join(tmp, 'nothing-here')).size, 0); assert.strictEqual(L.readDiaries(mem).constructor, Map);
  // 기억 폴더 자체가 링크이면 읽지 않는다
  const ml = path.join(tmp, 'dy-memlink'); fs.symlinkSync(mem, ml); assert.strictEqual(L.readDiaries(ml).size, 0);
  // 개수 상한(최신 400개)
  const mem3 = fs.mkdtempSync(path.join(tmp, 'dy-')); const d3 = path.join(mem3, 'diary'); fs.mkdirSync(d3);
  for (let i = 0; i < 405; i++) fs.writeFileSync(path.join(d3, new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10) + '.md'), '# t' + i + '\n');
  const big = L.readDiaries(mem3); assert.strictEqual(big.size, 400); assert.ok(!big.has('2024-01-01') && big.has(new Date(Date.UTC(2024, 0, 405)).toISOString().slice(0, 10)));
});
t('shiftYm / shiftDay / parseYm / monthLayout', () => {
  assert.deepStrictEqual(L.parseYm('2026-11'), { year: 2026, month: 11 });
  for (const bad of ['2026-13', '2026-00', '1999-12', '2101-01', '2026-1', '2026-11-01', 5, null]) assert.strictEqual(L.parseYm(bad), null, String(bad));
  assert.strictEqual(L.shiftYm('2026-11', 1), '2026-12'); assert.strictEqual(L.shiftYm('2026-12', 1), '2027-01'); assert.strictEqual(L.shiftYm('2026-01', -1), '2025-12'); assert.strictEqual(L.shiftYm('2000-01', -1), null); assert.strictEqual(L.shiftYm('x', 1), null);
  assert.strictEqual(L.shiftDay('2026-11-18', 1), '2026-11-19'); assert.strictEqual(L.shiftDay('2026-11-30', 1), '2026-12-01'); assert.strictEqual(L.shiftDay('2026-03-01', -1), '2026-02-28'); assert.strictEqual(L.shiftDay('2024-03-01', -1), '2024-02-29'); assert.strictEqual(L.shiftDay('2026-02-30', 1), null);
  assert.deepStrictEqual(L.monthLayout(2026, 11), { days: 30, first: 0 }); // 2026-11-01 은 일요일
  assert.deepStrictEqual(L.monthLayout(2024, 2), { days: 29, first: 4 });
});
t('buildMonthSummary: 기록 수·회고·일정', () => {
  const E = (day, tag) => ({ day, time: '10:00', kind: 'done', importance: 5, tag: tag || '', slug: null, text: 'x', seq: 0 });
  const s = L.buildMonthSummary({ entries: [E('2026-11-18'), E('2026-11-18', 'maru'), E('2026-11-02'), E('2026-10-31'), E('2026-12-01'), { day: 'bad' }, null],
    diaries: new Map([['2026-11-17', { title: 't', body: '' }], ['2026-11-18', { title: 't', body: '' }], ['2026-10-01', { title: 't', body: '' }]]),
    events: { '2026-11-18': [{}, {}], '2026-11-20': [{}], '2026-11-21': [], '2026-12-02': [{}] }, ym: '2026-11' });
  assert.deepStrictEqual(s, { '2026-11-18': { records: 2, diary: true, events: 2 }, '2026-11-02': { records: 1, diary: false, events: 0 }, '2026-11-17': { records: 0, diary: true, events: 0 }, '2026-11-20': { records: 0, diary: false, events: 1 } });
  assert.deepStrictEqual(L.buildMonthSummary({ entries: null, diaries: null, events: null, ym: '2026-11' }), {});
});
t('buildDayGroups: 프로젝트·태그·태그 없음 묶음, 시각순', () => {
  const E = (time, tag, slug, text, seq, day) => ({ day: day || '2026-11-18', time, kind: seq % 2 ? 'decision' : 'done', importance: 5, tag, slug, text, seq });
  const reg = L.parseProjectRegistry('정원|물주기|물주기 화면\n정원|달력|달력 보기\n');
  const entries = [E('15:00', '', null, '태그 없는 일', 0), E('14:00', '요리', null, '태그만', 1), E('13:00', '정원', '물주기', '둘째', 2), E('09:00', '정원', '물주기', '첫째', 3), E('09:00', '정원', '없는슬러그', '미등록 슬러그', 4), E('10:00', '정원', '달력', '합쳐질 일', 5), E('08:00', '정원', '물주기', '다른 날', 6, '2026-11-17')];
  const g = L.buildDayGroups({ entries, day: '2026-11-18', registry: reg, state: { '정원/달력': { status: 'open', mergedInto: '정원/물주기' }, '정원/물주기': { status: 'open', title: '새 이름' } } });
  assert.deepStrictEqual(g, [
    { title: '새 이름', key: '정원/물주기', items: [{ time: '09:00', kind: 'decision', text: '첫째' }, { time: '10:00', kind: 'decision', text: '합쳐질 일' }, { time: '13:00', kind: 'done', text: '둘째' }] },
    { title: '정원', key: null, items: [{ time: '09:00', kind: 'done', text: '미등록 슬러그' }] },
    { title: '요리', key: null, items: [{ time: '14:00', kind: 'decision', text: '태그만' }] },
    { title: '', key: null, items: [{ time: '15:00', kind: 'done', text: '태그 없는 일' }] },
  ]);
  assert.deepStrictEqual(L.buildDayGroups({ entries, day: '2026-11-01', registry: reg, state: {} }), []);
  assert.deepStrictEqual(L.buildDayGroups({ entries: null, day: 'x', registry: null, state: null }), []);
});
t('calMonthScript: 고정 줄, 정수만 삽입, 범위 검증', () => {
  const sc = L.calMonthScript(2026, 11);
  assert.ok(Array.isArray(sc) && sc.every((x) => typeof x === 'string'));
  const i0 = sc.indexOf('set d0 to current date');
  assert.deepStrictEqual(sc.slice(i0, i0 + 16), ['set d0 to current date', 'set time of d0 to 43200', 'set day of d0 to 1', 'set year of d0 to 2026', 'set month of d0 to 11', 'set day of d0 to 1', 'set time of d0 to 0', 'if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)', 'copy d0 to d1', 'set time of d1 to 43200', 'set day of d1 to 1', 'set year of d1 to 2026', 'set month of d1 to 12', 'set day of d1 to 1', 'set time of d1 to 0', 'if (hours of d1) is not 0 then set d1 to d1 + (1 * hours)']); // 정오에서 출발해 날짜를 옮긴 뒤 0시로(실행 시각과 무관), 0시가 없는 날만 1시간 보정
  const dec = L.calMonthScript(2026, 12); assert.ok(dec.includes('set year of d1 to 2027') && dec.includes('set month of d1 to 1'));
  const base = L.CAL_SCRIPT; assert.ok(base.includes('set d1 to d0 + (2 * days)') && !sc.includes('set d1 to d0 + (2 * days)'));
  const rest = (a) => a.filter((x) => !/^set (d0|d1|(day|year|month|time) of d[01])\b|^copy d0 to d1$|^if \(hours of d[01]\) is not 0 then/.test(x)); assert.deepStrictEqual(rest(sc), rest(base)); // 날짜 범위 줄만 다르다
  for (const [y, m] of [[1999, 1], [2101, 1], [2026, 0], [2026, 13], [2026.5, 1], ['2026', 11], [2026, '11'], [null, 1], [NaN, 1]]) assert.strictEqual(L.calMonthScript(y, m), null, y + '-' + m);
  assert.ok(sc.every((x) => !/\$|`|\\/.test(x) || base.includes(x)));
  assert.ok(!sc.some((x) => /^set d1 to d0$/.test(x))); // 별칭(같은 날짜 객체) 금지
  assert.deepStrictEqual(sc.slice(i0, i0 + L.calMonthDateSetup(2026, 11).length), L.calMonthDateSetup(2026, 11)); assert.strictEqual(L.calMonthDateSetup(2026, 13), null);
});
if (process.platform === 'darwin') t('calMonthDateSetup: osascript 로 d0=그 달 1일 00:00, d1=다음 달 1일(12월 포함)', () => {
  const { execFileSync } = require('child_process');
  const run = (y, m) => {
    const lines = [...L.calMonthDateSetup(y, m),
      'return ((year of d0) as text) & "-" & ((month of d0) as integer) & "-" & (day of d0) & "T" & (time of d0) & " " & ((year of d1) as text) & "-" & ((month of d1) as integer) & "-" & (day of d1) & "T" & (time of d1)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000 }).trim();
  };
  assert.strictEqual(run(2026, 11), '2026-11-1T0 2026-12-1T0');
  assert.strictEqual(run(2026, 12), '2026-12-1T0 2027-1-1T0');
  assert.strictEqual(run(2026, 1), '2026-1-1T0 2026-2-1T0');
});
t('parseCalendarMonth: 그 달만, 검증·중복·상한·정렬', () => {
  const rec = (d, tm, fl, ti) => d + '\x1f' + tm + '\x1f' + fl + '\x1f' + ti + '\x1e';
  const out = rec('2026-11-18', '14:30', '0', '회의') + rec('2026-11-18', '', '1', '휴일') + rec('2026-11-18', '09:00', '0', '아침') + rec('2026-11-18', '09:00', '0', '아침') + rec('2026-11-02', '', '1', '가'.repeat(100))
    + rec('2026-10-31', '10:00', '0', '지난달') + rec('2026-12-01', '', '1', '다음달') + rec('2026-11-31', '', '1', '없는 날') + rec('2026-11-05', '25:00', '0', '나쁜 시각') + rec('2026-11-05', '10:00', '2', '나쁜 플래그')
    + rec('2026-11-05', '10:00', '0', '') + '2026-11-05\x1f10:00\x1f0\x1e' + rec('2026-11-06', '', '1', 'a\u200Bb');
  const r = L.parseCalendarMonth(out, 2026, 11);
  assert.deepStrictEqual(r['2026-11-18'], [{ allDay: true, time: '', title: '휴일' }, { allDay: false, time: '09:00', title: '아침' }, { allDay: false, time: '14:30', title: '회의' }]);
  assert.strictEqual([...r['2026-11-02'][0].title].length, 60); assert.deepStrictEqual(r['2026-11-06'], [{ allDay: true, time: '', title: 'ab' }]);
  assert.deepStrictEqual(Object.keys(r).sort(), ['2026-11-02', '2026-11-06', '2026-11-18']);
  // 하루 12개(한 달 400개 상한은 하루 12개 × 31일 = 372 라 코드 안의 안전장치일 뿐이다)
  let day = ''; for (let i = 0; i < 20; i++) day += rec('2026-11-10', '10:' + String(i).padStart(2, '0'), '0', 't' + i);
  assert.strictEqual(L.parseCalendarMonth(day, 2026, 11)['2026-11-10'].length, 12);
  let many = ''; for (let d = 1; d <= 30; d++) for (let i = 0; i < 12; i++) many += rec('2026-11-' + String(d).padStart(2, '0'), '10:' + String(i).padStart(2, '0'), '0', 'e' + i);
  const mr = L.parseCalendarMonth(many, 2026, 11); assert.strictEqual(Object.values(mr).reduce((n, a) => n + a.length, 0), 360);
  for (const bad of ['', 'garbage', undefined, 5, 'x'.repeat(600000)]) assert.deepStrictEqual(L.parseCalendarMonth(bad, 2026, 11), {});
  assert.deepStrictEqual(L.parseCalendarMonth(out, 1999, 11), {}); assert.deepStrictEqual(L.parseCalendarMonth(out, 2026, 13), {});
  assert.deepStrictEqual(L.parseCalendarOutput(rec('2026-11-18', '10:00', '0', 'x'), new Date(2026, 10, 18)).length, 1); // 기존 파서는 그대로
});
t('calDayScript: 고정 줄, 정수만 삽입, 범위·날짜 검증, 별칭 금지', () => {
  const sc = L.calDayScript(2026, 11, 18);
  assert.ok(Array.isArray(sc) && sc.every((x) => typeof x === 'string'));
  const i0 = sc.indexOf('set d0 to current date');
  assert.deepStrictEqual(sc.slice(i0, i0 + L.calDayDateSetup(2026, 11, 18).length), L.calDayDateSetup(2026, 11, 18));
  assert.deepStrictEqual(L.calDayDateSetup(2026, 11, 18).slice(0, 8), ['set d0 to current date', 'set time of d0 to 43200', 'set day of d0 to 1', 'set year of d0 to 2026', 'set month of d0 to 11', 'set day of d0 to 18', 'set time of d0 to 0', 'if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)']);
  assert.ok(sc.includes('copy d0 to d1') && !sc.includes('set d1 to d0') && !sc.some((x) => /36 \* hours/.test(x)));
  assert.deepStrictEqual(L.calDayDateSetup(2026, 12, 31).slice(8), ['copy d0 to d1', 'set time of d1 to 43200', 'set day of d1 to 1', 'set year of d1 to 2027', 'set month of d1 to 1', 'set day of d1 to 1', 'set time of d1 to 0', 'if (hours of d1) is not 0 then set d1 to d1 + (1 * hours)']); // 다음 날짜는 JS 가 계산
  assert.ok(L.calDayDateSetup(2026, 11, 18).includes('if (hours of d0) is not 0 then set d0 to d0 + (1 * hours)'));
  assert.ok(!sc.includes('if sd < d0 then set sd to d0')); // 시작을 이 날 0시로 당기는 clamp 가 없다(월·오늘 스크립트는 그대로)
  assert.ok(L.calMonthScript(2026, 11).includes('if sd < d0 then set sd to d0') && L.CAL_SCRIPT.includes('if sd < d0 then set sd to d0'));
  for (const [y, m, d] of [[1999, 1, 1], [2101, 1, 1], [2026, 0, 1], [2026, 13, 1], [2026, 2, 29], [2026, 4, 31], [2026, 11, 0], [2026, 11, 31], [2026.5, 1, 1], ['2026', 11, 1], [2026, 11, '1'], [2026, 11, null], [2026, 11, NaN]]) assert.strictEqual(L.calDayScript(y, m, d), null, y + '-' + m + '-' + d);
  assert.ok(L.calDayScript(2028, 2, 29)); // 윤일
  const tail = sc.join('\n');
  assert.ok(/try\nset rl to location of e\nif rl is not missing value/.test(tail) && /try\nset rn to description of e/.test(tail)); // 장소·메모는 try + missing value 방어
  assert.ok(tail.includes('text 1 thru 2000') && tail.includes('my clean(rn)') && tail.includes('my clean(rl)') && tail.includes('my clean(cn)') && tail.includes('my clean(ttl)'));
  for (const [v, n] of [['ttl', 200], ['rl', 400], ['cn', 200], ['rn', 2000]]) assert.ok(tail.includes('if (count of ' + v + ') > ' + n + ' then set ' + v + ' to text 1 thru ' + n + ' of ' + v), v); // 길이를 먼저 자른 뒤 clean
  assert.ok(sc.every((x) => !/\$|`|\\/.test(x) || L.CAL_SCRIPT.includes(x)));
});
if (process.platform === 'darwin') t('calDayDateSetup: osascript 로 d0=그 날 0시, d1=다음 날 0시(월말·12월 31일 포함, Calendar 는 건드리지 않음)', () => {
  const { execFileSync } = require('child_process');
  const run = (y, m, d) => {
    const lines = [...L.calDayDateSetup(y, m, d),
      'return ((year of d0) as text) & "-" & ((month of d0) as integer) & "-" & (day of d0) & "T" & (time of d0) & " " & ((year of d1) as text) & "-" & ((month of d1) as integer) & "-" & (day of d1) & "T" & (time of d1)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000 }).trim();
  };
  assert.strictEqual(run(2026, 11, 18), '2026-11-18T0 2026-11-19T0');
  assert.strictEqual(run(2026, 11, 30), '2026-11-30T0 2026-12-1T0');
  assert.strictEqual(run(2026, 12, 31), '2026-12-31T0 2027-1-1T0');
  assert.strictEqual(run(2028, 2, 29), '2028-2-29T0 2028-3-1T0');
  // 자정에 서머타임이 바뀌는 시간대(osascript 는 TZ 환경 변수를 따른다). 0시가 없는 날은 필드(`day of`)가 전날로 보이는 경계 시각이 되므로 isot 문자열로 비교한다
  const runTz = (tz, y, m, d) => {
    const lines = [...L.calDayDateSetup(y, m, d), 'return (d0 as «class isot» as string) & " " & (d1 as «class isot» as string)'];
    return execFileSync('/usr/bin/osascript', lines.flatMap((x) => ['-e', x]), { encoding: 'utf8', timeout: 20000, env: { ...process.env, TZ: tz } }).trim();
  };
  assert.strictEqual(runTz('America/Santiago', 2026, 9, 5), '2026-09-05T00:00:00 2026-09-06T00:00:00');
  assert.strictEqual(runTz('America/Santiago', 2026, 9, 6), '2026-09-06T00:00:00 2026-09-07T00:00:00');
  assert.strictEqual(runTz('America/Havana', 2026, 3, 7), '2026-03-07T00:00:00 2026-03-08T00:00:00');
  assert.strictEqual(runTz('America/Havana', 2026, 3, 8), '2026-03-08T00:00:00 2026-03-09T00:00:00');
  assert.strictEqual(runTz('Asia/Seoul', 2026, 11, 18), '2026-11-18T00:00:00 2026-11-19T00:00:00');
});
t('parseCalendarDay: 그 날 시작만, 필드 9개·형식 검증, 정리·상한·정렬', () => {
  const rec = (...f) => f.join('\x1f') + '\x1e';
  const R = (date, tm, fl, ti, ed, et, cal, loc, nt) => rec(date, tm, fl, ti, ed, et, cal, loc, nt);
  const day = '2026-11-18';
  const out = R(day, '14:30', '0', '회의', day, '15:30', '업무', '회의실 A', '안건\r\n준비물\r끝') + R(day, '', '1', '휴일', '2026-11-20', '', '집', '', '')
    + R(day, '09:00', '0', '아침', '2026-11-19', '01:00', ' 개인\t캘린더 ', '서울\n어딘가', '') + R(day, '09:00', '0', '아침', day, '10:00', 'x', '', '')
    + R('2026-11-17', '10:00', '0', '어제 시작', day, '11:00', '', '', '') + R(day, '25:00', '0', '나쁜 시각', day, '10:00', '', '', '') + R(day, '10:00', '0', '나쁜 끝', day, '99:00', '', '', '')
    + R(day, '10:00', '2', '나쁜 플래그', day, '11:00', '', '', '') + R(day, '10:00', '0', '', day, '11:00', '', '', '') + R(day, '10:00', '0', '나쁜 끝날', '2026-13-01', '11:00', '', '', '')
    + R(day, '', '1', '종일인데 시각', day, '10:00', '', '', '') + day + '\x1f10:00\x1f0\x1f적은 필드\x1e' + R(day, '10:00', '0', 'a​b', day, '11:00', '', '', '');
  const r = L.parseCalendarDay(out, 2026, 11, 18);
  assert.deepStrictEqual(r.map((x) => x.title), ['휴일', '아침', 'ab', '회의']);
  assert.deepStrictEqual(r[0], { allDay: true, time: '', title: '휴일', endDay: '2026-11-20', endTime: '', cal: '집', loc: '', notes: '' });
  assert.deepStrictEqual(r[1], { allDay: false, time: '09:00', title: '아침', endDay: '2026-11-19', endTime: '01:00', cal: '개인캘린더', loc: '서울 어딘가', notes: '', more: [{ endDay: '', endTime: '10:00', cal: 'x', loc: '', notes: '' }] }); // 같은 시각·제목은 한 행, 다른 캘린더 상세는 more
  assert.deepStrictEqual(r[3], { allDay: false, time: '14:30', title: '회의', endDay: '', endTime: '15:30', cal: '업무', loc: '회의실 A', notes: '안건\n준비물\n끝' });
  // cal·loc 상한, 메모: 줄·글자 상한과 …, 제어문자
  const big = L.parseCalendarDay(R(day, '08:00', '0', 't', day, '09:00', 'c'.repeat(200), 'l'.repeat(500), Array.from({ length: 30 }, (_, i) => 'L' + i).join('\n')) + R(day, '08:10', '0', 'u', day, '09:00', '', '', 'x'.repeat(900)) + R(day, '08:20', '0', 'v', day, '09:00', '', '', 'a\x01b\x7fc\rd\n\ne'), 2026, 11, 18);
  assert.strictEqual(L.calNotes('a\rb\r\nc\nd'), 'a\nb\nc\nd'); // 옛 CR 줄바꿈도 나눈다
  assert.strictEqual([...big[0].cal].length, 80); assert.strictEqual([...big[0].loc].length, 200);
  assert.strictEqual(big[0].notes.split('\n').length, 20); assert.ok(big[0].notes.endsWith('L19…'));
  assert.strictEqual([...big[1].notes].length, 601); assert.ok(big[1].notes.endsWith('…'));
  assert.strictEqual(big[2].notes, 'abc\nd\n\ne');
  // 개수 상한 30
  let many = ''; for (let i = 0; i < 50; i++) many += R(day, '10:' + String(i).padStart(2, '0'), '0', 't' + i, day, '11:00', '', '', '');
  assert.strictEqual(L.parseCalendarDay(many, 2026, 11, 18).length, 30);
  // 읽기 실패는 null(상한 초과·문자열 아님·날짜 인자 오류), 정상인데 비면 []
  for (const bad of [undefined, 5, null, {}, 'x'.repeat(600000)]) assert.strictEqual(L.parseCalendarDay(bad, 2026, 11, 18), null);
  for (const ok of ['', 'garbage']) assert.deepStrictEqual(L.parseCalendarDay(ok, 2026, 11, 18), []);
  for (const [y, m, d] of [[1999, 11, 18], [2026, 13, 1], [2026, 11, 31], [2026, 11, '18'], [2026.5, 11, 18]]) assert.strictEqual(L.parseCalendarDay(out, y, m, d), null);
  // 앞선 날에 시작한 일정(clamp 가 없으니 실제 시작 날짜로 온다)과 다음 날 시작은 버려 달 목록과 같은 일정만 남는다
  assert.deepStrictEqual(L.parseCalendarDay(R('2026-11-19', '10:00', '0', 'x', '2026-11-19', '11:00', '', '', '') + R('2026-11-17', '', '1', '어제부터', '2026-11-19', '', '', '', '') + R('2026-11-17', '23:00', '0', '밤샘', day, '02:00', '', '', ''), 2026, 11, 18), []);
  // 병합: 최대 4블록(첫 블록 포함), 완전히 같은 블록은 버림
  const mg = L.parseCalendarDay(['a', 'b', 'c', 'd', 'e', 'a'].map((c) => R(day, '10:00', '0', '같은 일정', day, '11:00', c, '', '')).join(''), 2026, 11, 18);
  assert.strictEqual(mg.length, 1); assert.deepStrictEqual([mg[0].cal, ...mg[0].more.map((x) => x.cal)], ['a', 'b', 'c', 'd']);
});
t('하루 읽기 큐 결정: 오래된 요청 건너뛰기·밀어낼 항목·실패 뒤 상태', () => {
  const F = L.CAL_DAY_FRESH_MS;
  assert.strictEqual(L.calDayJobStale(1000, 1000 + F), false); assert.strictEqual(L.calDayJobStale(1000, 1000 + F + 1), true); assert.strictEqual(L.calDayJobStale(undefined, 5), true);
  const e = (busy, started, used) => ({ busy, started, used });
  assert.strictEqual(L.calDayVictim([['a', e(true, true, 1)], ['b', e(true, false, 5)], ['c', e(true, false, 2)]]), 'c'); // 시작 안 한 대기 중 가장 오래된 것
  assert.strictEqual(L.calDayVictim([['a', e(true, false, 1)], ['b', e(false, false, 9)], ['c', e(false, false, 4)]]), 'c'); // 쉬는 것이 먼저
  assert.strictEqual(L.calDayVictim([['a', e(true, true, 1)], ['b', e(true, true, 2)]]), null); // 읽는 중인 것은 밀어내지 않는다
  assert.strictEqual(L.calDayVictim([]), null);
  const MIN = 60000;
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 1, okAt: 0 }, 5 * MIN), 'ok');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 2, okAt: 0 }, 5 * MIN), 'ok');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 3, okAt: 0 }, 5 * MIN), 'fail');
  assert.strictEqual(L.calDayAfterFail({ state: 'ok', fails: 1, okAt: 0 }, 15 * MIN + 1), 'fail');
  assert.strictEqual(L.calDayAfterFail({ state: 'fail', fails: 1, okAt: 0 }, MIN), 'fail');
});
t('하루 상세 연결(소스 구조): 메모리 전용·검증·정리', () => {
  
  const main = srcText('main.js'); const rend = srcText('renderer/renderer.js');
  assert.ok(/calDayJobStale\(c\.used/.test(main) && /calDayVictim\(\[\.\.\.calDays\]\)/.test(main) && /L\.parseCalendarDay\(r\.stdout/.test(main) && /if \(!evs\) \{ fail\(\)/.test(main));
  assert.ok(/forgetDayEvents\(\)/.test(rend) && /dayExp\.clear\(\)/.test(rend) && /size > 200/.test(rend) && /if \(open\) b\.setAttribute\('aria-controls'/.test(rend) && /if \(!closed\) b\.setAttribute\('aria-controls'/.test(rend) && /ev\.detail === 'fail'/.test(rend));
  assert.ok(/ensureCalDay\(day\)[\s\S]{0,200}!calOn\(\)/.test(main) && /calMonthQueue = calMonthQueue\.then\(async \(\) => \{\s*if \(!calOn\(\) \|\| calDays\.get\(day\) !== c\)/.test(main)); // 같은 큐, 꺼지면 읽지 않음
  assert.ok(/calMonths\.clear\(\); calDays\.clear\(\)/.test(main) && /CAL_DAY_MAX = 5/.test(main) && /CAL_DAY_TTL_MS = 5 \* 60 \* 1000/.test(main));
  const m = /ipcMain\.handle\('days:detail'[\s\S]*?\n\}\);/.exec(main)[0]; assert.ok(m.includes('fromMain(e)') && m.includes('L.validDay(day)') && m.includes('calDayGet(day)'));
  assert.ok(/uiDayOpen: FAKE_DAY && !app\.isPackaged/.test(main));
  assert.ok(!/localStorage|sessionStorage/.test(rend.slice(rend.indexOf('const dayColl'), rend.indexOf('$(\'dv-close\')'))));
  assert.ok(!/innerHTML/.test(rend.slice(rend.indexOf('function renderDay'), rend.indexOf('$(\'dv-close\')'))));
  const I = require('../i18n');
  for (const k of ['day.group.n', 'day.all.collapse', 'day.all.expand', 'day.ev.cal', 'day.ev.loc', 'day.ev.notes']) { assert.ok(I.STR.ko[k] && I.STR.en[k], k); }
  assert.strictEqual(I.t('ko', 'day.group.n', { n: 3 }), '3건'); assert.strictEqual(I.t('en', 'day.group.n', { n: 1 }), '1 item'); assert.strictEqual(I.t('en', 'day.group.n', { n: 2 }), '2 items');
  for (const l of ['ko', 'en']) assert.ok(/(장소|location)/i.test(I.t(l, 'set.cal.desc')));
});
t('달력 카드·하루 보기 연결(소스 구조)', () => {
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8'); const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8'); const rd = srcText('renderer/renderer.js');
  assert.ok(html.indexOf('id="cal-card"') > html.indexOf('id="proj-card"') && html.indexOf('id="cal-card"') < html.indexOf('id="wg-src"'));
  assert.ok(/<section id="day-view" class="proj-detail day-view" role="region"[^>]* hidden>/.test(html));
  assert.ok(html.indexOf('id="proj-unsorted-toggle"') < html.indexOf('id="proj-done-toggle"'));
  for (const ch of ['days:month', 'days:detail']) assert.ok(main.includes("ipcMain.handle('" + ch + "', (e, ") && pre.includes("'" + ch + "'"));
  assert.ok(/'days:month', \(e, ym\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\) \|\| !L\.parseYm\(ym\)\) return null;/.test(main)); // 보낸 창·형식을 main 이 다시 본다
  assert.ok(/'days:detail', \(e, day\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\) \|\| !L\.validDay\(day\)/.test(main));
  assert.ok(/if \(!SMOKE && !FAKE_PROJ\) \{ (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?readCalendar\(\)/.test(main) && /const (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?calOn = \(\) => FAKE_DAY \|\| \(!SMOKE && !FAKE_PROJ/.test(main)); // 스모크·시험 모드에서는 캘린더를 읽지 않는다
  assert.ok(/calMonths\.clear\(\)/.test(main) && /CAL_MONTH_MAX = 3/.test(main) && /CAL_OSA_MS/.test(main));
  for (const id of ['cal-prev', 'cal-next', 'cal-today', 'dv-close', 'dv-prev', 'dv-next']) assert.ok(new RegExp('<button type="button"[^>]*id="' + id + '"[^>]*aria-label=').test(html), id);
  assert.ok(/aria-pressed/.test(rd) && /aria-current', 'date'/.test(rd) && /detailMode = 'day'/.test(rd));
});
// ---- ⌘숫자 매핑 · 순서 적용 · 화면 상태 파일 ----
const UI_LIST = L.buildProjects({ registry: L.parseProjectRegistry('maru|a|가\nmaru|b|나\nmaru|c|다\n블로그|x|엑스\n블로그|y|와이\n책|z|지\n'),
  entries: [{ day: '2026-11-10', tag: 'maru', slug: null, time: '10:00', kind: 'done', importance: 5, text: 't', seq: 0 }, { day: '2026-11-01', tag: '블로그', slug: 'x', time: '10:00', kind: 'done', importance: 5, text: 't', seq: 1 }],
  state: {}, todos: [], today: '2026-11-16' });
const flat = (v) => v.open.map((g) => g.tag + ':' + g.items.map((x) => x.key).join(','));
t('numberTargets: 작업 공간 먼저, 이어서 프로젝트, 최대 9', () => {
  const ws = ['w1', 'w2']; const pk = ['maru/a', 'maru/b', '블로그/x'];
  assert.deepStrictEqual(L.numberTargets(ws, pk), [{ kind: 'workspace', id: 'w1' }, { kind: 'workspace', id: 'w2' }, { kind: 'project', id: 'maru/a' }, { kind: 'project', id: 'maru/b' }, { kind: 'project', id: '블로그/x' }]);
  assert.deepStrictEqual(L.numberTargets([], ['maru/a']), [{ kind: 'project', id: 'maru/a' }]); // 작업 공간 0개: ⌘1 이 프로젝트
  assert.deepStrictEqual(L.numberTargets([], []), []);
  const six = ['a', 'b', 'c', 'd', 'e', 'f']; const many = Array.from({ length: 20 }, (_, i) => 'p/' + i);
  const r = L.numberTargets(six, many);
  assert.strictEqual(r.length, 9); assert.strictEqual(r.filter((x) => x.kind === 'workspace').length, 6); assert.deepStrictEqual(r[8], { kind: 'project', id: 'p/2' });
  assert.strictEqual(L.numberTargets([], many).length, 9); assert.strictEqual(L.numberTargets(Array.from({ length: 12 }, (_, i) => 'w' + i), many).filter((x) => x.kind === 'project').length, 0);
  assert.deepStrictEqual(L.numberTargets(['w', 5, null], ['p/1', {}, 'p/2']).map((x) => x.id), ['w', 'p/1', 'p/2']); // 이상한 값은 건너뜀
  assert.deepStrictEqual(L.numberTargets('x', null), []);
});
t('visibleProjectKeys: 접힌 카테고리 제외, 화면 순서, 분류 안 됨은 번호 없음', () => {
  const v = L.groupProjects(UI_LIST);
  const all = L.visibleProjectKeys(v.open, []);
  assert.deepStrictEqual(all, v.open.flatMap((g) => g.items.map((x) => x.key)));
  assert.ok(!all.includes('maru') && all.includes('maru/a')); // 분류 안 됨(키 = 태그)은 번호를 받지 않는다
  assert.deepStrictEqual(v.unsorted.map((x) => x.key), ['maru']);
  const noMaru = L.visibleProjectKeys(v.open, ['maru']);
  assert.ok(!noMaru.some((k) => k === 'maru' || k.startsWith('maru/')) && noMaru.length === all.length - 3);
  assert.deepStrictEqual(L.visibleProjectKeys(v.open, ['없는태그', 5]), all);
  assert.deepStrictEqual(L.visibleProjectKeys(null, null), []);
  const done = L.groupProjects(L.buildProjects({ registry: L.parseProjectRegistry('maru|a|가\n'), entries: [], state: { 'maru/a': { status: 'done', doneAt: '2026-11-15' } }, todos: [], today: '2026-11-16' }));
  assert.deepStrictEqual(L.visibleProjectKeys(done.open, []), []); // 완료 목록은 번호를 받지 않는다
});
t('moveInOrder', () => {
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a']);
  assert.deepStrictEqual(L.moveInOrder(['a', 'b', 'c'], 'a', 'c'), ['b', 'a', 'c']);
  for (const [id, b] of [['x', 'a'], ['a', 'x'], ['a', 'a'], ['a', undefined]]) assert.strictEqual(L.moveInOrder(['a', 'b'], id, b), null);
  assert.strictEqual(L.moveInOrder(null, 'a', null), null);
});
t('applyProjectUi: 모르는 키·중복·다른 카테고리 키 무시, 새 항목은 뒤에, 분류 안 됨은 맨 아래', () => {
  const base = L.groupProjects(UI_LIST);
  assert.deepStrictEqual(flat(L.groupProjects(UI_LIST, L.defaultProjectUi())), flat(base)); // 기본값이면 기본 순서
  assert.deepStrictEqual(flat(L.groupProjects(UI_LIST, null)), flat(base));
  const ui = { catOrder: ['책', 'ghost', '책', '블로그'], projOrder: { maru: ['maru/c', 'maru/zzz', '블로그/x', 'maru/c', 'maru/a'], 없는: ['x/y'] }, collapsed: [] };
  const g = L.groupProjects(UI_LIST, ui);
  assert.deepStrictEqual(g.open.map((x) => x.tag), ['책', '블로그', 'maru']); // 정한 순서 먼저
  const maru = g.open.find((x) => x.tag === 'maru').items.map((x) => x.key);
  assert.deepStrictEqual(maru, ['maru/c', 'maru/a', 'maru/b']); // c,a 는 정한 순서, b(새 항목)는 뒤
  assert.ok(!g.open.find((x) => x.tag === '블로그').items.some((x) => x.key.startsWith('maru'))); // 다른 카테고리 키는 옮겨지지 않는다
  assert.deepStrictEqual(g.done, base.done);
  assert.strictEqual(g.open.reduce((n, x) => n + x.items.length, 0), base.open.reduce((n, x) => n + x.items.length, 0)); // 항목이 늘거나 줄지 않는다
  assert.deepStrictEqual(g.unsorted, base.unsorted);
  // 분류 안 됨 키를 projOrder 에 적어도 카테고리 묶음에는 들어오지 않는다
  assert.ok(!L.groupProjects(UI_LIST, { catOrder: [], projOrder: { maru: ['maru', 'maru/b'] }, collapsed: [] }).open.find((x) => x.tag === 'maru').items.some((x) => x.key === 'maru'));
  // 프로토타입 키 이름의 태그도 안전하다
  assert.doesNotThrow(() => L.applyProjectUi(base.open, { catOrder: ['constructor', '__proto__'], projOrder: { constructor: ['constructor/a'] }, collapsed: [] }));
});
t('validateProjectUi: 형식·상한·__proto__·모르는 필드', () => {
  assert.deepStrictEqual(L.validateProjectUi({}), L.defaultProjectUi());
  const v = L.validateProjectUi({ catOrder: ['maru', 'maru', '$bad', 5, '책'], projOrder: { maru: ['maru/a', 'maru/a', '책/z', '../x', 'maru/B'], 'bad tag': ['a/b'] }, collapsed: ['책', '책', 'x y'], extra: 1, evil: { a: 1 } });
  assert.deepStrictEqual(v, { catOrder: ['maru', '책'], projOrder: { maru: ['maru/a'] }, collapsed: ['책'] });
  assert.deepStrictEqual(Object.keys(v).sort(), ['catOrder', 'collapsed', 'projOrder']);
  const p = L.validateProjectUi(JSON.parse('{"catOrder":["__proto__"],"projOrder":{"__proto__":["a/b"],"constructor":["constructor/x"]},"collapsed":["__proto__"]}'));
  assert.deepStrictEqual(p, { catOrder: [], projOrder: { constructor: ['constructor/x'] }, collapsed: [] });
  assert.strictEqual(Object.getPrototypeOf(p.projOrder), Object.prototype); assert.ok(!('polluted' in {}) && !Object.prototype.hasOwnProperty.call(p, '__proto__') && !Object.prototype.hasOwnProperty.call(p.projOrder, '__proto__'));
  for (const bad of [null, [], 'x', 5, { catOrder: 'x' }, { collapsed: {} }, { projOrder: [] }, { projOrder: { maru: 'x' } }, { catOrder: Array(201).fill('a') }, { collapsed: Array(201).fill('a') },
    { projOrder: { maru: Array(201).fill('maru/a') } }, { projOrder: Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['t' + i, []])) }]) assert.strictEqual(L.validateProjectUi(bad), null, JSON.stringify(bad).slice(0, 40));
  const wide = {}; for (let i = 0; i < 6; i++) wide['t' + i] = Array.from({ length: 200 }, (_, j) => 't' + i + '/p' + j);
  assert.strictEqual(L.validateProjectUi({ projOrder: wide }), null); // 전체 키 수 상한(1000)
});
t('프로젝트 화면 상태 파일: 원자적 저장·손상·과대·링크', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'pu-')); const f = path.join(dir, 'project-ui.json');
  assert.deepStrictEqual(L.readProjectUiFile(f), { status: 'missing', data: L.defaultProjectUi() });
  const ui = { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b', 'maru/a'] }, collapsed: ['책'] };
  assert.ok(L.saveProjectUi(f, ui));
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(fs.readdirSync(dir), ['project-ui.json']);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), ui);
  assert.deepStrictEqual(L.readProjectUiFile(f), { status: 'ok', data: ui });
  assert.strictEqual(L.saveProjectUi(f, { ...ui, extra: 1 }), false); // 모르는 필드·고쳐질 값이 섞이면 쓰지 않는다
  assert.strictEqual(L.saveProjectUi(f, { catOrder: ['a', 'a'], projOrder: {}, collapsed: [] }), false);
  assert.strictEqual(L.saveProjectUi(f, { catOrder: [], projOrder: { __proto__x: [] }, collapsed: [] }), false);
  assert.deepStrictEqual(L.readProjectUiFile(f).data, ui); // 실패한 저장은 기존 파일을 건드리지 않는다
  fs.writeFileSync(f, JSON.stringify({ ...ui, junk: [1], 'x': { y: 1 } })); assert.deepStrictEqual(L.readProjectUiFile(f).data, ui); // 모르는 필드 무시
  for (const bad of ['{', '[]', '"x"', 'null', JSON.stringify({ catOrder: 5 })]) { fs.writeFileSync(f, bad); assert.strictEqual(L.readProjectUiFile(f).status, 'corrupt', bad); }
  fs.writeFileSync(f, JSON.stringify({ catOrder: [], collapsed: [], pad: ' '.repeat(L.PROJ_UI_MAX_BYTES) })); assert.strictEqual(L.readProjectUiFile(f).status, 'corrupt'); // 크기 상한
  assert.ok(L.backupCorruptFile(f) && fs.existsSync(f + '.bak') && !fs.existsSync(f));
  const x = path.join(dir, 'x'); fs.writeFileSync(x, JSON.stringify(ui)); const link = path.join(dir, 'link.json'); fs.symlinkSync(x, link);
  assert.strictEqual(L.readProjectUiFile(link).status, 'corrupt'); // 심볼릭 링크는 읽지 않는다
  const ldir = path.join(tmp, 'pu-link'); fs.symlinkSync(dir, ldir);
  assert.strictEqual(L.saveProjectUi(path.join(ldir, 'project-ui.json'), ui), false); // 폴더가 링크면 쓰지 않는다
});
t('pruneProjectUi: 없는 태그·키는 걸러 낸다', () => {
  const ui = { catOrder: ['책', 'ghost', 'maru'], projOrder: { maru: ['maru/b', 'maru/gone', 'maru'], ghost: ['ghost/a'], 책: ['책/z'] }, collapsed: ['ghost', '블로그'] };
  assert.deepStrictEqual(L.pruneProjectUi(ui, UI_LIST), { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b'], 책: ['책/z'] }, collapsed: ['블로그'] });
  const kept = { catOrder: ['책', 'maru'], projOrder: { maru: ['maru/b'] }, collapsed: ['블로그'] };
  assert.deepStrictEqual(L.pruneProjectUi(kept, []), kept); // 프로젝트 행이 하나도 없으면(레지스트리가 비었거나 읽지 못함) 지우지 않는다
  assert.deepStrictEqual(L.pruneProjectUi(kept, null), kept);
  assert.deepStrictEqual(L.pruneProjectUi(kept, [{ kind: 'unsorted', tag: '책' }]), kept);
  assert.deepStrictEqual(L.pruneProjectUi({ bad: 1 }, []), L.defaultProjectUi()); // 잘못된 값은 여전히 기본값
  assert.deepStrictEqual(L.pruneProjectUi('x', UI_LIST), L.defaultProjectUi());
  const big = { catOrder: [], projOrder: {}, collapsed: [] }; assert.ok(L.projectUiFits(big));
});
t('메뉴·화면 연결 정적 검사: ⌘1~9 는 numberTargets, 번호 힌트·토글·드래그는 자체 타입', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rd = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(/L\.numberTargets\(visibleWsIds\(\), \[\]\)/.test(main)); // ⌘숫자는 작업 공간만(12-17: 프로젝트로 넘어가지 않는다)
  const side = srcText('renderer/renderer-side.js');
  assert.ok(/Lib\.numberTargets\(Lib\.visibleWsIds\(Lib\.hierarchyOrder\(spVisible\(wsList\)\), wsCollapsedIds, activeId\), \[\]\)/.test(side)); // 힌트도 같은 대상
  assert.ok(!/menu\.gotoProj|sendToRenderer\('ui:goto', 'project'/.test(main) && /projRow\(it, sec === 'open'\)/.test(side)); // 프로젝트 줄은 번호를 받지 않는다
  assert.ok(/body\.mod \.rail\.open \.ws-main>\.kbd\{/.test(css) && /body\.mod \.rail:not\(\.open\) \.ws-main>\.kbd\{/.test(css)); // ⌘ 를 누르면 펼친 띠·접힌 띠 모두에 ⌘숫자가 뜬다
  assert.ok(/L\.GOTO_MAX/.test(main) && /'CmdOrCtrl\+' \+ \(i \+ 1\)/.test(main));
  for (const ch of ['projects:set-collapsed', 'projects:reorder']) { assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch); assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e,[^)]*\\) => \\{\\n  if \\(!(?:[A-Z]+\\.)?fromMain\\(e\\)").test(main), 'sender 검사 ' + ch); }
  assert.ok(/projects:reorder[\s\S]*L\.moveInOrder\(g\.items\.filter/.test(main)); // 다른 카테고리 키는 moveInOrder 가 거부
  assert.ok(/ui:goto/.test(main) && /ui:goto/.test(pre));
  assert.ok(/PERSIST && \(!ROOT \|\| S\.projUiBad \|\| !L\.saveProjectUi/.test(main) && /r\.status === 'corrupt' && PERSIST/.test(main)); // 스모크·시험에서는 저장·.bak 이동을 하지 않는다
  assert.ok(/DRAG_TYPE = 'application\/x-maru-reorder'/.test(rd) && !/setData\('text/.test(rd));
  assert.ok(/DRAG_TYPE\) < 0/.test(rd) &&/'Files'\) >= 0/.test(rd)); // 터미널 drop 은 Files 타입만 받는다(그대로)
  assert.ok(/aria-expanded/.test(rd) && /e\.altKey/.test(rd));
  assert.ok(/prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important/.test(css));
  for (const k of ['menu.gotoNone', 'proj.cat.aria', 'proj.cat.tip', 'proj.row.tip', 'proj.moved', 'proj.err.move']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) { assert.ok(I.t(lg, 'proj.moved', { title: 'x', pos: 2, total: 3 }).includes('2')); assert.ok(I.t(lg, 'menu.gotoNone', { n: 4 }).includes('4')); }
});
// ---- 스쿼드 ----
const SQ = (o) => ({ slug: 'dev', name: '개발', description: '개발 팀', source: 'builtin', lead: { agent: 'sq-dev-lead', model: 'sonnet' }, members: [{ role: 'coder', agent: 'sq-dev-coder', model: 'haiku' }, { role: 'tester', agent: 'sq-dev-tester', model: 'inherit' }], ...o });
t('parseSquadMeta: 정상 형식·모르는 필드 무시·개인 표시', () => {
  const r = L.parseSquadMeta(JSON.stringify({ squads: [{ ...SQ(), extra: 1, lead: { agent: 'sq-dev-lead', model: 'opus', x: 1 } }, SQ({ slug: 'mine', name: 'Mine', source: 'personal', lead: { agent: 'sq-mine-lead', model: 'inherit' }, members: [] })], skipped: [{ slug: 'x', reason: 'y' }], more: 1 }));
  assert.deepStrictEqual(r.map((q) => [q.slug, q.name, q.personal, q.lead.model, q.members.length]), [['dev', '개발', false, 'opus', 2], ['mine', 'Mine', true, 'inherit', 0]]);
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['description', 'lead', 'members', 'name', 'personal', 'slug']);
  assert.deepStrictEqual(r[0].members[0], { role: 'coder', agent: 'sq-dev-coder', model: 'haiku' });
});
t('parseSquadMeta: 틀린 항목은 버린다', () => {
  const bad = [SQ({ slug: 'Bad' }), SQ({ slug: '-x' }), SQ({ slug: 'a'.repeat(21) }), SQ({ name: '' }), SQ({ name: '가'.repeat(25) }), SQ({ name: 'a\u202Eb' }), SQ({ name: ' x' }), SQ({ description: 'd'.repeat(201) }), SQ({ description: 5 }),
    SQ({ source: 'other' }), SQ({ lead: { agent: 'sq-other-lead', model: 'sonnet' } }), SQ({ lead: { agent: 'sq-dev-lead', model: 'gpt' } }), SQ({ lead: null }), SQ({ members: 'x' }),
    SQ({ members: Array.from({ length: 7 }, (_, i) => ({ role: 'r' + i, agent: 'sq-dev-r' + i, model: 'haiku' })) }), null, 'x', 5, []];
  assert.deepStrictEqual(L.parseSquadMeta(JSON.stringify({ squads: bad })), []);
  assert.strictEqual(L.parseSquadMeta(JSON.stringify({ squads: [SQ({ name: '가'.repeat(24) }), SQ({ slug: 'a'.repeat(20), lead: { agent: 'sq-' + 'a'.repeat(20) + '-lead', model: 'haiku' }, members: [] })] })).length, 2); // 경계값
  const m = L.parseSquadMeta(JSON.stringify({ squads: [SQ({ members: [{ role: 'ok', agent: 'sq-dev-ok', model: 'haiku' }, { role: 'lead', agent: 'sq-dev-lead', model: 'haiku' }, { role: 'Bad', agent: 'sq-dev-Bad', model: 'haiku' }, { role: 'x', agent: 'sq-dev-y', model: 'haiku' }, { role: 'ok', agent: 'sq-dev-ok', model: 'opus' }, { role: 'z', agent: 'sq-dev-z', model: 'nope' }] })] }));
  assert.deepStrictEqual(m[0].members.map((x) => x.role), ['ok']); // 틀린 팀원만 버리고 스쿼드는 남긴다(예약어 lead·형식 오류·이름 불일치·중복·모델 오류)
  for (const x of ['', '{', 'null', '[]', '{"squads":5}', '{"squads":{}}', 'x'.repeat(L.SQUAD_META_MAX_BYTES + 1)]) assert.deepStrictEqual(L.parseSquadMeta(x), [], x.slice(0, 10));
  assert.deepStrictEqual(L.parseSquadMeta(undefined), []);
});
t('parseSquadMeta: 스쿼드 12개 상한·같은 slug 는 앞의 것만·__proto__ 안전', () => {
  const many = Array.from({ length: 20 }, (_, i) => SQ({ slug: 's' + i, lead: { agent: 'sq-s' + i + '-lead', model: 'haiku' }, members: [] }));
  assert.strictEqual(L.parseSquadMeta(JSON.stringify({ squads: many })).length, L.SQUADS_MAX);
  assert.deepStrictEqual(L.parseSquadMeta(JSON.stringify({ squads: [SQ(), SQ({ name: '둘째' })] })).map((q) => q.name), ['개발']);
  const evil = '{"squads":[{"__proto__":{"slug":"zz"},"slug":"dev","name":"n","description":"","source":"builtin","lead":{"agent":"sq-dev-lead","model":"haiku","__proto__":{"a":1}},"members":[{"role":"constructor","agent":"sq-dev-constructor","model":"haiku"},{"role":"x","agent":"sq-dev-x","model":"haiku","__proto__":{"p":1}}]}]}';
  const r = L.parseSquadMeta(evil);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].slug, 'dev'); assert.strictEqual(Object.getPrototypeOf(r[0].lead), Object.prototype); assert.deepStrictEqual(Object.keys(r[0].lead).sort(), ['agent', 'model']);
  assert.deepStrictEqual(r[0].members.map((x) => x.role), ['constructor', 'x']); assert.ok(!Object.prototype.hasOwnProperty.call(r[0].lead, '__proto__'));
});
t('squadView·matchSubs·squadOpen: 모델 상속, 활동 매칭, 임시 줄, 접힘 규칙', () => {
  const v = L.squadView(L.parseSquadMeta(JSON.stringify({ squads: [SQ()] })), 'opus');
  assert.deepStrictEqual(v[0].rows.map((r) => [r.agent, r.lead, r.role, r.model]), [['sq-dev-lead', true, null, 'sonnet'], ['sq-dev-coder', false, 'coder', 'haiku'], ['sq-dev-tester', false, 'tester', 'opus']]);
  assert.strictEqual(L.squadView(L.parseSquadMeta(JSON.stringify({ squads: [SQ()] })), null)[0].rows[2].model, '—');
  assert.deepStrictEqual(L.squadView(null, 'x'), []);
  const m = L.matchSubs([{ type: 'worker', count: 2 }, { type: 'sq-dev-coder', count: 1 }, { type: 'sq-ghost-lead', count: 3 }, { type: 'bad type', count: 1 }, { type: 'x', count: 0 }, { type: 'y', count: 33 }, null], ['worker', 'sq-dev-coder']);
  assert.deepStrictEqual([...m.counts], [['worker', 2], ['sq-dev-coder', 1], ['sq-ghost-lead', 3]]); assert.deepStrictEqual(m.extra, [{ type: 'sq-ghost-lead', count: 3 }]);
  assert.strictEqual(L.squadOpen(undefined, false), false); assert.strictEqual(L.squadOpen(undefined, true), true);
  assert.strictEqual(L.squadOpen(false, true), false); assert.strictEqual(L.squadOpen(true, false), true); // 사용자가 정한 것을 존중
});
t('parseSquadMeta·matchSubs·teamChip: session 예약 역할·-lead/-session 끝 역할 거부, 세션 진입 에이전트는 임시 줄이 아님, 없는 팀은 칩 없음', () => {
  const mem = (role) => ({ role, agent: 'sq-dev-' + role, model: 'haiku' });
  const m = L.parseSquadMeta(JSON.stringify({ squads: [SQ({ members: [mem('ok'), mem('session'), mem('b-lead'), mem('x-session'), mem('lead')] })] }));
  assert.deepStrictEqual(m[0].members.map((x) => x.role), ['ok']); // 표시용 팀원 줄에 진입점이 끼지 않는다
  const r = L.matchSubs([{ type: 'sq-dev-session', count: 1 }, { type: 'sq-dev-ok', count: 2 }, { type: 'sq-ghost-session', count: 1 }, { type: 'sq-ghost-x', count: 1 }], ['sq-dev-ok']);
  assert.deepStrictEqual([...r.counts], [['sq-dev-ok', 2], ['sq-ghost-x', 1]]); assert.deepStrictEqual(r.extra, [{ type: 'sq-ghost-x', count: 1 }]);
  const list = L.parseSquadMeta(JSON.stringify({ squads: [SQ()] }));
  assert.deepStrictEqual(L.teamChip('dev', list), { slug: 'dev', name: '개발' });
  for (const bad of ['ghost', '', null, undefined, 5, 'Dev', 'dev ']) assert.strictEqual(L.teamChip(bad, list), null, String(bad));
  assert.strictEqual(L.teamChip('dev', []), null); assert.strictEqual(L.teamChip('dev', null), null);
});
t('claudeLaunchCommand: 래퍼가 있으면 인용해 exec, 없거나 이상하면 claude', () => {
  const sid = 'abcd1234-aaaa';
  assert.strictEqual(L.claudeLaunchCommand(sid, null), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec claude ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(null, undefined), '\x15command -v claude >/dev/null && exec claude ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/scripts/maru-claude.sh'), '\x15command -v claude >/dev/null && MARU_APP_SESSION=abcd1234-aaaa exec /r/scripts/maru-claude.sh ; exit 127\r');
  assert.strictEqual(L.claudeLaunchCommand(sid, '/my repo/a b$(x)`y`;&\'"/scripts/maru-claude.sh').split('exec ')[1], String.raw`/my\ repo/a\ b\$\(x\)\`y\`\;\&\'\"/scripts/maru-claude.sh` + ' ; exit 127\r');
  for (const bad of ['/r/a\nb', '/r/a\rb', '/r/a\u001bb', '/r/a\u202Eb', 'relative/x.sh', '', 5, '/' + 'a'.repeat(1030)]) assert.ok(L.claudeLaunchCommand(sid, bad).endsWith('exec claude ; exit 127\r'), String(bad).slice(0, 8)); // 개행·제어·bidi 가 든 경로는 쓰지 않는다
  assert.strictEqual(L.claudeLaunchCommand(sid, '/r/한글 폴더/scripts/maru-claude.sh').split('exec ')[1], '/r/한글\\ 폴더/scripts/maru-claude.sh ; exit 127\r');
});
t('스쿼드 정적 검사: 래퍼 검사·python 도구 폴더·시간·크기 상한·60초 갱신', () => {
  const main = srcText('main.js'); const rd = srcText('renderer/renderer.js');
  assert.ok(/'\/Library\/Developer\/CommandLineTools\/usr\/bin\/python3'/.test(main) && !/'\/usr\/bin\/python3'/.test(main));
  assert.ok(/'-I', script, 'meta'\], \{ timeout: 3000, maxBuffer: L\.SQUAD_META_MAX_BYTES/.test(main) && L.SQUAD_META_MAX_BYTES === 256 * 1024);
  assert.ok(/setInterval\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?refreshSquads, 60000\)/.test(main) && !/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?refreshSquads\(\)/.test(main.split('setInterval(() => {\n    if (TEST_FX)')[1] || ''), '1초 폴링에 넣지 않는다');
  assert.ok(/lstatSync\(f\)[\s\S]{0,120}st\.isFile\(\) \|\| !(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?safeOwned\(st\)[\s\S]{0,80}X_OK/.test(main) && /L\.claudeLaunchCommand\(sid, wrapper, resume, fresh, bin, pick(?:, sp\.env(?:, forkLaunch)?)?\)/.test(main));
  assert.ok(!/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?exec claude/.test(main.replace(/\/\/.*$/gm, '')), 'exec claude 문자열은 lib 의 한 곳에만');
  assert.ok(/squadUser/.test(rd) && /aria-expanded/.test(rd) && !/innerHTML/.test(rd));
  for (const k of ['squad.eyebrow', 'squad.base', 'squad.personal', 'squad.head.aria', 'role.squadLead', 'squad.working', 'squad.working.n']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  assert.strictEqual(I.STR.ko['squad.eyebrow'], '스쿼드'); assert.strictEqual(I.STR.en['squad.eyebrow'], 'Squads');
  assert.ok(!Object.keys(I.STR.ko).some((k) => k.startsWith('party.')));
});

// ---- 할 일 완료/안 함 ----
const NOW = 1800000000;
const E = (o) => ({ at: NOW, kind: 'done', tag: 'maru', title: '앱 마무리', ...o });
t('titleKey: 공백 접기 + 소문자(셸 casefold 의 근사, ASCII·한글은 일치)', () => {
  assert.strictEqual(L.titleKey('  Fix   The\tBug \n'), 'fix the bug');
  assert.strictEqual(L.titleKey('ABC  가나  다 Straße'), 'abc 가나 다 strasse');
  assert.strictEqual(L.titleKey('ΣΑΣ'), L.titleKey('σας')); // ς 는 σ 로
  assert.strictEqual(L.titleKey('앱  마무리'), L.titleKey(' 앱 마무리 '));
  assert.notStrictEqual(L.titleKey('앱 마무리'), L.titleKey('앱마무리'));
  assert.strictEqual(L.titleKey(null), '');
});
t('todo-done 줄 파싱: 정확히 4칸·형식 검증', () => {
  const ok = [`${NOW}|done|maru|앱 마무리`, `${NOW}|skip|maru/desktop-app|Fix bug`, `${NOW}|done|책|가나다`].join('\n');
  assert.deepStrictEqual(L.parseTodoDone(ok).map((e) => [e.kind, e.tag, e.title]), [['done', 'maru', '앱 마무리'], ['skip', 'maru/desktop-app', 'Fix bug'], ['done', '책', '가나다']]);
  const bad = ['', 'x', `${NOW}|done|maru`, `${NOW}|done|maru|a|b`, `${NOW}|nope|maru|a`, `abc|done|maru|a`, `12345|done|maru|a`, `${NOW}|done|bad tag|a`, `${NOW}|done|maru/BAD|a`, `${NOW}|done||a`, `${NOW}|done|maru|`, `${NOW}|done|__proto__|a`,
    `${NOW}|done|maru|${'가'.repeat(61)}`, `${NOW}|done|maru|a\u001b[2Jb`, `${NOW}|done|maru|a\u202Eb`, `${NOW}|done|maru|a\u200Bb`, `${NOW}|done|maru| a`, `${NOW}x|done|maru|a`, `-${NOW}|done|maru|a`, `${NOW}.5|done|maru|a`];
  assert.deepStrictEqual(L.parseTodoDone(bad.join('\n')), []);
  assert.strictEqual(L.parseTodoDone(`${NOW}|done|maru|가${'나'.repeat(59)}`).length, 1); // 60자 경계
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|__proto__`).map((e) => e.title), ['__proto__']); // 제목이 __proto__ 여도 일반 값
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|a\r\n${NOW}|skip|maru|b\r\n`).map((e) => e.title), ['a', 'b']);
  assert.deepStrictEqual(L.parseTodoDone(`${NOW}|done|maru|a\n${NOW}|done|maru|잘린`, true).map((e) => e.title), ['a']); // 잘렸으면 마지막 줄 버림
  assert.deepStrictEqual(L.parseTodoDone(undefined), []);
});
t('todo-done: 201줄이면 마지막 200줄만, 만료·미래 줄 제거', () => {
  const lines = Array.from({ length: 201 }, (_, i) => `${NOW + i}|done|maru|일 ${i}`).join('\n');
  const p = L.parseTodoDone(lines); assert.strictEqual(p.length, 200); assert.strictEqual(p[0].title, '일 1'); assert.strictEqual(p[199].title, '일 200');
  const pr = L.pruneTodoDone([E({ at: NOW - 14 * 86400 - 1, title: '옛' }), E({ at: NOW - 14 * 86400, title: '경계' }), E({ at: NOW - 86400, title: '어제' }), E({ at: NOW + 2 * 86400, title: '미래' }), E({ title: '지금' })], NOW);
  assert.deepStrictEqual(pr.map((e) => e.title), ['경계', '어제', '지금']);
  const big = Array.from({ length: 200 }, (_, i) => E({ title: '일 ' + i })); const added = L.addTodoDone(big, [E({ title: '새것' })], NOW);
  assert.strictEqual(added.length, 200); assert.strictEqual(added[199].title, '새것'); assert.strictEqual(added[0].title, '일 1');
  assert.deepStrictEqual(L.addTodoDone(null, [E()], NOW).length, 1);
});
t('filterTodos: 7일 안 기록과 최상위 태그·제목 키가 모두 같은 할 일만 뺀다', () => {
  const todos = L.parseTodos('maru|8|앱 마무리|p\n책|5|앱 마무리|\nmaru|3|Fix Bug|\nmaru|2|다른 일|');
  assert.deepStrictEqual(L.filterTodos(todos, [E()], NOW).map((x) => x.tag + ':' + x.title), ['책:앱 마무리', 'maru:Fix Bug', 'maru:다른 일']); // 같은 제목 다른 태그는 남는다
  assert.deepStrictEqual(L.filterTodos(todos, [E({ tag: '책' })], NOW).map((x) => x.tag + ':' + x.title), ['maru:앱 마무리', 'maru:Fix Bug', 'maru:다른 일']);
  assert.deepStrictEqual(L.filterTodos(todos, [E({ title: '  fix   BUG', kind: 'skip' })], NOW).map((x) => x.title), ['앱 마무리', '앱 마무리', '다른 일']); // 공백·대소문자 접기
  const withProj = L.parseTodos('maru/desktop-app|5|앱 마무리|\nmaru|5|앱 마무리|\nblog/x|5|앱 마무리|');
  assert.deepStrictEqual(L.filterTodos(withProj, [E({ tag: 'maru/desktop-app' })], NOW).map((x) => x.tag + ':' + (x.project || '')), ['blog:blog/x']); // 기록 태그의 최상위(maru)로 비교
  assert.deepStrictEqual(L.filterTodos(withProj, [E({ tag: 'maru' })], NOW).map((x) => x.tag), ['blog']);
  assert.strictEqual(L.filterTodos(todos, [E({ at: NOW - 7 * 86400 })], NOW).length, 3); // 7일 정각은 아직 숨김
  assert.strictEqual(L.filterTodos(todos, [E({ at: NOW - 7 * 86400 - 1 })], NOW).length, 4); // 7일을 넘기면 다시 보인다
  assert.strictEqual(L.filterTodos(todos, [], NOW), todos);
  assert.strictEqual(L.filterTodos(todos, [E({ title: '앱마무리' })], NOW).length, 4); // 공백 제거까지는 같게 보지 않는다
  const open = L.projectOpenTodos({ summary: { kind: 'unclassified', tag: '책' }, registry: [], state: {}, todos: L.filterTodos(todos, [E({ tag: '책' })], NOW) });
  assert.strictEqual(open.length, 0); // 프로젝트·트레이가 쓰는 남은 일 목록도 같은 필터를 거친다
  assert.deepStrictEqual(L.filterTodos(null, [E()], NOW), []);
});
t('makeTodoDone: main 의 항목 값만 쓰고, 주입 문자·| 가 든 제목은 기록하지 않는다', () => {
  const [a] = L.parseTodos('maru/desktop-app|8|앱 마무리|p');
  assert.deepStrictEqual(L.makeTodoDone(a, 'skip', NOW), { at: NOW, kind: 'skip', tag: 'maru/desktop-app', title: '앱 마무리' });
  assert.strictEqual(L.makeTodoDone({ tag: '블로그', title: '글' }, 'done', NOW).tag, '블로그');
  for (const title of ['a|b', 'a\nb', 'a\u001b[2J', 'a\u202Eb', 'a\u200Bb', '', ' a', '가'.repeat(61), '__proto__\n']) assert.strictEqual(L.makeTodoDone({ tag: 'maru', title }, 'done', NOW), null, JSON.stringify(title));
  assert.strictEqual(L.makeTodoDone({ tag: 'bad tag', title: 'a' }, 'done', NOW), null); assert.strictEqual(L.makeTodoDone({ tag: 'maru', title: 'a' }, 'nope', NOW), null); assert.strictEqual(L.makeTodoDone(null, 'done', NOW), null);
  assert.ok(L.todoMarkable({ title: '정상' }) && !L.todoMarkable({ title: 'a|b' }) && !L.todoMarkable(null));
  assert.strictEqual(L.parseTodoDone(L.formatTodoDone([E({ title: '__proto__' })])).length, 1);
});
t('todo-done: 되돌리기는 방금 쓴 그 줄만 뺀다', () => {
  const a = E({ title: 'A' }); const b = E({ title: 'B', at: NOW + 1 }); const a2 = E({ title: 'A', tag: '책' });
  const list = [a, b, a2];
  assert.deepStrictEqual(L.removeTodoDone(list, [b]).map((e) => e.title + e.tag), ['Amaru', 'A책']);
  assert.deepStrictEqual(L.removeTodoDone(list, [a2]).map((e) => e.title + e.tag), ['Amaru', 'Bmaru']); // 같은 제목 다른 태그는 그대로
  assert.strictEqual(L.removeTodoDone(list, [E({ title: '없음' })]).length, 3);
  assert.strictEqual(L.removeTodoDone(list, [a, b]).length, 1);
  assert.deepStrictEqual(L.removeTodoDone([a, a], [a]).length, 1); // 같은 줄이 둘이면 하나만
  assert.strictEqual(L.removeTodoDone(list, null).length, 3);
  const times = L.addTodoDone([], [a], NOW); assert.deepStrictEqual(L.removeTodoDone(times, [a]), []);
});
t('todo-done 파일: 원자적 저장 0600·손상·링크·상한·주입', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'td-')); const f = path.join(dir, 'todo-done.txt');
  assert.strictEqual(L.readTodoDoneFile(f).status, 'missing');
  const list = [E({ title: '앱 마무리' }), E({ kind: 'skip', tag: 'maru/app', title: 'Fix bug', at: NOW + 1 })];
  assert.strictEqual(L.saveTodoDone(f, list), true);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), `${NOW}|done|maru|앱 마무리\n${NOW + 1}|skip|maru/app|Fix bug\n`);
  assert.deepStrictEqual(L.readTodoDoneFile(f), { status: 'ok', data: list });
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.')), []); // 임시 파일이 남지 않는다
  assert.strictEqual(L.saveTodoDone(f, [E({ title: 'a|b' })]), false); assert.strictEqual(L.saveTodoDone(f, [E({ title: 'a\nb' })]), false); assert.strictEqual(L.saveTodoDone(f, [{ ...E(), extra: 1, kind: 'x' }]), false);
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 201 }, (_, i) => E({ title: 'x' + i }))), false);
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 200 }, (_, i) => E({ title: 'x' + i }))), true);
  assert.strictEqual(L.parseTodoDone(fs.readFileSync(f, 'utf8')).length, 200);
  assert.ok(fs.statSync(f).size < L.TODO_DONE_MAX_BYTES); // 정상 최대치가 읽기 상한 안
  assert.strictEqual(L.saveTodoDone(f, Array.from({ length: 200 }, (_, i) => E({ tag: '가'.repeat(12) + '/' + '나'.repeat(24), title: '가'.repeat(60) }))), true);
  assert.strictEqual(L.readTodoDoneFile(f).status, 'ok'); assert.ok(L.readTodoDoneFile(f).data.length >= 100 && fs.statSync(f).size <= L.TODO_DONE_MAX_BYTES); // 가장 긴 줄 200개는 바이트 상한까지만 남고 읽힌다
  fs.writeFileSync(f, ' '.repeat(L.TODO_DONE_MAX_BYTES + 1)); assert.strictEqual(L.readTodoDoneFile(f).status, 'corrupt'); // 상한 초과
  assert.ok(L.backupCorruptFile(f) && fs.existsSync(f + '.bak') && !fs.existsSync(f));
  fs.writeFileSync(f, `x\n${NOW}|done|maru|좋은 줄\n쓰레기|\n`); assert.deepStrictEqual(L.readTodoDoneFile(f).data.map((e) => e.title), ['좋은 줄']); // 줄 단위로 걸러 낸다
  const real = path.join(dir, 'real.txt'); fs.writeFileSync(real, `${NOW}|done|maru|a\n`); const link = path.join(dir, 'link.txt'); fs.symlinkSync(real, link);
  assert.strictEqual(L.readTodoDoneFile(link).status, 'corrupt'); // 링크는 읽지 않는다
  assert.strictEqual(L.readTodoDoneFile(dir).status, 'corrupt'); // 일반 파일이 아니면(폴더) 손상
  assert.strictEqual(L.readTodoDoneFile(path.join(real, 'x')).status, 'error'); // 읽기 오류(ENOTDIR)는 손상이 아니다: 치우지 않는다
  if (process.getuid && process.getuid() !== 0) { const noread = path.join(dir, 'noread.txt'); fs.writeFileSync(noread, `${NOW}|done|maru|a\n`, { mode: 0o000 }); assert.strictEqual(L.readTodoDoneFile(noread).status, 'error'); fs.chmodSync(noread, 0o600); } // EACCES
  const ldir = path.join(tmp, 'td-link'); fs.symlinkSync(dir, ldir);
  assert.strictEqual(L.saveTodoDone(path.join(ldir, 'todo-done.txt'), list), false); // 폴더가 링크면 쓰지 않는다
  fs.writeFileSync(f, `${NOW}|done|maru|a\u202Eb\n${NOW}|done|maru|c\u001b[31m\n${NOW}|done|maru|d\n`); assert.deepStrictEqual(L.readTodoDoneFile(f).data.map((e) => e.title), ['d']);
});
t('todo-done: 바이트 상한 32768 을 넘지 않게 오래된 줄부터 덜어 낸다', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'tdb-')); const f = path.join(dir, 'todo-done.txt');
  const longTag = '가'.repeat(12) + '/' + '나'.repeat(24);
  const list = Array.from({ length: 200 }, (_, i) => E({ at: NOW - 200 + i, tag: longTag, title: String(i % 10).repeat(2) + '가'.repeat(58) }));
  assert.ok(Buffer.byteLength(L.formatTodoDone(list), 'utf8') > L.TODO_DONE_MAX_BYTES); // 줄 수 상한만으로는 못 막는 크기
  assert.strictEqual(L.TODO_DONE_MAX_BYTES, 32768);
  assert.strictEqual(L.saveTodoDone(f, list), true);
  const size = fs.statSync(f).size; assert.ok(size <= 32768 && size > 32768 - 300, String(size)); // 한계 가까이까지는 채운다
  const back = L.readTodoDoneFile(f); assert.strictEqual(back.status, 'ok');
  assert.ok(back.data.length < 200 && back.data.length > 100);
  assert.deepStrictEqual(back.data, list.slice(list.length - back.data.length)); // 최신 줄이 남고 오래된 줄이 빠진다
  const added = L.addTodoDone(list.slice(0, 199), [E({ at: NOW, tag: longTag, title: '새것' })], NOW); // 가공 경로도 같은 상한
  assert.ok(Buffer.byteLength(L.formatTodoDone(added), 'utf8') <= 32768 && added[added.length - 1].title === '새것');
  assert.deepStrictEqual(L.fitTodoDone([E()]), [E()]);
  fs.writeFileSync(f, ' '.repeat(32768)); assert.strictEqual(L.readTodoDoneFile(f).status, 'ok'); // 정확히 상한이면 읽힌다
  fs.writeFileSync(f, ' '.repeat(32769)); assert.strictEqual(L.readTodoDoneFile(f).status, 'corrupt');
});
t('셸 textclean.py 의 TODO_DONE_MAX_BYTES 와 같다', () => {
  const py = fs.readFileSync(path.join(APP_DIR, '..', 'scripts', 'textclean.py'), 'utf8');
  const m = /^TODO_DONE_MAX_BYTES\s*=\s*([0-9_]+)/m.exec(py); assert.ok(m, 'python 상수를 찾지 못했다');
  assert.strictEqual(Number(m[1].replace(/_/g, '')), L.TODO_DONE_MAX_BYTES);
  const ml = /^TODO_DONE_MAX_LINES\s*=\s*([0-9]+)/m.exec(py); assert.ok(ml); assert.strictEqual(Number(ml[1]), L.TODO_DONE_MAX);
});
t('main·preload·renderer 정적 검사: 완료/안 함 IPC 와 UI', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rd = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  for (const ch of ['todos:mark', 'todos:undo']) { assert.ok(main.includes("'" + ch + "'") && pre.includes("'" + ch + "'"), ch); assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e,[^)]*\\) => \\{\\n  if \\(!(?:[A-Z]+\\.)?fromMain\\(e\\)").test(main), 'sender 검사 ' + ch); }
  const h = main.split("ipcMain.handle('todos:mark'")[1].split('\n});')[0];
  assert.ok(/L\.matchTodo\(S\.cache\.todos, index, shown\)/.test(h) && /L\.makeTodoDone\(item, kind/.test(h)); // 기록은 main 의 항목 값으로(동작은 makeTodoDone 시험이 본다)
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?commitTodoDone[\s\S]*PERSIST && \(!ROOT \|\| !L\.saveTodoDone/.test(main) && /r\.status === 'corrupt' && PERSIST/.test(main.split('function loadTodoDone')[1].split('\n}')[0])); // 스모크·시험에서는 쓰지 않는다
  assert.ok(/applyTodoFilter\(\);\n    (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?loadProjState\(\);/.test(main)); // 프로젝트 요약(남은 일 N)은 걸러 낸 목록으로
  assert.ok(/recentMarks\.has\(id\)/.test(main));
  assert.ok(/L\.projectOpenTodos[\s\S]*dlg\.projDone\.title[\s\S]*makeTodoDone\(p\.item, 'skip'/.test(main));
  const sd = main.split("ipcMain.handle('projects:set-status'")[1].split('\n});')[0];
  assert.ok(/shownKeys\.has\(/.test(sd) && sd.indexOf('projectStateFits') < sd.indexOf('ST.commitTodoDone(sp, L.addTodoDone') && /reason: 'rollback'/.test(sd)); // 창에 보인 항목만, 저장 가능 검사가 표시보다 먼저, 되돌림 실패는 따로
  assert.ok(/status === 'error'\) \{[^}]*continue/.test(main.split('function loadTodoDone')[1].split('\n}')[0])); // 일시 오류는 그 칸의 메모리 값을 그대로 둔다
  assert.ok(/class="[^"]*todo-main|'todo todo-main/.test(rd) && !/todo-act[\s\S]{0,40}b\.append\(todoActs/.test(rd)); // 본문 단추와 별도 단추
  assert.ok(/6000/.test(rd.split('function markNote')[1].split('async function markTodo')[0]) && /undoTodoMark/.test(rd));
  assert.ok(/aria-label/.test(rd.split('function todoActs')[1].split('let markTimer')[0]) && /\.todo-act:focus-visible/.test(css));
  for (const k of ['proj.err.busy', 'proj.err.rollback', 'todo.done', 'todo.skip', 'todo.done.aria', 'todo.skip.aria', 'todo.marked.done', 'todo.marked.skip', 'todo.undo', 'dlg.projDone.title', 'dlg.projDone.detail', 'dlg.projDone.ok']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) { assert.ok(I.t(lg, 'dlg.projDone.title', { n: 3 }).includes('3')); assert.ok(I.t(lg, 'todo.done.aria', { title: 'T' }).includes('T')); }
  assert.strictEqual(I.STR.ko['todo.marked.done'] + ' · ' + I.STR.ko['todo.undo'], '완료로 표시했습니다 · 되돌리기');
  assert.ok(!/MARU_APP_UI[\s\S]{0,40}todo-done/.test(main));
});

// ---- 알림과 승인함 ----
const UID = process.getuid();
const mkProp = (base, slug, files) => { const d = path.join(base, slug); fs.mkdirSync(d, { recursive: true }); for (const [n, c] of Object.entries(files || {})) fs.writeFileSync(path.join(d, n), c); return d; };
t('inbox: 제안 slug 검증(종류별 규칙)', () => {
  for (const s of ['a', 'dev-team', 'a'.repeat(20), '0x']) assert.ok(L.validProposalSlug('squad', s), s);
  for (const s of ['', 'A', '-a', 'a_b', 'a'.repeat(21), '../x', 'a/b', 'a\n', 'a b', '가', '.hidden', 42, null]) assert.ok(!L.validProposalSlug('squad', s), String(s));
  assert.ok(L.validProposalSlug('skill', 'a'.repeat(41)) && !L.validProposalSlug('skill', 'a'.repeat(42)));
  assert.ok(!L.validProposalSlug('other', 'abc') && !L.validProposalSlug(undefined, 'abc'));
});
t('inbox: cleanDisplay·cleanProposalText 는 제어·bidi·ESC 를 지우고 상한을 지킨다', () => {
  assert.strictEqual(L.cleanDisplay('a‮b\u001b[31mc​d\n e\t f', 50), 'ab[31mcd e f');
  assert.strictEqual(L.cleanDisplay('가'.repeat(300), 200).length, 200);
  assert.strictEqual(L.cleanDisplay(5, 10), '');
  const x = L.cleanProposalText('줄1\r\n줄2‮\u0007\n\n\n\n줄3\ttab', 100);
  assert.strictEqual(x, '줄1\n줄2\n\n줄3  tab');
  assert.ok(!/[\u0000-\u0009\u000B-\u001F‮]/.test(x));
});
t('inbox: proposalMeta 는 머리말의 한 줄 name·description 만 읽는다', () => {
  assert.deepStrictEqual(L.proposalMeta('---\nname: "내 팀"\ndescription: 설명 ‮입니다\n---\n본문 name: x'), { name: '내 팀', description: '설명 입니다' });
  assert.deepStrictEqual(L.proposalMeta('머리말 없음\nname: x'), { name: '', description: '' });
  assert.deepStrictEqual(L.proposalMeta('---\ndescription: >\n  접은 문단\n---\n'), { name: '', description: '' });
  assert.strictEqual(L.proposalMeta('---\nname: ' + 'n'.repeat(100) + '\n---\n').name.length, 40);
  assert.deepStrictEqual(L.proposalMeta(null), { name: '', description: '' });
});
t('inbox: listProposals 는 나쁜 이름·링크·일반 파일·큰 파일을 걸러 낸다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-sq-'));
  mkProp(base, 'good-team', { 'squad.md': '---\nname: 좋은 팀\ndescription: 설명‮ 줄\n---\n', 'lead.md': 'x', 'a.md': 'x', 'b.md': 'x' });
  mkProp(base, 'Bad_Slug', { 'squad.md': 'x' }); mkProp(base, 'a'.repeat(21), { 'squad.md': 'x' }); mkProp(base, '-lead', { 'squad.md': 'x' });
  fs.writeFileSync(path.join(base, 'plainfile'), 'x'); fs.writeFileSync(path.join(base, 'good-team.note.txt'), 'memo');
  const outside = fs.mkdtempSync(path.join(tmp, 'outside-')); fs.writeFileSync(path.join(outside, 'squad.md'), '---\nname: 밖\n---\n');
  fs.symlinkSync(outside, path.join(base, 'linked'));
  const big = mkProp(base, 'big-one', { 'lead.md': 'x' }); fs.writeFileSync(path.join(big, 'squad.md'), 'z'.repeat(L.PROPOSAL_FILE_MAX + 1));
  const sl = mkProp(base, 'sym-file', { 'lead.md': 'x' }); fs.symlinkSync(path.join(outside, 'squad.md'), path.join(sl, 'squad.md'));
  const r = L.listProposals('squad', base, UID);
  assert.deepStrictEqual(r.map((x) => x.slug), ['big-one', 'good-team', 'sym-file']); // 정렬된 유효 slug 폴더만, 링크·일반 파일·나쁜 이름 제외
  const g = r.find((x) => x.slug === 'good-team');
  assert.deepStrictEqual([g.kind, g.name, g.description, g.members], ['squad', '좋은 팀', '설명 줄', 2]);
  assert.strictEqual(r.find((x) => x.slug === 'big-one').name, 'big-one'); // 너무 큰 squad.md 는 읽지 않는다(이름은 slug)
  assert.strictEqual(r.find((x) => x.slug === 'sym-file').name, 'sym-file'); // 링크 파일은 따라가지 않는다
  assert.ok(g.sig.includes('squad.md:') && !JSON.stringify(r).includes('밖'));
  assert.deepStrictEqual(L.listProposals('squad', path.join(base, 'linked'), UID), []); // 기준 폴더가 링크면 비움
  assert.deepStrictEqual(L.listProposals('squad', path.join(base, 'none'), UID), []);
  assert.deepStrictEqual(L.listProposals('squad', base, UID + 1), []); // 소유자가 다르면 거부
  assert.deepStrictEqual(L.listProposals('nope', base, UID), []);
});
t('inbox: listProposals 개수 상한과 스킬 제안(SKILL.md 없는 폴더는 invalid)', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-sk-'));
  for (let i = 0; i < 30; i++) mkProp(base, 's' + String(i).padStart(2, '0'), { 'SKILL.md': '---\nname: n' + i + '\ndescription: d' + i + '\n---\n' });
  assert.strictEqual(L.listProposals('skill', base, UID).length, L.PROPOSAL_LIST_MAX);
  const b2 = fs.mkdtempSync(path.join(tmp, 'prop-sk2-'));
  mkProp(b2, 'ok-skill', { 'SKILL.md': '---\nname: ok-skill\ndescription: 쓸모\n---\n', 'PROPOSAL.md': 'x' }); mkProp(b2, 'empty-one', { 'PROPOSAL.md': 'x' });
  const outside = path.join(tmp, 'outside-skill.md'); fs.writeFileSync(outside, '---\nname: leak\n---\n'); const lk = mkProp(b2, 'link-md', {}); fs.symlinkSync(outside, path.join(lk, 'SKILL.md'));
  const r = L.listProposals('skill', b2, UID);
  assert.deepStrictEqual(r.map((x) => [x.slug, !!x.invalid, x.description]), [['empty-one', true, ''], ['link-md', true, ''], ['ok-skill', false, '쓸모']]);
});
t('inbox: proposalDetail 은 일반 파일만 보여 주고 링크·큰 파일·이상한 이름은 건너뛴다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-d-'));
  const outside = path.join(tmp, 'secret.txt'); fs.writeFileSync(outside, 'SECRET');
  const d = mkProp(base, 'team-x', { 'squad.md': 'S‮본문', 'lead.md': 'L', 'zed.md': 'Z', 'alpha.md': 'A' });
  fs.symlinkSync(outside, path.join(d, 'evil.md')); fs.mkdirSync(path.join(d, 'subdir')); fs.writeFileSync(path.join(d, 'bad name.md'), 'x'); fs.writeFileSync(path.join(d, 'huge.md'), 'h'.repeat(L.PROPOSAL_FILE_MAX + 5));
  fs.writeFileSync(path.join(base, 'team-x.note.txt'), '메모\u0007');
  const r = L.proposalDetail('squad', base, 'team-x', UID);
  assert.deepStrictEqual(r.sections.map((x) => x.name), ['squad.md', 'lead.md', 'alpha.md', 'huge.md', 'zed.md', 'note.txt']); // squad.md, lead.md, 팀원(이름순), 메모
  assert.strictEqual(r.sections[0].text, 'S본문');
  assert.ok(r.sections.find((x) => x.name === 'huge.md').truncated && r.sections.find((x) => x.name === 'huge.md').text === '');
  assert.strictEqual(r.sections[5].text, '메모');
  assert.ok(!JSON.stringify(r).includes('SECRET') && r.skipped === 3 && !r.files.some((f) => /evil|subdir|bad/.test(f.name))); // 링크·폴더·이름 규칙 위반 3개
  assert.strictEqual(L.proposalDetail('squad', base, '../team-x', UID), null);
  assert.strictEqual(L.proposalDetail('squad', base, 'nothere', UID), null);
  const sk = mkProp(base, 'my-skill', { 'SKILL.md': '---\nname: my-skill\n---\n내용', 'PROPOSAL.md': '메모', 'extra.txt': 'x' });
  const k = L.proposalDetail('skill', base, 'my-skill', UID);
  assert.deepStrictEqual(k.sections.map((x) => x.name), ['SKILL.md']); assert.deepStrictEqual(k.files.map((f) => f.name), ['PROPOSAL.md', 'SKILL.md', 'extra.txt']);
});
t('inbox: 총 읽기 상한 — 상한을 실제로 넘기면 나머지는 읽지 않고 이유를 구분한다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-tot-'));
  const files = { 'squad.md': 'a'.repeat(16000), 'lead.md': 'b'.repeat(16000) }; for (let i = 0; i < 7; i++) files['m' + i + '.md'] = 'c'.repeat(16000); // 9개 x 16000 = 144000 > 131072(8개 128000 까지만 읽힌다)
  mkProp(base, 'tot', files);
  const r = L.proposalDetail('squad', base, 'tot', UID);
  const read = r.sections.filter((s) => s.text); const cut = r.sections.filter((s) => s.truncated);
  assert.strictEqual(read.length, 8); assert.strictEqual(read.reduce((n, s) => n + s.text.length, 0), 128000);
  assert.deepStrictEqual(cut.map((s) => [s.name, s.limit, s.text]), [['squad.md', 'total', '']]); // 합계 한도 때문에 읽지 않은 파일(이름순으로 읽으므로 마지막인 squad.md)
  const b2 = fs.mkdtempSync(path.join(tmp, 'prop-big-')); mkProp(b2, 'one', { 'squad.md': 'x', 'lead.md': 'y'.repeat(L.PROPOSAL_FILE_MAX + 1), 'a.md': 'z' });
  const r2 = L.proposalDetail('squad', b2, 'one', UID);
  assert.deepStrictEqual(r2.sections.filter((s) => s.truncated).map((s) => [s.name, s.limit]), [['lead.md', 'file']]); // 파일 하나가 너무 큼
  assert.ok(r2.sections.filter((s) => !s.truncated).every((s) => s.limit === undefined));
});
t('inbox: PROPOSAL_TOTAL_MAX 는 스쿼드 최대 구성(squad+lead+팀원 최대)을 다 읽을 만큼 크다', () => {
  assert.ok(L.PROPOSAL_TOTAL_MAX >= (L.SQUAD_MEMBERS_MAX + 2) * L.PROPOSAL_FILE_MAX, String(L.PROPOSAL_TOTAL_MAX));
  assert.ok(L.PROPOSAL_FILES_MAX >= L.SQUAD_MEMBERS_MAX + 2);
  const base = fs.mkdtempSync(path.join(tmp, 'prop-max-')); const f = { 'squad.md': 'a'.repeat(L.PROPOSAL_FILE_MAX), 'lead.md': 'b'.repeat(L.PROPOSAL_FILE_MAX) };
  for (let i = 0; i < L.SQUAD_MEMBERS_MAX; i++) f['m' + i + '.md'] = 'c'.repeat(L.PROPOSAL_FILE_MAX);
  mkProp(base, 'full', f);
  assert.ok(L.proposalDetail('squad', base, 'full', UID).sections.every((s) => !s.truncated)); // 최대 구성은 전부 읽힌다
});
t('inbox: 미래 시각 — logAtMs·plausibleLogAt·newestAt·markUnseen·seenToStore', () => {
  const now = new Date(2026, 5, 10, 12, 0, 0).getTime();
  assert.ok(L.logAtMs('2026-06-10 12:00:00') === now && L.logAtMs('2026-13-01 00:00:00') === null && L.logAtMs('2026-02-30 00:00:00') === null && L.logAtMs('2026-06-10 25:00:00') === null && L.logAtMs('x') === null);
  assert.ok(L.plausibleLogAt('2026-06-11 11:59:59', now) && !L.plausibleLogAt('2026-06-11 12:00:01', now) && !L.plausibleLogAt('9999-12-31 23:59:59', now));
  const ev = [{ at: '2026-06-10 11:00:00' }, { at: '9999-12-31 23:59:59' }, { at: '2026-13-45 99:99:99' }, { at: '2026-06-20 00:00:00' }];
  assert.strictEqual(L.newestAt(ev, now), '2026-06-10 11:00:00'); // 미래·가짜 날짜는 무시
  const m = L.markUnseen(ev, '', now); assert.strictEqual(m.unseen, 1); assert.deepStrictEqual(m.list.map((e) => e.fresh), [true, false, false, false]);
  assert.strictEqual(L.markUnseen(ev, '9999-12-31 23:59:59', now).unseen, 1); // 미래 기준값은 쓰지 않는다(기준 없음으로)
  assert.strictEqual(L.seenToStore(ev, now), '2026-06-10 11:00:00');
  assert.strictEqual(L.seenToStore([{ at: '2026-06-10 12:30:00' }], now), '2026-06-10 12:00:00'); // 가까운 미래는 지금으로 제한
  assert.strictEqual(L.seenToStore([{ at: '9999-12-31 23:59:59' }], now), ''); assert.strictEqual(L.seenToStore([], now), '');
  // 파일: 하루 넘게 미래인 값은 손상, 하루 이내는 정상
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-06-12 12:00:01' }, now), null); assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-06-11 11:00:00' }, now), '2026-06-11 11:00:00');
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-02-30 00:00:00' }, now), null); // 달력에 없는 날짜
  const f = path.join(tmp, 'seen-future.json');
  fs.writeFileSync(f, JSON.stringify({ version: 1, seen: '9999-12-31 23:59:59' })); assert.strictEqual(L.readInboxSeenFile(f, now).status, 'corrupt');
  assert.ok(!L.saveInboxSeen(f, '9999-12-31 23:59:59', now)); assert.ok(L.saveInboxSeen(f, '2026-06-10 11:00:00', now)); assert.strictEqual(L.readInboxSeenFile(f, now).data, '2026-06-10 11:00:00');
  fs.rmSync(f);
});
t('inbox: 정적 검사 — 내장 이름 거절·digest 대조·install-skill 거부·재검사·캐시', () => {
  const main = srcText('main.js'); const rd = srcText('renderer/renderer.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const sec = main.split('// ---- 알림과 승인함')[1].split('// ---- 프로젝트 IPC')[0];
  const inst = sec.split("ipcMain.handle('inbox:install-squad'")[1].split("ipcMain.handle('inbox:reject'")[0];
  const at = (re) => inst.search(re);
  // 1: 내장 이름 거절(위험·존재 거절과 같은 줄 모양), 확인 창보다 앞
  assert.ok(/c\.existsBuiltin\) return \{ ok: false, reason: 'builtin' \}/.test(inst) && at(/reason: 'builtin'/) < at(/confirmBox\(/));
  // 2: digest 형식(64 hex) 검사 -> 새 검사(checkSquad) -> 같을 때만 다음 단계, 확인 창보다 앞
  assert.ok(/\^\[0-9a-f\]\{64\}\$/.test(inst) && at(/\^\[0-9a-f\]\{64\}/) < at(/await checkSquad\(slug\)/) && at(/c\.digest !== shownDigest/) < at(/reason: 'builtin'/) && /c\.digest !== shownDigest\) \{[^}]*reason: 'changed'/.test(inst) && at(/c\.digest !== shownDigest/) < at(/confirmBox\(/));
  assert.ok(/inboxInstallSquad: \(slug, digest\) =>/.test(pre) && /\(e, slug, shownDigest\) => inboxAction/.test(inst));
  assert.ok(/inboxInstall\(a\.slug, a\.digest\)/.test(rd) && /inboxInstall\(d\.slug, d\.check \? d\.check\.digest : ''\)/.test(rd)); // 화면에 보인 digest 를 싣는다
  assert.ok(/digest: c && c\.ok \? c\.digest : ''/.test(sec) && /builtin: !!\(c && c\.ok && c\.existsBuiltin\)/.test(sec)); // 목록·상세가 digest 와 builtin 을 싣는다
  // 4: install-skill 은 invalid·문제·위험 제안을 확인 창 전에 main 이 거부하고, 확인 창 뒤에만 설치한다
  const rq = sec.split("ipcMain.handle('inbox:install-skill'")[1].split('ipcMain.handle(')[0];
  assert.ok(/it\.invalid\) return \{ ok: false, reason: 'invalid' \}/.test(rq) && rq.search(/it\.invalid/) < rq.search(/confirmBox\(/));
  assert.ok(rq.search(/rc\.risks\.length\) return \{ ok: false, reason: 'sk-risky' \}/) > 0 && rq.search(/reason: 'sk-risky'/) < rq.search(/confirmBox\(/) && rq.search(/confirmBox\(/) < rq.search(/L\.skillInstall\(/));
  assert.ok(rq.search(/now\.sig !== files\.sig\) return \{ ok: false, reason: 'changed' \}/) > rq.search(/confirmBox\(/) && rq.search(/reason: 'changed'/) < rq.search(/L\.skillInstall\(/)); // 보는 동안 바뀌면 설치하지 않는다
  // 처리한 카드는 바로 뺀다
  assert.ok(/dropApproval\('skill', slug, now\.sig\)/.test(rq) && /await refreshInbox\(true\)/.test(sec) && /notGone\('skill'\)/.test(sec) && /notGone\('squad'\)/.test(sec));
  // 5: 동작 뒤 새로고침은 진행 중이면 한 번 더
  assert.ok(/refreshInbox\(true\)/.test(sec) && /if \(inboxRefreshing\) \{ if \(again\) inboxRefreshAgain = true; return; \}/.test(sec) && /while \(inboxRefreshAgain\)/.test(sec));
  // 8: 상세는 검사를 캐시·공유한다
  const det = sec.split("ipcMain.handle('inbox:detail'")[1].split('let inboxActing')[0];
  assert.ok(/checkCached\(slug, it\.sig\)/.test(det) && !/checkSquad\(/.test(det) && /return e\.p;/.test(sec));
  // 11: 설치 자식이 시간 초과·오류여도 폴더 존재로 판단
  assert.ok(/r\.code !== 0 && !personalSquadExists\(slug\)\) return \{ ok: false, reason: 'install-failed'/.test(inst));
  // 6, 9: 렌더러
  assert.ok(/seenSent = ''; inboxNote\(T\('inbox\.err\.save'\)\)/.test(rd) && /r && r\.ok/.test(rd));
  assert.ok(/for \(const ev of \['pointermove', 'mousedown'\]\) document\.addEventListener\(ev, \(e\) => \{ if \(!Lib\.isModEvent\(e, PLATFORM\)\) setMod\(false\)/.test(rd));
  assert.ok(/s\.limit === 'total' \? 'inbox\.truncated\.total' : 'inbox\.truncated'/.test(rd));
  // 10: 문구
  for (const lg of I.LANGS) {
    for (const k of ['inbox.builtin', 'inbox.check.builtin', 'inbox.err.builtin', 'inbox.truncated.total']) assert.ok(I.STR[lg][k], lg + ':' + k);
    const d = I.t(lg, 'dlg.sqInstall.detail', { slug: 'x', n: 1, roster: 'R' }); assert.ok(!/안전합니다|is safe|No risk signals were found/.test(d), d);
  }
  assert.ok(I.t('ko', 'dlg.sqInstall.detail', { slug: 'x', n: 1, roster: 'R' }).includes('자동 검사에서 위험 신호가 발견되지 않았습니다(본문은 직접 확인하세요)'));
  assert.ok(/마루에게/.test(I.STR.ko['inbox.err.risky']) && /ask Maru/i.test(I.STR.en['inbox.err.risky']) && !/\{cmd\}/.test(I.STR.ko['inbox.err.risky']), '설치 명령을 보여 주지 않고 마루에게 다시 제안을 부탁하게 한다');
  assert.ok(/내장 스쿼드와 같은 이름/.test(I.STR.ko['inbox.builtin']));
  assert.ok(/inbox-seen\.json/.test(sec) && /L\.seenToStore\(allNotifs\(\), now\)/.test(sec)); // 3: 본 기준은 min(최근 알림, 지금)
});
t('inbox: trashProposalDir 는 폴더를 휴지 폴더로 옮기고 링크·나쁜 slug·링크 휴지는 거부한다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'prop-t-')); const trash = path.join(tmp, 'trash-' + Date.now());
  mkProp(base, 'gone-skill', { 'SKILL.md': 'x' }); mkProp(base, 'gone-two', { 'SKILL.md': 'x' });
  const now = new Date(2026, 0, 2, 3, 4, 5);
  assert.deepStrictEqual(L.trashProposalDir(base, trash, 'gone-skill', UID, now), { ok: true });
  assert.ok(!fs.existsSync(path.join(base, 'gone-skill')) && fs.existsSync(path.join(trash, 'gone-skill-20260102-030405', 'SKILL.md')));
  assert.strictEqual(fs.statSync(trash).mode & 0o777, 0o700);
  mkProp(base, 'gone-skill', { 'SKILL.md': 'y' }); // 같은 초에 같은 이름: 덮어쓰지 않고 번호를 붙인다
  assert.ok(L.trashProposalDir(base, trash, 'gone-skill', UID, now).ok && fs.readFileSync(path.join(trash, 'gone-skill-20260102-030405-2', 'SKILL.md'), 'utf8') === 'y' && fs.readFileSync(path.join(trash, 'gone-skill-20260102-030405', 'SKILL.md'), 'utf8') === 'x');
  assert.strictEqual(L.trashProposalDir(base, trash, '../etc', UID).reason, 'invalid');
  assert.strictEqual(L.trashProposalDir(base, trash, 'Bad', UID).reason, 'invalid');
  assert.strictEqual(L.trashProposalDir(base, trash, 'nothere', UID).reason, 'missing');
  const real = fs.mkdtempSync(path.join(tmp, 'real-')); fs.writeFileSync(path.join(real, 'keep.txt'), 'k'); fs.symlinkSync(real, path.join(base, 'link-skill'));
  assert.strictEqual(L.trashProposalDir(base, trash, 'link-skill', UID).reason, 'invalid'); assert.ok(fs.existsSync(path.join(real, 'keep.txt')) && fs.lstatSync(path.join(base, 'link-skill')).isSymbolicLink()); // 링크는 건드리지 않는다
  const lt = path.join(tmp, 'trash-link'); fs.symlinkSync(real, lt);
  assert.strictEqual(L.trashProposalDir(base, lt, 'gone-two', UID).reason, 'trash'); assert.ok(fs.existsSync(path.join(base, 'gone-two')) && fs.readdirSync(real).join() === 'keep.txt'); // 링크 휴지 폴더로는 옮기지 않는다
  assert.strictEqual(L.trashProposalDir(base, trash, 'gone-two', UID + 1).reason, 'invalid');
});
t('inbox: 본 알림 기준 파일 검증·저장(0600, 원자적)·손상 처리', () => {
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '2026-01-02 03:04:05' }), '2026-01-02 03:04:05');
  assert.strictEqual(L.validateInboxSeen({ version: 1, seen: '' }), '');
  for (const bad of [null, [], {}, { version: 2, seen: '' }, { version: 1 }, { version: 1, seen: '2026-01-02' }, { version: 1, seen: '2026-01-02 03:04:05\n' }, { version: 1, seen: '2026-01-02 03:04:05', extra: 1 }, { version: 1, seen: 5 }]) assert.strictEqual(L.validateInboxSeen(bad), null, JSON.stringify(bad));
  const f = path.join(tmp, 'inbox-seen.json');
  assert.deepStrictEqual(L.readInboxSeenFile(f), { status: 'missing', data: '' });
  assert.ok(L.saveInboxSeen(f, '2026-01-02 03:04:05')); assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepStrictEqual(L.readInboxSeenFile(f), { status: 'ok', data: '2026-01-02 03:04:05' });
  assert.ok(!L.saveInboxSeen(f, 'not a date') && !L.saveInboxSeen(f, '2026-01-02 03:04:05‮'));
  assert.ok(!fs.readdirSync(tmp).some((n) => /^\.inbox-seen\..*\.tmp$/.test(n)));
  fs.writeFileSync(f, '{broken'); assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt');
  fs.writeFileSync(f, JSON.stringify({ version: 1, seen: '' }) + ' '.repeat(L.INBOX_SEEN_MAX_BYTES)); assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt'); // 상한 초과
  fs.rmSync(f); const target = path.join(tmp, 'seen-target.json'); fs.writeFileSync(target, JSON.stringify({ version: 1, seen: '2026-01-02 03:04:05' })); fs.symlinkSync(target, f);
  assert.strictEqual(L.readInboxSeenFile(f).status, 'corrupt'); // 링크는 따르지 않는다
  fs.rmSync(f);
});
t('inbox: markUnseen·newestAt — 새 알림 수는 기준 시각보다 늦은 것만', () => {
  const ev = [{ at: '2026-01-02 10:00:00', code: 'a' }, { at: '2026-01-02 09:00:00', code: 'b' }, { at: '2026-01-01 23:59:59', code: 'c' }, { at: 'garbage', code: 'd' }];
  const m = L.markUnseen(ev, '2026-01-02 09:00:00');
  assert.strictEqual(m.unseen, 1); assert.deepStrictEqual(m.list.map((e) => e.fresh), [true, false, false, false]);
  assert.strictEqual(L.markUnseen(ev, '').unseen, 3); // 기준이 없으면 형식이 맞는 것 전부
  assert.strictEqual(L.markUnseen(ev, 'bad').unseen, 3);
  assert.strictEqual(L.markUnseen(ev, '2026-01-02 10:00:00').unseen, 0);
  assert.deepStrictEqual(L.markUnseen(undefined, ''), { list: [], unseen: 0 });
  assert.strictEqual(L.newestAt(ev), '2026-01-02 10:00:00'); assert.strictEqual(L.newestAt([]), ''); assert.strictEqual(L.newestAt(null), '');
  assert.strictEqual(ev[0].fresh, undefined); // 원본은 바꾸지 않는다
});
t('inbox: relativeAgo', () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime();
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 11:59:30', now), { unit: 'now', n: 0 });
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 12:05:00', now), { unit: 'now', n: 0 }); // 미래
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 11:15:00', now), { unit: 'min', n: 45 });
  assert.deepStrictEqual(L.relativeAgo('2026-01-02 03:00:00', now), { unit: 'hour', n: 9 });
  assert.deepStrictEqual(L.relativeAgo('2025-12-30 12:00:00', now), { unit: 'day', n: 3 });
  assert.strictEqual(L.relativeAgo('x', now), null); assert.strictEqual(L.relativeAgo(null, now), null);
});
t('inbox: 알림은 최신순 8개까지(기존 로그 파서 그대로)', () => {
  const lines = []; for (let i = 0; i < 12; i++) lines.push('2026-01-0' + (1 + (i % 9)) + ' 0' + (i % 9) + ':00:00 [reflect|abcd1234] 커밋 완료');
  const m = L.mergeBriefing([L.parseLogEvents(lines.join('\n'), 'reflect')], L.INBOX_NOTIF_MAX);
  assert.strictEqual(m.length, 8); assert.ok(m.every((e, i) => i === 0 || m[i - 1].at >= e.at));
});
t('inbox: skillInstall 은 임시 폴더를 거쳐 설치하고 설치본·제안을 휴지 폴더로 옮긴다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'sk-do-'));
  const props = path.join(base, 'props'); const inst = path.join(base, 'home', '.claude', 'skills'); const hist = path.join(base, 'hist'); const trash = path.join(base, 'trash');
  const uid = process.getuid();
  const mkProp = (slug, files) => { const d = path.join(props, slug); fs.mkdirSync(d, { recursive: true }); for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(d, n), t); return d; };
  mkProp('a-skill', { 'SKILL.md': '---\nname: a-skill\ndescription: d\n---\n절차\n', 'notes.md': '메모' });
  fs.mkdirSync(path.join(hist, 'a-skill', '1'), { recursive: true });
  const r = L.skillInstall(props, inst, hist, trash, 'a-skill', uid);
  assert.deepStrictEqual(r, { ok: true, replaced: false, kept: false });
  assert.strictEqual(fs.readFileSync(path.join(inst, 'a-skill', 'SKILL.md'), 'utf8'), '---\nname: a-skill\ndescription: d\n---\n절차\n');
  assert.ok(fs.existsSync(path.join(inst, 'a-skill', 'notes.md')) && !fs.existsSync(path.join(props, 'a-skill')) && !fs.existsSync(path.join(hist, 'a-skill')));
  assert.ok(!fs.readdirSync(inst).some((n) => n.startsWith('.maru-install-')), '임시 폴더가 남지 않는다');
  // 같은 이름이 설치돼 있으면 설치본을 휴지 폴더로 옮기고 바꾼다(지우지 않는다)
  mkProp('a-skill', { 'SKILL.md': '---\nname: a-skill\ndescription: d\n---\n고친 절차\n' });
  const r2 = L.skillInstall(props, inst, hist, trash, 'a-skill', uid);
  assert.deepStrictEqual(r2, { ok: true, replaced: true, kept: false });
  assert.ok(fs.readFileSync(path.join(inst, 'a-skill', 'SKILL.md'), 'utf8').includes('고친 절차') && !fs.existsSync(path.join(inst, 'a-skill', 'notes.md')));
  assert.ok(fs.readdirSync(trash).some((n) => n.startsWith('a-skill-installed-before-')), '앞 설치본은 휴지 폴더로');
  // 하위 폴더가 있으면 빠지는 파일이 생기므로 설치하지 않는다
  const d = mkProp('b-skill', { 'SKILL.md': '---\nname: b-skill\ndescription: d\n---\n' }); fs.mkdirSync(path.join(d, 'reference'));
  assert.deepStrictEqual(L.skillInstall(props, inst, hist, trash, 'b-skill', uid), { ok: false, reason: 'layout' });
  assert.ok(!fs.existsSync(path.join(inst, 'b-skill')) && fs.existsSync(d));
  mkProp('c-skill', { 'notes.md': 'x' });
  assert.deepStrictEqual(L.skillInstall(props, inst, hist, trash, 'c-skill', uid), { ok: false, reason: 'layout' });
  for (const evil of ['../x', 'A', '', 'synced']) assert.strictEqual(L.skillInstall(props, inst, hist, trash, evil, uid).ok, false, evil);
  assert.deepStrictEqual(L.skillInstall(props, inst, hist, trash, 'none-here', uid), { ok: false, reason: 'invalid' });
});
const sqCheck = (o) => JSON.stringify({ ok: true, slug: 'team', name: '팀', description: '설명', lead: { model: 'sonnet', tools: ['Agent', 'Read'] }, members: [{ role: 'a', model: 'haiku', tools: ['Read'] }, { role: 'b', model: 'sonnet', tools: ['Read', 'Grep'] }], warns: ['경고'], risks: [], existsPersonal: false, existsBuiltin: false, digest: 'a'.repeat(64), ...o });
t('inbox: parseSquadCheck 의 existsName 은 없으면 false, 불리언이 아니면 거부', () => {
  assert.strictEqual(L.parseSquadCheck(sqCheck({}), 'team').existsName, false); // 예전 squads.py 출력(필드 없음)
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsName: true }), 'team').existsName, true);
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsName: 'yes' }), 'team'), null);
});
t('inbox: skillInstalledState 는 설치된 SKILL.md 와 바이트가 같을 때만 same', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'sk-inst-'));
  const mk = (rel, text) => { fs.mkdirSync(path.join(base, rel), { recursive: true }); if (text !== null) fs.writeFileSync(path.join(base, rel, 'SKILL.md'), text); return path.join(base, rel); };
  const prop = mk('prop/a', '---\nname: a\n---\n절차\n');
  assert.strictEqual(L.skillInstalledState(prop, path.join(base, 'inst/none')), 'none');
  assert.strictEqual(L.skillInstalledState(prop, mk('inst/same', '---\nname: a\n---\n절차\n')), 'same');
  assert.strictEqual(L.skillInstalledState(prop, mk('inst/diff', '---\nname: a\n---\n고친 절차\n')), 'diff');
  assert.strictEqual(L.skillInstalledState(prop, mk('inst/empty', null)), 'diff'); // 폴더만 있고 SKILL.md 가 없으면 비교하지 않고 알린다
  fs.symlinkSync(path.join(base, 'inst/same'), path.join(base, 'inst/linked'));
  assert.strictEqual(L.skillInstalledState(prop, path.join(base, 'inst/linked')), 'same'); // 링크로 설치된 스킬 폴더도 비교한다
  fs.writeFileSync(path.join(base, 'inst/file'), 'x');
  assert.strictEqual(L.skillInstalledState(prop, path.join(base, 'inst/file')), 'none');
});
t('inbox: parseSquadCheck 는 형식을 엄격히 검증한다', () => {
  const c = L.parseSquadCheck(sqCheck({}), 'team');
  assert.deepStrictEqual([c.ok, c.name, c.members.length, c.risks, c.existsPersonal, c.digest.length], [true, '팀', 2, [], false, 64]);
  assert.deepStrictEqual(L.summarizeSquadCheck(c), { members: 2, models: ['sonnet', 'haiku'], tools: ['Agent', 'Read', 'Grep'],
    roster: [{ role: 'lead', model: 'sonnet', tools: ['Agent', 'Read'] }, { role: 'a', model: 'haiku', tools: ['Read'], skills: [] }, { role: 'b', model: 'sonnet', tools: ['Read', 'Grep'], skills: [] }] }); // 총괄·팀원별 도구
  // 팀원 skills: 없으면 [], 유효하면 roster 로 전달, 잘못되면 전체 거부
  { const o = JSON.parse(sqCheck({ members: [{ role: 'a', model: 'haiku', tools: ['Read'] }] })); delete o.members[0].skills; assert.deepStrictEqual(L.parseSquadCheck(JSON.stringify(o), 'team').members[0].skills, []); } // skills 키가 없는 옛 출력도 받는다
  const withSk = (sk) => sqCheck({ members: [{ role: 'a', model: 'haiku', tools: ['Read'], skills: sk }] });
  assert.deepStrictEqual(L.parseSquadCheck(withSk(['sk-a', 'b2']), 'team').members[0].skills, ['sk-a', 'b2']);
  assert.deepStrictEqual(L.summarizeSquadCheck(L.parseSquadCheck(withSk(['sk-a']), 'team')).roster, [{ role: 'lead', model: 'sonnet', tools: ['Agent', 'Read'] }, { role: 'a', model: 'haiku', tools: ['Read'], skills: ['sk-a'] }]);
  for (const bad of [['a', 'b', 'c', 'd'], ['Bad'], ['-x'], [1], 'sk-a', null, ['a'.repeat(65)], ['a b']]) assert.strictEqual(L.parseSquadCheck(withSk(bad), 'team'), null, JSON.stringify(bad));
  assert.strictEqual(L.parseSquadCheck(sqCheck({}), 'other'), null); // 요청한 slug 와 다르면 거부
  assert.strictEqual(L.parseSquadCheck(sqCheck({}), '../team'), null);
  for (const bad of [{ digest: 'zz' }, { digest: 'A'.repeat(64) }, { lead: { model: 'gpt', tools: [] } }, { lead: { model: 'sonnet', tools: ['Rm'] } }, { members: [] }, { members: [{ role: 'lead!', model: 'haiku', tools: [] }] }, { risks: 'x' }, { name: 'x‮y' }, { name: '' }, { existsPersonal: 'no' }, { ok: 'true' }]) assert.strictEqual(L.parseSquadCheck(sqCheck(bad), 'team'), null, JSON.stringify(bad));
  assert.strictEqual(L.parseSquadCheck('not json', 'team'), null); assert.strictEqual(L.parseSquadCheck(null, 'team'), null);
  assert.strictEqual(L.parseSquadCheck(' '.repeat(40000) + sqCheck({}), 'team'), null); // 출력 상한
  const r = L.parseSquadCheck(JSON.stringify({ ok: false, slug: 'team', reason: '사유‮\u001b[31m' }), 'team');
  assert.deepStrictEqual(r, { ok: false, slug: 'team', reason: '사유[31m' });
  assert.deepStrictEqual(L.parseSquadCheck(sqCheck({ risks: ['위험 ‮신호'] }), 'team').risks, ['위험 신호']); // 위험 신호는 다시 정리돼 남는다
});
t('inbox: 정적 검사 — IPC 송신자 검사·고정 argv·slug 재검증·textContent·스킬 폴더 불변', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rd = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  const sec = main.split('// ---- 알림과 승인함')[1].split('// ---- 프로젝트 IPC')[0];
  for (const ch of ['inbox:detail', 'inbox:install-squad', 'inbox:reject', 'inbox:install-skill', 'inbox:mark-seen']) {
    assert.ok(pre.includes("'" + ch + "'") && sec.includes("ipcMain.handle('" + ch + "'"), ch);
  }
  assert.ok(/ipcMain\.handle\('inbox:detail', async \(e, kind, slug\) => \{\n  if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\) return null;/.test(sec) && /ipcMain\.handle\('inbox:mark-seen', \(e\) => \{\n  if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\)/.test(sec));
  assert.ok(/async function inboxAction\(e, fn\) \{\n  if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)/.test(sec));
  for (const ch of ['inbox:install-squad', 'inbox:reject', 'inbox:install-skill']) assert.ok(new RegExp("ipcMain\\.handle\\('" + ch + "', \\(e, [^)]*\\) => inboxAction\\(e,").test(sec), ch);
  assert.ok(/-I', script, \.\.\.args\]/.test(sec) && /timeout: 8000, maxBuffer: 128 \* 1024/.test(sec) && !/shell:|execSync|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?exec\(.*`/.test(sec)); // 고정 argv·셸 없음·python -I·시간·출력 상한
  assert.ok(/squadsQueue = p\.then/.test(sec)); // 한 번에 하나
  assert.ok(/const currentApproval = \(kind, slug\) =>[\s\S]*L\.validProposalSlug\(kind, slug\)[\s\S]*L\.listProposals/.test(sec)); // 형식 검사 + main 의 현재 목록과 대조
  assert.strictEqual((sec.match(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?confirmBox\(/g) || []).length, 4); // 스쿼드 설치·거절·스킬 설치·이전 판으로 되돌리기 각각 네이티브 확인
  assert.ok(/'--expect-digest', c\.digest/.test(sec) && !/--replace|--ack-warnings/.test(sec.replace(/\/\/.*$/gm, ''))); // 앱은 덮어쓰기·경고 승인을 쓰지 않는다
  assert.ok(/c\.risks\.length\) return \{ ok: false, reason: 'risky'/.test(sec) && /c\.existsPersonal\) return \{ ok: false, reason: 'exists'/.test(sec));
  { const code = sec.replace(/\/\/.*$/gm, ''); assert.ok(!/copyFile|cpSync|writeFileSync\([^)]*skills/.test(code) && (code.match(/L\.skillInstall\(/g) || []).length === 1, '스킬 폴더에 쓰는 길은 확인 창 뒤 skillInstall 하나뿐'); }
  assert.ok(!/((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?writePrompt|(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?deliverPrompt)\([^)]*(description|name|sections)/.test(sec));
  const ui = rd.split('// ---- 알림과 승인함 ----')[1].split('// ---- 프로젝트: 왼쪽 목록')[0];
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(ui)); // 제안·로그 문자열은 textContent 로만
  assert.ok(/body\.mod \.kbd\{display:inline-block\}/.test(css) && /\.kbd\{display:none;/.test(css)); // ⌘ 힌트는 ⌘ 를 누르는 동안만
  assert.ok(/classList\.toggle\('mod', on\)/.test(rd) && /'blur', \(\) => setMod\(false\)/.test(rd));
  assert.ok(/id="inbox-badge"/.test(html) && !/id="briefing"/.test(html) && /id="inbox-detail"/.test(html));
  for (const k of ['inbox.err.candFail', 'inbox.title', 'inbox.sec.approvals', 'inbox.sec.notifs', 'inbox.approvals.empty', 'inbox.notifs.empty', 'inbox.act.view', 'inbox.act.install', 'inbox.act.reject', 'dlg.sqInstall.title', 'dlg.sqInstall.detail', 'dlg.reject.title', 'dlg.reject.detail.squad', 'dlg.reject.detail.skill', 'dlg.skInstall.title', 'dlg.skInstall.detail', 'dlg.skInstall.replace', 'inbox.ok.skInstall', 'inbox.err.sk-risky', 'inbox.err.sk-layout', 'inbox.err.risky', 'inbox.err.exists', 'inbox.err.changed', 'inbox.ago.min', 'inbox.ago.hour', 'inbox.ago.day', 'inbox.ago.now', 'inbox.members']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
  for (const lg of I.LANGS) assert.ok(I.t(lg, 'dlg.sqInstall.detail', { slug: 'x', n: 2, roster: 'lead (sonnet): Agent, Read' }).includes('lead (sonnet): Agent, Read'));
  assert.ok(/MARU_APP_UI/.test(main) && /\[[^\]]*'memgraph'[^\]]*\]\.includes\(process\.env\.MARU_APP_UI\)/.test(main) && /INBOX_FAKE\) return \{ ok: false, reason: 'invalid' \}/.test(sec) && /const INBOX_FAKE = TEST_UI === 'inbox' \|\| TEST_UI === 'layout'/.test(sec)); // 시험 모드는 동작을 하지 않는다
});
t('inbox 결정 후보: 낡은 줄은 문구 없이 사라지고, 실패는 표준오류 마지막 줄만 보인다', () => {
  const cj = fs.readFileSync(path.join(__dirname, '..', 'main', 'candidates.js'), 'utf8');
  const sd = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'renderer-side.js'), 'utf8');
  assert.ok(/!list\.some\(\(x\) => x\.slug === id\)\) \{ await refresh\(\); return \{ ok: true, gone: true \}; \}/.test(cj));
  assert.ok(/r\.code === 3\) return \{ ok: true, gone: true \}/.test(cj) && /reason: r && r\.code === 5 \? 'cand-reject' : 'cand-fail'/.test(cj) && !/reason: 'invalid', msg/.test(cj));
  assert.ok(/msg = res\.gone \? '' : okText\(res\)/.test(sd) && /'inbox\.err\.candFail'/.test(sd) && /'inbox\.err\.candReject'/.test(sd));
  // 다시 눌러도 같은 거부(5)에는 「잠시 뒤 다시」를 붙이지 않는다
  for (const lg of I.LANGS) assert.ok(I.STR[lg]['inbox.err.candReject'] && !/잠시 뒤|Try again/.test(I.STR[lg]['inbox.err.candReject']), lg);
});
t('inbox 결정 후보: 중요한 것만 승인함, 마루가 적은 결정은 알림에 맥락·되돌리기와 함께(memory-loop R24)', () => {
  const cj = fs.readFileSync(path.join(__dirname, '..', 'main', 'candidates.js'), 'utf8');
  const ib = fs.readFileSync(path.join(__dirname, '..', 'main', 'inbox-setup.js'), 'utf8');
  const sd = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'renderer-side.js'), 'utf8');
  const dn = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'renderer-done.js'), 'utf8');
  const pl = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.ok(!/!Array\.isArray\(arr\)\) return/.test(cj) && /Array\.isArray\(arr\.ask\)/.test(cj) && /description: clean\(typeof x\.ctx === 'string'/.test(cj) && /code: 'decision\.auto'/.test(cj)); // 설명 줄은 키 목록이 아니라 쉬운 말 맥락
  assert.ok(/\['accept', 'reject', 'undo'\]\.includes\(act\)/.test(cj) && /act === 'undo' \? !autos\.some/.test(cj)); // 되돌리기도 main 이 가진 알림 목록의 id 만
  assert.ok(/\['accept', 'undo'\]\.includes\(act\) \? act : 'reject'/.test(pl));
  assert.ok(/markUnseen\(f \? f\.notifs : allNotifs\(\)/.test(ib) && /seenToStore\(allNotifs\(\), now\)/.test(ib)); // 본 것 표시도 결정 알림을 함께 센다(배지가 남지 않게)
  assert.ok(/e\.code === 'decision\.auto' \? inboxDecBody\(e\)/.test(sd) && /function inboxDecBody\(e\)/.test(dn) && /inboxCandidate\('undo', e\.id\)/.test(dn));
  for (const k of ['ev.decision.auto', 'inbox.act.undo', 'inbox.ok.undo', 'inbox.dec.undone']) for (const lg of I.LANGS) assert.ok(I.STR[lg][k], lg + ':' + k);
});
t('inbox: parseSquadCheck 는 existsBuiltin 을 그대로 싣고 형식을 요구한다', () => {
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: true }), 'team').existsBuiltin, true);
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: false }), 'team').existsBuiltin, false);
  assert.strictEqual(L.parseSquadCheck(sqCheck({ existsBuiltin: 'yes' }), 'team'), null);
});
// ---- 기억 보기(읽기 전용) ----
const mfile = (name, extra, body) => '---\nname: ' + name + '\ndescription: "설명 ' + name + '"\nmetadata:\n  type: ' + (extra.type || 'project') + '\n' + (extra.tags ? '  tags: [' + extra.tags + ']\n' : '') + '---\n' + (body || '');
t('parseMemoryFile: 정상·종류·태그·링크(중복·대소문자)·날짜', () => {
  const f = L.parseMemoryFile(mfile('Alpha', { type: 'feedback', tags: 'one, "two", bad tag!, one' }, 'x [[beta]] y [[Beta|별칭]] [[gamma#h]] [[beta]]'), 'alpha', 1700000000000);
  assert.strictEqual(f.name, 'Alpha'); assert.strictEqual(f.type, 'feedback'); assert.strictEqual(f.description, '설명 Alpha');
  assert.deepStrictEqual(f.tags, ['one', 'two']); assert.deepStrictEqual(f.links, ['beta', 'gamma']); assert.strictEqual(f.modified, 1700000000000);
});
t('parseMemoryFile: 깨진 frontmatter·잘못된 종류·이름 없음', () => {
  assert.strictEqual(L.parseMemoryFile('name: x\n', 'a', 0), null); // --- 없음
  assert.strictEqual(L.parseMemoryFile('---\nname: x\nno close', 'a', 0), null); // 닫히지 않음
  assert.strictEqual(L.parseMemoryFile('---\nname: x\n---\n', 'Bad Slug', 0), null);
  assert.strictEqual(L.parseMemoryFile(42, 'a', 0), null);
  const f = L.parseMemoryFile('---\ndescription: d\nmetadata:\n  type: weird\n  tags:\n    - a\n    - b\n---\nbody', 'no-name', NaN);
  assert.strictEqual(f.name, 'no-name'); assert.strictEqual(f.type, 'reference'); assert.deepStrictEqual(f.tags, ['a', 'b']); assert.strictEqual(f.modified, 0);
});
// OKF 머리말 키(6단계): 가짜 데이터만 쓴다
const okfFile = (lines) => '---\nname: x\nmetadata:\n  type: user\n' + lines.map((l) => '  ' + l + '\n').join('') + '---\nbody';
const okfOf = (lines) => L.parseMemoryFile(okfFile(lines), 'x', 0).okf;
const OKF_EMPTY = { sources: [], generated: '', verified: '', status: '', staleAfter: '' };
t('parseMemoryFile: okf 다섯 키를 읽고 키가 없으면 빈 값', () => {
  assert.deepStrictEqual(okfOf([]), OKF_EMPTY);
  assert.deepStrictEqual(okfOf(['sources: [journal:2026-12-01, pr:12, url:https://example.com/a?b=1]', 'generated: reflect@2026-12-01', 'verified: user@2026-12-02', 'status: deprecated', 'stale_after: 2026-12-31']),
    { sources: ['journal:2026-12-01', 'pr:12', 'url:https://example.com/a?b=1'], generated: 'reflect@2026-12-01', verified: 'user@2026-12-02', status: 'deprecated', staleAfter: '2026-12-31' });
  assert.deepStrictEqual(okfOf(['status: stable']).status, 'stable');
});
t('parseMemoryFile: okf 틀린 값은 빈 값, 따옴표는 벗김, 같은 키가 두 번이면 빈 값', () => {
  const o = okfOf(['generated: cron@2026-12-01', 'verified: user@2026-13-01', 'status: archived', 'stale_after: 2026-02-30']);
  assert.deepStrictEqual(o, OKF_EMPTY); // 없는 날짜(2026-02-30)·없는 달·모르는 값 모두 빈 값
  assert.strictEqual(okfOf(['stale_after: 2026-1-5']).staleAfter, '');
  assert.strictEqual(okfOf(['verified: "check@2026-12-02"']).verified, 'check@2026-12-02');
  assert.strictEqual(okfOf(["status: 'deprecated'"]).status, 'deprecated');
  assert.deepStrictEqual(okfOf(['sources: ["git:abc1234", \'pr:7\']']).sources, ['git:abc1234', 'pr:7']);
  assert.strictEqual(okfOf(['status: deprecated', 'status: stable']).status, ''); // 같은 키 두 번은 형식 오류(memmeta.py check 와 같다)
  assert.deepStrictEqual(okfOf(['sources: [pr:1]', 'sources: [pr:2]']).sources, []);
  assert.strictEqual(okfOf(['stale_after: 2026-12-01', 'status: stable', 'stale_after: 2026-12-02']).status, 'stable'); // 다른 키는 그대로
});
t('parseMemoryFile: okf 키는 metadata 블록 안 2칸 들여쓴 줄만 읽는다', () => {
  const P = (t) => L.parseMemoryFile(t, 'x', 0).okf;
  assert.strictEqual(P('---\nname: x\nstatus: deprecated\nmetadata:\n  type: project\n---\nb').status, ''); // 최상위 줄
  assert.strictEqual(P('---\nname: x\ndescription: |\n  status: deprecated\n  stale_after: 2020-01-01\nmetadata:\n  type: project\n---\nb').status, ''); // 블록 글자 안
  assert.strictEqual(P('---\nname: x\ndescription: |\n  stale_after: 2020-01-01\n---\nb').staleAfter, ''); // metadata 블록이 없음
  assert.strictEqual(P('---\nname: x\nmetadata:\n  type: project\n    status: deprecated\n---\nb').status, ''); // 4칸
  assert.strictEqual(P('---\nname: x\nmetadata:\n  type: project\nother: 1\n  status: deprecated\n---\nb').status, ''); // 블록이 끝난 뒤
  assert.strictEqual(P('---\nname: x\nmetadata:\n  tags:\n    - a\n  status: deprecated\n---\nb').status, 'deprecated'); // tags 목록 뒤에도 블록 안
});
t('parseMemoryFile: okf sources 는 1~5개 한 줄 목록만(틀린 항목이 하나라도 있으면 목록 전체가 빈 값)', () => {
  assert.strictEqual(okfOf(['sources: [pr:1, pr:2, pr:3, pr:4, pr:5]']).sources.length, 5);
  assert.deepStrictEqual(okfOf(['sources: [pr:1, pr:2, pr:3, pr:4, pr:5, pr:6]']).sources, []); // 6개
  assert.deepStrictEqual(okfOf(['sources: []']).sources, []);
  assert.deepStrictEqual(okfOf(['sources: [pr:1, bogus:2]']).sources, []); // 모르는 접두사
  assert.deepStrictEqual(okfOf(['sources: [pr:1, pr:a b]']).sources, []); // 공백 든 항목
  assert.deepStrictEqual(okfOf(['sources: [pr:' + 'a'.repeat(161) + ']']).sources, []); // 160자 초과
  assert.strictEqual(okfOf(['sources: [pr:' + 'a'.repeat(160) + ']']).sources.length, 1);
  assert.deepStrictEqual(okfOf(['sources: pr:1']).sources, []); // 대괄호 없음
  assert.deepStrictEqual(okfOf(['sources:', '  - pr:1', '  - pr:2']).sources, []); // 여러 줄 목록
});
t('memFreshness·memTrust: 표 전부와 날짜 경계', () => {
  const today = '2026-12-09';
  assert.strictEqual(L.memFreshness({}, today), 'ok');
  assert.strictEqual(L.memFreshness(undefined, today), 'ok');
  assert.strictEqual(L.memFreshness({ status: 'stable' }, today), 'ok');
  assert.strictEqual(L.memFreshness({ status: 'deprecated' }, today), 'deprecated');
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-10' }, today), 'ok'); // 전날은 유효
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-09' }, today), 'stale'); // 당일은 기한 지남
  assert.strictEqual(L.memFreshness({ staleAfter: '2026-12-08' }, today), 'stale');
  assert.strictEqual(L.memFreshness({ status: 'deprecated', staleAfter: '2026-12-01' }, today), 'deprecated'); // 폐기가 먼저
  assert.strictEqual(L.memFreshness({ status: 'stable', staleAfter: '2026-12-01' }, today), 'stale');
  assert.strictEqual(L.memTrust({}), 'none'); assert.strictEqual(L.memTrust(null), 'none');
  assert.strictEqual(L.memTrust({ verified: 'check@2026-12-01' }), 'check');
  assert.strictEqual(L.memTrust({ verified: 'user@2026-12-01' }), 'user');
});
t('localToday: 이 맥 시간대의 날짜(시간대마다 넘어가는 때가 다름)', () => {
  const at = Date.UTC(2026, 11, 31, 15, 0, 0); // 서울 2027-01-01 00:00, 뉴욕 2026-12-31 10:00
  const run = (tz, ms) => require('child_process').execFileSync(process.execPath, ['-e', 'process.stdout.write(require(process.argv[1]).localToday(Number(process.argv[2])))', path.join(APP_DIR, 'lib.js'), String(ms)], { env: { ...process.env, TZ: tz, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  assert.strictEqual(run('Asia/Seoul', at - 1000), '2026-12-31'); assert.strictEqual(run('Asia/Seoul', at), '2027-01-01');
  assert.strictEqual(run('America/New_York', at), '2026-12-31'); assert.strictEqual(run('America/New_York', at + 14 * 3600000), '2027-01-01');
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(L.localToday()));
});
t('memEditDiff: 바뀐 줄만 차례대로, 같은 줄은 뺀다, 상한과 나머지 수', () => {
  const r = L.memEditDiff('---\nname: a\n---\n하나\n둘\n셋', '---\nname: a\n---\n하나\n둘!\n셋\n넷');
  assert.deepStrictEqual(r.rows, [{ k: '-', s: '둘' }, { k: '+', s: '둘!' }, { k: '+', s: '넷' }]);
  assert.strictEqual(r.more, 0);
  assert.deepStrictEqual(L.memEditDiff('같음', '같음').rows, []);
  assert.deepStrictEqual(L.memEditDiff('a\r\nb', 'a\nb').rows, []);
  const big = L.memEditDiff('', Array.from({ length: 50 }, (_, i) => 'x' + i).join('\n'), 10);
  assert.strictEqual(big.rows.length, 10); assert.ok(big.more >= 40);
  assert.ok(!/\u202e/.test(L.memEditDiff('a', 'a\n\u202e악성').rows.map((x) => x.s).join('')), '줄은 무해화한다');
  const huge = L.memEditDiff(Array(500).fill('a').join('\n'), Array(500).fill('b').join('\n'), 5000);
  assert.strictEqual(huge.rows.length, 1000);
});
t('memories:edit/undo: 보낸 창 확인, slug 는 목록과 대조, 스크립트는 고정 argv, 한 번에 하나, 렌더러는 textContent 만', () => {
  const src = srcText('main.js'); const h = src.slice(src.indexOf('// @MX:ANCHOR [mem-edit-ipc]'), src.indexOf("// 기억의 출처 'url:' 항목을"));
  assert.ok(h.length > 0, 'mem-edit 처리기를 찾는다');
  assert.ok(/ipcMain\.handle\('memories:edit', \(e, slug, text\) => \{\s*if \(!SYS\.fromMain\(e\)/.test(h));
  assert.ok(/ipcMain\.handle\('memories:undo', \(e, slug\) => \(SYS\.fromMain\(e\)/.test(h));
  assert.ok(h.includes("cur.items.some((m) => m.slug === slug)"), 'slug 는 main 의 기억 목록에 있어야 한다');
  assert.ok(h.includes("/^[a-z0-9][a-z0-9_-]{0,79}$/"), 'slug 이름 규칙');
  assert.ok(h.includes("spawn(require('./platform').bashBin() || '/bin/bash', [path.join(ROOT, 'scripts', o.script || 'mem-edit.sh'), mode, f]"), '셸 문자열 없이 고정 argv');
  assert.ok(h.includes('if (memEditBusy) return'), '한 번에 하나');
  assert.ok(h.includes('t.length > 2000'), '지시 길이 상한');
  const pre = srcText('preload.js');
  assert.ok(pre.includes("editMemory: (slug, text) => ipcRenderer.invoke('memories:edit'") && pre.includes("undoMemoryEdit: (slug) => ipcRenderer.invoke('memories:undo'"));
  const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  const ui = mv.slice(mv.indexOf('// @MX:ANCHOR [mem-edit-ui]'), mv.indexOf('// ---- 선택 ----'));
  assert.ok(ui.length > 0 && !/innerHTML|insertAdjacentHTML/.test(ui), '결과는 textContent(el)로만 그린다');
  for (const k of ['mem.editable', 'mem.edit.ph', 'mem.edit.go', 'mem.edit.running', 'mem.edit.hint', 'mem.edit.done', 'mem.edit.none', 'mem.edit.failed', 'mem.edit.undo', 'mem.edit.more', 'mem.edit.diff', 'mem.edit.busy', 'mem.edit.gone', 'mem.edit.timeout', 'mem.edit.fail', 'mem.edit.noUndo', 'mem.edit.undone', 'mem.edit.tooLong', 'mem.edit.undoneSt', 'mem.edit.answer']) {
    for (const lang of ['ko', 'en']) assert.ok(I.t(lang, k) && I.t(lang, k) !== k, `${lang} ${k}`);
  }
});
t('memories:open-url: 보낸 창·길이·https·main 이 가진 기억 목록의 출처를 모두 확인한 뒤에만 연다', () => {
  const src = srcText('main.js'); const h = src.slice(src.indexOf("ipcMain.handle('memories:open-url'"), src.indexOf("ipcMain.handle('projects:detail'"));
  assert.ok(h.length > 0 && h.length < 1500, 'open-url 처리기를 찾는다');
  assert.ok(/if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\) \|\| typeof src !== 'string' \|\| src\.length > 200\) return false;/.test(h), '보낸 창·형식·길이 거부');
  assert.ok(/const url = L\.memSourceUrl\(src\);\s*if \(!url\) return false;/.test(h), 'https 만');
  assert.ok(/memListCache\.get\(\)/.test(h) && /okf\.sources\.includes\(src\)/.test(h) && /if \(!known\) return false;/.test(h), '목록에 없는 출처 거부');
  assert.ok(h.indexOf('if (!known) return false;') < h.indexOf('shell.openExternal(url)'), '확인을 모두 마친 뒤에 연다');
});
t('memSourceUrl: https 만 열 수 있고 buildMemoryModel 이 okf 를 싣는다', () => {
  assert.strictEqual(L.memSourceUrl('url:https://example.com/a'), 'https://example.com/a');
  for (const bad of ['url:http://example.com', 'url:javascript:alert(1)', 'url:https://u:p@example.com/', 'url:https://u@example.com/', 'pr:12', 'url:', 42, null]) assert.strictEqual(L.memSourceUrl(bad), '');
  const f = L.parseMemoryFile(okfFile(['verified: user@2026-12-02', 'sources: [url:https://example.com/a]']), 'x', 0);
  const it = L.buildMemoryModel([f])[0];
  assert.strictEqual(it.okf.verified, 'user@2026-12-02'); assert.deepStrictEqual(it.okf.sources, ['url:https://example.com/a']);
  assert.deepStrictEqual(L.buildMemoryModel([{ ...f, okf: undefined }])[0].okf, OKF_EMPTY);
});
t('memSourceUrl: 이 맥·사설망 호스트와 비밀값 질의가 든 주소는 열지 않는다', () => {
  for (const h of ['localhost', 'LOCALHOST.', 'a.localhost', 'printer.local', '127.0.0.1', '0x7f.1', '2130706433', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', '[::]', '[fd00::1]', '[fc00::1]', '[fe80::1]', '[::ffff:127.0.0.1]', '[::ffff:10.0.0.1]', '[::ffff:7f00:1]', 'x.localhost..', 'localhost..', 'printer.local.', '[fec0::1]', '[64:ff9b::7f00:1]', '[2002:7f00:1::]']) assert.strictEqual(L.memSourceUrl('url:https://' + h + '/a'), '', h);
  for (const h of ['172.32.0.1', '8.8.8.8', '[2001:db8::1]', 'example.local.com']) assert.notStrictEqual(L.memSourceUrl('url:https://' + h + '/a'), '', h);
  for (const q of ['?api_key=1', '?x=1&token=2', '#access_token=x', ';sig=abc', '?Password=1', '?client_secret=x', '?to%6Ben=1', '?q=x%26token=1', '?a=%E0%A4%A']) assert.strictEqual(L.memSourceUrl('url:https://example.com/a' + q), '', q); // memmeta.py _URL_SECRET_Q_RE 와 같다
  assert.strictEqual(L.memSourceUrl('url:https://example.com/a?page=2'), 'https://example.com/a?page=2');
});
t('parseMemoryFile: 무해화로 바뀌는 출처 항목(bidi·보이지 않는 문자)은 버리고 나머지는 둔다', () => {
  assert.deepStrictEqual(okfOf(['sources: [url:https://exa\u202emple.com/a, pr:1]']).sources, ['pr:1']); // 보이는 주소와 여는 주소가 달라진다
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u200b, pr:2]']).sources, ['pr:2']);
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u2066x]']).sources, []);
  assert.deepStrictEqual(okfOf(['sources: [url:https://a.com/x\ufeffy, pr:2]']).sources, ['pr:2']); // 특수 공백도 그 항목만 버린다
  assert.deepStrictEqual(okfOf(['sources: [pr:1\u00a0x, bogus:2]']).sources, []); // 남은 항목이 틀리면 목록 전체가 빈 값
  assert.deepStrictEqual(okfOf(['sources: [pr:1, url:https://example.com/a]']).sources, ['pr:1', 'url:https://example.com/a']);
});
t('parseMemoryFile: 같은 키의 첫 값이 틀리고 둘째 값이 맞아도 빈 값(검증됨으로 보이지 않는다)', () => {
  assert.strictEqual(okfOf(['verified: bad', 'verified: user@2026-12-02']).verified, '');
  assert.strictEqual(okfOf(['status: archived', 'status: deprecated']).status, '');
});
t('기억 보기: 신뢰·상태 문구 키가 두 언어에 있고 화면이 쓴다', () => {
  for (const lg of I.LANGS) for (const k of ['mem.trust.none', 'mem.trust.check', 'mem.trust.user', 'mem.fresh.ok', 'mem.fresh.stale', 'mem.fresh.deprecated', 'mem.sec.sources', 'mem.sec.trust', 'mem.sec.state', 'mem.staleAfter', 'mem.hideDep']) assert.notStrictEqual(I.t(lg, k, { date: 'd' }), k, lg + ' ' + k);
  const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/Lib\.memvLine\(s, 200\)/.test(mv) && /openMemorySource/.test(mv) && /id="mv-hidedep"[^>]* checked/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8')));
});
t('parseMemoryFile: 제어·bidi 제거와 길이 상한', () => {
  const f = L.parseMemoryFile('---\nname: "N‮am\u0007e' + 'x'.repeat(200) + '"\n---\nline​1\x1b[31m\n' + 'y'.repeat(9000), 'a', 1);
  assert.ok(!/[‮\u0007​\u001b]/.test(f.name + f.body)); assert.ok([...f.name].length <= 80); assert.ok([...f.body].length <= 6000);
  assert.ok(f.body.startsWith('line1'));
  const many = '---\nname: n\n---\n' + Array.from({ length: 100 }, (_, i) => '[[t' + i + ']]').join(' ');
  assert.strictEqual(L.parseMemoryFile(many, 'n', 1).links.length, 40);
});
const mk = (slug, name, tags, links) => ({ slug, name, description: '', type: 'user', tags, body: '', links, modified: 1 });
t('buildMemoryModel: 없는 대상·자기 링크·중복 제거, 들어오는 링크', () => {
  const m = L.buildMemoryModel([mk('a', 'Alpha', [], ['b', 'a', 'zzz', 'b', 'gamma name']), mk('b', 'Beta', [], ['a']), mk('c', 'Gamma Name', [], [])]);
  assert.deepStrictEqual(m[0].out, ['m1', 'm2']); assert.deepStrictEqual(m[0].in, ['m1']); assert.deepStrictEqual(m[1].in, ['m0']); assert.deepStrictEqual(m[2].in, ['m0']);
  assert.strictEqual(m[1].id, 'm1');
});
ta('readMemoryFiles: 심볼릭 링크·큰 파일·MEMORY.md·개수·합계 상한(비동기)', async () => {
  const d = path.join(tmp, 'memv'); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'ok-one.md'), mfile('One', {}, 'body')); fs.writeFileSync(path.join(d, 'MEMORY.md'), '- index');
  fs.writeFileSync(path.join(d, 'big.md'), mfile('Big', {}, 'z'.repeat(70000)));
  fs.writeFileSync(path.join(tmp, 'outside.md'), mfile('Out', {})); fs.symlinkSync(path.join(tmp, 'outside.md'), path.join(d, 'link.md'));
  fs.writeFileSync(path.join(d, 'no-fm.md'), 'just text');
  const p0 = L.readMemoryFiles(d); assert.ok(p0 && typeof p0.then === 'function'); // 비동기
  const r = await p0;
  assert.deepStrictEqual(r.items.map((x) => x.name), ['One']); assert.strictEqual(r.skipped, 3); assert.ok(r.items[0].modified > 0);
  fs.writeFileSync(path.join(d, 'ok-two.md'), mfile('Two', {})); fs.writeFileSync(path.join(d, 'ok-three.md'), mfile('Three', {}));
  assert.strictEqual((await L.readMemoryFiles(d, { files: 2 })).items.length, 2);
  assert.strictEqual((await L.readMemoryFiles(d, { totalBytes: 120 })).items.length, 1);
  const dl = path.join(tmp, 'memv-link'); fs.symlinkSync(d, dl);
  assert.deepStrictEqual(await L.readMemoryFiles(dl), { items: [], skipped: 0 }); // 폴더 링크는 따라가지 않는다
  assert.deepStrictEqual(await L.readMemoryFiles(path.join(tmp, 'none')), { items: [], skipped: 0 });
  assert.strictEqual(L.MEMV_FILES_MAX, 500);
});
ta('readMemoryFiles: 하드링크·위 폴더 링크·이름 규칙·폴더 훑기 상한', async () => {
  const real = path.join(tmp, 'memv2-real'); const d = path.join(real, 'memory'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'solo.md'), mfile('Solo', {})); fs.writeFileSync(path.join(tmp, 'hl-src.md'), mfile('Hard', {}));
  fs.linkSync(path.join(tmp, 'hl-src.md'), path.join(d, 'hard.md')); // nlink 2
  fs.writeFileSync(path.join(d, 'Bad Name.md'), mfile('Bad', {})); fs.writeFileSync(path.join(d, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(d, 'under_score.md'), mfile('Under', {}));
  const r = await L.readMemoryFiles(d);
  assert.deepStrictEqual(r.items.map((x) => x.name).sort(), ['Solo', 'Under']); assert.strictEqual(r.skipped, 2); // hard.md, Bad Name.md (notes.txt 는 세지 않는다)
  assert.deepStrictEqual(L.readMemoryMetas(d).map((x) => x.name).sort(), ['Solo', 'Under']); // 옛 읽기도 같은 이름 규칙·하드링크 거부
  const plink = path.join(tmp, 'memv2-plink'); fs.symlinkSync(real, plink); // 프로젝트 폴더가 링크
  assert.deepStrictEqual(await L.readMemoryFiles(path.join(plink, 'memory')), { items: [], skipped: 0 });
  assert.deepStrictEqual(L.readMemoryMetas(path.join(plink, 'memory')), []);
  const lim = await L.readMemoryFiles(d, { scanMax: 2 }); assert.ok(lim.items.length <= 2 && lim.skipped >= 1); // 훑기 상한을 넘으면 건너뜀으로 센다
  assert.ok(L.MEM_FILE_RE.test('a_b-c.md') && !L.MEM_FILE_RE.test('A.md') && !L.MEM_FILE_RE.test('_a.md') && !L.MEM_FILE_RE.test('a'.repeat(81) + '.md'));
});
const SP = ' '.repeat(60000);
t('기억 파싱: 공백 6만 개 줄에서도 선형(ReDoS 회귀)', () => {
  const body = '---\nname: A' + SP + 'b\ndescription:' + SP + 'd\nmetadata:\n  tags:' + SP + '\n  - ' + SP + 'x\n  type:' + SP + 'user\n---\n' + SP + 'tail' + SP + '\n[[a]]' + SP;
  let t0 = process.hrtime.bigint(); const f = L.parseMemoryFile(body, 'a', 1); let ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(f && ms < 50, 'parseMemoryFile ' + ms); console.log('     60k 공백 줄 parseMemoryFile: ' + ms.toFixed(2) + 'ms');
  t0 = process.hrtime.bigint(); const m = L.parseMemoryMeta(body); ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(m && ms < 50, 'parseMemoryMeta ' + ms); console.log('     60k 공백 줄 parseMemoryMeta: ' + ms.toFixed(2) + 'ms');
  for (const bad of ['---\nname:' + SP + '\n---\n', '---\n' + SP + 'x\n---\n', '---\n- ' + SP + '\n---' + SP]) {
    t0 = process.hrtime.bigint(); L.parseMemoryFile(bad, 'a', 1); L.parseMemoryMeta(bad); assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 50);
  }
  assert.ok([...f.name].length <= 80 && f.name.startsWith('A'));
});
t('기억 파싱: CRLF·BOM·단독 CR·중복 tags·__proto__ 태그', () => {
  const crlf = L.parseMemoryFile('---\r\nname: Win\r\ndescription: d\r\ntags: [x, y]\r\n---\r\nline1\r\nline2\r\n', 'w', 1);
  assert.strictEqual(crlf.name, 'Win'); assert.deepStrictEqual(crlf.tags, ['x', 'y']); assert.strictEqual(crlf.body, 'line1\nline2');
  const bom = L.parseMemoryFile('\uFEFF---\nname: Bom\n---\nb', 'b', 1); assert.strictEqual(bom.name, 'Bom');
  assert.strictEqual(L.parseMemoryMeta('\uFEFF---\nname: Bom\n---\nb').name, 'Bom');
  const cr = L.parseMemoryFile('---\rname: Old\rtags: [q]\r---\rbody here', 'c', 1); assert.strictEqual(cr.name, 'Old'); assert.deepStrictEqual(cr.tags, ['q']); assert.strictEqual(cr.body, 'body here');
  const dup = L.parseMemoryFile('---\nname: D\ntags: [a, b]\nmetadata:\n  tags: [b, c]\ntags:\n  - d\n---\n', 'd', 1);
  assert.deepStrictEqual(dup.tags, ['a', 'b', 'c', 'd']);
  const pr = L.parseMemoryFile('---\nname: P\ntags: [__proto__, constructor, toString]\n---\n', 'p', 1);
  assert.deepStrictEqual(pr.tags, ['__proto__', 'constructor', 'toString']);
  const q = L.parseMemoryFile('---\nname: Q\ntags: [__proto__]\n---\n', 'q', 1);
  const items = L.buildMemoryModel([pr, q]); const edges = L.buildMemoryGraph(items);
  assert.deepStrictEqual(edges.map((e) => e.tag), ['__proto__']); assert.deepStrictEqual(L.filterMemories(items, '', '__proto__'), ['m0', 'm1']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.getPrototypeOf(items[0].tags), Array.prototype);
});
t('기억 표시 문구: title_/description_(ko|en) 파싱·상한·정리·한쪽만 있는 경우', () => {
  const full = L.parseMemoryFile('---\nname: some-slug\ndescription: top line\nmetadata:\n  type: feedback\n  tags: [a, b]\n  title_ko: 한국어 제목\n  title_en: English title\n  description_ko: 한 줄 설명\n  description_en: One-line description\n---\nbody', 'some-slug', 1);
  assert.deepStrictEqual(full.titles, { ko: '한국어 제목', en: 'English title' }); assert.deepStrictEqual(full.descs, { ko: '한 줄 설명', en: 'One-line description' });
  assert.strictEqual(full.name, 'some-slug'); assert.strictEqual(full.description, 'top line'); assert.deepStrictEqual(full.tags, ['a', 'b']); assert.strictEqual(full.type, 'feedback'); // 기존 키는 그대로
  const none = L.parseMemoryFile('---\nname: old\ndescription: d\n---\nb', 'old', 1); // 옛 파일
  assert.deepStrictEqual(none.titles, { ko: '', en: '' }); assert.deepStrictEqual(none.descs, { ko: '', en: '' });
  const q = L.parseMemoryFile('---\nname: q\nmetadata:\n  title_ko: "따옴표 \\"제목\\""\n  title_en: \'It\'\'s a title\'\n---\n', 'q', 1);
  assert.strictEqual(q.titles.ko, '따옴표 "제목"'); assert.strictEqual(q.titles.en, "It's a title");
  const long = L.parseMemoryFile('---\nname: l\nmetadata:\n  title_ko: ' + '가'.repeat(200) + '\n  description_en: ' + 'x'.repeat(1000) + '\n---\n', 'l', 1);
  assert.strictEqual([...long.titles.ko].length, 60); assert.strictEqual([...long.descs.en].length, 240);
  const ctl = L.parseMemoryFile('---\nname: c\nmetadata:\n  title_en: a\u0007b‮c​d\te  f\n  description_ko: \u0000제목\u001b[31m\n---\n', 'c', 1);
  assert.strictEqual(ctl.titles.en, 'abcd e f'); assert.ok(!/[\u0000-\u0008\u001b‮​]/.test(ctl.descs.ko)); // 제어·bidi·보이지 않는 글자는 지운다
  const one = L.parseMemoryFile('---\nname: o\ndescription: top\nmetadata:\n  title_en: Only English\n---\n', 'o', 1);
  assert.deepStrictEqual(one.titles, { ko: '', en: 'Only English' });
  const koOnly = L.parseMemoryFile('---\nname: d\ndescription: top\nmetadata:\n  description_ko: 하나\n---\n', 'd', 1); assert.strictEqual(koOnly.description, 'top'); assert.strictEqual(koOnly.descs.ko, '하나'); // description_ko 는 최상위 description 과 섞이지 않는다
  const items = L.buildMemoryModel([full, none, one]);
  assert.deepStrictEqual(items[0].titles, { ko: '한국어 제목', en: 'English title' }); assert.deepStrictEqual(items[1].descs, { ko: '', en: '' });
});
t('기억 표시 문구: scripts/maru_ui.py 파서와 같은 글·같은 기대값(중복 키·블록 스칼라·따옴표·CRLF·상한)', () => {
  // 같은 입력이 maru_ui.py --selftest 에도 있다: 두 파서가 어긋나면 한쪽이 먼저 깨진다
  const xfm = '---\nname: x-slug\ndescription: "He said \\"hi\\" and left"\nmetadata:\n  type: feedback\n  title_ko: |\n  title_ko: 두번째 한국어\n  title_ko: 세번째\n  title_en: \'It\'\'s fine\'\n  title_en: ignored\n  description_ko: >-\n  description_en: One line\n---\nbody\n';
  for (const text of [xfm, xfm.replace(/\n/g, '\r\n')]) {
    const f = L.parseMemoryFile(text, 'x-slug', 1);
    assert.strictEqual(f.description, 'He said "hi" and left'); assert.deepStrictEqual(f.titles, { ko: '두번째 한국어', en: "It's fine" }); assert.deepStrictEqual(f.descs, { ko: '', en: 'One line' }); assert.strictEqual(f.name, 'x-slug');
    const mm = L.parseMemoryMeta(text); assert.strictEqual(mm.titles.ko, '두번째 한국어'); assert.strictEqual(mm.titles.en, "It's fine"); assert.strictEqual(mm.descs.ko, '');
  }
  const cap = L.parseMemoryFile('---\nname: long\nmetadata:\n  title_en: ' + 'a'.repeat(61) + '\n  description_en: ' + 'b'.repeat(241) + '\n---\n', 'long', 1);
  assert.strictEqual(cap.titles.en.length, 60); assert.strictEqual(cap.descs.en.length, 240);
  const dupKeys = L.parseMemoryFile('---\nname: k\nmetadata:\n  title_en: First\n  title_en: Second\n  description_ko:\n  description_ko: 둘째\n---\n', 'k', 1);
  assert.strictEqual(dupKeys.titles.en, 'First'); assert.strictEqual(dupKeys.descs.ko, '둘째'); // 비어 있지 않은 첫 값
});
t('memoryDisplay: 언어별 제목·설명과 되돌아가기 / 검색은 두 언어 모두', () => {
  const m = { slug: 'my-slug', name: 'my-slug', description: 'top', titles: { ko: '한국어 제목', en: 'English title' }, descs: { ko: '한국어 설명', en: 'English desc' }, tags: ['t'], body: 'Body Text' };
  assert.deepStrictEqual(L.memoryDisplay(m, 'ko'), { title: '한국어 제목', description: '한국어 설명' });
  assert.deepStrictEqual(L.memoryDisplay(m, 'en'), { title: 'English title', description: 'English desc' });
  const onlyEn = { ...m, titles: { ko: '', en: 'English title' }, descs: { ko: '', en: 'English desc' } };
  assert.deepStrictEqual(L.memoryDisplay(onlyEn, 'ko'), { title: 'English title', description: 'top' }); // 제목은 다른 언어, 설명은 최상위 설명
  const bare = { slug: 'my-slug', name: 'my-slug', description: '', titles: { ko: '', en: '' }, descs: { ko: '', en: 'English desc' } };
  assert.deepStrictEqual(L.memoryDisplay(bare, 'ko'), { title: 'my-slug', description: 'English desc' });
  assert.deepStrictEqual(L.memoryDisplay({ slug: 's', name: 's', description: 'd' }, 'en'), { title: 's', description: 'd' }); // 옛 항목(titles 없음)
  assert.deepStrictEqual(L.memoryDisplay(null, 'en'), { title: '', description: '' }); assert.strictEqual(L.memoryDisplay(m, 'fr').title, '한국어 제목');
  const txt = L.memorySearchText(m);
  for (const w of ['한국어 제목', 'english title', '한국어 설명', 'english desc', 'my-slug', 'body text', 'top']) assert.ok(txt.includes(w.toLowerCase()), w);
  const items = [{ ...m, id: 'm0' }, { slug: 'x', name: 'x', description: 'zzz', titles: { ko: '', en: '' }, descs: { ko: '', en: '' }, tags: [], body: '', id: 'm1' }];
  assert.deepStrictEqual(L.filterMemories(items, '제목'), ['m0']); assert.deepStrictEqual(L.filterMemories(items, 'English TITLE'), ['m0']); assert.deepStrictEqual(L.filterMemories(items, 'zzz'), ['m1']);
});
t('기억 파싱: YAML 블록 스칼라(>, |)는 빈 값', () => {
  for (const mark of ['>', '|', '>-', '|+', '>2']) {
    const f = L.parseMemoryFile('---\nname: B\ndescription: ' + mark + '\n  folded text\n---\nx', 'b', 1);
    assert.strictEqual(f.description, '', mark);
    assert.strictEqual(L.parseMemoryMeta('---\nname: B\ndescription: ' + mark + '\n  folded\n---\n').description, '', mark);
  }
  assert.strictEqual(L.parseMemoryFile('---\nname: >\n---\n', 'slug-name', 1).name, 'slug-name'); // 이름이 블록 표지면 slug
  assert.strictEqual(L.parseMemoryFile('---\nname: B\ndescription: a > b\n---\n', 'b', 1).description, 'a > b'); // 일반 글자는 그대로
});
const gItems = () => L.buildMemoryModel([
  mk('a', 'A', ['t1', 'big'], ['b']), mk('b', 'B', ['t1'], ['a']), mk('c', 'C', ['t1', 'big'], ['a']), mk('d', 'D', ['big'], []),
  ...Array.from({ length: 10 }, (_, i) => mk('x' + i, 'X' + i, ['big', 'solo'], [])),
]);
t('buildMemoryGraph: 양방향 링크는 선 하나, 링크가 있는 쌍은 태그 선 없음, 큰 태그는 선 없음', () => {
  const it = gItems(); const e = L.buildMemoryGraph(it);
  assert.strictEqual(e.filter((x) => x.kind === 'link').length, 2); // a-b(양방향 하나), c-a
  const tagE = e.filter((x) => x.kind === 'tag');
  assert.ok(tagE.every((x) => x.tag === 't1')); // 'big'(13명)·'solo'(10명)는 상한을 넘어 선이 없다. t1 의 a-b 는 링크가 이미 있다
  assert.deepStrictEqual(tagE.map((x) => [x.a, x.b]), [[1, 2]]);
  assert.ok(e.every((x) => x.a < x.b)); assert.strictEqual(new Set(e.map((x) => x.a + ',' + x.b)).size, e.length);
});
t('buildMemoryGraph: 전체·태그 선 상한', () => {
  const many = L.buildMemoryModel(Array.from({ length: 60 }, (_, i) => mk('n' + i, 'N' + i, ['g' + (i % 30)], [])));
  assert.strictEqual(L.buildMemoryGraph(many, { tagEdgesMax: 5 }).length, 5);
  assert.strictEqual(L.buildMemoryGraph(many, { edgesMax: 3 }).length, 3);
});
t('layoutGraph: 같은 입력이면 같은 좌표, 유한수, 범위 안', () => {
  const it = gItems(); const e = L.buildMemoryGraph(it);
  const a = L.layoutGraph(it.length, e, { width: 800, height: 500, pad: 30 }); const b = L.layoutGraph(it.length, e, { width: 800, height: 500, pad: 30 });
  assert.deepStrictEqual(a, b); assert.strictEqual(a.length, it.length);
  for (const p of a) { assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y)); assert.ok(p.x >= 30 && p.x <= 770 && p.y >= 30 && p.y <= 470); }
  assert.notDeepStrictEqual(L.layoutGraph(it.length, e, { seed: 7 }), L.layoutGraph(it.length, e, { seed: 8 }));
  assert.deepStrictEqual(L.layoutGraph(0, []), []); assert.deepStrictEqual(L.layoutGraph(1, []), [{ x: 500, y: 350 }]);
  const big = Array.from({ length: 300 }, (_, i) => ({ id: 'm' + i, tags: [], out: i ? ['m' + (i >> 1)] : [] }));
  const t0 = Date.now(); const pb = L.layoutGraph(300, L.buildMemoryGraph(big)); assert.ok(Date.now() - t0 < 800, '300 nodes ' + (Date.now() - t0) + 'ms'); assert.ok(pb.every((p) => Number.isFinite(p.x)));
});
const spread = (n, tree) => L.buildMemoryModel(Array.from({ length: n }, (_, i) => ({ ...mk('n' + i, 'N' + i, ['g' + (i % 6), 'g' + ((i * 5) % 6)], tree ? (i ? ['n' + (i >> 1)] : []) : (i % 3 === 0 && i + 1 < n ? ['n' + (i + 1)] : [])) })));
t('layoutGraph: 칸을 채운다(1000x500·1000x1500, 25·120개: 두 축 모두 75% 이상)', () => {
  for (const [W, H] of [[1000, 500], [1000, 1500]]) for (const n of [25, 120]) for (const tree of [true, false]) {
    const it = spread(n, tree); const p = L.layoutGraph(n, L.buildMemoryGraph(it), { width: W, height: H });
    const xs = p.map((q) => q.x); const ys = p.map((q) => q.y);
    const cx = (Math.max(...xs) - Math.min(...xs)) / W; const cy = (Math.max(...ys) - Math.min(...ys)) / H;
    assert.ok(cx >= 0.75 && cy >= 0.75, W + 'x' + H + ' n=' + n + ' cover ' + cx.toFixed(2) + ',' + cy.toFixed(2));
    assert.deepStrictEqual(p, L.layoutGraph(n, L.buildMemoryGraph(it), { width: W, height: H })); // 결정적
  }
});
t('simulateGraph/fitGraph: 크기가 바뀌어도 원시 좌표는 그대로, 맞추기만 다시, 일그러짐 비 상한', () => {
  const it = spread(30, true); const e = L.buildMemoryGraph(it);
  const raw = L.simulateGraph(30, e, { width: 1000, height: 600 }); const copy = JSON.parse(JSON.stringify(raw));
  const f1 = L.fitGraph(raw, { width: 1000, height: 600 }); const f2 = L.fitGraph(raw, { width: 1000, height: 1400 });
  assert.deepStrictEqual(raw, copy); assert.notDeepStrictEqual(f1, f2); assert.deepStrictEqual(L.fitGraph(raw, { width: 1000, height: 600 }), f1);
  const sc = (f, a, b) => Math.abs(f[a].x - f[b].x) > 1e-9 && Math.abs(f[a].y - f[b].y) > 1e-9 ? Math.abs((f[a].x - f[b].x) / (raw[a].x - raw[b].x)) / Math.abs((f[a].y - f[b].y) / (raw[a].y - raw[b].y)) : 1;
  for (const [a, b] of [[0, 5], [1, 20], [3, 29]]) for (const f of [f1, f2]) { const r = sc(f, a, b); assert.ok(r <= 2.5001 && r >= 1 / 2.5001 || f.some((q) => q.x <= 40.01 || q.x >= 959.99 || q.y <= 40.01), 'ratio ' + r); }
  assert.strictEqual(L.layoutGraph(30, e, { width: 1000, height: 600 }).length, 30);
});
t('layoutGraph: 노드 2~3개는 양 끝 가장자리로 날아가지 않는다', () => {
  for (const n of [2, 3]) {
    const p = L.layoutGraph(n, n === 2 ? [{ a: 0, b: 1, kind: 'link' }] : [{ a: 0, b: 1, kind: 'link' }, { a: 1, b: 2, kind: 'link' }], { width: 1000, height: 500, pad: 40 });
    const xs = p.map((q) => q.x); const ys = p.map((q) => q.y);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 0.5 * 920 + 1e-6 && Math.max(...ys) - Math.min(...ys) <= 0.5 * 420 + 1e-6);
    assert.ok(p.every((q) => q.x > 200 && q.x < 800));
  }
});
t('filterMemories: 이름·설명·태그·본문, 대소문자 무시, 태그 필터', () => {
  const it = L.buildMemoryModel([{ ...mk('a', 'Apple Pie', ['fruit'], []), description: 'Sweet', body: 'bake slowly' }, { ...mk('b', 'Beta', ['Veg'], []), body: 'RAW carrots' }]);
  assert.deepStrictEqual(L.filterMemories(it, ''), ['m0', 'm1']); assert.deepStrictEqual(L.filterMemories(it, 'apple'), ['m0']);
  assert.deepStrictEqual(L.filterMemories(it, 'SWEET'), ['m0']); assert.deepStrictEqual(L.filterMemories(it, 'veg'), ['m1']);
  assert.deepStrictEqual(L.filterMemories(it, 'carrots'), ['m1']); assert.deepStrictEqual(L.filterMemories(it, 'nothing'), []);
  assert.deepStrictEqual(L.filterMemories(it, '', 'VEG'), ['m1']); assert.deepStrictEqual(L.filterMemories(it, 'apple', 'veg'), []);
  assert.deepStrictEqual(L.filterMemories(null, 'x'), []);
});
t('기억 보기 IPC 는 보낸 창을 확인하고 렌더러는 innerHTML 을 쓰지 않는다', () => {
  const main = srcText('main.js'); const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/ipcMain\.handle\('memories:list', \(e\) => \{\s*if \(!(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?fromMain\(e\)\) return null;/.test(main));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(mv));
});
t('memview.js 정적 검사: HTML 문자열·href·자료로 만든 style 없음', () => {
  const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(mv));
  assert.ok(!/setAttribute\(\s*['"](xlink:)?href|xlink:href|\.href\s*=|\.src\s*=/.test(mv));
  assert.ok(!/setAttribute\(\s*['"]style|cssText|style\s*=/.test(mv.replace(/\.style\.(left|top)\s*=/g, ''))); // 쓰는 style 은 계산한 좌표(숫자)뿐
  assert.ok(!/\.style\.(?!left|top)/.test(mv));
  assert.ok(!/mv-hull-o/.test(mv) && !/mv-hull-o/.test(fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8')));
});
t('기억 보기: 접근성·Esc·검색 최적화·캐시 정적 검사', () => {
  const rd = srcText('renderer/renderer.js'); const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8'); const main = srcText('main.js');
  assert.ok(!/role="list"/.test(html.split('id="mem-view"')[1].split('</section>')[0]) && !/'listitem'/.test(mv)); // 목록 역할 + h3 / button listitem 구조를 쓰지 않는다
  assert.ok(/id="mv-hint"/.test(html) && /T\('mem\.graph\.hint'\)/.test(mv));
  assert.ok(/memView\.clearSearch\(\)/.test(rd) && /document\.activeElement === \$\('mv-q'\)/.test(rd));
  assert.ok(/setTag\(''\)/.test(mv.split('function select(')[1].split('function setTag')[0])); // 링크로 이동해 필터를 풀 때 태그 <select> 도 되돌린다
  assert.ok(/SEARCH_DEBOUNCE_MS/.test(mv) && /Lib\.memorySearchText/.test(mv) && /Lib\.filterMemories\(items, query, tag, texts\)/.test(mv));
  assert.ok(/Lib\.fitGraph\(graph\.raw/.test(mv) && !/simulateGraph/.test(mv.split('function refit')[1].split('function setMode')[0]));
  assert.ok(/L\.MEMV_CACHE_TTL_MS/.test(main) && L.MEMV_CACHE_TTL_MS >= 20000);
});
t('기억 그래프 움직임: 떠다니는 오프셋은 결정적·유계·연속', () => {
  const a = L.graphDrift(3, 12345, 6); const b = L.graphDrift(3, 12345, 6);
  assert.deepStrictEqual(a, b); assert.notDeepStrictEqual(L.graphDrift(4, 12345, 6), a);
  assert.deepStrictEqual(L.graphDrift(3, 12345, 0), { x: 0, y: 0 }); assert.deepStrictEqual(L.graphDrift(3, NaN, 6), { x: 0, y: 0 });
  let maxStep = 0;
  for (let i = 0; i < 40; i++) for (let tMs = 0; tMs < 30000; tMs += 1) {
    if (tMs % 97) continue;
    const p = L.graphDrift(i, tMs, 6); assert.ok(Math.abs(p.x) <= 6 && Math.abs(p.y) <= 6 && Number.isFinite(p.x + p.y));
    const q = L.graphDrift(i, tMs + 1, 6); maxStep = Math.max(maxStep, Math.hypot(q.x - p.x, q.y - p.y));
  }
  assert.ok(maxStep < 0.02, 'continuous ' + maxStep); assert.ok(Math.abs(L.graphDrift(1, 1e9, 3).x) <= 3 && Math.abs(L.graphDrift(1, 1e9, 3).y) <= 3);
});
t('기억 그래프 움직임: 한 프레임 계산(수렴·고정·시간 상한·연결 당김)', () => {
  const anchors = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 150, y: 200 }];
  const edges = [{ a: 0, b: 1, kind: 'link' }, { a: 1, b: 2, kind: 'tag' }];
  const mk = () => anchors.map((p) => ({ x: p.x + 80, y: p.y - 60, vx: 0, vy: 0, pin: false }));
  const nodes = mk(); let r;
  for (let i = 0; i < 600; i++) r = L.graphStep(nodes, anchors, edges, { dtMs: 16, tMs: i * 16, amp: 0 });
  nodes.forEach((p, i) => { assert.ok(Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) < 0.01); });
  assert.ok(r.move < 0.01);
  const drifting = mk(); for (let i = 0; i < 300; i++) L.graphStep(drifting, anchors, edges, { dtMs: 16, tMs: i * 16 });
  drifting.forEach((p, i) => { assert.ok(Number.isFinite(p.x + p.y) && Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) < 6 * 1.5 + 3); });
  const pinned = mk(); pinned[0].pin = true; const px = pinned[0].x; const py = pinned[0].y;
  for (let i = 0; i < 50; i++) L.graphStep(pinned, anchors, edges, { dtMs: 16, tMs: i * 16, amp: 0 });
  assert.strictEqual(pinned[0].x, px); assert.strictEqual(pinned[0].y, py);
  const huge = mk(); const norm = mk(); L.graphStep(huge, anchors, edges, { dtMs: 60000, amp: 0 }); L.graphStep(norm, anchors, edges, { dtMs: 32, amp: 0 });
  assert.deepStrictEqual(huge, norm);
  const pull = anchors.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, pin: false })); pull[0].pin = true; pull[0].x = -200; // 끌려 늘어난 선은 이웃을 당긴다
  const before = pull[1].x; L.graphStep(pull, anchors, edges, { dtMs: 16, amp: 0 }); assert.ok(pull[1].x < before);
  const same = anchors.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, pin: false })); L.graphStep(same, anchors, edges, { dtMs: 16, amp: 0 }); assert.strictEqual(same[1].x, 200); // 늘어나지 않으면 힘 없음
});
t('기억 그래프 움직임: 이름 상자 분리(겹침 해소·수렴·고정·경계·결정적)', () => {
  const bx = [{ hw: 40, hh: 10, cy: 0 }, { hw: 40, hh: 10, cy: 0 }];
  const run = (anchors, boxes, o, iters) => { const nodes = anchors.map((a) => ({ x: a.x, y: a.y, vx: 0, vy: 0, pin: false })); let r; for (let i = 0; i < (iters || 800); i++) r = L.graphStep(nodes, anchors, [], { dtMs: 16, tMs: 0, amp: 0, boxes, spring: 3.5, damp: 7, ...(o || {}) }); return { nodes, r }; };
  const same = run([{ x: 200, y: 200 }, { x: 200, y: 200 }], bx);
  const ov = (n, b) => Math.max(0, b[0].hw + b[1].hw - Math.abs(n[1].x - n[0].x)) > 0 && Math.max(0, b[0].hh + b[1].hh - Math.abs(n[1].y - n[0].y)) > 0 ? Math.min(b[0].hw + b[1].hw - Math.abs(n[1].x - n[0].x), b[0].hh + b[1].hh - Math.abs(n[1].y - n[0].y)) : 0;
  assert.ok(ov(same.nodes, bx) < 2, '남은 겹침 ' + ov(same.nodes, bx)); assert.ok(same.r.move < 0.01); // 가라앉는다
  assert.ok(Math.abs(same.nodes[1].y - same.nodes[0].y) > 15);
  assert.deepStrictEqual(run([{ x: 200, y: 200 }, { x: 200, y: 200 }], bx).nodes, same.nodes); // 결정적
  const apart = run([{ x: 100, y: 100 }, { x: 300, y: 100 }], bx, null, 5); assert.deepStrictEqual(apart.nodes.map((p) => [p.x, p.y]), [[100, 100], [300, 100]]); // 겹치지 않으면 힘 없음
  const none = [{ x: 200, y: 200, vx: 0, vy: 0, pin: false }, { x: 200, y: 200, vx: 0, vy: 0, pin: false }]; L.graphStep(none, [{ x: 200, y: 200 }, { x: 200, y: 200 }], [], { dtMs: 16, amp: 0 }); assert.deepStrictEqual(none.map((p) => p.x), [200, 200]); // boxes 없으면 쌍 계산 없음
  const pn = [{ x: 200, y: 200, vx: 0, vy: 0, pin: true }, { x: 205, y: 200, vx: 0, vy: 0, pin: false }]; for (let i = 0; i < 300; i++) L.graphStep(pn, [{ x: 200, y: 200 }, { x: 205, y: 200 }], [], { dtMs: 16, amp: 0, boxes: bx, spring: 3.5, damp: 7 });
  assert.strictEqual(pn[0].x, 200); assert.strictEqual(pn[0].y, 200); assert.ok(Math.abs(pn[1].x - 200) > 20 || Math.abs(pn[1].y - 200) > 8); // 고정은 그대로, 상대가 밀려난다
  const bd = { x0: 0, x1: 300, y0: 50, y1: 250 };
  const wide = run([{ x: 5, y: 10 }, { x: 295, y: 400 }], [{ hw: 60, hh: 10, cy: 0 }, { hw: 20, hh: 10, cy: 0 }], { bounds: bd }, 600);
  assert.ok(wide.nodes[0].x >= 60 - 0.01 && wide.nodes[0].y >= 50 - 0.01 && wide.nodes[1].x <= 280 + 0.01 && wide.nodes[1].y <= 250 + 0.01); // 상자 가로가 칸 안, 세로는 중심 범위 안
  const fr = [{ x: -500, y: -500, vx: 0, vy: 0, pin: false, free: true }]; for (let i = 0; i < 100; i++) L.graphStep(fr, [{ x: -500, y: -500 }], [], { dtMs: 16, amp: 0, bounds: bd, boxes: [{ hw: 10, hh: 5 }] }); assert.strictEqual(fr[0].x, -500); // 끌어 놓은 노드는 경계 밖도 된다
  const many = Array.from({ length: 30 }, (_, i) => ({ x: 150 + (i % 5), y: 150 + (i % 3) })); const mb = many.map(() => ({ hw: 25, hh: 8, cy: 3 }));
  const cr = run(many, mb, { bounds: { x0: 0, x1: 300, y0: 20, y1: 280 }, repel: 0 }, 600); cr.nodes.forEach((p) => assert.ok(Number.isFinite(p.x + p.y) && p.x >= 25 - 0.01 && p.x <= 275 + 0.01 && p.y >= 20 - 0.01 && p.y <= 280 + 0.01));
});
t('기억 그래프 움직임: graphSettle 은 겹침을 풀고 칸 안에 퍼뜨린다(결정적)', () => {
  const anchors = Array.from({ length: 20 }, (_, i) => ({ x: 200 + (i % 5) * 6, y: 200 + Math.floor(i / 5) * 6 }));
  const boxes = anchors.map(() => ({ hw: 30, hh: 9, cy: 4 })); const bounds = { x0: 4, x1: 396, y0: 40, y1: 360 };
  const a = L.graphSettle(anchors, [{ a: 0, b: 1, kind: 'link' }], boxes, bounds); const b = L.graphSettle(anchors, [{ a: 0, b: 1, kind: 'link' }], boxes, bounds);
  assert.deepStrictEqual(a, b);
  let worst = 0; for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const ox = boxes[i].hw + boxes[j].hw - Math.abs(a[i].x - a[j].x); const oy = boxes[i].hh + boxes[j].hh - Math.abs(a[i].y - a[j].y); if (ox > 0 && oy > 0) worst = Math.max(worst, Math.min(ox, oy)); }
  assert.ok(worst < 4, '남은 겹침 ' + worst);
  a.forEach((p) => assert.ok(Number.isFinite(p.x + p.y) && p.x >= 30 - 0.01 && p.x <= 370 + 0.01 && p.y >= 40 - 0.01 && p.y <= 360 + 0.01));
  const spanX = Math.max(...a.map((p) => p.x)) - Math.min(...a.map((p) => p.x)); assert.ok(spanX > 60);
  const pinned = L.graphSettle(anchors, [], boxes, bounds, { pinned: new Set([0]) }); assert.deepStrictEqual(pinned[0], anchors[0]);
});
t('기억 그래프 움직임: 가속 상한·같은 자리 200개·큰 그래프 속도·이름 개수 규칙', () => {
  const nodes = Array.from({ length: 200 }, () => ({ x: 500, y: 350, vx: 0, vy: 0, pin: false })); const an = nodes.map(() => ({ x: 500, y: 350 })); const bx = nodes.map(() => ({ hw: 25, hh: 9, cy: 3 }));
  let mv = 1; for (let i = 0; i < 1500; i++) mv = L.graphStep(nodes, an, [], { dtMs: 16, amp: 0, boxes: bx, spring: 3.5, damp: 7, bounds: { x0: 0, x1: 1000, y0: 20, y1: 680 } }).move;
  assert.ok(mv < 0.01, '가라앉음 ' + mv); assert.ok(nodes.every((p) => Number.isFinite(p.x + p.y) && p.x >= 24.99 && p.x <= 975.01 && p.y >= 19.99 && p.y <= 680.01));
  let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const n = 500; const edges = []; for (let i = 1; i < n; i++) edges.push({ a: Math.floor(rnd() * i), b: i, kind: 'link' });
  const fit = L.fitGraph(L.simulateGraph(n, edges, { width: 1000, height: 1400 }), { width: 1000, height: 1400, pad: 46, padTop: 120, padBottom: 160 });
  const boxes = fit.map(() => ({ hw: 40 + rnd() * 40, hh: 14, cy: 10 })); const bounds = { x0: 4, x1: 996, y0: 120, y1: 1240 };
  const t0 = Date.now(); const out = L.graphSettle(fit, edges, boxes, bounds); const ms = Date.now() - t0;
  assert.ok(ms < 800, '500 nodes settle ' + ms + 'ms'); console.log('     graphSettle 500 노드: ' + ms + 'ms');
  assert.ok(out.every((p) => Number.isFinite(p.x + p.y))); assert.deepStrictEqual(L.graphSettle(fit, edges, boxes, bounds), out);
  assert.strictEqual(L.graphLabelCount(25, 0.6), 25); assert.strictEqual(L.graphLabelCount(40, 0.1), 40); assert.strictEqual(L.graphLabelCount(0, 1), 0);
  assert.strictEqual(L.graphLabelCount(500, 1), 40); assert.strictEqual(L.graphLabelCount(500, 2), 160); assert.strictEqual(L.graphLabelCount(500, 4), 500); assert.ok(L.graphLabelCount(500, 0.01) >= 1);
  let prevK = 0; for (let k = 0.5; k <= 8; k += 0.25) { const c = L.graphLabelCount(120, k); assert.ok(c >= prevK && c <= 120); prevK = c; }
  assert.deepStrictEqual(L.graphLabelOrder([1, 3, 3, 0, 5]), [4, 1, 2, 0, 3]); // 연결 많은 순, 같으면 번호 순
});
t('기억 그래프 움직임: 이름 투명도·보기 평활', () => {
  assert.strictEqual(L.graphLabelOpacity(0), 0); assert.strictEqual(L.graphLabelOpacity(6.5), 0); assert.strictEqual(L.graphLabelOpacity(8.5), 1); assert.strictEqual(L.graphLabelOpacity(40), 1); assert.strictEqual(L.graphLabelOpacity(NaN), 0);
  let prev = 0; for (let px = 6.5; px <= 8.5; px += 0.1) { const o = L.graphLabelOpacity(px); assert.ok(o >= prev && o >= 0 && o <= 1); prev = o; }
  assert.ok(Math.abs(L.graphLabelOpacity(7.5) - 0.5) < 1e-9);
  let v = { k: 1, tx: 0, ty: 0 }; const tg = { k: 4, tx: -300, ty: 50 }; let done = false;
  for (let i = 0; i < 40 && !done; i++) { const e = L.graphEaseView(v, tg, 16, 60); v = { k: e.k, tx: e.tx, ty: e.ty }; done = e.done; }
  assert.ok(done); assert.deepStrictEqual(v, tg);
  const half = L.graphEaseView({ k: 1, tx: 0, ty: 0 }, { k: 2, tx: 100, ty: 0 }, 16, 60); assert.ok(half.k > 1 && half.k < 2 && !half.done);
});
t('기억 보기: 그래프 루프·끌기 정리·크기 변경 비용·이름 크기(정적 검사)', () => {
  const mv = fs.readFileSync(path.join(APP_DIR, 'renderer', 'memview.js'), 'utf8');
  assert.ok(/Lib\.graphStep\(/.test(mv) && /Lib\.graphLabelOpacity\(/.test(mv) && /Lib\.graphEaseView\(/.test(mv) && /Lib\.graphLabelCount\(/.test(mv));
  assert.ok(/visibilitychange/.test(mv) && /cancelAnimationFrame/.test(mv) && !/innerHTML/.test(mv) && !/drawLabels/.test(mv));
  assert.ok(/stopLoop\(\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]));
  const frame = mv.split('function frame(')[1].split('function goView')[0];
  assert.ok(!/font-size/.test(frame) && !/getBoundingClientRect/.test(frame) && !/graphSettle|spread\(/.test(frame)); // 프레임마다 글자 크기·배치 재측정·퍼뜨리기를 하지 않는다
  assert.ok(/'font-size', String\(lfs\)/.test(mv) && /LABEL_PX \/ scale\(\)/.test(mv)); // 이름 글자 크기는 칸 배율에서 정한다
  assert.ok(/function wake\(\) \{ if \(!raf && needLoop\(\)\)/.test(mv)); // 루프는 하나만 돈다
  const refit = mv.split('function refit()')[1].split('function respread')[0];
  assert.ok(/setTimeout\(respread, SPREAD_DEBOUNCE_MS\)/.test(refit) && !/spread\(graph\.pos\)/.test(refit)); // 크기 변경 때는 퍼뜨리기를 미룬다
  assert.ok(/clearTimeout\(spreadT\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]));
  assert.ok(/function resetDrag\(\)/.test(mv) && /resetDrag\(\)/.test(mv.split('hide() {')[1].split('clearSearch')[0]) && /resetDrag\(\);/.test(mv.split('function buildSvg()')[1].split('const g = ensureGraph')[0]));
  assert.ok(/'lostpointercapture'/.test(mv) && /e\.buttons === 0/.test(mv));
  const rdr = srcText('renderer/renderer.js'); const mainSrc = srcText('main.js');
  assert.ok(/Lib\.memoryDisplay\(m, lang\)/.test(rdr.split("$('pd-mem')")[1].split('detailActions(d)')[0])); // 프로젝트 상세의 관련 기억도 화면 언어의 제목
  assert.ok(/uiLang: !app\.isPackaged && \(TEST_UI === 'memory' \|\| TEST_UI === 'memgraph'\) && I18N\.isLang\(process\.env\.MARU_APP_LANG\)/.test(mainSrc) && !/process\.env\.MARU_LANG/.test(mainSrc.split('uiLang:')[1].split('uiLangSwitch')[0])); // 개발 전용 언어는 기억 보기 시험 모드에서만
  assert.ok(/Lib\.memoryDisplay\(m, lang \? lang\(\) : 'ko'\)/.test(mv) && !/\bm\.name\b/.test(mv) && !/\bm\.description\b/.test(mv)); // 이름·설명은 화면 언어에 맞는 표시 문구로만 보인다
  assert.ok(/relabel\(\) \{[\s\S]*?textContent = cutName\(disp\(items\[i\]\)\.title, 30\)[\s\S]*?makeBoxes\(\)/.test(mv) && !/simulateGraph/.test(mv.split('relabel() {')[1].split('title: ()')[0])); // 언어를 바꾸면 이름·상자를 다시 만들되 배치는 다시 돌리지 않는다
  assert.ok(/addEventListener\('blur'/.test(mv) && /addEventListener\('focus'/.test(mv));
  assert.ok(/if \(!graph \|\| !svgBuilt\) return;\n      const next/.test(mv)); // sizeLabels 는 그래프가 없으면 아무것도 안 한다
});
t('기억 보기 문구: ko/en 키·형식 일치, 중복 키 없음, 쓰는 키는 모두 있음', () => {
  const keys = (lg) => Object.keys(I.STR[lg]).filter((k) => k.startsWith('mem.')).sort();
  assert.deepStrictEqual(keys('ko'), keys('en'));
  const ph = (v) => [...new Set([].concat(v).join(' ').match(/\{\w+\}/g) || [])].sort().join(','); // 자리표시자({n} 등)가 두 언어에서 같아야 한다(ko 는 복수형 배열이 없어도 된다)
  for (const k of keys('ko')) assert.strictEqual(ph(I.STR.ko[k]), ph(I.STR.en[k]), k);
  const src = fs.readFileSync(path.join(APP_DIR, 'i18n.js'), 'utf8'); const secs = src.split(/^const en = \{/m);
  for (const sec of secs) { const ks = [...sec.matchAll(/'(mem\.[\w.]+)':/g)].map((m) => m[1]); assert.strictEqual(new Set(ks).size, ks.length, 'duplicate: ' + ks.filter((k, i) => ks.indexOf(k) !== i)); }
  const used = new Set();
  for (const f of ['memview.js', 'renderer.js', 'index.html']) { const txt = f === 'renderer.js' ? srcText('renderer/renderer.js') : fs.readFileSync(path.join(APP_DIR, 'renderer', f), 'utf8'); for (const m of txt.matchAll(/(?:T\(|data-i18n(?:-aria)?=")'?(mem\.[\w.]+)/g)) used.add(m[1]); }
  used.delete('mem.type.'); used.delete('mem.journal.'); used.delete('mem.trust.'); // 동적으로 이어 붙이는 접두사는 위에서 따로 더했다
  for (const k of used) for (const lg of I.LANGS) assert.ok(I.STR[lg][k] !== undefined, lg + ' ' + k);
});

// ---- 관리형 홈·첫 설정·첫 만남 ----
t('resolveRoot: managed 후보는 ~/maru 뒤, 소스 이름 managed', () => {
  const good = new Set(['/h/maru', '/h/.maru', '/m/x']);
  const mk = (o) => L.resolveRoot({ env: {}, home: '/h', isPackaged: true, appDir: '/app/app', io: { readConfig: () => null, isRepo: (d) => good.has(d) }, ...o });
  assert.deepStrictEqual(mk({}), { root: '/h/maru', source: 'home' }); // 기존 사용자 우선
  good.delete('/h/maru');
  assert.deepStrictEqual(mk({}), { root: '/h/.maru', source: 'managed' });
  assert.deepStrictEqual(mk({ managedHome: '/m/x' }), { root: '/m/x', source: 'managed' });
  assert.strictEqual(mk({ io: { readConfig: () => null, isRepo: () => false } }), null);
  assert.deepStrictEqual(mk({ env: { MARU_HOME: '/m/x' } }), { root: '/m/x', source: 'env' }); // env 가 managed 보다 먼저
});
const mkPayload = (extra) => {
  const d = fs.mkdtempSync(path.join(tmp, 'pl-'));
  const w = (rel, txt, mode) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt, { mode: mode || 0o644 }); fs.chmodSync(f, mode || 0o644); };
  w('VERSION', '1.2.3\n'); w('CLAUDE.md', '한국어 지침'); w('CLAUDE.en.md', 'english rules');
  w('scripts/maru-status.sh', '#!/bin/bash\n', 0o775); w('scripts/lib.sh', 'x'); w('prompts/a.txt', 'a'); w('.claude/settings.json', '{}');
  if (extra) extra(w, d);
  return { d, w };
};
const newHome = () => path.join(fs.mkdtempSync(path.join(tmp, 'hm-')), '.maru');
const rd = (home, rel) => fs.readFileSync(path.join(home, rel), 'utf8');
t('syncPayload: 새로 만들기(모드·실행 비트·마커·CLAUDE.md 언어)', () => {
  const { d } = mkPayload(); const home = newHome();
  const r = L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.version, '1.2.3');
  assert.strictEqual(fs.statSync(home).mode & 0o777, 0o700);
  assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침');
  assert.ok(!fs.existsSync(path.join(home, 'CLAUDE.en.md')));
  assert.strictEqual(fs.statSync(path.join(home, 'scripts/maru-status.sh')).mode & 0o777, 0o755);
  assert.strictEqual(fs.statSync(path.join(home, 'scripts/lib.sh')).mode & 0o777, 0o644);
  const mk = L.readMarker(home);
  assert.strictEqual(mk.version, '1.2.3'); assert.strictEqual(mk.lang, 'ko');
  assert.ok(mk.manifest.includes('scripts/lib.sh') && mk.manifest.includes('CLAUDE.md') && mk.manifest.includes('VERSION'));
  assert.ok(!mk.manifest.some((p) => p.startsWith('data/')));
  assert.strictEqual(fs.statSync(path.join(home, L.MANAGED_MARKER)).mode & 0o022, 0);
  assert.deepStrictEqual(fs.readdirSync(home).filter((n) => n.endsWith('.tmp')), []);
});
t('syncPayload: 업데이트(없어진 파일 제거, data/ 와 settings.local.json 은 그대로, 언어 전환)', () => {
  const { d } = mkPayload(); const home = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'mine.txt'), 'private');
  fs.writeFileSync(path.join(home, '.claude', 'settings.local.json'), '{"x":1}');
  fs.writeFileSync(path.join(home, 'user-note.txt'), 'u'); // 매니페스트에 없는 사용자 파일
  fs.rmSync(path.join(d, 'prompts'), { recursive: true }); fs.writeFileSync(path.join(d, 'VERSION'), '1.3.0\n');
  const r = L.syncPayload({ payloadDir: d, home, lang: 'en' });
  assert.strictEqual(r.ok, true); assert.ok(r.removed >= 1);
  assert.ok(!fs.existsSync(path.join(home, 'prompts', 'a.txt')) && !fs.existsSync(path.join(home, 'prompts')));
  assert.strictEqual(rd(home, 'data/mine.txt'), 'private'); assert.strictEqual(rd(home, '.claude/settings.local.json'), '{"x":1}'); assert.strictEqual(rd(home, 'user-note.txt'), 'u');
  assert.strictEqual(rd(home, 'CLAUDE.md'), 'english rules');
  assert.strictEqual(L.readMarker(home).version, '1.3.0'); assert.strictEqual(L.readMarker(home).lang, 'en');
  const s = L.syncClaudeMd({ payloadDir: d, home, lang: 'ko' });
  assert.strictEqual(s.ok, true); assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침'); assert.strictEqual(L.readMarker(home).lang, 'ko'); assert.strictEqual(L.readMarker(home).version, '1.3.0');
});
t('syncPayload: en 인데 CLAUDE.en.md 가 없으면 CLAUDE.md 로 대체', () => {
  const { d } = mkPayload(); fs.unlinkSync(path.join(d, 'CLAUDE.en.md'));
  const home = newHome(); const r = L.syncPayload({ payloadDir: d, home, lang: 'en' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.claudeFallback, true); assert.strictEqual(rd(home, 'CLAUDE.md'), '한국어 지침');
});
t('syncPayload: 마커 없는 비어 있지 않은 폴더·심볼릭 홈·넓은 권한은 거부(아무것도 쓰지 않음)', () => {
  const { d } = mkPayload();
  const h1 = newHome(); fs.mkdirSync(h1, { mode: 0o700 }); fs.writeFileSync(path.join(h1, 'foreign.txt'), 'x');
  assert.deepStrictEqual(L.syncPayload({ payloadDir: d, home: h1, lang: 'ko' }), { ok: false, reason: 'not-managed' });
  assert.deepStrictEqual(fs.readdirSync(h1), ['foreign.txt']);
  const h2 = newHome(); fs.mkdirSync(path.dirname(h2), { recursive: true }); const target = fs.mkdtempSync(path.join(tmp, 'tg-')); fs.symlinkSync(target, h2);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h2, lang: 'ko' }).reason, 'home-symlink'); assert.deepStrictEqual(fs.readdirSync(target), []);
  const h3 = newHome(); fs.mkdirSync(h3, { mode: 0o700 }); fs.chmodSync(h3, 0o777);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h3, lang: 'ko' }).reason, 'home-mode');
  const h4 = newHome(); fs.mkdirSync(h4, { mode: 0o700 });
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: h4, lang: 'ko', io: { fs, uid: process.getuid() + 1 } }).reason, 'home-owner');
  assert.strictEqual(L.syncClaudeMd({ payloadDir: d, home: h1, lang: 'en' }).reason, 'not-managed'); // 마커 없는 홈에는 CLAUDE.md 만도 쓰지 않는다
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: 'relative', lang: 'ko' }).reason, 'args');
  assert.strictEqual(L.syncPayload({ payloadDir: path.join(tmp, 'nope'), home: newHome(), lang: 'ko' }).reason, 'payload-missing');
  const empty = newHome(); fs.mkdirSync(empty, { mode: 0o700 }); assert.strictEqual(L.syncPayload({ payloadDir: d, home: empty, lang: 'ko' }).ok, true); // 빈 폴더는 채택
});
t('syncPayload: payload 안 심볼릭 링크 거부, 홈 안 링크(목적지·중간 폴더)는 쓰지 않고 거부', () => {
  const { d } = mkPayload((w, dir) => fs.symlinkSync('/etc/hosts', path.join(dir, 'scripts', 'evil')));
  const home = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).reason, 'payload-symlink'); assert.ok(!fs.existsSync(home));
  const { d: d2 } = mkPayload(); const h2 = newHome();
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h2, lang: 'ko' }).ok, true);
  const outside = path.join(tmp, 'outside.txt'); fs.writeFileSync(outside, 'keep');
  fs.unlinkSync(path.join(h2, 'scripts/lib.sh')); fs.symlinkSync(outside, path.join(h2, 'scripts/lib.sh')); // 목적지에 심은 링크
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h2, lang: 'ko' }).reason, 'dest-symlink');
  assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'keep'); assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'keep');
  const h3 = newHome(); L.syncPayload({ payloadDir: d2, home: h3, lang: 'ko' });
  const outDir = fs.mkdtempSync(path.join(tmp, 'od-'));
  fs.rmSync(path.join(h3, 'prompts'), { recursive: true }); fs.symlinkSync(outDir, path.join(h3, 'prompts')); // 중간 폴더가 링크
  assert.strictEqual(L.syncPayload({ payloadDir: d2, home: h3, lang: 'ko' }).reason, 'dest-symlink'); assert.deepStrictEqual(fs.readdirSync(outDir), []);
});
t('syncPayload: payload 에 data/·.git 이 있어도 복사하지 않는다', () => {
  const { d } = mkPayload((w) => { w('data/secret.txt', 's'); w('.git/config', 'g'); });
  const home = newHome(); assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.ok(!fs.existsSync(path.join(home, 'data')) && !fs.existsSync(path.join(home, '.git')));
});
t('매니페스트 경로 검증: ../x·절대경로·data/·마커는 무시, 이전 매니페스트가 오염돼도 밖은 지우지 않는다', () => {
  for (const bad of ['../x', '/etc/passwd', 'a/../../x', 'data/x', 'data', '.claude/settings.local.json', L.MANAGED_MARKER, '', 'a//b', './a', 'a\\b', 'a\0b', 5, null, '.git/config']) assert.strictEqual(L.safeManifestPath(bad), null, String(bad));
  assert.strictEqual(L.safeManifestPath('scripts/a.sh'), 'scripts/a.sh');
  const { d } = mkPayload(); const home = newHome(); L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  const victim = path.join(path.dirname(home), 'victim.txt'); fs.writeFileSync(victim, 'v'); fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'keep'), 'k');
  const mk = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8'));
  mk.manifest.push('../victim.txt', victim, 'data/keep', '.claude/settings.local.json');
  fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk));
  assert.ok(!L.readMarker(home).manifest.some((p) => p.includes('victim') || p.startsWith('data')));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'v'); assert.strictEqual(rd(home, 'data/keep'), 'k');
  assert.strictEqual(L.parseMarker('x'.repeat(600000)), null); assert.strictEqual(L.parseMarker('{"version":3}'), null); assert.strictEqual(L.parseMarker('nope'), null);
});
t('동기화 실패: 새 홈은 생기지 않고(임시 폴더 정리) 재시도 가능, 기존 홈은 진행 중 표시가 남는다', () => {
  const { d } = mkPayload(); const home = newHome();
  const real = fs.renameSync; const calls = [];
  const failMarker = { fs: Object.assign(Object.create(fs), { renameSync: (x, y) => { calls.push(path.basename(y)); if (path.basename(y) === L.MANAGED_MARKER) throw new Error('boom'); return real(x, y); } }), uid: process.getuid() };
  const r = L.syncPayload({ payloadDir: d, home, lang: 'ko', io: failMarker });
  assert.deepStrictEqual([r.ok, r.reason], [false, 'marker']);
  assert.ok(!fs.existsSync(home)); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), []); // 홈도 임시 폴더도 남지 않는다
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); // 곧바로 재시도 성공(not-managed 로 막히지 않는다)
  assert.strictEqual(L.readSyncing(home), false); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), [path.basename(home)]);
  // 기존 홈 갱신 중 마커 쓰기가 실패하면: 이전 마커 그대로 + 진행 중 표시
  fs.writeFileSync(path.join(d, 'VERSION'), '9.9.9\n'); calls.length = 0;
  const r2 = L.syncPayload({ payloadDir: d, home, lang: 'ko', io: failMarker });
  assert.deepStrictEqual([r2.ok, r2.reason], [false, 'marker']);
  assert.strictEqual(L.readMarker(home).version, '1.2.3'); assert.strictEqual(L.readSyncing(home), true);
  assert.strictEqual(L.managedAction(L.readMarker(home), '9.9.9', 'ko', L.readSyncing(home)), 'sync');
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); // 재시도하면 표시가 사라진다
  assert.strictEqual(L.readSyncing(home), false); assert.strictEqual(L.readMarker(home).version, '9.9.9');
  assert.deepStrictEqual(fs.readdirSync(home).filter((n) => n.endsWith('.tmp')), []);
});
t('중간에 복사가 실패한 새 홈: 반쯤 만든 홈이 남지 않는다', () => {
  const { d } = mkPayload(); const home = newHome(); let n = 0;
  const io = { fs: Object.assign(Object.create(fs), { openSync: (f, ...rest) => { if (String(f).includes('lib.sh') && String(f).endsWith('.tmp')) throw new Error('disk'); return fs.openSync(f, ...rest); } }), uid: process.getuid() };
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko', io }).ok, false);
  assert.ok(!fs.existsSync(home)); assert.deepStrictEqual(fs.readdirSync(path.dirname(home)), []); n++;
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
});
t('cleanStaleTmp: 진행 중 표시가 있고 충분히 오래된 내 임시 폴더만 지운다', () => {
  const { d } = mkPayload(); const home = newHome(); fs.mkdirSync(path.dirname(home), { recursive: true });
  const mk = (suffix, withMarker, mode) => { const p = home + '.tmp-' + suffix; fs.mkdirSync(p, { mode: 0o700 }); if (withMarker) fs.writeFileSync(path.join(p, L.SYNC_MARKER), '{}'); return p; };
  const a1 = mk('0123456789', true); const a2 = mk('abcdefabcd', false);
  const tgt = fs.mkdtempSync(path.join(tmp, 'tl-')); fs.writeFileSync(path.join(tgt, L.SYNC_MARKER), '{}'); fs.symlinkSync(tgt, home + '.tmp-ffffffffff');
  assert.strictEqual(L.cleanStaleTmp(home, null), 0); assert.ok(fs.existsSync(a1)); // 방금 만든 것은 다른 동기화일 수 있어 둔다
  assert.strictEqual(L.cleanStaleTmp(home, null, 0), 1);
  assert.ok(!fs.existsSync(a1) && fs.existsSync(a2) && fs.existsSync(tgt) && fs.lstatSync(home + '.tmp-ffffffffff').isSymbolicLink());
  assert.ok(d);
});
t('managedAction: 버전 비교(숫자)·다운그레이드 금지·진행 중 재시도·언어', () => {
  const m = (v, lang) => ({ version: v, lang: lang || 'ko' });
  assert.strictEqual(L.managedAction(null, '1.0.0', 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('1.0.0'), null, 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('1.0.0'), '1.1.0', 'ko', false), 'sync');
  assert.strictEqual(L.managedAction(m('9.9.9'), '1.0.0', 'ko', false), 'newer');
  assert.strictEqual(L.managedAction(m('1.10.0'), '1.9.0', 'ko', false), 'newer'); // 문자열 비교가 아니라 숫자 비교
  assert.strictEqual(L.managedAction(m('1.9.0'), '1.10.0', 'ko', false), 'sync');
  assert.strictEqual(L.managedAction(m('2.0.0'), '2.0.0', 'ko', true), 'sync'); // 진행 중 표시가 남음
  assert.strictEqual(L.managedAction(m('3.0.0'), '2.0.0', 'ko', true), 'newer');
  assert.strictEqual(L.managedAction(m('2.0.0', 'ko'), '2.0.0', 'en', false), 'lang');
  assert.strictEqual(L.managedAction(m('2.0.0', 'ko'), '2.0.0', 'ko', false), 'none');
  assert.strictEqual(L.managedAction(m('2.0.0'), '2.0.0', null, false), 'none');
  assert.deepStrictEqual([L.cmpVersion('1.2', '1.2.0'), L.cmpVersion('2', '10'), L.cmpVersion('1.0.1', '1.0.0')], [0, -1, 1]);
  const { d } = mkPayload(); assert.strictEqual(L.readPayloadVersion(d), '1.2.3'); fs.writeFileSync(path.join(d, 'VERSION'), 'bad version!'); assert.strictEqual(L.readPayloadVersion(d), null);
});
t('S1 매니페스트: 대소문자·유니코드 별칭·링크 중간 폴더·보호 대상으로는 지우지 않는다', () => {
  for (const bad of ['Data/profile.json', 'DATA/x', '.Claude/settings.local.json', '.claude/Settings.Local.json', '.GIT/config', 'ſcripts/a', 'scripts/\u212Aa', 'a/b c', '.maru-managed', '.MARU-syncing']) assert.strictEqual(L.safeManifestPath(bad), null, bad);
  assert.strictEqual(L.safeManifestPath('.claude/skills/recall/SKILL.md'), '.claude/skills/recall/SKILL.md');
  const { d } = mkPayload(); const home = newHome(); assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  const outside = fs.mkdtempSync(path.join(tmp, 'ov-')); fs.writeFileSync(path.join(outside, 'victim.txt'), 'v');
  fs.symlinkSync(outside, path.join(home, 'evil')); // 홈 안의 링크 폴더
  fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'profile.json'), 'p');
  fs.writeFileSync(path.join(home, '.claude', 'settings.local.json'), 'L');
  fs.mkdirSync(path.join(home, 'ghost')); fs.writeFileSync(path.join(home, 'ghost', 'hard.txt'), 'h'); fs.linkSync(path.join(home, 'ghost', 'hard.txt'), path.join(outside, 'hard2.txt')); // 링크 수 2
  fs.writeFileSync(path.join(home, 'scripts', 'plain-old.sh'), 'x');
  const mk = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8'));
  mk.manifest.push('Data/profile.json', '.Claude/settings.local.json', 'evil/victim.txt', 'ghost/hard.txt', 'scripts/plain-old.sh', 'data/profile.json', '.claude/settings.local.json');
  fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.readFileSync(path.join(home, 'data', 'profile.json'), 'utf8'), 'p');
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude', 'settings.local.json'), 'utf8'), 'L');
  assert.strictEqual(fs.readFileSync(path.join(outside, 'victim.txt'), 'utf8'), 'v');
  assert.strictEqual(fs.readFileSync(path.join(home, 'ghost', 'hard.txt'), 'utf8'), 'h'); // 하드링크는 지우지 않는다
  assert.ok(!fs.existsSync(path.join(home, 'scripts', 'plain-old.sh'))); // 정상적인 옛 파일은 지운다
  // 보호 대상과 같은 파일(ino)로 해석되는 경로는 이름이 달라도 지우지 않는다(대소문자를 가리지 않는 파일 시스템 별칭을 모사)
  const prot = path.join(home, 'alias'); fs.symlinkSync(path.join(home, 'data'), prot);
  const mk2 = JSON.parse(fs.readFileSync(path.join(home, L.MANAGED_MARKER), 'utf8')); mk2.manifest.push('alias/profile.json'); fs.writeFileSync(path.join(home, L.MANAGED_MARKER), JSON.stringify(mk2));
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true); assert.strictEqual(fs.readFileSync(path.join(home, 'data', 'profile.json'), 'utf8'), 'p');
});
t('L1 홈 0700 고정·하위 폴더의 그룹/타인 쓰기 제거', () => {
  const { d } = mkPayload(); const home = newHome(); L.syncPayload({ payloadDir: d, home, lang: 'ko' });
  fs.chmodSync(home, 0o755); fs.chmodSync(path.join(home, 'scripts'), 0o777);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home, lang: 'ko' }).ok, true);
  assert.strictEqual(fs.statSync(home).mode & 0o777, 0o700); assert.strictEqual(fs.statSync(path.join(home, 'scripts')).mode & 0o022, 0);
  const e = newHome(); fs.mkdirSync(e, { mode: 0o700 }); fs.chmodSync(e, 0o770);
  assert.strictEqual(L.syncPayload({ payloadDir: d, home: e, lang: 'ko' }).reason, 'home-mode'); // 빈 폴더라도 권한이 넓으면 거부
});
t('homeStatus·resolveRoot isManaged: 마커 없는 ~/.maru·링크 ~/.maru 는 채택하지 않는다', () => {
  const { d } = mkPayload(); const home = newHome();
  assert.strictEqual(L.homeStatus(home), 'absent');
  fs.mkdirSync(home, { mode: 0o700 }); assert.strictEqual(L.homeStatus(home), 'empty'); fs.writeFileSync(path.join(home, 'x'), '1'); assert.strictEqual(L.homeStatus(home), 'foreign');
  const real = newHome(); L.syncPayload({ payloadDir: d, home: real, lang: 'ko' }); assert.strictEqual(L.homeStatus(real), 'managed');
  const lnk = newHome(); fs.mkdirSync(path.dirname(lnk), { recursive: true }); fs.symlinkSync(real, lnk); assert.strictEqual(L.homeStatus(lnk), 'symlink');
  const isRepo = (dd) => fs.existsSync(path.join(dd, 'scripts', 'maru-status.sh'));
  const mk = (dir) => L.resolveRoot({ env: {}, home: '/nonexistent-home', isPackaged: true, appDir: '/x', managedHome: dir, io: { readConfig: () => null, isRepo, isManaged: (x) => L.homeStatus(x) === 'managed' } });
  assert.deepStrictEqual(mk(real), { root: real, source: 'managed' });
  assert.strictEqual(mk(lnk), null); // 링크라서 채택하지 않는다
  fs.mkdirSync(path.join(home, 'scripts')); fs.writeFileSync(path.join(home, 'scripts', 'maru-status.sh'), ''); fs.writeFileSync(path.join(home, 'CLAUDE.md'), '');
  assert.strictEqual(mk(home), null); // repo 처럼 보여도 마커가 없으면 채택하지 않는다
});
t('S2 첫 만남 붙여넣기: 고정 문장일 때만, 변형은 거부(일반 퀘스트 필터와 별개)', () => {
  assert.strictEqual(L.firstMeetingPaste(L.FIRST_MEETING_TEXT), '\x1b[200~/first-meeting\x1b[201~');
  assert.ok(!/[\r\n]/.test(L.firstMeetingPaste('/first-meeting'))); // Enter 없음
  for (const bad of ['/first-meeting x', '/other', '/first-meeting\n', ' /first-meeting', '/First-Meeting', '', null, undefined, '/first-meeting\x1b[201~rm -rf /']) assert.strictEqual(L.firstMeetingPaste(bad), null, String(bad));
  assert.strictEqual(L.isSafeQuestStart('/first-meeting'), false); // 그래서 writePrompt 를 쓰면 항상 실패한다
});
t('M2 appendSyncLog 는 링크·큰 파일을 거부하고 한 줄 추가', () => {
  const root = fs.mkdtempSync(path.join(tmp, 'lg-'));
  assert.strictEqual(L.appendSyncLog(root, 'sync failed write\nINJECT'), true);
  const txt = fs.readFileSync(path.join(root, 'data', 'logs', 'app-sync.log'), 'utf8'); assert.strictEqual(txt.trim().split('\n').length, 1); assert.ok(/sync failed write\?INJECT$/.test(txt.trim()));
  const r2 = fs.mkdtempSync(path.join(tmp, 'lg-')); const o = fs.mkdtempSync(path.join(tmp, 'lo-')); fs.symlinkSync(o, path.join(r2, 'data'));
  assert.strictEqual(L.appendSyncLog(r2, 'x'), false); assert.deepStrictEqual(fs.readdirSync(o), []);
  fs.writeFileSync(path.join(root, 'data', 'logs', 'app-sync.log'), 'x'.repeat(70000)); assert.strictEqual(L.appendSyncLog(root, 'y'), false);
});
t('M4 setup.json 손상 시 파생·프로필 병합(기존 프로필을 잃지 않는다)', () => {
  const prof = { name: '가', lang: 'en', calendar: true, createdAt: '2026-01-01T00:00:00.000Z' };
  assert.deepStrictEqual(L.deriveSetupState({ marker: { version: '1' }, profile: prof }), { ...L.defaultSetupState(), homeAt: prof.createdAt });
  assert.strictEqual(L.deriveSetupState({ marker: null, profile: prof }), null); assert.strictEqual(L.deriveSetupState({ marker: { version: '1' }, profile: null }), null);
  assert.deepStrictEqual(L.mergeProfile(prof, '나', 'ko', '2030-01-01T00:00:00.000Z'), { name: '나', lang: 'ko', calendar: true, createdAt: prof.createdAt });
  assert.deepStrictEqual(L.mergeProfile(null, '나', 'ko', '2030-01-01T00:00:00.000Z'), { name: '나', lang: 'ko', calendar: false, createdAt: '2030-01-01T00:00:00.000Z' });
  assert.deepStrictEqual(L.mergeProfile({ name: '', lang: 'xx' }, '나', 'en', '2030-01-01T00:00:00.000Z').calendar, false);
});
t('M5 기억 폴더 읽기: 없음·정상·링크·권한 없음을 구분하고, 읽지 못하면 배너를 띄우지 않는다', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'pm-'));
  assert.strictEqual(L.probeMemoryDir(path.join(base, 'none')), 'missing');
  const ok = path.join(base, 'ok'); fs.mkdirSync(ok); assert.strictEqual(L.probeMemoryDir(ok), 'ok');
  const ln = path.join(base, 'ln'); fs.symlinkSync(ok, ln); assert.strictEqual(L.probeMemoryDir(ln), 'unreadable');
  const noperm = path.join(base, 'np'); fs.mkdirSync(noperm); fs.chmodSync(noperm, 0o000);
  if (process.getuid() !== 0) assert.strictEqual(L.probeMemoryDir(noperm), 'unreadable'); fs.chmodSync(noperm, 0o700);
  const f = path.join(base, 'file'); fs.writeFileSync(f, ''); assert.strictEqual(L.probeMemoryDir(f), 'unreadable');
  assert.strictEqual(L.probeMemoryDir(''), 'unreadable'); assert.strictEqual(L.probeMemoryDir(null), 'unreadable');
  const prof = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' }; const S0 = L.defaultSetupState(); const empty = { items: [], skipped: 0 };
  assert.strictEqual(L.firstMeetingBanner({ memories: null, probe: 'missing', state: S0, profile: prof }), true);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, probe: 'ok', state: S0, profile: prof }), true);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, probe: 'unreadable', state: S0, profile: prof }), false);
  assert.strictEqual(L.firstMeetingBanner({ memories: empty, state: S0, profile: prof }), false);
  assert.strictEqual(L.firstMeetingBanner({ memories: null, probe: 'ok', state: S0, profile: prof }), false);
});
t('setup.json: 검증·손상·큰 파일·알 수 없는 필드', () => {
  const f = path.join(fs.mkdtempSync(path.join(tmp, 'su-')), 'data', 'setup.json');
  assert.strictEqual(L.loadSetupState(f), null);
  const st = { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00.000Z', connect: 'later' };
  assert.strictEqual(L.saveSetupState(f, st), true);
  assert.deepStrictEqual(L.loadSetupState(f), st);
  fs.writeFileSync(f, 'not json'); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, extra: 'x', connect: 'weird' })); assert.deepStrictEqual(L.loadSetupState(f), { ...st, connect: null });
  fs.writeFileSync(f, JSON.stringify({ ...st, metAt: 'yesterday' })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, v: 2 })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, JSON.stringify({ ...st, pad: 'x'.repeat(5000) })); assert.strictEqual(L.loadSetupState(f), null);
  fs.writeFileSync(f, '[]'); assert.strictEqual(L.loadSetupState(f), null);
  assert.strictEqual(L.saveSetupState(f, { v: 1, connect: 'bogus', homeAt: 5 }), false);
  // profile.json 모양은 그대로(옛 파일 통과)
  assert.deepStrictEqual(L.validateProfile({ name: '가', lang: 'en', calendar: false, createdAt: '2026-01-01T00:00:00Z' }), { name: '가', lang: 'en', calendar: false, createdAt: '2026-01-01T00:00:00Z' });
});
t('setupStage·setupUnfinished', () => {
  const man = { root: '/h/.maru', source: 'managed' };
  assert.deepStrictEqual(L.setupStage({ found: null, state: null }), { needed: true, stage: 'welcome' });
  assert.deepStrictEqual(L.setupStage({ found: { root: '/x', source: 'app' }, state: null }), { needed: false, stage: 'done' });
  assert.deepStrictEqual(L.setupStage({ found: { root: '/h/maru', source: 'home' }, state: null }), { needed: false, stage: 'done' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: null }), { needed: true, stage: 'welcome' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00Z' } }), { needed: true, stage: 'connect' });
  assert.deepStrictEqual(L.setupStage({ found: man, state: { ...L.defaultSetupState(), homeAt: '2026-01-01T00:00:00Z', doneAt: '2026-01-02T00:00:00Z', connect: 'later' } }), { needed: false, stage: 'done' });
  assert.strictEqual(L.setupUnfinished({ found: man, state: { ...L.defaultSetupState(), connect: 'later' } }), true);
  assert.strictEqual(L.setupUnfinished({ found: man, state: { ...L.defaultSetupState(), connect: 'done' } }), false);
  assert.strictEqual(L.setupUnfinished({ found: { root: '/x', source: 'app' }, state: null }), false);
});
t('prerequisites 모델링·PATH 탐색', () => {
  const ok = { macos: true, claude: 'ok', auth: { loggedIn: true, state: 'ok' }, git: 'ok', python3: 'ok', jq: 'ok', perl: 'ok' };
  const m = L.modelPrereqs({ ...ok, macosVersion: '15.2' }); assert.strictEqual(m[0].detail, '15.2'); assert.strictEqual(L.modelPrereqs({ ...ok, macosVersion: '<b>' })[0].detail, null); assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, macosVersion: '12.0' })), true); assert.deepStrictEqual(m.map((x) => x.id), L.PREREQ_IDS); assert.ok(m.every((x) => x.status === 'ok' && x.how === null)); assert.strictEqual(L.prereqsReady(m), true);
  const by2 = (l, id) => l.find((x) => x.id === id);
  const m2 = L.modelPrereqs({ ...ok, jq: 'missing', git: 'broken', auth: { loggedIn: false, state: 'out' } });
  const by = (id) => m2.find((x) => x.id === id);
  assert.strictEqual(by('jq').status, 'missing'); assert.strictEqual(by('jq').how, 'prereq.how.jq'); assert.strictEqual(by('git').status, 'need'); assert.strictEqual(by('git').how, 'prereq.how.clt');
  assert.strictEqual(by('auth').status, 'need'); assert.strictEqual(L.prereqsReady(m2), false);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, auth: { loggedIn: false, state: 'out' } })), true); // 로그인은 막지 않는다(need)
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, auth: { loggedIn: true, state: 'expired' } })), true);
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, auth: { loggedIn: false } }), 'auth').status, 'need'); assert.strictEqual(by2(L.modelPrereqs(ok), 'auth').required, false);
  const mu = L.modelPrereqs({ ...ok, auth: null }); assert.strictEqual(by2(mu, 'auth').status, 'unknown'); assert.strictEqual(L.prereqsReady(mu), true);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, claude: 'missing', auth: null })), false); // claude 는 여전히 막는다
  assert.strictEqual(L.prereqsReady(mu.map((x) => (x.id === 'jq' ? { ...x, status: 'unknown' } : x))), false);
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, claude: 'broken' }), 'claude').how, 'prereq.how.claudeBroken');
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, claude: 'missing' }), 'auth').how, 'prereq.how.authFirst');
  assert.strictEqual(by2(L.modelPrereqs({ ...ok, auth: { loggedIn: false } }), 'auth').how, 'prereq.how.auth');
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, claude: 'missing' })), false);
  assert.strictEqual(L.modelPrereqs({ ...ok, auth: null }).find((x) => x.id === 'auth').status, 'unknown');
  assert.strictEqual(L.modelPrereqs({ ...ok, claude: 'missing' }).find((x) => x.id === 'auth').status, 'need');
  assert.strictEqual(L.prereqsReady(L.modelPrereqs({ ...ok, macos: false })), false);
  assert.strictEqual(L.prereqsReady(L.modelPrereqs(null)), false); assert.strictEqual(L.prereqsReady(null), false);
  const ex = new Set(['/b/jq', '/a/jq']);
  assert.strictEqual(L.findInPath('jq', 'rel:/a:/b', (p) => ex.has(p)), '/a/jq');
  assert.strictEqual(L.findInPath('jq', '/c', (p) => ex.has(p)), null); assert.strictEqual(L.findInPath('../jq', '/a', () => true), null);
});
t('첫 만남 배너 판단', () => {
  const prof = { name: 'a', lang: 'ko', calendar: false, createdAt: '2026-01-01T00:00:00Z' }; const empty = { items: [], skipped: 0 };
  const S = L.defaultSetupState(); const B = (o) => L.firstMeetingBanner({ memories: empty, probe: 'ok', state: S, profile: prof, ...o });
  assert.strictEqual(B({}), true); assert.strictEqual(B({ state: null }), true);
  assert.strictEqual(B({ memories: { items: [{}], skipped: 0 } }), false); assert.strictEqual(B({ memories: { items: [], skipped: 2 } }), false);
  assert.strictEqual(B({ state: { ...S, metAt: '2026-01-01T00:00:00Z' } }), false); assert.strictEqual(B({ state: { ...S, dismissedAt: '2026-01-01T00:00:00Z' } }), false);
  assert.strictEqual(B({ profile: null }), false); assert.strictEqual(B({ memories: null }), false);
  assert.strictEqual(L.FIRST_MEETING_TEXT, '/first-meeting');
});
t('parseInstallSections: 머리글 언어와 무관(마지막 끝 표시는 어떤 말이든 뺀다)', () => {
  assert.deepStrictEqual(L.parseInstallSections('\n== Checking requirements\n  ok x\n\n== Register SessionEnd hook\n== Done\n  note\n'), ['Checking requirements', 'Register SessionEnd hook']);
  assert.deepStrictEqual(L.parseInstallSections('\n== 요구사항 확인\n== 끝\n'), ['요구사항 확인']);
  assert.deepStrictEqual(L.parseInstallSections('no headers'), []);
});
// ---- 칸별 기억 보기(spaces.md): 목록·꼬리표·회사 칸의 개인 거절 ----
const MEM_COS = [{ slug: 'pc', name: 'Posicube', state: 'active' }, { slug: 'old', name: 'Old', state: 'archived' }, { slug: 'wip', name: 'Wip', state: 'pending' }];
t('memScopes: 개인 칸은 개인 + active 회사(꼬리표), 보관·대기 회사는 뺀다', () => {
  assert.deepStrictEqual(L.memScopes('me', MEM_COS), [{ space: 'me', name: '', tag: false }, { space: 'company/pc', name: 'Posicube', tag: true }]);
});
t('memScopes: 회사 칸에서 열어도 같은 전체(개인 + active 회사, 꼬리표)', () => {
  const all = L.memScopes('me', MEM_COS);
  assert.deepStrictEqual(L.memScopes('company/pc', MEM_COS), all);
  assert.deepStrictEqual(L.memScopes('company/old', MEM_COS), all);
  assert.deepStrictEqual(L.memScopes('company/zzz', MEM_COS), all);
});
t('memSlugParse: 어느 칸에서나 개인·active 회사 슬러그를 받고 보관 회사는 거절한다', () => {
  const co = L.memScopes('company/pc', MEM_COS); const me = L.memScopes('me', MEM_COS);
  assert.deepStrictEqual(L.memSlugParse('foo', co), { space: 'me', slug: 'foo' });
  assert.strictEqual(L.memSlugParse('company/other/foo', co), null);
  assert.deepStrictEqual(L.memSlugParse('company/pc/foo', co), { space: 'company/pc', slug: 'foo' });
  assert.deepStrictEqual(L.memSlugParse('foo', me), { space: 'me', slug: 'foo' });
  assert.deepStrictEqual(L.memSlugParse('company/pc/foo', me), { space: 'company/pc', slug: 'foo' });
  assert.strictEqual(L.memSlugParse('company/old/foo', me), null); // 보관된 회사
  assert.strictEqual(L.memSlugParse('../x', me), null); assert.strictEqual(L.memSlugParse('company/pc/../x', me), null); assert.strictEqual(L.memSlugParse(5, me), null);
});
t('mergeMemoryScopes: id 다시 매김·링크 유지·회사 항목에만 꼬리표·같은 슬러그가 겹치지 않음', () => {
  const mk = (names) => L.buildMemoryModel(names.map(([slug, links]) => ({ slug, name: slug, description: '', links, tags: [], type: 'user', body: '', modified: 1 })));
  const me = mk([['a', ['b']], ['b', []]]); const co = mk([['a', ['c']], ['c', []]]);
  const r = L.mergeMemoryScopes([{ space: 'me', name: '', tag: false, items: me, skipped: 1 }, { space: 'company/pc', name: 'Posicube', tag: true, items: co, skipped: 2 }]);
  assert.strictEqual(r.skipped, 3); assert.strictEqual(r.items.length, 4);
  assert.deepStrictEqual(r.items.map((m) => m.id), ['m0', 'm1', 'm2', 'm3']);
  assert.deepStrictEqual(r.items.map((m) => m.slug), ['a', 'b', 'company/pc/a', 'company/pc/c']);
  assert.strictEqual(r.items[0].spaceName, undefined); assert.strictEqual(r.items[2].spaceName, 'Posicube'); assert.strictEqual(r.items[2].fileSlug, 'a');
  assert.deepStrictEqual(r.items[0].out, ['m1']); assert.deepStrictEqual(r.items[2].out, ['m3']); assert.deepStrictEqual(r.items[3].in, ['m2']);
});
t('mergeMemoryScopes: 회사의 me-- 사본은 목록에서 빠지고 id·링크가 이어진다(개인 칸의 me-- 이름은 그대로)', () => {
  const mk = (names) => L.buildMemoryModel(names.map(([slug, links]) => ({ slug, name: slug, description: '', links, tags: [], type: 'user', body: '', modified: 1 })));
  const me = mk([['me--x', []], ['a', []]]); const co = mk([['c1', ['me--x']], ['me--x', ['c1']], ['c2', ['c1']]]);
  const r = L.mergeMemoryScopes([{ space: 'me', name: '', tag: false, items: me, skipped: 0 }, { space: 'company/pc', name: 'Pc', tag: true, items: co, skipped: 0 }]);
  assert.deepStrictEqual(r.items.map((m) => m.slug), ['me--x', 'a', 'company/pc/c1', 'company/pc/c2']);
  assert.deepStrictEqual(r.items.map((m) => m.id), ['m0', 'm1', 'm2', 'm3']);
  assert.deepStrictEqual(r.items[2].out, []); assert.deepStrictEqual(r.items[2].in, ['m3']); assert.deepStrictEqual(r.items[3].out, ['m2']);
});
t('기억 보기 main: 하나의 목록·편집 환경(주인 칸)·알림·레벨 소스 점검', () => {
  const src = srcText('main/inbox-setup.js');
  assert.ok(/L\.memScopes\(sp\.curSpace\(\)/.test(src) && /L\.memSlugParse\(slug, memScopesNow\(\)\)/.test(src));
  assert.ok(/memScript\(ps\.space, mode, f/.test(src)); // 기억의 주인 칸 환경으로(개인 기억은 개인 계정)
  assert.ok(/for \(const s of memScopesNow\(\)\) memWatchScope\(s\.space, out, upd\)/.test(src)); // 알림도 전체
  assert.ok(/curSpace\(\) !== 'me'\) return \{ show: false/.test(src)); // 회사 칸에서 개인 기억 폴더를 읽지 않는다
  assert.ok(/L\.memScopes\(sp\.curSpace\(\)/.test(srcText('main/state.js')));
});
t('talkParse: 찾은 기억 항목의 회사 이름(c)을 지킨다(없으면 필드 없음)', () => {
  const mk = (x) => JSON.stringify({ v: 1, at: 1797496762, role: 'mark', kind: 'relay', items: [{ k: 'search', t: '(회사:Pc) 글', w: ['a'], s: 'global', id: '0123456789ab', ...x }] });
  const P = require('../lib/surface-talk.js');
  assert.strictEqual(P.talkParse('{"v":1,"at":1797496761,"role":"user","text":"hi"}\n' + mk({ c: 'Posicube' }) + '\n').marks[0].items[0].c, 'Posicube');
  assert.strictEqual('c' in P.talkParse('{"v":1,"at":1797496761,"role":"user","text":"hi"}\n' + mk({}) + '\n').marks[0].items[0], false);
});
t('상태 파일 읽기: 잠깐의 읽기 오류(EMFILE·EACCES)는 망가짐이 아니라 error', () => {
  const f = path.join(tmp, 'state-read.json'); fs.writeFileSync(f, '{}');
  const reads = [(x) => L.readWorkspacesFile(x, () => true), L.readProjectStateFile, L.readProjectUiFile];
  const real = fs.openSync;
  try {
    for (const [code, want] of [['EMFILE', 'error'], ['EACCES', 'error'], ['ELOOP', 'corrupt'], ['ENOENT', 'missing']]) {
      fs.openSync = () => { throw Object.assign(new Error(code), { code }); };
      for (const r of reads) assert.strictEqual(r(f).status, want, code);
    }
  } finally { fs.openSync = real; }
  assert.strictEqual(L.readProjectStateFile(f).status, 'ok');
  assert.strictEqual(L.readProjectStateFile(path.join(f, 'x')).status, 'missing');
  const src = (n) => fs.readFileSync(path.join(__dirname, '..', 'main', n), 'utf8');
  assert.ok(/S\.projStateBad\.has\(owner\) \|\| !L\.saveProjectState/.test(src('inbox-setup.js')) && /S\.projUiBad \|\| !L\.saveProjectUi/.test(src('inbox-setup.js')), '못 읽은 파일은 저장하지 않는다');
});
t('작업 공간을 지우는 곳은 모두 캐시도 지운다(forgetWs)', () => {
  const src = (n) => fs.readFileSync(path.join(__dirname, '..', 'main', n), 'utf8');
  for (const n of fs.readdirSync(path.join(__dirname, '..', 'main')).filter((x) => x.endsWith('.js'))) {
    for (const line of src(n).split('\n')) if (/\bwss\.delete\(/.test(line)) assert.ok(/forgetWs\(/.test(line), n + ': ' + line.trim().slice(0, 80));
  }
  assert.ok(/function forgetWs\(id\) \{ surfWatchDrop\(id\); talkTailCache\.delete\(id\); cmdCache\.delete\(id\); surfCache\.delete\(id\); \}/.test(src('read-send.js')));
});
