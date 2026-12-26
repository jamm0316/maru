'use strict';
// @MX:NOTE 렌더러 설정 창 부분(왼쪽 묶음 목록 + 오른쪽 줄). renderer-recap.js 다음, renderer.js 앞에 실린다
// @MX:SPEC docs/specs/user-menu.md
  // 어느 줄이 어느 묶음에 들어가는지와 「!」 판정은 Lib.settingsGroups 가 정한다. 값은 main 의 settingsRows 가 준다.
  // 개인 칸에서는 모두, 회사 칸에서는 이 맥 전체 + 지금 회사만 온다(main 이 개인 값을 보내지 않는다)
  const PANES = { openAccessibility: 'accessibility', openScreen: 'screen', openAutomation: 'automation', openCalendars: 'calendars' };
  const SET_TAB_KEY = 'maru.settings.tab';
  let setRows = null; let setSeq = 0; let setChecking = false; const rowNotes = {}; let setTab = ''; const setMore = {}; // setMore: 펼친 목록(다시 그려도 유지)
  let setSaving = 0; let setHold = false; let setPend = false; // 저장 중인 조작 수, 선택 목록을 펼친 동안 다시 그리기를 미룸
  const setCurNow = () => (typeof spCur === 'string' ? spCur : 'me'); // 지금 칸(띠에서 정한다)
  const rowKey = (r) => (r.space ? r.id + '@' + r.space : r.id); // 칸이 달라도 겹치지 않는 열쇠(포커스·메모)
  const setClose = () => { const m = modals.find((x) => x.el === $('dlg-settings')); if (m) m.close(); };
  // 스위치 하나: 이름은 줄에 있고 여기에는 켜짐·꺼짐만 있다. key 는 다시 그린 뒤 초점을 되찾는 열쇠라 겹치면 안 된다
  function swEl(on, label, key, onChange, off) {
    const b = el('button', 'sw'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-label', label); b.dataset.k = key; b.disabled = off === true;
    let busy = false; // 저장하는 동안 disabled 로 두면 초점을 잃으므로 두 번 누름만 막는다
    b.addEventListener('click', async () => { if (busy) return; busy = true; b.setAttribute('aria-checked', String(!on)); await onChange(!on); });
    return b;
  }
  function openSettings(tab) {
    if (modalOpen() || su.open) return; // 첫 설정 덮개 위에는 설정 창을 열지 않는다
    if (!setTab) { try { setTab = localStorage.getItem(SET_TAB_KEY) || ''; } catch (e) { setTab = ''; } }
    if (typeof tab === 'string') setTab = tab;
    if (!Lib.SET_GROUPS.includes(setTab)) setTab = Lib.SET_GROUPS[0];
    for (const k of Object.keys(rowNotes)) delete rowNotes[k]; // 지난번에 보인 메모는 남기지 않는다
    setRows = setBlank(); setHold = false; setPend = false; diag = null; lrReset();
    renderSettings();
    openModal($('dlg-settings'), $('set-nav').querySelector('[aria-current="true"]'), { close: () => { closeModal($('dlg-settings')); setRows = null; } });
    loadSettings(false);
  }
  function setBlank() { // 답이 올 때까지 줄 이름과 「확인 중…」
    const cur = setCurNow(); const ph = (ids) => ids.map((id) => ({ id, status: null }));
    return { cur, curName: '', sections: [{ id: 'mac', rows: ph(['resume', 'wspv', 'cal', 'autowake', 'autodone', 'acc', 'screen', 'auto', ...(homeManaged ? ['home'] : [])]) }, { id: 'me', rows: cur === 'me' ? ph(['auth', 'hooks', 'mem']) : [] }], waiting: true };
  }
  // 조작 하나를 저장한다. 저장 전에 읽은 답이 누른 값을 되돌리지 않게 버리고, 겹친 저장이 모두 끝난 뒤 한 번 읽는다
  async function setSave(fn) {
    setSeq++; setSaving++;
    try { await fn(); } catch (e) { /* 다시 읽기에서 반영 */ }
    setSaving--;
    if (!setSaving && setRows) loadSettings(false);
  }
  // 로그인 확인이 몇 초 걸린다. 그동안에도 조작은 켜 두고, 늦게 온 옛 답은 번호로 버린다
  async function loadSettings(recheck) {
    if (setRows && setRows.cur !== setCurNow()) { setRows = setBlank(); childDirs = {}; } // 칸이 바뀌었으면 앞 칸의 값을 먼저 지운다(답이 올 때까지 남아 보이지 않게)
    const my = ++setSeq; setChecking = recheck === true; renderSettings(true);
    lrLoad(); // 「익힌 일」은 로그인 확인을 기다리지 않고 따로 읽는다
    let res = null;
    try { res = await window.maru.getSettings(recheck === true); } catch (e) { res = null; }
    if (my !== setSeq) return;
    setChecking = false;
    if ($('dlg-settings').hidden || !setRows) return;
    if (res && Array.isArray(res.sections)) setRows = res;
    else if (setRows.waiting) for (const x of setRows.sections) x.rows = x.rows.map((r) => ({ ...r, status: 'unknown', detail: { key: 'set.fail' } }));
    setRows.waiting = false;
    const cur = setRows.cur || 'me';
    await loadChildDirs(['me', ...(setRows.sections || []).filter((s) => s.id !== 'mac' && s.id !== 'me').map((s) => s.id)].filter((s) => cur === 'me' || s === cur));
    await loadBackups();
    await loadSpaceLists(); // 「목록마다 쓸 칸」은 어느 칸에서든 보인다
    if (my !== setSeq || !setRows) return;
    renderSettings(true);
    if (setCurNow() !== cur) loadSettings(false); // 불러오는 사이 칸이 바뀌었다
  }
  // 칸이 바뀌면(띠·단축키·알림) 열려 있는 설정 창을 새 칸 기준으로 다시 그린다. renderer-spaces.js 가 부른다
  function settingsSpaceChanged() {
    try { if (!setRows || $('dlg-settings').hidden || setRows.cur === setCurNow()) return; } catch (e) { return; } // 아직 이 파일이 다 실리기 전이면 할 일이 없다
    loadSettings(false);
  }
  function settingsLoginDone(space, ok) { // 회사 로그인이 끝나거나 그만두면 설정 창의 로그인 줄을 다시 읽는다
    try { if (!setRows || $('dlg-settings').hidden) return; } catch (e) { return; }
    rowNotes['auth@' + space] = T(ok ? 'act.loginDone' : 'act.loginFail'); loadSettings(true);
  }
  let childDirs = {}; // 칸 -> 연 적 있는 폴더 [{ id, path }]: main 이 준 id 로만 빼기를 요청한다
  async function loadChildDirs(spaces) {
    for (const sp of spaces) {
      let r = null; try { r = await window.maru.childDirs(sp); } catch (e) { r = null; }
      childDirs[sp] = r && r.ok && Array.isArray(r.dirs) ? r.dirs.filter((d) => d && typeof d.id === 'string' && typeof d.path === 'string') : [];
    }
  }
  // 설정의 「칸별 목록」: 캘린더·미리 알림 목록마다 개인 / 회사를 고른다(정하지 않은 목록은 개인). 이름은 textContent 로만 그린다
  let spLists = null;
  async function loadSpaceLists() { try { spLists = await window.maru.spaceListsGet(); } catch (e) { spLists = null; } }
  async function saveSpaceLists(kind, name, space) {
    if (!spLists) return false;
    const raw = { calendar: {}, reminders: {} };
    for (const k of ['calendar', 'reminders']) for (const r of spLists[k] || []) if (r.space !== 'me') raw[k][r.name] = r.space;
    if (space === 'me') delete raw[kind][name]; else raw[kind][name] = space;
    let res = null;
    try { res = await window.maru.spaceListsSet(raw); } catch (e) { res = null; }
    await loadSpaceLists();
    return !!(res && res.ok);
  }
  // ---- 줄 만들기 ----
  // 줄 하나: 이름, 한 줄 설명, 오른쪽 조작. bad 면 설명 자리에 고칠 점을 「!」와 함께 보인다
  function setRow(name, desc, right, bad) {
    const row = el('div', 'st-row'); row.setAttribute('role', 'listitem');
    const l = el('div', 'st-l'); l.append(el('div', 'st-n', name));
    if (desc) l.append(el('div', 'st-d' + (bad ? ' bad' : ''), (bad ? '! ' : '') + desc));
    const r = el('div', 'st-r'); for (const x of right || []) if (x) r.append(x);
    row.append(l, r);
    return row;
  }
  function setBtn(label, key, fn, cls) { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.dataset.k = key; b.addEventListener('click', fn); return b; }
  function setSelect(label, key, opts, val, onPick) {
    const sel = el('select', 'sp-sel'); sel.dataset.k = key; sel.setAttribute('aria-label', label);
    for (const [v, text] of opts) { const o = el('option'); o.value = v; o.textContent = text; sel.append(o); }
    sel.value = val;
    // 목록을 펼친 동안 다시 그리면 목록이 닫힌다: 고르거나 초점이 나갈 때까지 미룬다
    const hold = () => { setHold = true; }; const free = () => { setHold = false; };
    sel.addEventListener('mousedown', hold); sel.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) hold(); });
    sel.addEventListener('blur', () => { free(); if (setPend) setTimeout(() => { if (setPend && setRows) renderSettings(); }, 300); }); // 곧바로 그리면 지금 누르는 단추가 사라진다
    sel.addEventListener('change', () => { free(); onPick(sel.value); });
    return sel;
  }
  // 「N개 ›」: 누르면 그 줄 아래에 목록을 펼친다
  function moreRow(name, desc, key, n, listEl) {
    const open = setMore[key] === true;
    const b = el('button', 'st-more', T('set.count', { n })); b.type = 'button'; b.dataset.k = 'more-' + key; b.setAttribute('aria-expanded', String(open)); b.setAttribute('aria-label', name + ', ' + T('set.count', { n }));
    b.addEventListener('click', () => { setMore[key] = !open; renderSettings(); });
    const out = [setRow(name, desc, [b])];
    if (open) { const w = el('div', 'st-sub'); w.append(listEl()); out.push(w); }
    return out;
  }
  const rowDetail = (r) => { if (!r.detail) return ''; const p = { ...r.detail.params }; if (r.detail.key === 'mem.ok') p.j = T('mem.journal.' + p.j); return T(r.detail.key, p); };
  const SW_SET = { // 스위치 줄이 부르는 저장
    resume: (on) => window.maru.setResume(on), wspv: (on) => window.maru.setWsPreview(on), autowake: (on) => window.maru.setKidAuto('autoWake', on), autodone: (on) => window.maru.setKidAuto('autoDone', on),
    cal: (on) => window.maru.setCalendar(on),
  };
  async function setToggle(r, want) {
    const id = r.id; r.toggle.on = want; // 누른 값을 먼저 보이고, 저장 뒤 다시 읽어 맞춘다
    await setSave(async () => {
      try { await SW_SET[id](want); } catch (e) { /* 다시 읽기에서 반영 */ }
      if (id === 'cal') { if (!want) forgetDayEvents(); refreshCal(); if (detailOpen && detailMode === 'day') fetchDay(false); } // 끄는 즉시 펼친 일정 제목과 받아 둔 상세를 잊는다
    });
  }
  function stateRow(r) { // main 이 준 줄 하나(row)를 그린다
    const id = r.id; const name = T('set.' + id + '.name'); const note = rowNotes[rowKey(r)]; const bad = Lib.settingsRowBad(r);
    const right = [];
    if (r.toggle && SW_SET[id]) right.push(swEl(r.toggle.on, name, rowKey(r), (want) => setToggle(r, want), !r.toggle.available));
    if (['acc', 'screen'].includes(id) && r.status) right.push(el('span', 'st-state', T(r.status === 'ok' ? 'set.perm.ok' : r.status === 'need' ? 'set.perm.no' : 'set.perm.unknown')));
    if (r.action) right.unshift(setBtn(T('act.' + r.action), rowKey(r) + '-act', () => rowAction(r)));
    if (r.action && right.length > 1 && !r.toggle) right.reverse();
    if (id === 'mem') right.push(!r.space ? setBtn(T('set.mem.open'), 'mem-go', () => { setClose(); openMemory('list'); }) : null);
    const desc = note && !bad ? note : (r.status === null ? T('set.checking') : bad || (id === 'auth' || id === 'mem' || (r.status === 'unknown' && id !== 'auto')) ? rowDetail(r) : T('set.' + id + '.desc'));
    const row = setRow(name, desc, right, bad);
    if (note && bad) row.querySelector('.st-l').append(el('div', 'st-d', note)); // 고칠 점은 메모가 있어도 가리지 않는다
    if (note) [...row.querySelectorAll('.st-d')].pop().setAttribute('role', 'status');
    return row;
  }
  // 「폴더를 열 때 확인」: 저장은 지금처럼 두 값(auto·anyDir)이고 화면에서만 셋 중 하나로 고른다
  function askRow(auto, any) {
    const v = !auto.toggle.on ? 'always' : any && any.toggle.on ? 'never' : 'new';
    const pick = async (x) => {
      auto.toggle.on = x !== 'always'; if (any && x !== 'always') any.toggle.on = x === 'never';
      await setSave(async () => { if (x !== 'always') await window.maru.setAnyChild(x === 'never'); await window.maru.setAutoChild(x !== 'always'); }); // 넓은 쪽(모든 폴더)을 먼저 정해, 중간에 끊겨도 고른 것보다 넓게 열리지 않는다
    };
    const sel = setSelect(T('set.ask.name'), 'ask', [['always', T('set.ask.always')], ['new', T('set.ask.new')], ['never', T('set.ask.never')]], v, pick);
    return setRow(T('set.ask.name'), T('set.ask.desc'), [sel]);
  }
  function childDirsRows(space) { // 그 칸의 「확인 없이 여는 폴더」. 경로 글은 textContent 로만 그린다
    const dirs = childDirs[space] || []; const reload = async () => { await loadChildDirs([space]); renderSettings(); };
    return moreRow(T('childdirs.title'), '', 'dirs-' + space, dirs.length, () => {
      const box = el('div', 'cd-list'); box.setAttribute('role', 'list');
      if (!dirs.length) { box.append(el('div', 'st-d', T('childdirs.empty'))); return box; }
      for (const d of dirs) {
        const it = el('div', 'cd-item'); it.setAttribute('role', 'listitem');
        const p = el('span', 'cd-path'); p.textContent = d.path; p.title = d.path;
        const b = setBtn(T('childdirs.remove'), 'cd-' + space + '-' + d.id, async () => { try { await window.maru.removeChildDir(d.id, space); } catch (e) { /* 다시 읽기에서 반영 */ } await reload(); });
        b.setAttribute('aria-label', T('childdirs.remove.aria', { path: d.path }));
        it.append(p, b); box.append(it);
      }
      const all = setBtn(T('childdirs.clear'), 'cd-all-' + space, async () => { try { await window.maru.clearChildDirs(space); } catch (e) { /* 다시 읽기에서 반영 */ } await reload(); });
      const foot = el('div', 'btn-row'); foot.append(all); box.append(foot);
      return box;
    });
  }
  // 「목록마다 쓸 칸」: 캘린더·미리 알림 목록마다 개인 / 회사를 고른다(정하지 않은 목록은 개인). 회사가 없으면 줄이 없다. 어느 칸에서든 보인다
  function spaceListsRows() {
    const cos = spLists && spLists.companies ? spLists.companies : [];
    if (!cos.length) return [];
    const n = spLists.calendar.length + spLists.reminders.length;
    return moreRow(T('splists.title'), T('splists.desc'), 'splists', n, () => {
      const box = el('div', 'cd-list');
      if (!n) box.append(el('div', 'st-d', T('splists.empty')));
      for (const [kind, label] of [['calendar', 'splists.cal'], ['reminders', 'splists.rem']]) {
        if (!spLists[kind].length) continue;
        box.append(el('div', 'mlabel', T(label)));
        for (const r of spLists[kind]) {
          const it = el('div', 'cd-item'); const p = el('span', 'cd-path', r.name); p.title = r.name;
          const sel = setSelect(T('splists.aria', { name: r.name }), 'sp-' + kind + '-' + r.name, [['me', T('splists.me')], ...cos.map((c) => [c.space, T('splists.co', { name: c.name })])], cos.some((c) => c.space === r.space) ? r.space : 'me',
            async (v) => { const ok = await saveSpaceLists(kind, r.name, v); if (ok) delete rowNotes.cal; else rowNotes.cal = T('splists.fail'); refreshCal(); renderSettings(); });
          it.append(p, sel); box.append(it);
        }
      }
      return box;
    });
  }
  // 건물 메뉴·회사 칸 달력 빈 화면에서 부른다: 「캘린더」 묶음을 열고 목록을 펼친다
  window.openSpaceListsSettings = function openSpaceListsSettings() {
    setMore.splists = true;
    if (!$('dlg-settings').hidden) { setTabGo('cal'); return; }
    openSettings('cal');
  };
  function dangerRow() { // 「고급」 맨 아래(user-menu R4). 동작은 앱 메뉴의 「처음부터 다시 시작」과 같다(app-reset)
    const b = setBtn(T('menu.reset'), 'reset', () => {}, 'danger'); b.disabled = false;
    b.addEventListener('click', () => startReset(true));
    return setRow(T('set.danger.title'), T('set.danger.reset.desc'), [b]);
  }
  // 「백업」과 「되살리기」(backup R6): 「기억」 묶음에서 칸마다 두 줄. 폴더와 파일은 main 의 고르기 창에서만 정한다
  let backups = []; let bkBusy = '';
  async function loadBackups() { let r = null; try { r = await window.maru.backupGet(); } catch (e) { r = null; } backups = r && r.ok ? r.list : []; }
  function bkWhen(ms) { const d = new Date(ms); const day = d.toDateString() === new Date().toDateString() ? T('backup.today') : d.toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'long', day: 'numeric' }); return day + ' ' + d.toLocaleTimeString(lang === 'en' ? 'en-US' : 'ko-KR', { hour: 'numeric', minute: '2-digit' }); }
  async function bkRun(sp, call, done) { // 단추 하나: 부르고, 실패면 까닭을 그 칸의 줄에 적는다
    if (bkBusy) return;
    const k = 'backup@' + sp; bkBusy = sp; delete rowNotes[k]; renderSettings();
    let r = null; try { r = await window.maru[call](sp); } catch (e) { r = null; }
    bkBusy = ''; if (!setRows) return;
    const why = r && r.reason; const known = ['locked', 'busy', 'folder', 'big', 'empty', 'inside', 'link', 'write', 'read', 'bad', 'space', 'newer', 'save', 'swap', 'stuck', 'dev'];
    if (r && r.ok) { if (done) rowNotes[k] = T(done) + (r.skipped ? ' ' + T('backup.skipped', { n: r.skipped }) : ''); } else if (why !== 'cancel') rowNotes[k] = T('backup.e.' + (known.includes(why) ? why : 'write'));
    await loadBackups(); if (setRows) renderSettings();
  }
  function backupRows(space) {
    const b = backups.find((x) => x.space === space); if (!b) return [];
    const k = 'backup-' + space; const busyNow = bkBusy === space; const note = rowNotes['backup@' + space]; const open = b.on && setMore[k] === true;
    const btn = b.on ? setBtn(T(open ? 'set.diag.close' : 'backup.manage'), k, () => { setMore[k] = !open; renderSettings(); }) : setBtn(T(busyNow ? 'backup.busy' : 'backup.on'), k, () => bkRun(space, 'backupPick', 'backup.saved'));
    if (b.on) btn.setAttribute('aria-expanded', String(open));
    const lock = (x) => { x.disabled = !!bkBusy; return x; }; if (!b.on) lock(btn);
    const bad = b.on && b.late; const state = !b.on ? T(space === 'me' ? 'backup.desc' : 'backup.desc.co') : bad ? T('backup.e.' + b.fail) : b.okAt ? T('backup.last', { when: bkWhen(b.okAt), dir: b.dir }) : T('backup.none', { dir: b.dir });
    const row = setRow(T('backup.name'), note || state, [btn], bad && !note); if (note) row.querySelector('.st-d').setAttribute('role', 'status');
    const out = [row];
    if (open) {
      const w = el('div', 'st-sub'); const foot = el('div', 'btn-row');
      if (note) w.append(el('p', 'st-d', state));
      if (b.place === 'same') w.append(el('p', 'st-d bad', '! ' + T(space === 'me' ? 'backup.same' : 'backup.same.co')));
      w.append(el('p', 'st-d', T('backup.what')));
      foot.append(lock(setBtn(T('backup.off'), k + '-off', () => bkRun(space, 'backupOff', 'backup.offed'))), lock(setBtn(T('backup.dir'), k + '-dir', () => bkRun(space, 'backupPick', 'backup.saved'))), setBtn(T('backup.show'), k + '-show', () => { window.maru.backupShow(space); }), lock(setBtn(T(busyNow ? 'backup.busy' : 'backup.now'), k + '-now', () => bkRun(space, 'backupNow', 'backup.saved'))));
      w.append(foot); out.push(w);
    }
    out.push(setRow(T('backup.restore.name'), T('backup.restore.desc'), [lock(setBtn(T('backup.restore.btn'), k + '-restore', () => bkRun(space, 'backupRestore', 'backup.restored')))]));
    return out;
  }
  // 「진단 파일」: 누르면 들어갈 글을 그대로 보이고, 저장할 곳은 그다음에 고른다(diag R5). 보내지는 않는다
  let diag = null; // null | { busy } | { id, text }
  async function diagOpen() {
    if (diag) { diag = null; renderSettings(); return; }
    const me = { busy: true }; diag = me; delete rowNotes.diag; renderSettings();
    let r = null; try { r = await window.maru.diagPreview(); } catch (e) { r = null; }
    if (diag !== me || !setRows) return; // 그사이 접었거나 설정 창을 닫았다
    diag = r && r.ok ? { id: r.id, text: r.text } : null; if (!diag) rowNotes.diag = T('set.diag.fail');
    renderSettings();
  }
  async function diagSaveNow() {
    let r = null; try { r = await window.maru.diagSave(diag.id); } catch (e) { r = null; }
    if ((r && r.reason === 'cancel') || !setRows) return;
    const gone = r && r.reason === 'gone'; rowNotes.diag = T(r && r.ok ? 'set.diag.saved' : gone ? 'set.diag.fail' : 'set.diag.saveFail'); if (r && (r.ok || gone)) diag = null;
    renderSettings();
  }
  function diagRows() {
    const open = !!(diag && diag.text); const b = setBtn(T(diag && diag.busy ? 'set.checking' : open ? 'set.diag.close' : 'set.diag.btn'), 'diag', diagOpen); b.setAttribute('aria-expanded', String(open));
    const row = setRow(T('set.diag.name'), rowNotes.diag || T('set.diag.desc'), [b]); if (rowNotes.diag) row.querySelector('.st-d').setAttribute('role', 'status');
    if (!open) return [row];
    const w = el('div', 'st-sub'); const pre = el('pre', 'st-pre', diag.text); pre.tabIndex = 0; pre.dataset.k = 'diag-text';
    const cur = diag; pre.addEventListener('scroll', () => { cur.top = pre.scrollTop; }); if (cur.top) requestAnimationFrame(() => { pre.scrollTop = cur.top; }); // 다시 그려도 읽던 자리를 지킨다
    pre.setAttribute('aria-label', T('set.diag.name'));
    const foot = el('div', 'btn-row'); foot.append(setBtn(T('set.diag.save'), 'diag-save', diagSaveNow));
    w.append(el('p', 'st-d', T('set.diag.what')), pre, foot);
    return [row, w];
  }
  // 글자 크기(ui-theme R12): 값은 main 이 갖는다. 「보기」 메뉴로 바꿔도 여기 값이 따라온다
  let uiZoomCur = Lib.UI_ZOOM_DEF;
  function uiZoomShow(z) { if (!Lib.UI_ZOOM_STEPS.includes(z)) return; uiZoomCur = z; const s = $('set-rows').querySelector('[data-k="zoom"]'); if (s) s.value = String(z); }
  window.maru.onUiZoom(uiZoomShow); window.maru.uiZoomGet().then(uiZoomShow, () => { /* 기본값을 보인다 */ });
  function zoomRow() {
    const pct = (z) => Math.round(z * 100); const opts = Lib.UI_ZOOM_STEPS.map((z) => [String(z), z === Lib.UI_ZOOM_DEF ? T('set.zoom.def', { n: pct(z) }) : pct(z) + '%']);
    const sel = setSelect(T('set.zoom.name'), 'zoom', opts, String(uiZoomCur), async (v) => {
      let z = null; try { z = await window.maru.uiZoomSet(Number(v)); } catch (e) { /* 아래에서 앞 값으로 */ }
      uiZoomShow(z === null ? uiZoomCur : z);
      requestAnimationFrame(() => { const s = $('set-rows').querySelector('[data-k="zoom"]'); if (s) s.scrollIntoView({ block: 'nearest' }); }); // 배율이 바뀌면 줄이 밀려날 수 있다
    });
    return setRow(T('set.zoom.name'), T('set.zoom.desc'), [sel]);
  }
  function generalRows() { // 이 창에서만 정하는 값(main 의 점검 줄이 아니다)
    const out = [];
    if (profile) out.push(setRow(T('set.name.name'), profile.name, [setBtn(T('set.name.btn'), 'name', () => { setClose(); openNameDialog('rename'); })]));
    out.push(setRow(T('menu.language'), '', [setSelect(T('menu.language'), 'lang', [['ko', T('lang.ko')], ['en', T('lang.en')]], lang, (v) => setLang(v))]));
    const seg = el('div', 'st-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', T('menu.theme')); const tm = themeMode();
    for (const k of ['system', 'dark', 'light']) { const b = el('button', '', T('theme.' + k)); b.type = 'button'; b.dataset.k = 'theme-' + k; b.setAttribute('aria-pressed', String(tm === k)); b.addEventListener('click', () => { applyTheme(k, true); renderSettings(); }); seg.append(b); }
    out.push(setRow(T('menu.theme'), '', [seg]));
    out.push(zoomRow());
    return out;
  }
  function generalMore() {
    const out = [setRow(T('set.start.name'), T('set.start.desc'), [swEl(!startOffNow, T('set.start.name'), 'start', () => { startToggle(); renderSettings(); })])];
    if (tipsMenuShown() && tipsState) out.push(setRow(T('set.tips.name'), T('set.tips.desc'), [swEl(!tipsState.off, T('set.tips.name'), 'tips', async () => { await tipsToggle(); renderSettings(); })]));
    return out;
  }
  const goRow = (id, fn) => { const b = el('button', 'st-more', T('set.open')); b.type = 'button'; b.dataset.k = 'go-' + id; b.setAttribute('aria-label', T('menu.' + id)); b.addEventListener('click', () => { setClose(); fn(); }); return setRow(T('menu.' + id), T('set.' + id + '.desc'), [b]); };
  function setGroupBody(g) { // 묶음 하나의 줄들. g.parts: [{ space, name, rows }] (space '' 는 이 맥·개인)
    const out = []; const main = g.parts[0]; const by = (id) => main.rows.find((r) => r.id === id);
    if (g.id === 'general') out.push(...generalRows());
    if (by('autochild') && by('autochild').toggle) out.push(askRow(by('autochild'), by('anychild')));
    for (const r of main.rows) if (r.id !== 'autochild' && r.id !== 'anychild') out.push(stateRow(r));
    if (g.id === 'kids' && !setRows.waiting) {
      for (const sp of Object.keys(childDirs)) {
        if (!Lib.settingsShows(setRows, sp)) continue;
        if (sp !== 'me') out.push(el('h3', '', T('set.sec.co', { name: spNameOf(sp) })));
        out.push(...childDirsRows(sp));
      }
    }
    if (g.id === 'general') out.push(...generalMore());
    if (g.id === 'account') out.push(goRow('mcp', openMcp), goRow('mobile', openMobile));
    if (g.id === 'memory') out.push(...backupRows('me'));
    if (g.id === 'learned') out.push(...learnedRows());
    if (g.id === 'cal') out.push(...spaceListsRows());
    if (g.id === 'perm') out.push(el('p', 'st-foot', T('set.footer')));
    for (const p of g.parts.slice(1)) { out.push(el('h3', '', T('set.sec.co', { name: p.name }))); for (const r of p.rows) out.push(stateRow(r)); if (g.id === 'memory') out.push(...backupRows(p.space)); }
    if (setRows.cur !== 'me' && (g.id === 'account' || g.id === 'memory')) out.push(setRow(T('set.sec.me'), T('set.sec.me.locked'), [setBtn(T('set.sec.me.go'), 'sec-me-go', async () => { setClose(); await spGo('me'); })])); // 회사 칸: 개인 값은 오지 않는다
    if (g.id === 'adv') { out.push(setRow(T('set.recheck.name'), T('set.recheck.desc'), [setBtn(T(setChecking ? 'set.checking' : 'set.recheck'), 'recheck', () => { if (!setChecking) loadSettings(true); })]), ...diagRows()); if (profile) out.push(dangerRow()); }
    return out;
  }
  function setTabGo(id) { setTab = id; try { localStorage.setItem(SET_TAB_KEY, id); } catch (e) { /* 이번에만 */ } renderSettings(); $('set-rows').scrollTop = 0; }
  // @MX:ANCHOR [settings-render] 설정 창: 왼쪽 묶음과 고른 묶음의 줄을 다시 그린다(초점은 data-k 로 되찾는다)
  // @MX:SPEC docs/specs/user-menu.md
  function renderSettings(late) { // late: 읽기 답이 와서 그리는 것(선택 목록을 펼친 동안은 미룬다)
    if (late === true && setHold) { setPend = true; return; }
    setPend = false;
    const dlg = $('dlg-settings'); const nav = $('set-nav'); const box = $('set-rows');
    const had = dlg.contains(document.activeElement) ? document.activeElement.dataset.k : null; const top = box.scrollTop;
    const d = setRows || { cur: 'me', sections: [] };
    $('set-cur').textContent = d.cur === 'me' ? '' : T('set.cur.co', { name: d.curName || (typeof spNameOf === 'function' ? spNameOf(d.cur) : '') });
    const groups = Lib.settingsGroups(d);
    nav.replaceChildren();
    for (const g of groups) {
      const b = el('button', 'st-nav', T('set.g.' + g.id)); b.type = 'button'; b.dataset.k = 'g-' + g.id; b.setAttribute('aria-current', String(g.id === setTab));
      const fresh = g.id === 'learned' ? lrNewCount() : 0;
      if (fresh) { const c = el('span', 'lr-count', String(fresh)); c.setAttribute('aria-label', T('learned.new.aria', { n: fresh })); b.append(c); }
      if (g.bad) { const w = el('span', 'st-bang', '!'); w.setAttribute('role', 'img'); w.setAttribute('aria-label', T('set.bad.aria')); b.append(w); }
      b.addEventListener('click', () => setTabGo(g.id)); nav.append(b);
    }
    $('set-group').textContent = T(setTab === 'learned' ? 'learned.title' : 'set.g.' + setTab);
    box.replaceChildren(...setGroupBody(groups.find((g) => g.id === setTab)));
    box.scrollTop = top;
    if (had) { const n = [...dlg.querySelectorAll('[data-k]')].find((x) => x.dataset.k === had); (n && !n.disabled ? n : nav.querySelector('[aria-current="true"]')).focus(); } // 지운 줄이면 왼쪽 묶음으로
  }
  async function rowAction(r) {
    if (r.action === 'login') { // 앱 안 로그인(터미널을 열지 않는다, app/CLAUDE.md 제품 전제): 숨긴 pty 로 claude auth login, 브라우저·코드 입력칸은 로그인 창. 회사 구획이면 그 회사 로그인 흐름
      const k = rowKey(r);
      rowNotes[k] = T('act.loginStarted'); renderSettings();
      const done = (ok, why) => { rowNotes[k] = T(ok ? 'act.loginDone' : why === 'no-claude' ? 'act.loginNoClaude' : why === 'busy' ? 'act.loginBusy' : 'act.loginFail'); loadSettings(true); };
      if (r.space) spLoginBegin(r.space.slice(8), spNameOf(r.space), true); // 회사: 같은 로그인 카드, 끝나면 spLoginEnd 가 settingsLoginDone 으로 다시 읽는다
      else spLoginBegin('~me', '', true, done);
    } else if (r.action === 'hooksSync' && r.space) { // 회사 훅: 그 회사 settings.json 을 다시 합쳐 쓴다(터미널 없음)
      const k = rowKey(r); rowNotes[k] = T('act.hooksSyncing'); renderSettings();
      let res = null; try { res = await window.maru.companyHooksSync(r.space); } catch (e) { res = null; }
      rowNotes[k] = T(res && res.ok ? 'act.hooksSynced' : 'act.hooksSyncFail'); loadSettings(false);
    } else if (PANES[r.action]) {
      try { await window.maru.openPane(PANES[r.action]); } catch (e) { /* 무시 */ }
    } else if (r.action === 'install') installFlow();
  }
  async function installFlow() {
    await installDialogs((t) => { rowNotes.hooks = t; renderSettings(); });
    loadSettings(false);
  }
  $('set-close').addEventListener('click', setClose);
  // 시스템 설정에서 권한을 켜고 돌아오면 다시 읽는다
  window.addEventListener('focus', () => { if (setRows && !setRows.waiting && !$('dlg-settings').hidden) loadSettings(false); });
