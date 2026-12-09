'use strict';
// @MX:NOTE 렌더러 화면 전체: 작업 공간, 터미널, 읽기 화면, 패널을 그린다
// @MX:SPEC docs/specs/reading-view.md
(function () {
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
  const Lib = window.MaruLib;
  const I18N = window.MaruI18n;

  // ---- 언어·프로필 상태 ----
  let lang = 'ko';
  let profile = null;
  let version = '';
  // @MX:ANCHOR [ui-render-t] 렌더러 쪽 문구 함수
  // @MX:SPEC docs/specs/ui-theme.md
  const T = (key, params) => I18N.t(lang, key, params);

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
    if (detailOpen) { (detailMode === 'inbox' ? $('id-title') : detailMode === 'memory' ? $('mv-title') : detailMode === 'day' ? $('dv-title') : $('pd-title')).focus(); return; } // 상세가 터미널 자리를 차지하는 동안은 상세에 포커스를 둔다
    if (readTermFolded) { if (readEndedFlag()) { if (!readEndedNew.disabled) readEndedNew.focus(); return; } readTa.focus(); return; } // 끝난 상태에서는 입력창이 숨어 있다: "새 세션 시작" 단추에 포커스를 준다 // 읽기 화면에서 터미널이 띠로 접혀 있으면 xterm 입력칸이 보이지 않는다: 입력창이 키 입력을 받는다
    const e = terms.get(activeId); if (e && e.opened) e.term.focus();
  }
  // Tab 순환(모달 안에서만)
  function trapTab(e) {
    const top = modals[modals.length - 1];
    if (!top) return;
    const f = [...top.el.querySelectorAll('button, input, textarea, [tabindex]:not([tabindex="-1"]), pre[tabindex]')].filter((n) => !n.disabled && !n.hidden && n.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !top.el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !top.el.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }

  // ---- 터미널: 작업 공간마다 xterm 하나를 살려 두고 활성만 보인다 ----
  // WebGL 은 활성 터미널에만 붙이고, 숨길 때 dispose 한다(컨텍스트 수 제한 회피). 비활성 터미널은 DOM 렌더러 없이도 버퍼만 유지한다.
  let memView = null; // 기억 보기(memview.js). 가운데 영역을 차지하는 세 번째 상세
  let detailMode = 'project'; // 'project' | 'inbox' | 'memory' | 'day': 가운데 상세가 무엇인지(모두 detailOpen 으로 터미널을 가린다)
  let detailOpen = false; let detailKey = null; let detail = null; let detailSig = ''; let detailSeq = 0; // 프로젝트 상세(아래 '프로젝트' 절). 열려 있으면 터미널은 숨기기만 한다
  const terms = new Map(); // id -> { id, term, fit, host, gl, opened, started, starting }
  let activeId = null; let stepReady = true; let foldBusy = false;
  let arrowEpoch = 0; // 클릭·끌어 놓기가 있으면 올린다: 추천 넣기·파일 놓기처럼 키 입력을 거치지 않고 입력란이 바뀔 수 있어, 그 뒤에는 화살표로 바꾸지 않는다
  for (const ev of ['mousedown', 'drop']) document.addEventListener(ev, () => { arrowEpoch++; }, true);
  let wsList = [];
  // 터미널 색은 style.css 의 :root 변수에서 읽는다(색 값을 여기에 따로 두지 않는다)
  // @MX:ANCHOR [ui-css-var] :root 변수를 읽는 도우미
  // @MX:SPEC docs/specs/ui-theme.md
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  // @MX:ANCHOR [ui-term-theme] xterm 색 테마를 만든다
  // @MX:SPEC docs/specs/ui-theme.md
  function termTheme() {
    const bg = cssVar('--panel');
    return { background: bg, foreground: cssVar('--ink'), cursor: cssVar('--or'), cursorAccent: bg, selectionBackground: cssVar('--term-sel') };
  }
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
  const colsEl = $('cols'); const colHandles = { left: $('col-l'), right: $('col-r') };
  const colsApplied = () => (colsUser ? Lib.clampPanelWidths(colsUser, window.innerWidth) : { ...Lib.PANEL_DEFAULT });
  // 손잡이는 position:fixed 로 열 사이 간격 가운데에 놓는다(.cols 를 기준 상자로 만들면 그 안의 절대 배치 요소 위치가 달라진다)
  const colSideEls = { left: colsEl.querySelector('.left'), right: colsEl.querySelector('.right-col') };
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
    let dev = null; if (init && init.cols && typeof init.cols === 'object') dev = init.cols;
    colsStore = !!(init && init.colsStore === true);
    if (dev) { colsUser = { left: dev.left, right: dev.right }; for (const k of ['left', 'right']) colHandles[k].classList.add('active'); } // 시험 전용(MARU_APP_COLS): 손잡이 선을 켜 둔다(위치 확인용)
    else if (colsStore) { try { colsUser = Lib.parsePanelWidths(localStorage.getItem(Lib.PANEL_STORE_KEY)); } catch (x) { colsUser = null; } } // 스모크·가짜 화면(colsStore 거짓)에서는 읽지도 쓰지도 않는다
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
  let readKey = ''; let readSeq = 0; let readFetching = false; let readLoaded = false; let readItems = []; let readMarks = []; let readMore = false; let readForceBottom = true;
  const readExpanded = new Set(); // 펼쳐 둔 긴 질문(at:글 해시)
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
    const sig = ok ? lang + '|' + c.pct + '|' + c.level + '|' + sz : '';
    if (sig === readCtxSig) return;
    readCtxSig = sig;
    if (!ok) { readCtxEl.hidden = true; return; }
    const pct = Math.min(100, Math.max(0, Math.round(c.pct)));
    readCtxT.textContent = T('read.ctx.label', { pct }) + (sz ? ' · ' + sz : '');
    readCtxFill.style.width = pct + '%';
    readCtxEl.className = 'read-ctx ' + c.level;
    readCtxEl.setAttribute('aria-label', T('read.ctx.aria', { pct }));
    readCtxEl.hidden = false;
  }
  const readModelEl = $('read-model'); let readModelSig = '';
  function renderReadModel(m) { // 모델 표시(읽기만): main 이 훅 기록에서 구한 짧은 이름. 없으면 숨긴다. 글은 textContent 로만 넣는다
    const name = typeof m === 'string' ? m.slice(0, 24) : '';
    const sig = name ? lang + '|' + name : '';
    if (sig === readModelSig) return;
    readModelSig = sig;
    if (!name) { readModelEl.hidden = true; return; }
    readModelEl.textContent = name;
    readModelEl.setAttribute('aria-label', T('read.model.aria', { name })); readModelEl.title = T('read.model.aria', { name });
    readModelEl.hidden = false;
  }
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
  function readReset() { renderReadCtx(null); renderReadGit(null); renderReadModel(''); readSeq++; readKey = ''; readItems = []; readMarks = []; readMore = false; readLoaded = false; readExpanded.clear(); readForceBottom = true; readTail = true; readTailAt = null; readSaved = null; readSurfHold = false; readMmDropAll(); readList.replaceChildren(); readActClear(); }
  const readNearBottom = () => readBody.scrollHeight - readBody.scrollTop - readBody.clientHeight <= 80;
  let readSentUntil = 0; // 방금 보냈다: 이 시각까지는 위를 읽고 있었어도 새로 그릴 때 맨 아래로 간다(보낸 글과 답의 시작이 보이게). 사용자가 휠로 올리면 바로 풀린다
  function readSentScroll(id) { if (id !== activeId || id !== readCurId) return; readSentUntil = Date.now() + 8000; if (!readEl.hidden) readBody.scrollTop = readBody.scrollHeight; }
  readBody.addEventListener('wheel', (e) => { if (e.deltaY < 0) readSentUntil = 0; }, { passive: true });
  const readTailNow = () => ({ top: readBody.scrollTop, h: readBody.scrollHeight, ch: readBody.clientHeight });
  function readTailPin() { if (readEl.hidden) return; readBody.scrollTop = readBody.scrollHeight; readTailAt = readTailNow(); }
  readBody.addEventListener('scroll', () => { // 사용자가 위로 올리면(휠·키보드·스크롤 막대) 끝 따라가기를 푼다. 판정은 Lib.readTailStep
    if (!readTail || readEl.hidden) return;
    const now = readTailNow(); const step = Lib.readTailStep(readTailAt, now);
    if (step === 'release') { readTail = false; readTailAt = null; readSentUntil = 0; } else if (step === 'pin') readTailPin(); else if (step === 'keep') readTailAt = now;
  }, { passive: true });
  // ---- 턴 도중의 실시간 표시(3부): 활동 상자(.read-act)·터미널 미리보기(.read-peek)·턴이 끝난 뒤의 한 줄 요약(.read-act-sum). 글은 모두 el()·textContent 로만 넣는다 ----
  const READ_ACT_KINDS = ['cmd', 'read', 'edit', 'find', 'web', 'agent'];
  let readActKey = ''; let readActItems = []; let readActMore = 0; let readActFetching = false; let readActSumKey = null; // 받아 둔 활동 기록 / 요약용으로 한 번 받은 대화 key
  let readActOpen = false; let readSumOpen = false; let readActSig = ''; // 앞의 활동을 펼쳤나(상자) / 요약을 펼쳤나 / 그린 줄 목록의 표지
  let readPeekTimer = null; let readPeekTxt = '';
  const readActEl = el('div', 'read-act'); readActEl.hidden = true; readActEl.setAttribute('role', 'group');
  const readActT = el('span', 'read-act-t'); const readActEl2 = el('span', 'read-act-el'); const readActRows = el('div', 'read-act-rows-host');
  const readPeekEl = el('div', 'read-peek'); readPeekEl.hidden = true; const readPeekPre = el('pre', 'read-peek-pre'); readPeekPre.setAttribute('aria-hidden', 'true');
  readActEl.append(el('div', 'read-act-head', ''), readActRows, readPeekEl); readActEl.firstChild.append(readActT, readActEl2);
  readPeekEl.append(el('p', 'read-peek-l'), readPeekPre);
  readList.after(readActEl);
  new ResizeObserver(() => { if (readTail) readTailPin(); }).observe(readList); // 목록 높이가 늦게 바뀐다(mermaid 프레임·작은 그림·접힘): 끝 따라가기 중이면 맨 아래를 다시 맞춘다
  function readFollow(fn) { const near = !readEl.hidden && readNearBottom(); const h0 = readBody.scrollHeight; fn(); if (near && !readEl.hidden && readBody.scrollHeight !== h0) readBody.scrollTop = readBody.scrollHeight; } // 맨 아래 근처를 보고 있을 때만 자란 만큼 따라간다(위로 올려 읽는 중이면 건드리지 않는다)
  const readActDurText = (ms) => { const d = Lib.actDur(ms); return T(d.key, d.params); };
  let readActQ = ''; let readActGen = 0; // 대화의 마지막 질문 시각(바뀌면 받아 둔 활동을 비운다) / 받기 세대(비운 뒤 늦게 온 옛 응답을 버린다)
  function readActClear() { readActGen++; readActQ = ''; readActFetching = false; readActKey = ''; readActItems = []; readActMore = 0; readActSumKey = null; readActOpen = false; readSumOpen = false; readActSig = ''; readPeekTxt = ''; readActRows.replaceChildren(); readActEl.hidden = true; readPeekEl.hidden = true; readPeekPre.textContent = ''; }
  function readActLive() { // 활동 상자를 보이는가: 읽기 화면이 켜져 있고 세션이 작업 중·답 대기. 마지막 항목이 답변이어도 보인다(답변 뒤에 질문 없이 다시 일한다). 판정은 Lib.actLiveShow
    if (!readCurOn || detailOpen || !readItems.length) return false;
    return Lib.actLiveShow(readItems, readUx(), Date.now());
  }
  const readActLastAssistant = () => { const l = readItems[readItems.length - 1]; return !!l && l.role === 'assistant'; };
  function readActRowEl(it, live) { // 한 줄. 상태·종류 이름·요약·걸린 시간. kind 는 정해진 값일 때만 클래스에 쓴다. live: 살아 있는 상자의 줄(끝난 턴의 끝나지 않은 줄은 진행 중이 아니라 중립 표시)
    const st = it.err ? 'err' : it.done ? 'ok' : live ? 'run' : 'none';
    const li = el('div', 'read-act-row is-' + st); const s = el('span', 'read-act-st is-' + st, st === 'err' ? '!' : st === 'ok' ? '✓' : st === 'none' ? '–' : '●');
    s.setAttribute('role', 'img'); s.setAttribute('aria-label', T('read.st.' + st));
    const kind = READ_ACT_KINDS.includes(it.kind) ? it.kind : ''; const kl = el('span', 'read-act-k' + (kind ? ' k-' + kind : ''), kind ? T('read.k.' + kind) : String(it.tool || ''));
    const sum = el('span', 'read-act-s', typeof it.sum === 'string' ? it.sum : '');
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
    { const from = Lib.actLiveFrom(readActItems, readItems); const t = from === null ? '' : readActDurText(Math.max(0, Date.now() - from)); if (readActEl2.textContent !== t) readActEl2.textContent = t; } // 머리의 지난 시간: 마지막 항목이 질문이면 질문부터, 답변이면 그 뒤 첫 활동부터 센다(모르면 비운다)
    for (const n of readActEl.querySelectorAll('.read-act-ms[data-at]')) { const at = Number(n.dataset.at); if (Number.isFinite(at)) { const t = readActDurText(Date.now() - at); if (n.textContent !== t) n.textContent = t; } }
  }
  function readActRender(follow) { // 멱등. 보일 때만 그리고, 줄 목록은 활동 key·펼침이 바뀔 때만 다시 만든다
    const live = readActLive(); const ux = readUx();
    const apply = () => {
      if (!live) { const was = !readActEl.hidden; if (was) { readActEl.hidden = true; readActSig = ''; } readActOpen = false; if (was) readSumRefresh(); return; } // 상자가 꺼지는 순간 요약 칸을 다시 만든다(턴이 끝났는데 대화 key 가 그대로면 다시 그리지 않으므로)
      const shown = readActEl.hidden; readActEl.hidden = false; readActEl.setAttribute('aria-label', T('read.act.aria'));
      if (shown) readSumRefresh(); // 상자가 켜지는 순간에도 요약 칸을 다시 만든다(답변 뒤에 다시 일할 때 그 답변의 요약 줄을 거둔다)
      const tt = T('read.act.busy'); if (readActT.textContent !== tt) readActT.textContent = tt; // 답 대기일 때도 머리는 "작업 중"이다(답 대기 안내는 아래 상태 줄 하나만)
      readPeekEl.firstChild.textContent = T('read.peek');
      const mine = readActLiveItems(); const sig = readActKey + '|' + mine.length + '|' + (readActOpen ? 1 : 0) + '|' + readActMore + '|' + lang;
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
    if (!readActLive()) readActSumKey = forKey; // 요약용으로는 대화 key 마다 한 번만 받는다(턴이 끝난 뒤에는 활동이 바뀌지 않는다)
    if (res.same === true || !Array.isArray(res.items)) return;
    readActKey = res.key; readActItems = res.items; readActMore = Number.isInteger(res.more) && res.more > 0 ? res.more : 0;
    if (readActLive()) { readActRender(); if (readUx() === 'waiting') renderReadStatus(); } else readSumRefresh(); // 답 대기 중이면 상태 줄도 다시 그린다(질문 카드를 띄우지 못한 이유는 활동 기록이 와야 알 수 있다) // 요약만 바뀐 경우: 화면 전체를 다시 그리지 않고 요약 칸만 고친다(readSurfHold 도 건드리지 않는다)
  }
  const readActAborted = () => { // 마지막 항목이 질문인데 세션이 쉬는 중이다(중단·실패)
    if (!readCurOn || detailOpen || !readItems.length || readActLive()) return false;
    const l = readItems[readItems.length - 1]; return !!l && l.role === 'user';
  };
  function readSumRefresh() { // 마지막 답변(또는 중단된 질문) 아래·위의 요약 칸만 다시 만든다. 바뀐 것이 없으면 건드리지 않는다
    const slot = readList.querySelector('.read-act-sumslot'); if (!slot) return;
    const n = readSumNode(); const sig = n ? n.sig : '';
    if (slot.dataset.sig === sig) return;
    readFollow(() => { slot.dataset.sig = sig; slot.replaceChildren(); if (n) slot.append(n.el); });
  }
  function readSumSlot() { const slot = el('div', 'read-act-sumslot'); const n = readSumNode(); slot.dataset.sig = n ? n.sig : ''; if (n) slot.append(n.el); return slot; }
  function readSumNode() { // 지금 대화에서 보일 요약 { el, sig } 또는 null. 답변이면 그 턴의 활동(거른 결과), 중단된 질문이면 질문 뒤의 활동
    const kind = Lib.actSumKind(readItems[readItems.length - 1], readActLive()); // 작업 중 상자가 보이는 동안은 요약을 내지 않는다
    if (kind === 'turn') {
      const sum = Lib.actSummary(readActItems, readItems); if (!sum) return null;
      const turn = Lib.actTurnItems(readActItems, readItems) || [];
      return { el: readSumEl(sum, turn, T('read.act.sum', { n: sum.count, t: readActDurText(sum.ms) })), sig: 'a|' + sum.count + '|' + sum.ms + '|' + readActKey + '|' + lang };
    }
    if (kind === 'aborted' && readActAborted()) {
      const since = Lib.actSinceQuestion(readActItems, readItems) || []; if (!since.length) return null;
      return { el: readSumEl({ count: since.length, ms: 0 }, since, T('read.act.aborted', { n: since.length })), sig: 'q|' + since.length + '|' + readActKey + '|' + lang };
    }
    return null;
  }
  function readActPoll() { // 1초 poll: 작업 중·답 대기일 때와 요약이 필요할 때만 활동 기록을 받는다. 그 밖에는 부르지 않는다
    if (!readCurOn || detailOpen) return;
    if (readActLive() === readActEl.hidden) { readActRender(); renderReadStatus(); } // 상자를 보일지가 시간으로도 바뀐다(답변 직후 3초): 어긋나 있으면 상자와 상태 줄을 다시 맞춘다
    if (readActLive() || ((readActLastAssistant() || readActAborted()) && readActSumKey !== readKey)) readActFetch();
    readActClock();
  }
  function readPeekWant() { return readCurOn && !readEl.hidden && readTermFolded && !readActEl.hidden; } // 터미널이 띠로 접혔고(좁은 창에서 터미널이 덮은 동안은 읽기 영역이 숨는다) 활동 상자가 보일 때만
  function readPeekTick() {
    if (!readPeekWant()) { readPeekSync(); return; }
    let lines = []; const e = terms.get(readCurId);
    if (e && e.term) { try { const term = e.term; lines = Lib.termPeek({ lines: termScreenLines(term), cursorY: term.buffer.active.cursorY, rows: term.rows }, 8).lines; } catch (x) { lines = []; } }
    const txt = lines.join('\n'); if (txt === readPeekTxt) return; // 같으면 DOM 을 건드리지 않는다
    readPeekTxt = txt; readFollow(() => { readPeekPre.textContent = txt; readPeekEl.hidden = txt === '' || !readMenuEl.hidden; });
  }
  function readPeekSync() { // 타이머를 켜고 끈다. renderReadStatus·applyReadLayout 이 지나갈 때마다 부른다
    if (readPeekWant()) { if (!readPeekTimer) { readPeekTimer = setInterval(readPeekTick, 500); readPeekTick(); } return; }
    if (readPeekTimer) { clearInterval(readPeekTimer); readPeekTimer = null; }
    if (readPeekTxt !== '' || !readPeekEl.hidden) { readPeekTxt = ''; readPeekPre.textContent = ''; readPeekEl.hidden = true; }
  }
  // ---- 터미널의 선택 창 카드: 터미널 화면의 ❯ 선택 창을 Lib.termMenu 로 읽어 카드로 그린다. 터미널에서 온 글은 textContent 로만 넣는다.
  // 선택지를 누르면 main(read:menu-pick)이 화면을 다시 확인하고 방향키와 Enter 만 쓴다. 권한 확인 창은 termMenu 가 거른다 ----
  let readMenuTimer = null; let readMenuKey = ''; let readMenuBusy = false; let readMenuBusyId = ''; let readMenuErr = ''; let readMenuRefs = null; // 보내는 중(readMenuBusyId)과 오류 문구는 누른 작업 공간의 것이다
  const readMenuEl = el('section', 'read-menu'); readMenuEl.hidden = true; readMenuEl.setAttribute('role', 'group');
  $('read-ask').after(readMenuEl);
  const readMenuWant = () => readCurOn && !readEl.hidden && !readEndedFlag();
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
    const foot = el('div', 'read-menu-foot'); const tb = el('button', 'btn read-menu-term', T('read.term.open')); tb.type = 'button';
    tb.addEventListener('click', () => { if (modalOpen()) return; if (readCurId === activeId) readExpandTerm(); });
    foot.append(el('p', 'read-menu-note', T('read.perm.foot')), tb);
    refs.err = el('p', 'read-menu-err'); refs.err.setAttribute('role', 'alert'); refs.err.hidden = true;
    readMenuEl.setAttribute('aria-label', T('read.perm.title')); readMenuErr = '';
    readMenuEl.replaceChildren(head, body, foot, refs.err); readMenuRefs = refs; readMenuPaint();
  }
  function readMenuBuild(m) {
    readMenuEl.classList.toggle('perm', m.kind === 'perm');
    if (m.kind === 'perm') { readPermBuild(m); return; }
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
    const foot = el('div', 'read-menu-foot'); const tb = el('button', 'btn read-menu-term', T('read.menu.term')); tb.type = 'button';
    tb.addEventListener('click', () => { if (modalOpen()) return; if (readCurId === activeId) readExpandTerm(); });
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
    if (was) { readMenuEl.replaceChildren(); readMenuEl.hidden = true; readPeekTxt = null; } // 미리보기를 다시 그리게 한다
    if (wasPerm) renderReadInput(); // 권한 카드가 사라지면 입력창 안내도 그때 거둔다
  }
  function readMenuTick() {
    if (!readMenuWant()) { readMenuSync(); return; }
    const m = readAskCur() ? { ok: false } : readMenuRead();
    if (!m.ok) { readMenuHide(); return; }
    const key = m.kind + '\u0001' + m.sig + '\u0001' + (m.kind === 'menu' ? m.cur + '\u0001' + m.head.join('\n') : m.kind === 'perm' ? String(m.cur) : '');
    if (key === readMenuKey && !readMenuEl.hidden) { readMenuPaint(); return; } // 같으면 DOM 을 건드리지 않는다
    readMenuKey = key;
    readFollow(() => { readMenuBuild(m); readMenuEl.hidden = false; readPeekEl.hidden = true; });
    if (m.kind === 'perm') renderReadInput(); // 입력창 안내를 바로 카드에 맞춘다(다음 갱신까지 「터미널에서 답하세요」가 남지 않게)
  }
  function readMenuSync() { // 타이머를 켜고 끈다. renderReadStatus 가 지나갈 때마다 부른다
    if (readMenuWant()) { if (!readMenuTimer) { readMenuTimer = setInterval(readMenuTick, 500); readMenuTick(); } return; }
    if (readMenuTimer) { clearInterval(readMenuTimer); readMenuTimer = null; }
    readMenuHide();
  }
  function readSumEl(sum, items, label) { // 턴이 끝난 뒤의 한 줄 요약(답변 위. 중단된 질문 아래에도). 누르면 그 턴의 활동 줄 전체를 펼친다(개수와 같은 거름 결과)
    const w = el('div', 'read-act-sumwrap'); const b = el('button', 'read-act-sum', label); b.type = 'button'; b.setAttribute('aria-expanded', String(readSumOpen)); b.setAttribute('aria-label', T('read.act.sum.aria') + ': ' + b.textContent);
    const detail = el('div', 'read-act-sumd'); detail.hidden = !readSumOpen;
    const fill = () => { detail.replaceChildren(); if (readSumOpen) detail.append(readActListEl(true, () => {}, true, items, false)); detail.hidden = !readSumOpen; };
    b.addEventListener('click', () => { if (modalOpen()) return; readSumOpen = !readSumOpen; b.setAttribute('aria-expanded', String(readSumOpen)); fill(); });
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
    const head = el('div', 'read-ask-head'); head.append(el('span', 'read-ask-title', T('read.ask.title')), refs.meta);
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
      const b = el('button', 'btn', T('read.ask.openterm')); b.type = 'button'; b.addEventListener('click', () => { if (modalOpen()) return; readExpandTerm(); });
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
    if (res && res.ok === true) { readAskStore.delete(askId); if (action === 'terminal' && id === activeId) readExpandTerm(); if (action === 'chat' && id === activeId) { try { readTa.focus(); } catch (x) { /* 무시 */ } } await syncWs(); renderReadStatus(); return; } // 카드는 main 이 알린 asked 로 바뀐다
    const r = res && typeof res.reason === 'string' ? res.reason : 'invalid';
    readAskErr = ['expired', 'busy-ui', 'save', 'stale', 'incomplete', 'conflict', 'badtext', 'toolong'].includes(r) ? r : 'invalid';
    const cur = readAskCur(); if (cur && cur.id === askId && readAskRefs) readAskPaint(cur);
    if (r === 'stale' || r === 'expired') syncWs();
  }
  function readTermBtnPaint(wait) { // 읽기 화면 머리의 터미널 단추: 문구(열기/접기)와 대기 점
    const b = $('read-term'); const key = readTermFolded ? 'read.term.open' : 'read.term.fold'; const t = b.querySelector('.read-term-t');
    if (t.textContent !== T(key)) t.textContent = T(key); t.setAttribute('data-i18n', key);
    b.classList.toggle('wait', wait === true);
    const rv = $('read-reveal'); const aw = wsList.find((x) => x.id === activeId); const ra = T('ws.reveal.aria', { title: aw && typeof aw.title === 'string' ? aw.title : '' }); if (rv.getAttribute('aria-label') !== ra) rv.setAttribute('aria-label', ra); // 「Finder에서 보기」 단추의 이름에 작업 공간 제목을 넣는다(setAttribute 로만)
    if (wait === true) b.setAttribute('aria-description', T('read.term.wait.aria')); else b.removeAttribute('aria-description');
  }
  function renderReadStatus() { // 작업 중·답 기다림 표시(읽기 영역 맨 아래 줄)와 접힌 띠의 점·테두리
    renderReadAsk();
    const ux = readCurOn ? readUx() : ''; const wait = ux === 'waiting'; const sessSrc = readCurOn ? readSessSrc() : ''; const comp = sessSrc === 'precompact'; const busy = ux === 'busy' || comp;
    readActRender(); const boxOn = !readActEl.hidden && !comp; // 활동 상자가 보이면 작업 중 한 줄은 상자의 머리가 대신한다(답 대기 안내는 그대로)
    const whyTxt = wait ? readAskWhyTxt() : '';
    const txt = wait ? (whyTxt ? T('read.wait') + ' ' + whyTxt : T('read.wait')) : comp ? T('read.compacting') : busy && !boxOn ? T('read.busy') : readAskExpiredShow() ? T('read.ask.expired') : readAskLeftShow() ? T('read.ask.left') : '';
    const lastAt = readItems.length && readItems[readItems.length - 1] && Number.isFinite(readItems[readItems.length - 1].at) ? readItems[readItems.length - 1].at : 0; const markShown = readMarks.some((m) => m.kind !== 'ask' && m.at >= lastAt); // 이 압축의 구분 줄이 이력에 있다
    const cOn = sessSrc === 'compact' && !markShown; if (readCompactedEl.hidden === cOn) { const nr = readNearBottom(); readCompactedEl.textContent = T('read.compacted'); readCompactedEl.hidden = !cOn; if (nr && !readEl.hidden) readBody.scrollTop = readBody.scrollHeight; } else if (cOn && readCompactedEl.textContent !== T('read.compacted')) readCompactedEl.textContent = T('read.compacted'); // 압축을 마쳤다: 대화 끝에 흐린 한 줄(앱이 만든 줄. 다음 질문이 오면 표지가 죽어 사라진다)
    const near = readNearBottom(); const was = readStatusEl.hidden;
    readStatusEl.classList.toggle('wait', wait);
    readStatusEl.classList.toggle('comp', !wait && comp);
    if (readStatusEl.textContent !== txt) readStatusEl.textContent = txt;
    readStatusEl.hidden = txt === '';
    if (was !== readStatusEl.hidden && near && !readEl.hidden) readBody.scrollTop = readBody.scrollHeight; // 맨 아래를 보고 있었으면 새 줄까지 따라간다
    const stripAlert = readTermFolded && (readNoteKey === 'first-screen' || readNoteKey === 'first-unsent' || readNoteKey === 'img-screen' || readNoteKey === 'img-unsent' || readNoteKey === 'slash-screen' || readNoteKey === 'slash-unsent' || readNoteKey === 'busy-screen' || readNoteKey === 'busy-unsent' || readNoteKey === 'stop-send-screen' || readNoteKey === 'stop-send-unsent' || readNoteKey === 'force-screen' || readNoteKey === 'force-unsent' || readNoteKey === 'force-cleared'); // 첫 메시지·이미지 길이 거부했다: 접힌 터미널 안에 확인 창이 있을 수 있다
    readTermBtnPaint(Lib.readTermWait(readTermFolded, wait, stripAlert)); // 접힌 터미널에 답할 것이 있으면 「터미널 열기」 단추에 주황 점을 단다(펼치지는 않는다)
    readPeekSync(); readMenuSync();
    renderReadInput();
  }
  function placeReadHandle() {
    if (readHandle.hidden) return;
    const c = colsEl.getBoundingClientRect(); const t = termWrap.getBoundingClientRect(); const st = readSt(activeId);
    readHandle.style.left = (t.left - 12) + 'px'; readHandle.style.top = (c.top + 16) + 'px'; readHandle.style.height = Math.max(0, c.height - 32) + 'px';
    readHandle.setAttribute('aria-valuemin', String(Lib.READ_TERM_MIN)); readHandle.setAttribute('aria-valuemax', String(Lib.readTermMax(window.innerWidth, colsApplied().left))); readHandle.setAttribute('aria-valuenow', String(readEffW(st)));
  }
  new ResizeObserver(() => { placeReadHandle(); readFoldPass(); }).observe(colsEl); new ResizeObserver(placeReadHandle).observe(termWrap); new ResizeObserver(() => { readFoldPass(); readFitTa(); }).observe(readEl);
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
    if (idChanged || wantOn !== readCurOn) { if (idChanged) { readDraftSwap(readCurId, id); readMenuHide(); } readCurId = id; readCurOn = wantOn; readTermOver = false; readReset(); if (wantOn) readTick(); } //작업 공간이 바뀌었거나 켜고 꺼졌다: 받아 둔 것을 비우고 새로 받는다
    const on = wantOn && !detailOpen; const narrow = Lib.readIsNarrow(window.innerWidth);
    if (!on || !narrow) readTermOver = false;
    readNotify(); // 켜고 끌 때·활성 작업 공간이 바뀔 때·터미널이 읽기 영역을 덮거나 걷힐 때 main 에 알린다(덮힌 동안은 거짓: 띠가 가려지므로 터미널에 쓰는 동작으로 돌아간다)
    const over = on && readTermOver; const railed = on && !over && (narrow || st.rail === true); const eff = on ? readEffW(st) : 0;
    const ap = colsApplied(); const side = railed && Lib.readSideShown(window.innerWidth, ap.left, ap.right); // 접힌 띠일 때만, 읽기 영역이 360px 이상 남을 때만 오른쪽 카드 열을 같이 보인다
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
    b.setAttribute('aria-label', T('read.open.aria', { name: text })); b.title = T('read.open');
    let busy = false;
    b.addEventListener('click', async () => {
      if (busy || modalOpen() || !readCurId) return;
      busy = true;
      let r = null;
      try { r = await window.maru.readOpenPath(readCurId, token); } catch { r = null; }
      busy = false;
      if (!r || !r.ok) readDropNote(T(Lib.readOpenFailKey()));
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
  // ---- mermaid 그림(§31): 그림은 격리 프레임(sandbox 는 allow-scripts 만 준다) 안에만 있다. 메인은 프레임이 보낸 높이 수만 받는다 ----
  window.addEventListener('message', (ev) => {
    const d = ev.data; if (!d || typeof d !== 'object') return;
    if (Lib.mermaidReadyMsg(d)) { for (const x of mmMap.values()) if (x.frame.isConnected && ev.source === x.frame.contentWindow) { x.send(); break; } return; } // 프레임이 "준비됨"을 알림: 그 프레임에만 코드를 보낸다
    if (!Number.isInteger(d.id)) return;
    const e = mmMap.get(d.id); if (!e || !e.frame.isConnected || ev.source !== e.frame.contentWindow) return; // 우리가 만든 그 프레임의 응답만
    if (Lib.mermaidOpenMsg(d, e.id)) { if (!e.modal && typeof e.open === 'function') e.open(); return; } // 그림을 눌렀다: 모달 프레임이 아니고 이미 열려 있지 않을 때만 연다
    const r = Lib.mermaidReply(d, e.id); if (!r) return;
    if (r.ok) e.ok(r.height); else e.fail();
  });
  // 크게 보기 모달: 새 격리 프레임 하나(같은 약속, 코드와 fit:true 를 보낸다). 한 번에 하나만 열린다. 닫으면 프레임과 수신 항목을 없앤다
  function mmOpenModal(text, opener) {
    if (mmModal || typeof text !== 'string') return;
    const bd = $('dlg-mm'); const id = ++mmSeq;
    const dlg = el('div', 'dialog mm-modal'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', T('read.mm.modal.aria'));
    const head = el('div', 'mm-head'); const src = el('span', 'mm-src', T('read.mm.src')); src.setAttribute('aria-hidden', 'true');
    const warn = el('span', 'read-mm-warn', T('read.mm.fail')); warn.hidden = true; warn.setAttribute('role', 'status');
    const acts = el('div', 'read-mm-acts'); const cp = mmCopyBtn(text);
    const cl = el('button', 'read-mm-cp', T('read.mm.close')); cl.type = 'button';
    acts.append(cp, cl); head.append(src, warn, acts);
    const body = el('div', 'mm-body'); const wait = el('p', 'read-mm-wait', T('read.mm.wait'));
    const frame = document.createElement('iframe');
    frame.className = 'mm-frame'; frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer'); frame.setAttribute('title', T('read.mm.frame.aria')); frame.tabIndex = -1;
    frame.style.visibility = 'hidden';
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + ' mermaid'); pre.append(el('code', '', text)); pre.hidden = true;
    body.append(wait, frame, pre); dlg.append(head, body); bd.replaceChildren(dlg);
    let state = 'wait';
    const entry = {
      id, frame, timer: null, sent: false, modal: true,
      ok: () => { if (state !== 'wait') return; if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } state = 'ok'; wait.hidden = true; frame.style.visibility = ''; },
      fail: () => { if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } state = 'fail'; mmMap.delete(id); frame.remove(); wait.hidden = true; warn.hidden = false; pre.hidden = false; },
      send: () => {
        if (entry.sent || state === 'fail' || !frame.contentWindow) return;
        entry.sent = true;
        try { frame.contentWindow.postMessage({ id, code: text, colors: mmColors(), fit: true }, '*'); } catch (x) { entry.fail(); }
      },
    };
    mmMap.set(id, entry);
    frame.addEventListener('load', entry.send);
    entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait') entry.fail(); }, Lib.MERMAID_TIMEOUT_MS);
    const onBlur = () => { setTimeout(() => { if (mmModal && document.activeElement === frame) cl.focus(); }, 0); }; // 프레임 안을 눌러 포커스가 들어가면 Esc 가 부모에 오지 않는다: 닫기 단추로 되돌린다
    window.addEventListener('blur', onBlur);
    let down = false;
    bd.onmousedown = (e) => { down = e.target === bd; };
    bd.onclick = (e) => { const was = down; down = false; if (was && e.target === bd && mmModal) mmModal.close(); };
    const m = openModal(bd, cl, {
      close: () => {
        if (!mmModal) return;
        mmModal = null;
        window.removeEventListener('blur', onBlur); bd.onmousedown = null; bd.onclick = null;
        if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
        mmMap.delete(id); frame.remove(); bd.replaceChildren();
        closeModal(bd);
      },
    });
    if (opener) m.prev = opener;
    cl.addEventListener('click', () => { if (mmModal) mmModal.close(); });
    mmModal = { entry, close: () => m.close() };
    frame.src = 'maru-mm://frame/index.html';
  }
  function mmCopyBtn(text) { // 코드 복사 단추(그림 상자 머리줄과 모달이 같이 쓴다)
    const cp = el('button', 'read-mm-cp', T('read.code.copy')); cp.type = 'button'; cp.setAttribute('aria-label', T('read.code.copy.aria'));
    let timer = null;
    cp.addEventListener('click', async () => {
      let ok = false; try { ok = (await window.maru.readCopy(text)) === true; } catch { ok = false; }
      cp.textContent = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.classList.toggle('done', ok);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { cp.textContent = T('read.code.copy'); cp.classList.remove('done'); timer = null; }, 1500);
    });
    return cp;
  }
  function mmColors() { const o = {}; for (const k of Lib.MERMAID_COLOR_KEYS) o[k] = cssVar('--' + k); return Lib.mermaidColors(o); }
  function readMermaid(b, key) {
    const text = b.text;
    const old = key ? mmBoxes.get(key) : null;
    if (old && !mmUsed.has(key)) { mmUsed.add(key); old.entry.reattach(); return old.w; } // 같은 열쇠: 지난 상자를 그대로 쓴다(그림·코드 선택, 크게 보기, 다 그린 상태가 남는다)
    const id = ++mmSeq;
    const w = el('div', 'read-code read-mm'); const head = el('div', 'read-mm-head');
    const tag = el('span', 'read-mm-lang', 'mermaid'); tag.setAttribute('aria-hidden', 'true');
    const warn = el('span', 'read-mm-warn', T('read.mm.fail')); warn.hidden = true; warn.setAttribute('role', 'status');
    const acts = el('div', 'read-mm-acts');
    const seg = el('div', 'read-mm-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', T('read.mm.view.aria'));
    const bDraw = el('button', 'read-mm-b on', T('read.mm.draw')); const bCode = el('button', 'read-mm-b', T('read.mm.code'));
    for (const x of [bDraw, bCode]) x.type = 'button';
    bDraw.setAttribute('aria-pressed', 'true'); bCode.setAttribute('aria-pressed', 'false');
    seg.append(bDraw, bCode);
    const cp = mmCopyBtn(text);
    const bigB = el('button', 'read-mm-cp', T('read.mm.big')); bigB.type = 'button';
    acts.append(seg, cp, bigB); head.append(tag, warn, acts);
    const stage = el('div', 'read-mm-stage'); const wait = el('p', 'read-mm-wait', T('read.mm.wait'));
    const frame = document.createElement('iframe');
    frame.className = 'read-mm-frame'; frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', T('read.mm.frame.aria')); frame.classList.add('off'); // 'off': 보이지 않아도 자리는 두어 프레임 안에서 크기를 잴 수 있게 한다
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + ' mermaid'); pre.append(el('code', '', text)); pre.hidden = true;
    const srcw = el('div', 'read-mm-srcw'); const srcTag = el('span', 'read-mm-src', T('read.mm.src')); srcTag.setAttribute('aria-hidden', 'true'); srcw.append(srcTag); // 출처 표지: 메인 문서의 요소다(프레임 안이 아니다). 스크롤 중에도 보이게 sticky
    stage.append(srcw, wait, frame, pre); w.append(head, stage);
    let mode = 'draw'; let h = 0; let state = 'wait'; // wait | ok | fail
    const MM_MAX_H = 480; // 상자 안 그림의 높이 상한(더 크게는 모달로)
    const setH = () => { frame.style.height = (h > 0 ? Math.min(h, MM_MAX_H) : 0) + 'px'; };
    const view = () => {
      const f = state === 'fail'; const showFrame = !f && mode === 'draw' && state === 'ok';
      frame.classList.toggle('off', !showFrame); srcw.hidden = !showFrame; wait.hidden = !(state === 'wait' && mode === 'draw'); pre.hidden = !(f || mode === 'code');
      warn.hidden = !f; seg.hidden = f; bigB.hidden = f || mode !== 'draw';
      bDraw.classList.toggle('on', mode === 'draw'); bCode.classList.toggle('on', mode === 'code');
      bDraw.setAttribute('aria-pressed', String(mode === 'draw')); bCode.setAttribute('aria-pressed', String(mode === 'code'));
      w.classList.toggle('mm-code', f || mode === 'code');
    };
    let again = false; // 상자를 새 목록으로 옮겨 프레임이 다시 실렸고, 아직 다시 그린 답이 오지 않았다
    const entry = {
      id, frame, timer: null, sent: false, // sent: 이 프레임 문서에 코드를 보냈는가. 프레임 문서가 새로 실리면(reattach) 다시 false
      ok: (hh) => { if (state === 'fail') return; if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } again = false; state = 'ok'; h = Math.min(hh, 20000); readFollow(() => { setH(); view(); }); },
      fail: () => { if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } again = false; state = 'fail'; mmMap.delete(id); frame.remove(); view(); },
      reattach: () => { // 읽기 화면을 다시 그리며 이 상자가 새 목록으로 옮겨진다: 프레임이 다시 실리므로 ready 를 받으면 코드를 다시 보내고, 5초 한도를 다시 건다
        if (state === 'fail') return;
        entry.sent = false;
        if (state === 'ok') again = true;
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait' || again) entry.fail(); }, Lib.MERMAID_TIMEOUT_MS);
      },
    };
    mmMap.set(id, entry);
    if (key) { mmBoxes.set(key, { w, entry }); mmUsed.add(key); }
    entry.send = () => { // 코드는 프레임 문서마다 한 번: 프레임의 ready 를 받았을 때나 iframe 의 load 뒤, 먼저 오는 쪽
      if (entry.sent || state === 'fail' || !frame.contentWindow) return;
      entry.sent = true;
      try { frame.contentWindow.postMessage({ id, code: text, colors: mmColors() }, '*'); } catch (x) { entry.fail(); }
    };
    frame.addEventListener('load', entry.send);
    entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait') entry.fail(); }, Lib.MERMAID_TIMEOUT_MS); // 5초 안에 못 그리면 프레임을 버리고 코드로
    frame.src = 'maru-mm://frame/index.html';
    bDraw.addEventListener('click', () => { mode = 'draw'; view(); });
    bCode.addEventListener('click', () => { mode = 'code'; view(); });
    entry.text = text; entry.opener = bigB;
    entry.open = () => { if (state === 'ok' && mode === 'draw') mmOpenModal(text, bigB); }; // 그림 상자가 그림을 보이는 중일 때만(이미 모달이 열려 있으면 mmOpenModal 이 무시한다)
    bigB.addEventListener('click', () => { if (modalOpen()) return; mmOpenModal(text, bigB); });
    view();
    return w;
  }
  function readCode(b, ctx) {
    if (ctx && typeof ctx === 'object') { // mermaid: 한도 안이면 그림(§31). 한 답변에 6개까지
      const v = Lib.mermaidDrawVerdict(Object.assign({ t: 'code' }, b), ctx.mmDrawn || 0);
      if (v.draw) {
        const key = Lib.mermaidBoxKey(ctx.sess, ctx.ans, ctx.mmDrawn || 0, typeof b.text === 'string' ? b.text : '');
        ctx.mmDrawn = (ctx.mmDrawn || 0) + 1;
        const w = readMermaid(b, key); if (key && Array.isArray(ctx.mmKeys)) ctx.mmKeys.push(key); return w;
      }
    }
    const lang = typeof b.lang === 'string' ? b.lang.trim().slice(0, 40) : '';
    const w = el('div', 'read-code' + (lang ? ' has-lang' : ''));
    if (lang) { const l = el('span', 'read-code-lang', lang); l.setAttribute('aria-hidden', 'true'); w.append(l); }
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + (lang ? ' ' + lang : ''));
    const text = typeof b.text === 'string' ? b.text : '';
    pre.append(el('code', '', text)); w.append(pre);
    if (text.trim() !== '') { // 복사 단추: 블록의 글 그대로를 클립보드에 넣는다(main 이 쓴다). 다른 동작은 없다
      const cp = el('button', 'read-code-copy', T('read.code.copy')); cp.type = 'button'; cp.setAttribute('aria-label', T('read.code.copy.aria'));
      let timer = null;
      cp.addEventListener('click', async () => {
        let ok = false; try { ok = (await window.maru.readCopy(text)) === true; } catch { ok = false; }
        cp.textContent = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.classList.toggle('done', ok);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { cp.textContent = T('read.code.copy'); cp.classList.remove('done'); timer = null; }, 1500);
      });
      w.classList.add('has-copy'); w.append(cp);
    }
    return w;
  }
  // ---- 화면 블록(에이전트가 만든 화면): 점선 상자 안에 정해진 부품만 그린다. 글은 모두 textContent, 막대 폭만 계산한 숫자 퍼센트 ----
  // @MX:ANCHOR [surf-fill-btn] 단추가 입력창에 글을 채운다(보내지 않는다)
  // @MX:SPEC docs/specs/surface-block.md
  // @MX:WARN 여기서 보내기 IPC 를 부르지 않는다
  // @MX:REASON 부르면 모델이 쓴 글이 사용자 확인 없이 전송된다
  function readTaReplace(text) { // 입력창의 글 전체를 바꾼다. 되돌리기(Cmd+Z) 기록에 남도록 execCommand 로 넣고, 안 되면 값을 바로 쓴다
    readLbFix = ''; // execCommand 가 input 처리기를 바로 부른다: 남아 있던 줄바꿈 고치기 표시가 보내기로 이어지지 않게 먼저 지운다
    readTa.focus(); let done = false;
    try { readTa.select(); done = document.execCommand('insertText', false, text) === true && readTa.value === text; } catch (x) { done = false; }
    if (!done) readTa.value = text;
  }
  function readFillUndo() { // 안내의 「되돌리기」: 바꿔 넣기 전의 글을 되살린다. 보내지 않는다
    if (readNoteKey !== 'fillswap' || readFillPrev === null || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const prev = readFillPrev; readFillPrev = null; readTaReplace(prev);
    readLastFill = ''; readNoteKey = ''; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 「되돌리기」를 눌렀다면 그 Enter 가 보내기로 이어지지 않게 채울 때와 같이 잠깐 막는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
  }
  function readSurfFill(btn, text) { // 단추: 입력창에 글을 넣고 포커스만 준다. 보내는 함수와 보내기 IPC 는 부르지 않는다
    if (btn.disabled || btn.dataset.last !== '1' || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const c = Lib.readCleanSend(text); if (!c.ok || c.text !== text) return; // 입력창이 보낼 때와 같은 정리를 한 번 더 거친다. 비거나, 정리한 글이 단추의 글과 다르면 채우지 않는다(보이는 글과 채우는 글이 같아야 한다)
    const plan = Lib.readFillPlan(readTa.value, c.text); if (plan === 'none') return;
    if (plan === 'same') { readTa.focus(); return; } // 이미 같은 글이다: 안내를 덮지 않는다
    const prev = readTa.value; const chained = readNoteKey === 'fillswap' && readFillPrev !== null && prev === readLastFill; const keep = Lib.readFillPrevNext(plan, prev, chained, readFillPrev);
    readTaReplace(c.text); // 글이 있어도 바꿔 넣는다. 첨부는 그대로 둔다. 쓰던 글은 안내의 「되돌리기」와 Cmd+Z 로 되찾는다
    readFillPrev = keep; readLastFill = c.text; readNoteKey = plan === 'swap' ? 'fillswap' : 'fillok'; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 단추를 눌렀다면 그 Enter 의 keyup 이 올 때까지 입력창 Enter 는 보내지 않는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    window.maru.readMark('fill');
  }
  function readSurfBtn(text, cls, last) {
    const b = el('button', 'read-sb ' + cls); b.type = 'button';
    b.dataset.last = last ? '1' : '0'; b.disabled = true; // 켜짐 여부는 readSurfRefresh 가 맞춘다
    if (cls === 'opt') b.append(el('span', 'read-sb-t', text), surfSvgIcon(SURF_FILL_D)); else b.textContent = text; // 선택지: 오른쪽 끝에 "입력창에 채움" 아이콘
    b.addEventListener('click', () => readSurfFill(b, text));
    return b;
  }
  function readSurfRefresh() { // 마지막 답변의 단추만, 입력창이 글을 받을 수 있을 때만 누를 수 있다
    const ok = readCurOn && !readEl.hidden && !readSending && !readSurfHold && readLock() === '';
    for (const b of readList.querySelectorAll('.read-sb')) { const d = !(ok && b.dataset.last === '1'); if (b.disabled !== d) b.disabled = d; }
  }
  // ---- 읽기 화면의 아이콘·그래프(§25). 전부 SVG 를 createElementNS 로 만든다. 경로 데이터는 아래 상수만 쓰고 블록의 글은 textContent 로만 넣는다 ----
  const SVGNS = 'http://www.w3.org/2000/svg';
  const SURF_ICON_D = { // 24x24 선 아이콘. 이름은 Lib.SURF_ICONS 의 허용 목록과 같다
    sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
    cloud: 'M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18Z',
    rain: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M8 17l-1 3 M12 17l-1 3 M16 17l-1 3',
    snow: 'M12 2v20 M4 7l16 10 M20 7L4 17 M9 3.5l3 2.5 3-2.5 M9 20.5l3-2.5 3 2.5',
    storm: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M12 13l-3 5h4l-2 4',
    wind: 'M3 8h11a3 3 0 1 0-3-3 M3 12h16a3 3 0 1 1-3 3 M3 16h8',
    fog: 'M4 8h16 M3 12h14 M6 16h15 M9 20h8',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
    up: 'M12 19V5 M5 12l7-7 7 7', down: 'M12 5v14 M5 12l7 7 7-7', flat: 'M5 12h14',
    check: 'M5 12.5l4.5 4.5L19 7', warn: 'M12 3L2 20h20Z M12 10v5 M12 17.5v.5',
    clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7v5l3 2', calendar: 'M4 6h16v14H4Z M4 10h16 M8 3v4 M16 3v4',
    money: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5 M12 6.5V8 M12 16v1.5',
    home: 'M3 11l9-8 9 8 M5 10v10h14V10 M10 20v-6h4v6', user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
    file: 'M6 3h8l5 5v13H6Z M14 3v5h5 M9 13h6 M9 17h6', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z',
  };
  // @MX:WARN 블록의 글을 속성이나 HTML 문자열로 넣지 않고 textContent 로만 넣는다
  // @MX:REASON 넣으면 화면에 코드가 들어간다
  function svgEl(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k of Object.keys(attrs || {})) e.setAttribute(k, String(attrs[k]));
    if (text !== undefined) e.textContent = String(text);
    return e;
  }
  function surfSvgIcon(d, cls) {
    const s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    s.setAttribute('class', 'read-surf-ic' + (cls ? ' ' + cls : '')); s.append(svgEl('path', { d })); return s;
  }
  // @MX:ANCHOR [surf-icon-draw] 허용 목록의 아이콘만 SVG 로 만든다
  // @MX:SPEC docs/specs/surface-block.md
  function surfIcon(name, cls) { // 허용 목록 밖의 이름은 아이콘 없이(null)
    const n = Lib.surfIcon(name); if (!n || !Object.prototype.hasOwnProperty.call(SURF_ICON_D, n)) return null;
    return surfSvgIcon(SURF_ICON_D[n], cls);
  }
  const SURF_FILL_D = 'M9 10l-5 5 5 5 M20 4v7a4 4 0 0 1-4 4H4'; // 앱 안의 표시용(선택지 단추의 "입력창에 채움" 꺾인 화살표). 블록의 글로는 고를 수 없다
  function surfChartTable(p) { // 숫자가 아닌 값이 있어 그래프를 그리지 않을 때: 같은 데이터를 이름·값 두 열의 표로
    const cell = (v) => [{ s: 'text', v: String(v) }];
    return readTable({ head: [cell(T('read.surf.col.name')), cell(T('read.surf.col.value'))], align: ['left', 'left'], rows: (Array.isArray(p.rows) ? p.rows : []).map((r) => [cell(Array.isArray(r) ? r[0] : ''), cell(Array.isArray(r) ? r[1] : '')]) });
  }
  // @MX:ANCHOR [surf-chart] line 과 bars 그래프를 SVG 로 그린다
  // @MX:SPEC docs/specs/surface-block.md
  function surfChart(box, p) {
    const w = el('div', 'read-surf-gr');
    const unit = typeof p.unit === 'string' ? p.unit : ''; const title = typeof p.title === 'string' ? p.title : '';
    if (title || unit) { const h = el('p', 'read-surf-tt', title); if (unit) h.append(el('span', 'read-surf-un', (title ? ' · ' : '') + unit)); w.append(h); }
    const pts = Array.isArray(p.points) ? p.points.filter((q) => q && Number.isFinite(q.value)) : [];
    const ax = p.axis && Number.isFinite(p.axis.min) && Number.isFinite(p.axis.max) ? p.axis : null;
    if (p.fallback === true || !ax || pts.length < 2) { w.append(surfChartTable(p)); box.append(w); return; }
    const isBars = p.kind === 'bars'; const n = pts.length;
    const sf = (v) => Lib.surfFmtShort(v, lang); // 눈금·값 글자: 큰 수는 짧게. title 에는 줄이지 않은 값을 넣는다
    const ticks = (Array.isArray(ax.ticks) ? ax.ticks : []).filter((tk) => Number.isFinite(tk));
    const tw = (s) => Array.from(String(s)).reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 12.5 : 7.4), 0); // 12px 글자의 대략적 폭(한글은 넓다)
    let tickW = 0; for (const tk of ticks) tickW = Math.max(tickW, tw(sf(tk)));
    const W = 640; const H = 190; const L = Math.max(56, Math.ceil(tickW) + 14); const R = 12; const Tp = 14; const B = 32; const pw = W - L - R; const ph = H - Tp - B; // 왼쪽 여백은 가장 긴 눈금 글자에 맞춰 넓힌다
    const span = ax.max - ax.min || 1; const yv = (v) => Tp + (ax.max - v) / span * ph;
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (title || T('read.surf.chart')) + (unit ? ' (' + unit + ')' : '') });
    svg.setAttribute('class', 'read-surf-svg');
    for (const tk of ticks) {
      const y = yv(tk);
      svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'g-grid' }), svgEl('text', { x: L - 6, y: y + 4, class: 'g-tick', 'text-anchor': 'end' }, sf(tk)));
    }
    const xs = pts.map((q, k) => (isBars ? L + (k + 0.5) * pw / n : n > 1 ? L + 14 + k * (pw - 28) / (n - 1) : L + pw / 2));
    const y0 = yv(Math.min(Math.max(0, ax.min), ax.max));
    if (isBars) svg.append(svgEl('line', { x1: L, x2: W - R, y1: y0, y2: y0, class: 'g-base' }));
    const labels = (Array.isArray(p.labels) ? p.labels.filter((k) => Number.isInteger(k) && k >= 0 && k < n) : []);
    const gap = labels.length > 1 ? xs[labels[1]] - xs[labels[0]] : pw; const maxCh = Math.max(2, Math.floor(gap / 11));
    const cut = (s) => { const a = Array.from(String(s)); return a.length > maxCh ? a.slice(0, maxCh - 1).join('') + '…' : a.join(''); };
    const tip = (q) => q.name + ': ' + (typeof q.text === 'string' && q.text ? q.text : Lib.surfFmt(q.value)) + (unit ? ' ' + unit : '');
    if (isBars) {
      const bw = Math.min(48, pw / n * 0.62);
      pts.forEach((q, k) => {
        const y = yv(q.value); const top = Math.min(y, y0); const h = Math.max(1, Math.abs(y - y0));
        const r = svgEl('rect', { x: xs[k] - bw / 2, y: top, width: bw, height: h, rx: 2, class: 'g-bar' + (q.value < 0 ? ' neg' : '') }); r.append(svgEl('title', {}, tip(q))); svg.append(r);
        if (n <= 16) svg.append(svgEl('text', { x: xs[k], y: q.value < 0 ? top + h + 12 : top - 4, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value))); // 막대가 16개를 넘으면 값 글자는 없다(title 에는 있다)
      });
    } else {
      svg.append(svgEl('polyline', { points: pts.map((q, k) => xs[k].toFixed(1) + ',' + yv(q.value).toFixed(1)).join(' '), class: 'g-line' }));
      pts.forEach((q, k) => {
        const c = svgEl('circle', { cx: xs[k], cy: yv(q.value), r: 4, class: 'g-dot' }); c.append(svgEl('title', {}, tip(q))); svg.append(c);
        if (n <= 8) svg.append(svgEl('text', { x: xs[k], y: yv(q.value) - 9, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value)));
      });
    }
    for (const k of labels) { // 이름표가 viewBox 를 넘으면 끝점은 끝 맞춤, 첫 이름표는 시작 맞춤
      const txt = cut(pts[k].name); const half = tw(txt) / 2;
      const anchor = xs[k] + half > W ? 'end' : xs[k] - half < 0 ? 'start' : 'middle';
      svg.append(svgEl('text', { x: xs[k], y: H - 10, class: 'g-x', 'text-anchor': anchor }, txt));
    }
    w.append(svg); box.append(w);
  }
  function surfRanges(box, p, items) {
    const mn = Number.isFinite(p.min) ? p.min : 0; const mx = Number.isFinite(p.max) ? p.max : 1; const span = mx - mn;
    const g = el('div', 'read-surf-rg');
    for (const s of items) {
      if (!s || !Number.isFinite(s.low) || !Number.isFinite(s.high)) continue;
      const r = el('div', 'read-surf-rr'); const lf = el('span', 'read-surf-rl'); const ic = surfIcon(s.icon); if (ic) lf.append(ic);
      lf.append(el('span', 'read-surf-rn', String(s.name)), el('span', 'read-surf-rv', String(s.lowText)));
      const tr = el('div', 'read-surf-rt'); tr.setAttribute('aria-hidden', 'true');
      const a = span > 0 ? (s.low - mn) / span : 0; const b = span > 0 ? (s.high - mn) / span : 1;
      const f = el('span', 'read-surf-rf'); f.style.left = (Math.min(1, Math.max(0, a)) * 100).toFixed(2) + '%'; f.style.width = Math.max(1.5, (Math.min(1, Math.max(0, b)) - Math.min(1, Math.max(0, a))) * 100).toFixed(2) + '%'; tr.append(f);
      r.append(lf, tr, el('span', 'read-surf-rv', String(s.highText))); g.append(r);
    }
    box.append(g);
  }
  // 상태 아이콘(§27). 경로는 코드 상수만. 블록의 글은 아이콘 모양을 고르지 못하고, 낱말은 Lib.surfTagKind·surfCheckState 의 허용 목록으로만 종류가 정해진다
  const SURF_STATE_D = {
    ok: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M8 12.5l3 3 5-6', no: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', skip: 'M7 12h10',
    pos: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M8 12.5l3 3 5-6', warn: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7.5v5 M12 16v.5',
    neg: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M9 9l6 6 M15 9l-6 6',
  };
  const SURF_CHEV_D = 'M6 9l6 6 6-6';
  function surfStateIcon(kind) { return surfSvgIcon(SURF_STATE_D[kind], 'st st-' + kind); }
  function surfChecks(box, items, ctx) { // check 묶음: 블록의 모든 check 를 모아 접는 머리줄(「확인」 + 개수) 아래에 둔다. 기본은 접힘. 머리줄은 앱이 만든 button 이다
    const list = items.filter((s) => s && Lib.surfCheckState(s.state) && typeof s.item === 'string' && s.item);
    if (!list.length) return;
    const key = String(ctx && ctx.key) + '#chk';
    const w = el('div', 'read-surf-fold read-surf-chk'); const bid = 'rsf-' + String(readSurfSeq++);
    const btn = el('button', 'read-surf-fold-h'); btn.type = 'button'; btn.setAttribute('aria-controls', bid);
    const cn = Lib.surfCheckCounts(list); const bits = [];
    if (cn.no > 0) bits.push(T('read.surf.chk.no', { n: cn.no }));
    if (cn.skip > 0) bits.push(T('read.surf.chk.skip', { n: cn.skip }));
    const tl = el('span', 'read-surf-fold-l'); tl.append(el('span', 'read-surf-sec-t', T('read.surf.chk.head')));
    const r = el('span', 'read-surf-fold-r'); r.append(el('span', 'read-surf-fold-n', bits.length ? bits.join(' · ') : T('read.surf.chk.all')), surfSvgIcon(SURF_CHEV_D, 'chev'));
    btn.append(tl, r);
    const bd = el('div', 'read-surf-fold-b'); bd.id = bid;
    const apply = () => { const o = readSurfOpen.has(key); btn.setAttribute('aria-expanded', String(o)); bd.hidden = !o; w.classList.toggle('open', o); };
    btn.addEventListener('click', () => { if (readSurfOpen.has(key)) readSurfOpen.delete(key); else { if (readSurfOpen.size > 500) readSurfOpen.clear(); readSurfOpen.add(key); } apply(); });
    const ul = el('ul', 'read-surf-chk-l');
    for (const s of list) {
      const st = Lib.surfCheckState(s.state); const li = el('li', 'read-surf-chk-i st-' + st); const ic = el('span', 'read-surf-chk-ic'); ic.append(surfStateIcon(st)); ic.title = T('read.surf.chk.' + st + '.t'); ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', T('read.surf.chk.' + st + '.t'));
      const tx = el('span', 'read-surf-chk-x'); tx.append(el('span', 'read-surf-chk-n', String(s.item))); if (s.basis) tx.append(el('span', 'read-surf-chk-b', String(s.basis)));
      li.append(ic, tx); ul.append(li);
    }
    bd.append(ul); apply(); w.append(btn, bd); box.append(w);
  }
  function surfWarns(box, ws) { // 연달은 warn 은 경고 상자 하나에 줄로: 줄마다 경고 아이콘 + 결과(굵게, 60자 넘으면 보통) + 조건(아래 줄)
    const w = el('div', 'read-surf-warn'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', T('read.surf.warn'));
    for (const p of ws) {
      if (!p || typeof p.text !== 'string' || !p.text) continue;
      const r = el('div', 'read-surf-warn-r'); const ic = surfIcon('warn'); const x = el('span', 'read-surf-warn-x');
      x.append(el('span', 'read-surf-warn-t' + (Lib.surfWarnBold(p.text) ? ' b' : ''), p.text)); if (typeof p.cond === 'string' && p.cond) x.append(el('span', 'read-surf-warn-c', p.cond));
      if (ic) r.append(ic); r.append(x); w.append(r);
    }
    if (w.childNodes.length) box.append(w);
  }
  function surfCardList(box, items) { // 상태 목록: 줄 하나 = 상태 아이콘 칸 + 이름 + 설명(+ 상태 낱말이 아닌 태그). 색은 아이콘에만
    const l = el('div', 'read-surf-cl' + (items.some((s) => s && Lib.surfTagKind(s.tag)) ? '' : ' noic')); // 상태 낱말 태그가 하나도 없으면 빈 아이콘 칸을 없앤다
    for (const s of items) {
      if (!s) continue; const tk = Lib.surfTagKind(s.tag); const r = el('div', 'read-surf-cli');
      const ic = el('span', 'read-surf-cli-i'); if (tk) { ic.append(surfStateIcon(tk)); ic.title = String(s.tag); ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', String(s.tag)); } else ic.setAttribute('aria-hidden', 'true'); // 상태가 없어도 칸은 둔다(열을 맞춘다)
      const d = el('span', 'read-surf-cli-d'); if (s.desc) d.append(document.createTextNode(String(s.desc)));
      if (s.tag && !tk) d.append(el('span', 'read-surf-cli-g', String(s.tag)));
      r.append(ic, el('span', 'read-surf-cli-n', String(s.title)), d); l.append(r);
    }
    box.append(l);
  }
  function readSurfPart(box, p, last, ctx) {
    if (!p || typeof p !== 'object') return;
    const items = Array.isArray(p.items) ? p.items : [];
    if (p.t === 'chart') { surfChart(box, p); return; }
    if (p.t === 'ranges') { surfRanges(box, p, items); return; }
    if (p.t === 'strips' && Lib.surfStripsList(items)) { // 작은 글이 긴 묶음: 칸 대신 줄 목록(아이콘 · 머리 · 값 · 작은 글 전체). 한 묶음 안에서 모양을 섞지 않는다
      const anyIc = items.some((s) => s && surfIcon(s.icon));
      const g = el('div', 'read-surf-cl read-surf-sl' + (anyIc ? '' : ' noic'));
      for (const s of items) {
        const r = el('div', 'read-surf-cli'); const i = el('span', 'read-surf-cli-i'); const ic = surfIcon(s.icon); if (ic) i.append(ic);
        r.append(i, el('span', 'read-surf-sl-h', String(s.head)), el('span', 'read-surf-cli-n', String(s.value)), el('span', 'read-surf-cli-d', s.sub ? String(s.sub) : '')); g.append(r);
      }
      box.append(g); return;
    }
    if (p.t === 'strips') {
      const g = el('div', 'read-surf-strips');
      for (const s of items) {
        const c = el('div', 'read-surf-strip'); c.append(el('span', 'read-surf-strip-h', String(s.head)));
        const ic = surfIcon(s.icon); if (ic) c.append(ic);
        c.append(el('span', 'read-surf-strip-v', String(s.value))); if (s.sub) c.append(el('span', 'read-surf-strip-s', String(s.sub))); g.append(c);
      }
      box.append(g); return;
    }
    if (p.t === 'stats') {
      const g = el('div', 'read-surf-stats'); g.style.setProperty('--n', String(Lib.surfStatCols(items.length))); // 열 수는 개수에 맞춘다(혼자 남는 칸이 없게)
      for (const s of items) {
        const wn = s.trend === 'warn'; // warn: 값은 --ink 그대로, 설명 줄에만 경고색과 경고 아이콘. up·down 은 설명 줄의 화살표만(색 없음)
        const c = el('div', 'read-surf-stat' + (wn ? ' st-warn' : '')); if (wn) c.append(el('span', 'read-surf-sr', T('read.surf.warn') + ': ')); // 화면 읽기 프로그램이 경고를 알 수 있게
        c.append(el('span', 'read-surf-stat-l', String(s.label)), el('span', 'read-surf-stat-v', String(s.value)));
        const tr = s.trend === 'up' || s.trend === 'down' ? s.trend : '';
        if (s.note || tr || wn) {
          const n = el('span', 'read-surf-stat-n' + (tr ? ' ' + tr : '')); if (wn) { const wi = surfIcon('warn'); if (wi) n.append(wi); } // 주의 줄 앞 경고 아이콘(설명이 비어도 아이콘만 그린다)
          if (tr) { n.append(surfIcon(tr), el('span', 'read-surf-sr', T('read.surf.' + tr) + ': ')); n.title = T('read.surf.' + tr); }
          if (s.note) { n.append(document.createTextNode(String(s.note))); n.title = (tr ? T('read.surf.' + tr) + ': ' : '') + String(s.note); } // 한 줄 말줄임: 전체 글은 title 속성에(문자열 대입). 증감 글을 덮지 않는다
          c.append(n);
        }
        g.append(c);
      }
      box.append(g);
    } else if (p.t === 'bars') {
      const g = el('div', 'read-surf-bars');
      for (const s of items) {
        const pct = Number.isFinite(s.value) && Number.isFinite(s.max) && s.max > 0 ? Math.round(Math.min(1, Math.max(0, s.value / s.max)) * 1000) / 10 : 0;
        const r = el('div', 'read-surf-bar'); const tr = el('div', 'read-surf-bar-t'); const f = el('span', 'read-surf-bar-f'); f.style.width = pct + '%'; tr.append(f); tr.setAttribute('aria-hidden', 'true');
        r.append(el('span', 'read-surf-bar-l', String(s.label)), tr, el('span', 'read-surf-bar-x', String(s.text))); g.append(r);
      }
      box.append(g);
    } else if (p.t === 'kv') {
      const gr = Lib.surfKvShort(items); // 값이 모두 짧으면 가로 3칸 격자(이름 위, 값 아래), 하나라도 길면 세로 목록
      const d = el('dl', 'read-surf-kv' + (gr ? ' grid' : ''));
      for (const s of items) { if (gr) { const c = el('div'); c.append(el('dt', '', String(s.k)), el('dd', '', String(s.v))); d.append(c); } else d.append(el('dt', '', String(s.k)), el('dd', '', String(s.v))); }
      box.append(d);
    } else if (p.t === 'checks') {
      surfChecks(box, items, ctx);
    } else if (p.t === 'note') {
      if (p.kind === 'warn') surfWarns(box, [p]); // 연달은 warn 은 readSurfParts 가 한 상자로 묶는다. 여기는 혼자 온 경우
      else { const nb = el('div', 'read-surf-note'); nb.append(el('p', 'read-surf-note-x', String(p.text))); box.append(nb); } // 상자는 블록 폭, 글 요소만 줄 길이를 제한한다
    } else if (p.t === 'table') {
      const w = el('div', 'read-surf-tb' + (Array.isArray(p.head) && p.head.length <= 3 ? ' fit' : '')); if (p.title) w.append(el('p', 'read-surf-tt', String(p.title)));
      w.append(readTable(p)); if (p.cut === true) w.append(el('p', 'read-note', T('read.cut'))); box.append(w); // 1부의 표 그리기 함수를 다시 쓴다
    } else if (p.t === 'choice') {
      const w = el('div', 'read-surf-ch'); w.append(el('p', 'read-surf-q', String(p.q)));
      const o = el('div', 'read-surf-opts' + (Lib.surfChoiceRow(p.options) ? ' row' : '')); for (const s of Array.isArray(p.options) ? p.options : []) if (typeof s === 'string' && s) o.append(readSurfBtn(s, 'opt', last));
      w.append(o); box.append(w);
    } else if (p.t === 'section') {
      const h = el('div', 'read-surf-sec'); h.append(el('span', 'read-surf-sec-t', String(p.title))); if (p.desc) h.append(el('span', 'read-surf-sec-d', String(p.desc))); box.append(h); // 머리일 뿐 뒤의 부품을 감싸지 않는다
    } else if (p.t === 'cards') {
      if (Lib.surfCardsList(items)) { surfCardList(box, items); return; } // 설명이 길거나 5개 이상이면 상자 없는 상태 목록
      const g = el('div', 'read-surf-cards'); g.style.setProperty('--n', String(Lib.surfCardCols(items.length))); // 단추가 아니다: 클릭 처리·hover 없음
      for (const s of items) { const c = el('div', 'read-surf-card'); const tk = Lib.surfTagKind(s.tag); if (s.tag) c.append(el('span', 'read-surf-card-g' + (tk ? ' k-' + tk : ''), String(s.tag))); else { const e = el('span', 'read-surf-card-g'); e.setAttribute('aria-hidden', 'true'); c.append(e); } /* 태그가 없어도 자리 높이는 둔다 */ c.append(el('span', 'read-surf-card-t', String(s.title))); if (s.desc) c.append(el('span', 'read-surf-card-d', String(s.desc))); g.append(c); }
      box.append(g);
    } else if (p.t === 'text') box.append(el('p', '', String(p.text)));
  }
  const readSurfOpen = new Set(); // 펼친 closed 구역(답변 key + '#' + 부품 번호). 같은 답변을 다시 그려도 유지한다
  const readSurfDevOpen = new Set(); // 시험 전용(readsurfsteopen): 첫 closed 구역을 펼쳐 둔 답변
  // @MX:ANCHOR [surf-fold] closed 구역의 접는 머리줄과 몸통을 만든다
  // @MX:SPEC docs/specs/surface-block.md
  function surfFold(box, sec, body, k, ctx) { // 접는 머리줄은 앱이 만든 button. 블록의 글은 제목·설명·개수 글자만 정한다
    const key = ctx.key + '#' + k;
    const wrap = el('div', 'read-surf-fold'); const bid = 'rsf-' + String(readSurfSeq++);
    const btn = el('button', 'read-surf-fold-h'); btn.type = 'button'; btn.setAttribute('aria-controls', bid);
    const tl = el('span', 'read-surf-fold-l'); tl.append(el('span', 'read-surf-sec-t', String(sec.title))); if (sec.desc) tl.append(el('span', 'read-surf-sec-d', String(sec.desc)));
    let n = 0; for (const q of body) n += Lib.surfItemCount(q);
    const r = el('span', 'read-surf-fold-r'); r.append(el('span', 'read-surf-fold-n', n === 1 ? T('read.surf.count1') : T('read.surf.count', { n })), surfSvgIcon(SURF_CHEV_D, 'chev'));
    btn.append(tl, r);
    const bd = el('div', 'read-surf-fold-b'); bd.id = bid; readSurfParts(bd, body, ctx);
    const apply = () => { const o = readSurfOpen.has(key); btn.setAttribute('aria-expanded', String(o)); bd.hidden = !o; wrap.classList.toggle('open', o); };
    btn.addEventListener('click', () => { if (readSurfOpen.has(key)) readSurfOpen.delete(key); else { if (readSurfOpen.size > 500) readSurfOpen.clear(); readSurfOpen.add(key); } apply(); });
    apply(); wrap.append(btn, bd); box.append(wrap);
  }
  let readSurfSeq = 0;
  function readSurfParts(box, parts, ctx) { // 연달은 warn 은 상자 하나, closed 구역은 몸통을 접는다(몸통 끝은 Lib.surfFoldLen 이 다시 정한다)
    let k = 0;
    while (k < parts.length) {
      const p = parts[k]; let step = 1;
      try {
        if (p && p.t === 'note' && p.kind === 'warn') {
          const ws = []; while (k + ws.length < parts.length && parts[k + ws.length] && parts[k + ws.length].t === 'note' && parts[k + ws.length].kind === 'warn') ws.push(parts[k + ws.length]);
          surfWarns(box, ws); step = ws.length;
        } else if (p && p.t === 'section' && p.closed === true && Lib.surfFoldLen(parts, k) >= 1) {
          const len = Lib.surfFoldLen(parts, k); surfFold(box, p, parts.slice(k + 1, k + 1 + len), (ctx.base || 0) + k, ctx); step = len + 1;
        } else readSurfPart(box, p, ctx.last, ctx);
      } catch (x) { /* 이 부품만 건너뛴다 */ }
      k += step;
    }
  }
  // @MX:ANCHOR [surf-render] 부품 목록을 DOM 으로 그리는 입구
  // @MX:SPEC docs/specs/surface-block.md
  function readSurface(host, b, ctx) {
    const box = el('div', 'read-surf'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('read.surf.aria'));
    { // 출처 표지는 한 번만: 블록 맨 위 왼쪽, 제목 위. 화면 읽기 프로그램에는 상자의 aria-label 이 전한다
      const head = el('div', 'read-surf-head'); const src = el('p', 'read-surf-src', T('read.surf.src')); head.append(src);
      if (typeof b.title === 'string' && b.title) head.append(el('h3', 'read-surf-title', b.title)); box.append(head);
    }
    if (typeof b.sub === 'string' && b.sub) box.append(el('p', 'read-surf-sub', b.sub));
    const allParts = Array.isArray(b.parts) ? b.parts : [];
    const chk = allParts.filter((q) => q && q.t === 'checks' && Array.isArray(q.items)).flatMap((q) => q.items);
    const parts = allParts.filter((q) => !(q && q.t === 'checks')); // check 는 쓴 자리에 그리지 않는다. 모아서 근거 뒤, 끝의 선택지 앞에 접어 둔다
    let cut = parts.length;
    while (cut > 0 && parts[cut - 1] && parts[cut - 1].t === 'choice') cut--;
    ctx = Object.assign({}, ctx);
    if (readDevSteOpen && ctx.last && !readSurfDevOpen.has(ctx.key)) { readSurfDevOpen.add(ctx.key); const i0 = parts.findIndex((q) => q && q.t === 'section' && q.closed === true && Lib.surfFoldLen(parts, parts.indexOf(q)) >= 1); if (i0 >= 0) readSurfOpen.add(ctx.key + '#' + i0); }
    readSurfParts(box, parts.slice(0, cut), ctx);
    if (chk.length) { try { surfChecks(box, chk, ctx); } catch (x) { /* 확인 묶음만 건너뛴다 */ } }
    if (cut < parts.length) readSurfParts(box, parts.slice(cut), Object.assign({}, ctx, { base: cut }));
    const nx = (Array.isArray(b.next) ? b.next : []).filter((s) => typeof s === 'string' && s);
    if (nx.length) { const w = el('div', 'read-surf-nextw'); w.append(el('p', 'read-surf-next-l', T('read.surf.nextnote'))); const r = el('div', 'read-surf-next'); for (const s of nx) r.append(readSurfBtn(s, 'nx', ctx.last)); w.append(r); box.append(w); }
    host.append(box);
    if (ctx.last && ctx.key && !readSurfSeen.has(ctx.key)) { if (readSurfSeen.size > 500) readSurfSeen.clear(); readSurfSeen.add(ctx.key); window.maru.readMark('surf'); } // 그린 횟수(답변마다 한 번, 내용은 보내지 않는다)
  }
  function readBlock(host, b, ctx) {
    if (!b || typeof b !== 'object') return;
    const t = b.t;
    if (t === 'surface') { readSurface(host, b, ctx || { last: false, key: '' }); return; }
    if (t === 'h') { const lv = b.level === 1 || b.level === 2 ? b.level : 3; const h = el('h' + (lv + 2), 'read-h read-h' + lv); readInl(h, b.inl); host.append(h); }
    else if (t === 'ul' || t === 'ol') host.append(readListEl(b, 0));
    else if (t === 'quote') { const q = el('blockquote', 'read-quote'); for (const ln of Array.isArray(b.lines) ? b.lines : [b.inl]) { const d = el('div', Array.isArray(ln) && ln.length ? 'read-quote-l' : 'read-quote-gap'); if (Array.isArray(ln)) readInl(d, ln); q.append(d); } host.append(q); }
    else if (t === 'hr') host.append(el('hr', 'read-hr'));
    else if (t === 'table') host.append(readTable(b));
    else if (t === 'code') host.append(readCode(b, ctx));
    else if (Array.isArray(b.inl)) { const p = el('p'); readInl(p, b.inl); host.append(p); } // 문단과 모르는 종류
    else return;
    if (b.cut === true) host.append(el('p', 'read-note', T('read.cut')));
  }
  function readAskedEl(m) { // 답한 질문의 자리: 질문과 고른 답(훅이 기록 파일에 남긴 표지). 글은 textContent 로만 그린다
    const d = el('div', 'read-asked'); d.setAttribute('role', 'group'); d.setAttribute('aria-label', T('read.asked.title'));
    d.append(el('div', 'read-asked-h', T('read.asked.title')));
    for (const x of m.qa.slice(0, 4)) {
      const row = el('div', 'read-asked-row');
      row.append(el('div', 'read-asked-q', String(x.q)), el('div', 'read-asked-a', String(x.a)));
      d.append(row);
    }
    return d;
  }
  function readMarkEl(m) { // 압축이 일어난 자리의 구분 줄(훅이 기록 파일에 남긴 표지). 글은 textContent 로만 그린다
    if (m && m.kind === 'ask' && Array.isArray(m.qa)) return readAskedEl(m);
    const d = el('div', 'read-mark'); d.append(el('span', 'read-mark-t', T(m && m.trigger === 'manual' ? 'read.mark.manual' : 'read.mark.auto')));
    return d;
  }
  // ---- 말풍선의 그림: 글의 [Image #N] 마다 main 에 작은 그림을 묻는다. main 이 준 data:image/png 글만 img.src 에 넣는다 ----
  const readImgs = new Map(); // "<작업 공간 id>:<말풍선 시각>:<번호>" -> data: 글 | { no: 적은 시각(초) }(없음) | Promise(묻는 중)
  const readImgKey = (at, n) => readCurId + ':' + String(at) + ':' + n;
  const readImgOk = (res) => !!res && res.ok === true && typeof res.url === 'string' && res.url.length <= Lib.READ_IMG_URL_MAX && READ_THUMB_RE.test(res.url);
  function readImgGet(at, n) { // -> data: 글 | false(없다고 기억하는 중) | null(모름)
    const key = readImgKey(at, n); const v = readImgs.get(key); if (typeof v === 'string') return v;
    if (!v || v instanceof Promise) return null;
    if (Lib.readImgNoKeep(Number(at), v.no, Date.now() / 1000)) return false; // 방금 보낸 글의 「없음」은 잠깐만 기억한다(기록에 아직 안 쓰였을 수 있다)
    readImgs.delete(key); return null;
  }
  function readImgAsk(at, n) {
    const key = readImgKey(at, n); const have = readImgGet(at, n); if (have !== null) return Promise.resolve(have); const cur = readImgs.get(key); if (cur instanceof Promise) return cur;
    const id = readCurId;
    const job = (async () => {
      for (let i = 0; i < 6; i++) { // main 이 바쁘면(retry) 조금 뒤 다시 묻는다
        let res = null; try { res = await window.maru.readImg(id, n, at, false); } catch (x) { res = null; }
        if (readImgOk(res)) return res.url;
        if (!(res && res.retry === true)) return false;
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
      return null; // 끝내 바빴다: 기억하지 않고 다음에 다시 묻는다
    })().then((v) => { if (v === null) readImgs.delete(key); else { if (readImgs.size >= 200) readImgs.delete(readImgs.keys().next().value); readImgs.set(key, v === false ? { no: Date.now() / 1000 } : v); } return v; });
    readImgs.set(key, job); return job;
  }
  function readImgEl(at, n) {
    const b = el('button', 'read-q-img'); b.type = 'button'; b.dataset.att = 'i' + n; b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-label', T('read.qimg.aria', { n }));
    const put = (url) => { const im = el('img'); im.draggable = false; im.alt = ''; im.src = url; b.replaceChildren(im); b.hidden = false; };
    const have = readImgGet(at, n);
    if (typeof have === 'string') put(have);
    else { b.hidden = true; readImgAsk(at, n).then((v) => { if (typeof v === 'string' && b.isConnected) readFollow(() => put(v)); else if (v === false && b.isConnected) { const row = b.parentNode; b.remove(); if (row && !row.firstChild) row.remove(); } }); } // 올 때까지 자리를 차지하지 않는다
    b.addEventListener('click', () => openReadImg(at, n, b));
    return b;
  }
  let readImgSeq = 0;
  async function openReadImg(at, n, from) { // 크게 보기: 작은 그림을 먼저 보이고 큰 그림이 오면 바꾼다
    if (modalOpen()) return;
    const small = readImgGet(at, n); if (typeof small !== 'string') return;
    const seq = ++readImgSeq; const im = $('ri-img'); const id = readCurId;
    $('ri-title').textContent = T('read.qimg.title', { n }); $('ri-note').textContent = ''; im.alt = T('read.qimg.title', { n }); im.src = small;
    openModal($('dlg-readimg'), $('ri-close'), { close: closeReadImg }); readAttFrom(from);
    let res = null; try { res = await window.maru.readImg(id, n, at, true); } catch (x) { res = null; }
    if (seq !== readImgSeq || $('dlg-readimg').hidden) return;
    if (readImgOk(res)) { im.src = res.url; if (Number.isInteger(res.w) && Number.isInteger(res.h)) $('ri-title').textContent = T('read.qimg.title', { n }) + ' · ' + res.w + '×' + res.h; }
    else $('ri-note').textContent = T('read.qimg.fail');
  }
  function closeReadImg() { readImgSeq++; closeModal($('dlg-readimg')); $('ri-img').removeAttribute('src'); readAttBack(); } // 단추와 Esc 가 같은 길로 닫는다
  $('ri-close').addEventListener('click', closeReadImg);
  function openReadPaste(label, text, from) { // 붙여넣은 글 전체 보기(읽기 전용). 글은 textContent 로만 넣는다
    if (modalOpen()) return;
    $('rp-title').textContent = label; $('rp-text').textContent = text; $('rp-text').scrollTop = 0;
    openModal($('dlg-readpaste'), $('rp-close'), { close: closeReadPaste }); readAttFrom(from);
  }
  // 창을 연 단추를 기억한다. 창이 열린 동안 말풍선을 다시 그리면 단추가 새로 생기므로, 닫을 때 같은 말풍선의 같은 단추를 다시 찾는다
  let readPasteFrom = null;
  function readAttFrom(from) { const q = from && from.closest ? from.closest('.read-item.q') : null; readPasteFrom = from ? { el: from, id: readCurId, q: q ? q.dataset.q || '' : '', att: from.dataset.att || '' } : null; }
  function readAttBack() {
    const f = readPasteFrom; readPasteFrom = null; if (!f) return;
    let t = f.el && f.el.isConnected ? f.el : null;
    if (!t && f.id === readCurId && f.q && f.att) for (const w of readList.querySelectorAll('.read-item.q')) if (w.dataset.q === f.q) { for (const b of w.querySelectorAll('.read-q-atts button')) if (b.dataset.att === f.att && !b.hidden) t = b; break; }
    if (t) t.focus();
  }
  function closeReadPaste() { closeModal($('dlg-readpaste')); $('rp-text').textContent = ''; readAttBack(); }
  $('rp-close').addEventListener('click', closeReadPaste);
  // 말풍선 아래 줄(R42): 복사 단추, 반응 단추, 반응 칩. 사용자의 반응은 이 맥의 localStorage 에만 둔다(세션에 보내지 않는다). 마루의 반응은 답변의 표지 줄에서 온다(lib readReactOf)
  let readReacts = null;
  const readReactsGet = () => { if (!readReacts) { readReacts = {}; if (colsStore) { try { readReacts = Lib.readReactLoad(localStorage.getItem(Lib.READ_REACT_KEY)); } catch (x) { readReacts = {}; } } } return readReacts; };
  function readReactSet(key, emoji) {
    readReacts = Lib.readReactToggle(readReactsGet(), key, emoji);
    if (colsStore) { try { localStorage.setItem(Lib.READ_REACT_KEY, JSON.stringify(readReacts)); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
    return readReacts[key] || '';
  }
  const READ_ACT_ICON_D = { // 말풍선 위 단추 줄의 24x24 선 아이콘(앱 안의 표시용)
    react: 'M20.9 11.3A9 9 0 1 1 12.7 3.03 M8.5 14.5a4.5 4.5 0 0 0 7 0 M9 9.5h.01 M15 9.5h.01 M19 2v6 M16 5h6',
    reply: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    copy: 'M9 9h11v11H9Z M5 15H4V4h11v1',
    done: 'M5 12.5l4.5 4.5L19 7',
  };
  function readActIcon(btn, name) { btn.replaceChildren(surfSvgIcon(READ_ACT_ICON_D[name], 'read-act-ic')); }
  function readActBtn(name, label) { const b = el('button', 'read-act-btn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); readActIcon(b, name); return b; }
  function readReplyPick(text) { // 답글 단추: 이 말풍선의 글을 입력창 위 인용 줄에 둔다(보내지 않는다). 다른 답글을 고르면 바꾼다
    if (!readCurId || readCurId !== activeId || typeof text !== 'string' || text.trim() === '') return;
    readReplies.set(readCurId, { text }); readReplySig = ''; readNoteKey = ''; renderReadInput();
    try { readTa.focus(); } catch (x) { /* 무시 */ }
  }
  function readBarEl(key, copyText, maruReact, replyText) {
    const bar = el('div', 'read-bar'); const chips = el('div', 'read-chips'); const acts = el('div', 'read-acts');
    const drawChips = () => {
      chips.replaceChildren();
      if (maruReact) { const c = el('span', 'read-chip maru', maruReact); c.title = T('read.react.maru'); c.setAttribute('aria-label', T('read.react.maru.aria', { e: maruReact })); chips.append(c); }
      const mine = readReactsGet()[key] || '';
      if (mine) {
        const c = el('button', 'read-chip mine', mine); c.type = 'button'; c.title = T('read.react.undo'); c.setAttribute('aria-label', T('read.react.undo.aria', { e: mine }));
        c.addEventListener('click', () => { readReactSet(key, mine); drawChips(); });
        chips.append(c);
      }
      chips.hidden = !chips.firstChild;
    };
    let cp = null;
    if (copyText) {
      cp = readActBtn('copy', T('read.msg.copy.aria'));
      let timer = null;
      cp.addEventListener('click', async () => {
        let ok; try { ok = (await window.maru.readCopy(copyText)) === true; } catch { ok = false; }
        readActIcon(cp, ok ? 'done' : 'copy'); cp.title = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.setAttribute('aria-label', cp.title); cp.classList.toggle('done', ok); cp.classList.toggle('fail', !ok);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { readActIcon(cp, 'copy'); cp.title = T('read.msg.copy.aria'); cp.setAttribute('aria-label', cp.title); cp.classList.remove('done', 'fail'); timer = null; }, 1500);
      });
    }
    const rb = readActBtn('react', T('read.react.add.aria')); rb.setAttribute('aria-expanded', 'false');
    const pick = el('div', 'read-picks'); pick.hidden = true; pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', T('read.react.add.aria'));
    for (const e of Lib.READ_REACT_PICKS) {
      const b = el('button', 'read-pick', e); b.type = 'button'; b.setAttribute('aria-label', e);
      b.addEventListener('click', () => { readReactSet(key, e); pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); drawChips(); rb.focus(); });
      pick.append(b);
    }
    rb.addEventListener('click', () => { const o = pick.hidden; pick.hidden = !o; rb.setAttribute('aria-expanded', String(o)); bar.classList.toggle('open', o); });
    bar.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !pick.hidden) { ev.stopPropagation(); pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); rb.focus(); } });
    bar.addEventListener('focusout', (ev) => { if (!pick.hidden && !(ev.relatedTarget && bar.contains(ev.relatedTarget))) { pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); } }); // 다른 곳을 누르면 고르기 줄을 닫는다
    let rp = null;
    if (typeof replyText === 'string' && replyText.trim() !== '') { rp = readActBtn('reply', T('read.reply.aria')); rp.addEventListener('click', () => readReplyPick(replyText)); }
    acts.append(rb); if (rp) acts.append(rp); if (cp) acts.append(cp); acts.append(pick); // 사진(Claude 앱)과 같은 순서: 반응, 답글, 복사
    drawChips(); bar.append(chips, acts);
    return bar;
  }
  function readItemEl(it, idx) {
    if (!it || typeof it !== 'object') return null;
    if (it.role === 'user' && (it.sys === 'task' || it.sys === 'agent')) { // 사용자가 쓰지 않은 알림: 말풍선 대신 한 줄 표지. 알림의 글은 그리지 않는다
      const d = el('div', 'read-mark'); d.append(el('span', 'read-mark-t', T('read.note.' + it.sys)));
      return d;
    }
    if (it.role === 'user') {
      const wrap = el('div', 'read-item q'); const full = typeof it.text === 'string' ? it.text : ''; wrap.dataset.q = String(it.at) + ':' + readHash(full);
      const parts = Lib.readUserParts(full); const text = parts.text; // 붙여넣은 글은 말풍선 위 카드로 올리고 표지 줄은 그리지 않는다(판정은 lib). 글은 모두 textContent
      const nums = Lib.readUserImgNums(text).filter((n) => readImgGet(it.at, n) !== false); // 기록에 없다고 확인된 그림은 그리지 않는다
      if (parts.reply) { // 답글로 보낸 글: 인용한 말풍선의 글을 말풍선 위에 한 줄로(R43)
        const rq = el('div', 'read-q-reply'); rq.title = Lib.readReplyQuote(parts.reply).slice(0, 600);
        rq.append(surfSvgIcon(READ_ACT_ICON_D.reply, 'read-act-ic'), el('span', 'read-q-reply-t', Lib.readReplyShow(parts.reply)));
        wrap.append(rq);
      }
      if (parts.pastes.length || nums.length) {
        const row = el('div', 'read-q-atts'); let pi = 0;
        for (const n of nums) row.append(readImgEl(it.at, n));
        for (const p of parts.pastes) {
          const c = el('button', 'read-q-paste'); c.type = 'button'; c.dataset.att = 'p' + (pi++); c.setAttribute('aria-haspopup', 'dialog');
          const label = T(p.lines === 1 ? 'read.qpaste.label1' : 'read.qpaste.label', { n: p.lines });
          c.append(el('span', 'read-q-paste-l', label), el('span', 'read-q-paste-h', p.head)); c.setAttribute('aria-label', label + (p.head ? ', ' + p.head : '') + ' — ' + T('read.qpaste.open'));
          c.addEventListener('click', () => openReadPaste(label, p.text, c));
          row.append(c);
        }
        wrap.append(row);
      }
      if (text) {
        const q = el('div', 'read-q'); const k = String(it.at) + ':' + readHash(full); const open = readExpanded.has(k);
        const tx = el('div', 'read-q-t' + (open ? '' : ' fold'), text);
        const btn = el('button', 'read-q-more', T(open ? 'read.less' : 'read.more')); btn.type = 'button'; btn.hidden = true; btn.setAttribute('aria-expanded', String(open)); // 6줄을 넘을 때만 readFoldPass 가 보인다
        btn.addEventListener('click', () => {
          if (readExpanded.has(k)) readExpanded.delete(k); else readExpanded.add(k);
          const o = readExpanded.has(k); tx.classList.toggle('fold', !o); btn.textContent = T(o ? 'read.less' : 'read.more'); btn.setAttribute('aria-expanded', String(o));
        });
        q.append(tx, btn); wrap.append(q);
      }
      if (it.lost === true) wrap.append(el('p', 'read-note', T('read.lost')));
      if (it.cut === true) wrap.append(el('p', 'read-note', T('read.cut')));
      const nx = readItems[idx + 1]; // 바로 다음 답변이 단 마루의 반응은 이 질문 아래에 보인다
      wrap.append(readBarEl(readCurId + '|q:' + wrap.dataset.q, full, nx && nx.role === 'assistant' && typeof nx.react === 'string' ? nx.react : '', text || parts.pastes.map((p) => p.text).join('\n\n')));
      if (idx === readItems.length - 1) wrap.append(readSumSlot()); // 마지막 질문이 중단됐으면 그 아래에 접힌 요약 한 줄
      return wrap;
    }
    if (it.role === 'assistant') {
      const last = idx === readItems.length - 1; const ik = readCurId + ':' + String(it.at);
      let sig = ''; // 그림이 든 지난(마지막이 아닌) 답변 항목: 내용이 그대로면 항목을 통째로 화면에 둔다(떼지 않으면 프레임이 다시 실리지 않는다)
      if (!last) {
        sig = readHash(JSON.stringify(it)) + ':' + (typeof lang === 'string' ? lang : '');
        const kept = mmKeep.get(ik);
        if (kept && kept.sig === sig && kept.node.parentNode === readList) { mmKeepUsed.add(ik); for (const k of kept.keys) mmUsed.add(k); return kept.node; }
      }
      const wrap = el('div', 'read-item'); const box = el('div', 'read-a');
      if (last) wrap.append(readSumSlot()); // 마지막 답변 위: 그 턴의 활동 한 줄 요약
      const ctx = { last, key: ik, sess: readCurId, ans: String(it.at), mmKeys: [] }; // 단추는 대화의 마지막 항목인 답변에서만 누를 수 있다
      for (const b of Array.isArray(it.blocks) ? it.blocks : []) { try { readBlock(box, b, ctx); } catch (x) { /* 이 블록만 건너뛴다 */ } }
      if (it.lost === true) box.append(el('p', 'read-note', T('read.lost')));
      if (it.cut === true) box.append(el('p', 'read-note', T('read.cut')));
      if (it.truncated === true) box.append(el('p', 'read-note', T('read.trunc')));
      if (box.firstChild || !it.react) wrap.append(box, readBarEl(ik + ':a', typeof it.copy === 'string' ? it.copy : '', '', typeof it.copy === 'string' ? it.copy : '')); // 반응만 단 답변은 말풍선을 그리지 않는다
      if (!wrap.firstChild && it.react) return null;
      if (!last && ctx.mmKeys.length) { mmKeep.set(ik, { sig, node: wrap, keys: ctx.mmKeys }); mmKeepUsed.add(ik); }
      return wrap;
    }
    return null;
  }
  function readFoldPass() { // 접힌 질문이 6줄을 넘치는지 재어 "더 보기"를 보인다. 읽기 영역이 숨어 있으면(크기 0)·손잡이를 끌거나 창 크기를 바꾸는 동안은 건너뛴다(끝난 뒤 한 번 돈다)
    if (readEl.hidden || colDragging || readDrag || readResizing) return;
    const todo = []; // 먼저 모두 재고(읽기) 나중에 한꺼번에 쓴다(질문마다 레이아웃을 다시 계산하지 않게)
    for (const q of readList.querySelectorAll('.read-q')) {
      const tx = q.firstElementChild; const btn = q.lastElementChild; if (!tx || !btn || tx === btn) continue;
      if (!tx.classList.contains('fold')) { todo.push([btn, true]); continue; }
      if (tx.clientHeight === 0) continue;
      todo.push([btn, tx.scrollHeight > tx.clientHeight + 1]);
    }
    for (const [btn, show] of todo) if (btn.hidden === show) btn.hidden = !show;
    for (const [btn, show] of todo) { const tx = btn.previousElementSibling; if (tx) tx.classList.toggle('over', show && tx.classList.contains('fold')); } // 넘친 접힌 글만 아래쪽을 흐리게 한다
  }
  let readPrevShown = false; let readPrevBusy = false; let readPrevErr = ''; let readPrevErrId = ''; let readPrevHoldUntil = 0; let readPrevHoldId = ''; // 빈 화면의 「이전 대화 다시 열기」: 지금 그려진 상태, 여는 중, 실패 문구 키
  const readPrevClear = () => { const w = wsList.find((x) => x.id === readCurId); return !!w && w.prevClear === true && readCurId === activeId; };
  async function readPrevOpen() {
    if (readPrevBusy || modalOpen()) return;
    const id = readCurId; if (!id || id !== activeId) return;
    readPrevBusy = true; readPrevErr = ''; readPrevErrId = id; readRender();
    let res = null; try { res = await window.maru.resumePrevious(id); } catch (x) { res = null; }
    readPrevBusy = false;
    if (res && res.ok === true) { readPrevHoldUntil = Date.now() + 3000; readPrevHoldId = id; setTimeout(() => { if (readCurId === id) readRender(); }, 3100); } // 이전 대화가 실릴 때까지 평소 빈 화면 문구로 바뀌지 않게 잠깐 붙든다
    if (!(res && res.ok === true) && !(res && res.reason === 'cancel')) readPrevErr = res && (res.reason === 'no-transcript' || res.reason === 'no-folder') ? 'gone' : 'fail';
    if (readCurId === id) readRender();
  }
  function readRender() {
    const hidden = readEl.hidden; // 숨은 동안은 크기가 0 이라 스크롤을 셈하지 않는다(다시 보일 때 readRestoreScroll 이 위치를 되돌린다)
    const near = hidden ? false : readNearBottom(); const top = hidden ? 0 : readBody.scrollTop; const force = readForceBottom || readTail || Date.now() < readSentUntil;
    const frag = []; // 새 목록의 자식들. 그림이 든 지난 답변 항목은 기존 노드 그대로 들어온다
    if (readMore) frag.push(el('p', 'read-old', T('read.old')));
    if (!readItems.length && readLoaded) { // 대화가 비었다: 앱 자체 안내. 첫 메시지도 아래 입력창으로 보낸다(화면 확인 길, R34)
      const f = el('div', 'read-first'); const hold = Date.now() < readPrevHoldUntil && readCurId === readPrevHoldId; const pc = readPrevClear() || hold; readPrevShown = readPrevClear();
      if (pc) { // /clear 뒤: 새 대화에 첫 글을 보내기 전까지 이전 대화를 다시 열 수 있다
        const pb = el('button', 'btn read-prev-btn', T('read.prev.open')); pb.type = 'button'; pb.disabled = readPrevBusy || hold;
        pb.addEventListener('click', readPrevOpen);
        f.append(el('p', 'read-empty', T('read.cleared')), el('p', '', T('read.first')), pb);
        if (readPrevErr && readPrevErrId === readCurId) { const pe = el('p', 'read-prev-err', T('read.prev.' + readPrevErr)); pe.setAttribute('role', 'alert'); f.append(pe); }
      } else f.append(el('p', 'read-empty', T('read.empty')), el('p', '', T('read.first')), el('p', 'read-bring', T('read.bring')));
      frag.push(f);
    }
    let mi = 0; // 압축 구분 줄: 항목의 시각보다 이른 표지는 그 항목 앞에, 남은 표지는 맨 끝에 그린다
    const putMarks = (lim) => { while (mi < readMarks.length && (lim === null || readMarks[mi].at < lim || (readMarks[mi].kind === 'ask' && readMarks[mi].at === lim))) { try { frag.push(readMarkEl(readMarks[mi])); } catch (x) { /* 이 표지만 건너뛴다 */ } mi++; } };
    readItems.forEach((it, idx) => { try { putMarks(it && Number.isFinite(it.at) ? it.at : null); const n = readItemEl(it, idx); if (n) frag.push(n); } catch (x) { /* 이 항목만 건너뛴다 */ } });
    putMarks(null);
    if (readActLive()) readSumOpen = false; // 다음 질문이 작업 중이면 요약은 사라지고 펼침도 잊는다
    const keepSet = new Set(frag); // 통째로 바꾸지 않고 맞춘다: 쓰지 않는 노드만 떼고, 이미 제자리에 있는 노드는 건드리지 않는다(떼었다 붙이면 iframe 이 다시 실린다)
    for (const c of Array.from(readList.children)) if (!keepSet.has(c)) c.remove();
    let cur = readList.firstChild;
    for (const n of frag) { if (n === cur) cur = cur.nextSibling; else readList.insertBefore(n, cur); }
    readMmPrune(); // 이번에 쓰지 않은 그림 상자와 보관 항목을 버린다
    readActRender(false); // 활동 상자를 보일지 다시 정한다(스크롤은 아래 줄이 맞춘다)
    readSurfHold = false; readSurfRefresh(); // 새 기록이 왔다: 보내기 뒤에 끈 단추를 다시 켠다(마지막 답변의 것만)
    if (hidden) return;
    readFoldPass();
    if (readDevMmBig && !mmModal && mmBoxes.size > 0) { readDevMmBig = false; const first = mmBoxes.values().next().value; if (first && first.entry.text) mmOpenModal(first.entry.text, first.entry.opener); } // 시험 전용: 첫 그림의 모달을 연다(한 번)
    readBody.scrollTop = near || force ? readBody.scrollHeight : top; // 맨 아래 근처(80px)를 보고 있었으면 새 맨 아래로, 위로 올려 읽는 중이면 그 자리를 지킨다
    readForceBottom = false;
    if (readTail) readTailAt = readTailNow();
    if (readDevTop) { const ss = readList.querySelectorAll('.read-surf'); const s = ss[ss.length - 1]; if (s) readBody.scrollTop += s.getBoundingClientRect().top - readBody.getBoundingClientRect().top - 8; } // 시험 전용: 마지막 화면 블록의 위쪽(표지·제목·수치 카드)이 보이게
  }
  async function readTick() { // 1초 poll 에서 부른다. 켜진 활성 작업 공간에 대해서만 받는다
    try {
      renderReadStatus(); readActPoll();
      if (!activeId || readCurId !== activeId || !readCurOn || readFetching || detailOpen) return; // 상세 화면이 열려 읽기 배치가 풀린 동안은 받지 않는다
      const id = activeId; const my = readSeq; readFetching = true;
      let res = null;
      try { res = await window.maru.talkGet(id, readKey); } catch (x) { res = null; } finally { readFetching = false; }
      if (my !== readSeq || id !== activeId || !readCurOn) return; // 그 사이 작업 공간이 바뀌었거나 꺼졌다
      if (res && typeof res === 'object') { renderReadCtx(res.ctx); renderReadGit(res.git); renderReadModel(res.model); } // 대화가 그대로여도 사용량과 브랜치는 매번 다시 그린다(같은 값이면 DOM 은 그대로)
      if (!res || typeof res !== 'object' || typeof res.key !== 'string' || res.same === true || !Array.isArray(res.items)) return;
      if (readLoaded && res.key === '' && readKey === '' && !res.items.length && !readItems.length) return; // 빈 대화가 그대로면 다시 그리지 않는다(첫 메시지 안내의 단추가 매초 바뀌지 않게)
      readMarks = Array.isArray(res.marks) ? res.marks.filter((m) => m && typeof m === 'object' && Number.isFinite(m.at)).slice(-50) : [];
      readKey = res.key; readItems = res.items; readMore = res.more === true; readLoaded = true;
      let lq = null; for (let i = readItems.length - 1; i >= 0; i--) if (readItems[i] && readItems[i].role === 'user') { lq = readItems[i]; break; }
      const qk = lq && Number.isFinite(lq.at) ? String(lq.at) : ''; // 새 질문이 생겼다: 받아 둔 활동 목록과 키를 비우고 이 틱에서 바로 다시 받는다
      let reAct = false;
      if (qk !== '' && readActQ !== '' && qk !== readActQ) { readActGen++; readActFetching = false; readActKey = ''; readActItems = []; readActMore = 0; readActSumKey = null; readActSig = ''; readActOpen = false; readSumOpen = false; reAct = true; }
      if (qk !== '') readActQ = qk;
      readRender(); renderReadStatus(); // 마지막 항목이 바뀌었다: 활동 상자와 작업 중 줄을 다시 정한다
      if (reAct) readActFetch();
    } catch (x) { /* 읽기 화면 오류가 앱을 멈추지 않게 한다 */ }
  }
  $('read-toggle').addEventListener('click', () => { if (modalOpen() || !activeId) return; const on = readSt(activeId).on !== true; readSet({ on }, true); if (on) window.maru.readMark('on'); if (!on) focusTerm(); });
  $('read-close').addEventListener('click', () => { if (modalOpen() || !activeId) return; readSet({ on: false }, true); focusTerm(); });
  function readExpandTerm() {
    if (Lib.readIsNarrow(window.innerWidth)) { readTermOver = true; applyReadLayout(); } else readSet({ rail: false }, true); // 좁은 창에서는 저장 없이 읽기 영역을 덮는다
    doFit(); focusTerm();
  }
  // 앱이 터미널에 글을 보낸 직후, 사용자가 터미널의 질문을 볼 수 있게 한다: 읽기 화면에서 터미널이 접혀 있으면 열고, 포커스는 터미널에 둔다
  function termOpenFocus() { if (readTermFolded) readExpandTerm(); else focusTerm(); }
  $('read-term').addEventListener('click', () => { // 접혀 있으면 열고(포커스는 터미널), 열려 있으면 접는다(포커스는 입력창: applyReadLayout 도 옮기지만 단추에 남은 포커스를 확실히 걷는다)
    if (modalOpen()) return;
    if (readTermFolded) readExpandTerm(); else { readSet({ rail: true }, true); focusTerm(); }
  });
  async function wsRevealNow(id) { // Finder에서 보기: 작업 공간 id 만 보낸다(경로는 main 이 그 작업 공간에서 구한다). 거부되면 정해진 문구 하나로 알린다
    if (typeof id !== 'string' || !id) return;
    let res = null; try { res = await window.maru.revealWorkspace(id); } catch (x) { res = null; }
    if (!res || res.ok !== true) readDropNote(T(Lib.wsRevealFailKey()));
  }
  $('read-reveal').addEventListener('click', () => { if (modalOpen() || !activeId) return; wsRevealNow(activeId); });
  $('read-back').addEventListener('click', () => { readTermOver = false; applyReadLayout(); focusTerm(); }); // 다시 접힌 터미널 대신 입력창에 포커스가 간다
  // 읽기 영역과 터미널 사이 손잡이: 끌기(Esc 로 취소)·키보드·더블클릭(기본 폭). 폭은 놓을 때 저장한다
  let readDrag = null; // { id, x0, w0, w00 }
  function readSetW(px, persist) { readSet({ w: Lib.readTermWidth(px, window.innerWidth, colsApplied().left) }, persist); }
  function endReadDrag(commit) {
    if (!readDrag) return;
    const d = readDrag; readDrag = null; colDragging = false;
    document.body.classList.remove('col-drag'); readHandle.classList.remove('active');
    document.removeEventListener('keydown', readDragKey, true);
    try { if (readHandle.hasPointerCapture(d.id)) readHandle.releasePointerCapture(d.id); } catch (x) { /* 무시 */ }
    if (!commit) readSet({ w: d.w00 }, false); else readSave();
    clearTimeout(dragFitTimer); dragFitTimer = null;
    requestAnimationFrame(doFit); doFit(); readFoldPass(); // 끄는 동안 건너뛴 질문 접힘 재기를 끝난 뒤 한 번 돈다
    if (document.activeElement === readHandle) { readHandle.blur(); focusTerm(); }
  }
  function readDragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endReadDrag(false); } }
  readHandle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || readDrag || modalOpen() || !activeId) return;
    e.preventDefault();
    const st = readSt(activeId); readDrag = { id: e.pointerId, x0: e.clientX, w0: readEffW(st), w00: st.w };
    colDragging = true; document.body.classList.add('col-drag'); readHandle.classList.add('active');
    try { readHandle.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
    document.addEventListener('keydown', readDragKey, true);
  });
  readHandle.addEventListener('pointermove', (e) => { if (readDrag && readDrag.id === e.pointerId) readSetW(readDrag.w0 - (e.clientX - readDrag.x0), false); });
  readHandle.addEventListener('pointerup', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(true); });
  readHandle.addEventListener('pointercancel', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(false); });
  readHandle.addEventListener('lostpointercapture', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(true); });
  readHandle.addEventListener('dblclick', (e) => { e.preventDefault(); if (!modalOpen()) readSetW(Lib.READ_TERM_DEFAULT, true); });
  readHandle.addEventListener('keydown', (e) => {
    if (modalOpen() || readDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || !activeId) return;
    const d = Lib.panelKeyDelta('right', e.key, e.shiftKey); if (d === null) return; // 오른쪽 열 손잡이와 같은 키: ← 가 터미널을 넓힌다
    e.preventDefault(); e.stopPropagation();
    const cur = readEffW(readSt(activeId));
    readSetW(d === 'default' ? Lib.READ_TERM_DEFAULT : d === 'min' ? Lib.READ_TERM_MIN : d === 'max' ? Lib.readTermMax(window.innerWidth, colsApplied().left) : cur + d, true);
  });
  // ---- 읽기 화면 입력창: 쉬는 중일 때만 보낼 수 있다(main 이 다시 검사한다). 잠겨 있어도 글은 쓸 수 있다 ----
  function readLock() { // '' (보낼 수 있다) | 'busy' | 'wait' | 'draft' | 'settling' | 'notclaude' | 'first' | 'touched' | 'failed' | 'shell'. 미리 보이는 이유일 뿐이고 최종 판단은 main(read:send)이다
    if (readEndedFlag()) return 'ended'; // 세션이 끝났다: 보내기·멈추기·대기열 등 모든 입력 길을 잠근다
    if (readDevWait) return 'wait';
    if (readDevSend || readDevBusy) return '';
    const w = wsList.find((x) => x.id === activeId); if (!w) return 'shell';
    const ux = w.st === true ? 'idle' : (w.ux || w.state); // 멈춘 턴이 유효하면 쉬는 중으로 본다(sr 이 main 의 멈춘 뒤 보내기 판정이다)
    if (readSessSrc() === 'precompact') return 'busy'; // 대화를 압축하는 중
    if (ux === 'waiting') return 'wait';
    if (ux === 'busy') return readBusySend() ? '' : 'busy'; // 작업 중이라도 main 이 대기열에 넣기가 된다고 알리면(bs) 잠그지 않는다
    if (typeof w.sr !== 'string') return 'shell'; // main 이 판정을 보내지 않았다: 잠근다
    const sr = w.sr; // main 의 L.readCanSend 결과(''=통과)
    return sr === '' ? '' : sr === 'busy' ? 'busy' : sr === 'waiting' ? 'wait' : sr === 'draft' || sr === 'settling' || sr === 'notclaude' || sr === 'first' || sr === 'touched' || sr === 'first-touched' || sr === 'failed' ? sr : sr === 'nosession' ? 'starting' : 'shell'; // nosession: 세션이 뜨는 중일 수 있다(맡아 두기 대상). 훅이 없는 세션(nohook)과 그 밖은 shell
  }
  function readBusySend() { // 작업 중이고 main 이 "대기열에 넣어 보낼 수 있다"고 알렸는가(waiting·대화 압축 중이면 거짓). 미리 보이는 이유일 뿐이고 최종 판단은 main 이다
    if (readDevBusy) return true;
    if (readDevWait || readDevLive || readSessSrc() === 'precompact') return false;
    const w = wsList.find((x) => x.id === activeId);
    return !!w && w.st !== true && (w.ux || w.state) === 'busy' && w.bs === true;
  }
  const readIsMac = () => /Mac/i.test((typeof navigator === 'object' && (navigator.platform || navigator.userAgent)) || '');
  const READ_ALERT_KEYS = ['replycmd', 'replylong', 'askesc', 'fillfull', 'fillstale', 'fillnow', 'fillmoved', 'pastemax', 'pastelong', 'pastecmd', 'pastecmd2', 'pastebusy', 'unfoldlong', 'droplong', 'sendlong', 'first-screen', 'first-unsent', 'img-screen', 'img-unsent', 'slash-screen', 'slash-unsent', 'busy-screen', 'busy-unsent', 'stop-screen', 'stop-draft', 'stop-unsure', 'stop-send-screen', 'stop-send-unsent', 'force-screen', 'force-unsent', 'force-cleared', 'holdblock', 'readyblock', 'holdlong', 'holdgiveup']; // 터미널 확인을 권하는 거부 이유(멈추기 실패·멈췄는지 모름·터미널에 글이 남음 포함)
  function readFitTa() { // 내용에 따라 1줄에서 8줄까지 늘어난다. 숨어 있으면(크기 0) 건너뛴다
    if (readEl.hidden) return;
    readTa.style.height = 'auto';
    const lh = parseFloat(getComputedStyle(readTa).lineHeight) || 21; const max = Math.round(lh * 8 + 10);
    const h = readTa.scrollHeight; if (h > 0) readTa.style.height = Math.min(h, max) + 'px';
  }
  function renderReadEnded() { // 세션이 끝났으면 입력창과 그 아래 안내 줄을 숨기고 상자를 보인다. 입력창의 글과 첨부는 건드리지 않는다
    const on = readEndedFlag(); const key = on ? readCurId : '';
    if (key !== readEndedKey) {
      const had = readEl.contains(document.activeElement); // 숨기기 전에: 읽기 화면에 포커스가 있었나
      readEndedKey = key;
      readInputBox.hidden = on; readFootEl.hidden = on; readEndedEl.hidden = !on;
      readEndedBusy = false; readEndedDoneAt = 0; readEndedFail = '';
      if (on) {
        readEndedAt = Date.now(); readEndedHeld = readEnterDown; // 눌려 있던 Enter 를 뗄 때까지, 그리고 500ms 동안 단추를 무시한다
        readGhost = ''; readCmdHide(); // 끝난 상태: 슬래시 명령 목록과 추천 글을 닫는다
        if (had) { try { readEndedNew.focus(); } catch (x) { /* 무시 */ } }
      } else { readEndedHeld = false; readNoteKey = ''; } // 끝남이 풀렸다: 입력창 아래 안내(보내기 거부 이유 등)를 비운다
    }
    if (!on) return;
    if (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt >= 5000) { readEndedDoneAt = 0; readEndedFail = 'fail'; } // 요청은 받아들여졌는데 5초가 지나도 끝난 채다: 다시 띄우기가 실패했다
    const pend = readEndedPending.get(activeId); const pendOn = pend !== undefined && Date.now() - pend < READ_ENDED_PENDING_MS;
    const locked = readEndedBusy || pendOn || (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt < 5000); // 성공한 뒤 5초는 새 pty 가 뜨기를 기다린다(그래도 끝난 채면 다시 누를 수 있다)
    const w = wsList.find((x) => x.id === activeId); const canResume = !!w && w.endedResume === true;
    readEndedNew.disabled = locked; readEndedResume.disabled = locked || !canResume;
    const rt = canResume ? '' : T('read.ended.noresume'); if (readEndedResume.title !== rt) readEndedResume.title = rt;
    const nt = readEndedFail === 'notended' ? T('read.ended.notended') : readEndedFail === 'nofolder' ? T('read.ended.nofolder') : readEndedFail === 'fail' ? T('read.ended.fail') : '';
    if (readEndedNote.textContent !== nt) readEndedNote.textContent = nt;
    readEndedNote.hidden = nt === '';
  }
  async function readEndedGo(mode) {
    if (!readEndedFlag() || readEndedBusy || readEndedHeld || Date.now() - readEndedAt < 500) return;
    if (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt < 5000) return;
    const id = readCurId; if (!id || id !== activeId) return;
    const pend = readEndedPending.get(id); if (pend !== undefined && Date.now() - pend < READ_ENDED_PENDING_MS) return; // 이 작업 공간의 앞 요청이 아직 응답 전이다
    readEndedPending.set(id, Date.now());
    readEndedBusy = true; readEndedFail = ''; renderReadEnded(); // 둘 다 잠근다
    let res = null; try { res = await window.maru.readRestart(id, mode); } catch (x) { res = null; }
    readEndedPending.delete(id);
    readEndedBusy = false;
    if (id !== readCurId) { syncWs(); return; }
    if (res && res.ok === true) { readEndedDoneAt = Date.now(); readEndedFail = ''; }
    else { readEndedDoneAt = 0; readEndedFail = res && res.reason === 'cancel' ? '' : res && res.reason === 'not-ended' ? 'notended' : res && res.reason === 'no-folder' ? 'nofolder' : 'fail'; }
    renderReadEnded(); syncWs();
  }
  readEndedNew.addEventListener('click', () => { readEndedGo('new'); });
  readEndedResume.addEventListener('click', () => { readEndedGo('resume'); });
  // ---- 채울 글 띠: 앱이 만든 글(main 의 대기열, 최대 3개)을 입력창 위에 한 줄씩 보인다. 글은 textContent 로만 넣는다. 채우기·버리기는 id 만 main 에 보내고, 채울 글은 main 이 돌려준 것만 쓴다 ----
  const readFillsEl = $('read-fills'); // 띠 그린 내용의 표지(readFillSig) / 채우기 요청 중(readFillBusy: 입력창을 읽기 전용으로 잠근다)는 위(readStore 옆)에서 선언한다
  function readNotify() { // 작업 공간마다 읽기 화면이 켜졌는지 main 에 알린다(바뀐 것만). 작업 공간이 생기거나 활성화되거나 켜고 끌 때 부른다
    for (const w of wsList) {
      const on = readSt(w.id).on === true && !(w.id === activeId && readTermOver); // 터미널이 읽기 영역을 덮은 활성 작업 공간은 거짓(띠가 가려진다). 이미 있는 띠는 그대로 둔다
      if (readOnSent.get(w.id) !== on) { readOnSent.set(w.id, on); try { window.maru.readOn(w.id, on); } catch (x) { /* 무시 */ } }
    }
    for (const k of [...readOnSent.keys()]) if (!wsList.some((w) => w.id === k)) readOnSent.delete(k);
  }
  function readFillsShown() { // 지금 보일 띠(읽기 화면이 켜져 있고 입력창이 보일 때만)
    const w = wsList.find((x) => x.id === activeId);
    if (!w || !readCurOn || readEl.hidden || readEndedFlag() || !Array.isArray(w.fills)) return [];
    return w.fills.filter((f) => f && typeof f.id === 'string' && typeof f.text === 'string' && f.text !== '').slice(0, Lib.READ_FILL_MAX);
  }
  function renderReadFills() {
    const list = readFillsShown(); const app = readTa.value.trim() !== ''; const dis = readFillBusy || readSending;
    const sig = lang + '|' + app + '|' + dis + '|' + list.map((f) => f.id + ':' + f.text).join('\u0001');
    if (sig === readFillSig) return;
    const had = readFillsEl.contains(document.activeElement); readFillSig = sig;
    readFillsEl.hidden = list.length === 0;
    readFillsEl.replaceChildren(...list.map((f) => {
      const row = el('div', 'read-fill'); row.setAttribute('role', 'listitem');
      const tag = el('span', 'read-fill-tag', T('read.fill.tag')); const tx = el('span', 'read-fill-text', f.text); tx.title = f.text.slice(0, 500);
      const go = el('button', 'btn read-fill-go', T(app ? 'read.fill.append' : 'read.fill.go')); go.type = 'button'; go.disabled = dis;
      go.addEventListener('click', () => { readFillGo(f.id); });
      const x = el('button', 'read-fill-x', '×'); x.type = 'button'; x.setAttribute('aria-label', T('read.fill.drop')); x.disabled = dis;
      x.addEventListener('click', () => { readFillDrop(f.id); });
      row.append(tag, tx, go, x); return row;
    }));
    if (had && !readFillsEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
  }
  function readFailKey(r) { // main(read:send)가 돌려준 거부 이유 -> 입력창 아래 안내의 열쇠
    return r === 'busy' ? 'busy' : r === 'waiting' ? 'wait' : r === 'draft' || r === 'settling' || r === 'notclaude' || r === 'first' || r === 'touched' || r === 'first-touched' || r === 'failed' || r === 'first-screen' || r === 'first-unsent' || r === 'slash-term' || r === 'slash-nosession' || r === 'slash-screen' || r === 'slash-unsent' || r === 'img-nosession' || r === 'img-slash' || r === 'img-screen' || r === 'img-unsent' || r === 'busy-screen' || r === 'busy-unsent' || r === 'busy-tool' || r === 'busy-short' || r === 'stop-send-screen' || r === 'stop-send-unsent' || r === 'force-screen' || r === 'force-unsent' || r === 'force-cleared' ? r : r === 'shell' || r === 'nosession' ? 'shell' : r === 'toolong' || r === 'empty' || r === 'rate' ? r : 'invalid';
  }
  // ---- 대화 압축 중에 쓴 글 맡아 두기: 압축 중(표지 precompact)에는 터미널에 글을 넣지 않는다. Enter 는 글을 렌더러 메모리의 "맡아 둔 글"로 옮기기만 하고, 압축이 끝나면 평소의 보내기 길(window.maru.readSend)로 한 번 보낸다. 판정은 Lib.compHoldVerdict 가 한다 ----
  const readHoldsEl = $('read-holds'); const readHolds = new Map(); let readHoldSig = ''; // 작업 공간 id -> { text, endAt(압축이 끝난 것을 처음 본 시각, 압축 중이면 null) }
  const READ_READY_HOLD = ['settling', 'notclaude', 'starting', 'first', 'first-touched', 'failed']; // 곧 풀릴 수 있는 잠금: Enter 가 글을 맡아 두고 풀리면 한 번 보낸다(R34). 권한 확인 대기(wait)·작업 중(busy)·세션 끝은 여기 없다
  function readHoldWhy() { // '' | 'comp'(압축 중) | 'ready'(세션이 준비되는 중). Enter 가 글을 맡아 두는 상태인가
    if (!(!!readCurId && readCurId === activeId && readCurOn && !readEl.hidden && !readDevWait) || readUx() === 'waiting') return '';
    const lock = readLock();
    if (readSessSrc() === 'precompact') return lock === 'busy' ? 'comp' : '';
    return READ_READY_HOLD.includes(lock) ? 'ready' : '';
  }
  function readHoldMode() { return readHoldWhy() !== ''; }
  function renderReadHolds() {    const h = readCurId && readCurId === activeId && readCurOn && !readEl.hidden && !readEndedFlag() ? readHolds.get(readCurId) : null;
    const dis = readSending || readFillBusy;
    const sig = lang + '|' + dis + '|' + (h ? h.why + '|' + h.text : '');
    if (sig === readHoldSig) return;
    const had = readHoldsEl.contains(document.activeElement); readHoldSig = sig;
    readHoldsEl.hidden = !h;
    if (!h) { readHoldsEl.replaceChildren(); if (had) { try { readTa.focus(); } catch (x) { /* 무시 */ } } return; }
    const row = el('div', 'read-fill'); row.setAttribute('role', 'listitem');
    const tag = el('span', 'read-fill-tag', T(h.why === 'ready' ? 'read.hold.tag.ready' : 'read.hold.tag')); const tx = el('span', 'read-fill-text', h.text); tx.title = h.text.slice(0, 500);
    const x = el('button', 'btn read-fill-go', T('read.hold.cancel')); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.hold.cancel.aria'));
    x.addEventListener('click', () => { readHoldCancel(); });
    row.append(tag, tx, x); readHoldsEl.replaceChildren(row);
    if (had && !readHoldsEl.contains(document.activeElement)) { try { readTa.focus(); } catch (e2) { /* 무시 */ } }
  }
  function readHoldAdd() { // Enter(또는 보내기 단추): 입력창의 글을 맡아 둔 글에 더하고 입력창을 비운다. 터미널에는 쓰지 않는다
    const id = readCurId; const raw = readTa.value;
    const blockKey = (readHolds.has(id) ? readHolds.get(id).why : readHoldWhy()) === 'ready' ? 'readyblock' : 'holdblock';
    if (readAtts.length > 0) { readNoteKey = blockKey; renderReadInput(); return; }
    const cardTexts = readPasteTexts();
    if (cardTexts.length > 0) { readNoteKey = blockKey; renderReadInput(); return; } // 붙여넣은 글 카드는 맡지 않는다(이름 줄 번호가 겹치고 되돌릴 때 카드로 돌아오지 못한다). 카드와 글은 그대로 둔다
    if (raw.trim() === '' && cardTexts.length === 0) return;
    if (Lib.readPasteCmdBlock(cardTexts, raw)) { readNoteKey = /^\s*\//.test(raw) ? 'pastecmd' : 'pastecmd2'; renderReadInput(); return; }
    const out = cardTexts.length ? Lib.readPasteSend(cardTexts, raw) : raw;
    const cur = readHolds.get(id);
    const r = Lib.compHoldAdd(cur ? cur.text : '', out);
    if (!r.ok) { readNoteKey = r.reason === 'slash' ? blockKey : r.reason === 'toolong' ? 'holdlong' : ''; renderReadInput(); return; }
    readHolds.set(id, { text: r.text, endAt: null, why: cur ? cur.why : (readHoldWhy() || 'comp') });
    if (cardTexts.length) { readPastes.delete(id); readPasteOpenId = null; readPasteSig = ''; }
    readTa.value = ''; readLastFill = ''; readNoteKey = ''; readFitTa(); readHoldSig = ''; renderReadInput();
  }
  function readHoldRestore(id, noteKey) { // 맡아 둔 글을 지우고 그 작업 공간의 입력창(활성이면 입력칸, 아니면 맡겨 둔 글)에 앞에 붙여 되돌린다
    const h = readHolds.get(id); if (!h) return;
    readHolds.delete(id); readHoldSig = '';
    if (id === activeId && id === readCurId) {
      readTa.value = Lib.compHoldRestore(h.text, readTa.value); readLastFill = ''; readNoteKey = noteKey || ''; readFitTa();
      const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    } else readDrafts.set(id, Lib.compHoldRestore(h.text, readDrafts.get(id) || ''));
    renderReadInput();
  }
  function readHoldCancel() { if (readSending || readFillBusy || !readCurId || readCurId !== activeId) return; readHoldRestore(readCurId, ''); readTa.focus(); }
  async function readHoldSend(id) { // 평소의 보내기 길(window.maru.readSend)로 한 번 보낸다. main 이 거부하면 다시 시도하지 않고 글을 입력창으로 되돌린다
    const h = readHolds.get(id); if (!h || readSending) return;
    readSending = true; readSendId = id; readNoteKey = ''; renderReadInput();
    let res = null;
    try { res = await window.maru.readSend(id, h.text); } catch (x) { res = null; }
    readSending = false; readSendId = null;
    if (res && res.ok === true) {
      readSentScroll(id);
      readHolds.delete(id); readHoldSig = '';
      readSurfHold = true; readLastFill = '';
      if (res.queued === true && id === activeId) readNoteKey = 'queued';
      renderReadStatus();
    } else {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      const hh = readHolds.get(id);
      if (hh && r === 'settling' && (hh.tries || 0) < 5) { hh.tries = (hh.tries || 0) + 1; hh.endAt = null; readHoldSig = ''; renderReadInput(); return; } // 출력이 아직 가라앉지 않았다(main 이 아무것도 쓰지 않았다): 글을 맡은 채로 두고 다음 판정에서 다시 보낸다. 다섯 번까지
      readHoldRestore(id, id === activeId ? readFailKey(r) : '');
      renderReadStatus();
    }
    if (id === activeId && !readEl.hidden && (document.activeElement === document.body || readInputBox.contains(document.activeElement))) readTa.focus(); // 사용자가 다른 곳(터미널 등)에 치고 있으면 포커스를 가져오지 않는다
  }
  function readHoldTick() { // 1초마다(syncWs 끝): 맡아 둔 글을 보낼지 판정하고 그대로 움직인다. 비활성 작업 공간의 글은 활성이 될 때까지 둔다
    for (const k of [...readHolds.keys()]) if (!wsList.some((w) => w.id === k)) readHolds.delete(k); // 닫힌 작업 공간의 글은 버린다
    for (const [k, v] of readHolds) if (k !== activeId) v.endAt = null; // 다른 작업 공간에 가 있는 동안에는 셈을 멈춘다: 돌아오면 가라앉기 대기와 60초를 처음부터 센다
    const id = activeId; const h = id ? readHolds.get(id) : null;
    if (!h || id !== readCurId) return;
    const now = Date.now(); const comp = readSessSrc() === 'precompact';
    const seen = document.visibilityState === 'visible' && document.hasFocus(); // 사용자가 이 창을 보고 있을 때만 센다. 창이 가려져 있거나 다른 앱을 쓰는 동안에는 보내지도 포기하지도 않는다
    if (comp || !seen) h.endAt = null; else if (h.endAt === null) h.endAt = now;
    if (!seen) return;
    const v = Lib.compHoldVerdict({ comp, sinceEndMs: h.endAt === null ? null : now - h.endAt, active: id === activeId, readOn: readCurOn, visible: !readEl.hidden, modal: modalOpen(), sending: readSending || readFillBusy, ask: !!readAskCur(), ended: readEndedFlag(), lock: readLock() });
    if (v === 'send') readHoldSend(id); else if (v === 'giveup') readHoldRestore(id, 'holdgiveup');
  }
  async function readFillDrop(fid) {
    if (readFillBusy || readSending || !activeId || activeId !== readCurId) return;
    const id = readCurId; readFillBusy = true; renderReadInput();
    try { await window.maru.readFillDrop(id, fid); } catch (x) { /* 무시 */ }
    readFillBusy = false; if (readNoteKey === 'pastebusy') readNoteKey = ''; await syncWs(); renderReadInput(); if (id === readCurId) readTa.focus();
  }
  async function readFillGo(fid) { // 채우기·덧붙이기. 첨부가 있으면 채우지 않는다(블록 단추 readSurfFill 은 첨부를 두고 글만 바꾼다). 단추 채우기와 같이 채운 뒤 Enter 를 잠깐 막고, Enter 는 보내지 않는다
    if (readFillBusy || readSending || !activeId || activeId !== readCurId || readEl.hidden || modalOpen() || readEndedFlag()) return;
    const id = readCurId; const item = readFillsShown().find((f) => f.id === fid); if (!item) return;
    if (readAtts.length > 0) { readNoteKey = 'fillatt'; renderReadInput(); return; }
    const pre = Lib.readFillAppend(readTa.value, item.text, readPasteTexts()); // 길이는 take 를 부르기 전에 띠의 글과 카드 글까지 합쳐 먼저 본다(이 글은 길이 판정에만 쓴다. 넣는 글은 main 이 돌려준 것)
    if (!pre.ok) { readNoteKey = pre.reason === 'toolong' ? 'fillfull' : 'fillstale'; renderReadInput(); return; } // 합친 글이 너무 길면 붙이지 않는다(띠는 그대로)
    readFillBusy = true; renderReadInput(); // 기다리는 동안 입력창을 잠가 글이 바뀌지 않게 한다
    let res = null; try { res = await window.maru.readFillTake(id, fid); } catch (x) { res = null; }
    readFillBusy = false;
    const c = res && res.ok === true && typeof res.text === 'string' ? Lib.readCleanSend(res.text) : { ok: false };
    if (!c.ok) { readNoteKey = res && res.reason === 'stale' ? 'fillstale' : 'fillnow'; await syncWs(); renderReadInput(); return; } // 없어진 띠만 "이미 없어졌다". 거부 이유가 inactive·invalid 이거나 응답이 없으면 "지금은 채울 수 없다"
    if (id !== readCurId) { // 기다리는 사이 작업 공간을 바꿨다: 글을 잃지 않게 그 작업 공간의 맡겨 둔 글에 넣고 알린다
      const put = Lib.readFillAppend(readDrafts.get(id) || '', c.text, (readPastes.get(id) || []).map((x) => x.text));
      const base = readDrafts.get(id) || '';
      readDrafts.set(id, put.ok ? put.text : (base.trim() === '' ? c.text : base.replace(/\s+$/, '') + '\n' + c.text)); // 길이 검사는 take 전에 했으므로 보통 put.ok 다. 아니어도 글은 버리지 않는다
      readNoteKey = 'fillmoved'; await syncWs(); renderReadInput(); return;
    }
    const put = Lib.readFillAppend(readTa.value, c.text, readPasteTexts());
    if (!put.ok) { readNoteKey = 'fillfull'; readTa.value = readTa.value.trim() === '' ? c.text : readTa.value.replace(/\s+$/, '') + '\n' + c.text; readFitTa(); await syncWs(); renderReadInput(); return; } // 글은 버리지 않는다(길이 검사는 take 전에 했으므로 보통 여기 오지 않는다)
    readTa.value = put.text; readLastFill = put.text; readNoteKey = 'fillok'; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa();
    await syncWs(); renderReadInput();
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    window.maru.readMark('fill');
  }
  // ---- 붙여넣은 글 카드: 입력창에 긴 글(여러 줄 또는 800자 이상)을 붙이면 입력창에 넣지 않고 상자 위쪽에 카드로 접는다. 카드를 누르면 상자 위에 전체 글 미리보기. 글은 모두 textContent 로만 넣는다 ----
  const readPastesEl = $('read-pastes'); const readPasteView = $('read-paste-view'); const readPasteTitle = $('read-paste-title'); const readPastePre = $('read-paste-pre');
  const readPasteUnfoldBtn = $('read-paste-unfold'); const readPasteCloseBtn = $('read-paste-close');
  const readPasteCards = () => (readCurId ? readPastes.get(readCurId) || [] : []);
  const readPasteTexts = () => readPasteCards().map((c) => c.text);
  function readPasteClose(focus) { if (readPasteOpenId === null) return; readPasteOpenId = null; renderReadPastes(); if (focus) { try { readTa.focus(); } catch (x) { /* 무시 */ } } }
  const readReplyEl = $('read-reply');
  function renderReadReply() { // 입력창 위 답글 인용 줄: 꺾인 화살표, 인용 한 줄, × (R43)
    const on = readCurOn && !readEl.hidden && !readEndedFlag();
    const r = on && readCurId ? readReplies.get(readCurId) || null : null; const dis = readSending || readFillBusy;
    const sig = lang + '|' + dis + '|' + (r ? r.text.length + ':' + readHash(r.text) : '');
    if (sig === readReplySig) return;
    readReplySig = sig;
    const had = readReplyEl.contains(document.activeElement);
    readReplyEl.hidden = !r;
    if (!r) { readReplyEl.replaceChildren(); if (had) { try { readTa.focus(); } catch (x) { /* 무시 */ } } return; }
    const show = Lib.readReplyShow(r.text);
    const t = el('span', 'read-reply-t', '\u201C' + show + '\u201D'); t.title = Lib.readReplyQuote(r.text).slice(0, 600);
    const x = el('button', 'read-reply-x', '×'); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.reply.cancel')); x.title = T('read.reply.cancel');
    x.addEventListener('click', () => { if (readCurId) readReplies.delete(readCurId); readReplySig = ''; renderReadInput(); try { readTa.focus(); } catch (e) { /* 무시 */ } });
    readReplyEl.setAttribute('aria-label', T('read.reply.label', { t: show }));
    readReplyEl.replaceChildren(surfSvgIcon(READ_ACT_ICON_D.reply, 'read-act-ic'), t, x);
  }
  function renderReadPastes() {
    const on = readCurOn && !readEl.hidden && !readEndedFlag();
    const all = readPasteCards(); const cards = on ? all : []; const dis = readSending || readFillBusy;
    if (readPasteOpenId !== null && !all.some((c) => c.id === readPasteOpenId)) readPasteOpenId = null; // 카드가 없어졌을 때만 닫는다(읽기 화면이 아직 숨어 있는 동안 불려도 열림 표시를 지우지 않는다)
    const sig = lang + '|' + dis + '|' + readPasteOpenId + '|' + cards.map((c) => c.id + ':' + c.text.length + ':' + c.text.slice(0, 40)).join('\u0001');
    if (sig === readPasteSig) return;
    readPasteSig = sig;
    const had = readPastesEl.contains(document.activeElement);
    readPastesEl.hidden = cards.length === 0;
    readPastesEl.replaceChildren(...cards.map((c, ci) => {
      const info = Lib.readPasteInfo(c.text); const label = T(info.kind === 'lines' ? 'read.paste.label' : 'read.paste.labelc', { name: Lib.readPasteName(ci), n: info.num });
      const w = el('div', 'read-pcard-w'); w.setAttribute('role', 'listitem');
      const b = el('button', 'read-pcard' + (c.id === readPasteOpenId ? ' on' : '')); b.type = 'button'; b.disabled = dis; b.title = T('read.paste.open'); b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(c.id === readPasteOpenId));
      b.append(el('span', 'read-pcard-pre', c.text.slice(0, 240)), el('span', 'read-pcard-l', label));
      b.addEventListener('click', () => { readPasteOpenId = readPasteOpenId === c.id ? null : c.id; renderReadPastes(); });
      const x = el('button', 'read-pcard-x', '×'); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.paste.remove'));
      x.addEventListener('click', () => { readPasteRemove(c.id); });
      w.append(x, b); return w;
    }));
    if (had && !readPastesEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
    const open = cards.find((c) => c.id === readPasteOpenId);
    readPasteView.hidden = !open;
    if (open) { const info = Lib.readPasteInfo(open.text); readPasteTitle.textContent = T('read.paste.head', { lines: info.linesText, chars: info.charsText }); if (readPastePre.textContent !== open.text) readPastePre.textContent = open.text; readPasteUnfoldBtn.disabled = dis; }
    else if (readPastePre.textContent !== '') readPastePre.textContent = '';
    readPasteCloseBtn.textContent = T('read.paste.close'); readPasteUnfoldBtn.textContent = T('read.paste.unfold');
  }
  function readPasteRemove(cid) {
    if (readSending || readFillBusy || !readCurId) return;
    const rest = readPasteCards().filter((c) => c.id !== cid);
    if (rest.length) readPastes.set(readCurId, rest); else readPastes.delete(readCurId);
    if (readPasteOpenId === cid) readPasteOpenId = null;
    readPasteSig = ''; renderReadInput(); try { readTa.focus(); } catch (x) { /* 무시 */ }
  }
  function readPasteUnfold() { // 카드를 없애고 글을 입력창의 커서 자리에 넣는다
    if (readSending || readFillBusy || !readCurId || readCurId !== activeId) return;
    const open = readPasteCards().find((c) => c.id === readPasteOpenId); if (!open) return;
    const rest = readPasteCards().filter((c) => c.id !== open.id).map((c) => c.text);
    const r = Lib.readPasteUnfold(readTa.value, readTa.selectionStart, readTa.selectionEnd, open.text, rest);
    if (!r.ok) { readNoteKey = 'unfoldlong'; renderReadInput(); return; } // 풀면 입력창의 글과 다른 카드를 합친 길이가 한도를 넘는다
    const left = readPasteCards().filter((c) => c.id !== open.id);
    if (left.length) readPastes.set(readCurId, left); else readPastes.delete(readCurId);
    readPasteOpenId = null; readTa.value = r.value; readNoteKey = ''; readLastFill = ''; readFitTa(); readPasteSig = ''; renderReadInput();
    readTa.focus(); try { readTa.setSelectionRange(r.caret, r.caret); } catch (x) { /* 무시 */ }
  }
  readPasteUnfoldBtn.addEventListener('click', readPasteUnfold);
  readPasteCloseBtn.addEventListener('click', () => { readPasteClose(true); });
  function readPasteFromEvent(e) { // 글 붙여넣기: 길면 카드로 접는다. true 면 이 이벤트를 처리했다(기본 동작 취소). 짧은 한 줄 글은 기본 동작 그대로 입력창에 들어간다
    const cd = e.clipboardData; if (!cd || typeof cd.getData !== 'function') return false;
    let raw = ''; try { raw = cd.getData('text/plain'); } catch (x) { raw = ''; }
    if (!Lib.readPasteShouldFold(raw)) return false;
    e.preventDefault();
    const id = readCurId; if (!id || id !== activeId) return true;
    if (readSending || readFillBusy) { readNoteKey = 'pastebusy'; renderReadInput(); return true; } // 보내는 중·채우는 중에는 받지 않고 알린다(글은 클립보드에 그대로 있다)
    const text = Lib.readPasteJoin([raw], '');
    const ok = Lib.readPasteAccept(readPasteTexts(), readTa.value, text);
    if (!ok.ok) { readNoteKey = ok.reason === 'max' ? 'pastemax' : 'pastelong'; renderReadInput(); return true; }
    readPastes.set(id, [...readPasteCards(), { id: 'p' + (++readPasteSeq), text }]); readNoteKey = ''; readPasteSig = ''; renderReadInput();
    return true;
  }
  function renderReadInput() {
    if (readLoaded && !readItems.length && readPrevClear() !== readPrevShown) { if (!readPrevClear()) readPrevErr = ''; readRender(); } // 빈 화면의 「이전 대화 다시 열기」를 작업 공간 목록의 값에 맞춘다
    const lock = readLock(); const wait = lock === 'wait';
    const holdMode = readHoldMode(); // 압축 중: 잠금 안내 대신 "압축이 끝난 뒤 보낸다" 안내를 보이고 Enter 는 글을 맡아 둔다
    const lockKey = holdMode ? (readHoldWhy() === 'ready' ? 'readyhold' : 'comphold') : lock;
    const bsend = lock === '' && readBusySend(); // 작업 중이지만 대기열에 넣을 수 있다
    renderReadEnded(); renderReadFills(); renderReadHolds(); renderReadPastes(); renderReadReply();
    let noteKey =lock === 'ended' ? '' : READ_ALERT_KEYS.includes(readNoteKey) && lock !== 'wait' ? readNoteKey : lockKey || readNoteKey || (bsend ? (readIsMac() ? 'busysend' : 'busysendc') : ''); // 잠긴 이유가 보내기 거부 이유보다 먼저다. 단 첫 메시지 길의 거부는 더 알려 주므로(터미널 확인) 일반 잠금 문구(first·draft)보다 앞선다
    const busyBlock = bsend ? Lib.readBusyBlock(readTa.value, readAtts.length) : ''; // 작업 중에는 명령과 이미지를 대기열에 넣지 않는다: 단추를 잠그고 이유를 미리 알린다
    if (busyBlock !== '' && ['', 'busysend', 'busysendc', 'busycmd', 'busyatt'].includes(noteKey)) noteKey = busyBlock;
    else if (busyBlock === '' && (noteKey === 'busycmd' || noteKey === 'busyatt')) noteKey = bsend ? (readIsMac() ? 'busysend' : 'busysendc') : ''; // 명령·이미지를 지웠거나 작업이 끝났다: 지난 거부 이유를 남기지 않는다
    if (noteKey === 'touched') { const aw = wsList.find((x) => x.id === activeId); noteKey = Lib.readTouchedKey(noteKey, aw && typeof aw.src === 'string' ? aw.src : ''); } // 마지막 터미널 입력이 앱이 쓴 것이면 원인을 밝히는 문구로(잠금 판정은 그대로)
    const permCard = !readMenuEl.hidden && !!readMenuRefs && !!readMenuRefs.perm; // 권한 질문 카드가 떠 있다: 터미널로 가라는 안내와 단추를 보이지 않는다(R35)
    const permDone = Date.now() - readPermDoneAt < 3000;
    if (permDone && !permCard && noteKey === 'wait') noteKey = '';
    if (permCard && (noteKey === 'wait' || noteKey === '' || noteKey === 'busy' || noteKey.startsWith('busysend'))) noteKey = 'permcard';
    if (noteKey === '' && readAskCur()) noteKey = 'ask'; // 질문이 떠 있으면 입력창 아래에 먼저 답하라고 알린다(입력창을 잠그지는 않는다)
    // 읽기 화면 우선 보내기로 나갈 상태: 터미널 입력줄의 글이 지워질 수 있음을 미리 알린다. 이미지를 붙인 글도 같은 길로 간다
    const fw = lock === '' && !bsend && !readDevSend ? wsList.find((x) => x.id === activeId) : null;
    if (fw && fw.sf === true && noteKey === '') noteKey = 'force';
    const txt = readDropMsg || (noteKey ? T('read.input.' + noteKey, { max: Lib.readPasteNum(Lib.READ_SEND_MAX) }) : '');
    readInputBox.classList.toggle('wait', wait); readInputNote.classList.toggle('wait', wait);
    const undo = !readDropMsg && noteKey === 'fillswap' && readFillPrev !== null; const sig = txt + (undo ? '\n+undo' : '');
    if (readNoteSig !== sig) { readNoteSig = sig; if (undo) readInputNote.replaceChildren(document.createTextNode(txt + ' '), noteButton(T('read.input.fillundo'), readFillUndo)); else readInputNote.textContent = txt; } // 「되돌리기」 단추가 있는 동안은 다시 그리지 않는다(포커스를 잃지 않게)
    readInputNote.hidden = txt === '';
    const btnCtx = { on: readCurOn && !!readCurId && readCurId === activeId, ux: readUx(), comp: !readDevStop && readSessSrc() === 'precompact', ask: !!readAskCur(), ended: lock === 'ended' };
    const stopOn = Lib.readStopBtnShow(btnCtx); if (readStopBtn.hidden === stopOn) readStopBtn.hidden = !stopOn; // 중단 단추: 작업 중일 때만 보인다(Esc 로 멈추기와 같은 조건)
    const stopOff = readStopping || readSending; if (readStopBtn.disabled !== stopOff) readStopBtn.disabled = stopOff; // 보내는 중에는 readStopNow 가 받지 않으므로 단추도 잠근다
    const waitOn = Lib.readWaitBtnShow(btnCtx) && !permCard && !permDone; if (readWaitTermBtn.hidden === waitOn) readWaitTermBtn.hidden = !waitOn; // 「터미널에서 답하기」: 터미널이 답을 기다릴 때만 보인다
    readFootEl.classList.toggle('has-wait-term', waitOn && !readDropMsg); // 긴 일시 안내가 떠 있는 동안에는 안내가 줄을 바꿀 수 있게 둔다
    readSendBtn.disabled = readSending || busyBlock !== '' || (lock !== '' && !holdMode) || (readTa.value.trim() === '' && readAtts.length === 0 && readPasteCards().length === 0); // 보내는 중에는 잠가 두 번 보내지 않게 한다. 글이 비어도 첨부가 있으면 보낼 수 있다
    renderReadAtt();
    const ro = (readSending && readSendId === readCurId) || readFillBusy; if (readTa.readOnly !== ro) readTa.readOnly = ro; // 보내는 동안 그 글이 든 입력창은 읽기 전용: 보낸 글과 그 사이에 쓴 글이 섞이지 않는다
    const bl = T(bsend ? 'read.send.queue' : 'read.send'); if (readSendBtn.textContent !== bl) readSendBtn.textContent = bl; // 작업 중에는 "대기열에 넣기"
    readGhostSync();
    const ghostOn = readGhost !== '' && readTa.value === '';
    const ph = ghostOn ? (readGhost.length > 80 ? readGhost.slice(0, 80) + '…' : readGhost) : T('read.input.ph'); if (readTa.placeholder !== ph) readTa.placeholder = ph; // 추천 글은 placeholder 속성으로만 넣는다(긴 글은 80자에서 자른다)
    if (readGhostTab.hidden === ghostOn) readGhostTab.hidden = !ghostOn;
    if (ghostOn) { const ad = T('read.ghost.aria', { text: readGhost }); if (readTa.getAttribute('aria-description') !== ad) readTa.setAttribute('aria-description', ad); } else if (readTa.hasAttribute('aria-description')) readTa.removeAttribute('aria-description'); // aria-live 는 쓰지 않는다
    readSurfRefresh();
    readCmdRefresh();
  }
  // ---- 터미널의 흐린 추천 글: 입력창이 비어 있고 "한가할 때 보내기" 상태일 때만 1초마다 이 작업 공간의 xterm 화면에서 읽는다. 읽기만 하고 pty 에는 쓰지 않는다 ----
  function readGhostWant() {
    if (!readCurOn || readEl.hidden || !readCurId || readCurId !== activeId || readSending || modalOpen()) return false;
    if (readLock() !== '' || readBusySend()) return false; // 입력 잠금·작업 중·권한 대기
    const ux = readUx(); if (ux === 'busy' || ux === 'waiting') return false;
    return readTa.value === '' && readAtts.length === 0;
  }
  function readGhostTick() {
    if (!readGhostWant()) { readGhostSync(); return; }
    let g = '';
    if (readDevGhost) g = '다음 단계로 넘어가 줘'; // 시험 전용: 가짜 값(터미널을 읽지 않는다)
    else { const e = terms.get(readCurId); if (e && e.term) { try { g = Lib.promptGhost(termSnapNow(e.term)); } catch (x) { g = ''; } } }
    if (g !== readGhost) { readGhost = g; renderReadInput(); }
  }
  function readGhostSync() { // 타이머를 켜고 끈다. 조건이 깨지면 추천 글을 지운다. renderReadInput 이 지나갈 때마다 부른다
    if (readGhostWant()) { if (!readGhostTimer) { readGhostTimer = setInterval(readGhostTick, 1000); readGhostTick(); } return; }
    if (readGhostTimer) { clearInterval(readGhostTimer); readGhostTimer = null; }
    if (readGhost !== '') readGhost = '';
  }
  function readGhostFill() { // Tab·→: 입력창에 추천 글 전체를 채우고 커서를 끝에 둔다. 보내지 않는다(Enter 는 사용자가 누른다)
    if (readGhost === '' || readTa.value !== '' || !readGhostWant()) return;
    const c = Lib.readCleanSend(readGhost); if (!c.ok) return;
    readTa.value = c.text; readGhost = ''; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readFitTa();
    const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  // ---- 첨부한 이미지: 표(token)만 가진다(경로는 main 만 안다). 작업 공간별로 맡겼다가 돌려준다(디스크에는 쓰지 않는다) ----
  const readAttBox = $('read-att');
  const READ_ATT_MAX = Lib.READ_ATT_MAX; const READ_PASTE_MAX = 10 * 1024 * 1024;
  const readAttSaved = new Map(); // 작업 공간 id -> [{ token, thumb }]
  let readAtts = []; // 지금 작업 공간의 첨부
  let readAttKey = '';
  const READ_THUMB_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/; // main 이 준 작은 미리보기만 쓴다(CSP 의 img-src data: 로 뜬다). 아니면 글 조각으로 둔다
  function renderReadAtt() {
    const key = readAtts.map((a) => a.token + (a.maybe ? '!' : '') + (a.thumb ? 't' : '')).join(',') + (readSending ? '|s' : '') + '|' + lang;
    if (key === readAttKey) return;
    readAttKey = key;
    readAttBox.textContent = '';
    readAtts.forEach((a, i) => {
      const x = el('button', 'read-att-x', '×'); x.type = 'button'; x.disabled = readSending; x.setAttribute('aria-label', T('read.att.remove', { n: i + 1 }));
      x.addEventListener('click', () => readAttRemove(a.token));
      const maybe = a.maybe ? el('span', 'read-att-maybe', T('read.att.maybe')) : null; // img-unsent 뒤: 터미널 입력줄에 들어갔을 수 있다
      if (a.thumb) { // 미리보기: 오른쪽 위에 지우기 단추를 겹친다
        const box = el('span', 'read-att-th'); box.setAttribute('role', 'listitem');
        const im = el('img'); im.draggable = false; im.src = a.thumb; im.alt = T('read.att.item', { n: i + 1 });
        box.append(im, x); if (maybe) box.append(maybe); readAttBox.append(box);
      } else {
        const chip = el('span', 'read-att-chip'); chip.setAttribute('role', 'listitem');
        chip.append(el('span', '', T('read.att.item', { n: i + 1 })));
        if (maybe) chip.append(maybe);
        chip.append(x); readAttBox.append(chip);
      }
    });
    readAttBox.hidden = readAtts.length === 0;
  }
  function readAttRemove(token) {
    if (readSending) return;
    const i = readAtts.findIndex((a) => a.token === token); if (i < 0) return;
    readAtts.splice(i, 1);
    const id = readCurId; renderReadInput();
    if (id) { try { Promise.resolve(window.maru.readPasteDrop(id, token)).catch(() => {}); } catch (x) { /* 무시 */ } }
    readTa.focus();
  }
  function readAttClear() { readAtts = []; readAttKey = ''; }
  let readPasting = false; let readDropMsg = ''; let readDropMsgTimer = null; // readDropMsg: 놓기 거부 안내(읽기 입력창 아래에 4초)
  readTa.addEventListener('paste', async (e) => {
    const cd = e.clipboardData; if (!cd || !cd.items) return;
    const items = Array.from(cd.items);
    if (!Lib.pasteIsImage(items.map((it) => ({ kind: it.kind, type: it.type })))) { readPasteFromEvent(e); return; } // 긴 글(여러 줄·800자 이상)은 카드로 접는다. 짧은 한 줄 글은 기본 동작 그대로 입력창에 들어간다. 이미지 붙여넣기는 아래 그대로
    // (이미지 붙여넣기: 아래는 기존 동작. 글 항목이 같이 와도 이미지인지는 pasteIsImage 가 정한다
    const img = items.find((it) => it.kind === 'file' && typeof it.type === 'string' && it.type.startsWith('image/'));
    e.preventDefault();
    const file = img ? img.getAsFile() : null;
    const id = readCurId;
    if (readSending || !id || id !== activeId) return;
    if (readAtts.length >= READ_ATT_MAX) { readNoteKey = 'maxatt'; renderReadInput(); return; }
    if (readPasting) return; // 진행 중인 붙여넣기 요청은 1개만(되풀이 paste 는 무시)
    readPasting = true;
    let res = null;
    try {
      if (file && file.size > 0 && file.size <= READ_PASTE_MAX) { // 먼저 paste 이벤트의 파일 바이트를 main 에 보낸다
        try { res = await window.maru.readPasteBytes(id, new Uint8Array(await file.arrayBuffer())); } catch (x) { res = null; }
      }
      if (!res || (res.ok !== true && res.reason === 'noimage')) { // 파일이 없거나 main 이 이미지로 풀지 못했을 때만 main 이 클립보드를 직접 읽는다
        try { res = await window.maru.readPasteImage(id); } catch (x) { res = null; }
      }
    } finally { readPasting = false; }
    if (!res || res.ok !== true || typeof res.token !== 'string') {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      if (r === 'busy') return; // 조용히 무시
      if (id === activeId) { readNoteKey = r === 'noimage' ? 'noimage' : r === 'toobig' ? 'toobig' : r === 'full' ? 'maxatt' : 'invalid'; renderReadInput(); }
      return;
    }
    const drop = () => { try { Promise.resolve(window.maru.readPasteDrop(id, res.token)).catch(() => {}); } catch (x) { /* 무시 */ } };
    if (id !== activeId || id !== readCurId || readSending || readAtts.length >= READ_ATT_MAX) { drop(); return; } // 기다리는 사이 작업 공간이 바뀌었거나 다른 붙여넣기가 먼저 찼다
    const thumb = typeof res.thumb === 'string' && res.thumb.length <= 400000 && READ_THUMB_RE.test(res.thumb) ? res.thumb : null;
    readAtts.push({ token: res.token, thumb }); readNoteKey = ''; renderReadInput();
  });
  function readDraftSwap(from, to) { // 작업 공간을 바꿀 때 쓰던 글을 맡기고 새 작업 공간의 글을 꺼낸다(디스크에는 쓰지 않는다)
    readLbFix = ''; readEnter.at = NaN;
    if (from) { if (readTa.value !== '') readDrafts.set(from, readTa.value); else readDrafts.delete(from); }
    const ids = new Set(wsList.map((x) => x.id)); for (const k of [...readDrafts.keys()]) if (!ids.has(k)) readDrafts.delete(k); // 닫힌 작업 공간의 글은 버린다
    readTa.value = to && readDrafts.has(to) ? readDrafts.get(to) : ''; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readCmdSel = 0; readGhost = ''; // 추천 글은 작업 공간을 바꾸면 바로 지운다
    readPasteOpenId = null; for (const k of [...readPastes.keys()]) if (!ids.has(k)) readPastes.delete(k); // 미리보기는 작업 공간을 바꾸면 닫는다. 닫힌 작업 공간의 카드는 버린다(카드는 작업 공간별로 남는다)
    if (readDevPaste && to && !(readPastes.get(to) || []).length) { // 시험 전용(readpaste·readpasteopen): 카드 2개(여러 줄 코드·한 줄짜리 긴 글)와 입력창의 글
      const en = lang === 'en'; const code = Array.from({ length: 24 }, (_, i) => (i === 0 ? 'function total(items) {' : i === 23 ? '}' : '  sum += items[' + i + '].price * items[' + i + '].qty;')).join('\n');
      const long = (en ? 'The report says the second batch took longer than the first, and the cause is still unclear. ' : '보고서에는 둘째 묶음이 첫째보다 오래 걸렸다고 적혀 있고 원인은 아직 모른다. ').repeat(en ? 10 : 22);
      readPastes.set(to, [{ id: 'p' + (++readPasteSeq), text: code }, { id: 'p' + (++readPasteSeq), text: long.trim() }]);
      if (readDevPasteOpen) readPasteOpenId = 'p' + (readPasteSeq - 1);
      if (readTa.value === '') readTa.value = en ? 'Please review both pasted texts.' : '붙여넣은 두 글을 같이 봐 줘.';
      readDevPaste = false;
    }
    if (readDevFill && to && readTa.value === '') { readTa.value = lang === 'en' ? 'Check the second section first.' : '둘째 구역부터 확인해 줘.'; readDevFill = false; } // 시험 전용(readfill): 쓰던 글이 있는 상태
    if (readDevHold && to && !readHolds.has(to)) { readHolds.set(to, { text: lang === 'en' ? 'Then run the checks again.\n\nAlso list which files changed after the compaction ends.' : '압축이 끝나면 점검을 다시 돌려 줘.\n\n그리고 바뀐 파일 목록도 정리해 줘.', endAt: null }); readHoldSig = ''; readDevHold = false; } // 시험 전용(readhold): 맡아 둔 글 한 개(터미널에는 쓰지 않는다)
    if (readDevCmd && to && readTa.value === '') { readTa.value = '/c'; readDevCmd = false; } // 시험 전용(readcmd): 입력창에 /c 를 넣어 목록이 열린 채로 둔다
    readFitTa();
    if (from) { if (readAtts.length) readAttSaved.set(from, readAtts); else readAttSaved.delete(from); }
    readAtts = []; readAttKey = '';
    for (const k of [...readAttSaved.keys()]) if (!ids.has(k)) readAttSaved.delete(k); // 닫힌 작업 공간의 첨부는 버린다
    if (to && readAttSaved.has(to)) { readAtts = readAttSaved.get(to); readAttSaved.delete(to); }
    if (readDevAtt && to && readAtts.length === 0) { const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; readAtts = [{ token: 'devatt1', thumb: px }, { token: 'devatt2', thumb: px }]; readAttKey = ''; readDevAtt = false; } // 시험 전용(readatt): 가짜 첨부 2개(미리보기 포함)를 한 번 붙인다
  }
  async function readSendNow(opts) { // opts.now: 지금 보내기(Cmd/Ctrl+Enter). 쉬는 중이면 보통 보내기와 같다. 작업 중이면 대기열에 넣은 뒤 지금 보낸다
    if (readSending || !activeId || modalOpen()) return;
    const nowKey = !!(opts && opts.now === true) && readBusySend(); // 화면이 쉬는 중으로 보였으면 지금 보내기를 요청하지 않는다(뜻하지 않게 작업을 끊지 않는다)
    if (activeId !== readCurId) { applyReadLayout(); return; } // 입력창의 글은 readCurId 작업 공간의 것이다. 다르면 보내지 않고 입력창을 지금 작업 공간에 맞춘 뒤 멈춘다
    if (readHoldMode() || (readHolds.has(readCurId) && readCurId === activeId && !readSending)) { readHoldAdd(); return; } // 압축이 끝나고 맡아 둔 글이 나가기 전의 몇 초: 새 글도 맡아 둔 글 뒤에 붙여 순서를 지킨다 // 압축 중: 터미널로 보내지 않고 압축이 끝난 뒤 보낼 글로 맡아 둔다(readSend 를 부르지 않는다)
    const id = activeId; const raw = readTa.value;
    const sentAtts = readAtts.slice(); const tokens = sentAtts.map((a) => a.token);
    const cardTexts = readPasteTexts(); const cardIds = readPasteCards().map((c) => c.id); // 붙여넣은 글 카드: 앞에 두고 입력창의 글을 맨 뒤에 둔 한 글로 보낸다
    if (raw.trim() === '' && tokens.length === 0 && cardTexts.length === 0) return;
    if (readLock() !== '') { renderReadInput(); return; }
    if (Lib.readPasteCmdBlock(cardTexts, raw)) { readNoteKey = /^\s*\//.test(raw) ? 'pastecmd' : 'pastecmd2'; renderReadInput(); return; } // 카드가 있으면 슬래시 명령은 보내지 않는다(명령에 긴 글이 섞이지 않게). 입력창 글이 아니라 카드 때문에 / 로 시작하면 문구가 다르다
    const reply = readReplies.get(id) || null; // 답글(R43): 인용을 <reply-to> 줄로 감싸 글 맨 앞에 둔다
    if (reply && /^\s*\//.test(raw) && !Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items)) { readNoteKey = 'replycmd'; renderReadInput(); return; } // 명령에 인용이 섞이지 않게 보내지 않는다
    const outBase = cardTexts.length ? Lib.readPasteSend(cardTexts, raw) : raw; // main 에 넘기는 글(카드가 없으면 입력창의 글 그대로). 카드 글은 <PASTEDn> 줄로 감싼다
    const out = reply ? Lib.readReplySend(reply.text, outBase) : outBase;
    if (cardTexts.length && outBase.length > Lib.READ_SEND_MAX) { readNoteKey = 'sendlong'; renderReadInput(); return; } // 카드와 입력창의 글을 합친 길이가 한도를 넘는다(카드가 없으면 main 이 같은 검사를 한다)
    if (reply && out.length > Lib.READ_SEND_MAX) { readNoteKey = 'replylong'; renderReadInput(); return; }
    const busyMode = readBusySend(); // 작업 중 보내기: 이미지 첨부와 슬래시 명령은 보내지 않는다(main 도 막는다)
    if (busyMode && Lib.readBusyBlock(raw, tokens.length) !== '') { readNoteKey = Lib.readBusyBlock(raw, tokens.length); renderReadInput(); return; }
    if (tokens.length === 0 && cardTexts.length === 0) { // 한 줄 슬래시 글은 목록 규칙을 따른다(main 도 허용 목록으로 다시 거른다)
      const act = readSlashAction(raw);
      if (act !== 'send' || (/^\s*\//.test(raw) && !Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items))) { // 경로로 시작하는 글은 목록 규칙 밖
        const sel = readCmdShown[readCmdSel];
        const word = (/^\s*\/(\S*)/.exec(raw) || [])[1];
        if (act === 'wait') { readCmdFetch(id); renderReadInput(); return; } // 목록이 올 때까지 보내지 않는다
        if (act === 'none') { readNoteKey = 'slash-unknown'; renderReadInput(); return; }
        if (act === 'fill') { if (sel) readCmdFill(sel.name); return; }
        if (act === 'send' && sel && typeof word === 'string' && sel.name !== word.toLowerCase()) { readCmdFill(sel.name); return; } // 위아래 키로 다른 항목을 골랐으면 그것을 채운다
      }
    }
    readSending = true; readSendId = id; readNoteKey = ''; renderReadInput();
    let res = null;
    try { res = await (tokens.length ? window.maru.readSend(id, out, tokens, nowKey ? true : undefined) : nowKey ? window.maru.readSend(id, out, undefined, true) : window.maru.readSend(id, out)); } catch (x) { res = null; }
    readSending = false; readSendId = null;
    if (res && res.ok === true) {
      { const rest = (readPastes.get(id) || []).filter((c) => !cardIds.includes(c.id)); if (rest.length) readPastes.set(id, rest); else readPastes.delete(id); if (id === readCurId) { readPasteOpenId = null; readPasteSig = ''; } if (readNoteKey === 'pastebusy') readNoteKey = ''; } // 보내기에 성공하면 보낸 카드를 지운다(거부되면 카드와 입력창 글은 그대로)
      if (reply && readReplies.get(id) === reply) { readReplies.delete(id); readReplySig = ''; } // 보낸 답글의 인용 줄을 지운다(거부되면 그대로)
      readSentScroll(id);
      if (tokens.length) { // 보낸 첨부의 표시를 비운다(파일은 main 이 남긴다)
        if (id === activeId && id === readCurId) { readAtts = readAtts.filter((a) => !tokens.includes(a.token)); readAttKey = ''; }
        else { const sv = readAttSaved.get(id); if (sv) { const rest = sv.filter((a) => !tokens.includes(a.token)); if (rest.length) readAttSaved.set(id, rest); else readAttSaved.delete(id); } }
      }
      readSurfHold = true; readLastFill = ''; // 다음 기록 갱신(readRender)이 올 때까지 화면 블록 단추를 끈다: 방금 보낸 답이 아직 지난 답변 위에 있다
      if (id === activeId) { if (readTa.value === raw) { readTa.value = ''; readFitTa(); } } else if (readDrafts.get(id) === raw) readDrafts.delete(id); // 보내는 사이 작업 공간을 바꿨으면 맡겨 둔 글을 지운다
      if (res.queued === true && id === activeId) readNoteKey = nowKey ? (res.now === true ? 'sentnow' : 'queuednow') : 'queued'; // 대기열에 넣었다: 지금 보내기까지 됐는지 따로 알린다
    } else if (id === activeId) {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      if (r === 'img-unsent' || (r === 'busy-unsent' && sentAtts.length > 0)) { for (const a of sentAtts) a.maybe = true; readAttKey = ''; } // 글과 첨부 표시는 그대로 두고 첨부 조각에 흐린 표시를 붙인다
      readNoteKey = readFailKey(r); // 글은 그대로 둔다(first-screen·first-unsent 도: 띠 강조는 renderReadStatus 가 한다)
    }
    renderReadStatus(); // 안에서 renderReadInput 도 부른다
    if (id === activeId && !readEl.hidden) readTa.focus();
  }
  let readComposing = false; let readComposeEnd = 0;
  readTa.addEventListener('compositionstart', () => { readComposing = true; });
  readTa.addEventListener('compositionend', () => { readComposing = false; readComposeEnd = Date.now(); });
  readTa.addEventListener('input', () => {
    if (readLbFix) { // beforeinput 을 취소하지 못해 들어간 줄바꿈 한 글자(커서 바로 앞)를 지운다
      const m = readLbFix; readLbFix = ''; const p = readTa.selectionStart;
      if (p > 0 && readTa.value[p - 1] === '\n') { readTa.value = readTa.value.slice(0, p - 1) + readTa.value.slice(p); try { readTa.setSelectionRange(p - 1, p - 1); } catch (x) { /* 무시 */ } }
      if (m === 'send') readSendNow();
    }
    readNoteKey = ''; readCmdEsc = false; readCmdSel = 0; readFitTa(); renderReadInput(); });
  // ---- 명령 목록: 글이 / 로 시작하고 첫 낱말을 쓰는 중이면 입력창 위에 띄운다. 고르면 입력창에 채우기만 한다(보내지 않는다). 글은 textContent 로만 넣는다 ----
  const READ_CMD_KINDS = ['builtin', 'skill', 'command'];
  let readCmdTok = null; // 지금 목록이 따르는 `/낱말` 조각(Lib.slashTokenAt). whole 이 거짓이면 글 중간에서 스킬 이름을 쓰는 중이다
  const readCmdQuery = () => { // 커서가 `/낱말` 끝에 있을 때만. 선택한 글이 있으면 띄우지 않는다
    const v = readTa.value; let c = v.length;
    try { if (readTa.selectionStart !== readTa.selectionEnd) { readCmdTok = null; return null; } c = readTa.selectionEnd; } catch (x) { c = v.length; }
    readCmdTok = Lib.slashTokenAt(v, c); return readCmdTok ? readCmdTok.q : null;
  };
  const readCmdFilter = (items, q) => Lib.slashFilter(readCmdTok && !readCmdTok.whole ? items.filter((x) => x && x.kind !== 'builtin') : items, q); // 정확히 같은 이름 -> 앞머리 -> 포함, 같은 급에서는 기본 명령 먼저. 글 중간에서는 기본 명령(clear 등)을 빼고 스킬·사용자 명령만
  function readSlashAction(raw) { // 슬래시 글의 Enter 동작('send'|'fill'|'none'|'wait'): 목록을 받아 온 적이 없으면 null 을 넘겨 기다린다
    const c = readCmdCache.get(readCurId);
    return Lib.slashEnterAction(raw, c ? c.items : null, !readCmdEl.hidden && readCmdShown.length > 0);
  }
  function readCmdHide() { if (!readCmdEl.hidden) readCmdEl.hidden = true; readCmdShown = []; readCmdSig = ''; readTa.removeAttribute('aria-activedescendant'); readTa.setAttribute('aria-expanded', 'false'); }
  function readCmdDesc(x) { return x.kind === 'builtin' && x.desc === '' ? (x.name === 'clear' ? T('read.cmd.clear') : x.name === 'compact' ? T('read.cmd.compact') : x.name === 'exit' ? T('read.cmd.exit') : '') : x.desc; }
  function readCmdFetch(id) {
    if (readCmdFetching === id) return;
    readCmdFetching = id;
    Promise.resolve(window.maru.readCommands(id)).then((r) => {
      readCmdFetching = '';
      const raw = r && Array.isArray(r.items) ? r.items.slice(0, 200) : [];
      const items = raw.filter((x) => x && typeof x.name === 'string' && /^[a-z0-9][a-z0-9:_-]{0,63}$/.test(x.name) && typeof x.desc === 'string' && x.desc.length <= 400 && READ_CMD_KINDS.includes(x.kind));
      readCmdCache.set(id, { at: Date.now(), items });
      renderReadInput();
    }).catch(() => { readCmdFetching = ''; readCmdCache.set(id, { at: Date.now(), items: [] }); });
  }
  function readCmdRefresh() {
    const q = readCmdQuery(); const id = readCurId;
    if (q === null || readCmdEsc || !id || id !== activeId || readEl.hidden || readSending || readLock() !== '' || modalOpen()) { readCmdHide(); return; }
    const c = readCmdCache.get(id);
    if (!c || Date.now() - c.at > 30000) readCmdFetch(id);
    if (!c) { readCmdHide(); return; }
    const list = readCmdFilter(c.items, q);
    if (!list.length) { readCmdHide(); return; }
    if (readCmdSel >= list.length || readCmdSel < 0) readCmdSel = 0;
    const sig = list.map((x) => x.name).join(',') + '|' + readCmdSel + '|' + lang;
    readCmdShown = list;
    readCmdEl.hidden = false; readTa.setAttribute('aria-expanded', 'true');
    if (sig === readCmdSig) return;
    readCmdSig = sig;
    readCmdEl.replaceChildren();
    list.forEach((x, i) => {
      const li = el('li', 'read-cmd' + (i === readCmdSel ? ' sel' : '')); li.id = 'read-cmd-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === readCmdSel));
      li.append(el('span', 'read-cmd-n', '/' + x.name), el('span', 'read-cmd-d', readCmdDesc(x)), el('span', 'read-cmd-k', T('read.cmd.' + x.kind)));
      li.addEventListener('mousedown', (ev) => { ev.preventDefault(); readCmdFill(x.name); }); // 입력창의 포커스를 지키고 채운다
      readCmdEl.append(li);
    });
    readTa.setAttribute('aria-activedescendant', 'read-cmd-' + readCmdSel);
    const s = readCmdEl.children[readCmdSel]; if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
  }
  function readCmdFill(name) { // 입력창에 "/이름 " 을 채운다. 보내지 않는다. 화면 블록 단추와 같은 보호(0.5초·눌려 있던 Enter 를 뗄 때까지 Enter 로 보내지 않음)
    if (!/^[a-z0-9][a-z0-9:_-]{0,63}$/.test(name)) return;
    const mid = readCmdTok && !readCmdTok.whole ? Lib.slashTokenFill(readTa.value, readCmdTok, name) : null; // 글 중간이면 그 조각만 바꾸고 나머지 글은 그대로 둔다
    readTa.value = mid ? mid.value : '/' + name + ' '; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readFillAt = Date.now(); readFillHeld = readEnterDown;
    readFitTa(); readTa.focus(); const n = mid ? mid.caret : readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  readInputBox.addEventListener('keydown', (e) => { // 목록 키: 입력창 위쪽(상자)에서 캡처 단계로 받아 입력창의 보내기 처리(아래)보다 먼저 돈다
    if (e.target !== readTa || readCmdEl.hidden || !readCmdShown.length) return;
    if (e.isComposing || e.keyCode === 229 || readComposing || Date.now() - readComposeEnd < 50) return; // 조합 중에는 가로채지 않는다
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = readCmdShown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (e.shiftKey) return; e.preventDefault(); e.stopImmediatePropagation(); readCmdSel = (readCmdSel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; readCmdSig = ''; readCmdRefresh(); return; }
    if (e.key === 'Tab' && !e.shiftKey) { // Enter 는 가로채지 않는다: 입력창의 보내기 처리(readSendNow)가 slashEnterAction 으로 정한다. Tab 은 고른 항목을 `/이름 ` 으로 채운다
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      const x = readCmdShown[readCmdSel]; if (x) readCmdFill(x.name);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && readCmdTok && !readCmdTok.whole) { // 글 중간: 이름을 다 쓰지 않았으면 Enter 는 보내지 않고 고른 항목을 채운다. 이름을 끝까지 썼으면 가로채지 않는다(보내기)
      const x = readCmdShown[readCmdSel];
      if (x && !readCmdShown.some((y) => y.name === readCmdTok.q)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) readCmdFill(x.name); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); readCmdEsc = true; readCmdHide(); }
  }, true);
  readTa.addEventListener('click', () => { readCmdRefresh(); }); // 커서를 옮기면 목록을 다시 맞춘다(글은 그대로이므로 input 이벤트가 없다)
  readTa.addEventListener('keyup', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') readCmdRefresh(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') readEnterDown = true; }, true); // 지금 Enter 가 눌려 있나(단추를 Enter 로 눌러 채웠는지 알기 위해)
  // `/` 로 읽기 입력창에 커서를 옮긴다. 다른 입력칸·터미널에 커서가 있으면 그 키는 원래대로 간다. 글자는 넣지 않는다.
  document.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const go = Lib.readSlashFocus({
      key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, composing: e.isComposing, repeat: e.repeat,
      inputShown: readTa.offsetParent !== null, inputDisabled: readTa.disabled, modal: modalOpen(),
      tag: a ? a.tagName : '', editable: !!(a && a.isContentEditable),
    });
    if (!go) return;
    e.preventDefault();
    readTa.focus();
  });
  document.addEventListener('keyup', (e) => { if (e.key === 'Enter') { readEnterDown = false; readFillHeld = false; readEnterDone = false; readEndedHeld = false; } }, true);
  window.addEventListener('blur', () => { readEnterDown = false; readFillHeld = false; readEnterDone = false; readEndedHeld = false; }); // 창을 떠나면 keyup 을 못 받을 수 있다
  let readEnter = { at: NaN, plain: false, repeat: false }; // 마지막 Enter keydown 의 시각·보통 Enter 여부·반복 여부(조합 중의 Enter 도 적는다)
  let readEnterDone = false; // beforeinput 길이 이번 Enter 를 이미 처리했다
  let readLbFix = ''; // beforeinput 을 취소할 수 없었을 때: 다음 input 에서 들어간 줄바꿈 한 글자를 지우고 'send' 면 보낸다
  function readEnterNote(e) {
    if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') readEnter = { at: Date.now(), plain: !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey, repeat: e.repeat === true };
    else if (!(e.keyCode === 229 && (e.key === 'Process' || e.key === 'Unidentified'))) readEnter.at = NaN; // 다른 키가 오면 지운다. 조합 키(229)는 지우지 않는다
  }
  readTa.addEventListener('keydown', (e) => {
    readEnterNote(e);
    if ((e.key === 'Tab' || e.key === 'ArrowRight') && readGhost !== '' && readTa.value === '' && readCmdEl.hidden && !e.isComposing && e.keyCode !== 229 && !readComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) { // 추천 글 채우기: 그 밖의 Tab 은 초점 이동 그대로다
      e.preventDefault();
      if (!e.repeat) readGhostFill();
      return;
    }
    if (e.key !== 'Enter' || (!e.isComposing && e.keyCode !== 229)) readLbFix = ''; // 줄바꿈을 지우려던 표시는 다음 키에서 버린다
    if (readEnterDone && e.key === 'Enter') { if (!e.shiftKey && !e.isComposing && e.keyCode !== 229) e.preventDefault(); return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) { // Cmd+Enter(다른 운영체제는 Ctrl+Enter): 지금 보내기. 조합 중이거나 길게 눌러 반복되면 보내지 않는다
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229 || readComposing || e.repeat) return;
      readSendNow({ now: true });
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return; // Shift+Enter 는 줄바꿈(기본 동작)
    if (e.isComposing || e.keyCode === 229 || readComposing) return; // 조합 중의 Enter 는 조합 확정용이라 여기서 보내지 않는다. 줄바꿈이 들어가려 하면 아래 beforeinput 이 잡는다
    if (e.repeat) { e.preventDefault(); return; } // 길게 눌러 반복되는 Enter 는 보내지 않는다
    if (readFillHeld || Date.now() - readFillAt < 500) { e.preventDefault(); return; } // 단추로 채운 직후 500ms, 그리고 채울 때 눌려 있던 Enter 를 뗄 때까지는 조용히 무시한다
    e.preventDefault();
    readEnter.at = NaN; // 이 Enter 는 여기서 보낸다: beforeinput 길이 같은 Enter 로 또 보내지 않는다
    readSendNow();
  });
  // 줄바꿈이 들어가려는 순간을 잡는다(조합이 끝난 직후의 빠른 Enter 포함). 일본어처럼 Enter 가 변환 확정만 하고 줄바꿈을 만들지 않는 입력기에서는 이 이벤트가 오지 않으므로 보내지 않는다
  readTa.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    const v = Lib.enterLineBreakVerdict({ now: Date.now(), enterAt: readEnter.at, enterPlain: readEnter.plain, enterRepeat: readEnter.repeat, fillHeld: readFillHeld, fillAt: readFillAt });
    if (v === 'newline') return;
    if (v === 'block') { if (e.cancelable) e.preventDefault(); else readLbFix = 'block'; return; }
    readEnter.at = NaN; // 같은 Enter 한 번이 보내기를 두 번 일으키지 않는다
    readEnterDone = true; // 같은 Enter 의 keydown 이 뒤따라 와도 또 보내지 않는다(keyup 에서 푼다)
    const at = readCurId;
    if (e.cancelable) { e.preventDefault(); setTimeout(() => { if (at === readCurId && at === activeId) readSendNow(); }, 0); } // 조합이 끝난 글을 읽도록 한 틱 뒤에 보낸다. 그 사이 작업 공간이 바뀌었으면 보내지 않는다
    else readLbFix = 'send';
  });
  readSendBtn.addEventListener('click', () => { readSendNow(); });
  readWaitTermBtn.addEventListener('click', () => { if (modalOpen() || !activeId || activeId !== readCurId) return; termOpenFocus(); }); // 터미널을 열고 포커스만 준다. 권한 질문에는 사용자가 터미널에서 직접 답한다(pty 에 아무것도 쓰지 않는다)
  // ---- Esc 로 진행 중인 요청 멈추기: 읽기 화면 안에 포커스가 있고 화면이 작업 중일 때만 main 에 요청한다. 판단과 쓰기는 모두 main(read:stop)이 한다 ----
  // 터미널에서 Esc 로 끊은 턴: 직전에 보낸 글을 읽기 화면 입력창에 되돌린다(입력창이 비어 있고 첨부가 없을 때만, Esc 마다 한 번. 터미널에는 쓰지 않는다)
  const readEscBackSeen = new Map(); // 작업 공간 id -> 처리한 Esc 시각
  function readBackText(id, text) { // 되돌아온 글이 답글이면 인용은 입력창 위 인용 줄로, 나머지만 입력창에(R43)
    const sp = Lib.readReplySplit(text);
    if (!sp) return text.slice(0, Lib.READ_SEND_MAX);
    readReplies.set(id, { text: sp.quote }); readReplySig = '';
    return sp.text.slice(0, Lib.READ_SEND_MAX);
  }
  function readEscBackTick() {
    const aw = activeId ? wsList.find((x) => x.id === activeId) : null;
    const eb = aw && aw.eb && typeof aw.eb === 'object' && Number.isFinite(aw.eb.at) && typeof aw.eb.text === 'string' ? aw.eb : null;
    if (!eb || readEscBackSeen.get(aw.id) === eb.at) return;
    readEscBackSeen.set(aw.id, eb.at);
    if (aw.id !== readCurId || readEl.hidden || readSending || readStopping || readTa.value !== '' || readAtts.length > 0) return;
    readTa.value = readBackText(aw.id, eb.text); readLastFill = ''; readNoteKey = 'stoprestored'; readFitTa();
    const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  async function readStopNow() {
    if (readStopping || readSending || !activeId || activeId !== readCurId || readEndedFlag()) return;
    const id = activeId; readStopping = true; renderReadInput();
    const clean = readTa.value === '' && readAtts.length === 0 && !readSending; // 읽기 입력창이 비어 있고 첨부가 없다: main 은 이 표지가 참일 때만 Ctrl+C 를 쓴다
    let res = null;
    try { res = await window.maru.readStop(id, clean); } catch (x) { res = null; }
    readStopping = false;
    if (readDevStop && res && res.ok === true) { readDevBusy = false; readDevSend = true; } // 시험 전용: 가짜 성공 뒤에는 쉬는 중으로 보인다
    const back = res && res.ok === true && typeof res.restored === 'string' ? res.restored.slice(0, Lib.READ_SEND_MAX) : '';
    if (id !== activeId) { // 요청하는 사이 작업 공간을 바꿨으면 입력창과 안내를 건드리지 않는다. 되돌아온 글은 그 작업 공간에 맡겨 둔 글이 없을 때만 맡긴다
      if (back !== '' && !readDrafts.has(id)) readDrafts.set(id, back);
      syncWs(); return;
    }
    if (res && res.ok === true) {
      if (back !== '') {
        if (id === readCurId && readTa.value === '' && readAtts.length === 0) { // 되돌아온 글은 입력창이 비어 있을 때만 채운다(보내지 않는다)
          readTa.value = readBackText(id, back); readLastFill = ''; readNoteKey = 'stoprestored'; readFitTa();
          const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
        } else readNoteKey = 'stop-kept'; // 그 사이 입력창에 글이 생겼다: 채우지 않는다. 보낸 글은 위 대화에 남아 있다
      } else readNoteKey = res.reason === 'stop-draft' ? 'stop-draft' : 'stopped';
    } else {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      readNoteKey = r === 'waiting' ? 'wait' : r === 'rate' || r === 'invalid' || r === 'not-busy' ? '' : r === 'busy-tool' ? 'stop-tool' : r === 'stop-unsure' || r === 'stop-queued' ? r : 'stop-screen'; // stop-screen 은 아무것도 쓰지 않은 경우만. 판단하지 못한 이유는 "터미널에서 Esc"로 안내한다
    }
    syncWs(); // 멈춤이 유효하다는 표시(st)를 1초 폴링을 기다리지 않고 받는다
    renderReadStatus();
  }
  readEl.addEventListener('keydown', (e) => { // 읽기 화면 안(입력창 포함)에서 Esc. 명령 목록이 열려 있으면 목록의 Esc 처리(캡처 단계)가 먼저 가져간다
    if (e.key !== 'Escape' || !e.isTrusted || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.isComposing || e.keyCode === 229 || readComposing || Date.now() - readComposeEnd < 50) return; // 조합 중의 Esc 는 입력기 몫
    if (modalOpen() || !readCurOn || readEl.hidden || !readCmdEl.hidden || e.defaultPrevented) return;
    if (readPasteOpenId !== null) { e.preventDefault(); readPasteClose(true); return; } // 붙여넣은 글 미리보기가 열려 있으면 Esc 는 닫기만 한다(작업 멈추기를 부르지 않는다)
    if (wsMenu || menuOpen || updOpen || detailOpen || repOpenId || colDrag || readDrag || wsEdit) return; // 이 Esc 로 닫을 것(메뉴·팝오버·상세·끌기·이름 입력)이 있으면 멈추기를 부르지 않는다
    if (!readDevStop && readSessSrc() === 'precompact') return; // 대화 압축 중
    if (readEndedFlag()) return; // 세션이 끝났다: 멈추기는 동작하지 않는다
    if (readAskCur()) { if (readUx() === 'busy' || readAskEl.contains(e.target)) { e.preventDefault(); readNoteKey = 'askesc'; renderReadInput(); } return; } // 질문이 떠 있는 동안 읽기 화면의 Esc 는 작업을 멈추지 않는다(터미널에서 직접 누르는 Esc 는 그대로다). 카드에서 Esc 는 아무것도 하지 않는다
    if (readUx() !== 'busy') return; // 화면 상태가 작업 중일 때만
    readStopNow();
  });
  readStopBtn.addEventListener('click', () => { // 중단 단추: Esc 와 같은 길(read:stop)만 쓴다. 보이는 조건을 누르는 순간에 다시 확인한다
    if (modalOpen() || readEl.hidden) return;
    if (!Lib.readStopBtnShow({ on: readCurOn && !!readCurId && readCurId === activeId, ux: readUx(), comp: !readDevStop && readSessSrc() === 'precompact', ask: !!readAskCur(), ended: readEndedFlag() })) return;
    try { readTa.focus(); } catch (x) { /* 무시 */ }
    readStopNow();
  });
  function initRead(init) {
    if (colsStore) { try { readStore = Lib.readStoreStart(Lib.readParseStore(localStorage.getItem(Lib.READ_STORE_KEY))); } catch (x) { readStore = {}; } } // 스모크·가짜 화면(colsStore 거짓)에서는 읽지도 쓰지도 않는다
    const m = init && typeof init.uiOpen === 'string' ? init.uiOpen : '';
    if (m === 'read' || m === 'readmermaid' || m === 'readmermaidbig' || m === 'readrail' || m === 'readwait' ||m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurf' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx' || m === 'readempty' || m === 'readcmd' || m === 'readatt' || m === 'readghost' || m === 'readlive' || m === 'readlivedone' || m === 'readbusy' || m === 'readstop' || m === 'readended' || m === 'readfill' || m === 'readhold' || m === 'readpaste' || m === 'readpasteopen' || m === 'readdrop' || m === 'readask' || m === 'readasked' || m === 'readmenu' || m === 'readsurvey') readDevDefault = { on: true, w: Lib.READ_TERM_DEFAULT, rail: m !== 'readhold' && m !== 'read' && m !== 'readmermaid' && m !== 'readmermaidbig' && m !== 'readask'&& m !== 'readasked' && m !== 'readsurf' && m !== 'readsurftop' && m !== 'readsurfwx' && m !== 'readsurfpx' && m !== 'readsurfste' && m !== 'readsurfsteopen' && m !== 'readfill' && m !== 'readpaste' && m !== 'readpasteopen' && m !== 'readdrop' }; // 시험 전용: 저장값이 없는 작업 공간은 켜진 채로
    else if (!colsStore) readDevDefault = { on: false, w: Lib.READ_TERM_DEFAULT, rail: false }; // 스모크·다른 가짜 화면은 새 기본값(읽기 화면 켜짐)을 따르지 않고 예전 화면 그대로 둔다
    readDevWait = m === 'readwait'; readDevLive = m === 'readlive'; readDevBusy = m === 'readbusy' || m === 'readstop'; readDevStop = m === 'readstop'; readDevMmBig = m === 'readmermaidbig'; readDevSend = m === 'read' || m === 'readmermaid' || m === 'readmermaidbig' || m === 'readrail' || m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurf' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx' || m === 'readempty' || m === 'readcmd' || m === 'readatt' || m === 'readghost' || m === 'readfill' || m === 'readpaste' || m === 'readpasteopen' || m === 'readdrop' || m === 'readask' || m === 'readasked'; readDevAsk = m === 'readask'; readDevMenu = m === 'readmenu'; readDevPerm = m === 'readperm' || m === 'readpermpart'; readDevPermPart = m === 'readpermpart'; readDevSurvey = m === 'readsurvey'; readDevDropShow = m === 'readdrop'; if (readDevDropShow) setReadDrop(false); readDevFill = m === 'readfill'; readDevHold = m === 'readhold'; readDevPaste = m === 'readpaste' || m === 'readpasteopen'; readDevPasteOpen = m === 'readpasteopen'; readDevGhost = m === 'readghost'; readDevCmd = m === 'readcmd'; readDevAtt = m === 'readatt'; readDevSteOpen = m === 'readsurfsteopen'; readDevTop = m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx';
    applyReadLayout();
  }

  // ---- 작업 공간 목록 ----
  let wsSeq = 0; let wsKey = null; const shownWsNotes = new Set();
  const stateKey = (s) => (['busy', 'idle', 'waiting', 'exited', 'pending', 'unavailable', 'unknown', 'turnEnded'].includes(s) ? s : 'none');
  let wsCollapsedIds = []; // 접어 둔 부모 작업 공간의 고정 id(main 이 화면 상태 파일에 저장)
  async function syncWs() {
    const my = ++wsSeq;
    let r = null;
    try { r = await window.maru.getWorkspaces(); } catch (x) { r = null; }
    if (!r || !Array.isArray(r.list) || my !== wsSeq) return; // 더 새 요청이 있으면 버린다
    const prev = activeId;
    const ids = new Set(r.list.map((w) => w.id));
    for (const w of r.list) { // 앱을 다시 켜며 이어 열었거나(또는 새로 시작한) 탭: 활성이 됐을 때 한 번만 알린다(백그라운드 탭은 처음 보일 때)
      if (!['resumed', 'moved', 'old', 'other', 'failed'].includes(w.note) || w.id !== r.active || shownWsNotes.has(w.id + w.note)) continue;
      shownWsNotes.add(w.id + w.note);
      if (w.prev === true && w.note !== 'resumed') { // 옛 세션을 되돌릴 수 있다: 명시적 단추(main 이 다시 검증한다)
        const box = $('quest-note');
        openNote(box, [el('span', '', T('ws.note.' + w.note)), document.createTextNode(' · '), noteButton(T('ws.note.openPrev'), async () => {
          let res = null; try { res = await window.maru.resumePrevious(w.id); } catch (x) { res = null; }
          if (res && res.ok) box.replaceChildren();
          else if (!res || res.reason !== 'cancel') openNote(box, [el('span', '', T(Lib.openNoticeKey(res && res.reason)))], 6000);
        })], 15000);
      } else flashNote(T('ws.note.' + w.note));
    }
    const fresh = [];
    for (const w of r.list) if (!terms.has(w.id)) { const e = createTerm(w.id); fresh.push(e); if (w.bp) e.term.write('\x1b[?2004h'); } // 화면 복구로 다시 붙을 때 붙여넣기 모드를 되살린다
    for (const e of [...terms.values()]) if (!ids.has(e.id)) disposeTerm(e);
    wsList = r.list; activeId = ids.has(r.active) ? r.active : null;
    readNotify(); // 새로 생긴 작업 공간(활성이 아니어도)의 읽기 화면 켜짐을 main 에 알린다
    if (activeId !== readCurId) applyReadLayout(); // renderWs 가 일찍 끝나는 경로(조합 중·끄는 중)에서도 입력창의 글을 맡기고 새 작업 공간의 글로 바꾼다
    wsCollapsedIds = Array.isArray(r.collapsed) ? r.collapsed.filter((x) => typeof x === 'string') : [];
    syncConsent(r.consent);
    renderWs(); sbParentGone();
    if (activeId !== prev || fresh.some((e) => e.id === activeId)) { closeDetail(false); showActive(true); } // 상세가 터미널을 가린 채로는 xterm 을 열지 않는다(숨은 컨테이너에서 open 금지)
    ensureStarted(terms.get(activeId));
    readHoldTick();
    readEscBackTick();
    for (const w of r.list) if (w.auto === true && w.id !== activeId) ensureStarted(terms.get(w.id)); // 마루가 연 하위 세션은 보이지 않아도 시작한다(Enter 없이 맡긴 일이 시작되도록)
  }
  const fmtClock = (t) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  function childNoteText(n) {
    if (!n) return '';
    if (n.kind === 'opened') return T('child.note.opened', { title: String(n.title || '') });
    if (n.kind === 'paste') return T('child.note.paste', { title: String(n.title || '') });
    if (n.kind === 'cancel') return T('child.note.cancel');
    if (n.kind === 'auto') { // 확인 없이 열었다: 폴더와 적용한 팀(또는 팀을 못 찾아 팀 없이 열었다는 말)
      const tail = typeof n.team === 'string' && n.team ? T('child.note.auto.team', { team: n.team })
        : typeof n.missing === 'string' && n.missing ? T(n.why === 'nowrapper' ? 'child.note.auto.nowrapper' : 'child.note.auto.missing', { slug: n.missing }) : '';
      return T('child.note.auto', { title: String(n.title || ''), dir: String(n.dir || '') }) + tail + (n.first === true ? T('child.note.auto.first') : ''); // 처음 한 번은 설정에서 끄거나 목록에서 뺄 수 있다는 안내를 덧붙인다
    }
    if (n.kind === 'subskip') return T('child.note.subskip', { title: String(n.title || '') });
    if (n.kind === 'prefill') return T('child.note.prefill');
    if (n.kind === 'held') return T('child.note.held', { title: String(n.title || '') });
    return T('child.note.refused', { reason: T(Lib.childReasonKey(n.reason), { n: Lib.CHILD_MAX }) });
  }

  // ---- 작업 공간 이름 변경(인라인 편집) ----
  // wsEdit: 편집 중인 행 하나. input = 지금 그려진 입력칸, busy = 목록을 다시 그리는 중(blur 를 확정으로 치지 않는다), composing = 한글 조합 중
  let wsEdit = null;
  function makeWsInput(w, restore) {
    const inp = el('input', 'ws-edit'); inp.type = 'text'; inp.maxLength = Lib.WS_TITLE_MAX; inp.spellcheck = false; inp.autocomplete = 'off';
    inp.setAttribute('aria-label', T('ws.rename.aria'));
    inp.value = restore ? restore.value : w.title;
    wsEdit.composing = false;
    for (const ev of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'contextmenu']) inp.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); });
    inp.addEventListener('compositionstart', () => { if (wsEdit && wsEdit.input === inp) wsEdit.composing = true; });
    inp.addEventListener('compositionend', () => { if (wsEdit && wsEdit.input === inp) wsEdit.composing = false; });
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation(); // 페이지의 전역 키 처리로 새지 않게(앱 메뉴의 ⌘ 단축키는 그대로 동작한다)
      if (e.isComposing || e.keyCode === 229) return; // 조합 중의 Enter·Esc 는 입력기 몫
      if (e.key === 'Enter') { e.preventDefault(); endWsEdit(true, true); }
      else if (e.key === 'Escape') { e.preventDefault(); endWsEdit(false, true); }
    });
    inp.addEventListener('keyup', (e) => e.stopPropagation());
    inp.addEventListener('blur', () => {
      if (!(wsEdit && wsEdit.input === inp && !wsEdit.busy && inp.isConnected)) return;
      if (!wsPtrDown) { endWsEdit(true, false); return; }
      // 다른 곳을 눌러서 포커스를 잃었다: 지금 목록을 다시 그리면 눌린 단추가 사라져 그 클릭이 없어진다. 클릭이 끝난 뒤에 확정한다
      const ed = wsEdit; document.addEventListener('mouseup', () => setTimeout(() => { if (wsEdit === ed) endWsEdit(true, false); }, 0), { once: true, capture: true });
    });
    return inp;
  }
  let wsPtrDown = false; // 마우스 단추가 눌려 있는 동안(입력칸의 blur 가 클릭 도중에 온 것인지 가린다)
  document.addEventListener('mousedown', () => { wsPtrDown = true; }, true);
  document.addEventListener('mouseup', () => { wsPtrDown = false; }, true);
  window.addEventListener('blur', () => { wsPtrDown = false; });
  function startWsEdit(id) {
    const w = wsList.find((n) => n.id === id);
    if (!w || modalOpen() || wsEdit) return;
    closeWsMenu(false);
    wsEdit = { id, orig: w.title, input: null, busy: false, composing: false, ending: false };
    wsKey = null; renderWs();
    if (wsEdit && wsEdit.input) { wsEdit.input.focus(); wsEdit.input.select(); }
  }
  // 확정(commit) 또는 취소. refocus: 키보드로 끝냈을 때 그 행의 버튼으로 포커스를 돌려 준다(바깥을 눌러 끝났으면 건드리지 않는다)
  async function endWsEdit(commit, refocus) {
    const ed = wsEdit;
    if (!ed || ed.ending) return;
    ed.ending = true;
    const value = ed.input ? ed.input.value : ed.orig;
    wsEdit = null; wsKey = null; renderWs();
    const focusRow = () => { const r = [...$('workspaces').children].find((n) => n.dataset.id === ed.id); const t = r && r.querySelector('.ws-main'); if (t) t.focus(); else focusTerm(); };
    if (refocus) focusRow();
    if (commit && value !== ed.orig) {
      let res = null; try { res = await window.maru.renameWorkspace(ed.id, value); } catch (x) { res = null; }
      if (!res || !res.ok) flashNote(T(res && res.reason === 'title' ? 'ws.rename.err' : 'ws.rename.fail'));
    }
    wsKey = null; await syncWs();
  }
  // ---- 작업 공간 우클릭 메뉴(앱 안 DOM 메뉴): 이름 변경 / 제거 ----
  let wsMenu = null; // { id, el, x, y }
  function closeWsMenu(refocus) {
    if (!wsMenu) return;
    const m = wsMenu; wsMenu = null;
    m.el.remove();
    if (refocus) { // 열기 전에 포커스가 있던 곳으로(터미널에서 우클릭했으면 터미널로). 그 요소가 다시 그려져 사라졌으면 그 행으로
      if (m.prev && m.prev.isConnected && m.prev !== document.body) { m.prev.focus(); return; }
      const r = [...$('workspaces').children].find((n) => n.dataset.id === m.id); const t = r && r.querySelector('.ws-main'); if (t) t.focus(); else focusTerm();
    }
  }
  function openWsMenu(id, x, y) {
    const w = wsList.find((n) => n.id === id);
    if (!w || modalOpen() || (wsEdit && wsEdit.id === id)) return;
    closeWsMenu(false); closeMenu(false); closeUpdate(false); closeReports(false);
    const prev = document.activeElement;
    const menu = el('div', 'pop menu ws-menu'); menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', T('ws.menu.aria', { title: w.title }));
    const mk = (cls, label, fn) => { const b = el('button', 'mi', label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.dataset.k = cls; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
    menu.append(
      mk('rename', T('ws.menu.rename'), () => startWsEdit(id)),
      mk('reveal', T('ws.reveal'), () => { closeWsMenu(true); wsRevealNow(id); }),
      ...(w.trusted === true ? [mk('forget', T('ws.menu.forget'), async () => { // 이 폴더는 마루가 요청해도 다시 확인 창을 띄운다(폴더는 main 이 그 작업 공간에서 구한다)
        closeWsMenu(false);
        try { await window.maru.forgetChildDir(id); } catch (e) { /* 다음 갱신에서 반영 */ }
        await syncWs();
      })] : []),
      mk('remove', T('ws.menu.remove'), async () => {
        closeWsMenu(false);
        let r = null; try { r = await window.maru.closeWorkspace(id); } catch (e) { r = null; }
        await syncWs();
        if (!r || !r.ok) { const row = [...$('workspaces').children].find((n) => n.dataset.id === id); const t = row && row.querySelector('.ws-main'); if (t) t.focus(); } // 취소했으면 원래 행으로
      }),
    );
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll('[role=menuitem]')]; const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') { e.preventDefault(); closeWsMenu(true); }
    });
    document.body.append(menu);
    const r = menu.getBoundingClientRect(); const M = 8;
    menu.style.left = Math.max(M, Math.min(x, window.innerWidth - r.width - M)) + 'px';
    menu.style.top = Math.max(M, Math.min(y, window.innerHeight - r.height - M)) + 'px';
    wsMenu = { id, el: menu, prev };
    menu.querySelector('[role=menuitem]').focus();
  }
  document.addEventListener('mousedown', (e) => { if (wsMenu && !wsMenu.el.contains(e.target)) closeWsMenu(false); }, true);
  document.addEventListener('scroll', (e) => { const t = e.target; if (wsMenu && (t === document || (t && t.contains && t.contains($('workspaces'))))) closeWsMenu(false); }, true); // 목록이 움직일 때만 닫는다(터미널 출력의 스크롤에는 반응하지 않는다)
  window.addEventListener('resize', () => closeWsMenu(false));
  window.addEventListener('blur', () => closeWsMenu(true));
  // 키보드로 메뉴 열기: 행의 버튼에 포커스가 있을 때 ContextMenu 키 또는 Shift+F10(버튼 자리 기준으로 띄운다)
  $('workspaces').addEventListener('keydown', (e) => {
    if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey))) return;
    const row = e.target && e.target.closest ? e.target.closest('.ws') : null;
    if (!row || e.target.classList.contains('ws-edit')) return;
    e.preventDefault();
    const b = row.querySelector('.ws-main').getBoundingClientRect();
    openWsMenu(row.dataset.id, b.left + 24, b.bottom - 4);
  });
  // 시험 전용(MARU_APP_UI=wsmenu|wsrename): 둘째 행의 메뉴를 열거나 이름 편집을 연 채로 둔다(화면 확인용)
  function openWsDev(mode) {
    if (mode === 'wsdrag') { const mark = () => { const rs = $('workspaces').children; if (rs[1]) rs[1].classList.add('grip-on'); const t = rs[3] || rs[rs.length - 1]; if (t && t !== rs[1]) t.classList.add('drop-before'); }; mark(); new MutationObserver(mark).observe($('workspaces'), { childList: true }); return; } // 시험 전용: 둘째 행에 끌기 손잡이, 넷째 행 위에 놓을 자리 선(목록을 다시 그려도 유지)
    const row = $('workspaces').children[1]; if (!row) return;
    if (mode === 'wsmenu') { const b = row.getBoundingClientRect(); openWsMenu(row.dataset.id, b.left + 40, b.top + 30); } else startWsEdit(row.dataset.id);
  }
  // ---- 작업 공간 순서 바꾸기: 끌어 놓기 + ⌥↑/⌥↓. 같은 형제 묶음(최상위끼리·한 부모의 자식끼리)만. 검증은 main(L.reorderWs). 프로젝트 끌기·파일 놓기와는 자체 타입·상태로 분리 ----
  const WS_DRAG_TYPE = 'application/x-maru-ws'; let wsDrag = null; let wsDragPend = false; // wsDrag: { id, group }. 끄는 동안은 renderWs 를 미룬다(DOM 을 바꾸면 dragend 가 오지 않을 수 있다)
  const wsBox = $('workspaces');
  const wsGroupOf = (id) => { const w = wsList.find((x) => x.id === id); const d = Lib.hierarchyOrder(wsList).find((x) => x.id === id); return w && d && d.depth === 1 ? w.parentId : ''; }; // hierarchyOrder 와 같은 규칙의 형제 묶음 키(최상위는 '')
  const wsSibs = (g) => Lib.hierarchyOrder(wsList).filter((x) => (x.depth === 1 ? x.parentId : '') === g).map((x) => x.id);
  const wsItems = () => wsList.map((x) => ({ id: x.id, parentId: x.parentId }));
  const clearWsDrop = () => { for (const n of wsBox.querySelectorAll('.drop-before, .drop-after')) n.classList.remove('drop-before', 'drop-after'); };
  function wsDropInfo(e) {
    if (!wsDrag || !e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], WS_DRAG_TYPE) < 0) return null;
    const row = e.target && e.target.closest ? e.target.closest('.ws') : null;
    if (!row || !wsBox.contains(row) || row.dataset.id === wsDrag.id || row.dataset.group !== wsDrag.group) return null; // 다른 묶음(다른 부모의 자식·최상위↔자식)은 받지 않는다
    const r = row.getBoundingClientRect(); const after = e.clientY >= r.top + r.height / 2;
    let beforeId = row.dataset.id; let mark = row;
    if (after) {
      const sibs = wsSibs(wsDrag.group).filter((x) => x !== wsDrag.id); const i = sibs.indexOf(row.dataset.id);
      beforeId = i >= 0 && i + 1 < sibs.length ? sibs[i + 1] : null;
      if (wsDrag.group === '') { let n = row.nextElementSibling; while (n && n.dataset.group === row.dataset.id) { mark = n; n = n.nextElementSibling; } } // 부모의 자식 줄 아래에 선을 긋는다
    }
    if (!Lib.reorderWs(wsItems(), wsDrag.id, beforeId)) return null; // 제자리이면 받지 않는다
    return { el: mark, after, beforeId };
  }
  function endWsDrag() {
    wsDrag = null; clearWsDrop();
    for (const n of wsBox.querySelectorAll('.dragging')) n.classList.remove('dragging');
    if (wsDragPend) { wsDragPend = false; renderWs(); }
  }
  async function doWsReorder(id, beforeId) {
    let res = null; try { res = await window.maru.reorderWorkspace(id, beforeId); } catch (x) { res = null; }
    await syncWs();
    if (!res || !res.ok) { flashNote(T('ws.err.move')); return false; }
    const sibs = wsSibs(wsGroupOf(id)); const w = wsList.find((x) => x.id === id);
    flashNote(T('ws.moved', { title: w ? w.title : id, pos: sibs.indexOf(id) + 1, total: sibs.length }));
    return true;
  }
  wsBox.addEventListener('dragstart', (e) => {
    const row = e.target && e.target.closest ? e.target.closest('.ws') : null;
    if (!row || !wsBox.contains(row) || !e.dataTransfer || wsEdit || row.getAttribute('draggable') !== 'true') { if (row && e.dataTransfer && e.target === row) e.preventDefault(); return; }
    closeWsMenu(false);
    wsDrag = { id: row.dataset.id, group: row.dataset.group };
    e.dataTransfer.setData(WS_DRAG_TYPE, wsDrag.id); e.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });
  wsBox.addEventListener('dragover', (e) => {
    const d = wsDropInfo(e); clearWsDrop();
    if (!d) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    d.el.classList.add(d.after ? 'drop-after' : 'drop-before');
  });
  wsBox.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !wsBox.contains(e.relatedTarget)) clearWsDrop(); });
  wsBox.addEventListener('drop', (e) => {
    const d = wsDropInfo(e); clearWsDrop();
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const id = wsDrag.id;
    doWsReorder(id, d.beforeId).then(() => { if (wsDrag && wsDrag.id === id) endWsDrag(); }); // 그사이 새로 시작한 끌기는 건드리지 않는다
  });
  document.addEventListener('dragend', () => { wsPtrDown = false; if (wsDrag) endWsDrag(); }); // 끌기가 끝나면 mouseup 이 오지 않는다
  // 키보드 대안: 행의 버튼에서 ⌥↑/⌥↓ 로 같은 묶음 안에서 한 칸 이동(전역 ⌘⇧↑/↓ 와 겹치지 않게 ⌘·Ctrl·Shift 가 없을 때만)
  wsBox.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    const row = e.target && e.target.closest ? e.target.closest('.ws') : null;
    if (!row || !e.target.classList.contains('ws-main') || wsEdit) return;
    e.preventDefault();
    const id = row.dataset.id; const ids = wsSibs(row.dataset.group); const i = ids.indexOf(id); if (i < 0) return;
    const up = e.key === 'ArrowUp';
    if (up ? i === 0 : i === ids.length - 1) return;
    const before = up ? ids[i - 1] : (ids[i + 2] === undefined ? null : ids[i + 2]);
    doWsReorder(id, before).then(() => { const r = [...wsBox.children].find((n) => n.dataset.id === id); const b = r && r.querySelector('.ws-main'); if (b) b.focus(); });
  });
  function renderWs() {
    if (wsDrag) { wsDragPend = true; return; } // 끄는 동안은 다시 그리지 않는다(끝난 뒤 endWsDrag 가 그린다)
    if (wsEdit && !wsList.some((w) => w.id === wsEdit.id)) wsEdit = null; // 편집하던 작업 공간이 사라졌다
    const key = JSON.stringify([wsList, activeId, lang, wsCollapsedIds, wsEdit ? wsEdit.id : null, new Date().getDate()]); // 날짜가 바뀌면 시각 표지(어제·M/D)를 다시 그린다
    if (key === wsKey) return;
    if (wsEdit && wsEdit.composing) return; // 한글 조합 중에는 입력칸을 바꿔 끼우지 않는다(조합이 끊긴다). wsKey 를 갱신하지 않았으니 다음 주기에 다시 그린다
    wsKey = key;
    const box = $('workspaces');
    const f = document.activeElement;
    const fr = f && box.contains(f) ? f.closest('.ws') : null;
    const refocus = fr && !(wsEdit && f === wsEdit.input) ? { id: fr.dataset.id, x: f.classList.contains('ws-x'), c: f.classList.contains('ws-chev'), b: f.classList.contains('ws-badge'), s: f.classList.contains('ws-sub') } : null;
    if (wsMenu && !wsList.some((w) => w.id === wsMenu.id)) closeWsMenu(false); // 메뉴는 행에 붙어 있지 않으므로 목록을 다시 그려도 열어 둔다(상태가 바뀔 때마다 닫히면 고를 수 없다). 그 작업 공간이 사라졌을 때만 닫는다
    let edit = null; // 편집 중인 입력칸의 값·선택 범위는 다시 그리기 전에 붙잡아 둔다
    if (wsEdit && wsEdit.input) { edit = { value: wsEdit.input.value, s: wsEdit.input.selectionStart, e: wsEdit.input.selectionEnd, d: wsEdit.input.selectionDirection, focus: document.activeElement === wsEdit.input }; wsEdit.busy = true; }
    box.replaceChildren(); // (크롬은 포커스 있는 요소를 떼어낼 때 blur 를 보낸다: busy 동안은 확정하지 않는다)
    const nums = numberMap();
    const kidCount = new Map(); for (const w of wsList) if (w.parentId) kidCount.set(w.parentId, (kidCount.get(w.parentId) || 0) + 1);
    const titleOf = new Map(wsList.map((w) => [w.id, w.title]));
    const grp = new Map(Lib.hierarchyOrder(wsList).map((x) => [x.id, x.depth === 1 ? x.parentId : '']));
    const lastOf = new Map(); for (const w of wsList) if (w.parentId) lastOf.set(w.parentId, w.id);
    for (const w of wsList) {
      const kid = !!w.parentId && titleOf.has(w.parentId);
      if (kid && wsCollapsedIds.includes(w.parentId) && w.id !== activeId) continue; // 접힌 부모의 하위 세션은 숨긴다(활성이면 보인다)
      const on = w.id === activeId; const ux = w.ux || w.state; const k = stateKey(ux);
      const row = el('div', 'ws' + (on ? ' active' : '') + (w.sub === true ? ' hassub' : '') + (kid ? ' kid' + (lastOf.get(w.parentId) === w.id ? ' last' : '') : '') + (w.flash ? ' flash' : '') + (w.unread ? ' unread' : '')); row.dataset.id = w.id; row.setAttribute('role', 'listitem');
      row.dataset.group = grp.get(w.id) || ''; // 형제 묶음(최상위 '' / 부모 id)
      if (!wsEdit) { row.draggable = true; const gr = el('span', 'ws-grip', '⋮⋮'); gr.setAttribute('aria-hidden', 'true'); row.append(gr); } // 끌 수 있다는 표시(마우스를 올리면 보인다). 이름을 바꾸는 중에는 끌 수 없다
      const kids = kidCount.get(w.id) || 0; const closedKids = kids > 0 && wsCollapsedIds.includes(w.id);
      if (kids > 0) {
        const ch = el('button', 'ws-chev', closedKids ? '▸' : '▾'); ch.type = 'button'; ch.setAttribute('aria-expanded', String(!closedKids));
        ch.setAttribute('aria-label', T(closedKids ? 'ws.expand.aria' : 'ws.collapse.aria', { title: w.title })); ch.title = ch.getAttribute('aria-label');
        ch.addEventListener('click', async () => { try { await window.maru.setWsCollapsed(w.id, !closedKids); } catch (x) { /* 무시 */ } syncWs(); });
        row.append(ch);
      }
      const editing = !!wsEdit && wsEdit.id === w.id;
      const main = el(editing ? 'div' : 'button', 'ws-main' + (editing ? ' editing' : '')); if (!editing) main.type = 'button'; // 편집 중에는 단추가 아니다(입력칸 안의 클릭·스페이스가 작업 공간 전환으로 새지 않는다)
      if (on && !editing) main.setAttribute('aria-current', 'true');
      if (!editing) main.setAttribute('aria-label', T('ws.row.aria', { title: w.title, path: w.path, state: T('agent.' + k) }) + (w.unread ? ' · ' + T('ws.unread.aria') : '') + (w.team && w.team.name ? ' · ' + T('ws.team.aria', { name: w.team.name }) : ''));
      const c = el('span', 'col'); const num = nums.get('workspace:' + w.id);
      const l1 = el('span', 'l1'); const nm = el('span', 'nm');
      if (editing) { const inp = makeWsInput(w, edit); nm.append(inp); wsEdit.input = inp; } else nm.append(el('span', 'n', w.title));
      l1.append(nm); 
      const tl = Lib.wsTimeLabel(kid && Number.isFinite(w.reportAt) ? w.reportAt / 1000 : Number.isFinite(w.lastAt) ? w.lastAt / 1000 : NaN, Date.now()); // 1줄 오른쪽 시각: 하위 세션은 보고 시각, 그 밖은 마지막 기록의 시각
      if (tl) l1.append(el('span', 'wt', tl.kind === 'yesterday' ? T('ws.yesterday') : tl.text));
      const l2 = el('span', 'l2');
      if (w.rc === 'on') { const rt = el('span', 'ws-rc', T('rc.tag')); rt.setAttribute('aria-label', T('rc.tag.aria')); l2.append(rt); } // 원격 켜짐 표시: 둘째 줄 맨 앞(상태 글자·안 읽은 점·하위 단추·× 자리와 겹치지 않는다)
      const comp = w.comp === true; // 대화 압축 중이면 상태 글자 자리에 「압축 중」을 보이고 마지막 말을 숨긴다
      l2.append(comp ? el('span', 'st comp', T('ws.comp')) : el('span', 'st ' + k, T('agent.' + k)));
      const pvOk = !comp && !['waiting', 'exited', 'unavailable'].includes(k) && w.preview && (w.preview.role === 'user' || w.preview.role === 'assistant') && typeof w.preview.text === 'string' && w.preview.text !== '';
      if (pvOk) l2.classList.add('haspv');
      if (pvOk && w.preview.role === 'user') l2.append(el('span', 'pv pvy', '· ' + T('ws.you')));
      if (pvOk) l2.append(el('span', 'pv', (w.preview.role === 'user' ? '' : '· ') + Array.from(w.preview.text).slice(0, Lib.TALK_PREVIEW_MAX).join(''))); // 외부에서 온 글: textContent 로만(el 의 text 인자)
      else l2.append(el('span', 's', '· ' + w.path)); // 마지막 말이 없거나 숨기는 상태: 폴더 경로
      if (num) (pvOk ? l1 : l2).append(kbdHint(num));
      c.append(l1, l2);
      const extra = [];
      if (w.noask === true) { const na = el('span', 'chip noask', T('ws.noask')); na.title = T('ws.noask.tip'); extra.push(na); } // 확인 없이 열린 작업 공간: 사용자가 한 번 선택할 때까지 남는다
      if (w.project) extra.push(el('span', 'chip', w.project)); // 프로젝트 이름표는 둘째 줄에(제목이 잘리지 않게)
      if (w.team && typeof w.team.name === 'string' && w.team.name) { const tg = el('span', 'chip team', w.team.name); tg.title = T('ws.team.aria', { name: w.team.name }); extra.push(tg); } // 이 하위 세션은 그 팀의 총괄로 돌아간다
      if (w.loc) extra.push(el('span', 'loc', T('ws.loc', { name: w.loc }))); // 훅이 알려 준 현재 위치(다를 때만)
      if (Array.isArray(w.subs) && w.subs.length) extra.push(el('span', 'subs', T('ws.sub', { names: w.subs.join(', ') })));
      if (extra.length) { const l3 = el('span', 'l3'); l3.append(...extra); c.append(l3); }
      const cn = childNoteText(w.cnote);
      if (cn) { const nt = el('span', 'l3 cnote', cn); nt.setAttribute('role', 'status'); c.append(nt); }
      if (num && !editing) main.setAttribute('aria-keyshortcuts', 'Meta+' + num);
      const dw = el('span', 'dw'); const dg = el('span', 'dog'); dg.setAttribute('aria-hidden', 'true');
      const dsv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); dsv.setAttribute('viewBox', '0 0 24 24'); dsv.setAttribute('focusable', 'false');
      const dus = document.createElementNS('http://www.w3.org/2000/svg', 'use'); dus.setAttribute('href', '#dog-' + Lib.dogBreed(w)); dg.dataset.breed = Lib.dogBreed(w);
      dsv.append(dus); dg.append(dsv); dw.append(dg);
      const sb = el('span', 'sb ' + k); sb.setAttribute('aria-hidden', 'true'); dw.append(sb);
      main.append(dw, c);
      if (!editing) {
        main.title = w.path + (ux === 'unknown' ? ' — ' + T('agent.unknown.sub') : '');
        main.addEventListener('click', async () => { closeDetail(true); try { await window.maru.activateWorkspace(w.id); } catch (x) { /* 무시 */ } syncWs(); });
      }
      row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (!(wsEdit && wsEdit.id === w.id)) openWsMenu(w.id, ev.clientX, ev.clientY); });
      row.append(main);
      if (w.reports > 0) {
        const bd = el('button', 'ws-badge', T('ws.reports', { n: w.reports })); bd.type = 'button'; bd.setAttribute('aria-haspopup', 'dialog'); bd.dataset.id = w.id;
        bd.setAttribute('aria-label', T('ws.reports.aria', { n: w.reports }));
        bd.addEventListener('click', (ev) => { ev.stopPropagation(); if (repOpenId === w.id) closeReports(true); else openReports(w.id, bd); });
        row.append(bd);
      }
      if (w.sub === true) { // 이 마루 작업 공간 아래에 하위 세션을 직접 연다(위 + 는 그대로 새 작업 공간)
        const sb = el('button', 'ws-sub', T('sub.open.btn')); sb.type = 'button'; sb.setAttribute('aria-label', T('sub.open.aria')); sb.title = T('sub.open.aria'); sb.setAttribute('aria-haspopup', 'dialog');
        sb.addEventListener('click', (ev) => { ev.stopPropagation(); openSub(w.id, false); });
        row.append(sb);
      }
      const x = el('button', 'ws-x', '×'); x.type = 'button'; x.setAttribute('aria-label', T('ws.close.aria', { title: w.title }));
      x.addEventListener('click', async () => { try { await window.maru.closeWorkspace(w.id); } catch (e) { /* 무시 */ } syncWs(); });
      row.append(x); box.append(row);
    }
    if (refocus) {
      const r = [...box.children].find((n) => n.dataset.id === refocus.id);
      const t = r && r.querySelector(refocus.x ? '.ws-x' : refocus.s ? '.ws-sub' : refocus.c ? '.ws-chev' : refocus.b ? '.ws-badge' : '.ws-main');
      if (t) t.focus();
    }
    if (wsEdit) { // 새 입력칸에 포커스·선택 범위를 되돌린다. 입력칸이 없으면(행이 숨겨짐) 편집을 접는다
      if (wsEdit.input && wsEdit.input.isConnected) {
        if (edit && edit.focus) { wsEdit.input.focus(); try { wsEdit.input.setSelectionRange(edit.s, edit.e, edit.d || 'none'); } catch (x) { /* 무시 */ } }
        wsEdit.busy = false;
      } else wsEdit = null;
    }
    $('ws-add').disabled = wsList.length >= Lib.WS_MAX;
    $('term-empty').hidden = wsList.length > 0 || detailOpen;
    const a = wsList.find((w) => w.id === activeId);
    $('term-name').textContent = a ? a.title : T('app.title');
    $('term-cwd').textContent = a ? a.path : '';
    renderBusy(a ? a.state : 'none', a ? a.bg : 0, a ? a.ux : null, a ? Lib.dogBreed(a) : 'golden');
    renderRc();
    if (repOpenId) repRefresh();
    if (projHintWs !== wsList.length) renderProjects(projView); // 작업 공간 수가 바뀌면 프로젝트 줄의 번호도 바뀐다
  }
  // ---- 하위 세션 보고 팝오버(읽기 전용): 읽음 표시도, 터미널에 쓰는 것도 하지 않는다. 내용은 textContent 로만 ----
  let repOpenId = null; let repAnchor = null; let repCount = -1;
  function closeReports(refocus) {
    const pop = $('rep-pop'); const id = repOpenId; repOpenId = null; repCount = -1; pop.hidden = true; pop.replaceChildren();
    document.removeEventListener('mousedown', repOutside, true);
    if (refocus && id) { const b = [...document.querySelectorAll('.ws-badge')].find((n) => n.dataset.id === id); if (b) b.focus(); }
  }
  function repOutside(ev) { const pop = $('rep-pop'); if (!pop.contains(ev.target) && !(ev.target.closest && ev.target.closest('.ws-badge'))) closeReports(false); }
  function paintReports(items) {
    const pop = $('rep-pop'); pop.replaceChildren(); pop.setAttribute('aria-label', T('rep.title'));
    const head = el('div', 'rep-head'); head.append(el('h3', 'pop-title', T('rep.title')));
    const x = el('button', 'btn ghost rep-x', T('common.close')); x.type = 'button'; x.addEventListener('click', () => closeReports(true)); head.append(x);
    pop.append(head);
    const list = el('div', 'rep-list');
    if (!items.length) list.append(el('div', 'hint', T('rep.empty')));
    for (const it of items) {
      const row = el('div', 'rep-item');
      const meta = el('div', 'rep-meta');
      meta.append(el('span', 'rep-t', fmtClock(it.at)), el('b', '', it.known === false || !it.title ? T('rep.unknown') : it.title));
      if (it.project) meta.append(el('span', 'chip', it.project));
      if (it.bg > 0) meta.append(el('span', 'hint', T('rep.bg', { n: it.bg })));
      row.append(meta, el('div', 'rep-text' + (it.text ? '' : ' rep-none'), it.text ? String(it.text).slice(0, 2000) : T('rep.empty.text')));
      list.append(row);
    }
    pop.append(list, el('div', 'hint rep-hint', T('rep.hint')));
    return x;
  }
  async function openReports(id, anchor) {
    let r = null; try { r = await window.maru.getReports(id); } catch (x) { r = null; }
    const items = r && Array.isArray(r.items) ? r.items.filter((it) => it && typeof it.text === 'string' && Number.isFinite(it.at)).slice(0, 50) : [];
    const pop = $('rep-pop'); const was = repOpenId;
    repOpenId = id; repAnchor = anchor; repCount = items.length;
    const x = paintReports(items); pop.hidden = false;
    const ar = anchor.getBoundingClientRect(); const pw = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(ar.right + 8, window.innerWidth - pw - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(ar.top, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    if (!was) { document.addEventListener('mousedown', repOutside, true); x.focus(); }
  }
  async function repRefresh() { // 열려 있는 동안 보고 수가 바뀌면 다시 읽는다
    const w = wsList.find((n) => n.id === repOpenId);
    if (!w || !(w.reports > 0)) { closeReports(false); return; }
    if (w.reports !== repCount) { const b = [...document.querySelectorAll('.ws-badge')].find((n) => n.dataset.id === w.id); if (b) openReports(w.id, b); }
  }
  document.addEventListener('keydown', (e) => { if (repOpenId && e.key === 'Escape' && !modalOpen()) { e.preventDefault(); closeReports(true); } });
  // ---- 하위 세션 동의 창: main 이 상태를 가진다(토큰은 한 번만 유효). 폴더·제목·맡길 내용 전체를 textContent 로만 보여 준다 ----
  let consentTok = null;
  let consentAnswering = null; // 답을 main 에 보냈고 아직 돌아오지 않은 토큰
  function syncConsent(v) {
    const dlg = $('dlg-consent');
    if (!v || typeof v.token !== 'string' || typeof v.folder !== 'string' || typeof v.brief !== 'string') { if (consentTok) { consentTok = null; closeModal(dlg); } return; }
    if (consentTok === v.token || consentAnswering === v.token) return; // 방금 답한 토큰은 IPC 가 돌아올 때까지 다시 열지 않는다(main 이 팀 목록을 다시 읽는 사이 ws:changed 가 와도)
    consentTok = v.token;
    $('cs-title').textContent = T('consent.title');
    $('cs-folder-k').textContent = T('consent.folder'); $('cs-folder').textContent = v.folder;
    $('cs-what-k').textContent = T('consent.what'); $('cs-what').textContent = (typeof v.project === 'string' && v.project ? v.project + ' · ' : '') + String(v.title || '');
    $('cs-brief-k').textContent = T('consent.brief'); $('cs-brief').textContent = v.brief; // 자르지 않는다(검증이 이미 4000자로 제한했고 전달하는 것과 같은 문자열)
    $('cs-go').textContent = T(v.paste === true ? 'consent.paste' : 'consent.go');
    $('cs-cancel').textContent = T('consent.cancel'); $('cs-ok').textContent = T('consent.open');
    paintTeams(v);
    $('cs-count').textContent = T('consent.count', { n: Number.isInteger(v.chars) ? v.chars : [...v.brief].length, m: Number.isInteger(v.lines) ? v.lines : v.brief.split('\n').length });
    const box = $('cs-brief'); box.scrollTop = 0;
    $('cs-ok').disabled = false; $('cs-scroll').textContent = ''; // 맡길 내용을 끝까지 내리지 않아도 열 수 있다(사용자 요청). 처음 포커스가 취소라 Enter 로는 열리지 않는다
    const atEnd = () => box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const sync = () => { $('cs-scroll').textContent = atEnd() ? '' : T('consent.scroll'); }; // 아래에 내용이 더 있다는 안내만 보인다(단추는 잠그지 않는다)
    box.onscroll = sync;
    openModal(dlg, $('cs-cancel'), { closable: () => true, close: () => answerConsent('cancel') }); // 처음 포커스는 취소(실수로 Enter 를 눌러도 열리지 않는다)
    sync(); // 모달이 보인 뒤에 크기를 잰다
  }
  // 맡을 팀: "팀 없이" + main 이 보낸 설치된 스쿼드(이름은 textContent 로만). 고른 값은 승인과 함께 보내고 main 이 설치된 목록과 다시 대조한다
  let consentSquad = null;
  function paintTeams(v) {
    const box = $('cs-teams'); const row = $('cs-team'); box.replaceChildren();
    const teams = Array.isArray(v.squads) ? v.squads.filter((q) => q && typeof q.slug === 'string' && SQUAD_SLUG.test(q.slug) && typeof q.name === 'string') : [];
    consentSquad = typeof v.squad === 'string' && teams.some((q) => q.slug === v.squad) ? v.squad : null;
    const none = teams.length === 0;
    const asked = typeof v.squadAsked === 'string' && SQUAD_SLUG.test(v.squadAsked);
    // 고를 팀이 없는 경우의 안내는 "다시 골라 주세요" 가 아니라 팀 없이 열린다는 것을 말한다(래퍼를 못 쓰는 환경이면 그 이유로)
    const note = none && v.paste === true && asked ? T('consent.team.nowrapper')
      : none && v.squadChanged === true ? T('consent.team.gone')
      : v.squadMissing === true && asked ? T('consent.team.missing', { slug: v.squadAsked })
      : v.squadChanged === true ? T('consent.team.changed') : '';
    $('cs-team-note').textContent = note;
    row.hidden = none && !note; // 고를 팀이 없어도 안내(요청한 팀이 없다·목록이 바뀌었다)가 있으면 줄은 보인다: 팀 없이 열린다는 것을 알려야 한다
    for (const id of ['cs-team-k', 'cs-teams', 'cs-team-hint']) $(id).hidden = none; // 목록 없이 안내만 보일 때는 제목·목록·설명을 숨긴다
    if (none) { consentSquad = null; return; }
    $('cs-team-k').textContent = T('consent.team'); $('cs-team-hint').textContent = T('consent.team.hint');
    const opts = [{ slug: null, name: T('consent.team.none'), personal: false }, ...teams];
    for (const q of opts) {
      const lab = el('label', 'cs-opt' + (q.slug === consentSquad ? ' on' : ''));
      const r = el('input'); r.type = 'radio'; r.name = 'cs-team'; r.checked = q.slug === consentSquad;
      r.addEventListener('change', () => { consentSquad = q.slug; for (const n of box.children) n.classList.toggle('on', n === lab); });
      lab.append(r, el('span', 'nm', q.name));
      if (q.personal) lab.append(el('span', 'tag', T('squad.personal')));
      if (q.slug !== null && q.slug === v.squad) lab.append(el('span', 'tag sug', T('consent.team.suggested')));
      box.append(lab);
    }
  }
  async function answerConsent(ans) {
    const tok = consentTok; if (!tok) return;
    const sq = ans === 'open' ? consentSquad : null;
    consentTok = null; consentAnswering = tok; closeModal($('dlg-consent'));
    try { await window.maru.answerChildConsent(tok, ans, sq); } catch (x) { /* main 이 만료시킨다 */ }
    consentAnswering = null; // 돌아온 뒤에야 같은 토큰의 창(팀 목록이 바뀌어 다시 고르게 하는 경우)이 다시 열릴 수 있다
    syncWs();
  }
  $('cs-ok').addEventListener('click', () => { if (!$('cs-ok').disabled) answerConsent('open'); });
  $('cs-cancel').addEventListener('click', () => answerConsent('cancel'));
  // ---- 하위 세션 직접 열기: 폴더는 main 의 선택창으로만(렌더러는 표시용 문자열과 한 번 쓰는 토큰만 받는다). 열기는 토큰·제목·내용·팀·알림 여부만 보낸다 ----
  const SB_MAX = 4000;
  const SB_MAC = /Mac/i.test(String(navigator.platform || navigator.userAgent || '')); // 열기 단축키: 맥은 ⌘Enter, 그 밖은 Ctrl+Enter
  let sbParent = null; let sbToken = null; let sbSquad = null; let sbBusy = false;
  function sbCount() { $('sb-count').textContent = T('sub.count', { n: [...$('sb-brief').value].length, m: SB_MAX }); }
  function sbPaintTeams(prep) { // 맡을 팀: 동의 창과 같은 모양(`팀 없이` + 설치된 팀). 적용할 수 없으면 줄을 숨기고 이유만 알린다
    const box = $('sb-teams'); box.replaceChildren(); sbSquad = null;
    const teams = Array.isArray(prep.squads) ? prep.squads.filter((q) => q && typeof q.slug === 'string' && SQUAD_SLUG.test(q.slug) && typeof q.name === 'string') : [];
    const none = teams.length === 0; const note = none && prep.noWrapper === true ? T('sub.noteam') : '';
    $('sb-team-note').textContent = note; $('sb-team').hidden = none && !note;
    for (const id of ['sb-team-k', 'sb-teams', 'sb-team-hint']) $(id).hidden = none;
    if (none) return;
    $('sb-team-k').textContent = T('consent.team'); $('sb-team-hint').textContent = T('consent.team.hint');
    for (const q of [{ slug: null, name: T('consent.team.none'), personal: false }, ...teams]) {
      const lab = el('label', 'cs-opt' + (q.slug === null ? ' on' : ''));
      const r = el('input'); r.type = 'radio'; r.name = 'sb-team'; r.checked = q.slug === null;
      r.addEventListener('change', () => { sbSquad = q.slug; for (const n of box.children) n.classList.toggle('on', n === lab); });
      lab.append(r, el('span', 'nm', q.name));
      if (q.personal) lab.append(el('span', 'tag', T('squad.personal')));
      box.append(lab);
    }
  }
  function sbSetFolder(display) { // display: main 이 만든 표시용 문자열(홈은 ~). 경로로 쓰지 않는다
    sbToken = display ? sbToken : null;
    $('sb-path').textContent = display || '';
    const base = display ? display.split('/').filter(Boolean).pop() : ''; $('sb-name').placeholder = base || '';
  }
  function closeSubDialog() { closeModal($('dlg-sub')); }
  function focusSubButton(parentId) { // 닫은 뒤(목록을 다시 그린 뒤) 그 부모 줄의 하위 세션 버튼으로, 줄이 없으면 터미널로
    if (modalOpen()) return;
    const row = [...$('workspaces').children].find((n) => n.dataset && n.dataset.id === parentId); const b = row && row.querySelector('.ws-sub');
    if (b) b.focus(); else focusTerm();
  }
  function sbParentGone() { // 대화상자가 열린 사이 부모 작업 공간이 사라지면 닫는다
    if (!sbParent || $('dlg-sub').hidden || sbBusy) return;
    if (!wsList.some((w) => w.id === sbParent)) { closeSubDialog(); sbParent = null; sbToken = null; focusTerm(); }
  }
  function sbError(reason) {
    const known = ['invalid', 'title', 'brief', 'dir', 'maru', 'expired', 'parent', 'children-max', 'ws-max', 'rate', 'budget', 'start', 'squad', 'busy'];
    $('sb-err').textContent = T('sub.err.' + (known.includes(reason) ? reason : 'fail'), { n: Lib.CHILD_MAX });
  }
  async function openSub(parentId, auto) {
    if (modalOpen() || sbBusy || typeof parentId !== 'string') return;
    let prep = null; try { prep = await window.maru.subPrepare(parentId); } catch (x) { prep = null; }
    if (!prep || !prep.ok || modalOpen()) { if (!prep || !prep.ok) flashNote(T('sub.err.parent')); return; }
    sbParent = parentId; sbToken = null; sbBusy = false;
    $('sb-title').textContent = T('sub.title'); $('sb-under').textContent = T('sub.under', { title: String(prep.title || '') });
    $('sb-folder-k').textContent = T('sub.folder'); $('sb-pick').textContent = T('sub.folder.pick'); $('sb-folder-hint').textContent = T('sub.folder.hint');
    $('sb-path').dataset.empty = T('sub.folder.none');
    $('sb-name-k').textContent = T('sub.name'); $('sb-name-hint').textContent = T('sub.name.hint');
    $('sb-brief-k').textContent = T('sub.brief'); $('sb-brief-hint').textContent = T('sub.brief.hint');
    $('sb-notify-k').textContent = T('sub.notify'); $('sb-notify-hint').textContent = T('sub.notify.hint');
    $('sb-ok').textContent = T('sub.ok'); $('sb-kbd').textContent = T('sub.kbd', { key: SB_MAC ? '⌘Enter' : 'Ctrl+Enter' }); $('sb-ok').disabled = false; $('sb-pick').disabled = false;
    $('sb-name').value = ''; $('sb-brief').value = ''; $('sb-notify').checked = true; $('sb-err').textContent = '';
    sbSetFolder(''); sbCount(); sbPaintTeams(prep);
    openModal($('dlg-sub'), $('sb-pick'), { closable: () => !sbBusy });
    if (auto) pickSubFolder(); // 시험 전용(MARU_APP_UI=subnew): main 이 지어낸 폴더를 이미 고른 것으로 돌려준다
  }
  async function pickSubFolder() {
    if (sbBusy) return;
    sbBusy = true; $('sb-pick').disabled = true; $('sb-err').textContent = '';
    let r = null; try { r = await window.maru.subPickFolder(sbParent); } catch (x) { r = null; }
    sbBusy = false; $('sb-pick').disabled = false;
    if (r && r.ok && typeof r.token === 'string' && typeof r.display === 'string') { sbToken = r.token; sbSetFolder(r.display); }
    else if (!r || r.reason !== 'cancel') sbError(r && typeof r.reason === 'string' ? r.reason : 'fail');
    $('sb-pick').focus();
  }
  async function submitSub() {
    if (sbBusy) return;
    if (!sbToken) { $('sb-err').textContent = T('sub.err.nofolder'); $('sb-pick').focus(); return; }
    sbBusy = true; $('sb-ok').disabled = true; $('sb-err').textContent = '';
    let res = null;
    try { res = await window.maru.subOpen({ parent: sbParent, token: sbToken, title: $('sb-name').value, brief: $('sb-brief').value, squad: sbSquad, notify: $('sb-notify').checked }); } catch (x) { res = null; }
    sbBusy = false; $('sb-ok').disabled = false;
    if (res && res.ok) { closeSubDialog(); await syncWs(); focusSubButton(sbParent); return; }
    const reason = res && typeof res.reason === 'string' ? res.reason : 'fail';
    if (reason === 'expired' || reason === 'dir' || reason === 'maru' || reason === 'invalid') { sbToken = null; sbSetFolder(''); sbError(reason); $('sb-pick').focus(); return; } // 폴더 선택이 만료됐거나 쓸 수 없다: 다시 고르게 한다
    if (reason === 'squad') { let prep = null; try { prep = await window.maru.subPrepare(sbParent); } catch (x) { prep = null; } if (prep && prep.ok) sbPaintTeams(prep); }
    sbError(reason);
  }
  $('sb-pick').addEventListener('click', pickSubFolder);
  $('sb-ok').addEventListener('click', submitSub);
  $('sb-cancel').addEventListener('click', () => { if (!sbBusy) { const id = sbParent; closeSubDialog(); focusSubButton(id); } });
  $('sb-brief').addEventListener('input', sbCount);
  $('sb-brief').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submitSub(); } }); // Enter 는 줄바꿈, 제출은 Cmd/Ctrl+Enter(「열기」를 누른 것과 같다: 폴더를 안 골랐으면 submitSub 가 같은 오류 문구를 보인다)
  window.maru.onOpenSub((id) => { if (!modalOpen()) openSub(id, false); }); // 앱 메뉴 "하위 세션 열기…"
  // ---- 스쿼드 만들기: 글을 받아 main 에 넘기면 main 이 정리·검사해 마루 입력줄에 채운다(파일은 쓰지 않는다). Enter 는 사용자가 누른다 ----
  let snBusy = false;
  const SN_MAX = 300;
  function snCount() { const n = [...$('sn-text').value].length; $('sn-count').textContent = T('squadnew.count', { n, m: SN_MAX }); }
  function openSquadNew() {
    snBusy = false;
    $('sn-title').textContent = T('squadnew.title'); $('sn-label').textContent = T('squadnew.label'); $('sn-hint').textContent = T('squadnew.hint'); $('sn-ok').textContent = T('squadnew.ok');
    $('sn-text').value = ''; $('sn-err').textContent = ''; $('sn-ok').disabled = false; snCount();
    const chips = $('sn-chips'); chips.replaceChildren(); chips.setAttribute('aria-label', T('squadnew.ex.aria'));
    for (const k of ['squadnew.ex1', 'squadnew.ex2', 'squadnew.ex3']) {
      const c = el('button', 'sn-chip', T(k)); c.type = 'button';
      c.addEventListener('click', () => { $('sn-text').value = T(k); snCount(); $('sn-err').textContent = ''; $('sn-text').focus(); });
      chips.append(c);
    }
    openModal($('dlg-squadnew'), $('sn-text'), { closable: () => !snBusy });
  }
  async function submitSquadNew() {
    if (snBusy) return;
    const text = $('sn-text').value;
    if (![...text.trim()].length) { $('sn-err').textContent = T('squadnew.err.invalid'); $('sn-text').focus(); return; }
    snBusy = true; $('sn-ok').disabled = true; $('sn-err').textContent = '';
    let res = null; try { res = await window.maru.requestSquadCreate(text); } catch (x) { res = null; }
    snBusy = false; $('sn-ok').disabled = false;
    if (res && res.ok) { closeModal($('dlg-squadnew')); await syncWs(); focusTerm(); flashNote(T(res.held === true ? 'squadnew.note.held' : 'squadnew.note.ok')); return; } // 닫으면 모달 앞의 포커스로 돌아가므로 그 뒤에 터미널로 옮긴다
    const reason = res && typeof res.reason === 'string' ? res.reason : 'fail';
    $('sn-err').textContent = T(['invalid', 'no-maru', 'not-ready', 'agent-busy', 'busy'].includes(reason) ? 'squadnew.err.' + reason : reason === 'no-term' || reason === 'shell' ? 'squadnew.err.not-ready' : 'squadnew.err.fail');
  }
  $('squad-add').addEventListener('click', openSquadNew);
  $('sn-ok').addEventListener('click', submitSquadNew);
  $('sn-cancel').addEventListener('click', () => { if (!snBusy) closeModal($('dlg-squadnew')); });
  $('sn-text').addEventListener('input', snCount);
  $('sn-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submitSquadNew(); } }); // Enter 는 줄바꿈(어차피 공백으로 바뀐다), 제출은 Cmd/Ctrl+Enter
  async function newWs() { try { await window.maru.newWorkspace(); } catch (x) { /* 무시 */ } syncWs(); }
  $('ws-add').addEventListener('click', newWs);
  // ---- 지난 대화 창 ----
  // 줄은 main 이 준 값으로만 그린다(글은 textContent). 누르면 세션 uuid 만 보낸다. 폴더는 main 이 다시 찾는다
  let pastBusy = false;
  function pastNote(text) { $('past-note').textContent = text || ''; }
  function pastRowEl(r) {
    const li = el('li'); const b = el('button', 'past-row' + (r.chip === 'nofolder' ? ' gone' : '')); b.type = 'button';
    const ago = r.ago ? (r.ago.unit === 'now' ? T('inbox.ago.now') : T('inbox.ago.' + r.ago.unit, { n: r.ago.n })) : '';
    const r1 = el('span', 'past-r1'); r1.append(el('span', 'past-t', r.title), el('span', 'past-m', ago));
    const r2 = el('span', 'past-r2'); r2.append(el('span', 'past-m past-f', r.folder));
    if (r.chip) r2.append(el('span', 'chip past-chip', T('past.chip.' + r.chip)));
    b.append(r1, r2); b.title = r.path;
    b.setAttribute('aria-label', T('past.row.aria', { title: r.title, path: r.path }) + (ago ? ', ' + ago : '') + (r.chip ? ', ' + T('past.chip.' + r.chip) : ''));
    b.addEventListener('click', () => pastOpenRow(r.sid, b));
    li.append(b);
    return li;
  }
  let pastAll = [];
  function pastDraw() { // 검색 글이 제목에 든 줄만 그린다(대소문자 무시)
    const q = $('past-q').value.trim().toLowerCase();
    const rows = q ? pastAll.filter((r) => String(r.title).toLowerCase().includes(q)) : pastAll;
    $('past-list').replaceChildren(...rows.map(pastRowEl));
    $('past-list').hidden = rows.length === 0; $('past-empty').hidden = pastAll.length !== 0;
    pastNote(pastAll.length !== 0 && rows.length === 0 ? T('past.nomatch') : '');
  }
  async function openPast() {
    if (modalOpen()) return;
    pastAll = []; $('past-q').value = ''; $('past-q').placeholder = T('past.search'); $('past-q').hidden = true;
    pastNote(''); $('past-list').replaceChildren(); $('past-list').hidden = false; $('past-empty').hidden = true;
    openModal($('dlg-past'), $('past-close'), { closable: () => !pastBusy });
    let res = null;
    try { res = await window.maru.pastList(); } catch (x) { res = null; }
    pastAll = res && res.ok && Array.isArray(res.rows) ? res.rows : [];
    $('past-q').hidden = pastAll.length === 0;
    pastDraw();
    if (pastAll.length !== 0 && document.activeElement === $('past-close')) $('past-q').focus();
  }
  async function pastOpenRow(sid, btn) {
    if (pastBusy) return;
    pastBusy = true; pastNote('');
    let res = null;
    try { res = await window.maru.pastOpen(sid); } catch (x) { res = null; }
    pastBusy = false;
    if (res && res.ok) { closeModal($('dlg-past')); syncWs(); return; }
    if (res && res.reason === 'cancel') return;
    if (res && (res.reason === 'no-folder' || res.reason === 'no-transcript')) btn.classList.add('gone');
    pastNote(T(Lib.pastNoticeKey(res && res.reason)));
  }
  async function pastPickFolder() {
    if (pastBusy) return;
    pastBusy = true; pastNote('');
    let res = null;
    try { res = await window.maru.pastPick(); } catch (x) { res = null; }
    pastBusy = false;
    if (res && res.ok) { closeModal($('dlg-past')); await syncWs(); if (readTermFolded) readExpandTerm(); return; }
    if (res && res.reason === 'cancel') return;
    pastNote(T(Lib.pastNoticeKey(res && res.reason)));
  }
  $('ws-past').addEventListener('click', openPast);
  $('past-close').addEventListener('click', () => { if (!pastBusy) closeModal($('dlg-past')); });
  $('past-pick').addEventListener('click', pastPickFolder);
  $('past-q').addEventListener('input', pastDraw);
  window.maru.onOpenPast(() => { openPast(); });
  $('term-empty-new').addEventListener('click', newWs);
  $('workspaces').addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.defaultPrevented) return; // ⌥↑/⌥↓ 는 순서 변경이 처리한다
    const items = [...$('workspaces').querySelectorAll('.ws-main')]; const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  });
  window.maru.onWorkspacesChanged(() => syncWs());
  // ⌘W: 열린 모달·메뉴·팝오버가 있으면 그것을 닫고, 아니면 활성 작업 공간을 닫는다(확인은 main)
  window.maru.onCloseRequest(async () => {
    const act = Lib.closeRequestAction({ overlayOpen: modalOpen() || !!wsMenu || !!wsEdit || menuOpen || updOpen || detailOpen || !!repOpenId, hasActive: !!activeId });
    if (act === 'overlay') {
      if (modalOpen()) { const top = modals[modals.length - 1]; if (top.closable()) top.close(); }
      else if (wsMenu) closeWsMenu(true);
      else if (wsEdit) endWsEdit(false, true);
      else if (repOpenId) closeReports(true);
      else if (menuOpen) closeMenu(true);
      else if (updOpen) closeUpdate(true);
      else closeDetail(true);
    } else if (act === 'workspace') {
      try { await window.maru.closeWorkspace(activeId); } catch (x) { /* 무시 */ }
      syncWs();
    }
  });

  // ---- 문구 적용 ----
  // @MX:ANCHOR [ui-apply-static] data-i18n* 요소의 글을 채운다
  // @MX:SPEC docs/specs/ui-theme.md
  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = T('app.title');
    for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = T(n.dataset.i18n);
    for (const n of document.querySelectorAll('[data-i18n-aria]')) n.setAttribute('aria-label', T(n.dataset.i18nAria));
    for (const n of document.querySelectorAll('[data-i18n-title]')) n.title = T(n.dataset.i18nTitle);
    updateUserChip();
  }

  // ---- 패널 ----
  const pad = (n) => String(n).padStart(2, '0');
  function tickClock() { const d = new Date(); $('clock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtAt(at) {
    const d = new Date();
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return at.startsWith(today) ? at.slice(11, 16) : at.slice(5, 10) + ' ' + at.slice(11, 16);
  }

  // ---- 원격 제어 토글(터미널 위 막대): 상태는 main 이 정한 w.rc 를 그대로 그린다. 눌러도 main 이 문장을 보내고 확인된 증거가 올 때까지 표시가 바뀌지 않는다 ----
  const RC_STATES = ['off', 'on', 'turning-on', 'turning-off', 'unknown'];
  const RC_BTNS = [$('rc-toggle'), $('rc-toggle-read')];
  function renderRc() {
    applyReadLayout(); // 상세 화면이 열리고 닫힐 때와 활성 작업 공간이 바뀔 때마다 여기를 지나므로, 읽기 배치도 같이 맞춘다
    const a = wsList.find((w) => w.id === activeId);
    for (const b of RC_BTNS) { // 터미널 막대의 토글과 읽기 화면 머리의 토글: 같은 상태를 그리고 같은 처리를 부른다
      if (!b) continue;
      b.hidden = !a || detailOpen; // 활성 작업 공간이 없거나 상세 화면이 터미널을 가리면 숨긴다
      if (b.hidden) continue;
      const st = RC_STATES.includes(a.rc) ? a.rc : 'off';
      b.dataset.rc = st; b.setAttribute('aria-checked', String(st === 'on' || st === 'turning-on'));
      b.querySelector('.rc-label').textContent = T('rc.label.' + st);
      b.title = T('rc.title'); b.setAttribute('aria-description', T('rc.title'));
      b.disabled = a.cc !== true || a.state === 'exited'; // Claude 화면이 아니거나 끝난 세션이면 숨기지 않고 끈다
    }
  }
  const rcErrKey = (r) => 'rc.err.' + (['no-session', 'shell', 'not-ready', 'waiting', 'busy', 'unknown', 'draft', 'pending', 'inactive', 'busy-ui', 'screen', 'resolved'].includes(r) ? r : 'invalid');
  async function rcClick() {
    const b = $('rc-toggle'); if (!activeId || b.disabled) return;
    if (modalOpen() || detailOpen) { rcNote(T('rc.err.busy-ui')); return; }
    let res = null;
    try { res = await window.maru.rcToggle(activeId); } catch (x) { res = null; }
    if (res && res.reason === 'cancel') return; // 「원격 확인 중」 확인 창에서 취소했다: 안내를 띄우지 않는다
    if (res && res.reason === 'screen') { rcNote(T('rc.err.screen'), 10000); termOpenFocus(); return; } // 터미널에 질문 창이 떠 있을 수 있다: 아무것도 쓰지 않았고, 터미널을 열어 직접 확인하게 한다
    if (!res || !res.ok) rcNote(T(rcErrKey(res && res.reason)));
    else { syncWs(); termOpenFocus(); } // 성공: 읽기 화면에서 터미널이 접혀 있으면 열고 포커스를 터미널에 준다. 사용자가 곧바로 Claude 의 확인 질문을 보고 답할 수 있게 한다
  }
  window.maru.onRcFail((id) => { if (id === activeId) rcNote(T('rc.note.failed'), 12000); }); // 켜기를 요청했는데 꺼짐으로 확정됐다
  for (const b of RC_BTNS) if (b) b.addEventListener('click', rcClick);
  window.maru.onRcToggle(() => { rcClick(); }); // 앱 메뉴도 같은 처리

  // 원격 단추의 안내: 읽기 화면이 켜져 있으면 오른쪽 열이 숨으므로 읽기 입력창 아래 안내 줄(readDropNote 와 같은 자리)에 띄운다. 꺼져 있으면 note
  function rcNote(msg, ms) { if (readCurOn && !readEl.hidden) readDropNote(msg, ms); else note(msg, ms); }
  let noteTimer = null;
  function note(msg, ms) {
    const n = $('quest-note'); n.textContent = msg;
    clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.textContent = ''; }, Number.isFinite(ms) ? ms : 4000);
  }

  let lastPanels = null;
  // 스쿼드 칸: 맨 위 "기본 팀"(마루 + scout/worker/expert) 아래에 스쿼드별 묶음(총괄 + 팀원). 서브에이전트가 돌면 agent_type 으로 줄을 찾아 움직인다.
  // 목록에 없는 종류(sq-… 포함)는 기본 팀 맨 아래 임시 줄. 마루 줄은 세션이 busy 일 때. (subs·squads 는 main 이 이미 검증했지만 형식을 다시 확인한다)
  const SQUAD_SLUG = /^[a-z0-9][a-z0-9-]{0,19}$/;
  const squadUser = new Map(); // slug -> 사용자가 직접 정한 펼침(true)·접힘(false). 이 앱을 켜 둔 동안만 존중한다
  function partyRow(label, suffix, model, n, cls, multi) {
    const row = el('div', 'party-row' + (cls ? ' ' + cls : '') + (n ? ' working' : ''));
    const l = el('span', 'pl'); l.append(el('span', 'pd'), el('b', '', label));
    if (suffix) l.append(document.createTextNode(' ' + suffix));
    const r = el('span', 'pr');
    if (n) r.append(el('span', 'pw', n > 1 && multi ? T('squad.working.n', { n }) : T('squad.working')));
    if (model) r.append(el('span', 'm', model));
    row.append(l, r);
    return row;
  }
  function renderParty() {
    const p = lastPanels; const party = $('party');
    if (!p || !Array.isArray(p.party)) return;
    const squads = (Array.isArray(p.squads) ? p.squads : []).filter((q) => q && typeof q.slug === 'string' && SQUAD_SLUG.test(q.slug) && typeof q.name === 'string' && Array.isArray(q.rows));
    const { counts, extra } = Lib.matchSubs(p.subs, [...p.party.map((m) => m.name), ...squads.flatMap((q) => q.rows.map((r) => r.agent))]);
    const base = p.party.map((m) => ({ m, n: m.lead ? (lastAgent === 'busy' ? 1 : 0) : (counts.get(m.name) || 0) }));
    for (const x of extra) base.push({ m: { name: x.type, roleKey: null, model: '' }, n: x.count });
    const groups = squads.map((q) => {
      const rows = q.rows.map((r) => ({ r, n: counts.get(r.agent) || 0 }));
      const active = rows.some((x) => x.n > 0);
      return { q, rows, active, open: Lib.squadOpen(squadUser.get(q.slug), active) };
    });
    const sig = JSON.stringify([base, groups.map((g) => [g.q, g.rows.map((x) => x.n), g.active, g.open]), lang]);
    if (sig === partySig) return;
    partySig = sig;
    const f = document.activeElement; const refocus = f && party.contains(f) && f.dataset.squad ? f.dataset.squad : null;
    party.replaceChildren();
    if (groups.length) party.append(el('div', 'sq-base', T('squad.base')));
    for (const { m, n } of base) party.append(partyRow(m.name || T('app.title'), m.roleKey ? T('role.' + m.roleKey) : '', m.model, n, m.lead ? 'lead' : '', !m.lead));
    for (const g of groups) {
      const grp = el('div', 'sq-group' + (g.active ? ' active' : '')); grp.dataset.slug = g.q.slug;
      const h = el('button', 'sq-head'); h.type = 'button'; h.dataset.squad = g.q.slug;
      h.setAttribute('aria-expanded', String(g.open)); h.setAttribute('aria-controls', 'sq-body-' + g.q.slug);
      h.setAttribute('aria-label', T('squad.head.aria', { name: g.q.name, n: Math.max(0, g.rows.length - 1) }) + (g.q.personal ? ' · ' + T('squad.personal.aria') : '') + (g.active ? ' · ' + T('squad.head.active') : ''));
      h.append(el('span', 'sq-caret', g.open ? '▾' : '▸'), el('span', 'sq-name', g.q.name));
      if (g.q.personal) h.append(el('span', 'sq-tag', T('squad.personal')));
      if (g.active) h.append(el('span', 'sq-dot'));
      h.addEventListener('click', () => { squadUser.set(g.q.slug, !g.open); partySig = ''; renderParty(); });
      grp.append(h);
      if (g.open) {
        const body = el('div', 'sq-body stack gap10'); body.id = 'sq-body-' + g.q.slug;
        for (const { r, n } of g.rows) body.append(partyRow(r.lead ? T('role.squadLead') : String(r.role || ''), '', typeof r.model === 'string' ? r.model : '', n, r.lead ? 'sq-lead' : '', true));
        grp.append(body);
      }
      party.append(grp);
    }
    if (refocus) { const t = [...party.querySelectorAll('.sq-head')].find((x) => x.dataset.squad === refocus); if (t) t.focus(); }
  }
  let partySig = '';
  // ---- 할 일 완료/안 함: 카드(또는 상세 줄) 옆의 별도 단추 두 개. 본문 클릭(프롬프트 채우기)과 겹치지 않는다 ----
  function todoActs(title, fn) {
    const acts = el('span', 'todo-acts');
    for (const kind of ['done', 'skip']) {
      const b = el('button', 'todo-act ' + kind, kind === 'done' ? '✓' : '×'); b.type = 'button'; b.dataset.act = kind;
      b.title = T('todo.' + kind); b.setAttribute('aria-label', T('todo.' + kind + '.aria', { title }));
      b.addEventListener('click', () => fn(kind));
      acts.append(b);
    }
    return acts;
  }
  // ---- 할 일 -> 원래 세션으로 이동해 입력줄에 채우기(출처가 있는 항목). 렌더러는 항목의 정체(index + shown)만 보낸다 ----
  const srcHint = (h) => { const days = Math.max(0, Math.floor((Date.now() / 1000 - h.at) / 86400)); return days < 1 ? T('todo.src.today', { folder: h.folder }) : T('todo.src.days', { folder: h.folder, n: days }); };
  const validSrcHint = (h) => !!h && typeof h.folder === 'string' && h.folder.length > 0 && h.folder.length <= 80 && Number.isFinite(h.at);
  let openingTodo = false;
  function openNote(box, nodes, ms) {
    clearTimeout(noteTimer); clearTimeout(projNoteTimer);
    box.replaceChildren(...nodes);
    noteTimer = setTimeout(() => { if (box.isConnected) box.replaceChildren(); }, ms);
  }
  function noteButton(label, fn) { const b = el('button', 'note-undo', label); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function showOpenResult(box, res, idx, shown, isDetail) {
    if (res && !res.ok && res.reason === 'cancel') { box.replaceChildren(); return; } // 사용자가 확인 창에서 취소: 아무 일도 없다
    if (!res || !res.ok) { openNote(box, [el('span', '', T(Lib.openNoticeKey(res && res.reason)))], 6000); return; }
    const nodes = [];
    if (res.mode === 'choose') { // 오래된 세션: 어디에도 채우지 않고 사용자가 고른 곳에만 채운다
      nodes.push(el('span', '', T('todo.open.too-old')), document.createTextNode(' '));
      nodes.push(noteButton(T('todo.open.choose.new'), () => openTodoSession(idx, shown, box, false, 'new')), document.createTextNode(' · '));
      nodes.push(noteButton(T('todo.open.choose.orig'), () => openTodoSession(idx, shown, box, false, 'original')));
      openNote(box, nodes, 30000); return;
    }
    if (res.held === true) { // 읽기 화면: 터미널에 쓰지 않고 입력창 위에 띄웠다. 돌아온 이유(fallback)가 있으면 그 안내도 같이 보인다
      if (typeof res.fallback === 'string') nodes.push(el('span', '', T(Lib.openNoticeKey(res.fallback))), document.createTextNode(' '));
      nodes.push(el('span', '', typeof res.heldTitle === 'string' && res.heldTitle ? T('todo.open.held.ws', { title: res.heldTitle }) : T('todo.open.held')));
    } else if (res.filled === false) {
      if (res.reason === 'agent-busy') nodes.push(el('span', '', T('todo.open.agent-busy')));
      else if (typeof res.token === 'string') {
        const clip = [...String(res.text || '')].slice(0, 120).join('');
        nodes.push(el('span', '', T(res.reason === 'inactive' ? 'todo.open.inactive' : 'todo.open.timeout', { text: clip })), document.createTextNode(' '));
        nodes.push(noteButton(T('todo.open.retry'), async () => {
          let r = null; try { r = await window.maru.retryTodoFill(res.token); } catch (x) { r = null; }
          if (r && r.ok && r.filled && r.held === true) { openNote(box, [el('span', '', T('todo.open.held'))], 6000); focusTerm(); return; }
          if (r && r.ok && r.filled) { box.replaceChildren(); focusTerm(); return; }
          openNote(box, [el('span', '', r && r.ok && r.reason === 'agent-busy' ? T('todo.open.agent-busy') : T(Lib.fillNoticeKey(r && r.reason)))], 6000);
        }));
      } else nodes.push(el('span', '', T(Lib.openNoticeKey(res.reason))));
    } else if (typeof res.fallback === 'string') nodes.push(el('span', '', T(Lib.openNoticeKey(res.fallback))));
    openNote(box, nodes, nodes.length > 1 ? 12000 : 6000);
  }
  async function openTodoSession(idx, shown, box, isDetail, choice) {
    if (openingTodo) return;
    openingTodo = true;
    openNote(box, [el('span', '', T('todo.open.working'))], 25000);
    let res = null;
    try { res = await window.maru.openTodo(idx, shown, choice || null); } catch (x) { res = null; } finally { openingTodo = false; }
    const target = isDetail && res && res.ok ? $('quest-note') : box; // 상세 화면은 닫고 터미널로 돌아가므로 안내는 메인 패널에
    if (isDetail && res && res.ok) { box.replaceChildren(); closeDetail(false); }
    showOpenResult(target, res, idx, shown, false);
    focusTerm();
  }
  const markTimers = new Map(); // 상자별 타이머(두 상자가 하나를 나눠 쓰면 먼저 뜬 쪽의 되돌리기 안내가 남는다)
  const todoErr = (res) => T(res && res.reason === 'unsupported' ? 'todo.err.unsupported' : res && res.reason === 'save' ? 'todo.err.save' : 'todo.err.stale');
  function clearMarkNote(box) {
    clearTimeout(markTimers.get(box)); markTimers.delete(box);
    const had = box.contains(document.activeElement);
    box.replaceChildren();
    if (had) focusTerm();
  }
  // 표시 직후의 한 줄 안내 "완료로 표시했습니다 · 되돌리기"(6초). 되돌리기는 main 이 방금 쓴 그 줄만 파일에서 뺀다
  function markNote(box, kind, id) {
    for (const b of [...markTimers.keys()]) if (b !== box) clearMarkNote(b); // 다른 상자의 안내는 먼저 거둔다
    clearTimeout(markTimers.get(box)); clearTimeout(noteTimer); clearTimeout(projNoteTimer);
    const undo = el('button', 'note-undo', T('todo.undo')); undo.type = 'button';
    undo.addEventListener('click', async () => {
      let res = null; try { res = await window.maru.undoTodoMark(id); } catch (x) { res = null; }
      clearMarkNote(box);
      if (!res || !res.ok) box.textContent = T('todo.err.undo');
      await poll();
    });
    box.replaceChildren(el('span', '', T('todo.marked.' + kind) + ' · '), undo);
    markTimers.set(box, setTimeout(() => clearMarkNote(box), 6000));
  }
  async function markTodo(idx, shown, kind, box, isDetail) {
    let res = null; try { res = await window.maru.markTodo(idx, shown, kind); } catch (x) { res = null; }
    if (!res || !res.ok) { clearMarkNote(box); clearTimeout(noteTimer); box.textContent = todoErr(res); if (!isDetail) noteTimer = setTimeout(() => { box.textContent = ''; }, 4000); await poll(); return; }
    await poll(); // 즉시 목록에서 사라진다
    markNote(box, kind, res.id);
  }
  function renderStatic(p) {
    lastPanels = p;
    if (p.inbox) memUpdCheck(p.inbox.notifications);
    $('root-missing').hidden = !p.rootMissing || su.open;
    $('lv').textContent = 'LV ' + p.level.level;
    $('growth-left').textContent = T('growth.left', { n: p.level.memories });
    $('growth-right').textContent = T('growth.right', { n: p.level.toNext });
    $('bar').style.width = Math.round(p.level.ratio * 100) + '%';
    $('batt').textContent = p.battery ? T('batt', { p: p.battery.percent }) : T('batt.none');
    $('disk').textContent = p.disk ? T('disk', { gb: p.disk.freeGB }) : T('disk.none');
    const cta = Lib.updCtaView(!$('upgrade-btn').hidden, p.updateAvailable === true, updOpen && updAnchor === 'top');
    $('upgrade-btn').hidden = !cta.show;
    if (cta.announce) $('upd-live').textContent = T('upd.cta.live');
    $('upd-dot').hidden = !updNotice;
    $('user-chip').setAttribute('aria-label', T(updNotice ? 'user.chip.aria.notice' : 'user.chip.aria'));

    renderParty();

    // 일정(opt-in, 읽기 전용): 오늘 → 내일
    const cg = $('cal-group'); cg.replaceChildren();
    const evs = Array.isArray(p.calendar) ? p.calendar : [];
    cg.hidden = !evs.length;
    if (evs.length) {
      cg.append(el('div', 'tag-head', T('cal.title')));
      let divided = false;
      for (const ev of evs) {
        if (ev.day === 'tomorrow' && !divided) { divided = true; cg.append(el('div', 'cal-div', T('cal.tomorrow'))); }
        const r = el('div', 'cal-ev');
        r.append(el('span', 'cal-t', ev.allDay ? T('cal.allday') : ev.time), el('span', 'cal-n', ev.title));
        cg.append(r);
      }
    }

    const q = $('quests');
    const qf = document.activeElement; const fr = qf && q.contains(qf) ? qf.closest('.todo-row') : null; const refocusTodo = fr ? Number(fr.dataset.i) : null; const refocusKey = fr ? fr.dataset.k : null; const refocusAct = fr && qf.dataset.act ? qf.dataset.act : null;
    q.replaceChildren();
    // @MX:ANCHOR [todo-panel-render] 할 일 패널을 그린다
    // @MX:SPEC docs/specs/todos.md
    if (!p.todos.length) q.append(el('div', 'empty', T('todo.empty')));
    let prevTag = null;
    p.todos.forEach((it, i) => {
      if (it.tag !== prevTag) { prevTag = it.tag; q.append(el('div', 'tag-head', it.tag === '추천' ? T('todo.tag.suggest') : it.tag)); }
      const canFill = !!it.prompt;
      const rowEl = el('div', 'todo-row'); rowEl.dataset.i = String(i); rowEl.dataset.k = Lib.todoKey(it);
      const b = el(canFill ? 'button' : 'div', 'todo todo-main' + (canFill ? '' : ' manual'));
      if (canFill) b.type = 'button';
      const hasSrc = canFill && validSrcHint(it.src);
      const body = el('span', 'body'); body.append(el('span', 't', it.title));
      if (canFill) { const pe = el('span', 'p', it.prompt); pe.title = it.prompt; body.append(pe); }
      if (hasSrc) { const se = el('span', 'p src', srcHint(it.src)); se.title = T('todo.src.aria', { folder: it.src.folder }); body.append(se); } // 어디로 가는지(폴더·며칠 전)
      const imp = el('span', 'imp');
      if (Lib.todoStarred(it.importance)) { imp.textContent = '★'; imp.title = T('todo.imp'); imp.setAttribute('aria-label', imp.title); }
      b.append(imp, body);
      if (!canFill) b.append(el('span', 'own', T('todo.own')));
      if (canFill) b.addEventListener('click', async () => {
        closeDetail(false); // 상세가 열려 있으면 터미널로 돌아간 뒤 채운다
        if (hasSrc) { await openTodoSession(i, Lib.todoKey(it), $('quest-note'), false, null); return; } // 출처 세션이 있으면 그리로(없거나 열 수 없으면 main 이 지금처럼 마루 세션에 채운다)
        let res = null;
        try { res = await window.maru.fillQuest(activeId || '', i, Lib.todoKey(it)); } catch (e) { /* 무시 */ }
        if (!res || !res.ok) note(T(Lib.fillNoticeKey(res && res.reason)));
        focusTerm();
      });
      rowEl.append(b);
      if (Lib.todoMarkable(it)) rowEl.append(todoActs(it.title, (kind) => markTodo(i, Lib.todoKey(it), kind, $('quest-note'), false)));
      q.append(rowEl);
    });
    if (refocusTodo !== null) { // 눌러서 사라진 항목이면 그 자리에 온 다음 항목의 본문(없으면 첫 단추)에 포커스를 둔다(연달아 Enter 로 다음 항목이 표시되지 않게)
      const rows = [...q.querySelectorAll('.todo-row')];
      const r = rows.find((x) => Number(x.dataset.i) === refocusTodo) || rows[rows.length - 1];
      const same = r && r.dataset.k === refocusKey; // 같은 항목이 그대로면 누르던 단추에, 아니면(눌러서 사라짐) 다음 항목의 본문에
      const t = r && ((same && refocusAct && r.querySelector('[data-act="' + refocusAct + '"]')) || (same && r.querySelector('button.todo-main')) || r.querySelector('button.todo-main') || r.querySelector('.todo-act'));
      if (t) t.focus();
    }

    renderProjects(p.projects);
    if (detailOpen && detailMode === 'project') fetchDetail(false);
    renderInbox(p.inbox);
    if (detailOpen && detailMode === 'inbox') refreshInboxDetail();
    if (detailOpen && detailMode === 'day') fetchDay(false);
    refreshCal();

    const sk = $('skills'); sk.replaceChildren();
    for (const n of p.skills) sk.append(el('span', 'chip', n));
    $('skills-count').textContent = T('skills.count', { n: p.skills.length, p: p.pendingSkillProposals });
  }

  // ---- 알림과 승인함 ----
  // 제안의 이름·설명·본문과 로그 문구는 믿지 않는다: 전부 textContent 로만 넣는다. 항목은 {kind, slug} 로만 가리키고 main 이 다시 대조한다.
  let notifsOpen = false; let notifSeenBase = ''; let inboxNoteTimer = null; let inboxBusy = false;
  let inboxDet = null; let inboxDetSeq = 0; let inboxReloading = false;
  function inboxNote(msg, ms) {
    const n = $('inbox-note'); n.textContent = msg;
    clearTimeout(inboxNoteTimer); inboxNoteTimer = setTimeout(() => { n.textContent = ''; }, ms || 6000);
  }
  function agoText(at) {
    const r = Lib.relativeAgo(at);
    if (!r) return fmtAt(at);
    return r.unit === 'now' ? T('inbox.ago.now') : T('inbox.ago.' + r.unit, { n: r.n });
  }
  function setNotifsOpen(on) {
    notifsOpen = on;
    if (on && lastPanels) { notifSeenBase = lastPanels.inbox.notifications.filter((e) => e.fresh).map((e) => e.at).sort()[0] || ''; markSeenNow(); }
    if (lastPanels) renderInbox(lastPanels.inbox);
  }
  let seenSent = '';
  async function markSeenNow() {
    const p = lastPanels && lastPanels.inbox; if (!p || !p.unseen) return;
    const newest = p.notifications.reduce((m, e) => (e.at > m ? e.at : m), '');
    if (newest === seenSent) return; seenSent = newest;
    let ok = false;
    try { const r = await window.maru.inboxMarkSeen(); ok = !!(r && r.ok); } catch (x) { ok = false; }
    if (!ok) { seenSent = ''; inboxNote(T('inbox.err.save')); } // 저장하지 못했으면 다음에 다시 시도한다
    poll();
  }
  $('inbox-toggle').addEventListener('click', () => setNotifsOpen(!notifsOpen));
  const inboxStateKey = (st) => 'inbox.state.' + (['ok', 'risk', 'invalid', 'unknown'].includes(st) ? st : 'unknown');
  function approvalRow(a) {
    const row = el('div', 'apv'); row.dataset.kind = a.kind; row.dataset.slug = a.slug;
    const top = el('div', 'apv-top'); top.append(el('span', 'apv-kind', T('inbox.kind.' + (a.kind === 'squad' ? 'squad' : 'skill'))), el('span', 'apv-name', a.name));
    row.append(top);
    if (a.description) row.append(el('div', 'apv-desc', a.description));
    const meta = el('div', 'apv-meta');
    if (a.kind === 'squad') {
      meta.append(el('span', '', T('inbox.members', { n: a.members })));
      const cls = a.state === 'risk' ? 'risk' : a.state === 'ok' ? '' : 'bad';
      meta.append(el('span', cls, T(inboxStateKey(a.state))));
      if (a.builtin) meta.append(el('span', 'risk', T('inbox.builtin')));
    } else if (a.name !== a.slug) meta.append(el('span', '', a.slug));
    row.append(meta);
    const acts = el('div', 'apv-acts');
    const btn = (k, cls, fn, disabled) => {
      const b = el('button', 'btn' + (cls ? ' ' + cls : ''), T('inbox.act.' + k)); b.type = 'button'; b.dataset.act = k; b.disabled = !!disabled;
      b.setAttribute('aria-label', T('inbox.act.aria', { act: T('inbox.act.' + k), name: a.name })); b.addEventListener('click', fn); acts.append(b);
    };
    btn('view', '', () => openInboxDetail(a.kind, a.slug));
    // 위험 신호·내장 이름 충돌이 있으면 설치 버튼을 주된 색으로 두지 않는다
    if (a.kind === 'squad') btn('install', a.state === 'risk' || a.builtin ? '' : 'primary', () => inboxInstall(a.slug, a.digest), a.state === 'invalid' || a.state === 'unknown' || !a.digest);
    else btn('request', 'primary', () => inboxRequestSkill(a.slug), a.invalid);
    btn('reject', 'ghost', () => inboxReject(a.kind, a.slug));
    row.append(acts);
    return row;
  }
  function renderInbox(ib) {
    if (!ib) return;
    const total = ib.approvals.length + ib.unseen; // 머리말 배지: 승인 대기 + 새 알림(승인 대기 개수는 아래 구역 제목에 따로)
    const bd = $('inbox-badge'); bd.hidden = total === 0; bd.textContent = String(total); bd.setAttribute('aria-label', T('inbox.badge.aria', { n: total }));
    $('inbox-appr-count').textContent = ib.approvals.length ? String(ib.approvals.length) : '';
    const box = $('inbox-approvals');
    const focused = document.activeElement && box.contains(document.activeElement) ? [document.activeElement.closest('.apv').dataset.kind + ':' + document.activeElement.closest('.apv').dataset.slug, document.activeElement.dataset.act] : null;
    box.replaceChildren();
    if (!ib.approvals.length) box.append(el('div', 'empty', T('inbox.approvals.empty')));
    for (const a of ib.approvals) box.append(approvalRow(a));
    if (focused) { const r = [...box.querySelectorAll('.apv')].find((x) => x.dataset.kind + ':' + x.dataset.slug === focused[0]); const b = r && r.querySelector('[data-act="' + focused[1] + '"]:not(:disabled)'); if (b) b.focus(); }
    const tg = $('inbox-toggle'); tg.setAttribute('aria-expanded', String(notifsOpen));
    $('inbox-toggle-t').textContent = T('inbox.sec.notifs');
    $('inbox-toggle-n').textContent = ib.unseen ? T('inbox.new.n', { n: ib.unseen }) : (ib.notifications.length ? String(ib.notifications.length) : '');
    tg.setAttribute('aria-label', T('inbox.notifs.toggle.aria', { n: ib.notifications.length, state: T(notifsOpen ? 'inbox.notifs.open' : 'inbox.notifs.closed') }) + (ib.unseen ? ', ' + T('inbox.new.n', { n: ib.unseen }) : ''));
    const nb = $('inbox-notifs'); nb.hidden = !notifsOpen; nb.replaceChildren();
    if (!notifsOpen) return;
    if (!ib.notifications.length) nb.append(el('div', 'empty', T('inbox.notifs.empty')));
    for (const e of ib.notifications) {
      const fresh = e.fresh || (notifSeenBase && e.at >= notifSeenBase); // 펼친 직후에는 방금 새것이던 줄을 표시해 둔다(접으면 사라진다)
      const row = el('div', 'brief' + (fresh ? ' fresh' : ''));
      const dot = el('span', 'dot' + (fresh ? '' : ' off')); dot.setAttribute('aria-hidden', 'true');
      const at = el('span', 'at', agoText(e.at)); at.title = e.at;
      row.append(dot, at, el('span', '', T('ev.' + e.code, { n: e.n })));
      if (fresh) row.setAttribute('aria-label', T('inbox.new') + ': ' + at.textContent + ' ' + T('ev.' + e.code, { n: e.n }));
      nb.append(row);
    }
    if (ib.unseen) markSeenNow(); // 펼쳐 둔 동안 새로 온 알림도 본 것으로
  }
  // 결과 문구: 사유 -> 안내(문장은 i18n 에서만, 제안에서 온 문자열은 textContent 로 한 줄)
  function inboxResultText(res, slug) {
    const r = res && res.reason;
    if (r === 'risky') return T('inbox.err.risky', { cmd: 'maru squad install data/squad-proposals/' + slug + ' --ack-warnings' }) + (res.risks && res.risks.length ? '  ' + res.risks.join(' / ') : '');
    if (r === 'rejected') return T('inbox.err.rejected', { detail: res.detail || '' });
    if (r === 'check-failed') return T('inbox.err.check');
    if (r === 'install-failed') return T('inbox.err.install');
    if (['exists', 'changed', 'builtin', 'trash', 'save', 'busy', 'not-maru'].includes(r)) return T('inbox.err.' + r);
    if (['stale', 'no-prompt', 'unsafe-start', 'not-ready', 'no-term', 'inactive', 'shell'].includes(r)) return T(Lib.fillNoticeKey(r));
    return T('inbox.err.invalid');
  }
  async function inboxRun(fn, okText, slug) {
    if (inboxBusy) return; inboxBusy = true;
    let res = null; try { res = await fn(); } catch (x) { res = null; }
    inboxBusy = false;
    const note = detailOpen && detailMode === 'inbox' ? $('id-note') : $('inbox-note');
    let msg = '';
    if (res && res.ok) msg = okText(res); else if (!(res && res.reason === 'cancel')) msg = inboxResultText(res, slug);
    note.textContent = msg; if (note.id === 'inbox-note') inboxNote(msg, 12000);
    await poll();
    if (res && res.ok && detailOpen && detailMode === 'inbox') closeDetail(true);
    else if (res && res.reason === 'invalid' && detailOpen && detailMode === 'inbox') closeDetail(true);
    else if (res && res.reason === 'changed' && detailOpen && detailMode === 'inbox' && inboxDet) await reloadInboxDetail(); // 본 내용이 바뀌었다: 새 내용을 다시 보여 준다
  }
  // digest: 지금 화면(행 또는 상세)에 보이는 검증 결과의 것. main 이 새로 돌린 검사와 같을 때만 설치 확인으로 간다.
  const inboxInstall = (slug, digest) => inboxRun(() => window.maru.inboxInstallSquad(slug, digest || ''), (r) => T(r.removed === false ? 'inbox.ok.installKeep' : 'inbox.ok.install', { name: r.name || slug }), slug);
  const inboxReject = (kind, slug) => inboxRun(() => window.maru.inboxReject(kind, slug), () => T('inbox.ok.reject'), slug);
  const inboxRequestSkill = (slug) => inboxRun(() => window.maru.inboxRequestSkill(activeId || '', slug), (r) => T(r && r.held === true ? 'inbox.ok.request.held' : 'inbox.ok.request'), slug);

  // 상세(읽기 전용): 터미널 자리에 보인다. 본문은 <pre> 에 textContent 로만.
  async function openInboxDetail(kind, slug) {
    detailMode = 'inbox'; detailOpen = true; detailKey = null; detail = null; detailSig = ''; detailSeq++; dayKey = null; daySeq++;
    inboxDet = { kind, slug, loading: true }; const my = ++inboxDetSeq;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('inbox-detail').hidden = false; $('day-view').hidden = true; if (memView) memView.hide();
    $('id-note').textContent = '';
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal(); // 고른 날 강조·aria-pressed 를 바로 지운다
    renderInboxDetail(true);
    let d = null; try { d = await window.maru.inboxDetail(kind, slug); } catch (x) { d = null; }
    if (my !== inboxDetSeq || !detailOpen || detailMode !== 'inbox') return;
    if (!d || d.kind !== kind || d.slug !== slug) { closeDetail(true); inboxNote(T('inbox.err.invalid')); return; }
    inboxDet = d; renderInboxDetail(true);
  }
  async function reloadInboxDetail() { // 열어 둔 상세를 새로 받아 다시 그린다(알림 문구는 그대로 둔다)
    if (!inboxDet) return;
    const { kind, slug } = inboxDet; const my = ++inboxDetSeq;
    let d = null; try { d = await window.maru.inboxDetail(kind, slug); } catch (x) { d = null; }
    if (my !== inboxDetSeq || !detailOpen || detailMode !== 'inbox') return;
    if (!d || d.kind !== kind || d.slug !== slug) { closeDetail(true); return; }
    inboxDet = d; renderInboxDetail(false);
  }
  async function refreshInboxDetail() { // 목록이 바뀔 때: 열어 둔 제안이 사라졌으면 닫고, 검증 내용(digest)이 달라졌으면 다시 받는다
    const ib = lastPanels && lastPanels.inbox; if (!ib || !inboxDet || inboxDet.loading) return;
    const row = ib.approvals.find((a) => a.kind === inboxDet.kind && a.slug === inboxDet.slug);
    if (!row) { closeDetail(true); return; }
    if (row.digest && inboxDet.check && inboxDet.check.digest !== row.digest && !inboxReloading) { inboxReloading = true; try { await reloadInboxDetail(); } finally { inboxReloading = false; } }
  }
  function renderInboxDetail(focusTitle) {
    const d = inboxDet; if (!d) return;
    const f = document.activeElement; const had = f && $('id-actions').contains(f) ? f.dataset.k : null;
    const ib = lastPanels && lastPanels.inbox; const row = ib && ib.approvals.find((a) => a.kind === d.kind && a.slug === d.slug);
    $('inbox-detail').setAttribute('aria-label', T('inbox.detail.aria'));
    $('id-kind').textContent = T('inbox.kind.' + (d.kind === 'squad' ? 'squad' : 'skill'));
    $('id-title').textContent = d.name || d.slug;
    $('id-desc').textContent = d.description || '';
    const st = $('id-state'); const cs = d.check ? d.check.state : null; st.hidden = !cs; st.className = 'pill' + (cs === 'ok' ? ' ok' : cs === 'risk' ? ' need' : ' unknown'); if (cs) st.textContent = T(inboxStateKey(cs));
    const acts = $('id-actions'); acts.replaceChildren();
    const btn = (k, cls, fn, disabled) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), T('inbox.act.' + k)); b.type = 'button'; b.dataset.k = k; b.disabled = !!disabled; b.addEventListener('click', fn); acts.append(b); };
    if (d.kind === 'squad') btn('install', cs === 'risk' || (d.check && d.check.existsBuiltin) ? '' : 'primary', () => inboxInstall(d.slug, d.check ? d.check.digest : ''), !d.check || cs === 'invalid' || cs === 'unknown' || !d.check.digest);
    else btn('request', 'primary', () => inboxRequestSkill(d.slug), !!(row && row.invalid));
    btn('reject', 'ghost', () => inboxReject(d.kind, d.slug), !!d.loading);
    const body = $('id-body'); body.replaceChildren();
    if (!d.loading) {
      if (d.check) {
        body.append(el('h3', 'pd-h', T('inbox.sec.check')));
        const c = d.check;
        if (c.reason) body.append(el('div', 'pd-meta', c.reason));
        if (c.summary) body.append(el('div', 'pd-meta', T('inbox.check.summary', { n: c.summary.members, models: c.summary.models.join(', '), tools: c.summary.tools.join(', ') })));
        if (c.existsPersonal) body.append(el('div', 'pd-note', T('inbox.check.exists')));
        if (c.existsBuiltin) body.append(el('div', 'pd-note', T('inbox.check.builtin')));
        for (const [key, list, cls] of [['inbox.sec.risks', c.risks, ' risk'], ['inbox.sec.warns', c.warns, '']]) {
          if (!list.length) continue;
          body.append(el('h3', 'pd-h', T(key)));
          const ul = el('ul', 'id-list' + cls); for (const x of list) ul.append(el('li', '', x)); body.append(ul);
        }
      }
      if (row && row.invalid) body.append(el('div', 'pd-note', T('inbox.invalid.skill')));
      for (const s of d.sections) {
        body.append(el('h3', 'pd-h', s.name));
        if (s.text) { const pre = el('pre', 'id-pre', s.text); pre.tabIndex = 0; body.append(pre); }
        if (s.truncated) body.append(el('div', 'hint', T(s.limit === 'total' ? 'inbox.truncated.total' : 'inbox.truncated')));
      }
      body.append(el('h3', 'pd-h', T('inbox.sec.files')));
      const ul = el('ul', 'id-list'); for (const x of d.files) ul.append(el('li', '', x.name + ' (' + x.size + ' B)')); body.append(ul);
      if (d.skipped) body.append(el('div', 'hint', T('inbox.skipped', { n: d.skipped })));
    }
    if (had) { const n = acts.querySelector('[data-k="' + had + '"]:not(:disabled)'); if (n) n.focus(); } else if (focusTitle) $('id-title').focus();
  }
  $('id-close').addEventListener('click', () => closeDetail(true));

  // ---- 프로젝트: 왼쪽 목록(카테고리 > 프로젝트)과 가운데 상세 ----
  // 모든 문구는 textContent 로만 넣는다. 키는 main 의 목록에서 온 값이고, 상태 변경·이어서 하기는 main 이 키를 다시 대조한다.
  let projView = { open: [], done: [], doneCount: 0, unsorted: [], collapsed: [] };
  let doneOpen = false; // "완료" 목록 펼침은 저장하지 않는다(카테고리 접힘은 main 이 data/project-ui.json 에 저장)
  let unsortedOpen = false; // "분류 안 된 작업" 펼침도 저장하지 않는다
  let dragState = null; let pendingPv = null; let projHintWs = -1; let projNoteTimer = null;
  const DRAG_TYPE = 'application/x-maru-reorder'; // 파일 drop('Files')과 섞이지 않게 자체 타입만 쓴다
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  function projTitle(it) { return it.kind === 'unclassified' ? it.tag : it.title; } // 분류 안 된 줄의 이름은 태그
  // ⌘숫자 힌트: main 메뉴와 같은 Lib.numberTargets 로 센다(작업 공간 먼저, 이어서 접히지 않은 진행 중 프로젝트 줄). 'kind:id' -> 번호
  function numberMap() {
    const m = new Map();
    Lib.numberTargets(Lib.visibleWsIds(Lib.hierarchyOrder(wsList), wsCollapsedIds, activeId), Lib.visibleProjectKeys(projView.open, projView.collapsed)).forEach((t, i) => m.set(t.kind + ':' + t.id, i + 1));
    return m;
  }
  function kbdHint(n) { const k = el('span', 'kbd', '⌘' + n); k.setAttribute('aria-hidden', 'true'); return k; }
  function projNote(msg, ms) { // ms: 보이는 시간. 다음 행동을 알리는 성공 안내는 8초, 그 밖은 4초
    const n = $('proj-note'); n.textContent = msg;
    clearTimeout(projNoteTimer); projNoteTimer = setTimeout(() => { n.textContent = ''; }, ms || 4000);
  }
  function projRow(it, num, canDrag, showTag) {
    const b = el('button', 'proj' + (it.key === detailKey ? ' on' : '')); b.type = 'button'; b.dataset.key = it.key; b.dataset.tag = it.tag;
    const name = projTitle(it);
    let cnt;
    if (it.status === 'done') cnt = el('span', 'cnt', showTag ? it.tag + (it.doneAt ? ' · ' + it.doneAt.slice(5) : '') : (it.doneAt || '')); // 완료 목록은 카테고리 묶음 없이 한 줄씩: 어느 카테고리였는지와 끝낸 날(월-일)만 작게 붙인다
    else if (it.needsCheck) cnt = el('span', 'cnt check', T('proj.check'));
    else cnt = el('span', 'cnt', T('proj.todos', { n: it.openTodos }));
    const pr = el('span', 'pr'); pr.append(cnt); if (num) pr.append(kbdHint(num));
    if (canDrag && it.kind === 'project') { const gr = el('span', 'grip', '⋮⋮'); gr.setAttribute('aria-hidden', 'true'); b.append(gr); } // 끌 수 있다는 표시(마우스를 올리면 보인다)
    b.append(el('span', 'pt', name), pr);
    b.title = canDrag && it.kind === 'project' ? name + '\n' + T('proj.row.tip') : showTag && it.doneAt ? name + '\n' + it.tag + ' · ' + it.doneAt : name;
    if (it.key === detailKey) b.setAttribute('aria-current', 'true');
    b.setAttribute('aria-label', T('proj.row.aria', { title: name, state: showTag ? it.tag + ' · ' + (it.doneAt || '') : cnt.textContent }));
    if (num) b.setAttribute('aria-keyshortcuts', 'Meta+' + num);
    if (canDrag && it.kind === 'project') { b.draggable = true; b.dataset.drag = 'proj'; } // 분류 안 된 작업 줄은 끌 수 없다
    b.addEventListener('click', () => openDetail(it.key));
    return b;
  }
  // 카테고리 소제목 = 접기·펼치기 버튼(aria-expanded). 접히면 (줄 수)를 붙인다
  function catHead(g, sec, closed) {
    const b = el('button', 'proj-cat'); b.type = 'button'; b.dataset.cat = g.tag; b.dataset.sec = sec;
    b.setAttribute('aria-expanded', String(!closed));
    b.setAttribute('aria-label', T('proj.cat.aria', { tag: g.tag, n: g.items.length }));
    b.append(el('span', 'ct', g.tag));
    if (closed) b.append(el('span', 'cn', '(' + g.items.length + ')'));
    if (sec === 'open') { b.draggable = true; b.dataset.drag = 'cat'; b.title = T('proj.cat.tip'); }
    b.addEventListener('click', () => toggleCat(g.tag, !closed));
    return b;
  }
  async function toggleCat(tag, closed) {
    let res = null; try { res = await window.maru.setCategoryCollapsed(tag, closed); } catch (x) { res = null; }
    if (!res || !res.ok) projNote(projErr(res));
    await poll();
  }
  function fillGroups(box, groups, sec, nums) {
    const closedSet = new Set(Array.isArray(projView.collapsed) ? projView.collapsed : []);
    for (const g of groups) {
      const closed = closedSet.has(g.tag);
      const grp = el('div', 'proj-group'); grp.dataset.tag = g.tag;
      grp.append(catHead(g, sec, closed));
      if (!closed) for (const it of g.items) grp.append(projRow(it, sec === 'open' ? nums.get('project:' + it.key) : 0, sec === 'open'));
      box.append(grp);
    }
  }
  function renderProjects(pv) {
    if (dragState) { pendingPv = pv; return; } // 끄는 동안 DOM 을 바꾸면 dragend 가 오지 않을 수 있다. 끝난 뒤 그린다
    pendingPv = null;
    projView = pv && Array.isArray(pv.open) && Array.isArray(pv.done) ? { unsorted: [], ...pv } : { open: [], done: [], doneCount: 0, unsorted: [], collapsed: [] };
    projHintWs = wsList.length;
    const card = $('proj-card'); const f = document.activeElement;
    const refocus = f && card.contains(f) ? (f.dataset.cat ? 'c:' + f.dataset.sec + ':' + f.dataset.cat : f.dataset.key ? 'k:' + f.dataset.key : f.id === 'proj-done-toggle' ? 't' : f.id === 'proj-unsorted-toggle' ? 'u' : null) : null;
    const nums = numberMap();
    const box = $('projects'); box.replaceChildren();
    if (!projView.open.length) box.append(el('div', 'empty', T('proj.empty')));
    fillGroups(box, projView.open, 'open', nums);
    const un = Array.isArray(projView.unsorted) ? projView.unsorted : [];
    const ut = $('proj-unsorted-toggle'); ut.hidden = un.length === 0; ut.textContent = T('proj.unsorted.toggle', { n: un.length });
    ut.setAttribute('aria-label', T('proj.unsorted.toggle', { n: un.length }) + ' — ' + T('proj.unsorted.aria'));
    ut.setAttribute('aria-expanded', String(unsortedOpen && un.length > 0));
    const ub = $('projects-unsorted'); ub.replaceChildren(); ub.hidden = !unsortedOpen || un.length === 0;
    if (!ub.hidden) for (const it of un) ub.append(projRow(it, 0, false)); // 번호·끌기 없음
    const n = projView.doneCount | 0;
    const tg = $('proj-done-toggle'); tg.hidden = n === 0; tg.textContent = T('proj.done.toggle', { n });
    tg.setAttribute('aria-label', T('proj.done.toggle', { n }) + ' — ' + T('proj.done.aria'));
    tg.setAttribute('aria-expanded', String(doneOpen && n > 0));
    const done = $('projects-done'); done.replaceChildren(); done.hidden = !doneOpen || n === 0;
    if (!done.hidden) { // 진행 중 목록과 같은 카테고리 이름표를 또 그리면 카테고리가 둘로 나뉜 것처럼 보인다. 완료는 묶지 않고 끝낸 날짜순으로 한 줄씩
      const flat = projView.done.flatMap((g) => g.items).sort((a, b) => ((a.doneAt || '') < (b.doneAt || '') ? 1 : (a.doneAt || '') > (b.doneAt || '') ? -1 : 0));
      for (const it of flat) done.append(projRow(it, 0, false, true));
    }
    if (refocus) {
      let t = null;
      if (refocus === 't') t = tg;
      else if (refocus === 'u') t = ut;
      else if (refocus.startsWith('c:')) t = [...card.querySelectorAll('.proj-cat')].find((x) => 'c:' + x.dataset.sec + ':' + x.dataset.cat === refocus);
      else t = [...card.querySelectorAll('.proj')].find((x) => 'k:' + x.dataset.key === refocus);
      if (t && !t.hidden) t.focus();
    }
  }
  // ---- 새 프로젝트: 앱은 등록하지 않는다. main 이 고정 문장을 마루 입력줄(읽기 화면이면 입력창 위 띠)에 넘긴다. 보내기는 사용자가 한다 ----
  let projNewBusy = false;
  async function requestProjNew() {
    if (projNewBusy || modalOpen()) return;
    projNewBusy = true; $('proj-add').disabled = true;
    let res = null; try { res = await window.maru.requestProjectNew(); } catch (x) { res = null; }
    projNewBusy = false; $('proj-add').disabled = false;
    if (res && res.ok) { await syncWs(); if (res.held === true) readTa.focus(); else focusTerm(); projNote(T(res.held === true ? 'proj.new.held' : 'proj.new.ok'), 8000); return; }
    const reason = res && typeof res.reason === 'string' ? res.reason : 'fail';
    projNote(T(['no-maru', 'not-ready', 'agent-busy', 'busy'].includes(reason) ? 'proj.new.err.' + reason : reason === 'no-term' ? 'proj.new.err.not-ready' : 'proj.new.err.fail'));
  }
  $('proj-add').addEventListener('click', requestProjNew);
  $('proj-unsorted-toggle').addEventListener('click', () => { unsortedOpen = !unsortedOpen; if (lastPanels) renderProjects(lastPanels.projects); $('proj-unsorted-toggle').focus(); });
  $('proj-done-toggle').addEventListener('click', () => { doneOpen = !doneOpen; if (lastPanels) renderProjects(lastPanels.projects); $('proj-done-toggle').focus(); });

  // ---- 순서 바꾸기: 끌어서 놓기(같은 종류끼리만) + ⌥↑/⌥↓. 검증은 main 이 한다 ----
  async function doReorder(kind, id, before) {
    let res = null; try { res = await window.maru.reorderProject(kind, id, before); } catch (x) { res = null; }
    if (!res || !res.ok) { projNote(res && res.reason === 'invalid' ? T('proj.err.move') : projErr(res)); await poll(); return; }
    await poll();
    let pos = 0; let total = 0; let title = id;
    if (kind === 'cat') { total = projView.open.length; pos = projView.open.findIndex((g) => g.tag === id) + 1; }
    else {
      const g = projView.open.find((x) => x.items.some((it) => it.key === id));
      const ps = g ? g.items : [];
      total = ps.length; pos = ps.findIndex((it) => it.key === id) + 1; title = (ps[pos - 1] && ps[pos - 1].title) || id;
    }
    if (pos > 0) projNote(T('proj.moved', { title, pos, total }));
  }
  const clearDrop = () => { for (const n of $('projects').querySelectorAll('.drop-before, .drop-after')) n.classList.remove('drop-before', 'drop-after'); };
  // 끄는 중인 것을 놓을 자리: { el, after, beforeId }. 같은 종류 밖이면 null
  function dropInfo(e) {
    if (!dragState || !e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], DRAG_TYPE) < 0) return null;
    const t = e.target && e.target.closest ? e.target : null; if (!t) return null;
    if (dragState.kind === 'cat') {
      const g = t.closest('.proj-group'); if (!g || !$('projects').contains(g) || g.dataset.tag === dragState.id) return null;
      const r = g.getBoundingClientRect(); const after = e.clientY >= r.top + r.height / 2;
      let beforeId = g.dataset.tag;
      if (after) { let s = g.nextElementSibling; while (s && s.dataset.tag === dragState.id) s = s.nextElementSibling; beforeId = s ? s.dataset.tag : null; }
      return { el: g, after, beforeId };
    }
    const row = t.closest('.proj'); if (!row || !$('projects').contains(row) || row.dataset.tag !== dragState.tag || row.dataset.key === dragState.id) return null; // 다른 카테고리로는 못 옮긴다
    const r = row.getBoundingClientRect(); const after = e.clientY >= r.top + r.height / 2;
    let beforeId = row.dataset.key;
    if (after) { let s = row.nextElementSibling; while (s && s.dataset.key === dragState.id) s = s.nextElementSibling; beforeId = s ? s.dataset.key : null; }
    return { el: row, after, beforeId };
  }
  const projBox = $('projects');
  projBox.addEventListener('dragstart', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-drag]') : null;
    if (!t || !e.dataTransfer) return;
    dragState = t.dataset.drag === 'cat' ? { kind: 'cat', id: t.dataset.cat, tag: t.dataset.cat } : { kind: 'proj', id: t.dataset.key, tag: t.dataset.tag };
    e.dataTransfer.setData(DRAG_TYPE, dragState.kind + ':' + dragState.id); e.dataTransfer.effectAllowed = 'move';
    t.classList.add('dragging');
  });
  projBox.addEventListener('dragover', (e) => {
    const d = dropInfo(e);
    clearDrop();
    if (!d) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    d.el.classList.add(d.after ? 'drop-after' : 'drop-before');
  });
  projBox.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !projBox.contains(e.relatedTarget)) clearDrop(); });
  projBox.addEventListener('drop', (e) => {
    const d = dropInfo(e);
    clearDrop();
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const s = dragState; dragState = null;
    for (const n of projBox.querySelectorAll('.dragging')) n.classList.remove('dragging');
    doReorder(s.kind, s.id, d.beforeId).then(() => { if (pendingPv) renderProjects(pendingPv); });
  });
  document.addEventListener('dragend', () => {
    dragState = null; clearDrop();
    for (const n of projBox.querySelectorAll('.dragging')) n.classList.remove('dragging');
    if (pendingPv) renderProjects(pendingPv);
  });
  // 키보드 대안: 포커스된 카테고리·프로젝트 줄에서 ⌥↑/⌥↓ 로 한 칸 이동
  projBox.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    const t = e.target && e.target.closest ? e.target.closest('[data-drag]') : null;
    if (!t || !projBox.contains(t)) return;
    e.preventDefault();
    let ids; let id; let kind;
    if (t.dataset.drag === 'cat') { kind = 'cat'; id = t.dataset.cat; ids = projView.open.map((g) => g.tag); }
    else {
      kind = 'proj'; id = t.dataset.key;
      const g = projView.open.find((x) => x.items.some((it) => it.key === id));
      ids = g ? g.items.map((it) => it.key) : [];
    }
    const i = ids.indexOf(id); if (i < 0) return;
    const up = e.key === 'ArrowUp';
    if (up ? i === 0 : i === ids.length - 1) return;
    const before = up ? ids[i - 1] : (ids[i + 2] === undefined ? null : ids[i + 2]);
    doReorder(kind, id, before);
  });

  function openDetail(key) {
    detailMode = 'project'; inboxDet = null; inboxDetSeq++; $('inbox-detail').hidden = true; $('day-view').hidden = true; dayKey = null; daySeq++; if (memView) memView.hide();
    detailKey = key; detailOpen = true; detail = null; detailSig = '';
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = false;
    $('pd-note').textContent = '';
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal();
    fetchDetail(true);
  }
  // 시험 전용: 첫 프로젝트(없으면 첫 '분류 안 됨')의 상세를 연다
  function openFirstProject() {
    const all = projView.open.flatMap((g) => g.items);
    const it = all[0] || (projView.unsorted || [])[0];
    if (it) openDetail(it.key);
  }
  function closeDetail(refocus) {
    if (!detailOpen) return;
    detailOpen = false; detailKey = null; detail = null; detailSig = ''; detailSeq++; inboxDet = null; inboxDetSeq++; dayKey = null; daySeq++;
    $('proj-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true; if (memView) memView.hide(); $('terminal').hidden = false; $('term-empty').hidden = wsList.length > 0; renderRc();
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal();
    showActive(false); // 숨겨 둔 동안 바뀐 크기를 다시 맞추고 그린다(pty 는 그대로 살아 있다)
    if (refocus) focusTerm();
  }
  async function fetchDetail(first) {
    const my = ++detailSeq; const key = detailKey;
    let d = null;
    try { d = await window.maru.getProjectDetail(key); } catch (x) { d = null; }
    if (my !== detailSeq || !detailOpen || key !== detailKey) return;
    if (!d || d.key !== key) { closeDetail(true); return; } // 합쳐졌거나 사라진 프로젝트
    const sig = JSON.stringify(d);
    if (sig === detailSig && !first) return;
    detailSig = sig; detail = d; renderDetail(first);
  }
  function detailActions(d) {
    const acts = $('pd-actions'); acts.replaceChildren();
    if (d.kind !== 'project') return;
    const btn = (label, fn, cls, k) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.dataset.k = k; b.addEventListener('click', fn); acts.append(b); return b; };
    btn(T('proj.act.continue'), doContinue, 'primary', 'continue');
    btn(T(d.status === 'done' ? 'proj.act.reopen' : 'proj.act.done'), () => setProjStatus(d.status === 'done' ? 'open' : 'done'), '', 'status');
    btn(T('proj.act.rename'), () => openProjDialog('rename'), '', 'rename');
    if (d.status === 'open') { const m = btn(T('proj.act.merge'), () => openProjDialog('merge'), '', 'merge'); if (!d.mergeTargets.length) m.title = T('proj.merge.none'); }
  }
  function renderDetail(focusTitle) {
    const d = detail; if (!d) return;
    const f = document.activeElement; const had = f && $('pd-actions').contains(f) ? f.dataset.k : null;
    $('proj-detail').setAttribute('aria-label', T('proj.detail.aria'));
    $('pd-tag').textContent = d.tag;
    $('pd-title').textContent = d.kind === 'unclassified' ? T('proj.unsorted.title', { tag: d.tag }) : d.title;
    const st = $('pd-status'); st.hidden = d.kind !== 'project';
    st.className = 'pill ' + (d.status === 'done' ? 'ok' : 'open'); st.textContent = T(d.status === 'done' ? 'proj.status.done' : 'proj.status.open', { date: d.doneAt || '' }).trim();
    $('pd-meta').textContent = d.lastDay ? T('proj.meta', { date: d.lastDay, n: d.records }) : T('proj.meta.none');
    const sg = $('pd-suggest'); sg.hidden = !(d.needsCheck && d.status === 'open');
    if (!sg.hidden) $('pd-suggest-text').textContent = T('proj.suggest', { days: Lib.daysBetween(todayStr(), d.lastDay) });
    $('pd-suggest-btn').hidden = d.kind !== 'project';
    const td = $('pd-todos'); td.replaceChildren();
    if (!d.todos.length) td.append(el('div', 'empty', T('proj.none')));
    for (const t of d.todos) {
      const r = el('div', 'pd-todo'); const imp = el('span', 'imp');
      if (Lib.todoStarred(t.importance)) { imp.textContent = '★'; imp.title = T('todo.imp'); imp.setAttribute('aria-label', imp.title); }
      if (t.canOpen === true && Number.isInteger(t.idx) && typeof t.shown === 'string') { // 눌러서 원래 세션으로(출처가 없으면 마루 세션에 채운다)
        const ob = el('button', 'pd-todo-t pd-todo-open', t.title); ob.type = 'button';
        if (validSrcHint(t.src)) ob.title = T('todo.src.aria', { folder: t.src.folder });
        ob.addEventListener('click', () => openTodoSession(t.idx, t.shown, $('pd-note'), true, null));
        r.append(imp, ob);
        if (validSrcHint(t.src)) r.append(el('span', 'pd-src', srcHint(t.src)));
      } else r.append(imp, el('span', 'pd-todo-t', t.title));
      if (t.markable === true && Number.isInteger(t.idx) && typeof t.shown === 'string') r.append(todoActs(t.title, (kind) => markTodo(t.idx, t.shown, kind, $('pd-note'), true)));
      td.append(r);
    }
    const lg = $('pd-log'); lg.replaceChildren();
    if (!d.log.length) lg.append(el('div', 'empty', T('proj.none')));
    for (const e of d.log) {
      const r = el('div', 'pd-row'); r.append(el('span', 'd', e.day), el('span', 'k k-' + e.kind, T('proj.kind.' + e.kind)), el('span', 'x', e.text)); lg.append(r);
    }
    const mm = $('pd-mem'); mm.replaceChildren();
    if (!d.memories.length) mm.append(el('span', 'empty', T('proj.none')));
    for (const m of d.memories) { const dm = Lib.memoryDisplay(m, lang); const c = el('span', 'chip', dm.title); if (dm.description) c.title = dm.description; mm.append(c); } // 화면 언어의 제목(없으면 slug)
    detailActions(d);
    if (had) { const n = $('pd-actions').querySelector('[data-k="' + had + '"]'); if (n) n.focus(); }
    else if (focusTitle) $('pd-title').focus();
  }
  $('pd-close').addEventListener('click', () => closeDetail(true));
  $('pd-suggest-btn').addEventListener('click', () => setProjStatus('done'));
  function projErr(res) { return T(res && res.reason === 'save' ? 'proj.err.save' : res && res.reason === 'size' ? 'proj.err.size' : res && res.reason === 'busy' ? 'proj.err.busy' : res && res.reason === 'rollback' ? 'proj.err.rollback' : 'proj.err.invalid'); }
  async function setProjStatus(status) {
    if (!detail) return;
    let res = null; try { res = await window.maru.setProjectStatus(detail.key, status); } catch (x) { res = null; }
    $('pd-note').textContent = res && (res.ok || res.reason === 'cancel') ? '' : projErr(res); // 취소는 오류가 아니다
    await poll(); fetchDetail(false);
  }
  async function doContinue() {
    if (!detail) return;
    let res = null; try { res = await window.maru.continueProject(activeId || '', detail.key, detail.title); } catch (x) { res = null; }
    if (res && res.ok) { closeDetail(true); return; } // 입력줄에 채웠다(Enter 는 사용자가)
    $('pd-note').textContent = T(Lib.fillNoticeKey(res && res.reason));
  }

  // 이름 바꾸기 / 합치기 대화상자
  let pjMode = 'rename'; let pjPick = null; let pjBusy = false;
  function renderPjPick() {
    const seg = $('pj-pick'); seg.replaceChildren();
    const targets = detail ? detail.mergeTargets : [];
    targets.forEach((t, i) => {
      const on = pjPick === t.key;
      const b = el('button', 'seg-b' + (on ? ' on' : ''), t.title); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(on));
      b.tabIndex = on || (pjPick === null && i === 0) ? 0 : -1;
      b.addEventListener('click', () => { pjPick = t.key; renderPjPick(); [...seg.children][i].focus(); });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + targets.length) % targets.length;
        pjPick = targets[j].key; renderPjPick(); [...seg.children][j].focus();
      });
      seg.append(b);
    });
    $('pj-ok').disabled = pjMode === 'merge' && pjPick === null;
  }
  function openProjDialog(mode) {
    if (!detail || detail.kind !== 'project' || modalOpen()) return;
    pjMode = mode; pjPick = null; pjBusy = false;
    const rename = mode === 'rename';
    $('pj-title').textContent = T(rename ? 'proj.rename.title' : 'proj.merge.title');
    $('pj-name-wrap').hidden = !rename; $('pj-pick-wrap').hidden = rename;
    const none = !rename && !detail.mergeTargets.length;
    $('pj-hint').textContent = rename ? T('proj.rename.hint') : T(none ? 'proj.merge.none' : 'proj.merge.hint');
    $('pj-err').textContent = '';
    $('pj-ok').textContent = T(rename ? 'common.save' : 'proj.merge.ok'); $('pj-ok').disabled = none;
    if (rename) { $('pj-input').value = detail.title; } else renderPjPick();
    openModal($('dlg-proj'), rename ? $('pj-input') : ($('pj-pick').querySelector('.seg-b') || $('pj-cancel')), { closable: () => !pjBusy });
    if (rename) $('pj-input').select();
  }
  async function submitProjDialog() {
    if (pjBusy || !detail) return;
    let res = null;
    if (pjMode === 'rename') {
      const name = Lib.cleanProjectTitle($('pj-input').value);
      if (!name) { $('pj-err').textContent = T('proj.rename.err'); $('pj-input').focus(); return; }
      pjBusy = true; $('pj-ok').disabled = true;
      try { res = await window.maru.renameProject(detail.key, name); } catch (x) { res = null; }
    } else {
      if (pjPick === null) return;
      pjBusy = true; $('pj-ok').disabled = true;
      try { res = await window.maru.mergeProject(detail.key, pjPick); } catch (x) { res = null; }
    }
    pjBusy = false; $('pj-ok').disabled = false;
    if (!res || !res.ok) { $('pj-err').textContent = res && res.reason === 'title' ? T('proj.rename.err') : projErr(res); return; }
    if (pjMode === 'merge') { detailKey = pjPick; detail = null; detailSig = ''; }
    closeModal($('dlg-proj'));
    await poll(); fetchDetail(true);
  }
  $('pj-ok').addEventListener('click', submitProjDialog);
  $('pj-cancel').addEventListener('click', () => { if (!pjBusy) closeModal($('dlg-proj')); });
  $('pj-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submitProjDialog(); } });

  // ---- 상태 링 움직임(lib.js stepRing 으로 속도가 부드럽게 바뀐다) ----
  let ringKey = ''; let ringBreed = 'golden';
  const dogColorCache = Object.create(null);
  const dogColorOf = (name) => {
    if (!dogColorCache[name]) dogColorCache[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return dogColorCache[name];
  };
  let ringMode = 'none'; let ringSt = Lib.ringInit(); let ringRaf = 0; let ringLast = 0;
  const reducedMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reducedMq && reducedMq.matches);
  function paintRing() {
    const pose = Lib.dogPose(ringSt, ringMode);
    const key = ringBreed + '/' + pose;
    if (key !== ringKey) { ringKey = key; window.MaruDogSprites.paint($('core-dog').getContext('2d'), ringBreed, pose, dogColorOf); }
  }
  function ringFrame(now) {
    ringRaf = 0;
    if (document.hidden) return; // 숨겨진 동안 멈춘다. 다시 보이면 kickRing 이 이어서(점프 없이) 돈다
    const iv = Lib.ringFrameInterval(ringSt, ringMode);
    if (iv > 0 && ringLast && now - ringLast < iv - 2) { ringRaf = requestAnimationFrame(ringFrame); return; } // 조용할 때는 약 30fps
    const dt = ringLast ? now - ringLast : 0; ringLast = now;
    ringSt = Lib.stepRing(ringSt, dt, ringMode, false);
    paintRing();
    if (Lib.ringFrameInterval(ringSt, ringMode) < 0) return; // 완전히 가라앉았으면 멈춘다(상태가 바뀌면 kickRing 이 다시 돌림)
    ringRaf = requestAnimationFrame(ringFrame);
  }
  function kickRing() {
    if (reduced()) { cancelAnimationFrame(ringRaf); ringRaf = 0; ringSt = Lib.stepRing(ringSt, 0, ringMode, true); paintRing(); return; }
    if (!ringRaf && !document.hidden) { ringLast = 0; ringRaf = requestAnimationFrame(ringFrame); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(ringRaf); ringRaf = 0; } else kickRing(); });
  if (reducedMq && reducedMq.addEventListener) reducedMq.addEventListener('change', () => { if (!reduced()) ringSt = Lib.ringInit(); kickRing(); });

  let lastAgent = 'none';
  function renderBusy(agent, bg, ux, breed) {
    lastAgent = agent; ringBreed = breed || 'golden'; renderParty();
    const core = document.querySelector('.core');
    const k = stateKey(agent);
    core.classList.toggle('idle', agent !== 'busy' && agent !== 'waiting');
    core.classList.toggle('still', k === 'exited' || k === 'pending' || k === 'unavailable' || k === 'none' || ux === 'unknown');
    core.classList.toggle('busy', k === 'busy');
    ringMode = ux === 'unknown' ? 'unknown' : k; kickRing();
    core.classList.toggle('waiting', agent === 'waiting');
    const sx = Lib.agentStatusText(k, bg);
    const known = ux === 'unknown' || ux === 'turnEnded'; // 훅이 없는 폴더: 대기인 척하지 않는다
    $('status-main').textContent = known ? T('agent.' + ux) : T(sx.key, sx.params);
    $('status-sub').textContent = known ? T('agent.' + ux + '.sub') : T('agent.' + k + '.sub');
    $('core').setAttribute('aria-label', T('core.aria', { s: T(sx.key, sx.params) }));
  }

  // 하단 플랜 사용량 띠: 렌더되는 값(문구·퍼센트·단계)이 바뀔 때만 DOM 을 건드린다
  let usageData = null, usageKey = null;
  function renderUsage() {
    const v = usageData ? Lib.usageView(usageData, Date.now()) : null;
    const age = v ? Lib.fmtUsageAge(v.ageMs) : null;
    const rows = v ? v.windows.map((w) => ({ w, r: Lib.fmtUsageReset(w) })) : [];
    const key = v ? lang + '|' + JSON.stringify(rows.map(({ w, r }) => [w.key, w.pct, w.level, r.key, r.params.n])) + '|' + age.key + (age.params.n || '') : '';
    if (key === usageKey) return;
    usageKey = key;
    $('usage').hidden = !v;
    if (!v) return;
    for (const [k, id, nk] of [['five_hour', 'five', 'usage.five'], ['seven_day', 'week', 'usage.week']]) {
      const row = rows.find((x) => x.w.key === k);
      $('u-' + id).hidden = !row;
      if (!row) continue;
      const { w, r } = row;
      const bar = $('u-' + id + '-bar');
      bar.setAttribute('aria-valuenow', String(w.pct));
      bar.setAttribute('aria-label', T('usage.meter.aria', { name: T(nk) }));
      bar.setAttribute('aria-valuetext', w.pct + '%');
      $('u-' + id + '-fill').style.width = w.pct + '%';
      $('u-' + id + '-fill').className = 'u-fill' + (w.level === 'ok' ? '' : ' lv-' + w.level);
      $('u-' + id + '-pct').textContent = w.pct + '%';
      $('u-' + id + '-pct').className = 'u-pct' + (w.level === 'ok' ? '' : ' lv-' + w.level);
      $('u-' + id + '-reset').textContent = T(r.key, r.params);
    }
    $('u-age').textContent = T(age.key, age.params);
  }

  let lastKey = null;
  async function poll() {
    readTick(); // 읽기 화면이 켜진 활성 작업 공간만 대화를 받는다(끝을 기다리지 않는다)
    try {
      const p = await window.maru.getPanels();
      if (p) {
        const { usage: pu, ...rest } = p; // usage 는 at 이 자주 바뀌므로 정적 렌더 키에서 뺀다(renderUsage 가 자기 키로 거른다)
        const key = JSON.stringify(rest);
        usageData = p.usage || null; renderUsage();
        if (key !== lastKey) { lastKey = key; renderStatic(p); window.maru.notifyRendered(); }
      }
    } catch (e) { /* 다음 주기에 재시도 */ }
  }

  // ---- 언어 전환(즉시, 저장은 프로필이 있을 때만) ----
  function relabel() {
    applyStatic();
    if (lastPanels) renderStatic(lastPanels);
    wsKey = null; renderWs();
    if (readCurOn) { readRender(); renderReadStatus(); } // 읽기 화면의 안내 문구도 새 언어로
    if (detailOpen && detailMode === 'project' && detail) renderDetail(false);
    if (detailOpen && detailMode === 'inbox' && inboxDet) renderInboxDetail(false);
    if (memView) memView.relabel();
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
    m.append(item(T('menu.settings'), 'menuitem', openSettings));
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    const g = el('div', 'grp'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', T('menu.language'));
    g.append(el('div', 'mlabel', T('menu.language')));
    g.append(item(T('lang.ko'), 'menuitemradio', () => setLang('ko'), lang === 'ko'), item(T('lang.en'), 'menuitemradio', () => setLang('en'), lang === 'en'));
    m.append(g);
    m.append(el('div', 'sep')); m.lastChild.setAttribute('role', 'separator');
    m.append(item(T('menu.rename'), 'menuitem', () => openNameDialog('rename')));
    if (profile) m.append(item(T('menu.firstMeeting'), 'menuitem', startMeet));
    if (suUnfinished) m.append(item(T('menu.finishSetup'), 'menuitem', () => suOpen('connect', false)));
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
    if (nameMode === 'onboard' && showWelcome(profile.name)) return; // 닫기는 환영 단계의 단추·Enter·Esc 가 한다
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
  const ROW_IDS = ['auth', 'hooks', 'dream', 'acc', 'screen', 'auto', 'cal', 'tg', 'mem'];
  const PANES = { openAccessibility: 'accessibility', openScreen: 'screen', openAutomation: 'automation', openCalendars: 'calendars' };
  let setRows = null; let setLoading = false; const rowNotes = {};
  function openSettings() {
    if (modalOpen() || su.open) return; // 첫 설정 덮개 위에는 설정 창을 열지 않는다
    openModal($('dlg-settings'), $('set-close'), { close: () => { closeModal($('dlg-settings')); setRows = null; } });
    setRows = (homeManaged ? ['home', ...ROW_IDS] : ROW_IDS).map((id) => ({ id, status: null }));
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
    if (res && Array.isArray(res.rows)) setRows = res.rows;
    await loadChildDirs();
    renderSettings();
  }
  let childDirs = []; // 연 적 있는 폴더 { id, path }: main 이 준 id 로만 빼기를 요청한다
  async function loadChildDirs() {
    let r = null; try { r = await window.maru.childDirs(); } catch (e) { r = null; }
    childDirs = r && r.ok && Array.isArray(r.dirs) ? r.dirs.filter((d) => d && typeof d.id === 'string' && typeof d.path === 'string') : [];
  }
  function childDirsBlock() { // 설정의 「마루가 여는 하위 세션」 줄 아래. 경로 글은 textContent 로만 그린다
    const box = el('div', 'srow cdirs'); box.setAttribute('role', 'listitem');
    const left = el('div', 'sl');
    left.append(el('div', 'sn', T('childdirs.title')));
    if (!childDirs.length) left.append(el('div', 'sd', T('childdirs.empty')));
    else {
      const ul = el('div', 'cd-list'); ul.setAttribute('role', 'list');
      for (const d of childDirs) {
        const it = el('div', 'cd-item'); it.setAttribute('role', 'listitem');
        const p = el('span', 'cd-path'); p.textContent = d.path; p.title = d.path;
        const b = el('button', 'btn', T('childdirs.remove')); b.type = 'button'; b.dataset.k = 'cd-' + d.id; b.setAttribute('aria-label', T('childdirs.remove.aria', { path: d.path }));
        b.addEventListener('click', async () => { b.disabled = true; try { await window.maru.removeChildDir(d.id); } catch (e) { /* 다시 읽기에서 반영 */ } await loadChildDirs(); renderSettings(); });
        it.append(p, b); ul.append(it);
      }
      left.append(ul);
    }
    box.append(left);
    if (childDirs.length) {
      const right = el('div', 'sr'); const all = el('button', 'btn', T('childdirs.clear')); all.type = 'button'; all.dataset.k = 'cd-all';
      all.addEventListener('click', async () => { all.disabled = true; try { await window.maru.clearChildDirs(); } catch (e) { /* 다시 읽기에서 반영 */ } await loadChildDirs(); renderSettings(); });
      right.append(all); box.append(right);
    }
    return box;
  }
  function renderSettings() {
    const box = $('set-rows');
    const hadFocus = box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    box.replaceChildren();
    for (const r of setRows || []) {
      const row = el('div', 'srow'); row.setAttribute('role', 'listitem');
      const left = el('div', 'sl');
      left.append(el('div', 'sn', T('set.' + r.id + '.name')), el('div', 'sd', T('set.' + r.id + '.desc')));
      if (r.detail) {
        const p = { ...r.detail.params };
        if (r.detail.key === 'mem.ok') p.j = T('mem.journal.' + p.j);
        left.append(el('div', 'sx' + (r.status === 'need' ? ' sx-warn' : ''), T(r.detail.key, p)));
      } else left.append(el('div', 'sx', T('set.checking')));
      if (rowNotes[r.id]) { const n = el('div', 'sx note', rowNotes[r.id]); n.setAttribute('role', 'status'); left.append(n); }
      const right = el('div', 'sr');
      right.append(el('span', 'pill ' + (r.status || 'wait'), r.status ? T('pill.' + r.status) : '…'));
      if (r.toggle) {
        const lab = el('label', 'tog'); const cb = el('input'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch'); cb.checked = r.toggle.on; cb.disabled = !r.toggle.available || setLoading; cb.dataset.k = 'tog';
        cb.addEventListener('change', async () => {
          cb.disabled = true; const want = cb.checked;
          const kind = r.toggle.kind;
          try { await (kind === 'resume' ? window.maru.setResume(want) : kind === 'autochild' ? window.maru.setAutoChild(want) : kind === 'wspv' ? window.maru.setWsPreview(want) : window.maru.setCalendar(want)); } catch (e) { /* 다시 읽기에서 반영 */ }
          if (kind !== 'resume' && kind !== 'autochild' && kind !== 'wspv') { if (!want) forgetDayEvents(); refreshCal(); if (detailOpen && detailMode === 'day') fetchDay(false); } // 끄는 즉시 펼친 일정 제목과 받아 둔 상세를 잊고, 끄면 일정 제목·점이 5초 폴링을 기다리지 않고 바로 사라진다
          setLoading = false; loadSettings(false);
        });
        lab.append(cb, el('span', '', T(r.toggle.kind === 'resume' ? 'resume.toggle' : r.toggle.kind === 'autochild' ? 'autochild.toggle' : r.toggle.kind === 'wspv' ? 'wspv.toggle' : 'cal.toggle'))); right.append(lab);
      }
      if (r.action) {
        const b = el('button', 'btn', T('act.' + r.action)); b.type = 'button'; b.dataset.k = r.id; b.disabled = setLoading;
        b.addEventListener('click', () => rowAction(r));
        right.append(b);
      }
      row.append(left, right); box.append(row);
      if (r.id === 'autochild') box.append(childDirsBlock());
    }
    if (hadFocus) { const n = box.querySelector('[data-k="' + hadFocus + '"]'); if (n && !n.disabled) n.focus(); }
  }
  async function rowAction(r) {
    if (r.action === 'copyLogin') {
      let ok = false; try { ok = await window.maru.copyLogin(); } catch (e) { ok = false; }
      rowNotes.auth = ok ? T('act.loginCopied') : T('set.fail'); renderSettings();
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
    await askConfirm({
      title: T('upd.installTitle'), note: T('upd.installWarn') + '\n' + T('upd.permWarn'), okLabel: T('upd.install'),
      onConfirm: async () => {
        const x = await window.maru.updateInstall();
        return x && x.ok ? { title: T('upd.install'), note: '', out: '' } : { title: T('upd.installFail'), note: x && x.message ? x.message : '', out: '' };
      },
    });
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
      if (!(bmp.width > 0 && bmp.height > 0) || bmp.width * bmp.height > 40000000) return null;
      const cv = new OffscreenCanvas(bmp.width, bmp.height); cv.getContext('2d').drawImage(bmp, 0, 0);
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
  // 작업 공간은 main 이 이미 전환했고 여기서는 열려 있던 프로젝트 상세만 닫는다. 프로젝트는 지금 목록에 있는 키만 열고, 모달(설정·온보딩 등)이 열려 있으면 무시한다.
  window.maru.onGoto((kind, id) => {
    if (kind === 'workspace') { if (!modalOpen()) closeDetail(true); return; }
    if (kind !== 'project' || modalOpen()) return;
    if (!projView.open.some((g) => g.items.some((it) => it.key === id))) return;
    closeMenu(false); closeUpdate(false);
    if (detailOpen && detailMode === 'project' && detailKey === id) return; // 이미 열려 있으면 그대로
    openDetail(id);
  });

  // ---- ⌘⇧↑/↓: 왼쪽 패널의 위·아래 대상으로(작업 공간 끝에서 아래는 첫 프로젝트로, 첫 프로젝트에서 위는 마지막 작업 공간으로). 맨 처음·맨 끝에서는 멈춘다 ----
  document.addEventListener('keydown', (e) => {
    if (!Lib.isStepKey(e) || modalOpen()) return;
    const t = e.target;
    if (t && t.closest && !t.closest('.xterm') && ((t.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel|)$/.test(t.type || '')) || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; // 글자 입력칸에서는 원래 뜻(처음·끝까지 선택)을 둔다
    e.preventDefault(); e.stopPropagation();
    if (!stepReady) return; // 앞 이동(작업 공간 전환)이 끝난 뒤에만 다음으로
    const targets = Lib.numberTargets(Lib.visibleWsIds(Lib.hierarchyOrder(wsList), wsCollapsedIds, activeId), Lib.visibleProjectKeys(projView.open, projView.collapsed), Infinity);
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
    const t = (calData ? calData.today : todayStr()); setCalMonth(t.slice(0, 7));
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
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('inbox-detail').hidden = true; if (memView) memView.hide();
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
  memView = window.MaruMemView.create({ T, $, el, Lib, onClose: () => closeDetail(true), lang: () => lang });
  function openMemory(initialMode) {
    if (detailOpen && detailMode === 'memory') return;
    detailMode = 'memory'; inboxDet = null; inboxDetSeq++; dayKey = null; daySeq++; detailKey = null; detail = null; detailSig = ''; detailSeq++; detailOpen = true;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true;
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal();
    return memView.show(initialMode).then(() => $('mv-title').focus());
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
  const SU_STEPS = ['lang', 'prereq', 'home', 'connect', 'done'];
  const su = { blocked: null, open: false, step: 'lang', name: '', prereq: null, checking: false, busy: false, err: '', later: false, fake: false, authOk: null, termBusy: false, termLock: false, termHint: false, auto: false, lastAt: 0 };
  let suUnfinished = false;
  let homeManaged = false; let homeNotice = null;
  function suOpen(step, fake, blocked) {
    su.open = true; su.step = step; su.err = ''; su.busy = false; su.later = false; su.fake = !!fake; su.blocked = blocked || null;
    if (!su.name && profile) su.name = profile.name;
    $('setup').hidden = false; $('root-missing').hidden = true; $('meet-banner').hidden = true;
    syncModalState();
    renderSetup(true);
    if (step === 'prereq') suCheck(); else if (step === 'done') suAuth();
  }
  function suClose() { su.open = false; $('setup').hidden = true; syncModalState(); focusTerm(); refreshMeet(); }
  function suGo(step) { su.step = step; su.err = ''; su.termHint = false; renderSetup(true); if (step === 'prereq') suCheck(); else if (step === 'done') suAuth(); }
  // 마지막 단계: 로그인 상태를 다시 읽어(앱이 다시 시작돼 이전 점검 결과가 없다) 로그인 전이면 그렇게 말한다
  async function suAuth() {
    su.authOk = null; let r = null; try { r = await window.maru.setupPrereqs(); } catch (e) { r = null; }
    const a = r && Array.isArray(r.list) ? r.list.find((x) => x.id === 'auth') : null; su.authOk = a && a.status === 'ok' ? true : a && a.status === 'need' ? false : null; // 읽지 못한 것(unknown)은 안내하지 않는다
    if (su.step === 'done' && su.open) renderSetup(false);
  }
  // auto: 창으로 돌아왔을 때의 자동 재확인. 목록을 비우지 않고(깜박임 없이) 결과만 바꾼다
  async function suCheck(auto, force) {
    su.checking = true; su.auto = auto === true; su.lastAt = Date.now(); su.err = '';
    if (!su.auto) su.prereq = null;
    renderSetup(false);
    let r = null; try { r = await window.maru.setupPrereqs(force === true); } catch (e) { r = null; }
    su.checking = false; su.termLock = false; su.lastAt = Date.now(); // 결과가 오면 터미널 단추를 다시 쓸 수 있다
    if (r && Array.isArray(r.list)) { su.prereq = r; su.err = ''; } else if (!su.auto) { su.prereq = null; su.err = T('su.prereq.failed'); }
    su.auto = false;
    if (su.step === 'prereq') renderSetup(false);
  }
  // 터미널 단추: main 이 명령을 정하고 확인 창에서 보여 준다(렌더러는 종류만 보낸다)
  async function suTerm(kind) {
    if (su.termBusy || su.termLock) return;
    if (su.fake) { su.err = T('setup.term.err.invalid'); renderSetup(false); return; }
    su.termBusy = true; su.err = ''; renderSetup(false);
    let r = null; try { r = await window.maru.setupTerminal(kind, lang); } catch (e) { r = null; }
    su.termBusy = false; su.lastAt = Date.now(); // 확인 창을 닫고 돌아온 포커스로 바로 다시 확인하지 않게
    const reason = r && r.reason;
    if (r && r.ok) { su.termHint = true; su.termLock = true; } // 다음 확인 결과가 올 때까지 두 번째 터미널을 열지 못하게
    else if (reason !== 'cancelled') su.err = T(['invalid', 'prereq', 'write', 'launch'].includes(reason) ? 'setup.term.err.' + reason : 'setup.term.err.launch');
    renderSetup(false);
  }
  // 아직 못 갖춘 행이 있는가(로그인처럼 막지 않는 행도 포함)
  const suPending = () => !!(su.prereq && su.prereq.list.some((x) => x.status === 'missing' || x.status === 'need'));
  // 창으로 돌아오면(포커스) 못 갖춘 도구가 있을 때 다시 확인한다: 1.5초 안 중복·확인 중에는 건너뜀
  window.addEventListener('focus', () => {
    if (su.open && su.step === 'prereq' && !su.checking && !su.fake && su.prereq && suPending() && Date.now() - su.lastAt >= 1500) suCheck(true);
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
  function suBtn(label, cls, fn, disabled) { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.disabled = !!disabled; b.addEventListener('click', fn); return b; }
  function renderSetup(focusFirst) {
    const cur = SU_STEPS.indexOf(su.step);
    const ol = $('su-steps'); ol.replaceChildren();
    SU_STEPS.forEach((k, i) => {
      const st = i < cur ? 'done' : i === cur ? 'current' : 'pending';
      const li = el('li', st); if (st === 'current') li.setAttribute('aria-current', 'step');
      li.append(el('span', '', (i + 1) + '. ' + T('su.step.' + k)), el('span', 'st', T('su.state.' + st)));
      ol.append(li);
    });
    const body = $('su-body'); body.replaceChildren();
    const row = el('div', 'btn-row');
    const err = () => { const e = el('div', 'su-err', su.err); e.setAttribute('role', 'alert'); return e; };
    if (su.step === 'lang') {
      body.append(el('h2', '', T('su.step.lang')), el('p', '', T('su.lang.hint')), suSeg());
      const lab = el('label', 'field'); lab.append(el('span', 'lbl', T('ob.name.label')));
      const inp = el('input'); inp.type = 'text'; inp.maxLength = 40; inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = su.name; inp.id = 'su-name';
      inp.addEventListener('input', () => { su.name = inp.value; });
      lab.append(inp); body.append(lab, el('div', 'hint', T('ob.name.hint')), err());
      const next = () => { const n = Lib.cleanName(su.name); if (!n) { su.err = T('su.err.name'); renderSetup(false); $('su-name').focus(); return; } su.name = n; suGo('prereq'); };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); next(); } });
      row.append(suBtn(T('su.next'), 'primary', next));
    } else if (su.step === 'prereq') {
      body.append(el('h2', '', T('su.step.prereq')), el('p', '', T('su.prereq.intro')));
      const list = el('div', 'su-list');
      if (su.checking && !su.prereq) list.append(el('p', '', T('su.prereq.checking')));
      const claudeSt = ((su.prereq && su.prereq.list.find((y) => y.id === 'claude')) || {}).status;
      for (const x of (su.prereq && su.prereq.list) || []) {
        const r = el('div', 'su-row'); const rt = el('div', 'rt');
        rt.append(el('span', '', T('prereq.name.' + x.id) + (x.detail ? ' ' + x.detail : '')), el('span', 'pill ' + (x.status === 'ok' ? 'ok' : x.status === 'unknown' ? 'unknown' : 'need'), T('prereq.status.' + x.status)));
        r.append(rt);
        if (x.how) r.append(el('div', 'how', T(x.how)));
        const acts = [];
        if (x.id === 'claude' && x.status === 'missing') acts.push(suBtn(T('setup.term.install'), 'primary', () => suTerm('install-claude'), su.termBusy || su.termLock), suBtn(T('setup.term.guide'), 'ghost', () => { window.maru.setupOpenGuide().catch(() => {}); }));
        else if (x.id === 'claude' && x.status === 'need') acts.push(suBtn(T('setup.term.guide'), 'ghost', () => { window.maru.setupOpenGuide().catch(() => {}); }));
        else if (x.id === 'auth' && x.status !== 'ok' && claudeSt === 'ok') acts.push(suBtn(T('setup.term.login'), 'primary', () => suTerm('login'), su.termBusy || su.termLock));
        if (acts.length) { const a = el('div', 'su-act'); a.append(...acts); r.append(a); }
        list.append(r);
      }
      body.append(list);
      if (su.termHint && suPending()) body.append(el('div', 'hint', T('setup.term.hint')));
      const lst = (su.prereq && su.prereq.list) || [];
      const au = lst.find((x) => x.id === 'auth'); const cl = lst.find((x) => x.id === 'claude');
      if (au && au.status === 'need' && cl && cl.status === 'ok') body.append(el('div', 'hint', T('su.prereq.authNote'))); // 막지는 않는다(API 키 등 다른 방법도 있다)
      if (su.prereq && !su.prereq.ready) body.append(el('div', 'hint', T('su.prereq.blocked'))); // ready 는 auth 를 보지 않는다: 필수 도구가 빠졌을 때만
      body.append(err());
      row.append(suBtn(T('su.back'), 'ghost', () => suGo('lang')), suBtn(T('su.prereq.recheck'), '', () => suCheck(false, true), su.checking && !su.auto), suBtn(T('su.next'), 'primary', () => suGo('home'), (su.checking && !su.auto) || !(su.prereq && su.prereq.ready)));
    } else if (su.step === 'home') {
      body.append(el('h2', '', T('su.home.title')));
      const ul = el('ul'); for (const k of ['su.home.l1', 'su.home.l2', 'su.home.l3', 'su.home.l4']) ul.append(el('li', '', T(k)));
      body.append(ul);
      if (su.busy) { const w = el('p', '', T('su.home.working')); w.setAttribute('role', 'status'); body.append(w); }
      body.append(err());
      if (su.blocked) body.insertBefore(el('div', 'su-err', T('su.err.' + su.blocked)), row);
      row.append(suBtn(T('su.back'), 'ghost', () => suGo('prereq'), su.busy), suBtn(T('su.home.create'), 'primary', suCreateHome, su.busy || !!su.blocked));
    } else if (su.step === 'connect') {
      body.append(el('h2', '', T('su.connect.title')), el('p', '', T('su.connect.intro')), el('p', 'hint', T('su.connect.laterNote')), err());
      row.append(suBtn(T('su.connect.later'), 'ghost', suLater, su.busy), suBtn(T('su.connect.preview'), 'primary', suConnect, su.busy));
    } else {
      body.append(el('h2', '', T('su.done.title')), el('p', '', T('su.done.textMeet')), el('p', 'hint', T('su.done.textHome')));
      if (su.authOk === false) body.append(el('div', 'hint', T('su.done.authCheck')));
      if (su.later) body.append(el('p', 'hint', T('su.done.later')));
      row.append(suBtn(T('su.done.skip'), 'ghost', () => suFinish(false)), suBtn(T('su.done.meet'), 'primary', () => suFinish(true)));
    }
    body.append(row);
    if (focusFirst) { const f = body.querySelector('input, .btn.primary'); if (f) f.focus(); }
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
  async function suConnect() {
    if (su.busy || su.fake) return;
    su.busy = true; renderSetup(false);
    let ok = false; try { ok = await installDialogs(() => {}); } catch (e) { ok = false; }
    su.busy = false;
    if (ok) { suUnfinished = false; suGo('done'); } else { su.err = ''; renderSetup(false); }
  }
  async function suLater() {
    if (su.fake) return;
    try { await window.maru.setupConnectLater(); } catch (e) { /* 다음 실행에서 다시 보인다 */ }
    su.later = true; suGo('done'); su.later = true; renderSetup(false);
  }
  async function suFinish(meet) {
    if (su.fake) return;
    try { await window.maru.setupFinish(); } catch (e) { /* 무시 */ }
    suClose();
    if (meet) startMeet();
  }

  // ---- 첫 만남 배너·시작 ----
  async function refreshMeet() {
    let r = null; try { r = await window.maru.meetGet(); } catch (e) { r = null; }
    $('meet-banner').hidden = !(r && r.show) || su.open;
  }
  let meetPending = false; // 확인 창이 떠 있는 동안 다시 누르지 못하게
  async function startMeet() {
    if (!activeId || modalOpen() || meetPending) return;
    meetPending = true; $('meet-start').disabled = true;
    let r = null; try { r = await window.maru.meetStart(activeId); } catch (e) { r = null; } finally { meetPending = false; $('meet-start').disabled = false; }
    if (r && r.reason === 'busy') return;
    if (r && r.ok) { flashNote(T('meet.note.ok')); refreshMeet(); termOpenFocus(); return; }
    const reason = r && r.reason;
    if (reason === 'cancel') return;
    const why = r && ['bracketed', 'claude-up', 'quiet'].includes(r.why) ? ' (' + T('meet.why.' + r.why) + ')' : ''; // 어느 조건에서 기다리는지(진단)
    flashNote(T(reason === 'not-maru' ? 'meet.note.not-maru' : reason === 'setup' ? 'meet.note.setup' : reason === 'not-ready' || reason === 'no-term' || reason === 'shell' ? 'meet.note.not-ready' : 'meet.note.fail') + (reason === 'not-ready' ? why : ''));
  }
  $('meet-start').addEventListener('click', startMeet);
  $('meet-dismiss').addEventListener('click', async () => { try { await window.maru.meetDismiss(); } catch (e) { /* 무시 */ } $('meet-banner').hidden = true; });
  window.maru.onMeet(() => { if (profile && !su.open) startMeet(); });

  // ---- 시작 ----
  async function boot() {
    let init = null;
    try { init = await window.maru.getProfile(); } catch (e) { init = null; }
    if (init) {
      version = init.version || '';
      profile = init.profile || null;
      homeManaged = init.managed === true;
      homeNotice = init.homeNotice === 'failed' || init.homeNotice === 'newer' ? init.homeNotice : null;
      lang = I18N.isLang(profile && profile.lang) ? profile.lang : (I18N.isLang(init.defaultLang) ? init.defaultLang : 'ko');
      if (I18N.isLang(init.uiLang)) lang = init.uiLang; // 시험 전용(MARU_APP_LANG, 개발 실행 + MARU_APP_UI=memory|memgraph): 프로필·설정은 바꾸지 않고 화면 언어만
      if (init.uiUnsorted === true) unsortedOpen = true; // 시험 전용(MARU_APP_UNSORTED=open)
      if (init.uiDoneOpen === true) doneOpen = true; // 시험 전용(MARU_APP_DONE=open)
    }
    applyStatic();
    initCols(init); initRead(init);
    if (homeNotice) { $('home-warn').textContent = T('home.warn.' + homeNotice); $('home-warn').hidden = false; }
    renderBusy('none');
    tickClock(); setInterval(tickClock, 15000);
    let sg = null; try { sg = await window.maru.setupGet(); } catch (e) { sg = null; }
    suUnfinished = !!(sg && sg.unfinished);
    if (sg && sg.needed) suOpen(sg.fake ? sg.step : sg.stage === 'connect' ? 'connect' : 'lang', sg.fake, sg.blocked);
    else if (init && init.uiOpen === 'welcome') { openNameDialog('onboard'); showWelcome('하나'); } // 시험 전용(MARU_APP_UI=welcome): 저장 없이 환영 단계를 연다
    else if (!profile) openNameDialog('onboard');
    else if (init && init.uiOpen === 'menu') openMenu();
    else if (init && init.uiOpen === 'settings') openSettings();
    else if (init && init.uiOpen === 'update') openUpdate('menu');
    else if (init && init.uiOpen === 'squadnew') openSquadNew(); // 시험 전용(MARU_APP_UI=squadnew): 화면 확인용
    window.maru.updateNotice().then((n) => { if (n) { updNotice = n; $('upd-dot').hidden = false; } }).catch(() => {});
    syncWs().then(poll).then(() => { if (init && init.uiOpen === 'subnew') { const m = wsList.find((w) => w.sub === true); if (m) openSub(m.id, true); } if (init && init.uiOpen === 'project') openFirstProject(); if (init && init.uiOpen === 'day' && typeof init.uiDay === 'string') { devDayOpen = init.uiDayOpen === true; showDay(init.uiDay, 'title'); } if (init && (init.uiOpen === 'memory' || init.uiOpen === 'memgraph')) openMemory(init.uiOpen === 'memgraph' ? 'graph' : 'list'); if (init && init.uiOpen === 'memgraph' && I18N.isLang(init.uiLangSwitch)) setTimeout(() => { lang = init.uiLangSwitch; relabel(); }, 1500); // 시험 전용(MARU_APP_LANGSWITCH): 저장 없이 언어를 바꿔 relabel 경로를 확인
    if (init && init.uiOpen === 'memtoast') memToastShow([{ slug: 'dry-run-first', type: 'feedback', name: 'dry-run-first', titles: { ko: '먼저 시험 실행', en: 'Dry run first' } }, { slug: 'recipe-import-script', type: 'project', name: 'Recipe import script', titles: { ko: '', en: '' } }], 0); // 시험 전용: 지어낸 기억 알림(사라지지 않는다)
    if (init && init.uiOpen === 'past') openPast(); // 시험 전용(MARU_APP_UI=past): 지난 대화 창을 연 채로 둔다
    if (init && init.uiOpen === 'memupd') { memUpdList = [{ at: Date.now() - 240000, item: { slug: 'dry-run-first', type: 'feedback', name: 'dry-run-first', titles: { ko: '먼저 시험 실행', en: 'Dry run first' } } }]; memUpdShow(0); } // 시험 전용(MARU_APP_UI=memupd): 회고 완료 알림(사라지지 않는다)
    if (init && init.uiOpen === 'memgraph' && (init.uiMemZoom || init.uiMemSel || init.uiMemHover)) setTimeout(() => memView.devPose({ zoom: Number(init.uiMemZoom) || 0, sel: init.uiMemSel === true, hover: init.uiMemHover === true }), 600); if (init && init.uiOpen === 'inbox') { setNotifsOpen(true); $('inbox').scrollIntoView({ block: 'end' }); } if (init && (init.uiOpen === 'wsmenu' || init.uiOpen === 'wsrename' || init.uiOpen === 'wsdrag')) openWsDev(init.uiOpen); }); // 시험 전용(MARU_APP_UI=project): 화면 확인용으로 상세를 연 채 둔다
    setInterval(poll, 1000);
    setInterval(() => { refreshCal(); if (detailOpen && detailMode === 'day') fetchDay(false); }, 5000); // 일지·회고·일정은 main 이 읽어 둔 캐시를 가볍게 다시 묻는다
    refreshMeet(); setInterval(refreshMeet, 30000);
    setInterval(() => { if (lastPanels) renderInbox(lastPanels.inbox); }, 30000); // 상대 시각(N분 전)을 갱신
    setInterval(syncWs, 1000); // 상태 파일은 이벤트가 없으므로 주기적으로 읽는다
  }
  boot();
})();
