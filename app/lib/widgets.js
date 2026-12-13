'use strict';
// @MX:NOTE 사용자 위젯(자연어로 만든 위젯) 판정. 꾸러미 이름·경로 규칙·digest·격리 프레임 주소·출처 읽기. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/widgets.md
// 화면 파일의 규칙(색·바깥 연결·API)은 scripts/widgets.py check 가 본다. 여기는 앱이 설치·불러오기·데이터 읽기 때 다시 보는 것만 둔다.
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

const WIDGET_ID_RE = /^u-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WIDGET_ID_MAX = 40;
const WIDGET_FILES = ['index.html', 'widget.json']; // digest 순서(이름 순)
const WIDGET_FILE_MAX = { 'widget.json': 8 * 1024, 'index.html': 48 * 1024 };
const WIDGET_KEYS = ['v', 'id', 'name', 'description', 'size', 'refresh', 'sources', 'options', 'sample'];
const WIDGET_SIZES = ['s', 'm', 'l'];
const WIDGET_REFRESH_MIN = 60; const WIDGET_REFRESH_MAX = 86400;
const WIDGET_SOURCE_NAME_RE = /^[a-z][a-z0-9_]{0,23}$/;
const WIDGET_SOURCES_MAX = 6;
const WIDGET_MARU_KEYS = ['today', 'todos', 'approvals', 'schedules'];
const WIDGET_DIR_LIMIT_MAX = 50;
const WIDGET_FILE_TEXT_MAX = 16 * 1024; // file 출처가 넘기는 글의 상한
const WIDGET_FORCE_MS = 10 * 1000; // refresh 메시지로 다시 읽는 최소 간격
const WIDGET_MAX = 12; // 칩 선반에 붙는 사용자 위젯 수
const WIDGET_PATH_MAX = 200;
const WIDGET_SECRET_RE = /(secret|credential|password|passwd|token|keychain|private|ssh|gnupg|gpg|wallet)/i;
const WIDGET_SECRET_EXT = ['.pem', '.key', '.p12', '.pfx', '.kdbx', '.env', '.keychain', '.keychain-db', '.asc'];
// 몸통에 넘기는 토큰. 보라(--accent 계열)·주황(--or 계열)은 넘기지 않는다(틀과 신호에만 쓴다)
const WIDGET_THEME_TOKENS = ['--ink', '--soft', '--mute', '--line', '--line2', '--box', '--box2', '--pos', '--neg', '--warn', '--data', '--sans', '--mono', '--serif'];
// 위젯 문서의 CSP(응답 머리). 스크립트는 문서 안의 것과 앱 런타임만, 연결·프레임·폼·이미지 주소는 모두 막는다
const WIDGET_FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' maru-mm://wg/_rt/runtime.js; style-src 'unsafe-inline' maru-mm://wg/_rt/runtime.css; img-src data:; font-src 'none'; connect-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const WIDGET_RT_TAGS = '<link rel="stylesheet" href="maru-mm://wg/_rt/runtime.css"><script src="maru-mm://wg/_rt/runtime.js"></script>';

const validWidgetId = (id) => typeof id === 'string' && id.length <= WIDGET_ID_MAX && WIDGET_ID_RE.test(id);
const ctrl = (s) => /[\u0000-\u001f\u007f]/.test(s);
const isScalar = (v) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15);
const plainObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

// 출처 경로 규칙(scripts/widgets.py path_error 와 같다). home·dataDir 는 실제 경로. 맞으면 null, 아니면 이유 코드
// @MX:ANCHOR [widget-path] 위젯 파일 출처가 읽을 수 있는 경로인가
// @MX:SPEC docs/specs/widgets.md
function widgetPathError(p, home, dataDir) {
  if (typeof p !== 'string' || !p.startsWith('~/') || p.length > WIDGET_PATH_MAX || p.includes('\\') || p.includes('\0')) return 'shape';
  let segs = p.slice(2).split('/'); if (segs.length && segs[segs.length - 1] === '') segs = segs.slice(0, -1);
  if (!segs.length) return 'home';
  for (const s of segs) {
    if (s === '' || s === '.' || s === '..' || s.startsWith('.')) return 'hidden';
    const low = s.toLowerCase();
    if (WIDGET_SECRET_RE.test(s) || WIDGET_SECRET_EXT.some((x) => low.endsWith(x))) return 'secret';
  }
  if (segs[0].toLowerCase() === 'library') return 'library'; // 맥의 기본 디스크는 대소문자를 가리지 않는다
  if (typeof home === 'string' && typeof dataDir === 'string' && dataDir) {
    const real = [home.replace(/\/+$/, ''), ...segs].join('/').toLowerCase(); const dd = dataDir.toLowerCase();
    if (real === dd || real.startsWith(dd + '/') || dd.startsWith(real + '/')) return 'data';
  }
  return null;
}
// 실제 경로(링크를 푼 뒤)가 다시 규칙에 맞는가: home 아래이고, 홈 기준 상대 경로가 같은 규칙을 통과한다
function widgetRealOk(real, home, dataDir) {
  if (typeof real !== 'string' || typeof home !== 'string') return false;
  const h = home.replace(/\/+$/, '');
  if (!real.startsWith(h + '/')) return false;
  return widgetPathError('~/' + real.slice(h.length + 1), home, dataDir) === null;
}

// widget.json 글 -> 정리된 정의 | null. 앱은 설치·불러오기 때 이것으로 다시 본다(검사기 결과를 믿지 않는다)
// @MX:ANCHOR [widget-manifest] 위젯 정의(widget.json)를 엄격히 읽는다
// @MX:SPEC docs/specs/widgets.md
function parseWidgetManifest(text, folderId, home, dataDir) {
  let m; try { m = JSON.parse(text); } catch { return null; }
  if (!plainObj(m) || Object.keys(m).some((k) => !WIDGET_KEYS.includes(k))) return null;
  if (m.v !== 1 || !validWidgetId(m.id) || (folderId !== undefined && m.id !== folderId)) return null;
  if (typeof m.name !== 'string' || ctrl(m.name) || m.name.trim().length < 1 || m.name.length > 40) return null;
  const desc = m.description === undefined ? '' : m.description;
  if (typeof desc !== 'string' || desc.length > 200 || ctrl(desc)) return null;
  if (!WIDGET_SIZES.includes(m.size)) return null;
  if (!Number.isInteger(m.refresh) || m.refresh < WIDGET_REFRESH_MIN || m.refresh > WIDGET_REFRESH_MAX) return null;
  if (!plainObj(m.sources)) return null;
  const names = Object.keys(m.sources); if (names.length < 1 || names.length > WIDGET_SOURCES_MAX) return null;
  const sources = {};
  for (const k of names) {
    const s = m.sources[k]; if (!WIDGET_SOURCE_NAME_RE.test(k) || !plainObj(s)) return null;
    const keys = Object.keys(s).sort().join(',');
    if (s.type === 'maru') { if (keys !== 'key,type' || !WIDGET_MARU_KEYS.includes(s.key)) return null; sources[k] = { type: 'maru', key: s.key }; continue; }
    if (s.type === 'file') { if (keys !== 'path,type' || widgetPathError(s.path, home, dataDir)) return null; sources[k] = { type: 'file', path: s.path }; continue; }
    if (s.type === 'dir') {
      if ((keys !== 'path,type' && keys !== 'limit,path,type') || widgetPathError(s.path, home, dataDir)) return null;
      const lim = s.limit === undefined ? 20 : s.limit; if (!Number.isInteger(lim) || lim < 1 || lim > WIDGET_DIR_LIMIT_MAX) return null;
      sources[k] = { type: 'dir', path: s.path, limit: lim }; continue;
    }
    return null; // https GET·명령·GitHub·MCP 는 다음 단계
  }
  const opts = m.options === undefined ? {} : m.options;
  if (!plainObj(opts) || Object.keys(opts).length > 12 || !Object.entries(opts).every(([k, v]) => WIDGET_SOURCE_NAME_RE.test(k) && isScalar(v) && (typeof v !== 'string' || v.length <= 200))) return null;
  const sample = m.sample === undefined ? {} : m.sample;
  if (!plainObj(sample) || Object.keys(sample).some((k) => !sources[k]) || JSON.stringify(sample).length > 8 * 1024) return null;
  return { id: m.id, name: m.name.trim(), description: desc, size: m.size, refresh: m.refresh, sources, options: opts, sample };
}

// 꾸러미 바이트의 digest(scripts/widgets.py digest_of 와 같다): 이름 순으로 이름\0길이\0바이트의 sha256
// @MX:ANCHOR [widget-digest] 승인을 묶는 꾸러미 digest
// @MX:SPEC docs/specs/widgets.md
function widgetDigest(blobs) {
  const crypto = require('crypto'); const h = crypto.createHash('sha256');
  for (const n of WIDGET_FILES) { const b = blobs && blobs[n]; if (!Buffer.isBuffer(b)) return null; h.update(Buffer.concat([Buffer.from(n + '\0' + b.length + '\0'), b])); }
  return h.digest('hex');
}

// 꾸러미 폴더를 읽는다: 링크 아닌 진짜 폴더, 파일은 정확히 두 개, 보통 파일, 크기 상한. -> { blobs } | { error }
function readWidgetPackage(dir) {
  const fs = require('fs'); const path = require('path');
  let st; try { st = fs.lstatSync(dir); } catch { return { error: 'missing' }; }
  if (!st.isDirectory() || st.isSymbolicLink()) return { error: 'shape' };
  let names; try { names = fs.readdirSync(dir).sort(); } catch { return { error: 'missing' }; }
  if (names.join('\n') !== WIDGET_FILES.join('\n')) return { error: 'files' };
  const blobs = {};
  for (const n of WIDGET_FILES) {
    let fd = null;
    try {
      fd = fs.openSync(path.join(dir, n), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const f = fs.fstatSync(fd); if (!f.isFile() || f.size > WIDGET_FILE_MAX[n]) return { error: 'files' };
      const buf = Buffer.alloc(f.size); let off = 0; while (off < f.size) { const k = fs.readSync(fd, buf, off, f.size - off, off); if (k <= 0) break; off += k; }
      blobs[n] = buf.subarray(0, off);
    } catch { return { error: 'files' }; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
  }
  return { blobs };
}

// 승인한 digest 와 같은 바이트만 설치한다. dstBase/<id> 가 이미 있으면 덮어쓰지 않는다. 임시 폴더에 쓰고 이름을 바꾼다
// @MX:ANCHOR [widget-install] 제안 꾸러미를 승인한 digest 그대로 설치한다
// @MX:SPEC docs/specs/widgets.md
function installWidgetPackage(srcDir, dstBase, id, expectDigest) {
  const fs = require('fs'); const path = require('path');
  if (!validWidgetId(id) || typeof expectDigest !== 'string' || !/^[0-9a-f]{64}$/.test(expectDigest)) return { ok: false, reason: 'invalid' };
  const r = readWidgetPackage(srcDir); if (r.error) return { ok: false, reason: 'invalid' };
  if (widgetDigest(r.blobs) !== expectDigest) return { ok: false, reason: 'changed' };
  const dst = path.join(dstBase, id);
  try { fs.lstatSync(dst); return { ok: false, reason: 'exists' }; } catch { /* 없음: 계속 */ }
  const tmp = path.join(dstBase, '.tmp-' + id + '-' + process.pid + '-' + Date.now());
  try {
    fs.mkdirSync(dstBase, { recursive: true, mode: 0o700 });
    fs.mkdirSync(tmp, { mode: 0o700 });
    for (const n of WIDGET_FILES) fs.writeFileSync(path.join(tmp, n), r.blobs[n], { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, dst);
  } catch { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 무시 */ } return { ok: false, reason: 'write' }; }
  return { ok: true, digest: expectDigest };
}

// 승인 기록(앱의 userData, 저장소 밖): { version: 1, widgets: { <id>: { digest, at } } }
function parseWidgetApprovals(text) {
  let o; try { o = JSON.parse(text); } catch { return {}; }
  if (!plainObj(o) || o.version !== 1 || !plainObj(o.widgets)) return {};
  const out = {};
  for (const [id, v] of Object.entries(o.widgets)) if (validWidgetId(id) && plainObj(v) && typeof v.digest === 'string' && /^[0-9a-f]{64}$/.test(v.digest)) out[id] = { digest: v.digest, at: Number(v.at) || 0 };
  return out;
}
// 설치된 꾸러미를 화면에 올려도 되는가: 승인 기록이 있고 지금 바이트의 digest 가 같다
const widgetApproved = (approvals, id, digest) => !!(approvals && approvals[id] && typeof digest === 'string' && approvals[id].digest === digest);

// 격리 프레임 주소 -> { kind: 'rt'|'installed'|'preview', id?, file } | null. 정해진 모양만 받는다(경로를 이어 붙이지 않는다)
// @MX:ANCHOR [widget-frame-key] 위젯 프레임 주소를 판정한다
// @MX:SPEC docs/specs/widgets.md
function widgetFrameKey(u) {
  if (typeof u !== 'string' || u.length > 200) return null;
  if (u === 'maru-mm://wg/_rt/runtime.js') return { kind: 'rt', file: 'runtime.js' };
  if (u === 'maru-mm://wg/_rt/runtime.css') return { kind: 'rt', file: 'runtime.css' };
  let m = /^maru-mm:\/\/wg\/_p\/([a-z0-9-]+)\/index\.html(?:\?v=[0-9a-f]{8,64})?$/.exec(u);
  if (m && validWidgetId(m[1])) return { kind: 'preview', id: m[1], file: 'index.html' };
  m = /^maru-mm:\/\/wg\/([a-z0-9-]+)\/index\.html(?:\?v=[0-9a-f]{8,64})?$/.exec(u);
  if (m && validWidgetId(m[1])) return { kind: 'installed', id: m[1], file: 'index.html' };
  return null;
}
const widgetFrameUrl = (id, digest, preview) => 'maru-mm://wg/' + (preview ? '_p/' : '') + id + '/index.html?v=' + String(digest || '').slice(0, 16);
// 위젯 문서 앞에 앱 런타임을 붙인다(<head> 바로 뒤, 없으면 맨 앞). 위젯 글은 바꾸지 않는다
function widgetWrapHtml(html) {
  const s = String(html);
  const m = /<head\b[^>]*>/i.exec(s);
  if (m) return s.slice(0, m.index + m[0].length) + WIDGET_RT_TAGS + s.slice(m.index + m[0].length);
  return WIDGET_RT_TAGS + s;
}

// 위젯 → 앱 메시지 판정: ready·resize·refresh 만. 그 밖은 null
function widgetMsgIn(d) {
  if (!plainObj(d)) return null;
  if (d.t === 'ready' || d.t === 'refresh') return { t: d.t };
  if (d.t === 'resize' && Number.isFinite(d.h)) return { t: 'resize', h: Math.max(0, Math.min(4000, Math.round(d.h))) };
  return null;
}

// ---- 출처 읽기(main 이 부른다. 모델을 부르지 않는다) ----
// dir: 이름·크기·바뀐 시각만(내용 없음). 숨은 이름·비밀 같은 이름은 뺀다. 새것부터 limit 개
function readWidgetDir(real, limit) {
  const fs = require('fs'); const path = require('path');
  let names; try { names = fs.readdirSync(real); } catch { return { error: 'missing' }; }
  const items = [];
  for (const n of names) {
    if (n.startsWith('.') || WIDGET_SECRET_RE.test(n) || WIDGET_SECRET_EXT.some((x) => n.toLowerCase().endsWith(x))) continue;
    let st; try { st = fs.lstatSync(path.join(real, n)); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    items.push({ name: n.slice(0, 200), mtime: Math.round(st.mtimeMs), size: st.isFile() ? st.size : 0, dir: st.isDirectory() });
    if (items.length > 2000) break;
  }
  items.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? -1 : 1));
  return { total: items.length, items: items.slice(0, limit) };
}
function readWidgetFile(real) {
  const fs = require('fs');
  let fd = null;
  try {
    fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd); if (!st.isFile()) return { error: 'shape' };
    const len = Math.min(st.size, WIDGET_FILE_TEXT_MAX); const buf = Buffer.alloc(len); const n = fs.readSync(fd, buf, 0, len, 0);
    return { text: buf.toString('utf8', 0, n), size: st.size, mtime: Math.round(st.mtimeMs), truncated: st.size > WIDGET_FILE_TEXT_MAX };
  } catch { return { error: 'missing' }; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* 무시 */ } }
}
// 정의 하나의 출처를 모두 읽는다. ctx: { home, dataDir, maru: { today, todos, approvals, schedules } }. -> { <이름>: 값 }
// @MX:ANCHOR [widget-read-sources] 위젯 데이터는 main 이 출처에서 직접 읽는다(Claude 를 부르지 않는다)
// @MX:SPEC docs/specs/widgets.md
function readWidgetSources(def, ctx) {
  const fs = require('fs');
  const out = {};
  for (const [name, s] of Object.entries(def.sources)) {
    if (s.type === 'maru') { out[name] = ctx.maru && ctx.maru[s.key] !== undefined ? ctx.maru[s.key] : null; continue; }
    if (widgetPathError(s.path, ctx.home, ctx.dataDir)) { out[name] = { error: 'refused' }; continue; }
    let real; try { real = fs.realpathSync(ctx.home + '/' + s.path.slice(2)); } catch { out[name] = { error: 'missing' }; continue; }
    if (!widgetRealOk(real, ctx.home, ctx.dataDir)) { out[name] = { error: 'refused' }; continue; } // 링크로 규칙 밖을 가리키면 읽지 않는다
    out[name] = s.type === 'dir' ? readWidgetDir(real, s.limit) : readWidgetFile(real);
  }
  return out;
}

// ---- 위젯 만들기 창(widgets R16~R19): 화면 없는 모델(도구 없음)이 낸 글에서 꾸러미 두 파일을 뽑는다 ----
const WIDGET_GEN_REQ_MAX = 1000; // 사용자 요청 글자 상한
// 모델에게 줄 글: 지시문 + 요청(+ 고칠 때 지금 꾸러미와 검사 결과). 요청·꾸러미 글은 데이터 블록에 넣고 블록을 닫는 글자는 바꾼다
// @MX:ANCHOR [widget-gen-prompt] 위젯 만들기 창의 모델 입력
// @MX:SPEC docs/specs/widgets.md
function buildWidgetGenPrompt(instructions, req, prev, errors, lang) {
  const esc = (s) => String(s || '').replace(/<\/(request|current|errors|widget-json|widget-html)/gi, '<\\/$1');
  let out = `${String(instructions || '').trim()}\n\n<lang>${lang === 'en' ? 'en' : 'ko'}</lang>\n\n<request>\n${esc(req).slice(0, WIDGET_GEN_REQ_MAX * 2)}\n</request>\n`;
  if (prev && typeof prev.json === 'string' && typeof prev.html === 'string') out += `\n<current>\n<widget-json>\n${esc(prev.json)}\n</widget-json>\n<widget-html>\n${esc(prev.html)}\n</widget-html>\n</current>\n`;
  if (Array.isArray(errors) && errors.length) out += `\n<errors>\n${esc(errors.slice(0, 20).map((e) => '- ' + String(e).slice(0, 200)).join('\n'))}\n</errors>\n`;
  return out;
}
// 모델 출력 → { json, html, name } 또는 null. id 는 앱이 정한다(모델이 쓴 id 를 덮는다). 블록이 하나라도 없거나 상한을 넘으면 null
// @MX:ANCHOR [widget-gen-parse] 모델 출력에서 꾸러미 두 파일을 뽑는다
// @MX:SPEC docs/specs/widgets.md
function parseWidgetGenOutput(text, id) {
  if (typeof text !== 'string' || !validWidgetId(id)) return null;
  const pick = (tag) => { const m = text.match(new RegExp(`<${tag}>\\s*\\n([\\s\\S]*?)\\n\\s*</${tag}>`)); return m ? m[1].replace(/^```[a-z]*\n|\n```$/g, '') : null; };
  const j = pick('widget-json'); const h = pick('widget-html');
  if (j == null || h == null || !h.trim()) return null;
  let o; try { o = JSON.parse(j); } catch { return null; }
  if (!plainObj(o)) return null;
  o.id = id; o.v = 1;
  const json = JSON.stringify(o, null, 2) + '\n'; const html = h.replace(/\s*$/, '\n');
  const bl = (s) => new TextEncoder().encode(s).length;
  if (bl(json) > WIDGET_FILE_MAX['widget.json'] || bl(html) > WIDGET_FILE_MAX['index.html']) return null;
  return { json, html, name: typeof o.name === 'string' ? o.name.slice(0, 40) : '' };
}
// 새 위젯 id: 이름에서 영문·숫자만 따고, 없으면 u-w-<시각>. taken 에 있으면 끝에 -2, -3 …
function widgetGenId(name, taken, now) {
  const has = (x) => taken && (taken instanceof Set ? taken.has(x) : taken.includes(x));
  const words = String(name || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  let base = 'u-' + (words.length ? words.join('-') : 'w-' + Number(now || Date.now()).toString(36));
  if (base.length > 34) base = base.slice(0, 34).replace(/-+$/, '');
  if (!validWidgetId(base)) base = 'u-w-' + Number(now || Date.now()).toString(36);
  if (!has(base)) return base;
  for (let i = 2; i < 100; i++) if (!has(base + '-' + i)) return base + '-' + i;
  return 'u-w-' + Number(now || Date.now()).toString(36);
}

const api = {
  WIDGET_GEN_REQ_MAX, buildWidgetGenPrompt, parseWidgetGenOutput, widgetGenId,
  WIDGET_ID_RE, WIDGET_FILES, WIDGET_FILE_MAX, WIDGET_SIZES, WIDGET_MARU_KEYS, WIDGET_THEME_TOKENS, WIDGET_FRAME_CSP, WIDGET_FORCE_MS, WIDGET_MAX, WIDGET_REFRESH_MIN,
  validWidgetId, widgetPathError, widgetRealOk, parseWidgetManifest, widgetDigest, readWidgetPackage, installWidgetPackage, parseWidgetApprovals, widgetApproved,
  widgetFrameKey, widgetFrameUrl, widgetWrapHtml, widgetMsgIn, readWidgetSources,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
