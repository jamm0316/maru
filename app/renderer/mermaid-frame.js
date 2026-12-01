// @MX:NOTE 격리 프레임 안에서 mermaid 그림을 그리는 스크립트
// @MX:SPEC docs/specs/reading-view.md
// 격리 프레임 안에서만 도는 스크립트: 메인이 보낸 {id, code, colors} 로 mermaid 그림을 그린다.
// 메인에는 {id, ok, width, height}, {id, ok:false}, 그림 클릭 때 {id, open:true} 만 돌려준다(그림 마크업은 이 프레임 밖으로 나가지 않는다). 메인이 fit:true 를 함께 보내면(크게 보기 모달) 그림을 프레임 크기에 맞춰 키운다.
(function () {
  'use strict';
  var CODE_MAX = 20000;
  var HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  var KEYS = ['bg', 'box', 'box2', 'line', 'line2', 'ink', 'soft', 'mute', 'or', 'pos', 'neg', 'warn', 'data'];
  var out = document.getElementById('out');
  var curId = null; var seq = 0; var busy = false; var fit = false; // fit: 크게 보기 모달의 프레임이다(메인이 fit:true 를 보냈다)
  function reply(id, ok, w, h) {
    var m = ok ? { id: id, ok: true, width: w, height: h } : { id: id, ok: false };
    try { parent.postMessage(m, '*'); } catch (e) { /* 무시 */ }
  }
  function pick(c, k, d) { return c && typeof c[k] === 'string' && HEX.test(c[k]) ? c[k] : d; }
  function configure(c) {
    var bg = pick(c, 'bg', '#151516'); var box = pick(c, 'box', '#1E1E20'); var box2 = pick(c, 'box2', '#27272A');
    var line2 = pick(c, 'line2', '#3A3A3E'); var ink = pick(c, 'ink', '#F2F2F3'); var soft = pick(c, 'soft', '#C9C9CE');
    var or = pick(c, 'or', '#FF8A2A'); var warn = pick(c, 'warn', '#E8B33C');
    window.mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', theme: 'base', logLevel: 'fatal', suppressErrorRendering: true,
      htmlLabels: false, flowchart: { htmlLabels: false, useMaxWidth: false }, sequence: { useMaxWidth: false }, // 그림은 원래 크기에서 시작한다(아래 capSize 가 원래 크기보다 커지지 않게 막는다)
      class: { useMaxWidth: false }, state: { useMaxWidth: false }, er: { useMaxWidth: false }, gantt: { useMaxWidth: false }, journey: { useMaxWidth: false }, pie: { useMaxWidth: false },
      fontFamily: '-apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif', maxTextSize: CODE_MAX, maxEdges: 400,
      themeVariables: {
        darkMode: true, background: 'transparent', fontSize: '14px',
        primaryColor: box2, primaryTextColor: ink, primaryBorderColor: line2, lineColor: soft, textColor: ink,
        secondaryColor: box, secondaryTextColor: ink, secondaryBorderColor: line2, tertiaryColor: box, tertiaryTextColor: ink, tertiaryBorderColor: line2,
        mainBkg: box2, nodeBorder: line2, clusterBkg: box, clusterBorder: line2, titleColor: ink, edgeLabelBackground: bg,
        actorBkg: box2, actorBorder: line2, actorTextColor: ink, actorLineColor: line2, signalColor: soft, signalTextColor: ink,
        labelBoxBkgColor: box, labelBoxBorderColor: line2, labelTextColor: ink, loopTextColor: ink,
        noteBkgColor: box, noteBorderColor: or, noteTextColor: ink, activationBkgColor: box2, activationBorderColor: or, sequenceNumberColor: bg,
        errorBkgColor: box, errorTextColor: warn
      }
    });
  }
  // 글자·선의 색을 바탕에 맞춘다: 코드가 칠한 구역(rect rgb(...), style fill 등) 위에서 대비가 낮으면 밝은 색(ink)과 어두운 색(bg) 중 더 잘 보이는 쪽으로 바꾼다
  var TEXT_MIN = 3; var LINE_MIN = 2; var FIX_MAX = 3000;
  function rgba(v) {
    var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(String(v || '').trim()); if (!m) return null;
    var a = m[4] === undefined ? 1 : (m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), isFinite(a) ? Math.max(0, Math.min(1, a)) : 1];
  }
  function hexRgb(h) {
    var x = h.slice(1); if (x.length < 6) x = x.replace(/./g, '$&$&');
    return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16), 1];
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(a, b) { var x = lum(a); var y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function over(top, base) { var a = top[3]; return [top[0] * a + base[0] * (1 - a), top[1] * a + base[1] * (1 - a), top[2] * a + base[2] * (1 - a), 1]; }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function inDefs(e) { return !!(e.closest && e.closest('defs,marker,clipPath,mask,pattern,symbol')); }
  function fixContrast(svg, c) {
    var light = hexRgb(pick(c, 'ink', '#F2F2F3')); var dark = hexRgb(pick(c, 'bg', '#151516'));
    var shapes = []; var nodes = svg.querySelectorAll('rect,polygon,circle,ellipse,path'); var i;
    for (i = 0; i < nodes.length && i < FIX_MAX; i++) { // 칠이 있는 도형만 모은다(문서 순서 = 아래에서 위)
      var e = nodes[i]; if (inDefs(e)) continue;
      var cs = getComputedStyle(e); var f = rgba(cs.fill); if (!f) continue;
      f[3] *= num(cs.fillOpacity, 1) * num(cs.opacity, 1); if (f[3] < 0.05) continue;
      var r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) continue;
      shapes.push({ e: e, f: f, r: r });
    }
    if (!shapes.length) return;
    function backdrop(el, x, y) { // 이 요소보다 먼저 그려졌고 그 점을 덮는 도형을 아래부터 겹친다
      var b = dark; var hit = false;
      for (var k = 0; k < shapes.length; k++) {
        var s = shapes[k]; if (s.e === el) continue;
        if (!(s.e.compareDocumentPosition(el) & 4)) continue; // 4 = el 이 s.e 뒤에 온다
        if (x < s.r.left || x > s.r.right || y < s.r.top || y > s.r.bottom) continue;
        b = over(s.f, b); hit = true;
      }
      return hit ? b : null;
    }
    function better(b) { return contrast(light, b) >= contrast(dark, b) ? light : dark; }
    function css(col) { return 'rgb(' + Math.round(col[0]) + ',' + Math.round(col[1]) + ',' + Math.round(col[2]) + ')'; }
    var texts = svg.querySelectorAll('text');
    for (i = 0; i < texts.length && i < FIX_MAX; i++) {
      var t = texts[i]; if (inDefs(t)) continue;
      var tr = t.getBoundingClientRect(); if (!(tr.width > 0 && tr.height > 0)) continue;
      var tb = backdrop(t, tr.left + tr.width / 2, tr.top + tr.height / 2); if (!tb) continue;
      var tf = rgba(getComputedStyle(t).fill); if (!tf || contrast(over(tf, tb), tb) >= TEXT_MIN) continue;
      var tc = css(better(tb)); t.style.setProperty('fill', tc, 'important');
      var sp = t.querySelectorAll('tspan'); for (var j = 0; j < sp.length; j++) sp[j].style.setProperty('fill', tc, 'important');
    }
    var lines = svg.querySelectorAll('line,path,polyline'); var made = {};
    for (i = 0; i < lines.length && i < FIX_MAX; i++) {
      var l = lines[i]; if (inDefs(l)) continue;
      var ls = getComputedStyle(l); var lf = rgba(ls.fill); if (lf && lf[3] >= 0.05 && l.tagName.toLowerCase() !== 'line') continue; // 칠이 있는 path 는 도형이다
      var st = rgba(ls.stroke); if (!st || st[3] < 0.05) continue;
      var lr = l.getBoundingClientRect(); if (!(lr.width > 0 || lr.height > 0)) continue;
      var lb = backdrop(l, lr.left + lr.width / 2, lr.top + lr.height / 2); if (!lb) continue;
      if (contrast(over(st, lb), lb) >= LINE_MIN) continue;
      var pickc = better(lb); var lc = css(pickc); l.style.setProperty('stroke', lc, 'important');
      var ends = ['marker-start', 'marker-end'];
      for (var q = 0; q < ends.length; q++) { // 화살촉은 여러 선이 함께 쓰므로 색을 바꾼 사본을 만들어 이 선에만 건다
        var mv = l.getAttribute(ends[q]) || ''; var mm = /^url\(#([^)"']+)\)$/.exec(mv); if (!mm || /sequencenumber/i.test(mm[1])) continue;
        var src = svg.querySelector('#' + (window.CSS && CSS.escape ? CSS.escape(mm[1]) : mm[1])); if (!src || src.tagName.toLowerCase() !== 'marker') continue;
        var nid = mm[1] + (pickc === dark ? '-k' : '-w');
        if (!made[nid]) {
          var cp = src.cloneNode(true); cp.id = nid; var ch = cp.querySelectorAll('*');
          for (var z = 0; z < ch.length; z++) { var g = getComputedStyle(src.querySelectorAll('*')[z]); if (g.fill !== 'none') ch[z].style.setProperty('fill', lc, 'important'); if (g.stroke !== 'none') ch[z].style.setProperty('stroke', lc, 'important'); }
          src.parentNode.appendChild(cp); made[nid] = true;
        }
        l.setAttribute(ends[q], 'url(#' + nid + ')');
      }
    }
  }
  // 라이브러리는 strict 에서도 `click A href "…"` 를 a 요소로 남긴다. 주소·대상 속성을 모두 지워 이동할 곳이 없게 한다(main 도 이 프레임의 이동을 막는다)
  function stripLinks() {
    var as = out.querySelectorAll('a');
    for (var i = 0; i < as.length; i++) {
      as[i].removeAttribute('href'); as[i].removeAttribute('xlink:href'); as[i].removeAttribute('target');
      try { as[i].removeAttributeNS('http://www.w3.org/1999/xlink', 'href'); } catch (e) { /* 무시 */ }
    }
  }
  document.addEventListener('click', function (ev) { // capture 단계: a 요소 안에서 난 클릭은 기본 동작(이동)을 하지 않는다
    var t = ev.target;
    if (t && typeof t.closest === 'function' && t.closest('a')) ev.preventDefault();
    // 링크 차단 뒤: 일반 프레임에서 그림 영역을 누르면 메인에 "크게 보기를 열어 달라"고만 알린다(모달 프레임 fit 에서는 보내지 않는다)
    if (!fit && curId !== null && t && typeof t.closest === 'function' && t.closest('#out')) {
      try { parent.postMessage({ id: curId, open: true }, '*'); } catch (e) { /* 무시 */ }
    }
  }, true);
  // 그림은 원래 크기보다 커지지 않고, 폭이 좁으면 줄어들기만 한다
  function natSize(svg) {
    var wa = svg.getAttribute('width') || ''; var w = parseFloat(wa); var ha = svg.getAttribute('height') || ''; var h = parseFloat(ha);
    var vb = svg.viewBox && svg.viewBox.baseVal;
    var nw = (wa.indexOf('%') < 0 && isFinite(w) && w > 0) ? w : (vb && vb.width > 0 ? vb.width : 0);
    var nh = (ha.indexOf('%') < 0 && isFinite(h) && h > 0) ? h : (vb && vb.height > 0 ? vb.height : 0);
    return { w: nw, h: nh };
  }
  function capSize(svg) {
    var nat = natSize(svg).w;
    if (nat > 0) { svg.style.width = nat + 'px'; svg.style.maxWidth = '100%'; svg.style.height = 'auto'; }
  }
  // fit 모드(크게 보기 모달): 가로·세로 비율을 지키며 프레임의 보이는 영역에 다 들어오는 가장 큰 크기로 키운다(원래의 4배까지).
  // 맞춘 배율이 0.5 미만이면 글자가 너무 작아지므로 가로 폭에 맞추고 세로로 스크롤한다
  var FIT_MAX = 4; var FIT_MIN = 0.5; var PAD_Y = 16;
  function fitSize(svg) {
    var n = natSize(svg); if (!(n.w > 0)) return;
    var aw = document.documentElement.clientWidth; var ah = window.innerHeight - PAD_Y;
    if (!(aw > 0) || !(ah > 0)) return;
    var sw = aw / n.w; var s = n.h > 0 ? Math.min(sw, ah / n.h) : sw;
    if (n.h > 0 && s < FIT_MIN) s = sw;
    s = Math.min(s, FIT_MAX);
    svg.style.width = Math.max(1, Math.floor(n.w * s)) + 'px'; svg.style.maxWidth = 'none'; svg.style.height = 'auto';
  }
  function measure() {
    var svg = out.querySelector('svg'); if (!svg) return null;
    var r = svg.getBoundingClientRect();
    var h = Math.ceil(r.height) + 16 + (document.documentElement.scrollWidth > window.innerWidth + 1 ? 14 : 0); // 위아래 여백 + 가로 스크롤 막대 자리
    return { w: Math.max(1, Math.ceil(r.width)), h: Math.max(1, h) };
  }
  window.addEventListener('message', function (ev) {
    if (ev.source !== parent) return;
    var d = ev.data;
    if (!d || typeof d !== 'object' || typeof d.id !== 'number' || !isFinite(d.id) || busy) return;
    var id = d.id;
    if (typeof d.code !== 'string' || d.code.length === 0 || d.code.length > CODE_MAX || !window.mermaid) { reply(id, false); return; }
    busy = true; curId = id; fit = d.fit === true; // 불리언 true 일 때만
    if (fit) document.documentElement.classList.add('fit'); else document.documentElement.classList.remove('fit');
    var c = {}; if (d.colors && typeof d.colors === 'object') for (var i = 0; i < KEYS.length; i++) c[KEYS[i]] = d.colors[KEYS[i]];
    var gid = 'mm' + (++seq);
    Promise.resolve().then(function () {
      configure(c);
      return window.mermaid.parse(d.code);
    }).then(function () {
      return window.mermaid.render(gid, d.code);
    }).then(function (res) {
      out.innerHTML = res && typeof res.svg === 'string' ? res.svg : ''; // mermaid(strict) 가 정리한 마크업. 이 프레임 안에만 둔다
      stripLinks();
      var sv = out.querySelector('svg'); if (sv) { if (fit) fitSize(sv); else capSize(sv); }
      if (sv) { try { fixContrast(sv, c); } catch (e) { /* 색 맞추기가 실패해도 그림은 그대로 둔다 */ } }
      var m = measure();
      if (!m) { reply(id, false); return; }
      reply(id, true, m.w, m.h);
    }).catch(function () {
      out.textContent = ''; reply(id, false);
    }).then(function () {
      var stray = document.getElementById('d' + gid); if (stray && stray.parentNode) stray.parentNode.removeChild(stray);
      busy = false;
    });
  });
  try { parent.postMessage({ ready: true }, '*'); } catch (e) { /* 무시 */ } // 위 수신기를 단 뒤 한 번: 메인은 이것을 받은 뒤에 코드를 보낸다
  var rt = null;
  window.addEventListener('resize', function () { // 프레임 폭이 바뀌면(크게 보기) 높이를 다시 알린다
    if (rt) clearTimeout(rt);
    rt = setTimeout(function () {
      rt = null;
      if (fit) { var s2 = out.querySelector('svg'); if (s2 && !busy) fitSize(s2); return; } // 모달 프레임: 프레임 크기에 다시 맞춘다(높이는 알리지 않는다)
      var m = curId !== null && !busy ? measure() : null; if (m) reply(curId, true, m.w, m.h);
    }, 120);
  });
})();
