'use strict';
// @MX:NOTE 앱 아이콘과 트레이 아이콘을 만드는 도구
// @MX:SPEC docs/specs/app-shell.md
// 앱 아이콘(1024px PNG)과 메뉴 막대 트레이 아이콘 생성: `npx electron tools/make-icon.js` (Electron 오프스크린 캡처, 외부 다운로드 없음)
//   --tray-only : 트레이 그림만 만든다(앱 아이콘 icon.png 는 건드리지 않음). 앉은 그림 trayTemplate 과 달리는 그림 trayRun0~3Template, 각각 26x18 과 @2x(52x36)
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

// 앱 아이콘은 살짝 옆에서 본 골든 강아지 얼굴이다(세션 목록의 얼굴과 다른 그림). 트레이 아이콘은 앉은 강아지 도트다. 헤더·랜딩의 동심원 로고(lib.js 의 LOGO)와 별개다.

// 앱 아이콘의 도안은 이 파일 안에 있다. 색은 앱 화면과 같은 원본을 읽어 쓴다(사본을 두지 않는다).
//   색: renderer/style.css 의 :root 변수(--dog-gold, --dog-white, --dog-ink, --bg, --shade, --dog-bg-golden)
const rendererDir = path.join(__dirname, '..', 'renderer');
const cssVars = {};
for (const m of fs.readFileSync(path.join(rendererDir, 'style.css'), 'utf8').matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})\b/g)) if (!(m[1] in cssVars)) cssVars[m[1]] = m[2];
const cv = (k) => { if (!cssVars[k]) throw new Error('색 변수 --' + k + ' 를 찾지 못했다'); return cssVars[k]; };
const FACE_BG = cv('dog-bg-golden'), FACE_INK = cv('dog-ink'), FACE_GOLD = cv('dog-gold'), FACE_DARK = cv('bg'), FACE_WHITE = cv('dog-white'), FACE_SHADE = cv('shade');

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

// 앱 아이콘: 1024 정사각형 전체를 얼굴 바탕색(--dog-bg-golden)으로 꽉 채운다(여백·둥근 모서리·테두리 없음; macOS 가 자기 마스크를 씌운다).
// 앱 아이콘의 도안이다. 100 칸 좌표로 그리고 1024 로 키운다. 살짝 옆에서 본 얼굴이 오른쪽 아래 모서리를 채우고 가장자리에서 잘린다.
// 작업 공간 목록의 얼굴(index.html 의 dog-golden)과 다른 그림이다. 색만 style.css 의 변수에서 가져온다.
const ICON_OL = 2.4;
const ICON_EAR_R = 'M91 37C103 35 114 50 112 70C110 84 100 87 95 79C91 67 89 51 91 37Z';
const ICON_HEAD = 'M24 108C16 84 22 52 44 36C62 24 88 26 102 44C112 58 112 84 108 108Z';
const ICON_EAR_L = 'M36 38C22 36 10 50 12 72C14 86 24 90 30 82C36 70 40 52 36 38Z';
const ICON_SNOUT = 'M34 84C34 70 46 64 58 66C70 68 78 78 76 92C74 102 64 108 52 108C40 108 34 98 34 84Z';
const ICON_MOUTH = 'M50 82V90M50 90C46 95 40 95 37 91M50 90C54 96 61 96 65 91';
// 귀는 금색 위에 어두운 색을, 주둥이는 금색 위에 흰색을 겹쳐 만든다
const iconPart = (d, over, op) => `<path d="${d}" fill="${FACE_GOLD}"/><path d="${d}" fill="${over}" fill-opacity="${op}"/><path d="${d}" fill="none" stroke="${FACE_INK}" stroke-width="${ICON_OL}" stroke-linejoin="round"/>`;
const appIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100">
<rect width="100" height="100" fill="${FACE_BG}"/>
<path d="${ICON_HEAD}" fill="${FACE_GOLD}" stroke="${FACE_INK}" stroke-width="${ICON_OL}" stroke-linejoin="round"/>
${iconPart(ICON_EAR_L, FACE_SHADE, 0.22)}
${iconPart(ICON_EAR_R, FACE_SHADE, 0.22)}
${iconPart(ICON_SNOUT, FACE_WHITE, 0.4)}
<ellipse cx="50" cy="76" rx="7.5" ry="5.6" fill="${FACE_DARK}"/>
<path d="${ICON_MOUTH}" fill="none" stroke="${FACE_DARK}" stroke-width="2.2" stroke-linecap="round"/>
<ellipse cx="45" cy="54" rx="4.6" ry="6.2" fill="${FACE_DARK}"/><circle cx="46.6" cy="51.4" r="1.5" fill="${FACE_WHITE}"/>
<ellipse cx="76" cy="52" rx="5.2" ry="6.8" fill="${FACE_DARK}"/><circle cx="77.8" cy="49.2" r="1.7" fill="${FACE_WHITE}"/>
</svg>`;

// icon.png -> icon.icns: sips 로 1024 그림을 크기별 PNG 로 줄이고 iconutil 로 묶는다(macOS 기본 도구). 도구가 없으면 기존 icns 를 그대로 둔다.
function makeIcns(png1024, icns) {
  const { execFileSync } = require('child_process'); const os = require('os');
  const set = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-icon-')) + '/icon.iconset';
  try {
    fs.mkdirSync(set);
    for (const [n, px] of [['16x16', 16], ['16x16@2x', 32], ['32x32', 32], ['32x32@2x', 64], ['128x128', 128], ['128x128@2x', 256], ['256x256', 256], ['256x256@2x', 512], ['512x512', 512], ['512x512@2x', 1024]]) {
      const dst = path.join(set, 'icon_' + n + '.png');
      execFileSync('/usr/bin/sips', ['-z', String(px), String(px), png1024, '--out', dst], { stdio: 'ignore' });
    }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', set, '-o', icns], { stdio: 'ignore' });
    console.log('icns regenerated');
  } catch (e) { console.log('icns NOT regenerated (' + e.message.split('\n')[0] + '); kept the old icon.icns'); }
  finally { fs.rmSync(path.dirname(set), { recursive: true, force: true }); }
}

async function render(svg, size, transparent, bg) {
  const win = new BrowserWindow({ show: false, width: size, height: size, useContentSize: true, transparent: !!transparent, frame: false, webPreferences: { offscreen: true, sandbox: true } });
  await win.loadURL('data:text/html,' + encodeURIComponent('<body style="margin:0;background:' + (bg || 'transparent') + ';overflow:hidden">' + svg + '</body>'));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  win.close();
  return img;
}

app.whenReady().then(async () => {
  const out = path.join(__dirname, '..', 'build');
  if (!process.argv.includes('--tray-only')) {
    fs.writeFileSync(path.join(out, 'icon.png'), (await render(appIconSvg, 1024, false, FACE_BG)).toPNG());
    makeIcns(path.join(out, 'icon.png'), path.join(out, 'icon.icns'));
  }
  for (const [name, rows] of Object.entries(TRAY_FRAMES)) {
    fs.writeFileSync(path.join(out, name + '.png'), trayPng(rows, 1));
    fs.writeFileSync(path.join(out, name + '@2x.png'), trayPng(rows, 2));
  }
  app.exit(0);
});
