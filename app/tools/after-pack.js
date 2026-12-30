'use strict';
// @MX:NOTE 패키징 뒤 디버그 심볼을 빼고 번들을 서명하는 빌드 훅
// @MX:SPEC docs/specs/app-shell.md
// 패키징 후: (1) app.asar.unpacked 의 모든 *.node 와 spawn-helper에서 디버그 심볼을 제거(strip -S)해 빌드 경로 문자열을 없애고 개별 재서명한다.
// (2) 마지막에 번들 전체를 서명한다(--deep, 하드닝 런타임 없음). 신원은 MARU_SIGN_IDENTITY(인증서 이름)이고 없으면 ad-hoc 이다(tools/sign-identity.js). mac.identity=null 이면 electron-builder 가 서명을 건너뛰고
//     afterSign 훅도 실행하지 않으므로(macPackager: "skipping afterSign hook as no signing occurred") 서명은 afterPack 의 맨 끝에서 한다.
// (3) 게이트: codesign --verify --deep --strict 가 통과하지 않으면 빌드를 실패시킨다.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { signIdentity, isAdhoc, HELPER_ID } = require('./sign-identity');
const { stripDev } = require('./strip-dev');
const STRIP = ['/Library/Developer/CommandLineTools/usr/bin/strip', '/usr/bin/strip'].find((p) => fs.existsSync(p));

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.node') || e.name === 'spawn-helper') out.push(p);
  }
  return out;
}

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName === 'win32') { // 윈도우(platform R4): 맥 서명·strip 은 하지 않고 payload/VERSION 만 쓴다(관리형 홈의 마커와 비교한다)
    const wdir = path.join(ctx.appOutDir, 'resources', 'payload');
    fs.mkdirSync(wdir, { recursive: true });
    fs.writeFileSync(path.join(wdir, 'VERSION'), require('../package.json').version + '\n');
    for (const n of ['CLAUDE.md', 'CLAUDE.en.md']) { const f = path.join(wdir, n); fs.writeFileSync(f, stripDev(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))); } // 맥과 같이 개발용 지침 구역을 뺀다(윈도우 체크아웃의 CRLF 는 LF 로)
    if (!fs.existsSync(path.join(wdir, 'win', 'jq.exe'))) throw new Error('payload/win/jq.exe 가 없음(tools/win-prep.js 를 먼저)'); // 훅이 jq 를 쓴다(platform R9)
    return;
  }
  if (!STRIP) throw new Error('strip 을 찾을 수 없음');
  const bundle = path.join(ctx.appOutDir, 'Maru.app');
  // payload/VERSION: 앱 버전(관리형 홈의 마커와 비교한다). 서명 전에 쓴다.
  const pdir = path.join(bundle, 'Contents', 'Resources', 'payload');
  fs.mkdirSync(pdir, { recursive: true });
  fs.writeFileSync(path.join(pdir, 'VERSION'), require('../package.json').version + '\n');
  // 마루 개발용 지침 구역을 배포본의 CLAUDE.md 에서 뺀다(서명 전)
  for (const n of ['CLAUDE.md', 'CLAUDE.en.md']) { const f = path.join(pdir, n); fs.writeFileSync(f, stripDev(fs.readFileSync(f, 'utf8'))); }
  const unpacked = path.join(bundle, 'Contents', 'Resources', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) {
    for (const f of walk(unpacked, [])) {
      execFileSync(STRIP, ['-S', f], { stdio: 'inherit' });
      console.log('  • stripped', path.relative(unpacked, f));
    }
  }
  // 서명 신원: 인증서 이름이 있으면 그 인증서로, 없으면 ad-hoc 으로 서명한다. 이름이 있는데 키체인에 없으면 codesign 이 실패하고 빌드가 멈춘다
  const id = signIdentity(process.env.MARU_SIGN_IDENTITY);
  // 캘린더 도우미(Resources/native/maru-cal): 번들 서명 전에 따로 서명한다(번들 서명은 Resources 안 실행 파일을 따로 서명하지 않는다).
  // 식별자를 고정한다: 정하지 않으면 codesign 이 파일 지문에서 식별자를 만들어 빌드마다 지정 요구 조건이 달라진다
  const helper = path.join(bundle, 'Contents', 'Resources', 'native', 'maru-cal');
  if (fs.existsSync(helper)) execFileSync('/usr/bin/codesign', ['--force', '--sign', id, '--identifier', HELPER_ID, '--timestamp=none', helper], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', id, '--timestamp=none', bundle], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' }); // 실패하면 예외 -> 빌드 실패
  console.log('  • ' + (isAdhoc(id) ? 'ad-hoc signed' : 'signed with the configured identity') + ' and verified', bundle);
};
