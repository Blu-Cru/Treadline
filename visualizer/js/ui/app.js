// Entry point: wires the store, the field, the charts, the panels, dialogs and shortcuts.
import { BRAND, TEAM_CREDIT, TEAM_URL, REPO_URL, DOCS_URL } from '../core/brand.js';
import { S, on, emit, init, mutate, commit, undo, redo, canUndo, canRedo, loadDoc, setUi, select, setTime, rowAt } from './store.js';
import { FIELDS } from '../core/field.js';
import { h, $, clear, download, copyText, pickFiles, readFile, toast, modal, fmtNum, theme, iconBtn, labelBtn, menu } from './dom.js';
import { icon } from './icons.js';
import { createFieldView } from './fieldview.js';
import { createCharts } from './charts.js';
import { createPanels, addStep, SEQUENCING_LABEL } from './panels.js';
import { createRobot } from './robot.js';
import { serializePathFile, toPathFile, fromPathFile, mirrorDoc, newDoc, fileSafeName, parseRobotFile, parseFollowerFile, hasSequencing } from '../core/pathfile.js';
import { exportLibraryJava, exportSixWheelJava, exportPointsJava } from '../core/exportJava.js';
import { parseJava, chainsToDoc } from '../core/importJava.js';
import { encodeShare, decodeShare } from '../core/share.js';
import { parseLog, traceToLogCsv } from '../core/logs.js';
import { createTuner, TUNE_PARAMS } from '../core/autotune.js';
import { EXAMPLES, STARTER, exampleDoc } from '../core/examples.js';
import { DEFAULT_CONFIG, DEFAULT_ROBOT, AUTO_PERIOD_S, diffFromDefaults, withDefaults } from '../core/defaults.js';

init();
document.title = BRAND + ' – tank drive path visualizer';
for (const el of document.querySelectorAll('[data-brand]')) el.textContent = BRAND;
// The logo goes back to the docs home page. Next to the docs (GitHub Pages, or the repository
// served from your computer) that is ../site/; a copy on its own, like the one the robot
// serves, opens the published docs in a new tab instead. The paths stay saved in this browser.
{
  const home = document.querySelector('a.brand');
  if (home && !/\/visualizer\/(index\.html)?$/.test(location.pathname)) { home.href = DOCS_URL; home.target = '_blank'; home.rel = 'noopener'; }
  if (home) home.dataset.tip = 'Docs home page';
}
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

const field = createFieldView($('#field'), $('#readout'));
createCharts($('#charts'));

/** Show a view in the right panel (and open the panel if it was hidden). Asking for the open one closes it. */
function openView(view, toggle) {
  if (toggle && S.ui.view === view && !S.ui.rightCollapsed) view = 'props';
  setUi({ view, rightCollapsed: false });
}

// ---------------------------------------------------------------------------------------------
// Settings: gains and robot profile (panels.js), field background, log replay, auto-tune
// ---------------------------------------------------------------------------------------------
const tune = { tuner: null, running: false, result: null, timer: null };

function renderSettings(body) {
  const row = (ic, title, tip, onclick, key, note) => h('button.nav-row', { type: 'button', dataset: { k: 'nav.' + key, tip }, onclick },
    icon(ic, 18), h('span.nav-title', null, title), note ? h('span.nav-note', null, note) : null, icon('chevronRight', 16));
  const go = (view, ic, title, tip, note) => row(ic, title, tip, () => setUi({ view }), view, note);
  const nGain = Object.keys(S.doc.config || {}).length, nRobot = Object.keys(S.doc.robot || {}).length;
  const changed = (n) => (n ? n + ' changed' : '');
  body.append(
    h('div.nav-group', null,
      h('h3', null, 'Your robot'),
      go('gains', 'gauge', 'Follower gains', 'Lookahead, P and D gains, tolerances. Saved with the path.', changed(nGain)),
      go('profile', 'robot', 'Robot profile', 'Top speed, track width and size of the simulated robot. Saved with the path.', changed(nRobot))),
    h('div.nav-group', null,
      h('h3', null, 'Lab'),
      go('field', 'image', 'Field background', 'The field drawing, or your own field image. Stays in this browser.'),
      go('log', 'history', 'Log replay', 'Lay a real run from the robot over the simulation.', S.log ? S.logName || 'a log' : ''),
      go('tune', 'wand', 'Auto-tune in sim', 'Search for better gains on the simulated robot.')),
    h('div.nav-group', null,
      h('h3', null, 'Editor'),
      h('label.switch-row', { title: 'Adds Wait, Wait until and Event to “Add step”, and markers to paths. Leave it off if your own code does the sequencing. Stays in this browser.' },
        h('input', { type: 'checkbox', checked: !!S.ui.sequencing, dataset: { k: 'sequencing' }, onchange: (e) => setUi({ sequencing: e.target.checked }) }),
        h('span.nav-title', null, SEQUENCING_LABEL)),
      row('help', 'Help and shortcuts', 'Where things are, and every keyboard and mouse shortcut (?)', helpDialog, 'help')));
}

function renderFieldSettings(body) {
  body.append(h('div.sect', null,
    h('label.check', null, h('input', { type: 'checkbox', checked: S.ui.schematic, dataset: { k: 'schem' }, onchange: (e) => setUi({ schematic: e.target.checked }) }), h('span', null, 'Draw the field (schematic). Pick which field under the field view.')),
    h('div.row.wrap', null,
      labelBtn('upload', 'Upload field image', async () => {
        const f = await pickFiles('image/*', true);
        if (f.length) { setUi({ bgImage: f[0].text }); toast('Field image set. It covers the full 144 x 144 in field.'); }
      }, { cls: '.small' }),
      labelBtn('trash', 'Remove image', () => setUi({ bgImage: null }), { cls: '.small', disabled: !S.ui.bgImage })),
    h('label.field', null, h('span.field-label', null, 'Image opacity'),
      h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(S.ui.bgOpacity), dataset: { k: 'bgop' }, oninput: (e) => { S.ui.bgOpacity = parseFloat(e.target.value); emit('time'); }, onchange: (e) => setUi({ bgOpacity: parseFloat(e.target.value) }) })),
    h('p.muted.small', null, 'The image is drawn with +x to the right and +y up at 0° view rotation, and it rotates with the view. You can also drop an image on the page.')));
}

function renderLog(body) {
  const L = S.log;
  body.append(h('div.sect', null,
    h('p.muted', null, 'Lay a real run over the simulation. Reads the library’s follower log CSV and 6417’s PurePursuitLogger CSV. With a robot connected, the Robot panel can fetch logs for you.'),
    h('div.row.wrap', null,
      labelBtn('upload', 'Load log CSV', async () => { const f = await pickFiles('.csv,text/csv,text/plain'); if (f.length) openLogText(f[0].text, f[0].name); }, { cls: '.small' }),
      labelBtn('close', 'Clear', () => { S.log = null; emit('log'); }, { cls: '.small', disabled: !L }),
      labelBtn('download', 'Save sim as CSV', () => download(fileSafeName(S.doc.name) + '.sim.csv', traceToLogCsv(S.trace, S.robot, 'simulated: ' + S.doc.name), 'text/csv'), { cls: '.small', disabled: !S.trace, tip: 'Save the simulated run in the same CSV format' })),
    L ? h('div.log-info', null,
      h('p', null, h('b', null, S.logName || 'log'), ': ' + L.n + ' rows, ' + (L.t[L.n - 1] / 1000).toFixed(2) + ' s, ' + (L.format === '6417' ? '6417 PurePursuitLogger' : 'library') + ' format'
        + (L.approxWheels ? ' (wheel powers rebuilt from linear and heading outputs)' : '')),
      h('label.field', null, h('span.field-label', null, 'Time offset (ms)'), (() => {
        const el = h('input.num', { type: 'number', step: '20', value: String(S.logOffset), dataset: { k: 'logoff' } });
        el.addEventListener('change', () => { S.logOffset = parseFloat(el.value) || 0; emit('log'); });
        el.addEventListener('keydown', (e) => e.stopPropagation());
        return el;
      })()),
      h('p.muted.small', null, 'Orange is the robot’s log on the field (dashed in the charts). Scrub the timeline to compare.')) : null));
}

const TUNE_EVALS = 220; // simulated runs in one auto-tune
function renderTune(body) {
  const st = tune.tuner ? tune.tuner.state : null;
  const card = h('div.sect', null,
    h('p.muted', null, 'Tries small changes to the gains against the simulated robot on this path and keeps what helps. Cost = time + cross-track error + end error + timeouts. It is only as good as the robot profile, so treat the result as a starting point.'),
    h('div.row.wrap', null,
      tuneButton(st),
      st && !tune.running && st.bestCost < st.baseCost - 1e-9 ? h('button', { type: 'button', onclick: applyTune }, 'Apply gains') : null,
      st && !tune.running ? h('button', { type: 'button', onclick: () => { tune.tuner = null; emit('tune'); } }, 'Discard') : null));
  if (st) {
    const cv = h('canvas.tune-plot', { width: 640, height: 200 });
    card.append(cv,
      h('p', null, 'Cost ', h('span.mono', null, st.baseCost.toFixed(2) + ' → '), h('b.mono', null, st.bestCost.toFixed(2)), ' after ' + st.evals + ' simulated runs' + (st.done ? ' (finished)' : tune.running ? '…' : ' (stopped)')),
      h('p.small.muted', null, 'time ' + st.baseParts.time.toFixed(2) + ' → ' + st.bestParts.time.toFixed(2) + ' s, mean cross-track '
        + st.baseParts.meanXte.toFixed(2) + ' → ' + st.bestParts.meanXte.toFixed(2) + ' in, timeouts ' + st.baseParts.timeouts + ' → ' + st.bestParts.timeouts));
    const changed = TUNE_PARAMS.filter((p) => st.best[p.key] !== S.cfg[p.key]);
    if (changed.length) card.append(h('table.compact', null, h('tbody', null, changed.map((p) =>
      h('tr', null, h('td', null, h('code', null, p.key)), h('td.mono', null, String(S.cfg[p.key])), h('td', null, '→'), h('td.mono', null, h('b', null, String(st.best[p.key]))))))));
    setTimeout(() => drawTunePlot(cv, st), 0);
  }
  body.append(card);
}
/** "Run auto-tune", which becomes its own progress bar while it runs ("Stop", and how far along), then turns back. */
function tuneButton(st) {
  const b = h('button.primary' + (tune.running ? '.working' : ''), { type: 'button', dataset: { k: 'tunego' }, onclick: () => (tune.running ? stopTune() : startTune()) },
    tune.running ? 'Stop · ' + Math.round(100 * Math.min(1, (st ? st.evals : 0) / TUNE_EVALS)) + '%' : 'Run auto-tune');
  if (tune.running) b.style.setProperty('--progress', (100 * Math.min(1, (st ? st.evals : 0) / TUNE_EVALS)).toFixed(1) + '%');
  return b;
}
function drawTunePlot(cv, st) {
  const T = theme();
  const c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  c.strokeStyle = T.seam; c.lineWidth = 2; c.beginPath(); c.moveTo(0, H - 1); c.lineTo(W, H - 1); c.moveTo(1, 0); c.lineTo(1, H); c.stroke();
  const hi = st.history[0], lo = Math.min(...st.history), span = Math.max(1e-6, hi - lo);
  c.strokeStyle = T.chalk; c.lineWidth = 3; c.lineJoin = 'round'; c.beginPath();
  st.history.forEach((v, i) => { const x = 12 + (i / Math.max(1, st.history.length - 1)) * (W - 24), y = 14 + (1 - (v - lo) / span) * (H - 28); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  c.stroke();
  c.fillStyle = T.chalk2; c.font = '24px ' + T.mono;
  c.textAlign = 'right'; c.fillText(hi.toFixed(2), W - 12, 26); c.fillText(lo.toFixed(2), W - 12, H - 28); c.textAlign = 'left';
}
function startTune() {
  if (!S.resolved.segments.some((s) => s.type === 'path' && s.points.length > 1)) { toast('Add a path first.', 'error'); return; }
  tune.tuner = createTuner(S.resolved, S.cfg, S.robot, { maxEvals: TUNE_EVALS });
  tune.running = true;
  const tick = () => {
    if (!tune.running || !tune.tuner) return;
    const t0 = performance.now();
    while (performance.now() - t0 < 24 && !tune.tuner.state.done) tune.tuner.step();
    if (tune.tuner.state.done) tune.running = false;
    emit('tune');
    if (tune.running) tune.timer = setTimeout(tick, 16);
  };
  emit('tune');
  tune.timer = setTimeout(tick, 16);
}
function stopTune() { tune.running = false; clearTimeout(tune.timer); emit('tune'); }
function applyTune() {
  const best = tune.tuner.state.best;
  mutate((d) => { d.config = diffFromDefaults(DEFAULT_CONFIG, withDefaults(DEFAULT_CONFIG, best)); });
  tune.tuner = null;
  toast('Tuned gains applied. Undo restores the old ones.');
  emit('tune');
}
on('doc', () => { if (tune.tuner && !tune.running) { /* results refer to the old path; keep until discarded */ } });


const robot = createRobot({ openLogText: (text, name) => openLogText(text, name, true), fit: () => field.fit() });
const panels = createPanels($('#left'), $('#right'), {
  settings: { title: 'Settings', render: renderSettings },
  field: { title: 'Field background', back: 'settings', render: renderFieldSettings },
  log: { title: 'Log replay', back: 'settings', render: renderLog },
  tune: { title: 'Auto-tune in sim', back: 'settings', render: renderTune },
  remote: robot.view,
});

// ---------------------------------------------------------------------------------------------
// Files: open / save / import / export / share
// ---------------------------------------------------------------------------------------------
function openLogText(text, name, stay) {
  try {
    S.log = parseLog(text); S.logName = name || 'log'; S.logOffset = 0;
    if (!stay) openView('log');
    emit('log');
    toast('Loaded log: ' + S.log.n + ' rows. It is the orange line on the field.');
    return true;
  } catch (e) { toast(e.message, 'error'); return false; }
}

/** Open any supported file by sniffing its content. */
function openText(text, name) {
  const trimmed = text.trim();
  if (trimmed[0] === '{') {
    let obj;
    try { obj = JSON.parse(trimmed); } catch (e) { toast('Could not read ' + name + ': ' + e.message, 'error'); return; }
    try {
      if (obj.format === 'blucru-robot') {
        const r = parseRobotFile(obj, DEFAULT_ROBOT);
        mutate((d) => { d.robot = diffFromDefaults(DEFAULT_ROBOT, withDefaults(DEFAULT_ROBOT, { ...d.robot, ...r.values })); });
        openView('profile'); toast('Imported robot profile' + (r.name ? ' "' + r.name + '"' : ''));
      } else if (obj.format === 'blucru-follower-config') {
        const v = parseFollowerFile(obj, DEFAULT_CONFIG);
        mutate((d) => { d.config = diffFromDefaults(DEFAULT_CONFIG, withDefaults(DEFAULT_CONFIG, { ...d.config, ...v })); });
        openView('gains'); toast('Imported follower gains');
      } else { loadDoc(fromPathFile(obj)); field.fit(); toast('Opened ' + name); }
    } catch (e) { toast(e.message, 'error'); }
    return;
  }
  if (/^(#|t_ms,|timestamp_ms,)/.test(trimmed)) { openLogText(text, name); return; }
  if (/new\s+(SixWheelPIDPathBuilder|PathBuilder|Point2d|Point)\b/.test(text)) { javaImportDialog(text); return; }
  toast('Did not recognise ' + name + ' (expected a .path.json, robot.json, follower.json, log .csv or Java source).', 'error');
}
async function openFile() {
  const files = await pickFiles('.json,.java,.csv,.txt,application/json,text/plain');
  for (const f of files) openText(f.text, f.name);
}
function savePathFile() {
  download(fileSafeName(S.doc.name) + '.path.json', serializePathFile(S.doc));
  if (S.resolved.issues.length) toast('Saved. Zero-length paths were left out of the file.');
}

function codeBlock(text) {
  const ta = h('textarea.code.tall', { readOnly: true, spellcheck: false, value: text, wrap: 'off' });
  ta.setSelectionRange(0, 0); // or focusing it would scroll to the end of the code
  return ta;
}
function exportDialog(startTab) {
  let tab = startTab || 'points', mapped = false;
  const body = h('div');
  const render = () => {
    clear(body);
    const tabs = [['points', 'Points and paths'], ['library', 'Whole chain: ' + BRAND], ['sixwheel', 'Whole chain: 6417 builder'], ['json', 'Path file (.path.json)']];
    const six = S.ui.exportTarget === 'sixwheel';
    let text, note, filename;
    if (tab === 'points') {
      text = exportPointsJava(S.doc, { target: six ? 'sixwheel' : 'library' });
      note = 'A CommonPoints class with every spot once, then one named ' + (six ? 'point array' : 'PathChain') + ' per path. Run them from your own code, in your own order.'
        + (S.doc.segments.some((x) => x.type !== 'path') ? ' Steps that are not paths are comments, so you can see where they go.' : '');
    } else if (tab === 'library') { text = exportLibraryJava(S.doc); note = 'For the ' + BRAND + ' library (org.blucruftc.pathing). Loading the .path.json with PathChain.load(file) gives the same chain without pasting code.'; }
    else if (tab === 'sixwheel') { text = exportSixWheelJava(S.doc, { mapped }); note = 'For 6417’s existing Decode code. Markers and maxPower have no equivalent there and become comments.'; }
    else { text = serializePathFile(S.doc); note = 'Goes in /sdcard/FIRST/blucru-pathing/paths/ on the robot. With the robot connected, the Robot panel sends it there for you.'; filename = fileSafeName(S.doc.name) + '.path.json'; }
    const area = codeBlock(text);
    // Native append() would print null as text, so drop the optional parts first.
    body.append(...[
      h('div.seg-ctl', { role: 'tablist', 'aria-label': 'Export format' }, tabs.map(([id, label]) => h('button' + (tab === id ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; render(); } }, label))),
      h('p.muted', null, note),
      tab === 'points' ? h('div.row', null, h('span.muted', null, 'Written for'),
        h('div.seg-ctl.inline', { role: 'radiogroup', 'aria-label': 'Library to write for' }, [['library', BRAND + ' library'], ['sixwheel', '6417 SixWheelPIDPathBuilder']].map(([id, label]) =>
          h('button' + ((id === 'sixwheel') === six ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String((id === 'sixwheel') === six), onclick: () => { setUi({ exportTarget: id }); render(); } }, label)))) : null,
      tab === 'sixwheel' ? h('label.check', null, h('input', { type: 'checkbox', checked: mapped, onchange: (e) => { mapped = e.target.checked; render(); } }),
        h('span', null, 'Mapped mode (addMappedPurePursuitPath / addMappedTurnTo): write the path for blue and let Globals.mapPoint mirror it')) : null,
      area,
      h('div.row.end', null,
        filename ? h('button', { onclick: () => download(filename, text) }, 'Download ' + filename) : null,
        h('button.primary', { onclick: async () => { toast((await copyText(text)) ? 'Copied to clipboard' : 'Copy failed: select the text and copy manually', undefined); area.select(); } }, 'Copy'))].filter(Boolean));
  };
  render();
  modal('Export', body, { wide: true });
}

function javaImportDialog(prefill) {
  const ta = h('textarea.code', { spellcheck: false, wrap: 'off', placeholder: 'Paste Java here: a whole autonomous class, one builder chain, or just the points.\n\nnew SixWheelPIDPathBuilder()\n    .addPurePursuitPath(new Point2d[] {\n        new Point2d(-53.66, -51.5),\n        new Point2d(-41.27, -38.87)\n    }, 1000)\n    .build();', value: prefill || '' });
  const out = h('div.import-result');
  let parsed = null, picked = [], join = true;
  const joinBox = h('label.check', null,
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { join = e.target.checked; } }),
    h('span', null, 'Join each path to the end of the one before it when they start within 6 in, so the two share one point'));
  const refresh = () => {
    clear(out);
    if (!ta.value.trim()) { parsed = null; out.append(h('p.muted', null, 'Understands 6417’s SixWheelPIDPathBuilder and the ' + BRAND + ' PathBuilder: Point / Point2d fields, simple number fields and arithmetic, getStartPose().')); return; }
    parsed = parseJava(ta.value);
    picked = parsed.chains.map(() => true);
    if (parsed.chains.length) {
      out.append(h('p', null, 'Found ' + parsed.chains.length + ' chain' + (parsed.chains.length > 1 ? 's' : '') + '. Tick the ones to load, in order:'),
        h('div.chains', null, parsed.chains.map((c, i) => h('label.check', null,
          h('input', { type: 'checkbox', checked: true, onchange: (e) => { picked[i] = e.target.checked; } }),
          h('span', null, h('b', null, c.name), h('span.muted', null, '  ' + c.segments.filter((s) => s.type === 'path').length + ' path(s), ' + c.segments.length + ' steps'))))));
      if (parsed.startPose) out.append(h('p.muted', null, 'Start pose from the code: (' + parsed.startPose.x + ', ' + parsed.startPose.y + ', ' + parsed.startPose.heading + '°)'));
    }
    for (const w of parsed.warnings) out.append(h('p.warnline', null, w));
  };
  ta.addEventListener('input', refresh);
  const go = (append) => {
    if (!parsed || !parsed.chains.length) { toast('Nothing to import yet.', 'error'); return; }
    const idx = picked.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) { toast('Tick at least one chain.', 'error'); return; }
    const doc = chainsToDoc(parsed, idx, undefined, { joinWithin: join ? 6 : 0 });
    if (append) {
      mutate((d) => {
        doc.segments.forEach((s, k) => {
          if (k === doc.segments.findIndex((x) => x.type === 'path') && s.type === 'path' && !s.start) s.start = [doc.startPose.x, doc.startPose.y];
          d.segments.push(s);
        });
      });
    } else loadDoc(S.doc.field ? { ...doc, field: S.doc.field } : doc); // pasted code names no field: keep the one showing
    dlg.close(); field.fit();
    toast('Imported ' + doc.segments.length + ' steps from Java.' + (!S.ui.sequencing && hasSequencing(doc) ? ' Its waits and events are kept; Settings has the switch to edit them.' : ''));
  };
  const dlg = modal('Import Java', h('div', null, ta, out, joinBox,
    h('div.row.end', null,
      h('button', { onclick: async () => { const f = await pickFiles('.java,.txt,text/plain'); if (f.length) { ta.value = f[0].text; refresh(); } } }, 'Open .java file'),
      h('button', { onclick: () => go(true) }, 'Append to current'),
      h('button.primary', { onclick: () => go(false) }, 'Import'))), { wide: true });
  refresh();
}

async function shareDialog() {
  const hash = await encodeShare(toPathFile(S.doc));
  const url = location.href.replace(/#.*$/, '') + '#' + hash;
  const inp = h('textarea.code.short', { readOnly: true, value: url });
  const okay = await copyText(url);
  modal('Share link', h('div', null,
    h('p.muted', null, 'The whole path is inside the link (' + url.length + ' characters, ' + (hash.startsWith('z=') ? 'compressed' : 'uncompressed') + '). Nothing is uploaded anywhere.'),
    inp,
    h('div.row.end', null, h('button.primary', { onclick: async () => { inp.select(); toast((await copyText(url)) ? 'Link copied' : 'Copy failed: copy it manually'); } }, 'Copy link'))));
  if (okay) toast('Link copied');
}

function examplesDialog() {
  const dlg = modal('Examples', h('div.examples', null, [STARTER, ...EXAMPLES].map((ex) => h('button.example', { onclick: () => { loadDoc(exampleDoc(ex)); field.fit(); dlg.close(); toast('Loaded example. Undo brings your paths back.'); } },
    h('b', null, ex.title), h('span', null, ex.blurb)))));
}

function helpDialog() {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';
  const groups = [
    ['Drawing', [
      ['Click the field', 'Add a waypoint to the selected path (or start the first path)'],
      ['Shift + click', 'Start a new path'],
      ['Click a faint path', 'Select it: its waypoints appear'],
      ['Drag a point', 'Move a waypoint, the start dot, or the point a turn faces. The small ring where a path begins moves the end of the path before it'],
      ['Click the start dot', 'Select the start pose. Drag the knob that appears to set the heading (Shift: 15° steps)'],
      ['Double-click a path', 'Insert a waypoint there'],
      ['Right-click a waypoint / Delete', 'Delete the waypoint (with none selected, Delete removes the step)'],
      ['Arrow keys', 'Nudge the selected waypoint'],
      ['N', 'New path after the selected step'], ['[ and ]', 'Select the previous / next step'],
      ['Double-click a step in the list', 'Move the playhead to where that step starts'],
      ['Esc', 'Close a dialog or panel, then deselect'],
    ]],
    ['Playback', [
      ['Space', 'Play / pause'],
      [', and .', 'Step one control loop back / forward'],
      ['← and →', 'Step the timeline (when no waypoint is selected)'],
      ['Home / End', 'Jump to the start / end of the run'],
    ]],
    ['View', [
      ['Drag empty field / wheel', 'Pan / zoom'],
      ['R', 'Rotate the view 90°'], ['F', 'Fit the field'], ['S', 'Cycle snap (off / 0.5 / 1 / 3 / 6 in)'],
      ['G', 'Ghost of the mirrored path'], ['M', 'Mirror to the other alliance'], ['E', 'Explain what the controller is doing'],
    ]],
    ['File', [
      [mod + ' + Z', 'Undo'], [mod + ' + Shift + Z', 'Redo'],
      [mod + ' + S', 'Save the .path.json'], [mod + ' + O', 'Open a file'],
      ['?', 'This help'],
    ]],
  ];
  const where = [
    ['Steps (left)', 'The start pose, then your paths in the order the simulation drives them, each with its simulated time. “rev” marks a path driven in reverse; a red dot marks one with a warning, and says why when you point at it. “Add step” adds a path or a turn.'],
    ['Field (middle)', 'Draw here. Only the selected path shows its waypoints; the others are faint lines you can click. The buttons on the field set snap, rotate and fit the view; the last one holds field labels (zone names, axes, wall coordinates, the fine grid), ghost, explain and mirror. Under the field: the collision detection switch, and the menu that picks which field is drawn.'],
    ['Playback (under the field)', 'Play, or drag the scrubber: the robot drives the paths, leaving a trail, with its lookahead circle and goal point. Red stretches on the timeline are collisions. The total time turns red past 30 s. “Charts” shows wheel power, speed and cross-track error.'],
    ['Properties (right)', 'The selected path’s name, direction, corners and waypoints. Its start point, timeout and max power are under “More”. Move, duplicate, deselect and delete are at the top of the panel. Point at a label for what it means. With nothing selected, a summary of all the paths.'],
    ['Export', '“Points and paths” writes a CommonPoints class with every spot once and one named path per line, for your own code to run in its own order. The other tabs write everything as one chain, or the path file.'],
    ['Treadline (top left)', 'Back to the docs home page. Your paths stay saved in this browser for when you come back.'],
    ['File', 'New, open, save and import Java. The first time, the page opens on 6417’s example path on the BIOBUZZ field; “Examples” has 6417’s close blue autonomous and a few demonstrations. “Share link” copies a link with all the paths in it.'],
    ['Warnings', 'Shows up in the top bar when the simulated run finds something: walls, obstacles, timeouts, sharp corners.'],
    ['Robot', 'Connect to the robot over its Wi-Fi: send paths, fetch tuning results and logs, watch it live and run the tuning menu.'],
    ['Settings', 'Follower gains, the robot profile, the field image, log replay, auto-tune and this help. “Sequencing steps” brings back waits, events and markers if you want the visualizer to plan the whole autonomous.'],
  ];
  modal(BRAND + ' help', h('div.help', null,
    h('p', null, BRAND + ' draws paths for tank (differential) drives and runs them through the same pure pursuit controller the robot uses, against a simple model of the robot. Draw the paths, name them, and export them to your code.'),
    h('p.muted', null, 'Gold line = the path you drew, dashed where it is set to reverse; the selected path is the bold one. Red = where the robot hits a field element or the wall, with a dashed red outline where it first touches (collision detection; switch it off under the field). Once you play or scrub: thin white trail = where the simulated robot has driven, dashed while it backs up; dashed white circle = lookahead; gold diamond = goal point. Green = the real robot, when one is connected. Coordinates are FTC field inches: origin at the centre, heading 0° along +x, counter-clockwise positive.'),
    h('h3', null, 'Where things are'),
    h('dl.where', null, where.map(([k, d]) => [h('dt', null, k), h('dd', null, d)])),
    h('h3', null, 'Keyboard and mouse'),
    h('div.key-groups', null, groups.map(([title, keys]) => h('div', null, h('h4', null, title),
      h('table.keys', null, h('tbody', null, keys.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))))))),
    h('p.muted', null, 'Files you can drop on the page: .path.json, robot.json, follower.json, a follower log .csv, a .java file or a field image.'),
    h('p.muted', null, h('a', { href: TEAM_URL, target: '_blank', rel: 'noopener' }, BRAND + ' ' + TEAM_CREDIT), ' · ', h('a', { href: REPO_URL, target: '_blank', rel: 'noopener' }, 'GitHub'))), { wide: true });
}

// ---------------------------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------------------------
const SNAPS = [0, 0.5, 1, 3, 6];
function mirrorNow() { mutate((d) => { const m = mirrorDoc(d); Object.assign(d, m); }); toast('Mirrored to the ' + S.doc.alliance + ' alliance'); }
function newPath() {
  loadDoc({ ...newDoc(), startPose: { ...S.doc.startPose }, alliance: S.doc.alliance, config: { ...S.doc.config }, robot: { ...S.doc.robot },
    ...(S.doc.field ? { field: S.doc.field } : {}) });
  toast('Started fresh. Gains and robot profile were kept; undo brings the old paths back.');
}
const tb = {};
function buildTopbar() {
  tb.file = h('button.tb-btn', { type: 'button', onclick: () => menu(tb.file, [
    { icon: 'fileNew', label: 'New', onclick: newPath },
    { icon: 'folder', label: 'Open…', hint: MOD + 'O', onclick: openFile },
    { icon: 'download', label: 'Save path file', hint: MOD + 'S', onclick: savePathFile },
    'sep',
    { icon: 'code', label: 'Import Java…', onclick: () => javaImportDialog() },
    { icon: 'book', label: 'Examples…', onclick: examplesDialog },
    'sep',
    { icon: 'link', label: 'Share link…', onclick: shareDialog },
  ], { label: 'File' }) }, h('span.lbl', null, 'File'), icon('chevronDown', 14));
  tb.name = h('input.txt.name', { type: 'text', spellcheck: false, 'aria-label': 'File name', dataset: { tip: 'Name of this set of paths. It becomes the file name.' } });
  tb.name.addEventListener('change', () => mutate((g) => { g.name = tb.name.value.trim() || 'untitled'; }));
  tb.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') tb.name.blur(); if (e.key === 'Escape') { tb.name.value = S.doc.name; tb.name.blur(); } e.stopPropagation(); });
  tb.undo = iconBtn('undo', 'Undo (' + MOD + 'Z)', undo);
  tb.redo = iconBtn('redo', 'Redo (' + MOD + 'Shift+Z)', redo);
  $('#tb-left').append(tb.file, tb.name, h('div.tb-pair', null, tb.undo, tb.redo));

  tb.warn = h('button.tb-btn.warn-ind', { type: 'button', onclick: () => openView('warnings', true) });
  tb.export = labelBtn('export', 'Export', () => exportDialog(), { cls: '.primary', tip: 'Points and paths as Java, or the path file' });
  tb.robot = h('button.tb-btn.robot-btn', { type: 'button', onclick: () => openView('remote', true) }, h('i.dot'), h('span.lbl', null, 'Robot'));
  tb.settings = iconBtn('settings', 'Settings: gains, robot profile, lab tools, help', () => openView('settings', true));
  $('#tb-right').append(tb.warn, tb.export, tb.robot, tb.settings);
}
function updateTopbar() {
  if (document.activeElement !== tb.name) tb.name.value = S.doc.name;
  tb.undo.disabled = !canUndo(); tb.redo.disabled = !canRedo();
  const nWarn = S.warnings.filter((w) => w.level !== 'info').length, nErr = S.warnings.filter((w) => w.level === 'error').length;
  const nHit = S.warnings.filter((w) => w.kind === 'collision').length, nOther = nWarn - nHit;
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const text = !nWarn ? 'No warnings' : !nHit ? count(nWarn, 'warning', 'warnings')
    : count(nHit, 'collision', 'collisions') + (nOther ? ', ' + count(nOther, 'warning', 'warnings') : '');
  tb.warn.className = 'tb-btn warn-ind collapsible ' + (nErr ? 'err' : nWarn ? 'some' : 'none') + (S.ui.view === 'warnings' ? ' on' : '');
  // Nothing to say, nothing to show: the indicator appears with the first warning (the overview says when there are none).
  tb.warn.hidden = !nWarn && S.ui.view !== 'warnings';
  clear(tb.warn).append(icon(nWarn ? 'warning' : 'checkCircle'), h('span.lbl', null, text));
  tb.warn.dataset.tip = nWarn ? 'Show what the simulated run found' : 'The simulated run found no problems';
  tb.warn.setAttribute('aria-label', text);
  const st = robot.status();
  tb.robot.className = 'tb-btn robot-btn ' + st.dot + (S.ui.view === 'remote' ? ' on' : '');
  tb.robot.dataset.tip = st.tip;
  tb.robot.setAttribute('aria-label', 'Robot: ' + st.tip);
  tb.settings.classList.toggle('on', ['settings', 'gains', 'profile', 'field', 'log', 'tune'].includes(S.ui.view));
}
buildTopbar();
on('ui', updateTopbar); on('history', updateTopbar); on('doc', updateTopbar); on('remote', updateTopbar);
updateTopbar();

// ---------------------------------------------------------------------------------------------
// View tools floating on the field
// ---------------------------------------------------------------------------------------------
function renderTools() {
  const box = clear($('#tools'));
  const tool = (name, label, fn, on) => iconBtn(name, label, fn, { tipSide: 'right', pressed: on, cls: on ? '.on' : '' });
  const snapBtn = iconBtn('snap', 'Snap to grid: ' + (S.ui.snap ? S.ui.snap + ' in' : 'off') + ' (S)', () => menu(snapBtn,
    SNAPS.map((v) => ({ label: v ? v + ' in' : 'Off', checked: S.ui.snap === v, onclick: () => setUi({ snap: v }) })), { side: 'right', label: 'Snap to grid' }),
  { tipSide: 'right', cls: S.ui.snap ? '.on' : '' });
  // Ghost, mirror and explain are used now and then, so they share one menu. The button is gold while one is on.
  const moreBtn = iconBtn('more', 'More: field labels, ghost, explain, mirror', () => menu(moreBtn, [
    { label: 'Field labels', checked: !!S.ui.fieldLabels, onclick: () => setUi({ fieldLabels: !S.ui.fieldLabels }) },
    { label: 'Ghost of the mirrored path', hint: 'G', checked: !!S.ui.ghost, onclick: () => setUi({ ghost: !S.ui.ghost }) },
    { label: 'Explain what the controller is doing', hint: 'E', checked: !!S.ui.explain, onclick: () => setUi({ explain: !S.ui.explain }) },
    'sep',
    { icon: 'mirror', label: 'Mirror to the other alliance', hint: 'M', onclick: mirrorNow },
  ], { side: 'right', wide: true, label: 'More view tools' }), { tipSide: 'right', cls: S.ui.ghost || S.ui.explain || S.ui.fieldLabels ? '.on' : '' });
  box.append(
    snapBtn,
    tool('rotate', 'Rotate the view 90° (R). Now ' + S.ui.rotation + '°', () => setUi({ rotation: (S.ui.rotation + 90) % 360 })),
    tool('fit', 'Fit the field in view (F)', () => field.fit()),
    moreBtn);
}
on('ui', renderTools);
renderTools();
// Under the field: which field is drawn, as a picker. The choice is saved with the path.
// Beside it, the collision detection switch: red on the path, the timeline and the steps where the robot hits something.
const renderFieldNote = () => {
  const el = clear($('#field-note'));
  const detect = S.ui.collisions !== false;
  el.append(h('label.collide', { dataset: { tip: detect ? 'Collision detection is on: where the robot hits a field element or the wall shows red. Click to turn it off.'
    : 'Collision detection is off. Click to show where the robot hits a field element or the wall.' } },
  h('input', { type: 'checkbox', checked: detect, 'aria-label': 'Collision detection', dataset: { k: 'collide' }, onchange: (e) => setUi({ collisions: e.target.checked }) }),
  h('span', null, 'Collision detection')));
  if (!S.ui.schematic) return;
  const cur = FIELDS[S.doc.field] ? S.doc.field : 'decode';
  const sel = h('select.field-pick', { title: 'Which field to draw', 'aria-label': 'Field',
    onchange: (e) => mutate((d) => { if (e.target.value === 'decode') delete d.field; else d.field = e.target.value; }) },
    Object.values(FIELDS).map((f) => h('option', { value: f.id, selected: f.id === cur }, f.name)));
  el.append(sel);
};
on('ui', renderFieldNote);
on('doc', renderFieldNote);
renderFieldNote();

// ---------------------------------------------------------------------------------------------
// Playback bar
// ---------------------------------------------------------------------------------------------
const slider = $('#scrub'), timeLabel = $('#time-label'), playBtn = $('#play'), speedSel = $('#speed'), chartsBtn = $('#charts-toggle');
for (const v of [0.25, 0.5, 1, 2, 4]) speedSel.append(h('option', { value: String(v), selected: S.ui.speed === v }, v + 'x'));
speedSel.addEventListener('change', () => setUi({ speed: parseFloat(speedSel.value) }));
slider.addEventListener('input', () => setTime(parseFloat(slider.value)));
playBtn.addEventListener('click', togglePlay);
chartsBtn.append(icon('chart'), h('span.lbl', null, 'Charts'));
chartsBtn.dataset.tip = 'Wheel power, speed and cross-track error over time';
chartsBtn.addEventListener('click', () => setUi({ charts: !S.ui.charts }));
function showCharts() {
  $('#charts-card').hidden = !S.ui.charts;
  chartsBtn.classList.toggle('on', !!S.ui.charts);
  chartsBtn.setAttribute('aria-pressed', String(!!S.ui.charts));
}
on('ui', showCharts);
showCharts();

function togglePlay() {
  if (!S.trace) return;
  if (!S.playing && S.time >= S.trace.endMs - 1) S.time = 0;
  S.playing = !S.playing;
  lastFrame = performance.now();
  emit('time');
}
let lastFrame = performance.now();
function frame(now) {
  if (S.playing && S.trace) {
    const dt = Math.min(250, now - lastFrame);
    let t = S.time + dt * S.ui.speed;
    if (t >= S.trace.endMs) { t = S.trace.endMs; S.playing = false; }
    setTime(t, S.playing);
  }
  lastFrame = now;
}
// A timer, not requestAnimationFrame, advances the clock so playback keeps real time even when
// the browser throttles animation frames; drawing itself still happens on animation frames.
setInterval(() => frame(performance.now()), 16);

let playShown = null;
function updateTime() {
  const tr = S.trace;
  const end = tr ? tr.endMs : 0;
  slider.max = String(end); slider.step = String(tr ? tr.loopMs : 20);
  slider.value = String(S.time);
  const total = tr ? (tr.finishedMs !== null ? tr.finishedMs : tr.endMs) : 0;
  const i = rowAt(S.time);
  const over = total > AUTO_PERIOD_S * 1000;
  // "0.0 / 23.0 s", the total in red once it passes the autonomous period.
  // The trace runs on a moment after the last step while the robot coasts; the label stops at the total.
  clear(timeLabel).append(h('b', null, (Math.min(S.time, total) / 1000).toFixed(1)), ' / ', h('span' + (over ? '.bad' : ''), null, (total / 1000).toFixed(1) + ' s'));
  timeLabel.title = (S.time / 1000).toFixed(2) + ' of ' + (total / 1000).toFixed(2) + ' s simulated. '
    + (over ? 'That is over the ' + AUTO_PERIOD_S + ' s autonomous period.' : 'The autonomous period is ' + AUTO_PERIOD_S + ' s.');
  if (playShown !== S.playing) {
    playShown = S.playing;
    clear(playBtn).append(icon(S.playing ? 'pause' : 'play', 20));
    const label = S.playing ? 'Pause (Space)' : 'Play (Space)';
    playBtn.setAttribute('aria-label', label); playBtn.dataset.tip = label;
  }
  renderExplain(i);
}
on('doc', updateTime); on('time', updateTime);

// Collisions as red stretches on the timeline, like the red stretches of path on the field.
const scrubMarks = $('#scrub-marks');
function renderScrubMarks() {
  clear(scrubMarks);
  const end = S.trace ? S.trace.endMs : 0;
  if (!end) return;
  for (const c of S.collisions) {
    scrubMarks.append(h('i.scrub-mark', { style: { left: (c.t0 / end * 100) + '%', width: ((c.t1 - c.t0) / end * 100) + '%' } }));
  }
}
on('doc', renderScrubMarks); on('ui', renderScrubMarks);
renderScrubMarks();
on('ui', () => { speedSel.value = String(S.ui.speed); renderExplain(rowAt(S.time)); });

// ---------------------------------------------------------------------------------------------
// Explain mode (educational overlay)
// ---------------------------------------------------------------------------------------------
function renderExplain(i) {
  const box = $('#explain');
  if (!S.ui.explain || !S.trace || i < 0) { box.hidden = true; return; }
  box.hidden = false;
  const tr = S.trace, cfg = S.cfg;
  const segIdx = tr.seg[i];
  const seg = segIdx >= 0 ? tr.segments[segIdx] : null;
  const lines = [];
  // A leading "1. " becomes the mono step number down the left.
  const L = (title, text) => {
    const m = /^(\d+)\. (.*)$/.exec(title);
    lines.push(h('div.ex-line', null, h('span.ex-n', null, m ? m[1] : ''), h('span', null, h('b', null, m ? m[2] : title), text)));
  };
  if (!seg) L('Done', 'The chain has finished. Motors are at zero and the robot coasts to a stop.');
  else if (seg.type === 'path' && isFinite(tr.goalX[i])) {
    const full = tr.look[i] >= cfg.lookahead - 1e-9;
    L('1. Lookahead', 'Draw a circle of ' + fmtNum(tr.look[i], 1) + ' in around the robot' + (full ? '.' : ' (shrunk from ' + cfg.lookahead + ' because the end is close: ' + cfg.lookaheadScale + ' × distance to end).'));
    L('2. Goal point', 'Where that circle crosses the path, furthest along. The robot steers at it: ' + fmtNum(tr.aGoal[i], 0) + '° off the nose.');
    const cte = tr.cte[i];
    L('3. Cross-track', Math.abs(cte) < 0.15 ? 'On the line.' : fmtNum(Math.abs(cte), 1) + ' in off the current leg, so the heading target leans ' + fmtNum(Math.abs(cte * cfg.kCTE * 57.2958), 1) + '° back toward it (kCTE).');
    if (tr.blend[i] < 1) L('4. Tangent blend', 'Last ' + cfg.tangentBlendDistance + ' in: aiming ' + Math.round(tr.blend[i] * 100) + '% at the goal point and ' + Math.round((1 - tr.blend[i]) * 100) + '% along the final leg, so it arrives pointing down the path.');
    const a = tr.aGoal[i];
    if (seg.direction !== 'auto') L('Direction', 'Forced ' + seg.direction + ' for this path.');
    else if (tr.rev[i]) L('Reverse', 'Goal is ' + fmtNum(a, 0) + '° behind the nose. It went past ' + cfg.reverseEnterDeg + '°, so the robot backs up, and it keeps backing up until the angle drops below ' + cfg.reverseExitDeg + '° (hysteresis stops it flip-flopping).');
    else L('Direction', 'Forward. It would switch to reverse if the goal were more than ' + cfg.reverseEnterDeg + '° off the nose (now ' + fmtNum(a, 0) + '°).');
    const speed = Math.abs(tr.vL[i] + tr.vR[i]) / 2;
    L('Power', 'linear ' + fmtNum(tr.linear[i], 2) + ' = P × ' + fmtNum(tr.distRem[i], 1) + ' in left − D × ' + fmtNum(speed, 0) + ' in/s, scaled down when not pointing at the target. turn ' + fmtNum(tr.rot[i], 2)
      + '. left = linear − turn = ' + fmtNum(tr.left[i], 2) + ', right = linear + turn = ' + fmtNum(tr.right[i], 2) + '.');
    const gauge = h('div.gauge', { title: 'Angle from the nose to the goal point' },
      h('i.zone.exit', { style: { left: (cfg.reverseExitDeg / 180 * 100) + '%', width: ((cfg.reverseEnterDeg - cfg.reverseExitDeg) / 180 * 100) + '%' } }),
      h('i.zone.rev', { style: { left: (cfg.reverseEnterDeg / 180 * 100) + '%', right: '0' } }),
      h('i.pin', { style: { left: (Math.min(180, a) / 180 * 100) + '%' } }));
    lines.push(h('div.ex-gauge', null, h('span', null, '0° ahead'), gauge, h('span', null, '180° behind')));
  } else if (seg.type === 'path') L('Arrived', 'Within ' + cfg.endTolerance + ' in of the end point: the path is done and power is zero.');
  else if (seg.type === 'turn' || seg.type === 'turnToPoint') L('Turn in place', 'Wheels spin opposite ways: turn power = P × heading error − D × turn rate + a small push to beat friction. Done within ' + cfg.headingTolerance + '°. Now ' + fmtNum(tr.left[i], 2) + ' / ' + fmtNum(tr.right[i], 2) + '.');
  else if (seg.type === 'wait') L('Wait', 'Zero power for ' + seg.ms + ' ms. A heavy robot keeps rolling for a moment (FLOAT mode).');
  else if (seg.type === 'waitUntil') L('Wait until', 'Holding for "' + seg.condition + '". In the simulation it takes ' + (seg.simMs || 0) + ' ms; on the robot, until your condition is true or ' + seg.timeoutMs + ' ms pass.');
  clear(box).append(h('div.ex-title', null, 'What the controller is doing'), ...lines);
}

// ---------------------------------------------------------------------------------------------
// Properties panel width: drag the rule between the field and the panel, or focus it and use the arrows
// ---------------------------------------------------------------------------------------------
const SIDE_KEY = 'blucru-pathing-visualizer.sideWidth', SIDE_MIN = 300, SIDE_MAX = 600, SIDE_DEFAULT = 360;
const grip = $('#side-grip');
function setSideWidth(w, save) {
  w = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
  document.documentElement.style.setProperty('--side-w', w + 'px');
  grip.setAttribute('aria-valuenow', String(w));
  if (save) { try { localStorage.setItem(SIDE_KEY, String(w)); } catch (e) { /* private mode */ } }
}
grip.setAttribute('aria-valuemin', String(SIDE_MIN)); grip.setAttribute('aria-valuemax', String(SIDE_MAX));
try { setSideWidth(parseFloat(localStorage.getItem(SIDE_KEY)) || SIDE_DEFAULT); } catch (e) { setSideWidth(SIDE_DEFAULT); }
const gripWidth = (clientX) => $('#right').getBoundingClientRect().right - clientX - grip.getBoundingClientRect().width / 2;
grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); grip.classList.add('dragging'); e.preventDefault(); });
grip.addEventListener('pointermove', (e) => { if (grip.classList.contains('dragging')) setSideWidth(gripWidth(e.clientX), true); });
for (const evt of ['pointerup', 'pointercancel']) grip.addEventListener(evt, () => grip.classList.remove('dragging'));
grip.addEventListener('dblclick', () => setSideWidth(SIDE_DEFAULT, true));
grip.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault(); e.stopPropagation();
  setSideWidth($('#right').getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 16 : -16), true);
});

// ---------------------------------------------------------------------------------------------
// Keyboard, drag and drop, share links
// ---------------------------------------------------------------------------------------------
function deleteSelection() {
  const { seg, wp } = S.sel;
  if (seg < 0) return;
  if (wp >= 0) field.deleteWaypoint(seg, wp);
  else { mutate((d) => { d.segments.splice(seg, 1); }); select(Math.min(seg, S.doc.segments.length - 1), -1); }
}
function nudge(dx, dy) {
  const { seg, wp } = S.sel;
  const s = S.doc.segments[seg];
  if (!s || s.type !== 'path' || wp < 0) return false;
  const step = S.ui.snap > 0 ? S.ui.snap : 0.25;
  mutate((d) => { const p = d.segments[seg].waypoints[wp]; p[0] = Math.round((p[0] + dx * step) * 1000) / 1000; p[1] = Math.round((p[1] + dy * step) * 1000) / 1000; });
  return true;
}
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const mod = e.metaKey || e.ctrlKey;
  if (mod && (e.key === 'z' || e.key === 'Z')) {
    if (typing && t.tagName === 'TEXTAREA') return;
    e.preventDefault(); if (typing) t.blur();
    if (e.shiftKey) redo(); else undo();
    return;
  }
  if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
  if (mod && (e.key === 's' || e.key === 'S')) { e.preventDefault(); savePathFile(); return; }
  if (mod && (e.key === 'o' || e.key === 'O')) { e.preventDefault(); openFile(); return; }
  if (typing || mod || e.altKey || document.querySelector('.modal-back')) return;
  const loop = S.trace ? S.trace.loopMs : 20;
  switch (e.key) {
    case ' ': e.preventDefault(); togglePlay(); break;
    case '?': helpDialog(); break;
    case 'Delete': case 'Backspace': e.preventDefault(); deleteSelection(); break;
    case 'Escape': if (S.ui.view !== 'props') setUi({ view: 'props' }); else select(-1, -1); break;
    case 'ArrowLeft': e.preventDefault(); if (!nudge(-1, 0)) setTime(S.time - loop * (e.shiftKey ? 10 : 1)); break;
    case 'ArrowRight': e.preventDefault(); if (!nudge(1, 0)) setTime(S.time + loop * (e.shiftKey ? 10 : 1)); break;
    case 'ArrowUp': if (nudge(0, 1)) e.preventDefault(); break;
    case 'ArrowDown': if (nudge(0, -1)) e.preventDefault(); break;
    case ',': setTime(S.time - loop); break;
    case '.': setTime(S.time + loop); break;
    case 'Home': setTime(0); break;
    case 'End': setTime(S.trace ? S.trace.endMs : 0); break;
    case 'r': case 'R': setUi({ rotation: (S.ui.rotation + 90) % 360 }); break;
    case 'f': case 'F': field.fit(); break;
    case 's': case 'S': setUi({ snap: SNAPS[(SNAPS.indexOf(S.ui.snap) + 1) % SNAPS.length] }); toast('Snap: ' + (S.ui.snap ? S.ui.snap + ' in' : 'off')); break;
    case 'm': case 'M': mirrorNow(); break;
    case 'g': case 'G': setUi({ ghost: !S.ui.ghost }); break;
    case 'e': case 'E': setUi({ explain: !S.ui.explain }); break;
    case 'n': case 'N': addStep('path'); break;
    case '[': if (S.doc.segments.length) select(Math.max(0, S.sel.seg - 1), -1); break;
    case ']': if (S.doc.segments.length) select(Math.min(S.doc.segments.length - 1, S.sel.seg + 1), -1); break;
    default: return;
  }
});

// The drop-a-file overlay is only for files dragged in from outside. Dragging something inside the
// page (a waypoint's handle, to reorder it) must not raise it.
const dragHasFiles = (e) => !!e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0;
window.addEventListener('dragover', (e) => { if (!dragHasFiles(e)) return; e.preventDefault(); document.body.classList.add('dropping'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', async (e) => {
  document.body.classList.remove('dropping');
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  for (const f of e.dataTransfer.files) {
    if (/^image\//.test(f.type)) { setUi({ bgImage: await readFile(f, true) }); toast('Field image set'); }
    else openText(await readFile(f), f.name);
  }
});

async function loadFromHash() {
  if (!/^#[pz]=/.test(location.hash)) return;
  try {
    const obj = await decodeShare(location.hash);
    if (obj) { loadDoc(fromPathFile(obj)); field.fit(); toast('Opened shared path "' + S.doc.name + '". Undo brings your previous path back.'); }
  } catch (e) { toast('Could not open the share link: ' + e.message, 'error'); }
  history.replaceState(null, '', location.pathname + location.search);
}
window.addEventListener('hashchange', loadFromHash);
loadFromHash();

updateTime();
robot.start();
// Handy for debugging from the console and for automated UI checks.
window.__app = { S, field, panels, robot, openText, exportDialog, javaImportDialog, loadDoc, mutate, select, setTime, setUi, undo, redo };
