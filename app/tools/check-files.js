'use strict';
// @MX:NOTE 앱 묶음(app.asar)에 넣기로 한 파일만 들어갔는지 보는 빌드 게이트
// @MX:SPEC docs/specs/platform.md
// 앱 묶음(app.asar)에 넣기로 한 파일만 들어갔는지 본다(platform R4). 시험·도구 같은 개발용 파일이나 다른 운영체제의 node-pty 판이 있으면 빌드를 실패시킨다.
// electron-builder 는 mac.files·win.files 에 빼기 규칙만 두면 모든 파일을 넣는다. 그래서 files 는 공통 목록 하나만 쓴다.
const path = require('path');

// 묶음에 있으면 안 되는 파일. list 는 asar 안 경로들, files 는 package.json 의 build.files
function strayFiles(list, files, platform) {
  const keep = new Set(files.filter((f) => !f.startsWith('!')).map((f) => f.split('/')[0]).concat('node_modules'));
  return list.map((f) => f.replace(/\\/g, '/').replace(/^\//, '')).filter((f) => {
    if (!keep.has(f.split('/')[0])) return true;
    const m = f.match(/node_modules\/node-pty\/prebuilds\/([^/]+)/);
    return !!m && (!m[1].startsWith(platform + '-') || m[1] === 'darwin-x64');
  });
}

function checkAsar(asarFile, platform) {
  const pkg = require('../package.json');
  return strayFiles(require('@electron/asar').listPackage(asarFile), pkg.build.files, platform);
}
module.exports = { strayFiles, checkAsar };

if (require.main === module) {
  const bad = checkAsar(path.resolve(process.argv[2]), process.argv[3]);
  if (bad.length) { console.error('bundle check FAILED: unexpected files in app.asar:\n  ' + bad.slice(0, 20).join('\n  ')); process.exit(1); }
  console.log('app.asar file list OK');
}
