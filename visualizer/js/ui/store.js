// Application state: the document, undo/redo, autosave, derived simulation. UI modules subscribe.
import { DEFAULT_CONFIG, DEFAULT_ROBOT, withDefaults, diffFromDefaults } from '../core/defaults.js';
import { resolveDoc, mirrorDoc, cloneDoc, newDoc, toPathFile, fromPathFile, pathNames } from '../core/pathfile.js';
import { simulate } from '../core/sim.js';
import { computeWarnings, findCollisions } from '../core/collision.js';
import { setField } from '../core/field.js';
import { firstDoc } from '../core/examples.js';

const STORAGE_KEY = 'blucru-pathing-visualizer.v1';
const UNDO_LIMIT = 200;

const listeners = {};
export function on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); }
export function emit(evt, arg) { for (const fn of listeners[evt] || []) fn(arg); }

export const S = {
  doc: newDoc(),
  // seg: index, or -1 for none; wp: waypoint index in that path, -1 none; start: the start pose is selected (seg is -1)
  sel: { seg: -1, wp: -1, start: false },
  // view: what the right panel shows ('props', 'warnings', 'remote', 'settings', 'gains', 'profile', 'field', 'log', 'tune').
  ui: { snap: 1, rotation: 0, ghost: false, explain: false, speed: 1, schematic: true, bgOpacity: 0.8, bgImage: null,
    view: 'props', charts: false, leftCollapsed: false, rightCollapsed: false, liveOnField: true,
    sequencing: false,           // Settings switch: offer waits, events and markers (off: paths and turns only)
    fieldLabels: false,          // field "more" menu: zone names, axes, wall coordinates and the fine grid
    collisions: true,            // collision detection: red where the robot hits a field element or the wall
    exportTarget: 'library' },   // "Points and paths" export: 'library' or 'sixwheel'
  resolved: null, mirrored: null, cfg: null, robot: null, trace: null, warnings: [], collisions: [],
  time: 0, playing: false,
  log: null, logOffset: 0,
  live: null,                    // robot connection: { fresh, pose, path, x, y } while a robot is connected (see ui/robot.js)
  simMs: 0,
};

let undoStack = [], redoStack = [];
const snap = () => JSON.stringify(S.doc);

function safeRobot(r) {
  const out = { ...r };
  out.loopMs = Math.min(200, Math.max(1, Math.round(out.loopMs) || 20));
  out.trackWidth = Math.max(1, out.trackWidth);
  out.tau = Math.max(0.001, out.tau);
  out.tauCoast = Math.max(0.001, out.tauCoast);
  out.vMax = Math.max(0, out.vMax);
  out.staticPower = Math.min(0.95, Math.max(0, out.staticPower));
  out.length = Math.max(1, out.length); out.width = Math.max(1, out.width);
  return out;
}

export function recompute() {
  const t0 = performance.now();
  // Every path in the editor has a name that is a valid, unique Java identifier.
  const names = pathNames(S.doc);
  S.doc.segments.forEach((s, i) => { if (s.type === 'path' && s.name !== names[i]) s.name = names[i]; });
  setField(S.doc.field);   // goals, walls and obstacles come from the path's field
  S.cfg = withDefaults(DEFAULT_CONFIG, S.doc.config);
  S.robot = safeRobot(withDefaults(DEFAULT_ROBOT, S.doc.robot));
  S.resolved = resolveDoc(S.doc);
  S.mirrored = S.ui.ghost ? resolveDoc(mirrorDoc(S.doc)) : null;
  try {
    S.trace = simulate(S.resolved, S.cfg, S.robot, { maxMs: 60000, coastMs: 1500 });
    S.collisions = S.ui.collisions === false ? [] : findCollisions(S.resolved, S.trace, S.robot);
    S.warnings = computeWarnings(S.resolved, S.trace, S.robot, S.cfg, { collisions: S.collisions });
  } catch (e) {
    console.error(e);
    S.trace = null; S.collisions = [];
    S.warnings = [{ level: 'error', message: 'Simulation failed: ' + e.message, segment: -1, t: null }];
  }
  S.simMs = performance.now() - t0;
  if (S.trace && S.time > S.trace.endMs) S.time = S.trace.endMs;
  if (S.sel.seg >= S.doc.segments.length) S.sel = { seg: S.doc.segments.length - 1, wp: -1 };
}

let saveTimer = null;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const data = { doc: S.doc, ui: S.ui };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
    catch (e) { // most likely the background image is too big: save without it
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ doc: S.doc, ui: { ...S.ui, bgImage: null } })); } catch (e2) { /* private mode */ }
    }
  }, 250);
}

/** Change the document. opts.commit === false while dragging (call commit() at the end). */
export function mutate(fn, opts) {
  fn(S.doc);
  recompute();
  if (!opts || opts.commit !== false) commit();
  emit('doc');
}
export function commit() {
  const s = snap();
  if (undoStack[undoStack.length - 1] !== s) {
    undoStack.push(s);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack = [];
  }
  autosave();
  emit('history');
}
export function undo() {
  if (undoStack.length < 2) return false;
  redoStack.push(undoStack.pop());
  S.doc = JSON.parse(undoStack[undoStack.length - 1]);
  recompute(); autosave(); emit('doc'); emit('history');
  return true;
}
export function redo() {
  if (!redoStack.length) return false;
  const s = redoStack.pop();
  undoStack.push(s);
  S.doc = JSON.parse(s);
  recompute(); autosave(); emit('doc'); emit('history');
  return true;
}
export const canUndo = () => undoStack.length > 1;
export const canRedo = () => redoStack.length > 0;

/** Replace the whole document (open / import / example). Undo brings the old one back. */
export function loadDoc(doc) {
  S.doc = cloneDoc(doc);
  S.sel = { seg: S.doc.segments.length ? 0 : -1, wp: -1 };
  S.time = 0; S.playing = false;
  recompute(); commit(); emit('doc'); emit('time');
}

export function setUi(patch) {
  Object.assign(S.ui, patch);
  if ('ghost' in patch || 'collisions' in patch) recompute();
  autosave();
  emit('ui');
}
export function select(seg, wp) {
  S.sel = { seg, wp: wp === undefined ? -1 : wp, start: false };
  emit('sel');
}
/** Select the start pose: it is edited in the properties panel like a step. */
export function selectStart() {
  S.sel = { seg: -1, wp: -1, start: true };
  emit('sel');
}
export function setTime(t, keepPlaying) {
  const end = S.trace ? S.trace.endMs : 0;
  S.time = Math.min(end, Math.max(0, t));
  if (!keepPlaying) S.playing = false;
  emit('time');
}
export function setConfigValue(kind, key, value) {
  mutate((d) => {
    const defaults = kind === 'config' ? DEFAULT_CONFIG : DEFAULT_ROBOT;
    const full = withDefaults(defaults, d[kind]);
    full[key] = value;
    d[kind] = diffFromDefaults(defaults, full);
  });
}

export function init() {
  let restored = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.doc && Array.isArray(data.doc.segments)) {
        // Round-trip through the path-file reader so a damaged autosave cannot break the app.
        S.doc = fromPathFile(toPathFile(data.doc));
        Object.assign(S.ui, data.ui || {});
        delete S.ui.tab;       // older autosaves
        S.ui.view = 'props';   // always start on the plain editor
        restored = true;
      }
    }
  } catch (e) { console.warn('Autosave could not be restored', e); }
  if (!restored) S.doc = firstDoc(); // 6417's BIOBUZZ example path; more examples are under File
  S.sel = { seg: S.doc.segments.length ? 0 : -1, wp: -1 };
  recompute();
  undoStack = [snap()];
  redoStack = [];
}

/** Row index in the trace at time t (ms). */
export function rowAt(t) {
  const tr = S.trace;
  if (!tr || !tr.n) return -1;
  return Math.max(0, Math.min(tr.n - 1, Math.floor(t / tr.loopMs)));
}
/** Interpolated robot pose at time t. */
export function poseAt(t) {
  const tr = S.trace;
  const i = rowAt(t);
  if (i < 0) return null;
  const j = Math.min(tr.n - 1, i + 1);
  const u = j === i ? 0 : Math.min(1, Math.max(0, (t - tr.t[i]) / (tr.t[j] - tr.t[i])));
  let dh = tr.h[j] - tr.h[i];
  while (dh > 180) dh -= 360;
  while (dh <= -180) dh += 360;
  return { x: tr.x[i] + (tr.x[j] - tr.x[i]) * u, y: tr.y[i] + (tr.y[j] - tr.y[i]) * u, h: tr.h[i] + dh * u, i };
}
