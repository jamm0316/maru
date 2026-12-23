'use strict';
// @MX:NOTE 렌더러 기능 소개 부분(시점별 사용법 안내): 말풍선 그리기, 고르기 요청, 「사용법 안내…」 창(renderer-newws.js 다음, renderer-rail.js 앞에 실린다)
// @MX:SPEC docs/specs/tips.md
  // ---- 기능 소개 ----
  // 무엇을 띄울지는 main 이 고른다(tips:pick, 판정은 lib/tips.js). 여기는 사실(개수·화면 상태)을 모아 보내고, 고른 소개를 그린다
  // 소개마다: dir 말풍선이 놓이는 쪽, sel 가리킬 요소(앞에서부터 보이는 것), 그 밖의 놓는 법(alignBottom·flipNear·xOff)
  const TIP_CFG = {
    mem: { dir: 'right', sel: ['#mem-open'], alignBottom: true },
    memfix: { dir: 'above', sel: ['#mv-edit', '#mv-title'] },
    level: { dir: 'right', sel: ['.growth-head'] },
    todo: { dir: 'below', sel: ['#todo-card .title'] },
    proj: { dir: 'below', sel: ['.proj-row'], flipNear: 160 },
    newchat: { dir: 'right', sel: ['#ws-add'] },
    reply: { dir: 'above', sel: ['#read-list .read-a'], xOff: 24 },
  };
  const TIP_GAP = 15; const TIP_EDGE = 8; // 가리킬 요소와의 간격 / 창 끝에서 떨어지는 거리
  let tipsState = null; // { enabled, off, seen } (main 의 tips:get). null 이면 아직 모른다
  let tipEl = null; let tipShownId = null; let tipBusy = false;
  const tipSent = new Map(); // 작업 공간 id -> 이 앱 실행 동안 보낸 글 수(저장하지 않는다. 답글 소개의 조건)
  function tipTarget(id) {
    const c = TIP_CFG[id]; if (!c) return null;
    for (const s of c.sel) {
      const nodes = [...document.querySelectorAll(s)];
      const n = id === 'reply' ? nodes[nodes.length - 1] : nodes[0];
      if (n && n.getClientRects().length > 0 && n.offsetWidth > 0) return n;
    }
    return null;
  }
  // @MX:ANCHOR [tips-bubble] 기능 소개 말풍선의 자리 잡기: 꼬리 방향, 창 끝 8px 안, 자리가 없으면 반대쪽으로 뒤집기
  // @MX:SPEC docs/specs/tips.md
  // 말풍선을 가리킬 요소 옆에 놓는다. 자리가 없으면 반대쪽으로 뒤집고, 창 끝 8px 안에는 놓지 않는다
  function tipPlace(t, id) {
    const c = TIP_CFG[id]; const target = tipTarget(id);
    if (!target) return false;
    const W = window.innerWidth; const H = window.innerHeight; const w = t.offsetWidth; const h = t.offsetHeight;
    const r = target.getBoundingClientRect();
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
    const room = {
      right: r.right + TIP_GAP + w <= W - TIP_EDGE,
      left: r.left - TIP_GAP - w >= TIP_EDGE,
      below: r.bottom + TIP_GAP + h <= H - TIP_EDGE && !(c.flipNear && H - r.bottom < c.flipNear),
      above: r.top - TIP_GAP - h >= TIP_EDGE,
    };
    const opp = { right: 'left', left: 'right', below: 'above', above: 'below' };
    let dir = c.dir;
    if (!room[dir] && room[opp[dir]]) dir = opp[dir];
    const cx = (r.left + r.right) / 2; const cy = (r.top + r.bottom) / 2;
    let x; let y; let tail;
    if (dir === 'right' || dir === 'left') {
      x = dir === 'right' ? r.right + TIP_GAP : r.left - TIP_GAP - w;
      y = clamp(c.alignBottom ? r.bottom - h : cy - h / 2, TIP_EDGE, H - TIP_EDGE - h);
      tail = clamp(cy - y, 14, h - 14);
    } else {
      y = dir === 'below' ? r.bottom + TIP_GAP : r.top - TIP_GAP - h;
      x = clamp(c.xOff != null ? cx - c.xOff : cx - w / 2, TIP_EDGE, W - TIP_EDGE - w);
      tail = clamp(cx - x, 14, w - 14);
    }
    t.classList.remove('d-right', 'd-left', 'd-below', 'd-above'); t.classList.add('d-' + dir);
    t.style.setProperty('--t', tail + 'px');
    t.style.left = Math.round(x) + 'px'; t.style.top = Math.round(y) + 'px';
    return true;
  }
  function tipHide() {
    if (tipEl) tipEl.remove();
    tipEl = null; tipShownId = null;
  }
  // 「알겠어요」: 본 것으로 적고 닫는다 / 「다음에」: 닫기만 한다(보인 횟수는 띄울 때 이미 적었다)
  function tipOkClick() { const id = tipShownId; tipHide(); if (id) window.maru.tipsOk(id).catch(() => { /* 무시 */ }); }
  function featTipShow(id) {
    if (!TIP_CFG[id]) return false;
    tipHide();
    const t = el('div', 'tip feat');
    t.setAttribute('role', 'dialog'); t.setAttribute('aria-modal', 'false'); t.setAttribute('aria-labelledby', 'tip-title'); t.setAttribute('aria-live', 'polite');
    const tt = el('div', 'tt', T('tip.' + id + '.t')); tt.id = 'tip-title';
    const act = el('div', 'tact');
    const ok = el('button', 'btn sm', T('tip.ok')); ok.type = 'button'; ok.addEventListener('click', tipOkClick);
    const later = el('button', 'btn sm no', T('tip.later')); later.type = 'button'; later.addEventListener('click', tipHide);
    act.append(ok, later);
    t.append(tt, el('div', 'tb', T('tip.' + id + '.b')), act);
    t.style.visibility = 'hidden'; t.style.left = '0px'; t.style.top = '0px';
    document.body.append(t);
    if (!tipPlace(t, id)) { t.remove(); return false; }
    t.style.visibility = '';
    tipEl = t; tipShownId = id;
    return true;
  }
  async function tipsLoad() {
    let r; try { r = await window.maru.tipsGet(); } catch (x) { r = null; }
    const tk = r && r.trick && typeof r.trick === 'object' ? r.trick : {};
    const obj = (o) => (o && typeof o === 'object' ? o : {});
    tipsState = r && typeof r === 'object' ? { enabled: r.enabled === true, off: r.off === true, seen: obj(r.seen), trick: { seen: obj(tk.seen), used: obj(tk.used) } } : { enabled: false, off: false, seen: {}, trick: { seen: {}, used: {} } };
    return tipsState;
  }
  // 화면의 사실: 개수는 마지막 패널 값, 대화의 사실은 지금 보는 작업 공간 것
  function tipsFacts() {
    const p = typeof lastPanels !== 'undefined' ? lastPanels : null;
    const targets = {}; for (const id of Lib.TIP_IDS) targets[id] = !!tipTarget(id);
    return {
      memories: p && p.level ? p.level.memories : 0,
      level: p && p.level ? p.level.level : 1,
      todos: p && Array.isArray(p.todos) ? p.todos.length : 0,
      projects: p && Array.isArray(p.projects) ? p.projects.length : 0,
      replyCount: activeId ? (tipSent.get(activeId) || 0) : 0,
      precompact: !!activeId && readSessSrc() === 'precompact',
      memViewOpen: detailOpen && detailMode === 'memory',
      targets,
    };
  }
  // 다른 안내와 겹치면 미룬다: 확인·입력 창, 메뉴, 첫 만남·첫 설정, 질문·권한 카드, 업데이트 창, 마루가 답을 쓰는 중
  function tipsBlockers() {
    const ux = activeId ? readUx() : '';
    return {
      modal: modalOpen() || menuOpen,
      meeting: su.open || startMeetShow || !$('meet-banner').hidden || ob.armed || !!ob.tip, // 첫 만남의 신뢰 질문 말풍선이 떠 있는 동안도 막는다
      ask: ux === 'waiting' || !!readAskId,
      update: updOpen,
      busy: ux === 'busy',
    };
  }
  async function tipsEval() {
    if (typeof startShown !== 'undefined' && startShown) trickStartEval(); // 시작 화면이 보이면 오늘의 재주 단추를 정한다(tricks.md R11)
    if (tipBusy) return;
    if (tipEl) { const b = tipsBlockers(); if (b.modal || !tipTarget(tipShownId)) tipHide(); else tipPlace(tipEl, tipShownId); return; }
    tipBusy = true;
    try {
      if (!tipsState) await tipsLoad();
      if (!tipsState.enabled || tipsState.off) return;
      let r = null; try { r = await window.maru.tipsPick(tipsFacts(), tipsBlockers()); } catch (x) { r = null; }
      if (r && typeof r.id === 'string') featTipShow(r.id);
    } finally { tipBusy = false; }
  }
  // 그 기능을 썼다: 그 소개가 떠 있으면 닫고 본 것으로 적는다. 아니면 쓴 기능으로만 적는다(조건을 채울 때 소개 없이 본 것이 된다)
  function tipsUsed(id) {
    if (!TIP_CFG[id]) return;
    if (tipShownId === id) tipOkClick();
    window.maru.tipsUsed(id).catch(() => { /* 무시 */ });
  }
  function tipsNoteSend(id, withReply) {
    if (!id) return;
    tipSent.set(id, (tipSent.get(id) || 0) + 1);
    if (withReply) tipsUsed('reply');
  }
  window.addEventListener('resize', () => { if (tipEl && !tipPlace(tipEl, tipShownId)) tipHide(); });

  // ---- 사용법 안내 창(메뉴 「사용법 안내…」): 소개 전부를 보이고 「보기」는 그 자리에 띄운다. 하루 개수에 세지 않는다(pick 을 거치지 않는다) ----
  const tgEl = () => $('dlg-tips');
  function tipsBlockedText(id) {
    if (id === 'proj' && !(typeof lastPanels !== 'undefined' && lastPanels && Array.isArray(lastPanels.projects) && lastPanels.projects.length > 0)) return T('tipg.blocked.proj');
    if (id === 'reply' && !tipTarget('reply')) return T('tipg.blocked.reply');
    return '';
  }
  async function tipsGuideShow(id) {
    closeModal(tgEl());
    if (id === 'memfix') { try { await openMemory('list'); } catch (x) { /* 무시 */ } }
    featTipShow(id);
  }
  async function tipsGuideOpen() {
    if (modalOpen()) return;
    const st = await tipsLoad();
    const list = $('tg-list'); list.replaceChildren();
    for (const id of Lib.TIP_IDS) {
      const seen = !!st.seen[id]; const why = tipsBlockedText(id);
      const row = el('div', 'gd-row' + (id === 'memfix' ? ' sub' : ''));
      const mk = el('span', 'gd-mk'); if (seen) mk.append(el('span', null, '✓')); else mk.append(el('i'));
      mk.append(el('span', 'sr-only', T(seen ? 'tipg.seen' : 'tipg.unseen')));
      const desc = why || T('tip.' + id + '.b');
      const dd = el('span', 'gd-d', desc); dd.title = desc;
      const tx = el('div', 'gd-tx'); tx.append(el('span', 'gd-n', T('tip.' + id + '.t')), dd);
      const b = el('button', 'btn sm', T('tipg.show')); b.type = 'button'; b.disabled = why !== ''; b.addEventListener('click', () => tipsGuideShow(id));
      row.append(mk, tx, b); list.append(row);
    }
    trickGuideRows(list, st);
    if (st.off) list.append(el('p', 'hint', T('tipg.off')));
    tipHide();
    openModal(tgEl(), $('tg-close'));
  }
  $('tg-close').addEventListener('click', () => closeModal(tgEl()));
  async function tipsToggle() {
    if (!tipsState) await tipsLoad();
    let r; try { r = await window.maru.tipsSetOff(!tipsState.off); } catch (x) { r = null; }
    if (r && r.ok === true) { tipsState.off = r.off === true; if (tipsState.off) tipHide(); }
  }
  const tipsMenuShown = () => !tipsState || tipsState.enabled;

  // ---- 오늘의 재주(docs/specs/tricks.md): 하루에 하나, 그날 첫 답이 끝나면 그 답 아래에 카드를 붙인다. 고르는 일은 main(tips:trick) ----
  let trickToday = null; // { id, again, n, dots, last }: 오늘의 칸(시작 화면의 단추가 쓴다). null 이면 정해지지 않았다
  let trickCur = null; // 붙인 카드: { id, ws, turn(그 턴 사용자 말의 시각), el }. 이 앱 실행 동안만 있다(대화 기록에 남지 않는다)
  let trickBusy = false; let trickAskAt = 0;
  const trickUx = new Map(); // 작업 공간 id -> 지난번 ux(작업 중에서 쉬는 중으로 바뀐 때를 알아본다)
  const trickIdOk = (id) => typeof id === 'string' && Lib.TRICK_IDS.includes(id);
  // @MX:ANCHOR [trick-card] 오늘의 재주 카드와 점 줄 그리기(접근성 라벨 role=img, 색은 변수만)
  // @MX:SPEC docs/specs/tricks.md
  function trickDotsEl(dots, n) {
    const d = el('div', 'trick-dots'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', T('trick.aria', { n }));
    dots.forEach((s, i) => {
      if (i > 0) d.append(el('span', 'tl' + (dots[i - 1] === 'past' ? ' on' : '')));
      const c = el('span', 'td ' + s); c.setAttribute('aria-hidden', 'true');
      if (s === 'past') c.textContent = '✓'; else if (s === 'today') c.textContent = '🐾';
      d.append(c);
    });
    return d;
  }
  function trickCard(r) {
    const c = el('div', 'trick-card'); c.setAttribute('role', 'group'); c.setAttribute('aria-label', T('trick.label'));
    c.append(el('div', 'trick-label', T('trick.label')), el('div', 'trick-t', T('trick.' + r.id + '.t')));
    c.append(el('div', 'trick-d', r.last ? T('trick.finale') : T('trick.eg', { text: T('trick.' + r.id + '.ex') })));
    c.append(trickDotsEl(r.dots, r.n));
    const act = el('div', 'trick-act');
    const ok = el('button', 'btn sm', T('trick.try')); ok.type = 'button'; ok.addEventListener('click', () => trickTry(r.id));
    const later = el('button', 'btn sm no', T('trick.later')); later.type = 'button'; later.addEventListener('click', () => trickLater(r.id));
    act.append(ok, later, el('span', 'trick-n', T('trick.n', { n: r.n })));
    c.append(act);
    return c;
  }
  // 입력창에 예시 문장을 채우고 초점을 준다(보내지 않는다). 쓰던 글·첨부가 있으면 덮지 않고 초점만 준다
  function trickFill(id) {
    if (typeof readTa === 'undefined' || !activeId || readEl.hidden) return false;
    const busy = readSending || readAtts.length > 0 || readPasteCards().length > 0;
    if (Lib.startFillVerdict({ value: readTa.value, last: roleLast, busy }) === 'fill') { roleLast = T('trick.' + id + '.ex'); readTa.value = roleLast; readNoteKey = ''; readFitTa(); renderReadInput(); }
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    return true;
  }
  // 「해 보기」(카드·시작 화면 단추·사용법 안내 창): 채우고, 씀으로 적고, 카드는 접는다
  function trickTry(id) {
    if (!trickIdOk(id)) return;
    closeModal(tgEl());
    trickFill(id);
    window.maru.tipsTrickUsed(id).catch(() => { /* 무시 */ });
    if (tipsState && tipsState.trick) tipsState.trick.used[id] = new Date().toISOString();
    if (trickCur && trickCur.id === id) trickCur.el.classList.add('collapsed');
    if (trickToday && trickToday.id === id) { trickToday = null; startExSig = ''; startSync(); }
  }
  // 「다음에」: 봄을 되돌려 내일 같은 칸을 다시 보인다. 카드는 닫는다
  function trickLater(id) {
    if (!trickIdOk(id)) return;
    window.maru.tipsTrickLater(id).catch(() => { /* 무시 */ });
    if (tipsState && tipsState.trick) delete tipsState.trick.seen[id];
    if (trickCur && trickCur.id === id) { trickCur.el.remove(); trickCur = null; }
    if (trickToday && trickToday.id === id) { trickToday = null; startExSig = ''; startSync(); }
  }
  // readRender 가 부른다: 카드를 붙인 답 바로 아래에 같은 노드를 다시 둔다(다시 그려도 사라지지 않고 접힘도 그대로). it 이 null 이면 목록 끝
  // 카드는 붙인 턴(그 턴 사용자 말의 시각 turn)의 마지막 항목 아래에 둔다. 사용자 말의 시각은 살아 있는 답이 기록으로 바뀌어도 그대로다
  function trickSlot(frag, it, turnAt, nx) {
    if (!trickCur || trickCur.ws !== readCurId || frag.includes(trickCur.el)) return;
    if (it) { if (trickCur.turn !== null && turnAt === trickCur.turn && (!nx || nx.role === 'user')) frag.push(trickCur.el); return; }
    frag.push(trickCur.el); // 그 턴을 못 찾으면 맨 아래
  }
  function trickAttach(r, card) { // card: 다른 카드(마루 리캡 알림)를 같은 자리에 둘 때
    if (trickCur || !activeId || readCurId !== activeId || readEl.hidden) return false;
    let turn = null;
    for (let i = readItems.length - 1; i >= 0; i--) { const x = readItems[i]; if (x && x.role === 'user' && Number.isFinite(x.at)) { turn = x.at; break; } }
    trickCur = { id: r.id, ws: activeId, turn, el: card || trickCard(r) };
    readRender();
    return true;
  }
  const trickClean = (r) => ({ id: r.id, again: r.again === true, n: Number.isInteger(r.n) ? Math.max(1, Math.min(r.n, 6)) : 1, dots: Array.isArray(r.dots) && r.dots.length === 6 ? r.dots.map((s) => (s === 'past' || s === 'today' ? s : 'rest')) : Lib.TRICK_IDS.map((x) => (x === r.id ? 'today' : 'rest')), last: r.last === true, fake: r.fake === true });
  const trickDayKey = () => { const d = new Date(); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  let trickDay = trickDayKey();
  // 날짜가 바뀌면 어제의 카드와 시작 단추를 거둔다(오늘의 칸을 새로 정한다)
  function trickRollDay() {
    const k = trickDayKey(); if (k === trickDay) return;
    trickDay = k; trickToday = null; trickAskAt = 0; startExSig = '';
    if (trickCur) { trickCur.el.remove(); trickCur = null; if (!readEl.hidden) readRender(); }
    startSync();
  }
  // kind 'start': 시작 화면 단추만 정한다(peek: main 은 봄으로 적지 않는다). 'turn': 답이 끝났을 때 main 이 고르고 봄으로 적으면 카드를 붙인다
  async function trickEval(kind) {
    if (trickBusy) return;
    trickBusy = true;
    try {
      trickRollDay();
      if (kind === 'turn' && await rcOffer()) return; // 마루 리캡 알림(recap.md R4)이 먼저다
      if (!tipsState) await tipsLoad();
      if (!tipsState.enabled || tipsState.off) return;
      const peek = kind === 'start';
      let r = null;
      try { const x = await window.maru.tipsTrick(tipsFacts(), tipsBlockers(), { peek }); if (x && trickIdOk(x.id)) r = trickClean(x); } catch (e) { r = null; }
      if (!r) return;
      if (!trickToday || trickToday.id !== r.id) { trickToday = r; startExSig = ''; startSync(); }
      if ((r.fake || (!peek && !r.again)) && !trickCur) trickAttach(r); // 시험 모드(MARU_APP_UI=trick)는 바로 붙인다
    } finally { trickBusy = false; }
  }
  function trickStartEval() { // 시작 화면이 보일 때: 30초에 한 번까지만 묻는다
    trickRollDay();
    if (trickToday || Date.now() - trickAskAt < 30000) return;
    trickAskAt = Date.now(); trickEval('start');
  }
  // readTick 이 매초 부른다: 작업 중이던 세션이 쉬는 중으로 바뀐 순간(답이 끝나 기다리는 때) 한 번 판정한다
  function trickWatch() {
    if (!activeId) return;
    const ux = readUx(); const prev = trickUx.get(activeId); trickUx.set(activeId, ux);
    if (prev === 'busy' && ux === 'idle') trickEval('turn');
  }
  // 시작 화면 예시 줄 맨 앞에 더할 단추(없으면 null)
  function trickStartEx() {
    if (!trickToday || (tipsState && tipsState.trick && tipsState.trick.used[trickToday.id])) return null;
    return { key: 'trick.' + trickToday.id + '.ex', icon: '🐾', trick: trickToday.id };
  }
  // 사용법 안내 창의 「오늘의 재주」 구역: 여섯 개를 모두 보인다(봄·씀은 ✓). 이 창의 「해 보기」는 하루 한도에 세지 않는다(pick 을 거치지 않는다)
  function trickGuideRows(list, st) {
    list.append(el('h3', 'gd-sec', T('trick.label')));
    const tk = st.trick || { seen: {}, used: {} };
    for (const id of Lib.TRICK_IDS) {
      const done = !!tk.seen[id] || !!tk.used[id];
      const row = el('div', 'gd-row');
      const mk = el('span', 'gd-mk'); if (done) mk.append(el('span', null, '✓')); else mk.append(el('i'));
      mk.append(el('span', 'sr-only', T(done ? 'tipg.seen' : 'tipg.unseen')));
      const desc = T('trick.eg', { text: T('trick.' + id + '.ex') });
      const dd = el('span', 'gd-d', desc); dd.title = desc;
      const tx = el('div', 'gd-tx'); tx.append(el('span', 'gd-n', T('trick.' + id + '.t')), dd);
      const b = el('button', 'btn sm', T('trick.try')); b.type = 'button'; b.addEventListener('click', () => trickTry(id));
      row.append(mk, tx, b); list.append(row);
    }
  }
