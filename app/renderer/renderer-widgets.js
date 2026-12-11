'use strict';
// @MX:NOTE 렌더러 위젯·칩 선반 부분(renderer-read.js 다음, renderer-side.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  // ---- 위젯과 칩 선반(app-shell R19) ----
  // 카드 열 개(status·inbox·todo·files·proj·sched·cal·squad·skills·usage)는 무대의 양옆 여백에 놓이는 위젯이다. 접히면 머리줄 오른쪽의 칩이다.
  // 자리 판정은 모두 lib 의 layout 순수 함수가 한다(칸 격자·세로 압축·밀려남). 여기는 DOM 과 포인터만 다룬다. 저장은 localStorage maru.layout.v2(v1 은 한 번 읽어 옮긴다. 시험 모드에서는 저장·읽기 없음).
  // @MX:ANCHOR [wg-layout] 위젯 열 개의 정의와 배치 상태
  // @MX:SPEC docs/specs/app-shell.md
  // @MX:REASON 대화 칼럼(읽기 화면·터미널·입력창)을 덮지 않는 것과 위젯끼리 겹치지 않는 것은 칸 격자 규칙(a)(b)다. 자리 계산을 이 함수 밖에서 하지 않는다.
  const WG_DEFS = [
    { id: 'status', src: 'status-card', title: () => T('wg.title.status') },
    { id: 'inbox', src: 'inbox', title: () => T('inbox.title'), list: 'inbox-approvals' },
    { id: 'todo', src: 'todo-card', title: () => T('todo.title'), list: 'quests' },
    { id: 'files', src: 'files-card', title: () => T('files.title'), list: 'files-list' },
    { id: 'proj', src: 'proj-card', title: () => T('proj.eyebrow'), list: 'projects' },
    { id: 'sched', src: 'sched-card', title: () => T('sched.eyebrow'), list: 'sched-list' },
    { id: 'cal', src: 'cal-card', title: () => T('wg.title.cal') },
    { id: 'squad', src: 'squad-card', title: () => T('squad.eyebrow'), list: 'party' },
    { id: 'skills', src: 'skills-card', title: () => T('skills.title'), list: 'skills' },
    { id: 'usage', src: 'usage', title: () => T('wg.title.usage') },
  ];
  const WG_ORDER = WG_DEFS.map((d) => d.id);
  let wgLayout = Lib.layoutDefaults(); let wgStore = false; let wgGut = null; let wgRes = {}; let wgDrag = null; let wgNoteTimer = null;
  const wgUserOpen = new Set(); // 이번 실행에서 사용자가 편 위젯: 새 시작 화면(reading-view R51) 동안은 이것만 보인다
  const wgShownNow = (id) => !!(wgRes[id] && wgRes[id].open) && (!startShown || wgUserOpen.has(id));
  let wgLayer = null; let wgPh = null; let wgPhL = null; let wgCells = null; let wgMenu = null; let wgNote = null; let wgLive = null; let wgSig = ''; const wgEls = new Map(); const wgChips = new Map(); const wgWasOpen = new Map();
  const wgEff = () => { const lay = { v: 2, w: {} }; for (const d of WG_DEFS) { const s = wgLayout.w[d.id]; const e = wgEls.get(d.id); lay.w[d.id] = e && e.src.hidden ? { ...s, open: false } : s; } return lay; }; // 내용이 없는 위젯은 닫힌 것으로 본다
  function wgAdopt(lay) { for (const d of WG_DEFS) { const n = lay.w[d.id]; const o = wgLayout.w[d.id]; if (n) wgLayout.w[d.id] = { side: n.side, col: n.col, row: n.row, size: n.size, open: o.open, ...(n.fold === true ? { fold: true } : {}) }; } } // 압축 결과를 저장값에 옮긴다(open 은 그대로, fold 는 결과를 따른다)
  function wgSay(msg) { wgLive.textContent = ''; setTimeout(() => { wgLive.textContent = msg; }, 30); } // 같은 글이 이어져도 읽히도록 비웠다 다시 채운다
  const wgSizeText = (s, cols) => { const d = Lib.sizeDims(s, cols); return T('wg.size.' + s) + ' ' + d.c + '×' + d.r; };
  function wgSave() { if (!wgStore) return; try { localStorage.setItem(Lib.LAYOUT_KEY, JSON.stringify(wgLayout)); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
  const wgSvg = (d, w, h, fill) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('width', String(w)); s.setAttribute('height', String(h)); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h); s.setAttribute('aria-hidden', 'true'); for (const c of d) { const n = document.createElementNS('http://www.w3.org/2000/svg', c.t); for (const k of Object.keys(c.a)) n.setAttribute(k, c.a[k]); s.append(n); } if (fill) s.setAttribute('fill', fill); return s; };
  const wgSrcOf = (d) => $(d.src);
  const wgCountOf = (d) => { const l = d.list ? $(d.list) : null; return l ? l.children.length : 0; };
  function wgAttn(d) { // 승인 대기가 있는가: 주황 점(접혀 있어도, 펼쳐 있어도 남는다). 안 읽음은 주황이 아니다(wgUnseen)
    if (d.id !== 'inbox') return false;
    const ib = lastPanels && lastPanels.inbox ? lastPanels.inbox : null;
    return !!ib && Array.isArray(ib.approvals) && ib.approvals.length > 0;
  }
  function wgUnseen(d) { // 안 읽은 알림이 있는가: 칩 둘레 고리(--accent2)
    if (d.id !== 'inbox') return false;
    const ib = lastPanels && lastPanels.inbox ? lastPanels.inbox : null;
    return !!ib && Number(ib.unseen) > 0;
  }
  function wgFlashNote(msg) { wgNote.textContent = msg; wgNote.hidden = false; clearTimeout(wgNoteTimer); wgNoteTimer = setTimeout(() => { wgNote.hidden = true; }, 3500); }
  function wgToggle(id) {
    if (!wgGut) return;
    const s = wgLayout.w[id]; const r = wgRes[id];
    if (startShown && r && r.open && !wgUserOpen.has(id)) { wgUserOpen.add(id); wgPass(); return; } // 시작 화면에서 가려진 위젯은 칩을 누르면 편다(저장값 open 은 그대로)
    if (r && r.open) { wgUserOpen.delete(id); s.open = false; wgSave(); wgPass(); return; }
    wgUserOpen.add(id);
    const back = Lib.layoutDropAt(wgEff(), id, s.side, s.col, s.row, wgGut, s.size); // 저장된 자리·크기(접힘 포함)로 먼저 돌려 놓는다
    if (back.ok) { s.open = true; wgAdopt(back.layout); wgSave(); wgPass(); return; }
    const at = Lib.layoutPlaceNew(wgEff(), id, wgGut); // 자리가 없으면: 저장된 여백의 압축 결과 맨 아래에 첫 허용 단계로, 넘치면 다른 여백
    if (!at) { wgFlashNote(T('wg.nospace')); return; } // 저장값은 바꾸지 않는다(자동 접힘 위젯은 창이 넓어지면 원래 자리로 펴져야 한다)
    wgLayout.w[id] = { open: true, side: at.side, col: at.col, row: at.row, size: at.size }; wgSave(); wgPass();
  }
  function wgFold(id, want) { // 제목을 누르면 그 자리에서 접고(머리줄 한 줄) 다시 누르면 편다. 펴서 아래가 넘치면 펴지 않는다
    const x = wgRes[id]; if (wgDrag || !wgGut || !x || !x.open) return false;
    const lay = wgEff(); const cur = lay.w[id]; const to = typeof want === 'boolean' ? want : cur.fold !== true;
    if ((cur.fold === true) === to) return true;
    const r = Lib.layoutDropAt(lay, id, x.side, x.col, x.row, wgGut, undefined, { fold: to });
    if (!r.ok) { wgFlashNote(T('wg.nofit')); return false; }
    wgAdopt(r.layout); wgSave(); wgPass(); return true;
  }
  function wgReset() { wgLayout = Lib.layoutDefaults(); wgSave(); colwUser = null; colwSave(); wgPass(); } // 칼럼 폭(maru.colw.v1)도 함께 기본값으로 // v2 를 기본값으로 덮어쓴다(지우면 v1 이 다시 옮겨진다)
  function wgBuild() {
    wgLayer = el('div', 'wg-layer'); wgLayer.id = 'wg-layer';
    wgCells = el('div', 'wg-cells'); wgCells.setAttribute('aria-hidden', 'true'); // 끄는 동안만 칸 윤곽이 든다
    wgPh = el('div', 'wg-ph'); wgPh.hidden = true; wgPh.setAttribute('aria-hidden', 'true'); wgPhL = el('span', 'wg-ph-l'); wgPh.append(wgPhL); // 놓을 자리 표시
    wgNote = el('div', 'wg-note'); wgNote.hidden = true; wgNote.setAttribute('role', 'status');
    wgLive = el('div', 'sr-only'); wgLive.setAttribute('aria-live', 'polite'); wgLive.setAttribute('role', 'status'); // 키보드·끌기 알림
    wgLayer.append(wgCells, wgPh, wgNote, wgLive);
    for (const d of WG_DEFS) {
      const src = wgSrcOf(d); if (!src) continue;
      const sh = el('section', 'wg'); sh.id = 'wg-' + d.id; sh.setAttribute('role', 'region'); sh.hidden = true;
      const head = el('div', 'wg-h');
      const grip = el('button', 'wg-grip'); grip.type = 'button'; // 옮기기 손잡이(점 6개). 위젯을 옮기는 것은 이것뿐이다
      grip.append(wgSvg([{ t: 'circle', a: { cx: 2, cy: 2, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 2, r: 1.2 } }, { t: 'circle', a: { cx: 2, cy: 6, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 6, r: 1.2 } }, { t: 'circle', a: { cx: 2, cy: 10, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 10, r: 1.2 } }], 8, 12, 'currentColor'));
      const dot = el('span', 'wg-dot'); dot.hidden = true; dot.setAttribute('aria-hidden', 'true');
      const ttl = el('button', 'wg-t'); ttl.type = 'button'; ttl.setAttribute('aria-expanded', 'true'); ttl.setAttribute('aria-controls', 'wg-body-' + d.id); // 제목을 누르면 접고 편다
      ttl.addEventListener('click', () => wgFold(d.id));
      const cnt = el('span', 'wg-c');
      head.append(grip, dot, ttl, cnt);
      const body = el('div', 'wg-body'); body.id = 'wg-body-' + d.id; body.append(src);
      const rz = el('span', 'wg-rz'); rz.setAttribute('aria-hidden', 'true');
      rz.append(wgSvg([{ t: 'path', a: { d: 'M13 6L6 13M13 10l-3 3', stroke: 'var(--mute)', 'stroke-width': 1.5, 'stroke-linecap': 'round', fill: 'none' } }], 16, 16));
      grip.addEventListener('keydown', (e) => wgKey(d.id, e));
      grip.addEventListener('pointerdown', (e) => wgDown(d.id, 'move', e)); rz.addEventListener('pointerdown', (e) => wgDown(d.id, 'size', e));
      head.addEventListener('contextmenu', (e) => wgMenuOpen(d.id, e));
      sh.append(head, body, rz); wgLayer.append(sh);
      wgEls.set(d.id, { sh, dot, ttl, cnt, grip, src, body, rz }); body.addEventListener('scroll', () => wgFade(d.id), { passive: true });
      const chip = el('button', 'chip'); chip.type = 'button'; chip.setAttribute('aria-pressed', 'false'); chip.dataset.wg = d.id;
      const cl = el('span', 'cl'); const cn = el('span', 'cn'); const cd = el('span', 'cdot'); cd.hidden = true; cd.setAttribute('aria-hidden', 'true');
      chip.append(cl, cn, cd); chip.addEventListener('click', () => wgToggle(d.id));
      $('wg-shelf').append(chip); wgChips.set(d.id, { chip, cl, cn, cd });
    }
    colsEl.append(wgLayer);
  }
  function wgSet(node, name, v) { if (node.getAttribute(name) !== v) node.setAttribute(name, v); }
  function wgFade(id) { // 내용이 단계 높이보다 길면 아래를 흐리게(.more). 위젯 안에서 스크롤한다
    const e = wgEls.get(id); if (!e || e.sh.hidden) return;
    const more = e.body.scrollHeight - e.body.scrollTop - e.body.clientHeight > 2; if (e.sh.classList.contains('more') !== more) e.sh.classList.toggle('more', more);
  }
  function wgLabels() { // 제목·개수·표지(문구가 바뀌거나 내용이 바뀔 때)
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); const c = wgChips.get(d.id); if (!e) continue;
      const t = d.title(); const n = d.list ? wgCountOf(d) : 0; const at = wgAttn(d); const un = wgUnseen(d); const r = wgRes[d.id]; const auto = !!(r && r.auto);
      if (e.ttl.textContent !== t) e.ttl.textContent = t;
      const ns = n > 0 ? String(n) : ''; if (e.cnt.textContent !== ns) e.cnt.textContent = ns;
      wgSet(e.sh, 'aria-label', t + (n > 0 ? ' ' + n : '')); // 매초 불리므로 값이 바뀔 때만 쓴다
      const gl = T('wg.grip.aria'); wgSet(e.grip, 'aria-label', gl); wgSet(e.grip, 'title', gl); wgSet(e.grip, 'aria-description', T('wg.kbd.hint'));
      if (e.dot.hidden !== !at) e.dot.hidden = !at;
      wgFade(d.id);
      if (c.cl.textContent !== t) c.cl.textContent = t;
      if (c.cn.textContent !== ns) c.cn.textContent = ns;
      if (c.cd.hidden !== !at) c.cd.hidden = !at;
      if (c.chip.classList.contains('unread') !== un) c.chip.classList.toggle('unread', un);
      if (c.chip.classList.contains('auto') !== auto) c.chip.classList.toggle('auto', auto);
      wgSet(c.chip, 'title', auto ? T('wg.autofold') : ''); wgSet(c.chip, 'aria-label', t + (n > 0 ? ' ' + n : '') + (at || un ? ' · ' + T('ws.unread.aria') : '') + (auto ? ' · ' + T('wg.autofold') : ''));
      const ch = !!e.src.hidden && !(r && r.open); if (c.chip.hidden !== ch) c.chip.hidden = ch; // 내용이 없는 위젯(예: 만든 파일 0개)은 칩도 숨긴다
    }
  }
  // @MX:ANCHOR [wg-pass] 창·저장값·내용이 바뀔 때 위젯 자리와 칩을 다시 맞춘다
  // @MX:SPEC docs/specs/app-shell.md
  function wgPass() { // 멱등: 창 크기·저장값·내용·미리보기 칸이 바뀔 때마다 부른다
    if (!wgLayer) return;
    const r = colsEl.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return;
    if (wgDrag && (wgDrag.sw !== Math.floor(r.width) || wgDrag.sh !== Math.floor(r.height))) { wgUp(null, true); return; } // 끄는 중에 창 크기가 바뀌면 끌기를 취소하고 원래 자리로 되돌린다(wgUp 이 다시 맞춘다)
    const colW = Lib.layoutColWUser(r.width, colwUser); colsEl.style.setProperty('--col-w', colW + 'px');
    wgGut = Lib.layoutGutters(r.width, r.height, colW); colwSync(colW, r.width);
    wgRes = Lib.layoutResolve(wgDrag ? wgDrag.cand : wgEff(), wgGut, WG_ORDER); // 끄는 중에는 놓을 자리를 가정한 배치(다른 위젯이 밀려난 모양)
    const prevOpen = !$('prev').hidden;
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); if (!e) continue; const x = wgRes[d.id];
      const show = !!(x && x.open && x.rect) && !(prevOpen && x.side === 'R') && wgShownNow(d.id); // 시작 화면이면 사용자가 편 것만. 미리보기 칸이 열려 있는 동안 오른쪽 여백의 위젯은 숨긴다
      const floating = wgDrag && wgDrag.id === d.id && wgDrag.mode === 'move'; // 끄는 위젯은 포인터를 따라 떠 있다
      if (!floating) {
        const fresh = e.sh.hidden && show; e.sh.hidden = !show;
        if (show) { const q = x.rect; if (fresh) e.sh.style.transition = 'none'; Object.assign(e.sh.style, { width: q.w + 'px', height: q.h + 'px', transform: 'translate(' + q.x + 'px,' + q.y + 'px)' }); e.sh.dataset.size = x.size; e.sh.dataset.cols = String(x.c); e.sh.classList.toggle('fold', x.fold === true); wgSet(e.ttl, 'aria-expanded', String(x.fold !== true)); if (fresh) { void e.sh.offsetWidth; e.sh.style.transition = ''; } }
      }
      if (show && !wgWasOpen.get(d.id)) { e.sh.classList.remove('enter'); void e.sh.offsetWidth; e.sh.classList.add('enter'); }
      wgWasOpen.set(d.id, show);
      const c = wgChips.get(d.id); c.chip.setAttribute('aria-pressed', String(wgShownNow(d.id)));
    }
    wgPhSync();
    wgLabels();
  }
  function wgPhSync() { // 놓을 자리 표시(.wg-ph): 끄는 동안 그 위젯이 놓일 칸에 둔다
    const d = wgDrag; const x = d && wgRes[d.id]; const q = x && x.open && x.rect ? x.rect : null;
    const fresh = wgPh.hidden && !!q; wgPh.hidden = !q; if (!q) return;
    if (fresh) wgPh.style.transition = 'none';
    Object.assign(wgPh.style, { width: q.w + 'px', height: q.h + 'px', transform: 'translate(' + q.x + 'px,' + q.y + 'px)' });
    wgPh.classList.toggle('top', d.mode === 'size'); wgPhL.textContent = d.mode === 'size' ? wgSizeText(x.size, x.c) : ''; // 크기를 바꿀 때는 가운데에 「보통 2×2」
    if (fresh) { void wgPh.offsetWidth; wgPh.style.transition = ''; }
  }
  function wgMenuClose() { if (!wgMenu) return; wgMenu.remove(); wgMenu = null; document.removeEventListener('pointerdown', wgMenuAway, true); document.removeEventListener('keydown', wgMenuKey, true); }
  function wgMenuAway(e) { if (wgMenu && !wgMenu.contains(e.target)) wgMenuClose(); }
  function wgMenuKey(e) { if (e.key === 'Escape') { e.stopPropagation(); wgMenuClose(); } }
  function wgMenuOpen(id, ev) { // 오른쪽 클릭: 허용 단계 고르기(현재 단계에 점)
    ev.preventDefault(); ev.stopPropagation();
    const x = wgRes[id]; if (wgDrag || modalOpen() || !wgGut || !x || !x.open) return;
    wgMenuClose();
    const d = WG_DEFS.find((q) => q.id === id); const m = el('div', 'pop menu wg-menu'); m.setAttribute('role', 'menu'); m.setAttribute('aria-label', T('wg.size.menu', { title: d.title() }));
    for (const s of Lib.layoutAllowed(id)) {
      const b = el('button', 'mi' + (s === x.size ? ' on' : ''), wgSizeText(s, Lib.gridOf(wgGut[x.side]).cols)); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(s === x.size));
      b.addEventListener('click', () => { wgMenuClose(); wgSetSize(id, s); }); m.append(b);
    }
    document.body.append(m); wgMenu = m;
    m.style.left = Math.max(8, Math.min(ev.clientX, window.innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(8, Math.min(ev.clientY, window.innerHeight - m.offsetHeight - 8)) + 'px';
    document.addEventListener('pointerdown', wgMenuAway, true); document.addEventListener('keydown', wgMenuKey, true);
    const f = m.querySelector('.on') || m.firstChild; if (f) f.focus();
  }
  function wgSetSize(id, size) {
    const x = wgRes[id]; if (!x || !x.open) return;
    const r = Lib.layoutDropAt(wgEff(), id, x.side, x.col, x.row, wgGut, size, { fold: false }); // 접힌 위젯은 크기를 고르면 펴면서 그 크기로
    if (!r.ok) { wgFlashNote(T('wg.nofit')); return; }
    wgAdopt(r.layout); wgSave(); wgPass(); wgSay(T('wg.kbd.sized', { size: T('wg.size.' + size) }));
  }
  function wgDown(id, mode, e) {
    if (e.button !== 0 || !wgGut || wgDrag || colwDrag || modalOpen()) return;
    const x = wgRes[id]; if (!x || !x.rect) return;
    e.preventDefault(); e.stopPropagation();
    const h = e.currentTarget; try { h.setPointerCapture(e.pointerId); } catch (z) { /* 무시 */ }
    const ent = wgEls.get(id);
    wgMenuClose();
    const sr = colsEl.getBoundingClientRect(); const lay = wgEff();
    wgDrag = { id, mode, pid: e.pointerId, from: { ...x.rect }, pin: { side: x.side, col: x.col, row: x.row }, off: { x: e.clientX - sr.left - x.rect.x, y: e.clientY - sr.top - x.rect.y }, base: lay, cand: lay, key: '', full: false, h, sw: wgGut.stageW, sh: wgGut.stageH };
    colsEl.classList.add('wg-dragging'); ent.sh.classList.remove('settle'); if (mode === 'move') ent.sh.classList.add('drag');
    const cells = document.createDocumentFragment(); // 끄는 동안 여백의 칸 윤곽
    for (const side of ['L', 'R']) { const gr = Lib.gridOf(wgGut[side]); for (let r = 0; r < gr.maxRows; r++) for (let c = 0; c < gr.cols; c++) { const q = Lib.layoutCellRect(wgGut[side], { col: c, row: r, c: 1, r: 1 }); const n = el('div', 'wg-cell'); Object.assign(n.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px' }); cells.append(n); } }
    wgCells.replaceChildren(cells);
    wgPhSync();
    const mv = (ev) => wgMove(ev); const up = (ev) => wgUp(ev, false); const cancel = (ev) => wgUp(ev, true);
    wgDrag.unbind = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', cancel); h.removeEventListener('lostpointercapture', cancel); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', cancel); h.addEventListener('lostpointercapture', cancel);
  }
  function wgKey(id, e) { // 펼친 위젯 머리줄에서 ↑/↓ 앞뒤 위젯과 자리 바꾸기, ←/→ 반대 여백(2열이면 옆 열), Alt+↑/↓ 크기 한 단계(layoutNudge, 저장은 끌기와 같다)
    if (e.target !== e.currentTarget || wgDrag || !wgGut || modalOpen() || e.ctrlKey || e.metaKey) return;
    const x = wgRes[id]; if (!x || !x.open || !x.rect) return;
    const p = Lib.layoutNudge(wgEff(), id, e.key, { alt: e.altKey }, wgGut); if (!p) return;
    e.preventDefault();
    let msg = T('wg.kbd.stuck');
    if (p.moved) {
      wgAdopt(p.layout); wgSave(); wgPass();
      msg = e.altKey ? T('wg.kbd.sized', { size: T('wg.size.' + p.size) }) : T('wg.kbd.moved', { side: T('wg.side.' + p.side), n: p.index });
    }
    wgSay(msg);
  }
  function wgMove(e) {
    const d = wgDrag; if (!d || e.pointerId !== d.pid) return;
    const sr = colsEl.getBoundingClientRect(); const px = e.clientX - sr.left; const py = e.clientY - sr.top; let req = null; let r = null;
    if (d.mode === 'move') {
      const f = d.from; const ent = wgEls.get(d.id); // 떠 있는 위젯은 포인터를 따라간다(무대 안으로 제한)
      ent.sh.style.transform = 'translate(' + Math.max(0, Math.min(px - d.off.x, wgGut.stageW - f.w)) + 'px,' + Math.max(0, Math.min(py - d.off.y, wgGut.stageH - f.h)) + 'px)';
      const cell = Lib.layoutCellAt(wgGut, px, py); // 포인터가 있는 여백·칸. 칼럼 위이면 null
      req = cell ? cell.side + cell.col + ',' + cell.row : 'col';
      if (req !== d.key && cell) r = Lib.layoutDropAt(d.base, d.id, cell.side, cell.col, cell.row, wgGut);
    } else {
      const cur = wgRes[d.id]; const gr = Lib.gridOf(wgGut[d.pin.side]);
      const size = cur && cur.rect ? Lib.layoutSizeNear(d.id, gr.cols, (px - cur.rect.x + Lib.LAYOUT_GAP) / (gr.colW + Lib.LAYOUT_GAP), (py - cur.rect.y + Lib.LAYOUT_GAP) / (Lib.LAYOUT_ROW_H + Lib.LAYOUT_GAP)) : null; // 허용 단계 중 포인터에 가장 가까운 것
      req = String(size);
      if (size && req !== d.key) r = Lib.layoutDropAt(d.base, d.id, d.pin.side, d.pin.col, d.pin.row, wgGut, size);
    }
    if (req === d.key) return;
    d.key = req;
    const full = !r || !r.ok; // 자리가 모자라거나 칼럼 위: 마지막으로 가능했던 자리에 머문다
    if (full !== d.full) { d.full = full; if (full) { wgSay(T('wg.nofit')); if (r) wgFlashNote(T('wg.nofit')); } } // 칼럼 위(r 없음)는 보이게 알리지 않고, 자리가 모자랄 때만 안내를 띄운다
    if (r && r.ok) { d.cand = r.layout; wgPass(); }
  }
  function wgUp(e, cancel) {
    const d = wgDrag; if (!d || (e && e.pointerId !== d.pid)) return;
    wgDrag = null; d.unbind(); try { if (d.h.hasPointerCapture(d.pid)) d.h.releasePointerCapture(d.pid); } catch (z) { /* 무시 */ }
    colsEl.classList.remove('wg-dragging'); wgCells.replaceChildren(); wgPh.hidden = true;
    const ent = wgEls.get(d.id); ent.sh.classList.remove('drag');
    if (!cancel) { wgAdopt(d.cand); wgSave(); }
    if (d.mode === 'move') { ent.sh.classList.add('settle'); setTimeout(() => ent.sh.classList.remove('settle'), 200); } // 놓으면 160ms 에 제자리로
    wgPass();
  }
  function wgApprSync() { // 읽기 입력창 위 승인 띠: 승인 대기가 1개 이상일 때 한 줄(닫기 단추 없음)
    const b = $('read-appr'); const ib = lastPanels && lastPanels.inbox ? lastPanels.inbox : null;
    const list = ib && Array.isArray(ib.approvals) ? ib.approvals : [];
    b.hidden = list.length === 0; if (!list.length) return;
    const f = list[0] || {}; const first = typeof f.name === 'string' && f.name ? f.name : typeof f.slug === 'string' ? f.slug : '';
    const txt = T('wg.appr', { n: list.length, first }); if ($('read-appr-t').textContent !== txt) $('read-appr-t').textContent = txt;
    const go = T('wg.appr.go'); if ($('read-appr-go').textContent !== go) $('read-appr-go').textContent = go;
  }
  function headSync() { // 머리줄: 현재 작업 공간 이름 · 상태 · 모델
    const a = wsList.find((w) => w.id === activeId); if (!$('head-name')) return;
    const nm = a ? a.title : T('app.title'); const model = readModelT && readModelT.textContent && readModelW && !readModelW.hidden ? ' · ' + readModelT.textContent : '';
    const st = a ? T('agent.' + stateKey(a.ux || a.state)) + model : '';
    if ($('head-name').textContent !== nm) $('head-name').textContent = nm; if ($('head-state').textContent !== st) $('head-state').textContent = st;
  }
  function wgRefresh() { if (!wgLayer) return; wgLabels(); wgApprSync(); headSync(); const sig = JSON.stringify(WG_DEFS.map((d) => [wgEls.get(d.id) ? wgEls.get(d.id).src.hidden : 0])) + $('prev').hidden; if (sig !== wgSig) { wgSig = sig; wgPass(); } }
  function wgTick() { wgRefresh(); }
  // @MX:ANCHOR [colw-handle] 대화 칼럼 양 가장자리 폭 손잡이: 끌기·키보드·초기화·저장(maru.colw.v1)
  // @MX:SPEC docs/specs/app-shell.md
  let colwUser = null; let colwDrag = null; let colwRaf = 0; let colwPill = null; let colwPillA = null; let colwPillB = null; const colwHs = {};
  const COLW_MIN = Lib.LAYOUT_COL_MIN; const COLW_SNAP = 8;
  const colwMax = (sw) => Math.max(COLW_MIN, Math.min(Lib.LAYOUT_COLW_USER_MAX, Math.floor(sw)));
  const colwStage = () => colsEl.getBoundingClientRect().width;
  function colwSave() { if (!wgStore) return; try { if (colwUser == null) localStorage.removeItem(Lib.LAYOUT_COLW_KEY); else localStorage.setItem(Lib.LAYOUT_COLW_KEY, JSON.stringify({ v: 1, w: colwUser })); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
  function colwApply(w, sw, snap) { // 원하는 폭을 범위 안으로 묶는다. 기본값과 같으면 저장값을 비운다(snap: 기본값 ±8px 이면 달라붙는다)
    const def = Lib.layoutColW(sw); let v = Math.round(Math.max(COLW_MIN, Math.min(colwMax(sw), w)));
    if (snap && Math.abs(v - def) <= COLW_SNAP) v = def;
    colwUser = v === def ? null : v;
  }
  function colwSync(colW, sw) { // 손잡이 자리·값. 위젯을 끄는 중이거나 무대가 560 보다 좁으면 숨긴다
    if (!colwHs.L) return;
    const show = sw >= COLW_MIN && !wgDrag; const max = colwMax(sw); const t = T('colw.title');
    for (const side of ['L', 'R']) {
      const h = colwHs[side]; if (h.hidden === show) h.hidden = !show; if (!show) continue;
      h.style.left = (side === 'L' ? wgGut.colX - 8 : wgGut.colX + colW) + 'px'; // 칼럼 바깥에 둔다(칼럼 안 스크롤바를 덮지 않게)
      wgSet(h, 'aria-valuenow', String(colW)); wgSet(h, 'aria-valuemin', String(COLW_MIN)); wgSet(h, 'aria-valuemax', String(max)); wgSet(h, 'aria-label', t); wgSet(h, 'title', t);
    }
  }
  function colwPillSync() {
    const d = colwDrag; if (!d || !wgGut) return;
    const w = Lib.layoutColWUser(d.sw, colwUser); const cols = Lib.gridOf(wgGut.L).cols;
    colwPillA.textContent = w + 'px' + (w === Lib.layoutColW(d.sw) ? ' · ' + T('colw.default') : '');
    const sub = cols !== d.cols0 ? (cols === 0 ? T('colw.chips') : T('colw.cols', { a: d.cols0, b: cols })) : '';
    colwPillB.textContent = sub; colwPillB.hidden = !sub;
  }
  // 끄는 중 창 크기가 바뀌면 끌기를 취소한다(위젯 끌기와 같게)
  function colwFrame() { colwRaf = 0; const d = colwDrag; if (!d || d.want == null) return; if (wgGut && wgGut.stageW !== Math.floor(d.sw)) { colwEnd(false); wgPass(); return; } colwApply(d.want, d.sw, true); wgPass(); colwPillSync(); } // 끄는 동안 위젯 배치는 프레임마다 한 번 다시 맞춘다
  function colwEnd(commit) {
    const d = colwDrag; if (!d) return;
    colwDrag = null; cancelAnimationFrame(colwRaf); colwRaf = 0;
    if (commit && d.want != null) { colwApply(d.want, d.sw, true); colwSave(); } else colwUser = d.user0; // Esc 는 끌기 전 폭으로
    document.body.classList.remove('col-drag'); colwHs[d.side].classList.remove('active'); colwPill.hidden = true;
    document.removeEventListener('keydown', colwKey, true); wgPass();
  }
  function colwKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); colwEnd(false); } }
  function colwBuild() {
    colwPill = el('div', 'colw-pill'); colwPill.hidden = true; colwPill.setAttribute('aria-hidden', 'true'); colwPillA = el('div', 'a'); colwPillB = el('div', 'b'); colwPill.append(colwPillA, colwPillB);
    colsEl.append(colwPill);
    for (const side of ['L', 'R']) {
      const h = el('div', 'colw-handle ' + side.toLowerCase()); h.setAttribute('role', 'separator'); h.setAttribute('aria-orientation', 'vertical'); h.tabIndex = 0; h.hidden = true;
      colwHs[side] = h; colsEl.append(h);
      h.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || colwDrag || wgDrag || modalOpen()) return;
        e.preventDefault(); const sw = colwStage();
        colwDrag = { side, pid: e.pointerId, x0: e.clientX, w0: Lib.layoutColWUser(sw, colwUser), user0: colwUser, sw, cols0: wgGut ? Lib.gridOf(wgGut.L).cols : 0, want: null };
        document.body.classList.add('col-drag'); h.classList.add('active'); colwPill.hidden = false; colwPillSync();
        try { h.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
        document.addEventListener('keydown', colwKey, true);
      });
      h.addEventListener('pointermove', (e) => {
        const d = colwDrag; if (!d || d.pid !== e.pointerId) return;
        d.want = d.w0 + 2 * (e.clientX - d.x0) * (side === 'L' ? -1 : 1); if (!colwRaf) colwRaf = requestAnimationFrame(colwFrame); // 가장자리가 포인터를 따라가도록 양쪽이 같이 움직인다
      });
      h.addEventListener('pointerup', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(true); });
      h.addEventListener('pointercancel', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(false); });
      h.addEventListener('lostpointercapture', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(true); });
      h.addEventListener('dblclick', (e) => { e.preventDefault(); if (modalOpen()) return; colwUser = null; colwSave(); wgPass(); });
      h.addEventListener('keydown', (e) => {
        if (modalOpen() || colwDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        const k = Lib.panelKeyDelta('left', e.key, e.shiftKey); if (k === null) return; // 손잡이가 움직이는 방향 기준: 왼쪽 손잡이는 ←, 오른쪽은 → 가 넓힌다
        e.preventDefault(); e.stopPropagation();
        const sw = colwStage(); const cur = Lib.layoutColWUser(sw, colwUser);
        if (k === 'default') colwUser = null; else colwApply(k === 'min' ? COLW_MIN : k === 'max' ? colwMax(sw) : cur + (side === 'L' ? -k : k), sw, false);
        colwSave(); wgPass();
      });
    }
  }
  function wgInit(init) {
    wgStore = !!(init && init.colsStore === true); // 시험 모드(R9)에서는 읽지도 쓰지도 않는다. 옛 키 maru.cols.v1·maru.fold.v1 은 읽지 않는다(지우지도 않는다)
    if (wgStore) { // v2 가 없으면 v1 을 한 번 읽어 옮긴다(v1 키는 지우지 않는다)
      try { const v2 = localStorage.getItem(Lib.LAYOUT_KEY); const raw = v2 != null ? v2 : localStorage.getItem(Lib.LAYOUT_KEY_V1); wgLayout = Lib.layoutLoad(raw); if (v2 == null && raw != null) wgSave(); } catch (x) { wgLayout = Lib.layoutDefaults(); }
    }
    if (wgStore) { try { colwUser = Lib.layoutColWLoad(localStorage.getItem(Lib.LAYOUT_COLW_KEY)); } catch (x) { colwUser = null; } }
    wgBuild(); colwBuild(); new ResizeObserver(() => wgPass()).observe(colsEl);
    $('read-appr').addEventListener('click', () => {
      if (!wgShownNow('inbox')) wgToggle('inbox');
      const r = wgRes.inbox; if (!(r && r.open)) return; // 빈자리가 없어 펴지지 않았다(알림은 wgToggle 이 띄운다)
      if (!$('prev').hidden && r.side === 'R') { prevClose(); wgPass(); } // 미리보기 칸이 열려 있으면 오른쪽 여백의 위젯이 숨으므로 미리보기 칸을 닫는다
      const sh = wgEls.get('inbox').sh; if (sh.hidden) return;
      sh.classList.add('hl'); sh.scrollIntoView({ block: 'nearest' }); setTimeout(() => sh.classList.remove('hl'), 1200);
    });
    wgPass(); wgRefresh();
  }
  function refreshFoldLabels() { wgRefresh(); } // 화면 문구를 다시 채운 뒤 제목·칩 글을 다시 채운다
