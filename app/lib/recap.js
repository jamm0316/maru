'use strict';
// @MX:NOTE 마루 리캡(상반기·한 해 돌아보기)의 순수 함수: 여는 때, 일지 줄 고르기, 모델 답 검사, 세기, 카드 고르기. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/recap.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { neutralizeBody, looksSecret, entryId, validDay, shiftDay, daysBetween } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;

const RECAP_KINDS = ['fix', 'make', 'write', 'learn', 'tidy', 'etc']; // 고친 것 · 만든 것 · 쓴 것 · 알아본 것 · 정리한 것 · 그 밖
const RECAP_TYPES = ['beagle', 'corgi', 'poodle', 'retriever', 'maltese', 'mix'];
const RECAP_BATCH = 100; // 모델에 한 번에 보내는 일지 줄 수
const RECAP_LINES_MAX = 6000;
const RECAP_MERGE_MAX = 900; // 같은 일 다시 묶기에 한 번에 보내는 제목 수
const RECAP_TITLE_MAX = 40;
const RECAP_FILE_MAX = 8 * 1024 * 1024;
const RECAP_NOTICE_DAYS = 20; // 기록한 날이 이보다 적으면 먼저 알리지 않는다
const RECAP_LATER_MS = 7 * 24 * 60 * 60 * 1000;
const RECAP_ID_RE = /^(\d{4})-(H1|Y)$/;
const LINE_ID_RE = /^j[0-9a-f]{12}$/;
const ITEM_ID_RE = /^i[0-9a-f]{12}$/;
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const cut = (s, n) => [...s].slice(0, n).join('');

// ---- 여는 때 ----
// 'YYYY-H1'(1/1~6/30) | 'YYYY-Y'(1/1~12/31) -> { id, year, kind, from, to } | null
function recapPeriod(id) {
  const m = RECAP_ID_RE.exec(typeof id === 'string' ? id : ''); if (!m) return null;
  return { id, year: Number(m[1]), kind: m[2] === 'H1' ? 'half' : 'year', from: m[1] + '-01-01', to: m[1] + (m[2] === 'H1' ? '-06-30' : '-12-31') };
}
// 오늘 새로 만들 수 있는 기간: 6~7월은 상반기, 11~12월은 한 해, 그 밖의 달은 없음
function recapOpenPeriod(today) {
  if (!validDay(today)) return null;
  const mon = Number(today.slice(5, 7));
  return mon === 6 || mon === 7 ? recapPeriod(today.slice(0, 4) + '-H1') : mon >= 11 ? recapPeriod(today.slice(0, 4) + '-Y') : null;
}
function recapPrefs(o) {
  const out = { v: 1, quiet: false, off: [], later: {} };
  if (!plain(o)) return out;
  out.quiet = o.quiet === true;
  if (Array.isArray(o.off)) out.off = [...new Set(o.off.filter((k) => typeof k === 'string' && k.length <= 64))].slice(0, 500);
  if (plain(o.later)) for (const k of Object.keys(o.later)) if (RECAP_ID_RE.test(k) && plain(o.later[k])) out.later[k] = { n: Math.max(1, Math.min(9, Number(o.later[k].n) || 1)), at: Number.isFinite(o.later[k].at) ? o.later[k].at : 0 };
  return out;
}
// 채팅 알림 카드를 띄울 기간 id | ''. 7월(상반기)·12월(한 해)에만, 아직 만들지 않았고, 기록한 날이 20일 이상일 때. 「나중에」는 7일 뒤 한 번 더
function recapOffer({ today, now, prefs, made, days }) {
  const p = recapOpenPeriod(today); const pf = recapPrefs(prefs);
  if (!p || pf.quiet || !['07', '12'].includes(today.slice(5, 7)) || (made || []).includes(p.id) || !(days >= RECAP_NOTICE_DAYS)) return '';
  const l = pf.later[p.id];
  if (l && (l.n > 1 || now - l.at < RECAP_LATER_MS)) return '';
  return p.id;
}
function recapLater(prefs, id, now) {
  const pf = recapPrefs(prefs); if (!RECAP_ID_RE.test(id)) return pf;
  return { ...pf, later: { ...pf.later, [id]: { n: (pf.later[id] ? pf.later[id].n : 0) + 1, at: now } } };
}

// ---- 재료 ----
// 일지 항목 -> 리캡에 쓰는 줄 [{ id, day, key, dec, text }](오래된 것부터). ownerOf 는 makeOwnerOf 의 결과. 사용자가 목록에서 뺀 줄과 비밀처럼 보이는 줄은 버린다
function recapLines(entries, period, ownerOf) {
  const out = []; const seen = new Set();
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || (e.kind !== 'done' && e.kind !== 'decision') || e.day < period.from || e.day > period.to || looksSecret(e.text)) continue;
    const id = entryId(e); if (seen.has(id)) continue;
    const key = e.tag ? ownerOf(e.tag, e.slug, e.day, id) : '';
    if (key === null) continue;
    seen.add(id); out.push({ id, day: e.day, key, dec: e.kind === 'decision', text: e.text });
  }
  out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return out.slice(-RECAP_LINES_MAX);
}
const SENSITIVE_RE = /건강|병원|진료|상담|가족|육아|부모|연애|결혼|이혼|돈|재무|가계|투자|주식|대출|보험|세금|연봉|급여|신분|여권|이직|health|medical|therapy|family|finance|money|invest|tax|salary|loan|insurance/i;
const recapSensitive = (s) => SENSITIVE_RE.test(String(s || ''));
// 만들기 전 「무엇을 넣을까요?」 목록: 프로젝트마다 { key, name, n, on, hint }. 민감해 보이는 것은 처음에 꺼 둔다. known: 전에 물어본 키(끄지 않았으면 켠 것)
function recapGroups(lines, names, off, known) {
  const m = new Map(); const offs = new Set(off || []); const kn = new Set(known || []);
  for (const l of lines) m.set(l.key, (m.get(l.key) || 0) + 1);
  return [...m].map(([key, n]) => {
    const name = names && own(names, key) ? names[key] : key; const hint = recapSensitive(key + ' ' + name);
    return { key, name, n, hint, on: !offs.has(key) && (!hint || kn.has(key)) };
  }).sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
}

// ---- 모델에 줄 글과 답 검사 ----
const esc = (s) => String(s).replace(/</g, '\\u003c');
// 줄 묶음 -> 프롬프트. 줄에는 이 묶음 안의 번호만 준다(파일 이름·경로·프로젝트 키는 보내지 않는다)
function recapPrompt(instructions, lines, lang) {
  const ks = []; const rows = lines.map((l, i) => { let k = ks.indexOf(l.key); if (k < 0) k = ks.push(l.key) - 1; return { n: i + 1, p: k + 1, day: l.day, kind: l.dec ? '결정' : '한 일', text: l.text }; });
  return `${String(instructions || '').trim()}\n\n제목의 언어: ${lang === 'en' ? 'English' : '한국어'}\n\n<journal>\n${esc(rows.map((r) => JSON.stringify(r)).join('\n'))}\n</journal>\n`;
}
function recapTitle(s, fallback) {
  const t = cut(neutralizeBody(String(s || '')).replace(/\s+/g, ' ').trim(), RECAP_TITLE_MAX);
  return t && !looksSecret(t) ? t : cut(String(fallback || ''), RECAP_TITLE_MAX);
}
// 답 `번호,번호|종류|제목|사적(p 또는 빈칸)` -> { items, missing: [줄] }. 앱이 정한다: 모든 줄은 한 묶음에만(먼저 나온 것), 프로젝트와 한 일·결정은 섞지 않는다
function recapParse(text, lines) {
  const used = new Set(); const items = [];
  for (const raw of String(typeof text === 'string' ? text : '').split('\n')) {
    const m = /^\s*(\d+(?:\s*,\s*\d+)*)\s*\|\s*([a-z]+)\s*\|\s*([^|]+?)\s*(?:\|\s*(p?)\s*)?$/.exec(raw); if (!m) continue;
    const by = new Map();
    for (const x of m[1].split(',')) {
      const l = lines[Number(x) - 1]; if (!l || used.has(l.id)) continue;
      used.add(l.id); const g = l.key + '\u0001' + l.dec;
      if (!by.has(g)) by.set(g, []);
      by.get(g).push(l);
    }
    for (const ls of by.values()) {
      const k = ls[0].dec ? 'decide' : RECAP_KINDS.includes(m[2]) ? m[2] : 'etc';
      items.push({ i: 'i' + ls[0].id.slice(1), t: recapTitle(m[3], ls[ls.length - 1].text), k, l: ls.map((l) => l.id), ...(m[4] === 'p' ? { x: 'private' } : {}) });
    }
  }
  return { items, missing: lines.filter((l) => !used.has(l.id)) };
}
const itemKey = (rec, it) => rec.lines[it.l[it.l.length - 1]][1];
const itemDay = (rec, it) => it.l.reduce((d, id) => (rec.lines[id][0] > d ? rec.lines[id][0] : d), '');
// 다른 달·다른 묶음에 나뉜 같은 일을 찾는 두 번째 물음. fresh: 이번에 새로 생긴 항목 id. 새 항목이 있는 프로젝트의 제목만 보낸다
function recapMergeAsk(rec, fresh) {
  const fr = new Set(fresh); const g = (it) => itemKey(rec, it) + '\u0001' + (it.k === 'decide');
  const by = new Map(); for (const it of rec.items) { if (it.x) continue; const k = g(it); if (!by.has(k)) by.set(k, []); by.get(k).push(it); }
  const out = [];
  for (const list of by.values()) if (list.length > 1 && list.some((it) => fr.has(it.i))) out.push(...list);
  return out.slice(-RECAP_MERGE_MAX);
}
function recapMergePrompt(instructions, rec, ask) {
  const ks = []; const rows = ask.map((it, i) => { const g = itemKey(rec, it) + (it.k === 'decide' ? '\u0001d' : ''); let k = ks.indexOf(g); if (k < 0) k = ks.push(g) - 1; return { n: i + 1, p: k + 1, day: itemDay(rec, it), title: it.t }; });
  return `${String(instructions || '').trim()}\n\n<titles>\n${esc(rows.map((r) => JSON.stringify(r)).join('\n'))}\n</titles>\n`;
}
// 답 `번호,번호` -> 합친 항목 목록. 같은 프로젝트·같은 종류(한 일/결정)이고 새 항목이 하나 이상 든 줄만 받는다(전에 센 것끼리는 다시 합치지 않아 수가 흔들리지 않는다)
function recapMergeApply(rec, ask, text, fresh) {
  const fr = new Set(fresh); const gone = new Set(); const repl = new Map();
  for (const raw of String(text || '').split('\n')) {
    if (!/^\s*\d+(\s*,\s*\d+)+\s*$/.test(raw)) continue;
    const its = [...new Set(raw.split(',').map((x) => ask[Number(x) - 1]).filter(Boolean))].filter((it) => !gone.has(it.i) && !repl.has(it.i));
    if (its.length < 2 || !its.some((it) => fr.has(it.i))) continue;
    if (its.some((it) => itemKey(rec, it) !== itemKey(rec, its[0]) || (it.k === 'decide') !== (its[0].k === 'decide'))) continue;
    its.sort((a, b) => (itemDay(rec, a) < itemDay(rec, b) ? -1 : 1));
    const keep = its.find((it) => !fr.has(it.i)) || its[0]; const last = its[its.length - 1];
    const l = its.flatMap((it) => it.l).sort((a, b) => (rec.lines[a][0] < rec.lines[b][0] ? -1 : rec.lines[a][0] > rec.lines[b][0] ? 1 : 0));
    repl.set(keep.i, { ...keep, t: keep.u ? keep.t : last.t, k: keep.u ? keep.k : last.k, l });
    for (const it of its) if (it !== keep) gone.add(it.i);
  }
  return rec.items.filter((it) => !gone.has(it.i)).map((it) => repl.get(it.i) || it);
}

// ---- 저장 모양 ----
// { v, id, upto, made, off, names, lines: { 줄 id: [날, 프로젝트 키, 결정 0|1, 글] }, skip: [묶지 못한 줄 id], items: [{ i, t, k, l, x?: 'private'|'user', u?: 사용자가 고침 }] }
function recapNew(id, now) { return { v: 1, id, upto: '', made: new Date(now).toISOString(), off: [], names: {}, lines: {}, skip: [], items: [] }; }
function validateRecap(o) {
  if (!plain(o) || o.v !== 1 || !recapPeriod(o.id) || !plain(o.lines) || !Array.isArray(o.items)) return null;
  const out = { v: 1, id: o.id, upto: validDay(o.upto) ? o.upto : '', made: typeof o.made === 'string' ? o.made.slice(0, 40) : '', off: recapPrefs({ off: o.off }).off, names: {}, lines: {}, skip: [], items: [] };
  if (plain(o.names)) for (const k of Object.keys(o.names).slice(0, 500)) if (typeof o.names[k] === 'string') out.names[k] = cut(neutralizeBody(o.names[k]), 60);
  for (const id of Object.keys(o.lines).slice(0, RECAP_LINES_MAX)) {
    const l = o.lines[id];
    if (LINE_ID_RE.test(id) && Array.isArray(l) && validDay(l[0]) && typeof l[1] === 'string' && typeof l[3] === 'string') out.lines[id] = [l[0], l[1].slice(0, 64), l[2] ? 1 : 0, cut(l[3], 200)];
  }
  const used = new Set(); const ids = new Set();
  for (const it of o.items) {
    if (!plain(it) || !ITEM_ID_RE.test(it.i) || ids.has(it.i) || typeof it.t !== 'string' || !Array.isArray(it.l)) continue;
    const l = it.l.filter((id) => own(out.lines, id) && !used.has(id)); if (!l.length) continue;
    const dec = out.lines[l[0]][2] === 1;
    for (const id of l) used.add(id);
    ids.add(it.i);
    out.items.push({ i: it.i, t: recapTitle(it.t, out.lines[l[0]][3]), k: dec ? 'decide' : RECAP_KINDS.includes(it.k) ? it.k : 'etc', l, ...(it.x === 'private' || it.x === 'user' ? { x: it.x } : {}), ...(it.u === true ? { u: true } : {}) });
  }
  if (Array.isArray(o.skip)) out.skip = [...new Set(o.skip.filter((id) => own(out.lines, id) && !used.has(id)))];
  return out;
}
// 묻다가 끊긴 진행분(draft)을 완성된 리캡 위에 얹는다. draft 는 새로 묶은 것만 담은 같은 모양의 기록이다. -> { rec, fresh: [아직 합치기를 거치지 않은 항목 id] }
function recapResume(rec, draft) {
  if (!draft || draft.id !== rec.id) return { rec, fresh: [] };
  const known = new Set([...rec.items.flatMap((it) => it.l), ...rec.skip]); const ids = new Set(rec.items.map((it) => it.i)); const lines = { ...rec.lines };
  const items = draft.items.filter((it) => !ids.has(it.i) && !it.l.some((id) => known.has(id))); const skip = draft.skip.filter((id) => !known.has(id));
  for (const id of [...items.flatMap((it) => it.l), ...skip]) lines[id] = draft.lines[id];
  return { rec: { ...rec, lines, items: [...rec.items, ...items], skip: [...rec.skip, ...skip] }, fresh: items.map((it) => it.i) };
}
// 지금 일지와 맞춘다: 새 줄을 더하고, 이미 있는 줄의 프로젝트를 고치고, 끈 프로젝트의 줄과 묶음은 지운다. -> { rec, todo: [모델에 보낼 줄] }. 전에 묶은 줄은 다시 보내지 않는다
// 일지에서 사라진 줄은 지우지 않는다(만든 리캡은 나중에도 그대로 본다)
function recapSync(rec, lines, off, names, today) {
  const p = recapPeriod(rec.id); const offs = new Set(off || []); const known = new Set([...rec.items.flatMap((it) => it.l), ...rec.skip]); const all = {}; const todo = [];
  for (const id of known) all[id] = rec.lines[id]; // 묶지 않은 줄의 글은 남기지 않는다
  for (const l of lines) if (known.has(l.id)) all[l.id] = [l.day, l.key, l.dec ? 1 : 0, l.text];
  for (const id of Object.keys(all)) if (offs.has(all[id][1])) delete all[id];
  let n = Object.keys(all).length;
  for (const l of lines) if (!known.has(l.id) && !offs.has(l.key) && n < RECAP_LINES_MAX) { all[l.id] = [l.day, l.key, l.dec ? 1 : 0, l.text]; todo.push(l); n++; }
  const items = rec.items.map((it) => ({ ...it, l: it.l.filter((id) => own(all, id)) })).filter((it) => it.l.length);
  return { rec: { ...rec, off: [...offs], names: { ...rec.names, ...names }, lines: all, items, skip: rec.skip.filter((id) => own(all, id)), upto: today < p.to ? today : p.to }, todo };
}
// 사용자가 항목 하나를 고친다. ch: { off: 불리언 } | { kind }
function recapEdit(rec, itemId, ch) {
  const it = rec.items.find((x) => x.i === itemId); if (!it || !plain(ch)) return null;
  const n = { ...it, u: true };
  if (typeof ch.off === 'boolean') { if (ch.off) n.x = 'user'; else delete n.x; } else if (RECAP_KINDS.includes(ch.kind) && it.k !== 'decide') n.k = ch.kind; else return null;
  return { ...rec, items: rec.items.map((x) => (x === it ? n : x)) };
}

// ---- 세기와 카드 ----
const countBy = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
const topOf = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
function weekdaysBetween(a, b) { let n = 0; for (let d = a, i = 0; d <= b && i < 400; d = shiftDay(d, 1), i++) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w > 0 && w < 6) n++; } return n; }
const spread = (list, n) => (list.length <= n ? list.slice() : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]));
// 끝낸 일의 모양 -> { type, ...까닭의 수 } | null(기록한 날 40일·100줄 미만). 위에서부터 처음 맞는 것 하나
function recapType({ lines, items, from, upto }) {
  const done = lines.filter((l) => !l.dec); const days = topOf(countBy(done, (l) => l.day));
  if (days.length < 40 || lines.length < 100 || !items.length) return null;
  const named = topOf(countBy(items.filter((i) => i.named), (i) => i.name)); const top = named[0] || ['', 0]; const share = Math.round((top[1] / items.length) * 100);
  if (share >= 50) return { type: 'beagle', name: top[0], pct: share };
  const pd = new Map(); for (const l of done) if (l.named) { if (!pd.has(l.key)) pd.set(l.key, new Set()); pd.get(l.key).add(l.day); }
  const wide = [...pd.values()].filter((s) => s.size >= 5).length;
  if (wide >= 5 && share < 30) return { type: 'corgi', n: wide, name: top[0], pct: share };
  const dp = Math.round(((lines.length - done.length) / lines.length) * 100);
  if (dp >= 35) return { type: 'poodle', pct: dp };
  const head = days.slice(0, Math.max(1, Math.round(days.length / 5))); const hp = Math.round((head.reduce((s, d) => s + d[1], 0) / done.length) * 100);
  if (hp >= 50) return { type: 'retriever', n: head.length, pct: hp };
  const wk = (d) => Math.floor(daysBetween(d, '1970-01-05') / 7); const all = wk(upto) - wk(from) + 1; const have = new Set(done.map((l) => wk(l.day))).size;
  if (have / all >= 0.85) return { type: 'maltese', n: have, all };
  return { type: 'mix' };
}
// 뼈다귀 더미의 자리(카드 448x560 안). 아래가 넓은 산 모양. 가지 수가 많으면 뼈를 줄인다
const RECAP_PILE_MAX = 1500;
function recapPile(n) {
  const N = Math.min(Math.max(0, n | 0), RECAP_PILE_MAX); if (!N) return [];
  let s = 1.9; let cols = 0; let rows = 0; let step = 0;
  for (; s > 0.2; s -= 0.05) {
    cols = Math.floor(424 / (24 * s)); rows = Math.floor(320 / (20 * s)); step = Math.max(0, Math.min(1, (cols - 3) / Math.max(1, rows - 1)));
    let cap = 0; for (let r = 0; r < rows; r++) cap += Math.max(1, Math.floor(cols - r * step));
    if (cap >= N) break;
  }
  // 줄마다 비율로 나눠, 적을 때도 꼭대기까지 쌓인 산이 되게 한다
  const w = Array.from({ length: rows }, (_, r) => Math.max(1, Math.floor(cols - r * step))); const out = []; let left = N; let r = 0;
  let capAll = w.reduce((a, b) => a + b, 0); const keep = w.slice();
  while (capAll > N) { const i = keep.length - 1; if (capAll - keep[i] >= N) { capAll -= keep.pop(); } else { keep[i] -= capAll - N; capAll = N; } }
  for (const c of keep) {
    for (let k = 0; k < c && left > 0; k++, left--) { const j = ((out.length * 37) % 11) - 5; out.push({ x: Math.round((224 - c * 12 * s + k * 24 * s + j * 0.4) * 10) / 10, y: Math.round((538 - (r + 0.5) * 20 * s) * 10) / 10, w: Math.round(27 * s * 10) / 10, r: j * 3 }); }
    r++;
  }
  return out;
}
// 저장한 리캡 -> 화면이 그릴 값. 수는 모두 여기서 센다. 기준에 못 미치는 카드는 넣지 않는다
function recapView(rec) {
  const p = recapPeriod(rec.id); const offs = new Set(rec.off);
  const nameOf = (k) => (own(rec.names, k) ? rec.names[k] : k);
  const full = rec.items.map((it) => {
    const key = itemKey(rec, it);
    return { id: it.i, title: it.t, kind: it.k, day: itemDay(rec, it), key, name: nameOf(key), named: key.includes('/'), n: it.l.length, off: it.x || '', src: it.l.slice(-6).map((id) => ({ day: rec.lines[id][0], text: rec.lines[id][3] })) };
  }).filter((it) => !offs.has(it.key)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const on = full.filter((it) => !it.off); const items = on.filter((it) => it.kind !== 'decide'); const decs = on.filter((it) => it.kind === 'decide');
  const total = items.length; const inUse = new Set(on.map((it) => it.id));
  const lines = rec.items.filter((it) => inUse.has(it.i)).flatMap((it) => it.l).map((id) => { const l = rec.lines[id]; return { day: l[0], key: l[1], dec: l[2] === 1, named: l[1].includes('/') }; });
  const dayset = [...new Set(lines.map((l) => l.day))].sort(); const from = dayset[0] || p.from; const upto = rec.upto || p.to;
  const out = { id: rec.id, kind: p.kind, year: p.year, from, upto, done: upto >= p.to, total, items: on, removed: full.filter((it) => it.off), cards: [] };
  if (!total) return out;
  const c = out.cards; const short = (it) => ({ id: it.id, title: it.title, day: it.day });
  c.push({ t: 'cover' });
  const wd = weekdaysBetween(from, upto); const rate = wd ? total / wd : 0;
  c.push({ t: 'pile', n: total, names: total < 30, rate: total < 30 || wd < 10 ? '' : rate > 1 ? 'day' : rate > 0.5 ? 'two' : rate > 0.2 ? 'week' : '' });
  const kinds = topOf(countBy(items, (i) => i.kind)); const kn = kinds.filter((k) => k[0] !== 'etc').concat(kinds.filter((k) => k[0] === 'etc'));
  if (kn[0][0] !== 'etc' && kn[0][1] >= 10 && (!kn[1] || kn[0][1] > kn[1][1])) c.push({ t: 'kind', kind: kn[0][0], n: kn[0][1], every: Math.max(1, Math.round((daysBetween(upto, from) + 1) / kn[0][1])), list: kn.map(([kind, n]) => ({ kind, n })) });
  const proj = topOf(countBy(items.filter((i) => i.named), (i) => i.key));
  if (proj.length >= 3 && proj[2][1] >= 5 && proj[0][1] > proj[1][1]) {
    const q = proj.slice(0, 3).map(([key, n]) => ({ name: nameOf(key), n })); const at = rec.id.charCodeAt(3) % 3; // 답의 자리는 해마다 다르고 다시 열어도 같다
    const rest = q.slice(1); c.push({ t: 'quiz', answer: at, list: [0, 1, 2].map((i) => (i === at ? q[0] : rest.shift())) });
  }
  const early = items.filter((i) => i.n === 1 && daysBetween(i.day, from) <= 60 && daysBetween(upto, i.day) >= 45); const eb = []; const ek = new Set();
  for (const i of [...early].sort((a, b) => [...a.title].length - [...b.title].length)) if (!ek.has(i.key) && eb.length < 3) { ek.add(i.key); eb.push(i); }
  for (const i of early) if (eb.length < 3 && !eb.includes(i)) eb.push(i);
  if (eb.length >= 2) c.push({ t: 'found', list: eb.sort((a, b) => (a.day < b.day ? -1 : 1)).map(short) });
  const made = items.filter((i) => i.kind === 'make');
  if (made.length >= 3) c.push({ t: 'made', n: made.length, list: spread(made, 5).map(short) });
  const months = topOf(countBy(items, (i) => i.day.slice(0, 7))).filter((m) => m[1] >= 5).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([ym, n]) => {
    const list = items.filter((i) => i.day.slice(0, 7) === ym); const pr = topOf(countBy(list.filter((i) => i.named), (i) => i.name)); const best = pr.filter((x) => x[1] === pr[0][1]).map((x) => x[0]);
    const pick = [...list].reverse().find((i) => i.kind === 'make') || list[list.length - 1];
    return { ym, m: Number(ym.slice(5)), n, names: best.length > 2 ? [] : best, pick: pick.title };
  });
  if (months.length >= 3) {
    const lo = months.reduce((a, b) => (b.n < a.n ? b : a)); let bi = 0; months.forEach((m, i) => { if (m.n > months[bi].n) bi = i; });
    if (months[bi].n / lo.n >= 1.5) months[bi].times = { m: lo.m, x: Math.floor((months[bi].n / lo.n) * 2) / 2 };
    c.push({ t: 'months', best: bi, list: months });
  }
  const bd = topOf(countBy(items, (i) => i.day))[0];
  if (bd[1] >= 4) c.push({ t: 'day', day: bd[0], n: bd[1], list: items.filter((i) => i.day === bd[0]).map(short) });
  if (decs.length >= 2) c.push({ t: 'signs', n: decs.length, list: spread(decs, 3).map((d) => ({ ...short(d), text: d.src[d.src.length - 1].text })) });
  const ty = recapType({ lines, items, from, upto });
  if (ty) c.push({ t: 'type', ...ty });
  const sc = []; const last = items[total - 1];
  for (const i of items) { const ym = i.day.slice(0, 7); if (!sc.length) sc.push(i); else if (ym !== last.day.slice(0, 7) && !sc.some((s) => s.day.slice(0, 7) === ym)) { const mm = items.filter((x) => x.day.slice(0, 7) === ym); sc.push([...mm].sort((a, b) => (b.kind === 'make') - (a.kind === 'make') || b.n - a.n)[0]); } }
  if (sc.length && last.day.slice(0, 7) !== sc[0].day.slice(0, 7)) { const mid = spread(sc.slice(1), Math.min(3, sc.length - 1)); const five = [sc[0], ...mid, last]; if (five.length >= 3) c.push({ t: 'path', list: five.map(short) }); }
  c.push({ t: 'sum' });
  return out;
}

const api = { RECAP_KINDS, RECAP_TYPES, RECAP_BATCH, RECAP_LINES_MAX, RECAP_FILE_MAX, RECAP_ID_RE, RECAP_PILE_MAX, recapPeriod, recapOpenPeriod, recapPrefs, recapOffer, recapLater, recapLines, recapSensitive, recapGroups, recapPrompt, recapParse, recapMergeAsk, recapMergePrompt, recapMergeApply, recapNew, validateRecap, recapResume, recapSync, recapEdit, recapType, recapPile, recapView };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
