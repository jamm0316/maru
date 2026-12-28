'use strict';
// @MX:NOTE 렌더러 파일 미리보기 칸의 폭 끌기·크게 보기·확대·짚기(renderer-side.js 다음에 실린다)
// @MX:SPEC docs/specs/file-preview.md
  // PDF 틀(pdf-frame.js)이 보내는 메시지: 그 틀에서 온 것만 받는다
  window.addEventListener('message', (e) => {
    const pp = prevPdf; if (!pp || !pp.frame.contentWindow || e.source !== pp.frame.contentWindow) return;
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.t === 'pdf-ready') { pp.frame.contentWindow.postMessage({ t: 'pdf', data: pp.bytes, zoom: prevZoom, links: true, labels: { loading: T('prev.pdf.loading'), fail: T('prev.pdf.fail'), more: T('prev.pdf.more', { n: 500 }) } }, '*'); prevPdfSync(); }
    else if (m.t === 'pdf-pick' && prevPinOn && Number.isInteger(m.page) && m.page > 0 && Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.cx) && Number.isFinite(m.cy)) {
      const fr = pp.frame.getBoundingClientRect(); prevPinPick({ page: m.page, x: m.x, y: m.y, text: typeof m.text === 'string' ? m.text : '' }, fr.left + m.cx, fr.top + m.cy);
    } else if (m.t === 'pdf-key' && (m.k === 1 || m.k === -1 || m.k === 0)) prevZoomBy(m.k);
    else if (m.t === 'pdf-link' && typeof m.url === 'string' && navigator.userActivation.isActive) window.maru.filesPdfLink(m.url).catch(() => { /* 열기 실패는 무시 */ }); // 사람이 누른 때만
    else if (m.t === 'pdf-esc' && !modalOpen()) prevEsc();
    else if (m.t === 'pdf-asset' && Number.isInteger(m.id) && (m.kind === 'cmap' || m.kind === 'font') && typeof m.name === 'string') {
      window.maru.filesPdfAsset(m.kind, m.name).then((d) => { if (prevPdf === pp && pp.frame.contentWindow) pp.frame.contentWindow.postMessage({ t: 'pdf-asset', id: m.id, data: d instanceof Uint8Array ? d : null }, '*'); }).catch(() => { /* 프레임이 시간 초과로 넘어간다 */ });
    }
  });
  // ---- 칸 폭 끌기·크게 보기·확대·짚기(file-preview R1~R3) ----
  let prevWNow = 0; // 지금 칸 폭(px). wgPass 가 대화 칼럼을 칸 옆까지만 놓을 때 읽는다
  let prevWUser = null; let prevWRead = false; // 끌어서 정한 폭(px). null 이면 기본 폭. 저장값은 처음 펼 때 colsStore 일 때만 읽는다(시험 화면은 읽지도 쓰지도 않는다)
  let prevZoom = 1; let prevKind = ''; let prevPinOn = false; let prevPins = []; let prevBubPin = null;
  const prevToolsEl = $('prev-tools'); const prevGrip = $('prev-grip'); const prevPinHint = $('prev-pin-hint');
  // 도구 띠가 다루는 종류: 그릴 수 있는 것만(카드·없음·목록은 띠를 숨긴다)
  function prevToolKind(r) {
    if (!prev || prev.list || !r) return '';
    if (r.kind === 'pdf' && r.bytes instanceof Uint8Array) return 'pdf';
    if (r.kind === 'img' && typeof r.data === 'string') return 'img';
    if (r.kind === 'office' || (r.kind === 'html' && !prev.src)) return 'frame';
    if (r.kind === 'md') return 'md'; if (r.kind === 'csv') return 'csv';
    if (r.kind === 'gone' || r.kind === 'card') return '';
    return 'code';
  }
  function prevToolsSync() {
    const on = !!prevKind; prevToolsEl.hidden = !on;
    if (!on) { prevPinMode(false); prevBubClose(true); }
    $('prev-zval').textContent = Lib.prevZoomLabel(prevZoom);
    $('prev-zout').disabled = prevZoom <= Lib.PREV_ZOOM_STEPS[0] + 0.001; $('prev-zin').disabled = prevZoom >= Lib.PREV_ZOOM_STEPS[Lib.PREV_ZOOM_STEPS.length - 1] - 0.001;
    const big = colsEl.classList.contains('prev-big'); const bb = $('prev-big'); bb.textContent = T(big ? 'prev.big.off' : 'prev.big'); bb.setAttribute('aria-pressed', String(big));
    const pb = $('prev-pin'); pb.setAttribute('aria-pressed', String(prevPinOn)); pb.title = T('prev.pin.tip');
    prevPinHint.hidden = !prevPinOn; prevPinHint.textContent = prevPinOn ? T('prev.pin.hint') : '';
    prevGrip.title = T('prev.grip.tip');
  }
  // 확대를 감싸는 칸: md·표·코드는 CSS zoom(글이 다시 흐른다), 그림은 폭을 배율만큼
  function prevZw(child, kind) { const w = el('div', 'prev-zw'); w.dataset.k = kind; w.append(child); return w; }
  // html·오피스 틀: 짚기 때만 위에 덮개를 깔아 누른 자리를 받는다(틀 안은 스크립트가 없어 들여다볼 수 없다)
  function prevFrameBox(f) { const b = el('div', 'prev-fbox'); const c = el('div', 'prev-fcover'); b.append(f, c); return b; }
  function prevApplyZoom() {
    const z = prevZoom;
    for (const w of prevBody.querySelectorAll('.prev-zw')) {
      if (w.dataset.k === 'img') { w.style.width = z === 1 ? '' : (z * 100) + '%'; const im = w.querySelector('.prev-img'); if (im) { im.classList.toggle('zoomed', z !== 1); im.style.width = z === 1 ? '' : '100%'; } }
      else w.style.zoom = z === 1 ? '' : String(z);
      for (const m of w.querySelectorAll('.prev-pinm')) m.style.zoom = w.dataset.k === 'img' || z === 1 ? '' : String(1 / z); // 표지는 배율과 상관없이 같은 크기
    }
    for (const f of prevBody.querySelectorAll('.prev-fbox>.prev-frame')) f.style.zoom = z === 1 ? '' : String(z);
    if (prevPdf && prevPdf.frame.contentWindow) prevPdf.frame.contentWindow.postMessage({ t: 'pdf-zoom', z }, '*');
  }
  function prevZoomBy(dir) {
    if (!prevKind) return; const nz = Lib.prevZoomStep(prevZoom, dir); if (nz === prevZoom) { prevToolsSync(); return; }
    const sh = prevBody.scrollHeight; const ratio = sh > 0 ? prevBody.scrollTop / sh : 0; // 보던 자리를 비율로 지킨다
    prevZoom = nz; prevApplyZoom(); prevPinsPlace(); prevToolsSync(); prevBody.scrollTop = Math.round(ratio * prevBody.scrollHeight);
  }
  function prevZoomKey(e) { // ⌘+ / ⌘- / ⌘0 (Ctrl 도 받는다). 아니면 null
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
    if (e.key === '+' || e.key === '=') return 1; if (e.key === '-' || e.key === '_') return -1; if (e.key === '0') return 0;
    return null;
  }
  $('prev-zin').addEventListener('click', () => prevZoomBy(1));
  $('prev-zout').addEventListener('click', () => prevZoomBy(-1));
  $('prev-zval').addEventListener('click', () => prevZoomBy(0));
  let prevWheelAt = 0;
  prevBody.addEventListener('wheel', (e) => { // 트랙패드 오므리기·⌘스크롤: 단계 하나씩(짧게 여러 번 오는 것은 모은다)
    if (!(e.ctrlKey || e.metaKey) || !prevKind) return; e.preventDefault();
    const now = Date.now(); if (now - prevWheelAt < 90 || Math.abs(e.deltaY) < 1) return; prevWheelAt = now; prevZoomBy(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  // 크게 보기: 칸이 무대 전체(양옆 16px 여백)를 덮는다. 끌어서 정한 폭은 그대로 두었다가 되돌릴 때 쓴다
  function prevBigSet(on, quiet) { colsEl.classList.toggle('prev-big', !!on); if (!quiet) { layoutPrev(); prevToolsSync(); } }
  $('prev-big').addEventListener('click', () => { prevBigSet(!colsEl.classList.contains('prev-big')); });
  // 폭 끌기: 칸의 안쪽 가장자리(대화 칼럼 쪽). 두 번 누르면 기본 폭. 방향키로 24px 씩
  let prevDragW = null;
  function prevWSet(w, save) {
    const c = Lib.prevWClamp(w, colsEl.getBoundingClientRect().width); if (c === null) return;
    if (c === prevWNow && !(prevDragW && prevDragW.moved)) return; // 폭이 그대로면 저장값을 덮지 않는다(좁은 창에서 누르기만 해도 넓은 창의 폭을 잃지 않게)
    if (prevDragW) { prevDragW.moved = true; colDragging = true; } // 끄는 동안 터미널 맞춤을 묶는다(doFit)
    prevWUser = c; prevWNow = c; colsEl.style.setProperty('--prev-w', c + 'px');
    if (save) { if (colsStore) { try { localStorage.setItem(Lib.PREV_W_KEY, String(c)); } catch (x) { /* 무시 */ } } layoutPrev(); }
  }
  const prevGripSign = () => (colsEl.classList.contains('prev-left') ? 1 : -1); // 오른쪽에 붙은 칸은 왼쪽으로 끌면 넓어진다
  prevGrip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || colsEl.classList.contains('prev-big')) return; e.preventDefault();
    prevDragW = { x: e.clientX, w: prevEl.getBoundingClientRect().width, id: e.pointerId };
    try { prevGrip.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
    prevGrip.classList.add('drag'); document.body.classList.add('prev-dragging');
  });
  let prevDragRaf = 0;
  prevGrip.addEventListener('pointermove', (e) => {
    if (!prevDragW || e.pointerId !== prevDragW.id) return; prevWSet(prevDragW.w + prevGripSign() * (e.clientX - prevDragW.x), false);
    if (!prevDragRaf) prevDragRaf = requestAnimationFrame(() => { prevDragRaf = 0; if (!prevEl.hidden) { wgPass(); prevPinsPlace(); } });
  });
  const prevGripEnd = (e) => { if (!prevDragW || (e && e.pointerId !== prevDragW.id)) return; if (prevDragW.moved) prevWSet(prevWUser, true); prevDragW = null; colDragging = false; prevGrip.classList.remove('drag'); document.body.classList.remove('prev-dragging'); doFit(); };
  prevGrip.addEventListener('pointerup', prevGripEnd); prevGrip.addEventListener('pointercancel', prevGripEnd);
  prevGrip.addEventListener('dblclick', () => { prevWUser = null; if (colsStore) { try { localStorage.removeItem(Lib.PREV_W_KEY); } catch (x) { /* 무시 */ } } layoutPrev(); });
  prevGrip.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation();
    prevWSet(prevEl.getBoundingClientRect().width + prevGripSign() * (e.key === 'ArrowLeft' ? -24 : 24), true);
  });
  // 짚기: 켜고 문서를 누르면 번호 표지가 생기고 말풍선에 고칠 내용을 적는다. 보내면 위치·그 자리 글을 인용으로 붙여 읽기 화면의 보내기 길로 보낸다
  function prevPinMode(on) {
    prevPinOn = !!on && !!prevKind; prevBody.classList.toggle('pinning', prevPinOn);
    if (prevPdf && prevPdf.frame.contentWindow) prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pinmode', on: prevPinOn }, '*');
    if (!prevPinOn) prevBubClose(true);
    if (prevToolsEl) { const pb = $('prev-pin'); pb.setAttribute('aria-pressed', String(prevPinOn)); prevPinHint.hidden = !prevPinOn; prevPinHint.textContent = prevPinOn ? T('prev.pin.hint') : ''; }
  }
  $('prev-pin').addEventListener('click', () => prevPinMode(!prevPinOn));
  function prevPinsReset() { prevBubClose(true); prevPins = []; }
  function prevPdfSync() { if (prevPdf && prevPdf.frame.contentWindow) { prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pins', pins: prevPins.map((p) => ({ n: p.n, page: p.page, x: p.x, y: p.y, sent: !!p.sent })) }, '*'); prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pinmode', on: prevPinOn }, '*'); } }
  function prevPinsDraw() { // DOM 종류(md·표·코드·그림)와 html 덮개의 표지를 다시 그린다. PDF 는 틀이 그린다
    for (const m of prevBody.querySelectorAll('.prev-pinm')) m.remove();
    const host = prevBody.querySelector('.prev-zw') || prevBody.querySelector('.prev-fcover');
    if (host) for (const p of prevPins) {
      if (p.page) continue;
      const m = el('span', 'prev-pinm' + (p.sent ? ' sent' : ''), String(p.n)); m.style.left = (p.x * 100) + '%'; m.style.top = (p.y * 100) + '%'; m._pin = p;
      m.setAttribute('role', 'img'); m.setAttribute('aria-label', T('prev.pin.aria', { n: p.n })); host.append(m);
    }
    prevApplyZoom(); prevPinsPlace(); prevPdfSync();
  }
  // 글이 다시 흐르는 종류(md·표·코드)의 표지는 짚은 요소에 붙여 둔다: 확대·폭 바꾸기 뒤에도 그 문단·칸·줄을 가리킨다
  function prevPinsPlace() {
    for (const m of prevBody.querySelectorAll('.prev-zw>.prev-pinm')) {
      const p = m._pin; const zw = m.parentElement; if (!p || !p.anchor || !p.anchor.isConnected || !zw.contains(p.anchor)) continue;
      const z = zw.dataset.k === 'img' ? 1 : prevZoom; const zr = zw.getBoundingClientRect(); const ar = p.anchor.getBoundingClientRect();
      m.style.left = ((ar.left - zr.left + p.ax * ar.width) / z) + 'px'; m.style.top = ((ar.top - zr.top + p.ay * ar.height) / z) + 'px';
    }
  }
  // DOM 종류에서 누른 자리의 글: md 는 그 문단, 코드는 그 줄(줄 번호), 표는 그 칸(행 번호·열 이름)
  function prevPickDom(e, zw) {
    const r = zw.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return null;
    const pin = { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)), text: '' };
    const k = zw.dataset.k; const t = e.target && e.target.nodeType === 1 ? e.target : null;
    const anchorAt = (a) => { const ar = a.getBoundingClientRect(); if (ar.width > 0 && ar.height > 0) { pin.anchor = a; pin.ax = Math.max(0, Math.min(1, (e.clientX - ar.left) / ar.width)); pin.ay = Math.max(0, Math.min(1, (e.clientY - ar.top) / ar.height)); } };
    if (k === 'md' && t) { const b = t.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, dt, dd, pre'); if (b && zw.contains(b)) { pin.text = b.textContent || ''; anchorAt(b); } }
    else if (k === 'csv' && t) {
      const c = t.closest('td, th'); const tr = c && c.closest('tr');
      if (c && tr && zw.contains(c)) {
        pin.text = c.textContent || ''; anchorAt(c); const ci = [...tr.children].indexOf(c); const head = zw.querySelector('thead tr');
        if (head && head.children[ci] && c.tagName === 'TD') pin.col = head.children[ci].textContent || '';
        const body = tr.parentElement; if (body && body.tagName === 'TBODY') pin.row = [...body.children].indexOf(tr) + 1;
      }
    } else if (k === 'code') {
      const pre = zw.querySelector('pre'); const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (pre && cr && pre.contains(cr.startContainer)) {
        let off = 0; const tw = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); let n = tw.nextNode();
        while (n && n !== cr.startContainer) { off += n.nodeValue.length; n = tw.nextNode(); }
        off += cr.startOffset; const all = pre.textContent || ''; const before = all.slice(0, off);
        pin.line = before.split('\n').length; const st = before.lastIndexOf('\n') + 1; const en = all.indexOf('\n', off);
        pin.text = all.slice(st, en < 0 ? all.length : en); anchorAt(pre);
      }
    }
    return pin;
  }
  prevBody.addEventListener('click', (e) => {
    if (!prevPinOn || !prev) return;
    const cover = e.target && e.target.closest ? e.target.closest('.prev-fcover') : null;
    if (cover) { const r = cover.getBoundingClientRect(); if (r.width > 0 && r.height > 0) prevPinPick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, view: true, text: '' }, e.clientX, e.clientY); e.preventDefault(); return; }
    const zw = e.target && e.target.closest ? e.target.closest('.prev-zw') : null; if (!zw || !prevBody.contains(zw)) return;
    e.preventDefault(); e.stopPropagation(); const pin = prevPickDom(e, zw); if (pin) prevPinPick(pin, e.clientX, e.clientY);
  }, true);
  // 말풍선(칸 안에 떠 있다)
  const prevBub = el('div', 'prev-bub'); prevBub.hidden = true; prevBub.setAttribute('role', 'dialog');
  const prevBubH = el('div', 'prev-bub-h'); const prevBubN = el('span', 'prev-bub-n'); const prevBubT = el('span', 'min0'); prevBubH.append(prevBubN, prevBubT);
  const prevBubQ = el('p', 'prev-bub-q'); const prevBubTa = el('textarea', 'prev-bub-ta'); prevBubTa.rows = 3;
  const prevBubB = el('div', 'prev-bub-b'); const prevBubX = el('button', 'btn ghost read-x'); prevBubX.type = 'button'; const prevBubS = el('button', 'btn primary read-x'); prevBubS.type = 'button';
  prevBubB.append(prevBubX, prevBubS); prevBub.append(prevBubH, prevBubQ, prevBubTa, prevBubB); prevEl.append(prevBub);
  function prevPinWhere(p) { // 말풍선 머리의 짧은 위치
    const bits = [];
    if (p.page) bits.push(T('prev.pin.q.page', { n: p.page })); if (p.line) bits.push(T('prev.pin.q.line', { n: p.line })); if (p.row) bits.push(T('prev.pin.q.row', { n: p.row }));
    if (!bits.length) bits.push(T('prev.pin.q.pos', { x: Math.round(p.x * 100), y: Math.round(p.y * 100) }));
    return bits.join(' · ');
  }
  function prevPinPick(pin, cx, cy) {
    if (!prev || !prevKind) return;
    if (prevBubPin && !prevBubPin.sent) { const old = prevBubPin; prevPins = prevPins.filter((p) => p !== old); } // 아직 보내지 않은 표지는 새 자리로 옮긴다
    const p = { n: prevPins.length + 1, x: Math.max(0, Math.min(1, pin.x)), y: Math.max(0, Math.min(1, pin.y)), page: pin.page || 0, line: pin.line || 0, row: pin.row || 0, col: pin.col || '', view: !!pin.view, text: Lib.prevPinText(pin.text || ''), sent: false, anchor: pin.anchor || null, ax: pin.ax || 0, ay: pin.ay || 0 };
    p.noPos = !!p.anchor && (!!p.text || !!p.line); // 글이 다시 흐르는 종류는 쪽 안 비율이 배율·폭에 따라 바뀌므로 인용에 넣지 않는다(글·줄·칸으로 가리킨다)
    prevPins.push(p); prevBubPin = p; prevPinsDraw();
    prevBubN.textContent = String(p.n); prevBubT.textContent = prevPinWhere(p);
    prevBubQ.textContent = p.text; prevBubQ.hidden = !p.text;
    prevBubTa.placeholder = T('prev.pin.ph'); prevBubX.textContent = T('prev.pin.cancel'); prevBubS.textContent = T('prev.pin.send'); prevBub.setAttribute('aria-label', T('prev.pin.aria', { n: p.n }));
    const keep = prevBub.hidden ? '' : prevBubTa.value; prevBubTa.value = keep; prevBub.hidden = false;
    const wr = prevEl.getBoundingClientRect(); const bw = prevBub.offsetWidth || 280; const bh = prevBub.offsetHeight || 170;
    let left = cx - wr.left - 18; left = Math.max(12, Math.min(left, wr.width - bw - 12));
    let top = cy - wr.top + 14; if (top + bh > wr.height - 12) top = Math.max(12, cy - wr.top - bh - 30);
    prevBub.style.left = Math.round(left) + 'px'; prevBub.style.top = Math.round(top) + 'px';
    try { prevBubTa.focus(); } catch (x) { /* 무시 */ }
  }
  function prevBubClose(drop) {
    if (drop && prevBubPin && !prevBubPin.sent) { const gone = prevBubPin; prevPins = prevPins.filter((p) => p !== gone); prevBubPin = null; prevPinsDraw(); }
    prevBubPin = null;
    if (prevBub) {
      const had = prevBub.contains(document.activeElement); prevBub.hidden = true; prevBubTa.value = '';
      if (had && !prevEl.hidden) { try { (prevPinOn ? $('prev-pin') : prevBody).focus({ preventScroll: true }); } catch (x) { /* 무시 */ } } // 초점을 칸 안에 둔다: 그래야 이어서 Esc·⌘+/− 가 듣는다
    }
  }
  // @MX:ANCHOR [ui-prev-pin] 짚은 곳을 답글 인용과 함께 보내기 길로 보낸다
  // @MX:SPEC docs/specs/file-preview.md
  // @MX:WARN pty 에 직접 쓰지 않는다. 입력창 인용 줄(readReplyPick)과 보통 보내기(readSendNow)만 쓴다
  // @MX:REASON 보내기 규칙(readCanSend*)·작업 중 대기열·명령 막기를 그대로 거쳐야 한다
  async function prevPinSend() {
    const p = prevBubPin; const ask = prevBubTa.value.trim(); if (!p || !prev) return;
    if (ask === '') { try { prevBubTa.focus(); } catch (x) { /* 무시 */ } return; }
    if (prev.ws !== activeId || !readCurId || readCurId !== activeId || readEl.hidden) { readDropNote(T('prev.pin.no')); return; }
    if (readSending) { readDropNote(T('prev.pin.no')); return; } // 앞 글을 보내는 중이면 말풍선을 그대로 둔다(작업 중 보내기·대기열은 readSendNow 가 정한다)
    const r = prev.r || {};
    const quote = Lib.prevPinQuote(Object.assign({}, p, { name: r.name, dir: r.dir }, p.noPos ? { x: NaN, y: NaN } : {}), { head: T('prev.pin.q.head'), file: T('prev.pin.q.file'), where: T('prev.pin.q.where'), page: T('prev.pin.q.page'), line: T('prev.pin.q.line'), row: T('prev.pin.q.row'), col: T('prev.pin.q.col'), pos: T('prev.pin.q.pos'), view: T('prev.pin.q.view'), text: T('prev.pin.q.text') });
    const draft = readTa.value; const had = readReplies.get(readCurId) || null;
    const empty = draft.trim() === '' && readAtts.length === 0 && readPasteCards().length === 0 && !had && !/^\s*\//.test(ask);
    readReplyPick(had ? had.text + '\n\n' + quote : quote); // 이미 고른 답글 인용이 있으면 지우지 않고 뒤에 잇는다
    readTa.value = draft.trim() === '' ? ask : draft.replace(/\s+$/, '') + '\n' + ask; readTa.dispatchEvent(new Event('input', { bubbles: true }));
    prevBubPin = null; prevBub.hidden = true; prevBubTa.value = '';
    if (!empty) { p.sent = true; prevPinsDraw(); readDropNote(T('prev.pin.put')); return; } // 쓰던 글·인용·첨부가 있으면 보내지 않고 합쳐 둔다(사용자가 보낸다)
    await readSendNow();
    p.sent = true; prevPinsDraw(); // 보내기가 막혀도 글은 입력창에 남는다(표지는 「입력창으로 넘김」으로 흐리게 둔다)
  }
  prevBubS.addEventListener('click', prevPinSend);
  prevBubX.addEventListener('click', () => prevBubClose(true));
  prevBubTa.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); prevPinSend(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); prevBubClose(true); }
  });
  function prevEsc() { // Esc: 말풍선 → 짚기 → 크게 보기 → 칸 닫기 순으로 하나씩 물러난다
    if (!prevBub.hidden) { prevBubClose(true); return; }
    if (prevPinOn) { prevPinMode(false); return; }
    if (colsEl.classList.contains('prev-big')) { prevBigSet(false); return; }
    prevClose();
  }
