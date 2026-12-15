// Plant model (SPEC 5) + path chain execution (SPEC 4.7) + a recorder. No DOM.
import { PathTracker, headingPower, wheelPowers, wrap180, dist, pathLength, RAD2DEG } from './controller.js';
import { DEFAULT_TIMEOUT_MS } from './defaults.js';

const PHYS_DT = 0.001;

export function wrapPi(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Seeded PRNG for the optional noise (SPEC 5). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Plant {
  /** pose: {x, y, h} with h in radians */
  constructor(robot, pose) {
    this.robot = robot;
    this.x = pose.x; this.y = pose.y; this.h = wrapPi(pose.h);
    this.vL = 0; this.vR = 0;
  }
  reading() {
    const vlin = (this.vL + this.vR) / 2;
    return {
      x: this.x, y: this.y, h: this.h,
      vx: vlin * Math.cos(this.h), vy: vlin * Math.sin(this.h),
      omega: (this.vR - this.vL) / this.robot.trackWidth,
    };
  }
  sideTarget(u) {
    const r = this.robot;
    const ue = u * (r.voltage / 12); // divide first, so u = 0.05 at 12 V is exactly staticPower
    if (Math.abs(ue) <= r.staticPower) return 0;
    return (ue < 0 ? -1 : 1) * (Math.abs(ue) - r.staticPower) / (1 - r.staticPower) * r.vMax;
  }
  /** Hold powers (uL, uR) for `steps` physics substeps of 1 ms. */
  step(uL, uR, steps) {
    const r = this.robot;
    const vTL = this.sideTarget(uL), vTR = this.sideTarget(uR);
    const kL = Math.exp(-PHYS_DT / (Math.abs(uL) < 1e-9 ? r.tauCoast : r.tau));
    const kR = Math.exp(-PHYS_DT / (Math.abs(uR) < 1e-9 ? r.tauCoast : r.tau));
    for (let i = 0; i < steps; i++) {
      this.vL = vTL + (this.vL - vTL) * kL;
      this.vR = vTR + (this.vR - vTR) * kR;
      const vlin = (this.vL + this.vR) / 2, omega = (this.vR - this.vL) / r.trackWidth;
      const hm = this.h + omega * PHYS_DT / 2;
      this.x += vlin * Math.cos(hm) * PHYS_DT;
      this.y += vlin * Math.sin(hm) * PHYS_DT;
      this.h = wrapPi(this.h + omega * PHYS_DT);
    }
  }
}

const toPts = (pts) => pts.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p));

/**
 * Runs a chain of segments (path-file shape, SPEC 6.1) one control tick at a time.
 * hooks.onEvent({kind:'event'|'marker', name, index, t})
 */
export class ChainFollower {
  constructor(cfg, segments, hooks) {
    this.cfg = cfg;
    this.hooks = hooks || {};
    this.segs = segments.map((s) => {
      if (s.type !== 'path') return s;
      const P = toPts(s.points || []);
      return { ...s, P, len: pathLength(P) };
    });
    this.tracker = new PathTracker(cfg);
    this.idx = -1;
    this.started = false;
    this.segStart = 0;
    this.turnHeading = 0;
    this.fired = [];
    this.info = this.segs.map(() => ({ startMs: null, endMs: null, timedOut: false }));
  }
  get finished() { return this.started && this.idx >= this.segs.length; }

  _enter(i, t, r) {
    const n = this.segs.length;
    while (i < n && this.segs[i].type === 'event') {
      this.info[i].startMs = t; this.info[i].endMs = t;
      if (this.hooks.onEvent) this.hooks.onEvent({ kind: 'event', name: this.segs[i].name, index: i, t });
      i++;
    }
    this.idx = i;
    if (i >= n) return;
    const s = this.segs[i];
    this.segStart = t;
    this.info[i].startMs = t;
    if (s.type === 'path') { this.tracker.reset(); this.fired = (s.markers || []).map(() => false); }
    else if (s.type === 'turn') this.turnHeading = s.heading;
    else if (s.type === 'turnToPoint') {
      this.turnHeading = Math.atan2(s.y - r.y, s.x - r.x) * RAD2DEG + (s.reverse ? 180 : 0);
    }
  }
  _timeout(s) { return s.timeoutMs === undefined || s.timeoutMs === null ? DEFAULT_TIMEOUT_MS : s.timeoutMs; }
  _done(s, t, r) {
    const el = t - this.segStart;
    switch (s.type) {
      case 'path': return s.P.length < 2 || dist(r, s.P[s.P.length - 1]) < this.cfg.endTolerance;
      case 'turn': case 'turnToPoint':
        return Math.abs(wrap180(this.turnHeading - r.h * RAD2DEG)) < this.cfg.headingTolerance;
      case 'wait': return el >= (s.ms || 0);
      case 'waitUntil': return el >= (s.simMs || 0);
      default: return true;
    }
  }
  _timedOut(s, t) {
    if (s.type === 'wait') return false;
    return t - this.segStart > this._timeout(s);
  }

  /** One control tick. r = localizer reading {x,y,h,vx,vy,omega}. */
  update(t, r) {
    if (!this.started) { this.started = true; this._enter(0, t, r); }
    if (this.idx < this.segs.length) {
      const s = this.segs[this.idx];
      const done = this._done(s, t, r);
      if (done || this._timedOut(s, t)) {
        const inf = this.info[this.idx];
        inf.endMs = t; inf.timedOut = !done;
        if (done && s.type === 'path' && s.markers) { // markers not yet fired fire when the path completes
          s.markers.forEach((m, k) => {
            if (!this.fired[k]) { this.fired[k] = true; if (this.hooks.onEvent) this.hooks.onEvent({ kind: 'marker', name: m.name, index: this.idx, t }); }
          });
        }
        if (s.type === 'path' && s.P.length >= 2) inf.endDist = dist(r, s.P[s.P.length - 1]);
        if (s.type === 'turn' || s.type === 'turnToPoint') inf.endErrDeg = wrap180(this.turnHeading - r.h * RAD2DEG);
        this._enter(this.idx + 1, t, r);
      }
    }
    const out = { left: 0, right: 0, segment: this.idx, finished: this.idx >= this.segs.length, dbg: null };
    if (out.finished) { out.segment = -1; return out; }
    const s = this.segs[this.idx];
    if (s.type === 'path') {
      if (s.P.length >= 2 && !(dist(r, s.P[s.P.length - 1]) < this.cfg.endTolerance)) {
        const o = this.tracker.update(r, r, s.P, s.direction || 'auto', s.maxPower === undefined ? 1 : s.maxPower);
        out.left = o.left; out.right = o.right; out.dbg = o;
        if (s.markers && s.markers.length) {
          const progress = s.len > 0 ? 1 - o.distRemaining / s.len : 1;
          s.markers.forEach((m, k) => {
            if (!this.fired[k] && progress >= m.at) {
              this.fired[k] = true;
              if (this.hooks.onEvent) this.hooks.onEvent({ kind: 'marker', name: m.name, index: this.idx, t });
            }
          });
        }
      }
    } else if (s.type === 'turn' || s.type === 'turnToPoint') {
      const hDeg = r.h * RAD2DEG;
      const e = wrap180(this.turnHeading - hDeg);
      if (!(Math.abs(e) < this.cfg.headingTolerance)) {
        const rot = headingPower(this.cfg, this.turnHeading, hDeg, r.omega);
        const w = wheelPowers(0, rot);
        out.left = w.left; out.right = w.right;
        out.dbg = { turn: true, targetDeg: this.turnHeading, errDeg: e, rot, linear: 0 };
      }
    }
    return out;
  }
}

function distToPolyline(P, x, y) {
  let best = Infinity;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i].x, ay = P[i].y, bx = P[i + 1].x, by = P[i + 1].y;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let u = l2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / l2;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = x - (ax + u * dx), ey = y - (ay + u * dy), d = Math.sqrt(ex * ex + ey * ey);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Simulate a chain. chain = { startPose:{x,y,heading(deg)}, segments:[...] } (path-file shape).
 * opts: maxMs (default 60000), coastMs (extra zero-power time after the chain ends, default 0),
 *       noise: {seed, pos (in), heading (deg)} localizer noise, off by default.
 * Returns a column-oriented trace, one row per control tick.
 */
export function simulate(chain, cfg, robot, opts) {
  opts = opts || {};
  const maxMs = opts.maxMs === undefined ? 60000 : opts.maxMs;
  const coastMs = opts.coastMs || 0;
  const loopMs = Math.max(1, Math.round(robot.loopMs));
  const sp = chain.startPose || { x: 0, y: 0, heading: 0 };
  const plant = new Plant(robot, { x: sp.x, y: sp.y, h: sp.heading * Math.PI / 180 });
  const events = [];
  let tNow = 0;
  const follower = new ChainFollower(cfg, chain.segments, {
    onEvent: (e) => events.push({ ...e, x: plant.x, y: plant.y }),
  });
  const rand = opts.noise ? mulberry32(opts.noise.seed || 1) : null;
  const gauss = () => { // Box-Muller on the seeded PRNG
    const u = Math.max(rand(), 1e-12), v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const T = {
    t: [], x: [], y: [], h: [], left: [], right: [], vL: [], vR: [], seg: [],
    goalX: [], goalY: [], look: [], cte: [], xte: [], rev: [], distRem: [], linear: [], rot: [],
    blend: [], aGoal: [], targetDeg: [], lfi: [],
  };
  let finishedMs = null;
  for (;; tNow += loopMs) {
    let r = plant.reading();
    if (rand) {
      r = { ...r, x: r.x + gauss() * (opts.noise.pos || 0), y: r.y + gauss() * (opts.noise.pos || 0),
        h: wrapPi(r.h + gauss() * (opts.noise.heading || 0) * Math.PI / 180) };
    }
    const o = follower.update(tNow, r);
    if (o.finished && finishedMs === null) finishedMs = tNow;
    const d = o.dbg;
    T.t.push(tNow); T.x.push(plant.x); T.y.push(plant.y); T.h.push(plant.h * RAD2DEG);
    T.left.push(o.left); T.right.push(o.right); T.vL.push(plant.vL); T.vR.push(plant.vR);
    T.seg.push(o.segment);
    const tracking = d && !d.turn;
    T.goalX.push(tracking ? d.goal.x : NaN); T.goalY.push(tracking ? d.goal.y : NaN);
    T.look.push(tracking ? d.lookahead : NaN); T.cte.push(tracking ? d.cte : NaN);
    T.rev.push(tracking && d.backwards ? 1 : 0);
    T.distRem.push(tracking ? d.distRemaining : NaN);
    T.linear.push(d ? d.linear : 0); T.rot.push(d ? d.rot : 0);
    T.blend.push(tracking ? d.blend : NaN);
    T.aGoal.push(tracking ? Math.abs(wrap180(d.lookAngleDeg - plant.h * RAD2DEG)) : NaN);
    T.targetDeg.push(d ? d.targetDeg : NaN);
    T.lfi.push(tracking ? d.lfi : -1);
    const s = o.segment >= 0 ? follower.segs[o.segment] : null;
    T.xte.push(s && s.type === 'path' && s.P.length >= 2 ? distToPolyline(s.P, plant.x, plant.y) : NaN);
    if (finishedMs !== null) {
      if (tNow - finishedMs >= coastMs) break;
      if (Math.abs(plant.vL) < 0.2 && Math.abs(plant.vR) < 0.2) break;
    }
    if (tNow + loopMs > maxMs) break;
    plant.step(o.left, o.right, loopMs);
  }
  // Close out a segment still running when the simulation was cut off.
  const info = follower.info;
  if (finishedMs === null && follower.idx < info.length && info[follower.idx].startMs !== null) {
    info[follower.idx].cutOff = true;
  }
  return {
    ...T, n: T.t.length, loopMs, finishedMs, endMs: T.t[T.t.length - 1],
    segInfo: info, events, segments: follower.segs,
  };
}

/** Golden CSV text (SPEC 6.4) from a trace: rows up to and including the finishing tick. */
export function traceToGoldenCsv(tr) {
  const rows = ['t_ms,x,y,heading_deg,left,right,segment'];
  for (let i = 0; i < tr.n; i++) {
    rows.push([tr.t[i], tr.x[i], tr.y[i], tr.h[i], tr.left[i], tr.right[i], tr.seg[i]].join(','));
    if (tr.finishedMs !== null && tr.t[i] >= tr.finishedMs) break;
  }
  return rows.join('\n') + '\n';
}
