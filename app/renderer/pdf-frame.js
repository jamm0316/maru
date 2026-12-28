'use strict';
// @MX:NOTE PDF 격리 프레임: 부모가 보낸 바이트를 pdf.js 로 쪽마다 그리고, 그 위에 고를 수 있는 글자 층과 링크를 얹는다
// @MX:SPEC docs/specs/app-shell.md
// 프레임은 sandbox="allow-scripts"(불투명 출처)이다. 작업자(worker)·fetch 없이 그린다: 작업자 코드는 같은 문서에 실어(globalThis.pdfjsWorker) 가짜 작업자로 돌리고,
// CMap·표준 글꼴은 부모에게 이름만 물어 받는다(부모는 main 의 고정 폴더에서 이름을 확인해 읽는다). 부모에게 보내는 것은 높이가 아니라 요청과 상태, 누른 링크 주소뿐이다(링크는 부모와 main 이 다시 확인해 연다).
(function () {
  const lib = globalThis.pdfjsLib;
  const msg = document.getElementById('msg'); const pagesEl = document.getElementById('pages');
  const MAX_PAGES = 500; const maxPx = () => (linksOn ? 32e6 : 16e6); // 한 쪽 캔버스 화소 상한: 맥은 확대해도 흐려지지 않게 넉넉히, 폰은 iOS 캔버스 한도(약 1,678만) 안. 화면에서 먼 쪽의 캔버스는 지운다
  let seq = 0; const pend = new Map(); let gen = 0; let doc = null; let io = null;
  let zoom = 1; let linksOn = false; const near = new Map(); // 화면 가까이 있는 쪽: 틀 -> 지금 그리는 일
  let pins = []; let pinOn = false; const texts = new Map(); // 확대 배율, 부모가 준 짚은 자리, 짚기 켜짐, 쪽마다 글 조각(짚을 때만 읽는다)
  const say = (t) => { msg.textContent = t || ''; msg.hidden = !t; };
  function ask(kind, name) {
    return new Promise((resolve, reject) => {
      const id = ++seq; pend.set(id, { resolve, reject });
      parent.postMessage({ t: 'pdf-asset', id, kind, name }, '*');
      setTimeout(() => { if (pend.has(id)) { pend.delete(id); reject(new Error('timeout')); } }, 15000);
    });
  }
  class BinaryDataFactory { // pdf.js 가 CMap·표준 글꼴을 달라고 할 때: 이름만 부모에게 묻는다
    constructor() { /* 주소를 쓰지 않는다 */ }
    async fetch({ kind, filename }) {
      if (kind !== 'cMapUrl' && kind !== 'standardFontDataUrl') throw new Error('no ' + kind);
      const d = await ask(kind === 'cMapUrl' ? 'cmap' : 'font', String(filename));
      if (!(d instanceof Uint8Array)) throw new Error('no data');
      return d;
    }
  }
  // 쪽 틀의 폭에 글자 층의 배율을 맞춘다(--total-scale-factor: PDF 단위 1 이 화면 몇 px 인지)
  function fit(box, bw) { const w = Number(box.dataset.w); if (w > 0) box.style.setProperty('--total-scale-factor', String((bw || box.getBoundingClientRect().width) / w * Number(box.dataset.u || 1))); }
  // 지금 폭과 화면 배율의 실제 화소로 그린다. 새 그림이 다 되면 옛 그림과 바꾼다(다시 그리는 동안 비지 않는다)
  async function drawPage(box, my) {
    const old = near.get(box); if (old && old.task) old.task.cancel();
    const job = { task: null }; near.set(box, job); const stale = () => my !== gen || near.get(box) !== job;
    const page = await doc.getPage(Number(box.dataset.n)); if (stale()) return;
    const v1 = page.getViewport({ scale: 1 }); box.style.aspectRatio = v1.width + ' / ' + v1.height;
    box.dataset.w = String(v1.width); box.dataset.u = String(page.userUnit || 1); fit(box);
    const w = box.getBoundingClientRect().width || 600;
    const scale = Math.min((w / v1.width) * (window.devicePixelRatio || 1), Math.sqrt(maxPx() / (v1.width * v1.height)));
    const vp = page.getViewport({ scale }); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
    job.task = page.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: vp });
    try { await job.task.promise; } finally { job.task = null; }
    if (stale()) return;
    for (const o of box.querySelectorAll('canvas')) o.remove(); box.prepend(c);
    if (box.dataset.layer) return; box.dataset.layer = '1'; // 글자 층과 링크는 한 번만 만든다. 배율이 바뀌면 fit 이 맞춘다
    await Promise.all([textLayer(page, box, my), linkLayer(page, box, v1, my)]);
  }
  // 고르고 복사할 수 있는 투명한 글자 층
  async function textLayer(page, box, my) {
    const d = document.createElement('div'); d.className = 'textLayer';
    const w = box.getBoundingClientRect().width || 600; const vw = page.getViewport({ scale: 1 }).width;
    try { await new lib.TextLayer({ textContentSource: await page.getTextContent(), container: d, viewport: page.getViewport({ scale: w / vw }) }).render(); } catch (x) { return; } // 글자 층이 없어도 그림은 보인다
    if (my !== gen) return;
    const end = document.createElement('div'); end.className = 'endOfContent'; d.append(end);
    d.addEventListener('mousedown', () => d.classList.add('selecting')); box.append(d);
  }
  // 링크: 바깥 주소는 부모에게 알리고(부모가 열 수 있다고 한 때만), 문서 안 링크는 그 쪽으로 간다
  async function linkLayer(page, box, v1, my) {
    let list; try { list = await page.getAnnotations({ intent: 'display' }); } catch (x) { return; }
    if (my !== gen) return;
    for (const a of list.slice(0, 1000)) {
      const url = linksOn && typeof a.url === 'string' ? a.url : ''; if (a.subtype !== 'Link' || !a.rect || a.rect.length !== 4 || !(url || a.dest)) continue;
      const q = [...v1.convertToViewportPoint(a.rect[0], a.rect[1]), ...v1.convertToViewportPoint(a.rect[2], a.rect[3])]; const x = Math.min(q[0], q[2]); const y = Math.min(q[1], q[3]);
      const e = document.createElement('a'); e.className = 'lk'; e.tabIndex = 0; e.setAttribute('role', 'link'); if (url) e.title = url; e.setAttribute('aria-label', url || String(a.contentsObj && a.contentsObj.str || a.dest));
      e.style.left = (x / v1.width * 100) + '%'; e.style.top = (y / v1.height * 100) + '%'; e.style.width = (Math.abs(q[2] - q[0]) / v1.width * 100) + '%'; e.style.height = (Math.abs(q[3] - q[1]) / v1.height * 100) + '%';
      const go = () => { if (pinOn) return; if (url) parent.postMessage({ t: 'pdf-link', url }, '*'); else goDest(a.dest).catch(() => { /* 없는 자리는 무시 */ }); };
      e.addEventListener('click', go); e.addEventListener('keydown', (k) => { if (k.key === 'Enter' && !k.isComposing) { k.preventDefault(); go(); } });
      box.append(e);
    }
  }
  async function goDest(dest) {
    const my = gen; const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest; if (!Array.isArray(d) || my !== gen) return;
    const i = Number.isInteger(d[0]) ? d[0] : await doc.getPageIndex(d[0]); const page = await doc.getPage(i + 1); if (my !== gen) return;
    const b = pagesEl.querySelector('.pg[data-n="' + (i + 1) + '"]'); if (!b) return;
    const vp = page.getViewport({ scale: 1 }); const y = d[1] && d[1].name === 'XYZ' && Number.isFinite(d[3]) ? vp.convertToViewportPoint(0, d[3])[1] / vp.height : 0;
    const r = b.getBoundingClientRect(); window.scrollBy(0, r.top + Math.max(0, Math.min(1, y)) * r.height);
  }
  async function render(data, labels) {
    const my = ++gen; texts.clear(); near.clear(); prevRange = null; pagesEl.replaceChildren(); if (io) io.disconnect(); if (doc) { try { doc.destroy(); } catch (x) { /* 무시 */ } doc = null; }
    say(labels.loading);
    try {
      const task = lib.getDocument({ data, BinaryDataFactory, cMapUrl: 'maru-mm://pdf/cmaps/', cMapPacked: true, standardFontDataUrl: 'maru-mm://pdf/standard_fonts/', useWorkerFetch: false, useWasm: false, isEvalSupported: false, enableXfa: false, disableWorkerRendering: true, disableFontFace: false, verbosity: 0 });
      const d = await task.promise; if (my !== gen) { d.destroy(); return; }
      doc = d; const n = Math.min(d.numPages, MAX_PAGES); say(d.numPages > MAX_PAGES ? labels.more.replace('{n}', String(MAX_PAGES)) : '');
      io = new IntersectionObserver((ents) => {
        for (const e of ents) {
          const b = e.target;
          if (e.isIntersecting) { if (!near.has(b)) drawPage(b, my).catch(() => { /* 그 쪽만 비운다 */ }); }
          else if (near.has(b)) { const j = near.get(b); near.delete(b); if (j.task) j.task.cancel(); for (const o of b.querySelectorAll('canvas')) o.remove(); } // 멀어진 쪽은 그림만 지운다(메모리)
        }
      }, { root: document, rootMargin: '800px 0px' });
      // 틀 크기는 첫 쪽 비율로 어림하고(쪽마다 미리 읽지 않는다), 그 쪽을 그릴 때 실제 비율로 고친다
      const v1 = (await d.getPage(1)).getViewport({ scale: 1 }); if (my !== gen) return;
      for (let i = 1; i <= n; i++) {
        const box = document.createElement('div'); box.className = 'pg'; box.dataset.n = String(i); box.style.width = (zoom * 100) + '%';
        box.style.aspectRatio = v1.width + ' / ' + v1.height; pagesEl.append(box); io.observe(box);
      }
      drawPins(); parent.postMessage({ t: 'pdf-ok', pages: d.numPages }, '*');
    } catch (x) { if (my === gen) { say(labels.fail); parent.postMessage({ t: 'pdf-fail' }, '*'); } }
  }
  window.addEventListener('message', (e) => {
    if (e.source !== parent) return; const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.t === 'pdf-asset') { const p = pend.get(m.id); if (p) { pend.delete(m.id); if (m.data instanceof Uint8Array) p.resolve(m.data); else p.reject(new Error('no')); } return; }
    if (m.t === 'pdf-zoom' && Number.isFinite(m.z) && m.z >= 0.5 && m.z <= 3) { setZoom(m.z); return; }
    if (m.t === 'pdf-pins' && Array.isArray(m.pins)) { pins = m.pins.filter((p) => p && Number.isInteger(p.n) && Number.isInteger(p.page) && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 200); drawPins(); return; }
    if (m.t === 'pdf-pinmode') { pinOn = m.on === true; document.body.classList.toggle('pinning', pinOn); return; }
    if (m.t === 'pdf' && m.data instanceof Uint8Array) {
      if (Number.isFinite(m.zoom) && m.zoom >= 0.5 && m.zoom <= 3) zoom = m.zoom;
      linksOn = m.links === true;
      const lb = m.labels && typeof m.labels === 'object' ? m.labels : {};
      render(m.data, { loading: String(lb.loading || ''), fail: String(lb.fail || ''), more: String(lb.more || '') });
    }
  });
  // 확대: 쪽 틀의 폭을 배율만큼 넓히고 가까운 쪽을 새 배율로 다시 그린다. 보던 자리는 비율로 지킨다
  const se = document.scrollingElement || document.documentElement; let seenY = 0; let seenW = 0; let timer = 0;
  const keepY = () => { seenY = se.scrollHeight > 0 ? se.scrollTop / se.scrollHeight : 0; };
  window.addEventListener('scroll', () => { if (se.clientWidth === seenW) keepY(); }, { passive: true });
  function setZoom(z) {
    if (z === zoom) return; keepY(); const y = seenY; zoom = z;
    for (const b of pagesEl.querySelectorAll('.pg')) b.style.width = (zoom * 100) + '%';
    refit(y); if (zoom > 1) se.scrollLeft = Math.max(0, (se.scrollWidth - se.clientWidth) / 2);
    redraw();
  }
  function refit(y) { const b0 = pagesEl.firstElementChild; const w = b0 ? b0.getBoundingClientRect().width : 0; for (const b of near.keys()) fit(b, w); // 쪽 폭은 모두 같다. 먼 쪽은 다시 가까워져 그릴 때 맞춘다
    se.scrollTop = Math.round(y * se.scrollHeight); }
  function redraw() { clearTimeout(timer); timer = 0; if (doc) for (const b of [...near.keys()]) drawPage(b, gen).catch(() => { /* 옛 그림을 둔다 */ }); }
  // 칸 폭(끌기·크게 보기·창 크기)이나 화면 배율(앱 글자 크기 ui-theme R12, 다른 모니터)이 바뀌면 다시 그린다. 안 그리면 작은 그림이 늘어나 흐려진다.
  // 끄는 동안에는 늘려 보이다가 멈추면 한 번 그린다
  let dpr = window.devicePixelRatio;
  function resized() {
    const w = se.clientWidth; if (w === seenW && window.devicePixelRatio === dpr) return; dpr = window.devicePixelRatio;
    if (w !== seenW) { const y = seenY; seenW = w; refit(y); }
    clearTimeout(timer); timer = setTimeout(redraw, 150);
  }
  window.addEventListener('resize', resized); new ResizeObserver(resized).observe(document.documentElement);
  // 글자 고르기: 글자 사이 빈 곳으로 끌어도 고른 범위가 쪽 끝까지 튀지 않게, 끝막이(.endOfContent)를 고른 끝 옆으로 옮긴다(pdf.js 보기 도구와 같은 방식)
  let prevRange = null;
  const endReset = () => { for (const l of pagesEl.querySelectorAll('.textLayer.selecting')) { const end = l.querySelector('.endOfContent'); if (end) { end.style.width = end.style.height = end.style.userSelect = ''; l.append(end); } l.classList.remove('selecting'); } };
  window.addEventListener('mouseup', endReset); window.addEventListener('blur', endReset);
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection(); if (!sel || !sel.rangeCount || !pagesEl.querySelector('.selecting')) { prevRange = null; return; }
    const g = sel.getRangeAt(0); for (const l of pagesEl.querySelectorAll('.textLayer')) l.classList.toggle('selecting', g.intersectsNode(l));
    const atStart = !!prevRange && (g.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 || g.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0);
    let a = atStart ? g.startContainer : g.endContainer; if (a.nodeType === Node.TEXT_NODE) a = a.parentNode;
    if (!atStart && g.endOffset === 0) { do { while (a && !a.previousSibling) a = a.parentNode; if (!a) return; a = a.previousSibling; } while (!a.childNodes.length); }
    const l = a.parentElement && a.parentElement.closest('.textLayer'); const end = l && l.querySelector('.endOfContent');
    if (end && end !== a) { end.style.width = l.style.width; end.style.height = l.style.height; end.style.userSelect = 'text'; a.parentElement.insertBefore(end, atStart ? a : a.nextSibling); }
    prevRange = g.cloneRange();
  });
  // 짚은 자리 표지: 부모가 준 목록 그대로(번호·쪽·쪽 안 비율). 글은 숫자만 넣는다
  function drawPins() {
    for (const e of pagesEl.querySelectorAll('.pin')) e.remove();
    for (const p of pins) {
      const b = pagesEl.querySelector('.pg[data-n="' + p.page + '"]'); if (!b) continue;
      const e = document.createElement('span'); e.className = 'pin' + (p.sent ? ' sent' : ''); e.textContent = String(p.n);
      e.style.left = (Math.max(0, Math.min(1, p.x)) * 100) + '%'; e.style.top = (Math.max(0, Math.min(1, p.y)) * 100) + '%'; b.append(e);
    }
  }
  // 누른 자리의 글 한 줄: 그 쪽의 글 조각 중 누른 높이에 걸친 줄을 왼쪽부터 잇는다. 줄이 없으면 ''
  async function lineAt(n, fx, fy) {
    if (!doc) return '';
    const my0 = gen; const page = await doc.getPage(n); if (my0 !== gen) return ''; const vp = page.getViewport({ scale: 1 });
    let items = texts.get(n); if (!items) { const my = gen; const tc = await page.getTextContent(); items = (tc.items || []).filter((it) => typeof it.str === 'string' && Array.isArray(it.transform)); if (my !== gen) return ''; texts.set(n, items); }
    const pt = vp.convertToPdfPoint(fx * vp.width, fy * vp.height); const X = pt[0]; const Y = pt[1];
    let best = null; let bd = Infinity;
    for (const it of items) {
      if (!it.str.trim()) continue; const f = it.transform[5]; const h = Math.abs(it.height || it.transform[3] || 10) || 10;
      const dy = Y < f - h * 0.3 ? f - h * 0.3 - Y : (Y > f + h ? Y - f - h : 0);
      const e0 = it.transform[4]; const e1 = e0 + (it.width || 0); const dx = X < e0 ? e0 - X : (X > e1 ? X - e1 : 0);
      const d = dy * 4 + dx * 0.05; if (dy <= h * 1.5 && d < bd) { bd = d; best = { f, h }; }
    }
    if (!best) return '';
    const line = items.filter((it) => it.str.trim() && Math.abs(it.transform[5] - best.f) < best.h * 0.5).sort((a, b) => a.transform[4] - b.transform[4]);
    let out = ''; let endX = null;
    for (const it of line) { const gap = endX === null ? 0 : it.transform[4] - endX; out += (out && gap > best.h * 0.25 && !/\s$/.test(out) ? ' ' : '') + it.str; endX = it.transform[4] + (it.width || 0); }
    return out.replace(/\s+/g, ' ').trim().slice(0, 400);
  }
  pagesEl.addEventListener('click', (e) => {
    if (!pinOn) return; const b = e.target && e.target.closest ? e.target.closest('.pg') : null; if (!b) return;
    e.preventDefault(); const r = b.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return;
    const n = Number(b.dataset.n); const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const cx = e.clientX; const cy = e.clientY; const my = gen;
    lineAt(n, x, y).catch(() => '').then((text) => { if (my === gen) parent.postMessage({ t: 'pdf-pick', page: n, x, y, cx, cy, text: String(text || '') }, '*'); });
  });
  // 틀 안에 초점이 있을 때의 ⌘+/⌘-/⌘0·오므리기·Esc 는 부모에게 넘긴다(부모가 배율을 정한다)
  window.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey) { const k = (e.key === '+' || e.key === '=') ? 1 : (e.key === '-' || e.key === '_') ? -1 : e.key === '0' ? 0 : null; if (k !== null) { e.preventDefault(); parent.postMessage({ t: 'pdf-key', k }, '*'); return; } }
    if (e.key === 'Escape') { e.preventDefault(); parent.postMessage({ t: 'pdf-esc' }, '*'); }
  });
  let wheelAt = 0;
  window.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
    const now = Date.now(); if (now - wheelAt < 90 || Math.abs(e.deltaY) < 1) return; wheelAt = now; parent.postMessage({ t: 'pdf-key', k: e.deltaY < 0 ? 1 : -1 }, '*');
  }, { passive: false });
  parent.postMessage({ t: 'pdf-ready' }, '*');
})();
