'use strict';
// @MX:NOTE 렌더러 위젯·칩 선반 부분(renderer-read.js 다음, renderer-side.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  // ---- 위젯과 칩 선반(app-shell R19) ----
  // 카드 열 개(status·inbox·todo·files·proj·sched·cal·squad·skills·usage)는 무대의 양옆 여백에 놓이는 위젯이다. 접히면 머리줄 오른쪽의 칩이다.
  // 자리 판정은 모두 lib 의 layout 순수 함수가 한다(칸 격자·세로 압축·밀려남). 여기는 DOM 과 포인터만 다룬다. 저장은 localStorage maru.layout.v3(v2·v1 은 한 번 읽어 옮긴다. 시험 모드에서는 저장·읽기 없음).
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
  let wgLayout = Lib.layoutDefaults(); let wgStore = false; let wgGut = null; let wgRes = {}; let wgDrag = null; let wgNoteTimer = null;
  const wgShownNow = (id) => !!(wgRes[id] && wgRes[id].open); // 새 시작 화면(reading-view R51)에서도 저장된 배치대로 보인다(작업 공간을 새로 만들어도 위젯이 사라지지 않는다)
  const wgScroll = { L: 0, R: 0 }; const wgScrollMax = { L: 0, R: 0 }; const wgScrollEnd = { L: 0, R: 0 }; const wgBars = {}; let wgScrollT = 0; // 영역별 세로 스크롤(위젯이 영역 높이를 넘치면 아래로 이어지고 휠로 내린다)
  let wgAddChip = null; let wgLayer = null; let wgPh = null; let wgPhL = null; let wgCells = null; let wgMenu = null; let wgNote = null; let wgLive = null; let wgSig = ''; const wgEls = new Map(); const wgChips = new Map(); const wgWasOpen = new Map();
  const wgEff = () => { const lay = { v: 3, w: {} }; for (const d of WG_DEFS) { const s = wgLayout.w[d.id]; const e = wgEls.get(d.id); lay.w[d.id] = e && e.src.hidden ? { ...s, open: false } : s; } return lay; }; // 내용이 없는 위젯은 닫힌 것으로 본다
  function wgAdopt(lay) { for (const d of WG_DEFS) { const n = lay.w[d.id]; const o = wgLayout.w[d.id]; if (n) wgLayout.w[d.id] = { side: n.side, order: n.order, size: n.size, open: o.open, ...(n.fold === true ? { fold: true } : {}) }; } } // 압축 결과를 저장값에 옮긴다(open 은 그대로, fold 는 결과를 따른다)
  function wgSay(msg) { wgLive.textContent = ''; setTimeout(() => { wgLive.textContent = msg; }, 30); } // 같은 글이 이어져도 읽히도록 비웠다 다시 채운다
  const wgSizeText = (s, cols) => { const d = Lib.sizeDims(s, cols); return T('wg.size.' + s) + ' ' + d.c + '×' + d.r; };
  function wgSave() { if (!wgStore) return; try { localStorage.setItem(Lib.LAYOUT_KEY, JSON.stringify(wgLayout)); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
  const wgSvg = (d, w, h, fill) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('width', String(w)); s.setAttribute('height', String(h)); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h); s.setAttribute('aria-hidden', 'true'); for (const c of d) { const n = document.createElementNS('http://www.w3.org/2000/svg', c.t); for (const k of Object.keys(c.a)) n.setAttribute(k, c.a[k]); s.append(n); } if (fill) s.setAttribute('fill', fill); return s; };
  const wgSrcOf = (d) => $(d.src);
  const wgCountOf = (d) => { const l = d.list ? $(d.list) : null; return l ? [...l.children].filter((c) => !c.classList.contains('empty')).length : 0; }; // 빈 목록 안내 줄(.empty)은 세지 않는다(승인 대기 0 인데 1 로 보이던 버그)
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
  function wgFlashNote(msg, id) { const q = id && wgRes[id] && wgRes[id].rect; wgNote.style.cssText = q ? 'top:' + (q.y - wgSy(wgRes[id]) + 8) + 'px;left:' + (q.x + 8) + 'px;right:auto;max-width:' + Math.max(120, q.w - 16) + 'px' : ''; wgNote.textContent = msg; wgNote.hidden = false; clearTimeout(wgNoteTimer); wgNoteTimer = setTimeout(() => { wgNote.hidden = true; }, 3500); }
  function wgToggle(id) {
    if (!wgGut) return;
    const s = wgLayout.w[id]; const r = wgRes[id];
    if (r && r.open) { s.open = false; wgSave(); wgPass(); return; }
    const at = Lib.layoutPlaceNew(wgEff(), id, wgGut); // 저장된 자리·크기(접힘 포함)로 먼저, 안 되면 저장된 영역의 맨 끝에 첫 허용 단계로, 넘치면 다른 영역
    if (!at) { wgFlashNote(T('wg.nospace')); return; } // 저장값은 바꾸지 않는다(자동 접힘 위젯은 창이 넓어지면 원래 자리로 펴져야 한다)
    s.open = true; wgAdopt(at.layout); wgSave(); wgPass(); wgReveal(id); // 영역 아래 끝에 놓였으면 보이게 내린다
  }
  function wgFold(id, want) { // 제목을 누르면 그 자리에서 접고(머리줄 한 줄) 다시 누르면 편다. 펴서 아래가 넘치면 펴지 않는다
    const x = wgRes[id]; if (wgDrag || !wgGut || !x || !x.open) return false;
    const lay = wgEff(); const cur = lay.w[id]; const to = typeof want === 'boolean' ? want : cur.fold !== true;
    if ((cur.fold === true) === to) return true;
    const r = to ? Lib.layoutDropAt(lay, id, x.side, x.index, wgGut, undefined, { fold: true }) : Lib.layoutUnfold(lay, id, x.side, x.index, wgGut); // 펼 때 저장 크기가 넘치면 작은 단계로 줄여서 편다
    if (!r.ok) { wgFlashNote(T('wg.nospace'), id); return false; }
    wgAdopt(r.layout); wgSave(); wgPass(); wgReveal(id); return true;
  }
  function wgReset() { wgLayout = Lib.layoutDefaults(); for (const d of WG_DEFS) if (d.user) wgLayout = Lib.layoutAddUser(wgLayout, d.id, d.size); wgSave(); colwPos = 'C'; colwR = null; colwSave(); wgPass(); } // 위젯은 v4 기본값으로 덮어쓴다(지우면 v3·v2·v1 이 다시 옮겨진다). 칼럼은 가운데·자동 폭으로(maru.colw.v3 를 지운다). 띠 상태는 그대로
  function wgMake(d) { // 위젯 하나의 틀(머리줄·몸통·크기 손잡이)과 칩을 만든다. 사용자 위젯도 같은 틀을 쓴다(widgets R9)
    const src = wgSrcOf(d); if (!src) return;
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
    sh.append(head, body, rz); wgLayer.append(sh); if (d.user) sh.classList.add('wg-user');
    wgEls.set(d.id, { sh, dot, ttl, cnt, grip, src, body, rz }); body.addEventListener('scroll', () => wgFade(d.id), { passive: true });
    const chip = el('button', 'chip'); chip.type = 'button'; chip.setAttribute('aria-pressed', 'false'); chip.dataset.wg = d.id;
    const cl = el('span', 'cl'); const cn = el('span', 'cn'); const cd = el('span', 'cdot'); cd.hidden = true; cd.setAttribute('aria-hidden', 'true');
    chip.append(cl, cn, cd); chip.addEventListener('click', () => wgToggle(d.id));
    $('wg-shelf').insertBefore(chip, wgAddChip); wgChips.set(d.id, { chip, cl, cn, cd }); // 「+ 위젯」 칩은 늘 맨 끝
  
  }
  function wgBuild() {
    wgLayer = el('div', 'wg-layer'); wgLayer.id = 'wg-layer';
    wgCells = el('div', 'wg-cells'); wgCells.setAttribute('aria-hidden', 'true'); // 끄는 동안만 칸 윤곽이 든다
    wgPh = el('div', 'wg-ph'); wgPh.hidden = true; wgPh.setAttribute('aria-hidden', 'true'); wgPhL = el('span', 'wg-ph-l'); wgPh.append(wgPhL); // 놓을 자리 표시
    wgNote = el('div', 'wg-note'); wgNote.hidden = true; wgNote.setAttribute('role', 'status');
    wgLive = el('div', 'sr-only'); wgLive.setAttribute('aria-live', 'polite'); wgLive.setAttribute('role', 'status'); // 키보드·끌기 알림
    for (const a of ['L', 'R']) { wgBars[a] = el('div', 'wg-sbar'); wgBars[a].hidden = true; wgBars[a].setAttribute('aria-hidden', 'true'); }
    wgLayer.append(wgCells, wgPh, wgNote, wgLive, wgBars.L, wgBars.R);
    colsEl.addEventListener('wheel', wgWheel, { passive: false }); // 위젯 위와 위젯 사이 빈 곳 모두(레이어는 포인터를 받지 않으므로 무대에서 받는다)
    wgLayer.addEventListener('focusin', (e) => { const sh = e.target && e.target.closest ? e.target.closest('.wg') : null; if (sh && !wgDrag && e.target.matches(':focus-visible')) wgReveal(sh.id.replace(/^wg-/, '')); }); // 키보드 포커스만(마우스로 누를 때 위젯이 움직이면 첫 누름이 헛돈다)
    wgAddChip = el('button', 'chip wg-add'); wgAddChip.type = 'button'; wgAddChip.id = 'wg-add'; wgAddChip.addEventListener('click', uwAskNew); // 점선 「+ 위젯」(widgets R11)
    $('wg-shelf').append(wgAddChip);
    for (const d of WG_DEFS) wgMake(d);
    colsEl.append(wgLayer);
  }
  const wgSy = (x) => (x && wgScroll[x.side]) || 0; // 그 위젯이 놓인 영역의 스크롤 양
  function wgSideAt(px) { return !wgGut ? null : px < wgGut.colX ? 'L' : px > wgGut.colX + wgGut.colW ? 'R' : null; } // layoutCellAt 과 같은 규칙
  function wgScrollSync() { // 영역마다 내용 아래 끝을 재어 스크롤 한도를 맞추고, 오른쪽 가장자리에 얇은 막대를 둔다
    for (const a of ['L', 'R']) {
      const g = wgGut[a]; let bot = 0;
      for (const d of WG_DEFS) { const x = wgRes[d.id]; const e = wgEls.get(d.id); if (x && x.open && x.rect && x.side === a && e && !e.sh.hidden) bot = Math.max(bot, x.rect.y + x.rect.h); }
      const max = g && g.w > 0 && g.h > 0 ? Math.max(0, Math.ceil(bot - (g.y + g.h))) : 0;
      const keep = !!wgDrag || !$('prev').hidden; // 끄는 동안·미리보기 칸이 덮는 동안은 스크롤을 깎지 않는다(위젯이 튀거나 맨 위로 돌아가지 않게)
      wgScrollEnd[a] = max; wgScrollMax[a] = keep ? Math.max(max, wgScroll[a]) : max; wgScroll[a] = Math.min(Math.max(0, wgScroll[a]), wgScrollMax[a]);
      const b = wgBars[a]; b.hidden = max <= 0; if (max <= 0) continue;
      const th = Math.max(24, g.h * g.h / (g.h + max)); const top = g.y + (g.h - th) * (wgScroll[a] / max);
      Object.assign(b.style, { height: th + 'px', transform: 'translate(' + (g.x + g.w + 5) + 'px,' + top + 'px)' });
    }
  }
  function wgScrollBy(a, dy) { // 영역을 dy 만큼 내린다(한도 안). 옮기는 동안은 위젯 이동 애니메이션을 끈다
    const to = Math.min(Math.max(0, wgScroll[a] + dy), wgScrollMax[a]); if (to === wgScroll[a]) return false;
    wgScroll[a] = to; wgLayer.classList.add('scrolling'); clearTimeout(wgScrollT); wgScrollT = setTimeout(() => wgLayer.classList.remove('scrolling'), 160);
    wgPass(); return true;
  }
  function wgCellsDraw() {
    const cells = document.createDocumentFragment(); // 끄는 동안 여백의 칸 윤곽
    for (const side of ['L', 'R']) { const gr = Lib.gridOf(wgGut[side]); const sy = wgScroll[side]; const r0 = Math.floor(sy / (Lib.LAYOUT_ROW_H + Lib.LAYOUT_GAP)); for (let r = r0; r < Math.min(gr.maxRows, r0 + gr.viewRows + 2); r++) for (let c = 0; c < gr.cols; c++) { const q = Lib.layoutCellRect(wgGut[side], { col: c, row: r, c: 1, r: 1 }); const n = el('div', 'wg-cell'); Object.assign(n.style, { left: q.x + 'px', top: (q.y - sy) + 'px', width: q.w + 'px', height: q.h + 'px' }); cells.append(n); } }
    wgCells.replaceChildren(cells);
  }
  function wgWheel(e) { // 위젯 위에서 휠: 위젯 안 내용이 그 방향으로 더 스크롤되면 그쪽이 먼저, 아니면 영역을 스크롤
    if (wgDrag || e.ctrlKey || !wgGut) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; if (!dy) return;
    const sh = e.target && e.target.closest ? e.target.closest('.wg') : null;
    if (!sh) { // 위젯 사이·아래 빈 곳(배경): 포인터가 있는 위젯 영역을 스크롤한다. 대화 칼럼·미리보기 칸·손잡이 위는 건드리지 않는다
      if (e.target && e.target.closest && e.target.closest('.read-wrap, #prev, .col-handle, .wg-menu')) return;
      const r = colsEl.getBoundingClientRect(); const a = wgSideAt(e.clientX - r.left); const g = a && wgGut[a]; const py = e.clientY - r.top;
      if (!g || g.w <= 0 || py < g.y - 16 || py > g.y + g.h + 16 || !$('prev').hidden) return;
      if (wgScrollBy(a, dy)) e.preventDefault();
      return;
    }
    const id = sh.id.replace(/^wg-/, ''); const x = wgRes[id]; if (!x || !x.open) return;
    const b = wgEls.get(id) && wgEls.get(id).body;
    if (b && b.contains(e.target) && (dy > 0 ? b.scrollHeight - b.scrollTop - b.clientHeight > 1 : b.scrollTop > 0)) return;
    if (wgScrollBy(x.side, dy)) e.preventDefault();
  }
  function wgReveal(id) { // 키보드로 들어간 위젯이 영역 밖이면 보이게 스크롤한다
    const x = wgRes[id]; if (!x || !x.open || !x.rect || !wgGut) return; const g = wgGut[x.side]; const q = x.rect; const sy = wgScroll[x.side];
    if (q.y - sy < g.y) wgScrollBy(x.side, q.y - sy - g.y); else if (q.y + q.h - sy > g.y + g.h) wgScrollBy(x.side, Math.min(q.y - sy - g.y, q.y + q.h - sy - g.y - g.h));
  }
  function wgSet(node, name, v) { if (node.getAttribute(name) !== v) node.setAttribute(name, v); }
  function wgFade(id) { // 내용이 단계 높이보다 길면 아래를 흐리게(.more). 위젯 안에서 스크롤한다
    const e = wgEls.get(id); if (!e || e.sh.hidden) return;
    const more = e.body.scrollHeight - e.body.scrollTop - e.body.clientHeight > 2; if (e.sh.classList.contains('more') !== more) e.sh.classList.toggle('more', more);
  }
  let wgPlan = ''; // 지금 칸 계정의 플랜 이름(Max·Team). 플랜 사용량 위젯 제목 옆 괄호에 쓴다. 모르면 ''
  function wgSetPlan(p) { if (p === wgPlan) return; wgPlan = p; wgLabels(); }
  function wgLabels() { // 제목·개수·표지(문구가 바뀌거나 내용이 바뀔 때)
    if (wgAddChip) { const t = T('uw.add'); if (wgAddChip.textContent !== t) wgAddChip.textContent = t; wgSet(wgAddChip, 'aria-label', T('uw.add.aria')); wgSet(wgAddChip, 'title', T('uw.add.aria')); }
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); const c = wgChips.get(d.id); if (!e) continue;
      const t = d.title(); const n = d.list ? wgCountOf(d) : 0; const at = wgAttn(d); const un = wgUnseen(d); const r = wgRes[d.id]; const auto = !!(r && r.auto);
      const tt = d.id === 'usage' && wgPlan ? t + ' (' + wgPlan + ')' : t; if (e.ttl.textContent !== tt) e.ttl.textContent = tt; // 칩은 짧게 제목만 둔다
      const ns = n > 0 ? String(n) : ''; if (e.cnt.textContent !== ns) e.cnt.textContent = ns;
      wgSet(e.sh, 'aria-label', tt + (n > 0 ? ' ' + n : '')); // 매초 불리므로 값이 바뀔 때만 쓴다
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
  let wgLeftUsed = false; // 왼쪽 영역에 펼친 위젯이 있는지
  function wgPass() { // 멱등: 창 크기·저장값·내용·미리보기 칸이 바뀔 때마다 부른다
    if (!wgLayer) return;
    const r = colsEl.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return;
    if (wgDrag && (wgDrag.sw !== Math.floor(r.width) || wgDrag.sh !== Math.floor(r.height))) { wgUp(null, true); return; } // 끄는 중에 창 크기가 바뀌면 끌기를 취소하고 원래 자리로 되돌린다(wgUp 이 다시 맞춘다)
    const colW = Lib.layoutColW(r.width, colwPos, colwR);
    wgGut = Lib.layoutGutters(r.width, r.height, colW, colwPos);
    wgRes = Lib.layoutResolve(wgDrag ? wgDrag.cand : wgEff(), wgGut); // 끄는 중에는 놓을 자리를 가정한 배치(다른 위젯이 밀려난 모양)
    const prevOpen = !$('prev').hidden;
    // 미리보기 칸이 열려 있으면 대화 칼럼이 칸 옆까지만 온다(R18 (7)). 위젯 배치는 줄기 전 칼럼으로 셈하므로 닫으면 그대로 돌아온다
    if (!wgDrag) wgLeftUsed = WG_DEFS.some((d) => { const x = wgRes[d.id]; return !!(x && x.open && x.rect) && x.side === 'L' && wgShownNow(d.id); }); // 위젯을 끄는 동안은 칼럼이 움직이지 않게 그대로 둔다
    const col = Lib.layoutPrevCol(wgGut, prevOpen ? prevWNow : 0, wgLeftUsed);
    for (const [k, v] of [['--col-w', col.w], ['--col-x', col.x], ['--col-w0', colW], ['--col-x0', wgGut.colX]]) colsEl.style.setProperty(k, v + 'px');
    colwSync(colW, r.width, prevOpen);
    colsEl.classList.toggle('prev-left', wgGut.pos === 'R');
    for (const d of WG_DEFS) {
      const e = wgEls.get(d.id); if (!e) continue; const x = wgRes[d.id];
      const show = !!(x && x.open && x.rect) && !(prevOpen && (wgGut.merged || x.side === 'R' || col.cover || colsEl.classList.contains('prev-big'))) && wgShownNow(d.id); // 미리보기 칸이 열려 있는 동안 칸이 덮는 영역(C 는 오른쪽, L·R 은 합쳐진 영역 전체)의 위젯은 숨긴다
      const floating = wgDrag && wgDrag.id === d.id && wgDrag.mode === 'move'; // 끄는 위젯은 포인터를 따라 떠 있다
      if (!floating) {
        const fresh = e.sh.hidden && show; e.sh.hidden = !show;
        if (show) { const q = x.rect; if (fresh) e.sh.style.transition = 'none'; Object.assign(e.sh.style, { width: q.w + 'px', height: q.h + 'px', transform: 'translate(' + q.x + 'px,' + (q.y - wgSy(x)) + 'px)' }); e.sh.dataset.size = x.size; e.sh.dataset.cols = String(x.c); { const one = Lib.layoutSizeSteps(d.id, Lib.gridOf(wgGut[x.side]).cols).length < 2; if (e.rz.hidden !== one) e.rz.hidden = one; } e.sh.classList.toggle('fold', x.fold === true); wgSet(e.ttl, 'aria-expanded', String(x.fold !== true)); if (fresh) { void e.sh.offsetWidth; e.sh.style.transition = ''; } }
      }
      if (show && !wgWasOpen.get(d.id)) { e.sh.classList.remove('enter'); void e.sh.offsetWidth; e.sh.classList.add('enter'); }
      wgWasOpen.set(d.id, show);
      const c = wgChips.get(d.id); c.chip.setAttribute('aria-pressed', String(wgShownNow(d.id)));
    }
    wgScrollSync(); // 스크롤 한도가 줄면 스크롤 양이 줄 수 있다: 줄었으면 한 번 더 맞춘다
    for (const d of WG_DEFS) { const e = wgEls.get(d.id); const x = wgRes[d.id]; if (e && !e.sh.hidden && x && x.rect && !(wgDrag && wgDrag.id === d.id && wgDrag.mode === 'move')) { const g = wgGut[x.side]; const top = x.rect.y - wgSy(x); e.sh.style.transform = 'translate(' + x.rect.x + 'px,' + top + 'px)'; const ct = Math.max(0, g.y - top); const cb = Math.max(0, top + x.rect.h - (g.y + g.h)); e.sh.style.clipPath = ct || cb ? 'inset(' + ct + 'px 0 ' + cb + 'px 0)' : ''; } else if (e) e.sh.style.clipPath = ''; } // 영역 위아래 끝에서 자른다
    wgPhSync();
    wgLabels();
  }
  function wgPhSync() { // 놓을 자리 표시(.wg-ph): 끄는 동안 그 위젯이 놓일 칸에 둔다
    const d = wgDrag; const x = d && wgRes[d.id]; const q = x && x.open && x.rect ? x.rect : null;
    const fresh = wgPh.hidden && !!q; wgPh.hidden = !q; if (!q) return;
    if (fresh) wgPh.style.transition = 'none';
    Object.assign(wgPh.style, { width: q.w + 'px', height: q.h + 'px', transform: 'translate(' + q.x + 'px,' + (q.y - wgSy(x)) + 'px)' });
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
    const mcols = Lib.gridOf(wgGut[x.side]).cols; const cur = Lib.layoutSizeRep(id, x.size, mcols);
    if (Lib.layoutSizeSteps(id, mcols).length < 2 && !d.user) return; // 고를 단계가 하나뿐이면 메뉴를 열지 않는다(사용자 위젯은 「위젯 빼기」가 있다)
    for (const s of Lib.layoutSizeSteps(id, mcols)) { // 1열이면 모양이 같은 단계는 하나로 합친다
      const b = el('button', 'mi' + (s === cur ? ' on' : ''), wgSizeText(s, mcols)); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(s === cur));
      b.addEventListener('click', () => { wgMenuClose(); if (s !== cur) wgSetSize(id, s); }); m.append(b); // 같은 모양이면 저장값을 바꾸지 않는다
    }
    if (d.user) { const b = el('button', 'mi', T('uw.act.remove')); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.addEventListener('click', () => { wgMenuClose(); uwRemove(id); }); m.append(b); }
    document.body.append(m); wgMenu = m;
    m.style.left = Math.max(8, Math.min(ev.clientX, window.innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(8, Math.min(ev.clientY, window.innerHeight - m.offsetHeight - 8)) + 'px';
    document.addEventListener('pointerdown', wgMenuAway, true); document.addEventListener('keydown', wgMenuKey, true);
    const f = m.querySelector('.on') || m.firstChild; if (f) f.focus();
  }
  function wgSetSize(id, size) {
    const x = wgRes[id]; if (!x || !x.open) return;
    const r = Lib.layoutDropAt(wgEff(), id, x.side, x.index, wgGut, size, { fold: false }); // 접힌 위젯은 크기를 고르면 펴면서 그 크기로
    if (!r.ok) { wgFlashNote(T('wg.nofit'), id); return; }
    wgAdopt(r.layout); wgSave(); wgPass(); wgReveal(id); wgSay(T('wg.kbd.sized', { size: T('wg.size.' + size) }));
  }
  function wgDown(id, mode, e) {
    if (e.button !== 0 || !wgGut || wgDrag || colwDrag || modalOpen()) return;
    const x = wgRes[id]; if (!x || !x.rect) return;
    e.preventDefault(); e.stopPropagation();
    const h = e.currentTarget; try { h.setPointerCapture(e.pointerId); } catch (z) { /* 무시 */ }
    const ent = wgEls.get(id);
    wgMenuClose();
    const sr = colsEl.getBoundingClientRect(); const lay = wgEff();
    wgDrag = { id, mode, pid: e.pointerId, from: { ...x.rect }, pin: { side: x.side, index: x.index }, off: { x: e.clientX - sr.left - x.rect.x, y: e.clientY - sr.top - (x.rect.y - wgSy(x)) }, base: lay, cand: lay, key: '', full: false, h, sw: wgGut.stageW, sh: wgGut.stageH };
    colsEl.classList.add('wg-dragging'); ent.sh.classList.remove('settle'); if (mode === 'move') ent.sh.classList.add('drag');
    wgCellsDraw();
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
      wgAdopt(p.layout); wgSave(); wgPass(); wgReveal(id);
      msg = e.altKey ? T('wg.kbd.sized', { size: T('wg.size.' + p.size) }) : T('wg.kbd.moved', { side: T('wg.side.' + p.side), n: p.index });
    }
    wgSay(msg);
  }
  function wgMove(e) {
    const d = wgDrag; if (!d || e.pointerId !== d.pid) return;
    const sr = colsEl.getBoundingClientRect(); const px = e.clientX - sr.left; const sy0 = e.clientY - sr.top; let req; let r = null;
    const sa = d.mode === 'move' ? wgSideAt(px) : d.pin.side;
    if (sa && wgGut[sa].h > 0) { const g = wgGut[sa]; const v = sy0 > g.y + g.h - 32 ? 12 : sy0 < g.y + 32 ? -12 : 0; if (v) { const to = Math.max(0, wgScroll[sa] + v); const lim = d.mode === 'size' ? Math.min(to, wgScrollEnd[sa] + 76) : Math.min(to, Math.max(wgScrollEnd[sa] + 76, Math.min(wgScroll[sa], to))); if (lim !== wgScroll[sa]) { wgScroll[sa] = lim; d.key = ''; wgCellsDraw(); wgPass(); } } d.last = e; if (v && !d.tick) d.tick = setInterval(() => { if (wgDrag === d && d.last) wgMove(d.last); }, 40); else if (!v && d.tick) { clearInterval(d.tick); d.tick = 0; } } // 포인터가 가장자리에 머물러도 계속 내린다 // 끄는 동안 영역 위아래 끝 32px 에 닿으면 저절로 스크롤(아래로는 한 행 더까지, 크기 바꾸기는 제한 없이)
    const py = sy0 + ((sa && wgScroll[sa]) || 0); // 영역 좌표(스크롤만큼 아래)
    if (d.mode === 'move') {
      const f = d.from; const ent = wgEls.get(d.id); // 떠 있는 위젯은 포인터를 따라간다(무대 안으로 제한)
      ent.sh.style.transform = 'translate(' + Math.max(0, Math.min(px - d.off.x, wgGut.stageW - f.w)) + 'px,' + Math.max(0, Math.min(sy0 - d.off.y, wgGut.stageH - f.h)) + 'px)';
      const cell = Lib.layoutCellAt(wgGut, px, py); // 포인터가 있는 여백·칸. 칼럼 위이면 null
      const ph = wgRes[d.id] && wgRes[d.id].rect; // 놓을 자리 표시(.wg-ph) 위에서는 순번을 바꾸지 않는다(깜빡임 방지)
      if (cell && ph && px >= ph.x && px <= ph.x + ph.w && py >= ph.y && py <= ph.y + ph.h) { d.full = false; return; }
      const at = cell ? Lib.layoutInsertAt(d.base, d.id, wgGut, cell.side, px, py) : -1; // 포인터 아래 칸으로 정한 삽입 순번
      req = cell ? cell.side + at : 'col';
      if (req !== d.key && cell) r = Lib.layoutDropAt(d.base, d.id, cell.side, at, wgGut);
    } else {
      const cur = wgRes[d.id]; const gr = Lib.gridOf(wgGut[d.pin.side]);
      const size = cur && cur.rect ? Lib.layoutSizeNear(d.id, gr.cols, (px - cur.rect.x + Lib.LAYOUT_GAP) / (gr.colW + Lib.LAYOUT_GAP), (py - cur.rect.y + Lib.LAYOUT_GAP) / (Lib.LAYOUT_ROW_H + Lib.LAYOUT_GAP)) : null; // 허용 단계 중 포인터에 가장 가까운 것
      req = String(size);
      if (size && req !== d.key) r = Lib.layoutDropAt(d.base, d.id, d.pin.side, d.pin.index, wgGut, size);
    }
    if (req === d.key) return;
    d.key = req;
    const full = !r || !r.ok; // 자리가 모자라거나 칼럼 위: 마지막으로 가능했던 자리에 머문다
    d.full = full; // 칼럼 위·0열 영역: 마지막 자리에 머문다(높이로는 막히지 않는다)
    if (r && r.ok) { d.cand = r.layout; wgPass(); }
  }
  function wgUp(e, cancel) {
    const d = wgDrag; if (!d || (e && e.pointerId !== d.pid)) return;
    wgDrag = null; d.unbind(); if (d.tick) clearInterval(d.tick); try { if (d.h.hasPointerCapture(d.pid)) d.h.releasePointerCapture(d.pid); } catch (z) { /* 무시 */ }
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
  function wgRefresh() { if (!wgLayer) return; wgLabels(); colposLabels(); wgApprSync(); headSync(); const sig = JSON.stringify(WG_DEFS.map((d) => [wgEls.get(d.id) ? wgEls.get(d.id).src.hidden : 0])) + $('prev').hidden; if (sig !== wgSig) { wgSig = sig; wgPass(); } }
  function wgTick() { wgRefresh(); }
  // @MX:ANCHOR [colw-handle] 대화 칼럼 위치(L·C·R)와 위젯 영역 쪽 가장자리 폭 손잡이: 끌기·키보드·초기화·저장(maru.colw.v3)
  // @MX:SPEC docs/specs/app-shell.md
  let colwPos = 'C'; let colwR = null; let colwDrag = null; let colwRaf = 0; let colwPill = null; let colwPillA = null; let colwPillB = null; const colwHs = {};
  const COLW_MIN = Lib.LAYOUT_COL_MIN;
  const colwMax = (sw) => Lib.layoutColW(sw, colwPos, 1); // 위젯 1열일 때 칼럼이 가장 넓다
  const colwN = () => colwR || Math.max(1, areaCols()); // colwR: 고른 위젯 열 수 1~4(null 이면 자동: 대화가 910 이상 남는 가장 많은 열)
  const colwPick = (n, sw) => { while (n > 1 && Lib.layoutColW(sw, colwPos, n) === Lib.layoutColW(sw, colwPos, n - 1)) n--; colwR = Lib.layoutColW(sw, colwPos, n) === Lib.layoutColAuto(sw, colwPos) ? null : n; }; // 들어가지 않는 열 수는 들어가는 만큼으로, 자동과 같은 폭이면 비운다
  const colwStage = () => colsEl.getBoundingClientRect().width;
  const areaCols = () => (wgGut ? Math.max(Lib.gridOf(wgGut.L).cols, Lib.gridOf(wgGut.R).cols) : 0); // 위젯 영역의 열 수(영역 둘이 같으면 그 값)
  const colwEdge = (side) => colwPos === 'C' || (colwPos === 'L' ? side === 'R' : side === 'L'); // 폭 손잡이는 위젯 영역 쪽 가장자리에만(가운데면 둘, 왼쪽·오른쪽이면 하나)
  function colwSave() { if (!wgStore) return; try { localStorage.setItem(Lib.LAYOUT_COLW_KEY, Lib.layoutColSerialize(colwPos, colwR)); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
  function colwApply(w, sw) { // 원하는 칼럼 폭에 가장 가까운 위젯 열 수(1~4)로 맞춘다. 자동과 같은 폭이면 비운다
    colwPick(Lib.layoutColNFor(sw, colwPos, w), sw);
  }
  function colwSync(colW, sw, prevOn) { // 손잡이 자리·값. 위젯을 끄는 중이거나 무대가 560 보다 좁거나 미리보기 칸이 열려 있으면 숨긴다
    if (!colwHs.L) return;
    const max = colwMax(sw); const t = T('colw.title');
    for (const side of ['L', 'R']) {
      const show = sw >= COLW_MIN && !prevOn && !wgDrag && colwEdge(side);
      const h = colwHs[side]; if (h.hidden === show) h.hidden = !show; if (!show) continue;
      h.style.left = (side === 'L' ? wgGut.colX - 8 : wgGut.colX + colW) + 'px'; // 칼럼 바깥에 둔다(칼럼 안 스크롤바를 덮지 않게)
      wgSet(h, 'aria-valuenow', String(colW)); wgSet(h, 'aria-valuemin', String(COLW_MIN)); wgSet(h, 'aria-valuemax', String(max)); wgSet(h, 'aria-label', t); wgSet(h, 'title', t);
    }
  }
  function colwPillSync() {
    const d = colwDrag; if (!d || !wgGut) return;
    const cols = areaCols();
    colwPillA.textContent = T('colw.n', { n: colwN() }) + (colwR == null ? ' · ' + T('colw.default') : ''); // 「위젯 2열 · 기본」
    const sub = cols === 0 ? T('colw.chips') : cols < colwN() ? T('colw.cols', { a: colwN(), b: cols }) : '';
    colwPillB.textContent = sub; colwPillB.hidden = !sub;
  }
  // 끄는 중 창 크기가 바뀌면 끌기를 취소한다(위젯 끌기와 같게)
  function colwFrame() { colwRaf = 0; const d = colwDrag; if (!d || d.want == null) return; if (wgGut && wgGut.stageW !== Math.floor(d.sw)) { colwEnd(false); wgPass(); return; } colwApply(d.want, d.sw); wgPass(); colwPillSync(); } // 끄는 동안 위젯 배치는 프레임마다 한 번 다시 맞춘다
  function colwEnd(commit) {
    const d = colwDrag; if (!d) return;
    colwDrag = null; cancelAnimationFrame(colwRaf); colwRaf = 0;
    if (commit && d.want != null) { colwApply(d.want, d.sw); colwSave(); } else colwR = d.r0; // Esc 는 끌기 전 폭으로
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
        colwDrag = { side, pid: e.pointerId, x0: e.clientX, w0: Lib.layoutColW(sw, colwPos, colwR), r0: colwR, sw, cols0: areaCols(), want: null };
        document.body.classList.add('col-drag'); h.classList.add('active'); colwPill.hidden = false; colwPillSync();
        try { h.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
        document.addEventListener('keydown', colwKey, true);
      });
      h.addEventListener('pointermove', (e) => {
        const d = colwDrag; if (!d || d.pid !== e.pointerId) return;
        d.want = d.w0 + (colwPos === 'C' ? 2 : 1) * (e.clientX - d.x0) * (side === 'L' ? -1 : 1); if (!colwRaf) colwRaf = requestAnimationFrame(colwFrame); // 가운데면 가장자리가 포인터를 따라가도록 양쪽이 같이 움직인다. 왼쪽·오른쪽이면 한쪽만
      });
      h.addEventListener('pointerup', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(true); });
      h.addEventListener('pointercancel', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(false); });
      h.addEventListener('lostpointercapture', (e) => { if (colwDrag && colwDrag.pid === e.pointerId) colwEnd(true); });
      h.addEventListener('dblclick', (e) => { e.preventDefault(); if (modalOpen()) return; colwR = null; colwSave(); wgPass(); });
      h.addEventListener('keydown', (e) => {
        if (modalOpen() || colwDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        const k = Lib.panelKeyDelta('left', e.key, e.shiftKey); if (k === null) return; // 손잡이가 움직이는 방향 기준: 왼쪽 손잡이는 ←, 오른쪽은 → 가 넓힌다
        e.preventDefault(); e.stopPropagation();
        const wider = k === 'max' || (typeof k === 'number' && (side === 'L' ? -k : k) > 0); // 칼럼을 넓히는 쪽이면 위젯 열을 줄인다
        const sw = colwStage();
        if (k === 'default') colwR = null; else colwPick(k === 'min' ? Lib.LAYOUT_COLS_MAX : k === 'max' ? 1 : Math.max(1, Math.min(Lib.LAYOUT_COLS_MAX, colwN() + (wider ? -1 : 1))), sw);
        colwSave(); wgPass();
      });
    }
  }
  // ---- 대화 칼럼 옮기기(R19 (3)): 읽기 화면 머리의 손잡이(끌기·←/→)와 머리줄 「배치」 팝오버 ----
  let colposDrag = null; let colposLayer = null; let colposGrip = null; let layBtn = null; let layPop = null; const colposPhs = {}; const layPosBs = {};
  const colposName = (k) => T('colpos.' + k);
  const colposIcon = (k) => wgSvg([{ t: 'rect', a: { x: 0.5, y: 0.5, width: 17, height: 13, rx: 3, fill: 'none', stroke: 'currentColor' } }, { t: 'rect', a: { x: { L: 3, C: 6, R: 9 }[k], y: 3, width: 6, height: 8, rx: 1, fill: 'currentColor' } }], 18, 14);
  function colposSet(pos, say) { if (pos === colwPos) return; colwPos = pos; colwSave(); wgPass(); layPopSync(); if (say) wgSay(T('colpos.say', { pos: colposName(pos) })); }
  function colposEnd(commit) {
    const d = colposDrag; if (!d) return;
    colposDrag = null; d.h.classList.remove('active'); try { if (d.h.hasPointerCapture(d.pid)) d.h.releasePointerCapture(d.pid); } catch (z) { /* 무시 */ }
    colposLayer.hidden = true; document.removeEventListener('keydown', colposKey, true);
    if (commit && d.over) colposSet(d.over, true);
  }
  function colposKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); colposEnd(false); } }
  function colposMove(e) { // 무대를 셋으로 나눈 놓을 자리 중 포인터 아래 것을 채운다
    const d = colposDrag; if (!d || e.pointerId !== d.pid) return;
    const sr = colsEl.getBoundingClientRect(); const pos = Lib.LAYOUT_POS[Math.max(0, Math.min(2, Math.floor((e.clientX - sr.left) / (sr.width / 3))))];
    if (pos !== d.over) { d.over = pos; for (const k of Lib.LAYOUT_POS) colposPhs[k].classList.toggle('hit', k === pos); }
  }
  function layPopSync() {
    if (!layPop) return;
    wgSet(layPop, 'aria-label', T('lay.btn.aria')); layPop.querySelector('.lay-pos').setAttribute('aria-label', T('lay.pos.aria'));
    for (const k of Lib.LAYOUT_POS) { const b = layPosBs[k]; wgSet(b, 'aria-label', colposName(k)); wgSet(b, 'aria-checked', String(k === colwPos)); b.tabIndex = k === colwPos ? 0 : -1; }
    layPop.querySelector('.lay-reset').textContent = T('wg.reset'); layPop.querySelector('.lay-note').textContent = T('lay.note');
  }
  function layPopClose() { if (!layPop || layPop.hidden) return; layPop.hidden = true; layBtn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', layPopAway, true); document.removeEventListener('keydown', layPopKey, true); layPop.removeEventListener('focusout', layPopOut); }
  function layPopAway(e) { if (!layPop.contains(e.target) && !layBtn.contains(e.target)) layPopClose(); }
  function layPopKey(e) { if (e.key === 'Escape') { e.stopPropagation(); e.stopImmediatePropagation(); layPopClose(); layBtn.focus(); } }
  function layPopOut(e) { const t = e.relatedTarget; if (!t || (!layPop.contains(t) && !layBtn.contains(t))) layPopClose(); }
  function layPopOpen() {
    if (!layPop.hidden) { layPopClose(); return; }
    layPopSync(); layPop.hidden = false; layBtn.setAttribute('aria-expanded', 'true');
    const r = layBtn.getBoundingClientRect(); layPop.style.top = (r.bottom + 6) + 'px'; layPop.style.left = Math.max(8, Math.min(r.right - layPop.offsetWidth, window.innerWidth - layPop.offsetWidth - 8)) + 'px';
    document.addEventListener('pointerdown', layPopAway, true); document.addEventListener('keydown', layPopKey, true); layPop.addEventListener('focusout', layPopOut);
    layPosBs[colwPos].focus();
  }
  function colposBuild() {
    colposLayer = el('div', 'colpos-layer'); colposLayer.hidden = true; colposLayer.setAttribute('aria-hidden', 'true');
    for (const k of Lib.LAYOUT_POS) { const p = el('div', 'colpos-ph'); p.append(el('span', 'colpos-l', colposName(k))); colposPhs[k] = p; colposLayer.append(p); }
    colsEl.append(colposLayer);
    colposGrip = el('button', 'colpos-grip'); colposGrip.type = 'button'; // 6점 손잡이(.wg-grip 과 같은 모양)
    colposGrip.append(wgSvg([2, 6].flatMap((cx) => [2, 6, 10].map((cy) => ({ t: 'circle', a: { cx, cy, r: 1.2 } }))), 8, 12, 'currentColor'));
    const top = document.querySelector('#read .read-top'); if (top) top.prepend(colposGrip);
    colposGrip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || colposDrag || wgDrag || colwDrag || modalOpen()) return;
      e.preventDefault(); const h = e.currentTarget; try { h.setPointerCapture(e.pointerId); } catch (z) { /* 무시 */ }
      colposDrag = { pid: e.pointerId, h, over: colwPos }; h.classList.add('active'); for (const k of Lib.LAYOUT_POS) colposPhs[k].classList.toggle('hit', k === colwPos);
      colposLayer.hidden = false; document.addEventListener('keydown', colposKey, true);
    });
    colposGrip.addEventListener('pointermove', colposMove);
    colposGrip.addEventListener('pointerup', (e) => { if (colposDrag && colposDrag.pid === e.pointerId) colposEnd(true); });
    colposGrip.addEventListener('pointercancel', (e) => { if (colposDrag && colposDrag.pid === e.pointerId) colposEnd(false); });
    colposGrip.addEventListener('lostpointercapture', (e) => { if (colposDrag && colposDrag.pid === e.pointerId) colposEnd(false); });
    colposGrip.addEventListener('keydown', (e) => { // ←/→ 로 L·C·R 이동
      if (modalOpen() || colposDrag || wgDrag || colwDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault(); e.stopPropagation(); const i = Lib.LAYOUT_POS.indexOf(colwPos) + (e.key === 'ArrowLeft' ? -1 : 1);
      if (i >= 0 && i < 3) colposSet(Lib.LAYOUT_POS[i], true);
    });
    layBtn = el('button', 'lay-btn'); layBtn.id = 'lay-btn'; layBtn.type = 'button'; layBtn.setAttribute('aria-haspopup', 'dialog'); layBtn.setAttribute('aria-expanded', 'false');
    layBtn.append(wgSvg([{ t: 'rect', a: { x: 0.5, y: 0.5, width: 13, height: 13, rx: 3, fill: 'none', stroke: 'currentColor' } }, { t: 'path', a: { d: 'M5 1v12M5 7h8', stroke: 'currentColor', fill: 'none' } }], 14, 14));
    $('wg-shelf').before(layBtn); layBtn.addEventListener('click', layPopOpen);
    layPop = el('div', 'pop lay-pop'); layPop.hidden = true; layPop.setAttribute('role', 'dialog');
    const grp = el('div', 'lay-pos'); grp.setAttribute('role', 'radiogroup');
    for (const k of Lib.LAYOUT_POS) {
      const b = el('button', 'lay-pos-b'); b.type = 'button'; b.setAttribute('role', 'radio'); b.append(colposIcon(k)); layPosBs[k] = b; grp.append(b);
      b.addEventListener('click', () => colposSet(k, true));
      b.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const i = Math.max(0, Math.min(2, Lib.LAYOUT_POS.indexOf(k) + (e.key === 'ArrowLeft' ? -1 : 1))); colposSet(Lib.LAYOUT_POS[i], true); layPosBs[Lib.LAYOUT_POS[i]].focus(); });
    }
    const reset = el('button', 'mi lay-reset'); reset.type = 'button'; reset.addEventListener('click', () => { layPopClose(); wgReset(); });
    layPop.append(grp, el('div', 'sep'), reset, el('div', 'lay-note')); document.body.append(layPop); layPopSync();
  }
  let colposSig = '';
  function colposLabels() { // 문구가 바뀔 때 손잡이·단추·놓을 자리 이름을 다시 쓴다
    if (!colposGrip) return;
    const sig = T('colpos.grip.aria') + colwPos; if (sig === colposSig) return; colposSig = sig;
    const g = T('colpos.grip.aria'); wgSet(colposGrip, 'aria-label', g); wgSet(colposGrip, 'title', g); wgSet(colposGrip, 'aria-description', T('colpos.kbd.hint'));
    const b = T('lay.btn.aria'); wgSet(layBtn, 'aria-label', b); wgSet(layBtn, 'title', b);
    for (const k of Lib.LAYOUT_POS) colposPhs[k].firstChild.textContent = colposName(k);
    layPopSync();
  }
  // ---- 사용자 위젯(widgets.md): 칩 선반의 사용자 위젯. 몸통은 격리 프레임(sandbox allow-scripts, 불투명 출처)이고, 데이터는 main 이 읽어 메시지로 넘긴다 ----
  // @MX:ANCHOR [uw-host] 사용자 위젯 프레임을 만들고 정해진 메시지만 주고받는다
  // @MX:SPEC docs/specs/widgets.md
  // @MX:REASON 프레임이 보낸 메시지는 ready·resize·refresh 만 받는다(widgetMsgIn). 위젯 글은 세션 입력·프롬프트·main 으로 가지 않는다
  const uwFrames = new Map(); // iframe -> { onReady(f), onRefresh(f), at }
  const uwThemeVars = () => { const cs = getComputedStyle(document.documentElement); const v = {}; for (const k of Lib.WIDGET_THEME_TOKENS) v[k] = cs.getPropertyValue(k).trim(); return v; };
  function uwPost(f, m) { try { if (f.isConnected && f.contentWindow) f.contentWindow.postMessage(m, '*'); } catch (x) { /* 프레임이 사라졌다 */ } }
  function uwTheme(f) { uwPost(f, { t: 'theme', vars: uwThemeVars(), light: document.documentElement.dataset.theme === 'light' }); }
  function uwFrame(url, title, onReady, onRefresh) {
    const f = document.createElement('iframe'); f.className = 'uw-frame'; f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('referrerpolicy', 'no-referrer'); f.title = title; f.src = url;
    uwFrames.set(f, { onReady, onRefresh, at: 0 }); return f;
  }
  // 위젯 제안 상세(widgets R8): 읽을 것(출처)·갱신 주기·검사 결과와 표본 데이터로 그린 미리보기. 글은 모두 textContent
  function renderWidgetDetail(d, body) {
    body.append(el('h3', 'pd-h', T('uw.sec.sources')));
    const ul = el('ul', 'id-list'); for (const x of d.sources || []) ul.append(el('li', '', x.name + ': ' + x.text)); body.append(ul);
    body.append(el('div', 'pd-meta', T('uw.meta', { refresh: Math.round((d.refresh || 0) / 60), size: T('wg.size.' + (d.size || 'm')) })));
    body.append(el('div', 'hint', T('uw.approve.note')));
    if (d.errors && d.errors.length) { body.append(el('h3', 'pd-h', T('uw.sec.errors'))); const ue = el('ul', 'id-list risk'); for (const x of d.errors) ue.append(el('li', '', x)); body.append(ue); }
    if (!d.frame) return;
    body.append(el('h3', 'pd-h', T('uw.sec.preview')));
    const box = el('div', 'uw-prev'); box.dataset.size = d.size || 'm';
    const sample = d.sample || {}; const opts = d.options || {};
    const f = uwFrame(d.frame, d.name || d.slug, (fr) => uwPost(fr, { t: 'data', data: sample, options: opts, at: 0 }), null); // 미리보기는 표본 데이터만(출처를 읽지 않는다). at 0 은 「표본 시각」
    box.append(el('div', 'uw-prev-h', d.name || d.slug), f); body.append(box, el('div', 'hint', T('uw.preview.note')));
  }
  window.addEventListener('message', (ev) => {
    for (const [f, x] of uwFrames) {
      if (!f.isConnected) { uwFrames.delete(f); continue; }
      if (ev.source !== f.contentWindow) continue;
      const m = Lib.widgetMsgIn(ev.data); if (!m) return;
      if (m.t === 'ready') { uwTheme(f); x.onReady(f); } else if (m.t === 'resize') { const h = Math.max(32, m.h) + 'px'; if (f.style.height !== h) f.style.height = h; } else if (m.t === 'refresh' && x.onRefresh) x.onRefresh(f);
      return;
    }
  });
  new MutationObserver(() => { for (const f of uwFrames.keys()) uwTheme(f); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  async function uwLoad(id, f, force) { // main 이 갱신 주기 안에서는 저장해 둔 값을 준다(모델을 부르지 않는다)
    let r = null; try { r = await window.maru.widgetData(id, force === true); } catch (x) { r = null; }
    const x = uwFrames.get(f); if (!x || !f.isConnected) return;
    if (!r || !r.data) { uwPost(f, { t: 'data', data: {}, options: {}, at: 0 }); return; }
    if (r.at === x.at && !force) return; x.at = r.at;
    uwPost(f, { t: 'data', data: r.data, options: r.options || {}, at: r.at });
  }
  let uwSig = '';
  function uwRemoveDef(id) {
    const i = WG_DEFS.findIndex((d) => d.id === id && d.user); if (i < 0) return;
    const e = wgEls.get(id); if (e) { for (const f of e.body.querySelectorAll('iframe')) uwFrames.delete(f); e.sh.remove(); }
    const c = wgChips.get(id); if (c) c.chip.remove();
    wgEls.delete(id); wgChips.delete(id); wgWasOpen.delete(id); WG_DEFS.splice(i, 1);
  }
  // 승인함의 위젯 행·상세가 부르는 도우미(inboxRun 은 renderer-side.js 에 있고 누를 때 부른다)
  const widgetInstallRun = (id, digest) => inboxRun(() => window.maru.widgetInstall(id, digest || ''), (r) => T('uw.ok.install', { name: r.name || id }), id);
  const widgetRejectRun = (id) => inboxRun(() => window.maru.widgetReject(id), () => T('inbox.ok.reject'), id);
  const inboxDetailOf = async (kind, slug) => { if (kind !== 'widget') return window.maru.inboxDetail(kind, slug); const d = await window.maru.widgetDetail(slug); return d && { ...d, kind: 'widget', slug: d.id }; };
  async function uwSync() { // 설치·승인된 위젯 목록을 받아 칩과 틀을 맞춘다(바뀐 것만)
    let list = null; try { list = await window.maru.widgetsList(); } catch (x) { list = null; }
    if (!Array.isArray(list) || !wgLayer) return; // 읽기 실패는 「없음」이 아니다: 배치를 지우지 않는다
    list = list.filter((w) => w && Lib.validWidgetId(w.id) && typeof w.name === 'string').slice(0, Lib.WIDGET_MAX);
    const sig = JSON.stringify(list.map((w) => [w.id, w.digest, w.name, w.size])); if (sig === uwSig) return; uwSig = sig;
    for (const d of WG_DEFS.filter((q) => q.user && !list.some((w) => w.id === q.id && w.digest === q.digest))) uwRemoveDef(d.id);
    for (const w of list) {
      if (WG_DEFS.some((d) => d.id === w.id)) continue;
      const src = el('div', 'uw-src'); src.id = 'uw-src-' + w.id;
      const f = uwFrame(Lib.widgetFrameUrl(w.id, w.digest, false), w.name, (fr) => uwLoad(w.id, fr, false), (fr) => uwLoad(w.id, fr, true));
      src.append(f); document.body.append(src); // wgMake 가 몸통으로 옮긴다
      const d = { id: w.id, src: src.id, title: () => w.name, user: true, digest: w.digest, size: w.size, refresh: w.refresh };
      WG_DEFS.push(d); wgMake(d); wgLayout = Lib.layoutAddUser(wgLayout, w.id, w.size);
    }
    wgLayout = Lib.layoutKeepUser(wgLayout, list.map((w) => w.id)); wgSave(); wgPass(); wgRefresh();
  }
  setInterval(() => { // 펼쳐 보이는 위젯만 30초마다 묻는다(main 이 갱신 주기를 지킨다)
    for (const d of WG_DEFS) { if (!d.user || !wgShownNow(d.id)) continue; const e = wgEls.get(d.id); const f = e && e.body.querySelector('iframe'); if (f) uwLoad(d.id, f, false); }
  }, 30000);
  async function uwRemove(id) {
    let r = null; try { r = await window.maru.widgetRemove(id); } catch (x) { r = null; }
    if (r && r.ok) { uwSig = ''; await uwSync(); wgFlashNote(T('uw.ok.remove')); } else if (!(r && r.reason === 'cancel')) wgFlashNote(T('uw.err.' + (r && ['busy', 'trash'].includes(r.reason) ? r.reason : 'invalid')));
  }
  // ---- 위젯 만들기 창(widgets R16~R19): 요청 → 만들기(main 이 화면 없는 모델로 초안을 쓰고 검사) → 표본 데이터 미리보기 → 적용(확인 창) → 빈자리에 펼침 ----
  // @MX:ANCHOR [uw-gen-modal] 「+ 위젯」이 여는 만들기 창
  // @MX:SPEC docs/specs/widgets.md
  const WGN_MAX = 1000;
  const wgn = { busy: false, draft: null, digest: '', ok: false, seq: 0 };
  const wgnSeq = () => ++wgn.seq; // 창을 닫거나 처음부터 다시 하면 늦게 온 답을 버린다
  function wgnCount() {
    const n = [...$('wgn-text').value].length; const near = n >= WGN_MAX * 0.9; const c = $('wgn-count');
    c.textContent = (near ? '! ' : '') + T('uw.gen.count', { n, m: WGN_MAX }); c.classList.toggle('near', near); // 거의 찼을 때만 색과 모양을 함께 바꾼다
    if (!wgn.busy) $('wgn-make').disabled = !$('wgn-text').value.trim();
  }
  function wgnLabels() {
    $('wgn-label').textContent = T(wgn.draft ? 'uw.gen.label2' : 'uw.gen.label');
    const mk = $('wgn-make'); mk.textContent = T(wgn.draft ? 'uw.gen.fix' : 'uw.gen.make');
    mk.classList.toggle('primary', !wgn.draft); // 보라 채움 단추는 한 창에 하나: 초안이 생기면 「적용」만
    $('wgn-chips').hidden = !!wgn.draft; $('wgn-restart').hidden = !wgn.draft;
    $('wgn-apply').disabled = wgn.busy || !wgn.ok; mk.disabled = wgn.busy || !$('wgn-text').value.trim(); $('wgn-text').disabled = wgn.busy; $('wgn-restart').disabled = wgn.busy;
  }
  function wgnEmpty() { wgnStopTick(); const v = $('wgn-view'); v.classList.remove('has'); v.replaceChildren(el('div', 'wgen-empty', T('uw.gen.empty'))); }
  let wgnTick = null;
  function wgnStopTick() { if (wgnTick) { clearInterval(wgnTick); wgnTick = null; } }
  function wgnWait() {
    const v = $('wgn-view'); v.classList.remove('has'); wgnStopTick();
    const w = el('div', 'wgen-wait'); const dots = el('div', 'wgen-dots'); dots.append(el('i'), el('i'), el('i'));
    const stop = el('button', 'btn ghost', T('uw.gen.stop')); stop.type = 'button'; stop.addEventListener('click', () => { window.maru.widgetGenCancel(); });
    const time = el('div', 'wgen-time', '0:00'); const slow = el('div', 'wgen-slow'); slow.hidden = true; const t0 = Date.now();
    wgnTick = setInterval(() => { // 경과 시간만 보인다(결과가 한 번에 오므로 단계 문구는 넣지 않는다)
      if (!time.isConnected) { wgnStopTick(); return; }
      const sec = Math.floor((Date.now() - t0) / 1000); time.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      if (sec >= 90 && slow.hidden) { slow.textContent = T('uw.gen.slow'); slow.hidden = false; }
    }, 1000);
    w.append(dots, el('div', '', T('uw.gen.wait')), time, slow, stop); v.replaceChildren(w);
  }
  function wgnShow(d) { // 미리보기는 표본 데이터만(출처를 읽지 않는다, R8). 글은 모두 textContent
    const v = $('wgn-view'); v.classList.add('has'); v.replaceChildren(); wgnStopTick();
    if (d.errors && d.errors.length) { v.append(el('div', 'wgen-k', T('uw.sec.errors'))); const ue = el('ul', 'wgen-src risk'); for (const x of d.errors) ue.append(el('li', '', x)); v.append(ue); } // 걸린 점을 맨 위에
    if (d.frame) {
      const box = el('div', 'uw-prev'); box.dataset.size = d.size || 'm';
      const f = uwFrame(d.frame, d.name || d.id, (fr) => uwPost(fr, { t: 'data', data: d.sample || {}, options: d.options || {}, at: 0 }), null);
      box.append(el('div', 'uw-prev-h', d.name || d.id), f); v.append(box, el('div', 'hint wgen-sample', T('uw.gen.sample'))); // 표본임을 미리보기 바로 아래에
    }
    if (d.description) v.append(el('div', 'hint', d.description));
    v.append(el('div', 'wgen-k', T('uw.sec.sources')));
    const ul = el('ul', 'wgen-src'); for (const x of d.sources || []) ul.append(el('li', '', x.name + ': ' + x.text)); v.append(ul);
    if (d.refresh) v.append(el('div', 'hint', T('uw.meta', { refresh: Math.max(1, Math.round(d.refresh / 60)), size: T('wg.size.' + (d.size || 'm')) })));
    if (window.matchMedia('(max-width: 760px)').matches) v.scrollIntoView({ block: 'nearest' }); // 좁은 폭: 미리보기가 입력 아래에 있다
  }
  function wgnDiscard() { const id = wgn.draft; wgn.draft = null; wgn.digest = ''; wgn.ok = false; if (id) window.maru.widgetGenDiscard(id).catch(() => {}); }
  function uwAskNew() {
    if (modalOpen()) return;
    wgnSeq(); wgn.busy = false; wgn.draft = null; wgn.digest = ''; wgn.ok = false;
    $('wgn-title').textContent = T('uw.gen.title'); $('wgn-under').textContent = T('uw.gen.under'); $('wgn-apply').textContent = T('uw.gen.apply'); $('wgn-restart').textContent = T('uw.gen.restart');
    $('wgn-text').value = ''; $('wgn-err').textContent = ''; wgnCount();
    const chips = $('wgn-chips'); chips.replaceChildren(); chips.setAttribute('aria-label', T('uw.gen.ex.aria'));
    for (const k of ['uw.gen.ex1', 'uw.gen.ex2', 'uw.gen.ex3']) {
      const c = el('button', 'sn-chip', T(k)); c.type = 'button';
      c.addEventListener('click', () => { $('wgn-text').value = T(k); wgnCount(); $('wgn-err').textContent = ''; $('wgn-text').focus(); });
      chips.append(c);
    }
    wgnEmpty(); wgnLabels();
    $('wgn-confirm').hidden = true; wgnAskThen = null;
    openModal($('dlg-wgen'), $('wgn-text'), { close: () => { if (!$('wgn-confirm').hidden) wgnAskDone(false); else wgnAsk(wgnClose); } }); // Esc: 묻는 줄이 열려 있으면 그것만 닫는다
  }
  function wgnAsk(then) { // 만든 위젯이나 만드는 중인 것이 있으면 버리기 전에 창 안에서 한 번 묻는다
    if (!wgn.draft && !wgn.busy) { then(); return; }
    const q = $('wgn-confirm'); q.hidden = false; $('wgn-confirm-t').textContent = T('uw.gen.discard.q');
    $('wgn-confirm-no').textContent = T('uw.gen.discard.no'); $('wgn-confirm-yes').textContent = T('uw.gen.discard.yes');
    wgnAskThen = then; $('wgn-confirm-no').focus();
  }
  let wgnAskThen = null;
  function wgnAskDone(yes) { const f = wgnAskThen; wgnAskThen = null; $('wgn-confirm').hidden = true; if (yes && f) f(); else $('wgn-text').focus(); }
  function wgnClose() { // 만드는 중이면 멈추고, 적용하지 않은 초안은 휴지 폴더로(main 이 이 창이 만든 것만 옮긴다)
    wgnAskThen = null; $('wgn-confirm').hidden = true; wgnStopTick();
    wgnSeq(); if (wgn.busy) window.maru.widgetGenCancel();
    wgn.busy = false; wgnDiscard(); $('wgn-view').replaceChildren(); closeModal($('dlg-wgen'));
  }
  async function wgnMake() {
    if (wgn.busy) return;
    const text = $('wgn-text').value.trim();
    if (!text) { $('wgn-err').textContent = T('uw.gen.err.empty'); $('wgn-text').focus(); return; }
    if ([...text].length > WGN_MAX) { $('wgn-err').textContent = T('uw.gen.err.long'); return; }
    const my = wgnSeq(); wgn.busy = true; $('wgn-err').textContent = ''; wgnWait(); wgnLabels();
    let r = null; try { r = await window.maru.widgetGen(text, wgn.draft); } catch (x) { r = null; }
    if (my !== wgn.seq) { const late = r && r.ok && r.detail && r.detail.id; if (late && late !== wgn.draft) window.maru.widgetGenDiscard(late).catch(() => {}); return; } // 창을 닫았거나 다시 시작했다: 늦게 온 새 초안은 치운다
    wgn.busy = false;
    if (r && r.ok && r.detail) {
      const d = r.detail; wgn.draft = d.id; wgn.ok = d.state === 'ok' && !!d.frame; wgn.digest = wgn.ok ? d.digest : '';
      wgnShow(d); $('wgn-text').value = ''; wgnCount();
      if (!wgn.ok) $('wgn-err').textContent = T('uw.gen.checked');
    } else {
      const why = r && typeof r.reason === 'string' ? r.reason : 'run';
      if (why !== 'cancel') $('wgn-err').textContent = T('uw.gen.err.' + (['busy', 'long', 'full', 'claude', 'timeout', 'format', 'store', 'invalid'].includes(why) ? why : 'run'));
      if (wgn.draft) { const d = await window.maru.widgetDetail(wgn.draft).catch(() => null); if (my === wgn.seq && d) wgnShow(d); else if (my === wgn.seq) wgnEmpty(); } else wgnEmpty();
    }
    wgnLabels(); $('wgn-text').focus();
  }
  function wgnRestart() { if (wgn.busy) return; wgnAsk(wgnRestartNow); }
  function wgnRestartNow() { wgnSeq(); wgnDiscard(); $('wgn-err').textContent = ''; wgnEmpty(); wgnLabels(); $('wgn-text').focus(); }
  async function wgnApply() {
    if (wgn.busy || !wgn.ok || !wgn.draft) return;
    const id = wgn.draft; wgn.busy = true; wgnLabels();
    let r = null; try { r = await window.maru.widgetInstall(id, wgn.digest); } catch (x) { r = null; }
    wgn.busy = false;
    if (!(r && r.ok)) { // 확인 창에서 취소했으면 창에 그대로 남는다
      if (!(r && r.reason === 'cancel')) $('wgn-err').textContent = r && r.reason === 'full' ? T('uw.gen.err.full') : r && r.reason === 'store' ? T('uw.gen.err.store') : inboxResultText(r, id);
      wgnLabels(); return;
    }
    wgn.draft = null; wgnSeq(); $('wgn-view').replaceChildren(); closeModal($('dlg-wgen'));
    uwSig = ''; await uwSync();
    const at = wgRes[id]; if (!(at && at.open) && wgLayout.w[id]) wgToggle(id); // 빈자리에 펼친다(자리가 없으면 칩으로 남는다)
    const now = wgRes[id]; wgFlashNote(T(now && now.open ? 'uw.gen.ok.placed' : 'uw.gen.ok.chip', { name: r.name || id }));
    const e = now && now.open && wgEls.get(id); if (e && !e.sh.hidden) { wgReveal(id); e.sh.classList.add('hl'); setTimeout(() => e.sh.classList.remove('hl'), 1600); } // 놓인 자리를 잠깐 강조(승인 대기 띠가 위젯을 가리킬 때와 같은 방식)
  }
  $('wgn-make').addEventListener('click', wgnMake);
  $('wgn-apply').addEventListener('click', wgnApply);
  $('wgn-restart').addEventListener('click', wgnRestart);
  $('wgn-cancel').addEventListener('click', () => wgnAsk(wgnClose));
  $('wgn-confirm-no').addEventListener('click', () => wgnAskDone(false));
  $('wgn-confirm-yes').addEventListener('click', () => wgnAskDone(true));
  $('wgn-text').addEventListener('input', () => { wgnCount(); $('wgn-err').textContent = ''; });
  $('wgn-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); wgnMake(); } });
  function wgInit(init) {
    wgStore = !!(init && init.colsStore === true); // 시험 모드(R9)에서는 읽지도 쓰지도 않는다. 옛 키 maru.cols.v1·maru.fold.v1·maru.colw.v1 은 읽지 않는다(지우지도 않는다)
    if (wgStore) { // v3 가 없으면 v2, 그것도 없으면 v1 을 한 번 읽어 옮긴다(옛 키는 지우지 않는다)
      try { const v4 = localStorage.getItem(Lib.LAYOUT_KEY); const v3 = localStorage.getItem(Lib.LAYOUT_KEY_V3); const v2 = localStorage.getItem(Lib.LAYOUT_KEY_V2); const raw = v4 != null ? v4 : v3 != null ? v3 : v2 != null ? v2 : localStorage.getItem(Lib.LAYOUT_KEY_V1); wgLayout = Lib.layoutLoad(raw); if (v4 == null && raw != null) wgSave(); } catch (x) { wgLayout = Lib.layoutDefaults(); }
      try { const c = Lib.layoutColLoad(localStorage.getItem(Lib.LAYOUT_COLW_KEY), localStorage.getItem(Lib.LAYOUT_COLW_KEY_V2)); colwPos = c.pos; colwR = c.n; } catch (x) { /* 기본: 가운데·자동 폭 */ }
    } else if (init && Lib.LAYOUT_POS.includes(init.colPos)) colwPos = init.colPos; // 시험 전용(MARU_APP_COLPOS): 저장하지 않는다
    wgBuild(); colwBuild(); colposBuild(); new ResizeObserver(() => wgPass()).observe(colsEl);
    $('read-appr').addEventListener('click', () => wgShowInbox());
    wgPass(); wgRefresh();
    uwSync(); window.maru.onWidgetsChanged(() => { uwSync(); });
  }
  // 승인함 위젯을 펴고 잠깐 강조한다(읽기 화면 「승인 대기」 단추, 앱 안 알림의 승인 알림)
  function wgShowInbox() {
    if (!wgShownNow('inbox')) wgToggle('inbox');
    const r = wgRes.inbox; if (!(r && r.open)) return; // 빈자리가 없어 펴지지 않았다(알림은 wgToggle 이 띄운다)
    if (!$('prev').hidden && r.side === 'R') { prevClose(); wgPass(); } // 미리보기 칸이 열려 있으면 오른쪽 여백의 위젯이 숨으므로 미리보기 칸을 닫는다
    const sh = wgEls.get('inbox').sh; if (sh.hidden) return;
    sh.classList.add('hl'); sh.scrollIntoView({ block: 'nearest' }); setTimeout(() => sh.classList.remove('hl'), 1200);
  }
  function refreshFoldLabels() { wgRefresh(); } // 화면 문구를 다시 채운 뒤 제목·칩 글을 다시 채운다
