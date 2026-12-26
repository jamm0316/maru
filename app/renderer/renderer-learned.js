'use strict';
// @MX:NOTE 설정 창 「익힌 일」 묶음(마루가 익힌 절차 목록·조작). renderer-settings.js 앞에 실리고 그 파일의 renderSettings 가 부른다. 글은 textContent 로만 그린다
// @MX:SPEC docs/specs/skill-learn.md
  const LR_SEEN = 'maru.learned.seen.';
  let lrData = null; let lrSeq = 0; let lrSeen = 0; let lrPanel = null; let lrMineOpen = false; let lrBusy = false; // lrData: { space, skills, others } | { space, failed } | null(읽는 중)
  const lrOpen = new Set(); const lrDraft = {}; const lrNotes = {};
  const lrSpace = () => (typeof spCur === 'string' ? spCur : 'me');
  const lrSeenOf = (sp) => { try { return Number(localStorage.getItem(LR_SEEN + sp)) || 0; } catch (e) { return 0; } };
  // 절차 글의 마크다운 표지(#, -)는 화면에서 걷어 낸다. 글은 textContent 로만 넣는다
  const lrPlain = (t) => String(t || '').replace(/^#{1,6}\s+/gm, '').replace(/^[-*]\s+/gm, '· ');
  const lrView = () => Lib.learnedView(lrData && !lrData.failed ? lrData : null, { T, lang, seen: lrSeen });
  // 새로 익힌 수(왼쪽 묶음 이름 옆)
  const lrNewCount = () => (lrData && !lrData.failed && lrData.space === lrSpace() ? lrView().newCount : 0);
  async function lrLoad() {
    const my = ++lrSeq; const sp = lrSpace();
    if (lrData && lrData.space !== sp) { lrData = null; lrPanel = null; lrOpen.clear(); }
    if (!lrData) lrSeen = lrSeenOf(sp);
    const r = await window.maru.learnedList().catch(() => null);
    if (my !== lrSeq || sp !== lrSpace()) return;
    lrData = r && r.ok && r.space === sp ? { space: sp, skills: r.skills, others: r.others } : { space: sp, failed: true };
    if (setRows && !$('dlg-settings').hidden) renderSettings(true);
  }
  function lrReset() { lrData = null; lrPanel = null; lrMineOpen = false; lrOpen.clear(); for (const o of [lrDraft, lrNotes]) for (const k of Object.keys(o)) delete o[k]; }
  // 알림의 「보기」: 그 절차를 편 채로 설정 「익힌 일」을 연다
  function openLearned(name) {
    openSettings('learned');
    if (setRows && typeof name === 'string') { lrOpen.add(name); renderSettings(); }
  }
  async function lrAct(act, name) {
    if (lrBusy || !lrData) return;
    lrBusy = true; delete lrNotes[name]; lrPanel = null;
    const r = await window.maru.learnedAct(act, lrData.space, name).catch(() => null);
    if (!r || !r.ok) lrNotes[name] = T('learned.err.' + (r && Lib.LEARNED_REASONS.includes(r.reason) ? r.reason : 'fail'));
    lrBusy = false;
    await lrLoad();
  }
  async function lrRevise(name) {
    const text = (lrDraft[name] || '').trim();
    if (lrBusy || !text) return;
    lrBusy = true;
    const r = await window.maru.learnedRevise(activeId || '', name, text).catch(() => null);
    lrBusy = false;
    if (r && r.ok) { lrPanel = null; delete lrDraft[name]; lrNotes[name] = T(r.held ? 'learned.sent.held' : 'learned.sent'); }
    else lrNotes[name] = T(r && ['not-maru', 'inactive', 'no-term', 'not-ready'].includes(r.reason) ? 'learned.err.not-maru' : 'learned.err.fail');
    if (setRows) renderSettings();
  }
  const lrBtn = (label, key, fn, cls) => setBtn(T(label), key, fn, cls);
  function lrPanelBox(row) {
    const box = el('div', 'lr-box'); const n = row.name; const acts = el('div', 'lr-acts'); const gap = () => el('span', 'lr-gap');
    const cancel = lrBtn('common.cancel', 'lr-x-' + n, () => { lrPanel = null; renderSettings(); });
    if (lrPanel.kind === 'fix') {
      const ta = el('textarea', 'lr-text'); ta.maxLength = 500; ta.value = lrDraft[n] || ''; ta.placeholder = T('learned.fix.ph'); ta.dataset.k = 'lr-t-' + n; ta.setAttribute('aria-label', T('learned.fix.label'));
      ta.addEventListener('input', () => { lrDraft[n] = ta.value; });
      // 글을 쓰는 동안 뒤늦게 온 읽기 답이 입력칸을 갈아 끼우지 않게 미룬다(선택 목록과 같은 방식)
      ta.addEventListener('focus', () => { setHold = true; });
      ta.addEventListener('blur', () => { setHold = false; if (setPend) setTimeout(() => { if (setPend && setRows) renderSettings(true); }, 0); });
      acts.append(el('span', 'lr-mt', T('learned.fix.note')), gap(), cancel, lrBtn('learned.fix.go', 'lr-go-' + n, () => lrRevise(n), 'primary'));
      box.append(el('div', 'lr-mt', T('learned.fix.label')), ta, acts);
    } else {
      acts.append(gap(), cancel, lrBtn('learned.revert.go', 'lr-go-' + n, () => lrAct('revert', n), 'danger'));
      box.append(el('div', '', T('learned.revert.ask')), acts);
    }
    return box;
  }
  function lrRow(row) {
    const it = el('div', 'lr-it' + (row.on || row.kind === 'done' ? '' : ' off')); it.setAttribute('role', 'listitem');
    if (row.kind === 'done') {
      const d = el('div', 'lr-done'); d.append(el('span', '', T('learned.done', { t: row.title })), lrBtn('learned.restore', 'lr-restore-' + row.name, () => lrAct('restore', row.name)));
      it.append(d);
      if (lrNotes[row.name]) it.append(el('div', 'lr-mt lr-note', lrNotes[row.name]));
      return it;
    }
    const n = row.name; const open = lrOpen.has(n);
    const line = el('div', 'lr-row');
    const b = el('button', 'lr-open'); b.type = 'button'; b.dataset.k = 'lr-o-' + n; b.setAttribute('aria-expanded', String(open));
    const tx = el('span', 'lr-txt'); const name = el('span', 'lr-nm', row.title);
    if (row.pinned) name.append(el('span', 'lr-pin', T('learned.pinned')));
    tx.append(name, el('span', 'lr-ds', row.desc), el('span', 'lr-mt', row.meta));
    b.append(el('span', 'lr-chev', '›'), tx);
    b.addEventListener('click', () => { if (lrOpen.has(n)) lrOpen.delete(n); else lrOpen.add(n); lrPanel = null; renderSettings(); });
    const r = el('span', 'st-r');
    if (row.isNew) r.append(el('span', 'lr-pill new', T('learned.new')));
    r.append(el('span', 'lr-pill ' + row.pill, (row.pill === 'ok' ? '✓ ' : '') + T('learned.status.' + row.status)));
    if (row.sw) r.append(swEl(row.on, T('learned.sw', { t: row.title }), 'lr-sw-' + n, (v) => lrAct(v ? 'wake' : 'rest', n)));
    if (row.status === 'archived') r.append(lrBtn('learned.restore', 'lr-restore-' + n, () => lrAct('restore', n)));
    line.append(b, r); it.append(line);
    if (lrNotes[n]) it.append(el('div', 'lr-mt lr-note', lrNotes[n]));
    if (!open) return it;
    const body = el('div', 'lr-body'); body.append(el('div', 'lr-h', T('learned.body.title')), el('div', 'st-pre lr-pre', lrPlain(row.body)));
    if (row.edited) body.append(el('div', 'lr-mt', T('learned.edited')));
    else if (row.status !== 'archived') {
      const acts = el('div', 'lr-acts');
      const pin = lrBtn(row.pinned ? 'learned.unpin' : 'learned.pin', 'lr-pin-' + n, () => lrAct(row.pinned ? 'unpin' : 'pin', n)); pin.setAttribute('aria-pressed', String(row.pinned));
      acts.append(lrBtn('learned.fix', 'lr-fix-' + n, () => { lrPanel = { name: n, kind: 'fix' }; renderSettings(); }), pin, el('span', 'lr-gap'),
        lrBtn('learned.revert', 'lr-rv-' + n, () => { lrPanel = { name: n, kind: 'rv' }; renderSettings(); }));
      body.append(acts);
      if (lrPanel && lrPanel.name === n) body.append(lrPanelBox(row));
    }
    it.append(body);
    return it;
  }
  // 설정 창의 「익힌 일」 줄들
  function learnedRows() {
    if (!lrData || lrData.space !== lrSpace()) return [el('p', 'st-foot', T('learned.loading'))];
    if (lrData.failed) return [el('p', 'st-foot', T('learned.fail'))];
    const v = lrView();
    if (v.empty) { const e = el('div', 'lr-empty'); e.append(el('b', '', T('learned.empty')), el('p', '', T('learned.empty.how')), el('p', '', T('learned.empty.see'))); return [e]; }
    try { if (v.newest > lrSeenOf(lrData.space)) localStorage.setItem(LR_SEEN + lrData.space, String(v.newest)); } catch (e) { /* 다음에 다시 「새로 익힘」 */ }
    const out = [el('p', 'lr-lead', T('learned.lead'))];
    const sec = el('div', 'lr-sec'); sec.append(el('span', '', T('learned.count', { n: v.count })), el('span', '', T('learned.order'))); out.push(sec);
    for (const row of v.rows) out.push(lrRow(row));
    if (v.others.length) {
      const mine = el('div', 'lr-mine'); const head = el('div', 'lr-line'); const tx = el('span', 'lr-txt');
      tx.append(el('span', 'lr-nm', T('learned.mine', { n: v.others.length })), el('span', 'lr-mt', T('learned.mine.desc')));
      const more = lrBtn(lrMineOpen ? 'learned.mine.close' : 'learned.mine.open', 'lr-mine', () => { lrMineOpen = !lrMineOpen; renderSettings(); }); more.setAttribute('aria-expanded', String(lrMineOpen));
      head.append(tx, more); mine.append(head);
      if (lrMineOpen) for (const o of v.others) { const x = el('div', 'lr-other'); x.append(el('span', 'lr-nm', o.name), el('span', 'lr-mt', o.description)); mine.append(x); }
      out.push(mine);
    }
    return out;
  }
