'use strict';
// @MX:NOTE 렌더러 언어 전환·시작 부분(renderer-side.js 다음에 실린다)
// @MX:SPEC docs/specs/reading-view.md
  // ---- 언어 전환(즉시, 저장은 프로필이 있을 때만) ----
  function relabel() {
    applyStatic(); onboardRelabel();
    if (lastPanels) renderStatic(lastPanels);
    wsKey = null; renderWs();
    if (readCurOn) { readRender(); renderReadStatus(); } // 읽기 화면의 안내 문구도 새 언어로
    if (detailOpen && detailMode === 'project' && detail) renderDetail(false);
    if (detailOpen && detailMode === 'inbox' && inboxDet) renderInboxDetail(false);
    if (memView) memView.relabel();
    schedKey = ''; schedSig = ''; renderSchedCard(); if (detailOpen && detailMode === 'schedule' && schedData) renderSchedDetail();
    renderCal(); if (detailOpen && detailMode === 'day' && dayData) renderDay(false);
    if (setRows) renderSettings();
    if (su.open) renderSetup(false);
    if (homeNotice) $('home-warn').textContent = T('home.warn.' + homeNotice);
    if (!$('pop-update').hidden) renderUpdate();
    renderLangSeg();
    usageKey = null; renderUsage();
    if (!$('dlg-name').hidden) fillNameDialog();
  }
  // @MX:ANCHOR [ui-set-lang] 언어를 바꾸고 화면을 다시 채운다
  // @MX:SPEC docs/specs/ui-theme.md
  async function setLang(l) {
    if (!I18N.isLang(l) || l === lang) return;
    lang = l;
    relabel();
    if (profile) {
      try {
        const r = await window.maru.setProfile({ lang: l });
        if (r && r.ok) { profile = r.profile; if (r.claudeMd) flashNote(T(r.claudeMd === 'synced' ? 'lang.claudeMdNote' : 'lang.claudeMdFail')); } // 관리형 홈이면 CLAUDE.md 를 다시 썼다(새 세션부터)
      } catch (e) { /* UI 언어는 이미 바뀜 */ }
    }
  }

  // 한 줄 알림(8초 뒤 사라짐): textContent 만 쓴다
  let noteTimer2 = null;
  function flashNote(text) {
    const n = $('lang-note'); n.textContent = text; n.hidden = !text;
    clearTimeout(noteTimer2); if (text) noteTimer2 = setTimeout(() => { n.textContent = ''; n.hidden = true; }, 8000);
  }

  // ---- 사용자 칩 ----
  function updateUserChip() {
    const name = profile ? profile.name : '';
    $('user-name').textContent = name;
    $('avatar-ch').textContent = name ? [...name][0].toUpperCase() : '·';
    if (typeof spAcctPaint === 'function') spAcctPaint(); // 둘째 줄(지금 칸 계정)의 툴팁에 이름을 다시 넣는다
  }

  // ---- 사용자 메뉴(칩 위로 열림) ----
  let menuOpen = false;
  function placeAbove(pop, anchor, alignEl) {
    const r = anchor.getBoundingClientRect();
    const ar = (alignEl || anchor).getBoundingClientRect();
    pop.style.top = 'auto';
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(ar.left, window.innerWidth - w - 8)) + 'px';
    pop.style.bottom = Math.max(8, window.innerHeight - r.top + 6) + 'px';
  }
  function placeBelow(pop, anchor) {
    const r = anchor.getBoundingClientRect();
    pop.style.bottom = 'auto';
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
    pop.style.top = Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8) + 'px';
  }
  function menuItems() { return [...$('user-menu').querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')]; }
  function buildMenu() {
    const m = $('user-menu'); m.replaceChildren();
    const item = (label, role, fn, checked) => {
      const b = el('button', 'mi', label); b.type = 'button'; b.setAttribute('role', role); b.tabIndex = -1;
      if (role === 'menuitemradio') { b.setAttribute('aria-checked', String(!!checked)); b.classList.toggle('on', !!checked); }
      b.addEventListener('click', () => { closeMenu(false); fn(); });
      return b;
    };
    // 묶음(구분선으로만 가른다, user-menu R1): 설정 마무리 · 이름 / 언어 / 화면 / 화면 줄들 / 연결과 관리 / 업데이트
    if (suUnfinished) { m.append(item(T('menu.finishSetup'), 'menuitem', () => suOpen('connect', false))); m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator'); }
    m.append(item(T('menu.rename'), 'menuitem', () => openNameDialog('rename')));
    if (profile && !meetMet) m.append(item(T('menu.meet'), 'menuitem', () => openMeet())); // 첫 만남 창으로 답을 보낸 적이 없을 때만(나중에 눌렀어도 여기서 다시 연다)
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    const g = el('div', 'grp'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', T('menu.language'));
    g.append(el('div', 'mlabel', T('menu.language')));
    g.append(item(T('lang.ko'), 'menuitemradio', () => setLang('ko'), lang === 'ko'), item(T('lang.en'), 'menuitemradio', () => setLang('en'), lang === 'en'));
    m.append(g);
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    const tg = el('div', 'grp'); tg.setAttribute('role', 'group'); tg.setAttribute('aria-label', T('menu.theme'));
    tg.append(el('div', 'mlabel', T('menu.theme')));
    const tm = themeMode();
    for (const k of ['system', 'dark', 'light']) tg.append(item(T('theme.' + k), 'menuitemradio', () => applyTheme(k, true), tm === k));
    m.append(tg);
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    m.append(item(T(railExpanded() ? 'menu.rail.close' : 'menu.rail.open'), 'menuitem', railToggle)); // 작업 공간 띠 펼치기/접기(app-shell R19 (1))
    m.append(item(T('wg.reset'), 'menuitem', wgReset)); // 위젯 배치를 기본값으로(app-shell R19)
    m.append(item(T(startOffNow ? 'menu.start.off' : 'menu.start.on'), 'menuitem', startToggle)); // 새 시작 화면 보이기(reading-view R51)
    m.append(item(T('menu.recap'), 'menuitem', () => openRecap(''))); // 마루 리캡(recap.md)
    if (tipsMenuShown()) { m.append(item(T('menu.tips'), 'menuitem', tipsGuideOpen)); m.append(item(T(tipsState && tipsState.off ? 'menu.tips.off' : 'menu.tips.on'), 'menuitem', tipsToggle)); } // 사용법 안내(tips.md): 「화면」 묶음의 끝
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    m.append(item(T('menu.settings'), 'menuitem', openSettings));
    m.append(item(T('menu.mcp'), 'menuitem', openMcp));
    m.append(item(T('menu.mobile'), 'menuitem', openMobile)); // 폰 연결(docs/specs/mobile.md)
    const nAppr = lastPanels && lastPanels.inbox ? lastPanels.inbox.approvals.length : 0;
    const inboxItem = item(T('menu.inbox'), 'menuitem', openInboxCard);
    if (nAppr > 0) { inboxItem.append(el('span', 'pill-n', String(nAppr))); inboxItem.setAttribute('aria-label', T('menu.inbox.aria', { n: nAppr })); }
    m.append(inboxItem);
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    m.append(item(T('menu.upgrade'), 'menuitem', () => openUpdate('menu')));
    const v = el('div', 'mi ver', T('menu.version', { v: version || '-' })); v.setAttribute('role', 'menuitem'); v.setAttribute('aria-disabled', 'true'); v.tabIndex = -1;
    m.append(v);
  }
  function openMenu() {
    if (modalOpen()) return;
    closeUpdate(false);
    buildMenu();
    const m = $('user-menu'); m.hidden = false;
    placeAbove(m, $('user-chip'));
    menuOpen = true; $('user-chip').setAttribute('aria-expanded', 'true');
    const items = menuItems(); const cur = items[0];
    if (cur) cur.focus();
  }
  function closeMenu(refocus) {
    if (!menuOpen) return;
    menuOpen = false; $('user-menu').hidden = true; $('user-chip').setAttribute('aria-expanded', 'false');
    if (refocus) $('user-chip').focus();
  }
  $('user-chip').addEventListener('click', () => { if (menuOpen) closeMenu(true); else openMenu(); });
  $('user-chip').addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); if (!menuOpen) openMenu(); } });
  $('user-menu').addEventListener('keydown', (e) => {
    const items = menuItems(); const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Tab') { closeMenu(false); }
  });

  // ---- 이름 입력(첫 실행 / 이름 바꾸기) ----
  let nameMode = 'onboard';
  let nameBusy = false;
  let pickLang = 'ko';
  function renderLangSeg() {
    const seg = $('name-lang'); seg.replaceChildren();
    for (const l of I18N.LANGS) {
      const b = el('button', 'seg-b' + (pickLang === l ? ' on' : ''), T('lang.' + l));
      b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(pickLang === l)); b.tabIndex = pickLang === l ? 0 : -1;
      b.addEventListener('click', () => { pickLang = l; setLang(l); renderLangSeg(); });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        pickLang = pickLang === 'ko' ? 'en' : 'ko'; setLang(pickLang); renderLangSeg();
        [...seg.children].find((n) => n.getAttribute('aria-checked') === 'true').focus();
      });
      seg.append(b);
    }
  }
  let nameWelcome = null; // 환영 단계의 이름(없으면 이름 입력 단계). 저장하지 않는 화면 상태
  function fillNameDialog() {
    const onboard = nameMode === 'onboard';
    $('name-title').textContent = T(onboard ? 'ob.title' : 'rename.title');
    $('name-ok').textContent = T(onboard ? 'ob.confirm' : 'common.save');
    if (nameWelcome) fillWelcome();
  }
  function fillWelcome() {
    const v = Lib.welcomeView(nameMode, nameWelcome, T);
    if (!v) return;
    $('name-title').textContent = v.title;
    $('name-welcome').textContent = v.body;
    $('name-ok').textContent = v.ok;
  }
  // 이름 저장이 끝난 뒤 같은 창을 환영 단계로 바꾼다. 환영 문구를 만들 수 없으면 false
  function showWelcome(name) {
    if (!Lib.welcomeView(nameMode, name, T)) return false;
    nameWelcome = name;
    $('name-form').hidden = true; $('name-cancel').hidden = true; $('name-welcome').hidden = false;
    $('name-face').hidden = false; $('name-run').hidden = false;
    $('name-welcome').closest('.dialog').classList.add('welcome');
    fillWelcome();
    $('name-ok').focus();
    startWelcomeFx();
    return true;
  }
  // 환영 단계의 효과: 색종이(화면 전체 캔버스)·달리는 강아지(rAF 하나)·팡파레(Web Audio). 닫히면 stopWelcomeFx 가 모두 멈추고 지운다
  let welcomeFx = null;
  function stopWelcomeFx() {
    const fx = welcomeFx; welcomeFx = null;
    if (!fx) return;
    if (fx.raf) cancelAnimationFrame(fx.raf);
    if (fx.cv && fx.cv.parentNode) fx.cv.parentNode.removeChild(fx.cv);
  }
  function playFanfare() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const t0 = ac.currentTime + 0.02;
      const notes = Lib.fanfareNotes();
      notes.forEach((n, i) => {
        const o = ac.createOscillator(); const g = ac.createGain();
        o.type = 'triangle'; o.frequency.value = n.f;
        g.gain.setValueAtTime(0.0001, t0 + n.at);
        g.gain.linearRampToValueAtTime(n.g, t0 + n.at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
        o.connect(g); g.connect(ac.destination);
        o.start(t0 + n.at); o.stop(t0 + n.at + n.dur + 0.05);
        if (i === notes.length - 1) o.onended = () => { try { ac.close().catch(() => {}); } catch (e) { /* 이미 닫힘 */ } };
      });
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { /* 소리를 낼 수 없으면 조용히 넘어간다 */ }
  }
  function startWelcomeFx() {
    stopWelcomeFx();
    const fx = { raf: 0, cv: null };
    welcomeFx = fx;
    const rd = reduced();
    playFanfare();
    // 강아지
    const dogCv = $('welcome-dog'); const track = $('name-run');
    const ctx = dogCv.getContext('2d'); let lastPose = '';
    const drawDog = (t) => {
      const d = Lib.welcomeDog(t, rd);
      if (d.pose !== lastPose) { lastPose = d.pose; window.MaruDogSprites.paint(ctx, 'golden', d.pose, dogColorOf); }
      const room = Math.max(0, track.clientWidth - 112) / 2; // 가운데쯤에서 멈춘다
      dogCv.style.transform = 'translateX(' + Math.round(d.x * room) + 'px)';
    };
    drawDog(0);
    if (rd) return; // 동작 줄이기: 색종이·달리기 없이 sit0 한 장
    // 색종이
    const cv = document.createElement('canvas'); cv.id = 'welcome-confetti'; cv.setAttribute('aria-hidden', 'true');
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(window.innerWidth * dpr); cv.height = Math.round(window.innerHeight * dpr);
    document.body.appendChild(cv); fx.cv = cv;
    const cx = cv.getContext('2d'); cx.scale(dpr, dpr);
    const r = $('name-welcome').closest('.dialog').getBoundingClientRect();
    const cs = ['--dog-bg-golden', '--dog-bg-corgi', '--dog-bg-beagle', '--dog-bg-poodle', '--dog-bg-maltese', '--or', '--pos', '--ink'].map((n) => dogColorOf(n));
    let st = Lib.confettiInit([{ x: r.left, y: r.top, dir: 1 }, { x: r.right, y: r.top, dir: -1 }], Math.random, false, Lib.CONFETTI_N, cs.length);
    let last = 0; let t0 = 0;
    const frame = (now) => {
      fx.raf = 0;
      if (welcomeFx !== fx) return;
      if (!t0) { t0 = now; last = now; }
      st = Lib.confettiStep(st, now - last); last = now;
      drawDog(now - t0);
      cx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (!Lib.confettiDone(st)) {
        cx.globalAlpha = Lib.confettiAlpha(st);
        for (const p of st.parts) {
          cx.fillStyle = cs[p.c];
          cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
          if (p.shape === 2) { cx.beginPath(); cx.arc(0, 0, p.w / 2, 0, Math.PI * 2); cx.fill(); } else cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          cx.restore();
        }
        cx.globalAlpha = 1;
      } else if (fx.cv) { fx.cv.parentNode && fx.cv.parentNode.removeChild(fx.cv); fx.cv = null; }
      // 색종이가 끝난 뒤에도 강아지는 앉아 헥헥을 이어 간다(창이 닫히면 stopWelcomeFx 가 멈춘다)
      fx.raf = requestAnimationFrame(frame);
    };
    fx.raf = requestAnimationFrame(frame);
  }
  function openNameDialog(mode) {
    nameMode = mode; nameBusy = false; pickLang = lang; nameWelcome = null; stopWelcomeFx();
    $('name-face').hidden = true; $('name-run').hidden = true; $('name-welcome').closest('.dialog').classList.remove('welcome');
    $('name-form').hidden = false; $('name-welcome').hidden = true; $('name-welcome').textContent = '';
    const onboard = mode === 'onboard';
    $('name-cancel').hidden = onboard;
    $('name-lang-wrap').hidden = !onboard;
    $('name-input').value = onboard ? '' : (profile ? profile.name : '');
    $('name-err').textContent = '';
    $('name-reset-note').hidden = !(onboard && resetNote); $('name-reset-note').textContent = onboard && resetNote ? T('reset.nameNote', { time: resetNote }) : ''; // 초기화 직후 첫 실행에만
    fillNameDialog(); renderLangSeg();
    openModal($('dlg-name'), $('name-input'), { closable: () => (!onboard && !nameBusy) || !!nameWelcome });
    $('name-input').select();
  }
  async function submitName() {
    if (nameWelcome) { closeModal($('dlg-name')); return; }
    if (nameBusy) return;
    const name = Lib.cleanName($('name-input').value);
    if (!name) { $('name-err').textContent = T('ob.err.name'); $('name-input').focus(); return; }
    nameBusy = true; $('name-ok').disabled = true;
    let res = null;
    try { res = await window.maru.setProfile(nameMode === 'onboard' ? { name, lang } : { name }); } catch (e) { res = null; }
    nameBusy = false; $('name-ok').disabled = false;
    if (!res || !res.ok) { $('name-err').textContent = T(res && res.reason === 'name' ? 'ob.err.name' : 'ob.err.save'); return; }
    profile = res.profile; lang = profile.lang;
    relabel();
    refreshMeet(); /* 이름을 저장하면 첫 만남 띠 판정을 바로 다시 한다(30초 주기를 기다리지 않게) */
    if (nameMode === 'onboard' && homeManaged) { closeModal($('dlg-name')); openMeet(); return; } // 마루 폴더가 이미 있는데 프로필이 없던 시작(처음부터 다시 시작 뒤): 환영은 첫 만남 창을 보낸 뒤에 뜬다
    if (nameMode === 'onboard' && showWelcome(profile.name)) return; // 닫기는 환영 단계의 단추·Enter·Esc 가 한다(마루 폴더가 없는 개발 저장소)
    closeModal($('dlg-name'));
  }
  $('name-ok').addEventListener('click', submitName);
  $('name-cancel').addEventListener('click', () => { if (!nameBusy) closeModal($('dlg-name')); });
  $('name-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submitName(); } // 한글 조합 중 Enter 는 확정용
  });

  // ---- 확인 대화상자(미리보기 → 확인 → 결과) ----
  // opts: { title, note, out, okLabel, cancelLabel, onConfirm: async () => ({ title, note, out }) }
  function askConfirm(opts) {
    return new Promise((resolve) => {
      const dlg = $('dlg-confirm'); let busy = false; let done = false;
      const show = (o) => {
        $('cf-title').textContent = o.title || ''; $('cf-note').textContent = o.note || '';
        $('cf-out').textContent = o.out || ''; $('cf-out').hidden = !o.out;
        $('cf-more').hidden = !o.more; $('cf-more').open = false; $('cf-more-s').textContent = T('upd.more'); $('cf-more-out').textContent = o.more || ''; // 영어 원문 오류 같은 것은 접힌 「자세히」에만 둔다
      };
      show(opts);
      $('cf-ok').hidden = !opts.onConfirm; $('cf-ok').disabled = false; $('cf-ok').textContent = opts.okLabel || T('common.confirm');
      $('cf-cancel').disabled = false; $('cf-cancel').textContent = opts.cancelLabel || T('common.cancel');
      const finish = () => { $('cf-ok').onclick = null; $('cf-cancel').onclick = null; closeModal(dlg); resolve(); };
      $('cf-cancel').onclick = () => { if (!busy) finish(); };
      $('cf-ok').onclick = async () => {
        if (busy || done) return;
        busy = true; $('cf-ok').disabled = true; $('cf-cancel').disabled = true;
        if (opts.runningLabel) $('cf-ok').textContent = opts.runningLabel;
        let r;
        try { r = await opts.onConfirm(); } catch (e) { r = { title: T('set.fail') }; }
        busy = false; done = true;
        if (r) show(r);
        $('cf-ok').hidden = true; $('cf-cancel').disabled = false; $('cf-cancel').textContent = T('common.close'); $('cf-cancel').focus();
      };
      openModal(dlg, opts.onConfirm ? $('cf-ok') : $('cf-cancel'), { closable: () => !busy, close: finish });
    });
  }

  // ---- 설정 시트 ----
  // 설정 창은 구획(칸)으로 나뉜다(spaces.md): 「이 맥 전체」(mac), 「개인」(me), 「회사 · <이름>」(company/<slug>).
  // 개인 칸에서는 모두, 회사 칸에서는 이 맥 전체 + 지금 회사만 온다(main 이 개인 값을 보내지 않는다. 개인 구획은 locked 안내만)
  const MAC_IDS = ['dream', 'acc', 'screen', 'auto', 'cal', 'resume', 'wspv', 'autochild', 'anychild', 'autowake', 'autodone', 'sched'];
  const PANES = { openAccessibility: 'accessibility', openScreen: 'screen', openAutomation: 'automation', openCalendars: 'calendars' };
  let setRows = null; let setLoading = false; const rowNotes = {};
  const setCurNow = () => (typeof spCur === 'string' ? spCur : 'me'); // 지금 칸(띠에서 정한다)
  const rowKey = (r) => (r.space ? r.id + '@' + r.space : r.id); // 구획이 달라도 겹치지 않는 열쇠(포커스·메모)
  function openSettings() {
    if (modalOpen() || su.open) return; // 첫 설정 덮개 위에는 설정 창을 열지 않는다
    openModal($('dlg-settings'), $('set-close'), { close: () => { closeModal($('dlg-settings')); setRows = null; } });
    const cur = setCurNow(); const ph = (ids) => ids.map((id) => ({ id, status: null }));
    setRows = { cur, curName: '', sections: [{ id: 'mac', title: 'set.sec.mac', rows: ph(homeManaged ? ['home', ...MAC_IDS] : MAC_IDS) }, { id: 'me', title: 'set.sec.me', locked: cur !== 'me', rows: cur === 'me' ? ph(['auth', 'hooks', 'mem']) : [] }] };
    renderSettings();
    loadSettings(false);
  }
  async function loadSettings(recheck) {
    if (setLoading) return;
    setLoading = true; $('set-recheck').disabled = true; renderSettings();
    let res = null;
    try { res = await window.maru.getSettings(recheck); } catch (e) { res = null; }
    setLoading = false; $('set-recheck').disabled = false;
    if ($('dlg-settings').hidden) return;
    if (res && Array.isArray(res.sections)) setRows = res;
    const cur = setRows.cur || 'me';
    await loadChildDirs(['me', ...(setRows.sections || []).filter((s) => s.id !== 'mac' && s.id !== 'me').map((s) => s.id)].filter((s) => cur === 'me' || s === cur));
    await loadSpaceLists(); // 칸별 목록은 어느 칸에서든 보인다
    renderSettings();
    if (setCurNow() !== cur) loadSettings(false); // 불러오는 사이 칸이 바뀌었다
  }
  // 칸이 바뀌면(띠·단축키·알림) 열려 있는 설정 창을 새 칸 기준으로 다시 그린다. renderer-spaces.js 가 부른다
  function settingsSpaceChanged() {
    try { if (!setRows || $('dlg-settings').hidden || setRows.cur === setCurNow()) return; } catch (e) { return; } // 아직 이 파일이 다 실리기 전이면 할 일이 없다
    loadSettings(false);
  }
  function settingsLoginDone() { try { if (!setRows || $('dlg-settings').hidden) return; } catch (e) { return; } loadSettings(true); } // 회사 로그인이 끝나면 설정 창의 로그인 줄을 다시 읽는다
  let childDirs = {}; // 칸 -> 연 적 있는 폴더 [{ id, path }]: main 이 준 id 로만 빼기를 요청한다
  async function loadChildDirs(spaces) {
    for (const sp of spaces) {
      let r = null; try { r = await window.maru.childDirs(sp); } catch (e) { r = null; }
      childDirs[sp] = r && r.ok && Array.isArray(r.dirs) ? r.dirs.filter((d) => d && typeof d.id === 'string' && typeof d.path === 'string') : [];
    }
  }
  function childDirsBlock(space) { // 그 구획의 「연 적 있는 폴더」. 경로 글은 textContent 로만 그린다
    const dirs = childDirs[space] || [];
    const reload = async () => { await loadChildDirs([space]); renderSettings(); };
    const box = el('div', 'srow cdirs'); box.setAttribute('role', 'listitem');
    const left = el('div', 'sl');
    left.append(el('div', 'sn', T('childdirs.title')));
    if (!dirs.length) left.append(el('div', 'sd', T('childdirs.empty')));
    else {
      const ul = el('div', 'cd-list'); ul.setAttribute('role', 'list');
      for (const d of dirs) {
        const it = el('div', 'cd-item'); it.setAttribute('role', 'listitem');
        const p = el('span', 'cd-path'); p.textContent = d.path; p.title = d.path;
        const b = el('button', 'btn', T('childdirs.remove')); b.type = 'button'; b.dataset.k = 'cd-' + space + '-' + d.id; b.setAttribute('aria-label', T('childdirs.remove.aria', { path: d.path }));
        b.addEventListener('click', async () => { b.disabled = true; try { await window.maru.removeChildDir(d.id, space); } catch (e) { /* 다시 읽기에서 반영 */ } await reload(); });
        it.append(p, b); ul.append(it);
      }
      left.append(ul);
    }
    box.append(left);
    if (dirs.length) {
      const right = el('div', 'sr'); const all = el('button', 'btn', T('childdirs.clear')); all.type = 'button'; all.dataset.k = 'cd-all-' + space;
      all.addEventListener('click', async () => { all.disabled = true; try { await window.maru.clearChildDirs(space); } catch (e) { /* 다시 읽기에서 반영 */ } await reload(); });
      right.append(all); box.append(right);
    }
    return box;
  }
  // 설정의 「칸별 목록」: 캘린더·미리 알림 목록마다 개인 / 회사를 고른다(정하지 않은 목록은 개인). 이름은 textContent 로만 그린다
  let spLists = null;
  async function loadSpaceLists() { try { spLists = await window.maru.spaceListsGet(); } catch (e) { spLists = null; } }
  async function saveSpaceLists(kind, name, space) {
    if (!spLists) return false;
    const raw = { calendar: {}, reminders: {} };
    for (const k of ['calendar', 'reminders']) for (const r of spLists[k] || []) if (r.space !== 'me') raw[k][r.name] = r.space;
    if (space === 'me') delete raw[kind][name]; else raw[kind][name] = space;
    let res = null;
    try { res = await window.maru.spaceListsSet(raw); } catch (e) { res = null; }
    await loadSpaceLists();
    return !!(res && res.ok);
  }
  function spaceListsBlock() {
    const box = el('div', 'srow splists'); box.id = 'set-splists'; box.setAttribute('role', 'listitem');
    const left = el('div', 'sl');
    left.append(el('div', 'sn', T('splists.title')), el('div', 'sd', T('splists.desc')));
    const cos = spLists && spLists.companies ? spLists.companies : [];
    if (!cos.length) left.append(el('div', 'sx', T('splists.noCompany')));
    else if (!(spLists.calendar.length + spLists.reminders.length)) left.append(el('div', 'sx', T('splists.empty')));
    else {
      for (const [kind, label] of [['calendar', 'splists.cal'], ['reminders', 'splists.rem']]) {
        if (!spLists[kind].length) continue;
        left.append(el('div', 'mlabel', T(label)));
        const ul = el('div', 'cd-list'); ul.setAttribute('role', 'list');
        for (const r of spLists[kind]) {
          const it = el('div', 'cd-item'); it.setAttribute('role', 'listitem');
          const p = el('span', 'cd-path'); p.textContent = r.name; p.title = r.name;
          const sel = el('select', 'sp-sel'); sel.dataset.k = 'sp-' + kind + '-' + r.name; sel.setAttribute('aria-label', T('splists.aria', { name: r.name }));
          const mo = el('option'); mo.value = 'me'; mo.textContent = T('splists.me'); sel.append(mo);
          for (const c of cos) { const o = el('option'); o.value = c.space; o.textContent = T('splists.co', { name: c.name }); sel.append(o); }
          sel.value = cos.some((c) => c.space === r.space) ? r.space : 'me';
          sel.addEventListener('change', async () => { sel.disabled = true; const ok = await saveSpaceLists(kind, r.name, sel.value); if (!ok) rowNotes.cal = T('splists.fail'); refreshCal(); renderSettings(); });
          it.append(p, sel); ul.append(it);
        }
        left.append(ul);
      }
    }
    box.append(left);
    return box;
  }
  // 건물 메뉴·회사 칸 달력 빈 화면에서 부른다: 설정을 열고 「칸별 목록」으로 간다
  window.openSpaceListsSettings = function openSpaceListsSettings() {
    if (!$('dlg-settings').hidden) { const b = $('set-splists'); if (b) b.scrollIntoView({ block: 'center' }); return; }
    openSettings();
    loadSpaceLists().then(() => { renderSettings(); const b = $('set-splists'); if (b) b.scrollIntoView({ block: 'center' }); });
  };
  function dangerBlock() { // 설정 맨 아래 「위험」 칸(user-menu R4). 동작은 앱 메뉴의 「처음부터 다시 시작」과 같다(app-reset)
    const sec = el('div', 'danger-sec'); sec.setAttribute('role', 'group'); sec.setAttribute('aria-label', T('set.danger.title'));
    sec.append(el('h3', '', T('set.danger.title')));
    const row = el('div', 'srow'); row.setAttribute('role', 'listitem');
    const left = el('div', 'sl'); left.append(el('div', 'sd', T('set.danger.reset.desc')));
    const right = el('div', 'sr');
    const b = el('button', 'btn danger', T('menu.reset')); b.type = 'button'; b.dataset.k = 'reset';
    b.addEventListener('click', () => startReset(true));
    right.append(b); row.append(left, right); sec.append(row);
    return sec;
  }
  const secOpen = {}; // 접힌 회사 구획의 펼침 상태(다시 그려도 유지)
  function renderSettings() {
    const box = $('set-rows');
    const hadFocus = box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    box.replaceChildren();
    { const d = setRows || { cur: 'me' }; $('set-cur').textContent = d.cur === 'me' ? T('set.cur.me') : T('set.cur.co', { name: d.curName || (typeof spNameOf === 'function' ? spNameOf(d.cur) : '') }); }
    const rowEl = (r) => {
      const row = el('div', 'srow'); row.setAttribute('role', 'listitem');
      const left = el('div', 'sl');
      left.append(el('div', 'sn', T('set.' + r.id + '.name')), el('div', 'sd', T('set.' + r.id + '.desc')));
      if (r.detail) {
        const p = { ...r.detail.params };
        if (r.detail.key === 'mem.ok') p.j = T('mem.journal.' + p.j);
        left.append(el('div', 'sx' + (r.status === 'need' ? ' sx-warn' : ''), T(r.detail.key, p)));
      } else left.append(el('div', 'sx', T('set.checking')));
      if (rowNotes[rowKey(r)]) { const n = el('div', 'sx note', rowNotes[rowKey(r)]); n.setAttribute('role', 'status'); left.append(n); }
      const right = el('div', 'sr');
      right.append(el('span', 'pill ' + (r.status || 'wait'), r.status ? T('pill.' + r.status) : '…'));
      if (r.toggle) {
        const lab = el('label', 'tog'); const cb = el('input'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch'); cb.checked = r.toggle.on; cb.disabled = !r.toggle.available || setLoading; cb.dataset.k = 'tog';
        cb.addEventListener('change', async () => {
          cb.disabled = true; const want = cb.checked;
          const kind = r.toggle.kind;
          try { await (kind === 'resume' ? window.maru.setResume(want) : kind === 'autochild' ? window.maru.setAutoChild(want) : kind === 'anychild' ? window.maru.setAnyChild(want) : kind === 'autowake' ? window.maru.setKidAuto('autoWake', want) : kind === 'autodone' ? window.maru.setKidAuto('autoDone', want) : kind === 'wspv' ? window.maru.setWsPreview(want) : kind === 'sched' ? window.maru.setSchedulesPaused(want) : window.maru.setCalendar(want)); } catch (e) { /* 다시 읽기에서 반영 */ }
          if (kind === 'sched') syncSched();
          if (kind !== 'resume' && kind !== 'autochild' && kind !== 'anychild' && kind !== 'autowake' && kind !== 'autodone' && kind !== 'wspv' && kind !== 'sched') { if (!want) forgetDayEvents(); refreshCal(); if (detailOpen && detailMode === 'day') fetchDay(false); } // 끄는 즉시 펼친 일정 제목과 받아 둔 상세를 잊고, 끄면 일정 제목·점이 5초 폴링을 기다리지 않고 바로 사라진다
          setLoading = false; loadSettings(false);
        });
        lab.append(cb, el('span', '', T(r.toggle.kind === 'resume' ? 'resume.toggle' : r.toggle.kind === 'autochild' ? 'autochild.toggle' : r.toggle.kind === 'anychild' ? 'anychild.toggle' : r.toggle.kind === 'autowake' ? 'autowake.toggle' : r.toggle.kind === 'autodone' ? 'autodone.toggle' : r.toggle.kind === 'wspv' ? 'wspv.toggle' : r.toggle.kind === 'sched' ? 'sched.toggle' : 'cal.toggle'))); right.append(lab);
      }
      if (r.action) {
        const b = el('button', 'btn', T('act.' + r.action)); b.type = 'button'; b.dataset.k = rowKey(r); b.disabled = setLoading;
        b.addEventListener('click', () => rowAction(r));
        right.append(b);
      }
      row.append(left, right);
      return row;
    };
    // 구획 하나: 제목(h3, 「위험」과 같은 계열) + 줄들. extra(space) 는 연 적 있는 폴더·칸별 목록 같은 덧붙임
    const secEl = (s, kids, collapsible) => {
      const title = T(s.title, { name: s.name || '' });
      const sec = el(collapsible ? 'details' : 'div', 'set-sec'); sec.dataset.sec = s.id; sec.setAttribute('role', 'group'); sec.setAttribute('aria-label', title);
      if (collapsible) {
        const sum = el('summary', '', title); sum.dataset.k = 'sec-' + s.id; sec.append(sum);
        sec.open = secOpen[s.id] === true;
        sec.addEventListener('toggle', () => { secOpen[s.id] = sec.open; });
      } else sec.append(el('h3', '', title));
      for (const k of kids) sec.append(k);
      return sec;
    };
    const data = setRows || { sections: [], cur: 'me' };
    const secs = data.sections || [];
    const curCo = data.cur !== 'me';
    const cos = secs.filter((s) => s.id !== 'mac' && s.id !== 'me');
    for (const s of secs) {
      if (s.id === 'mac') { // 칸별 목록은 맥 캘린더·미리 알림 설정이라 「이 맥 전체」 캘린더 줄 밑에 둔다(회사 칸에서도 고를 수 있게. 원본은 개인 spaces.json)
        const kids = [];
        for (const r of s.rows) { kids.push(rowEl(r)); if (r.id === 'cal') kids.push(spaceListsBlock()); }
        if (!kids.some((k) => k.id === 'set-splists')) kids.push(spaceListsBlock());
        box.append(secEl(s, [...kids, el('div', 'sd', T('set.sec.mac.note'))], false));
      }
      else if (s.id === 'me') {
        if (s.locked || curCo) { // 회사 칸: 개인 값은 오지 않는다. 안내와 개인 칸으로 가는 단추만
          const row = el('div', 'srow'); row.setAttribute('role', 'listitem');
          const left = el('div', 'sl'); left.append(el('div', 'sd', T('set.sec.me.locked')));
          const right = el('div', 'sr'); const b = el('button', 'btn', T('set.sec.me.go')); b.type = 'button'; b.dataset.k = 'sec-me-go';
          b.addEventListener('click', async () => { const m = modals.find((x) => x.el === $('dlg-settings')); if (m) m.close(); await spGo('me'); });
          right.append(b); row.append(left, right);
          box.append(secEl(s, [row], false));
        } else {
          const kids = [];
          for (const r of s.rows) { kids.push(rowEl(r)); if (r.id === 'hooks') kids.push(childDirsBlock('me')); }
          box.append(secEl(s, kids, false));
        }
      }
    }
    for (const s of cos) { // 회사 구획: 둘 이상이면 접어 둔다(회사 칸에서는 지금 회사 하나뿐이라 펼쳐 둔다)
      const kids = [];
      for (const r of s.rows) { kids.push(rowEl(r)); if (r.id === 'hooks') kids.push(childDirsBlock(s.id)); }
      box.append(secEl(s, kids, cos.length > 1));
    }
    if (profile) box.append(dangerBlock());
    if (hadFocus) { const n = box.querySelector('[data-k="' + hadFocus + '"]'); if (n && !n.disabled) n.focus(); }
  }
  async function rowAction(r) {
    if (r.action === 'login') { // 앱 안 로그인(터미널을 열지 않는다, app/CLAUDE.md 제품 전제): 숨긴 pty 로 claude auth login, 브라우저·코드 입력칸은 로그인 창. 회사 구획이면 그 회사 로그인 흐름
      const k = rowKey(r);
      rowNotes[k] = T('act.loginStarted'); renderSettings();
      const done = (ok, why) => { rowNotes[k] = T(ok ? 'act.loginDone' : why === 'no-claude' ? 'act.loginNoClaude' : why === 'busy' ? 'act.loginBusy' : 'act.loginFail'); loadSettings(true); };
      if (r.space) spLoginBegin(r.space.slice(8), spNameOf(r.space), true); // 회사: 같은 로그인 카드, 끝나면 spLoginEnd 가 settingsLoginDone 으로 다시 읽는다
      else spLoginBegin('~me', '', true, done);
    } else if (r.action === 'hooksSync' && r.space) { // 회사 훅: 그 회사 settings.json 을 다시 합쳐 쓴다(터미널 없음)
      const k = rowKey(r); rowNotes[k] = T('act.hooksSyncing'); renderSettings();
      let res = null; try { res = await window.maru.companyHooksSync(r.space); } catch (e) { res = null; }
      rowNotes[k] = T(res && res.ok ? 'act.hooksSynced' : 'act.hooksSyncFail'); loadSettings(false);
    } else if (PANES[r.action]) {
      try { await window.maru.openPane(PANES[r.action]); } catch (e) { /* 무시 */ }
    } else if (r.action === 'install') installFlow();
  }
  async function installFlow() {
    await installDialogs((t) => { rowNotes.hooks = t; renderSettings(); });
    loadSettings(false);
  }
  // 미리보기 -> 확인 -> 실행(설정과 첫 설정이 함께 쓴다). 설치가 성공하면 true.
  async function installDialogs(setNote) {
    setNote(T('hooks.previewing'));
    let pv = null; try { pv = await window.maru.hooksPreview(); } catch (e) { pv = null; }
    setNote('');
    if (!pv || !pv.ok) {
      await askConfirm({ title: T('hooks.previewFail'), note: pv && pv.reason === 'noInstall' ? T('hooks.noInstall') : '', out: pv && pv.output, cancelLabel: T('common.close') });
      return false;
    }
    const secs = pv.sections || [];
    let okRun = false;
    await askConfirm({
      title: T('hooks.confirmTitle', { n: secs.length }), note: (secs.length ? secs.join(' · ') + '\n' : '') + T('hooks.confirmNote'), out: pv.output,
      okLabel: T('hooks.apply'), runningLabel: T('hooks.running'),
      onConfirm: async () => {
        const r = await window.maru.hooksInstall();
        if (r && ['expired', 'changed', 'cancelled'].includes(r.reason)) return { title: T('hooks.resultFail'), note: T('hooks.' + r.reason), out: '' };
        okRun = !!(r && r.ok);
        return { title: T(r && r.ok ? 'hooks.resultOk' : 'hooks.resultFail'), note: '', out: r && r.output };
      },
    });
    return okRun;
  }
  $('set-close').addEventListener('click', () => { const m = modals.find((x) => x.el === $('dlg-settings')); if (m) m.close(); });
  $('set-recheck').addEventListener('click', () => loadSettings(true));

  // ---- MCP 연결 창(user-menu R5~R8, R22~R28) ----
  // 목록은 main 의 readMcpList 가 지금 칸의 계정으로 `claude mcp list` 를 돌려 읽는다(이름·종류·명령 이름이나 호스트·상태만 온다). 연결 단추는 main 이 숨긴 pty 로 `claude mcp login` 을 돌린다(터미널을 열지 않는다). 끄기·연결 해제는 앱이 하지 않는다.
  let mcpLoading = false; let mcpData = null; let mcpNote = '';
  let mcpLogos = {}; let mcpConn = {}; let mcpRowNote = {}; let mcpPoll = null; let mcpSpace = 'me';
  function mcpStopPoll() { if (mcpPoll) { clearInterval(mcpPoll); mcpPoll = null; } }
  function mcpReset() { mcpData = null; mcpNote = ''; mcpLogos = {}; mcpRowNote = {}; mcpStopPoll(); for (const n of Object.keys(mcpConn)) { try { window.maru.mcpConnectCancel(n); } catch (e) { /* 무시 */ } } mcpConn = {}; }
  // ---- 폰 연결(모바일 화면, docs/specs/mobile.md): 켜기·끄기, Tailscale 로 열기, QR, 연결된 기기 끊기 ----
  let mobTimer = 0;
  function openMobile() {
    if (modalOpen() || su.open) return;
    openModal($('dlg-mob'), $('mob-close'), { close: () => { clearTimeout(mobTimer); closeModal($('dlg-mob')); } });
    $('mob-qr').hidden = true; $('mob-note').textContent = ''; $('mob-acts').textContent = '';
    mobLoad(true);
  }
  async function mobLoad(withQr) {
    let st = null; try { st = await window.maru.mobileStatus(); } catch (e) { st = null; }
    if ($('dlg-mob').hidden || !st) return;
    $('mob-state').textContent = T(st.running ? 'mob.on' : 'mob.off');
    const tg = $('mob-toggle'); tg.textContent = T(st.enabled ? 'mob.turnOff' : 'mob.turnOn');
    tg.onclick = async () => { await window.maru.mobileSetEnabled(!st.enabled); $('mob-qr').hidden = true; mobLoad(!st.enabled); };
    const devs = $('mob-devs'); devs.textContent = ''; $('mob-dev-h').hidden = !st.devices.length;
    for (const d of st.devices) {
      const row = el('div', 'mob-dev'); row.setAttribute('role', 'listitem');
      const t = el('div'); t.append(el('div', '', d.name), el('div', 'hint', d.last ? T('mob.last', { t: new Date(d.last).toLocaleString() }) : T('mob.never')));
      const b = el('button', 'btn ghost', T('mob.revoke')); b.type = 'button';
      b.onclick = async () => { if (!window.confirm(T('mob.revoke.confirm', { name: d.name }))) return; await window.maru.mobileRevoke(d.id); mobLoad(false); };
      const co = el('button', 'btn ghost', T(d.company ? 'mob.co.on' : 'mob.co.off')); co.type = 'button'; co.setAttribute('aria-pressed', String(!!d.company)); co.title = T('mob.co.hint');
      co.onclick = async () => { await window.maru.mobileSetDevice(d.id, { company: !d.company, answer: d.answer !== false }); mobLoad(false); };
      const bs = el('div', 'btn-row'); bs.append(co, b);
      row.append(t, bs); devs.append(row);
    }
    if (st.running && withQr) mobPair();
  }
  async function mobPair() {
    clearTimeout(mobTimer);
    let p = null; try { p = await window.maru.mobilePairStart(); } catch (e) { p = null; }
    if ($('dlg-mob').hidden || !p) return;
    const acts = $('mob-acts'); acts.textContent = ''; $('mob-note').textContent = '';
    if (!p.ts.found) { $('mob-note').textContent = T('mob.ts.none'); return; }
    if (!p.ts.online) { $('mob-note').textContent = T('mob.ts.offline'); return; }
    if (!p.url) { $('mob-note').textContent = T('mob.ts.noName'); return; }
    if (!p.ts.serving) {
      $('mob-note').textContent = T('mob.ts.serveNote');
      const b = el('button', 'btn primary', T('mob.ts.serve')); b.type = 'button';
      b.onclick = async () => {
        b.disabled = true; const r = await window.maru.mobileTsServe();
        if (r && r.ok) return mobPair();
        b.disabled = false; $('mob-note').textContent = T(r && r.reason === 'busy' ? 'mob.ts.busy' : r && r.reason === 'enable' ? 'mob.ts.enable' : 'mob.ts.fail');
        if (r && r.reason === 'enable' && !$('mob-ts-en')) { const en = el('button', 'btn', T('mob.ts.enableBtn')); en.type = 'button'; en.id = 'mob-ts-en'; en.onclick = () => window.maru.mobileTsEnable(); acts.append(en); }
      };
      acts.append(b); return;
    }
    mobDrawQr(p.qr); $('mob-code').textContent = typeof p.short === 'string' ? p.short : ''; $('mob-qr').hidden = false; $('mob-qr-note').textContent = T('mob.qr.note', { m: Math.max(1, Math.round((p.expiresAt - Date.now()) / 60000)) });
    const again = el('button', 'btn ghost', T('mob.qr.again')); again.type = 'button'; again.onclick = mobPair; acts.append(again);
    mobTimer = setTimeout(() => { if (!$('dlg-mob').hidden) mobLoad(false); }, Math.max(0, p.expiresAt - Date.now()) + 1000);
  }
  function mobDrawQr(qr) {
    const c = $('mob-qrc'); const x = c.getContext('2d'); const n = qr && Number.isInteger(qr.n) ? qr.n : 0;
    const cs = getComputedStyle(document.documentElement); // QR 은 밝은 바탕에 어두운 칸이어야 카메라가 읽는다(테마와 무관한 고정 변수)
    x.fillStyle = cs.getPropertyValue('--qr-bg').trim() || 'white'; x.fillRect(0, 0, c.width, c.height);
    if (!n || typeof qr.cells !== 'string' || qr.cells.length !== n * n) return;
    const q = 4; const s = Math.floor(c.width / (n + q * 2)); const o = Math.floor((c.width - s * n) / 2);
    x.fillStyle = cs.getPropertyValue('--qr-fg').trim() || 'black';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.cells[r * n + k] === '1') x.fillRect(o + k * s, o + r * s, s, s);
  }
  function openMcp() {
    if (modalOpen() || su.open) return;
    openModal($('dlg-mcp'), $('mcp-close'), { close: () => { closeModal($('dlg-mcp')); mcpReset(); } });
    mcpReset(); mcpSpace = spCur;
    $('mcp-cur').textContent = mcpSpace === 'me' ? T('set.cur.me') : T('set.cur.co', { name: spNameOf(mcpSpace) });
    renderMcp(); loadMcp();
  }
  async function loadMcp() {
    if (mcpLoading) return;
    mcpLoading = true; renderMcp();
    let r = null; try { r = await window.maru.mcpList(); } catch (e) { r = null; }
    mcpLoading = false;
    if ($('dlg-mcp').hidden) return;
    mcpData = r && r.ok && Array.isArray(r.servers) ? r : { ok: false, reason: r && r.reason === 'no-claude' ? 'no-claude' : 'fail' };
    renderMcp();
    if (mcpData.ok) mcpLoadLogos();
  }
  async function mcpLoadLogos() { // 로고는 목록을 먼저 보인 뒤 따로 받는다(느려도 목록이 기다리지 않는다)
    const doms = [...new Set(mcpData.servers.map((s) => Lib.mcpLogoDomain(s.kind, s.target)).filter(Boolean))];
    if (!doms.length) return;
    let m = null; try { m = await window.maru.mcpLogos(doms); } catch (e) { m = null; }
    if ($('dlg-mcp').hidden || !m || typeof m !== 'object') return;
    for (const d of doms) if (typeof m[d] === 'string' && m[d].startsWith('data:image/')) mcpLogos[d] = m[d];
    renderMcp();
  }
  function mcpIcon(s, disp) {
    const box = el('span', 'mcp-ico'); box.setAttribute('aria-hidden', 'true');
    const av = Lib.mcpAvatar(disp.label);
    const letter = () => { box.replaceChildren(); box.classList.remove('has-img'); box.style.setProperty('--mcp-c', 'var(' + av.cssVar + ')'); box.textContent = av.letter; };
    const dom = Lib.mcpLogoDomain(s.kind, s.target);
    if (dom && mcpLogos[dom]) {
      const img = document.createElement('img'); img.alt = ''; img.src = mcpLogos[dom]; box.classList.add('has-img');
      img.addEventListener('error', letter); box.append(img);
    } else letter();
    return box;
  }
  async function mcpConnectClick(s) {
    const ck = Lib.mcpConnectKind(s); if (!ck) return;
    delete mcpRowNote[s.name];
    if (ck === 'claudeai') { // claude.ai 계정 단위 연결: 설정 페이지를 브라우저로 연다
      let r = null; try { r = await window.maru.connectClaudeAiOpen(); } catch (e) { r = null; }
      mcpRowNote[s.name] = T(r && r.ok ? (mcpSpace === 'me' ? 'mcp.claudeai.me' : 'mcp.claudeai.co') : 'mcp.claudeai.fail'); renderMcp(); return;
    }
    mcpConn[s.name] = { phase: 'running' }; renderMcp();
    let r = null; try { r = await window.maru.mcpConnect(s.name); } catch (e) { r = null; }
    if (!r || !r.ok) { mcpConn[s.name] = { phase: 'fail' }; renderMcp(); return; }
    if (!mcpPoll) mcpPoll = setInterval(mcpTick, 1500);
  }
  async function mcpTick() {
    if ($('dlg-mcp').hidden) { mcpStopPoll(); return; }
    const names = Object.keys(mcpConn).filter((n) => mcpConn[n].phase === 'running' || mcpConn[n].phase === 'paste');
    if (!names.length) { mcpStopPoll(); return; }
    let reload = false; let fill = false;
    for (const n of names) {
      let st = null; try { st = await window.maru.mcpConnectState(n); } catch (e) { st = null; }
      if (!mcpConn[n]) continue;
      if (!st || !st.ok) mcpConn[n] = { phase: 'fail' };
      else if (st.unsupported) { delete mcpConn[n]; fill = true; } // 이 판에는 mcp login 이 없다: 기존 /mcp 채우기로
      else if (st.done) { delete mcpConn[n]; reload = true; }
      else if (st.failed || st.none) mcpConn[n] = { phase: 'fail' };
      else mcpConn[n] = { phase: st.needPaste ? 'paste' : 'running', hasUrl: !!st.hasUrl };
    }
    renderMcp();
    if (fill) { mcpNote = T('mcp.conn.noLogin'); renderMcp(); $('mcp-fill').click(); }
    else if (reload) loadMcp();
  }
  async function mcpPaste(name, input) {
    const v = input.value.trim(); if (!v) return;
    let r = null; try { r = await window.maru.mcpConnectPaste(name, v); } catch (e) { r = null; }
    if (r && r.ok) { input.value = ''; mcpConn[name] = { phase: 'running' }; } else mcpRowNote[name] = T('mcp.conn.pasteBad');
    renderMcp();
  }
  function renderMcp() {
    const box = $('mcp-rows'); box.replaceChildren();
    $('mcp-refresh').disabled = mcpLoading;
    $('mcp-note').textContent = mcpNote;
    if (mcpLoading || !mcpData) { // 읽는 동안 앱의 공용 회전 표시(.spin)를 글 앞에 둔다. 동작 줄이기면 전역 규칙이 멈춘다
      const w = el('div', 'empty mcp-loading'); const sp = el('span', 'spin'); sp.setAttribute('aria-hidden', 'true');
      w.append(sp, el('span', '', T('mcp.loading'))); box.append(w); return;
    }
    if (!mcpData.ok) { box.append(el('div', 'empty', T(mcpData.reason === 'no-claude' ? 'mcp.err.noClaude' : 'mcp.err.fail'))); return; }
    if (!mcpData.servers.length) { box.append(el('div', 'empty', T('mcp.empty'))); return; }
    for (const s of mcpData.servers) { // 글은 모두 textContent 로만(이름·호스트는 바깥에서 온 값)
      const row = el('div', 'srow mcp-row'); row.setAttribute('role', 'listitem');
      const disp = Lib.mcpDisplay(s.name);
      const left = el('div', 'sl');
      const nm = el('div', 'sn', disp.label);
      if (disp.claudeAi) nm.append(el('span', 'mcp-tag', 'claude.ai'));
      left.append(nm);
      const kind = ['stdio', 'http', 'sse'].includes(s.kind) ? s.kind : 'stdio';
      left.append(el('div', 'sd', T('mcp.kind.' + kind) + (s.target ? ' · ' + s.target : '')));
      const st = ['connected', 'auth', 'failed', 'pending', 'off'].includes(s.status) ? s.status : 'unknown';
      const cn = mcpConn[s.name]; const ck = Lib.mcpConnectKind(s);
      const right = el('div', 'sr');
      right.append(el('span', 'pill mcp-' + st, T('mcp.status.' + st)));
      if (cn && cn.phase === 'running') {
        const w = el('span', 'mcp-wait'); const sp = el('span', 'spin'); sp.setAttribute('aria-hidden', 'true');
        const cb = el('button', 'btn ghost mcp-small', T('common.cancel')); cb.type = 'button';
        cb.addEventListener('click', () => { try { window.maru.mcpConnectCancel(s.name); } catch (e) { /* 무시 */ } delete mcpConn[s.name]; renderMcp(); });
        w.append(sp, el('span', '', T('mcp.conn.continue')), cb); right.append(w);
      } else if (ck) {
        const b = el('button', 'btn primary mcp-small', T(cn && cn.phase === 'fail' ? 'mcp.conn.retry' : 'mcp.conn.btn')); b.type = 'button'; b.dataset.k = 'mcp-connect';
        b.addEventListener('click', () => mcpConnectClick(s)); right.append(b);
      } else if (st === 'failed' && kind === 'stdio') left.append(el('div', 'sd', T('mcp.stdioFail')));
      row.append(mcpIcon(s, disp), left, right);
      const extra = [];
      if (cn && cn.phase === 'paste') {
        const f = el('div', 'mcp-paste'); const inp = el('input'); inp.type = 'text'; inp.placeholder = T('mcp.conn.pastePh'); inp.setAttribute('aria-label', T('mcp.conn.pasteAria')); inp.autocomplete = 'off'; inp.spellcheck = false;
        const ok = el('button', 'btn primary mcp-small', T('mcp.conn.pasteGo')); ok.type = 'button';
        ok.addEventListener('click', () => mcpPaste(s.name, inp)); inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') mcpPaste(s.name, inp); });
        f.append(el('div', 'sd', T('mcp.conn.pasteNote')), inp, ok); extra.push(f);
      }
      if (cn && cn.phase === 'fail') extra.push(el('div', 'sd mcp-err', T('mcp.conn.fail')));
      if (mcpRowNote[s.name]) extra.push(el('div', 'sd', mcpRowNote[s.name]));
      if (extra.length) { const wrap = el('div', 'mcp-item'); row.classList.add('mcp-in'); wrap.append(row, ...extra); box.append(wrap); } else box.append(row);
    }
  }
  $('mcp-close').addEventListener('click', () => { const m = modals.find((x) => x.el === $('dlg-mcp')); if (m) m.close(); });
  $('mcp-refresh').addEventListener('click', () => loadMcp());
  $('mcp-fill').addEventListener('click', async () => {
    const fb = $('mcp-fill'); if (fb.disabled) return;
    fb.disabled = true; // 기다리는 동안 끈다(main 도 같은 요청을 한 번만 받는다)
    let r = null; try { r = await window.maru.mcpFill(activeId || ''); } catch (e) { r = null; }
    fb.disabled = false;
    if (r && r.ok) { const m = modals.find((x) => x.el === $('dlg-mcp')); if (m) m.close(); flashNote(T('mcp.filled')); return; } // 창을 닫아야 입력줄이 보인다
    mcpNote = T(r && r.reason ? Lib.fillNoticeKey(r.reason) : 'mcp.err.fill'); renderMcp();
  });

  function openInboxCard() { // 사용자 메뉴의 「승인함」: 접혀 있으면 펴고, 카드를 보이는 곳으로 가져와 첫 승인 줄(없으면 제목)에 초점을 둔다
    const fold = document.querySelector('#inbox .fold-b');
    if (fold && fold.getAttribute('aria-expanded') === 'false') fold.click();
    const card = $('inbox'); if (card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
    const target = $('inbox-approvals').querySelector('button') || fold || $('inbox-toggle');
    if (target) target.focus();
  }

  // ---- 스킬 「수정」 화면(user-menu R9~R16) ----
  // 고칠 점을 말로 쓰면 main 이 지금 판을 이전판으로 보관하고 입력줄에 고정 문장을 채운다(Enter 는 사용자). 고치는 일은 에이전트가 제안 폴더 안에서만 한다.
  // 승인함 상세(renderer-side.js 의 renderInboxDetail)가 renderSkillExtras 를 부른다. 글은 모두 textContent 로만 그린다.
  let reviseOpen = false; let reviseDraft = ''; let histSel = 0; let histKey = ''; let histDiff = null;
  const inboxRevise = (slug, ask) => inboxRun(() => window.maru.inboxReviseSkill(activeId || '', slug, ask), (r) => { const m = T(r && r.held ? 'inbox.ok.revise.held' : 'inbox.ok.revise'); inboxNote(m, 12000); return m; }, slug);
  async function loadSkillDiff(slug, n, sig) {
    const key = slug + ':' + n + ':' + sig;
    if (histKey === key) return;
    histKey = key; histDiff = null;
    let r = null; try { r = await window.maru.inboxSkillDiff(slug, n); } catch (x) { r = null; }
    if (histKey !== key || !inboxDet || inboxDet.slug !== slug || !detailOpen || detailMode !== 'inbox') return;
    histDiff = { key, res: r && r.ok ? r : { ok: false } };
    renderInboxDetail(false);
  }
  async function revertSkillTo(slug, n) { // 지금 판을 보관하고 이전판 n 으로 되돌린다(확인 창은 main). 성공해도 상세를 닫지 않고 새 내용을 보인다
    if (inboxBusy) return; inboxBusy = true;
    let res = null; try { res = await window.maru.inboxRevertSkill(slug, n); } catch (x) { res = null; }
    inboxBusy = false;
    const note = $('id-note');
    if (res && res.ok) { note.textContent = T('inbox.ok.revert'); histSel = 0; histKey = ''; histDiff = null; await poll(); await reloadInboxDetail(); }
    else if (!(res && res.reason === 'cancel')) note.textContent = inboxResultText(res, slug);
  }
  function reviseForm(d) {
    const box = el('div', 'rv-form'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('inbox.revise.title'));
    box.append(el('h3', 'pd-h', T('inbox.revise.title')));
    const lab = el('label', 'hint', T('inbox.revise.label')); lab.htmlFor = 'rv-text';
    const ta = el('textarea', 'rv-text'); ta.id = 'rv-text'; ta.rows = 3; ta.maxLength = 500; ta.value = reviseDraft; ta.placeholder = T('inbox.revise.ph');
    const go = el('button', 'btn primary', T('inbox.revise.go')); go.type = 'button'; go.disabled = !ta.value.trim();
    ta.addEventListener('input', () => { reviseDraft = ta.value; go.disabled = !ta.value.trim(); });
    go.addEventListener('click', () => inboxRevise(d.slug, reviseDraft));
    const cancel = el('button', 'btn ghost', T('common.cancel')); cancel.type = 'button';
    cancel.addEventListener('click', () => { reviseOpen = false; renderInboxDetail(false); });
    const row = el('div', 'btn-row'); row.append(cancel, go);
    box.append(lab, ta, row, el('div', 'hint', T('inbox.revise.note')));
    return box;
  }
  function recheckBlock(c) { // 수정한 스킬을 다시 검사한 결과. 앱은 설치를 막지 않고 알리기만 한다
    const box = el('div', 'rv-check');
    box.append(el('h3', 'pd-h', T('inbox.recheck.title')));
    if (!c.recommend) { const p = el('span', 'pill need', T('inbox.recheck.notrec')); p.setAttribute('role', 'status'); box.append(p); }
    const items = [...c.problems.map((x) => ({ code: x })), ...c.risks, ...c.warns];
    if (!items.length) box.append(el('div', 'hint', T('inbox.recheck.ok')));
    else { const ul = el('ul', 'id-list' + (c.recommend ? '' : ' risk')); for (const it of items) ul.append(el('li', '', T('inbox.recheck.' + it.code, { file: it.file || '' }))); box.append(ul); }
    return box;
  }
  function diffBlock(d, sel) {
    const box = el('div', 'rv-diff');
    box.append(el('h3', 'pd-h', T('inbox.hist.title')));
    const bar = el('div', 'rv-bar');
    const lab = el('label', 'hint', T('inbox.hist.pick')); lab.htmlFor = 'rv-sel';
    const select = el('select', 'rv-sel'); select.id = 'rv-sel';
    for (const h of [...d.history].reverse()) { const o = el('option', '', T('inbox.hist.ver', { n: h.n, at: agoText(h.at) })); o.value = String(h.n); o.selected = h.n === sel; select.append(o); }
    select.addEventListener('change', () => { histSel = Number(select.value); renderInboxDetail(false); });
    const rv = el('button', 'btn', T('inbox.act.revert')); rv.type = 'button'; rv.dataset.k = 'revert';
    rv.setAttribute('aria-label', T('inbox.hist.revert.aria', { n: sel }));
    rv.addEventListener('click', () => revertSkillTo(d.slug, sel));
    bar.append(lab, select, rv); box.append(bar);
    const res = histDiff && histDiff.key === d.slug + ':' + sel + ':' + d.sig ? histDiff.res : null;
    if (!res) box.append(el('div', 'hint', T('inbox.hist.loading')));
    else if (!res.ok) box.append(el('div', 'hint', T('inbox.hist.fail')));
    else if (!res.files.length) box.append(el('div', 'hint', T('inbox.hist.same')));
    else for (const f of res.files) {
      box.append(el('div', 'rv-file', T('inbox.hist.file.' + f.status, { name: f.name, add: f.added, del: f.removed })));
      if (f.tooBig) { box.append(el('div', 'hint', T('inbox.hist.big'))); continue; }
      const pre = el('div', 'rv-lines'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', f.name);
      for (const l of f.lines) {
        const cls = l.k === '+' ? 'add' : l.k === '-' ? 'del' : l.k === '~' ? 'gap' : '';
        pre.append(el('div', 'rv-ln' + (cls ? ' ' + cls : ''), l.k === '~' ? '…' : (l.k === ' ' ? '  ' : l.k + ' ') + l.s));
      }
      box.append(pre);
    }
    return box;
  }
  function renderSkillExtras(d, body) {
    if (reviseOpen) body.prepend(reviseForm(d));
    if (d.recheck) body.append(recheckBlock(d.recheck));
    if (Array.isArray(d.history) && d.history.length) {
      const sel = d.history.some((h) => h.n === histSel) ? histSel : d.history[d.history.length - 1].n;
      body.append(diffBlock(d, sel));
      loadSkillDiff(d.slug, sel, d.sig || '');
    }
  }

  // ---- 업그레이드 패널 ----
  let updAnchor = 'top';
  let updNotice = null; let updOpen = false; let updView = null; let updPhase = 'idle'; let updMsg = ''; let updPct = 0;
  function renderUpdate() {
    $('upd-cur').textContent = T('upd.current', { v: (updView && updView.current) || version || '-' });
    const v = updView; let msg = T('upd.checking');
    if (updPhase === 'downloading') msg = updPct >= 100 ? T('upd.verifying') : T('upd.downloading', { p: updPct });
    else if (updMsg) msg = updMsg;
    else if (v) {
      if (v.status === 'unconfigured') msg = T('upd.unconfigured');
      else if (v.status === 'none') msg = T('upd.none');
      else if (v.status === 'available') msg = T('upd.available', { v: v.latest || '' });
      else msg = T('upd.error') + (v.message ? ' · ' + v.message : '');
    }
    const nb = $('upd-notice'); nb.hidden = !updNotice;
    if (updNotice) nb.textContent = T('upd.finish.' + updNotice.status, { v: updNotice.version || '' }) + (updNotice.message ? ' · ' + updNotice.message : '');
    $('upd-msg').textContent = msg;
    const showNotes = v && v.status === 'available' && v.notes && updPhase === 'idle';
    $('upd-notes').hidden = !showNotes; $('upd-notes').textContent = showNotes ? v.notes : '';
    $('upd-bar').hidden = updPhase !== 'downloading'; $('upd-bar-fill').style.width = updPct + '%';
    const acts = $('upd-actions'); acts.replaceChildren();
    const btn = (label, fn, cls) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', fn); acts.append(b); return b; };
    if (updPhase === 'downloading') return;
    if (v && v.status === 'available') btn(T('upd.download'), startDownload, 'primary');
    if (v && v.repoBehind) btn(T('upd.pull'), doPull);
    btn(T('upd.recheck'), () => doCheck());
  }
  async function doCheck() {
    updView = null; updMsg = ''; renderUpdate();
    try { updView = await window.maru.updateCheck(); } catch (e) { updView = { status: 'error', current: version }; }
    renderUpdate();
  }
  async function startDownload() {
    updPhase = 'downloading'; updPct = 0; updMsg = ''; renderUpdate();
    let r = null; try { r = await window.maru.updateDownload(); } catch (e) { r = null; }
    updPhase = 'idle';
    if (!r || !r.ok) { updMsg = T('upd.downloadFail') + (r && r.message ? ' · ' + r.message : ''); renderUpdate(); return; }
    closeUpdate(false);
    const working = () => Lib.anySessionWorking(wsList); // 일하는 중 판정은 대화 지우기 단추와 같다(L.chatClearBlock)
    const busyNow = working();
    await askConfirm({
      title: T('upd.installTitle'), note: (busyNow ? T('upd.installBusy') : T('upd.installWarn')) + '\n' + T('upd.permWarn'),
      okLabel: busyNow ? T('upd.installWhenDone') : T('upd.install'), cancelLabel: busyNow ? T('upd.later') : undefined,
      onConfirm: async () => {
        if (working()) { updWaitStart(); return { title: T('upd.waitTitle'), note: T('upd.waitNote'), out: '' }; } // 누르는 사이에 일이 시작됐어도 바로 닫지 않는다
        return await updInstallNow();
      },
    });
  }
  async function updInstallNow() {
    const x = await window.maru.updateInstall();
    return x && x.ok ? { title: T('upd.install'), note: '', out: '' } : { title: T('upd.installFail'), note: T('upd.installFailNote'), out: '', more: x && x.message ? x.message : '' };
  }
  let updWaitTimer = 0;
  function updWaitStart() { // 모든 대화가 쉴 때까지 1.5초마다 보고, 쉬면 설치하고 다시 시작한다. 기다리는 동안 띠 문구를 보인다
    if (updWaitTimer) return;
    const tick = async () => {
      if (Lib.anySessionWorking(wsList)) { flashNote(T('upd.waitBand')); return; }
      clearInterval(updWaitTimer); updWaitTimer = 0; flashNote('');
      const r = await updInstallNow();
      if (r.title === T('upd.installFail')) flashNote(r.note);
    };
    updWaitTimer = setInterval(tick, 1500); flashNote(T('upd.waitBand'));
  }
  async function doPull() {
    let r = null; try { r = await window.maru.updatePull(); } catch (e) { r = null; }
    updMsg = T('upd.pullDone', { m: (r && r.message) || (r && r.ok ? 'OK' : T('set.fail')) });
    renderUpdate();
    try { updView = await window.maru.updateCheck(); } catch (e) { /* 유지 */ }
    renderUpdate();
  }
  function placeUpdate() {
    if (updAnchor === 'top') placeBelow($('pop-update'), $('upgrade-btn'));
    else placeAbove($('pop-update'), $('user-chip'));
  }
  function openUpdate(from) {
    if (modalOpen()) return;
    closeMenu(false);
    updAnchor = from === 'top' ? 'top' : 'menu';
    updOpen = true; updMsg = ''; $('pop-update').hidden = false;
    if (updAnchor === 'top') $('upgrade-btn').setAttribute('aria-expanded', 'true');
    renderUpdate(); placeUpdate();
    $('pop-update').tabIndex = -1; $('pop-update').focus();
    doCheck().then(() => placeUpdate());
  }
  function closeUpdate(refocus) {
    if (!updOpen) return;
    updOpen = false; updNotice = null; $('pop-update').hidden = true; $('upgrade-btn').setAttribute('aria-expanded', 'false');
    if (refocus) ((updAnchor === 'top' && !$('upgrade-btn').hidden) ? $('upgrade-btn') : $('user-chip')).focus();
  }
  $('upgrade-btn').addEventListener('click', () => { if (updOpen) closeUpdate(true); else openUpdate('top'); });
  window.maru.onUpdateProgress((p) => { updPct = p; if (updOpen && updPhase === 'downloading') renderUpdate(); });

  // ---- 파일 끌어다 놓기: 터미널 영역에만. 경로는 main 이 검증해 bracketed paste 로 넣는다(Enter 없음) ----
  const dropZone = document.querySelector('.term-wrap');
  const hasFiles = (e) => !!e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0;
  // 창 어디서든 파일 drop 이 페이지 이동을 일으키지 않게(터미널 밖은 무시). 텍스트 drag 는 건드리지 않는다.
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); if (!dropZone.contains(e.target) && !readEl.contains(e.target)) e.dataTransfer.dropEffect = 'none'; } }); // 읽기 화면 판 위에서는 그 판의 처리기가 정한 dropEffect 를 덮지 않는다
  window.addEventListener('drop', (e) => { if (hasFiles(e)) e.preventDefault(); });
  const canDrop = () => !!activeId && !modalOpen() && !detailOpen && !readTermFolded; // 접힌 띠에는 놓지 않는다(보이지 않는 터미널에 경로가 들어가면 안 된다)
  dropZone.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const ok = canDrop();
    e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
    dropZone.classList.toggle('drop', ok);
  });
  dropZone.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !dropZone.contains(e.relatedTarget)) dropZone.classList.remove('drop'); });
  dropZone.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation();
    dropZone.classList.remove('drop');
    const files = Array.prototype.slice.call(e.dataTransfer.files || []);
    if (!files.length) return;
    if (readTermFolded) { note(T('read.drop.folded')); return; }
    if (!canDrop()) { note(T('drop.busy-ui')); return; }
    let res = null;
    try { res = await window.maru.dropFiles(activeId, files); } catch (x) { /* 무시 */ }
    if (!res || !res.ok) note(T(Lib.dropNoticeKey(res && res.reason)));
    focusTerm();
  });
  document.addEventListener('dragend', () => { dropZone.classList.remove('drop'); setReadDrop(false); });

  // ---- 읽기 화면에 파일 끌어다 놓기: 이미지는 붙여넣기와 같은 길(readPasteBytes)로 첨부하고, 그 밖의 파일·폴더는 main(read:drop-paths)이 검증해 돌려준 경로 글을 입력창의 커서 자리에 넣는다. 보내지 않는다 ----
  const readDropEl = $('read-drop');
  function setReadDrop(on) {
    const show = on || readDevDropShow;
    readEl.classList.toggle('drop', show); readDropEl.hidden = !show;
    const m = $('read-drop-msg'); const t = T('read.drop.hint'); if (m.textContent !== t) m.textContent = t;
  }
  const readDropState = () => ({ on: readCurOn, hidden: readEl.hidden, modal: modalOpen(), detail: detailOpen, sending: readSending, fillBusy: readFillBusy, pasting: readPasting, ended: readEndedFlag(), hasWs: !!activeId && activeId === readCurId });
  const readCanDrop = () => Lib.readDropCan(readDropState());
  readEl.addEventListener('dragstart', (e) => { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); }); // 읽기 화면 안의 그림(첨부 썸네일 등)을 끌어서 다시 놓는 일을 막는다
  readEl.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const ok = readCanDrop();
    e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
    setReadDrop(ok);
  });
  readEl.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !readEl.contains(e.relatedTarget)) setReadDrop(false); });
  readEl.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation();
    setReadDrop(false);
    const files = Array.prototype.slice.call(e.dataTransfer.files || []);
    if (!files.length) return;
    const why = Lib.readDropWhy(readDropState());
    if (why) { readDropNote(T(why === 'wait' ? 'drop.wait' : 'drop.busy-ui')); return; }
    readDropHandle(files);
  });
  function readDropNote(msg, ms) { // 일시 안내(놓기·원격): 오른쪽 칸(note)은 읽기 화면에서 눈에 띄지 않으므로 읽기 입력창 아래에도 보인다. 끝나면 잠금 안내가 다시 보인다
    note(msg, ms); readDropMsg = msg; renderReadInput();
    clearTimeout(readDropMsgTimer); readDropMsgTimer = setTimeout(() => { readDropMsg = ''; renderReadInput(); }, Number.isFinite(ms) ? ms : 4000);
  }
  async function readDropPng(file) { // main 이 풀지 못한 이미지 형식(webp·gif·avif 등)을 이 창에서 PNG 로 바꾼다. 못 바꾸면 null
    let bmp = null;
    try {
      bmp = await createImageBitmap(file);
      if (!(bmp.width > 0 && bmp.height > 0) || bmp.width * bmp.height > 100000000) return null; // main 의 PASTE_PIXELS_MAX 와 같다
      const k = Math.min(1, 2576 / Math.max(bmp.width, bmp.height)); // main 의 PASTE_EDGE_MAX 처럼 긴 변을 줄여 PNG 가 커지지 않게 한다
      const cw = Math.max(1, Math.round(bmp.width * k)); const ch = Math.max(1, Math.round(bmp.height * k));
      const cv = new OffscreenCanvas(cw, ch); cv.getContext('2d').drawImage(bmp, 0, 0, cw, ch);
      const blob = await cv.convertToBlob({ type: 'image/png' });
      if (!blob || !(blob.size > 0) || blob.size > READ_PASTE_MAX) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } catch (x) { return null; } finally { try { if (bmp) bmp.close(); } catch (x) { /* 무시 */ } }
  }
  async function readDropImage(id, file) { // 이미지 하나를 붙여넣기와 같은 길로 첨부한다. '' 성공 | 'busy'(조용히 무시) | 'noimage'(main 이 이미지로 풀지 못함) | 그 밖의 거부 이유(붙여넣기 문구 키)
    readPasting = true;
    let res = null;
    try {
      res = await window.maru.readPasteBytes(id, new Uint8Array(await file.arrayBuffer()));
      if (res && res.ok !== true && res.reason === 'noimage') { const png = await readDropPng(file); if (png) res = await window.maru.readPasteBytes(id, png); }
    } catch (x) { res = null; } finally { readPasting = false; }
    if (!res || res.ok !== true || typeof res.token !== 'string') {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      return r === 'busy' ? 'busy' : r === 'noimage' ? 'noimage' : r === 'toobig' ? 'toobig' : r === 'full' ? 'maxatt' : 'invalid';
    }
    const dropTok = () => { try { Promise.resolve(window.maru.readPasteDrop(id, res.token)).catch(() => {}); } catch (x) { /* 무시 */ } };
    if (id !== activeId || id !== readCurId || readSending || readFillBusy) { dropTok(); return 'busy'; } // 기다리는 사이 보내기가 시작되었거나 작업 공간이 바뀌었다: 받을 수 없는 상태
    if (readAtts.length >= READ_ATT_MAX) { dropTok(); return 'maxatt'; }
    const thumb = typeof res.thumb === 'string' && res.thumb.length <= 400000 && READ_THUMB_RE.test(res.thumb) ? res.thumb : null;
    readAtts.push({ token: res.token, thumb }); readNoteKey = ''; renderReadInput(); // 붙여넣기와 같이 안내를 비운다
    return '';
  }
  function readDropPut(r) { // 되돌리기(Cmd+Z) 기록에 남도록 execCommand 로 넣는다. 선택을 넣을 자리(선택의 끝)로 옮긴 뒤 넣으므로 선택한 글은 바뀌지 않는다. 안 되면 setRangeText
    readTa.focus();
    const before = readTa.value; let done = false;
    try { readTa.setSelectionRange(r.at, r.at); done = document.execCommand('insertText', false, r.put) === true && readTa.value === r.value; } catch (x) { done = false; }
    if (done) return;
    try { if (readTa.value !== before) readTa.value = before; readTa.setRangeText(r.put, r.at, r.at, 'end'); } catch (x) { readTa.value = r.value; }
  }
  async function readDropHandle(files) {
    const id = readCurId; if (!id || id !== activeId) return;
    const plan = Lib.readDropPlan(files.map((f) => ({ type: f.type, size: f.size })), READ_ATT_MAX - readAtts.length, READ_PASTE_MAX);
    let key = plan.over ? 'maxatt' : plan.big ? 'toobig' : '';
    const others = plan.others.map((i) => files[i]);
    for (const i of plan.images) { // 한 번에 하나씩 차례로(readPasting)
      if (id !== activeId || id !== readCurId) break;
      if (readSending || readFillBusy) { key = 'dropwait'; break; }
      if (readAtts.length >= READ_ATT_MAX) { key = 'maxatt'; break; }
      if (readPasting) { key = 'dropwait'; continue; } // 다른 붙여넣기·놓기가 처리 중이라 건너뛴 이미지: "지금은 받을 수 없습니다" 로 알린다
      const r = await readDropImage(id, files[i]);
      if (r === 'noimage') others.push(files[i]); else if (r === 'busy') key = 'dropwait'; else if (r !== '') key = r;
    }
    if (others.length && id === activeId && id === readCurId) {
      if (readSending || readFillBusy) { readDropNote(T('drop.wait')); }
      else {
        let res = null;
        try { res = await window.maru.readDropPaths(id, others); } catch (x) { res = null; }
        if (id !== activeId || id !== readCurId) { readDropNote(T('drop.inactive')); }
        else if (!res || res.ok !== true || typeof res.text !== 'string') readDropNote(T(Lib.dropNoticeKey(res && res.reason)));
        else if (readSending || readFillBusy) readDropNote(T('drop.wait'));
        else if (readComposing) key = 'dropime'; // 한글 조합 중에는 경로 글을 넣지 않는다(조합 중인 글이 깨진다)
        else {
          const r = Lib.readDropInsert(readTa.value, readTa.selectionStart, readTa.selectionEnd, res.text, readPasteTexts());
          if (!r.ok) { if (r.reason === 'toolong') key = 'droplong'; else readDropNote(T('drop.invalid')); }
          else {
            readDropPut(r); readNoteKey = ''; readLastFill = ''; readFitTa(); renderReadInput();
            try { readTa.setSelectionRange(r.caret, r.caret); } catch (x) { /* 무시 */ }
          }
        }
      }
    }
    if (key && id === activeId) { readNoteKey = key; renderReadInput(); }
  }

  // ---- ⌘숫자(main 메뉴 accelerator 가 번호를 대상으로 바꿔 보낸다) ----
  // 작업 공간만 온다(12-17: 프로젝트 줄로 넘어가던 번호는 뺐다). main 이 이미 전환했고 여기서는 열려 있던 프로젝트 상세만 닫는다. 모달(설정·온보딩 등)이 열려 있으면 그대로 둔다.
  window.maru.onGoto((kind) => {
    if (kind === 'workspace' && !modalOpen()) closeDetail(true);
  });

  // ---- ⌘⇧↑/↓: 왼쪽 패널의 위·아래 대상으로(작업 공간 끝에서 아래는 첫 프로젝트로, 첫 프로젝트에서 위는 마지막 작업 공간으로). 맨 처음·맨 끝에서는 멈춘다 ----
  document.addEventListener('keydown', (e) => {
    if (!Lib.isStepKey(e) || modalOpen()) return;
    const t = e.target;
    if (t && t.closest && !t.closest('.xterm') && ((t.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel|)$/.test(t.type || '')) || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; // 글자 입력칸에서는 원래 뜻(처음·끝까지 선택)을 둔다
    e.preventDefault(); e.stopPropagation();
    if (!stepReady) return; // 앞 이동(작업 공간 전환)이 끝난 뒤에만 다음으로
    const targets = Lib.numberTargets(Lib.visibleWsIds(Lib.hierarchyOrder(spVisible(wsList)), wsCollapsedIds, activeId), Lib.visibleProjectKeys(projView.open, projView.collapsed), Infinity);
    const wsCur = activeId ? { kind: 'workspace', id: activeId } : null;
    const pjCur = detailOpen && detailMode === 'project' && detailKey ? { kind: 'project', id: detailKey } : null;
    const cur = pjCur && targets.some((x) => x.kind === 'project' && x.id === pjCur.id) ? pjCur : wsCur; // 목록에 없는 프로젝트(접힌 묶음·분류 안 됨)를 보고 있으면 활성 작업 공간을 기준으로
    const to = Lib.stepTarget(targets, cur, e.key === 'ArrowUp' ? -1 : 1);
    if (!to) return;
    closeWsMenu(false); closeMenu(false); closeUpdate(false);
    if (to.kind === 'project') { openDetail(to.id); focusTerm(); return; }
    stepReady = false;
    (async () => { try { closeDetail(true); if (to.id !== activeId) { await window.maru.activateWorkspace(to.id); await syncWs(); } focusTerm(); } catch (x) { /* 무시 */ } finally { stepReady = true; } })();
  }, true);

  // ---- ⌘⇧←/→: 지금 보고 있는 대상의 묶음을 접기 / 펼치기(프로젝트 상세를 보고 있으면 그 카테고리, 아니면 활성 작업 공간의 하위 세션 묶음) ----
  document.addEventListener('keydown', (e) => {
    if (!Lib.isFoldKey(e) || modalOpen()) return;
    const t = e.target;
    if (t && t.closest && !t.closest('.xterm') && ((t.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel|)$/.test(t.type || '')) || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; // 글자 입력칸에서는 원래 뜻(줄 처음·끝까지 선택)을 둔다
    e.preventDefault(); e.stopPropagation();
    if (e.repeat || foldBusy) return;
    const f = Lib.foldTarget({ ws: wsList, wsCollapsed: wsCollapsedIds, activeId, project: detailOpen && detailMode === 'project' ? detailKey : null, groups: projView.open, catCollapsed: projView.collapsed }, e.key === 'ArrowRight');
    if (!f) return;
    foldBusy = true;
    (async () => { try { if (f.kind === 'category') await toggleCat(f.tag, f.closed); else { await window.maru.setWsCollapsed(f.id, f.closed); await syncWs(); } } catch (x) { /* 무시 */ } finally { foldBusy = false; } })();
  }, true);

  // ---- 전역 키·바깥 클릭 ----
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && modalOpen()) { trapTab(e); return; }
    if (e.key !== 'Escape') return;
    if (colDrag) return; // 패널 경계를 끄는 중의 Esc 는 끌기 취소만 한다(상세·메뉴를 함께 닫지 않는다)
    if (wsEdit && document.activeElement === wsEdit.input) return; // 이름 입력칸이 Esc 를 직접 처리한다(취소)
    if (wsMenu) { e.preventDefault(); e.stopPropagation(); closeWsMenu(true); return; }
    if (modalOpen()) {
      const top = modals[modals.length - 1];
      e.preventDefault(); e.stopPropagation();
      if (top.closable()) top.close();
    } else if (menuOpen) { e.preventDefault(); closeMenu(true); }
    else if (updOpen) { e.preventDefault(); closeUpdate(true); }
    else if (detailOpen) {
      e.preventDefault();
      // 기억 보기에서 검색창에 글자가 있으면 Esc 는 검색만 지우고, 아니면 화면을 닫는다
      if (detailMode === 'memory' && memView && document.activeElement === $('mv-q') && memView.clearSearch()) return;
      closeDetail(true); // 프로젝트 상세 -> 터미널 복귀
    }
  }, true);
  document.addEventListener('mousedown', (e) => {
    const t = e.target;
    if (menuOpen && !$('user-menu').contains(t) && !$('user-chip').contains(t)) closeMenu(false);
    if (updOpen && !$('pop-update').contains(t) && !$('upgrade-btn').contains(t)) closeUpdate(false);
  });
  window.addEventListener('blur', () => { closeMenu(false); });
  window.maru.onOpenSettings(() => openSettings());
  // ⌘숫자 힌트는 ⌘ 를 누르고 있는 동안에만 보인다(평소에는 이름이 전체 폭을 쓴다)
  const setMod = (on) => document.body.classList.toggle('mod', on);
  document.addEventListener('keydown', (e) => { if (e.key === 'Meta' || e.metaKey) setMod(true); }, true);
  document.addEventListener('keyup', (e) => { if (!e.metaKey) setMod(false); }, true);
  // 네이티브 창·앱 전환 뒤에는 keyup 을 못 받을 수 있다: 포인터가 움직이거나 눌릴 때 ⌘ 가 눌려 있지 않으면 힌트를 끈다
  for (const ev of ['pointermove', 'mousedown']) document.addEventListener(ev, (e) => { if (!e.metaKey) setMod(false); }, true);
  window.addEventListener('blur', () => setMod(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) setMod(false); });

  // ---- 달력 카드(왼쪽)와 하루 보기(가운데) ----
  // 모든 문구는 textContent 로만 넣는다. 날짜 문자열은 main 이 검증해 준 값이고, 하루 보기는 읽기 전용이다.
  let calYm = todayStr().slice(0, 7); let calData = null; let calSeq = 0; let calSig = '';
  let dayKey = null; let dayData = null; let daySig = ''; let daySeq = 0; let dayPendTimer = null;
  const dayColl = new Set(); const dayExp = new Set(); let devDayOpen = false; // 접힌 기록 묶음(묶음 정체성 키)·펼친 일정(날짜|시각|제목): 렌더러 메모리에만 둔다(저장 안 함, 하루 보기를 닫았다 열어도 앱이 도는 동안 유지)
  const capAdd = (set, k) => { set.delete(k); set.add(k); while (set.size > 200) set.delete(set.values().next().value); }; // 두 상태는 최대 200개만 둔다(가장 오래된 것부터 버림)
  const grpId = (g) => (g.key ? 'p:' + g.key : g.title ? 't:' + g.title : 'n:');
  const evKey = (day, e) => day + '|' + (e.allDay ? '' : e.time) + '|' + e.title;
  const capText = (x, n) => { const c = [...String(x == null ? '' : x)]; return c.length > n ? c.slice(0, n).join('') + '…' : c.join(''); };
  const ymdDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return new Date(+m[1], +m[2] - 1, +m[3]); };
  const fmtIntl = (date, opts) => { try { return new Intl.DateTimeFormat(lang, opts).format(date); } catch (x) { return ''; } };
  function calDayLabel(day, info) {
    const parts = [fmtIntl(ymdDate(day), { month: 'long', day: 'numeric' })];
    if (info && info.records) parts.push(T('cal.day.rec', { n: info.records }));
    if (info && info.events) parts.push(T('cal.day.ev', { n: info.events }));
    if (info && info.diary) parts.push(T('cal.day.diary'));
    return parts.join(', ');
  }
  // @MX:ANCHOR [todo-cal-render] 달력 카드를 그린다
  // @MX:SPEC docs/specs/todos.md
  function renderCal() {
    const p = Lib.parseYm(calYm); if (!p) return;
    const today = calData ? calData.today : todayStr();
    const days = calData && calData.ym === calYm ? calData.days : {};
    const on = !!(calData && calData.calendarOn);
    const selDay = detailOpen && detailMode === 'day' ? dayKey : null;
    const grid = $('cal-grid'); const f = document.activeElement;
    const had = f && grid.contains(f) && f.dataset.day ? f.dataset.day : null;
    const sig = JSON.stringify([lang, calYm, days, today, on, selDay, had]);
    if (sig === calSig) return;
    calSig = sig;
    $('cal-month').textContent = fmtIntl(new Date(p.year, p.month - 1, 1), { year: 'numeric', month: 'long' });
    $('cal-prev').disabled = !Lib.shiftYm(calYm, -1); $('cal-next').disabled = !Lib.shiftYm(calYm, 1);
    const wds = $('cal-wds'); wds.replaceChildren();
    for (let i = 0; i < 7; i++) wds.append(el('span', 'cal-wd', fmtIntl(new Date(2024, 0, 7 + i), { weekday: 'narrow' }))); // 2024-01-07 은 일요일
    const lay = Lib.monthLayout(p.year, p.month);
    const stop = had && had.startsWith(calYm + '-') ? had : selDay && selDay.startsWith(calYm + '-') ? selDay : today.startsWith(calYm + '-') ? today : calYm + '-01'; // 탭으로 들어오는 칸(roving tabindex)
    grid.replaceChildren();
    for (let i = 0; i < lay.first; i++) grid.append(el('span', 'cal-pad'));
    for (let d = 1; d <= lay.days; d++) {
      const day = calYm + '-' + pad(d); const info = Object.prototype.hasOwnProperty.call(days, day) ? days[day] : null;
      const b = el('button', 'cal-d' + (day === today ? ' today' : '') + (day === selDay ? ' sel' : '')); b.type = 'button'; b.dataset.day = day;
      b.append(el('span', 'n', String(d)));
      const dots = el('span', 'dots');
      if (info && info.records) dots.append(el('i', 'rec'));
      if (info && info.events) dots.append(el('i', 'ev'));
      b.append(dots);
      b.setAttribute('aria-label', calDayLabel(day, info));
      if (day === today) b.setAttribute('aria-current', 'date');
      b.setAttribute('aria-pressed', String(day === selDay));
      b.tabIndex = day === stop ? 0 : -1;
      b.addEventListener('click', () => showDay(day, 'title'));
      grid.append(b);
    }
    $('cal-legend').textContent = T(on ? 'cal.legend' : 'cal.legend.rec');
    if (had) { const n = grid.querySelector('[data-day="' + had + '"]'); if (n) n.focus(); }
  }
  async function refreshCal() {
    const my = ++calSeq; const ym = calYm;
    let d = null; try { d = await window.maru.getMonthDays(ym); } catch (x) { d = null; }
    if (my !== calSeq || !d || d.ym !== calYm || !Lib.parseYm(d.ym) || typeof d.today !== 'string' || !d.days || typeof d.days !== 'object') return;
    calData = d; renderCal();
  }
  function setCalMonth(ym) { if (!Lib.parseYm(ym) || ym === calYm) return; calYm = ym; calSig = ''; renderCal(); refreshCal(); }
  $('cal-prev').addEventListener('click', () => { const n = Lib.shiftYm(calYm, -1); if (n) setCalMonth(n); });
  $('cal-next').addEventListener('click', () => { const n = Lib.shiftYm(calYm, 1); if (n) setCalMonth(n); });
  $('cal-today').addEventListener('click', () => {
    const t = (calData ? calData.today : todayStr());
    // 하루 보기가 열려 있으면 그 보기와 선택도 오늘로 옮긴다(달만 바꾸면 이미 이번 달일 때 아무 일도 안 일어난다). 포커스는 누른 단추에 둔다
    if (detailOpen && detailMode === 'day') { if (dayKey !== t) showDay(t, 'keep'); return; }
    setCalMonth(t.slice(0, 7));
    const b = $('cal-grid').querySelector('[data-day="' + t + '"]'); if (b) b.focus();
  });
  // 방향키: 날짜 칸 사이 이동(좌우 하루, 상하 한 주, Home/End 달의 처음·끝). 달 밖으로는 나가지 않는다
  $('cal-grid').addEventListener('keydown', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('.cal-d') : null;
    if (!t || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const all = [...$('cal-grid').querySelectorAll('.cal-d')]; const i = all.indexOf(t);
    let j = -1;
    if (step !== undefined) j = i + step; else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = all.length - 1; else return;
    e.preventDefault();
    if (j >= 0 && j < all.length) { for (const x of all) x.tabIndex = -1; all[j].tabIndex = 0; all[j].focus(); }
  });

  // 하루 보기: kind 'title' 이면 제목에 포커스(열 때), 'keep' 이면 누른 단추에 그대로(전날·다음 날)
  function showDay(day, focus) {
    if (!Lib.validDay(day) || !Lib.parseYm(day.slice(0, 7))) return;
    closeMenu(false); closeUpdate(false);
    detailMode = 'day'; inboxDet = null; inboxDetSeq++; detailKey = null; detail = null; detailSig = ''; detailSeq++; detailOpen = true;
    dayKey = day; dayData = null; daySig = ''; daySeq++; clearTimeout(dayPendTimer);
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('sched-detail').hidden = true; $('inbox-detail').hidden = true; if (memView) memView.hide();
    $('day-view').hidden = false;
    $('day-view').setAttribute('aria-label', T('day.aria'));
    $('dv-title').textContent = fmtIntl(ymdDate(day), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
    $('dv-prev').disabled = !Lib.shiftDay(day, -1); $('dv-next').disabled = !Lib.shiftDay(day, 1);
    $('dv-body').replaceChildren();
    if (lastPanels) renderProjects(lastPanels.projects);
    if (day.slice(0, 7) !== calYm) setCalMonth(day.slice(0, 7)); else { calSig = ''; renderCal(); }
    if (focus === 'title') $('dv-title').focus();
    fetchDay();
  }
  async function fetchDay() {
    const my = ++daySeq; const day = dayKey;
    let d = null; try { d = await window.maru.getDayDetail(day); } catch (x) { d = null; }
    if (my !== daySeq || !detailOpen || detailMode !== 'day' || day !== dayKey) return;
    if (!d || d.day !== day || !Array.isArray(d.groups) || !d.events) { closeDetail(true); return; }
    clearTimeout(dayPendTimer);
    if (d.calendarOn === false || d.events.state === 'off') dayExp.clear(); // 캘린더가 꺼졌으면 펼친 일정 제목을 바로 잊는다
    if (d.events.state === 'pending' || (d.events.state === 'ok' && d.events.detail === 'pending')) dayPendTimer = setTimeout(() => { if (detailOpen && detailMode === 'day' && day === dayKey) fetchDay(); }, 1500); // 일정(또는 그 상세)을 읽는 중이면 곧 다시 묻는다
    if (devDayOpen && d.events.state === 'ok' && d.events.items.length && d.groups.length > 1) { devDayOpen = false; for (const e of d.events.items.slice(0, 2)) capAdd(dayExp, evKey(d.day, e)); capAdd(dayColl, grpId(d.groups[1])); } // 시험 전용(MARU_APP_DAY_OPEN=1): 앞 두 일정 펼침·둘째 묶음 접힘
    const sig = JSON.stringify([d, [...dayColl], [...dayExp]]);
    if (sig === daySig && dayData) return; // 같으면 다시 그리지 않는다(깜박임·포커스 이동 없음)
    daySig = sig; dayData = d; renderDay(false);
  }
  const fmtEndDay = (x) => (typeof x === 'string' && Lib.validDay(x) ? fmtIntl(ymdDate(x), { month: 'long', day: 'numeric' }) : '');
  function evRange(e, bk) { // bk: 끝 날·끝 시각을 가진 블록(합쳐진 다른 캘린더 것이면 그쪽 값)
    const end = bk.endDay ? fmtEndDay(bk.endDay) : '';
    if (e.allDay) return T('cal.allday') + (end ? ' – ' + end : '');
    return e.time + (bk.endTime ? ' – ' + (end ? end + ' ' : '') + bk.endTime : '');
  }
  function renderDay() {
    const d = dayData; if (!d) return;
    $('day-view').setAttribute('aria-label', T('day.aria'));
    $('dv-title').textContent = fmtIntl(ymdDate(d.day), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
    $('dv-prev').disabled = !Lib.shiftDay(d.day, -1); $('dv-next').disabled = !Lib.shiftDay(d.day, 1);
    const body = $('dv-body'); const f = document.activeElement;
    const keepKey = f && body.contains(f) && f.dataset && f.dataset.fk ? f.dataset.fk : null; // 다시 그린 뒤 같은 토글에 포커스를 되돌린다
    const keep = f && body.contains(f) ? f : null;
    body.replaceChildren();
    const sec = (key, act) => { const x = el('section', 'dv-sec'); if (act) { const h = el('div', 'dv-sh'); h.append(el('h3', 'pd-h', T(key)), act); x.append(h); } else x.append(el('h3', 'pd-h', T(key))); body.append(x); return x; };
    if (d.diary || d.groups.length || d.isToday) {
      const x = sec('day.sec.diary');
      if (d.diary) {
        x.append(el('h4', 'dv-diary-title', d.diary.title));
        for (const para of String(d.diary.body).split(/\n{2,}/)) if (para.trim()) x.append(el('p', 'dv-p', para));
      } else x.append(el('p', 'hint dv-hint', T(d.isToday ? 'day.diary.today' : 'day.diary.none')));
    }
    const ev = d.events;
    if (d.calendarOn && (ev.state !== 'ok' || ev.items.length)) {
      const x = sec('day.sec.events');
      if (ev.state === 'pending') x.append(el('p', 'hint dv-hint', T('day.events.loading')));
      else if (ev.state === 'fail') x.append(el('p', 'hint dv-hint', T(ev.perm ? 'day.events.perm' : 'day.events.fail')));
      else ev.items.forEach((e, i) => {
        const k = evKey(d.day, e); const open = dayExp.has(k); const id = 'dv-ev-' + i;
        const w = el('div', 'dv-evx' + (open ? ' open' : ''));
        const b = el('button', 'dv-ev'); b.type = 'button'; b.dataset.fk = 'e:' + k; b.setAttribute('aria-expanded', String(open)); if (open) b.setAttribute('aria-controls', id); // 대상이 그려져 있을 때만 aria-controls
        b.append(el('span', 'cal-t', e.allDay ? T('cal.allday') : e.time), el('span', 'cal-n', e.title));
        b.addEventListener('click', () => { if (dayExp.has(k)) dayExp.delete(k); else capAdd(dayExp, k); fetchDayLocal(); });
        w.append(b);
        if (open) {
          const dt = el('div', 'dv-evd'); dt.id = id;
          const blocks = [e, ...(Array.isArray(e.more) ? e.more.slice(0, 3) : [])]; // 같은 일정이 여러 캘린더에 있으면 블록마다 캘린더 이름을 소제목으로 보여 준다
          blocks.forEach((bk, bi) => {
            const bx = blocks.length > 1 ? el('div', 'evd-b') : dt;
            if (blocks.length > 1) bx.append(el('div', 'evd-bh', capText(bk.cal, 80) || T('day.ev.cal')));
            const tr = (!e.allDay || bk.endDay) ? evRange(e, bk) : ''; // 하루짜리 종일 일정은 시간 줄을 생략한다(이미 "종일"이 위에 있다)
            if (tr) bx.append(el('div', 'evd-time', tr));
            const row = (lk, v, cls) => { if (!v) return; const r = el('div', 'evd-r'); r.append(el('span', 'evd-l', T(lk)), el('span', 'evd-v' + (cls ? ' ' + cls : ''), v)); bx.append(r); };
            if (blocks.length === 1) row('day.ev.cal', capText(bk.cal, 80));
            row('day.ev.loc', capText(bk.loc, 200)); row('day.ev.notes', capText(bk.notes, 600), 'evd-notes');
            if (bx !== dt) dt.append(bx);
          });
          if (ev.detail === 'pending') dt.append(el('div', 'hint evd-wait', T('day.events.loading')));
          else if (ev.detail === 'fail') dt.append(el('div', 'hint evd-wait', T(ev.perm ? 'day.events.perm' : 'day.events.fail'))); // 상세를 읽지 못했으면 상세가 없는 일정처럼 보이지 않게 알린다
          w.append(dt);
        }
        x.append(w);
      });
    }
    if (d.groups.length) {
      const ids = d.groups.map(grpId); const allClosed = ids.every((i) => dayColl.has(i));
      const all = el('button', 'dv-all', T(allClosed ? 'day.all.expand' : 'day.all.collapse')); all.type = 'button'; all.dataset.fk = 'all';
      all.addEventListener('click', () => { for (const i of ids) { if (allClosed) dayColl.delete(i); else capAdd(dayColl, i); } fetchDayLocal(); });
      const x = sec('day.sec.records', all);
      d.groups.forEach((g, gi) => {
        const id = ids[gi]; const closed = dayColl.has(id); const lid = 'dv-log-' + gi;
        const h = el('h4', 'dv-gh'); const b = el('button', 'dv-gt'); b.type = 'button'; b.dataset.fk = 'g:' + id; b.setAttribute('aria-expanded', String(!closed)); if (!closed) b.setAttribute('aria-controls', lid);
        b.append(el('span', 'ct', g.title || T('day.notag')));
        if (closed) b.append(el('span', 'cn', T('day.group.n', { n: g.items.length })));
        b.addEventListener('click', () => { if (dayColl.has(id)) dayColl.delete(id); else capAdd(dayColl, id); fetchDayLocal(); });
        h.append(b); x.append(h);
        if (closed) return;
        const lg = el('div', 'pd-log'); lg.id = lid;
        for (const it of g.items) { const r = el('div', 'pd-row dv-row'); r.append(el('span', 'd', it.time), el('span', 'k k-' + it.kind, T('proj.kind.' + it.kind)), el('span', 'x', it.text)); lg.append(r); }
        x.append(lg);
      });
    }
    if (!d.diary && !d.groups.length && !(ev.items && ev.items.length) && (ev.state === 'off' || ev.state === 'ok')) body.append(el('p', 'dv-empty', T('day.empty')));
    if (keepKey) { const n = [...body.querySelectorAll('[data-fk]')].find((x) => x.dataset.fk === keepKey); if (n) { n.focus(); return; } }
    if (keep && !document.contains(keep)) $('dv-title').focus();
  }
  // 캘린더를 끈 직후: 펼친 일정 상태와 받아 둔 하루 데이터 안의 일정(제목·장소·메모)을 모두 지우고, 열려 있으면 다시 그린다
  function forgetDayEvents() {
    dayExp.clear(); daySig = '';
    if (dayData) { dayData = { ...dayData, calendarOn: false, events: { state: 'off', items: [] } }; if (detailOpen && detailMode === 'day') renderDay(); }
  }
  // 토글을 눌렀을 때: 이미 받은 데이터로 바로 다시 그린다(포커스는 renderDay 가 같은 토글로 되돌린다)
  function fetchDayLocal() { renderDay(); daySig = JSON.stringify([dayData, [...dayColl], [...dayExp]]); }
  $('dv-close').addEventListener('click', () => closeDetail(true));
  $('dv-prev').addEventListener('click', () => { const n = Lib.shiftDay(dayKey, -1); if (n) showDay(n, 'keep'); });
  $('dv-next').addEventListener('click', () => { const n = Lib.shiftDay(dayKey, 1); if (n) showDay(n, 'keep'); });

  // ---- 기억 보기: 터미널 자리를 차지하는 읽기 전용 화면(목록·그래프) ----
  memView = window.MaruMemView.create({ T, $, el, Lib, onClose: () => closeDetail(true), lang: () => lang, onEdit: () => tipsUsed('memfix') });
  function openMemory(initialMode) {
    if (detailOpen && detailMode === 'memory') return;
    tipsUsed('mem'); // 기억 보기를 열었다(기능 소개: 이미 쓴 기능은 소개하지 않는다)
    detailMode = 'memory'; inboxDet = null; inboxDetSeq++; dayKey = null; daySeq++; detailKey = null; detail = null; detailSig = ''; detailSeq++; detailOpen = true;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('sched-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true;
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal();
    return memView.show(initialMode).then(() => { $('mv-title').focus(); tipsEval(); });
  }
  // ---- 기억 알림(토스트): 기억 파일이 새로 생기면 가운데 영역 위쪽에 한 줄로 알린다 ----
  let memToastItems = []; let memToastT = 0; let memToastHover = false;
  let memUpdList = []; let memUpdAt = NaN; // 회고가 고친 기억 [{ at, item }] / 떠 있는 회고 완료 알림의 완료 시각(ms): 어떤 기억인지 보이고 바로 열게 한다
  let memUpdSeen = null; let memUpdOn = false; const memNewAts = []; const memUpdSince = Date.now(); // 회고 완료 알림: 이미 본 마지막 회고 완료 시각 / 지금 떠 있는가 / 새 기억 알림을 띄운 시각들
  function memToastPlace() { // 읽기 화면이 보이면 그 위, 아니면 터미널 영역 위
    const rd = $('read'); const host = rd && !rd.hidden ? rd : document.querySelector('.term-wrap'); if (!host) return;
    const r = host.getBoundingClientRect(); const tw = $('mem-toast');
    tw.style.left = Math.round(r.left + r.width / 2) + 'px'; tw.style.top = Math.round(r.top + 52) + 'px'; tw.style.maxWidth = Math.max(240, Math.round(r.width - 32)) + 'px';
  }
  function memToastHide() { clearTimeout(memToastT); memToastT = 0; memToastItems = []; memUpdOn = false; $('mem-toast').hidden = true; }
  function memToastArm(ms) { clearTimeout(memToastT); memToastT = ms > 0 && !memToastHover ? setTimeout(memToastHide, ms) : 0; }
  function memToastRender() {
    const v = Lib.memToastView(memToastItems, lang); if (!v) { memToastHide(); return; }
    $('mem-toast-t').textContent = v.more > 0 ? T('mem.toast.many', { t: v.title, n: v.more }) : T('mem.toast.one', { t: v.title });
    $('mem-toast-dot').className = 'mem-toast-dot t-' + v.type; $('mem-toast').hidden = false; memToastPlace();
  }
  function memToastShow(items, ms) { // 떠 있는 동안 또 오면 한 줄로 묶는다
    const seen = new Set(memToastItems.map((m) => m.slug));
    memToastItems = memToastItems.concat((Array.isArray(items) ? items : []).filter((m) => m && typeof m.slug === 'string' && !seen.has(m.slug))).slice(0, Lib.MEM_TOAST_MAX);
    if (!memToastItems.length && memUpdOn) return;
    memUpdOn = false; memToastRender(); memToastArm(ms);
  }
  // 회고 완료 알림: 같은 상자에 속 빈 점과 고정 문구로 띄운다. 새 기억 알림이 떠 있으면 띄우지 않는다
  function memUpdItems() { return Lib.memUpdPick(memUpdList, memUpdAt); } // 받은 시각이 아니라 회고 완료 시각을 기준으로 고른다: 회고는 기억을 고친 뒤 몇 분 더 돈다
  function memUpdText() { const v = Lib.memToastView(memUpdItems(), lang); $('mem-toast-t').textContent = v ? T(v.more > 0 ? 'mem.toast.upd.many' : 'mem.toast.upd.one', { t: v.title, n: v.more }) : T('mem.toast.upd.some'); }
  function memUpdShow(ms, at) { memToastItems = []; memUpdOn = true; memUpdAt = Number.isFinite(at) ? at : Date.now(); memUpdText(); $('mem-toast-dot').className = 'mem-toast-dot t-upd'; $('mem-toast').hidden = false; memToastPlace(); memToastArm(ms); }
  function memUpdCheck(notifs) {
    const v = Lib.memUpdVerdict(memUpdSeen, notifs, memNewAts, memUpdSince); memUpdSeen = v.seen;
    if (v.show && !memToastItems.length) memUpdShow(Lib.MEM_TOAST_MS, Lib.logAtMs(v.seen));
  }
  $('mem-toast').addEventListener('mouseenter', () => { memToastHover = true; clearTimeout(memToastT); memToastT = 0; });
  $('mem-toast').addEventListener('mouseleave', () => { memToastHover = false; if (!$('mem-toast').hidden) memToastArm(Lib.MEM_TOAST_MS); });
  $('mem-toast-x').addEventListener('click', memToastHide);
  $('mem-toast-go').addEventListener('click', () => {
    const upd = memUpdOn; const v = Lib.memToastView(upd ? memUpdItems() : memToastItems, lang); memToastHide(); if (!v && !upd) return; // 회고 완료 알림도 고친 기억을 알면 그 기억을 연다
    const p = detailOpen && detailMode === 'memory' ? memView.show('list') : openMemory('list');
    if (v) Promise.resolve(p).then(() => memView.selectSlug(v.slug));
  });
  window.addEventListener('resize', () => { if (!$('mem-toast').hidden) memToastPlace(); });
  window.maru.onMemUpd((items) => { const at = Date.now(); memUpdList = memUpdList.filter((e) => at - e.at <= Lib.MEM_UPD_WINDOW_MS + Lib.MEM_UPD_FRESH_MS).concat(items.slice(0, Lib.MEM_TOAST_MAX).map((item) => ({ at, item }))).sort((a, b) => b.at - a.at); if (memUpdOn && !$('mem-toast').hidden) memUpdText(); }); // 알림 목록보다 늦게 와도 떠 있는 문구를 고친다
  window.maru.onMemNew((items) => { memNewAts.push(Date.now()); if (memNewAts.length > Lib.MEM_TOAST_MAX) memNewAts.shift(); memToastShow(items, Lib.MEM_TOAST_MS); });
  $('mem-open').addEventListener('click', () => openMemory('list'));

  // ---- 첫 설정(덮개) ----
  let suUnfinished = false;
  let homeManaged = false; let homeNotice = null; let resetNote = null;
  // 첫 설정 덮개(4단계)와 첫 만남 창은 renderer-onboard.js 에 있다

  // ---- 첫 만남 배너·시작 ----
  // ---- 시작 화면 예시와 직군별 예시(reading-view R51·R54). startSync 는 renderer-read.js ----
  let roleSt = { role: null, seen: false, closed: false }; let roleFresh = false; let roleEdit = false; let roleLast = ''; let startExVis = true; // 저장값, 새 사용자인가(meet:get), 직군 칩을 다시 보이는 중, 마지막으로 채운 예시 글
  function roleSet(p) { roleSt = { ...roleSt, ...p }; if (colsStore) { try { localStorage.setItem(Lib.ROLE_KEY, Lib.roleSerialize(roleSt)); } catch (x) { /* 무시 */ } } startExSig = ''; startSync(); } // 시험 모드(colsStore 거짓)는 저장하지 않는다
  function startPick(ex) { // 예시 단추: 입력창에 채우고 바로 보낸다(단추 한 번에 실행, R54). 첫 만남은 첫 만남 창을 연다
    if (ex.meet) { openMeet(); return; }
    if (ex.trick) { trickTry(ex.trick); return; } // 오늘의 재주 단추는 채우기만 한다(보내지 않는다, tricks.md R9·R11)
    const busy = readSending || readAtts.length > 0 || readPasteCards().length > 0;
    const fill = Lib.startFillVerdict({ value: readTa.value, last: roleLast, busy }) === 'fill'; // 쓰던 글·첨부가 있으면 덮어쓰지도 보내지도 않고 초점만
    if (fill) { roleLast = T(ex.key); readTa.value = roleLast; readNoteKey = ''; readFitTa(); renderReadInput(); }
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    if (fill) readSendNow(); // 보내기가 막히면(잠김 등) 글은 입력창에 남는다
  }
  function startExBtn(ex, cls) {
    const b = el('button', cls); b.type = 'button'; b.addEventListener('click', () => startPick(ex)); return b;
  }
  function startFill() {
    startSet($('read-start-t'), T('start.title')); startSet($('read-start-s'), T('start.sub')); startSet($('read-start-note'), T('start.note'));
    const mode = Lib.startMode({ fresh: roleFresh, state: roleSt }); const role = roleSt.role;
    const exVis = mode === 'grid' || mode === 'default'; if (exVis !== startExVis) { startExVis = exVis; meetBannerSync(); } /* 큰 격자만 「나를 소개하기」를 품는다. 작은 칩·닫힘이면 첫 만남 띠를 보인다 */
    const base = mode === 'default' ? Lib.startExamples(startMeetShow) : Lib.roleExamples(role, startMeetShow && mode !== 'mini'); const tx = trickStartEx(); const all = tx ? [tx, ...base] : base; /* 오늘의 재주 단추는 맨 앞(tricks.md R11) */ const exs = mode === 'mini' ? all.slice(0, 3) : all;
    const chips = mode === 'grid' && (!role || roleEdit); const line = mode === 'grid' && !!role && !roleEdit;
    const sig = [lang, mode, role, chips, line, exs.map((x) => x.key).join(',')].join('|');
    if (sig === startExSig) return;
    startExSig = sig; const ex = $('read-start-ex'); const mini = $('read-start-mini'); const g = $('read-start-grid'); g.replaceChildren(); mini.replaceChildren();
    ex.hidden = !(mode === 'default' || mode === 'grid'); mini.hidden = mode !== 'mini';
    const rs = $('read-start-roles'); rs.replaceChildren(); rs.hidden = !chips;
    if (chips) for (const id of Lib.ROLE_IDS) { const c = el('button', 'read-start-chip', T('start.role.' + id)); c.type = 'button'; c.setAttribute('aria-pressed', String(id === role)); c.addEventListener('click', () => { roleEdit = false; roleSet({ role: id }); }); rs.append(c); }
    const rl = $('read-start-role'); rl.replaceChildren(); rl.hidden = !line;
    if (line) { const cb = el('button', 'read-start-role-b', T('start.role.change')); cb.type = 'button'; cb.addEventListener('click', () => { roleEdit = true; startExSig = ''; startSync(); const f = $('read-start-roles').querySelector('[aria-pressed=true]'); if (f) f.focus(); }); rl.append(T('start.role.for.' + role) + ' · ', cb); }
    if (mode === 'mini') {
      mini.setAttribute('aria-label', !role || role === 'other' ? T('start.role.for.other') : T('start.role.mini', { role: T('start.role.' + role) }));
      for (const x of exs) { const c = startExBtn(x, 'read-start-chip'); c.textContent = T(x.key); c.title = T(x.key); if (x.trick) c.append(el('span', 'read-start-today', T('trick.today'))); mini.append(c); }
      const xb = el('button', 'read-start-x', '×'); xb.type = 'button'; xb.setAttribute('aria-label', T('start.close')); xb.title = T('start.close');
      xb.addEventListener('click', () => { roleSet({ closed: true, seen: true }); readTa.focus(); }); mini.append(xb);
      return;
    }
    for (const x of exs) {
      const b = startExBtn(x, 'read-start-btn');
      const ic = el('span', 'read-start-ic', x.icon); ic.setAttribute('aria-hidden', 'true');
      b.append(ic, el('span', 'read-start-bt', T(x.key))); if (x.trick) b.append(el('span', 'read-start-today', T('trick.today'))); g.append(b);
    }
  }
  function startToggle() { startOffNow = !startOffNow; if (!startOffNow && roleSt.closed) roleSet({ closed: false }); if (colsStore) { try { localStorage.setItem(Lib.START_KEY, startOffNow ? 'off' : 'on'); } catch (x) { /* 무시 */ } } readRender(); } // readRender 가 startSync 를 부르고 빈 화면 안내도 다시 그린다
  function meetBannerSync() { $('meet-banner').hidden = !startMeetShow || su.open || (startShown && startExVis); } // 시작 화면이 보이는 동안은 숨기고, 사라지면 원래 조건대로
  async function refreshMeet() {
    let r = null; try { r = await window.maru.meetGet(); } catch (e) { r = null; }
    startMeetShow = !!(r && r.show); roleFresh = !!(r && r.fresh === true); meetMet = !!(r && r.met === true); meetBannerSync(); startSync(); // 시작 화면의 첫 예시도 같은 판정을 따른다
    const nt = $('ws-cnote'); // 하위 세션 알림이 먼저 떠 있었으면 띠가 나중에 보여도 띠 아래로 내린다
    if (nt && !nt.hidden && !$('meet-banner').hidden) nt.style.top = Math.round(Lib.cnoteTop(parseFloat(nt.style.top) || 0, $('meet-banner').getBoundingClientRect(), 8)) + 'px';
  }
  $('meet-start').addEventListener('click', () => openMeet()); // 「나를 소개하기」 입구는 첫 만남 창이다(renderer-onboard.js). 예전 /first-meeting 채우기 길은 쓰지 않는다
  $('meet-dismiss').addEventListener('click', async () => { try { await window.maru.meetDismiss(); } catch (e) { /* 무시 */ } startMeetShow = false; meetBannerSync(); startSync(); });
  let resetPending = false; // 확인 창이 떠 있는 동안 다시 누르지 못하게(main 의 resetBusy 와 함께)
  // 초기화할 칸 고르기 창(app-reset R11): 칸마다 체크 상자, 하나도 안 고르면 「계속」을 누를 수 없다. 고른 칸 배열 또는 null(취소)
  function resetPickDialog(scopes) {
    return new Promise((resolve) => {
      const dlg = $('dlg-reset-pick'); const list = $('reset-pick-list'); const ok = $('reset-pick-ok'); const cancel = $('reset-pick-cancel');
      $('reset-pick-title').textContent = T('reset.pick.title'); $('reset-pick-desc').textContent = T('reset.pick.desc');
      ok.textContent = T('reset.pick.ok'); cancel.textContent = T('common.cancel');
      list.replaceChildren();
      const boxes = scopes.map((s, i) => {
        const lab = el('label'); const cb = el('input'); cb.type = 'checkbox'; cb.dataset.k = 'rp-' + s.space; cb.value = s.space; cb.checked = false;
        lab.append(cb, el('span', '', s.space === 'me' ? T('reset.pick.me') : T('reset.pick.co', { name: s.name || s.space.slice(8) })));
        list.append(lab); return cb;
      });
      const sync = () => { ok.disabled = !boxes.some((b) => b.checked); };
      boxes.forEach((b) => b.addEventListener('change', sync)); sync();
      let done = false;
      const finish = (v) => { if (done) return; done = true; closeModal(dlg); ok.onclick = null; cancel.onclick = null; resolve(v); };
      ok.onclick = () => finish(boxes.filter((b) => b.checked).map((b) => b.value));
      cancel.onclick = () => finish(null);
      openModal(dlg, boxes[0], { close: () => finish(null) });
    });
  }
  async function startReset(fromSettings) { // 처음부터 다시 시작(app-reset R1~R8): 확인 창과 옮기기는 main 이 한다. fromSettings: 설정 창 안의 「위험」 칸에서 누른 것(설정 창이 열려 있어도 된다)
    if ((fromSettings !== true && modalOpen()) || resetPending) return;
    resetPending = true;
    let r = null;
    try {
      // 고를 칸이 둘 이상(개인 칸에서 회사가 있을 때)이면 체크 상자 창을 먼저 보인다. 하나뿐이면(회사 칸 포함) 바로 main 의 확인 창으로 간다
      let sc = null; try { sc = await window.maru.resetScopes(); } catch (e) { sc = null; }
      if (!sc || !sc.ok || !Array.isArray(sc.scopes)) { flashNote(T('reset.note.fail')); return; } // 칸 목록을 못 받으면 지금 칸 하나로 짐작해 초기화하지 않고 멈춘다
      let pick; // 없으면 main 이 지금 칸 하나로 본다
      if (sc.scopes.length > 1) { pick = await resetPickDialog(sc.scopes); if (!pick) return; }
      r = await window.maru.resetStart(pick);
    } catch (e) { r = null; } finally { resetPending = false; }
    if (r && r.ok) { if (r.me !== false) { try { localStorage.removeItem(Lib.ROLE_KEY); } catch (e) { /* 무시 */ } } return; } // 개인을 고르지 않았으면 직군 표시는 그대로
    const reason = r && r.reason;
    if (reason === 'cancel' || reason === 'busy' || reason === 'invalid' || reason === 'locked' || reason === 'none') return;
    flashNote(T(reason === 'dev' ? 'reset.note.dev' : reason === 'no-root' ? 'reset.note.no-root' : 'reset.note.fail'));
  }
  window.maru.onReset(() => { if (profile && !su.open) startReset(); });
  window.maru.onResetBusy((on) => { // 다시 시작 중 표시(단추 없음). 실패하면 main 이 먼저 닫고 실패 창을 띄운다
    $('reset-busy-title').textContent = T('reset.busy.title'); $('reset-busy-text').textContent = T('reset.busy.text');
    $('dlg-reset-busy').hidden = !on;
  });

  // ---- 시작 ----
  // ---- 예약: 왼쪽 열 카드와 가운데 상세. 바깥에서 온 글(공고 제목·근거·오류)은 textContent 로만, 링크는 main 이 다시 검사해 연다 ----
  const SCHED_MARK = Lib.SCHED_MARKS;
  let schedView = null; let schedSeq = 0; let schedKey = '';
  let schedOpenId = null; let schedData = null; let schedSig = ''; let schedDetailSeq = 0;
  async function syncSched() {
    const my = ++schedSeq; let r = null;
    try { r = await window.maru.getSchedules(); } catch (x) { r = null; }
    if (!r || !Array.isArray(r.items) || my !== schedSeq) return;
    schedView = r; renderSchedCard(); syncSchedConsent(r.consent);
    if (detailOpen && detailMode === 'schedule' && schedOpenId) fetchSched(false);
  }
  function schedSub(it) {
    const state = it.state === 'check' ? T('sched.state.check') : it.state === 'off' ? T('sched.state.off') : it.running ? T('sched.state.' + it.running) : it.next ? T('sched.state.next', { when: schedDate(it.next) }) : T('sched.state.paused');
    return it.last ? state + ' · ' + T('sched.run.' + it.last.status) : state;
  }
  function renderSchedCard() {
    if (!schedView) return;
    const openId = detailOpen && detailMode === 'schedule' ? schedOpenId : null;
    const key = JSON.stringify([lang, schedView.paused, schedView.items, openId]);
    if (key === schedKey) return;
    schedKey = key;
    $('sched-card').hidden = !schedView.items.length;
    $('sched-paused').hidden = !schedView.paused;
    const list = $('sched-list'); const had = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    list.replaceChildren();
    for (const it of schedView.items) {
      const wrap = el('div'); wrap.setAttribute('role', 'listitem');
      const b = el('button', 'sched-row' + (it.unread ? ' unread' : '')); b.type = 'button'; b.dataset.id = it.id;
      if (it.id === openId) b.setAttribute('aria-current', 'true');
      const mark = el('span', 'sched-mark', it.state === 'check' ? '!' : it.last ? SCHED_MARK[it.last.status] : '·'); mark.setAttribute('aria-hidden', 'true');
      const main = el('span', 'sched-main'); main.append(el('span', 'sched-title', it.title), el('span', 'sched-sub', schedSub(it)));
      const one = el('span', 'sched-one'); one.append(el('span', 'sched-one-t', it.title), el('span', 'sched-one-d', it.next ? schedDate(it.next) : schedSub(it))); // 작은 모양(1열): 예약마다 제목 한 줄 + 다음 시각 한 줄
      b.append(mark, main, one);
      if (it.unread) b.append(el('span', 'sr-only', T('sched.unread')));
      b.addEventListener('click', () => openSchedDetail(it.id));
      wrap.append(b); list.append(wrap);
      if (had === it.id) b.focus();
    }
  }
  function openSchedDetail(id) {
    closeMenu(false); closeUpdate(false);
    detailMode = 'schedule'; detailOpen = true; schedOpenId = id; schedData = null; schedSig = '';
    inboxDet = null; inboxDetSeq++; detailKey = null; detail = null; detailSig = ''; detailSeq++; dayKey = null; daySeq++;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true; if (memView) memView.hide();
    $('sched-detail').hidden = false; $('sd-note').textContent = '';
    for (const n of ['sd-state', 'sd-title', 'sd-meta']) $(n).textContent = '';
    $('sd-links').replaceChildren(); $('sd-items').replaceChildren(); $('sd-runs').replaceChildren();
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal(); renderSchedCard();
    return fetchSched(true);
  }
  async function fetchSched(first) {
    const my = ++schedDetailSeq; const id = schedOpenId;
    let d = null; try { d = await window.maru.scheduleDetail(id); } catch (x) { d = null; }
    if (my !== schedDetailSeq || !detailOpen || detailMode !== 'schedule' || id !== schedOpenId) return;
    if (!d) { closeDetail(true); return; }
    const sig = JSON.stringify(d);
    if (sig === schedSig && !first) return;
    schedSig = sig; schedData = d; renderSchedDetail();
    if (first) $('sd-title').focus();
  }
  function schedLinkButton(id, url, label, cls) {
    const b = el('button', cls, label); b.type = 'button'; b.title = url;
    b.addEventListener('click', () => { window.maru.openScheduleLink(id, url); });
    return b;
  }
  function renderSchedDetail() {
    const d = schedData; if (!d) return;
    const had = $('sched-detail').contains(document.activeElement) ? document.activeElement.dataset.k : null;
    $('sched-detail').setAttribute('aria-label', T('sched.detail.aria'));
    $('sd-title').textContent = d.title;
    const st = $('sd-state');
    st.className = 'pill ' + (d.state === 'check' ? 'need' : d.state === 'off' || d.paused ? 'unknown' : 'ok');
    st.textContent = d.state === 'check' ? T('sched.state.check') : d.state === 'off' ? T('sched.state.off') : d.paused ? T('sched.state.paused') : d.running ? T('sched.state.' + d.running) : T('sched.state.on');
    const meta = [];
    if (d.days) meta.push(schedWhen(d.days, d.times));
    if (d.paused) meta.push(T('sched.meta.paused')); else if (d.next) meta.push(T('sched.meta.next', { when: schedDate(d.next) }));
    if (d.pending) meta.push(T('sched.meta.pending', { n: d.pending }));
    const ch = d.chat; // 채팅 보고(R20): 실행 결과가 마루 채팅에 닿았는지. 「성공」은 실행만 뜻한다
    if (ch && (ch.state === 'told' || ch.state === 'wait' || ch.state === 'held')) meta.push(T('sched.meta.chat.' + ch.state, { ws: ch.ws || T('sched.meta.chat.maru'), when: ch.at ? schedDate(ch.at) : '' }));
    $('sd-meta').textContent = meta.join(' · ');
    const cb = $('sd-enabled'); cb.checked = d.enabled; cb.disabled = d.state === 'check';
    if (d.state === 'check') $('sd-note').textContent = T('sched.check.note');
    const brief = d.kind === 'brief';
    $('sd-links-h').hidden = brief; $('sd-links').hidden = brief; // 아침 요약은 링크가 없다
    $('sd-items-h').textContent = T(brief ? 'sched.brief.sec' : 'sched.sec.items');
    const links = $('sd-links'); links.replaceChildren();
    if (!d.links.length) links.append(el('span', 'empty', T('sched.links.none')));
    for (const l of d.links) links.append(schedLinkButton(d.id, l.url, l.company + ' ↗', 'chip sd-chip'));
    const box = $('sd-items'); box.replaceChildren();
    if (!d.items.length) box.append(el('div', 'empty', T(brief ? 'sched.brief.none' : 'sched.items.none')));
    if (brief) {
      // 아침 요약: 알림·보류 표, 출처, 항목 글, 근거 한 줄. 글은 로컬 파일과 모델에서 왔으니 textContent 로만 그린다. 링크는 없고, 알림 항목에만 「시작」·「맞지 않음」
      d.items.forEach((it, i) => {
        const row = el('div', 'sd-item' + (it.verdict === '알림' ? '' : ' hold'));
        const top = el('div', 'sd-top');
        if (it.verdict === '알림') { const dot = el('span', 'sd-new', '●'); dot.setAttribute('aria-hidden', 'true'); top.append(dot); }
        top.append(el('span', 'pill sd-grade', T(it.verdict === '알림' ? 'sched.brief.tell' : 'sched.brief.hold')), el('span', 'sd-src', T('sched.src.' + it.source)));
        row.append(top, el('div', 'sd-text', it.text));
        // 후속 작업: 일정·목표 한 줄은 근거 앞에(textContent)
        if (it.source === 'followup' && it.event && it.goal) row.append(el('p', 'sd-reason sd-follow', T('sched.brief.follow', { event: it.event, goal: it.goal })));
        if (it.reason) row.append(el('p', 'sd-reason', it.reason));
        if (it.verdict === '알림') { // 보류 항목에는 단추가 없다. 보내는 값은 id·위치·본 글뿐(main 이 대조한다)
          const foot = el('div', 'sd-foot');
          const run = async (act, btn) => {
            for (const b of foot.querySelectorAll('button')) b.disabled = true;
            let r = null; try { r = await window.maru.briefAct(d.id, act, i, it.text); } catch (x) { r = null; }
            if (!r || !r.ok) { $('sd-note').textContent = T(r && r.reason === 'stale' ? 'sched.brief.stale' : r && ['no-maru', 'not-ready', 'agent-busy', 'busy', 'no-term'].includes(r.reason) ? 'sched.brief.err.' + (r.reason === 'no-term' ? 'not-ready' : r.reason) : 'sched.fail'); for (const b of foot.querySelectorAll('button')) b.disabled = false; if (r && r.reason === 'stale') fetchSched(false); return; }
            $('sd-note').textContent = '';
            if (act === 'dismiss') { fetchSched(false); return; }
            if (r.fake === true) { for (const b of foot.querySelectorAll('button')) b.disabled = false; return; }
            closeDetail(true); await syncWs(); if (r.held === true) readTa.focus(); else focusTerm();
          };
          const go = el('button', 'btn ghost sd-nf', T('sched.brief.start')); go.type = 'button'; go.dataset.k = 'bs' + i; go.setAttribute('aria-label', T('sched.brief.start.aria', { text: it.text }));
          go.addEventListener('click', () => run('start', go));
          const no = el('button', 'btn ghost sd-nf', T('sched.notfit')); no.type = 'button'; no.dataset.k = 'bn' + i; no.setAttribute('aria-label', T('sched.notfit.aria', { title: it.text }));
          no.addEventListener('click', () => run('dismiss', no));
          foot.append(go); if (it.keyed === true) foot.append(no); row.append(foot); // 옛 결과(key 없음)는 「맞지 않음」을 받지 않는다
        }
        box.append(row);
      });
    } else d.items.forEach((it, i) => {
      const row = el('div', 'sd-item' + (it.notFit ? ' notfit' : ''));
      const top = el('div', 'sd-top');
      if (it.isNew) { const dot = el('span', 'sd-new', '●'); dot.setAttribute('aria-hidden', 'true'); top.append(dot, el('span', 'sr-only', T('sched.new'))); }
      top.append(el('span', 'pill sd-grade', T('sched.grade.' + it.grade)), el('span', 'sd-company', it.company));
      const title = schedLinkButton(d.id, it.url, (it.title || it.url) + ' ↗', 'sd-link'); title.dataset.k = 'l' + i; title.setAttribute('aria-label', T('sched.link.open', { title: it.title || it.url }));
      const why = el('ul', 'sd-why'); for (const r of it.reasons) why.append(el('li', '', r));
      const foot = el('div', 'sd-foot');
      const nf = el('button', 'btn ghost sd-nf', T(it.notFit ? 'sched.notfit.on' : 'sched.notfit')); nf.type = 'button'; nf.dataset.k = 'n' + i;
      nf.setAttribute('aria-pressed', String(it.notFit)); nf.setAttribute('aria-label', T('sched.notfit.aria', { title: it.title || it.url }));
      nf.addEventListener('click', async () => {
        nf.disabled = true;
        let r = null; try { r = await window.maru.setScheduleNotFit(d.id, it.url, !it.notFit); } catch (x) { r = null; }
        if (!r || !r.ok) { $('sd-note').textContent = T('sched.fail'); nf.disabled = false; return; }
        fetchSched(false);
      });
      foot.append(nf);
      row.append(top, title, why, foot); box.append(row);
    });
    const runs = $('sd-runs'); runs.replaceChildren();
    if (!d.runs.length) runs.append(el('div', 'empty', T('sched.run.none')));
    for (const r of d.runs) {
      const row = el('div', 'pd-row'); const mark = el('span', 'sched-mark', SCHED_MARK[r.status]); mark.setAttribute('aria-hidden', 'true');
      row.append(el('span', 'd', schedDate(r.at)), mark, el('span', 'k', T('sched.run.' + r.status)), el('span', 'x', r.errors.join(' · ')));
      runs.append(row);
    }
    if (had) { const n = $('sched-detail').querySelector('[data-k="' + had + '"]'); if (n && !n.disabled) n.focus(); }
  }
  $('sd-close').addEventListener('click', () => closeDetail(true));
  $('sd-enabled').addEventListener('change', async () => {
    const cb = $('sd-enabled'); const want = cb.checked; cb.disabled = true;
    let r = null; try { r = await window.maru.setScheduleEnabled(schedOpenId, want); } catch (x) { r = null; }
    $('sd-note').textContent = r && r.ok ? '' : T('sched.fail');
    schedSig = ''; await syncSched(); fetchSched(true);
  });
  // ---- 예약 편집 창: 값은 칸에서 모아 main 에 보내고, 검사는 main 이 다시 한다(오류는 칸 경로로 돌아온다) ----
  const SE_TYPES = ['lever', 'html', 'sitemap'];
  let seId = null; let seDays = new Set([1, 2, 3, 4, 5]); let seBusy = false;
  function seInput(cls, value, ph, label) {
    const i = el('input', 'se-in ' + cls); i.type = 'text'; i.value = value || ''; i.autocomplete = 'off'; i.spellcheck = false;
    if (ph) i.placeholder = T(ph); i.setAttribute('aria-label', T(label || ph || 'sched.edit.f.title'));
    return i;
  }
  function seCell(f, input) { const c = el('div', 'se-cell'); c.dataset.f = f; c.append(input, el('span', 'se-e')); c.lastChild.setAttribute('role', 'alert'); return c; }
  function seSync() {
    const n = (id) => $(id).children.length;
    $('se-add-src').disabled = n('se-sources') >= 8; $('se-add-lnk').disabled = n('se-links') >= 8; $('se-add-time').disabled = n('se-times') >= 3;
    for (const b of $('se-sources').querySelectorAll('.se-rm')) b.disabled = n('se-sources') <= 1;
    for (const b of $('se-times').querySelectorAll('.se-rm')) b.disabled = n('se-times') <= 1;
  }
  function seRm(label, row) {
    const b = el('button', 'btn ghost se-rm', T('sched.edit.rm')); b.type = 'button'; b.setAttribute('aria-label', T('sched.edit.rm.aria', { what: label }));
    b.addEventListener('click', () => { const box = row.parentNode; row.remove(); seSync(); const nx = box.querySelector('input'); (nx || $('se-t')).focus(); });
    return b;
  }
  function seAddSource(v) {
    v = v || { company: '', type: 'html', url: '', match: '' };
    const row = el('div', 'se-row');
    const sel = el('select', 'se-in'); sel.setAttribute('aria-label', T('sched.edit.type.aria'));
    for (const t of SE_TYPES) { const o = el('option', '', t); o.value = t; sel.append(o); }
    sel.value = v.type;
    row.append(seCell('company', seInput('', v.company, 'sched.edit.ph.company')), seCell('type', sel), seCell('url', seInput('', v.url, 'sched.edit.ph.url')), seCell('match', seInput('', v.match, 'sched.edit.ph.match')), seRm(T('sched.edit.f.sources'), row));
    $('se-sources').append(row); seSync();
  }
  function seAddLink(v) {
    v = v || { company: '', url: '' };
    const row = el('div', 'se-row lnk');
    row.append(seCell('company', seInput('', v.company, 'sched.edit.ph.company')), seCell('url', seInput('', v.url, 'sched.edit.ph.url')), seRm(T('sched.edit.f.links'), row));
    $('se-links').append(row); seSync();
  }
  function seAddTime(v) {
    const c = el('div', 'se-time'); const r = el('div', 'se-time-r');
    const i = seInput('', v, null, 'sched.edit.time.aria'); i.placeholder = 'HH:MM'; i.maxLength = 5; i.setAttribute('aria-label', T('sched.edit.time.aria', { n: $('se-times').children.length + 1 }));
    r.append(i, seRm('HH:MM', c)); c.append(r, el('span', 'se-e')); c.lastChild.setAttribute('role', 'alert');
    $('se-times').append(c); seSync();
  }
  // 요일은 고른 정수 모음(0=일). 저장 값: 일곱 요일 전부 'daily', 월~금 'weekdays', 그 밖은 오름차순 배열(비면 [] 로 보내 「비어 있음」을 받는다)
  const SE_WEEK = '1,2,3,4,5';
  function seDaysValue() { const a = [...seDays].sort((x, y) => x - y); return a.length === 7 ? 'daily' : a.join() === SE_WEEK ? 'weekdays' : a; }
  function seSetDays(d) {
    seDays = new Set(d === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : d === 'weekdays' ? [1, 2, 3, 4, 5] : Array.isArray(d) ? d : [1, 2, 3, 4, 5]);
    const v = seDaysValue();
    for (const b of $('se-days').children) { const on = b.dataset.days === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    for (const b of $('se-dow').children) { const on = seDays.has(Number(b.dataset.d)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  }
  function seCount() { $('se-count').textContent = T('sched.edit.count', { n: [...$('se-c').value].length, max: 2000 }); }
  let seKind = 'jobs';
  function seCollect() {
    const val = (row, f) => row.querySelector('[data-f="' + f + '"] .se-in').value;
    if (seKind === 'brief') return {
      title: $('se-t').value, days: seDaysValue(), enabled: $('se-enabled').checked,
      times: [...$('se-times').children].map((c) => c.querySelector('.se-in').value.trim()),
      inputs: [...$('se-inputs').querySelectorAll('input:checked')].map((c) => c.value),
    };
    return {
      title: $('se-t').value, criteria: $('se-c').value, days: seDaysValue(), enabled: $('se-enabled').checked,
      times: [...$('se-times').children].map((c) => c.querySelector('.se-in').value.trim()),
      sources: [...$('se-sources').children].map((r) => ({ company: val(r, 'company'), type: val(r, 'type'), url: val(r, 'url').trim(), match: val(r, 'match') })),
      links: [...$('se-links').children].map((r) => ({ company: val(r, 'company'), url: val(r, 'url').trim() })),
    };
  }
  function seClearErrors() {
    for (const n of $('dlg-schededit').querySelectorAll('.se-e')) n.textContent = '';
    for (const n of $('dlg-schededit').querySelectorAll('[aria-invalid]')) n.removeAttribute('aria-invalid');
    $('se-err').textContent = '';
  }
  // path: 'title' | 'times.N' | 'sources.N.url' ... -> 그 칸 옆에 「!」와 까닭. 칸을 못 찾으면 그룹 칸 또는 맨 아래에 보인다
  function seShowErrors(errors) {
    seClearErrors(); let first = null;
    for (const er of errors.slice(0, 40)) {
      const [k, idx, f] = String(er.path).split('.');
      const reason = ['empty', 'long', 'bad', 'https', 'count', 'dup'].includes(er.reason) ? er.reason : 'shape';
      const text = '! ' + T('sched.edit.err.' + reason);
      let input = null; let out = null;
      if (k === 'title') { input = $('se-t'); out = $('se-e-title'); }
      else if (k === 'criteria') { input = $('se-c'); out = $('se-e-criteria'); }
      else if (k === 'days') { out = $('se-e-days'); input = $('se-dow').querySelector('.dow-b'); }
      else if (k === 'times' && idx !== undefined) { const c = $('se-times').children[Number(idx)]; if (c) { input = c.querySelector('.se-in'); out = c.querySelector('.se-e'); } }
      else if (k === 'times') out = $('se-e-times');
      else if (k === 'inputs') { out = $('se-e-inputs'); input = $('se-inputs').querySelector('input'); }
      else if ((k === 'sources' || k === 'links') && f !== undefined) { const r = $(k === 'sources' ? 'se-sources' : 'se-links').children[Number(idx)]; const c = r && r.querySelector('[data-f="' + f + '"]'); if (c) { input = c.querySelector('.se-in'); out = c.querySelector('.se-e'); } }
      else if (k === 'sources' || k === 'links') out = $('se-e-' + k);
      if (!out) out = $('se-err');
      if (input) input.setAttribute('aria-invalid', 'true');
      out.textContent = out.textContent ? out.textContent + ' · ' + text : text;
      if (!first && input) first = input;
    }
    $('se-err').textContent = ($('se-err').textContent ? $('se-err').textContent + ' ' : '') + T('sched.edit.err.summary');
    if (first) first.focus();
  }
  async function openSchedEdit() {
    const id = schedOpenId; if (!id) return;
    let f = null; try { f = await window.maru.scheduleEditGet(id); } catch (x) { f = null; }
    if (!f || id !== schedOpenId) { $('sd-note').textContent = T('sched.fail'); return; }
    seId = id; seBusy = false; $('se-save').disabled = false; $('se-del').disabled = false;
    seKind = f.kind === 'brief' ? 'brief' : 'jobs';
    for (const n of ['se-f-crit', 'se-f-src', 'se-f-lnk']) $(n).hidden = seKind === 'brief'; // 아침 요약은 판정 기준·주소가 없고 읽을 것만 고른다
    $('se-f-inputs').hidden = seKind !== 'brief';
    $('se-t').value = f.title; $('se-c').value = f.criteria || ''; $('se-enabled').checked = f.enabled; seCount(); seSetDays(f.days);
    for (const n of ['se-sources', 'se-links', 'se-times', 'se-inputs']) $(n).replaceChildren();
    if (seKind === 'brief') for (const k of Lib.BRIEF_INPUTS) {
      const lab = el('label', 'tog'); const cb = el('input'); cb.type = 'checkbox'; cb.value = k; cb.checked = f.inputs.includes(k);
      lab.append(cb, el('span', '', T('sched.in.' + k + (k === 'calendar' ? '.short' : '')))); $('se-inputs').append(lab);
    }
    (f.sources || []).forEach(seAddSource); (f.links || []).forEach(seAddLink); f.times.forEach(seAddTime); seSync();
    seClearErrors();
    if (f.state === 'check') $('se-err').textContent = T('sched.edit.check'); // 승인 뒤 파일이 바뀐 정의: 저장하면 이 내용이 승인된다
    openModal($('dlg-schededit'), $('se-t'), { closable: () => !seBusy });
  }
  async function seSave() {
    if (seBusy || !seId) return;
    seBusy = true; $('se-save').disabled = true; seClearErrors();
    let r = null; try { r = await window.maru.updateSchedule(seId, seCollect()); } catch (x) { r = null; }
    seBusy = false; $('se-save').disabled = false;
    if (r && r.ok) { closeModal($('dlg-schededit')); flashNote(T('sched.edit.saved')); schedSig = ''; await syncSched(); fetchSched(true); return; }
    if (r && r.reason === 'invalid' && Array.isArray(r.errors)) { seShowErrors(r.errors); return; }
    $('se-err').textContent = T(r && r.reason === 'missing' ? 'sched.edit.err.missing' : r && r.reason === 'store' ? 'sched.edit.err.store' : 'sched.edit.err.fail');
  }
  function seDelete() {
    if (seBusy || !seId) return;
    const id = seId;
    askConfirm({
      title: T('sched.edit.del.title'), note: T('sched.edit.del.note'), okLabel: T('sched.edit.del.ok'),
      onConfirm: async () => {
        let r = null; try { r = await window.maru.deleteSchedule(id); } catch (x) { r = null; }
        if (!r || !r.ok) return { title: T(r && r.reason === 'missing' ? 'sched.edit.err.missing' : 'sched.edit.err.fail') };
        closeModal($('dlg-schededit')); closeDetail(true); schedSig = ''; syncSched();
        return { title: T('sched.edit.deleted'), note: '' };
      },
    });
  }
  $('sd-edit').addEventListener('click', openSchedEdit);
  $('se-save').addEventListener('click', seSave);
  $('se-del').addEventListener('click', seDelete);
  $('se-cancel').addEventListener('click', () => { if (!seBusy) closeModal($('dlg-schededit')); });
  $('se-add-src').addEventListener('click', () => { seAddSource(); const r = $('se-sources').lastChild; r.querySelector('.se-in').focus(); });
  $('se-add-lnk').addEventListener('click', () => { seAddLink(); $('se-links').lastChild.querySelector('.se-in').focus(); });
  $('se-add-time').addEventListener('click', () => { seAddTime(''); $('se-times').lastChild.querySelector('.se-in').focus(); });
  $('se-c').addEventListener('input', seCount);
  for (const b of $('se-days').children) b.addEventListener('click', () => seSetDays(b.dataset.days));
  for (const b of $('se-dow').children) b.addEventListener('click', () => { const d = Number(b.dataset.d); const n = new Set(seDays); if (n.has(d)) n.delete(d); else n.add(d); seSetDays([...n]); });
  window.maru.onSchedulesChanged(() => syncSched());
  window.maru.onScheduleNote((n) => { if (['saved', 'invalid', 'full', 'store', 'stale'].includes(n.kind)) flashNote(T('sched.note.' + n.kind, { reason: typeof n.reason === 'string' ? n.reason.slice(0, 20) : '' })); });

  async function boot() {
    let init = null;
    try { init = await window.maru.getProfile(); } catch (e) { init = null; }
    if (init) {
      version = init.version || '';
      profile = init.profile || null;
      homeManaged = init.managed === true;
      resetNote = typeof init.resetNote === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}\.\d{2}( \d{1,2})?$/.test(init.resetNote) ? init.resetNote : null;
      homeNotice = init.homeNotice ==='failed' || init.homeNotice === 'newer' ? init.homeNotice : null;
      lang = I18N.isLang(profile && profile.lang) ? profile.lang : (I18N.isLang(init.defaultLang) ? init.defaultLang : 'ko');
      if (I18N.isLang(init.uiLang)) lang = init.uiLang; // 시험 전용(MARU_APP_LANG, 개발 실행 + MARU_APP_UI=memory|memgraph): 프로필·설정은 바꾸지 않고 화면 언어만
      if (init.uiUnsorted === true) unsortedOpen = true; // 시험 전용(MARU_APP_UNSORTED=open)
      if (init.uiDoneOpen === true) doneOpen = true; // 시험 전용(MARU_APP_DONE=open)
      if (init.uiTheme === 'dark' || init.uiTheme === 'light') themeDev = init.uiTheme; // 시험 전용(MARU_APP_THEME): 저장하지 않고 이번 실행 모드만
    }
    applyTheme(themeDev || themeMode(), false);
    applyStatic();
    initCols(init); initRead(init);
    if (homeNotice) { $('home-warn').textContent = T('home.warn.' + homeNotice); $('home-warn').hidden = false; }
    renderBusy('none');
    wgInit(init); railInit(init); spInit(init); findInit(); setInterval(wgTick, 1000);
    let sg = null; try { sg = await window.maru.setupGet(); } catch (e) { sg = null; }
    suUnfinished = !!(sg && sg.unfinished);
    const route = Lib.onboardRoute({ needed: !!(sg && sg.needed), profile }); // 무엇을 열지는 이 함수 하나가 정한다(예전 else if 사슬은 설정 덮개가 열리면 이름 창과 환영을 막았다)
    if (init && typeof init.uiOnboard === 'string') onboardDev(init.uiOnboard); // 시험 전용(MARU_APP_UI=onboard, MARU_APP_ONBOARD=1~8|welcome|tip|account…): 저장·전송 없이 새 흐름의 한 화면만 연다
    else if (route === 'setup') suOpen(sg.fake ? sg.step : sg.stage === 'connect' ? 'connect' : 'lang', sg.fake, sg.blocked);
    else if (init && init.uiOpen === 'welcome') { openNameDialog('onboard'); showWelcome('하나'); } // 시험 전용(MARU_APP_UI=welcome): 저장 없이 환영 단계를 연다
    else if (init && /^(sched|widgets)/.test(init.uiOpen || '')) { /* 시험 전용(MARU_APP_UI=sched|schedcard|schedconsent): 이름 창 없이 지어낸 예약만 보인다 */ }
    else if (route === 'name') openNameDialog('onboard');
    else if (init && init.uiOpen === 'menu') openMenu();
    else if (init && init.uiOpen === 'settings') openSettings();
    else if (init && init.uiOpen === 'update') openUpdate('menu');
    else if (init && init.uiOpen === 'squadnew') openSquadNew(); // 시험 전용(MARU_APP_UI=squadnew): 화면 확인용
    window.maru.updateNotice().then((n) => { if (n) { updNotice = n; $('upd-dot').hidden = false; } }).catch(() => {});
    syncWs().then(poll).then(() => { if (init && init.uiOpen === 'subnew') { const m = wsList.find((w) => w.sub === true); if (m) openSub(m.id, true); } if (init && init.uiOpen === 'project') openFirstProject(); if (init && init.uiOpen === 'day' && typeof init.uiDay === 'string') { devDayOpen = init.uiDayOpen === true; showDay(init.uiDay, 'title'); } if (init && (init.uiOpen === 'memory' || init.uiOpen === 'memgraph')) openMemory(init.uiOpen === 'memgraph' ? 'graph' : 'list'); if (init && init.uiOpen === 'memgraph' && I18N.isLang(init.uiLangSwitch)) setTimeout(() => { lang = init.uiLangSwitch; relabel(); }, 1500); // 시험 전용(MARU_APP_LANGSWITCH): 저장 없이 언어를 바꿔 relabel 경로를 확인
    if (init && init.uiOpen === 'memtoast') memToastShow([{ slug: 'dry-run-first', type: 'feedback', name: 'dry-run-first', titles: { ko: '먼저 시험 실행', en: 'Dry run first' } }, { slug: 'recipe-import-script', type: 'project', name: 'Recipe import script', titles: { ko: '', en: '' } }], 0); // 시험 전용: 지어낸 기억 알림(사라지지 않는다)
    if (init && init.uiOpen === 'sched') syncSched().then(() => openSchedDetail('robot-jobs')); // 시험 전용: 지어낸 예약의 상세를 연 채로 둔다
    if (init && (init.uiOpen === 'schedbrief' || init.uiOpen === 'schedbrief-edit')) syncSched().then(() => openSchedDetail('morning-brief')).then(() => { if (init.uiOpen === 'schedbrief-edit') return openSchedEdit(); }); // 시험 전용: 지어낸 아침 요약의 상세(와 편집 창)
    if (init && (init.uiOpen === 'schededit' || init.uiOpen === 'schededit-err')) { // 시험 전용: 상세 위에 편집 창을 연다. -err 는 제목을 비우고 http 주소를 넣어 저장해 본다
      syncSched().then(() => openSchedDetail('robot-jobs')).then(() => openSchedEdit()).then(() => {
        if (init.uiOpen === 'schededit-err') { $('se-t').value = ''; $('se-sources').firstChild.querySelector('[data-f="url"] .se-in').value = 'http://careers.example.org/jobs'; return seSave(); }
      });
    }
    if (init && init.uiOpen === 'widgets') setTimeout(() => { for (const id of ['u-release-dday', 'u-new-downloads']) if (!wgShownNow(id)) wgToggle(id); }, 1500); // 시험 전용(MARU_APP_UI=widgets): 예시 위젯 둘을 펼친다
    if (init && ['notices', 'noticespanel', 'noticesall', 'noticesprefs', 'noticesfilter'].includes(init.uiOpen)) setTimeout(() => ntDev(init.uiOpen), 1200); // 시험 전용: 지어낸 앱 안 알림(토스트·모아 보기)
    if (init && init.uiOpen === 'widgetsappr') setTimeout(() => openInboxDetail('widget', 'u-new-downloads'), 1500); // 시험 전용(widgetsappr): 위젯 제안 상세(미리보기)를 연다
    if (init && /^widgetgen/.test(init.uiOpen || '')) setTimeout(() => { uwAskNew(); $('wgn-text').value = T('uw.gen.ex1'); wgnCount(); wgnMake().then(() => { if (init.uiOpen === 'widgetgenapply') setTimeout(wgnApply, 600); }); }, 1500); // 시험 전용: 위젯 만들기 창에서 예시로 만들고(widgetgenapply 는 적용까지)
    if (init && init.uiOpen === 'recapcard') setTimeout(() => trickEval('turn'), 1500); // 시험 전용: 마루 리캡 알림 카드
    if (init && /^recap(pick)?$/.test(init.uiOpen || '')) setTimeout(() => openRecap('').then(() => new Promise((r) => setTimeout(r, 300))).then(() => { if (init.uiOpen === 'recappick') rcHome(rcId); else if (Number(init.uiRecap) > 0) rcGo(Number(init.uiRecap), 0); }), 800); // 시험 전용(MARU_APP_UI=recap, MARU_APP_RECAP=<장 번호, 0부터>)
    if (init && init.uiOpen === 'past') openPast(); // 시험 전용(MARU_APP_UI=past): 지난 대화 창을 연 채로 둔다
    if (init && init.uiOpen === 'memupd') { memUpdList = [{ at: Date.now() - 240000, item: { slug: 'dry-run-first', type: 'feedback', name: 'dry-run-first', titles: { ko: '먼저 시험 실행', en: 'Dry run first' } } }]; memUpdShow(0); } // 시험 전용(MARU_APP_UI=memupd): 회고 완료 알림(사라지지 않는다)
    if (init && init.uiOpen === 'memgraph' && (init.uiMemZoom || init.uiMemSel || init.uiMemHover)) setTimeout(() => memView.devPose({ zoom: Number(init.uiMemZoom) || 0, sel: init.uiMemSel === true, hover: init.uiMemHover === true }), 600); if (init && init.uiOpen === 'inbox') { setNotifsOpen(true); $('inbox').scrollIntoView({ block: 'end' }); } if (init && (init.uiOpen === 'wsmenu' || init.uiOpen === 'wsnotice' || init.uiOpen === 'wsrename' || init.uiOpen === 'wsdrag')) openWsDev(init.uiOpen); }); // 시험 전용(MARU_APP_UI=project): 화면 확인용으로 상세를 연 채 둔다
    setInterval(poll, 1000);
    setInterval(() => { refreshCal(); if (detailOpen && detailMode === 'day') fetchDay(false); }, 5000); // 일지·회고·일정은 main 이 읽어 둔 캐시를 가볍게 다시 묻는다
    refreshMeet(); setInterval(refreshMeet, 30000);
    setInterval(() => { if (lastPanels) renderInbox(lastPanels.inbox); }, 30000); // 상대 시각(N분 전)을 갱신
    setInterval(syncWs, 1000); // 상태 파일은 이벤트가 없으므로 주기적으로 읽는다
  }
  boot();
