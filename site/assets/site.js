/* Treadline project site: shared header, footer, docs sidebar, search, "On this page",
   code highlighting, copy buttons, and the small motions that go with them.
   No dependencies. Every link is relative, so the site works from any subpath.
   Each page sets <body data-root="../" data-page="tuning">. */
(function () {
  'use strict';

  var body = document.body;
  var root = body.getAttribute('data-root') || '';
  var page = body.getAttribute('data-page') || '';

  var GITHUB = 'https://github.com/Blu-Cru/Treadline';
  var TEAM = 'https://www.blucruftc.org';
  var VISUALIZER = '../visualizer/index.html'; // relative to site/

  var mq = function (q) { return !!(window.matchMedia && window.matchMedia(q).matches); };
  var REDUCED = mq('(prefers-reduced-motion: reduce)');
  var FINE = mq('(hover: hover) and (pointer: fine)');

  // [id, path relative to site/, label]
  var NAV = [
    ['home', 'index.html', 'Home'],
    ['getting-started', 'docs/getting-started.html', 'Get started'],
    ['tuning', 'docs/tuning.html', 'Tuning'],
    ['paths', 'docs/paths.html', 'Paths'],
    ['how-it-works', 'docs/how-it-works.html', 'How it works'],
    ['api', 'docs/api.html', 'API'],
    ['contributors', 'docs/contributors.html', 'Contributors']
  ];

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function link(path) { return root + path; }
  /** The id a heading without one gets, so search results can link straight to it. */
  function slug(text) { return 'h-' + text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  Array.prototype.forEach.call(document.querySelectorAll('.doc-main h3:not([id])'), function (h) {
    if (!h.closest('.parts')) h.id = slug(h.textContent);
  });

  var SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>';

  /* ---------- header ---------- */
  var header = document.getElementById('site-header');
  if (header) {
    header.className = 'site-header';
    header.innerHTML =
      '<div class="bar">' +
      '<a class="brand" href="' + link('index.html') + '">' +
      '<img src="' + TEAM + '/duckylogo.png" alt="" width="34" height="30">Treadline Docs</a>' +
      '<div class="bar-links">' +
      '<div class="search" role="search">' +
      '<button class="search-btn" type="button" aria-label="Search the docs (/)" aria-expanded="false" aria-controls="search-results">' + SEARCH_ICON + '</button>' +
      '<input class="search-input" type="search" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" spellcheck="false" tabindex="-1">' +
      '<kbd class="search-key" aria-hidden="true">/</kbd>' +
      '<div class="search-results" id="search-results" role="listbox" aria-label="Search results" hidden></div>' +
      '</div>' +
      '<a class="bar-btn primary magnetic" href="' + link(VISUALIZER) + '"><span class="mag-label">Visualizer</span></a>' +
      '<a class="bar-btn" href="' + GITHUB + '" rel="noopener">GitHub</a>' +
      '<a class="bar-btn" href="' + TEAM + '" rel="noopener">Blu Cru</a>' +
      '<button class="bar-btn nav-toggle" type="button" aria-expanded="false" aria-controls="doc-side">Menu</button>' +
      '</div></div>';
  }

  /* ---------- footer: one quiet line ---------- */
  var footer = document.getElementById('site-footer');
  if (footer) {
    footer.className = 'site-footer';
    footer.innerHTML = '<p>Treadline is made by <a href="' + TEAM + '" rel="noopener">FTC team #6417 Blu Cru</a> and released under the MIT license.</p>';
  }

  /**
   * A marker that glides between items of a list: the edge in front moves first and the one
   * behind catches up. `box` is positioned; the marker is placed over `el` (top and bottom only,
   * or every side with `all`).
   */
  function glider(box, cls, all) {
    var m = document.createElement('span');
    m.className = cls;
    m.setAttribute('aria-hidden', 'true');
    box.appendChild(m);
    var at = null;
    return {
      el: m,
      to: function (el, jump) {
        if (!el) return;
        var b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
        var top = r.top - b.top - box.clientTop, bottom = box.clientHeight - top - r.height;
        var instant = REDUCED || jump || at === null;
        var dir = instant ? 0 : top > at ? 1 : top < at ? -1 : 0;
        m.style.setProperty('--lag-top', dir > 0 ? '90ms' : '0ms');    // going down, the bottom edge leads
        m.style.setProperty('--lag-bottom', dir < 0 ? '90ms' : '0ms'); // going up, the top edge leads
        if (instant) m.classList.add('jump');
        m.style.top = top + 'px';
        m.style.bottom = bottom + 'px';
        if (all) { m.style.left = (r.left - b.left - box.clientLeft) + 'px'; m.style.width = r.width + 'px'; }
        if (instant) { void m.offsetWidth; m.classList.remove('jump'); }
        at = top;
      },
      hide: function () { m.classList.remove('show'); },
      show: function () { m.classList.add('show'); }
    };
  }

  /* ---------- sidebar: every page, in groups ---------- */
  // [group label or '', [[id, path relative to site/ or full URL, label], ...]]
  var GROUPS = [
    ['', [['home', 'index.html', 'Welcome'], ['getting-started', 'docs/getting-started.html', 'Get started']]],
    ['Guides', [['tuning', 'docs/tuning.html', 'Tuning'], ['paths', 'docs/paths.html', 'Paths']]],
    ['Learn', [['how-it-works', 'docs/how-it-works.html', 'How it works']]],
    ['Reference', [['api', 'docs/api.html', 'API reference']]],
    ['Project', [['contributors', 'docs/contributors.html', 'Contributors']]],
    ['Tools', [['', VISUALIZER, 'Visualizer'], ['', GITHUB, 'Source on GitHub']]]
  ];
  var side = document.getElementById('doc-side');
  if (side) {
    side.innerHTML = '<div class="side-panel">' + GROUPS.map(function (g) {
      return (g[0] ? '<h2>' + g[0] + '</h2>' : '') + '<ul>' + g[1].map(function (n) {
        var ext = /^https?:/.test(n[1]);
        return '<li><a href="' + (ext ? n[1] : link(n[1])) + '"' + (ext ? ' rel="noopener"' : '') +
          (n[0] && n[0] === page ? ' aria-current="page"' : '') + '>' + n[2] + (n[0] ? '' : '<span class="out" aria-hidden="true">↗</span>') + '</a></li>';
      }).join('') + '</ul>';
    }).join('') + '</div>';

    // A soft pill follows the pointer down the list.
    var panel = side.querySelector('.side-panel');
    if (FINE) {
      panel.classList.add('glide');
      var pill = glider(panel, 'side-pill', true);
      panel.addEventListener('pointerover', function (e) {
        var a = e.target.closest && e.target.closest('a');
        if (!a || !panel.contains(a)) return;
        var hidden = !pill.el.classList.contains('show');
        pill.to(a, hidden);
        pill.show();
      });
      panel.addEventListener('pointerleave', pill.hide);
    }

    // On a phone the page list opens under the bar, growing out of the Menu button.
    var toggle = header && header.querySelector('.nav-toggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var open = !side.classList.contains('open');
        if (open) {
          side.classList.add('open');
          var r = toggle.getBoundingClientRect(), s = side.getBoundingClientRect();
          side.style.transformOrigin = Math.round(r.left + r.width / 2 - s.left) + 'px 0';
        } else side.classList.remove('open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
  }

  /* ---------- "On this page", from the h2s, on the right ---------- */
  var doc = document.querySelector('.doc');
  var heads = document.querySelectorAll('.doc-main h2[id]');
  if (doc && heads.length) {
    var toc = document.createElement('aside');
    toc.className = 'doc-toc';
    toc.setAttribute('aria-label', 'On this page');
    var t = '<h2>On this page</h2><ul>';
    Array.prototype.forEach.call(heads, function (h) {
      t += '<li><a href="#' + h.id + '">' + esc(h.textContent) + '</a></li>';
    });
    toc.innerHTML = t + '</ul>';
    doc.appendChild(toc);
    // mark the section being read; a gold bar glides to it
    var links = toc.querySelectorAll('a');
    var bar = glider(toc.querySelector('ul'), 'toc-bar');
    var shown = -1;
    var mark = function (jump) {
      var current = 0;
      for (var i = 0; i < heads.length; i++) {
        if (heads[i].getBoundingClientRect().top < 120) current = i;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = heads.length - 1;
      for (var j = 0; j < links.length; j++) links[j].classList.toggle('on', j === current);
      if (current !== shown || jump === true) { bar.to(links[current], jump === true); shown = current; }
    };
    window.addEventListener('scroll', function () { mark(false); }, { passive: true });
    window.addEventListener('resize', function () { mark(true); });
    // Web fonts arriving can rewrap the list; put the bar back on its line when they do.
    if ('ResizeObserver' in window) new ResizeObserver(function () { mark(true); }).observe(toc.querySelector('ul'));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { mark(true); });
    mark(true);
    bar.show();
  }

  /* ---------- search: the icon unrolls into a field ---------- */
  var search = header && header.querySelector('.search');
  if (search) setupSearch(search);

  function setupSearch(box) {
    var btn = box.querySelector('.search-btn'), input = box.querySelector('.search-input'), list = box.querySelector('.search-results');
    var index = null, loading = null, failed = false, hits = [], active = -1;
    // Every page of the docs, in sidebar order.
    var pages = [];
    GROUPS.forEach(function (g) { g[1].forEach(function (n) { if (n[0]) pages.push(n); }); });

    function isOpen() { return box.classList.contains('open'); }
    function open() {
      if (isOpen()) { input.focus(); return; }
      box.classList.add('open');
      body.classList.add('searching');
      btn.setAttribute('aria-expanded', 'true');
      input.tabIndex = 0;
      input.focus({ preventScroll: true });
      load();
    }
    function close(keepFocus) {
      if (!isOpen()) return;
      box.classList.remove('open');
      body.classList.remove('searching');
      btn.setAttribute('aria-expanded', 'false');
      input.tabIndex = -1;
      input.value = '';
      draw();
      if (keepFocus) btn.focus({ preventScroll: true }); else input.blur();
    }

    function load() {
      if (loading) return loading;
      loading = Promise.all(pages.map(function (p) {
        return fetch(link(p[1])).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.text();
        }).then(function (html) { return sections(html, p); });
      })).then(function (all) {
        index = [].concat.apply([], all);
        draw();
      }, function () {
        failed = true;
        index = [];
        draw();
      });
      return loading;
    }

    // One entry per heading: the page, the heading, a link to it and the words under it.
    function sections(html, p) {
      var d = new DOMParser().parseFromString(html, 'text/html');
      var main = d.querySelector('.doc-main');
      if (!main) return [];
      var out = [];
      var cur = { page: p[2], title: p[2], href: p[1], text: '', level: 1 };
      var lastId = '';
      var blocks = main.querySelectorAll('h1, h2, h3, p, li, td, th, pre, figcaption, .math');
      Array.prototype.forEach.call(blocks, function (el) {
        var tag = el.tagName;
        if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
          if (cur.text || cur.level === 1) out.push(cur);
          if (tag === 'H2' && el.id) lastId = el.id;
          var inCard = el.closest('.parts');
          var id = tag === 'H1' ? '' : (el.id || (tag === 'H3' && !inCard ? slug(el.textContent) : lastId));
          cur = { page: p[2], title: tag === 'H1' ? p[2] : el.textContent.trim(), href: p[1] + (id ? '#' + id : ''), text: '', level: tag === 'H1' ? 1 : tag === 'H2' ? 2 : 3 };
          return;
        }
        if (el.parentElement.closest('p, li, td, th, pre, figcaption, .math')) return; // counted with its parent
        cur.text += ' ' + el.textContent.replace(/\s+/g, ' ').trim();
      });
      out.push(cur);
      return out;
    }

    function count(hay, w) { var n = 0, i = hay.indexOf(w); while (i >= 0 && n < 9) { n++; i = hay.indexOf(w, i + w.length); } return n; }
    function find(q) {
      var words = q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length || !index) return [];
      var res = [];
      index.forEach(function (s) {
        var title = s.title.toLowerCase(), text = s.text.toLowerCase(), pg = s.page.toLowerCase();
        var score = 0;
        for (var i = 0; i < words.length; i++) {
          var w = words[i], inT = title.indexOf(w), inX = text.indexOf(w), inP = pg.indexOf(w);
          if (inT < 0 && inX < 0 && inP < 0) return; // every word has to be there
          if (inT >= 0) score += (inT === 0 || /[^a-z0-9]/.test(title.charAt(inT - 1))) ? 12 : 6;
          if (inP >= 0) score += 2;
          if (inX >= 0) score += 1 + Math.min(4, count(text, w));
        }
        // the words together, as typed, count for more than the words apart
        var phrase = words.join(' ');
        if (words.length > 1) score += (title.indexOf(phrase) >= 0 ? 15 : 0) + (text.indexOf(phrase) >= 0 ? 8 : 0);
        res.push({ s: s, score: score - s.level * 0.25, words: words });
      });
      res.sort(function (a, b) { return b.score - a.score; });
      return res.slice(0, 8);
    }
    function snippet(text, words) {
      var low = text.toLowerCase(), at = low.indexOf(words.join(' '));
      if (at < 0) words.forEach(function (w) { var i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; });
      text = text.trim();
      if (at < 0) at = 0;
      var a = Math.max(0, at - 48), b = Math.min(text.length, at + 120);
      var cut = (a > 0 ? '…' : '') + text.slice(a, b).trim() + (b < text.length ? '…' : '');
      var re = new RegExp('(' + words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
      return esc(cut).replace(re, '<mark>$1</mark>');
    }

    function draw() {
      var q = input.value.trim();
      if (!q || !isOpen()) { list.hidden = true; list.innerHTML = ''; hits = []; active = -1; return; }
      var html;
      if (!index) html = '<p class="sr-note">Reading the pages…</p>';
      else if (failed) html = '<p class="sr-note">Search reads the pages over the web, so it works on the published site, not on files opened from disk.</p>';
      else {
        hits = find(q);
        active = hits.length ? 0 : -1;
        html = hits.length ? hits.map(function (hit, i) {
          var s = hit.s;
          return '<a class="sr" role="option" id="sr-' + i + '" href="' + link(s.href) + '"' + (i === 0 ? ' aria-selected="true"' : '') + '>' +
            '<span class="sr-where">' + esc(s.page) + (s.title !== s.page ? '<span class="sr-sep" aria-hidden="true">›</span>' + esc(s.title) : '') + '</span>' +
            (s.text ? '<span class="sr-text">' + snippet(s.text, hit.words) + '</span>' : '') + '</a>';
        }).join('') : '<p class="sr-note">Nothing matches “' + esc(q) + '”.</p>';
      }
      var wasHidden = list.hidden;
      list.innerHTML = html;
      list.hidden = false;
      if (wasHidden) {
        // grow out of the search field
        var r = box.getBoundingClientRect(), l = list.getBoundingClientRect();
        list.style.transformOrigin = Math.round(r.left + r.width / 2 - l.left) + 'px 0';
        list.classList.remove('pop'); void list.offsetWidth; list.classList.add('pop');
      }
      input.setAttribute('aria-activedescendant', active >= 0 ? 'sr-' + active : '');
    }
    function move(d) {
      if (!hits.length) return;
      var items = list.querySelectorAll('.sr');
      if (active >= 0) items[active].removeAttribute('aria-selected');
      active = (active + d + hits.length) % hits.length;
      items[active].setAttribute('aria-selected', 'true');
      items[active].scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', 'sr-' + active);
    }

    btn.addEventListener('click', function () { if (isOpen()) close(true); else open(); });
    input.addEventListener('input', function () { box.classList.toggle('typed', !!input.value); if (index) draw(); else { draw(); load().then(draw); } });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        var item = list.querySelectorAll('.sr')[Math.max(0, active)];
        if (item) { e.preventDefault(); location.href = item.href; close(); }
      }
    });
    list.addEventListener('click', function (e) { if (e.target.closest('.sr')) setTimeout(function () { close(); }, 0); });
    document.addEventListener('pointerdown', function (e) { if (isOpen() && !box.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) {
      var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) || ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K'))) {
        e.preventDefault();
        open();
      }
    });
  }

  /* ---------- buttons that lean toward the pointer; the label leans further ---------- */
  if (FINE && !REDUCED) {
    Array.prototype.forEach.call(document.querySelectorAll('.magnetic'), function (el) {
      var label = el.querySelector('.mag-label');
      var reach = 40, pull = 0.28, max = 7, x = 0, y = 0, frame = 0, last = null;
      var clamp = function (v) { return Math.max(-max, Math.min(max, v)); };
      var apply = function () {
        frame = 0;
        if (!last) return;
        var r = el.getBoundingClientRect();
        // measure from where the button sits at rest
        var cx = r.left - x + r.width / 2, cy = r.top - y + r.height / 2;
        var dx = last.clientX - cx, dy = last.clientY - cy;
        var outX = Math.max(0, Math.abs(dx) - r.width / 2), outY = Math.max(0, Math.abs(dy) - r.height / 2);
        var near = Math.hypot(outX, outY) <= reach;
        x = near ? clamp(dx * pull) : 0; y = near ? clamp(dy * pull) : 0;
        el.style.transform = x || y ? 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)' : '';
        if (label) label.style.transform = x || y ? 'translate(' + (x * 0.6).toFixed(1) + 'px,' + (y * 0.6).toFixed(1) + 'px)' : '';
        el.classList.toggle('pulled', near);
      };
      document.addEventListener('pointermove', function (e) { last = e; if (!frame) frame = requestAnimationFrame(apply); }, { passive: true });
      document.addEventListener('pointerleave', function () { last = { clientX: -1e4, clientY: -1e4 }; apply(); });
    });
  }

  /* ---------- video: a shimmer stands in, then the same shimmer uncovers the player ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.video'), function (v) {
    var f = v.querySelector('iframe');
    if (!f || REDUCED) return;
    v.classList.add('loading');
    var done = false, timer = 0;
    var reveal = function () {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.classList.add('revealing');
      setTimeout(function () { v.classList.remove('loading', 'revealing'); }, 1000);
    };
    f.addEventListener('load', reveal);
    // If the player never says it loaded, uncover it a few seconds after it comes into view.
    var later = function () { if (!timer) timer = setTimeout(reveal, 4000); };
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { later(); io.disconnect(); } });
      io.observe(v);
    } else later();
  });

  /* ---------- diagram switches: the knob squashes once someone flips it ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.demo-controls input[type="checkbox"]'), function (el) {
    el.setAttribute('role', 'switch');
    el.addEventListener('change', function () { el.classList.add('sw-live'); });
  });

  /* ---------- front page: the robot drives the path once; still when motion is reduced ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('svg.hero-path'), function (svg) {
    if (REDUCED && svg.pauseAnimations) { svg.pauseAnimations(); svg.setCurrentTime(60); }
  });

  /* ---------- syntax highlighting (small and hand-rolled) ---------- */
  var JAVA_KW = 'abstract|boolean|break|case|catch|class|continue|default|do|double|else|enum|extends|final|finally|float|for|if|implements|import|instanceof|int|interface|long|new|null|package|private|protected|public|return|static|super|switch|this|throw|throws|true|false|try|void|while|def|dependencies|repositories|implementation|maven|url';
  var JAVA_RE = new RegExp(
    '(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)' +            // 1 comment
    '|("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')' + // 2 string
    '|(@[A-Za-z_]\\w*)' +                                 // 3 annotation
    '|\\b(\\d+(?:\\.\\d+)?[fFdDL]?)\\b' +                 // 4 number
    '|\\b(' + JAVA_KW + ')\\b' +                          // 5 keyword
    '|\\b([A-Z]\\w*)\\b' +                                // 6 type
    '|\\b([a-z_]\\w*)(?=\\s*\\()', 'g');                  // 7 call
  var JAVA_CLS = [null, 'c', 's', 'a', 'n', 'k', 't', 'f'];

  var JSON_RE = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b/g;

  function highlight(src, lang) {
    var out = '', last = 0, m;
    if (lang === 'json') {
      JSON_RE.lastIndex = 0;
      while ((m = JSON_RE.exec(src))) {
        out += esc(src.slice(last, m.index));
        if (m[1]) out += '<span class="tok-' + (m[2] ? 'p' : 's') + '">' + esc(m[1]) + '</span>' + (m[2] || '');
        else if (m[3]) out += '<span class="tok-n">' + esc(m[3]) + '</span>';
        else out += '<span class="tok-k">' + esc(m[4]) + '</span>';
        last = JSON_RE.lastIndex;
      }
      return out + esc(src.slice(last));
    }
    if (lang === 'java' || lang === 'gradle') {
      JAVA_RE.lastIndex = 0;
      while ((m = JAVA_RE.exec(src))) {
        out += esc(src.slice(last, m.index));
        for (var i = 1; i <= 7; i++) {
          if (m[i] !== undefined) { out += '<span class="tok-' + JAVA_CLS[i] + '">' + esc(m[i]) + '</span>'; break; }
        }
        last = JAVA_RE.lastIndex;
      }
      return out + esc(src.slice(last));
    }
    return esc(src);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { if (document.execCommand('copy')) done(); } catch (e) { /* nothing else to try */ }
    document.body.removeChild(ta);
  }

  var LABELS = { java: 'Java', json: 'JSON', gradle: 'Gradle', text: 'Text', csv: 'CSV', jsx: 'JSX', sh: 'Shell' };
  Array.prototype.forEach.call(document.querySelectorAll('pre[data-lang]'), function (pre) {
    var lang = pre.getAttribute('data-lang');
    var code = pre.querySelector('code') || pre;
    var src = code.textContent.replace(/^\n/, '').replace(/\s+$/, '');
    code.innerHTML = highlight(src, lang);

    var box = document.createElement('div');
    box.className = 'codeblock';
    var head = document.createElement('div');
    head.className = 'codeblock-head';
    var name = document.createElement('span');
    name.textContent = pre.getAttribute('data-title') || LABELS[lang] || lang;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-btn';
    btn.setAttribute('aria-label', 'Copy code to clipboard');
    btn.innerHTML = '<span class="copy-label">Copy</span>';
    var label = btn.firstChild;
    btn.addEventListener('click', function () {
      copyText(src, function () {
        // the button fills like a bar, says so, then drains back
        btn.classList.add('done');
        label.textContent = 'Copied';
        setTimeout(function () { btn.classList.remove('done'); label.textContent = 'Copy'; }, 1600);
      });
    });
    head.appendChild(name);
    head.appendChild(btn);
    pre.parentNode.insertBefore(box, pre);
    box.appendChild(head);
    box.appendChild(pre);
    pre.setAttribute('tabindex', '0');
  });
})();
