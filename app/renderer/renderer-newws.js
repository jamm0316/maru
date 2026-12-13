'use strict';
// @MX:NOTE 렌더러 새 작업 공간 창·강아지 바꾸기 부분(renderer-side.js 다음, renderer-rail.js 앞에 실린다)
// @MX:SPEC docs/specs/app-shell.md
  // ---- 새 작업 공간 창(폴더·이름·강아지) / 강아지 바꾸기(같은 창, 강아지 줄만) ----
  // 경로는 main 이 가진다: 폴더 고르기는 표시용 문자열·폴더 이름·표(token)만 돌려주고, 만들기는 표·이름·강아지만 보낸다
  let nwDefault = false; // 지금 표가 기본 폴더(마루 폴더)의 것인가
  let nwMode = 'new'; let nwToken = null; let nwBusy = false; let nwBreed = null; let nwId = null; let nwAutoName = ''; let nwOpening = false;
  function nwDogFace(b) {
    const dg = el('span', 'dog'); dg.dataset.breed = b; dg.setAttribute('aria-hidden', 'true');
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('focusable', 'false');
    const us = document.createElementNS('http://www.w3.org/2000/svg', 'use'); us.setAttribute('href', '#dog-' + b);
    sv.append(us); dg.append(sv); return dg;
  }
  function nwPaintDogs(counts) {
    const box = $('nw-dogs'); box.replaceChildren();
    for (const b of Lib.DOG_SUB) {
      const btn = el('button', 'nw-dog'); btn.type = 'button'; btn.setAttribute('role', 'radio'); btn.dataset.breed = b;
      const n = counts && Number.isInteger(counts[b]) ? counts[b] : 0;
      btn.append(nwDogFace(b), el('span', 'nw-dn', T('dog.' + b)), el('span', 'nw-used', n > 0 ? T('nw.used', { n }) : ''));
      btn.setAttribute('aria-label', T('dog.' + b) + (n > 0 ? ' · ' + T('nw.used', { n }) : ''));
      btn.addEventListener('click', () => nwSelect(b, false));
      box.append(btn);
    }
    nwSelect(nwBreed, false);
  }
  function nwSelect(b, focus) {
    if (!Lib.validBreed(b)) return;
    nwBreed = b;
    for (const x of $('nw-dogs').children) { const on = x.dataset.breed === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); x.tabIndex = on ? 0 : -1; if (on && focus) x.focus(); }
  }
  $('nw-dogs').addEventListener('keydown', (e) => { // 라디오 묶음: 화살표로 고른다
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = Lib.DOG_SUB.indexOf(nwBreed); const n = Lib.DOG_SUB.length;
    nwSelect(Lib.DOG_SUB[((i < 0 ? 0 : i) + d + n) % n], true);
  });
  function nwSetFolder(display) {
    $('nw-path').textContent = display || '';
    $('nw-pick').textContent = T(display ? 'nw.repick' : 'nw.pick');
    $('nw-pick').classList.toggle('primary', !display); // 아직 안 골랐으면 「폴더 고르기」가 첫 단추, 고른 뒤에는 「만들기」가 첫 단추
    $('nw-ok').classList.toggle('primary', !!display);
  }
  function nwFill(mode) {
    $('nw-title').textContent = T(mode === 'breed' ? 'breed.title' : 'nw.title');
    $('nw-folder-k').textContent = T('nw.folder'); $('nw-path').dataset.empty = T('nw.folder.none');
    $('nw-name-k').textContent = T('nw.name'); $('nw-name').placeholder = T('nw.name.ph');
    $('nw-dog-k').textContent = T('nw.dog'); $('nw-dog-hint').textContent = mode === 'breed' ? '' : T('nw.dog.hint'); $('nw-dog-hint').hidden = mode === 'breed';
    $('nw-ok').textContent = T(mode === 'breed' ? 'breed.ok' : 'nw.ok'); $('nw-kbd').textContent = T(mode === 'breed' ? 'breed.kbd' : 'nw.kbd');
    $('nw-folder-f').hidden = mode === 'breed'; $('nw-name-f').hidden = mode === 'breed';
    $('nw-folder-hint').textContent = T('nw.folder.default'); $('nw-folder-hint').hidden = true;
    $('nw-err').textContent = ''; $('nw-ok').disabled = false; $('nw-pick').disabled = false;
  }
  async function nwGetDefault() { // 마루 폴더 기본값: 경로 없이 표시용 문자열·이름·표만 받는다. 없으면 null
    let r = null; try { r = await window.maru.newWsDefault(); } catch (x) { r = null; }
    return r && r.ok && typeof r.token === 'string' && typeof r.display === 'string' ? r : null;
  }
  function nwApplyDefault(d) {
    nwToken = d.token; nwDefault = true; nwSetFolder(d.display); $('nw-folder-hint').hidden = false;
    const name = typeof d.name === 'string' ? d.name : '';
    if (!$('nw-name').value.trim() || $('nw-name').value === nwAutoName) $('nw-name').value = name; // 사용자가 직접 쓴 이름은 덮지 않는다
    nwAutoName = name;
  }
  async function openNewWs() {
    if (modalOpen() || nwBusy) return;
    tipsUsed('newchat'); // 새 채팅을 열었다(기능 소개)
    nwBusy = true; nwOpening = true; // 기본 폴더를 받는 동안 다른 창과 겹치지 않게 한다
    const d = await nwGetDefault();
    nwBusy = false; nwOpening = false;
    if (modalOpen()) return;
    nwMode = 'new'; nwToken = null; nwId = null; nwAutoName = ''; nwDefault = false;
    nwBreed = Lib.freeBreed(wsList); // 띠에서 가장 적게 쓰인 강아지를 미리 골라 둔다
    nwFill('new'); $('nw-under').textContent = T('nw.under'); $('nw-name').value = ''; nwSetFolder('');
    if (d) nwApplyDefault(d);
    nwPaintDogs(Lib.breedCounts(wsList));
    openModal($('dlg-newws'), d ? $('nw-ok') : $('nw-pick'), { closable: () => !nwBusy });
  }
  function openBreed(id) {
    const w = wsList.find((x) => x.id === id);
    if (!w || modalOpen() || nwBusy) return;
    nwMode = 'breed'; nwId = id; nwToken = null; nwBreed = Lib.validBreed(Lib.dogBreed(w)) ? Lib.dogBreed(w) : Lib.freeBreed(wsList.filter((x) => x.id !== id)); // 고르지 않은 마루 작업 공간(골든)은 넷 중 가장 적게 쓰인 것을 미리 고른다
    nwFill('breed'); $('nw-under').textContent = T('breed.under', { title: String(w.title || '') });
    nwPaintDogs(Lib.breedCounts(wsList.filter((x) => x.id !== id)));
    nwSetFolder(''); $('nw-ok').classList.add('primary');
    openModal($('dlg-newws'), $('nw-dogs').querySelector('.nw-dog.on') || $('nw-ok'), { closable: () => !nwBusy });
  }
  async function pickNewWsFolder() {
    if (nwBusy || nwMode !== 'new') return;
    nwBusy = true; $('nw-pick').disabled = true; $('nw-err').textContent = '';
    let r = null; try { r = await window.maru.newWsPick(); } catch (x) { r = null; }
    nwBusy = false; $('nw-pick').disabled = false;
    if (r && r.ok && typeof r.token === 'string' && typeof r.display === 'string') {
      nwToken = r.token; nwDefault = false; nwSetFolder(r.display); $('nw-folder-hint').hidden = true;
      const name = typeof r.name === 'string' ? r.name : '';
      if (!$('nw-name').value.trim() || $('nw-name').value === nwAutoName) $('nw-name').value = name; // 사용자가 직접 쓴 이름은 덮지 않는다
      nwAutoName = name;
      $('nw-ok').focus(); return; // 이제 Enter 한 번이면 만들어진다
    }
    if (!r || r.reason !== 'cancel') $('nw-err').textContent = T('nw.err.' + (r && ['dir', 'busy', 'max'].includes(r.reason) ? r.reason : 'fail'));
    $('nw-pick').focus();
  }
  async function submitNewWs() {
    if (nwBusy) return;
    if (nwMode === 'breed') {
      nwBusy = true; $('nw-ok').disabled = true;
      let res = null; try { res = await window.maru.setWsBreed(nwId, nwBreed); } catch (x) { res = null; }
      nwBusy = false; $('nw-ok').disabled = false;
      if (res && res.ok) { const id = nwId; closeModal($('dlg-newws')); await syncWs(); focusSubButton(id); return; }
      $('nw-err').textContent = T('breed.fail'); return;
    }
    if (!nwToken) { $('nw-err').textContent = T('nw.err.nofolder'); $('nw-pick').focus(); return; }
    nwBusy = true; $('nw-ok').disabled = true; $('nw-err').textContent = '';
    const send = async () => { try { return await window.maru.newWsCreate({ token: nwToken, title: $('nw-name').value, breed: nwBreed }); } catch (x) { return null; } };
    let res = await send();
    if (res && res.reason === 'expired' && nwDefault) { // 기본 폴더 표가 만료되면 기본값을 한 번 다시 받아 조용히 한 번 더 보낸다
      const d = await nwGetDefault();
      if (d) { nwToken = d.token; res = await send(); }
    }
    nwBusy = false; $('nw-ok').disabled = false;
    if (res && res.ok) { nwToken = null; closeModal($('dlg-newws')); await syncWs(); focusTerm(); return; }
    const reason = res && typeof res.reason === 'string' ? res.reason : 'fail';
    if (reason === 'expired' || reason === 'dir') { nwToken = null; nwDefault = false; nwSetFolder(''); $('nw-folder-hint').hidden = true; $('nw-pick').focus(); }
    $('nw-err').textContent = T('nw.err.' + (['expired', 'dir', 'busy', 'max'].includes(reason) ? reason : 'fail'));
  }
  $('nw-pick').addEventListener('click', pickNewWsFolder);
  $('nw-ok').addEventListener('click', submitNewWs);
  $('nw-cancel').addEventListener('click', () => { if (!nwBusy) closeModal($('dlg-newws')); });
  $('dlg-newws').addEventListener('keydown', (e) => { // Enter 는 어디서든 「만들기」(취소·폴더 고르기 단추 위에서는 그 단추)
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.target === $('nw-cancel') || e.target === $('nw-pick') || e.target === $('nw-ok')) return;
    e.preventDefault(); submitNewWs();
  });
  window.maru.onOpenNewWs(() => { if (nwOpening) return; if (modalOpen() || nwBusy) { flashNote(T('nw.err.busy')); return; } openNewWs(); }); // 열리는 중의 두 번째 누름은 알림 없이 무시한다. // 앱 메뉴 ⌘T·트레이 「새 작업 공간」
