'use strict';
// @MX:NOTE 렌더러 사이드 패널·설정·갱신 부분(renderer-read.js 다음에 실린다)
// @MX:SPEC docs/specs/reading-view.md
  function initRead(init) {
    if (colsStore) { try { readStore = Lib.readStoreStart(Lib.readParseStore(localStorage.getItem(Lib.READ_STORE_KEY))); } catch (x) { readStore = {}; } } // 스모크·가짜 화면(colsStore 거짓)에서는 읽지도 쓰지도 않는다
    if (colsStore) { try { startOffNow = Lib.startOff(localStorage.getItem(Lib.START_KEY)); roleSt = Lib.roleLoad(localStorage.getItem(Lib.ROLE_KEY)); } catch (x) { startOffNow = false; } } // 새 시작 화면 끄기(reading-view R51)와 직군 저장값(R54)
    const m = init && typeof init.uiOpen === 'string' ? init.uiOpen : '';
    prevDevN = m === 'readfiles' && Number.isInteger(init.prevN) ? init.prevN : -1; // 시험 전용(readfiles): 목록을 받은 뒤 이 번호의 파일을 미리보기로 연다(-2 는 목록 보기)
    if (m === 'read' || m === 'readfiles' || m === 'readbg' || m === 'readmermaid' || m === 'readmermaidbig' || m === 'readrail' || m === 'readwait' ||m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurf' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx' || m === 'readempty' || m === 'start' || m === 'readcmd' || m === 'readatt' || m === 'readghost' || m === 'readlive' || m === 'readsurflive' || m === 'readlivedone' || m === 'readbusy' || m === 'readqueue' || m === 'readstop' || m === 'readended' || m === 'readfill' || m === 'readhold' || m === 'readpaste' || m === 'readpasteopen' || m === 'readdrop' || m === 'readask' || m === 'readasked' || m === 'readmenu' || m === 'readsurvey' || m === 'spacesread' || m === 'spacesmeetread') readDevDefault = { on: true, w: Lib.READ_TERM_DEFAULT, rail: m !== 'readhold' && m !== 'read' && m !== 'readmermaid' && m !== 'readmermaidbig' && m !== 'readask'&& m !== 'readasked' && m !== 'readsurf' && m !== 'readsurftop' && m !== 'readsurfwx' && m !== 'readsurfpx' && m !== 'readsurfste' && m !== 'readsurfsteopen' && m !== 'readfill' && m !== 'readpaste' && m !== 'readpasteopen' && m !== 'readdrop' }; // 시험 전용: 저장값이 없는 작업 공간은 켜진 채로
    else if (!colsStore) readDevDefault = { on: false, w: Lib.READ_TERM_DEFAULT, rail: false }; // 스모크·다른 가짜 화면은 새 기본값(읽기 화면 켜짐)을 따르지 않고 예전 화면 그대로 둔다
    if (m === 'layout') readDevDefault = { on: true, w: Lib.READ_TERM_DEFAULT, rail: true }; // 시험 전용(MARU_APP_UI=layout): 화면 배치 캡처. 읽기 화면이 칼럼에 보인다
    readDevWait = m === 'readwait'; readDevLive = m === 'readlive' || m === 'readsurflive'; readDevBusy = m === 'readbusy' || m === 'readstop' || m === 'readqueue'; readDevQueue = m === 'readqueue'; readDevStop = m === 'readstop'; readDevMmBig = m === 'readmermaidbig'; readDevSend = m === 'read' || m === 'readmermaid' || m === 'readmermaidbig' || m === 'readrail' || m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurf' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx' || m === 'readempty' || m === 'start' || m === 'readcmd' || m === 'readatt' || m === 'readghost' || m === 'readfill' || m === 'readpaste' || m === 'readpasteopen' || m === 'readdrop' || m === 'readask' || m === 'readasked' || m === 'spacesread' || m === 'spacesmeetread'; readDevAsk = m === 'readask'; readDevMenu = m === 'readmenu'; readDevPerm = m === 'readperm' || m === 'readpermpart'; readDevPermPart = m === 'readpermpart'; readDevSurvey = m === 'readsurvey'; readDevDropShow = m === 'readdrop'; if (readDevDropShow) setReadDrop(false); readDevFill = m === 'readfill'; readDevHold = m === 'readhold'; readDevPaste = m === 'readpaste' || m === 'readpasteopen'; readDevPasteOpen = m === 'readpasteopen'; readDevGhost = m === 'readghost'; readDevCmd = m === 'readcmd'; readDevAtt = m === 'readatt'; readDevSteOpen = m === 'readsurfsteopen'; readDevTop = m === 'readsurfste' || m === 'readsurfsteopen' || m === 'readsurftop' || m === 'readsurfwx' || m === 'readsurfpx';
    applyReadLayout();
  }

  // ---- 작업 공간 목록 ----
  let wsSeq = 0; let wsKey = null; const shownWsNotes = new Set();
  const stateKey = (s) => (['busy', 'idle', 'waiting', 'exited', 'pending', 'unavailable', 'unknown', 'turnEnded'].includes(s) ? s : 'none');
  let wsCollapsedIds = []; // 접어 둔 부모 작업 공간의 고정 id(main 이 화면 상태 파일에 저장)
  async function syncWs() {
    const my = ++wsSeq;
    let r = null; try { r = await window.maru.getWorkspaces(); } catch (x) { r = null; }
    if (!r || !Array.isArray(r.list) || my !== wsSeq) return; doneList = r.list.filter((w) => w && w.done === true); r.list = r.list.filter((w) => !(w && w.done === true)); // 완료한 하위 세션은 작업 공간 목록·터미널에서 빼고 「완료」 묶음에만 그린다
    const prev = activeId;
    const ids = new Set(r.list.map((w) => w.id));
    readSnapPrune(ids);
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
    renderWs(); spSync(); renderDone(); readDoneSync(); sbParentGone();
    if (activeId !== prev || fresh.some((e) => e.id === activeId)) { closeDetail(false); showActive(true); } // 상세가 터미널을 가린 채로는 xterm 을 열지 않는다(숨은 컨테이너에서 open 금지)
    ensureStarted(terms.get(activeId));
    readHoldTick(); readCmdTick();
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
    if (n.kind === 'subskip' || n.kind === 'start-stuck' || n.kind === 'start-resumed') return T('child.note.' + n.kind, { title: String(n.title || '') });
    if (n.kind === 'prefill') return T('child.note.prefill');
    if (n.kind === 'held' || n.kind === 'told' || n.kind === 'tell-queued' || n.kind === 'auto-done' || n.kind === 'lead-done' || n.kind === 'self-done' || n.kind === 'self-done-fail') return T('child.note.' + n.kind, { title: String(n.title || ''), why: T('tell.why.' + (Lib.TELL_WHYS.includes(n.why) ? n.why : 'busy')) }); // told·tell-queued: 이어 지시를 보냈다·까닭과 함께 대기 중이다, auto-done: 조용해진 하위 세션을 완료로 옮겼다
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
    const focusRow = () => { const r = wsRows().find((n) => n.dataset.id === ed.id); const t = r && r.querySelector('.ws-main'); if (t) t.focus(); else focusTerm(); };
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
      const r = wsRows().find((n) => n.dataset.id === m.id); const t = r && r.querySelector('.ws-main'); if (t) t.focus(); else focusTerm();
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
      mk('breed', T('ws.menu.breed'), () => { closeWsMenu(false); openBreed(id); }), // 마루 작업 공간도 바꿀 수 있다(D-8)
      mk('reveal', T('ws.reveal'), () => { closeWsMenu(true); wsRevealNow(id); }),
      ...(w.sub === true ? [mk('sub', T('sub.open.aria'), () => { closeWsMenu(false); openSub(id, false); })] : []), // 이 마루 작업 공간 아래에 하위 세션을 직접 연다(띠의 + 는 그대로 새 작업 공간)
      ...(wsList.some((x) => x.parentId === id) ? [mk('fold', T(wsCollapsedIds.includes(id) ? 'ws.expand.aria' : 'ws.collapse.aria', { title: w.title }), async () => {
        closeWsMenu(false);
        try { await window.maru.setWsCollapsed(id, !wsCollapsedIds.includes(id)); } catch (e) { /* 무시 */ }
        await syncWs();
      })] : []),
      ...(w.trusted === true ? [mk('forget', T('ws.menu.forget'), async () => { // 이 폴더는 마루가 요청해도 다시 확인 창을 띄운다(폴더는 main 이 그 작업 공간에서 구한다)
        closeWsMenu(false);
        try { await window.maru.forgetChildDir(id); } catch (e) { /* 다음 갱신에서 반영 */ }
        await syncWs();
      })] : []),
      ...(w.kidOf === true ? [mk('done', T('ws.menu.done'), () => { closeWsMenu(false); doneMove(id); })] : []), // 하위 세션: 완료 묶음으로 옮긴다(일하는 중이면 main 이 거부한다)
      mk('remove', T('ws.menu.remove'), async () => {
        closeWsMenu(false);
        let r = null; try { r = await window.maru.closeWorkspace(id); } catch (e) { r = null; }
        await syncWs();
        if (!r || !r.ok) { const row = wsRows().find((n) => n.dataset.id === id); const t = row && row.querySelector('.ws-main'); if (t) t.focus(); } // 취소했으면 원래 행으로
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
    if (mode === 'wsdrag') { const mark = () => { const rs = wsRows(); if (rs[1]) rs[1].classList.add('grip-on'); const t = rs[3] || rs[rs.length - 1]; if (t && t !== rs[1]) t.classList.add('drop-before'); }; mark(); new MutationObserver(mark).observe($('workspaces'), { childList: true }); return; } // 시험 전용: 둘째 행에 끌기 손잡이, 넷째 행 위에 놓을 자리 선(목록을 다시 그려도 유지)
    const row = wsRows()[1]; if (!row) return;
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
    doWsReorder(id, before).then(() => { const r = wsRows().find((n) => n.dataset.id === id); const b = r && r.querySelector('.ws-main'); if (b) b.focus(); });
  });
  // 띠 아이콘 이름 말풍선: 마우스를 올리면 300ms 뒤, 키보드 포커스는 바로 오른쪽에 뜬다. 글은 textContent, 읽어 주는 글은 aria-label 이 맡는다
  let wsTipTimer = null; let wsTipFor = null;
  function wsTipHide() { clearTimeout(wsTipTimer); wsTipTimer = null; wsTipFor = null; const t = $('ws-tip'); if (t) t.hidden = true; }
  function wsTipShow(btn) {
    if (!btn || !btn.isConnected || !btn.dataset.tip || modalOpen() || wsDrag || wsEdit || wsMenu || railExpanded()) return; // 펼친 띠에는 이름이 보이므로 말풍선을 띄우지 않는다
    let t = $('ws-tip');
    if (!t) { t = el('div', 'ws-tip'); t.id = 'ws-tip'; t.setAttribute('role', 'tooltip'); t.setAttribute('aria-hidden', 'true'); t.hidden = true; document.body.append(t); }
    t.textContent = btn.dataset.tip; t.hidden = false; wsTipFor = btn;
    const q = btn.getBoundingClientRect(); const r = t.getBoundingClientRect();
    t.style.left = Math.round(q.right + 8) + 'px'; t.style.top = Math.round(Math.max(4, Math.min(q.top + q.height / 2 - r.height / 2, window.innerHeight - r.height - 4))) + 'px';
  }
  (function wsTipInit() {
    const box = $('workspaces'); const pick = (e) => (e.target && e.target.closest ? e.target.closest('.ws-main') : null);
    box.addEventListener('mouseover', (e) => { const b = pick(e); if (!b || b === wsTipFor) return; wsTipHide(); wsTipTimer = setTimeout(() => wsTipShow(b), 300); });
    box.addEventListener('mouseout', (e) => { const b = pick(e); if (b && !b.contains(e.relatedTarget)) wsTipHide(); });
    box.addEventListener('focusin', (e) => { const b = pick(e); if (b && b.matches(':focus-visible')) { wsTipHide(); wsTipShow(b); } }); // 마우스로 누른 포커스는 띄우지 않는다(호버 300ms 규칙)
    box.addEventListener('focusout', wsTipHide);
    box.addEventListener('mousedown', wsTipHide); box.addEventListener('contextmenu', wsTipHide); box.addEventListener('dragstart', wsTipHide); box.addEventListener('scroll', wsTipHide);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') wsTipHide(); }, true);
    window.addEventListener('blur', wsTipHide); window.addEventListener('resize', wsTipHide);
  })();
  const wsCnoteSeen = new Map(); let wsCnoteTimer = null; // 이미 알린 하위 세션 알림(작업 공간 id -> 글). 같은 알림을 다시 그릴 때마다 띄우지 않는다
  function renderWs() {
    if (wsDrag) { wsDragPend = true; return; } const wsList = spVisible(spAllWs()); // 끄는 동안은 다시 그리지 않는다(끝난 뒤 endWsDrag). 칸: 띠에는 지금 칸의 작업 공간만
    if (wsEdit && !wsList.some((w) => w.id === wsEdit.id)) wsEdit = null; // 편집하던 작업 공간이 사라졌다
    const key = JSON.stringify([wsList, activeId, lang, wsCollapsedIds, wsEdit ? wsEdit.id : null, new Date().getDate()]); // 날짜가 바뀌면 시각 표지(어제·M/D)를 다시 그린다
    if (key === wsKey) return;
    if (wsTipFor && !(document.activeElement && document.activeElement === wsTipFor)) wsTipHide(); // 행을 실제로 새로 그릴 때만 마우스 말풍선은 거둔다(포커스 말풍선은 refocus 가 다시 띄운다)
    if (wsEdit && wsEdit.composing) return; // 한글 조합 중에는 입력칸을 바꿔 끼우지 않는다(조합이 끊긴다). wsKey 를 갱신하지 않았으니 다음 주기에 다시 그린다
    wsKey = key;
    const box = $('workspaces');
    const f = document.activeElement;
    const fr = f && box.contains(f) ? f.closest('.ws') : null;
    const refocus = fr && !(wsEdit && f === wsEdit.input) ? { id: fr.dataset.id, b: f.classList.contains('ws-badge') ? '.ws-badge' : f.classList.contains('ws-fold') ? '.ws-fold' : '.ws-main' } : null;
    if (wsMenu && !wsList.some((w) => w.id === wsMenu.id)) closeWsMenu(false); // 메뉴는 행에 붙어 있지 않으므로 목록을 다시 그려도 열어 둔다(상태가 바뀔 때마다 닫히면 고를 수 없다). 그 작업 공간이 사라졌을 때만 닫는다
    let edit = null; // 편집 중인 입력칸의 값·선택 범위는 다시 그리기 전에 붙잡아 둔다
    if (wsEdit && wsEdit.input) { edit = { value: wsEdit.input.value, s: wsEdit.input.selectionStart, e: wsEdit.input.selectionEnd, d: wsEdit.input.selectionDirection, focus: document.activeElement === wsEdit.input }; wsEdit.busy = true; }
    box.replaceChildren(); // (크롬은 포커스 있는 요소를 떼어낼 때 blur 를 보낸다: busy 동안은 확정하지 않는다)
    const nums = numberMap();
    const titleOf = new Map(wsList.map((w) => [w.id, w.title]));
    const grp = new Map(Lib.hierarchyOrder(wsList).map((x) => [x.id, x.depth === 1 ? x.parentId : '']));
    const lastOf = new Map(); for (const w of wsList) if (w.parentId) lastOf.set(w.parentId, w.id);
    let cnoteNew = null;
    const rg = new Map(Lib.railGroups(wsList, wsCollapsedIds, activeId).map((g) => [g.id, g])); const grpEls = new Map(); // 묶음(app-shell R19 (1)): 보이는 하위가 있는 부모와 그 하위를 .ws-grp 하나에 담는다
    for (const w of wsList) {
      const kid = !!w.parentId && titleOf.has(w.parentId);
      if (kid && wsCollapsedIds.includes(w.parentId) && w.id !== activeId) continue; // 접힌 부모의 하위 세션은 숨긴다(활성이면 보인다)
      const on = w.id === activeId; const ux = w.ux || w.state; const k = stateKey(ux);
      const hid = rg.has(w.id) ? rg.get(w.id).hidden : []; // 접혀 숨은 하위 세션의 신호를 부모 아이콘에 올린다(대기가 안 읽음보다 앞선다)
      const hsig = hid.length ? Lib.railSignal(wsList.filter((x) => hid.includes(x.id))) : '';
      const sbk = hsig === 'waiting' ? 'waiting' : k; // 상태 점의 모양. 글·읽어 주는 상태는 부모 자신의 k 그대로
      const unr = !!w.unread || hsig === 'unread';
      const row = el('div', 'ws' +(on ? ' active' : '') + (w.sub === true ? ' hassub' : '') + (kid ? ' kid' + (lastOf.get(w.parentId) === w.id ? ' last' : '') : '') + (w.flash ? ' flash' : '') + (unr ? ' unread' : '')); row.dataset.id = w.id; row.setAttribute('role', 'listitem');
      row.dataset.group = grp.get(w.id) || ''; // 형제 묶음(최상위 '' / 부모 id)
      if (!wsEdit) row.draggable = true; // 이름을 바꾸는 중에는 끌 수 없다(띠에서는 끌어 순서를 바꾼다. 접기·펼치기는 .ws-fold 단추와 우클릭 메뉴)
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
      const tqOk = !!(w.tq && Number.isInteger(w.tq.n) && w.tq.n > 0 && Lib.TELL_WHYS.includes(w.tq.why)); const pvOk = !tqOk && !comp && !['waiting', 'exited', 'unavailable'].includes(k) && w.preview && (w.preview.role === 'user' || w.preview.role === 'assistant') && typeof w.preview.text === 'string' && w.preview.text !== '';
      if (pvOk || tqOk) l2.classList.add('haspv'); if (tqOk) l2.append(el('span', 'pv tq', '· ' + T('ws.tell.wait', { n: w.tq.n, why: T('tell.why.' + w.tq.why) }))); // 기다리는 이어 지시: 마지막 말 자리에 「지시 대기 n · 까닭」
      if (pvOk && w.preview.role === 'user') l2.append(el('span', 'pv pvy', '· ' + T('ws.you')));
      if (pvOk) l2.append(el('span', 'pv', (w.preview.role === 'user' ? '' : '· ') + Array.from(w.preview.text).slice(0, Lib.TALK_PREVIEW_MAX).join(''))); // 외부에서 온 글: textContent 로만(el 의 text 인자)
      else l2.append(el('span', 's', '· ' + w.path)); // 마지막 말이 없거나 숨기는 상태: 폴더 경로
      if (num) (pvOk ? l1 : l2).append(kbdHint(num));
      c.append(l1, l2);
      const extra = []; // 띠에는 줄 정보가 없으므로 title·aria-label 에 넣는다(외부에서 온 글은 속성 값으로만)
      if (w.noask === true) extra.push(T('ws.noask') + ' — ' + T('ws.noask.tip')); // 확인 없이 열린 작업 공간: 사용자가 한 번 선택할 때까지 남는다
      if (w.project) extra.push(String(w.project));
      if (w.team && typeof w.team.name === 'string' && w.team.name) extra.push(T('ws.team.aria', { name: w.team.name })); // 이 하위 세션은 그 팀의 총괄로 돌아간다
      if (w.loc) extra.push(T('ws.loc', { name: w.loc })); // 훅이 알려 준 현재 위치(다를 때만)
      if (Array.isArray(w.subs) && w.subs.length) extra.push(T('ws.sub', { names: w.subs.join(', ') }));
      const cn = childNoteText(w.cnote);
      if (cn) { if (wsCnoteSeen.get(w.id) !== cn) { wsCnoteSeen.set(w.id, cn); cnoteNew = { id: w.id, text: cn }; } } else wsCnoteSeen.delete(w.id);
      if (!editing) main.setAttribute('aria-label', main.getAttribute('aria-label') + extra.map((s) => ' · ' + s).join('') + (cn ? ' · ' + cn : ''));
      if (num && !editing) main.setAttribute('aria-keyshortcuts', 'Meta+' + num);
      const dw = el('span', 'dw'); const dg = el('span', 'dog'); dg.setAttribute('aria-hidden', 'true');
      const dsv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); dsv.setAttribute('viewBox', '0 0 24 24'); dsv.setAttribute('focusable', 'false');
      const dus = document.createElementNS('http://www.w3.org/2000/svg', 'use'); dus.setAttribute('href', '#dog-' + Lib.dogBreed(w)); dg.dataset.breed = Lib.dogBreed(w);
      dsv.append(dus); dg.append(dsv); dw.append(dg);
      if (sbk === 'busy') { const rg = el('span', 'ring'); rg.setAttribute('aria-hidden', 'true'); dw.append(rg); } // 작업 중: 얼굴 둘레를 도는 보라 빛줄기(움직임 줄이기에서는 숨기고 모서리 배지를 쓴다)
      const sb = el('span', 'sb ' + sbk); sb.setAttribute('aria-hidden', 'true'); dw.append(sb);
      if (w.noask === true) { const nk = el('span', 'na'); nk.setAttribute('aria-hidden', 'true'); dw.append(nk); } // 아이콘 왼쪽 위 작은 표지(--warn)
      if (!editing && lastOf.has(w.id)) wsFoldAttach(row, main, w, wsList.filter((x) => x.parentId === w.id).length); // 하위가 있는 부모: 접기 단추(aria-expanded 는 단추에 둔다). main 은 아직 row 에 붙기 전이라 단추가 앞에 놓인다
      if (hsig && !editing) main.setAttribute('aria-label', main.getAttribute('aria-label') + ' · ' + T('ws.kids.signal.aria', { n: hid.length }));
      main.append(dw); if (editing) main.append(c); else { const rn = el('span', 'rn', w.title); rn.setAttribute('aria-hidden', 'true'); main.append(rn); if (num) main.append(kbdHint(num)); } // 펼친 띠의 이름·⌘숫자(접힌 띠에서는 CSS 가 숨긴다)
      // 띠에는 아이콘만 둔다. 이름·상태·마지막 말은 title·aria-label 로 읽힌다(이름 편집 중에만 입력칸이 있는 c 를 붙인다)
      if (!editing) {
        main.dataset.tip = w.title + ' · ' + T('agent.' + k) + (main.dataset.fold ? ' · ' + main.dataset.fold : ''); // 이름 말풍선(#ws-tip)의 글. title 속성은 쓰지 않는다(브라우저 말풍선과 겹침): 풀이는 aria-label 에 있다
        if (ux === 'unknown') main.setAttribute('aria-label', main.getAttribute('aria-label') + ' — ' + T('agent.unknown.sub'));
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
      if (kid && grpEls.has(w.parentId)) grpEls.get(w.parentId).append(row);
      else if (rg.has(w.id) && rg.get(w.id).boxed) { const gb = el('div', 'ws-grp'); gb.setAttribute('role', 'none'); gb.append(row); box.append(gb); grpEls.set(w.id, gb); }
      else box.append(row);
    }
    if (cnoteNew) { // 하위 세션 알림: 띠 옆에 잠깐 뜬다(role=status, 글은 textContent)
      const r = wsRows().find((n) => n.dataset.id === cnoteNew.id);
      let nt = $('ws-cnote');
      if (!nt) { nt = el('div', 'ws-cnote'); nt.id = 'ws-cnote'; nt.setAttribute('role', 'status'); nt.hidden = true; document.body.append(nt); }
      if (r) { const q = r.getBoundingClientRect(); nt.style.left = Math.round(q.right + 8) + 'px'; nt.style.top = Math.round(Lib.cnoteTop(q.top, ($('meet-banner').hidden ? null : $('meet-banner').getBoundingClientRect()), 8)) + 'px'; nt.textContent = cnoteNew.text; nt.hidden = false; clearTimeout(wsCnoteTimer); wsCnoteTimer = setTimeout(() => { nt.hidden = true; }, 8000); }
    }
    if (refocus) {
      const r = wsRows().find((n) => n.dataset.id === refocus.id);
      const t = r && r.querySelector(refocus.b);
      if (t) t.focus();
    }
    if (wsEdit) { // 새 입력칸에 포커스·선택 범위를 되돌린다. 입력칸이 없으면(행이 숨겨짐) 편집을 접는다
      if (wsEdit.input && wsEdit.input.isConnected) {
        const er = wsEdit.input.closest('.ws').getBoundingClientRect(); wsEdit.input.style.left = Math.round(er.right + 8) + 'px'; wsEdit.input.style.top = Math.round(er.top + er.height / 2 - 16) + 'px'; // 띠 안에는 입력칸이 들어갈 자리가 없다: 아이콘 오른쪽에 띄운다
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
    headSync();
    renderRc();
    if (repOpenId) repRefresh();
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
  // 창은 한 칸이다: 하위 세션과 예약의 대기 중인 보기를 모아 두고 Lib.consentSlot 이 고른 것만 연다
  let consentChildView = null; let consentSchedView = null;
  let consentShownAt = 0; let consentArmTimer = null;
  function syncConsent(v) {
    consentChildView = v && typeof v.token === 'string' && typeof v.folder === 'string' && typeof v.brief === 'string' ? v : null;
    consentShow();
  }
  function syncSchedConsent(v) {
    consentSchedView = v && typeof v.token === 'string' && Array.isArray(v.sources) && Array.isArray(v.links) ? v : null;
    consentShow();
  }
  function consentShow() {
    const shown = consentTok ? { kind: 'child', token: consentTok } : schedTok ? { kind: 'sched', token: schedTok } : null;
    if (!shown && (consentAnswering || schedAnswering)) return; // 방금 한 답이 main 에 닿기 전에는 새 창을 열지 않는다(같은 토큰을 다시 열지 않는다)
    const next = Lib.consentSlot(shown, consentChildView && consentChildView.token, consentSchedView && consentSchedView.token);
    if (shown && next && shown.kind === next.kind && shown.token === next.token) return;
    if (shown) { consentTok = null; schedTok = null; closeModal($('dlg-consent')); }
    if (next) (next.kind === 'child' ? openChildConsent : openSchedConsent)(next.kind === 'child' ? consentChildView : consentSchedView);
  }
  // 창을 새로 그린 뒤 잠깐 승인 단추를 잠근다(취소는 늘 된다)
  function armConsent() {
    const ok = $('cs-ok');
    consentShownAt = Date.now(); ok.disabled = true;
    clearTimeout(consentArmTimer);
    consentArmTimer = setTimeout(() => { ok.disabled = false; }, Lib.CONSENT_ARM_MS);
  }
  function openChildConsent(v) {
    const dlg = $('dlg-consent');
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
    armConsent(); $('cs-scroll').textContent = ''; // 맡길 내용을 끝까지 내리지 않아도 열 수 있다(사용자 요청). 처음 포커스가 취소라 Enter 로는 열리지 않는다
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
    consentChildView = null; // 남은 요청이 있으면(팀 목록이 바뀜) 다음 syncWs 가 다시 준다
    consentAnswering = null; // 돌아온 뒤에야 같은 토큰의 창(팀 목록이 바뀌어 다시 고르게 하는 경우)이 다시 열릴 수 있다
    syncWs();
  }
  $('cs-ok').addEventListener('click', () => { if ($('cs-ok').disabled || !Lib.consentArmed(consentShownAt, Date.now())) return; if (schedTok) answerSched('open'); else answerConsent('open'); });
  $('cs-cancel').addEventListener('click', () => { if (schedTok) answerSched('cancel'); else answerConsent('cancel'); });
  // ---- 예약 확인: 같은 창을 쓰고 팀 칸은 숨긴다. 검사를 마친 값은 main 이 보내며 textContent 로만 그린다. 하위 세션 확인이 먼저다 ----
  let schedTok = null; let schedAnswering = null;
  function schedWhen(days, times) { const d = Array.isArray(days) && days.length ? [1, 2, 3, 4, 5, 6, 0].filter((x) => days.includes(x)).map((x) => T('sched.dow.' + x)).join(T('sched.days.sep')) : T('sched.days.' + (days === 'weekdays' ? 'weekdays' : 'daily')); return T('sched.meta', { days: d, times: (Array.isArray(times) ? times : []).join(', ') }); } // 요일 배열은 월요일부터 「월·수·금」
  function schedDate(ms) { return ms ? fmtIntl(new Date(ms), { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : ''; }
  function schedBrief(v) {
    if (v.kind === 'brief') { // 아침 요약: 읽을 로컬 파일과 하는 일만 보인다
      const lines = ['[' + T('sched.dlg.inputs') + ']'];
      for (const k of Array.isArray(v.inputs) ? v.inputs : []) lines.push('· ' + T('sched.in.' + k));
      lines.push('', '[' + T('sched.dlg.brief.does') + ']', T('sched.dlg.brief.note'));
      return lines.join('\n');
    }
    const lines = ['[' + T('sched.dlg.sources') + ']'];
    for (const s of v.sources) { lines.push(s.company + ' (' + s.type + ')  ' + s.url); if (s.match) lines.push('    ' + T('sched.dlg.match', { match: s.match })); }
    if (v.links.length) { lines.push('', '[' + T('sched.dlg.links') + ']'); for (const l of v.links) lines.push(l.company + '  ' + l.url); }
    lines.push('', '[' + T('sched.dlg.criteria') + ']', v.criteria);
    return lines.join('\n');
  }
  function openSchedConsent(v) {
    const dlg = $('dlg-consent');
    schedTok = v.token;
    $('cs-title').textContent = T(v.replace ? 'sched.dlg.replace' : 'sched.dlg.new');
    $('cs-folder-k').textContent = T('sched.dlg.title'); $('cs-folder').textContent = v.title + ' (' + v.id + ')';
    $('cs-what-k').textContent = T('sched.dlg.when'); $('cs-what').textContent = schedWhen(v.days, v.times) + ' · ' + T('sched.meta.next', { when: schedDate(v.next) });
    const isBrief = v.kind === 'brief';
    $('cs-brief-k').textContent = T(isBrief ? 'sched.dlg.what.brief' : 'sched.dlg.what'); $('cs-brief').textContent = schedBrief(v);
    $('cs-count').textContent = isBrief ? T('sched.dlg.count.brief', { n: (v.inputs || []).length }) : T('sched.dlg.count', { n: v.sources.length, m: v.links.length });
    $('cs-go').textContent = T(isBrief ? 'sched.dlg.go.brief' : 'sched.dlg.go');
    $('cs-team').hidden = true; $('cs-team-note').textContent = '';
    $('cs-cancel').textContent = T('sched.dlg.cancel'); $('cs-ok').textContent = T(v.replace ? 'sched.dlg.ok.replace' : 'sched.dlg.ok');
    const box = $('cs-brief'); box.scrollTop = 0;
    armConsent();
    box.onscroll = () => { $('cs-scroll').textContent = box.scrollTop + box.clientHeight >= box.scrollHeight - 2 ? '' : T('sched.dlg.scroll'); };
    openModal(dlg, $('cs-cancel'), { closable: () => true, close: () => answerSched('cancel') }); // 처음 포커스는 취소
    box.onscroll();
  }
  async function answerSched(ans) {
    const tok = schedTok; if (!tok) return;
    schedTok = null; schedAnswering = tok; closeModal($('dlg-consent'));
    try { await window.maru.answerSchedule(tok, ans); } catch (x) { /* main 이 만료시킨다 */ }
    consentSchedView = null;
    schedAnswering = null;
    syncSched();
  }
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
    const row = wsRows().find((n) => n.dataset && n.dataset.id === parentId); const b = row && row.querySelector('.ws-main'); // 띠에는 하위 단추가 없다(메뉴 항목): 부모 줄의 아이콘으로 돌아간다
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
  function newWs() { openNewWs(); } // 앱 안의 「새 채팅」 창(폴더·이름·강아지)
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
    const items = [...$('workspaces').querySelectorAll('.ws-main')]; const ae = document.activeElement; const i = items.indexOf(ae && ae.classList.contains('ws-fold') ? ae.parentElement.querySelector('.ws-main') : ae); // 접기 단추에서도 같은 줄 기준으로 옮긴다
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
    refreshFoldLabels();
    railPaint();
  }

  // ---- 패널 ----
  const pad = (n) => String(n).padStart(2, '0');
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
    if (res && res.reason === 'screen') { rcNote(T('rc.err.screen'), 10000); readScreenShow(); return; } // 세션에 질문 창이 떠 있을 수 있다: 아무것도 쓰지 않았고, 읽기 화면 안의 화면 카드로 확인하게 한다
    if (!res || !res.ok) rcNote(T(rcErrKey(res && res.reason)));
    else { syncWs(); readScreenShow(); } // 성공: 읽기 화면 안에 「세션 화면」 카드를 연다. 사용자가 곧바로 Claude 의 확인 질문을 보고 답할 수 있게 한다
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
    const baseActive = base.some((x) => x.n > 0); const baseOpen = !groups.length || squadUser.get('__base') !== false; // 기본 팀은 스쿼드가 있을 때만 이름표(=접기 단추)가 있다
    const sig = JSON.stringify([base, groups.map((g) => [g.q, g.rows.map((x) => x.n), g.active, g.open]), lang, baseOpen]);
    if (sig === partySig) return;
    partySig = sig;
    const f = document.activeElement; const refocus = f && party.contains(f) && f.dataset.squad ? f.dataset.squad : null;
    party.replaceChildren();
    { // 작은 모양(1열)에서만 보이는 한 줄 요약: 작업 중인 스쿼드, 없으면 첫 스쿼드, 스쿼드가 없으면 기본 팀
      const pick = groups.find((g) => g.active) || groups[0];
      const sum = el('div', 'party-sum' + (pick && pick.active ? ' active' : '')); const sname = pick ? pick.q.name : T('squad.base'); const sn = pick ? pick.rows.length : base.length; // 총괄·마루를 포함한 인원
      sum.append(el('span', 'party-sum-n', sname), el('span', 'party-sum-c', T('squad.count', { n: sn })));
      party.append(sum);
    }
    if (groups.length) {
      const bh = el('button', 'sq-head sq-base-head'); bh.type = 'button'; bh.dataset.squad = '__base';
      bh.setAttribute('aria-expanded', String(baseOpen)); bh.setAttribute('aria-controls', 'sq-body-base');
      bh.setAttribute('aria-label', T('squad.base.aria', { n: base.length }) + (baseActive ? ' · ' + T('squad.head.active') : ''));
      bh.append(el('span', 'sq-caret', baseOpen ? '▾' : '▸'), el('span', 'sq-name', T('squad.base')));
      if (baseActive && !baseOpen) bh.append(el('span', 'sq-dot'));
      bh.addEventListener('click', () => { squadUser.set('__base', !baseOpen); partySig = ''; renderParty(); });
      party.append(bh);
    }
    const baseBox = groups.length ? el('div', 'sq-body stack gap10') : party; if (groups.length) baseBox.id = 'sq-body-base';
    if (baseOpen) for (const { m, n } of base) baseBox.append(partyRow(m.name || T('app.title'), m.roleKey ? T('role.' + m.roleKey) : '', m.model, n, m.lead ? 'lead' : '', !m.lead));
    if (groups.length && baseOpen) party.append(baseBox);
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
    const lvPct = Math.round(p.level.ratio * 100);
    const lvText = T('growth.text', { l: p.level.level, n: p.level.memories, r: p.level.toNext });
    $('lv').textContent = 'LV ' + p.level.level;
    $('growth-mem').textContent = T('growth.mem', { n: p.level.memories });
    $('growth-next').textContent = T('growth.next', { n: p.level.toNext });
    $('bar').style.width = lvPct + '%';
    const lab = T('mem.open.aria') + ' · ' + lvText; $('mem-open').setAttribute('aria-label', lab); $('mem-open').title = lab;
    wgRefresh(); tipsEval(); // 위젯을 다시 그리고, 기능 소개는 패널 값이 바뀔 때마다 띄울 소개가 있는지 본다(고르는 일은 main)
    const cta = Lib.updCtaView(!$('upgrade-btn').hidden, p.updateAvailable === true, updOpen && updAnchor === 'top');
    $('upgrade-btn').hidden = !cta.show;
    if (cta.announce) $('upd-live').textContent = T('upd.cta.live');
    $('upd-dot').hidden = !updNotice;
    $('user-chip').setAttribute('aria-label', T(updNotice ? 'user.chip.aria.notice' : 'user.chip.aria'));

    renderParty();
    // 일정(opt-in, 읽기 전용): 오늘 → 내일
    const cg = $('cal-group'); cg.replaceChildren();
    const evs = Array.isArray(p.calendar) ? p.calendar : [];
    cg.hidden = !evs.length && !spCalNeed(cg, p, evs); // 회사 칸에 정한 목록이 없으면 안내와 바로 가기(renderer-spaces.js)
    if (evs.length) {
      cg.append(el('div', 'tag-head', T('cal.title')));
      let divided = false;
      for (const ev of evs) {
        if (ev.day === 'tomorrow' && !divided) { divided = true; cg.append(el('div', 'cal-div', T('cal.tomorrow'))); }
        const r = el('div', 'cal-ev');
        r.append(el('span', 'cal-t', ev.allDay ? T('cal.allday') : ev.time), el('span', 'cal-n', ev.title), ...spCalSrc(ev)); // 회사 목록의 일정은 출처를 붙인다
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
    const top = el('div', 'apv-top'); top.append(el('span', 'apv-kind', T('inbox.kind.' + (['squad', 'widget', 'decision'].includes(a.kind) ? a.kind : 'skill'))), el('span', 'apv-name', a.name));
    row.append(top);
    if (a.description) row.append(el('div', 'apv-desc', a.description));
    const meta = el('div', 'apv-meta');
    if (a.kind === 'squad') {
      meta.append(el('span', '', T('inbox.members', { n: a.members })));
      const cls = a.state === 'risk' ? 'risk' : a.state === 'ok' ? '' : 'bad';
      meta.append(el('span', cls, T(inboxStateKey(a.state))));
      if (a.builtin) meta.append(el('span', 'risk', T('inbox.builtin')));
    } else if (a.kind === 'widget') meta.append(el('span', a.state === 'ok' ? '' : 'bad', T(inboxStateKey(a.state)))); else if (a.kind === 'skill' && a.name !== a.slug) meta.append(el('span', '', a.slug)); else if (a.kind === 'decision' && a.keys) meta.append(el('span', '', a.keys)); // 결정 후보: 설명 줄은 쉬운 말 맥락, 프로젝트 키는 작게
    if (a.kind === 'skill' && a.revision) meta.append(el('span', '', T('inbox.revision'))); // 같은 이름의 스킬이 이미 설치돼 있고 내용이 다르다(같으면 main 이 올리지 않는다)
    row.append(meta);
    const acts = el('div', 'apv-acts');
    const btn = (k, cls, fn, disabled) => {
      const b = el('button', 'btn' + (cls ? ' ' + cls : ''), T('inbox.act.' + k)); b.type = 'button'; b.dataset.act = k; b.disabled = !!disabled;
      b.setAttribute('aria-label', T('inbox.act.aria', { act: T('inbox.act.' + k), name: a.name })); b.addEventListener('click', fn); acts.append(b);
    };
    if (a.kind !== 'decision') btn('view', '', () => openInboxDetail(a.kind, a.slug));
    // 위험 신호·내장 이름 충돌이 있으면 설치 버튼을 주된 색으로 두지 않는다
    if (a.kind === 'squad') btn('install', a.state === 'risk' || a.builtin ? '' : 'primary', () => inboxInstall(a.slug, a.digest), a.state === 'invalid' || a.state === 'unknown' || !a.digest);
    else if (a.kind === 'widget') btn('install', 'primary', () => widgetInstallRun(a.slug, a.digest), a.state !== 'ok' || !a.digest); // 설치 전에 출처 허가를 확인 창에서 받는다(main)
    else if (a.kind === 'decision') btn('decide', 'primary', () => inboxRun(() => window.maru.inboxCandidate('accept', a.slug), () => T('inbox.ok.decide'), a.slug)); // 결정 후보: 설계 문서에 maru decide 로 적는다
    else { btn('install', 'primary', () => inboxInstallSkill(a.slug), a.invalid); btn('revise', '', () => openInboxDetail('skill', a.slug, true), a.invalid); }
    btn('reject', 'ghost', () => (a.kind === 'widget' ? widgetRejectRun(a.slug) : a.kind === 'decision' ? inboxRun(() => window.maru.inboxCandidate('reject', a.slug), () => T('inbox.ok.candReject'), a.slug) : inboxReject(a.kind, a.slug)));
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
    renderReminders(ib.reminders); const tg = $('inbox-toggle'); tg.setAttribute('aria-expanded', String(notifsOpen));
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
      row.append(dot, at, e.code === 'decision.auto' ? inboxDecBody(e) : el('span', '', T('ev.' + e.code, { n: e.n }))); // 마루가 적은 결정은 문장·맥락·「되돌리기」(renderer-done.js)
      if (fresh) row.setAttribute('aria-label', T('inbox.new') + ': ' + at.textContent + ' ' + T('ev.' + e.code, { n: e.n }));
      nb.append(row);
    }
    if (ib.unseen) markSeenNow(); // 펼쳐 둔 동안 새로 온 알림도 본 것으로
  }
  // 결과 문구: 사유 -> 안내(문장은 i18n 에서만, 제안에서 온 문자열은 textContent 로 한 줄)
  function inboxResultText(res, slug) {
    const r = res && res.reason;
    if (r === 'risky') return T('inbox.err.risky') + (res.risks && res.risks.length ? '  ' + res.risks.join(' / ') : '');
    if (r === 'rejected' || r === 'cand-fail' || r === 'cand-reject') return T(r === 'rejected' ? 'inbox.err.rejected' : r === 'cand-fail' ? 'inbox.err.candFail' : 'inbox.err.candReject', { detail: res.detail || '' });
    if (r === 'check-failed') return T('inbox.err.check');
    if (r === 'install-failed') return T('inbox.err.install');
    if (['exists', 'changed', 'builtin', 'trash', 'save', 'busy', 'not-maru', 'sk-problem', 'sk-risky', 'sk-layout'].includes(r)) return T('inbox.err.' + r);
    if (['stale', 'no-prompt', 'unsafe-start', 'not-ready', 'no-term', 'inactive', 'shell'].includes(r)) return T(Lib.fillNoticeKey(r));
    return T('inbox.err.invalid');
  }
  async function inboxRun(fn, okText, slug) {
    if (inboxBusy) return; inboxBusy = true;
    let res = null; try { res = await fn(); } catch (x) { res = null; }
    inboxBusy = false;
    const note = detailOpen && detailMode === 'inbox' ? $('id-note') : $('inbox-note');
    let msg = '';
    if (res && res.ok) msg = res.gone ? '' : okText(res); else if (!(res && res.reason === 'cancel')) msg = inboxResultText(res, slug);
    note.textContent = msg; if (note.id === 'inbox-note') inboxNote(msg, 12000);
    await poll();
    if (res && res.ok && detailOpen && detailMode === 'inbox') closeDetail(true);
    else if (res && res.reason === 'invalid' && detailOpen && detailMode === 'inbox') closeDetail(true);
    else if (res && res.reason === 'changed' && detailOpen && detailMode === 'inbox' && inboxDet) await reloadInboxDetail(); // 본 내용이 바뀌었다: 새 내용을 다시 보여 준다
  }
  // digest: 지금 화면(행 또는 상세)에 보이는 검증 결과의 것. main 이 새로 돌린 검사와 같을 때만 설치 확인으로 간다.
  const inboxInstall = (slug, digest) => inboxRun(() => window.maru.inboxInstallSquad(slug, digest || ''), (r) => T(r.removed === false ? 'inbox.ok.installKeep' : 'inbox.ok.install', { name: r.name || slug }), slug);
  const inboxReject = (kind, slug) => inboxRun(() => window.maru.inboxReject(kind, slug), () => T('inbox.ok.reject'), slug);
  const inboxInstallSkill = (slug) => inboxRun(() => window.maru.inboxInstallSkill(slug), (r) => T(r.removed === false ? 'inbox.ok.skInstallKeep' : 'inbox.ok.skInstall', { name: r.name || slug }), slug);
  // 상세(읽기 전용): 터미널 자리에 보인다. 본문은 <pre> 에 textContent 로만.
  async function openInboxDetail(kind, slug, withRevise) {
    reviseOpen = withRevise === true; reviseDraft = ''; histSel = 0; histKey = ''; histDiff = null; detailMode = 'inbox'; detailOpen = true; detailKey = null; detail = null; detailSig = ''; detailSeq++; dayKey = null; daySeq++;
    inboxDet = { kind, slug, loading: true }; const my = ++inboxDetSeq;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('sched-detail').hidden = true; $('inbox-detail').hidden = false; $('day-view').hidden = true; if (memView) memView.hide();
    $('id-note').textContent = '';
    if (lastPanels) renderProjects(lastPanels.projects);
    renderCal(); // 고른 날 강조·aria-pressed 를 바로 지운다
    renderInboxDetail(true);
    let d = null; try { d = await inboxDetailOf(kind, slug); } catch (x) { d = null; }
    if (my !== inboxDetSeq || !detailOpen || detailMode !== 'inbox') return;
    if (!d || d.kind !== kind || d.slug !== slug) { closeDetail(true); inboxNote(T('inbox.err.invalid')); return; }
    inboxDet = d; renderInboxDetail(true);
  }
  async function reloadInboxDetail() { // 열어 둔 상세를 새로 받아 다시 그린다(알림 문구는 그대로 둔다)
    if (!inboxDet) return;
    const { kind, slug } = inboxDet; const my = ++inboxDetSeq;
    let d = null; try { d = await inboxDetailOf(kind, slug); } catch (x) { d = null; }
    if (my !== inboxDetSeq || !detailOpen || detailMode !== 'inbox') return;
    if (!d || d.kind !== kind || d.slug !== slug) { closeDetail(true); return; }
    inboxDet = d; renderInboxDetail(false);
  }
  async function refreshInboxDetail() { // 목록이 바뀔 때: 열어 둔 제안이 사라졌으면 닫고, 검증 내용(digest)이 달라졌으면 다시 받는다
    const ib = lastPanels && lastPanels.inbox; if (!ib || !inboxDet || inboxDet.loading) return;
    const row = ib.approvals.find((a) => a.kind === inboxDet.kind && a.slug === inboxDet.slug);
    if (!row) { closeDetail(true); return; }
    if (inboxDet.kind === 'skill' && row.sig && inboxDet.sig !== undefined && row.sig !== inboxDet.sig && !inboxReloading) { inboxReloading = true; try { await reloadInboxDetail(); } finally { inboxReloading = false; } return; } // 스킬 파일이 바뀌었다(수정 결과): 새 내용과 차이를 다시 받는다
    const shown = inboxDet.kind === 'widget' ? inboxDet.digest : inboxDet.check && inboxDet.check.digest; if (row.digest && shown !== undefined && shown !== row.digest && !inboxReloading) { inboxReloading = true; try { await reloadInboxDetail(); } finally { inboxReloading = false; } }
  }
  function renderInboxDetail(focusTitle) {
    const d = inboxDet; if (!d) return;
    const f = document.activeElement; const had = f && $('id-actions').contains(f) ? f.dataset.k : null;
    const ib = lastPanels && lastPanels.inbox; const row = ib && ib.approvals.find((a) => a.kind === d.kind && a.slug === d.slug);
    $('inbox-detail').setAttribute('aria-label', T('inbox.detail.aria'));
    $('id-kind').textContent = T('inbox.kind.' + (d.kind === 'squad' || d.kind === 'widget' ? d.kind : 'skill'));
    $('id-title').textContent = d.name || d.slug;
    $('id-desc').textContent = d.description || '';
    const st = $('id-state'); const cs = d.kind === 'widget' ? (d.loading ? null : d.state) : d.check ? d.check.state : null; st.hidden = !cs; st.className = 'pill' + (cs === 'ok' ? ' ok' : cs === 'risk' ? ' need' : ' unknown'); if (cs) st.textContent = T(inboxStateKey(cs));
    const acts = $('id-actions'); acts.replaceChildren();
    const btn = (k, cls, fn, disabled) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), T('inbox.act.' + k)); b.type = 'button'; b.dataset.k = k; b.disabled = !!disabled; b.addEventListener('click', fn); acts.append(b); };
    if (d.kind === 'squad') btn('install', cs === 'risk' || (d.check && d.check.existsBuiltin) ? '' : 'primary', () => inboxInstall(d.slug, d.check ? d.check.digest : ''), !d.check || cs === 'invalid' || cs === 'unknown' || !d.check.digest);
    else if (d.kind === 'widget') btn('install', 'primary', () => widgetInstallRun(d.slug, d.digest), !!d.loading || d.state !== 'ok' || !d.digest);
    else { btn('install', 'primary', () => inboxInstallSkill(d.slug), !!(row && row.invalid)); btn('revise', reviseOpen ? 'on' : '', () => { reviseOpen = !reviseOpen; renderInboxDetail(false); if (reviseOpen) { const t = $('rv-text'); if (t) t.focus(); } }, !!(row && row.invalid) || !!d.loading); }
    btn('reject', 'ghost', () => (d.kind === 'widget' ? widgetRejectRun(d.slug) : inboxReject(d.kind, d.slug)), !!d.loading);
    const body = $('id-body'); body.replaceChildren();
    if (!d.loading && d.kind === 'widget') { renderWidgetDetail(d, body); } else if (!d.loading) {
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
      if (d.kind === 'skill' && !(row && row.invalid)) renderSkillExtras(d, body);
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
  let dragState = null; let pendingPv = null; let projNoteTimer = null;
  const DRAG_TYPE = 'application/x-maru-reorder'; // 파일 drop('Files')과 섞이지 않게 자체 타입만 쓴다
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  function projTitle(it) { return it.kind === 'unclassified' ? it.tag : it.title; } // 분류 안 된 줄의 이름은 태그
  // ⌘숫자 힌트: main 메뉴와 같은 Lib.numberTargets 로 센다(지금 칸 띠의 작업 공간만. 프로젝트 줄은 번호를 받지 않는다). 'kind:id' -> 번호
  function numberMap() {
    const m = new Map();
    Lib.numberTargets(Lib.visibleWsIds(Lib.hierarchyOrder(spVisible(wsList)), wsCollapsedIds, activeId), []).forEach((t, i) => m.set(t.kind + ':' + t.id, i + 1));
    return m;
  }
  function kbdHint(n) { const k = el('span', 'kbd', '⌘' + n); k.setAttribute('aria-hidden', 'true'); return k; }
  function projNote(msg, ms) { // ms: 보이는 시간. 다음 행동을 알리는 성공 안내는 8초, 그 밖은 4초
    const n = $('proj-note'); n.textContent = msg;
    clearTimeout(projNoteTimer); projNoteTimer = setTimeout(() => { n.textContent = ''; }, ms || 4000);
  }
  function projRow(it, canDrag, showTag) {
    const b = el('button', 'proj' + (it.key === detailKey ? ' on' : '')); b.type = 'button'; b.dataset.key = it.key; b.dataset.tag = it.tag;
    const name = projTitle(it);
    let cnt;
    if (it.status === 'done') cnt = el('span', 'cnt', showTag ? it.tag + (it.doneAt ? ' · ' + it.doneAt.slice(5) : '') : (it.doneAt || '')); // showTag: 카테고리와 끝낸 날(월-일)을 작게 붙인다(완료는 지금 카테고리별로 묶어 그리므로 끝낸 날만 쓴다)
    else if (it.needsCheck) cnt = el('span', 'cnt check', T('proj.check'));
    else cnt = el('span', 'cnt', T('proj.todos', { n: it.openTodos }));
    const pr = el('span', 'pr'); pr.append(cnt);
    if (canDrag && it.kind === 'project') { const gr = el('span', 'grip', '⋮⋮'); gr.setAttribute('aria-hidden', 'true'); b.append(gr); } // 끌 수 있다는 표시(마우스를 올리면 보인다)
    b.append(el('span', 'pt', name), pr);
    b.title = canDrag && it.kind === 'project' ? name + '\n' + T('proj.row.tip') : showTag && it.doneAt ? name + '\n' + it.tag + ' · ' + it.doneAt : name;
    if (it.key === detailKey) b.setAttribute('aria-current', 'true');
    b.setAttribute('aria-label', T('proj.row.aria', { title: name, state: showTag ? it.tag + ' · ' + (it.doneAt || '') : cnt.textContent }));
    if (canDrag && it.kind === 'project') { b.draggable = true; b.dataset.drag = 'proj'; } // 분류 안 된 작업 줄은 끌 수 없다
    b.addEventListener('click', () => openDetail(it.key));
    if (!(canDrag && it.kind === 'project')) return b;
    const wrap = el('div', 'proj-row'); wrap.append(b);
    if (it.status === 'open' && (it.needsCheck || it.openTodos === 0)) { // 남은 일이 없는 열린 줄만 바로 완료로 옮길 수 있다
      const d = el('button', 'proj-done'); d.type = 'button'; d.dataset.doneKey = it.key;
      const ck = el('span', '', '✓'); ck.setAttribute('aria-hidden', 'true');
      d.append(ck, document.createTextNode(' ' + T('proj.doneRow')));
      d.setAttribute('aria-label', T('proj.doneRow.aria', { title: name }));
      d.addEventListener('click', () => doneFromRow(it.key, d));
      wrap.append(d);
    }
    return wrap;
  }
  let doneRowUntil = 0; let doneRowBusy = false;
  // @MX:ANCHOR [todo-proj-done-row] 목록 줄에서 바로 완료로 옮긴다. 확인은 없다(그 사이 할 일이 생기면 main 이 확인 창을 띄운다)
  // @MX:SPEC docs/specs/todos.md
  async function doneFromRow(key, btn) {
    if (doneRowBusy || modalOpen() || Date.now() < doneRowUntil) return; // 답을 기다리는 동안 다시 눌러도 한 번만 보낸다
    const rows = [...$('projects').querySelectorAll('.proj')]; const i = rows.findIndex((x) => x.dataset.key === key);
    const nx = i >= 0 ? (rows[i + 1] || rows[i - 1]) : null; const nextKey = nx ? nx.dataset.key : null;
    const had = document.activeElement === btn && btn.matches(':focus-visible'); // 키보드로 눌렀을 때만 다음 줄로 포커스를 옮긴다(마우스로 누른 뒤 옮기면 그 줄의 단추가 남는다)
    doneRowBusy = true;
    let res = null; try { res = await window.maru.setProjectStatus(key, 'done'); } catch (x) { res = null; }
    doneRowBusy = false; doneRowUntil = Date.now() + 500;
    if (res && res.reason === 'cancel') return; // 취소는 오류가 아니다
    if (!res || !res.ok) { projNote(projErr(res)); await poll(); return; }
    await poll();
    if (detailOpen && detailKey === key) fetchDetail(false); // 상세는 닫지 않고 「다시 열기」가 보이게 다시 그린다
    if (had && nextKey) { const t = [...$('projects').querySelectorAll('.proj')].find((x) => x.dataset.key === nextKey); if (t) t.focus(); }
    doneRowNote(key);
  }
  function doneRowNote(key) {
    const n = $('proj-note'); clearTimeout(projNoteTimer);
    const undo = el('button', 'note-undo', T('todo.undo')); undo.type = 'button';
    undo.addEventListener('click', async () => {
      let res = null; try { res = await window.maru.setProjectStatus(key, 'open'); } catch (x) { res = null; }
      clearTimeout(projNoteTimer); n.replaceChildren();
      if (!res || !res.ok) projNote(projErr(res));
      await poll();
      if (detailOpen && detailKey === key) fetchDetail(false);
    });
    n.replaceChildren(el('span', '', T('proj.doneRow.moved') + ' · '), undo);
    projNoteTimer = setTimeout(() => { n.replaceChildren(); }, 6000);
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
  function fillGroups(box, groups, sec) {
    const closedSet = new Set(Array.isArray(projView.collapsed) ? projView.collapsed : []);
    for (const g of groups) {
      const closed = closedSet.has(g.tag);
      const grp = el('div', 'proj-group'); grp.dataset.tag = g.tag;
      grp.append(catHead(g, sec, closed));
      if (!closed) for (const it of g.items) grp.append(projRow(it, sec === 'open'));
      box.append(grp);
    }
  }
  function renderProjects(pv) {
    if (dragState) { pendingPv = pv; return; } // 끄는 동안 DOM 을 바꾸면 dragend 가 오지 않을 수 있다. 끝난 뒤 그린다
    pendingPv = null;
    projView = pv && Array.isArray(pv.open) && Array.isArray(pv.done) ? { unsorted: [], ...pv } : { open: [], done: [], doneCount: 0, unsorted: [], collapsed: [] };
    const card = $('proj-card'); const f = document.activeElement;
    const refocus = f && card.contains(f) ? (f.dataset.cat ? 'c:' + f.dataset.sec + ':' + f.dataset.cat : f.dataset.key ? 'k:' + f.dataset.key : f.id === 'proj-done-toggle' ? 't' : f.id === 'proj-unsorted-toggle' ? 'u' : null) : null;
    const box = $('projects'); box.replaceChildren();
    if (!projView.open.length) box.append(el('div', 'empty', T('proj.empty')));
    fillGroups(box, projView.open, 'open');
    const un = Array.isArray(projView.unsorted) ? projView.unsorted : [];
    const ut = $('proj-unsorted-toggle'); ut.hidden = un.length === 0; ut.textContent = T('proj.unsorted.toggle', { n: un.length });
    ut.setAttribute('aria-label', T('proj.unsorted.toggle', { n: un.length }) + ' — ' + T('proj.unsorted.aria'));
    ut.setAttribute('aria-expanded', String(unsortedOpen && un.length > 0));
    const ub = $('projects-unsorted'); ub.replaceChildren(); ub.hidden = !unsortedOpen || un.length === 0;
    if (!ub.hidden) for (const it of un) ub.append(projRow(it, false)); // 번호·끌기 없음
    const n = projView.doneCount | 0;
    const tg = $('proj-done-toggle'); tg.hidden = n === 0; tg.textContent = T('proj.done.toggle', { n });
    tg.setAttribute('aria-label', T('proj.done.toggle', { n }) + ' — ' + T('proj.done.aria'));
    tg.setAttribute('aria-expanded', String(doneOpen && n > 0));
    const done = $('projects-done'); done.replaceChildren(); done.hidden = !doneOpen || n === 0;
    if (!done.hidden) { // 완료도 카테고리별로 묶는다(이름표는 접기 단추가 아닌 작은 머리글). 묶음 안은 끝낸 날짜 최신순
      const byDone = (a, b) => ((a.doneAt || '') < (b.doneAt || '') ? 1 : (a.doneAt || '') > (b.doneAt || '') ? -1 : 0);
      for (const g of projView.done) {
        const grp = el('div', 'proj-group done'); grp.dataset.tag = g.tag;
        const h = el('div', 'proj-cat static'); h.append(el('span', 'ct', g.tag), el('span', 'cn', '(' + g.items.length + ')'));
        grp.append(h);
        for (const it of [...g.items].sort(byDone)) grp.append(projRow(it, false, false));
        done.append(grp);
      }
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
    const rowOf = (n) => (n && n.classList.contains('proj-row') ? n.querySelector('.proj') : n);
    const row = t.closest('.proj'); if (!row || !$('projects').contains(row) || row.dataset.tag !== dragState.tag || row.dataset.key === dragState.id) return null; // 다른 카테고리로는 못 옮긴다
    const r = row.getBoundingClientRect(); const after = e.clientY >= r.top + r.height / 2;
    let beforeId = row.dataset.key;
    if (after) { const w = row.parentElement && row.parentElement.classList.contains('proj-row') ? row.parentElement : row; let s = rowOf(w.nextElementSibling); while (s && s.dataset.key === dragState.id) s = rowOf(s.parentElement.classList.contains('proj-row') ? s.parentElement.nextElementSibling : s.nextElementSibling); beforeId = s ? s.dataset.key : null; }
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
    detailMode = 'project'; inboxDet = null; inboxDetSeq++; $('sched-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true; dayKey = null; daySeq++; if (memView) memView.hide();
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
    $('proj-detail').hidden = true; $('sched-detail').hidden = true; schedOpenId = null; $('inbox-detail').hidden = true; $('day-view').hidden = true; if (memView) memView.hide(); $('terminal').hidden = false; $('term-empty').hidden = wsList.length > 0; renderRc();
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
    const btn = (label, fn, cls, k) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.dataset.k = k; b.addEventListener('click', fn); acts.append(b); return b; };
    if (d.kind === 'unclassified') { // 분류 안 된 작업: 마루가 기록마다 맞는 프로젝트를 찾아 나누거나(분류 안 된 작업 전체), 이 묶음을 목록에서 뺀다(일지 파일은 그대로)
      const ab = btn(T(askSortBusy ? 'proj.sortAsk.running' : 'proj.act.askSort'), askMaruSort, 'primary', 'ask'); ab.title = T('proj.sortAsk.tip'); ab.classList.add('pj-ask-sort'); ab.disabled = askSortBusy;
      btn(T('proj.act.hide'), hideUnsorted, '', 'hide');
      return;
    }
    if (d.kind !== 'project') return;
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
  function projErr(res) { return T(res && res.reason === 'rules' ? 'proj.err.rules' : res && res.reason === 'save' ? 'proj.err.save' : res && res.reason === 'size' ? 'proj.err.size' : res && res.reason === 'busy' ? 'proj.err.busy' : res && res.reason === 'rollback' ? 'proj.err.rollback' : 'proj.err.invalid'); }
  async function setProjStatus(status) {
    if (!detail) return;
    let res = null; try { res = await window.maru.setProjectStatus(detail.key, status); } catch (x) { res = null; }
    $('pd-note').textContent = res && (res.ok || res.reason === 'cancel') ? '' : projErr(res); // 취소는 오류가 아니다
    await poll(); fetchDetail(false);
  }
  // 마루에게 분류 맡기기: 단추 한 번으로 main 이 뒤에서 분류를 돌리고(마루 대화·입력줄은 그대로), 끝나면 proj:sorted 로 결과가 온다. 도는 동안 단추는 「분류하는 중…」으로 멈춘다
  let askSortBusy = false;
  function sortBtnState() {
    document.querySelectorAll('.pj-ask-sort').forEach((b) => { b.disabled = askSortBusy; b.textContent = T(askSortBusy ? 'proj.sortAsk.running' : 'proj.act.askSort'); });
  }
  async function askMaruSort() {
    if (askSortBusy || modalOpen()) return;
    askSortBusy = true; sortBtnState();
    let res = null; try { res = await window.maru.askMaruSort(); } catch (x) { res = null; }
    if (res && res.ok) { sortNote(T('proj.sortAsk.started', { n: res.n | 0 }), SORT_NOTE_MS); return; }
    askSortBusy = res && res.reason === 'running'; sortBtnState();
    const reason = res && typeof res.reason === 'string' ? res.reason : 'fail';
    sortNote(T(reason === 'empty' ? 'proj.sortAsk.empty' : reason === 'save' ? 'proj.err.save' : reason === 'running' ? 'proj.sortAsk.running' : 'proj.sortAsk.fail'), 10000);
  }
  function sortNote(msg, ms) { projNote(msg, ms); if (detail && detail.kind === 'unclassified') $('pd-note').textContent = msg; } // 상세가 열려 있으면 그 안에도 보인다
  const SORT_NOTE_MS = 3600000; // 묶음을 이어 도는 동안 남겨 둔다: 진행·결과가 오면 바로 바뀐다
  window.maru.onProjSortAuto((r) => { askSortBusy = true; sortBtnState(); sortNote(T('proj.sortAsk.auto', { n: r.n | 0 }), SORT_NOTE_MS); }); // 새벽 정리 뒤 하루 한 번 저절로 시작했다
  window.maru.onProjSortProgress((r) => { if (!askSortBusy) { askSortBusy = true; sortBtnState(); } sortNote(T('proj.sortAsk.progress', { r: r.round | 0, d: r.done | 0, n: r.n | 0, more: r.more | 0 }), SORT_NOTE_MS); });
  window.maru.onProjSorted((r) => {
    askSortBusy = false; sortBtnState();
    const k = r.ok ? ((r.added | 0) > 0 ? 'proj.sortAsk.doneNew' : 'proj.sortAsk.done') : r.reason === 'claude' ? 'proj.sortAsk.noClaude' : r.reason === 'run' ? 'proj.sortAsk.fail' : 'proj.sortAsk.bad';
    sortNote(T(k, { m: r.moved | 0, h: r.hidden | 0, r: r.left | 0, p: r.added | 0 }) + (r.ok && r.partial ? ' ' + T('proj.sortAsk.stopped') : ''), 20000);
    poll().then(() => { if (detail) fetchDetail(false); }); // 다 나눴으면 상세가 닫힌다
  });
  async function hideUnsorted() {
    if (!detail || detail.kind !== 'unclassified') return;
    let res = null; try { res = await window.maru.sortUnsorted(detail.key, ''); } catch (x) { res = null; }
    if (res && res.reason === 'cancel') return;
    if (!res || !res.ok) { $('pd-note').textContent = projErr(res); return; }
    await poll(); fetchDetail(false); // 목록에서 빠졌으면 상세가 닫힌다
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
    const targets = pjTargets();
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
    $('pj-ok').disabled = pjMode !== 'rename' && pjPick === null;
  }
  function pjTargets() { return !detail ? [] : pjMode === 'sort' ? (detail.sortTargets || []) : detail.mergeTargets; }
  function openProjDialog(mode) {
    if (!detail || detail.kind !== (mode === 'sort' ? 'unclassified' : 'project') || modalOpen()) return;
    pjMode = mode; pjPick = null; pjBusy = false;
    const rename = mode === 'rename'; const pre = mode === 'sort' ? 'proj.sort.' : 'proj.merge.';
    $('pj-title').textContent = T(rename ? 'proj.rename.title' : pre + 'title');
    $('pj-name-wrap').hidden = !rename; $('pj-pick-wrap').hidden = rename;
    const none = !rename && !pjTargets().length;
    $('pj-hint').textContent = rename ? T('proj.rename.hint') : T(pre + (none ? 'none' : 'hint'));
    $('pj-err').textContent = '';
    $('pj-ok').textContent = T(rename ? 'common.save' : pre + 'ok'); $('pj-ok').disabled = none;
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
      try { res = pjMode === 'sort' ? await window.maru.sortUnsorted(detail.key, pjPick) : await window.maru.mergeProject(detail.key, pjPick); } catch (x) { res = null; }
    }
    pjBusy = false; $('pj-ok').disabled = false;
    if (!res || !res.ok) { $('pj-err').textContent = res && res.reason === 'title' ? T('proj.rename.err') : projErr(res); return; }
    if (pjMode !== 'rename') { detailKey = pjPick; detail = null; detailSig = ''; } // 합치기·분류 뒤에는 모인 프로젝트의 상세로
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
  let ringMode = 'none'; let ringBg = 0; let ringSt = Lib.ringInit(); let ringRaf = 0; let ringLast = 0;
  const reducedMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reducedMq && reducedMq.matches);
  function paintRing() {
    const pose = Lib.dogPose(ringSt, ringMode, ringBg);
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
    ringMode = ux === 'unknown' ? 'unknown' : k; ringBg = Number.isInteger(bg) && bg > 0 ? bg : 0; kickRing();
    core.classList.toggle('waiting', agent === 'waiting');
    const sx = Lib.agentStatusText(k, bg);
    const known = ux === 'unknown' || ux === 'turnEnded'; // 훅이 없는 폴더: 대기인 척하지 않는다
    $('status-main').textContent = known ? T('agent.' + ux) : T(sx.key, sx.params);
    $('status-sub').textContent = known ? T('agent.' + ux + '.sub') : T('agent.' + k + '.sub');
    $('core').setAttribute('aria-label', T('core.aria', { s: T(sx.key, sx.params) }));
    $('core').setAttribute('title', T(sx.key, sx.params)); // 작은 모양에서는 글을 숨기므로 상태 글은 title 로 남긴다
  }

  // 하단 플랜 사용량 띠: 렌더되는 값(문구·퍼센트·단계)이 바뀔 때만 DOM 을 건드린다
  let usageData = null, usageKey = null;
  function renderUsage() {
    const v = usageData ? Lib.usageView(usageData, Date.now()) : null;
    const age = v ? Lib.fmtUsageAge(v.ageMs) : null;
    const rows = v ? v.windows.map((w) => ({ w, r: Lib.fmtUsageReset(w) })) : [];
    const key = lang + '|' + version + '|' + (v ? JSON.stringify(rows.map(({ w, r }) => [w.key, w.pct, w.level, r.key, r.params.n])) + '|' + age.key + (age.params.n || '') : '');
    if (key === usageKey) return;
    usageKey = key;
    // 앱 버전은 사용량이 없어도 띠 오른쪽 끝에 둔다(사용량 갱신 시각 옆)
    const ver = $('u-ver');
    ver.hidden = !version;
    ver.textContent = version ? 'v' + version : '';
    ver.title = version ? T('menu.version', { v: version }) : '';
    $('usage').hidden = !v && !version;
    $('usage').querySelector('.u-label').hidden = !v;
    $('u-age').hidden = !v;
    if (!v) { $('u-five').hidden = true; $('u-week').hidden = true; return; }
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
    syncSched();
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

  // ---- 만든 파일 목록(오른쪽 패널)과 파일 미리보기 칸(app-shell R18) ----
  // 목록의 출처는 훅 기록(main 의 files:list) 하나다. 렌더러는 작업 공간 id 와 토큰만 보내고, 글은 모두 textContent 로 그린다.
  // @MX:ANCHOR [ui-files-preview] 만든 파일 목록과 미리보기 칸
  // @MX:SPEC docs/specs/app-shell.md
  // @MX:WARN html 은 sandbox(스크립트 없음) iframe 의 srcdoc 에 CSP 를 앞붙여서만 그린다. 미리보기 글을 HTML 문자열로 문서에 넣지 않는다
  // @MX:REASON 파일 내용은 신뢰할 수 없다. 앱 문서에 넣으면 스크립트·바깥 연결이 열린다
  const filesCard = $('files-card'); const filesListEl = $('files-list'); const filesMoreEl = $('files-more'); const filesNEl = $('files-n');
  const prevEl = $('prev'); const prevBody = $('prev-body'); const prevNameEl = $('prev-name'); const prevSubEl = $('prev-sub');
  const FILES_SHOW = 20; const FILES_TICK_MS = 2000;
  let filesItems = []; let filesSig = ''; let filesMoreOpen = false; let filesBusy = false;
  let prev = null; // { ws, tok, key, r, src, list, at }
  let prevDevN = -1;
  const fileCatLabel = (c) => T('files.cat.' + (Lib.FILE_CATS.includes(c) ? c : 'other'));
  function fileRowEl(it) {
    const b = el('button', 'file-row' + (it.gone ? ' gone' : '') + (prev && !prev.list && prev.tok === it.t ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'listitem');
    const tx = el('span', 'file-txt'); const dir = el('span', 'file-dir'); const bd = el('bdi', '', (it.out ? T('files.out') + ' · ' : '') + String(it.dir)); dir.append(bd);
    tx.append(el('span', 'file-name', String(it.name)), dir);
    b.append(el('span', 'file-cat', fileCatLabel(it.cat)), tx, el('span', 'file-at', it.gone ? T('files.gone') : Lib.fileTimeLabel(it.at, Date.now())));
    b.title = String(it.name);
    b.setAttribute('aria-label', T('files.row.aria', { name: String(it.name), cat: fileCatLabel(it.cat), dir: String(it.dir) }));
    b.addEventListener('click', () => { if (modalOpen() || !activeId) return; prevOpen(activeId, it.t); });
    return b;
  }
  function renderFiles(force) {
    const sig = JSON.stringify(filesItems) + '|' + filesMoreOpen + '|' + (prev ? prev.tok + (prev.list ? 'L' : '') : '');
    if (!force && sig === filesSig) return; filesSig = sig;
    filesCard.hidden = filesItems.length === 0;
    filesNEl.textContent = filesItems.length ? String(filesItems.length) : '';
    const shown = filesMoreOpen ? filesItems : filesItems.slice(0, FILES_SHOW);
    filesListEl.replaceChildren(...shown.map(fileRowEl));
    filesMoreEl.hidden = filesItems.length <= FILES_SHOW; filesMoreEl.textContent = filesMoreOpen ? T('files.less') : T('files.more', { n: filesItems.length - FILES_SHOW });
    if (prev && prev.list) prevDrawList();
  }
  filesMoreEl.addEventListener('click', () => { filesMoreOpen = !filesMoreOpen; renderFiles(true); });
  async function filesTick() {
    if (filesBusy || document.hidden) return;
    const id = activeId;
    if (!id) { filesItems = []; renderFiles(); return; }
    filesBusy = true; let r = null;
    try { r = await window.maru.filesList(id); } catch (x) { r = null; } finally { filesBusy = false; }
    if (id !== activeId) return;
    filesItems = r && r.ok && Array.isArray(r.items) ? r.items.filter((x) => x && Lib.validOpenToken(x.t)) : [];
    renderFiles();
    if (prevDevN !== -1 && filesItems.length) { const n = prevDevN; prevDevN = -1; await prevOpen(id, filesItems[Math.max(0, n)].t); if (n === -2 && prev) { prev.list = true; prevDraw(false); renderFiles(true); } }
  }
  // 칸 배치(R18 (7)): 무대의 오른쪽 여백 쪽을 덮어 띄운다. 기본 480px(창이 1280px 이하면 400px). 열려 있는 동안 오른쪽 여백의 위젯은 숨고(wgPass), 닫으면 되돌아온다
  function layoutPrev() {
    if (prevEl.hidden) colsEl.classList.remove('prev-on');
    else { if (!prevWRead) { prevWRead = true; if (colsStore) { try { prevWUser = Lib.prevWLoad(localStorage.getItem(Lib.PREV_W_KEY)); } catch (x) { prevWUser = null; } } } colsEl.classList.add('prev-on'); const d = window.innerWidth <= 1280 ? 400 : Lib.PREV_W_DEF; const u = prevWUser !== null ? Lib.prevWClamp(prevWUser, colsEl.clientWidth) : null; colsEl.style.setProperty('--prev-w', (u || d) + 'px'); }
    wgRefresh(); wgPass();
  }
  new ResizeObserver(() => { if (!prevEl.hidden) layoutPrev(); }).observe(colsEl);
  new ResizeObserver(() => { if (!prevEl.hidden && prevPins.length) prevPinsPlace(); }).observe(prevBody);
  function prevHead(r) {
    prevNameEl.textContent = r && r.name ? String(r.name) : ''; prevNameEl.classList.toggle('gone', !!(r && r.gone));
    const bits = []; if (r && r.dir) bits.push((r.out ? T('files.out') + ' · ' : '') + String(r.dir)); if (r && Number.isFinite(r.size)) bits.push(Lib.fileSizeLabel(r.size));
    if (prev && prev.at) bits.push(T('prev.reloaded', { t: Lib.fileTimeLabel(prev.at, Date.now()) }));
    prevSubEl.textContent = bits.join(' · ');
    $('prev-open').hidden = !(r && r.canOpen); $('prev-open').disabled = !!(r && r.gone); $('prev-reveal').disabled = !!(r && r.gone);
    $('prev-tog').hidden = !(r && r.kind === 'html' && !prev.list);
    $('prev-render').setAttribute('aria-pressed', String(!prev.src)); $('prev-source').setAttribute('aria-pressed', String(!!prev.src));
    $('prev-list').setAttribute('aria-pressed', String(!!prev.list));
  }
  function prevCodeEl(text) { const w = el('div', 'read-code'); const pre = el('pre'); pre.textContent = String(text); w.append(pre); return w; }
  function prevCard(r, whyKey) {
    const c = el('div', 'prev-card'); c.append(el('p', 'prev-card-name', String(r.name || '')));
    const meta = [fileCatLabel(r.cat)]; if (Number.isFinite(r.size)) meta.push(Lib.fileSizeLabel(r.size)); if (Number.isFinite(r.mtime)) meta.push(Lib.fileTimeLabel(r.mtime, Date.now()));
    c.append(el('p', 'prev-card-meta', meta.join(' · ')), el('p', 'prev-card-why', T(whyKey)));
    if (r.canOpen && !r.gone) { const b = el('button', 'btn', T('prev.open')); b.type = 'button'; b.addEventListener('click', prevOpenExt); c.append(b); }
    return c;
  }
  function prevDrawList() {
    prevBody.classList.add('list'); prevBody.replaceChildren();
    if (!filesItems.length) { prevBody.append(el('p', 'prev-empty', T('prev.empty'))); return; }
    const l = el('div', 'files-list'); l.setAttribute('role', 'list'); l.append(...filesItems.map(fileRowEl)); prevBody.append(l);
  }
  let prevPdf = null; // 지금 미리보기 칸의 PDF 프레임과 바이트
  window.addEventListener('message', (e) => {
    const pp = prevPdf; if (!pp || !pp.frame.contentWindow || e.source !== pp.frame.contentWindow) return;
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.t === 'pdf-ready') { pp.frame.contentWindow.postMessage({ t: 'pdf', data: pp.bytes, zoom: prevZoom, labels: { loading: T('prev.pdf.loading'), fail: T('prev.pdf.fail'), more: T('prev.pdf.more', { n: 500 }) } }, '*'); prevPdfSync(); }
    else if (m.t === 'pdf-pick' && prevPinOn && Number.isInteger(m.page) && m.page > 0 && Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.cx) && Number.isFinite(m.cy)) {
      const fr = pp.frame.getBoundingClientRect(); prevPinPick({ page: m.page, x: m.x, y: m.y, text: typeof m.text === 'string' ? m.text : '' }, fr.left + m.cx, fr.top + m.cy);
    } else if (m.t === 'pdf-key' && (m.k === 1 || m.k === -1 || m.k === 0)) prevZoomBy(m.k);
    else if (m.t === 'pdf-esc' && !modalOpen()) prevEsc();
    else if (m.t === 'pdf-asset' && Number.isInteger(m.id) && (m.kind === 'cmap' || m.kind === 'font') && typeof m.name === 'string') {
      window.maru.filesPdfAsset(m.kind, m.name).then((d) => { if (prevPdf === pp && pp.frame.contentWindow) pp.frame.contentWindow.postMessage({ t: 'pdf-asset', id: m.id, data: d instanceof Uint8Array ? d : null }, '*'); }).catch(() => { /* 프레임이 시간 초과로 넘어간다 */ });
    }
  });
  function prevDraw(keep) {
    const p = prev; if (!p) return; const r = p.r || {};
    prevHead(r);
    if (p.list) { prevDrawList(); return; }
    prevBody.classList.remove('list');
    const top = keep ? prevBody.scrollTop : 0; const out = [];
    if (r.cut) out.push(el('p', 'prev-cut', T('prev.cut', { n: Lib.fileSizeLabel(Lib.FILE_TEXT_MAX) })));
    const why = { secret: 'prev.card.secret', binary: 'prev.card.binary', big: 'prev.card.big', mac: 'prev.card.mac', timeout: 'prev.card.timeout', noprev: 'prev.card.noprev' };
    if (r.kind === 'gone') out.push(prevCard(r, 'prev.gone'));
    else if (r.kind === 'card') out.push(prevCard(r, why[r.why] || 'prev.card.other'));
    else if (r.kind === 'img' && typeof r.data === 'string' && /^data:image\//.test(r.data)) {
      if (r.thumb) out.push(el('p', 'prev-cut', T('prev.thumb'))); // 문서의 첫 쪽 그림만 얻었을 때
      const im = el('img', 'prev-img'); im.alt = String(r.name || ''); im.src = r.data; out.push(prevZw(im, 'img'));
    } else if (r.kind === 'office') {
      // Quick Look 이 만든 html(첨부를 묶은 한 장). 스크립트 없는 sandbox 틀에 그린다. 시트가 여럿이면 위에 단추 띠
      const sheets = Array.isArray(r.sheets) ? r.sheets.filter((x) => x && typeof x.html === 'string') : null;
      const f = document.createElement('iframe'); f.className = 'prev-frame'; f.setAttribute('sandbox', ''); f.setAttribute('referrerpolicy', 'no-referrer'); f.title = String(r.name || '');
      const btns = [];
      const show = (i) => { p.sheet = i; f.srcdoc = Lib.fileHtmlDoc(sheets ? sheets[i].html : String(r.html || '')); btns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i))); };
      if (sheets && sheets.length > 1) {
        const band = el('div', 'prev-sheets'); band.setAttribute('role', 'group'); band.setAttribute('aria-label', T('prev.sheets.aria'));
        sheets.forEach((sh, i) => { const b = el('button', 'btn read-x', String(sh.name || i + 1)); b.type = 'button'; b.title = String(sh.name || ''); b.addEventListener('click', () => { if (p.sheet !== i) prevPinsReset(); show(i); }); btns.push(b); band.append(b); });
        out.push(band);
      }
      show(sheets && keep && Number.isInteger(p.sheet) && p.sheet < sheets.length ? p.sheet : 0);
      out.push(prevFrameBox(f));
    } else if (r.kind === 'md') {
      const box = el('div', 'read-a'); const m = Lib.mdParse(String(r.text || '')); const ctx = { last: false, key: 'prev:' + p.tok, sess: p.ws, ans: 'prev', mmKeys: [] };
      for (const b of Array.isArray(m.blocks) ? m.blocks : []) { try { readBlock(box, b, ctx); } catch (x) { /* 이 블록만 건너뛴다 */ } }
      out.push(prevZw(box, 'md'));
    } else if (r.kind === 'csv') {
      const cr = Lib.csvRows(String(r.text || ''), r.sep, Lib.FILE_CSV_ROWS); const rows = cr.rows;
      if (cr.more) out.unshift(el('p', 'prev-cut', T('prev.cutrows', { n: Lib.FILE_CSV_ROWS })));
      const wrap = el('div', 'read-tw'); wrap.tabIndex = 0; const tb = el('table', 'read-table prev-table');
      if (rows.length) {
        const th = el('thead'); const hr = el('tr'); for (const c of rows[0]) { const h = el('th', '', String(c)); h.scope = 'col'; hr.append(h); } th.append(hr); tb.append(th);
        const bd = el('tbody'); for (const row of rows.slice(1)) { const tr = el('tr'); for (let k = 0; k < rows[0].length; k++) tr.append(el('td', '', String(row[k] === undefined ? '' : row[k]))); bd.append(tr); } tb.append(bd);
      }
      wrap.append(tb); out.push(prevZw(wrap, 'csv'));
    } else if (r.kind === 'html' && !p.src) {
      const f = document.createElement('iframe'); f.className = 'prev-frame'; f.setAttribute('sandbox', ''); f.setAttribute('referrerpolicy', 'no-referrer'); f.title = String(r.name || '');
      f.srcdoc = Lib.fileHtmlDoc(String(r.text || '')); out.push(prevFrameBox(f));
    } else if (r.kind === 'pdf' && r.bytes instanceof Uint8Array) {
      // pdf.js 격리 프레임(R18): 불투명 출처, 정해진 주소만. 바이트는 프레임이 준비됐다고 알릴 때 보낸다
      const f = document.createElement('iframe'); f.className = 'prev-frame prev-pdf'; f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('referrerpolicy', 'no-referrer'); f.title = String(r.name || '');
      f.src = 'maru-mm://pdf/index.html'; prevPdf = { frame: f, bytes: r.bytes }; out.push(f);
    } else out.push(prevZw(prevCodeEl(r.text || ''), 'code'));
    if (!(r.kind === 'pdf' && r.bytes instanceof Uint8Array)) prevPdf = null;
    prevBody.replaceChildren(...out);
    prevKind = prevToolKind(r); prevApplyZoom(); prevPinsDraw(); prevToolsSync();
    if (keep) prevBody.scrollTop = top;
  }
  async function prevLoad(first) {
    const p = prev; if (!p || (p.busy && !first)) return; // 칸마다 따로 센다: 앞 칸의 다시 읽기가 새 칸의 첫 읽기를 막지 않는다
    p.busy = true; let r = null;
    try { r = await window.maru.filesRead(p.ws, p.tok, first ? '' : p.key); } catch (x) { r = null; } finally { p.busy = false; }
    if (prev !== p) return;
    if (!r || !r.ok) { if (first) { prevClose(); readDropNote(T('prev.fail')); } return; }
    if (r.same) return;
    const reload = !first && !!p.key && r.key !== p.key; p.key = typeof r.key === 'string' ? r.key : ''; p.r = r; if (reload) { p.at = Date.now(); prevPinsReset(); } // 내용이 바뀌면 짚은 자리가 맞지 않으므로 지운다
    prevDraw(!first);
  }
  async function prevOpen(id, tok) {
    if (!id || !Lib.validOpenToken(tok)) return;
    if (prev && prev.ws === id && prev.tok === tok && !prev.list) { try { prevBody.focus(); } catch (x) { /* 무시 */ } return; }
    prev = { ws: id, tok, key: '', r: null, src: false, list: false, at: 0 }; prevPinsReset(); prevZoom = 1; prevKind = ''; prevToolsSync();
    prevEl.hidden = false; prevHead(null); prevBody.classList.remove('list'); prevBody.replaceChildren();
    layoutPrev(); renderFiles(true);
    // 「읽는 중」은 0.3초 뒤에만 보인다(보통 바로 끝나 깜박임을 막는다). 문서 변환이 3초를 넘으면 한 줄을 더한다
    const p0 = prev; const wait = (ms, f) => setTimeout(() => { if (prev === p0 && !p0.r) f(); }, ms);
    wait(300, () => { const m = el('p', 'prev-empty', T('prev.loading')); m.setAttribute('role', 'status'); prevBody.replaceChildren(m); });
    wait(3000, () => { const m = prevBody.querySelector('.prev-empty'); if (m) m.append(document.createElement('br'), T('prev.slow')); });
    await prevLoad(true);
    try { prevBody.focus({ preventScroll: true }); } catch (x) { /* 무시 */ }
  }
  function prevClose() { prev = null; prevPdf = null; prevKind = ''; prevPinsReset(); prevPinMode(false); prevBigSet(false, true); prevEl.hidden = true; prevBody.replaceChildren(); layoutPrev(); renderFiles(true); }
  // ---- 칸 폭 끌기·크게 보기·확대·짚기(app-shell R18 (8)~(10)) ----
  let prevWUser = null; let prevWRead = false; // 끌어서 정한 폭(px). null 이면 기본 폭. 저장값은 처음 펼 때 colsStore 일 때만 읽는다(시험 화면은 읽지도 쓰지도 않는다)
  let prevZoom = 1; let prevKind = ''; let prevPinOn = false; let prevPins = []; let prevBubPin = null;
  const prevToolsEl = $('prev-tools'); const prevGrip = $('prev-grip'); const prevPinHint = $('prev-pin-hint');
  // 도구 띠가 다루는 종류: 그릴 수 있는 것만(카드·없음·목록은 띠를 숨긴다)
  function prevToolKind(r) {
    if (!prev || prev.list || !r) return '';
    if (r.kind === 'pdf' && r.bytes instanceof Uint8Array) return 'pdf';
    if (r.kind === 'img' && typeof r.data === 'string') return 'img';
    if (r.kind === 'office' || (r.kind === 'html' && !prev.src)) return 'frame';
    if (r.kind === 'md') return 'md'; if (r.kind === 'csv') return 'csv';
    if (r.kind === 'gone' || r.kind === 'card') return '';
    return 'code';
  }
  function prevToolsSync() {
    const on = !!prevKind; prevToolsEl.hidden = !on;
    if (!on) { prevPinMode(false); prevBubClose(true); }
    $('prev-zval').textContent = Lib.prevZoomLabel(prevZoom);
    $('prev-zout').disabled = prevZoom <= Lib.PREV_ZOOM_STEPS[0] + 0.001; $('prev-zin').disabled = prevZoom >= Lib.PREV_ZOOM_STEPS[Lib.PREV_ZOOM_STEPS.length - 1] - 0.001;
    const big = colsEl.classList.contains('prev-big'); const bb = $('prev-big'); bb.textContent = T(big ? 'prev.big.off' : 'prev.big'); bb.setAttribute('aria-pressed', String(big));
    const pb = $('prev-pin'); pb.setAttribute('aria-pressed', String(prevPinOn)); pb.title = T('prev.pin.tip');
    prevPinHint.hidden = !prevPinOn; prevPinHint.textContent = prevPinOn ? T('prev.pin.hint') : '';
    prevGrip.title = T('prev.grip.tip');
  }
  // 확대를 감싸는 칸: md·표·코드는 CSS zoom(글이 다시 흐른다), 그림은 폭을 배율만큼
  function prevZw(child, kind) { const w = el('div', 'prev-zw'); w.dataset.k = kind; w.append(child); return w; }
  // html·오피스 틀: 짚기 때만 위에 덮개를 깔아 누른 자리를 받는다(틀 안은 스크립트가 없어 들여다볼 수 없다)
  function prevFrameBox(f) { const b = el('div', 'prev-fbox'); const c = el('div', 'prev-fcover'); b.append(f, c); return b; }
  function prevApplyZoom() {
    const z = prevZoom;
    for (const w of prevBody.querySelectorAll('.prev-zw')) {
      if (w.dataset.k === 'img') { w.style.width = z === 1 ? '' : (z * 100) + '%'; const im = w.querySelector('.prev-img'); if (im) { im.classList.toggle('zoomed', z !== 1); im.style.width = z === 1 ? '' : '100%'; } }
      else w.style.zoom = z === 1 ? '' : String(z);
      for (const m of w.querySelectorAll('.prev-pinm')) m.style.zoom = w.dataset.k === 'img' || z === 1 ? '' : String(1 / z); // 표지는 배율과 상관없이 같은 크기
    }
    for (const f of prevBody.querySelectorAll('.prev-fbox>.prev-frame')) f.style.zoom = z === 1 ? '' : String(z);
    if (prevPdf && prevPdf.frame.contentWindow) prevPdf.frame.contentWindow.postMessage({ t: 'pdf-zoom', z }, '*');
  }
  function prevZoomBy(dir) {
    if (!prevKind) return; const nz = Lib.prevZoomStep(prevZoom, dir); if (nz === prevZoom) { prevToolsSync(); return; }
    const sh = prevBody.scrollHeight; const ratio = sh > 0 ? prevBody.scrollTop / sh : 0; // 보던 자리를 비율로 지킨다
    prevZoom = nz; prevApplyZoom(); prevPinsPlace(); prevToolsSync(); prevBody.scrollTop = Math.round(ratio * prevBody.scrollHeight);
  }
  function prevZoomKey(e) { // ⌘+ / ⌘- / ⌘0 (Ctrl 도 받는다). 아니면 null
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
    if (e.key === '+' || e.key === '=') return 1; if (e.key === '-' || e.key === '_') return -1; if (e.key === '0') return 0;
    return null;
  }
  $('prev-zin').addEventListener('click', () => prevZoomBy(1));
  $('prev-zout').addEventListener('click', () => prevZoomBy(-1));
  $('prev-zval').addEventListener('click', () => prevZoomBy(0));
  let prevWheelAt = 0;
  prevBody.addEventListener('wheel', (e) => { // 트랙패드 오므리기·⌘스크롤: 단계 하나씩(짧게 여러 번 오는 것은 모은다)
    if (!(e.ctrlKey || e.metaKey) || !prevKind) return; e.preventDefault();
    const now = Date.now(); if (now - prevWheelAt < 90 || Math.abs(e.deltaY) < 1) return; prevWheelAt = now; prevZoomBy(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  // 크게 보기: 칸이 무대 전체(양옆 16px 여백)를 덮는다. 끌어서 정한 폭은 그대로 두었다가 되돌릴 때 쓴다
  function prevBigSet(on, quiet) { colsEl.classList.toggle('prev-big', !!on); if (!quiet) { layoutPrev(); prevToolsSync(); } }
  $('prev-big').addEventListener('click', () => { prevBigSet(!colsEl.classList.contains('prev-big')); });
  // 폭 끌기: 칸의 안쪽 가장자리(대화 칼럼 쪽). 두 번 누르면 기본 폭. 방향키로 24px 씩
  let prevDragW = null;
  function prevWSet(w, save) {
    const c = Lib.prevWClamp(w, colsEl.clientWidth); if (c === null) return;
    prevWUser = c; colsEl.style.setProperty('--prev-w', c + 'px');
    if (save) { if (colsStore) { try { localStorage.setItem(Lib.PREV_W_KEY, String(c)); } catch (x) { /* 무시 */ } } layoutPrev(); }
  }
  const prevGripSign = () => (colsEl.classList.contains('prev-left') ? 1 : -1); // 오른쪽에 붙은 칸은 왼쪽으로 끌면 넓어진다
  prevGrip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || colsEl.classList.contains('prev-big')) return; e.preventDefault();
    prevDragW = { x: e.clientX, w: prevEl.getBoundingClientRect().width, id: e.pointerId };
    try { prevGrip.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
    prevGrip.classList.add('drag'); document.body.classList.add('prev-dragging');
  });
  let prevDragRaf = 0;
  prevGrip.addEventListener('pointermove', (e) => {
    if (!prevDragW || e.pointerId !== prevDragW.id) return; prevWSet(prevDragW.w + prevGripSign() * (e.clientX - prevDragW.x), false);
    if (!prevDragRaf) prevDragRaf = requestAnimationFrame(() => { prevDragRaf = 0; if (!prevEl.hidden) { wgPass(); prevPinsPlace(); } });
  });
  const prevGripEnd = (e) => { if (!prevDragW || (e && e.pointerId !== prevDragW.id)) return; prevDragW = null; prevGrip.classList.remove('drag'); document.body.classList.remove('prev-dragging'); prevWSet(prevWUser, true); };
  prevGrip.addEventListener('pointerup', prevGripEnd); prevGrip.addEventListener('pointercancel', prevGripEnd);
  prevGrip.addEventListener('dblclick', () => { prevWUser = null; if (colsStore) { try { localStorage.removeItem(Lib.PREV_W_KEY); } catch (x) { /* 무시 */ } } layoutPrev(); });
  prevGrip.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation();
    prevWSet(prevEl.getBoundingClientRect().width + prevGripSign() * (e.key === 'ArrowLeft' ? -24 : 24), true);
  });
  // 짚기: 켜고 문서를 누르면 번호 표지가 생기고 말풍선에 고칠 내용을 적는다. 보내면 위치·그 자리 글을 인용으로 붙여 읽기 화면의 보내기 길로 보낸다
  function prevPinMode(on) {
    prevPinOn = !!on && !!prevKind; prevBody.classList.toggle('pinning', prevPinOn);
    if (prevPdf && prevPdf.frame.contentWindow) prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pinmode', on: prevPinOn }, '*');
    if (!prevPinOn) prevBubClose(true);
    if (prevToolsEl) { const pb = $('prev-pin'); pb.setAttribute('aria-pressed', String(prevPinOn)); prevPinHint.hidden = !prevPinOn; prevPinHint.textContent = prevPinOn ? T('prev.pin.hint') : ''; }
  }
  $('prev-pin').addEventListener('click', () => prevPinMode(!prevPinOn));
  function prevPinsReset() { prevBubClose(true); prevPins = []; }
  function prevPdfSync() { if (prevPdf && prevPdf.frame.contentWindow) { prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pins', pins: prevPins.map((p) => ({ n: p.n, page: p.page, x: p.x, y: p.y, sent: !!p.sent })) }, '*'); prevPdf.frame.contentWindow.postMessage({ t: 'pdf-pinmode', on: prevPinOn }, '*'); } }
  function prevPinsDraw() { // DOM 종류(md·표·코드·그림)와 html 덮개의 표지를 다시 그린다. PDF 는 틀이 그린다
    for (const m of prevBody.querySelectorAll('.prev-pinm')) m.remove();
    const host = prevBody.querySelector('.prev-zw') || prevBody.querySelector('.prev-fcover');
    if (host) for (const p of prevPins) {
      if (p.page) continue;
      const m = el('span', 'prev-pinm' + (p.sent ? ' sent' : ''), String(p.n)); m.style.left = (p.x * 100) + '%'; m.style.top = (p.y * 100) + '%'; m._pin = p;
      m.setAttribute('role', 'img'); m.setAttribute('aria-label', T('prev.pin.aria', { n: p.n })); host.append(m);
    }
    prevApplyZoom(); prevPinsPlace(); prevPdfSync();
  }
  // 글이 다시 흐르는 종류(md·표·코드)의 표지는 짚은 요소에 붙여 둔다: 확대·폭 바꾸기 뒤에도 그 문단·칸·줄을 가리킨다
  function prevPinsPlace() {
    for (const m of prevBody.querySelectorAll('.prev-zw>.prev-pinm')) {
      const p = m._pin; const zw = m.parentElement; if (!p || !p.anchor || !p.anchor.isConnected || !zw.contains(p.anchor)) continue;
      const z = zw.dataset.k === 'img' ? 1 : prevZoom; const zr = zw.getBoundingClientRect(); const ar = p.anchor.getBoundingClientRect();
      m.style.left = ((ar.left - zr.left + p.ax * ar.width) / z) + 'px'; m.style.top = ((ar.top - zr.top + p.ay * ar.height) / z) + 'px';
    }
  }
  // DOM 종류에서 누른 자리의 글: md 는 그 문단, 코드는 그 줄(줄 번호), 표는 그 칸(행 번호·열 이름)
  function prevPickDom(e, zw) {
    const r = zw.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return null;
    const pin = { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)), text: '' };
    const k = zw.dataset.k; const t = e.target && e.target.nodeType === 1 ? e.target : null;
    const anchorAt = (a) => { const ar = a.getBoundingClientRect(); if (ar.width > 0 && ar.height > 0) { pin.anchor = a; pin.ax = Math.max(0, Math.min(1, (e.clientX - ar.left) / ar.width)); pin.ay = Math.max(0, Math.min(1, (e.clientY - ar.top) / ar.height)); } };
    if (k === 'md' && t) { const b = t.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, dt, dd, pre'); if (b && zw.contains(b)) { pin.text = b.textContent || ''; anchorAt(b); } }
    else if (k === 'csv' && t) {
      const c = t.closest('td, th'); const tr = c && c.closest('tr');
      if (c && tr && zw.contains(c)) {
        pin.text = c.textContent || ''; anchorAt(c); const ci = [...tr.children].indexOf(c); const head = zw.querySelector('thead tr');
        if (head && head.children[ci] && c.tagName === 'TD') pin.col = head.children[ci].textContent || '';
        const body = tr.parentElement; if (body && body.tagName === 'TBODY') pin.row = [...body.children].indexOf(tr) + 1;
      }
    } else if (k === 'code') {
      const pre = zw.querySelector('pre'); const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (pre && cr && pre.contains(cr.startContainer)) {
        let off = 0; const tw = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); let n = tw.nextNode();
        while (n && n !== cr.startContainer) { off += n.nodeValue.length; n = tw.nextNode(); }
        off += cr.startOffset; const all = pre.textContent || ''; const before = all.slice(0, off);
        pin.line = before.split('\n').length; const st = before.lastIndexOf('\n') + 1; const en = all.indexOf('\n', off);
        pin.text = all.slice(st, en < 0 ? all.length : en); anchorAt(pre);
      }
    }
    return pin;
  }
  prevBody.addEventListener('click', (e) => {
    if (!prevPinOn || !prev) return;
    const cover = e.target && e.target.closest ? e.target.closest('.prev-fcover') : null;
    if (cover) { const r = cover.getBoundingClientRect(); if (r.width > 0 && r.height > 0) prevPinPick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, view: true, text: '' }, e.clientX, e.clientY); e.preventDefault(); return; }
    const zw = e.target && e.target.closest ? e.target.closest('.prev-zw') : null; if (!zw || !prevBody.contains(zw)) return;
    e.preventDefault(); e.stopPropagation(); const pin = prevPickDom(e, zw); if (pin) prevPinPick(pin, e.clientX, e.clientY);
  }, true);
  // 말풍선(칸 안에 떠 있다)
  const prevBub = el('div', 'prev-bub'); prevBub.hidden = true; prevBub.setAttribute('role', 'dialog');
  const prevBubH = el('div', 'prev-bub-h'); const prevBubN = el('span', 'prev-bub-n'); const prevBubT = el('span', 'min0'); prevBubH.append(prevBubN, prevBubT);
  const prevBubQ = el('p', 'prev-bub-q'); const prevBubTa = el('textarea', 'prev-bub-ta'); prevBubTa.rows = 3;
  const prevBubB = el('div', 'prev-bub-b'); const prevBubX = el('button', 'btn ghost read-x'); prevBubX.type = 'button'; const prevBubS = el('button', 'btn primary read-x'); prevBubS.type = 'button';
  prevBubB.append(prevBubX, prevBubS); prevBub.append(prevBubH, prevBubQ, prevBubTa, prevBubB); prevEl.append(prevBub);
  function prevPinWhere(p) { // 말풍선 머리의 짧은 위치
    const bits = [];
    if (p.page) bits.push(T('prev.pin.q.page', { n: p.page })); if (p.line) bits.push(T('prev.pin.q.line', { n: p.line })); if (p.row) bits.push(T('prev.pin.q.row', { n: p.row }));
    if (!bits.length) bits.push(T('prev.pin.q.pos', { x: Math.round(p.x * 100), y: Math.round(p.y * 100) }));
    return bits.join(' · ');
  }
  function prevPinPick(pin, cx, cy) {
    if (!prev || !prevKind) return;
    if (prevBubPin && !prevBubPin.sent) { const old = prevBubPin; prevPins = prevPins.filter((p) => p !== old); } // 아직 보내지 않은 표지는 새 자리로 옮긴다
    const p = { n: prevPins.length + 1, x: Math.max(0, Math.min(1, pin.x)), y: Math.max(0, Math.min(1, pin.y)), page: pin.page || 0, line: pin.line || 0, row: pin.row || 0, col: pin.col || '', view: !!pin.view, text: Lib.prevPinText(pin.text || ''), sent: false, anchor: pin.anchor || null, ax: pin.ax || 0, ay: pin.ay || 0 };
    p.noPos = !!p.anchor && (!!p.text || !!p.line); // 글이 다시 흐르는 종류는 쪽 안 비율이 배율·폭에 따라 바뀌므로 인용에 넣지 않는다(글·줄·칸으로 가리킨다)
    prevPins.push(p); prevBubPin = p; prevPinsDraw();
    prevBubN.textContent = String(p.n); prevBubT.textContent = prevPinWhere(p);
    prevBubQ.textContent = p.text; prevBubQ.hidden = !p.text;
    prevBubTa.placeholder = T('prev.pin.ph'); prevBubX.textContent = T('prev.pin.cancel'); prevBubS.textContent = T('prev.pin.send'); prevBub.setAttribute('aria-label', T('prev.pin.aria', { n: p.n }));
    const keep = prevBub.hidden ? '' : prevBubTa.value; prevBubTa.value = keep; prevBub.hidden = false;
    const wr = prevEl.getBoundingClientRect(); const bw = prevBub.offsetWidth || 280; const bh = prevBub.offsetHeight || 170;
    let left = cx - wr.left - 18; left = Math.max(12, Math.min(left, wr.width - bw - 12));
    let top = cy - wr.top + 14; if (top + bh > wr.height - 12) top = Math.max(12, cy - wr.top - bh - 30);
    prevBub.style.left = Math.round(left) + 'px'; prevBub.style.top = Math.round(top) + 'px';
    try { prevBubTa.focus(); } catch (x) { /* 무시 */ }
  }
  function prevBubClose(drop) {
    if (drop && prevBubPin && !prevBubPin.sent) { const gone = prevBubPin; prevPins = prevPins.filter((p) => p !== gone); prevBubPin = null; prevPinsDraw(); }
    prevBubPin = null;
    if (prevBub) {
      const had = prevBub.contains(document.activeElement); prevBub.hidden = true; prevBubTa.value = '';
      if (had && !prevEl.hidden) { try { (prevPinOn ? $('prev-pin') : prevBody).focus({ preventScroll: true }); } catch (x) { /* 무시 */ } } // 초점을 칸 안에 둔다: 그래야 이어서 Esc·⌘+/− 가 듣는다
    }
  }
  // @MX:ANCHOR [ui-prev-pin] 짚은 곳을 답글 인용과 함께 보내기 길로 보낸다
  // @MX:SPEC docs/specs/app-shell.md
  // @MX:WARN pty 에 직접 쓰지 않는다. 입력창 인용 줄(readReplyPick)과 보통 보내기(readSendNow)만 쓴다
  // @MX:REASON 보내기 규칙(readCanSend*)·작업 중 대기열·명령 막기를 그대로 거쳐야 한다
  async function prevPinSend() {
    const p = prevBubPin; const ask = prevBubTa.value.trim(); if (!p || !prev) return;
    if (ask === '') { try { prevBubTa.focus(); } catch (x) { /* 무시 */ } return; }
    if (prev.ws !== activeId || !readCurId || readCurId !== activeId || readEl.hidden) { readDropNote(T('prev.pin.no')); return; }
    if (readSending) { readDropNote(T('prev.pin.no')); return; } // 앞 글을 보내는 중이면 말풍선을 그대로 둔다(작업 중 보내기·대기열은 readSendNow 가 정한다)
    const r = prev.r || {};
    const quote = Lib.prevPinQuote(Object.assign({}, p, { name: r.name, dir: r.dir }, p.noPos ? { x: NaN, y: NaN } : {}), { head: T('prev.pin.q.head'), file: T('prev.pin.q.file'), where: T('prev.pin.q.where'), page: T('prev.pin.q.page'), line: T('prev.pin.q.line'), row: T('prev.pin.q.row'), col: T('prev.pin.q.col'), pos: T('prev.pin.q.pos'), view: T('prev.pin.q.view'), text: T('prev.pin.q.text') });
    const draft = readTa.value; const had = readReplies.get(readCurId) || null;
    const empty = draft.trim() === '' && readAtts.length === 0 && readPasteCards().length === 0 && !had && !/^\s*\//.test(ask);
    readReplyPick(had ? had.text + '\n\n' + quote : quote); // 이미 고른 답글 인용이 있으면 지우지 않고 뒤에 잇는다
    readTa.value = draft.trim() === '' ? ask : draft.replace(/\s+$/, '') + '\n' + ask; readTa.dispatchEvent(new Event('input', { bubbles: true }));
    prevBubPin = null; prevBub.hidden = true; prevBubTa.value = '';
    if (!empty) { p.sent = true; prevPinsDraw(); readDropNote(T('prev.pin.put')); return; } // 쓰던 글·인용·첨부가 있으면 보내지 않고 합쳐 둔다(사용자가 보낸다)
    await readSendNow();
    p.sent = true; prevPinsDraw(); // 보내기가 막혀도 글은 입력창에 남는다(표지는 「입력창으로 넘김」으로 흐리게 둔다)
  }
  prevBubS.addEventListener('click', prevPinSend);
  prevBubX.addEventListener('click', () => prevBubClose(true));
  prevBubTa.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); prevPinSend(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); prevBubClose(true); }
  });
  function prevEsc() { // Esc: 말풍선 → 짚기 → 크게 보기 → 칸 닫기 순으로 하나씩 물러난다
    if (!prevBub.hidden) { prevBubClose(true); return; }
    if (prevPinOn) { prevPinMode(false); return; }
    if (colsEl.classList.contains('prev-big')) { prevBigSet(false); return; }
    prevClose();
  }
  async function prevOpenExt() { if (!prev) return; let r = null; try { r = await window.maru.filesOpen(prev.ws, prev.tok); } catch (x) { r = null; } if (!r || !r.ok) readDropNote(T('prev.fail')); }
  $('prev-open').addEventListener('click', prevOpenExt);
  $('prev-reveal').addEventListener('click', async () => { if (!prev) return; let r = null; try { r = await window.maru.filesReveal(prev.ws, prev.tok); } catch (x) { r = null; } if (!r || !r.ok) readDropNote(T('prev.fail')); });
  $('prev-close').addEventListener('click', prevClose);
  $('prev-list').addEventListener('click', () => { if (!prev) return; prev.list = !prev.list; if (prev.list) { filesTick(); prevPinMode(false); prevBubClose(true); } prevDraw(false); renderFiles(true); });
  $('prev-render').addEventListener('click', () => { if (!prev || !prev.src) return; prev.src = false; prevPinsReset(); prevDraw(false); });
  $('prev-source').addEventListener('click', () => { if (!prev || prev.src) return; prev.src = true; prevPinsReset(); prevDraw(false); });
  prevEl.addEventListener('keydown', (e) => {
    if (modalOpen() || e.isComposing) return;
    const zk = prevZoomKey(e); if (zk !== null) { e.preventDefault(); e.stopPropagation(); prevZoomBy(zk); return; }
    if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); prevEsc();
  });
  window.addEventListener('resize', () => { if (!prevEl.hidden) layoutPrev(); });
  let filesWs = null;
  setInterval(() => { if (prev && prev.ws !== activeId) prevClose(); if (filesWs !== activeId) { filesWs = activeId; filesItems = []; renderFiles(); filesTick(); } }, 250); // 작업 공간이 바뀌면 바로 닫고 목록을 비운다(다른 작업 공간의 목록을 남기지 않는다)
  setInterval(() => { filesTick(); if (prev && !prev.list && !document.hidden) prevLoad(false); }, FILES_TICK_MS);
  setTimeout(filesTick, 300);
