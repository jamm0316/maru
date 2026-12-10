'use strict';
// @MX:NOTE PDF 격리 프레임: 부모가 보낸 바이트를 pdf.js 로 쪽마다 캔버스에 그린다
// @MX:SPEC docs/specs/app-shell.md
// 프레임은 sandbox="allow-scripts"(불투명 출처)이다. 작업자(worker)·fetch 없이 그린다: 작업자 코드는 같은 문서에 실어(globalThis.pdfjsWorker) 가짜 작업자로 돌리고,
// CMap·표준 글꼴은 부모에게 이름만 물어 받는다(부모는 main 의 고정 폴더에서 이름을 확인해 읽는다). 부모에게 보내는 것은 높이가 아니라 요청과 상태뿐이다.
(function () {
  const lib = globalThis.pdfjsLib;
  const msg = document.getElementById('msg'); const pagesEl = document.getElementById('pages');
  const MAX_PAGES = 500; const MAX_SCALE = 3;
  let seq = 0; const pend = new Map(); let gen = 0; let doc = null; let io = null;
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
    if (!doc || my !== gen || box.dataset.done) return; box.dataset.done = '1';
    const page = await doc.getPage(n); if (my !== gen) return;
    const w = box.clientWidth || 600; const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(MAX_SCALE, (w / v1.width) * (window.devicePixelRatio || 1));
    const vp = page.getViewport({ scale }); box.style.height = Math.round(w * v1.height / v1.width) + 'px';
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    box.append(c);
    await page.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: vp }).promise;
  }
  async function render(data, labels) {
    const my = ++gen; pagesEl.replaceChildren(); if (io) io.disconnect(); if (doc) { try { doc.destroy(); } catch (x) { /* 무시 */ } doc = null; }
    say(labels.loading);
    try {
      const task = lib.getDocument({ data, BinaryDataFactory, cMapUrl: 'maru-mm://pdf/cmaps/', cMapPacked: true, standardFontDataUrl: 'maru-mm://pdf/standard_fonts/', useWorkerFetch: false, useWasm: false, isEvalSupported: false, enableXfa: false, disableWorkerRendering: true, disableFontFace: false, verbosity: 0 });
      const d = await task.promise; if (my !== gen) { d.destroy(); return; }
      doc = d; const n = Math.min(d.numPages, MAX_PAGES); say(d.numPages > MAX_PAGES ? labels.more.replace('{n}', String(MAX_PAGES)) : '');
      const w = Math.max(200, document.documentElement.clientWidth - 4);
      io = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) { const b = e.target; drawPage(Number(b.dataset.n), b, my).catch(() => { /* 그 쪽만 비운다 */ }); io.unobserve(b); } }, { rootMargin: '800px 0px' });
      // 틀 크기는 첫 쪽 비율로 어림하고(쪽마다 미리 읽지 않는다), 그 쪽을 그릴 때 실제 비율로 고친다
      const v1 = (await d.getPage(1)).getViewport({ scale: 1 }); if (my !== gen) return;
      for (let i = 1; i <= n; i++) {
        const box = document.createElement('div'); box.className = 'pg'; box.dataset.n = String(i);
        box.style.width = w + 'px'; box.style.height = Math.round(w * v1.height / v1.width) + 'px'; pagesEl.append(box); io.observe(box);
      }
      parent.postMessage({ t: 'pdf-ok', pages: d.numPages }, '*');
    } catch (x) { if (my === gen) { say(labels.fail); parent.postMessage({ t: 'pdf-fail' }, '*'); } }
  }
  window.addEventListener('message', (e) => {
    if (e.source !== parent) return; const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.t === 'pdf-asset') { const p = pend.get(m.id); if (p) { pend.delete(m.id); if (m.data instanceof Uint8Array) p.resolve(m.data); else p.reject(new Error('no')); } return; }
    if (m.t === 'pdf' && m.data instanceof Uint8Array) {
      const lb = m.labels && typeof m.labels === 'object' ? m.labels : {};
      render(m.data, { loading: String(lb.loading || ''), fail: String(lb.fail || ''), more: String(lb.more || '') });
    }
  });
  parent.postMessage({ t: 'pdf-ready' }, '*');
})();
