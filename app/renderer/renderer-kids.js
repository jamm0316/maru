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

  // 지금 보는 작업 공간이 하위 세션인가(세션 간 글이 「마루의 지시」인지 「하위 세션 보고」인지 가른다, child R23)
  function readCurIsKid() { const cur = [...wsList, ...doneList].find((x) => x && x.id === readCurId); return !!(cur && cur.parentId); }

  // ---- 하위 세션 질문 카드: 마루 작업 공간의 하위 세션이 남긴 선택지를 대화 맨 아래(마루의 질문 카드 자리)에 펼친 카드로. 누르면 확인 없이 그 세션에만 보낸다(main 이 보고를 다시 읽어 글을 정한다, child R21) ----
  let kidAskList = []; let kidAskSeq = 0; let kidAskSig = '';
  const kidAskSent = new Map(); // 보고 이름 -> { label, until }: 보낸 뒤 5초 「답함」 줄
  const KID_ASK_SHOW = 5;
  const kidAskBusy = new Set(); // 보내는 중인 보고 이름: 다시 그려도 단추를 꺼 둔다
  // 작업 공간을 옮기면(readReset) 이전 공간의 카드를 바로 치우고 새 공간 것을 묻는다(다음 3초를 기다리면 잘못 누를 수 있다)
  function kidAskClear() { kidAskSeq++; kidAskList = []; kidAskSent.clear(); kidAskBusy.clear(); kidAskSig = ''; const box = $('read-kidq'); box.replaceChildren(); box.hidden = true; setTimeout(kidAskPoll, 0); }
  function kidAskRender() {
    const box = $('read-kidq'); const now = Date.now();
    for (const [k, v] of kidAskSent) if (v.until < now) kidAskSent.delete(k);
    const items = kidAskList.filter((x) => !kidAskSent.has(x.id)); const sent = [...kidAskSent.values()];
    const sig = JSON.stringify([items.map((x) => x.id), sent.map((x) => x.label), T('read.kidq.title')]);
    if (sig === kidAskSig) return;
    const near = !readEl.hidden && readNearBottom(); // 맨 아래를 보고 있었으면 새 카드가 보이게 내린다
    kidAskSig = sig; box.replaceChildren(); box.hidden = !items.length && !sent.length;
    for (const s of sent) { const d = el('div', 'read-kidq-done', s.label); d.setAttribute('role', 'status'); box.append(d); }
    for (const it of items.slice(0, KID_ASK_SHOW)) {
      const c = el('div', 'read-kidq-card'); const head = el('div', 'read-kidq-head');
      const dot = el('span', 'read-appr-dot'); dot.setAttribute('aria-hidden', 'true');
      const open = el('button', 'read-kidq-open', T('read.kidq.open')); open.type = 'button';
      open.addEventListener('click', () => { if (!modalOpen()) window.maru.activateWorkspace(it.ws); });
      head.append(dot, el('span', 'read-kidq-title', T('read.kidq.title')), el('span', 'read-kidq-who', it.title), open); c.append(head);
      const body = el('div', 'read-kidq-body');
      if (it.q) body.append(el('p', 'read-kidq-q', it.q));
      const row = el('div', 'read-kidq-opts');
      it.opts.forEach((o, i) => { const b = el('button', 'read-kidq-opt', o); b.type = 'button'; b.disabled = kidAskBusy.has(it.id); b.addEventListener('click', () => kidAskSend(it, i, row)); row.append(b); });
      body.append(row); c.append(body); box.append(c);
    }
    if (items.length > KID_ASK_SHOW) box.append(el('div', 'read-kidq-more', T('read.kidq.more', { n: items.length - KID_ASK_SHOW })));
    if (near && !box.hidden) readBody.scrollTop = readBody.scrollHeight;
  }
  async function kidAskSend(it, i, row) {
    if (modalOpen()) return;
    kidAskBusy.add(it.id); for (const b of row.querySelectorAll('button')) b.disabled = true; // 두 번 누르지 못하게 바로 끈다(main 도 같은 질문에 한 번만 보낸다)
    let r = null; try { r = await window.maru.kidAnswer(readCurId, it.id, i); } catch (x) { r = null; }
    kidAskSent.set(it.id, { label: r && r.ok ? T('read.kidq.sent', { title: it.title, text: String(r.text || '') }) : T(r && r.reason === 'gone' ? 'read.kidq.gone' : 'read.kidq.fail', { title: it.title }), until: Date.now() + 5000 });
    kidAskBusy.delete(it.id); kidAskList = kidAskList.filter((x) => x.id !== it.id); kidAskSig = ''; kidAskRender();
    setTimeout(() => { kidAskSig = ''; kidAskRender(); }, 5100);
  }
  async function kidAskPoll() {
    const id = readCurId; const my = ++kidAskSeq;
    const has = !!id && !readEl.hidden && wsList.some((x) => x && x.parentId === id);
    let list = [];
    if (has) { try { const r = await window.maru.kidAsks(id); list = r && r.ok && Array.isArray(r.list) ? r.list : []; } catch (x) { list = []; } }
    if (my !== kidAskSeq || id !== readCurId) return;
    if (id !== kidAskPoll.last) { kidAskSent.clear(); kidAskPoll.last = id; } // 다른 작업 공간으로 옮기면 「답함」 줄을 지운다
    kidAskList = list; kidAskRender();
  }
  setInterval(kidAskPoll, 3000);
