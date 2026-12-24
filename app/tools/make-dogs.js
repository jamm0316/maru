'use strict';
// @MX:NOTE 강아지 그림 파일을 만드는 도구: 작업 공간 얼굴 5장과 WebGL 을 못 쓸 때의 선 모습(골든의 선 모습은 maru-stand.png)
// @MX:SPEC docs/specs/app-shell.md
// 마루(골든)의 얼굴은 앱 아이콘 그림(build/icon.png)을 그대로 줄인 것이고, 친구들은 같은 눈·표정·구도로 그린다(사용자 결정 2026-12-24). 아이콘을 바꾸면 tools/make-icon.js 다음에 이것을 돌린다
// `npx electron tools/make-dogs.js` 로 renderer/dogs/*.png 를 다시 만든다. renderer/maru3d.js 의 모양을 고친 뒤에 돌린다(그림과 움직이는 강아지가 같은 원본을 쓴다)
//   그래픽 가속이 없는 컴퓨터(가상 머신)에서는 `--enable-unsafe-swiftshader` 를 붙인다
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'renderer');
const { BREEDS } = require('../renderer/maru3d.js');
const FACE_PX = 192; // 환영 화면 96px 의 두 배
const BG = { poodle: ['#FBF8EE', '#DBCFAE'], maltese: ['#FDF1F5', '#EDB9CB'], corgi: ['#EFF9FB', '#A6D3DE'], beagle: ['#F3F0FD', '#BBAEE3'] }; // 아이콘처럼 위가 밝은 바탕(위 → 아래)
const FRIENDS = BREEDS.filter((b) => b !== 'golden');
const JOBS = [...FRIENDS.map((b) => ['face-' + b, b, true, FACE_PX]), ...FRIENDS.map((b) => ['stand-' + b, b, false, 256])];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html,<body></body>');
  await win.webContents.executeJavaScript(fs.readFileSync(path.join(DIR, 'maru3d.js'), 'utf8') + ';0');
  fs.mkdirSync(path.join(DIR, 'dogs'), { recursive: true });
  fs.writeFileSync(path.join(DIR, 'dogs', 'face-golden.png'), nativeImage.createFromPath(path.join(DIR, '..', 'build', 'icon.png')).resize({ width: FACE_PX, height: FACE_PX, quality: 'best' }).toPNG());
  for (const [name, breed, face, size] of JOBS) {
    const url = await win.webContents.executeJavaScript(`(() => { const c = document.createElement('canvas'); c.width = c.height = ${size}; const bg = ${JSON.stringify(face ? BG[breed] : null)}; if (bg) { const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, ${size}); g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]); x.fillStyle = g; x.fillRect(0, 0, ${size}, ${size}); } return MaruBody.shoot(c, '${breed}', ${face}) ? c.toDataURL() : ''; })()`);
    if (!url) throw new Error(name + ': WebGL 로 그리지 못했다');
    fs.writeFileSync(path.join(DIR, 'dogs', name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
