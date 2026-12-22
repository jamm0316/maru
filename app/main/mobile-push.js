'use strict';
// @MX:NOTE 폰 웹 푸시(docs/specs/mobile.md 1c). 바깥 꾸러미 없이 node crypto 로 VAPID(RFC 8292)와 aes128gcm 암호화(RFC 8291)를 한다.
// @MX:SPEC docs/specs/mobile.md
// 맥은 밖으로 나가는 HTTPS 만 쓴다(애플·구글·모질라 푸시 서버). 받는 문은 열지 않는다. 내용은 폰 브라우저만 풀 수 있게 암호화된다.
const crypto = require('crypto');
const https = require('https');

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// VAPID 열쇠 한 쌍. 비밀 열쇠는 맥의 data/mobile.json(0600)에만 둔다. 공개 열쇠는 폰이 구독할 때 쓴다
function vapidNew() {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const pub = e.getPublicKey(); const d = e.getPrivateKey();
  return { d: b64u(Buffer.concat([Buffer.alloc(32 - d.length), d])), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) };
}
function vapidOk(v) { return !!v && typeof v === 'object' && [v.d, v.x, v.y].every((s) => typeof s === 'string' && /^[A-Za-z0-9_-]{40,50}$/.test(s)); }
function vapidPublic(v) { return b64u(Buffer.concat([Buffer.from([4]), unb64u(v.x), unb64u(v.y)])); }
// 푸시 서버에 보일 서명(JWT, ES256). aud 는 구독 주소의 출처, 12시간 유효
function vapidAuth(v, endpoint, subject, now) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor((now || Date.now()) / 1000) + 12 * 3600, sub: subject }));
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: v.d, x: v.x, y: v.y }, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapidPublic(v)}`;
}
// RFC 8291: 폰의 공개 열쇠(p256dh)와 auth 로 한 레코드짜리 aes128gcm 본문을 만든다. salt·asKey 는 시험에서만 넘긴다
function encrypt(sub, payload, salt, asKey) {
  const ua = unb64u(sub.keys.p256dh); const auth = unb64u(sub.keys.auth);
  if (ua.length !== 65 || auth.length !== 16) throw new Error('bad-sub');
  const ecdh = crypto.createECDH('prime256v1');
  if (asKey) ecdh.setPrivateKey(asKey); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(ua);
  const ikm = hmac(hmac(auth, secret), Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub, Buffer.from([1])]));
  const s = salt || crypto.randomBytes(16);
  const prk = hmac(s, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([s, rs, Buffer.from([asPub.length]), asPub, ct]);
}
// 보내기. 답: { ok, gone }(gone 이면 구독이 끝났으니 지운다)
function send(sub, payload, v, subject) {
  return new Promise((resolve) => {
    let body; let auth;
    try { body = encrypt(sub, payload); auth = vapidAuth(v, sub.endpoint, subject); } catch { resolve({ ok: false, gone: true }); return; }
    const u = new URL(sub.endpoint);
    const req = https.request({ method: 'POST', hostname: u.hostname, path: u.pathname + u.search, timeout: 10000, headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': body.length, TTL: '3600', Urgency: 'high', Authorization: auth } }, (res) => {
      res.resume(); const c = res.statusCode || 0;
      resolve({ ok: c >= 200 && c < 300, gone: c === 404 || c === 410 });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve({ ok: false, gone: false }));
    req.end(body);
  });
}
module.exports = { vapidNew, vapidOk, vapidPublic, vapidAuth, encrypt, send, b64u, unb64u };
