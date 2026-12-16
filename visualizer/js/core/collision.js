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

const secs = (ms) => (ms / 1000).toFixed(2) + ' s';

/** Arc length (in) along polyline P at each point: cum[k] is how far P[k] is from P[0]. */
function cumulative(P) {
  const cum = [0];
  for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
  return cum;
}

/**
 * How far along path P (in) the robot at (x, y) is: the nearest point on the line, kept close to
 * `est`, the follower's own idea of its progress, so a path that doubles back on itself cannot
 * send the answer to the wrong pass.
 */
function alongPath(P, cum, x, y, est, slack) {
  let best = Infinity, at = 0;
  for (let k = 0; k < P.length - 1; k++) {
    const a = P[k], b = P[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const u = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
    const s = cum[k] + u * (cum[k + 1] - cum[k]);
    let cost = Math.hypot(x - (a[0] + u * dx), y - (a[1] + u * dy));
    if (est !== null) cost += Math.max(0, Math.abs(s - est) - slack) * 4;
    if (cost < best) { best = cost; at = s; }
  }
  return at;
}

/**
 * Where the simulated robot hits something: its footprint overlapping a field element, or poking
 * through the field wall by more than `wallTolerance`. One entry per contact, split where a new
 * step starts, in time order:
 *   { id, what, seg, i0, i1, t0, t1, depth, pose, s0, s1 }
 * `what` names what was hit ("the Red HIVE frame", "the field wall"); i0..i1 and t0..t1 are the
 * trace rows and times in contact; depth is how far through the wall (0 for field elements);
 * pose is the robot at first contact { x, y, h (deg) }; s0..s1 is the stretch of that step's path
 * (inches along its points) the robot was on, or null when the step is not a path.
 */
export function findCollisions(resolved, trace, robot, opts) {
  opts = opts || {};
  const field = opts.field || FIELD;
  const wallTol = opts.wallTolerance === undefined ? 0.25 : opts.wallTolerance;
  const out = [];
  if (!trace) return out;
  const open = new Map(); // id -> the contact still going on
  const close = (id) => { out.push(open.get(id)); open.delete(id); };
  let seg = 0;
  for (let i = 0; i < trace.n; i++) {
    const fp = footprint(trace.x[i], trace.y[i], trace.h[i] * Math.PI / 180, robot.length, robot.width);
    // Rows outside any step (coasting after the last one) belong to the step before them.
    if (trace.seg[i] >= 0 && trace.seg[i] < resolved.segments.length) seg = trace.seg[i];
    const hits = [];
    const w = wallOverlap(fp, field.half);
    if (w > wallTol) hits.push({ id: 'wall', what: 'the field wall', depth: w });
    for (const ob of field.obstacles) if (convexIntersect(fp, ob.poly)) hits.push({ id: ob.id, what: 'the ' + ob.label, depth: 0 });
    for (const [id, run] of [...open]) if (run.seg !== seg || !hits.some((x) => x.id === id)) close(id);
    for (const x of hits) {
      const run = open.get(x.id);
      if (run) { run.i1 = i; run.depth = Math.max(run.depth, x.depth); }
      else open.set(x.id, { id: x.id, what: x.what, seg, i0: i, i1: i, depth: x.depth,
        pose: { x: trace.x[i], y: trace.y[i], h: trace.h[i] } });
    }
  }
  for (const id of [...open.keys()]) close(id);

  for (const run of out) {
    run.t0 = trace.t[run.i0]; run.t1 = trace.t[run.i1];
    run.s0 = run.s1 = null;
    const s = run.seg >= 0 ? resolved.segments[run.seg] : null;
    if (!s || s.type !== 'path' || s.points.length < 2) continue;
    const P = s.points, cum = cumulative(P), len = cum[cum.length - 1];
    let lo = Infinity, hi = -Infinity;
    for (let i = run.i0; i <= run.i1; i++) {
      const est = isFinite(trace.distRem[i]) ? len - trace.distRem[i] : null;
      const slack = (isFinite(trace.look[i]) ? trace.look[i] : 0) + 6;
      const at = alongPath(P, cum, trace.x[i], trace.y[i], est, slack);
      lo = Math.min(lo, at); hi = Math.max(hi, at);
    }
    // A touch while barely moving still gets a mark you can see.
    const mid = (lo + hi) / 2, half = Math.max((hi - lo) / 2, 0.75);
    run.s0 = Math.max(0, mid - half); run.s1 = Math.min(len, mid + half);
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

/** The part of polyline P from s0 to s1 inches along it. */
export function subPath(P, s0, s1) {
  const cum = cumulative(P), at = (s) => {
    let k = 0;
    while (k < P.length - 2 && cum[k + 1] < s) k++;
    const L = cum[k + 1] - cum[k], u = L > 0 ? Math.max(0, Math.min(1, (s - cum[k]) / L)) : 0;
    return { k, p: [P[k][0] + (P[k + 1][0] - P[k][0]) * u, P[k][1] + (P[k + 1][1] - P[k][1]) * u] };
  };
  const a = at(s0), b = at(s1);
  const pts = [a.p];
  for (let k = a.k + 1; k <= b.k; k++) pts.push(P[k]);
  pts.push(b.p);
  return pts;
}

/**
 * Build the warnings list from a resolved chain and its simulation trace.
 * Each warning: { level: 'error'|'warn'|'info', kind, message, segment (index or -1), t (ms or null) }.
 * kind says what it is: 'collision', 'timeout', 'unfinished', 'unreached', 'overtime', 'corner',
 * 'outside', 'short', 'note' or 'problem'. Messages do not name the step: the interface shows its
 * name beside them. opts.collisions: false skips collision detection; an array from
 * findCollisions() is used as it is.
 */
export function computeWarnings(resolved, trace, robot, cfg, opts) {
  opts = opts || {};
  const field = opts.field || FIELD;
  const out = [];
  for (const is of resolved.issues) out.push({ level: 'error', kind: 'problem', message: is.message, segment: is.index, t: null });

  if (trace) {
    // Swept footprint vs walls and field elements.
    const hits = opts.collisions === false ? [] : Array.isArray(opts.collisions) ? opts.collisions : findCollisions(resolved, trace, robot, opts);
    for (const c of hits) {
      const when = c.t1 > c.t0 ? 'from ' + (c.t0 / 1000).toFixed(2) + ' to ' + secs(c.t1) : 'at ' + secs(c.t0);
      out.push({ level: 'error', kind: 'collision', segment: c.seg, t: c.t0,
        message: (c.id === 'wall' ? 'Goes through the field wall by up to ' + c.depth.toFixed(1) + ' in, ' : 'Hits ' + c.what + ' ') + when + '.' });
    }

    // Timeouts and paths that never arrive.
    trace.segInfo.forEach((inf, i) => {
      const s = resolved.segments[i];
      if (!s) return;
      if (inf.timedOut && s.type === 'path') {
        const far = inf.endDist !== undefined && inf.endDist > cfg.endTolerance;
        out.push({ level: 'warn', kind: 'timeout', segment: i, t: inf.endMs,
          message: 'Timed out after ' + Math.round(s.timeoutMs) + ' ms'
            + (far ? ', ' + inf.endDist.toFixed(1) + ' in short of its end point.' : '.') });
      } else if (inf.timedOut && (s.type === 'turn' || s.type === 'turnToPoint')) {
        out.push({ level: 'warn', kind: 'timeout', segment: i, t: inf.endMs,
          message: 'Timed out after ' + Math.round(s.timeoutMs) + ' ms, '
            + Math.abs(inf.endErrDeg || 0).toFixed(1) + '° short of its heading.' });
      } else if (inf.timedOut && s.type === 'waitUntil') {
        out.push({ level: 'info', kind: 'note', segment: i, t: inf.endMs, message: 'Waits for "' + s.condition + '" until its timeout in the simulation.' });
      } else if (inf.cutOff) {
        out.push({ level: 'error', kind: 'unfinished', segment: i, t: inf.startMs, message: 'Still running when the simulation stopped at ' + secs(trace.endMs) + '.' });
      } else if (inf.startMs === null) {
        out.push({ level: 'warn', kind: 'unreached', segment: i, t: null, message: 'Never reached in the simulation.' });
      }
    });
    const total = trace.finishedMs !== null ? trace.finishedMs : trace.endMs;
    if (total > AUTO_PERIOD_S * 1000) {
      out.push({ level: 'error', kind: 'overtime', segment: -1, t: AUTO_PERIOD_S * 1000,
        message: 'The whole run takes ' + secs(total) + (trace.finishedMs === null ? '+' : '') + ', longer than the ' + AUTO_PERIOD_S + ' s autonomous period.' });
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
      out.push({ level: 'warn', kind: 'corner', segment: i, t: null, point: p,
        message: worst.toFixed(0) + '° corner at (' + p[0].toFixed(1) + ', ' + p[1].toFixed(1)
          + ') forces a near pivot. A tank drive cannot strafe around it: round the corner, use a spline, or split the path and turn in place.' });
    }
    let short = 0;
    for (let k = 0; k < s.points.length - 1; k++) {
      if (Math.hypot(s.points[k + 1][0] - s.points[k][0], s.points[k + 1][1] - s.points[k][1]) < 0.5) short++;
    }
    if (short) out.push({ level: 'info', kind: 'short', segment: i, t: null, message: short + (short === 1 ? ' leg is' : ' legs are') + ' shorter than 0.5 in.' });
    for (const p of s.points) {
      if (Math.abs(p[0]) > field.half || Math.abs(p[1]) > field.half) {
        out.push({ level: 'warn', kind: 'outside', segment: i, t: null, message: 'Has points outside the field.' });
        break;
      }
    }
  });
  const order = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]); // stable: collisions stay in time order
}
