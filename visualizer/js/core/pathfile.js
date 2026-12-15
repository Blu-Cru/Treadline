// Editor document model <-> path file (SPEC 6.1), resolving, mirroring. No DOM.
//
// Editor document:
//   { name, alliance: 'blue'|'red', startPose: {x, y, heading(deg)}, segments: [...],
//     config: {partial 4.1 overrides}, robot: {partial 5 overrides} }
// Editor path segment:
//   { type:'path', name (optional), start: null | [x,y], waypoints: [[x,y],...], smooth: {mode, radius},
//     direction, timeoutMs, maxPower, markers: [{at, name}] }
//   start === null means "starts where the previous path ended" (or at the start pose).
//   name is what the path is called in exported Java. It lives in the file's "editor" block.
// Other segment types are stored exactly as in the path file.
import { DEFAULT_TIMEOUT_MS } from './defaults.js';
import { smoothPoints, round3 } from './smoothing.js';

export const FORMAT = 'blucru-path';
export const ROBOT_FORMAT = 'blucru-robot';
export const FOLLOWER_FORMAT = 'blucru-follower-config';
export const SEGMENT_TYPES = ['path', 'turn', 'turnToPoint', 'wait', 'waitUntil', 'event'];

export function newDoc() {
  return {
    name: 'untitled', alliance: 'blue',
    startPose: { x: -53.66, y: -51.5, heading: 49.8 },
    segments: [], config: {}, robot: {},
  };
}

export function newSegment(type, at, name) {
  switch (type) {
    case 'path': return { type, ...(name ? { name } : {}), start: null, waypoints: at ? [at] : [], smooth: { mode: 'none', radius: 6 },
      direction: 'auto', timeoutMs: DEFAULT_TIMEOUT_MS, maxPower: 1, markers: [] };
    case 'turn': return { type, heading: 0, timeoutMs: 1000 };
    case 'turnToPoint': return { type, x: at ? at[0] : 0, y: at ? at[1] : 0, reverse: false, timeoutMs: 1000 };
    case 'wait': return { type, ms: 500 };
    case 'waitUntil': return { type, condition: 'condition', timeoutMs: 2000, simMs: 0 };
    case 'event': return { type, name: 'event' };
    default: throw new Error('Unknown segment type ' + type);
  }
}

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

const JAVA_WORDS = new Set(('abstract assert boolean break byte case catch char class const continue default do double else enum '
  + 'extends final finally float for goto if implements import instanceof int interface long native new package private protected '
  + 'public return short static strictfp super switch synchronized this throw throws transient try void volatile while '
  + 'true false null var').split(' '));

/** Any text as a Java identifier: words are joined in camelCase, other characters dropped. '' when nothing usable is left. */
export function javaName(text) {
  const parts = String(text === undefined || text === null ? '' : text).split(/[^A-Za-z0-9_]+/).filter(Boolean);
  let s = parts.map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join('');
  if (!s || /^_+$/.test(s)) return '';
  if (/^[0-9]/.test(s)) s = 'path' + s;
  if (JAVA_WORDS.has(s)) s += 'Path';
  return s;
}

/** `base`, or base2, base3... if it is in the set `taken`. */
export function uniqueName(base, taken) {
  let n = base;
  for (let k = 2; taken.has(n); k++) n = base + k;
  return n;
}

/**
 * The name of every step (null for steps that are not paths). A path's own name is made a valid
 * Java identifier and unique; a path with no name gets the first free one of path1, path2, ...
 */
export function pathNames(doc) {
  const used = new Set(), out = doc.segments.map(() => null);
  doc.segments.forEach((s, i) => {
    const n = s && s.type === 'path' ? javaName(s.name) : '';
    if (n) { out[i] = uniqueName(n, used); used.add(out[i]); }
  });
  let k = 1;
  doc.segments.forEach((s, i) => {
    if (!s || s.type !== 'path' || out[i]) return;
    while (used.has('path' + k)) k++;
    out[i] = 'path' + k; used.add(out[i]);
  });
  return out;
}

/** Does the doc use the steps the plain interface leaves out (waits, events, markers)? */
export function hasSequencing(doc) {
  return doc.segments.some((s) => s.type === 'wait' || s.type === 'waitUntil' || s.type === 'event'
    || (s.type === 'path' && s.markers && s.markers.length > 0));
}
const samePt = (a, b) => Math.abs(a[0] - b[0]) < 0.0051 && Math.abs(a[1] - b[1]) < 0.0051;

/**
 * Resolve the editor doc into the exact chain the robot runs.
 * Returns { startPose, segments (path-file shape, with points), raw: per-segment raw waypoint
 * list including the start point (null for non-path), issues: [{index, message}] }.
 */
export function resolveDoc(doc) {
  const sp = { x: num(doc.startPose.x, 0), y: num(doc.startPose.y, 0), heading: num(doc.startPose.heading, 0) };
  let cursor = [sp.x, sp.y];
  const segments = [], raw = [], issues = [];
  doc.segments.forEach((s, index) => {
    if (s.type === 'path') {
      const start = s.start ? [s.start[0], s.start[1]] : cursor;
      const rawPts = [start, ...s.waypoints];
      const points = smoothPoints(rawPts, s.smooth);
      raw.push(rawPts);
      if (points.length < 2) issues.push({ index, message: 'Path has no length (add a waypoint away from its start).' });
      segments.push({
        type: 'path', points,
        direction: s.direction || 'auto',
        timeoutMs: num(s.timeoutMs, DEFAULT_TIMEOUT_MS),
        maxPower: num(s.maxPower, 1),
        markers: (s.markers || []).map((m) => ({ at: num(m.at, 0), name: String(m.name || '') })),
      });
      if (rawPts.length) cursor = rawPts[rawPts.length - 1];
    } else {
      raw.push(null);
      segments.push(cleanSimple(s));
    }
  });
  return { startPose: sp, segments, raw, issues };
}

function cleanSimple(s) {
  switch (s.type) {
    case 'turn': return { type: 'turn', heading: num(s.heading, 0), timeoutMs: num(s.timeoutMs, DEFAULT_TIMEOUT_MS) };
    case 'turnToPoint': return { type: 'turnToPoint', x: num(s.x, 0), y: num(s.y, 0), reverse: !!s.reverse,
      timeoutMs: num(s.timeoutMs, DEFAULT_TIMEOUT_MS) };
    case 'wait': return { type: 'wait', ms: num(s.ms, 0) };
    case 'waitUntil': return { type: 'waitUntil', condition: String(s.condition || 'condition'),
      timeoutMs: num(s.timeoutMs, DEFAULT_TIMEOUT_MS), simMs: num(s.simMs, 0) };
    case 'event': return { type: 'event', name: String(s.name || 'event') };
    default: return { ...s };
  }
}

/** Editor doc -> path file object (SPEC 6.1). Zero-length paths are dropped (the library needs n >= 2). */
export function toPathFile(doc) {
  const r = resolveDoc(doc);
  const segments = [], editorSegs = [];
  const names = pathNames(doc);
  r.segments.forEach((s, i) => {
    if (s.type === 'path') {
      if (s.points.length < 2) return;
      const src = doc.segments[i];
      segments.push(s);
      editorSegs.push({
        ...(javaName(src.name) ? { name: names[i] } : {}),
        start: src.start ? [src.start[0], src.start[1]] : null,
        waypoints: src.waypoints.map((p) => [p[0], p[1]]),
        smooth: { mode: (src.smooth && src.smooth.mode) || 'none', radius: num(src.smooth && src.smooth.radius, 6) },
      });
    } else { segments.push(s); editorSegs.push(null); }
  });
  return {
    format: FORMAT, version: 1,
    name: doc.name || 'untitled',
    alliance: doc.alliance === 'red' ? 'red' : 'blue',
    startPose: r.startPose,
    segments,
    config: { ...(doc.config || {}) },
    robot: { ...(doc.robot || {}) },
    // which field drawing the path was made on (the library ignores the editor block)
    editor: doc.field && doc.field !== 'decode' ? { tool: 'visualizer', field: doc.field, segments: editorSegs } : { tool: 'visualizer', segments: editorSegs },
  };
}

export function serializePathFile(doc) {
  return compactJson(toPathFile(doc)) + '\n';
}

/** Pretty JSON, but keeps number arrays ([x, y] pairs) on one line so diffs stay readable. */
export function compactJson(value, indent) {
  indent = indent || '';
  const next = indent + '  ';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    if (value.every((v) => typeof v === 'number')) return '[' + value.join(', ') + ']';
    if (value.every((v) => Array.isArray(v) && v.every((n) => typeof n === 'number'))) {
      const flat = '[' + value.map((v) => '[' + v.join(', ') + ']').join(', ') + ']';
      if (flat.length + indent.length < 100) return flat;
    }
    return '[\n' + value.map((v) => next + compactJson(v, next)).join(',\n') + '\n' + indent + ']';
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    if (!keys.length) return '{}';
    const simple = keys.every((k) => value[k] === null || typeof value[k] !== 'object');
    if (simple) {
      const flat = '{ ' + keys.map((k) => JSON.stringify(k) + ': ' + JSON.stringify(value[k])).join(', ') + ' }';
      if (flat.length + indent.length < 100) return flat;
    }
    return '{\n' + keys.map((k) => next + JSON.stringify(k) + ': ' + compactJson(value[k], next)).join(',\n') + '\n' + indent + '}';
  }
  return JSON.stringify(value);
}

/** Path file object (or JSON text) -> editor doc. Throws Error with a readable message. */
export function fromPathFile(input) {
  const f = typeof input === 'string' ? JSON.parse(input) : input;
  if (!f || typeof f !== 'object') throw new Error('Not a path file.');
  if (f.format !== FORMAT) throw new Error('Not a path file: expected "format": "' + FORMAT + '".');
  if (typeof f.version === 'number' && f.version > 1) throw new Error('Path file version ' + f.version + ' is newer than this visualizer understands.');
  if (!Array.isArray(f.segments)) throw new Error('Path file has no "segments" array.');
  const sp = f.startPose || {};
  const doc = {
    name: typeof f.name === 'string' ? f.name : 'untitled',
    alliance: f.alliance === 'red' ? 'red' : 'blue',
    startPose: { x: num(sp.x, 0), y: num(sp.y, 0), heading: num(sp.heading, 0) },
    segments: [],
    config: f.config && typeof f.config === 'object' ? { ...f.config } : {},
    robot: f.robot && typeof f.robot === 'object' ? { ...f.robot } : {},
  };
  if (f.editor && typeof f.editor.field === 'string' && f.editor.field !== 'decode') doc.field = f.editor.field;
  const ed = f.editor && Array.isArray(f.editor.segments) && f.editor.segments.length === f.segments.length
    ? f.editor.segments : null;
  let cursor = [doc.startPose.x, doc.startPose.y];
  f.segments.forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    if (s.type === 'path') {
      const pts = (Array.isArray(s.points) ? s.points : [])
        .filter((p) => Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1]))
        .map((p) => [Number(p[0]), Number(p[1])]);
      if (pts.length < 2) return;
      const e = ed && ed[i];
      const name = e && typeof e === 'object' && typeof e.name === 'string' ? javaName(e.name) : '';
      const base = {
        type: 'path', ...(name ? { name } : {}), start: null, waypoints: [], smooth: { mode: 'none', radius: 6 },
        direction: ['auto', 'forward', 'reverse'].includes(s.direction) ? s.direction : 'auto',
        timeoutMs: num(s.timeoutMs, DEFAULT_TIMEOUT_MS), maxPower: num(s.maxPower, 1),
        markers: Array.isArray(s.markers) ? s.markers.filter((m) => m && typeof m === 'object')
          .map((m) => ({ at: num(m.at, 0), name: String(m.name || '') })) : [],
      };
      let used = false;
      if (e && Array.isArray(e.waypoints) && e.waypoints.length) {
        // Trust the editor's raw waypoints only if they still produce the stored polyline
        // (someone may have hand-edited "points").
        const cand = { start: Array.isArray(e.start) ? [e.start[0], e.start[1]] : null,
          waypoints: e.waypoints.map((p) => [Number(p[0]), Number(p[1])]),
          smooth: { mode: (e.smooth && e.smooth.mode) || 'none', radius: num(e.smooth && e.smooth.radius, 6) } };
        const res = smoothPoints([cand.start || cursor, ...cand.waypoints], cand.smooth);
        if (res.length === pts.length && res.every((p, k) => samePt(p, pts[k]))) { Object.assign(base, cand); used = true; }
      }
      if (!used) {
        base.start = samePt(pts[0], cursor) ? null : pts[0];
        base.waypoints = pts.slice(1);
      }
      doc.segments.push(base);
      cursor = base.waypoints[base.waypoints.length - 1];
    } else if (SEGMENT_TYPES.includes(s.type)) {
      doc.segments.push(cleanSimple(s));
    }
  });
  return doc;
}

/** Alliance mirror (SPEC 3): (x, y, h) -> (x, -y, -h). Returns a new doc with the alliance flipped. */
export function mirrorDoc(doc) {
  const my = (v) => (v === 0 ? 0 : -v);
  const mp = (p) => [p[0], my(p[1])];
  return {
    ...doc,
    alliance: doc.alliance === 'red' ? 'blue' : 'red',
    startPose: { x: doc.startPose.x, y: my(doc.startPose.y), heading: my(doc.startPose.heading) },
    segments: doc.segments.map((s) => {
      if (s.type === 'path') return { ...s, start: s.start ? mp(s.start) : null, waypoints: s.waypoints.map(mp),
        smooth: { ...s.smooth }, markers: (s.markers || []).map((m) => ({ ...m })) };
      if (s.type === 'turn') return { ...s, heading: my(s.heading) };
      if (s.type === 'turnToPoint') return { ...s, y: my(s.y) };
      return { ...s };
    }),
    config: { ...(doc.config || {}) }, robot: { ...(doc.robot || {}) },
  };
}

export function cloneDoc(doc) { return JSON.parse(JSON.stringify(doc)); }

/** Parse robot.json (SPEC 6.2). Returns { name, values (known numeric keys), measured }. */
export function parseRobotFile(text, defaults) {
  const f = typeof text === 'string' ? JSON.parse(text) : text;
  if (!f || f.format !== ROBOT_FORMAT) throw new Error('Not a robot profile: expected "format": "' + ROBOT_FORMAT + '".');
  const values = {};
  for (const k of Object.keys(defaults)) if (typeof f[k] === 'number' && isFinite(f[k])) values[k] = f[k];
  return { name: f.name || '', values, measured: f.measured || null };
}

/** Parse follower.json (SPEC 6.3). Returns the known keys. */
export function parseFollowerFile(text, defaults) {
  const f = typeof text === 'string' ? JSON.parse(text) : text;
  if (!f || f.format !== FOLLOWER_FORMAT) throw new Error('Not a follower config: expected "format": "' + FOLLOWER_FORMAT + '".');
  const values = {};
  for (const k of Object.keys(defaults)) {
    if (typeof defaults[k] === 'boolean') { if (typeof f[k] === 'boolean') values[k] = f[k]; }
    else if (typeof f[k] === 'number' && isFinite(f[k])) values[k] = f[k];
  }
  return values;
}

export function robotFileText(robot, name) {
  return compactJson({ format: ROBOT_FORMAT, version: 1, name: name || 'robot', ...robot }) + '\n';
}
export function followerFileText(cfg) {
  return compactJson({ format: FOLLOWER_FORMAT, version: 1, ...cfg }) + '\n';
}

export function fileSafeName(name) {
  return String(name || 'untitled').trim().replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '') || 'untitled';
}
export { round3 };
