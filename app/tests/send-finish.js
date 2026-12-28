'use strict';
// @MX:NOTE 넣은 글을 끝까지 보내기(reading-view R56)의 시험: 순수 판정과 실제 main 길
// @MX:SPEC docs/specs/reading-view.md
const { assert, L, I, fs, os, path, t, ta, srcText } = require('./helpers');
const ctx = { hasTerm: true, cc: true, procName: 'claude', knownName: 'claude', claudeUp: true, hooked: true, ux: 'busy', rawState: 'busy', bg: 0, bracketed: true, openPreAge: Infinity, precompact: false };
const base = { sameTerm: true, ctx, box: 'mine', stableMs: 100, fresh: true, freeMs: 0, typedMs: Infinity };
const v = (p, c) => L.finishSendVerdict({ ...base, ...p, ctx: { ...ctx, ...c } });
t('finishSendVerdict: 넣은 글은 누를 수 있을 때까지 기다렸다 보낸다. 확인 창에는 어떤 경우에도 누르지 않는다(R56)', () => {
  assert.deepStrictEqual(v({}), { act: 'send' });
  assert.deepStrictEqual(v({}, { ux: 'idle', rawState: 'idle', openPreAge: 10 }), { act: 'send' }, '턴이 끝났으면 도구 시각을 보지 않는다');
  assert.deepStrictEqual(v({}, { openPreAge: 5 }), { act: 'wait', hold: false }, '도구가 막 시작됐다: 포기하지 않고 기다린다');
  for (const c of [{ ux: 'waiting' }, { rawState: 'waiting' }]) {
    for (const freeMs of [0, 1e9]) assert.deepStrictEqual(v({ box: 'none', freeMs, stableMs: 1e9 }, c), { act: 'wait', hold: true }, '확인 창이 떠 있는 동안은 기한 없이 기다린다');
    assert.deepStrictEqual(v({ stableMs: 1e9 }, c), { act: 'wait', hold: false }); assert.deepStrictEqual(v({ stableMs: 1e9, freeMs: 1e9 }, c), { act: 'stop', why: 'timeout' }, '기록만 waiting 으로 남았으면 Enter 없이 글을 되돌린다(영영 잡고 있지 않는다)');
  }
  assert.deepStrictEqual(v({ freeMs: 1e9 }, { precompact: true }), { act: 'wait', hold: true });
  assert.strictEqual(v({ idleOnly: true }).act, 'wait', '슬래시 명령은 대기열에 넣지 않는다(R45)'); assert.strictEqual(v({ idleOnly: true }, { ux: 'idle', rawState: 'idle' }).act, 'send');
  for (const box of ['none', 'other']) { assert.strictEqual(v({ box, stableMs: 1e6 }).act, 'wait'); assert.deepStrictEqual(v({ box, stableMs: 1e6, freeMs: L.READ_FINISH_MAX_MS }), { act: 'stop', why: 'timeout' }); }
  assert.strictEqual(v({ box: 'filled', stableMs: 1499 }).act, 'wait'); assert.strictEqual(v({ box: 'filled', stableMs: 1500 }).act, 'send');
  assert.strictEqual(v({ box: 'empty', stableMs: 2999 }).act, 'wait'); assert.deepStrictEqual(v({ box: 'empty', stableMs: 3000 }), { act: 'stop', why: 'gone' });
  assert.strictEqual(v({ typedMs: 499 }).act, 'wait'); assert.strictEqual(v({ typedMs: 500 }).act, 'send');
  assert.strictEqual(v({}, { openPreAge: NaN }).act, 'wait'); assert.strictEqual(v({ stableMs: 3000 }, { openPreAge: NaN }).act, 'send');
  assert.strictEqual(v({ fresh: false }).act, 'wait'); assert.strictEqual(v({ fresh: false, stableMs: 500 }).act, 'send');
  assert.strictEqual(v({}, { procName: 'zsh' }).act, 'wait'); assert.strictEqual(v({ sameTerm: false }).why, 'pty');
  for (const x of [null, undefined, 5, {}]) assert.strictEqual(L.finishSendVerdict(x).act, 'stop');
});
t('sendRetryMs·promptBoxText: 아무것도 쓰지 않은 거절만 10초까지 다시 하고, 확인 창·끝난 세션은 바로 알린다(R56)', () => {
  for (const r of ['busy-tool', 'settling', 'busy-screen', 'rate']) { assert.strictEqual(L.sendRetryMs(r, 0, 0), 200); assert.strictEqual(L.sendRetryMs(r, 9, 9999), 2000); assert.strictEqual(L.sendRetryMs(r, 0, L.READ_RETRY_MS), 0); }
  assert.strictEqual(L.sendRetryMs('force-cleared', 0, 0), 500); assert.strictEqual(L.sendRetryMs('force-cleared', 1, 600), 0);
  for (const r of ['waiting', 'nosession', 'invalid', 'busy-unsent', 'img-unsent', 'slash-term', 'empty']) assert.strictEqual(L.sendRetryMs(r, 0, 0), 0, r);
  const R = '─'.repeat(20); const snap = (a, y) => ({ lines: ['답', R, ...a, R, ''], plain: ['답', R, ...a, R, ''], cursorX: 3, cursorY: y || 2, rows: 24, cols: 20 });
  assert.strictEqual(L.promptBoxText(snap(['❯ 가 나', '  다'], 3)), '가나다'); assert.strictEqual(L.promptBoxText({ ...snap(['❯ ']), cursorX: 2 }), ''); assert.strictEqual(L.promptBoxText({ lines: ['x'], plain: ['x'], cursorX: 0, cursorY: 0 }), null); assert.strictEqual(L.promptBoxText(null), null);
  for (const k of ['force-unsent', 'first-unsent', 'stop-send-unsent', 'busy-unsent', 'slash-unsent', 'img-unsent', 'late-unsent', 'later']) for (const lg of I.LANGS) assert.ok(I.STR[lg]['read.input.' + k] && !/세션 화면|Session screen|Enter/i.test(I.STR[lg]['read.input.' + k]), k + ': 사용자에게 Enter 를 누르라고 하지 않는다');
  assert.ok(srcText('renderer/renderer.js').includes('window.maru.onReadSendLate(') && fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8').includes("ipcRenderer.on('read:send-late'"));
});
ta('넣은 글은 Enter 직전에 세션이 움직여도 딱 한 번 보내진다(R56, 실제 보내기 길)', async () => {
  const one = (kinds) => new Promise((res, rej) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-fin-')); fs.mkdirSync(path.join(home, 'scripts')); fs.mkdirSync(path.join(home, 'data')); fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'x'); fs.writeFileSync(path.join(home, 'scripts', 'maru-status.sh'), 'x');
    require('child_process').execFile(process.execPath, [path.join(__dirname, 'send-finish-run.js')], { timeout: 40000, env: { PATH: process.env.PATH, HOME: home, MARU_HOME: home, KINDS: kinds } }, (e, out, err) => { fs.rmSync(home, { recursive: true, force: true }); const m = /RESULT (.*)/.exec(out || ''); if (m) res(JSON.parse(m[1])); else rej(new Error((out || '') + String(err || '').slice(0, 600))); });
  });
  const got = (await Promise.all([one('tool,switch,turnend,short'), one('ask'), one('entered,draft,garble'), one('cleared,before,away,img')])).flat();
  const by = Object.fromEntries(got.map((x) => [x[0], x.slice(1)])); const ok = ['sent', 1, false, '', [], false];
  for (const k of ['tool', 'switch', 'turnend', 'short', 'garble', 'before', 'away', 'img', 'entered']) assert.deepStrictEqual(by[k], ok, k); // entered 의 Enter 한 번은 사용자가 누른 것이다
  assert.deepStrictEqual(by.draft, ['sent', 1, false, '터미널에 쓰던 글', [], false], '쓰던 글은 보낸 뒤 되돌아온다');
  assert.deepStrictEqual(by.ask, ['later', 1, false, '', [[true, true, '']], false], '확인 창에는 Enter 를 넣지 않고, 답한 뒤 저절로 보낸다');
  assert.deepStrictEqual(by.cleared, ['busy-unsent', 0, false, '', [], false], '사용자가 지운 글은 보내지 않는다');
});
