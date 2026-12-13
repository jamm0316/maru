'use strict';
// @MX:NOTE 렌더러 작업 공간 띠(#rail) 펼침·접힘 부분(renderer-side.js 다음, renderer.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  let railSaved = 'open'; let railPeek = false; let railStore = false; let railOvTimer = null; let railOpenTimer = null; let railPeekWs = null; // railSaved: 저장값(maru.rail.v1). railPeek: 좁은 창(1100px 이하)에서 사용자가 지금 펼쳤는가(저장하지 않는다)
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
    const rl = $('rail'); const opening = mode !== 'closed' && !rl.classList.contains('open');
    rl.classList.toggle('open', mode !== 'closed');
    if (opening) { rl.classList.add('opening'); clearTimeout(railOpenTimer); railOpenTimer = setTimeout(() => rl.classList.remove('opening'), 260); } // 이름 서서히 보이기는 펼치는 순간에만(목록을 다시 그릴 때 깜빡이지 않게)
    else if (mode === 'closed') { clearTimeout(railOpenTimer); rl.classList.remove('opening'); }
    const app = $('app'); clearTimeout(railOvTimer);
    if (mode === 'overlay') app.classList.add('rail-ov');
    else if (app.classList.contains('rail-ov')) { // 층을 닫을 때: 폭이 줄어드는 동안은 층으로 남겨 무대를 밀지 않는다
      const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200;
      railOvTimer = setTimeout(() => { app.classList.remove('rail-ov'); wgPass(); }, ms);
    }
    if (mode === 'overlay') railPeekWs = activeId;
    railPaint(); wsTipHide();
    wgPass(); // 무대 폭이 바뀐다: 위젯 자리를 다시 맞춘다(전환이 끝난 뒤에 한 번 더)
  }
  // 하위 세션 접기 단추(app-shell R19 (1)): 펼친 띠에서 하위가 있는 부모 줄의 얼굴 앞. 우클릭 메뉴의 접기와 같은 저장값(setWsCollapsed)을 쓴다
  async function wsFoldSet(id, collapsed) {
    try { await window.maru.setWsCollapsed(id, collapsed); } catch (x) { /* 무시 */ }
    await syncWs();
  }
  function wsFoldKey(ev, id) { // → 는 접힘일 때만 펼치고 ← 는 펼침일 때만 접는다(부모 .ws-main 과 단추가 함께 쓴다)
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
    const closed = wsCollapsedIds.includes(id);
    if ((ev.key === 'ArrowRight' && closed) || (ev.key === 'ArrowLeft' && !closed)) { ev.preventDefault(); ev.stopPropagation(); wsFoldSet(id, !closed); }
  }
  function wsFoldAttach(row, main, w, kids) {
    const closed = wsCollapsedIds.includes(w.id);
    if (closed) row.classList.add('folded');
    const fb = el('button', 'ws-fold'); fb.type = 'button'; fb.setAttribute('aria-expanded', String(!closed));
    fb.setAttribute('aria-label', T(closed ? 'ws.unfold.aria' : 'ws.fold.aria', { title: w.title }));
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('viewBox', '0 0 10 10'); sv.setAttribute('aria-hidden', 'true'); sv.setAttribute('focusable', 'false');
    const ph = document.createElementNS('http://www.w3.org/2000/svg', 'path'); ph.setAttribute('d', 'M3.5 2L7 5L3.5 8'); sv.append(ph); fb.append(sv);
    fb.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (fb.dataset.busy) return; // 저장이 끝나 다시 그려지기 전의 두 번째 누름은 무시한다
      fb.dataset.busy = '1';
      const now = wsCollapsedIds.includes(w.id);
      fb.setAttribute('aria-expanded', String(now));
      wsFoldSet(w.id, !now);
    });
    fb.addEventListener('keydown', (ev) => wsFoldKey(ev, w.id));
    fb.addEventListener('mousedown', () => { // 단추에서 시작한 누름은 줄 끌기가 되지 않는다. 창 밖에서 떼도(blur) 되돌린다
      row.draggable = false;
      const back = () => { document.removeEventListener('mouseup', back); window.removeEventListener('blur', back); if (!wsEdit) row.draggable = true; };
      document.addEventListener('mouseup', back); window.addEventListener('blur', back);
    });
    main.addEventListener('keydown', (ev) => { if (ev.target === main) wsFoldKey(ev, w.id); });
    if (closed && kids > 0) { const ft = T('ws.kids.folded', { n: kids }); main.dataset.fold = ft; main.setAttribute('aria-label', main.getAttribute('aria-label') + ' · ' + ft); }
    row.append(fb);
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
    document.addEventListener('mousedown', (e) => { if (railPeek && !rail.contains(e.target) && !(e.target.closest && e.target.closest('#user-menu'))) { railPeek = false; railApply(); } }); // 사용자 메뉴의 「띠 접기」는 click 의 railToggle 이 맡는다
    setInterval(() => { if (railPeek && activeId !== railPeekWs) { railPeek = false; railApply(); } }, 250); // ⌘숫자 등으로 작업 공간이 바뀌어도 층을 닫는다
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && railPeek && !e.defaultPrevented && $('user-menu').hidden) { railPeek = false; railApply(); $('rail-tog').focus(); } });
    railApply();
  }
