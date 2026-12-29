(function () {
  var COPY = window.MARU_COPY, LINKS = window.MARU_LINKS || {};
  var root = document.documentElement;
  var KEY = 'maru-lang';
  var lang = 'en';
  var calm = root.classList.contains('calm');
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* ---------- words ---------- */
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function store(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function t(k) { var d = COPY[lang]; return (d && d[k] != null) ? d[k] : (COPY.en[k] || ''); }

  var s = stored();
  if (s === 'en' || s === 'ko') lang = s;
  else if (/^ko/i.test(navigator.language || '')) lang = 'ko';

  function apply() {
    root.setAttribute('lang', lang);
    document.title = t('meta.title');
    $('meta[name="description"]').setAttribute('content', t('meta.description'));
    $$('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    $$('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var i = pair.indexOf(':');
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      });
    });
    $$('.lang button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-lang') === lang ? 'true' : 'false'); });
  }
  $$('.lang button').forEach(function (b) {
    b.addEventListener('click', function () { lang = b.getAttribute('data-lang'); store(lang); apply(); build(); });
  });
  $$('[data-link]').forEach(function (a) { var u = LINKS[a.getAttribute('data-link')]; if (u) a.setAttribute('href', u); });
  // A phone cannot open the dmg. There the download buttons send this page's address to the visitor's Mac instead.
  var hand = /iPhone|iPad|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  if (hand) $$('[data-link="download"] span').forEach(function (e) { e.setAttribute('data-i18n', 'send.link'); });
  if (hand) $('[data-terminal]').hidden = true; // no Terminal on a phone
  // 버전 표시: copy.js 의 다운로드 파일 이름(Maru-<버전>-arm64.dmg)에서 읽는다. 릴리스 때 그 이름만 바꾸면 따라 바뀐다
  $$('[data-version]').forEach(function (el) {
    var m = /Maru-(\d+\.\d+\.\d+)-/.exec(LINKS.download || '');
    if (m) { el.textContent = 'v' + m[1]; el.hidden = false; }
  });
  apply();

  /* ---------- copy the address ---------- */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-100px;opacity:0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      ok ? resolve() : reject();
    });
  }

  /* ---------- the download buttons ---------- */
  $$('[data-link="download"]').forEach(function (a) {
    var word = $('span', a);
    a.addEventListener('click', function (e) {
      if (!hand) { opener = a; $('.guide').hidden = false; return; }
      e.preventDefault();
      var url = location.origin + location.pathname;
      function copy() {
        copyText(url).then(function () {
          word.textContent = t('send.done'); setTimeout(function () { word.textContent = t('send.link'); }, 2400);
        }, function () { word.textContent = url; });
      }
      if (navigator.share) navigator.share({ title: 'Maru', url: url }).catch(function (err) { if (err.name !== 'AbortError') copy(); });
      else copy();
    });
  });
  var opener = null;
  function shut() { if ($('.guide').hidden) return; var inside = $('.guide').contains(document.activeElement); $('.guide').hidden = true; if (inside && opener) opener.focus({ preventScroll: true }); }
  $('.guide-x').addEventListener('click', shut);
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });

  /* ---------- small maths ---------- */
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function mix(a, b, k) { return a + (b - a) * k; }
  // The same picture on every visit: a seeded random source.
  function rng(seed) { return function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
  function hash(n) { var v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); }
  function noise(x) { var i = Math.floor(x), f = x - i; f = f * f * (3 - 2 * f); return mix(hash(i), hash(i + 1), f); }

  // The phone layout. A phone held sideways is wide and low, so it gets the desk layout.
  function phone() { return window.innerWidth <= 860 && window.innerHeight > 500; }

  /* ---------- the ridge ---------- */
  function fit(cv, w, h, cap) {
    var d = Math.min(window.devicePixelRatio || 1, cap);
    cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return g;
  }
  // How far the front ridge lies below its summit at x. The summit is flat enough to sit on.
  function ridge(x, w) {
    var d = (x - w / 2) / (w / 2), drop = d < 0 ? 24 + 0.046 * w : 36 + 0.065 * w;
    return drop * (1 - Math.exp(-Math.pow(d * 1.9, 2))) + (noise(d * 7 + 40) - 0.5) * 22 * Math.min(1, Math.abs(d) * 2.5);
  }
  function crest(x, w, seed, rough) {
    var u = x / Math.max(w, 700), v = 0, a = 0.5, f = rough;
    for (var o = 0; o < 6; o++) { v += a * (1 - Math.abs(2 * noise(u * f + seed + o * 17) - 1)); a *= 0.47; f *= 2.05; }
    return v;
  }
  var FAR = [
    null,
    { base: 0.86, amp: 0.13, seed: 5.2, rough: 3.1, top: '#17112F', low: '#241A48' },
    { base: 0.81, amp: 0.24, seed: 23.6, rough: 2.3, top: '#241B4A', low: '#382A6C' },
    { base: 0.755, amp: 0.30, seed: 63.1, rough: 1.9, top: '#33276A', low: '#5A459E' }
  ];
  function farHill(g, w, h, L) {
    g.beginPath(); g.moveTo(0, h * 1.4);
    for (var x = 0; x <= w + 2; x += 2) g.lineTo(x, h * L.base - crest(x, w, L.seed, L.rough) * L.amp * h + L.amp * h * 0.35);
    g.lineTo(w + 2, h * 1.4); g.closePath();
    var f = g.createLinearGradient(0, h * (L.base - L.amp * 0.6), 0, h * (L.base + 0.06));
    f.addColorStop(0, L.top); f.addColorStop(1, L.low); g.fillStyle = f; g.fill();
  }
  function frontHill(g, w, h, peak) {
    var x, p = new Path2D(), line = new Path2D(); p.moveTo(0, h * 1.6);
    for (x = 0; x <= w + 2; x += 2) { var y = peak + ridge(x, w); p.lineTo(x, y); if (x) line.lineTo(x, y); else line.moveTo(x, y); }
    p.lineTo(w + 2, h * 1.6); p.closePath();
    var f = g.createLinearGradient(0, peak, 0, peak + h * 0.42);
    f.addColorStop(0, '#120E22'); f.addColorStop(0.35, '#0B0914'); f.addColorStop(1, '#06060B'); g.fillStyle = f; g.fill(p);
    g.save(); g.clip(p);
    f = g.createRadialGradient(w / 2, peak, 0, w / 2, peak, Math.min(420, w * 0.5));
    f.addColorStop(0, 'rgba(127,76,240,.30)'); f.addColorStop(1, 'rgba(127,76,240,0)'); g.fillStyle = f; g.fillRect(0, 0, w, h * 1.6); g.restore();
    f = g.createLinearGradient(0, 0, w, 0);
    f.addColorStop(0, 'rgba(196,181,253,.05)'); f.addColorStop(0.5, 'rgba(222,212,255,.95)'); f.addColorStop(1, 'rgba(196,181,253,.05)');
    g.strokeStyle = f; g.lineWidth = 1.5; g.stroke(line);
  }
  function stars(g, w, h, n, low) {
    var r = rng(11), k;
    for (k = 0; k < n; k++) {
      var y = Math.pow(r(), 1.4) * h * low;
      g.globalAlpha = 0.15 + r() * 0.6; g.fillStyle = r() > 0.8 ? '#D9CCFF' : '#fff';
      g.beginPath(); g.arc(r() * w, y, 0.4 + Math.pow(r(), 6) * 1.1, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  /* ---------- lights: every light is something said ---------- */
  function glow(core, halo) {
    var c = document.createElement('canvas'); c.width = c.height = 64; var g = c.getContext('2d');
    var f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    f.addColorStop(0, core); f.addColorStop(0.1, core); f.addColorStop(0.2, halo + '.5)'); f.addColorStop(0.5, halo + '.13)'); f.addColorStop(1, halo + '0)');
    g.fillStyle = f; g.fillRect(0, 0, 64, 64); return c;
  }
  var SPRITE = [glow('#fff', 'rgba(178,150,255,'), glow('#FFF6E2', 'rgba(255,205,140,')];
  // Places on the slope below the summit: two winding paths to the foot of the dog, and hamlets beside them.
  function slope(n, w, h, seed) {
    var r = rng(seed), out = [], k, x, d, spread = Math.min(1, w / 900);
    var towns = []; for (k = 0; k < 11; k++) towns.push([r(), 0.05 + r() * 0.8, 0.02 + r() * 0.06]);
    for (k = 0; k < n; k++) {
      if (k % 3 === 0) {
        d = Math.pow(r(), 1.05); var side = k % 2 ? 1 : -1; // both paths start at Maru
        x = w / 2 + side * (18 + d * 330 * spread + Math.sin(d * 9 + side) * 60 * d * spread) + (r() - 0.5) * (8 + d * 60);
        d = 0.02 + d * 0.95;
      } else { var c = towns[Math.floor(r() * towns.length)]; x = (c[0] + (r() + r() + r() - 1.5) * c[2] * 2.2 / spread * 0.8) * w; d = clamp(c[1] + (r() - 0.5) * c[2] * 2.4, 0.015, 1); }
      out.push({ x: x, y: ridge(x, w) + 5 + d * h, d: d });
    }
    return out;
  }
  function dot(g, l, x, y, size, a) { if (a > 0.012) { g.globalAlpha = Math.min(1, a); g.drawImage(SPRITE[l.warm], x - size / 2, y - size / 2, size, size); } }

  /* ---------- one dog for the whole page ---------- */
  // A page may hold few WebGL contexts, so a single canvas moves to whichever place is in view.
  var Dog = (function () {
    var D3 = window.MaruDog3D, slots = {}, here = null, dog = null, cv = null, aim = { x: 0, y: 0 }, last = 0, shut = 0, act = 0, n = 0, slow = 0, t0 = 0, was = '';
    var acts = ['wink', 'tilt', 'look', 'nod', 'lean'];
    ['hero', 'end'].forEach(function (k) { var el = $('#dog-' + k); slots[k] = { el: el, img: $('img', el), seen: 0, mood: 'idle' }; });
    if (!calm && D3 && window.IntersectionObserver) {
      cv = document.createElement('canvas'); dog = new D3.Dog3D(cv, window.innerWidth < 860 ? 560 : 720);
      if (!dog.ok) dog = null;
    }
    if (dog) {
      var io = new IntersectionObserver(function (en) {
        en.forEach(function (e) { for (var k in slots) if (slots[k].el === e.target) slots[k].seen = e.intersectionRatio; });
        var best = null; for (var k in slots) if (slots[k].seen > (best ? slots[best].seen : 0)) best = k;
        if (best && best !== here) {
          if (here) slots[here].img.style.visibility = '';
          here = best; cv.style.visibility = 'hidden'; slots[here].el.appendChild(cv); last = 0; // hidden until drawn in its new place
        } else if (!best) { if (here) slots[here].img.style.visibility = ''; here = null; }
      }, { threshold: [0, 0.05, 0.3, 0.6, 1] });
      for (var k in slots) io.observe(slots[k].el);
      window.addEventListener('pointermove', function (e) {
        if (!here) return; var r = slots[here].el.getBoundingClientRect();
        aim = { x: clamp((e.clientX - r.left - r.width / 2) / 420, -1, 1), y: clamp((r.top + r.height * 0.4 - e.clientY) / 420, -1, 1) };
      }, { passive: true });
      for (var j in slots) slots[j].el.addEventListener('click', function () { var now = performance.now(); dog.play(['hop', 'spin', 'wink', 'tilt'][n++ % 4], now); act = now + 6000; });
    }
    return {
      mood: function (k, m) { slots[k].mood = m; },
      draw: function (now) {
        if (!dog || !here || now - last < 32) return;
        // Too slow for this machine: go down to a smaller picture step by step, then to the still.
        if (last && now - last > 90) slow++; else slow = Math.max(0, slow - 0.25);
        if (slow > 25) { slow = 0; if (cv.width > 320) { cv.width = cv.height = dog.px = Math.max(320, Math.round(cv.width * 0.65)); dog.init(); } else { slots[here].img.style.visibility = ''; cv.remove(); dog = null; return; } }
        last = now;
        var sl = slots[here];
        dog.hold = here === 'hero'; // it brings the finished work to the first screen
        if (sl.mood !== was) { was = sl.mood; t0 = now; }
        if (now > shut + 130) shut = now + 2200 + Math.random() * 2600;
        if (now > act) { if (sl.mood === 'idle') dog.play(acts[n++ % acts.length], now); act = now + 5200 + Math.random() * 3000; }
        var ok = dog.draw(sl.mood, now - t0, now, now > shut, aim, false);
        cv.style.visibility = ok ? '' : 'hidden'; sl.img.style.visibility = ok ? 'hidden' : '';
      }
    };
  })();

  /* ---------- the first screen: Maru sitting on the app window with the work ---------- */
  var Story = (function () {
    var sec = $('.story'), hills = [0, 1, 2, 3].map(function (i) { return $('#hill' + i); }), sky = $('#sky'), lay = $('#lights'), win = $('.win'), pet = $('.stage .hero-dog');
    var W = 0, H = 0, peak = 0, G = null, L = [];
    function build() {
      var small = phone(), r = rng(7), k, i;
      W = root.clientWidth; H = sec.clientHeight;
      peak = H * (small ? 0.86 : 0.80);
      // Maru sits on the app window, at its right corner beside the words. On a phone, in the middle.
      var size = small ? 210 : clamp(window.innerHeight * 0.2, 90, 190), x = small ? W / 2 : win.offsetLeft + win.offsetWidth - size * 0.5, foot = win.offsetTop - 5;
      pet.style.setProperty('--dog', size + 'px'); pet.style.transform = 'translate(' + x + 'px,' + (foot + 3) + 'px)';
      stars(fit(sky, W, H, 2), W, H, small ? 90 : 220, 0.78);
      for (i = 0; i < 4; i++) { var g = fit(hills[i], W, H, 1.5); if (i) farHill(g, W, H, FAR[i]); else frontHill(g, W, H, peak); }
      G = fit(lay, W, H, small ? 1.5 : 1.75);
      L = slope(small ? 60 : 150, W, H * 0.2, 29).map(function (h) { return { x: h.x, y: peak + h.y, s: 9 + h.d * 22, ph: r() * 7, warm: r() < 0.3 ? 1 : 0 }; });
      for (k = 0; k < (small ? 24 : 70); k++) { var edge = small ? 0.1 : 0.28; L.push({ x: (r() < 0.5 ? r() * edge : 1 - r() * edge) * W, y: H * (0.08 + r() * 0.6), s: 11 + Math.pow(r(), 3) * 22, ph: r() * 7, warm: r() < 0.3 ? 1 : 0, fly: 1 }); }
      if (calm) draw(0);
    }
    function draw(now) {
      G.clearRect(0, 0, W, H); G.globalCompositeOperation = 'lighter';
      L.forEach(function (l) { dot(G, l, l.x + (l.fly ? Math.sin(now / 5200 + l.ph) * 14 : 0), l.y + (l.fly ? Math.cos(now / 4300 + l.ph) * 12 : 0), l.s, 0.6 + 0.3 * Math.sin(now / 900 + l.ph)); });
      G.globalAlpha = 1; G.globalCompositeOperation = 'source-over';
    }
    return { sec: sec, build: build, draw: draw };
  })();

  /* ---------- the app window: three jobs asked for at once. Plays once, then stays finished ---------- */
  var win = $('.win');
  function play() { [500, 1300, 2000, 4000, 6300, 8600, 9900].forEach(function (ms, i) { setTimeout(function () { win.classList.add('t' + (i + 1)); }, ms); }); }
  if (window.IntersectionObserver && !calm) {
    win.classList.add('live');
    var once = new IntersectionObserver(function (en) { if (en.some(function (e) { return e.isIntersecting; })) { once.disconnect(); play(); } }, { threshold: 0.2 });
    once.observe(win);
  }

  /* ---------- the three moments: each picture plays once when it comes into view ---------- */
  if (window.IntersectionObserver && !calm) {
    var seen = new IntersectionObserver(function (en) { en.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('on'); seen.unobserve(e.target); } }); }, { threshold: 0.55 });
    $$('.pic').forEach(function (p) { p.classList.add('play'); seen.observe(p); });
  }

  /* ---------- the end: morning over the same ridge ---------- */
  var End = (function () {
    var sec = $('.end'), cv = $('#end-hill'), pet = $('.end .hero-dog');
    Dog.mood('end', 'done');
    return {
      sec: sec,
      build: function () {
        var small = phone(), W = root.clientWidth, H = sec.clientHeight, peak = H * (small ? 0.84 : 0.80), g = fit(cv, W, H, 1.75), f = g.createLinearGradient(0, 0, 0, H), R = small ? 42 : 62, x = W * (small ? 0.80 : 0.74), y = H * 0.665;
        f.addColorStop(0, '#1B1B45'); f.addColorStop(0.36, '#5B4A86'); f.addColorStop(0.58, '#C97F92'); f.addColorStop(0.74, '#F6C49A'); g.fillStyle = f; g.fillRect(0, 0, W, H);
        f = g.createRadialGradient(x, y, 0, x, y, R * 6); f.addColorStop(0, 'rgba(255,236,200,.75)'); f.addColorStop(1, 'rgba(255,220,180,0)'); g.fillStyle = f; g.fillRect(0, 0, W, H);
        g.fillStyle = '#FFF1D6'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
        [[3, '#7D5688', '#A8718F'], [2, '#533B70', '#7A5383'], [1, '#33244F', '#4C3565']].forEach(function (c) { var o = FAR[c[0]]; farHill(g, W, H, { base: o.base - (small ? 0 : 0.03), amp: o.amp * 0.8, seed: o.seed, rough: o.rough, top: c[1], low: c[2] }); });
        frontHill(g, W, H, peak);
        pet.style.setProperty('--dog', (small ? clamp(H * 0.25, 140, 200) : clamp(H * 0.31, 170, 290)) + 'px'); pet.style.transform = 'translate(' + W / 2 + 'px,' + (peak + 3) + 'px)';
      }
    };
  })();

  /* ---------- one clock ---------- */
  var scenes = [Story, End], wide = 0, tall = 0;
  function build() { wide = root.clientWidth; tall = window.innerHeight; scenes.forEach(function (x) { if (x.build) x.build(); }); }
  // A phone's address bar changes the height while scrolling: rebuild only when the width changes, or on a real resize.
  var later = 0;
  window.addEventListener('resize', function () { if (root.clientWidth === wide && (hand || window.innerHeight === tall)) return; clearTimeout(later); later = setTimeout(build, 120); });
  function inView(el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }
  function frame(now) {
    requestAnimationFrame(frame);
    scenes.forEach(function (x) { if (x.draw && inView(x.sec) && !calm) x.draw(now); });
    Dog.draw(now);
  }
  build();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(build);
  requestAnimationFrame(frame);
})();
