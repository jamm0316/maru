'use strict';
// @MX:NOTE 메인 프로세스 조각: 운영체제 차이를 맞추는 곳(윈도우 지원 1단계). 다른 조각보다 먼저 읽힌다
// @MX:SPEC docs/specs/platform.md
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../lib');
Object.assign(module.exports, { features, isWin, findWinClaude, winComspec, bashBin });

const WIN = process.platform === 'win32';
function isWin() { return WIN; }
function features() { return L.platformFeatures(process.platform); }

// @MX:ANCHOR [platform-win-posix-shim] 윈도우에서 POSIX 소유자·권한 검사를 맞춘다(platform R3)
// @MX:SPEC docs/specs/platform.md
// @MX:REASON 앱 곳곳이 "내 파일이고 남이 쓸 수 없다"를 st.uid === process.getuid() 와 (st.mode & 0o022) === 0 으로 본다.
// 윈도우에는 process.getuid 가 없고(부르면 오류), fs.stat 의 uid 는 늘 0, mode 는 Node 가 지어낸 0o666·0o777 이다(권한은 ACL 이 정한다).
// 검사를 한 곳에서 맞춘다: getuid 는 0 을 낸다(stat 의 uid 와 같다), stat 결과의 그룹·남 쓰기 비트(0o022)는 지운다. 맥·리눅스에서는 아무것도 하지 않는다.
if (WIN) {
  if (typeof process.getuid !== 'function') process.getuid = () => 0;
  const strip = (st) => { try { if (st && typeof st.mode === 'number') st.mode &= ~0o022; } catch { /* 읽기 전용 Stats */ } return st; };
  const wrapSync = (obj, name) => { const f = obj[name]; if (typeof f !== 'function') return; obj[name] = function (...a) { return strip(f.apply(this, a)); }; };
  const wrapAsync = (obj, name) => { const f = obj[name]; if (typeof f !== 'function') return; obj[name] = function (...a) { return f.apply(this, a).then(strip); }; };
  const wrapCb = (obj, name) => {
    const f = obj[name]; if (typeof f !== 'function') return;
    obj[name] = function (...a) { const cb = a[a.length - 1]; if (typeof cb === 'function') a[a.length - 1] = (err, st) => cb(err, err ? st : strip(st)); return f.apply(this, a); };
  };
  for (const n of ['statSync', 'lstatSync', 'fstatSync']) wrapSync(fs, n);
  for (const n of ['stat', 'lstat', 'fstat']) wrapCb(fs, n);
  for (const n of ['stat', 'lstat']) wrapAsync(fs.promises, n);
}

// cmd.exe 절대 경로(.cmd 로 설치된 claude 를 감쌀 때). COMSPEC 이 이상하면 SystemRoot 아래 것을 쓴다
function winComspec() {
  const c = process.env.ComSpec || process.env.COMSPEC;
  if (L.winPathOk(c) && /\\cmd\.exe$/i.test(c)) return c;
  const sr = process.env.SystemRoot || 'C:\\Windows';
  const d = sr + '\\System32\\cmd.exe';
  return L.winPathOk(d) ? d : null;
}

// 셸 스크립트(install.sh·회고 등)를 돌릴 bash. 맥·리눅스는 /bin/bash, 윈도우는 Git Bash(platform R9). 못 찾으면 null
let bashCache;
function bashBin() {
  if (!WIN) return '/bin/bash';
  if (bashCache) return bashCache;
  const e = process.env;
  const cands = L.winBashCandidates({ envPath: e.CLAUDE_CODE_GIT_BASH_PATH, programFiles: e.ProgramFiles || e.PROGRAMFILES, programFilesX86: e['ProgramFiles(x86)'], localAppData: e.LOCALAPPDATA, pathStr: e.PATH || e.Path });
  for (const c of cands) { try { if (fs.statSync(c).isFile()) { bashCache = c; return c; } } catch { /* 없음 */ } }
  return null;
}

// 윈도우에서 claude 찾기(동기): 후보를 순서대로 보고 일반 파일인 첫 것을 낸다. 셸 탐색은 하지 않는다(로그인 셸이 없다)
function findWinClaude() {
  const cands = L.winClaudeCandidates({ home: os.homedir(), appData: process.env.APPDATA, localAppData: process.env.LOCALAPPDATA, pathStr: process.env.PATH || process.env.Path });
  for (const c of cands) { try { if (fs.statSync(path.win32.normalize(c)).isFile()) return c; } catch { /* 없음 */ } }
  return null;
}
