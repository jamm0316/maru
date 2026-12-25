'use strict';
// @MX:NOTE diag 시험이 따로 띄우는 자식 프로세스: electron 을 대역으로 바꾸고 main/diag.js 만 읽어 들인 뒤, 앱이 켜지다 난 오류처럼 던진다. 인자: <userData 폴더> <throw|reject>
const Module = require('module');
const path = require('path');
const [dir, mode] = process.argv.slice(2);
const orig = Module._load;
Module._load = function (req) { if (req === 'electron') return { app: { isPackaged: true, getPath: () => dir, getVersion: () => '9.9.9', on: () => {} }, dialog: {}, shell: {} }; return orig.apply(this, arguments); };
require(path.resolve(__dirname, '..', 'main', 'diag.js'));
if (mode === 'throw') throw new ReferenceError("Cannot access 'mcpKnownName' before initialization");
Promise.reject(new Error('Command failed: claude -p 지난번 이야기 이어서'));
