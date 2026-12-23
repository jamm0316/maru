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
const RECAP_BIG_MAX = 4; // 달마다 큰 일의 수
const RECAP_BIG_TITLE = 30;
const RECAP_MONTH_ASK = 600; // 한 달에 모델에 보내는 제목 수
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
// quiet: 먼저 알리지 않기, hide: 위쪽 단추를 치운 기간, told: 「만들 수 있어요」를 알린 기간, fresh: 다 됐는데 아직 열지 않은 기간
function recapPrefs(o) {
  const out = { v: 1, quiet: false, off: [], hide: [], told: [], fresh: [] };
  if (!plain(o)) return out;
  out.quiet = o.quiet === true;
  if (Array.isArray(o.off)) out.off = [...new Set(o.off.filter((k) => typeof k === 'string' && k.length <= 64))].slice(0, 500);
  for (const f of ['hide', 'told', 'fresh']) if (Array.isArray(o[f])) out[f] = [...new Set(o[f].filter((k) => typeof k === 'string' && RECAP_ID_RE.test(k)))].slice(-20);
  return out;
}
function recapMark(prefs, field, id, on) {
  const pf = recapPrefs(prefs); if (!RECAP_ID_RE.test(id) || !['hide', 'told', 'fresh'].includes(field)) return pf;
  return { ...pf, [field]: pf[field].filter((x) => x !== id).concat(on ? [id] : []) };
}
// 위쪽 리캡 단추의 상태 -> { state: ''|'make'|'resume'|'busy'|'ready'|'new', id }. saved: 만든 기간, stale: 달마다 큰 일이 없는 옛 리캡, draft: 만들다 끊긴 기간, days: 기록한 날 수
// 만들기 전 단추는 7월(상반기)·12월(한 해)에만, 기록한 날이 20일 이상일 때
function recapCta({ today, prefs, saved, stale, draft, days, busy }) {
  const pf = recapPrefs(prefs); const at = (state, id) => ({ state, id }); const none = at('', '');
  if (busy) return at('busy', busy);
  const fresh = pf.fresh.filter((x) => (saved || []).includes(x)).pop(); if (fresh) return at('ready', fresh);
  const p = recapOpenPeriod(today); if (!p || pf.hide.includes(p.id)) return none;
  if ((draft || []).includes(p.id)) return at('resume', p.id);
  if ((saved || []).includes(p.id)) return (stale || []).includes(p.id) ? at('new', p.id) : none;
  return !pf.quiet && ['07', '12'].includes(today.slice(5, 7)) && days >= RECAP_NOTICE_DAYS ? at('make', p.id) : none;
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

// ---- 달마다 큰 일 ----
// rec.months: { 'YYYY-MM': { big: [{ t, i: [항목 id] }], rest: [항목 id] } }. rest 는 물어봤지만 큰 일에 들지 않은 것. 여기에 없는 항목이 있는 달만 다시 묻는다
const bigMin = (n) => (n < 20 ? 2 : 3); // 큰 일로 치는 가장 적은 가지 수
const countable = (it) => !it.x && it.k !== 'decide';
function recapMonthItems(rec) {
  const by = new Map(); const rows = rec.items.filter(countable).map((it) => ({ it, day: itemDay(rec, it) })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  for (const r of rows) { const ym = r.day.slice(0, 7); if (!by.has(ym)) by.set(ym, []); by.get(ym).push(r.it); }
  return by;
}
// 큰 일을 물어야 하는 달(오래된 것부터)
function recapMonthTodo(rec) {
  const ms = rec.months || {}; const out = [];
  for (const [ym, its] of recapMonthItems(rec)) { const m = own(ms, ym) ? ms[ym] : null; const seen = new Set(m ? [...m.big.flatMap((b) => b.i), ...m.rest] : []); if (its.some((it) => !seen.has(it.i))) out.push(ym); }
  return out;
}
// 세 가지 이상(사용자가 고친 것은 빼고) 끝냈는데 한 번도 묻지 않은 달이 있으면 옛 모양(이거나 끊긴 것)이다. 카드 대신 「새 모양으로 바꾸기」를 보인다
const recapStale = (rec) => [...recapMonthItems(rec)].some(([ym, its]) => its.filter((it) => !it.u).length >= 3 && !own(rec.months || {}, ym));
function recapMonthPrompt(instructions, rec, its, before, lang) {
  const name = (it) => { const k = itemKey(rec, it); const n = own(rec.names, k) ? rec.names[k] : ''; return n && !looksSecret(n) ? n : ''; };
  const rows = its.map((it, i) => ({ n: i + 1, day: itemDay(rec, it), ...(name(it) ? { p: name(it) } : {}), title: it.t }));
  return `${String(instructions || '').trim()}\n\n이름의 언어: ${lang === 'en' ? 'English' : '한국어'}\n\n<before>\n${esc(JSON.stringify(before))}\n</before>\n\n<titles>\n${esc(rows.map((r) => JSON.stringify(r)).join('\n'))}\n</titles>\n`;
}
// 답 `이름|번호,번호` -> { big, rest }. 항목은 한 큰 일에만(먼저 나온 것). 너무 적은 것과 넷을 넘는 것은 rest 로 보낸다
function recapMonthParse(text, its, all) {
  const used = new Set(); const by = new Map();
  for (const raw of String(typeof text === 'string' ? text : '').split('\n')) {
    const m = /^\s*([^|]+?)\s*\|\s*(\d+(?:\s*,\s*\d+)*)\s*$/.exec(raw); if (!m) continue;
    const t = cut(neutralizeBody(m[1]).replace(/^[-*\s]+/, '').replace(/\s+/g, ' ').trim(), RECAP_BIG_TITLE); if (!t || looksSecret(t)) continue;
    for (const x of m[2].split(',')) { const it = its[Number(x) - 1]; if (!it || used.has(it.i)) continue; used.add(it.i); if (!by.has(t)) by.set(t, []); by.get(t).push(it.i); }
  }
  const big = [...by].map(([t, i]) => ({ t, i })).filter((b) => b.i.length >= bigMin(all.length)).sort((a, b) => b.i.length - a.i.length).slice(0, RECAP_BIG_MAX);
  const inBig = new Set(big.flatMap((b) => b.i)); return { big, rest: all.map((it) => it.i).filter((i) => !inBig.has(i)) };
}
// 저장된 큰 일을 검사한다. 가리키는 항목이 없어졌거나(끈 프로젝트·합쳐짐) 다른 달로 옮겨 갔으면 그 달을 버려 다시 묻는다
function validMonths(rec, ms) {
  const out = {}; if (!plain(ms)) return out; const day = new Map(rec.items.map((it) => [it.i, itemDay(rec, it).slice(0, 7)]));
  for (const ym of Object.keys(ms).slice(0, 12)) {
    const m = ms[ym]; if (!/^\d{4}-\d{2}$/.test(ym) || !plain(m) || !Array.isArray(m.big) || !Array.isArray(m.rest)) continue;
    const seen = new Set(); let ok = true; const take = (a) => a.filter((i) => { if (day.get(i) !== ym) { ok = false; return false; } if (seen.has(i)) return false; seen.add(i); return true; });
    const big = m.big.slice(0, RECAP_BIG_MAX).filter((b) => plain(b) && typeof b.t === 'string' && Array.isArray(b.i)).map((b) => ({ t: cut(neutralizeBody(b.t), RECAP_BIG_TITLE), i: take(b.i) })).filter((b) => b.t && b.i.length && !looksSecret(b.t)); const rest = take(m.rest);
    if (ok) out[ym] = { big, rest };
  }
  return out;
}

// ---- 저장 모양 ----
// { v, id, upto, made, off, names, lines: { 줄 id: [날, 프로젝트 키, 결정 0|1, 글] }, skip: [묶지 못한 줄 id], months: 달마다 큰 일, items: [{ i, t, k, l, x?: 'private'|'user', u?: 사용자가 고침 }] }
function recapNew(id, now) { return { v: 1, id, upto: '', made: new Date(now).toISOString(), off: [], names: {}, lines: {}, skip: [], items: [], months: {} }; }
function validateRecap(o) {
  if (!plain(o) || o.v !== 1 || !recapPeriod(o.id) || !plain(o.lines) || !Array.isArray(o.items)) return null;
  const out = { v: 1, id: o.id, upto: validDay(o.upto) ? o.upto : '', made: typeof o.made === 'string' ? o.made.slice(0, 40) : '', off: recapPrefs({ off: o.off }).off, names: {}, lines: {}, skip: [], items: [], months: {} };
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
  out.months = validMonths(out, o.months);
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
  const next = { ...rec, lines: all, items };
  return { rec: { ...next, months: validMonths(next, rec.months), off: [...offs], names: { ...rec.names, ...names }, lines: all, items, skip: rec.skip.filter((id) => own(all, id)), upto: today < p.to ? today : p.to }, todo };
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
  if (recapStale(rec)) { out.stale = true; return out; }
  const c = out.cards; const months = [...countBy(items, (i) => i.day.slice(0, 7))].map(([ym, n]) => {
    const m = own(rec.months, ym) ? rec.months[ym] : { big: [] };
    const big = m.big.map((b, i) => { const ids = new Set(b.i); const its = items.filter((x) => ids.has(x.id)); for (const x of full) if (ids.has(x.id)) x.big = ym + '#' + i; return { t: b.t, n: its.length, key: ym + '#' + i }; }).filter((b) => b.n).sort((a, b) => b.n - a.n);
    return { ym, m: Number(ym.slice(5)), n, big, rest: n - big.reduce((s, b) => s + b.n, 0) };
  });
  if (months[0].ym === from.slice(0, 7) && Number(from.slice(8)) > 7) months[0].from = from;
  const lm = months[months.length - 1]; if (lm.ym === upto.slice(0, 7) && shiftDay(upto, 1).slice(0, 7) === lm.ym) lm.upto = upto;
  c.push({ t: 'cover' });
  const wd = weekdaysBetween(from, upto); const rate = wd ? total / wd : 0;
  c.push({ t: 'pile', n: total, names: total < 30, rate: total < 30 || wd < 10 ? '' : rate > 1 ? 'day' : rate > 0.5 ? 'two' : rate > 0.2 ? 'week' : '' });
  for (const m of months) if (m.big.length) c.push({ t: 'month', ...m });
  const kinds = topOf(countBy(items, (i) => i.kind)); const kn = kinds.filter((k) => k[0] !== 'etc').concat(kinds.filter((k) => k[0] === 'etc'));
  if (kn[0][0] !== 'etc' && kn[0][1] >= 10 && (!kn[1] || kn[0][1] > kn[1][1])) c.push({ t: 'kind', kind: kn[0][0], n: kn[0][1], every: Math.max(1, Math.round((daysBetween(upto, from) + 1) / kn[0][1])), list: kn.map(([kind, n]) => ({ kind, n })) });
  const ty = recapType({ lines, items, from, upto });
  if (ty) c.push({ t: 'type', ...ty });
  c.push({ t: 'sum', list: months });
  return out;
}

const api = { RECAP_KINDS, RECAP_TYPES, RECAP_BATCH, RECAP_LINES_MAX, RECAP_FILE_MAX, RECAP_ID_RE, RECAP_PILE_MAX, recapPeriod, recapOpenPeriod, recapPrefs, recapMark, recapCta, recapMonthItems, recapMonthTodo, recapStale, recapMonthPrompt, recapMonthParse, RECAP_MONTH_ASK, recapLines, recapSensitive, recapGroups, recapPrompt, recapParse, recapMergeAsk, recapMergePrompt, recapMergeApply, recapNew, validateRecap, recapResume, recapSync, recapEdit, recapType, recapPile, recapView };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
