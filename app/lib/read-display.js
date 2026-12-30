'use strict';
// @MX:NOTE Paths in answers, past conversations, mermaid, squads, remote control, usage. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  writeTextAtomic, SQUAD_SLUG_RE, isPlainObject, validTranscriptPath, READ_SEND_MAX,
} = isNode ? require('./base') : globalThis.MaruLibParts;
const {
  cleanQuestText, hasBadChars, validSessionUuid, validSrcCwd, validWsId, shellQuote, READY_QUIET_MS, NAME_MAX, BRIEFING_MAX,
} = isNode ? require('./todos-input') : globalThis.MaruLibParts;

// ---- 서브에이전트·모델 표시 ----
const MODEL_ID_RE = /^[A-Za-z0-9._:\[\]-]{1,64}$/;
function validModelId(m) { return typeof m === 'string' && MODEL_ID_RE.test(m); }
function shortModelName(id) {
  if (typeof id !== 'string' || !id) return null;
  const low = id.toLowerCase();
  for (const w of ['opus', 'sonnet', 'haiku', 'fable', 'mythos']) if (low.includes(w)) return w;
  return [...id].slice(0, 24).join('');
}
// ---- 읽기 화면 단추(reading-view.md R27~R29, app-shell.md R15) ----
// 중단 단추: 화면이 작업 중일 때만 보인다. Esc 로 멈추기와 같은 조건이다(대화 압축 중·질문 카드·끝난 세션·답 대기에서는 숨긴다). 최종 판단과 쓰기는 main(read:stop)이 한다
function readStopBtnShow(c) { return !!c && c.on === true && c.ux === 'busy' && c.comp !== true && c.ask !== true && c.ended !== true; }
// 「터미널에서 답하기」 단추: 터미널이 답을 기다릴 때만 보인다. 질문 카드가 떠 있으면 카드의 단추가 맡으므로 숨긴다. 누르면 터미널을 열고 포커스만 준다
function readWaitBtnShow(c) { return !!c && c.on === true && c.ux === 'waiting' && c.ask !== true && c.ended !== true; }
// 모델 표시: 훅 기록의 model 값 -> 짧은 이름. 형식이 틀리면 빈 글(화면이 숨긴다)
function readModelLabel(id) { return validModelId(id) ? (shortModelName(id) || '') : ''; }
// Finder에서 보기가 거부됐을 때의 문구 키: 이유(no-folder·link·owner·invalid)와 상관없이 하나다
function wsRevealFailKey() { return 'ws.reveal.fail'; }
// ---- 답변 속 경로 열기(순수). 답변 글은 신뢰할 수 없는 데이터다: 후보는 main 이 고르고, 렌더러는 토큰만 받는다 ----
// 기본 앱으로 열어도 되는 확장자(허용 목록). 실행 파일·꾸러미·매크로 문서는 넣지 않는다
const READ_OPEN_EXTS = ['html', 'htm', 'pdf', 'csv', 'xlsx', 'xls', 'docx', 'pptx', 'md', 'txt', 'png', 'jpg', 'svg'];
// 대화를 한 번 해석할 때 살피는 후보 수 상한
const READ_OPEN_MAX = 60;
// 작업 공간 하나가 가지는 토큰 수 상한
const READ_OPEN_TOKENS_MAX = 300;
// 마지막 경로 조각의 마지막 확장자(소문자). 없으면 빈 글
function readOpenExt(p) { const b = String(p).split('/').pop(); const i = b.lastIndexOf('.'); return i > 0 && i < b.length - 1 ? b.slice(i + 1).toLowerCase() : ''; }
// 글 속 코드 조각이 파일 경로 후보인지 본다. 후보면 경로 글(끝의 :줄번호 를 뗀 것), 아니면 빈 글
// 제어 문자·방향 바꿈 문자·주소(://)·셸 기호가 있으면 후보가 아니다
function readPathCand(v, wide) {
  if (typeof v !== 'string') return '';
  const s = v.trim().replace(/:\d+(?:[-:]\d+)?$/, '');
  if (s.length < 3 || [...s].length > 512) return '';
  if (/[\u0000-\u001F\u007F-\u009F\u2028\u2029\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/.test(s)) return '';
  if (s.includes('://') || s.startsWith('-') || s.endsWith('/') || /[*?<>|"`$\\]/.test(s)) return '';
  if (READ_OPEN_EXTS.includes(readOpenExt(s))) return s;
  return wide === true && fileCatOf(s) !== 'other' ? s : ''; // wide: 미리보기 범주의 확장자도 받는다(누르면 앱 안 미리보기, 바깥 앱은 READ_OPEN_EXTS 만)
}
// 답변(assistant) 블록 안의 코드 조각 가운데 경로 후보인 것을 모은다 -> [{ piece, cand }]
// 최근 답변부터 보고, 서로 다른 경로 글이 max 개가 되면 새 경로 글은 받지 않는다(같은 글의 조각은 계속 받는다)
// piece 는 원래 조각 객체다(호출자가 토큰을 붙인다). 사용자 말은 보지 않는다
function readPathPieces(items, max, wide) {
  const out = []; const lim = Number.isInteger(max) && max > 0 ? max : READ_OPEN_MAX; let seen = 0; const cands = new Set();
  const visit = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 10 || seen++ > 20000) return;
    if (Array.isArray(n)) { for (const x of n) visit(x, depth + 1); return; }
    if (n.s === 'c' && typeof n.v === 'string') {
      const cand = readPathCand(n.v, wide === true);
      if (!cand || (!cands.has(cand) && cands.size >= lim)) return;
      cands.add(cand); out.push({ piece: n, cand }); return;
    }
    for (const k of Object.keys(n)) if (n[k] && typeof n[k] === 'object') visit(n[k], depth + 1);
  };
  if (Array.isArray(items)) for (let i = items.length - 1; i >= 0; i--) { const it = items[i]; if (it && it.role === 'assistant' && Array.isArray(it.blocks)) visit(it.blocks, 0); }
  return out;
}
// 화면 블록(surface)의 sub 글과 kv 값 가운데 경로 글 하나뿐인 것 -> [{ obj, key, cand }] (호출자가 obj[key] 에 토큰을 붙인다: sub -> subO, kv 값 -> o)
function surfPathSlots(items, max) {
  const out = []; const lim = Number.isInteger(max) && max > 0 ? max : READ_OPEN_MAX;
  if (!Array.isArray(items)) return out;
  for (let i = items.length - 1; i >= 0 && out.length < lim; i--) {
    const it = items[i]; if (!it || it.role !== 'assistant' || !Array.isArray(it.blocks)) continue;
    for (const b of it.blocks) {
      if (!b || b.t !== 'surface') continue;
      if (typeof b.sub === 'string') { const c = readPathCand(b.sub, true); if (c) out.push({ obj: b, key: 'subO', cand: c }); }
      for (const p of Array.isArray(b.parts) ? b.parts : []) {
        if (!p || p.t !== 'kv' || !Array.isArray(p.items)) continue;
        for (const s of p.items) { if (s && typeof s.v === 'string') { const c = readPathCand(s.v, true); if (c) out.push({ obj: s, key: 'o', cand: c }); } }
      }
    }
  }
  return out.slice(0, lim);
}
// 토큰 표에 새 토큰을 넣는다. 꽉 찼으면 가장 오래된 것부터 버린다(Map 은 넣은 순서를 지킨다)
function readOpenTokPut(byCand, byTok, cand, tok, max) {
  const lim = Number.isInteger(max) && max > 0 ? max : READ_OPEN_TOKENS_MAX;
  while (byCand.size >= lim) { const [oc, ot] = byCand.entries().next().value; byCand.delete(oc); byTok.delete(ot); }
  byCand.set(cand, tok); byTok.set(tok, cand);
}
// 파일을 기본 앱으로 열어도 되는지 판정한다(순수).
// lst: lstat(경로) 결과, st: stat(realpath) 결과, real: 파일의 realpath, baseReal: 작업 공간 폴더(w.cwd)의 realpath, uid: 앱 사용자
//  -> { ok: true, path } | { ok: false, reason: 'no-file' | 'link' | 'owner' | 'outside' | 'ext' }
// path 는 판정한 realpath 그대로다(호출자는 이 값만 연다)
function readOpenVerdict({ lst, st, real, baseReal, uid } = {}) {
  try {
    if (!lst || !st || typeof real !== 'string' || !real.startsWith('/')) return { ok: false, reason: 'no-file' };
    if (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) return { ok: false, reason: 'link' };
    if (typeof st.isFile !== 'function' || !st.isFile()) return { ok: false, reason: 'no-file' };
    if (!Number.isInteger(uid) || st.uid !== uid) return { ok: false, reason: 'owner' };
    if (!pathInside(real, baseReal)) return { ok: false, reason: 'outside' };
    if (!READ_OPEN_EXTS.includes(readOpenExt(real))) return { ok: false, reason: 'ext' };
    return { ok: true, path: real };
  } catch { return { ok: false, reason: 'no-file' }; }
}
// ---- 만든 파일 목록과 미리보기(순수). 출처는 훅이 적은 <세션>.files.jsonl 하나다(app-shell R18) ----
// 미리보기 범주: 확장자 -> 범주. doc(md·글), code(코드·설정), table(csv·tsv), image(그림), html, pdf, office, other
const FILE_CAT_EXTS = {
  doc: ['md', 'markdown', 'mdx', 'txt', 'text', 'log', 'rst', 'adoc'],
  code: ['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'sh', 'bash', 'zsh', 'fish', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'm', 'mm', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'sql', 'json', 'jsonl', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'css', 'scss', 'less', 'xml', 'plist', 'gradle', 'properties', 'lua', 'r', 'pl', 'vue', 'svelte', 'dart', 'scala', 'ex', 'exs', 'tf', 'graphql', 'proto', 'diff', 'patch', 'applescript'],
  table: ['csv', 'tsv'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
  html: ['html', 'htm'],
  pdf: ['pdf'],
  office: ['docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'key', 'pages', 'numbers', 'hwp', 'hwpx', 'rtf'],
};
const FILE_CATS = ['doc', 'code', 'table', 'image', 'html', 'pdf', 'office', 'other'];
const FILE_TEXT_MAX = 1024 * 1024; // 글 파일은 앞 1MB 까지 읽는다
const FILE_IMG_MAX = 10 * 1024 * 1024; // 그림은 10MB 까지
const FILE_CSV_ROWS = 2000; // csv 는 2000줄까지 표로
const FILE_LIST_MAX = 200; // 목록 줄 수 상한(훅도 200개만 남긴다)
const FILE_LOG_MAX = 1024 * 1024; // 목록 기록 파일을 읽는 크기 상한
// 이름에 확장자가 없지만 글로 볼 이름
const FILE_TEXT_NAMES = ['makefile', 'dockerfile', 'readme', 'license', 'gemfile', 'procfile', '.gitignore', '.editorconfig'];
function fileCatOf(name) {
  const b = String(name || '').split('/').pop(); const e = readOpenExt(b);
  for (const c of FILE_CATS) if (FILE_CAT_EXTS[c] && FILE_CAT_EXTS[c].includes(e)) return c;
  return FILE_TEXT_NAMES.includes(b.toLowerCase()) ? 'code' : 'other';
}
// 미리보기에서 그리는 방식: md | text | csv | img | html | card. 비밀값이 든 것 같은 이름은 늘 card
function fileKindOf(name) {
  if (fileSecretName(name)) return 'card';
  const c = fileCatOf(name); const e = readOpenExt(name);
  if (c === 'doc') return e === 'md' || e === 'markdown' || e === 'mdx' ? 'md' : 'text';
  if (c === 'code') return 'text';
  if (c === 'table') return 'csv';
  if (c === 'image') return 'img';
  if (c === 'html') return 'html';
  if (c === 'pdf') return 'pdf';
  if (c === 'office' && (OFFICE_QL_EXTS.includes(e) || OFFICE_TU_EXTS.includes(e))) return 'office';
  return 'card';
}
// 내용을 보이지 않을 이름(비밀 키·환경 변수 파일)
function fileSecretName(name) {
  const b = String(name || '').split('/').pop().toLowerCase();
  return /^\.env(\..*)?$/.test(b) || /\.(pem|key|p12|pfx|keychain|kdbx|ovpn|gpg|asc)$/.test(b) || /^id_(rsa|dsa|ecdsa|ed25519)/.test(b) || ['.netrc', '.npmrc', '.pypirc', 'credentials', 'credentials.json', '.git-credentials', 'secrets.json', 'service-account.json'].includes(b);
}
// 작업 공간 밖 파일을 열어도 되는지: 홈 폴더 안이고 비밀 폴더 밑이 아니다(realpath 로 본다)
const FILE_DENY_DIRS = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.config/gh', '.config/gcloud', 'Library/Keychains', 'Library/Cookies', 'Library/Mail', 'Library/Messages'];
function fileDenied(real, home) {
  if (typeof real !== 'string' || typeof home !== 'string' || home.length < 2) return false;
  const h = (home.endsWith('/') ? home : home + '/').toLowerCase(); const r = real.toLowerCase(); // 맥의 파일 시스템은 대소문자를 가리지 않는다
  return FILE_DENY_DIRS.some((d) => r === h + d.toLowerCase() || r.startsWith(h + d.toLowerCase() + '/'));
}
function fileOutsideOk(real, home) {
  if (typeof real !== 'string' || typeof home !== 'string' || home.length < 2) return false;
  return pathInside(real, home) && !fileDenied(real, home);
}
// 작업 공간 밖이고 훅 기록에 없는 파일(명령·하위 세션이 만든 것)을 답에서 열어도 되는 자리인지: 홈 안, 결과물 확장자(코드·설정은 빼고), 비밀값 이름·설정 폴더가 아님
const FILE_MADE_CATS = ['doc', 'table', 'image', 'html', 'pdf', 'office'];
const FILE_MADE_DENY = ['.claude', '.config', '.codex', '.gemini', '.password-store'];
function fileMadeCand(p, home) {
  if (!fileOutsideOk(p, home) || !FILE_MADE_CATS.includes(fileCatOf(p)) || fileSecretName(p) || /secret|passw|credential/i.test(p.split('/').pop())) return false;
  const rel = p.slice(home.replace(/\/$/, '').length + 1).toLowerCase(); const top = rel.split('/')[0];
  return !FILE_MADE_DENY.includes(top) && (top !== 'library' || /^library\/(mobile documents|cloudstorage)\//.test(rel));
}
// 폰으로 내용을 보내도 되는 파일인지(mobile R7·R9·R28). real: realpath, dataDir: 마루 데이터 폴더, blocked: 이 폰에 닫힌 회사 폴더들
// 마루의 기록·기억·열쇠(data/, 설계 문서 data/projects/ 는 됨)와 .claude 폴더(기억 원문), 비밀값 이름은 작업 공간 안이어도 보내지 않는다
function filePhoneOk({ real, home, dataDir, blocked } = {}) {
  if (typeof real !== 'string' || !real.startsWith('/') || fileSecretName(real) || fileDenied(real, home)) return false;
  const r = real.toLowerCase(); const under = (d) => typeof d === 'string' && d.length > 1 && (r === d.toLowerCase() || r.startsWith(d.replace(/\/$/, '').toLowerCase() + '/'));
  if (r.split('/').includes('.claude') || (Array.isArray(blocked) ? blocked : []).some(under)) return false;
  return !under(dataDir) || under(dataDir.replace(/\/$/, '') + '/projects');
}
// 그런 파일은 이 대화가 시작한 뒤(since, ms)에 만들어지거나 바뀐 것만 연다. real 은 realpath, st 는 그 stat
function fileMadeOk({ real, home, st, since } = {}) {
  if (!Number.isFinite(since) || since <= 0 || !st || !fileMadeCand(real, home)) return false;
  return st.mtimeMs >= since || st.birthtimeMs >= since;
}
// 열어도 되는지 판정(순수): 링크·폴더·남의 소유를 거부하고, 작업 공간 안이거나 fileOutsideOk 이면 통과
function fileOpenVerdict({ lst, st, real, baseReal, home, uid } = {}) {
  try {
    if (!lst || !st || typeof real !== 'string' || !real.startsWith('/')) return { ok: false, reason: 'no-file' };
    if (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) return { ok: false, reason: 'link' };
    if (typeof st.isFile !== 'function' || !st.isFile()) return { ok: false, reason: 'no-file' };
    if (!Number.isInteger(uid) || st.uid !== uid) return { ok: false, reason: 'owner' };
    const inside = pathInside(real, baseReal);
    if (fileDenied(real, home)) return { ok: false, reason: 'secret' }; // 비밀 폴더는 작업 공간 안이어도(작업 공간이 홈일 때) 막는다
    if (!inside && !fileOutsideOk(real, home)) return { ok: false, reason: 'outside' };
    return { ok: true, path: real, out: !inside };
  } catch { return { ok: false, reason: 'no-file' }; }
}
// 대화 기록 글의 첫 줄에 적힌 시각(초). 없으면 0. 해석 결과(최근 항목만 남긴다)가 아니라 기록 파일의 맨 앞을 본다
function talkFirstAt(text) {
  const t = String(text || ''); const i = t.indexOf('\n'); let o = null; try { o = JSON.parse(i < 0 ? t : t.slice(0, i)); } catch { return 0; }
  return o && Number.isFinite(o.at) && o.at > 0 ? o.at : 0;
}
// 훅 기록(<세션>.files.jsonl) 글 -> [{ p, at, tool }] 새것부터, 같은 경로는 한 줄(가장 새 줄의 값)
function filesFromLog(text, max) {
  const lim = Number.isInteger(max) && max > 0 ? max : FILE_LIST_MAX; const by = new Map();
  if (typeof text !== 'string') return [];
  for (const ln of text.split('\n')) {
    if (!ln || ln.length > 4096) continue;
    let o; try { o = JSON.parse(ln); } catch { continue; }
    if (!o || typeof o !== 'object' || typeof o.p !== 'string' || !o.p.startsWith('/') || o.p.length > 1024 || /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/.test(o.p)) continue;
    const at = Number.isFinite(o.at) ? o.at : 0; const tool = typeof o.tool === 'string' ? o.tool.slice(0, 40) : '';
    by.delete(o.p); by.set(o.p, { p: o.p, at, tool });
  }
  return [...by.values()].reverse().slice(0, lim);
}
// 폴더 경로를 짧게: 홈은 ~ 로, 마지막 두 마디만 남기고 앞은 …
function fileShortDir(dir, home) {
  let d = String(dir || '');
  if (typeof home === 'string' && home.length > 1 && (d === home || d.startsWith(home.endsWith('/') ? home : home + '/'))) d = '~' + d.slice(home.replace(/\/$/, '').length);
  const parts = d.split('/').filter(Boolean);
  if (parts.length <= 3) return d || '/';
  return '…/' + parts.slice(-2).join('/');
}
// 고친 시각 표시: 오늘이면 「14:02」, 아니면 「12/9」
function fileTimeLabel(ms, nowMs) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms); const n = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()); const p2 = (x) => String(x).padStart(2, '0');
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return p2(d.getHours()) + ':' + p2(d.getMinutes());
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function fileSizeLabel(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return n + 'B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + 'KB';
  return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';
}
// csv·tsv 글 -> { rows: [[칸]], more }. 따옴표 안의 구분자·줄바꿈·"" 를 다룬다. 열은 40개까지
function csvRows(text, sep, maxRows) {
  const lim = Number.isInteger(maxRows) && maxRows > 0 ? maxRows : FILE_CSV_ROWS; const d = sep === '\t' ? '\t' : ',';
  const rows = []; let row = []; let cell = ''; let q = false; const s = String(text || '').replace(/^﻿/, '');
  const push = () => { row.push(cell); cell = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"' && cell === '') { q = true; continue; }
    if (c === d) { push(); continue; }
    if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; push(); rows.push(row.slice(0, 40)); row = []; if (rows.length >= lim) return { rows, more: i < s.length - 1 }; continue; }
    cell += c;
  }
  if (cell !== '' || row.length) { push(); rows.push(row.slice(0, 40)); }
  return { rows, more: false };
}
// 글에 NUL 이 있으면 이진 파일로 본다(앞 8KB)
function fileLooksBinary(buf) {
  if (!buf || typeof buf.length !== 'number') return false;
  const n = Math.min(buf.length, 8192); for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}
// html 미리보기 iframe 에 앞붙이는 CSP(스크립트·바깥 연결 없음, 그림은 data: 만)
const FILE_HTML_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:";
function fileHtmlDoc(html) { return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + FILE_HTML_CSP + '">' + String(html || ''); }
// ---- 오피스 문서(app-shell R18): 맥 Quick Look(qlmanage -p) 이 만든 html 을 한 장으로 묶어 sandbox 틀에 그린다 ----
// qlmanage 로 바꾸는 확장자와 textutil 로 바꾸는 확장자. 나머지 오피스(pages·numbers·key·hwp…)는 카드로 둔다
const OFFICE_QL_EXTS = ['docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt'];
const OFFICE_TU_EXTS = ['rtf'];
const OFFICE_BYTES_MAX = 50 * 1024 * 1024; // 원본 크기 상한
const OFFICE_HTML_MAX = 20 * 1024 * 1024; // 묶은 html 크기 상한(첨부 그림 포함)
const OFFICE_TIMEOUT_MS = 10000; // 변환 한 번의 시간 한도(qlmanage 는 스스로 끝나지 않을 때가 있다)
const OFFICE_SHEETS_MAX = 50;
const QL_ATT_RE = /^Attachment\d{1,4}\.(css|html|png|jpe?g|gif|webp|svg|bmp|tiff?)$/;
function qlAttName(n) { return typeof n === 'string' && QL_ATT_RE.test(n) ? n : null; }
const HTML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlUnesc(t) { return String(t).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; } const v = HTML_ENT[e.toLowerCase()]; return v === undefined ? m : v; }); }
// 시트 문서(xlsx): Preview.html 의 탭(<div class="TabHeader">이름</div><a href="AttachmentN.html">) 에서 이름과 파일을 읽는다. 탭이 없으면 빈 배열
function qlSheetTabs(html) {
  const out = []; const re = /<div class="TabHeader">([\s\S]{0,400}?)<\/div>\s*<a href="(Attachment\d{1,4}\.html)"/g; let m;
  while ((m = re.exec(String(html || ''))) && out.length < OFFICE_SHEETS_MAX) {
    const name = htmlUnesc(m[1].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 80);
    out.push({ name: name || String(out.length + 1), file: m[2] });
  }
  return out;
}
// Quick Look html 한 장을 스스로 선 문서로 만든다: script 는 지우고, 첨부 css 는 <style> 로, 첨부 그림은 data: 주소로 바꾼다.
// att: 첨부 이름 -> { css: 글 } | { data: 'data:image/…' }. 모르는 상대 주소와 cid: 주소는 비운다(바깥으로 나가지 않는다)
function qlInline(html, att) {
  const a = att && typeof att === 'object' ? att : {};
  const get = (n) => (qlAttName(n) && Object.prototype.hasOwnProperty.call(a, n) ? a[n] : null);
  const cssFix = (css) => String(css).replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (m0, q, u) => { if (/^data:image\//i.test(u.trim())) return m0; const g = get(u.trim()); return g && g.data ? 'url("' + g.data + '")' : 'none'; }).replace(/</g, '\\3c ');
  let h = String(html || '');
  h = h.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*>/gi, '');
  h = h.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  h = h.replace(/<link\b[^>]*>/gi, (tag) => { const m = /href\s*=\s*"([^"]*)"/i.exec(tag); const g = m ? get(m[1]) : null; return g && typeof g.css === 'string' ? '<style>' + cssFix(g.css) + '</style>' : ''; });
  h = h.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (m0, at, css) => '<style' + at + '>' + cssFix(css) + '</style>');
  h = h.replace(/<base\b[^>]*>/gi, '');
  h = h.replace(/\s(src|href|background|srcset|action|poster|data)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m0, k, v) => {
    const u = (v[0] === '"' || v[0] === "'" ? v.slice(1, -1) : v).trim(); const g = get(u);
    if (g && g.data) return ' ' + k + '="' + g.data + '"';
    return /^(#|data:image\/)/i.test(u) && !/["'<>]/.test(u) ? ' ' + k + '="' + u + '"' : '';
  });
  h = h.replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '');
  return h;
}
// 미리보기 칸을 대화 칸 옆에 둘지 덮을지: 대화 칸이 360px 아래로 줄면 덮는다
const PREV_W_DEF = 480; const PREV_W_MIN = 360; const PREV_READ_MIN = 360;
function prevOver(readW, prevW) { return !(Number.isFinite(readW) && Number.isFinite(prevW)) || readW - prevW - 12 < PREV_READ_MIN; }
// ---- 미리보기 칸의 폭·확대·짚기(file-preview R1~R3) ----
// 끌어서 바꾼 칸 폭: 대화 칼럼과 무대를 나눠 쓴다. 둘 다 360px 아래로 줄지 않는다. 무대에서 바깥 여백(16×2)과 둘 사이(12)를 뺀 폭이 720px 이 안 되면 반씩 나누고,
// 560px 도 안 되면(반씩 나눠도 280px 미만) 나누지 않고 칸이 대화를 덮는다(그때는 무대 폭 − 32px 까지). 값이 이상하면 null
const PREV_W_KEY = 'maru.prevw.v1'; const PREV_SPLIT_GAP = 44; const PREV_SPLIT_MIN = 280;
function prevWClamp(w, stageW) {
  if (!Number.isFinite(w)) return null;
  if (!Number.isFinite(stageW)) return Math.round(Math.max(PREV_W_MIN, w));
  const room = Math.floor(stageW) - PREV_SPLIT_GAP;
  if (room < 2 * PREV_SPLIT_MIN) return Math.round(Math.max(PREV_W_MIN, Math.min(Math.floor(stageW) - 32, w)));
  const read = Math.min(PREV_READ_MIN, Math.floor(room / 2)); const min = Math.min(PREV_W_MIN, room - read);
  return Math.round(Math.max(min, Math.min(room - read, w)));
}
// 저장값 읽기: 360~4000 사이의 정수만 받는다. 아니면 null(기본 폭을 쓴다)
function prevWLoad(raw) { const n = Number(raw); return Number.isInteger(n) && n >= PREV_W_MIN && n <= 4000 ? n : null; }
// 앱 전체 글자 크기(화면 배율, ui-theme R12): 기본 1.1 이면 대화 본문 14px 이 15.4px 로 보인다
const UI_ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5]; const UI_ZOOM_DEF = 1.1;
const uiZoomLoad = (raw) => { let v = null; try { v = JSON.parse(raw).zoom; } catch { /* 없거나 깨짐 */ } return UI_ZOOM_STEPS.includes(v) ? v : UI_ZOOM_DEF; };
// dir: 1 크게, -1 작게, 0 원래 크기
const uiZoomStep = (z, dir) => { const i = UI_ZOOM_STEPS.indexOf(z); return !dir || i < 0 ? UI_ZOOM_DEF : UI_ZOOM_STEPS[Math.max(0, Math.min(UI_ZOOM_STEPS.length - 1, i + dir))]; };
// 창의 최소 크기: 배율 1 의 900x560 이 담던 만큼을 지키되 화면보다 크지 않게
const uiZoomMinSize = (z, area) => [Math.min(Math.round(900 * z), area.width), Math.min(Math.round(560 * z), area.height)];
// 최소 크기까지 키운 창의 자리: 늘어난 만큼 화면 밖으로 나가지 않게 당긴다. 이미 충분히 크면 null(창을 건드리지 않는다)
const uiZoomGrow = (b, [mw, mh], area) => {
  if (b.width >= mw && b.height >= mh) return null;
  const width = Math.max(b.width, mw); const height = Math.max(b.height, mh);
  const pull = (p, size, from, room) => Math.max(from, Math.min(p, from + room - size));
  return { x: width > b.width ? pull(b.x, width, area.x, area.width) : b.x, y: height > b.height ? pull(b.y, height, area.y, area.height) : b.y, width, height };
};
// 확대 배율: 50%~300%, 정해진 단계로만 움직인다. dir 은 +1·-1, 0 은 100%
const PREV_ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
function prevZoomStep(z, dir) {
  if (dir === 0) return 1;
  const cur = Number.isFinite(z) ? z : 1; const S = PREV_ZOOM_STEPS;
  if (dir > 0) { for (const s of S) if (s > cur + 0.001) return s; return S[S.length - 1]; }
  for (let i = S.length - 1; i >= 0; i--) if (S[i] < cur - 0.001) return S[i];
  return S[0];
}
function prevZoomLabel(z) { return Math.round((Number.isFinite(z) ? z : 1) * 100) + '%'; }
// 짚은 곳의 글 한 줄: 공백을 하나로, PREV_PIN_TEXT_MAX 자에서 자른다
const PREV_PIN_TEXT_MAX = 200;
function prevPinText(raw) {
  const t = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  const cs = [...t];
  return cs.length > PREV_PIN_TEXT_MAX ? cs.slice(0, PREV_PIN_TEXT_MAX).join('').trimEnd() + '…' : t;
}
// 짚은 곳을 세션에 넘길 인용 글(순수). pin: { name, dir, page, x, y, line, row, col, text, view }. x·y 는 0~1(쪽이나 그림 안의 자리).
// lb 는 화면 문구(i18n)를 넣은 표: head, file, where, page, line, row, col, pos, view, text. 글은 파일에서 읽은 것이므로 인용 정리는 readReplyQuote 가 한다
// @MX:ANCHOR [prev-pin-quote] 짚은 곳을 세션에 넘길 인용 글
// @MX:SPEC docs/specs/file-preview.md
function prevPinQuote(pin, lb) {
  const p = pin && typeof pin === 'object' ? pin : {}; const L = lb && typeof lb === 'object' ? lb : {};
  const f = (k, v) => String(L[k] || '').replace('{n}', () => String(v)); // 함수로 넣는다: 파일 글의 $& 같은 문자가 치환 규칙으로 읽히지 않게
  const pct = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  const lines = [String(L.head || '')];
  const name = String(p.name || '').replace(/\s+/g, ' ').trim(); const dir = String(p.dir || '').replace(/\s+/g, ' ').trim();
  if (name) lines.push(f('file', (dir ? dir.replace(/\/$/, '') + '/' : '') + name));
  const where = [];
  if (Number.isInteger(p.page) && p.page > 0) where.push(f('page', p.page));
  if (Number.isInteger(p.line) && p.line > 0) where.push(f('line', p.line));
  if (Number.isInteger(p.row) && p.row > 0) where.push(f('row', p.row));
  if (typeof p.col === 'string' && p.col.trim()) where.push(f('col', prevPinText(p.col)));
  if (Number.isFinite(p.x) && Number.isFinite(p.y)) where.push(String(L.pos || '').replace('{x}', () => String(pct(p.x))).replace('{y}', () => String(pct(p.y))) + (p.view ? ' ' + String(L.view || '') : ''));
  if (where.length) lines.push(String(L.where || '') + where.join(', '));
  const t = prevPinText(p.text);
  if (t) lines.push(f('text', t));
  return lines.filter((l) => l.trim() !== '').join('\n');
}
function validOpenToken(t) { return typeof t === 'string' && /^[0-9a-f]{24}$/.test(t); }
function readOpenFailKey() { return 'read.open.fail'; }

// ---- 지난 대화 창 ----
// 닫은 대화 기록(data/past-sessions.json): 앱이 작업 공간을 닫을 때 세션 id·폴더·제목·시각만 적는다. 대화 내용은 적지 않는다.
const PAST_FILE_MAX = 200;
const PAST_LIST_MAX = 50;
const PAST_TITLE_MAX = 80;
const PAST_MAX_BYTES = 256 * 1024;
const PAST_SCAN_MAX = 200; // 한 폴더에서 목록에 올리는 대화 기록 파일 수(새것부터)
const PAST_PEEK_BYTES = 64 * 1024; // 제목을 찾으려고 기록 파일의 끝과 처음에서 읽는 양
// 대화 기록 글 조각에서 목록 제목을 찾는다(순수). 사용자가 붙인 제목 > Claude 가 붙인 제목(마지막 것) > 첫 질문 순이다. 없으면 ''.
//  조각의 처음·끝에서 잘린 줄은 JSON 이 아니므로 건너뛴다. 제목 줄과 사용자 줄만 해석하고 돌려주는 것은 제목 한 줄뿐이다
//  titleOnly: 붙인 제목만 찾는다(긴 파일의 끝 조각용. 끝 조각의 사용자 글은 첫 질문이 아니다)
function pastTitleFromChunk(text, titleOnly) {
  if (typeof text !== 'string') return '';
  const clean = (raw) => [...cleanQuestText((raw.length > 4000 ? raw.slice(0, 4000) : raw).replace(/\s+/g, ' '))].slice(0, PAST_TITLE_MAX).join('').trim();
  let custom = ''; let ai = ''; let user = '';
  for (const line of text.split('\n')) {
    const isTitle = line.includes('-title"'); const isUser = titleOnly !== true && !user && line.includes('"type":"user"');
    if (!isTitle && !isUser) continue;
    let o = null; try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== 'object') continue;
    if (o.type === 'custom-title' && typeof o.customTitle === 'string') custom = clean(o.customTitle) || custom;
    else if (o.type === 'ai-title' && typeof o.aiTitle === 'string') ai = clean(o.aiTitle) || ai;
    else if (isUser && o.type === 'user' && o.isSidechain !== true && o.isMeta !== true && o.isCompactSummary !== true && o.message && typeof o.message === 'object') {
      const c = o.message.content;
      const parts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((p) => p && p.type === 'text' && typeof p.text === 'string').map((p) => p.text) : [];
      const hit = parts.map((p) => p.trim()).find((p) => p && !p.startsWith('<') && !p.startsWith('[Request interrupted')); // <command-name> 같은 꼬리표 글과 중단 표시는 질문이 아니다
      if (hit) user = clean(hit);
    }
  }
  return custom || ai || user;
}
function pastRecOk(r) {
  if (!r || typeof r !== 'object' || !validSessionUuid(r.sid) || !validSrcCwd(r.cwd)) return false;
  if (typeof r.title !== 'string' || !r.title || [...r.title].length > PAST_TITLE_MAX || hasBadChars(r.title) || /[\r\n]/.test(r.title)) return false;
  return Number.isFinite(r.at) && r.at > 0;
}
// 파일 글 -> 기록 목록(새것이 앞). 꼴이 틀린 항목은 버리고, 파일이 망가졌으면 빈 목록
function pastParse(text) {
  let o = null;
  try { o = JSON.parse(text); } catch { return []; }
  if (!o || o.version !== 1 || !Array.isArray(o.list)) return [];
  const seen = new Set(); const out = [];
  for (const r of o.list) {
    if (!pastRecOk(r) || seen.has(r.sid)) continue;
    seen.add(r.sid); out.push({ sid: r.sid, cwd: r.cwd, title: r.title, at: r.at });
    if (out.length >= PAST_FILE_MAX) break;
  }
  return out;
}
// 기록 하나를 맨 앞에 넣는다. 같은 세션은 한 줄로 합치고 상한을 넘으면 오래된 것을 버린다. 꼴이 틀리면 목록을 그대로 돌려준다
function pastPut(list, rec, max = PAST_FILE_MAX) {
  const cur = Array.isArray(list) ? list : [];
  if (!pastRecOk(rec)) return cur;
  return [{ sid: rec.sid, cwd: rec.cwd, title: rec.title, at: rec.at }, ...cur.filter((x) => x && x.sid !== rec.sid)].slice(0, Math.max(1, max));
}
// 파일 글. 크기 상한(PAST_MAX_BYTES)을 넘으면 오래된 줄부터 버린다(넘은 채로 쓰면 다음 읽기가 파일을 통째로 버린다)
function pastJson(list) {
  let keep = (Array.isArray(list) ? list : []).filter(pastRecOk).slice(0, PAST_FILE_MAX);
  for (;;) {
    const body = JSON.stringify({ version: 1, list: keep }) + '\n';
    if (Buffer.byteLength(body, 'utf8') <= PAST_MAX_BYTES || keep.length === 0) return body;
    keep = keep.slice(0, Math.max(0, keep.length - Math.max(1, Math.ceil(keep.length / 10))));
  }
}
function readPastFile(file, uid) {
  const fs = require('fs');
  let fd = null;
  try {
    const lst = fs.lstatSync(file);
    if (!lst.isFile() || lst.size > PAST_MAX_BYTES || lst.uid !== uid || (lst.mode & 0o022) !== 0) return [];
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > PAST_MAX_BYTES || st.uid !== uid) return [];
    return pastParse(fs.readFileSync(fd, 'utf8'));
  } catch { return []; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}
function savePastFile(file, list) { return writeTextAtomic(file, pastJson(list), 'past-sessions'); }
// 목록의 뼈대(순수). 한 줄은 세션 uuid 하나다. 제목은 대화 기록 파일 > 열린 작업 공간 > 닫은 기록 > 할 일 제목 키 순으로 쓴다. 마지막 시각 순으로 줄 세운다.
//  files: [{ sid, cwd, title, atMs }](대화 기록 파일에서 얻은 것), open: [{ sid, cwd, title, atMs, wsId }], closed: pastParse 결과, todos: parseTodoSrc 결과({ at(초), sid, cwd, key })
function pastMerge({ files, open, closed, todos, max } = {}) {
  const by = new Map();
  const put = (sid, cwd, title, atMs, rank, wsId) => {
    if (!validSessionUuid(sid) || !validSrcCwd(cwd) || typeof title !== 'string' || !title || hasBadChars(title)) return;
    const at = Number.isFinite(atMs) && atMs > 0 ? atMs : 0;
    const cur = by.get(sid);
    if (!cur) { by.set(sid, { sid, cwd, title: [...title].slice(0, PAST_TITLE_MAX).join(''), atMs: at, rank, wsId: wsId || null, closedAt: rank === 1 ? at : 0 }); return; }
    if (rank === 1 && at > cur.closedAt) cur.closedAt = at;
    if (rank < cur.rank) { cur.cwd = cwd; cur.title = [...title].slice(0, PAST_TITLE_MAX).join(''); cur.rank = rank; }
    if (wsId && !cur.wsId) cur.wsId = wsId;
    if (at > cur.atMs) cur.atMs = at;
  };
  for (const f of Array.isArray(files) ? files : []) if (f) put(f.sid, f.cwd, f.title, f.atMs, -1, null);
  for (const w of Array.isArray(open) ? open : []) if (w) put(w.sid, w.cwd, w.title, w.atMs, 0, validWsId(w.wsId) ? w.wsId : null);
  for (const r of Array.isArray(closed) ? closed : []) if (r) put(r.sid, r.cwd, r.title, r.at, 1, null);
  for (const e of Array.isArray(todos) ? todos : []) if (e) put(e.sid, e.cwd, e.key, Number.isFinite(e.at) ? e.at * 1000 : 0, 2, null);
  const lim = Number.isSafeInteger(max) && max > 0 ? Math.min(max, PAST_SCAN_MAX) : PAST_LIST_MAX;
  return [...by.values()].sort((a, b) => b.atMs - a.atMs).slice(0, lim).map((x) => ({ sid: x.sid, cwd: x.cwd, title: x.title, atMs: x.atMs, wsId: x.wsId, closedAt: x.closedAt }));
}
// 한 줄의 표시(순수). dec 는 decideTodoOpen 의 결과다. 기록 파일이 없는 대화는 이어 열 수 없으므로 줄을 만들지 않는다(null)
//  chip: 'open'(열려 있음) | 'old'(2일 지남) | 'nofolder'(폴더 없음) | ''
function pastRowView(row, dec) {
  if (!row || !dec) return null;
  const chip = dec.action === 'switch' ? 'open' : dec.action === 'resume' ? '' : dec.reason === 'too-old' ? 'old' : dec.reason === 'no-folder' ? 'nofolder' : null;
  if (chip === null) return null;
  const folder = String(row.cwd).split('/').filter(Boolean).pop() || '/';
  const atMs = chip !== 'open' && Number.isFinite(dec.lastMs) && dec.lastMs > 0 ? dec.lastMs : row.atMs || 0; // 닫힌 대화는 기록 파일의 마지막 시각을 보인다(닫은 시각이 아니다)
  return { sid: row.sid, title: row.title, folder, atMs, chip };
}
// 지난 시간 표기(순수): { unit: 'now'|'min'|'hour'|'day', n } | null(시각 모름)
function pastAgo(atMs, nowMs) {
  if (!Number.isFinite(atMs) || atMs <= 0 || !Number.isFinite(nowMs)) return null;
  const s = Math.max(0, Math.floor((nowMs - atMs) / 1000));
  if (s < 60) return { unit: 'now', n: 0 };
  if (s < 3600) return { unit: 'min', n: Math.floor(s / 60) };
  if (s < 86400) return { unit: 'hour', n: Math.floor(s / 3600) };
  return { unit: 'day', n: Math.min(99, Math.floor(s / 86400)) };
}
// 「다른 곳에서 열려 있을 수 있다」 확인을 건너뛰어도 되는가(순수): 앱이 그 작업 공간을 닫은 시각이 기록의 마지막 시각보다 뒤면 앱이 스스로 닫은 대화다
function pastSkipRecent(closedAt, lastMs) { return Number.isFinite(closedAt) && Number.isFinite(lastMs) && closedAt > 0 && closedAt >= lastMs; }
const PAST_REASONS = ['invalid', 'stale', 'busy-ui', 'max', 'not-ready', 'no-folder', 'no-transcript', 'dir'];
function pastNoticeKey(reason) { return 'past.err.' + (PAST_REASONS.includes(reason) ? reason : 'invalid'); }
// realFile 이 realBase(예: ~/.claude/projects 의 realpath) 아래에 있는지(문자열 비교; realpath 는 호출 쪽)
function pathInside(realFile, realBase) {
  return typeof realFile === 'string' && typeof realBase === 'string' && realBase.length > 1 && realFile.startsWith(realBase.endsWith('/') ? realBase : realBase + '/');
}
// transcript 꼬리 텍스트 -> 마지막 assistant 항목의 message.model(없으면 null). <synthetic> 제외
function parseTranscriptModel(text, truncated = false) {
  if (typeof text !== 'string') return null;
  const rows = text.split(/\r?\n/);
  if (truncated) rows.shift(); // 잘린 첫 줄 버림
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!r || r.length > 1 << 20 || r.indexOf('"model"') < 0) continue;
    let o; try { o = JSON.parse(r); } catch { continue; }
    const m = o && typeof o === 'object' && o.message && typeof o.message === 'object' ? o.message : null;
    if (!m || (o.type !== 'assistant' && m.role !== 'assistant')) continue;
    if (validModelId(m.model) && m.model !== '<synthetic>') return m.model;
  }
  return null;
}
// .claude/agents/*.md frontmatter -> {name, model}|null. 이름·모델 형식이 틀리면 null
const AGENT_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/;
function parseAgentFile(text) {
  if (typeof text !== 'string') return null;
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return null;
  const f = {};
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^(name|model):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (k) f[k[1]] = k[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  if (f.model === undefined || f.model === '') f.model = 'inherit'; // model 없음 = 마루와 같은 모델
  if (!AGENT_NAME_RE.test(f.name || '') || !validModelId(f.model)) return null;
  return { name: f.name, model: f.model };
}
// 이 저장소를 고치는 개발용 에이전트 세 개(dev-impl, dev-review, dev-scout)는 기본 팀 목록에 보이지 않는다. 사용자의 다른 dev-* 에이전트는 보인다
const DEV_AGENT_NAMES = ['dev-impl', 'dev-review', 'dev-scout'];
function isDevAgentName(name) { return typeof name === 'string' && DEV_AGENT_NAMES.includes(name); }
const PARTY_MAX = 12;
const PARTY_ROLES = ['scout', 'worker', 'expert'];
const DEFAULT_AGENTS = [{ name: 'scout', model: 'haiku' }, { name: 'worker', model: 'sonnet' }, { name: 'expert', model: 'opus' }];
// 읽은 에이전트 목록 -> 파티(마루 제외). 비면 기본 3개. 이름이 겹치면 앞의 것만. 역할 이름은 아는 이름만
function buildAgentParty(agents) {
  const seen = new Set(); const out = [];
  for (const a of Array.isArray(agents) ? agents : []) {
    if (!a || !AGENT_NAME_RE.test(a.name || '') || isDevAgentName(a.name) || !validModelId(a.model) || seen.has(a.name)) continue;
    seen.add(a.name); out.push({ name: a.name, roleKey: PARTY_ROLES.includes(a.name) ? a.name : null, model: a.model === 'inherit' ? 'inherit' : shortModelName(a.model) }); // 'inherit' 는 main 이 마루 줄의 모델로 바꾼다
    if (out.length >= PARTY_MAX) break;
  }
  const rank = (x) => { const i = PARTY_ROLES.indexOf(x.name); return i < 0 ? PARTY_ROLES.length : i; };
  out.sort((x, y) => rank(x) - rank(y)); // 아는 역할(scout, worker, expert)을 앞에, 나머지는 읽은 순서(안정 정렬)
  return out.length ? out : DEFAULT_AGENTS.map((a) => ({ name: a.name, roleKey: a.name, model: a.model }));
}
// ---- 읽기 화면의 mermaid 그림(§31): 그릴지 정하는 순수 판정. 그리기 자체는 격리 프레임(renderer/mermaid-frame.html)이 한다 ----
const MERMAID_CODE_MAX = 20000;
const MERMAID_PER_ANSWER = 6;
const MERMAID_TIMEOUT_MS = 5000;
const MERMAID_W_MAX = 20000;
const MERMAID_H_MAX = 20000;
// 코드 블록 하나를 그림으로 그릴지 판정한다. drawn: 이 답변에서 이미 그리기로 한 그림 수. 반환 { draw, why } (why: 'lang'|'open'|'cut'|'empty'|'size'|'count'|'')
// @MX:ANCHOR [read-mermaid] mermaid 블록을 그릴지 정한다(격리 프레임에 그리게 하는 쪽은 렌더러)
// @MX:SPEC docs/specs/reading-view.md
function mermaidDrawVerdict(b, drawn) {
  if (!b || typeof b !== 'object' || b.t !== 'code') return { draw: false, why: 'lang' };
  if (typeof b.lang !== 'string' || b.lang.trim().toLowerCase() !== 'mermaid') return { draw: false, why: 'lang' };
  if (b.open === true) return { draw: false, why: 'open' };
  if (b.cut === true) return { draw: false, why: 'cut' };
  const text = typeof b.text === 'string' ? b.text : '';
  if (text.trim() === '') return { draw: false, why: 'empty' };
  if (text.length > MERMAID_CODE_MAX) return { draw: false, why: 'size' };
  if (!Number.isInteger(drawn) || drawn < 0 || drawn >= MERMAID_PER_ANSWER) return { draw: false, why: 'count' };
  return { draw: true, why: '' };
}
// 프레임이 보낸 값 -> { ok:true, width, height } | { ok:false } | null(형이 틀림). id 가 기대한 값과 같아야 하고 수는 유한하며 범위 안이어야 한다. 이 밖의 필드는 버린다
function mermaidReply(v, id) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.id !== id) return null;
  if (v.ok === false) return { ok: false };
  if (v.ok !== true) return null;
  const w = v.width; const h = v.height;
  if (typeof w !== 'number' || typeof h !== 'number' || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (w < 1 || w > MERMAID_W_MAX || h < 1 || h > MERMAID_H_MAX) return null;
  return { ok: true, width: Math.ceil(w), height: Math.ceil(h) };
}
// 그림을 눌렀다는 프레임의 {id, open:true} 인지. 키가 id 와 open 둘뿐이고 id 가 기대한 값, open 이 true 일 때만 맞다
function mermaidOpenMsg(v, id) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const ks = Object.keys(v);
  return ks.length === 2 && ks.includes('id') && ks.includes('open') && v.id === id && v.open === true;
}
const MERMAID_COLOR_KEYS = ['bg', 'box', 'box2', 'line', 'line2', 'ink', 'soft', 'mute', 'or', 'pos', 'neg', 'warn', 'data'];
const MERMAID_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
// 색 값 모음 -> 허용한 키와 #RRGGBB 형식만 남긴 객체. 형이 틀린 값은 뺀다
function mermaidColors(c) {
  const o = {};
  if (!c || typeof c !== 'object') return o;
  for (const k of MERMAID_COLOR_KEYS) if (typeof c[k] === 'string' && MERMAID_COLOR_RE.test(c[k].trim())) o[k] = c[k].trim();
  return o;
}
// 프레임이 "스크립트가 실렸다"고 한 번 보내는 {ready:true} 인지. 이 밖의 필드가 있으면 거부한다
function mermaidReadyMsg(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && v.ready === true && Object.keys(v).length === 1;
}
// 코드 글의 짧은 해시(FNV-1a 32비트 + 길이). 그림 상자 열쇠에 쓴다
function mermaidCodeHash(s) {
  const t = typeof s === 'string' ? s : '';
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36) + '.' + t.length.toString(36);
}
// 그림 상자를 다시 그릴 때 알아보는 열쇠: 대화(세션) 식별 + 답변 식별 + 답변 안의 그림 순서 + 코드 해시. 하나라도 다르면 다른 상자다. 쓸 수 없는 입력은 ''
function mermaidBoxKey(sess, ans, idx, code) {
  if (typeof sess !== 'string' || sess === '' || typeof ans !== 'string' || ans === '' || !Number.isInteger(idx) || idx < 0 || typeof code !== 'string') return '';
  return sess + '|' + ans + '|' + idx + '|' + mermaidCodeHash(code);
}
// 격리 프레임 전용 주소 체계(maru-mm): 내줄 주소는 이 세 개뿐이다. 주소 문자열 -> 허용 목록의 키 | null
// 정확히 같은 문자열만 받는다(쿼리·조각·`..`·퍼센트 인코딩·다른 호스트·다른 경로는 모두 null)
const MERMAID_FRAME_URLS = new Map([
  ['maru-mm://frame/index.html', 'index.html'],
  ['maru-mm://frame/mermaid-frame.js', 'mermaid-frame.js'],
  ['maru-mm://frame/vendor/mermaid.min.js', 'vendor/mermaid.min.js'],
]);
function mermaidFrameKey(u) {
  if (typeof u !== 'string') return null;
  const k = MERMAID_FRAME_URLS.get(u);
  return k === undefined ? null : k;
}
// 격리 프레임 문서의 CSP(응답 머리와 mermaid-frame.html 의 메타가 같은 값). 'self' 는 불투명 출처에서 맞지 않아 체계+호스트로 적는다
const MERMAID_FRAME_CSP = "default-src 'none'; script-src maru-mm://frame; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
// PDF 격리 프레임(app-shell R18): 정해진 네 주소만 내준다. CMap·표준 글꼴은 주소로 받지 않고 IPC(files:pdf-asset)로 이름만 받는다
const PDF_FRAME_URLS = new Map([
  ['maru-mm://pdf/index.html', 'pdf:index.html'],
  ['maru-mm://pdf/pdf-frame.js', 'pdf:pdf-frame.js'],
  ['maru-mm://pdf/vendor/pdfjs/pdf.min.js', 'pdf:vendor/pdfjs/pdf.min.js'],
  ['maru-mm://pdf/vendor/pdfjs/pdf.worker.min.js', 'pdf:vendor/pdfjs/pdf.worker.min.js'],
]);
function pdfFrameKey(u) { if (typeof u !== 'string') return null; const k = PDF_FRAME_URLS.get(u); return k === undefined ? null : k; }
const PDF_FRAME_CSP = "default-src 'none'; script-src maru-mm://pdf; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src 'none'; worker-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const PDF_BYTES_MAX = 50 * 1024 * 1024; // 앱 안에서 그리는 PDF 크기 상한
// @MX:ANCHOR [pdf-link] PDF 속 링크로 열 주소 확인
// @MX:SPEC docs/specs/file-preview.md
// PDF 속 링크로 열 주소: http·https·mailto 만, 아이디·비밀번호가 든 주소와 제어 문자는 거절. 아니면 null
function pdfLinkUrl(u) {
  if (typeof u !== 'string' || !u || u.length > 2000 || /[\p{Cc}\p{Cf}\s]/u.test(u)) return null;
  let x; try { x = new URL(u); } catch { return null; }
  if (x.username || x.password) return null;
  if (x.protocol === 'mailto:') return x.pathname ? x.href : null;
  return (x.protocol === 'https:' || x.protocol === 'http:') && x.hostname ? x.href : null;
}
// pdf.js 가 달라는 자원 이름: cmap 은 영문·숫자·-·. 의 이름 + .bcmap 을 붙여 cmaps/ 에서, font 는 standard_fonts/ 의 파일 이름 그대로. 경로 마디·숨김 파일은 받지 않는다
function pdfAssetName(kind, name) {
  if (typeof name !== 'string' || name.length > 80 || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null;
  if (kind === 'cmap') { const n = name.endsWith('.bcmap') ? name : name + '.bcmap'; return /^[A-Za-z0-9][A-Za-z0-9._-]*\.bcmap$/.test(n) ? 'cmaps/' + n : null; }
  if (kind === 'font') return /^[A-Za-z0-9][A-Za-z0-9._-]*\.(pfb|ttf|otf)$/.test(name) ? 'standard_fonts/' + name : null;
  return null;
}
// 서브에이전트 종류 목록(파일마다 하나) -> [{type, count}] (처음 나온 순서)
const SUB_TYPE_RE = /^[A-Za-z0-9_:.-]{1,64}$/;
function summarizeSubs(types) {
  const m = new Map();
  for (const t of Array.isArray(types) ? types : []) if (typeof t === 'string' && SUB_TYPE_RE.test(t)) m.set(t, (m.get(t) || 0) + 1);
  return [...m].map(([type, count]) => ({ type, count }));
}
function validSubFileName(n) { return typeof n === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(n); }
function parseSubType(text) {
  if (typeof text !== 'string' || text.length > 256) return null;
  const t = text.split(/\r?\n/)[0];
  return SUB_TYPE_RE.test(t) ? t : null;
}
const SQUADS_MAX = 12;
const SQUAD_MEMBERS_MAX = 6;
const SQUAD_NAME_MAX = 24;
const SQUAD_DESC_MAX = 200;
const SQUAD_META_MAX_BYTES = 256 * 1024;
const SQUAD_SCAN_MAX = 64; // 앞에서부터 이만큼만 훑는다
const SQUAD_MODELS = ['haiku', 'sonnet', 'opus', 'inherit'];
const SQUAD_RESERVED_ROLES = ['lead', 'session', 'squad']; // squads.py RESERVED_ROLES 와 같다
const squadRoleReserved = (r) => SQUAD_RESERVED_ROLES.includes(r) || r.endsWith('-lead') || r.endsWith('-session'); // squads.py role_reserved
function squadText(s, max, min) { // 보이지 않는 문자·제어문자가 있거나 앞뒤 공백이 있으면 거부
  if (typeof s !== 'string' || hasBadChars(s) || s !== s.trim()) return null;
  const n = [...s].length;
  return n >= min && n <= max ? s : null;
}
function validSquad(o) {
  if (!isPlainObject(o) || typeof o.slug !== 'string' || !SQUAD_SLUG_RE.test(o.slug)) return null;
  const name = squadText(o.name, SQUAD_NAME_MAX, 1);
  const description = squadText(o.description, SQUAD_DESC_MAX, 0);
  if (name === null || description === null || (o.source !== 'builtin' && o.source !== 'personal')) return null;
  const lead = o.lead;
  if (!isPlainObject(lead) || lead.agent !== 'sq-' + o.slug + '-lead' || !SQUAD_MODELS.includes(lead.model)) return null;
  if (!Array.isArray(o.members) || o.members.length > SQUAD_MEMBERS_MAX) return null;
  const members = []; const roles = new Set();
  for (const m of o.members) {
    if (!isPlainObject(m) || typeof m.role !== 'string' || !SQUAD_SLUG_RE.test(m.role) || squadRoleReserved(m.role) || roles.has(m.role)) continue;
    if (m.agent !== 'sq-' + o.slug + '-' + m.role || !SQUAD_MODELS.includes(m.model)) continue;
    roles.add(m.role); members.push({ role: m.role, agent: m.agent, model: m.model });
  }
  return { slug: o.slug, name, description, personal: o.source === 'personal', lead: { agent: lead.agent, model: lead.model }, members };
}
function parseSquadMeta(text) {
  if (typeof text !== 'string' || text.length > SQUAD_META_MAX_BYTES) return [];
  let o; try { o = JSON.parse(text); } catch { return []; }
  if (!isPlainObject(o) || !Array.isArray(o.squads)) return [];
  const out = []; const seen = new Set();
  for (const e of o.squads.slice(0, SQUAD_SCAN_MAX)) {
    if (out.length >= SQUADS_MAX) break;
    const v = validSquad(e);
    if (!v || seen.has(v.slug)) continue;
    seen.add(v.slug); out.push(v);
  }
  return out;
}
// 검증된 스쿼드 -> 화면용 묶음. 모델 'inherit' 는 마루 줄의 모델(leadModel)로 바꾼다. 줄: { agent, lead, role(총괄이면 null), model }
function squadView(squads, leadModel) {
  const mdl = (m) => (m === 'inherit' ? leadModel || '—' : m);
  return (Array.isArray(squads) ? squads : []).map((q) => ({
    slug: q.slug, name: q.name, personal: q.personal,
    rows: [{ agent: q.lead.agent, lead: true, role: null, model: mdl(q.lead.model) }, ...q.members.map((m) => ({ agent: m.agent, lead: false, role: m.role, model: mdl(m.model) }))],
  }));
}
// 작업 공간에 저장된 팀(slug)이 지금 설치된(검증을 통과한) 스쿼드 목록에 있을 때만 { slug, name }. 없으면 null: 래퍼가 무시할 팀을 칩으로 내세우지 않는다(순수)
function teamChip(slug, squads) {
  if (typeof slug !== 'string' || !SQUAD_SLUG_RE.test(slug)) return null;
  const q = (Array.isArray(squads) ? squads : []).find((x) => x && x.slug === slug && typeof x.name === 'string' && x.name);
  return q ? { slug, name: q.name } : null;
}
// 하위 세션 진입용 에이전트(sq-<slug>-session)는 서브에이전트로 도는 멤버가 아니다: 임시 줄로 보이지 않게 건너뛴다
const SESSION_AGENT_RE = /^sq-[a-z0-9][a-z0-9-]*-session$/;
// 서브에이전트 종류 -> 개수(Map), 알려진 줄에 붙고 남은 것(임시 줄 후보)
function matchSubs(subs, knownNames) {
  const counts = new Map(); const extra = [];
  const known = new Set(knownNames);
  for (const s of Array.isArray(subs) ? subs : []) {
    if (!s || typeof s.type !== 'string' || !SUB_TYPE_RE.test(s.type) || !Number.isInteger(s.count) || s.count < 1 || s.count > 32) continue;
    if (SESSION_AGENT_RE.test(s.type)) continue;
    counts.set(s.type, s.count);
    if (!known.has(s.type)) extra.push({ type: s.type, count: s.count });
  }
  return { counts, extra };
}
// 스쿼드 묶음을 펼칠지: 사용자가 직접 정했으면 그대로, 아니면 그 스쿼드의 에이전트가 돌 때만
function squadOpen(userChoice, active) { return typeof userChoice === 'boolean' ? userChoice : !!active; }
// 칸 변수 -> `env K=V ... ` (없으면 ''). 허용 이름만, 값은 셸 인용. 로그인 셸의 프로필이 export 로 덮어쓰지 못하게 claude 바로 앞에 붙인다
const SPACE_LAUNCH_KEYS = ['CLAUDE_CONFIG_DIR', 'MARU_DATA', 'MARU_SPACE', 'MARU_SPACE_NAME', 'MARU_SPACE_READS'];
function spaceLaunchVars(v) {
  if (!v || typeof v !== 'object') return '';
  const parts = [];
  for (const k of SPACE_LAUNCH_KEYS) if (typeof v[k] === 'string' && !/[\r\n\0]/.test(v[k]) && v[k].length <= 8192) parts.push(k + '=' + (v[k] === '' ? "''" : shellQuote(v[k])));
  return parts.length ? 'env ' + parts.join(' ') + ' ' : '';
}
// 작업 공간에서 claude 를 띄우는 한 줄(셸에 쓴다). wrapper = 저장소의 maru-claude.sh 절대 경로(없거나 이상하면 null -> 그냥 claude)
// resumeId(선택): 있으면 소문자 uuid 형식이어야 하고(아니면 null — 호출 쪽은 실행하지 않는다) `--resume <uuid>` 를 붙인다. 래퍼는 받은 인자를 그대로 claude 에 넘긴다.
// claudeBin(선택): resolveClaude() 가 찾은 절대 경로. 유효하면(래퍼와 같은 검증, 폴더가 "/" 이거나 ":" 를 품으면 제외) 사용자 셸의 PATH 에 claude 가 없어도 뜨게
// PATH 맨 뒤에 그 폴더를 덧붙인다(앞이 아니라 뒤: 사용자 도구를 가리지 않는다). `[ -x bin ] || command -v claude` 라서 저장된 경로가 낡았어도 PATH 의 claude 가 있으면 그대로 간다.
// 실행 대상은 래퍼(있으면) 아니면 이름 claude — 사용자 셸이 고른 claude 가 먼저고 덧붙인 폴더는 대비책이다. 래퍼가 이름으로 부르는 claude 도 같은 PATH 로 찾는다. { } 묶음은 쓰지 않는다(fish 호환).
// 맨 앞 \x15(Ctrl-U)는 셸에 이미 쳐 둔 글자가 이 줄과 섞이지 않게 줄을 지운다(예전 형태에도 붙였다: 이 변경이 예전 형태의 유일한 차이).
const FORK_FLAG = ' --fork-session'; // 갈래(child R38)
// @MX:ANCHOR [shell-launch-command] 셸에 쓸 claude 실행 한 줄을 만든다
// @MX:SPEC docs/specs/app-shell.md
// fork(R38): 참이면 resumeId 대화를 복사한 새 세션으로 연다(--resume <id> + FORK_FLAG). resumeId 가 없으면 거부(null). 이 플래그를 붙이는 곳은 여기 하나다
function claudeLaunchCommand(sid, wrapper, resumeId, freshId, claudeBin, pick, spaceVars, fork) {
  const pathOk = (p) => typeof p === 'string' && p.startsWith('/') && p.length <= 1024 && !hasBadChars(p) && !/[\r\n]/.test(p);
  const ok = pathOk(wrapper);
  const has = (v) => v !== undefined && v !== null;
  if ((has(resumeId) && !validSessionUuid(resumeId)) || (has(freshId) && !validSessionUuid(freshId)) || (has(resumeId) && has(freshId))) return null; // 둘 다 주면 거부(--resume 과 --session-id 는 함께 쓰지 않는다)
  if (pick === true && (has(resumeId) || has(freshId))) return null;
  if (fork === true && !resumeId) return null;
  const arg = pick === true ? ' --resume' : resumeId ? ' --resume ' + resumeId + (fork === true ? FORK_FLAG : '') : freshId ? ' --session-id ' + freshId : ''; // freshId: 새 세션에 앱이 정한 uuid(그 작업 공간의 claudeSid)
  const env = sid ? 'MARU_APP_SESSION=' + sid + ' ' : '';
  const sv = spaceLaunchVars(spaceVars); // 칸 변수는 명령 바로 앞에 붙여 셸 프로필의 export 보다 나중에 적용되게 한다
  if (pathOk(claudeBin)) {
    const dir = require('path').dirname(claudeBin);
    if (dir !== '/' && !dir.includes(':') && pathOk(dir)) return '\x15[ -x ' + shellQuote(claudeBin) + ' ] || command -v claude >/dev/null || exit 127; ' + env + 'PATH="$PATH":' + shellQuote(dir) + ' exec ' + sv + (ok ? shellQuote(wrapper) : 'claude') + arg + ' ; exit 127\r';
  }
  return '\x15command -v claude >/dev/null && ' + env + 'exec ' + sv + (ok ? shellQuote(wrapper) : 'claude') + arg + ' ; exit 127\r'; // exec 가 안 되면(claude 없음·실패) 셸이 남지 않게 끝낸다(남은 셸에 문장을 채우는 사고 방지). 종료 코드 127 은 렌더러가 "claude 를 찾지 못함" 으로 알린다
}

// 마루 저장소 위치 찾기. 순서: MARU_HOME -> ~/.config/maru/root 첫 줄 -> (패키징 안 됨) appDir/.. -> ~/maru -> ~/.maru(managed)
// io: { readConfig(): string|null, isRepo(dir): boolean }. 후보는 절대경로이고 isRepo 통과해야 채택.
// @MX:ANCHOR [shell-root-resolve] 저장소 위치를 순서대로 찾는다
// @MX:SPEC docs/specs/app-shell.md
function resolveRoot({ env = {}, home, isPackaged, appDir, io, managedHome }) {
  const path = require('path');
  const expand = (p) => {
    if (typeof p !== 'string') return null;
    p = p.trim();
    if (!p) return null;
    if (p === '~') p = home;
    else if (p.startsWith('~/')) p = path.join(home, p.slice(2));
    return path.isAbsolute(p) ? path.normalize(p) : null;
  };
  let cfg = null;
  try { const t = io.readConfig(); if (typeof t === 'string') cfg = t.split(/\r?\n/)[0]; } catch { /* 없음 */ }
  const cands = [
    ['env', expand(env.MARU_HOME)],
    ['config', expand(cfg)],
    ['app', isPackaged ? null : (appDir ? path.resolve(appDir, '..') : null)],
    ['home', home ? path.join(home, 'maru') : null],
    ['managed', managedHome ? path.normalize(managedHome) : (home ? path.join(home, '.maru') : null)], // 앱이 payload 를 풀어 둔 홈(마커 .maru-managed)
  ];
  for (const [source, dir] of cands) {
    if (!dir) continue;
    let ok = false;
    try { ok = io.isRepo(dir) === true && (source !== 'managed' || !io.isManaged || io.isManaged(dir) === true); } catch { ok = false; }
    if (ok) return { root: dir, source };
  }
  return null;
}

// 에이전트 상태 파일(JSON {"state","at"}) -> 'busy'|'idle'|'waiting'|null
const AGENT_STATES = ['busy', 'idle', 'waiting'];
const AGENT_STATE_MAX = 8192; // 훅이 cwd(최대 1024자, 한글이면 바이트가 많다)까지 적어도 들어가는 크기. main 의 읽기 상한과 같다
function parseAgentState(text) {
  if (typeof text !== 'string' || text.length > AGENT_STATE_MAX) return null;
  try {
    const o = JSON.parse(text);
    return o && typeof o === 'object' && AGENT_STATES.includes(o.state) ? o.state : null;
  } catch { return null; }
}

// 상태 기록의 cwd: 절대 경로, 1024자 이하, 제어·서식 문자 없음
function validRecCwd(c) { return typeof c === 'string' && c.length >= 1 && c.length <= 1024 && c.startsWith('/') && !hasBadChars(c); }
// 상태 파일 -> {state, atMs}|null
function parseAgentRecord(text) {
  const state = parseAgentState(text);
  if (!state) return null;
  let atMs = NaN; let o = null;
  try { o = JSON.parse(text); atMs = Date.parse(o.at); } catch { /* 무시 */ }
  const rec = { state, atMs };
  if (o && validTranscriptPath(o.transcript_path)) rec.transcript = o.transcript_path; // 앱 밖에서 쓴 값일 수 있어 다시 검증
  if (o && validModelId(o.model)) rec.model = o.model;
  if (o && validRecCwd(o.cwd)) rec.cwd = o.cwd; // 선택: 훅이 알려 주는 현재 위치(절대 경로). 틀린 값은 버린다
  if (o && Number.isInteger(o.bg) && o.bg >= 1 && o.bg <= 99) rec.bg = o.bg; // 선택: 메인 턴은 끝났고(idle) 백그라운드 서브에이전트가 도는 수. 틀린 값은 버리고 기록은 받는다
  if (o && o.rc === true) rec.rc = true; // 선택: 원격 제어가 연결된 세션의 훅이 적는다. 불리언 true 만 받는다(문자열·숫자는 연결 아님). 없으면 연결 아님
  return rec;
}

// ---- 원격 제어(Remote Control) 토글: 순수 함수 ----
// pty 출력에서 ANSI 를 벗기고, 마커 "/remote-control is active" 가 청크 경계에 걸쳐도 찾도록 짧은 꼬리(256자)만 들고 있다. 임의 바이트에도 안전하다
const RC_TAIL_MAX = 256; const RC_SCAN_MAX = 1 << 20; const RC_MARKER = '/remote-control is active';
function rcScan(tail, data) {
  const t = typeof tail === 'string' ? tail.slice(-RC_TAIL_MAX) : '';
  if (typeof data !== 'string' || !data) return { tail: t, active: false };
  const d = data.length > RC_SCAN_MAX ? data.slice(-RC_SCAN_MAX) : data; // 너무 큰 청크는 끝부분만 본다(메모리·시간 상한)
  let s = t + d;
  s = s.replace(/\x1b\[\d{0,3}C/g, ' ') // 커서 오른쪽 이동은 공백으로 그려지는 일이 있어 공백으로 본다
    .replace(/\x1b\][^\x07\x1b]{0,512}(?:\x07|\x1b\\)/g, '').replace(/\x1bP[^\x1b]{0,512}\x1b\\/g, '')
    .replace(/\x1b\[[0-9;?<>=! ]{0,64}[@-~]/g, '').replace(/\x1b[@-Z\\-_]/g, '');
  // 끝에 잘린 이스케이프는 다음 청크와 이어 벗기도록 꼬리에 남기고, 이번 검색에서는 뺀다
  const cut = /\x1b(?:\[[0-9;?<>=! ]{0,64}|\][^\x07\x1b]{0,512}\x1b?|P[^\x1b]{0,512}\x1b?)?$/.exec(s);
  const held = cut ? cut[0] : ''; if (cut) s = s.slice(0, cut.index);
  s = s.replace(/\s+/g, ' ');
  const i = s.indexOf(RC_MARKER);
  if (i >= 0) return { tail: (s.slice(i + RC_MARKER.length) + held).slice(-RC_TAIL_MAX), active: true }; // 찾은 부분은 버려 같은 줄을 다시 세지 않는다
  return { tail: (s + held).slice(-RC_TAIL_MAX), active: false };
}
// 입력줄에 보내지 않은 글이 있을 수 있는가(추측이다: 마지막 Enter·Ctrl+C·Ctrl+U 뒤에 사용자가 뭔가 눌렀으면 true). 터미널의 자동 응답(포커스·커서 위치·장치 속성·OSC·DCS)은 세지 않는다.
// 방향키(이력 불러오기)·Esc·Tab·Backspace·Shift+Enter(ESC+CR)·붙여넣기도 입력이다. 비우는 것은 Enter(\r)·Ctrl+C·Ctrl+U 뿐이고 덩어리 안에서는 마지막 것이 정한다. 모르겠으면 dirty 를 유지한다
function draftStep(dirty, data) {
  let d = !!dirty;
  if (typeof data !== 'string' || !data) return d;
  const re = /\x1b\[200~[\s\S]*?(?:\x1b\[201~|$)|\x1b\][^\x07\x1b]{0,512}(?:\x07|\x1b\\)|\x1bP[^\x1b]{0,512}\x1b\\|\x1b\[([0-9;?<>=!-\/ ]*)([@-~])|\x1b[\r\n]|[\s\S]/g;
  let m;
  while ((m = re.exec(data)) !== null) {
    const c = m[0];
    if (c.startsWith('\x1b[200~')) d = true; // 붙여넣기: 안의 Enter 는 전송이 아니다
    else if (c.startsWith('\x1b]') || c.startsWith('\x1bP')) continue; // OSC·DCS 응답
    else if (m[2] !== undefined) { // CSI: 응답(?·>·<·= 로 시작, 또는 포커스 I/O·커서 위치 R·장치 속성 c·y·n·t)은 건너뛰고 나머지(방향키·Home/End·Delete·Shift+Tab 등)는 입력
      if (!/^[?<>=]/.test(m[1]) && !(m[1] === '' && (m[2] === 'I' || m[2] === 'O')) && !'Rcynt'.includes(m[2])) d = true;
    } else if (c === '\r' || c === '\x03' || c === '\x15') d = false;
    else d = true; // 글자·Esc·Tab·Backspace·\n·ESC+CR(Shift+Enter) 등 나머지 입력
  }
  return d;
}
// 터미널의 "/remote-control is active" 는 글자일 뿐이라 모델·문서·사용자가 찍어도 나타난다. 사용자가 켜 달라고 한 직후(5분 안)이고 그 뒤에 훅 기록이 아직 없을 때만 증거로 받는다
const RC_MARKER_MS = 5 * 60 * 1000;
function rcMarkerOk({ asked, askedAt, hookAt, now } = {}) {
  if (asked !== 'on' || !Number.isFinite(askedAt) || !Number.isFinite(now)) return false;
  if (!(now - askedAt >= 0 && now - askedAt < RC_MARKER_MS)) return false;
  return !(Number.isFinite(hookAt) && hookAt > askedAt); // 요청보다 새 훅 기록이 있으면 그것이 정한다
}
// 원격 제어 표시 상태. 증거 = 훅 기록의 rc(hookRc, hookAt)와 터미널 마커(seenAt, 켜짐). 시각은 now 로 눌러 미래 시각이 요청을 이기지 못하게 한다.
// 요청(asked, askedAt)보다 새 증거가 요청과 같은 방향이면 증거가 이긴다. 60초 안에서는 증거가 없거나 반대면(연결이 끝나기 전에 쓴 기록일 수 있다) 진행 중으로 본다. 60초 뒤: 새 증거가 있으면 증거, 없고 요청이 바탕과 다르면 unknown
const RC_PENDING_MS = 60000;
function rcView(c) {
  const { hookRc, hookAt, seenAt, asked, askedAt, now } = c || {};
  const fin = Number.isFinite; const cl = (t) => (fin(now) && t > now ? now : t);
  let evAt = -Infinity; let on = false;
  if (typeof hookRc === 'boolean' && fin(hookAt)) { evAt = cl(hookAt); on = hookRc; }
  if (fin(seenAt) && seenAt > 0 && cl(seenAt) >= evAt) { evAt = cl(seenAt); on = true; } // 같은 시각이면 터미널 마커(켜짐)를 따른다
  const base = on ? 'on' : 'off';
  if (!((asked === 'on' || asked === 'off') && fin(askedAt))) return base;
  const newer = evAt > askedAt; const agrees = (asked === 'on') === on;
  if (!fin(now) || now - askedAt < RC_PENDING_MS) return newer && agrees ? base : (asked === 'on' ? 'turning-on' : 'turning-off');
  if (newer) return base;
  return agrees ? base : 'unknown';
}
// 토글 문장을 보내도 되는가: { ok } | { ok:false, reason }.
// view: rcView 결과(진행 중이면 pending, unknown 이면 보내지 않는다). state: busy 는 거부(권한·질문 창이 훅보다 먼저 떠 있을 수 있다), waiting 도 거부.
// idle 은 출력이 READY_QUIET_MS 이상 조용해야 하고, none(훅 기록 전)은 ready(입력줄이 떴다는 fillStep 판정)일 때만
function rcCanSend(c) {
  const { hasTerm, shellFront, bracketed, state, dirty, cc, view, quietMs, ready } = c || {};
  if (!hasTerm || cc !== true) return { ok: false, reason: 'no-session' };
  if (shellFront) return { ok: false, reason: 'shell' };
  if (view === 'turning-on' || view === 'turning-off') return { ok: false, reason: 'pending' };
  if (view === 'unknown') return { ok: false, reason: 'unknown' };
  if (bracketed !== true) return { ok: false, reason: 'not-ready' };
  if (state === 'waiting') return { ok: false, reason: 'waiting' };
  if (state === 'busy') return { ok: false, reason: 'busy' };
  if (state === 'idle') { if (!(Number.isFinite(quietMs) && quietMs >= READY_QUIET_MS)) return { ok: false, reason: 'not-ready' }; }
  else if (state === 'none') { if (ready !== true) return { ok: false, reason: 'not-ready' }; }
  else return { ok: false, reason: 'not-ready' };
  if (dirty) return { ok: false, reason: 'draft' };
  return { ok: true };
}

// 「원격 확인 중」(view 가 unknown)에서 사용자가 확인 창을 승인했을 때 문장을 한 번 더 보내도 되는가. rcCanSend 의 unknown 거부는 그대로 두고, 나머지 조건(세션·셸·입력줄 준비·busy·waiting·조용함·draft)은 모두 rcCanSend 가 지킨다
function rcCanSendConfirmed(c) {
  if (!c || c.view !== 'unknown') return { ok: false, reason: 'invalid' };
  return rcCanSend({ ...c, view: 'off' });
}
// 승인된 재전송의 마지막 판정(확인 창이 닫힌 뒤, 화면을 읽고 난 같은 틱에서): { act:'send', asked } | { act:'refuse', reason }.
// ctx: sendCtxOf 의 입력 + 다시 계산한 view. 표시가 풀렸으면(unknown 이 아니면) 보내지 않는다(resolved). 화면에 빈 입력줄 상자가 없으면 쓰지 않는다(screen: 터미널에 질문 창이 떠 있을 수 있다).
// rcAsked: 앞 요청의 방향. 방향은 앞 요청을 다시 요청한다(off 였으면 off, 아니면 on)
function rcResendVerdict({ ctx, boxOk, rcAsked } = {}) {
  if (!ctx || ctx.view !== 'unknown') return { act: 'refuse', reason: 'resolved' };
  const can = rcCanSendConfirmed(ctx);
  if (!can.ok) return { act: 'refuse', reason: can.reason };
  if (boxOk !== true) return { act: 'refuse', reason: 'screen' };
  return { act: 'send', asked: rcAsked === 'off' ? 'off' : 'on' };
}
// 켜기 요청의 실패 알림을 띄우는 시간의 끝: 요청 뒤 이 시간이 지나면 더 알리지 않는다(자리를 비웠다 돌아와 낡은 알림이 뜨는 것을 막는다)
const RC_FAIL_MAX_MS = 180000;
// 켜기를 요청했는데 꺼짐으로 확정됐는가(이유를 한 번 알릴 때): 요청이 켜기이고, 60초 이상 3분 이하 지났고, 표시가 off 이고, 이 요청 동안 한 번도 on 이 아니었고(seenOn), 이 요청에 아직 알리지 않았을 때만 참. notedAt 은 알린 요청의 askedAt
function rcOnFailed({ asked, askedAt, view, now, seenOn, notedAt } = {}) {
  if (asked !== 'on' || view !== 'off' || seenOn === true) return false;
  if (!Number.isFinite(askedAt) || !Number.isFinite(now) || !(now - askedAt >= RC_PENDING_MS) || now - askedAt > RC_FAIL_MAX_MS) return false;
  return notedAt !== askedAt;
}
// 읽기 입력창 아래 touched 안내의 문구 열쇠: 마지막 터미널 입력의 출처가 앱이 쓴 입력이면 원인을 밝히는 열쇠, 사용자의 직접 입력·모르는 출처면 그대로. 보내기 판정에는 쓰지 않는다
const READ_TOUCH_SRCS = ['rc', 'rate', 'choice', 'stop', 'meet', 'drop', 'sub'];
function readTouchedKey(key, src) { return key === 'touched' && READ_TOUCH_SRCS.includes(src) ? 'touched-' + src : key; }

// idle 이면서 백그라운드 서브에이전트가 도는 수(없으면 0). 기록의 at 이 ttlMs 보다 오래됐으면(SubagentStop 이 안 온 낡은 값) 0
function bgCount(rec, state, now, ttlMs) {
  if (!rec || state !== 'idle' || !Number.isInteger(rec.bg) || rec.bg < 1 || rec.bg > 99) return 0;
  return Number.isFinite(rec.atMs) && Number.isFinite(now) && now - rec.atMs <= ttlMs && rec.atMs - now <= 86400000 ? rec.bg : 0;
}
// 서브에이전트 목록을 보여 줄까: 일하는 중(busy·waiting)이거나, idle 인데 백그라운드 작업이 남아 있을 때
function showSubs(rec, state, now, ttlMs) { return state === 'busy' || state === 'waiting' || bgCount(rec, state, now, ttlMs) > 0; }
// 상태 문구: [i18n 키, 매개변수]. idle + 백그라운드 작업이 있으면 "입력 대기 · 백그라운드 작업 N"
function agentStatusText(k, bg) { return k === 'idle' && Number.isInteger(bg) && bg > 0 ? { key: 'agent.idle.bg', params: { n: bg } } : { key: 'agent.' + k, params: {} }; }

// 앱을 띄운 프로세스가 Claude Code 세션 안이었을 때 물려받는 호스트 환경을 자식(작업 공간 pty·도구)에게 넘기지 않는다. 입력은 바꾸지 않고 복사본을 돌려준다.
// 늘 뺀다: CLAUDECODE, CLAUDE_CODE_*, CLAUDE_AGENT_SDK_*, CLAUDE_EFFORT, CLAUDE_PID, CLAUDE_PREVIEW_*.
// 입력에 CLAUDECODE 또는 CLAUDE_CODE_CHILD_SESSION 이 있었을 때(= 정말 호스트 세션에서 물려받았다)만 추가로: MCP_*, ANTHROPIC_BASE_URL·ANTHROPIC_API_KEY·ANTHROPIC_AUTH_TOKEN·ANTHROPIC_CUSTOM_HEADERS.
// 늘 남긴다: CLAUDE_CONFIG_DIR, MARU_*. (사용자가 셸 프로필에 둔 CLAUDE_CODE_* 설정은 pty 가 로그인 셸이라 프로필을 다시 읽어 돌아온다 — 여기서는 "물려받은 것"만 정리한다.)
const HOST_ENV_ALWAYS = (k) => k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k.startsWith('CLAUDE_AGENT_SDK_') || k === 'CLAUDE_EFFORT' || k === 'CLAUDE_PID' || k.startsWith('CLAUDE_PREVIEW_');
const HOST_ENV_INHERITED = (k) => k.startsWith('MCP_') || k === 'ANTHROPIC_BASE_URL' || k === 'ANTHROPIC_API_KEY' || k === 'ANTHROPIC_AUTH_TOKEN' || k === 'ANTHROPIC_CUSTOM_HEADERS';
function sanitizeHostEnv(env) {
  const src = env && typeof env === 'object' ? env : {};
  const inherited = Object.prototype.hasOwnProperty.call(src, 'CLAUDECODE') || Object.prototype.hasOwnProperty.call(src, 'CLAUDE_CODE_CHILD_SESSION');
  const out = {};
  for (const k of Object.keys(src)) {
    if (k === 'CLAUDE_CONFIG_DIR' || k.startsWith('MARU_')) { out[k] = src[k]; continue; }
    if (HOST_ENV_ALWAYS(k) || (inherited && HOST_ENV_INHERITED(k))) continue;
    out[k] = src[k];
  }
  return out;
}

// 상태 파일의 at 은 초 단위로 잘려 있다(date -u +%S). 파일 mtime 이 at 과 2초 안이면 그 값(ms)으로 다듬어 Esc 시각과 비교한다
function refineAgentAt(rec, mtimeMs) {
  if (!rec || !Number.isFinite(rec.atMs) || !Number.isFinite(mtimeMs)) return rec;
  const d = mtimeMs - rec.atMs;
  return d >= 0 && d < 2000 ? { ...rec, atMs: mtimeMs } : rec;
}

// Esc 로 중단했는데 Stop 훅이 없을 때: busy/waiting 기록보다 Esc 가 나중이고(그 뒤 새 기록 없음), Esc 뒤 delayMs(1.5초)가 지났으면 true.
// 그 사이에 이미 끝나가던 도구가 PostToolUse(busy)를 쓰면 기록이 Esc 보다 새로워 false 가 된다. 다음 프롬프트(UserPromptSubmit)의 busy 도 마찬가지.
const ESC_IDLE_MS = 1500;
function escInterrupted(rec, escAt, now, delayMs = ESC_IDLE_MS) {
  if (!rec || (rec.state !== 'busy' && rec.state !== 'waiting')) return false;
  if (!Number.isFinite(escAt) || escAt <= 0 || !Number.isFinite(rec.atMs) || !Number.isFinite(now)) return false;
  return escAt > rec.atMs && now - escAt >= delayMs;
}

// 터미널에서 Esc 로 끊은 턴의 「보낸 글 되돌리기」 값(순수). 읽기 화면 입력창에 직전에 보낸 글을 다시 채우는 데만 쓴다(터미널에는 쓰지 않는다).
// interrupted = escInterrupted 결과, text = 대화 기록의 마지막 줄이 user 일 때의 글(답변이 없었다). Esc 뒤 ESC_BACK_MS 안에서만 준다 -> { at, text } | null
const ESC_BACK_MS = 60000;
function escBackView(escAt, now, interrupted, text) {
  if (interrupted !== true || !Number.isFinite(escAt) || escAt <= 0 || !Number.isFinite(now) || now - escAt > ESC_BACK_MS) return null;
  if (typeof text !== 'string' || text.trim() === '') return null;
  return { at: escAt, text: text.slice(0, READ_SEND_MAX) };
}

// busy 인데 기록이 오래되고(staleMs) pty 출력도 그동안 없으면 idle 로 낮춘다(Esc 중단 등 Stop 훅이 없는 경우)
// escAt: 이 작업 공간 터미널에서 busy/waiting 중에 사용자가 Esc 를 누른 시각(ms, 앱 메모리에만 둔다). 0 이면 없음
// staleAt: 앱이 이미 끊긴 턴으로 보고 글을 넣은 busy 기록의 시각(TUI.write 가 적는다). 그 글이 화면에 그려지는 출력 때문에 같은 옛 기록이 다시 busy 로 읽히지 않게 한다. 새 기록이 오면 시각이 달라져 저절로 풀린다
function effectiveAgent(rec, now, lastOutputAt, staleMs = 20000, escAt = 0, staleAt = 0) {
  if (!rec) return 'none';
  if (escInterrupted(rec, escAt, now)) return 'idle';
  if (rec.state !== 'busy') return rec.state;
  if (staleAt > 0 && rec.atMs === staleAt) return 'idle';
  const quiet = now - lastOutputAt > staleMs;
  const old = !Number.isFinite(rec.atMs) || now - rec.atMs > staleMs;
  return old && quiet ? 'idle' : 'busy';
}

// MARU_APP_SESSION 형식: [A-Za-z0-9-]{8,64}
const isSessionId = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(s);

function validSkillName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= NAME_MAX &&
    !name.startsWith('.') && !hasBadChars(name) && !/[\/\\]/.test(name);
}

function mergeSkillNames(...lists) {
  const set = new Set();
  for (const l of lists) for (const n of l || []) if (validSkillName(n)) set.add(n);
  return [...set].sort((a, b) => a.localeCompare(b));
}

// pmset -g batt
function parseBattery(out) {
  if (typeof out !== 'string') return null;
  const src = /Now drawing from '([^']+)'/.exec(out);
  const m = /(\d{1,3})%;\s*([^;]+);/.exec(out);
  if (!m) return null;
  return {
    percent: Math.min(100, Number(m[1])),
    state: m[2].trim(),
    onAC: src ? /AC/i.test(src[1]) : null,
  };
}

// 플랜 사용량(data/usage.json, scripts/usage-status.sh 가 statusLine 입력에서 뽑아 쓴다). 숫자만 받는다.
// 입력 {"v":1,"at":<epoch 초>,"five_hour":{"pct":0~100,"resets_at":<epoch 초>},"seven_day":{...}} -> 같은 모양으로 정리해 돌려준다(창은 있는 것만). 쓸 수 없으면 null.
const USAGE_MAX_BYTES = 4096;
const USAGE_KEYS = ['five_hour', 'seven_day'];
function parseUsage(text) {
  if (typeof text !== 'string' || text.length > USAGE_MAX_BYTES) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!num(o.at) || o.at <= 0 || o.at > 4102444800) return null;
  const out = { v: 1, at: Math.floor(o.at) };
  for (const k of USAGE_KEYS) {
    const w = o[k];
    if (!w || typeof w !== 'object' || Array.isArray(w)) continue;
    if (!num(w.pct) || !num(w.resets_at) || w.resets_at <= 0 || w.resets_at > 4102444800) continue;
    out[k] = { pct: Math.min(100, Math.max(0, w.pct)), resets_at: Math.floor(w.resets_at) };
  }
  return out[USAGE_KEYS[0]] || out[USAGE_KEYS[1]] ? out : null;
}
// parseUsage 결과 -> { windows: [{ key, pct(정수), resetMs(남은 ms), expired, level }], ageMs } (창이 하나도 없으면 null)
// 초기화 시각이 지난 창은 0% 로 보인다(이미 초기화된 것을 아니까). level: 'ok' < 80, 'warn' 80~94, 'crit' >= 95
function usageLevel(pct) { return pct >= 95 ? 'crit' : pct >= 80 ? 'warn' : 'ok'; }
function usageView(usage, nowMs = Date.now()) {
  if (!usage || typeof usage !== 'object') return null;
  const windows = [];
  for (const key of USAGE_KEYS) {
    const w = usage[key];
    if (!w || typeof w.pct !== 'number' || typeof w.resets_at !== 'number') continue;
    const left = w.resets_at * 1000 - nowMs;
    const expired = left <= 0;
    const pct = expired ? 0 : Math.round(Math.min(100, Math.max(0, w.pct)));
    windows.push({ key, pct, resetMs: expired ? 0 : left, expired, level: usageLevel(pct) });
  }
  if (!windows.length || typeof usage.at !== 'number') return null;
  return { windows, ageMs: Math.max(0, nowMs - usage.at * 1000) };
}
// 초기화까지 남은 시간 -> { key, params }: 1시간 미만 분, 하루 미만 시간, 그 이상 일. 이미 지났으면 'usage.reset.done'
function fmtUsageReset(w) {
  if (!w || w.expired) return { key: 'usage.reset.done', params: {} };
  const ms = Math.max(0, w.resetMs);
  if (ms < 3600000) return { key: 'usage.reset.min', params: { n: Math.min(59, Math.max(1, Math.ceil(ms / 60000))) } };
  if (ms < 86400000) return { key: 'usage.reset.hour', params: { n: Math.floor(ms / 3600000) } };
  return { key: 'usage.reset.day', params: { n: Math.min(99, Math.floor(ms / 86400000)) } };
}
// 마지막 갱신 후 지난 시간 -> { key, params }
function fmtUsageAge(ageMs) {
  const s = Math.floor(Math.max(0, ageMs) / 1000);
  if (s < 60) return { key: 'usage.age.now', params: {} };
  if (s < 3600) return { key: 'usage.age.min', params: { n: Math.floor(s / 60) } };
  if (s < 86400) return { key: 'usage.age.hour', params: { n: Math.floor(s / 3600) } };
  return { key: 'usage.age.day', params: { n: Math.min(99, Math.floor(s / 86400)) } };
}

// df -k /
function parseDiskFree(out) {
  if (typeof out !== 'string') return null;
  const lines = out.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const f = lines[lines.length - 1].trim().split(/\s+/);
  const kb = Number(f[3]);
  if (!Number.isFinite(kb) || kb < 0) return null;
  return { freeGB: Math.round(kb / 1024 / 1024) };
}

// dream.log / reflect.log 꼬리 -> 이벤트 [{at, code, n?}] (문구는 i18n.js 의 'ev.<code>')
// 줄 형식: "YYYY-MM-DD HH:MM:SS [dream|해시8] 메시지" 또는 "YYYY-MM-DD HH:MM:SS 추천 목록 갱신: ok N줄 ..."
const LOG_LINE = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) (.*)$/;

function parseLogEvents(text, kind, truncated = false) {
  if (typeof text !== 'string') return [];
  let lines = text.split(/\r?\n/);
  if (truncated) lines = lines.slice(1); // 잘린 첫 줄 버림
  const events = [];
  for (const line of lines) {
    const m = LOG_LINE.exec(line);
    if (!m) continue;
    const at = m[1];
    const body = m[2].replace(/^\[[^\]]*\]\s*/, '');
    let t = null; let n;
    if (kind === 'dream') {
      let x;
      if (/스냅샷 실패/.test(body)) t = 'dream.snapshotFail';
      else if (/기억 변경 없음/.test(body)) t = 'dream.noChange';
      else if (/커밋 완료/.test(body)) t = 'dream.commit';
      else if (/되돌림/.test(body)) t = 'dream.rollback';
      else if (/^기억 파일 형식 오류/.test(body)) t = 'reflect.badFile';
      else if (/^이력 저장 실패/.test(body)) t = 'reflect.histFail';
      else if ((x = /^연속 실패 \d+회\(\w+(?: (\w+))?\)/.exec(body))) t = x[1] === 'auth' ? 'dream.failAuth' : x[1] === 'env' ? 'dream.failEnv' : 'dream.fail';
      else if ((x = /sweep 끝:.*처리 (\d+)개/.exec(body)) && Number(x[1]) > 0) { t = 'dream.sweep'; n = Number(x[1]); }
    } else {
      let x;
      if (/^커밋 완료/.test(body)) t = 'reflect.commit';
      else if (/^변경 없음\(커밋/.test(body)) t = 'reflect.noChange';
      else if (/^되돌림/.test(body)) t = 'reflect.rollback';
      else if (/^기억 파일 형식 오류/.test(body)) t = 'reflect.badFile';
      else if (/^이력 저장 실패/.test(body)) t = 'reflect.histFail';
      else if (/^회고 멈춤/.test(body)) t = 'reflect.failInvalid';
      else if ((x = /^연속 실패 \d+회\(\w+(?: (\w+))?\)/.exec(body))) t = x[1] === 'auth' ? 'reflect.failAuth' : x[1] === 'env' ? 'reflect.failEnv' : 'reflect.fail';
      else if ((x = /^추천 목록 갱신: ok (\d+)줄/.exec(m[2])) && Number(x[1]) > 0) { t = 'reflect.quests'; n = Number(x[1]); }
    }
    if (t) events.push(n === undefined ? { at, code: t } : { at, code: t, n });
  }
  return events;
}

function mergeBriefing(eventLists, max = BRIEFING_MAX) {
  const all = [].concat(...eventLists);
  all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)); // 최신순(안정 아님 허용)
  return all.slice(0, max);
}

const api = {
  validModelId, shortModelName, readStopBtnShow, readWaitBtnShow, readModelLabel, wsRevealFailKey, READ_OPEN_EXTS, READ_OPEN_MAX, READ_OPEN_TOKENS_MAX,
  readOpenExt, readPathCand, readPathPieces, readOpenTokPut, readOpenVerdict, validOpenToken, surfPathSlots, FILE_CAT_EXTS, FILE_CATS, FILE_TEXT_MAX, FILE_IMG_MAX, FILE_CSV_ROWS,
  FILE_LIST_MAX, FILE_LOG_MAX, fileCatOf, fileKindOf, fileSecretName, FILE_DENY_DIRS, fileDenied, fileOutsideOk, fileMadeCand, fileMadeOk, filePhoneOk, talkFirstAt, fileOpenVerdict, filesFromLog, fileShortDir, fileTimeLabel, fileSizeLabel,
  csvRows, fileLooksBinary, FILE_HTML_CSP, fileHtmlDoc, PREV_W_DEF, PREV_W_MIN, PREV_READ_MIN, prevOver, PREV_W_KEY, prevWClamp, prevWLoad, UI_ZOOM_STEPS, UI_ZOOM_DEF, uiZoomLoad, uiZoomStep, uiZoomMinSize, uiZoomGrow, PREV_ZOOM_STEPS, prevZoomStep, prevZoomLabel, PREV_PIN_TEXT_MAX, prevPinText, prevPinQuote, readOpenFailKey, PAST_FILE_MAX, PAST_LIST_MAX, PAST_TITLE_MAX,
  PAST_MAX_BYTES, PAST_SCAN_MAX, PAST_PEEK_BYTES, pastTitleFromChunk, pastRecOk, pastParse, pastPut, pastJson, readPastFile, savePastFile, pastMerge,
  pastRowView, pastAgo, pastSkipRecent, pastNoticeKey, pathInside, parseTranscriptModel, parseAgentFile, isDevAgentName, PARTY_MAX, buildAgentParty,
  MERMAID_CODE_MAX, MERMAID_PER_ANSWER, MERMAID_TIMEOUT_MS, MERMAID_W_MAX, MERMAID_H_MAX, mermaidDrawVerdict, mermaidReply, mermaidOpenMsg, MERMAID_COLOR_KEYS,
  mermaidColors, mermaidReadyMsg, mermaidCodeHash, mermaidBoxKey, mermaidFrameKey, MERMAID_FRAME_CSP, PDF_FRAME_URLS, pdfFrameKey, PDF_FRAME_CSP, PDF_BYTES_MAX, pdfAssetName, pdfLinkUrl, OFFICE_QL_EXTS, OFFICE_TU_EXTS, OFFICE_BYTES_MAX, OFFICE_HTML_MAX, OFFICE_TIMEOUT_MS, OFFICE_SHEETS_MAX, qlAttName, htmlUnesc, qlSheetTabs, qlInline, SUB_TYPE_RE, summarizeSubs, validSubFileName,
  parseSubType, SQUADS_MAX, SQUAD_MEMBERS_MAX, SQUAD_NAME_MAX, SQUAD_DESC_MAX, SQUAD_META_MAX_BYTES, SQUAD_MODELS, squadText, parseSquadMeta, squadView,
  teamChip, matchSubs, squadOpen, claudeLaunchCommand, SPACE_LAUNCH_KEYS, resolveRoot, parseAgentState, validRecCwd, parseAgentRecord, RC_TAIL_MAX, rcScan, draftStep,
  RC_MARKER_MS, rcMarkerOk, RC_PENDING_MS, rcView, rcCanSend, rcCanSendConfirmed, rcResendVerdict, RC_FAIL_MAX_MS, rcOnFailed, READ_TOUCH_SRCS, readTouchedKey,
  bgCount, showSubs, agentStatusText, sanitizeHostEnv, refineAgentAt, ESC_IDLE_MS, escInterrupted, ESC_BACK_MS, escBackView, effectiveAgent, isSessionId, validSkillName,
  mergeSkillNames, parseBattery, USAGE_MAX_BYTES, parseUsage, usageLevel, usageView, fmtUsageReset, fmtUsageAge, parseDiskFree, parseLogEvents, mergeBriefing,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
