'use strict';
// @MX:NOTE 렌더러 첫 설정 덮개(4단계)·신뢰 질문 말풍선·첫 만남 창(8화면) 부분(renderer-rail.js 다음, renderer.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  // ---- 말풍선 .tip: 자리는 Lib.tipGeom(순수)이 정하고 여기서는 그린다. 기능 소개 팀의 .tip.feat 와 같은 부품 이름이다 ----
  function tipShow(cfg) {
    const t = el('div', 'tip' + (cfg.pin ? ' pin' : '') + (cfg.hov ? ' hov' : ''));
    t.setAttribute('role', cfg.hov ? 'tooltip' : 'status');
    t.append(el('div', '', cfg.body));
    t.style.visibility = 'hidden'; t.style.left = '0px'; t.style.top = '0px';
    document.body.append(t);
    tipMove(t, cfg);
    return t;
  }
  function tipMove(t, cfg) {
    const r = cfg.rect || (cfg.target ? cfg.target.getBoundingClientRect() : { left: 0, right: 0, top: 0, bottom: 0 });
    const g = Lib.tipGeom({ rect: r, w: t.offsetWidth, h: t.offsetHeight, W: window.innerWidth, H: window.innerHeight, dir: cfg.dir });
    t.classList.remove('d-right', 'd-left', 'd-below', 'd-above'); t.classList.add('d-' + g.dir);
    t.style.setProperty('--t', g.tail + 'px'); t.style.left = g.x + 'px'; t.style.top = g.y + 'px'; t.style.visibility = '';
  }
  // 물음표 단추(?): 올리거나 초점을 주면 위에 말풍선이 뜬다
  function qmButton(text) {
    const b = el('button', 'qm', '?'); b.type = 'button'; b.setAttribute('aria-label', text); b.dataset.k = 'qm:' + text.slice(0, 24);
    let tip = null;
    const on = () => { if (!tip) tip = tipShow({ target: b, dir: 'above', body: text, hov: true }); };
    const off = () => { if (tip) { tip.remove(); tip = null; } };
    b.addEventListener('mouseenter', on); b.addEventListener('mouseleave', off); b.addEventListener('focus', on); b.addEventListener('blur', off);
    return b;
  }
  const obGlyph = (k) => (k === 'spin' ? Object.assign(el('span', 'spin'), { role: 'img' }) : k === 'ok' ? el('span', 'ic ok', '✓') : k === 'bad' ? el('span', 'ic bad', '!') : el('span', 'ic ring'));
  const obBtn = (label, cls, fn, disabled) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.dataset.k = label; b.disabled = !!disabled; b.addEventListener('click', fn); return b; };

  // ---- 첫 설정 덮개: 언어와 이름 → Claude 계정 → 마루 폴더 → Claude Code 연결 ----
  const SU_STEPS = Lib.ONBOARD_STEPS;
  const SU_ALIAS = { prereq: 'account', done: 'connect' }; // 옛 이름(시험 모드 MARU_APP_SETUP_STEP)
  const su = { blocked: null, open: false, step: 'lang', name: '', fake: false, busy: false, err: '', later: false, checking: false, poll: 0, claude: null, auth: null, others: [], ready: false, run: null, fail: null, failOut: '', term: false, login: null, loginCode: '', loginErr: '', preview: '', pvState: 'idle', conn: 'idle' };
  function suOpen(step, fake, blocked) {
    const st = SU_ALIAS[step] || step;
    su.open = true; su.step = SU_STEPS.includes(st) ? st : 'lang'; su.err = ''; su.busy = false; su.later = false; su.fake = !!fake; su.blocked = blocked || null; su.term = false; su.conn = 'idle';
    if (!su.name && profile) su.name = profile.name;
    $('setup').hidden = false; $('root-missing').hidden = true; $('meet-banner').hidden = true;
    syncModalState();
    suEnter();
    renderSetup(true);
  }
  function suEnter() {
    suPollStop();
    if (su.step === 'account') { suPollStart(); acctCheck(true); } else if (su.step === 'connect') suPreview();
  }
  function suClose() { if (su.login) suLoginEnd(false, 'cancel'); su.open = false; suPollStop(); $('setup').hidden = true; syncModalState(); focusTerm(); refreshMeet(); const e = terms.get(activeId); if (e) ensureStarted(e); } // 덮개가 열려 있는 동안은 첫 세션을 열지 않는다(ensureStarted 가 막는다)
  function suGo(step) { su.step = step; su.err = ''; su.term = false; suEnter(); renderSetup(true); }

  // 2단계: 2초마다 claude --version, claude auth status 를 읽는다(setup:prereqs). 설치·로그인은 숨은 자식 프로세스로 돌린다
  function suPollStart() { suPollStop(); su.poll = setInterval(() => { if (!su.open || su.step !== 'account') { suPollStop(); return; } acctCheck(false); }, 2000); }
  function suPollStop() { if (su.poll) { clearInterval(su.poll); su.poll = 0; } }
  async function acctCheck(force) {
    if (su.checking || (su.fake && su.devStatic)) return;
    su.checking = true;
    let r = null; try { r = await window.maru.setupPrereqs(force === true); } catch (e) { r = null; }
    su.checking = false;
    if (r && Array.isArray(r.list)) {
      const get = (id) => (r.list.find((x) => x.id === id) || {}).status;
      su.claude = get('claude') || 'missing'; su.auth = su.claude === 'ok' ? (get('auth') || 'unknown') : 'need';
      su.others = r.list.filter((x) => !['claude', 'auth', 'macos'].includes(x.id) && x.status !== 'ok'); su.ready = r.ready === true;
      if (su.run === 'install' && su.claude === 'ok') su.run = null; // 설치가 끝난 것을 먼저 본 경우
      if (su.run === 'login' && su.auth === 'ok') su.run = null;
      if (su.claude === 'ok') su.fail = su.fail === 'install' ? null : su.fail;
      if (su.auth === 'ok') su.fail = su.fail === 'login' ? null : su.fail;
    }
    if (su.open && su.step === 'account' && (force === true || su.sig !== Lib.accountSig(su))) renderSetup(false); // 2초 점검은 상태 서명이 바뀐 때만 다시 그린다
  }
  async function acctRun(kind) { // kind: 'install-claude' | 'login'
    if (su.run || su.fake) return;
    if (kind === 'login') { suLoginBegin(); return; }
    su.run = kind === 'login' ? 'login' : 'install'; su.fail = null; su.failOut = ''; su.err = ''; renderSetup(false);
    let r = null; try { r = await window.maru.setupRun(kind); } catch (e) { r = null; }
    su.run = null;
    await acctCheck(true);
    const okNow = kind === 'login' ? su.auth === 'ok' : su.claude === 'ok';
    if (!okNow && !(r && r.reason === 'cancelled')) { su.fail = kind === 'login' ? 'login' : 'install'; su.failOut = r && typeof r.output === 'string' ? r.output : ''; }
    if (su.open && su.step === 'account') renderSetup(false);
  }
  // 로그인: 앱이 뒤에서 숨긴 pty 로 `claude auth login` 을 돌리고 브라우저를 연다(터미널을 열지 않는다, app/CLAUDE.md 제품 전제).
  // 2초마다 진행(주소·코드 요청)을 본다. 로그인 여부는 2초 점검(acctCheck)이 본다. 코드를 붙여 넣으라고 하면 화면에 입력칸을 연다. 10분이면 끝
  async function suLoginBegin() {
    su.run = 'login'; su.fail = null; su.failOut = ''; su.err = ''; su.loginCode = ''; su.loginErr = '';
    const L0 = { url: '', need: false, ticks: 0, at: Date.now(), timer: 0, busy: false }; su.login = L0; renderSetup(false);
    let r = null; try { r = await window.maru.spacesLoginStart('~me'); } catch (e) { r = null; }
    if (su.login !== L0) return;
    if (!r || !r.ok) { suLoginEnd(false, r && r.reason); return; }
    L0.timer = setInterval(suLoginTick, 2000);
  }
  async function suLoginTick() {
    const L0 = su.login; if (!L0 || L0.busy) return;
    if (su.auth === 'ok') { suLoginEnd(true); return; }
    if (Date.now() - L0.at > 10 * 60 * 1000) { suLoginEnd(false); return; }
    L0.busy = true;
    let st = null; try { st = await window.maru.spacesLoginState('~me'); } catch (e) { st = null; }
    L0.busy = false;
    if (su.login !== L0) return;
    if (!(st && st.ok)) return;
    if (st.failed) { suLoginEnd(false); return; }
    if (!st.running) { L0.ticks++; if (L0.ticks >= 3) { suLoginEnd(false); return; } } // 명령은 끝났는데 몇 번 봐도 로그인이 안 됐다
    const was = L0.url + '|' + L0.need;
    L0.url = typeof st.url === 'string' ? st.url : ''; L0.need = st.needCode === true;
    if (was !== L0.url + '|' + L0.need && su.open && su.step === 'account') renderSetup(false);
  }
  async function suLoginEnd(ok, reason) {
    const L0 = su.login; if (L0 && L0.timer) clearInterval(L0.timer);
    su.login = null; su.run = null; su.loginCode = ''; su.loginErr = '';
    try { await window.maru.spacesLoginEnd('~me'); } catch (e) { /* 무시 */ }
    await acctCheck(true);
    if (!ok && su.auth !== 'ok' && reason !== 'cancel') { su.fail = 'login'; su.failOut = reason === 'no-claude' ? T('setup.term.err.prereq') : ''; }
    if (su.open && su.step === 'account') renderSetup(false);
  }
  async function suLoginCodeSend() {
    const L0 = su.login; if (!L0) return;
    const v = su.loginCode.trim();
    let r = null; if (Lib.authCodeOk(v)) { try { r = await window.maru.spacesLoginCode('~me', v); } catch (e) { r = null; } }
    if (su.login !== L0) return;
    if (!r || !r.ok) { su.loginErr = T('sp.login.codeBad'); renderSetup(false); return; }
    su.loginCode = ''; su.loginErr = ''; L0.need = false; renderSetup(false);
  }
  function suLoginBox() { // 로그인 중: 브라우저 다시 열기·코드 입력칸·취소
    const L0 = su.login; const box = el('div', 'su-login');
    box.append(el('p', 'hint', T('me.login.hint')));
    if (L0.need) {
      const inp = el('input'); inp.type = 'text'; inp.maxLength = 512; inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = su.loginCode; inp.dataset.k = 'su-login-code'; inp.placeholder = T('sp.login.code'); inp.setAttribute('aria-label', T('sp.login.code'));
      inp.addEventListener('input', () => { su.loginCode = inp.value; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); suLoginCodeSend(); } });
      box.append(el('label', 'lbl', T('sp.login.code')), inp);
      if (su.loginErr) { const er = el('div', 'su-err', su.loginErr); er.setAttribute('role', 'alert'); box.append(er); }
    }
    const row = el('div', 'btn-row');
    if (L0.need) row.append(obBtn(T('sp.login.codeOk'), 'sm primary', suLoginCodeSend));
    if (L0.url) row.append(obBtn(T('sp.login.open'), 'sm', () => { window.maru.spacesLoginOpen('~me').catch(() => {}); }));
    row.append(obBtn(T('common.cancel'), 'sm ghost', () => suLoginEnd(false, 'cancel')));
    box.append(row); return box;
  }
  window.addEventListener('focus', () => {
    if (su.open && su.step === 'account' && !su.checking && !su.fake) acctCheck(false);
    if (mt.open && mt.cal === 'fail') calRecheck();
  });
  function suSeg() {
    const seg = el('div', 'seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', T('ob.lang'));
    for (const l of I18N.LANGS) {
      const b = el('button', 'seg-b' + (lang === l ? ' on' : ''), T('lang.' + l)); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(lang === l));
      b.addEventListener('click', () => { setLang(l); });
      seg.append(b);
    }
    return seg;
  }
  function renderSetup(focusFirst) {
    const hadName = document.activeElement && document.activeElement.id === 'su-name';
    const ae = document.activeElement; const keepK = ae && ae.dataset && ae.dataset.k && $('su-body') && $('su-body').contains(ae) ? ae.dataset.k : ''; // 초점이 있던 단추를 키로 기억했다가 그린 뒤 다시 준다
    document.querySelectorAll('.tip.hov').forEach((n) => n.remove()); // 「?」 말풍선은 단추와 함께 사라지므로 남기지 않는다
    su.sig = Lib.accountSig(su);
    const cur = SU_STEPS.indexOf(su.step);
    const ol = $('su-steps'); ol.replaceChildren();
    SU_STEPS.forEach((k, i) => {
      const st = i < cur ? 'done' : i === cur ? 'current' : 'pending';
      const li = el('li', st); if (st === 'current') li.setAttribute('aria-current', 'step');
      li.append(el('span', '', (i + 1) + '. ' + T('su.step.' + k)));
      if (st === 'done') li.append(el('span', 'st', '✓ ' + T('su.state.done')));
      ol.append(li);
    });
    const body = $('su-body'); body.replaceChildren();
    const row = el('div', 'btn-row');
    const err = () => { const e = el('div', 'su-err', su.err); e.setAttribute('role', 'alert'); return e; };
    if (su.step === 'lang') suRenderLang(body, row, err);
    else if (su.step === 'account') { if (su.term) suRenderTerm(body, row, err); else suRenderAccount(body, row, err); }
    else if (su.step === 'home') suRenderHome(body, row, err);
    else suRenderConnect(body, row, err);
    body.append(row);
    if (hadName && $('su-name')) { const n = $('su-name'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
    else if (keepK) { const f = [...body.querySelectorAll('[data-k]')].find((n) => n.dataset.k === keepK && !n.disabled); if (f) f.focus(); else if (focusFirst) { const g = body.querySelector('input, .btn.primary:not(:disabled), .btn'); if (g) g.focus(); } }
    else if (focusFirst) { const f = body.querySelector('input, .btn.primary:not(:disabled), .btn'); if (f) f.focus(); }
  }
  function suRenderLang(body, row, err) {
    body.append(el('h2', '', T('su.lang.title')), suSeg());
    const inp = el('input'); inp.type = 'text'; inp.maxLength = 40; inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = su.name; inp.id = 'su-name'; inp.placeholder = T('su.name.ph'); inp.setAttribute('aria-label', T('su.name.ph'));
    const next = obBtn(T('su.next'), 'primary', () => { const n = Lib.cleanName(su.name); if (!n) { su.err = T('su.err.name'); renderSetup(false); $('su-name').focus(); return; } su.name = n; suGo('account'); }, !Lib.cleanName(su.name));
    inp.addEventListener('input', () => { su.name = inp.value; next.disabled = !Lib.cleanName(su.name); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !next.disabled) { e.preventDefault(); next.click(); } });
    body.append(inp, el('div', 'hint', T('ob.name.hint')), err());
    row.append(next);
  }
  function suRenderAccount(body, row, err) {
    body.append(el('h2', '', T('su.acct.title')), el('div', 'su-box', T('su.acct.box')));
    const rows = Lib.accountRows({ claude: su.claude, auth: su.auth, run: su.run, fail: su.fail });
    const list = el('div', 'su-list');
    for (const v of rows) {
      const r = el('div', 'su-row'); const rt = el('div', 'rt'); const rs = el('div', 'rs');
      rs.append(obGlyph(v.k), el('span', '', T('su.acct.' + v.key)));
      for (const a of v.acts) {
        const label = T('su.acct.' + a.id); const b = obBtn(label, 'sm', () => { if (a.id === 'help') { su.term = true; su.err = ''; renderSetup(true); } else acctRun(a.id === 'install' || (a.id === 'retry' && v.id === 'claude') ? 'install-claude' : 'login'); }, a.off === true || !!su.run);
        rs.append(b);
      }
      rt.append(el('span', '', T('su.acct.row.' + v.id)), rs); r.append(rt);
      if (v.id === 'auth' && su.run === 'login' && su.login) r.append(suLoginBox());
      list.append(r);
    }
    for (const x of su.others) { // git·python3·jq·perl 처럼 설치 도구가 쓰는 것이 빠졌을 때(기존 점검 문구를 그대로 쓴다)
      const r = el('div', 'su-row'); const rt = el('div', 'rt');
      rt.append(el('span', '', T('prereq.name.' + x.id) + (x.detail ? ' ' + x.detail : '')), el('span', 'pill need', T('prereq.status.' + x.status))); r.append(rt);
      if (x.how) r.append(el('div', 'how', T(x.how)));
      if (x.how === 'prereq.how.clt') { const rr = el('div', 'btn-row'); rr.append(obBtn(T(su.cltAsked ? 'su.clt.asked' : 'su.clt.install'), 'sm', suCltInstall, su.cltAsked === true)); r.append(rr); }
      if (x.how === 'prereq.how.jq') { const rr = el('div', 'btn-row'); rr.append(obBtn(T('su.macos.update'), 'sm', () => { window.maru.openPane('softwareUpdate').catch(() => { /* 열기 실패는 무시 */ }); })); r.append(rr); }
      list.append(r);
    }
    body.append(list);
    const auto = el('div', 'su-auto');
    auto.append(el('span', '', T('su.acct.auto')), obBtn(T('su.prereq.recheck'), 'sm', () => acctCheck(true), su.checking), qmButton(T('su.acct.recheck.tip')));
    body.append(auto, err());
    const ready = Lib.accountReady(rows) && (su.fake || su.ready);
    row.append(obBtn(T('su.back'), 'ghost', () => suGo('lang')), obBtn(T('su.next'), 'primary', () => suGo('home'), !ready));
  }
  function suRenderTerm(body, row, err) { // 「도움말」: 허용 확인 → 다시 시도 → 오류 내용·연결 확인 → 다시 확인. 터미널은 열지 않는다(app/CLAUDE.md 제품 전제)
    const loginFail = su.fail !== 'install';
    body.append(el('h2', '', T('su.term.title')));
    const s1 = el('div', 'tstep'); s1.append(el('p', '', T(loginFail ? 'su.term.s1login' : 'su.term.s1install')));
    const r1 = el('div', 'btn-row'); r1.append(obBtn(T(loginFail ? 'su.term.retryLogin' : 'su.term.retryInstall'), 'sm', () => { su.term = false; acctRun(loginFail ? 'login' : 'install-claude'); }, !!su.run)); s1.append(r1);
    const s2 = el('div', 'tstep'); s2.append(el('p', '', T('su.term.s2')));
    const r2 = el('div', 'btn-row'); r2.append(obBtn(T('su.term.details'), 'sm', () => { const d = $('su-body').querySelector('.su-det'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); } }, !su.failOut)); s2.append(r2);
    const s3 = el('div', 'tstep'); s3.append(el('p', '', T('su.term.s3')));
    const r3 = el('div', 'btn-row'); r3.append(obBtn(T('su.prereq.recheck'), 'sm', async () => { await acctCheck(true); if (su.claude === 'ok' && su.auth === 'ok') { su.term = false; su.fail = null; renderSetup(true); } }, su.checking)); s3.append(r3);
    body.append(s1, s2, s3);
    if (su.failOut) { const d = el('details', 'su-det'); d.append(el('summary', '', T('su.term.err')), el('pre', 'out', su.failOut)); body.append(d); }
    body.append(err());
    row.append(obBtn(T('su.term.back'), 'ghost', () => { su.term = false; renderSetup(true); }));
  }
  // Command Line Tools: 앱이 `xcode-select --install` 을 돌려 macOS 설치 창을 띄운다(터미널을 열지 않는다). 설치가 끝나면 2초 점검이 알아본다
  async function suCltInstall() {
    if (su.cltAsked || su.fake) return;
    let r = null; try { r = await window.maru.setupInstallClt(); } catch (e) { r = null; }
    su.cltAsked = !!(r && r.ok); su.err = r && r.ok ? '' : T('su.clt.fail'); renderSetup(false);
    if (su.cltAsked) setTimeout(() => { su.cltAsked = false; if (su.open && su.step === 'account') renderSetup(false); }, 30000); // 설치 창에서 취소했으면 30초 뒤 다시 누를 수 있다
  }
  function suRenderHome(body, row, err) {
    body.append(el('h2', '', T('su.home.title2')), el('p', '', T('su.home.lead')), el('div', 'su-path', '~/.maru'));
    if (su.busy) { const w = el('div', 'su-auto'); w.setAttribute('role', 'status'); w.append(obGlyph('spin'), el('span', '', T('su.home.restart'))); body.append(w); }
    body.append(err());
    if (su.blocked) body.insertBefore(el('div', 'su-err', T('su.err.' + su.blocked)), row);
    row.append(obBtn(T('su.back'), 'ghost', () => suGo('account'), su.busy), obBtn(T('su.home.create'), 'primary', suCreateHome, su.busy || !!su.blocked));
  }
  async function suCreateHome() {
    if (su.busy || su.fake) return;
    su.busy = true; su.err = ''; renderSetup(false);
    let r = null; try { r = await window.maru.setupCreateHome(su.name, lang); } catch (e) { r = null; }
    if (r && r.ok) return; // 앱이 곧 다시 시작된다(홈이 생기면 첫 설정은 연결 단계부터 이어진다)
    su.busy = false;
    const reason = r && r.reason;
    su.err = reason === 'cancelled' ? '' : T(['exists', 'invalid', 'save', 'not-managed', 'home-symlink', 'home-owner', 'home-mode', 'payload-missing', 'prereq'].includes(reason) ? 'su.err.' + reason : reason === 'name' ? 'su.err.name' : 'su.err.other');
    renderSetup(false);
  }
  // 4단계: 바뀌는 내용(install.sh --dry-run)을 먼저 읽어 보이고, 「연결」을 눌러야 main 의 확인 창을 거쳐 적용한다
  async function suPreview() {
    if (su.fake) { su.pvState = 'ok'; su.preview = '== SessionEnd hook (~/.claude/settings.json)\n== theme (~/.claude/settings.json, only when empty)'; return; }
    su.pvState = 'busy'; su.preview = ''; renderSetup(false);
    let pv = null; try { pv = await window.maru.hooksPreview(); } catch (e) { pv = null; }
    if (pv && pv.ok) { su.pvState = 'ok'; su.preview = typeof pv.output === 'string' ? pv.output : ''; } else { su.pvState = 'fail'; su.preview = (pv && pv.output) || ''; }
    if (su.open && su.step === 'connect') renderSetup(false);
  }
  function suRenderConnect(body, row, err) {
    body.append(el('h2', '', T('su.conn.title')), el('p', '', T('su.conn.lead')));
    const det = el('details', 'su-det'); det.append(el('summary', '', T('su.conn.changes')));
    det.append(el('pre', 'out', su.pvState === 'busy' ? T('su.conn.previewing') : su.pvState === 'fail' ? T('su.conn.previewFail') + (su.preview ? '\n' + su.preview : '') : su.preview));
    body.append(det);
    const act = el('div', 'su-auto');
    if (su.conn === 'done') act.append(obGlyph('ok'), el('span', '', T('su.conn.done')));
    else if (su.busy) act.append(obGlyph('spin'), el('span', '', T('su.conn.working')));
    else if (su.pvState === 'fail') act.append(obBtn(T('su.conn.retry'), '', suPreview));
    else act.append(obBtn(T('su.conn.do'), '', suConnect, su.pvState !== 'ok'), qmButton(T('su.conn.tip')));
    body.append(act);
    if (su.conn === 'done') body.append(el('p', 'hint', T('su.conn.next')));
    body.append(err());
    row.append(obBtn(T('su.connect.later'), 'ghost', suLater, su.busy || su.conn === 'done'));
  }
  async function suConnect() {
    if (su.busy || su.fake || su.pvState !== 'ok') return;
    su.busy = true; su.err = ''; renderSetup(false);
    let r = null; try { r = await window.maru.hooksInstall(); } catch (e) { r = null; }
    su.busy = false;
    if (r && r.ok) { suUnfinished = false; su.conn = 'done'; renderSetup(false); setTimeout(suFinishToTip, 900); return; }
    if (r && ['expired', 'changed'].includes(r.reason)) { su.err = T('hooks.' + r.reason); suPreview(); return; }
    su.err = r && r.reason === 'cancelled' ? '' : T('hooks.resultFail') + (r && r.output ? '\n' + r.output : '');
    renderSetup(false);
  }
  async function suLater() {
    if (su.fake) return;
    try { await window.maru.setupConnectLater(); } catch (e) { /* 다음 실행에서 다시 보인다 */ }
    try { await window.maru.setupFinish(); } catch (e) { /* 무시 */ }
    suUnfinished = true; suClose(); // 연결을 미뤘으면 신뢰 질문 안내도 첫 만남 창도 자동으로 열지 않는다. 사용자 메뉴의 「설정 마무리」·「나를 소개하기」로 이어 간다
  }
  // 연결이 끝나면 덮개를 닫는다. 첫 세션이 열리고, 신뢰 질문 자리에 고정 툴팁을 띄운다. 답은 사용자가 한다
  async function suFinishToTip() {
    try { await window.maru.setupFinish(); } catch (e) { /* 무시 */ }
    suClose(); obArm();
  }

  // ---- 신뢰 질문 안내(.tip.pin): 앱은 대신 답하지 않는다. 훅 상태가 생기면(= 사용자가 답해 Claude Code 가 시작됐다) 첫 만남 창을 연다 ----
  const ob = { armed: false, tip: null, timer: 0, cfg: null };
  function obArm() { ob.armed = true; if (!ob.timer) ob.timer = setInterval(obTick, 1000); obTick(); }
  function obDisarm() { ob.armed = false; if (ob.timer) { clearInterval(ob.timer); ob.timer = 0; } obTipOff(); }
  function obTipOff() { if (ob.tip) { ob.tip.remove(); ob.tip = null; } }
  function obTipRect() { // 신뢰 질문이 뜨는 칸: 보이는 쪽(읽기 화면 또는 터미널)의 위쪽 가운데
    const host = (!$('read').hidden && $('read').offsetParent !== null ? $('read') : $('term-main')) || $('cols'); const q = host.getBoundingClientRect();
    const y = q.top + q.height * 0.4; const x = q.left + q.width / 2;
    return { left: x - 1, right: x + 1, top: y, bottom: y };
  }
  function obTick() {
    const w = wsList.find((x) => x.id === activeId);
    const v = Lib.trustTipView({ armed: ob.armed, hasWs: !!w, ux: w ? (w.ux || w.state) : null });
    if (v === 'answered') { obDisarm(); openMeet(); return; }
    if (v !== 'show' || modalOpen() || su.open) { obTipOff(); return; }
    const cfg = { rect: obTipRect(), dir: 'below', body: T('tip.trust'), pin: true };
    if (!ob.tip) ob.tip = tipShow(cfg); else { ob.tip.firstChild.textContent = cfg.body; tipMove(ob.tip, cfg); }
  }
  window.addEventListener('resize', () => { if (ob.tip) obTick(); });

  // ---- 첫 만남 창(8화면): 건너뛰기·나중에·마지막 「마루에게 보내기」. 답은 파일에 남기지 않는다 ----
  let meetMet = false; // meet:get 의 met(첫 만남 창으로 답을 보낸 적이 있다). refreshMeet 이 채운다
  const mt = { open: false, n: 1, ans: { other: {} }, cal: 'idle', notion: 'idle', g: 'idle', gBlocked: false, sending: false, err: '', dev: false, calTry: 0 };
  function openMeet() {
    if (mt.open || su.open || modalOpen()) return;
    obDisarm();
    Object.assign(mt, { open: true, n: 1, ans: { other: {} }, past: false, cal: 'idle', notion: 'idle', g: 'idle', gBlocked: false, sending: false, err: '', calTry: 0 });
    if (!mt.dev) window.maru.connectClaudeAiInfo().then((r) => { if (r && r.blocked === true) { mt.gBlocked = true; if (mt.open && mt.n === 7) renderMeet(null); } }).catch(() => {});
    openModal($('dlg-meet'), null, { closable: () => !mt.sending, close: meetLater });
    renderMeet('open');
  }
  function meetClose() { mt.open = false; closeModal($('dlg-meet')); }
  async function meetLater() { // 「나중에」·Esc: 이 창만 닫는다. 사용자 메뉴의 「나를 소개하기」로 다시 연다
    if (mt.sending) return;
    meetClose();
    if (mt.dev) return;
    try { await window.maru.meetDismiss(); } catch (e) { /* 무시 */ }
    startMeetShow = false; meetBannerSync(); startSync();
  }
  const meetGo = (n) => { mt.n = Math.max(1, Math.min(8, n)); mt.err = ''; renderMeet('go'); };
  function meetToggle(q, o) {
    const cur = mt.ans[q.id] || []; let a;
    if (cur.includes(o)) a = cur.filter((x) => x !== o); else a = q.multi ? cur.concat([o]) : [o];
    mt.ans[q.id] = a; renderMeet(o === 'other' && a.includes('other') ? 'other:' + q.id : 'opt:' + q.id + ':' + o);
  }
  function meetQuestion(body, q) {
    const h = el('h2', '', T('meet.q.' + q.id)); h.id = 'fm-title'; body.append(h);
    const grid = el('div', 'opts'); grid.setAttribute('role', q.multi ? 'group' : 'radiogroup'); grid.setAttribute('aria-labelledby', 'fm-title');
    for (const o of q.opts) {
      const sel = (mt.ans[q.id] || []).includes(o);
      if (o === 'other' && sel) {
        const d = el('div', 'opt oth on');
        const ck = el('span', 'ck', '✓'); ck.tabIndex = 0; ck.setAttribute('role', 'button'); ck.setAttribute('aria-label', T('meet.other.off'));
        ck.addEventListener('click', () => meetToggle(q, o)); ck.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); meetToggle(q, o); } });
        const inp = el('input'); inp.type = 'text'; inp.maxLength = Lib.MEET_OTHER_MAX; inp.placeholder = T('meet.other.ph'); inp.setAttribute('aria-label', T('meet.other.ph')); inp.dataset.k = 'other:' + q.id; inp.value = mt.ans.other[q.id] || '';
        inp.addEventListener('input', () => { mt.ans.other[q.id] = inp.value; });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); meetGo(mt.n + 1); } });
        d.append(ck, inp); grid.append(d);
      } else {
        const b = el('button', 'opt' + (sel ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(sel)); b.dataset.k = 'opt:' + q.id + ':' + o;
        if (sel) b.append(el('span', '', '✓'));
        b.append(el('span', '', T('meet.opt.' + q.id + '.' + o)));
        b.addEventListener('click', () => meetToggle(q, o)); grid.append(b);
      }
    }
    body.append(grid);
  }
  // 7번: 도구 연결(모두 나중에 할 수 있다). 캘린더는 앱의 기존 길(calendar:set → 읽기 → 설정 줄), Notion 은 claude mcp add, Gmail·Google 캘린더는 claude.ai 화면 열기
  function cnRow(name, hint) { const row = el('div', 'cnrow'); row.setAttribute('aria-live', 'polite'); const w = el('span', 'nmw'); w.append(el('span', '', name), el('span', 'hint', hint)); row.append(w); return row; }
  function meetCalRow() {
    const row = cnRow(T('meet.cal.name'), T('meet.cal.hint')); const rs = el('span', 'rs');
    if (mt.cal === 'ask') { rs.append(obGlyph('spin'), el('span', '', T('meet.cal.ask'))); row.append(rs); }
    else if (mt.cal === 'ok') { rs.append(obGlyph('ok'), el('span', '', T('meet.cal.ok'))); row.append(rs); }
    else if (mt.cal === 'fail') { row.append(obBtn(T('meet.cal.open'), 'sm', () => { if (!mt.dev) window.maru.openPane('calendars').catch(() => {}); }), el('span', 'bad', T('meet.cal.fail'))); }
    else row.append(obBtn(T('meet.cal.allow'), 'sm', calAllow, mt.sending));
    return row;
  }
  async function calAllow() {
    if (mt.dev) { mt.cal = 'ask'; renderMeet(null); setTimeout(() => { mt.cal = 'ok'; if (mt.open) renderMeet(null); }, 1200); return; }
    mt.cal = 'ask'; mt.calTry = 0; renderMeet(null);
    let r = null; try { r = await window.maru.setCalendar(true); } catch (e) { r = null; } // 켜고 한 번 읽는다: macOS 허용 창은 이때 뜨고, 누르는 것은 사용자다
    if (!(r && r.ok)) { mt.cal = 'fail'; if (mt.open) renderMeet(null); return; }
    await calRecheck();
  }
  async function calRecheck() {
    let s = null; try { s = await window.maru.getSettings(true); } catch (e) { s = null; }
    const st = Lib.calConnectState(s && Array.isArray(s.rows) ? s.rows.find((x) => x.id === 'cal') : null);
    if (st === 'ok') mt.cal = 'ok'; else if (st === 'fail' || st === 'off') mt.cal = 'fail';
    else if (++mt.calTry < 4) { setTimeout(() => { if (mt.open && mt.cal === 'ask') calRecheck(); }, 2000); return; } else mt.cal = 'fail'; // 아직 묻는 중이면 몇 번 더 본다
    if (mt.open && mt.n === 7) renderMeet(null);
  }
  function meetNotionRow() {
    const row = cnRow(T('meet.notion.name'), T('meet.notion.hint')); const rs = el('span', 'rs');
    if (mt.notion === 'work') { rs.append(obGlyph('spin'), el('span', '', T('meet.notion.working'))); row.append(rs); }
    else if (mt.notion === 'ok') { rs.append(obGlyph('ok'), el('span', '', T('meet.notion.ok'))); row.append(rs, el('span', 'cn-note', T('meet.notion.okNote'))); }
    else { row.append(obBtn(T(mt.notion === 'fail' ? 'meet.notion.retry' : 'meet.notion.add'), 'sm', notionAdd)); if (mt.notion === 'fail') row.append(el('span', 'bad', T('meet.notion.fail'))); }
    return row;
  }
  async function notionAdd() {
    if (mt.notion === 'work') return;
    mt.notion = 'work'; renderMeet(null);
    let r = null; if (mt.dev) { await new Promise((res) => setTimeout(res, 800)); r = { ok: true }; } else { try { r = await window.maru.connectNotion(); } catch (e) { r = null; } }
    mt.notion = r && r.ok ? 'ok' : 'fail'; if (mt.open && mt.n === 7) renderMeet(null);
  }
  function meetGoogleRow() {
    const row = cnRow(T('meet.g.name'), T('meet.g.hint'));
    const open = async () => { let r = { ok: true }; if (!mt.dev) { try { r = await window.maru.connectClaudeAiOpen(); } catch (e) { r = null; } } if (r && r.ok) { mt.g = 'open'; renderMeet(null); } };
    if (mt.gBlocked) row.append(obBtn(T('meet.g.open'), 'sm', open, true), el('span', 'cn-mute', T('meet.g.key')));
    else if (mt.g === 'open') {
      const rs = el('span', 'rs'); const again = el('button', 'txtb', T('meet.g.again')); again.type = 'button'; again.addEventListener('click', open);
      rs.append(el('span', '', T('meet.g.opened')), again); row.append(rs);
      const note = el('span', 'cn-note'); note.append(...T('meet.g.note').split('/mcp').flatMap((p, i, a) => (i < a.length - 1 ? [p, Object.assign(el('code'), { textContent: '/mcp' })] : [p]))); row.append(note); // /mcp 는 고정폭으로 보인다
    } else row.append(obBtn(T('meet.g.open'), 'sm', open));
    return row;
  }
  function meetSummary(body) {
    const h = el('h2', '', T('meet.s8.title')); h.id = 'fm-title'; body.append(h);
    for (const r of Lib.meetSummaryRows(mt.ans, T)) {
      const row = el('div', 'sm-row'); const tx = el('div', 'tx');
      tx.append(el('div', 'q', r.q), el('div', 'a' + (r.text ? '' : ' skip'), r.text || T('meet.s8.skipped')));
      row.append(tx, obBtn(T('meet.s8.fix'), 'sm', () => meetGo(r.n))); body.append(row);
    }
    // 지난 대화 읽기: 기본은 꺼짐. 켜야만(사용자가 직접 동의) 프롬프트에 동의 줄이 들어가고 스킬이 읽는다
    const pl = el('label', 'fm-past'); const pc = el('input'); pc.type = 'checkbox'; pc.checked = mt.past === true; pc.disabled = mt.sending; pc.dataset.k = 'past';
    pc.addEventListener('change', () => { mt.past = pc.checked; renderMeet('past'); });
    const pt = el('span', 'tx'); pt.append(el('span', 'q', T('meet.s8.past')), el('span', 'hint', T('meet.s8.pastHint')));
    pl.append(pc, pt); body.append(pl);
    const has = Lib.meetCanSend(mt.ans, mt.past);
    if (!has) body.append(el('div', 'hint', T('meet.s8.none')));
    if (mt.err) { const e = el('div', 'su-err', mt.err); e.setAttribute('role', 'alert'); body.append(e); }
    const act = el('div', 'btn-row');
    if (mt.sending) act.append(obGlyph('spin'), el('span', 'hint', T('meet.s8.sending')));
    act.append(obBtn(T('meet.s8.send'), 'primary', meetSend, !has || mt.sending)); body.append(act);
  }
  // 「마루에게 보내기」: 답 묶음을 한 프롬프트로 평소의 보내기 길(read:send)로 바로 보낸다. 사용자가 이 단추를 눌렀다. 보낸 직후 환영 화면을 띄운다
  async function meetSend() {
    if (mt.sending || !Lib.meetCanSend(mt.ans, mt.past)) return;
    mt.sending = true; mt.err = ''; renderMeet(null);
    let ok = false;
    if (mt.dev) ok = true;
    else {
      const text = Lib.meetPrompt(mt.ans, T, profile ? profile.name : '', mt.past === true);
      const w = wsList.find((x) => x.id === activeId);
      if (!w || w.sub !== true) mt.err = T('meet.note.not-maru');
      else { let r = null; try { r = await window.maru.readSend(activeId, text); } catch (e) { r = null; } ok = !!(r && r.ok === true); if (!ok) mt.err = T('meet.s8.err'); }
    }
    mt.sending = false;
    if (!ok) { renderMeet(null); return; }
    if (!mt.dev) {
      try { await window.maru.meetDone(); } catch (e) { /* 무시 */ }
      const job = (Lib.meetCleanAnswers(mt.ans).job || [])[0]; if (job && Lib.ROLE_IDS.includes(job)) roleSet({ role: job });
      meetMet = true; refreshMeet();
    }
    const bd = $('dlg-meet'); bd.style.transition = 'opacity 120ms'; bd.style.opacity = '0';
    setTimeout(() => { meetClose(); bd.style.opacity = ''; bd.style.transition = ''; meetWelcome(); }, 120);
  }
  function meetWelcome() { // 환영 화면: 이름 창을 환영 단계로 연다(팡파레·색종이·달리는 강아지는 showWelcome 이 낸다)
    const name = profile && profile.name; if (!name) return;
    openNameDialog(mt.past === true ? 'meet-past' : 'meet'); showWelcome(name);
  }
  function renderMeet(focusKey) {
    const bd = $('dlg-meet'); const n = mt.n; const total = 8;
    const d = el('div', 'dialog fm'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'fm-title');
    const head = el('div', 'fm-head'); const later = el('button', 'txtb', T('meet.later')); later.type = 'button'; later.disabled = mt.sending; later.addEventListener('click', meetLater);
    head.append(el('span', '', T('meet.title')), el('span', '', T('meet.step', { n, total })), el('span', 'sp'), later);
    const pg = el('div', 'pg'); pg.setAttribute('aria-hidden', 'true'); for (let i = 1; i <= total; i++) pg.append(el('i', i < n ? 'past' : i === n ? 'cur' : ''));
    const body = el('div', 'fm-body' + (focusKey === 'go' || focusKey === 'open' ? ' swap' : '')); const foot = el('div', 'fm-foot');
    const q = Lib.MEET_QUESTIONS.find((x) => x.n === n);
    if (n === 1) {
      const h = el('h2', '', T('meet.s1.title')); h.id = 'fm-title'; body.append(h, el('p', 'dlg-body', T('meet.s1.body')));
      const r = el('div', 'btn-row'); r.append(obBtn(T('meet.go'), 'primary', () => meetGo(2))); body.append(r);
    } else if (q) meetQuestion(body, q);
    else if (n === 7) {
      const h = el('h2', '', T('meet.s7.title')); h.id = 'fm-title'; body.append(h, el('p', 'dlg-body', T('meet.s7.body')), meetCalRow(), meetNotionRow(), meetGoogleRow());
    } else meetSummary(body);
    if (n >= 2 && n <= 7) {
      const skip = el('button', 'txtb', T('meet.skip')); skip.type = 'button'; skip.addEventListener('click', () => { if (q) mt.ans[q.id] = []; meetGo(n + 1); });
      foot.append(skip, el('span', 'sp'), obBtn(T('meet.prev'), '', () => meetGo(n - 1)), obBtn(T('meet.next'), 'primary', () => meetGo(n + 1)));
    }
    d.append(head, pg, body); if (foot.childNodes.length) d.append(foot);
    bd.replaceChildren(d);
    let f = null;
    if (focusKey && focusKey !== 'go' && focusKey !== 'open') f = bd.querySelector('[data-k="' + focusKey + '"]');
    if (!f && (focusKey === 'go' || focusKey === 'open')) f = bd.querySelector('.fm-body .opt, .fm-body .btn.primary, .fm-foot .btn.primary');
    if (f) { f.focus(); if (f.tagName === 'INPUT') f.setSelectionRange(f.value.length, f.value.length); }
  }

  // 언어를 바꾸면(relabel) 열려 있는 덮개·첫 만남 창·말풍선을 새 언어로 다시 그린다
  function onboardRelabel() {
    if (su.open) renderSetup(false);
    if (mt.open) renderMeet(null);
    if (ob.tip) obTick();
  }
  // 시험 전용(MARU_APP_UI=onboard, MARU_APP_ONBOARD=<값>): 저장·전송·설치 없이 새 흐름의 한 화면만 연다
  //  1~8: 첫 만남 창(예시 답이 채워진다), welcome: 환영, tip: 신뢰 질문 말풍선, lang·account·account-spin·account-fail·home·connect: 설정 덮개
  function onboardDev(which) {
    const sample = { work: ['hands'], job: ['dev'], task: ['research', 'code'], len: ['short'], never: [], other: {} };
    if (/^[1-8]$/.test(which)) { mt.dev = true; openMeet(); mt.ans = sample; meetGo(parseInt(which, 10)); return; }
    if (which === 'welcome') { profile = profile || { name: '하나', lang }; mt.dev = true; meetWelcome(); return; }
    if (which === 'tip') { ob.armed = true; if (!profile) profile = { name: '하나', lang }; tipShow({ rect: obTipRect(), dir: 'below', body: T('tip.trust'), pin: true }); return; }
    const m = /^(lang|account|account-spin|account-fail|home|connect)$/.exec(which);
    if (!m) return;
    const step = m[1].startsWith('account') ? 'account' : m[1];
    suOpen(step, true, null); su.devStatic = true;
    if (step === 'account') {
      su.claude = which === 'account' ? 'ok' : 'missing'; su.auth = 'need'; su.ready = true;
      if (which === 'account-spin') su.run = 'install';
      if (which === 'account-fail') { su.fail = 'install'; su.failOut = 'curl: (6) Could not resolve host'; su.term = true; }
      renderSetup(false);
    }
  }
