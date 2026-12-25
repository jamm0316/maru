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

  // *word* in a string becomes <em>, the coloured word of a heading.
  function put(el, text) {
    el.textContent = '';
    text.split('*').forEach(function (part, i) {
      if (!part) return;
      if (i % 2) { var em = document.createElement('em'); em.textContent = part; el.appendChild(em); } else el.appendChild(document.createTextNode(part));
    });
  }
  function apply() {
    root.setAttribute('lang', lang);
    document.title = t('meta.title');
    $('meta[name="description"]').setAttribute('content', t('meta.description'));
    $$('[data-i18n]').forEach(function (el) { put(el, t(el.getAttribute('data-i18n'))); });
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
  // 버전 표시: copy.js 의 다운로드 파일 이름(Maru-<버전>-arm64.dmg)에서 읽는다. 릴리스 때 그 이름만 바꾸면 따라 바뀐다
  $$('[data-version]').forEach(function (el) {
    var m = /Maru-(\d+\.\d+\.\d+)-/.exec(LINKS.download || '');
    if (m) { el.textContent = 'v' + m[1]; el.hidden = false; }
  });
  apply();

  /* ---------- copy the install command ---------- */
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
  $$('.copy-btn').forEach(function (b) {
    var box = b.parentNode, code = $('.cmd-text', box), live = $('[aria-live]', box), timer = null;
    b.addEventListener('click', function () {
      copyText(code.textContent.trim()).then(function () {
        b.textContent = t('install.copied'); live.textContent = t('install.copied');
        clearTimeout(timer);
        timer = setTimeout(function () { b.textContent = t('install.copy'); live.textContent = ''; }, 2000);
      }, function () {
        var r = document.createRange(); r.selectNodeContents(code);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
    });
  });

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
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function seg(x, a, b) { return ease((x - a) / (b - a)); }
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

  // A speech bubble drawn in lights: outline, tail and two lines of text. Returns n points around 0,0.
  function bubble(n, w, h, right, r) {
    var out = [], c = h * 0.32, a = w / 2, b = h / 2, k, q;
    var edge = Math.round(n * 0.66), per = 2 * (w - 2 * c) + 2 * (h - 2 * c) + 2 * Math.PI * c;
    for (k = 0; k < edge; k++) {
      q = (k + r() * 0.5) / edge * per; var x, y, A;
      var S = [w - 2 * c, Math.PI * c / 2, h - 2 * c, Math.PI * c / 2, w - 2 * c, Math.PI * c / 2, h - 2 * c, Math.PI * c / 2], i = 0;
      while (i < 7 && q > S[i]) { q -= S[i]; i++; }
      A = q / c;
      if (i === 0) { x = -a + c + q; y = -b; } else if (i === 1) { x = a - c + Math.sin(A) * c; y = -b + c - Math.cos(A) * c; }
      else if (i === 2) { x = a; y = -b + c + q; } else if (i === 3) { x = a - c + Math.cos(A) * c; y = b - c + Math.sin(A) * c; }
      else if (i === 4) { x = a - c - q; y = b; } else if (i === 5) { x = -a + c - Math.sin(A) * c; y = b - c + Math.cos(A) * c; }
      else if (i === 6) { x = -a; y = b - c - q; } else { x = -a + c - Math.cos(A) * c; y = -b + c - Math.sin(A) * c; }
      out.push([x, y]);
    }
    var tail = Math.round(n * 0.08), text = n - edge - tail, one = Math.ceil(text * 0.6);
    for (k = 0; k < tail; k++) { q = k / tail; out.push([(right ? 1 : -1) * (a - c * 0.7 + q * c * 0.5), b + q * h * 0.2]); }
    for (k = 0; k < text; k++) out.push(k < one ? [-a * 0.66 + k / one * a * 1.32, -h * 0.13] : [-a * 0.66 + (k - one) / (text - one) * a * 0.8, h * 0.15]);
    return out;
  }

  /* ---------- one dog for the whole page ---------- */
  // A page may hold few WebGL contexts, so a single canvas moves to whichever place is in view.
  var Dog = (function () {
    var D3 = window.MaruDog3D, slots = {}, here = null, dog = null, cv = null, aim = { x: 0, y: 0 }, last = 0, shut = 0, act = 0, n = 0, slow = 0, t0 = 0, was = '';
    var acts = ['wink', 'tilt', 'look', 'nod', 'lean'];
    ['hero', 'day', 'end'].forEach(function (k) { var el = $('#dog-' + k); slots[k] = { el: el, img: $('img', el), seen: 0, mood: 'idle' }; });
    if (!calm && D3 && window.IntersectionObserver) {
      cv = document.createElement('canvas'); dog = new D3.Dog3D(cv, window.innerWidth < 860 ? 400 : 520);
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
      play: function (m) { if (dog) dog.play(m, performance.now()); },
      draw: function (now) {
        if (!dog || !here || now - last < 32) return;
        // Too slow for this machine: go down to a smaller picture once, then to the still.
        if (last && now - last > 90) slow++; else slow = Math.max(0, slow - 0.25);
        if (slow > 25) { slow = 0; if (cv.width > 320) { cv.width = cv.height = 320; dog.px = 320; dog.init(); } else { slots[here].img.style.visibility = ''; cv.remove(); dog = null; return; } }
        last = now;
        var sl = slots[here];
        if (sl.mood !== was) { was = sl.mood; t0 = now; }
        if (now > shut + 130) shut = now + 2200 + Math.random() * 2600;
        if (now > act) { if (sl.mood === 'idle') dog.play(acts[n++ % acts.length], now); act = now + 5200 + Math.random() * 3000; }
        var ok = dog.draw(sl.mood, now - t0, now, now > shut, aim, false);
        cv.style.visibility = ok ? '' : 'hidden'; sl.img.style.visibility = ok ? 'hidden' : '';
      }
    };
  })();

  /* ---------- scene 1: one night on the ridge ---------- */
  var Story = (function () {
    var sec = $('.story'), hills = [0, 1, 2, 3].map(function (i) { return $('#hill' + i); }), sky = $('#sky'), lay = $('#lights');
    var copy = $('.hero-copy'), hint = $('.hint'), say = $('.stage .say'), caps = $$('.caps p'), aura = $('.stage .aura'), pet = $('.stage .hero-dog');
    var W = 0, H = 0, peak = 0, G = null, L = [], groups = 0, pos = 0, SIZE = 280, low = false;
    var WHEN = [[0.02, 0.27], [0.30, 0.61], [0.66, 2]];
    function build() {
      var small = phone(), r = rng(7), k, i;
      W = root.clientWidth; H = $('.stage').clientHeight; if (calm) H = window.innerHeight;
      peak = H * (small ? 0.865 : 0.845);
      // Maru fits between the words and the ridge. With no room (a low window), Maru comes in once the words have gone.
      var room = (peak - copy.offsetTop - copy.offsetHeight - 16) / 0.8; SIZE = clamp(H * (small ? 0.30 : 0.31), 120, 330);
      low = room < 140 && !calm; if (!low) SIZE = clamp(room, 110, SIZE); pet.style.setProperty('--dog', SIZE + 'px');
      stars(fit(sky, W, H, 2), W, H, small ? 90 : 220, 0.78);
      for (i = 0; i < 4; i++) {
        hills[i].style.height = H * 1.35 + 'px'; var g = fit(hills[i], W, H * 1.35, 1.5);
        if (i) farHill(g, W, H, FAR[i]); else frontHill(g, W, H, peak);
      }
      G = fit(lay, W, H, small ? 1.5 : 1.75);
      // Where the conversations hang: around the words, never behind them.
      var P = small ? [[0.25, 0.345, 0.36], [0.75, 0.43, 0.36], [0.26, 0.525, 0.34]] : [[0.115, 0.25, 0.145], [0.89, 0.23, 0.15], [0.20, 0.56, 0.18], [0.80, 0.53, 0.17], [0.355, 0.49, 0.11]];
      groups = P.length; var per = small ? 78 : 92, home = slope(groups * per, W, H * 0.33, 29); L = [];
      for (i = 0; i < groups; i++) {
        var bw = P[i][2] * W, pts = bubble(per, bw, Math.min(bw * 0.46, H * 0.15), i % 2, r);
        for (k = 0; k < per; k++) {
          var edge = small ? 0.09 : 0.32, side = r() < 0.5 ? r() * edge : 1 - r() * edge;
          L.push({ sx: side * W, sy: H * (0.10 + r() * 0.64), bx: P[i][0] * W + pts[k][0], by: P[i][1] * H + pts[k][1], g: i, h: home[i * per + k], hero: k % 3 === 0 ? 1 : 0,
            z: 0.5 + Math.pow(r(), 3) * 1.1, ph: r() * 7, dl: r(), warm: r() < 0.3 ? 1 : 0 });
        }
      }
    }
    function draw(now, still) {
      var max = H * 2, y = still ? max : clamp(window.scrollY - sec.offsetTop, 0, max);
      pos = still ? y : Math.abs(y - pos) < 0.4 ? y : pos + (y - pos) * 0.16;
      var v = pos / H, q = clamp((v - 0.3) / 1.6, 0, 1), i, small = phone();
      var out = seg(v, 0.08, 0.5), lift = still ? 0 : seg(q, 0.50, 0.92) * H * (small ? 0.17 : 0.20), near = still ? 1 : 1 + seg(q, 0.5, 0.92) * 0.22;
      if (!still) {
        copy.style.opacity = say.style.opacity = 1 - out; copy.style.transform = 'translateY(' + -pos * 0.55 + 'px)'; copy.style.visibility = out > 0.98 ? 'hidden' : '';
        hint.style.opacity = 1 - seg(v, 0.02, 0.2);
        caps.forEach(function (c, n) {
          var a = seg(q, WHEN[n][0], WHEN[n][0] + 0.05), b = seg(q, WHEN[n][1] - 0.04, WHEN[n][1]);
          c.style.opacity = a * (1 - b); c.style.transform = 'translateY(' + ((1 - a) * 22 - b * 14) + 'px)';
        });
        [1, 0.62, 0.4, 0.24].forEach(function (f, n) { hills[n].style.transform = 'translate3d(0,' + (-lift * f + (n ? (1 - v / 2) * n * 5 : 0)) + 'px,0)'; });
        // The night darkens as the conversations go out, and warms again around Maru.
        aura.style.opacity = 1 - seg(q, 0.30, 0.52) * 0.9 + seg(q, 0.62, 0.9) * 0.9;
        aura.style.transform = 'translateY(' + -lift * 0.8 + 'px)';
      }
      pet.style.opacity = low ? seg(v, 0.35, 0.6) : 1;
      pet.style.transform = 'translate3d(' + W / 2 + 'px,' + (peak - lift + 3) + 'px,0) scale(' + near + ')';
      Dog.mood('hero', q > 0.27 && q < 0.6 ? 'think' : q > 0.8 ? 'done' : 'idle');
      G.clearRect(0, 0, W, H); G.globalCompositeOperation = 'lighter';
      var talk = seg(q, 0, 0.13);
      for (i = 0; i < L.length; i++) {
        var l = L[i], off = seg(q, 0.285 + l.g * 0.17 / groups + l.dl * 0.02, 0.32 + l.g * 0.17 / groups + l.dl * 0.03);
        var a0 = 0.60 + l.dl * 0.13, f = clamp((q - a0) / 0.17, 0, 1), fe = ease(f);
        var tw = 0.78 + 0.22 * Math.sin(now / 900 + l.ph), g1 = ease(clamp((talk * 1.5 - l.dl * 0.5), 0, 1));
        var x = mix(l.sx + Math.sin(now / 5200 + l.ph) * 14, l.bx, g1), yy = mix(l.sy + Math.cos(now / 4300 + l.ph) * 12, l.by, g1);
        var hx = W / 2 + (l.h.x - W / 2) * mix(1, 1.04, near - 1), hy = peak - lift + l.h.y;
        if (fe > 0) { x = mix(x, hx, fe); yy = mix(yy, hy, fe) - Math.sin(fe * Math.PI) * H * 0.10; }
        var lit = mix(mix(l.hero ? 0.85 : 0, 0.92, g1), 0.07, off); lit = mix(lit, 1, clamp(f * 5, 0, 1));
        var size = mix(mix(22 * l.z, 17, g1), 9 + l.h.d * 24 * (0.7 + l.z * 0.4), fe);
        dot(G, l, x, yy, size * (small ? 0.85 : 1), lit * tw);
      }
      G.globalAlpha = 1; G.globalCompositeOperation = 'source-over';
    }
    return { sec: sec, build: build, draw: draw };
  })();

  /* ---------- scene 2: a day with Maru, played by the visitor ---------- */
  var Play = (function () {
    var box = $('.play'), view = $('.view'), log = $('.log'), clock = $('.clock'), sun = $('.sun'), moon = $('.moon'), spark = $('.spark'), pick = $('.pick');
    var dusk = $('.a-dusk'), night = $('.a-night'), dawn = $('.a-dawn'), st = $('#day-stars'), hill = $('#day-hill'), lay = $('#day-lights'), pet = $('#dog-day');
    var HOURS = [9 + 20 / 60, 18, 27.5, 32], PART = { ask: 1, set: 1, night: 2, kept: 2, dawn: 2, new: 3, look: 3, found: 3, call: 4, done: 4, end: 5 };
    var W = 0, H = 0, peak = 0, mid = 0, dogW = 300, G = null, L = [], v = 0, from = 0, state = '', how = '', beta = '', timers = [], byKey = false, since = 0;
    $('.a-day').style.opacity = 1;

    function wait(f, ms) { timers.push(setTimeout(f, calm ? 0 : ms)); }
    function has(e, a, x) { return e.getAttribute(a).split(' ').indexOf(x) >= 0; }
    function show(n) {
      state = n; box.className = 'play at-' + n + (v >= 200 || PART[n] > 2 ? ' tue' : '') + (n === 'dawn' || (n === 'kept' && calm) ? ' kept' : '');
      $$('[data-s]', box).forEach(function (e) { e.classList.toggle('now', has(e, 'data-s', n)); });
      choose();
      $('.prog-n').textContent = PART[n] + '/5'; $$('.prog i').forEach(function (e, i) { e.classList.toggle('on', i < PART[n]); });
      log.scrollTop = n === 'end' ? 0 : log.scrollHeight;
      Dog.mood('day', { ask: 'listen', look: 'think', found: 'done', call: 'listen', end: 'done' }[n] || 'idle');
      since = performance.now();
      // The pressed button is gone: keep the keyboard here, unless the visitor has moved on. The download is never focused for them.
      var at = document.activeElement, next = (n !== 'end' && $('.hand .now button')) || $('.hand');
      if (byKey && (at === document.body || box.contains(at))) next.focus({ preventScroll: true });
    }
    function choose() {
      $$('.play [data-if], .end [data-if]').forEach(function (e) { var k = e.getAttribute('data-if'); e.classList.toggle('yes', k === how || k === beta || (k === 'none' && state !== 'end')); });
      if (state !== 'end') $$('.end [data-if]').forEach(function (e) { e.classList.toggle('yes', e.getAttribute('data-if') === 'none'); });
    }
    // The decision leaves its bubble as a light, passes over sleeping Maru and lands as a line in the memory file.
    function fly() {
      var line = $('.file .add'), b = box.getBoundingClientRect(), p = pick.getBoundingClientRect(), q = line.getBoundingClientRect(), d = pet.getBoundingClientRect();
      function at(x, y, s, o) { return { transform: 'translate(' + (x - b.left) + 'px,' + (y - b.top) + 'px) scale(' + s + ')', opacity: o }; }
      if (!spark.animate) return box.classList.add('kept');
      spark.animate([at(p.left + 12, Math.max(p.top, log.getBoundingClientRect().top) + 14, 0.5, 0), at(p.left, p.top + 6, 1, 1), at(d.left + d.width * 0.62, d.top + d.height * 0.12, 1.5, 1), at(q.left + 14, q.top + q.height / 2, 0.8, 1), at(q.left + 14, q.top + q.height / 2, 0.3, 0)], { duration: 1700, easing: 'ease-in-out' });
      wait(function () { box.classList.add('kept'); }, 1350);
    }
    var go = {
      ask: function () { how = beta = ''; v = 0; show('ask'); },
      night: function () {
        show('night'); from = performance.now();
        wait(function () { show('kept'); if (!calm) fly(); }, 2100);
        wait(function () { v = 300; from = 0; show('dawn'); }, 5400);
      },
      new: function () { show('new'); },
      look: function () { show('look'); wait(function () { show('found'); }, 1100); wait(function () { show('call'); }, 3300); }
    };
    // Buttons share one place, so someone pressing fast must not press the download by accident.
    box.addEventListener('click', function (e) { if (state === 'end' && performance.now() - since < 1200) { e.preventDefault(); e.stopPropagation(); } }, true);
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      byKey = e.detail === 0; timers.forEach(clearTimeout); timers = [];
      if (b.hasAttribute('data-how')) { how = b.getAttribute('data-how'); show('set'); }
      else if (b.hasAttribute('data-beta')) { beta = b.getAttribute('data-beta'); show('done'); wait(function () { show('end'); }, 1300); }
      else if (go[b.getAttribute('data-go')]) go[b.getAttribute('data-go')]();
    });
    show('ask');

    function build() {
      W = view.clientWidth; H = view.clientHeight; var small = phone();
      dogW = small ? 140 : Math.min(300, W * 0.28); mid = small ? W * 0.68 : (W - $('.talk').offsetWidth - 24) / 2; peak = H * (small ? 0.88 : 0.80);
      stars(fit(st, W, H, 2), W, H, 90, 0.7);
      // The summit sits under Maru, so the hills are drawn around that point.
      var g = fit(hill, W, H, 2), w = 2 * Math.max(mid, W - mid), y = small ? peak * 1.06 : H; g.translate(mid - w / 2, 0);
      farHill(g, w, y, { base: 0.80, amp: 0.24, seed: 23.6, rough: 2.3, top: '#2A2058', low: '#3D2D78' }); farHill(g, w, y, { base: 0.88, amp: 0.18, seed: 5.2, rough: 3.1, top: '#1B1438', low: '#281D50' }); frontHill(g, w, H, peak);
      G = fit(lay, W, H, 2);
      pet.style.setProperty('--dog', dogW + 'px'); pet.style.left = mid - dogW / 2 + 'px'; pet.style.top = peak + 3 - dogW * 0.893 + 'px';
      var r = rng(3), home = slope(70, mid * 2, H - peak, 5);
      L = home.map(function (h, i) { return { h: h, a: r() * 6.3, rad: 0.6 + r() * 0.6, warm: i % 3 ? 0 : 1, to: home[i % 26], keep: i < 26, dl: r(), ph: r() * 7 }; });
    }
    function draw(now) {
      if (view.clientHeight !== H) build();
      if (from) { var x = now - from; v = x < 2000 ? 170 * ease(x / 2000) : x < 4000 ? mix(170, 215, (x - 2000) / 2000) : mix(215, 300, ease((x - 4000) / 1400)); }
      else if (calm && PART[state] > 1) v = 300;
      var k = Math.min(2, Math.floor(v / 100)), hr = mix(HOURS[k], HOURS[k + 1], v / 100 - k), m = Math.round(hr % 24 * 12) * 5 % 1440, tx = ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2);
      if (clock.textContent !== tx) clock.textContent = tx;
      box.classList.toggle('tue', hr >= 24);
      dusk.style.opacity = seg(v, 35, 100); night.style.opacity = seg(v, 100, 165); dawn.style.opacity = seg(v, 222, 292); st.style.opacity = seg(v, 105, 170) * (1 - seg(v, 225, 285));
      var small = phone(), a = v < 170 ? clamp(v / 118, 0, 1.3) : -clamp((300 - v) / 70, 0, 1.3), wide = small ? W : mid * 2;
      sun.style.transform = 'translate(' + wide * (a < 0 ? 0.13 : 0.86 + a * 0.05) + 'px,' + H * (a < 0 ? 0.52 - a * 0.42 : (small ? 0.24 : 0.20) + a * 0.62) + 'px)' + (small ? ' scale(.6)' : '');
      var b = clamp((v - 120) / 140, 0, 1); moon.style.opacity = seg(v, 118, 150) * (1 - seg(v, 235, 262));
      moon.style.transform = 'translate(' + wide * (0.70 + b * 0.20) + 'px,' + H * (0.30 - Math.sin(b * Math.PI) * 0.12) + 'px) rotate(-20deg)';
      if (from) Dog.mood('day', v > 138 && v < 262 ? 'nap' : 'idle');
      G.clearRect(0, 0, W, H); G.globalCompositeOperation = 'lighter';
      var tidy = seg(v, 140, 215), cy = peak - dogW * 0.45, R = dogW * 0.72;
      L.forEach(function (l, i) {
        // Talk: lights circle Maru. Session end: they settle on the slope. Overnight: doubles join the ones that stay.
        var f = ease(clamp(v / 100 * 1.6 - 0.25 - l.dl * 0.35, 0, 1)), an = l.a + (calm ? 0 : now / 9000);
        var x = mix(mid + Math.cos(an) * R * l.rad * 1.3, l.h.x, f), y = mix(cy + Math.sin(an) * R * l.rad * 0.62, peak + l.h.y, f), lit = 0.95, size = mix(17, 8 + l.h.d * 17, f);
        if (l.keep) size *= 1 + tidy * 0.45; else { x = mix(x, l.to.x, tidy); y = mix(y, peak + l.to.y, tidy); lit *= 1 - seg(v, 185, 222); }
        dot(G, l, x, y, size * (small ? 0.7 : 1), lit * (0.8 + 0.2 * Math.sin(now / 800 + l.ph)));
      });
      G.globalAlpha = 1; G.globalCompositeOperation = 'source-over';
    }
    return { sec: box, build: build, draw: draw };
  })();

  /* ---------- three sessions finish one after another, once ---------- */
  (function () {
    var rows = $$('.reps li'), kids = $$('.kid'), all = rows.concat($('.sum'));
    function fin(i) { all[i].classList.add('fin'); if (kids[i]) kids[i].classList.add('fin'); }
    if (calm || !window.IntersectionObserver) return all.forEach(function (e, i) { fin(i); });
    var io = new IntersectionObserver(function (e) { if (!e[0].isIntersecting) return; io.disconnect(); [900, 1900, 2700, 3300].forEach(function (ms, i) { setTimeout(function () { fin(i); }, ms); }); }, { threshold: 0.5 });
    io.observe($('.mac'));
  })();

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
  var scenes = [Story, Play, End], wide = 0, tall = 0;
  function build() { wide = root.clientWidth; tall = window.innerHeight; scenes.forEach(function (x) { if (x.build) x.build(); }); if (calm) Story.draw(0, true); }
  // A phone's address bar changes the height while scrolling: rebuild only when the width changes, or on a real resize.
  var later = 0;
  window.addEventListener('resize', function () { if (root.clientWidth === wide && (wide < 860 || window.innerHeight === tall)) return; clearTimeout(later); later = setTimeout(build, 120); });
  function inView(el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }
  function frame(now) {
    requestAnimationFrame(frame);
    scenes.forEach(function (x) { if (x.draw && inView(x.sec) && !(calm && x === Story)) x.draw(now); });
    Dog.draw(now);
  }
  build();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(build);
  requestAnimationFrame(frame);
})();
