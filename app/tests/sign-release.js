'use strict';
// @MX:NOTE 릴리스 서명 스크립트(tools/sign-release.js)의 결과를 updater 의 검증으로 확인한다
// @MX:SPEC docs/specs/app-shell.md
// 임시 키 쌍과 임시 폴더만 쓴다. 실제 개인 키는 읽지 않는다. 서버는 127.0.0.1 로컬이다.
const { assert, fs, os, path, t, ta } = require('./helpers');
const crypto = require('crypto');
const http = require('http');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'sign-release.sh');
const U = require('../updater');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-sign-test-'));
const mkPair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { pub: publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64'), pem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
};
const A = mkPair();
const B = mkPair();
const pkgFor = (pair, name) => { const f = path.join(work, name); fs.writeFileSync(f, JSON.stringify({ maru: { updateRepo: 'o/r', updatePublicKey: pair.pub } })); return f; };
const pkgA = pkgFor(A, 'pkg-a.json');
const keyFile = (pair, name, mode) => { const f = path.join(work, name); fs.writeFileSync(f, pair.pem, { mode }); fs.chmodSync(f, mode); return f; };
const keyA = keyFile(A, 'a.pem', 0o600);
const mkDmg = (sub, ver) => {
  const d = path.join(work, sub); fs.mkdirSync(d);
  const f = path.join(d, `Maru-${ver}-arm64.dmg`); fs.writeFileSync(f, crypto.randomBytes(5000)); return f;
};
const sign = (dmg, key, pkg) => spawnSync('bash', [SCRIPT, dmg], { env: { PATH: process.env.PATH, HOME: work, MARU_UPDATE_KEY: key, MARU_SIGN_PKG: pkg }, encoding: 'utf8' });

t('서명 스크립트: 키 파일이 없으면 멈춘다', () => {
  const dmg = mkDmg('nokey', '9.0.0');
  const r = sign(dmg, path.join(work, 'none.pem'), pkgA);
  assert.notStrictEqual(r.status, 0);
  assert.ok(!fs.existsSync(path.join(path.dirname(dmg), 'SHA256SUMS')));
});
t('서명 스크립트: 키 권한이 600보다 넓으면 멈추고 키 내용을 찍지 않는다', () => {
  const dmg = mkDmg('wide', '9.0.0');
  const r = sign(dmg, keyFile(A, 'wide.pem', 0o644), pkgA);
  assert.notStrictEqual(r.status, 0);
  assert.ok(/600/.test(r.stderr) && !(r.stdout + r.stderr).includes('PRIVATE KEY'));
  assert.ok(!fs.existsSync(path.join(path.dirname(dmg), 'SHA256SUMS.sig')));
});
t('서명 스크립트: 공개 키와 맞지 않는 키면 파일을 만들지 않고 실패한다', () => {
  const dmg = mkDmg('mismatch', '9.0.0');
  const r = sign(dmg, keyFile(B, 'b.pem', 0o600), pkgA);
  assert.notStrictEqual(r.status, 0);
  assert.ok(!fs.existsSync(path.join(path.dirname(dmg), 'SHA256SUMS')));
});
t('서명 스크립트: dmg 이름이 틀리면 멈춘다', () => {
  const d = path.join(work, 'badname'); fs.mkdirSync(d);
  const f = path.join(d, 'Other.dmg'); fs.writeFileSync(f, 'x');
  assert.notStrictEqual(sign(f, keyA, pkgA).status, 0);
});

ta('서명 스크립트의 결과를 updater 의 downloadAndVerify 가 받아들인다', async () => {
  const dmg = mkDmg('ok', '9.0.0');
  const dir = path.dirname(dmg);
  const r = sign(dmg, keyA, pkgA);
  assert.strictEqual(r.status, 0, r.stderr);
  const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8');
  assert.ok(/^[0-9a-f]{64} {2}Maru-9\.0\.0-arm64\.dmg\n$/.test(sums));
  assert.ok(/^[A-Za-z0-9+/]{86}==\n$/.test(fs.readFileSync(path.join(dir, 'SHA256SUMS.sig'), 'utf8')));
  const files = { '/dmg': dmg, '/sums': path.join(dir, 'SHA256SUMS'), '/sig': path.join(dir, 'SHA256SUMS.sig') };
  const srv = http.createServer((q, res) => { const f = files[q.url]; if (!f) { res.statusCode = 404; return res.end(); } res.setHeader('content-type', 'application/octet-stream'); res.end(fs.readFileSync(f)); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const info = { _release: { version: '9.0.0', dmgName: 'Maru-9.0.0-arm64.dmg', dmgUrl: base + '/dmg', sumsUrl: base + '/sums', sigUrl: base + '/sig', dmgSize: 0 } };
  const mk = (pkgPath) => U._create({ allowHosts: ['127.0.0.1'], allowHttp: true, pkgPath, tmpDir: work, stateDir: path.join(work, 'state'), trashDir: path.join(work, 'trash') });
  try {
    const got = await mk(pkgA).downloadAndVerify(info, () => {});
    assert.ok(fs.existsSync(got.dmgPath));
    await assert.rejects(mk(pkgFor(B, 'pkg-b.json')).downloadAndVerify(info, () => {}), /서명/);
  } finally { srv.close(); }
});
