(function () {
  var COPY = window.MARU_COPY, LINKS = window.MARU_LINKS || {};
  var root = document.documentElement;
  var KEY = 'maru-lang';
  var lang = 'en';

  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function store(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function t(k) { var d = COPY[lang]; return (d && d[k] != null) ? d[k] : (COPY.en[k] || ''); }

  var s = stored();
  if (s === 'en' || s === 'ko') lang = s;
  else if (/^ko/i.test(navigator.language || '')) lang = 'ko';

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function applyLinks() {
    document.querySelectorAll('[data-link]').forEach(function (a) {
      var url = LINKS[a.getAttribute('data-link')];
      var label = a.getAttribute('data-label');
      if (url) {
        a.setAttribute('href', url);
        a.classList.remove('is-disabled');
        a.removeAttribute('aria-disabled');
        a.removeAttribute('aria-label');
        a.textContent = label;
      } else {
        a.removeAttribute('href');
        a.classList.add('is-disabled');
        a.setAttribute('aria-disabled', 'true');
        var soon = t(a.getAttribute('data-i18n') + '.soon') || (label + ' · ' + t('soon'));
        a.removeAttribute('aria-label');
        a.textContent = soon;
      }
    });
  }

  // 버전 표시: copy.js 의 다운로드 파일 이름(Maru-<버전>-arm64.dmg)에서 읽는다. 릴리스 때 그 이름만 바꾸면 따라 바뀐다
  function applyVersion() {
    var m = /Maru-(\d+\.\d+\.\d+)-/.exec(LINKS.download || '');
    document.querySelectorAll('[data-version]').forEach(function (el) {
      if (m) { el.textContent = 'v' + m[1]; el.hidden = false; } else { el.hidden = true; }
    });
  }
  applyVersion();

  function apply() {
    root.setAttribute('lang', lang);
    document.title = t('meta.title');
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', t('meta.description'));
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var i = pair.indexOf(':');
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      });
    });
    document.querySelectorAll('[data-link]').forEach(function (a) {
      var key = a.getAttribute('data-i18n');
      a.setAttribute('data-label', t(key));
    });
    applyLinks();
    document.querySelectorAll('.lang button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-lang') === lang ? 'true' : 'false');
    });
  }

  // Links: data-i18n would overwrite the label; applyLinks runs after and sets final text.
  document.querySelectorAll('.lang button').forEach(function (b) {
    b.addEventListener('click', function () {
      lang = b.getAttribute('data-lang');
      store(lang);
      apply();
    });
  });

  // Install blocks: copy the command. Clipboard API first, a hidden textarea as fallback.
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-100px;opacity:0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      ok ? resolve() : reject();
    });
  }
  document.querySelectorAll('.copy-btn').forEach(function (b) {
    var box = b.parentNode, code = box.querySelector('.cmd-text'), live = box.querySelector('[aria-live]'), timer = null;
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

  apply();

  // Maru in the hero: strolls on two legs along the top of the window, looks at the pointer, does a small act now and then, and hops when clicked.
  (function () {
    var box = document.querySelector('.maru3d'), B = window.MaruBody;
    if (!box || !B || reduced || !('IntersectionObserver' in window)) return;
    var cv = box.querySelector('canvas'), still = box.querySelector('img'), floor = box.parentNode.querySelector('.mock');
    var px = Math.min(640, Math.round(box.clientWidth * (window.devicePixelRatio || 1)));
    var aim = { x: 0, y: 0 }, eye = { x: 0, y: 0 }, up = 0, x = 0, to = 0, side = 1, walking = false, wait = 1500, actIn = 700, acts = ['wink', 'tilt', 'look', 'nod', 'lean'], i = 0;
    var step = B.MaruRig.prototype.step;
    B.MaruRig.prototype.step = function (s) { // the head follows the pointer while Maru stands
      var p = step.apply(this, arguments), on = s === 'idle' && !this.act;
      eye.x += ((on ? aim.x : 0) - eye.x) * 0.2; eye.y += ((on ? aim.y : 0) - eye.y) * 0.2;
      p.hr[0] -= eye.y * 0.2; p.hr[1] += eye.x * 0.45; p.look[0] += eye.x; p.look[1] += eye.y;
      up = p.hop; p.hop = 0; // jumps move the whole box, so the ears are not cut off by the canvas edge
      return p;
    };
    function tick(dt) {
      var size = box.clientWidth;
      if (walking) {
        var d = to - x, go = size * 0.33 * dt / 1000; // matches the stride, so the feet do not slide
        if (Math.abs(d) <= go) { x = to; walking = false; wait = 5000 + Math.random() * 3000; actIn = 900; dog.pose('idle'); } else { x += d > 0 ? go : -go; dog.pose('walk', d > 0 ? 1 : -1); }
        return;
      }
      wait -= dt; actIn -= dt;
      if (actIn <= 0 && wait > 2400) { dog.play(acts[i++ % acts.length]); actIn = Infinity; }
      if (wait <= 0) { to = side * Math.max(0, (floor.clientWidth - size * 0.6) / 2); side = -side; walking = Math.abs(to - x) > 1; if (!walking) wait = 5000; }
    }
    // The still picture stays until the first drawn frame, and comes back when motion is turned off.
    function scene(c, body, calm) {
      body(0, 0, px); cv.style.visibility = calm ? 'hidden' : ''; still.style.visibility = calm ? '' : 'hidden';
      box.style.transform = calm ? '' : 'translate(' + x.toFixed(1) + 'px,' + (-up * box.clientWidth).toFixed(1) + 'px)';
    }
    cv.width = cv.height = px; cv.style.visibility = 'hidden'; cv.hidden = false;
    var dog = B.put(cv, { px: px, max: px, far: true, tick: tick, scene: scene });
    window.addEventListener('pointermove', function (e) {
      var r = box.getBoundingClientRect(), lim = function (n) { return Math.max(-1, Math.min(1, n)); };
      aim = { x: lim((e.clientX - r.left - r.width / 2) / 420), y: lim((r.top + r.height * 0.4 - e.clientY) / 420) };
    }, { passive: true });
    box.addEventListener('click', function () { if (walking) { walking = false; dog.set('idle'); } wait = 5000; actIn = Infinity; dog.play(i++ % 2 ? 'spin' : 'hop'); });
  })();

  // Scroll reveal.
  var els = document.querySelectorAll('.reveal');
  if (reduced || !('IntersectionObserver' in window)) {
    els.forEach(function (e) { e.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (e) { io.observe(e); });
  }
})();
