'use strict';
// 마크다운·읽기 답변·답변 화면 블록(surfaceParse·talkParse)·보내기 판정
const { assert, L, I, fs, path, t, srcText, tl, APP_DIR } = require('./helpers');
t('rcMarkerOk: 마커는 켜 달라고 한 직후, 새 훅 기록이 없을 때만', () => {
  const K = L.rcMarkerOk; const N = 10000000; const M = L.RC_MARKER_MS; assert.strictEqual(M, 300000);
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: NaN, now: N }), true);
  assert.strictEqual(K({ asked: null, askedAt: 0, now: N }), false, '요청 없음(모델·문서가 찍은 글자)'); assert.strictEqual(K({ now: N }), false); assert.strictEqual(K(), false);
  assert.strictEqual(K({ asked: 'off', askedAt: N - 1000, now: N }), false, '끄는 중에는 받지 않는다');
  assert.strictEqual(K({ asked: 'on', askedAt: N - M + 1, now: N }), true, '5분 직전'); assert.strictEqual(K({ asked: 'on', askedAt: N - M, now: N }), false, '정확히 5분'); assert.strictEqual(K({ asked: 'on', askedAt: N - M - 1, now: N }), false);
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 500, now: N }), false, '요청보다 새 훅 기록');
  assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 1000, now: N }), true, '같은 시각은 새롭지 않다'); assert.strictEqual(K({ asked: 'on', askedAt: N - 1000, hookAt: N - 2000, now: N }), true, '요청보다 오래된 기록');
  assert.strictEqual(K({ asked: 'on', askedAt: N + 5, now: N }), false, '미래의 요청'); assert.strictEqual(K({ asked: 'on', askedAt: NaN, now: N }), false); assert.strictEqual(K({ asked: 'on', askedAt: N - 1, now: NaN }), false);
});
t('rcView: 증거·요청·60초 경계의 모든 갈래', () => {
  const V = L.rcView; const N = 1000000; const P = L.RC_PENDING_MS; assert.strictEqual(P, 60000);
  assert.strictEqual(V({ now: N }), 'off', '증거 없음');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 5, now: N }), 'off'); assert.strictEqual(V({ hookRc: true, hookAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ seenAt: N - 5, now: N }), 'on', '터미널 마커만'); assert.strictEqual(V({ seenAt: 0, now: N }), 'off');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 10, seenAt: N - 5, now: N }), 'on'); assert.strictEqual(V({ hookRc: false, hookAt: N - 5, seenAt: N - 10, now: N }), 'off');
  assert.strictEqual(V({ hookRc: false, hookAt: N - 5, seenAt: N - 5, now: N }), 'on', '같은 시각이면 마커');
  assert.strictEqual(V({ hookRc: 'true', hookAt: N - 5, now: N }), 'off'); assert.strictEqual(V({ hookRc: true, hookAt: NaN, now: N }), 'off');
  // 진행 중(60초 안): 새 증거가 없거나 반대면 진행 중, 같은 방향이면 증거
  assert.strictEqual(V({ asked: 'on', askedAt: N - 1, now: N }), 'turning-on'); assert.strictEqual(V({ asked: 'off', askedAt: N - 1, now: N }), 'turning-off', '이미 꺼져 있어도 증거가 올 때까지');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 1, hookRc: true, hookAt: N - 100, now: N }), 'turning-off', '오래된 증거');
  assert.strictEqual(V({ asked: 'on', askedAt: N - (P - 1), now: N }), 'turning-on', '59.999초');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: true, hookAt: N - 5, now: N }), 'on', '새 증거가 요청과 같다');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, seenAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 10, hookRc: false, hookAt: N - 5, now: N }), 'off');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: false, hookAt: N - 5, now: N }), 'turning-on', '연결이 끝나기 전에 쓴 기록(반대)은 진행 중을 지키지 않는다');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 10, hookRc: true, hookAt: N - 5, now: N }), 'turning-off');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: true, hookAt: N - 10, now: N }), 'turning-on', '같은 시각은 새 증거가 아니다');
  // 60초 뒤
  assert.strictEqual(V({ asked: 'on', askedAt: N - P, now: N }), 'unknown', '정확히 60초'); assert.strictEqual(V({ asked: 'on', askedAt: N - P - 1, now: N }), 'unknown');
  assert.strictEqual(V({ asked: 'off', askedAt: N - P, hookRc: true, hookAt: N - 70000, now: N }), 'unknown');
  assert.strictEqual(V({ asked: 'off', askedAt: N - P, now: N }), 'off', '꺼 달라고 했고 바탕도 꺼짐'); assert.strictEqual(V({ asked: 'on', askedAt: N - P, hookRc: true, hookAt: N - 70000, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: false, hookAt: N - 5, now: N }), 'off', '새 증거(반대)가 있으면 증거');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 100000, hookRc: true, hookAt: N - 5, now: N }), 'on'); assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: true, hookAt: N - 5, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N - 100000, hookRc: true, hookAt: N - 100000, now: N }), 'on', '요청과 같은 시각 증거는 새롭지 않지만 바탕과 요청이 같다');
  // 미래 시각 증거는 now 로 누른다: 요청보다 앞서지 못한다
  assert.strictEqual(V({ asked: 'on', askedAt: N - 10, hookRc: false, hookAt: N + 999999, now: N }), 'turning-on', '미래 at 은 now 로 눌려 새 증거(반대)일 뿐');
  assert.strictEqual(V({ asked: 'off', askedAt: N - 100000, hookRc: true, hookAt: N + 999999, now: N }), 'on');
  assert.strictEqual(V({ asked: 'on', askedAt: N + 50, hookRc: true, hookAt: N + 100, now: N }), 'turning-on', '요청이 미래여도 증거(now)보다 새롭다');
  for (const a of ['x', '', null, undefined, 1, true]) assert.strictEqual(V({ asked: a, askedAt: N - 1, now: N }), 'off', String(a));
  assert.strictEqual(V({ asked: 'on', askedAt: NaN, now: N }), 'off'); assert.strictEqual(V(), 'off'); assert.strictEqual(V(null), 'off');
  assert.ok(['off', 'on', 'turning-on', 'turning-off', 'unknown'].includes(V({ asked: 'on', askedAt: 5, now: NaN })));
});
t('rcCanSend: 보내도 되는 때와 이유', () => {
  const ok = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, cc: true, view: 'off', quietMs: 400, ready: false }; const C = (o) => L.rcCanSend({ ...ok, ...o });
  const R = (o) => assert.deepStrictEqual(C(o), { ok: false, reason: o.__r }); void R;
  assert.deepStrictEqual(C({}), { ok: true }); assert.deepStrictEqual(C({ view: 'on' }), { ok: true });
  assert.deepStrictEqual(C({ quietMs: 399 }), { ok: false, reason: 'not-ready' }, 'idle 은 400ms 조용해야'); assert.deepStrictEqual(C({ quietMs: undefined }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ quietMs: 5000 }), { ok: true });
  assert.deepStrictEqual(C({ state: 'busy' }), { ok: false, reason: 'busy' }, '작업 중에는 보내지 않는다');
  assert.deepStrictEqual(C({ state: 'none', ready: true }), { ok: true }); assert.deepStrictEqual(C({ state: 'none', ready: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ state: 'none', ready: 'yes' }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(C({ hasTerm: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(C({ cc: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(C({ cc: undefined }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(C({ shellFront: true }), { ok: false, reason: 'shell' });
  assert.deepStrictEqual(C({ bracketed: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(C({ bracketed: undefined }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(C({ state: 'waiting' }), { ok: false, reason: 'waiting' });
  for (const st of ['pending', 'exited', 'unavailable', 'unknown', '', undefined]) assert.deepStrictEqual(C({ state: st }), { ok: false, reason: 'not-ready' }, String(st));
  assert.deepStrictEqual(C({ dirty: true }), { ok: false, reason: 'draft' }); assert.deepStrictEqual(C({ dirty: true, state: 'waiting' }), { ok: false, reason: 'waiting' }, '권한 질문이 먼저'); assert.deepStrictEqual(C({ dirty: true, state: 'busy' }), { ok: false, reason: 'busy' });
  assert.deepStrictEqual(C({ view: 'unknown' }), { ok: false, reason: 'unknown' }, 'unknown 은 보내지 않는다'); assert.deepStrictEqual(C({ view: 'unknown', state: 'none', ready: true }), { ok: false, reason: 'unknown' });
  assert.deepStrictEqual(C({ view: 'turning-on' }), { ok: false, reason: 'pending' }); assert.deepStrictEqual(C({ view: 'turning-off' }), { ok: false, reason: 'pending' });
  assert.deepStrictEqual(C({ shellFront: true, hasTerm: false }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(L.rcCanSend(), { ok: false, reason: 'no-session' });
});
t('원격 토글 시나리오: 이력 불러오기 뒤 거부, 마커·진행 중·unknown 흐름', () => {
  // 방향키로 이력을 불러오면 draft 가 켜져 보내지 않는다
  let draft = L.draftStep(false, '\x1b[A'); const send = (o) => L.rcCanSend({ hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: draft, cc: true, view: 'off', quietMs: 1000, ...o });
  assert.deepStrictEqual(send(), { ok: false, reason: 'draft' }); draft = L.draftStep(draft, '\x15'); assert.deepStrictEqual(send(), { ok: true }, 'Ctrl+U 로 비우면 보낸다');
  // 요청 없이 마커가 찍혀도 증거가 아니다(main 은 rcMarkerOk 가 true 일 때만 seenAt 을 적는다)
  const N = 5e6; assert.strictEqual(L.rcMarkerOk({ asked: null, askedAt: 0, hookAt: NaN, now: N }), false);
  // 켜 달라고 했고 마커가 받아들여진 뒤 → on 이 되고, 다음 누름은 끄기
  const askedAt = N - 3000; assert.strictEqual(L.rcMarkerOk({ asked: 'on', askedAt, hookAt: NaN, now: N }), true);
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N, now: N }), 'on');
  // 마커 뒤 더 새로운 훅 기록(꺼짐)이 오면 그것이 이긴다
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N - 1000, hookRc: false, hookAt: N, now: N }), 'turning-on', '60초 안에서는 반대 훅 기록이 와도 진행 중');
  assert.strictEqual(L.rcView({ asked: 'on', askedAt, seenAt: N - 1000, hookRc: false, hookAt: N + 1, now: N + 61000 }), 'off', '60초 뒤에는 새 증거가 이긴다');
  // 60초 지나 unknown 이면 클릭은 거부
  const v = L.rcView({ asked: 'on', askedAt: N - 61000, now: N }); assert.strictEqual(v, 'unknown'); assert.deepStrictEqual(send({ view: v }), { ok: false, reason: 'unknown' });
});
t('원격 토글 연결: main 은 고정 문장만 쓰고, 렌더러·메뉴·i18n·preload 가 맞물린다', () => {
  const main = srcText('main.js'); const pre = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const rd = srcText('renderer/renderer.js'); const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(main.includes("const RC_COMMAND = '\\x1b[200~/remote-control\\x1b[201~\\r';"), '고정 문장');
  const fn = main.slice(main.indexOf('function rcToggle('), main.indexOf("ipcMain.handle('rc:toggle'"));
  const snd = main.slice(main.indexOf('function rcSend('), main.indexOf('let rcConfirming'));
  assert.strictEqual((snd.match(/TUI\.write\(/g) || []).length, 1); assert.ok(snd.includes("TUI.write(w, RC_COMMAND, 'rc')"));
  assert.strictEqual((fn.match(/term\.write\(/g) || []).length, 0, 'rcToggle 는 rcSend 로만 쓴다'); assert.strictEqual((fn.match(/rcSend\(/g) || []).length, 2, '보통 길과 승인된 길');
  assert.ok(/L\.rcCanSend\(/.test(fn) && /L\.rcCanSendConfirmed\(/.test(fn) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?confirmBox\((?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?tr\('rc\.confirm\.title'\)/.test(fn) && !/setTimeout/.test(fn), '확인 창 한 번, 시간 제한 없음');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?trackRc\(\);/.test(main) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?sendToRenderer\('ui:rc-fail', w\.id\)/.test(main) && /L\.rcOnFailed\(/.test(main));
  assert.ok(/onRcFail/.test(pre) && /window\.maru\.onRcFail\(/.test(rd) && /termOpenFocus\(\)/.test(rd.slice(rd.indexOf('async function rcClick'), rd.indexOf('window.maru.onRcFail'))), '성공하면 터미널을 열고 포커스');
  assert.ok(/S\.picking \|\| S\.closing \|\| S\.quitAsking \|\| S\.restarting/.test(fn) && /w\.id !== S\.activeId/.test(fn) && /L\.rcCanSend\(/.test(fn) && /sendCtxOf\(w, now\), view \}/.test(fn));
  assert.ok(!/typedN/.test(fn.replace(/\/\/.*/g, '')), 'typedN 은 올리지 않는다');
  const ctx = main.slice(main.indexOf('function sendCtxOf('), main.indexOf('function rcToggle(')); // rcToggle 과 읽기 화면 입력창이 같이 쓰는 입력 모음
  assert.ok(/L\.fillStep\(/.test(ctx) && /(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?claudeUpNow\(w\)/.test(ctx), 'none 의 준비 판정은 prefillChild 와 같은 fillStep');
  assert.ok(/L\.rcMarkerOk\(/.test(main), '마커는 rcMarkerOk 를 거친다');
  assert.ok(/ipcMain\.handle\('rc:toggle', \(e, id\) => \{\n  const w = (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?wsFrom\(e, id\);/.test(main), '발신자·작업 공간 검사');
  assert.ok(/rc: (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?rcViewOf\(w, rec, now\)/.test(main) && /L\.rcScan\(w\.rcTail, d\)/.test(main) && /L\.draftStep\(w\.draft, data\)/.test(main));
  assert.strictEqual((main.match(/rcReset\(w\)/g) || []).length >= 6, true, 'pty 가 새로 뜨거나 끝나는 모든 자리에서 초기화');
  assert.strictEqual((main.match(/w\.draft = true/g) || []).length, 10, '프로그램이 입력줄에 채우는 열 자리(writePrompt·files:drop·prefillChild·첫 만남·MCP 창의 /mcp 열기 mcp:fill·입력창 첫 메시지 길 readSendFirst·슬래시 명령 길 readSendChecked·멈춘 뒤 보내기 readSendStopped·멈추기에서 글이 남은 경우 read:stop·Ctrl+C 뒤 비워졌다고 확인하지 못한 경우 read:stop)');
  const mi = main.slice(main.indexOf("label: tr('menu.rc')"), main.indexOf("label: tr('menu.rc')") + 260);
  assert.ok(/label: (?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?tr\('menu\.rc'\)/.test(main) && !/accelerator/.test(mi.split('click')[0]), '메뉴에 단축키 없음');
  assert.ok(/(?:(?:ST|ASK|WS|SYS|OPEN|READ|KIDS|INBOX|S)\.)?sendToRenderer\('ui:rc-toggle'\)/.test(mi) && !/rcToggle\(/.test(mi), '메뉴는 렌더러의 같은 처리를 거친다(main 이 직접 부르지 않는다)');
  assert.ok(/onRcToggle\(\(\) => \{ rcClick\(\); \}\)/.test(rd) && /ui:rc-toggle/.test(pre));
  assert.ok(/async function rcClick\(\) \{[^]*?modalOpen\(\) \|\| detailOpen[^]*?window\.maru\.rcToggle/.test(rd), '단추·메뉴 모두 열린 창·상세 화면을 확인');
  assert.ok(/rcToggle: \(id\) => ipcRenderer\.invoke\('rc:toggle', String\(id\)\)/.test(pre));
  assert.ok(/id="rc-toggle"[^>]*role="switch"[^>]*aria-checked="false"/.test(html) && /<button type="button" id="rc-toggle"/.test(html));
  assert.ok(/window\.maru\.rcToggle\(activeId\)/.test(rd) && !/rc-toggle'\)\.focus\(/.test(rd), '렌더 때 포커스를 훔치지 않는다');
  const I = require('../i18n.js'); const keys = Object.keys(I.STR.ko).filter((k) => k.startsWith('rc.') || k === 'menu.rc');
  assert.ok(keys.length >= 18); for (const k of keys) { assert.ok(I.STR.en[k], 'en ' + k); assert.ok(!/—/.test(I.STR.ko[k] + I.STR.en[k]), k); }
  for (const st of ['off', 'on', 'turning-on', 'turning-off', 'unknown']) assert.ok(I.STR.ko['rc.label.' + st] && I.STR.en['rc.label.' + st]);
  assert.strictEqual(I.STR.ko['rc.err.draft'], '입력줄에 쓰던 글이 있을 수 있습니다. 보내거나 Ctrl+U 로 비운 뒤 다시 누르세요.');
  for (const r of ['unknown', 'busy', 'pending', 'waiting', 'draft', 'shell', 'not-ready', 'no-session']) assert.ok(I.STR.ko['rc.err.' + r] && I.STR.en['rc.err.' + r], r);
});

t('원격 확인 중에서 승인된 재전송: unknown 만 풀고 나머지 조건은 그대로', () => {
  const base = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, cc: true, quietMs: 1000, view: 'unknown' };
  const K = (o) => L.rcCanSendConfirmed({ ...base, ...o }); const C = (o) => L.rcCanSend({ ...base, ...o });
  assert.deepStrictEqual(C({}), { ok: false, reason: 'unknown' }, 'rcCanSend 의 unknown 거부는 그대로');
  assert.deepStrictEqual(K({}), { ok: true });
  for (const v of ['off', 'on', 'turning-on', 'turning-off', undefined]) assert.deepStrictEqual(K({ view: v }), { ok: false, reason: 'invalid' }, 'unknown 이 아니면 이 길을 쓰지 않는다 ' + v);
  assert.deepStrictEqual(K({ hasTerm: false }), { ok: false, reason: 'no-session' }); assert.deepStrictEqual(K({ cc: false }), { ok: false, reason: 'no-session' });
  assert.deepStrictEqual(K({ shellFront: true }), { ok: false, reason: 'shell' }); assert.deepStrictEqual(K({ bracketed: false }), { ok: false, reason: 'not-ready' });
  assert.deepStrictEqual(K({ state: 'busy' }), { ok: false, reason: 'busy' }); assert.deepStrictEqual(K({ state: 'waiting' }), { ok: false, reason: 'waiting' });
  assert.deepStrictEqual(K({ quietMs: 10 }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(K({ dirty: true }), { ok: false, reason: 'draft' });
  assert.deepStrictEqual(K({ state: 'none', ready: false }), { ok: false, reason: 'not-ready' }); assert.deepStrictEqual(K({ state: 'none', ready: true }), { ok: true });
  assert.deepStrictEqual(L.rcCanSendConfirmed(null), { ok: false, reason: 'invalid' });
});
t('켜기 요청이 꺼짐으로 끝났는가: 요청마다 한 번, 연결된 적이 있으면 알리지 않는다', () => {
  const N = 9e6; const P = L.RC_PENDING_MS; const F = (o) => L.rcOnFailed({ asked: 'on', askedAt: N - P - 1, view: 'off', now: N, seenOn: false, notedAt: 0, ...o });
  assert.strictEqual(F({}), true); assert.strictEqual(F({ askedAt: N - P }), true, '정확히 60초'); assert.strictEqual(F({ askedAt: N - P + 1 }), false, '60초 안');
  assert.strictEqual(F({ asked: 'off' }), false); assert.strictEqual(F({ asked: null }), false);
  for (const v of ['on', 'turning-on', 'turning-off', 'unknown']) assert.strictEqual(F({ view: v }), false, v);
  assert.strictEqual(F({ seenOn: true }), false, '켜진 적이 있으면 나중에 꺼져도 알리지 않는다');
  assert.strictEqual(F({ notedAt: N - P - 1 }), false, '같은 요청은 한 번'); assert.strictEqual(F({ notedAt: N - 5e6 }), true, '새 요청은 다시');
  assert.strictEqual(F({ askedAt: NaN }), false); assert.strictEqual(F({ now: NaN }), false); assert.strictEqual(L.rcOnFailed(), false);
  assert.strictEqual(F({ askedAt: N - L.RC_FAIL_MAX_MS }), true, '정확히 3분'); assert.strictEqual(F({ askedAt: N - L.RC_FAIL_MAX_MS - 1 }), false, '3분 넘으면 낡은 알림은 띄우지 않는다');
  // rcView 의 반환값은 그대로: 켜기 요청 뒤 60초가 지나 새 꺼짐 증거가 오면 off
  assert.strictEqual(L.rcView({ asked: 'on', askedAt: N - 61000, hookRc: false, hookAt: N - 1000, now: N }), 'off');
});
t('승인된 재전송 판정: 표시가 풀렸거나 화면 검사를 못 넘으면 쓰지 않는다', () => {
  const ok = { hasTerm: true, shellFront: false, bracketed: true, state: 'idle', dirty: false, quietMs: 1e6, ready: true, cc: true, view: 'unknown' };
  const V = (o = {}) => L.rcResendVerdict({ boxOk: true, rcAsked: 'on', ...o, ctx: { ...ok, ...(o.ctx || {}) } });
  assert.deepStrictEqual(V(), { act: 'send', asked: 'on' }); assert.deepStrictEqual(V({ rcAsked: 'off' }), { act: 'send', asked: 'off' }); assert.deepStrictEqual(V({ rcAsked: null }), { act: 'send', asked: 'on' });
  assert.deepStrictEqual(V({ boxOk: false }), { act: 'refuse', reason: 'screen' }); assert.deepStrictEqual(V({ boxOk: undefined }), { act: 'refuse', reason: 'screen' });
  for (const v of ['on', 'off', 'turning-on', 'turning-off']) assert.deepStrictEqual(V({ ctx: { view: v } }), { act: 'refuse', reason: 'resolved' }, v);
  assert.deepStrictEqual(V({ ctx: { state: 'busy' } }), { act: 'refuse', reason: 'busy' }); assert.deepStrictEqual(V({ ctx: { dirty: true } }), { act: 'refuse', reason: 'draft' }); assert.deepStrictEqual(V({ ctx: { state: 'waiting' } }), { act: 'refuse', reason: 'waiting' });
  assert.deepStrictEqual(V({ ctx: { cc: false } }), { act: 'refuse', reason: 'no-session' });
  assert.deepStrictEqual(L.rcResendVerdict(), { act: 'refuse', reason: 'resolved' }); assert.deepStrictEqual(L.rcResendVerdict({ ctx: null, boxOk: true }), { act: 'refuse', reason: 'resolved' });
  assert.ok(L.promptBoxCheck(null).ok === false, '화면을 못 받으면 상자 검사는 실패한다');
  const main = srcText('main.js');
  const fn = main.slice(main.indexOf('async function rcToggle('), main.indexOf("ipcMain.handle('rc:toggle'"));
  const after = fn.slice(fn.indexOf('const now2'));
  assert.ok(/readSnapOf\(w\)/.test(fn) && /L\.promptBoxCheck\(snap\)/.test(after) && /L\.rcResendVerdict\(/.test(after), '화면 검사를 쓰기 직전 판정에 넣었다');
  assert.ok(!/await /.test(after), '화면 검사와 쓰기 사이에 await 가 없다');
});
t('입력 출처: touched 문구는 출처에 따라 나뉘고 판정은 출처를 쓰지 않는다', () => {
  const I = require('../i18n.js');
  for (const s of L.READ_TOUCH_SRCS) { assert.strictEqual(L.readTouchedKey('touched', s), 'touched-' + s); assert.ok(I.STR.ko['read.input.touched-' + s] && I.STR.en['read.input.touched-' + s], s); assert.ok(!/—/.test(I.STR.ko['read.input.touched-' + s] + I.STR.en['read.input.touched-' + s])); }
  for (const s of ['user', 'read', 'boot', '', undefined, null, 'x', '__proto__']) assert.strictEqual(L.readTouchedKey('touched', s), 'touched', '직접 입력·모르는 출처는 기존 문구 ' + s);
  for (const k of ['busy', 'draft', 'first-touched', '']) assert.strictEqual(L.readTouchedKey(k, 'rc'), k, 'touched 가 아니면 그대로 ' + k);
  assert.ok(/원격 단추가 터미널에 \/remote-control 을 보냈습니다/.test(I.STR.ko['read.input.touched-rc']) && /「터미널 열기」/.test(I.STR.ko['read.input.touched-rc']));
  for (const k of ['rc.confirm.title', 'rc.confirm.detail', 'rc.confirm.ok', 'rc.note.failed']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  const main = srcText('main.js');
  for (const s of ['rc', 'rate', 'choice', 'stop', 'meet', 'drop', 'sub', 'read', 'user', 'boot']) assert.ok(main.includes("markIn(w, '" + s + "')") || new RegExp("TUI\\.write\\(w, [^\\n]*?, '" + s + "'(?:, term)?\\)").test(main), '출처 ' + s);
  assert.ok(!/ptyInSrc/.test(L.readCanSend.toString()) && !/ptyInSrc|\bsrc\b/.test(srcText('main.js').slice(main.indexOf('function readCtxOf('), main.indexOf('function readCtxOf(') + 2500).replace(/\/\/.*/g, '').replace(/Src/g, '')), '출처는 판정 입력에 들어가지 않는다');
});
t('첫 만남 입구(1.6.3): 「나를 소개하기」는 첫 만남 창을 열고, 창의 「마루에게 보내기」가 평소의 보내기 길(readSend)로 보낸다. 예전 채우기 문구는 남아 있다', () => {
  const rd = srcText('renderer/renderer.js'); const I = require('../i18n.js');
  assert.ok(/\$\('meet-start'\)\.addEventListener\('click', \(\) => openMeet\(\)\)/.test(rd) && !/async function startMeet\b/.test(rd));
  assert.ok(/window\.maru\.readSend\(activeId, text\)/.test(rd) && /Lib\.meetPrompt\(mt\.ans, T, /.test(rd));
  assert.ok(/function termOpenFocus\(\) \{ if \(readTermFolded\) readExpandTerm\(\); else focusTerm\(\); \}/.test(rd));
  assert.strictEqual(I.STR.ko['meet.note.ok'], '터미널 입력줄에 "/first-meeting" 을 채웠습니다. 터미널에서 Enter 를 누르면 시작해요.');
  assert.ok(I.STR.en['meet.note.ok'].includes('terminal input line') && /터미널 입력줄/.test(I.STR.ko['meet.confirm.detail']) && I.STR.en['meet.confirm.detail'].includes('terminal input line'));
});

// ---- 플랜 사용량 띠 ----
t('parseUsage: 정상·방어', () => {
  const ok = JSON.stringify({ v: 1, at: 1790000000, five_hour: { pct: 39.4, resets_at: 1790003000 }, seven_day: { pct: 24, resets_at: 1790300000 } });
  const u = L.parseUsage(ok);
  assert.strictEqual(u.five_hour.pct, 39.4); assert.strictEqual(u.seven_day.resets_at, 1790300000);
  const one = L.parseUsage(JSON.stringify({ v: 1, at: 5, seven_day: { pct: 1, resets_at: 9 } }));
  assert.ok(one && !one.five_hour && one.seven_day);
  assert.strictEqual(L.parseUsage(JSON.stringify({ v: 1, at: 5, five_hour: { pct: 250, resets_at: 9 } })).five_hour.pct, 100);
  assert.strictEqual(L.parseUsage(JSON.stringify({ v: 1, at: 5, five_hour: { pct: -5, resets_at: 9 } })).five_hour.pct, 0);
  for (const bad of [null, 5, '', 'x', '[]', '{}', '{"v":2,"at":5,"five_hour":{"pct":1,"resets_at":9}}', '{"v":1,"at":"5","five_hour":{"pct":1,"resets_at":9}}',
    '{"v":1,"at":5,"five_hour":{"pct":"1","resets_at":9}}', '{"v":1,"at":5,"five_hour":{"pct":1}}', '{"v":1,"at":5}', '{"v":1,"at":5,"five_hour":{"pct":null,"resets_at":9}}', 'x'.repeat(5000)]) assert.strictEqual(L.parseUsage(bad), null, String(bad).slice(0, 30));
});
t('usageView: 단계·만료·경과', () => {
  const now = 1790000000000;
  const u = L.parseUsage(JSON.stringify({ v: 1, at: 1789999940, five_hour: { pct: 38.6, resets_at: 1790002700 }, seven_day: { pct: 83, resets_at: 1790000000 - 10 } }));
  const v = L.usageView(u, now);
  assert.strictEqual(v.ageMs, 60000);
  const [f, w] = v.windows;
  assert.deepStrictEqual([f.key, f.pct, f.resetMs, f.expired, f.level], ['five_hour', 39, 2700000, false, 'ok']);
  assert.deepStrictEqual([w.key, w.pct, w.expired, w.level, w.resetMs], ['seven_day', 0, true, 'ok', 0]);
  assert.deepStrictEqual([79, 80, 94, 95, 100].map((p) => L.usageLevel(p)), ['ok', 'warn', 'warn', 'crit', 'crit']);
  assert.strictEqual(L.usageView(null, now), null);
  assert.strictEqual(L.usageView({ v: 1, at: 1 }, now), null);
  assert.strictEqual(L.usageView(u, 1000).ageMs, 0, '미래의 at 은 0');
});
t('fmtUsageReset·fmtUsageAge', () => {
  const r = (ms) => L.fmtUsageReset({ expired: false, resetMs: ms });
  assert.deepStrictEqual(r(45 * 60000), { key: 'usage.reset.min', params: { n: 45 } });
  assert.deepStrictEqual(r(1000), { key: 'usage.reset.min', params: { n: 1 } });
  assert.deepStrictEqual(r(3600000), { key: 'usage.reset.hour', params: { n: 1 } });
  assert.deepStrictEqual(r(3.5 * 3600000), { key: 'usage.reset.hour', params: { n: 3 } });
  assert.deepStrictEqual(r(86400000 * 4 + 5), { key: 'usage.reset.day', params: { n: 4 } });
  assert.strictEqual(L.fmtUsageReset({ expired: true, resetMs: 0 }).key, 'usage.reset.done');
  assert.strictEqual(L.fmtUsageAge(30000).key, 'usage.age.now');
  assert.deepStrictEqual(L.fmtUsageAge(5 * 60000), { key: 'usage.age.min', params: { n: 5 } });
  assert.deepStrictEqual(L.fmtUsageAge(3 * 3600000), { key: 'usage.age.hour', params: { n: 3 } });
  assert.strictEqual(L.fmtUsageAge(2 * 86400000).key, 'usage.age.day');
  assert.strictEqual(I.t('ko', 'usage.reset.min', { n: 45 }), '45분 후 초기화');
  assert.strictEqual(I.t('en', 'usage.reset.hour', { n: 3 }), 'resets in 3h');
  assert.strictEqual(I.t('ko', 'usage.age.min', { n: 1 }), '1분 전 업데이트');
});
t('usage i18n ko/en 키 일치 + 하단 띠 마크업', () => {
  const ks = (l) => Object.keys(I.STR[l]).filter((k) => k.startsWith('usage.')).sort();
  assert.deepStrictEqual(ks('ko'), ks('en')); assert.ok(ks('ko').length >= 13);
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(/<section class="usage" id="usage" role="group"[^>]*aria-label="[^"]+"[^>]*hidden>/.test(html), '사용량은 처음엔 hidden(데이터가 있을 때만 위젯 usage 의 칩이 보인다)');
  assert.ok(html.indexOf('id="cols"') < html.indexOf('id="usage"') && html.indexOf('id="usage"') < html.indexOf('id="setup"'), '.cols 다음, 대화상자 앞');
  const rdj = srcText('renderer/renderer.js');
  assert.ok(/const \{ usage: \w+, \.\.\.rest \} = p;[^]*?const key = JSON\.stringify\(rest\);/.test(rdj) && !/JSON\.stringify\(p\)/.test(rdj.slice(rdj.indexOf('async function poll()'), rdj.indexOf('async function poll()') + 600)), 'usage 는 패널 키에서 제외');
  assert.strictEqual((html.match(/role="meter"/g) || []).length, 2);
  assert.ok(!/aria-live/.test(html.slice(html.indexOf('id="usage"'), html.indexOf('</section>', html.indexOf('id="usage"')))));
});

// ---- mdParse ----
const mdTxt = (inl) => inl.map((p) => p.v).join('');
const mdB = (s) => L.mdParse(s).blocks;
t('mdParse 제목 단계와 #### 는 3단계', () => {
  const b = mdB('# 하나\n## 둘\n### 셋\n#### 넷\n####### 일곱');
  assert.deepStrictEqual(b.map((x) => x.t + (x.level || '')), ['h1', 'h2', 'h3', 'h3', 'p']);
  assert.deepStrictEqual(b[0].inl, [{ s: 'text', v: '하나' }]);
});
t('mdParse 이어진 줄은 한 문단, 빈 줄은 문단 나눔', () => {
  assert.deepStrictEqual(mdB('첫째 줄\n둘째 줄\n\n다음 문단'), [{ t: 'p', inl: [{ s: 'text', v: '첫째 줄 둘째 줄' }] }, { t: 'p', inl: [{ s: 'text', v: '다음 문단' }] }]);
});
t('mdParse 순서 없는 목록과 순서 있는 목록', () => {
  const b = mdB('- 가\n* 나\n\n3. 다\n4. 라');
  assert.strictEqual(b.length, 2);
  assert.deepStrictEqual([b[0].t, b[0].items.map((i) => mdTxt(i.inl))], ['ul', ['가', '나']]);
  assert.deepStrictEqual([b[1].t, b[1].start, b[1].items.map((i) => mdTxt(i.inl))], ['ol', 3, ['다', '라']]);
});
t('mdParse 하위 목록: 한 단계, 깊은 들여쓰기도 한 단계', () => {
  const b = mdB('- 상위\n  - 하위1\n      - 깊은\n- 둘째\n  1. 번호');
  assert.strictEqual(b.length, 1);
  assert.deepStrictEqual(b[0].items[0].sub, { t: 'ul', items: [{ inl: [{ s: 'text', v: '하위1' }] }, { inl: [{ s: 'text', v: '깊은' }] }] });
  assert.strictEqual(b[0].items[1].sub.t, 'ol'); assert.strictEqual(b[0].items[1].sub.start, 1);
  assert.ok(!('sub' in b[0].items[1].sub.items[0]));
});
t('mdParse 목록 이어 쓴 줄은 항목에 붙고, **굵게** 줄은 목록이 아니다', () => {
  const b = mdB('- 가\n  이어서\n**굵게** 문단');
  assert.strictEqual(mdTxt(b[0].items[0].inl), '가 이어서');
  assert.strictEqual(b[1].t, 'p'); assert.strictEqual(b[1].inl[0].s, 'b');
});
t('mdParse 표: 구분 줄 있음, 정렬만 뽑고 버린다', () => {
  const b = mdB('| 이름 | 값 | 수 | 끝 |\n|---|:--:|--:|:--|\n| a | b | c | d |\n| e | f | g | h |');
  assert.strictEqual(b.length, 1);
  assert.strictEqual(b[0].t, 'table');
  assert.deepStrictEqual(b[0].align, [null, 'center', 'right', 'left']);
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['이름', '값', '수', '끝']);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']]);
});
t('mdParse 표: 구분 줄 없어도 첫 줄이 머리줄', () => {
  const b = mdB('| a | b |\n| c | d |');
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['a', 'b']);
  assert.deepStrictEqual(b[0].align, [null, null]);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['c', 'd']]);
});
t('mdParse 표: 칸 수가 다른 행은 채우거나 버린다, \\| 는 글자', () => {
  const b = mdB('| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 | 5 |\n| x \\| y | `z` | w |');
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['1', '', ''], ['1', '2', '3'], ['x | y', 'z', 'w']]);
  assert.deepStrictEqual(b[0].rows[0][1], []);
  assert.deepStrictEqual(b[0].rows[2][1], [{ s: 'c', v: 'z' }]);
});
t('mdParse 코드 펜스: 언어 이름, 안의 #·|·** 는 해석하지 않는다', () => {
  const b = mdB('```js\n# 제목 아님\n| a | b |\n**x**\n```\n뒤 문단\n~~~\n물결\n~~~');
  assert.deepStrictEqual(b[0], { t: 'code', lang: 'js', text: '# 제목 아님\n| a | b |\n**x**' });
  assert.strictEqual(b[1].t, 'p');
  assert.deepStrictEqual(b[2], { t: 'code', lang: '', text: '물결' });
  assert.strictEqual(b.length, 3);
});
t('mdParse 닫히지 않은 펜스는 글 끝까지 코드, 짧은 닫는 줄은 닫지 못한다', () => {
  assert.deepStrictEqual(mdB('```py\nprint(1)\n\n# 끝'), [{ t: 'code', lang: 'py', text: 'print(1)\n\n# 끝', open: true }]); // 닫는 펜스가 없으면 open
  assert.deepStrictEqual(mdB('```py\nprint(1)\n```'), [{ t: 'code', lang: 'py', text: 'print(1)' }]); // 닫혔으면 open 키가 없다
  const b = mdB('````\n```\n안\n````');
  assert.strictEqual(b[0].text, '```\n안'); assert.strictEqual(b.length, 1);
});
t('mdParse 인용: 이어진 > 줄을 한 블록으로, 줄은 따로', () => {
  const b = mdB('>\n> 첫째\n> 둘째\n>\n>\n> 셋째\n>\n문단');
  assert.deepStrictEqual(b[0], { t: 'quote', lines: [[{ s: 'text', v: '첫째' }], [{ s: 'text', v: '둘째' }], [], [{ s: 'text', v: '셋째' }]] });
  const rd = srcText('renderer/renderer.js');
  assert.ok(/for \(const ln of Array\.isArray\(b\.lines\) \? b\.lines : \[b\.inl\]\)/.test(rd), '화면이 줄마다 따로 그린다');
  assert.strictEqual(b[1].t, 'p');
});
t('mdParse 구분선과 표 구분 줄의 구별', () => {
  assert.deepStrictEqual(mdB('---\n***\n___\n- - -').map((x) => x.t), ['hr', 'hr', 'hr', 'hr']);
  assert.deepStrictEqual(mdB('글\n\n---\n\n글').map((x) => x.t), ['p', 'hr', 'p']);
  const b = mdB('| a | b |\n|---|---|\n| 1 | 2 |');
  assert.deepStrictEqual(b.map((x) => x.t), ['table']);
  assert.strictEqual(mdB('|---|').length, 1); assert.strictEqual(mdB('|---|')[0].t, 'table');
  assert.strictEqual(mdB('--').length, 1); assert.strictEqual(mdB('--')[0].t, 'p');
});
t('mdParse 굵게·코드, 코드 안의 **, 닫히지 않은 표시', () => {
  assert.deepStrictEqual(mdB('가 **나** 다 `라` 마')[0].inl, [{ s: 'text', v: '가 ' }, { s: 'b', v: '나' }, { s: 'text', v: ' 다 ' }, { s: 'c', v: '라' }, { s: 'text', v: ' 마' }]);
  assert.deepStrictEqual(mdB('`a **b** c`')[0].inl, [{ s: 'c', v: 'a **b** c' }]);
  assert.deepStrictEqual(mdB('열림 **굵게 안닫힘')[0].inl, [{ s: 'text', v: '열림 **굵게 안닫힘' }]);
  assert.deepStrictEqual(mdB('열림 `코드 안닫힘')[0].inl, [{ s: 'text', v: '열림 `코드 안닫힘' }]);
  assert.deepStrictEqual(mdB('**')[0].inl, [{ s: 'text', v: '**' }]);
});
t('mdParse 기울임 표시는 글자 그대로', () => {
  assert.deepStrictEqual(mdB('a*b*c _d_')[0].inl, [{ s: 'text', v: 'a*b*c _d_' }]);
});
t('mdParse 링크와 이미지는 글자로', () => {
  assert.deepStrictEqual(mdB('보기 [문서](https://example.com/a) 끝')[0].inl, [{ s: 'text', v: '보기 문서 (https://example.com/a) 끝' }]);
  assert.deepStrictEqual(mdB('![그림](img.png)')[0].inl, [{ s: 'text', v: '그림 (img.png)' }]);
  assert.deepStrictEqual(mdB('[깨진](링크 [또')[0].inl, [{ s: 'text', v: '[깨진](링크 [또' }]);
  assert.deepStrictEqual(mdB('**[굵](u)**')[0].inl, [{ s: 'b', v: '굵 (u)' }]);
  assert.deepStrictEqual(mdB('[**링크**](x)')[0].inl, [{ s: 'b', v: '링크' }, { s: 'text', v: ' (x)' }]);
});
t('mdParse 굵게 안의 코드와 링크는 한 겹으로 편다', () => {
  assert.deepStrictEqual(mdB('**`lib.js`** 수정')[0].inl, [{ s: 'c', v: 'lib.js' }, { s: 'text', v: ' 수정' }]);
  assert.deepStrictEqual(mdB('**고쳐서 `a.js` 와 [문서](u)**')[0].inl, [{ s: 'b', v: '고쳐서 ' }, { s: 'c', v: 'a.js' }, { s: 'b', v: ' 와 문서 (u)' }]);
  assert.deepStrictEqual(mdB('**a `b**` c')[0].inl, [{ s: 'text', v: '**a ' }, { s: 'c', v: 'b**' }, { s: 'text', v: ' c' }]);
  assert.deepStrictEqual(mdB('**a `b**` c**')[0].inl, [{ s: 'b', v: 'a ' }, { s: 'c', v: 'b**' }, { s: 'b', v: ' c' }]);
});
t('mdParse 들여쓴 코드 펜스: 목록 아래, 하위 항목 아래, 목록 뒤 빈 줄 다음', () => {
  let b = mdB('1. 가\n    ```\n    x\n    ```\n2. 나');
  assert.deepStrictEqual(b.map((x) => x.t), ['ol', 'code', 'ol']);
  assert.strictEqual(b[1].text, 'x'); assert.strictEqual(b[2].start, 2);
  b = mdB('- a\n  - b\n    ```js\n    y\n      z\n    ```\n- c');
  assert.deepStrictEqual(b.map((x) => x.t), ['ul', 'code', 'ul']);
  assert.deepStrictEqual([b[1].lang, b[1].text], ['js', 'y\n  z']);
  b = mdB('- a\n\n        ```\n        q\n        ```');
  assert.deepStrictEqual(b.map((x) => x.t), ['ul', 'code']); assert.strictEqual(b[1].text, 'q');
});
t('mdParse 3칸 들여쓴 펜스는 코드 줄 앞 공백을 그만큼만 걷는다', () => {
  assert.strictEqual(mdB('   ```\n   a\n  b\n     c\n   ```')[0].text, 'a\nb\n  c');
  assert.strictEqual(mdB('  ```\nx\n  ```\n뒤')[0].text, 'x');
});
t('mdParse 목록: 항목 사이 빈 줄, ul 뒤 같은 들여쓰기의 ol', () => {
  const b = mdB('- 가\n\n- 나');
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].items.length, 2);
  const c = mdB('- 가\n1. 나');
  assert.deepStrictEqual(c.map((x) => x.t), ['ul', 'ol']); assert.strictEqual(c[1].start, 1);
});
t('mdParse 문단 도중에는 1. 만 번호 목록을 연다', () => {
  assert.deepStrictEqual(mdB('작성일\n2024. 11. 26. 기준'), [{ t: 'p', inl: [{ s: 'text', v: '작성일 2024. 11. 26. 기준' }] }]);
  assert.deepStrictEqual(mdB('작성일\n1. 하나').map((x) => x.t), ['p', 'ol']);
  const b = mdB('# 제목\n2. 둘\n3. 셋'); assert.strictEqual(b[1].start, 2);
  assert.strictEqual(mdB('2024. 11. 26. 기준')[0].t, 'ol');
});
t('mdParse 표: 첫 칸 앞 | 없는 표, | 하나뿐인 줄은 문단', () => {
  let b = mdB('a | b\n---|---\n1 | 2');
  assert.strictEqual(b.length, 1); assert.strictEqual(b[0].t, 'table');
  assert.deepStrictEqual(b[0].head.map(mdTxt), ['a', 'b']);
  assert.deepStrictEqual(b[0].rows.map((r) => r.map(mdTxt)), [['1', '2']]);
  b = mdB('x | y\n:--|--:');
  assert.deepStrictEqual(b[0].align, ['left', 'right']);
  assert.deepStrictEqual(mdB('a | b\n다음 줄').map((x) => x.t), ['p']);
  assert.deepStrictEqual(mdB('|'), [{ t: 'p', inl: [{ s: 'text', v: '|' }] }]);
});
t('mdParse 지우는 문자는 BAD_CHARS 범위, 탭·\\n 은 남기고 줄 구분 문자는 \\n', () => {
  assert.strictEqual(mdB('a\u0085b\u202Ec\u200Bd\u009Fe')[0].inl[0].v, 'abcde');
  assert.strictEqual(mdB('가\u2028나\u2029다').map((x) => mdTxt(x.inl)).join('/'), '가 나 다');
  assert.strictEqual(mdB('a\tb')[0].inl[0].v, 'a\tb');
});
t('mdParse 제한: 표 칸·조각 총수 상한', () => {
  const head = '|' + Array.from({ length: 12 }, () => 'h').join('|') + '|';
  const one = [head, ...Array.from({ length: 100 }, () => '|')].join('\n');
  const n = Math.ceil(L.MD_CELLS_MAX / (101 * 12)) + 10;
  const r = L.mdParse(Array.from({ length: n }, () => one).join('\n\n'));
  const cells = r.blocks.reduce((a, x) => a + (x.t === 'table' ? (x.rows.length + 1) * x.head.length : 0), 0);
  assert.ok(cells > 0 && cells <= L.MD_CELLS_MAX, 'cells ' + cells); assert.strictEqual(r.truncated, true);
  // 조각 총수 한도는 입력 한도 안의 글이 닿지 않는 값이다: 조각 하나에 적어도 2자가 든다. 조각이 많은 답변도 다 그린다
  assert.ok(L.MD_PIECES_MAX > L.MD_INPUT_MAX / 2);
  const src = Array.from({ length: 300 }, () => Array.from({ length: 100 }, (_, i) => '**a** b `c` d' + i).join(' ')).join('\n\n');
  assert.ok(src.length < L.MD_INPUT_MAX);
  const pc = L.mdParse(src);
  const pieces = pc.blocks.reduce((a, x) => a + (x.inl ? x.inl.length : 0), 0);
  assert.strictEqual(pieces, 300 * 400); assert.ok(pieces <= L.MD_PIECES_MAX); assert.strictEqual(pc.truncated, false);
});
t('mdParse 자른 끝이 짝 없는 높은 서로게이트면 한 칸 더 줄인다', () => {
  const r = L.mdParse('a'.repeat(L.MD_INPUT_MAX - 1) + '😀');
  assert.strictEqual(r.truncated, true);
  assert.ok(!/[\uD800-\uDBFF]$/.test(r.blocks[0].inl[0].v));
  const p = L.mdParse('a'.repeat(L.MD_PIECE_MAX - 1) + '😀');
  assert.strictEqual(p.blocks[0].inl[0].v, 'a'.repeat(L.MD_PIECE_MAX - 1));
  const c = L.mdParse('```\n' + 'a'.repeat(L.MD_PIECE_MAX - 1) + '😀\n```');
  assert.strictEqual(c.blocks[0].text.length, L.MD_PIECE_MAX - 1);
});
t('mdParse 예외가 나면 정리한 원문 앞부분을 문단 하나로 낸다', () => {
  const orig = String.prototype.split;
  String.prototype.split = function () { throw new Error('시험용'); };
  let r;
  try { r = L.mdParse('# 가\u0000나\n\n다'); } finally { String.prototype.split = orig; }
  assert.deepStrictEqual(r, { blocks: [{ t: 'p', inl: [{ s: 'text', v: '# 가나\n\n다' }] }], truncated: true });
});
t('mdParse 문자열이 아닌 입력과 빈 입력', () => {
  for (const x of [undefined, null, 42, {}, [], Buffer.from('a')]) assert.deepStrictEqual(L.mdParse(x), { blocks: [], truncated: false });
  assert.deepStrictEqual(L.mdParse(''), { blocks: [], truncated: false });
  assert.deepStrictEqual(L.mdParse('\n  \n'), { blocks: [], truncated: false });
});
t('mdParse 제어 문자 제거, 탭은 남기고 \\r\\n 은 \\n', () => {
  const b = mdB('a\u0000b\u0007c\u007Fd\te\r\nf\rg\u001b[0m');
  assert.deepStrictEqual(b, [{ t: 'p', inl: [{ s: 'text', v: 'abcd\te fg[0m' }] }]);
  assert.strictEqual(mdB('# 제\r\n목\r\n')[0].inl[0].v, '제');
  assert.strictEqual(mdB('```\r\n가\r\n나\r\n```')[0].text, '가\n나');
});
t('mdParse 한글 섞인 글', () => {
  const b = mdB('## 결과 요약\n\n- **완료**: 설치 `npm i` 끝\n- 남은 일\n\n| 항목 | 상태 |\n|:--|--:|\n| 시험 | 통과 |');
  assert.deepStrictEqual(b.map((x) => x.t), ['h', 'ul', 'table']);
  assert.deepStrictEqual(b[1].items[0].inl, [{ s: 'b', v: '완료' }, { s: 'text', v: ': 설치 ' }, { s: 'c', v: 'npm i' }, { s: 'text', v: ' 끝' }]);
  assert.deepStrictEqual(b[2].align, ['left', 'right']);
});
t('mdParse 제한: 블록 210000개', () => {
  const N = L.MD_BLOCK_MAX; assert.strictEqual(N, 210000);
  // 문단 한 줄과 빈 인용 한 줄을 번갈아 둔다: 블록 하나에 2자라서 입력 한도 안에서 블록 한도에 닿는다
  const para = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? '>' : 'a')).join('\n');
  assert.ok(para(N + 1).length < L.MD_INPUT_MAX);
  const r = L.mdParse(para(N));
  assert.strictEqual(r.blocks.length, N); assert.strictEqual(r.truncated, false);
  const r2 = L.mdParse(para(N + 1));
  assert.strictEqual(r2.blocks.length, N); assert.strictEqual(r2.truncated, true);
  assert.strictEqual(mdTxt(r2.blocks[N - 2].inl), 'a'); assert.strictEqual(r2.blocks[N - 1].t, 'quote');
  const mid = L.mdParse(Array.from({ length: 40001 }, (_, i) => 'p' + i.toString(36)).join('\n\n')); // 앞선 한도(40000)를 넘는 답변도 다 그린다
  assert.strictEqual(mid.blocks.length, 40001); assert.strictEqual(mid.truncated, false); assert.strictEqual(mdTxt(mid.blocks[40000].inl), 'p' + (40000).toString(36));
  const old = L.mdParse(Array.from({ length: 401 }, (_, i) => '문단' + i).join('\n\n')); // 예전 한도(400)를 넘는 답변도 다 그린다
  assert.strictEqual(old.blocks.length, 401); assert.strictEqual(old.truncated, false); assert.strictEqual(mdTxt(old.blocks[400].inl), '문단400');
});
t('mdParse 제한: 표 40열 205000행', () => {
  assert.strictEqual(L.MD_TABLE_COLS, 40); assert.strictEqual(L.MD_TABLE_ROWS, 205000);
  const row = (n, v) => '|' + Array.from({ length: n }, () => v).join('|') + '|';
  const C = L.MD_TABLE_COLS; const R = L.MD_TABLE_ROWS;
  const r = L.mdParse([row(C + 1, 'h'), row(C + 1, '-'), row(C + 1, 'x'), row(C + 1, 'x')].join('\n'));
  const b = r.blocks[0];
  assert.strictEqual(b.head.length, C); assert.strictEqual(b.align.length, C);
  assert.strictEqual(b.rows.length, 2); assert.ok(b.rows.every((x) => x.length === C));
  assert.strictEqual(b.cut, true); assert.strictEqual(r.truncated, true);
  // 행은 빈 칸 한 줄(|)로 둔다: 행 하나에 2자라서 입력 한도 안에서 행 한도에 닿는다
  const tallSrc = ['|h|', '|-|', ...Array.from({ length: R + 1 }, () => '|')].join('\n');
  assert.ok(tallSrc.length < L.MD_INPUT_MAX);
  const tall = L.mdParse(tallSrc);
  assert.strictEqual(tall.blocks[0].rows.length, R); assert.strictEqual(tall.blocks[0].cut, true); assert.strictEqual(tall.truncated, true);
  const ok = L.mdParse([row(C, 'h'), ...Array.from({ length: 101 }, () => row(C, 'x'))].join('\n')); // 예전 한도(12열 100행)를 넘는 표도 다 그린다
  assert.ok(!('cut' in ok.blocks[0])); assert.strictEqual(ok.truncated, false);
  assert.strictEqual(ok.blocks[0].head.length, C); assert.strictEqual(ok.blocks[0].rows.length, 101);
  const okTall = L.mdParse(['|h|', '|-|', ...Array.from({ length: R }, () => '|')].join('\n'));
  assert.ok(!('cut' in okTall.blocks[0])); assert.strictEqual(okTall.truncated, false); assert.strictEqual(okTall.blocks[0].rows.length, R);
  const mid = L.mdParse(['|h|', '|-|', ...Array.from({ length: 35001 }, (_, k) => '|x' + k + '|')].join('\n')); // 앞선 한도(35000행)를 넘는 표도 다 그린다
  assert.ok(!('cut' in mid.blocks[0])); assert.strictEqual(mid.truncated, false); assert.strictEqual(mid.blocks[0].rows.length, 35001); assert.strictEqual(mdTxt(mid.blocks[0].rows[35000][0]), 'x35000');
});
t('mdParse 제한: 코드 410000줄', () => {
  const N = L.MD_CODE_LINES; assert.strictEqual(N, 410000);
  assert.ok(N + 100 < L.MD_INPUT_MAX);
  const r = L.mdParse('```\n' + '\n'.repeat(N + 1) + '```\n뒤'); // 빈 줄이어야 글자 한도(410000자)와 입력 한도보다 줄 한도에 먼저 닿는다
  assert.strictEqual(r.blocks[0].text.split('\n').length, N); assert.strictEqual(r.blocks[0].cut, true);
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.blocks[1].t, 'p');
  const ok = L.mdParse('```\n' + '\n'.repeat(N) + '```');
  assert.strictEqual(ok.blocks[0].text.split('\n').length, N); assert.ok(!('cut' in ok.blocks[0])); assert.strictEqual(ok.truncated, false);
  const old = L.mdParse('```\n' + Array.from({ length: 401 }, (_, i) => 'L' + i).join('\n') + '\n```\n뒤'); // 예전 한도(400줄)를 넘는 코드도 다 그린다
  assert.strictEqual(old.blocks[0].text.split('\n').length, 401); assert.ok(!('cut' in old.blocks[0])); assert.strictEqual(old.truncated, false);
  assert.ok(old.blocks[0].text.endsWith('L400'));
  const mid = L.mdParse('```\n' + '\n'.repeat(70001) + '```'); // 앞선 한도(70000줄)를 넘는 코드도 다 그린다
  assert.strictEqual(mid.blocks[0].text.split('\n').length, 70001); assert.ok(!('cut' in mid.blocks[0])); assert.strictEqual(mid.truncated, false);
});
t('mdParse 제한: 입력 512KB, 조각·코드 410000자', () => {
  const P = L.MD_PIECE_MAX; assert.strictEqual(P, 410000); assert.strictEqual(L.MD_INPUT_MAX, 512 * 1024);
  assert.ok(P + 10000 < L.MD_INPUT_MAX);
  const r = L.mdParse('가\n\n' + 'a'.repeat(L.MD_INPUT_MAX + 1000));
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.blocks.length, 2);
  assert.ok(r.blocks[1].inl[0].v.length <= P);
  const fit = L.mdParse('가\n\n' + 'a'.repeat(300 * 1024)); // 앞선 입력 한도(256KB)를 넘는 답변도 다 그린다
  assert.strictEqual(fit.truncated, false); assert.strictEqual(fit.blocks[1].inl[0].v.length, 300 * 1024);
  const c = L.mdParse('```\n' + 'x'.repeat(P + 10000) + '\n```');
  assert.strictEqual(c.blocks[0].text.length, P); assert.strictEqual(c.blocks[0].cut, true); assert.strictEqual(c.truncated, true);
  const p = L.mdParse('y'.repeat(P + 10000));
  assert.strictEqual(p.blocks[0].inl.length, 1); assert.strictEqual(p.blocks[0].inl[0].v.length, P); assert.strictEqual(p.truncated, true);
  assert.strictEqual(L.mdParse('a'.repeat(P)).truncated, false);
  const old = L.mdParse('```\n' + 'x'.repeat(30000) + '\n```\n\n' + 'y'.repeat(30000)); // 예전 한도(20000자)를 넘는 코드와 문단도 다 그린다
  assert.strictEqual(old.blocks[0].text.length, 30000); assert.strictEqual(old.blocks[1].inl[0].v.length, 30000); assert.strictEqual(old.truncated, false);
  const mid = L.mdParse('```\n' + 'x'.repeat(80000) + '\n```\n\n' + 'y'.repeat(80000)); // 앞선 한도(70000자)를 넘는 코드와 문단도 다 그린다
  assert.strictEqual(mid.blocks[0].text.length, 80000); assert.strictEqual(mid.blocks[1].inl[0].v.length, 80000); assert.strictEqual(mid.truncated, false);
});
t('mdParse 나쁜 입력은 2초 안에 끝나고, 입력을 두 배로 해도 시간이 크게 늘지 않는다', () => {
  const gens = [(k) => '*'.repeat(k), (k) => '|'.repeat(k), (k) => '`'.repeat(k), (k) => '['.repeat(k), (k) => '[]('.repeat(k / 2.5 | 0), (k) => '**a '.repeat(k / 4 | 0), (k) => '**a `'.repeat(k / 5 | 0), (k) => '**`a** '.repeat(k / 7 | 0), (k) => '- '.repeat(k / 2 | 0), (k) => '> '.repeat(k / 2 | 0), (k) => '| a '.repeat(k / 4 | 0), (k) => ' '.repeat(2 * k) + 'x', (k) => '#'.repeat(k), (k) => '-'.repeat(k), (k) => '\\|'.repeat(k / 2 | 0), (k) => '![a]'.repeat(k / 4 | 0), (k) => '\n'.repeat(2 * k), (k) => '|\n'.repeat(k / 2 | 0), (k) => '- a\n  - b\n'.repeat(k / 10 | 0), (k) => 'a | b\n'.repeat(k / 6 | 0), (k) => '[**a**](b) '.repeat(k / 11 | 0)];
  const time = (s) => { let best = Infinity; for (let r = 0; r < 3; r++) { const t0 = process.hrtime.bigint(); const x = L.mdParse(s); const ms = Number(process.hrtime.bigint() - t0) / 1e6; assert.ok(Array.isArray(x.blocks)); best = Math.min(best, ms); } return best; };
  for (const g of gens) {
    const s1 = g(40000); const s2 = g(80000);
    const t1 = time(s1); const t2 = time(s2);
    assert.ok(t1 < 2000 && t2 < 2000, s1.slice(0, 8) + ' ' + t1 + '/' + t2 + 'ms');
    if (t1 >= 30) assert.ok(t2 <= t1 * 8, s1.slice(0, 8) + ' 두 배 입력에 ' + (t2 / t1).toFixed(1) + '배');
  }
});

// ---- talkParse ----

t('talkParse 정상 왕복: 질문은 글 그대로, 답변은 블록', () => {
  const r = L.talkParse([tl('user', '안녕 **그대로**'), tl('assistant', '# 제목\n\n본문 **굵게**')].join('\n') + '\n');
  assert.strictEqual(r.more, false); assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(r.items[0], { role: 'user', at: 1700000000, text: '안녕 **그대로**' });
  assert.strictEqual(r.items[1].role, 'assistant'); assert.strictEqual(r.items[1].truncated, false);
  assert.ok(r.items[1].blocks.length >= 2);
  assert.strictEqual(r.items[1].text, undefined);
});
t('readXsSplit·readUserParts: 다른 세션이 보낸 지시의 겉 태그를 떼고 보낸 이름을 xs 로 돌려준다(R52)', () => {
  const raw = '<cross-session-message from="uds:/tmp/cc-socks/38371.sock" from-name="iam-unify 체리픽 및 push" from-mode="prompting">\n사용자 요청: 시험 방법을 설명해 두세요.\n1. 첫째\n</cross-session-message>';
  assert.deepStrictEqual(L.readXsSplit(raw), { from: 'iam-unify 체리픽 및 push', text: '사용자 요청: 시험 방법을 설명해 두세요.\n1. 첫째' });
  const p = L.readUserParts(raw);
  assert.strictEqual(p.text, '사용자 요청: 시험 방법을 설명해 두세요.\n1. 첫째');
  assert.deepStrictEqual(p.xs, { from: 'iam-unify 체리픽 및 push', raw: '사용자 요청: 시험 방법을 설명해 두세요.\n1. 첫째' });
  assert.ok(!('xs' in L.readUserParts('그냥 글')));
  assert.strictEqual(L.readXsSplit('앞 글\n' + raw), null); // 글 중간의 태그는 건드리지 않는다
  assert.strictEqual(L.readXsSplit('<cross-session-message from="x">\n\n</cross-session-message>'), null); // 빈 안쪽
  assert.strictEqual(L.readXsSplit(raw + '\n' + raw), null); // 여러 덩이
  assert.deepStrictEqual(L.readXsSplit('<cross-session-message from="x">\n잘린 글'), { from: '', text: '잘린 글' }); // 기록에서 잘려 닫는 줄이 없을 때
  assert.deepStrictEqual(L.readXsSplit('<cross-session-message from-name="n">\nbody\n</cross-sess'), { from: 'n', text: 'body' }); // 닫는 줄이 끊긴 조각
  assert.strictEqual(L.readXsSplit('<cross-session-message from-name="a\u202eb">\nx').from, 'ab'); // 양방향 제어 문자
  assert.strictEqual(L.readXsSplit('<cross-session-message from-name="a &amp; &quot;b&quot;">\nx\n</cross-session-message>').from, 'a & "b"');
  assert.strictEqual([...L.readXsSplit('<cross-session-message from-name="' + '가'.repeat(200) + '">\nx\n</cross-session-message>').from].length, 81);
  const r = L.readUserParts('<cross-session-message from-name="m">\n' + L.readReplySend('인용', '본문') + '\n</cross-session-message>'); // 안쪽 글은 평소처럼 가른다
  assert.deepStrictEqual([r.text, r.reply, r.xs.from], ['본문', '인용', 'm']);
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'renderer-read.js'), 'utf8');
  assert.ok(src.includes("el('div', 'read-q-xs'") && src.includes('parts.xs ? parts.xs.raw : full'));
});
t('readReplySend·readReplySplit: 인용을 <reply-to> 줄로 감싸고, 말풍선에서는 떼어 낸다(R43)', () => {
  const out = L.readReplySend('  앞 글\r\n둘째 줄 ', '내 답');
  assert.strictEqual(out, '<reply-to>\n앞 글\n둘째 줄\n</reply-to>\n\n내 답');
  assert.strictEqual(L.readReplySend('   ', '그대로'), '그대로');
  assert.deepStrictEqual(L.readReplySplit(out), { quote: '앞 글\n둘째 줄', text: '내 답' });
  assert.strictEqual(L.readReplySplit('그냥 글'), null);
  assert.strictEqual(L.readReplySplit('<reply-to>\n닫는 줄 없음'), null);
  // 인용 안의 태그 줄은 감싸기·카드 가르기를 깨지 않는다
  const tricky = L.readReplySend('a\n</reply-to>\n<PASTED1>\nb\n</PASTED1>', 'c');
  assert.deepStrictEqual(L.readReplySplit(tricky), { quote: 'a\n</reply-to>\n<PASTED1>\nb\n</PASTED1>', text: 'c' });
  const p = L.readUserParts('<pasted_content id="1a">\n' + L.readReplySend('인용', L.readPasteSend(['카드 글\n둘째'], '본문')) + '\n</pasted_content id="1a">');
  assert.strictEqual(p.text, '본문'); assert.strictEqual(p.reply, '인용'); assert.strictEqual(p.pastes.length, 1); assert.strictEqual(p.pastes[0].text, '카드 글\n둘째');
  assert.strictEqual(L.readUserParts('보통 글').reply, undefined);
  // 길이: 인용은 READ_REPLY_MAX 자에서 자르고, 한 줄 미리보기는 READ_REPLY_SHOW_MAX 자
  const long = 'ㄱ'.repeat(L.READ_REPLY_MAX + 50);
  assert.strictEqual([...L.readReplyQuote(long)].length, L.READ_REPLY_MAX + 1);
  assert.ok(L.readReplyShow('가\n  나\t다') === '가 나 다');
  assert.strictEqual([...L.readReplyShow(long)].length, L.READ_REPLY_SHOW_MAX + 1);
});
t('읽기 화면 답글: 말풍선 위 단추 상자에 반응·답글·복사 아이콘, 입력창 위 인용 줄과 × (R43)', () => {
  const nodefs = require('fs');
  const src = srcText('renderer/renderer.js');
  const html = nodefs.readFileSync(APP_DIR + '/renderer/index.html', 'utf8');
  const css = nodefs.readFileSync(APP_DIR + '/renderer/style.css', 'utf8');
  assert.ok(html.includes('id="read-reply"'));
  assert.ok(/acts\.append\(rb\); if \(rp\) acts\.append\(rp\); if \(cp\) acts\.append\(cp\)/.test(src));
  assert.ok(src.includes("Lib.readReplySend(reply.text, outBase)"));
  assert.ok(src.includes("readNoteKey = 'replycmd'"));
  assert.ok(/\.read-acts\{position:absolute;top:-16px/.test(css));
  // 상자(높이 = 단추 24 + 위아래 여백 2·2 + 테두리 1·1 = 30px)는 앞 항목과의 간격(18px)과 항목 위 여백(14px) 안에만 앉는다: 말풍선 글을 덮지 않는다
  const gap = +/\.read-list\{[^}]*gap:(\d+)px/.exec(css)[1]; const pad = +/\.read-item\{position:relative;padding-top:(\d+)px/.exec(css)[1];
  const top = -(+/\.read-acts\{position:absolute;top:-(\d+)px/.exec(css)[1]); const h = 24 + 2 * 2 + 2;
  assert.ok(top >= -gap && top + h <= pad, 'top ' + top + ' h ' + h);
  for (const lg of I.LANGS) for (const k of ['read.reply.aria', 'read.reply.cancel', 'read.reply.label', 'read.input.replycmd', 'read.input.replylong']) assert.ok(I.STR[lg][k], lg + k);
});
t('readReactOf: 첫 줄·끝 줄의 반응 표지만 떼고, 이모지가 아니면 그대로 둔다(R42)', () => {
  assert.deepStrictEqual(L.readReactOf('<!-- maru-react: 👍 -->\n\n좋아요'), { text: '좋아요', react: '👍' });
  assert.deepStrictEqual(L.readReactOf('본문\n<!-- maru-react: 🎉 -->\n'), { text: '본문', react: '🎉' });
  assert.deepStrictEqual(L.readReactOf('<!--maru-react:👨‍💻-->'), { text: '', react: '👨‍💻' });
  assert.strictEqual(L.readReactOf('<!-- maru-react: ❤️ -->').react, '❤️');
  for (const bad of ['<!-- maru-react: ok -->\n글', '<!-- maru-react: 1 -->', '<!-- maru-react: <b> -->', '<!-- maru-react: 👍 x -->', 'a\n<!-- maru-react: 👍 -->\nb'])
    assert.strictEqual(L.readReactOf(bad).react, '', bad);
  assert.strictEqual(L.readReactOf('a\n<!-- maru-react: 👍 -->\nb').text, 'a\n<!-- maru-react: 👍 -->\nb');
  assert.strictEqual(L.readReactValid('👍'.repeat(20)), false);
  for (const sym of ['©', '®', '™', '‼', '#', '1']) assert.strictEqual(L.readReactValid(sym), false, sym);
  for (const ok of ['❤️', '🇰🇷', '👍🏽', '☕️']) assert.strictEqual(L.readReactValid(ok), true, ok);
  assert.deepStrictEqual(L.readReactOf(null), { text: '', react: '' });
});
t('talkParse: 답변의 반응 표지는 react 로, 원래 글은 copy 로 넘기고 블록에는 그리지 않는다', () => {
  const r = L.talkParse([tl('user', '고마워'), tl('assistant', '<!-- maru-react: 🙏 -->\n천만에요 **굵게**')].join('\n'));
  const a = r.items[1]; assert.strictEqual(a.react, '🙏'); assert.strictEqual(a.copy, '천만에요 **굵게**');
  assert.ok(!JSON.stringify(a.blocks).includes('maru-react'));
  const b = L.talkParse(tl('assistant', '<!-- maru-react: 🙏 -->')).items[0]; assert.strictEqual(b.react, '🙏'); assert.strictEqual(b.blocks.length, 0); assert.strictEqual(b.copy, undefined);
  assert.strictEqual(L.talkParse(tl('assistant', '그냥 답')).items[0].react, undefined);
  assert.strictEqual(L.talkPreview(tl('assistant', '<!-- maru-react: 👍 -->\n미리보기 줄')).text, '미리보기 줄');
});
t('transcriptLiveReact: 마지막 질문 뒤 답변 글 조각의 첫 반응 표지, 도구 결과·isMeta 는 질문이 아니다, 지난 턴은 쓰지 않는다', () => {
  const J = (o) => JSON.stringify(o); const ts = (ms) => new Date(ms).toISOString();
  const u = (c, x = {}) => J({ type: 'user', message: { role: 'user', content: c }, ...x });
  const a = (blocks, at = 10000) => J({ type: 'assistant', timestamp: ts(at), message: { role: 'assistant', content: blocks } });
  const tx = (s) => ({ type: 'text', text: s });
  const rows = [u('옛 질문'), a([tx('<!-- maru-react: 🎉 -->\n옛 답')]), u('새 질문'), a([tx('<!-- maru-react: 🫡 -->')]), a([{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }]),
    u([{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]), u('<command>', { isMeta: true }), a([tx('중간 글')])];
  assert.strictEqual(L.transcriptLiveReact(rows.join('\n'), false, 9000), '🫡');
  assert.strictEqual(L.transcriptLiveReact(rows.slice(0, 3).join('\n'), false, 9000), ''); // 새 질문 뒤 답이 아직 없다: 지난 턴의 🎉 는 쓰지 않는다
  assert.strictEqual(L.transcriptLiveReact(rows.join('\n'), false, 20000), ''); // 질문 시각보다 오래된 줄
  assert.strictEqual(L.transcriptLiveReact('잘린 줄 ' + rows.slice(2).join('\n'), true, 0), '🫡');
  assert.strictEqual(L.transcriptLiveReact(u('q') + '\n' + a([tx('<!-- maru-react: ok -->')]), false, 0), '');
  for (const bad of [null, '', '{', 42]) assert.strictEqual(L.transcriptLiveReact(bad), '');
});
t('readReactLoad·readReactToggle: 고를 수 있는 이모지만, 같은 것을 다시 고르면 뗀다, 상한', () => {
  assert.deepStrictEqual(L.readReactLoad('{"a":"👍","b":"💩","c":1}'), { a: '👍' });
  assert.deepStrictEqual(L.readReactLoad('깨짐'), {}); assert.deepStrictEqual(L.readReactLoad('[1]'), {});
  let st = L.readReactToggle({}, 'k', '👍'); assert.deepStrictEqual(st, { k: '👍' });
  st = L.readReactToggle(st, 'k', '🎉'); assert.deepStrictEqual(st, { k: '🎉' });
  st = L.readReactToggle(st, 'k', '🎉'); assert.deepStrictEqual(st, {});
  assert.deepStrictEqual(L.readReactToggle({}, 'k', '💩'), {});
  let big = {}; for (let i = 0; i < L.READ_REACT_STORE_MAX; i++) big['k' + i] = '👍';
  big = L.readReactToggle(big, 'new', '❤️'); assert.strictEqual(Object.keys(big).length, L.READ_REACT_STORE_MAX); assert.strictEqual(big.k0, undefined); assert.strictEqual(big.new, '❤️');
});
t('feedbackLine: 세션 id·답 시각·고를 수 있는 이모지만, 글 내용은 없다(R47)', () => {
  const sid = '0123abcd-0000-4000-8000-00000000abcd';
  const o = JSON.parse(L.feedbackLine(sid, 1765350000000, '👍', Date.UTC(2026, 11, 10)));
  assert.deepStrictEqual(o, { t: '2026-12-10T00:00:00.000Z', sid, at: 1765350000000, on: true, e: '👍' });
  assert.deepStrictEqual(JSON.parse(L.feedbackLine(sid, 5, '', 0)).on, false);
  assert.ok(L.feedbackLine(sid, 5, '', 0).endsWith('\n'));
  assert.strictEqual(L.feedbackLine('../x', 5, '👍', 0), null);
  assert.strictEqual(L.feedbackLine(sid, 1.5, '👍', 0), null);
  assert.strictEqual(L.feedbackLine(sid, -1, '👍', 0), null);
  assert.strictEqual(L.feedbackLine(sid, 5, '💩', 0), null);
  assert.strictEqual(L.feedbackLine(sid, 5, '👍\n{"on":true}', 0), null);
});
t('talkParse 깨진 줄·객체 아닌 줄은 건너뛴다', () => {
  const r = L.talkParse(['{깨짐', '[1]', '"x"', '5', 'null', '', tl('user', 'ok')].join('\n'));
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].text, 'ok');
});
t('talkParse 잘못된 role·text·at 은 건너뛴다', () => {
  const bad = [tl('system', 'a'), tl('user', 5), tl('user', 'a', { at: 0 }), tl('user', 'a', { at: -3 }), tl('user', 'a', { at: '5' }), tl('user', 'a', { at: null }), '{"role":"user","text":"no at"}', '{"role":"user","at":1}', tl('user', '')];
  assert.strictEqual(L.talkParse(bad.join('\n')).items.length, 0);
  assert.strictEqual(L.talkParse(JSON.stringify({ role: 'user', text: 'x', at: Infinity })).items.length, 0);
});
t('talkParse cut·lost 표지', () => {
  const r = L.talkParse([tl('user', 'a', { cut: true }), tl('assistant', '', { lost: true }), tl('user', 'zzz', { lost: true }), tl('assistant', 'b', { cut: true, lost: 'yes' })].join('\n'));
  assert.strictEqual(r.items[0].cut, true);
  assert.deepStrictEqual(r.items[1], { role: 'assistant', at: 1700000000, blocks: [], truncated: false, lost: true });
  assert.deepStrictEqual(r.items[2], { role: 'user', at: 1700000000, text: '', lost: true });
  assert.strictEqual(r.items[3].lost, undefined); assert.strictEqual(r.items[3].cut, true);
});
t('talkParse 질문 글은 마크다운으로 해석하지 않고 정리·상한을 지킨다', () => {
  const r = L.talkParse(tl('user', '| a | b |\n|---|---|\n# x\u0007y​z\r\n끝'));
  assert.strictEqual(r.items[0].text, '| a | b |\n|---|---|\n# xyz\n끝'); assert.strictEqual(r.items[0].blocks, undefined);
  const long = L.talkParse(tl('user', 'ㄱ'.repeat(L.TALK_USER_MAX + 5))).items[0];
  assert.strictEqual(long.text.length, L.TALK_USER_MAX); assert.strictEqual(long.cut, true);
  assert.strictEqual(L.talkCleanText('a b c\u0000'), 'a\nb\nc');
});
t('talkParse 답변의 표가 블록으로 나온다', () => {
  const it = L.talkParse(tl('assistant', '| 이름 | 수 |\n|---|---:|\n| 가 | 1 |\n')).items[0];
  assert.ok(it.blocks.some((b) => b.t === 'table'), JSON.stringify(it.blocks));
});
t('talkParse max 와 more: 뒤에서부터 남긴다', () => {
  const ls = []; for (let i = 1; i <= 10; i++) ls.push(tl('user', 'q' + i));
  const r = L.talkParse(ls.join('\n'), { max: 3 });
  assert.deepStrictEqual(r.items.map((x) => x.text), ['q8', 'q9', 'q10']); assert.strictEqual(r.more, true);
  assert.strictEqual(L.talkParse(ls.join('\n'), { max: 10 }).more, false);
  assert.strictEqual(L.talkParse(ls.join('\n')).items.length, 10);
  assert.strictEqual(L.talkParse(ls.join('\n'), { max: 'x' }).items.length, 10);
  const many = []; for (let i = 0; i < 100; i++) many.push(tl('user', 'q' + i));
  const d = L.talkParse(many.join('\n')); assert.strictEqual(d.items.length, 80); assert.strictEqual(d.items[0].text, 'q20'); assert.strictEqual(d.more, true);
});
t('talkParse 블록 수 상한: 오래된 것부터 버리고 최근 하나는 남긴다', () => {
  const para = Array.from({ length: 300 }, (_, i) => '문단' + i).join('\n\n'); // 블록 300개(상한 400 이하)
  const ls = []; for (let i = 0; i < 15; i++) ls.push(tl('assistant', para));
  const r = L.talkParse(ls.join('\n'));
  const total = r.items.reduce((a, x) => a + x.blocks.length, 0);
  assert.ok(total <= L.TALK_BLOCKS_MAX && r.items.length === 10 && r.more === true, total + '/' + r.items.length);
  assert.strictEqual(L.talkParse(tl('assistant', para)).items.length, 1);
});
const blk = (n, tag) => Array.from({ length: n }, (_, i) => (tag || 'p') + i).join('\n\n'); // 문단 n 개 = 블록 n 개
t('talkParse 블록 상한 경계: 정확히 상한이면 more:false, 하나 넘으면 more:true', () => {
  const o = { blocksMax: 10 };
  const exact = [tl('assistant', blk(5, 'a')), tl('assistant', blk(5, 'b'))].join('\n');
  const r1 = L.talkParse(exact, o);
  assert.strictEqual(r1.items.length, 2); assert.strictEqual(r1.more, false);
  assert.strictEqual(r1.items.reduce((x, i) => x + i.blocks.length, 0), 10);
  const over = [tl('assistant', blk(5, 'a')), tl('assistant', blk(6, 'b'))].join('\n');
  const r2 = L.talkParse(over, o);
  assert.strictEqual(r2.items.length, 1); assert.strictEqual(r2.more, true); assert.strictEqual(r2.items[0].blocks.length, 6);
  assert.strictEqual(L.talkParse([tl('assistant', blk(5, 'a')), tl('assistant', blk(5, 'b')), tl('assistant', blk(1, 'c'))].join('\n'), o).more, true);
});
t('talkParse 질문·답변이 섞여도 순서(오래된 것 -> 최근 것)를 지키고 상한이 오래된 쪽을 버린다', () => {
  const ls = [tl('user', 'q1'), tl('assistant', blk(4, 'a')), tl('user', 'q2'), tl('assistant', blk(4, 'b')), tl('user', 'q3')];
  const all = L.talkParse(ls.join('\n'));
  assert.deepStrictEqual(all.items.map((x) => x.role + ':' + (x.text || x.blocks[0].v || '')).map((x) => x.slice(0, 4)), ['user', 'assi', 'user', 'assi', 'user']);
  assert.deepStrictEqual(all.items.filter((x) => x.role === 'user').map((x) => x.text), ['q1', 'q2', 'q3']); assert.strictEqual(all.more, false);
  const cut = L.talkParse(ls.join('\n'), { blocksMax: 6 }); // q3(1) + b(4) + q2(1) = 6, 그 앞은 버림
  assert.deepStrictEqual(cut.items.map((x) => x.role), ['user', 'assistant', 'user']); assert.strictEqual(cut.items[0].text, 'q2'); assert.strictEqual(cut.items[2].text, 'q3'); assert.strictEqual(cut.more, true);
});
t('talkParse 블록 상한을 넘는 단일 최근 항목은 남는다', () => {
  const r = L.talkParse([tl('user', 'old'), tl('assistant', blk(30, 'z'))].join('\n'), { blocksMax: 10 });
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].role, 'assistant'); assert.strictEqual(r.items[0].blocks.length, 30); assert.strictEqual(r.more, true);
  const one = L.talkParse(tl('assistant', blk(30, 'z')), { blocksMax: 10 });
  assert.strictEqual(one.items.length, 1); assert.strictEqual(one.more, false);
});
t('talkParse 상한에 닿으면 멈춘다(오래된 답변 40개 중 일부만 남고 빨리 끝남)', () => {
  // 오래된 답변 40개 + 최근 답변 하나(블록 400). 기본 상한 3000 이므로 최근 7개 안팎에서 멈춘다
  const ls = []; for (let i = 0; i < 40; i++) ls.push(tl('assistant', blk(400, 'x' + i + '_')));
  const t0 = Date.now(); const r = L.talkParse(ls.join('\n'));
  assert.ok(r.items.length <= 8 && r.more === true, String(r.items.length));
  assert.ok(Date.now() - t0 < 5000);
});
t('talkParse 질문 글 합계 상한: 오래된 항목부터 버리고 more, 최근 하나는 남긴다', () => {
  const q = (i) => tl('user', String(i).padStart(2, '0') + 'ㄱ'.repeat(L.TALK_USER_MAX - 2)); // 항목마다 TALK_USER_MAX 글자
  const per = L.TALK_USER_MAX; const fit = Math.floor(L.TALK_USER_TOTAL_MAX / per);
  const ls = []; for (let i = 0; i < fit + 3; i++) ls.push(q(i));
  const r = L.talkParse(ls.join('\n'), { max: 1000 });
  assert.strictEqual(r.items.length, fit); assert.strictEqual(r.more, true);
  assert.strictEqual(r.items[r.items.length - 1].text.slice(0, 2), String(fit + 2).padStart(2, '0')); // 가장 최근이 마지막
  assert.strictEqual(r.items[0].text.slice(0, 2), String(3).padStart(2, '0'));
  assert.ok(r.items.reduce((a, x) => a + x.text.length, 0) <= L.TALK_USER_TOTAL_MAX);
  const exact = []; for (let i = 0; i < fit; i++) exact.push(q(i));
  assert.strictEqual(L.talkParse(exact.join('\n'), { max: 1000 }).more, false);
  const tiny = L.talkParse([tl('user', 'a'.repeat(50)), tl('user', 'b'.repeat(50))].join('\n'), { userTotalMax: 10 }); // 합계 상한보다 큰 단일 최근 항목
  assert.strictEqual(tiny.items.length, 1); assert.strictEqual(tiny.items[0].text[0], 'b'); assert.strictEqual(tiny.more, true);
});
t('talkKey·talkSame: 세션 값이 key 에 들어가고 호출자마다 자기 key 로 판정한다', () => {
  const sid1 = '11111111-1111-1111-1111-111111111111'; const sid2 = '22222222-2222-2222-2222-222222222222';
  assert.strictEqual(L.talkKey(sid1, 1700000000000.5, 42), sid1 + ':1700000000000.5-42');
  assert.notStrictEqual(L.talkKey(sid1, 5, 6), L.talkKey(sid2, 5, 6)); // 시각·크기가 같아도 세션 값이 다르면 다르다
  const k = L.talkKey(sid1, 5, 6);
  assert.strictEqual(L.talkSame(k, k), true);
  assert.strictEqual(L.talkSame('', k), false); assert.strictEqual(L.talkSame(undefined, k), false); assert.strictEqual(L.talkSame(null, k), false); assert.strictEqual(L.talkSame(5, k), false);
  assert.strictEqual(L.talkSame(L.talkKey(sid2, 5, 6), k), false); assert.strictEqual(L.talkSame('', ''), false);
  assert.ok(L.talkKey('f'.repeat(64), 1764151234567.8914, 16 * 1024 * 1024).length <= 160); // IPC key 길이 상한(160) 안
});
const tm = (extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000030, role: 'mark', kind: 'compact', trigger: 'manual' }, extra || {}));
t('talkParse marks: 정상(manual·auto), 대화 항목은 그대로', () => {
  const base = [tl('user', '질문'), tl('assistant', '답변')].join('\n');
  const r = L.talkParse([tl('user', '질문'), tl('assistant', '답변'), tm(), tm({ at: 1700000040, trigger: 'auto' }), tm({ at: 1700000050, trigger: 'zzz' })].join('\n'));
  assert.deepStrictEqual(r.marks, [{ at: 1700000030, kind: 'compact', trigger: 'manual' }, { at: 1700000040, kind: 'compact', trigger: 'auto' }, { at: 1700000050, kind: 'compact', trigger: 'auto' }]);
  assert.deepStrictEqual(r.items, L.talkParse(base).items); assert.strictEqual(r.items.length, 2); assert.strictEqual(r.more, false);
});
t('talkParse marks: 답한 질문 표지(kind ask)는 질문과 답만 담는다', () => {
  const line = (o) => JSON.stringify({ v: 1, at: 1700000010, role: 'mark', kind: 'ask', ...o });
  const user = JSON.stringify({ v: 1, at: 1700000000, role: 'user', text: '질문' });
  const marks = (...ls) => L.talkParse([user, ...ls].join('\n')).marks;
  assert.deepStrictEqual(marks(line({ qa: [{ q: '어느 쪽?', a: '첫째 (권장)' }, { q: '둘째\n질문', a: '직접 쓴 답', extra: 1 }] })), [{ at: 1700000010, kind: 'ask', qa: [{ q: '어느 쪽?', a: '첫째 (권장)' }, { q: '둘째 질문', a: '직접 쓴 답' }] }]);
  assert.deepStrictEqual(marks(line({ qa: [{ q: '', a: 'x' }, { q: 'q', a: 5 }, null, { q: '남는 질문', a: '남는 답' }] })), [{ at: 1700000010, kind: 'ask', qa: [{ q: '남는 질문', a: '남는 답' }] }]);
  for (const bad of [{}, { qa: 'x' }, { qa: [] }, { qa: [{ q: ' ', a: ' ' }] }, { qa: [{ q: 'q' }] }]) assert.deepStrictEqual(marks(line(bad)), []);
  const many = marks(line({ qa: Array.from({ length: 9 }, (_, i) => ({ q: 'q' + i, a: 'a' + i })) }));
  assert.strictEqual(many[0].qa.length, L.TALK_ASK_QA_MAX);
  const long = marks(line({ qa: [{ q: '가'.repeat(900), a: '나'.repeat(900) + '\u001b[31m' }] }))[0].qa[0];
  assert.strictEqual([...long.q].length, L.TALK_ASK_Q_MAX); assert.strictEqual([...long.a].length, L.TALK_ASK_A_MAX); assert.ok(!long.a.includes('\u001b'));
  const rj = srcText('renderer/renderer.js');
  assert.ok(rj.includes("if (m && m.kind === 'ask' && Array.isArray(m.qa)) return readAskedEl(m);") && rj.includes("readMarks.some((m) => m.kind === 'compact' && m.at >= lastAt)"), '답한 질문·전달 표지는 압축 표지로 세지 않는다');
});
t('talkParse marks: relay 전달 표지(R48) 해석·나쁜 k 버림·120자 자름', () => {
  const user = JSON.stringify({ v: 1, at: 1700000000, role: 'user', text: '질문' });
  const line = (o) => JSON.stringify(Object.assign({ v: 1, at: 1700000010, role: 'mark', kind: 'relay' }, o));
  const marks = (...ls) => L.talkParse([user, ...ls].join('\n')).marks;
  assert.deepStrictEqual(marks(line({ items: [{ k: 'decision', t: 'a: 결정\n둘째 줄' }, { k: 'memory', t: '기억 (바뀜)' }], more: 3 })), [{ at: 1700000010, kind: 'relay', items: [{ k: 'decision', t: 'a: 결정 둘째 줄' }, { k: 'memory', t: '기억 (바뀜)' }], more: 3 }]);
  assert.deepStrictEqual(marks(line({ items: [{ k: 'decision', t: 'a', r: 'r2' }, { k: 'memory', t: 'b', r: 'x9' }] }))[0].items, [{ k: 'decision', t: 'a', r: 'r2' }, { k: 'memory', t: 'b' }]); // 번호(R49)는 rN 모양만
  assert.deepStrictEqual(marks(line({ items: [{ k: 'bad', t: 'x' }, { k: 'journal', t: 5 }, null, { k: 'candidate', t: '후보' }, { k: 'decision', t: ' ' }] })), [{ at: 1700000010, kind: 'relay', items: [{ k: 'candidate', t: '후보' }], more: 0 }]);
  for (const bad of [{}, { items: 'x' }, { items: [] }, { items: [{ k: 'x', t: 'y' }] }]) assert.deepStrictEqual(marks(line(bad)), []);
  const long = marks(line({ items: [{ k: 'decision', t: '가'.repeat(300) + '\u001b[31m' }] }))[0].items[0].t;
  assert.strictEqual([...long].length, 120); assert.ok(long.endsWith('…') && !long.includes('\u001b'));
  assert.strictEqual(marks(line({ items: Array.from({ length: 12 }, () => ({ k: 'decision', t: 'x' })) }))[0].items.length, 8);
});
t('talkParse marks: 모르는 kind·at 이 수가 아님·깨진 줄은 버린다', () => {
  const r = L.talkParse([tl('user', '질문'), tm({ kind: 'other' }), tm({ kind: undefined }), tm({ at: '5' }), tm({ at: null }), tm({ at: -1 }), tm({ at: 0 }), '{깨짐 "mark"', tm({ role: 'mark2' }), tm({ at: 1700000099 })].join('\n'));
  assert.deepStrictEqual(r.marks, [{ at: 1700000099, kind: 'compact', trigger: 'manual' }]);
  assert.strictEqual(r.items.length, 1);
});
t('talkParse marks: 50개 상한(최근 것), 표지는 항목 수 상한에 들지 않는다', () => {
  const lines = [tl('user', '질문')]; for (let i = 0; i < 60; i++) lines.push(tm({ at: 1700000100 + i }));
  const r = L.talkParse(lines.join('\n'));
  assert.strictEqual(r.marks.length, 50); assert.strictEqual(r.marks[0].at, 1700000110); assert.strictEqual(r.marks[49].at, 1700000159);
  const r2 = L.talkParse(lines.join('\n'), { max: 1 }); assert.strictEqual(r2.items.length, 1); assert.strictEqual(r2.more, false);
});
t('talkParse marks: 해석하지 않은 옛 항목보다 이른 표지는 버린다', () => {
  const lines = [tm({ at: 1699999000 }), tl('user', '옛 질문', { at: 1699999500 }), tl('user', '새 질문', { at: 1700000500 }), tm({ at: 1700000600 })];
  const r = L.talkParse(lines.join('\n'), { max: 1 });
  assert.strictEqual(r.more, true); assert.deepStrictEqual(r.marks.map((m) => m.at), [1700000600]);
});
t('압축 구분 줄: 렌더러 연결(원문 검사)', () => {
  const fs = require('fs'); const path = require('path');
  const rd = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const mn = srcText('main.js'); const i18 = fs.readFileSync(path.join(APP_DIR, 'i18n.js'), 'utf8');
  assert.ok(mn.includes('marks: Array.isArray(res.marks) ? res.marks : []'));
  assert.ok(rd.includes('readMarks = Array.isArray(res.marks)') && rd.includes('function readMarkEl(') && rd.includes("el('div', 'read-mark')"));
  assert.ok(rd.includes('putMarks(it &&') && rd.includes('putMarks(null)'));
  assert.ok(rd.includes("classList.toggle('comp', !wait && comp)") && rd.includes("sessSrc === 'compact' && !markShown"));
  assert.ok(/\.read-status\.comp\{[^}]*display:flex/.test(css) && !/\.read-status\.comp\{[^}]*(background|border)/.test(css) && /\.read-status\.comp::before\{[^}]*animation:sbspin/.test(css) && !/\.read-status\.comp[^{]*\{[^}]*--or/.test(css)) // 상자 없이 고리 + 한 줄(작업 중 머리와 같은 모양);
  assert.ok(/\.read-mark\{/.test(css) && /\.read-mark::before/.test(css));
  for (const k of ['read.mark.manual', 'read.mark.auto']) assert.strictEqual(i18.split("'" + k + "'").length - 1, 2);
});
t('talkParse 빈 글·문자열 아님·한글·끝 줄바꿈 없음', () => {
  for (const v of ['', null, undefined, 5, {}, []]) assert.deepStrictEqual(L.talkParse(v), { items: [], more: false, marks: [] });
  assert.deepStrictEqual(L.talkParse('\n\n  \n'), { items: [], more: false, marks: [] });
  const r = L.talkParse(tl('user', '질문입니다') + '\n' + tl('assistant', '답변입니다')); // 끝에 줄바꿈 없음
  assert.strictEqual(r.items.length, 2); assert.strictEqual(r.items[0].text, '질문입니다');
  assert.strictEqual(L.talkParse(tl('user', 'a'), null).items.length, 1);
});
t('talkParse __proto__ 키가 든 줄은 필요한 필드만 옮긴다', () => {
  const r = L.talkParse('{"v":1,"at":5,"role":"user","text":"p","__proto__":{"polluted":1,"role":"assistant"},"constructor":{"x":1}}\n{"__proto__":{"role":"user","at":3,"text":"y"}}');
  assert.strictEqual(r.items.length, 1); assert.deepStrictEqual(Object.keys(r.items[0]), ['role', 'at', 'text']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.getPrototypeOf(r.items[0]), Object.prototype);
});

// ---- surfaceParse (화면 블록) ----
const sp = (s) => L.surfaceParse(s);
const SURF_EXAMPLE = [
  'title: 읽기 화면 1부 점검', 'stat: 앱 시험 | 448 | 실패 0', 'stat: 스크립트 시험 | 6 | 모두 통과', 'bar: 구현 단계 | 6 / 6', 'bar: 실제 사용 확인 | 1 / 7',
  'kv: 브랜치 | main', 'kv: 커밋 | 9b6662e', 'warn: 설치된 앱은 아직 새 빌드가 아닙니다.', 'table: 남은 확인', '| 항목 | 상태 |', '|---|---|', '| 한글 조합 중 Enter | 확인 전 |', '| 만족도 설문 | 확인 전 |',
  'choice: 다음에 무엇을 할까요?', '- 설치된 앱을 새 빌드로 교체해', '- 커밋만 해', 'next: 남은 위험을 자세히 알려 줘', 'next: 2부 범위를 다시 보여 줘',
].join('\n');
t('surfaceParse 11.3 예시 블록 전체', () => {
  const r = sp(SURF_EXAMPLE);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.title, '읽기 화면 1부 점검'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'kv', 'note', 'table', 'choice']);
  assert.deepStrictEqual(r.parts[0].items, [{ label: '앱 시험', value: '448', note: '실패 0' }, { label: '스크립트 시험', value: '6', note: '모두 통과' }]);
  assert.deepStrictEqual(r.parts[1].items, [{ label: '구현 단계', value: 6, max: 6, text: '6 / 6' }, { label: '실제 사용 확인', value: 1, max: 7, text: '1 / 7' }]);
  assert.deepStrictEqual(r.parts[2].items, [{ k: '브랜치', v: 'main' }, { k: '커밋', v: '9b6662e' }]);
  assert.deepStrictEqual(r.parts[3], { t: 'note', kind: 'warn', text: '설치된 앱은 아직 새 빌드가 아닙니다.' });
  assert.strictEqual(r.parts[4].title, '남은 확인'); assert.strictEqual(r.parts[4].rows.length, 2); assert.deepStrictEqual(r.parts[4].head, [[{ s: 'text', v: '항목' }], [{ s: 'text', v: '상태' }]]);
  assert.deepStrictEqual(r.parts[5], { t: 'choice', q: '다음에 무엇을 할까요?', options: ['설치된 앱을 새 빌드로 교체해', '커밋만 해'] });
  assert.deepStrictEqual(r.next, ['남은 위험을 자세히 알려 줘', '2부 범위를 다시 보여 줘']);
});
t('surfaceParse title: 첫 줄만, 60자', () => {
  const r = sp('title: ' + '가'.repeat(70) + '\ntitle: 둘째');
  assert.strictEqual(r.title.length, 60); assert.strictEqual(r.ok, true); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'title: ' + '가'.repeat(70) }, { t: 'text', text: 'title: 둘째' }]); // 잘린 제목과 둘째 title 은 원문이 글 부품으로 남는다
  assert.strictEqual(sp('title: 하나').title, '하나');
});
t('surfaceParse stat: 보조 글 생략, 칸 부족은 글, \\| 와 공백', () => {
  let r = sp('stat:   a  |  b  ');
  assert.deepStrictEqual(r.parts, [{ t: 'stats', items: [{ label: 'a', value: 'b', note: '' }] }]);
  r = sp('stat: 이름만'); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat: 이름만' }]);
  r = sp('stat: a \\| b | c \\| d | e'); assert.deepStrictEqual(r.parts[0].items[0], { label: 'a | b', value: 'c | d', note: 'e' });
  r = sp('stat: x | y\nbar: q | 1 / 2\nstat: z | w'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'stats']); // 종류가 바뀌면 묶음도 바뀐다
});
t('surfaceParse stat: 40개까지 부품, 넘은 줄은 원문 글 부품(버리지 않는다), 글자 수 제한', () => {
  const N = L.SURF_STATS_MAX; assert.strictEqual(N, 40);
  const st = (n) => Array.from({ length: n }, (_, k) => 'stat: n' + k + ' | v').join('\n');
  let r = sp(st(10)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 10); assert.strictEqual(r.truncated, false);
  r = sp(st(N)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, N);
  r = sp(st(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'stat: n' + N + ' | v' }, { t: 'text', text: 'stat: n' + (N + 1) + ' | v' }]);
  const line = 'stat: ' + 'a'.repeat(40) + ' | ' + 'b'.repeat(30) + ' | ' + 'c'.repeat(50);
  r = sp(line); const q = r.parts[0].items[0];
  assert.deepStrictEqual([q.label.length, q.value.length, q.note.length], [30, 20, 40]);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: line }]); assert.strictEqual(r.truncated, false); // 잘린 칸의 원문은 바로 뒤에 남는다
});
t('surfaceParse bar: 값/최대, 퍼센트, 소수', () => {
  let r = sp('bar: a | 3 / 4\nbar: b | 72%\nbar: c | 0.5/2');
  assert.deepStrictEqual(r.parts[0].items, [{ label: 'a', value: 3, max: 4, text: '3 / 4' }, { label: 'b', value: 72, max: 100, text: '72%' }, { label: 'c', value: 0.5, max: 2, text: '0.5/2' }]);
  assert.strictEqual(r.parts.length, 1);
});
t('surfaceParse bar: 범위 밖은 맞추고, 숫자 아님·max 0 이하·칸 부족은 글', () => {
  let r = sp('bar: a | 9 / 4\nbar: b | 150%');
  assert.deepStrictEqual(r.parts[0].items.map((x) => [x.value, x.max]), [[4, 4], [100, 100]]);
  r = sp('bar: a | 많음\nbar: b | 3 / 0\nbar: c | -1 / 5\nbar: d\nbar: | 1 / 2\nbar: e | 1e3 / 5');
  assert.strictEqual(r.ok, false); assert.strictEqual(r.parts.length, 6); assert.ok(r.parts.every((p) => p.t === 'text'));
  r = sp('bar: a | 1 / 5\nbar: b | x'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['bars', 'text']);
  r = sp('bar: a | ' + '9'.repeat(400) + ' / 5'); assert.strictEqual(r.parts[0].t, 'text'); // 무한대는 숫자가 아니다
});
t('surfaceParse bar: 40개까지 부품, 넘은 줄은 원문 글 부품', () => {
  const N = L.SURF_BARS_MAX; assert.strictEqual(N, 40);
  const br = (n) => Array.from({ length: n }, (_, k) => 'bar: b' + k + ' | 1 / 2').join('\n');
  let r = sp(br(9)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 9); assert.strictEqual(r.truncated, false);
  r = sp(br(N + 1)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'bar: b' + N + ' | 1 / 2' }]);
});
t('surfaceParse kv: 정상, 칸 부족, \\|, 제한', () => {
  let r = sp('kv: 경로 | a \\| b');
  assert.deepStrictEqual(r.parts, [{ t: 'kv', items: [{ k: '경로', v: 'a | b' }] }]);
  r = sp('kv: 항목만'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'kv: 항목만' }]);
  const kvs = (n) => Array.from({ length: n }, (_, k) => 'kv: k' + k + ' | v').join('\n');
  r = sp(kvs(13)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 13); assert.strictEqual(r.truncated, false);
  r = sp(kvs(L.SURF_KV_MAX + 1)); assert.strictEqual(L.SURF_KV_MAX, 80); assert.strictEqual(r.parts[0].items.length, L.SURF_KV_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'kv: k' + L.SURF_KV_MAX + ' | v' }]); // 한도를 넘은 줄은 원문이 글 부품으로 남는다
  const line = 'kv: ' + 'k'.repeat(40) + ' | ' + 'v'.repeat(250);
  r = sp(line); assert.deepStrictEqual([r.parts[0].items[0].k.length, r.parts[0].items[0].v.length], [30, 200]);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: line }]); assert.strictEqual(r.truncated, false);
});
t('surfaceParse note·warn: 정상, 빈 글, 30개 제한, 글 안 꾸밈은 글자 그대로', () => {
  let r = sp('note: **굵게** `코드`\nwarn: 주의');
  assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'note', text: '**굵게** `코드`' }, { t: 'note', kind: 'warn', text: '주의' }]);
  r = sp('note:'); assert.strictEqual(r.ok, false);
  r = sp(['note: 1', 'warn: 2', 'note: 3', 'warn: 4', 'note: 5'].join('\n')); assert.strictEqual(r.parts.length, 5); assert.ok(r.parts.every((p) => p.t === 'note')); assert.strictEqual(r.truncated, false);
  const N = L.SURF_NOTES_MAX; assert.strictEqual(N, 30);
  r = sp(Array.from({ length: N + 2 }, (_, k) => (k % 2 ? 'warn: ' : 'note: ') + k).join('\n')); // note 와 warn 을 합쳐 센다
  assert.strictEqual(r.parts.filter((p) => p.t === 'note').length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(N), [{ t: 'text', text: 'note: ' + N }, { t: 'text', text: 'warn: ' + (N + 1) }]);
  r = sp('note: ' + 'x'.repeat(400)); assert.strictEqual(r.parts[0].text.length, 300);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'note: ' + 'x'.repeat(400) }]); assert.strictEqual(r.truncated, false);
});
t('surfaceParse table: 정렬, 칸 \\|, 칸 부족·초과, 8열 100행', () => {
  let r = sp('table:\n| a | b |\n|:--|--:|\n| 1 \\| 2 | 3 |\n| 4 |');
  const tb = r.parts[0];
  assert.strictEqual(tb.t, 'table'); assert.strictEqual(tb.title, ''); assert.deepStrictEqual(tb.align, ['left', 'right']);
  assert.deepStrictEqual(tb.rows, [[[{ s: 'text', v: '1 | 2' }], [{ s: 'text', v: '3' }]], [[{ s: 'text', v: '4' }], []]]);
  const C = L.SURF_TABLE_COLS; const R = L.SURF_TABLE_ROWS; assert.strictEqual(C, 8); assert.strictEqual(R, 100);
  const tbl = (cols, rows) => ['table: 제목', '| ' + Array.from({ length: cols }, (_, k) => 'h' + k).join(' | ') + ' |', '|' + '---|'.repeat(cols), ...Array.from({ length: rows }, () => '| 1 | 2 |')];
  r = sp(tbl(C, R).join('\n'));
  assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].head.length, C); assert.strictEqual(r.parts[0].rows.length, R); assert.ok(!('cut' in r.parts[0])); assert.strictEqual(r.truncated, false);
  const src = tbl(C + 1, R + 2); r = sp(src.join('\n'));
  assert.strictEqual(r.parts[0].head.length, C); assert.strictEqual(r.parts[0].rows.length, R); assert.strictEqual(r.parts[0].cut, true); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts[0].align.length, C);
  assert.deepStrictEqual(r.parts.slice(1), src.map((x) => ({ t: 'text', text: x }))); // 표가 담지 못한 열·행이 있으면 표 줄의 원문이 뒤에 남는다
});
t('surfaceParse table: 표 줄이 없으면 글, 표는 12개까지, 13번째는 글, **굵게**는 글자 그대로', () => {
  let r = sp('table: 제목만\nkv: a | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'kv']);
  r = sp('section: 1\ntable: 하나\n| a |\n|---|\n| 1 |\n\nsection: 2\ntable: 둘\n| b |\n|---|\n| 2 |'); assert.strictEqual(r.truncated, false); // 구역마다 표(사용자 보고: 둘째 표가 글로 나옴)
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['section', 'table', 'section', 'table']); assert.strictEqual(r.parts[3].title, '둘'); assert.deepStrictEqual(r.parts[3].rows, [[[{ s: 'text', v: '2' }]]]);
  assert.strictEqual(L.SURF_TABLES_MAX, 12);
  const many = Array.from({ length: L.SURF_TABLES_MAX + 1 }, (_, k) => 'table: t' + k + '\n| h |\n| ' + k + ' |').join('\n');
  r = sp(many); assert.strictEqual(r.parts.filter((p) => p.t === 'table').length, L.SURF_TABLES_MAX);
  assert.deepStrictEqual(r.parts.slice(L.SURF_TABLES_MAX), [{ t: 'text', text: 'table: t12' }, { t: 'text', text: '| h |' }, { t: 'text', text: '| 12 |' }]);
  r = sp('table:\n| **a** |\n| `b` |'); assert.deepStrictEqual(r.parts[0].head, [[{ s: 'text', v: '**a**' }]]); assert.deepStrictEqual(r.parts[0].rows, [[[{ s: 'text', v: '`b`' }]]]);
});
t('surfaceParse mdParse 표와 같은 모양(함수 공유)', () => {
  const md = L.mdParse('| a | b |\n|:-:|---|\n| 1 | 2 |').blocks[0];
  const sf = sp('table:\n| a | b |\n|:-:|---|\n| 1 | 2 |').parts[0];
  assert.deepStrictEqual([sf.align, sf.head, sf.rows], [md.align, md.head, md.rows]);
});
t('surfaceParse choice: 정상, 선택지 1개·0개는 글, 5개 제한, 둘째 묶음은 글', () => {
  let r = sp('choice: 질문\n- 가\n- 나\n- 다');
  assert.deepStrictEqual(r.parts, [{ t: 'choice', q: '질문', options: ['가', '나', '다'] }]);
  r = sp('choice: 질문\n- 하나만'); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '질문' }, { t: 'text', text: '하나만' }]);
  r = sp('choice: 질문'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '질문' }]);
  r = sp('choice: q\n' + Array.from({ length: 7 }, (_, k) => '- o' + k).join('\n')); assert.ok(r.parts.every((p) => p.t === 'text')); assert.strictEqual(r.parts.length, 8); assert.strictEqual(r.truncated, false); // 5개 넘으면 일부만 단추로 만들지 않는다
  r = sp('choice: a\n- 1\n- 2\nchoice: b\n- 3\n- 4'); assert.deepStrictEqual(r.parts[0], { t: 'choice', q: 'a', options: ['1', '2'] }); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'choice: b' }, { t: 'text', text: '- 3' }, { t: 'text', text: '- 4' }]); // 둘째 묶음은 단추가 되지 않고 원문이 남는다
  r = sp('choice: q\n- ' + 'x'.repeat(120) + '\n- y'); assert.strictEqual(r.parts[0].options[0].length, 120); assert.strictEqual(r.truncated, false); // 120자는 단추
  r = sp('- 선택지 아닌 줄'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: '- 선택지 아닌 줄' }]);
});
t('surfaceParse choice·next: 제어 문자를 지우고 한 줄로, 빈 것은 버린다', () => {
  const r = sp('choice: q\n- 열어\u001b[201~ 줘\u0007\n- ​‮\n- 둘\u0000째\n- 셋째\nnext: 다음\u001b[31m 질문\nnext: \u0003\nnext:');
  assert.deepStrictEqual(r.parts[0].options, ['열어[201~ 줘', '둘째', '셋째']);
  assert.deepStrictEqual(r.next, ['다음[31m 질문']);
  for (const o of r.parts[0].options.concat(r.next)) assert.ok(!/[\u0000-\u001f\u007f-\u009f​‮]/.test(o));
  assert.deepStrictEqual(sp('choice: q\n- a\tb\n- c').parts[0].options, ['a b', 'c']);
  const one = sp('choice: q\n- \u0007\n- 하나'); assert.strictEqual(one.parts[0].t, 'text'); // 정리 뒤 비면 버려 1개가 남는다
});
t('surfaceParse next: 3개, 120자, 블록 어디에 있든 모은다, 4개째는 글', () => {
  const r = sp('next: a\nkv: x | y\nnext: ' + 'b'.repeat(120) + '\nnote: n\nnext: c\nnext: d');
  assert.deepStrictEqual(r.next, ['a', 'b'.repeat(120), 'c']); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['kv', 'note', 'text']); assert.strictEqual(r.parts[2].text, 'd');
  assert.deepStrictEqual(sp('next: 하나'), { ok: true, title: '', sub: '', parts: [], next: ['하나'], truncated: false });
});
t('surfaceParse 모르는 줄은 글, 키워드는 줄 맨 앞 소문자 영어 + 콜론', () => {
  const r = sp('그냥 글\n     stat: a | b\nSTAT: a | b\nstat a | b\nfoo: bar\nkv: a | b\n\n\n뒤 글');
  assert.deepStrictEqual(r.parts.map((p) => p.t + (p.text ? ':' + p.text : '')), ['text:그냥 글', 'text:stat: a | b', 'text:STAT: a | b', 'text:stat a | b', 'text:foo: bar', 'kv', 'text:뒤 글']);
  assert.strictEqual(r.ok, true);
});
t('surfaceParse 부품 없음은 ok false', () => {
  for (const v of ['', '   \n  ', '그냥 글\n둘째 줄', 'stat: 칸부족', 'title:']) assert.strictEqual(sp(v).ok, false);
  for (const v of [null, undefined, 5, {}, []]) assert.deepStrictEqual(sp(v), { ok: false, title: '', sub: '', parts: [], next: [], truncated: false });
  assert.deepStrictEqual(sp(''), { ok: false, title: '', sub: '', parts: [], next: [], truncated: false });
});
t('surfaceParse 2000줄·200000자 제한: 블록 전체 한도로 뒤를 읽지 못할 때만 truncated', () => {
  const LN = L.SURF_LINES_MAX; const CH = L.SURF_CHARS_MAX; assert.strictEqual(LN, 2000); assert.strictEqual(CH, 200000);
  let r = sp(Array.from({ length: LN + 10 }, (_, k) => 'note: ' + k).join('\n'));
  assert.strictEqual(r.truncated, true); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.parts.filter((p) => p.t === 'note').length, L.SURF_NOTES_MAX); // 읽은 줄은 note 30개와 나머지 글 부품으로 모두 남는다
  r = sp(Array.from({ length: LN + 1 }, () => '그냥').join('\n')); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.truncated, true);
  r = sp(Array.from({ length: LN }, () => '그냥').join('\n')); assert.strictEqual(r.parts.length, LN); assert.strictEqual(r.truncated, false);
  r = sp('kv: a | ' + 'x'.repeat(CH + 1000)); assert.strictEqual(r.truncated, true); assert.strictEqual(r.ok, false); assert.strictEqual(r.parts.length, 0); // 줄 중간에서 잘리면 그 줄은 버린다
  r = sp('kv: a | b\nkv: c | ' + 'x'.repeat(CH + 1000)); assert.strictEqual(r.truncated, true); assert.deepStrictEqual(r.parts[0].items, [{ k: 'a', v: 'b' }]);
  // 예전 한도(60줄·6000자)를 넘어도 블록 전체 한도 안이면 모두 그린다
  r = sp(Array.from({ length: 70 }, (_, k) => 'note: ' + k).join('\n')); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.length, 70);
  assert.deepStrictEqual(r.parts.slice(L.SURF_NOTES_MAX).map((p) => p.t + ':' + p.text), Array.from({ length: 70 - L.SURF_NOTES_MAX }, (_, k) => 'text:note: ' + (k + L.SURF_NOTES_MAX)));
  const long = 'kv: a | ' + 'x'.repeat(7000);
  r = sp(long); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts[0].items[0].v.length, L.SURF_KV_VALUE_MAX);
  const rest = r.parts.slice(1); assert.ok(rest.length > 1 && rest.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX)); // 긴 글은 자르지 않고 2000자씩 여러 부품으로 나눈다
  assert.strictEqual(rest.map((p) => p.text).join(''), long);
  r = sp('😀'.repeat(1500)); assert.deepStrictEqual(r.parts.map((p) => p.text.length), [2000, 1000]); assert.strictEqual(r.parts.map((p) => p.text).join(''), '😀'.repeat(1500)); assert.strictEqual(r.truncated, false);
  r = sp('title: t\n' + ' '.repeat(10) + '\n'.repeat(3) + 'kv: a | b\n'); assert.strictEqual(r.truncated, false);
});
t('surfaceParse 아주 긴 입력·이상한 입력에서 예외 없음', () => {
  for (const v of ['x'.repeat(5 * 1024 * 1024), 'stat: a | b\n'.repeat(500000), '|'.repeat(300000), '\\|'.repeat(200000), 'table:\n' + '| a '.repeat(100000), '\u0000‮'.repeat(100000), 'choice: q\n' + '- a\n'.repeat(100000), '\ud800'.repeat(50000), '\r\n'.repeat(100000)]) {
    const r = sp(v);
    assert.strictEqual(typeof r.ok, 'boolean'); assert.ok(Array.isArray(r.parts)); assert.ok(r.next.length <= 3);
  }
  assert.strictEqual(sp('x'.repeat(5 * 1024 * 1024)).truncated, true);
});

// ---- 11절 보강: 잘리거나 위험한 글은 단추가 되지 않는다 ----
const surfFill = (n) => { // 줄 구분 글자까지 합쳐 정확히 n 글자인 채움 줄들(끝 \n 포함, 한 줄 1330자 이하, 줄 수는 블록 줄 한도 2000 보다 적다)
  const out = []; let left = n;
  while (left > 0) { const len = Math.min(left, 1331); out.push('가'.repeat(len - 1)); left -= len; }
  return out.join('\n') + '\n';
};
t('surfaceParse 200000자 경계: 줄 중간에서 잘리면 그 줄을 버린다("하지 마" 가 잘린 next 는 단추가 되지 않는다)', () => {
  const CH = L.SURF_CHARS_MAX; assert.strictEqual(CH, 200000);
  const fill = surfFill(CH - 8); assert.strictEqual(fill.length, CH - 8); assert.ok(fill.split('\n').length < L.SURF_LINES_MAX);
  const line = 'next: 푸시하지 마'; // (CH - 8) + 8 = CH 에서 '푸시' 바로 뒤가 잘린다
  const cutAt = (fill + line).slice(0, CH); assert.ok(cutAt.endsWith('푸시'));
  const r = sp(fill + line);
  assert.strictEqual(r.truncated, true); assert.deepStrictEqual(r.next, []); assert.ok(!JSON.stringify(r).includes('푸시'));
  assert.deepStrictEqual(sp(fill + 'next: 푸시하지 마\nnext: 둘').next, []);
});
t('surfaceParse 200000자 경계: 줄이 끝난 곳에서 잘리면 그 앞 줄은 남는다', () => {
  const CH = L.SURF_CHARS_MAX;
  const fill = surfFill(CH - 10); const r = sp(fill + 'next: 하나\nnext: 둘');
  assert.strictEqual(r.truncated, true); assert.ok(r.parts.length >= 1); assert.deepStrictEqual(r.next, ['하나']);
  const r2 = sp('kv: a | b\n' + surfFill(CH - 15) + 'next: 잘림'); assert.strictEqual(r2.truncated, true); assert.deepStrictEqual(r2.next, []); assert.strictEqual(r2.parts[0].t, 'kv');
  const r3 = sp(surfFill(CH - 9) + 'next: 하나\nnext: 둘'); assert.strictEqual(r3.truncated, true); assert.deepStrictEqual(r3.next, ['하나']); // 딱 줄 끝에서 잘린다
});
t('surfaceParse 200000자 경계: 선택지 줄이 잘리면 묶음 전체가 글(일부 선택지가 단추가 되지 않는다)', () => {
  const fill = surfFill(L.SURF_CHARS_MAX - 10);
  for (const tail of ['choice: 질문\n- 가\n- 나\n- 다다다다다다다다다다', 'choice: 질문\n- 가\n- 나']) {
    const r = sp(fill + tail);
    assert.strictEqual(r.truncated, true); assert.ok(r.parts.every((p) => p.t !== 'choice'), tail);
  }
});
t('surfaceParse 2000줄: choice 의 선택지 줄 중간·바로 뒤에서 잘리면 단추가 되지 않는다', () => {
  const pad = (n) => Array.from({ length: n + (L.SURF_LINES_MAX - 40) }, (_, k) => '줄' + k).join('\n') + '\n';
  const kinds = (s) => sp(s).parts.map((p) => p.t);
  // 37줄 뒤의 choice: 38 질문, 39·40 선택지, 41 선택지(잘림)
  let r = sp(pad(37) + 'choice: 질문\n- 가\n- 나\n- 다'); assert.ok(!kinds(pad(37) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice')); assert.strictEqual(r.truncated, true);
  assert.ok(r.parts.filter((p) => p.t === 'text').some((p) => p.text === '질문')); assert.ok(r.parts.some((p) => p.text === '나'));
  // 선택지 줄 바로 뒤에서 잘림(40줄째가 마지막 선택지)
  assert.ok(!kinds(pad(37) + 'choice: 질문\n- 가\n- 나\n뒤 글').includes('choice'));
  assert.ok(!kinds(pad(38) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice')); // 40줄째가 선택지 줄
  assert.ok(!kinds(pad(39) + 'choice: 질문\n- 가\n- 나').includes('choice')); // 40줄째가 choice 줄
  // 잘린 줄이 choice 와 상관없으면 단추
  assert.ok(kinds(pad(10) + 'choice: 질문\n- 가\n- 나\n' + pad(40)).includes('choice'));
  r = sp(pad(10) + 'choice: 질문\n- 가\n- 나\n' + pad(40)); assert.strictEqual(r.truncated, true);
  // 40줄을 넘지 않으면 끝에 있어도 단추
  assert.ok(kinds(pad(36) + 'choice: 질문\n- 가\n- 나\n- 다').includes('choice'));
});
t('surfaceParse 선택지 120자 초과: 자르지 않고 묶음 전체가 글', () => {
  const long = 'ㄱ'.repeat(121);
  let r = sp('choice: 질문\n- 가\n- ' + long);
  assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'text', 'text']);
  assert.deepStrictEqual(r.parts.map((p) => p.text), ['질문', '가', long]); assert.strictEqual(r.ok, false);
  r = sp('choice: 질문\n- ' + long + '\n- 가'); assert.ok(r.parts.every((p) => p.t === 'text'));
  assert.deepStrictEqual(sp('choice: q\n- ' + 'ㄱ'.repeat(120) + '\n- 나').parts[0].options[0].length, 120);
  // 정리 뒤 글자 수로 센다: 공백 정리 뒤 120자면 단추
  assert.strictEqual(sp('choice: q\n- ' + 'ㄱ'.repeat(60) + '   ' + 'ㄴ'.repeat(59) + '\n- 나').parts[0].t, 'choice');
});
t('surfaceParse next 120자 초과: 자르지 않고 text 부품', () => {
  const long = 'ㄱ'.repeat(121);
  const r = sp('next: ' + long + '\nnext: 정상');
  assert.deepStrictEqual(r.next, ['정상']); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts, [{ t: 'text', text: long }]);
  const r2 = sp('next: ' + 'ㄱ'.repeat(120)); assert.strictEqual(r2.next[0].length, 120); assert.strictEqual(r2.truncated, false);
});
t('surfaceParse 선택지·next 가 ! / # 로 시작하면 단추가 되지 않는다', () => {
  for (const c of ['!rm -rf x', '/clear', '#메모', '  !공백 뒤']) {
    const r = sp('choice: 질문\n- 정상\n- ' + c);
    assert.ok(r.parts.every((p) => p.t !== 'choice'), c); assert.deepStrictEqual(r.parts.map((p) => p.text), ['질문', '정상', c.trim()]);
    const n = sp('next: 정상 하나\nnext: ' + c);
    assert.deepStrictEqual(n.next, ['정상 하나']); assert.deepStrictEqual(n.parts, [{ t: 'text', text: c.trim() }]);
  }
  const c2 = sp('choice: q\n- \u0007/clear\n- 나'); assert.strictEqual(c2.parts[0].t, 'text'); // 제어 문자를 지운 뒤 맨 앞 글자로 본다
  assert.strictEqual(sp('choice: q\n- 가!\n- 나/다#').parts[0].t, 'choice'); // 맨 앞 글자만 본다
  assert.deepStrictEqual(sp('next: 가/나').next, ['가/나']);
});
t('surfaceParse 선택지 6개 이상: 일부만 단추로 만들지 않고 묶음 전체가 글', () => {
  const r = sp('choice: q\n' + Array.from({ length: 6 }, (_, k) => '- o' + k).join('\n'));
  assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.map((p) => p.text), ['q', 'o0', 'o1', 'o2', 'o3', 'o4', 'o5']); assert.ok(r.parts.every((p) => p.t === 'text'));
  assert.strictEqual(sp('choice: q\n' + Array.from({ length: 5 }, (_, k) => '- o' + k).join('\n')).parts[0].options.length, 5);
});
t('surfaceParse sub: 1개, 120자, 빈 글, title 없이도 그린다', () => {
  let r = sp('title: 제목\nsub: 부제 한 줄'); assert.strictEqual(r.sub, '부제 한 줄'); assert.strictEqual(r.ok, true); assert.strictEqual(r.truncated, false);
  r = sp('sub: 부제만'); assert.strictEqual(r.ok, true); assert.strictEqual(r.title, ''); assert.strictEqual(r.sub, '부제만');
  r = sp('sub: 첫째\nsub: 둘째\ntitle: t'); assert.strictEqual(r.sub, '첫째'); assert.strictEqual(r.title, 't'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'sub: 둘째' }]); // 둘째 sub 는 원문이 글 부품으로 남는다
  r = sp('sub: ' + 'ㄱ'.repeat(121)); assert.strictEqual(r.sub.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'sub: ' + 'ㄱ'.repeat(121) }]);
  r = sp('title: t\nsub:'); assert.strictEqual(r.sub, ''); assert.deepStrictEqual(r.parts.map((p) => p.text), ['sub:']);
  r = sp('title: t\nsub: a \\| b'); assert.strictEqual(r.sub, 'a \\| b'); // 한 칸짜리 글: 칸을 나누지 않는다
});
t('surfaceParse section: 제목·설명, 빈 설명, \\|, 제한, 빈 칸', () => {
  let r = sp('section: 원인 | 왜 느린가'); assert.deepStrictEqual(r.parts, [{ t: 'section', title: '원인', desc: '왜 느린가' }]); assert.strictEqual(r.ok, true);
  r = sp('section: 제목만'); assert.deepStrictEqual(r.parts, [{ t: 'section', title: '제목만', desc: '' }]);
  r = sp('section: a \\| b | c \\| d'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: 'a | b', desc: 'c | d' });
  r = sp('section: | 설명만'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']); // 제목이 비면 글
  r = sp('section:'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']);
  r = sp('section: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121)); assert.strictEqual(r.parts[0].title.length, 60); assert.strictEqual(r.parts[0].desc.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'section: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121) }]);
  const N = L.SURF_SECTIONS_MAX; assert.strictEqual(N, 40);
  const secs = (n) => Array.from({ length: n }, (_, k) => 'section: s' + k + ' | 설명').join('\n');
  r = sp(secs(8)); assert.strictEqual(r.parts.length, 8); assert.ok(r.parts.every((p) => p.t === 'section')); assert.strictEqual(r.truncated, false);
  r = sp(secs(N + 2)); assert.strictEqual(r.parts.filter((p) => p.t === 'section').length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(N), [{ t: 'text', text: 'section: s' + N + ' | 설명' }, { t: 'text', text: 'section: s' + (N + 1) + ' | 설명' }]); // 한도를 넘은 줄은 키까지 원문 그대로 남는다
});
t('surfaceParse card: 정상, 빈 칸, \\|, 상한, 연달은 card 는 한 묶음', () => {
  let r = sp('card: 이름 | 설명 | 꼬리'); assert.deepStrictEqual(r.parts, [{ t: 'cards', items: [{ title: '이름', desc: '설명', tag: '꼬리' }] }]); assert.strictEqual(r.ok, true);
  r = sp('card: 이름만'); assert.deepStrictEqual(r.parts[0].items[0], { title: '이름만', desc: '', tag: '' });
  r = sp('card: 이름 | | 꼬리'); assert.deepStrictEqual(r.parts[0].items[0], { title: '이름', desc: '', tag: '꼬리' });
  r = sp('card: a \\| b | c \\| d | e \\| f'); assert.deepStrictEqual(r.parts[0].items[0], { title: 'a | b', desc: 'c | d', tag: 'e | f' });
  r = sp('card: | 설명만'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']); // 제목이 비면 글
  r = sp('card:'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text']);
  r = sp('card: ' + 'ㄱ'.repeat(41) + ' | ' + 'ㄴ'.repeat(161) + ' | ' + 'ㄷ'.repeat(25));
  assert.deepStrictEqual(r.parts[0].items[0].title.length + ',' + r.parts[0].items[0].desc.length + ',' + r.parts[0].items[0].tag.length, '40,160,24'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'card: ' + 'ㄱ'.repeat(41) + ' | ' + 'ㄴ'.repeat(161) + ' | ' + 'ㄷ'.repeat(25) }]);
  const N = L.SURF_CARDS_MAX; assert.strictEqual(N, 60);
  const cards = (n) => Array.from({ length: n }, (_, k) => 'card: c' + k).join('\n');
  r = sp(cards(11)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 11); assert.strictEqual(r.truncated, false);
  r = sp(cards(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'card: c' + N }, { t: 'text', text: 'card: c' + (N + 1) }]);
  r = sp('card: a\ncard: b\ncard: c'); assert.deepStrictEqual(r.parts.map((p) => p.t + p.items.length), ['cards3']);
  r = sp('card: a\ncard: b\nnote: 사이\ncard: c'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'note', 'cards']); assert.strictEqual(r.parts[0].items.length, 2); assert.strictEqual(r.parts[2].items.length, 1);
  r = sp('card: a\nsection: 구역\ncard: b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'section', 'cards']); // section 은 감싸지 않고 그 자리의 머리
});
// ---- 질문에 맞게 고르는 항목(§25·§26): stat 증감, line, bars, range, strip, 아이콘, 열 수 ----
t('surfNum: 엄격한 숫자만(쉼표·단위·지수·무한·1e12 초과는 NaN)', () => {
  for (const [s, n] of [['0', 0], ['-0', 0], ['12', 12], [' 3.5 ', 3.5], ['-2.25', -2.25], ['1000000000000', 1e12], ['-1000000000000', -1e12]]) assert.strictEqual(L.surfNum(s), n, s);
  for (const s of ['1,000', '12도', '$5', '1e3', '+3', '.5', '5.', '', ' ', 'abc', 'Infinity', 'NaN', '1000000000001', '1 2', '0x10', '--1', '12%']) assert.ok(Number.isNaN(L.surfNum(s)), s);
  assert.ok(Number.isNaN(L.surfNum('9'.repeat(400)))); assert.ok(Number.isNaN(L.surfNum(5))); assert.ok(Number.isNaN(L.surfNum(null)));
});
t('surfAxis: 여유·눈금 3개쯤·같은 값·음수·막대 기준선·잘못된 값', () => {
  let a = L.surfAxis([104.2, 112.4], false); assert.ok(a.min < 104.2 && a.max > 112.4 && a.ticks.length >= 2 && a.ticks.length <= 6); assert.ok(a.ticks.every((v) => v >= a.min && v <= a.max));
  a = L.surfAxis([5, 5, 5], false); assert.ok(a.max > a.min && Number.isFinite(a.min) && a.ticks.length >= 2); // 같은 값도 0 으로 나누지 않는다
  a = L.surfAxis([0, 0], false); assert.ok(a.max > a.min); a = L.surfAxis([0, 0], true); assert.ok(a.max > a.min && a.min === 0);
  a = L.surfAxis([7, 7], true); assert.strictEqual(a.min, 0); assert.ok(a.max > 7 && a.ticks.includes(0));
  a = L.surfAxis([-3, 10], true); assert.ok(a.min < -3 && a.max > 10 && a.ticks.includes(0));
  a = L.surfAxis([-9, -2], true); assert.ok(a.max === 0 && a.min < -9 && a.ticks.includes(0)); // 모두 음수여도 0 기준선
  a = L.surfAxis([1, 3.5, -2], false); assert.ok(a.min < -2 && a.max > 3.5);
  a = L.surfAxis([1e12, -1e12], false); assert.ok(Number.isFinite(a.min) && Number.isFinite(a.max) && a.ticks.every(Number.isFinite));
  a = L.surfAxis([0.001, 0.002], false); assert.ok(a.ticks.length >= 2 && a.ticks.every(Number.isFinite));
  a = L.surfAxis([], false); assert.deepStrictEqual(a.ticks, [0, 1]); a = L.surfAxis([NaN, 'x', 4], false); assert.ok(a.max > a.min); a = L.surfAxis(null, true); assert.strictEqual(a.min, 0);
});
t('surfAxis: 아주 작은 값·아주 가까운 큰 값은 두 눈금, 같은 값의 눈금은 하나', () => {
  let a = L.surfAxis([5e-324, 1e-323], false); assert.ok(a.ticks.length >= 1 && a.ticks.length <= 2 && a.ticks.every(Number.isFinite) && a.max > a.min);
  assert.deepStrictEqual(a.ticks, [...new Set(a.ticks)]);
  a = L.surfAxis([1e12, 999999999999.9999], false); assert.ok(a.ticks.length >= 1 && a.ticks.every(Number.isFinite) && a.max >= a.min); assert.deepStrictEqual(a.ticks, [...new Set(a.ticks)]);
  a = L.surfAxis([1e12, 999999999999.9999], true); assert.ok(a.ticks.every(Number.isFinite));
  a = L.surfAxis([5e-324, 5e-324], false); assert.ok(a.ticks.every(Number.isFinite) && a.max > a.min);
  a = L.surfAxis([1, 2], false); assert.ok(a.ticks.length >= 2 && a.ticks.every((v, k, ar) => k === 0 || v > ar[k - 1]));
});
t('surfFmt·surfFmtShort: 눈금 글자와 큰 수 줄이기(한국어 만·억·조, 영어 K·M·B·T)', () => {
  assert.strictEqual(L.surfFmt(1234.5), '1,234.5'); assert.strictEqual(L.surfFmt(0), '0'); assert.strictEqual(L.surfFmt(-0), '0'); assert.strictEqual(L.surfFmt(0.1234567), '0.123457');
  assert.strictEqual(L.surfFmt(1.256), '1.26'); assert.strictEqual(L.surfFmt(NaN), ''); assert.strictEqual(L.surfFmt('1'), ''); assert.strictEqual(L.surfFmt(Infinity), '');
  assert.strictEqual(L.surfFmtShort(9999, 'ko'), '9,999'); assert.strictEqual(L.surfFmtShort(12345, 'ko'), '1.23만'); assert.strictEqual(L.surfFmtShort(123456, 'ko'), '12.3만');
  assert.strictEqual(L.surfFmtShort(1234567, 'ko'), '123만'); assert.strictEqual(L.surfFmtShort(12345678, 'ko'), '1235만'); assert.strictEqual(L.surfFmtShort(123456789, 'ko'), '1.23억');
  assert.strictEqual(L.surfFmtShort(1e12, 'ko'), '1조'); assert.strictEqual(L.surfFmtShort(-250000, 'ko'), '-25만'); assert.strictEqual(L.surfFmtShort(99999999.9, 'ko'), '1억'); assert.strictEqual(L.surfFmtShort(10000, 'ko'), '1만');
  assert.strictEqual(L.surfFmtShort(9999, 'en'), '9,999'); assert.strictEqual(L.surfFmtShort(12345, 'en'), '12.3K'); assert.strictEqual(L.surfFmtShort(1234567, 'en'), '1.23M');
  assert.strictEqual(L.surfFmtShort(999999, 'en'), '1M'); assert.strictEqual(L.surfFmtShort(2.5e9, 'en'), '2.5B'); assert.strictEqual(L.surfFmtShort(1e12, 'en'), '1T'); assert.strictEqual(L.surfFmtShort(-12345, 'en'), '-12.3K');
  assert.strictEqual(L.surfFmtShort(5, 'en'), '5'); assert.strictEqual(L.surfFmtShort(NaN, 'ko'), ''); assert.strictEqual(L.surfFmtShort(null, 'ko'), ''); assert.strictEqual(L.surfFmtShort(12345, 'fr'), '12.3K');
});
t('surfItemCount: 부품마다 항목 수, 이상한 입력은 0', () => {
  assert.strictEqual(L.surfItemCount({ t: 'stats', items: [1, 2, 3] }), 3); assert.strictEqual(L.surfItemCount({ t: 'chart', points: [1, 2] }), 2); assert.strictEqual(L.surfItemCount({ t: 'chart', rows: [1, 2, 3] }), 3);
  assert.strictEqual(L.surfItemCount({ t: 'chart' }), 0); assert.strictEqual(L.surfItemCount({ t: 'table', rows: [1] }), 1); assert.strictEqual(L.surfItemCount({ t: 'table' }), 0);
  assert.strictEqual(L.surfItemCount({ t: 'note', kind: 'note', text: 'x' }), 1); assert.strictEqual(L.surfItemCount({ t: 'text', text: 'x' }), 1);
  assert.strictEqual(L.surfItemCount(null), 0); assert.strictEqual(L.surfItemCount('x'), 0); assert.strictEqual(L.surfItemCount(undefined), 0);
});
t('section: 제목 | closed (칸 둘)도 접힘, 설명은 비어 있다', () => {
  let r = sp('section: 근거 | closed\ncard: a | b'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '', closed: true, len: 1, n: 1 });
  r = sp('section: 근거 | CLOSED \ncard: a | b'); assert.strictEqual(r.parts[0].closed, true); assert.strictEqual(r.parts[0].desc, '');
  r = sp('section: 근거 | closed | closed\ncard: a | b'); assert.strictEqual(r.parts[0].desc, 'closed'); assert.strictEqual(r.parts[0].closed, true);
  r = sp('section: 근거 | closed\nwarn: 위험'); assert.strictEqual(r.parts[0].closed, undefined); assert.strictEqual(r.parts[0].desc, ''); // 몸통이 비면 평범한 제목
  r = sp('section: 근거 | 설명\ncard: a | b'); assert.strictEqual(r.parts[0].closed, undefined);
});
t('renderer.js·lib.js: 단추 대입이 주석이 아닌 코드에 있고, 줄 끝 주석 뒤에 코드가 붙지 않는다', () => {
  const src = srcText('renderer/renderer.js');
  const a = src.indexOf('function readSurfBtn('); const b = src.indexOf('function readSurfRefresh('); assert.ok(a > 0 && b > a);
  const code = src.slice(a, b).split('\n').map((ln) => { const k = ln.indexOf('//'); return k >= 0 ? ln.slice(0, k) : ln; }).join('\n'); // 줄에서 // 뒤를 뗀다
  assert.ok(code.includes("b.dataset.last = last ? '1' : '0'") && code.includes('b.disabled = true'));
  for (const f of ['renderer/renderer.js', 'lib.js']) { // // 뒤 글에 코드 모양(대입·호출 + 세미콜론)이 이어지는 줄이 없다
    const lines = srcText(f).split('\n');
    const bad = lines.filter((ln) => /\/\/ [^'"`]*\b[a-zA-Z_.]+\.(dataset|disabled|append|textContent)\b[^;]*;\s*(\/\/.*)?$/.test(ln) && /;\s+\/\/ /.test(ln)); assert.deepStrictEqual(bad, []);
  }
});
t('surfLabelIdx: 적으면 전부, 많으면 일정한 간격으로 솎는다', () => {
  assert.deepStrictEqual(L.surfLabelIdx(5, 8), [0, 1, 2, 3, 4]); assert.deepStrictEqual(L.surfLabelIdx(8, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
  const x = L.surfLabelIdx(24, 8); assert.ok(x.length <= 8 && x[0] === 0 && x.every((v, k) => k === 0 || v - x[k - 1] === x[1] - x[0]) && x[x.length - 1] < 24);
  assert.deepStrictEqual(L.surfLabelIdx(0, 8), []); assert.ok(L.surfLabelIdx(3, 1).length >= 1 && L.surfLabelIdx(3, 1)[0] === 0);
});
t('surfStatCols·surfCardCols·surfKvShort', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8].map(L.surfStatCols), [1, 2, 3, 4, 5, 3, 4, 4]);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(L.surfCardCols), [1, 2, 3, 2, 3, 3, 3, 3, 3]);
  assert.strictEqual(L.surfStatCols(0), 1); assert.strictEqual(L.surfCardCols(NaN), 1); assert.strictEqual(L.surfStatCols(99), 4);
  assert.strictEqual(L.surfKvShort([{ k: 'a', v: '짧다' }, { k: 'b', v: '가'.repeat(24) }]), true);
  assert.strictEqual(L.surfKvShort([{ k: 'a', v: '짧다' }, { k: 'b', v: '가'.repeat(25) }]), false);
  assert.strictEqual(L.surfKvShort([]), false);
});
t('아이콘 허용 목록: 20개 이름, 대소문자·공백 허용, 모르는 이름은 빈 글', () => {
  const names = ['sun', 'cloud', 'rain', 'snow', 'storm', 'wind', 'fog', 'moon', 'up', 'down', 'flat', 'check', 'warn', 'clock', 'calendar', 'money', 'home', 'user', 'file', 'star'];
  assert.deepStrictEqual([...L.SURF_ICONS].sort(), names.slice().sort());
  for (const n of names) assert.strictEqual(L.surfIcon(n), n);
  assert.strictEqual(L.surfIcon(' SUN '), 'sun'); for (const n of ['', 'sunny', 'http://x', '<svg>', 'constructor', '__proto__', null, 5]) assert.strictEqual(L.surfIcon(n), '');
  const src = srcText('renderer/renderer.js'); // 그릴 경로가 이름마다 코드에 있다
  const a = src.indexOf('const SURF_ICON_D = {'); const b = src.indexOf('};', a); const blk = src.slice(a, b);
  for (const n of names) assert.ok(new RegExp('\\b' + n + ': \'').test(blk), n);
});
t('surfaceParse stat 넷째 칸: up·down·flat·warn 만, 없거나 모르는 값은 예전 모양', () => {
  for (const v of ['up', 'down', 'flat', 'warn']) assert.deepStrictEqual(sp('stat: a | 1 | n | ' + v).parts[0].items[0], { label: 'a', value: '1', note: 'n', trend: v });
  assert.strictEqual(sp('stat: a | 1 | n |  UP ').parts[0].items[0].trend, 'up');
  for (const v of ['', 'sideways', 'up!', 'red', '1']) assert.deepStrictEqual(sp('stat: a | 1 | n | ' + v).parts[0].items[0], { label: 'a', value: '1', note: 'n' }, v);
  assert.deepStrictEqual(sp('stat: a | 1 | n').parts[0].items[0], { label: 'a', value: '1', note: 'n' }); // 넷째 칸 없음
  assert.deepStrictEqual(sp('stat: a | 1').parts[0].items[0], { label: 'a', value: '1', note: '' });
  assert.deepStrictEqual(sp('stat: a | 1 | | down').parts[0].items[0], { label: 'a', value: '1', note: '', trend: 'down' });
  assert.deepStrictEqual(L.surfTrend('up'), 'up'); assert.strictEqual(L.surfTrend('constructor'), '');
});
t('surfaceParse line: 정상, 단위, 축, 이름표', () => {
  const r = sp('line: 추이 | 도\n- 월 | 1\n- 화 | 3.5\n- 수 | -2');
  assert.strictEqual(r.ok, true); const p = r.parts[0];
  assert.strictEqual(p.t, 'chart'); assert.strictEqual(p.kind, 'line'); assert.strictEqual(p.title, '추이'); assert.strictEqual(p.unit, '도');
  assert.deepStrictEqual(p.points, [{ name: '월', value: 1, text: '1' }, { name: '화', value: 3.5, text: '3.5' }, { name: '수', value: -2, text: '-2' }]);
  assert.ok(p.axis.min < -2 && p.axis.max > 3.5 && p.axis.ticks.length >= 2); assert.deepStrictEqual(p.labels, [0, 1, 2]); assert.ok(!p.fallback);
  assert.strictEqual(sp('line: 제목\n- a | 1\n- b | 2').parts[0].unit, ''); assert.strictEqual(sp('line:\n- a | 1\n- b | 2').parts[0].title, '');
  assert.strictEqual(sp('line: 가\n- a | 1\n- b | 2').truncated, false);
});
t('surfaceParse line·bars: 숫자가 아닌 칸이 하나라도 있으면 그래프 전체를 표(fallback)로', () => {
  for (const bad of ['1,000', '12도', '1e3', '', '약 3', '$4', '1000000000001', 'NaN']) {
    for (const k of ['line', 'bars']) {
      const p = sp(k + ': 제목 | 단위\n- a | 1\n- b | ' + bad + '\n- c | 3').parts[0];
      assert.strictEqual(p.t, 'chart', bad); assert.strictEqual(p.fallback, true, bad); assert.ok(!p.points && !p.axis, bad);
      assert.strictEqual(p.rows.length, 3); assert.deepStrictEqual(p.rows[0], ['a', '1']); assert.deepStrictEqual(p.rows[1], ['b', bad]); assert.strictEqual(p.kind, k);
    }
  }
  let p = sp('line: t\n- a | 1\n- b').parts[0]; assert.strictEqual(p.fallback, true); assert.deepStrictEqual(p.rows[1], ['b', '']); // 값 칸이 없다
  p = sp('line: t\n- | 1\n- b | 2').parts[0]; assert.strictEqual(p.fallback, true); // 이름이 비었다
  p = sp('line: t\n- a | 1').parts[0]; assert.strictEqual(p.fallback, true); assert.strictEqual(p.rows.length, 1); // 점 1개
  assert.deepStrictEqual(sp('line: 제목만').parts, [{ t: 'text', text: 'line: 제목만' }]); // 점 줄이 없다
  p = sp('line: t\n- a | 1 | 덧붙임\n- b | 2').parts[0]; assert.ok(!p.fallback); // 셋째 칸은 보지 않는다
});
t('surfaceParse line·bars: 점 60개 상한, 블록당 그래프 12개, 넘은 줄은 원문 글 부품, \\| 이름', () => {
  const PM = L.SURF_PTS_MAX; const GM = L.SURF_GRAPHS_MAX; assert.strictEqual(PM, 60); assert.strictEqual(GM, 12);
  const pts = (n) => Array.from({ length: n }, (_, k) => '- p' + k + ' | ' + k);
  let r = sp('line: t\n' + pts(30).join('\n'));
  assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].points.length, 30); assert.strictEqual(r.truncated, false); assert.ok(r.parts[0].labels.length <= 8);
  r = sp('bars: t\n' + pts(PM).join('\n')); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].points.length, PM); assert.strictEqual(r.truncated, false);
  const over = ['line: t', ...pts(PM + 2)]; r = sp(over.join('\n'));
  assert.strictEqual(r.parts[0].points.length, PM); assert.strictEqual(r.truncated, false); assert.ok(r.parts[0].labels.length <= 8);
  assert.deepStrictEqual(r.parts.slice(1), over.map((x) => ({ t: 'text', text: x }))); // 그래프가 담지 못한 점이 있으면 그 그래프 줄의 원문이 뒤에 남는다
  const g = (k) => (k % 2 ? 'bars' : 'line') + ': g' + k + '\n- a | 1\n- b | 2'; // line 과 bars 를 합쳐 센다
  r = sp([0, 1, 2, 3].map(g).join('\n')); assert.deepStrictEqual(r.parts.map((p) => p.title), ['g0', 'g1', 'g2', 'g3']); assert.strictEqual(r.truncated, false);
  r = sp(Array.from({ length: GM + 1 }, (_, k) => g(k)).join('\n')); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(0, GM).map((p) => p.t + ':' + p.title), Array.from({ length: GM }, (_, k) => 'chart:g' + k));
  assert.deepStrictEqual(r.parts.slice(GM), [{ t: 'text', text: 'line: g' + GM }, { t: 'text', text: '- a | 1' }, { t: 'text', text: '- b | 2' }]);
  r = sp('line: t\n- a \\| b | 1\n- c | 2'); assert.strictEqual(r.parts[0].points[0].name, 'a | b');
  r = sp('line: ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(13) + '\n- ' + 'ㄷ'.repeat(31) + ' | 1\n- b | 2'); assert.strictEqual(r.parts[0].title.length, 60); assert.strictEqual(r.parts[0].unit.length, 12); assert.strictEqual(r.parts[0].points[0].name.length, 30); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.slice(1).map((p) => p.t), ['text', 'text', 'text']); assert.strictEqual(r.parts[2].text, '- ' + 'ㄷ'.repeat(31) + ' | 1');
  r = sp('line: t\n- a | 1\n- b | 2\nkv: k | v'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['chart', 'kv']); // 점 줄이 끝나면 다음 항목
});
t('surfaceParse bars: 음수·같은 값·0 기준선', () => {
  let p = sp('bars: t | u\n- a | -4\n- b | 6\n- c | 0').parts[0];
  assert.strictEqual(p.kind, 'bars'); assert.ok(p.axis.min < -4 && p.axis.max > 6 && p.axis.ticks.includes(0));
  p = sp('bars: t\n- a | 7\n- b | 7').parts[0]; assert.strictEqual(p.axis.min, 0); assert.ok(p.axis.max > 7);
  p = sp('bars: t\n- a | 0\n- b | 0').parts[0]; assert.ok(p.axis.max > p.axis.min && Number.isFinite(p.axis.max));
  p = sp('line: t\n- a | 5\n- b | 5').parts[0]; assert.ok(p.axis.max > p.axis.min); // 선 그래프는 0 을 끼우지 않는다
  p = sp('line: t\n- a | 100\n- b | 101').parts[0]; assert.ok(p.axis.min > 90);
});
t('surfaceParse range: 정상, 묶음 공통 축, 뒤바뀐 값, 잘못된 값은 글, 아이콘', () => {
  let r = sp('range: 월 | 12 | 21 | sun\nrange: 화 | 13.5 | 22\nrange: 수 | 9 | 17 | nosuchicon');
  assert.strictEqual(r.parts.length, 1); const p = r.parts[0]; assert.strictEqual(p.t, 'ranges'); assert.strictEqual(p.min, 9); assert.strictEqual(p.max, 22);
  assert.deepStrictEqual(p.items[0], { name: '월', low: 12, high: 21, lowText: '12', highText: '21', icon: 'sun' });
  assert.strictEqual(p.items[1].icon, ''); assert.strictEqual(p.items[2].icon, ''); assert.strictEqual(p.items[1].low, 13.5);
  r = sp('range: a | 9 | 3'); assert.deepStrictEqual(r.parts[0].items[0], { name: 'a', low: 3, high: 9, lowText: '3', highText: '9', icon: '' }); // 뒤바뀌면 맞바꾼다
  r = sp('range: a | -5 | 5'); assert.strictEqual(r.parts[0].min, -5);
  r = sp('range: a | 4 | 4'); assert.strictEqual(r.parts[0].min, 4); assert.strictEqual(r.parts[0].max, 4); // 같은 값: 그리는 쪽이 0 으로 나누지 않는다
  for (const s of ['range: a | x | 3', 'range: a | 1,000 | 3', 'range: a | 1', 'range: a', 'range: | 1 | 2', 'range: a | 1 | 2000000000000', 'range:']) { r = sp(s); assert.deepStrictEqual(r.parts.map((q) => q.t), ['text'], s); }
  r = sp('range: a | 1 | 2\nnote: 사이\nrange: b | 1 | 2'); assert.deepStrictEqual(r.parts.map((q) => q.t), ['ranges', 'note', 'ranges']); // 끊기면 다른 묶음, 각자 축
  r = sp('range: a | 0 | 10\nrange: b | 0 | 1\nnote: x\nrange: c | 50 | 60'); assert.strictEqual(r.parts[0].max, 10); assert.strictEqual(r.parts[2].min, 50);
});
t('surfaceParse range·strip: 묶음당 40줄, 종류별 묶음 12개, 넘은 줄은 원문 글 부품', () => {
  assert.deepStrictEqual([L.SURF_RANGE_MAX, L.SURF_RANGE_GROUPS_MAX, L.SURF_STRIP_MAX, L.SURF_STRIP_GROUPS_MAX], [40, 12, 40, 12]);
  const rg = (n, o) => Array.from({ length: n }, (_, k) => 'range: r' + (o || 0) + '_' + k + ' | 1 | 2').join('\n');
  const groups = (f, n) => Array.from({ length: n }, (_, k) => f(1, k)).join('\nnote: 사이\n');
  const count = (x, kind) => x.parts.reduce((a, p) => a + (p.t === kind ? p.items.length : 0), 0);
  let r = sp(rg(15)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 15); assert.strictEqual(r.truncated, false);
  r = sp(rg(L.SURF_RANGE_MAX)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, L.SURF_RANGE_MAX); assert.strictEqual(r.truncated, false);
  r = sp(rg(L.SURF_RANGE_MAX + 1)); assert.strictEqual(r.parts[0].items.length, L.SURF_RANGE_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'range: r0_' + L.SURF_RANGE_MAX + ' | 1 | 2' }]); // 묶음 한도를 넘은 줄은 원문이 남는다
  r = sp(rg(2, 0) + '\nnote: a\n' + rg(2, 1) + '\nnote: b\n' + rg(2, 2)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['ranges', 'note', 'ranges', 'note', 'ranges']); assert.strictEqual(r.truncated, false);
  r = sp(groups(rg, L.SURF_RANGE_GROUPS_MAX + 1)); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.filter((p) => p.t === 'ranges').length, L.SURF_RANGE_GROUPS_MAX);
  assert.strictEqual(count(r, 'ranges'), L.SURF_RANGE_GROUPS_MAX); assert.deepStrictEqual(r.parts[r.parts.length - 1], { t: 'text', text: 'range: r' + L.SURF_RANGE_GROUPS_MAX + '_0 | 1 | 2' }); // 13번째 묶음은 원문 글
  const st = (n, o) => Array.from({ length: n }, (_, k) => 'strip: h' + (o || 0) + '_' + k + ' | v').join('\n');
  r = sp(st(14)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].t, 'strips'); assert.strictEqual(r.parts[0].items.length, 14); assert.strictEqual(r.truncated, false);
  r = sp(st(L.SURF_STRIP_MAX + 1)); assert.strictEqual(r.parts[0].items.length, L.SURF_STRIP_MAX); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'strip: h0_' + L.SURF_STRIP_MAX + ' | v' }]);
  r = sp(st(1, 0) + '\nnote: a\n' + st(1, 1) + '\nnote: b\n' + st(1, 2)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['strips', 'note', 'strips', 'note', 'strips']); assert.strictEqual(r.truncated, false);
  r = sp(groups(st, L.SURF_STRIP_GROUPS_MAX + 1)); assert.strictEqual(r.truncated, false); assert.strictEqual(r.parts.filter((p) => p.t === 'strips').length, L.SURF_STRIP_GROUPS_MAX);
  assert.deepStrictEqual(r.parts[r.parts.length - 1], { t: 'text', text: 'strip: h' + L.SURF_STRIP_GROUPS_MAX + '_0 | v' });
  r = sp(rg(1) + '\n' + st(1)); assert.deepStrictEqual(r.parts.map((p) => p.t), ['ranges', 'strips']);
});
t('surfaceParse strip: 정상, 선택 칸, 칸 부족은 글, 아이콘, 길이 제한', () => {
  let r = sp('strip: 월 | 21도 | 맑음 | sun'); assert.deepStrictEqual(r.parts, [{ t: 'strips', items: [{ head: '월', value: '21도', sub: '맑음', icon: 'sun' }] }]); assert.strictEqual(r.ok, true);
  r = sp('strip: 화 | 22도'); assert.deepStrictEqual(r.parts[0].items[0], { head: '화', value: '22도', sub: '', icon: '' });
  r = sp('strip: 수 | 1 | | star'); assert.deepStrictEqual(r.parts[0].items[0], { head: '수', value: '1', sub: '', icon: 'star' });
  r = sp('strip: 목 | 1 | x | http://evil'); assert.strictEqual(r.parts[0].items[0].icon, '');
  for (const s of ['strip: 머리만', 'strip: | 값', 'strip: 머리 |', 'strip:']) assert.deepStrictEqual(sp(s).parts.map((q) => q.t), ['text'], s);
  r = sp('strip: ' + 'ㄱ'.repeat(31) + ' | ' + 'ㄴ'.repeat(61) + ' | ' + 'ㄷ'.repeat(121)); const it = r.parts[0].items[0]; assert.strictEqual(it.head.length + ',' + it.value.length + ',' + it.sub.length, '30,60,120'); assert.strictEqual(r.truncated, false); assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'strip: ' + 'ㄱ'.repeat(31) + ' | ' + 'ㄴ'.repeat(61) + ' | ' + 'ㄷ'.repeat(121) }]);
  r = sp('strip: a \\| b | c'); assert.strictEqual(r.parts[0].items[0].head, 'a | b');
});
t('새 항목: 예전 블록 모양은 그대로, 20개 아이콘, 지시문 크기·키', () => {
  const r = sp(SURF_EXAMPLE); assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'bars', 'kv', 'note', 'table', 'choice']);
  assert.ok(![...L.SURF_ICONS].some((n) => n.length > 10) && L.SURF_ICONS.size === 20);
  const pr = fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'read-surface.md'), 'utf8');
  assert.ok(Buffer.byteLength(pr) <= 5000 && Buffer.byteLength(pr) <= 6144); // scripts/talk-log.sh·maru-claude.sh 는 6144바이트 이하일 때만 넣는다
  for (const w of ['line:', 'bars:', 'range:', 'strip:', 'warn']) assert.ok(pr.includes(w), w);
  assert.ok(/trend over time is line/.test(pr) && /bare number/.test(pr) && /strip small text: a short phrase \(about 12\), at most 60/.test(pr));
  assert.ok(pr.includes('Order: title, stat, warn, evidence, then choice or next') && pr.includes('folds all check lines below the evidence')); // §27: 읽는 순서
  for (const w of ['Do not invent numbers', 'An option or next line is the exact message']) assert.ok(pr.includes(w), w);
});
t('그래프·아이콘 그리기는 createElementNS 만(innerHTML 없음), 색 변수·표지 한 번', () => {
  const src = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const a = src.indexOf('const SVGNS ='); const b = src.indexOf('function readBlock('); assert.ok(a > 0 && b > a);
  const blk = src.slice(a, b); assert.ok(!blk.includes('innerHTML') && !blk.includes('insertAdjacentHTML') && blk.includes('createElementNS') && blk.includes('svgEl(\'title\''));
  assert.ok(blk.includes("'role': 'img'") || blk.includes('role: \'img\'')); assert.ok(blk.includes("'aria-label'"));
  assert.strictEqual((blk.match(/read-surf-src/g) || []).length, 1); // 표지는 한 번
  assert.ok(!/read-surf-src-top/.test(src) && !/read-surf-src-top/.test(css));
  for (const v of ['--surf-pos', '--surf-neg', '--surf-warn', '--surf-box']) assert.ok(css.includes(v + ':'), v);
  assert.ok(/\.read-surf\{[^}]*container-type:inline-size/.test(css) && !/\.read-surf\{[^}]*border:/.test(css)); // 바깥 테두리 없음
  assert.ok(!/\.read-sb\{[^}]*dashed/.test(css) && !/\.read-sb[^{]*\{[^}]*--or/.test(css)); // 단추는 실선, 주황 없음
  assert.ok(/\.read-paste-pre\{[^}]*scrollbar-color:var\(--line2\) transparent/.test(css)); // 붙여넣기 미리보기 스크롤 막대
});
t('지시문의 키 줄과 SURF_KEYS 가 같다', () => {
  const pr = fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'read-surface.md'), 'utf8');
  const keys = new Set(); for (const ln of pr.split('\n')) { const m = /^([a-z]+): /.exec(ln); if (m) keys.add(m[1]); }
  assert.deepStrictEqual([...keys].sort(), [...L.SURF_KEYS].sort());
});
// ---- §27 새 답변 형식 ----
t('surfaceParse check: 정상, 묶음, 모르는 첫 칸은 글, 항목 없음은 글, 40줄 상한', () => {
  let r = sp('check: ok | 시험 실행 | 448개 통과\ncheck: no | 장비 실행\ncheck: SKIP | 문서');
  assert.deepStrictEqual(r.parts, [{ t: 'checks', items: [{ state: 'ok', item: '시험 실행', basis: '448개 통과' }, { state: 'no', item: '장비 실행', basis: '' }, { state: 'skip', item: '문서', basis: '' }] }]); assert.strictEqual(r.ok, true);
  r = sp('check: maybe | 항목\ncheck: ok |\ncheck: 확인함 | 항목'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['text', 'text', 'text']); assert.strictEqual(r.parts[0].text, 'check: maybe | 항목');
  r = sp('check: ok | a\nnote: 사이\ncheck: no | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['checks', 'note', 'checks']);
  const N = L.SURF_CHECKS_MAX; assert.strictEqual(N, 40);
  const chk = (n) => Array.from({ length: n }, (_, k) => 'check: ok | 항목' + k).join('\n');
  r = sp(chk(10)); assert.strictEqual(r.parts.length, 1); assert.strictEqual(r.parts[0].items.length, 10); assert.strictEqual(r.truncated, false);
  r = sp(chk(N + 2)); assert.strictEqual(r.parts[0].items.length, N); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'check: ok | 항목' + N }, { t: 'text', text: 'check: ok | 항목' + (N + 1) }]); // 한도를 넘은 줄은 원문이 글 부품으로 남는다
  r = sp('check: ok | ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121)); assert.strictEqual(r.parts[0].items[0].item.length, 60); assert.strictEqual(r.parts[0].items[0].basis.length, 120);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'check: ok | ' + 'ㄱ'.repeat(61) + ' | ' + 'ㄴ'.repeat(121) }]); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual([' OK ', 'no', 'skip', 'yes', '', 'ok1', null].map(L.surfCheckState), ['ok', 'no', 'skip', '', '', '', '']);
  assert.deepStrictEqual(L.surfCheckCounts([{ state: 'ok' }, { state: 'no' }, { state: 'no' }, { state: 'skip' }, { state: 'x' }, null]), { ok: 1, no: 2, skip: 1 });
  assert.deepStrictEqual(L.surfCheckCounts(null), { ok: 0, no: 0, skip: 0 });
});
t('surfaceParse warn 조건 칸: 둘째 칸, 한 칸은 예전 모양, 120자, 첫 칸이 비면 글, 굵게 판정 60자', () => {
  let r = sp('warn: 결과 문장 | 이럴 때'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과 문장', cond: '이럴 때' }]);
  r = sp('warn: 결과만'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과만' }]);
  r = sp('warn: 결과 | '); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '결과' }]);
  r = sp('warn: | 조건만'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '조건만' }]); // 첫 칸이 비면 둘째 칸이 결과
  r = sp('warn: | 글 | 언제'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: '글', cond: '언제' }]);
  for (const s of ['warn: |', 'warn: | |', 'warn: |  | 글']) { r = sp(s); assert.ok(r.parts.length > 0 && r.parts.every((p) => p.t === 'text'), s); assert.strictEqual(r.parts.length, 1, s); } // 둘째 칸도 비면 글 한 줄(한 번만 나온다)
  r = sp('warn: |  | 긴글'); assert.strictEqual(r.parts.map((p) => p.text).join('\n').split('긴글').length - 1, 1);
  r = sp('warn: a \\| b | c \\| d'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'warn', text: 'a | b', cond: 'c | d' }]); // 칸 안 \| 는 글자 |
  for (const n of [5000, 3000]) { // 빈 칸뿐인 긴 줄: 부품이 되지 않고 글로 남는다(2000자씩 나뉜다)
    r = sp('warn: ' + '|'.repeat(n)); assert.ok(r.parts.length > 1 && r.parts.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX), String(n));
    assert.ok(r.parts.map((p) => p.text).join('').includes('warn: ' + '|'.repeat(n)), String(n)); assert.strictEqual(r.truncated, false);
  }
  r = sp('warn: 결과' + ' |'.repeat(2500)); assert.strictEqual(r.parts[0].text, '결과'); assert.ok(!r.parts[0].cond || r.parts[0].cond.length <= 120);
  assert.strictEqual(r.parts.slice(1).map((p) => p.text).join(''), 'warn: 결과' + ' |'.repeat(2500)); // 잘린 조건 칸의 원문이 뒤에 남는다
  r = sp('warn: a | ' + 'ㄱ'.repeat(121)); assert.strictEqual(r.parts[0].cond.length, 120); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: 'warn: a | ' + 'ㄱ'.repeat(121) }]);
  r = sp('note: 앞 | 뒤'); assert.deepStrictEqual(r.parts, [{ t: 'note', kind: 'note', text: '앞 | 뒤' }]); // note 는 칸을 나누지 않는다
  r = sp('warn: 하나 | 가\nwarn: 둘 | 나\nnote: 셋'); assert.deepStrictEqual(r.parts.map((p) => p.kind), ['warn', 'warn', 'note']);
  assert.strictEqual(L.surfWarnBold('가'.repeat(60)), true); assert.strictEqual(L.surfWarnBold('가'.repeat(61)), false); assert.strictEqual(L.surfWarnBold(5), false);
});
t('surfaceParse section closed: 셋째 칸, 몸통 끝 규칙(warn·check·choice·다음 section), 빈 몸통은 평범한 제목', () => {
  let r = sp('section: 근거 | 설명 | closed\ncard: a | b\nkv: x | y\nnote: 메모\nsection: 다음');
  assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '설명', closed: true, len: 3, n: 3 });
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['section', 'cards', 'kv', 'note', 'section']); assert.strictEqual(r.parts[4].closed, undefined);
  for (const end of ['warn: 위험', 'check: ok | 항목', 'choice: 질문\n- 하나\n- 둘']) {
    r = sp('section: 근거 | | CLOSED\ncard: a | b\n' + end + '\ncard: c | d'); assert.strictEqual(r.parts[0].closed, true, end); assert.strictEqual(r.parts[0].len, 1, end); assert.strictEqual(L.surfFoldLen(r.parts, 0), 1, end);
  }
  r = sp('section: 근거 | | closed\nwarn: 위험\ncard: a'); assert.strictEqual(r.parts[0].closed, undefined); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '' }); // 몸통이 비면 접지 않는다
  r = sp('section: 근거 | | open\ncard: a'); assert.strictEqual(r.parts[0].closed, undefined);
  r = sp('section: 근거 | 설명\ncard: a'); assert.deepStrictEqual(r.parts[0], { t: 'section', title: '근거', desc: '설명' });
  r = sp('section: 표 | | closed\ntable: 제목\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\nline: 추이 | 개\n- a | 1\n- b | 2\n- c | 3'); assert.strictEqual(r.parts[0].len, 2); assert.strictEqual(r.parts[0].n, 5);
  assert.strictEqual(L.surfFoldEnd({ t: 'note', kind: 'note' }), false); assert.strictEqual(L.surfFoldEnd({ t: 'note', kind: 'warn' }), true); assert.strictEqual(L.surfFoldEnd(null), false); assert.strictEqual(L.surfFoldLen([], 0), 0);
});
t('surfTagKind·surfCardsList·surfChoiceRow: 상태 낱말, 카드 목록 전환, choice 가로 판정', () => {
  for (const s of ['안전', '통과', '완료', '정상', '해결', 'ok', 'pass', 'safe', 'done', ' OK ', 'Pass']) assert.strictEqual(L.surfTagKind(s), 'pos', s);
  for (const s of ['주의', '미확인', '확인 필요', '보류', 'warn', 'caution', 'pending', 'WARN']) assert.strictEqual(L.surfTagKind(s), 'warn', s);
  for (const s of ['실패', '위험', '오류', '차단', 'fail', 'error', 'risk', 'blocked', ' Blocked']) assert.strictEqual(L.surfTagKind(s), 'neg', s);
  for (const s of ['설정', '안전함', '확인필요', 'ok!', '', '통과 못 함', null, 5]) assert.strictEqual(L.surfTagKind(s), '', String(s));
  const c = (d) => ({ title: 't', desc: d, tag: '' });
  assert.strictEqual(L.surfCardsList([c('가'.repeat(20)), c('')]), false); assert.strictEqual(L.surfCardsList([c('가'.repeat(20)), c('가'.repeat(21))]), true);
  assert.strictEqual(L.surfCardsList([c(''), c(''), c(''), c('')]), false); assert.strictEqual(L.surfCardsList([c(''), c(''), c(''), c(''), c('')]), true);
  assert.strictEqual(L.surfCardsList([]), false); assert.strictEqual(L.surfCardsList(null), false);
  assert.strictEqual(L.surfChoiceRow(['가'.repeat(20), '나', '다']), true); assert.strictEqual(L.surfChoiceRow(['가'.repeat(21), '나']), false);
  assert.strictEqual(L.surfChoiceRow(['a', 'b', 'c', 'd']), false); assert.strictEqual(L.surfChoiceRow([]), false); assert.strictEqual(L.surfChoiceRow(null), false);
});
t('§27 렌더러·문구·개발 화면 연결(원문 검사): textContent 만, check 머리줄 문구 둘 언어, readsurfste 모드', () => {
  const src = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const mainSrc2 = srcText('main.js');
  const a = src.indexOf('const SURF_STATE_D ='); const b = src.indexOf('function readBlock('); assert.ok(a > 0 && b > a);
  const blk = src.slice(a, b); assert.ok(!blk.includes('innerHTML') && !blk.includes('insertAdjacentHTML'));
  assert.ok(blk.includes("el('button', 'read-surf-fold-h')") && blk.includes('aria-expanded') && blk.includes('Lib.surfFoldLen'));
  assert.strictEqual((blk.match(/read-surf-src/g) || []).length, 1);
  for (const k of ['read.surf.chk.head', 'read.surf.chk.no', 'read.surf.chk.skip', 'read.surf.chk.all', 'read.surf.count', 'read.surf.count1', 'read.surf.warn']) { assert.ok(I.STR.ko[k] && I.STR.en[k], k); }
  for (const m of ['readsurfste', 'readsurfsteopen']) { assert.ok(mainSrc2.includes("TEST_UI === '" + m + "'") && mainSrc2.includes("'" + m + "'") && src.includes("m === '" + m + "'"), m); }
  assert.ok(!/\.read-surf[^{]*\{[^}]*font-size:(11|13|16|22)px/.test(css.slice(css.indexOf('.read-surf{')))); // §27: 글자 크기 다섯 단계(12·14·15·18·20)
});
t('답변 화면 위계: warn 은 바탕 없이 왼쪽 선, stat 증감은 상태색 없음, st-no 와 st-warn 규칙 분리', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  const rule = (sel) => { const m = css.match(new RegExp('(?:^|\\n)' + sel.replace(/[.\[\]]/g, '\\$&') + '\\{([^}]*)\\}')); assert.ok(m, sel); return m[1]; };
  const w = rule('.read-surf-warn'); assert.ok(/background:transparent/.test(w) && !/color-mix/.test(w) && /border-left:2px solid var\(--surf-warn\)/.test(w));
  for (const s of ['.read-surf-stat-n.up', '.read-surf-stat-n.down']) assert.ok(!/surf-pos|surf-neg|--pos|--neg|--warn/.test(rule(s)), s);
  assert.ok(/--ink/.test(rule('.read-surf-stat.st-warn .read-surf-stat-v')) && /surf-warn/.test(rule('.read-surf-stat.st-warn .read-surf-stat-n')));
  assert.ok(!/\.read-surf-ic\.st-no,\.read-surf-ic\.st-warn/.test(css));
  assert.ok(/--soft/.test(rule('.read-surf-ic.st-no')) && /surf-warn/.test(rule('.read-surf-ic.st-warn')));
  const src = srcText('renderer/renderer.js'); assert.ok(src.includes("if (wn) { const wi = surfIcon('warn')"));
  const pr = fs.readFileSync(path.join(APP_DIR, '..', 'prompts', 'read-surface.md'), 'utf8'); assert.ok(pr.includes('At most 4 stat, 9 card, 4 note, 2 warn, 6 section.') && Buffer.byteLength(pr) <= 5000);
});
t('surfaceParse 쓰지 않는 뒤 칸의 글: 부품 뒤에 그 줄의 원문 text 부품이 붙는다', () => {
  const tail = (s) => sp(s).parts.slice(1);
  for (const [s, kind] of [['card: a | b | c | EXTRA', 'cards'], ['kv: k | v | EXTRA', 'kv'], ['check: ok | 항목 | 근거 | EXTRA', 'checks'], ['bar: l | 3/5 | EXTRA', 'bars'], ['stat: l | 1 | n | 글', 'stats'], ['range: l | 1 | 5 | 아이콘아님', 'ranges'], ['strip: l | 1 | 5 | 아이콘아님', 'strips']]) {
    const r = sp(s); assert.strictEqual(r.parts[0].t, kind, s); assert.strictEqual(r.parts[0].items.length, 1, s);
    assert.deepStrictEqual(r.parts.slice(1), [{ t: 'text', text: s }], s); assert.strictEqual(r.truncated, false, s);
  }
  assert.deepStrictEqual(sp('card: a | b | c | EXTRA').parts[0].items[0], { title: 'a', desc: 'b', tag: 'c' });
  assert.deepStrictEqual(sp('stat: l | 1 | n | 글').parts[0].items[0], { label: 'l', value: '1', note: 'n' });
  // 뒤 칸이 없거나 비었거나 부품이 쓰는 값이면 예전과 같다
  for (const s of ['card: a | b | c', 'card: a | b | c | ', 'kv: k | v', 'kv: k | v | ', 'check: ok | 항목 | 근거', 'bar: l | 3/5', 'stat: l | 1 | n', 'stat: l | 1 | n | up', 'stat: l | 1 | n | warn', 'range: l | 1 | 5', 'strip: l | 1 | 5']) assert.deepStrictEqual(tail(s), [], s);
  // range·strip 의 넷째 칸: 영문 한 낱말은 모르는 아이콘 이름으로 보고 붙이지 않는다
  for (const s of ['range: l | 1 | 5 | nosuchicon', 'strip: l | 1 | 5 | nosuchicon']) { const r = sp(s); assert.deepStrictEqual(r.parts.slice(1), [], s); assert.strictEqual(r.parts[0].items[0].icon, '', s); }
  // section: 셋째 칸이 closed 가 아니면 원문이 붙고 접히지 않는다
  let r = sp('section: s | d | 글\nkv: a | b');
  assert.deepStrictEqual(r.parts, [{ t: 'section', title: 's', desc: 'd' }, { t: 'text', text: 'section: s | d | 글' }, { t: 'kv', items: [{ k: 'a', v: 'b' }] }]);
  r = sp('section: s | d | closed\nkv: a | b'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['section', 'kv']); assert.strictEqual(r.parts[0].closed, true);
  // 묶음 가운데 줄이면 원문이 그 자리에 붙고 다음 줄은 새 묶음이 된다
  r = sp('card: a | b | c | X\ncard: d | e'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['cards', 'text', 'cards']); assert.strictEqual(r.parts[1].text, 'card: a | b | c | X');
});
t('surfaceParse 쓰지 않는 뒤 칸의 글: line·bars 와 표는 그래프·표 뒤에 원문 줄이 붙는다', () => {
  const texts = (r) => r.parts.filter((p) => p.t === 'text').map((p) => p.text);
  for (const kind of ['line', 'bars']) {
    let r = sp(kind + ': 제목 | 단위 | 글\n- a | 1\n- b | 2'); // 머리줄 셋째 칸
    assert.strictEqual(r.parts[0].t, 'chart', kind); assert.strictEqual(r.parts[0].kind, kind); assert.strictEqual(r.parts[0].points.length, 2);
    assert.ok(texts(r).includes(kind + ': 제목 | 단위 | 글'), kind); assert.strictEqual(r.truncated, false);
    r = sp(kind + ': 제목 | 단위\n- a | 1\n- b | 2 | 덤\n- c | 3'); // 점 줄 셋째 칸
    assert.strictEqual(r.parts[0].t, 'chart', kind); assert.deepStrictEqual(r.parts[0].points.map((p) => p.value), [1, 2, 3]);
    assert.ok(texts(r).includes('- b | 2 | 덤'), kind); assert.strictEqual(r.parts.filter((p) => p.t === 'chart').length, 1);
    r = sp(kind + ': 제목 | 단위\n- a | 1\n- b | 2'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['chart'], kind);
  }
  let r = sp('table: 제목\n| a | b |\n|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 |'); // 머리줄보다 칸이 많은 줄
  assert.strictEqual(r.parts[0].t, 'table'); assert.strictEqual(r.parts[0].head.length, 2); assert.strictEqual(r.parts[0].rows.length, 2); assert.strictEqual(r.parts[0].rows[0].length, 2);
  assert.ok(texts(r).includes('| 1 | 2 | 3 |')); assert.strictEqual(r.parts.filter((p) => p.t === 'table').length, 1); assert.strictEqual(r.truncated, false);
  r = sp('table: 제목\n| a | b |\n|---|---|\n| 1 | 2 |\n| 4 | 5 |'); assert.deepStrictEqual(r.parts.map((p) => p.t), ['table']);
});
t('surfaceParse 정리하면 비는 선택지(16000자 초과)가 있으면 choice 부품을 만들지 않고 질문과 모든 선택지를 글로 남긴다', () => {
  const big = '나'.repeat(17000);
  for (const body of ['choice: 질문\n- 가\n- ' + big, 'choice: 질문\n- ' + big + '\n- 가\n- 다', 'choice: 질문\n- 가\n- ' + big + '\n- 다']) {
    const r = sp('kv: a | b\n' + body); const rest = r.parts.slice(1);
    assert.strictEqual(r.parts[0].t, 'kv'); assert.ok(rest.length > 0 && rest.every((p) => p.t === 'text')); assert.ok(r.parts.every((p) => p.t !== 'choice'));
    assert.ok(rest.every((p) => p.text.length <= L.SURF_TEXT_MAX)); assert.strictEqual(r.truncated, false);
    const all = rest.map((p) => p.text).join('\n');
    assert.strictEqual(all.split('나').length - 1, 17000); assert.ok(all.includes('질문')); assert.ok(all.includes('가')); assert.strictEqual(all.includes('다'), body.endsWith('- 다'));
  }
  assert.strictEqual(sp('choice: 질문\n- 가\n- 나').parts[0].t, 'choice');
});
t('surfaceParse next 16000자 초과: 단추가 되지 않고 text 부품으로 남는다', () => {
  const big = '가'.repeat(16001);
  const r = sp('next: ' + big + '\nnext: 정상');
  assert.deepStrictEqual(r.next, ['정상']); assert.strictEqual(r.truncated, false);
  assert.ok(r.parts.length > 0 && r.parts.every((p) => p.t === 'text' && p.text.length <= L.SURF_TEXT_MAX));
  assert.strictEqual(r.parts.map((p) => p.text).join(''), big);
  const only = sp('next: ' + big); assert.deepStrictEqual(only.next, []); assert.strictEqual(only.parts.map((p) => p.text).join(''), big);
});
t('surfaceParse 둘째 title 은 원문 글 부품으로 남는다(truncated 아님)', () => {
  const r = sp('title: 하나\ntitle: 둘\nkv: a | b'); assert.strictEqual(r.title, '하나'); assert.strictEqual(r.truncated, false);
  assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'title: 둘' }, { t: 'kv', items: [{ k: 'a', v: 'b' }] }]);
  assert.strictEqual(sp('title: 하나\nkv: a | b').truncated, false);
  assert.deepStrictEqual(sp('next:  \nnext: 하나').next, ['하나']); assert.strictEqual(sp('next:\nnext: 하나').truncated, false); // 빈 next 는 조용히 버린다
});
t('surfaceParse 관용: 키 줄 앞 공백 4칸 이하, 콜론 앞 공백, choice 뒤 빈 줄 하나, * 선택지', () => {
  let r = sp('    stat: a | b\n  kv :  c | d\ntitle : 제목\n   next : 다음');
  assert.deepStrictEqual(r.parts.map((p) => p.t), ['stats', 'kv']); assert.strictEqual(r.title, '제목'); assert.deepStrictEqual(r.next, ['다음']);
  r = sp('     stat: a | b'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat: a | b' }]); // 5칸은 키 줄이 아니다
  r = sp('choice: 질문\n\n- 가\n- 나'); assert.deepStrictEqual(r.parts, [{ t: 'choice', q: '질문', options: ['가', '나'] }]);
  r = sp('choice: 질문\n\n\n- 가\n- 나'); assert.ok(r.parts.every((p) => p.t === 'text') || r.parts[0].t !== 'choice'); // 빈 줄 둘은 받지 않는다
  r = sp('choice: 질문\n* 가\n* 나\n- 다'); assert.deepStrictEqual(r.parts[0].options, ['가', '나', '다']);
  r = sp('choice: 질문\n1. 가\n2. 나'); assert.ok(r.parts.every((p) => p.t === 'text')); // 번호 목록은 받지 않는다
  r = sp('stat： a | b'); assert.deepStrictEqual(r.parts, [{ t: 'text', text: 'stat： a | b' }]); // 전각 콜론은 받지 않는다
});
t('BAD_CHARS: U+17B4 U+17B5 U+180B~U+180D U+180F 도 나쁜 글자', () => {
  for (const cp of [0x17B4, 0x17B5, 0x180B, 0x180C, 0x180D, 0x180E, 0x180F]) {
    const c = String.fromCodePoint(cp);
    assert.ok(L.hasBadChars('a' + c + 'b'), cp.toString(16));
    assert.strictEqual(sp('choice: q\n- 가' + c + '나\n- 다').parts[0].options[0], '가나');
    assert.strictEqual(L.mdParse('가' + c + '나').blocks[0].inl[0].v, '가나');
  }
  assert.ok(!L.hasBadChars('정상 ក 몽골 ᠠ'));
});

const SURF_ANS = (body) =>'답변입니다\n\n```maru-surface\n' + body + '\n```\n';
t('talkParse: 답변의 maru-surface 블록은 surface 블록으로', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('title: 점검\nkv: a | b\nnext: 다음')));
  const bl = r.items[0].blocks;
  assert.deepStrictEqual(bl.map((b) => b.t), ['p', 'surface']);
  assert.deepStrictEqual(bl[1], { t: 'surface', title: '점검', sub: '', parts: [{ t: 'kv', items: [{ k: 'a', v: 'b' }] }], next: ['다음'], truncated: false });
});
t('talkParse: surface 블록 둘이면 마지막만 화면, 앞의 것은 코드', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n중간\n\n```maru-surface\nkv: b | 2\n```'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code', 'p', 'surface']);
  assert.strictEqual(r.items[0].blocks[1].lang, 'maru-surface');
  assert.strictEqual(r.items[0].blocks[3].parts[0].items[0].k, 'b');
});
t('talkParse: 마지막 블록이 부품 없음이면 둘 다 코드(앞의 것도 화면이 되지 않는다)', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n```maru-surface\n그냥 글\n```'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code', 'code']);
});
t('talkParse: 언어 이름이 정확히 maru-surface 가 아니면 코드', () => {
  for (const lang of ['maru-surface2', 'Maru-Surface', 'surface', 'maru_surface', '']) {
    const r = L.talkParse(tl('assistant', '```' + lang + '\nkv: a | b\n```'));
    assert.strictEqual(r.items[0].blocks[0].t, 'code', lang);
  }
});
t('talkParse: 질문(user) 항목 안의 블록은 건드리지 않는다', () => {
  const r = L.talkParse(tl('user', '```maru-surface\nkv: a | b\n```'));
  assert.deepStrictEqual(Object.keys(r.items[0]), ['role', 'at', 'text']);
  assert.ok(r.items[0].text.includes('maru-surface'));
});
t('talkParse: 잘린 코드 블록·잘린 기록·잃은 답변은 화면으로 바꾸지 않는다', () => {
  const body = 'kv: a | b\nnote: ' + 'x'.repeat(L.MD_PIECE_MAX); // 코드 블록 글자 한도(410000자)를 넘는다
  let r = L.talkParse(tl('assistant', SURF_ANS(body)));
  assert.strictEqual(r.items[0].blocks[1].t, 'code'); assert.strictEqual(r.items[0].blocks[1].cut, true);
  const kvs = (n) => Array.from({ length: n }, (_, k) => 'kv: a' + k + ' | b').join('\n');
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(L.SURF_LINES_MAX + 1)))); // 화면 블록 줄 한도(2000줄)를 넘으면 바꾸지 않는다: 코드 블록이 원문을 다 보인다
  assert.strictEqual(r.items[0].blocks[1].t, 'code'); assert.strictEqual(r.items[0].blocks[1].text, kvs(L.SURF_LINES_MAX + 1)); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(L.SURF_LINES_MAX + 1) + '\nchoice: 질문\n- 푸시해\n- 푸시하지 마'))); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  r = L.talkParse(tl('assistant', SURF_ANS(kvs(450)))); // 예전 코드 한도(400줄)를 넘어도 한도 안이면 화면이 되고, 모든 줄이 남는다
  const sf = r.items[0].blocks[1]; assert.strictEqual(sf.t, 'surface'); assert.strictEqual(sf.truncated, false);
  assert.strictEqual(sf.parts[0].items.length, L.SURF_KV_MAX); assert.deepStrictEqual(sf.parts.slice(1).map((p) => p.t + ':' + p.text), Array.from({ length: 450 - L.SURF_KV_MAX }, (_, k) => 'text:kv: a' + (k + L.SURF_KV_MAX) + ' | b'));
  r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b'), { cut: true })); assert.strictEqual(r.items[0].blocks[1].t, 'code');
  r = L.talkParse(tl('assistant', '', { lost: true })); assert.deepStrictEqual(r.items[0].blocks, []);
});
t('talkParse: 닫는 펜스가 없는 maru-surface 블록은 화면이 되지 않는다', () => {
  const r = L.talkParse(tl('assistant', '답\n\n```maru-surface\nkv: a | b\nchoice: 질문\n- 푸시해\n- 푸시하지 마'));
  assert.deepStrictEqual(r.items[0].blocks.map((b) => b.t), ['p', 'code']); assert.strictEqual(r.items[0].blocks[1].open, true);
  // 마지막 블록이 열려 있으면 앞의 닫힌 블록도 화면이 되지 않는다(마지막 것만 후보)
  const r2 = L.talkParse(tl('assistant', SURF_ANS('kv: a | 1') + '\n```maru-surface\nkv: b | 2'));
  assert.deepStrictEqual(r2.items[0].blocks.map((b) => b.t), ['p', 'code', 'code']);
});
t('talkParse: 답변이 512K 를 넘어 잘리면 어떤 maru-surface 블록도 화면이 되지 않는다', () => {
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n' + 'x'.repeat(L.MD_INPUT_MAX)));
  assert.strictEqual(r.items[0].truncated, true); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
  assert.ok(r.items[0].blocks.some((b) => b.t === 'code' && b.lang === 'maru-surface'));
  const ok = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n끝'));
  assert.ok(ok.items[0].blocks.some((b) => b.t === 'surface'));
  const fit = L.talkParse(tl('assistant', SURF_ANS('kv: a | b\nchoice: 질문\n- 가\n- 나') + '\n' + 'x'.repeat(300 * 1024))); // 앞선 한도(256K)를 넘어도 잘리지 않은 답변은 화면이 된다
  assert.strictEqual(fit.items[0].truncated, false); assert.ok(fit.items[0].blocks.some((b) => b.t === 'surface'));
});
t('talkParse: 블록 수 초과로 잘린 답변도 화면이 되지 않는다', () => {
  const many = Array.from({ length: L.MD_BLOCK_MAX + 10 }, (_, k) => (k % 2 ? '>' : 'a')).join('\n'); // 문단과 빈 인용을 번갈아 둔다. 블록 한도(210000개)를 넘고 입력 한도(512KB)는 넘지 않는다
  assert.ok(many.length < L.MD_INPUT_MAX - 1000);
  const r = L.talkParse(tl('assistant', SURF_ANS('kv: a | b') + '\n' + many));
  assert.strictEqual(r.items[0].truncated, true); assert.ok(r.items[0].blocks.every((b) => b.t !== 'surface'));
});
t('talkParse: surface 블록은 블록 1개로 센다', () => {
  const text = SURF_ANS(Array.from({ length: 20 }, (_, k) => 'kv: a' + k + ' | b').join('\n'));
  const lines = [tl('assistant', text), tl('assistant', text)].join('\n');
  assert.strictEqual(L.talkParse(lines, { blocksMax: 4 }).items.length, 2); // 답변마다 문단 1 + 화면 1 = 2
  assert.strictEqual(L.talkParse(lines, { blocksMax: 3 }).items.length, 1);
});

// ---- 읽기 화면 배치·표·저장 ----
t('readTailStep: 맨 아래면 keep, 올렸으면 release, 조금 올렸으면 hold, 높이만 늘었으면 pin', () => {
  const p = { top: 1000, h: 1500, ch: 500 };
  assert.strictEqual(L.readTailStep(p, { top: 1000, h: 1500, ch: 500 }), 'keep');
  assert.strictEqual(L.readTailStep(p, { top: 900, h: 1500, ch: 500 }), 'release');
  assert.strictEqual(L.readTailStep(p, { top: 900, h: 1900, ch: 500 }), 'release');
  assert.strictEqual(L.readTailStep(p, { top: 840, h: 1500, ch: 660 }), 'keep'); // 보이는 높이가 커져 scrollTop 이 줄었다(입력창이 줄었다): 여전히 맨 아래다
  assert.strictEqual(L.readTailStep(p, { top: 946, h: 1446, ch: 500 }), 'keep'); // 높이가 줄어 밀려 올라갔다
  assert.strictEqual(L.readTailStep(p, { top: 999.5, h: 1500, ch: 500 }), 'keep');
  const q = { top: 999.5, h: 1500, ch: 500 }; // 0.5px 올라간 자리를 기억했다(아직 맨 아래로 친다)
  assert.strictEqual(L.readTailStep(q, { top: 998.8, h: 1500, ch: 500 }), 'hold');
  assert.strictEqual(L.readTailStep(q, { top: 998.4, h: 1500, ch: 500 }), 'release'); // hold 동안 기억한 자리를 바꾸지 않으므로 천천히 올려도 쌓여서 풀린다
  let at = p; let out = ''; // 0.5px 씩 올리기: 몇 번 안에 풀리고, 그 전에 pin 이 나오지 않는다
  for (let i = 1; i <= 6 && out !== 'release'; i++) { const now = { top: 1000 - i * 0.5, h: 1500, ch: 500 }; out = L.readTailStep(at, now); assert.notStrictEqual(out, 'pin'); if (out === 'keep') at = now; }
  assert.strictEqual(out, 'release');
  assert.strictEqual(L.readTailStep(p, { top: 1000, h: 1883, ch: 500 }), 'pin'); // mermaid 프레임이 늦게 자랐다
  assert.strictEqual(L.readTailStep(p, { top: 1100, h: 1883, ch: 500 }), 'pin');
  assert.strictEqual(L.readTailStep(p, { top: 990, h: 1400, ch: 300 }), 'pin'); // 높이가 줄었는데 맨 아래가 아니다: 사용자가 올린 것으로 보지 않는다
  assert.strictEqual(L.readTailStep(null, { top: 0, h: 900, ch: 500 }), 'pin');
  for (const v of [null, undefined, {}, { top: NaN, h: 1, ch: 1 }, { top: 1, h: 1 }]) assert.strictEqual(L.readTailStep(p, v), 'keep');
});
t('readLastQKey: 마지막 사용자 질문의 시각 글, 없거나 시각이 틀리면 빈 글', () => {
  assert.strictEqual(L.readLastQKey([{ role: 'user', at: 10 }, { role: 'assistant', at: 11 }, { role: 'user', at: 12 }, { role: 'assistant', at: 13 }]), '12');
  assert.strictEqual(L.readLastQKey([{ role: 'user', at: 10 }, { role: 'user', at: NaN }]), ''); // 마지막 질문의 시각을 모르면 앞 질문으로 넘어가지 않는다
  for (const v of [null, undefined, 'x', [], [{ role: 'assistant', at: 1 }], [null, 3]]) assert.strictEqual(L.readLastQKey(v), '');
});
t('작업 공간을 옮겨도 읽기 화면이 비었다 나타나지 않는다(R53): 떠날 때 맡기고, 돌아오면 같은 틱에 그린다', () => {
  const src = srcText('renderer/renderer.js');
  const lay = src.slice(src.indexOf('function applyReadLayout()'), src.indexOf('function readRestoreScroll()'));
  assert.ok(lay.indexOf('readSnapSave(readCurId)') >= 0 && lay.indexOf('readSnapSave(readCurId)') < lay.indexOf('readReset()'), '비우기 전에 맡긴다');
  assert.ok(lay.indexOf('snapBack = readSnapLoad(id)') > lay.indexOf('readReset()'), '비운 뒤 되살린다');
  assert.ok(/if \(snapBack\) \{ readRender\(\);/.test(lay), '같은 틱에 다시 그린다(빈 칼럼이 그려지지 않는다)');
  assert.ok(/act: \{ key: readActKey, items: readActItems, more: readActMore, sum: readActSumKey \}/.test(src) && /readActKey = s\.act\.key; readActItems = s\.act\.items;/.test(src), '활동 기록(요약 칸)도 되살린다');
  const reset = src.slice(src.indexOf('function readReset()'), src.indexOf('const readNearBottom'));
  assert.ok(/readFetching = false;/.test(reset), '떠난 작업 공간의 받기가 새 작업 공간의 첫 받기를 막지 않는다');
  assert.ok(/finally \{ if \(my === readSeq\) readFetching = false; \}/.test(src));
  assert.ok(/const ids = new Set\(r\.list\.map\(\(w\) => w\.id\)\);\n\s+readSnapPrune\(ids\);/.test(src), '닫힌 작업 공간의 기록은 버린다');
});
t('끝 따라가기: 작업 공간에 들어오면 켜고, 목록 높이가 바뀌면 다시 맞추고, 판정은 lib 에 둔다', () => {
  const src = srcText('renderer/renderer.js');
  const reset = src.slice(src.indexOf('function readReset()'), src.indexOf('const readNearBottom'));
  assert.ok(/readTail = true; readTailAt = null;/.test(reset));
  assert.ok(/new ResizeObserver\(\(\) => \{ if \(readTail\) readTailPin\(\); \}\)\.observe\(readList\)/.test(src));
  assert.ok(/const step = Lib\.readTailStep\(readTailAt, now\);/.test(src) && /if \(step === 'release'\) \{ readTail = false; readTailAt = null; readSentUntil = 0; \} else if \(step === 'pin'\) readTailPin\(\); else if \(step === 'keep'\) readTailAt = now;/.test(src));
  const rs = src.slice(src.indexOf('function readRestoreScroll()'), src.indexOf('// ---- 읽기 화면 그리기'));
  assert.ok(/if \(readTail\) \{ readTailPin\(\); return; \}/.test(rs) && rs.indexOf('if (readTail) { readTailPin(); return; }') < rs.indexOf('s.near ? readBody.scrollHeight : s.top'));
  assert.ok(src.includes('readFollow(() => { setH(); view(); });') && src.includes('readFollow(() => put(v));'));
  assert.ok(/const force = readForceBottom \|\| readTail \|\|/.test(src));
  const pin = src.slice(src.indexOf('function readTailPin()'), src.indexOf("readBody.addEventListener('scroll'"));
  assert.ok(/if \(readEl\.hidden\) return;/.test(pin));
});
t('readFillPlan: 같으면 same, 비었으면 fill, 다른 글이 있으면 swap', () => {
  assert.strictEqual(L.readFillPlan('', '다음 단계'), 'fill'); assert.strictEqual(L.readFillPlan('  \n', '다음 단계'), 'fill');
  assert.strictEqual(L.readFillPlan('다음 단계', '다음 단계'), 'same');
  assert.strictEqual(L.readFillPlan('쓰던 글', '다음 단계'), 'swap'); assert.strictEqual(L.readFillPlan('다음 단계 ', '다음 단계'), 'swap');
  assert.strictEqual(L.readFillPlan(null, '다음 단계'), 'fill'); assert.strictEqual(L.readFillPlan(undefined, '다음 단계'), 'fill');
  for (const v of ['', '   ', null, undefined, 3]) assert.strictEqual(L.readFillPlan('쓰던 글', v), 'none');
});
t('readFillPrevNext: 연달아 눌러도 처음에 쓰던 글을 기억한다', () => {
  assert.strictEqual(L.readFillPrevNext('swap', '쓰던 글', false, null), '쓰던 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가', true, '쓰던 글'), '쓰던 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가를 고친 글', false, '쓰던 글'), '선택지 가를 고친 글');
  assert.strictEqual(L.readFillPrevNext('swap', '선택지 가', true, null), '선택지 가');
  for (const pl of ['fill', 'same', 'none', undefined]) assert.strictEqual(L.readFillPrevNext(pl, '쓰던 글', true, '옛 글'), null);
  assert.strictEqual(L.readFillPrevNext('swap', null, false, null), null);
});
t('블록 단추: 글이 있어도 바꿔 넣고 되돌리기를 둔다. 첨부로 막지 않고, 보내지 않는다', () => {
  const src = srcText('renderer/renderer.js');
  const fn = src.slice(src.indexOf('function readSurfFill(btn, text)'), src.indexOf('function readSurfBtn'));
  assert.ok(fn.length > 100 && !fn.includes('fillatt') && !fn.includes('fillno') && !fn.includes('readAtts'));
  assert.ok(/const plan = Lib\.readFillPlan\(readTa\.value, c\.text\);/.test(fn) && /const keep = Lib\.readFillPrevNext\(plan, prev, chained, readFillPrev\);/.test(fn) && /readFillPrev = keep;/.test(fn) && /const chained = readNoteKey === 'fillswap' && readFillPrev !== null && prev === readLastFill;/.test(fn) && /readNoteKey = plan === 'swap' \? 'fillswap' : 'fillok'/.test(fn));
  const undo = src.slice(src.indexOf('function readFillUndo()'), src.indexOf('function readSurfFill(btn, text)'));
  for (const part of [fn, undo]) assert.ok(!/readSend\w*\(|window\.maru\.(readSend|ptyWrite|write)/.test(part));
  const repl = src.slice(src.indexOf('function readTaReplace(text)'), src.indexOf('function readFillUndo()'));
  assert.ok(!/readSend\w*\(/.test(repl) && repl.indexOf("readLbFix = '';") > 0 && repl.indexOf("readLbFix = '';") < repl.indexOf('document.execCommand('));
  assert.ok(/readFillAt = Date\.now\(\); readFillHeld = readEnterDown;/.test(undo));
  assert.ok(/readNoteKey !== 'fillswap' \|\| readFillPrev === null/.test(undo));
  assert.ok(src.includes("noteButton(T('read.input.fillundo'), readFillUndo)"));
  for (const lg of I.LANGS) { for (const k of ['read.input.fillswap', 'read.input.fillundo']) assert.ok(typeof I.STR[lg][k] === 'string' && I.STR[lg][k] !== ''); assert.ok(!('read.input.fillno' in I.STR[lg])); }
});
t('actLiveItems·actLiveFrom: 질문이면 질문부터, 답변이면 그 답변 뒤의 활동만', () => {
  const conv = [{ role: 'user', at: 100 }, { role: 'assistant', at: 110 }, { role: 'user', at: 200 }, { role: 'assistant', at: 205 }];
  const acts = [{ id: 'a', at: 105000 }, { id: 'b', at: 199500 }, { id: 'c', at: 203000 }, { id: 'd', at: 260000 }, { id: 'e', at: 270000 }, { id: 'x' }, null];
  assert.deepStrictEqual(L.actLiveItems(acts, conv.slice(0, 3)).map((x) => x.id), ['b', 'c', 'd', 'e']); // 마지막이 질문: 기존 actSinceQuestion 과 같다
  assert.deepStrictEqual(L.actLiveItems(acts, conv.slice(0, 3)), L.actSinceQuestion(acts, conv.slice(0, 3)));
  assert.strictEqual(L.actLiveFrom(acts, conv.slice(0, 3)), 200000);
  assert.deepStrictEqual(L.actLiveItems(acts, conv).map((x) => x.id), ['d', 'e']); // 마지막이 답변: 이미 답한 턴의 활동(b, c)은 넣지 않는다
  assert.strictEqual(L.actLiveFrom(acts, conv), 260000);
  assert.deepStrictEqual(L.actLiveItems(acts.slice(0, 3), conv), []); assert.strictEqual(L.actLiveFrom(acts.slice(0, 3), conv), null); // 답변 뒤 활동이 아직 없다: 시간을 비운다
  assert.deepStrictEqual(L.actLiveBase([{ role: 'user', at: 5 }, { role: 'user' }]), { role: 'user', lo: 5000 - 1000, from: 5000 });
  for (const v of [null, undefined, [], [{ role: 'assistant' }], [{ role: 'tool', at: 3 }]]) { assert.strictEqual(L.actLiveBase(v), null); assert.strictEqual(L.actLiveItems(acts, v), null); assert.strictEqual(L.actLiveFrom(acts, v), null); }
  assert.strictEqual(L.actLiveItems(null, conv), null);
});
t('actLiveShow: 작업 중·답 대기일 때만, 답변 직후 3초는 보이지 않는다', () => {
  const q = [{ role: 'assistant', at: 90 }, { role: 'user', at: 100 }]; const a = [{ role: 'user', at: 100 }, { role: 'assistant', at: 110 }];
  assert.strictEqual(L.actLiveShow(q, 'busy', 100500), true); assert.strictEqual(L.actLiveShow(q, 'waiting', 100500), true);
  for (const ux of ['idle', '', undefined, 'done']) assert.strictEqual(L.actLiveShow(q, ux, 100500), false);
  assert.strictEqual(L.actLiveShow(a, 'busy', 110000 + L.ACT_LIVE_GRACE_MS - 1), false);
  assert.strictEqual(L.actLiveShow(a, 'busy', 110000 + L.ACT_LIVE_GRACE_MS), true);
  assert.strictEqual(L.actLiveShow(a, 'busy', NaN), true);
  assert.strictEqual(L.actLiveShow([], 'busy', 1), false); assert.strictEqual(L.actLiveShow(null, 'busy', 1), false);
  assert.strictEqual(L.actLiveShow([{ role: 'assistant' }], 'busy', 1), true);
});
t('actSumKind: 상자가 보이면 요약을 내지 않고, 아니면 답변은 turn, 질문은 aborted', () => {
  assert.strictEqual(L.actSumKind({ role: 'assistant' }, true), 'none'); assert.strictEqual(L.actSumKind({ role: 'user' }, true), 'none');
  assert.strictEqual(L.actSumKind({ role: 'assistant' }, false), 'turn'); assert.strictEqual(L.actSumKind({ role: 'user' }, false), 'aborted');
  for (const v of [null, undefined, {}, { role: 'system' }]) assert.strictEqual(L.actSumKind(v, false), 'none');
});
t('활동 상자: 마지막 항목이 답변이어도 작업 중이면 보인다', () => {
  const src = srcText('renderer/renderer.js');
  const live = src.slice(src.indexOf('function readActLive()'), src.indexOf('const readActLastAssistant'));
  assert.ok(live.length > 50 && !live.includes("role !== 'user'") && live.includes('return Lib.actLiveShow(readItems, readUx(), Date.now());') && /!readCurOn \|\| detailOpen \|\| !readItems\.length/.test(live));
  assert.ok(src.includes('if (readActLive() === readActEl.hidden) { readActRender(); renderReadStatus(); }'));
  assert.ok(src.includes('const readActLiveItems = () => Lib.actLiveItems(readActItems, readItems) || [];'));
  assert.ok(src.includes('const from = Lib.actLiveFrom(readActItems, readItems);'));
  assert.ok(/busy && !boxOn \? T\('read\.busy'\)/.test(src));
  const sn = src.slice(src.indexOf('function readSumNode()'), src.indexOf('function readActPoll()'));
  assert.ok(sn.includes('const kind = Lib.actSumKind(readItems[readItems.length - 1], readActLive());') && sn.includes("if (kind === 'turn') {") && sn.includes("if (kind === 'aborted' && readActAborted()) {") && !sn.includes('if (readActLastAssistant())'));
  assert.ok(src.includes("readActOpen = false; readActSetExpanded(false); if (was) readSumRefresh(); return; }"));
  assert.ok(src.includes('const shown = readActEl.hidden; readActEl.hidden = false;') && src.includes('if (shown) readSumRefresh();'));
});
t('readIsNarrow: 1100px 이하만 좁다, 모르면 좁지 않다', () => {
  assert.strictEqual(L.readIsNarrow(1100), true); assert.strictEqual(L.readIsNarrow(1101), false); assert.strictEqual(L.readIsNarrow(900), true);
  for (const v of [undefined, null, NaN, '900', 0, -5]) assert.strictEqual(L.readIsNarrow(v), false);
});
t('readSideShown: 터미널이 접혀 자리를 차지하지 않을 때 오른쪽 카드 열을 보일 수 있는 폭', () => {
  assert.strictEqual(L.READ_RAIL_W, undefined); // 접힌 띠가 없어졌다
  assert.strictEqual(L.readSideShown(1440, 220, 340), true); // 1440 - 64 - 220 - 340 = 816
  const edge = 360 + 64 + 480 + 560; // 1464: 읽기 영역이 정확히 360(넓은 창)
  assert.strictEqual(L.readSideShown(edge, 480, 560), true); assert.strictEqual(L.readSideShown(edge - 1, 480, 560), false);
  const nedge = 360 + 64 + 150 + 340; // 914: 좁은 창(왼쪽 150)에서 정확히 360
  assert.strictEqual(L.readSideShown(nedge, 480, 340), true); assert.strictEqual(L.readSideShown(nedge - 1, 480, 340), false);
  assert.strictEqual(L.readSideShown(1100, 220, 340), true); // 좁은 창: 왼쪽 열은 150 으로 계산: 1100 - 64 - 150 - 340 = 546
  assert.strictEqual(L.readSideShown(900, 480, 340), false); // 900 - 64 - 150 - 340 = 346 < 360
  assert.strictEqual(L.readSideShown(900, 480, 320), true); // 900 - 64 - 150 - 320 = 366
  assert.strictEqual(L.readSideShown(1000, 220, 260), true); // 좁은 창 1000 - 64 - 150 - 260 = 526
  assert.strictEqual(L.readSideShown(1440, undefined, undefined), true); // 모르면 기본 220·340
  for (const v of [undefined, null, NaN, '900', 0, -5]) assert.strictEqual(L.readSideShown(v, 220, 340), false);
  assert.strictEqual(L.readTermMax(1440, 220), 796); // 터미널을 펴면 오른쪽 열이 숨으므로 최대 폭은 그대로다
});
t('readTermWait: 터미널이 접혀 있고 답 대기이거나 확인 안내가 있을 때만 단추에 점을 단다', () => {
  assert.strictEqual(L.readTermWait(true, true, false), true);
  assert.strictEqual(L.readTermWait(true, false, true), true);
  assert.strictEqual(L.readTermWait(true, false, false), false);
  assert.strictEqual(L.readTermWait(false, true, true), false); // 터미널이 열려 있으면 점이 없다
  for (const v of [undefined, null, 1, 'true']) assert.strictEqual(L.readTermWait(v, true, true), false);
});
t('읽기 화면 머리: 접힌 터미널 띠(#read-rail)·#read-fold 가 없고 #read-term 이 읽기 켜기 스위치와 닫기 사이에 있다', () => {
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(!html.includes('read-rail') && !html.includes('read-fold'));
  const a = html.indexOf('id="rc-toggle-read"'); const b = html.indexOf('id="read-term"'); const c = html.indexOf('id="read-close"');
  assert.ok(a > 0 && b > a && c > b);
  assert.ok(html.includes('id="term-main"') && html.includes('aria-controls="term-main"'));
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(!css.includes('read-rail') && !/\.term-wrap\.rail/.test(css));
});
t('readTermWidth: 최소 320, 읽기 영역 360 이상 남기기, 숫자 아니면 기본 420', () => {
  assert.strictEqual(L.readTermMax(1440, 220), 1440 - 64 - 220 - 360); // 796
  assert.strictEqual(L.readTermWidth(420, 1440, 220), 420);
  assert.strictEqual(L.readTermWidth(100, 1440, 220), 320); assert.strictEqual(L.readTermWidth(5000, 1440, 220), 796);
  assert.strictEqual(L.readTermWidth(undefined, 1440, 220), 420); assert.strictEqual(L.readTermWidth(NaN, 1440, 220), 420);
  assert.strictEqual(L.readTermWidth(600, 1101, 220), 457); // 1101 - 64 - 220 - 360
  assert.strictEqual(L.readTermWidth(600, 800, 220), 320); // 여유가 없으면 최소값이 이긴다
  assert.strictEqual(L.readTermMax(900, 480), 326); // 좁은 창(1100 이하)의 왼쪽 열은 150: 900 - 64 - 150 - 360
  assert.strictEqual(L.readTermMax(undefined, 220), 320);
  assert.strictEqual(L.readTermWidth(420, 1500, undefined), 420); // 왼쪽 열 폭을 모르면 기본 220
});
t('readIsNumText: 숫자 모양만', () => {
  for (const s of ['12', '-3', '+4.5', '1,234', '1,234,567.89', '38%', ' 7 ', '0.5%']) assert.strictEqual(L.readIsNumText(s), true, s);
  for (const s of ['', '12원', '1,23', '1.', '.5', 'abc', '1 2', '12,34,56', '--1', '3%%', null, 5]) assert.strictEqual(L.readIsNumText(s), false, String(s));
});
t('readTableAligns: align 이 우선, 없으면 숫자 열만 오른쪽(빈 칸은 건너뜀)', () => {
  const c = (v) => [{ s: 'text', v }];
  const tb = { t: 'table', align: ['center', null, null, null, 'left'], head: [c('a'), c('b'), c('c'), c('d'), c('e')], rows: [
    [c('x'), c('1'), c('가'), c(''), c('9')], [c('y'), c('2,000'), c('3'), c(''), c('8')], [c('z'), c(''), c('4'), c(''), c('7')],
  ] };
  assert.deepStrictEqual(L.readTableAligns(tb), ['center', 'right', null, null, 'left']); // c 열은 글자가 섞여서, d 열은 숫자 칸이 없어서 null
  assert.deepStrictEqual(L.readTableAligns({ head: [c('a')], rows: [] }), [null]);
  assert.deepStrictEqual(L.readTableAligns(null), []); assert.deepStrictEqual(L.readTableAligns({ head: 'x' }), []);
  assert.deepStrictEqual(L.readTableAligns({ head: [c('a')], rows: [[c('5%')], 'x', null] }), ['right']); // 모양이 깨진 행도 던지지 않는다
  const mb = L.mdParse('| 이름 | 값 |\n|---|---|\n| 가 | 1,000 |\n| 나 | 25% |').blocks[0];
  assert.deepStrictEqual(L.readTableAligns(mb), [null, 'right']);
});
t('readParseStore·readStoreSet: 깨진 값은 버리고 상한을 지킨다', () => {
  assert.deepStrictEqual(L.readParseStore('{{'), {}); assert.deepStrictEqual(L.readParseStore('[]'), {}); assert.deepStrictEqual(L.readParseStore(null), {});
  const r = L.readParseStore(JSON.stringify({ a: { on: true, w: 500, rail: true }, b: { on: 'yes', w: 'x' }, c: 5, d: [], '': { on: true } }));
  assert.deepStrictEqual(r, { a: { on: true, w: 500, rail: true }, b: { on: false, w: 420, rail: false } });
  assert.strictEqual(Object.getPrototypeOf(L.readParseStore('{"__proto__":{"on":true}}')), Object.prototype);
  // 새 기본값: 저장된 상태가 없으면 읽기 화면이 켜지고 터미널은 접힌 띠. 저장된 상태(끈 것 포함)는 그대로 따른다
  assert.deepStrictEqual(L.readDefault(), { on: true, w: 420, rail: true });
  assert.deepStrictEqual(L.readStoreSet({}, 'w0', { w: 500 }).w0, { on: true, w: 500, rail: true });
  assert.deepStrictEqual(L.readStoreSet({}, 'w0', { on: false }).w0, { on: false, w: 420, rail: true });
  const kept = L.readParseStore(JSON.stringify({ off: { on: false, w: 420, rail: false } }));
  assert.deepStrictEqual(L.readStoreSet(kept, 'off', { w: 400 }).off, { on: false, w: 400, rail: false }); // 끈 것은 꺼진 채
  assert.strictEqual(kept.zz, undefined);
  let s = L.readStoreSet({}, 'w1', { on: true }); assert.deepStrictEqual(s, { w1: { on: true, w: 420, rail: true } });
  s = L.readStoreSet(s, 'w1', { w: 350.4, rail: true }); assert.deepStrictEqual(s.w1, { on: true, w: 350, rail: true });
  s = L.readStoreSet(s, 'w1', { w: 'x' }); assert.strictEqual(s.w1.w, 420);
  let big = {}; for (let i = 0; i < 105; i++) big = L.readStoreSet(big, 'id' + i, { on: true });
  assert.strictEqual(Object.keys(big).length, L.READ_STORE_MAX); assert.ok(big.id104 && !big.id0);
});
t('readIsNumText: 앞자리 0 은 하나까지만 숫자, -0 과 0 은 숫자', () => {
  for (const s of ['0', '-0', '+0', '0.5', '-0.5', '0%', '10', '0,001', '01', '-01']) assert.strictEqual(L.readIsNumText(s), true, s);
  for (const s of ['00', '000', '00012', '-00012', '+007', '00.5', '0012,345']) assert.strictEqual(L.readIsNumText(s), false, s); // 코드·식별자일 수 있다
});
t('readParseStore: 100개 상한과 64자 넘는 id 거부', () => {
  const o = {}; for (let i = 0; i < 130; i++) o['w' + i] = { on: true };
  const r = L.readParseStore(JSON.stringify(o)); assert.strictEqual(Object.keys(r).length, L.READ_STORE_MAX); assert.ok(r.w0 && r.w99 && !r.w100);
  const ok64 = 'a'.repeat(64); const bad65 = 'a'.repeat(65);
  const r2 = L.readParseStore(JSON.stringify({ [ok64]: { on: true }, [bad65]: { on: true } }));
  assert.ok(r2[ok64] && !r2[bad65] && Object.keys(r2).length === 1);
  const mix = {}; mix[bad65] = { on: true }; for (let i = 0; i < 100; i++) mix['k' + i] = { on: true }; // 거부된 id 는 상한을 쓰지 않는다
  assert.strictEqual(Object.keys(L.readParseStore(JSON.stringify(mix))).length, 100);
});
t('readCleanSend: 줄바꿈·탭·제어 문자·붙여넣기 표시 정리', () => {
  const ok = (s) => { const r = L.readCleanSend(s); assert.strictEqual(r.ok, true, JSON.stringify(s)); return r.text; };
  assert.strictEqual(ok('가\n나\n\n다'), '가\n나\n\n다'); // 줄바꿈 유지
  assert.strictEqual(ok('a\r\nb\rc\nd'), 'a\nb\nc\nd'); // \r\n·\r 은 \n
  assert.strictEqual(ok('a\tb'), 'a b'); // 탭은 공백 하나
  assert.strictEqual(ok('  \n 안녕 \n  '), '안녕'); // 앞뒤 공백·빈 줄은 자른다
  const e1 = ok('x\x1b[201~/exit\ny'); assert.ok(!e1.includes('\x1b') && !e1.includes('\x1b[201~')); assert.strictEqual(e1, 'x[201~/exit\ny');
  const e2 = ok('x\x1b[200~y'); assert.ok(!e2.includes('\x1b')); assert.strictEqual(e2, 'x[200~y');
  assert.strictEqual(ok('a\x00b\x07c\x08d\x7fe\x9bf\x85g'), 'abcdefg'); // 그 밖의 제어 문자(C0·DEL·C1)
  assert.strictEqual(ok('a‮b‪c⁦d​e﻿f g h'), 'abcdef\ng\nh'); // 양방향 덮어쓰기·제로폭 공백·BOM 은 지우고, 줄 구분 문자(U+2028·U+2029)는 \n 으로 바꾼다
  const cp = (...a) => String.fromCodePoint(...a); // 보이지 않는 글자는 코드 번호로 쓴다
  const fam = cp(0x1F468, 0x200D, 0x1F469, 0x200D, 0x1F467); assert.strictEqual(ok(fam), fam); // 이모지 묶음(ZWJ) 유지
  const zn = cp(0x61, 0x200C, 0x62, 0x20, 0x2764, 0xFE0F); assert.strictEqual(ok(zn), zn); // ZWNJ·변형 선택자 FE0F 유지
  assert.strictEqual(ok(cp(0x61, 0xFE0E, 0x62, 0xAD, 0x63) + '\uD800d' + cp(0x202E, 0x65)), 'abcde'); // 그 밖의 변형 선택자·소프트 하이픈·짝 없는 서로게이트·덮어쓰기 문자는 지운다
  assert.deepStrictEqual(L.readCleanSend(cp(0x200D, 0x200C, 0xFE0F)), { ok: false, reason: 'empty' }); // 보이지 않는 글자뿐인 글
  assert.strictEqual(ok('a\x1b]0;t\x07b'), 'a]0;tb'); // ESC 가 지워져 OSC 도 힘이 없다
});
t('readCleanSend: 길이 경계·빈 글·문자열 아님', () => {
  assert.strictEqual(L.READ_SEND_MAX, Infinity); // 길이 상한 없음(사용자 결정 2026-12-10)
  assert.deepStrictEqual(L.readCleanSend('a'.repeat(16001)), { ok: true, text: 'a'.repeat(16001) });
  assert.deepStrictEqual(L.readCleanSend('a'.repeat(1000000)), { ok: true, text: 'a'.repeat(1000000) });
  assert.deepStrictEqual(L.readCleanSend(' ' + 'a'.repeat(70000) + ' \n'), { ok: true, text: 'a'.repeat(70000) }); // 정리는 그대로 한다
  for (const s of ['', '   ', '\n\n', ' \t\r\n ', '\x1b', '\x00\x07', '​‮']) assert.deepStrictEqual(L.readCleanSend(s), { ok: false, reason: 'empty' }, JSON.stringify(s));
  for (const s of [null, undefined, 5, {}, ['a'], true]) assert.deepStrictEqual(L.readCleanSend(s), { ok: false, reason: 'invalid' }, String(s));
});
t('isClaudeFront: 허용 목록(ssh·python3·vim·tmux·셸·빈 값은 거부, 기억한 이름·claude·node·버전 번호는 통과)', () => {
  for (const p of ['ssh', 'python3', 'vim', 'tmux', 'zsh', '-zsh', '/bin/bash', 'login', 'less', 'sleep', '', '   ', undefined, null, 5, {}, 'a'.repeat(2000)]) assert.strictEqual(L.isClaudeFront(p, ''), false, String(p));
  for (const p of ['claude', 'Claude', '/usr/local/bin/claude', '2.1.141', '10.0.3']) assert.strictEqual(L.isClaudeFront(p, ''), true, p);
  for (const p of ['2.1', '2.1.x', 'v2.1.141', '2.1.141-beta', 'claude-code', 'node', 'nodejs', 'node2']) assert.strictEqual(L.isClaudeFront(p, ''), false, p); // 허용 목록은 이름 전체가 같을 때만. node 는 기억한 이름일 때만 통과한다
  assert.strictEqual(L.isClaudeFront('node', 'node'), true);
  assert.strictEqual(L.isClaudeFront('myclaude', 'myclaude'), true); // 기억한 이름과 같다
  assert.strictEqual(L.isClaudeFront('ssh', 'claude'), false);
  assert.strictEqual(L.isClaudeFront('node', '2.1.141'), false); // 기억한 이름이 있으면 그것과 같아야 한다(허용 목록으로 돌아가지 않는다)
  assert.strictEqual(L.isClaudeFront('python3', 'python3'), true); // 기억한 이름이면 통과(앱이 Claude 화면을 확인한 때의 이름이다)
  assert.strictEqual(L.isClaudeFront('zsh', 'zsh'), false); // 셸은 기억한 이름이어도 거부
  assert.strictEqual(L.isClaudeFront('claude', 'zsh'), true); // 셸 이름은 기억으로 치지 않는다(허용 목록으로)
  assert.strictEqual(L.isClaudeFront('ssh', 'zsh'), false);
});
// ---- 살아 있는 읽기 화면(maru-surf/1): surfOpParse·surfApply·surfBuild·surfFreeze ----
const SJ = (o) => JSON.stringify(Object.assign({ v: 1, at: 1000 }, o));
const stepsPart = (items) => ({ id: 'plan', t: 'steps', title: '작업', items });
t('surfOpParse: 정상 put·patch·hello 는 통과, 나쁜 id·큰 줄·모르는 op·깨진 JSON 은 null', () => {
  assert.strictEqual(L.surfOpParse(SJ({ op: 'put', s: 'main', parts: [] })).op, 'put');
  assert.strictEqual(L.surfOpParse(SJ({ op: 'patch', s: 'main', patches: [] })).op, 'patch');
  assert.strictEqual(L.surfOpParse(SJ({ op: 'hello', pid: 42 })).pid, 42);
  for (const s of ['Main', '', '-a', 'a b', 'a'.repeat(33), 5, undefined]) assert.strictEqual(L.surfOpParse(SJ({ op: 'put', s, parts: [] })), null, String(s));
  assert.strictEqual(L.surfOpParse(SJ({ op: 'put', s: 'main', parts: [], pad: 'x'.repeat(70000) })), null);
  assert.strictEqual(L.surfOpParse(SJ({ op: 'drop', s: 'main' })), null);
  assert.strictEqual(L.surfOpParse(SJ({ op: 'hello', pid: 0 })), null);
  assert.strictEqual(L.surfOpParse(JSON.stringify({ v: 2, op: 'put', s: 'a', at: 1, parts: [] })), null);
  assert.strictEqual(L.surfOpParse(SJ({ op: 'put', s: 'a', at: 'x', parts: [] })), null);
  for (const x of ['', '{', '[]', 'null', 7, null]) assert.strictEqual(L.surfOpParse(x), null);
});
t('surfApply: put 은 id 기준 upsert, 새 id 는 끝에, 모르는 종류는 버리고 센다', () => {
  const st = { surfaces: [], dropped: 0 };
  const put = (parts, extra) => L.surfApply(st, Object.assign({ v: 1, op: 'put', s: 'main', at: 1, parts }, extra || {}));
  assert.strictEqual(put([stepsPart([{ id: 'build', label: '빌드', state: 'run' }]), { id: 'n1', t: 'note', text: '메모' }], { title: '제목' }), true);
  assert.deepStrictEqual(st.surfaces[0].parts.map((p) => p.id), ['plan', 'n1']);
  put([{ id: 'n2', t: 'note', text: '둘' }, { id: 'n1', t: 'note', text: '바뀜' }, { id: 'x', t: 'chart' }]);
  assert.deepStrictEqual(st.surfaces[0].parts.map((p) => p.id), ['plan', 'n1', 'n2']);
  assert.strictEqual(st.surfaces[0].parts[1].text, '바뀜');
  assert.strictEqual(st.surfaces[0].title, '제목');
  assert.strictEqual(st.dropped, 1);
});
t('surfApply: 글자 한도(label 80, note 120, text 300)와 항목 id 중복·잘못된 state', () => {
  const st = { surfaces: [], dropped: 0 };
  L.surfApply(st, { op: 'put', s: 'a', parts: [stepsPart([{ id: 'x', label: 'ㄱ'.repeat(100), state: 'ok', note: 'n'.repeat(200) }, { id: 'x', label: 'dup', state: 'ok' }, { id: 'y', label: 'bad', state: 'done' }]), { id: 'n', t: 'note', text: 't'.repeat(400) }] });
  const [sp, np] = st.surfaces[0].parts;
  assert.strictEqual(sp.items.length, 1); assert.strictEqual(sp.items[0].label.length, 80); assert.strictEqual(sp.items[0].note.length, 120);
  assert.strictEqual(np.text.length, 300); assert.strictEqual(st.dropped, 2);
});
t('surfApply: patch 는 항목·부품 제목·note 글만 바꾸고 다른 필드는 무시한다', () => {
  const st = { surfaces: [], dropped: 0 };
  L.surfApply(st, { op: 'put', s: 'a', parts: [stepsPart([{ id: 'b', label: '빌드', state: 'run' }, { id: 't', label: '시험', state: 'wait' }]), { id: 'n', t: 'note', text: '하나' }] });
  const ok = L.surfApply(st, { op: 'patch', s: 'a', patches: [{ id: 'plan.b', set: { state: 'ok', note: '3초', t: 'note', id: 'zz' } }, { id: 'plan', set: { title: '새 제목', items: [] } }, { id: 'n', set: { text: '둘' } }] });
  assert.strictEqual(ok, true);
  const [sp, np] = st.surfaces[0].parts;
  assert.deepStrictEqual(sp.items[0], { id: 'b', label: '빌드', state: 'ok', note: '3초' });
  assert.strictEqual(sp.items[1].state, 'wait'); assert.strictEqual(sp.title, '새 제목'); assert.strictEqual(sp.items.length, 2); assert.strictEqual(np.text, '둘');
});
t('surfApply: 실패한 op 는 서피스를 바꾸지 않는다', () => {
  const st = { surfaces: [], dropped: 0 };
  L.surfApply(st, { op: 'put', s: 'a', parts: [stepsPart([{ id: 'b', label: '빌드', state: 'run' }])] });
  const before = JSON.stringify(st.surfaces);
  assert.strictEqual(L.surfApply(st, { op: 'patch', s: 'nope', patches: [{ id: 'plan.b', set: { state: 'ok' } }] }), false);
  assert.strictEqual(L.surfApply(st, { op: 'patch', s: 'a', patches: [{ id: 'plan.zz', set: { state: 'ok' } }, { id: 'plan.b', set: { state: 'bogus' } }] }), false);
  assert.strictEqual(L.surfApply(st, { op: 'put', s: 'a', parts: 'x' }), false);
  assert.strictEqual(L.surfApply(st, null), false);
  assert.strictEqual(JSON.stringify(st.surfaces), before);
});
t('surfApply: 상한(서피스 8, 부품 40, 항목 40)을 넘으면 버리고 dropped 로 센다', () => {
  const st = { surfaces: [], dropped: 0 };
  for (let i = 0; i < 10; i++) L.surfApply(st, { op: 'put', s: 's' + i, title: 'T', parts: [] });
  assert.strictEqual(st.surfaces.length, 8);
  assert.strictEqual(st.dropped, 2);
  const s2 = { surfaces: [], dropped: 0 };
  L.surfApply(s2, { op: 'put', s: 'a', parts: Array.from({ length: 45 }, (_, i) => ({ id: 'n' + i, t: 'note', text: 'x' })) });
  assert.strictEqual(s2.surfaces[0].parts.length, 40); assert.strictEqual(s2.dropped, 5);
  const s3 = { surfaces: [], dropped: 0 };
  L.surfApply(s3, { op: 'put', s: 'a', parts: [stepsPart(Array.from({ length: 50 }, (_, i) => ({ id: 'i' + i, label: 'L', state: 'wait' })))] });
  assert.strictEqual(s3.surfaces[0].parts[0].items.length, 40); assert.strictEqual(s3.dropped, 10);
});
t('surfBuild: 마지막 hello 뒤 줄 중 시각 창 [since, until) 의 op 만 순서대로 적용한다', () => {
  const lines = [SJ({ op: 'hello', pid: 9, at: 1 }), SJ({ op: 'put', s: 'old', at: 5, parts: [] }), SJ({ op: 'hello', pid: 9, at: 10 }),
    SJ({ op: 'put', s: 'a', at: 100, parts: [stepsPart([{ id: 'b', label: '빌드', state: 'run' }])] }),
    'garbage', SJ({ op: 'patch', s: 'a', at: 200, patches: [{ id: 'plan.b', set: { state: 'ok' } }] }),
    SJ({ op: 'patch', s: 'a', at: 300, patches: [{ id: 'plan.b', set: { state: 'fail' } }] })];
  const text = lines.join('\n') + '\n';
  assert.strictEqual(L.surfBuild(text, 0, 300).surfaces[0].parts[0].items[0].state, 'ok');
  assert.strictEqual(L.surfBuild(text, 0, 301).surfaces[0].parts[0].items[0].state, 'fail');
  assert.deepStrictEqual(L.surfBuild(text, 150, 1000).surfaces, [], '창 앞의 put 이 없으면 패치는 실패');
  assert.deepStrictEqual(L.surfBuild(text, 0, 1000).surfaces.map((x) => x.s), ['a'], 'hello 앞의 old 는 없다');
  assert.deepStrictEqual(L.surfBuild(null, 0, 9).surfaces, []);
  assert.strictEqual(L.surfHelloOf(text).pid, 9);
});
t('surfFreeze: wait·run 은 unk 로(ok 로 바꾸지 않는다), 원본은 그대로', () => {
  const snap = { surfaces: [{ s: 'a', title: '', parts: [stepsPart([{ id: 'a', label: 'A', state: 'wait' }, { id: 'b', label: 'B', state: 'run' }, { id: 'c', label: 'C', state: 'ok' }, { id: 'd', label: 'D', state: 'fail' }, { id: 'e', label: 'E', state: 'skip' }]), { id: 'n', t: 'note', text: 'x' }] }], dropped: 3 };
  const f = L.surfFreeze(snap);
  assert.deepStrictEqual(f.surfaces[0].parts[0].items.map((i) => i.state), ['unk', 'unk', 'ok', 'fail', 'skip']);
  assert.deepStrictEqual(snap.surfaces[0].parts[0].items.map((i) => i.state), ['wait', 'run', 'ok', 'fail', 'skip']);
  assert.strictEqual(f.dropped, 3); assert.strictEqual(f.surfaces[0].parts[1].text, 'x');
});
t('살아 있는 화면 연결(원문 검사): 문구 둘 언어, textContent 만, 색 변수만, 개발 모드, 조상 확인, 등록 순서', () => {
  const src = srcText('renderer/renderer.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const mainSrc = srcText('main.js');
  for (const k of ['read.live.state.wait', 'read.live.state.run', 'read.live.state.ok', 'read.live.state.fail', 'read.live.state.skip', 'read.live.state.unk', 'read.live.unk']) assert.ok(I.STR.ko[k] && I.STR.en[k], k);
  const a = src.indexOf('let readLiveSurf ='); const b = src.indexOf('function readBlock('); assert.ok(a > 0 && b > a);
  const blk = src.slice(a, b); assert.ok(!blk.includes('innerHTML') && !blk.includes('insertAdjacentHTML') && !blk.includes('eval('));
  const live = css.slice(css.indexOf('.read-live-body{'), css.indexOf('@keyframes read-live-fade')); assert.ok(live.length > 100 && !/#[0-9a-fA-F]{3,6}\b|rgb\(|rgba\(/.test(live), '색은 변수만');
  assert.ok(/prefers-reduced-motion:reduce\)\{\.read-live-ic\.fade\{animation:none\}/.test(css));
  assert.ok(mainSrc.includes("TEST_UI === 'readsurflive'") && src.includes("m === 'readsurflive'"));
  assert.ok(mainSrc.includes('ASK.askAncestorWalk(hello.pid, target)') && mainSrc.includes('O_NOFOLLOW') && mainSrc.includes('SURF_FILE_MAX'));
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  assert.ok(html.indexOf('surface-talk.js') < html.indexOf('surface-proto.js') && html.indexOf('surface-proto.js') < html.indexOf('layout.js'));
});
t('surfOpsOf: 글에 "hello" 가 든 put 은 경계가 아니다. 모르는 부품만 든 put 은 새 서피스를 만들지 않는다', () => {
  const lines = [SJ({ op: 'hello', pid: 7 }), SJ({ op: 'put', s: 'main', parts: [{ id: 'a', t: 'steps', items: [{ id: 'b', label: '빌드', state: 'run' }] }] }), SJ({ op: 'put', s: 'main', parts: [{ id: 'n', t: 'note', text: 'hello' }] })];
  assert.strictEqual(L.surfOpsOf(lines.join('\n')).length, 2);
  const st = L.surfBuild([L.surfOpParse(SJ({ op: 'put', s: 'x', parts: [{ id: 'q', t: 'bogus' }] }))], 0, Infinity);
  assert.strictEqual(st.surfaces.length, 0);
  assert.strictEqual(st.dropped, 1);
});
// ---- 살아 있는 읽기 화면 2단계: 기존 화면 블록 부품(stat·kv·bar·card·check·warn·table·chart·range·strip) ----
const LP = (st, parts, s) => L.surfApply(st, { op: 'put', s: s || 'a', at: 1, parts });
t('surfLiveView: JSON 부품이 surfaceParse 가 내는 같은 부품 객체가 된다(어댑터)', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [{ id: 's', t: 'stat', label: '시험', value: '3', note: 'n', trend: 'up' }, { id: 'k', t: 'kv', label: '키', value: '값' }, { id: 'b', t: 'bar', label: 'x', value: 3, max: 10 },
    { id: 'c', t: 'card', title: '제목', desc: '설명', tag: '안전' }, { id: 'ck', t: 'check', items: [{ id: 'i', state: 'ok', label: '항목', why: '근거' }] }, { id: 'w', t: 'warn', text: '결과', cond: '조건' },
    { id: 't', t: 'table', title: 'T', head: ['a', 'b'], rows: [['1', '2']], align: [null, 'right'] }, { id: 'g', t: 'chart', kind: 'line', title: 'T', unit: '초', points: [{ label: 'a', value: 1 }, { label: 'b', value: 2.5 }] },
    { id: 'r', t: 'range', items: [{ id: 'i', label: 'x', low: 5, high: 2, icon: 'sun' }] }, { id: 'p', t: 'strip', items: [{ id: 'i', head: '머리', value: '값', small: '작게', icon: 'star' }] }]);
  assert.strictEqual(st.surfaces[0].parts.length, 10); assert.strictEqual(st.dropped, 0);
  const src = ['stat: 시험 | 3 | n | up', 'kv: 키 | 값', 'bar: x | 3/10', 'card: 제목 | 설명 | 안전', 'check: ok | 항목 | 근거', 'warn: 결과 | 조건', 'table: T', '| a | b |', '|---|--:|', '| 1 | 2 |',
    'line: T | 초', '- a | 1', '- b | 2.5', 'range: x | 5 | 2 | sun', 'strip: 머리 | 값 | 작게 | star'].join('\n');
  const want = L.surfaceParse(src).parts;
  assert.deepStrictEqual(st.surfaces[0].parts.map((p) => L.surfLiveView(p)), want);
  assert.strictEqual(L.surfLiveView({ id: 'n', t: 'note', text: 'x' }), null); assert.strictEqual(L.surfLiveView({ id: 'n', t: 'steps', items: [] }), null);
});
t('새 부품 정규화: 필수 칸이 비면 버리고, 글자·개수 한도는 기존 블록과 같다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [{ id: 'a', t: 'stat', label: 'x' }, { id: 'b', t: 'bar', label: 'x', value: 1, max: 0 }, { id: 'c', t: 'check', items: [{ id: 'i', state: 'maybe', label: 'x' }] }, { id: 'd', t: 'range', items: [{ id: 'i', label: 'x', low: 'a', high: 2 }] },
    { id: 'e', t: 'table', head: [], rows: [] }, { id: 'f', t: 'chart', kind: 'pie', points: [{ label: 'a', value: 1 }] }, { id: 'g', t: 'warn', text: '' }, { id: 'h', t: 'card' }]);
  assert.strictEqual(st.surfaces.length, 0, '하나도 못 만들면 서피스도 없다'); assert.strictEqual(st.dropped >= 8, true);
  const s2 = { surfaces: [], dropped: 0 };
  LP(s2, [{ id: 'a', t: 'stat', label: 'ㄱ'.repeat(40), value: 'v'.repeat(30), note: 'n'.repeat(60), trend: 'sideways' }, { id: 'k', t: 'kv', label: 'k'.repeat(40), value: 'v'.repeat(300) }, { id: 'c', t: 'card', title: 't'.repeat(50), desc: 'd'.repeat(200), tag: 'g'.repeat(30) },
    { id: 'w', t: 'warn', text: 'w'.repeat(400), cond: 'c'.repeat(200) }, { id: 'b', t: 'bar', label: 'x', value: 15, max: 10 }, { id: 'p', t: 'strip', items: [{ id: 'i', head: 'h', value: 'v'.repeat(80), small: 's'.repeat(200), icon: 'nope' }] }]);
  const P = Object.fromEntries(s2.surfaces[0].parts.map((p) => [p.id, p]));
  assert.deepStrictEqual([P.a.label.length, P.a.value.length, P.a.note.length, 'trend' in P.a], [30, 20, 40, false]);
  assert.deepStrictEqual([P.k.label.length, P.k.value.length], [30, 200]); assert.deepStrictEqual([P.c.title.length, P.c.desc.length, P.c.tag.length], [40, 160, 24]);
  assert.deepStrictEqual([P.w.text.length, P.w.cond.length], [300, 120]); assert.strictEqual(P.b.value, 10, '막대 값은 0~max 로 맞춘다');
  assert.strictEqual(P.p.items[0].value.length, 60); assert.ok(P.p.items[0].value.endsWith('…')); assert.strictEqual(P.p.items[0].small.length, 120); assert.ok(!('icon' in P.p.items[0]), '목록 밖 아이콘은 뺀다');
  const s3 = { surfaces: [], dropped: 0 };
  LP(s3, [{ id: 'c', t: 'check', items: Array.from({ length: 45 }, (_, i) => ({ id: 'i' + i, state: 'ok', label: 'L' })) }, { id: 'r', t: 'range', items: Array.from({ length: 45 }, (_, i) => ({ id: 'i' + i, label: 'L', low: 0, high: 1 })) },
    { id: 't', t: 'table', head: Array.from({ length: 10 }, (_, i) => 'h' + i), rows: Array.from({ length: 120 }, () => ['x']) }]);
  assert.deepStrictEqual(s3.surfaces[0].parts.map((p) => (p.items ? p.items.length : p.rows.length)), [40, 40, 100]); assert.strictEqual(s3.surfaces[0].parts[2].head.length, 8);
  assert.strictEqual(s3.dropped, 5 + 5 + 1);
});
t('그래프: 서피스당 3개, 값이 수가 아니거나 점이 모자라면 표로 대신 그린다(R9)', () => {
  const st = { surfaces: [], dropped: 0 }; const pts = (v) => v.map((x, i) => ({ label: 'p' + i, value: x }));
  LP(st, [1, 2, 3, 4].map((n) => ({ id: 'g' + n, t: 'chart', kind: n % 2 ? 'line' : 'bars', title: 'T', points: pts([1, 2]) })));
  assert.deepStrictEqual(st.surfaces[0].parts.map((p) => p.id), ['g1', 'g2', 'g3']); assert.strictEqual(st.dropped, 1);
  LP(st, [{ id: 'g1', t: 'chart', kind: 'bars', title: 'T2', points: pts([4, 5]) }]); assert.strictEqual(st.surfaces[0].parts.length, 3, '같은 id 교체는 개수를 늘리지 않는다');
  const v = (p) => L.surfLiveView(p);
  assert.ok(v({ id: 'a', t: 'chart', kind: 'line', points: pts([1, 2]) }).axis);
  const f = v({ id: 'a', t: 'chart', kind: 'line', title: 'T', points: pts([1, 'abc']) }); assert.strictEqual(f.fallback, true); assert.deepStrictEqual(f.rows, [['p0', '1'], ['p1', 'abc']]);
  assert.strictEqual(v({ id: 'a', t: 'chart', kind: 'line', points: pts([1]) }).fallback, true, '점 하나');
  assert.strictEqual(v({ id: 'a', t: 'chart', kind: 'line', points: pts(['1,5', '2']) }).fallback, true, '쉼표 숫자');
  const s2 = { surfaces: [], dropped: 0 }; LP(s2, [{ id: 'g', t: 'chart', kind: 'line', points: pts(['3', 1e13, 2]) }]);
  assert.deepStrictEqual(s2.surfaces[0].parts[0].points.map((q) => q.value), [3, '10000000000000', 2].map((x, i) => (i === 1 ? s2.surfaces[0].parts[0].points[1].value : x)));
  assert.strictEqual(L.surfLiveView(s2.surfaces[0].parts[0]).fallback, true, '1e12 넘는 값');
  const s3 = { surfaces: [], dropped: 0 }; LP(s3, Array.from({ length: 14 }, (_, i) => ({ id: 't' + i, t: 'table', head: ['a'], rows: [] })));
  assert.strictEqual(s3.surfaces[0].parts.length, 12, '표는 12개');
});
t('surfApply patch: 단일 값 부품은 허용 필드만 얕게, 바꾼 뒤 다시 정리한다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [{ id: 's', t: 'stat', label: '시험', value: '3', note: 'n', trend: 'up' }, { id: 'k', t: 'kv', label: 'a', value: 'b' }, { id: 'b', t: 'bar', label: 'x', value: 3, max: 10 }, { id: 'c', t: 'card', title: 't', desc: 'd', tag: 'g' }, { id: 'w', t: 'warn', text: 'w', cond: 'c' }]);
  const patch = (patches) => L.surfApply(st, { op: 'patch', s: 'a', at: 2, patches });
  assert.strictEqual(patch([{ id: 's', set: { value: 7, note: '', trend: 'down', t: 'kv', id: 'z', extra: 1 } }, { id: 'k', set: { value: '값' } }, { id: 'b', set: { value: 99 } }, { id: 'c', set: { desc: '', tag: 'new' } }, { id: 'w', set: { text: '새 글', cond: '' } }]), true);
  const P = Object.fromEntries(st.surfaces[0].parts.map((p) => [p.id, p]));
  assert.deepStrictEqual(P.s, { id: 's', t: 'stat', label: '시험', value: '7', trend: 'down' }); assert.strictEqual(P.k.value, '값'); assert.strictEqual(P.b.value, 10);
  assert.deepStrictEqual(P.c, { id: 'c', t: 'card', title: 't', tag: 'new' }); assert.deepStrictEqual(P.w, { id: 'w', t: 'warn', text: '새 글' });
  const before = JSON.stringify(st.surfaces); const d0 = st.dropped;
  assert.strictEqual(patch([{ id: 's', set: { value: '' } }, { id: 'b', set: { max: 0 } }, { id: 'k', set: { label: '' } }, { id: 's', set: { zzz: 1 } }]), false, '틀린 값·없는 필드는 상태를 바꾸지 않는다');
  assert.strictEqual(JSON.stringify(st.surfaces), before); assert.strictEqual(st.dropped - d0, 4);
});
t('surfApply patch: 목록 부품은 부품id.항목id 로 항목 필드를, table·chart 는 patch 로 못 바꾼다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [{ id: 'ck', t: 'check', items: [{ id: 'a', state: 'no', label: '문법', why: '아직' }, { id: 'b', state: 'ok', label: '시험' }] }, { id: 'r', t: 'range', items: [{ id: 'x', label: '서울', low: 1, high: 5, icon: 'sun' }] },
    { id: 'p', t: 'strip', items: [{ id: 'h', head: '머리', value: '값', small: '작게' }] }, { id: 't', t: 'table', head: ['a'], rows: [['1']] }, { id: 'g', t: 'chart', kind: 'line', title: 'T', points: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }] }]);
  const patch = (patches) => L.surfApply(st, { op: 'patch', s: 'a', at: 2, patches });
  assert.strictEqual(patch([{ id: 'ck.a', set: { state: 'ok', why: '', id: 'zz' } }, { id: 'r.x', set: { high: 9, icon: '' } }, { id: 'p.h', set: { value: '새 값', small: '' } }]), true);
  const P = Object.fromEntries(st.surfaces[0].parts.map((p) => [p.id, p]));
  assert.deepStrictEqual(P.ck.items[0], { id: 'a', state: 'ok', label: '문법' }); assert.strictEqual(P.ck.items[1].state, 'ok'); assert.deepStrictEqual(P.r.items[0], { id: 'x', label: '서울', low: 1, high: 9 }); assert.deepStrictEqual(P.p.items[0], { id: 'h', head: '머리', value: '새 값' });
  const before = JSON.stringify(st.surfaces);
  assert.strictEqual(patch([{ id: 'ck.a', set: { state: 'bogus' } }, { id: 'ck.zz', set: { state: 'ok' } }, { id: 'ck', set: { items: [] } }, { id: 'r.x', set: { low: 'abc' } }, { id: 't', set: { rows: [] } }, { id: 'g', set: { title: 'x' } }, { id: 't.a', set: { head: ['z'] } }]), false);
  assert.strictEqual(JSON.stringify(st.surfaces), before);
  assert.strictEqual(LP(st, [{ id: 't', t: 'table', head: ['a', 'b'], rows: [['1', '2']] }]), true, 'put 으로 통째 교체'); assert.strictEqual(st.surfaces[0].parts.find((p) => p.id === 't').rows[0].length, 2);
});
t('surfFreeze: steps 만 바꾸고 새 부품은 그대로 둔다', () => {
  const snap = { surfaces: [] }; LP(snap, [stepsPart([{ id: 'a', label: 'A', state: 'run' }]), { id: 'ck', t: 'check', items: [{ id: 'i', state: 'no', label: 'x' }] }, { id: 's', t: 'stat', label: 'a', value: '1' }, { id: 'g', t: 'chart', kind: 'line', points: [{ label: 'a', value: 1 }] }]);
  const f = L.surfFreeze(snap);
  assert.strictEqual(f.surfaces[0].parts[0].items[0].state, 'unk'); assert.deepStrictEqual(f.surfaces[0].parts.slice(1), snap.surfaces[0].parts.slice(1)); assert.strictEqual(snap.surfaces[0].parts[0].items[0].state, 'run');
});
// ---- R25 백그라운드 작업 항목 ----
const bgOps = (extra) => [
  { op: 'put', s: 'bg', at: 100, parts: [stepsPart([{ id: 'b', label: '빌드', state: 'run', task: 'bash_1' }, { id: 'r', label: '조사', state: 'run', task: 'agent-x' }, { id: 'n', label: '정리', state: 'wait' }])] },
].concat(extra || []).map((o) => L.surfOpParse(SJ(o)));
t('R25 작업 id: put·patch 에서 형식이 맞을 때만 남고, 빈 글 patch 는 뗀다', () => {
  const st = { surfaces: [], dropped: 0 };
  LP(st, [stepsPart([{ id: 'a', label: 'A', state: 'run', task: 'b1' }, { id: 'c', label: 'C', task: 'bad id!' }])]);
  const it = st.surfaces[0].parts[0].items; assert.strictEqual(it[0].task, 'b1'); assert.ok(!('task' in it[1]));
  L.surfApply(st, { op: 'patch', s: 'a', at: 2, patches: [{ id: 'plan.c', set: { task: 'agent_9' } }, { id: 'plan.a', set: { task: '' } }] });
  const it2 = st.surfaces[0].parts[0].items; assert.strictEqual(it2[1].task, 'agent_9'); assert.ok(!('task' in it2[0]));
});
t('R25 surfLate: 턴 창 뒤의 같은 s patch 를 백그라운드 서피스에만 이어 적용하고, 같은 s 의 put 이 오면 멈춘다', () => {
  const ops = bgOps([{ op: 'patch', s: 'bg', at: 500, patches: [{ id: 'plan.b', set: { note: '12초' } }] }, { op: 'put', s: 'bg', at: 600, parts: [stepsPart([{ id: 'b', label: '새 일', state: 'run' }])] }, { op: 'patch', s: 'bg', at: 700, patches: [{ id: 'plan.b', set: { state: 'fail' } }] }]);
  const snap = L.surfBuild(ops, 0, 200);
  const late = L.surfLate(snap, ops, 200);
  const b = late.surfaces[0].parts[0].items[0]; assert.strictEqual(b.note, '12초'); assert.strictEqual(b.state, 'run', 'put 뒤의 patch 는 새 서피스의 것');
  assert.ok(!('note' in snap.surfaces[0].parts[0].items[0]), '원본은 그대로');
  const plain = L.surfBuild([L.surfOpParse(SJ({ op: 'put', s: 'm', at: 100, parts: [stepsPart([{ id: 'x', label: 'X', state: 'run' }])] })), L.surfOpParse(SJ({ op: 'patch', s: 'm', at: 300, patches: [{ id: 'plan.x', set: { state: 'ok' } }] }))], 0, 200);
  assert.strictEqual(L.surfLate(plain, [L.surfOpParse(SJ({ op: 'patch', s: 'm', at: 300, patches: [{ id: 'plan.x', set: { state: 'ok' } }] }))], 200), plain, '작업 id 가 없는 서피스는 그대로(R8)');
});
t('R25 surfSettle: 끝남 알림으로 completed 는 ok, failed·killed·stopped 는 fail, running·모름은 그대로', () => {
  const snap = L.surfBuild(bgOps(), 0, 200);
  const st = L.surfSettle(snap, new Map([['bash_1', 'completed'], ['agent-x', 'running']]));
  const it = st.surfaces[0].parts[0].items; assert.deepStrictEqual(it.map((i) => i.state), ['ok', 'run', 'wait']);
  for (const k of ['failed', 'killed', 'stopped']) assert.strictEqual(L.surfSettle(snap, new Map([['agent-x', k]])).surfaces[0].parts[0].items[1].state, 'fail', k);
  assert.strictEqual(snap.surfaces[0].parts[0].items[0].state, 'run', '원본은 그대로');
  const done = L.surfBuild(bgOps([{ op: 'patch', s: 'bg', at: 150, patches: [{ id: 'plan.b', set: { state: 'skip' } }] }]), 0, 200);
  assert.strictEqual(L.surfSettle(done, new Map([['bash_1', 'failed']])).surfaces[0].parts[0].items[0].state, 'skip', '이미 정한 상태는 바꾸지 않는다');
  assert.strictEqual(L.surfSettle(snap, new Map()), snap);
});
t('R25 surfFreeze(keepTask): 작업 id 가 달린 wait·run 만 그대로, 나머지는 unk', () => {
  const snap = L.surfBuild(bgOps(), 0, 200);
  assert.deepStrictEqual(L.surfFreeze(snap, true).surfaces[0].parts[0].items.map((i) => i.state), ['run', 'run', 'unk']);
  assert.deepStrictEqual(L.surfFreeze(snap).surfaces[0].parts[0].items.map((i) => i.state), ['unk', 'unk', 'unk'], '6시간이 지나면(keepTask 거짓) 모두 굳힌다');
});
t('R25 talkTaskStates: task-notification 의 task-id 별 마지막 status', () => {
  const tn = (id, st) => ({ role: 'user', sys: 'task', at: 1, text: '<task-notification>\n<task-id>' + id + '</task-id>\n<status>' + st + '</status>\n<summary>Background command "npm test" completed</summary>\n</task-notification>' });
  const m = L.talkTaskStates([tn('bash_1', 'running'), tn('bash_1', 'completed'), tn('a2', 'failed'), { role: 'user', at: 2, text: '<task-notification><task-id>zz</task-id><status>completed</status></task-notification>' }, null]);
  assert.strictEqual(m.get('bash_1'), 'completed'); assert.strictEqual(m.get('a2'), 'failed'); assert.ok(!m.has('zz'), 'sys 표지가 없는 사용자 글은 보지 않는다');
});
t('R25 연결(원문 검사): main 의 surfOut 이 surfLate·surfSettle·keepTask 굳히기를 쓴다', () => {
  const ms = srcText('main/read-send.js'); const f = ms.slice(ms.indexOf('function surfOut('), ms.indexOf('function fakeSurfOut('));
  assert.ok(f.includes('x.at * 1000 >= t.since') && f.includes('L.talkTaskStates(') && f.includes('L.surfSettle(L.surfLate(snap, ops, t.until), tasks)') && f.includes('L.surfFreeze(snap, now - t.since < L.SURFP_BG_TTL_MS)'));
});
t('새 부품 연결(원문 검사): 렌더러는 readSurfPart 를 다시 쓰고 종류를 키에 넣으며, 개발 화면에 stat·table·chart·check 가 든다', () => {
  const src = srcText('renderer/renderer-read.js'); const a = src.indexOf('function readLiveFill('); const b = src.indexOf('function readLiveRootFor(');
  const fill = src.slice(a, b); assert.ok(fill.includes('Lib.surfLiveView(p)') && fill.includes('readSurfPart(d, v') && fill.includes("'p:' + p.t + ':' + p.id") && fill.includes('JSON.stringify(p)'));
  assert.ok(!fill.includes('innerHTML'));
  const ms = srcText('main/read-send.js'); const f = ms.slice(ms.indexOf('function fakeSurfOut('), ms.indexOf('live-surf-main'));
  for (const k of ["t: 'stat'", "t: 'table'", "t: 'chart'", "t: 'check'"]) assert.ok(f.includes(k), k);
  assert.ok(L.SURFP_KINDS.length === 12 && L.SURFP_GRAPHS_MAX === 3);
});
t('R24 바로 그리기 연결(원문 검사): main 은 폴더를 fs.watch 로 지켜 80ms 묶음으로 surf:changed 를 보내고, preload·렌더러가 readTick 을 부른다', () => {
  const ms = srcText('main/read-send.js'); const a = ms.indexOf('function surfWatchEnsure('); const w = ms.slice(a, ms.indexOf('live-surf-main'));
  assert.ok(w.includes('fs.watch(dir') && w.includes("'.surf.jsonl'") && w.includes("send('surf:changed', w.id)") && w.includes('}, 80)') && w.includes('old.sid === w.sessionId'));
  const rs = ms.slice(ms.indexOf('async function readSurfOf('), ms.indexOf('@MX:ANCHOR [read-talk-get]'));
  assert.ok(rs.indexOf('surfWatchEnsure(w, dir)') > rs.indexOf('FAKE_TALK') && rs.indexOf('surfWatchEnsure(w, dir)') > rs.indexOf('SMOKE'), '시험 모드에서는 걸지 않는다');
  assert.ok(srcText('main/workspaces.js').includes('READ.surfWatchDrop(id)') && srcText('main/open-past.js').includes('surfWatchDrop(w.id)'), '작업 공간을 닫으면 푼다');
  assert.ok(fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8').includes("ipcRenderer.on('surf:changed'"));
  const rr = srcText('renderer/renderer-read.js'); const f = rr.slice(rr.indexOf('function readSurfChanged('), rr.indexOf("$('read-toggle')"));
  assert.ok(f.includes('id !== activeId') && f.includes('!readCurOn') && f.includes('readSurfAgain = true') && f.includes('readTick()') && f.includes('onSurfChanged(readSurfChanged)'));
});
