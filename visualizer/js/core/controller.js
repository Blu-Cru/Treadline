// Faithful port of SPEC section 4 (6417's PurePursuitComputer + SixWheelPID). No DOM.
// Angles: pose.h in radians, everything named *Deg in degrees. Do not "improve" the math here:
// the point is that the simulation does what the robot does.

export const RAD2DEG = 180 / Math.PI;
export const DEG2RAD = Math.PI / 180;

export function wrap180(a) {
  while (a > 180) a -= 360;
  while (a <= -180) a += 360;
  return a;
}
export function sgn(x) { return x < 0 ? -1 : 1; }
// Math.sqrt(dx*dx + dy*dy), never Math.hypot: 6417's code does this and bit-equality with the Java library depends on it.
export function dist(a, b) { const dx = b.x - a.x, dy = b.y - a.y; return Math.sqrt(dx * dx + dy * dy); }
export function pathLength(P) {
  let s = 0;
  for (let i = 0; i < P.length - 1; i++) s += dist(P[i], P[i + 1]);
  return s;
}

/** SPEC 4.3. Returns 0, 1 or 2 points, order [s1, s2]. */
export function intersections(p1, p2, pose, r) {
  const x1 = p1.x - pose.x, y1 = p1.y - pose.y, x2 = p2.x - pose.x, y2 = p2.y - pose.y;
  const dx = x2 - x1, dy = y2 - y1, dr = Math.sqrt(dx * dx + dy * dy), D = x1 * y2 - x2 * y1;
  const disc = r * r * dr * dr - D * D;
  if (dr === 0 || disc < 0) return [];
  const s = Math.sqrt(disc), dr2 = dr * dr;
  const s1 = { x: (D * dy + sgn(dy) * dx * s) / dr2 + pose.x, y: (-D * dx + Math.abs(dy) * s) / dr2 + pose.y };
  const s2 = { x: (D * dy - sgn(dy) * dx * s) / dr2 + pose.x, y: (-D * dx - Math.abs(dy) * s) / dr2 + pose.y };
  const minX = Math.min(p1.x, p2.x) - 0.5, maxX = Math.max(p1.x, p2.x) + 0.5;
  const minY = Math.min(p1.y, p2.y) - 0.5, maxY = Math.max(p1.y, p2.y) + 0.5;
  const inRange = (q) => minX <= q.x && q.x <= maxX && minY <= q.y && q.y <= maxY;
  const out = [];
  if (inRange(s1)) out.push(s1);
  if (inRange(s2)) out.push(s2);
  return out;
}

/** State + math for following one polyline (SPEC 4.4 - 4.6). */
export class PathTracker {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }
  reset() {
    this.lfi = 0;
    this.wasBackwards = false;
    this.distRemaining = 0;
    this.eff = 0;
  }

  /** SPEC 4.4 */
  findGoal(pose, P, lookahead) {
    const c = this.cfg, n = P.length;
    const distToEnd = dist(pose, P[n - 1]);
    const eff = Math.max(c.minLookahead, Math.min(lookahead, distToEnd * c.lookaheadScale));
    this.eff = eff;
    if (distToEnd < eff) { this.distRemaining = distToEnd; return P[n - 1]; }

    const start = this.lfi;
    let goal = null;
    for (let i = start; i <= n - 2; i++) {
      const sols = intersections(P[i], P[i + 1], pose, eff);
      if (sols.length === 0) continue;
      let cand;
      if (sols.length === 1) cand = sols[0];
      else cand = dist(sols[0], P[i + 1]) < dist(sols[1], P[i + 1]) ? sols[0] : sols[1];
      if (dist(cand, P[i + 1]) > dist(pose, P[i + 1])) this.lfi = Math.min(i + 1, n - 2);
      else { this.lfi = i; goal = cand; break; }
    }
    if (goal === null) { this.lfi = Math.min(this.lfi, n - 2); goal = P[this.lfi + 1]; }

    let d = dist(pose, goal) + dist(goal, P[this.lfi + 1]);
    for (let i = this.lfi + 1; i <= n - 2; i++) d += dist(P[i], P[i + 1]);
    this.distRemaining = d;
    return goal;
  }

  /** SPEC 4.5. direction: 'auto' | 'forward' | 'reverse' */
  decideReverse(pose, goal, direction) {
    if (direction === 'forward') return false;
    if (direction === 'reverse') return true;
    const c = this.cfg;
    const a = Math.abs(wrap180(Math.atan2(goal.y - pose.y, goal.x - pose.x) * RAD2DEG - pose.h * RAD2DEG));
    let backwards;
    if (this.wasBackwards) backwards = !(a < c.reverseExitDeg);
    else backwards = a > c.reverseEnterDeg;
    this.wasBackwards = backwards;
    return backwards;
  }

  /**
   * SPEC 4.6: one control tick. pose {x,y,h rad}; vel {vx,vy,omega}.
   * Returns wheel powers plus everything a debugger wants to see.
   */
  update(pose, vel, P, direction, maxPower) {
    const c = this.cfg, n = P.length;
    const goal = this.findGoal(pose, P, c.lookahead);
    const backwards = this.decideReverse(pose, goal, direction);
    const p1 = P[this.lfi], p2 = P[this.lfi + 1];
    const segAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * RAD2DEG;
    const cte = ((p2.x - p1.x) * (p1.y - pose.y) - (p1.x - pose.x) * (p2.y - p1.y)) / dist(p1, p2);
    const lookAngle = Math.atan2(goal.y - pose.y, goal.x - pose.x) * RAD2DEG;
    const dR = this.distRemaining;
    let target, blend = 1;
    if (dR < c.tangentBlendDistance && this.lfi === n - 2) {
      const w = Math.max(0, dR / c.tangentBlendDistance);
      blend = w;
      // Plain linear blend, except when the two angles straddle +/-180 (tangentBlendWrapFix).
      const d = segAngle - lookAngle;
      if (!c.tangentBlendWrapFix || Math.abs(d) <= 180) target = w * lookAngle + (1 - w) * segAngle;
      else target = lookAngle + (1 - w) * wrap180(d);
    } else target = lookAngle;
    target += cte * c.kCTE * 57.2958;
    const hDeg = pose.h * RAD2DEG;
    let err = wrap180(target - hDeg);
    if (backwards) err += (err > 0 ? -180 : 180);

    let linear;
    if (dR < c.stopDistance) linear = 0;
    else {
      linear = c.pLinear * dR + c.dLinear * (-Math.sqrt(vel.vx * vel.vx + vel.vy * vel.vy));
      if (Math.abs(linear) > 0.001) linear += sgn(linear) * c.kSLinear;
      if (c.headingSpeedScaling) linear *= Math.max(c.minSpeedScale, Math.abs(Math.cos(err * DEG2RAD)));
      if (backwards) linear = -linear;
    }

    let rot = headingPower(c, backwards ? target + 180 : target, hDeg, vel.omega);
    linear *= maxPower;
    rot *= maxPower;
    const w = wheelPowers(linear, rot);
    return {
      left: w.left, right: w.right, linear, rot, goal, backwards, cte,
      targetDeg: target, errDeg: err, distRemaining: dR, lookahead: this.eff,
      lfi: this.lfi, blend, segAngleDeg: segAngle, lookAngleDeg: lookAngle,
    };
  }
}

/** SPEC 4.6 headingPower */
export function headingPower(cfg, targetDeg, hDeg, omega) {
  const e = wrap180(targetDeg - hDeg);
  let out = cfg.pHeading * e + cfg.dHeading * (-omega);
  if (Math.abs(out) > 0.001) out += Math.sign(out) * cfg.kSHeading;
  return out;
}

/** left = linear - rot, right = linear + rot, normalized so neither exceeds 1. */
export function wheelPowers(linear, rot) {
  let left = linear - rot, right = linear + rot;
  const m = Math.max(Math.abs(left), Math.abs(right));
  if (m > 1) { left /= m; right /= m; }
  return { left, right };
}
