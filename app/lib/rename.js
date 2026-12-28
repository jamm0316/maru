'use strict';
// @MX:NOTE 마루가 말로 시킨 이름 바꾸기 요청의 서명과 판정. 순수 함수. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/rename.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { isProjectKey } = isNode ? require('./base') : globalThis.MaruLibParts;
const { validWsId } = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const { isSessionId } = isNode ? require('./read-display') : globalThis.MaruLibParts;
const { hasOwn, cleanWsTitle, cleanProjectTitle } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;
const { REQ_MAX_BYTES, REQ_STALE_MS, REQ_FUTURE_MS, REQ_KEY_RE, REQ_NAME_RE, CHILD_RATE_MS, macSeen } = isNode ? require('./setup-children') : globalThis.MaruLibParts;

// ---- 이름 바꾸기 요청(v=5, rename.md): 마루가 `maru ws rename`·`maru project rename` 으로 작업 공간(자기 자신·자기 하위 세션)이나 일감·프로젝트의 이름을 바꾼다 ----
// { v:5, from, kind:'ws'|'project', to, title, at, mac }, mac = HMAC-SHA256(키, "5\nfrom\nkind\nto\nat\ntitle"). title 은 이미 다듬은 값이어야 한다(앱이 고쳐서 받지 않는다)
const RENAME_RATE_MAX = 30; // 1분에 받는 이름 바꾸기. 여러 개를 한꺼번에 정리해도 막히지 않게 이어 지시(6건)와 따로 둔다
const RENAME_REQ_KEYS = ['v', 'from', 'kind', 'to', 'title', 'at', 'mac'];
function renameMac(keyHex, f) { return require('crypto').createHmac('sha256', Buffer.from(keyHex, 'hex')).update(['5', f.from, f.kind, f.to, String(f.at), f.title].join('\n'), 'utf8').digest('hex'); }
function renameMacOk(keyHex, f) {
  if (typeof keyHex !== 'string' || !REQ_KEY_RE.test(keyHex) || !f || typeof f.mac !== 'string' || !REQ_KEY_RE.test(f.mac)) return false;
  return require('crypto').timingSafeEqual(Buffer.from(renameMac(keyHex, f), 'hex'), Buffer.from(f.mac, 'hex'));
}
function isRenameRequest(text) { try { const o = JSON.parse(text); return !!o && typeof o === 'object' && !Array.isArray(o) && o.v === 5; } catch { return false; } }
function parseRenameRequest(text) {
  const bad = (reason) => ({ ok: false, reason });
  if (typeof text !== 'string' || text.length > REQ_MAX_BYTES) return bad('size');
  let o; try { o = JSON.parse(text); } catch { return bad('json'); }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return bad('shape');
  if (Object.keys(o).length !== RENAME_REQ_KEYS.length || !RENAME_REQ_KEYS.every((k) => hasOwn(o, k))) return bad('shape');
  if (o.v !== 5) return bad('version');
  if (!isSessionId(o.from) || (o.kind !== 'ws' && o.kind !== 'project')) return bad('shape');
  if (o.kind === 'ws' ? !validWsId(o.to) : !isProjectKey(o.to)) return bad('shape');
  if (typeof o.mac !== 'string' || !REQ_KEY_RE.test(o.mac)) return bad('auth');
  if (!Number.isSafeInteger(o.at) || o.at < 1e12 || o.at > 1e14) return bad('shape');
  if (typeof o.title !== 'string' || !o.title || (o.kind === 'ws' ? cleanWsTitle(o.title) : cleanProjectTitle(o.title)) !== o.title) return bad('title');
  return { ok: true, req: o };
}
// 이름 바꾸기 요청을 받을지(순수). c 는 decideDoneRequest 와 같다. 일감의 소속(칸)은 main 이 파일을 읽어 다시 본다
//  -> { ok: true, req, parentId, mac } | { ok: false, reason, parentId? }
// @MX:ANCHOR [child-rename-decide] 이름 바꾸기 요청을 받을지 판정한다(순수)
// @MX:SPEC docs/specs/rename.md
function decideRenameRequest(c) {
  const bad = (reason) => ({ ok: false, reason });
  if (!c || typeof c.name !== 'string' || !REQ_NAME_RE.test(c.name)) return bad('name');
  if (!Number.isFinite(c.size) || c.size < 1 || c.size > REQ_MAX_BYTES) return bad('size');
  if (!Number.isFinite(c.nowMs) || !Number.isFinite(c.mtimeMs) || c.nowMs - c.mtimeMs > REQ_STALE_MS || c.mtimeMs - c.nowMs > REQ_FUTURE_MS) return bad('stale');
  const p = parseRenameRequest(c.text);
  if (!p.ok) return bad(p.reason);
  const req = p.req;
  if (c.nowMs - req.at > REQ_STALE_MS || req.at - c.nowMs > REQ_FUTURE_MS) return bad('stale');
  const who = typeof c.requester === 'function' ? c.requester(req.from) : null;
  if (!who || typeof who.id !== 'string') return bad('from');
  if (who.running !== true) return bad('not-claude');
  if (who.child === true) return bad('child');
  if (who.maru !== true) return bad('not-maru');
  if (!renameMacOk(who.key, req)) return bad('auth');
  const bad2 = (reason) => ({ ok: false, reason, parentId: who.id });
  if (macSeen(c.seen, req.mac, c.nowMs)) return bad2('replay');
  if (req.kind === 'ws' && req.to !== who.id) { // 자기 자신이 아니면 그 마루의 하위 세션만
    const t = typeof c.target === 'function' ? c.target(req.to) : null;
    if (!t || t.parentId !== who.id) return bad2('rename-target');
  }
  const mono = Number.isFinite(c.monoMs) ? c.monoMs : c.nowMs;
  if ((Array.isArray(c.accepted) ? c.accepted : []).filter((x) => Number.isFinite(x) && mono - x >= 0 && mono - x < CHILD_RATE_MS).length >= RENAME_RATE_MAX) return bad2('rate');
  return { ok: true, req, parentId: who.id, mac: req.mac };
}

const api = { RENAME_RATE_MAX, renameMac, isRenameRequest, parseRenameRequest, decideRenameRequest };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
