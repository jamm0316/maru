'use strict';
// @MX:NOTE 앱 아이콘과 트레이 아이콘을 만드는 도구
// @MX:SPEC docs/specs/app-shell.md
// 브랜드 그림(앱 아이콘·띠 로고·랜딩 그림)과 메뉴 막대 트레이 아이콘 생성: `npx electron tools/make-icon.js` (Electron 오프스크린 캡처, 외부 다운로드 없음)
//   --tray-only : 트레이 그림만 만든다(브랜드 그림은 건드리지 않음). 앉은 그림 trayTemplate 과 달리는 그림 trayRun0~3Template, 각각 26x18 과 @2x(52x36)
//   그래픽 가속이 없는 컴퓨터(가상 머신)에서는 `--enable-unsafe-swiftshader` 를 붙인다
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

// 마루의 얼굴은 하나다: 폰 화면의 3D 강아지(renderer/mobile/dog3d.js)가 윙크하는 얼굴. 폰 홈 화면 아이콘(mobile R23)과 같은 도안을
// 같은 셰이더로 크게 그린다. 도안의 사본을 두지 않으려고 dog3d.js 를 읽어 카메라와 꼬리 자리만 바꾼다. 트레이 아이콘은 앉은 강아지 도트다.
// 온몸은 PC 화면의 두 발 마루다(아래 BODY_SRC).
const DOG_SRC = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'mobile', 'dog3d.js'), 'utf8');
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error('dog3d.js 에서 「' + from + '」를 찾지 못했다'); return s.replace(from, to); };
const BRAND_BG = ['#FFFAEE', '#FFE0A8']; // 폰 아이콘과 같은 크림색 바탕(위 → 아래)
// 얼굴 도안: 카메라를 당기고(zoom 1.0) 높이 0.2 올린다. 꼬리는 몸 뒤로 보낸다
const FACE_SRC = [['zoom=1.08,cy=.3', 'zoom=1.,cy=.3'], ['.02+(5.4-D)*.125', '.22+(5.4-D)*.125'], ['vec2(0.,cy)', 'vec2(-.02,cy)'], ['vec3(.34,-.84,-.22)', 'vec3(-.2,-.9,-.5)']].reduce((s, [a, b]) => swap(s, a, b), DOG_SRC);
const POSE = { blink: 0, wink: 0, lie: 0, smile: 0, perk: 0, off: 0, hop: 0, br: 0, wag: 0, pawL: 0, pawR: 0, D: 5.4, spin: 0, sq: 1 };
const FACE = { src: FACE_SRC, v: { ...POSE, wink: 1, smile: 1, perk: 0.15 }, hr: [0, -0.08, -0.14] };
// 랜딩의 온몸 그림은 PC 화면의 두 발 마루(renderer/maru3d.js)다: [상태, 덮을 값]
const BODY_SRC = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'maru3d.js'), 'utf8');
const STAND = ['idle', { smile: 1, perk: 0.3 }];
const WORK = ['work', {}];
const NEED = ['need', { smile: 1 }];
const NAP = ['nap', { blink: 1 }];

// 메뉴 막대 아이콘용 격자 18x18. 앉은 강아지(오른쪽을 본다). 직접 찍은 도트다.
// 머리 윗선은 둥글고, 귀는 머리 뒤쪽에서 아래로 늘어지며 목과 사이에 투명 1칸이 있다. 눈 구멍은 한 칸.
const SMALL_GRID = [
  '..................',
  '..........#####...',
  '........###.######',
  '........##.#######',
  '........##.######.',
  '.........#######..',
  '........######....',
  '.......#######....',
  '.......########...',
  '......#########...',
  '......#########...',
  '.....##########...',
  '.....###########..',
  '....############..',
  '....###..#####....',
  '..#####.######....',
  '..................',
  '..................',
];

const toRows = (g) => g.map((r) => r.split('').map((c) => c === '#'));

// 격자를 (배율 k) 정수 칸으로 BGRA 비트맵에 찍는다. bg 가 null 이면 투명.
function bitmap(w, h, bg) {
  const buf = Buffer.alloc(w * h * 4);
  if (bg) for (let i = 0; i < w * h; i++) { buf[i * 4] = bg[2]; buf[i * 4 + 1] = bg[1]; buf[i * 4 + 2] = bg[0]; buf[i * 4 + 3] = 255; }
  return buf;
}
function stamp(buf, w, rows, k, ox, oy, rgb) {
  rows.forEach((r, y) => r.forEach((on, x) => {
    if (!on) return;
    for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
      const i = ((oy + y * k + dy) * w + (ox + x * k + dx)) * 4;
      buf[i] = rgb[2]; buf[i + 1] = rgb[1]; buf[i + 2] = rgb[0]; buf[i + 3] = 255;
    }
  }));
}
const png = (buf, w, h) => nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG();

// 달리는 강아지 4장. 가로 26칸. 바닥 줄은 15번째 줄이고, 다리를 모은 셋째 장만 한 칸 떠 있다.
// 각 장은 [위에서 띄울 줄 수, 줄 목록]이다. 줄 끝의 빈칸은 적지 않는다.
const TRAY_W = 26, TRAY_H = 18;
const RUN_GRIDS = [
  [4, [
    '...................##',
    '.#................######',
    '..#...............########',
    '...##.............########',
    '....###############.###',
    '....################',
    '....################',
    '....###############',
    '...####.........####',
    '..###.............###',
    '.##.................###',
    '#.....................##',
  ]],
  [4, [
    '...................##',
    '..#...............######',
    '..#...............########',
    '...##.............########',
    '....###############.###',
    '....################',
    '....################',
    '....###############',
    '....####.......####',
    '...###..........####',
    '..###.............###',
    '..#................##',
  ]],
  [3, [
    '...................##',
    '..#...............######',
    '..#...............########',
    '...#..............########',
    '....###############.###',
    '....################',
    '....################',
    '....###############',
    '.....####.....####',
    '......####...####',
    '.......###..###',
    '........##.##',
  ]],
  [4, [
    '...................##',
    '...#..............######',
    '..#...............########',
    '...##.............########',
    '....###############.###',
    '....################',
    '....################',
    '....###############',
    '....####.......####',
    '.....###......####',
    '......###....###',
    '.......##...##',
  ]],
];
// 격자를 가로 TRAY_W, 세로 TRAY_H 칸의 판 위에 (x, y)만큼 띄워 놓는다. 판을 넘으면 그림이 잘리므로 멈춘다.
function onBoard(lines, x, y) {
  if (y + lines.length > TRAY_H || lines.some((l) => x + l.length > TRAY_W)) throw new Error('트레이 그림이 판을 넘는다');
  const rows = [];
  for (let j = 0; j < TRAY_H; j++) {
    const l = lines[j - y] || '';
    rows.push(Array.from({ length: TRAY_W }, (_, i) => l[i - x] === '#'));
  }
  return rows;
}
// 앉은 그림은 18칸 격자를 판 가운데(왼쪽 4칸 띄움)에 놓는다. 달리는 그림과 폭이 같아야 메뉴 막대의 옆 아이콘이 밀리지 않는다.
const TRAY_FRAMES = { trayTemplate: onBoard(SMALL_GRID, 4, 0) };
RUN_GRIDS.forEach(([y, lines], i) => { TRAY_FRAMES['trayRun' + i + 'Template'] = onBoard(lines, 0, y); });

// 트레이: 검정 + 투명. 격자에서 직접 찍는다(@1x 는 칸마다 1x1, @2x 는 2x2).
function trayPng(rows, k) {
  const w = TRAY_W * k, h = TRAY_H * k, buf = bitmap(w, h, null);
  stamp(buf, w, rows, k, 0, 0, [0, 0, 0]);
  return png(buf, w, h);
}

// 3D 강아지 한 장. 두 배로 그려 줄인다(셰이더에는 가장자리 다듬기가 없다). bg 가 있으면 비치지 않게 채운다(여백·둥근 모서리·테두리 없음; macOS 가 자기 마스크를 씌운다).
async function dogShot(win, pose, size, { bg = null } = {}) {
  const url = await win.webContents.executeJavaScript(`(() => {
    const module = undefined; const cv = document.createElement('canvas'); const px = ${size * 2};
    (0, eval)(${JSON.stringify(pose.src)});
    const d = new MaruDog3D.Dog3D(cv, px); if (!d.ok) return '';
    const G = d.g; const u = d.u; const v = ${JSON.stringify(pose.v)};
    for (const k in v) G.uniform1f(u[k], v[k]);
    G.uniform3f(u.hr, ${pose.hr.join(',')}); G.uniform2f(u.look, ${(pose.look || [0, 0]).join(',')}); G.clear(G.COLOR_BUFFER_BIT); G.drawArrays(G.TRIANGLES, 0, 3);
    const o = document.createElement('canvas'); o.width = o.height = ${size}; const c = o.getContext('2d'); c.imageSmoothingQuality = 'high';
    const bg = ${JSON.stringify(bg)};
    if (bg) { const g = c.createLinearGradient(0, 0, 0, ${size}); g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]); c.fillStyle = g; c.fillRect(0, 0, ${size}, ${size}); }
    c.drawImage(cv, 0, 0, ${size}, ${size});
    G.getExtension('WEBGL_lose_context').loseContext();
    return o.toDataURL('image/png');
  })()`);
  return bytesOf(url);
}
function bytesOf(url) {
  if (!url) throw new Error('3D 그림을 그리지 못했다(WebGL 없음). --enable-unsafe-swiftshader 를 붙여 다시 돌린다');
  return Buffer.from(url.split(',')[1], 'base64');
}
/* global document */
// 창 안에서 돈다: 캔버스를 type 형식의 data 주소로. crop 이면 투명한 가장자리를 잘라 낸다
function cropped(o, type, crop) {
  if (!crop) return o.toDataURL(type, 0.92);
  const S = o.width; const a = o.getContext('2d').getImageData(0, 0, S, S).data; let x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (a[(y * S + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const p = document.createElement('canvas'); p.width = x1 - x0 + 1; p.height = y1 - y0 + 1; p.getContext('2d').drawImage(o, -x0, -y0);
  return p.toDataURL(type, 0.92);
}
// 두 발 마루의 온몸 한 장
async function bodyShot(win, [state, more], size, { type = 'image/png', crop = false } = {}) {
  await win.webContents.executeJavaScript('if (!window.MaruBody) {' + BODY_SRC + '};0');
  return bytesOf(await win.webContents.executeJavaScript(`(() => { const o = document.createElement('canvas'); o.width = o.height = ${size};
    return MaruBody.shoot(o, 'golden', false, ${JSON.stringify(state)}, ${JSON.stringify(more)}) ? (${cropped})(o, ${JSON.stringify(type)}, ${crop}) : ''; })()`));
}

// icns 는 머리 8바이트(형식, 전체 길이) 뒤에 크기별 PNG 를 이어 붙인 묶음이다. iconutil 없이 만들어 어느 컴퓨터에서나 같다.
const ICNS = [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]];
function icnsOf(img) {
  const parts = ICNS.map(([type, px]) => {
    const data = shrink(img, px); const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1'); head.writeUInt32BE(data.length + 8, 4); return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8); head.write('icns', 0, 'latin1'); head.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}
const shrink = (img, px) => (px === 1024 ? img : img.resize({ width: px, height: px, quality: 'best' })).toPNG();

// 링크를 붙였을 때 보이는 그림(1200x630)
const ogHtml = (dog) => `<body style="margin:0;width:1200px;height:630px;overflow:hidden;background:radial-gradient(circle at 78% 62%,#3a2470 0,#150f26 38%,#0A0A0B 70%);color:#F2F2F3;font-family:Inter,-apple-system,'SF Pro Display','Helvetica Neue',Arial,sans-serif">
<div style="position:absolute;left:80px;top:170px;font-weight:700;font-size:44px">Maru</div>
<div style="position:absolute;left:80px;top:244px;font-weight:700;font-size:74px;line-height:1.08;letter-spacing:-3px">Many agents.<br><span style="color:#C4B5FD">One conversation.</span></div>
<img src="data:image/png;base64,${dog.toString('base64')}" style="position:absolute;right:30px;bottom:0;height:480px"></body>`;

async function brand() {
  const build = path.join(__dirname, '..', 'build'); const site = path.join(__dirname, '..', '..', 'site', 'assets');
  const win = new BrowserWindow({ show: false, width: 1200, height: 630, useContentSize: true, frame: false, webPreferences: { offscreen: true, sandbox: true } });
  await win.loadURL('data:text/html,<body></body>');
  const big = await dogShot(win, FACE, 1024, { bg: BRAND_BG }); const img = nativeImage.createFromBuffer(big);
  fs.writeFileSync(path.join(build, 'icon.png'), big);
  fs.writeFileSync(path.join(build, 'icon.icns'), icnsOf(img));
  fs.writeFileSync(path.join(__dirname, '..', 'renderer', 'brand.png'), shrink(img, 96));
  if (fs.existsSync(site)) {
    for (const [name, px] of [['logo.png', 120], ['favicon.png', 64], ['apple-touch-icon.png', 180]]) fs.writeFileSync(path.join(site, name), shrink(img, px));
    for (const [name, pose, px] of [['maru-stand', STAND, 720], ['maru-work', WORK, 360], ['maru-need', NEED, 480]]) fs.writeFileSync(path.join(site, name + '.webp'), await bodyShot(win, pose, px, { type: 'image/webp' }));
    fs.writeFileSync(path.join(site, 'maru-nap.webp'), await bodyShot(win, NAP, 300, { type: 'image/webp', crop: true }));
    await win.loadURL('data:text/html,' + encodeURIComponent(ogHtml(await bodyShot(win, STAND, 700, { crop: true }))));
    await new Promise((r) => setTimeout(r, 600));
    fs.writeFileSync(path.join(site, 'og.png'), (await win.webContents.capturePage({ x: 0, y: 0, width: 1200, height: 630 })).toPNG());
  }
  win.close();
}

app.on('window-all-closed', () => {}); // 창을 닫아도 트레이 그림까지 만든 뒤에 끝낸다
app.whenReady().then(async () => {
  const out = path.join(__dirname, '..', 'build');
  if (!process.argv.includes('--tray-only')) {
    await brand();
  }
  for (const [name, rows] of Object.entries(TRAY_FRAMES)) {
    fs.writeFileSync(path.join(out, name + '.png'), trayPng(rows, 1));
    fs.writeFileSync(path.join(out, name + '@2x.png'), trayPng(rows, 2));
  }
  app.exit(0);
}).catch((e) => { console.error(e.message); app.exit(1); });
