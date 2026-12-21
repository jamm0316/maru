'use strict';
// @MX:NOTE 렌더러 앱 안 알림: 창 오른쪽 위 토스트(밀려 들어왔다 사라짐), 머리줄 종 단추와 모아 보기, 알림을 누르면 그 자리(세션·승인함·기억·예약)로 간다
// @MX:SPEC docs/specs/notices.md
  // ---- 토스트: 앱이 앞에 있을 때 main 이 보낸 알림(notice:toast). 글은 모두 textContent 로만 그린다 ----
  let ntStack = []; // [{ key, e, card, timer, left, t0 }] 새것이 앞
  let ntMore = 0; // 상한을 넘어 겹친 장으로 밀린 수(「N개 더」)
  let ntOpen = false; let ntSeenBase = ''; let ntListKey = ''; let ntIb = null;
  const ntStackEl = $('nt-stack');
  function ntFace(e) {
    const w = e.ws ? wsList.find((x) => x.id === e.ws) : null;
    const root = wsList.find((x) => !x.parentId && !x.kidOf);
    const breed = w ? Lib.dogBreed(w) : e.ws ? Lib.dogBreed({ id: e.ws, breed: e.breed }) : root ? Lib.dogBreed(root) : Lib.dogBreed(null);
    const f = el('span', 'nt-face dog'); f.setAttribute('aria-hidden', 'true'); f.dataset.breed = breed;
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('focusable', 'false');
    const us = document.createElementNS('http://www.w3.org/2000/svg', 'use'); us.setAttribute('href', '#dog-' + breed); sv.append(us); f.append(sv);
    if (e.code === 'appr' || e.wait) f.append(el('span', 'nt-badge', '!'));
    return f;
  }
  // 알림 한 건의 몸통(얼굴·머리·시각·두 줄). 토스트와 모아 보기가 같이 쓴다
  function ntBody(e, tx, at) {
    const box = el('span', 'nt-b');
    const top = el('span', 'nt-top'); top.append(el('span', 'nt-head', tx.head));
    if (e.space && e.space !== 'me') { const nm = typeof spNameOf === 'function' ? spNameOf(e.space) : ''; if (nm) top.append(el('span', 'nt-sp', nm)); }
    const tm = el('span', 'nt-at', at ? agoText(at) : T('inbox.ago.now')); if (at) tm.title = at; top.append(tm);
    box.append(top);
    if (tx.l1) box.append(el('span', 'nt-l1', tx.l1));
    if (tx.l2) box.append(el('span', 'nt-l2', tx.l2));
    return box;
  }
  const ntKeyOf = (e) => (e.code === 'notice.turn' && e.ws ? 'ws:' + e.ws : e.key || e.id || e.code + ':' + e.at);
  function ntToast(e) {
    if (!e || typeof e !== 'object') return;
    const tx = Lib.noticeText(e, T); const key = ntKeyOf(e);
    const card = el('div', 'nt-card nt-in'); card.dataset.key = key;
    const main = el('button', 'nt-main'); main.type = 'button'; main.append(ntFace(e), ntBody(e, tx, e.at));
    main.setAttribute('aria-label', [tx.head, tx.l1, tx.l2].filter(Boolean).join(' · '));
    main.addEventListener('click', () => { ntDrop(key); ntGo(tx.target); });
    const x = el('button', 'nt-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', T('notice.toast.close')); x.addEventListener('click', () => ntDrop(key));
    card.append(main, x);
    if (tx.act) { const a = el('button', 'btn ' + (tx.appr ? 'primary nt-act appr' : 'ghost nt-act'), tx.act); a.type = 'button'; a.addEventListener('click', () => { ntDrop(key); ntGo(tx.target); }); card.append(a); }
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
    ntPanel(true);
  }
  window.maru.onNoticeToast((e) => ntToast(e));
  window.maru.onNoticeGo((t) => ntGo(t));

  // ---- 모아 보기: 머리줄 오른쪽 끝 종 단추. 승인 대기(맨 위) + 지나간 알림(오늘·어제·이전) ----
  const NT_ROWS_MAX = 120;
  let ntFake = false; // 시험 전용(ntDev): 지어낸 목록을 폴링이 덮지 않게
  function ntSync(ib, dev) {
    if (!ib || (ntFake && !dev)) return; ntIb = ib;
    const n = ib.notifications.filter((e) => e.fresh && !Lib.noticeQuiet(e)).length + ib.approvals.length; // 점: 할 일이 있는 새 알림 또는 승인 대기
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
    const row = el('div', 'nt-row' + (fresh ? ' fresh' : ''));
    const go = tx.target && tx.target.t !== 'bell';
    const main = el(go ? 'button' : 'div', 'nt-main'); if (go) { main.type = 'button'; main.addEventListener('click', () => ntGo(tx.target)); }
    main.append(ntFace(e));
    if (e.code === 'decision.auto') { const b = ntBody(e, { head: tx.head, l1: '', l2: '' }, e.at); b.append(inboxDecBody(e)); main.append(b); } // 「되돌리기」 단추가 있는 결정 줄(renderer-done.js)
    else main.append(ntBody(e, tx, e.at));
    if (fresh) { const d = el('span', 'nt-new'); d.setAttribute('aria-hidden', 'true'); main.append(d); }
    main.setAttribute('aria-label', (fresh ? T('inbox.new') + ': ' : '') + [tx.head, tx.l1, tx.l2].filter(Boolean).join(' · '));
    row.append(main);
    return row;
  }
  function ntRenderList() {
    const ib = ntIb; if (!ib) return;
    const key = JSON.stringify([ib.approvals.map((a) => [a.kind, a.slug, a.name]), ib.notifications.map((e) => [e.at, e.code, e.id, e.fresh, e.undone]), ntSeenBase, lang, new Date().getMinutes()]);
    if (key === ntListKey) return; ntListKey = key;
    const box = $('nt-list'); const keep = document.activeElement && box.contains(document.activeElement) ? document.activeElement.closest('.nt-row,.nt-apv') : null; const keepIdx = keep ? [...box.querySelectorAll('.nt-row,.nt-apv')].indexOf(keep) : -1;
    box.replaceChildren();
    if (ib.approvals.length) {
      box.append(el('div', 'nt-day', T('notice.sec.appr') + ' · ' + ib.approvals.length));
      for (const a of ib.approvals) {
        const e = { code: 'appr', kind: a.kind, slug: a.slug, name: a.name }; const tx = Lib.noticeText(e, T);
        const row = el('div', 'nt-apv'); const m = el('button', 'nt-main'); m.type = 'button';
        m.append(ntFace(e), ntBody(e, { head: tx.l1, l1: a.description || '', l2: '' }, ''));
        m.querySelector('.nt-at').remove();
        m.addEventListener('click', () => ntGo(tx.target)); row.append(m); box.append(row);
      }
    }
    const list = ib.notifications.slice(0, NT_ROWS_MAX);
    if (!list.length && !ib.approvals.length) { box.append(el('div', 'empty', T('notice.empty'))); return; }
    let day = '';
    for (const e of list) {
      const d = Lib.noticeDay(e.at); if (d !== day) { day = d; box.append(el('div', 'nt-day', T('notice.day.' + d))); }
      box.append(ntRow(e));
    }
    if (keepIdx >= 0) { const r = box.querySelectorAll('.nt-row,.nt-apv')[keepIdx]; const f = r && r.querySelector('button'); if (f) f.focus(); }
  }
  function ntPanel(on) {
    if (on === ntOpen) { if (on) { const f = $('nt-list').querySelector('button'); if (f) f.focus(); } return; }
    ntOpen = on; const p = $('nt-panel'); p.hidden = !on; $('nt-bell').setAttribute('aria-expanded', String(on));
    if (on) {
      ntClearToasts();
      ntSeenBase = ntIb ? ntIb.notifications.filter((e) => e.fresh).map((e) => e.at).sort()[0] || '' : ''; // 연 동안은 방금 새것이던 줄을 표시해 둔다
      ntListKey = ''; ntRenderList(); ntMarkSeen();
      const f = $('nt-list').querySelector('button') || $('nt-close'); f.focus();
    } else { ntSeenBase = ''; $('nt-note').textContent = ''; }
  }
  $('nt-bell').addEventListener('click', () => ntPanel(!ntOpen));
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
    if (mode === 'notices') { ntToast({ ...sched, at: ago(2) }); ntToast({ ...turn, at: ago(1) }); ntToast(appr); ntToast(fail); ntHover = true; ntPause(); return; }
    ntFake = true;
    const notifs = [{ ...turn, at: ago(1), fresh: true }, { ...sched, at: ago(25), fresh: true }, { code: 'reflect.rollback', at: ago(40) }, { code: 'notice.mem', id: 'dev000000003', name: '앱 교체 지시', n: 1, at: ago(60 * 20), target: { t: 'mem', slug: '' } }, { code: 'reflect.commit', at: ago(60 * 26) }];
    ntSync({ approvals: [{ kind: 'skill', slug: 'weekly-review', name: 'weekly-review', description: '한 주의 일지를 모아 회고 문서 초안을 만든다' }], notifications: notifs, unseen: 0 }, true);
    ntPanel(true);
  }
