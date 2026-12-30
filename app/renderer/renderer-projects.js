'use strict';
// @MX:NOTE 렌더러 프로젝트 화면: 띠의 프로젝트 목록, 프로젝트 전용 화면, 모두 보기, 만들기·지침·이름·대화 넣고 빼기 창(renderer-recap.js 다음, renderer-settings.js 앞에 실린다)
// @MX:SPEC docs/specs/projects.md
// 사용자 글(이름·설명·지침·대화 이름)은 모두 textContent·value 로만 그린다. 렌더러는 키·글·폴더 표(token)만 main 에 보낸다.
  const PJX_PINS = 5; // 띠에 보이는 고정 프로젝트 수
  const PJX_ICONS = {
    folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'], rule: ['M4 6h16M4 12h16M4 18h10'], plus: ['M12 5v14M5 12h14'], x: ['M6 6l12 12M18 6L6 18'], back: ['M15 5l-7 7 7 7'],
    dots: ['M5 12h.01M12 12h.01M19 12h.01'], shield: ['M12 3l8 3v6c0 4.500-3.200 7.700-8 9-4.800-1.300-8-4.500-8-9V6z'],
    mem: ['M12 5a3 3 0 0 0-5.500 1A3.500 3.500 0 0 0 5 12a3.500 3.500 0 0 0 2 6 3 3 0 0 0 5 1zM12 5a3 3 0 0 1 5.500 1A3.500 3.500 0 0 1 19 12a3.500 3.500 0 0 1-2 6 3 3 0 0 1-5 1zM12 5v14'],
  };
  let pjxItems = []; let pjxMode = ''; let pjxKey = null; let pjxData = null; let pjxSig = ''; let pjxSeq = 0; let pjxListSeq = 0; let pjxRailSig = ''; let pjxFind = ''; let pjxShowOld = false;
  const pjxDrafts = new Map(); // 프로젝트마다 쓰다 만 첫 글(화면을 옮겨도 남는다)
  let pjxMenu = null; let pjxBusy = false; let pjxFocus = false; let pjxLast = 0; let pjxTimer = null;
  const pjxOn = () => detailOpen && detailMode === 'pj';
  function pjxIcon(name) {
    const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'pjx-i'); s.setAttribute('aria-hidden', 'true');
    for (const d of PJX_ICONS[name]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  }
  function pjxBtn(cls, label, fn) { const b = el('button', cls, label || ''); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function pjxIconBtn(name, label, fn) { const b = pjxBtn('pjx-ib', '', fn); b.setAttribute('aria-label', label); b.title = label; b.append(pjxIcon(name)); return b; }
  const pjxWhen = (ms) => { const w = Lib.pjWhen(ms, Date.now()); return w ? T('pjx.when.' + w.unit, w) : ''; };
  const pjxErr = (r) => { const k = 'pjx.err.' + ((r && r.reason) || 'invalid'); const s = T(k); return s === k ? T('pjx.err.invalid') : s; };
  const pjxCall = async (p) => { try { return (await p) || { ok: false, reason: 'invalid' }; } catch (x) { return { ok: false, reason: 'invalid' }; } };
  // 되돌리기 알림(6초). undo 가 없으면 글만
  let pjxToastT = 0; let pjxUndo = null;
  function pjxToast(text, undo) {
    pjxUndo = undo || null; $('pjx-toast-t').textContent = text; $('pjx-toast-u').hidden = !undo; $('pjx-toast').hidden = false;
    ($('dlg-pjx').hidden ? document.body : $('dlg-pjx')).append($('pjx-toast')); // 창이 열려 있으면 창 안에 둬야 Tab 으로 「되돌리기」에 닿는다
    clearTimeout(pjxToastT); pjxToastT = setTimeout(() => { $('pjx-toast').hidden = true; pjxUndo = null; }, 6000);
  }
  $('pjx-toast-u').addEventListener('click', () => { const u = pjxUndo; pjxUndo = null; $('pjx-toast').hidden = true; if (u) u(); });

  // ---- 메뉴(접힌 띠의 목록, 프로젝트 ⋯) ----
  function pjxMenuClose(refocus) { if (!pjxMenu) return false; const m = pjxMenu; pjxMenu = null; m.el.remove(); m.from.setAttribute('aria-expanded', 'false'); if (refocus && document.contains(m.from)) m.from.focus(); return true; }
  function pjxMenuOpen(from, label, items, right) {
    if (pjxMenu && pjxMenu.from === from) { pjxMenuClose(true); return; }
    pjxMenuClose(false); closeMenu(false); closeUpdate(false); closeWsMenu(false);
    const box = el('div', 'pop menu pjx-menu'); box.setAttribute('role', 'menu'); box.setAttribute('aria-label', label);
    for (const [text, fn, icon] of items) { const b = pjxBtn('mi', '', () => { pjxMenuClose(true); fn(); }); b.setAttribute('role', 'menuitem'); if (icon) b.append(pjxIcon(icon)); b.append(el('span', '', text)); box.append(b); }
    box.addEventListener('keydown', (e) => {
      const all = [...box.querySelectorAll('.mi')]; const i = all.indexOf(document.activeElement); const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
      if (e.key === 'Tab') { e.preventDefault(); pjxMenuClose(true); } else if (go !== undefined) { e.preventDefault(); all[(go + all.length) % all.length].focus(); }
    });
    document.body.append(box); const q = from.getBoundingClientRect(); const r = box.getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(right ? q.right - r.width : q.right + 8, window.innerWidth - r.width - 8)) + 'px'; box.style.top = Math.max(8, Math.min(right ? q.bottom + 4 : q.top, window.innerHeight - r.height - 8)) + 'px';
    from.setAttribute('aria-expanded', 'true'); pjxMenu = { el: box, from }; box.querySelector('.mi').focus();
  }
  document.addEventListener('mousedown', (e) => { if (pjxMenu && !pjxMenu.el.contains(e.target) && !pjxMenu.from.contains(e.target)) pjxMenuClose(false); }, true);
  window.addEventListener('resize', () => pjxMenuClose(false));

  // ---- 띠 ----
  function pjxPins() {
    const live = pjxItems.filter((p) => !p.archived); const pins = live.filter((p) => p.pin).slice(0, PJX_PINS);
    const cur = pjxOn() && pjxKey ? live.find((p) => p.key === pjxKey) : null; if (cur && !pins.includes(cur)) pins.push(cur); return pins;
  }
  // @MX:ANCHOR [pjx-rail] 띠의 프로젝트 목록을 그린다
  // @MX:SPEC docs/specs/projects.md
  function pjxRail() {
    const pins = pjxPins(); const cur = pjxOn() ? pjxKey : null; const wait = pjxItems.some((p) => p.wait > 0);
    const sig = JSON.stringify([lang, pins.map((p) => [p.key, p.name, p.wait > 0]), cur, pjxMode, pjxItems.length > 0, wait]);
    if (sig === pjxRailSig) return; pjxRailSig = sig;
    const box = $('pjx-list'); const had = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    box.replaceChildren();
    for (const p of pins) {
      const b = pjxBtn('pjx-row', '', () => openPjx(p.key)); b.dataset.k = p.key; b.append(pjxIcon('folder'), el('span', 'pjx-n', p.name)); b.title = p.name;
      if (p.wait) { b.append(el('span', 'pjx-dot')); b.setAttribute('aria-label', p.name + ' · ' + T('pjx.wait')); }
      if (p.key === cur) b.setAttribute('aria-current', 'page'); box.append(b);
    }
    const more = pjxItems.length ? pjxBtn('pjx-more', T('pjx.all'), () => openPjxAll()) : pjxBtn('pjx-more', T('pjx.new'), pjxCreate);
    more.dataset.k = '*'; if (pjxOn() && !pjxKey) more.setAttribute('aria-current', 'page'); box.append(more);
    if (had) { const f = [...box.children].find((n) => n.dataset.k === had); if (f) f.focus(); }
    $('pjx-min').classList.toggle('unread', wait); $('pjx-min').setAttribute('aria-label', T('pjx.title') + (wait ? ' · ' + T('pjx.wait') : ''));
    pjxCrumb();
  }
  function pjxCrumb() { // 머리줄: 지금 대화가 프로젝트의 대화면 이름을 앞에 두고, 누르면 그 화면으로 간다
    const w = wsList.find((x) => x.id === activeId); const p = w && w.project ? pjxItems.find((x) => x.key === w.project) : null; const b = $('pjx-crumb');
    b.hidden = !p || pjxOn(); $('pjx-crumb-s').hidden = b.hidden; if (p && $('pjx-crumb-t').textContent !== p.name) { $('pjx-crumb-t').textContent = p.name; b.title = p.name; } b.dataset.k = p ? p.key : '';
    $('pjx-back').hidden = !pjxOn(); $('head56').classList.toggle('pjx-head', pjxOn()); $('rail').classList.toggle('pjx-nav', pjxOn());
  }
  const pjxNameOf = (key) => { const p = pjxItems.find((x) => x.key === key); return p ? p.name : null; };
  async function pjxSync() {
    const my = ++pjxListSeq; const r = await pjxCall(window.maru.pjList()); if (my !== pjxListSeq || !Array.isArray(r.list)) return;
    pjxItems = r.list; pjxRail(); pjxCrumb(); if (pjxOn()) { if (pjxKey) pjxFetch(false); else pjxAllDraw(); }
  }
  function pjxTick() { // 작업 공간 목록이 바뀔 때마다 부른다: 1초에 한 번까지만 다시 묻는다
    pjxCrumb(); if (pjxTimer) return;
    const wait = Math.max(0, 1000 - (Date.now() - pjxLast)); pjxTimer = setTimeout(() => { pjxTimer = null; pjxLast = Date.now(); pjxSync(); }, wait);
  }

  // ---- 화면 열기·닫기 ----
  function pjxHide() { if ($('pjx').hidden) return; pjxKeepDraft(); $('pjx').hidden = true; colsEl.classList.remove('pjx-on'); pjxSeq++; pjxKey = null; pjxData = null; pjxSig = ''; pjxMode = ''; pjxMenuClose(false); pjxCrumb(); pjxRail(); }
  function pjxKeepDraft() { const t = $('pjx-ta'); if (t && pjxKey) { if (t.value.trim()) pjxDrafts.set(pjxKey, t.value); else pjxDrafts.delete(pjxKey); } }
  function pjxShow(mode, key) {
    pjxKeepDraft(); closeMenu(false); closeUpdate(false); pjxMenuClose(false);
    detailMode = 'pj'; inboxDet = null; inboxDetSeq++; dayKey = null; daySeq++; detailKey = null; detail = null; detailSig = ''; detailSeq++; schedOpenId = null; detailOpen = true;
    renderRc(); $('terminal').hidden = true; $('term-empty').hidden = true; $('proj-detail').hidden = true; $('sched-detail').hidden = true; $('inbox-detail').hidden = true; $('day-view').hidden = true; if (memView) memView.hide();
    pjxMode = mode; pjxKey = key; pjxData = null; pjxSig = ''; pjxSeq++; $('pjx').hidden = false; colsEl.classList.add('pjx-on'); $('pjx').replaceChildren(); $('pjx').scrollTop = 0; pjxFocus = true; // 처음 그릴 때 한 번만 포커스를 옮긴다(그 사이 다시 물어도 잊지 않게)
    if (lastPanels) renderProjects(lastPanels.projects); renderCal(); pjxRail(); pjxCrumb();
  }
  // @MX:ANCHOR [pjx-open] 프로젝트 화면을 연다
  // @MX:SPEC docs/specs/projects.md
  function openPjx(key) { pjxShow('one', key); return pjxFetch(true); }
  function openPjxAll() { pjxFind = ''; pjxShow('all', null); pjxAllDraw(); const f = $('pjx-find'); if (f) f.focus(); pjxSync(); }
  async function pjxFetch(first) {
    const my = ++pjxSeq; const key = pjxKey; const d = await pjxCall(window.maru.pjDetail(key));
    if (my !== pjxSeq || !pjxOn() || key !== pjxKey) return;
    if (!d.ok) { if (first || pjxFocus) flashNote(pjxErr(d)); closeDetail(true); return; } // 다른 칸으로 옮겼거나 사라졌다
    const sig = JSON.stringify([lang, d, d.chats.map((c) => pjxWhen(c.at))]); if (sig === pjxSig && !first) return;
    pjxSig = sig; pjxData = d; pjxDraw();
  }
  async function pjxPatch(p, undo, text) {
    const key = pjxKey; const r = await pjxCall(window.maru.pjPatch(key, p)); if (!r.ok) { flashNote(pjxErr(r)); return false; }
    if (text) pjxToast(text, undo ? async () => { await pjxCall(window.maru.pjPatch(key, undo)); pjxSync(); } : null);
    pjxSync(); return true;
  }

  // ---- 프로젝트 화면 ----
  function pjxChatRow(c) {
    const b = pjxBtn('pjx-chat', '', () => pjxOpenChat(c)); b.dataset.k = c.sid || c.id; b.append(el('span', 'pjx-n', c.title));
    if (c.state) b.append(el('span', 'pjx-tag' + (c.state === 'wait' ? ' wait' : ''), T('pjx.' + c.state)));
    if (c.at) b.append(el('time', '', pjxWhen(c.at))); return b;
  }
  async function pjxOpenChat(c) {
    if (pjxBusy) return; pjxBusy = true;
    let r; if (c.id) { try { await window.maru.activateWorkspace(c.id); r = { ok: true }; } catch (x) { r = null; } } else r = await pjxCall(window.maru.pjOpen(pjxKey, c.sid));
    pjxBusy = false; if (!r || !r.ok) { if (!r || r.reason !== 'cancel') flashNote(pjxErr(r)); return; }
    closeDetail(true); syncWs();
  }
  async function pjxSend() {
    const t = $('pjx-ta'); if (!t || pjxBusy || !t.value.trim()) return;
    const key = pjxKey; const text = t.value; pjxBusy = true; $('pjx-send').disabled = true;
    const r = await pjxCall(window.maru.pjStart(key, text)); pjxBusy = false;
    if (!r.ok) { const s = $('pjx-send'); if (s) s.disabled = false; flashNote(pjxErr(r)); return; }
    t.value = ''; pjxDrafts.delete(key); closeDetail(true); syncWs();
  }
  function pjxInput() {
    const f = el('div', 'pjx-inp'); const t = el('textarea'); t.id = 'pjx-ta'; t.rows = 1; t.placeholder = T('pjx.ph'); t.setAttribute('aria-label', T('pjx.ph')); t.value = pjxDrafts.get(pjxKey) || '';
    const s = pjxBtn('btn primary', T('pjx.send'), pjxSend); s.id = 'pjx-send'; const fit = () => { s.disabled = !t.value.trim(); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 200) + 'px'; };
    t.addEventListener('input', fit); t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); pjxSend(); } });
    const foot = el('div', 'pjx-inp-f'); foot.append(s); f.append(t, foot); f.addEventListener('mousedown', (e) => { if (e.target === f || e.target === foot) { e.preventDefault(); t.focus(); } }); return { f, fit };
  }
  function pjxSideRows(d) {
    const fold = d.folder ? (d.folder.ok ? d.folder.shown : T('pjx.folder.gone')) : '';
    return [['rule', 'pjx.rules', d.rules ? 'pjx.edit' : 'pjx.add', '', pjxRules], ['mem', 'pjx.mem', 'pjx.view', '', pjxMem], ['folder', 'pjx.folder', d.folder ? 'pjx.change' : 'pjx.pick', fold, pjxFolder]];
  }
  // @MX:ANCHOR [pjx-draw] 프로젝트 화면을 그린다
  // @MX:SPEC docs/specs/projects.md
  function pjxDraw() {
    const first = pjxFocus; pjxFocus = false;
    const d = pjxData; const root = $('pjx'); const a = document.activeElement; const inside = root.contains(a); const ta = $('pjx-ta');
    const hold = inside ? { id: a.id, k: a.dataset.k, s: a === ta ? [ta.selectionStart, ta.selectionEnd] : null } : null; if (ta) pjxKeepDraft(); // 다시 그려도 쓰던 글과 포커스를 지킨다
    const pg = el('div', 'pjx-pg'); const hd = el('div', 'pjx-hd'); const h = el('h1', 'serif', d.name); h.id = 'pjx-h'; h.tabIndex = -1; hd.append(h);
    if (!d.archived) { const m = pjxIconBtn('dots', T('pjx.menu'), () => pjxMenuOpen(m, T('pjx.menu'), [[T('pjx.m.name'), pjxName], [T('pjx.m.chats'), pjxChats], [T(d.pin ? 'pjx.m.unpin' : 'pjx.m.pin'), () => pjxPatch({ pin: !d.pin })], [T('pjx.m.archive'), () => pjxPatch({ archived: true }, { archived: false }, T('pjx.archived.done'))]], true)); m.id = 'pjx-m'; m.setAttribute('aria-haspopup', 'menu'); hd.append(m); }
    const top = el('div', 'pjx-top'); top.append(hd); if (d.desc) top.append(el('p', 'pjx-ds', d.desc));
    const old = root.querySelector('.pjx-pg'); const keep = old && !d.archived && ta ? ta.closest('.pjx-inp') : null; // 입력칸은 다시 만들지 않는다: 조합 중인 글자가 깨지고 실행 취소 기록이 사라진다
    const main = el('div', 'pjx-main'); let fit = null;
    if (d.archived) { const o = el('div', 'pjx-inp pjx-old'); o.append(el('span', '', T('pjx.archived')), pjxBtn('btn', T('pjx.unarchive'), () => pjxPatch({ archived: false }))); main.append(o); }
    else if (!keep) { const i = pjxInput(); fit = i.fit; main.append(i.f); }
    const rows = pjxSideRows(d); const nar = el('div', 'pjx-nar'); const side = el('aside', 'pjx-side'); side.setAttribute('aria-label', T('pjx.side'));
    for (const [icon, name, act, note, fn] of rows) {
      const n = pjxBtn('btn', T(name), fn); n.dataset.k = 'n-' + icon; nar.append(n);
      const b = pjxBtn('pjx-sr', '', fn); b.dataset.k = 's-' + icon; b.append(pjxIcon(icon), el('span', 'pjx-n', T(name))); if (note) { const s = el('small', '', note); s.title = note; b.append(s); } b.append(el('em', '', T(act))); side.append(b);
    }
    if (!d.archived) main.append(nar);
    main.append(el('h2', 'pjx-h2', T('pjx.recent')));
    if (d.chats.length) for (const c of d.chats) main.append(pjxChatRow(c)); else main.append(el('p', 'pjx-em', T('pjx.empty')));
    pg.append(top, main); if (!d.archived) pg.append(side); root.setAttribute('aria-label', d.name);
    if (keep) { old.querySelector('.pjx-top').replaceWith(top); old.querySelector('.pjx-side').replaceWith(side); while (keep.nextSibling) keep.nextSibling.remove(); keep.after(...main.childNodes); } else root.replaceChildren(pg);
    if (fit) fit();
    if (first) { const t = $('pjx-ta'); (t || h).focus(); } else if (hold && !root.contains(document.activeElement)) { const f = hold.id ? $(hold.id) : [...root.querySelectorAll('[data-k]')].find((n) => n.dataset.k === hold.k); if (f) { f.focus(); if (hold.s && f.setSelectionRange) f.setSelectionRange(hold.s[0], hold.s[1]); } }
  }
  // ---- 모두 보기 ----
  function pjxAllRows(box) {
    const q = pjxFind.trim().toLowerCase(); const hit = (p) => !q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q);
    const row = (p) => { const b = pjxBtn('pjx-chat', '', () => openPjx(p.key)); b.dataset.k = p.key; const n = el('span', 'pjx-n', p.name); if (p.desc) n.append(el('small', '', p.desc)); b.append(pjxIcon('folder'), n); if (p.wait) b.append(el('span', 'pjx-tag wait', T('pjx.wait'))); b.append(el('time', '', pjxWhen(p.at))); return b; };
    const live = pjxItems.filter((p) => !p.archived && hit(p)); const old = pjxItems.filter((p) => p.archived && hit(p)); box.replaceChildren(...live.map(row));
    if (!live.length) box.append(el('p', 'pjx-em', T(q ? 'pjx.nofind' : 'pjx.none')));
    if (old.length) { const b = pjxBtn('pjx-fold', T('pjx.old', { n: old.length }), () => { pjxShowOld = !pjxShowOld; pjxAllRows(box); $('pjx-old-b').focus(); }); b.id = 'pjx-old-b'; b.setAttribute('aria-expanded', String(pjxShowOld)); box.append(b); if (pjxShowOld) box.append(...old.map(row)); }
  }
  function pjxAllDraw() {
    if (!$('pjx-all')) {
      const pg = el('div', 'pjx-all'); pg.id = 'pjx-all'; const hd = el('div', 'pjx-hd'); const h = el('h1', 'serif', T('pjx.title')); h.id = 'pjx-h'; h.tabIndex = -1; hd.append(h, pjxBtn('btn primary', T('pjx.new'), pjxCreate));
      const f = el('input', 'pjx-f'); f.id = 'pjx-find'; f.type = 'text'; f.value = pjxFind; f.autocomplete = 'off'; f.spellcheck = false; f.placeholder = T('pjx.find'); f.setAttribute('aria-label', T('pjx.find')); f.addEventListener('input', () => { pjxFind = f.value; pjxAllRows($('pjx-rows')); });
      const l = el('div', 'pjx-rows'); l.id = 'pjx-rows'; pg.append(hd, f, l); $('pjx').setAttribute('aria-label', T('pjx.title')); $('pjx').replaceChildren(pg);
    }
    const box = $('pjx-rows'); const a = document.activeElement; const k = box.contains(a) ? a.dataset.k || a.id : null; pjxAllRows(box);
    if (k) { const n = [...box.children].find((x) => x.dataset.k === k || x.id === k); if (n) n.focus(); }
  }

  // ---- 창: 한 상자(#dlg-pjx)의 내용을 그때그때 만든다 ----
  // o: { title, sub, body: [노드], ok, okOff, wide, focus, dirty(), save() → 오류 글 또는 '' }. 고친 내용이 있으면 닫기 전에 한 번 더 묻는다
  function pjxDialog(o) {
    const back = $('dlg-pjx'); const box = $('pjx-dlg'); box.className = 'dialog pjx-dlg' + (o.wide ? ' wide' : ''); let sure = false; let busy = false;
    const h = el('h2', 'dlg-title serif', o.title); h.id = 'pjx-dt'; const err = el('div', 'err'); err.setAttribute('role', 'alert');
    const shut = () => { if (busy) return; if (o.dirty && o.dirty() && !sure) { sure = true; no.textContent = T('pjx.discard'); no.focus(); return; } closeModal(back); };
    const no = pjxBtn('btn ghost', T('common.cancel'), shut); const yes = pjxBtn('btn primary', o.ok); const go = async () => {
      if (busy || yes.disabled) return; busy = true; yes.disabled = true; err.textContent = ''; let bad = ''; try { bad = await o.save(); } catch (x) { bad = T('pjx.err.invalid'); }
      busy = false; if (bad) { err.textContent = bad; yes.disabled = false; return; } closeModal(back); if (o.after) o.after();
    };
    yes.addEventListener('click', go); const foot = el('div', 'dlg-foot'); const fr = el('div', 'dlg-foot-row'); const cnt = el('span', 'hint'); const br = el('div', 'btn-row'); br.append(no, yes); fr.append(cnt, br); foot.append(err, fr);
    box.replaceChildren(h, ...(o.sub ? [el('div', 'hint', o.sub)] : []), ...o.body, foot);
    box.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && (Lib.isModEvent(e, PLATFORM) || (e.target.tagName === 'INPUT' && e.target.type === 'text'))) { e.preventDefault(); go(); } };
    box.oninput = () => { if (sure) { sure = false; no.textContent = T('common.cancel'); } }; // 물은 뒤에 더 고쳤으면 다시 묻는다
    if (!back.hidden) return null; openModal(back, o.focus || yes, { closable: () => !busy, close: shut }); return { yes, cnt, err };
  }
  function pjxField(label, value, max, ph) { const l = el('label', 'field'); l.append(el('span', 'lbl', label)); const i = el('input', 'pjx-f'); i.type = 'text'; i.maxLength = max; i.value = value || ''; i.placeholder = ph || ''; i.autocomplete = 'off'; i.spellcheck = false; l.append(i); return { l, i }; }
  function pjxTrust() { const d = el('div', 'pjx-trust'); d.append(pjxIcon('shield'), el('span', '', T('pjx.trust'))); return d; }
  function pjxCreate() {
    if (modalOpen()) return; let token = null; let key = null; const n = pjxField(T('pjx.f.name'), '', 40, T('pjx.f.name.ph')); const s = pjxField(T('pjx.f.desc'), '', Lib.PJ_DESC_MAX, T('pjx.f.desc.ph'));
    const f = el('div', 'field'); const line = el('div', 'pjx-fr'); const shown = el('span', 'hint', T('pjx.f.folder.none')); const tr = pjxTrust(); tr.hidden = true;
    const put = (t, text) => { token = t; shown.textContent = text; pick.textContent = T(t ? 'pjx.f.unpick' : 'pjx.f.pick'); tr.hidden = !t; d.yes.textContent = T(t ? 'pjx.create.trust' : 'pjx.create'); };
    const pick = pjxBtn('btn', T('pjx.f.pick'), async () => { d.err.textContent = ''; if (token) { put(null, T('pjx.f.folder.none')); return; } pick.disabled = true; const r = await pjxCall(window.maru.pjPick()); pick.disabled = false; pick.focus(); if (r.ok) put(r.token, r.display); else if (r.reason !== 'cancel') d.err.textContent = pjxErr(r); });
    line.append(pick, shown); f.append(el('span', 'lbl', T('pjx.f.folder')), line);
    const d = pjxDialog({ title: T('pjx.new'), sub: T('pjx.new.sub'), body: [n.l, s.l, f, tr], ok: T('pjx.create'), focus: n.i, save: async () => { const r = await pjxCall(window.maru.pjCreate({ name: n.i.value, desc: s.i.value, token })); if (!r.ok) return pjxErr(r); key = r.key; return ''; }, after: () => { pjxSync(); openPjx(key); } });
    if (!d) return; d.yes.disabled = true; n.i.addEventListener('input', () => { d.yes.disabled = !n.i.value.trim(); d.err.textContent = ''; });
  }
  function pjxRules() {
    const was = pjxData.rules; const key = pjxKey; const t = el('textarea', 'pjx-ta2'); t.value = was; t.placeholder = T('pjx.rules.ph'); t.setAttribute('aria-label', T('pjx.rules'));
    const d = pjxDialog({ title: T('pjx.rules'), sub: T('pjx.rules.sub'), body: [t], wide: true, ok: T('common.save'), focus: t, dirty: () => t.value !== was,
      save: async () => { const r = await pjxCall(window.maru.pjPatch(key, { rules: t.value })); return r.ok ? '' : pjxErr(r); }, after: () => { pjxToast(T('pjx.rules.saved')); pjxSync(); } });
    if (!d) return; const cnt = () => { const c = t.value.length; d.yes.disabled = t.value === was || c > Lib.PJ_RULES_MAX; d.cnt.textContent = c > Lib.PJ_RULES_MAX * 0.8 ? T('pjx.count', { n: c, max: Lib.PJ_RULES_MAX }) : ''; d.cnt.classList.toggle('over', c > Lib.PJ_RULES_MAX); }; t.addEventListener('input', cnt); cnt();
  }
  function pjxName() {
    const p = pjxData; const key = pjxKey; const n = pjxField(T('pjx.f.name'), p.name, 40); const s = pjxField(T('pjx.f.desc'), p.desc, Lib.PJ_DESC_MAX, T('pjx.f.desc.ph')); const same = () => n.i.value === p.name && s.i.value === p.desc;
    const d = pjxDialog({ title: T('pjx.m.name'), body: [n.l, s.l], ok: T('common.save'), focus: n.i, save: async () => { const r = await pjxCall(window.maru.pjPatch(key, { name: n.i.value, desc: s.i.value })); return r.ok ? '' : pjxErr(r); }, after: pjxSync });
    if (!d) return; const ok = () => { d.yes.disabled = same() || !n.i.value.trim(); }; n.i.addEventListener('input', ok); s.i.addEventListener('input', ok); ok();
  }
  async function pjxFolder() {
    if (pjxBusy || modalOpen()) return; const key = pjxKey; pjxBusy = true; const r = await pjxCall(window.maru.pjPick()); pjxBusy = false;
    if (!r.ok) { if (r.reason !== 'cancel') flashNote(pjxErr(r)); return; }
    const line = el('div', 'pjx-fr'); line.append(pjxIcon('folder'), el('span', '', r.display));
    pjxDialog({ title: T('pjx.folder.t'), sub: T('pjx.folder.sub'), body: [line, pjxTrust()], ok: T('pjx.folder.ok'), save: async () => { const q = await pjxCall(window.maru.pjPatch(key, { token: r.token })); return q.ok ? '' : pjxErr(q); }, after: pjxSync });
  }
  function pjxChats() { // 이 프로젝트의 대화와, 열려 있지만 프로젝트에 없는 대화. 체크를 바꾼 것만 옮긴다
    const key = pjxKey; const all = [...pjxData.chats.filter((c) => c.sid).map((c) => ({ ...c, on: true })), ...pjxData.others.map((c) => ({ ...c, on: false }))]; const box = el('div', 'pjx-put'); const cks = [];
    for (const c of all) { const l = el('label', 'pjx-ck'); const i = el('input'); i.type = 'checkbox'; i.checked = c.on; cks.push([i, c]); l.append(i, el('span', 'pjx-n', c.title), el('time', '', c.at ? pjxWhen(c.at) : '')); box.append(l); }
    if (!all.length) box.append(el('p', 'pjx-em', T('pjx.put.none')));
    const diff = () => cks.filter(([i, c]) => i.checked !== c.on);
    const d = pjxDialog({ title: T('pjx.m.chats'), sub: T('pjx.put.sub'), body: [box], wide: true, ok: T('common.save'), focus: cks.length ? cks[0][0] : null, save: async () => { for (const [i, c] of diff()) { const r = await pjxCall(window.maru.pjChat(c.sid, i.checked ? key : '')); if (!r.ok) return pjxErr(r); c.on = i.checked; } return ''; }, after: () => { pjxSync(); syncWs(); } });
    if (!d) return; const ok = () => { d.yes.disabled = !diff().length; }; box.addEventListener('change', ok); ok();
  }
  // ---- 메모리 창: 이름·한 줄·날짜 목록, 줄을 누르면 고치기·지우기 ----
  // @MX:ANCHOR [pjx-mem] 프로젝트의 메모리 창을 연다
  // @MX:SPEC docs/specs/projects.md
  async function pjxMem() {
    if (pjxBusy || modalOpen()) return; const key = pjxKey; pjxBusy = true; const first = await pjxCall(window.maru.pjMems(key)); pjxBusy = false;
    if (key !== pjxKey || modalOpen()) return;
    const back = $('dlg-pjx'); const box = $('pjx-dlg'); box.className = 'dialog pjx-dlg pjx-mem'; box.oninput = null; let busy = false; let view = null;
    const err = el('div', 'err'); err.setAttribute('role', 'alert'); const isOpen = () => !back.hidden && box.contains(err);
    const run = async (p) => { if (busy) return null; busy = true; box.setAttribute('aria-busy', 'true'); err.textContent = ''; const r = await pjxCall(p()); busy = false; box.removeAttribute('aria-busy'); if (!r.ok) err.textContent = pjxErr(r); return r.ok ? r : null; };
    const head = (left, title) => { const h = el('div', 'pjx-mh'); const t = el('h2', 'dlg-title serif', title); t.id = 'pjx-dt'; if (left) h.append(left); h.append(t, pjxIconBtn('x', T('common.close'), shut)); return h; };
    const shut = () => { if (busy || (view && !view.leave())) return; closeModal(back); document.body.append($('pjx-toast')); };
    const day = (ms) => T('pjx.mem.at', { d: new Date(ms).toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { month: lang === 'en' ? 'short' : 'long', day: 'numeric' }) });
    const undo = (slug) => async () => { const r = await pjxCall(window.maru.pjMemWrite(key, 'undo', slug, {})); if (!r.ok) { pjxToast(pjxErr(r)); return; } pjxToast(T('pjx.mem.undone')); if (isOpen() && !view) await list(); };
    // 「전체 메모리 사용」: 끄면 이 프로젝트의 메모리를 여기서만 쓴다(project-memory)
    const share = (on) => {
      const l = el('div', 'pjx-share'); const x = el('div', 'pjx-sx'); const n = el('span', 'pjx-n', T('pjx.mem.share')); n.id = 'pjx-sh'; const d = el('small', '', T('pjx.mem.share.d') + ' '); d.id = 'pjx-shd';
      const all = pjxBtn('pjx-link', T('pjx.mem.all'), () => { if (busy) return; closeModal(back); openMemory('list'); }); d.append(all); x.append(n, d);
      const sw = pjxBtn('sw', '', async () => {
        const r = await run(() => window.maru.pjMemShare(key, !on)); if (!r) return;
        pjxToast(T(on ? 'pjx.mem.share.off' : 'pjx.mem.share.on')); await list(); box.querySelector('.sw').focus();
      });
      sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(on)); sw.setAttribute('aria-labelledby', 'pjx-sh'); sw.setAttribute('aria-describedby', 'pjx-shd');
      l.append(x, sw); return l;
    };
    async function list(at, got) {
      const r = got || await run(() => window.maru.pjMems(key)); if (!r || !r.ok) { if (!got) return; err.textContent = pjxErr(got); }
      view = null; const rows = el('div', 'pjx-ms'); box.onkeydown = null;
      for (const m of (r && r.items) || []) { const b = pjxBtn('pjx-mr', '', () => edit(m.slug)); b.dataset.k = m.slug; b.append(el('span', 'pjx-n', m.title), el('small', '', m.desc), el('time', '', day(m.at))); rows.append(b); }
      if (r.ok && !r.items.length) rows.append(el('p', 'pjx-em', T('pjx.mem.none')));
      box.replaceChildren(head(null, T('pjx.mem')), rows, ...(r.ok ? [share(r.share !== false)] : []), err);
      if (!back.hidden) { const f = [...rows.querySelectorAll('.pjx-mr')].find((b) => b.dataset.k === at) || rows.querySelector('.pjx-mr') || box.querySelector('.pjx-ib'); f.focus(); }
    }
    async function edit(slug) {
      const m = await run(() => window.maru.pjMem(key, slug)); if (!m) return;
      const s = pjxField(T('pjx.mem.line'), m.desc, Lib.PJ_MEM_DESC_MAX); const t = el('textarea', 'pjx-ta2'); t.value = m.body; t.maxLength = Lib.PJ_MEM_BODY_MAX; t.setAttribute('aria-label', T('pjx.mem.body'));
      const same = () => t.value === m.body && s.i.value === m.desc; let sure = false;
      const leave = () => { if (same() || sure) return true; sure = true; err.textContent = T('pjx.mem.leave'); return false; };
      const bk = pjxIconBtn('back', T('pjx.back'), () => { if (!busy && leave()) { err.textContent = ''; list(slug); } });
      const act = async (mode, done) => { const r = await run(() => window.maru.pjMemWrite(key, mode, slug, { hash: m.hash, desc: s.i.value, body: t.value })); if (!r) { ok(); return; } pjxToast(T(done), undo(slug)); await list(slug); };
      const save = pjxBtn('btn primary', T('common.save'), () => act('set', 'pjx.mem.saved')); const del = pjxBtn('btn ghost', T('pjx.mem.del'), () => act('drop', 'pjx.mem.deleted'));
      const ok = () => { save.disabled = same() || !t.value.trim() || !s.i.value.trim(); }; const typed = () => { sure = false; err.textContent = ''; ok(); };
      t.addEventListener('input', typed); s.i.addEventListener('input', typed);
      box.onkeydown = (e) => { if (e.key === 'Enter' && Lib.isModEvent(e, PLATFORM) && !e.isComposing && e.keyCode !== 229 && !save.disabled) { e.preventDefault(); save.click(); } };
      view = { leave }; const ft = el('div', 'dlg-foot-row'); ft.append(del, save); err.textContent = ''; box.replaceChildren(head(bk, m.title), s.l, t, err, ft); ok(); t.focus(); t.setSelectionRange(0, 0); t.scrollTop = 0;
    }
    await list(null, first); openModal(back, box.querySelector('.pjx-mr') || box.querySelector('.pjx-ib'), { closable: () => !busy, close: shut });
  }

  $('pjx-new').addEventListener('click', pjxCreate);
  $('pjx-back').addEventListener('click', () => closeDetail(true));
  $('pjx-crumb').addEventListener('click', () => { if ($('pjx-crumb').dataset.k) openPjx($('pjx-crumb').dataset.k); });
  $('pjx-min').addEventListener('click', () => {
    if (!pjxItems.length) { pjxCreate(); return; }
    pjxMenuOpen($('pjx-min'), T('pjx.title'), [...pjxPins().map((p) => [p.name, () => openPjx(p.key), 'folder']), [T('pjx.all'), openPjxAll], [T('pjx.new'), pjxCreate, 'plus']], false);
  });
  window.maru.onPjChanged(() => pjxSync());
  function pjxLang() { pjxRailSig = ''; pjxSig = ''; pjxRail(); if (!pjxOn()) return; if (pjxKey) { if (pjxData) { pjxKeepDraft(); $('pjx').replaceChildren(); pjxDraw(); } } else { $('pjx').replaceChildren(); pjxAllDraw(); } }
