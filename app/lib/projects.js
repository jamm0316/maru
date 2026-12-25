'use strict';
// @MX:NOTE 사용자가 직접 만드는 「프로젝트」의 순수 함수: 설정 기록(project-config.json), 대화 기록(project-sessions.json), 새 이름의 태그·슬러그 고르기, 화면 목록
// @MX:SPEC docs/specs/projects.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const P = isNode ? { ...require('./base'), ...require('./todos-input'), ...require('./workspace-data'), ...require('./memory-settings') } : globalThis.MaruLibParts;
const { isProjectKey, isPlainObject, validSessionUuid, cleanProjectTitle, readRegular, writeJsonAtomic, hasBadChars } = P;

const PJ_RULES_MAX = 4000; // 지침 글자 수(UTF-16). 훅 출력 상한 10,000자 안에 다른 자료와 함께 들어가는 크기
const PJ_DESC_MAX = 80;
const PJ_MAX = 200;
const PJ_FILE_MAX_BYTES = 4 * 1024 * 1024;
const PJ_ROWS_MAX = 1000; // 대화 기록 줄 수(오래된 것부터 버린다)
const PJ_SKIP_TAGS = ['개인', 'me', 'personal']; // 칸 이름은 태그로 쓰지 않는다(space-ask.js ASK_SKIP 과 같다)
const PJ_AT = (n) => Number.isSafeInteger(n) && n >= 1e11 && n <= 99999999999999;

// 지침: 줄바꿈·탭은 두고 다른 제어 문자는 지운다. 앞뒤 빈 줄 정리. 상한을 넘으면 null(조용히 자르지 않는다)
function pjCleanRules(s) {
  if (typeof s !== 'string') return null;
  const t = s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\n+|\s+$/g, '');
  return t.length <= PJ_RULES_MAX ? t : null;
}
function pjCleanDesc(s) {
  if (typeof s !== 'string') return null;
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...t].length <= PJ_DESC_MAX ? t : null;
}
const pjDirOk = (d) => typeof d === 'string' && d.length > 1 && d.length <= 1024 && d.startsWith('/') && !hasBadChars(d) && !d.split('/').some((x) => x === '..' || x === '.');

function pjItem(e) {
  if (!isPlainObject(e)) return null;
  const name = cleanProjectTitle(e.name); if (!name || name !== e.name || !PJ_AT(e.made)) return null;
  const out = { name, made: e.made };
  const desc = pjCleanDesc(e.desc); if (desc) out.desc = desc;
  const rules = pjCleanRules(e.rules); if (rules) out.rules = rules;
  if (pjDirOk(e.dir)) out.dir = e.dir;
  if (e.pin === true) out.pin = true;
  if (e.archived === true) out.archived = true;
  if (e.room === true) out.room = true; // 「전체 메모리 사용」을 끔(scripts/rooms.py 가 같은 칸을 본다)
  if (PJ_AT(e.usedAt)) out.usedAt = e.usedAt;
  return out;
}
// 설정 기록 -> { v: 1, items: { <태그/슬러그>: {...} } } | null. 모르는 판(v > 1)은 null: 읽기만 막는 것이 아니라 쓰지도 않는다(옛 앱이 새 자료를 지우지 않게)
function pjValidate(o) {
  if (!isPlainObject(o) || o.v !== 1 || !isPlainObject(o.items)) return null;
  const items = {};
  for (const k of Object.keys(o.items).slice(0, PJ_MAX)) { const v = isProjectKey(k) ? pjItem(o.items[k]) : null; if (v) items[k] = v; }
  return { v: 1, items };
}
// 읽은 것과 걸러 낸 것이 같은가: 버린 항목이나 칸이 하나라도 있으면 거짓(그 위에 저장하면 그 자료가 사라진다)
const pjSame = (raw, v) => Object.keys(raw).every((k) => v[k] && Object.keys(raw[k]).every((f) => raw[k][f] === v[k][f] || ['', null, false].includes(raw[k][f])));
// 파일 읽기 -> { ok, data }. 없으면 빈 기록(ok). 일부만 틀리면 옳은 것은 보이되(data) ok 는 false. 읽지 못했거나 깨졌으면 ok 가 false 이고, 그때는 저장하지 않는다
// @MX:ANCHOR [pj-config-read] 프로젝트 설정 기록을 읽는다(못 읽으면 저장도 막는다)
// @MX:SPEC docs/specs/projects.md
function pjRead(file) {
  const fs = require('fs'); const none = { v: 1, items: {} };
  try { fs.lstatSync(file); } catch (e) { return e && e.code === 'ENOENT' ? { ok: true, data: none } : { ok: false, data: none }; }
  const r = readRegular(file, PJ_FILE_MAX_BYTES, false);
  let d = null; let same = false; try { const o = r && !r.truncated ? JSON.parse(r.text) : null; d = pjValidate(o); same = !!d && pjSame(o.items, d.items); } catch { d = null; }
  return d ? { ok: same, data: d } : { ok: false, data: none };
}
function pjSave(file, data) {
  const v = pjValidate(data);
  if (!v || Object.keys(v.items).length !== Object.keys(data.items).length) return false; // 틀린 항목이 섞였으면 쓰지 않는다
  return writeJsonAtomic(file, v, 'project-config');
}
// 고치기: patch 의 name·desc·rules·dir·pin·archived·usedAt 만 받는다 -> { ok, data } | { ok: false, reason }
function pjPatch(data, key, patch) {
  const cur = data && data.items ? data.items[key] : null;
  if (!cur || !isPlainObject(patch)) return { ok: false, reason: 'gone' };
  const next = { ...cur };
  for (const k of Object.keys(patch)) {
    const x = patch[k];
    if (k === 'name') { const n = cleanProjectTitle(x); if (!n) return { ok: false, reason: 'name' }; next.name = n; }
    else if (k === 'desc') { const d = pjCleanDesc(x); if (d === null) return { ok: false, reason: 'desc' }; next.desc = d; }
    else if (k === 'rules') { const r = pjCleanRules(x); if (r === null) return { ok: false, reason: 'rules' }; next.rules = r; }
    else if (k === 'dir') { if (x !== null && !pjDirOk(x)) return { ok: false, reason: 'dir' }; next.dir = x; }
    else if (k === 'pin' || k === 'archived' || k === 'room') { if (typeof x !== 'boolean') return { ok: false, reason: 'invalid' }; next[k] = x; }
    else if (k === 'usedAt') { if (!PJ_AT(x)) return { ok: false, reason: 'invalid' }; next.usedAt = x; }
    else return { ok: false, reason: 'invalid' };
  }
  return { ok: true, data: { v: 1, items: { ...data.items, [key]: pjItem(next) } } };
}

// 새 프로젝트의 태그/슬러그. 태그는 다른 일감·프로젝트와 겹치지 않는 새것이다(기억과 일지가 섞이지 않게). usedTags: 이미 쓰는 태그(칸을 가리지 않는다)
// @MX:ANCHOR [pj-key] 새 프로젝트 이름으로 겹치지 않는 태그/슬러그를 고른다
// @MX:SPEC docs/specs/projects.md
function pjKeyFor(name, usedTags) {
  const used = new Set([...(usedTags || []), ...PJ_SKIP_TAGS].map((x) => String(x).toLowerCase()));
  const base = String(name || '').normalize('NFC').toLowerCase().replace(/[^0-9a-z가-힣]+/g, '-').replace(/^-+|-+$/g, '');
  const slug = base.slice(0, 24).replace(/-+$/, '') || 'project';
  const stem = base.slice(0, 12).replace(/-+$/, '') || 'project';
  if (!used.has(stem)) return stem + '/' + slug;
  for (let i = 2; i < 10000; i++) {
    const tail = '-' + i; const tag = stem.slice(0, 12 - tail.length).replace(/-+$/, '') + tail;
    if (!used.has(tag)) return tag + '/' + slug;
  }
  return null;
}

// ---- 대화 기록: { v: 1, rows: [{ sid, key, cwd, title, at }] }. key 가 '' 이면 사용자가 뺀 대화다(세션의 MARU_PROJECT 보다 앞선다) ----
function pjRow(r) {
  if (!isPlainObject(r) || !validSessionUuid(r.sid) || (r.key !== '' && !isProjectKey(r.key)) || !pjDirOk(r.cwd) || !PJ_AT(r.at)) return null;
  const title = pjCleanDesc(typeof r.title === 'string' ? [...r.title].slice(0, PJ_DESC_MAX).join('') : '') || '';
  return { sid: r.sid, key: r.key, cwd: r.cwd, title, at: r.at };
}
function pjSessRead(file) {
  const fs = require('fs'); const none = { v: 1, rows: [] };
  try { fs.lstatSync(file); } catch (e) { return e && e.code === 'ENOENT' ? { ok: true, data: none } : { ok: false, data: none }; }
  const r = readRegular(file, PJ_FILE_MAX_BYTES, false); let o = null;
  try { o = r && !r.truncated ? JSON.parse(r.text) : null; } catch { o = null; }
  if (!isPlainObject(o) || o.v !== 1 || !Array.isArray(o.rows)) return { ok: false, data: none };
  const rows = o.rows.map(pjRow).filter(Boolean);
  return { ok: rows.length === o.rows.length, data: { v: 1, rows: rows.slice(-PJ_ROWS_MAX) } }; // 틀린 줄이 있으면 보이기만 하고 저장하지 않는다
}
// 한 줄을 넣거나 고친 새 기록. 바뀐 것이 없으면 같은 객체. onlyNew: 이미 있는 줄의 소속(key)은 두고 제목·때만 고친다(사용자가 뺀 대화를 되살리지 않게)
function pjSessPut(data, row, onlyNew) {
  const v = pjRow(row); if (!v) return data;
  const i = data.rows.findIndex((x) => x.sid === v.sid); const old = i < 0 ? null : data.rows[i];
  if (old && onlyNew) v.key = old.key;
  if (old && old.key === v.key && old.cwd === v.cwd && old.title === v.title && v.at - old.at < 60000) return data;
  const rows = data.rows.filter((_x, n) => n !== i); rows.push(v);
  return { v: 1, rows: rows.slice(-PJ_ROWS_MAX) };
}
const pjSessSave = (file, data) => writeJsonAtomic(file, data, 'project-sessions');

// ---- 메모리: 이 프로젝트의 기억(범위가 project:<키> 이거나 이 프로젝트의 태그를 가진 것) ----
const PJ_MEM_BODY_MAX = 20000; // scripts/mem_user.py 의 BODY_MAX·DESC_MAX 와 같다
const PJ_MEM_DESC_MAX = 240;
// 기억 파일 한 개의 원문 -> { slug, title, desc, body, at, dead } | null. 이 프로젝트의 것이 아니면 null
// 메모리를 따로 두는 프로젝트(room)의 폴더에는 그 프로젝트의 기억만 있으므로 모두 보인다
// @MX:ANCHOR [pj-mem-of] 기억이 이 프로젝트의 것인지 정한다
// @MX:SPEC docs/specs/projects.md
function pjMemOf(text, slug, at, key, lang, room) {
  const m = P.parseMemoryFile(text, slug, at); if (!m || !isProjectKey(key)) return null;
  const raw = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'); const end = raw.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
  const sc = raw.slice(1, end).map((l) => /^ {2}scope:\s*["']?([^"'\s]+)/.exec(l)).find(Boolean); const tag = key.split('/')[0];
  if (!room && !(sc && (sc[1] === 'project:' + key || sc[1] === 'tag:' + tag)) && !m.tags.some((t) => t.toLowerCase() === tag)) return null;
  const d = P.memoryDisplay(m, lang);
  return { slug, title: d.title, desc: d.description, body: raw.slice(end + 1).join('\n').replace(/^\n+|\s+$/g, ''), at, dead: m.okf.status === 'deprecated' };
}

// 메모리를 따로 두는 폴더의 이름(scripts/rooms.py base_of 와 같다)
const pjRoomId = (key) => require('crypto').createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 12);

// 화면 목록: 고정한 것 먼저, 그다음 최근에 쓴 순. counts: { <키>: { wait, busy } }
function pjList(data, counts) {
  return Object.keys(data.items).map((key) => {
    const x = data.items[key]; const c = (counts && counts[key]) || {};
    return { key, name: x.name, desc: x.desc || '', pin: x.pin === true, archived: x.archived === true, at: x.usedAt || x.made, wait: c.wait | 0, busy: c.busy | 0 };
  }).sort((a, b) => (a.archived - b.archived) || (b.pin - a.pin) || (b.at - a.at) || (a.key < b.key ? -1 : 1));
}
// 첫 글 -> 새 대화의 이름(첫 줄, 40자)
function pjChatTitle(text) {
  const line = String(text || '').split('\n').map((x) => pjCleanDesc([...x].slice(0, 200).join('').slice(0, 78)) || '').find(Boolean) || '';
  const c = [...line]; return c.length > 28 ? c.slice(0, 27).join('').trim() + '…' : line;
}

// 화면의 「마지막으로 쓴 때」: 7일 안은 지난 시간, 그 앞은 날짜
function pjWhen(ms, now) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const s = Math.floor((now - ms) / 1000);
  if (s < 60) return { unit: 'now' };
  if (s < 3600) return { unit: 'min', n: Math.floor(s / 60) };
  if (s < 86400) return { unit: 'hour', n: Math.floor(s / 3600) };
  if (s < 7 * 86400) return { unit: 'day', n: Math.floor(s / 86400) };
  const d = new Date(ms); const o = { unit: 'date', m: d.getMonth() + 1, d: d.getDate() };
  return d.getFullYear() === new Date(now).getFullYear() ? o : { ...o, unit: 'year', y: d.getFullYear() };
}

const api = {
  PJ_MEM_BODY_MAX, PJ_MEM_DESC_MAX, pjMemOf, pjRoomId, PJ_RULES_MAX, PJ_DESC_MAX, PJ_MAX, pjCleanRules, pjCleanDesc, pjDirOk, pjValidate, pjRead, pjSave, pjPatch, pjKeyFor, pjSessRead, pjSessPut, pjSessSave, pjList, pjChatTitle, pjWhen };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
