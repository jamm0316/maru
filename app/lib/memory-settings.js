'use strict';
// @MX:NOTE Memory view, notifications, tray, settings, calendar. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  logAtMs, plausibleLogAt,
} = isNode ? require('./base') : globalThis.MaruLibParts;
const {
  todoKey, todoMarkable, cleanQuestText, BAD_CHARS_G,
} = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const {
  pathInside,
} = isNode ? require('./read-display') : globalThis.MaruLibParts;
const {
  MEMV_FILES_MAX, MEM_FILE_RE, MEMV_FILE_MAX_BYTES, MEMV_TOTAL_MAX_BYTES, MEMV_DIR_SCAN_MAX, parseMemoryFile, MEMV_TAG_EDGE_MEMBERS_MAX, MEMV_EDGES_MAX,
  MEMV_TAG_EDGES_MAX, MEMV_TITLE_MAX, MEMV_TYPES, MEMV_SLUG_RE, memvCut, MEMV_QUERY_MAX, projectRoot, PROJ_LOG_MAX, canMerge, canSortInto, makeOwnerOf, entryId, todoId, relatedMemories, validDay,
  parseYm, hasOwn, memvLine,
} = isNode ? require('./workspace-data') : globalThis.MaruLibParts;

// OKF 머리말 값(parseMemoryFile 이 이미 걸렀다)을 화면용으로 복사한다. 없으면 빈 값.
function okfCopy(o) {
  const x = o || {};
  return { sources: Array.isArray(x.sources) ? x.sources.slice(0, 5) : [], generated: x.generated || '', verified: x.verified || '', status: x.status || '', staleAfter: x.staleAfter || '' };
}
// 이 맥 시간대의 오늘 날짜 'YYYY-MM-DD'. nowMs 를 주면 그 시각으로(시험용). 스크립트(lib.sh local_date_plus·memmeta.py)도 같은 시간대를 쓴다.
function localToday(nowMs) {
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()); const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
// 신선도(위에서 먼저 맞는 것): 폐기 > 기한 지남(오늘 >= stale_after, 당일 포함) > 유효. today: 'YYYY-MM-DD'. -> 'deprecated' | 'stale' | 'ok'
function memFreshness(okf, today) {
  const o = okf || {};
  if (o.status === 'deprecated') return 'deprecated';
  if (o.staleAfter && typeof today === 'string' && today >= o.staleAfter) return 'stale';
  return 'ok';
}
// 신뢰: verified 없음 > 'none', check@ > 'check', user@ > 'user'
function memTrust(okf) {
  const v = (okf && okf.verified) || '';
  if (v.startsWith('user@')) return 'user';
  if (v.startsWith('check@')) return 'check';
  return 'none';
}
// 비밀값처럼 보이는 질의 키(token=·key=·sig= 등). scripts/memmeta.py 의 _URL_SECRET_Q_RE 와 같다
const URL_SECRET_Q_RE = /[?&;#](?:[A-Za-z0-9_.-]*(?:token|key|secret|passw|pwd|auth|sig|credential)[A-Za-z0-9_.-]*)=/i;
// 이 맥이나 같은 망을 가리키는 호스트: localhost·.localhost·.local, 루프백·사설·링크 로컬·지정 안 됨 IP(IPv4, IPv6, IPv4 대응 IPv6)
function memLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.+$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h === 'local' || h.endsWith('.local')) return true;
  const v4 = (a) => { const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a); if (!m) return false; const [x, y] = [Number(m[1]), Number(m[2])];
    return x === 0 || x === 10 || x === 127 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168); };
  if (v4(h)) return true;
  if (h.startsWith('[') && h.endsWith(']')) { // URL 이 IPv6 를 줄인 꼴로 바꿔 준다(예: [::1], [::ffff:7f00:1])
    const a = h.slice(1, -1);
    if (a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89a-f]/.test(a) || /^64:ff9b:/.test(a) || /^2002:/.test(a)) return true; // ULA·링크/사이트 로컬·NAT64·6to4(안에 IPv4 를 담는 꼴)
    const mp = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
    if (mp) { const n1 = parseInt(mp[1], 16); const n2 = parseInt(mp[2], 16); return v4([n1 >> 8, n1 & 255, n2 >> 8, n2 & 255].join('.')); }
    return /^::ffff:/.test(a) || /^::(\d|[0-9a-f]{1,4}:)/.test(a); // 그 밖의 IPv4 대응·호환 꼴은 넓게 거부한다
  }
  return false;
}
// 출처 'url:...' 항목 -> 바깥 브라우저로 열 수 있는 https 주소 | ''.
// 거부: https 가 아닌 것, 사용자 정보(user@)가 든 것, 비밀값 질의가 든 것, 이 맥·사설망을 가리키는 호스트
function memSourceUrl(src) {
  if (typeof src !== 'string' || !src.startsWith('url:')) return '';
  const raw = src.slice(4);
  if (!/^https:\/\/[^\s]{1,160}$/.test(raw) || URL_SECRET_Q_RE.test(raw)) return '';
  let dec; try { dec = decodeURIComponent(raw); } catch { return ''; } // 퍼센트 인코딩(to%6Ben=, %26token=)으로 검사를 빠져나가지 않게 푼 꼴도 본다
  if (URL_SECRET_Q_RE.test(dec)) return '';
  let u; try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname || memLocalHost(u.hostname)) return '';
  return u.href;
}
// 파싱된 파일들 -> 화면용 목록. 링크는 main 이 가진 목록(slug, 없으면 이름)으로만 해석한다: 없는 대상·자기 자신·중복은 버린다.
// id 는 main 이 매긴 것('m0', 'm1', ...)이고 화면은 이것으로만 기억을 가리킨다.
function buildMemoryModel(files) {
  const list = (Array.isArray(files) ? files : []).filter((f) => f && typeof f.slug === 'string').slice(0, MEMV_FILES_MAX);
  const bySlug = new Map(); const byName = new Map();
  list.forEach((f, i) => { if (!bySlug.has(f.slug)) bySlug.set(f.slug, i); const k = String(f.name).toLowerCase(); if (!byName.has(k)) byName.set(k, i); });
  const outs = list.map((f, i) => {
    const o = [];
    for (const t of Array.isArray(f.links) ? f.links : []) {
      const j = bySlug.has(t) ? bySlug.get(t) : byName.get(t);
      if (j !== undefined && j !== i && !o.includes(j)) o.push(j);
    }
    return o;
  });
  const ins = list.map(() => []);
  outs.forEach((o, i) => o.forEach((j) => ins[j].push(i)));
  return list.map((f, i) => ({
    id: 'm' + i, slug: f.slug, name: f.name, description: f.description, titles: { ko: (f.titles && f.titles.ko) || '', en: (f.titles && f.titles.en) || '' }, descs: { ko: (f.descs && f.descs.ko) || '', en: (f.descs && f.descs.en) || '' }, type: f.type, tags: f.tags.slice(), body: f.body, modified: f.modified, okf: okfCopy(f.okf),
    out: outs[i].map((j) => 'm' + j), in: ins[i].map((j) => 'm' + j),
  }));
}
// ---- 기억 보기(spaces.md): 어느 칸에서 열든 개인 + active 회사들을 하나로(회사 항목에 꼬리표). 앱 화면(로컬)만이고 Claude 세션의 읽기 규칙과 무관하다 ----
// cur: 지금 칸(무시한다. 호출부 호환용), companies: [{ slug, name, state }] -> [{ space, name, tag }] (tag: 회사 꼬리표를 붙일 칸)
function memScopes(cur, companies) {
  const act = (Array.isArray(companies) ? companies : []).filter((c) => c && c.state === 'active' && typeof c.slug === 'string').map((c) => ({ space: 'company/' + c.slug, name: String(c.name || c.slug) }));
  return [{ space: 'me', name: '', tag: false }, ...act.map((a) => ({ ...a, tag: true }))];
}
// 화면에 보낼 기억 슬러그: 개인은 그대로, 회사 항목은 'company/<slug>/<파일 슬러그>'(칸마다 같은 이름이 있어도 겹치지 않는다)
const memViewSlug = (space, slug) => (space === 'me' ? slug : space + '/' + slug);
// 화면이 보낸 슬러그 -> { space, slug } | null. scopes(memScopes 결과)에 없는 칸이면 null(보관·대기 회사 거절)
function memSlugParse(raw, scopes) {
  if (typeof raw !== 'string' || raw.length > 130) return null;
  const list = Array.isArray(scopes) ? scopes : [];
  let space = 'me'; let slug = raw;
  if (raw.startsWith('company/')) { const m = /^(company\/[a-z][a-z0-9-]{0,31})\/([a-z0-9][a-z0-9_-]{0,79})$/.exec(raw); if (!m) return null; space = m[1]; slug = m[2]; }
  else if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(raw)) return null;
  return list.some((s) => s.space === space) ? { space, slug } : null;
}
// parts: [{ space, name, tag, items(buildMemoryModel 결과), skipped }] -> { items, skipped }. id 를 다시 매기고 회사 항목에 space·spaceName(꼬리표 칸만)·fileSlug 를 단다
function mergeMemoryScopes(parts) {
  const items = []; let skipped = 0;
  for (const p of Array.isArray(parts) ? parts : []) {
    const base = items.length; skipped += Number(p.skipped) || 0;
    // 회사 칸의 `me--*` 는 개인 원본의 사본(scripts/space_mirror.py)이라 목록·개수·레벨에서 뺀다. 남은 항목 순서대로 id 를 다시 매기고 뺀 항목으로 가는 링크는 버린다
    const its = (Array.isArray(p.items) ? p.items : []).filter((m) => p.space === 'me' || !(m && typeof m.slug === 'string' && m.slug.startsWith('me--')));
    const pos = new Map(its.map((m, i) => [m.id, i]));
    const rid = (id) => 'm' + (base + pos.get(id));
    const keep = (ids) => (ids || []).filter((x) => pos.has(x)).map(rid);
    for (const m of its) {
      const o = { ...m, id: rid(m.id), out: keep(m.out), in: keep(m.in) };
      if (p.space !== 'me') { o.space = p.space; o.fileSlug = m.slug; o.slug = memViewSlug(p.space, m.slug); if (p.tag) o.spaceName = p.name; }
      items.push(o);
    }
  }
  return { items, skipped };
}
const memvYield = () => new Promise((r) => setImmediate(r)); // 파일 사이에 main 의 다른 일(입력·IPC)이 끼어들 틈을 준다
// 읽기 전용 파일 읽기(비동기). 일반 파일만(심볼릭 링크·FIFO 거부), 하드링크(nlink !== 1)는 거부. 한도보다 크면 truncated.
async function memvReadFile(file, maxBytes) {
  const fsp = require('fs').promises; const C = require('fs').constants;
  let fh = null;
  try {
    fh = await fsp.open(file, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    const st = await fh.stat();
    if (!st.isFile() || st.nlink !== 1) return null;
    if (st.size > maxBytes) return { text: '', size: st.size, mtimeMs: st.mtimeMs, truncated: true };
    const buf = Buffer.alloc(st.size);
    const { bytesRead } = await fh.read(buf, 0, st.size, 0);
    return { text: buf.toString('utf8', 0, bytesRead), size: st.size, mtimeMs: st.mtimeMs, truncated: false };
  } catch { return null; } finally { if (fh) try { await fh.close(); } catch { /* 무시 */ } }
}
// <기억 폴더>/*.md(MEMORY.md 제외) 전체 -> Promise<{ items, skipped }> (거부하지 않는다).
// 폴더나 그 위 프로젝트 폴더가 링크이면 비운다. 개수·크기·합계 상한을 넘는 파일, 링크·하드링크·특수 파일은 건너뜀으로 센다.
// 폴더는 MEMV_DIR_SCAN_MAX 개까지만 훑고(넘으면 건너뜀 1 추가), .md 인데 이름 규칙에 안 맞는 것도 건너뜀으로 센다.
// limits 는 시험용(files, fileBytes, totalBytes, scanMax).
async function readMemoryFiles(memDir, limits) {
  const fs = require('fs'); const fsp = fs.promises; const path = require('path');
  const lim = { files: MEMV_FILES_MAX, fileBytes: MEMV_FILE_MAX_BYTES, totalBytes: MEMV_TOTAL_MAX_BYTES, scanMax: MEMV_DIR_SCAN_MAX, ...(limits || {}) };
  const empty = { items: [], skipped: 0 };
  const names = []; let skipped = 0;
  try {
    const st = await fsp.lstat(memDir); if (!st.isDirectory() || st.isSymbolicLink()) return empty;
    if ((await fsp.lstat(path.dirname(memDir))).isSymbolicLink()) return empty;
    const dir = await fsp.opendir(memDir);
    let scanned = 0;
    try {
      for await (const ent of dir) {
        if (++scanned > lim.scanMax) { skipped++; break; }
        const n = ent.name;
        if (n === 'MEMORY.md') continue;
        if (MEM_FILE_RE.test(n)) names.push(n); else if (n.endsWith('.md')) skipped++;
      }
    } finally { try { await dir.close(); } catch { /* 이미 닫힘 */ } }
  } catch (e) { return e && e.code === 'ENOENT' ? empty : { ...empty, failed: true }; } // 읽다 실패한 것은 표시해 새 사용자로 보지 않게 한다(memoryFresh)
  const files = []; let total = 0;
  for (const n of names.sort()) {
    if (files.length >= lim.files) { skipped++; continue; }
    await memvYield();
    const p = path.join(memDir, n);
    let st; try { st = await fsp.lstat(p); } catch { continue; }
    if (!st.isFile() || st.nlink !== 1 || st.size > lim.fileBytes || total + st.size > lim.totalBytes) { skipped++; continue; } // 링크·하드링크·특수 파일·큰 파일
    const r = await memvReadFile(p, lim.fileBytes);
    if (!r || r.truncated) { skipped++; continue; }
    const f = parseMemoryFile(r.text, n.slice(0, -3), r.mtimeMs);
    if (!f) { skipped++; continue; }
    total += r.size; files.push(f);
  }
  return { items: buildMemoryModel(files), skipped };
}
// 그래프 선: 링크 선(양방향이어도 하나) -> '같은 태그' 선(멤버 2~8개인 태그만, 사슬로 잇는다). 같은 쌍은 한 번만, 전체 상한을 넘기지 않는다.
// items: buildMemoryModel 결과. 반환 [{ a, b, kind: 'link'|'tag', tag? }] (a, b 는 items 의 위치, a < b)
function buildMemoryGraph(items, opts) {
  const o = { tagMembersMax: MEMV_TAG_EDGE_MEMBERS_MAX, tagEdgesMax: MEMV_TAG_EDGES_MAX, edgesMax: MEMV_EDGES_MAX, ...(opts || {}) };
  const list = Array.isArray(items) ? items : [];
  const idx = new Map(list.map((m, i) => [m.id, i]));
  const seen = new Set(); const edges = [];
  const add = (i, j, kind, tag) => {
    if (i === j || edges.length >= o.edgesMax) return false;
    const a = Math.min(i, j); const b = Math.max(i, j); const k = a * 100000 + b;
    if (seen.has(k)) return false;
    seen.add(k); edges.push(tag ? { a, b, kind, tag } : { a, b, kind }); return true;
  };
  list.forEach((m, i) => { for (const t of m.out || []) if (idx.has(t)) add(i, idx.get(t), 'link'); });
  const byTag = new Map();
  list.forEach((m, i) => { for (const t of m.tags || []) { const k = t.toLowerCase(); if (!byTag.has(k)) byTag.set(k, []); byTag.get(k).push(i); } });
  let tagEdges = 0;
  for (const [tag, members] of [...byTag.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (members.length < 2 || members.length > o.tagMembersMax) continue;
    for (let q = 1; q < members.length && tagEdges < o.tagEdgesMax; q++) if (add(members[q - 1], members[q], 'tag', tag)) tagEdges++;
  }
  return edges;
}
// 결정적 힘 기반 배치(Fruchterman-Reingold): 같은 입력이면 같은 좌표. 시드·반복 횟수 고정, 애니메이션 없음.
// 두 단계로 나눈다: simulateGraph(힘 계산, 한 번) -> 원시 좌표, fitGraph(칸 크기에 맞추기, 칸 크기가 바뀔 때마다 다시). 크기가 바뀌어도 다시 시뮬레이션하지 않는다.
// 시뮬레이션은 width x height 의 가로세로 비율을 쓴다: 처음에 타원으로 흩뿌리고, 중심으로 당기는 힘도 짧은 축 쪽이 더 세다.
function simulateGraph(n, edges, opts) {
  const o = { width: 1000, height: 700, iterations: 220, seed: 12345, ...(opts || {}) };
  const W = o.width; const H = o.height; const cx = W / 2; const cy = H / 2;
  if (!(n > 0)) return [];
  if (n === 1) return [{ x: cx, y: cy }];
  let s = o.seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const x = new Float64Array(n); const y = new Float64Array(n);
  const rx = W * 0.35; const ry = H * 0.35; // 타원으로 시작: 가로로 긴 칸이면 가로로 넓게
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n + (rnd() - 0.5) * 0.6; const r = 0.3 + 0.7 * rnd(); x[i] = cx + rx * r * Math.cos(a); y[i] = cy + ry * r * Math.sin(a); }
  const k = Math.sqrt((W * H) / n) * 0.7;
  const m = Math.min(W, H); const gx = 0.09 * (m / W); const gy = 0.09 * (m / H); // 비율을 맞춘 중력: 긴 축은 약하게 당긴다
  const ax = Math.sqrt(W / m); const ay = Math.sqrt(H / m); // 밀어내는 힘도 긴 축 쪽으로 더 세게: 가로로 긴 칸에서는 가로로 넓게 퍼진다
  const es = (Array.isArray(edges) ? edges : []).filter((e) => e && e.a >= 0 && e.b >= 0 && e.a < n && e.b < n && e.a !== e.b);
  const dx = new Float64Array(n); const dy = new Float64Array(n);
  for (let it = 0; it < o.iterations; it++) {
    const temp = (Math.max(W, H) / 8) * (1 - it / o.iterations) + 0.5;
    dx.fill(0); dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ex = x[i] - x[j]; let ey = y[i] - y[j]; let d2 = ex * ex + ey * ey;
        if (d2 < 0.01) { ex = ((i * 7 + j * 3) % 11) - 5.5; ey = ((i * 5 + j * 13) % 9) - 4.5; d2 = ex * ex + ey * ey + 0.01; } // 겹친 두 점은 정해진 방향으로 밀어낸다
        const d = Math.sqrt(d2); const f = (k * k) / d / d;
        dx[i] += ex * f * ax; dy[i] += ey * f * ay; dx[j] -= ex * f * ax; dy[j] -= ey * f * ay;
      }
    }
    for (const e of es) {
      const ex = x[e.a] - x[e.b]; const ey = y[e.a] - y[e.b]; const d = Math.sqrt(ex * ex + ey * ey) || 0.01;
      const w = e.kind === 'tag' ? 0.35 : 1; const f = (d / k) * w;
      dx[e.a] -= ex * f; dy[e.a] -= ey * f; dx[e.b] += ex * f; dy[e.b] += ey * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= (x[i] - cx) * gx; dy[i] -= (y[i] - cy) * gy; // 중심으로 약하게 당겨 떨어진 점이 멀리 날아가지 않게 한다
      const len = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1; const step = Math.min(len, temp);
      x[i] += (dx[i] / len) * step; y[i] += (dy[i] / len) * step;
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) out.push(Number.isFinite(x[i]) && Number.isFinite(y[i]) ? { x: x[i], y: y[i] } : { x: cx, y: cy });
  return out;
}
const GRAPH_MAX_DISTORT = 2.5; // 가로·세로를 따로 늘릴 때 두 배율의 비가 이 값을 넘지 않게 한다
const GRAPH_FEW_SPAN = 0.5; // 노드 2~3개는 칸(안쪽 여백 제외)의 이 비율보다 넓게 퍼지지 않는다(양 끝 가장자리로 날아가지 않게)
// 원시 좌표 -> width x height 칸의 pad 안쪽에 맞춘 좌표. 가로·세로 배율을 따로 쓰되 비를 GRAPH_MAX_DISTORT 로 제한한다. 원시 좌표는 바꾸지 않는다.
function fitGraph(raw, opts) {
  const o = { width: 1000, height: 700, pad: 40, ...(opts || {}) };
  const W = o.width; const H = o.height; const cx = W / 2;
  const padT = Number.isFinite(o.padTop) ? o.padTop : o.pad; const padB = Number.isFinite(o.padBottom) ? o.padBottom : o.pad; // 위·아래는 따로 둘 수 있다(안내 글·범례 자리)
  const cy = padT + (H - padT - padB) / 2;
  const list = Array.isArray(raw) ? raw : []; const n = list.length;
  if (!n) return [];
  if (n === 1) return [{ x: cx, y: cy }];
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const p of list) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const aw = Math.max(W - 2 * o.pad, 1); const ah = Math.max(H - padT - padB, 1);
  const rw = Math.max(maxX - minX, 1e-6); const rh = Math.max(maxY - minY, 1e-6);
  let sx = Math.min(aw / rw, 1e4); let sy = Math.min(ah / rh, 1e4);
  if (n <= 3) { sx = Math.min(sx, (aw * GRAPH_FEW_SPAN) / rw); sy = Math.min(sy, (ah * GRAPH_FEW_SPAN) / rh); }
  if (sx > sy * GRAPH_MAX_DISTORT) sx = sy * GRAPH_MAX_DISTORT; else if (sy > sx * GRAPH_MAX_DISTORT) sy = sx * GRAPH_MAX_DISTORT;
  const mx = (minX + maxX) / 2; const my = (minY + maxY) / 2;
  return list.map((p) => ({ x: Math.min(W - o.pad, Math.max(o.pad, cx + (p.x - mx) * sx)), y: Math.min(H - padB, Math.max(padT, cy + (p.y - my) * sy)) }));
}
// n: 노드 수, edges: buildMemoryGraph 결과 -> [{x, y}] (모두 유한수, pad 안쪽 width x height 안)
function layoutGraph(n, edges, opts) { return fitGraph(simulateGraph(n, edges, opts), opts); }
// ---- 그래프 움직임(순수 계산: DOM 없음). memview.js 가 매 프레임 부른다 ----
const GRAPH_DRIFT_AMP = 6; // 떠다니는 폭(viewBox 단위)
const GRAPH_DT_MAX_MS = 32; // 한 프레임 계산에 쓰는 시간 상한: 탭이 멈췄다 돌아와도 터지지 않게
const GRAPH_LABEL_PX_LO = 6.5; const GRAPH_LABEL_PX_HI = 8.5; // 화면에서 글자 크기가 이 범위일 때 이름이 서서히 나타난다
// 노드별 떠다니는 오프셋: (번호, 시각)만으로 정해진다. 주기 7~13초의 사인 둘씩 섞어 부드럽고, 크기는 항상 amp 이하.
function graphDrift(i, tMs, amp) {
  const a = amp === undefined ? GRAPH_DRIFT_AMP : amp;
  const t = Number(tMs);
  if (!(a > 0) || !Number.isFinite(t)) return { x: 0, y: 0 };
  const rnd = (n) => { let h = (Math.imul((i | 0) + 1, 0x9E3779B1) ^ Math.imul(n + 1, 0x85EBCA6B)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297A2D39) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
  const w = (n) => Math.sin(2 * Math.PI * (t / (7000 + 6000 * rnd(n)) + rnd(n + 10)));
  return { x: a * (0.6 * w(0) + 0.4 * w(1)), y: a * (0.6 * w(2) + 0.4 * w(3)) };
}
// 한 프레임 계산. nodes: [{x,y,vx,vy,pin}] 를 그 자리에서 고친다(pin 이면 그 자리 그대로). anchors: [{x,y}] 자리 목표, edges: buildMemoryGraph 결과.
// 힘: 자리 목표(+떠다니는 오프셋)로 당기는 용수철, 속도 감쇠, 길게 늘어난 연결 선(자리 사이 거리 + 여유 초과분)만 당기는 용수철(태그 선은 약하게).
// 선택 옵션: boxes [{hw, hh, cy?}](노드별 이름 상자의 반너비·반높이, cy 는 상자 중심이 노드 중심보다 아래로 얼마나 있는지)가 있으면 상자가 겹치는 쌍을
// 겹침이 적은 축으로 겹친 만큼(sep 배) 서로 밀어낸다(고정된 노드는 안 움직이고 상대가 두 배로 받는다). 없으면 쌍 계산을 아예 건너뛴다.
// bounds {x0, x1, y0, y1}: 노드 상자의 가로가 [x0, x1] 안에, 중심의 세로가 [y0, y1] 안에 머물게 한다(p.free 인 노드·고정 노드는 제외, 끌어 놓은 자리는 어디든 된다).
// 반환 { move }: 이번 프레임에 가장 많이 움직인 거리(0 에 가까우면 가라앉은 것)
function graphStep(nodes, anchors, edges, opts) {
  const o = { dtMs: 16, tMs: 0, amp: GRAPH_DRIFT_AMP, spring: 6, damp: 5, link: 4, tagLink: 1.5, sep: 60, repel: 0, repelRange: 400, maxAccel: 1500, maxSpeed: 2000, ...(opts || {}) };
  const dt = Math.min(Math.max(Number(o.dtMs) || 0, 0), GRAPH_DT_MAX_MS) / 1000;
  const n = Math.min(nodes.length, anchors.length);
  const fx = new Float64Array(n); const fy = new Float64Array(n);
  const slack = 2 * Math.max(0, o.amp || 0);
  for (const e of Array.isArray(edges) ? edges : []) {
    if (!e || !(e.a >= 0 && e.b >= 0 && e.a < n && e.b < n) || e.a === e.b) continue;
    const pa = nodes[e.a]; const pb = nodes[e.b]; const d0 = Math.hypot(anchors[e.a].x - anchors[e.b].x, anchors[e.a].y - anchors[e.b].y);
    const ex = pb.x - pa.x; const ey = pb.y - pa.y; const d = Math.hypot(ex, ey);
    if (!(d > d0 + slack) || d < 1e-6) continue;
    const s = (d - d0 - slack) * (e.kind === 'tag' ? o.tagLink : o.link) / d;
    fx[e.a] += ex * s; fy[e.a] += ey * s; fx[e.b] -= ex * s; fy[e.b] -= ey * s;
  }
  const bx = Array.isArray(o.boxes) && o.boxes.length >= n ? o.boxes : null; const bd = o.bounds || null;
  if (bx) {
    let mhw = 0; let mhh = 0; let mcy = 0; for (let i = 0; i < n; i++) { mhw = Math.max(mhw, bx[i].hw); mhh = Math.max(mhh, bx[i].hh); mcy = Math.max(mcy, Math.abs(bx[i].cy || 0)); }
    const rangeX = Math.max(o.repel > 0 ? o.repelRange : 0, 2 * mhw); const rangeY = Math.max(o.repel > 0 ? o.repelRange : 0, 2 * (mhh + mcy)); // 이보다 멀리 떨어진 쌍은 겹칠 수도 밀 수도 없으니 바로 건너뛴다
    for (let i = 0; i < n; i++) {
      const pi = nodes[i]; const bi = bx[i];
      for (let j = i + 1; j < n; j++) {
        const pj = nodes[j]; const bj = bx[j];
        if (pi.pin && pj.pin) continue;
        const dx = pj.x - pi.x; if (dx > rangeX || dx < -rangeX) continue;
        const dy = (pj.y + (bj.cy || 0)) - (pi.y + (bi.cy || 0)); if (dy > rangeY || dy < -rangeY) continue;
        const wi = pi.pin ? 0 : pj.pin ? 2 : 1; const wj = pj.pin ? 0 : pi.pin ? 2 : 1;
        if (o.repel > 0) { // 멀리서도 약하게 밀어 고르게 퍼뜨린다(처음 퍼뜨릴 때만 쓴다)
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < o.repelRange) { const q = o.repel / Math.max(d, 15); const ux = d > 1e-6 ? dx / d : 1; const uy = d > 1e-6 ? dy / d : 0; fx[i] -= ux * q * wi; fy[i] -= uy * q * wi; fx[j] += ux * q * wj; fy[j] += uy * q * wj; }
        }
        const ox = bi.hw + bj.hw - Math.abs(dx); if (!(ox > 0)) continue;
        const oy = bi.hh + bj.hh - Math.abs(dy); if (!(oy > 0)) continue;
        const horiz = ox < oy; const sg = (horiz ? dx : dy) >= 0 ? 1 : -1; // 겹친 두 중심은 번호 순서로 정해진 쪽으로 민다
        const f = o.sep * (horiz ? ox : oy) * sg;
        if (horiz) { fx[i] -= f * wi; fx[j] += f * wj; } else { fy[i] -= f * wi; fy[j] += f * wj; }
      }
    }
  }
  const lim = (i, p) => { // 노드 i 의 가로·세로 허용 범위(칸이 상자보다 좁으면 가운데)
    if (!bd || p.free) return null;
    const hw = bx ? bx[i].hw : 0; let lx = bd.x0 + hw; let hx = bd.x1 - hw; if (lx > hx) lx = hx = (bd.x0 + bd.x1) / 2;
    let ly = bd.y0; let hy = bd.y1; if (ly > hy) ly = hy = (ly + hy) / 2;
    return { lx, hx, ly, hy };
  };
  let move = 0;
  for (let i = 0; i < n; i++) {
    const p = nodes[i];
    if (p.pin) { p.vx = 0; p.vy = 0; continue; }
    const dr = graphDrift(i, o.tMs, o.amp); const an = anchors[i]; const lm = lim(i, p);
    let tx = an.x + dr.x; let ty = an.y + dr.y;
    if (lm) { tx = Math.min(lm.hx, Math.max(lm.lx, tx)); ty = Math.min(lm.hy, Math.max(lm.ly, ty)); } // 목표도 안쪽으로: 벽과 용수철이 맞서지 않게
    let ax = o.spring * (tx - p.x) - o.damp * p.vx + fx[i]; let ay = o.spring * (ty - p.y) - o.damp * p.vy + fy[i];
    const am = Math.sqrt(ax * ax + ay * ay); if (am > o.maxAccel) { ax *= o.maxAccel / am; ay *= o.maxAccel / am; } // 가속도 상한: 같은 자리에 겹친 노드가 많아도 날뛰지 않는다
    p.vx += ax * dt; p.vy += ay * dt;
    const sp = Math.hypot(p.vx, p.vy); if (sp > o.maxSpeed) { p.vx *= o.maxSpeed / sp; p.vy *= o.maxSpeed / sp; }
    let nx = p.x + p.vx * dt; let ny = p.y + p.vy * dt;
    if (!(Number.isFinite(nx) && Number.isFinite(ny))) { p.x = an.x; p.y = an.y; p.vx = 0; p.vy = 0; continue; }
    if (lm) { const cx2 = Math.min(lm.hx, Math.max(lm.lx, nx)); const cy2 = Math.min(lm.hy, Math.max(lm.ly, ny)); if (cx2 !== nx) p.vx = 0; if (cy2 !== ny) p.vy = 0; nx = cx2; ny = cy2; }
    move = Math.max(move, Math.hypot(nx - p.x, ny - p.y)); p.x = nx; p.y = ny;
  }
  return { move };
}
// 처음 자리 퍼뜨리기: 이름 상자가 겹치지 않고 칸 안을 고르게 쓰도록, 자리 목표를 약하게 두고 미리 돌려 가라앉은 자리를 돌려준다(새 자리 목표로 쓴다).
// anchors 는 맞춘 자리, 연결 선은 맞춘 거리를 기준으로 약하게 붙들고, pinned(Set)는 제자리에 둔다. 같은 입력이면 같은 결과.
// 기억 그래프: 휠 한 번의 확대 배율(순수). 트랙패드 두 손가락 벌리기(pinch)는 ctrlKey 가 붙은 작은 deltaY 로 오므로 감도를 따로 둔다.
// 한 번에 바뀌는 폭은 GRAPH_WHEEL_MAX_STEP 으로 묶는다(마우스 휠 한 칸이 튀지 않게). 값을 모르면 1(그대로)
const GRAPH_WHEEL_SCROLL = 0.004; const GRAPH_WHEEL_PINCH = 0.02; const GRAPH_WHEEL_MAX_STEP = 0.35;
function graphWheelFactor(deltaY, pinch) {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const step = -deltaY * (pinch === true ? GRAPH_WHEEL_PINCH : GRAPH_WHEEL_SCROLL);
  return Math.exp(Math.max(-GRAPH_WHEEL_MAX_STEP, Math.min(GRAPH_WHEEL_MAX_STEP, step)));
}
function graphSettle(anchors, edges, boxes, bounds, opts) {
  const n0 = anchors.length; // 노드가 많으면 반복을 줄이고(240 -> 60) 밀어내는 범위도 좁힌다: 크기를 바꾸는 중에도 멈추지 않게
  const o = { iterations: Math.round(240 - Math.min(1, Math.max(0, (n0 - 60) / 440)) * 180), repelRange: n0 <= 100 ? 400 : 260, spring: 0.8, damp: 6, link: 1, tagLink: 0.4, sep: 60, repel: 3000, pinned: null, ...(opts || {}) };
  const nodes = anchors.map((a, i) => ({ x: a.x, y: a.y, vx: 0, vy: 0, pin: !!(o.pinned && o.pinned.has(i)) }));
  for (let it = 0; it < o.iterations; it++) graphStep(nodes, anchors, edges, { dtMs: GRAPH_DT_MAX_MS, tMs: 0, amp: 0, boxes, bounds, spring: o.spring, damp: o.damp, link: o.link, tagLink: o.tagLink, sep: o.sep, repel: o.repel, repelRange: o.repelRange });
  return nodes.map((p) => ({ x: p.x, y: p.y }));
}
// 이름을 보이는 노드 수: 40개 이하는 모두, 그보다 많으면 확대 배율 k 에 따라 40*k^2 개(전부가 될 때까지). 순서는 graphLabelOrder.
const GRAPH_LABEL_ALL_MAX = 40;
function graphLabelCount(n, k) {
  if (!(n > 0)) return 0; if (n <= GRAPH_LABEL_ALL_MAX) return n;
  const v = Number(k); return Math.min(n, Math.max(1, Math.ceil(GRAPH_LABEL_ALL_MAX * (v > 0 ? v * v : 0))));
}
// 연결이 많은 순(같으면 번호 순)으로 노드 번호를 늘어놓는다
function graphLabelOrder(deg) { return deg.map((d, i) => i).sort((a, b) => (deg[b] - deg[a]) || (a - b)); }
// 이름 글자의 투명도(0~1): 화면에서 글자 크기(px)가 lo 이하면 0, hi 이상이면 1, 사이는 부드럽게
function graphLabelOpacity(px, lo, hi) {
  const a = lo === undefined ? GRAPH_LABEL_PX_LO : lo; const b = hi === undefined ? GRAPH_LABEL_PX_HI : hi;
  const v = Number(px); if (!(v > a)) return 0; if (v >= b) return 1;
  const t = (v - a) / (b - a); return t * t * (3 - 2 * t);
}
// 보는 위치(확대·이동)를 목표로 지수 평활로 다가간다. 선형이라 확대 중에도 커서 아래 점이 그대로 있다. -> { k, tx, ty, done }
function graphEaseView(cur, tgt, dtMs, tauMs) {
  const tau = tauMs > 0 ? tauMs : 70; const dt = Math.min(Math.max(Number(dtMs) || 0, 0), GRAPH_DT_MAX_MS * 4);
  const a = 1 - Math.exp(-dt / tau);
  const k = cur.k + (tgt.k - cur.k) * a; const tx = cur.tx + (tgt.tx - cur.tx) * a; const ty = cur.ty + (tgt.ty - cur.ty) * a;
  if (Math.abs(tgt.k - k) < 0.0005 && Math.abs(tgt.tx - tx) < 0.05 && Math.abs(tgt.ty - ty) < 0.05) return { k: tgt.k, tx: tgt.tx, ty: tgt.ty, done: true };
  return { k, tx, ty, done: false };
}
// 검색: 이름·설명·태그·본문에서 대소문자 무시 부분 일치. 빈 검색어는 전부. -> 일치한 항목의 id 배열(원래 순서)
// texts: memorySearchText 를 미리 계산해 둔 배열(items 와 같은 순서). 주면 글자를 다시 이어 붙이지 않는다.
// 화면에 보일 제목·설명(언어 lang = 'ko'|'en'): 제목은 title_<언어> > 다른 언어 > 이름(slug), 설명은 description_<언어> > 최상위 설명 > 다른 언어
function memoryDisplay(item, lang) {
  const m = item || {}; const l = lang === 'en' ? 'en' : 'ko'; const o = l === 'en' ? 'ko' : 'en';
  const t = m.titles || {}; const d = m.descs || {};
  return { title: t[l] || t[o] || m.name || m.slug || '', description: d[l] || m.description || d[o] || '' };
}
// ---- 기억 알림(토스트): 기억 파일이 새로 생기면 화면에 한 번 알린다 ----
const MEM_TOAST_MAX = 20; // 한 번에 읽어 알리는 파일 수 상한(넘는 것은 알리지 않고 본 것으로 친다)
const MEM_TOAST_TRIES = 3; // 쓰는 중이라 읽지 못한 파일을 다시 보는 횟수
const MEM_TOAST_MS = 8000; // 토스트가 떠 있는 시간
const MEM_TOAST_POLL_MS = 5000;
// 지금 폴더의 이름 가운데 기억 파일이면서 known 에 없는 것. known 이 없으면(첫 점검) 빈 목록: 켤 때 있던 기억은 알리지 않는다
function memNewNames(known, names) {
  if (!(known instanceof Set) || !Array.isArray(names)) return [];
  return names.filter((n) => typeof n === 'string' && MEM_FILE_RE.test(n) && n !== 'MEMORY.md' && !known.has(n)).sort();
}
// 고쳐진 기억 파일: 지난 점검(prev)에도 있었고 수정 시각이 바뀐 이름. prev·cur 는 이름 -> mtimeMs 인 Map. 새 파일은 넣지 않는다(새 기억 알림이 맡는다). 최근에 고친 것이 앞
function memChangedNames(prev, cur) {
  if (!(prev instanceof Map) || !(cur instanceof Map)) return [];
  const out = [];
  for (const [n, t] of cur) if (typeof n === 'string' && MEM_FILE_RE.test(n) && n !== 'MEMORY.md' && Number.isFinite(t) && prev.has(n) && prev.get(n) !== t) out.push(n);
  return out.sort((a, b) => cur.get(b) - cur.get(a) || (a < b ? -1 : 1));
}
const memFileNames = (names) => (Array.isArray(names) ? names.filter((n) => typeof n === 'string' && MEM_FILE_RE.test(n) && n !== 'MEMORY.md') : []);
// 토스트 한 줄에 쓸 값: 첫 기억의 제목·종류와 나머지 수. 알릴 것이 없으면 null
// 회고 완료 알림이 가리킬 기억: 회고 완료 시각(commitMs) 앞 MEM_UPD_WINDOW_MS 부터 뒤 MEM_UPD_NEAR_MS 사이에 고쳐진 기억. 회고는 기억을 고친 뒤에도 일지·할 일을 쓰고
// 검증·커밋을 하므로 고친 시각과 완료 시각이 몇 분 벌어진다(claude -p 제한 300초). list: [{ at(ms), item }] -> item 목록(최근 것 먼저, slug 중복 없음)
const MEM_UPD_WINDOW_MS = 900000;
function memUpdPick(list, commitMs) {
  if (!Number.isFinite(commitMs)) return [];
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((e) => e && Number.isFinite(e.at) && e.at >= commitMs - MEM_UPD_WINDOW_MS && e.at <= commitMs + MEM_UPD_NEAR_MS && e.item && typeof e.item.slug === 'string')
    .sort((a, b) => b.at - a.at).map((e) => e.item).filter((m) => !seen.has(m.slug) && seen.add(m.slug));
}
function memToastView(items, lang) {
  const list = (Array.isArray(items) ? items : []).filter((m) => m && typeof m === 'object' && typeof m.slug === 'string' && MEMV_SLUG_RE.test(m.slug));
  if (!list.length) return null;
  const f = list[0];
  return { title: memvCut(memoryDisplay(f, lang).title, MEMV_TITLE_MAX), more: list.length - 1, type: MEMV_TYPES.includes(f.type) ? f.type : 'reference', slug: f.slug };
}
// ---- 회고 완료 알림(토스트): 회고가 기억을 고치면 화면에 한 번 알린다 ----
const MEM_UPD_NEAR_MS = 60000; // 새 기억 알림과 이만큼 가까운 회고 완료는 같은 회고로 보고 알리지 않는다
const MEM_UPD_FRESH_MS = 120000; // 이보다 오래된 회고 완료는 알리지 않는다(알림 목록이 늦게 채워지거나 맥이 잠들었다 깬 경우)
// seen: 이미 본 가장 늦은 회고 완료 시각(문자열이 아니면 첫 점검). notifs: 알림 목록 [{at, code}]. memAts: 새 기억 알림을 띄운 시각(ms) 목록
// since: 화면이 켜진 시각(ms). 그보다 앞선 회고 완료는 알리지 않는다(알림 목록은 화면보다 늦게 채워질 수 있어 첫 점검만으로는 거르지 못한다)
// -> { seen, show }. 첫 점검은 알리지 않는다(켤 때 있던 회고). 변경 없는 회고(reflect.noChange)는 보지 않는다
function memUpdVerdict(seen, notifs, memAts, since, now = Date.now()) {
  let last = '';
  for (const e of Array.isArray(notifs) ? notifs : []) if (e && e.code === 'reflect.commit' && plausibleLogAt(e.at, now) && logAtMs(e.at) <= now + MEM_UPD_NEAR_MS && e.at > last) last = e.at;
  if (typeof seen !== 'string') return { seen: last, show: false };
  if (!last || last <= seen) return { seen, show: false };
  const t = logAtMs(last);
  const near = (Array.isArray(memAts) ? memAts : []).some((m) => Number.isFinite(m) && Math.abs(m - t) <= MEM_UPD_NEAR_MS);
  return { seen: last, show: !near && Number.isFinite(since) && t >= since && now - t <= MEM_UPD_FRESH_MS };
}
// 검색 글자: 이름·slug·제목(두 언어)·설명(두 언어)·태그·본문
const memorySearchText = (m) => (m.name + '\n' + (m.slug || '') + '\n' + (m.titles ? m.titles.ko + ' ' + m.titles.en : '') + '\n' + m.description + '\n' + (m.descs ? m.descs.ko + ' ' + m.descs.en : '') + '\n' + (m.tags || []).join(' ') + '\n' + m.body).toLowerCase();
function filterMemories(items, query, tag, texts) {
  const q = typeof query === 'string' ? memvCut(query.trim().toLowerCase(), MEMV_QUERY_MAX) : '';
  const tg = typeof tag === 'string' && tag ? tag.toLowerCase() : '';
  const out = [];
  const list = Array.isArray(items) ? items : [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (tg && !(m.tags || []).some((x) => x.toLowerCase() === tg)) continue;
    if (q && !(Array.isArray(texts) && typeof texts[i] === 'string' ? texts[i] : memorySearchText(m)).includes(q)) continue;
    out.push(m.id);
  }
  return out;
}

// 그 프로젝트(또는 분류 안 됨 묶음)에 속한 남은 일 -> [{ item, idx }] (idx = todos 배열 안의 위치)
function projectOpenTodos({ summary, registry, state, todos, sorted, picks }) {
  const ownerOf = makeOwnerOf(registry, state, sorted, picks);
  const want = summary.kind === 'project' ? summary.key : summary.tag;
  const mineTodo = (t) => ownerOf(t.tag, t.project && t.project.startsWith(t.tag + '/') ? t.project.slice(t.tag.length + 1) : null, null, todoId(t)) === want;
  const out = [];
  (Array.isArray(todos) ? todos : []).forEach((t, idx) => { if (mineTodo(t)) out.push({ item: t, idx }); });
  return out;
}
// 상세(요청 시): 요약 + 남은 일 + 작업 기록(최신 날짜 먼저, 최대 200) + 관련 기억 + 합치기 후보. 모두 원시 값(문자열·숫자)만.
function buildProjectDetail({ summary, registry, entries, state, todos, memories, list, today, sorted, picks }) {
  const ownerOf = makeOwnerOf(registry, state, sorted, picks);
  const want = summary.kind === 'project' ? summary.key : summary.tag;
  const mine = (e) => ownerOf(e.tag, e.slug, e.day, entryId(e)) === want;
  const log = (entries || []).filter(mine)
    .sort((a, b) => (a.day !== b.day ? (a.day < b.day ? 1 : -1) : a.time !== b.time ? (a.time < b.time ? 1 : -1) : a.seq - b.seq))
    .slice(0, PROJ_LOG_MAX).map((e) => ({ day: e.day, kind: e.kind, text: e.text }));
  const open = projectOpenTodos({ summary, registry, state, todos, sorted, picks }).map(({ item: t, idx }) => ({ title: t.title, importance: t.importance, idx, shown: todoKey(t), markable: todoMarkable(t) })).sort((a, b) => b.importance - a.importance || a.idx - b.idx);
  const mergeTargets = summary.kind === 'project' && summary.status === 'open'
    ? (list || []).filter((x) => canMerge(list, summary.key, x.key)).map((x) => ({ key: x.key, title: x.title })) : [];
  const sortTargets = summary.kind === 'unclassified' ? (list || []).filter((x) => canSortInto(list, summary.key, x.key)).map((x) => ({ key: x.key, title: x.title })) : []; // 분류 안 됨 -> 같은 카테고리의 열린 프로젝트
  return {
    key: summary.key, kind: summary.kind, tag: summary.tag, title: summary.title, status: summary.status, doneAt: summary.doneAt,
    lastDay: summary.lastDay, records: summary.records, needsCheck: summary.needsCheck,
    todos: open, log, memories: relatedMemories(memories, summary.tag), mergeTargets, sortTargets,
  };
}

// ---- 작업 공간 동작 결정(순수) ----
// 세션이 아직 살아 있는(시작 전·종료됨·사용 불가가 아닌) 작업 공간을 닫으면 확인한다
const confirmClose = (state) => ['busy', 'waiting', 'idle', 'none'].includes(state);
// 다시 시작은 진행 중이거나 확인을 기다리는 작업일 때만 확인한다
const confirmRestart = (state) => state === 'busy' || state === 'waiting';
// ⌘W 를 렌더러가 받았을 때: 열린 창·메뉴가 있으면 그것을 닫고, 아니면 활성 작업 공간 닫기를 요청
function closeRequestAction({ overlayOpen, hasActive }) {
  if (overlayOpen) return 'overlay';
  return hasActive ? 'workspace' : 'none';
}
// IPC 의 작업 공간 id 확인: main 표(Map)에 있는 문자열 id 만 통과(없는·닫힌·이상한 id 는 null)
function lookupWs(table, id) { return table && typeof id === 'string' && typeof table.get === 'function' ? table.get(id) || null : null; }
// 링 애니메이션 프레임 간격: 0 = 매 프레임, 33 = 약 30fps(조용할 때), -1 = 멈춤(정지 상태가 다 가라앉음)
function ringFrameInterval(st, mode) {
  const still = ['exited', 'pending', 'unavailable'].includes(mode);
  if (still && st.v < 0.05 && st.busy < 0.001 && st.fl < 0.001) return -1;
  if (st.v < 30 && st.busy < 0.02 && mode !== 'busy' && mode !== 'waiting') return 33;
  return 0;
}

// ---- 트레이(메뉴 막대) ----
const WS_STATES = ['busy', 'waiting', 'idle', 'none', 'pending', 'exited', 'unavailable', 'unknown', 'turnEnded'];
const stateLabel = (t, s) => t('agent.' + (WS_STATES.includes(s) ? s : 'none'));
// states: 작업 공간별 상태 배열 -> "작업 중 2 · 확인 필요 1"
function traySummary(states, t) {
  const list = Array.isArray(states) ? states : [];
  if (!list.length) return t('tray.none');
  const parts = [];
  for (const s of WS_STATES) { const n = list.filter((x) => (WS_STATES.includes(x) ? x : 'none') === s).length; if (n) parts.push(stateLabel(t, s) + ' ' + n); }
  return parts.join(' · ');
}
const trayTitle = (states) => (Array.isArray(states) && states.includes('waiting') ? '!' : '');
// 메뉴에 올릴 할 일 제목: 정리 후 40자(넘으면 …), 최대 3개
function trayTodoTitles(todos) {
  const out = [];
  for (const it of Array.isArray(todos) ? todos : []) {
    if (out.length >= 3) break;
    const c = it && typeof it.title === 'string' ? cleanQuestText(it.title) : '';
    if (!c) continue;
    const cps = [...c];
    out.push(cps.length > 40 ? cps.slice(0, 39).join('') + '…' : c);
  }
  return out;
}
// 트레이 메뉴 모델(라벨만). workspaces: [{id,title,state}], todos: 할 일 항목, t: (key,params)=>문구
function trayMenuModel({ workspaces, activeId, todos, t }) {
  const ws = Array.isArray(workspaces) ? workspaces : [];
  const items = [{ type: 'header', label: traySummary(ws.map((w) => w.state), t), enabled: false }];
  for (const w of ws) items.push({ type: 'workspace', id: w.id, label: w.title + ' · ' + stateLabel(t, w.state), checked: w.id === activeId });
  items.push({ type: 'separator' });
  const titles = trayTodoTitles(todos);
  if (titles.length) { for (const x of titles) items.push({ type: 'todo', label: x, enabled: false }); items.push({ type: 'separator' }); }
  items.push({ type: 'action', id: 'show', label: t('tray.open') }, { type: 'action', id: 'new', label: t('tray.new') },
    { type: 'action', id: 'settings', label: t('tray.settings') }, { type: 'action', id: 'quit', label: t('tray.quit') });
  return items;
}
// 메뉴 막대 강아지의 장면. 일하는 작업 공간이 하나라도 있으면 달리고('run0'~'run3'), 없으면 앉는다('sit').
// reduced(시스템의 동작 줄이기)면 달리는 첫 장에서 멈춘다. 답을 기다리는 상태는 그림이 아닌 옆 글자(trayTitle)로 알린다.
const TRAY_RUN_N = 4, TRAY_RUN_MS = 200;
const TRAY_FRAME_NAMES = ['sit', 'run0', 'run1', 'run2', 'run3'];
function trayFrame(states, tick, reduced) {
  if (!Array.isArray(states) || !states.includes('busy')) return 'sit';
  const n = Number.isFinite(tick) && tick > 0 ? Math.floor(tick) : 0;
  return 'run' + (reduced ? 0 : n % TRAY_RUN_N);
}
// 장면을 바꾸는 타이머가 돌아야 하는가
const trayAnimates = (states, reduced) => !reduced && trayFrame(states, 0, false) !== 'sit';
// 트레이 아이콘 경로: 개발에서는 app/build, 패키징에서는 Resources/tray (extraResources). frame 을 모르면 앉은 그림
function trayIconPath({ isPackaged, resourcesPath, appDir, frame }) {
  const path = require('path');
  const name = /^run[0-3]$/u.test(String(frame)) ? 'trayRun' + String(frame).slice(3) + 'Template.png' : 'trayTemplate.png';
  return isPackaged ? path.join(resourcesPath, 'tray', name) : path.join(appDir, 'build', name);
}

// ---- 설정 화면 판정 ----
// 훅: 이벤트 -> 이 저장소 scripts 아래의 스크립트
const HOOK_SCRIPTS = { SessionEnd: 'reflect.sh', SessionStart: 'session-context.sh', Stop: 'journal-tick.sh', PreCompact: 'journal-tick.sh' };
const HOOK_EVENTS = Object.keys(HOOK_SCRIPTS);

// command 가 root/scripts/<name> 을 가리키는가(앞뒤 경계 확인: 다른 경로의 일부는 제외)
function commandPointsTo(cmd, roots, name) {
  if (typeof cmd !== 'string') return false;
  for (const r of roots) {
    const needle = r + '/scripts/' + name;
    let from = 0; let i;
    while ((i = cmd.indexOf(needle, from)) !== -1) {
      const before = i === 0 ? ' ' : cmd[i - 1];
      const after = i + needle.length >= cmd.length ? ' ' : cmd[i + needle.length];
      if (/[\s"'=;&|(]/.test(before) && /[\s"';&|)]/.test(after)) return true;
      from = i + 1;
    }
  }
  return false;
}

// settings: Claude 전역 설정 JSON(객체), roots: 저장소 경로 후보(원본·realpath). -> {SessionEnd: bool, ...}
function hookStatus(settings, roots) {
  const rs = (Array.isArray(roots) ? roots : [roots]).filter((r) => typeof r === 'string' && r.startsWith('/')).map((r) => r.replace(/\/+$/, ''));
  const out = {};
  const hooks = settings && typeof settings === 'object' && settings.hooks && typeof settings.hooks === 'object' ? settings.hooks : {};
  for (const ev of HOOK_EVENTS) {
    const groups = Array.isArray(hooks[ev]) ? hooks[ev] : [];
    out[ev] = groups.some((g) => g && Array.isArray(g.hooks) && g.hooks.some((h) => h && typeof h === 'object' && commandPointsTo(h.command, rs, HOOK_SCRIPTS[ev])));
  }
  return out;
}

// `claude auth status` 출력 -> 허용 필드만(이메일·조직 정보는 읽어도 버린다). 해석 불가면 null.
function parseAuthStatus(text, now = Date.now()) {
  if (typeof text !== 'string' || text.length > 65536) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || typeof o.loggedIn !== 'boolean') return null;
  if (!o.loggedIn) return { loggedIn: false, plan: null, expiresAt: null, daysLeft: null, state: 'out' };
  const planRaw = typeof o.subscriptionType === 'string' ? o.subscriptionType : (typeof o.planTier === 'string' ? o.planTier : '');
  const plan = /^[A-Za-z0-9_ -]{1,24}$/.test(planRaw) ? planRaw : '?';
  let expiresAt = null; let daysLeft = null; let state = 'ok';
  const ms = typeof o.loginExpiresAt === 'string' ? Date.parse(o.loginExpiresAt) : NaN;
  if (Number.isFinite(ms)) {
    expiresAt = localToday(ms); // 만료일도 이 맥 시간대의 날짜로 보인다
    daysLeft = Math.floor((ms - now) / 86400000);
    state = ms <= now ? 'expired' : daysLeft < 3 ? 'soon' : 'ok';
  }
  return { loggedIn: true, plan, expiresAt, daysLeft, state };
}

// 여러 줄 출력 정리: ANSI 제거, 줄마다 보이지 않는 문자·제어문자 제거, 줄·전체 길이 상한. 줄바꿈은 유지.
function cleanBlock(s, maxChars = 6000, maxLine = 200) {
  if (typeof s !== 'string') return '';
  const text = s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, '');
  const out = [];
  let total = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = [...raw.replace(BAD_CHARS_G, '')].slice(0, maxLine).join('').trimEnd();
    total += line.length + 1;
    if (total > maxChars) { out.push('…'); break; }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// install.sh 출력의 "== 제목" 줄 -> 제목 배열(바뀔 항목 목록)
function parseInstallSections(out) {
  if (typeof out !== 'string') return [];
  const r = [];
  for (const line of out.split(/\r?\n/)) {
    const m = /^== (.+)$/.exec(line.replace(BAD_CHARS_G, ''));
    if (m) r.push(m[1].trim().slice(0, 100));
  }
  r.pop(); // 마지막 머리글은 끝 표시(언어와 무관하게 항상 마지막)
  return r;
}

// 업데이트 모듈 결과 정리(렌더러에는 정리된 필드만 간다)
const UPDATE_STATUSES = ['unconfigured', 'none', 'available', 'error'];
function cleanVersion(v) { return typeof v === 'string' && /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/.test(v) ? v : null; }
function sanitizeUpdate(r, currentVersion) {
  const o = r && typeof r === 'object' ? r : {};
  const status = UPDATE_STATUSES.includes(o.status) ? o.status : 'error';
  const out = { status, current: cleanVersion(o.current) || currentVersion };
  const latest = cleanVersion(o.latest);
  if (latest) out.latest = latest;
  if (typeof o.notes === 'string') out.notes = [...cleanBlock(o.notes, 2000)].slice(0, 600).join('');
  if (o.repoBehind) out.repoBehind = true;
  if (typeof o.message === 'string') out.message = [...cleanBlock(o.message, 400)].slice(0, 200).join('');
  return out;
}
// 머리줄 업그레이드 단추: 보일지, 이번에 새로 나타나 알릴지
function updCtaView(prevShown, available, openFromTop) {
  const show = available === true || openFromTop === true;
  return { show, announce: available === true && prevShown !== true };
}
// 마지막으로 성공한 확인의 결과를 단추에 쓴다. 확인이 error 이면 이전 값을 유지한다
function updKeepAvailable(prev, status) {
  if (status === 'available') return true;
  if (status === 'none' || status === 'unconfigured') return false;
  return prev === true;
}

// 시스템 설정 딥링크 허용 목록(키만 받는다)
const SETTINGS_PANES = {
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  softwareUpdate: 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension', // jq 가 든 macOS 15 로 올리기
  calendars: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars',
  reminders: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders',
};
// ---- 설정 창 묶음 ----
// main 의 settingsRows 가 준 구획(이 맥·개인·회사)을 화면 묶음 7개로 다시 나눈다. 순서가 화면 순서다
const SET_GROUPS = ['general', 'account', 'cal', 'kids', 'memory', 'perm', 'adv'];
const SET_ROWS = { general: ['resume', 'wspv'], account: ['auth'], cal: ['cal'], kids: ['autochild', 'anychild', 'autowake', 'autodone'], memory: ['hooks', 'mem'], perm: ['acc', 'screen', 'auto'], adv: ['home'] };
// 고칠 것이 있는 줄인가. 권한을 안 준 것(acc·screen)은 고를 일이지 고장이 아니라 「!」를 붙이지 않는다. 기억이 아직 없는 것도 고장이 아니다
function settingsRowBad(r) { return !!r && r.status === 'need' && !['acc', 'screen', 'mem'].includes(r.id); }
function settingsShows(d, space) { return space === 'me' ? d.cur === 'me' : d.cur === 'me' || d.cur === space; }
// 새벽 정리(dream)는 훅과 함께 깔리므로 「자동 기억」(hooks) 한 줄로 합친다: 훅이 멀쩡한데 새벽 정리가 빠졌으면 그 까닭과 「설치」를 보인다
function settingsGroups(d) {
  const secs = d && Array.isArray(d.sections) ? d.sections : [];
  const find = (id) => secs.find((s) => s.id === id) || { rows: [] };
  const mac = find('mac').rows; const me = find('me').rows; const dream = mac.find((r) => r.id === 'dream');
  const top = [...mac, ...me].map((r) => (r.id === 'hooks' && r.status === 'ok' && dream && dream.status === 'need' ? { ...r, status: 'need', detail: dream.detail, action: dream.action } : r));
  const cos = secs.filter((s) => s.id !== 'mac' && s.id !== 'me');
  return SET_GROUPS.map((id) => {
    const pick = (rows) => SET_ROWS[id].map((x) => rows.find((r) => r.id === x)).filter(Boolean);
    const parts = [{ space: '', name: '', rows: pick(top) }, ...cos.map((s) => ({ space: s.id, name: s.name || '', rows: pick(s.rows || []) })).filter((p) => p.rows.length)];
    return { id, parts, bad: parts.some((p) => p.rows.some(settingsRowBad)) };
  });
}
function settingsPaneUrl(key) { return typeof key === 'string' && Object.prototype.hasOwnProperty.call(SETTINGS_PANES, key) ? SETTINGS_PANES[key] : null; }

// ---- 캘린더 ----
// 고정 AppleScript(osascript -e 줄 배열). 출력: 이벤트마다 <날짜 YYYY-MM-DD>US<시각 HH:MM 또는 빈 값>US<종일 1|0>US<제목>RS
// (US=ASCII 31, RS=ASCII 30). 제목의 RS/US 는 스크립트(clean)가 제거하고, 파서도 필드 수가 틀린 레코드를 버린다. 날짜·시각 조각을 스크립트가 직접 만들어 로케일 형식과 무관하다.
const CAL_PRE = [
  'on p2(n)', 'return text -2 thru -1 of ("0" & (n as text))', 'end p2',
  'on clean(s)', 'set AppleScript\'s text item delimiters to {(ASCII character 30), (ASCII character 31)}', 'set parts to text items of s',
  'set AppleScript\'s text item delimiters to ""', 'return parts as text', 'end clean',
  'on fmt(d)', 'return ((year of d) as text) & "-" & my p2(month of d as integer) & "-" & my p2(day of d)', 'end fmt',
  'set RS to (ASCII character 30)', 'set US to (ASCII character 31)', 'set out to ""',
];
const CAL_TAIL = [
  'tell application "Calendar"',
  'repeat with c in calendars', 'try',
  'set evs to (every event of c whose start date < d1 and end date > d0)',
  'repeat with e in evs', 'try',
  'set sd to start date of e', 'set ad to allday event of e', 'set ttl to my clean((summary of e) as text)',
  'if sd < d0 then set sd to d0',
  'set tm to ""', 'set fl to "1"',
  'if ad is false then', 'set tm to (my p2(hours of sd)) & ":" & (my p2(minutes of sd))', 'set fl to "0"', 'end if',
  'set cn to ""', 'try', 'set cn to my clean((name of c) as text)', 'end try',
  'set out to out & (my fmt(sd)) & US & tm & US & fl & US & ttl & US & cn & RS',
  'end try', 'end repeat', 'end try', 'end repeat',
  'end tell', 'return out',
];
const CAL_SCRIPT = [...CAL_PRE, 'set d0 to current date', 'set time of d0 to 0', 'set d1 to d0 + (2 * days)', ...CAL_TAIL];
// 한 달 읽기용 고정 스크립트: 연·월(검증된 정수)만 바뀌는 부분이고 숫자 리터럴로만 들어간다. 로케일과 무관하게 1일로 먼저 맞춘 뒤 연·월을 바꾼다.
// 날짜 설정 줄만 따로 돌려준다(시험에서 Calendar 부분 없이 실행할 수 있게). d1 은 `copy` 로 d0 의 사본을 만든다: `set d1 to d0` 는 같은 날짜 객체를 가리켜 d1 을 바꾸면 d0 도 바뀐다.
// 날짜 변수 v 를 y-m-d 0시로 만드는 줄들. 정오에서 출발해 날짜를 옮긴 뒤 0시로 맞춘다(실행 시각과 무관하게 같은 결과).
// 자정에 서머타임이 시작돼 0시가 없는 날은 전날 23시로 가므로, 그때만 1시간을 더해 그 날의 첫 시각으로 맞춘다.
function calDateLines(v, y, m, d) {
  return ['set time of ' + v + ' to 43200', 'set day of ' + v + ' to 1', 'set year of ' + v + ' to ' + y, 'set month of ' + v + ' to ' + m, 'set day of ' + v + ' to ' + d,
    'set time of ' + v + ' to 0', 'if (hours of ' + v + ') is not 0 then set ' + v + ' to ' + v + ' + (1 * hours)'];
}
function calMonthDateSetup(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  const ny = month === 12 ? year + 1 : year; const nm = month === 12 ? 1 : month + 1;
  return ['set d0 to current date', ...calDateLines('d0', year, month, 1), 'copy d0 to d1', ...calDateLines('d1', ny, nm, 1)];
}
function calMonthScript(year, month) {
  const setup = calMonthDateSetup(year, month);
  if (!setup) return null;
  return [...CAL_PRE, ...setup, ...CAL_TAIL];
}
const CAL_MAX_EVENTS = 8;
const CAL_TITLE_MAX = 60;
const CAL_MAX_BYTES = 256 * 1024;
const CAL_MONTH_MAX_BYTES = 512 * 1024;
const CAL_DAY_MAX_EVENTS = 12; // 하루 최대
const CAL_MONTH_MAX_EVENTS = 400; // 한 달 최대
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// osascript 출력 -> [{day:'today'|'tomorrow', allDay, time, title}] (오늘·내일만, 정렬, 최대 8개). 형식이 아니면 해당 레코드 버림.
function parseCalendarOutput(text, now = new Date()) {
  if (typeof text !== 'string' || text.length > CAL_MAX_BYTES) return [];
  const today = ymd(now);
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const seen = new Map();
  const list = [];
  for (const rec of text.split('\x1e')) {
    const f = rec.replace(/^[\r\n]+/, '').split('\x1f');
    if (f.length !== 4 && f.length !== 5) continue;
    const [date, time, flag, rawTitle, rawCal] = f;
    const day = date === today ? 'today' : date === tomorrow ? 'tomorrow' : null;
    if (!day || (flag !== '0' && flag !== '1')) continue;
    const allDay = flag === '1';
    if (allDay ? time !== '' : !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    const title = [...cleanQuestText(rawTitle)].slice(0, CAL_TITLE_MAX).join('').trim();
    if (!title) continue;
    const key = day + '|' + time + '|' + title;
    const cal = calOneLine(rawCal || '', CAL_NAME_MAX);
    if (seen.has(key)) { const p = seen.get(key); if (cal && p.cals && p.cals.length < 4 && !p.cals.includes(cal)) p.cals.push(cal); continue; }
    const it = { day, allDay, time, title, ...(cal ? { cals: [cal] } : {}) };
    seen.set(key, it);
    list.push(it);
  }
  list.sort((a, b) => (a.day === b.day ? 0 : a.day === 'today' ? -1 : 1) || (a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1) || (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return list.slice(0, CAL_MAX_EVENTS);
}

// 한 달 읽기 출력 -> { 'YYYY-MM-DD': [{allDay, time, title}] } (그 달 안의 날만; 하루 12개·한 달 400개 상한, 날짜별 종일 먼저·시각순). 형식이 틀린 레코드는 버린다.
function parseCalendarMonth(text, year, month) {
  const out = {};
  const ym = Number.isInteger(year) && Number.isInteger(month) ? String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') : null;
  if (!ym || !parseYm(ym) || typeof text !== 'string' || text.length > CAL_MONTH_MAX_BYTES) return out;
  const seen = new Map();
  for (const rec of text.split('\x1e')) {
    const f = rec.replace(/^[\r\n]+/, '').split('\x1f');
    if (f.length !== 4 && f.length !== 5) continue;
    const [date, time, flag, rawTitle, rawCal] = f;
    if (!date.startsWith(ym + '-') || !validDay(date) || (flag !== '0' && flag !== '1')) continue;
    const allDay = flag === '1';
    if (allDay ? time !== '' : !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    const title = [...cleanQuestText(rawTitle)].slice(0, CAL_TITLE_MAX).join('').trim();
    if (!title) continue;
    const key = date + '|' + time + '|' + title;
    const cal = calOneLine(rawCal || '', CAL_NAME_MAX);
    if (seen.has(key)) { const p = seen.get(key); if (cal && p.cals && p.cals.length < 4 && !p.cals.includes(cal)) p.cals.push(cal); continue; }
    if (!hasOwn(out, date)) out[date] = [];
    const it = { allDay, time, title, ...(cal ? { cals: [cal] } : {}) };
    seen.set(key, it);
    out[date].push(it);
  }
  let total = 0;
  for (const d of Object.keys(out).sort()) {
    out[d].sort((a, b) => (a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1) || (a.time < b.time ? -1 : a.time > b.time ? 1 : (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)));
    out[d] = out[d].slice(0, CAL_DAY_MAX_EVENTS);
    if (total + out[d].length > CAL_MONTH_MAX_EVENTS) { out[d] = out[d].slice(0, CAL_MONTH_MAX_EVENTS - total); }
    total += out[d].length;
    if (!out[d].length) delete out[d];
  }
  return out;
}

// ---- 하루 상세 읽기(하루 보기를 열었을 때만, 켜져 있을 때만) ----
// 출력: 이벤트마다 <시작 날짜>US<시작 시각|빈 값>US<종일 1|0>US<제목>US<끝 날짜>US<끝 시각|빈 값>US<캘린더 이름>US<장소>US<메모>RS. 시작 날짜·시각은 실제 값 그대로다(앞선 날에 시작한 일정을 이 날 0시로 당기지 않는다:
// 파서가 그 날에 시작하지 않은 것을 버려 달 목록과 같은 일정만 남는다). 모든 글 필드는 먼저 길이를 자르고(제목 200·장소 400·캘린더 이름 200·메모 2000자) clean 이 RS/US 를 제거한다.
// 장소·메모는 missing value 일 수 있어 try 로 읽고 비면 "". 종일 일정의 끝은 배타적(다음 날 0시)이라 1초를 뺀다. 날짜 설정 줄은 숫자 리터럴(검증된 정수)만 들어간다.
const CAL_DAY_TAIL = [
  'tell application "Calendar"',
  'repeat with c in calendars', 'try',
  'set cn to ""', 'try', 'set cn to (name of c) as text', 'if (count of cn) > 200 then set cn to text 1 thru 200 of cn', 'set cn to my clean(cn)', 'end try',
  'set evs to (every event of c whose start date < d1 and end date > d0)',
  'repeat with e in evs', 'try',
  'set sd to start date of e', 'set ed to end date of e', 'set ad to allday event of e', 'set ttl to (summary of e) as text', 'if (count of ttl) > 200 then set ttl to text 1 thru 200 of ttl', 'set ttl to my clean(ttl)',
  'if ad is true then set ed to ed - 1',
  'set lc to ""', 'try', 'set rl to location of e', 'if rl is not missing value then', 'set rl to rl as text', 'if (count of rl) > 400 then set rl to text 1 thru 400 of rl', 'set lc to my clean(rl)', 'end if', 'end try',
  'set nt to ""', 'try', 'set rn to description of e', 'if rn is not missing value then', 'set rn to rn as text', 'if (count of rn) > 2000 then set rn to text 1 thru 2000 of rn', 'set nt to my clean(rn)', 'end if', 'end try',
  'set tm to ""', 'set etm to ""', 'set fl to "1"',
  'if ad is false then', 'set tm to (my p2(hours of sd)) & ":" & (my p2(minutes of sd))', 'set etm to (my p2(hours of ed)) & ":" & (my p2(minutes of ed))', 'set fl to "0"', 'end if',
  'set out to out & (my fmt(sd)) & US & tm & US & fl & US & ttl & US & (my fmt(ed)) & US & etm & US & cn & US & lc & US & nt & RS',
  'end try', 'end repeat', 'end try', 'end repeat',
  'end tell', 'return out',
];
// 하루: d0 = 그 날 0시, d1 = 다음 날 0시. 다음 날짜(연·월·일)는 JS 에서 계산해 d1 에 그대로 넣는다(36시간을 더하는 방식은 자정에 서머타임이 바뀌는 시간대에서 하루가 어긋난다).
// d1 은 먼저 정오로 옮긴 뒤 날짜를 바꾼다(0시인 채로 0시가 없는 날로 옮기면 전날로 밀려 하루가 어긋난다). 그런 시간대(예: America/Santiago·Havana)는 0시가 없어 `set time to 0` 이 전날 23시로 가므로, 일이 기대와 다르면 1시간을 더한다. 날짜 설정 줄만 따로 돌려준다(시험에서 Calendar 없이 실행).
// 월을 바꾸기 전에 1일로 먼저 맞추고 마지막에 일을 정한다.
function calDayDateSetup(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  if (!validDay(String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'))) return null;
  const nx = new Date(Date.UTC(year, month - 1, day + 1));
  return ['set d0 to current date', ...calDateLines('d0', year, month, day), 'copy d0 to d1', ...calDateLines('d1', nx.getUTCFullYear(), nx.getUTCMonth() + 1, nx.getUTCDate())];
}
function calDayScript(year, month, day) {
  const setup = calDayDateSetup(year, month, day);
  if (!setup) return null;
  return [...CAL_PRE, ...setup, ...CAL_DAY_TAIL];
}
const CAL_DAY_DETAIL_MAX_EVENTS = 30; const CAL_DAY_MERGE_MAX = 4;
const CAL_DAY_DETAIL_MAX_BYTES = 512 * 1024;
// ---- 하루 읽기 큐 결정(main 이 쓰는 순수 함수) ----
const CAL_DAY_FRESH_MS = 6000; // 큐에서 차례가 왔을 때 이 시간 안에 요청된 날만 읽는다(열린 날은 5초마다 다시 묻는다)
const CAL_DAY_KEEP_FAILS = 2; const CAL_DAY_KEEP_MS = 15 * 60 * 1000; // 다시 읽기가 실패해도 이전 상세는 연속 2번·15분까지만 남긴다
// 차례가 온 작업을 건너뛸지: 마지막 요청이 너무 오래됐으면(사용자가 이미 떠난 날) true
const calDayJobStale = (reqAt, now) => !Number.isFinite(reqAt) || now - reqAt > CAL_DAY_FRESH_MS;
// 캐시가 가득 찼을 때 버릴 항목: 쉬는 것 중 가장 오래 쓰지 않은 것, 없으면 아직 시작하지 않은 대기 작업 중 가장 오래 요청된 것, 둘 다 없으면 null(읽는 중인 것은 절대 버리지 않는다)
// entries: [[key, { busy, started, used }]]
function calDayVictim(entries) {
  let idle = null, queued = null;
  for (const [k, v] of entries) {
    if (!v.busy) { if (!idle || v.used < idle[1]) idle = [k, v.used]; }
    else if (!v.started) { if (!queued || v.used < queued[1]) queued = [k, v.used]; }
  }
  return idle ? idle[0] : queued ? queued[0] : null;
}
// 다시 읽기가 실패한 뒤의 상태: 이전에 읽은 상세(ok)는 연속 실패가 2번 이하이고 마지막 성공이 15분 안일 때만 유지한다. c: { state, fails(이번 실패 포함), okAt }
function calDayAfterFail(c, now) {
  return c.state === 'ok' && c.fails <= CAL_DAY_KEEP_FAILS && now - c.okAt <= CAL_DAY_KEEP_MS ? 'ok' : 'fail';
}
const CAL_NAME_MAX = 80; const CAL_LOC_MAX = 200; const CAL_NOTES_MAX = 600; const CAL_NOTES_LINES = 20;
const calOneLine = (s, max) => [...(typeof s === 'string' ? s.replace(/[\r\n]+/g, ' ').replace(BAD_CHARS_G, '') : '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
function calNotes(s) {
  if (typeof s !== 'string') return '';
  const lines = s.replace(/\r\n?/g, '\n').replace(/[^\S\n]+$/gm, '').split('\n').map((x) => x.replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '').replace(BAD_CHARS_G, ''));
  let cut = lines.length > CAL_NOTES_LINES;
  let t = lines.slice(0, CAL_NOTES_LINES).join('\n').trim();
  const cp = [...t];
  if (cp.length > CAL_NOTES_MAX) { t = cp.slice(0, CAL_NOTES_MAX).join('').trimEnd(); cut = true; }
  return t && cut ? t + '…' : t;
}
// 하루 상세 출력 -> [{allDay, time, title, endDay, endTime, cal, loc, notes, more?}] (그 날에 시작하는 것만; 종일 먼저·시각순; 최대 30개). endDay 는 끝이 더 뒤 날일 때만 'YYYY-MM-DD', 아니면 ''.
// 같은 시각·같은 제목은 한 행으로 합쳐 달 목록과 같은 수를 유지하고, 다른 캘린더의 상세(끝·캘린더·장소·메모)는 more 에 모은다(첫 블록 포함 최대 4개, 완전히 같은 블록은 버림).
// 입력이 문자열이 아니거나 상한을 넘거나 날짜 인자가 잘못이면 null(읽기 실패)이고, 정상인데 일정이 없으면 []다.
function parseCalendarDay(text, year, month, day) {
  const ds = Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) ? String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0') : null;
  if (!ds || year < 2000 || year > 2100 || !validDay(ds) || typeof text !== 'string' || text.length > CAL_DAY_DETAIL_MAX_BYTES) return null;
  const timeOk = (x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
  const seen = new Map(); const out = [];
  for (const rec of text.split('\x1e')) {
    const f = rec.replace(/^[\r\n]+/, '').split('\x1f');
    if (f.length !== 9) continue;
    const [date, time, flag, rawTitle, endDate, endTime, rawCal, rawLoc, rawNotes] = f;
    if (date !== ds || !validDay(endDate) || (flag !== '0' && flag !== '1')) continue;
    const allDay = flag === '1';
    if (allDay ? time !== '' || endTime !== '' : !timeOk(time) || !timeOk(endTime)) continue;
    const title = [...cleanQuestText(rawTitle)].slice(0, CAL_TITLE_MAX).join('').trim();
    if (!title) continue;
    const key = time + '|' + title;
    const blk = { endDay: endDate > ds ? endDate : '', endTime, cal: calOneLine(rawCal, CAL_NAME_MAX), loc: calOneLine(rawLoc, CAL_LOC_MAX), notes: calNotes(rawNotes) };
    const prev = seen.get(key);
    if (prev) { // 같은 일정이 다른 캘린더에도 있으면 한 행으로 두고 상세만 모은다
      const all = [prev, ...(prev.more || [])];
      if (all.length < CAL_DAY_MERGE_MAX && !all.some((b) => b.endDay === blk.endDay && b.endTime === blk.endTime && b.cal === blk.cal && b.loc === blk.loc && b.notes === blk.notes)) (prev.more || (prev.more = [])).push(blk);
      continue;
    }
    const ev = { allDay, time, title, ...blk }; seen.set(key, ev); out.push(ev);
  }
  out.sort((a, b) => (a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1) || (a.time < b.time ? -1 : a.time > b.time ? 1 : (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)));
  return out.slice(0, CAL_DAY_DETAIL_MAX_EVENTS);
}

// ---- 캘린더 도우미(maru-cal, EventKit) 순수 함수 ----
// 도우미가 있으면 osascript 대신 쓴다. 인자는 검증된 정수에서만 만든다(셸 없이 execFile 의 인자 배열로 전달).
const CAL_HELPER_FIRST_MS = 70000; // 권한 창이 뜰 수 있는 첫 호출(도우미 안의 대기 상한 60초보다 길다)
const CAL_HELPER_MS = 10000; // 권한이 확인된 뒤
const CAL_OSA_MS = 90000; // 도우미가 없을 때 osascript 폴백(느린 것이 알려져 있다)
// kind: 'today' | 'month' | 'day' -> 인자 배열, 잘못이면 null
function calHelperArgs(kind, year, month, day) {
  const int = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  if (kind === 'today') return ['today'];
  if (kind === 'reminders') return ['reminders'];
  if (kind === 'lists-calendar') return ['lists', 'calendar'];
  if (kind === 'lists-reminders') return ['lists', 'reminders'];
  if (kind === 'month') return int(year, 2000, 2100) && int(month, 1, 12) ? ['month', String(year), String(month)] : null;
  if (kind === 'day') {
    if (!int(year, 2000, 2100) || !int(month, 1, 12) || !int(day, 1, 31)) return null;
    return validDay(String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0')) ? ['day', String(year), String(month), String(day)] : null;
  }
  return null;
}
// 도우미 `maru-cal lists calendar|reminders` 출력 -> 목록 이름 배열(정리·중복 없음·최대 200개). 설정 「칸별 목록」의 선택지
function parseListNames(text) {
  if (typeof text !== 'string' || text.length > CAL_MAX_BYTES) return [];
  const clean = (n) => [...n.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 80).join('').trim();
  const out = [];
  for (const rec of text.split('\x1e')) { const n = clean(rec); if (n && !out.includes(n) && out.length < 200) out.push(n); }
  return out;
}
// ---- 미리 알림(Reminders) ----
// 도우미 `maru-cal reminders` 출력 -> [{ date:'YYYY-MM-DD', time:'HH:MM'|'', title, list, when:'overdue'|'today'|'tomorrow'|'later' }]
// 끝내지 않은 것 중 마감이 7일 전부터 60일 뒤까지(도우미가 거른다). 마감순, 최대 REM_MAX 개. 형식이 틀린 레코드는 버린다. 메모리에만 둔다.
const REM_MAX = 40; // 도우미 상한과 같다(위젯은 앞 5개만 보이고 나머지는 개수로)
const REM_LIST_MAX = 40;
function parseReminders(text, now = new Date()) {
  if (typeof text !== 'string' || text.length > CAL_MAX_BYTES) return [];
  const today = ymd(now);
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const seen = new Set();
  const list = [];
  for (const rec of text.split('\x1e')) {
    const f = rec.replace(/^[\r\n]+/, '').split('\x1f');
    if (f.length !== 4) continue;
    const [date, time, rawTitle, rawList] = f;
    if (!validDay(date) || (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) continue;
    const title = [...cleanQuestText(rawTitle)].slice(0, CAL_TITLE_MAX).join('').trim();
    if (!title) continue;
    const lst = [...cleanQuestText(rawList)].slice(0, REM_LIST_MAX).join('').trim();
    const key = date + '|' + time + '|' + title;
    if (seen.has(key)) continue;
    seen.add(key);
    const past = date < today || (date === today && time !== '' && time < hm);
    const when = past ? 'overdue' : date === today ? 'today' : date === tomorrow ? 'tomorrow' : 'later';
    list.push({ date, time, title, list: lst, when });
  }
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || ((a.time || '00:00') < (b.time || '00:00') ? -1 : (a.time || '00:00') > (b.time || '00:00') ? 1 : 0));
  return list.slice(0, REM_MAX);
}
// 도우미 종료 코드 -> 'ok' | 'perm'(권한 없음) | 'fail'. null(시간 초과로 죽음 등)도 fail.
function calHelperExit(code) { return code === 0 ? 'ok' : code === 3 ? 'perm' : 'fail'; }
// `maru-cal status` 한 단어 -> 'ok' | 'denied' | 'ask'(첫 읽기 때 시스템이 묻는다) | 'unknown'
function calStatusWord(out) {
  const w = typeof out === 'string' ? out.trim() : '';
  return w === 'authorized' ? 'ok' : w === 'denied' || w === 'restricted' ? 'denied' : w === 'notDetermined' ? 'ask' : 'unknown';
}
// 읽기 방식 선택: 패키징된 앱이거나 소스 실행 + 개발용 옵트인(devOptIn)일 때만, 도우미가 일반 파일(심볼릭 링크 아님)·실행 가능·소유자 확인(owned)이고 (패키징 시) 앱 Resources 안에 있으면 'helper', 아니면 'osascript'.
// i = { helper: 경로, isFile, executable, owned, packaged, devOptIn, realHelper, realResources }
function calChooseReader(i) {
  if (!i || typeof i.helper !== 'string' || !i.helper || i.isFile !== true || i.executable !== true || i.owned !== true) return 'osascript';
  if (!i.packaged && i.devOptIn !== true) return 'osascript';
  if (i.packaged && !pathInside(i.realHelper, i.realResources)) return 'osascript';
  return 'helper';
}

// @MX:ANCHOR [mem-edit-diff] 기억 「말로 고치기」 뒤 바뀐 줄(전/후)을 만든다
// @MX:SPEC docs/specs/memory-loop.md
// memEditDiff(전, 후, 최대 줄) -> { rows: [{ k: '-'|'+', s }], more }. 같은 줄은 빼고 바뀐 줄만 차례대로 낸다(줄 단위 LCS).
// 줄이 많으면(각 400줄 넘음) 앞뒤 같은 부분만 깎아 비교한다. 각 줄은 memvLine 으로 무해화한다.
const MEM_EDIT_DIFF_MAX = 40;
function memEditDiff(before, after, max) {
  const lim = Number.isInteger(max) && max > 0 ? max : MEM_EDIT_DIFF_MAX;
  const a = String(before == null ? '' : before).replace(/\r\n?/g, '\n').split('\n');
  const b = String(after == null ? '' : after).replace(/\r\n?/g, '\n').split('\n');
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const x = a.slice(p, a.length - q); const y = b.slice(p, b.length - q);
  const out = [];
  if (x.length > 400 || y.length > 400) { x.forEach((s) => out.push({ k: '-', s })); y.forEach((s) => out.push({ k: '+', s })); }
  else {
    const n = x.length; const m = y.length; const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0; let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) out.push({ k: '-', s: x[i++] }); // 같으면 뺀 줄을 먼저(전 → 후 순서)
      else out.push({ k: '+', s: y[j++] });
    }
  }
  return { rows: out.slice(0, lim).map((r) => ({ k: r.k, s: memvLine(r.s, 300) })), more: Math.max(0, out.length - lim) };
}

const api = {
  memEditDiff, MEM_EDIT_DIFF_MAX,
  memFreshness, memTrust, localToday, memSourceUrl, memViewSlug, memScopes, memSlugParse, mergeMemoryScopes, buildMemoryModel, readMemoryFiles, buildMemoryGraph, simulateGraph, fitGraph, layoutGraph, GRAPH_DRIFT_AMP, GRAPH_DT_MAX_MS, graphDrift, graphStep,
  GRAPH_WHEEL_SCROLL, GRAPH_WHEEL_PINCH, GRAPH_WHEEL_MAX_STEP, graphWheelFactor, graphSettle, GRAPH_LABEL_ALL_MAX, graphLabelCount, graphLabelOrder,
  graphLabelOpacity, graphEaseView, memoryDisplay, MEM_TOAST_MAX, MEM_TOAST_TRIES, MEM_TOAST_MS, MEM_TOAST_POLL_MS, memNewNames, memFileNames, memChangedNames, MEM_UPD_WINDOW_MS, memUpdPick, memToastView,
  MEM_UPD_NEAR_MS, MEM_UPD_FRESH_MS, memUpdVerdict, memorySearchText, filterMemories, projectOpenTodos, buildProjectDetail, confirmClose, confirmRestart,
  closeRequestAction, lookupWs, ringFrameInterval, WS_STATES, traySummary, trayTitle, trayTodoTitles, trayMenuModel, TRAY_RUN_N, TRAY_RUN_MS, TRAY_FRAME_NAMES,
  trayFrame, trayAnimates, trayIconPath, HOOK_SCRIPTS, HOOK_EVENTS, hookStatus, parseAuthStatus, cleanBlock, parseInstallSections, cleanVersion,
  sanitizeUpdate, updCtaView, updKeepAvailable, SET_GROUPS, settingsRowBad, settingsShows, settingsGroups, SETTINGS_PANES, settingsPaneUrl, CAL_SCRIPT, calMonthDateSetup, calMonthScript, parseCalendarOutput,
  parseCalendarMonth, calDayDateSetup, calDayScript, CAL_DAY_FRESH_MS, calDayJobStale, calDayVictim, calDayAfterFail, calNotes, parseCalendarDay,
  CAL_HELPER_FIRST_MS, CAL_HELPER_MS, CAL_OSA_MS, calHelperArgs, calHelperExit, parseListNames, calStatusWord, calChooseReader, REM_MAX, parseReminders,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
