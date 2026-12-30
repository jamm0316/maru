'use strict';
// @MX:NOTE 렌더러 칸(개인·회사) 화면: 띠의 칸 단추, 입력창 위 표지, 건물 메뉴, 회사 등록 창(①②③), 첫 만남 카드, 로그인 풀림 띠 (renderer-rail.js 다음, renderer-onboard.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  let spData = null; // { spaces, cur, root } (main 의 spaces:list)
  let spCur = 'me'; // 지금 칸. 띠에는 이 칸의 작업 공간만 보인다
  let spSwitching = 0; // 단추로 칸을 바꾼 시각. 그 뒤 2.5초는 활성 작업 공간이 다른 칸이어도 칸을 되돌리지 않는다
  let spChecks = {}; // slug -> true|false|null (claude auth status)
  let spMeAcct = null; // 개인 계정 { email, plan } | false(로그인 안 됨) | null(확인 전)
  let spAcct = {}; // slug -> { email, org, same, plan } 로그인된 회사 계정(같은 계정 경고·메뉴 표시)
  let spLogin = null; // 로그인 전용 작업 공간을 연 회사 { slug, name, timer, at, sawWs, relogin }
  let spMeetDone = false; let spMeetFocused = false; let spSwKey = ''; let spDev = '';
  const spLastActive = {};
  const spAllWs = () => wsList; // renderWs 가 지금 칸의 것만 거르기 전의 전체 목록
  const spVisible = (list) => Lib.spaceRailList(list, spCur);
  const spIcon = (kind, size) => {
    const ns = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(ns, 'svg');
    s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    const ds = kind === 'home' ? ['M3 11l9-8 9 8', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6'] : ['M9 7h.01M15 7h.01M9 11h.01M15 11h.01', 'M10 21v-4h4v4'];
    if (kind !== 'home') { const r = document.createElementNS(ns, 'rect'); r.setAttribute('x', '5'); r.setAttribute('y', '3'); r.setAttribute('width', '14'); r.setAttribute('height', '18'); r.setAttribute('rx', '1.5'); s.append(r); }
    for (const d of ds) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  };
  const spCompanies = () => (spData && spData.spaces && Array.isArray(spData.spaces.companies) ? spData.spaces.companies : []);
  const spShown = () => (spData ? Lib.spaceCompanyShown(spData.spaces, spCur) : null);
  const spNameOf = (space) => { const c = spCompanies().find((x) => 'company/' + x.slug === space); return c ? c.name : ''; };
  async function spRefresh() {
    let r = null; try { r = await window.maru.spacesList(); } catch (x) { r = null; }
    if (r && r.spaces) { spData = r; if (spCur === 'me' && !spSwitching && Lib.validSpace(r.cur)) spCur = r.cur; }
    return spData;
  }
  // 칸 단추 둘. 접힘(64px)은 아이콘 단추, 펼침은 이름이 붙은 두 조각
  function spRenderSw() {
    if (!spData) return;
    const co = spShown(); const bd = Lib.spaceBadges(spAllWs(), spCur, spData.spaces);
    const coBd = Object.keys(bd).filter((k) => k !== 'me' && k !== spCur).reduce((a, k) => (bd[k] === 'wait' || (bd[k] === 'unread' && a !== 'wait') ? bd[k] : a), '');
    const exp = co && spExpiredNow().includes(co.slug);
    const key = JSON.stringify([spCur, co && co.slug, co && co.name, bd.me, coBd, !!exp, lang]);
    if (key === spSwKey) return;
    spSwKey = key;
    const sw = $('space-sw'); const hadFocus = sw.contains(document.activeElement) ? document.activeElement.dataset.sp : null;
    sw.replaceChildren();
    const mk = (id, icon, name, tip, on, badge) => {
      const b = el('button', 'rail-btn space-btn' + (on ? ' on' : '')); b.type = 'button'; b.dataset.sp = id; b.setAttribute('aria-pressed', String(on));
      const si = el('span', 'si'); si.append(spIcon(icon, 16)); b.append(si); b.append(el('span', 'sn', name));
      let aria = tip; b.title = tip;
      if (badge) { si.append(el('span', 'sb ' + (badge === 'wait' ? 'waiting' : 'unread'))); aria += ' · ' + T(badge === 'wait' ? 'sp.badge.wait' : 'sp.badge.unread'); }
      b.setAttribute('aria-label', aria);
      return b;
    };
    const me = mk('me', 'home', T('sp.personal'), T('sp.personal.tip'), spCur === 'me', bd.me);
    me.addEventListener('click', () => spGo('me'));
    sw.append(me);
    if (co) {
      const on = spCur === 'company/' + co.slug;
      const b = mk('co', 'building', co.name, T('sp.co.tip', { name: co.name }), on, coBd);
      b.setAttribute('aria-haspopup', 'menu');
      if (exp) { const wn = el('span', 'sp-warn'); wn.setAttribute('role', 'img'); wn.setAttribute('aria-label', T('sp.badge.expired')); wn.textContent = '!'; b.append(wn); b.setAttribute('aria-label', b.getAttribute('aria-label') + ' · ' + T('sp.badge.expired')); }
      b.addEventListener('click', () => { if (spCur === 'company/' + co.slug) spMenuOpen(b); else spGo('company/' + co.slug); });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); spMenuOpen(b); });
      b.addEventListener('keydown', (e) => { if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); spMenuOpen(b); } });
      sw.append(b);
    } else {
      const b = mk('add', 'building', T('sp.add'), T('sp.add.tip'), false, '');
      b.addEventListener('click', () => { if (spCompanies().some((c) => c.state === 'pending')) spMenuOpen(b); else spRegOpen(); });
      sw.append(b);
    }
    if (hadFocus) { const f = sw.querySelector('[data-sp="' + hadFocus + '"]'); if (f) f.focus(); }
  }
  const spExpiredNow = () => (spData ? Lib.spaceExpired(spData.spaces, spChecks) : []);
  function spRenderNote() {
    const n = $('space-note'); const name = spCur === 'me' ? '' : spNameOf(spCur);
    n.hidden = !name; n.replaceChildren();
    if (name) { n.append(spIcon('building', 12)); n.append(el('span', '', T('sp.note', { name }))); }
  }
  function spRenderExp() {
    const slug = spCur === 'me' ? '' : spCur.slice(8); const bar = $('space-exp');
    const exp = !!slug && spExpiredNow().includes(slug);
    const same = !!slug && !exp && !!spAcct[slug] && spAcct[slug].same === true; // 개인과 같은 계정으로 로그인됨
    const on = (exp || same) && !spLogin;
    bar.hidden = !on; bar.dataset.mode = same ? 'same' : 'exp';
    if (on) {
      $('space-exp-t').textContent = T(same ? 'sp.same' : 'sp.exp', { name: spNameOf(spCur) });
      $('space-exp-btn').textContent = T(same ? 'sp.same.btn' : 'sp.exp.btn');
      // 그 칸의 본문 영역 위쪽 띠(위 막대 아래, 흐름): 읽기 화면이 떠 있으면 읽기 영역 안, 아니면 터미널 카드 안
      const host = $('read').hidden ? $('term-main') : $('read'); const after = host.querySelector(host === $('read') ? '.read-top' : '.term-bar');
      if (after && bar.previousElementSibling !== after) after.after(bar);
    }
  }
  // 칸을 바꾼다: 그 칸의 작업 공간 하나를 활성으로(없으면 회사 칸은 총괄 작업 공간을 만든다)
  async function spEnter(space) {
    const mine = () => spAllWs().filter((w) => Lib.spaceOfWs(w) === space);
    let list = mine();
    if (!list.length && space !== 'me') { try { await window.maru.spacesEnsureLead(space); } catch (x) { /* 무시 */ } await syncWs(); list = mine(); }
    const want = list.find((w) => w.id === spLastActive[space]) || list.find((w) => !w.parentId) || list[0];
    if (want && want.id !== activeId) { try { await window.maru.activateWorkspace(want.id); } catch (x) { /* 무시 */ } await syncWs(); }
  }
  async function spGo(space) {
    if (!Lib.validSpace(space) || space === spCur || modalOpen()) return;
    spCur = space; spSwitching = Date.now(); spMenuClose();
    try { await window.maru.spacesSetLast(space); } catch (x) { /* 무시: 이번 실행에서는 그대로 */ }
    renderWs(); spRenderAll(); poll(); // 플랜 사용량 같은 칸별 값을 다음 주기까지 기다리지 않고 바꾼다
    await spEnter(space);
    spSwitching = Date.now(); renderWs(); spRenderAll();
  }
  window.maru.onSpaceStep((d) => { if (!spData || modalOpen()) return; const nx = Lib.spaceStep(spData.spaces, spCur, d); if (nx) spGo(nx); });
  function spRenderAll() { spRenderSw(); spRenderNote(); spRenderExp(); spMeetPaint(); settingsSpaceChanged(); wgSetPlan(spPlanNow()); spAcctPaint(); }
  // 지금 칸 계정의 플랜 이름. 확인 전이거나 로그인이 풀렸으면 ''(다른 칸 값을 남기지 않는다)
  function spPlanNow() { const co = spCur !== 'me' ? spCur.slice(8) : ''; const v = co ? (spChecks[co] === false ? null : spAcct[co]) : spMeAcct; return v && typeof v.plan === 'string' ? v.plan : ''; }
  // 왼쪽 아래 사용자 칩 둘째 줄: 지금 칸의 로그인 계정 「(이메일)」. 칸을 바꾸면 그 칸 값으로, 모르면 「확인 중」(이전 칸 값을 남기지 않는다)
  function spAcctPaint() {
    const line = $('user-acct'); const chip = $('user-chip');
    if (!line || !chip) return;
    if (!spData) { line.hidden = true; line.textContent = ''; chip.removeAttribute('title'); return; }
    const co = spCur !== 'me' ? spCur.slice(8) : '';
    const v = co ? (spChecks[co] === false ? false : spAcct[co] || null) : spMeAcct;
    const email = v && typeof v.email === 'string' ? v.email : '';
    const short = Lib.acctShort(email);
    const text = short || T(v === false ? 'user.acct.signedout' : v ? 'user.acct.signedin' : 'user.acct.checking'); // 로그인됐는데 이메일을 못 읽으면 「로그인됨」
    line.hidden = false; line.textContent = '(' + text + ')';
    line.classList.toggle('pending', !v && v !== false);
    const name = $('user-name') ? $('user-name').textContent : '';
    chip.title = T('user.acct.tip', { name, space: co ? spNameOf(spCur) : T('sp.personal'), acct: email || text });
  }
  // syncWs 뒤에 부른다: 활성 작업 공간이 다른 칸이면(⌘숫자·알림으로 옮김) 칸을 따라간다
  function spSync() {
    if (!spData) return;
    const a = wsList.find((w) => w.id === activeId);
    if (a) {
      const k = Lib.spaceOfWs(a);
      if (k === spCur) spLastActive[k] = a.id;
      else if (Date.now() - spSwitching > 2500) { spCur = k; window.maru.spacesSetLast(k).then(() => poll(), () => {}); renderWs(); }
    }
    rcSpaceSync();
    spRenderAll();
  }
  // ---- 건물 메뉴 ----
  let spMenuEl = null;
  function spMenuClose() { const m = $('space-menu'); if (m.hidden) return; m.hidden = true; if (spMenuEl) { spMenuEl.setAttribute('aria-expanded', 'false'); spMenuEl.focus(); } spMenuEl = null; }
  function spMenuOpen(anchor) {
    if (modalOpen()) return;
    const m = $('space-menu'); m.replaceChildren();
    const item = (label, role, fn, checked) => {
      const b = el('button', 'mi', label); b.type = 'button'; b.setAttribute('role', role); b.tabIndex = -1;
      if (role === 'menuitemradio') { b.setAttribute('aria-checked', String(!!checked)); b.classList.toggle('on', !!checked); }
      b.addEventListener('click', () => { const a = spMenuEl; m.hidden = true; if (a) a.setAttribute('aria-expanded', 'false'); spMenuEl = null; fn(); });
      return b;
    };
    const sep = () => { const s = el('div', 'sep'); s.setAttribute('role', 'separator'); return s; };
    const act = spCompanies().filter((c) => c.state === 'active');
    for (const c of act) m.append(item(c.name, 'menuitemradio', () => spGo('company/' + c.slug), spCur === 'company/' + c.slug));
    if (act.length) m.append(sep());
    m.append(item(T('sp.menu.add'), 'menuitem', () => spRegOpen()));
    const shown = spShown();
    if (shown) m.append(item(T('sp.menu.lists', { name: shown.name }), 'menuitem', () => { if (typeof window.openSpaceListsSettings === 'function') window.openSpaceListsSettings(); else openSettings(); }));
    if (shown) m.append(item(T('sp.menu.rename', { name: shown.name }), 'menuitem', () => spRenameOpen(shown.slug)));
    if (shown && shown.state === 'active') {
      const a = spAcct[shown.slug];
      if (a && a.email) { const info = el('div', 'mi-info', T('sp.menu.acct', { email: a.email })); info.setAttribute('role', 'none'); m.append(info); }
      m.append(item(T('sp.menu.relogin', { name: shown.name }), 'menuitem', () => spRelogin(shown.slug)));
    }
    const pend = spCompanies().filter((c) => c.state === 'pending');
    if (pend.length) { m.append(sep()); for (const c of pend) m.append(item(T('sp.menu.resume', { name: c.name }), 'menuitem', () => spLoginBegin(c.slug, c.name, false))); }
    m.hidden = false; spMenuEl = anchor; anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect(); const w = m.offsetWidth;
    m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    m.style.top = Math.min(r.bottom + 6, window.innerHeight - m.offsetHeight - 8) + 'px'; m.style.bottom = 'auto';
    const first = m.querySelector('[aria-checked="true"]') || m.querySelector('[role^="menuitem"]'); if (first) first.focus();
  }
  // ---- 회사 등록 창 ①②③ ----
  const spStepList = (n) => { const ol = $('spr-steps'); ol.replaceChildren(); ['sp.step1', 'sp.step2', 'sp.step3'].forEach((k, i) => { const li = el('li', i + 1 === n ? 'current' : i + 1 < n ? 'done' : '', (i + 1) + ' ' + T(k)); ol.append(li); }); };
  function spRegBtns(list) { const b = $('spr-btns'); b.replaceChildren(); for (const x of list) { const e = el('button', 'btn' + (x.primary ? ' primary' : x.ghost ? ' ghost' : ''), x.label); e.type = 'button'; e.id = x.id; e.addEventListener('click', x.fn); b.append(e); } }
  // 이름 바꾸기: 같은 창(#dlg-spaces)을 단계 없이 쓴다. 폴더·기억은 그대로라고 알린다
  let spRenBusy = false;
  function spRenameOpen(slug) {
    if (modalOpen()) return;
    spMenuClose();
    const c = spCompanies().find((x) => x.slug === slug); if (!c) return;
    $('spr-title').textContent = T('sp.ren.title'); $('spr-steps').replaceChildren(); $('spr-steps').hidden = true;
    $('spr-err').textContent = ''; $('spr-hint').textContent = '';
    const body = $('spr-body'); body.replaceChildren();
    const f1 = el('label', 'field'); f1.append(el('span', 'lbl', T('sp.reg.name')));
    const inp = el('input', 'co-in'); inp.id = 'spr-name'; inp.type = 'text'; inp.maxLength = 40; inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = c.name;
    f1.append(inp); body.append(f1);
    body.append(el('div', 'hint', T('sp.ren.hint')));
    const go = async () => {
      if (spRenBusy) return;
      const chk = Lib.spaceRenameCheck(inp.value, spData && spData.spaces, slug);
      if (!chk.ok) { if (chk.reason === 'same') { closeModal($('dlg-spaces')); return; } $('spr-err').textContent = T('sp.err.' + (chk.reason === 'no-company' ? 'fail' : chk.reason)); return; }
      spRenBusy = true; $('spr-ok').disabled = true;
      let r = null; try { r = await window.maru.spacesRename(slug, chk.name); } catch (x) { r = null; }
      spRenBusy = false;
      if (!r || !r.ok) { $('spr-ok').disabled = false; $('spr-err').textContent = T('sp.err.' + (r && r.reason === 'exists' ? 'exists' : 'renfail')); return; }
      closeModal($('dlg-spaces'));
      await spRefresh(); spSwKey = ''; await syncWs(); spRenderAll();
    };
    inp.addEventListener('input', () => { $('spr-err').textContent = ''; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    spRegBtns([{ id: 'spr-cancel', label: T('common.cancel'), ghost: true, fn: () => closeModal($('dlg-spaces')) }, { id: 'spr-ok', label: T('sp.ren.ok'), primary: true, fn: go }]);
    openModal($('dlg-spaces'), inp, {});
    inp.select();
  }
  const spDlgReg = () => { $('spr-title').textContent = T('sp.reg.title'); $('spr-steps').hidden = false; }; // 이름 바꾸기가 바꾼 제목·단계를 등록 창 모양으로 되돌린다
  function spRegOpen(prefill) {
    if (modalOpen()) return;
    spMenuClose();
    spDlgReg();
    spStepList(1); $('spr-err').textContent = ''; $('spr-hint').textContent = '';
    const body = $('spr-body'); body.replaceChildren();
    const f1 = el('label', 'field'); f1.append(el('span', 'lbl', T('sp.reg.name')));
    const inp = el('input', 'co-in'); inp.id = 'spr-name'; inp.type = 'text'; inp.maxLength = 60; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = T('sp.reg.name.ph'); inp.value = prefill || '';
    f1.append(inp); body.append(f1);
    body.append(el('div', 'hint', T('sp.reg.hint')));
    const f2 = el('div', 'field'); f2.append(el('span', 'lbl', T('sp.reg.slug')));
    const slugIn = el('input', 'co-in co-slug'); slugIn.id = 'spr-slug'; slugIn.type = 'text'; slugIn.maxLength = 32; slugIn.autocomplete = 'off'; slugIn.spellcheck = false;
    const pathEl = el('div', 'co-path'); pathEl.id = 'spr-path';
    f2.append(slugIn, pathEl); body.append(f2);
    const root = spData && spData.root ? String(spData.root) : '~/maru-company';
    const shortRoot = root.replace(/^\/(Users|home)\/[^/]+/, '~');
    const paint = () => { const s = Lib.suggestCompanySlug(inp.value); slugIn.hidden = !!s && !slugIn.dataset.edit; if (s && !slugIn.dataset.edit) slugIn.value = s; pathEl.textContent = shortRoot + '/' + (slugIn.value || Lib.suggestCompanySlug(inp.value) || '…'); };
    inp.addEventListener('input', () => { $('spr-err').textContent = ''; slugIn.dataset.edit = ''; if (!Lib.suggestCompanySlug(inp.value)) { slugIn.hidden = false; slugIn.dataset.edit = '1'; } paint(); });
    slugIn.addEventListener('input', () => { $('spr-err').textContent = ''; slugIn.dataset.edit = '1'; paint(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); spRegNext(); } });
    paint();
    spRegBtns([{ id: 'spr-cancel', label: T('common.cancel'), ghost: true, fn: () => closeModal($('dlg-spaces')) }, { id: 'spr-next', label: T('sp.reg.next'), primary: true, fn: spRegNext }]);
    openModal($('dlg-spaces'), inp, {});
  }
  let spRegBusy = false;
  async function spRegNext() {
    if (spRegBusy) return;
    const name = $('spr-name').value.trim(); const sl = $('spr-slug');
    const slugIn = sl.hidden || !sl.value ? '' : sl.value.trim();
    const chk = Lib.spaceRegisterCheck(name, spData && spData.spaces, slugIn);
    if (!chk.ok) { $('spr-err').textContent = T('sp.err.' + chk.reason); return; }
    spRegBusy = true; $('spr-next').disabled = true;
    let r = null; try { r = await window.maru.spacesRegister(name, chk.slug); } catch (x) { r = null; }
    spRegBusy = false;
    if (!r || !r.ok) { $('spr-next').disabled = false; $('spr-err').textContent = T('sp.err.' + (r && ['exists', 'bad-slug', 'full', 'platform'].includes(r.reason) ? r.reason : 'fail')); return; }
    await spRefresh(); spSwKey = '';
    closeModal($('dlg-spaces'));
    spLoginBegin(chk.slug, name, false);
  }
  // ② 로그인: 앱이 뒤에서 그 회사 폴더로 `claude auth login` 을 돌리고 브라우저를 연다(터미널을 보이지 않는다, app/CLAUDE.md 제품 전제).
  // 3초마다 진행(주소·코드 요청)과 auth status 를 본다. 코드를 붙여 넣으라고 하면 카드에 입력칸을 연다. 10분·실패면 ③ 실패(자동 재시도 없음)
  // slug '~me': 개인 계정 로그인(설정 화면). onEnd(ok) 를 부르고 회사 목록은 건드리지 않는다
  // 로그인 계정 바꾸기: main 이 확인 창을 띄우고 그 회사 폴더의 로그인만 지운 뒤, 같은 카드로 브라우저 로그인을 다시 연다
  async function spRelogin(slug) {
    if (spLogin || modalOpen()) return;
    spMenuClose();
    let r = null; try { r = await window.maru.spacesLogout(slug); } catch (x) { r = null; }
    if (!r || !r.ok) { if (!r || r.reason !== 'cancelled') { spChecks[slug] = null; spRenderAll(); } return; }
    spChecks[slug] = false; spAcct[slug] = null;
    spLoginBegin(slug, spNameOf('company/' + slug), true);
  }
  async function spLoginBegin(slug, name, relogin, onEnd) {
    const me = slug === '~me';
    if (spLogin) { if (me && onEnd) onEnd(false, 'busy'); return; }
    let r = null; try { r = await window.maru.spacesLoginStart(slug); } catch (x) { r = null; }
    if (!r || !r.ok) { if (me) { if (onEnd) onEnd(false, r && r.reason); } else if (relogin) { spChecks[slug] = false; spRenderAll(); } else spRegDone(false, slug, name); return; }
    spLogin = { slug, name, timer: null, at: Date.now(), relogin: relogin === true, busy: false, url: '', me, onEnd: typeof onEnd === 'function' ? onEnd : null };
    const hk = me ? 'me.login.hint' : 'sp.login.hint'; const tk = me ? 'me.login.title' : 'sp.reg.title'; const hp = $('space-login').querySelector('.hint');
    $('spl-title').textContent = T(tk); $('spl-title').setAttribute('data-i18n', tk); if (hp) { hp.textContent = T(hk); hp.setAttribute('data-i18n', hk); }
    $('space-login').hidden = false; $('spl-t').textContent = T(me ? 'me.login.busy' : 'sp.login.busy');
    $('spl-code').hidden = true; $('spl-code-ok').hidden = true; $('spl-open').hidden = true; $('spl-err').textContent = ''; $('spl-code-in').value = '';
    $('spl-cancel').textContent = relogin ? T('common.cancel') : T('sp.login.cancel');
    spLogin.timer = setInterval(spLoginTick, 3000);
    spRenderAll();
  }
  async function spLoginTick() {
    const L0 = spLogin; if (!L0 || L0.busy) return;
    if (Date.now() - L0.at > 10 * 60 * 1000) { spLoginEnd(false); return; }
    L0.busy = true;
    let st = null; try { st = await window.maru.spacesLoginState(L0.slug); } catch (x) { st = null; }
    let r = null; try { r = await window.maru.spacesCheckLogin(L0.slug); } catch (x) { r = null; }
    L0.busy = false;
    if (spLogin !== L0) return;
    if (r && r.ok && r.loggedIn === true) { spLoginEnd(true); return; }
    if (st && st.ok) {
      if (st.failed || (!st.running && st.url === undefined)) { spLoginEnd(false); return; } // 로그인 명령이 실패로 끝났거나 사라졌다
      if (!st.running) { L0.doneTicks = (L0.doneTicks || 0) + 1; if (L0.doneTicks >= 3) { spLoginEnd(false); return; } } // 명령은 끝났는데 몇 번 봐도 로그인이 안 됐다
      $('spl-open').hidden = !st.url;
      const need = st.needCode === true;
      if (need && $('spl-code').hidden) { $('spl-code').hidden = false; $('spl-code-ok').hidden = false; $('spl-code-in').focus(); }
      else if (!need && !$('spl-code').hidden && !$('spl-code-in').value) { $('spl-code').hidden = true; $('spl-code-ok').hidden = true; }
    }
  }
  async function spLoginCode() {
    const L0 = spLogin; if (!L0) return;
    const v = $('spl-code-in').value.trim();
    if (!Lib.authCodeOk(v)) { $('spl-err').textContent = T('sp.login.codeBad'); return; }
    let r = null; try { r = await window.maru.spacesLoginCode(L0.slug, v); } catch (x) { r = null; }
    if (!r || !r.ok) { $('spl-err').textContent = T('sp.login.codeBad'); return; }
    $('spl-code-in').value = ''; $('spl-err').textContent = ''; $('spl-code').hidden = true; $('spl-code-ok').hidden = true;
    $('spl-t').textContent = T('sp.login.checking');
  }
  async function spLoginEnd(ok) {
    const L0 = spLogin; if (!L0) return;
    clearInterval(L0.timer); spLogin = null; $('space-login').hidden = true;
    try { await window.maru.spacesLoginEnd(L0.slug); } catch (x) { /* 무시 */ }
    if (L0.me) { if (L0.onEnd) L0.onEnd(ok); return; }
    await spRefresh(); spSwKey = ''; delete spChecks[L0.slug];
    await syncWs();
    if (L0.relogin) { spChecks[L0.slug] = ok ? true : false; spRenderAll(); if (ok) spCheckAll(); settingsLoginDone('company/' + L0.slug, ok); return; } // 새 계정의 이메일·같은 계정 여부를 다시 받는다
    spRegDone(ok, L0.slug, L0.name); spRenderAll();
  }
  async function spLoginCancel() {
    const L0 = spLogin; if (!L0) return;
    clearInterval(L0.timer); spLogin = null; $('space-login').hidden = true;
    try { await window.maru.spacesLoginEnd(L0.slug); } catch (x) { /* 무시 */ }
    if (L0.me) { if (L0.onEnd) L0.onEnd(false); return; }
    if (!L0.relogin) { try { await window.maru.spacesCancel(L0.slug); } catch (x) { /* 무시 */ } }
    await spRefresh(); spSwKey = ''; await syncWs(); spRenderAll();
    if (L0.relogin) settingsLoginDone('company/' + L0.slug, false);
  }
  // ③ 성공·실패
  function spRegDone(ok, slug, name) {
    if (modalOpen()) return;
    spDlgReg(); spStepList(3); $('spr-err').textContent = '';
    const body = $('spr-body'); body.replaceChildren();
    const row = el('div', 'sp-res ' + (ok ? 'ok' : 'bad'));
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); mark.setAttribute('width', '22'); mark.setAttribute('height', '22'); mark.setAttribute('viewBox', '0 0 24 24'); mark.setAttribute('fill', 'none'); mark.setAttribute('stroke', 'currentColor'); mark.setAttribute('stroke-width', '2.4'); mark.setAttribute('stroke-linecap', 'round'); mark.setAttribute('stroke-linejoin', 'round'); mark.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ok ? 'M5 12.5l4.5 4.5L19 7' : 'M6 6l12 12M18 6L6 18'); mark.append(p);
    row.append(mark, el('span', 'sp-res-t', T(ok ? 'sp.done.title' : 'sp.fail.title', { name })));
    body.append(row);
    $('spr-hint').textContent = ok ? '' : T('sp.fail.hint');
    if (ok) spRegBtns([{ id: 'spr-close', label: T('sp.done.close'), ghost: true, fn: () => closeModal($('dlg-spaces')) }, { id: 'spr-open', label: T('sp.done.open'), primary: true, fn: () => { closeModal($('dlg-spaces')); spGo('company/' + slug); } }]);
    else spRegBtns([{ id: 'spr-later', label: T('sp.fail.later'), ghost: true, fn: () => closeModal($('dlg-spaces')) }, { id: 'spr-retry', label: T('sp.fail.retry'), primary: true, fn: () => { closeModal($('dlg-spaces')); spLoginBegin(slug, name, false); } }]);
    openModal($('dlg-spaces'), $(ok ? 'spr-open' : 'spr-retry'), {});
  }
  // ---- 첫 만남 카드 ----
  function spMeetPaint() {
    const c = $('space-meet'); if (!spData) return;
    const show = !spMeetDone && (spDev === 'spacesmeet' || spDev === 'spacesmeetread' || Lib.spaceMeetShow({ spaces: spData.spaces, setupNeeded: !!su.open, setupUnfinished: suUnfinished, hasProfile: !!profile })) && !modalOpen();
    if (show) { // 읽기 화면이 떠 있으면 그 영역의 위쪽 가운데(시작 화면 위), 아니면 기본 자리
      const rd = $('read');
      if (rd && !rd.hidden) { const r = rd.getBoundingClientRect(); if (r.width > 0) { c.style.left = Math.round(r.left + r.width / 2) + 'px'; c.style.top = Math.round(r.top + 64) + 'px'; } }
      else { c.style.left = ''; c.style.top = ''; }
    }
    if (c.hidden === !show) { return; }
    c.hidden = !show;
    if (show && !spMeetFocused) { spMeetFocused = true; $('sm-skip').focus(); }
  }
  async function spMeetAnswer(yes) {
    spMeetDone = true; $('space-meet').hidden = true;
    try { await window.maru.spacesAsked(); } catch (x) { /* 무시 */ }
    await spRefresh(); focusTerm();
    if (yes) spRegOpen();
  }
  // ---- 로그인 풀림 확인(회사 칸 진입 때와 주기적으로) ----
  async function spCheckAll() {
    if (!spData || spLogin) return;
    let me = null; try { me = await window.maru.spacesMyAccount(); } catch (x) { me = null; }
    if (me && me.ok) spMeAcct = me.loggedIn && typeof me.email === 'string' ? { email: me.email, plan: typeof me.plan === 'string' ? me.plan : '' } : false;
    for (const c of spCompanies()) {
      if (c.state !== 'active') continue;
      let r = null; try { r = await window.maru.spacesCheckLogin(c.slug); } catch (x) { r = null; }
      if (r && r.ok && typeof r.loggedIn === 'boolean') { spChecks[c.slug] = r.loggedIn; spAcct[c.slug] = r.loggedIn ? { email: typeof r.email === 'string' ? r.email : '', org: typeof r.org === 'string' ? r.org : '', same: r.same === true, plan: typeof r.plan === 'string' ? r.plan : '' } : null; }
    }
    spRenderAll();
  }
  async function spInit(init) {
    spDev = init && typeof init.uiOpen === 'string' && /^spaces/.test(init.uiOpen) ? init.uiOpen : '';
    await spRefresh();
    if (!spData) return;
    spSwitching = Date.now();
    $('space-menu').addEventListener('keydown', (e) => {
      const items = [...$('space-menu').querySelectorAll('[role^="menuitem"]')]; const i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); spMenuClose(); } else if (e.key === 'Tab') { e.preventDefault(); spMenuClose(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); } else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    });
    document.addEventListener('mousedown', (e) => { if (!$('space-menu').hidden && !$('space-menu').contains(e.target) && !(e.target.closest && e.target.closest('.space-btn'))) { $('space-menu').hidden = true; if (spMenuEl) spMenuEl.setAttribute('aria-expanded', 'false'); spMenuEl = null; } });
    $('spl-cancel').addEventListener('click', spLoginCancel);
    $('spl-open').addEventListener('click', () => { if (spLogin) window.maru.spacesLoginOpen(spLogin.slug).catch(() => {}); });
    $('spl-code-ok').addEventListener('click', spLoginCode);
    $('spl-code-in').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); spLoginCode(); } });
    $('spl-code-in').addEventListener('input', () => { $('spl-err').textContent = ''; });
    $('space-exp-btn').addEventListener('click', () => { const s = spCur.slice(8); if (!s) return; if ($('space-exp').dataset.mode === 'same') spRelogin(s); else spLoginBegin(s, spNameOf(spCur), true); });
    $('sm-skip').addEventListener('click', () => spMeetAnswer(false));
    $('sm-yes').addEventListener('click', () => spMeetAnswer(true));
    $('space-meet').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); spMeetAnswer(false); } });
    window.addEventListener('resize', spRenderExp);
    spRenderAll();
    await syncWs(); await spEnter(spCur); spSwitching = Date.now() - 2000;
    spCheckAll(); setInterval(spCheckAll, 60000);
    if (spDev === 'spacesmenu') setTimeout(() => { const b = $('space-sw').querySelector('[data-sp="co"]'); if (b) spMenuOpen(b); }, 700);
    if (spDev === 'spacesreg') setTimeout(() => spRegOpen('Acme'), 500);
    if (spDev === 'spaceslogin') setTimeout(() => { spLoginBegin('acme', 'Acme', false); setTimeout(spLoginTick, 300); }, 500);
    if (spDev === 'spacesrename') setTimeout(() => spRenameOpen('acme'), 500);
  }

// 달력 위젯(renderer-side.js)에서 부른다. 회사 칸에 정한 목록이 없으면 안내와 「목록 정하기」 바로 가기를 붙이고 true.
function spCalNeed(cg, p, evs) {
  if (!p.calendarNeedLists || evs.length) return false;
  cg.append(el('div', 'tag-head', T('cal.title')));
  const hb = el('button', 'cal-need', T('splists.need')); hb.type = 'button';
  hb.addEventListener('click', () => { if (typeof window.openSpaceListsSettings === 'function') window.openSpaceListsSettings(); });
  cg.append(hb);
  return true;
}
// 회사 목록의 일정에 붙이는 출처 표시(없으면 빈 배열).
function spCalSrc(ev) { return typeof ev.src === 'string' && ev.src ? [el('span', 'cal-src', ev.src)] : []; }
// 승인함의 소속 질문 줄: 태그가 개인 일인지 회사 일인지. 답은 태그와 회사 slug 만 보낸다(main 이 파일·회사 목록과 대조). inboxRun 은 승인함의 실행 도우미
function spaceAskRow(row, a, inboxRun) {
  const q = el('div', 'apv-top'); q.append(el('span', 'apv-kind', T('inbox.kind.space')), el('span', 'apv-name', T('inbox.space.q', { tag: a.name }))); const qa = el('div', 'apv-acts');
  const sbtn = (label, cls, slug) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.dataset.act = 'space-' + (slug || 'me').replace('!', ''); b.addEventListener('click', () => inboxRun(() => window.maru.inboxSpaceAsk(a.slug, slug), (res) => T(res && res.moved ? 'inbox.ok.spaceMoved' : res && res.forgot ? 'inbox.ok.spaceForgot' : 'inbox.ok.spaceKept', { tag: a.name }), a.slug)); qa.append(b); };
  sbtn(T('inbox.space.me'), '', ''); for (const c of Array.isArray(a.companies) ? a.companies : []) sbtn(T('inbox.space.co', { name: c.name }), 'primary', c.slug); sbtn(T('inbox.space.forget'), 'ghost', Lib.ASK_FORGET); row.append(q, qa); return row;
}
