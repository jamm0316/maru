'use strict';
// @MX:NOTE 렌더러 읽기 화면 부분(renderer-core.js 다음에 실린다)
// @MX:SPEC docs/specs/reading-view.md
  // ---- mermaid 그림(§31): 그림은 격리 프레임(sandbox 는 allow-scripts 만 준다) 안에만 있다. 메인은 프레임이 보낸 높이 수만 받는다 ----
  window.addEventListener('message', (ev) => {
    const d = ev.data; if (!d || typeof d !== 'object') return;
    if (Lib.mermaidReadyMsg(d)) { for (const x of mmMap.values()) if (x.frame.isConnected && ev.source === x.frame.contentWindow) { x.send(); break; } return; } // 프레임이 "준비됨"을 알림: 그 프레임에만 코드를 보낸다
    if (!Number.isInteger(d.id)) return;
    const e = mmMap.get(d.id); if (!e || !e.frame.isConnected || ev.source !== e.frame.contentWindow) return; // 우리가 만든 그 프레임의 응답만
    if (Lib.mermaidOpenMsg(d, e.id)) { if (!e.modal && typeof e.open === 'function') e.open(); return; } // 그림을 눌렀다: 모달 프레임이 아니고 이미 열려 있지 않을 때만 연다
    const r = Lib.mermaidReply(d, e.id); if (!r) return;
    if (r.ok) e.ok(r.height); else e.fail();
  });
  // 크게 보기 모달: 새 격리 프레임 하나(같은 약속, 코드와 fit:true 를 보낸다). 한 번에 하나만 열린다. 닫으면 프레임과 수신 항목을 없앤다
  function mmOpenModal(text, opener) {
    if (mmModal || typeof text !== 'string') return;
    const bd = $('dlg-mm'); const id = ++mmSeq;
    const dlg = el('div', 'dialog mm-modal'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', T('read.mm.modal.aria'));
    const head = el('div', 'mm-head'); const src = el('span', 'mm-src', T('read.mm.src')); src.setAttribute('aria-hidden', 'true');
    const warn = el('span', 'read-mm-warn', T('read.mm.fail')); warn.hidden = true; warn.setAttribute('role', 'status');
    const acts = el('div', 'read-mm-acts'); const cp = mmCopyBtn(text);
    const cl = el('button', 'read-mm-cp', T('read.mm.close')); cl.type = 'button';
    acts.append(cp, cl); head.append(src, warn, acts);
    const body = el('div', 'mm-body'); const wait = el('p', 'read-mm-wait', T('read.mm.wait'));
    const frame = document.createElement('iframe');
    frame.className = 'mm-frame'; frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer'); frame.setAttribute('title', T('read.mm.frame.aria')); frame.tabIndex = -1;
    frame.style.visibility = 'hidden';
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + ' mermaid'); pre.append(el('code', '', text)); pre.hidden = true;
    body.append(wait, frame, pre); dlg.append(head, body); bd.replaceChildren(dlg);
    let state = 'wait';
    const entry = {
      id, frame, timer: null, sent: false, modal: true,
      ok: () => { if (state !== 'wait') return; if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } state = 'ok'; wait.hidden = true; frame.style.visibility = ''; },
      fail: () => { if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } state = 'fail'; mmMap.delete(id); frame.remove(); wait.hidden = true; warn.hidden = false; pre.hidden = false; },
      send: () => {
        if (entry.sent || state === 'fail' || !frame.contentWindow) return;
        entry.sent = true;
        try { frame.contentWindow.postMessage({ id, code: text, colors: mmColors(), fit: true }, '*'); } catch (x) { entry.fail(); }
      },
    };
    mmMap.set(id, entry);
    frame.addEventListener('load', entry.send);
    entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait') entry.fail(); }, Lib.MERMAID_TIMEOUT_MS);
    const onBlur = () => { setTimeout(() => { if (mmModal && document.activeElement === frame) cl.focus(); }, 0); }; // 프레임 안을 눌러 포커스가 들어가면 Esc 가 부모에 오지 않는다: 닫기 단추로 되돌린다
    window.addEventListener('blur', onBlur);
    let down = false;
    bd.onmousedown = (e) => { down = e.target === bd; };
    bd.onclick = (e) => { const was = down; down = false; if (was && e.target === bd && mmModal) mmModal.close(); };
    const m = openModal(bd, cl, {
      close: () => {
        if (!mmModal) return;
        mmModal = null;
        window.removeEventListener('blur', onBlur); bd.onmousedown = null; bd.onclick = null;
        if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
        mmMap.delete(id); frame.remove(); bd.replaceChildren();
        closeModal(bd);
      },
    });
    if (opener) m.prev = opener;
    cl.addEventListener('click', () => { if (mmModal) mmModal.close(); });
    mmModal = { entry, close: () => m.close() };
    frame.src = 'maru-mm://frame/index.html';
  }
  function mmCopyBtn(text) { // 코드 복사 단추(그림 상자 머리줄과 모달이 같이 쓴다)
    const cp = el('button', 'read-mm-cp', T('read.code.copy')); cp.type = 'button'; cp.setAttribute('aria-label', T('read.code.copy.aria'));
    let timer = null;
    cp.addEventListener('click', async () => {
      let ok = false; try { ok = (await window.maru.readCopy(text)) === true; } catch { ok = false; }
      cp.textContent = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.classList.toggle('done', ok);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { cp.textContent = T('read.code.copy'); cp.classList.remove('done'); timer = null; }, 1500);
    });
    return cp;
  }
  function mmColors() { const o = {}; for (const k of Lib.MERMAID_COLOR_KEYS) o[k] = cssVar(k === 'or' ? '--accent' : '--' + k); return Lib.mermaidColors(o); }
  function readMermaid(b, key) {
    const text = b.text;
    const old = key ? mmBoxes.get(key) : null;
    if (old && !mmUsed.has(key)) { mmUsed.add(key); old.entry.reattach(); return old.w; } // 같은 열쇠: 지난 상자를 그대로 쓴다(그림·코드 선택, 크게 보기, 다 그린 상태가 남는다)
    const id = ++mmSeq;
    const w = el('div', 'read-code read-mm'); const head = el('div', 'read-mm-head');
    const tag = el('span', 'read-mm-lang', 'mermaid'); tag.setAttribute('aria-hidden', 'true');
    const warn = el('span', 'read-mm-warn', T('read.mm.fail')); warn.hidden = true; warn.setAttribute('role', 'status');
    const acts = el('div', 'read-mm-acts');
    const seg = el('div', 'read-mm-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', T('read.mm.view.aria'));
    const bDraw = el('button', 'read-mm-b on', T('read.mm.draw')); const bCode = el('button', 'read-mm-b', T('read.mm.code'));
    for (const x of [bDraw, bCode]) x.type = 'button';
    bDraw.setAttribute('aria-pressed', 'true'); bCode.setAttribute('aria-pressed', 'false');
    seg.append(bDraw, bCode);
    const cp = mmCopyBtn(text);
    const bigB = el('button', 'read-mm-cp', T('read.mm.big')); bigB.type = 'button';
    acts.append(seg, cp, bigB); head.append(tag, warn, acts);
    const stage = el('div', 'read-mm-stage'); const wait = el('p', 'read-mm-wait', T('read.mm.wait'));
    const frame = document.createElement('iframe');
    frame.className = 'read-mm-frame'; frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', T('read.mm.frame.aria')); frame.classList.add('off'); // 'off': 보이지 않아도 자리는 두어 프레임 안에서 크기를 잴 수 있게 한다
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + ' mermaid'); pre.append(el('code', '', text)); pre.hidden = true;
    const srcw = el('div', 'read-mm-srcw'); const srcTag = el('span', 'read-mm-src', T('read.mm.src')); srcTag.setAttribute('aria-hidden', 'true'); srcw.append(srcTag); // 출처 표지: 메인 문서의 요소다(프레임 안이 아니다). 스크롤 중에도 보이게 sticky
    stage.append(srcw, wait, frame, pre); w.append(head, stage);
    let mode = 'draw'; let h = 0; let state = 'wait'; // wait | ok | fail
    const MM_MAX_H = 480; // 상자 안 그림의 높이 상한(더 크게는 모달로)
    const setH = () => { frame.style.height = (h > 0 ? Math.min(h, MM_MAX_H) : 0) + 'px'; };
    const view = () => {
      const f = state === 'fail'; const showFrame = !f && mode === 'draw' && state === 'ok';
      frame.classList.toggle('off', !showFrame); srcw.hidden = !showFrame; wait.hidden = !(state === 'wait' && mode === 'draw'); pre.hidden = !(f || mode === 'code');
      warn.hidden = !f; seg.hidden = f; bigB.hidden = f || mode !== 'draw';
      bDraw.classList.toggle('on', mode === 'draw'); bCode.classList.toggle('on', mode === 'code');
      bDraw.setAttribute('aria-pressed', String(mode === 'draw')); bCode.setAttribute('aria-pressed', String(mode === 'code'));
      w.classList.toggle('mm-code', f || mode === 'code');
    };
    let again = false; // 상자를 새 목록으로 옮겨 프레임이 다시 실렸고, 아직 다시 그린 답이 오지 않았다
    const entry = {
      id, frame, timer: null, sent: false, // sent: 이 프레임 문서에 코드를 보냈는가. 프레임 문서가 새로 실리면(reattach) 다시 false
      ok: (hh) => { if (state === 'fail') return; if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } again = false; state = 'ok'; h = Math.min(hh, 20000); readFollow(() => { setH(); view(); }); },
      fail: () => { if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; } again = false; state = 'fail'; mmMap.delete(id); frame.remove(); view(); },
      reattach: () => { // 읽기 화면을 다시 그리며 이 상자가 새 목록으로 옮겨진다: 프레임이 다시 실리므로 ready 를 받으면 코드를 다시 보내고, 5초 한도를 다시 건다
        if (state === 'fail') return;
        entry.sent = false;
        if (state === 'ok') again = true;
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait' || again) entry.fail(); }, Lib.MERMAID_TIMEOUT_MS);
      },
    };
    mmMap.set(id, entry);
    if (key) { mmBoxes.set(key, { w, entry }); mmUsed.add(key); }
    entry.send = () => { // 코드는 프레임 문서마다 한 번: 프레임의 ready 를 받았을 때나 iframe 의 load 뒤, 먼저 오는 쪽
      if (entry.sent || state === 'fail' || !frame.contentWindow) return;
      entry.sent = true;
      try { frame.contentWindow.postMessage({ id, code: text, colors: mmColors() }, '*'); } catch (x) { entry.fail(); }
    };
    frame.addEventListener('load', entry.send);
    entry.timer = setTimeout(() => { entry.timer = null; if (state === 'wait') entry.fail(); }, Lib.MERMAID_TIMEOUT_MS); // 5초 안에 못 그리면 프레임을 버리고 코드로
    frame.src = 'maru-mm://frame/index.html';
    bDraw.addEventListener('click', () => { mode = 'draw'; view(); });
    bCode.addEventListener('click', () => { mode = 'code'; view(); });
    entry.text = text; entry.opener = bigB;
    entry.open = () => { if (state === 'ok' && mode === 'draw') mmOpenModal(text, bigB); }; // 그림 상자가 그림을 보이는 중일 때만(이미 모달이 열려 있으면 mmOpenModal 이 무시한다)
    bigB.addEventListener('click', () => { if (modalOpen()) return; mmOpenModal(text, bigB); });
    view();
    return w;
  }
  function readCode(b, ctx) {
    if (ctx && typeof ctx === 'object') { // mermaid: 한도 안이면 그림(§31). 한 답변에 6개까지
      const v = Lib.mermaidDrawVerdict(Object.assign({ t: 'code' }, b), ctx.mmDrawn || 0);
      if (v.draw) {
        const key = Lib.mermaidBoxKey(ctx.sess, ctx.ans, ctx.mmDrawn || 0, typeof b.text === 'string' ? b.text : '');
        ctx.mmDrawn = (ctx.mmDrawn || 0) + 1;
        const w = readMermaid(b, key); if (key && Array.isArray(ctx.mmKeys)) ctx.mmKeys.push(key); return w;
      }
    }
    const lang = typeof b.lang === 'string' ? b.lang.trim().slice(0, 40) : '';
    const w = el('div', 'read-code' + (lang ? ' has-lang' : ''));
    if (lang) { const l = el('span', 'read-code-lang', lang); l.setAttribute('aria-hidden', 'true'); w.append(l); }
    const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', T('read.code.aria') + (lang ? ' ' + lang : ''));
    const text = typeof b.text === 'string' ? b.text : '';
    pre.append(el('code', '', text)); w.append(pre);
    if (text.trim() !== '') { // 복사 단추: 블록의 글 그대로를 클립보드에 넣는다(main 이 쓴다). 다른 동작은 없다
      const cp = el('button', 'read-code-copy', T('read.code.copy')); cp.type = 'button'; cp.setAttribute('aria-label', T('read.code.copy.aria'));
      let timer = null;
      cp.addEventListener('click', async () => {
        let ok = false; try { ok = (await window.maru.readCopy(text)) === true; } catch { ok = false; }
        cp.textContent = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.classList.toggle('done', ok);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { cp.textContent = T('read.code.copy'); cp.classList.remove('done'); timer = null; }, 1500);
      });
      w.classList.add('has-copy'); w.append(cp);
    }
    return w;
  }
  // ---- 화면 블록(에이전트가 만든 화면): 점선 상자 안에 정해진 부품만 그린다. 글은 모두 textContent, 막대 폭만 계산한 숫자 퍼센트 ----
  // @MX:ANCHOR [surf-fill-btn] 단추가 입력창에 글을 채운다(보내지 않는다)
  // @MX:SPEC docs/specs/surface-block.md
  // @MX:WARN 여기서 보내기 IPC 를 부르지 않는다
  // @MX:REASON 부르면 모델이 쓴 글이 사용자 확인 없이 전송된다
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
  // ---- 읽기 화면의 아이콘·그래프(§25). 전부 SVG 를 createElementNS 로 만든다. 경로 데이터는 아래 상수만 쓰고 블록의 글은 textContent 로만 넣는다 ----
  const SVGNS = 'http://www.w3.org/2000/svg';
  const SURF_ICON_D = { // 24x24 선 아이콘. 이름은 Lib.SURF_ICONS 의 허용 목록과 같다
    sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
    cloud: 'M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18Z',
    rain: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M8 17l-1 3 M12 17l-1 3 M16 17l-1 3',
    snow: 'M12 2v20 M4 7l16 10 M20 7L4 17 M9 3.5l3 2.5 3-2.5 M9 20.5l3-2.5 3 2.5',
    storm: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M12 13l-3 5h4l-2 4',
    wind: 'M3 8h11a3 3 0 1 0-3-3 M3 12h16a3 3 0 1 1-3 3 M3 16h8',
    fog: 'M4 8h16 M3 12h14 M6 16h15 M9 20h8',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
    up: 'M12 19V5 M5 12l7-7 7 7', down: 'M12 5v14 M5 12l7 7 7-7', flat: 'M5 12h14',
    check: 'M5 12.5l4.5 4.5L19 7', warn: 'M12 3L2 20h20Z M12 10v5 M12 17.5v.5',
    clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7v5l3 2', calendar: 'M4 6h16v14H4Z M4 10h16 M8 3v4 M16 3v4',
    money: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5 M12 6.5V8 M12 16v1.5',
    home: 'M3 11l9-8 9 8 M5 10v10h14V10 M10 20v-6h4v6', user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
    file: 'M6 3h8l5 5v13H6Z M14 3v5h5 M9 13h6 M9 17h6', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z',
  };
  // @MX:WARN 블록의 글을 속성이나 HTML 문자열로 넣지 않고 textContent 로만 넣는다
  // @MX:REASON 넣으면 화면에 코드가 들어간다
  function svgEl(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k of Object.keys(attrs || {})) e.setAttribute(k, String(attrs[k]));
    if (text !== undefined) e.textContent = String(text);
    return e;
  }
  function surfSvgIcon(d, cls) {
    const s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    s.setAttribute('class', 'read-surf-ic' + (cls ? ' ' + cls : '')); s.append(svgEl('path', { d })); return s;
  }
  // @MX:ANCHOR [surf-icon-draw] 허용 목록의 아이콘만 SVG 로 만든다
  // @MX:SPEC docs/specs/surface-block.md
  function surfIcon(name, cls) { // 허용 목록 밖의 이름은 아이콘 없이(null)
    const n = Lib.surfIcon(name); if (!n || !Object.prototype.hasOwnProperty.call(SURF_ICON_D, n)) return null;
    return surfSvgIcon(SURF_ICON_D[n], cls);
  }
  const SURF_FILL_D = 'M9 10l-5 5 5 5 M20 4v7a4 4 0 0 1-4 4H4'; // 앱 안의 표시용(선택지 단추의 "입력창에 채움" 꺾인 화살표). 블록의 글로는 고를 수 없다
  function surfChartTable(p) { // 숫자가 아닌 값이 있어 그래프를 그리지 않을 때: 같은 데이터를 이름·값 두 열의 표로
    const cell = (v) => [{ s: 'text', v: String(v) }];
    return readTable({ head: [cell(T('read.surf.col.name')), cell(T('read.surf.col.value'))], align: ['left', 'left'], rows: (Array.isArray(p.rows) ? p.rows : []).map((r) => [cell(Array.isArray(r) ? r[0] : ''), cell(Array.isArray(r) ? r[1] : '')]) });
  }
  // @MX:ANCHOR [surf-chart] line 과 bars 그래프를 SVG 로 그린다
  // @MX:SPEC docs/specs/surface-block.md
  function surfChart(box, p) {
    const w = el('div', 'read-surf-gr');
    const unit = typeof p.unit === 'string' ? p.unit : ''; const title = typeof p.title === 'string' ? p.title : '';
    if (title || unit) { const h = el('p', 'read-surf-tt', title); if (unit) h.append(el('span', 'read-surf-un', (title ? ' · ' : '') + unit)); w.append(h); }
    const pts = Array.isArray(p.points) ? p.points.filter((q) => q && Number.isFinite(q.value)) : [];
    const ax = p.axis && Number.isFinite(p.axis.min) && Number.isFinite(p.axis.max) ? p.axis : null;
    if (p.fallback === true || !ax || pts.length < 2) { w.append(surfChartTable(p)); box.append(w); return; }
    const isBars = p.kind === 'bars'; const n = pts.length;
    const sf = (v) => Lib.surfFmtShort(v, lang); // 눈금·값 글자: 큰 수는 짧게. title 에는 줄이지 않은 값을 넣는다
    const ticks = (Array.isArray(ax.ticks) ? ax.ticks : []).filter((tk) => Number.isFinite(tk));
    const tw = (s) => Array.from(String(s)).reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 12.5 : 7.4), 0); // 12px 글자의 대략적 폭(한글은 넓다)
    let tickW = 0; for (const tk of ticks) tickW = Math.max(tickW, tw(sf(tk)));
    const W = 640; const H = 190; const L = Math.max(56, Math.ceil(tickW) + 14); const R = 12; const Tp = 14; const B = 32; const pw = W - L - R; const ph = H - Tp - B; // 왼쪽 여백은 가장 긴 눈금 글자에 맞춰 넓힌다
    const span = ax.max - ax.min || 1; const yv = (v) => Tp + (ax.max - v) / span * ph;
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (title || T('read.surf.chart')) + (unit ? ' (' + unit + ')' : '') });
    svg.setAttribute('class', 'read-surf-svg');
    for (const tk of ticks) {
      const y = yv(tk);
      svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'g-grid' }), svgEl('text', { x: L - 6, y: y + 4, class: 'g-tick', 'text-anchor': 'end' }, sf(tk)));
    }
    const xs = pts.map((q, k) => (isBars ? L + (k + 0.5) * pw / n : n > 1 ? L + 14 + k * (pw - 28) / (n - 1) : L + pw / 2));
    const y0 = yv(Math.min(Math.max(0, ax.min), ax.max));
    if (isBars) svg.append(svgEl('line', { x1: L, x2: W - R, y1: y0, y2: y0, class: 'g-base' }));
    const labels = (Array.isArray(p.labels) ? p.labels.filter((k) => Number.isInteger(k) && k >= 0 && k < n) : []);
    const gap = labels.length > 1 ? xs[labels[1]] - xs[labels[0]] : pw; const maxCh = Math.max(2, Math.floor(gap / 11));
    const cut = (s) => { const a = Array.from(String(s)); return a.length > maxCh ? a.slice(0, maxCh - 1).join('') + '…' : a.join(''); };
    const tip = (q) => q.name + ': ' + (typeof q.text === 'string' && q.text ? q.text : Lib.surfFmt(q.value)) + (unit ? ' ' + unit : '');
    if (isBars) {
      const bw = Math.min(48, pw / n * 0.62);
      pts.forEach((q, k) => {
        const y = yv(q.value); const top = Math.min(y, y0); const h = Math.max(1, Math.abs(y - y0));
        const r = svgEl('rect', { x: xs[k] - bw / 2, y: top, width: bw, height: h, rx: 2, class: 'g-bar' + (q.value < 0 ? ' neg' : '') }); r.append(svgEl('title', {}, tip(q))); svg.append(r);
        if (n <= 16) svg.append(svgEl('text', { x: xs[k], y: q.value < 0 ? top + h + 12 : top - 4, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value))); // 막대가 16개를 넘으면 값 글자는 없다(title 에는 있다)
      });
    } else {
      svg.append(svgEl('polyline', { points: pts.map((q, k) => xs[k].toFixed(1) + ',' + yv(q.value).toFixed(1)).join(' '), class: 'g-line' }));
      pts.forEach((q, k) => {
        const c = svgEl('circle', { cx: xs[k], cy: yv(q.value), r: 4, class: 'g-dot' }); c.append(svgEl('title', {}, tip(q))); svg.append(c);
        if (n <= 8) svg.append(svgEl('text', { x: xs[k], y: yv(q.value) - 9, class: 'g-val', 'text-anchor': 'middle' }, sf(q.value)));
      });
    }
    for (const k of labels) { // 이름표가 viewBox 를 넘으면 끝점은 끝 맞춤, 첫 이름표는 시작 맞춤
      const txt = cut(pts[k].name); const half = tw(txt) / 2;
      const anchor = xs[k] + half > W ? 'end' : xs[k] - half < 0 ? 'start' : 'middle';
      svg.append(svgEl('text', { x: xs[k], y: H - 10, class: 'g-x', 'text-anchor': anchor }, txt));
    }
    w.append(svg); box.append(w);
  }
  function surfRanges(box, p, items) {
    const mn = Number.isFinite(p.min) ? p.min : 0; const mx = Number.isFinite(p.max) ? p.max : 1; const span = mx - mn;
    const g = el('div', 'read-surf-rg');
    for (const s of items) {
      if (!s || !Number.isFinite(s.low) || !Number.isFinite(s.high)) continue;
      const r = el('div', 'read-surf-rr'); const lf = el('span', 'read-surf-rl'); const ic = surfIcon(s.icon); if (ic) lf.append(ic);
      lf.append(el('span', 'read-surf-rn', String(s.name)), el('span', 'read-surf-rv', String(s.lowText)));
      const tr = el('div', 'read-surf-rt'); tr.setAttribute('aria-hidden', 'true');
      const a = span > 0 ? (s.low - mn) / span : 0; const b = span > 0 ? (s.high - mn) / span : 1;
      const f = el('span', 'read-surf-rf'); f.style.left = (Math.min(1, Math.max(0, a)) * 100).toFixed(2) + '%'; f.style.width = Math.max(1.5, (Math.min(1, Math.max(0, b)) - Math.min(1, Math.max(0, a))) * 100).toFixed(2) + '%'; tr.append(f);
      r.append(lf, tr, el('span', 'read-surf-rv', String(s.highText))); g.append(r);
    }
    box.append(g);
  }
  // 상태 아이콘(§27). 경로는 코드 상수만. 블록의 글은 아이콘 모양을 고르지 못하고, 낱말은 Lib.surfTagKind·surfCheckState 의 허용 목록으로만 종류가 정해진다
  const SURF_STATE_D = {
    ok: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M8 12.5l3 3 5-6', no: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', skip: 'M7 12h10',
    pos: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M8 12.5l3 3 5-6', warn: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7.5v5 M12 16v.5',
    neg: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M9 9l6 6 M15 9l-6 6',
  };
  const SURF_CHEV_D = 'M6 9l6 6 6-6';
  function surfStateIcon(kind) { return surfSvgIcon(SURF_STATE_D[kind], 'st st-' + kind); }
  function surfChecks(box, items, ctx) { // check 묶음: 블록의 모든 check 를 모아 접는 머리줄(「확인」 + 개수) 아래에 둔다. 기본은 접힘. 머리줄은 앱이 만든 button 이다
    const list = items.filter((s) => s && Lib.surfCheckState(s.state) && typeof s.item === 'string' && s.item);
    if (!list.length) return;
    const key = String(ctx && ctx.key) + '#chk';
    const w = el('div', 'read-surf-fold read-surf-chk'); const bid = 'rsf-' + String(readSurfSeq++);
    const btn = el('button', 'read-surf-fold-h'); btn.type = 'button'; btn.setAttribute('aria-controls', bid);
    const cn = Lib.surfCheckCounts(list); const bits = [];
    if (cn.no > 0) bits.push(T('read.surf.chk.no', { n: cn.no }));
    if (cn.skip > 0) bits.push(T('read.surf.chk.skip', { n: cn.skip }));
    const tl = el('span', 'read-surf-fold-l'); tl.append(el('span', 'read-surf-sec-t', T('read.surf.chk.head')));
    const r = el('span', 'read-surf-fold-r'); r.append(el('span', 'read-surf-fold-n', bits.length ? bits.join(' · ') : T('read.surf.chk.all')), surfSvgIcon(SURF_CHEV_D, 'chev'));
    btn.append(tl, r);
    const bd = el('div', 'read-surf-fold-b'); bd.id = bid;
    const apply = () => { const o = readSurfOpen.has(key); btn.setAttribute('aria-expanded', String(o)); bd.hidden = !o; w.classList.toggle('open', o); };
    btn.addEventListener('click', () => { if (readSurfOpen.has(key)) readSurfOpen.delete(key); else { if (readSurfOpen.size > 500) readSurfOpen.clear(); readSurfOpen.add(key); } apply(); });
    const ul = el('ul', 'read-surf-chk-l');
    for (const s of list) {
      const st = Lib.surfCheckState(s.state); const li = el('li', 'read-surf-chk-i st-' + st); const ic = el('span', 'read-surf-chk-ic'); ic.append(surfStateIcon(st)); ic.title = T('read.surf.chk.' + st + '.t'); ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', T('read.surf.chk.' + st + '.t'));
      const tx = el('span', 'read-surf-chk-x'); tx.append(el('span', 'read-surf-chk-n', String(s.item))); if (s.basis) tx.append(el('span', 'read-surf-chk-b', String(s.basis)));
      li.append(ic, tx); ul.append(li);
    }
    bd.append(ul); apply(); w.append(btn, bd); box.append(w);
  }
  function surfWarns(box, ws) { // 연달은 warn 은 경고 상자 하나에 줄로: 줄마다 경고 아이콘 + 결과(굵게, 60자 넘으면 보통) + 조건(아래 줄)
    const w = el('div', 'read-surf-warn'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', T('read.surf.warn'));
    for (const p of ws) {
      if (!p || typeof p.text !== 'string' || !p.text) continue;
      const r = el('div', 'read-surf-warn-r'); const ic = surfIcon('warn'); const x = el('span', 'read-surf-warn-x');
      x.append(el('span', 'read-surf-warn-t' + (Lib.surfWarnBold(p.text) ? ' b' : ''), p.text)); if (typeof p.cond === 'string' && p.cond) x.append(el('span', 'read-surf-warn-c', p.cond));
      if (ic) r.append(ic); r.append(x); w.append(r);
    }
    if (w.childNodes.length) box.append(w);
  }
  function surfCardList(box, items) { // 상태 목록: 줄 하나 = 상태 아이콘 칸 + 이름 + 설명(+ 상태 낱말이 아닌 태그). 색은 아이콘에만
    const l = el('div', 'read-surf-cl' + (items.some((s) => s && Lib.surfTagKind(s.tag)) ? '' : ' noic')); // 상태 낱말 태그가 하나도 없으면 빈 아이콘 칸을 없앤다
    for (const s of items) {
      if (!s) continue; const tk = Lib.surfTagKind(s.tag); const r = el('div', 'read-surf-cli');
      const ic = el('span', 'read-surf-cli-i'); if (tk) { ic.append(surfStateIcon(tk)); ic.title = String(s.tag); ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', String(s.tag)); } else ic.setAttribute('aria-hidden', 'true'); // 상태가 없어도 칸은 둔다(열을 맞춘다)
      const d = el('span', 'read-surf-cli-d'); if (s.desc) d.append(document.createTextNode(String(s.desc)));
      if (s.tag && !tk) d.append(el('span', 'read-surf-cli-g', String(s.tag)));
      r.append(ic, el('span', 'read-surf-cli-n', String(s.title)), d); l.append(r);
    }
    box.append(l);
  }
  function readSurfPart(box, p, last, ctx) {
    if (!p || typeof p !== 'object') return;
    const items = Array.isArray(p.items) ? p.items : [];
    if (p.t === 'chart') { surfChart(box, p); return; }
    if (p.t === 'ranges') { surfRanges(box, p, items); return; }
    if (p.t === 'strips' && Lib.surfStripsList(items)) { // 작은 글이 긴 묶음: 칸 대신 줄 목록(아이콘 · 머리 · 값 · 작은 글 전체). 한 묶음 안에서 모양을 섞지 않는다
      const anyIc = items.some((s) => s && surfIcon(s.icon));
      const g = el('div', 'read-surf-cl read-surf-sl' + (anyIc ? '' : ' noic'));
      for (const s of items) {
        const r = el('div', 'read-surf-cli'); const i = el('span', 'read-surf-cli-i'); const ic = surfIcon(s.icon); if (ic) i.append(ic);
        r.append(i, el('span', 'read-surf-sl-h', String(s.head)), el('span', 'read-surf-cli-n', String(s.value)), el('span', 'read-surf-cli-d', s.sub ? String(s.sub) : '')); g.append(r);
      }
      box.append(g); return;
    }
    if (p.t === 'strips') {
      const g = el('div', 'read-surf-strips');
      for (const s of items) {
        const c = el('div', 'read-surf-strip'); c.append(el('span', 'read-surf-strip-h', String(s.head)));
        const ic = surfIcon(s.icon); if (ic) c.append(ic);
        c.append(el('span', 'read-surf-strip-v', String(s.value))); if (s.sub) c.append(el('span', 'read-surf-strip-s', String(s.sub))); g.append(c);
      }
      box.append(g); return;
    }
    if (p.t === 'stats') {
      const g = el('div', 'read-surf-stats'); g.style.setProperty('--n', String(Lib.surfStatCols(items.length))); // 열 수는 개수에 맞춘다(혼자 남는 칸이 없게)
      for (const s of items) {
        const wn = s.trend === 'warn'; // warn: 값은 --ink 그대로, 설명 줄에만 경고색과 경고 아이콘. up·down 은 설명 줄의 화살표만(색 없음)
        const c = el('div', 'read-surf-stat' + (wn ? ' st-warn' : '')); if (wn) c.append(el('span', 'read-surf-sr', T('read.surf.warn') + ': ')); // 화면 읽기 프로그램이 경고를 알 수 있게
        c.append(el('span', 'read-surf-stat-l', String(s.label)), el('span', 'read-surf-stat-v', String(s.value)));
        const tr = s.trend === 'up' || s.trend === 'down' ? s.trend : '';
        if (s.note || tr || wn) {
          const n = el('span', 'read-surf-stat-n' + (tr ? ' ' + tr : '')); if (wn) { const wi = surfIcon('warn'); if (wi) n.append(wi); } // 주의 줄 앞 경고 아이콘(설명이 비어도 아이콘만 그린다)
          if (tr) { n.append(surfIcon(tr), el('span', 'read-surf-sr', T('read.surf.' + tr) + ': ')); n.title = T('read.surf.' + tr); }
          if (s.note) { n.append(document.createTextNode(String(s.note))); n.title = (tr ? T('read.surf.' + tr) + ': ' : '') + String(s.note); } // 한 줄 말줄임: 전체 글은 title 속성에(문자열 대입). 증감 글을 덮지 않는다
          c.append(n);
        }
        g.append(c);
      }
      box.append(g);
    } else if (p.t === 'bars') {
      const g = el('div', 'read-surf-bars');
      for (const s of items) {
        const pct = Number.isFinite(s.value) && Number.isFinite(s.max) && s.max > 0 ? Math.round(Math.min(1, Math.max(0, s.value / s.max)) * 1000) / 10 : 0;
        const r = el('div', 'read-surf-bar'); const tr = el('div', 'read-surf-bar-t'); const f = el('span', 'read-surf-bar-f'); f.style.width = pct + '%'; tr.append(f); tr.setAttribute('aria-hidden', 'true');
        r.append(el('span', 'read-surf-bar-l', String(s.label)), tr, el('span', 'read-surf-bar-x', String(s.text))); g.append(r);
      }
      box.append(g);
    } else if (p.t === 'kv') {
      const gr = Lib.surfKvShort(items); // 값이 모두 짧으면 가로 3칸 격자(이름 위, 값 아래), 하나라도 길면 세로 목록
      const d = el('dl', 'read-surf-kv' + (gr ? ' grid' : ''));
      const dd = (s) => { const x = el('dd'); if (Lib.validOpenToken(s.o)) x.append(readPathBtn(String(s.v), s.o)); else x.textContent = String(s.v); return x; }; // 경로 글 하나뿐인 값은 미리보기 단추
      for (const s of items) { if (gr) { const c = el('div'); c.append(el('dt', '', String(s.k)), dd(s)); d.append(c); } else d.append(el('dt', '', String(s.k)), dd(s)); }
      box.append(d);
    } else if (p.t === 'checks') {
      surfChecks(box, items, ctx);
    } else if (p.t === 'note') {
      if (p.kind === 'warn') surfWarns(box, [p]); // 연달은 warn 은 readSurfParts 가 한 상자로 묶는다. 여기는 혼자 온 경우
      else { const nb = el('div', 'read-surf-note'); nb.append(el('p', 'read-surf-note-x', String(p.text))); box.append(nb); } // 상자는 블록 폭, 글 요소만 줄 길이를 제한한다
    } else if (p.t === 'table') {
      const w = el('div', 'read-surf-tb' + (Array.isArray(p.head) && p.head.length <= 3 ? ' fit' : '')); if (p.title) w.append(el('p', 'read-surf-tt', String(p.title)));
      w.append(readTable(p)); if (p.cut === true) w.append(el('p', 'read-note', T('read.cut'))); box.append(w); // 1부의 표 그리기 함수를 다시 쓴다
    } else if (p.t === 'choice') {
      const w = el('div', 'read-surf-ch'); w.append(el('p', 'read-surf-q', String(p.q)));
      const o = el('div', 'read-surf-opts' + (Lib.surfChoiceRow(p.options) ? ' row' : '')); for (const s of Array.isArray(p.options) ? p.options : []) if (typeof s === 'string' && s) o.append(readSurfBtn(s, 'opt', last));
      w.append(o); box.append(w);
    } else if (p.t === 'project') {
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
    } else if (p.t === 'section') {
      const h = el('div', 'read-surf-sec'); h.append(el('span', 'read-surf-sec-t', String(p.title))); if (p.desc) h.append(el('span', 'read-surf-sec-d', String(p.desc))); box.append(h); // 머리일 뿐 뒤의 부품을 감싸지 않는다
    } else if (p.t === 'cards') {
      if (Lib.surfCardsList(items)) { surfCardList(box, items); return; } // 설명이 길거나 5개 이상이면 상자 없는 상태 목록
      const g = el('div', 'read-surf-cards'); g.style.setProperty('--n', String(Lib.surfCardCols(items.length))); // 단추가 아니다: 클릭 처리·hover 없음
      for (const s of items) { const c = el('div', 'read-surf-card'); const tk = Lib.surfTagKind(s.tag); if (s.tag) c.append(el('span', 'read-surf-card-g' + (tk ? ' k-' + tk : ''), String(s.tag))); else { const e = el('span', 'read-surf-card-g'); e.setAttribute('aria-hidden', 'true'); c.append(e); } /* 태그가 없어도 자리 높이는 둔다 */ c.append(el('span', 'read-surf-card-t', String(s.title))); if (s.desc) c.append(el('span', 'read-surf-card-d', String(s.desc))); g.append(c); }
      box.append(g);
    } else if (p.t === 'text') box.append(el('p', '', String(p.text)));
  }
  const readPrjAuto = new Set(); // Project 로 보내기 글을 저절로 채운 답변(key). 같은 답변을 다시 그려도 다시 채우지 않는다
  const readSurfOpen = new Set(); // 펼친 closed 구역(답변 key + '#' + 부품 번호). 같은 답변을 다시 그려도 유지한다
  const readSurfDevOpen = new Set(); // 시험 전용(readsurfsteopen): 첫 closed 구역을 펼쳐 둔 답변
  // @MX:ANCHOR [surf-fold] closed 구역의 접는 머리줄과 몸통을 만든다
  // @MX:SPEC docs/specs/surface-block.md
  function surfFold(box, sec, body, k, ctx) { // 접는 머리줄은 앱이 만든 button. 블록의 글은 제목·설명·개수 글자만 정한다
    const key = ctx.key + '#' + k;
    const wrap = el('div', 'read-surf-fold'); const bid = 'rsf-' + String(readSurfSeq++);
    const btn = el('button', 'read-surf-fold-h'); btn.type = 'button'; btn.setAttribute('aria-controls', bid);
    const tl = el('span', 'read-surf-fold-l'); tl.append(el('span', 'read-surf-sec-t', String(sec.title))); if (sec.desc) tl.append(el('span', 'read-surf-sec-d', String(sec.desc)));
    let n = 0; for (const q of body) n += Lib.surfItemCount(q);
    const r = el('span', 'read-surf-fold-r'); r.append(el('span', 'read-surf-fold-n', n === 1 ? T('read.surf.count1') : T('read.surf.count', { n })), surfSvgIcon(SURF_CHEV_D, 'chev'));
    btn.append(tl, r);
    const bd = el('div', 'read-surf-fold-b'); bd.id = bid; readSurfParts(bd, body, ctx);
    const apply = () => { const o = readSurfOpen.has(key); btn.setAttribute('aria-expanded', String(o)); bd.hidden = !o; wrap.classList.toggle('open', o); };
    btn.addEventListener('click', () => { if (readSurfOpen.has(key)) readSurfOpen.delete(key); else { if (readSurfOpen.size > 500) readSurfOpen.clear(); readSurfOpen.add(key); } apply(); });
    apply(); wrap.append(btn, bd); box.append(wrap);
  }
  let readSurfSeq = 0;
  function readSurfParts(box, parts, ctx) { // 연달은 warn 은 상자 하나, closed 구역은 몸통을 접는다(몸통 끝은 Lib.surfFoldLen 이 다시 정한다)
    let k = 0;
    while (k < parts.length) {
      const p = parts[k]; let step = 1;
      try {
        if (p && p.t === 'note' && p.kind === 'warn') {
          const ws = []; while (k + ws.length < parts.length && parts[k + ws.length] && parts[k + ws.length].t === 'note' && parts[k + ws.length].kind === 'warn') ws.push(parts[k + ws.length]);
          surfWarns(box, ws); step = ws.length;
        } else if (p && p.t === 'section' && p.closed === true && Lib.surfFoldLen(parts, k) >= 1) {
          const len = Lib.surfFoldLen(parts, k); surfFold(box, p, parts.slice(k + 1, k + 1 + len), (ctx.base || 0) + k, ctx); step = len + 1;
        } else readSurfPart(box, p, ctx.last, ctx);
      } catch (x) { /* 이 부품만 건너뛴다 */ }
      k += step;
    }
  }
  function readSurfSrcHead() { // 출처 표지가 든 머리(답변 블록과 살아 있는 화면이 같이 쓴다)
    const head = el('div', 'read-surf-head'); head.append(el('p', 'read-surf-src', T('read.surf.src'))); return head;
  }
  // @MX:ANCHOR [surf-render] 부품 목록을 DOM 으로 그리는 입구
  // @MX:SPEC docs/specs/surface-block.md
  function readSurface(host, b, ctx) {
    const box = el('div', 'read-surf'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('read.surf.aria'));
    { // 출처 표지는 한 번만: 블록 맨 위 왼쪽, 제목 위. 화면 읽기 프로그램에는 상자의 aria-label 이 전한다
      const head = readSurfSrcHead();
      if (typeof b.title === 'string' && b.title) head.append(el('h3', 'read-surf-title', b.title)); box.append(head);
    }
    if (typeof b.sub === 'string' && b.sub) { const sp = el('p', 'read-surf-sub'); if (Lib.validOpenToken(b.subO)) sp.append(readPathBtn(b.sub, b.subO)); else sp.textContent = b.sub; box.append(sp); } // 경로 글 하나뿐인 sub 는 미리보기 단추(main 이 토큰을 붙였을 때만)
    const allParts = Array.isArray(b.parts) ? b.parts : [];
    const chk = allParts.filter((q) => q && q.t === 'checks' && Array.isArray(q.items)).flatMap((q) => q.items);
    const parts = allParts.filter((q) => !(q && q.t === 'checks')); // check 는 쓴 자리에 그리지 않는다. 모아서 근거 뒤, 끝의 선택지 앞에 접어 둔다
    let cut = parts.length;
    while (cut > 0 && parts[cut - 1] && parts[cut - 1].t === 'choice') cut--;
    ctx = Object.assign({}, ctx);
    if (readDevSteOpen && ctx.last && !readSurfDevOpen.has(ctx.key)) { readSurfDevOpen.add(ctx.key); const i0 = parts.findIndex((q) => q && q.t === 'section' && q.closed === true && Lib.surfFoldLen(parts, parts.indexOf(q)) >= 1); if (i0 >= 0) readSurfOpen.add(ctx.key + '#' + i0); }
    readSurfParts(box, parts.slice(0, cut), ctx);
    if (chk.length) { try { surfChecks(box, chk, ctx); } catch (x) { /* 확인 묶음만 건너뛴다 */ } }
    if (cut < parts.length) readSurfParts(box, parts.slice(cut), Object.assign({}, ctx, { base: cut }));
    const nx = (Array.isArray(b.next) ? b.next : []).filter((s) => typeof s === 'string' && s);
    if (nx.length) { const w = el('div', 'read-surf-nextw'); w.append(el('p', 'read-surf-next-l', T('read.surf.nextnote'))); const r = el('div', 'read-surf-next'); for (const s of nx) r.append(readSurfBtn(s, 'nx', ctx.last)); w.append(r); box.append(w); }
    host.append(box);
    if (ctx.last && ctx.key && !readSurfSeen.has(ctx.key)) { if (readSurfSeen.size > 500) readSurfSeen.clear(); readSurfSeen.add(ctx.key); window.maru.readMark('surf'); } // 그린 횟수(답변마다 한 번, 내용은 보내지 않는다)
  }
  // ---- 살아 있는 화면(maru-surf/1, docs/specs/live-surface.md): main 이 턴마다 보낸 서피스를 부품·항목 키로 맞춰 그린다. 글은 textContent 로만 ----
  let readLiveSurf = []; // main 이 보낸 턴별 서피스 [{ at(그 턴의 질문 시각), snap }]
  let readLiveSig = ''; // 마지막으로 그린 내용의 직렬화(같으면 아무것도 하지 않는다)
  const readLiveRoots = new Map(); // 질문 시각 -> 그 턴의 상자(readRender 가 같은 노드를 다시 쓴다)
  const LIVE_STATES = ['wait', 'run', 'ok', 'fail', 'skip', 'unk'];
  const LIVE_UNK_D = 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z';
  function readLiveIcon(state, fade) {
    const w = el('span', 'read-live-ic' + (fade ? ' fade' : '')); w.setAttribute('aria-hidden', 'true');
    let ic = null;
    if (state === 'run') ic = el('span', 'read-live-ring');
    else if (state === 'ok') ic = surfIcon('check', 'st-ok');
    else if (state === 'fail') ic = surfIcon('warn', 'st-neg');
    else if (state === 'skip') ic = surfIcon('flat', 'st-skip');
    else if (state === 'unk') ic = surfSvgIcon(LIVE_UNK_D, 'st-no');
    else ic = surfIcon('clock', 'st-wait');
    if (ic) w.append(ic);
    return w;
  }
  function readLiveItemEl(it, fade) {
    const st = LIVE_STATES.includes(it.state) ? it.state : 'wait';
    const li = el('li', 'read-live-it st-' + st);
    li.setAttribute('aria-label', String(it.label) + ', ' + T('read.live.state.' + st));
    li.append(readLiveIcon(st, fade));
    const tx = el('span', 'read-live-tx'); tx.append(el('span', 'read-live-lb', String(it.label)));
    if (typeof it.note === 'string' && it.note) tx.append(el('span', 'read-live-nt', it.note));
    if (st === 'unk') tx.append(el('span', 'read-live-nt', T('read.live.unk')));
    li.append(tx);
    return li;
  }
  // 처음 놓이는 부품의 짜임 연출(live-surface.md R9): 실제 자리에 점선 윤곽과 실제 크기 「W × H」를 240ms 먼저 보이고, 내용이 320ms 에 걸쳐 채워지며 윤곽이 사라진다. 부품마다 40ms 씩 늦추되 300ms 까지. 움직임을 줄인 설정이면 윤곽 없이 바로 놓는다
  let readLiveDraftN = 0; // 한 번 채울 때 처음 놓이는 부품의 순번(서피스가 여럿이어도 40ms 씩 이어진다)
  function readLiveDraft(m, i) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dd = 240 + Math.min(i * 40, 300); m.classList.add('read-live-draft');
    for (const c of Array.from(m.childNodes)) if (c.nodeType === 3 && c.textContent.trim()) { const sp = el('span', '', c.textContent); m.replaceChild(sp, c); } // 글만 있는 부품(note 등)도 떠오르게 글을 감싼다
    for (const c of m.querySelectorAll('.read-live-in')) c.classList.remove('read-live-in'); // 안쪽 노드는 부품과 함께 채워진다 m.style.setProperty('--dd', dd + 'ms');
    const ol = el('span', 'read-live-ol'); ol.setAttribute('aria-hidden', 'true'); const lab = el('span', ''); ol.append(lab); m.append(ol);
    requestAnimationFrame(() => { const r = m.getBoundingClientRect(); if (r.width > 0) lab.textContent = Math.round(r.width) + ' × ' + Math.round(r.height); });
    let gone = false; const end = () => { if (gone) return; gone = true; ol.remove(); m.classList.remove('read-live-draft'); m.style.removeProperty('--dd'); };
    ol.addEventListener('animationend', end); ol.addEventListener('animationcancel', end); setTimeout(end, dd + 900); // 화면 밖이라 애니메이션이 안 끝나도 걷는다
  }
  // 키 붙은 자식을 맞춘다: 직렬화 값(sig)이 그대로인 노드는 건드리지 않고, 바뀐 노드만 새로 만들어 바꾼다. 컨테이너(kids)는 노드를 두고 안쪽만 맞춘다
  function readLiveSync(parent, want, fade) {
    const have = new Map(); for (const c of Array.from(parent.children)) if (c._lk) have.set(c._lk, c);
    const out = []; const inDraft = !!(parent.closest && parent.closest('.read-live-draft')); // 윤곽은 부품(p:)에만. 서피스 틀(s:)은 연출 없이, 그 밖의 새 노드(제목·항목)는 떠오름. 연출 중인 부품 안은 부품과 함께 채워진다
    for (const w of want) {
      let n = have.get(w.key);
      if (n && w.kids) w.kids(n);
      else if (!n || n._ls !== w.sig) { const m = w.make(fade && !!n); m._lk = w.key; m._ls = w.sig; if (w.kids) w.kids(m); if (fade && !inDraft && !n && m.classList) { if (w.key.startsWith('p:')) readLiveDraft(m, readLiveDraftN++); else if (!w.key.startsWith('s:')) m.classList.add('read-live-in'); } n = m; } // 갱신 중에 처음 놓이는 부품은 윤곽 → 채움 한 번(live-surface.md R9). 있던 노드 교체는 아이콘 페이드만
      out.push(n);
    }
    const keep = new Set(out); for (const c of Array.from(parent.children)) if (!keep.has(c) && !c.classList.contains('read-live-ol')) c.remove(); // 윤곽(연출 중)은 남긴다
    let cur = parent.firstChild;
    for (const n of out) { if (n === cur) cur = cur.nextSibling; else parent.insertBefore(n, cur); }
  }
  // @MX:ANCHOR [live-surf-fill] 한 턴의 서피스를 부품·항목 키로 맞춰 그린다(바뀐 항목만 교체)
  // @MX:SPEC docs/specs/live-surface.md
  const readLiveChkSeen = new Set(); // 살아 있는 서피스의 check 는 처음 그릴 때 한 번 펼친다(진행 상황이 보이게). 사용자가 접으면 그대로 둔다
  function readLiveFill(root, snap, fade, at) {
    readLiveDraftN = 0;
    const surfs = snap && Array.isArray(snap.surfaces) ? snap.surfaces : [];
    const wantS = surfs.map((sf) => ({
      key: 's:' + sf.s, sig: 'c',
      make: () => el('div', 'read-live-s'),
      kids: (sn) => {
        const wp = [];
        if (sf.title) wp.push({ key: 'title', sig: sf.title, make: () => el('h3', 'read-live-title', sf.title) });
        for (const p of Array.isArray(sf.parts) ? sf.parts : []) {
          if (p.t === 'steps') {
            wp.push({
              key: 'p:' + p.t + ':' + p.id, sig: 'c',
              make: () => { const d = el('div', 'read-live-steps'); return d; },
              kids: (pn) => {
                if (!pn._k) { pn._k = true; pn.append(el('p', 'read-live-pt'), el('ul', 'read-live-list')); }
                const tt = pn.querySelector(':scope > .read-live-pt'); if (tt.textContent !== (p.title || '')) tt.textContent = p.title || '';
                tt.hidden = !p.title;
                const ul = pn.querySelector(':scope > .read-live-list'); ul.setAttribute('role', 'list');
                readLiveSync(ul, (Array.isArray(p.items) ? p.items : []).map((it) => ({ key: 'i:' + it.id, sig: JSON.stringify([it.state, it.label, it.note || '']), make: (f) => readLiveItemEl(it, f) })), fade);
              },
            });
          } else if (p.t === 'note') {
            wp.push({ key: 'p:' + p.t + ':' + p.id, sig: p.text, make: () => el('p', 'read-live-note', p.text) });
          } else {
            const v = Lib.surfLiveView(p); // 기존 화면 블록의 부품 객체로 바꿔 readSurfPart 가 그린다(같은 모양). 직렬화가 바뀐 부품만 새로 만든다
            if (v) wp.push({ key: 'p:' + p.t + ':' + p.id, sig: JSON.stringify(p), make: () => { const d = el('div', 'read-live-p t-' + p.t); const k = 'live:' + String(at) + ':' + sf.s + ':' + p.id; if (p.t === 'check' && !readLiveChkSeen.has(k)) { readLiveChkSeen.add(k); readSurfOpen.add(k + '#chk'); } try { readSurfPart(d, v, false, { last: false, key: k }); } catch (x) { /* 이 부품만 건너뛴다 */ } return d; } });
          }
        }
        readLiveSync(sn, wp, fade);
      },
    }));
    if (!root._k) { root._k = true; root.append(readSurfSrcHead(), el('div', 'read-live-body')); }
    readLiveSync(root.lastChild, wantS, fade);
  }
  function readLiveRootFor(at) {
    let r = readLiveRoots.get(at);
    if (!r) { r = el('div', 'read-surf read-live'); r.setAttribute('role', 'group'); r.setAttribute('aria-label', T('read.surf.aria')); readLiveRoots.set(at, r); }
    return r;
  }
  function readLiveTurnEl(at) { // readRender 가 그 턴의 자리에 넣을 상자(없으면 null)
    const t = readLiveSurf.find((x) => x.at === at);
    if (!t) return null;
    const r = readLiveRootFor(at); const fresh = readLiveFresh.delete(at); readLiveFill(r, t.snap, fresh, at); return r; // 새 턴의 첫 서피스는 짜임 연출(fresh). 처음 연 화면은 연출 없이
  }
  const readLiveFresh = new Set(); // 이미 열려 있던 화면에 새로 생긴 턴의 질문 시각(readRender 가 그릴 때 한 번 쓰고 비운다)
  function readLiveSet(raw) { // talk:get 의 surf 를 받는다. 턴 목록이 같으면 상자 안만 맞추고, 달라지면 readRender 로 자리를 다시 정한다
    const arr = Array.isArray(raw) ? raw.filter((x) => x && typeof x === 'object' && Number.isFinite(x.at) && x.snap && Array.isArray(x.snap.surfaces)).slice(-20) : [];
    const sig = JSON.stringify(arr);
    if (sig === readLiveSig) return;
    const sameTurns = arr.length === readLiveSurf.length && arr.every((x, i) => x.at === readLiveSurf[i].at) && arr.every((x) => { const r = readLiveRoots.get(x.at); return r && r.isConnected; });
    const near = readEl.hidden ? false : readNearBottom();
    const prevFold = readLiveFold; readLiveFold = Lib.buildSigFold(readLiveFold, sig); // 처음 받은 값은 기준선: 신호로 세지 않고 시각도 올리지 않는다
    const prevSurf = readLiveSurf; readLiveSig = sig; readLiveSurf = arr; if (readLiveFold.n !== prevFold.n) readLiveChangedAt = Date.now(); // 서피스가 바뀐 것도 일이 움직인 신호다(작업 중 칸의 조용함 판정)
    if (!sameTurns) { readLiveFresh.clear(); if (prevFold.base) for (const x of arr) if (!prevSurf.some((q) => q.at === x.at)) readLiveFresh.add(x.at); readRender(); readLiveFresh.clear(); return; }
    for (const x of arr) { try { readLiveFill(readLiveRoots.get(x.at), x.snap, true, x.at); } catch (e) { /* 이 턴만 건너뛴다 */ } }
    if (near) readBody.scrollTop = readBody.scrollHeight;
  }
  function readBlock(host, b, ctx) {
    if (!b || typeof b !== 'object') return;
    const t = b.t;
    if (t === 'surface') { readSurface(host, b, ctx || { last: false, key: '' }); return; }
    if (t === 'h') { const lv = b.level === 1 || b.level === 2 ? b.level : 3; const h = el('h' + (lv + 2), 'read-h read-h' + lv); readInl(h, b.inl); host.append(h); }
    else if (t === 'ul' || t === 'ol') host.append(readListEl(b, 0));
    else if (t === 'quote') { const q = el('blockquote', 'read-quote'); for (const ln of Array.isArray(b.lines) ? b.lines : [b.inl]) { const d = el('div', Array.isArray(ln) && ln.length ? 'read-quote-l' : 'read-quote-gap'); if (Array.isArray(ln)) readInl(d, ln); q.append(d); } host.append(q); }
    else if (t === 'hr') host.append(el('hr', 'read-hr'));
    else if (t === 'table') host.append(readTable(b));
    else if (t === 'code') host.append(readCode(b, ctx));
    else if (Array.isArray(b.inl)) { const p = el('p'); readInl(p, b.inl); host.append(p); } // 문단과 모르는 종류
    else return;
    if (b.cut === true) host.append(el('p', 'read-note', T('read.cut')));
  }
  function readAskedEl(m) { // 답한 질문의 자리: 질문과 고른 답(훅이 기록 파일에 남긴 표지). 글은 textContent 로만 그린다
    const d = el('div', 'read-asked'); d.setAttribute('role', 'group'); d.setAttribute('aria-label', T('read.asked.title'));
    d.append(el('div', 'read-asked-h', T('read.asked.title')));
    for (const x of m.qa.slice(0, 4)) {
      const row = el('div', 'read-asked-row');
      row.append(el('div', 'read-asked-q', String(x.q)), el('div', 'read-asked-a', String(x.a)));
      d.append(row);
    }
    return d;
  }
  // @MX:ANCHOR [read-relay] 마루가 세션에 넣은 내용의 접힌 한 줄(전달 표지)
  // @MX:SPEC docs/specs/reading-view.md
  const readRelayOpen = new Set(); // 펼쳐 둔 전달 표지(시각+첫 글). 다시 그려도 접히지 않게
  function readRelayEl(m) { // 마루가 세션에 넣은 결정·기억 바뀜(R48): 기본 접힌 한 줄. 글은 textContent 로만 그린다. 반응·답글 단추 없음
    const items = m.items.slice(0, 8);
    const key = String(m.at) + ':' + String(items[0].t).slice(0, 40);
    const d = el('details', 'read-relay'); d.open = readRelayOpen.has(key);
    d.append(el('summary', 'read-relay-h', T('read.relay.head', { n: items.length + (Number.isInteger(m.more) && m.more > 0 ? m.more : 0) })));
    d.append(el('div', 'read-relay-note', T('read.relay.note')));
    for (const x of items) d.append(el('div', 'read-relay-row', T('read.relay.k.' + x.k) + ' · ' + String(x.t)));
    if (Number.isInteger(m.more) && m.more > 0) d.append(el('div', 'read-relay-row', T('read.relay.more', { n: m.more })));
    d.addEventListener('toggle', () => { if (d.open) readRelayOpen.add(key); else readRelayOpen.delete(key); if (readRelayOpen.size > 200) readRelayOpen.clear(); });
    return d;
  }
  function readMarkEl(m) { // 압축이 일어난 자리의 구분 줄(훅이 기록 파일에 남긴 표지). 글은 textContent 로만 그린다
    if (m && m.kind === 'ask' && Array.isArray(m.qa)) return readAskedEl(m);
    if (m && m.kind === 'relay' && Array.isArray(m.items) && m.items.length) return readRelayEl(m);
    const d = el('div', 'read-mark'); d.append(el('span', 'read-mark-t', T(m && m.trigger === 'manual' ? 'read.mark.manual' : 'read.mark.auto')));
    return d;
  }
  // ---- 말풍선의 그림: 글의 [Image #N] 마다 main 에 작은 그림을 묻는다. main 이 준 data:image/png 글만 img.src 에 넣는다 ----
  const readImgs = new Map(); // "<작업 공간 id>:<말풍선 시각>:<번호>" -> data: 글 | { no: 적은 시각(초) }(없음) | Promise(묻는 중)
  const readImgKey = (at, n) => readCurId + ':' + String(at) + ':' + n;
  const readImgOk = (res) => !!res && res.ok === true && typeof res.url === 'string' && res.url.length <= Lib.READ_IMG_URL_MAX && READ_THUMB_RE.test(res.url);
  function readImgGet(at, n) { // -> data: 글 | false(없다고 기억하는 중) | null(모름)
    const key = readImgKey(at, n); const v = readImgs.get(key); if (typeof v === 'string') return v;
    if (!v || v instanceof Promise) return null;
    if (Lib.readImgNoKeep(Number(at), v.no, Date.now() / 1000)) return false; // 방금 보낸 글의 「없음」은 잠깐만 기억한다(기록에 아직 안 쓰였을 수 있다)
    readImgs.delete(key); return null;
  }
  function readImgAsk(at, n) {
    const key = readImgKey(at, n); const have = readImgGet(at, n); if (have !== null) return Promise.resolve(have); const cur = readImgs.get(key); if (cur instanceof Promise) return cur;
    const id = readCurId;
    const job = (async () => {
      for (let i = 0; i < 6; i++) { // main 이 바쁘면(retry) 조금 뒤 다시 묻는다
        let res = null; try { res = await window.maru.readImg(id, n, at, false); } catch (x) { res = null; }
        if (readImgOk(res)) return res.url;
        if (!(res && res.retry === true)) return false;
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
      return null; // 끝내 바빴다: 기억하지 않고 다음에 다시 묻는다
    })().then((v) => { if (v === null) readImgs.delete(key); else { if (readImgs.size >= 200) readImgs.delete(readImgs.keys().next().value); readImgs.set(key, v === false ? { no: Date.now() / 1000 } : v); } return v; });
    readImgs.set(key, job); return job;
  }
  function readImgEl(at, n) {
    const b = el('button', 'read-q-img'); b.type = 'button'; b.dataset.att = 'i' + n; b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-label', T('read.qimg.aria', { n }));
    const put = (url) => { const im = el('img'); im.draggable = false; im.alt = ''; im.src = url; b.replaceChildren(im); b.hidden = false; };
    const have = readImgGet(at, n);
    if (typeof have === 'string') put(have);
    else { b.hidden = true; readImgAsk(at, n).then((v) => { if (typeof v === 'string' && b.isConnected) readFollow(() => put(v)); else if (v === false && b.isConnected) { const row = b.parentNode; b.remove(); if (row && !row.firstChild) row.remove(); } }); } // 올 때까지 자리를 차지하지 않는다
    b.addEventListener('click', () => openReadImg(at, n, b));
    return b;
  }
  let readImgSeq = 0;
  async function openReadImg(at, n, from) { // 크게 보기: 작은 그림을 먼저 보이고 큰 그림이 오면 바꾼다
    if (modalOpen()) return;
    const small = readImgGet(at, n); if (typeof small !== 'string') return;
    const seq = ++readImgSeq; const im = $('ri-img'); const id = readCurId;
    $('ri-title').textContent = T('read.qimg.title', { n }); $('ri-note').textContent = ''; im.alt = T('read.qimg.title', { n }); im.src = small;
    openModal($('dlg-readimg'), $('ri-close'), { close: closeReadImg }); readAttFrom(from);
    let res = null; try { res = await window.maru.readImg(id, n, at, true); } catch (x) { res = null; }
    if (seq !== readImgSeq || $('dlg-readimg').hidden) return;
    if (readImgOk(res)) { im.src = res.url; if (Number.isInteger(res.w) && Number.isInteger(res.h)) $('ri-title').textContent = T('read.qimg.title', { n }) + ' · ' + res.w + '×' + res.h; }
    else $('ri-note').textContent = T('read.qimg.fail');
  }
  function closeReadImg() { readImgSeq++; closeModal($('dlg-readimg')); $('ri-img').removeAttribute('src'); readAttBack(); } // 단추와 Esc 가 같은 길로 닫는다
  $('ri-close').addEventListener('click', closeReadImg);
  function openReadPaste(label, text, from) { // 붙여넣은 글 전체 보기(읽기 전용). 글은 textContent 로만 넣는다
    if (modalOpen()) return;
    $('rp-title').textContent = label; $('rp-text').textContent = text; $('rp-text').scrollTop = 0;
    openModal($('dlg-readpaste'), $('rp-close'), { close: closeReadPaste }); readAttFrom(from);
  }
  // 창을 연 단추를 기억한다. 창이 열린 동안 말풍선을 다시 그리면 단추가 새로 생기므로, 닫을 때 같은 말풍선의 같은 단추를 다시 찾는다
  let readPasteFrom = null;
  function readAttFrom(from) { const q = from && from.closest ? from.closest('.read-item.q') : null; readPasteFrom = from ? { el: from, id: readCurId, q: q ? q.dataset.q || '' : '', att: from.dataset.att || '' } : null; }
  function readAttBack() {
    const f = readPasteFrom; readPasteFrom = null; if (!f) return;
    let t = f.el && f.el.isConnected ? f.el : null;
    if (!t && f.id === readCurId && f.q && f.att) for (const w of readList.querySelectorAll('.read-item.q')) if (w.dataset.q === f.q) { for (const b of w.querySelectorAll('.read-q-atts button')) if (b.dataset.att === f.att && !b.hidden) t = b; break; }
    if (t) t.focus();
  }
  function closeReadPaste() { closeModal($('dlg-readpaste')); $('rp-text').textContent = ''; readAttBack(); }
  $('rp-close').addEventListener('click', closeReadPaste);
  // 말풍선 아래 줄(R42): 복사 단추, 반응 단추, 반응 칩. 사용자의 반응은 이 맥의 localStorage 에만 둔다(세션에 보내지 않는다). 마루의 반응은 답변의 표지 줄에서 온다(lib readReactOf)
  let readReacts = null;
  const readReactsGet = () => { if (!readReacts) { readReacts = {}; if (colsStore) { try { readReacts = Lib.readReactLoad(localStorage.getItem(Lib.READ_REACT_KEY)); } catch (x) { readReacts = {}; } } } return readReacts; };
  function readReactSet(key, emoji, ans) {
    readReacts = Lib.readReactToggle(readReactsGet(), key, emoji);
    if (colsStore) { try { localStorage.setItem(Lib.READ_REACT_KEY, JSON.stringify(readReacts)); } catch (x) { /* 저장 실패해도 이번 실행에서는 그대로 */ } }
    const now = readReacts[key] || '';
    // 답변(ans: 그 답의 시각과 작업 공간)에 단 반응만 회고용 기록에 남긴다(reading-view R47). 사용자 질문에 단 반응은 남기지 않는다
    if (ans && window.maru && typeof window.maru.readReact === 'function') { try { window.maru.readReact(ans.id, ans.at, now).catch(() => {}); } catch (x) { /* 기록 실패해도 화면은 그대로 */ } }
    return now;
  }
  const READ_ACT_ICON_D = { // 말풍선 위 단추 줄의 24x24 선 아이콘(앱 안의 표시용)
    react: 'M20.9 11.3A9 9 0 1 1 12.7 3.03 M8.5 14.5a4.5 4.5 0 0 0 7 0 M9 9.5h.01 M15 9.5h.01 M19 2v6 M16 5h6',
    reply: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    copy: 'M9 9h11v11H9Z M5 15H4V4h11v1',
    done: 'M5 12.5l4.5 4.5L19 7',
  };
  function readActIcon(btn, name) { btn.replaceChildren(surfSvgIcon(READ_ACT_ICON_D[name], 'read-act-ic')); }
  function readActBtn(name, label) { const b = el('button', 'read-act-btn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); readActIcon(b, name); return b; }
  function readReplyPick(text) { // 답글 단추: 이 말풍선의 글을 입력창 위 인용 줄에 둔다(보내지 않는다). 다른 답글을 고르면 바꾼다
    if (!readCurId || readCurId !== activeId || typeof text !== 'string' || text.trim() === '') return;
    readReplies.set(readCurId, { text }); readReplySig = ''; readNoteKey = ''; renderReadInput();
    try { readTa.focus(); } catch (x) { /* 무시 */ }
  }
  function readBarEl(key, copyText, maruReact, replyText, ans) {
    const bar = el('div', 'read-bar'); const chips = el('div', 'read-chips'); const acts = el('div', 'read-acts');
    const drawChips = () => {
      chips.replaceChildren();
      if (maruReact) { const c = el('span', 'read-chip maru', maruReact); c.title = T('read.react.maru'); c.setAttribute('aria-label', T('read.react.maru.aria', { e: maruReact })); chips.append(c); }
      const mine = readReactsGet()[key] || '';
      if (mine) {
        const c = el('button', 'read-chip mine', mine); c.type = 'button'; c.title = T('read.react.undo'); c.setAttribute('aria-label', T('read.react.undo.aria', { e: mine }));
        c.addEventListener('click', () => { readReactSet(key, mine, ans); drawChips(); });
        chips.append(c);
      }
      chips.hidden = !chips.firstChild;
    };
    let cp = null;
    if (copyText) {
      cp = readActBtn('copy', T('read.msg.copy.aria'));
      let timer = null;
      cp.addEventListener('click', async () => {
        let ok; try { ok = (await window.maru.readCopy(copyText)) === true; } catch { ok = false; }
        readActIcon(cp, ok ? 'done' : 'copy'); cp.title = T(ok ? 'read.code.copied' : 'read.code.copyfail'); cp.setAttribute('aria-label', cp.title); cp.classList.toggle('done', ok); cp.classList.toggle('fail', !ok);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { readActIcon(cp, 'copy'); cp.title = T('read.msg.copy.aria'); cp.setAttribute('aria-label', cp.title); cp.classList.remove('done', 'fail'); timer = null; }, 1500);
      });
    }
    const rb = readActBtn('react', T('read.react.add.aria')); rb.setAttribute('aria-expanded', 'false');
    const pick = el('div', 'read-picks'); pick.hidden = true; pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', T('read.react.add.aria'));
    for (const e of Lib.READ_REACT_PICKS) {
      const b = el('button', 'read-pick', e); b.type = 'button'; b.setAttribute('aria-label', e);
      b.addEventListener('click', () => { readReactSet(key, e, ans); pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); drawChips(); rb.focus(); });
      pick.append(b);
    }
    rb.addEventListener('click', () => { const o = pick.hidden; pick.hidden = !o; rb.setAttribute('aria-expanded', String(o)); bar.classList.toggle('open', o); });
    bar.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !pick.hidden) { ev.stopPropagation(); pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); rb.focus(); } });
    bar.addEventListener('focusout', (ev) => { if (!pick.hidden && !(ev.relatedTarget && bar.contains(ev.relatedTarget))) { pick.hidden = true; rb.setAttribute('aria-expanded', 'false'); bar.classList.remove('open'); } }); // 다른 곳을 누르면 고르기 줄을 닫는다
    let rp = null;
    if (typeof replyText === 'string' && replyText.trim() !== '') { rp = readActBtn('reply', T('read.reply.aria')); rp.addEventListener('click', () => readReplyPick(replyText)); }
    acts.append(rb); if (rp) acts.append(rp); if (cp) acts.append(cp); acts.append(pick); // 사진(Claude 앱)과 같은 순서: 반응, 답글, 복사
    drawChips(); bar.append(chips, acts);
    return bar;
  }
  // 알림 한 줄(R37): 누가·무엇을 한 줄로 보이고, 본문(보고·결과)이 있으면 눌러 펼친다. 글은 모델·Claude Code 가 쓴 것이라 textContent 와 readBlock(mdParse 결과)으로만 그린다
  let readNoteMeta = { items: null, names: new Map(), reps: new Set() };
  function readNoteEl(it) {
    const n = Lib.talkUserNote(typeof it.text === 'string' ? it.text : '');
    const sys = it.sys === 'task' ? 'task' : 'agent';
    if (!n) { const d = el('div', 'read-mark'); d.append(el('span', 'read-mark-t', T('read.note.' + sys))); return d; }
    if (readNoteMeta.items !== readItems) readNoteMeta = { items: readItems, names: Lib.talkNoteNames(readItems), reps: Lib.talkNoteReportIds(readItems) }; // 대화가 바뀔 때만 다시 센다
    if (sys === 'task' && n.id && readNoteMeta.reps.has(n.id)) return null; // 같은 에이전트의 보고 줄이 있으면 끝남 알림은 따로 그리지 않는다
    const name = n.name || (n.id ? (readNoteMeta.names.get(n.id) || '') : '');
    let label;
    if (sys === 'agent') label = name ? T('read.note.agent.named', { name }) : T('read.note.agent');
    else if (name) label = T(n.status === 'failed' || n.status === 'killed' || n.status === 'stopped' ? 'read.note.task.agent.bad' : 'read.note.task.agent', { name });
    else if (n.cmd) label = T(n.status === 'failed' || n.status === 'killed' || n.status === 'stopped' ? 'read.note.task.cmd.bad' : 'read.note.task.cmd', { name: n.cmd });
    else label = T('read.note.task');
    const w = el('div', 'read-note-wrap is-' + sys); const key = String(it.at) + ':' + readHash(String(it.text || ''));
    const row = el(n.body ? 'button' : 'div', 'read-note-h' + (n.body ? ' can' : ''));
    row.append(el('span', 'read-note-l', label));
    if (n.head && n.head !== name) row.append(el('span', 'read-note-s', n.head)); // 보고 첫 줄이 이름과 같으면 되풀이하지 않는다
    w.append(row);
    if (!n.body) return w;
    row.type = 'button'; const open = readNoteOpen.has(key); row.setAttribute('aria-expanded', String(open));
    const body = el('div', 'read-note-b'); body.hidden = !open;
    const fill = () => {
      body.replaceChildren();
      if (!readNoteOpen.has(key)) { body.hidden = true; return; }
      const m = Lib.mdParse(n.body); const ctx = { last: false, key: readCurId + ':n' + key, sess: readCurId, ans: String(it.at), mmKeys: [] };
      for (const b of Array.isArray(m.blocks) ? m.blocks : []) { try { readBlock(body, b, ctx); } catch (x) { /* 이 블록만 건너뛴다 */ } }
      body.hidden = false;
    };
    row.addEventListener('click', () => { if (modalOpen()) return; if (readNoteOpen.has(key)) readNoteOpen.delete(key); else readNoteOpen.add(key); row.setAttribute('aria-expanded', String(readNoteOpen.has(key))); fill(); });
    fill(); w.append(body); return w;
  }
  function readItemEl(it, idx) {
    if (!it || typeof it !== 'object') return null;
    if (it.role === 'user' && (it.sys === 'task' || it.sys === 'agent')) return readNoteEl(it); // 사용자가 쓰지 않은 알림: 말풍선 대신 한 줄(R37)
    if (it.role === 'user') {
      const wrap = el('div', 'read-item q'); const full = typeof it.text === 'string' ? it.text : ''; wrap.dataset.q = String(it.at) + ':' + readHash(full);
      const parts = Lib.readUserParts(full); const text = Lib.readUserImgHide(parts.text); // [Image #N] 표시는 그리지 않는다. 붙여넣은 글은 말풍선 위 카드로 올리고 표지 줄은 그리지 않는다(판정은 lib). 글은 모두 textContent
      const nums = Lib.readUserImgNums(parts.text).filter((n) => readImgGet(it.at, n) !== false); // 기록에 없다고 확인된 그림은 그리지 않는다
      if (parts.xs) { // 다른 세션(마루·총괄)이 보낸 지시: 겉 태그는 그리지 않고 말풍선 위에 「마루의 지시」 한 줄(R52)
        wrap.classList.add('xs');
        const xh = el('div', 'read-q-xs', parts.xs.from ? T('read.xs.from', { name: parts.xs.from }) : T('read.xs.head'));
        xh.title = T('read.xs.note'); wrap.append(xh);
      }
      if (parts.reply) { // 답글로 보낸 글: 인용한 말풍선의 글을 말풍선 위에 한 줄로(R43)
        const rq = el('div', 'read-q-reply'); rq.title = Lib.readReplyQuote(parts.reply).slice(0, 600);
        rq.append(surfSvgIcon(READ_ACT_ICON_D.reply, 'read-act-ic'), el('span', 'read-q-reply-t', Lib.readReplyShow(parts.reply)));
        wrap.append(rq);
      }
      if (parts.pastes.length || nums.length) {
        const row = el('div', 'read-q-atts'); let pi = 0;
        for (const n of nums) row.append(readImgEl(it.at, n));
        for (const p of parts.pastes) {
          const c = el('button', 'read-q-paste'); c.type = 'button'; c.dataset.att = 'p' + (pi++); c.setAttribute('aria-haspopup', 'dialog');
          const label = T(p.lines === 1 ? 'read.qpaste.label1' : 'read.qpaste.label', { n: p.lines });
          c.append(el('span', 'read-q-paste-l', label), el('span', 'read-q-paste-h', p.head)); c.setAttribute('aria-label', label + (p.head ? ', ' + p.head : '') + ' — ' + T('read.qpaste.open'));
          c.addEventListener('click', () => openReadPaste(label, p.text, c));
          row.append(c);
        }
        wrap.append(row);
      }
      if (text) {
        const q = el('div', 'read-q'); const k = String(it.at) + ':' + readHash(full); const open = readExpanded.has(k);
        const tx = el('div', 'read-q-t' + (open ? '' : ' fold'), text);
        const btn = el('button', 'read-q-more', T(open ? 'read.less' : 'read.more')); btn.type = 'button'; btn.hidden = true; btn.setAttribute('aria-expanded', String(open)); // 6줄을 넘을 때만 readFoldPass 가 보인다
        btn.addEventListener('click', () => {
          if (readExpanded.has(k)) readExpanded.delete(k); else readExpanded.add(k);
          const o = readExpanded.has(k); tx.classList.toggle('fold', !o); btn.textContent = T(o ? 'read.less' : 'read.more'); btn.setAttribute('aria-expanded', String(o));
        });
        q.append(tx, btn); wrap.append(q);
      }
      if (it.lost === true) wrap.append(el('p', 'read-note', T('read.lost')));
      if (it.cut === true) wrap.append(el('p', 'read-note', T('read.cut')));
      const nx = readItems[idx + 1]; // 바로 다음 답변이 단 마루의 반응은 이 질문 아래에 보인다
      const mr = nx && nx.role === 'assistant' && typeof nx.react === 'string' ? nx.react : (!nx && idx === readItems.length - 1 ? readLive : ''); // 답이 끝나기 전에는 대화 기록에서 찾은 반응(readLive)
      wrap.append(readBarEl(readCurId + '|q:' + wrap.dataset.q, parts.xs ? parts.xs.raw : full, mr, text || parts.pastes.map((p) => p.text).join('\n\n')));
      if (idx === readItems.length - 1) wrap.append(readSumSlot()); // 마지막 질문이 중단됐으면 그 아래에 접힌 요약 한 줄
      return wrap;
    }
    if (it.role === 'assistant') {
      const last = idx === readItems.length - 1; const ik = readCurId + ':' + String(it.at);
      if (last && readRevealing && readRevealing.key === ik && readRevealing.node.parentNode === readList) { readRevealing.skipped = true; return readRevealing.node; } // 짜이는 중인 답변은 끝날 때까지 그 노드를 둔다(끝나면 다시 그린다)
      let sig = ''; // 그림이 든 지난(마지막이 아닌) 답변 항목: 내용이 그대로면 항목을 통째로 화면에 둔다(떼지 않으면 프레임이 다시 실리지 않는다)
      if (!last) {
        sig = readHash(JSON.stringify(it)) + ':' + (typeof lang === 'string' ? lang : '');
        const kept = mmKeep.get(ik);
        if (kept && kept.sig === sig && kept.node.parentNode === readList) { mmKeepUsed.add(ik); for (const k of kept.keys) mmUsed.add(k); return kept.node; }
      }
      const wrap = el('div', 'read-item'); wrap.dataset.ik = ik; const box = el('div', 'read-a');
      if (last) wrap.append(readSumSlot()); // 마지막 답변 위: 그 턴의 활동 한 줄 요약
      const ctx = { last, key: ik, sess: readCurId, ans: String(it.at), mmKeys: [] }; // 단추는 대화의 마지막 항목인 답변에서만 누를 수 있다
      for (const b of Array.isArray(it.blocks) ? it.blocks : []) { try { readBlock(box, b, ctx); } catch (x) { /* 이 블록만 건너뛴다 */ } }
      if (it.lost === true) box.append(el('p', 'read-note', T('read.lost')));
      if (it.cut === true) box.append(el('p', 'read-note', T('read.cut')));
      if (it.truncated === true) box.append(el('p', 'read-note', T('read.trunc')));
      if (box.firstChild || !it.react) wrap.append(box, readBarEl(ik + ':a', typeof it.copy === 'string' ? it.copy : '', '', typeof it.copy === 'string' ? it.copy : '', { id: readCurId, at: it.at })); // 반응만 단 답변은 말풍선을 그리지 않는다
      if (!wrap.firstChild && it.react) return null;
      if (!last && ctx.mmKeys.length) { mmKeep.set(ik, { sig, node: wrap, keys: ctx.mmKeys }); mmKeepUsed.add(ik); }
      return wrap;
    }
    return null;
  }
  function readFoldPass() { // 접힌 질문이 6줄을 넘치는지 재어 "더 보기"를 보인다. 읽기 영역이 숨어 있으면(크기 0)·손잡이를 끌거나 창 크기를 바꾸는 동안은 건너뛴다(끝난 뒤 한 번 돈다)
    if (readEl.hidden || colDragging || readDrag || readResizing) return;
    const todo = []; // 먼저 모두 재고(읽기) 나중에 한꺼번에 쓴다(질문마다 레이아웃을 다시 계산하지 않게)
    for (const q of readList.querySelectorAll('.read-q')) {
      const tx = q.firstElementChild; const btn = q.lastElementChild; if (!tx || !btn || tx === btn) continue;
      if (!tx.classList.contains('fold')) { todo.push([btn, true]); continue; }
      if (tx.clientHeight === 0) continue;
      todo.push([btn, tx.scrollHeight > tx.clientHeight + 1]);
    }
    for (const [btn, show] of todo) if (btn.hidden === show) btn.hidden = !show;
    for (const [btn, show] of todo) { const tx = btn.previousElementSibling; if (tx) tx.classList.toggle('over', show && tx.classList.contains('fold')); } // 넘친 접힌 글만 아래쪽을 흐리게 한다
  }
  let readPrevShown = false; let readPrevBusy = false; let readPrevErr = ''; let readPrevErrId = ''; let readPrevHoldUntil = 0; let readPrevHoldId = ''; // 빈 화면의 「이전 대화 다시 열기」: 지금 그려진 상태, 여는 중, 실패 문구 키
  const readPrevClear = () => { const w = wsList.find((x) => x.id === readCurId); return !!w && w.prevClear === true && readCurId === activeId; };
  async function readPrevOpen() {
    if (readPrevBusy || modalOpen()) return;
    const id = readCurId; if (!id || id !== activeId) return;
    readPrevBusy = true; readPrevErr = ''; readPrevErrId = id; readRender();
    let res = null; try { res = await window.maru.resumePrevious(id); } catch (x) { res = null; }
    readPrevBusy = false;
    if (res && res.ok === true) { readPrevHoldUntil = Date.now() + 3000; readPrevHoldId = id; setTimeout(() => { if (readCurId === id) readRender(); }, 3100); } // 이전 대화가 실릴 때까지 평소 빈 화면 문구로 바뀌지 않게 잠깐 붙든다
    if (!(res && res.ok === true) && !(res && res.reason === 'cancel')) readPrevErr = res && (res.reason === 'no-transcript' || res.reason === 'no-folder') ? 'gone' : 'fail';
    if (readCurId === id) readRender();
  }
  let readPrevSig = ''; // 시작 화면 안의 「대화를 비웠습니다 · 이전 대화 다시 열기」 줄. 바뀔 때만 다시 만든다(초점이 매초 날아가지 않게)
  function readPrevSync() {
    const box = $('read-start-prev'); const hold = Date.now() < readPrevHoldUntil && readCurId === readPrevHoldId; const on = startShown && readLoaded && !readItems.length && (readPrevClear() || hold);
    readPrevShown = readPrevClear() && readLoaded && !readItems.length;
    const err = on && readPrevErr && readPrevErrId === readCurId ? readPrevErr : '';
    const sig = on ? [lang, readCurId, readPrevBusy || hold, err].join('|') : '';
    if (sig === readPrevSig) return;
    const refocus = box.contains(document.activeElement); readPrevSig = sig; box.replaceChildren(); box.hidden = !on; if (!on) return;
    const pb = el('button', 'read-start-prev-b', '↩ ' + T('read.prev.open')); pb.type = 'button'; if (readPrevBusy || hold) pb.setAttribute('aria-disabled', 'true'); pb.addEventListener('click', () => { if (!hold) readPrevOpen(); }); // disabled 대신 aria-disabled: 키보드 초점을 잃지 않는다(readPrevOpen 이 여는 중에는 다시 열지 않는다)
    box.append(el('span', '', T('read.cleared')), pb);
    if (err) { const pe = el('p', 'read-prev-err', T('read.prev.' + err)); pe.setAttribute('role', 'alert'); box.append(pe); }
    if (refocus) pb.focus(); // 다시 만든 단추로 초점을 옮긴다
  }
  // ---- 새 시작 화면(reading-view R51): 대화 0개일 때 읽기 입력창을 가운데로 모으고 예시를 보인다. 입력창은 그대로 쓴다 ----
  let startShown = false; let startOffNow = false; let startMeetShow = false; let startExSig = ''; const startSent = new Map(); const startSentHas = (id) => startSent.has(id) && Date.now() - startSent.get(id) < 15000; // 첫 글을 보낸 시각. 15초 안에 기록이 안 오면(기록에 안 남는 명령 등) 다시 시작 화면
  const startSet = (n, v) => { if (n.textContent !== v) n.textContent = v; };
  // startFill·startPick·roleSet 은 renderer.js 에 있다(직군별 예시, R54)
  function startSync() { // 멱등: 보일지 다시 정한다. 바뀔 때만 클래스·첫 만남 띠·위젯을 맞춘다. 부모가 없어진 하위 세션은 띠처럼 최상위로 본다
    if (!readLoaded && !readEl.hidden && readCurId === activeId) return; // 기록을 불러오는 동안은 지금 상태를 둔다(빈 작업 공간끼리 오갈 때 꺼졌다 켜지는 깜빡임을 막는다)
    const w = wsList.find((x) => x.id === readCurId);
    const hold = Date.now() < readPrevHoldUntil && readCurId === readPrevHoldId;
    const on = !readEl.hidden && !!readCurId && readCurId === activeId && Lib.startVisible({ items: readItems, loaded: readLoaded, kid: !!(w && w.parentId && wsList.some((x) => x.id === w.parentId)), off: startOffNow, cleared: (hold && !startShown) || startSentHas(readCurId) }); // /clear 뒤에도 시작 화면을 보이고 「이전 대화 다시 열기」는 그 안에 따로 둔다(readPrevSync). 다시 여는 중에는 지금 모습을 붙든다
    if (on) startFill();
    if (on === startShown) return;
    startShown = on; readEl.classList.toggle('start', on); $('read-start').hidden = !on; if (!on) { $('read-start-ex').hidden = true; $('read-start-mini').hidden = true; startExSig = ''; } // 켜진 동안의 예시 칸·작은 칩 줄은 startFill 이 정한다
    if (on) { try { window.MaruDogSprites.paint($('read-start-dog').getContext('2d'), 'golden', 'wag0', dogColorOf); } catch (x) { /* 그림만 건너뛴다 */ } }
    readFitTa(); meetBannerSync(); if (typeof wgPass === 'function') wgPass();
    if (readLoaded && !readItems.length && (readPrevClear() || hold)) queueMicrotask(readRender); // readRender 밖에서 바뀌었을 때도 다시 열기 줄과 빈 화면 안내를 맞춘다
  }
  function readRender() {
    startSync();
    const hidden = readEl.hidden; // 숨은 동안은 크기가 0 이라 스크롤을 셈하지 않는다(다시 보일 때 readRestoreScroll 이 위치를 되돌린다)
    const near = hidden ? false : readNearBottom(); const top = hidden ? 0 : readBody.scrollTop; const force = readForceBottom || readTail || Date.now() < readSentUntil;
    const frag = []; // 새 목록의 자식들. 그림이 든 지난 답변 항목은 기존 노드 그대로 들어온다
    if (readMore) frag.push(el('p', 'read-old', T('read.old')));
    if (!readItems.length && readLoaded) { // 대화가 비었다: 앱 자체 안내. 첫 메시지도 아래 입력창으로 보낸다(화면 확인 길, R34)
      const f = el('div', 'read-first'); const hold = Date.now() < readPrevHoldUntil && readCurId === readPrevHoldId; const pc = readPrevClear() || hold; readPrevShown = readPrevClear();
      if (pc && startShown) { /* 시작 화면 안의 한 줄(readPrevSync)이 맡는다 */ } else if (pc) { // /clear 뒤(시작 화면을 껐을 때): 새 대화에 첫 글을 보내기 전까지 이전 대화를 다시 열 수 있다
        const pb = el('button', 'btn read-prev-btn', T('read.prev.open')); pb.type = 'button'; pb.disabled = readPrevBusy || hold;
        pb.addEventListener('click', readPrevOpen);
        f.append(el('p', 'read-empty', T('read.cleared')), el('p', '', T('read.first')), pb);
        if (readPrevErr && readPrevErrId === readCurId) { const pe = el('p', 'read-prev-err', T('read.prev.' + readPrevErr)); pe.setAttribute('role', 'alert'); f.append(pe); }
      } else if (!startShown && !startSentHas(readCurId)) f.append(el('p', 'read-empty', T('read.empty')), el('p', '', T('read.first')), el('p', 'read-bring', T('read.bring'))); // 시작 화면이 보이거나 첫 글을 막 보냈으면 이 안내는 없다
      if (f.firstChild) frag.push(f);
    }
    readPrevSync();
    if (readItems.length) startSent.delete(readCurId); // 보낸 글이 기록에 올라왔다: 표지는 할 일을 다 했다
    let mi = 0; // 전달 표지(relay)는 사용자 줄과 다른 훅이 따로 써서 1초 이를 수 있으므로 1초 여유를 둔다. 압축 구분 줄: 항목의 시각보다 이른 표지는 그 항목 앞에, 남은 표지는 맨 끝에 그린다
    const putMarks = (lim) => { while (mi < readMarks.length && (lim === null || (readMarks[mi].kind === 'relay' ? readMarks[mi].at + 1 < lim : readMarks[mi].at < lim) || (readMarks[mi].kind === 'ask' && readMarks[mi].at === lim))) { try { frag.push(readMarkEl(readMarks[mi])); } catch (x) { /* 이 표지만 건너뛴다 */ } mi++; } };
    let liveAt = null; // 살아 있는 화면: 그 턴의 마지막 항목 뒤(진행 중인 턴이면 마지막 대화 아래)에 서피스 상자를 둔다
    readItems.forEach((it, idx) => {
      try { putMarks(it && Number.isFinite(it.at) ? it.at : null); const n = readItemEl(it, idx); if (n) frag.push(n); } catch (x) { /* 이 항목만 건너뛴다 */ }
      try {
        if (it && it.role === 'user' && Number.isFinite(it.at)) liveAt = it.at;
        const nx = readItems[idx + 1];
        if (liveAt !== null && (!nx || nx.role === 'user')) { const ln = readLiveTurnEl(liveAt); if (ln) frag.push(ln); }
      } catch (x) { /* 서피스 상자만 건너뛴다 */ }
    });
    for (const k of Array.from(readLiveRoots.keys())) if (!readLiveSurf.some((q) => q.at === k)) readLiveRoots.delete(k);
    putMarks(null);
    if (readQueueOn && readCurId === activeId) { try { frag.push(readQueueEl()); } catch (x) { /* 대기열 표시만 건너뛴다 */ } } // 대기열에 글이 있으면 맨 끝에 그 글과 「지금 바로 보내기」(R49)
    if (readActLive()) readSumOpen = false; // 다음 질문이 작업 중이면 요약은 사라지고 펼침도 잊는다
    readRevealSnapNow = readRevealSnap(); // 목록을 고치고 상자를 숨기기 전에 캔버스 자리·물결 시점을 잰다(답변 짜임이 이어받는다, R21)
    const keepSet = new Set(frag); // 통째로 바꾸지 않고 맞춘다: 쓰지 않는 노드만 떼고, 이미 제자리에 있는 노드는 건드리지 않는다(떼었다 붙이면 iframe 이 다시 실린다)
    for (const c of Array.from(readList.children)) if (!keepSet.has(c)) c.remove();
    let cur = readList.firstChild;
    for (const n of frag) { if (n === cur) cur = cur.nextSibling; else readList.insertBefore(n, cur); }
    readMmPrune(); // 이번에 쓰지 않은 그림 상자와 보관 항목을 버린다
    readActRender(false); // 활동 상자를 보일지 다시 정한다(스크롤은 아래 줄이 맞춘다)
    readSurfHold = false; readSurfRefresh(); // 새 기록이 왔다: 보내기 뒤에 끈 단추를 다시 켠다(마지막 답변의 것만)
    if (hidden) { readRevealCheck(true); return; }
    readFoldPass();
    if (readDevMmBig && !mmModal && mmBoxes.size > 0) { readDevMmBig = false; const first = mmBoxes.values().next().value; if (first && first.entry.text) mmOpenModal(first.entry.text, first.entry.opener); } // 시험 전용: 첫 그림의 모달을 연다(한 번)
    readBody.scrollTop = near || force ? readBody.scrollHeight : top; // 맨 아래 근처(80px)를 보고 있었으면 새 맨 아래로, 위로 올려 읽는 중이면 그 자리를 지킨다
    readRevealCheck(false); // 작업 중 캔버스가 보이던 턴의 답변이 막 왔으면 툭 놓지 않고 짜이게 한다
    readForceBottom = false;
    if (readTail) readTailAt = readTailNow();
    if (readDevTop) { const ss = readList.querySelectorAll('.read-surf'); const s = ss[ss.length - 1]; if (s) readBody.scrollTop += s.getBoundingClientRect().top - readBody.getBoundingClientRect().top - 8; } // 시험 전용: 마지막 화면 블록의 위쪽(표지·제목·수치 카드)이 보이게
  }
  async function readTick() { // 1초 poll 에서 부른다. 켜진 활성 작업 공간에 대해서만 받는다
    try {
      renderReadStatus(); readActPoll(); readQueueTick();
      if (!activeId || readCurId !== activeId || !readCurOn || readFetching || detailOpen) return; // 상세 화면이 열려 읽기 배치가 풀린 동안은 받지 않는다
      const id = activeId; const my = readSeq; readFetching = true;
      let res = null;
      try { res = await window.maru.talkGet(id, readKey); } catch (x) { res = null; } finally { if (my === readSeq) readFetching = false; } // 떠난 작업 공간의 늦은 답이 새 작업 공간의 받기를 풀지 않게
      if (my !== readSeq || id !== activeId || !readCurOn) return; // 그 사이 작업 공간이 바뀌었거나 꺼졌다
      if (res && typeof res === 'object') { readHead = { ctx: res.ctx, git: res.git, model: res.model }; renderReadCtx(res.ctx); renderReadGit(res.git); renderReadModel(res.model); } // 대화가 그대로여도 사용량과 브랜치는 매번 다시 그린다(같은 값이면 DOM 은 그대로)
      if (res && typeof res === 'object' && Array.isArray(res.surf)) { try { readLiveSet(res.surf); } catch (x) { /* 살아 있는 화면만 건너뛴다 */ } } // 살아 있는 화면(live-surface.md): 대화가 그대로여도 매번 받는다
      const lv = res && typeof res === 'object' && typeof res.live === 'string' && Lib.readReactValid(res.live) ? res.live : ''; // 답이 끝나기 전의 마루 반응(R42)
      if (res && typeof res === 'object' && res.same === true && lv !== readLive) { readLive = lv; readRender(); return; }
      readLive = lv;
      if (!res || typeof res !== 'object' || typeof res.key !== 'string' || res.same === true || !Array.isArray(res.items)) return;
      if (readLoaded && res.key === '' && readKey === '' && !res.items.length && !readItems.length) return; // 빈 대화가 그대로면 다시 그리지 않는다(첫 메시지 안내의 단추가 매초 바뀌지 않게)
      readMarks = Array.isArray(res.marks) ? res.marks.filter((m) => m && typeof m === 'object' && Number.isFinite(m.at)).slice(-50) : [];
      readKey = res.key; readItems = res.items; readMore = res.more === true; readLoaded = true;
      const qk = Lib.readLastQKey(readItems); // 새 질문이 생겼다: 받아 둔 활동 목록과 키를 비우고 이 틱에서 바로 다시 받는다
      let reAct = false;
      if (qk !== '' && readActQ !== '' && qk !== readActQ) { readActGen++; readActFetching = false; readActKey = ''; readActItems = []; readActMore = 0; readActSumKey = null; readActSig = ''; readActOpen = false; readSumOpen = false; reAct = true; }
      if (qk !== '') readActQ = qk;
      readRender(); renderReadStatus(); // 마지막 항목이 바뀌었다: 활동 상자와 작업 중 줄을 다시 정한다
      if (reAct) readActFetch();
    } catch (x) { /* 읽기 화면 오류가 앱을 멈추지 않게 한다 */ } finally { if (readSurfAgain && !readFetching) { readSurfAgain = false; readTick(); } } // 받는 중에 surf:changed 가 왔으면 끝난 뒤 한 번 더
  }
  // @MX:ANCHOR [live-surf-changed] R24 main 의 surf:changed 를 받으면 1초 poll 을 기다리지 않고 readTick 을 부른다(활성이고 읽기 화면이 켜졌을 때만, 받는 중이면 끝난 뒤 한 번)
  // @MX:SPEC docs/specs/live-surface.md
  let readSurfAgain = false;
  function readSurfChanged(id) { if (!id || id !== activeId || !readCurOn) return; if (readFetching) readSurfAgain = true; else readTick(); }
  if (window.maru && typeof window.maru.onSurfChanged === 'function') window.maru.onSurfChanged(readSurfChanged);
  $('read-toggle').addEventListener('click', () => { if (modalOpen() || !activeId) return; const on = readSt(activeId).on !== true; readSet({ on }, true); if (on) window.maru.readMark('on'); if (!on) focusTerm(); });
  // 읽기 화면 머리의 ⋯ 메뉴(Finder에서 보기·터미널 열기·닫기): Esc·바깥 누름·항목 선택으로 닫고 화살표로 옮긴다. 동작은 각 단추 그대로
  let readMoreWs = null; // 메뉴를 연 작업 공간
  function readMoreClose(refocus) {
    const m = $('read-more-menu'); const b = $('read-more'); if (m.hidden) return;
    m.hidden = true; b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus();
  }
  function readMoreOpen() {
    const m = $('read-more-menu'); const b = $('read-more'); if (modalOpen()) return;
    m.hidden = false; b.setAttribute('aria-expanded', 'true'); readMoreWs = activeId;
    const r = b.getBoundingClientRect(); const mw = m.getBoundingClientRect().width;
    m.style.top = Math.round(r.bottom + 4) + 'px'; m.style.left = Math.max(8, Math.round(r.right - mw)) + 'px';
    const first = m.querySelector('[role=menuitem]'); if (first) first.focus();
  }
  $('read-more').addEventListener('click', () => { if ($('read-more-menu').hidden) readMoreOpen(); else readMoreClose(true); });
  $('read-more').addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && $('read-more-menu').hidden) { e.preventDefault(); readMoreOpen(); } });
  $('read-more-menu').addEventListener('click', (e) => readMoreClose(!!(e.target.closest && e.target.closest('#read-reveal')))); // Finder에서 보기는 포커스를 옮기지 않으니 ⋯ 단추로 돌려준다
  setInterval(() => { if (!$('read-more-menu').hidden && (readMoreWs !== activeId || !$('read-more').offsetParent)) readMoreClose(false); }, 250); // 작업 공간이 바뀌거나 읽기 화면이 꺼지면 닫는다
  $('read-more-menu').addEventListener('keydown', (e) => {
    const items = [...$('read-more-menu').querySelectorAll('[role=menuitem]')]; const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); readMoreClose(true); }
    else if (e.key === 'Tab') { readMoreClose(false); }
  });
  document.addEventListener('mousedown', (e) => { const t = e.target; if (!$('read-more-menu').hidden && !$('read-more-menu').contains(t) && t !== $('read-more')) readMoreClose(false); }, true);
  window.addEventListener('resize', () => readMoreClose(false));
  $('read-close').addEventListener('click', () => { if (modalOpen() || !activeId) return; readSet({ on: false }, true); focusTerm(); });
  function readExpandTerm() {
    readTermOver = true; applyReadLayout(); // 1.6 배치는 늘 한 칼럼(applyReadLayout 의 narrow): 창 폭과 상관없이 터미널이 대화 칼럼을 덮는다(저장하지 않는다). 예전의 넓은 창 길(rail:false)은 이 배치에서 다시 접혀 열리지 않았다
    doFit(); focusTerm();
  }
  // 앱이 터미널에 글을 보낸 직후, 사용자가 터미널의 질문을 볼 수 있게 한다: 읽기 화면에서 터미널이 접혀 있으면 열고, 포커스는 터미널에 둔다
  function termOpenFocus() { if (readTermFolded) readExpandTerm(); else focusTerm(); }
  $('read-term').addEventListener('click', () => { // 접혀 있으면 열고(포커스는 터미널), 열려 있으면 접는다(포커스는 입력창: applyReadLayout 도 옮기지만 단추에 남은 포커스를 확실히 걷는다)
    if (modalOpen()) return;
    if (readTermFolded) readExpandTerm(); else { readTermOver = false; applyReadLayout(); focusTerm(); } // 덮은 터미널을 걷고 읽기 화면으로 돌아간다
  });
  async function wsRevealNow(id) { // Finder에서 보기: 작업 공간 id 만 보낸다(경로는 main 이 그 작업 공간에서 구한다). 거부되면 정해진 문구 하나로 알린다
    if (typeof id !== 'string' || !id) return;
    let res = null; try { res = await window.maru.revealWorkspace(id); } catch (x) { res = null; }
    if (!res || res.ok !== true) readDropNote(T(Lib.wsRevealFailKey()));
  }
  $('read-reveal').addEventListener('click', () => { if (modalOpen() || !activeId) return; wsRevealNow(activeId); });
  $('read-back').addEventListener('click', () => { readTermOver = false; applyReadLayout(); focusTerm(); }); // 다시 접힌 터미널 대신 입력창에 포커스가 간다
  // 읽기 영역과 터미널 사이 손잡이: 끌기(Esc 로 취소)·키보드·더블클릭(기본 폭). 폭은 놓을 때 저장한다
  let readDrag = null; // { id, x0, w0, w00 }
  function readSetW(px, persist) { readSet({ w: Lib.readTermWidth(px, window.innerWidth, colsApplied().left) }, persist); }
  function endReadDrag(commit) {
    if (!readDrag) return;
    const d = readDrag; readDrag = null; colDragging = false;
    document.body.classList.remove('col-drag'); readHandle.classList.remove('active');
    document.removeEventListener('keydown', readDragKey, true);
    try { if (readHandle.hasPointerCapture(d.id)) readHandle.releasePointerCapture(d.id); } catch (x) { /* 무시 */ }
    if (!commit) readSet({ w: d.w00 }, false); else readSave();
    clearTimeout(dragFitTimer); dragFitTimer = null;
    requestAnimationFrame(doFit); doFit(); readFoldPass(); // 끄는 동안 건너뛴 질문 접힘 재기를 끝난 뒤 한 번 돈다
    if (document.activeElement === readHandle) { readHandle.blur(); focusTerm(); }
  }
  function readDragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endReadDrag(false); } }
  readHandle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || readDrag || modalOpen() || !activeId) return;
    e.preventDefault();
    const st = readSt(activeId); readDrag = { id: e.pointerId, x0: e.clientX, w0: readEffW(st), w00: st.w };
    colDragging = true; document.body.classList.add('col-drag'); readHandle.classList.add('active');
    try { readHandle.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
    document.addEventListener('keydown', readDragKey, true);
  });
  readHandle.addEventListener('pointermove', (e) => { if (readDrag && readDrag.id === e.pointerId) readSetW(readDrag.w0 - (e.clientX - readDrag.x0), false); });
  readHandle.addEventListener('pointerup', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(true); });
  readHandle.addEventListener('pointercancel', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(false); });
  readHandle.addEventListener('lostpointercapture', (e) => { if (readDrag && readDrag.id === e.pointerId) endReadDrag(true); });
  readHandle.addEventListener('dblclick', (e) => { e.preventDefault(); if (!modalOpen()) readSetW(Lib.READ_TERM_DEFAULT, true); });
  readHandle.addEventListener('keydown', (e) => {
    if (modalOpen() || readDrag || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || !activeId) return;
    const d = Lib.panelKeyDelta('right', e.key, e.shiftKey); if (d === null) return; // 오른쪽 열 손잡이와 같은 키: ← 가 터미널을 넓힌다
    e.preventDefault(); e.stopPropagation();
    const cur = readEffW(readSt(activeId));
    readSetW(d === 'default' ? Lib.READ_TERM_DEFAULT : d === 'min' ? Lib.READ_TERM_MIN : d === 'max' ? Lib.readTermMax(window.innerWidth, colsApplied().left) : cur + d, true);
  });
  // ---- 읽기 화면 입력창: 쉬는 중일 때만 보낼 수 있다(main 이 다시 검사한다). 잠겨 있어도 글은 쓸 수 있다 ----
  function readLock() { // '' (보낼 수 있다) | 'busy' | 'wait' | 'draft' | 'settling' | 'notclaude' | 'first' | 'touched' | 'failed' | 'shell'. 미리 보이는 이유일 뿐이고 최종 판단은 main(read:send)이다
    if (readEndedFlag()) return 'ended'; // 세션이 끝났다: 보내기·멈추기·대기열 등 모든 입력 길을 잠근다
    if (readDevWait) return 'wait';
    if (readDevSend || readDevBusy) return '';
    const w = wsList.find((x) => x.id === activeId); if (!w) return 'shell';
    const ux = w.st === true ? 'idle' : (w.ux || w.state); // 멈춘 턴이 유효하면 쉬는 중으로 본다(sr 이 main 의 멈춘 뒤 보내기 판정이다)
    if (readSessSrc() === 'precompact') return 'busy'; // 대화를 압축하는 중
    if (ux === 'waiting') return 'wait';
    if (ux === 'busy') return readBusySend() ? '' : 'busy'; // 작업 중이라도 main 이 대기열에 넣기가 된다고 알리면(bs) 잠그지 않는다
    if (typeof w.sr !== 'string') return 'shell'; // main 이 판정을 보내지 않았다: 잠근다
    const sr = w.sr; // main 의 L.readCanSend 결과(''=통과)
    return sr === '' ? '' : sr === 'busy' ? 'busy' : sr === 'waiting' ? 'wait' : sr === 'draft' || sr === 'settling' || sr === 'notclaude' || sr === 'first' || sr === 'touched' || sr === 'first-touched' || sr === 'failed' ? sr : sr === 'nosession' ? 'starting' : 'shell'; // nosession: 세션이 뜨는 중일 수 있다(맡아 두기 대상). 훅이 없는 세션(nohook)과 그 밖은 shell
  }
  function readBusySend() { // 작업 중이고 main 이 "대기열에 넣어 보낼 수 있다"고 알렸는가(waiting·대화 압축 중이면 거짓). 미리 보이는 이유일 뿐이고 최종 판단은 main 이다
    if (readDevBusy) return true;
    if (readDevWait || readDevLive || readSessSrc() === 'precompact') return false;
    const w = wsList.find((x) => x.id === activeId);
    return !!w && w.st !== true && (w.ux || w.state) === 'busy' && w.bs === true;
  }
  const readIsMac = () => /Mac/i.test((typeof navigator === 'object' && (navigator.platform || navigator.userAgent)) || '');
  const READ_ALERT_KEYS = ['replycmd', 'replylong', 'askesc', 'fillfull', 'fillstale', 'fillnow', 'fillmoved', 'pastemax', 'pastelong', 'pastecmd', 'pastecmd2', 'pastebusy', 'unfoldlong', 'droplong', 'sendlong', 'first-screen', 'first-unsent', 'img-screen', 'img-unsent', 'slash-screen', 'slash-unsent', 'busy-screen', 'busy-unsent', 'stop-screen', 'stop-draft', 'stop-unsure', 'stop-send-screen', 'stop-send-unsent', 'force-screen', 'force-unsent', 'force-cleared', 'holdblock', 'readyblock', 'holdlong', 'holdgiveup', 'cmdheld', 'modelheld', 'cmdexit', 'cmdprj', 'cmdmax', 'cmdgiveup', 'queuesent', 'queuegone', 'queuebox', 'queueunsure']; // 터미널 확인을 권하는 거부 이유(멈추기 실패·멈췄는지 모름·터미널에 글이 남음 포함)
  function readFitTa() { // 내용에 따라 1줄에서 8줄까지 늘어난다. 숨어 있으면(크기 0) 건너뛴다
    if (readEl.hidden) return;
    readTa.style.height = 'auto';
    const lh = parseFloat(getComputedStyle(readTa).lineHeight) || 21; const max = Math.round(lh * 8 + 10);
    const h = readTa.scrollHeight; if (h > 0) readTa.style.height = Math.min(h, max) + 'px';
  }
  function renderReadEnded() { // 세션이 끝났으면 입력창과 그 아래 안내 줄을 숨기고 상자를 보인다. 입력창의 글과 첨부는 건드리지 않는다
    const on = readEndedFlag(); const key = on ? readCurId : '';
    if (key !== readEndedKey) {
      const had = readEl.contains(document.activeElement); // 숨기기 전에: 읽기 화면에 포커스가 있었나
      readEndedKey = key;
      readInputBox.hidden = on; readFootEl.hidden = on; readEndedEl.hidden = !on;
      readEndedBusy = false; readEndedDoneAt = 0; readEndedFail = '';
      if (on) {
        readEndedAt = Date.now(); readEndedHeld = readEnterDown; // 눌려 있던 Enter 를 뗄 때까지, 그리고 500ms 동안 단추를 무시한다
        readGhost = ''; readCmdHide(); // 끝난 상태: 슬래시 명령 목록과 추천 글을 닫는다
        if (had) { try { readEndedNew.focus(); } catch (x) { /* 무시 */ } }
      } else { readEndedHeld = false; readNoteKey = ''; } // 끝남이 풀렸다: 입력창 아래 안내(보내기 거부 이유 등)를 비운다
    }
    if (!on) return;
    if (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt >= 5000) { readEndedDoneAt = 0; readEndedFail = 'fail'; } // 요청은 받아들여졌는데 5초가 지나도 끝난 채다: 다시 띄우기가 실패했다
    const pend = readEndedPending.get(activeId); const pendOn = pend !== undefined && Date.now() - pend < READ_ENDED_PENDING_MS;
    const locked = readEndedBusy || pendOn || (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt < 5000); // 성공한 뒤 5초는 새 pty 가 뜨기를 기다린다(그래도 끝난 채면 다시 누를 수 있다)
    const w = wsList.find((x) => x.id === activeId); const canResume = !!w && w.endedResume === true;
    readEndedNew.disabled = locked; readEndedResume.disabled = locked || !canResume;
    const rt = canResume ? '' : T('read.ended.noresume'); if (readEndedResume.title !== rt) readEndedResume.title = rt;
    const nt = readEndedFail === 'notended' ? T('read.ended.notended') : readEndedFail === 'nofolder' ? T('read.ended.nofolder') : readEndedFail === 'fail' ? T('read.ended.fail') : '';
    if (readEndedNote.textContent !== nt) readEndedNote.textContent = nt;
    readEndedNote.hidden = nt === '';
  }
  async function readEndedGo(mode) {
    if (!readEndedFlag() || readEndedBusy || readEndedHeld || Date.now() - readEndedAt < 500) return;
    if (readEndedDoneAt > 0 && Date.now() - readEndedDoneAt < 5000) return;
    const id = readCurId; if (!id || id !== activeId) return;
    const pend = readEndedPending.get(id); if (pend !== undefined && Date.now() - pend < READ_ENDED_PENDING_MS) return; // 이 작업 공간의 앞 요청이 아직 응답 전이다
    readEndedPending.set(id, Date.now());
    readEndedBusy = true; readEndedFail = ''; renderReadEnded(); // 둘 다 잠근다
    let res = null; try { res = await window.maru.readRestart(id, mode); } catch (x) { res = null; }
    readEndedPending.delete(id);
    readEndedBusy = false;
    if (id !== readCurId) { syncWs(); return; }
    if (res && res.ok === true) { readEndedDoneAt = Date.now(); readEndedFail = ''; }
    else { readEndedDoneAt = 0; readEndedFail = res && res.reason === 'cancel' ? '' : res && res.reason === 'not-ended' ? 'notended' : res && res.reason === 'no-folder' ? 'nofolder' : 'fail'; }
    renderReadEnded(); syncWs();
  }
  readEndedNew.addEventListener('click', () => { readEndedGo('new'); });
  readEndedResume.addEventListener('click', () => { readEndedGo('resume'); });
  // ---- 채울 글 띠: 앱이 만든 글(main 의 대기열, 최대 3개)을 입력창 위에 한 줄씩 보인다. 글은 textContent 로만 넣는다. 채우기·버리기는 id 만 main 에 보내고, 채울 글은 main 이 돌려준 것만 쓴다 ----
  const readFillsEl = $('read-fills'); // 띠 그린 내용의 표지(readFillSig) / 채우기 요청 중(readFillBusy: 입력창을 읽기 전용으로 잠근다)는 위(readStore 옆)에서 선언한다
  function readNotify() { // 작업 공간마다 읽기 화면이 켜졌는지 main 에 알린다(바뀐 것만). 작업 공간이 생기거나 활성화되거나 켜고 끌 때 부른다
    for (const w of wsList) {
      const on = readSt(w.id).on === true && !(w.id === activeId && readTermOver); // 터미널이 읽기 영역을 덮은 활성 작업 공간은 거짓(띠가 가려진다). 이미 있는 띠는 그대로 둔다
      if (readOnSent.get(w.id) !== on) { readOnSent.set(w.id, on); try { window.maru.readOn(w.id, on); } catch (x) { /* 무시 */ } }
    }
    for (const k of [...readOnSent.keys()]) if (!wsList.some((w) => w.id === k)) readOnSent.delete(k);
  }
  function readFillsShown() { // 지금 보일 띠(읽기 화면이 켜져 있고 입력창이 보일 때만)
    const w = wsList.find((x) => x.id === activeId);
    if (!w || !readCurOn || readEl.hidden || readEndedFlag() || !Array.isArray(w.fills)) return [];
    return w.fills.filter((f) => f && typeof f.id === 'string' && typeof f.text === 'string' && f.text !== '').slice(0, Lib.READ_FILL_MAX);
  }
  function renderReadFills() {
    const list = readFillsShown(); const app = readTa.value.trim() !== ''; const dis = readFillBusy || readSending;
    const sig = lang + '|' + app + '|' + dis + '|' + list.map((f) => f.id + ':' + f.text).join('\u0001');
    if (sig === readFillSig) return;
    const had = readFillsEl.contains(document.activeElement); readFillSig = sig;
    readFillsEl.hidden = list.length === 0;
    readFillsEl.replaceChildren(...list.map((f) => {
      const row = el('div', 'read-fill'); row.setAttribute('role', 'listitem');
      const tag = el('span', 'read-fill-tag', T('read.fill.tag')); const tx = el('span', 'read-fill-text', f.text); tx.title = f.text.slice(0, 500);
      const go = el('button', 'btn read-fill-go', T(app ? 'read.fill.append' : 'read.fill.go')); go.type = 'button'; go.disabled = dis;
      go.addEventListener('click', () => { readFillGo(f.id); });
      const x = el('button', 'read-fill-x', '×'); x.type = 'button'; x.setAttribute('aria-label', T('read.fill.drop')); x.disabled = dis;
      x.addEventListener('click', () => { readFillDrop(f.id); });
      row.append(tag, tx, go, x); return row;
    }));
    if (had && !readFillsEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
  }
  function readFailKey(r) { // main(read:send)가 돌려준 거부 이유 -> 입력창 아래 안내의 열쇠
    return r === 'busy' ? 'busy' : r === 'waiting' ? 'wait' : r === 'draft' || r === 'settling' || r === 'notclaude' || r === 'first' || r === 'touched' || r === 'first-touched' || r === 'failed' || r === 'first-screen' || r === 'first-unsent' || r === 'slash-term' || r === 'slash-nosession' || r === 'slash-screen' || r === 'slash-unsent' || r === 'img-nosession' || r === 'img-slash' || r === 'img-screen' || r === 'img-unsent' || r === 'busy-screen' || r === 'busy-unsent' || r === 'busy-tool' || r === 'busy-short' || r === 'stop-send-screen' || r === 'stop-send-unsent' || r === 'force-screen' || r === 'force-unsent' || r === 'force-cleared' ? r : r === 'shell' || r === 'nosession' ? 'shell' : r === 'toolong' || r === 'empty' || r === 'rate' ? r : 'invalid';
  }
  // ---- 대화 압축 중에 쓴 글 맡아 두기: 압축 중(표지 precompact)에는 터미널에 글을 넣지 않는다. Enter 는 글을 렌더러 메모리의 "맡아 둔 글"로 옮기기만 하고, 압축이 끝나면 평소의 보내기 길(window.maru.readSend)로 한 번 보낸다. 판정은 Lib.compHoldVerdict 가 한다 ----
  const readHoldsEl = $('read-holds'); const readHolds = new Map(); let readHoldSig = ''; // 작업 공간 id -> { text, endAt(압축이 끝난 것을 처음 본 시각, 압축 중이면 null) }
  const READ_READY_HOLD = ['settling', 'notclaude', 'starting', 'first', 'first-touched', 'failed']; // 곧 풀릴 수 있는 잠금: Enter 가 글을 맡아 두고 풀리면 한 번 보낸다(R34). 권한 확인 대기(wait)·작업 중(busy)·세션 끝은 여기 없다
  function readHoldWhy() { // '' | 'comp'(압축 중) | 'ready'(세션이 준비되는 중). Enter 가 글을 맡아 두는 상태인가
    if (!(!!readCurId && readCurId === activeId && readCurOn && !readEl.hidden && !readDevWait) || readUx() === 'waiting') return '';
    const lock = readLock();
    if (readSessSrc() === 'precompact') return lock === 'busy' ? 'comp' : '';
    return READ_READY_HOLD.includes(lock) ? 'ready' : '';
  }
  function readHoldMode() { return readHoldWhy() !== ''; }
  function renderReadHolds() { // 맡아 둔 글(압축 중·준비 중) 한 줄과 맡아 둔 슬래시 명령(R45) 줄들
    const vis = readCurId && readCurId === activeId && readCurOn && !readEl.hidden && !readEndedFlag();
    const h = vis ? readHolds.get(readCurId) : null;
    const cq = vis ? readCmdQ.get(readCurId) : null; const cmds = cq ? cq.list : [];
    const dis = readSending || readFillBusy;
    const sig = lang + '|' + dis + '|' + (h ? h.why + '|' + h.text : '') + '|' + cmds.join('\n');
    if (sig === readHoldSig) return;
    const had = readHoldsEl.contains(document.activeElement); readHoldSig = sig;
    readHoldsEl.hidden = !h && cmds.length === 0;
    if (!h && cmds.length === 0) { readHoldsEl.replaceChildren(); if (had) { try { readTa.focus(); } catch (x) { /* 무시 */ } } return; }
    const rows = [];
    if (h) {
      const row = el('div', 'read-fill'); row.setAttribute('role', 'listitem');
      const tag = el('span', 'read-fill-tag', T(h.why === 'ready' ? 'read.hold.tag.ready' : 'read.hold.tag')); const tx = el('span', 'read-fill-text', h.text); tx.title = h.text.slice(0, 500);
      const x = el('button', 'btn read-fill-go', T('read.hold.cancel')); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.hold.cancel.aria'));
      x.addEventListener('click', () => { readHoldCancel(); });
      row.append(tag, tx, x); rows.push(row);
    }
    cmds.forEach((c, i) => {
      const row = el('div', 'read-fill read-cmd-hold'); row.setAttribute('role', 'listitem');
      const tag = el('span', 'read-fill-tag', T('read.hold.tag.busy')); const tx = el('span', 'read-fill-text', c); tx.title = c.slice(0, 500);
      const x = el('button', 'btn read-fill-go', T('read.hold.cancel')); x.type = 'button'; x.disabled = dis && i === 0; x.setAttribute('aria-label', T('read.hold.cancel.cmd.aria'));
      x.addEventListener('click', () => { readCmdCancel(i, c); });
      row.append(tag, tx, x); rows.push(row);
    });
    readHoldsEl.replaceChildren(...rows);
    if (had && !readHoldsEl.contains(document.activeElement)) { try { readTa.focus(); } catch (e2) { /* 무시 */ } }
  }
  function readHoldAdd() { // Enter(또는 보내기 단추): 입력창의 글을 맡아 둔 글에 더하고 입력창을 비운다. 터미널에는 쓰지 않는다
    const id = readCurId; const raw = readTa.value;
    const blockKey = (readHolds.has(id) ? readHolds.get(id).why : readHoldWhy()) === 'ready' ? 'readyblock' : 'holdblock';
    if (readAtts.length > 0) { readNoteKey = blockKey; renderReadInput(); return; }
    const cardTexts = readPasteTexts();
    if (cardTexts.length > 0) { readNoteKey = blockKey; renderReadInput(); return; } // 붙여넣은 글 카드는 맡지 않는다(이름 줄 번호가 겹치고 되돌릴 때 카드로 돌아오지 못한다). 카드와 글은 그대로 둔다
    if (raw.trim() === '' && cardTexts.length === 0) return;
    if (Lib.readPasteCmdBlock(cardTexts, raw)) { readNoteKey = /^\s*\//.test(raw) ? 'pastecmd' : 'pastecmd2'; renderReadInput(); return; }
    const out = cardTexts.length ? Lib.readPasteSend(cardTexts, raw) : raw;
    const cur = readHolds.get(id);
    const r = Lib.compHoldAdd(cur ? cur.text : '', out);
    if (!r.ok) { readNoteKey = r.reason === 'slash' ? blockKey : r.reason === 'toolong' ? 'holdlong' : ''; renderReadInput(); return; }
    readHolds.set(id, { text: r.text, endAt: null, why: cur ? cur.why : (readHoldWhy() || 'comp') });
    if (cardTexts.length) { readPastes.delete(id); readPasteOpenId = null; readPasteSig = ''; }
    readTa.value = ''; readLastFill = ''; readNoteKey = ''; readFitTa(); readHoldSig = ''; renderReadInput();
  }
  function readHoldRestore(id, noteKey) { // 맡아 둔 글을 지우고 그 작업 공간의 입력창(활성이면 입력칸, 아니면 맡겨 둔 글)에 앞에 붙여 되돌린다
    const h = readHolds.get(id); if (!h) return;
    readHolds.delete(id); readHoldSig = '';
    if (id === activeId && id === readCurId) {
      readTa.value = Lib.compHoldRestore(h.text, readTa.value); readLastFill = ''; readNoteKey = noteKey || ''; readFitTa();
      const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    } else readDrafts.set(id, Lib.compHoldRestore(h.text, readDrafts.get(id) || ''));
    renderReadInput();
  }
  function readHoldCancel() { if (readSending || readFillBusy || !readCurId || readCurId !== activeId) return; readHoldRestore(readCurId, ''); readTa.focus(); }
  async function readHoldSend(id) { // 평소의 보내기 길(window.maru.readSend)로 한 번 보낸다. main 이 거부하면 다시 시도하지 않고 글을 입력창으로 되돌린다
    const h = readHolds.get(id); if (!h || readSending) return;
    readSending = true; readSendId = id; readNoteKey = ''; renderReadInput();
    let res = null;
    try { res = await window.maru.readSend(id, h.text); } catch (x) { res = null; }
    readSending = false; readSendId = null;
    if (res && res.ok === true) {
      readSentScroll(id);
      readHolds.delete(id); readHoldSig = '';
      readSurfHold = true; readLastFill = '';
      if (res.queued === true && id === activeId) readNoteKey = 'queued';
      renderReadStatus();
    } else {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      const hh = readHolds.get(id);
      if (hh && r === 'settling' && (hh.tries || 0) < 5) { hh.tries = (hh.tries || 0) + 1; hh.endAt = null; readHoldSig = ''; renderReadInput(); return; } // 출력이 아직 가라앉지 않았다(main 이 아무것도 쓰지 않았다): 글을 맡은 채로 두고 다음 판정에서 다시 보낸다. 다섯 번까지
      readHoldRestore(id, id === activeId ? readFailKey(r) : '');
      renderReadStatus();
    }
    if (id === activeId && !readEl.hidden && (document.activeElement === document.body || readInputBox.contains(document.activeElement))) readTa.focus(); // 사용자가 다른 곳(터미널 등)에 치고 있으면 포커스를 가져오지 않는다
  }
  function readHoldTick() { // 1초마다(syncWs 끝): 맡아 둔 글을 보낼지 판정하고 그대로 움직인다. 비활성 작업 공간의 글은 활성이 될 때까지 둔다
    for (const k of [...readHolds.keys()]) if (!wsList.some((w) => w.id === k)) readHolds.delete(k); // 닫힌 작업 공간의 글은 버린다
    for (const [k, v] of readHolds) if (k !== activeId) v.endAt = null; // 다른 작업 공간에 가 있는 동안에는 셈을 멈춘다: 돌아오면 가라앉기 대기와 60초를 처음부터 센다
    const id = activeId; const h = id ? readHolds.get(id) : null;
    if (!h || id !== readCurId) return;
    const now = Date.now(); const comp = readSessSrc() === 'precompact';
    const seen = document.visibilityState === 'visible' && document.hasFocus(); // 사용자가 이 창을 보고 있을 때만 센다. 창이 가려져 있거나 다른 앱을 쓰는 동안에는 보내지도 포기하지도 않는다
    if (comp || !seen) h.endAt = null; else if (h.endAt === null) h.endAt = now;
    if (!seen) return;
    const v = Lib.compHoldVerdict({ comp, sinceEndMs: h.endAt === null ? null : now - h.endAt, active: id === activeId, readOn: readCurOn, visible: !readEl.hidden, modal: modalOpen(), sending: readSending || readFillBusy, ask: !!readAskCur(), ended: readEndedFlag(), lock: readLock() });
    if (v === 'send') readHoldSend(id); else if (v === 'giveup') readHoldRestore(id, 'holdgiveup');
  }
  // ---- 작업 중 슬래시 명령 맡아 두기(R45)와 모델 바꾸기(R46) ----
  // 작업 중·압축 중·준비 중·권한 대기 중에 쓴 슬래시 명령은 터미널에 쓰지 않고 렌더러 메모리에 순서대로 맡아 둔다(작업 공간마다 다섯 개까지).
  // 쉬는 중이 되고 1.5초 가라앉으면 맨 앞 하나를 평소의 보내기 길(window.maru.readSend, main 이 허용 목록·화면 확인을 다시 한다)로 보낸다. 하나를 보낸 뒤에는 3초를 더 기다린다.
  // Claude Code 의 대기열에 넣지 않는 까닭: 대기열에 글이 있을 때 고른 슬래시 명령이 평문으로 나간 사례가 있다. 앱이 맡으면 쉬는 중의 검증된 길만 쓴다
  const readCmdQ = new Map(); // 작업 공간 id -> { list:[명령 글], endAt(쉬는 중을 처음 본 시각), after(마지막으로 보낸 시각), tries }
  const READ_CMD_AFTER_MS = 3000;
  function readCmdWaitish() { // 맡아 둔 명령이 기다릴 상태인가: 작업 중(대기열에 넣을 수 있든 없든)·압축 중·권한 대기·곧 풀릴 잠금
    const lock = readLock();
    return readSessSrc() === 'precompact' || readBusySend() || lock === 'busy' || lock === 'wait' || READ_READY_HOLD.includes(lock);
  }
  function readCmdIsSlash(raw) { return /^\s*\//.test(raw) && !Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items); }
  function readCmdHoldable() { // 입력창의 글을 Enter 로 맡아 둘 모양·상태인가: 슬래시 글(여러 줄이면 둘째 줄부터 인자)이고 이미지·카드·답글이 없고, 기다릴 상태이거나 이미 맡아 둔 명령이 있다(순서를 지킨다)
    if (!readCurId || readCurId !== activeId || readLock() === 'ended') return false;
    if (readAtts.length || readPasteCards().length || readReplies.get(readCurId)) return false;
    if (!readCmdIsSlash(readTa.value)) return false;
    const q = readCmdQ.get(readCurId);
    return readCmdWaitish() || (!!q && q.list.length > 0);
  }
  function readCmdPush(id, text) { // 맡아 둔 명령 끝에 더한다. 결과 { ok } | { ok:false, reason }
    const q = readCmdQ.get(id) || { list: [], endAt: null, after: 0, tries: 0 };
    const r = Lib.cmdHoldAdd(q.list, text, (readCmdCache.get(id) || {}).items);
    if (!r.ok) return r;
    q.list = r.list; readCmdQ.set(id, q); readHoldSig = '';
    return { ok: true };
  }
  function readCmdHoldTry() { // readSendNow 의 앞: true 면 이 Enter 를 맡아 두기로 처리했다
    if (!readCmdHoldable()) return false;
    const id = readCurId; const raw = readTa.value;
    const alias = Lib.readModelCmd(raw);
    if (alias !== null) { readTa.value = ''; readLastFill = ''; readFitTa(); readCmdModelPick(alias); return true; } // 직접 쓴 `/model <별칭>` 도 목록에서 고른 것과 같게(맡아 둔 모델 바꾸기를 그 자리에서 바꾼다)
    {
      const act = readSlashAction(raw);
      if (act === 'wait') { readCmdFetch(id); renderReadInput(); return true; } // 목록이 올 때까지 맡지 않는다
      const sel = readCmdShown[readCmdSel]; const word = (/^\s*\/(\S*)/.exec(raw) || [])[1];
      if (act === 'fill' && sel) { readCmdFill(sel.name); return true; }
      if (act === 'send' && sel && typeof word === 'string' && sel.name !== word.toLowerCase()) { readCmdFill(sel.name); return true; }
    }
    const r = readCmdPush(id, raw);
    if (!r.ok) { readNoteKey = r.reason === 'invalid' ? 'invalid' : r.reason; renderReadInput(); return true; }
    readTa.value = ''; readLastFill = ''; readFitTa();
    readNoteKey = Lib.readModelCmd(raw) !== null ? 'modelheld' : 'cmdheld'; renderReadInput();
    return true;
  }
  function readCmdModelPick(alias) { // 모델 목록에서 골랐다(R46). 기다릴 상태면 맡아 두고, 아니면 곧바로 보낸다
    const id = readCurId; if (!id || id !== activeId || !readCurOn || readLock() === 'ended') return;
    if (!Lib.READ_MODEL_ALIASES.includes(alias)) return;
    const text = '/model ' + alias; const q0 = readCmdQ.get(id);
    const at = q0 ? q0.list.findIndex((c, i) => Lib.readModelCmd(c) !== null && !(i === 0 && readSending)) : -1; // 앞서 맡아 둔(아직 보내지 않은) 모델 바꾸기는 그 자리에서 새로 고른 것으로 바꾼다
    if (at >= 0) { q0.list[at] = text; readHoldSig = ''; readNoteKey = 'modelheld'; renderReadInput(); return; }
    const r = readCmdPush(id, text);
    if (!r.ok) { readNoteKey = r.reason; renderReadInput(); return; }
    const waitish = readCmdWaitish() || readHolds.has(id) || readSending || readFillBusy || modalOpen() || !!readAskCur() || readCmdQ.get(id).list.length > 1;
    readNoteKey = waitish ? 'modelheld' : ''; renderReadInput();
    if (!waitish) readCmdSend(id, false); // 사용자가 방금 고른 것이므로 평소 보내기와 같다(auto 아님)
  }
  function readCmdCancel(i, text) { // 맡아 둔 명령 하나를 지우고 입력창이 비어 있으면 그 글을 되돌린다
    const id = readCurId; if (!id || id !== activeId) return;
    const q = readCmdQ.get(id); if (!q || q.list[i] !== text || (i === 0 && readSending)) return;
    q.list.splice(i, 1); if (!q.list.length) readCmdQ.delete(id); readHoldSig = '';
    readTa.value = Lib.compHoldRestore(text, readTa.value); readLastFill = ''; readFitTa();
    readNoteKey = ''; renderReadInput(); readTa.focus();
  }
  function readCmdGiveup(id, noteKey) { // 맨 앞 명령을 입력창으로 되돌린다(R45). 나머지는 맡은 채로 둔다
    const q = readCmdQ.get(id); if (!q || !q.list.length) return;
    const text = q.list.shift(); q.endAt = null; q.tries = 0; if (!q.list.length) readCmdQ.delete(id); readHoldSig = '';
    if (id === activeId && id === readCurId) { readTa.value = Lib.compHoldRestore(text, readTa.value); readLastFill = ''; readNoteKey = noteKey || ''; readFitTa(); }
    else readDrafts.set(id, Lib.compHoldRestore(text, readDrafts.get(id) || ''));
    renderReadInput();
  }
  async function readCmdSend(id, auto) { // 맨 앞 명령 하나를 평소의 보내기 길로 보낸다. 거부되면 settling·rate 는 다섯 번까지 다시, 그 밖에는 입력창으로 되돌린다. auto: 앱이 스스로 보낸다(main 이 터미널 입력줄의 글을 지우는 길로 가지 않는다)
    const q = readCmdQ.get(id); if (!q || !q.list.length || readSending) return;
    const text = q.list[0];
    readSending = true; readSendId = id; readNoteKey = ''; renderReadInput();
    let res = null;
    try { res = await window.maru.readSend(id, text, undefined, undefined, auto === true); } catch (x) { res = null; }
    readSending = false; readSendId = null;
    const qq = readCmdQ.get(id);
    if (res && res.ok === true) {
      if (qq && qq.list[0] === text) { qq.list.shift(); qq.endAt = null; qq.after = Date.now(); qq.tries = 0; if (!qq.list.length) readCmdQ.delete(id); }
      const alias = Lib.readModelCmd(text);
      if (alias) readModelWant.set(id, { alias, from: id === readCurId ? readModelName : '', at: Date.now() });
      readSentScroll(id); readSurfHold = true; readLastFill = ''; readHoldSig = ''; readModelSig = '';
      if (id === readCurId) renderReadModel(readModelName);
      renderReadStatus();
    } else {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      if (qq && qq.list[0] === text && (r === 'settling' || r === 'rate') && qq.tries < 5) { qq.tries++; qq.endAt = null; readHoldSig = ''; renderReadInput(); return; }
      if (qq && qq.list[0] === text) readCmdGiveup(id, id === activeId ? (readFailKey(r) === 'invalid' ? 'cmdgiveup' : readFailKey(r)) : '');
      renderReadStatus();
    }
    if (id === activeId && !readEl.hidden && (document.activeElement === document.body || readInputBox.contains(document.activeElement))) readTa.focus();
  }
  function readCmdTick() { // 1초마다(readHoldTick 끝): 맡아 둔 명령을 보낼지 판정한다. 판정 모양은 압축 중 맡아 두기와 같다(Lib.compHoldVerdict)
    for (const k of [...readCmdQ.keys()]) if (!wsList.some((w) => w.id === k)) readCmdQ.delete(k); // 닫힌 작업 공간의 명령은 버린다
    for (const [k, v] of readCmdQ) if (k !== activeId) v.endAt = null;
    const id = activeId; const q = id ? readCmdQ.get(id) : null;
    if (!q || !q.list.length || id !== readCurId) return;
    const now = Date.now();
    const waitish = readCmdWaitish() || readHolds.has(id) || now - q.after < READ_CMD_AFTER_MS; // 맡아 둔 글(압축 중·준비 중)이 먼저 나간다
    const seen = document.visibilityState === 'visible' && document.hasFocus();
    if (waitish || !seen) q.endAt = null; else if (q.endAt === null) q.endAt = now;
    if (!seen) return;
    const v = Lib.compHoldVerdict({ comp: waitish, sinceEndMs: q.endAt === null ? null : now - q.endAt, active: id === activeId, readOn: readCurOn, visible: !readEl.hidden, modal: modalOpen(), sending: readSending || readFillBusy, ask: !!readAskCur(), ended: readEndedFlag(), lock: readLock() });
    if (v === 'send') readCmdSend(id, true); else if (v === 'giveup') readCmdGiveup(id, 'cmdgiveup');
  }
  async function readFillDrop(fid) {
    if (readFillBusy || readSending || !activeId || activeId !== readCurId) return;
    const id = readCurId; readFillBusy = true; renderReadInput();
    try { await window.maru.readFillDrop(id, fid); } catch (x) { /* 무시 */ }
    readFillBusy = false; if (readNoteKey === 'pastebusy') readNoteKey = ''; await syncWs(); renderReadInput(); if (id === readCurId) readTa.focus();
  }
  async function readFillGo(fid) { // 채우기·덧붙이기. 첨부가 있으면 채우지 않는다(블록 단추 readSurfFill 은 첨부를 두고 글만 바꾼다). 단추 채우기와 같이 채운 뒤 Enter 를 잠깐 막고, Enter 는 보내지 않는다
    if (readFillBusy || readSending || !activeId || activeId !== readCurId || readEl.hidden || modalOpen() || readEndedFlag()) return;
    const id = readCurId; const item = readFillsShown().find((f) => f.id === fid); if (!item) return;
    if (readAtts.length > 0) { readNoteKey = 'fillatt'; renderReadInput(); return; }
    const pre = Lib.readFillAppend(readTa.value, item.text, readPasteTexts()); // 길이는 take 를 부르기 전에 띠의 글과 카드 글까지 합쳐 먼저 본다(이 글은 길이 판정에만 쓴다. 넣는 글은 main 이 돌려준 것)
    if (!pre.ok) { readNoteKey = pre.reason === 'toolong' ? 'fillfull' : 'fillstale'; renderReadInput(); return; } // 합친 글이 너무 길면 붙이지 않는다(띠는 그대로)
    readFillBusy = true; renderReadInput(); // 기다리는 동안 입력창을 잠가 글이 바뀌지 않게 한다
    let res = null; try { res = await window.maru.readFillTake(id, fid); } catch (x) { res = null; }
    readFillBusy = false;
    const c = res && res.ok === true && typeof res.text === 'string' ? Lib.readCleanSend(res.text) : { ok: false };
    if (!c.ok) { readNoteKey = res && res.reason === 'stale' ? 'fillstale' : 'fillnow'; await syncWs(); renderReadInput(); return; } // 없어진 띠만 "이미 없어졌다". 거부 이유가 inactive·invalid 이거나 응답이 없으면 "지금은 채울 수 없다"
    if (id !== readCurId) { // 기다리는 사이 작업 공간을 바꿨다: 글을 잃지 않게 그 작업 공간의 맡겨 둔 글에 넣고 알린다
      const put = Lib.readFillAppend(readDrafts.get(id) || '', c.text, (readPastes.get(id) || []).map((x) => x.text));
      const base = readDrafts.get(id) || '';
      readDrafts.set(id, put.ok ? put.text : (base.trim() === '' ? c.text : base.replace(/\s+$/, '') + '\n' + c.text)); // 길이 검사는 take 전에 했으므로 보통 put.ok 다. 아니어도 글은 버리지 않는다
      readNoteKey = 'fillmoved'; await syncWs(); renderReadInput(); return;
    }
    const put = Lib.readFillAppend(readTa.value, c.text, readPasteTexts());
    if (!put.ok) { readNoteKey = 'fillfull'; readTa.value = readTa.value.trim() === '' ? c.text : readTa.value.replace(/\s+$/, '') + '\n' + c.text; readFitTa(); await syncWs(); renderReadInput(); return; } // 글은 버리지 않는다(길이 검사는 take 전에 했으므로 보통 여기 오지 않는다)
    readTa.value = put.text; readLastFill = put.text; readNoteKey = 'fillok'; readFillAt = Date.now(); readFillHeld = readEnterDown; readFitTa();
    await syncWs(); renderReadInput();
    readTa.focus(); const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    window.maru.readMark('fill');
  }
  // ---- 붙여넣은 글 카드: 입력창에 긴 글(여러 줄 또는 800자 이상)을 붙이면 입력창에 넣지 않고 상자 위쪽에 카드로 접는다. 카드를 누르면 상자 위에 전체 글 미리보기. 글은 모두 textContent 로만 넣는다 ----
  const readPastesEl = $('read-pastes'); const readPasteView = $('read-paste-view'); const readPasteTitle = $('read-paste-title'); const readPastePre = $('read-paste-pre');
  const readPasteUnfoldBtn = $('read-paste-unfold'); const readPasteCloseBtn = $('read-paste-close');
  const readPasteCards = () => (readCurId ? readPastes.get(readCurId) || [] : []);
  const readPasteTexts = () => readPasteCards().map((c) => c.text);
  function readPasteClose(focus) { if (readPasteOpenId === null) return; readPasteOpenId = null; renderReadPastes(); if (focus) { try { readTa.focus(); } catch (x) { /* 무시 */ } } }
  const readReplyEl = $('read-reply');
  function renderReadReply() { // 입력창 위 답글 인용 줄: 꺾인 화살표, 인용 한 줄, × (R43)
    const on = readCurOn && !readEl.hidden && !readEndedFlag();
    const r = on && readCurId ? readReplies.get(readCurId) || null : null; const dis = readSending || readFillBusy;
    const sig = lang + '|' + dis + '|' + (r ? r.text.length + ':' + readHash(r.text) : '');
    if (sig === readReplySig) return;
    readReplySig = sig;
    const had = readReplyEl.contains(document.activeElement);
    readReplyEl.hidden = !r;
    if (!r) { readReplyEl.replaceChildren(); if (had) { try { readTa.focus(); } catch (x) { /* 무시 */ } } return; }
    const show = Lib.readReplyShow(r.text);
    const t = el('span', 'read-reply-t', '\u201C' + show + '\u201D'); t.title = Lib.readReplyQuote(r.text).slice(0, 600);
    const x = el('button', 'read-reply-x', '×'); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.reply.cancel')); x.title = T('read.reply.cancel');
    x.addEventListener('click', () => { if (readCurId) readReplies.delete(readCurId); readReplySig = ''; renderReadInput(); try { readTa.focus(); } catch (e) { /* 무시 */ } });
    readReplyEl.setAttribute('aria-label', T('read.reply.label', { t: show }));
    readReplyEl.replaceChildren(surfSvgIcon(READ_ACT_ICON_D.reply, 'read-act-ic'), t, x);
  }
  function renderReadPastes() {
    const on = readCurOn && !readEl.hidden && !readEndedFlag();
    const all = readPasteCards(); const cards = on ? all : []; const dis = readSending || readFillBusy;
    if (readPasteOpenId !== null && !all.some((c) => c.id === readPasteOpenId)) readPasteOpenId = null; // 카드가 없어졌을 때만 닫는다(읽기 화면이 아직 숨어 있는 동안 불려도 열림 표시를 지우지 않는다)
    const sig = lang + '|' + dis + '|' + readPasteOpenId + '|' + cards.map((c) => c.id + ':' + c.text.length + ':' + c.text.slice(0, 40)).join('\u0001');
    if (sig === readPasteSig) return;
    readPasteSig = sig;
    const had = readPastesEl.contains(document.activeElement);
    readPastesEl.hidden = cards.length === 0;
    readPastesEl.replaceChildren(...cards.map((c, ci) => {
      const info = Lib.readPasteInfo(c.text); const label = T(info.kind === 'lines' ? 'read.paste.label' : 'read.paste.labelc', { name: Lib.readPasteName(ci), n: info.num });
      const w = el('div', 'read-pcard-w'); w.setAttribute('role', 'listitem');
      const b = el('button', 'read-pcard' + (c.id === readPasteOpenId ? ' on' : '')); b.type = 'button'; b.disabled = dis; b.title = T('read.paste.open'); b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(c.id === readPasteOpenId));
      b.append(el('span', 'read-pcard-pre', c.text.slice(0, 240)), el('span', 'read-pcard-l', label));
      b.addEventListener('click', () => { readPasteOpenId = readPasteOpenId === c.id ? null : c.id; renderReadPastes(); });
      const x = el('button', 'read-pcard-x', '×'); x.type = 'button'; x.disabled = dis; x.setAttribute('aria-label', T('read.paste.remove'));
      x.addEventListener('click', () => { readPasteRemove(c.id); });
      w.append(x, b); return w;
    }));
    if (had && !readPastesEl.contains(document.activeElement)) { try { readTa.focus(); } catch (x) { /* 무시 */ } }
    const open = cards.find((c) => c.id === readPasteOpenId);
    readPasteView.hidden = !open;
    if (open) { const info = Lib.readPasteInfo(open.text); readPasteTitle.textContent = T('read.paste.head', { lines: info.linesText, chars: info.charsText }); if (readPastePre.textContent !== open.text) readPastePre.textContent = open.text; readPasteUnfoldBtn.disabled = dis; }
    else if (readPastePre.textContent !== '') readPastePre.textContent = '';
    readPasteCloseBtn.textContent = T('read.paste.close'); readPasteUnfoldBtn.textContent = T('read.paste.unfold');
  }
  function readPasteRemove(cid) {
    if (readSending || readFillBusy || !readCurId) return;
    const rest = readPasteCards().filter((c) => c.id !== cid);
    if (rest.length) readPastes.set(readCurId, rest); else readPastes.delete(readCurId);
    if (readPasteOpenId === cid) readPasteOpenId = null;
    readPasteSig = ''; renderReadInput(); try { readTa.focus(); } catch (x) { /* 무시 */ }
  }
  function readPasteUnfold() { // 카드를 없애고 글을 입력창의 커서 자리에 넣는다
    if (readSending || readFillBusy || !readCurId || readCurId !== activeId) return;
    const open = readPasteCards().find((c) => c.id === readPasteOpenId); if (!open) return;
    const rest = readPasteCards().filter((c) => c.id !== open.id).map((c) => c.text);
    const r = Lib.readPasteUnfold(readTa.value, readTa.selectionStart, readTa.selectionEnd, open.text, rest);
    if (!r.ok) { readNoteKey = 'unfoldlong'; renderReadInput(); return; } // 풀면 입력창의 글과 다른 카드를 합친 길이가 한도를 넘는다
    const left = readPasteCards().filter((c) => c.id !== open.id);
    if (left.length) readPastes.set(readCurId, left); else readPastes.delete(readCurId);
    readPasteOpenId = null; readTa.value = r.value; readNoteKey = ''; readLastFill = ''; readFitTa(); readPasteSig = ''; renderReadInput();
    readTa.focus(); try { readTa.setSelectionRange(r.caret, r.caret); } catch (x) { /* 무시 */ }
  }
  readPasteUnfoldBtn.addEventListener('click', readPasteUnfold);
  readPasteCloseBtn.addEventListener('click', () => { readPasteClose(true); });
  function readPasteFromEvent(e) { // 글 붙여넣기: 길면 카드로 접는다. true 면 이 이벤트를 처리했다(기본 동작 취소). 짧은 한 줄 글은 기본 동작 그대로 입력창에 들어간다
    const cd = e.clipboardData; if (!cd || typeof cd.getData !== 'function') return false;
    let raw = ''; try { raw = cd.getData('text/plain'); } catch (x) { raw = ''; }
    if (!Lib.readPasteShouldFold(raw)) return false;
    e.preventDefault();
    const id = readCurId; if (!id || id !== activeId) return true;
    if (readSending || readFillBusy) { readNoteKey = 'pastebusy'; renderReadInput(); return true; } // 보내는 중·채우는 중에는 받지 않고 알린다(글은 클립보드에 그대로 있다)
    const text = Lib.readPasteJoin([raw], '');
    const ok = Lib.readPasteAccept(readPasteTexts(), readTa.value, text);
    if (!ok.ok) { readNoteKey = ok.reason === 'max' ? 'pastemax' : 'pastelong'; renderReadInput(); return true; }
    readPastes.set(id, [...readPasteCards(), { id: 'p' + (++readPasteSeq), text }]); readNoteKey = ''; readPasteSig = ''; renderReadInput();
    return true;
  }
  function renderReadInput() {
    if (readLoaded && !readItems.length && readPrevClear() !== readPrevShown) { if (!readPrevClear()) readPrevErr = ''; readRender(); } // 빈 화면의 「이전 대화 다시 열기」를 작업 공간 목록의 값에 맞춘다
    const lock = readLock(); const wait = lock === 'wait';
    const holdMode = readHoldMode(); // 압축 중: 잠금 안내 대신 "압축이 끝난 뒤 보낸다" 안내를 보이고 Enter 는 글을 맡아 둔다
    const lockKey = holdMode ? (readHoldWhy() === 'ready' ? 'readyhold' : 'comphold') : lock;
    const bsend = lock === '' && readBusySend(); // 작업 중이지만 대기열에 넣을 수 있다
    renderReadEnded(); renderReadFills(); renderReadHolds(); renderReadPastes(); renderReadReply();
    let noteKey =lock === 'ended' ? '' : READ_ALERT_KEYS.includes(readNoteKey) && lock !== 'wait' ? readNoteKey : lockKey || readNoteKey || (bsend ? (readIsMac() ? 'busysend' : 'busysendc') : ''); // 잠긴 이유가 보내기 거부 이유보다 먼저다. 단 첫 메시지 길의 거부는 더 알려 주므로(터미널 확인) 일반 잠금 문구(first·draft)보다 앞선다
    const cmdHold = readCmdHoldable(); // 작업 중의 슬래시 명령은 맡아 둔다(R45): 단추를 잠그지 않는다
    const busyBlock = bsend && !cmdHold ? Lib.readBusyBlock(readTa.value, readAtts.length) : ''; // 맡을 수 없는 슬래시 글(이미지·카드·답글과 함께)은 단추를 잠그고 이유를 미리 알린다
    if (busyBlock !== '' && ['', 'busysend', 'busysendc', 'busycmd', 'busyatt'].includes(noteKey)) noteKey = busyBlock;
    else if (busyBlock === '' && (noteKey === 'busycmd' || noteKey === 'busyatt')) noteKey = bsend ? (readIsMac() ? 'busysend' : 'busysendc') : ''; // 명령·이미지를 지웠거나 작업이 끝났다: 지난 거부 이유를 남기지 않는다
    if (cmdHold && ['', 'busy', 'busysend', 'busysendc', 'comphold', 'readyhold', 'busycmd'].includes(noteKey)) noteKey = 'cmdhold';
    if (noteKey === 'touched') { const aw = wsList.find((x) => x.id === activeId); noteKey = Lib.readTouchedKey(noteKey, aw && typeof aw.src === 'string' ? aw.src : ''); } // 마지막 터미널 입력이 앱이 쓴 것이면 원인을 밝히는 문구로(잠금 판정은 그대로)
    const permCard = !readMenuEl.hidden && !!readMenuRefs && !!readMenuRefs.perm; // 권한 질문 카드가 떠 있다: 터미널로 가라는 안내와 단추를 보이지 않는다(R35)
    const permDone = Date.now() - readPermDoneAt < 3000;
    if (permDone && !permCard && noteKey === 'wait') noteKey = '';
    if (permCard && (noteKey === 'wait' || noteKey === '' || noteKey === 'busy' || noteKey.startsWith('busysend'))) noteKey = 'permcard';
    if (readQueueOn && readTa.value === '' && !readDropMsg && (noteKey === '' || noteKey === 'busy' || noteKey === 'queued' || noteKey.startsWith('busysend'))) noteKey = readIsMac() ? 'queuekey' : 'queuekeyc'; // 대기열에 글이 있다: 지금 보내는 방법을 알린다(R49)
    if (noteKey === '' && readAskCur()) noteKey = 'ask'; // 질문이 떠 있으면 입력창 아래에 먼저 답하라고 알린다(입력창을 잠그지는 않는다)
    // 읽기 화면 우선 보내기로 나갈 상태: 터미널 입력줄의 글이 지워질 수 있음을 미리 알린다. 이미지를 붙인 글도 같은 길로 간다
    const fw = lock === '' && !bsend && !readDevSend ? wsList.find((x) => x.id === activeId) : null;
    if (fw && fw.sf === true && noteKey === '') noteKey = 'force';
    const txt = readDropMsg || (noteKey ? T('read.input.' + noteKey, { max: Lib.readPasteNum(Lib.READ_SEND_MAX) }) : '');
    readInputBox.classList.toggle('wait', wait); readInputNote.classList.toggle('wait', wait);
    const undo = !readDropMsg && noteKey === 'fillswap' && readFillPrev !== null; const sig = txt + (undo ? '\n+undo' : '');
    if (readNoteSig !== sig) { readNoteSig = sig; if (undo) readInputNote.replaceChildren(document.createTextNode(txt + ' '), noteButton(T('read.input.fillundo'), readFillUndo)); else readInputNote.textContent = txt; } // 「되돌리기」 단추가 있는 동안은 다시 그리지 않는다(포커스를 잃지 않게)
    readInputNote.hidden = txt === '';
    const btnCtx = { on: readCurOn && !!readCurId && readCurId === activeId, ux: readUx(), comp: !readDevStop && readSessSrc() === 'precompact', ask: !!readAskCur(), ended: lock === 'ended' };
    const stopOn = Lib.readStopBtnShow(btnCtx); if (readStopBtn.hidden === stopOn) readStopBtn.hidden = !stopOn; // 중단 단추: 작업 중일 때만 보인다(Esc 로 멈추기와 같은 조건)
    const stopOff = readStopping || readSending; if (readStopBtn.disabled !== stopOff) readStopBtn.disabled = stopOff; // 보내는 중에는 readStopNow 가 받지 않으므로 단추도 잠근다
    const waitOn = Lib.readWaitBtnShow(btnCtx) && !permCard && !permDone; if (readWaitTermBtn.hidden === waitOn) readWaitTermBtn.hidden = !waitOn; // 「터미널에서 답하기」: 터미널이 답을 기다릴 때만 보인다
    readFootEl.classList.toggle('has-wait-term', waitOn && !readDropMsg); // 긴 일시 안내가 떠 있는 동안에는 안내가 줄을 바꿀 수 있게 둔다
    readSendBtn.disabled = readSending || busyBlock !== '' || (lock !== '' && !holdMode && !cmdHold) || (readTa.value.trim() === '' && readAtts.length === 0 && readPasteCards().length === 0); // 보내는 중에는 잠가 두 번 보내지 않게 한다. 글이 비어도 첨부가 있으면 보낼 수 있다
    renderReadAtt();
    const ro = (readSending && readSendId === readCurId) || readFillBusy; if (readTa.readOnly !== ro) readTa.readOnly = ro; // 보내는 동안 그 글이 든 입력창은 읽기 전용: 보낸 글과 그 사이에 쓴 글이 섞이지 않는다
    const bl = T(bsend || cmdHold ? 'read.send.queue' : 'read.send'); if (readSendBtn.textContent !== bl) readSendBtn.textContent = bl; // 작업 중에는 "대기열에 넣기"
    readGhostSync();
    const ghostOn = readGhost !== '' && readTa.value === '';
    const ph = ghostOn ? (readGhost.length > 80 ? readGhost.slice(0, 80) + '…' : readGhost) : readQueueOn ? T(readIsMac() ? 'read.input.phqueue' : 'read.input.phqueuec') : T('read.input.ph'); if (readTa.placeholder !== ph) readTa.placeholder = ph; // 대기열에 글이 있으면 입력창에 지금 보내기 키를 알린다(R49). 추천 글은 placeholder 속성으로만 넣는다(긴 글은 80자에서 자른다)
    if (readGhostTab.hidden === ghostOn) readGhostTab.hidden = !ghostOn;
    if (ghostOn) { const ad = T('read.ghost.aria', { text: readGhost }); if (readTa.getAttribute('aria-description') !== ad) readTa.setAttribute('aria-description', ad); } else if (readTa.hasAttribute('aria-description')) readTa.removeAttribute('aria-description'); // aria-live 는 쓰지 않는다
    readSurfRefresh();
    readCmdRefresh();
  }
  // ---- 터미널의 흐린 추천 글: 입력창이 비어 있고 "한가할 때 보내기" 상태일 때만 1초마다 이 작업 공간의 xterm 화면에서 읽는다. 읽기만 하고 pty 에는 쓰지 않는다 ----
  function readGhostWant() {
    if (!readCurOn || readEl.hidden || !readCurId || readCurId !== activeId || readSending || modalOpen()) return false;
    if (readLock() !== '' || readBusySend()) return false; // 입력 잠금·작업 중·권한 대기
    const ux = readUx(); if (ux === 'busy' || ux === 'waiting') return false;
    return readTa.value === '' && readAtts.length === 0;
  }
  function readGhostTick() {
    if (!readGhostWant()) { readGhostSync(); return; }
    let g = '';
    if (readDevGhost) g = '다음 단계로 넘어가 줘'; // 시험 전용: 가짜 값(터미널을 읽지 않는다)
    else { const e = terms.get(readCurId); if (e && e.term) { try { g = Lib.promptGhost(termSnapNow(e.term)); } catch (x) { g = ''; } } }
    if (g !== readGhost) { readGhost = g; renderReadInput(); }
  }
  function readGhostSync() { // 타이머를 켜고 끈다. 조건이 깨지면 추천 글을 지운다. renderReadInput 이 지나갈 때마다 부른다
    if (readGhostWant()) { if (!readGhostTimer) { readGhostTimer = setInterval(readGhostTick, 1000); readGhostTick(); } return; }
    if (readGhostTimer) { clearInterval(readGhostTimer); readGhostTimer = null; }
    if (readGhost !== '') readGhost = '';
  }
  function readGhostFill() { // Tab·→: 입력창에 추천 글 전체를 채우고 커서를 끝에 둔다. 보내지 않는다(Enter 는 사용자가 누른다)
    if (readGhost === '' || readTa.value !== '' || !readGhostWant()) return;
    const c = Lib.readCleanSend(readGhost); if (!c.ok) return;
    readTa.value = c.text; readGhost = ''; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readFitTa();
    const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  // ---- 첨부한 이미지: 표(token)만 가진다(경로는 main 만 안다). 작업 공간별로 맡겼다가 돌려준다(디스크에는 쓰지 않는다) ----
  const readAttBox = $('read-att');
  const READ_ATT_MAX = Lib.READ_ATT_MAX; const READ_PASTE_MAX = 10 * 1024 * 1024;
  const readAttSaved = new Map(); // 작업 공간 id -> [{ token, thumb }]
  let readAtts = []; // 지금 작업 공간의 첨부
  let readAttKey = '';
  const READ_THUMB_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/; // main 이 준 작은 미리보기만 쓴다(CSP 의 img-src data: 로 뜬다). 아니면 글 조각으로 둔다
  function renderReadAtt() {
    const key = readAtts.map((a) => a.token + (a.maybe ? '!' : '') + (a.thumb ? 't' : '')).join(',') + (readSending ? '|s' : '') + '|' + lang;
    if (key === readAttKey) return;
    readAttKey = key;
    readAttBox.textContent = '';
    readAtts.forEach((a, i) => {
      const x = el('button', 'read-att-x', '×'); x.type = 'button'; x.disabled = readSending; x.setAttribute('aria-label', T('read.att.remove', { n: i + 1 }));
      x.addEventListener('click', () => readAttRemove(a.token));
      const maybe = a.maybe ? el('span', 'read-att-maybe', T('read.att.maybe')) : null; // img-unsent 뒤: 터미널 입력줄에 들어갔을 수 있다
      if (a.thumb) { // 미리보기: 오른쪽 위에 지우기 단추를 겹친다
        const box = el('span', 'read-att-th'); box.setAttribute('role', 'listitem');
        const im = el('img'); im.draggable = false; im.src = a.thumb; im.alt = T('read.att.item', { n: i + 1 });
        box.append(im, x); if (maybe) box.append(maybe); readAttBox.append(box);
      } else {
        const chip = el('span', 'read-att-chip'); chip.setAttribute('role', 'listitem');
        chip.append(el('span', '', T('read.att.item', { n: i + 1 })));
        if (maybe) chip.append(maybe);
        chip.append(x); readAttBox.append(chip);
      }
    });
    readAttBox.hidden = readAtts.length === 0;
  }
  function readAttRemove(token) {
    if (readSending) return;
    const i = readAtts.findIndex((a) => a.token === token); if (i < 0) return;
    readAtts.splice(i, 1);
    const id = readCurId; renderReadInput();
    if (id) { try { Promise.resolve(window.maru.readPasteDrop(id, token)).catch(() => {}); } catch (x) { /* 무시 */ } }
    readTa.focus();
  }
  function readAttClear() { readAtts = []; readAttKey = ''; }
  let readPasting = false; let readDropMsg = ''; let readDropMsgTimer = null; // readDropMsg: 놓기 거부 안내(읽기 입력창 아래에 4초)
  readTa.addEventListener('paste', async (e) => {
    const cd = e.clipboardData; if (!cd || !cd.items) return;
    const items = Array.from(cd.items);
    if (!Lib.pasteIsImage(items.map((it) => ({ kind: it.kind, type: it.type })))) { readPasteFromEvent(e); return; } // 긴 글(여러 줄·800자 이상)은 카드로 접는다. 짧은 한 줄 글은 기본 동작 그대로 입력창에 들어간다. 이미지 붙여넣기는 아래 그대로
    // (이미지 붙여넣기: 아래는 기존 동작. 글 항목이 같이 와도 이미지인지는 pasteIsImage 가 정한다
    const img = items.find((it) => it.kind === 'file' && typeof it.type === 'string' && it.type.startsWith('image/'));
    e.preventDefault();
    const file = img ? img.getAsFile() : null;
    const id = readCurId;
    if (readSending || !id || id !== activeId) return;
    if (readAtts.length >= READ_ATT_MAX) { readNoteKey = 'maxatt'; renderReadInput(); return; }
    if (readPasting) return; // 진행 중인 붙여넣기 요청은 1개만(되풀이 paste 는 무시)
    readPasting = true;
    let res = null;
    try {
      if (file && file.size > 0 && file.size <= READ_PASTE_MAX) { // 먼저 paste 이벤트의 파일 바이트를 main 에 보낸다
        try { res = await window.maru.readPasteBytes(id, new Uint8Array(await file.arrayBuffer())); } catch (x) { res = null; }
      }
      if (!res || (res.ok !== true && res.reason === 'noimage')) { // 파일이 없거나 main 이 이미지로 풀지 못했을 때만 main 이 클립보드를 직접 읽는다
        try { res = await window.maru.readPasteImage(id); } catch (x) { res = null; }
      }
    } finally { readPasting = false; }
    if (!res || res.ok !== true || typeof res.token !== 'string') {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      if (r === 'busy') return; // 조용히 무시
      if (id === activeId) { readNoteKey = r === 'noimage' ? 'noimage' : r === 'toobig' ? 'toobig' : r === 'full' ? 'maxatt' : 'invalid'; renderReadInput(); }
      return;
    }
    const drop = () => { try { Promise.resolve(window.maru.readPasteDrop(id, res.token)).catch(() => {}); } catch (x) { /* 무시 */ } };
    if (id !== activeId || id !== readCurId || readSending || readAtts.length >= READ_ATT_MAX) { drop(); return; } // 기다리는 사이 작업 공간이 바뀌었거나 다른 붙여넣기가 먼저 찼다
    const thumb = typeof res.thumb === 'string' && res.thumb.length <= 400000 && READ_THUMB_RE.test(res.thumb) ? res.thumb : null;
    readAtts.push({ token: res.token, thumb }); readNoteKey = ''; renderReadInput();
  });
  function readDraftSwap(from, to) { // 작업 공간을 바꿀 때 쓰던 글을 맡기고 새 작업 공간의 글을 꺼낸다(디스크에는 쓰지 않는다)
    readLbFix = ''; readEnter.at = NaN;
    if (from) { if (readTa.value !== '') readDrafts.set(from, readTa.value); else readDrafts.delete(from); }
    const ids = new Set(wsList.map((x) => x.id)); for (const k of [...readDrafts.keys()]) if (!ids.has(k)) readDrafts.delete(k); // 닫힌 작업 공간의 글은 버린다
    readTa.value = to && readDrafts.has(to) ? readDrafts.get(to) : ''; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readCmdSel = 0; readGhost = ''; // 추천 글은 작업 공간을 바꾸면 바로 지운다
    readPasteOpenId = null; for (const k of [...readPastes.keys()]) if (!ids.has(k)) readPastes.delete(k); // 미리보기는 작업 공간을 바꾸면 닫는다. 닫힌 작업 공간의 카드는 버린다(카드는 작업 공간별로 남는다)
    if (readDevPaste && to && !(readPastes.get(to) || []).length) { // 시험 전용(readpaste·readpasteopen): 카드 2개(여러 줄 코드·한 줄짜리 긴 글)와 입력창의 글
      const en = lang === 'en'; const code = Array.from({ length: 24 }, (_, i) => (i === 0 ? 'function total(items) {' : i === 23 ? '}' : '  sum += items[' + i + '].price * items[' + i + '].qty;')).join('\n');
      const long = (en ? 'The report says the second batch took longer than the first, and the cause is still unclear. ' : '보고서에는 둘째 묶음이 첫째보다 오래 걸렸다고 적혀 있고 원인은 아직 모른다. ').repeat(en ? 10 : 22);
      readPastes.set(to, [{ id: 'p' + (++readPasteSeq), text: code }, { id: 'p' + (++readPasteSeq), text: long.trim() }]);
      if (readDevPasteOpen) readPasteOpenId = 'p' + (readPasteSeq - 1);
      if (readTa.value === '') readTa.value = en ? 'Please review both pasted texts.' : '붙여넣은 두 글을 같이 봐 줘.';
      readDevPaste = false;
    }
    if (readDevFill && to && readTa.value === '') { readTa.value = lang === 'en' ? 'Check the second section first.' : '둘째 구역부터 확인해 줘.'; readDevFill = false; } // 시험 전용(readfill): 쓰던 글이 있는 상태
    if (readDevHold && to && !readHolds.has(to)) { readHolds.set(to, { text: lang === 'en' ? 'Then run the checks again.\n\nAlso list which files changed after the compaction ends.' : '압축이 끝나면 점검을 다시 돌려 줘.\n\n그리고 바뀐 파일 목록도 정리해 줘.', endAt: null }); readHoldSig = ''; readDevHold = false; } // 시험 전용(readhold): 맡아 둔 글 한 개(터미널에는 쓰지 않는다)
    if (readDevCmd && to && readTa.value === '') { readTa.value = '/c'; readDevCmd = false; } // 시험 전용(readcmd): 입력창에 /c 를 넣어 목록이 열린 채로 둔다
    readFitTa();
    if (from) { if (readAtts.length) readAttSaved.set(from, readAtts); else readAttSaved.delete(from); }
    readAtts = []; readAttKey = '';
    for (const k of [...readAttSaved.keys()]) if (!ids.has(k)) readAttSaved.delete(k); // 닫힌 작업 공간의 첨부는 버린다
    if (to && readAttSaved.has(to)) { readAtts = readAttSaved.get(to); readAttSaved.delete(to); }
    if (readDevAtt && to && readAtts.length === 0) { const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; readAtts = [{ token: 'devatt1', thumb: px }, { token: 'devatt2', thumb: px }]; readAttKey = ''; readDevAtt = false; } // 시험 전용(readatt): 가짜 첨부 2개(미리보기 포함)를 한 번 붙인다
  }
  // ---- 대기열의 글 지금 보내기(R49): 작업 중에 넣은 글이 대기열에 있는 동안 맨 끝에 그 글과 「지금 바로 보내기」 단추를 보인다 ----
  // 대기열이 있는지는 이 작업 공간 터미널 화면의 대기열 줄(Lib.queueKeyShown)로만 본다. 읽기만 하고 pty 에는 쓰지 않는다. 보내기는 main 이 화면을 다시 확인한 뒤 Ctrl+X Ctrl+S 만 쓴다
  function readQueueScreen() {
    if (readDevQueue) return true;
    if (!readCurId || readCurId !== activeId) return false;
    const e = terms.get(readCurId); if (!e || !e.term) return false;
    try { return Lib.queueKeyShown(termScreenLines(e.term)); } catch (x) { return false; }
  }
  function readQueueTick() {
    const on = !!readCurId && readCurId === activeId && readCurOn && readUx() === 'busy' && readQueueScreen();
    if (!on) { const m = readQueuedMine.get(readCurId); if (m && Date.now() - m.at > 3000) readQueuedMine.delete(readCurId); } // 넣은 직후 화면에 줄이 뜨기 전 3초는 지우지 않는다
    if (on === readQueueOn) return;
    readQueueOn = on;
    if (on && /^queue(sent|gone|box|unsure)$/.test(readNoteKey)) readNoteKey = ''; // 새 대기열이 생겼다: 지난 결과 안내를 지운다
    readRender(); renderReadInput();
  }
  function readQueueEl() {
    const mine = readQueuedMine.get(readCurId) || (readDevQueue ? { text: T('read.queue.devtext'), at: 0 } : null);
    const wrap = el('div', 'read-queue'); wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', T('read.queue.aria'));
    let lastUser = null; for (let i = readItems.length - 1; i >= 0; i--) { const it = readItems[i]; if (it && it.role === 'user' && it.sys !== 'task' && it.sys !== 'agent') { lastUser = it; break; } }
    const shownText = (t) => (typeof t === 'string' ? Lib.readUserImgHide(Lib.readUserParts(t).text) : '').trim();
    const dup = !!mine && !!lastUser && Number.isFinite(lastUser.at) && lastUser.at * 1000 >= mine.at - 2000 && shownText(lastUser.text) === mine.text.trim(); // 대화 기록이 이미 그 글을 말풍선으로 그렸다: 단추만 둔다
    const txt = mine ? mine.text.trim() : '';
    if (dup) wrap.classList.add('dup');
    if (txt && !dup) wrap.append(el('div', 'read-queue-q', txt.length > 600 ? txt.slice(0, 600) + '…' : txt));
    const row = el('div', 'read-queue-row');
    const btn = el('button', 'read-queue-now', T(readQueueSending ? 'read.queue.sending' : 'read.queue.now')); btn.type = 'button';
    btn.disabled = readQueueSending || readSending; btn.title = T(readIsMac() ? 'read.queue.nowtip' : 'read.queue.nowtipc');
    btn.addEventListener('click', () => { readSendQueued(); });
    row.append(el('span', 'read-queue-tag', T(txt ? 'read.queue.tag' : 'read.queue.tagterm')), btn);
    wrap.append(row);
    return wrap;
  }
  async function readSendQueued() {
    if (readQueueSending || readSending || !activeId || activeId !== readCurId || modalOpen()) return;
    const id = activeId; readQueueSending = true; readRender();
    let res = null;
    try { res = await window.maru.readSendQueued(id); } catch (x) { res = null; } finally { readQueueSending = false; }
    if (id === activeId) {
      if (res && res.ok === true) { readQueuedMine.delete(id); readQueueOn = false; readDevQueue = false; readNoteKey = 'queuesent'; readSentScroll(id); }
      else { const r = res && typeof res.reason === 'string' ? res.reason : ''; readNoteKey = r === 'rate' ? '' : r === 'waiting' ? 'wait' : r === 'gone' || r === 'box' || r === 'unsure' ? 'queue' + r : 'queueunsure'; if (r === 'gone') { readQueuedMine.delete(id); } }
    }
    readRender(); renderReadInput();
  }
  async function readSendNow(opts) { // opts.now: 지금 보내기(Cmd/Ctrl+Enter). 쉬는 중이면 보통 보내기와 같다. 작업 중이면 대기열에 넣은 뒤 지금 보낸다
    if (readSending || !activeId || modalOpen()) return;
    if (opts && opts.now === true && readQueueOn && readTa.value.trim() === '' && readAtts.length === 0 && readPasteCards().length === 0) { readSendQueued(); return; } // 빈 입력창의 Cmd/Ctrl+Enter: 대기열에 있는 글을 지금 보낸다(R49)
    const nowKey = !!(opts && opts.now === true) && readBusySend(); // 화면이 쉬는 중으로 보였으면 지금 보내기를 요청하지 않는다(뜻하지 않게 작업을 끊지 않는다)
    if (activeId !== readCurId) { applyReadLayout(); return; } // 입력창의 글은 readCurId 작업 공간의 것이다. 다르면 보내지 않고 입력창을 지금 작업 공간에 맞춘 뒤 멈춘다
    if (readCmdHoldTry()) return; // 작업 중의 슬래시 명령: 터미널에 쓰지 않고 맡아 둔다(R45)
    if (readHoldMode() || (readHolds.has(readCurId) && readCurId === activeId && !readSending)) { readHoldAdd(); return; } // 압축이 끝나고 맡아 둔 글이 나가기 전의 몇 초: 새 글도 맡아 둔 글 뒤에 붙여 순서를 지킨다 // 압축 중: 터미널로 보내지 않고 압축이 끝난 뒤 보낼 글로 맡아 둔다(readSend 를 부르지 않는다)
    const id = activeId; const raw = readTa.value;
    const sentAtts = readAtts.slice(); const tokens = sentAtts.map((a) => a.token);
    const cardTexts = readPasteTexts(); const cardIds = readPasteCards().map((c) => c.id); // 붙여넣은 글 카드: 앞에 두고 입력창의 글을 맨 뒤에 둔 한 글로 보낸다
    if (raw.trim() === '' && tokens.length === 0 && cardTexts.length === 0) return;
    if (readLock() !== '') { renderReadInput(); return; }
    if (Lib.readPasteCmdBlock(cardTexts, raw)) { readNoteKey = /^\s*\//.test(raw) ? 'pastecmd' : 'pastecmd2'; renderReadInput(); return; } // 카드가 있으면 슬래시 명령은 보내지 않는다(명령에 긴 글이 섞이지 않게). 입력창 글이 아니라 카드 때문에 / 로 시작하면 문구가 다르다
    const reply = readReplies.get(id) || null; // 답글(R43): 인용을 <reply-to> 줄로 감싸 글 맨 앞에 둔다
    if (reply && /^\s*\//.test(raw) && !Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items)) { readNoteKey = 'replycmd'; renderReadInput(); return; } // 명령에 인용이 섞이지 않게 보내지 않는다
    const outBase = cardTexts.length ? Lib.readPasteSend(cardTexts, raw) : raw; // main 에 넘기는 글(카드가 없으면 입력창의 글 그대로). 카드 글은 <PASTEDn> 줄로 감싼다
    const out = reply ? Lib.readReplySend(reply.text, outBase) : outBase;
    if (cardTexts.length && outBase.length > Lib.READ_SEND_MAX) { readNoteKey = 'sendlong'; renderReadInput(); return; } // 카드와 입력창의 글을 합친 길이가 한도를 넘는다(카드가 없으면 main 이 같은 검사를 한다)
    if (reply && out.length > Lib.READ_SEND_MAX) { readNoteKey = 'replylong'; renderReadInput(); return; }
    const busyMode = readBusySend(); // 작업 중 보내기: 이미지 첨부와 슬래시 명령은 보내지 않는다(main 도 막는다)
    if (busyMode && Lib.readBusyBlock(raw, tokens.length) !== '') { readNoteKey = Lib.readBusyBlock(raw, tokens.length); renderReadInput(); return; }
    if (tokens.length === 0 && cardTexts.length === 0 && Lib.readModelCmd(raw) === null) { // 한 줄 슬래시 글은 목록 규칙을 따른다(main 도 허용 목록으로 다시 거른다). `/model <별칭>` 은 목록 밖에서 받는다(R46)
      const act = readSlashAction(raw);
      if (act !== 'send' || (/^\s*\//.test(raw) && !Lib.slashPathLike(raw, (readCmdCache.get(readCurId) || {}).items))) { // 경로로 시작하는 글은 목록 규칙 밖
        const sel = readCmdShown[readCmdSel];
        const word = (/^\s*\/(\S*)/.exec(raw) || [])[1];
        if (act === 'wait') { readCmdFetch(id); renderReadInput(); return; } // 목록이 올 때까지 보내지 않는다
        if (act === 'none') { readNoteKey = 'slash-unknown'; renderReadInput(); return; }
        if (act === 'fill') { if (sel) readCmdFill(sel.name); return; }
        if (act === 'send' && sel && typeof word === 'string' && sel.name !== word.toLowerCase()) { readCmdFill(sel.name); return; } // 위아래 키로 다른 항목을 골랐으면 그것을 채운다
      }
    }
    readSending = true; readSendId = id; readNoteKey = ''; renderReadInput();
    let res = null;
    try { res = await (tokens.length ? window.maru.readSend(id, out, tokens, nowKey ? true : undefined) : nowKey ? window.maru.readSend(id, out, undefined, true) : window.maru.readSend(id, out)); } catch (x) { res = null; }
    readSending = false; readSendId = null;
    if (res && res.ok === true) {
      { const rest = (readPastes.get(id) || []).filter((c) => !cardIds.includes(c.id)); if (rest.length) readPastes.set(id, rest); else readPastes.delete(id); if (id === readCurId) { readPasteOpenId = null; readPasteSig = ''; } if (readNoteKey === 'pastebusy') readNoteKey = ''; } // 보내기에 성공하면 보낸 카드를 지운다(거부되면 카드와 입력창 글은 그대로)
      if (reply && readReplies.get(id) === reply) { readReplies.delete(id); readReplySig = ''; } // 보낸 답글의 인용 줄을 지운다(거부되면 그대로)
      readSentScroll(id); startSent.set(id, Date.now()); if (!roleSt.seen) roleSet({ seen: true }); startSync(); // 첫 글 보내기가 성공하면 시작 화면은 그 순간 사라진다
      if (tokens.length) { // 보낸 첨부의 표시를 비운다(파일은 main 이 남긴다)
        if (id === activeId && id === readCurId) { readAtts = readAtts.filter((a) => !tokens.includes(a.token)); readAttKey = ''; }
        else { const sv = readAttSaved.get(id); if (sv) { const rest = sv.filter((a) => !tokens.includes(a.token)); if (rest.length) readAttSaved.set(id, rest); else readAttSaved.delete(id); } }
      }
      readSurfHold = true; readLastFill = ''; // 다음 기록 갱신(readRender)이 올 때까지 화면 블록 단추를 끈다: 방금 보낸 답이 아직 지난 답변 위에 있다
      if (id === activeId) { if (readTa.value === raw) { readTa.value = ''; readFitTa(); } } else if (readDrafts.get(id) === raw) readDrafts.delete(id); // 보내는 사이 작업 공간을 바꿨으면 맡겨 둔 글을 지운다
      if (res.queued === true && res.now !== true) readQueuedMine.set(id, { text: raw, at: Date.now() }); // 말풍선 아래 「지금 바로 보내기」에 보일 글(R49)
      if (res.queued === true && id === activeId) readNoteKey = nowKey ? (res.now === true ? 'sentnow' : 'queuednow') : 'queued'; // 대기열에 넣었다: 지금 보내기까지 됐는지 따로 알린다
    } else if (id === activeId) {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      if (r === 'img-unsent' || (r === 'busy-unsent' && sentAtts.length > 0)) { for (const a of sentAtts) a.maybe = true; readAttKey = ''; } // 글과 첨부 표시는 그대로 두고 첨부 조각에 흐린 표시를 붙인다
      readNoteKey = readFailKey(r); // 글은 그대로 둔다(first-screen·first-unsent 도: 띠 강조는 renderReadStatus 가 한다)
    }
    renderReadStatus(); // 안에서 renderReadInput 도 부른다
    if (id === activeId && !readEl.hidden) readTa.focus();
  }
  let readComposing = false; let readComposeEnd = 0;
  readTa.addEventListener('compositionstart', () => { readComposing = true; });
  readTa.addEventListener('compositionend', () => { readComposing = false; readComposeEnd = Date.now(); });
  readTa.addEventListener('input', () => {
    if (readLbFix) { // beforeinput 을 취소하지 못해 들어간 줄바꿈 한 글자(커서 바로 앞)를 지운다
      const m = readLbFix; readLbFix = ''; const p = readTa.selectionStart;
      if (p > 0 && readTa.value[p - 1] === '\n') { readTa.value = readTa.value.slice(0, p - 1) + readTa.value.slice(p); try { readTa.setSelectionRange(p - 1, p - 1); } catch (x) { /* 무시 */ } }
      if (m === 'send') readSendNow();
    }
    readNoteKey = ''; readCmdEsc = false; readCmdSel = 0; readFitTa(); renderReadInput(); });
  // ---- 명령 목록: 글이 / 로 시작하고 첫 낱말을 쓰는 중이면 입력창 위에 띄운다. 고르면 입력창에 채우기만 한다(보내지 않는다). 글은 textContent 로만 넣는다 ----
  const READ_CMD_KINDS = ['builtin', 'skill', 'command'];
  let readCmdTok = null; // 지금 목록이 따르는 `/낱말` 조각(Lib.slashTokenAt). whole 이 거짓이면 글 중간에서 스킬 이름을 쓰는 중이다
  const readCmdQuery = () => { // 커서가 `/낱말` 끝에 있을 때만. 선택한 글이 있으면 띄우지 않는다
    const v = readTa.value; let c = v.length;
    try { if (readTa.selectionStart !== readTa.selectionEnd) { readCmdTok = null; return null; } c = readTa.selectionEnd; } catch (x) { c = v.length; }
    readCmdTok = Lib.slashTokenAt(v, c); return readCmdTok ? readCmdTok.q : null;
  };
  const readCmdFilter = (items, q) => Lib.slashFilter(readCmdTok && !readCmdTok.whole ? items.filter((x) => x && x.kind !== 'builtin') : items, q); // 정확히 같은 이름 -> 앞머리 -> 포함, 같은 급에서는 기본 명령 먼저. 글 중간에서는 기본 명령(clear 등)을 빼고 스킬·사용자 명령만
  function readSlashAction(raw) { // 슬래시 글의 Enter 동작('send'|'fill'|'none'|'wait'): 목록을 받아 온 적이 없으면 null 을 넘겨 기다린다
    const c = readCmdCache.get(readCurId);
    return Lib.slashEnterAction(raw, c ? c.items : null, !readCmdEl.hidden && readCmdShown.length > 0);
  }
  function readCmdHide() { if (!readCmdEl.hidden) readCmdEl.hidden = true; readCmdShown = []; readCmdSig = ''; readTa.removeAttribute('aria-activedescendant'); readTa.setAttribute('aria-expanded', 'false'); }
  function readCmdDesc(x) { return x.kind === 'builtin' && x.desc === '' ? (x.name === 'clear' ? T('read.cmd.clear') : x.name === 'compact' ? T('read.cmd.compact') : x.name === 'exit' ? T('read.cmd.exit') : '') : x.desc; }
  function readCmdFetch(id) {
    if (readCmdFetching === id) return;
    readCmdFetching = id;
    Promise.resolve(window.maru.readCommands(id)).then((r) => {
      readCmdFetching = '';
      const raw = r && Array.isArray(r.items) ? r.items.slice(0, 200) : [];
      const items = raw.filter((x) => x && typeof x.name === 'string' && /^[a-z0-9][a-z0-9:_-]{0,63}$/.test(x.name) && typeof x.desc === 'string' && x.desc.length <= 400 && READ_CMD_KINDS.includes(x.kind));
      readCmdCache.set(id, { at: Date.now(), items });
      renderReadInput();
    }).catch(() => { readCmdFetching = ''; readCmdCache.set(id, { at: Date.now(), items: [] }); });
  }
  function readCmdRefresh() {
    const q = readCmdQuery(); const id = readCurId;
    if (q === null || readCmdEsc || !id || id !== activeId || readEl.hidden || readSending || readLock() !== '' || modalOpen()) { readCmdHide(); return; }
    const c = readCmdCache.get(id);
    if (!c || Date.now() - c.at > 30000) readCmdFetch(id);
    if (!c) { readCmdHide(); return; }
    const list = readCmdFilter(c.items, q);
    if (!list.length) { readCmdHide(); return; }
    if (readCmdSel >= list.length || readCmdSel < 0) readCmdSel = 0;
    const sig = list.map((x) => x.name).join(',') + '|' + readCmdSel + '|' + lang;
    readCmdShown = list;
    readCmdEl.hidden = false; readTa.setAttribute('aria-expanded', 'true');
    if (sig === readCmdSig) return;
    readCmdSig = sig;
    readCmdEl.replaceChildren();
    list.forEach((x, i) => {
      const li = el('li', 'read-cmd' + (i === readCmdSel ? ' sel' : '')); li.id = 'read-cmd-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === readCmdSel));
      li.append(el('span', 'read-cmd-n', '/' + x.name), el('span', 'read-cmd-d', readCmdDesc(x)), el('span', 'read-cmd-k', T('read.cmd.' + x.kind)));
      li.addEventListener('mousedown', (ev) => { ev.preventDefault(); readCmdFill(x.name); }); // 입력창의 포커스를 지키고 채운다
      readCmdEl.append(li);
    });
    readTa.setAttribute('aria-activedescendant', 'read-cmd-' + readCmdSel);
    const s = readCmdEl.children[readCmdSel]; if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
  }
  function readCmdFill(name) { // 입력창에 "/이름 " 을 채운다. 보내지 않는다. 화면 블록 단추와 같은 보호(0.5초·눌려 있던 Enter 를 뗄 때까지 Enter 로 보내지 않음)
    if (!/^[a-z0-9][a-z0-9:_-]{0,63}$/.test(name)) return;
    const mid = readCmdTok && !readCmdTok.whole ? Lib.slashTokenFill(readTa.value, readCmdTok, name) : null; // 글 중간이면 그 조각만 바꾸고 나머지 글은 그대로 둔다
    readTa.value = mid ? mid.value : '/' + name + ' '; readNoteKey = ''; readLastFill = ''; readCmdEsc = false; readFillAt = Date.now(); readFillHeld = readEnterDown;
    readFitTa(); readTa.focus(); const n = mid ? mid.caret : readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  readInputBox.addEventListener('keydown', (e) => { // 목록 키: 입력창 위쪽(상자)에서 캡처 단계로 받아 입력창의 보내기 처리(아래)보다 먼저 돈다
    if (e.target !== readTa || readCmdEl.hidden || !readCmdShown.length) return;
    if (e.isComposing || e.keyCode === 229 || readComposing || Date.now() - readComposeEnd < 50) return; // 조합 중에는 가로채지 않는다
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = readCmdShown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (e.shiftKey) return; e.preventDefault(); e.stopImmediatePropagation(); readCmdSel = (readCmdSel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; readCmdSig = ''; readCmdRefresh(); return; }
    if (e.key === 'Tab' && !e.shiftKey) { // Enter 는 가로채지 않는다: 입력창의 보내기 처리(readSendNow)가 slashEnterAction 으로 정한다. Tab 은 고른 항목을 `/이름 ` 으로 채운다
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      const x = readCmdShown[readCmdSel]; if (x) readCmdFill(x.name);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && readCmdTok && !readCmdTok.whole) { // 글 중간: 이름을 다 쓰지 않았으면 Enter 는 보내지 않고 고른 항목을 채운다. 이름을 끝까지 썼으면 가로채지 않는다(보내기)
      const x = readCmdShown[readCmdSel];
      if (x && !readCmdShown.some((y) => y.name === readCmdTok.q)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) readCmdFill(x.name); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); readCmdEsc = true; readCmdHide(); }
  }, true);
  readTa.addEventListener('click', () => { readCmdRefresh(); }); // 커서를 옮기면 목록을 다시 맞춘다(글은 그대로이므로 input 이벤트가 없다)
  readTa.addEventListener('keyup', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') readCmdRefresh(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') readEnterDown = true; }, true); // 지금 Enter 가 눌려 있나(단추를 Enter 로 눌러 채웠는지 알기 위해)
  // `/` 로 읽기 입력창에 커서를 옮긴다. 다른 입력칸·터미널에 커서가 있으면 그 키는 원래대로 간다. 글자는 넣지 않는다.
  document.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const go = Lib.readSlashFocus({
      key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, composing: e.isComposing, repeat: e.repeat,
      inputShown: readTa.offsetParent !== null, inputDisabled: readTa.disabled, modal: modalOpen(),
      tag: a ? a.tagName : '', editable: !!(a && a.isContentEditable),
    });
    if (!go) return;
    e.preventDefault();
    readTa.focus();
  });
  document.addEventListener('keyup', (e) => { if (e.key === 'Enter') { readEnterDown = false; readFillHeld = false; readEnterDone = false; readEndedHeld = false; } }, true);
  window.addEventListener('blur', () => { readEnterDown = false; readFillHeld = false; readEnterDone = false; readEndedHeld = false; }); // 창을 떠나면 keyup 을 못 받을 수 있다
  let readEnter = { at: NaN, plain: false, repeat: false }; // 마지막 Enter keydown 의 시각·보통 Enter 여부·반복 여부(조합 중의 Enter 도 적는다)
  let readEnterDone = false; // beforeinput 길이 이번 Enter 를 이미 처리했다
  let readLbFix = ''; // beforeinput 을 취소할 수 없었을 때: 다음 input 에서 들어간 줄바꿈 한 글자를 지우고 'send' 면 보낸다
  function readEnterNote(e) {
    if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') readEnter = { at: Date.now(), plain: !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey, repeat: e.repeat === true };
    else if (!(e.keyCode === 229 && (e.key === 'Process' || e.key === 'Unidentified'))) readEnter.at = NaN; // 다른 키가 오면 지운다. 조합 키(229)는 지우지 않는다
  }
  readTa.addEventListener('keydown', (e) => {
    readEnterNote(e);
    if ((e.key === 'Tab' || e.key === 'ArrowRight') && readGhost !== '' && readTa.value === '' && readCmdEl.hidden && !e.isComposing && e.keyCode !== 229 && !readComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) { // 추천 글 채우기: 그 밖의 Tab 은 초점 이동 그대로다
      e.preventDefault();
      if (!e.repeat) readGhostFill();
      return;
    }
    if (e.key !== 'Enter' || (!e.isComposing && e.keyCode !== 229)) readLbFix = ''; // 줄바꿈을 지우려던 표시는 다음 키에서 버린다
    if (readEnterDone && e.key === 'Enter') { if (!e.shiftKey && !e.isComposing && e.keyCode !== 229) e.preventDefault(); return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) { // Cmd+Enter(다른 운영체제는 Ctrl+Enter): 지금 보내기. 조합 중이거나 길게 눌러 반복되면 보내지 않는다
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229 || readComposing || e.repeat) return;
      readSendNow({ now: true });
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return; // Shift+Enter 는 줄바꿈(기본 동작)
    if (e.isComposing || e.keyCode === 229 || readComposing) return; // 조합 중의 Enter 는 조합 확정용이라 여기서 보내지 않는다. 줄바꿈이 들어가려 하면 아래 beforeinput 이 잡는다
    if (e.repeat) { e.preventDefault(); return; } // 길게 눌러 반복되는 Enter 는 보내지 않는다
    if (readFillHeld || Date.now() - readFillAt < 500) { e.preventDefault(); return; } // 단추로 채운 직후 500ms, 그리고 채울 때 눌려 있던 Enter 를 뗄 때까지는 조용히 무시한다
    e.preventDefault();
    readEnter.at = NaN; // 이 Enter 는 여기서 보낸다: beforeinput 길이 같은 Enter 로 또 보내지 않는다
    readSendNow();
  });
  // 줄바꿈이 들어가려는 순간을 잡는다(조합이 끝난 직후의 빠른 Enter 포함). 일본어처럼 Enter 가 변환 확정만 하고 줄바꿈을 만들지 않는 입력기에서는 이 이벤트가 오지 않으므로 보내지 않는다
  readTa.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    const v = Lib.enterLineBreakVerdict({ now: Date.now(), enterAt: readEnter.at, enterPlain: readEnter.plain, enterRepeat: readEnter.repeat, fillHeld: readFillHeld, fillAt: readFillAt });
    if (v === 'newline') return;
    if (v === 'block') { if (e.cancelable) e.preventDefault(); else readLbFix = 'block'; return; }
    readEnter.at = NaN; // 같은 Enter 한 번이 보내기를 두 번 일으키지 않는다
    readEnterDone = true; // 같은 Enter 의 keydown 이 뒤따라 와도 또 보내지 않는다(keyup 에서 푼다)
    const at = readCurId;
    if (e.cancelable) { e.preventDefault(); setTimeout(() => { if (at === readCurId && at === activeId) readSendNow(); }, 0); } // 조합이 끝난 글을 읽도록 한 틱 뒤에 보낸다. 그 사이 작업 공간이 바뀌었으면 보내지 않는다
    else readLbFix = 'send';
  });
  readSendBtn.addEventListener('click', () => { readSendNow(); });
  readWaitTermBtn.addEventListener('click', () => { if (modalOpen() || !activeId || activeId !== readCurId) return; termOpenFocus(); }); // 터미널을 열고 포커스만 준다. 권한 질문에는 사용자가 터미널에서 직접 답한다(pty 에 아무것도 쓰지 않는다)
  // ---- Esc 로 진행 중인 요청 멈추기: 읽기 화면 안에 포커스가 있고 화면이 작업 중일 때만 main 에 요청한다. 판단과 쓰기는 모두 main(read:stop)이 한다 ----
  // 터미널에서 Esc 로 끊은 턴: 직전에 보낸 글을 읽기 화면 입력창에 되돌린다(입력창이 비어 있고 첨부가 없을 때만, Esc 마다 한 번. 터미널에는 쓰지 않는다)
  const readEscBackSeen = new Map(); // 작업 공간 id -> 처리한 Esc 시각
  function readBackText(id, text) { // 되돌아온 글이 답글이면 인용은 입력창 위 인용 줄로, 나머지만 입력창에(R43)
    const sp = Lib.readReplySplit(text);
    if (!sp) return text.slice(0, Lib.READ_SEND_MAX);
    readReplies.set(id, { text: sp.quote }); readReplySig = '';
    return sp.text.slice(0, Lib.READ_SEND_MAX);
  }
  function readEscBackTick() {
    const aw = activeId ? wsList.find((x) => x.id === activeId) : null;
    const eb = aw && aw.eb && typeof aw.eb === 'object' && Number.isFinite(aw.eb.at) && typeof aw.eb.text === 'string' ? aw.eb : null;
    if (!eb || readEscBackSeen.get(aw.id) === eb.at) return;
    readEscBackSeen.set(aw.id, eb.at);
    if (aw.id !== readCurId || readEl.hidden || readSending || readStopping || readTa.value !== '' || readAtts.length > 0) return;
    readTa.value = readBackText(aw.id, eb.text); readLastFill = ''; readNoteKey = 'stoprestored'; readFitTa();
    const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
    renderReadInput();
  }
  async function readStopNow() {
    if (readStopping || readSending || !activeId || activeId !== readCurId || readEndedFlag()) return;
    const id = activeId; readStopping = true; renderReadInput();
    const clean = readTa.value === '' && readAtts.length === 0 && !readSending; // 읽기 입력창이 비어 있고 첨부가 없다: main 은 이 표지가 참일 때만 Ctrl+C 를 쓴다
    let res = null;
    try { res = await window.maru.readStop(id, clean); } catch (x) { res = null; }
    readStopping = false;
    if (readDevStop && res && res.ok === true) { readDevBusy = false; readDevSend = true; } // 시험 전용: 가짜 성공 뒤에는 쉬는 중으로 보인다
    const back = res && res.ok === true && typeof res.restored === 'string' ? res.restored.slice(0, Lib.READ_SEND_MAX) : '';
    if (id !== activeId) { // 요청하는 사이 작업 공간을 바꿨으면 입력창과 안내를 건드리지 않는다. 되돌아온 글은 그 작업 공간에 맡겨 둔 글이 없을 때만 맡긴다
      if (back !== '' && !readDrafts.has(id)) readDrafts.set(id, back);
      syncWs(); return;
    }
    if (res && res.ok === true) {
      if (back !== '') {
        if (id === readCurId && readTa.value === '' && readAtts.length === 0) { // 되돌아온 글은 입력창이 비어 있을 때만 채운다(보내지 않는다)
          readTa.value = readBackText(id, back); readLastFill = ''; readNoteKey = 'stoprestored'; readFitTa();
          const n = readTa.value.length; try { readTa.setSelectionRange(n, n); } catch (x) { /* 무시 */ }
        } else readNoteKey = 'stop-kept'; // 그 사이 입력창에 글이 생겼다: 채우지 않는다. 보낸 글은 위 대화에 남아 있다
      } else readNoteKey = res.reason === 'stop-draft' ? 'stop-draft' : 'stopped';
    } else {
      const r = res && typeof res.reason === 'string' ? res.reason : '';
      readNoteKey = r === 'waiting' ? 'wait' : r === 'rate' || r === 'invalid' || r === 'not-busy' ? '' : r === 'busy-tool' ? 'stop-tool' : r === 'stop-unsure' || r === 'stop-queued' ? r : 'stop-screen'; // stop-screen 은 아무것도 쓰지 않은 경우만. 판단하지 못한 이유는 "터미널에서 Esc"로 안내한다
    }
    syncWs(); // 멈춤이 유효하다는 표시(st)를 1초 폴링을 기다리지 않고 받는다
    renderReadStatus();
  }
  readEl.addEventListener('keydown', (e) => { // 읽기 화면 안(입력창 포함)에서 Esc. 명령 목록이 열려 있으면 목록의 Esc 처리(캡처 단계)가 먼저 가져간다
    if (e.key !== 'Escape' || !e.isTrusted || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.isComposing || e.keyCode === 229 || readComposing || Date.now() - readComposeEnd < 50) return; // 조합 중의 Esc 는 입력기 몫
    if (modalOpen() || !readCurOn || readEl.hidden || !readCmdEl.hidden || e.defaultPrevented) return;
    if (readPasteOpenId !== null) { e.preventDefault(); readPasteClose(true); return; } // 붙여넣은 글 미리보기가 열려 있으면 Esc 는 닫기만 한다(작업 멈추기를 부르지 않는다)
    if (wsMenu || menuOpen || updOpen || detailOpen || repOpenId || colDrag || readDrag || wsEdit) return; // 이 Esc 로 닫을 것(메뉴·팝오버·상세·끌기·이름 입력)이 있으면 멈추기를 부르지 않는다
    if (!readDevStop && readSessSrc() === 'precompact') return; // 대화 압축 중
    if (readEndedFlag()) return; // 세션이 끝났다: 멈추기는 동작하지 않는다
    if (readAskCur()) { if (readUx() === 'busy' || readAskEl.contains(e.target)) { e.preventDefault(); readNoteKey = 'askesc'; renderReadInput(); } return; } // 질문이 떠 있는 동안 읽기 화면의 Esc 는 작업을 멈추지 않는다(터미널에서 직접 누르는 Esc 는 그대로다). 카드에서 Esc 는 아무것도 하지 않는다
    if (readUx() !== 'busy') return; // 화면 상태가 작업 중일 때만
    readStopNow();
  });
  readStopBtn.addEventListener('click', () => { // 중단 단추: Esc 와 같은 길(read:stop)만 쓴다. 보이는 조건을 누르는 순간에 다시 확인한다
    if (modalOpen() || readEl.hidden) return;
    if (!Lib.readStopBtnShow({ on: readCurOn && !!readCurId && readCurId === activeId, ux: readUx(), comp: !readDevStop && readSessSrc() === 'precompact', ask: !!readAskCur(), ended: readEndedFlag() })) return;
    try { readTa.focus(); } catch (x) { /* 무시 */ }
    readStopNow();
  });
