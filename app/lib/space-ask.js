'use strict';
// @MX:NOTE 소속 질문(spaces R-소속 질문): <개인 data>/state/space-ask.txt 의 `<epoch초>|<태그>` 줄을 믿지 않고 훑는 순수 함수와 파일 읽기·줄 빼기.
// @MX:SPEC docs/specs/spaces.md
// 이 파일은 셸(scripts/spaces.py ask_note)이 덧붙인다. 앱은 읽고, 답을 받으면 그 태그 줄만 뺀다.
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { readRegular } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;

const ASK_MAX_BYTES = 64 * 1024;
const ASK_MAX_ROWS = 20;
const ASK_LINE_RE = /^([0-9]{1,12})\|([0-9A-Za-z가-힣-]{1,12})$/;
const ASK_SKIP = ['개인', 'me', 'personal']; // 칸 이름을 태그로 쓴 줄은 묻지 않는다(scripts/spaces.py ASK_SKIP 과 같다)
const ASK_FORGET = '!forget'; // 「지우기」 답. 회사 slug 는 글자로 시작하므로 겹치지 않는다
const askTagOf = (line) => { const m = ASK_LINE_RE.exec(String(line).replace(/\r$/, '')); return m ? m[2] : null; };

// 파일 글 -> [{ at, tag }] (틀린 줄은 버린다. 같은 태그는 한 번, 최대 20줄)
function parseAskLines(text) {
  const out = []; const seen = new Set();
  for (const raw of String(text || '').split('\n')) {
    const m = ASK_LINE_RE.exec(raw.replace(/\r$/, ''));
    if (!m || seen.has(m[2]) || ASK_SKIP.includes(m[2])) continue;
    seen.add(m[2]); out.push({ at: Number(m[1]), tag: m[2] });
    if (out.length >= ASK_MAX_ROWS) break;
  }
  return out;
}
// 파일 글에서 그 태그의 줄만 뺀 글. 다른 줄은 그대로 둔다(빈 줄은 정리)
function dropAskTag(text, tag) {
  const keep = String(text || '').split('\n').filter((l) => l.trim() !== '' && askTagOf(l) !== tag);
  return keep.length ? keep.join('\n') + '\n' : '';
}
// 승인함 항목. companies: spaces.json 의 회사 목록(active 만 쓴다). active 회사가 없으면 빈 목록(띄우지 않는다)
function askApprovals(rows, companies) {
  const act = (Array.isArray(companies) ? companies : []).filter((c) => c && c.state === 'active' && typeof c.slug === 'string' && typeof c.name === 'string');
  if (!act.length) return [];
  return rows.map((r) => ({ kind: 'space', slug: r.tag, name: r.tag, companies: act.map((c) => ({ slug: c.slug, name: String(c.name).slice(0, 40) })) }));
}
// 렌더러가 보낸 (태그, 회사 slug) 를 지금 줄·회사 목록과 대조한다. slug 가 비면 「개인」. -> { ok, reason? }
function checkAskAnswer(rows, companies, tag, slug) {
  if (typeof tag !== 'string' || !rows.some((r) => r.tag === tag)) return { ok: false, reason: 'gone' };
  if (slug === null || slug === undefined || slug === '' || slug === ASK_FORGET) return { ok: true };
  const hit = (Array.isArray(companies) ? companies : []).some((c) => c && c.state === 'active' && c.slug === slug);
  return hit ? { ok: true } : { ok: false, reason: 'invalid' };
}
// `maru space adopt` 결과의 첫 줄이 ok 인가. 아니면 이유 한 줄(제어 문자를 지우고 200자까지)
function adoptVerdict(stdout, stderr) {
  const first = String(stdout || '').split('\n')[0].trim();
  if (first === 'ok' || first.startsWith('ok ')) return { ok: true, detail: '' }; // space_move.py 는 성공하면 `ok <요약>` 한 줄을 낸다
  const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const err = String(stderr || '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
  return { ok: false, detail: clean(first || err) };
}

// 아래 둘은 메인 프로세스 전용(파일 입출력)
function readAskRows(file) {
  const fs = require('fs');
  try { if (fs.lstatSync(file).isSymbolicLink()) return []; } catch { return []; }
  const r = readRegular(file, ASK_MAX_BYTES, false);
  return r && !r.truncated ? parseAskLines(r.text) : [];
}
// 그 태그 줄을 파일에서 뺀다: 다시 읽고(그 사이 셸이 덧붙인 줄을 잃지 않게) 임시 파일 + rename 으로 쓴다. -> boolean
function removeAskTag(file, tag) {
  const fs = require('fs');
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return false;
    const r = readRegular(file, ASK_MAX_BYTES, false);
    if (!r || r.truncated) return false;
    const next = dropAskTag(r.text, tag);
    if (next === r.text) return true;
    const tmp = file + '.app' + process.pid;
    fs.writeFileSync(tmp, next, { mode: 0o600, flag: 'w' });
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { return !!(e && e.code === 'ENOENT'); }
}
// 「개인」 답을 남긴다(`<epoch초>|<태그>|me`). 레지스트리에 없는 태그를 회고 때마다 다시 묻지 않게 한다. 읽는 쪽은 scripts/spaces.py answers. -> boolean
function noteAskKept(file, tag, now) {
  const fs = require('fs'); let fd = null;
  if (typeof tag !== 'string' || askTagOf('1|' + tag) !== tag) return false;
  try {
    fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW, 0o600);
    fs.writeSync(fd, Math.floor(now / 1000) + '|' + tag + '|me\n');
    return true;
  } catch { return false; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}

const api = { ASK_LINE_RE, ASK_FORGET, noteAskKept, parseAskLines, dropAskTag, askApprovals, checkAskAnswer, adoptVerdict, readAskRows, removeAskTag };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
