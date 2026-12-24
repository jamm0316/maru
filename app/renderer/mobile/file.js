'use strict';
// @MX:NOTE 폰에서 답 속 파일을 열어 보는 화면(mobile R28): 답의 파일 단추와, 화면을 덮는 보기 창
// @MX:SPEC docs/specs/mobile.md
/* global module */
// 폰은 맥이 답에 붙인 표(토큰)만 낸다. 바깥에서 온 글은 textContent 로만 그리고, html·오피스·PDF 는 격리 틀에만 그린다.
(function () {
const STR = {
  ko: { open: '열기', aria: '{n} 열기', back: '대화로 돌아가기', load: '파일을 여는 중이에요', slow: '맥에서 문서를 바꾸는 중이라 조금 걸려요', fail: '파일을 열지 못했어요. 맥과 이어져 있는지 보고 다시 눌러 주세요.', again: '다시 열기', gone: '파일이 없어요. 지웠거나 다른 곳으로 옮겼을 수 있어요.', cut: '앞부분만 보여요. 전체는 맥에서 볼 수 있어요.', thumb: '첫 쪽만 보여요.', secret: '비밀값이나 개인 기록이 들어 있을 수 있는 파일이라 폰에서는 열지 않아요.', big: '파일이 커서 폰에서 열 수 없어요. 맥에서 볼 수 있어요.', other: '이 종류의 파일은 폰에서 볼 수 없어요. 맥에서 볼 수 있어요.', empty: '빈 파일이에요.', pdfLoad: 'PDF 를 그리는 중이에요', pdfFail: '이 PDF 를 그리지 못했어요.', pdfMore: '{n}쪽까지만 보여요.' },
  en: { open: 'Open', aria: 'Open {n}', back: 'Back to chat', load: 'Opening the file', slow: 'Your Mac is converting the document. This takes a moment', fail: 'Couldn\'t open the file. Check the connection to your Mac and try again.', again: 'Try again', gone: 'The file is gone. It may have been deleted or moved.', cut: 'Only the beginning is shown. See the whole file on your Mac.', thumb: 'Only the first page is shown.', secret: 'This file may hold secrets or private records, so the phone does not open it.', big: 'This file is too big for the phone. You can see it on your Mac.', other: 'The phone can\'t show this kind of file. You can see it on your Mac.', empty: 'This file is empty.', pdfLoad: 'Drawing the PDF', pdfFail: 'Couldn\'t draw this PDF.', pdfMore: 'Only the first {n} pages are shown.' },
};
const tokOk = (t) => typeof t === 'string' && /^[0-9a-f]{24}$/.test(t);
const nameOf = (p) => String(p || '').trim().replace(/:\d+(?:[-:]\d+)?$/, '').split('/').pop() || String(p || '');
function sizeOf(n) { return !(n > 0) ? '' : n < 1024 ? n + 'B' : n < 1048576 ? Math.round(n / 1024) + 'KB' : (n / 1048576).toFixed(1) + 'MB'; }
function make({ el, svg, block, table, call, ws, lang, icon, again }) {
  const T = (k, n) => (STR[lang] || STR.ko)[k].replace('{n}', n === undefined ? '' : String(n));
  let cur = null; // 열려 있는 보기 창 하나: { root, body, sub, ws, path, tok, from, onMsg, retried }
  function close() {
    if (!cur) return; const c = cur; cur = null; if (c.onMsg) window.removeEventListener('message', c.onMsg);
    c.root.remove(); if (c.from && c.from.isConnected) c.from.focus({ preventScroll: true });
  }
  const note = (c, t) => { const d = el('div', 'fv-note', t); d.setAttribute('role', 'status'); c.body.replaceChildren(d); return d; };
  // 격리 틀 하나. 틀이 준비됐다고 알리면 내용을 넘긴다. 그 틀에서 온 말만 듣는다
  function frame(c, src, ready, name, on) {
    if (c.onMsg) window.removeEventListener('message', c.onMsg);
    const f = el('iframe', 'fv-frame'); f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('referrerpolicy', 'no-referrer'); f.title = name;
    const post = (m) => { if (f.contentWindow) f.contentWindow.postMessage(m, '*'); };
    c.onMsg = (e) => { if (e.source !== f.contentWindow || !e.data || typeof e.data !== 'object') return; if (e.data.t === ready) on(post); else if (e.data.t === 'pdf-asset') asset(e.data, post); };
    window.addEventListener('message', c.onMsg); f.src = src; return f;
  }
  async function asset(m, post) { // PDF 의 글꼴 자원: 맥 앱에 실린 것만 이름으로 받는다
    let data = null;
    if ((m.kind === 'cmap' || m.kind === 'font') && typeof m.name === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(m.name)) { try { const r = await fetch('/file/asset/' + m.kind + '/' + m.name); if (r.ok) data = new Uint8Array(await r.arrayBuffer()); } catch { data = null; } }
    post({ t: 'pdf-asset', id: m.id, data });
  }
  function draw(c, r) {
    const out = []; const kind = r.kind; const more = r.cut ? 'cut' : r.thumb ? 'thumb' : ''; if (more) out.push(el('div', 'fv-cut', T(more)));
    c.sub.textContent = [sizeOf(r.size), r.mtime > 0 ? new Date(r.mtime).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''].filter(Boolean).join(' · ');
    c.body.className = 'fv-body';
    if (kind === 'gone') return note(c, T('gone'));
    if (kind === 'md') { const m = el('div', 'm fv-doc'); for (const b of r.blocks) { try { block(m, b); } catch { /* 이 블록만 건너뛴다 */ } } if (!m.childNodes.length) return note(c, T('empty')); for (const n of m.querySelectorAll('.sf-next')) n.remove(); out.push(m); }
    else if (kind === 'text') { if (!r.text) return note(c, T('empty')); out.push(el('pre', 'fv-text', r.text)); }
    else if (kind === 'csv') { if (!r.rows.length) return note(c, T('empty')); const cell = (x) => [{ s: '', v: String(x) }]; const m = el('div', 'm fv-doc'); const wide = Math.max(...r.rows.map((x) => x.length)); m.appendChild(table({ head: Array.from({ length: wide }, (_, k) => cell(r.rows[0][k] === undefined ? '' : r.rows[0][k])), rows: r.rows.slice(1).map((x) => x.map(cell)) }, 300)); out.push(m); }
    else if (kind === 'img') { const im = el('img', 'fv-img'); im.alt = r.name; im.src = r.data; out.push(im); }
    else if (kind === 'html' || kind === 'office') {
      const sheets = Array.isArray(r.sheets) ? r.sheets : [{ name: '', html: r.html }]; if (!sheets.length) return note(c, T('other'));
      c.body.classList.add('fr'); const box = el('div', 'fv-box'); const btns = [];
      const show = (i) => { box.replaceChildren(frame(c, '/file/doc.html', 'doc-ready', r.name, (post) => post({ t: 'doc', html: sheets[i].html }))); btns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i))); };
      if (sheets.length > 1) { const band = el('div', 'fv-tabs'); sheets.forEach((s, i) => { const b = el('button', 'fv-tab', s.name || String(i + 1)); b.onclick = () => show(i); btns.push(b); band.appendChild(b); }); out.push(band); }
      out.push(box); show(0);
    } else if (kind === 'pdf') {
      c.body.classList.add('fr'); const bytes = Uint8Array.from(atob(r.pdf), (x) => x.charCodeAt(0));
      const f = frame(c, '/file/pdf.html', 'pdf-ready', r.name, (post) => post({ t: 'pdf', data: bytes, zoom: 1, labels: { loading: T('pdfLoad'), fail: T('pdfFail'), more: T('pdfMore', '{n}') } }));
      f.classList.add('pdf'); out.push(f);
    } else return note(c, T(r.why === 'secret' ? 'secret' : r.why === 'big' ? 'big' : 'other'));
    c.body.replaceChildren(...out); c.body.scrollTop = 0; return null;
  }
  async function load(c) {
    note(c, T('load')); const slow = setTimeout(() => { if (cur === c) note(c, T('slow')); }, 3000);
    let r = null; try { r = await call('files:read', c.ws, c.tok); } catch { r = null; } finally { clearTimeout(slow); }
    if (cur !== c) return; // 여는 사이에 닫았다
    if (r && r.reason === 'invalid') { // 표가 낡았거나(맥 앱이 다시 켜짐) 파일이 없다: 대화를 새로 읽어 같은 경로의 새 표로 한 번만 다시 연다
      const t = c.retried ? '' : await again(c.ws, c.path).catch(() => ''); if (cur !== c) return;
      if (tokOk(t) && t !== c.tok) { c.tok = t; c.retried = true; load(c); return; }
      note(c, T('gone')); return;
    }
    if (r && r.ok) { draw(c, r); return; }
    const d = note(c, T('fail')); const b = el('button', 'fv-again', T('again')); b.onclick = () => load(c); d.appendChild(b);
  }
  function open(path, tok, from) {
    if (!tokOk(tok) || !ws()) return; close();
    const root = el('div', 'fv'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', nameOf(path));
    const hd = el('div', 'fv-hd'); const bk = el('button', 'fv-back'); bk.setAttribute('aria-label', T('back')); bk.appendChild(svg([['path', { d: 'M15 5l-7 7 7 7' }]])); bk.onclick = close;
    const tt = el('div', 'fv-tt'); const sub = el('small'); tt.append(el('b', '', nameOf(path)), sub); hd.append(bk, tt);
    const body = el('div', 'fv-body'); root.append(hd, body); root.onkeydown = (e) => { if (e.key === 'Escape') close(); };
    document.body.appendChild(root); cur = { root, body, sub, ws: ws(), path, tok, from, onMsg: null, retried: false }; bk.focus({ preventScroll: true }); load(cur);
  }
  // 답 속 파일 한 줄(화면 블록의 이름·경로 값): 이름과 파일 이름을 보이고 누르면 연다
  function row(label, path, tok) {
    const b = el('button', 'fv-row'); const n = nameOf(path); b.setAttribute('aria-label', T('aria', label ? label + ' ' + n : n));
    const ic = el('span', 'fv-ic'); const s = icon(); if (s) ic.appendChild(s); const tx = el('span', 'fv-rt'); tx.append(el('b', '', String(label || n))); if (label) tx.append(el('small', '', n));
    b.append(ic, tx, el('span', 'fv-go', T('open'))); b.onclick = () => open(path, tok, b); return b;
  }
  // 글 속 경로 조각: 파일 이름만 보인다
  function link(path, tok) { const n = nameOf(path); const b = el('button', 'fv-link', n); b.setAttribute('aria-label', T('aria', n)); b.onclick = () => open(path, tok, b); return b; }
  return { tokOk, row, link, open, close };
}
make.nameOf = nameOf; make.STR = STR;
if (typeof module !== 'undefined' && module.exports) module.exports = make;
else globalThis.MaruFile = make;
})();
