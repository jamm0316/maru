'use strict';
// @MX:NOTE 기능 소개(시점별 사용법 안내) 시험: 판정 순수 함수, 상태 파일, 소스 구역(docs/specs/tips.md)
// @MX:SPEC docs/specs/tips.md
// 실제 폴더는 건드리지 않는다. 임시 폴더(helpers 의 tmp)만 쓴다.
const { assert, L, I, fs, path, t, srcText, tmp } = require('./helpers');

const H = 3600 * 1000;
const NOW = new Date(2026, 11, 20, 12, 0, 0).getTime();
const iso = (ms) => new Date(ms).toISOString();
const SETUP = { doneAt: iso(NOW - 100 * 24 * H), metAt: iso(NOW - 90 * 24 * H), dismissedAt: null };
const base = (over) => ({ managed: true, setup: SETUP, memories: 0, level: 1, todos: 0, projects: 0, replyCount: 0, precompact: false, memViewOpen: false, ...(over || {}) });
const pick = (o) => L.pickTip({ now: NOW, state: L.defaultTipsState(), facts: base(), blockers: {}, ...o });
const stOf = (over) => ({ ...L.defaultTipsState(), ...(over || {}) });

t('pickTip: 조건을 채우지 못하면 아무것도 띄우지 않는다', () => {
  assert.deepStrictEqual(pick(), { id: null, mark: [] });
  assert.strictEqual(pick({ facts: base({ memories: 9 }) }).id, null);
});
t('pickTip: 소개마다 조건(기억 10, LV 2, 할 일 1, 프로젝트 1, 압축 직전, 다섯째 글)', () => {
  assert.strictEqual(pick({ facts: base({ memories: 10 }) }).id, 'mem');
  assert.strictEqual(pick({ facts: base({ memories: 50, level: 2 }), state: stOf({ seen: { mem: iso(NOW - 48 * H) } }) }).id, 'level');
  assert.strictEqual(pick({ facts: base({ todos: 1 }) }).id, 'todo');
  assert.strictEqual(pick({ facts: base({ projects: 1 }) }).id, 'proj');
  assert.strictEqual(pick({ facts: base({ precompact: true }) }).id, 'newchat');
  assert.strictEqual(pick({ facts: base({ replyCount: 4 }) }).id, null);
  assert.strictEqual(pick({ facts: base({ replyCount: 5 }) }).id, 'reply');
});
t('pickTip: 말로 고치기는 기억 보기 소개를 본 뒤 기억 보기가 열려 있을 때만', () => {
  assert.strictEqual(pick({ facts: base({ memories: 10, memViewOpen: true }), state: stOf({ seen: { mem: iso(NOW - 48 * H) } }) }).id, 'memfix');
  assert.strictEqual(pick({ facts: base({ memories: 10, memViewOpen: false }), state: stOf({ seen: { mem: iso(NOW - 48 * H) } }) }).id, null);
  assert.strictEqual(pick({ facts: base({ memories: 10, memViewOpen: true }) }).id, 'mem'); // 소개를 보기 전에는 기억 보기 소개가 먼저다
});
t('pickTip: 우선순위는 표 순서, 한 번에 하나', () => {
  const r = pick({ facts: base({ memories: 60, level: 2, todos: 3, projects: 1, precompact: true, replyCount: 9 }) });
  assert.strictEqual(r.id, 'mem');
  const s = stOf({ seen: { mem: iso(NOW - 48 * H) } });
  assert.strictEqual(pick({ state: s, facts: base({ memories: 60, level: 2, todos: 3, projects: 1 }) }).id, 'level');
  assert.strictEqual(pick({ state: stOf({ seen: { mem: iso(NOW - 48 * H), level: iso(NOW - 48 * H) } }), facts: base({ memories: 60, level: 2, todos: 3, projects: 1 }) }).id, 'todo');
});
t('pickTip: 하루 최대 1개(같은 날 띄웠으면 미루고, 다음 날은 다시 띄운다)', () => {
  const f = base({ memories: 10 });
  assert.strictEqual(pick({ facts: f, state: stOf({ lastShownAt: iso(NOW - 2 * H) }) }).id, null);
  assert.strictEqual(pick({ facts: f, state: stOf({ lastShownAt: iso(NOW - 30 * H) }) }).id, 'mem');
});
t('pickTip: 개발용 홈(관리형이 아님)·첫 설정 전·끔·모르는 시각이면 띄우지 않는다', () => {
  const f = { memories: 10 };
  assert.strictEqual(pick({ facts: base({ ...f, managed: false }) }).id, null);
  assert.strictEqual(pick({ facts: base({ ...f, setup: { doneAt: null, metAt: null, dismissedAt: null } }) }).id, null);
  assert.strictEqual(pick({ facts: base(f), state: stOf({ off: true }) }).id, null);
  assert.strictEqual(L.pickTip({ now: NaN, state: stOf(), facts: base(f), blockers: {} }).id, null);
});
t('pickTip: 첫 만남을 마치거나 닫은 뒤 24시간은 띄우지 않는다', () => {
  const f = (set) => base({ memories: 10, setup: { ...SETUP, ...set } });
  assert.strictEqual(pick({ facts: f({ metAt: iso(NOW - 23 * H) }) }).id, null);
  assert.strictEqual(pick({ facts: f({ metAt: iso(NOW - 25 * H) }) }).id, 'mem');
  assert.strictEqual(pick({ facts: f({ metAt: null, dismissedAt: iso(NOW - 3 * H) }) }).id, null);
  assert.strictEqual(pick({ facts: f({ metAt: iso(NOW - 80 * H), dismissedAt: iso(NOW - 3 * H) }) }).id, null); // 둘 중 나중 것을 따른다
});
t('pickTip: 다른 안내와 겹치면 미룬다(첫 만남·창·질문 카드·업데이트 창·마루가 답 쓰는 중)', () => {
  const f = base({ memories: 10 });
  for (const k of ['meeting', 'modal', 'ask', 'update', 'busy']) assert.strictEqual(pick({ facts: f, blockers: { [k]: true } }).id, null, k);
  assert.strictEqual(pick({ facts: f, blockers: {} }).id, 'mem');
});
t('pickTip: 가리킬 요소가 없는 소개는 건너뛰고 다음 것을 본다', () => {
  const f = base({ memories: 10, todos: 1, targets: { mem: false } });
  assert.strictEqual(pick({ facts: f }).id, 'todo');
});
t('pickTip: 이미 본 소개와 세 번 보인 소개는 다시 띄우지 않는다', () => {
  const f = base({ memories: 10, todos: 1 });
  assert.strictEqual(pick({ facts: f, state: stOf({ seen: { mem: iso(NOW - 48 * H) } }) }).id, 'todo');
  assert.strictEqual(pick({ facts: f, state: stOf({ shown: { mem: 3 } }) }).id, 'todo');
  assert.strictEqual(pick({ facts: f, state: stOf({ shown: { mem: 2 } }) }).id, 'mem');
});
t('pickTip: 이미 쓴 기능은 소개하지 않고 본 것으로 적을 목록에 넣는다', () => {
  const r = pick({ facts: base({ memories: 10, todos: 1 }), state: stOf({ used: { mem: iso(NOW - 48 * H) } }) });
  assert.strictEqual(r.id, 'todo');
  assert.deepStrictEqual(r.mark, ['mem']);
  const r2 = pick({ facts: base({ memories: 10 }), state: stOf({ used: { mem: iso(NOW - 48 * H) } }), blockers: { busy: true } });
  assert.deepStrictEqual(r2.mark, ['mem']); // 미루는 동안에도 쓴 기능은 적는다
  assert.deepStrictEqual(pick({ facts: base({ memories: 3 }), state: stOf({ used: { mem: iso(NOW - 48 * H) } }) }).mark, []); // 조건을 채우기 전에는 적지 않는다
});
t('tipShownState: 보인 횟수·마지막 시각을 적고 세 번째에는 본 것으로 적는다', () => {
  let s = L.tipShownState(L.defaultTipsState(), 'mem', NOW);
  assert.strictEqual(s.shown.mem, 1); assert.strictEqual(s.lastShownAt, iso(NOW)); assert.strictEqual(s.seen.mem, undefined);
  s = L.tipShownState(s, 'mem', NOW + 25 * H); s = L.tipShownState(s, 'mem', NOW + 50 * H);
  assert.strictEqual(s.shown.mem, 3); assert.ok(s.seen.mem);
  assert.strictEqual(L.pickTip({ now: NOW + 80 * H, state: s, facts: base({ memories: 10 }), blockers: {} }).id, null);
  assert.deepStrictEqual(L.tipShownState(L.defaultTipsState(), 'nope', NOW), L.defaultTipsState());
});
t('tipSeenState·tipUsedState: 이름을 가려 받고 이미 적은 시각은 바꾸지 않는다', () => {
  const s = L.tipSeenState(L.defaultTipsState(), ['mem', 'nope'], NOW);
  assert.deepStrictEqual(Object.keys(s.seen), ['mem']);
  assert.strictEqual(L.tipSeenState(s, ['mem'], NOW + H).seen.mem, iso(NOW));
  const u = L.tipUsedState(L.defaultTipsState(), 'reply', NOW);
  assert.strictEqual(u.used.reply, iso(NOW)); assert.strictEqual(L.tipUsedState(u, 'reply', NOW + H).used.reply, iso(NOW));
});
t('validateTipsState: 모르는 키·이름을 버리고 나쁜 칸은 기본값으로 둔다', () => {
  assert.strictEqual(L.validateTipsState(null), null); assert.strictEqual(L.validateTipsState({ v: 2 }), null); assert.strictEqual(L.validateTipsState([]), null);
  const v = L.validateTipsState({ v: 1, off: 'yes', extra: 1, seen: { mem: 'bad', nope: iso(NOW), todo: iso(NOW) }, shown: { mem: 2.5, proj: 2, level: -1 }, used: [], lastShownAt: 5 });
  assert.deepStrictEqual(v, { v: 1, off: false, seen: { todo: iso(NOW) }, shown: { proj: 2 }, used: {}, lastShownAt: null, trick: { seen: {}, used: {}, shown: {} } });
});
t('tips.json: 저장하고 읽는다. 없거나 망가졌으면 null(setup.json 은 건드리지 않는다)', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'tips-')); const f = path.join(dir, 'data', 'tips.json');
  assert.strictEqual(L.loadTipsState(f), null);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  assert.strictEqual(L.saveTipsState(f, L.tipShownState(L.defaultTipsState(), 'proj', NOW)), true);
  assert.strictEqual(L.loadTipsState(f).shown.proj, 1);
  fs.writeFileSync(f, '{망가짐'); assert.strictEqual(L.loadTipsState(f), null);
  fs.writeFileSync(f, JSON.stringify({ v: 1, off: true, unknown: 1 })); assert.strictEqual(L.loadTipsState(f).off, true);
  assert.ok(!fs.existsSync(path.join(dir, 'data', 'setup.json')));
  assert.strictEqual(L.saveTipsState(f, { v: 9 }), false);
});
t('처음부터 다시 시작: tips.json 도 휴지통 폴더로 옮긴다', () => {
  const p = L.resetPlan({ memDir: null, dataDir: '/r/data', trashRoot: '/t', now: new Date(2026, 11, 13, 9, 5, 7), exists: (x) => x === '/r/data/tips.json' });
  assert.deepStrictEqual(p.items.map((x) => x.key), ['tips']);
  assert.ok(p.items[0].to.startsWith(p.dir + '/') && p.items[0].to.endsWith('tips.json'));
  assert.strictEqual(L.resetLabel('ko', 'tips'), '사용법 안내 기록');
});
t('기능 소개: 문구는 한국어·영어 둘 다 있고, 소개 이름마다 제목·본문이 있다', () => {
  for (const lang of ['ko', 'en']) {
    for (const id of L.TIP_IDS) for (const k of ['t', 'b']) assert.ok(I.t(lang, 'tip.' + id + '.' + k) !== 'tip.' + id + '.' + k, lang + ' tip.' + id + '.' + k);
    for (const k of ['tip.ok', 'tip.later', 'tipg.title', 'tipg.show', 'menu.tips', 'menu.tips.on', 'menu.tips.off']) assert.ok(I.t(lang, k) !== k, lang + ' ' + k);
  }
  assert.strictEqual(I.t('ko', 'tip.ok'), '알겠어요'); assert.strictEqual(I.t('ko', 'tip.later'), '다음에');
});
t('기능 소개: main 은 setup.json 에 쓰지 않고 보낸 값을 다시 거르며, 개발용 홈은 파일을 만들지 않는다', () => {
  const m = srcText('main/tips.js');
  assert.ok(!/setup\.json|saveSetup/.test(m.replace(/\/\/.*$/gm, '')));
  assert.ok(/SYS\.fromMain\(e\)/.test(m) && /cleanFacts/.test(m) && /cleanBlockers/.test(m));
  assert.ok(/const enabled = \(\) => FAKE \|\| \(!!ROOT && MANAGED\)/.test(m));
  assert.ok(/MARU_APP_UI=tips/.test(m));
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  for (const ch of ['tips:get', 'tips:pick', 'tips:ok', 'tips:used', 'tips:set-off']) { assert.ok(pre.includes("'" + ch + "'"), ch); assert.ok(m.includes("'" + ch + "'"), ch); }
});
t('기능 소개: 화면은 말풍선(알겠어요·다음에·창 끝 8px·뒤집기)과 메뉴 두 줄, 안내 창을 가진다', () => {
  const r = srcText('renderer/renderer-tips.js'); const rd = srcText('renderer/renderer.js'); const css = srcText('renderer/style.css'); const html = srcText('renderer/index.html');
  assert.ok(/TIP_EDGE = 8/.test(r) && /opp\[dir\]/.test(r) && /tip\.ok/.test(r) && /tip\.later/.test(r));
  assert.ok(/tipsGuideOpen/.test(rd) && /tipsToggle/.test(rd) && /menu\.tips\.on/.test(rd));
  assert.ok(/\.tip\.d-right::before/.test(css) && /\.tip \.btn\.no/.test(css) && /\.gd-row/.test(css));
  assert.ok(/id="dlg-tips"/.test(html) && /renderer-tips\.js/.test(html) && /lib\/tips\.js/.test(html));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(r.replace(/\/\/.*$/gm, '').replace(/'#[a-z-]+[^']*'/g, '')), '색값을 직접 쓰지 않는다');
  assert.ok(!/pick\(/.test(r.split('tipsGuideShow')[1] || ''), '「보기」는 하루 개수를 거치지 않는다');
});

// ---- 오늘의 재주(docs/specs/tricks.md) ----
const TK = L.TRICK_IDS;
const tfacts = (over) => ({ managed: true, setup: SETUP, projects: 0, widgets: 0, briefs: 0, telegram: false, ...(over || {}) });
const tkSt = (trick, over) => ({ ...L.defaultTipsState(), ...(over || {}), trick: { seen: {}, used: {}, shown: {}, ...(trick || {}) } });
const trick = (o) => L.pickTrick({ now: NOW, state: L.defaultTipsState(), facts: tfacts(), blockers: {}, ...o });
t('pickTrick: 일곱 재주가 정해진 순서이고 첫날은 cal, 점 줄은 첫 칸이 오늘', () => {
  assert.deepStrictEqual(TK, ['cal', 'widget', 'brief', 'proj', 'mac', 'squad', 'tg']);
  const r = trick();
  assert.strictEqual(r.id, 'cal'); assert.strictEqual(r.again, false); assert.strictEqual(r.n, 1);
  assert.deepStrictEqual(r.dots, ['today', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest']);
});
t('pickTrick: 같은 날에는 같은 칸이고, 안 켠 날이 있어도 칸을 건너뛰지 않는다', () => {
  let st = L.trickShownState(L.defaultTipsState(), 'cal', NOW);
  const same = L.pickTrick({ now: NOW + H, state: st, facts: tfacts(), blockers: {} });
  assert.strictEqual(same.id, 'cal'); assert.strictEqual(same.again, true);
  const later = L.pickTrick({ now: NOW + 5 * 24 * H, state: st, facts: tfacts(), blockers: {} });
  assert.strictEqual(later.id, 'widget'); assert.strictEqual(later.n, 2); assert.strictEqual(later.dots[0], 'past');
});
t('pickTrick: 하루 한도를 말풍선과 함께 쓴다(말풍선↔카드)', () => {
  const afterTip = L.tipShownState(L.defaultTipsState(), 'mem', NOW);
  assert.strictEqual(L.pickTrick({ now: NOW + H, state: afterTip, facts: tfacts(), blockers: {} }).id, null);
  assert.strictEqual(L.pickTrick({ now: NOW + 24 * H, state: afterTip, facts: tfacts(), blockers: {} }).id, 'cal');
  const afterCard = L.trickShownState(L.defaultTipsState(), 'cal', NOW);
  assert.strictEqual(afterCard.lastShownAt, iso(NOW));
  assert.strictEqual(L.pickTip({ now: NOW + H, state: afterCard, facts: base({ memories: 10 }), blockers: {} }).id, null);
});
t('pickTrick: 봄·다음에·3번째는 다음에를 눌러도 봄', () => {
  let st = L.trickShownState(L.defaultTipsState(), 'cal', NOW);
  assert.ok(st.trick.seen.cal && st.trick.shown.cal === 1);
  st = L.trickLaterState(st, 'cal'); assert.ok(!st.trick.seen.cal);
  assert.strictEqual(L.pickTrick({ now: NOW + 24 * H, state: st, facts: tfacts(), blockers: {} }).id, 'cal');
  st = L.trickShownState(L.trickLaterState(L.trickShownState(st, 'cal', NOW + 24 * H), 'cal'), 'cal', NOW + 48 * H);
  assert.strictEqual(st.trick.shown.cal, 3);
  st = L.trickLaterState(st, 'cal'); assert.ok(st.trick.seen.cal);
  assert.strictEqual(L.pickTrick({ now: NOW + 72 * H, state: st, facts: tfacts(), blockers: {} }).id, 'widget');
});
t('pickTrick: 씀 신호(위젯·예약·프로젝트·tips 의 proj·텔레그램)는 소개하지 않고 씀으로 적는다', () => {
  const r = trick({ facts: tfacts({ widgets: 1, briefs: 1, projects: 1, telegram: true }), state: tkSt({ seen: { cal: iso(NOW - 24 * H) } }) });
  assert.deepStrictEqual(r.mark.sort(), ['brief', 'proj', 'tg', 'widget']);
  assert.strictEqual(r.id, 'mac'); assert.strictEqual(r.n, 6);
  assert.strictEqual(trick({ state: tkSt({ seen: { cal: iso(NOW - 24 * H), widget: iso(NOW - 24 * H), brief: iso(NOW - 24 * H) } }, { used: { proj: iso(NOW - H) } }) }).id, 'mac');
  assert.strictEqual(trick({ facts: tfacts({ widgets: 0 }) }).mark.length, 0);
  assert.ok(L.trickUsedState(L.defaultTipsState(), ['mac', 'nope'], NOW).trick.used.mac); assert.ok(!('nope' in L.trickUsedState(L.defaultTipsState(), ['nope'], NOW).trick.used));
});
t('pickTrick: 일곱 칸이 다 봄·씀이면 더 뜨지 않고, 마지막 카드는 last', () => {
  const seen = {}; for (const id of TK.slice(0, 6)) seen[id] = iso(NOW - 24 * H);
  const r = trick({ state: tkSt({ seen }) });
  assert.strictEqual(r.id, 'tg'); assert.strictEqual(r.last, true); assert.strictEqual(r.n, 7);
  const all = {}; for (const id of TK) all[id] = iso(NOW - 24 * H);
  assert.strictEqual(trick({ state: tkSt({ seen: all }) }).id, null);
  assert.strictEqual(trick({ state: tkSt({ used: all }) }).id, null);
});
t('pickTrick: 끔·개발용 홈·첫 설정 전·첫 만남 24시간·겹침이면 띄우지 않는다', () => {
  assert.strictEqual(trick({ state: stOf({ off: true }) }).id, null);
  assert.strictEqual(trick({ facts: tfacts({ managed: false }) }).id, null);
  assert.strictEqual(trick({ facts: tfacts({ setup: { doneAt: null } }) }).id, null);
  assert.strictEqual(trick({ facts: tfacts({ setup: { ...SETUP, metAt: iso(NOW - 2 * H) } }) }).id, null);
  assert.strictEqual(trick({ facts: tfacts({ setup: { ...SETUP, metAt: iso(NOW - 25 * H) } }) }).id, 'cal');
  for (const k of ['meeting', 'modal', 'ask', 'update', 'busy']) assert.strictEqual(trick({ blockers: { [k]: true } }).id, null, k);
});
t('trick 칸: 저장하고 읽는다. 모르는 이름·나쁜 값은 버리고 4KB 안에 든다', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'trick-')); const f = path.join(dir, 'data', 'tips.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let st = L.trickShownState(L.defaultTipsState(), 'cal', NOW); st = L.trickUsedState(st, TK, NOW);
  for (const id of TK) st = L.trickShownState(st, id, NOW);
  assert.strictEqual(L.saveTipsState(f, st), true);
  const back = L.loadTipsState(f); assert.deepStrictEqual(back.trick.used && Object.keys(back.trick.used).sort(), [...TK].sort());
  assert.ok(fs.statSync(f).size < 4096);
  const v = L.validateTipsState({ v: 1, trick: { seen: { cal: iso(NOW), nope: iso(NOW), mac: 'bad' }, used: [], shown: { cal: 2, tg: -1, proj: 1.5 } } });
  assert.deepStrictEqual(v.trick, { seen: { cal: iso(NOW) }, used: {}, shown: { cal: 2 } });
  assert.deepStrictEqual(L.validateTipsState({ v: 1 }).trick, { seen: {}, used: {}, shown: {} });
});
t('오늘의 재주: 문구는 한국어·영어 둘 다 있다', () => {
  for (const lang of ['ko', 'en']) {
    for (const id of TK) for (const k of ['t', 'ex']) assert.ok(I.t(lang, 'trick.' + id + '.' + k) !== 'trick.' + id + '.' + k, lang + ' ' + id + k);
    for (const k of ['trick.label', 'trick.n', 'trick.aria', 'trick.try', 'trick.later', 'trick.today', 'trick.eg', 'trick.finale']) assert.ok(I.t(lang, k) !== k, lang + ' ' + k);
  }
  assert.strictEqual(I.t('ko', 'trick.label'), '오늘의 재주'); assert.strictEqual(I.t('en', 'trick.aria', { n: 3 }), 'Trick 3 of 7'); assert.strictEqual(I.t('ko', 'trick.n', { n: 2 }), '재주 2/7');
});
t('오늘의 재주: main 은 신호를 직접 채우고 이름을 대조하며, 화면은 앵커·접근성·변수 색을 가진다', () => {
  const m = srcText('main/tips.js'); const r = srcText('renderer/renderer-tips.js'); const css = srcText('renderer/style.css'); const rd = srcText('renderer/renderer.js');
  for (const ch of ['tips:trick', 'tips:trick-used', 'tips:trick-later']) { assert.ok(m.includes("'" + ch + "'"), ch); assert.ok(srcText('preload.js').includes("'" + ch + "'"), ch); }
  assert.ok(/trickSignals/.test(m) && /L\.TRICK_IDS\.includes\(id\)/.test(m) && /MARU_APP_TRICK/.test(m));
  assert.ok(/@MX:ANCHOR \[trick-pick\]/.test(srcText('lib/tips.js')) && /@MX:ANCHOR \[trick-ipc\]/.test(m) && /@MX:ANCHOR \[trick-card\]/.test(r));
  assert.ok(/role', 'img'/.test(r) && /trick\.aria/.test(r) && /trick\.n/.test(r));
  assert.ok(/trickSlot\(frag/.test(srcText('renderer/renderer-read.js')) && /trickWatch\(\)/.test(srcText('renderer/renderer-read.js')));
  assert.ok(/ex\.trick/.test(rd) && !/readSendNow/.test(r), '시작 화면 단추와 「해 보기」는 보내지 않는다');
  assert.ok(/--trick-gold:#/.test(css) && /\.trick-dots \.td\.today/.test(css));
  const blk = css.split('.trick-card{')[1].split('.gd-list{')[0];
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(blk), '카드 CSS 에 색값을 직접 쓰지 않는다');
});
