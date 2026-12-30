'use strict';
// @MX:NOTE Markdown, surface blocks, conversation log, activity, terminal checks, slash commands, images. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const {
  talkLine,
} = isNode ? require('./base') : globalThis.MaruLibParts;
const {
  BAD_CHARS_G, cleanQuestText, isPromptBorder,
} = isNode ? require('./todos-input') : globalThis.MaruLibParts;
const {
  isSessionId,
} = isNode ? require('./read-display') : globalThis.MaruLibParts;
const {
  looksSecret,
} = isNode ? require('./workspace-data') : globalThis.MaruLibParts;
const {
  cleanDisplay,
} = isNode ? require('./setup-children') : globalThis.MaruLibParts;
const {
  promptBoxCheck, TERM_PEEK_DEFAULT, TERM_PEEK_MAX, TERM_PEEK_LINE, termPeek, termMenu, termMenuSig,
  termPermKind, termTrust, termPick, termPerm, termPermSig, termPermCanPick, termSurvey, slashPickName,
} = isNode ? require('./cc-screen') : globalThis.MaruLibParts;
const {
  readCleanSend, talkUserSys, readCanSend, readForceOk, readScreenOk, readCanSendFirst, readCanSendScreen,
  readFirstBase, readCanSendForce, readForceBase, readScreenBase, readScreenCtx, readPasteCloseCut,
} = isNode ? require('./list-send') : globalThis.MaruLibParts;

const {
  PLACE_NAME_MAX, PLACE_ADDR_MAX, PLACE_TEL_MAX, PLACE_MAX, placeCardLink, placeWhen, placeCat,
} = isNode ? require('./place') : globalThis.MaruLibParts;

// ---- 마크다운 해석(읽기 화면용). 글 -> 블록 목록. 렌더러는 textContent 로만 그리므로 이스케이프하지 않는다 ----
const MD_INPUT_MAX = 512 * 1024; // 입력 길이 상한. UTF-16 코드 단위 기준이라 글자 수와 다를 수 있다(넘는 뒷부분은 버린다)
const MD_BLOCK_MAX = 210000; // 블록 개수 상한. 아래 한도들은 기록 훅이 남기는 답변 한 편(200000자, UTF-16 으로 많아야 400000 단위)이 닿지 않는 값이다: 읽기 화면은 받은 답변을 다 그린다
const MD_TABLE_COLS = 40; // 표 열 상한
const MD_TABLE_ROWS = 205000; // 표 행 상한(머리줄 제외)
const MD_CODE_LINES = 410000; // 코드 블록 줄 상한
const MD_PIECE_MAX = 410000; // 조각 v 와 코드 text 글자 상한
const MD_LANG_MAX = 40;
const MD_CELLS_MAX = 410000; // 표 칸 총수 상한(모든 표 합계, 머리줄 포함)
const MD_PIECES_MAX = 1200000; // 조각 총수 상한(모든 블록 합계)
// 글을 max 길이(UTF-16 단위)로 자른다. 자른 끝이 짝 없는 높은 서로게이트면 한 칸 더 줄인다
function mdCut(str, max) {
  if (str.length <= max) return str;
  let e = max; const c = str.charCodeAt(e - 1);
  if (c >= 0xD800 && c <= 0xDBFF) e--;
  return str.slice(0, e);
}
// 줄 안 꾸밈을 훑어 push(스타일, 글) 로 낸다. bold 면 일반 글도 'b' 조각이 된다(굵게 안쪽을 한 겹으로 편다).
// 닫는 표시 검색은 위치를 기억하거나 한 번만 훑어 같은 곳을 다시 훑지 않는다(선형)
function mdScan(s, bold, push) {
  const n = s.length; const base = bold ? 'b' : 'text'; let buf = '';
  const cache = Object.create(null);
  const find = (needle, from) => { // from 이 늘어나기만 하는 호출에서만 쓴다
    let p = cache[needle];
    if (p === undefined || (p !== -1 && p < from)) { p = s.indexOf(needle, from); cache[needle] = p; }
    return p;
  };
  const lastTick = s.lastIndexOf('`'); let boldDead = n + 1; // boldDead: 이 위치부터는 닫는 ** 가 없다고 이미 확인됨
  const closeBold = (from) => { // from 부터 코드 조각 밖의 첫 ** 위치, 없으면 -1
    let p = from;
    while (p < n) {
      const c = s.charCodeAt(p);
      if (c === 96) { // 코드 조각이면 통째로 건너뛴다(짝이 없거나 바로 옆이면 글자)
        const q = p === lastTick ? -1 : s.indexOf('`', p + 1);
        p = q > p + 1 ? q + 1 : p + 1; continue;
      }
      if (c === 42 && s.charCodeAt(p + 1) === 42) return p;
      p++;
    }
    return -1;
  };
  const flush = () => { if (buf) { push(base, buf); buf = ''; } };
  const link = (at) => { // s[at] === '[' 일 때 [글](주소) 를 찾는다. {label,url,end} 또는 null
    const j = find(']', at + 1);
    if (j === -1 || s[j + 1] !== '(') return null;
    const k = find(')', j + 2);
    if (k === -1) return null;
    return { label: s.slice(at + 1, j), url: s.slice(j + 2, k), end: k + 1 };
  };
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (c === '`') {
      const j = find('`', i + 1);
      if (j > i + 1) { flush(); push('c', s.slice(i + 1, j)); i = j + 1; continue; }
    } else if (c === '*' && s[i + 1] === '*' && !bold) {
      if (i + 2 < n && i + 2 < boldDead && !/\s/.test(s[i + 2])) {
        const j = closeBold(i + 2);
        if (j === -1) boldDead = i + 2;
        else if (j > i + 2 && !/\s/.test(s[j - 1])) { flush(); mdScan(s.slice(i + 2, j), true, push); i = j + 2; continue; }
      }
    } else if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      const at = c === '[' ? i : i + 1; const r = link(at);
      if (r) {
        if (r.label) { flush(); mdScan(r.label, bold, push); if (r.url) push(base, ' (' + r.url + ')'); } else buf += r.url;
        i = r.end; continue;
      }
    }
    buf += c; i++;
  }
  flush();
}
// 줄 안 꾸밈 -> [{s,v}]. 이웃한 같은 종류(코드 제외)는 합친다. 조각 총수가 상한이면 남는 조각을 버린다
function mdInline(src, st) {
  const out = [];
  mdScan(String(src), false, (s, v) => {
    if (v === '') return;
    const l = out[out.length - 1];
    if (l && s !== 'c' && l.s === s) l.v += v; else out.push({ s, v });
  });
  const res = [];
  for (const p of out) {
    if (st.pieces >= MD_PIECES_MAX) { st.truncated = true; st.full = true; break; }
    st.pieces++;
    if (p.v.length > MD_PIECE_MAX) { st.truncated = true; res.push({ s: p.s, v: mdCut(p.v, MD_PIECE_MAX) }); } else res.push(p);
  }
  return res;
}
const MD_FENCE_RE = /^([ \t]*)(`{3,}|~{3,})(.*)$/; // 1: 들여쓰기, 2: 펜스, 3: 나머지(들여쓰기 칸 수는 가리지 않는다)
const MD_HEAD_RE = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const MD_LIST_RE = /^([ \t]*)([-*]|\d{1,9}\.)[ \t]+(.*)$/;
function mdIsHr(line) { return /^(-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]/g, '')); }
function mdIsTable(line) { return /^[ \t]*\|/.test(line); }
function mdIsQuote(line) { return /^ {0,3}>/.test(line); }
function mdListItem(line) {
  const m = MD_LIST_RE.exec(line);
  if (!m) return null;
  let indent = 0; for (const ch of m[1]) indent += ch === '\t' ? 4 : 1;
  const ordered = m[2].length > 1 || /\d/.test(m[2]);
  return { indent, type: ordered ? 'ol' : 'ul', num: ordered ? parseInt(m[2], 10) : 0, text: m[3].trim() };
}
function mdTableStart(line) { return mdIsTable(line) && line.trim() !== '|'; } // | 하나뿐인 줄은 칸이 없어 표를 열지 못한다(이미 열린 표의 행으로는 쓰인다)
// 문단 도중(inPara)에는 1. 로 시작하는 번호 항목만 목록을 연다. 그 밖의 숫자 줄은 문단에 이어진다
function mdIsStart(line, inPara) {
  if (MD_FENCE_RE.test(line) || MD_HEAD_RE.test(line) || mdIsHr(line) || mdTableStart(line) || mdIsQuote(line)) return true;
  const li = mdListItem(line);
  return !!li && !(inPara && li.type === 'ol' && li.num !== 1);
}
// 표 구분 줄이면 칸 배열, 아니면 null. - 와 | 와 : 와 공백만으로 되고 - 와 | 가 모두 있어야 한다
function mdSepCells(line) {
  if (line === undefined || !/^[-|: \t]+$/.test(line) || !line.includes('-') || !line.includes('|')) return null;
  const sc = mdCells(line);
  return sc.length > 0 && sc.every((c) => /^:?-+:?$/.test(c)) ? sc : null;
}
// 표 한 줄 -> 칸 글자 배열. 맨 앞 | 와 맨 뒤 | 는 칸이 아니다. \| 는 글자 |
function mdCells(line) {
  const t = line.trim(); const cells = []; let cur = ''; let endsSep = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]; endsSep = false;
    if (ch === '\\' && t[i + 1] === '|') { cur += '|'; i++; } else if (ch === '|') { cells.push(cur); cur = ''; endsSep = true; } else cur += ch;
  }
  cells.push(cur);
  if (t[0] === '|') cells.shift();
  if (endsSep) cells.pop();
  return cells.map((c) => c.trim());
}
function mdAlignOf(cell) {
  const l = cell[0] === ':'; const r = cell[cell.length - 1] === ':';
  return l && r ? 'center' : l ? 'left' : r ? 'right' : null;
}
// 표 줄 목록(첫 줄이 머리줄, 둘째 줄이 구분 줄이면 정렬을 뽑는다) -> 표 블록. 칸 총수 상한이면 머리줄도 못 만들어 null.
// inl(칸 글자) 은 칸 하나의 조각 배열을 낸다. mdParse 와 화면 블록(surfaceParse)이 같이 쓴다
function mdTableBuild(rowsRaw, st, maxCols, maxRows, inl) {
  const headCells = mdCells(rowsRaw[0]); let align = []; let from = 1;
  if (rowsRaw.length > 1) {
    const sc = mdSepCells(rowsRaw[1]);
    if (sc) { align = sc.map(mdAlignOf); from = 2; }
  }
  const width = Math.min(headCells.length, maxCols); let cut = headCells.length > maxCols;
  const fit = (cells) => { // 칸 총수 상한을 넘기면 null
    if (st.cells + width > MD_CELLS_MAX) { st.truncated = true; st.full = true; return null; }
    st.cells += width; const r = []; for (let k = 0; k < width; k++) r.push(inl(cells[k] === undefined ? '' : cells[k])); return r;
  };
  const head = fit(headCells);
  if (!head) return null;
  const rows = [];
  for (let k = from; k < rowsRaw.length && !st.full; k++) {
    if (rows.length >= maxRows) { cut = true; break; }
    const r = fit(mdCells(rowsRaw[k]));
    if (!r) { cut = true; break; }
    rows.push(r);
  }
  const al = []; for (let k = 0; k < width; k++) al.push(align[k] === undefined ? null : align[k]);
  const b = { t: 'table', align: al, head, rows };
  if (cut) { b.cut = true; st.truncated = true; }
  return b;
}
// 답 글에 섞인 마루 숨김 표지 걸러 내기(reading-view R48)
// 마루 숨김 표지(`<!-- maru-react: 👍 -->`·`maru-used`·`maru-tasks` 같은 `<!-- maru-이름: … -->`)는 앱이 읽는 약속이라 어느 자리에 있든 그리지 않는다.
// 모델이 줄 맨 앞·글 가운데·다른 표지 뒤처럼 정해진 자리를 벗어나 달아도 글로 새지 않게, 코드 펜스와 인라인 코드 밖이면 줄 어디서든 뗀다(예시로 옮겨 적은 표지는 코드 안이라 그대로).
// 반환: { text, marks: [{ name, val }] }. 표지가 없으면 text 는 받은 그대로다. 표지만 있던 줄은 줄째 없앤다
const MARU_MARK_G = /<!--[ \t]*maru-([a-z][a-z-]{0,23})[ \t]*:([^\n]{0,4000}?)-->/g; // 한 줄 안에서만(역추적이 줄 길이에 갇힌다)
function mdDropMarks(text) {
  if (typeof text !== 'string' || !text.includes('maru-')) return { text: typeof text === 'string' ? text : '', marks: [] };
  const marks = []; const out = []; let fence = null; let hit = false;
  for (const line of text.split('\n')) {
    const fm = /^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})/.exec(line);
    if (fence) { if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length && !line.slice(fm.index + fm[0].length).trim()) fence = null; out.push(line); continue; }
    if (fm) { fence = fm[1]; out.push(line); continue; }
    if (!line.includes('maru-')) { out.push(line); continue; }
    let got = false; // 인라인 코드(`…`) 밖의 조각에서만 뗀다
    const segs = line.split(/(`+[^`]*`+)/);
    for (let k = 0; k < segs.length; k += 2) segs[k] = segs[k].replace(MARU_MARK_G, (m0, name, val) => { got = true; if (marks.length < 16) marks.push({ name, val: val.trim() }); return '\u0000'; });
    if (!got) { out.push(line); continue; }
    hit = true;
    const ind = /^[ \t]*/.exec(line)[0];
    const rest = segs.join('').slice(ind.length).replace(/[ \t]*\u0000[ \t]*/g, ' ').trim();
    if (rest) out.push(ind + rest);
  }
  return hit ? { text: out.join('\n'), marks } : { text, marks };
}
function mdParse(text) {
  const st = { truncated: false, full: false, pieces: 0, cells: 0 }; const blocks = []; let clean = '';
  try {
    if (typeof text !== 'string') return { blocks: [], truncated: false };
    if (text.length > MD_INPUT_MAX) { text = mdCut(text, MD_INPUT_MAX); st.truncated = true; }
    text = mdDropMarks(text).text; // 마루 숨김 표지는 어느 화면(답·보고·노트·미리보기)에서도 글로 그리지 않는다
    // 탭과 \n 만 남기고 BAD_CHARS 에 드는 문자를 지운다. 줄 구분 문자(U+2028/2029)는 \n 으로 바꾼다
    clean = text.replace(/\r\n/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === ' ' || c === ' ' ? '\n' : ''));
    const lines = clean.split('\n');
    const nl = lines.length;
    const add = (b) => { if (blocks.length >= MD_BLOCK_MAX) { st.truncated = true; return false; } blocks.push(b); return !st.full; };
    let i = 0;
    while (i < nl) {
      const line = lines[i];
      if (line.trim() === '') { i++; continue; }
      let m = MD_FENCE_RE.exec(line);
      if (m && !(m[2][0] === '`' && m[3].includes('`'))) { // 코드 펜스
        const ind = m[1].length; const ch = m[2][0]; const len = m[2].length; const lang = m[3].trim().split(/\s/)[0].slice(0, MD_LANG_MAX);
        const body = []; let cut = false; let closed = false; i++;
        while (i < nl) {
          const cl = lines[i]; const cm = MD_FENCE_RE.exec(cl);
          if (cm && cm[2][0] === ch && cm[2].length >= len && cm[3].trim() === '') { i++; closed = true; break; }
          if (body.length < MD_CODE_LINES) { let k = 0; while (k < ind && (cl[k] === ' ' || cl[k] === '\t')) k++; body.push(cl.slice(k)); } else cut = true; // 여는 펜스의 들여쓰기만큼만 걷는다
          i++;
        }
        let code = body.join('\n');
        if (code.length > MD_PIECE_MAX) { code = mdCut(code, MD_PIECE_MAX); cut = true; }
        const b = { t: 'code', lang, text: code };
        if (!closed) b.open = true; // 닫는 펜스 없이 끝났다(화면 블록은 이런 블록을 화면으로 바꾸지 않는다)
        if (cut) { b.cut = true; st.truncated = true; }
        if (!add(b)) break;
        continue;
      }
      m = MD_HEAD_RE.exec(line);
      if (m) { if (!add({ t: 'h', level: Math.min(m[1].length, 3), inl: mdInline(m[2].trim(), st) })) break; i++; continue; }
      if (mdIsHr(line)) { if (!add({ t: 'hr' })) break; i++; continue; }
      const pipeless = !mdIsTable(line) && line.includes('|') && mdSepCells(lines[i + 1]) !== null && !MD_LIST_RE.test(line) && !mdIsQuote(line); // 첫 칸 앞 | 가 없는 표: 다음 줄이 구분 줄일 때만
      if (mdTableStart(line) || pipeless) { // 표
        const rowsRaw = [lines[i++]];
        if (pipeless) { rowsRaw.push(lines[i++]); while (i < nl && lines[i].trim() !== '' && lines[i].includes('|') && !mdIsStart(lines[i])) rowsRaw.push(lines[i++]); } else while (i < nl && mdIsTable(lines[i])) rowsRaw.push(lines[i++]);
        const b = mdTableBuild(rowsRaw, st, MD_TABLE_COLS, MD_TABLE_ROWS, (c) => mdInline(c, st));
        if (!b) break;
        if (!add(b)) break;
        continue;
      }
      if (mdIsQuote(line)) { // 인용
        // 줄마다 따로 둔다(화면이 줄을 바꾼다). 빈 > 줄은 빈 줄 하나로 남기고, 앞뒤 빈 줄과 이어진 빈 줄은 버린다
        const parts = []; while (i < nl && mdIsQuote(lines[i])) { const q = lines[i++].replace(/^ {0,3}>[ \t]?/, '').trim(); if (q || (parts.length && parts[parts.length - 1])) parts.push(q); }
        while (parts.length && !parts[parts.length - 1]) parts.pop();
        if (!add({ t: 'quote', lines: parts.map((q) => (q ? mdInline(q, st) : [])) })) break;
        continue;
      }
      const first = mdListItem(line);
      if (first) { // 목록: 첫 항목 들여쓰기보다 2칸 이상 깊으면 하위 항목
        const items = []; let cur = null; let last = null;
        while (i < nl) {
          const ln = lines[i];
          if (ln.trim() === '') { let k = i; while (k < nl && lines[k].trim() === '') k++; if (k < nl && !mdIsHr(lines[k]) && mdListItem(lines[k])) { i = k; continue; } break; }
          if (mdIsHr(ln)) break;
          const li = mdListItem(ln);
          if (li) {
            if (li.indent >= first.indent + 2 && cur) {
              if (!cur.sub) cur.sub = { t: li.type, start: li.num, items: [] };
              last = { raw: li.text }; cur.sub.items.push(last);
            } else if (li.type !== first.type) break;
            else { cur = { raw: li.text }; items.push(cur); last = cur; }
          } else if (/^[ \t]{2,}/.test(ln) && !mdIsStart(ln) && last) last.raw += ' ' + ln.trim();
          else break;
          i++;
        }
        const b = { t: first.type, items: items.map((it) => {
          const o = { inl: mdInline(it.raw, st) };
          if (it.sub) { o.sub = { t: it.sub.t, items: it.sub.items.map((x) => ({ inl: mdInline(x.raw, st) })) }; if (it.sub.t === 'ol') o.sub.start = it.sub.start; }
          return o;
        }) };
        if (first.type === 'ol') b.start = first.num;
        if (!add(b)) break;
        continue;
      }
      const para = [line.trim()]; i++; // 문단(모르는 모양도 여기로 온다)
      while (i < nl && lines[i].trim() !== '' && !mdIsStart(lines[i], true)) para.push(lines[i++].trim());
      if (!add({ t: 'p', inl: mdInline(para.join(' '), st) })) break;
    }
  } catch { // 예외가 나도 답변을 지우지 않는다: 정리한 원문 앞부분을 문단 하나로 낸다
    try {
      const v = mdCut(clean.trim(), MD_PIECE_MAX);
      return { blocks: v ? [{ t: 'p', inl: [{ s: 'text', v }] }] : [], truncated: true };
    } catch { return { blocks: [], truncated: true }; }
  }
  return { blocks, truncated: st.truncated };
}

// ---- 화면 블록 해석(읽기 화면 2부). 언어 이름이 maru-surface 인 코드 블록의 글 -> 부품 목록. 규격은 docs/plans/surface-panel.md 11절 ----
// @MX:ANCHOR [surf-limits] 블록과 부품의 한도 상수가 모인 구역의 시작
// @MX:SPEC docs/specs/surface-block.md
const SURF_LINES_MAX = 2000; // 블록 줄 상한. 넘으면 블록을 바꾸지 않고 코드 블록으로 둔다(talkSurface)
const SURF_CHARS_MAX = 200000; // 블록 글자 상한(정리 뒤, UTF-16 단위)
const SURF_TITLE_MAX = 60;
const SURF_SUB_MAX = 120; // sub(제목 아래 부제) 는 1개
const SURF_SECTIONS_MAX = 40; const SURF_SECTION_TITLE_MAX = 60; const SURF_SECTION_DESC_MAX = 120;
const SURF_CARDS_MAX = 60; const SURF_CARD_TITLE_MAX = 40; const SURF_CARD_DESC_MAX = 160; const SURF_CARD_TAG_MAX = 24; // 연달은 card 줄은 한 묶음
const SURF_STATS_MAX = 40; const SURF_STAT_LABEL_MAX = 30; const SURF_STAT_VALUE_MAX = 20; const SURF_STAT_NOTE_MAX = 40;
const SURF_BARS_MAX = 40; const SURF_BAR_TEXT_MAX = 20; // 막대 이름은 SURF_STAT_LABEL_MAX 를 쓴다
const SURF_KV_MAX = 80; const SURF_KV_KEY_MAX = 30; const SURF_KV_VALUE_MAX = 200;
const SURF_NOTES_MAX = 30; const SURF_NOTE_TEXT_MAX = 300; // note 와 warn 을 합친 개수
const SURF_TABLES_MAX = 12; const SURF_TABLE_COLS = 8; const SURF_TABLE_ROWS = 100; const SURF_CELL_MAX = 200;
const SURF_CHOICE_MIN = 2; const SURF_CHOICE_MAX = 5; const SURF_OPTION_MAX = 120; const SURF_QUESTION_MAX = 300; const SURF_OPT_DESC_MAX = 300; const SURF_OPT_SRC_MAX = 200;
const SURF_NEXT_MAX = 3; const SURF_NEXT_TEXT_MAX = 120;
const SURF_TEXT_MAX = 2000; // 글 한 줄 부품의 글자 상한. 넘는 줄은 버리지 않고 여러 부품으로 나눈다
// 질문에 맞게 고르는 항목(§25): line·bars 그래프(블록당 합쳐 3개, 점 2~24개), range·strip 묶음(각 2개, 묶음당 12줄), stat 의 증감, 아이콘 허용 목록
const SURF_GRAPHS_MAX = 12; const SURF_PTS_MIN = 2; const SURF_PTS_MAX = 60; const SURF_UNIT_MAX = 12; const SURF_NUMTEXT_MAX = 24; const SURF_NUM_ABS_MAX = 1e12; const SURF_LABELS_MAX = 8;
const SURF_RANGE_MAX = 40; const SURF_RANGE_GROUPS_MAX = 12; const SURF_STRIP_MAX = 40; const SURF_STRIP_GROUPS_MAX = 12;
const SURF_STRIP_SUB_MAX = 120; // strip 의 작은 글 한도(check 근거와 같다). 예전에는 stat 설명 한도(40자)로 잘라 문장이 중간에 끊겼다
const SURF_STRIP_VALUE_MAX = 60; // strip 의 값 한도. 예전에는 stat 의 큰 글자 값 한도(20자)를 같이 써서 클래스 이름 같은 값이 중간에 끊겼다
const SURF_STRIP_LIST_SUB = 12; // 작은 글이 이보다 긴 칸이 있으면 그 묶음을 칸이 아니라 줄 목록으로 그린다
const SURF_STRIP_LIST_VALUE = 20; // 값이 이보다 긴 칸이 있으면 그 묶음을 줄 목록으로 그린다. stat 의 값 한도와 따로 둔다
const SURF_TRENDS = new Set(['up', 'down', 'flat', 'warn']); // warn: 값과 설명을 경고색으로(화살표 없음)
// 열 수(§26). 수치 카드: 1~4개는 그 수, 5개는 5, 6개는 3(3x2), 7~8개는 4. 카드: 1개 1, 2개 2, 3개 3, 4개 2(2x2), 5~9개 3
function surfStatCols(n) { const k = Math.floor(Number(n)); if (!(k >= 1)) return 1; return k <= 5 ? k : k === 6 ? 3 : 4; }
function surfCardCols(n) { const k = Math.floor(Number(n)); if (!(k >= 1)) return 1; return k <= 3 ? k : k === 4 ? 2 : 3; }
// @MX:ANCHOR [surf-icons] 아이콘 허용 목록
// @MX:SPEC docs/specs/surface-block.md
const SURF_ICONS = new Set(['sun', 'cloud', 'rain', 'snow', 'storm', 'wind', 'fog', 'moon', 'up', 'down', 'flat', 'check', 'warn', 'clock', 'calendar', 'money', 'home', 'user', 'file', 'star']);
const SURF_STRICT_NUM_RE = /^-?[0-9]+(?:\.[0-9]+)?$/; // 쉼표·단위·지수·부호 + 가 붙은 글은 숫자가 아니다
// 숫자 칸 검증: 엄격한 십진수이고 유한하며 절댓값 1e12 이하일 때만 수. 아니면 NaN
// @MX:ANCHOR [surf-num] 그래프 숫자를 엄격하게 해석한다
// @MX:SPEC docs/specs/surface-block.md
function surfNum(s) {
  if (typeof s !== 'string') return NaN;
  const v = s.trim(); if (!SURF_STRICT_NUM_RE.test(v)) return NaN;
  const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= SURF_NUM_ABS_MAX ? (n === 0 ? 0 : n) : NaN;
}
function surfIcon(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return SURF_ICONS.has(v) ? v : ''; } // 허용 목록 밖은 빈 글
function surfTrend(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return SURF_TRENDS.has(v) ? v : ''; }
// 눈금 글: 소수 둘째 자리까지, 천 단위 쉼표
function surfFmt(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const d = Math.abs(n) >= 1 || n === 0 ? 2 : 6; const f = Math.pow(10, d); const r = Math.round(n * f) / f; return (r === 0 ? 0 : r).toLocaleString('en-US', { maximumFractionDigits: d });
}
// 세로축: 값들의 최솟값~최댓값에 여유를 두고 눈금 3개쯤. zeroBase 면 0 을 항상 포함(막대의 기준선). 값이 모두 같아도 0 으로 나누지 않는다
// @MX:ANCHOR [surf-axis] 그래프 눈금을 정한다
// @MX:SPEC docs/specs/surface-block.md
function surfAxis(values, zeroBase) {
  const vs = (Array.isArray(values) ? values : []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!vs.length) return { min: 0, max: 1, ticks: [0, 1] };
  let lo = Math.min(...vs); let hi = Math.max(...vs);
  if (zeroBase) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); if (hi === lo) hi = 1; }
  else if (hi === lo) { const d = Math.abs(hi) > 0 ? Math.abs(hi) * 0.1 : 1; lo -= d; hi += d; }
  const pad = (hi - lo) * 0.08;
  if (zeroBase) { if (lo < 0) lo -= pad; if (hi > 0) hi += pad; } else { lo -= pad; hi += pad; }
  if (!(hi > lo)) hi = lo + 1; // 아주 작거나 아주 가까운 값은 여유를 더해도 같다: 0 으로 나누지 않게
  const ends = () => { const a = Number(lo.toPrecision(12)); const b = Number(hi.toPrecision(12)); return a === b ? [a] : [a, b]; }; // 같은 값의 눈금은 하나로
  const raw = (hi - lo) / 2; const mag = Math.pow(10, Math.floor(Math.log10(raw))); const norm = raw / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag; // span/2 를 넘지 않는 가장 큰 1·2·5 꼴 간격: 눈금 3개쯤
  if (!(step > 0) || !Number.isFinite(step)) return { min: lo, max: hi, ticks: ends() }; // 간격을 구하지 못하면 [min, max] 두 눈금
  const ticks = []; const k0 = Math.ceil(lo / step - 1e-9); // 아래 반복은 g 로 64번까지만(같은 값이 이어져도 끝난다)
  for (let k = k0, g = 0; ticks.length < 8 && g < 64; k++, g++) { const v = Number((k * step).toPrecision(12)); if (k * step > hi + step * 1e-9) break; if (!ticks.length || ticks[ticks.length - 1] !== v) ticks.push(v); }
  if (ticks.length < 2) return { min: lo, max: hi, ticks: ends() };
  return { min: lo, max: hi, ticks };
}
// 큰 수 줄여 적기(눈금·값 글자): 절댓값 1만 미만은 surfFmt 그대로. 한국어는 만·억·조, 그 밖의 언어는 K·M·B·T. 유효 숫자 3자리쯤
function surfFmtShort(n, lang) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  if (Math.abs(n) < 1e4) return surfFmt(n);
  const ko = lang === 'ko'; const units = ko ? [['만', 1e4], ['억', 1e8], ['조', 1e12]] : [['K', 1e3], ['M', 1e6], ['B', 1e9], ['T', 1e12]];
  const lim = ko ? 1e4 : 1e3; // 이 값에 닿으면 다음 단위로 올린다
  const a = Math.abs(n); let u = 0; while (u + 1 < units.length && a >= units[u + 1][1]) u++;
  const fmt = (x) => (x >= 100 ? String(Math.round(x)) : String(Number(x.toPrecision(3))));
  let s = fmt(a / units[u][1]);
  if (Number(s) >= lim && u + 1 < units.length) { u++; s = fmt(a / units[u][1]); }
  return (n < 0 ? '-' : '') + s + units[u][0];
}
// 가로축 이름표: n 개 중 겹치지 않게 최대 max 개쯤만 고른 위치(처음부터 일정한 간격)
function surfLabelIdx(n, max) {
  const out = []; if (!(n > 0)) return out;
  const m = Math.max(1, Math.floor(max)); if (n <= m) { for (let i = 0; i < n; i++) out.push(i); return out; }
  const step = Math.ceil((n - 1) / Math.max(1, m - 1));
  for (let i = 0; i < n; i += step) out.push(i);
  return out;
}
function surfKvShort(items) { return Array.isArray(items) && items.length > 0 && items.every((x) => x && typeof x.v === 'string' && Array.from(x.v).length <= 24); } // kv 값이 모두 24자 이하면 가로 3칸 격자
// ---- 새 답변 형식(§27): check 부품, warn 조건 칸, 접히는 section, 카드 목록 전환, choice 가로 한 줄 ----
const SURF_CHECKS_MAX = 40; const SURF_CHECK_ITEM_MAX = 60; const SURF_CHECK_BASIS_MAX = 120; // check 줄은 블록당 40줄
const SURF_WARN_COND_MAX = 120; const SURF_WARN_BOLD_MAX = 60; // warn 첫 칸이 이 글자 수를 넘으면 굵게 그리지 않는다
const SURF_CARD_LIST_DESC = 20; const SURF_CARD_LIST_COUNT = 5; // 카드 설명이 20자를 넘는 것이 있거나 5개 이상이면 상태 목록
const SURF_CHOICE_ROW_COUNT = 3; const SURF_CHOICE_ROW_LEN = 20; // 선택지 3개 이하, 모두 20자 이하면 가로 한 줄
// check 의 첫 칸: ok(확인함)·no(확인 못 함)·skip(하지 않음)만. 다른 값은 ''
function surfCheckState(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return v === 'ok' || v === 'no' || v === 'skip' ? v : ''; }
function surfCheckCounts(items) {
  const c = { ok: 0, no: 0, skip: 0 };
  for (const x of Array.isArray(items) ? items : []) if (x && Object.prototype.hasOwnProperty.call(c, x.state)) c[x.state]++;
  return c;
}
function surfWarnBold(text) { return typeof text === 'string' && Array.from(text).length <= SURF_WARN_BOLD_MAX; }
const SURF_TAG_POS = new Set(['안전', '통과', '완료', '정상', '해결', 'ok', 'pass', 'safe', 'done']);
const SURF_TAG_WARN = new Set(['주의', '미확인', '확인 필요', '보류', 'warn', 'caution', 'pending']);
const SURF_TAG_NEG = new Set(['실패', '위험', '오류', '차단', 'fail', 'error', 'risk', 'blocked']);
// 카드 태그가 상태 낱말이면 pos·warn·neg, 아니면 ''. 대소문자와 앞뒤 공백은 무시하고 정확히 일치할 때만
function surfTagKind(tag) {
  const v = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
  return SURF_TAG_POS.has(v) ? 'pos' : SURF_TAG_WARN.has(v) ? 'warn' : SURF_TAG_NEG.has(v) ? 'neg' : '';
}
// strip 묶음을 줄 목록으로 그릴까(순수): 작은 글이 SURF_STRIP_LIST_SUB 자를 넘거나 값이 SURF_STRIP_LIST_VALUE 자를 넘는 칸이 하나라도 있으면 참. 좁은 칸에 문장을 넣으면 서너 글자씩 접혀 읽을 수 없다
function surfStripsList(items) {
  return Array.isArray(items) && items.some((s) => s && ((typeof s.sub === 'string' && Array.from(s.sub).length > SURF_STRIP_LIST_SUB) || (typeof s.value === 'string' && Array.from(s.value).length > SURF_STRIP_LIST_VALUE)));
}
function surfCardsList(items) {
  if (!Array.isArray(items) || !items.length) return false;
  return items.length >= SURF_CARD_LIST_COUNT || items.some((x) => x && typeof x.desc === 'string' && Array.from(x.desc).length > SURF_CARD_LIST_DESC);
}
// 선택지 설명(순수): notes[k] = { desc, src } 에서 그릴 글이 있는 것만. 화면에 보이기만 하고 보내는 글에는 넣지 않는다(surface-block R16)
function surfOptNote(notes, k) {
  const n = Array.isArray(notes) ? notes[k] : null; if (!n || typeof n !== 'object') return null;
  const desc = typeof n.desc === 'string' ? n.desc : ''; const src = typeof n.src === 'string' ? n.src : '';
  return desc || src ? { desc, src } : null;
}
function surfChoiceRow(options) {
  return Array.isArray(options) && options.length > 0 && options.length <= SURF_CHOICE_ROW_COUNT && options.every((o) => typeof o === 'string' && Array.from(o).length <= SURF_CHOICE_ROW_LEN);
}
// 구역 몸통이 끝나는 부품: 다음 section, check, choice, warn(note 는 아니다). title·sub 는 부품이 아니라 몸통 밖이고 next 도 parts 밖이다
function surfFoldEnd(p) { return !!p && (p.t === 'section' || p.t === 'checks' || p.t === 'choice' || (p.t === 'note' && p.kind === 'warn')); }
function surfItemCount(p) {
  if (!p || typeof p !== 'object') return 0;
  if (Array.isArray(p.items)) return p.items.length;
  if (p.t === 'chart') return Array.isArray(p.points) ? p.points.length : Array.isArray(p.rows) ? p.rows.length : 0;
  if (p.t === 'table') return Array.isArray(p.rows) ? p.rows.length : 0;
  return 1;
}
// parts[k] 가 접히는(closed) section 일 때 그 몸통 부품 개수. 접을 수 있는 부품만 센다
function surfFoldLen(parts, k) {
  if (!Array.isArray(parts) || !parts[k] || parts[k].t !== 'section') return 0;
  let j = k + 1; while (j < parts.length && !surfFoldEnd(parts[j])) j++;
  return j - k - 1;
}
const SURF_KEYS = new Set(['title', 'sub', 'section', 'check', 'card', 'stat', 'bar', 'kv', 'note', 'warn', 'table', 'choice', 'next', 'line', 'bars', 'range', 'strip', 'project', 'place', 'booked']);
const SURF_KEY_RE = /^ {0,4}([a-z]+) *:(.*)$/; // 앞 공백 4칸 이하, 콜론 앞 공백을 받는다
const SURF_OPT_RE = /^[ \t]*[-*][ \t]+(.*)$/;
const SURF_LSEP_RE = new RegExp('^[\\n\\r\\u2028\\u2029]$'); // 줄 구분 글자 하나
const SURF_LAST_LINE_RE = new RegExp('[\\n\\r\\u2028\\u2029][^\\n\\r\\u2028\\u2029]*$'); // 마지막 줄(구분 글자부터)
const SURF_CMD_RE =/^[!\/#]/; // 정리한 뒤 맨 앞이 이 글자인 글은 단추로 만들지 않는다(명령·슬래시 명령·주석처럼 보낼 수 있다)
const SURF_NUM = '[0-9]+(?:\\.[0-9]+)?';
const SURF_FRAC_RE = new RegExp('^(' + SURF_NUM + ')[ \\t]*/[ \\t]*(' + SURF_NUM + ')$');
const SURF_PCT_RE = new RegExp('^(' + SURF_NUM + ')[ \\t]*%$');
// ---- Project 로 보내기(project: 줄). 앱은 입력창에 `/send-to-project [링크] 전할 말` 을 채우기만 한다. Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다 ----
const SEND_PROJECT_NAME_MAX = 60; const SEND_PROJECT_MSG_MAX = 1500;
const SEND_PROJECT_LINK_RE = /^https:\/\/claude\.ai\/code\/project\/[A-Za-z0-9_-]{6,80}$/; // claude.ai/code 의 Project 링크만. 다른 주소·쿼리·조각은 받지 않는다
// 비밀값처럼 보이는 글(키·토큰·비밀번호). 걸리면 채우지 않는다. 모든 비밀을 잡지는 못한다: 모델 지시문의 규칙(비밀값을 넣지 않는다)이 먼저다
const SEND_PROJECT_SECRET_RES = [
  /\bsk-[A-Za-z0-9_-]{16,}/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bxox[abposr]-[A-Za-z0-9-]{10,}/, /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/, /\bglpat-[A-Za-z0-9_-]{16,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/, /\bnpm_[A-Za-z0-9]{30,}/, /\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/,
  /(?:password|passwd|pwd|secret|token|api[_-]?key|비밀번호|비번|암호|패스워드|토큰)\s*(?:[:=]|은|는|이|가)?\s*(?=\S*[0-9])(?=\S*[A-Za-z])\S{6,}/i, // 값에 글자와 숫자가 섞였을 때만(「토큰: 사용량」 같은 말은 아니다)
];
function sendProjectSecret(s) { return typeof s === 'string' && SEND_PROJECT_SECRET_RES.some((re) => re.test(s)); }
// 링크(빈 글이면 없음)와 전할 말 -> { ok:true, cmd } | { ok:false, reason }. 이유: empty(전할 말 없음), long(1500자 초과), link(허용하지 않는 링크), secret(비밀값 모양), cmd(전할 말이 명령 모양)
// @MX:ANCHOR [send-project-cmd] Project 로 보낼 명령 글을 만든다(파서와 렌더러의 채우기가 같이 쓴다)
// @MX:SPEC docs/specs/surface-block.md
function sendProjectCmd(link, msg) {
  try {
    const l = typeof link === 'string' ? link.trim() : '';
    if (l && !SEND_PROJECT_LINK_RE.test(l)) return { ok: false, reason: 'link' };
    const c = readCleanSend(typeof msg === 'string' ? msg : '');
    if (!c.ok) return { ok: false, reason: 'empty' };
    const m = c.text.replace(/\s+/g, ' ').trim(); // 한 줄로: 둘째 줄부터는 명령의 다른 인자로 읽힐 수 있다
    if (!m) return { ok: false, reason: 'empty' };
    if (m.length > SEND_PROJECT_MSG_MAX) return { ok: false, reason: 'long' };
    if (SURF_CMD_RE.test(m)) return { ok: false, reason: 'cmd' };
    if (sendProjectSecret(m)) return { ok: false, reason: 'secret' };
    if (!l && /^https?:\/\//i.test(m)) return { ok: false, reason: 'link' }; // 링크 칸이 비면 전할 말 첫머리의 주소가 대상으로 읽힌다
    return { ok: true, cmd: '/send-to-project ' + (l ? l + ' ' : '') + m };
  } catch { return { ok: false, reason: 'empty' }; }
}
// 칸 나누기: | 로 나누고 \| 는 글자 |. 칸 앞뒤 공백은 지운다
function surfCells(s) {
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; } else if (ch === '|') { cells.push(cur.trim()); cur = ''; } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}
// @MX:ANCHOR [surf-parse] 블록 글을 부품 목록으로 바꾸는 파서
// @MX:SPEC docs/specs/surface-block.md
function surfaceParse(text) {
  const out = { ok: false, title: '', sub: '', parts: [], next: [], truncated: false };
  try {
    if (typeof text !== 'string') return out;
    let raw = text;
    let tailCut = false; // 제한 때문에 뒤쪽 글을 읽지 않았다
    if (raw.length > SURF_CHARS_MAX * 4) { // 정리 전의 터무니없는 크기는 훑지 않는다. 줄 끝이 아닌 곳에서 잘렸으면 마지막 줄 전체를 버린다
      const e = mdCut(raw, SURF_CHARS_MAX * 4); const nx = raw.charAt(e.length);
      raw = SURF_LSEP_RE.test(nx) ? e : e.slice(0, Math.max(e.search(SURF_LAST_LINE_RE), 0));
      out.truncated = true; tailCut = true;
    }
    // mdParse 와 같은 정리: 탭·\n 만 남기고 BAD_CHARS 를 지운다. 줄 구분 문자는 \n 으로. 탭은 공백으로
    let clean = raw.replace(/\r\n?/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === '\u2028' || c === '\u2029' ? '\n' : '')).replace(/\t/g, ' ').trimEnd();
    if (clean.length > SURF_CHARS_MAX) { // 글자 상한: 잘린 곳이 줄 끝이 아니면 마지막 줄 전체를 버린다(잘린 문장이 단추가 되지 않게)
      const e = mdCut(clean, SURF_CHARS_MAX);
      clean = clean.charAt(e.length) === '\n' ? e : e.slice(0, Math.max(e.lastIndexOf('\n'), 0));
      out.truncated = true; tailCut = true;
    }
    let lines = clean.split('\n');
    if (lines.length > SURF_LINES_MAX) { lines = lines.slice(0, SURF_LINES_MAX); out.truncated = true; tailCut = true; }
    const parts = out.parts;
    // 버리지 않는다: 부품이 담지 못한 내용이 있으면(개수 한도를 넘은 줄, 잘린 칸) lost 를 세우고, 그 줄의 원문을 글 부품으로 바로 뒤에 그린다(flush)
    let lost = false; let from = 0;
    const fit = (s, max, dots) => { // 공백을 줄이고 max 로 자른다(자르면 lost). dots 가 참이면 자른 끝에 … 를 붙인다(전체 길이는 max 를 넘지 않는다)
      const v = s.replace(/\s+/g, ' ').trim();
      if (v.length <= max) return v;
      lost = true; return dots === true ? mdCut(v, max - 1).trim() + '…' : mdCut(v, max).trim();
    };
    const full = (s) => { const r = readCleanSend(s); return r.ok ? r.text.replace(/\s+/g, ' ').trim() : ''; }; // 선택지·next: 입력창이 보낼 때와 같은 정리를 거친 한 줄. 자르지 않는다
    // 부품이 쓰지 않는 뒤 칸(n 번째부터)에 글이 있으면 원문 줄을 덧붙이게 한다: 칸을 말없이 버리지 않는다
    const extra = (c, n) => { for (let k = n; k < c.length; k++) if (c[k]) { lost = true; return; } };
    // 넷째 칸이 아이콘 이름 모양(영문 한 낱말)이면 목록에 없는 이름이어도 내용으로 보지 않는다
    const iconSlot = (v) => typeof v === 'string' && /^[A-Za-z][A-Za-z-]{0,19}$/.test(v.trim());
    const addText = (s) => { // 글 한 줄. 길면 자르지 않고 SURF_TEXT_MAX 씩 여러 부품으로 나눈다
      let v = s.replace(/\s+/g, ' ').trim();
      while (v.length > SURF_TEXT_MAX) { const h = mdCut(v, SURF_TEXT_MAX); if (!h) break; parts.push({ t: 'text', text: h }); v = v.slice(h.length); }
      if (v) parts.push({ t: 'text', text: v });
    };
    const flush = (to) => { if (lost) { for (let k = from; k < to; k++) if (lines[k].trim()) addText(lines[k]); } lost = false; from = to; };
    const cnt = { projects: 0, places: 0, checks: 0, stats: 0, bars: 0, kv: 0, notes: 0, sections: 0, cards: 0, graphs: 0, tables: 0, rangeGroups: 0, stripGroups: 0 }; let haveTitle = false; let haveSub = false; let haveChoice = false;
    const group = (kind, item) => { const l = parts[parts.length - 1]; if (l && l.t === kind) l.items.push(item); else parts.push({ t: kind, items: [item] }); };
    let i = 0;
    while (i < lines.length) {
      flush(i);
      const line = lines[i]; i++;
      if (!line.trim()) continue;
      const m = SURF_KEY_RE.exec(line);
      const key = m && SURF_KEYS.has(m[1]) ? m[1] : null;
      if (!key) { addText(line); continue; }
      const rest = m[2].trim();
      if (key === 'title') {
        if (!rest) addText(line); else if (!haveTitle) { out.title = fit(rest, SURF_TITLE_MAX); haveTitle = true; } else lost = true; // 둘째 title 은 버린다
      } else if (key === 'sub') {
        if (!rest) addText(line); else if (!haveSub) { out.sub = fit(rest, SURF_SUB_MAX); haveSub = true; } else lost = true; // 둘째 sub 는 버린다
      } else if (key === 'section') {
        const c = surfCells(rest);
        if (!c[0]) addText(line);
        else if (cnt.sections >= SURF_SECTIONS_MAX) lost = true;
        else {
          cnt.sections++; const two = c.length === 2 && c[1].trim().toLowerCase() === 'closed'; // 칸이 둘이고 둘째 칸이 closed 면 설명 없이 접는다
          const sec = { t: 'section', title: fit(c[0], SURF_SECTION_TITLE_MAX), desc: two ? '' : fit(c[1] || '', SURF_SECTION_DESC_MAX) };
          const third = (c[2] || '').trim().toLowerCase() === 'closed';
          extra(c, two || third ? 3 : 2);
          if (two || third) sec.closed = true; // 몸통이 비면 아래에서 평범한 제목으로 되돌린다
          parts.push(sec);
        }
      } else if (key === 'check') {
        const c = surfCells(rest); const st = surfCheckState(c[0]);
        if (!st || !c[1]) addText(line); // 첫 칸이 ok·no·skip 이 아니거나 항목이 비면 예전처럼 글 한 줄
        else if (cnt.checks >= SURF_CHECKS_MAX) lost = true;
        else { cnt.checks++; extra(c, 3); group('checks', { state: st, item: fit(c[1], SURF_CHECK_ITEM_MAX), basis: fit(c[2] || '', SURF_CHECK_BASIS_MAX) }); }
      } else if (key === 'card') {
        const c = surfCells(rest);
        if (!c[0]) addText(line);
        else if (cnt.cards >= SURF_CARDS_MAX) lost = true;
        else { cnt.cards++; extra(c, 3); group('cards', { title: fit(c[0], SURF_CARD_TITLE_MAX), desc: fit(c[1] || '', SURF_CARD_DESC_MAX), tag: fit(c[2] || '', SURF_CARD_TAG_MAX) }); }
      } else if (key === 'stat') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0] || !c[1]) addText(line);
        else if (cnt.stats >= SURF_STATS_MAX) lost = true;
        else {
          cnt.stats++; const it = { label: fit(c[0], SURF_STAT_LABEL_MAX), value: fit(c[1], SURF_STAT_VALUE_MAX), note: fit(c[2] || '', SURF_STAT_NOTE_MAX) };
          const tr = surfTrend(c[3] || ''); extra(c, tr ? 4 : 3); if (tr) it.trend = tr; // 넷째 칸이 up·down·flat 일 때만. 아니면 예전 모양 그대로
          group('stats', it);
        }
      } else if (key === 'line' || key === 'bars') {
        const raws = []; while (i < lines.length && SURF_OPT_RE.test(lines[i])) raws.push(SURF_OPT_RE.exec(lines[i++])[1]);
        const c = surfCells(rest);
        if (!raws.length) addText(line); // 점 줄이 없다
        else if (cnt.graphs >= SURF_GRAPHS_MAX) lost = true;
        else {
          cnt.graphs++;
          if (raws.length > SURF_PTS_MAX) { raws.length = SURF_PTS_MAX; lost = true; }
          extra(c, 2);
          const rows = raws.map(surfCells); for (const r of rows) extra(r, 2);
          const title = fit(c[0] || '', SURF_TITLE_MAX); const unit = fit(c[1] || '', SURF_UNIT_MAX);
          const nums = rows.map((r) => (r.length >= 2 && r[0] ? surfNum(r[1]) : NaN));
          if (rows.length >= SURF_PTS_MIN && nums.every((n) => !Number.isNaN(n))) {
            const points = rows.map((r, k) => ({ name: fit(r[0], SURF_STAT_LABEL_MAX), value: nums[k], text: fit(r[1], SURF_NUMTEXT_MAX) }));
            parts.push({ t: 'chart', kind: key, title, unit, points, axis: surfAxis(nums, key === 'bars'), labels: surfLabelIdx(points.length, SURF_LABELS_MAX) });
          } else { // 숫자가 아닌 칸이 하나라도 있거나 점이 모자라면 그래프 전체를 그리지 않고 같은 데이터를 표(이름·값)로 낸다
            parts.push({ t: 'chart', kind: key, title, unit, fallback: true, rows: rows.map((r) => [fit(r[0] || '', SURF_STAT_LABEL_MAX), fit(r[1] || '', SURF_CELL_MAX)]) });
          }
        }
      } else if (key === 'range') {
        const c = surfCells(rest); const a = surfNum(c[1] || ''); const b = surfNum(c[2] || '');
        if (!c[0] || Number.isNaN(a) || Number.isNaN(b)) addText(line);
        else {
          const l = parts[parts.length - 1]; const cont = !!l && l.t === 'ranges';
          if (cont ? l.items.length >= SURF_RANGE_MAX : cnt.rangeGroups >= SURF_RANGE_GROUPS_MAX) lost = true;
          else {
            if (!cont) cnt.rangeGroups++;
            extra(c, iconSlot(c[3]) ? 4 : 3);
            const sw = a > b; const ta = fit(c[1], SURF_NUMTEXT_MAX); const tb = fit(c[2], SURF_NUMTEXT_MAX);
            group('ranges', { name: fit(c[0], SURF_STAT_LABEL_MAX), low: sw ? b : a, high: sw ? a : b, lowText: sw ? tb : ta, highText: sw ? ta : tb, icon: surfIcon(c[3] || '') });
          }
        }
      } else if (key === 'strip') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0] || !c[1]) addText(line);
        else {
          const l = parts[parts.length - 1]; const cont = !!l && l.t === 'strips';
          if (cont ? l.items.length >= SURF_STRIP_MAX : cnt.stripGroups >= SURF_STRIP_GROUPS_MAX) lost = true;
          else {
            if (!cont) cnt.stripGroups++;
            extra(c, iconSlot(c[3]) ? 4 : 3);
            group('strips', { head: fit(c[0], SURF_STAT_LABEL_MAX), value: fit(c[1], SURF_STRIP_VALUE_MAX, true), sub: fit(c[2] || '', SURF_STRIP_SUB_MAX), icon: surfIcon(c[3] || '') });
          }
        }
      } else if (key === 'bar') {
        const c = surfCells(rest); let value = NaN; let max = NaN;
        if (c.length >= 2 && c[0] && c[1]) {
          let b = SURF_FRAC_RE.exec(c[1]);
          if (b) { value = Number(b[1]); max = Number(b[2]); } else { b = SURF_PCT_RE.exec(c[1]); if (b) { value = Number(b[1]); max = 100; } }
        }
        if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) addText(line);
        else if (cnt.bars >= SURF_BARS_MAX) lost = true;
        else { cnt.bars++; extra(c, 2); group('bars', { label: fit(c[0], SURF_STAT_LABEL_MAX), value: Math.min(Math.max(value, 0), max), max, text: fit(c[1], SURF_BAR_TEXT_MAX) }); }
      } else if (key === 'kv') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0]) addText(line);
        else if (cnt.kv >= SURF_KV_MAX) lost = true;
        else { cnt.kv++; extra(c, 2); group('kv', { k: fit(c[0], SURF_KV_KEY_MAX), v: fit(c[1], SURF_KV_VALUE_MAX) }); }
      } else if (key === 'note' || key === 'warn') {
        if (!rest) addText(line);
        else if (cnt.notes >= SURF_NOTES_MAX) lost = true;
        else if (key === 'warn') {
          // 둘째 칸은 조건(언제 생기는가). 칸이 하나면 예전 모양 그대로. 첫 칸이 비고 둘째 칸만 있으면 둘째 칸이 결과
          let c = surfCells(rest);
          if (!c[0] && c.length >= 2 && c[1]) c = c.slice(1);
          // 결과 칸이 비면 칸을 자르기 전에 글로 그린다: 자른 뒤에 그리면 같은 줄이 두 번 나온다
          if (!c[0]) addText(line);
          else {
            cnt.notes++;
            const p = { t: 'note', kind: 'warn', text: fit(c[0], SURF_NOTE_TEXT_MAX) }; const cond = fit(c.slice(1).join(' | '), SURF_WARN_COND_MAX);
            if (cond) p.cond = cond;
            parts.push(p);
          }
        } else { cnt.notes++; parts.push({ t: 'note', kind: key, text: fit(rest, SURF_NOTE_TEXT_MAX) }); }
      } else if (key === 'table') {
        const rows = []; while (i < lines.length && mdIsTable(lines[i])) rows.push(lines[i++]);
        if (!rows.length || !mdTableStart(rows[0])) { addText(line); for (const r of rows) addText(r); } // 표 줄이 없다
        else if (cnt.tables >= SURF_TABLES_MAX) lost = true; // 표는 12개까지(구역마다 표를 하나씩 둘 수 있게)
        else {
          const st = { truncated: false, full: false, pieces: 0, cells: 0 };
          const b = mdTableBuild(rows, st, SURF_TABLE_COLS, SURF_TABLE_ROWS, (c) => { const v = fit(c, SURF_CELL_MAX); return v ? [{ s: 'text', v }] : []; });
          if (st.truncated) lost = true;
          // 머리줄보다 칸이 많은 줄은 넘는 칸이 표에 들어가지 않는다
          const hw = mdCells(rows[0]).length; const sep = rows.length > 1 && !!mdSepCells(rows[1]);
          if (rows.some((r, k) => k > (sep ? 1 : 0) && mdCells(r).slice(hw).some((x) => x.trim()))) lost = true;
          if (b) { cnt.tables++; const p = { t: 'table', title: fit(rest, SURF_TITLE_MAX), align: b.align, head: b.head, rows: b.rows }; if (b.cut) p.cut = true; parts.push(p); }
        }
      } else if (key === 'choice') {
        if (i + 1 < lines.length && !lines[i].trim() && SURF_OPT_RE.test(lines[i + 1])) i++; // 질문과 첫 선택지 사이의 빈 줄 하나
        const raws = []; while (i < lines.length && SURF_OPT_RE.test(lines[i])) raws.push(SURF_OPT_RE.exec(lines[i++])[1]);
        if (haveChoice) { lost = true; continue; } // 선택지 묶음은 1개. 둘째 묶음은 글로 그린다
        const cells = raws.map((o) => surfCells(o)); // 선택지 | 설명 | 출처. 단추가 채우는 글은 첫 칸뿐이다(R16)
        const noted = cells.some((c) => c.slice(1).some(Boolean));
        const cleaned = cells.map((c) => full(c[0]));
        const opts = cleaned.filter(Boolean);
        // 정리하면 비는 선택지(보낼 수 있는 길이를 넘은 글 등)가 있으면 묶음을 통째로 원문 글로 낸다: 남은 선택지만 단추로 만들지 않는다
        const bad = cleaned.some((o, k) => !o && raws[k].trim());
        const toText = () => { if (rest) addText(rest); for (const o of (bad || noted ? raws : opts)) addText(o); };
        if (bad) { toText(); continue; }
        if (opts.length < SURF_CHOICE_MIN) { toText(); continue; }
        // 단추로 만들지 못하는 묶음은 통째로 글로 낸다(일부만 단추로 만들지 않는다)
        if (opts.length > SURF_CHOICE_MAX || opts.some((o) => o.length > SURF_OPTION_MAX)) { toText(); continue; }
        if (tailCut && i >= lines.length) { toText(); continue; } // 제한이 선택지 줄 바로 뒤나 중간을 잘랐을 수 있다
        if (opts.some((o) => SURF_CMD_RE.test(o))) { toText(); continue; }
        const p = { t: 'choice', q: fit(rest, SURF_QUESTION_MAX), options: opts };
        if (noted) p.notes = cells.filter((c, k) => cleaned[k]).map((c) => { extra(c, 3); return { desc: fit(c[1] || '', SURF_OPT_DESC_MAX), src: fit(c[2] || '', SURF_OPT_SRC_MAX) }; });
        haveChoice = true; parts.push(p);
      } else if (key === 'project') {
        // project: 이름 | 전할 말 | 링크(선택). 한 블록에 하나. 만들 수 없으면(비밀값·긴 글·잘못된 링크) 단추 없이 이유만 그린다
        const c = surfCells(rest); const msg = full(c[1] || '');
        if (!c[0] || !msg) addText(line);
        else if (cnt.projects >= 1) lost = true;
        else {
          cnt.projects++; extra(c, 3);
          const r = sendProjectCmd(c[2] || '', msg);
          parts.push(r.ok ? { t: 'project', name: fit(c[0], SEND_PROJECT_NAME_MAX), msg, link: (c[2] || '').trim(), cmd: r.cmd }
            : { t: 'project', name: fit(c[0], SEND_PROJECT_NAME_MAX), msg: '', link: '', cmd: '', bad: r.reason });
        }
      } else if (key === 'place') {
        // place: 가게 이름 | 주소 | 전화 | 업종 | 링크. 링크가 비면 이름으로 지도 검색을 연다. 허용하지 않는 주소면 단추 없이 그린다(R17)
        const c = surfCells(rest);
        if (!c[0]) addText(line);
        else if (cnt.places >= PLACE_MAX) lost = true;
        else {
          cnt.places++; extra(c, 5);
          const name = fit(c[0], PLACE_NAME_MAX); const l = placeCardLink(name, c[4] || '');
          parts.push({ t: 'place', name, addr: fit(c[1] || '', PLACE_ADDR_MAX), tel: fit(c[2] || '', PLACE_TEL_MAX), cat: placeCat(c[3]), url: l ? l.url : '', kind: l ? l.kind : '' });
        }
      } else if (key === 'booked') {
        // booked: 가게 이름 | 2026-12-31 15:00 | 주소. 캘린더에 넣은 뒤에만 쓴다(R18). 날짜를 못 읽으면 글로 그린다
        const c = surfCells(rest); const w = placeWhen(c[1] || '');
        if (!c[0] || !w) addText(line);
        else if (cnt.places >= PLACE_MAX) lost = true;
        else { cnt.places++; extra(c, 3); parts.push({ t: 'booked', name: fit(c[0], PLACE_NAME_MAX), date: w.date, time: w.time, addr: fit(c[2] || '', PLACE_ADDR_MAX) }); }
      } else if (key === 'next') {
        const v = full(rest);
        if (!v) { if (rest.trim()) addText(rest); continue; }
        if (v.length > SURF_NEXT_TEXT_MAX) addText(rest); // 120자를 넘으면 단추로 만들지 않는다
        else if (SURF_CMD_RE.test(v)) addText(rest);
        else if (out.next.length >= SURF_NEXT_MAX) addText(rest); else out.next.push(v);
      }
    }
    flush(lines.length);
    for (let k = 0; k < parts.length; k++) { // closed 구역: 몸통 부품 수(len)와 항목 수(n)를 적는다. 몸통이 비면 평범한 제목
      const p = parts[k]; if (p.t !== 'section' || p.closed !== true) continue;
      const len = surfFoldLen(parts, k);
      if (len < 1) { delete p.closed; continue; }
      let n = 0; for (let j = k + 1; j <= k + len; j++) n += surfItemCount(parts[j]);
      p.len = len; p.n = n;
    }
    for (const p of parts) if (p.t === 'ranges') { p.min = Math.min(...p.items.map((x) => x.low)); p.max = Math.max(...p.items.map((x) => x.high)); } // 묶음의 공통 축
    out.ok = haveTitle || haveSub || out.next.length > 0 || parts.some((p) => p.t !== 'text');
    return out;
  } catch { return { ok: false, title: '', sub: '', parts: [], next: [], truncated: true }; }
}

// ---- 대화 기록(읽기 화면용). data/state/app/<세션 값>.talk.jsonl 의 글 -> 최근 항목 목록 ----
const TALK_MAX_DEFAULT = 80; // 돌려줄 항목 수 기본값(최근 것부터)
const TALK_USER_MAX = 200000; // 질문 글 길이 상한(UTF-16 단위, 넘으면 자르고 cut). 기록 훅의 글 상한(talk-log.sh MAXTEXT)과 같다: 기록한 글을 화면에서 다시 자르지 않는다
const TALK_BLOCKS_MAX = 3000; // 결과 전체의 블록 수 상한(질문 하나는 블록 1개로 센다)
const TALK_FILE_MAX = 16 * 1024 * 1024; // 이보다 큰 기록 파일은 읽지 않는다(훅이 8MB 근처에서 줄인다)
const TALK_USER_TOTAL_MAX = 800000; // 결과 전체의 질문 글 길이 합계 상한(UTF-16 단위). 넘으면 오래된 항목부터 버린다
// 읽기 결과의 key: <세션 값>:<mtimeMs>-<size>. 세션 값이 다르면 파일 시각·크기가 같아도 key 가 다르다
function talkKey(sid, mtimeMs, size) { return String(sid) + ':' + mtimeMs + '-' + size; }
// 호출자가 가진 key 가 지금 key 와 같은가(빈 key 는 같지 않다). 호출자마다 자기 key 로 판정한다
function talkSame(callerKey, key) { return typeof callerKey === 'string' && callerKey !== '' && callerKey === key; }
// 질문 글 정리: mdParse 와 같은 규칙(탭·\n 만 남기고 BAD_CHARS 를 지운다, \r\n·U+2028·U+2029 는 줄바꿈으로). 마크다운은 해석하지 않는다
function talkCleanText(s) {
  return s.replace(/\r\n/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === ' ' || c === ' ' ? '\n' : ''));
}
// 하위 세션 질문(child-sessions R21): 보고 파일에 따로 담긴 마지막 maru-surface 블록에서 선택지 묶음을 뽑는다(순수). 보고는 미검증 데이터라
// 단추로 쓸 수 없는 선택지(비밀값 가림 표시, 명령처럼 보이는 글, 정리하면 바뀌는 글, 120자 초과)가 하나라도 있으면 묶음을 통째로 버린다 -> { q, opts, notes?(설명·출처, 보이기만) } | null
const KID_ASK_REDACT_RE = /\[(?:비밀값 가림|secret redacted)\]/;
// @MX:ANCHOR [child-ask-of] 하위 세션 보고의 화면 블록에서 답할 수 있는 질문을 뽑는다
// @MX:SPEC docs/specs/child-sessions.md
function kidAskOf(surf) {
  if (typeof surf !== 'string' || !surf.trim() || surf.length > 2500) return null;
  const s = surfaceParse(surf); if (!s.ok || s.truncated) return null;
  const c = s.parts.find((p) => p && p.t === 'choice'); if (!c || !Array.isArray(c.options)) return null;
  const ok = (o) => { const r = readCleanSend(o); return typeof o === 'string' && r.ok && r.text === o && o.length <= SURF_OPTION_MAX && !SURF_CMD_RE.test(o) && !KID_ASK_REDACT_RE.test(o); };
  if (c.options.length < SURF_CHOICE_MIN || !c.options.every(ok)) return null;
  const out = { q: KID_ASK_REDACT_RE.test(c.q) ? '' : String(c.q || ''), opts: c.options.slice() };
  if (Array.isArray(c.notes)) out.notes = c.notes.slice();
  return out;
}
// 하위 세션 질문이 대화의 어느 자리에 놓이는가(child R21, 순수): 물은 시각(ms)을 대화 항목의 시각(초)으로. 시각을 모르면 맨 끝
function kidAskAt(ms) { return Number.isFinite(ms) && ms > 0 ? ms / 1000 : Infinity; }
// 하위 세션 보고 창(child-sessions R24): 보고 글 속 maru-surface 블록 원문을 사람이 읽을 줄로 바꾼다(순수). 화면 블록을 그리지 않는 곳이라
// 「키: 칸 | 칸」 원문 대신 제목·수치·확인·위험·선택지를 평문 줄로 보인다. 모르는 키는 키를 떼고 칸을 「 · 」로 잇는다. 닫히지 않은 블록도 같은 규칙으로 바꾼다. 다른 코드 블록 안의 예시는 그대로 둔다
const REPORT_CHECK_MARK = { ok: '✓', no: '✗', skip: '–' };
// @MX:ANCHOR [report-plain] 하위 세션 보고의 화면 블록 원문을 평문 줄로 바꾼다
// @MX:SPEC docs/specs/child-sessions.md
function reportPlainText(text) {
  if (typeof text !== 'string' || !text.includes('maru-surface')) return typeof text === 'string' ? text : '';
  const cells = (v) => v.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
  const line = (raw) => {
    const t = raw.trim(); if (!t) return null;
    if (/^- /.test(t)) return '· ' + cells(t.slice(2)).filter(Boolean).join(' · ');
    if (/^\|/.test(t)) return /^\|[\s:|-]+\|?$/.test(t) ? null : cells(t.replace(/^\||\|$/g, '')).filter(Boolean).join(' · ');
    const m = /^([a-z]+):\s*(.*)$/.exec(t); if (!m) return t;
    const k = m[1]; const c = cells(m[2]);
    if (k === 'title' || k === 'sub' || k === 'note' || k === 'next' || k === 'choice') return c.join(' ');
    if (k === 'stat') return c[0] + ': ' + (c[1] || '') + (c[2] ? ' (' + c[2] + ')' : '');
    if (k === 'kv' || k === 'bar') return c[0] + ': ' + (c[1] || '');
    if (k === 'check') return (REPORT_CHECK_MARK[c[0]] || '·') + ' ' + (c[1] || '') + (c[2] ? ' (' + c[2] + ')' : '');
    if (k === 'warn') return '⚠ ' + c[0] + (c[1] ? ' (' + c[1] + ')' : '');
    if (k === 'section') return '[' + c[0] + ']';
    return c.filter((x) => x && x !== 'closed').join(' · ');
  };
  // 줄 단위로 본다: 다른 코드 블록(``` 셋 이상) 안은 그대로 두고, 그 밖에서 정확히 ```maru-surface 로 연 블록만 바꾼다(맨 바깥 블록만, child.py 와 같은 규칙)
  const out = []; let fence = ''; let surf = false;
  for (const raw of text.split('\n')) {
    const t = raw.trim();
    if (surf) { if (t === '```') surf = false; else { const v = line(raw); if (v !== null) out.push(v); } continue; }
    if (fence) { out.push(raw); if (t.startsWith(fence) && !t.slice(fence.length).replace(/`/g, '').trim()) fence = ''; continue; }
    if (t === '```maru-surface') { surf = true; continue; }
    const f = /^(`{3,})/.exec(t); if (f) fence = f[1];
    out.push(raw);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
// 답변 블록 중 언어 이름이 정확히 maru-surface 인 코드 블록의 마지막 하나를 화면 블록으로 바꾼다(제자리). 잘린 코드 블록이거나 부품이 없으면 그대로 둔다
// 닫는 펜스가 없는 블록(open)은 화면으로 바꾸지 않는다. 답변의 mdParse 결과가 잘렸으면(mdTruncated) 어떤 블록도 바꾸지 않는다(뒤가 잘려 선택지가 반쪽일 수 있다)
// @MX:ANCHOR [surf-talk-surface] 답변의 마지막 블록을 화면 블록으로 바꾼다
// @MX:SPEC docs/specs/surface-block.md
// @MX:WARN 잘린 답변이나 닫히지 않은 블록의 처리를 바꾸지 않는다
// @MX:REASON 바꾸면 반쪽 선택지가 단추가 된다
function talkSurface(blocks, mdTruncated) {
  if (mdTruncated) return;
  let at = -1;
  for (let i = blocks.length - 1; i >= 0; i--) { if (blocks[i].t === 'code' && blocks[i].lang === 'maru-surface') { at = i; break; } }
  if (at < 0 || blocks[at].cut || blocks[at].open) return;
  const s = surfaceParse(blocks[at].text);
  if (s.ok && !s.truncated) blocks[at] = { t: 'surface', title: s.title, sub: s.sub, parts: s.parts, next: s.next, truncated: false }; // 뒤를 읽지 못한 블록은 바꾸지 않는다: 코드 블록이 원문을 다 보인다
}
const TALK_ASK_QA_MAX = 4; const TALK_ASK_Q_MAX = 300; const TALK_ASK_A_MAX = 500; // 답한 질문 표지(kind ask)의 상한
const TALK_RELAY_MAX = 8; const TALK_RELAY_T_MAX = 120; const TALK_RELAY_KINDS = ['decision', 'memory', 'journal', 'candidate', 'search']; // 전달 표지(kind relay)의 상한
const TALK_MARKS_MAX = 50; // 돌려줄 구분 표지 수(최근 것)
// 기록 파일에서 role 이 mark 인 줄 -> [{ at, kind:'compact', trigger:'manual'|'auto' }] (오래된 것부터, 최대 50개). 모르는 kind·at 이 수가 아닌 줄은 버린다
// 기록 글에서 압축 표시 줄(role mark)을 뺀다(순수). 마지막 줄 판정(talkLastTwo)에 넘기기 전에 쓴다: 표시 줄은 대화 줄이 아니므로 "마지막 사용자 글"·"마지막 줄의 역할"을 바꾸면 안 된다
function talkDropMarks(text) {
  if (typeof text !== 'string' || !text.includes('"mark"')) return typeof text === 'string' ? text : '';
  return text.split('\n').filter((l) => {
    if (!l.includes('"mark"')) return true;
    try { const o = JSON.parse(l); return !(o && typeof o === 'object' && o.role === 'mark'); } catch { return true; }
  }).join('\n');
}
// ---- 작업 공간 목록 줄: 마지막 말 미리 보기 ----
const TALK_PREVIEW_MAX = 80; // 미리 보기 글자 수 상한(코드 포인트)
// 한 줄을 미리 보기 글로 정리한다: 줄 앞 마크다운 표지와 강조 표지를 벗기고(answer 일 때만), 제어·양방향 문자를 지우고, 공백을 하나로 합친다
function talkPreviewClean(s) {
  return s.replace(/[\t\r\n]/g, ' ').replace(BAD_CHARS_G, '').replace(/\s+/g, ' ').trim(); /* U+2028·U+2029 와 양방향 문자는 BAD_CHARS_G 가 지운다   */
}
function talkPreviewMd(line) {
  let s = line.trim(); let prev;
  do { prev = s; s = s.replace(/^(?:#{1,6}\s+|>+\s*|[-*+]\s+|\d+[.)]\s+)/, '').trim(); } while (s !== prev);
  return s.replace(/\*\*/g, '').replace(/`/g, '');
}
// 답변 글에서 말로 읽히는 줄만(코드 울타리 블록·표·가로줄은 뺀다) 앞에서 max 개까지
function talkSayLines(text, max) {
  const out = []; let fence = '';
  for (const raw of readReactOf(text).text.split('\n')) {
    const t = raw.trim().replace(/^(?:>\s*)+/, '');
    const fm = /^(`{3,}|~{3,})/.exec(t);
    if (fm) { if (!fence) fence = fm[1]; else if (fm[1][0] === fence[0] && fm[1].length >= fence.length) fence = ''; continue; }
    if (fence || !t || t.startsWith('|') || /^[-*_=]{3,}$/.test(t)) continue;
    const one = talkPreviewClean(talkPreviewMd(raw)).replace(/^(?:나|me|you|user)\s*[:：]\s*/i, '');
    if (one) { out.push(one); if (out.length >= max) break; }
  }
  return out;
}
// 대화 기록 파일의 끝부분 글(JSONL) -> { role, at(기록의 초 단위 값), text } | null. 마지막 줄만 본다(표지 줄은 뺀다).
// 답변은 코드 울타리 블록과 표 줄을 건너뛰고 첫 의미 있는 줄을, 사용자 글은 첫 비어 있지 않은 줄을 쓴다. 비밀처럼 보이면 null. 예외를 던지지 않는다
function talkPreview(text) {
  try {
    if (typeof text !== 'string') return null;
    const lines = talkDropMarks(text).split('\n');
    let i = lines.length - 1;
    while (i >= 0 && !lines[i].trim()) i--;
    if (i < 0) return null;
    const c = talkLine(lines[i]);
    if (!c || c.lost || !c.text) return null;
    if (c.role === 'user' && talkUserSys(c.text)) return null; // 사용자가 쓰지 않은 알림은 목록 줄에 「나」의 글로 보이지 않게 한다
    let pick = '';
    if (c.role === 'assistant') pick = talkSayLines(c.text, 1)[0] || '';
    else {
      for (const raw of c.text.split('\n')) { const one = talkPreviewClean(raw); if (one) { pick = one; break; } }
    }
    if (!pick || looksSecret(pick)) return null;
    const cps = Array.from(pick);
    return { role: c.role, at: c.at, text: cps.length > TALK_PREVIEW_MAX ? cps.slice(0, TALK_PREVIEW_MAX).join('') : pick };
  } catch { return null; }
}
// 목록 줄의 시각 표지(순수). atSec = 기록의 초 단위 시각, nowMs = 지금(밀리초). 오늘이면 HH:MM, 어제면 yesterday(문구는 i18n 'ws.yesterday'), 그 전이면 M/D. 값이 틀리면 null
function wsTimeLabel(atSec, nowMs) {
  if (typeof atSec !== 'number' || !Number.isFinite(atSec) || atSec <= 0 || typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return null;
  const d = new Date(atSec * 1000); const n = new Date(nowMs);
  if (Number.isNaN(d.getTime()) || Number.isNaN(n.getTime())) return null;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  const p2 = (v) => String(v).padStart(2, '0');
  if (diff <= 0) return { kind: 'time', text: p2(d.getHours()) + ':' + p2(d.getMinutes()) };
  if (diff === 1) return { kind: 'yesterday', text: '' };
  return { kind: 'date', text: (d.getMonth() + 1) + '/' + d.getDate() };
}
function talkMarks(lines) {
  const out = []; const hands = [];
  for (const ln of lines) {
    if (ln.indexOf('"mark"') < 0) continue;
    let o; try { o = JSON.parse(ln); } catch { continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const has = (k) => Object.prototype.hasOwnProperty.call(o, k);
    if (!has('role') || o.role !== 'mark' || !has('kind') || (o.kind !== 'compact' && o.kind !== 'ask' && o.kind !== 'relay' && o.kind !== 'relay-hand')) continue;
    if (!has('at') || typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at <= 0) continue;
    if (o.kind === 'relay-hand') { // 하위 세션에 넘긴 전달(R48): 표지는 따로 그리지 않고 아래에서 그 전달 표지(ref)에 붙인다
      if (Number.isInteger(o.ref) && o.ref > 0) hands.push({ ref: o.ref, st: o.st === 'judged' && Array.isArray(o.used) ? 'judged' : 'sent', used: Array.isArray(o.used) ? o.used.filter((u) => typeof u === 'string' && /^r\d{1,2}$/.test(u)).slice(0, 8) : [] });
      continue;
    }
    if (o.kind === 'relay') { // 마루가 세션에 넣은 결정·기억 바뀜(R48): 종류가 넷 밖이거나 글이 없는 항목은 버리고, 남는 것이 없으면 표지를 버린다
      const items = [];
      for (const x of has('items') && Array.isArray(o.items) ? o.items.slice(0, TALK_RELAY_MAX) : []) {
        if (!x || typeof x !== 'object' || typeof x.k !== 'string' || !TALK_RELAY_KINDS.includes(x.k) || typeof x.t !== 'string') continue;
        const cps = [...cleanQuestText(x.t.slice(0, 4000).replace(/\s+/g, ' ')).trim()];
        const s = (cps.length > TALK_RELAY_T_MAX ? cps.slice(0, TALK_RELAY_T_MAX - 1).join('') + '…' : cps.join('')).trim();
        if (!s) continue;
        const it = { k: x.k, t: s };
        if (typeof x.r === 'string' && /^r\d{1,2}$/.test(x.r)) it.r = x.r; // 세션에 넣을 때 붙인 번호(R42): 답의 쓰임 표시와 맞춘다
        if (x.k === 'search') { // 검색 항목: 겹친 낱말(3개, 20자)·범위(40자)·내용 열쇠(12자, 「도움 안 됨」 표시용)
          it.w = Array.isArray(x.w) ? x.w.filter((w) => typeof w === 'string').slice(0, 3).map((w) => cleanQuestText(w.replace(/\s+/g, ' ')).trim().slice(0, 20)).filter(Boolean) : [];
          it.s = typeof x.s === 'string' ? cleanQuestText(x.s).trim().slice(0, 40) : '';
          it.id = typeof x.id === 'string' && /^[0-9a-f]{12}$/.test(x.id) ? x.id : '';
          const co = typeof x.c === 'string' ? cleanQuestText(x.c).replace(/\s+/g, ' ').trim().slice(0, 40) : ''; // 개인 칸에서 뽑힌 회사 기억의 회사 이름(꼬리표)
          if (co) it.c = co;
        }
        items.push(it);
      }
      const more = has('more') && Number.isInteger(o.more) && o.more > 0 && o.more < 100000 ? o.more : 0;
      if (items.length) out.push({ at: o.at, kind: 'relay', items, more });
      continue;
    }
    if (o.kind === 'ask') { // 답한 질문: 질문과 고른 답만 담는다(4개까지). 꼴이 틀린 항목은 버리고, 남는 것이 없으면 표지를 버린다
      const qa = [];
      for (const x of has('qa') && Array.isArray(o.qa) ? o.qa.slice(0, TALK_ASK_QA_MAX) : []) {
        if (!x || typeof x !== 'object' || typeof x.q !== 'string' || typeof x.a !== 'string') continue;
        const q = [...cleanQuestText(x.q.slice(0, 4000).replace(/\s+/g, ' '))].slice(0, TALK_ASK_Q_MAX).join('').trim();
        const a = [...cleanQuestText(x.a.slice(0, 4000).replace(/\s+/g, ' '))].slice(0, TALK_ASK_A_MAX).join('').trim();
        if (q && a) qa.push({ q, a });
      }
      if (qa.length) out.push({ at: o.at, kind: 'ask', qa });
      continue;
    }
    out.push({ at: o.at, kind: 'compact', trigger: has('trigger') && o.trigger === 'manual' ? 'manual' : 'auto' });
  }
  for (const h of hands) { // 넘김 → 하위 세션 판정 순으로 덮는다(판정이 있으면 판정)
    const m = out.find((x) => x.kind === 'relay' && x.at === h.ref);
    if (m && (m.hand !== 'judged' || h.st === 'judged')) { m.hand = h.st; m.handUsed = h.used; }
  }
  return out.length > TALK_MARKS_MAX ? out.slice(out.length - TALK_MARKS_MAX) : out;
}
// @MX:ANCHOR [read-react] 답변의 반응 표지 줄 해석
// @MX:SPEC docs/specs/reading-view.md
// 마루의 이모지 반응(R42): 답변 글의 첫 줄이나 마지막 줄이 `<!-- maru-react: 👍 -->` 하나뿐이면 그 줄을 떼고 이모지를 돌려준다.
// 이모지 글자(그림 문자·피부색·ZWJ·변형 선택자·국기 글자)만 받는다. 아니면 react 는 ''. 다른 자리의 표지도 mdDropMarks 로 그리지 않는다. 코드 블록 안의 줄은 첫·끝 줄이 될 수 없어(펜스가 감싼다) 따로 보지 않는다
const READ_REACT_MAX = 32;
const READ_REACT_LINE = /^<!--\s*maru-react:\s*(\S+)\s*-->$/;
function readReactValid(e) {
  if (typeof e !== 'string' || !e || e.length > READ_REACT_MAX) return false;
  if (!/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}]|\u200d|\ufe0f|\u20e3)+$/u.test(e)) return false;
  return /[\u{1F000}-\u{1FAFF}]|\ufe0f|\p{Emoji_Presentation}/u.test(e); // ✋·✅·⚡ 처럼 기본이 그림 문자인 글자도 받는다. ©·®·™·‼ 같은 글 기호(그림 문자 속성이 있어도)는 받지 않는다: 그림 문자 영역이거나 이모지 변형 선택자가 붙어야 한다
}
// 하위 세션의 일 목록 표지 줄(child R30, `<!-- maru-tasks: [...] -->`)은 앱이 보고에서만 읽는다. 읽기 화면에는 그리지 않는다
const READ_TASKS_LINE = /^[ \t]*<!--[ \t]*maru-tasks:.*-->[ \t]*$/;
function readDropTasks(text) { // 마지막 비지 않은 줄이 표지일 때 그 줄만 뗀다(코드 블록 속 예시·인용은 그대로)
  if (!text.includes('maru-tasks')) return text;
  const lines = text.replace(/\s+$/, '').split('\n');
  return READ_TASKS_LINE.test(lines[lines.length - 1]) ? lines.slice(0, -1).join('\n').replace(/\s+$/, '') : text;
}
// 전달 항목의 쓰임 표시 줄(memory-loop R42, `<!-- maru-used: r1,r3 -->`)은 그리지 않는다. 마지막 비지 않은 줄일 때만 떼고 번호 목록을 돌려준다(없으면 null).
// 하위 세션은 답 끝에 일 목록 표지(maru-tasks)도 달므로 두 표지의 순서는 어느 쪽이든 된다: 마지막 줄이 일 목록 표지면 그 바로 앞 줄을 본다(일 목록 줄은 readDropTasks 가 뗀다)
const READ_USED_LINE = /^<!--\s*maru-used:([rh0-9,\s]{0,80})-->$/; // 겹치는 반복 없이(역추적이 선형). h 번호는 총괄이 넘긴 항목(하위 세션의 답)
function readDropUsed(text) {
  if (!text.includes('maru-used')) return { text, used: null };
  const lines = text.replace(/\s+$/, '').split('\n');
  let k = lines.length - 1;
  if (k > 0 && READ_TASKS_LINE.test(lines[k])) { k--; while (k > 0 && !lines[k].trim()) k--; }
  const m = READ_USED_LINE.exec(lines[k].trim());
  if (!m) return { text, used: null };
  const head = lines.slice(0, k).join('\n').replace(/\s+$/, '');
  const tail = lines.slice(k + 1).join('\n').replace(/^\s+/, '');
  return { text: tail ? head + '\n' + tail : head, used: Array.from(new Set(m[1].match(/r\d{1,2}/g) || [])).slice(0, 8) };
}
const READ_TYPE_LABEL = /^\s*(?:\*\*|`)?\[유형[^\]\n]{0,60}(?:→|->)[^\]\n]{0,60}\](?:\*\*|`)?[ \t]*\n*(?=[\s\S]*\S)/; // 답 맨 앞의 분류 표지(「[유형 1 → 양식 없음]」)는 답 양식을 고르는 속 표시라 그리지 않는다(R42). 그 줄뿐인 답은 그대로 둔다
function readReactOf(text) {
  if (typeof text !== 'string' || !text) return { text: typeof text === 'string' ? text : '', react: '' };
  const du = readDropUsed(text);
  const res = readReactOf1(du.text);
  const dm = mdDropMarks(res.text); // 정해진 자리(첫 줄·끝 줄)를 벗어난 표지도 그리지 않는다. 반응이 아직 없으면 그 안의 첫 반응 표지를 쓴다
  if (dm.marks.length) {
    res.text = dm.text.replace(/^\s*\n/, '').replace(/\s+$/, '');
    if (!res.react) for (const m of dm.marks) if (m.name === 'react' && readReactValid(m.val)) { res.react = m.val; break; }
  }
  const km = dm.marks.filter((m) => m.name === 'kid'); if (km.length) res.kid = km.flatMap((m) => String(m.val).split(/[\s,]+/)).filter((x) => /^[A-Za-z0-9_-]{4,64}$/.test(x)).slice(0, 5); // 이 답이 다루는 하위 세션(child R41). 빈 목록은 「라벨 없음」
  res.text = res.text.replace(READ_TYPE_LABEL, ''); if (du.used) res.used = du.used;
  return res;
}
function readReactOf1(text) {
  text = readDropTasks(text);
  const lines = text.split('\n');
  let i = 0; while (i < lines.length && !lines[i].trim()) i++;
  let j = lines.length - 1; while (j > i && !lines[j].trim()) j--;
  for (const k of i === j ? [i] : [i, j]) {
    if (k >= lines.length) break;
    const m = READ_REACT_LINE.exec(lines[k].trim());
    if (!m || !readReactValid(m[1])) continue;
    lines.splice(k, 1);
    return { text: lines.join('\n').trim(), react: m[1] };
  }
  return { text, react: '' };
}
// 답이 끝나기 전의 마루 반응(R42): Claude 대화 기록(transcript) 꼬리에서 마지막 사용자 질문 뒤에 나온 답변 글 조각 중 첫 반응 표지를 찾는다.
// 도구 결과(tool_result)만 든 user 줄과 isMeta 줄은 질문이 아니다. 질문 줄을 만나면 멈춘다. sinceMs 보다 2초 넘게 앞선 줄의 표지는 쓰지 않는다(지난 턴 것).
// 반환: 이모지 또는 ''
function transcriptLiveReact(text, truncated = false, sinceMs = 0) {
  if (typeof text !== 'string' || !text) return '';
  const rows = text.split(/\r?\n/);
  if (truncated) rows.shift(); // 잘린 첫 줄 버림
  let found = '';
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!r || r.length > 1 << 20) continue;
    let o; try { o = JSON.parse(r); } catch { continue; }
    const m = o && typeof o === 'object' && o.message && typeof o.message === 'object' ? o.message : null;
    if (!m || o.isSidechain === true) continue;
    const c = m.content;
    if (o.type === 'user') {
      if (o.isMeta === true) continue;
      if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) continue;
      break; // 사용자 질문: 여기서 멈춘다
    }
    if (o.type !== 'assistant' || !Array.isArray(c)) continue;
    const at = Date.parse(o.timestamp);
    if (sinceMs > 0 && Number.isFinite(at) && at < sinceMs - 2000) break;
    for (const b of c) {
      if (!b || b.type !== 'text' || typeof b.text !== 'string') continue;
      const rx = readReactOf(b.text).react;
      if (rx) { found = rx; break; }
    }
  }
  return found;
}
// 사용자가 말풍선에 다는 반응: 고를 수 있는 이모지와 저장 모양. 저장은 { 키: 이모지 } 하나이며 키는 작업 공간 id·항목 시각·글 해시로 만든다(렌더러)
const READ_REACT_PICKS = ['👍', '❤️', '😂', '🎉', '🙏', '👀'];
const READ_REACT_KEY = 'maru.read.react';
const READ_REACT_STORE_MAX = 500;
function readReactLoad(raw) {
  let o; try { o = JSON.parse(typeof raw === 'string' ? raw : ''); } catch (x) { o = null; }
  const out = {}; if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(o)) {
    if (n >= READ_REACT_STORE_MAX) break;
    if (typeof k !== 'string' || !k || k.length > 200 || !READ_REACT_PICKS.includes(v)) continue;
    out[k] = v; n++;
  }
  return out;
}
// @MX:ANCHOR [read-react-log] 사용자가 답변에 단 반응 한 줄(reading-view R47). 앱 본체만 data/state/feedback.jsonl 에 덧붙이고, 회고가 대화 기록의 같은 시각 답과 맞춘다.
// @MX:SPEC docs/specs/reading-view.md
// 앱만 이 파일을 쓰게 되어 있다(같은 사용자 권한의 세션도 쓸 수는 있으므로 강한 증명은 아니다). 글 내용은 적지 않는다(세션 id·답의 시각(epoch 초)·이모지·켬/끔·적은 시각만)
const FEEDBACK_FILE_MAX = 512 * 1024;
function feedbackLine(sid, at, emoji, nowMs) {
  if (typeof sid !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(sid)) return null;
  if (!Number.isSafeInteger(at) || at <= 0 || !Number.isFinite(nowMs)) return null;
  if (emoji !== '' && !READ_REACT_PICKS.includes(emoji)) return null;
  const o = { t: new Date(nowMs).toISOString(), sid, at, on: emoji !== '' };
  if (emoji !== '') o.e = emoji;
  return JSON.stringify(o) + '\n';
}
// 같은 이모지를 다시 고르면 뗀다. 한 항목에 하나만 단다. 넘치면 오래 넣은 것부터 버린다
function readReactToggle(store, key, emoji) {
  const out = Object.assign({}, store && typeof store === 'object' ? store : {});
  if (typeof key !== 'string' || !key || key.length > 200) return out;
  const had = out[key]; delete out[key];
  if (READ_REACT_PICKS.includes(emoji) && had !== emoji) out[key] = emoji;
  const ks = Object.keys(out);
  for (let i = 0; i < ks.length - READ_REACT_STORE_MAX; i++) delete out[ks[i]];
  return out;
}
// 기록 파일의 글 -> { items, more, marks }. 끝에서부터 훑어 max 개만 해석한다(옛 줄은 해석하지 않는다). 예외를 던지지 않는다
function talkParse(text, opts) {
  try {
    if (typeof text !== 'string') return { items: [], more: false, marks: [] };
    const o = opts && typeof opts === 'object' ? opts : {};
    const max = Number.isInteger(o.max) && o.max >= 1 ? Math.min(o.max, 1000) : TALK_MAX_DEFAULT;
    const lines = text.split('\n'); const got = []; let more = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const ln = lines[i]; if (!ln.trim()) continue;
      const c = talkLine(ln); if (!c) continue;
      if (got.length >= max) { more = true; break; }
      got.push(c);
    }
    // got 는 최근 것부터. 끝에서부터 항목을 만들다가 블록 수·질문 글자 수 상한에 닿으면 더 오래된 것은 해석하지 않고 멈춘다(가장 최근 하나는 남긴다)
    const blocksMax = Number.isInteger(o.blocksMax) && o.blocksMax >= 1 ? o.blocksMax : TALK_BLOCKS_MAX;
    const userTotalMax = Number.isInteger(o.userTotalMax) && o.userTotalMax >= 1 ? o.userTotalMax : TALK_USER_TOTAL_MAX;
    const items = []; let blocks = 0; let userChars = 0;
    for (const c of got) {
      let it; let nb = 0; let nc = 0;
      if (c.role === 'user') {
        let t = c.text; let cut = c.cut;
        if (t.length > TALK_USER_MAX) { t = mdCut(t, TALK_USER_MAX); cut = true; }
        if (cut) t = readPasteCloseCut(t); // 잘린 글: 닫는 줄을 잃은 붙여넣은 글 표지를 닫아 카드 모양을 지킨다
        it = { role: 'user', at: c.at, text: talkCleanText(t) };
        const sys = talkUserSys(c.text);
        if (sys) it.sys = sys;
        if (cut) it.cut = true;
        if (c.lost) it.lost = true;
        nb = 1; nc = it.text.length;
        if (items.length && userChars + nc > userTotalMax) { more = true; break; }
      } else {
        if (items.length && blocks >= blocksMax) { more = true; break; } // 이미 상한: 답변을 해석하지 않고 멈춘다
        const rx = c.lost ? { text: '', react: '' } : readReactOf(c.text); // 마루의 반응 표지 줄은 그리지 않고 react 로 넘긴다(R42)
        const m = c.lost ? { blocks: [], truncated: false } : mdParse(rx.text);
        it = { role: 'assistant', at: c.at, blocks: m.blocks, truncated: m.truncated };
        if (rx.react) it.react = rx.react;
        if (rx.kid) it.kid = rx.kid; // 답이 스스로 밝힌 하위 세션 id 들(child R41)
        if (rx.used) it.used = rx.used; // 전달 항목 중 이 답이 쓴 번호(R42). 표시가 없으면 칸도 없다
        if (!c.lost && rx.text && rx.text.length <= 200000) it.copy = rx.text; // 말풍선의 복사 단추가 쓰는 원래 글(마크다운)
        if (c.cut) it.cut = true;
        if (c.lost) it.lost = true;
        nb = m.blocks.length || 1;
        if (!c.lost && !c.cut) talkSurface(m.blocks, m.truncated); // surface 는 코드 블록 자리에 들어가므로 블록 수는 그대로 1개
      }
      if (items.length && blocks + nb > blocksMax) { more = true; break; }
      items.push(it); blocks += nb; userChars += nc;
    }
    items.reverse(); // 오래된 것 -> 최근 것
    let marks = talkMarks(lines);
    if (more && items.length) marks = marks.filter((m) => m.at >= items[0].at); // 해석하지 않은 옛 항목의 표지는 맨 위에 매달리지 않게 버린다
    return { items, more, marks };
  } catch { return { items: [], more: false, marks: [] }; }
}

// ---- 활동 기록(읽기 화면 3부). data/state/app/<세션 값>.act.jsonl 의 글 -> 항목 목록. 한 턴의 도구 호출만 담는다. 내용은 신뢰하지 않는다 ----
const ACT_TEXT_MAX = 512 * 1024; // 읽는 글 상한(UTF-16 단위). 넘으면 뒤쪽만 읽고 첫 줄은 버린다
const ACT_FILE_MAX = 4 * 1024 * 1024; // 이보다 큰 활동 파일은 읽지 않는다(훅은 256KB 근처에서 줄인다)
const ACT_PAST_FILE_MAX = 1024 * 1024; // 지난 턴 활동 파일(<세션>.act-past.jsonl) 상한. 훅은 512KB 를 넘으면 앞에서부터 버려 384KB 이하로 줄인다
const ACT_ITEMS_MAX = 200; // 돌려줄 항목 수(최근 것)
const ACT_PAST_ITEMS_MAX = 2000; // 지난 턴 활동에서 돌려줄 항목 수 상한(최근 것)
const ACT_SUM_MAX = 160; // 요약 글자 수 상한(코드 포인트)
const ACT_MS_MAX = 86400000; // 걸린 시간 상한(하루)
const ACT_AT_MAX = 1e11; // 시각(초 단위) 상한: 약 5138년. 밀리초 값이 잘못 들어온 줄을 버린다
const ACT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ACT_TOOL_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const ACT_KINDS = { Bash: 'cmd', Read: 'read', NotebookRead: 'read', Edit: 'edit', Write: 'edit', NotebookEdit: 'edit', MultiEdit: 'edit', Grep: 'find', Glob: 'find', WebFetch: 'web', WebSearch: 'web', Agent: 'agent', Task: 'agent' };
// MCP 도구 이름(mcp__<서버>__<도구>)을 사람이 읽는 말로(R44): { server, action } | null. 서버의 claude_ai_ 접두사를 떼고 _ - 는 공백, 도구의 - _ 는 공백, 서버 이름과 겹치는 앞 낱말은 뗀다
// 예: mcp__claude_ai_Notion__notion-update-page -> { server: 'Notion', action: 'update page' }
function actMcpName(tool) {
  const m = typeof tool === 'string' ? /^mcp__([A-Za-z0-9_.:-]{1,80}?)__([A-Za-z0-9_.:-]{1,80})$/.exec(tool) : null;
  if (!m) return null;
  const server = m[1].replace(/^claude_ai_/i, '').replace(/[_-]+/g, ' ').trim() || m[1];
  let words = m[2].split(/[-_]+/).filter(Boolean);
  const sw = server.toLowerCase().split(/\s+/);
  if (words.length > 1 && sw.includes(words[0].toLowerCase())) words = words.slice(1);
  return { server: [...server].slice(0, 24).join(''), action: words.join(' ').slice(0, 60) };
}
function actKind(tool) { return Object.prototype.hasOwnProperty.call(ACT_KINDS, tool) ? ACT_KINDS[tool] : 'other'; }
function actSum(s) {
  if (typeof s !== 'string') return '';
  const t = s.replace(/[\r\n\t]+/g, ' ').replace(new RegExp('[\\u2028\\u2029]+', 'g'), ' ').replace(BAD_CHARS_G, '').replace(/ {2,}/g, ' ').trim();
  return [...t].slice(0, ACT_SUM_MAX).join('').trim();
}
// 활동 기록 글 -> { items:[{id,tool,kind,sum,at(밀리초),done,ms,err}], more(버린 항목 수) }. 예외를 던지지 않는다
function actParse(text, opts) { // opts.main: 서브에이전트 안의 호출(ag)은 자르기 전에 뺀다(메인 세션의 작업 중 목록·턴 요약용, R44)
  try {
    if (typeof text !== 'string') return { items: [], more: 0 };
    let t = text;
    if (t.length > ACT_TEXT_MAX) { t = t.slice(t.length - ACT_TEXT_MAX); const nl = t.indexOf('\n'); t = nl < 0 ? '' : t.slice(nl + 1); }
    const pres = new Map(); const posts = new Map();
    for (const ln of t.split('\n')) {
      if (!ln.trim()) continue;
      let o; try { o = JSON.parse(ln); } catch { continue; }
      if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
      const has = (k) => Object.prototype.hasOwnProperty.call(o, k);
      if (!has('v') || o.v !== 1 || !has('k') || !has('id') || !has('tool') || !has('at')) continue;
      const { k, id, tool, at } = o;
      if (k !== 'pre' && k !== 'post') continue;
      if (typeof id !== 'string' || !ACT_ID_RE.test(id) || typeof tool !== 'string' || !ACT_TOOL_RE.test(tool)) continue;
      if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || at > ACT_AT_MAX) continue;
      if (k === 'pre') {
        if (pres.has(id)) continue; // 같은 id 의 pre 가 둘이면 첫 것만
        const it = { id, tool, kind: actKind(tool), sum: has('sum') ? actSum(o.sum) : '', at: Math.round(at * 1000), done: false, ms: null, err: false };
        if (has('ag') && typeof o.ag === 'string' && ACT_ID_RE.test(o.ag)) it.ag = o.ag; // 서브에이전트 안의 호출(R44)
        if (has('st') && typeof o.st === 'string' && ACT_TOOL_RE.test(o.st)) it.st = o.st; // Agent·Task 가 띄운 에이전트 종류
        if (has('bg') && o.bg === true) it.bg = true; // 백그라운드로 띄운 셸·에이전트(live-surface.md R27)
        pres.set(id, it);
      } else if (!posts.has(id)) {
        const ms = has('ms') && Number.isInteger(o.ms) && o.ms >= 0 && o.ms <= ACT_MS_MAX ? o.ms : null;
        posts.set(id, { ms, err: has('err') && o.err === true, sa: has('sa') && typeof o.sa === 'string' && ACT_ID_RE.test(o.sa) ? o.sa : '', bt: has('bt') && typeof o.bt === 'string' && ACT_ID_RE.test(o.bt) ? o.bt : '' });
      }
    }
    const all = [];
    const mainOnly = !!(opts && opts.main === true);
    for (const it of pres.values()) { if (mainOnly && it.ag) continue; const p = posts.get(it.id); if (p) { it.done = true; it.ms = p.ms; it.err = p.err; if (p.sa) it.sa = p.sa; if (p.bt) it.bt = p.bt; } all.push(it); }
    const cap = opts && Number.isInteger(opts.max) && opts.max > 0 ? Math.min(opts.max, ACT_PAST_ITEMS_MAX) : ACT_ITEMS_MAX; // opts.max: 지난 턴 활동용 상한
    const more = Math.max(0, all.length - cap);
    return { items: more ? all.slice(more) : all, more };
  } catch { return { items: [], more: 0 }; }
}

// ---- 작업 중인 에이전트(R44): 훅이 남긴 실행 중 서브에이전트 목록(subs)과 활동 기록(items)을 합쳐 에이전트마다 한 줄을 만든다 ----
const ACT_AGENTS_MAX = 8; // 보일 에이전트 수 상한(먼저 시작한 것부터)
const ACT_AGENT_PAIR_MS = 15000; // 설명 짝짓기: 에이전트 시작보다 이만큼 앞선 Agent 호출까지 본다
// subs = [{ id, type, at(시작, 밀리초) }], items = actParse 의 items -> [{ id, type, desc, kind, tool, sum, at, last(마지막 활동 시각), n(활동 수) }]. 예외를 던지지 않는다
// desc: Agent 호출의 post 가 준 agentId(sa)가 같으면 그 호출의 설명. 없으면 시작 전 ACT_AGENT_PAIR_MS 안의, 종류(st)가 같고 아직 짝이 없는 Agent 호출 가운데 시작에 가장 가까운 것
// @MX:ANCHOR [read-act-agents] 작업 중인 에이전트 줄을 만든다
// @MX:SPEC docs/specs/reading-view.md
function actAgents(subs, items) {
  try {
    const list = (Array.isArray(subs) ? subs : []).filter((s) => s && typeof s.id === 'string' && ACT_ID_RE.test(s.id) && typeof s.type === 'string' && s.type !== '' && Number.isFinite(s.at))
      .slice().sort((a, b) => a.at - b.at).slice(0, ACT_AGENTS_MAX);
    const its = Array.isArray(items) ? items.filter((it) => it && typeof it === 'object') : [];
    const calls = its.filter((it) => !it.ag && (it.tool === 'Agent' || it.tool === 'Task'));
    const used = new Set();
    const out = [];
    for (const s of list) {
      let call = calls.find((c) => c.sa === s.id && !used.has(c));
      if (!call) {
        let best = null;
        for (const c of calls) {
          if (used.has(c) || (c.sa && c.sa !== s.id) || (c.st && c.st !== s.type) || (!c.st && s.type !== 'general-purpose')) continue;
          if (c.at > s.at + 2000 || s.at - c.at > ACT_AGENT_PAIR_MS) continue;
          if (!best || Math.abs(s.at - c.at) < Math.abs(s.at - best.at)) best = c;
        }
        call = best;
      }
      if (call) used.add(call);
      const mine = its.filter((it) => it.ag === s.id);
      const lastIt = mine.length ? mine[mine.length - 1] : null;
      const row = { id: s.id, type: s.type, desc: call && call.sum ? call.sum : '', kind: lastIt ? lastIt.kind : '', tool: lastIt ? lastIt.tool : '', sum: lastIt ? lastIt.sum : '', at: s.at, last: lastIt ? lastIt.at : s.at, n: mine.length };
      out.push(row);
    }
    return out;
  } catch { return []; }
}

// 터미널 미리보기(termPeek)·선택 창(termMenu)·권한 질문(termPerm)·평점(termSurvey)은 cc-screen.js 에 있다(session-adapter R1)

// ---- 읽기 화면의 보통 글이 갈 길 하나를 고른다(순수). 보내기(read:send)와 미리 잠금(작업 공간 목록의 sr)이 같이 쓴다 ----
// c = readCtxOf 의 값, stopOk = Esc 로 멈춘 턴이 아직 유효한가(stopValid).
// -> { route, can, first? }. route: 'plain'(readCanSend 통과) | 'stopped' | 'first'(훅 기록이 없는 세션의 첫 메시지) | 'busy'(대기열) | 'force'(R26) | 'screen'(R34) | 'deny'
function readSendRoute(c, stopOk) {
  const can = readCanSend(c);
  if (can.ok) return { route: 'plain', can };
  if (stopOk === true) return { route: 'stopped', can };
  if (can.reason === 'first' && c && c.rawState == null && c.ux === 'none') { const first = readCanSendFirst(c); if (first.ok || first.reason === 'settling' || !readScreenOk(can, c)) return { route: 'first', can, first }; }
  if (can.reason === 'busy' && !readScreenOk(can, c)) return { route: 'busy', can };
  if (readForceOk(can, c)) return { route: 'force', can };
  if (readScreenOk(can, c)) return { route: 'screen', can };
  return { route: 'deny', can };
}
// 미리 잠금 값(sr): 그 길이 지금 받으면 '', 아니면 잠그는 이유
function readSendRouteLock(c, stopOk) {
  const r = readSendRoute(c, stopOk);
  if (r.route === 'plain' || r.route === 'force') return '';
  if (r.route === 'first') return r.first.ok || r.first.reason === 'settling' ? '' : r.first.reason === 'touched' ? 'first-touched' : r.first.reason;
  if (r.route === 'screen') return readCanSendScreen(c).ok ? '' : 'settling';
  return r.can.reason === 'nosession' && !(c && c.hooked === true) ? 'nohook' : r.can.reason;
}


// ---- 활동 상자(읽기 화면 3부)의 순수 함수 ----
// 걸린 시간(밀리초) -> { key, params }. 1초 미만 "0.3초", 1분 미만 "12초", 1시간 미만 "1분 5초", 그 위 "1시간 2분". 잘못된 값은 0초
function actDur(ms) {
  const v = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (v < 1000) return { key: 'read.d.s', params: { n: v === 0 ? '0' : (Math.max(1, Math.ceil(v / 100)) / 10).toFixed(1) } };
  const s = Math.floor(v / 1000);
  if (s < 60) return { key: 'read.d.s', params: { n: s } };
  if (s < 3600) return { key: 'read.d.ms', params: { m: Math.floor(s / 60), s: s % 60 } };
  return { key: 'read.d.hm', params: { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) } };
}
// 활동 줄에서 보일 것과 접을 것: items(오래된 것부터), more(받은 목록 앞에서 이미 버려진 수), expanded -> { shown:[항목], folded:접힌 수 }
function actWindow(items, more, expanded, maxShown) {
  const list = Array.isArray(items) ? items : []; const max = Number.isInteger(maxShown) && maxShown >= 1 ? maxShown : 8;
  const extra = Number.isInteger(more) && more > 0 ? more : 0;
  if (expanded === true || list.length <= max) return { shown: list, folded: extra };
  return { shown: list.slice(list.length - max), folded: list.length - max + extra };
}
// 턴이 끝난 뒤 한 줄 요약을 보일지. items: 활동 항목들(at 밀리초), conv: 대화 항목들(role, at 초). 마지막 항목이 답변이고, 바로 앞 질문보다 뒤의 활동이 1개 이상이면 { count, ms }, 아니면 null
const ACT_TURN_PRE_MS = 1000; const ACT_TURN_POST_MS = 2000; // 대화 시각은 초 단위라 앞뒤로 오차를 둔다
// 답변 턴의 활동만 거른다. 앞 질문 시각 - 1초 < at <= 답변 시각 + 2초. 질문과 이 답변 사이에 다른 답변이 있으면(백그라운드 결과로 다시 답함) 그 답변 시각 + 2초보다 뒤만 센다(한 활동을 두 답변에 세지 않는다)
// idx: 대화에서 답변의 자리(없으면 마지막). 그 자리가 답변이 아니거나 앞 질문이 없으면 null. 요약의 개수와 펼친 목록이 같은 결과를 쓴다
function actTurnBounds(conv, idx) {
  if (!Array.isArray(conv) || conv.length < 2) return null;
  const i = Number.isInteger(idx) ? idx : conv.length - 1; if (i < 1 || i >= conv.length) return null;
  const a = conv[i]; if (!a || a.role !== 'assistant' || !Number.isFinite(a.at)) return null;
  let q = null; let prev = null;
  for (let j = i - 1; j >= 0; j--) { const c = conv[j]; if (!c) continue; if (c.role === 'user') { q = c; break; } if (!prev && c.role === 'assistant' && Number.isFinite(c.at)) prev = c; }
  if (!q || !Number.isFinite(q.at)) return null;
  const lo = Math.max(q.at * 1000 - ACT_TURN_PRE_MS, prev ? prev.at * 1000 + ACT_TURN_POST_MS : -Infinity);
  return { lo, hi: a.at * 1000 + ACT_TURN_POST_MS, ms: Math.max(0, a.at * 1000 - (prev ? prev.at : q.at) * 1000) };
}
function actTurnItems(items, conv, idx) {
  try {
    if (!Array.isArray(items)) return null;
    const b = actTurnBounds(conv, idx); if (!b) return null;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > b.lo && it.at <= b.hi);
  } catch { return null; }
}
// 지난 턴 활동(훅이 새 질문 때 옮겨 둔 <세션>.act-past.jsonl)과 지금 활동을 합친다. 같은 id 는 지금 것이 앞선다(앞 턴의 에이전트 줄은 두 파일에 다 있을 수 있다). 시각 순
function actMergePast(past, items) {
  try {
    const cur = Array.isArray(items) ? items.filter((it) => it && typeof it === 'object') : [];
    const ids = new Set(cur.map((it) => it.id));
    const old = Array.isArray(past) ? past.filter((it) => it && typeof it === 'object' && !ids.has(it.id)) : [];
    return old.length ? old.concat(cur).sort((a, b) => (a.at || 0) - (b.at || 0)) : cur;
  } catch { return []; }
}
// 마지막 항목이 질문일 때 그 질문 시각 - 1초보다 뒤의 활동(작업 중 상자·중단된 턴의 요약용). 마지막 항목이 질문이 아니면 null
function actSinceQuestion(items, conv) {
  try {
    if (!Array.isArray(items) || !Array.isArray(conv) || !conv.length) return null;
    const q = conv[conv.length - 1]; if (!q || q.role !== 'user' || !Number.isFinite(q.at)) return null;
    const lo = q.at * 1000 - ACT_TURN_PRE_MS;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > lo);
  } catch { return null; }
}
// 작업 중 상자의 기준: 대화의 마지막 항목(시각이 있는 것). 없으면 null.
//   마지막 항목이 질문이면 그 질문의 턴이다: 질문 시각 - 1초보다 뒤의 활동을 쓰고, 지난 시간은 질문부터 센다.
//   마지막 항목이 답변이면 그 답변 뒤에 세션이 다시 일하는 것이다(질문 없이 시작된 턴: 백그라운드 에이전트의 결과가 돌아옴 등).
//   이때는 답변 시각보다 뒤의 활동만 쓴다(이미 답한 턴의 활동을 다시 보이지 않는다). 지난 시간은 그 첫 활동부터 센다. 활동이 아직 없으면 시간을 비운다.
function actLiveBase(conv) {
  if (!Array.isArray(conv)) return null;
  for (let i = conv.length - 1; i >= 0; i--) {
    const it = conv[i]; if (!it || !Number.isFinite(it.at)) continue;
    if (it.role === 'user') return { role: 'user', lo: it.at * 1000 - ACT_TURN_PRE_MS, from: it.at * 1000 };
    if (it.role === 'assistant') return { role: 'assistant', lo: it.at * 1000, from: null };
  }
  return null;
}
// 작업 중 상자를 보일 상태인가. ux = 세션 상태, nowMs = 지금 시각.
// 작업 중·답 대기일 때만 참이다. 마지막 항목이 답변이고 그 답변이 적힌 지 3초가 안 됐으면 거짓이다:
// 턴이 끝난 직후에는 상태가 잠깐 「작업 중」으로 남는다. 그동안 빈 상자가 깜박이지 않게 한다.
const ACT_LIVE_GRACE_MS = 3000;
function actLiveShow(conv, ux, nowMs) {
  if (ux !== 'busy' && ux !== 'waiting') return false;
  if (!Array.isArray(conv) || !conv.length) return false;
  const b = actLiveBase(conv);
  if (b && b.role === 'assistant' && Number.isFinite(nowMs) && nowMs - b.lo < ACT_LIVE_GRACE_MS) return false;
  return true;
}
// 작업 중 상자에 그릴 활동. 기준이 없으면 null
function actLiveItems(items, conv) {
  try {
    const b = actLiveBase(conv); if (!Array.isArray(items) || !b) return null;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > b.lo);
  } catch { return null; }
}
// 작업 중 상자의 머리에 쓸 「지난 시간」의 시작 시각(ms). 모르면 null(시간을 비운다)
function actLiveFrom(items, conv) {
  const b = actLiveBase(conv); if (!b) return null;
  if (b.from !== null) return b.from;
  const mine = actLiveItems(items, conv) || []; let lo = null;
  for (const it of mine) if (lo === null || it.at < lo) lo = it.at;
  return lo;
}
// 작업 중 칸의 조립 골격(.read-build)이 어느 단계인가(reading-view.md R33). 경계를 넘을 때만 화면 클래스를 바꾸게 값만 돌려준다.
//   o = { now, turnAt(턴 시작 ms, 모르면 null), lastSignalAt(마지막 신호 ms, 모르면 0), running(끝나지 않은 도구가 있는가) }
//   long: 턴이 30초를 넘었다(머리에 시간·도구 수). quiet: 도는 도구가 없고 신호가 15초 넘게 없다. quietLong: 2분 넘게 없다. quietSec: 조용한 지 몇 초(조용하지 않으면 0)
// @MX:ANCHOR [act-build-phase] 골격의 단계 판정(30초·15초·2분, 도는 도구가 있으면 조용함 아님)
// @MX:SPEC docs/specs/reading-view.md
const BUILD_LONG_MS = 30000; const BUILD_QUIET_MS = 15000; const BUILD_QUIET_LONG_MS = 120000;
const BUILD_MARKS_MAX = 4; const BUILD_COLS = 8; const BUILD_ROWS = 3; const BUILD_MARK_NAME_MAX = 18; // 캔버스 칸(가로 8 × 세로 3)과 한 번에 두는 신호 표지·앰비언트 점 수
function buildPhase(o) {
  const no = { long: false, quiet: false, quietLong: false, quietSec: 0 };
  if (!o || typeof o !== 'object' || !Number.isFinite(o.now)) return no;
  const long = Number.isFinite(o.turnAt) && o.now - o.turnAt > BUILD_LONG_MS;
  const sig = Number.isFinite(o.lastSignalAt) && o.lastSignalAt > 0 ? o.lastSignalAt : 0;
  const idle = sig > 0 ? o.now - sig : 0;
  const quiet = o.running !== true && sig > 0 && idle > BUILD_QUIET_MS;
  return { long, quiet, quietLong: quiet && idle > BUILD_QUIET_LONG_MS, quietSec: quiet ? Math.floor(idle / 1000) : 0 };
}
// 캔버스 칸 하나를 고른다: busy(이미 쓰는 칸 번호들)를 피해 무작위로. 빈 칸이 없으면 -1. rnd 는 [0,1) 를 돌려주는 함수(시험에서 바꿔 넣는다)
function buildCellPick(busy, rnd) {
  const taken = new Set(Array.isArray(busy) ? busy : []); const free = [];
  for (let i = 0; i < BUILD_COLS * BUILD_ROWS; i++) if (!taken.has(i)) free.push(i);
  if (!free.length) return -1;
  const r = typeof rnd === 'function' ? Number(rnd()) : Math.random();
  return free[Math.min(free.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * free.length)))];
}
// 끝난 도구가 몇 개인가와 도는 도구가 있는지, 마지막 신호 시각(ms)을 활동 항목들에서 구한다. items: actParse 항목(at ms, done, ms)
function buildItemsInfo(items) {
  let done = 0; let running = false; let last = 0;
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || !Number.isFinite(it.at)) continue;
    let end = it.at;
    if (it.done) { done++; if (Number.isFinite(it.ms) && it.ms > 0) end = it.at + it.ms; } else running = true;
    if (end > last) last = end;
  }
  return { done, running, last };
}
// 신호 기준값 접기. 작업 공간을 옮기면 st 를 새로 만들고(buildSigFold(null)), 처음 받은 값은 기준선으로만 삼는다(n 이 늘지 않는다). 그 뒤 값이 바뀔 때만 n 이 는다
function buildSigFold(st, v) {
  const s = st && typeof st === 'object' ? st : { v: null, base: false, n: 0 };
  if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) return s;
  if (!s.base) return { v, base: true, n: 0 };
  return v !== s.v ? { v, base: true, n: s.n + 1 } : s;
}
// 지금 진행 중인 턴에 살아 있는 서피스가 있는가. 마지막 항목이 답변이면 답변 뒤에 다시 일하는 중이라 이전 턴 서피스는 치지 않는다. surfAts = 서피스가 있는 턴들의 질문 시각
function buildHasSurf(items, surfAts) {
  const arr = Array.isArray(items) ? items : []; const last = arr[arr.length - 1];
  if (!last || last.role === 'assistant' || !Array.isArray(surfAts)) return false;
  for (let i = arr.length - 1; i >= 0; i--) { const x = arr[i]; if (x && x.role === 'user' && Number.isFinite(x.at)) return surfAts.includes(x.at); }
  return false;
}
// 스크린 리더에 알릴 단계: 0 없음(숨김 포함) 1 오래 걸림(도구 수) 2 조용함 3 아주 오래. 바뀔 때만 글을 바꾸게 한다(시간은 넣지 않는다)
// 답변 짜임(live-surface.md R21)의 판정. 시각 창이 아니라 턴으로 묶는다: 캔버스가 이 질문(q) 동안 실제로 보인 시간을 모은다.
// seen: { id, q, ms, last, h } 또는 null. 틱 사이가 2초를 넘으면 그 틈은 세지 않는다(숨었다 다시 보인 경우)
const REVEAL_SEEN_MIN_MS = 1500; const REVEAL_SEEN_GAP_MS = 2000; const REVEAL_STALE_MS = 30000;
function revealSeenStep(seen, id, q, now, h) {
  if (typeof id !== 'string' || !id || typeof q !== 'string' || !q || !Number.isFinite(now)) return seen || null;
  const same = seen && seen.id === id && seen.q === q;
  const add = same && Number.isFinite(seen.last) ? Math.max(0, Math.min(REVEAL_SEEN_GAP_MS, now - seen.last)) : 0;
  return { id, q, ms: (same ? seen.ms : 0) + add, last: now, h: Number.isFinite(h) && h > 0 ? h : (same ? seen.h : 0) };
}
// 캔버스 → 답변 격자 넘김(live-surface.md R21). 물결 진행 시점: 애니메이션 currentTime 을 주기로 나눈 나머지(ms). 못 읽으면 0
function revealWavePhase(currentTime, period) {
  if (!Number.isFinite(currentTime) || currentTime < 0 || !Number.isFinite(period) || period <= 0) return 0;
  return Math.round(currentTime % period);
}
// 답변 노드 위쪽(wrapTop)을 캔버스가 있던 화면 위쪽(snapTop)에 맞추는 스크롤 보정. 스크롤 끝에 막혀 남는 차이(residual, 양수면 답변 노드가 더 아래)는 translateY 로 준다
function revealHandoffScroll(snapTop, wrapTop, scrollTop, maxScroll) {
  if (![snapTop, wrapTop, scrollTop, maxScroll].every(Number.isFinite)) return { scrollTo: Number.isFinite(scrollTop) ? scrollTop : 0, residual: 0 };
  const delta = wrapTop - snapTop; const to = Math.min(Math.max(0, maxScroll), Math.max(0, scrollTop + delta));
  const residual = delta - (to - scrollTop);
  return { scrollTo: to, residual: Math.abs(residual) < 0.5 ? 0 : residual };
}
// 격자의 시작 가로 위치·폭(답변 노드 기준). 캔버스와 1px 안쪽으로 같으면 null(손대지 않는다)
function revealGridBox(snapLeft, snapWidth, wrapLeft, wrapWidth) {
  if (![snapLeft, snapWidth, wrapLeft, wrapWidth].every(Number.isFinite) || snapWidth <= 0) return null;
  if (Math.abs(snapLeft - wrapLeft) < 1 && Math.abs(snapWidth - wrapWidth) < 1) return null;
  return { left: snapLeft - wrapLeft, width: snapWidth };
}
// 새 답변이 왔을 때 짤지: 'ok' 또는 건너뛰는 까닭(진단 기록용)
function revealVerdict(seen, id, q, now) {
  if (!seen) return 'unseen';
  if (seen.id !== id) return 'other-ws';
  if (seen.q !== q) return 'other-turn';
  if (!(seen.ms >= REVEAL_SEEN_MIN_MS)) return 'short';
  if (!Number.isFinite(now) || now - seen.last > REVEAL_STALE_MS) return 'stale';
  return 'ok';
}
function buildStage(ph, hide) {
  if (hide || !ph) return 0;
  return ph.quietLong ? 3 : ph.quiet ? 2 : ph.long ? 1 : 0;
}
// 활동 상자 머리 한 줄의 단계(R33): o = { wait(확인 대기만. 압축 중은 캔버스만 숨기고 머리 글은 그대로), ph(buildPhase 의 값), n(이번 턴 도구 수) }.
// -> { kind: 'wait'|'long'|'quiet'|'work'|'think', n, sec }. 확인 대기가 가장 앞이고, 그다음 오래 걸림·조용함·일하는 중·생각하는 중 순서다
function actHead(o) {
  const ph = o && o.ph && typeof o.ph === 'object' ? o.ph : {}; const n = o && Number.isInteger(o.n) && o.n > 0 ? o.n : 0;
  if (o && o.wait === true) return { kind: 'wait', n, sec: 0 };
  if (ph.quietLong) return { kind: 'long', n, sec: ph.quietSec || 0 };
  if (ph.quiet) return { kind: 'quiet', n, sec: ph.quietSec || 0 };
  return { kind: n > 0 ? 'work' : 'think', n, sec: 0 };
}
// 이번 턴 활동 중 오류 줄(err)의 수
function actErrCount(items) { let c = 0; if (Array.isArray(items)) for (const it of items) if (it && it.err) c++; return c; }
// 대화 끝에 어떤 요약을 낼지. last = 대화의 마지막 항목, live = 작업 중 상자가 보이는가.
//   'none'    상자가 보이는 동안은 요약을 내지 않는다(같은 활동이 두 번 보이지 않게). 항목이 없을 때도.
//   'turn'    마지막 항목이 답변이다: 그 턴의 요약.
//   'aborted' 마지막 항목이 질문인데 상자가 없다(중단·실패): 질문 뒤의 활동 요약.
function actSumKind(last, live) {
  if (live === true || !last) return 'none';
  return last.role === 'assistant' ? 'turn' : last.role === 'user' ? 'aborted' : 'none';
}
function actSummary(items, conv, idx) {
  try {
    const turn = actTurnItems(items, conv, idx); if (!turn || turn.length < 1) return null;
    return { count: turn.length, ms: actTurnBounds(conv, idx).ms };
  } catch { return null; }
}
// 이미지 보내기가 따를 길(순수). 원칙: 읽기 화면에서 보내면 글과 똑같이 터미널 입력줄로 간다. 그래서 글과 같은 길 판정(readSendRoute)을 쓴다.
//   plain  readCanSend 통과. 공통 조건은 readForceBase(claudeUp 을 보지 않는다: 시작 때 되살린 작업 공간은 늘 거짓이다)
//   first  훅 기록이 없는 첫 메시지. 공통 조건은 readFirstBase 그대로
//   force  답변 뒤 터미널 입력·쓰던 글(R26). 입력줄에 글이 있으면 지우고 보낸다
//   screen 화면 확인 길(R34). 입력줄에 글이 있으면 지우고 보낸다
//   busy   작업 중: Claude Code 의 대기열에 넣는다(readCanSendBusy). stopped Esc 로 멈춘 턴: 바로 보낸다(readCanSendStopped). 두 길의 판정은 main 이 한다(활동 기록·멈춤 정보가 필요하다)
// 반환 { ok:true, mode } | { ok:false, reason }. deny 길은 글의 거부 이유를 그대로 돌려준다
const IMG_MODES = ['plain', 'first', 'force', 'screen', 'busy', 'stopped'];
function imgSendPlan(c, stopOk) {
  try {
    const r = readSendRoute(c, stopOk);
    if (r.route === 'plain' || r.route === 'force' || r.route === 'screen') return { ok: true, mode: r.route };
    if (r.route === 'busy' || r.route === 'stopped') return { ok: true, mode: r.route }; // 작업 중이면 대기열에, Esc 로 멈춘 턴이면 바로 보낸다(글과 같다)
    if (r.route === 'first') return r.first.ok || r.first.reason === 'settling' ? { ok: true, mode: 'first' } : { ok: false, reason: r.first.reason === 'touched' ? 'first-touched' : r.first.reason };
    return r.can && r.can.ok === false ? r.can : { ok: false, reason: 'img-nosession' };
  } catch { return { ok: false, reason: 'img-nosession' }; }
}
// 그 길의 진입 판정(쓰기 직전마다 다시 본다)
function imgModeGate(mode, c) {
  if (mode === 'plain') return readCanSend(c);
  if (mode === 'first') { const r = readCanSendFirst(c); return r && r.ok === false && r.reason === 'touched' ? { ok: false, reason: 'first-touched' } : r; }
  if (mode === 'force') return readCanSendForce(c);
  if (mode === 'screen') return readCanSendScreen(c);
  return { ok: false, reason: 'img-nosession' };
}
// 그 길의 공통 조건(null 이면 통과)과 Enter 직전 판정(firstSendVerdict)에 넘길 문맥
function imgModeBase(mode, c) {
  if (!c || typeof c !== 'object') return 'nosession';
  if (mode === 'first') return readFirstBase(c);
  if (mode === 'plain' || mode === 'force') return readForceBase(c);
  if (mode === 'screen') return readScreenBase(c);
  return 'nosession';
}
function imgModeCtx(mode, c) {
  if (!c || typeof c !== 'object') return c;
  if (mode === 'plain' || mode === 'force') return { ...c, claudeUp: true };
  if (mode === 'screen') return readScreenCtx(c);
  return c;
}
// 이미지 보내기의 진입 판정(순수). can = 그 길의 판정 결과, ctx = readCtxOf 의 결과, mode = imgSendPlan 의 길(없으면 first: 가장 엄격).
// 통과해도 그 길의 공통 조건(imgModeBase)을 못 넘으면 img-nosession
function imgGateVerdict(can, ctx, mode) {
  try {
    const m = IMG_MODES.includes(mode) ? mode : 'first';
    if (!can || typeof can !== 'object' || can.ok !== true) return can && typeof can === 'object' && can.ok === false ? can : { ok: false, reason: 'img-nosession' };
    if (!ctx || typeof ctx !== 'object' || imgModeBase(m, ctx)) return { ok: false, reason: 'img-nosession' };
    return can;
  } catch { return { ok: false, reason: 'img-nosession' }; }
}

// ---- 세션 시작 표지(<세션 값>.sess; 훅이 쓴다) 읽기와 보내기 문맥 합성(순수 함수). 표지는 "첫 메시지 길을 쓴다"만 정한다. 보내기 전후의 화면 확인은 그대로다 ----
// ---- 컨텍스트 사용량(<세션 값>.ctx; 상태줄 명령이 쓴다) 읽기와 화면 값(순수 함수) ----
const CTX_TEXT_MAX = 4096; // 이보다 긴 글은 읽지 않는다
const CTX_SIZE_MAX = 100000000; // 창 크기 상한(토큰)
const CTX_FUTURE_MS = 5000; // 기록 시각이 지금보다 이만큼 넘게 뒤면 버린다
const CTX_START_SLACK_MS = 1000; // pty 시작보다 이만큼 넘게 앞선 기록은 앞 세션의 것이다
// 글(한 줄 JSON) -> { at(밀리초), pct(0~100), size(정수 또는 null), tok(실제 입력 토큰 정수 또는 null) } | null
// pct 는 Claude Code 의 used_percentage 다. v2.1.336부터 자동 압축 창 기준이라 size 와 분모가 다르다(실제 비율은 ctxView 가 tok/size 로 낸다)
function ctxParse(text) {
  if (typeof text !== 'string' || text.length > CTX_TEXT_MAX) return null;
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at <= 0) return null;
  if (typeof o.pct !== 'number' || !Number.isFinite(o.pct) || o.pct < 0 || o.pct > 100) return null;
  const size = Number.isInteger(o.size) && o.size >= 1 && o.size <= CTX_SIZE_MAX ? o.size : null;
  const tok = Number.isInteger(o.tok) && o.tok >= 0 && o.tok <= CTX_SIZE_MAX ? o.tok : null;
  return { at: o.at, pct: o.pct, size, tok };
}
// 읽은 값 -> 화면 값 { pct(정수), level('low'|'mid'|'high'), size, tok } | null. 미래 시각·pty 시작 전 기록(앞 세션의 낡은 파일)은 null
// pct: tok 과 size 가 둘 다 있으면 tok/size(창 크기 기준 실제 비율), 없으면 기록된 비율 그대로
// level: 기록된 비율(자동 압축까지 얼마나 찼는지)로 가른다. 색은 압축이 가까움을 알리는 표지다
// @MX:ANCHOR [read-ctx-view] 컨텍스트 사용량을 화면 값으로 바꾼다
// @MX:SPEC docs/specs/reading-view.md
function ctxView(ctx, opts) {
  if (!ctx || typeof ctx !== 'object') return null;
  const now = opts && Number.isFinite(opts.now) ? opts.now : Date.now();
  const startAt = opts ? opts.startAt : NaN;
  if (!Number.isFinite(ctx.at) || !Number.isFinite(ctx.pct)) return null;
  if (ctx.at > now + CTX_FUTURE_MS) return null;
  if (Number.isFinite(startAt) && ctx.at < startAt - CTX_START_SLACK_MS) return null;
  const size = Number.isInteger(ctx.size) && ctx.size >= 1 ? ctx.size : null;
  const tok = Number.isInteger(ctx.tok) && ctx.tok >= 0 ? ctx.tok : null;
  const raw = Math.min(100, Math.max(0, Math.round(ctx.pct)));
  const level = raw >= 90 ? 'high' : raw >= 70 ? 'mid' : 'low'; // 기록된 비율의 정수로 가른다(69.5 는 70 이므로 mid)
  const pct = size !== null && tok !== null ? Math.min(100, Math.max(0, Math.round(tok * 100 / size))) : raw;
  return { pct, level, size, tok: size !== null ? tok : null };
}
// 실제 입력 토큰 -> '83K' | '1.2M' | '512' | ''(정수가 아니면)
function ctxTokLabel(tok) {
  if (!Number.isInteger(tok) || tok < 0) return '';
  return tok < 1000 ? String(tok) : ctxSizeLabel(tok);
}
// 창 크기(토큰) -> '1M' | '200K' | '123K' | ''
function ctxSizeLabel(size) {
  if (!Number.isFinite(size) || size < 1000) return '';
  if (size >= 1000000) return (Math.round(size / 100000) / 10) + 'M';
  return Math.round(size / 1000) + 'K';
}
const SESS_SOURCES = ['startup', 'resume', 'clear', 'compact', 'precompact'];
const SESS_FUTURE_MS = 5000; // 표지 시각이 지금보다 이만큼 넘게 뒤면 버린다
const SESS_MTIME_MS = 5000; // 표지 파일의 mtime 과 표지 시각이 이만큼 넘게 다르면 버린다
const SESS_PRECOMPACT_MAX_MS = 120000; // precompact 표지는 이보다 오래되면 무시한다(압축이 실패해 끝 표지가 오지 않은 경우)
const SESS_INPUT_SLACK_MS = 50; // 기준 시각 이 안의 입력은 표지 앞의 것으로 본다
// 글 -> { at(밀리초), sid, source } | null
function sessParse(text) {
  try {
    if (typeof text !== 'string' || text.length > 4096) return null;
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
    if (typeof o.at !== 'number' || !Number.isFinite(o.at) || !(o.at > 0) || o.at > 1e11) return null;
    if (!isSessionId(o.sid)) return null;
    if (typeof o.source !== 'string' || !SESS_SOURCES.includes(o.source)) return null;
    return { at: o.at * 1000, sid: o.sid, source: o.source };
  } catch { return null; }
}
// 표지가 살아 있는가. 아래 중 하나라도 맞으면 버린다.
// - 표지 시각(at)이 이 pty 가 뜬 때(startAt)보다 앞선다(훅은 pty 가 뜬 뒤에만 돈다)
// - 표지 시각이 지금(o.now)보다 5초 넘게 뒤다
// - 표지 파일의 mtime(sess.mtimeMs 또는 o.mtimeMs)과 표지 시각이 5초 넘게 다르다
// - 상태 기록이 있고 표지가 상태 기록 시각(recAt)보다 뒤가 아니다
function sessAlive(sess, recAt, startAt, o) {
  if (!sess || typeof sess !== 'object' || !Number.isFinite(sess.at) || !SESS_SOURCES.includes(sess.source)) return false;
  const op = o && typeof o === 'object' ? o : {};
  if (Number.isFinite(op.now) && sess.at > op.now + SESS_FUTURE_MS) return false;
  if (Number.isFinite(startAt) && sess.at < startAt) return false;
  const mt = Number.isFinite(op.mtimeMs) ? op.mtimeMs : sess.mtimeMs;
  if (Number.isFinite(mt) && Math.abs(mt - sess.at) > SESS_MTIME_MS) return false;
  if (Number.isFinite(recAt) && !(sess.at > recAt)) return false;
  return true;
}
// 새 대화(/clear)를 연 뒤에 남은 옛 대화의 busy·waiting 기록은 끝난 것으로 본다(순수). /clear 는 턴이 도는 중에 실행되지 않고, 새 대화의 첫 글은 표지보다 새 기록을 쓴다.
// 압축(compact)·이어 열기는 도는 턴 안에서도 표지를 쓰므로 넣지 않는다
function clearedRec(rec, sess, startAt, now) {
  if (!rec || (rec.state !== 'busy' && rec.state !== 'waiting') || !sess || sess.source !== 'clear' || !Number.isFinite(rec.atMs)) return rec;
  return sessAlive(sess, rec.atMs, startAt, { now }) ? { ...rec, state: 'idle' } : rec;
}
// 표지를 처음 본 때의 입력 횟수 기준값(sessInN): 기준 시각(표지 시각과 main 이 표지를 처음 본 시각 seenAt 중 앞선 것) 뒤로 입력이 없었으면 지금의 횟수, 있었으면 -1
function sessBaseInN(sess, ptyInAt, ptyInN, seenAt) {
  const n = Number.isSafeInteger(ptyInN) ? ptyInN : 0;
  const ref = Number.isFinite(seenAt) ? Math.min(sess.at, seenAt) : sess.at;
  return Number.isFinite(ptyInAt) && ptyInAt <= ref + SESS_INPUT_SLACK_MS ? n : -1;
}
// 보내기 판정용 문맥 합성. ctx 는 readCtxOf 의 값. o = { startAt, sessInN, now }. 표지가 없거나 살아 있지 않거나 원래 문맥이 busy·waiting 이면 ctx 를 그대로(같은 객체) 돌려준다
function sessCtx(ctx, sess, o) {
  try {
    if (!ctx || typeof ctx !== 'object' || !sess) return ctx;
    const op = o && typeof o === 'object' ? o : {};
    if (!sessAlive(sess, ctx.recAt, op.startAt, { now: op.now })) return ctx;
    if (ctx.rawState === 'busy' || ctx.rawState === 'waiting' || ctx.ux === 'busy' || ctx.ux === 'waiting') return ctx; // 표지가 원래의 busy·waiting 을 지우지 않는다(모든 source)
    if (sess.source === 'precompact') {
      if (!Number.isFinite(op.now) || op.now - sess.at > SESS_PRECOMPACT_MAX_MS) return ctx;
      return { ...ctx, ux: 'busy' };
    }
    const inN = Number.isSafeInteger(ctx.inN) ? ctx.inN : 0;
    const base = Number.isSafeInteger(op.sessInN) ? op.sessInN : null;
    if (base === null) return { ...ctx, rawState: null, ux: 'none', launchInN: 0 }; // 기준을 모르면 첫 메시지 길이 거부한다
    return { ...ctx, rawState: null, ux: 'none', launchInN: base === -1 ? inN + 1 : base }; // -1(표지 뒤 입력 있음): inN 과 다른 양수 -> first-touched
  } catch { return ctx; }
}
// ---- 입력창의 슬래시 명령 ----
// 알려진 내장 명령(clear·compact 만 뺀다). 이 이름은 목록에서 빼고 입력창에서 보내지 않는다
const SLASH_BLOCK = new Set(['model', 'config', 'settings', 'resume', 'permissions', 'allowed-tools', 'login', 'logout', 'mcp', 'agents', 'hooks', 'memory', 'plugin', 'status', 'help', 'doctor', 'vim', 'theme', 'terminal-setup', 'ide', 'quit', 'export', 'rewind', 'add-dir', 'bashes', 'tasks', 'output-style', 'privacy-settings', 'install-github-app', 'feedback', 'bug', 'upgrade', 'usage', 'sandbox', 'statusline', 'keybindings', 'color', 'rename', 'copy', 'stats', 'mobile', 'desktop', 'release-notes', 'remote-env', 'migrate-installer', 'plan', 'fast', 'effort', 'reset', 'new', 'context', 'cost', 'init', 'review', 'pr-comments', 'security-review', 'todos', 'skills', 'btw', 'loop', 'schedule']);
const SLASH_BASE = ['clear', 'compact', 'exit', 'send-to-project']; // 내장 중에서 입력창이 보내는 것. send-to-project 는 사용자가 Enter 를 친 턴에서만 동작하고 자체 확인 창이 있다(surface-block.md S-project)
const SLASH_NAME_RE = /^[a-z0-9][a-z0-9:_-]{0,63}$/;
// 디스크에서 읽은 스킬·명령의 이름을 목록에 넣어도 되는가: 알려진 내장 명령·clear·compact 와 겹치면 안 된다
function slashDiskOk(name) { return typeof name === 'string' && SLASH_NAME_RE.test(name) && !SLASH_BLOCK.has(name) && !SLASH_BASE.includes(name); }
// ---- 플러그인으로 들어온 스킬·명령의 이름(순수) ----
// 플러그인 이름과 스킬 이름 -> `플러그인:스킬`(소문자). 목록에 넣을 수 없는 이름이면 null
const SLASH_PART_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
function slashPluginName(plugin, name) {
  try {
    if (typeof plugin !== 'string' || typeof name !== 'string') return null;
    const a = plugin.toLowerCase(); const b = name.toLowerCase();
    if (!SLASH_PART_RE.test(a) || !SLASH_PART_RE.test(b)) return null;
    const full = a + ':' + b;
    return slashDiskOk(full) ? full : null;
  } catch { return null; }
}
// 동기화된 스킬(claude.ai 계정의 스킬)은 Claude Code 에서 `anthropic-skills:<이름>` 으로 부른다. 회사 칸에 사본으로 들어온 개인 스킬은 그냥 `<이름>` 이다
const SLASH_SYNCED_PLUGIN = 'anthropic-skills';
// 동기화된 스킬 목록 파일(JSON 글) -> 스킬 폴더 이름들(출처와 관계없이 모두. 명령 이름은 `anthropic-skills:이름` 이다). 잘못된 글은 []
function slashSyncedNames(text) {
  try {
    const j = JSON.parse(text); const out = [];
    if (!j || typeof j !== 'object' || !Array.isArray(j.skills)) return [];
    for (const x of j.skills) {
      if (out.length >= 200) break;
      if (!x || typeof x !== 'object' || typeof x.name !== 'string') continue;
      if (SLASH_PART_RE.test(x.name.toLowerCase()) && !out.includes(x.name)) out.push(x.name);
    }
    return out;
  } catch { return []; }
}
// 목록에 없는 계정 스킬 이름을 목록에 있는 `<이름>` 스킬로 읽는다(순수). 회사 칸은 개인 계정의 스킬을 그냥 `<이름>` 사본으로 받는다.
// 받는 꼴: `anthropic-skills:<이름>`(동기화 기본 스킬), `<이름>:<이름>`(계정에 올린 스킬, 개인 칸에서 Claude Code 가 부르는 이름) -> 실제로 보낼 이름 | null(바꿀 것 없음)
function slashSyncedAlias(name, items) {
  try {
    if (typeof name !== 'string' || !Array.isArray(items)) return null;
    const i = name.indexOf(':'); if (i < 1) return null;
    const plugin = name.slice(0, i); const base = name.slice(i + 1);
    if (plugin !== SLASH_SYNCED_PLUGIN && plugin !== base) return null;
    if (items.some((x) => x && typeof x === 'object' && x.name === name)) return null;
    if (!SLASH_PART_RE.test(base) || SLASH_BLOCK.has(base) || SLASH_BASE.includes(base)) return null;
    return items.some((x) => x && typeof x === 'object' && x.name === base && x.kind === 'skill') ? base : null;
  } catch { return null; }
}
// 설치된 플러그인 기록(JSON 글)과 플러그인 폴더(절대 경로) -> [{ plugin, dir }]. 키는 `이름@마켓` 꼴이고 dir 은 플러그인 폴더 아래의 절대 경로일 때만 받는다. 잘못된 글은 []
function slashInstalledPlugins(text, root) {
  try {
    const j = JSON.parse(text); const out = [];
    if (!j || typeof j !== 'object' || !j.plugins || typeof j.plugins !== 'object' || typeof root !== 'string' || !root.startsWith('/')) return [];
    const base = root.endsWith('/') ? root : root + '/';
    for (const k of Object.keys(j.plugins)) {
      if (out.length >= 50) break;
      const plugin = k.split('@')[0].toLowerCase();
      if (!SLASH_PART_RE.test(plugin)) continue;
      const v = j.plugins[k]; const list = Array.isArray(v) ? v : [v];
      for (const e of list) {
        const dir = e && typeof e === 'object' ? e.installPath : null;
        if (typeof dir !== 'string' || dir.length > 1000 || !dir.startsWith(base) || dir.split('/').includes('..') || dir.includes('\0')) continue;
        if (!out.some((o) => o.dir === dir)) out.push({ plugin, dir });
        break;
      }
    }
    return out;
  } catch { return []; }
}
// 허용 목록 판단(순수): 이름이 목록(items = [{ name, kind }])에 정확히 있을 때만 참. 알려진 내장 명령은 목록에 있어도 거짓이고, clear·compact 는 kind 가 builtin 인 항목만 인정한다
// @MX:ANCHOR [read-slash] 슬래시 명령 허용 목록을 판정한다
// @MX:SPEC docs/specs/reading-view.md
function slashAllowed(name, items) {
  try {
    if (typeof name !== 'string' || !SLASH_NAME_RE.test(name) || SLASH_BLOCK.has(name) || !Array.isArray(items)) return false;
    const it = items.find((x) => x && typeof x === 'object' && x.name === name); if (!it) return slashSyncedAlias(name, items) !== null;
    return SLASH_BASE.includes(name) ? it.kind === 'builtin' : (it.kind === 'skill' || it.kind === 'command');
  } catch { return false; }
}
// 목록 거르기·정렬(순수). q 는 `/` 뒤의 글(소문자). 정확히 같은 이름 -> 앞머리가 맞는 것 -> 포함하는 것. 같은 급 안에서는 기본 명령이 먼저
function slashFilter(items, q) {
  try {
    if (!Array.isArray(items) || typeof q !== 'string') return [];
    const tier = (x) => (x.name === q ? 0 : x.name.startsWith(q) ? 1 : x.name.includes(q) ? 2 : 3);
    const k = (x) => (x.kind === 'builtin' ? 0 : 1);
    return items.filter((x) => x && typeof x.name === 'string' && tier(x) < 3).map((x, i) => ({ x, i })).sort((a, b) => tier(a.x) - tier(b.x) || k(a.x) - k(b.x) || a.i - b.i).map((o) => o.x);
  } catch { return []; }
}
// 커서가 놓인 `/낱말` 조각(순수): { start, end, q, whole } | null. 조각은 글의 맨 앞이나 공백·줄바꿈 뒤의 `/` 에서 시작하고 커서에서 끝난다. 커서 바로 뒤가 공백·줄바꿈·글의 끝이어야 한다
// whole 은 입력창 전체가 `/낱말` 하나일 때(명령을 보내려는 경우). 아니면 글 중간에서 스킬 이름을 쓰는 중이다. q 는 `/` 뒤의 글(소문자)
function slashTokenAt(value, caret) {
  try {
    if (typeof value !== 'string' || !Number.isInteger(caret) || caret < 1 || caret > value.length) return null;
    if (caret < value.length && !/\s/.test(value[caret])) return null;
    let s = caret;
    while (s > 0 && !/\s/.test(value[s - 1])) s--;
    if (value[s] !== '/') return null;
    const q = value.slice(s + 1, caret);
    if (!/^[A-Za-z0-9:_-]{0,64}$/.test(q)) return null; // 경로(/a/b)나 다른 글자가 섞이면 이름이 아니다
    return { start: s, end: caret, q: q.toLowerCase(), whole: /^\/\S*$/.test(value) };
  } catch { return null; }
}
// 조각을 `/이름 ` 으로 바꾼 글과 커서 자리(순수): { value, caret } | null
function slashTokenFill(value, tok, name) {
  try {
    if (typeof value !== 'string' || !tok || !SLASH_NAME_RE.test(name) || !Number.isInteger(tok.start) || !Number.isInteger(tok.end) || tok.start < 0 || tok.end > value.length || tok.start >= tok.end || value[tok.start] !== '/') return null;
    const tail = value.slice(tok.end); const ins = '/' + name + (/^[ \t]/.test(tail) ? '' : ' ');
    return { value: value.slice(0, tok.start) + ins + tail, caret: tok.start + ins.length };
  } catch { return null; }
}
// 입력창에서 Enter 를 눌렀을 때의 동작(순수): 'send' | 'fill' | 'none' | 'wait'. items 는 목록(아직 못 받았으면 null), open 은 목록이 열려 있고 항목이 보이는가
function slashEnterAction(text, items, open) {
  try {
    const c = readCleanSend(text);
    if (!c.ok || c.text[0] !== '/') return 'send'; // 슬래시 글이 아니면 이 규칙 밖(main 이 따로 거른다). 여러 줄 슬래시 글도 이름은 첫 낱말로 본다(R8)
    if (!Array.isArray(items)) return 'wait';
    if (slashPathLike(c.text, items)) return 'send'; // 경로로 시작하는 글(`/Users/a/b.pdf 를 봐줘`)은 명령이 아니다
    const word = /^\/(\S*)/.exec(c.text)[1].toLowerCase();
    if (slashAllowed(word, items)) return 'send';
    if (open === true && /^\/\S*$/.test(c.text) && slashFilter(items.filter((x) => x && slashAllowed(x.name, items)), word).length > 0) return 'fill';
    return 'none';
  } catch { return 'none'; }
}
// 글이 명령이 아닌 보통 글인가(순수). 첫 낱말에 ASCII 밖 글자(한글 등)가 있고 뒤에 글이 더 있으면 true. 아니면 경로로 시작하는 글인지 본다. 네 조건이 모두 맞아야 true: 정리한 글이 / 로 시작한다, 첫 낱말에 / 가 더 있다, 첫 낱말 뒤에 글이 더 있다,
// 첫 마디(`/Users/a` 의 users)와 그 앞머리가 막는 목록(SLASH_BLOCK)·기본 명령(SLASH_BASE)·명령 목록(items)에 없다. 첫 낱말 뒤의 공백은 빈칸·탭·줄바꿈만 센다. 목록을 받지 못했으면(items 가 배열이 아니면) false
function slashPathLike(text, items) {
  try {
    if (!Array.isArray(items)) return false;
    const c = readCleanSend(text); if (!c.ok || c.text[0] !== '/') return false;
    const w = /^\/(\S+)[ \t\n]+\S/.exec(c.text);
    if (w && /[^\x00-\x7f]/u.test(w[1]) && /\p{L}/u.test(w[1].replace(/[\x00-\x7f]/g, ''))) { // 첫 낱말에 한글 같은 글자가 섞였다(`/스킬이름을 써서 ...`): Claude Code 도 명령으로 읽지 않고 보통 글로 보낸다
      const head = slashCmdOf(c.text); // 보이지 않는 글자만 섞인 것은 빼고, 내장 명령 이름이 앞머리면(`/clear테스트`) 조심해서 명령으로 둔다
      if (!head || !(SLASH_BLOCK.has(head) || SLASH_BASE.includes(head))) return true;
    }
    const m = /^\/([^\/\s]+)\/\S*[ \t\n]+\S/.exec(c.text); if (!m) return false;
    const names = [m[1].toLowerCase(), slashCmdOf(c.text)]; // 첫 마디 전체(`clear.x`)와 slashCmdOf 가 읽는 앞머리(`clear`)를 둘 다 본다
    const known = (n) => typeof n === 'string' && (SLASH_BLOCK.has(n) || SLASH_BASE.includes(n) || items.some((x) => x && typeof x === 'object' && typeof x.name === 'string' && x.name.toLowerCase() === n));
    return !names.some(known);
  } catch { return false; }
}
// 글 -> 명령 이름(소문자) | null. 정리(readCleanSend) 뒤의 글이 / 로 시작하면 첫 낱말 앞머리에서 이름을 읽는다
function slashCmdOf(text) {
  try {
    const c = readCleanSend(text); if (!c.ok || c.text[0] !== '/') return null;
    const m = /^\/([A-Za-z0-9][A-Za-z0-9:_-]{0,63})/.exec(c.text);
    return m ? m[1].toLowerCase() : null;
  } catch { return null; }
}
// 스킬(SKILL.md)·사용자 명령(.md)의 앞머리(frontmatter) -> { name, desc } | null. name 이 없으면 fallback(폴더·파일 이름). 이름 규칙 불통과·user-invocable: false 이면 null. desc 는 나쁜 글자를 지우고 120자
const SLASH_DESC_MAX = 120;
// kind: 'skill' 이면 frontmatter name 이 폴더 이름(fallback)과 같을 때만 쓰고 다르면 폴더 이름. 'command' 이면 frontmatter name 을 쓰지 않고 파일 이름(fallback). kind 가 없으면 예전처럼 frontmatter name 우선
function slashEntryParse(text, fallback, kind) {
  try {
    if (typeof text !== 'string') return null;
    const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const fm = {};
    if (t.startsWith('---\n')) {
      const end = t.indexOf('\n---', 4);
      const lines = (end < 0 ? t.slice(4) : t.slice(4, end)).split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(lines[i]); if (!m) continue;
        let v = m[2].trim();
        if (/^[>|][+-]?$/.test(v)) { const buf = []; while (i + 1 < lines.length && /^[ \t]+\S|^\s*$/.test(lines[i + 1])) { buf.push(lines[++i].trim()); } v = buf.join(' '); }
        else if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) v = v.slice(1, -1);
        if (!(m[1] in fm)) fm[m[1]] = v;
      }
    }
    if (typeof fm['user-invocable'] === 'string' && fm['user-invocable'].toLowerCase() === 'false') return null;
    const fb = String(fallback || '');
    const fmName = typeof fm.name === 'string' && fm.name ? fm.name : '';
    const name = (kind === 'command' ? fb : kind === 'skill' ? (fmName && fmName.toLowerCase() === fb.toLowerCase() ? fmName : fb) : (fmName || fb)).toLowerCase();
    if (!SLASH_NAME_RE.test(name)) return null;
    return { name, desc: cleanDisplay(typeof fm.description === 'string' ? fm.description : '', SLASH_DESC_MAX) };
  } catch { return null; }
}
// 슬래시 명령을 입력줄에 넣은 뒤의 사후 확인(promptBoxCheck 와 같다. 다만 상자 밖에서 `❯ /` 로 시작하는 명령 안내 줄은 선택 창 흔적으로 보지 않는다)
function promptBoxSlash(snap, text) {
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain) || snap.plain.length !== snap.lines.length) return promptBoxCheck(snap, text);
    const r = promptBoxCheck(snap, text);
    if (!r.ok && r.why !== 'choice' && r.why !== 'survey') return r;
    const name = slashCmdOf(text); if (!name) return { ok: false, why: 'slash-other' };
    // 상자(커서 줄을 둘러싼 두 경계선) 밖에서 `❯` 가 붙은 `/…` 안내 줄은 고른 후보다. 그 이름이 보낼 이름과 정확히 같을 때만 허용한다. 다른 모양(`❯ /경로…`)이나 다른 이름이면 거부
    const { cursorY } = snap; const L0 = snap.lines;
    if (!Number.isInteger(cursorY) || cursorY < 0 || cursorY >= L0.length) return r;
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(L0[i])) { a = i; break; }
    for (let i = cursorY + 1; i < L0.length; i++) if (isPromptBorder(L0[i])) { b = i; break; }
    if (a < 0 || b < 0) return r;
    // 후보 목록의 자리(zone): 상자 아래 전부와, 상자 위 경계선에 빈 줄 없이 붙은 줄 묶음.
    // 그보다 위의 `❯ /다른이름` 줄은 지나간 대화에 남은 명령 줄일 수 있다(예: `/compact` 뒤의 `❯ /compact`).
    // 그 줄을 넘기는 조건은 하나다: 후보 목록의 자리에서 보낼 이름과 같은 고른 줄을 이미 봤다. 고른 줄은 목록에 하나뿐이므로 그때 위의 줄은 후보가 아니다
    let z = a;
    while (z > 0 && typeof L0[z - 1] === 'string' && L0[z - 1].trim() !== '') z--;
    const lines = L0.slice(); let seen = false; let seenZone = false;
    const pickOf = (s) => {
      const n = slashPickName(s); if (n === null) return null;
      return n === name ? 'same' : 'other';
    };
    for (let i = z; i < L0.length; i++) {
      if (i >= a && i <= b) continue;
      const k = pickOf(L0[i]); if (!k) continue;
      if (k === 'other') return { ok: false, why: 'slash-other' };
      lines[i] = ''; seen = true; seenZone = true;
    }
    for (let i = 0; i < z; i++) {
      const k = pickOf(L0[i]); if (!k) continue;
      if (k === 'other' && !seenZone) return { ok: false, why: 'slash-other' };
      if (k === 'same') { lines[i] = ''; seen = true; }
    }
    if (r.ok) return r;
    return seen ? promptBoxCheck({ ...snap, lines }, text) : r;
  } catch { return { ok: false, why: 'shape' }; }
}

// ---- 작업 중 슬래시 명령 맡아 두기(R45)와 모델 바꾸기(R46) ----
// 슬래시 명령 글을 터미널에 넣을 붙여넣기 바이트(순수, R8). 한 줄이면 붙여넣기 하나. 여러 줄이면 첫 줄과 나머지(줄바꿈부터)를 붙여넣기 둘로 나눈다.
// Claude Code(2.1.341 확인)는 긴 여러 줄 붙여넣기를 `[Pasted text #1 +N lines]` 로 접는데, 입력 전체가 접힌 표시이면 Enter 때 명령이 아니라 보통 글로 보낸다.
// 첫 줄을 따로 넣으면 입력이 `/이름 …` 로 시작하고 접힌 나머지는 펼쳐져 명령의 인자가 된다(터미널에서 Shift+Enter 로 줄을 바꿔 쓴 것과 같다)
function slashPaste(text) {
  const t = typeof text === 'string' ? text : '';
  const i = t.indexOf('\n');
  if (i < 0) return '\x1b[200~' + t + '\x1b[201~';
  return '\x1b[200~' + t.slice(0, i) + '\x1b[201~' + '\x1b[200~' + t.slice(i) + '\x1b[201~';
}
// 모델 목록의 별칭. 순서가 화면의 순서다. 이 다섯만 `/model <별칭>` 으로 보낸다(Claude Code 문서의 모델 별칭)
const READ_MODEL_ALIASES = ['default', 'fable', 'opus', 'sonnet', 'haiku'];
// `/model <별칭>` 한 줄이면 별칭(소문자), 아니면 null(순수). 별칭은 READ_MODEL_ALIASES 에 있는 것만. 인자 없는 `/model`(선택 창을 연다)은 null
function readModelCmd(text) {
  try {
    const c = readCleanSend(text); if (!c.ok || c.text.includes('\n')) return null;
    const m = /^\/model[ \t]+([A-Za-z]+)[ \t]*$/.exec(c.text);
    const a = m ? m[1].toLowerCase() : '';
    return READ_MODEL_ALIASES.includes(a) ? a : null;
  } catch { return null; }
}
// 바꾸기를 보낸 뒤 화면의 모델 이름이 아직 새 값으로 바뀌지 않았는가(순수). want = { alias, from(보낼 때의 이름), at(밀리초) }, label = 지금 이름
// 새 값은 바꾼 모델의 답변이 대화 기록에 쓰인 뒤에야 보인다(R29). default 는 무엇으로 풀리는지 모르므로 기다림으로 보지 않는다. 30분이 지나면 끝난 것으로 본다
const READ_MODEL_PENDING_MS = 30 * 60 * 1000;
function readModelPending(want, label, now) {
  if (!want || typeof want !== 'object' || !READ_MODEL_ALIASES.includes(want.alias)) return false;
  if (!Number.isFinite(want.at) || !Number.isFinite(now) || now - want.at > READ_MODEL_PENDING_MS) return false;
  const l = typeof label === 'string' ? label.toLowerCase() : '';
  if (want.alias === 'default') return false; // 기본값이 무엇으로 풀리는지 모른다: 기다림 표시를 하지 않는다
  return l !== want.alias;
}
// 자동 압축(1.6.3): 대화가 모델 창의 55% 를 넘으면 앱이 쉬는 틈에 `/compact` 한 줄을 보낸다(순수 판정).
// 세는 값은 tok/size(모델 창 기준)다. ctx.pct(used_percentage)는 분모가 Claude Code 의 자동 압축 창이라 쓰지 않는다
const AUTO_COMPACT_PCT = 55; const AUTO_COMPACT_REARM_PCT = 40; const AUTO_COMPACT_IDLE_MS = 5000;
const autoCompactOn = (profile) => !(profile && profile.autoCompact === false); // 값이 없으면 켜짐
// c = { on, tok, size, ux, draft, precompact, stale }, st = { idleAt(쉬기 시작한 시각 또는 null), sent(이번 대화에서 이미 보냈다) } -> { st, send }
// 보내는 조건은 모두 맞을 때 한 번이다: 토글 켜짐, tok/size >= 55%, ux 가 idle, 쓰던 글 없음, 쉰 지 5초, 압축 중 표지 없음, tok·size 있음, 값이 낡지 않음.
// 한 번 보낸 뒤에는 tok/size 가 40% 밑으로 내려가야 다시 보낸다(실패해 그대로면 반복하지 않는다)
function autoCompactStep(st, c, now) {
  const prev = st && typeof st === 'object' ? st : {};
  const ok = !!c && Number.isFinite(c.tok) && Number.isFinite(c.size) && c.size > 0 && c.stale !== true;
  const pct = ok ? c.tok * 100 / c.size : null;
  const sent = prev.sent === true && !(pct !== null && pct < AUTO_COMPACT_REARM_PCT);
  const idle = !!c && c.ux === 'idle';
  const idleAt = idle ? (Number.isFinite(prev.idleAt) ? prev.idleAt : now) : null;
  const due = !!c && c.on === true && !sent && pct !== null && pct >= AUTO_COMPACT_PCT && idle && c.draft !== true && c.precompact !== true && now - idleAt >= AUTO_COMPACT_IDLE_MS;
  return { st: { idleAt, sent: sent || due }, send: due };
}
// 자동 압축이 보는 「쓰던 글」(순수): 터미널 입력줄(sc.dirty, w.draft)이거나 렌더러가 알린 읽기 화면 입력창(w.readTaDraft: 글이나 첨부)이면 참
const autoCompactDraft = (sc, w) => (!!sc && sc.dirty === true) || (!!w && (w.draft === true || w.readTaDraft === true));
// 대화 지우기 단추를 끌 이유(순수): '' (누를 수 있다) | 'busy'(마루가 일하는 중·압축 중) | 'draft'(쓰던 글) | 'off'(그 밖에 보낼 수 없다)
// c = { ux, comp(압축 중 표지), lock(readLock 의 값), draft(입력창에 글이나 첨부가 있다) }
function chatClearBlock(c) {
  if (!c || typeof c !== 'object') return 'off';
  if (c.ux === 'busy' || c.ux === 'waiting' || c.comp === true || c.lock === 'busy' || c.lock === 'wait' || c.lock === 'settling') return 'busy';
  if (c.draft === true || c.lock === 'draft' || c.lock === 'touched' || c.lock === 'first-touched') return 'draft';
  return c.lock === '' ? '' : 'off';
}
// 어느 작업 공간이든 일하는 중인가(순수): 「설치하고 다시 시작」을 미룰지 정한다. 판정은 대화 지우기 단추와 같다(chatClearBlock 이 'busy'). list = [{ st, ux, state }]
const anySessionWorking = (list) => Array.isArray(list) && list.some((w) => !!w && chatClearBlock({ ux: w.st === true ? 'idle' : (w.ux || w.state), comp: false, lock: '' }) === 'busy');
// 모델 바꾸기 확인 카드(ask-hook.sh 의 PreModelSwitch, id 가 model- 로 시작)에 보낸 답이 바꾸기를 거절했는가(순수). 첫 선택지(바꾸기)만 고른 answer 만 허락이다.
// 거절(취소·직접 입력·대화로 답하기)이면 렌더러가 기다림 표시(readModelWant)를 지운다. 터미널로 넘긴 답(terminal)은 결과를 모르므로 거짓
function readModelAskKept(askId, action, picks) {
  if (typeof askId !== 'string' || !askId.startsWith('model-')) return false;
  if (action === 'chat') return true;
  if (action !== 'answer') return false;
  const p = Array.isArray(picks) ? picks[0] : null;
  return !(p && Array.isArray(p.labels) && p.labels.length === 1 && p.labels[0] === 0 && !p.other);
}
// 작업 중에 쓴 슬래시 명령을 맡아 둔 목록에 더한다(순수). list = 맡아 둔 명령 글의 배열, items = 이 작업 공간의 명령 목록
// -> { ok:true, list } | { ok:false, reason }. 이유: invalid(슬래시 명령이 아님), cmdexit(/exit 은 맡지 않는다), cmdprj(/send-to-project 도 맡지 않는다), slash-unknown(목록에 없는 이름), cmdmax(다섯 개까지)
// 이름 규칙은 보내기(R8)와 같다(slashAllowed). `/model <별칭>` 은 목록 밖이지만 받는다(R46). 보낼 때 main 이 같은 검사를 다시 한다
const READ_CMD_HOLD_MAX = 5;
function cmdHoldAdd(list, text, items) {
  try {
    const cur = Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
    const c = readCleanSend(text); if (!c.ok || c.text[0] !== '/') return { ok: false, reason: 'invalid' }; // 여러 줄 슬래시 글도 맡는다(R8: 둘째 줄부터는 명령의 인자다)
    if (readModelCmd(c.text) === null) {
      const name = slashCmdOf(c.text); const word = /^\/(\S+)/.exec(c.text);
      if (!name || !word || word[1].toLowerCase() !== name) return { ok: false, reason: 'invalid' };
      if (name === 'exit') return { ok: false, reason: 'cmdexit' };
      if (name === 'send-to-project') return { ok: false, reason: 'cmdprj' }; // 사용자가 Enter 를 친 그 턴에서 보내야 한다: 맡아 두었다가 앱이 대신 보내지 않는다
      if (!slashAllowed(name, items)) return { ok: false, reason: 'slash-unknown' };
    }
    if (cur.length >= READ_CMD_HOLD_MAX) return { ok: false, reason: 'cmdmax' };
    return { ok: true, list: [...cur, c.text] };
  } catch { return { ok: false, reason: 'invalid' }; }
}

// 읽기 화면 입력창: 줄바꿈이 들어가려는 순간(beforeinput)에 보낼지 판정한다(순수).
// ctx = { now, enterAt(마지막 Enter keydown 시각), enterPlain(Shift·Alt·Ctrl·Meta 없음), enterRepeat, fillHeld, fillAt } -> 'send' | 'block' | 'newline'
function enterLineBreakVerdict(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!Number.isFinite(c.enterAt) || !Number.isFinite(c.now) || c.now - c.enterAt > 400) return 'newline'; // Enter 키에서 온 줄바꿈이 아니다
  if (!c.enterPlain) return 'newline'; // Shift·Alt·Ctrl·Meta 를 누른 Enter 는 줄바꿈
  if (c.enterRepeat || c.fillHeld || c.now - (Number.isFinite(c.fillAt) ? c.fillAt : -Infinity) < 500) return 'block'; // 줄바꿈도 보내기도 하지 않는다
  return 'send';
}

// 붙여넣기 항목이 이미지인가(순수). items = [{ kind, type }]
function pasteIsImage(items) {
  if (!Array.isArray(items)) return false;
  const ok = items.filter((it) => it && typeof it === 'object');
  if (!ok.some((it) => it.kind === 'file' && typeof it.type === 'string' && it.type.startsWith('image/'))) return false;
  const strs = ok.filter((it) => it.kind === 'string').map((it) => (typeof it.type === 'string' ? it.type.toLowerCase() : ''));
  if (!strs.includes('text/plain')) return true; // 이미지 복사에 text/html 글이 같이 올 수 있다
  return !strs.includes('text/html') && !strs.includes('text/rtf'); // 파일 관리자에서 이미지 파일을 복사: 파일 이름 글만 같이 온다. html·rtf 가 있으면 문서 앱의 글이다
}

// 이미지 바이트의 머리에서 가로×세로를 읽는다(풀기 전에 큰 이미지를 거르기 위해). PNG 는 IHDR, JPEG 는 SOF 조각을 본다. 모르는 형식이면 null
function imgHeaderPixels(buf) {
  try {
    if (!buf || typeof buf.length !== 'number' || buf.length < 24) return null;
    const u32 = (i) => ((buf[i] * 16777216) + (buf[i + 1] << 16) + (buf[i + 2] << 8) + buf[i + 3]);
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
      if (!(buf[12] === 0x49 && buf[13] === 0x48 && buf[14] === 0x44 && buf[15] === 0x52)) return null;
      return u32(16) * u32(20);
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      for (let n = 0; n < 2000 && i + 9 < buf.length; n++) {
        if (buf[i] !== 0xff) return null;
        const m = buf[i + 1];
        if (m === 0xff) { i += 1; continue; }
        if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
        const len = (buf[i + 2] << 8) + buf[i + 3]; if (len < 2) return null;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ((buf[i + 5] << 8) + buf[i + 6]) * ((buf[i + 7] << 8) + buf[i + 8]);
        if (m === 0xda || m === 0xd9) return null;
        i += 2 + len;
      }
    }
    return null;
  } catch (x) { return null; }
}

const api = {
  MD_INPUT_MAX, MD_BLOCK_MAX, MD_TABLE_COLS, MD_TABLE_ROWS, MD_CODE_LINES, MD_PIECE_MAX, MD_CELLS_MAX, MD_PIECES_MAX, mdParse, SURF_LINES_MAX, SURF_CHARS_MAX,
  SURF_TITLE_MAX, SURF_SUB_MAX, SURF_SECTIONS_MAX, SURF_SECTION_TITLE_MAX, SURF_SECTION_DESC_MAX, SURF_CARDS_MAX, SURF_CARD_TITLE_MAX, SURF_CARD_DESC_MAX,
  SURF_CARD_TAG_MAX, SURF_STATS_MAX, SURF_STAT_LABEL_MAX, SURF_STAT_VALUE_MAX, SURF_STAT_NOTE_MAX, SURF_BARS_MAX, SURF_BAR_TEXT_MAX, SURF_KV_MAX,
  SURF_KV_KEY_MAX, SURF_KV_VALUE_MAX, SURF_NOTES_MAX, SURF_NOTE_TEXT_MAX, SURF_TABLES_MAX, SURF_TABLE_COLS, SURF_TABLE_ROWS, SURF_CELL_MAX, SURF_CHOICE_MIN, SURF_CHOICE_MAX,
  SURF_OPTION_MAX, SURF_OPT_DESC_MAX, SURF_OPT_SRC_MAX, SURF_QUESTION_MAX, SURF_NEXT_MAX, SURF_NEXT_TEXT_MAX, SURF_TEXT_MAX, SURF_GRAPHS_MAX, SURF_PTS_MIN, SURF_PTS_MAX, SURF_UNIT_MAX,
  SURF_NUM_ABS_MAX, SURF_NUMTEXT_MAX, SURF_LABELS_MAX, SURF_RANGE_MAX, SURF_RANGE_GROUPS_MAX, SURF_STRIP_MAX, SURF_STRIP_GROUPS_MAX, SURF_STRIP_SUB_MAX, SURF_STRIP_VALUE_MAX,
  SURF_STRIP_LIST_SUB, SURF_STRIP_LIST_VALUE, SURF_TRENDS, surfStatCols, surfCardCols, SURF_ICONS, surfNum, surfIcon, surfTrend, surfFmt, surfAxis,
  surfFmtShort, surfLabelIdx, surfKvShort, SURF_CHECKS_MAX, SURF_CHECK_ITEM_MAX, SURF_CHECK_BASIS_MAX, SURF_WARN_COND_MAX, SURF_WARN_BOLD_MAX, surfCheckState,
  surfCheckCounts, surfWarnBold, surfTagKind, surfStripsList, surfCardsList, surfChoiceRow, surfOptNote, surfFoldEnd, surfItemCount, surfFoldLen, SURF_KEYS, surfaceParse, kidAskOf, kidAskAt, reportPlainText, sendProjectCmd, sendProjectSecret, SEND_PROJECT_MSG_MAX,
  TALK_MAX_DEFAULT, TALK_USER_MAX, TALK_BLOCKS_MAX, TALK_FILE_MAX, TALK_USER_TOTAL_MAX, talkKey, talkSame, talkCleanText, TALK_ASK_QA_MAX, TALK_ASK_Q_MAX,
  TALK_ASK_A_MAX, talkDropMarks, mdDropMarks, TALK_PREVIEW_MAX, talkPreview, talkSayLines, feedbackLine, FEEDBACK_FILE_MAX, wsTimeLabel, talkParse, READ_REACT_MAX, readReactValid, readReactOf, readDropTasks, transcriptLiveReact, READ_REACT_PICKS, READ_REACT_KEY, READ_REACT_STORE_MAX, readReactLoad, readReactToggle, ACT_TEXT_MAX, ACT_FILE_MAX, ACT_ITEMS_MAX, ACT_SUM_MAX, ACT_MS_MAX,
  ACT_AT_MAX, ACT_ID_RE, ACT_TOOL_RE, actKind, actMcpName, actParse, actAgents, ACT_AGENTS_MAX, TERM_PEEK_DEFAULT, TERM_PEEK_MAX, TERM_PEEK_LINE, termPeek, termMenu, termMenuSig, readSendRoute,
  readSendRouteLock, termPermKind, termTrust, termPick, termPerm, termPermSig, termPermCanPick, termSurvey, actDur, actWindow, actTurnItems, actMergePast, ACT_PAST_FILE_MAX, ACT_PAST_ITEMS_MAX, actSinceQuestion, actLiveBase,
  ACT_LIVE_GRACE_MS, actLiveShow, actLiveItems, actLiveFrom, buildPhase, buildCellPick, buildItemsInfo, buildSigFold, buildHasSurf, buildStage, actHead, actErrCount, revealSeenStep, revealVerdict, revealWavePhase, revealHandoffScroll, revealGridBox, REVEAL_SEEN_MIN_MS, REVEAL_STALE_MS, BUILD_MARKS_MAX, BUILD_COLS, BUILD_ROWS, actSumKind, actSummary, imgGateVerdict, imgSendPlan, imgModeGate, imgModeBase, imgModeCtx, IMG_MODES, ctxParse, ctxView, ctxSizeLabel, ctxTokLabel, SESS_SOURCES,
  SESS_FUTURE_MS, SESS_MTIME_MS, SESS_PRECOMPACT_MAX_MS, SESS_INPUT_SLACK_MS, sessParse, sessAlive, clearedRec, sessBaseInN, sessCtx, SLASH_BLOCK, SLASH_BASE,
  SLASH_NAME_RE, slashDiskOk, slashPluginName, slashSyncedNames, slashInstalledPlugins, slashAllowed, slashFilter, slashTokenAt, slashTokenFill,
  slashEnterAction, slashPathLike, slashSyncedAlias, SLASH_SYNCED_PLUGIN, slashCmdOf, slashPaste, SLASH_DESC_MAX, slashEntryParse, promptBoxSlash, enterLineBreakVerdict, pasteIsImage, imgHeaderPixels,
  READ_MODEL_ALIASES, readModelCmd, READ_MODEL_PENDING_MS, readModelPending, AUTO_COMPACT_PCT, AUTO_COMPACT_REARM_PCT, AUTO_COMPACT_IDLE_MS, autoCompactOn, autoCompactStep, autoCompactDraft, chatClearBlock, anySessionWorking, readModelAskKept, READ_CMD_HOLD_MAX, cmdHoldAdd,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
