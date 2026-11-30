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
