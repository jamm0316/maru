'use strict';
// @MX:NOTE 앱 오류 기록과 진단 파일의 순수 함수: 오류에서 대화·경로를 걷어 내 한 줄로 만들기, 되풀이 거르기, 진단 글 짜기
// @MX:SPEC docs/specs/diag.md
// 앱이 켜지다 죽을 때도 써야 하므로 다른 lib 조각에 기대지 않는다. Part of the lib module: Node 는 require, 렌더러는 script 태그로 읽는다.
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

const DIAG_KINDS = ['start', 'end', 'unclean', 'main', 'promise', 'page', 'page-promise', 'page-gone', 'page-dead', 'page-hang', 'helper-gone'];
const DIAG_FILE_MAX = 512 * 1024; // 넘으면 .1 로 한 번 민다
const DIAG_SAME_MAX = 3; // 같은 오류는 한 시간에 이만큼만
const DIAG_HOUR_MAX = 200; // 모두 합쳐 한 시간에 이만큼만
const DIAG_TEXT_LINES = 500; // 진단 파일에 넣는 줄 수(새것부터)
const DIAG_HOUR_MS = 3600 * 1000;

// 남겨도 되는 오류 글의 모양. 엔진·시스템이 만드는 정해진 글과 코드의 이름뿐이다
const DIAG_ID = "[A-Za-z_$][\\w$]{0,40}";
const DIAG_SAFE = [
  `Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)(?: \\((?:reading|setting) '${DIAG_ID}'\\))?`,
  `Cannot access '${DIAG_ID}' before initialization`,
  `${DIAG_ID}(?:\\.${DIAG_ID}|\\(\\.\\.\\.\\)){0,6} is not (?:a function|a constructor|defined|iterable)`,
  "Failed to execute '[A-Za-z]{1,40}' on '[A-Za-z]{1,40}'",
  'Assignment to constant variable', 'Maximum call stack size exceeded', 'Invalid (?:array|string) length', 'Invalid time value', 'Array buffer allocation failed',
  'Object has been destroyed', 'An object could not be cloned', 'Render frame was disposed', 'ResizeObserver loop', 'Script error',
  'E[A-Z0-9]{2,20}: [a-z][a-z -]{2,60}, [a-z]{2,12}(?![a-z])', '(?:spawn|write|read|connect|kill|listen|bind) E[A-Z0-9]{2,20}(?![A-Za-z0-9])',
].map((p) => new RegExp('^(?:' + p + ')'));
// @MX:ANCHOR [diag-scrub] 오류 글은 아는 모양(DIAG_SAFE)에 맞는 앞부분만 남기고, 나머지는 「…」로 바꾼다
// @MX:SPEC docs/specs/diag.md
// @MX:WARN 「모르는 글은 가려서 남기기」로 바꾸지 않는다
// @MX:REASON 오류 글에는 읽던 글, 명령 인자(대화 글), 회사 주소, 짧은 토큰이 어떤 모양으로든 들어올 수 있어 가리는 규칙으로는 다 막지 못한다
function diagScrub(msg) {
  const s = String(msg === undefined || msg === null ? '' : msg).slice(0, 1000).replace(/^Uncaught (?:\(in promise\) )?(?:[A-Za-z]{1,30}: )?/, '');
  if (!s) return '';
  if (/^Command failed/.test(s)) return 'Command failed';
  if (/ is not valid JSON|^Unexpected (?:end of JSON|token|non-whitespace)|in JSON at position/.test(s)) return 'Invalid JSON';
  for (const re of DIAG_SAFE) { const m = re.exec(s); if (m) return m[0] + (m[0].length < s.length ? '…' : ''); }
  return '…';
}
// 스택은 앱 파일의 이름과 자리만 남긴다: 「fn renderer.js:12:3」. 폴더는 버린다
function diagFrames(stack) {
  const out = [];
  for (const line of String(stack || '').slice(0, 20000).split('\n')) {
    const m = /^\s*at (?:(.{1,200}?) \()?(?:.*[\\/])?([\w-]{1,60}\.[cm]?js):(\d{1,7}):(\d{1,7})\)?$/.exec(line);
    if (!m) continue;
    const fn = m[1] && /^(?:async |new )?[\w$.<>]{1,60}(?: \[as [\w$]{1,40}\])?$/.test(m[1]) ? m[1] + ' ' : '';
    out.push(`${fn}${m[2]}:${m[3]}:${m[4]}`);
    if (out.length >= 6) break;
  }
  return out;
}
const diagWord = (v, re) => (typeof v === 'string' && re.test(v) ? v : '');
// 오류(Error 이거나 {name,message,stack,code})나 이유 낱말을 기록 한 줄(객체)로. 모르는 종류면 null
function diagEntry(kind, err, extra, now, version) {
  if (!DIAG_KINDS.includes(kind)) return null;
  const e = { at: new Date(now).toISOString(), v: diagWord(version, /^[\w.-]{1,30}$/), kind };
  if (err !== undefined && err !== null) {
    const o = typeof err === 'object' || typeof err === 'function' ? err : { message: String(err) };
    let name = ''; let msg = ''; let code = ''; let stack = '';
    try { name = o.name; msg = o.message; code = o.code; stack = o.stack; } catch { /* 읽을 수 없는 값 */ }
    e.name = diagWord(name, /^[A-Za-z][A-Za-z0-9]{0,40}$/) || 'Error';
    if (diagWord(code, /^[A-Z][A-Z0-9_]{1,40}$/)) e.code = code;
    const m = diagScrub(typeof msg === 'string' ? msg : ''); if (m) e.msg = m;
    if (typeof stack === 'string' && typeof msg === 'string' && msg && stack.includes(msg)) stack = stack.slice(stack.indexOf(msg) + msg.length); // 글 안의 「at …」 줄을 스택으로 읽지 않게
    const f = diagFrames(typeof stack === 'string' ? stack : ''); if (f.length) e.where = f;
  }
  const x = extra || {};
  if (diagWord(x.reason, /^[\w -]{1,40}$/)) e.reason = x.reason;
  if (diagWord(x.type, /^[\w -]{1,40}$/)) e.type = x.type;
  if (Number.isInteger(x.exitCode)) e.exitCode = x.exitCode;
  return e;
}
// 되풀이 거르기: 1초마다 나는 같은 오류가 기록을 채우지 않게 한다. st = { at, all, same: Map }
function diagGate(st, e, now) {
  if (!(now - st.at < DIAG_HOUR_MS) || now < st.at) { st.at = now; st.all = 0; st.same = new Map(); }
  if (e.kind === 'start' || e.kind === 'end' || e.kind === 'unclean') return true;
  const sig = [e.kind, e.name, e.code, e.msg, (e.where || [])[0], e.reason, e.type].join('|');
  const n = (st.same.get(sig) || 0) + 1; st.same.set(sig, n);
  if (n > DIAG_SAME_MAX || st.all >= DIAG_HOUR_MAX) return false;
  st.all++; return true;
}
function diagParse(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line) continue;
    try { const o = JSON.parse(line); if (o && typeof o === 'object' && DIAG_KINDS.includes(o.kind) && Number.isFinite(Date.parse(o.at))) out.push(o); } catch { /* 깨진 줄은 버린다 */ }
  }
  return out;
}
// 지난번에 켠 뒤 끝난 표지가 없으면 정상으로 끝나지 않은 것이다
function diagUnclean(list) { for (let i = list.length - 1; i >= 0; i--) { if (list[i].kind === 'start') return true; if (list[i].kind === 'end') return false; } return false; }
const two = (n) => String(n).padStart(2, '0');
function diagStamp(ms) { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; }
function diagName(ms) { return 'maru-diagnostics-' + diagStamp(ms).slice(0, 16).replace(/[-:]/g, '').replace(' ', '-') + '.txt'; }
// @MX:ANCHOR [diag-text] 진단 파일의 글 전체. 받은 값 말고는 넣지 않는다
// @MX:SPEC docs/specs/diag.md
// d: { now, env: [[이름, 값]], procs: [{type, cpu, mb}], counts: [[이름, 수]], checks: [[id, status]], log: diagParse 결과 }
function diagText(d, tr) {
  const out = [tr('diag.t.title'), diagStamp(d.now), '', tr('diag.t.note'), ''];
  const sec = (key, rows) => { out.push('## ' + tr(key)); out.push(...(rows.length ? rows : [tr('diag.t.none')])); out.push(''); };
  sec('diag.t.env', d.env.map(([k, v]) => `${k}: ${v}`));
  sec('diag.t.procs', d.procs.map((p) => `${p.type}: ${p.mb} MB, CPU ${p.cpu}%`));
  sec('diag.t.counts', [...d.counts, ...d.checks].map(([k, v]) => `${k}: ${v}`));
  sec('diag.t.log', d.log.slice(-DIAG_TEXT_LINES).reverse().map((e) => [diagStamp(Date.parse(e.at)), e.v, e.kind, [e.name, e.code, e.msg].filter(Boolean).join(' '), [e.type, e.reason, Number.isInteger(e.exitCode) ? 'exit ' + e.exitCode : ''].filter(Boolean).join(' '), Array.isArray(e.where) ? '[' + e.where.join(' < ') + ']' : ''].filter(Boolean).join('  ')));
  return out.join('\n');
}

const api = { DIAG_KINDS, DIAG_FILE_MAX, DIAG_SAME_MAX, DIAG_HOUR_MAX, DIAG_TEXT_LINES, diagScrub, diagFrames, diagEntry, diagGate, diagParse, diagUnclean, diagStamp, diagName, diagText };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
