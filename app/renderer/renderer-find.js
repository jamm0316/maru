'use strict';
// @MX:NOTE 렌더러 ⌘F 화면 글 찾기(읽기 화면 대화). renderer-onboard.js 다음, renderer.js 앞에 실린다
// @MX:SPEC docs/specs/find.md
// 글을 바꾸지 않고(DOM 을 고치지 않는다) CSS Custom Highlight API 로 칠한다. 맞추기 계산은 Lib.findInSegments 가 한다.
  let findOn = false; let findHits = []; let findMore = false; let findCur = -1; let findTimer = null; let findObs = null; let findBack = null; let findWarned = false;
  const findBar = $('find-bar'); const findIn = $('find-in'); const findN = $('find-n');
  const findHL = typeof Highlight === 'function' && typeof CSS !== 'undefined' && CSS.highlights;
  const FIND_SKIP = 'script,style,textarea,input,button,select,[hidden],[aria-hidden="true"],.read-input-wrap';
  // 화면에 보이는 글 조각을 화면 순서로 모은다. 덩어리(블록 요소)가 바뀌면 brk 를 세워 앞 조각과 잇지 않는다
  function findSegments() {
    const segs = []; const nodes = []; const blockOf = new Map(); let prevBlock = null;
    const block = (e) => { // 가장 가까운 블록 요소(인라인 요소는 건너뛴다)
      let x = e;
      while (x && x !== readBody) {
        let b = blockOf.get(x);
        if (b === undefined) { const d = getComputedStyle(x).display; b = !d.startsWith('inline') && d !== 'contents'; blockOf.set(x, b); }
        if (b) return x;
        x = x.parentElement;
      }
      return readBody;
    };
    let brPend = false; // 한 덩어리 안의 <br> 앞뒤도 잇지 않는다
    const w = document.createTreeWalker(readBody, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => {
      if (n.nodeType === 1) return n.matches(FIND_SKIP) ? NodeFilter.FILTER_REJECT : n.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; // 뺄 요소는 그 안까지 건너뛴다
      const p = n.parentElement;
      if (!p || !n.data || p.getClientRects().length === 0) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    } });
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 1) { brPend = true; continue; }
      const b = block(n.parentElement);
      segs.push({ text: n.data, brk: b !== prevBlock || brPend }); nodes.push(n); prevBlock = b; brPend = false;
    }
    return { segs, nodes };
  }
  function findPaint() {
    if (!findHL) return;
    const all = []; let cur = null;
    findHits.forEach((h, i) => { if (i === findCur) cur = h.range; else all.push(h.range); });
    CSS.highlights.set('maru-find', new Highlight(...all));
    if (cur) CSS.highlights.set('maru-find-cur', new Highlight(cur)); else CSS.highlights.delete('maru-find-cur');
  }
  function findLabel() {
    const q = findIn.value; const lab = Lib.findCountLabel(findCur, findHits.length, findMore);
    findN.textContent = q === '' ? '' : lab || T('find.none');
    findBar.classList.toggle('none', q !== '' && !lab);
    findN.setAttribute('aria-label', lab ? T('find.count.aria', { i: findCur + 1, n: findHits.length + (findMore ? '+' : '') }) : findN.textContent);
    $('find-prev').disabled = $('find-next').disabled = findHits.length === 0;
  }
  // 지금 고른 곳이 읽기 화면 안에 보이도록 읽기 화면만 굴린다(창 전체는 굴리지 않는다)
  function findReveal() {
    const h = findHits[findCur]; if (!h) return;
    const r = h.range.getBoundingClientRect(); const box = readBody.getBoundingClientRect();
    if (r.top >= box.top + 8 && r.bottom <= box.bottom - 8) return;
    readBody.scrollTop += (r.top + r.height / 2) - (box.top + box.height / 2);
  }
  // @MX:ANCHOR [find-run] 찾을 글로 읽기 화면을 다시 찾고 칠한다
  // @MX:SPEC docs/specs/find.md
  // keep: 글이 바뀌어 다시 찾을 때 참. 고른 자리를 되도록 그대로 두고 화면을 굴리지 않는다
  function findRun(keep) {
    const prev = keep && findHits[findCur] ? findHits[findCur].range : null;
    const { segs, nodes } = findSegments();
    const r = Lib.findInSegments(segs, findIn.value, Lib.FIND_MAX);
    findHits = []; findMore = r.more;
    for (const h of r.hits) {
      try { const rg = document.createRange(); rg.setStart(nodes[h.a[0]], h.a[1]); rg.setEnd(nodes[h.b[0]], h.b[1]); findHits.push({ range: rg }); } catch (x) { /* 글이 그 사이 바뀌었다: 그 자리는 건너뛴다 */ }
    }
    if (prev) {
      const i = findHits.findIndex((h) => h.range.startContainer === prev.startContainer && h.range.startOffset === prev.startOffset);
      findCur = i >= 0 ? i : Math.min(findCur, findHits.length - 1);
    } else findCur = findHits.length ? findFirstVisible() : -1;
    findPaint(); findLabel();
    if (!keep) findReveal();
  }
  // 처음 고를 곳: 지금 보이는 화면 안(또는 그 아래) 첫 자리. 없으면 마지막(대화는 아래가 최근이다)
  function findFirstVisible() {
    const top = readBody.getBoundingClientRect().top;
    const i = findHits.findIndex((h) => h.range.getBoundingClientRect().bottom >= top);
    return i >= 0 ? i : findHits.length - 1;
  }
  function findStepBy(dir) {
    if (!findOn) { findOpen(); return; }
    if (!findHits.length) return;
    findCur = Lib.findStep(findCur, findHits.length, dir); findPaint(); findLabel(); findReveal();
  }
  function findLater() { // 대화가 바뀌면(새 답이 흘러 들어오는 중에도) 조금 모아서 다시 찾는다. 계속 바뀌어도 FIND_DEBOUNCE_MS 마다 한 번은 돈다
    if (!findOn || findTimer) return;
    findTimer = setTimeout(() => { findTimer = null; if (findOn && findIn.value !== '') findRun(true); }, Lib.FIND_DEBOUNCE_MS);
  }
  // @MX:ANCHOR [find-open] ⌘F: 찾기 막대를 열고 입력칸에 초점을 둔다
  // @MX:SPEC docs/specs/find.md
  function findOpen() {
    if (modalOpen() || readEl.hidden) return; // 찾기는 읽기 화면 대화에서만 한다(터미널·창 안은 다루지 않는다)
    if (!findHL && !findWarned) { findWarned = true; console.warn('find: CSS Custom Highlight API 없음'); }
    const sel = window.getSelection && window.getSelection(); const st = sel && !sel.isCollapsed && readBody.contains(sel.anchorNode) ? String(sel).trim() : '';
    if (!findOn) {
      findBack = document.activeElement; findOn = true; findBar.hidden = false;
      findIn.placeholder = T('find.ph');
      findObs = new MutationObserver(findLater); findObs.observe(readBody, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    }
    if (st && !/[\r\n]/.test(st) && st.length <= Lib.FIND_Q_MAX && st !== findIn.value) { findIn.value = st; findRun(false); } // 고른 글이 있으면 그것을 찾는다(맥 찾기와 같다)
    else if (findIn.value !== '') findRun(false);
    else findLabel();
    findIn.focus(); findIn.select();
  }
  function findClose(restore) {
    if (!findOn) return;
    findOn = false; findBar.hidden = true; clearTimeout(findTimer); findTimer = null;
    if (findObs) { findObs.disconnect(); findObs = null; }
    findHits = []; findCur = -1; findMore = false;
    if (findHL) { CSS.highlights.delete('maru-find'); CSS.highlights.delete('maru-find-cur'); }
    const back = findBack; findBack = null;
    if (restore && back && back.isConnected && typeof back.focus === 'function' && !back.closest('[hidden]')) { try { back.focus(); } catch (x) { /* 무시 */ } }
  }
  function findInit() {
    window.maru.onFind((d) => { if (d === 'open') findOpen(); else findStepBy(d === 'prev' ? -1 : 1); });
    findIn.addEventListener('input', () => { if (findOn) findRun(false); });
    findIn.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중의 Enter·Esc 는 입력기 몫
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); findClose(true); return; } // 읽기 화면의 Esc(작업 멈추기)로 가지 않게 막는다
      if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); findStepBy(e.shiftKey ? -1 : 1); }
    });
    findBar.addEventListener('keydown', (e) => { // 막대의 단추에 초점이 있을 때도 Esc 는 찾기만 닫는다
      if (e.key === 'Escape' && !e.isComposing && e.target !== findIn) { e.preventDefault(); e.stopPropagation(); findClose(true); }
    });
    $('find-prev').addEventListener('click', () => { findStepBy(-1); findIn.focus(); });
    $('find-next').addEventListener('click', () => { findStepBy(1); findIn.focus(); });
    $('find-x').addEventListener('click', () => findClose(true));
    readBody.addEventListener('click', findLater); // 접힌 머리줄을 펼치는 것처럼 class 만 바뀌는 변화는 관찰하지 않는다(답이 흐르는 동안 너무 자주 돈다). 누른 뒤 한 번 다시 찾는다
    // 읽기 화면이 닫히면 찾기를 닫는다. 작업 공간을 바꾸면 그 대화에서 다시 찾는다(MutationObserver 가 잡는다)
    new MutationObserver(() => { if (findOn && readEl.hidden) findClose(false); }).observe(readEl, { attributes: true, attributeFilter: ['hidden'] });
  }
