'use strict';
// @MX:NOTE 렌더러 답변 화면 블록의 채우기 단추(선택지·next)와 Project 로 보내기 부분(renderer-read.js 다음에 실린다)
// @MX:SPEC docs/specs/surface-block.md
  function readTaReplace(text) { // 입력창의 글 전체를 바꾼다. 되돌리기(Cmd+Z) 기록에 남도록 execCommand 로 넣고, 안 되면 값을 바로 쓴다
    readLbFix = ''; // execCommand 가 input 처리기를 바로 부른다: 남아 있던 줄바꿈 고치기 표시가 보내기로 이어지지 않게 먼저 지운다
    readTa.focus(); let done = false;
    try { readTa.select(); done = document.execCommand('insertText', false, text) === true && readTa.value === text; } catch (x) { done = false; }
    if (!done) readTa.value = text;
  }
  function readFillUndo() { // 안내의 「되돌리기」: 바꿔 넣기 전의 글을 되살린다. 보내지 않는다
    if (readNoteKey !== 'fillswap' || readFillPrev === null || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const prev = readFillPrev; readFillPrev = null; readTaReplace(prev);
    readLastFill = ''; readNoteKey = ''; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 「되돌리기」를 눌렀다면 그 Enter 가 보내기로 이어지지 않게 채울 때와 같이 잠깐 막는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
  }
  // @MX:ANCHOR [surf-fill-btn] 단추가 입력창에 글을 채운다(보내지 않는다)
  // @MX:SPEC docs/specs/surface-block.md
  // @MX:WARN 여기서 보내기 IPC 를 부르지 않는다
  // @MX:REASON 부르면 모델이 쓴 글이 사용자 확인 없이 전송된다
  function readSurfFill(btn, text) { // 단추: 입력창에 글을 넣고 포커스만 준다. 보내는 함수와 보내기 IPC 는 부르지 않는다
    if (btn.disabled || btn.dataset.last !== '1' || modalOpen() || readSending || !activeId || activeId !== readCurId || readEl.hidden || readLock() !== '') return;
    const c = Lib.readCleanSend(text); if (!c.ok || c.text !== text) return; // 입력창이 보낼 때와 같은 정리를 한 번 더 거친다. 비거나, 정리한 글이 단추의 글과 다르면 채우지 않는다(보이는 글과 채우는 글이 같아야 한다)
    const plan = Lib.readFillPlan(readTa.value, c.text); if (plan === 'none') return;
    if (plan === 'same') { readTa.focus(); return; } // 이미 같은 글이다: 안내를 덮지 않는다
    const prev = readTa.value; const chained = readNoteKey === 'fillswap' && readFillPrev !== null && prev === readLastFill; const keep = Lib.readFillPrevNext(plan, prev, chained, readFillPrev);
    readTaReplace(c.text); // 글이 있어도 바꿔 넣는다. 첨부는 그대로 둔다. 쓰던 글은 안내의 「되돌리기」와 Cmd+Z 로 되찾는다
    readFillPrev = keep; readLastFill = c.text; readNoteKey = plan === 'swap' ? 'fillswap' : 'fillok'; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa(); renderReadInput(); // Enter 로 단추를 눌렀다면 그 Enter 의 keyup 이 올 때까지 입력창 Enter 는 보내지 않는다
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    window.maru.readMark('fill');
  }
  function readSurfBtn(text, cls, last) {
    const b = el('button', 'read-sb ' + cls); b.type = 'button';
    b.dataset.last = last ? '1' : '0'; b.disabled = true; // 켜짐 여부는 readSurfRefresh 가 맞춘다
    if (cls === 'opt') b.append(el('span', 'read-sb-t', text), surfSvgIcon(SURF_FILL_D)); else b.textContent = text; // 선택지: 오른쪽 끝에 "입력창에 채움" 아이콘
    b.addEventListener('click', () => readSurfFill(b, text));
    return b;
  }
  function readSurfRefresh() { // 마지막 답변의 단추만, 입력창이 글을 받을 수 있을 때만 누를 수 있다
    const ok = readCurOn && !readEl.hidden && !readSending && !readSurfHold && readLock() === '';
    for (const b of readList.querySelectorAll('.read-sb')) { const d = !(ok && b.dataset.last === '1'); if (b.disabled !== d) b.disabled = d; }
  }
  const readPrjAuto = new Set(); // Project 로 보내기 글을 저절로 채운 답변(key). 같은 답변을 다시 그려도 다시 채우지 않는다
  // Project 로 보내기(surface-block.md R15): 채울 명령 글을 그대로 보이고, 단추는 입력창에 채우기만 한다. Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다
  function readSurfProject(box, p, last, ctx) {
    // Project 로 보내기(surface-block.md): 채울 명령 글을 그대로 보이고, 단추는 입력창에 채우기만 한다. Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다
    const w = el('div', 'read-surf-ch read-surf-prj'); w.append(el('p', 'read-surf-q', T('read.surf.prj.title', { name: String(p.name) })));
    const r = typeof p.cmd === 'string' && p.cmd ? Lib.sendProjectCmd(String(p.link || ''), String(p.msg || '')) : null;
    if (!r || !r.ok || r.cmd !== p.cmd) { w.append(el('p', 'read-surf-prj-bad', T('read.surf.prj.bad.' + (['secret', 'long', 'link', 'cmd'].includes(p.bad) ? p.bad : 'empty')))); box.append(w); return; }
    w.append(el('code', 'read-surf-prj-c', r.cmd));
    const b = el('button', 'read-sb opt'); b.type = 'button'; b.dataset.last = last ? '1' : '0'; b.disabled = true; // 켜짐 여부는 readSurfRefresh 가 맞춘다
    b.append(el('span', 'read-sb-t', T('read.surf.prj.fill')), surfSvgIcon(SURF_FILL_D)); b.addEventListener('click', () => readSurfFill(b, r.cmd));
    w.append(b, el('p', 'read-surf-next-l', T('read.surf.prj.hint'))); box.append(w);
    // 방금 온 마지막 답변이고 입력창이 비어 있으면 한 번만 저절로 채운다(답변마다 한 번, 3분 안). 아니면 단추로 채운다
    const at = Number(ctx && ctx.ans); const k = ctx && ctx.key ? ctx.key : '';
    if (last && k && !readPrjAuto.has(k) && Number.isFinite(at) && Math.abs(Date.now() / 1000 - at) < 180) {
      setTimeout(() => { if (!b.isConnected || readPrjAuto.has(k) || readTa.value.trim() !== '') return; readSurfRefresh(); readSurfFill(b, r.cmd); if (readTa.value === r.cmd) { if (readPrjAuto.size > 200) readPrjAuto.clear(); readPrjAuto.add(k); } }, 0); // 실제로 채웠을 때만 표시한다: 그 순간 잠겨 있었으면 다음에 그릴 때 다시 해 본다
    }
  }
