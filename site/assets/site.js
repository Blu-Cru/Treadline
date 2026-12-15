/* Blu Pathing project site: shared header, footer, docs sidebar, "On this page", prev/next,
   code highlighting and copy buttons.
   No dependencies. Every link is relative, so the site works from any subpath.
   Each page sets <body data-root="../" data-page="tuning">. */
(function () {
  'use strict';

  var body = document.body;
  var root = body.getAttribute('data-root') || '';
  var page = body.getAttribute('data-page') || '';

  var GITHUB = 'https://github.com/Blu-Cru/BluPathing';
  var TEAM = 'https://www.blucruftc.org';
  var VISUALIZER = '../visualizer/index.html'; // relative to site/

  // [id, path relative to site/, label, sidebar group]
  var NAV = [
    ['home', 'index.html', 'Overview', 'Introduction'],
    ['getting-started', 'docs/getting-started.html', 'Getting started', 'Introduction'],
    ['tuning', 'docs/tuning.html', 'Tuning', 'Guides'],
    ['paths', 'docs/paths.html', 'Paths', 'Guides'],
    ['how-it-works', 'docs/how-it-works.html', 'How it works', 'Guides'],
    ['api', 'docs/api.html', 'API reference', 'Reference'],
    ['contributors', 'docs/contributors.html', 'Contributors', 'Project']
  ];

  // small line icons, drawn on a 24 unit grid like the visualizer's
  var ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    toc: '<path d="M4 6h16M4 12h10M4 18h13"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    github: '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
    path: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h4a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4"/>',
    team: '<path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/>'
  };
  function icon(name) {
    return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function link(path) { return root + path; }

  /* ---------- header ---------- */
  var side = document.getElementById('doc-side');
  var header = document.getElementById('site-header');
  if (header) {
    header.className = 'site-header';
    header.innerHTML =
      '<div class="wrap">' +
      (side ? '<button class="menu-btn" type="button" aria-expanded="false" aria-controls="doc-side" aria-label="Open the page list">' + icon('menu') + '</button>' : '') +
      '<a class="brand" href="' + link('index.html') + '">' +
      '<img src="' + TEAM + '/duckylogo.png" alt="" width="32" height="28">Blu Pathing<span class="brand-team">by Blu Cru</span></a>' +
      '<nav class="head-links" aria-label="Links">' +
      '<a class="hide-sm" href="' + link('docs/getting-started.html') + '">Docs</a>' +
      '<a href="' + GITHUB + '" rel="noopener">GitHub</a>' +
      '<a class="nav-tool" href="' + link(VISUALIZER) + '">Visualizer</a>' +
      '</nav></div>';
  }

  /* ---------- footer ---------- */
  var footer = document.getElementById('site-footer');
  if (footer) {
    footer.className = 'site-footer';
    footer.innerHTML =
      '<div class="wrap">' +
      '<p>Blu Pathing is an open-source pure pursuit path follower for tank drives in FTC, made by ' +
      '<a href="' + TEAM + '" rel="noopener">FTC team #6417 Blu Cru</a>. MIT license.</p>' +
      '<ul>' +
      '<li><a href="' + link(VISUALIZER) + '">Visualizer</a></li>' +
      '<li><a href="' + GITHUB + '" rel="noopener">GitHub</a></li>' +
      '<li><a href="' + TEAM + '" rel="noopener">blucruftc.org</a></li>' +
      '<li><a href="https://wiki.purduesigbots.com/software/control-algorithms/basic-pure-pursuit" rel="noopener">Purdue SIGBots guide</a></li>' +
      '</ul></div>';
  }

  /* ---------- sidebar: the page list, in groups ---------- */
  if (side) {
    var groups = [], byName = {};
    NAV.forEach(function (n) {
      if (!byName[n[3]]) { byName[n[3]] = []; groups.push(n[3]); }
      byName[n[3]].push(n);
    });
    side.innerHTML = '<div class="side-panel">' + groups.map(function (g) {
      return '<div class="side-group"><h2>' + esc(g) + '</h2><ul>' + byName[g].map(function (n) {
        return '<li><a href="' + link(n[1]) + '"' + (n[0] === page ? ' aria-current="page"' : '') + '>' + n[2] + '</a></li>';
      }).join('') + '</ul></div>';
    }).join('') +
      '<div class="side-extra">' +
      '<a href="' + link(VISUALIZER) + '">' + icon('path') + 'Visualizer</a>' +
      '<a href="' + GITHUB + '" rel="noopener">' + icon('github') + 'Source on GitHub</a>' +
      '<a href="' + TEAM + '" rel="noopener">' + icon('team') + 'Blu Cru</a>' +
      '</div></div>';

    // on small screens the sidebar is a drawer opened from the header
    var menuBtn = header && header.querySelector('.menu-btn');
    if (menuBtn) {
      var scrim = null;
      var setOpen = function (open) {
        side.classList.toggle('open', open);
        menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        menuBtn.setAttribute('aria-label', open ? 'Close the page list' : 'Open the page list');
        menuBtn.innerHTML = icon(open ? 'close' : 'menu');
        if (open && !scrim) {
          scrim = document.createElement('div');
          scrim.className = 'scrim';
          scrim.addEventListener('click', function () { setOpen(false); });
          document.body.appendChild(scrim);
        } else if (!open && scrim) {
          scrim.remove();
          scrim = null;
        }
      };
      menuBtn.addEventListener('click', function () { setOpen(!side.classList.contains('open')); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
    }
  }

  /* ---------- headings: ids, hover anchors, and "On this page" ---------- */
  var main = document.querySelector('.doc-main');
  var layout = document.querySelector('.doc');
  if (main && layout) {
    var used = {};
    var heads = Array.prototype.filter.call(main.querySelectorAll('h2, h3'), function (h) {
      return !h.closest('.cards, .demo, .note');
    });
    heads.forEach(function (h) {
      if (!h.id) {
        var base = h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
        var id = base, k = 2;
        while (used[id] || document.getElementById(id)) id = base + '-' + k++;
        h.id = id;
      }
      used[h.id] = true;
      var a = document.createElement('a');
      a.className = 'anchor';
      a.href = '#' + h.id;
      a.setAttribute('aria-label', 'Link to this section');
      a.textContent = '#';
      h.insertBefore(a, h.firstChild);
    });

    if (heads.length > 1) {
      var toc = document.createElement('aside');
      toc.className = 'doc-toc';
      toc.setAttribute('aria-label', 'On this page');
      toc.innerHTML = '<h2>' + icon('toc') + 'On this page</h2><ul>' + heads.map(function (h) {
        var text = h.textContent.replace(/^#/, '');
        return '<li><a href="#' + h.id + '"' + (h.tagName === 'H3' ? ' class="sub"' : '') + '>' + esc(text) + '</a></li>';
      }).join('') + '</ul>';
      layout.appendChild(toc);

      // highlight the section being read
      var tocLinks = toc.querySelectorAll('a');
      var current = -1;
      var spy = function () {
        var y = window.scrollY + 110, idx = 0;
        for (var i = 0; i < heads.length; i++) {
          if (heads[i].getBoundingClientRect().top + window.scrollY <= y) idx = i;
        }
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) idx = heads.length - 1;
        if (idx !== current) {
          if (current >= 0) tocLinks[current].classList.remove('active');
          tocLinks[idx].classList.add('active');
          current = idx;
        }
      };
      window.addEventListener('scroll', spy, { passive: true });
      window.addEventListener('resize', spy);
      spy();
    } else {
      layout.classList.add('no-toc');
    }
  }

  /* ---------- previous / next ---------- */
  var nextBox = document.querySelector('.doc-next');
  var at = -1;
  NAV.forEach(function (n, i) { if (n[0] === page) at = i; });
  if (nextBox && at >= 0) {
    var prev = NAV[at - 1], next = NAV[at + 1];
    nextBox.innerHTML =
      (prev ? '<a class="page-card prev" href="' + link(prev[1]) + '">' + icon('left') +
        '<span class="pc-text"><small>Previous</small><span>' + prev[2] + '</span></span></a>' : '') +
      (next ? '<a class="page-card next" href="' + link(next[1]) + '"><span class="pc-text"><small>Next</small><span>' +
        next[2] + '</span></span>' + icon('right') + '</a>' : '');
    nextBox.setAttribute('aria-label', 'More pages');
  }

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
    btn.innerHTML = icon('copy') + 'Copy';
    btn.setAttribute('aria-label', 'Copy code to clipboard');
    btn.addEventListener('click', function () {
      copyText(src, function () {
        btn.innerHTML = icon('check') + 'Copied';
        btn.classList.add('done');
        setTimeout(function () { btn.innerHTML = icon('copy') + 'Copy'; btn.classList.remove('done'); }, 1600);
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
