/* Treadline project site: shared header, footer, docs sidebar, code highlighting, copy buttons.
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

  // [id, path relative to site/, label]
  var NAV = [
    ['home', 'index.html', 'Home'],
    ['getting-started', 'docs/getting-started.html', 'Get started'],
    ['tuning', 'docs/tuning.html', 'Tuning'],
    ['paths', 'docs/paths.html', 'Paths'],
    ['how-it-works', 'docs/how-it-works.html', 'How it works'],
    ['api', 'docs/api.html', 'API']
  ];

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function link(path) { return root + path; }

  /* ---------- header ---------- */
  var header = document.getElementById('site-header');
  if (header) {
    var items = NAV.map(function (n) {
      return '<a href="' + link(n[1]) + '"' + (n[0] === page ? ' aria-current="page"' : '') + '>' + n[2] + '</a>';
    }).join('');
    header.className = 'site-header';
    header.innerHTML =
      '<div class="wrap">' +
      '<a class="brand" href="' + link('index.html') + '">' +
      '<img src="' + TEAM + '/duckylogo.png" alt="" width="34" height="30">Treadline</a>' +
      '<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>' +
      '<nav class="nav" id="site-nav" aria-label="Main">' + items +
      '<a href="' + GITHUB + '" rel="noopener">GitHub</a>' +
      '<a class="nav-tool" href="' + link(VISUALIZER) + '">Visualizer</a>' +
      '</nav></div>';
    var toggle = header.querySelector('.nav-toggle');
    var nav = header.querySelector('.nav');
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  /* ---------- footer ---------- */
  var footer = document.getElementById('site-footer');
  if (footer) {
    footer.className = 'site-footer';
    footer.innerHTML =
      '<div class="wrap">' +
      '<div><span class="foot-mark">Treadline</span><p>An open-source pure pursuit path follower for tank drives in FTC, made by ' +
      '<a href="' + TEAM + '" rel="noopener">FTC team #6417 Blu Cru</a>. Released under the MIT license. ' +
      'Free to use, change and share.</p></div>' +
      '<div><h2>Docs</h2><ul>' +
      NAV.slice(1).map(function (n) { return '<li><a href="' + link(n[1]) + '">' + n[2] + '</a></li>'; }).join('') +
      '</ul></div>' +
      '<div><h2>Links</h2><ul>' +
      '<li><a href="' + link(VISUALIZER) + '">Visualizer</a></li>' +
      '<li><a href="' + GITHUB + '" rel="noopener">Source on GitHub</a></li>' +
      '<li><a href="' + TEAM + '" rel="noopener">blucruftc.org</a></li>' +
      '<li><a href="https://wiki.purduesigbots.com/software/control-algorithms/basic-pure-pursuit" rel="noopener">Purdue SIGBots pure pursuit guide</a></li>' +
      '</ul></div></div>';
  }

  /* ---------- docs sidebar: page list + "on this page" from the h2s ---------- */
  var side = document.getElementById('doc-side');
  if (side) {
    var html = '<h2>Docs</h2><ul>' + NAV.slice(1).map(function (n) {
      return '<li><a href="' + link(n[1]) + '"' + (n[0] === page ? ' aria-current="page"' : '') + '>' + n[2] + '</a></li>';
    }).join('') + '</ul>';
    var heads = document.querySelectorAll('.doc-main h2[id]');
    if (heads.length) {
      html += '<div class="toc-block"><h2>On this page</h2><ul>';
      Array.prototype.forEach.call(heads, function (h) {
        html += '<li><a href="#' + h.id + '">' + esc(h.textContent) + '</a></li>';
      });
      html += '</ul></div>';
    }
    side.innerHTML = html;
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
    btn.textContent = 'Copy';
    btn.setAttribute('aria-label', 'Copy code to clipboard');
    btn.addEventListener('click', function () {
      copyText(src, function () {
        btn.textContent = 'Copied';
        btn.classList.add('done');
        setTimeout(function () { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1600);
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
