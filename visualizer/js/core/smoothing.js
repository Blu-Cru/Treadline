// Tank-specific path smoothing: turn raw waypoints into the polyline the robot follows. No DOM.
// Points are [x, y] arrays.

const EPS = 1e-6;
const d2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const round3 = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };

/** Remove consecutive duplicates (zero-length legs break the intersection math). */
export function dedupe(pts, tol) {
  tol = tol === undefined ? 1e-3 : tol;
  const out = [];
  for (const p of pts) if (!out.length || d2(out[out.length - 1], p) > tol) out.push(p);
  return out;
}

/**
 * Round every interior corner with a circular arc of the given radius. The arc is tangent to both
 * legs; the radius is reduced automatically where a leg is too short (each corner may use at most
 * half of each adjoining leg).
 */
export function fillet(pts, radius, maxStepDeg) {
  pts = dedupe(pts);
  maxStepDeg = maxStepDeg || 12;
  if (pts.length < 3 || !(radius > 0)) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = d2(a, b), l2 = d2(b, c);
    const u1 = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1], u2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
    const cross = u1[0] * u2[1] - u1[1] * u2[0], dot = u1[0] * u2[0] + u1[1] * u2[1];
    const turn = Math.atan2(cross, dot); // signed turning angle
    const at = Math.abs(turn);
    if (at < 2 * Math.PI / 180 || at > 175 * Math.PI / 180) { out.push(b); continue; }
    const tanHalf = Math.tan(at / 2);
    const t = Math.min(radius * tanHalf, l1 / 2, l2 / 2); // tangent length
    const r = t / tanHalf;
    if (t < 0.05) { out.push(b); continue; }
    const p0 = [b[0] - u1[0] * t, b[1] - u1[1] * t];
    const s = turn > 0 ? 1 : -1;
    const cx = p0[0] - s * u1[1] * r, cy = p0[1] + s * u1[0] * r; // centre is to the left for a left turn
    const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
    const steps = Math.max(2, Math.ceil(at / (maxStepDeg * Math.PI / 180)));
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + turn * k / steps;
      out.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return dedupe(out);
}

/** Centripetal Catmull-Rom through every waypoint, sampled about every `spacing` inches. */
export function catmullRom(pts, spacing) {
  pts = dedupe(pts);
  spacing = spacing || 2.5;
  if (pts.length < 3) return pts.slice();
  const n = pts.length;
  const ext = [
    [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]],
    ...pts,
    [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]],
  ];
  const out = [pts[0]];
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const t0 = 0, t1 = t0 + Math.sqrt(d2(p0, p1)), t2 = t1 + Math.sqrt(d2(p1, p2)), t3 = t2 + Math.sqrt(d2(p2, p3));
    const steps = Math.max(3, Math.ceil(d2(p1, p2) / spacing));
    for (let k = 1; k <= steps; k++) {
      if (k === steps) { out.push(p2); break; }
      const t = t1 + (t2 - t1) * k / steps;
      const L = (pa, pb, ta, tb) => {
        const w = tb - ta < EPS ? 0 : (t - ta) / (tb - ta);
        return [pa[0] + (pb[0] - pa[0]) * w, pa[1] + (pb[1] - pa[1]) * w];
      };
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  return dedupe(out);
}

/** smooth = { mode: 'none' | 'fillet' | 'spline', radius } -> resolved polyline, rounded to 0.001 in. */
export function smoothPoints(raw, smooth) {
  const mode = smooth && smooth.mode;
  let pts;
  if (mode === 'fillet') pts = fillet(raw, smooth.radius === undefined ? 6 : smooth.radius);
  else if (mode === 'spline') pts = catmullRom(raw);
  else pts = dedupe(raw);
  return dedupe(pts.map((p) => [round3(p[0]), round3(p[1])]));
}

/** Turning angle (deg, unsigned) at each interior vertex of a polyline. */
export function cornerAngles(pts) {
  const out = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let t = (h2 - h1) * 180 / Math.PI;
    while (t > 180) t -= 360;
    while (t <= -180) t += 360;
    out.push(Math.abs(t));
  }
  return out;
}
