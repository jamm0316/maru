'use strict';
// @MX:NOTE 렌더러 연결 카드: 대화 끝의 카드(connect-card R5~R8)와 설정 「연결」 묶음(R10). 문구는 Lib.connText, 판정과 창 열기는 main. renderer-kids.js 다음에 실린다
// @MX:SPEC docs/specs/connect-card.md
  function connIcon(k, cls) {
    const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
    for (const d of k === 'check' ? Lib.CONN_CHECK : Lib.CONN_ICON[k] || Lib.CONN_ICON.connector) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  }
  const readConnEl = $('read-conn'); let readConnSig = ''; let readConnBusy = false;
  function readConnAsking() { const w = wsList.find((x) => x.id === activeId); return !!(w && w.conn && w.conn.wait === true) && readUx() === 'busy'; } // 도구가 카드의 답을 기다린다
  function renderReadConn() { // 1초마다 지나간다. 걸음이 바뀔 때만 다시 짓는다
    const w = wsList.find((x) => x.id === activeId); const c = w && readCurOn && !readEl.hidden && w.conn && typeof w.conn === 'object' ? w.conn : null;
    const sig = c ? JSON.stringify([w.id, c, lang]) : ''; if (sig === readConnSig) return;
    const had = readConnEl.contains(document.activeElement); readConnSig = sig;
    readFollow(() => { if (c) readConnBuild(w.id, c); else { readConnEl.replaceChildren(); readConnEl.hidden = true; } });
    if (had && !readConnEl.contains(document.activeElement)) { const b = readConnEl.querySelector('button.primary') || readConnEl.querySelector('button'); try { (b || readTa).focus(); } catch (x) { /* 무시 */ } }
  }
  // 아이콘 자리: 서비스는 로고, 못 받으면 첫 글자. 맥 권한은 선 그림
  const readConnLogos = new Map(); // 카드 id -> data URL | ''
  function readConnTile(wsId, c, name) {
    const b = el('span', 'read-conn-ic'); b.setAttribute('aria-hidden', 'true');
    const plain = () => { if (c.k === 'connector') b.replaceChildren(el('b', '', [...name][0] || '')); else b.replaceChildren(connIcon(c.k, 'read-conn-i')); };
    const put = (u) => { if (typeof u !== 'string' || !u.startsWith('data:image/')) return; const m = document.createElement('img'); m.alt = ''; m.addEventListener('error', plain); m.src = u; b.replaceChildren(m); };
    plain(); if (!c.logo) return b;
    if (readConnLogos.has(c.id)) put(readConnLogos.get(c.id));
    else window.maru.connLogo(wsId, c.id).then((u) => { if (readConnLogos.size > 30) readConnLogos.clear(); readConnLogos.set(c.id, u); put(u); }, () => { /* 첫 글자로 둔다 */ });
    return b;
  }
  // @MX:ANCHOR [conn-card] 연결 카드를 짓는다. 글은 textContent 로만 넣는다
  // @MX:SPEC docs/specs/connect-card.md
  function readConnBuild(wsId, c) {
    const t = Lib.connText(c, lang, false);
    readConnEl.className = 'read-conn' + (c.step === 'ask' || c.step === 'no' ? ' wait' : ''); readConnEl.hidden = false;
    const btn = (b, cls) => { const x = el('button', 'btn' + cls, b.label); x.type = 'button'; x.disabled = readConnBusy; x.addEventListener('click', () => readConnAct(wsId, c.id, b.act)); return x; };
    const x = el('div', 'read-conn-x'); x.setAttribute('role', 'status'); x.append(el('div', 'read-conn-t', t.name), el('p', 'read-conn-d', t.desc));
    const head = el('div', 'read-conn-h'); head.append(readConnTile(wsId, c, t.name), x);
    if (t.mark === 'check') { const m = el('span', 'read-conn-ok'); m.setAttribute('aria-hidden', 'true'); m.append(connIcon('check', 'read-conn-i')); head.append(m); }
    if (t.mark === 'spin') { const m = el('span', 'read-conn-ok run'); m.setAttribute('aria-hidden', 'true'); m.append(el('span', 'spin')); head.append(m); }
    if (t.side) head.append(btn(t.side, ''));
    readConnEl.replaceChildren(head);
    if (t.pri || t.sec) { const acts = el('div', 'read-conn-b'); if (t.sec) acts.append(btn(t.sec, '')); if (t.pri) acts.append(btn(t.pri, ' primary')); readConnEl.append(acts); }
  }
  async function readConnAct(wsId, cid, act) {
    if (modalOpen() || readConnBusy) return;
    readConnBusy = true; const had = readConnEl.contains(document.activeElement); for (const b of readConnEl.querySelectorAll('button')) b.disabled = true;
    let r = null; try { r = await window.maru.connAct(wsId, cid, act); } catch (x) { r = null; }
    readConnBusy = false; readConnSig = ''; await syncWs(); renderReadConn();
    if (had && (document.activeElement === document.body || !document.activeElement)) { const b = readConnEl.querySelector('button.primary') || readConnEl.querySelector('button'); try { (b || readTa).focus(); } catch (x) { /* 무시 */ } } // 단추를 잠그는 사이 초점이 풀렸다
    if (!r || (r.ok !== true && !['stale', 'busy', 'stuck'].includes(r.reason))) flashNote(T('conn.err.mac'));
  }

  // ---- 설정 「연결」: 이 맥의 권한과 서비스를 한곳에 ----
  let connSet = null; let connSetSeq = 0; let connSetNote = '';
  function connSetReset() { connSet = null; connSetSeq++; connSetNote = ''; }
  async function connSetLoad() { // 맥 권한을 먼저 보이고, 몇 초 걸리는 서비스 목록은 뒤에 채운다
    const my = ++connSetSeq;
    for (const svc of [false, true]) {
      let r = null; try { r = await window.maru.connRows(svc); } catch (x) { r = null; }
      if (my !== connSetSeq || $('dlg-settings').hidden) return;
      connSet = r && r.ok ? { ...r, svcDone: svc } : { mac: [], svc: [], svcOk: false, svcDone: true }; renderSettings(true);
    }
  }
  function connSetRow(k, name, desc, right) { const row = setRow(name, desc, right); const b = el('span', 'conn-ic'); b.append(connIcon(k, 'read-conn-i')); row.prepend(b); return row; }
  const connOn = () => { const s = el('span', 'conn-on'); s.append(el('span', '', '✓'), el('span', '', T('conn.set.on'))); s.firstChild.setAttribute('aria-hidden', 'true'); return s; };
  function connSetRows() {
    if (!connSet) return [el('p', 'st-foot', T('set.checking'))];
    const out = [el('h3', '', T('conn.set.mac'))];
    for (const x of connSet.mac) {
      const name = x.k === 'automation' ? T('conn.set.name.automation') : Lib.connText({ k: x.k, step: 'ask' }, lang, false).name; const ask = x.state === 'off' && (x.k === 'calendar' || x.k === 'reminders');
      const b = x.state === 'on' ? connOn() : setBtn(T(ask ? 'conn.set.link' : 'conn.set.pane'), 'conn-' + x.k, async () => { b.disabled = true; try { await window.maru.connSet(x.k); } catch (e) { /* 다시 읽기에서 보인다 */ } connSetLoad(); });
      if (x.state !== 'on') b.setAttribute('aria-label', name + ', ' + b.textContent);
      out.push(connSetRow(x.k, name, T('conn.set.d.' + x.k), [x.k === 'automation' ? el('span', 'st-state', T('conn.set.app')) : x.state === 'unknown' ? el('span', 'st-state', T('conn.set.unknown')) : null, b]));
    }
    out.push(el('h3', '', T('conn.set.svc')));
    if (!connSet.svcDone) out.push(el('p', 'st-foot', T('conn.set.loading')));
    else if (!connSet.svcOk || !connSet.svc.length) out.push(el('p', 'st-foot', T(connSet.svcOk ? 'conn.set.none' : 'conn.set.fail')));
    for (const x of connSet.svc) {
      const b = x.state === 'on' ? connOn() : x.via ? setBtn(T('conn.set.link'), 'conn-s-' + x.name, async () => { if (x.via !== 'claudeai') { setClose(); openMcp(); return; } try { await window.maru.connectClaudeAiOpen(); connSetNote = x.name; } catch (e) { /* 무시 */ } renderSettings(); }) : el('span', 'st-state', T('conn.set.unknown'));
      if (x.via) b.setAttribute('aria-label', x.label + ', ' + T('conn.set.link'));
      out.push(connSetRow('connector', x.label, connSetNote === x.name ? T('conn.set.opened') : '', [b]));
    }
    const all = el('button', 'st-more', T('set.open')); all.type = 'button'; all.dataset.k = 'go-mcp'; all.setAttribute('aria-label', T('conn.set.all')); all.addEventListener('click', () => { setClose(); openMcp(); });
    out.push(setRow(T('conn.set.all'), T('conn.set.all.d'), [all]), el('p', 'st-foot', T('set.footer')));
    return out;
  }
