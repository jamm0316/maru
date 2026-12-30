'use strict';
// @MX:NOTE 렌더러 화면 전체: 작업 공간, 터미널, 읽기 화면, 패널을 그린다
// @MX:SPEC docs/specs/reading-view.md
  // 터미널 글꼴: 영문 고정폭 유지, 한글 글리프만 명조 계열로 대체(시스템 설치 글꼴만)
  // @MX:ANCHOR [ui-term-font] 터미널 글꼴 목록
  // @MX:SPEC docs/specs/ui-theme.md
  const TERM_FONT ="MaruHangul, 'SF Mono', Menlo, monospace";
  const $ = (id) => document.getElementById(id);
  // @MX:ANCHOR [ui-el-helper] 글을 textContent 로 넣는 요소 생성기
  // @MX:SPEC docs/specs/ui-theme.md
  // @MX:WARN 여기서 글을 HTML 문자열로 넣는 방식으로 바꾸지 않는다
  // @MX:REASON 바꾸면 대화 기록과 에이전트 글이 HTML 로 해석된다(R9)
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  // 화면에서 난 오류를 앱 기록에 남긴다(diag R2). 거르고 되풀이를 막는 일은 main 이 한다
  const diagSend = (kind, e, msg, at) => { try { const o = e && typeof e === 'object' ? e : { message: msg || String(e) }; window.maru.diagErr({ kind, name: o.name, message: o.message, code: o.code, stack: o.stack || at || '' }); } catch (x) { /* 기록 실패는 무시 */ } };
  window.addEventListener('error', (ev) => { if (ev.message) diagSend('page', ev.error, ev.message, '    at ' + ev.filename + ':' + ev.lineno + ':' + ev.colno); });
  window.addEventListener('unhandledrejection', (ev) => diagSend('page-promise', ev.reason));
  const Lib = window.MaruLib;
  const I18N = window.MaruI18n;

  // ---- 언어·프로필 상태 ----
  let lang = 'ko';
  let profile = null;
  let version = '';
  // @MX:ANCHOR [ui-render-t] 렌더러 쪽 문구 함수
  // @MX:SPEC docs/specs/ui-theme.md
  const PLATFORM = Lib.platformOfUA(navigator.platform || navigator.userAgent); // 운영체제(platform R6): ⌘ 표시·단축키를 맞춘다
  const T = (key, params) => Lib.modText(I18N.t(lang, key, params), PLATFORM); // 맥이 아니면 ⌘ 를 Ctrl+ 로

  // ---- 모달 관리: 열려 있는 동안 .app 은 inert(키 입력·포커스 불가), 터미널 stdin 도 막는다 ----
  const modals = []; // [{ el, prev, closable(), close() }]
  const modalOpen = () => modals.length > 0;
  function syncModalState() {
    $('app').inert = modals.length > 0 || su.open;
    $('setup').inert = modals.length > 0;
    for (const e of terms.values()) e.term.options.disableStdin = modals.length > 0;
    modals.forEach((m, i) => { m.el.inert = i !== modals.length - 1; });
  }
  function openModal(backdrop, focusEl, opts) {
    closeMenu(false); closeUpdate(false); closeWsMenu(false);
    const m = { el: backdrop, prev: document.activeElement, closable: () => true, close: () => closeModal(backdrop), ...opts };
    modals.push(m);
    backdrop.hidden = false;
    syncModalState();
    if (focusEl) focusEl.focus();
    return m;
  }
  function closeModal(backdrop) {
    const i = modals.findIndex((m) => m.el === backdrop);
    if (i < 0) return;
    const [m] = modals.splice(i, 1);
    if (backdrop.id === 'dlg-name') stopWelcomeFx();
    backdrop.hidden = true;
    backdrop.inert = false;
    syncModalState();
    if (m.prev && document.contains(m.prev) && !m.prev.closest('[inert]')) m.prev.focus(); else focusTerm();
  }
  function focusTerm() {
    if (modalOpen() || wsEdit) return; // 이름을 고치는 동안에는 터미널이 포커스를 가져가지 않는다(가져가면 입력칸이 포커스를 잃어 확정돼 버린다)
    if (detailOpen) { (detailMode === 'inbox' ? $('id-title') : detailMode === 'memory' ? $('mv-title') : detailMode === 'day' ? $('dv-title') : detailMode === 'schedule' ? $('sd-title') : detailMode === 'pj' ? $('pjx-h') || $('pjx') : $('pd-title')).focus(); return; } // 상세가 터미널 자리를 차지하는 동안은 상세에 포커스를 둔다
    if (readTermFolded) { if (readEndedFlag()) { if (!readEndedNew.disabled) readEndedNew.focus(); return; } readTa.focus(); return; } // 끝난 상태에서는 입력창이 숨어 있다: "새 세션 시작" 단추에 포커스를 준다 // 읽기 화면에서 터미널이 띠로 접혀 있으면 xterm 입력칸이 보이지 않는다: 입력창이 키 입력을 받는다
    const e = terms.get(activeId); if (e && e.opened) e.term.focus();
  }
  // Tab 순환(모달 안에서만)
  function trapTab(e) {
    const top = modals[modals.length - 1];
    if (!top) return;
    const f = [...top.el.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"]), pre[tabindex]')].filter((n) => !n.disabled && !n.hidden && n.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !top.el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !top.el.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }

  // ---- 터미널: 작업 공간마다 xterm 하나를 살려 두고 활성만 보인다 ----
  // WebGL 은 활성 터미널에만 붙이고, 숨길 때 dispose 한다(컨텍스트 수 제한 회피). 비활성 터미널은 DOM 렌더러 없이도 버퍼만 유지한다.
  let memView = null; // 기억 보기(memview.js). 가운데 영역을 차지하는 세 번째 상세
  let detailMode = 'project'; // 'project' | 'inbox' | 'memory' | 'day' | 'schedule' | 'pj'(프로젝트 화면): 가운데 상세가 무엇인지(모두 detailOpen 으로 터미널을 가린다)
  let detailOpen = false; let detailKey = null; let detail = null; let detailSig = ''; let detailSeq = 0; // 프로젝트 상세(아래 '프로젝트' 절). 열려 있으면 터미널은 숨기기만 한다
  const terms = new Map(); // id -> { id, term, fit, host, gl, opened, started, starting }
  let activeId = null; let stepReady = true; let foldBusy = false;
  let arrowEpoch = 0; // 클릭·끌어 놓기가 있으면 올린다: 추천 넣기·파일 놓기처럼 키 입력을 거치지 않고 입력란이 바뀔 수 있어, 그 뒤에는 화살표로 바꾸지 않는다
  for (const ev of ['mousedown', 'drop']) document.addEventListener(ev, () => { arrowEpoch++; }, true);
  let wsList = []; let doneList = []; // doneList: 완료한 하위 세션(띠 아래 「완료」 묶음). wsList 에는 넣지 않는다
  // 터미널 색은 style.css 의 :root 변수에서 읽는다(색 값을 여기에 따로 두지 않는다)
  // @MX:ANCHOR [ui-css-var] :root 변수를 읽는 도우미
  // @MX:SPEC docs/specs/ui-theme.md
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  // @MX:ANCHOR [ui-term-theme] xterm 색 테마를 만든다
  // @MX:SPEC docs/specs/ui-theme.md
  function termTheme() {
    const bg = cssVar('--panel');
    return { background: bg, foreground: cssVar('--ink'), cursor: cssVar('--accent2'), cursorAccent: bg, selectionBackground: cssVar('--term-sel') };
  }
  // @MX:ANCHOR [ui-theme-apply] 화면 모드('dark'|'light'|'system')를 <html data-theme> 에 적용한다
  // @MX:SPEC docs/specs/ui-theme.md
  const THEME_KEY = 'maru.theme.v1';
  const themeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function themeMode() { let v = 'system'; try { v = localStorage.getItem(THEME_KEY) || 'system'; } catch (x) { v = 'system'; } return v === 'dark' || v === 'light' ? v : 'system'; }
  function themeResolve(mode) { return mode === 'dark' || mode === 'light' ? mode : (themeMq && themeMq.matches ? 'light' : 'dark'); }
  function applyTheme(mode, persist) {
    const r = themeResolve(mode);
    document.documentElement.setAttribute('data-theme', r);
    if (persist) { try { localStorage.setItem(THEME_KEY, mode === 'dark' || mode === 'light' ? mode : 'system'); } catch (x) { /* 저장 실패는 이번 실행만 */ } }
    for (const e of terms.values()) e.term.options.theme = termTheme();
    try { window.maru.setWinTheme(r); } catch (x) { /* 창 바탕색은 부가 */ }
    return r;
  }
  if (themeMq && themeMq.addEventListener) themeMq.addEventListener('change', () => { if (themeMode() === 'system' && !themeDev) applyTheme('system', false); });
  let themeDev = null;
  // @MX:ANCHOR [ui-term-create] 글자 크기 14 와 테마를 넣어 터미널을 만든다
  // @MX:SPEC docs/specs/ui-theme.md
  function createTerm(id) {
    const host = el('div', 'term-host'); host.hidden = true; $('terminal').append(host);
    const term = new window.Terminal({
      fontFamily: TERM_FONT, fontSize: 14, lineHeight: 1.25,
      cursorBlink: true, allowProposedApi: false, scrollback: 5000,
      theme: termTheme(),
    });
    const fit = new window.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.options.disableStdin = modalOpen();
    // 한글처럼 조합 중인 글자가 있을 때 Shift+Enter 를 누르면 줄바꿈이 조합 글자보다 먼저 나가 순서가 뒤집힌다.
    // 조합 중이면 줄바꿈을 미뤄 두었다가, 조합이 끝나 글자가 pty 로 나간 직후에 보낸다(글자가 안 오면 짧은 대기 뒤에 보낸다).
    // endedAt: 조합이 끝났지만 그 글자가 아직 pty 로 나가지 않은 동안의 시각(xterm 은 조합 글자를 한 박자 늦게 보낸다). 글자가 나가면 0.
    let composing = false; let pendNl = null; let pendTimer = null; let nlAt = 0; let endedAt = 0;
    const justEnded = () => endedAt !== 0 && Date.now() - endedAt < 200;
    const flushNl = () => { if (pendNl === null) return; const s = pendNl; pendNl = null; clearTimeout(pendTimer); nlAt = Date.now(); if (!modalOpen()) window.maru.ptyWrite(id, s); };
    // imeBusy: xterm 이 숨은 입력칸 값을 읽으려고 걸어 둔 타이머(setTimeout 0)가 아직 돌지 않았다. 그 타이머보다 먼저 건 타이머 안에서 다시 타이머를 걸면 xterm 것이 돈 뒤에 풀린다(시간에 기대지 않는다)
    let imeBusy = false; let imeSeq = 0;
    const imeSettle = () => { const n = ++imeSeq; imeBusy = true; setTimeout(() => setTimeout(() => { if (imeSeq === n) imeBusy = false; }, 0), 0); };
    host.addEventListener('compositionstart', () => { composing = true; endedAt = 0; }, true);
    host.addEventListener('compositionend', () => { composing = false; endedAt = Date.now(); imeSettle(); if (pendNl !== null) { clearTimeout(pendTimer); pendTimer = setTimeout(flushNl, 60); } }, true);
    let navAt = 0; let navDrawn = true; // Cmd+↑/↓ 로 ↑/↓ 를 보낸 시각, 그 뒤 화면이 다시 그려졌는지
    term.onWriteParsed(() => { navDrawn = true; });
    let arrowSt = null; let arrowAt = 0; // 화살표 바꾸기 상태(직전에 친 글자, 방금 바꾼 것), 그 상태를 만든 때의 arrowEpoch
    term.attachCustomKeyEventHandler((e) => {
      if (modalOpen()) return false;
      // 숨은 입력칸에 쌓인 입력기 글자를 비운다(쌓여 있으면 xterm 이 이미 보낸 글을 통째로 다시 보낼 수 있다). xterm 이 입력칸 값을 읽기 전인 이 자리에서 해야 한다
      if (term.textarea && term.textarea.value !== '' && Lib.imeCanReset({ type: e.type, composing, isComposing: e.isComposing, settling: imeBusy, pending: pendNl !== null })) term.textarea.value = '';
      if (e.type === 'keydown' && e.keyCode === 229 && !composing && !e.isComposing) imeSettle(); // 조합 없이 바로 들어오는 글자: xterm 이 이 키 뒤에 입력칸을 읽는다
      if (e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey || (e.key.length !== 1 && e.key !== 'Backspace' && e.key !== 'Shift'))) arrowSt = null; // 커서를 옮기거나 지우는 키 뒤에는 화살표로 바꾸지 않는다(직전 글자가 더는 커서 앞에 없을 수 있다)
      if (Lib.isShiftEnter(e)) {
        if (composing || e.isComposing || e.keyCode === 229 || pendNl !== null || justEnded()) {
          if (e.type === 'keydown' && pendNl === null && !e.repeat) { pendNl = '\x1b\r'; pendTimer = setTimeout(flushNl, composing ? 300 : 60); }
          // 조합이 이미 끝난 뒤의 일반 Enter 는 기본 동작(입력란에 줄바꿈 삽입)을 막는다. 아직 조합 중이면 막지 않는다: 입력기가 조합을 확정해야 글자가 나온다
          if (!composing && !e.isComposing && e.keyCode !== 229) e.preventDefault();
          return false;
        }
        if (e.type === 'keydown' && Date.now() - nlAt < 50) { e.preventDefault(); return false; } // 확정 직후 같은 키가 한 번 더 오는 입력기: 줄바꿈 두 번 방지
      }
      const alt = term.buffer.active.type === 'alternate'; // vim 등 alternate screen 에서는 Cmd+←/→ 를 그대로 둔다. 단 Claude Code(fullscreen 렌더러도 alternate screen)는 예외
      if (e.type === 'keydown' && e.key === 'Escape' && e.isTrusted && !e.isComposing && e.keyCode !== 229 && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.repeat) window.maru.ptyEsc(id); // 중단 감지용 알림만(키는 그대로 pty 로 간다)
      const cc = !!(wsList.find((x) => x.id === id) || {}).cc;
      if (Lib.isStepKey(e) || Lib.isFoldKey(e)) return false; // Cmd+Shift+↑/↓ 는 전역 핸들러가 처리한다(터미널로 보내지 않는다)
      if (Lib.isBufNavKey(e, alt, cc)) { // Cmd+↑/↓: 입력란 전체의 맨 앞/끝. keypress·keyup 도 같이 삼킨다
        if (e.type === 'keydown') {
          e.preventDefault();
          if (e.repeat) return false;
          const up = e.key === 'ArrowUp'; let rows = 0;
          // 방금 보낸 이동이 화면에 반영되기 전에는 줄 수를 다시 세지 않는다(낡은 화면으로 세면 ↑ 가 남아 이전 입력 이력으로 넘어간다)
          const settled = navAt === 0 || (navDrawn && Date.now() - navAt >= 150);
          if (cc && settled) { // Claude Code 화면에서만 줄 수를 센다(셸은 줄 안에서만 움직인다)
            const b = term.buffer.active; const lines = [];
            for (let i = 0; i < term.rows; i++) { const ln = b.getLine(b.baseY + i); lines.push(ln ? ln.translateToString(true) : ''); }
            rows = Lib.promptEdgeRows(lines, b.cursorY, up);
          }
          if (rows > 0) { navAt = Date.now(); navDrawn = false; }
          window.maru.ptyWrite(id, Lib.bufNavSeq(up, rows, !!(term.modes && term.modes.applicationCursorKeysMode)));
        }
        return false;
      }
      const seq = Lib.keyToSeq(e, alt, cc);
      if (seq === null) return !(Lib.isNewlineKey(e) || Lib.isLineNavKey(e, alt, cc)); // Shift+Enter 의 keypress 가 Enter(전송)로 새지 않게, Cmd+←/→ 의 keypress·keyup 도 같이 삼킨다
      if (e.type === 'keydown') { e.preventDefault(); window.maru.ptyWrite(id, seq); }
      return false;
    });
    term.onData((d) => {
      const send = (s) => { if (s && !modalOpen()) window.maru.ptyWrite(id, s); };
      if (pendNl !== null && !composing) {
        // 조합에서 나온 글자면 글자 → 줄바꿈 순서로(입력란에 끼어든 줄바꿈 문자는 뗀다). 조합과 무관한 입력이면 미뤄 둔 줄바꿈을 먼저 보낸다
        if (justEnded()) { endedAt = 0; send(d.replace(/[\r\n]+$/, '')); flushNl(); } else { flushNl(); send(d); }
        return;
      }
      if (!composing) endedAt = 0;
      // Claude Code 입력란에서 직접 친 -> <- <-> 를 화살표로 바꾼다(붙여넣기·조합 글자는 한 글자가 아니라 그대로 간다)
      if ((wsList.find((x) => x.id === id) || {}).cc && !composing) { if (arrowAt !== arrowEpoch) { arrowSt = null; arrowAt = arrowEpoch; } const a = Lib.arrowInput(arrowSt, d); arrowSt = a.st; send(a.out); return; }
      arrowSt = null;
      send(d);
    });
    const e = { id, term, fit, host, gl: null, opened: false, started: false, starting: false, failed: false, noted: false };
    terms.set(id, e);
    return e;
  }
  function disposeTerm(e) {
    if (e.gl) { try { e.gl.dispose(); } catch (x) { /* 무시 */ } e.gl = null; }
    try { e.term.dispose(); } catch (x) { /* 무시 */ }
    e.host.remove(); terms.delete(e.id);
  }
  // 한글 글꼴이 로드된 뒤 다시 적용해 글자 아틀라스를 새로 만든다
  if (document.fonts && document.fonts.load) document.fonts.load('14px MaruHangul', '가').then(() => { for (const e of terms.values()) { e.term.options.fontFamily = TERM_FONT + ' '; e.term.options.fontFamily = TERM_FONT; } }).catch(() => {});

  let colDragging = false; let dragFitTimer = null; // 패널 너비를 끄는 동안에는 pty 크기 맞춤을 120ms 에 한 번으로 묶는다(놓을 때 반드시 한 번 더 맞춘다)
  function doFit() {
    if (colDragging) { if (!dragFitTimer) dragFitTimer = setTimeout(() => { dragFitTimer = null; if (colDragging) doFitNow(); }, 120); return; }
    doFitNow();
  }
  function doFitNow() {
    const e = terms.get(activeId);
    if (detailOpen || !e || !e.opened || e.host.hidden || readTermFolded) return; // 상세가 터미널을 가리는 동안과 읽기 화면에서 띠로 접힌 동안은 맞추지 않는다(크기 0 으로 pty 를 줄이지 않게)
    try { e.fit.fit(); window.maru.ptyResize(e.id, e.term.cols, e.term.rows); } catch (x) { /* 레이아웃 전 */ }
  }
  // 활성 터미널만 보이고(나머지는 숨김, WebGL 해제), 보일 때 맞춤·재그리기. 처음 보일 때 open(숨겨진 채로 열면 글자 크기를 못 잼).
  function showActive(focus) {
    if (detailOpen) return; // 상세가 열려 있으면 터미널을 그리지 않는다(닫을 때 closeDetail 이 다시 부른다)
    for (const e of terms.values()) {
      if (e.id === activeId) continue;
      e.host.hidden = true;
      if (e.gl) { try { e.gl.dispose(); } catch (x) { /* 무시 */ } e.gl = null; }
    }
    const e = terms.get(activeId);
    if (!e) return;
    e.host.hidden = false;
    if (!e.opened) { e.term.open(e.host); e.opened = true; }
    if (!e.gl) {
      try {
        const gl = new window.WebglAddon.WebglAddon();
        gl.onContextLoss(() => { try { gl.dispose(); } catch (x) { /* 무시 */ } if (e.gl === gl) e.gl = null; });
        e.term.loadAddon(gl); e.gl = gl;
      } catch (x) { /* WebGL 불가 시 DOM 렌더러 */ }
    }
    doFit();
    try { e.term.refresh(0, e.term.rows - 1); } catch (x) { /* 무시 */ }
    if (focus) focusTerm();
  }
  async function startTerm(e) {
    if (e.started || e.starting) return;
    e.starting = true;
    let ok = false;
    try { ok = !!(await window.maru.ptyStart(e.id, e.term.cols, e.term.rows)); } catch (x) { ok = false; }
    e.starting = false; e.started = ok; e.failed = !ok;
    if (!ok && terms.has(e.id)) e.term.write('\r\n\x1b[38;5;208m' + T('term.fail') + '\x1b[0m\r\n');
    if (ok && e.id === activeId) focusTerm();
  }
  // 활성 작업 공간만 시작한다(복원된 나머지는 처음 열 때). 사용 불가(폴더 없음)는 시작하지 않고 한 번 알린다.
  function ensureStarted(e) {
    if (!e || e.started || e.starting || e.failed) return;
    if (su.open && !su.fake) return; // 첫 설정 덮개가 열려 있는 동안은 첫 세션을 열지 않는다(연결을 마친 뒤 열려야 Claude Code 첫 화면의 테마 고르기가 없다). suClose 가 다시 부른다
    const w = wsList.find((x) => x.id === e.id);
    if (!w) return;
    if (w.state === 'unavailable') {
      if (!e.noted) { e.noted = true; e.term.write('\r\n\x1b[38;5;208m' + T('term.unavailable') + '\x1b[0m\r\n'); }
      return;
    }
    e.noted = false;
    startTerm(e);
  }
  window.maru.onPtyData((id, d) => { const e = terms.get(id); if (e) e.term.write(d); });
  // 첫 메시지 길: main 이 요청하면 앞서 받은 출력이 모두 해석된 뒤(write 의 콜백) 보이는 화면을 읽어 돌려준다. 판정은 main 이 한다
  function termScreenLines(term) { // 터미널에 보이는 화면의 줄들(끝 공백 없음). 첫 메시지 길(onReadSnapReq)과 읽기 화면의 터미널 미리보기가 같이 쓴다
    const b = term.buffer.active; const lines = [];
    for (let i = 0; i < term.rows; i++) { const ln = b.getLine(b.baseY + i); lines.push(ln ? ln.translateToString(true) : ''); }
    return lines;
  }
  function termSnapNow(term) { // 화면 사진({ lines, plain, cursorX, cursorY, rows, cols }). 첫 메시지 길(onReadSnapReq)과 읽기 화면의 추천 글 읽기(readGhostTick)가 같이 쓴다. 예외는 부른 쪽이 잡는다
    const b = term.buffer.active; const lines = termScreenLines(term); const plain = []; let cell;
    for (let i = 0; i < term.rows; i++) {
      const ln = b.getLine(b.baseY + i); const s = lines[i];
      if (!ln || Math.abs(i - b.cursorY) > 40) { plain.push(s); continue; } // 커서 줄 위아래 40줄만 칸마다 본다. 나머지는 lines 와 같은 글
      // plain: 흐린 글자(SGR 2) 칸을 공백으로 바꾼 같은 줄. 넓은 글자는 뒤 칸(폭 0)을 건너뛴다. 줄 끝 공백은 지운다
      let out = '';
      for (let x = 0; x < ln.length; x++) {
        cell = ln.getCell(x, cell); if (!cell) break;
        const w = cell.getWidth(); if (w === 0) continue;
        out += cell.isDim() ? ' '.repeat(w) : (cell.getChars() || ' ');
      }
      plain.push(out.replace(/ +$/, ''));
    }
    return { lines, plain, cursorX: b.cursorX, cursorY: b.cursorY, rows: term.rows, cols: term.cols };
  }
  window.maru.onReadSnapReq((id, nonce) => {
    const e = terms.get(id);
    if (!e || !e.term) { window.maru.readSnap(id, nonce, { lines: [], plain: [], cursorX: 0, cursorY: 0, rows: 0, cols: 0 }); return; }
    const term = e.term;
    term.write('', () => {
      try { window.maru.readSnap(id, nonce, termSnapNow(term)); } catch (x) { window.maru.readSnap(id, nonce, null); }
    });
  });
  window.maru.onPtyExit((id, code) => {
    const e = terms.get(id);
    if (e) e.term.write('\r\n\x1b[38;5;208m' + T(code === 127 ? 'term.noclaude' : 'term.exit', { code }) + '\x1b[0m\r\n');
  });
  window.maru.onPtyRestart(async (id) => {
    const e = terms.get(id);
    if (!e) return;
    e.term.reset(); e.failed = false; e.noted = false;
    try { e.started = !!(await window.maru.ptyRestart(id, e.term.cols, e.term.rows)); } catch (x) { e.started = false; }
    e.failed = !e.started;
    if (!e.started) { try { await window.maru.ptyStart(id, e.term.cols, e.term.rows); } catch (x) { /* 무시 */ } } // main 이 다시 시작을 거절했다(살아 있는 세션이면 다시 그리게 한다. 끝난 pty 는 아무것도 하지 않는다)
    if (e.started && id === activeId) focusTerm();
  });
  new ResizeObserver(doFit).observe($('terminal'));
  window.addEventListener('resize', doFit);

  // ---- 좌우 패널 너비 조절(손잡이) ----
  // colsUser: 사용자가 정한 너비({left,right}) 또는 null(= 기본 CSS 그대로). 창이 줄면 화면에 적용하는 값만 줄이고 이 값은 유지한다.
  let colsUser = null; let colsStore = false;
  // 새 배치(app-shell R19)에는 패널 너비 손잡이가 없다. 아래 옛 손잡이 코드는 화면에 없는 요소로 돌아가며 값은 기본값이다(읽기 화면 폭 계산이 colsApplied 를 쓴다)
  const colsEl = $('cols'); const colHandles = { left: document.createElement('div'), right: document.createElement('div') };
  const colsApplied = () => (colsUser ? Lib.clampPanelWidths(colsUser, window.innerWidth) : { ...Lib.PANEL_DEFAULT });
  // 손잡이는 position:fixed 로 열 사이 간격 가운데에 놓는다(.cols 를 기준 상자로 만들면 그 안의 절대 배치 요소 위치가 달라진다)
  const colSideEls = { left: $('rail'), right: $('wg-src') };
  function placeColHandles() {
    const c = colsEl.getBoundingClientRect(); const l = colSideEls.left.getBoundingClientRect(); const r = colSideEls.right.getBoundingClientRect();
    for (const [side, x] of [['left', l.right + 4], ['right', r.left - 12]]) {
      const st = colHandles[side].style; st.left = x + 'px'; st.top = (c.top + 16) + 'px'; st.height = Math.max(0, c.height - 32) + 'px';
    }
  }
  new ResizeObserver(placeColHandles).observe(colsEl); new ResizeObserver(placeColHandles).observe(colSideEls.left); new ResizeObserver(placeColHandles).observe(colSideEls.right);
  function applyCols() {
    const w = colsApplied();
    if (colsUser) { colsEl.style.setProperty('--left-w', w.left + 'px'); colsEl.style.setProperty('--right-w', w.right + 'px'); }
    else { colsEl.style.removeProperty('--left-w'); colsEl.style.removeProperty('--right-w'); }
    placeColHandles();
    for (const side of ['left', 'right']) {
      const rg = Lib.panelRange(side, side === 'left' ? w.right : w.left, window.innerWidth); const h = colHandles[side];
      h.setAttribute('aria-valuemin', String(rg.min)); h.setAttribute('aria-valuemax', String(rg.max)); h.setAttribute('aria-valuenow', String(w[side]));
    }
    if (readCurOn) applyReadLayout(); // 읽기 화면이 켜져 있으면 왼쪽 열 너비가 바뀌어도 읽기 영역이 360px 아래로 줄지 않게 터미널 폭 제한과 손잡이 aria 값을 다시 맞춘다
  }
  function saveCols() {
    if (!colsStore) return;
    try {
      const d = Lib.PANEL_DEFAULT;
      if (!colsUser || (colsUser.left === d.left && colsUser.right === d.right)) { colsUser = null; localStorage.removeItem(Lib.PANEL_STORE_KEY); applyCols(); }
      else localStorage.setItem(Lib.PANEL_STORE_KEY, JSON.stringify({ left: colsUser.left, right: colsUser.right }));
    } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 동작 */ }
  }
  function setColWidth(side, px, persist, raw) { // px 는 범위 안으로 줄여서 적용한다. raw(기본값으로 되돌리기): 창이 좁아 지금은 줄여 보이더라도 정한 값 그대로 둔다
    const cur = colsApplied(); const rg = Lib.panelRange(side, side === 'left' ? cur.right : cur.left, window.innerWidth);
    const v = raw ? px : Math.max(rg.min, Math.min(rg.max, Math.round(px)));
    colsUser = { ...(colsUser || Lib.PANEL_DEFAULT) }; colsUser[side] = v; // 반대쪽은 사용자가 정해 둔 값을 그대로 둔다(창이 좁아 줄여 보이는 값으로 덮어쓰지 않는다)
    applyCols(); if (persist) saveCols();
  }
  function initCols(init) {
    colsStore = !!(init && init.colsStore === true); // 시험 모드(R9)에서는 거짓: 배치·읽기 저장값을 읽지도 쓰지도 않는다. 옛 키 maru.cols.v1 은 더 읽지 않는다
    applyCols();
  }
  let colDrag = null; // { side, id, x0, w0, user0 }
  function endColDrag(commit) {
    if (!colDrag) return;
    const d = colDrag; colDrag = null; colDragging = false;
    document.body.classList.remove('col-drag'); colHandles[d.side].classList.remove('active');
    document.removeEventListener('keydown', colDragKey, true);
    try { if (colHandles[d.side].hasPointerCapture(d.id)) colHandles[d.side].releasePointerCapture(d.id); } catch (x) { /* 무시 */ }
    if (!commit) { colsUser = d.user0; applyCols(); } else saveCols();
    clearTimeout(dragFitTimer); dragFitTimer = null;
    requestAnimationFrame(doFit); doFit(); // 놓은 뒤 최종 크기로 한 번 맞춘다(레이아웃 반영 뒤 한 번 더)
    readFoldPass(); // 끄는 동안 건너뛴 읽기 화면 질문 접힘 재기를 끝난 뒤 한 번 돈다
    if (document.activeElement === colHandles[d.side]) { colHandles[d.side].blur(); focusTerm(); } // 마우스로 끌고 난 뒤 손잡이에 포커스가 남으면 이어서 친 글자가 터미널로 가지 않는다
  }
  function colDragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endColDrag(false); } }
  for (const side of ['left', 'right']) {
    const h = colHandles[side];
    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || colDrag || modalOpen()) return;
      e.preventDefault();
      const cur = colsApplied();
      colDrag = { side, id: e.pointerId, x0: e.clientX, w0: cur[side], user0: colsUser ? { ...colsUser } : null };
      colDragging = true; document.body.classList.add('col-drag'); h.classList.add('active');
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
      document.addEventListener('keydown', colDragKey, true);
    });
    h.addEventListener('pointermove', (e) => {
      if (!colDrag || colDrag.id !== e.pointerId) return;
      const dx = e.clientX - colDrag.x0;
      setColWidth(side, colDrag.w0 + (side === 'left' ? dx : -dx), false);
    });
    h.addEventListener('pointerup', (e) => { if (colDrag && colDrag.id === e.pointerId) endColDrag(true); });
    h.addEventListener('pointercancel', (e) => { if (colDrag && colDrag.id === e.pointerId) endColDrag(false); });
    h.addEventListener('lostpointercapture', (e) => { if (colDrag && colDrag.id === e.pointerId) endColDrag(true); });
    const toDefault = () => { if (!modalOpen()) setColWidth(side, Lib.PANEL_DEFAULT[side], true, true); };
    h.addEventListener('dblclick', (e) => { e.preventDefault(); toDefault(); });
    h.addEventListener('keydown', (e) => {
      if (modalOpen() || colDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      const d = Lib.panelKeyDelta(side, e.key, e.shiftKey);
      if (d === null) return;
      e.preventDefault(); e.stopPropagation();
      const cur = colsApplied(); const rg = Lib.panelRange(side, side === 'left' ? cur.right : cur.left, window.innerWidth);
      if (d === 'default') toDefault(); else setColWidth(side, d === 'min' ? rg.min : d === 'max' ? rg.max : cur[side] + d, true);
    });
  }
  window.addEventListener('resize', applyCols);

  // ---- 읽기 화면: 가운데 읽기 영역 + 오른쪽 고정 폭 터미널(접으면 34px 띠). 켜짐·터미널 폭·접힘은 작업 공간별로 기억한다 ----
  // 켜지면 #cols 에 read-on(오른쪽 카드 열·손잡이 숨김), 터미널 카드에 read-term(고정 폭)·rail(띠). 상세 화면이 열린 동안에는 읽기 배치를 적용하지 않는다.
  let readTermFolded = false; // 읽기 배치에서 터미널이 띠로 접힌 상태(doFitNow 가 이 동안 맞추지 않는다)
  let readStore = {}; // { 작업 공간 id: { on, w, rail } }. localStorage(Lib.READ_STORE_KEY)에는 colsStore 와 같은 조건에서만 쓴다(아니면 이번 실행 메모리에만)
  let readDevDefault = null; let readDevWait = false; // 시험 전용(MARU_APP_UI=read|readrail|readwait): 저장값이 없는 작업 공간의 기본 상태 / 답 기다림 표시 흉내
  let readTermOver = false; // 좁은 창에서 터미널이 읽기 영역을 덮고 있는가(저장하지 않는다)
  let readCurId = null; let readCurOn = false; let readSig = '';
  const readReplies = new Map(); let readReplySig = ''; // 답글(R43): 작업 공간 id -> { text }(인용할 말풍선의 글, 렌더러 메모리에만) / 그린 내용의 표지
  const readPastes = new Map(); let readPasteSeq = 0; let readPasteOpenId = null; let readPasteSig = ''; // 붙여넣은 글 카드: 작업 공간 id -> [{ id, text }](렌더러 메모리에만) / 카드 번호 / 미리보기가 열린 카드 / 그린 내용의 표지
  let readFillSig = ''; let readFillBusy = false; const readOnSent = new Map(); // 채울 글 띠: 그린 내용의 표지 / 채우기·버리기 요청 중 / main 에 알린 읽기 화면 켜짐(작업 공간 id -> 불리언)
  let readKey = ''; let readSeq = 0; let readFetching = false; let readLoaded = false; let readItems = []; let readLive = ''; let readMarks = []; let readMore = false; let readForceBottom = true;
  const readExpanded = new Set(); // 펼쳐 둔 긴 질문(at:글 해시)
  // 작업 공간별로 받아 둔 대화(reading-view R53): 떠날 때 맡기고, 돌아오면 같은 틱에 그린 뒤 바뀐 것만 받는다. 비우고 다시 받으면 그 사이 칼럼이 비어 깜빡인다
  const readSnaps = new Map(); let readHead = null; // 작업 공간 id -> 받아 둔 기록 / 지금 머리줄에 그린 사용량·브랜치·모델
  const readNoteOpen = new Set(); // 펼쳐 둔 알림 줄(at:글 해시, R37)
  let readTail = true; let readTailAt = null; // 끝 따라가기: 작업 공간에 들어온 뒤 사용자가 위로 올리기 전까지 참. 높이가 늦게 늘면 맨 아래를 다시 맞춘다 / 마지막으로 맞춘 자리({ top, h })
  let readSaved = null; // 읽기 영역을 숨기기 직전의 스크롤({ id, near, top }). 다시 보일 때 되돌린다(숨은 동안은 스크롤 값이 0 이 된다)
  let readResizing = false; let readResizeTimer = null; // 창 크기를 바꾸는 동안은 질문 접힘 재기를 건너뛴다
  let readDevSend = false; // 시험 전용(MARU_APP_UI=read|readrail): 입력창이 보낼 수 있는 상태로 보인다(main 도 실제로 쓰지 않는다)
  const readDrafts = new Map(); // 작업 공간 id -> 쓰던 글(렌더러 메모리에만 둔다)
  let readSending = false; let readSendId = null; let readNoteKey = ''; // 보내는 중 / 마지막 보내기 거부 이유(i18n 키 끝 조각)
  let readSide = false; // 터미널이 접혀 오른쪽 카드 열이 같이 보이는 중
  let readSurfHold = false; // 입력창으로 보내기에 성공한 뒤 다음 기록 갱신(readRender)이 올 때까지 화면 블록 단추를 끈다
  let readFillPrev = null; let readNoteSig = ''; // 단추가 바꿔 넣기 전에 입력창에 있던 글(「되돌리기」용. 안내가 fillswap 인 동안만 쓴다) / 안내 줄에 그린 내용의 표지
  let readLastFill = ''; let readFillAt = 0; let readFillHeld = false; let readEnterDown = false; // 단추로 채운 글·시각·채울 때 Enter 가 눌려 있었나·지금 Enter 가 눌려 있나
  let readDevBusy = false; // 시험 전용(MARU_APP_UI=readbusy): readlive 처럼 작업 중으로 보이고, 입력창이 열려 있다(작업 중 보내기 안내)
  const readQueuedMine = new Map(); let readQueueOn = false; let readQueueSending = false; // 대기열의 글 지금 보내기(R49): 작업 공간 id -> { text, at }(앱이 대기열에 넣은 마지막 글), 대기열 줄이 보이는가, 보내는 중인가
  let readDevQueue = false; // 시험 전용(MARU_APP_UI=readqueue): readbusy 에 더해 대기열에 글이 하나 있는 것으로 보인다(R49)
  let readDevStop = false; // 시험 전용(MARU_APP_UI=readstop): readbusy 와 같은 가짜 작업 중 화면. Esc 를 누르면 main 이 가짜 성공과 되돌린 글을 돌려주고 화면은 쉬는 중으로 바뀐다
  let readStopping = false; // Esc 로 멈추는 요청이 진행 중이다(두 번 요청하지 않는다)
  let readDevLive = false; // 시험 전용(MARU_APP_UI=readlive): 세션이 작업 중으로 보인다(readUx 가 'busy'). 대화·활동은 main 의 가짜 데이터
  let readDevDropShow = false; // 시험 전용(MARU_APP_UI=readdrop): 끌어 오는 중의 강조와 안내가 보이는 상태로 고정한다
  let readDevAtt = false; // 시험 전용(MARU_APP_UI=readatt): 입력창에 가짜 첨부 2개가 붙어 있다
  let readDevGhost = false; // 시험 전용(MARU_APP_UI=readghost): 입력창에 가짜 추천 글과 Tab 표지가 보인다(터미널 화면은 읽지 않는다)
  const readGhostTab = $('read-ghost-tab');
  let readGhost = ''; let readGhostTimer = null; // 터미널 입력 상자에 흐리게 뜬 추천 글(신뢰할 수 없는 글: textContent·placeholder·aria 속성으로만 넣는다)·읽기 타이머
  let readDevPaste = false; let readDevPasteOpen = false; // 시험 전용(MARU_APP_UI=readpaste|readpasteopen): 붙여넣은 글 카드 2개와 입력창의 글이 있다(readpasteopen 은 첫 카드의 미리보기 판이 열려 있다)
  let readDevSurvey = false; // 시험 전용(MARU_APP_UI=readsurvey): 평점 질문 카드가 예 화면의 내용으로 보인다. 단추를 눌러도 main 을 부르지 않는다
  let readDevPerm = false; let readDevPermPart = false; // 시험 전용(MARU_APP_UI=readperm, readpermpart): 권한 질문 카드가 예 화면의 내용으로 보인다. 단추를 눌러도 main 을 부르지 않는다
  function readDevPermCard() {
    const B = '─'.repeat(60); const D = '╌'.repeat(60);
    const opts = [' ❯ 1. Yes', '   2. Yes, and always allow access to', '      /tmp/sample/repo from this', '      project', '   3. Yes, and switch to auto mode · auto mode handles these prompts for you', '   4. No'];
    const lines = readDevPermPart ? [' │ echo "row 30" >> sample.txt', ' │ date >> sample.txt', D, ' Do you want to proceed?', ...opts, ' ↑ 23 more lines', ' Esc to cancel · Tab to amend']
      : [B, ' Bash command', ' Write current date to sample.txt', D, ' date > sample.txt', D, ' Do you want to proceed?', ...opts, '', ' Esc to cancel · Tab to amend'];
    const pm = Lib.termPerm({ lines });
    return pm.ok ? { ...pm, kind: 'perm', sig: Lib.termPermSig(pm) } : { ok: false };
  }
  let readDevMenu = false; // 시험 전용(MARU_APP_UI=readmenu): 선택 창 카드가 예 화면의 내용으로 보인다. 단추를 눌러도 main 을 부르지 않는다
  let readDevAsk = false; // 시험 전용(MARU_APP_UI=readask): 질문 카드의 첫 질문에 선택지 2개가 이미 골라져 있다(main 이 지어낸 질문을 준다)
  let readDevHold = false; // 시험 전용(MARU_APP_UI=readhold, MARU_APP_SESS=precompact 와 함께): 압축 중에 맡아 둔 글 띠가 보인다
  let readDevFill = false; // 시험 전용(MARU_APP_UI=readfill): 입력창에 쓰던 글이 있다(main 이 띠 2개를 만든다)
  let readDevCmd = false; // 시험 전용(MARU_APP_UI=readcmd): 입력창에 /c 가 들어 있고 명령 목록이 열려 있다
  const readCmdEl = $('read-cmds'); const readCompactedEl = $('read-compacted');
  const readCmdCache = new Map(); // 작업 공간 id -> { at, items }(main 도 30초 캐시한다)
  let readCmdFetching = ''; let readCmdSel = 0; let readCmdEsc = false; let readCmdSig = ''; let readCmdShown = []; // 받는 중인 작업 공간 id·고른 줄·Esc 로 닫았나(글이 바뀌면 풀린다)·그린 내용의 표지·지금 보이는 항목
  let readDevMmBig = false; // 시험 전용(MARU_APP_UI=readmermaidbig): 첫 mermaid 그림의 크게 보기 모달을 연 채로 둔다(한 번)
  let readDevSteOpen = false; // 시험 전용(MARU_APP_UI=readsurfsteopen): 마지막 답변의 첫 closed 구역을 펼쳐 둔다
  let readDevTop = false; // 시험 전용(MARU_APP_UI=readsurftop): 마지막 화면 블록의 위쪽이 보이게 스크롤한다
  // mermaid 그림 상자의 기억(§31). 다시 그릴 때 같은 열쇠(Lib.mermaidBoxKey)면 상자를 그대로 쓴다. 작업 공간을 바꾸거나 읽기 화면을 닫으면(readReset) 모두 버린다
  const mmMap = new Map(); // 프레임 id -> { id, frame, fail(), ok(h), ... }
  const mmBoxes = new Map(); // 열쇠 -> { w, entry }
  const mmKeep = new Map(); // 답변 항목 열쇠 -> { sig, node } (그림이 든 지난 답변 항목을 통째로 둔다: 화면에서 떼지 않으면 프레임이 다시 실리지 않는다)
  let mmUsed = new Set(); let mmKeepUsed = new Set(); let mmSeq = 0;
  let mmModal = null; // 열린 크게 보기 모달: { entry, close() }. 한 번에 하나
  function readMmDropAll() { if (mmModal) mmModal.close(); for (const b of mmBoxes.values()) { if (b.entry.timer) clearTimeout(b.entry.timer); mmMap.delete(b.entry.id); } mmBoxes.clear(); mmMap.clear(); mmKeep.clear(); mmUsed = new Set(); mmKeepUsed = new Set(); }
  function readMmPrune() { // 이번에 그리지 않은 상자와 항목을 버린다
    for (const [k, b] of mmBoxes) if (!mmUsed.has(k)) { if (b.entry.timer) clearTimeout(b.entry.timer); mmMap.delete(b.entry.id); b.w.remove(); mmBoxes.delete(k); }
    for (const k of mmKeep.keys()) if (!mmKeepUsed.has(k)) mmKeep.delete(k);
    mmUsed = new Set(); mmKeepUsed = new Set();
  }
  const readHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }; // 질문 글의 짧은 해시(펼침 상태 키용)
  const termWrap = document.querySelector('.term-wrap');
  const readEl = $('read'); const readBody = $('read-body'); const readList = $('read-list'); const readStatusEl = $('read-status'); const readHandle = $('read-h');
  const readStopBtn = $('read-stop'); const readWaitTermBtn = $('read-wait-term');
  const readTa = $('read-ta'); const readSendBtn = $('read-send'); const readInputBox = $('read-input'); const readInputNote = $('read-input-note');
  // 세션이 끝났을 때 입력창 자리에 그리는 상자(main 이 ws:get 의 ended 로 알린다). 글은 textContent 로만 넣는다
  const readEndedEl = $('read-ended'); const readEndedNew = $('read-ended-new'); const readEndedResume = $('read-ended-resume'); const readEndedNote = $('read-ended-note'); const readFootEl = readInputNote.parentElement;
  let readEndedKey = ''; let readEndedAt = 0; let readEndedHeld = false; let readEndedBusy = false; let readEndedDoneAt = 0; let readEndedFail = '';
  const readEndedPending = new Map(); const READ_ENDED_PENDING_MS = 60000; // 작업 공간 id -> 요청을 보낸 시각: 응답을 기다리는 동안 작업 공간을 바꿨다 돌아와도 두 번째 요청을 보내지 않는다(확인 창을 기다릴 수 있어 길게 잡는다)
  const readEndedFlag = () => { const w = wsList.find((x) => x.id === activeId); return !!w && w.ended === true && !!readCurId && readCurId === activeId; };
  const readSt = (id) => readStore[id] || readDevDefault || Lib.readDefault(); // 저장된 상태가 없는 작업 공간은 읽기 화면을 켜고 터미널은 접힌 띠로 시작한다
  const readSurfSeen = new Set(); // 이미 센 화면 블록 답변(작업 공간 id:답변 시각). 같은 답변을 다시 그려도 한 번만 센다
  const readEffW = (st) => Lib.readTermWidth(st.w, window.innerWidth, colsApplied().left);
  function readSave() {
    if (!colsStore) return;
    try {
      if (wsList.length) { const ids = new Set(wsList.map((w) => w.id)); const keep = {}; for (const k of Object.keys(readStore)) if (ids.has(k)) keep[k] = readStore[k]; readStore = keep; } // 닫힌 작업 공간의 값은 지운다
      localStorage.setItem(Lib.READ_STORE_KEY, JSON.stringify(readStore));
    } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 동작 */ }
  }
  function readSet(patch, persist) {
    if (!activeId) return;
    readStore = Lib.readStoreSet(readStore, activeId, { ...readSt(activeId), ...patch });
    applyReadLayout(); if (persist) readSave();
  }
  const readCtxEl = $('read-ctx'); const readCtxFill = $('read-ctx-fill'); const readCtxT = $('read-ctx-t'); let readCtxSig = '';
  function renderReadCtx(c) { // 컨텍스트 사용량: 값이 없으면 숨긴다. 같은 값이면 DOM 을 건드리지 않는다
    const ok = c && typeof c === 'object' && Number.isFinite(c.pct) && (c.level === 'low' || c.level === 'mid' || c.level === 'high');
    const sz = ok && Number.isFinite(c.size) ? Lib.ctxSizeLabel(c.size) : '';
    const tk = sz && Number.isInteger(c.tok) ? Lib.ctxTokLabel(c.tok) : ''; // 실제 입력 토큰(창 크기가 있을 때만: 「83K / 1M」)
    const sig = ok ? lang + '|' + c.pct + '|' + c.level + '|' + sz + '|' + tk : '';
    if (sig === readCtxSig) return;
    readCtxSig = sig;
    if (!ok) { readCtxEl.hidden = true; return; }
    const pct = Math.min(100, Math.max(0, Math.round(c.pct)));
    readCtxT.textContent = T('read.ctx.label', { pct }) + (sz ? ' · ' + (tk ? tk + ' / ' : '') + sz : '');
    readCtxFill.style.width = pct + '%';
    readCtxEl.className = 'read-ctx ' + c.level;
    readCtxEl.setAttribute('aria-label', T('read.ctx.aria', { pct }));
    readCtxEl.hidden = false;
  }
  // 모델 표시와 바꾸기(R29·R46): 단추를 누르면 위로 열리는 목록에서 별칭을 고른다. 고르면 `/model <별칭>` 한 줄을 평소의 보내기 길로 보내거나, 작업 중이면 맡아 둔다(readCmdModelPick)
  const readModelW = $('read-model-w'); const readModelEl = $('read-model'); const readModelT = $('read-model-t'); const readModelsEl = $('read-models');
  let readModelSig = ''; let readModelName = ''; let readModelSel = 0; const readModelWant = new Map(); // 작업 공간 id -> { alias, from, at }: 보낸 바꾸기가 화면 이름에 아직 보이지 않는 동안
  function renderReadModel(m) { // main 이 훅 기록·대화 기록에서 구한 짧은 이름. 모르면 「모델」. 글은 textContent 로만 넣는다
    const name = typeof m === 'string' ? m.slice(0, 24) : '';
    readModelName = name;
    const id = typeof readCurId === 'string' ? readCurId : null; const want = id ? readModelWant.get(id) : null;
    const pend = !!want && Lib.readModelPending(want, name, Date.now());
    if (want && !pend) readModelWant.delete(id);
    const on = !!id && readCurOn === true;
    const shown = pend ? (want.alias === 'default' ? T('read.model.n.default') : want.alias) : name || T('read.model.none');
    const sig = on ? lang + '|' + shown + '|' + pend : '';
    if (sig === readModelSig) return;
    readModelSig = sig;
    if (!on) { readModelW.hidden = true; readModelClose(false); return; }
    readModelT.textContent = shown; readModelEl.classList.toggle('pending', pend);
    const tip = pend ? T('read.model.pend', { name: shown }) : T('read.model.btn.aria', { name: name || '-' });
    readModelEl.setAttribute('aria-label', tip); readModelEl.title = tip;
    readModelW.hidden = false;
  }
  function readModelOpen() {
    if (!readModelsEl.hidden) return;
    const cur = (readModelName || '').toLowerCase();
    const opts = Lib.READ_MODEL_ALIASES.map((a, i) => {
      const li = el('li', 'read-cmd read-model-o'); li.id = 'read-model-o' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(a === cur));
      li.append(el('span', 'read-cmd-n', a === 'default' ? T('read.model.n.default') : a[0].toUpperCase() + a.slice(1)), el('span', 'read-cmd-d', T('read.model.d.' + a)), el('span', 'read-model-ok', '✓'));
      li.addEventListener('mousedown', (e) => { e.preventDefault(); });
      li.addEventListener('click', () => { readModelChoose(a); });
      li.addEventListener('mousemove', () => { if (readModelSel !== i) { readModelSel = i; readModelMark(); } });
      return li;
    });
    const foot = el('li', 'read-cmd-d read-model-foot', T('read.model.foot')); foot.setAttribute('role', 'presentation');
    readModelsEl.replaceChildren(...opts, foot); readModelsEl.setAttribute('aria-label', T('read.model.list'));
    readModelSel = Math.max(0, Lib.READ_MODEL_ALIASES.indexOf(cur));
    readModelsEl.hidden = false; readModelEl.setAttribute('aria-expanded', 'true'); readModelMark();
    try { readModelsEl.focus(); } catch (x) { /* 무시 */ }
  }
  function readModelMark() {
    const items = readModelsEl.querySelectorAll('.read-model-o');
    items.forEach((li, i) => { li.classList.toggle('sel', i === readModelSel); });
    if (items[readModelSel]) readModelsEl.setAttribute('aria-activedescendant', items[readModelSel].id);
  }
  function readModelClose(focusBtn) {
    if (readModelsEl.hidden) return;
    readModelsEl.hidden = true; readModelsEl.replaceChildren(); readModelEl.setAttribute('aria-expanded', 'false');
    if (focusBtn) { try { readModelEl.focus(); } catch (x) { /* 무시 */ } }
  }
  function readModelChoose(alias) {
    readModelClose(true);
    if (alias === (readModelName || '').toLowerCase() && !readModelWant.has(readCurId)) return; // 이미 그 모델이다
    if (typeof readCmdModelPick === 'function') readCmdModelPick(alias);
  }
  // 자동 압축 토글과 대화 지우기 단추(1.6.3): 모델 선택 줄에 둔다. 토글 값은 profile.json 의 autoCompact(없으면 켜짐, 앱 전체 하나), 보내는 일은 main 이 한다(L.autoCompactStep)
  const readAcEl = $('read-ac'); const readClearEl = $('read-clear'); let readAcOn = true; let readClearSig = ''; let readDraftSent = '';
  window.maru.getAutoCompact().then((on) => { readAcOn = on !== false; renderReadCtl(true); }).catch(() => {});
  function renderReadCtl(force) { // 토글 값과 지우기 단추의 끌 이유를 그린다. renderReadInput 이 입력·상태가 바뀔 때마다 부른다
    if (typeof readLock !== 'function') return;
    try { const dv = readCurOn && (readTa.value.trim() !== '' || readAtts.length > 0); const dk = activeId + '|' + dv; if (dk !== readDraftSent) { readDraftSent = dk; window.maru.readTaDraft(activeId, dv); } } catch (x) { /* 무시 */ } // 바뀔 때만 main 에 알린다(자동 압축용)
    const w = wsList.find((x) => x.id === activeId); const ux = w ? (w.st === true ? 'idle' : (w.ux || w.state)) : '';
    let why = 'off';
    try { if (readCurOn) why = Lib.chatClearBlock({ ux, comp: readSessSrc() === 'precompact', lock: readLock(), draft: readTa.value.trim() !== '' || readAtts.length > 0 }); } catch (x) { why = 'off'; } // 뒤 파일의 값이 아직 없으면(처음 그리기 전) 끈 채로 둔다
    const sig = lang + '|' + readAcOn + '|' + why;
    if (sig === readClearSig && force !== true) return;
    readClearSig = sig;
    readAcEl.setAttribute('aria-checked', String(readAcOn)); readAcEl.title = T('read.ac.tip', { pct: Lib.AUTO_COMPACT_PCT });
    const tip = why === 'busy' ? T('read.clear.busy') : why === 'draft' ? T('read.clear.draft') : why === 'off' ? T('read.clear.off') : T('read.clear.tip');
    readClearEl.setAttribute('aria-disabled', String(why !== '')); readClearEl.title = tip; readClearEl.setAttribute('aria-label', why === '' ? T('read.clear') : T('read.clear') + '. ' + tip);
  }
  readAcEl.addEventListener('click', () => {
    const want = !readAcOn; readAcOn = want; renderReadCtl(true);
    window.maru.setAutoCompact(want).then((r) => { if (!r || r.ok !== true) { readAcOn = !want; renderReadCtl(true); } }).catch(() => { readAcOn = !want; renderReadCtl(true); });
  });
  readClearEl.addEventListener('click', () => {
    if (readClearEl.getAttribute('aria-disabled') === 'true') return;
    openModal($('dlg-clear'), $('clr-cancel'), { close: () => closeModal($('dlg-clear')) });
  });
  $('clr-cancel').addEventListener('click', () => closeModal($('dlg-clear')));
  $('clr-ok').addEventListener('click', async () => {
    const id = readCurId; closeModal($('dlg-clear'));
    if (!id || id !== activeId) return;
    let res = null; try { res = await window.maru.readSend(id, '/clear'); } catch (x) { res = null; } // 평소의 슬래시 명령 길: main 이 보낼 수 있는 때인지 다시 확인한다
    if (!res || res.ok !== true) { if (typeof readDropNote === 'function') readDropNote(T('read.clear.fail')); }
    else { readModelSig = ''; readClearSig = ''; renderReadCtl(true); }
  });
  readModelEl.addEventListener('click', () => { if (readModelsEl.hidden) readModelOpen(); else readModelClose(true); });
  readModelEl.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); readModelOpen(); } });
  readModelsEl.addEventListener('keydown', (e) => {
    const n = Lib.READ_MODEL_ALIASES.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); readModelSel = (readModelSel + 1) % n; readModelMark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); readModelSel = (readModelSel + n - 1) % n; readModelMark(); }
    else if (e.key === 'Home') { e.preventDefault(); readModelSel = 0; readModelMark(); }
    else if (e.key === 'End') { e.preventDefault(); readModelSel = n - 1; readModelMark(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); readModelChoose(Lib.READ_MODEL_ALIASES[readModelSel]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); readModelClose(true); }
    else if (e.key === 'Tab') readModelClose(false);
  });
  readModelsEl.addEventListener('focusout', (e) => { if (!readModelW.contains(e.relatedTarget)) readModelClose(false); });
  document.addEventListener('mousedown', (e) => { if (!readModelsEl.hidden && !readModelW.contains(e.target)) readModelClose(false); }, true);
  const readGitEl = $('read-git'); const readGitT = $('read-git-t'); let readGitSig = '';
  function renderReadGit(g) { // 세션이 있는 폴더의 git 브랜치: 값이 없거나 모양이 틀리면 숨긴다. 같은 값이면 DOM 을 건드리지 않는다
    const v = Lib.gitView(g);
    const sig = v ? lang + '|' + v.branch + '|' + v.worktree + '|' + v.detached : '';
    if (sig === readGitSig) return;
    readGitSig = sig;
    if (!v) { readGitEl.hidden = true; return; }
    const txt = Lib.gitViewText(v);
    readGitT.textContent = txt;
    readGitEl.title = txt + ' — ' + T('read.git.title', { detached: v.detached ? T('read.git.detached') : '' });
    readGitEl.hidden = false;
  }
  function readReset() { readRevealStop(false); readRevealPend = null; readRevealLastId = null; readRevealSeen = null; readHead = null; renderReadCtx(null); renderReadGit(null); renderReadModel(''); readSeq++; readFetching = false; readKey = ''; readItems = []; readLive = ''; readMarks = []; readMore = false; readLoaded = false; readExpanded.clear(); readNoteOpen.clear(); readForceBottom = true; readTail = true; readTailAt = null; readSaved = null; readSurfHold = false; readMmDropAll(); readList.replaceChildren(); readActClear(); readBgClear(); startSync(); if (typeof kidAskClear === 'function') kidAskClear(); }
  const readNearBottom = () => readBody.scrollHeight - readBody.scrollTop - readBody.clientHeight <= 80;
  let readSentUntil = 0; // 방금 보냈다: 이 시각까지는 위를 읽고 있었어도 새로 그릴 때 맨 아래로 간다(보낸 글과 답의 시작이 보이게). 사용자가 휠로 올리면 바로 풀린다
  function readSentScroll(id) { if (id !== activeId || id !== readCurId) return; readSentUntil = Date.now() + 8000; if (!readEl.hidden) readBody.scrollTop = readBody.scrollHeight; }
  readBody.addEventListener('wheel', (e) => { if (e.deltaY < 0) readSentUntil = 0; }, { passive: true });
  function readSnapSave(id) { if (id && readLoaded) readSnaps.set(id, { key: readKey, items: readItems, marks: readMarks, more: readMore, live: readLive, head: readHead, exp: [...readExpanded], notes: [...readNoteOpen], act: { key: readActKey, items: readActItems, past: readActPast, more: readActMore, sum: readActSumKey } }); } // 활동 기록도 맡긴다: 끝난 턴의 요약 칸과 작업 중 상자가 돌아올 때 비지 않게
  function readSnapLoad(id) { // readReset 바로 뒤에 부른다. 맡겨 둔 것이 있으면 참
    const s = id ? readSnaps.get(id) : null; if (!s) return false;
    readKey = s.key; readItems = s.items; readMarks = s.marks; readMore = s.more; readLive = s.live; readLoaded = true; readActQ = Lib.readLastQKey(s.items);
    readActKey = s.act.key; readActItems = s.act.items; readActPast = s.act.past || []; readActMore = s.act.more; readActSumKey = s.act.sum; // readActClear 가 세대를 올린 뒤라 떠나기 전의 늦은 답은 버려진다
    for (const k of s.exp) readExpanded.add(k);
    for (const k of s.notes) readNoteOpen.add(k);
    if (s.head) { readHead = s.head; renderReadCtx(s.head.ctx); renderReadGit(s.head.git); renderReadModel(s.head.model); }
    return true;
  }
  function readSnapPrune(ids) { for (const k of [...readSnaps.keys()]) if (!ids.has(k)) readSnaps.delete(k); } // 닫힌 작업 공간의 것은 버린다
  const readTailNow = () => ({ top: readBody.scrollTop, h: readBody.scrollHeight, ch: readBody.clientHeight });
  function readTailPin() { if (readEl.hidden) return; readBody.scrollTop = readBody.scrollHeight; readTailAt = readTailNow(); }
  readBody.addEventListener('scroll', () => { // 사용자가 위로 올리면(휠·키보드·스크롤 막대) 끝 따라가기를 푼다. 판정은 Lib.readTailStep
    if (!readTail || readEl.hidden) return;
    const now = readTailNow(); const step = Lib.readTailStep(readTailAt, now);
    if (step === 'release') { readTail = false; readTailAt = null; readSentUntil = 0; } else if (step === 'pin') readTailPin(); else if (step === 'keep') readTailAt = now;
  }, { passive: true });
  // ---- 턴 도중의 실시간 표시(3부): 활동 상자(.read-act)·설계도 캔버스(.read-build)·턴이 끝난 뒤의 한 줄 요약(.read-act-sum). 글은 모두 el()·textContent 로만 넣는다 ----
  const READ_ACT_KINDS = ['cmd', 'read', 'edit', 'find', 'web', 'agent'];
  let readActKey = ''; let readActItems = []; let readActPast = []; let readActMore = 0; let readActFetching = false; let readActSumKey = null; // 받아 둔 활동 기록 / 요약용으로 한 번 받은 대화 key
  let readActOpen = false; const readSumOpen = new Set(); let readActSig = ''; // 앞의 활동을 펼쳤나(상자) / 펼친 요약 줄(답변·질문 key) / 그린 줄 목록의 표지
  const readActEl = el('div', 'read-act'); readActEl.hidden = true; readActEl.setAttribute('role', 'group');
  const readActT = el('span', 'read-act-t'); const readActRows = el('div', 'read-act-rows-host'); // 머리 글(단계별) / 한 일 목록(머리를 누르면 펼쳐진다)
  const readActErr = el('span', 'read-act-err'); const readActSteps = el('span', 'read-act-steps'); // 머리 끝의 「오류 N」 / 「단계 N개」·「접기」
  let readActExpanded = false; // 한 일 목록을 펼쳤나. 저장하지 않고 턴이 바뀌거나 상자가 꺼지면 접는다(readActOpen 은 목록 안의 「앞의 N개」 펼침)
  const readBuildSr = el('span', 'sr-only'); readBuildSr.setAttribute('aria-live', 'polite'); readBuildSr.setAttribute('aria-atomic', 'true'); // 단계 문구(도구 N번·조용함·오래 걸림)가 바뀔 때만 글을 바꾼다. 매초 바뀌는 「N초 전」·시간은 넣지 않는다
  // @MX:ANCHOR [read-build] 작업 중 칸의 점 캔버스: 촘촘한 점 격자 위로 물결이 흐르고(살아 있음), 신호가 올 때만 점 파문이 퍼진다. 글은 내지 않는다(reading-view.md R33)
  // @MX:SPEC docs/specs/reading-view.md
  const readBuildEl = el('div', 'read-build'); readBuildEl.setAttribute('aria-hidden', 'true');
  const readBuildMarks = []; // 신호 파문 {node, cell, timers}. 물결(흐르는 점)은 CSS(::before·::after)만 쓴다
  let readActFold = Lib.buildSigFold(null); let readLiveFold = Lib.buildSigFold(null); // 신호 기준값(작업 공간을 옮길 때 새로 잡는다. 처음 받은 값은 기준선일 뿐 신호가 아니다)
  let readActLastSignal = 0; let readLiveChangedAt = 0; // main 이 stat 으로 알린 대화 기록의 마지막 변화(ms) / 살아 있는 서피스가 마지막으로 바뀐 시각(ms, readLiveSet 이 적는다)
  let readBuildSig = null; let readBuildTurn = null; let readBuildPhaseKey = ''; // 지난번에 본 끝난 도구 수 / 지난 신호 서명 / 어느 턴의 캔버스인가 / 지난 단계
  const readActHead = el('div', 'read-act-head', ''); readActHead.setAttribute('role', 'button'); readActHead.tabIndex = 0; readActHead.setAttribute('aria-expanded', 'false');
  readActEl.append(readActHead, readActRows, readBuildEl, readBuildSr); readActHead.append(readActT, readActErr, readActSteps);
  function readActSetExpanded(on) { // 한 일 목록 펼침·접힘(머리 줄 한 곳). aria-expanded·글·클래스를 함께 맞춘다
    readActExpanded = on === true; readActEl.classList.toggle('is-open', readActExpanded); readActHead.setAttribute('aria-expanded', String(readActExpanded)); readActStepsPaint();
  }
  function readActStepsPaint() { const n = readActLiveItems().length; const t = readActExpanded ? T('read.act.steps.close') : n > 0 ? T('read.act.steps', { n }) : ''; if (readActSteps.textContent !== t) readActSteps.textContent = t; readActSteps.hidden = !readActExpanded && n === 0; }
  const readActHeadToggle = () => { if (modalOpen()) return; const sel = window.getSelection && window.getSelection(); if (sel && !sel.isCollapsed && readActHead.contains(sel.anchorNode)) return; /* 머리 글을 끌어 고른 click 은 펼침으로 치지 않는다 */ readFollow(() => readActSetExpanded(!readActExpanded)); };
  readActHead.addEventListener('click', readActHeadToggle);
  readActHead.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); readActHeadToggle(); } });
  readList.after(readActEl);
  // ---- 작업 중인 에이전트(R44): 활동 상자 아래 한 줄 머리 + 에이전트마다 한 줄(이름·종류·지금 하는 일·지난 시간). 세션이 쉬어도 백그라운드 에이전트가 돌면 보인다 ----
  const readBgEl = el('div', 'read-bg'); readBgEl.hidden = true; readBgEl.setAttribute('role', 'group');
  const readBgHead = el('div', 'read-bg-head', ''); const readBgRows = el('div', 'read-bg-rows'); readBgEl.append(readBgHead, readBgRows);
  readActEl.after(readBgEl);
  let readBgList = []; let readBgSig = ''; let readBgFetching = false; let readBgAt = 0; let readBgGen = 0;
  function readBgClear() { readBgGen++; readBgList = []; readBgSig = ''; readBgFetching = false; readBgAt = 0; readBgRows.replaceChildren(); readBgEl.hidden = true; }
  function readBgRowEl(a) {
    const li = el('div', 'read-bg-row');
    const nm = el('span', 'read-bg-n', a.desc || a.type); if (a.desc && a.type !== 'general-purpose') nm.append(el('span', 'read-bg-t', a.type)); // 흔한 기본 종류는 되풀이하지 않는다
    const kind = READ_ACT_KINDS.includes(a.kind) ? a.kind : ''; const mcp = kind ? null : Lib.actMcpName(a.tool);
    const hb = a.tool === 'SubagentHandback'; // 에이전트가 끝에 보고를 넘기는 도구(맥 2.1.339 에서 확인)
    const verb = hb ? T('read.bg.handback') : a.n > 0 ? (kind ? T('read.k.' + kind) : mcp ? mcp.server : String(a.tool || '')) : T('read.bg.idle'); // 동작어(굵게)와 대상
    const rest = !hb && a.n > 0 ? (mcp ? readActWhat(a, mcp) : (a.sum || '')) : '';
    const sp = el('span', 'read-bg-s'); sp.append(el('b', '', verb)); if (rest) sp.append(document.createTextNode(' ' + rest));
    const what = verb + (rest ? ' ' + rest : '');
    const ms = el('span', 'read-bg-ms', ''); ms.dataset.at = String(a.at); ms.textContent = readActDurText(Math.max(0, Date.now() - a.at));
    li.append(nm, sp, ms); nm.title = sp.title = (a.desc ? a.desc + ' · ' : '') + a.type + ' · ' + what; return li;
  }
  function readBgRender() {
    const on = readCurOn && !detailOpen && readBgList.length > 0;
    if (!on) { if (!readBgEl.hidden) readFollow(() => { readBgEl.hidden = true; readBgSig = ''; }); return; }
    const sig = JSON.stringify(readBgList.map((a) => [a.id, a.type, a.desc, a.kind, a.tool, a.sum, a.n])) + '|' + lang;
    if (sig === readBgSig && !readBgEl.hidden) { for (const n of readBgRows.querySelectorAll('.read-bg-ms[data-at]')) { const t = readActDurText(Math.max(0, Date.now() - Number(n.dataset.at))); if (n.textContent !== t) n.textContent = t; } return; }
    readFollow(() => {
      readBgSig = sig; readBgEl.hidden = false; readBgEl.setAttribute('aria-label', T('read.bg.aria'));
      readBgHead.textContent = T('read.bg.head', { n: readBgList.length });
      readBgRows.replaceChildren(...readBgList.map(readBgRowEl));
    });
  }
  async function readBgFetch() { // 2초에 한 번. 화면이 꺼져 있으면 부르지 않는다
    if (readBgFetching || !activeId || readCurId !== activeId || !readCurOn || detailOpen) { readBgRender(); return; }
    if (Date.now() - readBgAt < 2000) { readBgRender(); return; }
    const id = activeId; const gen = readBgGen; readBgFetching = true; readBgAt = Date.now(); let res = null;
    try { res = await window.maru.agentsGet(id); } catch (x) { res = null; } finally { if (gen === readBgGen) readBgFetching = false; }
    if (gen !== readBgGen || id !== activeId || !readCurOn) return;
    const list = res && Array.isArray(res.list) ? res.list.filter((a) => a && typeof a.id === 'string' && typeof a.type === 'string' && Number.isFinite(a.at)) : [];
    readBgList = list.slice(0, 8); readBgRender();
  }
  new ResizeObserver(() => { if (readTail) readTailPin(); }).observe(readList); // 목록 높이가 늦게 바뀐다(mermaid 프레임·작은 그림·접힘): 끝 따라가기 중이면 맨 아래를 다시 맞춘다
  function readFollow(fn) { const near = !readEl.hidden && readNearBottom(); const h0 = readBody.scrollHeight; fn(); if (near && !readEl.hidden && readBody.scrollHeight !== h0) readBody.scrollTop = readBody.scrollHeight; } // 맨 아래 근처를 보고 있을 때만 자란 만큼 따라간다(위로 올려 읽는 중이면 건드리지 않는다)
  const readActDurText = (ms) => { const d = Lib.actDur(ms); return T(d.key, d.params); };
  let readActQ = ''; let readActGen = 0; // 대화의 마지막 질문 시각(바뀌면 받아 둔 활동을 비운다) / 받기 세대(비운 뒤 늦게 온 옛 응답을 버린다)
  function readActClear() { readActGen++; readActQ = ''; readActFetching = false; readActKey = ''; readActItems = []; readActPast = []; readActMore = 0; readActSumKey = null; readActOpen = false; readSumOpen.clear(); readActSig = ''; readActRows.replaceChildren(); readActEl.hidden = true; readBuildReset(); readActLastSignal = 0; readLiveChangedAt = 0; readActFold = Lib.buildSigFold(null); readLiveFold = Lib.buildSigFold(null); }
  function readActLive() { // 활동 상자를 보이는가: 읽기 화면이 켜져 있고 세션이 작업 중·답 대기. 마지막 항목이 답변이어도 보인다(답변 뒤에 질문 없이 다시 일한다). 판정은 Lib.actLiveShow
    if (!readCurOn || detailOpen || !readItems.length) return false;
    return Lib.actLiveShow(readItems, readUx(), Date.now());
  }
  const readActLastAssistant = () => { const l = readItems[readItems.length - 1]; return !!l && l.role === 'assistant'; };
  function readActWhat(it, mcp) { const sm = typeof it.sum === 'string' ? it.sum : ''; return mcp ? mcp.action + (sm ? ' · ' + sm : '') : sm; } // 요약 칸의 글
  function readActRowEl(it, live) { // 한 줄. 상태·종류 이름·요약·걸린 시간. kind 는 정해진 값일 때만 클래스에 쓴다. live: 살아 있는 상자의 줄(끝난 턴의 끝나지 않은 줄은 진행 중이 아니라 중립 표시)
    const st = it.err ? 'err' : it.done ? 'ok' : live ? 'run' : 'none';
    const li = el('div', 'read-act-row is-' + st); const s = el('span', 'read-act-st is-' + st, st === 'err' ? '!' : st === 'ok' ? '✓' : st === 'none' ? '–' : '●');
    s.setAttribute('role', 'img'); s.setAttribute('aria-label', T('read.st.' + st));
    const kind = READ_ACT_KINDS.includes(it.kind) ? it.kind : ''; const mcp = kind ? null : Lib.actMcpName(it.tool); // MCP 도구: 종류 칸에는 서버, 요약 칸에는 동작과 요약(R44)
    const kl = el('span', 'read-act-k' + (kind ? ' k-' + kind : mcp ? ' k-mcp' : ''), kind ? T('read.k.' + kind) : mcp ? mcp.server : String(it.tool || ''));
    const sum = el('span', 'read-act-s', readActWhat(it, mcp)); if (mcp) li.title = String(it.tool);
    const ms = el('span', 'read-act-ms', ''); if (it.done) { if (Number.isFinite(it.ms)) ms.textContent = readActDurText(it.ms); } else if (live && Number.isFinite(it.at)) { ms.dataset.at = String(it.at); ms.textContent = readActDurText(Date.now() - it.at); }
    li.append(s, kl, sum, ms); return li;
  }
  function readActListEl(open, onToggle, noFold, src, live) { // 앞의 N개 접힘 줄 + 최근 줄들. noFold: 접기 단추 없이 전부(요약을 펼친 곳). src: 그릴 활동(없으면 받아 둔 전부)
    const list = Array.isArray(src) ? src : readActItems; const w = Lib.actWindow(list, Array.isArray(src) ? 0 : readActMore, open, 8); const host = el('div', 'read-act-list');
    if (!noFold && (w.folded > 0 || (open && list.length > 8))) {
      const b = el('button', 'read-act-fold', open ? T('read.act.less') : T('read.act.fold', { n: w.folded })); b.type = 'button'; b.setAttribute('aria-expanded', String(open));
      if (!open) b.setAttribute('aria-label', T('read.act.fold.aria', { n: w.folded }));
      b.addEventListener('click', () => { if (modalOpen()) return; onToggle(!open); }); host.append(b);
    }
    const rows = el('div', 'read-act-rows'); for (const it of w.shown) rows.append(readActRowEl(it, live === true)); host.append(rows); return host;
  }
  const readActLiveItems = () => Lib.actLiveItems(readActItems, readItems) || []; // 작업 중 상자는 마지막 항목 뒤의 활동만 쓴다(질문이면 그 시각 - 1초부터, 답변이면 그 시각부터. 앞 턴의 활동을 보이지 않는다)
  function readActClock() { // 매초: 지난 시간 글자만 고친다(줄을 다시 만들지 않는다). 살아 있는 활동 상자 안의 줄만
    if (readActEl.hidden) return;
    for (const n of readActEl.querySelectorAll('.read-act-ms[data-at]')) { const at = Number(n.dataset.at); if (Number.isFinite(at)) { const t = readActDurText(Date.now() - at); if (n.textContent !== t) n.textContent = t; } }
    readBuildTick();
  }
  function readActRender(follow) { // 멱등. 보일 때만 그리고, 줄 목록은 활동 key·펼침이 바뀔 때만 다시 만든다
    const live = readActLive(); const ux = readUx();
    const apply = () => {
      if (!live) { const was = !readActEl.hidden; if (was) { readActEl.hidden = true; readActSig = ''; readBuildReset(); } readActOpen = false; readActSetExpanded(false); if (was) readSumRefresh(); return; } // 상자가 꺼지는 순간 요약 칸을 다시 만든다(턴이 끝났는데 대화 key 가 그대로면 다시 그리지 않으므로)
      const shown = readActEl.hidden; readActEl.hidden = false; readActEl.setAttribute('aria-label', T('read.act.aria'));
      if (shown) readSumRefresh(); // 상자가 켜지는 순간에도 요약 칸을 다시 만든다(답변 뒤에 다시 일할 때 그 답변의 요약 줄을 거둔다)
      const mine = readActLiveItems();
      const sig = readActKey + '|' + mine.length + '|' + (readActOpen ? 1 : 0) + '|' + readActMore + '|' + lang;
      if (sig !== readActSig) {
        readActSig = sig; readActRows.replaceChildren();
        if (mine.length) readActRows.append(readActListEl(readActOpen, (o) => { readFollow(() => { readActOpen = o; readActRender(false); }); }, false, mine, true));
      }
      readActClock();
    };
    if (follow === false) apply(); else readFollow(apply);
  }
  async function readActFetch() {
    if (readActFetching || !activeId || readCurId !== activeId || !readCurOn || detailOpen) return;
    const id = activeId; const my = readSeq; const gen = readActGen; const forKey = readKey; readActFetching = true; let res = null;
    try { res = await window.maru.actGet(id, readActKey); } catch (x) { res = null; } finally { if (gen === readActGen) readActFetching = false; }
    if (my !== readSeq || gen !== readActGen || id !== activeId || !readCurOn) return;
    if (!res || typeof res !== 'object' || typeof res.key !== 'string') return;
    if (Number.isFinite(res.lastSignalAt) && res.lastSignalAt >= 0) { readActLastSignal = res.lastSignalAt; readActFold = Lib.buildSigFold(readActFold, res.lastSignalAt); } // 처음 받은 값은 기준선
    if (!readActLive()) readActSumKey = forKey; // 요약용으로는 대화 key 마다 한 번만 받는다(턴이 끝난 뒤에는 활동이 바뀌지 않는다)
    if (res.same === true || !Array.isArray(res.items)) return;
    readActKey = res.key; readActItems = res.items; readActPast = Array.isArray(res.past) ? res.past : []; readActMore = Number.isInteger(res.more) && res.more > 0 ? res.more : 0;
    if (readActLive()) { readActRender(); if (readUx() === 'waiting') renderReadStatus(); } readSumRefresh(); // 작업 중에도 지난 답변의 요약 칸은 맞춘다(지난 턴 활동이 이 응답으로 온다, R33b) // 답 대기 중이면 상태 줄도 다시 그린다(질문 카드를 띄우지 못한 이유는 활동 기록이 와야 알 수 있다) // 요약만 바뀐 경우: 화면 전체를 다시 그리지 않고 요약 칸만 고친다(readSurfHold 도 건드리지 않는다)
  }
  const readActAborted = () => { // 마지막 항목이 질문인데 세션이 쉬는 중이다(중단·실패)
    if (!readCurOn || detailOpen || !readItems.length || readActLive()) return false;
    const l = readItems[readItems.length - 1]; return !!l && l.role === 'user';
  };
  function readSumRefresh() { // 답변(또는 중단된 마지막 질문) 위·아래의 요약 칸만 다시 만든다. 바뀐 것이 없는 칸은 건드리지 않는다
    const slots = Array.from(readList.querySelectorAll('.read-act-sumslot')); if (!slots.length) return;
    const ch = []; for (const slot of slots) { const n = readSumNode(readSumIdx(slot), slot.dataset.sk || ''); const sig = n ? n.sig : ''; if (slot.dataset.sig !== sig) ch.push([slot, n, sig]); } // 글을 만들기 전에 표지만 비교한다
    if (!ch.length) return;
    readFollow(() => { for (const [slot, n, sig] of ch) { slot.dataset.sig = sig; slot.replaceChildren(); if (n) slot.append(n.mk()); } });
  }
  function readSumIdx(slot) { // 칸이 가리키는 대화 자리. 지난 답변의 노드는 그대로 두고 다시 쓰므로 자리 번호가 아니라 답변 시각(at)으로 다시 찾는다
    const at = slot.dataset.at; if (at === undefined) return Number(slot.dataset.idx);
    for (let i = readItems.length - 1; i >= 0; i--) { const x = readItems[i]; if (x && x.role === 'assistant' && String(x.at) === at) return i; }
    return -1;
  }
  function readSumSlot(idx, sk) { const slot = el('div', 'read-act-sumslot'); slot.dataset.idx = String(idx); const it = readItems[idx]; if (it && it.role === 'assistant') slot.dataset.at = String(it.at); slot.dataset.sk = sk; const n = readSumNode(idx, sk); slot.dataset.sig = n ? n.sig : ''; if (n) slot.append(n.mk()); return slot; }
  function readSumErrText(items) { const c = Lib.actErrCount(items); return c > 0 ? ' · ' + T('read.act.err', { n: c }) : ''; } // 요약 줄 끝의 「· 오류 N」(오류 줄이 있을 때만)
  let readSumMemo = null; // 합친 활동 목록: 두 목록이 그대로면 다시 합치지 않는다(칸마다 부른다)
  function readSumActs() { if (!readSumMemo || readSumMemo.p !== readActPast || readSumMemo.i !== readActItems) readSumMemo = { p: readActPast, i: readActItems, v: Lib.actMergePast(readActPast, readActItems) }; return readSumMemo.v; }
  function readSumNode(idx, sk) { // 대화의 idx 자리에 보일 요약 { el, sig } 또는 null. 답변이면 그 턴의 활동(거른 결과, 지난 턴은 훅이 옮겨 둔 활동에서, R33b), 중단된 마지막 질문이면 질문 뒤의 활동
    const lastIdx = readItems.length - 1; const it = readItems[idx]; if (!it || !Number.isInteger(idx)) return null;
    const kind = idx === lastIdx ? Lib.actSumKind(it, readActLive()) : it.role === 'assistant' ? 'turn' : 'none'; // 마지막 항목은 작업 중 상자가 보이는 동안 요약을 내지 않는다. 지난 답변은 늘 낸다
    const acts = readSumActs();
    if (kind === 'turn') {
      const sum = Lib.actSummary(acts, readItems, idx); if (!sum) return null;
      const turn = Lib.actTurnItems(acts, readItems, idx) || [];
      return { mk: () => readSumEl(sum, turn, T('read.act.sum', { n: sum.count, t: readActDurText(sum.ms) }) + readSumErrText(turn), sk), sig: 'a|' + sum.count + '|' + sum.ms + '|' + Lib.actErrCount(turn) + '|' + (idx === lastIdx ? readActKey : '') + '|' + lang }; // 지난 답변의 칸은 지금 활동이 늘어도 다시 만들지 않는다
    }
    if (kind === 'aborted' && readActAborted()) {
      const since = Lib.actSinceQuestion(readActItems, readItems) || []; if (!since.length) return null;
      return { mk: () => readSumEl({ count: since.length, ms: 0 }, since, T('read.act.aborted', { n: since.length }) + readSumErrText(since), sk), sig: 'q|' + since.length + '|' + Lib.actErrCount(since) + '|' + readActKey + '|' + lang };
    }
    return null;
  }
  function readActPoll() { // 1초 poll: 작업 중·답 대기일 때와 요약이 필요할 때만 활동 기록을 받는다. 그 밖에는 부르지 않는다
    if (!readCurOn || detailOpen) { readBgRender(); return; } // 에이전트 줄은 화면이 꺼지면 숨긴다
    if (readActLive() === readActEl.hidden) { readActRender(); renderReadStatus(); } // 상자를 보일지가 시간으로도 바뀐다(답변 직후 3초): 어긋나 있으면 상자와 상태 줄을 다시 맞춘다
    if (readActLive() || ((readActLastAssistant() || readActAborted()) && readActSumKey !== readKey)) readActFetch();
    readActClock();
    readBgFetch();
  }
  // ---- 답변 짜임(live-surface.md R21): 작업 중 캔버스가 보이던 턴의 답변이 오면 한 번에 놓지 않는다(레퍼런스: A2UI Playground) ----
  //   ① 캔버스 높이에서 답변의 실제 높이까지(0.7~1.2초) 점 격자 상자가 아래로 커지고 ② 커지는 끝이 닿는 블록마다 점선 윤곽이 먼저 놓이고 ③ 다 커지면 위에서부터 블록이 차례로 채워진다
  let readRevealSeen = null; // { id, q, ms, last, h }: 이 질문(q) 동안 작업 중 캔버스가 실제로 보인 시간·높이(readBuildTick 이 매초 모은다). 턴으로 묶어 시각 창에 기대지 않는다
  let readRevealLastKey = null; let readRevealLastId = null; let readRevealing = null; let readRevealPend = null; // 지난 렌더의 마지막 답변 key / 그 작업 공간 / 짜이는 중 { key, node, timers, raf, skipped } / 노드를 기다리는 답변 { key, h, until }
  function readRevealLog(what, extra) { try { if (window.maru && window.maru.readDiag) window.maru.readDiag('reveal ' + what + (extra ? ' ' + extra : '')); } catch (x) { /* 진단 기록은 화면에 영향을 주지 않는다 */ } } // 맥 실제 앱에서 짜임이 왜 안 걸렸는지 data/logs/reveal.log 에 남긴다
  function readRevealStop(redraw, why) {
    const r = readRevealing; if (!r) return; readRevealing = null;
    if (why) readRevealLog('cut', why); // 다 짜이기 전에 끊겼다
    for (const t of r.timers) clearTimeout(t); if (r.raf) cancelAnimationFrame(r.raf);
    const n = r.node; n.classList.remove('read-reveal'); n.style.height = ''; n.style.transition = ''; n.style.transform = '';
    for (const x of n.querySelectorAll('.read-reveal-grid,.read-reveal-ol')) x.remove();
    for (const b of n.querySelectorAll('.rv-b')) b.classList.remove('rv-b', 'rv-in');
    if (redraw && r.skipped) { const st = readBody.scrollTop; readRender(); if (r.pinned) readBody.scrollTop = st; } // 짜이는 동안 건너뛴 갱신(반응 등)을 한 번 그린다. 답변 머리에 멈춰 있었으면 그 자리를 지킨다
  }
  let readRevealSnapNow = null; // 목록을 고치기 직전(readRender)에 잰 캔버스 자리·물결 시점. 상자가 숨기 전에 재야 한다
  function readRevealSnap() { // 캔버스가 보이면 { id, top, left, width, height, p1, p2 }, 아니면 null (live-surface.md R21 격자 넘김)
    if (readBuildEl.hidden || readActEl.hidden || readEl.hidden || document.visibilityState !== 'visible') return null;
    const r = readBuildEl.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null;
    let p1 = 0; let p2 = 0;
    try {
      for (const a of readBuildEl.getAnimations({ subtree: true })) {
        const pe = a.effect && a.effect.pseudoElement; const per = pe === '::before' ? 2800 : pe === '::after' ? 4100 : 0; if (!per) continue;
        if (!a.effect.getComputedTiming || a.effect.getComputedTiming().duration !== per) continue; // 조용함(9초 주기)이면 이어받지 않는다
        const ph = Lib.revealWavePhase(a.currentTime, per); if (pe === '::before') p1 = ph; else p2 = ph;
      }
    } catch (x) { p1 = 0; p2 = 0; } // 물결 시점을 못 읽으면 0
    return { id: readCurId, top: r.top, left: r.left, width: r.width, height: r.height, p1, p2 };
  }
  function readRevealTry(key, h, snap) { // 그 답변의 노드를 찾아 짠다. 노드가 아직 없으면(반응만 먼저 온 답변 등) false
    let wrap = null; for (const n of readList.children) if (n.dataset && n.dataset.ik === key) wrap = n;
    if (!wrap || !wrap.querySelector(':scope > .read-a')) return false;
    try { const why = readReveal(wrap, key, snap || h); readRevealLog(why || 'start', 'h=' + Math.round(snap ? snap.height : h) + (snap ? ' hand' : '')); } catch (x) { readRevealStop(false); readRevealLog('error', x && typeof x.name === 'string' ? x.name.slice(0, 40) : 'unknown'); }
    return true;
  }
  function readRevealCheck(hidden) {
    const lastIt = readItems[readItems.length - 1];
    const key = lastIt && lastIt.role === 'assistant' && Number.isFinite(lastIt.at) ? readCurId + ':' + String(lastIt.at) : null;
    if (readRevealLastId !== readCurId) { readRevealStop(false); readRevealLastId = readCurId; readRevealLastKey = key; readRevealPend = null; return; } // 작업 공간을 옮기거나 처음 그릴 때는 짜지 않는다
    if (key === readRevealLastKey) { // 같은 답변: 노드를 기다리던 중이면 다시 찾는다(4초까지)
      const p = readRevealPend; if (!p || p.key !== key || hidden) return;
      if (Date.now() > p.until) { readRevealPend = null; readRevealLog('skip', 'no-node'); return; }
      if (readRevealTry(key, p.h, null)) readRevealPend = null; // 다시 찾을 때는 캔버스가 이미 숨었다: 잰 값을 쓰지 않고 옛 동작으로(R21b)
      return;
    }
    readRevealStop(false, readRevealing ? 'next-answer' : ''); readRevealLastKey = key; readRevealPend = null;
    if (!key) return; // 질문이 왔다: 모은 시간은 그 질문의 턴에서 새로 센다(readBuildTick)
    const verdict = Lib.revealVerdict(readRevealSeen, readCurId, Lib.readLastQKey(readItems), Date.now()); const seen = readRevealSeen;
    if (verdict !== 'ok') { if (verdict !== 'unseen' && verdict !== 'other-turn') readRevealLog('skip', verdict); return; } // 캔버스를 1.5초 넘게 본 적이 없는 답변(지난 기록·바로 끝난 턴·돌아온 직후)은 그대로 놓는다
    readRevealSeen = null; // 이 턴의 짜임은 한 번만
    if (hidden) { readRevealLog('skip', 'hidden'); return; }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { readRevealLog('skip', 'reduced-motion'); return; }
    const snap = readRevealSnapNow && readRevealSnapNow.id === readCurId ? readRevealSnapNow : null;
    if (!readRevealTry(key, seen.h, snap)) readRevealPend = { key, h: seen.h, until: Date.now() + 4000 };
  }
  function readReveal(wrap, key, from) { // from: 캔버스 높이(숫자, 옛 동작) 또는 readRevealSnap() 값(격자 넘김)
    readRevealStop(false);
    const snap = from && typeof from === 'object' ? from : null; const fromH = snap ? snap.height : from;
    const box = wrap.querySelector(':scope > .read-a'); if (!box) return 'skip no-box';
    const H = wrap.offsetHeight; if (H < 48) return 'skip small';
    const blocks = []; const add = (n) => { if (blocks.length < 30 && n.offsetHeight > 0) blocks.push(n); };
    for (const c of Array.from(box.children)) { if (c.offsetHeight > 220 && c.children.length > 1 && c.children.length <= 30) { for (const k of Array.from(c.children)) add(k); } else add(c); } // 큰 블록(화면 블록 등)은 한 단계 안의 부품으로
    if (!blocks.length) return 'skip no-blocks';
    const wr = wrap.getBoundingClientRect(); const start = Math.max(24, Math.min(Number(fromH) || 160, H - 1));
    const G = Math.round(Math.min(1200, Math.max(700, 450 + (H - start) * 0.6))); // 커지는 시간: 높이에 맞춰 0.7~1.2초
    const geo = blocks.map((b) => { const r = b.getBoundingClientRect(); return { b, top: r.top - wr.top, left: r.left - wr.left, w: r.width, h: r.height }; });
    const r = { key, node: wrap, timers: [], raf: 0, skipped: false, pinned: false }; readRevealing = r;
    wrap.classList.add('read-reveal'); const grid = el('div', snap ? 'read-reveal-grid hand' : 'read-reveal-grid'); grid.setAttribute('aria-hidden', 'true'); wrap.append(grid);
    if (snap) { grid.style.setProperty('--rv-p1', snap.p1 + 'ms'); grid.style.setProperty('--rv-p2', snap.p2 + 'ms'); } // 물결을 캔버스가 멈춘 시점에서 잇는다
    const T0 = 120; let endT = 0;
    geo.forEach((g, i) => {
      g.b.classList.add('rv-b');
      const reach = Math.round(G * Math.min(1, Math.max(0, (g.top + Math.min(g.h, 24) - start) / Math.max(1, H - start)))); // 커지는 아래 끝이 블록 머리에 닿는 때
      const fill = G + T0 + Math.min(i * 90, 1200);
      const ol = el('span', 'read-reveal-ol'); ol.setAttribute('aria-hidden', 'true');
      if (snap) ol.classList.add('dots'); // 바깥 격자가 흐려져도 블록 자리는 점으로 남는다
      ol.style.top = g.top + 'px'; ol.style.left = g.left + 'px'; ol.style.width = g.w + 'px'; ol.style.height = g.h + 'px'; wrap.append(ol);
      r.timers.push(setTimeout(() => ol.classList.add('on'), reach), setTimeout(() => { g.b.classList.add('rv-in'); ol.classList.remove('on'); }, fill));
      endT = Math.max(endT, fill + 460);
    });
    wrap.style.height = start + 'px'; void wrap.offsetHeight; // 캔버스 높이에서 시작
    wrap.style.transition = 'height ' + G + 'ms cubic-bezier(.45,.05,.25,1)'; wrap.style.height = H + 'px'; // 처음부터 튀어 오르지 않게 천천히 시작해 고르게 커진다
    let hz = null; // 격자 넘김: 답변 노드 위쪽을 캔버스가 있던 화면 자리에 맞춘다(스크롤 한 번, 막혀 남는 차이는 translateY 로 G 동안 0 으로)
    if (snap) {
      const wt = wrap.getBoundingClientRect(); const sc = readBody.scrollTop;
      hz = Lib.revealHandoffScroll(snap.top, wt.top, sc, readBody.scrollHeight - readBody.clientHeight);
      if (hz.scrollTo !== sc) readBody.scrollTop = hz.scrollTo;
      if (hz.residual) { wrap.style.transform = 'translateY(' + (-hz.residual) + 'px)'; }
      const gb = Lib.revealGridBox(snap.left, snap.width, wt.left, wt.width);
      if (gb) { grid.style.right = 'auto'; grid.style.left = gb.left + 'px'; grid.style.width = gb.width + 'px'; }
      void wrap.offsetHeight;
      if (hz.residual) { wrap.style.transition += ', transform ' + G + 'ms cubic-bezier(.45,.05,.25,1)'; wrap.style.transform = 'translateY(0)'; }
      if (gb) { grid.style.transition = 'left ' + G + 'ms cubic-bezier(.45,.05,.25,1), width ' + G + 'ms cubic-bezier(.45,.05,.25,1), opacity 300ms ease'; grid.style.left = '0px'; grid.style.width = wt.width + 'px'; }
    }
    r.timers.push(setTimeout(() => grid.classList.add('out'), G + T0), setTimeout(() => grid.classList.add('gone'), Math.max(G + T0 + 300, endT - 460)), setTimeout(() => readRevealStop(true), endT));
    let follow = readNearBottom(); let setTo = null; const t1 = performance.now() + G + 60;
    const step = () => { // 커지는 끝을 따라 내려가되 답변 머리가 화면 위에 닿으면 멈춘다(긴 답은 처음부터 읽게). 사용자가 스크롤을 움직이면 따라가지 않는다
      if (readRevealing !== r) return;
      if (!wrap.isConnected) { readRevealStop(false, 'detached'); return; }
      if (follow && setTo !== null && Math.abs(readBody.scrollTop - setTo) > 2) follow = false;
      if (follow) {
        const wr2 = wrap.getBoundingClientRect(); const br = readBody.getBoundingClientRect(); const st = readBody.scrollTop;
        const head = st + (wr2.top - br.top) - 8; const max = readBody.scrollHeight - readBody.clientHeight; if (head < max) r.pinned = true;
        // 넘김(hz)이면 캔버스 자리에서 아래로 커지게 둔다: 커지는 끝이 화면 아래에 닿을 때만 내려가고, 머리가 위에 닿으면 멈춘다. 옛 동작은 끝을 바로 따라간다
        const to = hz ? Math.min(head, Math.max(st, st + (wr2.bottom - br.bottom))) : head;
        readBody.scrollTop = Math.max(0, Math.min(max, to)); setTo = readBody.scrollTop;
      }
      if (performance.now() < t1) r.raf = requestAnimationFrame(step); else r.raf = 0;
    };
    r.raf = requestAnimationFrame(step);
  }
  // ---- 설계도 캔버스(.read-build, R33): 터미널 글을 그리지 않는다. 선·글 표지는 일이 실제로 움직였다는 신호가 올 때만 놓인다 ----
  const readCalmMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function readBuildMarkDrop(m) { for (const t of m.timers) clearTimeout(t); m.node.remove(); const i = readBuildMarks.indexOf(m); if (i >= 0) readBuildMarks.splice(i, 1); }
  function readBuildClear() { // 파문을 모두 걷는다(턴이 바뀜·조용함·숨김)
    for (const m of readBuildMarks.slice()) readBuildMarkDrop(m);
  }
  function readBuildReset() { // 턴이 바뀌거나 상자가 꺼질 때: 표지·단계·글을 처음으로
    readBuildClear(); readBuildSig = null; readBuildTurn = null; readBuildPhaseKey = ''; readBuildEl.setAttribute('aria-hidden', 'true');
    readBuildEl.classList.remove('quiet', 'long'); readBuildEl.hidden = false;
    readActSetExpanded(false); readBuildSr.textContent = ''; // 턴이 바뀌면 한 일 목록은 접힌다(펼침은 저장하지 않는다)
  }
  function readBuildSignal() { // 신호가 왔다: 빈 칸에서 점이 동그랗게 퍼지는 파문 하나(글 없음, 1.6초). 4개를 넘으면 가장 오래된 것을 걷는다
    if (readBuildEl.hidden || readCalmMotion()) return; // 조용하던 중의 신호도 파문을 놓는다(같은 틱에서 단계가 조용함을 푼다)
    while (readBuildMarks.length >= Lib.BUILD_MARKS_MAX) readBuildMarkDrop(readBuildMarks[0]);
    const cell = Lib.buildCellPick(readBuildMarks.map((m) => m.cell)); if (cell < 0) return;
    const node = el('span', 'read-build-ripple'); const col = cell % Lib.BUILD_COLS; const row = Math.floor(cell / Lib.BUILD_COLS); // 캔버스 전체를 덮는 밝은 점 층에 둥근 고리 마스크를 씌워 퍼지게 한다(점이 격자에 맞는다)
    node.style.setProperty('--rx', ((col + 0.5) / Lib.BUILD_COLS * 100).toFixed(2) + '%'); node.style.setProperty('--ry', ((row + 0.5) / Lib.BUILD_ROWS * 100).toFixed(2) + '%');
    readBuildEl.append(node); const m = { node, cell, timers: [] }; readBuildMarks.push(m);
    m.timers.push(setTimeout(() => readBuildMarkDrop(m), 1700));
  }
  function readBuildTick() { // 활동 상자가 보일 때 매초와 활동을 받을 때마다. 블록은 신호 서명이 바뀔 때만 건드리고, 매초는 글자만 바꾼다
    if (readActEl.hidden) return;
    const last = readItems[readItems.length - 1]; const tk = last ? String(last.role) + ':' + String(last.at) : '';
    if (tk !== readBuildTurn) { readBuildReset(); readBuildTurn = tk; }
    const mine = readActLiveItems(); const info = Lib.buildItemsInfo(mine); const now = Date.now();
    const from = Lib.actLiveFrom(readActItems, readItems); const base = from !== null ? from : (last && Number.isFinite(last.at) ? last.at * 1000 : 0);
    const hasSurf = Lib.buildHasSurf(readItems, readLiveSurf.map((x) => x.at)); // 지금 진행 중인 턴에 살아 있는 서피스가 있으면 진짜 화면이 그 자리에서 짜인다(마지막이 답변이면 이전 턴 것은 치지 않는다)
    const calm = readUx() === 'waiting' || readSessSrc() === 'precompact'; // 권한·질문 대기와 압축 중에는 골격도 조용함 글도 내지 않는다
    const sigAt = Math.max(base, info.last, readActLastSignal >= base ? readActLastSignal : 0, readLiveChangedAt >= base ? readLiveChangedAt : 0);
    const sig = [mine.length, info.done, readActFold.n, readLiveFold.n].join('|'); // 기준선을 지난 뒤의 변화만 센다
    if (readBuildSig === null) { readBuildSig = sig; } // 처음 본 상태는 기준선일 뿐 신호가 아니다(표지를 놓지 않는다)
    else if (sig !== readBuildSig) { readBuildSig = sig; readBuildSignal(); } // 신호마다 파문 하나(도구 이름·시간 글은 내지 않는다)
    const ph = calm ? { long: false, quiet: false, quietLong: false, quietSec: 0 } : Lib.buildPhase({ now, turnAt: from !== null ? from : (base || null), lastSignalAt: sigAt, running: info.running });
    const hide = calm || hasSurf; const key = [hide ? 1 : 0, ph.long ? 1 : 0, ph.quiet ? 1 : 0, ph.quietLong ? 1 : 0, lang].join('');
    if (key !== readBuildPhaseKey) { // 단계의 경계를 넘을 때만 클래스와 줄을 바꾼다
      readBuildPhaseKey = key;
      readFollow(() => {
        readBuildEl.hidden = hide; if (hide || ph.quiet) readBuildClear();
        readBuildEl.classList.toggle('quiet', ph.quiet); readBuildEl.classList.toggle('long', ph.quietLong);
        const stg = Lib.buildStage(ph, hide); // 스크린 리더용 문구는 단계가 바뀔 때만(시간 없음)
        readBuildSr.textContent = stg === 3 ? T('read.act.long') : stg === 2 ? T('read.act.quietsr') : stg === 1 ? T('read.act.tools', { n: mine.length }) : '';
      });
    }
    const saskOn = !!readSaskCur() || readConnAsking(); const hd = Lib.actHead({ wait: readUx() === 'waiting' || saskOn, ph, n: mine.length }); // 입력 부품 카드가 기다리면(live-surface R34) 확인 대기처럼 캔버스를 숨긴다 // 머리 한 줄: 단계별 글(매초 「N초 전」만 바뀐다). 확인 대기면 캔버스를 숨기고(hide) 확인은 권한 카드가 맡는다
    const ht = hd.kind === 'wait' ? T(saskOn ? 'read.sask.wait' : 'read.act.head.wait') : hd.kind === 'long' ? T('read.act.long') : hd.kind === 'quiet' ? T('read.act.head.quiet', { t: readActDurText(hd.sec * 1000) }) : hd.kind === 'work' ? T('read.act.head.work', { n: hd.n }) : T('read.act.head.think');
    if (readActT.textContent !== ht) readActT.textContent = ht;
    const ec = Lib.actErrCount(mine); const et = ec > 0 ? T('read.act.err', { n: ec }) : ''; if (readActErr.textContent !== et) readActErr.textContent = et;
    readActStepsPaint();
    if (!readBuildEl.hidden && !readActEl.hidden && document.visibilityState === 'visible') readRevealSeen = Lib.revealSeenStep(readRevealSeen, readCurId, Lib.readLastQKey(readItems), Date.now(), readBuildEl.offsetHeight); // 답변 짜임(R21): 이 질문 동안 캔버스가 보인 시간과 그 높이를 모은다
  }
  // ---- 터미널의 선택 창 카드: 터미널 화면의 ❯ 선택 창을 Lib.termMenu 로 읽어 카드로 그린다. 터미널에서 온 글은 textContent 로만 넣는다.
  // 선택지를 누르면 main(read:menu-pick)이 화면을 다시 확인하고 방향키와 Enter 만 쓴다. 권한 확인 창은 termMenu 가 거른다 ----
  let readMenuTimer = null; let readMenuKey = ''; let readMenuBusy = false; let readMenuBusyId = ''; let readMenuErr = ''; let readMenuRefs = null; // 보내는 중(readMenuBusyId)과 오류 문구는 누른 작업 공간의 것이다
  const readMenuEl = el('section', 'read-menu'); readMenuEl.hidden = true; readMenuEl.setAttribute('role', 'group');
  $('read-ask').after(readMenuEl);
  const readMenuWant = () => readCurOn && !readEl.hidden && !readEndedFlag();
  // ---- 세션 화면 카드: 카드로 읽지 못한 질문·확인 창을 터미널 대신 읽기 화면 안에서 보이고 키 단추로 답한다(app/CLAUDE.md 제품 전제) ----
  // 저절로 뜨는 때: 답 대기인데 질문·권한·선택 카드가 없다. 「화면 보고 답하기」·「화면 보기」를 누르면 닫을 때까지 뜬다. 닫으면 다음 답 대기까지 저절로 뜨지 않는다
  const readScreenEl = el('section', 'read-menu read-screen'); readScreenEl.hidden = true; readScreenEl.setAttribute('role', 'group');
  readMenuEl.after(readScreenEl);
  let readScreenOpenId = ''; const readScreenShut = new Set(); let readScreenSig = ''; let readScreenRefs = null; let readScreenErr = false;
  // 「세션 화면」 카드에서 확인하라는 안내(app/CLAUDE.md 제품 전제: 터미널 대신 읽기 화면 안의 카드)
  const READ_SCREEN_NOTE_KEYS = ['force-screen', 'force-unsent', 'draft', 'first-screen', 'first-unsent', 'slash-screen', 'slash-unsent', 'queuebox', 'stop-unsure', 'stop-queued', 'stop-send-screen', 'stop-send-unsent', 'stop-draft', 'stop-screen', 'busy-screen', 'busy-unsent', 'img-screen', 'img-unsent', 'touched-rc', 'touched-meet', 'touched-drop', 'touched-sub'];
  function readScreenTerm() { const e = terms.get(readCurId); return e && e.term ? e.term : null; }
  function readScreenBuild() {
    const refs = { pre: null, input: null, err: null };
    const head = el('div', 'read-menu-head'); head.append(el('span', 'read-menu-title', T('read.screen.title')), el('span', 'read-menu-meta', T('read.screen.src')));
    const body = el('div', 'read-menu-body');
    refs.pre = el('pre', 'read-screen-pre'); refs.pre.setAttribute('aria-live', 'off'); body.append(refs.pre);
    const keys = el('div', 'read-screen-keys'); keys.setAttribute('role', 'group'); keys.setAttribute('aria-label', T('read.screen.keys.aria'));
    for (const k of Lib.SCREEN_KEYS) { const b = el('button', 'btn sm read-screen-key', T('read.screen.key.' + k)); b.type = 'button'; b.setAttribute('aria-label', T('read.screen.key.' + k + '.aria')); b.addEventListener('click', () => { readScreenKey(k); }); keys.append(b); }
    body.append(keys);
    const row = el('div', 'read-screen-type');
    refs.input = el('input', 'read-screen-in'); refs.input.type = 'text'; refs.input.maxLength = 500; refs.input.autocomplete = 'off'; refs.input.spellcheck = false; refs.input.placeholder = T('read.screen.type.ph'); refs.input.setAttribute('aria-label', T('read.screen.type.ph'));
    const put = el('button', 'btn sm', T('read.screen.type')); put.type = 'button'; put.addEventListener('click', readScreenType);
    refs.input.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; e.preventDefault(); if (!e.repeat) readScreenType(); });
    row.append(refs.input, put); body.append(row);
    const foot = el('div', 'read-menu-foot'); const cb = el('button', 'btn read-menu-term', T('read.screen.close')); cb.type = 'button'; cb.addEventListener('click', readScreenClose);
    foot.append(el('p', 'read-menu-note', T('read.screen.foot')), cb);
    refs.err = el('p', 'read-menu-err', T('read.screen.err')); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readScreenEl.setAttribute('aria-label', T('read.screen.title'));
    readScreenEl.replaceChildren(head, body, foot, refs.err); readScreenRefs = refs; readScreenSig = '';
  }
  function readScreenWrite(data, esc) {
    const id = readCurId; if (modalOpen() || !id || id !== activeId || !data) return false;
    try { if (esc) window.maru.ptyEsc(id); window.maru.ptyWrite(id, data); } catch (x) { return false; }
    setTimeout(() => { if (readCurId === id) readScreenTick(); }, 150); return true;
  }
  function readScreenKey(k) { const t = readScreenTerm(); const ok = readScreenWrite(Lib.screenKeySeq(k, !!(t && t.modes && t.modes.applicationCursorKeysMode)), k === 'esc'); readScreenErr = !ok; readScreenPaint(); }
  function readScreenType() {
    const r = readScreenRefs; if (!r) return;
    const s = Lib.screenTypeText(r.input.value); if (!s) return;
    const ok = readScreenWrite(s, false); readScreenErr = !ok; if (ok) r.input.value = ''; readScreenPaint();
  }
  function readScreenPaint() {
    const r = readScreenRefs; if (!r) return;
    const t = readScreenTerm(); let lines = [];
    try { lines = t ? Lib.screenCard({ lines: termScreenLines(t) }).lines : []; } catch (x) { lines = []; }
    const sig = lines.join('\n'); if (sig !== readScreenSig) { readScreenSig = sig; r.pre.textContent = sig || T('read.screen.empty'); }
    r.err.hidden = !readScreenErr;
  }
  function readScreenHide() { readScreenRefs = null; readScreenSig = ''; readScreenErr = false; if (!readScreenEl.hidden) { readScreenEl.replaceChildren(); readScreenEl.hidden = true; } }
  // 부른 곳: 「화면 보고 답하기」, 카드의 「화면 보기」, 입력창 안내의 「화면 보기」, 원격 켜기
  function readScreenShow() {
    if (!readCurId || readCurId !== activeId) return;
    readScreenOpenId = readCurId; readScreenShut.delete(readCurId);
    readScreenTick();
    if (readScreenEl.hidden) return;
    try { readScreenEl.scrollIntoView({ block: 'nearest' }); } catch (x) { /* 무시 */ }
  }
  function readScreenClose() { readScreenOpenId = ''; readScreenShut.add(readCurId); readScreenHide(); try { readTa.focus(); } catch (x) { /* 무시 */ } }
  function readScreenTick() {
    const on = readMenuWant() && !!readCurId;
    const waiting = on && readUx() === 'waiting';
    if (on && !waiting) readScreenShut.delete(readCurId); // 답 대기가 끝나면 다음 대기에는 다시 저절로 뜬다(작업 공간마다 따로 기억한다)
    const want = on && (readScreenOpenId === readCurId || (waiting && !readScreenShut.has(readCurId) && readMenuEl.hidden && !readAskCur()));
    if (!want) { readScreenHide(); return; }
    if (readScreenEl.hidden || !readScreenRefs) readFollow(() => { readScreenBuild(); readScreenEl.hidden = false; });
    readScreenPaint();
  }
  function readMenuRead() {
    if (readDevPerm) return readDevPermCard();
    if (readDevSurvey) return { ok: true, kind: 'survey', q: 'How is Claude doing this session? (optional)', opts: [{ key: '1', label: 'Bad' }, { key: '2', label: 'Fine' }, { key: '3', label: 'Good' }, { key: '0', label: 'Dismiss' }], sig: 'dev' };
    if (readDevMenu) return { ok: true, kind: 'menu', sig: 'dev', head: ['Autocompact now defaults to 400k tokens', '', 'Auto will now compact near 400k tokens instead of 1M. Quality should stay the same for most tasks at lower usage and cost, especially on long sessions.'], opts: ['Apply (all models)', 'Apply (one model only)', 'Keep 1M'], cur: 0, foot: 'Enter to confirm · Esc to close' };
    const e = terms.get(readCurId);
    if (!e || !e.term) return { ok: false };
    try {
      const snap = termSnapNow(e.term);
      const pm = Lib.termPerm(snap);
      if (pm.ok) return { ...pm, kind: 'perm', sig: Lib.termPermSig(pm) };
      const tr = Lib.termTrust(snap);
      if (tr.ok) return { ...tr, kind: 'trust', sig: Lib.termMenuSig(tr) };
      const m = Lib.termMenu(snap);
      if (m.ok) return { ...m, kind: 'menu', sig: Lib.termMenuSig(m) };
      const s = Lib.termSurvey(snap);
      return s.ok ? { ok: true, kind: 'survey', q: s.q, opts: s.opts, sig: s.sig } : { ok: false };
    } catch (x) { return { ok: false }; }
  }
  function readMenuPaint() {
    const r = readMenuRefs; if (!r) return;
    const busy = readMenuBusy && readMenuBusyId === readCurId;
    r.opts.forEach((b, i) => { b.disabled = busy || (r.perm ? !(readPermReady() && Lib.termPermCanPick(r.perm, i)) : false); });
    if (r.wait) r.wait.hidden = !(r.perm && !readPermReady());
    r.err.textContent = readMenuErr === '' ? '' : T('read.menu.' + readMenuErr); r.err.hidden = readMenuErr === '';
  }
  let readPermDoneAt = 0; // 권한 카드의 답이 들어간 시각. 그 뒤 3초 동안은 남은 답 대기 기록의 「터미널에서 답하세요」를 보이지 않는다(거절 뒤 기록이 끊긴 턴으로 읽히기까지 약 1.5초 걸린다)
  const readPermReady = () => readDevPerm || readUx() === 'waiting'; // 훅이 답 대기를 알린 뒤에만 선택지를 누를 수 있다(main 이 기록으로 다시 본다)
  function readPermBuild(m) { // 권한 질문 카드(R35). 터미널에서 온 글은 textContent 로만 넣는다
    const refs = { opts: [], err: null, perm: m, wait: null };
    const head = el('div', 'read-menu-head'); head.append(el('span', 'read-menu-title', T('read.perm.title')), el('span', 'read-menu-meta', T('read.menu.src')));
    const body = el('div', 'read-menu-body');
    if (m.partial) body.append(el('p', 'read-perm-part', T(m.more > 0 ? 'read.perm.partial.n' : 'read.perm.partial', { n: m.more })));
    if (m.title) { const t = el('div', 'read-perm-head'); t.append(el('div', 'read-perm-title', m.title)); if (m.desc.length) t.append(el('div', 'read-perm-desc', m.desc.join('\n'))); body.append(t); }
    if (m.body.length) body.append(el('pre', 'read-perm-body', m.body.join('\n')));
    if (Array.isArray(m.note) && m.note.length) body.append(el('div', 'read-perm-desc read-perm-note', m.note.join('\n'))); // 묻기 규칙 안내(`Rule … says to ask.`)
    body.append(el('div', 'read-menu-text', m.q));
    const mk = (o, i) => {
      const on = i === m.cur;
      const b = el('button', 'read-menu-opt' + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(on));
      const ic = el('span', 'read-menu-ic'); ic.setAttribute('aria-hidden', 'true'); b.append(ic, el('span', 'read-menu-ol read-perm-ol', o.n + '. ' + o.lines.join('\n')));
      b.addEventListener('click', () => { readMenuPick(m, i); });
      refs.opts[i] = b; return b;
    };
    const list = el('div', 'read-menu-opts'); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', T('read.menu.opts.aria'));
    const broad = el('div', 'read-menu-opts'); broad.setAttribute('role', 'radiogroup'); broad.setAttribute('aria-label', T('read.perm.broad'));
    m.opts.forEach((o, i) => { (o.kind === 'broad' ? broad : list).append(mk(o, i)); });
    body.append(list);
    if (broad.childElementCount) { const g = el('div', 'read-perm-broad'); g.append(el('p', 'read-perm-broad-l', T('read.perm.broad')), broad); body.append(g); }
    refs.wait = el('p', 'read-perm-wait', T('read.perm.wait')); refs.wait.hidden = true; body.append(refs.wait);
    const foot = el('div', 'read-menu-foot'); const tb = el('button', 'btn read-menu-term', T('read.screen.open')); tb.type = 'button';
    tb.addEventListener('click', () => { if (modalOpen()) return; readScreenShow(); });
    foot.append(el('p', 'read-menu-note', T('read.perm.foot')), tb);
    refs.err = el('p', 'read-menu-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readMenuEl.setAttribute('aria-label', T('read.perm.title')); readMenuErr = '';
    readMenuEl.replaceChildren(head, body, foot, refs.err); readMenuRefs = refs; readMenuPaint();
  }
  function readTrustBuild(m) { // 폴더 신뢰 질문 카드(R19a). 기본으로 골라진 답은 없다. 경로는 세션 화면에서 읽은 글이라 textContent 로만 넣는다
    const refs = { opts: [], err: null }; const repo = m.what === 'repository'; // 저장소의 아래 폴더에서 열면 저장소 전체를 신뢰할지 묻는다
    const head = el('div', 'read-menu-head'); head.append(el('span', 'read-menu-title', T('read.trust.title')), el('span', 'read-menu-meta', T('read.menu.src')));
    const body = el('div', 'read-menu-body');
    body.append(el('div', 'read-menu-text', T(repo ? 'read.trust.q.repo' : 'read.trust.q')), el('pre', 'read-perm-body', m.path), el('div', 'read-perm-desc', T('read.trust.desc')));
    if (m.extra) body.append(el('div', 'read-perm-part', m.extra)); // 세션 화면에 더 적힌 경고는 원문 그대로 보인다
    const list = el('div', 'read-menu-opts'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', T('read.menu.opts.aria'));
    for (const i of [m.yes, 1 - m.yes]) {
      const b = el('button', 'read-menu-opt', T(i !== m.yes ? 'read.trust.no' : repo ? 'read.trust.yes.repo' : 'read.trust.yes')); b.type = 'button';
      b.addEventListener('click', () => { readMenuPick(m, i); });
      list.append(b); refs.opts[i] = b;
    }
    body.append(list);
    refs.err = el('p', 'read-menu-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readMenuEl.setAttribute('aria-label', T('read.trust.title')); readMenuErr = '';
    const foot = el('div', 'read-menu-foot'); foot.append(el('p', 'read-menu-note', T('read.trust.foot')));
    readMenuEl.replaceChildren(head, body, foot, refs.err); readMenuRefs = refs; readMenuPaint();
  }
  function readMenuBuild(m) {
    readMenuEl.classList.toggle('perm', m.kind === 'perm' || m.kind === 'trust');
    if (m.kind === 'perm') { readPermBuild(m); return; }
    if (m.kind === 'trust') { readTrustBuild(m); return; }
    const sv = m.kind === 'survey'; const refs = { opts: [], err: null };
    const head = el('div', 'read-menu-head'); head.append(el('span', 'read-menu-title', T(sv ? 'read.survey.title' : 'read.menu.title')), el('span', 'read-menu-meta', T('read.menu.src')));
    const body = el('div', 'read-menu-body'); body.append(el('div', 'read-menu-text', sv ? m.q : m.head.join('\n')));
    const list = el('div', 'read-menu-opts' + (sv ? ' h' : '')); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', T('read.menu.opts.aria'));
    m.opts.forEach((o, i) => {
      const on = !sv && i === m.cur;
      const b = el('button', 'read-menu-opt' + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(on));
      const ic = el('span', 'read-menu-ic'); ic.setAttribute('aria-hidden', 'true'); b.append(ic, el('span', 'read-menu-ol', sv ? o.label : o));
      b.addEventListener('click', () => { readMenuPick(m, i); });
      list.append(b); refs.opts.push(b);
    });
    body.append(list);
    const foot = el('div', 'read-menu-foot'); const tb = el('button', 'btn read-menu-term', T('read.screen.open')); tb.type = 'button';
    tb.addEventListener('click', () => { if (modalOpen()) return; readScreenShow(); });
    foot.append(el('p', 'read-menu-note', T(sv ? 'read.survey.foot' : 'read.menu.foot')), tb);
    refs.err = el('p', 'read-menu-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readMenuEl.setAttribute('aria-label', T(sv ? 'read.survey.title' : 'read.menu.aria')); readMenuErr = '';
    readMenuEl.replaceChildren(head, body, foot, refs.err); readMenuRefs = refs; readMenuPaint();
  }
  async function readMenuPick(m, i) {
    if (readMenuBusy || modalOpen() || readDevMenu || readDevSurvey || readDevPerm) return;
    const id = readCurId; if (!id || id !== activeId || !readMenuRefs) return;
    const sv = m.kind === 'survey';
    readMenuBusy = true; readMenuBusyId = id; readMenuErr = ''; readMenuPaint();
    let res = null;
    try { res = sv ? await window.maru.readSurveyPick(id, m.opts[i].key, m.sig) : m.kind === 'perm' ? await window.maru.readPermPick(id, i, m.sig) : await window.maru.readMenuPick(id, i, m.sig); } catch (x) { res = null; }
    if (readMenuBusyId === id) { readMenuBusy = false; readMenuBusyId = ''; }
    if (readCurId !== id) return; // 작업 공간이 바뀌었으면 이 응답의 문구는 보이지 않는다
    if (res && res.ok === true) { readMenuErr = ''; if (m.kind === 'perm') readPermDoneAt = Date.now(); }
    else { const r = res && typeof res.reason === 'string' ? res.reason : ''; readMenuErr = r === 'menu-gone' ? 'gone' : r === 'menu-moved' ? 'moved' : r === 'waiting' ? 'waiting' : r === 'perm-gone' ? 'pgone' : r === 'perm-moved' ? 'pmoved' : r === 'perm-notready' ? 'pwait' : r === 'survey-gone' ? 'sgone' : r === 'survey-stay' ? 'sstay' : 'other'; }
    readMenuPaint();
  }
  function readMenuHide() {
    const was = !readMenuEl.hidden; const wasPerm = was && !!(readMenuRefs && readMenuRefs.perm);
    readMenuKey = ''; readMenuErr = ''; readMenuRefs = null; readMenuBusy = false; readMenuBusyId = '';
    if (was) { readMenuEl.replaceChildren(); readMenuEl.hidden = true; }
    if (wasPerm) renderReadInput(); // 권한 카드가 사라지면 입력창 안내도 그때 거둔다
  }
  // 평점 질문(How is Claude doing this session?)을 앱이 0(Dismiss)으로 닫는다. 같은 질문(sig)에 3번까지 해 보고, 모두 실패하면 거짓을 돌려 카드를 보인다
  // 세션 환경의 CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY=1 로 보통은 뜨지 않는다. 이 길은 그 설정 전에 켠 세션·설정이 듣지 않을 때의 대비다
  let readSurveyAutoSig = ''; let readSurveyAutoN = 0; let readSurveyAutoBusy = false; let readSurveyAutoAt = 0;
  function readSurveyAuto(m) {
    const z = Array.isArray(m.opts) ? m.opts.find((o) => o && o.key === '0') : null;
    if (!z) return false;
    const id = readCurId; if (!id || id !== activeId) return true;
    const sig = id + '\u0001' + m.sig;
    if (sig !== readSurveyAutoSig) { readSurveyAutoSig = sig; readSurveyAutoN = 0; }
    if (readSurveyAutoBusy || Date.now() - readSurveyAutoAt < 1200) return true; // main 의 500ms 간격 거절(rate)과 겹치지 않게 띄운다
    if (readSurveyAutoN >= 3) return false;
    readSurveyAutoBusy = true;
    Promise.resolve().then(() => window.maru.readSurveyPick(id, '0', m.sig)).catch(() => null).then((res) => {
      readSurveyAutoBusy = false; readSurveyAutoAt = Date.now();
      if (res && res.ok === true) { readSurveyAutoN = 0; readSurveyAutoSig = ''; } else if (!(res && res.reason === 'rate')) readSurveyAutoN++; // 간격 거절은 시도로 세지 않는다
    });
    return true;
  }
  function readMenuTick() {
    if (!readMenuWant()) { readMenuSync(); return; }
    const m = readAskCur() ? { ok: false } : readMenuRead();
    if (!m.ok) { readMenuHide(); readScreenTick(); return; }
    if (m.kind === 'survey' && !readDevSurvey && readSurveyAuto(m)) { readMenuHide(); readScreenTick(); return; } // 평점 질문은 카드 없이 늘 「Dismiss」(0)로 닫는다(사용자 결정)
    const key = m.kind + '\u0001' + m.sig + '\u0001' + (m.kind === 'menu' ? m.cur + '\u0001' + m.head.join('\n') : m.kind === 'perm' ? String(m.cur) : '');
    if (key === readMenuKey && !readMenuEl.hidden) { readMenuPaint(); return; } // 같으면 DOM 을 건드리지 않는다
    readMenuKey = key;
    readFollow(() => { readMenuBuild(m); readMenuEl.hidden = false; });
    if (m.kind === 'perm') renderReadInput(); // 입력창 안내를 바로 카드에 맞춘다(다음 갱신까지 「화면 보고 답하세요」가 남지 않게)
    readScreenTick();
  }
  function readMenuSync() { // 타이머를 켜고 끈다. renderReadStatus 가 지나갈 때마다 부른다
    if (readMenuWant()) { if (!readMenuTimer) { readMenuTimer = setInterval(readMenuTick, 500); readMenuTick(); } return; }
    if (readMenuTimer) { clearInterval(readMenuTimer); readMenuTimer = null; }
    readMenuHide(); readScreenTick();
  }
  function readSumEl(sum, items, label, sk) { // 턴이 끝난 뒤의 한 줄 요약(답변마다 그 위. 중단된 마지막 질문 아래에도). 누르면 그 턴의 활동 줄 전체를 펼친다(개수와 같은 거름 결과). 펼침은 줄(sk)마다 기억한다
    const open = () => readSumOpen.has(sk);
    const w = el('div', 'read-act-sumwrap'); const b = el('button', 'read-act-sum', label); b.type = 'button'; b.setAttribute('aria-expanded', String(open())); b.setAttribute('aria-label', T('read.act.sum.aria') + ': ' + b.textContent);
    const detail = el('div', 'read-act-sumd'); detail.hidden = !open();
    const fill = () => { detail.replaceChildren(); if (open()) detail.append(readActListEl(true, () => {}, true, items, false)); detail.hidden = !open(); };
    b.addEventListener('click', () => { if (modalOpen()) return; if (open()) readSumOpen.delete(sk); else readSumOpen.add(sk); b.setAttribute('aria-expanded', String(open())); fill(); });
    fill(); w.append(b, detail); return w;
  }
  const readUx = () => { if (readDevWait) return 'waiting'; if (readDevLive || readDevBusy) return 'busy'; const w = wsList.find((x) => x.id === activeId); if (w && w.st === true) return 'idle'; return w ? (w.ux || w.state) : ''; }; // st: Esc 로 멈춘 턴이 유효하다(main 이 알린다). 상태 기록은 busy 로 남아 있어도 작업 중으로 그리지 않는다(실시간 작업 상자도 숨는다)
  const readSessSrc = () => { const w = wsList.find((x) => x.id === activeId); const s = w && w.sess && typeof w.sess === 'object' ? w.sess.source : ''; return s === 'precompact' || s === 'compact' ? s : ''; }; // main 이 준 세션 시작 표지(살아 있을 때만)
  // ---- 질문 카드(AskUserQuestion): main 이 ws:get 의 ask(질문)·asked(답한 기록)로 알린다. 질문·선택지 글은 모델이 쓴 글이라 textContent 로만 그린다. 머리줄·단추·안내는 앱의 문구(i18n)다.
  // 앱은 답을 스스로 만들지 않는다: 기본으로 골라진 것이 없고, 사용자가 「답 보내기」를 누른 선택만 번호로 main 에 보낸다(값은 main 이 만든다). 터미널에는 아무것도 쓰지 않는다 ----
  const readAskEl = $('read-ask');
  const readAskStore = new Map(); // 질문 id -> 골라 둔 것(렌더러 메모리에만 둔다)
  let readAskId = ''; let readAskSel = []; let readAskRefs = null; let readAskSending = false; let readAskErr = ''; let readAskLast = null; let readAskGone = null; let readAskSig = '';
  const readAskW = () => wsList.find((x) => x.id === activeId) || null;
  function readAskCur() { // 지금 보일 질문(읽기 화면이 켜져 있고 세션이 끝나지 않았을 때만)
    const w = readAskW();
    return w && readCurOn && !readEl.hidden && !readEndedFlag() && w.ask && typeof w.ask === 'object' && Array.isArray(w.ask.questions) && typeof w.ask.id === 'string' ? w.ask : null;
  }
  const readAskComplete = (a) => a.questions.every((q, i) => Lib.askSelState(readAskSel[i]) === 'ok'); // 직접 입력을 골랐으면 글이 있어야 한다
  const readAskTime = (until) => { const s = Math.max(0, Math.floor(until - Date.now() / 1000)); return s >= 60 ? T('read.ask.min', { m: Math.ceil(s / 60) }) : T('read.ask.sec', { s }); }; // 분 단위(올림), 1분 미만은 초
  function readAskWhyTxt() { // 터미널로 넘어간 질문(짝 없는 AskUserQuestion)이 있고 카드가 없을 때: 질문 카드를 띄우지 못한 이유 한 줄. 모르면 ''
    const w = readAskW(); if (!w || readAskCur()) return '';
    const it = readActItems.slice().reverse().find((x) => x && x.tool === 'AskUserQuestion' && x.done !== true);
    if (!it) return '';
    const why = Lib.askWhyAt(w.askHist, w.askRej, it.at);
    return why ? T('read.ask.why.' + why) : '';
  }
  const readAskLeftShow = () => { const w = readAskW(); return !!w && w.askLeft === true && !readAskCur(); }; // 질문이 떠 있다가 이 작업 공간을 떠나거나 창이 숨어 카드가 사라졌다
  const readAskExpiredShow = () => !!readAskGone && readAskGone.wsId === activeId && Date.now() - readAskGone.at < 120000;
  function readAskPaint(a) { // 골라진 표시·단추 잠금·남은 시간·실패 이유만 고친다(글 칸의 포커스를 지키려고 카드를 다시 짓지 않는다)
    const R = readAskRefs; if (!R) return;
    a.questions.forEach((q, qi) => {
      const s = readAskSel[qi]; const r = R.qs[qi]; if (!s || !r) return;
      r.opts.forEach((b, oi) => { const on = s.labels.includes(oi); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
      const oo = s.otherOn === true; r.oth.row.classList.toggle('on', oo); r.oth.btn.setAttribute('aria-checked', String(oo));
    });
    R.meta.textContent = T('read.ask.meta', { n: a.questions.length, time: readAskTime(a.until) });
    R.send.disabled = readAskSending || !readAskComplete(a); R.term.disabled = readAskSending; R.chat.disabled = readAskSending;
    const st = readAskSending ? T('read.ask.sending') : T('read.ask.send'); if (R.send.textContent !== st) R.send.textContent = st;
    const nt = T(a.questions.some((q, i) => Lib.askSelState(readAskSel[i]) === 'needtext') ? 'read.ask.needtext' : 'read.ask.foot'); if (R.note.textContent !== nt) R.note.textContent = nt; // 직접 입력을 골랐는데 글이 없으면 왜 보낼 수 없는지 알린다
    const et = readAskErr ? T('read.ask.err.' + readAskErr) : ''; if (R.err.textContent !== et) R.err.textContent = et; R.err.hidden = et === '';
  }
  function readAskPick(a, qi, kind, oi) { // 선택지를 누르거나 글 칸을 바꿨다
    const q = a.questions[qi]; const s = readAskSel[qi]; if (!q || !s || readAskSending) return;
    const was = s.otherOn; Object.assign(s, Lib.askPickStep(s, q.multi === true, kind, oi)); // 규칙은 Lib.askPickStep(다시 누르면 풀림, 직접 입력은 글이 없어도 골라짐)
    if (kind === 'other' && s.otherOn && !was) { try { readAskRefs.qs[qi].oth.input.focus(); } catch (x) { /* 무시 */ } }
    readAskErr = ''; readAskPaint(a);
  }
  // @MX:ANCHOR [ask-card] 질문 카드를 짓는다
  // @MX:SPEC docs/specs/ask-hook.md
  function readAskBuild(a) { // 질문이 새로 왔다: 카드를 짓는다
    readAskId = a.id; readAskErr = ''; readAskSending = false;
    const kept = readAskStore.get(a.id); // 읽기 화면이 잠깐 숨었다 돌아오거나 작업 공간을 바꿨다 와도 쓰던 선택을 지키지 않으면 사용자가 다시 골라야 한다
    readAskSel = kept && kept.length === a.questions.length ? kept : a.questions.map(() => ({ labels: [], other: '', otherOn: false })); // 기본으로 골라진 것은 없다
    if (readDevAsk && readAskSel[0] && !kept) readAskSel[0].labels = [0, 3]; // 시험 전용: 일부가 골라진 모습
    readAskStore.set(a.id, readAskSel); while (readAskStore.size > 8) readAskStore.delete(readAskStore.keys().next().value);
    const refs = { qs: [], meta: el('span', 'read-ask-meta'), send: null, term: null, chat: null, note: null, err: null };
    const dot = el('span', 'read-appr-dot'); dot.setAttribute('aria-hidden', 'true');
    const head = el('div', 'read-ask-head'); head.append(dot, el('span', 'read-ask-title', T('read.ask.title')), refs.meta);
    const body = el('div', 'read-ask-body');
    a.questions.forEach((q, qi) => {
      const box = el('div', 'read-ask-q'); const qh = el('div', 'read-ask-qh');
      qh.append(el('span', 'read-ask-qt', String(q.question)), el('span', 'read-ask-kind', T(q.multi ? 'read.ask.multi' : 'read.ask.single')));
      const list = el('div', 'read-ask-opts'); list.setAttribute('role', q.multi ? 'group' : 'radiogroup'); list.setAttribute('aria-label', String(q.question));
      const role = q.multi ? 'checkbox' : 'radio'; const r = { opts: [], oth: null };
      (Array.isArray(q.options) ? q.options : []).forEach((op, oi) => {
        const b = el('button', 'read-ask-opt'); b.type = 'button'; b.setAttribute('role', role); b.setAttribute('aria-checked', 'false');
        const ic = el('span', 'read-ask-ic' + (q.multi ? ' sq' : '')); ic.setAttribute('aria-hidden', 'true');
        const ot = el('span', 'read-ask-ot'); ot.append(el('span', 'read-ask-ol', String(op.label)));
        if (typeof op.description === 'string' && op.description !== '') ot.append(el('span', 'read-ask-od', op.description));
        b.append(ic, ot); b.addEventListener('click', () => { if (modalOpen()) return; const cur = readAskCur(); if (cur && cur.id === readAskId) readAskPick(cur, qi, 'opt', oi); });
        list.append(b); r.opts.push(b);
      });
      const row = el('div', 'read-ask-oth'); const ob = el('button', 'read-ask-ob'); ob.type = 'button'; ob.setAttribute('role', role); ob.setAttribute('aria-checked', 'false');
      const oic = el('span', 'read-ask-ic' + (q.multi ? ' sq' : '')); oic.setAttribute('aria-hidden', 'true'); ob.append(oic, el('span', 'read-ask-ol', T('read.ask.other')));
      const inp = el('input', 'read-ask-in'); inp.type = 'text'; inp.maxLength = 2000; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', T('read.ask.other.aria') + ': ' + String(q.question));
      ob.addEventListener('click', () => { if (modalOpen()) return; const cur = readAskCur(); if (cur && cur.id === readAskId) readAskPick(cur, qi, 'other', 0); });
      inp.addEventListener('input', () => { const cur = readAskCur(); if (!cur || cur.id !== readAskId || !readAskSel[qi]) return; readAskSel[qi].other = inp.value; readAskPick(cur, qi, 'text', 0); });
      const comp = { on: false, end: 0 }; inp.addEventListener('compositionstart', () => { comp.on = true; }); inp.addEventListener('compositionend', () => { comp.on = false; comp.end = Date.now(); });
      inp.addEventListener('keydown', (e) => { // 글 칸의 Enter: 모든 질문에 답이 있으면 답을 보낸다. 한글 조합 중인 Enter 는 막지 않는다(조합 확정을 막지 않게). 누르고 있는 반복 입력은 보내지 않는다
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || comp.on || Date.now() - comp.end < 50) return; // 조합을 확정하는 Enter 뒤에 조합이 아닌 keydown 이 한 번 더 오는 입력기가 있다
        e.preventDefault();
        if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
        const cur = readAskCur(); if (cur && cur.id === readAskId && readAskSel[qi] && readAskSel[qi].otherOn && readAskComplete(cur)) readAskSend('answer');
      });
      inp.value = readAskSel[qi].other; row.append(ob, inp); list.append(row); r.oth = { row, btn: ob, input: inp };
      box.append(qh, list); body.append(box); refs.qs.push(r);
    });
    const foot = el('div', 'read-ask-foot'); const acts = el('div', 'read-ask-acts');
    refs.term = el('button', 'btn read-ask-term', T('read.ask.term')); refs.term.type = 'button';
    refs.send = el('button', 'btn read-ask-send', T('read.ask.send')); refs.send.type = 'button';
    refs.chat = el('button', 'btn read-ask-chat', T('read.ask.chat')); refs.chat.type = 'button';
    refs.term.addEventListener('click', () => { readAskSend('terminal'); }); refs.send.addEventListener('click', () => { readAskSend('answer'); }); refs.chat.addEventListener('click', () => { readAskSend('chat'); });
    acts.append(refs.chat, refs.term, refs.send); refs.note = el('p', 'read-ask-note', T('read.ask.foot')); foot.append(refs.note, acts);
    refs.err = el('p', 'read-ask-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readAskEl.replaceChildren(head, body, foot, refs.err); readAskRefs = refs;
  }
  // 답한 카드와 같은 질문이 대화 흐름의 「질문에 답함」 상자로 이미 그려졌는가(답한 시각 2초 전부터의 표지). 훅 확인을 기다리는 카드(wait)는 그대로 둔다
  function readAskedInTalk(d) { return d.state !== 'wait' && Number.isFinite(d.at) && readMarks.some((m) => m.kind === 'ask' && m.at >= d.at / 1000 - 2); }
  function readAskBuildDone(d) { // 답한 뒤(또는 터미널에서 답하기를 고른 뒤)의 모습
    readAskRefs = null; readAskId = '';
    const byChat = d.by === 'chat'; const byTerm = d.by === 'terminal' || byChat; // chat: 답하지 않고 더 대화하기를 골랐다(답 목록이 없다)
    const wait = (!byTerm || byChat) && d.state === 'wait'; const lost = (!byTerm || byChat) && d.state === 'lost'; // wait: 답 파일을 썼고 훅이 받았는지 기다리는 중. lost: 3초가 지나도 요청 파일이 남아 있다
    const head = el('div', 'read-ask-head'); head.append(el('span', 'read-ask-title', T(wait ? 'read.ask.sending' : lost ? 'read.ask.lost.title' : byTerm ? 'read.ask.title' : 'read.ask.done')), el('span', 'read-ask-meta', wait || lost ? '' : byChat ? T('read.ask.chatnote') : byTerm ? T('read.ask.termnote') : wait || lost ? '' : T('read.ask.doneby')));
    readAskEl.replaceChildren(head);
    if (!byTerm) {
      const ans = el('div', 'read-ask-ans');
      for (const x of d.answers) if (x && typeof x.head === 'string' && typeof x.value === 'string') ans.append(el('span', 'read-ask-ah', x.head), el('span', 'read-ask-av', x.value));
      readAskEl.append(ans);
    }
    if (lost) {
      const row = el('div', 'read-ask-lost'); row.append(el('span', null, T('read.ask.lost')));
      const b = el('button', 'btn', T('read.screen.open')); b.type = 'button'; b.addEventListener('click', () => { if (modalOpen()) return; readScreenShow(); });
      row.append(b); readAskEl.append(row);
    }
  }
  function renderReadAsk() { // 켜진 활성 작업 공간의 질문·답한 기록을 카드로 그린다. 1초마다 지나간다(남은 시간·시간 지남 판정)
    const w = readAskW(); const a = readAskCur();
    const d = !a && w && readCurOn && !readEl.hidden && !readEndedFlag() && w.asked && typeof w.asked === 'object' && typeof w.asked.id === 'string' && Array.isArray(w.asked.answers) && !readAskedInTalk(w.asked) ? w.asked : null;
    if (!w || (readAskLast && readAskLast.wsId !== w.id)) { readAskLast = null; readAskGone = null; }
    if (a) { readAskLast = { id: a.id, until: a.until, wsId: w.id }; readAskGone = null; }
    else if (readAskLast && !d) { if (Date.now() / 1000 >= readAskLast.until - 3) readAskGone = { id: readAskLast.id, wsId: readAskLast.wsId, at: Date.now() }; readAskLast = null; } // 답하지 않고 끝났다. 시간이 지나서 끝났으면 상태 줄이 알린다
    else if (d) readAskLast = null;
    if (!a && readNoteKey === 'askesc') readNoteKey = '';
    const sig = a ? 'a:' + a.id : d ? 'd:' + d.id + ':' + d.by + ':' + String(d.state) + ':' + d.answers.map((x) => String(x.head) + '=' + String(x.value)).join('|') : '';
    if (sig !== readAskSig) {
      const had = readAskEl.contains(document.activeElement); readAskSig = sig;
      readFollow(() => {
        if (a) { readAskBuild(a); readAskEl.hidden = false; } else if (d) { readAskBuildDone(d); readAskEl.hidden = false; } else { readAskRefs = null; readAskId = ''; readAskEl.replaceChildren(); readAskEl.hidden = true; }
      });
      if (had && !readAskEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
    }
    if (a && readAskRefs) readAskPaint(a);
  }
  async function readAskSend(action) {
    const a = readAskCur(); if (!a || a.id !== readAskId || readAskSending || modalOpen()) return;
    if (action === 'answer' && !readAskComplete(a)) return;
    const id = activeId; const askId = a.id;
    const picks = a.questions.map((q, qi) => { const s = readAskSel[qi]; return { q: qi, labels: [...s.labels].sort((x, y) => x - y), other: s.otherOn ? s.other.trim() : '' }; });
    readAskSending = true; readAskErr = ''; readAskPaint(a); // 보내는 중에는 단추를 잠가 두 번 보내지 않는다
    let res = null;
    try { res = await window.maru.readAskAnswer(id, { askId, action, picks: action === 'answer' ? picks : [] }); } catch (x) { res = null; }
    readAskSending = false;
    if (res && res.ok === true) { readAskStore.delete(askId); if (Lib.readModelAskKept(askId, action, picks) && readModelWant.delete(id) && id === readCurId) { readModelSig = ''; renderReadModel(readModelName); } /* 모델 바꾸기를 취소했다: 고른 이름을 기다리는 표시를 지운다(R46) */ if (action === 'terminal' && id === activeId) readScreenShow(); if (action === 'chat' && id === activeId) { try { readTa.focus(); } catch (x) { /* 무시 */ } } await syncWs(); renderReadStatus(); return; } // 카드는 main 이 알린 asked 로 바뀐다
    const r = res && typeof res.reason === 'string' ? res.reason : 'invalid';
    readAskErr = ['expired', 'busy-ui', 'save', 'stale', 'incomplete', 'conflict', 'badtext', 'toolong'].includes(r) ? r : 'invalid';
    const cur = readAskCur(); if (cur && cur.id === askId && readAskRefs) readAskPaint(cur);
    if (r === 'stale' || r === 'expired') syncWs();
  }
  // ---- 입력 부품 카드(live-surface R34): 세션이 surface_ask 로 묻고 기다린다. 라벨·선택지는 모델이 쓴 글이라 textContent 로만 그린다.
  // 기본으로 골라진 것이 없고(추천은 표시만), 사용자가 「보내기」를 누른 값만 main 에 보낸다(서명은 main 이 한다). 모델이 쓴 choice·next 단추는 이 길을 쓰지 않는다 ----
  const readSaskEl = $('read-sask');
  const readSaskStore = new Map(); // 요청 id -> 부품별 값(렌더러 메모리에만)
  let readSaskId = ''; let readSaskVals = null; let readSaskRefs = null; let readSaskSending = false; let readSaskErr = ''; let readSaskSig = ''; let readSaskGone = null; let readSaskLast = null;
  function readSaskCur() { // 지금 보일 입력 부품 요청(읽기 화면이 켜져 있고 세션이 끝나지 않았을 때만)
    const w = readAskW();
    return w && readCurOn && !readEl.hidden && !readEndedFlag() && w.sask && typeof w.sask === 'object' && Array.isArray(w.sask.parts) && typeof w.sask.id === 'string' ? w.sask : null;
  }
  const readSaskPartOk = (p, v) => (p.t === 'select' ? typeof v === 'string' && p.options.includes(v) : p.opt === true || (typeof v === 'string' && v.trim() !== ''));
  const readSaskComplete = (a) => a.parts.every((p) => readSaskPartOk(p, readSaskVals[p.id]));
  function readSaskPaint(a) { // 골라진 표시·단추 잠금·남은 시간·실패 이유만 고친다(글 칸의 포커스를 지킨다)
    const R = readSaskRefs; if (!R) return;
    for (const p of a.parts) { const r = R.parts[p.id]; if (!r || !r.opts) continue; r.opts.forEach((b, oi) => { const on = readSaskVals[p.id] === p.options[oi]; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
    const mt = T('read.sask.meta', { time: readAskTime(a.until) }); if (R.meta.textContent !== mt) R.meta.textContent = mt;
    R.send.disabled = readSaskSending || !readSaskComplete(a); R.skip.disabled = readSaskSending;
    const st = T(readSaskSending ? 'read.sask.sending' : 'read.sask.send'); if (R.send.textContent !== st) R.send.textContent = st;
    const et = readSaskErr ? T('read.sask.err.' + readSaskErr) : ''; if (R.err.textContent !== et) R.err.textContent = et; R.err.hidden = et === '';
  }
  // @MX:ANCHOR [sask-card] 입력 부품 카드를 짓는다(고르기 칸·한 줄 칸, 건너뛰기·보내기)
  // @MX:SPEC docs/specs/live-surface.md
  function readSaskBuild(a) {
    readSaskId = a.id; readSaskErr = ''; readSaskSending = false;
    readSaskVals = readSaskStore.get(a.id) || {}; readSaskStore.set(a.id, readSaskVals); while (readSaskStore.size > 8) readSaskStore.delete(readSaskStore.keys().next().value);
    const refs = { parts: {}, meta: el('span', 'read-sask-meta'), send: null, skip: null, err: null };
    const head = el('div', 'read-sask-head'); const ht = el('span', 'read-sask-t'); const dot = el('span', 'read-sask-dot'); dot.setAttribute('aria-hidden', 'true');
    ht.append(dot, document.createTextNode(T('read.sask.title'))); head.append(ht, refs.meta);
    const body = el('div', 'read-sask-body');
    if (a.title) body.append(el('p', 'read-sask-sub', String(a.title)));
    for (const p of a.parts) {
      const box = el('div', 'read-sask-q'); const lab = el('div', 'read-sask-ql'); lab.append(el('span', 'read-sask-qt', String(p.label)));
      const r = {};
      if (p.t === 'select') {
        lab.append(el('span', 'read-sask-kind', T('read.ask.single')));
        const row = el('div', 'read-sask-row'); row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', String(p.label)); r.opts = [];
        p.options.forEach((op) => {
          const b = el('button', 'read-ask-opt'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
          const ic = el('span', 'read-ask-ic'); ic.setAttribute('aria-hidden', 'true'); b.append(ic, el('span', 'read-ask-ol', String(op)));
          if (p.rec === op) b.append(el('span', 'read-sask-tag', T('read.sask.rec')));
          b.addEventListener('click', () => { if (modalOpen() || readSaskSending) return; const cur = readSaskCur(); if (!cur || cur.id !== readSaskId) return; readSaskVals[p.id] = readSaskVals[p.id] === op ? undefined : op; readSaskErr = ''; readSaskPaint(cur); }); // 다시 누르면 풀린다
          row.append(b); r.opts.push(b);
        });
        box.append(lab, row);
      } else {
        const sub = p.hint || (p.opt ? T('read.sask.opt') : ''); if (sub) lab.append(el('span', 'read-sask-kind', String(sub)));
        const inp = el('input', 'read-ask-in read-sask-in'); inp.type = 'text'; inp.maxLength = p.max; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', String(p.label));
        inp.value = typeof readSaskVals[p.id] === 'string' ? readSaskVals[p.id] : '';
        inp.addEventListener('input', () => { const cur = readSaskCur(); if (!cur || cur.id !== readSaskId) return; readSaskVals[p.id] = inp.value; readSaskErr = ''; readSaskPaint(cur); });
        const comp = { on: false, end: 0 }; inp.addEventListener('compositionstart', () => { comp.on = true; }); inp.addEventListener('compositionend', () => { comp.on = false; comp.end = Date.now(); });
        inp.addEventListener('keydown', (e) => { // Enter: 모두 채워졌으면 보낸다. 한글 조합을 확정하는 Enter 는 막지 않는다
          if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || comp.on || Date.now() - comp.end < 50) return;
          e.preventDefault(); if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
          const cur = readSaskCur(); if (cur && cur.id === readSaskId && readSaskComplete(cur)) readSaskSend('answer');
        });
        r.input = inp; box.append(lab, inp);
      }
      refs.parts[p.id] = r; body.append(box);
    }
    const foot = el('div', 'read-sask-foot'); const acts = el('div', 'read-sask-acts');
    refs.skip = el('button', 'btn', T('read.sask.skip')); refs.skip.type = 'button'; refs.skip.addEventListener('click', () => { readSaskSend('skip'); });
    refs.send = el('button', 'btn read-ask-send', T('read.sask.send')); refs.send.type = 'button'; refs.send.addEventListener('click', () => { readSaskSend('answer'); });
    acts.append(refs.skip, refs.send); foot.append(el('p', 'read-sask-note', T('read.sask.foot')), acts);
    refs.err = el('p', 'read-ask-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readSaskEl.replaceChildren(head, body, foot, refs.err); readSaskRefs = refs;
  }
  function renderReadSask() { // 1초마다 지나간다(남은 시간). 카드는 요청이 바뀔 때만 다시 짓는다
    const w = readAskW(); const a = readSaskCur();
    if (!w || (readSaskLast && readSaskLast.wsId !== w.id)) { readSaskLast = null; readSaskGone = null; }
    if (a) { readSaskLast = { id: a.id, until: a.until, wsId: w.id }; readSaskGone = null; }
    else if (readSaskLast) { if (Date.now() / 1000 >= readSaskLast.until - 3) readSaskGone = { wsId: readSaskLast.wsId, at: Date.now() }; readSaskLast = null; } // 답하지 않고 시간이 지났다: 상태 줄이 잠시 알린다
    const sig = a ? a.id : '';
    if (sig !== readSaskSig) {
      const had = readSaskEl.contains(document.activeElement); readSaskSig = sig;
      readFollow(() => { if (a) { readSaskBuild(a); readSaskEl.hidden = false; } else { readSaskRefs = null; readSaskId = ''; readSaskEl.replaceChildren(); readSaskEl.hidden = true; } });
      if (had && !readSaskEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
    }
    if (a && readSaskRefs) readSaskPaint(a);
  }
  const readSaskExpiredShow = () => !!readSaskGone && readSaskGone.wsId === activeId && Date.now() - readSaskGone.at < 120000;
  async function readSaskSend(action) {
    const a = readSaskCur(); if (!a || a.id !== readSaskId || readSaskSending || modalOpen()) return;
    if (action === 'answer' && !readSaskComplete(a)) { readSaskErr = 'empty'; readSaskPaint(a); return; }
    const id = activeId; const askId = a.id;
    const values = {}; if (action === 'answer') for (const p of a.parts) values[p.id] = typeof readSaskVals[p.id] === 'string' ? readSaskVals[p.id] : '';
    readSaskSending = true; readSaskErr = ''; readSaskPaint(a);
    let res = null;
    try { res = await window.maru.readSaskAnswer(id, { askId, action, values }); } catch (x) { res = null; }
    readSaskSending = false;
    if (res && res.ok === true) { readSaskStore.delete(askId); syncWs(); return; }
    const r0 = res && typeof res.reason === 'string' ? res.reason : 'invalid'; const r = r0 === 'inactive' ? 'stale' : r0;
    readSaskErr = ['expired', 'busy-ui', 'save', 'stale', 'empty', 'invalid'].includes(r) ? r : 'save'; // 모르는 까닭은 「다시 보내세요」
    const cur = readSaskCur(); if (cur && cur.id === askId && readSaskRefs) readSaskPaint(cur);
    if (r === 'stale' || r === 'expired') syncWs();
  }
  function readTermBtnPaint(wait) { // 읽기 화면 머리의 터미널 단추: 문구(열기/접기)와 대기 점
    const b = $('read-term'); const key = readTermFolded ? 'read.term.open' : 'read.term.fold'; const t = b.querySelector('.read-term-t');
    if (t.textContent !== T(key)) t.textContent = T(key); t.setAttribute('data-i18n', key);
    b.classList.toggle('wait', wait === true); $('read-more').classList.toggle('wait', wait === true); // 메뉴 안 단추의 대기 표시를 ⋯ 단추에도 보인다
    const rv = $('read-reveal'); const aw = wsList.find((x) => x.id === activeId); const ra = T('ws.reveal.aria', { title: aw && typeof aw.title === 'string' ? aw.title : '' }); if (rv.getAttribute('aria-label') !== ra) rv.setAttribute('aria-label', ra); // 「Finder에서 보기」 단추의 이름에 작업 공간 제목을 넣는다(setAttribute 로만)
    if (wait === true) b.setAttribute('aria-description', T('read.term.wait.aria')); else b.removeAttribute('aria-description');
  }
  function renderReadStatus() { // 작업 중·답 기다림 표시(읽기 영역 맨 아래 줄)와 접힌 띠의 점·테두리
    renderReadAsk(); renderReadSask(); renderReadConn(); startSync();
    const ux = readCurOn ? readUx() : ''; const wait = ux === 'waiting'; const sessSrc = readCurOn ? readSessSrc() : ''; const comp = sessSrc === 'precompact'; const busy = ux === 'busy' || comp;
    readActRender(); const boxOn = !readActEl.hidden && !comp; // 활동 상자가 보이면 작업 중 한 줄은 상자의 머리가 대신한다(답 대기 안내는 그대로)
    const whyTxt = wait ? readAskWhyTxt() : '';
    const txt = wait ? (whyTxt ? T('read.wait') + ' ' + whyTxt : T('read.wait')) : comp ? T('read.compacting') : (readSaskCur() || readConnAsking()) && !boxOn ? T('read.sask.wait') : busy && !boxOn ? T('read.busy') : readSaskExpiredShow() ? T('read.sask.err.expired') : readAskExpiredShow() ? T('read.ask.expired') : readAskLeftShow() ? T('read.ask.left') : '';
    const lastAt = readItems.length && readItems[readItems.length - 1] && Number.isFinite(readItems[readItems.length - 1].at) ? readItems[readItems.length - 1].at : 0; const markShown = readMarks.some((m) => m.kind === 'compact' && m.at >= lastAt); // 이 압축의 구분 줄이 이력에 있다
    const cOn = sessSrc === 'compact' && !markShown; if (readCompactedEl.hidden === cOn) { const nr = readNearBottom(); readCompactedEl.textContent = T('read.compacted'); readCompactedEl.hidden = !cOn; if (nr && !readEl.hidden) readBody.scrollTop = readBody.scrollHeight; } else if (cOn && readCompactedEl.textContent !== T('read.compacted')) readCompactedEl.textContent = T('read.compacted'); // 압축을 마쳤다: 대화 끝에 흐린 한 줄(앱이 만든 줄. 다음 질문이 오면 표지가 죽어 사라진다)
    const near = readNearBottom(); const was = readStatusEl.hidden;
    readStatusEl.classList.toggle('wait', wait);
    readStatusEl.classList.toggle('comp', !wait && comp);
    if (readStatusEl.textContent !== txt) readStatusEl.textContent = txt;
    readStatusEl.hidden = txt === '';
    if (was !== readStatusEl.hidden && near && !readEl.hidden) readBody.scrollTop = readBody.scrollHeight; // 맨 아래를 보고 있었으면 새 줄까지 따라간다
    const stripAlert = readTermFolded && (readNoteKey === 'first-screen' || readNoteKey === 'first-unsent' || readNoteKey === 'img-screen' || readNoteKey === 'img-unsent' || readNoteKey === 'slash-screen' || readNoteKey === 'slash-unsent' || readNoteKey === 'busy-screen' || readNoteKey === 'busy-unsent' || readNoteKey === 'stop-send-screen' || readNoteKey === 'stop-send-unsent' || readNoteKey === 'force-screen' || readNoteKey === 'force-unsent' || readNoteKey === 'force-cleared'); // 첫 메시지·이미지 길이 거부했다: 접힌 터미널 안에 확인 창이 있을 수 있다
    readTermBtnPaint(Lib.readTermWait(readTermFolded, wait, stripAlert)); // 접힌 터미널에 답할 것이 있으면 「터미널 열기」 단추에 주황 점을 단다(펼치지는 않는다)
    readMenuSync();
    renderReadInput();
  }
  function placeReadHandle() {
    if (readHandle.hidden) return;
    const c = colsEl.getBoundingClientRect(); const t = termWrap.getBoundingClientRect(); const st = readSt(activeId);
    readHandle.style.left = (t.left - 12) + 'px'; readHandle.style.top = (c.top + 16) + 'px'; readHandle.style.height = Math.max(0, c.height - 32) + 'px';
    readHandle.setAttribute('aria-valuemin', String(Lib.READ_TERM_MIN)); readHandle.setAttribute('aria-valuemax', String(Lib.readTermMax(window.innerWidth, colsApplied().left))); readHandle.setAttribute('aria-valuenow', String(readEffW(st)));
  }
  // readFoldPass·readFitTa 는 다음 script(renderer-read.js)에 있다. 그 파일이 실리기 전에 첫 알림이 오면 건너뛴다(읽기 목록을 그릴 때 다시 부른다)
  const readLater = () => typeof readFoldPass === 'function';
  new ResizeObserver(() => { placeReadHandle(); if (readLater()) readFoldPass(); }).observe(colsEl); new ResizeObserver(placeReadHandle).observe(termWrap); new ResizeObserver(() => { if (readLater()) { readFoldPass(); readFitTa(); } }).observe(readEl);
  function readAnchor() { // 읽기 영역 스크롤 위치 기억: 맨 아래 근처면 그것만, 아니면 맨 위에 보이는 항목과 그 위치
    if (readNearBottom()) return { near: true };
    const top = readBody.getBoundingClientRect().top; const ch = readList.children;
    for (let i = 0; i < ch.length; i++) { const r = ch[i].getBoundingClientRect(); if (r.bottom > top + 1) return { near: false, idx: i, off: r.top - top }; }
    return { near: false, idx: -1, off: 0, st: readBody.scrollTop };
  }
  function readAnchorRestore(a) {
    if (!a || readEl.hidden) return;
    if (a.near) { readBody.scrollTop = readBody.scrollHeight; return; }
    const c = a.idx >= 0 ? readList.children[a.idx] : null; if (!c) { if (typeof a.st === 'number') readBody.scrollTop = a.st; return; }
    readBody.scrollTop += c.getBoundingClientRect().top - readBody.getBoundingClientRect().top - a.off;
  }
  function applyReadLayout() { // 멱등: 켜짐·상세·창 폭·터미널 접힘이 바뀔 때마다 부른다
    const id = activeId; const st = id ? readSt(id) : null; const wantOn = !!st && st.on === true;
    const idChanged = id !== readCurId; const wasFolded = readTermFolded;
    let snapBack = false; // 맡겨 둔 기록을 되살렸다: 이 함수 끝(배치를 맞춘 뒤)에서 같은 틱에 그린다
    if (idChanged || wantOn !== readCurOn) { if (readCurOn) readSnapSave(readCurId); if (idChanged) { readDraftSwap(readCurId, id); readMenuHide(); } readCurId = id; readCurOn = wantOn; readTermOver = false; readReset(); if (wantOn) { snapBack = readSnapLoad(id); readTick(); } } // 작업 공간이 바뀌었거나 켜고 꺼졌다: 지금 것을 맡기고 비운 뒤, 맡겨 둔 것이 있으면 바로 그리고 바뀐 것만 새로 받는다
    const on = wantOn && !detailOpen; const narrow = true; // 새 배치: 읽기 화면과 터미널은 가운데 대화 칼럼 한 자리를 번갈아 쓴다(터미널은 접힌 띠 + 「터미널 열기」로 칼럼을 덮는다)
    if (!on || !narrow) readTermOver = false;
    readNotify(); // 켜고 끌 때·활성 작업 공간이 바뀔 때·터미널이 읽기 영역을 덮거나 걷힐 때 main 에 알린다(덮힌 동안은 거짓: 띠가 가려지므로 터미널에 쓰는 동작으로 돌아간다)
    const over = on && readTermOver; const railed = on && !over && (narrow || st.rail === true); const eff = on ? readEffW(st) : 0;
    const side = false; // 오른쪽 카드 열이 없다(위젯은 칼럼 양옆 여백에 따로 놓인다)
    const anchor = !readEl.hidden && !readResizing && (railed !== wasFolded || side !== readSide) ? readAnchor() : null; // 접고 펼 때 읽기 영역 폭이 바뀐다: 보던 자리를 기억해 둔다
    readTermFolded = railed; readSide = side;
    const scr0 = readEl.hidden ? null : { near: readNearBottom(), top: readBody.scrollTop }; // 아래에서 클래스를 바꾸면 배치가 달라져 스크롤 값이 틀어진다: 숨기기 전에 쓸 값을 여기서 잰다
    colsEl.classList.toggle('read-on', on); colsEl.classList.toggle('read-side', side);    if (on) colsEl.style.setProperty('--read-tw', eff + 'px'); else colsEl.style.removeProperty('--read-tw');
    termWrap.classList.toggle('read-term', on && !over); termWrap.classList.toggle('folded', railed);
    if (anchor && on && !over) { readAnchorRestore(anchor); requestAnimationFrame(() => readAnchorRestore(anchor)); } // 레이아웃을 바로 다시 재서 한 번, 다음 프레임(크기 관찰자 처리 뒤)에 한 번 되돌린다
    const hide = !on || over; const wasHidden = readEl.hidden;
    if (hide && !wasHidden && scr0) readSaved = { id, near: scr0.near, top: scr0.top }; // 숨기면 스크롤 값이 0 이 된다: 숨기기 직전에 기억한다
    readEl.hidden = hide;
    if (!hide && wasHidden) readRestoreScroll();
    const tg = $('read-toggle'); tg.hidden = !id || detailOpen; tg.setAttribute('aria-pressed', String(wantOn));
    $('read-back').hidden = !over;
    readHandle.hidden = !(on && !railed && !over);
    placeReadHandle(); renderReadStatus();
    if (railed && (!wasFolded || idChanged)) { // 터미널이 띠로 접혔다(접을 때·좁은 창·접힌 작업 공간으로 전환·저장된 접힘으로 켤 때): 키 입력이 갈 곳을 입력창으로 옮긴다
      const a = document.activeElement;
      if (idChanged || !a || a === document.body || termWrap.contains(a)) focusTerm(); // 접힌 상태의 focusTerm 은 입력창에 포커스를 준다. 다른 입력칸에서 치는 중이면 뺏지 않는다
    }
    const sig = [on, railed, over, eff, narrow, side].join();
    if (sig !== readSig) { readSig = sig; requestAnimationFrame(() => { placeReadHandle(); doFit(); readFoldPass(); }); } // 터미널 크기가 바뀌었다: xterm 을 다시 맞춘다(접힌 동안은 doFitNow 가 막는다)
    if (snapBack) { readRender(); renderReadStatus(); } // 빈 칼럼이 한 번도 그려지지 않게 비운 틱 안에서 다시 채운다
  }
  window.addEventListener('resize', () => {
    readResizing = true; clearTimeout(readResizeTimer); readResizeTimer = setTimeout(() => { readResizing = false; readFoldPass(); }, 150); // 크기를 바꾸는 동안은 질문 접힘을 재지 않고 멈춘 뒤 한 번만 잰다
    applyReadLayout();
  });
  function readRestoreScroll() { // 숨었다가 다시 보일 때: 맨 아래를 보고 있었으면 맨 아래로, 아니면 가능한 한 원래 위치로
    const s = readSaved; readSaved = null;
    readFoldPass(); readFitTa(); // 접힘 단추와 입력창 높이를 먼저 맞춘 뒤 스크롤한다(높이가 바뀌므로)
    if (readForceBottom && readLoaded) { readBody.scrollTop = readBody.scrollHeight; readForceBottom = false; if (readTail) readTailPin(); return; } // 숨은 동안 처음 받은 대화
    if (readTail) { readTailPin(); return; } // 끝 따라가기 중이었다: 숨은 동안 늘어난 만큼도 맨 아래로
    if (s && s.id === readCurId) readBody.scrollTop = s.near ? readBody.scrollHeight : s.top;
  }
  // ---- 읽기 화면 그리기: 모두 textContent 로만. 모르는 블록·조각은 글로 그리거나 건너뛴다 ----
  // 답변 속 파일 경로: 누르면 main 이 판정한 뒤 기본 앱으로 연다. 렌더러는 작업 공간 id 와 토큰만 보낸다
  function readPathBtn(text, token) {
    const b = el('button', 'read-c read-path', text); b.type = 'button';
    b.setAttribute('aria-label', T('read.prev.aria', { name: text })); b.title = T('prev.aria');
    let busy = false;
    b.addEventListener('click', async () => {
      if (busy || modalOpen() || !readCurId) return;
      busy = true; // 누르면 앱 안 미리보기 칸을 연다(바깥 앱은 칸의 「기본 앱으로 열기」로만, app-shell R18)
      try { await prevOpen(readCurId, token); } finally { busy = false; }
    });
    return b;
  }
  function readInl(parent, inl) {
    if (!Array.isArray(inl)) return;
    for (const p of inl) {
      if (!p || typeof p.v !== 'string') continue;
      if (p.s === 'b') parent.append(el('strong', '', p.v));
      else if (p.s === 'c') parent.append(Lib.validOpenToken(p.o) ? readPathBtn(p.v, p.o) : el('code', 'read-c', p.v));
      else parent.append(document.createTextNode(p.v));
    }
  }
  function readListEl(b, depth) {
    const ord = b.t === 'ol'; const l = el(ord ? 'ol' : 'ul', 'read-ul');
    if (ord && Number.isInteger(b.start) && b.start >= 0 && b.start < 1e6) l.start = b.start;
    for (const it of Array.isArray(b.items) ? b.items : []) {
      if (!it || typeof it !== 'object') continue;
      const li = el('li'); readInl(li, it.inl);
      if (depth < 1 && it.sub && typeof it.sub === 'object' && Array.isArray(it.sub.items)) li.append(readListEl({ t: it.sub.t === 'ol' ? 'ol' : 'ul', start: it.sub.start, items: it.sub.items }, depth + 1)); // 하위 목록은 한 단계
      l.append(li);
    }
    return l;
  }
  function readTable(b) {
    const wrap = el('div', 'read-tw'); wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', T('read.table.aria')); // 가로로 넘치면 이 상자만 가로 스크롤
    const tb = el('table', 'read-table'); const al = Lib.readTableAligns(b);
    const cell = (tag, c, k) => { const e = el(tag, al[k] === 'right' ? 'read-al-r' : al[k] === 'center' ? 'read-al-c' : ''); readInl(e, c); return e; };
    const head = Array.isArray(b.head) ? b.head : [];
    const thead = el('thead'); const hr = el('tr');
    head.forEach((c, k) => { const th = cell('th', c, k); th.scope = 'col'; hr.append(th); }); thead.append(hr); tb.append(thead);
    const tbody = el('tbody');
    for (const r of Array.isArray(b.rows) ? b.rows : []) {
      if (!Array.isArray(r)) continue;
      const tr = el('tr'); for (let k = 0; k < head.length; k++) tr.append(cell('td', r[k], k)); tbody.append(tr);
    }
    tb.append(tbody); wrap.append(tb);
    return wrap;
  }
