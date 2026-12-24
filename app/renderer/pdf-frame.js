'use strict';
// @MX:NOTE PDF 격리 프레임: 부모가 보낸 바이트를 pdf.js 로 쪽마다 캔버스에 그린다
// @MX:SPEC docs/specs/app-shell.md
// 프레임은 sandbox="allow-scripts"(불투명 출처)이다. 작업자(worker)·fetch 없이 그린다: 작업자 코드는 같은 문서에 실어(globalThis.pdfjsWorker) 가짜 작업자로 돌리고,
// CMap·표준 글꼴은 부모에게 이름만 물어 받는다(부모는 main 의 고정 폴더에서 이름을 확인해 읽는다). 부모에게 보내는 것은 높이가 아니라 요청과 상태뿐이다.
(function () {
  const lib = globalThis.pdfjsLib;
  const msg = document.getElementById('msg'); const pagesEl = document.getElementById('pages');
  const MAX_PAGES = 500; const MAX_SCALE = 5; const MAX_PX = 16e6; // 확대(최대 300%)해도 흐려지지 않게. 그리는 것은 보이는 쪽뿐이다
  let seq = 0; const pend = new Map(); let gen = 0; let doc = null; let io = null;
  let zoom = 1; let zgen = 0; let pins = []; let pinOn = false; const texts = new Map(); // 확대 배율, 부모가 준 짚은 자리, 짚기 켜짐, 쪽마다 글 조각(짚을 때만 읽는다)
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
  async function drawPage(n, box, my) {
    if (!doc || my !== gen || box.dataset.done) return; const zg = zgen; box.dataset.done = '1';
    const page = await doc.getPage(n); if (my !== gen || zg !== zgen) return; // 기다리는 사이 배율이 바뀌었으면 새 배율의 그리기에 맡긴다
    const w = box.clientWidth || 600; const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(MAX_SCALE, (w / v1.width) * (window.devicePixelRatio || 1), Math.sqrt(MAX_PX / (v1.width * v1.height))); // 한 쪽 캔버스는 1600만 화소까지
    const vp = page.getViewport({ scale }); box.style.aspectRatio = v1.width + ' / ' + v1.height;
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    for (const o of box.querySelectorAll('canvas')) o.remove(); box.prepend(c);
    await page.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: vp }).promise;
  }
  async function render(data, labels) {
    const my = ++gen; texts.clear(); pagesEl.replaceChildren(); if (io) io.disconnect(); if (doc) { try { doc.destroy(); } catch (x) { /* 무시 */ } doc = null; }
    say(labels.loading);
    try {
      const task = lib.getDocument({ data, BinaryDataFactory, cMapUrl: 'maru-mm://pdf/cmaps/', cMapPacked: true, standardFontDataUrl: 'maru-mm://pdf/standard_fonts/', useWorkerFetch: false, useWasm: false, isEvalSupported: false, enableXfa: false, disableWorkerRendering: true, disableFontFace: false, verbosity: 0 });
      const d = await task.promise; if (my !== gen) { d.destroy(); return; }
      doc = d; const n = Math.min(d.numPages, MAX_PAGES); say(d.numPages > MAX_PAGES ? labels.more.replace('{n}', String(MAX_PAGES)) : '');
      io = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) { const b = e.target; drawPage(Number(b.dataset.n), b, my).catch(() => { /* 그 쪽만 비운다 */ }); io.unobserve(b); } }, { rootMargin: '800px 0px' });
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
      const lb = m.labels && typeof m.labels === 'object' ? m.labels : {};
      render(m.data, { loading: String(lb.loading || ''), fail: String(lb.fail || ''), more: String(lb.more || '') });
    }
  });
  // 확대: 쪽 틀의 폭을 배율만큼 넓히고, 그려 둔 쪽은 지운 뒤 보이면 새 배율로 다시 그린다. 보던 자리는 비율로 지킨다
  function setZoom(z) {
    if (z !== zoom) redraw(z);
  }
  // 앱 전체 글자 크기(ui-theme R12)를 바꾸면 화면 배율이 달라진다. 그려 둔 쪽이 흐려지지 않게 다시 그린다
  let dpr = window.devicePixelRatio; window.addEventListener('resize', () => { if (window.devicePixelRatio !== dpr) { dpr = window.devicePixelRatio; redraw(zoom); } });
  function redraw(z) {
    const se = document.scrollingElement || document.documentElement;
    const ry = se.scrollHeight > 0 ? se.scrollTop / se.scrollHeight : 0; zoom = z; zgen++;
    for (const b of pagesEl.querySelectorAll('.pg')) {
      b.style.width = (zoom * 100) + '%';
      if (b.dataset.done) { delete b.dataset.done; const c = b.querySelector('canvas'); if (c) c.remove(); if (io) io.observe(b); }
    }
    se.scrollTop = Math.round(ry * se.scrollHeight);
    if (zoom > 1) se.scrollLeft = Math.max(0, (se.scrollWidth - se.clientWidth) / 2);
  }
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
