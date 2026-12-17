'use strict';
// @MX:NOTE Helpers that more than one lib file uses. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

// 제어문자, bidi, zero-width, 보이지 않는 서식·채움 문자, Tags, 변형 선택자, 한글 채움, 미할당·사설·서로게이트(u 플래그)
const BAD_SRC = '[' + [
  '\\u0000-\\u001F', '\\u007F-\\u009F', '\\u00AD', '\\u034F', '\\u061C', '\\u115F', '\\u1160', '\\u17B4', '\\u17B5', '\\u180B-\\u180F',
  '\\u200B-\\u200F', '\\u2028-\\u202E', '\\u2060-\\u206F', '\\u2800', '\\u3164', '\\uFE00-\\uFE0F', '\\uFEFF', '\\uFFA0',
  '\\uFFF9-\\uFFFB', '\\u{E0000}-\\u{E007F}', '\\u{E0100}-\\u{E01EF}', '\\p{Cf}', '\\p{Co}', '\\p{Cn}', '\\p{Cs}',
].join('') + ']';
const BAD_CHARS = new RegExp(BAD_SRC, 'u');
const BAD_CHARS_G = new RegExp(BAD_SRC, 'gu');

// 기록(transcript) 경로: 절대 경로, .jsonl, 제어문자 없음, 1024자 이하
function validTranscriptPath(p) {
  return typeof p === 'string' && p.startsWith('/') && p.endsWith('.jsonl') && [...p].length <= 1024 && !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/.test(p);
}


// ---- 스쿼드(scripts/squads.py meta 의 한 줄 JSON) ----
// {"squads":[{slug,name,description,source:'builtin'|'personal',lead:{agent,model},members:[{role,agent,model}]}],"skipped":[...]} -> 엄격 검증한 배열.
// 모르는 필드는 버리고, 틀린 스쿼드·팀원은 버린다(팀원이 6명을 넘는 스쿼드는 통째로 버린다). 스쿼드 12개까지.
const SQUAD_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,19}$/;

const isPlainObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

function writeTextAtomic(file, text, tmpPrefix) {
  const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
  const dir = path.dirname(file);
  const tmp = path.join(dir, '.' + tmpPrefix + '.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  let fd = null;
  try {
    let st = null;
    try { st = fs.lstatSync(dir); } catch { /* 없음 */ }
    if (!st) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    else if (st.isSymbolicLink() || !st.isDirectory()) return false;
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    fs.writeSync(fd, text);
    fs.fsyncSync(fd); fs.closeSync(fd); fd = null;
    fs.renameSync(tmp, file);
    return true;
  } catch {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ }
    try { fs.unlinkSync(tmp); } catch { /* 없음 */ }
    return false;
  }
}

// 폴더 stat -> 사용 가능한가(디렉터리이고 소유자가 현재 사용자)
function workspaceDirOk(st, uid) { return !!st && typeof st.isDirectory === 'function' && st.isDirectory() && st.uid === uid; }

const PROJ_KEY_RE = /^([0-9A-Za-z가-힣-]{1,12})\/([0-9a-z가-힣-]{1,24})$/;

function isProjectKey(k) { return typeof k === 'string' && PROJ_KEY_RE.test(k); }


// 기억 폴더 슬러그(Claude Code 규칙): 실제 경로의 영숫자 아닌 문자를 모두 '-'
function projectSlug(realRoot) { return typeof realRoot === 'string' ? realRoot.replace(/[^A-Za-z0-9]/g, '-') : ''; }

const LOG_AT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;


// 로그 시각 'YYYY-MM-DD HH:MM:SS'(로컬) -> 밀리초. 실제 달력에 없는 날짜(13월 등)나 형식 오류는 null.
const SEEN_FUTURE_MS = 86400000; // 지금보다 하루 넘게 앞선 시각은 믿지 않는다

function logAtMs(at) {
  if (typeof at !== 'string' || !LOG_AT_RE.test(at)) return null;
  const [y, mo, d, h, mi, se] = [+at.slice(0, 4), +at.slice(5, 7), +at.slice(8, 10), +at.slice(11, 13), +at.slice(14, 16), +at.slice(17, 19)];
  const dt = new Date(y, mo - 1, d, h, mi, se);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || dt.getHours() !== h || dt.getMinutes() !== mi || dt.getSeconds() !== se) return null;
  const t = dt.getTime();
  return Number.isFinite(t) ? t : null;
}

// 실제 날짜이고 지금 + 1일 이내인 시각만 true
const plausibleLogAt = (at, now = Date.now()) => { const t = logAtMs(at); return t !== null && t <= now + SEEN_FUTURE_MS; };


// ---- 목록 순서·접기 ----
// items [{ id, parentId? }] -> 화면 순서의 [{ id, depth }]: 최상위는 원래 순서, 각 부모 바로 뒤에 자식(만든 순서). 부모가 없거나 부모가 자식이면 최상위로 본다(깊이는 1 까지)
function hierarchyOrder(items) {
  const list = Array.isArray(items) ? items.filter((x) => x && typeof x.id === 'string') : [];
  const byId = new Map(list.map((x) => [x.id, x]));
  const parentOf = (x) => { const p = typeof x.parentId === 'string' && x.parentId !== x.id ? byId.get(x.parentId) : null; return p && !(typeof p.parentId === 'string' && byId.has(p.parentId) && p.parentId !== p.id) ? p : null; };
  const kids = new Map();
  for (const x of list) { const p = parentOf(x); if (p) { if (!kids.has(p.id)) kids.set(p.id, []); kids.get(p.id).push(x); } }
  const out = [];
  for (const x of list) {
    if (parentOf(x)) continue;
    out.push({ ...x, depth: 0 });
    for (const k of kids.get(x.id) || []) out.push({ ...k, depth: 1 });
  }
  return out;
}

const READ_SEND_MAX = Infinity; // 보낼 글의 길이 상한 없음(사용자 결정 2026-12-10). 검사 자리는 남겨 둔다(정리 뒤, UTF-16 코드 단위)

const readPasteNorm = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/\n+$/, '') : ''); // 줄바꿈 통일, 끝의 빈 줄 제거(복사하면 끝에 줄바꿈이 붙는 일이 흔하다)

// 보낼 글: 카드의 글을 붙여넣은 순서대로 앞에 두고 입력창의 글을 맨 뒤에 두어 사이를 빈 줄 하나로 잇는다. 입력창이 비면 카드만
function readPasteJoin(cards, ta) {
  const parts = (Array.isArray(cards) ? cards : []).map(readPasteNorm).filter((x) => x.trim() !== '');
  const tail = typeof ta === 'string' ? ta.replace(/\r\n?/g, '\n').trim() : '';
  if (tail !== '') parts.push(tail);
  return parts.join('\n\n');
}

// 한 줄을 항목 후보로 바꾼다. 모양이 틀리면 null. 필요한 필드만 뽑아 새 객체를 만든다(__proto__ 등 다른 키는 옮기지 않는다)
function talkLine(line) {
  let o;
  try { o = JSON.parse(line); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const has = (k) => Object.prototype.hasOwnProperty.call(o, k);
  const role = has('role') ? o.role : null; const at = has('at') ? o.at : null; const text = has('text') ? o.text : null;
  if (role !== 'user' && role !== 'assistant') return null;
  if (typeof text !== 'string') return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  const lost = has('lost') && o.lost === true; const cut = has('cut') && o.cut === true;
  if (!lost && text === '') return null; // 보일 글이 없다
  return { role, at, text: lost ? '' : text, cut, lost };
}

// 작업 공간 띠의 강아지 중 사용자가 고를 수 있는 종류. 저장(workspacesToSave)·복원·화면이 같은 목록을 쓴다. 골든(리트리버)은 고르지 않은 마루 작업 공간의 기본값이기도 하다
// DOG_HASH 는 고른 종류가 없는 작업 공간의 id 계산용(예전 넷 그대로 둬서 이미 있는 작업 공간의 강아지가 바뀌지 않게 한다)
const DOG_HASH = ['poodle', 'maltese', 'corgi', 'beagle'];
const DOG_SUB = [...DOG_HASH, 'golden'];
const validBreed = (b) => typeof b === 'string' && DOG_SUB.includes(b);
// @MX:ANCHOR [token-ledger-app] 앱이 뒤에서 부르는 모델 호출의 토큰 장부 한 줄(scripts/tokenlog.py 와 같은 모양)
// @MX:SPEC docs/specs/token-ledger.md
// claude -p --output-format json 의 출력에서 결과 글과 바깥 JSON 을 가른다. 결과 JSON 이 아니면 받은 글을 그대로 돌려준다
function modelJsonSplit(stdout) {
  if (typeof stdout !== 'string') return { text: '', outer: null };
  const s = stdout.trim();
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      const o = JSON.parse(s);
      if (isPlainObject(o) && o.type === 'result' && isPlainObject(o.usage)) return { text: typeof o.result === 'string' ? o.result : '', outer: o };
    } catch { /* 결과 JSON 이 아님 */ }
  }
  return { text: stdout, outer: null };
}
const TOKEN_KIND_RE = /^[a-z][a-z0-9-]{0,31}$/;
// 장부 한 줄(끝에 줄바꿈). 숫자와 종류 이름만 담는다. kind 가 형식에 안 맞으면 ''
function tokenLedgerLine(kind, model, outer, code, varBytes, now) {
  if (typeof kind !== 'string' || !TOKEN_KIND_RE.test(kind)) return '';
  const n = (v, top = 1e12) => (Number.isInteger(v) && v >= 0 && v <= top ? v : 0);
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const row = { t: d.toISOString(), kind };
  if (typeof model === 'string' && /^[A-Za-z0-9._[\]-]{1,64}$/.test(model)) row.model = model;
  if (isPlainObject(outer)) {
    const u = isPlainObject(outer.usage) ? outer.usage : {};
    Object.assign(row, { in: n(u.input_tokens), cw: n(u.cache_creation_input_tokens), cr: n(u.cache_read_input_tokens), out: n(u.output_tokens), turns: n(outer.num_turns, 100000), ms: n(outer.duration_ms) });
    row.ok = !outer.is_error;
  } else { row.ok = false; row.nojson = true; }
  if (Number.isInteger(code)) { row.rc = code >= 0 && code <= 255 ? code : 255; if (code !== 0) row.ok = false; }
  if (Number.isInteger(varBytes) && varBytes >= 0) row.var = varBytes;
  return `${JSON.stringify(row)}\n`;
}
const api = {
  DOG_SUB, DOG_HASH, validBreed, modelJsonSplit, tokenLedgerLine,
  validTranscriptPath, SQUAD_SLUG_RE, isPlainObject, writeTextAtomic, workspaceDirOk, PROJ_KEY_RE, isProjectKey, projectSlug, LOG_AT_RE, logAtMs,
  plausibleLogAt, hierarchyOrder, READ_SEND_MAX, readPasteNorm, readPasteJoin, talkLine, BAD_SRC, BAD_CHARS, BAD_CHARS_G,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
