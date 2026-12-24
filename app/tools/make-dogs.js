'use strict';
// @MX:NOTE 강아지 그림 파일을 만드는 도구: 작업 공간 얼굴 5장과 WebGL 을 못 쓸 때의 선 모습(골든의 선 모습은 maru-stand.png)
// @MX:SPEC docs/specs/app-shell.md
// `npx electron tools/make-dogs.js` 로 renderer/dogs/*.png 를 다시 만든다. renderer/maru3d.js 의 모양을 고친 뒤에 돌린다(그림과 움직이는 강아지가 같은 원본을 쓴다)
//   그래픽 가속이 없는 컴퓨터(가상 머신)에서는 `--enable-unsafe-swiftshader` 를 붙인다
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'renderer');
const { BREEDS } = require('../renderer/maru3d.js');
const JOBS = [...BREEDS.map((b) => ['face-' + b, b, true, 192]), ...BREEDS.filter((b) => b !== 'golden').map((b) => ['stand-' + b, b, false, 256])]; // 얼굴 192px: 환영 화면 96px 의 두 배

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html,<body></body>');
  await win.webContents.executeJavaScript(fs.readFileSync(path.join(DIR, 'maru3d.js'), 'utf8') + ';0');
  fs.mkdirSync(path.join(DIR, 'dogs'), { recursive: true });
  for (const [name, breed, face, size] of JOBS) {
    const url = await win.webContents.executeJavaScript(`(() => { const c = document.createElement('canvas'); c.width = c.height = ${size}; return MaruBody.shoot(c, '${breed}', ${face}) ? c.toDataURL() : ''; })()`);
    if (!url) throw new Error(name + ': WebGL 로 그리지 못했다');
    fs.writeFileSync(path.join(DIR, 'dogs', name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
