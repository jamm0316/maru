'use strict';
// @MX:NOTE 앱 아이콘과 트레이 아이콘을 만드는 도구
// @MX:SPEC docs/specs/app-shell.md
// 앱 아이콘(1024px PNG)과 메뉴 막대 트레이 아이콘 생성: `npx electron tools/make-icon.js` (Electron 오프스크린 캡처, 외부 다운로드 없음)
//   --tray-only : build/trayTemplate.png(18x18)·trayTemplate@2x.png(36x36)만 만든다(앱 아이콘 icon.png 는 건드리지 않음)
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

// 앱 아이콘은 세션 목록의 골든 강아지 얼굴이다. 트레이 아이콘은 앉은 강아지 도트다. 헤더·랜딩의 동심원 로고(lib.js 의 LOGO)와 별개다.

// 앱 아이콘의 얼굴 그림과 색은 앱 화면과 같은 원본을 읽어 쓴다(사본을 두지 않는다).
//   얼굴 그림: renderer/index.html 의 <symbol id="dog-golden"> (몸통 경로 한 줄만 뺀다)
//   색: renderer/style.css 의 :root 변수(--dog-gold, --dog-white, --dog-ink, --bg, --shade, --dog-bg-golden)
const rendererDir = path.join(__dirname, '..', 'renderer');
const cssVars = {};
for (const m of fs.readFileSync(path.join(rendererDir, 'style.css'), 'utf8').matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})\b/g)) if (!(m[1] in cssVars)) cssVars[m[1]] = m[2];
const faceSymbol = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8').match(/<symbol id="dog-golden"[^>]*>([\s\S]*?)<\/symbol>/);
if (!faceSymbol) throw new Error('index.html 에서 dog-golden 그림을 찾지 못했다');
const faceInner = faceSymbol[1].split('\n').filter((l) => !l.includes('M-1 25V')).join('\n')
  .replace(/var\(--([\w-]+)\)/g, (_, k) => { if (!cssVars[k]) throw new Error('색 변수 --' + k + ' 를 찾지 못했다'); return cssVars[k]; });
const FACE_BG = cssVars['dog-bg-golden'], FACE_INK = cssVars['dog-ink'];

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

// 트레이: 검정 + 투명. 18 칸 격자에서 직접 찍는다(@1x 는 칸마다 1x1, @2x 는 2x2).
function trayPng(k) {
  const n = 18 * k, buf = bitmap(n, n, null);
  stamp(buf, n, toRows(SMALL_GRID), k, 0, 0, [0, 0, 0]);
  return png(buf, n, n);
}

// 앱 아이콘: 1024 정사각형 전체를 얼굴 바탕색(--dog-bg-golden)으로 꽉 채운다(여백·둥근 모서리·테두리 없음; macOS 가 자기 마스크를 씌운다).
// 얼굴은 24 칸 좌표의 벡터 그림이다. 배율 FACE_S 로 키워 가운데에 둔다. 얼굴 몸 폭(귀 왼끝~주둥이 오른끝)은 약 21 칸이다.
// 앱 화면처럼 --dog-ink 색 윤곽(OUTLINE 칸 두께)을 두른다. 윤곽을 합친 폭은 1024 의 약 66%이고, 모든 크기에서 같은 그림을 줄여 쓴다.
const FACE_S = 38, OUTLINE = 0.45;
const FACE_X0 = 1.9, FACE_X1 = 22.5, FACE_Y0 = 5.2, FACE_Y1 = 17.6; // 윤곽을 뺀 얼굴 몸의 칸 경계(렌더 결과로 측정)
const FACE_SHIFT_X = 8; // 머리 덩어리가 왼쪽에 있어 무게 중심이 경계 상자 가운데보다 왼쪽이다. 경계 상자를 오른쪽으로 8px 옮겨 둘 사이에서 맞춘다
const faceOx = 512 + FACE_SHIFT_X - ((FACE_X0 + FACE_X1) / 2) * FACE_S, faceOy = 512 - ((FACE_Y0 + FACE_Y1) / 2) * FACE_S;
const appIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><filter id="ol" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="${OUTLINE}" result="d"/><feFlood flood-color="${FACE_INK}"/><feComposite in2="d" operator="in" result="o"/><feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<rect width="1024" height="1024" fill="${FACE_BG}"/>
<g transform="translate(${faceOx} ${faceOy}) scale(${FACE_S})"><g filter="url(#ol)">${faceInner}</g></g></svg>`;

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
  fs.writeFileSync(path.join(out, 'trayTemplate.png'), trayPng(1));
  fs.writeFileSync(path.join(out, 'trayTemplate@2x.png'), trayPng(2));
  app.exit(0);
});
