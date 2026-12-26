'use strict';
// @MX:NOTE 렌더러 앱 안 알림: 창 오른쪽 위 토스트(밀려 들어왔다 사라짐), 머리줄 종 단추와 모아 보기, 알림을 누르면 그 자리(세션·승인함·기억·예약)로 간다
// @MX:SPEC docs/specs/notices.md
  // ---- 토스트: 앱이 앞에 있을 때 main 이 보낸 알림(notice:toast). 글은 모두 textContent 로만 그린다 ----
  let ntStack = []; // [{ key, e, card, timer, left, t0 }] 새것이 앞
  let ntMore = 0; // 상한을 넘어 겹친 장으로 밀린 수(「N개 더」)
  let ntOpen = false; let ntSeenBase = ''; let ntListKey = ''; let ntIb = null;
  let ntTab = 'need'; let ntPrefsOn = false; // 모아 보기 탭(나에게 필요한 것·전체)과 설정 화면(R13)
  const ntPf = () => (ntIb && ntIb.noticePrefs) || Lib.noticePrefs(null);
  let ntF = { space: '', ws: '', cls: '' }; // 모아 보기 거르기(R17): 칸·세션·종류. 패널을 열 때마다 비운다
  // 세션별 알림 설정(R16): 작업 공간 메뉴의 「알림」과 목록 표시가 쓴다
  function ntWsPref(id) { const p = (ntIb && ntIb.noticeWsPrefs) || {}; return Object.prototype.hasOwnProperty.call(p, id) ? p[id] : null; }
  async function ntWsPrefSet(id, mode) {
    let r = null; try { r = await window.maru.noticeWsPrefs(id, mode); } catch (x) { r = null; }
    if (!(r && r.ok)) return false;
    if (ntIb) ntIb = { ...ntIb, noticeWsPrefs: r.wsPrefs };
    renderWs();
    return true;
  }
  const ntStackEl = $('nt-stack');
  function ntFace(e, inPanel) {
    const w = e.ws ? wsList.find((x) => x.id === e.ws) : null;
    const root = wsList.find((x) => !x.parentId && !x.kidOf);
    const breed = w ? Lib.dogBreed(w) : e.ws ? Lib.dogBreed({ id: e.ws, breed: e.breed }) : root ? Lib.dogBreed(root) : Lib.dogBreed(null);
    const f = el('span', 'nt-face dog'); f.setAttribute('aria-hidden', 'true'); f.dataset.breed = breed;
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('focusable', 'false');
    const us = document.createElementNS('http://www.w3.org/2000/svg', 'use'); us.setAttribute('href', '#dog-' + breed); sv.append(us); f.append(sv);
    if (!inPanel && (e.code === 'appr' || e.wait)) f.append(el('span', 'nt-badge', '!')); // 모아 보기에서는 종류 꼬리표가 같은 뜻이라 뺀다
    return f;
  }
  // 알림 한 건의 몸통(얼굴·머리·시각·두 줄). 토스트와 모아 보기가 같이 쓴다
  // 맡긴 절차의 때 알림은 끝난 일이 아니라 할 일이다: 태그 글자만 바꾼다
  const ntTag = (e) => (e && e.code === 'notice.sched' && e.due === true ? T('notice.tag.due') : T('notice.tag.' + Lib.noticeClass(e)));
  function ntBody(e, tx, at, tag) {
    const box = el('span', 'nt-b');
    const top = el('span', 'nt-top'); top.append(el('span', 'nt-head', tx.head));
    if (e.space && e.space !== 'me') { const nm = typeof spNameOf === 'function' ? spNameOf(e.space) : ''; if (nm) top.append(el('span', 'nt-sp', nm)); }
    const tm = el('span', 'nt-at', at ? agoText(at) : T('inbox.ago.now')); if (at) tm.title = at; top.append(tm);
    box.append(top);
    if (tx.l1 || tag) { const l1 = el('span', 'nt-l1'); if (tag) { const c = Lib.noticeClass(e); l1.append(el('span', 'nt-tag t-' + c, ntTag(e))); } l1.append(document.createTextNode(tx.l1 || '')); box.append(l1); }
    if (tx.l2) box.append(el('span', 'nt-l2', tx.l2));
    return box;
  }
  const ntKeyOf = (e) => (e.code === 'notice.turn' && e.ws ? 'ws:' + e.ws : e.key || e.id || e.code + ':' + e.at);
  function ntToast(e) {
    if (!e || typeof e !== 'object') return;
    if (e.code === 'notice.recap' && e.target && rcSeeing(e.target)) return; // 리캡 창에서 이미 보고 있다(목록에는 남는다)
    const tx = Lib.noticeText(e, T); const key = ntKeyOf(e);
    const card = el('div', 'nt-card nt-in'); card.dataset.key = key;
    const main = el('button', 'nt-main'); main.type = 'button'; main.append(ntFace(e), ntBody(e, tx, e.at, true));
    main.setAttribute('aria-label', [tx.head, ntTag(e), tx.l1, tx.l2].filter(Boolean).join(' · '));
    main.addEventListener('click', () => { ntDrop(key); ntGo(tx.target); });
    const x = el('button', 'nt-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', T('notice.toast.close')); x.addEventListener('click', () => ntDrop(key));
    card.append(main, x);
    if (tx.act) { const a = el('button', 'btn ' + (tx.appr ? 'primary nt-act appr' : 'ghost nt-act'), tx.act); a.type = 'button'; a.addEventListener('click', () => { ntDrop(key); if (tx.start) ntStart(tx); else ntGo(tx.target); }); card.append(a); }
    if (tx.act2) { const u = el('button', 'btn ghost nt-act', tx.act2); u.type = 'button'; u.addEventListener('click', () => { ntDrop(key); ntUndoSkill(tx.target); }); const prev = card.lastElementChild; if (tx.act && prev && prev.classList.contains('nt-act')) { const g = el('div', 'nt-acts'); prev.replaceWith(g); g.append(prev, u); } else card.append(u); }
    const old = ntStack.find((s) => s.key === key); if (old) { clearTimeout(old.timer); old.card.remove(); }
    const merged = Lib.noticeToastMerge(ntStack.map((s) => ({ key: s.key, s })), { key, s: null }).map((m) => m.s);
    const item = { key, e, card, timer: 0, left: tx.appr || e.wait ? Lib.NOTICE_TOAST_LONG_MS : Lib.NOTICE_TOAST_MS, t0: 0 };
    ntStack = [item, ...merged.filter(Boolean)];
    while (ntStack.length > Lib.NOTICE_TOAST_SHOW) { const s = ntStack.pop(); clearTimeout(s.timer); s.card.remove(); ntMore++; }
    $('nt-live').textContent = [tx.head, tx.l1].filter(Boolean).join(' · ');
    ntRender(); ntArm(item);
  }
  function ntArm(s) { clearTimeout(s.timer); if (ntHover) return; s.t0 = Date.now(); s.timer = setTimeout(() => ntDrop(s.key), Math.max(800, s.left)); }
  function ntPause() { const now = Date.now(); for (const s of ntStack) { if (s.timer) { clearTimeout(s.timer); s.timer = 0; s.left -= now - s.t0; } } }
  function ntDrop(key) {
    const s = ntStack.find((x) => x.key === key); if (!s) return;
    clearTimeout(s.timer); ntStack = ntStack.filter((x) => x !== s);
    s.card.classList.remove('nt-in'); s.card.classList.add('nt-out');
    const gone = () => { s.card.remove(); };
    s.card.addEventListener('animationend', gone, { once: true }); setTimeout(gone, 260); // 움직임 줄이기에서는 animationend 가 오지 않는다
    if (!ntStack.length) ntMore = 0;
    ntRender();
  }
  function ntRender() {
    for (const s of ntStack) if (s.card.parentNode !== ntStackEl) ntStackEl.prepend(s.card);
    ntStack.forEach((s, i) => { s.card.style.order = String(i); });
    let more = ntStackEl.querySelector('.nt-more');
    if (ntMore > 0 && ntStack.length) {
      if (!more) { more = el('button', 'nt-more'); more.type = 'button'; more.addEventListener('click', () => { ntClearToasts(); ntPanel(true); }); ntStackEl.append(more); }
      more.textContent = T('notice.more', { n: ntMore }); more.style.order = '99';
    } else if (more) more.remove();
    ntStackEl.classList.toggle('stacked', ntMore > 0);
  }
  function ntClearToasts() { for (const s of ntStack) { clearTimeout(s.timer); s.card.remove(); } ntStack = []; ntMore = 0; ntRender(); }
  let ntHover = false;
  ntStackEl.addEventListener('mouseenter', () => { ntHover = true; ntPause(); });
  ntStackEl.addEventListener('mouseleave', () => { ntHover = false; if (!ntStackEl.contains(document.activeElement)) for (const s of ntStack) ntArm(s); });
  ntStackEl.addEventListener('focusin', () => { ntHover = true; ntPause(); });
  ntStackEl.addEventListener('focusout', (ev) => { if (ntStackEl.contains(ev.relatedTarget)) return; ntHover = false; for (const s of ntStack) ntArm(s); });
  // 기억 토스트(renderer.js 의 #mem-toast)도 같은 자리에 쌓는다: 동작은 그대로, 놓이는 곳만 이 묶음 맨 위
  { const mt = $('mem-toast'); if (mt) ntStackEl.prepend(mt); }

  // ---- 누르면 그 자리로: 세션은 그 작업 공간(다른 칸이면 칸도 바뀐다), 승인은 승인함의 그 항목, 기억은 기억 보기, 예약은 예약 상세 ----
  // @MX:ANCHOR [notice-go] 알림을 눌렀을 때 갈 곳. 토스트·모아 보기·맥 알림(notice:go)이 같이 쓴다
  // @MX:SPEC docs/specs/notices.md
  async function ntGo(tg) {
    const t = Lib.noticeTarget(tg); if (!t) return;
    if (t.t !== 'bell') ntPanel(false);
    if (t.t === 'ws') { if (detailOpen) closeDetail(false); try { await window.maru.activateWorkspace(t.id); } catch (x) { /* 무시 */ } syncWs(); return; }
    if (t.t === 'appr') { if (t.kind === 'decision') wgShowInbox(); else openInboxDetail(t.kind, t.slug); return; }
    if (t.t === 'mem') { const p = detailOpen && detailMode === 'memory' ? memView.show('list') : openMemory('list'); if (t.slug) Promise.resolve(p).then(() => memView.selectSlug(t.slug)); return; }
    if (t.t === 'sched') { openSchedDetail(t.id); return; }
    if (t.t === 'skill') { if (detailOpen) closeDetail(false); if (t.space !== spCur) await spGo(t.space); if (t.space === spCur) openLearned(t.id); return; }
    if (t.t === 'recap') { if (rcSeeing(t)) return; if (rcOpen()) rcClose(); if (modalOpen()) return; if (detailOpen) closeDetail(false); if (t.space !== spCur) await spGo(t.space); if (t.space === spCur) openRecap(t.id); return; }
    ntPanel(true);
  }
  async function ntUndoSkill(tg) { const t = Lib.noticeTarget(tg); if (!t || t.t !== 'skill') return; ntPanel(false); try { await window.maru.noticeSkill(t.space, t.id); } catch (x) { /* 무시 */ } }
  // 맡긴 절차 알림의 「시작」: 입력줄을 채우기만 한다. 못 채우면 까닭이 보이는 예약 상세로 간다
  async function ntStart(tx) { ntPanel(false); let r; try { r = await window.maru.routineStart(tx.start); } catch (x) { r = null; } if (!r || !r.ok) ntGo(tx.target); }
  window.maru.onNoticeToast((e) => ntToast(e));
  window.maru.onNoticeGo((t) => ntGo(t));

  // ---- 모아 보기: 머리줄 오른쪽 끝 종 단추. 승인 대기(맨 위) + 지나간 알림(오늘·어제·이전) ----
  const NT_ROWS_MAX = 120;
  let ntFake = false; let ntIbDevWs = {}; // 시험 전용(ntDev): 지어낸 목록을 폴링이 덮지 않게
  function ntSync(ib, dev) {
    if (!ib || (ntFake && !dev)) return; ntIb = ib;
    const pf = ib.noticePrefs || Lib.noticePrefs(null);
    const n = ib.notifications.filter((e) => e.fresh && Lib.noticeLevel(e, pf) === 'on').length + (pf.appr === 'on' ? ib.approvals.length : 0); // 점: 「알림」 종류의 새 알림 또는 승인 대기(R13, 승인을 낮추면 세지 않는다)
    const b = $('nt-bell'); $('nt-dot').hidden = n === 0;
    b.setAttribute('aria-label', n ? T('notice.bell.aria.n', { n }) : T('notice.bell.aria'));
    if (ntOpen) { ntRenderList(); if (ib.unseen) ntMarkSeen(); }
  }
  let ntSeenSent = '';
  async function ntMarkSeen() {
    const ib = ntIb; if (!ib || !ib.unseen) return;
    const newest = ib.notifications.reduce((m, e) => (e.at > m ? e.at : m), ''); if (newest === ntSeenSent) return; ntSeenSent = newest;
    try { const r = await window.maru.inboxMarkSeen(); if (!(r && r.ok)) ntSeenSent = ''; } catch (x) { ntSeenSent = ''; }
  }
  function ntRow(e) {
    const tx = Lib.noticeText(e, T); const fresh = e.fresh || (ntSeenBase && e.at >= ntSeenBase);
    const quiet = Lib.noticeLevel(e, ntPf()) !== 'on'; // 「목록만」 종류는 「전체」에서 한 줄짜리로
    const row = el('div', 'nt-row' + (fresh ? ' fresh' : '') + (quiet ? ' quiet' : ''));
    const go = tx.target && tx.target.t !== 'bell';
    const main = el(go ? 'button' : 'div', 'nt-main'); if (go) { main.type = 'button'; main.addEventListener('click', () => ntGo(tx.target)); }
    main.append(ntFace(e, true));
    if (e.code === 'decision.auto') { const b = ntBody(e, { head: tx.head, l1: '', l2: '' }, e.at, true); b.append(inboxDecBody(e)); main.append(b); } // 「되돌리기」 단추가 있는 결정 줄(renderer-done.js)
    else main.append(ntBody(e, quiet ? { ...tx, l2: '' } : tx, e.at, true));
    if (fresh) { const d = el('span', 'nt-new'); d.setAttribute('aria-hidden', 'true'); main.append(d); }
    main.setAttribute('aria-label', (fresh ? T('inbox.new') + ': ' : '') + [tx.head, ntTag(e), tx.l1, tx.l2].filter(Boolean).join(' · '));
    row.append(main);
    if (tx.start) { const s = el('button', 'btn ghost nt-act', tx.act); s.type = 'button'; s.addEventListener('click', () => ntStart(tx)); row.append(s); }
    if (tx.act2) { const u = el('button', 'btn ghost nt-act', tx.act2); u.type = 'button'; u.addEventListener('click', () => ntUndoSkill(tx.target)); row.append(u); }
    return row;
  }
  function ntRenderList() {
    const ib = ntIb; if (!ib) return;
    const pf = ntPf();
    const key = JSON.stringify([ib.approvals.map((a) => [a.kind, a.slug, a.name]), ib.notifications.map((e) => [e.at, e.code, e.id, e.fresh, e.undone]), ntSeenBase, lang, new Date().getMinutes(), ntTab, pf, ntF]);
    if (key === ntListKey) return; ntListKey = key;
    const box = $('nt-list'); const keep = document.activeElement && box.contains(document.activeElement) ? document.activeElement.closest('.nt-row,.nt-apv') : null; const keepIdx = keep ? [...box.querySelectorAll('.nt-row,.nt-apv')].indexOf(keep) : -1;
    box.replaceChildren();
    const apShow = (ntTab === 'all' || pf.appr === 'on') && !ntF.space && !ntF.ws && (!ntF.cls || ntF.cls === 'appr'); // 승인을 「목록만」으로 낮추면 「전체」에만(R13). 칸·세션으로 거르면 승인은 뺀다(R17)
    if (apShow && ib.approvals.length) {
      box.append(el('div', 'nt-day', T('notice.sec.appr') + ' · ' + ib.approvals.length));
      for (const a of ib.approvals) {
        const e = { code: 'appr', kind: a.kind, slug: a.slug, name: a.name }; const tx = Lib.noticeText(e, T);
        const row = el('div', 'nt-apv'); const m = el('button', 'nt-main'); m.type = 'button';
        m.append(ntFace(e, true), ntBody(e, { head: tx.l1, l1: a.description || '', l2: '' }, '', true));
        m.querySelector('.nt-at').remove();
        m.addEventListener('click', () => ntGo(tx.target)); row.append(m); box.append(row);
      }
    }
    ntFiltersSync(ib);
    const fOn = !!(ntF.space || ntF.ws || ntF.cls);
    const shown = fOn ? Lib.noticeFilter(ib.notifications, ntF) : ib.notifications;
    const need = shown.filter((e) => Lib.noticeLevel(e, pf) === 'on');
    const quiet = shown.length - need.length;
    const apF = !ntF.space && !ntF.ws && (!ntF.cls || ntF.cls === 'appr') ? ib.approvals.length : 0; // 거르기에 맞는 승인 대기 수
    $('nt-n-need').textContent = String(need.length + (pf.appr === 'on' ? apF : 0)); $('nt-n-all').textContent = String(shown.length + apF);
    const list = (ntTab === 'need' ? need : shown).slice(0, NT_ROWS_MAX);
    if (!list.length && !(apShow && ib.approvals.length)) box.append(el('div', 'empty', T(ntTab === 'need' && quiet ? 'notice.empty.need' : 'notice.empty')));
    let day = '';
    for (const e of list) {
      const d = Lib.noticeDay(e.at); if (d !== day) { day = d; box.append(el('div', 'nt-day', T('notice.day.' + d))); }
      box.append(ntRow(e));
    }
    if (ntTab === 'need' && quiet > 0) { // 「나에게 필요한 것」 바닥: 조용한 알림은 「전체」에만 있다고 알린다
      const h = el('div', 'nt-hidden'); h.append(el('span', '', T('notice.hidden', { n: quiet })));
      const go = el('button', 'nt-hidden-go', T('notice.hidden.go')); go.type = 'button'; go.addEventListener('click', () => ntSetTab('all', true));
      h.append(go); box.append(h);
    }
    if (keepIdx >= 0) { const r = box.querySelectorAll('.nt-row,.nt-apv')[keepIdx]; const f = r && r.querySelector('button'); if (f) f.focus(); }
  }
  function ntPanel(on) {
    if (on === ntOpen) { if (on) { const f = $('nt-list').querySelector('button'); if (f) f.focus(); } return; }
    ntOpen = on; const p = $('nt-panel'); p.hidden = !on; $('nt-bell').setAttribute('aria-expanded', String(on));
    if (on) {
      ntClearToasts(); ntTab = 'need'; ntF = { space: '', ws: '', cls: '' }; ntTabsSync(); ntShowPrefs(false); // 열 때마다 「나에게 필요한 것」으로
      ntSeenBase = ntIb ? ntIb.notifications.filter((e) => e.fresh).map((e) => e.at).sort()[0] || '' : ''; // 연 동안은 방금 새것이던 줄을 표시해 둔다
      ntListKey = ''; ntRenderList(); ntMarkSeen();
      const f = $('nt-list').querySelector('button') || $('nt-close'); f.focus();
    } else { ntSeenBase = ''; $('nt-note').textContent = ''; }
  }
  $('nt-bell').addEventListener('click', () => ntPanel(!ntOpen));
  // 작업 공간 메뉴의 「알림」: 메뉴 내용을 이 세션의 알림 고르기로 바꾼다(notices R16)
  function wsNoticeOpts(menu, id) {
    const cur = (ntWsPref(id) || {}).m || 'default';
    const mh = el('div', 'mh', T('ws.notice.head')); mh.setAttribute('role', 'none'); menu.replaceChildren(mh);
    for (const m of ['default', 'need', 'all', 'list', 'mute']) {
      const b = el('button', 'mi' + (m === cur ? ' on' : ''), T('ws.notice.m.' + m)); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(m === cur)); b.dataset.k = 'n-' + m;
      b.addEventListener('click', async (e) => { e.stopPropagation(); closeWsMenu(true); await ntWsPrefSet(id, m); });
      menu.append(b);
    }
    (menu.querySelector('[aria-checked="true"]') || menu.querySelector('[role=menuitemradio]')).focus();
  }
  // 세션별 알림 설정이 있는 작업 공간의 이름 옆 작은 표시(R16). 없으면 null
  function ntWsTag(id) {
    const np = ntWsPref(id); if (!np) return null;
    const ni = el('span', 'ws-nmode', T('ws.notice.tag.' + np.m)); ni.setAttribute('aria-hidden', 'true');
    if (np.m === 'mute') ni.title = T('ws.notice.until', { t: new Date(np.until).toLocaleTimeString(lang === 'en' ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' }) });
    return ni;
  }
  // ---- 거르기 칩(R17): 칸·세션·종류. 고를 것은 목록에 있는 칸·세션만 ----
  let ntFKey = '';
  function ntFiltersSync(ib) {
    const o = Lib.noticeFilterOpts(ib.notifications);
    if (ntF.space && !o.spaces.includes(ntF.space)) ntF.space = ''; // 목록에서 사라진 값은 모두로
    if (ntF.ws && !o.ws.some((x) => x.id === ntF.ws)) ntF.ws = '';
    const k = JSON.stringify([o, ntF, lang]); if (k === ntFKey) return; ntFKey = k;
    const spName = (sp) => (sp === 'me' ? T('notice.f.me') : (typeof spNameOf === 'function' && spNameOf(sp)) || sp);
    const fill = (id, label, opts, val) => {
      const s = $(id); s.replaceChildren(); s.setAttribute('aria-label', label);
      for (const [v, t] of opts) { const op = document.createElement('option'); op.value = v; op.textContent = t; s.append(op); }
      s.value = val; s.classList.toggle('on', !!val); s.hidden = opts.length < 2;
    };
    fill('nt-f-space', T('notice.f.space'), [['', T('notice.f.space') + ': ' + T('notice.f.all')], ...(o.spaces.length > 1 ? o.spaces.map((sp) => [sp, spName(sp)]) : [])], ntF.space);
    fill('nt-f-ws', T('notice.f.ws'), [['', T('notice.f.ws') + ': ' + T('notice.f.all')], ...o.ws.map((x) => [x.id, x.name])], ntF.ws);
    fill('nt-f-cls', T('notice.f.cls'), [['', T('notice.f.cls') + ': ' + T('notice.f.all')], ...Lib.NOTICE_CLASSES.map((c) => [c, T('notice.cls.' + c)])], ntF.cls);
  }
  for (const [id, k] of [['nt-f-space', 'space'], ['nt-f-ws', 'ws'], ['nt-f-cls', 'cls']]) $(id).addEventListener('change', (ev) => { ntF = { ...ntF, [k]: ev.target.value }; ntFKey = ''; ntListKey = ''; ntRenderList(); });
  // ---- 탭과 설정 화면(R13) ----
  function ntTabsSync() { for (const t of ['need', 'all']) $('nt-tab-' + t).setAttribute('aria-selected', String(ntTab === t)); }
  function ntSetTab(t, focus) {
    ntTab = t; ntTabsSync(); ntShowPrefs(false); ntListKey = ''; ntRenderList();
    $('nt-list').scrollTop = 0; if (focus) $('nt-tab-' + t).focus();
  }
  $('nt-tab-need').addEventListener('click', () => ntSetTab('need'));
  $('nt-tab-all').addEventListener('click', () => ntSetTab('all'));
  $('nt-panel').querySelector('.nt-tabs').addEventListener('keydown', (ev) => { // 탭 사이는 ←→ 로 옮긴다
    if ((ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') || !ev.target.classList.contains('nt-tab')) return;
    ev.preventDefault(); ntSetTab(ntTab === 'need' ? 'all' : 'need', true);
  });
  function ntShowPrefs(on) {
    ntPrefsOn = on; $('nt-gear').setAttribute('aria-expanded', String(on));
    $('nt-prefs').hidden = !on; $('nt-list').hidden = on; $('nt-panel').querySelector('.nt-filters').hidden = on;
    if (on) { ntRenderPrefs(); const f = $('nt-prefs').querySelector('[aria-checked="true"]:not(:disabled)'); if (f) f.focus(); }
  }
  function ntRenderPrefs() {
    const box = $('nt-prefs'); const pf = ntPf(); box.replaceChildren();
    const back = el('button', 'nt-back', '‹ ' + T('notice.prefs.back')); back.type = 'button'; back.addEventListener('click', () => { ntShowPrefs(false); $('nt-gear').focus(); });
    box.append(back, el('div', 'nt-day', T('notice.prefs.title')));
    for (const c of Lib.NOTICE_CLASSES) {
      const row = el('div', 'nt-pref'); const lb = el('div', 'nt-pref-lb'); const id = 'nt-pref-' + c;
      const b = el('span', 'nt-pref-name', T('notice.cls.' + c)); b.id = id; lb.append(b, el('span', 'nt-pref-d', T('notice.cls.' + c + '.d')));
      const seg = el('div', 'nt-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-labelledby', id);
      for (const lv of Lib.NOTICE_LEVELS) {
        const locked = lv === 'off' && Lib.NOTICE_NO_OFF.includes(c);
        const o = el('button', 'nt-seg-o', T('notice.lv.' + lv)); o.type = 'button'; o.setAttribute('role', 'radio'); o.setAttribute('aria-checked', String(pf[c] === lv));
        if (locked) { o.disabled = true; o.title = T('notice.prefs.note'); }
        else o.addEventListener('click', () => ntSetPref(c, lv));
        seg.append(o);
      }
      row.append(lb, seg); box.append(row);
    }
    box.append(el('p', 'nt-pref-note', T('notice.prefs.note')));
    const rs = el('button', 'nt-back', T('notice.prefs.reset')); rs.type = 'button'; rs.addEventListener('click', () => ntSetPref('reset', '')); box.append(rs);
  }
  async function ntSetPref(c, lv) {
    let r = null; try { r = await window.maru.noticePrefs(c, lv); } catch (x) { r = null; }
    if (!(r && r.ok)) { $('nt-note').textContent = T('notice.prefs.err'); return; }
    $('nt-note').textContent = '';
    if (ntIb) ntIb = { ...ntIb, noticePrefs: r.prefs };
    const f = document.activeElement && document.activeElement.closest('.nt-pref'); const fi = f ? [...$('nt-prefs').querySelectorAll('.nt-pref')].indexOf(f) : -1;
    ntRenderPrefs(); ntListKey = '';
    const o = fi >= 0 ? $('nt-prefs').querySelectorAll('.nt-pref')[fi].querySelector('[aria-checked="true"]') : $('nt-prefs').querySelector('[aria-checked="true"]');
    if (o) o.focus(); // 「기본값으로」 뒤에는 첫 줄의 고른 칸으로
    poll();
  }
  $('nt-gear').addEventListener('click', () => ntShowPrefs(!ntPrefsOn));
  $('nt-close').addEventListener('click', () => { ntPanel(false); $('nt-bell').focus(); });
  $('nt-clear').addEventListener('click', async () => {
    let ok = false; try { const r = await window.maru.noticeClear(); ok = !!(r && r.ok); } catch (x) { ok = false; }
    $('nt-note').textContent = T(ok ? 'notice.cleared' : 'notice.err.clear');
    if (ok) { ntListKey = ''; poll(); }
  });
  $('nt-panel').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ntPanel(false); $('nt-bell').focus(); } });
  document.addEventListener('mousedown', (ev) => { if (ntOpen && !$('nt-panel').contains(ev.target) && !$('nt-bell').contains(ev.target)) ntPanel(false); });
  // 시험 전용(MARU_APP_UI=notices|noticespanel): 지어낸 알림. 실제 데이터·main 은 건드리지 않는다
  function ntDev(mode) {
    const ago = (m) => Lib.fmtLogAt(new Date(Date.now() - m * 60000));
    const ws = wsList[0] ? wsList[0].id : 'w1';
    const turn = { code: 'notice.turn', id: 'dev000000001', ws, name: '로그인 화면 고치기', l1: 'D-11 구현과 U-7 체리픽 커밋 완료', l2: 'D-11 을 구현하고, main 기준 브랜치와 로컬 브랜치에 커밋까지 마쳤습니다. 아무것도 push 하지 않았습니다.', target: { t: 'ws', id: ws } };
    const appr = { code: 'appr', kind: 'skill', slug: 'weekly-review', name: 'weekly-review', key: 'appr:skill:weekly-review' };
    const sched = { code: 'notice.sched', id: 'dev000000002', name: '아침 브리핑', ok: true, target: { t: 'sched', id: 'brief' } };
    const fail = { code: 'reflect.failAuth', at: ago(0), key: 'log:dev' };
    if (mode === 'notices') { ntToast({ code: 'notice.recap', id: 'dev000000003', ok: true, at: ago(0), target: { t: 'recap', id: '2026-Y', space: 'me' } }); ntToast({ ...turn, at: ago(1) }); ntToast(appr); ntToast(fail); ntHover = true; ntPause(); return; }
    ntFake = true;
    const ws2 = wsList[1] ? wsList[1].id : 'w2';
    const prog = (i, m, nm, l1, w2) => ({ code: 'notice.turn', id: 'devprog0000' + i, ws: w2 ? ws2 : ws, name: nm, l1, l2: '', cls: 'prog', at: ago(m), space: w2 ? 'company/acme' : 'me', target: { t: 'ws', id: w2 ? ws2 : ws } });
    const notifs = [{ code: 'notice.turn', id: 'devwait00001', ws, name: '마루', l1: 'Task 2 와 Task 3 중 무엇을 먼저 할지 골라 주세요.', l2: '', wait: true, cls: 'wait', at: ago(0), fresh: true, target: { t: 'ws', id: ws } }, prog(1, 8, '마루', '구현을 「로그인 화면 고치기」 세션에 넘겼어요.'), prog(2, 10, '결제 화면 조사', '남은 옛 표현 8곳을 모두 고쳤어요.', true), prog(3, 14, '마루', '설계서에 확정 4건을 반영했어요.'), { ...turn, cls: 'mine', at: ago(1), fresh: true }, { ...sched, at: ago(25), fresh: true }, { code: 'reflect.rollback', at: ago(40) }, { code: 'notice.mem', id: 'dev000000003', name: '앱 교체 지시', n: 1, at: ago(60 * 20), target: { t: 'mem', slug: '' } }, { code: 'reflect.commit', at: ago(60 * 26) }];
    if (mode === 'noticesfilter') ntIbDevWs = { [ws2]: { m: 'mute', until: Date.now() + 3600000 } };
    ntSync({ noticeWsPrefs: ntIbDevWs, approvals: [{ kind: 'skill', slug: 'weekly-review', name: 'weekly-review', description: '한 주의 일지를 모아 회고 문서 초안을 만든다' }], notifications: notifs, unseen: 0 }, true);
    ntPanel(true);
    if (mode === 'noticesall') ntSetTab('all');
    if (mode === 'noticesprefs') ntShowPrefs(true);
    if (mode === 'noticesfilter') { ntSetTab('all'); ntF = { ...ntF, cls: 'prog' }; ntFKey = ''; ntListKey = ''; ntRenderList(); const kr = document.querySelector('#workspaces .ws.kid'); const w1 = kr ? { id: kr.dataset.id } : null; // 보이는 하위 세션 하나에 1시간 끄기를 건 모습
    if (w1 && ntIb) { ntIb = { ...ntIb, noticeWsPrefs: { [w1.id]: { m: 'mute', until: Date.now() + 3600000 } } }; renderWs(); } }
  }
