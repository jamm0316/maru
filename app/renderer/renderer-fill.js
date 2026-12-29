'use strict';
// @MX:NOTE 렌더러 답변 화면 블록의 채우기 단추(선택지·next)·Project 로 보내기·그래프 부분(renderer-read.js 다음에 실린다)
// @MX:SPEC docs/specs/surface-block.md
  function readTaReplace(text) { // 입력창의 글 전체를 바꾼다. 되돌리기(Cmd+Z) 기록에 남도록 execCommand 로 넣고, 안 되면 값을 바로 쓴다
    readLbFix = ''; // execCommand 가 input 처리기를 바로 부른다: 남아 있던 줄바꿈 고치기 표시가 보내기로 이어지지 않게 먼저 지운다
    readTa.focus(); let done = false;
    try { readTa.select(); done = document.execCommand('insertText', false, text) === true && readTa.value === text; } catch (x) { done = false; }
    if (!done) readTa.value = text;
  }
  function readFillUndo() { // 안내의 「되돌리기」: 바꿔 넣기 전의 글을 되살린다. 보내지 않는다
    if (readNoteKey !== 'fillswap' || readFillPrev === null || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const prev = readFillPrev; readFillPrev = null; readTaReplace(prev);
    readLastFill = ''; readNoteKey = ''; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 「되돌리기」를 눌렀다면 그 Enter 가 보내기로 이어지지 않게 채울 때와 같이 잠깐 막는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
  }
  // @MX:ANCHOR [surf-fill-btn] 단추가 입력창에 글을 채운다(보내지 않는다)
  // @MX:SPEC docs/specs/surface-block.md
  // @MX:WARN 여기서 보내기 IPC 를 부르지 않는다
  // @MX:REASON 부르면 모델이 쓴 글이 사용자 확인 없이 전송된다
  function readSurfFill(btn, text) { // 단추: 입력창에 글을 넣고 포커스만 준다. 보내는 함수와 보내기 IPC 는 부르지 않는다
    if (btn.disabled || btn.dataset.last !== '1' || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const c = Lib.readCleanSend(text); if (!c.ok || c.text !== text) return; // 입력창이 보낼 때와 같은 정리를 한 번 더 거친다. 비거나, 정리한 글이 단추의 글과 다르면 채우지 않는다(보이는 글과 채우는 글이 같아야 한다)
    const plan = Lib.readFillPlan(readTa.value, c.text); if (plan === 'none') return;
    if (plan === 'same') { readTa.focus(); return; } // 이미 같은 글이다: 안내를 덮지 않는다
    const prev = readTa.value; const chained = readNoteKey === 'fillswap' && readFillPrev !== null && prev === readLastFill; const keep = Lib.readFillPrevNext(plan, prev, chained, readFillPrev);
    readTaReplace(c.text); // 글이 있어도 바꿔 넣는다. 첨부는 그대로 둔다. 쓰던 글은 안내의 「되돌리기」와 Cmd+Z 로 되찾는다
    readFillPrev = keep; readLastFill = c.text; readNoteKey = plan === 'swap' ? 'fillswap' : 'fillok'; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 단추를 눌렀다면 그 Enter 의 keyup 이 올 때까지 입력창 Enter 는 보내지 않는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    window.maru.readMark('fill');
  }
  function readOptText(text, note) { // 선택지 글과, 있으면 그 아래 설명·출처(R16). 설명과 출처는 보이기만 한다
    const w = el('span', 'read-sb-t', text); if (!note) return w;
    if (note.desc) w.append(el('span', 'read-opt-d', note.desc));
    if (note.src) w.append(el('span', 'read-opt-s', T('read.surf.optsrc', { src: note.src })));
    return w;
  }
  function readSurfBtn(text, cls, last, note) {
    const b = el('button', 'read-sb ' + cls); b.type = 'button';
    b.dataset.last = last ? '1' : '0'; b.disabled = true; // 켜짐 여부는 readSurfRefresh 가 맞춘다
    if (cls === 'opt') b.append(readOptText(text, note), surfSvgIcon(SURF_FILL_D)); else b.textContent = text; // 선택지: 오른쪽 끝에 "입력창에 채움" 아이콘
    b.addEventListener('click', () => readSurfFill(b, text));
    return b;
  }
  function readSurfRefresh() { // 마지막 답변의 단추만, 입력창이 글을 받을 수 있을 때만 누를 수 있다
    const ok = readCurOn && !readEl.hidden && !readSending && !readSurfHold && readLock() === '';
    for (const b of readList.querySelectorAll('.read-sb')) { const d = !(ok && b.dataset.last === '1'); if (b.disabled !== d) b.disabled = d; }
  }
  const readPrjAuto = new Set(); // Project 로 보내기 글을 저절로 채운 답변(key). 같은 답변을 다시 그려도 다시 채우지 않는다
  // Project 로 보내기(surface-block.md R15): 채울 명령 글을 그대로 보이고, 단추는 입력창에 채우기만 한다. Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다
  function readSurfProject(box, p, last, ctx) {
    // Project 로 보내기(surface-block.md): 채울 명령 글을 그대로 보이고, 단추는 입력창에 채우기만 한다. Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다
    const w = el('div', 'read-surf-ch read-surf-prj'); w.append(el('p', 'read-surf-q', T('read.surf.prj.title', { name: String(p.name) })));
    const r = typeof p.cmd === 'string' && p.cmd ? Lib.sendProjectCmd(String(p.link || ''), String(p.msg || '')) : null;
    if (!r || !r.ok || r.cmd !== p.cmd) { w.append(el('p', 'read-surf-prj-bad', T('read.surf.prj.bad.' + (['secret', 'long', 'link', 'cmd'].includes(p.bad) ? p.bad : 'empty')))); box.append(w); return; }
    w.append(el('code', 'read-surf-prj-c', r.cmd));
    const b = el('button', 'read-sb opt'); b.type = 'button'; b.dataset.last = last ? '1' : '0'; b.disabled = true; // 켜짐 여부는 readSurfRefresh 가 맞춘다
    b.append(el('span', 'read-sb-t', T('read.surf.prj.fill')), surfSvgIcon(SURF_FILL_D)); b.addEventListener('click', () => readSurfFill(b, r.cmd));
    w.append(b, el('p', 'read-surf-next-l', T('read.surf.prj.hint'))); box.append(w);
    // 방금 온 마지막 답변이고 입력창이 비어 있으면 한 번만 저절로 채운다(답변마다 한 번, 3분 안). 아니면 단추로 채운다
    const at = Number(ctx && ctx.ans); const k = ctx && ctx.key ? ctx.key : '';
    if (last && k && !readPrjAuto.has(k) && Number.isFinite(at) && Math.abs(Date.now() / 1000 - at) < 180) {
      setTimeout(() => { if (!b.isConnected || readPrjAuto.has(k) || readTa.value.trim() !== '') return; readSurfRefresh(); readSurfFill(b, r.cmd); if (readTa.value === r.cmd) { if (readPrjAuto.size > 200) readPrjAuto.clear(); readPrjAuto.add(k); } }, 0); // 실제로 채웠을 때만 표시한다: 그 순간 잠겨 있었으면 다음에 그릴 때 다시 해 본다
    }
  }
  // @MX:ANCHOR [surf-place] 가게 카드(place)와 예약한 뒤의 카드(booked)를 그린다
  // @MX:SPEC docs/specs/surface-block.md
  function surfPlace(box, p) {
    const PT = (k) => Lib.placeText(lang, k); const c = el('div', 'read-plc'); const tx = el('div', 'read-plc-x');
    const ic = el('div', 'read-plc-i'); tx.append(el('span', 'read-plc-n', String(p.name)));
    if (p.t === 'booked') {
      const w = Lib.placeWhenText(p, lang); if (!w) return;
      ic.append(el('span', 'read-plc-m', w.mon), el('span', 'read-plc-d', w.day)); tx.append(el('span', 'read-plc-w', w.line));
      if (p.addr) tx.append(el('span', 'read-plc-s', String(p.addr)));
      const ok = el('span', 'read-plc-ok'); ok.append(surfSvgIcon(Lib.PLACE_ICON.done), el('span', '', PT('cal'))); c.append(ic, tx, ok); box.append(c); return;
    }
    ic.setAttribute('aria-hidden', 'true'); ic.append(surfSvgIcon(Lib.PLACE_ICON[Lib.placeCat(p.cat)]));
    const s = el('span', 'read-plc-s'); if (p.addr) s.append(el('span', '', String(p.addr))); if (p.addr && p.tel) s.append(' · '); if (p.tel) s.append(el('span', 'read-plc-tel', String(p.tel)));
    if (p.addr || p.tel) tx.append(s);
    const l = Lib.placeLink(p.url); const note = el('span', 'read-plc-h', !l ? PT('bad') : l.kind === 'find' ? PT('findHint') : ''); note.setAttribute('role', 'status'); note.hidden = !note.textContent; tx.append(note);
    c.append(ic, tx);
    if (l) {
      const b = el('button', 'read-plc-b'); b.type = 'button'; b.title = PT('out'); b.setAttribute('aria-label', PT(l.kind) + ', ' + PT('out'));
      b.append(el('span', '', PT(l.kind)), surfSvgIcon(Lib.PLACE_ICON.out));
      b.addEventListener('click', async () => { let ok = false; try { ok = await window.maru.placeOpen(l.url); } catch (x) { /* 아래에서 알린다 */ } note.textContent = ok ? (l.kind === 'find' ? PT('findHint') : '') : PT('fail'); note.hidden = !note.textContent; });
      c.append(b);
    }
    box.append(c);
  }
  // ---- 그래프(chart 부품). renderer-read.js 의 readSurfPart 가 그릴 때 부른다(실린 뒤에만 불리므로 순서 문제 없음) ----
  function surfChartTable(p) { // 숫자가 아닌 값이 있어 그래프를 그리지 않을 때: 같은 데이터를 이름·값 두 열의 표로
    const cell = (v) => [{ s: 'text', v: String(v) }];
    return readTable({ head: [cell(T('read.surf.col.name')), cell(T('read.surf.col.value'))], align: ['left', 'left'], rows: (Array.isArray(p.rows) ? p.rows : []).map((r) => [cell(Array.isArray(r) ? r[0] : ''), cell(Array.isArray(r) ? r[1] : '')]) });
  }
  // @MX:ANCHOR [surf-chart] line 과 bars 그래프를 SVG 로 그린다
  // @MX:SPEC docs/specs/surface-block.md
  function surfChart(box, p) {
    const w = el('div', 'read-surf-gr');
    const unit = typeof p.unit === 'string' ? p.unit : ''; const title = typeof p.title === 'string' ? p.title : '';
    if (title || unit) { const h = el('p', 'read-surf-tt', title); if (unit) h.append(el('span', 'read-surf-un', (title ? ' · ' : '') + unit)); w.append(h); }
    const pts = Array.isArray(p.points) ? p.points.filter((q) => q && Number.isFinite(q.value)) : [];
    const ax = p.axis && Number.isFinite(p.axis.min) && Number.isFinite(p.axis.max) ? p.axis : null;
    if (p.fallback === true || !ax || pts.length < 2) { w.append(surfChartTable(p)); box.append(w); return; }
    const isBars = p.kind === 'bars'; const n = pts.length;
    const sf = (v) => Lib.surfFmtShort(v, lang); // 눈금·값 글자: 큰 수는 짧게. title 에는 줄이지 않은 값을 넣는다
    const ticks = (Array.isArray(ax.ticks) ? ax.ticks : []).filter((tk) => Number.isFinite(tk));
    const tw = (s) => Array.from(String(s)).reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 12.5 : 7.4), 0); // 12px 글자의 대략적 폭(한글은 넓다)
    let tickW = 0; for (const tk of ticks) tickW = Math.max(tickW, tw(sf(tk)));
    const W = 640; const H = 190; const L = Math.max(56, Math.ceil(tickW) + 14); const R = 12; const Tp = 14; const B = 32; const pw = W - L - R; const ph = H - Tp - B; // 왼쪽 여백은 가장 긴 눈금 글자에 맞춰 넓힌다
    const span = ax.max - ax.min || 1; const yv = (v) => Tp + (ax.max - v) / span * ph;
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (title || T('read.surf.chart')) + (unit ? ' (' + unit + ')' : '') });
    svg.setAttribute('class', 'read-surf-svg');
    for (const tk of ticks) {
      const y = yv(tk);
      svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'g-grid' }), svgEl('text', { x: L - 6, y: y + 4, class: 'g-tick', 'text-anchor': 'end' }, sf(tk)));
    }
    const xs = pts.map((q, k) => (isBars ? L + (k + 0.5) * pw / n : n > 1 ? L + 14 + k * (pw - 28) / (n - 1) : L + pw / 2));
    const y0 = yv(Math.min(Math.max(0, ax.min), ax.max));
    if (isBars) svg.append(svgEl('line', { x1: L, x2: W - R, y1: y0, y2: y0, class: 'g-base' }));
    const labels = (Array.isArray(p.labels) ? p.labels.filter((k) => Number.isInteger(k) && k >= 0 && k < n) : []);
    const gap = labels.length > 1 ? xs[labels[1]] - xs[labels[0]] : pw; const maxCh = Math.max(2, Math.floor(gap / 11));
    const cut = (s) => { const a = Array.from(String(s)); return a.length > maxCh ? a.slice(0, maxCh - 1).join('') + '…' : a.join(''); };
    const tip = (q) => q.name + ': ' + (typeof q.text === 'string' && q.text ? q.text : Lib.surfFmt(q.value)) + (unit ? ' ' + unit : '');
    if (isBars) {
      const bw = Math.min(48, pw / n * 0.62);
      pts.forEach((q, k) => {
        const y = yv(q.value); const top = Math.min(y, y0); const h = Math.max(1, Math.abs(y - y0));
        const r = svgEl('rect', { x: xs[k] - bw / 2, y: top, width: bw, height: h, rx: 2, class: 'g-bar' + (q.value < 0 ? ' neg' : '') }); r.append(svgEl('title', {}, tip(q))); svg.append(r);
        if (n <= 16) svg.append(svgEl('text', { x: xs[k], y: q.value < 0 ? top + h + 12 : top - 4, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value))); // 막대가 16개를 넘으면 값 글자는 없다(title 에는 있다)
      });
    } else {
      svg.append(svgEl('polyline', { points: pts.map((q, k) => xs[k].toFixed(1) + ',' + yv(q.value).toFixed(1)).join(' '), class: 'g-line' }));
      pts.forEach((q, k) => {
        const c = svgEl('circle', { cx: xs[k], cy: yv(q.value), r: 4, class: 'g-dot' }); c.append(svgEl('title', {}, tip(q))); svg.append(c);
        if (n <= 8) svg.append(svgEl('text', { x: xs[k], y: yv(q.value) - 9, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value)));
      });
    }
    for (const k of labels) { // 이름표가 viewBox 를 넘으면 끝점은 끝 맞춤, 첫 이름표는 시작 맞춤
      const txt = cut(pts[k].name); const half = tw(txt) / 2;
      const anchor = xs[k] + half > W ? 'end' : xs[k] - half < 0 ? 'start' : 'middle';
      svg.append(svgEl('text', { x: xs[k], y: H - 10, class: 'g-x', 'text-anchor': anchor }, txt));
    }
    w.append(svg); box.append(w);
  }
