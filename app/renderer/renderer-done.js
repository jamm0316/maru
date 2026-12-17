'use strict';
// @MX:NOTE 렌더러 완료 묶음: 띠 아래 「완료」(완료한 하위 세션), 읽기 화면 머리의 「완료」 단추, 되돌리기 알림, 알림의 「마루가 적은 결정」 줄, 알림과 승인함의 「다가오는 알림」(미리 알림 앱, renderer-side.js 다음에 실린다)
// @MX:SPEC docs/specs/child-sessions.md
  // ---- 완료 묶음(띠 아래): 완료한 하위 세션을 프로젝트(없으면 폴더)별로. 접기 상태는 화면에만(기본: 섹션 접힘, 펼치면 가장 최근 묶음만 펼침) ----
  let wsDoneOpen = false; const wsDoneGrpOpen = new Map(); const wsDoneShow = new Map(); let wsDoneKey = null;
  function renderDone() {
    const box = $('ws-done'); if (!box) return;
    const groups = Lib.doneGroups(doneList);
    const key = JSON.stringify([doneList.map((w) => [w.id, w.title, w.doneAt, w.project, w.path, w.breed, w.doneNote]), wsDoneOpen, [...wsDoneGrpOpen], [...wsDoneShow], lang, new Date().getDate()]);
    if (key === wsDoneKey) return; wsDoneKey = key;
    box.replaceChildren();
    if (!groups.length) { box.hidden = true; return; }
    box.hidden = false;
    const head = el('button', 'done-sec-h'); head.type = 'button'; head.setAttribute('aria-expanded', String(wsDoneOpen)); head.setAttribute('aria-label', T('ws.done.head.aria', { n: doneList.length }));
    head.append(el('span', 'done-chev', '▸'), el('span', 'done-gl', T('ws.done.head')), el('span', 'done-n', String(doneList.length)));
    head.addEventListener('click', () => { wsDoneOpen = !wsDoneOpen; renderDone(); });
    box.append(head);
    if (!wsDoneOpen) return;
    groups.forEach((g, gi) => {
      const open = wsDoneGrpOpen.has(g.key) ? wsDoneGrpOpen.get(g.key) : gi === 0;
      const gh = el('button', 'done-grp-h'); gh.type = 'button'; gh.setAttribute('aria-expanded', String(open));
      gh.append(el('span', 'done-chev', '▸'), el('span', 'done-gl', g.kind === 'other' ? T('ws.done.other') : g.label), el('span', 'done-n', String(g.items.length))); // 프로젝트 키·폴더 이름은 외부 글: textContent 로만
      gh.addEventListener('click', () => { wsDoneGrpOpen.set(g.key, !open); renderDone(); });
      box.append(gh);
      if (!open) return;
      const n = wsDoneShow.get(g.key) || Lib.DONE_GROUP_SHOW;
      for (const w of g.items.slice(0, n)) box.append(doneRowEl(w));
      if (g.items.length > n) { const mb = el('button', 'done-more', T('ws.done.more', { n: g.items.length - n })); mb.type = 'button'; mb.addEventListener('click', () => { wsDoneShow.set(g.key, n + 10); renderDone(); }); box.append(mb); }
    });
  }
  function doneRowEl(w) {
    const b = el('button', 'done-row'); b.type = 'button'; b.dataset.id = w.id;
    const tl = Lib.wsTimeLabel(Number.isFinite(w.doneAt) ? w.doneAt / 1000 : NaN, Date.now()); const when = tl ? (tl.kind === 'yesterday' ? T('ws.yesterday') : tl.text) : '';
    b.setAttribute('aria-label', T('ws.done.row.aria', { title: w.title, when }));
    if (typeof w.doneNote === 'string' && w.doneNote) b.title = w.doneNote; // 마지막 보고 요약(하위 세션이 쓴 글: 속성 값으로만)
    const dg = el('span', 'dog'); dg.setAttribute('aria-hidden', 'true');
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('focusable', 'false');
    const us = document.createElementNS('http://www.w3.org/2000/svg', 'use'); us.setAttribute('href', '#dog-' + Lib.dogBreed(w)); dg.dataset.breed = Lib.dogBreed(w); sv.append(us); dg.append(sv);
    b.append(dg, el('span', 'done-rt', w.title), el('span', 'done-rw', when));
    b.addEventListener('click', async () => { // 다시 연다: 완료 표시를 풀고 그 작업 공간을 연다(pty 는 원래 대화로 이어 뜬다)
      let r = null; try { r = await window.maru.unmarkDone(w.id, true); } catch (x) { r = null; }
      await syncWs();
    });
    return b;
  }
  // 「완료」로 옮기기 + 되돌리기 알림(6초)
  let wsDoneToastT = 0; let wsDoneToastId = null;
  function wsDoneToastHide() { clearTimeout(wsDoneToastT); wsDoneToastT = 0; wsDoneToastId = null; const t = $('done-toast'); if (t) t.hidden = true; }
  async function doneMove(id) {
    const w = wsList.find((x) => x.id === id); if (!w) return;
    let r = null; try { r = await window.maru.markDone(id); } catch (x) { r = null; }
    await syncWs();
    if (!r || !r.ok) { flashNote(T(r && r.reason === 'busy' ? 'ws.done.off' : 'ws.done.fail')); return; }
    $('done-toast-t').textContent = T('ws.done.toast', { title: w.title }); wsDoneToastId = id; $('done-toast').hidden = false;
    clearTimeout(wsDoneToastT); wsDoneToastT = setTimeout(wsDoneToastHide, 6000);
  }
  $('done-toast-undo').addEventListener('click', async () => {
    const id = wsDoneToastId; wsDoneToastHide(); if (!id) return;
    try { await window.maru.unmarkDone(id, false); } catch (x) { /* 다음 갱신 */ }
    await syncWs();
  });
  // 읽기 화면 머리의 「완료」 단추: 활성 작업 공간이 하위 세션일 때만. 일하는 중·답을 기다리는 중에는 꺼 둔다(누르면 까닭을 알린다)
  function readDoneSync() {
    const b = $('read-done'); if (!b) return;
    const w = wsList.find((x) => x.id === activeId);
    const show = !!w && w.kidOf === true;
    b.hidden = !show; if (!show) return;
    const st = w.ux || w.state; const off = st === 'busy' || st === 'waiting';
    b.setAttribute('aria-disabled', String(off)); b.title = off ? T('ws.done.off') : T('ws.done.aria');
  }
  $('read-done').addEventListener('click', () => {
    const b = $('read-done');
    if (b.getAttribute('aria-disabled') === 'true') { flashNote(T('ws.done.off')); return; }
    if (activeId) doneMove(activeId);
  });
  // ---- 알림의 「마루가 적은 결정」 줄(memory-loop R24): 문장, 쉬운 말 맥락, 프로젝트, 「되돌리기」. 되돌린 줄은 단추 대신 「되돌림」 ----
  function inboxDecBody(e) {
    const box = el('span', 'brief-dec');
    box.append(el('span', 'brief-dec-t', T('ev.decision.auto') + ' · ' + e.text));
    if (e.ctx) box.append(el('span', 'brief-dec-c', e.ctx));
    if (e.keys || e.undone) box.append(el('span', 'brief-dec-k', [e.keys, e.undone ? T('inbox.dec.undone') : ''].filter(Boolean).join(' · ')));
    if (!e.undone) {
      const b = el('button', 'btn ghost', T('inbox.act.undo')); b.type = 'button'; b.dataset.act = 'undo';
      b.setAttribute('aria-label', T('inbox.act.aria', { act: T('inbox.act.undo'), name: e.text }));
      b.addEventListener('click', () => inboxRun(() => window.maru.inboxCandidate('undo', e.id), () => T('inbox.ok.undo'), e.id));
      box.append(b);
    }
    return box;
  }
  // 다가오는 알림: 미리 알림 앱에서 읽은 끝내지 않은 알림(마루가 넣은 것 포함). 캘린더 읽기가 꺼져 있거나 도우미가 없으면(off) 구역을 숨긴다
  const REM_SHOW = 5;
  function remWhenText(r) {
    if (r.when === 'today' || r.when === 'tomorrow') return T('inbox.rem.' + r.when);
    const [y, m, d] = r.date.split('-').map(Number);
    return fmtIntl(new Date(y, m - 1, d), { month: 'numeric', day: 'numeric', weekday: 'short' });
  }
  function renderReminders(rm) {
    const st = rm && typeof rm.state === 'string' ? rm.state : 'off';
    const items = rm && Array.isArray(rm.items) ? rm.items : [];
    const h = $('inbox-rem-h'), box = $('inbox-rem');
    h.hidden = box.hidden = st === 'off';
    box.replaceChildren();
    if (st === 'off') return;
    $('inbox-rem-count').textContent = items.length ? String(items.length) : '';
    if (st === 'perm') {
      const row = el('div', 'empty', T('inbox.rem.perm') + ' ');
      const b = el('button', 'btn ghost', T('inbox.rem.open')); b.type = 'button';
      b.addEventListener('click', () => { window.maru.openPane('reminders').catch(() => {}); });
      row.append(b); box.append(row); return;
    }
    if (st !== 'ok') { box.append(el('div', 'empty', T('inbox.rem.fail'))); return; }
    if (!items.length && rm && rm.needLists) { // 회사 칸에 정한 목록이 없으면 읽지 않는다
      const row = el('div', 'empty', T('splists.need') + ' ');
      const b = el('button', 'btn ghost', T('splists.title')); b.type = 'button';
      b.addEventListener('click', () => { if (typeof window.openSpaceListsSettings === 'function') window.openSpaceListsSettings(); });
      row.append(b); box.append(row); return;
    }
    if (!items.length) { box.append(el('div', 'empty', T('inbox.rem.empty'))); return; }
    for (const r of items.slice(0, REM_SHOW)) {
      const row = el('div', 'brief rem' + (r.when === 'overdue' ? ' overdue' : ''));
      const at = el('span', 'at', (r.when === 'overdue' ? T('inbox.rem.overdue') + ' · ' : '') + remWhenText(r) + (r.time ? ' ' + r.time : ''));
      at.title = r.date + (r.time ? ' ' + r.time : '') + (r.list ? ' · ' + r.list : '');
      row.append(at, el('span', '', r.title));
      if (typeof r.src === 'string' && r.src) row.append(el('span', 'cal-src', r.src)); // 회사 목록 출처
      box.append(row);
    }
    if (items.length > REM_SHOW) box.append(el('div', 'hint', T('inbox.rem.more', { n: items.length - REM_SHOW })));
  }
