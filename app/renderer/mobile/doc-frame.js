'use strict';
// @MX:NOTE 폰의 html·오피스 격리 틀: 부모가 보낸 문서를 그리고, 폰 폭보다 넓으면 폭에 맞춰 줄인다(mobile R28)
// @MX:SPEC docs/specs/mobile.md
// 틀은 sandbox="allow-scripts"(불투명 출처)이고 응답 머리의 CSP 가 문서 속 스크립트·on 속성·바깥 연결을 막는다
(function () {
  const DROP = 'script,iframe,object,embed,base,link,form,meta[http-equiv]';
  window.addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || e.data.t !== 'doc' || typeof e.data.html !== 'string') return;
    const d = new DOMParser().parseFromString(e.data.html, 'text/html');
    for (const x of d.querySelectorAll(DROP)) x.remove();
    document.replaceChild(document.adoptNode(d.documentElement), document.documentElement);
    const st = document.createElement('style'); st.textContent = 'html{background:#fff;color:#111}img{max-width:100%;height:auto}'; document.head.prepend(st);
    requestAnimationFrame(() => {
      const w = document.documentElement.scrollWidth; const c = document.documentElement.clientWidth;
      if (c > 0 && w > c + 4) document.body.style.zoom = String(Math.max(0.4, c / w));
    });
  });
  // 문서 속 링크는 틀 안에서 옮겨 가지 않게 한다(같은 문서 안의 자리 #… 만 둔다)
  window.addEventListener('click', (e) => { const a = e.target instanceof Element ? e.target.closest('a,area') : null; if (a && !String(a.getAttribute('href') || '').startsWith('#')) e.preventDefault(); }, true);
  parent.postMessage({ t: 'doc-ready' }, '*');
})();
