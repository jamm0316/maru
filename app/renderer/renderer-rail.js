'use strict';
// @MX:NOTE 렌더러 작업 공간 띠(#rail) 펼침·접힘 부분(renderer-side.js 다음, renderer.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  let railSaved = 'open'; let railPeek = false; let railStore = false; // railSaved: 저장값(maru.rail.v1). railPeek: 좁은 창(1100px 이하)에서 사용자가 지금 펼쳤는가(저장하지 않는다)
  const wsRows = () => [...$('workspaces').querySelectorAll('.ws')]; // 묶음(.ws-grp) 안의 줄까지 화면 순서로
  const railExpanded = () => $('rail').classList.contains('open');
  function railPaint() {
    const b = $('rail-tog'); const open = railExpanded();
    b.setAttribute('aria-expanded', String(open));
    const t = T(open ? 'rail.close.aria' : 'rail.open.aria'); b.setAttribute('aria-label', t); b.title = t;
  }
  // @MX:ANCHOR [rail-mode] 띠의 펼침·접힘과 1100px 이하 층을 정한다
  // @MX:SPEC docs/specs/app-shell.md
  function railApply() {
    const mode = Lib.railMode(window.innerWidth, railSaved, railPeek);
    $('rail').classList.toggle('open', mode !== 'closed');
    $('app').classList.toggle('rail-ov', mode === 'overlay');
    railPaint(); wsTipHide();
    wgPass(); // 무대 폭이 바뀐다: 위젯 자리를 다시 맞춘다(전환이 끝난 뒤에 한 번 더)
  }
  function railToggle() {
    if (window.innerWidth > Lib.RAIL_NARROW_W) {
      railSaved = railSaved === 'open' ? 'closed' : 'open'; railPeek = false;
      if (railStore) { try { localStorage.setItem(Lib.RAIL_KEY, railSaved); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
    } else railPeek = !railPeek; // 좁은 창: 저장값은 바꾸지 않고 위에 뜨는 층만 여닫는다
    railApply();
  }
  function railInit(init) {
    railStore = !!(init && init.colsStore === true); // 시험 모드(R9)에서는 읽지도 쓰지도 않는다
    if (railStore) { try { railSaved = Lib.railLoad(localStorage.getItem(Lib.RAIL_KEY)); } catch (x) { railSaved = 'open'; } }
    const rail = $('rail');
    $('rail-tog').addEventListener('click', railToggle);
    window.maru.onRailToggle(railToggle);
    rail.addEventListener('transitionend', (e) => { if (e.target === rail && e.propertyName === 'width') wgPass(); });
    window.addEventListener('resize', () => { if (window.innerWidth > Lib.RAIL_NARROW_W) railPeek = false; railApply(); });
    $('workspaces').addEventListener('click', (e) => { if (railPeek && e.target.closest && e.target.closest('.ws-main')) { railPeek = false; railApply(); } }); // 작업 공간을 고르면 층을 닫는다
    document.addEventListener('mousedown', (e) => { if (railPeek && !rail.contains(e.target)) { railPeek = false; railApply(); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && railPeek && !e.defaultPrevented) { railPeek = false; railApply(); $('rail-tog').focus(); } });
    railApply();
  }
