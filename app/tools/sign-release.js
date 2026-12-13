'use strict';
// @MX:NOTE 릴리스 dmg 에 SHA256SUMS 와 SHA256SUMS.sig 를 만든다(앱 안 업데이트 검증용)
// @MX:SPEC docs/specs/app-shell.md
// 릴리스 dmg 의 SHA256SUMS 와 SHA256SUMS.sig 를 만든다. 쓰기: node tools/sign-release.js <dmg 경로>
// - 개인 키 경로는 환경 변수 MARU_UPDATE_KEY (기본 ~/.maru-release/update-signing-key.pem). 키 내용은 어디에도 찍지 않는다.
// - 키 파일이 없거나 권한이 600보다 넓으면 멈춘다.
// - 만든 서명은 package.json 의 maru.updatePublicKey 로 다시 검증하고, 맞지 않으면 파일을 지우고 실패한다.
// - MARU_SIGN_PKG 는 package.json 대신 읽을 파일(시험용)이다.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function fail(msg) { process.stderr.write('sign-release: ' + msg + '\n'); process.exit(1); }

function publicKeyFromPkg(pkgPath) {
  let pj;
  try { pj = JSON.parse(fs.readFileSync(pkgPath, 'utf8')); } catch { return fail('package.json 을 읽을 수 없습니다: ' + pkgPath); }
  const b64 = pj && pj.maru && pj.maru.updatePublicKey;
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(b64.trim())) return fail('package.json 의 maru.updatePublicKey 꼴이 올바르지 않습니다');
  const raw = Buffer.from(b64.trim(), 'base64');
  if (raw.length !== 32) return fail('maru.updatePublicKey 는 32바이트여야 합니다');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
}

function loadPrivateKey(keyPath) {
  let st;
  try { st = fs.statSync(keyPath); } catch { return fail('개인 키 파일이 없습니다: ' + keyPath); }
  if (!st.isFile()) return fail('개인 키 경로가 파일이 아닙니다: ' + keyPath);
  if ((st.mode & 0o077) !== 0) return fail('개인 키 권한이 600보다 넓습니다. chmod 600 으로 줄이세요: ' + keyPath);
  try { return crypto.createPrivateKey(fs.readFileSync(keyPath)); } catch { return fail('개인 키를 읽을 수 없습니다(PKCS8 PEM 이어야 합니다)'); }
}

function sha256File(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

function main() {
  const dmg = process.argv[2];
  if (!dmg) return fail('쓰기: sign-release.sh <dmg 경로>');
  const name = path.basename(dmg);
  if (!/^Maru-\d+\.\d+\.\d+-arm64\.dmg$/.test(name)) return fail('dmg 이름이 Maru-<버전>-arm64.dmg 꼴이 아닙니다: ' + name);
  if (!fs.existsSync(dmg) || !fs.statSync(dmg).isFile()) return fail('dmg 파일이 없습니다: ' + dmg);
  const keyPath = process.env.MARU_UPDATE_KEY || path.join(os.homedir(), '.maru-release', 'update-signing-key.pem');
  const pubKey = publicKeyFromPkg(process.env.MARU_SIGN_PKG || path.join(__dirname, '..', 'package.json'));
  const priv = loadPrivateKey(keyPath);

  const sums = Buffer.from(sha256File(dmg) + '  ' + name + '\n', 'utf8');
  const sig = crypto.sign(null, sums, priv);
  if (sig.length !== 64 || !crypto.verify(null, sums, pubKey, sig)) return fail('서명이 package.json 의 공개 키와 맞지 않습니다. 파일을 만들지 않았습니다');

  const dir = path.dirname(path.resolve(dmg));
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), sums);
  fs.writeFileSync(path.join(dir, 'SHA256SUMS.sig'), sig.toString('base64') + '\n');
  process.stdout.write('만들었습니다: ' + path.join(dir, 'SHA256SUMS') + ', ' + path.join(dir, 'SHA256SUMS.sig') + '\n');
}

main();
