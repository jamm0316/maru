'use strict';
// @MX:NOTE 운영체제별로 갈리는 판정(윈도우 지원 1단계): 기능 켜짐표, 윈도우 claude 찾기 후보, 셸 없이 claude 를 띄우는 실행 모양.
// @MX:SPEC docs/specs/platform.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { validSessionUuid } = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const { SPACE_LAUNCH_KEYS } = isNode ? require('./read-display') : globalThis.MaruLibParts;

const PLATFORMS = ['darwin', 'win32', 'linux'];
const normPlatform = (p) => (PLATFORMS.includes(p) ? p : 'linux');

// @MX:ANCHOR [platform-features] 운영체제마다 켜는 기능의 한 곳(platform R1)
// @MX:SPEC docs/specs/platform.md
// 맥에만 있는 도구(EventKit·Quick Look·pmset·launchd)는 맥에서만 켠다. 회사 칸은 Claude Code 샌드박스가 있어야 하는데, 샌드박스는 윈도우 원본에 없다(macOS·Linux·WSL2 만).
// loginShell: 참이면 로그인 셸을 띄우고 claude 실행 줄을 쓴다. 거짓(윈도우)이면 셸 없이 claude 를 바로 띄운다. wrapper: maru-claude.sh(bash) 를 쓸 수 있나.
function platformFeatures(platform) {
  const p = normPlatform(platform);
  const mac = p === 'darwin'; const win = p === 'win32';
  return {
    platform: p,
    calendar: mac, officePreview: mac, battery: mac, launchd: mac,
    companySpace: !win, loginShell: !win, wrapper: !win, fork: !win,
    modKey: mac ? 'meta' : 'ctrl', modLabel: mac ? '⌘' : 'Ctrl',
  };
}

// 렌더러가 navigator.platform(또는 userAgent)으로 운영체제를 읽는다(렌더러에는 process 가 없다). Mac → darwin, Win → win32, 나머지 linux
function platformOfUA(s) { const x = String(s || ''); return /Mac/i.test(x) ? 'darwin' : /^Win|Windows/i.test(x) ? 'win32' : 'linux'; }
// @MX:ANCHOR [platform-mod-key] ⌘ 표시와 단축키 판정을 운영체제에 맞춘다(platform R6)
// @MX:SPEC docs/specs/platform.md
// 문구는 맥 기준(⌘)으로 쓰고, 맥이 아니면 화면에 그릴 때 Ctrl 로 바꾼다(⇧⌘ → Ctrl+Shift+, ⌘ → Ctrl+). 단축키는 맥이 metaKey, 그 밖은 ctrlKey
function modText(s, platform) {
  if (typeof s !== 'string' || normPlatform(platform) === 'darwin' || !s.includes('⌘')) return s;
  return s.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘\+/g, 'Ctrl+=').replace(/⌘/g, 'Ctrl+'); // ⌘+ 는 「Ctrl++」가 아니라 실제 키(CmdOrCtrl+=)대로
}
function isModEvent(e, platform) { return !!e && (normPlatform(platform) === 'darwin' ? !!e.metaKey : !!e.ctrlKey); }
function isModKeyName(key, platform) { return key === (normPlatform(platform) === 'darwin' ? 'Meta' : 'Control'); }

// 윈도우 절대 경로(드라이브 문자로 시작). 따옴표·제어 문자·cmd 특수 문자가 있으면 거절한다(셸 없이 넘겨도 .cmd 는 cmd.exe 가 읽는다)
const WIN_ABS_RE = /^[A-Za-z]:\\/;
const WIN_BAD_RE = /[\x00-\x1f\x7f"<>|&^%!*?]/;
function winPathOk(p) { return typeof p === 'string' && p.length <= 1024 && WIN_ABS_RE.test(p) && !WIN_BAD_RE.test(p) && !/\\\.\.(\\|$)/.test(p); }

// 윈도우에서 claude 를 찾을 후보(순서대로). 네이티브 설치(%USERPROFILE%\.local\bin\claude.exe)가 먼저, npm 전역 설치(claude.cmd)가 다음이다.
// pathStr: 앱이 받은 PATH(; 로 나뉨). 그 폴더들의 claude.exe 를 먼저 본다(사용자가 고른 설치를 앞세운다).
function winClaudeCandidates({ home, appData, localAppData, pathStr }) {
  const win = (...a) => a.join('\\').replace(/\\{2,}/g, '\\');
  const out = [];
  for (const d of String(pathStr || '').split(';')) { const x = d.trim().replace(/\\+$/, ''); if (winPathOk(x + '\\')) out.push(win(x, 'claude.exe')); }
  if (winPathOk(home)) out.push(win(home, '.local', 'bin', 'claude.exe'), win(home, '.claude', 'local', 'claude.exe'));
  if (winPathOk(localAppData)) out.push(win(localAppData, 'Programs', 'claude', 'claude.exe'));
  if (winPathOk(appData)) out.push(win(appData, 'npm', 'claude.cmd'));
  for (const d of String(pathStr || '').split(';')) { const x = d.trim().replace(/\\+$/, ''); if (winPathOk(x + '\\')) out.push(win(x, 'claude.cmd')); }
  return [...new Set(out.filter(winPathOk))];
}

// 윈도우의 Git Bash(bash.exe) 후보. Claude Code 와 같은 변수(CLAUDE_CODE_GIT_BASH_PATH)를 먼저 보고, 기본 설치 자리, PATH 의 git.exe 옆 순서.
// System32\bash.exe(WSL)는 넣지 않는다: 리눅스 쪽에서 돌아 윈도우 경로·도구를 못 본다(platform R9)
function winBashCandidates({ envPath, programFiles, programFilesX86, localAppData, pathStr }) {
  const win = (...a) => a.join('\\').replace(/\\{2,}/g, '\\');
  const out = [];
  const ep = typeof envPath === 'string' ? envPath.replace(/\//g, '\\') : envPath; // C:/…/bash.exe 도 받는다
  if (winPathOk(ep) && /\\bash\.exe$/i.test(ep)) out.push(ep);
  for (const pf of [programFiles, programFilesX86]) if (winPathOk(pf)) out.push(win(pf, 'Git', 'bin', 'bash.exe'));
  if (winPathOk(localAppData)) out.push(win(localAppData, 'Programs', 'Git', 'bin', 'bash.exe'));
  for (const d of String(pathStr || '').split(';')) {
    const x = d.trim().replace(/\\+$/, '');
    if (!winPathOk(x + '\\') || /\\system32$/i.test(x)) continue;
    if (/\\(cmd|mingw64\\bin)$/i.test(x)) out.push(win(x.replace(/\\(cmd|mingw64\\bin)$/i, ''), 'bin', 'bash.exe'));
    else if (/\\Git\\(usr\\)?bin$/i.test(x)) out.push(win(x, 'bash.exe'));
  }
  return [...new Set(out.filter((c) => winPathOk(c) && !/\\system32\\/i.test(c)))];
}

// @MX:ANCHOR [platform-win-launch] 윈도우에서 셸 없이 claude 를 띄우는 실행 모양(platform R2)
// @MX:SPEC docs/specs/platform.md
// 맥의 claudeLaunchCommand 와 같은 인자 규칙(--resume·--session-id 는 함께 쓰지 않는다, pick 은 다른 id 와 함께 쓰지 않는다). 갈래(fork)는 쓰기 막기 훅을 붙이는 래퍼가 있어야 해서 윈도우에선 거절한다.
// claudeBin 이 .cmd 면 comspec(cmd.exe 절대 경로)로 감싼다. 칸 변수는 SPACE_LAUNCH_KEYS 만 env 로 넘긴다. -> { file, args, env } | null
function winLaunchSpec({ claudeBin, comspec, sid, resumeId, freshId, pick, fork, spaceVars }) {
  if (!winPathOk(claudeBin) || fork === true) return null;
  const has = (v) => v !== undefined && v !== null;
  if ((has(resumeId) && !validSessionUuid(resumeId)) || (has(freshId) && !validSessionUuid(freshId)) || (has(resumeId) && has(freshId))) return null;
  if (pick === true && (has(resumeId) || has(freshId))) return null;
  const args = pick === true ? ['--resume'] : resumeId ? ['--resume', resumeId] : freshId ? ['--session-id', freshId] : [];
  const env = {};
  if (has(sid)) { if (typeof sid !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(sid)) return null; env.MARU_APP_SESSION = sid; }
  if (spaceVars && typeof spaceVars === 'object') for (const k of SPACE_LAUNCH_KEYS) if (typeof spaceVars[k] === 'string' && !/[\r\n\0]/.test(spaceVars[k]) && spaceVars[k].length <= 8192) env[k] = spaceVars[k];
  if (/\.exe$/i.test(claudeBin)) return { file: claudeBin, args, env };
  if (/\.cmd$/i.test(claudeBin)) {
    if (!winPathOk(comspec) || !/\\cmd\.exe$/i.test(comspec)) return null;
    return { file: comspec, args: ['/d', '/c', claudeBin, ...args], env };
  }
  return null;
}

// 윈도우 PATH 만들기: 지금 PATH 를 그대로 두고, 찾은 claude 폴더를 맨 뒤에 붙인다(맥 childPath 와 같은 까닭: 사용자 도구를 가리지 않는다)
function winChildPath({ current, claudeBin }) {
  const parts = String(current || '').split(';').filter(Boolean);
  if (winPathOk(claudeBin)) { const d = claudeBin.slice(0, claudeBin.lastIndexOf('\\')); if (winPathOk(d + '\\') && !parts.some((x) => x.toLowerCase() === d.toLowerCase())) parts.push(d); }
  return parts.join(';');
}

const api = { PLATFORMS, platformFeatures, platformOfUA, modText, isModEvent, isModKeyName, winBashCandidates, winPathOk, winClaudeCandidates, winLaunchSpec, winChildPath };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
