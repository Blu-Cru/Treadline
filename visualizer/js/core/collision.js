// Footprint geometry, collisions and the warnings list. No DOM.
import { FIELD } from './field.js';
import { cornerAngles } from './smoothing.js';
import { AUTO_PERIOD_S } from './defaults.js';

/** Four corners of the robot footprint: front-left, front-right, back-right, back-left. */
export function footprint(x, y, hRad, length, width) {
  const c = Math.cos(hRad), s = Math.sin(hRad), l = length / 2, w = width / 2;
  return [
    [x + c * l - s * w, y + s * l + c * w],
    [x + c * l + s * w, y + s * l - c * w],
    [x - c * l + s * w, y - s * l - c * w],
    [x - c * l - s * w, y - s * l + c * w],
  ];
}

/** Separating-axis test for two convex polygons. Touching counts as not intersecting. */
export function convexIntersect(A, B) {
  for (const poly of [A, B]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = q[1] - p[1], ny = p[0] - q[0];
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const v of A) { const d = v[0] * nx + v[1] * ny; if (d < minA) minA = d; if (d > maxA) maxA = d; }
      for (const v of B) { const d = v[0] * nx + v[1] * ny; if (d < minB) minB = d; if (d > maxB) maxB = d; }
      const len = Math.hypot(nx, ny) || 1;
      if (maxA <= minB + 1e-9 * len || maxB <= minA + 1e-9 * len) return false;
    }
  }
  return true;
}

/** How far (in) the footprint pokes outside the field walls; 0 if inside. */
export function wallOverlap(corners, half) {
  let worst = 0;
  for (const c of corners) worst = Math.max(worst, Math.abs(c[0]) - half, Math.abs(c[1]) - half);
  return worst;
}

const segLabel = (i) => 'Segment ' + (i + 1);
const secs = (ms) => (ms / 1000).toFixed(2) + ' s';

/**
 * Build the warnings list from a resolved chain and its simulation trace.
 * Each warning: { level: 'error'|'warn'|'info', message, segment (index or -1), t (ms or null) }.
 */
export function computeWarnings(resolved, trace, robot, cfg, opts) {
  opts = opts || {};
  const field = opts.field || FIELD;
  const wallTol = opts.wallTolerance === undefined ? 0.25 : opts.wallTolerance;
  const out = [];
  for (const is of resolved.issues) out.push({ level: 'error', message: segLabel(is.index) + ': ' + is.message, segment: is.index, t: null });

  // Swept footprint vs walls and field elements.
  if (trace) {
    let wallRun = null;
    const obsRun = {};
    const flush = (run, what) => {
      if (!run) return;
      out.push({ level: 'error', segment: run.seg, t: run.t0,
        message: 'Robot footprint ' + what + (run.depth ? ' (up to ' + run.depth.toFixed(1) + ' in)' : '')
          + ' at ' + secs(run.t0) + (run.seg >= 0 ? ' during ' + segLabel(run.seg).toLowerCase() : '') + '.' });
    };
    for (let i = 0; i < trace.n; i++) {
      const fp = footprint(trace.x[i], trace.y[i], trace.h[i] * Math.PI / 180, robot.length, robot.width);
      const w = wallOverlap(fp, field.half);
      if (w > wallTol) {
        if (!wallRun) wallRun = { t0: trace.t[i], seg: trace.seg[i], depth: w };
        else wallRun.depth = Math.max(wallRun.depth, w);
      } else if (wallRun) { flush(wallRun, 'goes through the field wall'); wallRun = null; }
      for (const ob of field.obstacles) {
        const hit = convexIntersect(fp, ob.poly);
        if (hit && !obsRun[ob.id]) obsRun[ob.id] = { t0: trace.t[i], seg: trace.seg[i] };
        else if (!hit && obsRun[ob.id]) { flush(obsRun[ob.id], 'hits the ' + ob.label.toLowerCase()); obsRun[ob.id] = null; }
      }
    }
    flush(wallRun, 'goes through the field wall');
    for (const ob of field.obstacles) flush(obsRun[ob.id], 'hits the ' + ob.label.toLowerCase());

    // Timeouts and paths that never arrive.
    trace.segInfo.forEach((inf, i) => {
      const s = resolved.segments[i];
      if (!s) return;
      if (inf.timedOut && s.type === 'path') {
        const far = inf.endDist !== undefined && inf.endDist > cfg.endTolerance;
        out.push({ level: 'warn', segment: i, t: inf.endMs,
          message: segLabel(i) + ' (path) timed out after ' + Math.round(s.timeoutMs) + ' ms'
            + (far ? ', ' + inf.endDist.toFixed(1) + ' in short of its end point.' : '.') });
      } else if (inf.timedOut && (s.type === 'turn' || s.type === 'turnToPoint')) {
        out.push({ level: 'warn', segment: i, t: inf.endMs,
          message: segLabel(i) + ' (' + s.type + ') timed out after ' + Math.round(s.timeoutMs) + ' ms, '
            + Math.abs(inf.endErrDeg || 0).toFixed(1) + ' deg off target.' });
      } else if (inf.timedOut && s.type === 'waitUntil') {
        out.push({ level: 'info', segment: i, t: inf.endMs, message: segLabel(i) + ' (waitUntil "' + s.condition + '") runs to its timeout in the simulation.' });
      } else if (inf.cutOff) {
        out.push({ level: 'error', segment: i, t: inf.startMs, message: segLabel(i) + ' was still running when the simulation stopped at ' + secs(trace.endMs) + '.' });
      } else if (inf.startMs === null) {
        out.push({ level: 'warn', segment: i, t: null, message: segLabel(i) + ' was never reached in the simulation.' });
      }
    });
    const total = trace.finishedMs !== null ? trace.finishedMs : trace.endMs;
    if (total > AUTO_PERIOD_S * 1000) {
      out.push({ level: 'error', segment: -1, t: AUTO_PERIOD_S * 1000,
        message: 'Chain takes ' + secs(total) + (trace.finishedMs === null ? '+' : '') + ', longer than the ' + AUTO_PERIOD_S + ' s autonomous period.' });
    }
  }

  // Geometry of the planned polyline.
  resolved.segments.forEach((s, i) => {
    if (s.type !== 'path' || s.points.length < 2) return;
    const angs = cornerAngles(s.points);
    let worst = 0, at = -1;
    angs.forEach((a, k) => { if (a > worst) { worst = a; at = k + 1; } });
    if (worst >= 70) {
      const p = s.points[at];
      out.push({ level: 'warn', segment: i, t: null, point: p,
        message: segLabel(i) + ': ' + worst.toFixed(0) + ' deg corner at (' + p[0].toFixed(1) + ', ' + p[1].toFixed(1)
          + ') forces a near pivot. A tank drive cannot strafe around it: add a fillet, use a spline, or split the path and turn in place.' });
    }
    let short = 0;
    for (let k = 0; k < s.points.length - 1; k++) {
      if (Math.hypot(s.points[k + 1][0] - s.points[k][0], s.points[k + 1][1] - s.points[k][1]) < 0.5) short++;
    }
    if (short) out.push({ level: 'info', segment: i, t: null, message: segLabel(i) + ': ' + short + ' leg(s) shorter than 0.5 in.' });
    for (const p of s.points) {
      if (Math.abs(p[0]) > field.half || Math.abs(p[1]) > field.half) {
        out.push({ level: 'warn', segment: i, t: null, message: segLabel(i) + ': has points outside the field.' });
        break;
      }
    }
  });
  const order = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
