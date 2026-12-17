'use strict';
// @MX:NOTE main-load 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 빈 대역으로 바꾸고 main.js 를 불러온다.
// 순환 require 때 맨 위 module.exports 가 아직 초기화되지 않은 const 를 읽으면(TDZ) 앱이 켜지자마자 죽는다(1.9.4). 그런 오류를 여기서 잡는다.
const Module = require('module');
const path = require('path');
const orig = Module._load;
const deep = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? () => deep() : deep()),
  apply: () => deep(), construct: () => deep(),
});
Module._load = function (req) { if (req === 'electron' || req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const appDir = path.resolve(__dirname, '..');
try { require(path.join(appDir, require(path.join(appDir, 'package.json')).main)); process.stdout.write('LOADED\n'); process.exit(0); }
catch (e) { process.stdout.write('ERR ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)) + '\n'); process.exit(1); }
