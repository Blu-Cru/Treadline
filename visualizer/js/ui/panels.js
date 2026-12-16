// The two side panels: the list of steps on the left, and on the right the properties of the
// selected step (or the path when nothing is selected), warnings, and whatever Settings opens.
import { S, on, mutate, select, selectStart, setTime, setConfigValue, setUi, rowAt } from './store.js';
import { h, clear, fmtNum, pickFiles, download, toast, iconBtn, labelBtn, menu, segmented } from './dom.js';
import { icon } from './icons.js';
import { newSegment, parseRobotFile, parseFollowerFile, robotFileText, followerFileText, fileSafeName, mirrorDoc, javaName, uniqueName, pathNames, hasSequencing } from '../core/pathfile.js';
import { DEFAULT_CONFIG, DEFAULT_ROBOT, CONFIG_META, ROBOT_META, diffFromDefaults, withDefaults, AUTO_PERIOD_S } from '../core/defaults.js';

// A turn is one kind of step to the user; its properties choose a heading or a point to face.
export const TYPE_LABEL = { path: 'Path', turn: 'Turn', turnToPoint: 'Turn', wait: 'Wait', waitUntil: 'Wait until', event: 'Event' };
const TYPE_DESC = {
  path: 'Drive through a list of waypoints',
  turn: 'Turn in place to a heading',
  turnToPoint: 'Turn in place to face a spot on the field',
  wait: 'Stop for a set time',
  waitUntil: 'Stop until your code says go',
  event: 'Run a named action from your code',
};
const ADD_DESC = { ...TYPE_DESC, turn: 'Turn in place, to a heading or to face a point' };
// Waits and events are offered only with "Sequencing steps" switched on in Settings.
const STEP_TYPES = ['path', 'turn'], SEQUENCING_TYPES = ['wait', 'waitUntil', 'event'];
export const SEQUENCING_LABEL = 'Sequencing steps (waits, events, markers)';
/** What a step is called in lists and tooltips: a path by its name, the rest by their kind. */
export const stepTitle = (s) => (s.type === 'path' && s.name ? s.name : TYPE_LABEL[s.type]);

/** Number input that commits on change (blur / Enter). `k` is a stable key used to restore focus. */
export function numInput(k, value, onValue, opts) {
  opts = opts || {};
  const el = h('input.num', { type: 'number', value: String(value), step: opts.step === undefined ? 'any' : String(opts.step),
    min: opts.min, max: opts.max, title: opts.title, dataset: { k }, 'aria-label': opts.label || k });
  el.addEventListener('change', () => {
    let v = parseFloat(el.value);
    if (!isFinite(v)) { el.value = String(value); return; }
    if (opts.min !== undefined) v = Math.max(opts.min, v);
    if (opts.max !== undefined) v = Math.min(opts.max, v);
    onValue(v);
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); e.stopPropagation(); });
  return el;
}
export function textInput(k, value, onValue, opts) {
  const el = h('input.txt' + ((opts && opts.cls) || ''), { type: 'text', value, dataset: { k }, spellcheck: false, placeholder: (opts && opts.placeholder) || '', 'aria-label': (opts && opts.label) || k });
  el.addEventListener('change', () => onValue(el.value.trim()));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); e.stopPropagation(); });
  return el;
}
/** Label above a control. What used to be a sentence under it is the `tip`: a tooltip on the label and the control. */
export const field = (label, control, tip) => h('label.field', { title: tip }, h('span.field-label', null, label), control);
/** Like field(), for controls that are not a single input (a label element would steal their clicks). */
const group = (label, control, tip) => h('div.field', null, h('span.field-label', { title: tip }, label), control);
/** A number input with a small letter inside its left edge saying what it is: x, y. */
const xy = (letter, input) => h('label.xy', null, h('span', { 'aria-hidden': 'true' }, letter), input);

// The "More" group under a step's main settings. It stays as the user left it while they move between steps.
let moreOpen = false;
function moreGroup(...kids) {
  const d = h('details.more', { open: moreOpen }, h('summary', { dataset: { k: 'more' } }, icon('chevronRight', 16), 'More'), h('div.more-body', null, kids));
  d.addEventListener('toggle', () => { moreOpen = d.open; });
  return d;
}
const settingsLink = () => h('button.link', { type: 'button', onclick: () => setUi({ view: 'settings', rightCollapsed: false }) }, 'Settings');

function pathLength(res) {
  let len = 0;
  for (let i = 0; i < res.points.length - 1; i++) len += Math.hypot(res.points[i + 1][0] - res.points[i][0], res.points[i + 1][1] - res.points[i][1]);
  return len;
}
function stepSummary(s, res) {
  switch (s.type) {
    case 'path': return fmtNum(pathLength(res), 1) + ' in' + (s.direction !== 'auto' ? ' · ' + s.direction : '') + (s.smooth.mode !== 'none' ? ' · ' + (s.smooth.mode === 'fillet' ? 'rounded' : 'spline') : '');
    case 'turn': return 'to ' + fmtNum(s.heading, 1) + '°';
    case 'turnToPoint': return (s.reverse ? 'back at ' : 'face ') + '(' + fmtNum(s.x, 1) + ', ' + fmtNum(s.y, 1) + ')';
    case 'wait': return fmtNum(s.ms, 0) + ' ms';
    case 'waitUntil': return s.condition;
    case 'event': return s.name;
    default: return '';
  }
}

// ---------------------------------------------------------------------------------------------
// Step actions (also used by the keyboard shortcuts)
// ---------------------------------------------------------------------------------------------
/** Where the robot is when step `at` starts: the end of the last path before it, else the start pose. */
function cursorAt(at) {
  let cursor = [S.doc.startPose.x, S.doc.startPose.y];
  for (let k = 0; k < at; k++) { const raw = S.resolved.raw[k]; if (raw && raw.length) cursor = raw[raw.length - 1]; }
  return cursor;
}
export function addStep(type) {
  const d = S.doc;
  const at = S.sel.seg >= 0 ? S.sel.seg + 1 : d.segments.length;
  const cursor = cursorAt(at);
  let seg;
  const r2 = (v) => Math.round(v * 100) / 100;
  if (type === 'path') seg = newSegment('path', [r2(Math.max(-66, Math.min(66, cursor[0] + 18))), cursor[1]]);
  else if (type === 'turnToPoint') seg = newSegment(type, [r2(cursor[0] + 18), r2(cursor[1] + 18)]);
  else seg = newSegment(type);
  mutate((g) => { g.segments.splice(at, 0, seg); });
  if (S.ui.view !== 'props') setUi({ view: 'props' });
  select(at, -1);
}
function moveStep(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= S.doc.segments.length) return;
  mutate((g) => { const t = g.segments[i]; g.segments[i] = g.segments[j]; g.segments[j] = t; });
  select(j, -1);
}
function duplicateStep(i) { mutate((g) => { g.segments.splice(i + 1, 0, JSON.parse(JSON.stringify(g.segments[i]))); }); select(i + 1, -1); }
function deleteStep(i) { mutate((g) => { g.segments.splice(i, 1); }); select(Math.min(i, S.doc.segments.length - 1), -1); }
/** Rename path i. Whatever was typed becomes a Java identifier that no other path has. */
function renamePath(i, text) {
  const others = new Set(pathNames(S.doc).filter((n, k) => n && k !== i));
  const name = uniqueName(javaName(text) || S.doc.segments[i].name, others);
  mutate((g) => { g.segments[i].name = name; });
}
/** Switch a turn between "to a heading" and "face a point", keeping where it ends up pointing. */
function setTurnKind(i, kind) {
  const s = S.doc.segments[i], c = cursorAt(i), r2 = (v) => Math.round(v * 100) / 100;
  if (kind === s.type) return;
  let next;
  if (kind === 'turnToPoint') {
    const a = s.heading * Math.PI / 180;
    next = { type: 'turnToPoint', x: r2(c[0] + Math.cos(a) * 24), y: r2(c[1] + Math.sin(a) * 24), reverse: false, timeoutMs: s.timeoutMs };
  } else {
    let deg = Math.atan2(s.y - c[1], s.x - c[0]) * 180 / Math.PI + (s.reverse ? 180 : 0);
    while (deg > 180) deg -= 360;
    next = { type: 'turn', heading: Math.round(deg * 10) / 10 || 0, timeoutMs: s.timeoutMs };
  }
  mutate((g) => { g.segments[i] = next; });
}

function stepTime(s, inf, tr) {
  if (!inf) return null;
  if (inf.startMs === null) return h('span.step-time', { title: 'Never reached in the simulation' }, '–');
  if (s.type === 'event') return h('span.step-time', { title: 'Fires at this time' }, '@ ' + (inf.startMs / 1000).toFixed(1) + ' s');
  const dur = (inf.endMs === null ? tr.endMs : inf.endMs) - inf.startMs;
  return h('span.step-time', { title: 'Simulated time: ' + (dur / 1000).toFixed(2) + ' s, starting at ' + (inf.startMs / 1000).toFixed(2) + ' s' }, (dur / 1000).toFixed(1) + ' s');
}
/**
 * What is wrong with step i: tooltip text for the dot on its row, and whether the dot is red (a
 * collision or an error) or gold (a warning). Null when nothing is.
 */
function stepTrouble(s, i, inf) {
  const out = [];
  let bad = false;
  if (inf && inf.startMs === null) out.push('Never reached in the simulation.');
  else if (inf && (inf.cutOff || (inf.timedOut && s.type !== 'waitUntil'))) out.push('Timed out in the simulation.');
  if (inf && inf.cutOff) bad = true;
  for (const w of S.warnings) {
    if (w.segment !== i || w.level === 'info') continue;
    if (w.level === 'error') bad = true;
    const text = w.kind === 'collision' ? 'Collision: ' + w.message[0].toLowerCase() + w.message.slice(1) : w.message;
    if (!out.includes(text)) out.push(text);
  }
  return out.length ? { text: out.join(' '), bad } : null;
}

// What each kind of warning is called in the list.
const KIND_LABEL = { collision: 'Collision', timeout: 'Timeout', unfinished: 'Didn’t finish', unreached: 'Never reached',
  overtime: 'Too long', corner: 'Sharp corner', outside: 'Outside the field', short: 'Short leg', note: 'Note', problem: 'Problem' };
/** A step as the warnings list names it: a path by its name, any other step by what it does. */
function stepName(i) {
  const s = S.doc.segments[i];
  if (!s) return '';
  switch (s.type) {
    case 'path': return s.name || 'Path';
    case 'turn': return 'Turn to ' + fmtNum(s.heading, 1) + '°';
    case 'turnToPoint': return (s.reverse ? 'Turn its back to ' : 'Turn to face ') + '(' + fmtNum(s.x, 1) + ', ' + fmtNum(s.y, 1) + ')';
    default: return TYPE_LABEL[s.type] + ' ' + stepSummary(s, S.resolved.segments[i]);
  }
}

// ---------------------------------------------------------------------------------------------
// Left panel: the start pose, then the steps, one line each
// ---------------------------------------------------------------------------------------------
function renderSteps(body) {
  const d = S.doc, tr = S.trace, sp = d.startPose;
  const showProps = () => { if (S.ui.view !== 'props' || S.ui.rightCollapsed) setUi({ view: 'props', rightCollapsed: false }); };
  const rows = d.segments.map((s, i) => {
    const inf = tr ? tr.segInfo[i] : null;
    const trouble = stepTrouble(s, i, inf);
    return h('button.step' + (S.sel.seg === i ? '.sel' : ''), {
      type: 'button', dataset: { seg: String(i), k: 'step' + i }, 'aria-current': S.sel.seg === i ? 'true' : undefined,
      onclick: () => { showProps(); select(i, -1); },
      // Selecting leaves the playhead alone, so the field stays quiet while drawing. A double-click moves it here.
      ondblclick: () => { if (inf && inf.startMs !== null) setTime(inf.startMs); } },
      h('span.step-title' + (s.type === 'path' ? '.code' : ''), null, stepTitle(s)),
      s.type === 'path' ? null : h('span.step-sum', null, stepSummary(s, S.resolved.segments[i])),
      s.type === 'path' && s.direction === 'reverse' ? h('span.tag', { title: 'Driven in reverse' }, 'rev') : null,
      trouble ? h('i.flag' + (trouble.bad ? '' : '.mild'), { role: 'img', 'aria-label': trouble.text, dataset: { tip: trouble.text } }) : null,
      stepTime(s, inf, tr));
  });
  const startRow = h('button.step.start-row' + (S.sel.start ? '.sel' : ''), {
    type: 'button', dataset: { k: 'start' }, 'aria-current': S.sel.start ? 'true' : undefined,
    title: 'Where the robot starts: x, y in inches and heading. Select it to edit it.',
    onclick: () => { showProps(); selectStart(); setTime(0); } },
    h('span.step-title', null, 'Start'),
    h('span.step-time', null, fmtNum(sp.x, 1) + ', ' + fmtNum(sp.y, 1) + ', ' + fmtNum(sp.heading, 0) + '°'));
  const types = S.ui.sequencing ? [...STEP_TYPES, ...SEQUENCING_TYPES] : STEP_TYPES;
  const addBtn = h('button.add-step', { type: 'button', dataset: { k: 'addstep' }, onclick: () => menu(addBtn, types.map((t) => ({
    icon: t, label: TYPE_LABEL[t], desc: S.ui.sequencing ? ADD_DESC[t] : undefined, hint: t === 'path' ? 'N' : undefined, onclick: () => addStep(t) })), { label: 'Add step' }) },
  icon('plus'), h('span.lbl', null, 'Add step'));
  // A file or pasted code may hold steps the plain interface does not offer. They stay; say where their controls are.
  const hidden = !S.ui.sequencing && hasSequencing(d);
  // Native append() would print null as text, so drop the optional parts first.
  body.append(...[
    h('div.steps', null, startRow, rows),
    rows.length ? null : h('div.empty', null, 'Click the field to add a point.'),
    hidden ? h('p.seq-note', null, 'This file has waits, events or markers. To add or change them, switch on “Sequencing steps” in ', settingsLink(), '.') : null,
    h('div.steps', null, addBtn)].filter(Boolean));
}

// ---------------------------------------------------------------------------------------------
// Right panel: properties
// ---------------------------------------------------------------------------------------------
// The waypoint being dragged in the properties panel: which path, and which of its waypoints.
const wpDrag = { seg: -1, wp: -1 };
const clearDropMarks = (row) => { for (const r of row.parentNode.children) r.classList.remove('drop-above', 'drop-below'); };

function stepProps(s, i) {
  const set = (fn) => mutate((d) => fn(d.segments[i]));
  const K = 's' + i + '.';
  const timeout = () => field('Timeout (ms)', numInput(K + 'to', s.timeoutMs, (v) => set((g) => { g.timeoutMs = v; }), { min: 0, step: 100, label: 'Timeout ms' }), 'The step gives up and the next one starts after this long.');
  if (s.type === 'path') {
    const r2 = (v) => Math.round(v * 100) / 100;
    // Drag a waypoint's handle (the dots and its number) to move it to another place in the path.
    // Up and down arrows on the handle do the same from the keyboard.
    const moveWp = (from, to) => {
      to = Math.max(0, Math.min(s.waypoints.length - 1, to));
      if (from === to || from < 0) return;
      set((g) => { const [m] = g.waypoints.splice(from, 1); g.waypoints.splice(to, 0, m); });
      select(i, to);
    };
    const rows = s.waypoints.map((p, k) => h('div.wp-row' + (S.sel.wp === k ? '.sel' : ''), {
      onclick: (e) => { if (e.target.tagName !== 'INPUT' && !e.target.closest('button') && !e.target.closest('.grip')) select(i, k); },
      ondragover: (e) => {
        if (wpDrag.seg !== i) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        const row = e.currentTarget, r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
        clearDropMarks(row);
        row.classList.add(below ? 'drop-below' : 'drop-above');
      },
      ondrop: (e) => {
        if (wpDrag.seg !== i) return;
        e.preventDefault();
        const row = e.currentTarget, r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
        const from = wpDrag.wp;
        let to = below ? k + 1 : k;
        if (from < to) to--;
        wpDrag.seg = -1;
        clearDropMarks(row);
        moveWp(from, to);
      } },
      h('span.idx.grip', { draggable: true, tabIndex: 0, role: 'button', title: 'Drag to reorder (or press the up and down arrows)',
        'aria-label': 'Waypoint ' + (k + 1) + ': drag to reorder',
        ondragstart: (e) => { wpDrag.seg = i; wpDrag.wp = k; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(k)); e.currentTarget.parentNode.classList.add('dragging'); },
        ondragend: (e) => { wpDrag.seg = -1; const row = e.currentTarget.parentNode; if (row && row.parentNode) { clearDropMarks(row); row.classList.remove('dragging'); } },
        onkeydown: (e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault(); e.stopPropagation();
          moveWp(k, k + (e.key === 'ArrowUp' ? -1 : 1));
        } }, icon('grip', 16), String(k + 1)),
      xy('x', numInput(K + 'w' + k + 'x', p[0], (v) => set((g) => { g.waypoints[k][0] = v; }), { label: 'Waypoint ' + (k + 1) + ' x', title: 'x, inches' })),
      xy('y', numInput(K + 'w' + k + 'y', p[1], (v) => set((g) => { g.waypoints[k][1] = v; }), { label: 'Waypoint ' + (k + 1) + ' y', title: 'y, inches' })),
      iconBtn('close', 'Remove this waypoint', () => { set((g) => { g.waypoints.splice(k, 1); }); select(i, -1); }, { cls: '.sm.quiet.danger', disabled: s.waypoints.length <= 1, size: 16 })));
    // After the selected waypoint (halfway to the next one), or past the end.
    const addPoint = () => {
      const k = S.sel.wp >= 0 && S.sel.wp < s.waypoints.length ? S.sel.wp : s.waypoints.length - 1;
      const p = s.waypoints[k], nx = s.waypoints[k + 1];
      const np = nx ? [(p[0] + nx[0]) / 2, (p[1] + nx[1]) / 2] : [p[0] + 6, p[1]];
      set((g) => { g.waypoints.splice(k + 1, 0, np.map(r2)); }); select(i, k + 1);
    };
    const startRow = s.start
      ? h('div.field', null, h('span.field-label', { title: 'This path starts at its own point, not where the path before it ended.' }, 'Starts at'),
        h('div.wp-row', null,
          xy('x', numInput(K + 'sx', s.start[0], (v) => set((g) => { g.start[0] = v; }), { label: 'Path start x', title: 'x, inches' })),
          xy('y', numInput(K + 'sy', s.start[1], (v) => set((g) => { g.start[1] = v; }), { label: 'Path start y', title: 'y, inches' })),
          h('button.small.flat', { type: 'button', dataset: { k: K + 'link', tip: 'Join the start back to where the previous step ended' }, onclick: () => set((g) => { g.start = null; }) }, 'Link')))
      : h('div.row.between', null, h('span.muted', null, 'Starts where the last path ended'),
        h('button.small.flat', { type: 'button', dataset: { k: K + 'link', tip: 'Give this path its own start point' }, onclick: () => {
          const raw = S.resolved.raw[i]; set((g) => { g.start = [raw[0][0], raw[0][1]]; });
        } }, 'Unlink'));
    const nMarkers = s.markers.length;
    const nOut = S.resolved.segments[i].points.length;
    return [
      h('div.sect', null,
        field('Name', textInput(K + 'name', s.name || '', (v) => renamePath(i, v), { label: 'Path name', cls: '.code' }), 'What this path and its end point are called in the exported Java.'),
        group('Direction', segmented(K + 'dir', s.direction, [
          ['auto', 'Auto', 'Backs up on its own when the goal is behind the robot'],
          ['forward', 'Forward', 'Always drives nose first'],
          ['reverse', 'Reverse', 'Always drives backwards']], (v) => set((g) => { g.direction = v; }), 'Direction')),
        group('Corners', segmented(K + 'sm', s.smooth.mode, [
          ['none', 'Sharp', 'The robot follows the waypoints exactly as drawn'],
          ['fillet', 'Rounded', 'Each corner becomes an arc (a fillet) of the radius you set'],
          ['spline', 'Spline', 'A smooth curve through every waypoint']], (v) => set((g) => { g.smooth.mode = v; }), 'Corner smoothing')),
        s.smooth.mode === 'fillet' ? h('div.grid3', null,
          field('Radius (in)', numInput(K + 'sr', s.smooth.radius, (v) => set((g) => { g.smooth.radius = v; }), { min: 0, step: 1, label: 'Corner radius' }))) : null,
        h('div.field', null,
          h('span.field-label', { title: 'x and y in inches, in the order they are driven. ' + nOut + ' points are exported' + (s.smooth.mode === 'none' ? '.' : ' once the corners are smoothed.') }, 'Waypoints'),
          h('div.wps', null, rows),
          labelBtn('plus', 'Add point', addPoint, { cls: '.add-step', tip: 'After the selected waypoint, or at the end. Clicking the field does the same.' }))),
      moreGroup(startRow, h('div.grid3', null,
        timeout(),
        field('Max power', numInput(K + 'mp', s.maxPower, (v) => set((g) => { g.maxPower = v; }), { min: 0.05, max: 1, step: 0.05, label: 'Max power' }), 'Caps the wheel power on this path, from 0.05 to 1.'))),
      S.ui.sequencing ? h('div.sect.markers', null,
        h('div.sect-head', null, h('h3', { title: 'A marker runs a named action partway along the path, without stopping.' }, 'Markers'),
          labelBtn('plus', 'Add marker', () => set((g) => { g.markers.push({ at: 0.5, name: 'marker' }); }), { cls: '.small.flat' })),
        s.markers.map((m, k) => h('div.row', null,
          numInput(K + 'm' + k + 'a', m.at, (v) => set((g) => { g.markers[k].at = v; }), { min: 0, max: 1, step: 0.05, label: 'Marker position, 0 to 1', title: 'Where along the path it fires: 0 is the start, 1 the end' }),
          textInput(K + 'm' + k + 'n', m.name, (v) => set((g) => { g.markers[k].name = v || 'marker'; }), { label: 'Marker name' }),
          iconBtn('close', 'Delete marker', () => set((g) => { g.markers.splice(k, 1); }), { cls: '.sm.danger', size: 16 }))))
        : nMarkers ? h('div.sect', null, h('p.seq-note.flat', null, 'This path has ' + nMarkers + (nMarkers === 1 ? ' marker (' : ' markers (') + s.markers.map((m) => m.name).join(', ')
          + '). To change ' + (nMarkers === 1 ? 'it' : 'them') + ', switch on “Sequencing steps” in ', settingsLink(), '.')) : null];
  }
  if (s.type === 'turn' || s.type === 'turnToPoint') {
    const kind = segmented(K + 'kind', s.type, [['turn', 'To a heading'], ['turnToPoint', 'Face a point', 'Drag the crosshair on the field. The heading is worked out when the turn starts.']], (v) => setTurnKind(i, v), 'Turn to a heading or face a point');
    return [s.type === 'turn'
      ? h('div.sect', null, kind,
        h('div.grid3', null, field('Heading (°)', numInput(K + 'h', s.heading, (v) => set((g) => { g.heading = v; }), { step: 5, label: 'Heading' }), '0° faces +x and angles grow counter-clockwise.')))
      : h('div.sect', null, kind,
        h('div.grid3', null,
          field('x (in)', numInput(K + 'x', s.x, (v) => set((g) => { g.x = v; }), { label: 'Target x' }), 'You can also drag the crosshair on the field.'),
          field('y (in)', numInput(K + 'y', s.y, (v) => set((g) => { g.y = v; }), { label: 'Target y' }), 'You can also drag the crosshair on the field.')),
        h('label.check', null, h('input', { type: 'checkbox', checked: !!s.reverse, dataset: { k: K + 'rev' }, onchange: (e) => set((g) => { g.reverse = e.target.checked; }) }), h('span', null, 'Point the back of the robot at it'))),
    moreGroup(h('div.grid3', null, timeout()))];
  }
  if (s.type === 'wait') return [h('div.sect', null, h('div.grid3', null,
    field('Duration (ms)', numInput(K + 'ms', s.ms, (v) => set((g) => { g.ms = v; }), { min: 0, step: 50, label: 'Duration ms' }))))];
  if (s.type === 'waitUntil') return [h('div.sect', null,
    field('Condition name', textInput(K + 'c', s.condition, (v) => set((g) => { g.condition = v || 'condition'; }), { label: 'Condition name' }), 'Bound in Java with chain.when("name", () -> ...)'),
    h('div.grid3', null, timeout(),
      field('Sim time (ms)', numInput(K + 'sim', s.simMs, (v) => set((g) => { g.simMs = v; }), { min: 0, step: 50, label: 'Simulated time ms' }), 'How long the condition takes in the simulation')))];
  if (s.type === 'event') return [h('div.sect', null,
    field('Event name', textInput(K + 'n', s.name, (v) => set((g) => { g.name = v || 'event'; }), { label: 'Event name' }), 'Bound in Java with chain.on("name", () -> ...). It takes no time: it fires, then the chain moves on in the same loop.'))];
  return [];
}

/** The buttons for a selected step, shown in the panel header: the step menu, then delete. */
function stepActions(i) {
  const n = S.doc.segments.length;
  const moreBtn = iconBtn('more', 'Move, duplicate or deselect this step', () => menu(moreBtn, [
    { icon: 'up', label: 'Move up', disabled: i === 0, onclick: () => moveStep(i, -1) },
    { icon: 'down', label: 'Move down', disabled: i === n - 1, onclick: () => moveStep(i, 1) },
    { icon: 'duplicate', label: 'Duplicate', onclick: () => duplicateStep(i) },
    'sep',
    { icon: 'close', label: 'Deselect', hint: 'Esc', onclick: () => select(-1, -1) },
  ], { align: 'end', label: 'Step actions' }), { cls: '.sm', key: 'stepmore' });
  return [moreBtn, iconBtn('trash', 'Delete step (Delete)', () => deleteStep(i), { cls: '.sm.danger', key: 'stepdel' })];
}
function renderStep(body, i) {
  body.append(...stepProps(S.doc.segments[i], i).filter(Boolean));
}

function renderStart(body) {
  const sp = S.doc.startPose;
  body.append(h('div.sect', null, h('div.grid3', null,
    field('x (in)', numInput('sp.x', sp.x, (v) => mutate((g) => { g.startPose.x = v; }), { label: 'Start x' }), 'You can also drag the start dot on the field.'),
    field('y (in)', numInput('sp.y', sp.y, (v) => mutate((g) => { g.startPose.y = v; }), { label: 'Start y' }), 'You can also drag the start dot on the field.'),
    field('Heading (°)', numInput('sp.h', sp.heading, (v) => mutate((g) => { g.startPose.heading = v; }), { step: 5, label: 'Start heading' }), '0 faces +x, counter-clockwise positive. You can also drag the knob on the field (Shift: 15° steps).'))));
}

function renderOverview(body) {
  const d = S.doc, tr = S.trace;
  const total = tr ? (tr.finishedMs !== null ? tr.finishedMs : tr.endMs) : 0;
  const over = total > AUTO_PERIOD_S * 1000;
  let dist = 0;
  S.resolved.segments.forEach((r) => { if (r.type === 'path') dist += pathLength(r); });
  const nPaths = d.segments.filter((s) => s.type === 'path').length;
  const other = d.alliance === 'red' ? 'blue' : 'red';
  const none = !d.segments.length; // nothing drawn yet: nothing to sum up
  const fact = (k, v, tip, bad) => h('div.fact', { title: tip }, h('span.muted', null, k), h('span.mono' + (bad ? '.bad' : ''), null, v));
  body.append(...[
    h('div.sect', null,
      h('div.facts', null, none ? null : [
        fact('Time', (total / 1000).toFixed(1) + ' s' + (tr && tr.finishedMs === null ? '+' : ''), over ? 'Over the ' + AUTO_PERIOD_S + ' s autonomous period' : 'Simulated time, of the ' + AUTO_PERIOD_S + ' s autonomous period', over),
        fact('Paths', String(nPaths)),
        fact('Distance', fmtNum(dist, 0) + ' in', 'Total length of the paths')],
        h('div.fact', null, h('span.muted', null, 'Alliance'),
          h('span.alliance.' + d.alliance, null, h('i'), d.alliance),
          h('button.small.flat', { type: 'button', dataset: { k: 'mirror', tip: 'Flip every path to the ' + other + ' alliance (M)' }, onclick: () => { mutate((g) => { Object.assign(g, mirrorDoc(g)); }); toast('Mirrored to the ' + S.doc.alliance + ' alliance'); } }, 'Mirror'))),
      none ? null : h('p.muted.small', null, 'Pick a path to edit it, or click the field to start a new one. ', h('kbd', null, '?'), ' lists the shortcuts.'))].filter(Boolean));
}

/** Follower gains or robot profile as an editable list. */
function renderTable(body, kind) {
  const isCfg = kind === 'config';
  const defaults = isCfg ? DEFAULT_CONFIG : DEFAULT_ROBOT, meta = isCfg ? CONFIG_META : ROBOT_META;
  const full = withDefaults(defaults, S.doc[kind]);
  const rows = meta.map(([key, unit, desc, step]) => {
    const changed = full[key] !== defaults[key];
    const control = unit === 'bool'
      ? h('input', { type: 'checkbox', checked: full[key], 'aria-label': key, dataset: { k: kind + '.' + key }, onchange: (e) => setConfigValue(kind, key, e.target.checked) })
      : numInput(kind + '.' + key, full[key], (v) => setConfigValue(kind, key, v), { step, label: key });
    return h('div.cfg-row' + (changed ? '.changed' : ''), { title: 'Default ' + defaults[key] },
      h('div.cfg-key', null, h('span.cfg-desc', null, desc), h('span.cfg-code', null, h('code', null, key), unit && unit !== 'bool' ? ' · ' + unit : '')),
      h('div.cfg-val', null, control,
        changed ? iconBtn('reset', 'Reset to ' + defaults[key], () => setConfigValue(kind, key, defaults[key]), { cls: '.sm' }) : h('span.cfg-pad')));
  });
  const importFile = async () => {
    const files = await pickFiles('.json,application/json');
    if (!files.length) return;
    try {
      if (isCfg) { const v = parseFollowerFile(files[0].text, defaults); mutate((d) => { d.config = diffFromDefaults(defaults, withDefaults(defaults, { ...d.config, ...v })); }); toast('Imported ' + Object.keys(v).length + ' gains from ' + files[0].name); }
      else { const r = parseRobotFile(files[0].text, defaults); mutate((d) => { d.robot = diffFromDefaults(defaults, withDefaults(defaults, { ...d.robot, ...r.values })); }); toast('Imported robot profile' + (r.name ? ' "' + r.name + '"' : '')); }
    } catch (e) { toast(e.message, 'error'); }
  };
  body.append(
    h('div.sect', null,
      h('p.muted', null, isCfg
        ? 'The controller’s numbers. Defaults are 6417’s tuned values. A change re-runs the simulation straight away and is saved in the path file.'
        : 'The simulated robot. Defaults are estimates for 6417’s 45 lb tank drive. Import the robot.json that the on-robot tuner saves to use your own.'),
      h('div.row.wrap', null,
        labelBtn('upload', 'Import ' + (isCfg ? 'follower.json' : 'robot.json'), importFile, { cls: '.small' }),
        labelBtn('download', 'Export', () => download(isCfg ? 'follower.json' : 'robot.json', isCfg ? followerFileText(full) : robotFileText(full, fileSafeName(S.doc.name))), { cls: '.small' }),
        labelBtn('reset', 'Reset all', () => mutate((d) => { d[kind] = {}; }), { cls: '.small', disabled: !Object.keys(S.doc[kind] || {}).length }))),
    h('div.cfg', null, rows));
}

function renderWarnings(body) {
  const W = S.warnings;
  const word = { error: 'Problem', warn: 'Warning', info: 'Note' };
  const detect = S.ui.collisions !== false;
  body.append(h('div.sect', null,
    h('p.muted', null, 'Checked against the simulated run: '
      + (detect ? 'where the robot hits a field element or the wall, ' : '') + 'timeouts, and corners a tank drive has to pivot through. Click one to jump to it.'),
    detect ? null : h('p.muted', null, 'Collision detection is off. ',
      h('button.link', { type: 'button', dataset: { k: 'collideon' }, onclick: () => setUi({ collisions: true }) }, 'Turn it on'), '.')));
  if (!W.length) { body.append(h('div.sect', null, h('div.good-line', null, icon('checkCircle'), 'No problems found.'))); return; }
  body.append(h('div.warns', null, W.map((w) => {
    const name = w.segment >= 0 ? stepName(w.segment) : '';
    return h('button.warn.' + w.level, { type: 'button', onclick: () => {
      if (w.segment >= 0 && S.doc.segments[w.segment]) select(w.segment, -1);
      if (w.t !== null && w.t !== undefined) setTime(w.t);
    } }, h('span.wl', null, KIND_LABEL[w.kind] || word[w.level], name ? [' · ', h('span.wn', null, name)] : null), h('span.wm', null, w.message));
  })));
}

// ---------------------------------------------------------------------------------------------
/**
 * `extra` adds right-panel views: { id: { title, back (view id, optional), render(body) } }.
 * A view may set `live: true` to say it updates its own DOM and should not be rebuilt on every event.
 */
export function createPanels(leftEl, rightEl, extra) {
  const VIEWS = {
    warnings: { title: 'Warnings', render: renderWarnings },
    gains: { title: 'Follower gains', back: 'settings', render: (b) => renderTable(b, 'config') },
    profile: { title: 'Robot profile', back: 'settings', render: (b) => renderTable(b, 'robot') },
    ...extra,
  };
  const leftBody = h('div.panel-body'), rightBody = h('div.panel-body');
  const leftHead = h('div.panel-head'), rightHead = h('div.panel-head');
  leftEl.append(leftHead, leftBody); rightEl.append(rightHead, rightBody);
  let pending = false, lastView = null;

  function keep(body, fn) {
    const active = document.activeElement;
    const key = active && body.contains(active) && active.dataset ? active.dataset.k : null;
    const scroll = body.scrollTop;
    clear(body);
    fn();
    body.scrollTop = scroll;
    if (key) { const el = body.querySelector('[data-k="' + key + '"]'); if (el) { el.focus({ preventScroll: true }); if (el.select && el.tagName === 'INPUT' && el.type !== 'checkbox') el.select(); } }
  }

  function renderLeft() {
    document.body.classList.toggle('left-collapsed', !!S.ui.leftCollapsed);
    clear(leftHead).append(
      h('h2', null, 'Steps'),
      iconBtn('panelLeft', S.ui.leftCollapsed ? 'Show the steps panel' : 'Hide the steps panel', () => setUi({ leftCollapsed: !S.ui.leftCollapsed }), { key: 'lcol', tipSide: S.ui.leftCollapsed ? 'right' : undefined }));
    keep(leftBody, () => renderSteps(leftBody));
  }
  function renderRight() {
    document.body.classList.toggle('right-collapsed', !!S.ui.rightCollapsed);
    let view = S.ui.view;
    if (view !== 'props' && !VIEWS[view]) view = S.ui.view = 'props';
    const collapse = iconBtn('panelRight', S.ui.rightCollapsed ? 'Show this panel' : 'Hide this panel', () => setUi({ rightCollapsed: !S.ui.rightCollapsed }), { key: 'rcol' });
    clear(rightHead);
    if (view === 'props') {
      const i = S.sel.seg, has = i >= 0 && S.doc.segments[i];
      // The header names what is selected and holds its actions: the step menu and delete.
      rightHead.append(h('h2', null, has ? TYPE_LABEL[S.doc.segments[i].type] : S.sel.start ? 'Start' : 'Overview'),
        ...(has ? stepActions(i) : []), collapse);
      if (view !== lastView) rightBody.scrollTop = 0;
      keep(rightBody, () => { if (has) renderStep(rightBody, i); else if (S.sel.start) renderStart(rightBody); else renderOverview(rightBody); });
    } else {
      const v = VIEWS[view];
      rightHead.append(...[
        v.back ? iconBtn('chevronLeft', 'Back to ' + VIEWS[v.back].title, () => setUi({ view: v.back }), { key: 'back' }) : null,
        h('h2', null, v.title),
        iconBtn('close', 'Close and go back to properties', () => setUi({ view: 'props' }), { key: 'closeview' }),
        S.ui.rightCollapsed ? collapse : null].filter(Boolean));
      if (view !== lastView) { clear(rightBody); rightBody.scrollTop = 0; }
      keep(rightBody, () => v.render(rightBody));
    }
    lastView = view;
    rightBody.dataset.view = view;
  }
  function renderNow() { pending = false; renderLeft(); renderRight(); markNow(); }
  function render() { if (!pending) { pending = true; setTimeout(renderNow, 0); } }

  // A quiet marker on the step the playhead is in.
  function markNow() {
    const tr = S.trace, r = tr ? rowAt(S.time) : -1;
    const cur = r >= 0 && S.time > 0 ? tr.seg[r] : -1;
    for (const el of leftBody.querySelectorAll('.step')) el.classList.toggle('now', Number(el.dataset.seg) === cur);
  }
  on('time', markNow);
  on('doc', render); on('ui', render); on('log', render); on('tune', render); on('remote', render);
  on('sel', () => {
    render();
    setTimeout(() => { const el = leftBody.querySelector('.step.sel'); if (el) el.scrollIntoView({ block: 'nearest' }); }, 30);
  });
  renderNow();
  return { render, renderNow };
}
