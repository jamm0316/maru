'use strict';
// @MX:NOTE mobile 시험이 따로 띄우는 자식 프로세스: electron·다른 조각만 대역으로 두고 main/mobile.js 의 실제 서버에 폰처럼 요청한다
// @MX:SPEC docs/specs/mobile.md
const Module = require('module');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-pair-')); fs.mkdirSync(path.join(root, 'data'));
const file = path.join(root, 'data', 'mobile.json');
const mac = new Map(); const told = []; const boxes = [];
const orig = Module._load;
Module._load = function (req, parent) {
  if (req === 'electron') return { ipcMain: { handle: (ch, fn) => { mac.set(ch, fn); } }, shell: {} };
  if (parent && /main[\\/]mobile\.js$/.test(parent.filename)) {
    if (req === './state') return { ROOT: root, PERSIST: true, wsOf: () => null, S: { activeId: null, win: { isDestroyed: () => false, webContents: { send: (ch, v) => told.push([ch, v]) } } } };
    if (req === './workspaces') return { tr: (k) => k, wsView: () => [], box: () => new Promise((r) => boxes.push((yes) => r({ response: yes ? 0 : 1 }))) };
    if (req === './system') return { fromMain: () => true };
    if (req === './projects') return { nameOf: () => '' };
    if (req === 'child_process') return { execFile: (b, a, o, cb) => cb(new Error('none'), '') }; // Tailscale 을 부르지 않는다
  }
  return orig.apply(this, arguments);
};
const at = path.join(__dirname, '..', 'main', 'mobile.js');
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const tick = () => new Promise((r) => setTimeout(r, 20));
(async () => {
  const port = await freePort(); const base = 'http://127.0.0.1:' + port;
  const post = async (u, body, key) => { const r = await fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body) }); return { code: r.status, ...(await r.json()) }; };
  const tk = () => crypto.randomBytes(32).toString('base64url');
  const list = (key) => post('/api/call', { name: 'mobile:ws-list', args: [] }, key);
  fs.writeFileSync(file, JSON.stringify({ enabled: true, port, devices: [] }));
  let M = require(at); M.mobileStart(); await tick();
  const code = async () => (await mac.get('mobile:pair-start')({})).short;

  // 맥에서 누르기 전에는 바로 「기다림」을 받고, 같은 표로 되풀이해도 코드를 다시 쓰거나 확인 창을 또 띄우지 않는다
  const c1 = await code(); const t1 = tk();
  assert.strictEqual((await post('/api/pair', { code: c1, name: 'iPhone' })).reason, 'ticket');
  for (let i = 0; i < 8; i++) assert.strictEqual((await post('/api/pair', { code: c1, name: 'iPhone', ticket: t1 })).state, 'wait');
  assert.strictEqual(boxes.length, 1);
  assert.strictEqual((await post('/api/pair', { code: c1, ticket: tk() })).reason, 'code', '쓴 코드는 다른 폰이 못 쓴다');
  boxes[0](true); await tick();
  assert.deepStrictEqual(told.pop(), ['mobile:changed', { live: false, name: 'iPhone' }]);
  // 답을 한 번 잃어도 다시 물으면 같은 열쇠를 받고, 쓰기 시작하면 맥은 열쇠 원문을 버린다
  const a = await post('/api/pair', { code: c1, ticket: t1 }); const b = await post('/api/pair', { code: c1, ticket: t1 });
  assert.ok(a.key && a.key === b.key);
  assert.strictEqual((await list(a.key)).ok, true);
  assert.strictEqual((await post('/api/pair', { code: c1, ticket: t1 })).key, undefined);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(a.key), '파일에는 해시만');

  // 취소하면 거절을 받고 기기는 늘지 않는다
  const c2 = await code(); const t2 = tk(); await post('/api/pair', { code: c2, ticket: t2 }); boxes[1](false); await tick();
  assert.strictEqual((await post('/api/pair', { code: c2, ticket: t2 })).reason, 'denied');
  assert.strictEqual(mac.get('mobile:status')({}).devices.length, 1);

  // 폰이 그만뒀으면 뒤늦게 「연결」을 눌러도 등록하지 않는다
  const c3 = await code(); const t3 = tk(); await post('/api/pair', { code: c3, ticket: t3 }); await post('/api/pair', { ticket: t3, cancel: true }); boxes[2](true); await tick();
  assert.strictEqual((await post('/api/pair', { code: c3, ticket: t3 })).reason, 'denied');
  assert.strictEqual(mac.get('mobile:status')({}).devices.length, 1);

  // 앱을 끄고 새 판으로 다시 켜도(모듈을 새로 읽음) 폰은 같은 열쇠로 이어진다
  M.mobileStop(); await tick(); delete require.cache[at]; M = require(at); M.mobileStart(); await tick();
  assert.strictEqual((await list(a.key)).ok, true);
  // 폰에서 끊으면 맥 창에 알린다
  await post('/api/call', { name: 'mobile:forget-me', args: [] }, a.key);
  assert.deepStrictEqual(told.pop(), ['mobile:changed', { live: false, name: '' }]);
  assert.strictEqual((await list(a.key)).code, 401);
  process.stdout.write('PAIR-OK\n');
})().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exitCode = 1; }).finally(() => { fs.rmSync(root, { recursive: true, force: true }); process.exit(); });
