'use strict';
// @MX:NOTE 렌더러 위젯·칩 선반 부분(renderer-read.js 다음, renderer-side.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  // ---- 위젯과 칩 선반(app-shell R19) ----
  // 카드 열 개(status·inbox·todo·files·proj·sched·cal·squad·skills·usage)는 무대의 양옆 여백에 놓이는 위젯이다. 접히면 머리줄 오른쪽의 칩이다.
  // 자리 판정은 모두 lib 의 layout 순수 함수가 한다. 여기는 DOM 과 포인터만 다룬다. 저장은 localStorage maru.layout.v1(시험 모드에서는 저장·읽기 없음).
  // @MX:ANCHOR [wg-layout] 위젯 열 개의 정의와 배치 상태
  // @MX:SPEC docs/specs/app-shell.md
  // @MX:REASON 대화 칼럼(읽기 화면·터미널·입력창)을 덮지 않는 것과 위젯끼리 겹치지 않는 것은 놓을 자리 규칙(a)(b)다. 자리 계산을 이 함수 밖에서 하지 않는다.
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
  let wgLayer = null; let wgDropCol = null; let wgNote = null; let wgLive = null; let wgSig = ''; const wgEls = new Map(); const wgChips = new Map(); const wgWasOpen = new Map();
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
  function wgRects(exceptId) { const o = []; for (const id of WG_ORDER) { const r = wgRes[id]; if (id !== exceptId && r && r.rect && wgShownNow(id)) o.push(r.rect); } return o; } // 시작 화면에 가려진 위젯 자리는 비어 있는 것으로 본다
  function wgRel(id, rect, side) { const g = wgGut[side]; wgLayout.w[id] = { open: true, side, x: Math.max(0, rect.x - g.x), y: Math.max(0, rect.y - g.y), w: rect.w, h: rect.h }; }
  function wgFlashNote(msg) { wgNote.textContent = msg; wgNote.hidden = false; clearTimeout(wgNoteTimer); wgNoteTimer = setTimeout(() => { wgNote.hidden = true; }, 3500); }
  function wgToggle(id) {
    if (!wgGut) return;
    const s = wgLayout.w[id]; const r = wgRes[id];
    if (startShown && r && r.open && !wgUserOpen.has(id)) { wgUserOpen.add(id); wgPass(); return; } // 시작 화면에서 가려진 위젯은 칩을 누르면 편다(저장값 open 은 그대로)
    if (r && r.open) { wgUserOpen.delete(id); s.open = false; wgSave(); wgPass(); return; }
    wgUserOpen.add(id);
    const others = wgRects(id); const f = Lib.layoutFit(s, wgGut);
    if (f.fits && !Lib.layoutClash(f.rect, others, Lib.LAYOUT_GRID)) { s.open = true; wgSave(); wgPass(); return; }
    const free = Lib.layoutFindFree({ w: s.w, h: s.h }, others, wgGut); // 저장된 자리가 겹치거나 여백에 안 들어가면 오른쪽→왼쪽 여백 위에서부터 빈자리를 찾는다
    if (!free) { wgFlashNote(T('wg.nospace')); return; } // 저장값 open 은 바꾸지 않는다(자동 접힘 위젯은 창이 넓어지면 원래 자리로 펴져야 한다)
    wgRel(id, free, free.side); wgSave(); wgPass();
  }
  function wgReset() { wgLayout = Lib.layoutDefaults(); if (wgStore) { try { localStorage.removeItem(Lib.LAYOUT_KEY); } catch (x) { /* 무시 */ } } wgPass(); }
  function wgBuild() {
    wgLayer = el('div', 'wg-layer'); wgLayer.id = 'wg-layer';
    wgDropCol = el('div', 'wg-dropcol'); wgDropCol.hidden = true;
    wgNote = el('div', 'wg-note'); wgNote.hidden = true; wgNote.setAttribute('role', 'status');
    wgLive = el('div', 'sr-only'); wgLive.setAttribute('aria-live', 'polite'); wgLive.setAttribute('role', 'status'); // 키보드로 옮긴 뒤 짧은 알림
    wgLayer.append(wgDropCol, wgNote, wgLive);
    for (const d of WG_DEFS) {
      const src = wgSrcOf(d); if (!src) continue;
      const sh = el('section', 'wg'); sh.id = 'wg-' + d.id; sh.setAttribute('role', 'region'); sh.hidden = true;
      const head = el('div', 'wg-h');
      const grip = wgSvg([{ t: 'circle', a: { cx: 2, cy: 2, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 2, r: 1.2 } }, { t: 'circle', a: { cx: 2, cy: 6, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 6, r: 1.2 } }, { t: 'circle', a: { cx: 2, cy: 10, r: 1.2 } }, { t: 'circle', a: { cx: 6, cy: 10, r: 1.2 } }], 8, 12, 'var(--mute)'); grip.setAttribute('class', 'wg-grip');
      const dot = el('span', 'wg-dot'); dot.hidden = true; dot.setAttribute('aria-hidden', 'true');
      const ttl = el('h2', 'wg-t'); const cnt = el('span', 'wg-c'); const x = el('button', 'wg-x'); x.type = 'button';
      x.append(wgSvg([{ t: 'path', a: { d: 'M2 6h8', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' } }], 12, 12));
      x.addEventListener('pointerdown', (e) => e.stopPropagation());
      x.addEventListener('click', () => wgToggle(d.id));
      head.append(grip, dot, ttl, cnt, x);
      const body = el('div', 'wg-body'); body.append(src);
      const rz = el('span', 'wg-rz'); rz.setAttribute('aria-hidden', 'true');
      rz.append(wgSvg([{ t: 'path', a: { d: 'M13 7L7 13M13 11l-2 2', stroke: 'var(--mute)', 'stroke-width': 1.5, fill: 'none' } }], 16, 16));
      head.tabIndex = 0; head.setAttribute('aria-description', T('wg.kbd.hint')); head.addEventListener('keydown', (e) => wgKey(d.id, e));
      head.addEventListener('pointerdown', (e) => wgDown(d.id, 'move', e)); rz.addEventListener('pointerdown', (e) => wgDown(d.id, 'size', e));
      sh.append(head, body, rz); wgLayer.append(sh);
      wgEls.set(d.id, { sh, dot, ttl, cnt, x, src });
      const chip = el('button', 'chip'); chip.type = 'button'; chip.setAttribute('aria-pressed', 'false'); chip.dataset.wg = d.id;
      const cl = el('span', 'cl'); const cn = el('span', 'cn'); const cd = el('span', 'cdot'); cd.hidden = true; cd.setAttribute('aria-hidden', 'true');
      chip.append(cl, cn, cd); chip.addEventListener('click', () => wgToggle(d.id));
      $('wg-shelf').append(chip); wgChips.set(d.id, { chip, cl, cn, cd });
    }
    colsEl.append(wgLayer);
  }
  function wgSet(node, name, v) { if (node.getAttribute(name) !== v) node.setAttribute(name, v); }
  function wgLabels() { // 제목·개수·표지(문구가 바뀌거나 내용이 바뀔 때)
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); const c = wgChips.get(d.id); if (!e) continue;
      const t = d.title(); const n = d.list ? wgCountOf(d) : 0; const at = wgAttn(d); const un = wgUnseen(d); const r = wgRes[d.id]; const auto = !!(r && r.auto);
      if (e.ttl.textContent !== t) e.ttl.textContent = t;
      const ns = n > 0 ? String(n) : ''; if (e.cnt.textContent !== ns) e.cnt.textContent = ns;
      wgSet(e.sh, 'aria-label', t + (n > 0 ? ' ' + n : '')); // 매초 불리므로 값이 바뀔 때만 쓴다
      wgSet(e.x.parentNode, 'aria-description', T('wg.kbd.hint'));
      const xl = T('wg.fold.aria', { title: t }); wgSet(e.x, 'aria-label', xl); wgSet(e.x, 'title', xl);
      if (e.dot.hidden !== !at) e.dot.hidden = !at;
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
    const colW = Lib.layoutColW(r.width); colsEl.style.setProperty('--col-w', colW + 'px');
    wgGut = Lib.layoutGutters(r.width, r.height, colW);
    const lay = { v: 1, w: {} }; for (const d of WG_DEFS) { const s = wgLayout.w[d.id]; const e = wgEls.get(d.id); lay.w[d.id] = e && e.src.hidden ? { ...s, open: false } : s; }
    wgRes = Lib.layoutResolve(lay, wgGut, WG_ORDER);
    const prevOpen = !$('prev').hidden;
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); if (!e) continue; const x = wgRes[d.id];
      const show = !!(x && x.open && x.rect) && !(prevOpen && x.side === 'R') && wgShownNow(d.id); // 시작 화면이면 사용자가 편 것만. 미리보기 칸이 열려 있는 동안 오른쪽 여백의 위젯은 숨긴다
      const dragging = wgDrag && wgDrag.id === d.id;
      if (!dragging) { e.sh.hidden = !show; if (show) { const q = x.rect; Object.assign(e.sh.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px' }); } }
      if (show && !wgWasOpen.get(d.id)) { e.sh.classList.remove('enter'); void e.sh.offsetWidth; e.sh.classList.add('enter'); }
      wgWasOpen.set(d.id, show);
      const c = wgChips.get(d.id); c.chip.setAttribute('aria-pressed', String(wgShownNow(d.id)));
    }
    wgLabels();
  }
  function wgDown(id, mode, e) {
    if (e.button !== 0 || !wgGut || wgDrag || modalOpen()) return;
    const x = wgRes[id]; if (!x || !x.rect) return;
    e.preventDefault(); e.stopPropagation();
    const h = e.currentTarget; try { h.setPointerCapture(e.pointerId); } catch (z) { /* 무시 */ }
    const ent = wgEls.get(id);
    wgDrag = { id, mode, pid: e.pointerId, sx: e.clientX, sy: e.clientY, from: { ...x.rect }, cur: { ...x.rect }, h, bad: false, sw: wgGut.stageW, sh: wgGut.stageH };
    colsEl.classList.add('wg-dragging'); ent.sh.classList.add('drag');
    if (mode === 'move') { wgDropCol.hidden = false; wgDropCol.textContent = T('wg.dropcol'); Object.assign(wgDropCol.style, { left: wgGut.colX + 'px', top: '12px', width: wgGut.colW + 'px', height: Math.max(0, wgGut.stageH - 24) + 'px' }); }
    const mv = (ev) => wgMove(ev); const up = (ev) => wgUp(ev, false); const cancel = (ev) => wgUp(ev, true);
    wgDrag.off = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', cancel); h.removeEventListener('lostpointercapture', cancel); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', cancel); h.addEventListener('lostpointercapture', cancel);
  }
  function wgKey(id, e) { // 펼친 위젯 머리줄에서 방향키 8px(Shift 32px), Alt+방향키 크기 8px. 규칙·저장은 끌기와 같다(layoutNudge → layoutPlaceDrop, wgRel, wgSave)
    if (e.target !== e.currentTarget || wgDrag || !wgGut || modalOpen() || e.ctrlKey || e.metaKey) return;
    const x = wgRes[id]; if (!x || !x.open || !x.rect) return;
    const p = Lib.layoutNudge(x.rect, e.key, { shift: e.shiftKey, alt: e.altKey }, wgRects(id), wgGut); if (!p) return;
    e.preventDefault();
    let msg = T('wg.kbd.stuck');
    if (p.moved) {
      wgRel(id, p, p.side); wgSave(); wgPass();
      const s = wgLayout.w[id];
      msg = e.altKey ? T('wg.kbd.sized', { w: s.w, h: s.h }) : T('wg.kbd.moved', { side: T('wg.side.' + s.side), x: s.x, y: s.y });
    }
    wgLive.textContent = ''; setTimeout(() => { wgLive.textContent = msg; }, 30); // 같은 글이 이어져도 읽히도록 비웠다 다시 채운다
  }
  function wgMove(e) {
    const d = wgDrag; if (!d || e.pointerId !== d.pid) return;
    const dx = e.clientX - d.sx; const dy = e.clientY - d.sy; const f = d.from;
    const SW = wgGut.stageW; const SH = wgGut.stageH; // 그리는 좌표는 무대 안으로 제한한다(칼럼 위로는 갈 수 있고, 거기서는 .bad 테두리와 덮개가 놓을 수 없음을 알린다)
    d.cur = d.mode === 'move' ? { x: Math.max(0, Math.min(f.x + dx, SW - f.w)), y: Math.max(0, Math.min(f.y + dy, SH - f.h)), w: f.w, h: f.h } : { x: f.x, y: f.y, w: Math.max(Lib.LAYOUT_MIN_W, Math.min(f.w + dx, SW - f.x, wgGut[(wgRes[d.id] && wgRes[d.id].side) || 'R'].w)), h: Math.max(Lib.LAYOUT_MIN_H, Math.min(f.h + dy, SH - f.y)) };
    const ent = wgEls.get(d.id); Object.assign(ent.sh.style, { left: d.cur.x + 'px', top: d.cur.y + 'px', width: d.cur.w + 'px', height: d.cur.h + 'px' });
    const p = Lib.layoutPlaceDrop({ ...d.cur, from: f }, wgRects(d.id), wgGut);
    d.bad = !p.moved; ent.sh.classList.toggle('bad', d.bad); // 겹치게 놓으려는 동안 테두리 --neg
  }
  function wgUp(e, cancel) {
    const d = wgDrag; if (!d || (e && e.pointerId !== d.pid)) return;
    wgDrag = null; d.off(); try { if (d.h.hasPointerCapture(d.pid)) d.h.releasePointerCapture(d.pid); } catch (z) { /* 무시 */ }
    colsEl.classList.remove('wg-dragging'); wgDropCol.hidden = true;
    const ent = wgEls.get(d.id); ent.sh.classList.remove('drag', 'bad');
    if (!cancel) {
      const p = Lib.layoutPlaceDrop({ ...d.cur, from: d.from }, wgRects(d.id), wgGut);
      if (p.moved) { wgRel(d.id, p, p.side); wgSave(); }
    }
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
  function wgInit(init) {
    wgStore = !!(init && init.colsStore === true); // 시험 모드(R9)에서는 읽지도 쓰지도 않는다. 옛 키 maru.cols.v1·maru.fold.v1 은 읽지 않는다(지우지도 않는다)
    if (wgStore) { try { wgLayout = Lib.layoutLoad(localStorage.getItem(Lib.LAYOUT_KEY)); } catch (x) { wgLayout = Lib.layoutDefaults(); } }
    if (init && init.uiOpen === 'layout') wgLayout.w.todo.open = true; // 시험 전용(MARU_APP_UI=layout): 기본 배치에 위젯 하나를 더 펼친다
    wgBuild(); new ResizeObserver(() => wgPass()).observe(colsEl);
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
