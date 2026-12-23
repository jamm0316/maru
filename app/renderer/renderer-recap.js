'use strict';
// @MX:NOTE 렌더러 조각: 마루 리캡 창(넣을 것 고르기, 만드는 중, 카드 넘겨 보기, 목록)과 위쪽 막대의 리캡 단추. 세기는 lib/recap.js, 저장과 모델 호출은 main/recap.js
// @MX:SPEC docs/specs/recap.md
// 일지에서 온 글은 el()·textContent 로만 넣는다. 색은 style.css :root 의 --rc-* 만 쓴다
  const rcCalm = window.matchMedia('(prefers-reduced-motion:reduce)');
  const RC_BG = { cover: 'blue', pile: 'yellow', kind: 'coral', type: 'pink', sum: 'navy' }; const RC_MONTH_BG = ['sky', 'green', 'sand', 'pink', 'teal', 'yellow', 'coral'];
  const rcBg = (c) => (c.t === 'month' ? RC_MONTH_BG[(c.m - 1) % RC_MONTH_BG.length] : RC_BG[c.t]);
  const rcKey = (c) => (c.t === 'month' ? 'month' + c.ym : c.t);
  const RC_DOG = { beagle: 'beagle', corgi: 'corgi', poodle: 'poodle', retriever: 'golden', maltese: 'maltese', mix: 'golden' };
  let rcView = null; let rcAt = 0; let rcHide = new Set(); let rcId = ''; let rcMode = ''; let rcMoving = false; let rcFresh = 0;
  let rcList = null; let rcWalk = 0; let rcMsgT = 0; let rcDragX = null; let rcDragged = false; let rcSeq = 0;
  const rcSeeing = (t) => rcOpen() && !!rcList && rcList.space === t.space && rcId === t.id; // 알림(notices.md)이 가리키는 리캡의 창이 열려 있나
  const rcOpen = () => modals.some((m) => m.el === $('dlg-recap'));

  // ---- 만들기 도우미 ----
  function rcEl(tag, cls, text, css) { const e = el(tag, cls, text); if (css) for (const k of Object.keys(css)) e.style.setProperty(k, css[k]); return e; }
  function rcBtn(cls, text, fn, css) { const b = rcEl('button', cls, text, css); b.type = 'button'; if (fn) b.addEventListener('click', (e) => { if (!rcDragged) fn(e); }); return b; }
  function rcSvg(tag, at, ...kids) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k of Object.keys(at || {})) e.setAttribute(k, at[k]); e.append(...kids); return e; }
  const rcUse = (id, at) => rcSvg('use', { href: '#' + id, ...at });
  const px = (n) => n + 'px';
  function rcIcon(id, box, cls, css) { const s = rcSvg('svg', { viewBox: box, class: cls, 'aria-hidden': 'true' }, rcUse(id, id === 'rc-bone' ? { width: 100, height: 44 } : {})); if (css) for (const k of Object.keys(css)) s.style.setProperty(k, css[k]); return s; }
  function rcPaint(c, pose) { if (window.MaruDogSprites) { const col = getComputedStyle(c).color; window.MaruDogSprites.paint(c.getContext('2d'), 'golden', pose, () => col); } }
  function rcDog(pose, scale, css) { const c = rcEl('canvas', 'rc-dog', undefined, { width: px(56 * scale), height: px(40 * scale), ...css }); c.width = 56; c.height = 40; c.dataset.pose = pose; c.setAttribute('aria-hidden', 'true'); return c; }
  const rcMon = (m) => (lang === 'en' ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] : m + '월');
  const rcDay = (d) => (lang === 'en' ? rcMon(Number(d.slice(5, 7))) + ' ' + Number(d.slice(8)) : Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일');
  const rcName = (id) => T(id.endsWith('H1') ? 'rc.name.half' : 'rc.name.year', { y: id.slice(0, 4) });
  const rcKind = (k) => T('rc.k.' + k);
  const rcNum = (n) => T(n === 1 ? 'rc.n1' : 'rc.n', { n });

  // ---- 카드 여섯 가지(달 카드는 달마다 한 장). 카드마다 앞면에 넣을 요소 배열을 준다 ----
  const rcH = (text, cls, css) => rcEl('h2', 'rc-h ' + (cls || ''), text, css);
  const rcAll = (f, css) => rcBtn('rc-all', T('rc.all'), () => rcListOpen(f), css);
  const RC_CARD = {
    cover() {
      const env = rcBtn('rc-env', undefined, () => rcStep(1)); env.setAttribute('aria-label', T('rc.open'));
      env.append(rcSvg('svg', { viewBox: '0 0 160 108', 'aria-hidden': 'true' }, rcSvg('rect', { width: 160, height: 108, rx: 8, class: 'rc-fy' }), rcSvg('path', { d: 'M4 6L80 58L156 6', class: 'rc-ln' }), rcUse('rc-paw', { x: 66, y: 40, width: 28, height: 28, class: 'rc-fr' })), rcEl('span', '', T(rcView.kind === 'half' ? 'rc.stamp.half' : 'rc.stamp.year', { y: rcView.year })));
      return [rcIcon('dog-golden', '0 0 24 24', 'rc-face rc-up', { left: '-40px', bottom: '0', width: '440px', height: '440px' }), rcH(T(rcView.kind === 'half' ? 'rc.cover.half' : 'rc.cover.year'), 'rc-pre', { top: '32px', 'font-size': '46px', 'line-height': '52px' }), env];
    },
    pile(c) {
      const cap = rcEl('p', 'rc-h rc-s20', c.rate ? T('rc.rate.' + c.rate) : '', { top: '170px' });
      const box = rcEl('div', 'rc-pile'); const its = rcDone();
      Lib.recapPile(c.n).forEach((b, i) => {
        const s = rcIcon('rc-bone', '-2 -4 104 52', '', { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.w * 0.67), rotate: b.r + 'deg', 'animation-delay': Math.min(1.6, i * 0.009).toFixed(2) + 's' });
        s.addEventListener('click', () => { if (rcDragged) return; for (const x of box.querySelectorAll('.on')) x.classList.remove('on'); s.classList.add('on'); const it = its[i]; if (it) cap.textContent = rcDay(it.day) + ' · ' + it.title; });
        box.append(s);
      });
      const top = rcEl('div', 'rc-h rc-s20', T(rcView.kind === 'half' ? 'rc.pile.half' : 'rc.pile.year'), { top: '22px' });
      if (c.names) {
        const ul = rcEl('ul', 'rc-names', undefined); for (const it of its.slice(-4)) ul.append(rcEl('li', '', it.title));
        return [top, box, ul, rcAll({ t: 'all' }, { right: '24px', top: '22px' })];
      }
      const num = rcEl('span', '', String(c.n)); const h = rcH('', 'rc-big', { top: '44px', 'font-size': '118px', 'line-height': '122px' }); h.append(num, rcEl('span', 'rc-unit', T('rc.unit')));
      h.setAttribute('aria-label', rcNum(c.n));
      if (!rcCalm.matches) { const s = performance.now(); const f = (t) => { if (!num.isConnected && t - s > 200) return; const k = Math.min(1, (t - s) / 1500); num.textContent = String(Math.max(1, Math.round(c.n * k))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
      return [top, h, cap, rcAll({ t: 'all' }, { right: '24px', top: '22px' }), box];
    },
    kind(c) {
      const h = rcH('', 'rc-big', { top: '24px', 'font-size': '100px', 'line-height': '106px' }); h.append(rcEl('span', 'rc-over', T('rc.kind.h', { k: rcKind(c.kind) })), String(c.n), rcEl('span', 'rc-unit', T('rc.unit')));
      const out = [h, rcEl('p', 'rc-h rc-s20', T(c.every === 1 ? 'rc.every1' : 'rc.every', { n: c.every }), { top: '178px' })];
      c.list.forEach((k, i) => {
        const w = Math.max((400 * k.n) / c.n, 40); const top = i ? 251 + i * 43 : 224;
        const b = rcBtn('rc-band' + (i ? '' : ' first'), undefined, () => rcListOpen({ t: 'kind', v: k.kind }), { top: px(top), width: px(w), 'animation-delay': i * 0.08 + 's' });
        b.setAttribute('aria-label', rcKind(k.kind) + ' ' + rcNum(k.n) + ', ' + T('rc.all')); if (!i) b.append(rcEl('i'), rcEl('b', '', rcKind(k.kind)));
        out.push(b); if (i) out.push(rcEl('span', 'rc-bandn' + (w > 250 ? ' in' : ''), rcKind(k.kind) + ' ' + k.n, w > 250 ? { left: '40px', top: px(top + 5) } : { left: px(36 + w), top: px(top + 5) }));
      });
      return out;
    },
    // 그 달의 큰 일. 많은 순서대로 칸의 높이가 다르고, 누르면 거기 든 일이 목록으로 나온다
    month(c) {
      const H = [[376], [228, 140], [200, 96, 64], [176, 84, 100, 100]][c.big.length - 1]; let top = 160;
      const sub = rcNum(c.n) + (c.from ? ' · ' + T('rc.month.from', { d: rcDay(c.from) }) : c.upto ? ' · ' + T('rc.month.upto', { d: rcDay(c.upto) }) : '');
      const out = [rcH(rcMon(c.m), 'rc-big rc-monn', { top: '14px' }), rcEl('p', 'rc-h rc-mons', T('rc.month.done', { n: sub }), { top: '118px' }), rcAll({ t: 'month', v: c.ym }, { right: '24px', top: '24px' }), rcDog('stand', 1.3, { right: '34px', top: '110px', transform: 'scaleX(-1)' })];
      c.big.forEach((g, i) => {
        const half = H.length === 4 && i > 1;
        const b = rcBtn('rc-bigw b' + (H.length === 3 && i === 2 ? 's' : Math.min(i, 2)), undefined, () => rcListOpen({ t: 'big', v: g.key, name: g.t }), { left: px(half && i === 3 ? 228 : 24), top: px(top), width: px(half ? 196 : 400), height: px(H[i]), 'animation-delay': 0.15 + i * 0.13 + 's' });
        b.append(rcEl('b', '', g.t), rcEl('span', '', rcNum(g.n))); if (!i) b.append(rcIcon('rc-bone', '-2 -4 104 52', 'rc-fy')); b.setAttribute('aria-label', g.t + ', ' + rcNum(g.n) + ', ' + T('rc.all')); out.push(b);
        if (!half || i === 3) top += H[i] + 8;
      });
      return out;
    },
    type(c) {
      const face = rcIcon('dog-' + RC_DOG[c.type], '0 0 24 24', 'rc-face rc-pop' + (c.type === 'mix' ? ' mix' : ''), { left: '-40px', top: '140px', width: '528px', height: '528px' }); face.addEventListener('click', () => { if (!rcDragged) face.classList.toggle('tilt'); });
      const h = rcH('', '', { top: '26px', 'font-size': '20px', 'line-height': '28px' }); h.append(T(rcView.kind === 'half' ? 'rc.type.half' : 'rc.type.year'), rcEl('span', 'rc-big rc-typen', T('rc.type.' + c.type)));
      const w = rcEl('div', 'rc-why2'); w.append(rcEl('b', '', T('rc.type.' + c.type + '.t', c)), rcEl('span', '', T('rc.type.' + c.type + '.d', c)));
      return [face, h, w];
    },
    // 한눈에: 달마다 가장 큰 일. 달 수에 따라 줄 → 두 칸 → 달력이 된다. 누르면 그 달 카드로 간다
    sum(c) {
      const h = rcH('', '', { top: '18px', 'font-size': '28px', 'line-height': '36px' }); h.append(rcEl('span', 'rc-small', rcName(rcView.id)), rcEl('span', 'rc-big rc-sumn', rcNum(rcView.total)), T('rc.sum.h'));
      const n = c.list.length; const cols = n <= 4 ? 1 : n <= 6 ? 2 : 3; const rows = Math.max(2, Math.ceil(n / cols)); const w = (400 - 8 * (cols - 1)) / cols; const ht = Math.min(164, (352 - 8 * (rows - 1)) / rows); const most = c.list.reduce((a, b) => (b.n > a.n ? b : a));
      return [h, ...c.list.map((m, i) => {
        const x = rcBtn('rc-tile c' + cols + (n <= 2 ? ' wide' : '') + (m === most && n > 1 ? ' most' : ''), undefined, () => { const at = rcShown().findIndex((k) => k.ym === m.ym); if (at >= 0) rcGo(at, -1); else rcListOpen({ t: 'month', v: m.ym }); }, { left: px(24 + (i % cols) * (w + 8)), top: px(122 + Math.floor(i / cols) * (ht + 8)), width: px(w), height: px(ht), 'animation-delay': i * 0.06 + 's' });
        x.append(rcEl('b', '', rcMon(m.m))); const names = m.big.slice(0, n <= 2 ? 3 : 1).map((g) => g.t); const p = rcEl('span', 'rc-tn'); for (const t of names.length ? names : [rcNum(m.n)]) p.append(rcEl('i', '', t)); x.append(p); return x;
      }), rcDog('sleep0', 1.4, { left: '24px', bottom: '6px' }), rcEl('div', 'rc-mark', T('rc.brand'))];
    },
  };
  // 카드 뒷면(어떻게 셌나요?): 셈의 근거 두 줄까지
  const RC_HOW = { pile: 2, month: 2, kind: 2, type: 2 };
  const rcDone = () => rcView.items.filter((i) => i.kind !== 'decide');
  const rcShown = () => rcView.cards.filter((c) => !rcHide.has(rcKey(c)));

  // ---- 넘기기 ----
  function rcCardEl(c) {
    const e = rcEl('div', 'rc-card rc-bg-' + rcBg(c)); const f = rcEl('div', 'rc-f rc-t-' + c.t); f.append(...RC_CARD[c.t](c)); e.append(f);
    if (RC_HOW[c.t]) { const b = rcEl('div', 'rc-b'); b.inert = true; b.append(rcEl('h3', '', T('rc.how'))); for (let i = 1; i <= RC_HOW[c.t]; i++) b.append(rcEl('p', '', T('rc.how.' + c.t + '.' + i, { n: rcView.total }))); e.append(b); }
    return e;
  }
  function rcBars(run) {
    const l = rcShown(); const w = 372 / Math.max(1, l.length - 1); const pg = $('rc-pg'); let dog = pg.querySelector('canvas');
    if (!dog) { dog = rcDog('stand', 0.79); pg.append(dog); }
    for (const x of pg.querySelectorAll('svg,.rc-pn')) x.remove();
    l.forEach((_, j) => { if (j !== rcAt) pg.append(rcIcon('rc-paw', '0 0 24 24', j < rcAt ? 'on' : '', { left: px(j * w * 0.94 + 12) })); });
    pg.append(rcEl('div', 'rc-pn', rcAt + 1 + ' / ' + l.length));
    dog.style.transform = 'translateX(' + rcAt * w * 0.94 + 'px) scaleX(' + (run < 0 ? -1 : 1) + ')'; clearInterval(rcWalk); rcPaint(dog, 'stand');
    if (run && !rcCalm.matches) { let q = 0; rcWalk = setInterval(() => { if (q > 8 || !rcOpen()) { clearInterval(rcWalk); rcPaint(dog, 'stand'); return; } rcPaint(dog, 'run' + (q++ % 8)); }, 45); }
    const c = l[rcAt]; const br = $('rc-br'); br.replaceChildren(); const add = (k, cls, fn) => { const b = rcBtn('rc-bb ' + (cls || ''), T(k), fn); br.append(b); return b; };
    if (rcAt) add('rc.prev', '', () => rcStep(-1)); else if (rcList && (rcList.saved.length > 1 || (rcList.open && rcList.open !== rcId))) add('rc.others', '', () => rcHome(rcList.open && rcList.open !== rcId ? rcList.open : ''));
    if (c.t === 'cover') { if (rcFresh) add('rc.update', '', () => rcHome(rcId)).title = T('rc.update.tip', { n: rcFresh }); add('rc.open', 'go', () => rcStep(1)); }
    else if (c.t === 'sum') { add('rc.png', '', rcPng); add('rc.copy', 'go', rcCopy); }
    else { if (RC_HOW[c.t]) { const h = add('rc.how', '', () => { const e = $('rc-dk').querySelector('.rc-card:not(.out)'); const o = e.classList.toggle('bk'); e.querySelector('.rc-f').inert = o; e.querySelector('.rc-b').inert = !o; h.textContent = T(o ? 'rc.front' : 'rc.how'); }); } add('rc.drop', '', () => { const at = rcAt; rcHide.add(rcKey(c)); rcGo(Math.min(at, rcShown().length - 1), 1); rcSay(T('rc.dropped'), () => { rcHide.delete(rcKey(c)); rcGo(Math.max(0, rcShown().indexOf(c)), -1); }); }); add('rc.next', 'go', () => rcStep(1)); }
    const nx = l[rcAt + 1]; const dk = $('rc-dk'); const o = dk.querySelector('.rc-nx'); if (o) o.remove(); if (nx) { const b = rcBtn('rc-nx rc-bg-' + rcBg(nx), undefined, () => rcStep(1)); b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); dk.prepend(b); }
  }
  function rcGo(k, dir) {
    const l = rcShown(); if (rcMoving || k < 0 || k >= l.length) return;
    const dk = $('rc-dk'); const old = dk.querySelector('.rc-card'); rcAt = k; const e = rcCardEl(l[k]); dk.append(e); for (const c of e.querySelectorAll('canvas')) rcPaint(c, c.dataset.pose);
    if (old && dir && !rcCalm.matches) { rcMoving = true; old.inert = true; e.classList.add(dir > 0 ? 'in' : 'inb'); if (dir > 0) old.classList.add('out'); setTimeout(() => { old.remove(); e.classList.remove('in', 'inb'); rcMoving = false; }, 350); } else if (old) old.remove();
    rcBars(dir); $('rc-live').textContent = T('rc.at', { n: k + 1, all: l.length }); const go = $('rc-br').querySelector('.go'); if (go) go.focus({ preventScroll: true });
  }
  const rcStep = (d) => rcGo(rcAt + d, d);
  function rcSay(text, undo) {
    const m = $('rc-ms'); m.replaceChildren(rcEl('span', '', text)); if (undo) m.append(rcBtn('', T('rc.undo'), () => { m.classList.remove('on'); undo(); }));
    m.classList.add('on'); clearTimeout(rcMsgT); rcMsgT = setTimeout(() => m.classList.remove('on'), undo ? 5000 : 2200);
  }
  async function rcPng() {
    const c = $('rc-dk').querySelector('.rc-card'); if (!c || rcMoving) return; $('rc-ms').classList.remove('on'); if (document.activeElement) document.activeElement.blur();
    await new Promise((r) => setTimeout(r, 260)); const b = c.getBoundingClientRect(); const r = await window.maru.recapSaveImage({ x: b.x, y: b.y, width: b.width, height: b.height }, rcId).catch(() => null);
    const g = $('rc-br').querySelector('.go'); if (g && rcOpen()) g.focus({ preventScroll: true });
    if (r && r.ok) rcSay(T('rc.png.ok')); else if (!r || r.reason !== 'cancel') rcSay(T('rc.fail.save'));
  }
  // 옮겨 쓸 글: 가지 수, 종류, 만든 것, 정한 것. 프로젝트 이름은 넣지 않는다
  function rcText() {
    const v = rcView; const L1 = [rcName(v.id) + ' (' + rcDay(v.from) + ' ~ ' + rcDay(v.upto) + ')', T('rc.txt.total', { n: v.total })]; const by = Lib.RECAP_KINDS.map((k) => [k, rcDone().filter((i) => i.kind === k)]).filter((x) => x[1].length);
    L1.push(by.map(([k, a]) => rcKind(k) + ' ' + a.length).join(', ')); 
for (const m of (v.cards.find((c) => c.t === 'sum') || { list: [] }).list) if (m.big.length) L1.push('', rcMon(m.m) + ' (' + rcNum(m.n) + ')', ...m.big.map((g) => '- ' + g.t + ' (' + rcNum(g.n) + ')')); L1.push('', T('rc.limit')); return L1.join('\n');
  }
  async function rcCopy() { const r = await window.maru.recapCopy(rcText()).catch(() => null); rcSay(T(r && r.ok ? 'rc.copied' : 'rc.fail.copy')); }

  // ---- 목록: 숫자를 누르면 센 것을 모두 보인다. 빼기·종류 바꾸기는 바로 다시 센다 ----
  function rcListOpen(f, keepTop) {
    const dk = $('rc-dk'); const o = dk.querySelector('.rc-list'); if (o) o.remove();
    const hit = (i) => f.t === 'bare' || (f.t === 'all' ? i.kind !== 'decide' : f.t === 'kind' ? i.kind === f.v : f.t === 'big' ? i.big === f.v : i.kind !== 'decide' && (f.t === 'month' ? i.day.slice(0, 7) : i.day) === f.v); const its = rcView.items.filter(hit); const off = rcView.removed.filter(hit);
    const e = rcEl('div', 'rc-list'); const head = rcEl('div', 'rc-lh'); const x = rcBtn('', T('common.close'), () => { if (f.t === 'bare') { rcHome(rcId); return; } e.remove(); $('rc-br').inert = false; const c = dk.querySelector('.rc-card'); if (c) c.inert = false; const g = $('rc-br').querySelector('.go'); if (g) g.focus({ preventScroll: true }); });
    x.dataset.x = '1'; head.append(rcEl('b', '', (f.t === 'all' || f.t === 'bare' ? T('rc.list.all') : f.t === 'kind' ? rcKind(f.v) : f.t === 'big' ? f.name : f.t === 'month' ? T('rc.list.on', { d: rcMon(Number(f.v.slice(5))) }) : T('rc.list.on', { d: rcDay(f.v) })) + ' ' + rcNum(its.length)), x);
    const body = rcEl('div', 'rc-lb'); body.tabIndex = 0;
    const edit = async (it, ch) => { const top = body.scrollTop; const r = await window.maru.recapEdit(rcId, it.id, ch, rcList.space).catch(() => null); if (!rcOpen()) return; if (r && r.reason === 'moved') { rcClose(); return; } if (!r || !r.ok) { rcSay(T(r && r.reason === 'busy' ? 'rc.fail.busy' : 'rc.fail.save')); rcListOpen(f, top); return; } const now = rcShown()[rcAt]; const t = now ? now.t : ''; rcView = r.view; rcMoving = false; if (!rcView.cards.length) { rcBare(); return; } const n = rcShown().findIndex((c) => c.t === t); rcGo(n >= 0 ? n : Math.min(rcAt, rcShown().length - 1), 0); rcListOpen(now ? f : { t: 'all' }, top); };
    const row = (it, gone) => {
      const d = rcEl('div', 'rc-row' + (gone ? ' gone' : '')); const src = rcEl('div', 'rc-src'); src.hidden = true; for (const s of it.src) src.append(rcEl('p', '', rcDay(s.day) + ' · ' + s.text));
      const t = rcBtn('rc-rt', it.title, () => { src.hidden = !src.hidden; t.setAttribute('aria-expanded', String(!src.hidden)); }); t.setAttribute('aria-expanded', 'false'); t.title = T('rc.src');
      const act = rcEl('div', 'rc-ra'); if (it.kind !== 'decide' && !gone) { const s = rcEl('select'); s.setAttribute('aria-label', T('rc.kind.pick', { t: it.title })); for (const k of Lib.RECAP_KINDS) { const op = rcEl('option', '', rcKind(k)); op.value = k; op.selected = k === it.kind; s.append(op); } s.addEventListener('change', () => edit(it, { kind: s.value })); act.append(s); }
      const b = rcBtn('', T(gone ? 'rc.putback' : 'rc.takeout'), () => edit(it, { off: !gone })); b.setAttribute('aria-label', it.title + ' ' + b.textContent); act.append(b); d.append(rcEl('span', '', rcDay(it.day)), t, act, src); return d;
    };
    body.append(...its.map((i) => row(i, false))); if (off.length) body.append(rcEl('p', 'rc-lnote', T('rc.list.off', { n: off.length })), ...off.map((i) => row(i, true))); body.append(rcEl('p', 'rc-lnote', T('rc.limit')));
    e.append(head, body); const c = dk.querySelector('.rc-card:not(.out)'); if (c) c.inert = true; $('rc-br').inert = true; dk.append(e); body.scrollTop = keepTop || 0; x.focus({ preventScroll: true });
  }

  // ---- 시작 창·만드는 중 ----
  function rcSheet(...kids) { rcMode = 'sheet'; clearInterval(rcWalk); $('rc-pg').replaceChildren(); $('rc-br').replaceChildren(); $('rc-br').inert = false; const s = rcEl('div', 'rc-sheet'); s.append(...kids); $('rc-dk').replaceChildren(s); for (const c of s.querySelectorAll('canvas')) rcPaint(c, c.dataset.pose); return s; }
  const rcFoot = (...b) => { const f = rcEl('div', 'rc-sf'); f.append(...b); return f; };
  function rcSaved(except) { const l = rcList.saved.filter((x) => x !== except); if (!l.length) return []; const p = rcEl('div', 'rc-sv'); p.append(rcEl('span', '', T('rc.saved')), ...l.map((x) => rcBtn('', rcName(x), () => rcShow(x)))); return [p]; }
  async function rcHome(id) {
    const seq = ++rcSeq;
    if (!id) { const s = rcSheet(rcEl('h2', '', T('rc.brand')), rcEl('p', '', T('rc.when')), ...rcSaved('')); s.classList.add('short'); s.append(rcFoot(rcBtn('go', T('common.close'), rcClose))); s.querySelector('.go').focus(); return; }
    rcId = id; const r = await window.maru.recapGroups(id, rcList.space).catch(() => null); if (seq !== rcSeq || !rcOpen()) return; if (r && r.reason === 'moved') { rcClose(); return; }
    const h = rcEl('h2', '', rcName(id));
    if (!r || !r.ok || !r.groups.length) { const s = rcSheet(h, rcEl('p', '', T(r && r.ok ? 'rc.empty' : 'rc.fail.read')), ...rcSaved(id), rcFoot(rcBtn('go', T('common.close'), rcClose))); s.classList.add('short'); s.querySelector('.go').focus(); return; }
    const had = rcList.saved.includes(id); const off = new Set(r.groups.filter((g) => !g.on).map((g) => g.key)); const box = rcEl('div', 'rc-gs'); const err = rcEl('p', 'rc-err'); err.setAttribute('role', 'alert');
    for (const g of r.groups) {
      const l = rcEl('label', 'rc-g'); const c = rcEl('input'); c.type = 'checkbox'; c.checked = g.on; c.addEventListener('change', () => { if (c.checked) off.delete(g.key); else off.add(g.key); });
      const t = rcEl('span'); t.append(rcEl('b', '', g.name || T('rc.noname'))); if (g.hint && !g.on) t.append(rcEl('i', '', T('rc.hint'))); l.append(c, t, rcEl('em', '', T('rc.lines', { n: g.n }))); box.append(l);
    }
    const go = rcBtn('go', T(had ? 'rc.again' : 'rc.make'), async () => {
      if (off.size >= r.groups.length) { err.textContent = T('rc.pickone'); return; }
      go.disabled = true; err.textContent = ''; const x = await window.maru.recapStart(id, r.groups.map((g) => g.key).filter((k) => !off.has(k)), rcList.space).catch(() => null); if (seq !== rcSeq || !rcOpen()) return; go.disabled = false;
      if (x && x.reason === 'moved') { rcClose(); return; } if (!x || !x.ok) { err.textContent = T('rc.fail.' + (x && ['busy', 'space', 'empty', 'save'].includes(x.reason) ? x.reason : 'run')); return; }
      if (x.ready) rcShow(id); else rcBusy({ id, done: 0, total: x.total });
    });
    const s = rcSheet(h, rcEl('p', '', T('rc.pick')), box, rcEl('p', 'rc-fine', T('rc.fine')), err, ...rcSaved(id), rcFoot(rcBtn('', T('common.close'), rcClose), go)); s.dataset.pick = '1'; go.focus();
  }
  function rcBusy(st) {
    ++rcSeq; rcId = st.id; const dog = rcDog('run0', 3); const p = rcEl('p', 'rc-prog'); p.setAttribute('role', 'status'); const bar = rcEl('div', 'rc-bar'); const fill = rcEl('i'); bar.append(fill);
    rcSheet(dog, rcEl('h2', '', T('rc.busy')), bar, p, rcEl('p', 'rc-fine', T('rc.busy.hint')), rcFoot(rcBtn('', T('rc.stop'), () => window.maru.recapCancel()), rcBtn('go', T('common.close'), rcClose))).classList.add('short'); rcMode = 'busy';
    rcProg = (x) => { p.textContent = T('rc.prog', { n: Math.min(x.done + 1, x.total), all: x.total }); fill.style.width = Math.round((100 * x.done) / Math.max(1, x.total)) + '%'; }; rcProg(st);
    if (!rcCalm.matches) { let q = 0; rcWalk = setInterval(() => { if (!dog.isConnected) { clearInterval(rcWalk); return; } rcPaint(dog, 'run' + (q++ % 8)); }, 70); } $('rc-dk').querySelector('.go').focus();
  }
  let rcProg = () => {};
  async function rcShow(id) {
    const seq = ++rcSeq; const [r, g] = await Promise.all([window.maru.recapGet(id, rcList.space).catch(() => null), window.maru.recapGroups(id, rcList.space).catch(() => null)]); if (seq !== rcSeq || !rcOpen()) return;
    rcId = id; rcFresh = g && g.ok ? g.fresh : 0; if (r && r.reason === 'moved') { rcClose(); return; } if (!r || !r.ok || !(r.view.items.length + r.view.removed.length)) { rcHome(id); return; }
    rcCtaSync(); if (r.view.stale) { rcUpgrade(id); return; }
    rcView = r.view; rcHide = new Set(); rcMode = 'cards'; rcMoving = false; $('rc-br').inert = false; $('rc-dk').replaceChildren(); $('rc-pg').replaceChildren(); if (rcView.cards.length) rcGo(0, 0); else rcBare();
  }
  // 달마다 큰 일이 없는 리캡(옛 모양이거나 만들다 끊긴 것): 묶어 둔 일은 그대로 두고 큰 일만 묻는다. 누르기 전에는 모델을 부르지 않는다
  function rcUpgrade(id) {
    const err = rcEl('p', 'rc-err'); err.setAttribute('role', 'alert');
    const go = rcBtn('go', T('rc.new.go'), async () => {
      const seq = ++rcSeq; go.disabled = true; const g = await window.maru.recapGroups(id, rcList.space).catch(() => null); if (seq !== rcSeq || !rcOpen()) return;
      const x = g && g.ok ? await window.maru.recapStart(id, g.groups.filter((k) => k.on).map((k) => k.key), rcList.space).catch(() => null) : g; if (seq !== rcSeq || !rcOpen()) return; go.disabled = false;
      if (x && x.reason === 'moved') { rcClose(); return; } if (!x || !x.ok) { err.textContent = T('rc.fail.' + (x && ['busy', 'space', 'empty', 'save'].includes(x.reason) ? x.reason : 'run')); return; }
      if (x.ready) rcShow(id); else rcBusy({ id, done: 0, total: x.total });
    });
    rcSheet(rcDog('perk0', 3), rcEl('h2', '', T('rc.new.h')), rcEl('p', '', T('rc.new.d')), rcEl('p', 'rc-fine', T('rc.new.fine')), err, rcFoot(rcBtn('', T('common.close'), rcClose), go)).classList.add('short'); go.focus();
  }
  // 셀 것이 하나도 없을 때(모두 뺐거나 사적인 일로 보임): 카드 대신 목록을 열어 다시 넣을 수 있게 한다
  function rcBare() { rcAt = 0; clearInterval(rcWalk); $('rc-dk').replaceChildren(); $('rc-pg').replaceChildren(); $('rc-br').replaceChildren(); rcListOpen({ t: 'bare' }); }
  function rcFit() { if (!rcOpen()) return; const s = Math.min(1.15, (window.innerWidth - 24) / 448, (window.innerHeight - 44) / 676); $('rc-st').style.transform = 'scale(' + s + ') translate(-50%,-338px)'; }
  function rcClose() { ++rcSeq; clearInterval(rcWalk); clearTimeout(rcMsgT); $('rc-ms').classList.remove('on'); $('rc-ms').replaceChildren(); $('rc-br').inert = false; closeModal($('dlg-recap')); $('rc-dk').replaceChildren(); $('rc-pg').replaceChildren(); $('rc-br').replaceChildren(); rcMode = ''; rcView = null; rcMoving = false; }
  // Esc: 목록이 열려 있으면 목록만 닫는다
  function rcEsc() { const x = $('rc-dk').querySelector('.rc-list [data-x]'); if (x) x.click(); else rcClose(); }
  async function openRecap(id) {
    let r = null; try { r = await window.maru.recapList(); } catch (e) { r = null; } if (rcOpen() || modalOpen()) return;
    rcList = r && r.ok ? r : { open: '', saved: [], busy: null }; openModal($('dlg-recap'), $('rc-x'), { close: rcEsc }); rcFit();
    if (rcList.busy && rcList.busy.space === rcList.space && !(id && id !== rcList.busy.id && rcList.saved.includes(id))) { rcBusy(rcList.busy); return; }
    const to = id || rcList.open || rcList.saved[0] || ''; if (rcList.saved.includes(to)) rcShow(to); else rcHome(to);
  }
  const rcSpaceSync = () => { if (rcOpen() && rcList && rcList.space && rcList.space !== spCur) rcClose(); if (rcCtaAt !== spCur) { rcCta = null; rcCtaPaint(); rcCtaSync(); } }; // 칸이 바뀌면 닫는다(다른 칸의 기록 위에서 고르거나 고치지 않게)
  $('rc-x').addEventListener('click', rcClose);
  window.addEventListener('resize', rcFit);
  $('dlg-recap').addEventListener('keydown', (e) => { if (rcMode !== 'cards' || $('rc-dk').querySelector('.rc-list') || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'ArrowRight') { e.preventDefault(); rcStep(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); rcStep(-1); } });
  $('rc-dk').addEventListener('pointerdown', (e) => { rcDragged = false; rcDragX = rcMode === 'cards' && !e.target.closest('.rc-list') ? e.clientX : null; });
  window.addEventListener('pointerup', (e) => { if (rcDragX === null) return; const d = e.clientX - rcDragX; rcDragX = null; if (Math.abs(d) > 50 && rcOpen()) { rcDragged = true; setTimeout(() => { rcDragged = false; }, 60); rcStep(d < 0 ? 1 : -1); } });
  window.maru.onRecapState((s) => {
    if (!s || typeof s !== 'object') return;
    if (s.space === spCur) { if (s.busy) { rcCtaSeq++; rcCta = { state: 'busy', id: s.id, space: s.space, done: s.done, total: s.total }; rcCtaPaint(); } else rcCtaSync(); }
    if (s.busy) { if (rcOpen() && rcMode === 'busy' && rcId === s.id && rcList.space === s.space) rcProg(s); return; }
    const mine = rcOpen() && rcList && rcList.space === s.space; const here = mine && rcMode === 'busy' && rcId === s.id; if (s.ok && mine && !rcList.saved.includes(s.id)) rcList.saved.unshift(s.id);
    if (here && s.ok) rcShow(s.id); else if (here) rcHome(s.id).then(() => { const e = $('rc-dk').querySelector('.rc-err'); if (e && s.reason !== 'cancel') e.textContent = T('rc.fail.' + (['claude', 'save'].includes(s.reason) ? s.reason : 'run')); });
  });

  // ---- 위쪽 막대의 리캡 단추(종 단추 옆): 만들 수 있을 때, 만드는 중, 다 됐는데 아직 안 열었을 때만 보인다 ----
  let rcCta = null; let rcCtaAt = ''; let rcCtaSeq = 0;
  function rcCtaPaint() {
    const box = $('rc-cta'); const c = rcCta; box.hidden = !c || !c.state; if (box.hidden) return;
    const busy = c.state === 'busy'; const y = c.id.slice(0, 4); const long = T('rc.cta.' + c.state, { y, n: Math.min(c.done + 1, c.total), all: c.total }); const was = box.dataset.s;
    box.dataset.s = c.state; $('rc-cta-l').textContent = long; $('rc-cta-s').textContent = T('rc.cta.short'); $('rc-cta-go').title = long; $('rc-cta-go').setAttribute('aria-label', long);
    $('rc-cta-x').hidden = busy || c.state === 'ready'; rcPaint($('rc-cta-d'), 'stand'); box.classList.toggle('hop', c.state === 'ready' && was !== 'ready');
  }
  async function rcCtaSync() {
    const seq = ++rcCtaSeq; rcCtaAt = spCur; let c = null; try { c = await window.maru.recapCta(); } catch (e) { c = null; }
    if (seq !== rcCtaSeq) return; rcCta = c && typeof c === 'object' && ['make', 'resume', 'busy', 'ready', 'new'].includes(c.state) && Lib.RECAP_ID_RE.test(c.id) ? c : null; rcCtaPaint();
  }
  $('rc-cta-go').addEventListener('click', () => { if (rcCta && rcCta.id) openRecap(rcCta.id); });
  $('rc-cta-x').addEventListener('click', async () => { const c = rcCta; if (!c) return; rcCta = null; rcCtaPaint(); $('nt-bell').focus(); await window.maru.recapHide(c.id, c.space).catch(() => null); rcCtaSync(); });
  rcCtaSync(); setInterval(rcCtaSync, 30 * 60 * 1000); // 달이 바뀌는 때를 놓치지 않는다
