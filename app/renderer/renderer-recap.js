'use strict';
// @MX:NOTE 렌더러 조각: 마루 리캡 창(넣을 것 고르기, 만드는 중, 카드 넘겨 보기, 목록)과 채팅 알림 카드. 세기는 lib/recap.js, 저장과 모델 호출은 main/recap.js
// @MX:SPEC docs/specs/recap.md
// 일지에서 온 글은 el()·textContent 로만 넣는다. 색은 style.css :root 의 --rc-* 만 쓴다
  const rcCalm = window.matchMedia('(prefers-reduced-motion:reduce)');
  const RC_BG = { cover: 'blue', pile: 'yellow', kind: 'coral', quiz: 'green', found: 'teal', made: 'sky', months: 'red', day: 'ink', signs: 'forest', type: 'pink', path: 'sand', sum: 'navy' };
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

  // ---- 카드 열두 가지. 카드마다 앞면에 넣을 요소 배열을 준다 ----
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
    quiz(c) {
      const bone = rcIcon('rc-bone', '-2 -4 104 52', 'rc-qbone', { left: px(16 + c.answer * 144) });
      const dog = rcDog('sniff0', 3, { left: '20px', top: '203px' }); const cap = rcEl('p', 'rc-qcap', T('rc.quiz.ask')); cap.setAttribute('role', 'status');
      const mounds = []; const btns = []; const label = (i) => { const b = btns[i]; b.replaceChildren(rcEl('span', '', c.list[i].name), rcEl('span', '', rcNum(c.list[i].n))); };
      c.list.forEach((q, i) => {
        mounds.push(rcEl('div', 'rc-mound', undefined, { left: px(16 + i * 144) }));
        const b = rcBtn('rc-qb', undefined, () => {
          label(i); mounds[i].classList.add('dug'); if (bone.classList.contains('on')) return;
          if (i !== c.answer) { cap.textContent = T('rc.quiz.no', { n: q.n }); return; }
          btns.forEach((_, j) => label(j)); bone.classList.add('on'); cap.textContent = T('rc.quiz.yes', { n: q.n });
          if (!c.answer) dog.style.left = '150px'; let n = 0; rcPaint(dog, 'wag0'); if (!rcCalm.matches) { const t = setInterval(() => { if (!dog.isConnected || n++ > 12) { clearInterval(t); return; } rcPaint(dog, 'wag' + (n % 2)); }, 140); }
        }, { left: px(16 + i * 144) });
        b.append(rcEl('span', '', q.name)); b.title = q.name; btns.push(b);
      });
      return [rcH(T('rc.quiz.h'), 'rc-pre', { top: '28px', 'font-size': '38px', 'line-height': '44px' }), rcEl('div', 'rc-soil'), bone, ...mounds, ...btns, dog, cap];
    },
    found(c) {
      const h = rcH('', '', { top: '26px', 'font-size': '46px', 'line-height': '52px' }); h.append(rcEl('span', 'rc-small', T('rc.found.s')), T('rc.found.h'));
      const out = [h];
      c.list.forEach((r, i) => {
        const b = rcEl('div', 'rc-ball', undefined, { left: px([18, 216, 64][i]), top: px([128, 206, 340][i]), 'animation-delay': i * 0.12 + 's' });
        b.append(rcSvg('svg', { viewBox: '0 0 212 212', 'aria-hidden': 'true' }, rcSvg('circle', { cx: 106, cy: 106, r: 104 }), rcSvg('path', { d: 'M34 32Q74 -2 178 32M34 180Q138 214 178 180' })), rcEl('b', '', rcDay(r.day)), rcEl('span', '', r.title)); out.push(b);
      });
      out.push(rcDog('perk0', 2.4, { left: '292px', bottom: '8px', transform: 'scaleX(-1)' })); return out;
    },
    made(c) {
      const h = rcH('', 'rc-big', { top: '24px', 'font-size': '72px', 'line-height': '78px' }); h.append(rcEl('span', 'rc-over', T('rc.made.h')), String(c.n), rcEl('span', 'rc-unit', T('rc.unit')));
      return [h, rcAll({ t: 'kind', v: 'make' }, { right: '24px', top: '28px' }), ...c.list.map((d, i) => { const s = rcEl('div', 'rc-stick', undefined, { left: px([24, 52, 30, 58, 22][i]), top: px(150 + i * 70), rotate: [-2, 1.5, -1.5, 2, -1][i] + 'deg', 'animation-delay': i * 0.09 + 's' }); s.append(rcEl('i'), rcEl('b', '', d.title), rcEl('span', '', rcDay(d.day))); return s; }), rcDog('stand', 1.2, { right: '16px', bottom: '0', transform: 'scaleX(-1)' })];
    },
    months(c) {
      const tag = rcEl('div', 'rc-tag'); const cap = rcEl('p', 'rc-h rc-s20 rc-c', '', { top: '432px' }); const row = rcEl('div', 'rc-mos' + (c.list.length > 6 ? ' many' : ''));
      const box = rcEl('div', 'rc-tagt'); const m1 = rcEl('div', 'rc-big'); const nm = rcEl('div', 'rc-tagn'); const n1 = rcBtn('rc-big rc-tagc', '');
      box.append(m1, nm, n1);
      tag.append(rcSvg('svg', { viewBox: '-20 14 488 416', 'aria-hidden': 'true' }, rcSvg('path', { d: 'M-20 110Q224 190 468 110', class: 'rc-collar' }), rcSvg('ellipse', { cx: 224, cy: 160, rx: 19, ry: 32, class: 'rc-ring' }), rcSvg('circle', { cx: 224, cy: 296, r: 122, class: 'rc-fy' }), rcSvg('circle', { cx: 224, cy: 296, r: 108, class: 'rc-ln' })), box);
      let cur = c.list[c.best];
      const show = (i, first) => {
        const m = c.list[i]; cur = m; m1.textContent = rcMon(m.m); nm.textContent = m.names.length ? T('rc.month.of', { p: m.names.join(' · ') }) : T('rc.month.many'); n1.textContent = rcNum(m.n); n1.setAttribute('aria-label', rcNum(m.n) + ', ' + T('rc.all'));
        cap.textContent = m.times ? T(m.times.x >= 2 ? 'rc.month.times' : 'rc.month.times15', { m: rcMon(m.times.m), x: m.times.x }) : m.pick;
        [...row.children].forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-pressed', String(j === i)); });
        if (!first && !rcCalm.matches) { tag.style.animation = 'none'; void tag.offsetWidth; tag.style.animation = ''; }
      };
      n1.addEventListener('click', () => { if (!rcDragged) rcListOpen({ t: 'month', v: cur.ym }); });
      c.list.forEach((m, i) => row.append(rcBtn('rc-mo', rcMon(m.m), () => show(i, false)))); show(c.best, true);
      return [rcH(T('rc.month.h'), '', { top: '26px', 'font-size': '34px', 'line-height': '40px' }), tag, cap, row];
    },
    day(c) {
      const out = [rcH(T('rc.day.h', { d: rcDay(c.day) }), '', { top: '28px', 'font-size': '32px', 'line-height': '38px' })];
      const b = rcBtn('rc-big rc-dayn' + (c.n > 9 ? ' two' : ''), undefined, () => rcListOpen({ t: 'day', v: c.day })); b.append(String(c.n), rcEl('span', '', T('rc.unit'))); b.setAttribute('aria-label', rcNum(c.n) + ', ' + T('rc.all')); out.push(b);
      const shown = c.list.length > 7 ? 6 : 7;
      c.list.slice(0, shown).forEach((a, i) => { const r = rcEl('div', 'rc-dayr', undefined, { top: px(300 + i * 34), 'animation-delay': i * 0.12 + 's' }); r.append(rcIcon('rc-paw', '0 0 24 24', ''), rcEl('span', '', a.title)); out.push(r); });
      if (c.list.length > shown) { const r = rcEl('div', 'rc-dayr', undefined, { top: px(300 + shown * 34) }); r.append(rcIcon('rc-paw', '0 0 24 24', ''), rcEl('span', '', T('rc.more', { n: c.list.length - shown }))); out.push(r); }
      return out;
    },
    signs(c) {
      const h = rcH('', '', { top: '26px', 'font-size': '34px', 'line-height': '40px' }); const n = rcBtn('rc-big rc-signn', T('rc.sign.n', { n: c.n }), () => rcListOpen({ t: 'kind', v: 'decide' })); h.append(n, T('rc.sign.h'));
      return [h, rcEl('div', 'rc-post'), ...c.list.map((d, i) => {
        const b = rcBtn('rc-sign s' + i, undefined, () => { const o = b.classList.toggle('open'); b.setAttribute('aria-expanded', String(o)); b.replaceChildren(...(o ? [rcEl('span', 'rc-why', d.text)] : [rcEl('b', '', d.title), rcEl('span', '', rcDay(d.day))])); }, { top: px(172 + i * 112), 'animation-delay': i * 0.12 + 's' });
        b.setAttribute('aria-expanded', 'false'); b.append(rcEl('b', '', d.title), rcEl('span', '', rcDay(d.day))); return b;
      })];
    },
    type(c) {
      const face = rcIcon('dog-' + RC_DOG[c.type], '0 0 24 24', 'rc-face rc-pop' + (c.type === 'mix' ? ' mix' : ''), { left: '-40px', top: '140px', width: '528px', height: '528px' }); face.addEventListener('click', () => { if (!rcDragged) face.classList.toggle('tilt'); });
      const h = rcH('', '', { top: '26px', 'font-size': '20px', 'line-height': '28px' }); h.append(T(rcView.kind === 'half' ? 'rc.type.half' : 'rc.type.year'), rcEl('span', 'rc-big rc-typen', T('rc.type.' + c.type)));
      const w = rcEl('div', 'rc-why2'); w.append(rcEl('b', '', T('rc.type.' + c.type + '.t', c)), rcEl('span', '', T('rc.type.' + c.type + '.d', c)));
      return [face, h, w];
    },
    path(c) {
      const X = (i) => (i % 2 ? 104 : 56); const Y = (i) => 156 + 76 * i; let d = 'M56 156'; for (let i = 1; i < c.list.length; i++) d += 'C' + X(i - 1) + ' ' + (Y(i - 1) + 38) + ' ' + X(i) + ' ' + (Y(i) - 38) + ' ' + X(i) + ' ' + Y(i);
      const dog = rcDog('stand', 1.8, { left: '0', top: '0' }); const to = (i) => { dog.style.transform = 'translate(' + (X(i) - 50) + 'px,' + (Y(i) - 68) + 'px)'; }; dog.classList.add('walk'); to(c.list.length - 1);
      const svg = rcSvg('svg', { viewBox: '0 0 448 560', class: 'rc-road', 'aria-hidden': 'true' }, rcSvg('path', { d, pathLength: 1 }), ...c.list.map((_, i) => rcSvg('circle', { cx: X(i), cy: Y(i), r: 13 })));
      return [rcH(T('rc.path.h'), 'rc-pre', { top: '26px', 'font-size': '34px', 'line-height': '41px' }), svg, ...c.list.map((s, i) => { const b = rcBtn('rc-stop', undefined, () => to(i), { top: px(132 + 76 * i) }); b.append(rcEl('b', '', rcDay(s.day)), rcEl('span', '', s.title)); return b; }), dog];
    },
    sum() {
      const h = rcH('', '', { top: '18px', 'font-size': '28px', 'line-height': '36px' }); h.append(rcEl('span', 'rc-small', rcName(rcView.id)), rcEl('span', 'rc-big rc-sumn', rcNum(rcView.total)), T('rc.sum.h'));
      const V = { kind: (c) => [c.n, rcKind(c.kind)], made: (c) => [c.n, T('rc.made.h')], months: (c) => { const m = c.list[c.best]; return [m.n, T('rc.sum.month', { m: rcMon(m.m) })]; }, day: (c) => [c.n, T('rc.sum.day', { d: rcDay(c.day) })], signs: (c) => [T('rc.sign.n', { n: c.n }), T('rc.sign.h')], type: (c) => [T('rc.type.' + c.type), T('rc.sum.type')], found: (c) => [c.list.length, T('rc.found.h')], path: (c) => [rcDay(c.list[0].day), T('rc.sum.first')] };
      const cards = rcShown().filter((c) => V[c.t]); const pick = ['kind', 'made', 'months', 'day', 'signs', 'type', 'found', 'path'].map((t) => cards.find((c) => c.t === t)).filter(Boolean).slice(0, 6);
      return [h, ...pick.map((c, i) => {
        const [a, b] = V[c.t](c); const x = rcBtn('rc-tile rc-bg-' + RC_BG[c.t], undefined, () => rcGo(rcShown().indexOf(c), -1), { left: px(24 + (i % 2) * 204), top: px(128 + (i >> 1) * 112), 'animation-delay': i * 0.07 + 's' });
        x.append(c.t === 'type' ? rcIcon('dog-' + RC_DOG[c.type], '0 0 24 24', c.type === 'mix' ? 'mix' : '') : rcIcon(c.t === 'made' || c.t === 'kind' ? 'rc-bone' : 'rc-paw', c.t === 'made' || c.t === 'kind' ? '-2 -4 104 52' : '0 0 24 24', 'rc-tint'), rcEl('b', '', typeof a === 'number' ? rcNum(a) : a), rcEl('span', '', b)); return x;
      }), rcDog('sleep0', 1.7, { left: '24px', bottom: '12px' }), rcEl('div', 'rc-mark', T('rc.brand'))];
    },
  };
  // 카드 뒷면(어떻게 셌나요?): 셈의 근거 두 줄까지
  const RC_HOW = { pile: 2, kind: 2, quiz: 2, found: 2, made: 2, months: 2, day: 2, signs: 2, type: 2, path: 2 };
  const rcDone = () => rcView.items.filter((i) => i.kind !== 'decide');
  const rcShown = () => rcView.cards.filter((c) => !rcHide.has(c.t));

  // ---- 넘기기 ----
  function rcCardEl(c) {
    const e = rcEl('div', 'rc-card rc-bg-' + RC_BG[c.t]); const f = rcEl('div', 'rc-f rc-t-' + c.t); f.append(...RC_CARD[c.t](c)); e.append(f);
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
    else { if (RC_HOW[c.t]) { const h = add('rc.how', '', () => { const e = $('rc-dk').querySelector('.rc-card:not(.out)'); const o = e.classList.toggle('bk'); e.querySelector('.rc-f').inert = o; e.querySelector('.rc-b').inert = !o; h.textContent = T(o ? 'rc.front' : 'rc.how'); }); } add('rc.drop', '', () => { const at = rcAt; rcHide.add(c.t); rcGo(Math.min(at, rcShown().length - 1), 1); rcSay(T('rc.dropped'), () => { rcHide.delete(c.t); rcGo(Math.max(0, rcShown().indexOf(c)), -1); }); }); add('rc.next', 'go', () => rcStep(1)); }
    const nx = l[rcAt + 1]; const dk = $('rc-dk'); const o = dk.querySelector('.rc-nx'); if (o) o.remove(); if (nx) { const b = rcBtn('rc-nx rc-bg-' + RC_BG[nx.t], undefined, () => rcStep(1)); b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); dk.prepend(b); }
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
    L1.push(by.map(([k, a]) => rcKind(k) + ' ' + a.length).join(', ')); const sec = (h, a) => { if (a.length) L1.push('', h, ...a.map((i) => '- ' + i.title + ' (' + rcDay(i.day) + ')')); };
    sec(T('rc.made.h'), rcDone().filter((i) => i.kind === 'make').slice(-30)); sec(T('rc.k.decide'), v.items.filter((i) => i.kind === 'decide').slice(-15)); L1.push('', T('rc.limit')); return L1.join('\n');
  }
  async function rcCopy() { const r = await window.maru.recapCopy(rcText()).catch(() => null); rcSay(T(r && r.ok ? 'rc.copied' : 'rc.fail.copy')); }

  // ---- 목록: 숫자를 누르면 센 것을 모두 보인다. 빼기·종류 바꾸기는 바로 다시 센다 ----
  function rcListOpen(f, keepTop) {
    const dk = $('rc-dk'); const o = dk.querySelector('.rc-list'); if (o) o.remove();
    const hit = (i) => f.t === 'bare' || (f.t === 'all' ? i.kind !== 'decide' : f.t === 'kind' ? i.kind === f.v : i.kind !== 'decide' && (f.t === 'month' ? i.day.slice(0, 7) : i.day) === f.v); const its = rcView.items.filter(hit); const off = rcView.removed.filter(hit);
    const e = rcEl('div', 'rc-list'); const head = rcEl('div', 'rc-lh'); const x = rcBtn('', T('common.close'), () => { if (f.t === 'bare') { rcHome(rcId); return; } e.remove(); $('rc-br').inert = false; const c = dk.querySelector('.rc-card'); if (c) c.inert = false; const g = $('rc-br').querySelector('.go'); if (g) g.focus({ preventScroll: true }); });
    x.dataset.x = '1'; head.append(rcEl('b', '', (f.t === 'all' || f.t === 'bare' ? T('rc.list.all') : f.t === 'kind' ? rcKind(f.v) : f.t === 'month' ? T('rc.list.on', { d: rcMon(Number(f.v.slice(5))) }) : T('rc.list.on', { d: rcDay(f.v) })) + ' ' + rcNum(its.length)), x);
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
    rcView = r.view; rcHide = new Set(); rcMode = 'cards'; rcMoving = false; $('rc-br').inert = false; $('rc-dk').replaceChildren(); $('rc-pg').replaceChildren(); if (rcView.cards.length) rcGo(0, 0); else rcBare();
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
  const rcSpaceSync = () => { if (rcOpen() && rcList && rcList.space && rcList.space !== spCur) rcClose(); }; // 칸이 바뀌면 닫는다(다른 칸의 기록 위에서 고르거나 고치지 않게)
  $('rc-x').addEventListener('click', rcClose);
  window.addEventListener('resize', rcFit);
  $('dlg-recap').addEventListener('keydown', (e) => { if (rcMode !== 'cards' || $('rc-dk').querySelector('.rc-list') || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'ArrowRight') { e.preventDefault(); rcStep(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); rcStep(-1); } });
  $('rc-dk').addEventListener('pointerdown', (e) => { rcDragged = false; rcDragX = rcMode === 'cards' && !e.target.closest('.rc-list') ? e.clientX : null; });
  window.addEventListener('pointerup', (e) => { if (rcDragX === null) return; const d = e.clientX - rcDragX; rcDragX = null; if (Math.abs(d) > 50 && rcOpen()) { rcDragged = true; setTimeout(() => { rcDragged = false; }, 60); rcStep(d < 0 ? 1 : -1); } });
  window.maru.onRecapState((s) => {
    if (!s || typeof s !== 'object') return;
    if (s.busy) { if (rcOpen() && rcMode === 'busy' && rcId === s.id && rcList.space === s.space) rcProg(s); return; }
    const mine = rcOpen() && rcList && rcList.space === s.space; const here = mine && rcMode === 'busy' && rcId === s.id; if (s.ok && mine && !rcList.saved.includes(s.id)) rcList.saved.unshift(s.id);
    if (here && s.ok) rcShow(s.id); else if (here) rcHome(s.id).then(() => { const e = $('rc-dk').querySelector('.rc-err'); if (e && s.reason !== 'cancel') e.textContent = T('rc.fail.' + (['claude', 'save'].includes(s.reason) ? s.reason : 'run')); });
  });

  // ---- 채팅 알림 카드(7월·12월에 한 번): 오늘의 재주와 같은 자리를 쓴다 ----
  function rcOfferCard(id) {
    const c = el('div', 'trick-card'); c.setAttribute('role', 'group'); c.setAttribute('aria-label', T('rc.brand')); const gone = () => { if (trickCur && trickCur.el === c) trickCur = null; c.remove(); };
    const act = el('div', 'trick-act'); const b = (cls, k, fn) => { const x = el('button', cls, T(k)); x.type = 'button'; x.addEventListener('click', fn); act.append(x); };
    b('btn sm', 'rc.offer.go', () => { gone(); openRecap(id); }); b('btn sm no', 'rc.offer.later', gone); b('btn sm no', 'rc.offer.never', () => { window.maru.recapOfferAct(id, 'never').catch(() => { /* 무시 */ }); gone(); });
    c.append(el('div', 'trick-label', T('rc.brand')), el('div', 'trick-t', T(id.endsWith('H1') ? 'rc.offer.half' : 'rc.offer.year')), el('div', 'trick-d', T('rc.offer.d')), act); return c;
  }
  // trickEval 이 답이 끝났을 때 먼저 부른다. 참이면 오늘의 재주는 이번에 띄우지 않는다
  async function rcOffer() {
    if (trickCur) return trickCur.id === 'recap'; const b = tipsBlockers(); if (b.modal || b.meeting || b.ask || b.update) return false;
    let id = ''; try { id = await window.maru.recapOffer(); } catch (e) { id = ''; }
    if (typeof id !== 'string' || !Lib.RECAP_ID_RE.test(id) || !trickAttach({ id: 'recap' }, rcOfferCard(id))) return false;
    window.maru.recapOfferAct(id, 'later').catch(() => { /* 무시 */ }); // 보인 것으로 적는다: 만들지 않으면 7일 뒤 한 번 더 뜨고 끝난다
    return true;
  }
