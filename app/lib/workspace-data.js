'use strict';
// @MX:NOTE Safe file I/O, profile, workspaces, logo, projects. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  writeTextAtomic, SQUAD_SLUG_RE, isProjectKey, DOG_SUB, DOG_HASH, validBreed,
} = isNode ? require('./base') : globalThis.MaruLibParts;
const {
  cleanQuestText, hasBadChars, validSessionUuid, validWsId, TODO_TAG_RE, PROJ_SLUG_RE, BAD_CHARS_G, tellLogClean,
} = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const {
  isSessionId,
} = isNode ? require('./read-display') : globalThis.MaruLibParts;

// ---- 안전한 파일 읽기/쓰기 (Node 전용: 렌더러에서는 호출하지 않는다) ----
// 일반 파일만(심볼릭 링크·FIFO 거부), 읽은 바이트(bytesRead)만 사용
function readRegular(file, maxBytes, fromEnd) {
  const fs = require('fs');
  let fd = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return null;
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, fromEnd ? st.size - len : 0);
    return { text: buf.toString('utf8', 0, n), truncated: st.size > maxBytes, mtimeMs: st.mtimeMs };
  } catch { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}

// 상태 파일 읽기: { status: 'missing'|'corrupt'|'error'|'ok', data }. parse(readRegular 결과) 가 null 이면 corrupt.
// corrupt = 링크·폴더·상한 초과·나쁜 내용 -> 호출 쪽이 .bak 으로 치운다. error = 잠깐의 읽기 오류(EMFILE·EACCES 등) -> 호출 쪽은 파일을 치우지도 덮어쓰지도 않는다
function readStateFile(file, maxBytes, parse) {
  const fs = require('fs');
  const gone = (err) => !!err && (err.code === 'ENOENT' || err.code === 'ENOTDIR');
  let fd = null;
  try {
    if (!fs.lstatSync(file).isFile()) return { status: 'corrupt', data: null };
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > maxBytes) return { status: 'corrupt', data: null };
    const buf = Buffer.alloc(st.size);
    const n = fs.readSync(fd, buf, 0, st.size, 0);
    const data = parse({ text: buf.toString('utf8', 0, n), truncated: false, mtimeMs: st.mtimeMs });
    return data ? { status: 'ok', data } : { status: 'corrupt', data: null };
  } catch (err) {
    return { status: gone(err) ? 'missing' : err && err.code === 'ELOOP' ? 'corrupt' : 'error', data: null }; // O_NOFOLLOW 로 링크가 막히면 ELOOP
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}

// ---- 프로필 (<저장소>/data/profile.json) ----
const NAME_MIN_CHARS = 1;
const NAME_MAX_CHARS = 24;
const PROFILE_MAX_BYTES = 4096;
const PROFILE_LANGS = ['ko', 'en'];

// 이름 정리: 퀘스트와 같은 문자 필터(제어문자·개행·보이지 않는 문자 제거) 뒤 1~24 코드포인트. 아니면 ''.
function cleanName(s) {
  const c = cleanQuestText(s);
  const n = [...c].length;
  return n >= NAME_MIN_CHARS && n <= NAME_MAX_CHARS ? c : '';
}

// 환영 단계: 첫 실행(onboard)의 이름 저장 직후에만 있다. rename 이거나 이름이 비면 null.
// t(key, params) 는 렌더러의 T. 이름은 cleanName 을 거친 글자 그대로 넣는다(문구 안의 {·< 도 글자로 남는다).
// mode 'meet': 첫 만남 창에서 「마루에게 보내기」를 누른 직후(1.6.3). 본문이 「마루가 방금 들은 내용을 기억에 적고 있어요」로 다르다.
// mode 'meet-past': 같은 때인데 지난 대화 읽기에 동의했다. 본문이 「마루가 지난 대화를 훑어보고 먼저 말을 걸 거예요」로 다르다.
function welcomeView(mode, name, t) {
  if ((mode !== 'onboard' && mode !== 'meet' && mode !== 'meet-past') || typeof t !== 'function') return null;
  const n = cleanName(name);
  if (!n) return null;
  return { name: n, title: t('ob.welcome.title', { name: n }), body: t(mode === 'meet' ? 'meet.welcome.body' : mode === 'meet-past' ? 'meet.welcome.past' : 'ob.welcome.body', { name: n }), ok: t('ob.welcome.ok') };
}

// 환영 단계의 효과(색종이·팡파레·달리는 강아지). 판단은 모두 여기 순수 함수에 둔다. 난수 rand 는 0 이상 1 미만을 돌려주는 함수를 인자로 받는다.
const CONFETTI_N = 120, CONFETTI_MS = 2800, CONFETTI_FADE_MS = 600, CONFETTI_G = 900;
const WELCOME_RUN_MS = 1600, WELCOME_RUN_FRAME_MS = 90;
// origins: [{x, y, dir}] (dir 1 이면 오른쪽 위, -1 이면 왼쪽 위로 터뜨림). 동작 줄이기(isReduced)면 조각 0개.
// 조각 shape: 0 작은 네모, 1 긴 네모, 2 원. c 는 색 번호(0 이상 nColors 미만)
function confettiInit(origins, rand, isReduced, n, nColors) {
  const st = { t: 0, dur: CONFETTI_MS, parts: [] };
  if (isReduced || !Array.isArray(origins) || !origins.length || typeof rand !== 'function') return st;
  const cnt = Number.isInteger(n) && n >= 0 ? n : CONFETTI_N;
  const nc = Number.isInteger(nColors) && nColors > 0 ? nColors : 1;
  for (let i = 0; i < cnt; i++) {
    const o = origins[i % origins.length];
    const ang = (35 + rand() * 45) * Math.PI / 180;
    const sp = 500 + rand() * 500;
    const shape = Math.floor(rand() * 3) % 3;
    const sz = 6 + rand() * 6;
    st.parts.push({
      x: o.x, y: o.y, vx: (o.dir < 0 ? -1 : 1) * Math.cos(ang) * sp, vy: -Math.sin(ang) * sp,
      rot: rand() * Math.PI * 2, vr: (rand() - 0.5) * 12,
      ph: rand() * Math.PI * 2, wf: 4 + rand() * 4, sw: 20 + rand() * 40,
      shape, w: shape === 1 ? sz * 0.45 : sz, h: shape === 1 ? sz * 1.8 : sz,
      c: Math.floor(rand() * nc) % nc
    });
  }
  return st;
}
// 한 프레임(dtMs 는 0~100ms 로 자른다). 새 객체를 돌려준다
function confettiStep(st, dtMs) {
  const dt = Math.min(Math.max(Number.isFinite(dtMs) ? dtMs : 0, 0), 100) / 1000;
  const drag = Math.exp(-1.2 * dt);
  const parts = st.parts.map((p) => {
    const vx = p.vx * drag, vy = (p.vy + CONFETTI_G * dt) * drag;
    const ph = p.ph + p.wf * dt;
    return { ...p, vx, vy, ph, rot: p.rot + p.vr * dt, x: p.x + (vx + p.sw * Math.sin(ph)) * dt, y: p.y + vy * dt };
  });
  return { t: st.t + dt * 1000, dur: st.dur, parts };
}
function confettiDone(st) { return !st || st.t >= st.dur; }
// 끝나기 직전 CONFETTI_FADE_MS 동안 투명해진다
function confettiAlpha(st) { return st ? Math.max(0, Math.min(1, (st.dur - st.t) / CONFETTI_FADE_MS)) : 0; }
// 팡파레 음표 시간표: 도-미-솔-높은 도(삼각파). 시작·길이는 초, 전체 약 0.9초, 음량 g
function fanfareNotes() {
  return [
    { f: 523.25, at: 0, dur: 0.18, g: 0.05 },
    { f: 659.25, at: 0.14, dur: 0.18, g: 0.05 },
    { f: 783.99, at: 0.28, dur: 0.18, g: 0.05 },
    { f: 1046.5, at: 0.42, dur: 0.48, g: 0.05 }
  ];
}
// 달리는 강아지: 달리기 WELCOME_RUN_MS 동안 run 8장을 돌며 가운데(x=1)로 다가가고, 그 뒤 앉아 헥헥. x 는 0~1(달리기 구간의 진행). 동작 줄이기면 sit0 한 장
function welcomeDog(tMs, isReduced) {
  if (isReduced) return { pose: 'sit0', x: 1 };
  const t = Number.isFinite(tMs) && tMs > 0 ? tMs : 0;
  if (t < WELCOME_RUN_MS) {
    const u = t / WELCOME_RUN_MS;
    return { pose: 'run' + (Math.floor(t / WELCOME_RUN_FRAME_MS) % DOG_RUN_N), x: 1 - (1 - u) * (1 - u) };
  }
  return { pose: 'sit' + (Math.floor((t - WELCOME_RUN_MS) / DOG_PANT_MS) % DOG_SIT_N), x: 1 };
}

// @MX:ANCHOR [ui-default-lang] 로캘로 기본 언어를 정한다
// @MX:SPEC docs/specs/ui-theme.md
function defaultLang(locale) { return typeof locale === 'string' && /^ko\b/i.test(locale) ? 'ko' : 'en'; }

// 엄격 검증: 정리된 이름(이미 깨끗해야 함)·ko|en·boolean·ISO 날짜. 통과하면 알려진 필드만 담은 새 객체, 아니면 null.
function validateProfile(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (typeof o.name !== 'string' || !o.name || cleanName(o.name) !== o.name) return null;
  if (!PROFILE_LANGS.includes(o.lang)) return null;
  if (typeof o.calendar !== 'boolean') return null;
  if (typeof o.createdAt !== 'string' || o.createdAt.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(o.createdAt) || !Number.isFinite(Date.parse(o.createdAt))) return null;
  const out = { name: o.name, lang: o.lang, calendar: o.calendar, createdAt: o.createdAt };
  if (typeof o.resumeSessions === 'boolean') out.resumeSessions = o.resumeSessions; // 선택 항목(없으면 켜짐). 예전 앱은 모르는 필드를 무시한다
  if (typeof o.wsPreview === 'boolean') out.wsPreview = o.wsPreview; // 선택 항목(없으면 켜짐): 작업 공간 목록의 마지막 말
  if (typeof o.autoCompact === 'boolean') out.autoCompact = o.autoCompact; // 선택 항목(없으면 켜짐): 대화가 길어지면 자동으로 /compact 를 보낸다(L.autoCompactOn)
  return out;
}
const resumeSessionsOn = (profile) => !(profile && profile.resumeSessions === false);
const wsPreviewOn = (profile) => !(profile && profile.wsPreview === false); // 작업 공간 목록에 마지막 말을 보일지(없으면 켜짐)

// readRegular 결과({text, truncated}|null) -> 프로필|null (나쁜 파일은 없는 것으로 취급)
function parseProfile(res) {
  if (!res || res.truncated || typeof res.text !== 'string') return null;
  try { return validateProfile(JSON.parse(res.text)); } catch { return null; }
}
function loadProfile(file) { return parseProfile(readRegular(file, PROFILE_MAX_BYTES, false)); }

// 원자적 저장(임시 파일 0600 + rename). data 폴더가 심볼릭 링크면 거부. 성공 여부를 돌려준다.
function writeJsonAtomic(file, value, tmpPrefix) { return writeTextAtomic(file, JSON.stringify(value, null, 2) + '\n', tmpPrefix); }
function saveProfile(file, profile) {
  const v = validateProfile(profile);
  return v ? writeJsonAtomic(file, v, 'profile') : false;
}

// ---- 작업 공간(탭) ----
const WS_MAX = Infinity; // 작업 공간 개수 상한 없음(검사 자리는 남겨 두고, 값을 모르면(NaN 등) 막는다)
const WS_TITLE_MAX = 40;
const WS_PATH_MAX = 1024;
const WS_FILE_MAX_BYTES = 32 * 1024;

// 폴더 이름 -> 제목(보이지 않는 문자 제거, 40자 상한). 비면 'workspace'.
function workspaceTitle(cwd, fallback) {
  const base = typeof cwd === 'string' ? cwd.replace(/\/+$/, '').split('/').pop() : '';
  const c = [...cleanQuestText(base || (cwd === '/' ? '/' : ''))].slice(0, WS_TITLE_MAX).join('').trim();
  return c || (typeof fallback === 'string' && fallback ? fallback : 'workspace');
}
// 관리형 홈(roots: ROOT 와 그 realpath)의 작업 공간 기본 제목은 폴더 이름(".maru")이 아니라 제품 이름. 비었거나 자동으로 붙은 ".maru" 일 때만 바꾸고 사용자가 정한 제목은 그대로 둔다
function managedWsTitle(title, cwd, roots, product) {
  const isRoot = typeof cwd === 'string' && Array.isArray(roots) && roots.some((r) => typeof r === 'string' && r && r.replace(/\/+$/, '') === cwd.replace(/\/+$/, ''));
  return isRoot && typeof product === 'string' && product && (!title || title === '.maru') ? product : title;
}
// 새 작업 공간 창의 기본 폴더(마루 폴더): root 가 없거나 realpath·dirOk 검사에 실패하면 null(빈 칸). 아니면 { real, display, name }
// 관리형 홈이면 이름은 ".maru" 대신 제품 이름. o = { realpath, dirOk, home, managed, product, untitled }
function newWsDefault(root, o) {
  if (typeof root !== 'string' || !root || !o || typeof o.realpath !== 'function' || typeof o.dirOk !== 'function') return null;
  let real = null; try { real = o.realpath(root); } catch { real = null; }
  if (typeof real !== 'string' || !real || !o.dirOk(real)) return null;
  const name = managedWsTitle(workspaceTitle(real, o.untitled), real, o.managed ? [root, real] : [], o.product);
  return { real, display: shortenPath(real, o.home, 48), name };
}
// 사용자가 직접 정한 제목: 무해화 -> 40자(코드포인트) 상한 -> 앞뒤 공백 제거. 비면 ''(거부). 문자열이 아니면 ''
function cleanWsTitle(s) {
  if (typeof s !== 'string') return '';
  return [...cleanQuestText(s.length > 4000 ? s.slice(0, 4000) : s)].slice(0, WS_TITLE_MAX).join('').trim();
}
// 이미 쓰는 제목(taken)과 겹치면 " 2", " 3" … 을 붙인다
function uniqueTitle(base, taken) {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const cand = [...base].slice(0, WS_TITLE_MAX - String(n).length - 1).join('') + ' ' + n;
    if (!used.has(cand)) return cand;
  }
}
// 저장된 parentId 검증: 같은 파일 안 항목을 가리키고, 자기 자신이 아니며, 부모 자신이 부모를 주장하지 않을 때만(깊이 1; 끊어진 참조·순환·손자는 최상위로). id 는 관계에 쓰이는 항목에만 남긴다
function linkWorkspaceParents(list, rawIds, rawParents) {
  const byId = new Map();
  rawIds.forEach((id, i) => { if (id && !byId.has(id)) byId.set(id, i); });
  const links = [];
  rawParents.forEach((pid, i) => {
    const j = pid ? byId.get(pid) : undefined;
    if (j !== undefined && j !== i && !rawParents[j] && rawIds[i] && byId.get(rawIds[i]) === i) links.push([i, j]);
  });
  rawIds.forEach((id, i) => { if (id && byId.get(id) === i) list[i].id = id; }); // 모든 작업 공간의 고정 id(겹치면 먼저 나온 것만). 없는 옛 항목은 불러올 때 main 이 새로 정한다
  for (const [i, j] of links) {
    list[i].parentId = rawIds[j]; list[i].origin = 'child';
    if (list[j].space) list[i].space = list[j].space; else delete list[i].space; // 하위 세션은 부모의 칸을 물려받는다
  }
}

// 저장된 목록 -> { list: [{cwd, title}], active }. 잘못된 항목·없는 폴더는 버리고 6개까지만 쓴다. exists(cwd): boolean
// keepLive: 저장할 때만(workspacesJson) 하위 세션의 실행 중 표시(tellLog·startStuck·startWait)를 남긴다. 보낸 쪽(child.py tell·ws list)이 읽는다. 시작 때 읽기는 이 값을 쓰지 않는다
function normalizeWorkspaces(raw, { exists, max = WS_MAX, fallbackTitle, keepLive = false } = {}) {
  const out = { list: [], active: 0 };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.workspaces)) return out;
  const origIdx = []; const rawIds = []; const rawParents = [];
  raw.workspaces.forEach((e, i) => {
    if (out.list.length >= max || !e || typeof e !== 'object' || Array.isArray(e)) return;
    let cwd = e.cwd;
    if (typeof cwd !== 'string' || cwd.length > WS_PATH_MAX || !cwd.startsWith('/') || hasBadChars(cwd)) return;
    cwd = cwd.length > 1 ? cwd.replace(/\/+$/, '') : cwd;
    if (cwd.split('/').some((s) => s === '..' || s === '.')) return;
    let ok = false;
    try { ok = typeof exists === 'function' && exists(cwd) === true; } catch { ok = false; }
    const t = typeof e.title === 'string' ? [...cleanQuestText(e.title)].slice(0, WS_TITLE_MAX).join('').trim() : '';
    const entry = { cwd, title: uniqueTitle(t || workspaceTitle(cwd, fallbackTitle), out.list.map((x) => x.title)) };
    if (!ok) entry.unavailable = true; // 폴더가 잠시 없을 수 있다(연결 해제된 디스크): 버리지 않고 '사용 불가'로 남긴다
    if (validSessionUuid(e.claudeSid)) { // 마지막으로 알려진 Claude 세션(선택). 틀린 값은 버리고 작업 공간은 남긴다
      entry.claudeSid = e.claudeSid;
      if (Number.isInteger(e.claudeSidAt) && e.claudeSidAt >= 1e11 && e.claudeSidAt <= 99999999999999) entry.claudeSidAt = e.claudeSidAt;
    }
    if (validSessionUuid(e.prevSid) && e.prevSid !== entry.claudeSid) entry.prevSid = e.prevSid; // 새로 시작하면서 남겨 둔 옛 세션("원래 세션 열기" 용, 하나뿐)
    if (e.origin === 'child') entry.origin = 'child'; // 하위 세션이었던 적이 있다(부모가 닫혀도 마루 세션이 될 수 없다)
    if (validSpace(e.space) && e.space !== 'me') entry.space = e.space; // 칸(기본 me 는 적지 않는다). 모르는 값은 버린다
    if (isProjectKey(e.project)) entry.project = e.project; // 하위 세션의 프로젝트 이름표(부모가 닫혀도 남는다)
    if (e.origin === 'child' && typeof e.squad === 'string' && SQUAD_SLUG_RE.test(e.squad)) entry.squad = e.squad; // 하위 세션이 맡은 팀(다시 열 때 같은 팀으로; 없어진 팀이면 래퍼가 무시하고 팀 없이 연다)
    if (e.origin === 'child' && e.by === 'user') entry.by = 'user'; // 사용자가 직접 연 하위 세션(마루가 요청한 것과 구분). 그 밖의 값은 버린다
    if (validBreed(e.breed)) entry.breed = e.breed; // 사용자가 고른 강아지(없으면 id 로 계산). 모르는 값은 버린다
    if (e.origin === 'child' && e.done === true) { // 완료한 하위 세션(띠 아래 「완료」 묶음). 시각·요약은 형식이 맞을 때만
      entry.done = true;
      if (Number.isSafeInteger(e.doneAt) && e.doneAt >= 1e11 && e.doneAt <= 99999999999999) entry.doneAt = e.doneAt;
      if (typeof e.finalReport === 'string') { const fr = [...cleanQuestText(e.finalReport.replace(/\n+/g, ' '))].slice(0, 2000).join('').trim(); if (fr) entry.finalReport = fr; }
    }
    if (keepLive && e.origin === 'child') { // 실행 중 표시(저장 때만). 모양이 맞는 것만
      const tl = tellLogClean(e.tellLog); if (tl.length) entry.tellLog = tl;
      if (e.done !== true && e.startStuck === true) entry.startStuck = true;
      else if (e.done !== true && e.startWait === true) entry.startWait = true;
    }
    if (e.origin === 'child' && e.fork === true && validWsId(e.trunkId)) { entry.fork = true; entry.trunkId = e.trunkId; } // 갈래(child R38): 다시 켜도 쓰기 막는 훅을 다시 붙인다
    if (e.origin === 'child' && e.noAsk === true) entry.noAsk = true; // 「확인 없이 열림」 표시(사용자가 그 작업 공간을 활성화할 때까지). 불리언 true 만 받는다
    rawIds.push(validWsId(e.id) ? e.id : null); rawParents.push(validWsId(e.parentId) ? e.parentId : null);
    out.list.push(entry);
    origIdx.push(i);
  });
  linkWorkspaceParents(out.list, rawIds, rawParents);
  const a = origIdx.indexOf(raw.active);
  out.active = a >= 0 ? a : 0;
  if (Number.isInteger(raw.aliveAt) && raw.aliveAt >= 1e11 && raw.aliveAt <= 99999999999999) out.aliveAt = raw.aliveAt; // (예전 파일) 앱이 마지막으로 살아 있던 시각(ms)
  if (raw.cleanExit === true) out.cleanExit = true; // 정상 종료 표지(다음 시작 때 지워진다)
  return out;
}
// readRegular 결과 -> normalizeWorkspaces 결과|null (파일 없음·잘림·나쁜 JSON 은 null)
function parseWorkspaces(res, exists, extra) {
  if (!res || res.truncated || typeof res.text !== 'string') return null;
  let o; try { o = JSON.parse(res.text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !Array.isArray(o.workspaces)) return null;
  return normalizeWorkspaces(o, { exists, ...(extra || {}) });
}
function loadWorkspaces(file, exists, extra) { return parseWorkspaces(readRegular(file, WS_FILE_MAX_BYTES, false), exists, extra); }
// 시작 때 읽기: readStateFile 과 같은 { status, data }
function readWorkspacesFile(file, exists, extra) { return readStateFile(file, WS_FILE_MAX_BYTES, (res) => parseWorkspaces(res, exists, extra)); }
// 망가진 파일을 <file>.bak 으로 옮긴다. 예전 .bak 은 .bak2 로 한 번 더 남긴다. 성공 여부.
function backupCorruptFile(file) {
  const fs = require('fs');
  try { fs.lstatSync(file); fs.renameSync(file + '.bak', file + '.bak2'); } catch { /* 옮길 파일이나 예전 .bak 이 없다 */ }
  try { fs.renameSync(file, file + '.bak'); return true; } catch { return false; }
}
// 실행 중 작업 공간(app/main 의 w) -> 저장할 한 줄. normalizeWorkspaces 가 되읽는 필드를 여기서 빠뜨리면 앱을 다시 켤 때 조용히 사라진다(갈래 표시가 그랬다)
function wsSaveRow(w) {
  return { id: w.id, cwd: w.cwd, title: w.title, claudeSid: w.claudeSid, claudeSidAt: w.claudeSidAt, prevSid: w.prevSid, transient: !!w.fromTodo, parentId: w.parentId, space: w.space, project: w.project, origin: w.origin, squad: w.squad, by: w.by, breed: w.breed, noAsk: w.noAsk === true, done: w.done === true, doneAt: w.doneAt, finalReport: w.finalReport, tellLog: w.tellLog, openLog: w.openLog, startStuck: w.startStuck === true, startWait: w.startWait === true, fork: w.fork === true, trunkId: w.trunkId };
}
// 저장: cwd·제목·활성 위치만(다른 필드는 쓰지 않는다)
// 파일에 쓸 JSON 본문(순수). 내용이 같으면 쓰지 않으려고 호출 쪽이 이전 본문과 비교한다. aliveAt 은 더 이상 여기에 쓰지 않는다(별도 alive 파일)
function workspacesJson(list, active, { cleanExit } = {}) {
  const n = normalizeWorkspaces({ workspaces: list, active }, { exists: () => true, keepLive: true });
  return JSON.stringify({ version: 1, active: n.active, ...(cleanExit === true ? { cleanExit: true } : {}), workspaces: n.list }, null, 2) + '\n';
}
function saveWorkspaces(file, list, active, opts) { return writeTextAtomic(file, workspacesJson(list, active, opts || {}), 'workspaces'); }
// 작업 공간 폴더를 Finder 에서 보여도 되는지 판정한다(순수). 경로는 main 이 가진 w.cwd 뿐이고 렌더러가 준 경로는 쓰지 않는다.
// lst: lstat(w.cwd) 결과(없으면 null), st: stat(realpath) 결과(없으면 null), real: realpath 문자열, uid: 앱 사용자
//  -> { ok: true, path } | { ok: false, reason: 'no-folder' | 'link' | 'owner' }
// 폴더를 열지(openPath) 않고 보이기만(showItemInFolder) 한다: cwd 가 꾸러미(X.app)여도 실행되지 않는다
function wsRevealVerdict({ lst, st, real, uid } = {}) {
  try {
    if (!lst || !st || typeof real !== 'string' || !real.startsWith('/')) return { ok: false, reason: 'no-folder' };
    if (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) return { ok: false, reason: 'link' };
    if (typeof st.isDirectory !== 'function' || !st.isDirectory()) return { ok: false, reason: 'no-folder' };
    if (!Number.isInteger(uid) || st.uid !== uid) return { ok: false, reason: 'owner' };
    return { ok: true, path: real };
  } catch { return { ok: false, reason: 'no-folder' }; }
}
// MARU_APP_SESSION 새 id (rand: () => uuid 문자열). 형식이 틀리면 null.
function newSessionId(rand) { let s; try { s = rand(); } catch { return null; } return isSessionId(s) ? s : null; }
// 홈은 ~ 로, max 코드포인트를 넘으면 가운데를 …로 줄인다
function shortenPath(p, home, max = 30) {
  if (typeof p !== 'string' || !p) return '';
  let prefix = ''; let rest = p;
  if (typeof home === 'string' && home.length > 1 && (p === home || p.startsWith(home + '/'))) { prefix = '~'; rest = p.slice(home.length); }
  const full = prefix + rest || '/';
  if ([...full].length <= max) return full;
  const segs = rest.split('/').filter(Boolean);
  for (let k = segs.length - 1; k >= 1; k--) {
    const s = prefix + '/…/' + segs.slice(-k).join('/');
    if ([...s].length <= max) return s;
  }
  const last = segs[segs.length - 1] || '';
  return '…' + [...last].slice(-(max - 1)).join('');
}

// ---- 로고(앱 아이콘·헤더·트레이가 같은 도안을 쓴다) ----
// 135 단위 타일 기준. 도안을 바꿀 때는 LOGO 와 logoShapesSvg 만 고친다(renderer/index.html 헤더 SVG 는 app/tests/*.js 가 같은지 검사한다).
const LOGO = {
  tile: 135, tileColor: '#17110B', color: '#FF8A2B',
  ring: { r: 40, w: 6 }, dash: { r: 24, w: 2, on: 4, off: 5 }, dot: { r: 10 },
  tray: { r: 52, w: 16, dot: 22 }, // 트레이는 18px 에서 읽히도록 바깥 고리 + 점만, 굵게
};
function logoShapesSvg(color, variant) {
  const c = LOGO.tile / 2;
  if (variant === 'tray') {
    return `<circle cx="${c}" cy="${c}" r="${LOGO.tray.r}" fill="none" stroke="${color}" stroke-width="${LOGO.tray.w}"/><circle cx="${c}" cy="${c}" r="${LOGO.tray.dot}" fill="${color}"/>`;
  }
  return `<circle cx="${c}" cy="${c}" r="${LOGO.ring.r}" fill="none" stroke="${color}" stroke-width="${LOGO.ring.w}"/>` +
    `<circle cx="${c}" cy="${c}" r="${LOGO.dash.r}" fill="none" stroke="${color}" stroke-width="${LOGO.dash.w}" stroke-dasharray="${LOGO.dash.on} ${LOGO.dash.off}"/>` +
    `<circle cx="${c}" cy="${c}" r="${LOGO.dot.r}" fill="${color}"/>`;
}

// ---- 상태 링 움직임(속도 기반) ----
// 상태: { a1, a2, v, busy, fl, t }. 속도 v 가 목표 vTarget 을 쫓는다: 올릴 때는 빠르게(400ms 에 90%), 내릴 때는 마찰처럼 천천히(시정수 650ms).
const RING = { vBusy: 540, vWaiting: 120, vDrift: 6, upMs: 400 / Math.LN10, downMs: 650, fadeMs: 650, dtMax: 50 };
function ringInit() { return { a1: 0, a2: 0, v: RING.vDrift, busy: 0, fl: 1, t: 0 }; }
function ringTarget(mode) {
  if (mode === 'busy') return RING.vBusy;
  if (mode === 'waiting') return RING.vWaiting;
  if (mode === 'idle' || mode === 'none') return RING.vDrift;
  return 0; // exited·알 수 없음
}
const chase = (cur, target, dt) => cur + (target - cur) * (1 - Math.exp(-dt / (target > cur ? RING.upMs : RING.downMs)));
// reduced: 움직임 없이 정지 상태(색·투명도로만 표시)
function stepRing(st, dtMs, mode, reduced) {
  if (reduced) return { a1: 0, a2: 0, v: 0, busy: 0, fl: 0, t: 0 };
  const s = st || ringInit();
  const dt = Math.max(0, Math.min(RING.dtMax, Number.isFinite(dtMs) ? dtMs : 0));
  const v = chase(s.v, ringTarget(mode), dt);
  const busy = chase(s.busy, mode === 'busy' ? 1 : 0, dt);
  const fl = chase(s.fl, mode === 'idle' || mode === 'none' ? 1 : 0, dt);
  const mod = (x) => ((x % 360) + 360) % 360;
  return { a1: mod(s.a1 + v * dt / 1000), a2: mod(s.a2 - 0.6 * v * dt / 1000), v, busy, fl, t: (s.t + dt) % 1e7 };
}
// 상태 -> 그릴 값(회전각, 바깥 호 길이, 점 배율, 떠오름 이동·배율)
function ringView(st) {
  const TAU = Math.PI * 2;
  return {
    rot1: st.a1, rot2: st.a2,
    arc: 120 + 50 * st.busy * Math.sin(TAU * st.t / 1200),
    dot: 1 + 0.12 * st.busy * Math.sin(TAU * st.t / 600),
    ty: 3 * st.fl * Math.sin(TAU * st.t / 4000),
    scale: 1 + 0.015 * st.fl * Math.sin(TAU * st.t / 3300 + 1),
  };
}

// 강아지 얼굴: 사용자가 고른 종류(w.breed)가 있으면 그것, 없으면 작업 공간 id(16자리 hex)에서 계산한다. 같은 id 는 늘 같은 강아지다. 메인(sub===true)은 고른 종류가 없을 때만 골든
function dogBreed(w) {
  if (w && validBreed(w.breed)) return w.breed; // 마루 작업 공간도 새 작업 공간 창·「강아지 바꾸기」에서 고른 종류를 따른다(D-8)
  if (w && w.sub === true) return 'golden';
  const id = w && typeof w.id === 'string' ? w.id : '';
  if (!/^[0-9a-f]{16}$/.test(id)) return DOG_HASH[0];
  return DOG_HASH[parseInt(id.slice(8), 16) % DOG_HASH.length];
}
// 새 작업 공간 창에서 미리 골라 둘 종류: 지금 띠에 보이는 강아지(고르지 않은 메인은 골든으로 센다) 중 가장 적게 쓰인 종류, 같으면 DOG_SUB 순서로 앞의 것(골든은 맨 뒤).
// counts 는 화면에 "쓰는 중 n" 으로 보인다
function breedCounts(list) {
  const counts = Object.fromEntries(DOG_SUB.map((b) => [b, 0]));
  for (const w of Array.isArray(list) ? list : []) { if (!w) continue; const b = dogBreed(w); if (b in counts) counts[b] += 1; }
  return counts;
}
function freeBreed(list) {
  const c = breedCounts(list);
  return DOG_SUB.reduce((best, b) => (c[b] < c[best] ? b : best), DOG_SUB[0]);
}
// STATUS 그림의 강아지 자세: busy 는 달리기 8장(a1 이 45도마다 한 장), waiting 은 앉아 헥헥(150ms 마다 2장), idle·turnEnded(입력 대기)는 앉아서 꼬리 흔들기(350ms 마다 2장, 헥헥거리는 waiting 과 달리 혀 없이 입을 다문다), 그중 백그라운드 작업(bg>0)이 돌면 귀를 쫑긋 세우고 꼬리 흔들기(같은 박자), 나머지(exited·pending·unavailable·unknown·none)는 숨 없이 엎드려 자기(한 장).
// 동작 줄이기(stepRing 이 t=0, a1=0 을 돌려준다)는 run0·sit0·wag0(백그라운드 작업 중이면 perk0) 이 된다
const DOG_RUN_N = 8, DOG_SIT_N = 2, DOG_SLEEP_N = 2, DOG_WAG_N = 2, DOG_PANT_MS = 150, DOG_BREATH_MS = 1400, DOG_WAG_MS = 350;
function dogPose(st, mode, bg) {
  const t = st && Number.isFinite(st.t) ? st.t : 0;
  if (mode === 'busy') {
    const a = st && Number.isFinite(st.a1) ? st.a1 : 0;
    return 'run' + (Math.floor(a / (360 / DOG_RUN_N)) % DOG_RUN_N);
  }
  if (mode === 'waiting') return 'sit' + (Math.floor(t / DOG_PANT_MS) % DOG_SIT_N);
  if (mode === 'idle' || mode === 'turnEnded') return (Number.isInteger(bg) && bg > 0 ? 'perk' : 'wag') + (Math.floor(t / DOG_WAG_MS) % DOG_WAG_N);
  return 'sleep0'; // 종료됨·시작 전·사용 불가·신호 없음: 숨 쉬는 움직임 없이 흐리게 잠든 모습(흐림은 .core.still)
}

// ---- 시작 화면 강아지(읽기 화면 「무엇을 맡길까요?」 위의 무대) ----
// 무대는 240x40 격자(강아지 한 장은 56x40), 100ms 마다 한 칸. 행동 사이에 4~12초 쉬고(앉기·꼬리·서기),
// 꽃 3·밥 3·공 3·똥 1 의 비중으로 다음 행동을 고른다. 직전 행동은 빼고 똥은 5분에 한 번까지. 똥은 15초 남는다.
// 계획(startDogPlan)은 칸마다 {x, flip, dy, pose, props, drop?} 를 담은 배열이다(dy 는 강아지를 위로 올린 칸, 음수가 위; 소품 y 는 바닥에서 띄운 칸). 렌더러는 그대로 한 칸씩 그리기만 한다
const SDOG_W = 240, SDOG_DOG_W = 56, SDOG_TICK_MS = 100, SDOG_RUN_PX = 4, SDOG_REST_MIN_MS = 4000, SDOG_REST_MAX_MS = 12000;
const SDOG_SLEEP_AFTER_MS = 60000, SDOG_POOP_GAP_MS = 300000, SDOG_POOP_KEEP_MS = 15000, SDOG_TYPE_HOLD_MS = 5000;
const SDOG_ACTS = [['flower', 3], ['food', 3], ['ball', 3], ['poop', 1]];
const SDOG_XMAX = SDOG_W - SDOG_DOG_W;
const sdogR = (rand) => { const r = typeof rand === 'function' ? Number(rand()) : 0; return Number.isFinite(r) && r >= 0 && r < 1 ? r : 0; };
const sdogClamp = (x) => Math.max(0, Math.min(SDOG_XMAX, Math.round(x)));
// 다음 행동: prev 를 빼고, 똥은 마지막 똥(lastPoopAt, 없으면 null)에서 5분이 지나야 후보다
function startDogPick(prev, lastPoopAt, now, rand) {
  const poopOk = !Number.isFinite(lastPoopAt) || !Number.isFinite(now) || now - lastPoopAt >= SDOG_POOP_GAP_MS;
  const c = SDOG_ACTS.filter(([k]) => k !== prev && (k !== 'poop' || poopOk));
  const total = c.reduce((a, [, w]) => a + w, 0);
  let r = sdogR(rand) * total;
  for (const [k, w] of c) { if (r < w) return k; r -= w; }
  return c[c.length - 1][0];
}
function startDogRestMs(rand) { return SDOG_REST_MIN_MS + Math.floor(sdogR(rand) * (SDOG_REST_MAX_MS - SDOG_REST_MIN_MS + 1)); }
// st: {x, flip}. kind: rest|sleep|flower|food|ball|poop. 모르는 kind 는 rest.
// first: 시작 화면을 연 뒤 첫 쉼이면 true. 첫 장면은 혀를 내민 앉기(sit)를 빼고 꼬리·서기에서만 고른다(헥헥거리는 앉기는 멈춘 것처럼 보인다)
// 디즈니 12법칙 중 쓰는 것: 예비 동작(놀자 자세·움츠리기), 찌그러짐과 늘어남(공이 땅에 닿을 때·착지), 천천히 시작·끝(걸음 가감속, 빙글빙글 느림→빠름→느림),
// 호(공의 포물선·점프·빙글빙글 원 궤도), 이어지는 동작(착지 뒤 멈칫·꼬리), 부수 동작(뒷발 차기·꼬리 흔들기), 타이밍(킁킁은 빠르게, 먹기는 느리게)
function startDogPlan(kind, st, rand, first) {
  const out = []; let x = sdogClamp(st && Number.isFinite(st.x) ? st.x : SDOG_XMAX / 2); let flip = !!(st && st.flip === true);
  let props = []; let dy = 0;
  const push = (pose, n, extra) => { for (let i = 0; i < (n || 1); i++) out.push(Object.assign({ x, flip, dy, pose: typeof pose === 'function' ? pose(i) : pose, props: props.map((p) => Object.assign({}, p)) }, extra || {})); };
  const top = 2 + 2 * sdogR(rand); // 행동마다 최고 걸음(칸당 px)이 조금씩 다르다(VS Code Pets 의 속도 ±)
  let runI = 0;
  // 천천히 시작해 빨라지고, 닿기 전에 줄인다. carry 가 있으면 칸마다 소품(입에 문 공)을 강아지에 붙여 옮긴다
  const runTo = (tx, vmax, carry) => {
    tx = sdogClamp(tx); if (tx === x) return;
    flip = tx < x; let fx = x; let v = 1;
    const cap = vmax || SDOG_RUN_PX + top;
    while (Math.abs(tx - fx) > 0.5) {
      const left = Math.abs(tx - fx);
      v = Math.min(cap, v + 1.2, 1 + left / 3);
      fx += Math.sign(tx - fx) * Math.min(v, left); x = Math.round(fx);
      if (carry) carry();
      push('run' + (runI++ % 8));
    }
    x = tx;
  };
  const alt = (a, b, every) => (i) => (Math.floor(i / every) % 2 ? b : a);
  const mouth = () => ({ k: 'ball', mouth: true }); // 입에 문 공: 자리는 그리는 쪽(paintStage)이 그 장의 코끝에서 정한다
  const faceTo = (px, w) => { flip = px + w / 2 < x + SDOG_DOG_W / 2; };
  if (kind === 'sleep') { push(alt('sleep0', 'sleep1', 10), 80); return out; }
  if (kind === 'flower' || kind === 'food') {
    const isF = kind === 'flower'; const w = isF ? 9 : 12;
    // 코끝: 오른쪽을 볼 때 열 51(킁킁·먹기 모두), 왼쪽을 볼 때 열 4
    const right = x < SDOG_XMAX / 2;
    const lo = right ? x + SDOG_DOG_W + 20 : 0; const hi = right ? SDOG_W - w : Math.max(0, x - 20 - w);
    let px = Math.round(lo + sdogR(rand) * Math.max(0, hi - lo)); px = Math.max(0, Math.min(SDOG_W - w, px));
    props = [{ k: isF ? 'flower' : 'bowl', x: px }];
    faceTo(px, w); push('stand0', 6); push('stand1', 2); // 알아차림: 잠깐 멈춰 본다
    const tx = right ? px + (isF ? 0 : 6) - 51 : px + (isF ? 8 : 6) - 4;
    runTo(tx); faceTo(px, w);
    if (isF) {
      push('stand0', 3); // 다가가서 멈칫(이어지는 동작)
      push(alt('sniff0', 'sniff1', 1), 14); push('sniff0', 5); push(alt('sniff0', 'sniff1', 1), 10); // 빠른 킁킁 → 멈춤 → 다시
      push('stand0', 3); push(alt('stand0', 'stand1', 2), 12);
      const away = flip ? x + 50 : x - 50; runTo(sdogClamp(away) === x ? (flip ? x - 50 : x + 50) : away);
    } else {
      push('stand0', 3);
      push(alt('eat0', 'eat1', 3), 36); // 먹기는 킁킁보다 느린 박자
      props = [{ k: 'bowl0', x: px }]; push('eat0', 6); push('stand0', 4); push(alt('stand0', 'stand1', 2), 14);
      const away = flip ? x + 40 : x - 40; runTo(sdogClamp(away) === x ? (flip ? x - 40 : x + 40) : away);
    }
    props = []; push('stand0', 2);
    return out;
  }
  if (kind === 'poop') {
    // 빙글빙글: 원을 그리며 8방향(옆·3/4·정면·3/4·옆·3/4·뒤·3/4)을 지난다. 느리게 → 빠르게 → 느리게
    const views = [['stand0', false], ['turn0', false], ['turn1', false], ['turn0', true], ['stand0', true], ['turn0', true], ['turn2', false], ['turn0', false]];
    const cx = x; const r0 = flip ? 4 : 0;
    const per = [3, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 3, 3]; // 두 바퀴, 칸 수 = 한 방향을 보이는 칸
    let k = r0;
    for (const n of per) { // 두 바퀴를 돌면 처음 방향으로 돌아온다(16 은 8 의 배수)
      const [p, fl] = views[k % 8]; const ang = (k % 8) * Math.PI / 4;
      x = sdogClamp(cx + Math.round(6 * Math.sin(ang))); flip = fl; dy = -Math.round(Math.abs(Math.sin(ang)));
      push(p, n); k++;
    }
    x = cx; dy = 0; flip = !!(st && st.flip === true);
    push('squat', 4); push('squat', 1, { dy: 1 }); push('squat', 8); // 움츠렸다가 힘주기
    push('squat', 1, { drop: Math.max(0, Math.min(SDOG_W - 5, flip ? x + 46 : x + 4)) }); push('squat', 1);
    push('stand0', 3); push(alt('run6', 'stand0', 1), 6); // 뒷발로 흙을 찬다(부수 동작)
    const away = flip ? x - 30 : x + 30; runTo(sdogClamp(away) === x ? (flip ? x + 30 : x - 30) : away);
    push(alt('stand0', 'stand1', 2), 10);
    return out;
  }
  if (kind === 'ball') {
    const fromRight = x < SDOG_XMAX / 2; const dir = fromRight ? -1 : 1;
    flip = !fromRight;
    let bx = fromRight ? SDOG_W - 5 : 0;
    // 공이 통통 튀며 들어온다: 높이가 줄어드는 포물선 세 번, 땅에 닿을 때마다 납작한 공 한 칸
    const arcs = [[16, 10], [9, 8], [4, 6], [1, 4]];
    let watch = 0;
    for (const [h, n] of arcs) {
      for (let i = 1; i <= n; i++) { const t = i / n; bx += dir * 3; props = [{ k: 'ball', x: bx, y: Math.round(4 * h * t * (1 - t)) }]; push(watch++ < 10 ? 'stand0' : 'bow0'); }
      props = [{ k: 'ballsq', x: bx - 1 }]; push(watch++ < 10 ? 'stand0' : 'bow0');
    }
    for (let v = 3; v > 0; v--) { bx += dir * v; props = [{ k: 'ball', x: bx }]; push('bow0'); } // 굴러가다 멈춘다(천천히 끝)
    push('bow0', 3); // 놀자 자세로 엉덩이를 든 채 기다림(예비 동작)
    // 달려가 덮친다: 공 앞 20px 에서 점프, 포물선으로 날아 공을 문다
    const jumpAt = fromRight ? bx - 51 - 14 : bx + 5 - 4 + 14;
    runTo(jumpAt, 7); flip = !fromRight; // 공 쪽 경계 근처에서 출발해 뒤로 물러났어도 공을 보고 뛴다
    const land = fromRight ? bx - 48 : bx + 2;
    const n = 6; const sx = x;
    for (let i = 1; i <= n; i++) { const t = i / n; x = sdogClamp(Math.round(sx + (land - sx) * t)); dy = -Math.round(4 * 9 * t * (1 - t)); push(i <= 2 ? 'run0' : i <= 4 ? 'run4' : 'run0'); }
    dy = 0; props = [mouth()];
    push('bow1', 2); push('bow1', 1); push('stand0', 2); // 착지: 찌그러졌다가 돌아온다
    push(alt('stand0', 'stand1', 2), 10);
    // 공을 물고 가운데로 뛰어온다
    const mid = Math.round(SDOG_XMAX / 2 + (fromRight ? -30 : 30));
    runTo(mid, 5);
    // 내려놓고 코로 툭 쳐서 무대 밖으로 굴려 보낸다
    let by = 20; bx = flip ? x + 2 : x + 49;
    for (let i = 0; i < 4; i++) { by = Math.max(0, by - 6 - i * 2); props = [{ k: 'ball', x: bx, y: by }]; push('stand0'); }
    props = [{ k: 'ballsq', x: bx - 1 }]; push('stand0');
    props = [{ k: 'ball', x: bx, y: 3 }]; push('stand0'); props = [{ k: 'ball', x: bx }]; push('stand0', 2);
    push('bow0', 3); // 툭 치기 전 예비 동작
    const bdir = flip ? -1 : 1; let v = 7;
    while (bx > -6 && bx < SDOG_W + 1) { bx += bdir * Math.round(v); v = Math.max(3, v * 0.93); props = bx > -6 && bx < SDOG_W + 1 ? [{ k: 'ball', x: bx }] : []; push(out.length % 4 < 2 ? 'stand0' : 'stand1'); }
    props = []; push(alt('stand0', 'stand1', 2), 8);
    return out;
  }
  const rps = first === true ? ['wag', 'stand'] : ['sit', 'wag', 'stand'];
  const rp = rps[Math.min(rps.length - 1, Math.floor(sdogR(rand) * rps.length))];
  const n = Math.max(1, Math.round(startDogRestMs(rand) / SDOG_TICK_MS));
  push((i) => rp + (Math.floor(i / 10) % 2), n);
  return out;
}

// ---- 프로젝트 추적(카테고리(태그) > 프로젝트 > 작업 기록) ----
// 원천: 일지 날짜 파일(@태그/슬러그), data/projects.txt(셸이 쓰는 레지스트리), data/project-state.json(앱이 쓰는 사용자 상태),
// todos(프로젝트를 가리키는 남은 일), 기억 frontmatter 의 tags. 파일은 모두 신뢰할 수 없는 표시 데이터로 엄격 파싱한다.
const PROJ_TITLE_MAX = 40;
// 셸 textclean.py 와 같은 값: 파일 자체는 1000줄·256KB(완료·합침이 쌓일 여유), 열린 프로젝트 200개는 apply_projects 가 센다
const PROJ_MAX = 1000;
const PROJ_REG_MAX_BYTES = 256 * 1024;
const PROJ_STATE_MAX_BYTES = 512 * 1024; // 정상 최대치(1000개 × 약 400바이트)보다 넉넉하게. 읽기·쓰기 같은 값
const PROJ_STATE_MAX_ENTRIES = 1000;
const PROJ_LOG_MAX = 200;
const PROJ_MEM_MAX = 12;
const CHECK_DAYS = 3; // 남은 일이 없고 마지막 기록이 이만큼 지났으면 '확인 필요'
const JOURNAL_FILE_MAX_BYTES = 256 * 1024; // session-context.sh 의 MAX_FILE 과 같다
const JOURNAL_TOTAL_MAX_BYTES = 4 * 1024 * 1024;
const JOURNAL_FILES_MAX = 400;
const JOURNAL_RANGE_FILES_MAX = 4000; // 기간 읽기(마루 리캡): 한 해치 일지와 나뉜 보관 파일을 모두 읽는다
const JOURNAL_RANGE_MAX_BYTES = 16 * 1024 * 1024; // 기간을 정해 읽을 때(마루 리캡, 한 해)의 합계 상한
const MEM_HEAD_BYTES = 8192;
const MEM_FILES_MAX = 500;
const MEM_NAME_MAX = 64;
const MEM_DESC_MAX = 120;

function projectKey(tag, slug) { return slug ? tag + '/' + slug : tag; }
const cpLen = (s) => [...s].length;

// 일지 문장 하나를 무해화(셸 textclean.neutralize_body 와 같은 규칙): 백틱 제거, < > -> ‹ ›, [ ] -> ( ), 앞쪽 # @ 와 공백 제거
function neutralizeBody(s) {
  let t = cleanQuestText(s).replace(/`/g, '').replace(/</g, '‹').replace(/>/g, '›').replace(/\[/g, '(').replace(/\]/g, ')').trim();
  t = t.replace(/^[#@\s]+/, '');
  return t.trim();
}
const SECRET_RE = /sk-[A-Za-z0-9_-]{16,}|[0-9A-Fa-f]{32,}|[A-Za-z0-9+/_=-]{40,}/;
function looksSecret(s) { return typeof s === 'string' && SECRET_RE.test(s); }

// 프로젝트 이름(사용자 입력·레지스트리·상태 파일): 셸 textclean.clean_title 과 같은 규칙이고 멱등이다.
// 무해화(neutralizeBody) 뒤 공백 접기를 안정될 때까지 되풀이하고, 한글·영숫자·공백과 `. , - _ / ( ) : · + # &` 만 남은 1~40자일 때만 돌려준다. 아니면 ''.
const TITLE_OK_RE = /^[0-9A-Za-z가-힣 .,\-_/():\u00b7+#&]+$/;
function cleanProjectTitle(s) {
  if (typeof s !== 'string' || s.length > 400) return '';
  let t = s;
  for (let i = 0; i < 4; i++) {
    const n = neutralizeBody(t).replace(/\s+/g, ' ').trim();
    if (n === t) break;
    t = n;
  }
  const n = cpLen(t);
  return n >= 1 && n <= PROJ_TITLE_MAX && TITLE_OK_RE.test(t) && !looksSecret(t) ? t : '';
}

// data/projects.txt 본문 -> [{key, tag, slug, title}] (셸 textclean.read_projects 와 같은 규칙; 파일 순서, 키 중복은 첫 줄)
function parseProjectRegistry(text, truncated = false) {
  if (typeof text !== 'string') return [];
  const rows = text.split('\n');
  if (truncated) rows.pop();
  const out = []; const seen = new Set();
  for (const raw of rows) {
    if (out.length >= PROJ_MAX) break;
    const line = raw.replace(/\r$/, '');
    if (!line || hasBadChars(line)) continue;
    const f = line.split('|');
    if (f.length !== 3) continue;
    const [tag, slug, title] = f;
    if (!TODO_TAG_RE.test(tag) || !PROJ_SLUG_RE.test(slug) || cleanProjectTitle(title) !== title || looksSecret(title)) continue;
    const key = tag + '/' + slug;
    if (seen.has(key)) continue;
    seen.add(key); out.push({ key, tag, slug, title });
  }
  return out;
}

// 일지 날짜 파일 본문 -> 항목 [{day, time, kind, importance, tag, slug, text, seq}]. session-context.sh 와 같은 엄격 형식만(그 밖의 줄은 버림).
const JOURNAL_HDR = /^## ([0-9]{2}:[0-9]{2})(?: ([0-9A-Za-z가-힣._-]{1,24}))? \(([0-9A-Za-z-]{8})\)$/;
const JOURNAL_ITEM = /^- \[(한 일|결정|남은 일)\] \((10|[1-9])\) (?:@([0-9A-Za-z가-힣-]{1,12}(?:\/[0-9a-z가-힣-]{1,24})?) )?(.+)$/;
const JOURNAL_KINDS = { '한 일': 'done', 결정: 'decision', '남은 일': 'todo' };
const JOURNAL_ITEM_MAX_CHARS = 200;
function parseJournalText(text, day) {
  if (typeof text !== 'string' || typeof day !== 'string') return [];
  const out = []; let time = null; let seq = 0;
  for (const raw of text.split('\n')) {
    const l = raw.replace(/\r$/, '').replace(BAD_CHARS_G, '');
    const h = JOURNAL_HDR.exec(l);
    if (h) { time = h[1]; continue; }
    if (l.startsWith('## ')) { time = null; continue; } // 형식이 틀린 헤더: 그 아래 줄은 어느 블록에도 붙이지 않는다
    const m = JOURNAL_ITEM.exec(l);
    if (!m || time === null) continue;
    const body = [...neutralizeBody(m[4])].slice(0, JOURNAL_ITEM_MAX_CHARS).join('');
    if (!body) continue;
    let tag = ''; let slug = null;
    if (m[3]) { const p = m[3].split('/'); tag = p[0]; slug = p[1] || null; }
    out.push({ day, time, kind: JOURNAL_KINDS[m[1]], importance: Number(m[2]), tag, slug, text: body, seq: seq++ });
  }
  return out;
}

const JOURNAL_NAME_RE = /^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:\.[0-9]{1,3})?\.md$/;
function validDay(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3];
}
// <기억 폴더>/journal/*.md 와 journal/archive/*.md 읽기(Node 전용). journal·archive 가 심볼릭 링크이거나 폴더가 아니면 읽지 않고,
// 파일은 일반 파일만(readRegular: O_NOFOLLOW), 파일당·전체·개수 상한을 넘으면 건너뛴다(최신 날짜 우선).
function isRealDir(d) { const fs = require('fs'); try { const st = fs.lstatSync(d); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } }
// range(선택): { from, to } 이면 그 기간의 날짜 파일만 읽는다(docs/specs/recap.md)
function readJournalEntries(memDir, range) {
  const fs = require('fs'); const path = require('path');
  const out = [];
  const jd = path.join(memDir, 'journal');
  if (!isRealDir(memDir) || !isRealDir(jd)) return out; // 기억 폴더·journal 이 링크이면 읽지 않는다(readMemoryMetas 와 같다)
  const files = [];
  for (const dir of [jd, path.join(jd, 'archive')]) {
    if (!isRealDir(dir)) continue;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { names = []; }
    for (const n of names) { const m = JOURNAL_NAME_RE.exec(n); if (m && validDay(m[1]) && (!range || (m[1] >= range.from && m[1] <= range.to))) files.push({ day: m[1], file: path.join(dir, n), name: n }); }
  }
  files.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)));
  let total = 0;
  for (const f of files.slice(0, range ? JOURNAL_RANGE_FILES_MAX : JOURNAL_FILES_MAX)) {
    const r = readRegular(f.file, JOURNAL_FILE_MAX_BYTES, false);
    if (!r || r.truncated) continue;
    total += Buffer.byteLength(r.text, 'utf8');
    if (total > (range ? JOURNAL_RANGE_MAX_BYTES : JOURNAL_TOTAL_MAX_BYTES)) break;
    out.push(...parseJournalText(r.text, f.day));
  }
  return out;
}

// ---- 하루 회고(<기억 폴더>/diary/YYYY-MM-DD.md): "# 제목" 한 줄 + 빈 줄로 나뉜 본문. 셸이 쓰고 앱은 읽기만 한다 ----
const DIARY_FILE_MAX_BYTES = 8 * 1024;
const DIARY_FILES_MAX = 400;
const DIARY_TITLE_MAX = 60;
const DIARY_BODY_MAX = 1500;
const DIARY_NAME_RE = /^([0-9]{4}-[0-9]{2}-[0-9]{2})\.md$/;
// 본문 -> { title, body } | null. 첫 비어 있지 않은 줄이 "# " 로 시작해야 한다. 줄마다 neutralizeBody(제어문자 제거 포함)를 거치고, 문단 구분(빈 줄)은 남긴다.
function parseDiaryText(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  let i = 0;
  while (i < lines.length && !lines[i].replace(BAD_CHARS_G, '').trim()) i++;
  if (i >= lines.length) return null;
  const head = lines[i].replace(/^\uFEFF/, '');
  if (!head.startsWith('# ')) return null;
  const title = [...neutralizeBody(head.slice(2))].slice(0, DIARY_TITLE_MAX).join('').trim();
  if (!title) return null;
  const body = lines.slice(i + 1).map((l) => neutralizeBody(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, body: [...body].slice(0, DIARY_BODY_MAX).join('').trim() };
}
// <기억 폴더>/diary/*.md 읽기(Node 전용) -> Map(day -> {title, body}). diary 가 링크·폴더 아님이면 비어 있다. 일반 파일만, 8KB 넘으면 건너뛰고, 최신 400개까지.
function readDiaries(memDir) {
  const fs = require('fs'); const path = require('path');
  const out = new Map();
  const dd = path.join(memDir, 'diary');
  if (!isRealDir(memDir) || !isRealDir(dd)) return out;
  let names = [];
  try { names = fs.readdirSync(dd); } catch { names = []; }
  const files = [];
  for (const n of names) { const m = DIARY_NAME_RE.exec(n); if (m && validDay(m[1])) files.push({ day: m[1], file: path.join(dd, n) }); }
  files.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  for (const f of files.slice(0, DIARY_FILES_MAX)) {
    const r = readRegular(f.file, DIARY_FILE_MAX_BYTES, false);
    if (!r || r.truncated) continue;
    const d = parseDiaryText(r.text);
    if (d) out.set(f.day, d);
  }
  return out;
}

// ---- 달력(왼쪽 달 카드·가운데 하루 보기)용 순수 함수 ----
const YM_RE = /^([0-9]{4})-([0-9]{2})$/;
// 'YYYY-MM' -> { year, month } | null (2000~2100년, 1~12월)
function parseYm(s) {
  const m = typeof s === 'string' ? YM_RE.exec(s) : null;
  if (!m) return null;
  const year = +m[1]; const month = +m[2];
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 ? { year, month } : null;
}
// 'YYYY-MM' 에서 delta 달 뒤 -> 'YYYY-MM' (범위 밖이면 null)
function shiftYm(ym, delta) {
  const p = parseYm(ym);
  if (!p || !Number.isInteger(delta)) return null;
  const k = p.year * 12 + (p.month - 1) + delta;
  const out = String(Math.floor(k / 12)).padStart(4, '0') + '-' + String((k % 12) + 1).padStart(2, '0');
  return parseYm(out) ? out : null;
}
// 'YYYY-MM-DD' 에서 delta 일 뒤 -> 'YYYY-MM-DD' (잘못된 날짜·범위 밖이면 null)
function shiftDay(day, delta) {
  if (!validDay(day) || !Number.isInteger(delta)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + delta));
  const out = String(d.getUTCFullYear()).padStart(4, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  return parseYm(out.slice(0, 7)) ? out : null;
}
// 달 격자: { days: 그 달의 날수, first: 1일의 요일(0=일요일) }
function monthLayout(year, month) {
  return { days: new Date(Date.UTC(year, month, 0)).getUTCDate(), first: new Date(Date.UTC(year, month - 1, 1)).getUTCDay() };
}
// 달 요약: { 'YYYY-MM-DD': { records, diary, events } } — 기록·회고·일정이 하나라도 있는 날만. entries: 일지 항목, diaries: Map, events: { 'YYYY-MM-DD': [...] } | null
function buildMonthSummary({ entries, diaries, events, ym }) {
  const out = {};
  const get = (d) => (hasOwn(out, d) ? out[d] : (out[d] = { records: 0, diary: false, events: 0 }));
  const inMonth = (d) => typeof d === 'string' && d.startsWith(ym + '-') && validDay(d);
  for (const e of Array.isArray(entries) ? entries : []) if (e && inMonth(e.day)) get(e.day).records++;
  if (diaries && typeof diaries.keys === 'function') for (const d of diaries.keys()) if (inMonth(d)) get(d).diary = true;
  if (events && typeof events === 'object') for (const d of Object.keys(events)) if (inMonth(d) && Array.isArray(events[d]) && events[d].length) get(d).events = events[d].length;
  return out;
}
// 하루의 일지 항목을 프로젝트(등록된 것) 또는 태그별로 묶는다 -> [{ title, key, items: [{time, kind, text}] }]. 묶음은 첫 기록 시각순, 태그 없음('' 제목)은 맨 뒤, 묶음 안은 시각·기록 순.
function buildDayGroups({ entries, day, registry, state, sorted, picks }) {
  const st = state && typeof state === 'object' ? state : {};
  const regMap = new Map((Array.isArray(registry) ? registry : []).map((r) => [r.key, r]));
  const ownerOf = makeOwnerOf(registry, st, sorted, picks);
  const groups = new Map();
  const mine = (Array.isArray(entries) ? entries : []).filter((e) => e && e.day === day);
  mine.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.seq - b.seq));
  for (const e of mine) {
    const o = ownerOf(e.tag, e.slug, e.day, entryId(e)); // 목록에서 뺀 줄도 하루 보기(일지)에는 태그 묶음으로 남긴다
    const owner = o && regMap.has(o) ? o : null;
    const gk = owner ? 'p:' + owner : e.tag ? 't:' + e.tag : 'n:';
    if (!groups.has(gk)) {
      const e2 = owner && hasOwn(st, owner) ? st[owner] : null;
      groups.set(gk, { title: owner ? (e2 && e2.title) || regMap.get(owner).title : e.tag, key: owner, none: !owner && !e.tag, items: [] });
    }
    groups.get(gk).items.push({ time: e.time, kind: e.kind, text: e.text });
  }
  return [...groups.values()].sort((a, b) => (a.none === b.none ? 0 : a.none ? 1 : -1)).map(({ title, key, items }) => ({ title, key, items }));
}

// ---- 사용자 상태(data/project-state.json): { "<태그/슬러그>": { status, doneAt?, title?, mergedInto? } } ----
function validateProjectState(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const keys = Object.keys(o);
  if (keys.length > PROJ_STATE_MAX_ENTRIES) return null;
  const out = {};
  for (const k of keys) {
    const e = o[k];
    if (!isProjectKey(k) || !e || typeof e !== 'object' || Array.isArray(e)) continue;
    if (e.status !== 'open' && e.status !== 'done') continue;
    const v = { status: e.status };
    if (e.status === 'done') v.doneAt = typeof e.doneAt === 'string' && validDay(e.doneAt) ? e.doneAt : null;
    if (typeof e.title === 'string' && e.title && cleanProjectTitle(e.title) === e.title) v.title = e.title;
    if (isProjectKey(e.mergedInto) && e.mergedInto !== k) v.mergedInto = e.mergedInto;
    out[k] = v;
  }
  return out;
}
// readRegular 결과 -> 상태 맵 | null(파일 없음·잘림·나쁜 JSON·형식 오류)
function parseProjectState(res) {
  if (!res || res.truncated || typeof res.text !== 'string') return null;
  try { return validateProjectState(JSON.parse(res.text)); } catch { return null; }
}
// 시작·갱신 때 읽기: readStateFile 과 같다(ok 가 아니면 data 는 빈 상태)
function readProjectStateFile(file) { const r = readStateFile(file, PROJ_STATE_MAX_BYTES, parseProjectState); return { status: r.status, data: r.data || {} }; }
// 직렬화한 크기가 읽기 상한 안인가(넘는 상태를 쓰면 다음 읽기에서 '손상'으로 치워지므로 쓰기 전에 거부한다)
function projectStateFits(state) { return Buffer.byteLength(JSON.stringify(state, null, 2) + '\n', 'utf8') <= PROJ_STATE_MAX_BYTES; }
function saveProjectState(file, state) {
  const v = validateProjectState(state);
  if (!v || Object.keys(v).length !== Object.keys(state).length) return false; // 이상한 항목이 섞여 있으면 쓰지 않는다
  for (const k of Object.keys(v)) { // 필드까지 같아야 한다(알 수 없는 필드·고쳐진 값이 있으면 쓰지 않는다)
    const a = v[k]; const o = state[k];
    if (Object.keys(a).length !== Object.keys(o).length || Object.keys(a).some((f) => a[f] !== o[f])) return false;
  }
  if (!projectStateFits(v)) return false;
  return writeJsonAtomic(file, v, 'project-state');
}
// 합친 프로젝트를 따라가 대표 키를 찾는다(최대 8단계, 순환이면 처음 키)
function projectRoot(state, key) {
  let k = key;
  for (let i = 0; i < 8; i++) {
    const e = Object.prototype.hasOwnProperty.call(state, k) ? state[k] : null;
    if (!e || !e.mergedInto) return k;
    k = e.mergedInto;
  }
  return key;
}

// 레지스트리 + 일지 + 상태 + todos -> 프로젝트 요약 배열(합쳐진 것은 대표 프로젝트로 모음).
// 요약: { key, kind: 'project'|'unclassified', tag, title, status, doneAt, lastDay, records, openTodos, needsCheck }
// kind 'unclassified' 는 프로젝트 없는 줄·할 일의 카테고리별 "분류 안 됨" 묶음(key 는 태그만). today: 'YYYY-MM-DD'
function daysBetween(today, day) {
  const p = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  return Math.round((p(today) - p(day)) / 86400000);
}
// 사용자가 정리한 "분류 안 된 작업"(data/project-ui.json 의 unsorted): { "<태그>": [{ at: 'YYYY-MM-DD', into?: '<태그/슬러그>' }, ...] }(at 오름차순).
// 정리 한 번이 규칙 하나다. 그 날(at)까지의 태그만 기록은 into 프로젝트로 옮기고, into 가 없으면 목록에서 뺀다(일지 파일은 그대로 둔다).
// 날짜가 없는 할 일은 마지막 규칙을 따른다. at 뒤에 새로 생긴 기록은 다시 "분류 안 됨"에 보인다.
const UNSORTED_RULES_MAX = 20; // 태그 하나의 규칙 수 상한
// usable(rule): 옮길 프로젝트가 사라진 규칙은 건너뛴다(그 기록을 다시 분류하거나 뺄 수 있게)
function unsortedRule(sorted, tag, day, usable) {
  const rules = sorted && typeof sorted === 'object' && Object.prototype.hasOwnProperty.call(sorted, tag) && Array.isArray(sorted[tag]) ? sorted[tag] : null;
  if (!rules || !rules.length) return null;
  const ok = typeof usable === 'function' ? usable : () => true;
  if (!day) { for (let i = rules.length - 1; i >= 0; i--) if (ok(rules[i])) return rules[i]; return null; }
  for (const r of rules) if (day <= r.at && ok(r)) return r;
  return null;
}
// 기록 하나·할 일 하나의 고정 id(앱 안에서만 쓴다): FNV-1a 32비트 두 개 -> 'j' + 12 hex. 같은 날·시각·종류·태그·문장이면 같은 id
function fnv32(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
function shortId(str) {
  const a = fnv32(str, 0x811c9dc5).toString(16).padStart(8, '0'); const b = fnv32(str, 0x9747b28c).toString(16).padStart(8, '0');
  return 'j' + (a + b).slice(0, 12);
}
function entryId(e) { return e ? shortId([e.day, e.time, e.kind, e.tag, e.text].join('\u0001')) : ''; }
function todoId(t) { return t ? shortId(['todo', t.tag, t.title].join('\u0001')) : ''; }
const ENTRY_ID_RE = /^j[0-9a-f]{12}$/;
// 일지 줄·할 일이 속한 곳을 정하는 함수를 만든다: (tag, slug, day, id) -> 등록된 프로젝트 키 | 태그(분류 안 됨 묶음) | null(목록에서 뺌·태그 없음).
// picks(마루가 기록마다 고른 분류, project-ui.json 의 entrySort): { id: '<태그/슬러그>' | '' }. 태그만 있는 줄에만 쓰고 규칙(sorted)보다 먼저 본다.
// 프로젝트 요약, 상세, 남은 일, 하루 보기가 모두 이 함수로 같은 판정을 쓴다.
function makeOwnerOf(registry, state, sorted, picks) {
  const st = state && typeof state === 'object' ? state : {};
  const regKeys = new Set((Array.isArray(registry) ? registry : []).map((r) => r.key));
  const proj = (key) => { const r = projectRoot(st, key); return regKeys.has(r) ? r : (regKeys.has(key) ? key : null); };
  const pk = picks && typeof picks === 'object' ? picks : null;
  return (tag, slug, day, id) => {
    const p = tag && slug ? proj(tag + '/' + slug) : null;
    if (p) return p;
    if (!tag) return null;
    if (pk && id && Object.prototype.hasOwnProperty.call(pk, id)) { // 마루가 고른 것: '' 는 뺌, 프로젝트가 사라졌으면 고르지 않은 것으로 본다
      const v = pk[id];
      if (v === '') return null;
      const q = typeof v === 'string' && v.startsWith(tag + '/') ? proj(v) : null;
      if (q) return q;
    }
    const r = unsortedRule(sorted, tag, day, (x) => !x.into || !!proj(x.into)); // 옮길 프로젝트가 사라진 규칙은 없는 것으로 본다
    if (!r) return tag;
    return r.into ? proj(r.into) : null;
  };
}
// @MX:ANCHOR [todo-projects-build] 프로젝트 요약(열림, 완료, 분류 안 됨)을 만든다
// @MX:SPEC docs/specs/todos.md
function buildProjects({ registry, entries, state, todos, today, sorted, picks }) {
  const reg = Array.isArray(registry) ? registry : [];
  const st = state && typeof state === 'object' ? state : {};
  const regMap = new Map(reg.map((r) => [r.key, r]));
  const ownerOf = makeOwnerOf(reg, st, sorted, picks);
  const acc = new Map(); // key -> {lastDay, records, openTodos}
  const get = (k) => { let a = acc.get(k); if (!a) { a = { lastDay: null, records: 0, openTodos: 0 }; acc.set(k, a); } return a; };
  for (const e of Array.isArray(entries) ? entries : []) {
    const owner = ownerOf(e.tag, e.slug, e.day, entryId(e));
    if (!owner) continue; // 태그도 프로젝트도 없는 줄, 사용자가 목록에서 뺀 줄
    const a = get(owner);
    a.records++;
    if (!a.lastDay || e.day > a.lastDay) a.lastDay = e.day;
  }
  for (const t of Array.isArray(todos) ? todos : []) {
    const sl = t.project && t.project.startsWith(t.tag + '/') ? t.project.slice(t.tag.length + 1) : null;
    const owner = ownerOf(t.tag, sl, null, todoId(t));
    if (!owner) continue;
    get(owner).openTodos++;
  }
  const out = [];
  for (const r of reg) {
    const e = Object.prototype.hasOwnProperty.call(st, r.key) ? st[r.key] : null;
    if (e && e.mergedInto && regMap.has(projectRoot(st, r.key)) && projectRoot(st, r.key) !== r.key) continue; // 다른 프로젝트에 합쳐짐
    const a = acc.get(r.key) || { lastDay: null, records: 0, openTodos: 0 };
    const status = e && e.status === 'done' ? 'done' : 'open';
    const needsCheck = status === 'open' && a.openTodos === 0 && !!a.lastDay && daysBetween(today, a.lastDay) >= CHECK_DAYS;
    out.push({ key: r.key, kind: 'project', tag: r.tag, title: (e && e.title) || r.title, status, doneAt: status === 'done' ? (e && e.doneAt) || null : null, lastDay: a.lastDay, records: a.records, openTodos: a.openTodos, needsCheck });
  }
  for (const [k, a] of acc) {
    if (regMap.has(k) || !TODO_TAG_RE.test(k) || (!a.records && !a.openTodos)) continue; // 태그만 있는 키 = 분류 안 됨
    out.push({ key: k, kind: 'unclassified', tag: k, title: '', status: 'open', doneAt: null, lastDay: a.lastDay, records: a.records, openTodos: a.openTodos, needsCheck: false });
  }
  return out;
}

// 요약 배열 -> 화면용 묶음 { open: [{tag, items}], done: [{tag, items}], doneCount, unsorted: [요약...] }. 카테고리는 최근 기록순, 묶음 안은 최근 기록순.
// 분류 안 됨(kind 'unclassified') 줄은 카테고리 묶음에 넣지 않고 unsorted 로 따로 모은다(최근 기록 날짜 내림차순, 같으면 태그순).
function groupProjects(list, ui) {
  const mk = (items) => {
    const by = new Map();
    for (const it of items) { if (!by.has(it.tag)) by.set(it.tag, []); by.get(it.tag).push(it); }
    const last = (arr) => arr.reduce((m, x) => (x.lastDay && x.lastDay > m ? x.lastDay : m), '');
    const cmpItem = (a, b) => ((a.lastDay || '') < (b.lastDay || '') ? 1 : (a.lastDay || '') > (b.lastDay || '') ? -1 : (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
    return [...by.entries()]
      .map(([tag, arr]) => ({ tag, items: arr.sort(cmpItem), last: last(arr) }))
      .sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0)))
      .map(({ tag, items: its }) => ({ tag, items: its }));
  };
  const l = Array.isArray(list) ? list : [];
  const done = l.filter((x) => x.status === 'done');
  const isUnc = (x) => x.kind === 'unclassified';
  const open = mk(l.filter((x) => x.status !== 'done' && !isUnc(x)));
  const unsorted = l.filter((x) => x.status !== 'done' && isUnc(x))
    .sort((a, b) => ((a.lastDay || '') < (b.lastDay || '') ? 1 : (a.lastDay || '') > (b.lastDay || '') ? -1 : (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0)));
  return { open: ui ? applyProjectUi(open, ui) : open, done: mk(done), doneCount: done.length, unsorted }; // 사용자 순서는 진행 중 목록에만
}

// ---- 화면 상태(data/project-ui.json): { catOrder: [태그...], projOrder: { "<태그>": ["<태그/슬러그>", ...] }, collapsed: [태그...] } ----
// 앱이 쓰는 표시 전용 상태(순서·접힘). 모르는 필드는 버리고, 형식이 틀린 원소는 걸러 내며, 배열·객체 길이 상한을 넘으면 파일 전체를 손상으로 본다.
const PROJ_UI_MAX_BYTES = 384 * 1024; // entrySort 5000개(한 줄 약 45바이트)가 들어가는 크기
const PROJ_UI_MAX_TAGS = 200; // catOrder·collapsed·projOrder 키 수 상한
const PROJ_UI_MAX_PER_TAG = 200; // 한 카테고리의 프로젝트 순서 길이 상한
const PROJ_UI_MAX_KEYS = 1000; // projOrder 전체 키 수 상한
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function defaultProjectUi() { return { catOrder: [], projOrder: {}, collapsed: [] }; }
function cleanTagList(a) { // 태그 배열 -> 형식 맞고 겹치지 않는 태그만(길이 상한 초과는 null)
  if (a === undefined) return [];
  if (!Array.isArray(a) || a.length > PROJ_UI_MAX_TAGS) return null;
  const seen = new Set(); const out = [];
  for (const t of a) if (typeof t === 'string' && TODO_TAG_RE.test(t) && !seen.has(t)) { seen.add(t); out.push(t); }
  return out;
}
// 접어 둔 하위 세션 묶음: 부모 작업 공간의 고정 id(16 hex, 겹치지 않게, 최대 20개). 비어 있으면 필드를 쓰지 않는다
const WS_COLLAPSED_MAX = 20;
function cleanWsCollapsed(a) {
  if (a === undefined) return [];
  if (!Array.isArray(a) || a.length > 200) return null;
  const seen = new Set(); const out = [];
  for (const t of a) if (validWsId(t) && !seen.has(t)) { seen.add(t); out.push(t); }
  return out.slice(-WS_COLLAPSED_MAX);
}
function validateProjectUi(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const catOrder = cleanTagList(o.catOrder); const collapsed = cleanTagList(o.collapsed);
  if (!catOrder || !collapsed) return null;
  const projOrder = {};
  const po = o.projOrder;
  if (po !== undefined) {
    if (!po || typeof po !== 'object' || Array.isArray(po)) return null;
    const tags = Object.keys(po);
    if (tags.length > PROJ_UI_MAX_TAGS) return null;
    let total = 0;
    for (const tag of tags) {
      const arr = po[tag];
      if (!Array.isArray(arr) || arr.length > PROJ_UI_MAX_PER_TAG) return null;
      total += arr.length;
      if (total > PROJ_UI_MAX_KEYS) return null;
      if (!TODO_TAG_RE.test(tag)) continue; // __proto__ 같은 키는 버린다
      const seen = new Set(); const keys = [];
      for (const k of arr) if (isProjectKey(k) && k.startsWith(tag + '/') && !seen.has(k)) { seen.add(k); keys.push(k); }
      projOrder[tag] = keys;
    }
  }
  const ws = cleanWsCollapsed(o.wsCollapsed);
  if (!ws) return null;
  const un = cleanUnsorted(o.unsorted);
  if (!un) return null;
  const es = cleanEntrySort(o.entrySort);
  if (!es) return null;
  return { catOrder, projOrder, collapsed, ...(ws.length ? { wsCollapsed: ws } : {}), ...(Object.keys(un).length ? { unsorted: un } : {}), ...(Object.keys(es).length ? { entrySort: es } : {}) };
}
// 마루가 기록마다 고른 분류: { id: '<태그/슬러그>' | '' }. 틀린 항목은 버리고, 상한을 넘으면 손상(null)
const ENTRY_SORT_MAX = 5000; // 한 번 누름(10묶음 × 300건)을 넘는 여유: 꽉 차면 분류가 반영되지 않는다
function cleanEntrySort(o) {
  if (o === undefined) return {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const ks = Object.keys(o);
  if (ks.length > ENTRY_SORT_MAX) return null;
  const out = {};
  for (const k of ks) if (ENTRY_ID_RE.test(k) && (o[k] === '' || isProjectKey(o[k]))) out[k] = o[k];
  return out;
}
// 분류 안 된 작업 정리 규칙(unsortedRule 참고). 형식이 틀린 규칙은 버리고, 길이 상한을 넘으면 손상(null)으로 본다. 비면 필드를 쓰지 않는다
function cleanUnsorted(o) {
  if (o === undefined) return {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const tags = Object.keys(o);
  if (tags.length > PROJ_UI_MAX_TAGS) return null;
  const out = {};
  for (const tag of tags) {
    const arr = o[tag];
    if (!Array.isArray(arr) || arr.length > UNSORTED_RULES_MAX) return null;
    if (!TODO_TAG_RE.test(tag)) continue;
    const rules = [];
    for (const r of arr) {
      if (!r || typeof r !== 'object' || Array.isArray(r) || !validDay(r.at)) continue;
      if (r.into !== undefined && !(isProjectKey(r.into) && r.into.startsWith(tag + '/'))) continue;
      if (rules.length && r.at <= rules[rules.length - 1].at) continue; // at 은 엄격히 오름차순
      rules.push(r.into !== undefined ? { at: r.at, into: r.into } : { at: r.at });
    }
    if (rules.length) out[tag] = rules;
  }
  return out;
}
// 정리 규칙 하나를 더한 새 ui(순수). 같은 날 규칙이 이미 있으면 바꾼다. 상한을 넘으면 null
function uiWithUnsorted(ui, tag, today, into) {
  const u = ui && typeof ui === 'object' ? ui : defaultProjectUi();
  const cur = u.unsorted && hasOwn(u.unsorted, tag) && Array.isArray(u.unsorted[tag]) ? u.unsorted[tag].filter((r) => r.at < today) : [];
  const rules = [...cur, into ? { at: today, into } : { at: today }];
  if (rules.length > UNSORTED_RULES_MAX) return null;
  if (!(u.unsorted && hasOwn(u.unsorted, tag)) && Object.keys(u.unsorted || {}).length >= PROJ_UI_MAX_TAGS) return null; // 넘으면 다음 읽기에서 화면 설정 전체가 손상으로 치워진다
  return { ...u, unsorted: { ...(u.unsorted || {}), [tag]: rules } };
}
function parseProjectUi(res) {
  if (!res || res.truncated || typeof res.text !== 'string') return null;
  try { return validateProjectUi(JSON.parse(res.text)); } catch { return null; }
}
// readStateFile 과 같다(ok 가 아니면 data 는 기본값)
function readProjectUiFile(file) { const r = readStateFile(file, PROJ_UI_MAX_BYTES, parseProjectUi); return { status: r.status, data: r.data || defaultProjectUi() }; }
function projectUiFits(ui) { return Buffer.byteLength(JSON.stringify(ui, null, 2) + '\n', 'utf8') <= PROJ_UI_MAX_BYTES; }
// 요약 목록(buildProjects 결과)에 없는 태그·키를 걸러 낸다. 빈 순서 목록은 지운다.
function pruneProjectUi(ui, list) {
  const v = validateProjectUi(ui) || defaultProjectUi();
  const l = Array.isArray(list) ? list : [];
  if (!l.some((x) => x && x.kind === 'project')) return v; // 레지스트리가 비었거나 못 읽은 순간이면 저장해 둔 순서·접힘을 지우지 않는다(검증만 한다)
  const tags = new Set(l.filter((x) => x.kind === 'project').map((x) => x.tag)); const keys = new Set(l.filter((x) => x.kind === 'project').map((x) => x.key));
  const projOrder = {};
  for (const tag of Object.keys(v.projOrder)) {
    const ks = v.projOrder[tag].filter((k) => keys.has(k));
    if (tags.has(tag) && ks.length) projOrder[tag] = ks;
  }
  return { catOrder: v.catOrder.filter((t) => tags.has(t)), projOrder, collapsed: v.collapsed.filter((t) => tags.has(t)), ...(v.wsCollapsed ? { wsCollapsed: v.wsCollapsed } : {}), ...(v.unsorted ? { unsorted: v.unsorted } : {}), ...(v.entrySort ? { entrySort: v.entrySort } : {}) }; // 정리 규칙은 목록과 대조하지 않는다(정리한 묶음은 목록에서 사라지므로)
}
// 검증을 통과한 값과 완전히 같을 때만 쓴다(고쳐진 값이 있으면 거부). data 폴더가 링크면 writeJsonAtomic 이 거부한다.
function saveProjectUi(file, ui) {
  const v = validateProjectUi(ui);
  if (!v || Object.keys(ui).length !== 3 + (v.wsCollapsed ? 1 : 0) + (v.unsorted ? 1 : 0) + (v.entrySort ? 1 : 0) || JSON.stringify(v) !== JSON.stringify({ catOrder: ui.catOrder, projOrder: ui.projOrder, collapsed: ui.collapsed, ...(v.wsCollapsed ? { wsCollapsed: ui.wsCollapsed } : {}), ...(v.unsorted ? { unsorted: ui.unsorted } : {}), ...(v.entrySort ? { entrySort: ui.entrySort } : {}) })) return false;
  if (!projectUiFits(v)) return false;
  return writeJsonAtomic(file, v, 'project-ui');
}
// 순서 적용: order 에 있는 알려진 id(중복 무시)를 그 순서대로 앞에, 나머지는 원래 순서로 뒤에
function applyOrder(items, order, keyOf) {
  const by = new Map(items.map((it) => [keyOf(it), it]));
  const out = []; const used = new Set();
  for (const k of Array.isArray(order) ? order : []) if (typeof k === 'string' && by.has(k) && !used.has(k)) { used.add(k); out.push(by.get(k)); }
  for (const it of items) if (!used.has(keyOf(it))) out.push(it);
  return out;
}
// 묶음(카테고리 배열)에 사용자 순서를 적용: 카테고리 순서, 카테고리 안 프로젝트 순서.
function applyProjectUi(groups, ui) {
  const u = ui && typeof ui === 'object' ? ui : defaultProjectUi();
  const po = u.projOrder && typeof u.projOrder === 'object' ? u.projOrder : {};
  return applyOrder(groups, u.catOrder, (g) => g.tag).map((g) => ({ tag: g.tag, items: applyOrder(g.items, hasOwn(po, g.tag) ? po[g.tag] : [], (it) => it.key) }));
}
// ids 에서 id 를 beforeId 앞(null 이면 맨 끝)으로 옮긴 새 배열. id 가 없거나 beforeId 가 없거나(null 아님) 자기 자신이면 null.
function moveInOrder(ids, id, beforeId) {
  if (!Array.isArray(ids) || !ids.includes(id)) return null;
  if (beforeId !== null && (beforeId === id || !ids.includes(beforeId))) return null;
  const rest = ids.filter((x) => x !== id);
  const at = beforeId === null ? rest.length : rest.indexOf(beforeId);
  rest.splice(at, 0, id);
  return rest;
}

// ---- ⌘숫자: 왼쪽 패널에 보이는 순서(작업 공간 먼저, 이어서 보이는 프로젝트 줄) ----
const GOTO_MAX = 9;
// 접히지 않은 카테고리 안 줄의 키(화면 순서). openGroups: groupProjects().open, collapsed: 접힌 태그 배열
function visibleProjectKeys(openGroups, collapsed) {
  const closed = new Set(Array.isArray(collapsed) ? collapsed : []);
  const out = [];
  for (const g of Array.isArray(openGroups) ? openGroups : []) {
    if (!g || closed.has(g.tag)) continue;
    for (const it of Array.isArray(g.items) ? g.items : []) if (it && typeof it.key === 'string') out.push(it.key);
  }
  return out;
}
// -> 번호(0 부터; ⌘1 = 0)별 { kind: 'workspace'|'project', id }, 최대 9개. main(메뉴)과 렌더러(힌트)가 같은 함수를 쓴다.
function numberTargets(wsIds, projectKeys, max = GOTO_MAX) {
  const out = [];
  for (const id of Array.isArray(wsIds) ? wsIds : []) { if (out.length >= max) break; if (typeof id === 'string') out.push({ kind: 'workspace', id }); }
  for (const id of Array.isArray(projectKeys) ? projectKeys : []) { if (out.length >= max) break; if (typeof id === 'string') out.push({ kind: 'project', id }); }
  return out;
}

// 합치기 가능 여부(렌더러가 보낸 키는 main 의 요약 목록과 대조한 뒤 이 함수로 한 번 더 본다)
function canMerge(list, key, into) {
  const a = (list || []).find((x) => x.key === key); const b = (list || []).find((x) => x.key === into);
  return !!a && !!b && a.kind === 'project' && b.kind === 'project' && key !== into && a.status === 'open' && b.status === 'open' && a.tag === b.tag && (a.space || 'me') === (b.space || 'me'); // 칸이 다른 둘은 합치지 않는다
}
// ---- 마루에게 분류 맡기기: 앱이 분류 안 된 기록 목록(스냅샷)을 파일로 넘기고, 마루가 쓴 답 파일을 앱이 검증해 entrySort 에 넣는다 ----
const SORT_SNAP_MAX = 100; // 한 묶음에 넘기는 기록·할 일 수(최근 것부터). 300건은 맥에서 4분 가까이 걸려 실행 제한에 걸렸다
const SORT_ANSWER_MAX_BYTES = 64 * 1024;
// -> { items: [{ id, day, kind, tag, text }], projects: [{ key, tag, title }], left }. 태그만 있고 아직 분류 안 된 기록과 할 일, 같은 카테고리의 열린 프로젝트(그 카테고리에 기록이 있는 것만)
// skip: 이번 실행에서 이미 넘긴 id(답을 받지 못한 것이 다음 묶음에 다시 들어가 같은 것만 되풀이하지 않게). left: 상한에 걸려 이번 묶음에 못 넣은 수
function unsortedSnapshot({ registry, entries, state, todos, sorted, picks, list, skip }) {
  const ownerOf = makeOwnerOf(registry, state, sorted, picks);
  const items = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    const id = entryId(e);
    if (e && e.tag && ownerOf(e.tag, e.slug, e.day, id) === e.tag) items.push({ id, day: e.day, kind: e.kind, tag: e.tag, text: e.text });
  }
  for (const t of Array.isArray(todos) ? todos : []) {
    const id = todoId(t); const sl = t.project && t.project.startsWith(t.tag + '/') ? t.project.slice(t.tag.length + 1) : null;
    if (t && t.tag && ownerOf(t.tag, sl, null, id) === t.tag) items.push({ id, day: '', kind: 'open-task', tag: t.tag, text: t.title });
  }
  items.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)); // 할 일(날짜 없음)은 뒤
  const seen = new Set(skip instanceof Set ? skip : []); const all = items.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))); const uniq = all.slice(0, SORT_SNAP_MAX);
  const tags = new Set(uniq.map((x) => x.tag));
  const projects = (Array.isArray(list) ? list : []).filter((x) => x.kind === 'project' && x.status === 'open' && tags.has(x.tag)).map((x) => ({ key: x.key, tag: x.tag, title: x.title }));
  return { items: uniq, projects, left: all.length - uniq.length };
}
// 답 파일: 한 줄에 `<id>|<태그/슬러그>` 또는 `<id>|-`(목록에서 뺌). # 로 시작하는 줄과 빈 줄은 건너뛴다. 형식이 틀린 줄은 센다
function parseSortAnswer(text) {
  const out = []; let bad = 0;
  if (typeof text !== 'string') return { picks: out, bad: 0 };
  for (const raw of text.split('\n')) {
    const l = raw.replace(/\r$/, '').trim();
    if (!l || l.startsWith('#')) continue;
    const m = /^(j[0-9a-f]{12})\s*\|\s*(-|[^|\s]+)$/.exec(l);
    if (!m || (m[2] !== '-' && !isProjectKey(m[2]))) { bad++; continue; }
    out.push({ id: m[1], to: m[2] === '-' ? '' : m[2] });
  }
  return { picks: out, bad };
}
// 뒤에서 도는 분류(화면 없는 claude -p)에 줄 글: 방법 문서 + 목록(JSON). 목록 안의 `<` 는 이스케이프해 끝 표지를 흉내 내지 못하게 한다
function buildSortPrompt(instructions, snap) {
  const body = JSON.stringify({ items: snap && Array.isArray(snap.items) ? snap.items : [], projects: snap && Array.isArray(snap.projects) ? snap.projects : [] }).replace(/</g, '\\u003c');
  return `${String(instructions || '').trim()}\n\n<snapshot>\n${body}\n</snapshot>\n`;
}
const SORT_NEW_MAX = 12; // 한 묶음에서 새로 등록하는 프로젝트 상한(카테고리마다 「기타」가 하나씩 생길 수 있다)
// 뒤에서 도는 분류의 출력: `<id>|…` 줄은 답 글로 모으고, `+|<태그>|<슬러그>|<제목>` 줄은 새 프로젝트 요청으로 뽑는다(형식이 틀리면 버린다, SORT_NEW_MAX 개까지).
// 코드 울타리(```)와 그 밖의 줄은 버린다. tags: 목록에 있는 카테고리. 새 프로젝트는 그 카테고리이고 그 키를 쓰는 항목 줄이 있을 때만 남긴다(글에 섞인 문장이 아무 프로젝트나 만들게 하지 않는다).
// -> { answer, adds: [{ tag, slug, title }] }
function parseSortOutput(text, tags) {
  const lines = []; const adds = []; const seen = new Set();
  for (const raw of String(typeof text === 'string' ? text : '').split('\n')) {
    const l = raw.replace(/\r$/, '').trim();
    if (/^j[0-9a-f]{12}\s*\|/.test(l)) { lines.push(l); continue; }
    const m = /^\+\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*$/.exec(l);
    if (!m || adds.length >= SORT_NEW_MAX) continue;
    const [, tag, slug, title] = m;
    if (!isProjectKey(`${tag}/${slug}`) || seen.has(`${tag}/${slug}`) || title.length > 40 || [tag, slug, title].some((x) => x.startsWith('-'))) continue;
    seen.add(`${tag}/${slug}`); adds.push({ tag, slug, title });
  }
  const used = new Set(lines.map((l) => l.split('|')[1].trim()));
  const okTag = tags instanceof Set ? (t) => tags.has(t) : () => true;
  return { answer: lines.join('\n'), adds: adds.filter((a) => okTag(a.tag) && used.has(`${a.tag}/${a.slug}`)) };
}
// 답을 스냅샷·지금 목록과 대조해 ui.entrySort 에 넣는다(순수). 스냅샷에 없는 id, 다른 카테고리, 열려 있지 않거나 등록되지 않은 프로젝트는 건너뛴다.
// -> { ui, moved, hidden, skipped } | null(상한 초과)
function applySortAnswer(ui, answer, snap, list) {
  const u = ui && typeof ui === 'object' ? ui : defaultProjectUi();
  const byId = new Map((snap && Array.isArray(snap.items) ? snap.items : []).map((x) => [x.id, x]));
  const open = new Map((Array.isArray(list) ? list : []).filter((x) => x.kind === 'project' && x.status === 'open').map((x) => [x.key, x]));
  const es = { ...(u.entrySort || {}) };
  let moved = 0; let hidden = 0; let skipped = answer && answer.bad | 0;
  const done = new Set();
  for (const p of answer && Array.isArray(answer.picks) ? answer.picks : []) {
    const it = byId.get(p.id);
    if (!it || done.has(p.id)) { skipped++; continue; }
    if (p.to && !(open.has(p.to) && open.get(p.to).tag === it.tag)) { skipped++; continue; }
    es[p.id] = p.to; done.add(p.id);
    if (p.to) moved++; else hidden++;
  }
  if (Object.keys(es).length > ENTRY_SORT_MAX) return null;
  return { ui: { ...u, ...(Object.keys(es).length ? { entrySort: es } : {}) }, moved, hidden, skipped };
}
// 분류 안 된 작업 묶음(key = 태그)을 옮길 수 있는 프로젝트인가: 같은 카테고리의 열린 프로젝트만(R11: 카테고리를 넘지 않는다)
function canSortInto(list, key, into) {
  const a = (list || []).find((x) => x.key === key); const b = (list || []).find((x) => x.key === into);
  return !!a && !!b && a.kind === 'unclassified' && b.kind === 'project' && b.status === 'open' && a.tag === b.tag;
}
// 상태 갱신(순수): 새 객체를 돌려준다. 항목이 400개를 넘게 되면 null.
function stateWithStatus(state, key, status, today) {
  const cur = state[key] || {};
  const e = { ...cur, status };
  if (status === 'done') e.doneAt = today; else delete e.doneAt;
  const next = { ...state, [key]: e };
  return Object.keys(next).length > PROJ_STATE_MAX_ENTRIES ? null : next;
}
function stateWithTitle(state, key, title) {
  const t = cleanProjectTitle(title);
  if (!t) return null;
  const next = { ...state, [key]: { status: 'open', ...(state[key] || {}), title: t } };
  return Object.keys(next).length > PROJ_STATE_MAX_ENTRIES ? null : next;
}
function stateWithMerge(state, key, into) {
  const next = {};
  for (const [k, e] of Object.entries(state)) next[k] = e && e.mergedInto === key ? { ...e, mergedInto: into } : e; // key 에 합쳐져 있던 것들도 into 로 옮긴다
  next[key] = { status: 'open', ...(state[key] || {}), mergedInto: into };
  delete next[key].doneAt;
  return Object.keys(next).length > PROJ_STATE_MAX_ENTRIES ? null : next;
}

// 시간 제한 캐시(순수): get() 은 ttlMs 안이면 저장한 값을, 아니면 load() 를 다시 불러 돌려준다. now: () => ms
function ttlCache(ttlMs, load, now = Date.now) {
  let value; let at = null;
  return {
    get() { const t = now(); if (at === null || !(t - at <= ttlMs)) { value = load(); at = t; } return value; },
    reset() { at = null; value = undefined; },
  };
}

// 기억 파일 한 줄의 길이 상한. 모든 정규식·문자열 처리 전에 먼저 자른다(공백만 수만 개인 줄에서 정규식이 느려지는 것을 막는다).
const MEM_LINE_MAX = 4096;
const memCapLine = (l) => (l.length > MEM_LINE_MAX ? l.slice(0, MEM_LINE_MAX) : l);
// 파일 이름 규칙(새 읽기와 옛 읽기가 같이 쓴다): 소문자·숫자로 시작, 소문자·숫자·_·-, 최대 80자 + .md
const MEM_FILE_RE = /^[a-z0-9][a-z0-9_-]{0,79}\.md$/;
// YAML 블록 스칼라 표시(> | >- |+ >2 ...): 값이 아니라 표지이므로 빈 값으로 본다
const isBlockScalar = (v) => /^[>|][-+0-9]{0,2}$/.test(v);
// 'key: 값' 한 줄에서 값(앞뒤 공백 제거, 블록 스칼라 표지는 빈 값). key 가 다르면 null. 정규식 없이 선형으로 읽는다.
function memKeyValue(l, key, allowIndent) {
  const s = allowIndent ? l.trimStart() : l;
  if (!s.startsWith(key + ':')) return null;
  const v = s.slice(key.length + 1).trim();
  return isBlockScalar(v) ? '' : v;
}
// 한 줄 목록 '[a, b]' 의 안쪽. 대괄호로 감싼 값이 아니면 null
function memInlineList(v) { return v.length >= 2 && v[0] === '[' && v[v.length - 1] === ']' ? v.slice(1, -1) : null; }

// 기억 frontmatter(앞부분만) -> { name, description, tags } | null. 이름은 필수.
function parseMemoryMeta(text) {
  if (typeof text !== 'string') return null;
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  if (lines[0] !== '---') return null;
  let name = ''; let desc = ''; let tags = [];
  const titles = { ko: '', en: '' }; const descs = { ko: '', en: '' }; // 화면용 표시 문구(첫 비어 있지 않은 값)
  for (let i = 1; i < lines.length; i++) {
    const l = memCapLine(lines[i]);
    if (l.trimEnd() === '---') break;
    let v;
    if ((v = memKeyValue(l, 'name', false)) !== null) { if (v) name = v; }
    else if ((v = memKeyValue(l, 'description', false)) !== null) { if (v) desc = v; }
    else if ((v = memKeyValue(l, 'title_ko', true)) !== null) { if (!titles.ko) titles.ko = v; }
    else if ((v = memKeyValue(l, 'title_en', true)) !== null) { if (!titles.en) titles.en = v; }
    else if ((v = memKeyValue(l, 'description_ko', true)) !== null) { if (!descs.ko) descs.ko = v; }
    else if ((v = memKeyValue(l, 'description_en', true)) !== null) { if (!descs.en) descs.en = v; }
    else if (/^[ \t]/.test(l) && (v = memKeyValue(l, 'tags', true)) !== null) {
      const inner = memInlineList(v);
      if (inner !== null) tags = inner.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter((x) => TODO_TAG_RE.test(x)).slice(0, 4);
    }
  }
  const clean = (s, max) => [...neutralizeBody(s)].slice(0, max).join('');
  name = clean(name, MEM_NAME_MAX);
  if (!name) return null;
  const cl = (x, max) => clean(memvUnquote(x), max);
  return { name, description: clean(desc, MEM_DESC_MAX), tags, titles: { ko: cl(titles.ko, MEMV_TITLE_MAX), en: cl(titles.en, MEMV_TITLE_MAX) }, descs: { ko: cl(descs.ko, MEM_DESC_MAX), en: cl(descs.en, MEM_DESC_MAX) } };
}
// 같은 태그(대표·보조 모두)를 가진 기억 최대 12개(이름순). 읽기 전용 표시용.
function relatedMemories(metas, tag, max = PROJ_MEM_MAX) {
  if (typeof tag !== 'string' || !tag) return [];
  const t = tag.toLowerCase();
  return (Array.isArray(metas) ? metas : []).filter((m) => m && m.tags.some((x) => x.toLowerCase() === t))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).slice(0, max)
    .map((m) => ({ name: m.name, description: m.description, titles: m.titles || { ko: '', en: '' }, descs: m.descs || { ko: '', en: '' } })); // 화면이 언어에 맞춰 고른다(memoryDisplay)
}
// 기억 폴더를 읽어도 되는가(동기): 폴더도, 그 바로 위 프로젝트 폴더도 심볼릭 링크가 아니어야 한다.
function memDirSafeSync(memDir) {
  const fs = require('fs'); const path = require('path');
  try {
    const st = fs.lstatSync(memDir); if (!st.isDirectory() || st.isSymbolicLink()) return false;
    return !fs.lstatSync(path.dirname(memDir)).isSymbolicLink();
  } catch { return false; }
}
// <기억 폴더>/*.md(MEMORY.md 제외) 의 frontmatter 읽기(Node 전용). 일반 파일만(하드링크 제외), 앞 8KB 만, 최대 500개.
function readMemoryMetas(memDir) {
  const fs = require('fs'); const path = require('path');
  if (!memDirSafeSync(memDir)) return [];
  let names = [];
  try { names = fs.readdirSync(memDir); } catch { return []; }
  const out = [];
  for (const n of names.sort()) {
    if (out.length >= MEM_FILES_MAX) break;
    if (!MEM_FILE_RE.test(n) || n === 'MEMORY.md') continue;
    const p = path.join(memDir, n);
    try { if (fs.lstatSync(p).nlink !== 1) continue; } catch { continue; }
    const r = readRegular(p, MEM_HEAD_BYTES, false);
    const m = r ? parseMemoryMeta(r.text) : null;
    if (m) out.push(m);
  }
  return out;
}

// ---- 기억 보기(읽기 전용): 기억 파일 전체 읽기·링크 해석·그래프·배치·검색 ----
// 기억 파일의 이름·본문은 LLM 이 쓴 신뢰할 수 없는 글이다. 여기서 제어·bidi 문자를 걷고 길이를 자르며, 화면은 textContent 로만 그린다.
const MEMV_FILES_MAX = 500; // 읽을 파일 수 상한
const MEMV_FILE_MAX_BYTES = 64 * 1024; // 파일 하나 상한(넘으면 건너뜀)
const MEMV_TOTAL_MAX_BYTES = 2 * 1024 * 1024; // 읽은 바이트 합 상한
const MEMV_NAME_MAX = 80;
const MEMV_DESC_MAX = 240;
const MEMV_TITLE_MAX = 60; // 화면용 제목(권장 40자, 넘게 와도 이만큼까지만 쓴다)
const MEMV_BODY_MAX = 6000; // 화면·검색에 쓰는 본문 글자 수(코드포인트)
const MEMV_BODY_LINES_MAX = 300;
const MEMV_LINKS_MAX = 40; // 파일 하나가 가리킬 수 있는 [[링크]] 수
const MEMV_TAGS_MAX = 6;
const MEMV_TYPES = ['user', 'feedback', 'project', 'reference'];
const MEMV_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/; // MEM_FILE_RE(.md 앞부분)와 같은 규칙
const MEMV_DIR_SCAN_MAX = 5000; // 폴더에서 훑는 항목 수 상한(넘으면 더 읽지 않고 건너뜀으로 센다)
const MEMV_CACHE_TTL_MS = 20000; // main 의 목록 캐시 유효 시간
const MEMV_TAG_RE = /^[0-9A-Za-z가-힣_-]{1,24}$/;
const MEMV_TAG_EDGE_MEMBERS_MAX = 8; // 이보다 많은 기억이 가진 태그는 '같은 태그' 선을 긋지 않는다(헤어볼 방지)
const MEMV_EDGES_MAX = 1200; // 그래프 전체 선 상한(링크 선 먼저)
const MEMV_TAG_EDGES_MAX = 500;
const MEMV_QUERY_MAX = 100;

const memvCut = (s, max) => [...s].slice(0, max).join('');
// 한 줄 글: 탭은 공백으로, 나머지 제어·bidi·보이지 않는 문자는 지우고 공백을 접는다
function memvLine(s, max) {
  if (typeof s !== 'string') return '';
  return memvCut(s.replace(/\t/g, ' ').replace(BAD_CHARS_G, '').replace(/\s+/g, ' ').trim(), max);
}
// 본문: 줄바꿈은 살리고 줄마다 같은 규칙으로 걷는다
function memvBody(s) {
  if (typeof s !== 'string') return '';
  const lines = s.replace(/\r\n?/g, '\n').split('\n').slice(0, MEMV_BODY_LINES_MAX).map((l) => memCapLine(l).replace(/\t/g, '  ').replace(BAD_CHARS_G, '').trimEnd());
  return memvCut(lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), MEMV_BODY_MAX);
}
function memvUnquote(v) {
  let s = v.trim();
  const m = /^(["'])([\s\S]*)\1$/.exec(s);
  if (m) s = m[1] === '"' ? m[2].replace(/\\(["\\])/g, '$1') : m[2].replace(/''/g, "'");
  return s;
}
// OKF 머리말 키(scripts/memmeta.py 와 같은 규칙). 틀린 값은 빈 값이고 앱은 실패하지 않는다.
const OKF_SRC_RE = /^(?:git|pr|notion|jira|journal|session|file|url|user):[^\s,[\]]{1,160}$/;
const OKF_GEN_RE = /^(reflect|dream|session)@(\d{4}-\d{2}-\d{2})$/;
const OKF_VER_RE = /^(user|check)@(\d{4}-\d{2}-\d{2})$/;
const OKF_SOURCES_MAX = 5;
// 한 줄 목록 값 -> 항목 배열. 1~5개이고 모두 맞아야 한다(하나라도 틀리면 목록 전체가 빈 값: memmeta.py check 와 같다)
function okfSources(v) {
  const inner = memInlineList(v);
  if (inner === null || !inner.trim()) return [];
  const items = inner.split(',').map((x) => memvUnquote(x));
  if (items.length < 1 || items.length > OKF_SOURCES_MAX) return [];
  // 화면은 무해화한 글자를 보인다. 무해화로 바뀌는 항목(bidi·제어·보이지 않는 문자·특수 공백)은 보이는 주소와 여는 주소가 달라지므로 먼저 버린다
  const kept = items.filter((s) => memvLine(s, 200) === s);
  return kept.every((s) => OKF_SRC_RE.test(s)) ? kept : [];
}
// 기억 파일 한 개의 원문 -> { slug, name, description, type, tags, body, links, modified, okf } | null
// frontmatter 가 없거나 닫히지 않으면 기억이 아닌 것으로 본다. 이름이 없으면 slug 를 쓴다. links 는 본문 [[slug]] 의 원문(중복 제거·상한, 해석은 buildMemoryModel).
function parseMemoryFile(text, slug, modifiedMs) {
  if (typeof text !== 'string' || typeof slug !== 'string' || !MEMV_SLUG_RE.test(slug)) return null;
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/).map(memCapLine); // 줄 단위로 먼저 자른다(CRLF·단독 CR 모두 줄바꿈)
  if (lines[0] !== '---') return null;
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trimEnd() === '---') { end = i; break; }
  if (end < 0) return null;
  let name = ''; let desc = ''; let type = ''; let tags = []; let inTags = false;
  const okf = { sources: [], generated: '', verified: '', status: '', staleAfter: '' }; const okfSeen = {}; const okfDup = new Set(); // 같은 키가 두 번이면 형식 오류라 빈 값(memmeta.py check 와 같다)
  // OKF 키는 최상위 metadata: 블록 안, 정확히 2칸 들여쓴 줄만 읽는다(memmeta.py 와 같다). 블록은 다음 들여쓰지 않은 줄에서 끝난다
  let mStart = -1; let mEnd = end;
  for (let i = 1; i < end; i++) {
    if (mStart < 0) { if (/^metadata:[ \t]*$/.test(lines[i])) mStart = i + 1; }
    else if (lines[i].trim() && !/^[ \t]/.test(lines[i])) { mEnd = i; break; }
  }
  const okfLine = (i) => mStart >= 0 && i >= mStart && i < mEnd && /^ {2}\S/.test(lines[i]);
  const okfOnce = (k) => { if (okfSeen[k]) { okfDup.add(k); return false; } okfSeen[k] = true; return true; };
  const titles = { ko: '', en: '' }; const descs = { ko: '', en: '' }; // metadata 아래의 화면용 표시 문구(없어도 된다)
  for (let i = 1; i < end; i++) {
    const l = lines[i]; let v;
    if (inTags) {
      const ts = l.trimStart();
      if (ts[0] === '-' && (ts[1] === ' ' || ts[1] === '\t') && ts.slice(2).trim()) { tags.push(memvUnquote(ts.slice(2).trim())); continue; }
      inTags = false;
    }
    if ((v = memKeyValue(l, 'name', false)) !== null) { if (v) name = memvUnquote(v); }
    else if ((v = memKeyValue(l, 'description', false)) !== null) desc = memvUnquote(v);
    else if ((v = memKeyValue(l, 'title_ko', true)) !== null) { if (!titles.ko) titles.ko = memvLine(memvUnquote(v), MEMV_TITLE_MAX); } // 같은 키가 또 나오면 비어 있지 않은 첫 값(scripts/maru_ui.py 와 같다)
    else if ((v = memKeyValue(l, 'title_en', true)) !== null) { if (!titles.en) titles.en = memvLine(memvUnquote(v), MEMV_TITLE_MAX); }
    else if ((v = memKeyValue(l, 'description_ko', true)) !== null) { if (!descs.ko) descs.ko = memvLine(memvUnquote(v), MEMV_DESC_MAX); }
    else if ((v = memKeyValue(l, 'description_en', true)) !== null) { if (!descs.en) descs.en = memvLine(memvUnquote(v), MEMV_DESC_MAX); }
    else if ((v = memKeyValue(l, 'type', true)) !== null) { const w = memvUnquote(v).toLowerCase(); if (MEMV_TYPES.includes(w)) type = w; }
    else if ((v = memKeyValue(l, 'tags', true)) !== null) {
      const inner = memInlineList(v);
      if (inner !== null) tags = tags.concat(inner.split(',').map((x) => memvUnquote(x)));
      else if (v === '' && !isBlockScalar(l.trimStart().slice(5).trim())) inTags = true;
    }
    else if (okfLine(i) && (v = memKeyValue(l, 'sources', true)) !== null) { if (okfOnce('sources')) okf.sources = okfSources(v); }
    else if (okfLine(i) && (v = memKeyValue(l, 'generated', true)) !== null) { if (okfOnce('generated')) { const w = memvUnquote(v); const g = OKF_GEN_RE.exec(w); if (g && validDay(g[2])) okf.generated = w; } }
    else if (okfLine(i) && (v = memKeyValue(l, 'verified', true)) !== null) { if (okfOnce('verified')) { const w = memvUnquote(v); const g = OKF_VER_RE.exec(w); if (g && validDay(g[2])) okf.verified = w; } }
    else if (okfLine(i) && (v = memKeyValue(l, 'status', true)) !== null) { if (okfOnce('status')) { const w = memvUnquote(v); if (w === 'stable' || w === 'deprecated') okf.status = w; } }
    else if (okfLine(i) && (v = memKeyValue(l, 'stale_after', true)) !== null) { if (okfOnce('staleAfter')) { const w = memvUnquote(v); if (validDay(w)) okf.staleAfter = w; } }
  }
  for (const k of okfDup) okf[k] = k === 'sources' ? [] : '';
  const seen = new Set(); const cleanTags = [];
  for (const t of tags) {
    const c = memvLine(t, 40);
    if (MEMV_TAG_RE.test(c) && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); cleanTags.push(c); }
    if (cleanTags.length >= MEMV_TAGS_MAX) break;
  }
  const raw = lines.slice(end + 1, end + 1 + MEMV_BODY_LINES_MAX * 4).join('\n');
  const links = [];
  for (const m of raw.matchAll(/\[\[([^\[\]\n|#]{1,80}?)\s*(?:[|#][^\[\]\n]*)?\]\]/g)) {
    const t = m[1].trim().toLowerCase();
    if (t && !links.includes(t)) links.push(t);
    if (links.length >= MEMV_LINKS_MAX) break;
  }
  const mod = Number.isFinite(modifiedMs) && modifiedMs > 0 ? Math.floor(modifiedMs) : 0;
  return { slug, name: memvLine(name, MEMV_NAME_MAX) || slug, description: memvLine(desc, MEMV_DESC_MAX), titles, descs, type: type || 'reference', tags: cleanTags, body: memvBody(raw), links, modified: mod, okf };
}

// ---- 칸(space): 개인 `me` 와 회사 `company/<slug>` (계약: two-accounts/contract.md) ----
// @MX:ANCHOR [shell-spaces] 칸 판정과 세션 환경(순수): 회사 칸 세션에는 개인 경로를 넘기지 않고, 회사를 못 찾으면 개인 계정으로 띄우지 않는다
// @MX:SPEC docs/specs/spaces.md
// @MX:WARN 회사 칸 환경에 개인 경로(개인 CLAUDE_CONFIG_DIR·MARU_HOME/data)가 들어가지 않게 한다
// @MX:REASON 회사 계정 세션이 개인 기억·로그인 정보를 읽거나 쓰면 계정 분리가 깨진다
const COMPANY_SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const COMPANY_MAX = 20;
const COMPANY_STATES = ['pending', 'active', 'archived'];
function validCompanySlug(s) { return typeof s === 'string' && COMPANY_SLUG_RE.test(s); }
// 회사 이름 -> slug 제안(영소문자·숫자·하이픈). 영문이 없으면 빈 문자열(사용자가 직접 적는다)
function suggestCompanySlug(name) {
  if (typeof name !== 'string') return '';
  let s = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!s) return '';
  if (!/^[a-z]/.test(s)) s = 'co-' + s;
  s = s.slice(0, 32).replace(/-+$/, '');
  return validCompanySlug(s) ? s : '';
}
function validSpace(s) { return s === 'me' || (typeof s === 'string' && s.startsWith('company/') && validCompanySlug(s.slice(8))); }
// scripts/lib.sh maru_slug 와 같은 규칙: (실제 경로의) 영숫자가 아닌 글자를 -
function maruSlug(realPath) { return typeof realPath === 'string' ? realPath.replace(/[^A-Za-z0-9]/g, '-') : ''; }
const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
// 회사 칸 경로. root: 회사 뿌리(절대), maruHomeReal: MARU_HOME 의 realpath. 틀리면 null
// 회사 data 에서 온 요청을 받아도 되나(순수): 보낸 작업 공간(fromSpace)이 그 회사 칸이고, 대상 작업 공간(toSpace, 없으면 null)도 같은 칸일 때만.
// 다른 칸의 작업 공간 id 를 쓴 요청은 버린다
function companyRequestOk(itemSpace, fromSpace, toSpace) {
  if (typeof itemSpace !== 'string' || !itemSpace.startsWith('company/') || !validSpace(itemSpace)) return false;
  if (fromSpace !== itemSpace) return false;
  return toSpace == null || toSpace === itemSpace;
}
function spacePaths({ root, slug, maruHomeReal } = {}) {
  if (typeof root !== 'string' || !root.startsWith('/') || !validCompanySlug(slug) || typeof maruHomeReal !== 'string' || !maruHomeReal.startsWith('/')) return null;
  const base = trimSlash(root) + '/' + slug;
  const claude = base + '/claude';
  return { base, claude, data: base + '/data', mem: claude + '/projects/' + maruSlug(maruHomeReal) + '/memory' };
}
const cleanSpaceName = (n, slug) => { const t = typeof n === 'string' ? [...n.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, 40).join('').trim() : ''; return t || slug; };
// spaces.json 본문 -> 정리된 객체. 모르는 값은 버린다. 못 읽으면 null
function parseSpaces(text) {
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  const companies = []; const seen = new Set();
  for (const c of Array.isArray(o.companies) ? o.companies : []) {
    if (companies.length >= COMPANY_MAX || !c || typeof c !== 'object' || !validCompanySlug(c.slug) || seen.has(c.slug) || !COMPANY_STATES.includes(c.state)) continue;
    seen.add(c.slug);
    const created = typeof c.created === 'string' && c.created.length <= 40 && !Number.isNaN(Date.parse(c.created)) ? c.created : '';
    companies.push({ slug: c.slug, name: cleanSpaceName(c.name, c.slug), state: c.state, created });
  }
  const last = validSpace(o.last) && (o.last === 'me' || companies.some((c) => 'company/' + c.slug === o.last && c.state === 'active')) ? o.last : 'me';
  const out = { v: 1, asked: o.asked === true, last, companies };
  const lists = normalizeSpaceLists(o.lists, companies.map((c) => c.slug));
  if (Object.keys(lists.calendar).length || Object.keys(lists.reminders).length) out.lists = lists; // 정한 것이 없으면 키를 두지 않는다(기본은 모두 개인)
  return out;
}
// ---- 칸별 목록: 맥 캘린더·미리 알림 목록마다 칸을 정한다. 정하지 않은 목록은 개인 ----
const LIST_KINDS = ['calendar', 'reminders'];
const LIST_NAME_MAX = 80;
const LISTS_MAX = 200;
function cleanListName(n) {
  if (typeof n !== 'string') return '';
  return [...n.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, LIST_NAME_MAX).join('').trim();
}
// raw: { calendar:{ "<목록 이름>": "company/<slug>" }, reminders:{…} }. slugs: 있는 회사 slug 들(없는 회사·개인(me)·잘못된 값은 버린다 = 개인)
function normalizeSpaceLists(raw, slugs) {
  const out = { calendar: {}, reminders: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const ok = new Set(Array.isArray(slugs) ? slugs.filter((s) => typeof s === 'string') : []);
  for (const kind of LIST_KINDS) {
    const src = raw[kind];
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    let n = 0;
    for (const k of Object.keys(src)) {
      const name = cleanListName(k);
      const v = src[k];
      if (!name || name === '__proto__' || n >= LISTS_MAX || typeof v !== 'string' || !validSpace(v) || v === 'me' || !ok.has(v.slice(8))) continue;
      out[kind][name] = v; n++;
    }
  }
  return out;
}
// 목록 하나의 칸. 정하지 않았거나 모르면 'me'
function spaceListOwner(lists, kind, name) {
  const m = lists && LIST_KINDS.includes(kind) && lists[kind] && typeof lists[kind] === 'object' ? lists[kind] : null;
  const n = cleanListName(name);
  return m && n && hasOwn(m, n) && typeof m[n] === 'string' && validSpace(m[n]) ? m[n] : 'me';
}
// 그 칸으로 정한 목록 이름 -> { calendar:[…], reminders:[…] } (회사 data/state/lists.json 의 몫)
function spaceListsOf(lists, space) {
  const out = { calendar: [], reminders: [] };
  if (!lists || !validSpace(space) || space === 'me') return out;
  for (const kind of LIST_KINDS) for (const k of Object.keys(lists[kind] || {})) if (lists[kind][k] === space) out[kind].push(k);
  return out;
}
// 정한 목록이 하나도 없는 회사 칸인가(그러면 아무것도 읽지 않는다)
function spaceListsEmpty(lists, space) { const o = spaceListsOf(lists, space); return !o.calendar.length && !o.reminders.length; }
// 회사 몫 사본(lists.json 본문). 개인 목록 이름과 다른 회사의 이름은 들어가지 않는다
function companyListsJson(lists, space) { const o = spaceListsOf(lists, space); return { v: 1, space, calendar: o.calendar, reminders: o.reminders }; }
// 항목 거르기. names(item) -> 목록 이름 배열. 개인 칸 = 전부(회사 목록 항목엔 src 에 회사 표시 이름), 회사 칸 = 그 회사로 정한 목록의 항목만
// kind: 'calendar'|'reminders'. labels: { 'company/x': '표시 이름' }. -> { items, needLists }
function spaceListFilter({ items, kind, names, space, lists, labels } = {}) {
  const arr = Array.isArray(items) ? items : [];
  const nm = typeof names === 'function' ? names : () => [];
  const cs = !validSpace(space) || space === 'me' ? 'me' : space;
  const owners = (it) => { const l = nm(it); return (Array.isArray(l) && l.length ? l : ['']).map((x) => spaceListOwner(lists, kind, x)); };
  if (cs === 'me') {
    return { needLists: false, items: arr.map((it) => {
      const co = owners(it).filter((o) => o !== 'me');
      const lab = co.length && labels && typeof labels[co[0]] === 'string' ? labels[co[0]] : '';
      return lab ? { ...it, src: lab } : it;
    }) };
  }
  return { needLists: spaceListsEmpty(lists, cs), items: arr.filter((it) => owners(it).includes(cs)) };
}
// 하루 상세 거르기: 회사 칸에는 그 회사 목록의 블록(상세)만 남긴다(다른 목록의 메모·장소가 섞이지 않게). 개인 칸은 그대로(회사 목록 일정에 src)
function spaceDayFilter({ events, space, lists, labels } = {}) {
  const arr = Array.isArray(events) ? events : [];
  const cs = !validSpace(space) || space === 'me' ? 'me' : space;
  const own = (b) => spaceListOwner(lists, 'calendar', b.cal);
  if (cs === 'me') {
    return arr.map((ev) => {
      const co = [ev, ...(ev.more || [])].map(own).filter((o) => o !== 'me');
      const lab = co.length && labels && typeof labels[co[0]] === 'string' ? labels[co[0]] : '';
      return lab ? { ...ev, src: lab } : ev;
    });
  }
  const out = [];
  for (const ev of arr) {
    const blocks = [ev, ...(ev.more || [])].filter((b) => own(b) === cs).map((b) => ({ endDay: b.endDay, endTime: b.endTime, cal: b.cal, loc: b.loc, notes: b.notes }));
    if (!blocks.length) continue;
    const { more, endDay, endTime, cal, loc, notes, src, ...head } = ev; void more; void endDay; void endTime; void cal; void loc; void notes; void src;
    out.push({ ...head, ...blocks[0], ...(blocks.length > 1 ? { more: blocks.slice(1) } : {}) });
  }
  return out;
}
function spacesJson(sp) { const n = parseSpaces(JSON.stringify(sp)) || { v: 1, asked: false, last: 'me', companies: [] }; return JSON.stringify(n, null, 2) + '\n'; }
// 칸 -> { ok:true, company } | { ok:false, reason }. 회사 칸인데 못 찾거나 active 가 아니면 ok:false(개인 계정으로 대신 띄우지 않는다)
function spaceLookup(space, spaces, opts) {
  if (space === undefined || space === null || space === 'me') return { ok: true, company: null };
  if (!validSpace(space)) return { ok: false, reason: 'bad-space' };
  const c = spaces && Array.isArray(spaces.companies) ? spaces.companies.find((x) => 'company/' + x.slug === space) : null;
  if (!c) return { ok: false, reason: 'no-company' };
  if (c.state !== 'active' && !(opts && opts.loginOnly === true && c.state === 'pending')) return { ok: false, reason: 'not-active' }; // 로그인 전용 작업 공간만 pending 도 허용(다른 세션은 active 만)
  return { ok: true, company: c };
}
// 세션 환경(계약 표). -> { ok:true, env } | { ok:false, reason }. spaces 는 parseSpaces 결과|null
function spaceEnv({ space, spaces, root, maruHomeReal, loginOnly } = {}) {
  const f = spaceLookup(space, spaces, { loginOnly });
  if (!f.ok) return f;
  if (f.company) {
    const p = spacePaths({ root, slug: f.company.slug, maruHomeReal });
    if (!p) return { ok: false, reason: 'no-root' };
    return { ok: true, env: { MARU_SPACE: 'company/' + f.company.slug, MARU_SPACE_NAME: f.company.name, CLAUDE_CONFIG_DIR: p.claude, MARU_DATA: p.data, MARU_SPACE_READS: '' } };
  }
  const reads = [];
  for (const c of spaces && Array.isArray(spaces.companies) ? spaces.companies : []) {
    if (c.state !== 'active') continue;
    const p = spacePaths({ root, slug: c.slug, maruHomeReal });
    if (p) reads.push({ space: 'company/' + c.slug, name: c.name, mem: p.mem, data: p.data });
  }
  return { ok: true, env: { MARU_SPACE: 'me', MARU_SPACE_NAME: '', MARU_SPACE_READS: reads.length ? JSON.stringify(reads) : '' } };
}
// ---- 칸이 보는 자료 출처(할 일·프로젝트·일지·하루 회고) ----
// 규칙: 같은 회사 몫은 어느 칸에서 보든 같은 원본(그 회사 칸 폴더)에서 같게 보인다. 개인 칸은 개인 + active 회사들, 회사 칸은 그 회사 하나만.
// 개인 칸이 아닌데 개인 출처가 들어가면 안 된다. cur: 지금 칸, companies: [{ slug, name, state }] -> [{ space, name, company }]. 회사를 못 찾거나 active 가 아니면 []
function viewSourceScopes(cur, companies) {
  const act = (Array.isArray(companies) ? companies : []).filter((c) => c && c.state === 'active' && validCompanySlug(c.slug)).map((c) => ({ space: 'company/' + c.slug, name: cleanSpaceName(c.name, c.slug), company: true }));
  if (cur === 'me') return [{ space: 'me', name: '', company: false }, ...act];
  if (typeof cur === 'string' && validSpace(cur)) return act.filter((a) => a.space === cur);
  return [];
}
// 출처의 할 일 목록에 주인 칸을 단다(회사면 이름도). 원본 항목은 바꾸지 않는다
function annotateTodos(items, src) {
  return (Array.isArray(items) ? items : []).map((t) => ({ ...t, space: src.space, ...(src.company ? { spaceName: src.name } : {}) }));
}
// 칸별 완료 표시: { <칸>: entries } 에서 항목 주인 칸의 것으로만 거른다. parts: [{ space, items }] -> 합친 목록(출처 순서 유지)
function filterTodosBySource(parts, doneBy, nowSec, filter) {
  const out = [];
  for (const p of Array.isArray(parts) ? parts : []) out.push(...filter(p.items, doneBy && Array.isArray(doneBy[p.space]) ? doneBy[p.space] : [], nowSec));
  return out;
}
// 프로젝트 키(태그/슬러그, 분류 안 된 묶음은 태그) -> 주인 칸. 출처 순서(개인이 먼저)로 레지스트리, 일지·할 일, 상태 파일 순으로 먼저 본 칸이 주인이다.
// parts: [{ space, registry, entries, todos, state }]
function projectOwnerMap(parts) {
  const out = new Map();
  const list = Array.isArray(parts) ? parts : [];
  // 셸(scripts/spaces.py owner)과 같은 규칙: 최상위 태그가 한 회사 레지스트리에만 있고 개인 레지스트리에 없으면 그 태그의 모든 키는 그 회사
  const tagsOf = (p) => new Set((Array.isArray(p.registry) ? p.registry : []).map((r) => (typeof r.key === 'string' ? r.key.split('/')[0] : '')).filter(Boolean));
  const meTags = new Set(); const coTags = new Map();
  for (const p of list) { const ts = tagsOf(p); if (p.space === 'me') ts.forEach((t) => meTags.add(t)); else ts.forEach((t) => { if (!coTags.has(t)) coTags.set(t, new Set()); coTags.get(t).add(p.space); }); }
  const tagOwner = (k) => { const t = k.split('/')[0]; if (meTags.has(t)) return null; const c = coTags.get(t); return c && c.size === 1 ? [...c][0] : null; };
  const put = (k, s) => { if (typeof k === 'string' && k && !out.has(k)) out.set(k, tagOwner(k) || s); };
  for (const p of list) for (const r of Array.isArray(p.registry) ? p.registry : []) put(r.key, p.space);
  for (const p of list) {
    for (const e of Array.isArray(p.entries) ? p.entries : []) { if (e && e.tag) put(e.slug ? e.tag + '/' + e.slug : e.tag, p.space); }
    for (const t of Array.isArray(p.todos) ? p.todos : []) { if (t && t.tag) put(t.project && t.project.startsWith(t.tag + '/') ? t.project : t.tag, p.space); }
  }
  for (const p of list) if (p.state && typeof p.state === 'object') for (const k of Object.keys(p.state)) put(k, p.space);
  return out;
}
// 출처별 프로젝트 상태를 하나로(키마다 주인 칸 파일의 값만 쓴다. 주인이 아닌 파일의 같은 키는 버린다)
function mergeProjectStates(parts, owners) {
  const out = {};
  for (const p of Array.isArray(parts) ? parts : []) {
    if (!p.state || typeof p.state !== 'object') continue;
    for (const k of Object.keys(p.state)) if ((owners.get(k) || p.space) === p.space) out[k] = p.state[k];
  }
  return out;
}
// 합친 상태에서 한 칸이 쓸 몫: 주인이 그 칸인 키만(주인을 모르는 키는 fallback 칸)
function projectStateSlice(state, owners, space, fallback) {
  const out = {};
  if (!state || typeof state !== 'object') return out;
  for (const k of Object.keys(state)) if ((owners.get(k) || fallback || 'me') === space) out[k] = state[k];
  return out;
}
// 두 프로젝트 키의 주인이 같은 칸인가(칸이 다른 프로젝트 합치기는 거절한다)
function sameProjectSpace(owners, a, b) { return (owners.get(a) || 'me') === (owners.get(b) || 'me'); }
// 일지 항목 합치기: 날짜 내림차순(같은 날은 출처 순서). 출처마다 하나씩
function mergeSourceEntries(lists) {
  const all = [];
  for (const l of Array.isArray(lists) ? lists : []) all.push(...(Array.isArray(l) ? l : []));
  return all.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}
// 하루 회고 합치기: parts [{ company, name, diaries(Map day -> {title, body}) }] -> Map. 같은 날 여럿이면 앞(개인) 것이 앞이고 뒤 것은 「[이름] 제목」 머리를 달아 이어 붙인다.
// 개인 칸에서 회사 것만 있는 날은 제목 앞에 [이름]을 단다. 회사 칸(출처 하나)은 그대로
function mergeDiaries(parts) {
  const list = Array.isArray(parts) ? parts : [];
  const out = new Map();
  const multi = list.length > 1;
  for (const p of list) {
    if (!(p.diaries instanceof Map)) continue;
    for (const [day, d] of p.diaries) {
      const tagged = multi && p.company ? '[' + p.name + '] ' : '';
      const prev = out.get(day);
      if (!prev) out.set(day, { title: tagged + d.title, body: d.body });
      else out.set(day, { title: prev.title, body: (prev.body ? prev.body + '\n\n' : '') + tagged + d.title + (d.body ? '\n' + d.body : '') });
    }
  }
  return out;
}
// ---- 칸 화면 판정(띠에 보일 작업 공간, 칸 단추 표지, 첫 만남 카드, 로그인 풀림) ----
// 작업 공간의 칸. 없으면 me
function spaceOfWs(w) { return w && validSpace(w.space) ? w.space : 'me'; }
// 세션 id 만 아는 길(훅 파일 읽기)이 state 폴더의 칸을 정한다: 그 id 를 가진 작업 공간(claudeSid·resumeSid·훅 uuid)의 칸, 못 찾으면 개인('me')
function spaceOfSid(list, sid, hookOf) {
  if (typeof sid !== 'string' || !sid) return 'me';
  for (const w of Array.isArray(list) ? list : []) {
    if (!w) continue;
    if (w.claudeSid === sid || w.resumeSid === sid || w.sessionId === sid || (typeof hookOf === 'function' && hookOf(w) === sid)) return spaceOfWs(w);
  }
  return 'me';
}
// 띠에 보일 작업 공간: 지금 칸의 것만
function spaceRailList(list, space) {
  const cur = validSpace(space) ? space : 'me';
  return (Array.isArray(list) ? list : []).filter((w) => w && spaceOfWs(w) === cur);
}
// 숨은 칸의 표지: { <칸>: 'wait' | 'unread' | '' } (지금 칸은 ''). 답 대기가 안 읽음보다 앞선다. 연결 안 된 작업 공간(pending·unavailable)은 세지 않는다.
// 이어 지시(tq)는 사용자가 풀어야 나가는 까닭일 때만 답 대기로 센다(일하는 중처럼 저절로 나가는 것은 아니다)
const TQ_USER_WHYS = ['waiting', 'draft', 'failed'];
function spaceBadges(list, current, spaces) {
  const out = { me: '' };
  for (const c of spaces && Array.isArray(spaces.companies) ? spaces.companies : []) out['company/' + c.slug] = '';
  for (const w of Array.isArray(list) ? list : []) {
    const k = spaceOfWs(w);
    if (!w || k === current || w.done === true || !(k in out) || w.ux === 'pending' || w.ux === 'unavailable') continue;
    if (w.ux === 'waiting' || (w.tq && TQ_USER_WHYS.includes(w.tq.why))) out[k] = 'wait';
    else if (w.unread === true && out[k] !== 'wait') out[k] = 'unread';
  }
  return out;
}
// 건물 단추가 가리키는 회사: 지금 회사 칸이면 그 회사, 아니면 마지막 칸이 회사면 그 회사, 아니면 첫 active 회사. 없으면 null
function spaceCompanyShown(spaces, current) {
  const cs = spaces && Array.isArray(spaces.companies) ? spaces.companies.filter((c) => c.state === 'active') : [];
  const by = (sp) => cs.find((c) => 'company/' + c.slug === sp);
  return by(current) || by(spaces && spaces.last) || cs[0] || null;
}
// 첫 만남 카드를 보일지: 개인 로그인 확인 뒤(첫 설정이 끝남) 한 번만, 물은 적이 없고 회사가 하나도 없을 때
function spaceMeetShow({ spaces, setupNeeded, setupUnfinished, hasProfile } = {}) {
  return !!spaces && spaces.asked !== true && !(spaces.companies && spaces.companies.length) && setupNeeded !== true && setupUnfinished !== true && hasProfile === true;
}
// 풀림 표시: auth status 확인 결과(slug -> true|false|null)에서 풀린(false) 회사 slug 모음
function spaceExpired(spaces, checks) {
  const out = [];
  for (const c of spaces && Array.isArray(spaces.companies) ? spaces.companies : []) if (c.state === 'active' && checks && checks[c.slug] === false) out.push(c.slug);
  return out;
}
// 회사 이름 -> 입력 검사 결과 { ok, slug, reason }. reason: empty | bad-slug | exists | full
function spaceRegisterCheck(name, spaces, slugIn) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) return { ok: false, slug: '', reason: 'empty' };
  const slug = typeof slugIn === 'string' && slugIn ? slugIn : suggestCompanySlug(n);
  if (!validCompanySlug(slug)) return { ok: false, slug, reason: 'bad-slug' };
  const cs = spaces && Array.isArray(spaces.companies) ? spaces.companies : [];
  if (cs.some((c) => c.slug === slug || String(c.name).trim().toLowerCase() === n.toLowerCase())) return { ok: false, slug, reason: 'exists' };
  if (cs.length >= COMPANY_MAX) return { ok: false, slug, reason: 'full' };
  return { ok: true, slug, reason: '' };
}
// ⌘⌥←/→ 칸 옮기기: 개인, 그 뒤 active 회사들 순서. 끝에서 더 가면 그대로(null)
function spaceStep(spaces, cur, dir) {
  const order = ['me', ...(spaces && Array.isArray(spaces.companies) ? spaces.companies : []).filter((c) => c.state === 'active').map((c) => 'company/' + c.slug)];
  const i = order.indexOf(cur); const j = (i < 0 ? 0 : i) + (dir > 0 ? 1 : -1);
  return j >= 0 && j < order.length && order[j] !== cur ? order[j] : null;
}
// auth status JSON 에서 계정 표시용 값만: { email, org, orgId } | null. 화면에 쓰므로 길이·문자를 거른다
function authAccount(text) {
  let o; try { o = JSON.parse(typeof text === 'string' && text.length <= 65536 ? text : ''); } catch { return null; }
  if (!o || typeof o !== 'object' || o.loggedIn !== true) return null;
  const s = (v, max) => (typeof v === 'string' && v.length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : '');
  const email = s(o.email, 254); const org = s(o.orgName, 80); const orgId = s(o.orgId, 64);
  return { email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : '', org, orgId };
}
// 회사 칸이 개인과 같은 계정으로 로그인됐는가: 이메일이 둘 다 있고 같을 때만(조직이 같아도 사람이 다르면 다른 계정)
function authSameAccount(a, b) { return !!(a && b && a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()); }
// 플랜 사용량 위젯 제목 옆 괄호에 쓸 플랜 이름: parseAuthStatus 의 plan('max'·'team' 등) -> 'Max'·'Team'. 모르거나 이상한 값이면 ''(괄호를 안 붙인다)
function planLabel(plan) {
  if (typeof plan !== 'string' || !/^[A-Za-z][A-Za-z0-9_ -]{0,23}$/.test(plan)) return '';
  return plan.split(/[_ -]+/).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');
}
// 왼쪽 아래 사용자 칩 둘째 줄의 계정 표시: email -> 「(이메일)」. 로컬 부분이 12자를 넘으면 앞 8자…@도메인(도메인은 남긴다). 이메일이 없으면 ''
function acctShort(email) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email)) return '';
  const at = email.lastIndexOf('@'); const local = [...email.slice(0, at)];
  return (local.length > 12 ? local.slice(0, 8).join('') + '…' : local.join('')) + email.slice(at);
}
// 회사 칸 첫 실행 화면 없애기: 회사 설정 폴더의 .claude.json 에 첫 실행 완료·테마 기본값·작업 폴더 신뢰를 채운 새 객체를 돌려준다(바꿀 것이 없으면 null).
// 제품 전제(터미널을 쓰지 않는다): 회사 세션이 글자 스타일 고르기·폴더 신뢰 질문에서 멈추면 사용자가 터미널 화면에서 답해야 한다. 있는 값(사용자가 고른 테마 등)은 건드리지 않는다
function companyFirstRunMerge(existing, { theme, trustDirs } = {}) {
  if (existing !== null && existing !== undefined && (typeof existing !== 'object' || Array.isArray(existing))) return null; // 객체가 아닌 파일은 덮어쓰지 않는다
  const base = existing || {};
  const out = { ...base };
  let changed = false;
  if (out.hasCompletedOnboarding !== true) { out.hasCompletedOnboarding = true; changed = true; }
  if (typeof out.theme !== 'string' || !out.theme) { out.theme = theme === 'light' ? 'light' : 'dark'; changed = true; }
  const projects = out.projects && typeof out.projects === 'object' && !Array.isArray(out.projects) ? { ...out.projects } : {};
  for (const d of Array.isArray(trustDirs) ? trustDirs : []) {
    if (typeof d !== 'string' || !d.startsWith('/') || d.length > 4096) continue;
    const cur = projects[d] && typeof projects[d] === 'object' && !Array.isArray(projects[d]) ? projects[d] : {};
    if (cur.hasTrustDialogAccepted === true) continue;
    projects[d] = { ...cur, hasTrustDialogAccepted: true }; changed = true;
  }
  if (!changed) return null;
  out.projects = projects;
  return out;
}
// 회사 로그인(`claude auth login`) 출력 읽기: 터미널을 보이지 않으므로 앱이 출력에서 로그인 주소·코드 입력 요청·성공을 찾는다.
// 주소는 claude.ai·claude.com·anthropic.com(과 그 하위 도메인) https 만 받는다(다른 주소는 열지 않는다)
const AUTH_URL_HOSTS = ['claude.ai', 'claude.com', 'anthropic.com'];
function authLoginUrlOk(u) {
  if (typeof u !== 'string' || u.length > 4000 || /[\s\x00-\x1f\x7f]/.test(u)) return false;
  let x; try { x = new URL(u); } catch { return false; }
  if (x.protocol !== 'https:' || x.username || x.password || x.port) return false;
  return AUTH_URL_HOSTS.some((h) => x.hostname === h || x.hostname.endsWith('.' + h));
}
function authLoginParse(raw) {
  const t = String(typeof raw === 'string' ? raw : '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-_]/g, '').replace(/\r/g, '');
  let url = '';
  for (const m of t.matchAll(/https:\/\/[^\s"'<>`]+/g)) { const u = m[0].replace(/[).,;]+$/, ''); if (authLoginUrlOk(u)) url = u; }
  return { url, needCode: /paste\s+(the\s+)?code/i.test(t), success: /login\s+successful|logged\s+in\s+(as|to)|signed\s+in\s+to/i.test(t) };
}
// 로그인 코드 붙여 넣기 검사: 한 줄, 1~512자, 제어 문자 없음
function authCodeOk(c) { return typeof c === 'string' && c.trim().length >= 1 && c.trim().length <= 512 && !/[\x00-\x1f\x7f]/.test(c.trim()); }
// 회사 이름 바꾸기 검사(폴더·slug·기억 소속 company/<slug> 는 그대로, 보이는 이름만) -> { ok, name, reason }. reason: empty | no-company | exists | same
function spaceRenameCheck(name, spaces, slug) {
  const cs = spaces && Array.isArray(spaces.companies) ? spaces.companies : [];
  const c = cs.find((x) => x.slug === slug);
  if (!c) return { ok: false, name: '', reason: 'no-company' };
  const n = typeof name === 'string' ? cleanSpaceName(name, '') : '';
  if (!n) return { ok: false, name: '', reason: 'empty' };
  if (n === c.name) return { ok: false, name: n, reason: 'same' };
  if (cs.some((x) => x.slug !== slug && String(x.name).trim().toLowerCase() === n.toLowerCase())) return { ok: false, name: n, reason: 'exists' };
  return { ok: true, name: n, reason: '' };
}
// 마루 학습 루프 훅 묶음(회고·일지·주입·변경분·행동 단서). install.sh 가 개인 settings.json 에 넣는 것과 같은 이벤트·matcher·명령이다(칸과 상관없이 정책은 같다)
// maruHome: 마루 저장소 절대 경로. 못 쓰는 값이면 null. 모양: { 이벤트: [{ matcher?, hooks: [{ type: 'command', command }] }] }
// 정의는 scripts/maru-hooks.json 한 곳에만 있다(install.sh 도 같은 파일). main 이 읽어 specs([{ event, matcher, script }])로 넘긴다. 모양이 틀리면 null
function hookSpecsClean(specs) {
  if (!Array.isArray(specs) || !specs.length) return null;
  const out = [];
  for (const s of specs) {
    if (!s || typeof s !== 'object' || !/^[A-Za-z]{1,40}$/.test(s.event) || !/^[a-z0-9-]{1,40}\.sh$/.test(s.script)) return null;
    const matcher = s.matcher === undefined ? '' : s.matcher;
    if (typeof matcher !== 'string' || !/^[A-Za-z0-9_|.*-]{0,60}$/.test(matcher)) return null;
    out.push([s.event, matcher, s.script]);
  }
  return out;
}
// 마루 훅 명령으로 보는 모양(옛 경로의 것도 포함). 정의에 있는 스크립트 이름만
// 마루 저장소(roots: 경로와 실경로) 아래 scripts/<정의된 이름>.sh 를 가리키는 명령만 마루 훅이다. 다른 프로젝트의 같은 이름 스크립트는 사용자 훅이라 둔다
// (memory-settings.js 의 commandPointsTo 와 같은 경계 규칙. 이 파일이 먼저 불러져서 같은 코드를 둔다). test(cmd) 를 가진 객체를 돌려준다
function maruHookCmdRe(clean, roots) {
  const names = [...new Set(clean.map((x) => x[2]))];
  const rs = [...new Set((Array.isArray(roots) ? roots : []).filter((r) => typeof r === 'string' && r.startsWith('/')).map((r) => r.replace(/\/+$/, '')))];
  return {
    test(cmd) {
      if (typeof cmd !== 'string') return false;
      for (const r of rs) for (const n of names) {
        const needle = r + '/scripts/' + n;
        let from = 0; let i;
        while ((i = cmd.indexOf(needle, from)) !== -1) {
          const before = i === 0 ? ' ' : cmd[i - 1];
          const after = i + needle.length >= cmd.length ? ' ' : cmd[i + needle.length];
          if (/[\s"'=;&|(]/.test(before) && /[\s"';&|)]/.test(after)) return true;
          from = i + 1;
        }
      }
      return false;
    },
  };
}
function maruHooks(maruHome, specs) {
  if (typeof maruHome !== 'string' || !maruHome.startsWith('/') || /[\0\r\n"$`\\]/.test(maruHome)) return null;
  const clean = hookSpecsClean(specs); if (!clean) return null;
  const home = trimSlash(maruHome);
  const out = {};
  for (const [ev, matcher, script] of clean) {
    const g = { hooks: [{ type: 'command', command: 'bash "' + home + '/scripts/' + script + '"' }] };
    (out[ev] = out[ev] || []).push(matcher ? { matcher, ...g } : g);
  }
  return out;
}
// 기존 hooks 에서 마루 명령 항목만 빼고 새 묶음을 뒤에 붙인다. 사용자가 직접 넣은 다른 훅은 그대로 둔다
function mergeMaruHooks(existingHooks, maruHome, specs, maruRoots) {
  const want = maruHooks(maruHome, specs); const cmdRe = want ? maruHookCmdRe(hookSpecsClean(specs), [maruHome, ...(Array.isArray(maruRoots) ? maruRoots : [])]) : null;
  const old = existingHooks && typeof existingHooks === 'object' && !Array.isArray(existingHooks) ? existingHooks : {};
  if (!want) return old;
  const out = {};
  for (const ev of Object.keys(old)) {
    const groups = Array.isArray(old[ev]) ? old[ev] : null;
    if (!groups) { out[ev] = old[ev]; continue; }
    const kept = [];
    for (const g of groups) {
      if (!g || typeof g !== 'object' || !Array.isArray(g.hooks)) { kept.push(g); continue; }
      const rest = g.hooks.filter((h) => !(h && typeof h === 'object' && typeof h.command === 'string' && cmdRe.test(h.command)));
      if (rest.length === g.hooks.length) kept.push(g);
      else if (rest.length) kept.push({ ...g, hooks: rest });
    }
    out[ev] = kept;
  }
  for (const ev of Object.keys(want)) out[ev] = [...(out[ev] || []), ...want[ev]];
  return out;
}
// @MX:ANCHOR [company-sandbox-work] 회사 칸 샌드박스가 일을 막지 않게 여는 것(spaces R10). 개인 폴더 가림(credentials deny)은 그대로다
// @MX:SPEC docs/specs/spaces.md
// 빌드 도구 캐시는 쓰기만 열어 울타리 안에 둔다. 작업 트리를 바꾸는 git 은 저장소 안 .claude/ 쓰기를 Claude Code 가 울타리 안에서 늘 막아 밖에서 돌린다
// 캐시는 내려받은 것만 두는 하위 폴더로 좁힌다(~/.gradle/init.d·~/.m2/settings.xml 처럼 나중에 개인 칸 빌드가 실행할 자리는 열지 않는다)
// git 은 임의 명령을 띄우는 옵션이 없는 것만 뺀다(rebase --exec·pull --upload-pack 같은 길이 있는 명령은 넣지 않는다). 훅·.git/config 는 울타리 안에서 쓰지 못한다
const COMPANY_SANDBOX_WRITE = ['~/.gradle/caches', '~/.gradle/wrapper', '~/.gradle/native', '~/.gradle/daemon', '~/.gradle/.tmp', '~/.gradle/notifications', '~/.gradle/jdks', '~/.m2/repository', '~/.npm/_cacache'];
const COMPANY_SANDBOX_EXCLUDE = ['git switch *', 'git checkout *', 'git restore *', 'git stash *'];
// 회사 settings.json 합치기: sandbox·permissions 키와(maruHome 이 있으면) hooks 의 마루 항목만 건드리고 나머지 키는 그대로 둔다. others: 다른 회사 폴더(<뿌리>/<slug>) 들
// extraDeny: 같은 폴더의 다른 이름(realpath 등). personalFiles: 개인 계정 파일(`~/.claude.json` 처럼 폴더가 아닌 것, 규칙에 `/**` 를 붙이지 않는다)
function companySettingsMerge({ existing, claudeDir, dataDir, personalClaude, personalData, others, extraDeny, personalFiles, maruHome, hookSpecs, maruRoots } = {}) {
  if (existing !== null && existing !== undefined && (typeof existing !== 'object' || Array.isArray(existing))) return null; // 객체가 아닌 파일은 덮어쓰지 않는다
  const base = existing || {};
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const absList = (a) => (Array.isArray(a) ? a : []).filter((p) => typeof p === 'string' && p.startsWith('/') && !/[\0\r\n]/.test(p)).map(trimSlash);
  const fileDeny = [...new Set(absList(personalFiles))];
  const deny = [...new Set([...[personalClaude, personalData, ...(Array.isArray(others) ? others : []), ...(Array.isArray(extraDeny) ? extraDeny : [])].filter((p) => typeof p === 'string' && p.startsWith('/')).map(trimSlash)])];
  const uniq = (a) => [...new Set(a)];
  const sb = obj(base.sandbox); const perm = obj(base.permissions);
  const files = Array.isArray(obj(sb.credentials).files) ? obj(sb.credentials).files.filter((x) => x && typeof x === 'object' && typeof x.path === 'string') : [];
  const keepFiles = files.filter((x) => !deny.includes(x.path) && !fileDeny.includes(x.path));
  const allowWrite = Array.isArray(obj(sb.filesystem).allowWrite) ? obj(sb.filesystem).allowWrite.filter((x) => typeof x === 'string') : [];
  const excluded = Array.isArray(sb.excludedCommands) ? sb.excludedCommands.filter((x) => typeof x === 'string') : [];
  // 권한 규칙에서 빗금 하나(/x)는 설정 파일 기준 상대 경로다. 절대 경로는 빗금 둘(//x)로 쓴다(맥 실측 2026-12-17).
  const rules = [...deny.flatMap((p) => ['Read(/' + p + '/**)', 'Edit(/' + p + '/**)']), ...fileDeny.flatMap((p) => ['Read(/' + p + ')', 'Edit(/' + p + ')'])];
  const oldDeny = Array.isArray(perm.deny) ? perm.deny.filter((x) => typeof x === 'string') : [];
  const hooksPart = maruHooks(maruHome, hookSpecs) ? { hooks: mergeMaruHooks(base.hooks, maruHome, hookSpecs, maruRoots) } : {};
  return {
    ...base,
    ...hooksPart,
    sandbox: {
      ...sb, enabled: true, allowUnsandboxedCommands: false, failIfUnavailable: true,
      excludedCommands: uniq([...excluded, ...COMPANY_SANDBOX_EXCLUDE]),
      credentials: { ...obj(sb.credentials), files: [...keepFiles, ...deny.map((p) => ({ path: p, mode: 'deny' })), ...fileDeny.map((p) => ({ path: p, mode: 'deny' }))] },
      filesystem: { ...obj(sb.filesystem), allowWrite: uniq([...allowWrite, trimSlash(claudeDir), trimSlash(dataDir), ...COMPANY_SANDBOX_WRITE]) },
    },
    permissions: { ...perm, deny: uniq([...oldDeny, ...rules]) },
  };
}

const api = {
  readRegular, readStateFile, wsSaveRow, NAME_MAX_CHARS, cleanName, welcomeView, CONFETTI_N, CONFETTI_MS, confettiInit, confettiStep, confettiDone, confettiAlpha, fanfareNotes,
  welcomeDog, defaultLang, validateProfile, resumeSessionsOn, wsPreviewOn, parseProfile, loadProfile, writeJsonAtomic, saveProfile, WS_MAX, WS_TITLE_MAX,
  workspaceTitle, managedWsTitle, newWsDefault, cleanWsTitle, uniqueTitle, normalizeWorkspaces, parseWorkspaces, loadWorkspaces, readWorkspacesFile, backupCorruptFile,
  workspacesJson, saveWorkspaces, wsRevealVerdict, newSessionId, shortenPath, LOGO, logoShapesSvg, RING, ringInit, stepRing, ringView, dogBreed, breedCounts, freeBreed,
  DOG_RUN_N, DOG_SIT_N, DOG_SLEEP_N, DOG_WAG_N, DOG_PANT_MS, DOG_BREATH_MS, DOG_WAG_MS, dogPose, SDOG_W, SDOG_DOG_W, SDOG_TICK_MS, SDOG_SLEEP_AFTER_MS, SDOG_POOP_GAP_MS, SDOG_POOP_KEEP_MS, SDOG_TYPE_HOLD_MS, SDOG_ACTS, startDogPick, startDogRestMs, startDogPlan, PROJ_TITLE_MAX, PROJ_REG_MAX_BYTES, PROJ_STATE_MAX_BYTES, PROJ_STATE_MAX_ENTRIES,
  PROJ_LOG_MAX, PROJ_MEM_MAX, CHECK_DAYS, projectKey, cpLen, neutralizeBody, looksSecret, cleanProjectTitle, parseProjectRegistry, parseJournalText, validDay,
  readJournalEntries, DIARY_FILE_MAX_BYTES, DIARY_FILES_MAX, DIARY_TITLE_MAX, DIARY_BODY_MAX, parseDiaryText, readDiaries, parseYm, shiftYm, shiftDay,
  monthLayout, buildMonthSummary, buildDayGroups, validateProjectState, parseProjectState, readProjectStateFile, projectStateFits, saveProjectState,
  projectRoot, daysBetween, UNSORTED_RULES_MAX, unsortedRule, entryId, todoId, ENTRY_ID_RE, ENTRY_SORT_MAX, cleanEntrySort, SORT_SNAP_MAX, SORT_ANSWER_MAX_BYTES, buildSortPrompt, SORT_NEW_MAX, parseSortOutput, unsortedSnapshot, parseSortAnswer, applySortAnswer, makeOwnerOf, cleanUnsorted, uiWithUnsorted, buildProjects, groupProjects, PROJ_UI_MAX_BYTES, PROJ_UI_MAX_TAGS, PROJ_UI_MAX_PER_TAG, hasOwn, defaultProjectUi, WS_COLLAPSED_MAX,
  validateProjectUi, parseProjectUi, readProjectUiFile, projectUiFits, pruneProjectUi, saveProjectUi, applyOrder, applyProjectUi, moveInOrder, GOTO_MAX,
  visibleProjectKeys, numberTargets, canMerge, canSortInto, stateWithStatus, stateWithTitle, stateWithMerge, ttlCache, MEM_LINE_MAX, MEM_FILE_RE, parseMemoryMeta,
  relatedMemories, readMemoryMetas, MEMV_FILES_MAX, MEMV_FILE_MAX_BYTES, MEMV_TOTAL_MAX_BYTES, MEMV_TITLE_MAX, MEMV_TYPES, MEMV_SLUG_RE, MEMV_DIR_SCAN_MAX,
  MEMV_CACHE_TTL_MS, MEMV_TAG_EDGE_MEMBERS_MAX, MEMV_EDGES_MAX, MEMV_TAG_EDGES_MAX, MEMV_QUERY_MAX, memvCut, memvLine, parseMemoryFile,
  COMPANY_SLUG_RE, COMPANY_MAX, COMPANY_STATES, validCompanySlug, suggestCompanySlug, validSpace, maruSlug, spacePaths, companyRequestOk, parseSpaces, spacesJson, spaceEnv,
  viewSourceScopes, annotateTodos, filterTodosBySource, projectOwnerMap, mergeProjectStates, projectStateSlice, sameProjectSpace, mergeSourceEntries, mergeDiaries,
  companySettingsMerge, COMPANY_SANDBOX_WRITE, COMPANY_SANDBOX_EXCLUDE, maruHooks, mergeMaruHooks, spaceLookup, spaceOfWs, spaceOfSid, spaceRailList, spaceBadges, spaceCompanyShown, spaceMeetShow, spaceExpired, spaceRegisterCheck, spaceRenameCheck, spaceStep, authAccount, authSameAccount, planLabel, acctShort, companyFirstRunMerge, authLoginParse, authLoginUrlOk, authCodeOk,
  LIST_KINDS, LIST_NAME_MAX, cleanListName, normalizeSpaceLists, spaceListOwner, spaceListsOf, spaceListsEmpty, companyListsJson, spaceListFilter, spaceDayFilter,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
