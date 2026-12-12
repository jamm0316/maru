'use strict';
// @MX:NOTE 사용자 위젯 프레임 안에서 도는 앱 제공 런타임(maruWidget). 프레임은 sandbox="allow-scripts"(불투명 출처)이고 CSP 가 바깥 연결을 막는다
// @MX:SPEC docs/specs/widgets.md
// 앱과 주고받는 메시지는 다섯 가지뿐이다: 받기 data·theme, 보내기 ready·resize·refresh. 위젯 글은 앱으로 보내지 않는다.
(function () {
  // WebRTC 는 CSP connect-src 가 막지 않는다(STUN 호스트 이름으로 글이 샐 수 있다). 위젯 코드보다 먼저 지운다
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'RTCSctpTransport', 'RTCRtpSender', 'RTCRtpReceiver']) {
    try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch (x) { /* 없으면 그만 */ }
  }
  for (const P of [window.HTMLIFrameElement, window.HTMLFrameElement, window.HTMLObjectElement, window.HTMLEmbedElement]) { // 새 하위 창으로 지운 API 를 되찾지 못하게
    if (!P) continue;
    for (const g of ['contentWindow', 'contentDocument']) try { Object.defineProperty(P.prototype, g, { get() { return null; }, configurable: false }); } catch (x) { /* 무시 */ }
  }
  const TOKENS = ['--ink', '--soft', '--mute', '--line', '--line2', '--box', '--box2', '--pos', '--neg', '--warn', '--data', '--sans', '--mono', '--serif'];
  const up = (m) => { try { window.parent.postMessage(m, '*'); } catch (x) { /* 앱이 없으면 조용히 */ } };
  let onData = null; let last = null; let lastRefresh = 0; let lastH = -1;
  function h(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; }
  function show() { const root = document.getElementById('mw-root') || document.body; root.replaceChildren(...Array.prototype.slice.call(arguments).filter(Boolean)); sizeSoon(); }
  const parts = {
    big(value, label, sub) { const b = h('div', 'mw-big'); b.append(h('div', 'mw-big-n', value)); if (label) b.append(h('div', 'mw-big-l', label)); if (sub) b.append(h('div', 'mw-big-s', sub)); return b; },
    row(main, sub, side) { const r = h('div', 'mw-row'); const m = h('div', 'mw-row-m'); m.append(h('div', 'mw-row-t', main)); if (sub) m.append(h('div', 'mw-row-s', sub)); r.append(m); if (side !== undefined && side !== null && side !== '') r.append(h('div', 'mw-row-x', side)); return r; },
    list(rows) { const l = h('div', 'mw-list'); for (const r of rows || []) l.append(r); return l; },
    bar(frac, label, value, tone) { const f = Math.max(0, Math.min(1, Number(frac) || 0)); const b = h('div', 'mw-bar' + (tone === 'pos' || tone === 'neg' || tone === 'warn' ? ' ' + tone : '')); const top = h('div', 'mw-bar-h'); top.append(h('span', '', label || ''), h('span', 'mw-bar-v', value === undefined ? Math.round(f * 100) + '%' : value)); const tr = h('div', 'mw-bar-t'); const fill = h('div', 'mw-bar-f'); fill.style.width = (f * 100).toFixed(1) + '%'; tr.append(fill); b.append(top, tr); return b; },
    table(head, rows) { const t = h('table', 'mw-table'); if (head && head.length) { const tr = h('tr'); for (const c of head) tr.append(h('th', '', c)); const th = h('thead'); th.append(tr); t.append(th); } const tb = h('tbody'); for (const r of rows || []) { const tr = h('tr'); for (const c of r) tr.append(h('td', '', c)); tb.append(tr); } t.append(tb); return t; },
    state(kind, text) { const k = kind === 'error' ? 'error' : kind === 'loading' ? 'loading' : 'empty'; return h('div', 'mw-state ' + k, text || (k === 'loading' ? '…' : '')); },
  };
  function sizeSoon() { requestAnimationFrame(() => { const v = Math.ceil(document.documentElement.scrollHeight); if (v !== lastH) { lastH = v; up({ t: 'resize', h: Math.min(v, 4000) }); } }); }
  window.maruWidget = Object.freeze(Object.assign({
    h, show,
    onData(fn) { onData = typeof fn === 'function' ? fn : null; if (onData && last) onData(last.data, last.options, last.at); },
    refresh() { const now = Date.now(); if (now - lastRefresh < 10000) return; lastRefresh = now; up({ t: 'refresh' }); }, // 앱도 따로 막는다
  }, parts));
  window.addEventListener('message', (ev) => {
    if (ev.source !== window.parent) return;
    const d = ev.data; if (!d || typeof d !== 'object') return;
    if (d.t === 'theme' && d.vars && typeof d.vars === 'object') {
      const st = document.documentElement.style;
      for (const k of TOKENS) if (typeof d.vars[k] === 'string' && d.vars[k].length < 300) st.setProperty(k, d.vars[k]);
      document.documentElement.dataset.theme = d.light ? 'light' : 'dark';
      return;
    }
    if (d.t === 'data' && d.data && typeof d.data === 'object') {
      last = { data: d.data, options: d.options && typeof d.options === 'object' ? d.options : {}, at: Number(d.at) || 0 };
      if (onData) { try { onData(last.data, last.options, last.at); } catch (x) { show(parts.state('error', String(x && x.message || x).slice(0, 120))); } }
      sizeSoon();
    }
  });
  document.addEventListener('DOMContentLoaded', () => { if (!last) show(parts.state('loading')); up({ t: 'ready' }); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(sizeSoon).observe(document.documentElement);
})();
