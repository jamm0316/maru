'use strict';
// @MX:NOTE To-do parsing, session resume, key input, file drop. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  PROJ_KEY_RE, isPlainObject, writeTextAtomic, projectSlug, validTranscriptPath, workspaceDirOk, SQUAD_SLUG_RE, isProjectKey, hierarchyOrder, READ_SEND_MAX,
  readPasteJoin, validBreed, BAD_CHARS, BAD_CHARS_G,
} = isNode ? require('./base') : globalThis.MaruLibParts;
const {
  isPromptBorder, promptEdgeRows,
} = isNode ? require('./cc-screen') : globalThis.MaruLibParts;

const MEMORIES_PER_LEVEL = 50;
const QUEST_MAX_CHARS = 120;
const SUGGESTIONS_MAX_BYTES = 64 * 1024;
const LOG_TAIL_BYTES = 64 * 1024;
const BRIEFING_MAX = 4;
const NAME_MAX = 64;

// BAD_SRC·BAD_CHARS·BAD_CHARS_G 는 base.js 에 있다(cc-screen 이 base 만 쓰도록 옮겼다)
function hasBadChars(s) { return BAD_CHARS.test(s); }

function levelInfo(memoryFiles, per = MEMORIES_PER_LEVEL) {
  const n = Number.isFinite(memoryFiles) && memoryFiles > 0 ? Math.floor(memoryFiles) : 0;
  const rem = n % per;
  return { level: Math.floor(n / per) + 1, memories: n, ratio: rem / per, toNext: per - rem };
}

// suggestions.txt 본문 -> 퀘스트 문장 배열
function parseSuggestions(text, truncated = false) {
  if (typeof text !== 'string') return [];
  const out = [];
  const rows = text.split(/\r?\n/);
  if (truncated) rows.pop(); // 64KB 에서 잘렸으면 마지막(불완전) 줄 버림
  for (const raw of rows) {
    const line = raw.trim();
    if (!line) continue;
    if ([...line].length > QUEST_MAX_CHARS) continue;
    if (hasBadChars(line)) continue;
    out.push(line);
  }
  return out;
}

// todos.txt 본문 -> [{tag, importance, title, prompt}]  (스크립트가 모델 출력으로 쓰는 신뢰 못 할 파일: 엄격 파싱)
// 줄 형식: <tag>|<importance>|<title>|<prompt>  (| 정확히 3개)
const TODO_MAX = 12; // 셸 apply_todos 의 병합 결과 상한(MAX_TOTAL)과 같다. 패널은 스크롤된다
const TODO_LINE_MAX_CHARS = 400;
const TODO_TITLE_MAX = 60;
const TODO_PROMPT_MAX = 120;
const TODO_TAG_RE = /^[0-9A-Za-z가-힣-]{1,12}$/;
const TODO_IMP_RE = /^(10|[1-9])$/;
const PROJ_SLUG_RE = /^[0-9a-z가-힣-]{1,24}$/;
// 태그 칸 -> { tag, slug }. 슬러그 형식이 틀리면 줄을 버리지 않고 slug 만 null(셸 textclean.split_project 와 같은 규칙). 태그 검증은 호출 쪽.
function splitProjectField(field) {
  const i = typeof field === 'string' ? field.indexOf('/') : -1;
  if (i < 0) return { tag: field, slug: null };
  const slug = field.slice(i + 1);
  return { tag: field.slice(0, i), slug: PROJ_SLUG_RE.test(slug) ? slug : null };
}
// @MX:ANCHOR [todo-parse] 앱 쪽 엄격 파서(셸과 같은 규칙)
// @MX:SPEC docs/specs/todos.md
function parseTodos(text, truncated = false) {
  if (typeof text !== 'string') return [];
  const rows = text.split(/\r?\n/);
  if (truncated) rows.pop(); // 잘렸으면 마지막(불완전) 줄 버림
  const out = [];
  for (const raw of rows) {
    if (out.length >= TODO_MAX) break;
    if (!raw.trim() || [...raw].length > TODO_LINE_MAX_CHARS) continue;
    const f = raw.split('|');
    if (f.length !== 4) continue;
    const [tagField, imp, rawTitle, rawPrompt] = f;
    const { tag, slug } = splitProjectField(tagField); // `태그` 또는 `태그/슬러그`(슬러그가 틀리면 슬러그만 뗀다)
    if (!TODO_TAG_RE.test(tag) || !TODO_IMP_RE.test(imp)) continue;
    const title = cleanQuestText(rawTitle);
    let prompt = cleanQuestText(rawPrompt);
    if (prompt && !isSafeQuestStart(prompt)) prompt = ''; // 붙여넣어도 거부될 프롬프트: 직접 할 일로 취급
    if (!title || [...title].length > TODO_TITLE_MAX || [...prompt].length > TODO_PROMPT_MAX) continue;
    const item = { tag, importance: Number(imp), title, prompt };
    if (slug) item.project = tag + '/' + slug; // 프로젝트를 가리킬 때만 붙는다
    out.push(item);
  }
  return out;
}

// suggestions.txt 문장 -> 할 일 항목(todos.txt 가 없거나 유효 항목이 없을 때의 대체)
function todosFromSuggestions(list) {
  return (Array.isArray(list) ? list : []).slice(0, TODO_MAX).map((s) => ({ tag: '추천', importance: 5, title: s, prompt: s }));
}

// todosRes/sugRes: {text, truncated}|null (readRegular 결과)
// @MX:ANCHOR [todo-resolve] todos.txt 를 먼저 쓰고 없으면 suggestions.txt 를 쓴다
// @MX:SPEC docs/specs/todos.md
function resolveTodos(todosRes, sugRes) {
  const t = todosRes ? parseTodos(todosRes.text, todosRes.truncated) : [];
  if (t.length) return t;
  return sugRes ? todosFromSuggestions(parseSuggestions(sugRes.text, sugRes.truncated)) : [];
}

// 렌더러가 보여 준 항목의 비교 키: 제목과 프롬프트(정리된 문자열에는 \n 이 없으므로 모호하지 않다)
// 중요도(1~10)가 7 이상이면 별 하나를 붙인다(그 아래는 표시 없음)
function todoStarred(importance) { return Number(importance) >= 7; }

function todoKey(item) { return item ? item.title + '\n' + item.prompt : ''; }

// main 이 가진 목록의 index 항목이 렌더러가 본 shown(todoKey)과 같을 때만 그 항목을 돌려준다
function matchTodo(items, index, shown) {
  if (!Array.isArray(items) || !Number.isInteger(index) || index < 0 || index >= items.length) return null;
  return typeof shown === 'string' && todoKey(items[index]) === shown ? items[index] : null;
}

// ---- 할 일 개별 완료/안 함 (앱 소유 파일 data/todo-done.txt) ----
// 한 줄 `<epoch초>|<done|skip>|<태그 또는 태그/슬러그>|<제목>`(정확히 4칸). 최대 200줄, 14일 지난 줄은 쓸 때 지운다. 파일은 32768바이트(UTF-8)를 넘지 않게 오래된 줄부터 덜어 낸다. 화면은 최근 7일 줄과 최상위 태그·제목 키가 모두 같은 할 일을 걸러 낸다.
const TODO_DONE_MAX = 200;
const TODO_DONE_KEEP_SEC = 14 * 86400;
const TODO_DONE_HIDE_SEC = 7 * 86400;
// 셸 scripts/textclean.py 의 TODO_DONE_MAX_BYTES 와 반드시 같아야 한다(넘으면 셸이 파일 전체를 무시한다). 시험이 두 값을 대조한다.
// @MX:WARN 이 상수를 셸의 같은 상수와 따로 바꾸지 않는다
// @MX:REASON 값이 다르면 셸이 파일 전체를 무시해 완료 표시가 모두 풀린다
const TODO_DONE_MAX_BYTES = 32768;
const TODO_DONE_KINDS = ['done', 'skip'];
// 셸의 " ".join(title.split()).casefold() 의 근사: 공백 접기 + 소문자화(ß ς ſ 만 따로 처리). ASCII·한글은 같지만 모든 코드포인트에서 일치하지는 않는다
// @MX:WARN scripts/textclean.py 의 title_key 와 제목 정규형을 따로 고치지 않는다
// @MX:REASON 두 정규형이 어긋나면 앱이 가린 항목을 셸이 되살린다(완전히 같지는 않다)
function titleKey(title) {
  if (typeof title !== 'string') return '';
  return title.split(/\s+/).filter(Boolean).join(' ').toLowerCase().replace(/\u00df|\u1e9e/g, 'ss').replace(/\u03c2/g, '\u03c3').replace(/\u017f/g, 's');
}
// 제목이 파일에 기록될 수 있는가: 정리 함수를 거친 값 그대로여야 하고(제어문자·bidi 없음), | 가 없고, 1~60자
function todoTitleRecordable(title) {
  return typeof title === 'string' && title !== '' && cleanQuestText(title) === title && !title.includes('|') && [...title].length <= TODO_TITLE_MAX;
}
function validTodoDoneTag(f) { return typeof f === 'string' && (TODO_TAG_RE.test(f) || PROJ_KEY_RE.test(f)); }
function validTodoDoneEntry(e) {
  return isPlainObject(e) && Number.isInteger(e.at) && e.at >= 1e8 && e.at <= 99999999999 && TODO_DONE_KINDS.includes(e.kind) && validTodoDoneTag(e.tag) && todoTitleRecordable(e.title);
}
// main 이 가진 할 일 항목 -> 기록 한 줄(없으면 null). 제목·태그는 항목의 값만 쓴다(렌더러가 보낸 문자열은 쓰지 않는다)
function makeTodoDone(item, kind, nowSec) {
  if (!item) return null;
  const e = { at: nowSec, kind, tag: item.project || item.tag, title: item.title };
  return validTodoDoneEntry(e) ? e : null;
}
const todoMarkable = (item) => !!item && todoTitleRecordable(item.title);
function formatTodoDone(entries) { return entries.map((e) => [e.at, e.kind, e.tag, e.title].join('|') + '\n').join(''); }
// 줄 수 200 상한 + 파일 바이트 상한: 앞(오래된) 줄부터 덜어 낸다
function fitTodoDone(entries) {
  let cur = entries.length > TODO_DONE_MAX ? entries.slice(entries.length - TODO_DONE_MAX) : entries;
  let total = 0; const sizes = cur.map((e) => { const b = Buffer.byteLength(formatTodoDone([e]), 'utf8'); total += b; return b; });
  let drop = 0;
  while (total > TODO_DONE_MAX_BYTES && drop < cur.length) total -= sizes[drop++];
  return drop ? cur.slice(drop) : cur;
}
// 본문 -> 유효한 줄 배열(파일 순서). 형식 틀린 줄은 버리고, 200줄을 넘으면 마지막 200줄만. truncated 면 마지막(불완전) 줄은 버린다
// @MX:ANCHOR [todo-done-parse] 완료 표시 파일을 읽는다
// @MX:SPEC docs/specs/todos.md
function parseTodoDone(text, truncated = false) {
  if (typeof text !== 'string') return [];
  const rows = text.split(/\r?\n/);
  if (truncated) rows.pop();
  const out = [];
  for (const raw of rows) {
    if (!raw || raw.length > 400) continue;
    const f = raw.split('|');
    if (f.length !== 4 || !/^[0-9]{9,11}$/.test(f[0])) continue;
    const e = { at: Number(f[0]), kind: f[1], tag: f[2], title: f[3] };
    if (validTodoDoneEntry(e)) out.push(e);
  }
  return out.length > TODO_DONE_MAX ? out.slice(out.length - TODO_DONE_MAX) : out;
}
// 14일(KEEP) 넘은 줄과 하루 넘게 미래인 줄을 지우고 최근 200줄만
function pruneTodoDone(entries, nowSec) {
  const kept = (Array.isArray(entries) ? entries : []).filter((e) => validTodoDoneEntry(e) && nowSec - e.at <= TODO_DONE_KEEP_SEC && e.at - nowSec <= 86400);
  return fitTodoDone(kept);
}
function addTodoDone(entries, added, nowSec) { return pruneTodoDone([...(Array.isArray(entries) ? entries : []), ...(Array.isArray(added) ? added : [])], nowSec); }
// 방금 쓴 그 줄만 제거(같은 줄이 여럿이면 가장 뒤의 것 하나씩). 하나도 못 찾으면 같은 배열을 돌려준다
function removeTodoDone(entries, targets) {
  let cur = Array.isArray(entries) ? entries : [];
  for (const t of Array.isArray(targets) ? targets : []) {
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i];
      if (e.at === t.at && e.kind === t.kind && e.tag === t.tag && e.title === t.title) { cur = [...cur.slice(0, i), ...cur.slice(i + 1)]; break; }
    }
  }
  return cur;
}
// 표시 키: 최상위 태그('/' 앞) + 제목 키. 기록의 태그는 `태그/슬러그` 일 수 있고 할 일 쪽은 항상 item.tag 가 최상위 태그다(셸과 같은 규칙)
const todoMarkKey = (tag, title) => String(tag).split('/')[0] + '\n' + titleKey(title);
// 최근 7일 안의 기록과 최상위 태그·제목 키가 모두 같은 할 일은 뺀다(제목만 같고 태그가 다르면 남긴다)
// @MX:ANCHOR [todo-filter] 표시된 항목을 목록에서 뺀다
// @MX:SPEC docs/specs/todos.md
function filterTodos(todos, entries, nowSec) {
  const hide = new Set();
  for (const e of Array.isArray(entries) ? entries : []) if (nowSec - e.at <= TODO_DONE_HIDE_SEC && e.at - nowSec <= 86400) hide.add(todoMarkKey(e.tag, e.title));
  return hide.size ? (Array.isArray(todos) ? todos : []).filter((t) => !hide.has(todoMarkKey(t.tag, t.title))) : (Array.isArray(todos) ? todos : []);
}
// 시작·갱신 때 읽기(Node 전용): { status: 'missing'|'corrupt'|'error'|'ok', data }.
// corrupt = 일반 파일이 아니거나(링크·FIFO·폴더) 상한을 넘음 -> 호출 쪽이 .bak 으로 치운다. error = 그 밖의 읽기 오류(EMFILE·EACCES 등) -> 호출 쪽은 메모리 값을 그대로 두고 파일은 건드리지 않는다.
function readTodoDoneFile(file) {
  const fs = require('fs');
  let lst;
  try { lst = fs.lstatSync(file); } catch (err) { return err && err.code === 'ENOENT' ? { status: 'missing', data: [] } : { status: 'error', data: [] }; }
  if (!lst.isFile() || lst.size > TODO_DONE_MAX_BYTES) return { status: 'corrupt', data: [] };
  let fd = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > TODO_DONE_MAX_BYTES) return { status: 'corrupt', data: [] };
    const buf = Buffer.alloc(st.size);
    const n = fs.readSync(fd, buf, 0, st.size, 0);
    return { status: 'ok', data: parseTodoDone(buf.toString('utf8', 0, n)) };
  } catch (err) {
    return { status: err && (err.code === 'ELOOP') ? 'corrupt' : 'error', data: [] }; // O_NOFOLLOW 로 링크가 막히면 ELOOP
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}
function saveTodoDone(file, entries) {
  if (!Array.isArray(entries) || entries.length > TODO_DONE_MAX || !entries.every(validTodoDoneEntry)) return false;
  return writeTextAtomic(file, formatTodoDone(fitTodoDone(entries)), 'todo-done'); // 바이트 상한을 넘으면 오래된 줄부터 덜어 내고 쓴다
}

// ---- 할 일의 출처 세션 (셸 소유 data/todo-src.txt; 이 파일은 신뢰하지 않는다) ----
// 한 줄 `<epoch초>|<세션 uuid>|<cwd>|<태그[/슬러그]>|<제목 키>`(정확히 5칸). 제목 키는 titleKey(제목)과 같은 규칙, 태그는 최상위 태그로 비교한다(완료 표시와 같다).
// 상한은 셸 scripts/textclean.py 의 TODO_SRC_* 와 같아야 한다(시험이 대조한다).
const TODO_SRC_MAX_BYTES = 65536;
const TODO_SRC_MAX_LINES = 100;
const TODO_SRC_TTL_SEC = 30 * 86400;
const TODO_SRC_CWD_MAX = 400;
const TODO_SRC_KEY_MAX = 240;
const TODO_RESUME_STALE_SEC = 2 * 86400; // 마지막 활동이 이보다 오래된 세션은 기본으로 이어 열지 않는다(대화 전체를 다시 불러와 사용량이 든다)
const RESUME_RECENT_MS = 10 * 60 * 1000;
const RETRY_TTL_MS = 5 * 60 * 1000;
const SESSION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validSessionUuid = (s) => typeof s === 'string' && SESSION_UUID_RE.test(s);
// cwd: 절대 경로, 1~400자, 제어·서식 문자·`|` 없음, 정규화된 형태(빈 칸·. · .. 조각·끝 / 없음)
function validSrcCwd(c) {
  if (typeof c !== 'string' || !c.startsWith('/') || c.length < 2 || [...c].length > TODO_SRC_CWD_MAX || hasBadChars(c) || c.includes('|')) return false;
  return c.slice(1).split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}
// 본문 -> [{ at, sid, cwd, tag, project?, key }] (파일 순서). 틀린 줄(칸 수·epoch·uuid·cwd·태그·키·30일 초과·하루 넘는 미래)은 버리고, 같은 (최상위 태그, 키)는 가장 새 것 하나만(같으면 뒤의 것)
// @MX:ANCHOR [todo-src-parse] 출처 세션 파일의 줄을 검증한다
// @MX:SPEC docs/specs/todos.md
function parseTodoSrc(text, nowSec, truncated = false) {
  if (typeof text !== 'string' || !Number.isFinite(nowSec)) return [];
  const rows = text.split(/\r?\n/);
  if (truncated) rows.pop();
  const best = new Map();
  for (const raw of rows) {
    if (!raw || raw.length > 2000 || raw.includes('\uFFFD')) continue; // 깨진 바이트가 든 줄만 버린다
    const f = raw.split('|');
    if (f.length !== 5) continue;
    const [ep, sid, cwd, tagField, key] = f;
    if (!/^[0-9]{9,12}$/.test(ep) || !validSessionUuid(sid) || !validSrcCwd(cwd)) continue;
    const { tag, slug } = splitProjectField(tagField);
    if (!TODO_TAG_RE.test(tag) || (tagField.includes('/') && !slug)) continue;
    if (!key || [...key].length > TODO_SRC_KEY_MAX || hasBadChars(key)) continue;
    const at = Number(ep);
    if (at > nowSec + 86400 || at < nowSec - TODO_SRC_TTL_SEC) continue;
    const k = tag + '\n' + key;
    const cur = best.get(k);
    if (!cur || at >= cur.at) best.set(k, { at, sid, cwd, tag, project: slug ? tag + '/' + slug : undefined, key });
  }
  return [...best.values()];
}
// 시작·갱신 때 읽기(Node 전용): 일반 파일(링크 아님)·소유자가 현재 사용자·다른 사람이 쓸 수 없음·TODO_SRC_MAX_BYTES 이하일 때만. 아니면 []
function readTodoSrcFile(file, nowSec, uid) {
  const fs = require('fs');
  let fd = null;
  try {
    const lst = fs.lstatSync(file);
    if (!lst.isFile() || lst.size > TODO_SRC_MAX_BYTES || lst.uid !== uid || (lst.mode & 0o022) !== 0) return [];
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > TODO_SRC_MAX_BYTES || st.uid !== uid) return [];
    const buf = Buffer.alloc(st.size);
    const n = fs.readSync(fd, buf, 0, st.size, 0);
    return parseTodoSrc(buf.toString('utf8', 0, n), nowSec);
  } catch { return []; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}
// 할 일 항목 -> 출처 항목(없으면 null). 항목은 최상위 태그(item.tag)와 제목 키로 맺는다
function findTodoSrc(entries, item) {
  if (!item || !Array.isArray(entries)) return null;
  const tag = String(item.tag); const key = titleKey(item.title);
  return entries.find((e) => e.tag === tag && e.key === key) || null;
}
// 화면 힌트: 폴더 이름(정리·짧게)과 기록 시각만. 경로 전체는 렌더러로 보내지 않는다
function todoSrcHint(src) {
  if (!src) return null;
  const base = src.cwd.split('/').filter(Boolean).pop() || '/';
  const folder = [...cleanQuestText(base)].slice(0, 24).join('').trim();
  return folder ? { folder, at: src.at } : null;
}
// Claude 가 기록(transcript)을 두는 위치: <projects>/<slug(cwd)>/<세션 uuid>.jsonl
function transcriptFileFor(projectsDir, cwd, sid) {
  return String(projectsDir).replace(/\/+$/, '') + '/' + projectSlug(cwd) + '/' + sid + '.jsonl';
}
// 경로 계산(순수): 이 파일은 렌더러에서도 불러 node 의 path 를 쓰지 못한다
function absPath(base, p) { const out = []; for (const x of (p.startsWith('/') ? p : base + '/' + p).split('/')) { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); } return '/' + out.join('/'); }
const parentDir = (p) => absPath(p, '..');
// 작업 폴더와 같은 git 저장소의 다른 작업 트리 폴더들(순수: 파일 시스템은 fsx 로만). 지금 있는 폴더만. git 저장소가 아니거나 읽지 못하면 빈 목록
function gitWorktreeDirs(real, fsx) {
  if (!fsx || typeof fsx.readdir !== 'function' || typeof fsx.readText !== 'function' || typeof real !== 'string' || !real.startsWith('/')) return [];
  const st = (p) => { try { return fsx.lstat(p); } catch { return null; } };
  const line = (p) => { const s = st(p); if (!s || !s.isFile() || !(s.size <= 4096)) return ''; try { return String(fsx.readText(p)).split('\n')[0].trim(); } catch { return ''; } };
  let top = absPath('/', real); let g = st(absPath(top, '.git'));
  while (!g && top !== '/') { top = parentDir(top); g = st(absPath(top, '.git')); }
  if (!g) return [];
  let common = absPath(top, '.git');
  if (g.isFile()) { // 작업 트리 안이다: .git 파일이 가리키는 폴더의 commondir 이 원래 저장소다
    const m = /^gitdir: (.+)$/.exec(line(common)); if (!m) return [];
    const gd = absPath(top, m[1]); const c = line(gd + '/commondir'); common = c ? absPath(gd, c) : gd;
  } else if (!g.isDirectory()) return [];
  const out = common.endsWith('/.git') ? [parentDir(common)] : [];
  let names = []; try { names = fsx.readdir(common + '/worktrees'); } catch { names = []; }
  for (const n of names) { const f = line(common + '/worktrees/' + n + '/gitdir'); if (f) out.push(parentDir(absPath(common + '/worktrees/' + n, f))); }
  return [...new Set(out)].filter((d) => { const s = st(d); return !!s && s.isDirectory(); });
}
// 세션 uuid 의 대화 기록 파일을 찾는다(순수) -> 경로 | null. 먼저 작업 폴더의 자리를 본다. 무엇이든 있으면 그것을 돌려준다(링크·소유자 검사는 부르는 쪽).
// 세션이 일하다 워크트리로 들어가면 Claude 가 기록 파일을 그 워크트리 폴더 이름 아래로 옮긴다. 그 자리에 없으면 같은 저장소의 작업 트리 자리를 본다(app-shell R21).
// 무관한 폴더의 기록은 찾지 않는다: Claude 의 --resume 도 같은 저장소의 작업 트리만 본다
function transcriptFind(projectsDir, cwd, sid, fsx) {
  if (typeof projectsDir !== 'string' || !projectsDir || !validSessionUuid(sid) || !fsx) return null;
  const at = (p) => { try { return fsx.lstat(p) || null; } catch { return null; } };
  const first = transcriptFileFor(projectsDir, cwd, sid);
  if (at(first)) return first;
  let best = null; let bestMs = -Infinity;
  for (const d of gitWorktreeDirs(cwd, fsx)) {
    const f = transcriptFileFor(projectsDir, d, sid); const t = at(f);
    if (t && t.isFile() && t.mtimeMs > bestMs) { best = f; bestMs = t.mtimeMs; }
  }
  return best;
}
// 상태 파일의 transcript_path -> Claude 세션 uuid(없으면 null). <projects>/<slug>/<uuid>.jsonl 형태만 받는다(하위 에이전트 기록·바깥 경로·.. 조각·대문자 uuid 는 거부)
function transcriptSessionId(p, projectsDirs) {
  if (!validTranscriptPath(p) || p.includes('//') || p.split('/').some((seg) => seg === '.' || seg === '..')) return null;
  const dirs = (Array.isArray(projectsDirs) ? projectsDirs : [projectsDirs]).filter((d) => typeof d === 'string' && d.startsWith('/') && d.length > 1).map((d) => d.replace(/\/+$/, ''));
  const parts = p.split('/'); // ['', ..., projects 폴더들..., slug, '<uuid>.jsonl']
  if (parts.length < 4) return null;
  const file = parts[parts.length - 1]; const slug = parts[parts.length - 2];
  if (!slug || slug === '.' || slug === '..') return null;
  const dir = parts.slice(0, -2).join('/');
  if (!dirs.includes(dir)) return null;
  const m = /^([0-9a-f-]{36})\.jsonl$/.exec(file);
  return m && validSessionUuid(m[1]) ? m[1] : null;
}
// 클릭 결정(순수): src = 출처 항목 또는 null / ctx = { projectsDir, nowMs, uid, force, workspaces: [{ id, sid, atMs, live }], fs: { lstat, stat, realpath } }
//  -> { action: 'switch', wsId } | { action: 'resume', sid, cwd, lastMs } | { action: 'new', reason, canForce? }
// reason: no-source | bad-source | no-folder | no-transcript | too-old. 파일 시스템은 ctx.fs 로만 만진다(읽기 전용)
// @MX:ANCHOR [todo-open-decide] 전환, 이어 열기, 새로 열기를 정한다
// @MX:SPEC docs/specs/todos.md
function decideTodoOpen(src, ctx) {
  if (!src || typeof src !== 'object') return { action: 'new', reason: 'no-source' };
  if (!validSessionUuid(src.sid) || !validSrcCwd(src.cwd) || !ctx || typeof ctx.projectsDir !== 'string' || !ctx.fs) return { action: 'new', reason: 'bad-source' };
  // 그 세션이 이미 열려 있으면 그리로(여럿이면 가장 최근에 활동한 것)
  let hit = null;
  for (const w of Array.isArray(ctx.workspaces) ? ctx.workspaces : []) {
    if (!w || w.sid !== src.sid || w.live !== true || typeof w.id !== 'string') continue;
    if (!hit || (Number.isFinite(w.atMs) ? w.atMs : 0) >= (Number.isFinite(hit.atMs) ? hit.atMs : 0)) hit = w;
  }
  if (hit) return { action: 'switch', wsId: hit.id };
  let real;
  try {
    const l = ctx.fs.lstat(src.cwd); // 마지막 조각이 링크이면 거부
    if (!l || !l.isDirectory() || (typeof l.isSymbolicLink === 'function' && l.isSymbolicLink())) return { action: 'new', reason: 'no-folder' };
    real = ctx.fs.realpath(src.cwd); // Claude 는 실제 경로로 기록 폴더 이름을 만든다
    if (!workspaceDirOk(ctx.fs.stat(real), ctx.uid)) return { action: 'new', reason: 'no-folder' };
  } catch { return { action: 'new', reason: 'no-folder' }; }
  let lastMs;
  try {
    const file = transcriptFind(ctx.projectsDir, real, src.sid, ctx.fs); // 워크트리로 옮겨 간 기록도 찾는다. Claude 는 같은 git 저장소의 워크트리 세션을 원래 폴더에서 --resume 할 수 있다
    if (!file) return { action: 'new', reason: 'no-transcript' };
    for (const dd of [ctx.projectsDir.replace(/\/+$/, ''), parentDir(file)]) { const d = ctx.fs.lstat(dd); if (!d || !d.isDirectory() || d.isSymbolicLink()) return { action: 'new', reason: 'no-transcript' }; } // 링크 폴더는 거부
    const t = ctx.fs.lstat(file);
    if (!t || !t.isFile() || (typeof t.isSymbolicLink === 'function' && t.isSymbolicLink()) || !Number.isFinite(t.mtimeMs)) return { action: 'new', reason: 'no-transcript' };
    if (t.uid !== ctx.uid) return { action: 'new', reason: 'no-transcript' }; // 다른 사용자 소유의 기록은 이어 열지 않는다
    lastMs = t.mtimeMs;
  } catch { return { action: 'new', reason: 'no-transcript' }; }
  if (ctx.force !== true && ctx.nowMs - lastMs > TODO_RESUME_STALE_SEC * 1000) return { action: 'new', reason: 'too-old', canForce: true };
  return { action: 'resume', sid: src.sid, cwd: src.cwd, lastMs, recent: ctx.nowMs - lastMs < RESUME_RECENT_MS }; // recent: 방금까지 쓰던 세션 — 다른 곳에서 열려 있을 수 있다(main 이 확인을 묻는다)
}
// 클릭 결과 사유 -> 문구 키(문구는 i18n.js 의 'todo.open.<사유>')
const OPEN_REASONS = ['no-source', 'bad-source', 'no-folder', 'no-transcript', 'too-old', 'agent-busy', 'timeout', 'busy-ui', 'max', 'stale', 'no-prompt', 'invalid', 'inactive', 'no-term', 'not-ready', 'unsafe-start', 'no-maru', 'shell', 'typed'];
function openNoticeKey(reason) { return 'todo.open.' + (OPEN_REASONS.includes(reason) ? reason : 'invalid'); }

// ---- 읽기 화면: 세션이 끝난 뒤 다시 시작 ----
// "세션이 끝났다" 판정(순수). 애매하면 거짓이다. 입력 c:
//   busyUi: 앱 재시작·작업 공간 닫는 중·폴더 고르는 중 등 / launched: 앱이 이 pty 에서 Claude 실행 줄을 썼다 / sawUp: Claude 가 이 pty 에서 실제로 떴다(claudeSeenStep)
//   exited: pty 가 스스로 끝났다(앱은 exec 로 Claude 를 띄우므로 Claude 가 끝나면 pty 도 끝난다). 이 경우만 끝남으로 본다 — 셸이 앞에 있는 pty 는 Claude 가 실행 중인지 가를 수 없어 끝남으로 보지 않는다
//   exitCode: pty 의 종료 코드. 127(명령을 찾지 못함)이면 Claude 가 뜬 적 없는 종료라 끝남으로 보지 않는다
function readEnded(c) {
  const { busyUi, launched, sawUp, exited, exitCode } = c && typeof c === 'object' ? c : {};
  if (busyUi !== false || launched !== true || sawUp !== true || exited !== true) return false;
  return exitCode !== 127;
}
// "Claude 가 이 pty 에서 실제로 떴다" 표지의 한 걸음(순수). claudeProc(이름 기억)와 따로 둔다 — 이어 열기·루트·할 일·하위 세션은 claudeUp 이 먼저 참이 돼 이름을 기억하는 자리가 뒤로 밀리기 때문이다.
// c = { watchProc, sawUp, claudeUp, claudeProc, sawOn, sawOnSeen, inWindow } -> { sawUp, sawOnSeen, tryName }
//  - watchProc 가 아니면(앱이 claude 실행 줄을 쓰지 않았다) 늘 거짓
//  - 참이 되는 때: claudeUp 이 참이다 / Claude 프로세스 이름을 기억했다(claudeProc). 셸의 붙여넣기 모드 켬(sawOn)만으로는 참이 되지 않는다
//  - tryName: 켬을 본 뒤(inWindow 안에서) 이름을 아직 모르면 호출자가 포그라운드 이름을 읽어 보라는 뜻
function claudeSeenStep(c) {
  const { watchProc, sawUp, claudeUp, claudeProc, sawOn, sawOnSeen, inWindow } = c && typeof c === 'object' ? c : {};
  if (watchProc !== true) return { sawUp: false, sawOnSeen: false, tryName: false };
  const seenOn = sawOnSeen === true || sawOn === true;
  const named = typeof claudeProc === 'string' && claudeProc !== '';
  return { sawUp: sawUp === true || claudeUp === true || named, sawOnSeen: seenOn, tryName: !named && seenOn && inWindow === true };
}
// 읽기 화면 다시 시작의 요청 표지 다시 확인(순수). 표지(ticket = { at, gen })가 3초 안이고, 같은 끝난 pty(gen)를 가리키고, 지금도 끝난 상태일 때만 참
const RESTART_TICKET_MS = 3000;
function restartTicketOk(ticket, now, gen, ended) {
  if (!ticket || typeof ticket !== 'object' || ended !== true) return false;
  if (!Number.isFinite(ticket.at) || !Number.isFinite(now) || now < ticket.at || now - ticket.at > RESTART_TICKET_MS) return false;
  return ticket.gen !== undefined && ticket.gen !== null && ticket.gen === gen;
}
// 이어 열 세션의 기록 파일이 pty 가 끝난 뒤 앱 밖에서 다시 쓰였는가(순수). 기록 수정 시각이 끝난 시각보다 2초 넘게 뒤면 참. 둘 중 하나를 모르면 참(확인을 묻는다)
const ENDED_RESUME_SLACK_MS = 2000;
function endedResumeRecent({ lastMs, endedAt } = {}) {
  if (!Number.isFinite(lastMs) || !Number.isFinite(endedAt) || endedAt <= 0) return true;
  return lastMs - endedAt > ENDED_RESUME_SLACK_MS;
}
// decideTodoOpen 의 결과를 "끝난 세션 이어 열기" 판정으로 바꾼다(순수). { ok:true, mode:'resume', sid } | { ok:true, mode:'switch', wsId } | { ok:false, reason }
function endedResumeVerdict(dec, sid) {
  if (!validSessionUuid(sid) || !dec || typeof dec !== 'object') return { ok: false, reason: 'no-session' };
  if (dec.action === 'switch' && typeof dec.wsId === 'string' && dec.wsId) return { ok: true, mode: 'switch', wsId: dec.wsId };
  if (dec.action === 'resume' && dec.sid === sid) return Number.isFinite(dec.lastMs) ? { ok: true, mode: 'resume', sid, lastMs: dec.lastMs } : { ok: true, mode: 'resume', sid }; // lastMs: 기록 파일 수정 시각(앱 밖에서 다시 썼는지 보는 데 쓴다)
  return { ok: false, reason: dec.reason === 'no-transcript' ? 'no-transcript' : 'no-folder' };
}

// ---- 입력줄 채우기 안전장치(순수 함수; main 이 pty 상태를 모아 넘긴다) ----
// 포그라운드 프로세스 이름이 셸·login 이면 true. 명시한 이름만 거부한다(비었거나 모르는 이름은 false — 기존 채우기를 막지 않는다). `-zsh`·경로 형태도 같은 이름으로 본다
const SHELL_NAMES = new Set(['zsh', 'bash', 'sh', 'fish', 'dash', 'ksh', 'tcsh', 'csh', 'login']);
function isShellProcessName(name) {
  if (typeof name !== 'string' || !name || name.length > 1024) return false;
  const base = name.trim().replace(/\/+$/, '').split('/').pop().replace(/^-+/, '').toLowerCase();
  return SHELL_NAMES.has(base);
}
// pty 로 가는 데이터가 사용자의 입력인가: 터미널이 스스로 보내는 응답(CSI·OSC·DCS: 포커스·커서 위치·장치 속성)을 빼고 남는 게 있으면 입력
function isUserInput(data) {
  if (typeof data !== 'string' || !data) return false;
  const rest = data.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1bP[^\x1b]*\x1b\\/g, '').replace(/\x1b\[[0-9;?<>=! ]*[@-~]/g, '');
  return rest.length > 0;
}
// 붙여넣기 모드 표시(?2004h/l)를 청크마다 따라간다. st = { tail, bracketed, awaitClaude, sawOff, claudeUp } -> 새 st(입력은 바꾸지 않는다)
// awaitClaude(우리가 연 작업 공간): 셸이 줄을 받아들이며 끄고(l) 그 뒤 켜는(h) 것을 claudeUp 으로 센다. 셸이 살아 있어도 같은 순서가 나오므로 claudeUp 만으로 "Claude 가 떴다"를 확정하지 않는다 — fillStep 이 포그라운드 프로세스도 본다
function bpStep(st, chunk) {
  const s = String((st && st.tail) || '') + String(chunk);
  const re = /\x1b\[\?2004([hl])/g; let m; let last = null; let sawOff = !!(st && st.sawOff); let claudeUp = !!(st && st.claudeUp); let sawOn = false; // sawOn: 이번 걸음에 ?2004h 가 있었다(셸이 2004l 을 안 내는 설정에서도 claudeUpAfter 가 쓴다)
  while ((m = re.exec(s)) !== null) {
    last = m[1]; if (m[1] === 'h') sawOn = true;
    if (st && st.awaitClaude) { if (m[1] === 'l') sawOff = true; else if (sawOff) claudeUp = true; }
  }
  return { ...st, tail: s.slice(-7), bracketed: last === 'h' ? true : last === 'l' ? false : !!(st && st.bracketed), sawOff, claudeUp, sawOn };
}
// 셸과 무관한 두 번째 claudeUp 판정(순수). zsh 의 `unset zle_bracketed_paste` 처럼 셸이 ?2004l 을 내지 않으면 bpStep 의 순서(l 다음 h)가 안 이뤄진다.
// 그래서 awaitClaude 인 작업 공간에서 붙여넣기 모드 켬(h)을 봤고 포그라운드가 셸이 아니면(이름을 알 때만) claude 가 뜬 것으로 본다. 래퍼는 bash 스크립트라 셸 이름이어서 이 단계에서 걸러진다.
function claudeUpAfter({ claudeUp, awaitClaude, sawOn, procName }) {
  if (claudeUp === true) return true;
  if (awaitClaude !== true || sawOn !== true) return false;
  return typeof procName === 'string' && procName.length > 0 && !isShellProcessName(procName);
}
// 기다리며 채우기의 한 걸음(순수). c = { elapsedMs, timeoutMs, exists, active, hasTerm, state, claudeOnly, claudeUp, bracketed, quietMs, procName, typed }
//  -> { do: 'abort', reason } | 'busy' | 'cancel'(기다리는 사이 사용자가 입력했다) | { do: 'stash', reason } | 'fill' | 'wait'
const READY_QUIET_MS = 400;
function fillStep(c) {
  if (!c || !c.exists) return { do: 'abort', reason: 'invalid' }; // 닫혔다
  if (c.typed) return { do: 'cancel' };
  if (c.state === 'exited') return { do: 'abort', reason: 'no-term' };
  if (c.state === 'unavailable') return { do: 'abort', reason: 'no-folder' };
  if (c.hasTerm) {
    if (c.state === 'busy' || c.state === 'waiting') return { do: 'busy' };
    const up = c.claudeOnly ? c.claudeUp === true : true;
    if (up && c.bracketed === true && c.quietMs >= READY_QUIET_MS && !isShellProcessName(c.procName)) {
      return c.active ? { do: 'fill' } : { do: 'stash', reason: 'inactive' }; // 기다리는 사이 다른 작업 공간으로 옮겼다: 몰래 채우지 않는다
    }
  }
  if (c.elapsedMs >= c.timeoutMs) return { do: 'stash', reason: 'timeout' };
  return { do: 'wait' };
}
// "채우기" 재시도 토큰: 만든 작업 공간이 아직 같은 pty(gen = 앱이 pty 마다 새로 만드는 id)이고 5분 안일 때만
function retryCheck(entry, cur, nowMs) {
  if (!entry || typeof entry.text !== 'string' || !entry.text || !Number.isFinite(entry.at)) return { ok: false, reason: 'stale' };
  if (!cur || cur.exists !== true || typeof entry.gen !== 'string' || !entry.gen || cur.gen !== entry.gen) return { ok: false, reason: 'stale' };
  if (!(nowMs - entry.at >= 0 && nowMs - entry.at <= RETRY_TTL_MS)) return { ok: false, reason: 'stale' };
  return { ok: true };
}
// 열려 있는 작업 공간이 어느 세션인가: 훅이 적은 transcript(상태 파일·마지막으로 본 값)가 우선. 우리가 --resume 으로 띄운 uuid 는
// 훅 상태가 아직 없고 사용자가 그 pty 에 입력을 넣기 전까지만 쓴다(그 뒤에는 /clear 등으로 다른 세션이 됐을 수 있다)
function sessionUuidOf({ hookSid, lastSid, resumeSid, hasState, typed, claudeSid } = {}) {
  if (validSessionUuid(hookSid)) return hookSid;
  if (validSessionUuid(lastSid)) return lastSid;
  if (validSessionUuid(resumeSid) && !hasState && !typed) return resumeSid;
  return validSessionUuid(claudeSid) ? claudeSid : null; // 앱이 --session-id 로 정해 준(또는 이어 연) 세션: 훅 정보가 없을 때의 마지막 근거(/clear 뒤에는 낡을 수 있다)
}
// 저장할 작업 공간. withSid(설정 켜짐)면 모두 저장하고 알려진 세션 uuid·prevSid 를 함께 적는다. 꺼져 있으면 uuid 는 적지 않고, 할 일 클릭의 이어 열기로 띄운 임시 작업 공간(transient)은 뺀다.
// 활성 위치는 저장되는 목록 안의 위치. 남는 게 없으면 null(파일을 건드리지 않는다)
function workspacesToSave(items, activeId, withSid = true) {
  const keep = (Array.isArray(items) ? items : []).filter((x) => x && typeof x.cwd === 'string' && (withSid || !x.transient));
  if (!keep.length) return null;
  const a = keep.findIndex((x) => x.id === activeId);
  // 하위 세션: parentId 가 저장되는 목록 안의 최상위 작업 공간을 가리킬 때만 id·parentId 를 적는다(아니면 최상위로 내린다)
  const byId = new Map(keep.filter((x) => validWsId(x.id)).map((x) => [x.id, x]));
  const parentOf = (x) => { const p = validWsId(x.parentId) && x.parentId !== x.id ? byId.get(x.parentId) : null; return p && !(validWsId(p.parentId) && byId.has(p.parentId)) ? p : null; };
  return { list: keep.map((x) => {
    const p = parentOf(x);
    return { cwd: x.cwd, title: x.title, ...(withSid && validSessionUuid(x.claudeSid) ? { claudeSid: x.claudeSid, claudeSidAt: x.claudeSidAt } : {}), ...(withSid && validSessionUuid(x.prevSid) ? { prevSid: x.prevSid } : {}),
      ...(typeof x.space === 'string' && /^company\/[a-z][a-z0-9-]{0,31}$/.test(x.space) ? { space: x.space } : {}), ...(isProjectKey(x.project) ? { project: x.project } : {}),...(typeof x.squad === 'string' && SQUAD_SLUG_RE.test(x.squad) && (x.origin === 'child' || p) ? { squad: x.squad } : {}), ...(x.origin === 'child' || p ? { origin: 'child' } : {}), ...((x.origin === 'child' || p) && x.done === true ? { done: true, ...(Number.isSafeInteger(x.doneAt) && x.doneAt > 1e11 ? { doneAt: x.doneAt } : {}), ...(typeof x.finalReport === 'string' && x.finalReport ? { finalReport: x.finalReport.slice(0, 4000) } : {}) } : {}), ...(x.by === 'user' && (x.origin === 'child' || p) ? { by: 'user' } : {}), ...(x.noAsk === true && (x.origin === 'child' || p) ? { noAsk: true } : {}), ...(x.fork === true && (x.origin === 'child' || p) && validWsId(x.trunkId) ? { fork: true, trunkId: x.trunkId } : {}), ...(validBreed(x.breed) ? { breed: x.breed } : {}), ...((x.origin === 'child' || p) && tellLogClean(x.tellLog).length ? { tellLog: tellLogClean(x.tellLog) } : {}), ...(!(x.origin === 'child' || p) && openLogClean(x.openLog).length ? { openLog: openLogClean(x.openLog) } : {}), ...((x.origin === 'child' || p) && x.done !== true && x.startStuck === true ? { startStuck: true } : {}), ...((x.origin === 'child' || p) && x.done !== true && x.startWait === true && x.startStuck !== true ? { startWait: true } : {}), ...(validWsId(x.id) ? { id: x.id } : {}), ...(p ? { parentId: p.id } : {}) };
  }), active: a >= 0 ? a : 0 };
}
// 하위 세션 이어 지시 결과 기록(main 의 tellLogSet)을 저장할 모양으로(순수): 최근 5개, at 은 ms 정수, r·why 는 짧은 소문자 이름만. 보낸 쪽(child.py tell·ws list)이 읽는다
const TELL_LOG_RS = ['sent', 'injected', 'forked', 'spawned', 'queued', 'full', 'refused', 'unsent', 'timeout', 'done', 'later', 'busy', 'cancel'];  // done·later·busy·cancel: 완료 요청(child R32)의 결과. injected: 일하는 중인 턴에 끼워 넣음(R36)
function tellLogClean(a) {
  if (!Array.isArray(a)) return [];
  return a.filter((e) => e && Number.isSafeInteger(e.at) && e.at > 0 && TELL_LOG_RS.includes(e.r)).slice(-5)
    .map((e) => ({ at: e.at, r: e.r, ...(typeof e.why === 'string' && /^[a-z]{1,12}$/.test(e.why) ? { why: e.why } : {}) }));
}
// 하위 세션 열기 결과 기록(main 의 openLogSet)을 저장할 모양으로(순수): 최상위(총괄) 작업 공간에만, 최근 OPEN_LOG_MAX 개. why 는 거절 까닭 코드(소문자·- 만). child.py open 이 읽는다(child R35)
const OPEN_LOG_RS = ['opened', 'asking', 'refused', 'renamed']; // renamed: 이름 바꾸기 요청(rename.md)의 결과. 거절은 refused 를 같이 쓴다
const OPEN_LOG_MAX = 40; // 이름 바꾸기 여러 건(1분 30건)을 한꺼번에 해도 child.py 가 읽기 전에 결과가 밀리지 않게
function openLogClean(a) {
  if (!Array.isArray(a)) return [];
  return a.filter((e) => e && Number.isSafeInteger(e.at) && e.at > 0 && OPEN_LOG_RS.includes(e.r)).slice(-OPEN_LOG_MAX)
    .map((e) => ({ at: e.at, r: e.r, ...(typeof e.why === 'string' && /^[a-z][a-z-]{0,23}$/.test(e.why) ? { why: e.why } : {}), ...(e.r === 'opened' && validStableId(e.id) ? { id: e.id } : {}) })); // id: 연 하위 세션(R41)
}
const WS_ID_RE = /^[0-9a-f]{16}$/;
const STABLE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/; // 스크립트와 맞춘 고정 작업 공간 id 형식(앱이 만드는 id 는 16 hex 로 이 안에 든다)
const validStableId = (s) => typeof s === 'string' && STABLE_ID_RE.test(s);
function validWsId(s) { return typeof s === 'string' && WS_ID_RE.test(s); }

// ---- 다시 켤 때 세션 이어 가기 ----
// 새로 여는 모든 작업 공간은 앱이 정한 uuid 로 `claude --session-id <uuid>` 를 실행한다(그 uuid 가 곧 claudeSid). 파일 시스템으로 짐작하지 않는다.
const RESTORE_ALIVE_SLACK_MS = 60 * 1000; // 기록이 "앱이 꺼진 시각" 보다 이만큼 넘게 새로우면 다른 곳에서 이어 쓴 것으로 본다
const OTHER_INSTANCE_MS = 45 * 1000;
const RESUME_FAIL_MS = 15 * 1000;
// 앱이 마지막으로 살아 있던 시각: 알려진 값(alive 파일·workspaces.json 의 aliveAt·그 파일의 수정 시각) 중 가장 새 것. 모르면 NaN
function pickAliveAt(...cands) {
  const v = cands.filter((x) => Number.isFinite(x) && x > 0);
  return v.length ? Math.max(...v) : NaN;
}
// 시작 방식: 지난번이 정상 종료(cleanExit)였으면 바로 다시 켰어도 normal. 아니면서 alive 시각이 45초 안이면 다른 앱 창이 살아 있다고 보고 아무것도 이어 열지 않는다
function startupMode({ cleanExit, aliveAtMs, nowMs }) {
  if (cleanExit === true) return 'normal';
  if (Number.isFinite(aliveAtMs) && Number.isFinite(nowMs) && Math.abs(nowMs - aliveAtMs) <= OTHER_INSTANCE_MS) return 'other-instance';
  return 'normal';
}
// 이어 열기가 실패했나(순수): --resume 으로 띄웠는데 0 이 아닌 코드로 끝났고, Claude 가 준비되기 전이거나 15초 안이면, 아직 한 번도 되돌리지 않았을 때만 새로 시작한다(되풀이 금지)
function resumeFailureDecision({ resumed, exitCode, ageMs, ready, fellBack }) {
  if (resumed !== true || fellBack === true) return 'none';
  if (!Number.isInteger(exitCode) || exitCode === 0) return 'none';
  return !ready || (Number.isFinite(ageMs) && ageMs < RESUME_FAIL_MS) ? 'fallback' : 'none';
}
// 안내가 지금 보여야 하나: 한 번도 안 보였으면(백그라운드 탭) 계속, 보인 뒤에는 8초
function noteVisible({ kind, shownAt, now }) {
  if (typeof kind !== 'string' || !kind) return false;
  return !Number.isFinite(shownAt) || now - shownAt < 8000;
}
// 새 세션에서 사용자가 첫 프롬프트를 보냈으면(글자를 넣고 Enter) 이전 세션 포인터(prevSid)를 버린다
// /clear 뒤 「이전 대화 다시 열기」: 세션 시작 표지(source: clear)를 처음 본 때, 되돌아갈 옛 세션 id 를 정한다(순수). 없으면 null.
// oldSid = 그때 앱이 아는 세션 id(훅 상태 파일의 값이 먼저, 없으면 앱이 기억한 값). 표지의 새 id 와 같거나 uuid 가 아니면 적지 않는다
function clearPrevSid(mark, oldSid) {
  if (!mark || mark.source !== 'clear' || !validSessionUuid(oldSid) || mark.sid === oldSid) return null;
  return oldSid;
}
// 주기 동기화가 옛 세션 포인터(prevSid)를 버릴 때인가(순수). clearNewSid = /clear 로 생긴 새 세션 id(없으면 null: 앱을 다시 켤 때 적은 포인터).
// /clear 로 적은 포인터는 훅이 새 세션을 가리킬 때(새 대화에서 첫 글이 나갔다)에만 버린다. 훅 상태 파일은 /clear 직후에도 옛 세션을 가리킨다
function prevSidDrop(hookSid, prevSid, clearNewSid) {
  if (!prevSid || !hookSid) return false;
  if (clearNewSid == null) return true;
  return hookSid !== prevSid;
}
function shouldDropPrev({ data, typedN, hasPrev }) {
  if (!hasPrev || typeof data !== 'string' || !data.includes('\r')) return false;
  return typedN >= 2 || /[^\r\n]/.test(data.replace(/\x1b\[[0-9;?<>=! ]*[@-~]/g, ''));
}
// 앱을 다시 켤 때 작업 공간마다 이어 열지 정한다(순수). entries: 저장된 목록 [{cwd, unavailable?, claudeSid?, claudeSidAt?, prevSid?}]
// ctx: { enabled, otherInstance, projectsDir, nowMs, uid, aliveAtMs, fs }
//  -> [{ action: 'resume', sid } | { action: 'fresh', prev: uuid|null, note?: 'moved'|'old'|'other', reason }] (entries 와 같은 길이·순서)
// 새로 시작하면서도 prev 에 옛 세션을 남기는 경우(too-old·moved·unavailable·other-instance): 사용자가 "원래 세션 열기" 로 되돌릴 수 있게. 기록을 못 찾았을 때(no-transcript·no-folder·future)도 남긴다:
// 이번 판정이 틀렸거나 잠시 못 읽은 것이어도 id 를 지우면 다시는 원래 대화로 잇지 못한다(2026-12-23 회사 칸 완료 세션). 같은 sid 가 이미 쓰였거나(duplicate) 꺼짐(off)이면 포인터를 지운다.
// claudeSid 의 기록이 없으면(첫 프롬프트 전) prevSid 를 대신 판단한다. 둘 다 있는데 잇지 못하면 prevSid 를 남긴다(prevSid 는 새 대화에 첫 글이 나가면 버리므로, 남아 있으면 그쪽이 실제로 쓰던 대화다)
function decideRestore(entries, ctx) {
  const seen = new Set();
  return (Array.isArray(entries) ? entries : []).map((e) => {
    const cands = [];
    for (const c of [e && e.claudeSid, e && e.prevSid]) if (validSessionUuid(c) && !cands.includes(c)) cands.push(c);
    if (!cands.length) return { action: 'fresh', prev: null, reason: 'none' };
    if (!ctx || ctx.enabled !== true) return { action: 'fresh', prev: null, reason: 'off' };
    if (ctx.otherInstance === true) return { action: 'fresh', prev: cands[cands.length - 1], note: 'other', reason: 'other-instance' };
    if (e.unavailable) return { action: 'fresh', prev: cands[cands.length - 1], reason: 'unavailable' }; // 폴더가 잠시 없을 수 있다: 포인터는 남기고 지금은 새로 시작
    let last = { action: 'fresh', prev: null, reason: 'no-transcript' };
    const pd = typeof ctx.projectsDirFor === 'function' ? ctx.projectsDirFor(e) : ctx.projectsDir; // 회사 칸 작업 공간의 대화 기록은 그 회사 계정 폴더에 있다(spaces R8)
    for (const sid of cands) {
      if (seen.has(sid)) { last = { action: 'fresh', prev: null, reason: 'duplicate' }; continue; }
      if (sid === e.claudeSid && Number.isFinite(e.claudeSidAt) && e.claudeSidAt > ctx.nowMs + RESTORE_ALIVE_SLACK_MS) { last = { action: 'fresh', prev: sid, reason: 'future' }; continue; } // 시계가 되돌아갔다
      const d = decideTodoOpen({ sid, cwd: e.cwd }, { projectsDir: pd, nowMs: ctx.nowMs, uid: ctx.uid, force: e.origin === 'child', workspaces: [], fs: ctx.fs }); // 하위 세션은 2일이 지나도 원래 대화로 잇는다(pty 는 열 때·이어 지시가 올 때만 뜨므로 그때만 불러온다)
      if (d.action === 'resume') {
        if (Number.isFinite(ctx.aliveAtMs) && d.lastMs > ctx.aliveAtMs + RESTORE_ALIVE_SLACK_MS) return { action: 'fresh', prev: sid, note: 'moved', reason: 'moved' };
        seen.add(sid);
        return { action: 'resume', sid };
      }
      if (d.reason === 'too-old') return { action: 'fresh', prev: sid, note: 'old', reason: 'too-old' };
      last = { action: 'fresh', prev: sid, reason: d.reason }; // no-transcript·no-folder·bad-source: 다음 후보를 본다
    }
    return last;
  });
}

// @MX:ANCHOR [child-resume-pick] 하위 세션의 pty 를 띄우기 직전에 이어 열 대화를 고른다(순수)
// @MX:SPEC docs/specs/child-sessions.md
// pending = 정해 둔 대화, prev = 앱을 다시 켤 때 잇지 못해 남겨 둔 대화, decide(sid) = decideTodoOpen 의 결과(그 칸의 기록 폴더로 판정)
// pending 의 기록이 있으면(또는 prev 가 없으면) pending 그대로. 기록이 없는 것이 확실할 때만 prev 로 바꾼다. prev 는 기록이 있고 다른 탭이 맡지 않았고, 마지막으로 쓰인 때가 since(앱을 켠 때·이 세션이 끝난 때, ms) 이전일 때만 쓴다(그 뒤에 쓰였으면 다른 창이 쓰는 중일 수 있다)
// -> { sid: uuid|null, from: 'pending'|'prev'|null }
function childResumePick({ pending, prev, decide, since } = {}) {
  const look = (sid) => { try { return decide(sid) || {}; } catch { return {}; } };
  const pend = validSessionUuid(pending) ? pending : null; const old = validSessionUuid(prev) && prev !== pend ? prev : null;
  const keep = { sid: pend, from: pend ? 'pending' : null };
  if (!old || (pend && look(pend).reason !== 'no-transcript')) return keep;
  const d = look(old);
  return d.action === 'resume' && Number.isFinite(since) && d.lastMs <= since + ENDED_RESUME_SLACK_MS ? { sid: old, from: 'prev' } : keep;
}

// 채우기 거부 사유 -> 문구 키(문구는 i18n.js 의 'fill.<사유>')
const FILL_REASONS = ['stale', 'no-prompt', 'unsafe-start', 'not-ready', 'no-term', 'inactive', 'invalid', 'shell', 'draft', 'busy'];
function fillNoticeKey(reason) { return 'fill.' + (FILL_REASONS.includes(reason) ? reason : 'invalid'); }

// pty 에 써 넣을 문장 정리: 개행·\r·제어문자·보이지 않는 문자 제거
function cleanQuestText(s) {
  if (typeof s !== 'string') return '';
  return s.replace(BAD_CHARS_G, '').trim();
}

// 스킬 디렉터리 이름 필터(내용은 읽지 않는다)
// 숫자·!·/ 로 시작하면 선택 프롬프트/명령으로 오해될 수 있어 써 넣지 않는다
function isSafeQuestStart(s) { return typeof s === 'string' && s.length > 0 && !/^[0-9!\/]/.test(s); }

// 터미널 단축키: keydown 이벤트 -> pty 에 보낼 시퀀스(없으면 null). IME 조합 중에는 가로채지 않는다.
// Shift+Enter(다른 보조키 없음)인지. keydown 뿐 아니라 keypress·keyup 도 같은 판정으로 삼킨다
// Shift+Enter(다른 보조키 없음). 조합 여부는 보지 않는다: 조합 중이면 렌더러가 줄바꿈을 조합 확정 뒤로 미룬다.
// 한글 등 입력기 글자는 xterm 의 숨은 입력칸에 계속 쌓인다(지워도 남는다). 쌓인 채로 그 안의 커서가 중간에 놓이면
// xterm 이 다음 글자를 받을 때 입력칸 전체를 다시 보낸다(이미 보낸 글이 한 번 더 입력된다). 그래서 키를 누를 때마다 비운다.
// 조합 중이거나, xterm 이 입력칸 값을 읽으려고 걸어 둔 타이머가 아직 돌지 않았거나(settling), 미뤄 둔 줄바꿈이 있으면 비우지 않는다(글자가 사라진다).
function imeCanReset({ type, composing, isComposing, settling, pending } = {}) {
  return type === 'keydown' && composing !== true && isComposing !== true && settling !== true && pending !== true;
}
function isShiftEnter(e) {
  return !!e && e.key === 'Enter' && !!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
}
function isNewlineKey(e) {
  return !!e && e.key === 'Enter' && !!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
}

// Cmd+←/→(다른 보조키 없음): 줄 맨 앞(Ctrl+A) / 맨 끝(Ctrl+E). 조합 중, 그리고 alternate screen(vim 등; altScreen=true)에서는 건드리지 않는다.
// 단, 화면이 Claude Code 자신(claudeUi=true: 마루가 claude 를 띄운 작업 공간이고 에이전트 상태가 알려져 있음)이면 alternate screen 이어도 보낸다.
// Claude Code 의 fullscreen 렌더러(settings 의 "tui": "fullscreen")는 시작부터 alternate screen 을 쓰기 때문이다.
function isLineNavKey(e, altScreen, claudeUi) {
  return (!altScreen || !!claudeUi) && !!e && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !!e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
}

// Cmd+↑/↓(다른 보조키 없음): 입력란 전체의 맨 앞 / 맨 끝. 조합 중·alternate screen 규칙은 Cmd+←/→ 와 같다.
function isBufNavKey(e, altScreen, claudeUi) {
  return (!altScreen || !!claudeUi) && !!e && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !!e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
}
// 맨 앞: ↑ 를 rows 번 보낸 뒤 Ctrl+A. 맨 끝: ↓ 를 rows 번 보낸 뒤 Ctrl+E. appCursor: 터미널이 application cursor keys 모드인지
function bufNavSeq(up, rows, appCursor) {
  const n = Number.isInteger(rows) && rows > 0 ? Math.min(rows, 200) : 0;
  return ((appCursor ? '\x1bO' : '\x1b[') + (up ? 'A' : 'B')).repeat(n) + (up ? '\x01' : '\x05');
}
// Cmd+Shift+↑/↓(다른 보조키 없음): 왼쪽 패널에서 위·아래 대상(작업 공간, 이어서 프로젝트)으로 이동
function isStepKey(e) {
  return !!e && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !!e.metaKey && !!e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
}
// Cmd+Shift+←/→(다른 보조키 없음): 지금 보고 있는 대상이 속한 묶음을 접기(←) / 펼치기(→)
function isFoldKey(e) {
  return !!e && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !!e.metaKey && !!e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
}
// 접거나 펼칠 대상을 정한다. open=false 접기, true 펼치기. 이미 그 상태면 null(아무것도 하지 않는다).
// project(보고 있는 프로젝트 키)가 있으면 그 프로젝트의 카테고리, 없으면 활성 작업 공간의 묶음(자신이 부모면 자신, 하위 세션이면 그 부모).
// -> { kind: 'category', tag, closed } | { kind: 'workspace', id, closed } | null
function foldTarget({ ws, wsCollapsed, activeId, project, groups, catCollapsed } = {}, open) {
  const closed = !open;
  if (typeof project === 'string' && project) {
    const g = (Array.isArray(groups) ? groups : []).find((x) => x && typeof x.tag === 'string' && Array.isArray(x.items) && x.items.some((it) => it && it.key === project));
    if (!g) return null;
    const now = Array.isArray(catCollapsed) && catCollapsed.includes(g.tag);
    return now === closed ? null : { kind: 'category', tag: g.tag, closed };
  }
  const ordered = hierarchyOrder(ws);
  const i = ordered.findIndex((x) => x.id === activeId);
  if (i < 0) return null;
  let pid = null;
  if (ordered[i].depth === 1) pid = ordered[i].parentId;
  else if (ordered[i + 1] && ordered[i + 1].depth === 1) pid = ordered[i].id; // 하위 세션이 있는 부모
  if (typeof pid !== 'string') return null;
  const now = Array.isArray(wsCollapsed) && wsCollapsed.includes(pid);
  return now === closed ? null : { kind: 'workspace', id: pid, closed };
}
// targets: numberTargets() 결과(개수 제한 없이), cur: 지금 보고 있는 { kind, id }, d: -1(위) | 1(아래). 맨 처음·맨 끝에서는 null(돌아가지 않는다)
function stepTarget(targets, cur, d) {
  if (!Array.isArray(targets) || !cur || (d !== 1 && d !== -1)) return null;
  const i = targets.findIndex((t) => t && t.kind === cur.kind && t.id === cur.id);
  if (i < 0) return null;
  return targets[i + d] || null;
}

// 입력 중 화살표 바꾸기: 직접 친 "->" 는 →, "<-" 는 ←, "<->" 는 ↔ 로 바꾼다(앞 글자를 지우는 DEL 뒤에 기호를 보낸다).
// 바꾼 직후의 Backspace 는 기호를 지우고 원래 글자로 되돌린다(코드를 쓸 때의 탈출구). "-->" 처럼 - 가 이어진 뒤의 > 는 바꾸지 않는다.
// st: { prev: 직전에 친 글자들(최대 2), conv: 방금 바꾼 것 { orig, sym } | null }. d: 터미널이 보내려는 입력(한 글자가 아니면 그대로 두고 상태를 지운다)
// -> { out: pty 로 보낼 문자열, st: 다음 상태 }
const ARROW_DEL = '\x7f';
function arrowInput(st, d) {
  const prev = st && typeof st.prev === 'string' ? st.prev : '';
  const conv = st && st.conv && typeof st.conv.orig === 'string' ? st.conv : null;
  const none = { prev: '', conv: null };
  if (typeof d !== 'string' || d.length !== 1) return { out: d, st: none };
  if (d === ARROW_DEL) return conv ? { out: ARROW_DEL + conv.orig, st: none } : { out: d, st: none };
  if (d < ' ' ) return { out: d, st: none };
  if (d === '>' && conv && conv.sym === '←') return { out: ARROW_DEL + '↔', st: { prev: '', conv: { orig: '<->', sym: '↔' } } };
  if (d === '>' && prev.endsWith('-') && prev !== '--') return { out: ARROW_DEL + '→', st: { prev: '', conv: { orig: '->', sym: '→' } } };
  if (d === '-' && prev.endsWith('<')) return { out: ARROW_DEL + '←', st: { prev: '', conv: { orig: '<-', sym: '←' } } };
  return { out: d, st: { prev: (prev + d).slice(-2), conv: null } };
}

// 작업 공간이 Claude Code 화면인지: 마루가 claude 를 띄웠고(launched) 훅 상태가 busy/idle/waiting 으로 알려졌거나, 아직 상태가 없어도 claude 가 설치돼 있어 exec 됐을 때
function isClaudeUi({ launched, state, claudeFound } = {}) {
  return !!launched && (state === 'busy' || state === 'idle' || state === 'waiting' || (state === 'none' && !!claudeFound));
}

function keyToSeq(e, altScreen, claudeUi) {
  if (!e || e.type !== 'keydown') return null;
  if (e.isComposing || e.keyCode === 229) return null;
  if (isLineNavKey(e, altScreen, claudeUi)) return e.key === 'ArrowLeft' ? '\x01' : '\x05';
  // Shift+Enter: 줄바꿈(ESC+CR. Claude Code 가 Option+Enter 로 받는 입력과 같다). 전송하지 않는다
  if (e.key === 'Enter') return isNewlineKey(e) ? '\x1b\r' : null;
  if (e.key !== 'Backspace') return null;
  if (e.ctrlKey || e.shiftKey) return null;
  if (e.metaKey && !e.altKey) return '\x15'; // Cmd+Backspace: 줄 앞부분 삭제(Ctrl+U)
  if (e.altKey && !e.metaKey) return '\x17'; // Option+Backspace: 앞 단어 삭제(Ctrl+W)
  return null;
}

// ---- 파일 끌어다 놓기: 절대 경로 검증·인용·bracketed paste 조립 ----
const DROP_MAX = 10;
const DROP_PATH_MAX = 1024;
function validDropPath(p) {
  return typeof p === 'string' && p.length > 0 && p.startsWith('/') && [...p].length <= DROP_PATH_MAX && !hasBadChars(p.replace(/[\uFE0F\u200D]/g, '')); // 이모지 파일 이름을 위해 변형 선택자·ZWJ 만 허용
}
// macOS 터미널의 드롭처럼 백슬래시 탈출: ASCII 영숫자와 / . _ - + , : @ % = 및 비ASCII(한글 등)는 그대로,
// 그 밖의 ASCII(공백 ' " \ $ ( ) 백틱 등)는 앞에 \ 를 붙인다. 셸이 한 단어로 읽고, claude 가 이미지 경로로 인식한다
function shellQuote(p) { return String(p).replace(/[\x00-\x7F]/g, (c) => (/[A-Za-z0-9\/._+,:@%=-]/.test(c) ? c : '\\' + c)); }
// 경로 배열 -> 붙여넣을 문자열(각 경로 인용 + 공백 + 끝 공백 하나, Enter 없음). 하나라도 틀리거나 0·11개 이상이면 null
function buildDropPaste(paths) {
  const text = buildDropText(paths);
  return text === null ? null : '\x1b[200~' + text + ' \x1b[201~';
}
// 경로 배열 -> 글만(인용한 경로를 공백 하나로 잇는다. 붙여넣기 감싸개·끝 공백·제어 문자 없음). 하나라도 틀리거나 0·11개 이상이면 null
function buildDropText(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > DROP_MAX || !paths.every(validDropPath)) return null;
  return paths.map(shellQuote).join(' ');
}
// 읽기 입력창에 넣을 경로 글(순수). 경로마다 큰따옴표로 감싼다. 경로에 큰따옴표가 있으면 백틱으로 감싼다. 둘 다 있으면 null(전체 실패). 백슬래시 탈출은 하지 않는다.
// 여러 경로는 공백 하나로 잇는다. 하나라도 틀리거나 0·11개 이상이면 null. 결과는 항상 " 나 백틱으로 시작하므로 / ! # 로 시작하지 않는다(슬래시 명령·셸·메모 판정을 피한다)
// @MX:ANCHOR [read-drop-message] 끌어온 경로를 입력창 글로 만든다
// @MX:SPEC docs/specs/reading-view.md
function buildDropMessage(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > DROP_MAX || !paths.every(validDropPath)) return null;
  const out = [];
  for (const p of paths) {
    if (!p.includes('"')) out.push('"' + p + '"');
    else if (!p.includes('`')) out.push('`' + p + '`');
    else return null;
  }
  return out.join(' ');
}
// 읽기 화면에 파일을 받을 수 없는 이유(순수): '' 받을 수 있음 | 'wait'(보내는 중·채우기·버리기 요청 중·붙여넣기 처리 중: 잠시 뒤 다시) | 'ui'(꺼짐·모달·상세 화면·세션 끝남·작업 공간 없음).
// s: { on, hidden, modal, detail, sending, fillBusy, pasting, ended, hasWs }. 입력창이 잠겨 있어도(작업 중·대기) 받는다
function readDropWhy(s) {
  if (!s || s.on !== true || s.hidden === true || s.modal === true || s.detail === true || s.ended === true || s.hasWs !== true) return 'ui';
  if (s.sending === true || s.fillBusy === true || s.pasting === true) return 'wait';
  return '';
}
function readDropCan(s) { return readDropWhy(s) === ''; }
// 읽기 화면 경로 받기의 빈도 제한(순수): 작업 공간마다 windowMs 안에 max 번을 넘으면 거부. stamps: 지난 호출 시각 배열. 거부한 호출은 기록하지 않는다. { ok, stamps }
const READ_DROP_RATE_MAX = 20; const READ_DROP_RATE_MS = 10 * 1000;
function readDropRate(stamps, nowMs) {
  const recent = (Array.isArray(stamps) ? stamps : []).filter((t) => Number.isFinite(t) && nowMs - t >= 0 && nowMs - t < READ_DROP_RATE_MS);
  if (recent.length >= READ_DROP_RATE_MAX) return { ok: false, stamps: recent };
  return { ok: true, stamps: [...recent, nowMs] };
}
// main 의 read:drop-paths 가 파일 시스템을 보기 전에 하는 판정(순수). c: { hasWs, isArray, count, active(활성 작업 공간), nativeBusy, readOn, hasTerm, stamps, nowMs, paths }.
// 판정 순서가 곧 거부 이유의 우선순위다. { ok:true, stamps } | { ok:false, reason }. 통과하면 text 는 buildDropMessage 의 결과(null 이면 invalid)
function readDropGate(c) {
  if (!c || c.hasWs !== true || c.isArray !== true || !(c.count >= 1)) return { ok: false, reason: 'invalid' };
  if (c.count > DROP_MAX) return { ok: false, reason: 'too-many' };
  if (c.active !== true) return { ok: false, reason: 'inactive' };
  if (c.nativeBusy === true) return { ok: false, reason: 'busy-ui' };
  if (c.readOn !== true || c.hasTerm !== true) return { ok: false, reason: 'invalid' };
  const r = readDropRate(c.stamps, c.nowMs);
  if (!r.ok) return { ok: false, reason: 'rate', stamps: r.stamps };
  const text = buildDropMessage(c.paths);
  if (text === null) return { ok: false, reason: 'invalid', stamps: r.stamps };
  return { ok: true, stamps: r.stamps, text };
}
// 끌어다 놓은 파일 목록을 나눈다(순수). files: [{ type, size }] 순서대로. room: 남은 첨부 자리, max: 이미지 바이트 한도.
// 이미지(type 이 image/ 로 시작하고 size > 0)는 한도 안이면 images 에 넣되 자리가 없으면 over. 한도를 넘으면 big. 그 밖의 파일은 others. 모두 files 의 위치 번호
function readDropPlan(files, room, max) {
  const out = { images: [], others: [], big: false, over: false };
  const list = Array.isArray(files) ? files : [];
  const free = Number.isInteger(room) && room > 0 ? room : 0;
  list.forEach((f, i) => {
    const type = f && typeof f.type === 'string' ? f.type : ''; const size = f && Number.isFinite(f.size) ? f.size : 0;
    if (/^image\/[A-Za-z0-9.+-]+$/.test(type) && size > 0) {
      if (size > max) out.big = true;
      else if (out.images.length < free) out.images.push(i);
      else out.over = true;
    } else out.others.push(i);
  });
  return out;
}
// 읽기 화면에서 `/` 를 누르면 입력창으로 커서를 옮길지 판정한다(순수). 글자는 넣지 않는다(커서만 옮긴다).
// 옮기는 때: 조합 키 없이 `/` 한 번, 읽기 입력창이 보이고 쓸 수 있음, 창(모달)이 없음, 지금 커서가 다른 입력칸·터미널·편집 영역에 있지 않음.
function readSlashFocus(c) {
  if (!c || c.key !== '/' || c.ctrl || c.meta || c.alt || c.composing || c.repeat) return false;
  if (!c.inputShown || c.inputDisabled || c.modal) return false;
  const tag = typeof c.tag === 'string' ? c.tag.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || c.editable) return false;
  return true;
}
// 입력창(value)의 선택 끝(end)에 글(text)을 끼운다(순수). 선택한 글(start~end)은 바꾸지 않는다. 선택이 없으면 커서 자리.
// 끝 앞 글자가 공백·줄바꿈이 아니면 공백 하나를 먼저 넣고, 뒤에도 공백 하나를 붙인다. at 은 넣을 자리(선택의 끝), put 은 넣을 글(앞뒤 공백 포함), caret 은 넣은 글 뒤.
// 합친 글이 READ_SEND_MAX 를 넘으면(cards: 붙여넣은 글 카드의 글 목록이 있으면 카드까지 합쳐) { ok:false, reason:'toolong' }. 글이 비었거나 제어 문자가 있으면 { ok:false, reason:'invalid' }
function readDropInsert(value, start, end, text, cards) {
  const v = typeof value === 'string' ? value : '';
  if (typeof text !== 'string' || text === '' || hasBadChars(text.replace(/[️‍]/g, ''))) return { ok: false, reason: 'invalid' };
  const s = Number.isInteger(start) ? Math.min(Math.max(start, 0), v.length) : v.length; const e = Number.isInteger(end) ? Math.min(Math.max(end, s), v.length) : s;
  const lead = e > 0 && !/\s/.test(v[e - 1]) ? ' ' : '';
  const put = lead + text + ' ';
  const next = v.slice(0, e) + put + v.slice(e);
  if (next.length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  if (Array.isArray(cards) && cards.length > 0 && readPasteJoin(cards, next).length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true, value: next, at: e, put, caret: e + put.length };
}
// 드롭 거부 사유 -> 문구 키('drop.<사유>')
const DROP_REASONS = ['invalid', 'inactive', 'busy-ui', 'not-ready', 'no-term', 'too-many', 'missing', 'shell', 'wait'];
function dropNoticeKey(reason) { return 'drop.' + (reason === 'rate' ? 'wait' : DROP_REASONS.includes(reason) ? reason : 'invalid'); }

const api = {
  MEMORIES_PER_LEVEL, QUEST_MAX_CHARS, SUGGESTIONS_MAX_BYTES, LOG_TAIL_BYTES, BRIEFING_MAX, NAME_MAX, BAD_CHARS_G, hasBadChars, levelInfo, parseSuggestions,
  TODO_MAX, TODO_TAG_RE, PROJ_SLUG_RE, splitProjectField, parseTodos, todosFromSuggestions, resolveTodos, todoStarred, todoKey, matchTodo, TODO_DONE_MAX,
  TODO_DONE_KEEP_SEC, TODO_DONE_HIDE_SEC, TODO_DONE_MAX_BYTES, titleKey, todoTitleRecordable, validTodoDoneEntry, makeTodoDone, todoMarkable, formatTodoDone,
  fitTodoDone, parseTodoDone, pruneTodoDone, addTodoDone, removeTodoDone, todoMarkKey, filterTodos, readTodoDoneFile, saveTodoDone, TODO_SRC_MAX_BYTES,
  TODO_SRC_MAX_LINES, TODO_SRC_TTL_SEC, TODO_SRC_CWD_MAX, TODO_RESUME_STALE_SEC, RESUME_RECENT_MS, RETRY_TTL_MS, validSessionUuid, validSrcCwd, parseTodoSrc,
  readTodoSrcFile, findTodoSrc, todoSrcHint, transcriptFileFor, transcriptFind, transcriptSessionId, decideTodoOpen, openNoticeKey, readEnded, claudeSeenStep,
  RESTART_TICKET_MS, restartTicketOk, ENDED_RESUME_SLACK_MS, endedResumeRecent, endedResumeVerdict, isShellProcessName, isUserInput, bpStep, claudeUpAfter,
  READY_QUIET_MS, fillStep, retryCheck, sessionUuidOf, workspacesToSave, tellLogClean, TELL_LOG_RS, openLogClean, OPEN_LOG_RS, OPEN_LOG_MAX, validStableId, validWsId, RESTORE_ALIVE_SLACK_MS, OTHER_INSTANCE_MS, RESUME_FAIL_MS,
  pickAliveAt, startupMode, resumeFailureDecision, noteVisible, clearPrevSid, prevSidDrop, shouldDropPrev, decideRestore, childResumePick, fillNoticeKey, cleanQuestText,
  isSafeQuestStart, imeCanReset, isShiftEnter, isNewlineKey, isLineNavKey, isBufNavKey, isPromptBorder, promptEdgeRows, bufNavSeq, isStepKey, isFoldKey,
  foldTarget, stepTarget, arrowInput, isClaudeUi, keyToSeq, DROP_MAX, DROP_PATH_MAX, validDropPath, shellQuote, buildDropPaste, buildDropText,
  buildDropMessage, readDropWhy, readDropCan, READ_DROP_RATE_MAX, READ_DROP_RATE_MS, readDropRate, readDropGate, readDropPlan, readSlashFocus, readDropInsert,
  dropNoticeKey,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
