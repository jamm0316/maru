'use strict';
// @MX:NOTE 렌더러 하위 세션 알림: 읽기 화면의 「하위 세션 보고」 줄(reading-view R55)과 입력창 위 「하위 세션 질문」 띠(child-sessions R21). renderer-read.js 다음에 실린다
// @MX:SPEC docs/specs/child-sessions.md
  // ---- 하위 세션 보고 줄: Claude Code 의 [Cross-session idle notice] 사용자 기록을 말풍선 대신 한 줄로. 누르면 원문을 펼친다(하네스 글이라 지시로 읽지 않는다) ----
  function kidNoteEl(it, pre) { // pre: 이미 뽑은 보고(총괄에 세션 간 글로 들어온 보고, child R23)
    const n = pre || Lib.talkIdleNote(typeof it.text === 'string' ? it.text : '');
    const w = el('div', 'read-note-wrap is-kid'); const key = String(it.at) + ':' + readHash(String(it.text || ''));
    const row = el('button', 'read-note-h can'); row.type = 'button';
    row.append(el('span', 'read-note-l', n && n.name ? T('read.kid.note.named', { name: n.name }) : T('read.kid.note')));
    if (n && n.at) row.append(el('span', 'read-note-s read-kid-at', n.at));
    if (n && n.head) row.append(el('span', 'read-note-s', n.head));
    const top = el('div', 'read-kid-top'); top.append(row);
    // 이 마루의 하위 세션 가운데 제목이 이름과 정확히 같은 것이 하나뿐이면 그 세션으로 가는 단추를 둔다
    const same = n && n.name ? wsList.filter((x) => x && x.parentId === readCurId && x.title === n.name) : [];
    if (same.length === 1) {
      const go = el('button', 'read-kid-go', T('read.kid.go')); go.type = 'button';
      go.addEventListener('click', () => { if (!modalOpen()) window.maru.activateWorkspace(same[0].id); });
      top.append(go);
    }
    w.append(top);
    const body = el('div', 'read-note-b');
    const fill = () => {
      body.replaceChildren(); row.setAttribute('aria-expanded', String(readNoteOpen.has(key)));
      if (!readNoteOpen.has(key) || !n) { body.hidden = true; return; }
      const m = Lib.mdParse(n.body); const ctx = { last: false, key: readCurId + ':k' + key, sess: readCurId, ans: String(it.at), mmKeys: [] };
      for (const b of Array.isArray(m.blocks) ? m.blocks : []) { try { readBlock(body, b, ctx); } catch (x) { /* 이 블록만 건너뛴다 */ } }
      body.hidden = false;
    };
    row.addEventListener('click', () => { if (modalOpen()) return; if (readNoteOpen.has(key)) readNoteOpen.delete(key); else readNoteOpen.add(key); fill(); });
    fill(); w.append(body); return w;
  }

  // ---- 답 위의 하위 세션 라벨(child R41): 총괄의 답이 어느 하위 세션 건인지. 누르면 그 세션을 연다. 지난 답의 노드는 다시 쓰므로(sig) 칸만 따로 갱신한다 ----
  let readKidLabs = new Map(); let readKidSig = ''; const readKidOpen = new Set(); // 답 시각 -> [{ id, title, done }] / 펼친 답
  function readKidSet(v) { // 1초 poll 의 답(talk:get 의 kids)
    const a = Array.isArray(v) ? v.filter((x) => x && Number.isFinite(x.at) && Array.isArray(x.list)) : []; const sig = JSON.stringify(a);
    if (sig === readKidSig) return;
    readKidSig = sig; readKidLabs = new Map(a.map((x) => [String(x.at), x.list]));
    readFollow(() => { for (const s of readList.querySelectorAll('.read-kl-slot')) readKidFill(s); });
  }
  function readKidSlot(at) { const s = el('div', 'read-kl-slot'); s.dataset.at = String(at); readKidFill(s); return s; }
  function readKidFill(slot, focus) {
    const list = readKidLabs.get(slot.dataset.at) || []; const key = readCurId + ':' + slot.dataset.at; const open = list.length > 1 && readKidOpen.has(key);
    const sig = JSON.stringify([list, open, lang]); if (slot.dataset.sig === sig) return;
    slot.dataset.sig = sig; slot.replaceChildren(); if (!list.length) return;
    const box = el('div', 'read-kl'); const row = (...n) => { const r = el('div', 'read-kl-row'); r.append(...n); box.append(r); };
    const go = (k) => {
      const b = el('button', 'read-kl-go'); b.type = 'button'; b.append(el('span', 'read-kl-t', k.title)); if (k.done) b.append(el('span', 'read-kl-done', '· ' + T('read.kl.done')));
      b.title = k.title; b.setAttribute('aria-label', T(k.done ? 'read.kl.reopen' : 'read.kl.open', { title: k.title }));
      b.addEventListener('click', () => { if (!modalOpen()) window.maru.activateWorkspace(k.id); });
      return b;
    };
    const more = (label, aria) => {
      const b = el('button', 'read-kl-more', label); b.type = 'button'; b.setAttribute('aria-expanded', String(open)); b.setAttribute('aria-label', aria);
      b.addEventListener('click', () => { if (open) readKidOpen.delete(key); else readKidOpen.add(key); readKidFill(slot, true); });
      return b;
    };
    if (open) { for (const k of list) row(go(k)); row(more(T('read.kl.fold'), T('read.kl.foldaria'))); }
    else if (list.length > 1) row(go(list[0]), more(T('read.kl.more', { n: list.length - 1 }), T('read.kl.morearia', { n: list.length - 1 })));
    else row(go(list[0]));
    slot.append(box); if (focus) { const m = slot.querySelector('.read-kl-more'); if (m) m.focus(); }
  }

  // 지금 보는 작업 공간이 하위 세션인가(세션 간 글이 「마루의 지시」인지 「하위 세션 보고」인지 가른다, child R23)
  function readCurIsKid() { const cur = [...wsList, ...doneList].find((x) => x && x.id === readCurId); return !!(cur && cur.parentId); }

  // ---- 하위 세션 질문 카드: 마루 작업 공간의 하위 세션이 남긴 선택지를, 물은 시각의 자리에 대화의 한 항목으로 둔다(대화가 이어지면 위로 올라간다, 사용자 결정 2026-12-28). 누르면 확인 없이 그 세션에만 보낸다(main 이 보고를 다시 읽어 글을 정한다, child R21) ----
  let kidAskList = []; let kidAskLog = []; let kidAskSeq = 0; let kidAskSig = '';
  const kidAskEls = new Map(); // 항목 id -> { sig, n }: 다시 그려도 같은 노드를 쓴다(보내는 중 표시·이유 줄·글 칸의 포커스를 지킨다)
  const kidAskSent = new Map(); // 항목 id -> { label, until, at }: 보내지 못했거나 지나간 질문을 5초 알리는 줄(카드가 있던 자리)
  const kidAskBusy = new Set(); // 보내는 중인 항목 id: 다시 그려도 단추를 꺼 둔다
  // 작업 공간을 옮기면(readReset) 이전 공간의 카드를 바로 치우고 새 공간 것을 묻는다(다음 3초를 기다리면 잘못 누를 수 있다). 목록의 노드는 readReset 이 이미 비웠다
  function kidAskClear() { kidAskSeq++; kidAskList = []; kidAskLog = []; kidAskSent.clear(); kidAskBusy.clear(); kidAskEls.clear(); kidAskSig = ''; readKidLabs = new Map(); readKidSig = ''; kidJumpSync(); setTimeout(kidAskPoll, 0); }
  // 목록이 바뀌었을 때만 대화를 다시 그린다. 자리와 스크롤(맨 아래를 보고 있었으면 따라 내려감)은 readRender 가 정한다
  function kidAskRender(force) {
    const now = Date.now(); const ds = force === true ? null : document.getSelection();
    for (const [k, v] of kidAskSent) if (v.until < now) kidAskSent.delete(k);
    const sig = JSON.stringify([kidAskList.filter((x) => !kidAskSent.has(x.id)).map((x) => x.id), [...kidAskSent.values()].map((x) => x.label), kidAskLog.map((x) => x.id + x.how), T('read.kidq.title')]);
    if (sig === kidAskSig) return;
    if (ds && !ds.isCollapsed && readList.contains(ds.anchorNode)) return; // 대화 글을 골라 둔 동안은 다시 그리지 않는다(선택이 풀린다). 다음 3초에 다시 본다
    kidAskSig = sig; if (!readLoaded) return; // 대화를 아직 받지 못했다: 받으면 readRender 가 함께 그린다
    const hold = readSurfHold; readRender(); if (hold) { readSurfHold = true; readSurfRefresh(); } // 새 기록이 온 것이 아니다: 보내기 뒤에 끈 화면 블록 단추는 그대로 꺼 둔다
  }
  // readRender 가 부른다: 지금 보일 질문 카드와 닫힌 질문의 기록 줄을 물은 차례로 [{ at(초), n }]
  function kidAskNodes() {
    const items = kidAskList.filter((x) => !kidAskSent.has(x.id)); const out = [];
    for (const k of [...kidAskEls.keys()]) if (!items.some((x) => x.id === k)) kidAskEls.delete(k);
    for (const it of items) {
      const sig = JSON.stringify([it.title, T('read.kidq.title')]); let c = kidAskEls.get(it.id);
      if (!c || (c.sig !== sig && !kidAskBusy.has(it.id))) { c = { sig, n: it.kind === 'form' ? kidFormCard(it) : kidAskCard(it) }; kidAskEls.set(it.id, c); }
      out.push({ at: Lib.kidAskAt(it.at), n: c.n });
    }
    for (const s of kidAskSent.values()) { const d = el('div', 'read-kidq-done', s.label); d.setAttribute('role', 'status'); out.push({ at: Lib.kidAskAt(s.at), n: d }); }
    for (const x of kidLogShown()) if (!items.some((y) => y.id === x.id)) out.push({ at: Lib.kidAskAt(x.at), n: kidLogEl(x) });
    return out.sort((a, b) => (a.at === b.at ? 0 : a.at - b.at));
  }
  function kidLogShown() { const first = readItems.find((x) => x && Number.isFinite(x.at)); return kidAskLog.filter((x) => !first || x.at / 1000 >= first.at); } // 불러온 대화보다 앞선 기록 줄은 그리지 않는다(맨 위에 몰린다)
  // 지금 카드나 기록 줄로 보이는 보고 선택지들: 마루의 답이 같은 질문을 다시 물으면 readSurface 가 그 선택지를 그리지 않는다(R21d)
  function kidAskDups() { return [...kidAskList.filter((x) => !x.kind && !kidAskSent.has(x.id)), ...kidLogShown().filter((x) => !String(x.id).startsWith('form:'))]; }
  function kidLogEl(x) { // 닫힌 질문의 기록 한 줄(R21c): 까닭 · 제목 · 질문, 답이 있으면 아래에 답
    const d = el('div', 'read-asked'); d.setAttribute('role', 'group'); d.setAttribute('aria-label', T('read.kidq.aria') + ': ' + x.title);
    d.append(el('div', 'read-asked-h', [T('read.kidq.log.' + x.how), x.title, x.q].filter(Boolean).join(' · ')));
    if (x.a) d.append(el('div', 'read-asked-a', x.a));
    return d;
  }
  // 답하지 않은 질문이 있는 동안 입력창 위에 「답 기다리는 질문 N개」 단추를 계속 보인다(카드가 화면에 보여도, 사용자 결정 2026-12-28). 화살표는 누르면 갈 쪽이다(R21c)
  const kidJumpEl = $('read-kidq-jump'); const kidJumpT = $('read-kidq-jump-t'); let kidJumpHit = 0;
  function kidJumpTo() { // 누르면 갈 카드: 위로 가려진 것 가운데 가장 가까운 것, 없으면 아래로 가려진 것, 모두 보이면 맨 아래 것
    const b = readBody.getBoundingClientRect(); const cs = [...kidAskEls.values()].map((c) => c.n).filter((n) => n.isConnected).map((n) => ({ n, r: n.getBoundingClientRect() })).sort((x, y) => x.r.top - y.r.top);
    const up = cs.filter((c) => c.r.bottom <= b.top + 32).pop(); const down = cs.find((c) => c.r.top >= b.bottom - 32); const t = up || down || cs[cs.length - 1];
    return { count: cs.length, n: t ? t.n : null, arrow: up ? ' ↑' : down ? ' ↓' : '' };
  }
  function kidJumpSync() {
    const to = readEl.hidden || !kidAskEls.size ? { count: 0 } : kidJumpTo(); const n = to.count;
    const t = n ? T('read.kidq.jump', { n }) + to.arrow : ''; if (t && kidJumpT.textContent !== t) kidJumpT.textContent = t;
    if (kidJumpEl.hidden === !n) return;
    const end = !!n && readBody.scrollHeight - readBody.scrollTop - readBody.clientHeight <= 2; kidJumpEl.hidden = !n; if (end) readBody.scrollTop = readBody.scrollHeight; // 단추만큼 대화 칸이 줄어도 맨 아래를 보고 있었으면 그대로 맨 아래
  }
  kidJumpEl.addEventListener('click', () => {
    if (modalOpen()) return;
    const c = kidJumpTo().n; if (!c) return;
    readTail = false; readTailAt = null; readSentUntil = 0; // 끝 따라가기를 풀지 않으면 바로 맨 아래로 돌아간다
    readBody.scrollTop += c.getBoundingClientRect().top - readBody.getBoundingClientRect().top - 24;
    try { c.focus({ preventScroll: true }); } catch (x) { /* 무시 */ }
    for (const x of kidAskEls.values()) x.n.classList.toggle('is-hit', x.n === c); clearTimeout(kidJumpHit); kidJumpHit = setTimeout(() => c.classList.remove('is-hit'), 1200); // 이미 보이던 카드여도 어느 것인지 알린다
  });
  readBody.addEventListener('scroll', kidJumpSync, { passive: true });
  { const ro = new ResizeObserver(kidJumpSync); ro.observe(readBody); ro.observe(readList); }
  function kidAskShell(it, cls) { // 카드 겉과 머리(답 기다림 · 제목 · 세션 열기)
    const c = el('div', cls); c.tabIndex = -1; c.setAttribute('role', 'group'); c.setAttribute('aria-label', T('read.kidq.aria') + ': ' + it.title); const head = el('div', 'read-kidq-head');
    const dot = el('span', 'read-appr-dot'); dot.setAttribute('aria-hidden', 'true');
    const open = el('button', 'read-kidq-open', T('read.kidq.open')); open.type = 'button';
    open.addEventListener('click', () => { if (!modalOpen()) window.maru.activateWorkspace(it.ws); });
    head.append(dot, el('span', 'read-kidq-title', T('read.kidq.title')), el('span', 'read-kidq-who', it.title), open); c.append(head);
    return c;
  }
  function kidAskCard(it) {
    const c = kidAskShell(it, 'read-kidq-card'); const body = el('div', 'read-kidq-body'); const row = el('div', 'read-kidq-opts');
    if (it.kind === 'start') { // 시작 질문에서 멈춘 하위 세션(child R34a): 그 세션을 열면 답할 카드가 있다
      const go = el('button', 'read-kidq-opt', T('read.kidq.start.open')); go.type = 'button';
      go.addEventListener('click', () => { if (!modalOpen()) window.maru.activateWorkspace(it.ws); });
      row.append(go); body.append(el('p', 'read-kidq-q', T('read.kidq.start')), row); c.append(body); return c;
    }
    if (it.q) body.append(el('p', 'read-kidq-q', it.q));
    it.opts.forEach((o, i) => { const b = el('button', 'read-kidq-opt'); b.append(readOptText(o, Lib.surfOptNote(it.notes, i))); b.type = 'button'; b.disabled = kidAskBusy.has(it.id); b.addEventListener('click', () => kidAskSend(it, i, row)); row.append(b); });
    body.append(row); c.append(body); return c;
  }
  // 답했거나 닫았다: 카드 자리에 기록 줄을 남긴다. 줄은 main 이 돌려준 것이고, 그사이 나간 물음의 옛 답은 버린다
  function kidAskLogged(it, log) {
    kidAskSeq++; kidAskLog = Array.isArray(log) ? log : kidAskLog; kidAskList = kidAskList.filter((x) => x.id !== it.id); kidAskSig = ''; kidAskRender(true);
  }
  // 보내지 못했거나 지나간 질문: 카드 자리에 까닭을 5초 둔다
  function kidAskClose(it, label) {
    kidAskSent.set(it.id, { label, until: Date.now() + 5000, at: it.at }); kidAskList = kidAskList.filter((x) => x.id !== it.id); kidAskSig = ''; kidAskRender(true);
    setTimeout(kidAskRender, 5100);
  }
  // ---- 하위 세션이 질문 도구로 기다리는 질문 카드(child R21a): 마루 화면에서 골라 「답 보내기」. 값은 main 이 하위 세션의 요청에서 번호로 만든다(ask-hook R2). 터미널·더 대화하기는 「세션 열기」로 하위 세션에서 한다 ----
  const kidFormSel = new Map(); // 질문 id -> 골라 둔 것(다시 그려도 지킨다)
  const kidFormDone = (a, sel) => a.questions.every((q, i) => Lib.askSelState(sel[i]) === 'ok');
  function kidFormCard(it) {
    const a = it.ask; const c = kidAskShell(it, 'read-kidq-card is-form');
    let sel = kidFormSel.get(a.id);
    if (!sel || sel.length !== a.questions.length) { sel = a.questions.map(() => ({ labels: [], other: '', otherOn: false })); kidFormSel.set(a.id, sel); while (kidFormSel.size > 8) kidFormSel.delete(kidFormSel.keys().next().value); } // 기본으로 골라진 것은 없다
    const body = el('div', 'read-ask-body'); const refs = [];
    const foot = el('div', 'read-ask-foot'); const note = el('p', 'read-ask-note', T('read.kidq.form.foot')); const acts = el('div', 'read-ask-acts');
    const send = el('button', 'btn read-ask-send', T('read.ask.send')); send.type = 'button';
    const skip = el('button', 'btn read-ask-chat', T('read.kidq.form.skip')); skip.type = 'button'; skip.title = T('read.kidq.form.skip.tip'); // 답하지 않고 질문을 닫아 기다리던 이어 지시가 먼저 들어가게 한다
    acts.append(skip, send); foot.append(note, acts);
    const err = el('p', 'read-ask-err'); err.setAttribute('role', 'alert'); err.hidden = true;
    const paint = () => {
      a.questions.forEach((q, qi) => { const s = sel[qi]; const r = refs[qi]; r.opts.forEach((b, oi) => { const on = s.labels.includes(oi); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); r.row.classList.toggle('on', s.otherOn === true); r.ob.setAttribute('aria-checked', String(s.otherOn === true)); });
      send.disabled = kidAskBusy.has(it.id) || !kidFormDone(a, sel); skip.disabled = kidAskBusy.has(it.id);
      const nt = T(a.questions.some((q, i) => Lib.askSelState(sel[i]) === 'needtext') ? 'read.ask.needtext' : 'read.kidq.form.foot'); if (note.textContent !== nt) note.textContent = nt;
    };
    const pick = (qi, kind, oi) => { if (modalOpen() || kidAskBusy.has(it.id)) return; Object.assign(sel[qi], Lib.askPickStep(sel[qi], a.questions[qi].multi === true, kind, oi)); err.hidden = true; paint(); };
    a.questions.forEach((q, qi) => {
      const qb = el('div', 'read-ask-q'); const qh = el('div', 'read-ask-qh');
      qh.append(el('span', 'read-ask-qt', String(q.question)), el('span', 'read-ask-kind', T(q.multi ? 'read.ask.multi' : 'read.ask.single')));
      const list = el('div', 'read-ask-opts'); list.setAttribute('role', q.multi ? 'group' : 'radiogroup'); list.setAttribute('aria-label', String(q.question));
      const role = q.multi ? 'checkbox' : 'radio'; const r = { opts: [], row: null, ob: null };
      (Array.isArray(q.options) ? q.options : []).forEach((op, oi) => {
        const b = el('button', 'read-ask-opt'); b.type = 'button'; b.setAttribute('role', role); b.setAttribute('aria-checked', 'false');
        const ic = el('span', 'read-ask-ic' + (q.multi ? ' sq' : '')); ic.setAttribute('aria-hidden', 'true');
        const ot = el('span', 'read-ask-ot'); ot.append(el('span', 'read-ask-ol', String(op.label)));
        if (typeof op.description === 'string' && op.description !== '') ot.append(el('span', 'read-ask-od', op.description));
        b.append(ic, ot); b.addEventListener('click', () => pick(qi, 'opt', oi)); list.append(b); r.opts.push(b);
      });
      const row = el('div', 'read-ask-oth'); const ob = el('button', 'read-ask-ob'); ob.type = 'button'; ob.setAttribute('role', role); ob.setAttribute('aria-checked', 'false');
      const oic = el('span', 'read-ask-ic' + (q.multi ? ' sq' : '')); oic.setAttribute('aria-hidden', 'true'); ob.append(oic, el('span', 'read-ask-ol', T('read.ask.other')));
      const inp = el('input', 'read-ask-in'); inp.type = 'text'; inp.maxLength = 2000; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', T('read.ask.other.aria') + ': ' + String(q.question));
      inp.value = sel[qi].other;
      ob.addEventListener('click', () => { pick(qi, 'other', 0); if (sel[qi].otherOn) { try { inp.focus(); } catch (x) { /* 무시 */ } } });
      inp.addEventListener('input', () => { sel[qi].other = inp.value; pick(qi, 'text', 0); });
      row.append(ob, inp); list.append(row); r.row = row; r.ob = ob;
      qb.append(qh, list); body.append(qb); refs.push(r);
    });
    send.addEventListener('click', () => kidFormSend(it, sel, send, err, 'answer', skip)); skip.addEventListener('click', () => kidFormSend(it, sel, send, err, 'chat', skip));
    c.append(body, foot, err); paint(); return c;
  }
  async function kidFormSend(it, sel, send, err, action, skip) {
    const a = it.ask; if (modalOpen() || kidAskBusy.has(it.id) || (action === 'answer' && !kidFormDone(a, sel))) return;
    const home = readCurId; kidAskBusy.add(it.id); send.disabled = true; skip.disabled = true; if (action === 'answer') send.textContent = T('read.ask.sending'); // 두 번 보내지 않는다(main 도 같은 질문에 한 번만 쓴다)
    const picks = a.questions.map((q, qi) => { const s = sel[qi]; return { q: qi, labels: [...s.labels].sort((x, y) => x - y), other: s.otherOn ? s.other.trim() : '' }; });
    let r = null; try { r = await window.maru.kidFormAnswer(readCurId, it.ws, { askId: a.id, action, picks: action === 'answer' ? picks : [] }); } catch (x) { r = null; }
    if (home !== readCurId) return; // 그사이 다른 작업 공간으로 옮겼다: 이 화면에는 그리지 않는다
    kidAskBusy.delete(it.id);
    if (r && r.ok === true) {
      kidFormSel.delete(a.id);
      kidAskLogged(it, r.log);
      return;
    }
    const why = r && typeof r.reason === 'string' ? r.reason : 'invalid';
    if (why === 'stale' || why === 'expired') { kidFormSel.delete(a.id); kidAskClose(it, T('read.kidq.gone', { title: it.title })); return; }
    send.textContent = T('read.ask.send'); send.disabled = !kidFormDone(a, sel); skip.disabled = false;
    if (why === 'inactive') return; // 마루 화면을 떠났다: 돌아와서 다시 누르면 된다
    err.textContent = T(['busy-ui', 'save', 'incomplete', 'conflict', 'badtext', 'toolong'].includes(why) ? 'read.ask.err.' + why : 'read.kidq.fail', { title: it.title }); err.hidden = false;
  }
  async function kidAskSend(it, i, row) {
    if (modalOpen()) return;
    const home = readCurId; kidAskBusy.add(it.id); for (const b of row.querySelectorAll('button')) b.disabled = true; // 두 번 누르지 못하게 바로 끈다(main 도 같은 질문에 한 번만 보낸다)
    let r = null; try { r = await window.maru.kidAnswer(readCurId, it.id, i); } catch (x) { r = null; }
    if (home !== readCurId) return;
    kidAskBusy.delete(it.id); if (r && r.ok) { kidAskLogged(it, r.log); return; }
    kidAskClose(it, T(r && r.reason === 'gone' ? 'read.kidq.gone' : 'read.kidq.fail', { title: it.title }));
  }
  async function kidAskPoll() {
    const id = readCurId; const my = ++kidAskSeq;
    const has = !!id && !readEl.hidden && !readCurIsKid(); // 하위 세션이 모두 끝났어도 기록 줄은 남는다
    let list = []; let log = [];
    if (has) { try { const r = await window.maru.kidAsks(id); list = r && r.ok && Array.isArray(r.list) ? r.list : []; log = r && r.ok && Array.isArray(r.log) ? r.log : []; } catch (x) { list = []; } }
    if (my !== kidAskSeq || id !== readCurId) return;
    if (id !== kidAskPoll.last) { kidAskSent.clear(); kidAskPoll.last = id; } // 다른 작업 공간으로 옮기면 알림 줄을 지운다
    kidAskList = list; kidAskLog = log; kidAskRender(); kidJumpSync();
  }
  setInterval(kidAskPoll, 3000);
