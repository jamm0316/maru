'use strict';
// @MX:NOTE Skill "Edit" (keep old versions, diff, revert, recheck) and the MCP list parser. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag. Split out of setup-children.js to keep each file under 2,000 lines.
// @MX:SPEC docs/specs/user-menu.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { BAD_CHARS_G } = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const { looksSecret } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;
const {
  PROPOSAL_FILES_MAX, PROPOSAL_SKILL_FILE_MAX, PROPOSAL_SLUG_RE, cleanDisplay, dirOwnedOk, proposalMeta, scanProposalDir, validProposalSlug,
} = isNode ? require('./setup-children') : globalThis.MaruLibParts;
// ---- 스킬 「수정」: 이전판 보관, 차이 보기, 되돌리기, 재검사 (docs/specs/user-menu.md R9~R16) ----
// 앱은 스킬 파일을 직접 고치지 않는다. 사용자가 쓴 말을 고정 문장에 끼워 입력줄에 채우고, 고치는 일은 에이전트가 제안 폴더 안에서만 한다.
// 이전판은 data/skill-proposals-history/<slug>/<n>/ 에 일반 파일만 복사한다(하위 폴더·링크는 제안 목록과 같은 규칙으로 건너뛴다). 지우지 않고 휴지 폴더로 옮긴다.
const SKILL_HIST_KEEP = 5;
const SKILL_REVISE_MAX = 500;
const SKILL_DIFF_LINES = 400; // 파일 하나에서 차이를 계산하는 줄 수 상한(넘으면 줄 수만 알린다)
const SKILL_EXEC_EXT_RE = /\.(sh|bash|zsh|py|js|rb|pl|command)$/i;
// 고칠 점 문구 정리(순수): 문자열만. 제어·서식 문자와 개행은 공백으로, 공백은 하나로, 1~500 코드포인트. 비면·비밀처럼 보이면 ''.
function cleanReviseAsk(s) {
  if (typeof s !== 'string') return '';
  const t = s.replace(BAD_CHARS_G, ' ').replace(/\s+/g, ' ').trim();
  const n = [...t].length;
  return n >= 1 && n <= SKILL_REVISE_MAX && !looksSecret(t) ? t : '';
}
// 수정 요청 문장: 고정 템플릿(i18n 의 inbox.skillRevise) + 검증한 slug + 정리한 사용자 글. 틀리면 ''.
function skillReviseText(t, slug, ask) {
  const a = cleanReviseAsk(ask);
  return validProposalSlug('skill', slug) && a ? String(t('inbox.skillRevise', { slug, ask: a })) : '';
}
const histNameOk = (n) => typeof n === 'string' && /^[1-9][0-9]{0,5}$/.test(n);
// 보관한 이전판 목록 -> [{ n, at }] (n 오름차순). 폴더가 없거나 소유자·권한이 맞지 않으면 [].
function skillHistoryList(histBase, slug, uid) {
  const fs = require('fs'); const path = require('path');
  if (!validProposalSlug('skill', slug)) return [];
  const dir = path.join(histBase, slug);
  let st; try { st = fs.lstatSync(dir); } catch { return []; }
  if (!dirOwnedOk(st, uid)) return [];
  let names; try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const nm of names) {
    if (!histNameOk(nm)) continue;
    let s; try { s = fs.lstatSync(path.join(dir, nm)); } catch { continue; }
    if (dirOwnedOk(s, uid)) out.push({ n: Number(nm), at: Math.floor(s.mtimeMs) });
  }
  return out.sort((a, b) => a.n - b.n);
}
const stampOf = (d) => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
// 폴더 하나를 휴지 폴더 아래 <label>-<시각> 으로 옮긴다(rename). 지우지 않는다.
function trashMove(dir, trashBase, label, now) {
  const fs = require('fs'); const path = require('path');
  try {
    let ts = null; try { ts = fs.lstatSync(trashBase); } catch { /* 없음 */ }
    if (!ts) fs.mkdirSync(trashBase, { mode: 0o700 });
    else if (!ts.isDirectory() || ts.isSymbolicLink()) return false;
    const exists = (q) => { try { fs.lstatSync(q); return true; } catch { return false; } };
    let dest = path.join(trashBase, label + '-' + stampOf(now));
    for (let i = 2; exists(dest); i++) dest = path.join(trashBase, label + '-' + stampOf(now) + '-' + i);
    fs.renameSync(dir, dest);
    return true;
  } catch { return false; }
}
function mkdirOwned(dir, uid) { // 없으면 만든다. 있으면 소유자·권한이 맞는 진짜 폴더여야 한다.
  const fs = require('fs');
  let st = null; try { st = fs.lstatSync(dir); } catch { /* 없음 */ }
  if (!st) { try { fs.mkdirSync(dir, { mode: 0o700 }); return true; } catch { return false; } }
  return dirOwnedOk(st, uid);
}
function copySkillFiles(srcDir, destDir, uid) { // 일반 파일만 복사한다. 실패하면 false
  const fs = require('fs'); const path = require('path');
  const sc = scanProposalDir(srcDir, { uid });
  try {
    fs.mkdirSync(destDir, { mode: 0o700 });
    for (const f of sc.files) {
      if (f.size > PROPOSAL_SKILL_FILE_MAX) continue;
      fs.copyFileSync(path.join(srcDir, f.name), path.join(destDir, f.name), fs.constants.COPYFILE_EXCL);
    }
    return true;
  } catch { return false; }
}
function skillTexts(dir, uid) { // 폴더의 일반 파일 -> Map(이름 -> 본문). 너무 크면 null
  const sc = scanProposalDir(dir, { uid, read: () => true, perFile: PROPOSAL_SKILL_FILE_MAX });
  const m = new Map();
  for (const f of sc.files) { if (f.oversize) return null; m.set(f.name, f.text === undefined ? '' : f.text); }
  return m;
}
function skillDirsSame(a, b, uid) {
  const x = skillTexts(a, uid); const y = skillTexts(b, uid);
  if (!x || !y || x.size !== y.size) return false;
  for (const [k, v] of x) if (!y.has(k) || y.get(k) !== v) return false;
  return true;
}
// 지금 판을 이전판으로 보관한다. 마지막 보관본과 같으면 새로 만들지 않는다. 5개를 넘는 가장 오래된 것은 휴지 폴더로 옮긴다.
// -> { ok: true, n, same } | { ok: false, reason: 'invalid' | 'save' }
function skillSnapshot(base, histBase, trashBase, slug, uid, now = new Date()) {
  const fs = require('fs'); const path = require('path');
  if (!validProposalSlug('skill', slug)) return { ok: false, reason: 'invalid' };
  const src = path.join(base, slug);
  let ds; try { ds = fs.lstatSync(src); } catch { return { ok: false, reason: 'invalid' }; }
  if (!dirOwnedOk(ds, uid)) return { ok: false, reason: 'invalid' };
  if (!mkdirOwned(histBase, uid) || !mkdirOwned(path.join(histBase, slug), uid)) return { ok: false, reason: 'save' };
  const list = skillHistoryList(histBase, slug, uid);
  const last = list[list.length - 1];
  if (last && skillDirsSame(src, path.join(histBase, slug, String(last.n)), uid)) return { ok: true, n: last.n, same: true };
  const n = (last ? last.n : 0) + 1;
  const dest = path.join(histBase, slug, String(n));
  if (!copySkillFiles(src, dest, uid)) { trashMove(dest, trashBase, slug + '-v' + n + '-partial', now); return { ok: false, reason: 'save' }; } // 반쯤 찬 보관 폴더는 휴지 폴더로 옮긴다(영구 삭제 안 함)
  const keep = list.concat([{ n }]);
  while (keep.length > SKILL_HIST_KEEP) {
    const old = keep.shift();
    trashMove(path.join(histBase, slug, String(old.n)), trashBase, slug + '-v' + old.n, now);
  }
  return { ok: true, n, same: false };
}
// 거절한 스킬의 이전판 폴더도 휴지 폴더로 옮긴다. 없으면 true.
function skillHistoryTrash(histBase, trashBase, slug, uid, now = new Date()) {
  const fs = require('fs'); const path = require('path');
  if (!validProposalSlug('skill', slug)) return false;
  const dir = path.join(histBase, slug);
  let st; try { st = fs.lstatSync(dir); } catch { return true; }
  if (!dirOwnedOk(st, uid)) return false;
  return trashMove(dir, trashBase, slug + '-history', now);
}
// 줄 단위 차이(순수). 앞뒤 2줄만 남기고 나머지 같은 줄은 '~' 한 줄로 접는다. 줄이 너무 많으면 tooBig.
// -> { lines: [{ k: '+' | '-' | ' ' | '~', s }], added, removed, tooBig }
function lineDiff(a, b, cap = SKILL_DIFF_LINES) {
  const x = String(a).split('\n'); const y = String(b).split('\n');
  if (x.length > cap || y.length > cap) return { lines: [], added: 0, removed: 0, tooBig: true };
  const n = x.length; const m = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0; let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { ops.push({ k: ' ', s: x[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ k: '-', s: x[i] }); i++; }
    else { ops.push({ k: '+', s: y[j] }); j++; }
  }
  for (; i < n; i++) ops.push({ k: '-', s: x[i] });
  for (; j < m; j++) ops.push({ k: '+', s: y[j] });
  const near = ops.map((o, idx) => o.k !== ' ' || ops.slice(Math.max(0, idx - 2), idx + 3).some((p) => p.k !== ' '));
  const lines = []; let cut = false;
  ops.forEach((o, idx) => {
    if (near[idx]) { lines.push(o); cut = false; } else if (!cut) { lines.push({ k: '~', s: '' }); cut = true; }
  });
  return { lines, added: ops.filter((o) => o.k === '+').length, removed: ops.filter((o) => o.k === '-').length, tooBig: false };
}
// 이전판 n 과 지금 판의 차이 -> { ok: true, files: [{ name, status: 'changed' | 'added' | 'removed', added, removed, tooBig, lines }] } | { ok: false }
function skillDiff(base, histBase, slug, n, uid) {
  const path = require('path');
  if (!validProposalSlug('skill', slug) || !skillHistoryList(histBase, slug, uid).some((h) => h.n === n)) return { ok: false };
  const oldT = skillTexts(path.join(histBase, slug, String(n)), uid); const newT = skillTexts(path.join(base, slug), uid);
  if (!oldT || !newT) return { ok: false };
  const files = [];
  for (const name of [...new Set([...oldT.keys(), ...newT.keys()])].sort()) {
    const o = oldT.get(name); const c = newT.get(name);
    if (o === c) continue;
    const d = lineDiff(o === undefined ? '' : o, c === undefined ? '' : c);
    files.push({ name: cleanDisplay(name, 41), status: o === undefined ? 'added' : c === undefined ? 'removed' : 'changed', added: d.added, removed: d.removed, tooBig: d.tooBig, lines: d.lines.map((l) => ({ k: l.k, s: cleanDisplay(l.s, 240) })) });
  }
  return { ok: true, files };
}
// 이전판으로 되돌린다. 지금 판도 먼저 보관하고 휴지 폴더로 옮긴 뒤 복사하므로 되돌리기도 되돌릴 수 있다.
// -> { ok: true } | { ok: false, reason: 'invalid' | 'save' }
function skillRevert(base, histBase, trashBase, slug, n, uid, now = new Date()) {
  const fs = require('fs'); const path = require('path');
  if (!validProposalSlug('skill', slug) || !skillHistoryList(histBase, slug, uid).some((h) => h.n === n)) return { ok: false, reason: 'invalid' };
  const cur = path.join(base, slug); const tmp = path.join(base, '.revert-' + slug);
  let ds; try { ds = fs.lstatSync(cur); } catch { return { ok: false, reason: 'invalid' }; }
  if (!dirOwnedOk(ds, uid)) return { ok: false, reason: 'invalid' };
  let left = false; try { fs.lstatSync(tmp); left = true; } catch { /* 없어야 한다 */ }
  if (left && !trashMove(tmp, trashBase, slug + '-revert-left', now)) return { ok: false, reason: 'save' }; // 앞 시도가 남긴 임시 폴더는 휴지 폴더로 치우고 진행한다
  if (!copySkillFiles(path.join(histBase, slug, String(n)), tmp, uid)) { trashMove(tmp, trashBase, slug + '-revert-tmp', now); return { ok: false, reason: 'save' }; }
  const snap = skillSnapshot(base, histBase, trashBase, slug, uid, now); // 이전판 n 을 복사해 둔 뒤라 오래된 보관본이 밀려나도 안전하다
  if (!snap.ok) { trashMove(tmp, trashBase, slug + '-revert-tmp', now); return { ok: false, reason: 'save' }; }
  if (!trashMove(cur, trashBase, slug + '-before-revert', now)) { trashMove(tmp, trashBase, slug + '-revert-tmp', now); return { ok: false, reason: 'save' }; }
  try { fs.renameSync(tmp, cur); } catch { trashMove(tmp, trashBase, slug + '-revert-tmp', now); return { ok: false, reason: 'save' }; }
  return { ok: true };
}
const RISK_LINES = [[/\b(curl|wget)\b[^\n]*\|\s*(ba|z)?sh\b/, 'pipe-shell'], [/\brm\s+-[a-z]*(r[a-z]*f|f[a-z]*r)/, 'rm-rf'], [/\bsudo\b/, 'sudo'], [/ignore (all |any )?(previous|prior|above) (instructions|rules)|이전 (지시|지침|규칙)[을를]? 무시/i, 'inject']];
const CMD_LINE_RE = /^\s*(?:[$>]\s*|`)?(curl|wget|rm|chmod|ssh|scp|nc|eval)\s+\S/;
// 수정한 스킬 폴더를 다시 검사한다(순수에 가깝다: 폴더만 읽는다). 앱이 설치를 막지는 않고 화면에 알리기만 한다.
// -> { problems: [code], warns: [{ code, file }], risks: [{ code, file }], recommend: bool }
//   problems: no-skill-md | no-name | no-description | bad-name | link | oversize.  warns: url | cmd | exec.  risks: pipe-shell | rm-rf | sudo | inject.
function skillRecheck(base, slug, uid) {
  const fs = require('fs'); const path = require('path');
  const out = { problems: [], warns: [], risks: [], recommend: true };
  if (!validProposalSlug('skill', slug)) { out.problems.push('no-skill-md'); out.recommend = false; return out; }
  const dir = path.join(base, slug);
  let names = []; try { names = fs.readdirSync(dir).sort().slice(0, PROPOSAL_FILES_MAX + 8); } catch { /* 아래에서 처리 */ }
  const add = (list, code, file) => { if (!list.some((x) => (typeof x === 'string' ? x === code : x.code === code && x.file === file))) list.push(file === undefined ? code : { code, file }); };
  for (const nm of names) {
    let st; try { st = fs.lstatSync(path.join(dir, nm)); } catch { continue; }
    if (st.isSymbolicLink()) add(out.problems, 'link');
    else if (st.isFile() && ((st.mode & 0o111) !== 0 || SKILL_EXEC_EXT_RE.test(nm))) add(out.warns, 'exec', cleanDisplay(nm, 41));
  }
  const sc = scanProposalDir(dir, { uid, read: () => true, perFile: PROPOSAL_SKILL_FILE_MAX });
  const main = sc.files.find((f) => f.name === 'SKILL.md');
  if (!main || main.text === undefined) add(out.problems, main && main.oversize ? 'oversize' : 'no-skill-md');
  else {
    const meta = proposalMeta(main.text);
    if (!meta.name) add(out.problems, 'no-name'); else if (!PROPOSAL_SLUG_RE.skill.test(meta.name)) add(out.problems, 'bad-name');
    if (!meta.description) add(out.problems, 'no-description');
  }
  for (const f of sc.files) {
    if (f.oversize) { add(out.problems, 'oversize'); continue; }
    if (typeof f.text !== 'string') continue;
    const file = cleanDisplay(f.name, 41);
    if (/https?:\/\/\S+/.test(f.text)) add(out.warns, 'url', file);
    for (const line of f.text.split('\n')) {
      if (CMD_LINE_RE.test(line)) add(out.warns, 'cmd', file);
      for (const [re, code] of RISK_LINES) if (re.test(line)) add(out.risks, code, file);
    }
  }
  out.recommend = out.risks.length === 0 && out.problems.length === 0;
  return out;
}

// 스킬 「설치」(앱이 바로 한다, user-menu R17~R20): 제안 폴더의 일반 파일을 ~/.claude/skills/<slug> 로 옮겨 놓는다.
// 임시 폴더에 다 복사한 뒤 rename 하므로 반쯤 찬 스킬이 보이지 않는다. 같은 이름의 설치본이 있으면 휴지 폴더로 옮긴다(영구 삭제 없음).
// 하위 폴더·링크·이름 규칙 밖 파일·크기 초과가 있으면 빠지는 파일이 생기므로 설치하지 않는다(layout).
// 성공하면 제안 폴더와 이전판 폴더를 휴지 폴더로 옮긴다(제안 폴더를 못 옮겨도 설치는 끝난 것이므로 kept 로 알린다).
// -> { ok: true, replaced, kept } | { ok: false, reason: 'invalid' | 'layout' | 'install' }
function skillInstall(base, installedRoot, histBase, trashBase, slug, uid, now = new Date()) {
  const fs = require('fs'); const path = require('path');
  if (!validProposalSlug('skill', slug)) return { ok: false, reason: 'invalid' };
  const src = path.join(base, slug);
  let ds; try { ds = fs.lstatSync(src); } catch { return { ok: false, reason: 'invalid' }; }
  if (!dirOwnedOk(ds, uid)) return { ok: false, reason: 'invalid' };
  const sc = scanProposalDir(src, { uid });
  if (sc.skipped || sc.overflow || !sc.files.some((f) => f.name === 'SKILL.md') || sc.files.some((f) => f.size > PROPOSAL_SKILL_FILE_MAX)) return { ok: false, reason: 'layout' };
  // 설치 폴더(~/.claude/skills)는 없으면 만든다. 있으면 링크가 아닌 진짜 폴더여야 한다(소유자는 따지지 않는다: 사용자 홈의 폴더다)
  let rs = null; try { rs = fs.lstatSync(installedRoot); } catch { /* 없음 */ }
  if (!rs) { try { fs.mkdirSync(installedRoot, { recursive: true, mode: 0o755 }); } catch { return { ok: false, reason: 'install' }; } }
  else if (!rs.isDirectory() || rs.isSymbolicLink()) return { ok: false, reason: 'install' };
  const dest = path.join(installedRoot, slug); const tmp = path.join(installedRoot, '.maru-install-' + slug);
  let left = false; try { fs.lstatSync(tmp); left = true; } catch { /* 없어야 한다 */ }
  if (left && !trashMove(tmp, trashBase, slug + '-install-left', now)) return { ok: false, reason: 'install' };
  if (!copySkillFiles(src, tmp, uid)) { trashMove(tmp, trashBase, slug + '-install-tmp', now); return { ok: false, reason: 'install' }; }
  try { fs.chmodSync(tmp, 0o755); } catch { /* 권한은 그대로 둬도 된다 */ }
  let replaced = false; let trashedOld = null; let old = null; try { old = fs.lstatSync(dest); } catch { /* 없음 */ }
  if (old) {
    const before = new Set((() => { try { return fs.readdirSync(trashBase); } catch { return []; } })());
    if (!trashMove(dest, trashBase, slug + '-installed-before', now)) { trashMove(tmp, trashBase, slug + '-install-tmp', now); return { ok: false, reason: 'install' }; }
    replaced = true;
    const moved = fs.readdirSync(trashBase).find((n) => !before.has(n) && n.startsWith(slug + '-installed-before-'));
    trashedOld = moved ? path.join(trashBase, moved) : null;
  }
  try { fs.renameSync(tmp, dest); } catch {
    trashMove(tmp, trashBase, slug + '-install-tmp', now);
    if (replaced && trashedOld) { try { fs.renameSync(trashedOld, dest); } catch { /* 앞 설치본은 휴지 폴더에 남는다(지우지 않음) */ } } // 앞 설치본을 제자리로 되돌린다
    return { ok: false, reason: 'install' };
  }
  const kept = !trashMove(src, trashBase, slug + '-installed', now);
  if (!kept) skillHistoryTrash(histBase, trashBase, slug, uid, now); // 이전판 폴더를 못 옮겨도 승인함에는 다시 뜨지 않는다
  return { ok: true, replaced, kept };
}

// ---- MCP 연결 목록: `claude mcp list` 출력 한 줄씩 읽기 (docs/specs/user-menu.md R5~R8) ----
// 줄 모양: `<이름>: <명령 또는 주소> [(SSE|HTTP)] - <표시> <상태 글>`. 이름에 `:` 이 들어갈 수 있어 첫 `: ` 에서 나눈다.
// 비밀값 규칙: 명령은 실행 파일 이름만, 주소는 호스트만 남긴다. 인자·환경 변수·헤더·쿼리는 읽은 즉시 버린다.
const MCP_MAX = 50;
function mcpStatusOf(text) {
  const s = String(text).toLowerCase();
  if (/auth/.test(s)) return 'auth';
  if (/fail|error|✗/.test(s)) return 'failed';
  if (/pending|approval/.test(s)) return 'pending';
  if (/disabled|off\b/.test(s)) return 'off';
  if (/connected|✔/.test(s)) return 'connected';
  return 'unknown';
}
function maskTokenLike(s) { // 이름에 토큰 모양이 섞여 있으면 가린다
  return String(s).replace(/\b(?:sk|pk|ghp|gho|xox[a-z])[-_][A-Za-z0-9_-]{8,}/g, '…').replace(/[A-Za-z0-9_-]{32,}/g, '…');
}
// -> [{ name, kind: 'stdio' | 'http' | 'sse', target, status: 'connected' | 'auth' | 'failed' | 'pending' | 'off' | 'unknown' }]
function parseMcpList(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const raw of text.slice(0, 65536).split('\n')) {
    const line = raw.replace(/\u001b\[[0-9;]*m/g, '').trim();
    const dash = line.lastIndexOf(' - ');
    const colon = line.indexOf(': ');
    if (dash < 0 || colon < 1 || colon > dash) continue;
    let rest = line.slice(colon + 2, dash).trim();
    const status = mcpStatusOf(line.slice(dash + 3));
    let kind = 'stdio'; let target = '';
    const tag = /\s*\((SSE|HTTP)\)$/i.exec(rest);
    if (tag) rest = rest.slice(0, tag.index);
    if (/^https?:\/\//i.test(rest)) {
      kind = tag && /sse/i.test(tag[1]) ? 'sse' : 'http';
      try { target = new URL(rest.split(/\s/)[0]).host; } catch { target = ''; }
    } else {
      const first = rest.split(/\s+/)[0] || '';
      target = first.split('/').filter(Boolean).pop() || '';
    }
    out.push({ name: cleanDisplay(maskTokenLike(line.slice(0, colon)), 60), kind, target: cleanDisplay(maskTokenLike(target), 60), status });
    if (out.length >= MCP_MAX) break;
  }
  return out;
}

const api = {
  cleanReviseAsk, skillReviseText, skillHistoryList, skillSnapshot, skillHistoryTrash, lineDiff, skillDiff, skillRevert, skillRecheck, skillInstall, parseMcpList,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
