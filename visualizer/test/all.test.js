import { test, section, note, ok, eq, near, throws, readText, finish } from './harness.js';
import { DEFAULT_CONFIG, DEFAULT_ROBOT, withDefaults, diffFromDefaults } from '../js/core/defaults.js';
import { wrap180, sgn, intersections, PathTracker, headingPower, wheelPowers } from '../js/core/controller.js';
import { Plant, ChainFollower, simulate, wrapPi, mulberry32, traceToGoldenCsv } from '../js/core/sim.js';
import { fillet, catmullRom, smoothPoints, cornerAngles } from '../js/core/smoothing.js';
import { newDoc, newSegment, resolveDoc, toPathFile, serializePathFile, fromPathFile, mirrorDoc,
  parseRobotFile, parseFollowerFile, robotFileText, followerFileText, javaName, uniqueName, pathNames, hasSequencing } from '../js/core/pathfile.js';
import { exportLibraryJava, exportSixWheelJava, exportPointsJava } from '../js/core/exportJava.js';
import { parseJava, chainsToDoc } from '../js/core/importJava.js';
import { footprint, convexIntersect, wallOverlap, computeWarnings, findCollisions, subPath } from '../js/core/collision.js';
import { encodePlain, decodePlain, utf8Encode, utf8Decode, b64urlEncode, b64urlDecode } from '../js/core/share.js';
import { parseLog, traceToLogCsv } from '../js/core/logs.js';
import { createTuner, runCost } from '../js/core/autotune.js';
import { BRAND } from '../js/core/brand.js';
import { EXAMPLES, STARTER, exampleDoc, firstDoc } from '../js/core/examples.js';
import { FIELD, FIELDS, setField } from '../js/core/field.js';
import { remoteTests } from './remote.test.js';

const CFG = { ...DEFAULT_CONFIG }, ROBOT = { ...DEFAULT_ROBOT };
const P = (arr) => arr.map((p) => ({ x: p[0], y: p[1] }));
const chainOf = (start, segments) => ({ startPose: { x: start[0], y: start[1], heading: start[2] }, segments });
const pathSeg = (points, extra) => ({ type: 'path', points, direction: 'auto', timeoutMs: 5000, maxPower: 1, markers: [], ...(extra || {}) });

// ---------------------------------------------------------------------------------------------
section('controller math (SPEC 4.2 - 4.6)');
test('wrap180 keeps (-180, 180]', () => {
  eq(wrap180(180), 180); eq(wrap180(-180), 180); eq(wrap180(190), -170); eq(wrap180(-190), 170);
  eq(wrap180(540), 180); eq(wrap180(0), 0); eq(wrap180(-540), 180);
});
test('sgn(0) is +1', () => { eq(sgn(0), 1); eq(sgn(-0.1), -1); eq(sgn(3), 1); });
test('intersections: horizontal segment, both in range, order [s1, s2]', () => {
  const s = intersections({ x: -10, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, 5);
  eq(s.length, 2); near(s[0].x, 5); near(s[0].y, 0); near(s[1].x, -5);
});
test('intersections: range filter keeps only the on-segment solution (0.5 in slack)', () => {
  const s = intersections({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, 5);
  eq(s.length, 1); near(s[0].x, 5);
  const t = intersections({ x: 0, y: 0 }, { x: 4.6, y: 0 }, { x: 0, y: 0 }, 5); // 5 <= 4.6 + 0.5
  eq(t.length, 1);
  eq(intersections({ x: 0, y: 0 }, { x: 4.4, y: 0 }, { x: 0, y: 0 }, 5).length, 0);
});
test('intersections: vertical descending segment uses sgn(dy) and |dy|', () => {
  const s = intersections({ x: 3, y: 10 }, { x: 3, y: -10 }, { x: 0, y: 0 }, 5);
  eq(s.length, 2); near(s[0].x, 3); near(s[0].y, 4); near(s[1].y, -4);
});
test('intersections: miss and zero-length segment return []', () => {
  eq(intersections({ x: 0, y: 10 }, { x: 10, y: 10 }, { x: 0, y: 0 }, 5).length, 0);
  eq(intersections({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 0 }, 5).length, 0);
});
test('findGoal: far from the end uses full lookahead on the first segment', () => {
  const t = new PathTracker(CFG);
  const g = t.findGoal({ x: 0, y: 0 }, P([[0, 0], [48, 0]]), 15);
  near(g.x, 15); near(g.y, 0); eq(t.lfi, 0); near(t.eff, 15);
  near(t.distRemaining, 15 + 33);
});
test('findGoal: lookahead shrinks to 0.85 * distToEnd, floor 2', () => {
  const t = new PathTracker(CFG);
  t.findGoal({ x: 40, y: 0 }, P([[0, 0], [48, 0]]), 15);
  near(t.eff, 8 * 0.85, 1e-12);
  t.findGoal({ x: 47, y: 0 }, P([[0, 0], [48, 0]]), 15);
  near(t.eff, 2);
});
test('findGoal: inside effective lookahead of the end returns the last point, lfi unchanged', () => {
  const t = new PathTracker(CFG);
  t.lfi = 0;
  const path = P([[0, 0], [30, 0], [30, 30]]);
  const g = t.findGoal({ x: 30, y: 29 }, path, 15); // distToEnd 1 < eff 2
  eq(g, { x: 30, y: 30 }); eq(t.lfi, 0); near(t.distRemaining, 1);
});
test('findGoal: advances to the next segment around a corner', () => {
  const t = new PathTracker(CFG);
  const path = P([[0, 0], [30, 0], [30, 30]]);
  const g = t.findGoal({ x: 25, y: 0 }, path, 15);
  eq(t.lfi, 1); near(g.x, 30); near(g.y, Math.sqrt(225 - 25), 1e-9);
  near(t.distRemaining, 15 + (30 - g.y), 1e-9);
});
test('findGoal: no intersection falls back to the end of the current segment', () => {
  const t = new PathTracker(CFG);
  const g = t.findGoal({ x: 10, y: 40 }, P([[0, 0], [48, 0]]), 15);
  eq(g, { x: 48, y: 0 }); eq(t.lfi, 0);
  near(t.distRemaining, Math.hypot(38, 40));
});
test('reverse hysteresis: enter above 130, exit below 80', () => {
  const t = new PathTracker(CFG);
  const pose = { x: 0, y: 0, h: 0 };
  const at = (deg) => ({ x: Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180) });
  eq(t.decideReverse(pose, at(129), 'auto'), false);
  eq(t.decideReverse(pose, at(131), 'auto'), true);
  eq(t.decideReverse(pose, at(100), 'auto'), true);   // stays reversed inside the band
  eq(t.decideReverse(pose, at(80), 'auto'), true);    // not < 80
  eq(t.decideReverse(pose, at(79), 'auto'), false);
  eq(t.decideReverse(pose, at(100), 'auto'), false);  // and stays forward inside the band
  eq(t.decideReverse(pose, at(170), 'forward'), false);
  eq(t.decideReverse(pose, at(0), 'reverse'), true);
});
test('headingPower: P + D + static feedforward, hand-computed', () => {
  near(headingPower(CFG, 90, 0, 0), 0.02 * 90 + 0.05, 1e-12);
  near(headingPower(CFG, -10, 0, 0.5), -(0.2 + 0.05) - 0.05, 1e-12);
  eq(headingPower(CFG, 0, 0, 0), 0);
  near(headingPower(CFG, 190, 0, 0), 0.02 * -170 - 0.05, 1e-12);
});
test('wheelPowers normalizes to 1', () => {
  eq(wheelPowers(0.5, 0.2), { left: 0.3, right: 0.7 });
  const w = wheelPowers(1.0, 1.0); eq(w, { left: 0, right: 1 });
  const v = wheelPowers(1.5, -0.5); near(v.left, 1); near(v.right, 0.5);
});
test('track tick: straight ahead from rest, hand-computed', () => {
  const t = new PathTracker(CFG);
  const o = t.update({ x: 0, y: 0, h: 0 }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'auto', 1);
  near(o.distRemaining, 48); near(o.linear, 0.038 * 48 + 0.05, 1e-12); eq(o.rot, 0);
  near(o.left, 1); near(o.right, 1); eq(o.backwards, false); eq(o.cte === 0, true);
});
test('track tick: CTE leans the heading target back toward the line', () => {
  const t = new PathTracker(CFG);
  const o = t.update({ x: 10, y: 2, h: 0 }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'auto', 1);
  near(o.cte, -2, 1e-12);
  const look = Math.atan2(o.goal.y - 2, o.goal.x - 10) * 180 / Math.PI;
  near(o.targetDeg, look + -2 * 0.015 * 57.2958, 1e-9);
  ok(o.rot < 0, 'should steer right (clockwise) back to the line');
});
test('track tick: reversed robot gets negative linear and err shifted by 180', () => {
  const t = new PathTracker(CFG);
  const o = t.update({ x: 0, y: 0, h: Math.PI }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [40, 0]]), 'auto', 1);
  eq(o.backwards, true); ok(o.linear < 0); near(Math.abs(o.errDeg), 0, 1e-9);
  near(o.left, -1); near(o.right, -1);
});
test('track tick: tangent blend only on the last segment and inside the blend distance', () => {
  const t = new PathTracker(CFG);
  const o = t.update({ x: 43, y: 1, h: 0 }, { vx: 10, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'auto', 1);
  ok(o.distRemaining < 10); near(o.blend, o.distRemaining / 10, 1e-12);
  near(o.targetDeg, o.blend * o.lookAngleDeg + (1 - o.blend) * 0 + o.cte * 0.015 * 57.2958, 1e-9);
  const t2 = new PathTracker(CFG);
  const o2 = t2.update({ x: 0, y: 0, h: 0 }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'auto', 1);
  eq(o2.blend, 1);
});
test('track tick: stopDistance zeroes linear, maxPower scales both terms', () => {
  const t = new PathTracker({ ...CFG, endTolerance: 0.1 });
  const o = t.update({ x: 47.7, y: 0, h: 0 }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'auto', 1);
  eq(o.linear, 0);
  const a = new PathTracker(CFG).update({ x: 30, y: 3, h: 0.4 }, { vx: 5, vy: 0, omega: 0.2 }, P([[0, 0], [48, 0]]), 'auto', 1);
  const b = new PathTracker(CFG).update({ x: 30, y: 3, h: 0.4 }, { vx: 5, vy: 0, omega: 0.2 }, P([[0, 0], [48, 0]]), 'auto', 0.5);
  near(b.linear, a.linear * 0.5, 1e-12); near(b.rot, a.rot * 0.5, 1e-12);
});
test('track tick: heading speed scaling has a floor of minSpeedScale', () => {
  const t = new PathTracker(CFG);
  const o = t.update({ x: 0, y: 0, h: Math.PI / 2 }, { vx: 0, vy: 0, omega: 0 }, P([[0, 0], [48, 0]]), 'forward', 1);
  near(o.linear, (0.038 * 48 + 0.05) * 0.1, 1e-9);
});

// ---------------------------------------------------------------------------------------------
section('plant model (SPEC 5)');
test('wrapPi keeps (-pi, pi]', () => { near(wrapPi(Math.PI), Math.PI); near(wrapPi(-Math.PI), Math.PI); near(wrapPi(3 * Math.PI / 2), -Math.PI / 2); });
test('power at or below staticPower does not move', () => {
  const p = new Plant(ROBOT, { x: 0, y: 0, h: 0 });
  p.step(0.05, -0.05, 500); // ue = u * (voltage / 12): exactly staticPower at 12 V
  eq([p.x, p.y, p.vL, p.vR], [0, 0, 0, 0]);
  eq(p.sideTarget(0.05), 0); eq(p.sideTarget(-0.04), 0); ok(p.sideTarget(0.051) > 0);
});
test('first-order response: v(tau) = 63.2% of target, full power target = vMax', () => {
  const p = new Plant(ROBOT, { x: 0, y: 0, h: 0 });
  p.step(1, 1, 150);
  near(p.vL, 55 * (1 - Math.exp(-1)), 1e-9); near(p.vR, p.vL);
  p.step(1, 1, 3000);
  near(p.vL, 55, 1e-6);
  ok(Math.abs(p.y) < 1e-12 && p.x > 0);
});
test('voltage scales the command; coasting uses tauCoast', () => {
  const lowV = new Plant({ ...ROBOT, voltage: 6 }, { x: 0, y: 0, h: 0 });
  near(lowV.sideTarget(1), (0.5 - 0.05) / 0.95 * 55, 1e-12);
  near(lowV.sideTarget(-1), -(0.5 - 0.05) / 0.95 * 55, 1e-12);
  const p = new Plant(ROBOT, { x: 0, y: 0, h: 0 });
  p.vL = p.vR = 40;
  p.step(0, 0, 600);
  near(p.vL, 40 * Math.exp(-1), 1e-9);
});
test('spin in place: omega = (vR - vL) / trackWidth and the position stays put', () => {
  const p = new Plant(ROBOT, { x: 5, y: 5, h: 0 });
  p.step(-1, 1, 1000);
  near(p.x, 5, 1e-9); near(p.y, 5, 1e-9);
  near(p.reading().omega, 110 / 15 * (1 - Math.exp(-1 / 0.15)), 1e-9);
});
test('mulberry32 is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42);
  eq([a(), a(), a()], [b(), b(), b()]);
  const v = mulberry32(1)(); ok(v >= 0 && v < 1);
});

// ---------------------------------------------------------------------------------------------
section('chain execution + simulation (SPEC 4.7, golden scenarios)');
const SCENARIOS = {
  g1_straight: chainOf([0, 0, 0], [pathSeg([[0, 0], [48, 0]], { timeoutMs: 5000 })]),
  g2_corner: chainOf([0, 0, 0], [pathSeg([[0, 0], [30, 0], [30, 30]])]),
  g3_auto_reverse: chainOf([0, 0, 180], [pathSeg([[0, 0], [40, 0]])]),
  g4_s_curve: chainOf([0, 0, 45], [pathSeg([[0, 0], [15, 15], [0, 30], [-15, 45]])]),
  g5_chain: chainOf([0, 0, 0], [
    pathSeg([[0, 0], [36, 0]], { direction: 'forward' }),
    { type: 'turn', heading: 90, timeoutMs: 1500 },
    { type: 'wait', ms: 300 },
    pathSeg([[36, 0], [36, 30]]),
    { type: 'event', name: 'done' },
    pathSeg([[36, 30], [0, 30], [0, 0]], { direction: 'reverse' }),
  ]),
};
const runGolden = (name) => simulate(SCENARIOS[name], CFG, ROBOT, { maxMs: 10000 });
test('g1 straight: arrives, stays on the line, never reverses', () => {
  const tr = runGolden('g1_straight');
  ok(tr.finishedMs !== null && tr.finishedMs < 3000, 'finished at ' + tr.finishedMs);
  const i = tr.t.indexOf(tr.finishedMs);
  ok(Math.hypot(tr.x[i] - 48, tr.y[i]) < 1.5);
  ok(tr.y.every((y) => Math.abs(y) < 1e-9)); ok(tr.rev.every((r) => r === 0));
  eq(tr.left[0], 1); eq(tr.t[1] - tr.t[0], 20);
});
test('g2 corner: finishes within tolerance of (30, 30)', () => {
  const tr = runGolden('g2_corner');
  ok(tr.finishedMs !== null, 'did not finish');
  const i = tr.t.indexOf(tr.finishedMs);
  ok(Math.hypot(tr.x[i] - 30, tr.y[i] - 30) < 1.5);
  ok(Math.max(...tr.xte.filter(isFinite)) < 15);
});
test('g3 auto reverse: backs up the whole way', () => {
  const tr = runGolden('g3_auto_reverse');
  ok(tr.finishedMs !== null);
  ok(tr.rev[0] === 1 && tr.left[0] < 0 && tr.right[0] < 0);
  const i = tr.t.indexOf(tr.finishedMs);
  ok(Math.abs(Math.abs(tr.h[i]) - 180) < 10, 'heading stays near 180, got ' + tr.h[i]);
});
test('g4 s-curve: finishes', () => { const tr = runGolden('g4_s_curve'); ok(tr.finishedMs !== null, 'did not finish in 10 s'); });
test('g5 chain: segment order, event fires once, turn ends near 90, wait lasts 300 ms', () => {
  const tr = runGolden('g5_chain');
  ok(tr.finishedMs !== null, 'did not finish in 10 s');
  const order = tr.seg.filter((s, i) => i === 0 || s !== tr.seg[i - 1]);
  eq(order, [0, 1, 2, 3, 5, -1]);
  eq(tr.events.length, 1); eq(tr.events[0].name, 'done');
  eq(tr.events[0].t, tr.segInfo[5].startMs);
  eq(tr.segInfo[2].endMs - tr.segInfo[2].startMs, 300);
  ok(Math.abs(tr.segInfo[1].endErrDeg) < 5);
  ok(tr.segInfo.every((s) => !s.timedOut));
  const k = tr.seg.indexOf(5);
  ok(tr.rev[k + 5] === 1, 'last path is forced reverse');
});
test('wait and waitUntil output zero power; waitUntil lasts simMs', () => {
  const tr = simulate(chainOf([0, 0, 0], [{ type: 'wait', ms: 100 }, { type: 'waitUntil', condition: 'c', timeoutMs: 2000, simMs: 400 }]), CFG, ROBOT);
  eq(tr.finishedMs, 500);
  ok(tr.left.every((v) => v === 0) && tr.right.every((v) => v === 0));
  const to = simulate(chainOf([0, 0, 0], [{ type: 'waitUntil', condition: 'c', timeoutMs: 200, simMs: 5000 }]), CFG, ROBOT);
  eq(to.finishedMs, 220); eq(to.segInfo[0].timedOut, true);
});
test('timeout advances a path that cannot finish, and it is reported', () => {
  const tr = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [60, 0]], { timeoutMs: 400 }), { type: 'wait', ms: 100 }]), CFG, ROBOT);
  eq(tr.segInfo[0].timedOut, true); eq(tr.segInfo[0].endMs, 420); ok(tr.segInfo[0].endDist > 1.5);
  eq(tr.finishedMs, 520);
});
test('events: leading, consecutive and trailing events all fire, in order, at zero duration', () => {
  const tr = simulate(chainOf([0, 0, 0], [{ type: 'event', name: 'a' }, { type: 'event', name: 'b' }, { type: 'wait', ms: 40 },
    { type: 'event', name: 'c' }, { type: 'event', name: 'd' }]), CFG, ROBOT);
  eq(tr.events.map((e) => e.name + '@' + e.t), ['a@0', 'b@0', 'c@40', 'd@40']);
  eq(tr.finishedMs, 40);
});
test('advance happens at most once per tick', () => {
  const tr = simulate(chainOf([0, 0, 0], [{ type: 'wait', ms: 0 }, { type: 'wait', ms: 0 }, { type: 'wait', ms: 0 }]), CFG, ROBOT);
  eq(tr.finishedMs, 40);
});
test('markers fire once when progress reaches `at`', () => {
  const tr = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [48, 0]], { markers: [{ at: 0.5, name: 'half' }, { at: 0, name: 'go' }] })]), CFG, ROBOT);
  eq(tr.events.map((e) => e.name), ['go', 'half']);
  ok(tr.events[1].x > 20 && tr.events[1].x < 30, 'marker at x=' + tr.events[1].x);
});
test('turnToPoint captures its heading at segment start; reverse adds 180', () => {
  const at = (tr) => tr.h[tr.t.indexOf(tr.finishedMs)];
  const tr = simulate(chainOf([0, 0, 0], [{ type: 'turnToPoint', x: 0, y: 10, reverse: false, timeoutMs: 2000 }]), CFG, ROBOT);
  ok(Math.abs(at(tr) - 90) < 5 && tr.left[0] < 0 && tr.right[0] > 0, 'heading ' + at(tr));
  const rv = simulate(chainOf([0, 0, 0], [{ type: 'turnToPoint', x: 0, y: 10, reverse: true, timeoutMs: 2000 }]), CFG, ROBOT);
  ok(Math.abs(at(rv) + 90) < 5 && rv.left[0] > 0, 'heading ' + at(rv));
  // captured at start: a turnToPoint after a drive aims from where the robot actually is
  const c = new ChainFollower(CFG, [{ type: 'turnToPoint', x: 10, y: 10, timeoutMs: 1000 }]);
  c.update(0, { x: 0, y: 0, h: 0, vx: 0, vy: 0, omega: 0 });
  near(c.turnHeading, 45, 1e-9);
  c.update(20, { x: 10, y: 0, h: 0, vx: 0, vy: 0, omega: 0 });
  near(c.turnHeading, 45, 1e-9);
});
test('tangent blend wrap fix: blends the short way round across +/-180, and can be turned off', () => {
  // final leg points along -x (segAngle 180); robot slightly above the line so lookAngle is about -179
  const path = P([[10, 0], [0, 0]]), pose = { x: 5, y: 0.05, h: Math.PI }, vel = { vx: 0, vy: 0, omega: 0 };
  const fixed = new PathTracker(CFG).update(pose, vel, path, 'forward', 1);
  ok(fixed.lookAngleDeg < -170 && fixed.segAngleDeg === 180 && fixed.blend < 1);
  near(fixed.targetDeg - fixed.cte * 0.015 * 57.2958, fixed.lookAngleDeg + (1 - fixed.blend) * wrap180(180 - fixed.lookAngleDeg), 1e-9);
  ok(Math.abs(fixed.errDeg) < 2, 'err ' + fixed.errDeg);
  const plain = new PathTracker({ ...CFG, tangentBlendWrapFix: false }).update(pose, vel, path, 'forward', 1);
  near(plain.targetDeg - plain.cte * 0.015 * 57.2958, plain.blend * plain.lookAngleDeg + (1 - plain.blend) * 180, 1e-9);
  ok(Math.abs(plain.errDeg) > 30, 'the original blend swings the target the long way: ' + plain.errDeg);
  // no straddle: both give the same answer
  const a = new PathTracker(CFG).update({ x: 43, y: 1, h: 0 }, vel, P([[0, 0], [48, 0]]), 'auto', 1);
  const b = new PathTracker({ ...CFG, tangentBlendWrapFix: false }).update({ x: 43, y: 1, h: 0 }, vel, P([[0, 0], [48, 0]]), 'auto', 1);
  eq(a.targetDeg, b.targetDeg);
});
test('markers that never reached `at` fire when the path completes (not on timeout)', () => {
  const done = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [48, 0]], { markers: [{ at: 1, name: 'end' }] })]), CFG, ROBOT);
  eq(done.events.map((e) => e.name + '@' + e.t), ['end@' + done.finishedMs]);
  const to = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [60, 0]], { timeoutMs: 300, markers: [{ at: 1, name: 'end' }] })]), CFG, ROBOT);
  eq(to.events, []);
});
test('maxPower caps the wheel powers', () => {
  const tr = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [60, 0]], { maxPower: 0.4 })]), CFG, ROBOT);
  ok(Math.max(...tr.left) <= 0.4 * (0.038 * 60 + 0.05) + 1e-9);
  const full = simulate(chainOf([0, 0, 0], [pathSeg([[0, 0], [60, 0]])]), CFG, ROBOT);
  ok(tr.finishedMs > full.finishedMs);
});
test('simulation is deterministic and noise is off by default', () => {
  const a = runGolden('g4_s_curve'), b = runGolden('g4_s_curve');
  eq(a.x, b.x); eq(a.left, b.left);
  const n1 = simulate(SCENARIOS.g1_straight, CFG, ROBOT, { noise: { seed: 7, pos: 0.2, heading: 1 } });
  const n2 = simulate(SCENARIOS.g1_straight, CFG, ROBOT, { noise: { seed: 7, pos: 0.2, heading: 1 } });
  eq(n1.x, n2.x); ok(n1.y.some((y) => Math.abs(y) > 1e-6));
});

section('golden trajectories from the Java simulator (SPEC 6.4)');
let goldenWorst = 0, goldenFound = 0;
for (const name of Object.keys(SCENARIOS)) {
  test('golden ' + name, () => {
    const text = readText('../spec/golden/' + name + '.csv');
    if (text === null) return 'skip';
    goldenFound++;
    const rows = text.split(/\r?\n/).filter((l) => l && l[0] !== '#').slice(1).map((l) => l.split(',').map(Number));
    const tr = runGolden(name);
    let dPos = 0, dH = 0, dPow = 0, segMismatch = 0;
    const n = Math.min(rows.length, tr.n);
    for (let i = 0; i < n; i++) {
      const r = rows[i];
      if (r[0] !== tr.t[i]) throw new Error('row ' + i + ': t_ms ' + r[0] + ' vs ' + tr.t[i]);
      dPos = Math.max(dPos, Math.abs(r[1] - tr.x[i]), Math.abs(r[2] - tr.y[i]));
      dH = Math.max(dH, Math.abs(wrap180(r[3] - tr.h[i])));
      dPow = Math.max(dPow, Math.abs(r[4] - tr.left[i]), Math.abs(r[5] - tr.right[i]));
      // the Java writer marks the finished row with the segment count; the JS trace uses -1
      const jsSeg = tr.seg[i] === -1 ? SCENARIOS[name].segments.length : tr.seg[i];
      if (r[6] !== jsSeg) segMismatch++;
    }
    const simRows = tr.finishedMs !== null ? tr.t.indexOf(tr.finishedMs) + 1 : tr.n;
    note(name + ': ' + n + ' rows compared (java ' + rows.length + ', js ' + simRows + '), max |dpos| ' + dPos.toExponential(2)
      + ' in, |dheading| ' + dH.toExponential(2) + ' deg, |dpower| ' + dPow.toExponential(2) + ', segment column mismatches ' + segMismatch);
    goldenWorst = Math.max(goldenWorst, dPos, dH, dPow);
    // the CSV is written with 5 decimals, so 5e-6 is pure rounding
    ok(dPos < 6e-6 && dH < 6e-6 && dPow < 6e-6, 'deviation too large');
    eq(segMismatch, 0, 'segment column');
    eq(rows.length, simRows, 'row count');
  });
}
test('golden summary', () => {
  if (!goldenFound) { note('no spec/golden/*.csv yet (the Java agent writes them)'); return 'skip'; }
  note('max deviation over ' + goldenFound + ' golden file(s): ' + goldenWorst.toExponential(3));
});

// ---------------------------------------------------------------------------------------------
section('smoothing');
test('fillet: arc is tangent, stays inside the corner, keeps endpoints', () => {
  const pts = fillet([[0, 0], [20, 0], [20, 20]], 5);
  eq(pts[0], [0, 0]); eq(pts[pts.length - 1], [20, 20]);
  ok(pts.length > 4);
  near(pts[1][0], 15, 1e-9); near(pts[1][1], 0, 1e-9);
  for (const p of pts.slice(1, -1)) near(Math.hypot(p[0] - 15, p[1] - 5), 5, 1e-9, 'on the arc');
  ok(Math.max(...cornerAngles(pts)) <= 12.01);
});
test('fillet: right turn mirrors the left turn; radius clamps to half the shorter leg', () => {
  const l = fillet([[0, 0], [20, 0], [20, 20]], 5), r = fillet([[0, 0], [20, 0], [20, -20]], 5);
  eq(l.length, r.length);
  l.forEach((p, i) => { near(p[0], r[i][0], 1e-9); near(p[1], -r[i][1], 1e-9); });
  const c = fillet([[0, 0], [4, 0], [4, 40]], 30);
  near(c[1][0], 2, 1e-9);
});
test('fillet: straight lines and too-few points pass through', () => {
  eq(fillet([[0, 0], [10, 0], [20, 0]], 5), [[0, 0], [10, 0], [20, 0]]);
  eq(fillet([[0, 0], [10, 0]], 5), [[0, 0], [10, 0]]);
});
test('spline: passes through every waypoint and softens corners', () => {
  const raw = [[0, 0], [15, 15], [0, 30], [-15, 45]];
  const pts = catmullRom(raw);
  for (const w of raw) ok(pts.some((p) => Math.hypot(p[0] - w[0], p[1] - w[1]) < 1e-9), 'missing waypoint ' + w);
  ok(Math.max(...cornerAngles(pts)) < Math.max(...cornerAngles(raw)) / 2);
  ok(pts.every((p) => isFinite(p[0]) && isFinite(p[1])));
});
test('smoothPoints: dedupes, rounds to 0.001 and never emits zero-length legs', () => {
  const pts = smoothPoints([[0, 0], [0, 0], [10.00004, 0], [10, 0], [10, 10.123456]], { mode: 'none' });
  eq(pts, [[0, 0], [10, 0], [10, 10.123]]);
  for (const mode of ['fillet', 'spline']) {
    const s = smoothPoints([[0, 0], [10, 0], [10, 0.2], [10, 10]], { mode, radius: 8 });
    for (let i = 1; i < s.length; i++) ok(Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]) > 0, mode);
  }
});

// ---------------------------------------------------------------------------------------------
section('path file (SPEC 6.1)');
const sampleDoc = () => {
  const d = newDoc();
  d.name = 'sample'; d.config = { lookahead: 12 }; d.robot = { trackWidth: 14.5 };
  d.segments = [
    { ...newSegment('path'), waypoints: [[-41.27, -38.87]], timeoutMs: 1000, markers: [{ at: 0.5, name: 'intakeOn' }] },
    { type: 'event', name: 'shoot' },
    { type: 'wait', ms: 500 },
    { type: 'waitUntil', condition: 'shooterReady', timeoutMs: 2000, simMs: 400 },
    { type: 'turn', heading: 90, timeoutMs: 1000 },
    { type: 'turnToPoint', x: -58, y: -58, reverse: false, timeoutMs: 1000 },
    { ...newSegment('path'), waypoints: [[-20, -38], [-20, -10], [10, -10]], direction: 'reverse', maxPower: 0.6, smooth: { mode: 'fillet', radius: 8 } },
    { ...newSegment('path'), start: [12, -12], waypoints: [[30, -30], [40, -10], [50, -30]], smooth: { mode: 'spline', radius: 6 } },
  ];
  return d;
};
test('export matches the spec example shape', () => {
  const f = toPathFile(sampleDoc());
  eq(f.format, 'blucru-path'); eq(f.version, 1); eq(f.alliance, 'blue');
  eq(f.startPose, { x: -53.66, y: -51.5, heading: 49.8 });
  eq(f.segments[0], { type: 'path', points: [[-53.66, -51.5], [-41.27, -38.87]], direction: 'auto', timeoutMs: 1000, maxPower: 1,
    markers: [{ at: 0.5, name: 'intakeOn' }] });
  eq(f.segments[1], { type: 'event', name: 'shoot' });
  eq(f.segments[2], { type: 'wait', ms: 500 });
  eq(f.segments[3], { type: 'waitUntil', condition: 'shooterReady', timeoutMs: 2000, simMs: 400 });
  eq(f.segments[4], { type: 'turn', heading: 90, timeoutMs: 1000 });
  eq(f.segments[5], { type: 'turnToPoint', x: -58, y: -58, reverse: false, timeoutMs: 1000 });
  eq(f.config, { lookahead: 12 }); eq(f.robot, { trackWidth: 14.5 });
});
test('exported points are the resolved polyline; raw waypoints live in editor', () => {
  const f = toPathFile(sampleDoc());
  ok(f.segments[6].points.length > 4, 'fillet adds arc points');
  eq(f.segments[6].points[0], [-41.27, -38.87]);
  eq(f.segments[6].points[f.segments[6].points.length - 1], [10, -10]);
  eq(f.editor.segments[6], { start: null, waypoints: [[-20, -38], [-20, -10], [10, -10]], smooth: { mode: 'fillet', radius: 8 } });
  eq(f.segments[7].points[0], [12, -12]);
  eq(f.editor.segments[1], null);
});
test('round trip: doc -> JSON text -> doc -> JSON text is identical, and the doc survives', () => {
  const d = sampleDoc();
  const text = serializePathFile(d);
  const back = fromPathFile(text);
  eq(back, d);
  eq(serializePathFile(back), text);
});
test('import without editor data keeps the exact polyline and detects detached starts', () => {
  const f = toPathFile(sampleDoc());
  delete f.editor;
  const d = fromPathFile(JSON.stringify(f));
  eq(toPathFile(d).segments, f.segments);
  eq(d.segments[0].start, null); eq(d.segments[7].start, [12, -12]);
  eq(d.segments[6].smooth.mode, 'none');
});
test('import ignores stale editor data when points were hand-edited', () => {
  const f = toPathFile(sampleDoc());
  f.segments[6].points[2] = [-30, -30];
  const d = fromPathFile(f);
  eq(resolveDoc(d).segments[6].points, f.segments[6].points);
});
test('import applies defaults, ignores unknown keys and segment types', () => {
  const d = fromPathFile({ format: 'blucru-path', version: 1, somethingNew: 1, startPose: { x: 1, y: 2, heading: 3 },
    segments: [{ type: 'path', points: [[1, 2], [10, 2]], futureKey: true }, { type: 'teleport' }, { type: 'turn', heading: 45 }] });
  eq(d.segments.length, 2);
  eq([d.segments[0].direction, d.segments[0].timeoutMs, d.segments[0].maxPower, d.segments[0].markers], ['auto', 5000, 1, []]);
  eq(d.segments[1].timeoutMs, 5000); eq(d.name, 'untitled');
});
test('import rejects non path files with a readable error', () => {
  throws(() => fromPathFile('{"format":"blucru-robot"}'));
  throws(() => fromPathFile('not json'));
  throws(() => fromPathFile({ format: 'blucru-path', version: 2, segments: [] }));
});
test('zero-length paths are flagged and dropped from the export', () => {
  const d = newDoc();
  d.segments = [{ ...newSegment('path'), waypoints: [[d.startPose.x, d.startPose.y]] }, { type: 'wait', ms: 10 }];
  eq(resolveDoc(d).issues.length, 1);
  eq(toPathFile(d).segments.map((s) => s.type), ['wait']);
  const tr = simulate(resolveDoc(d), CFG, ROBOT); ok(tr.finishedMs !== null);
});
test('path names: any text becomes a Java identifier', () => {
  eq(javaName('pickupPartnerPreload'), 'pickupPartnerPreload');
  eq(javaName('pickup partner-preload!'), 'pickupPartnerPreload');
  eq(javaName('  to spike 2 '), 'toSpike2');
  eq(javaName('2ndCycle'), 'path2ndCycle');
  eq(javaName('new'), 'newPath'); eq(javaName('return'), 'returnPath');
  eq(javaName('snake_case'), 'snake_case');
  eq([javaName(''), javaName('   '), javaName('!!'), javaName('_'), javaName(undefined), javaName(null)], ['', '', '', '', '', '']);
  eq(uniqueName('a', new Set()), 'a'); eq(uniqueName('a', new Set(['a', 'a2'])), 'a3');
});
test('path names: unnamed paths get the first free path1, path2..., and names are unique', () => {
  const d = newDoc();
  d.segments = [newSegment('path', [0, 0]), { type: 'turn', heading: 0, timeoutMs: 1000 }, newSegment('path', [1, 1], 'path1'),
    newSegment('path', [2, 2], 'to spike'), newSegment('path', [3, 3], 'toSpike'), newSegment('path', [4, 4])];
  eq(pathNames(d), ['path2', null, 'path1', 'toSpike', 'toSpike2', 'path3']);
  eq(newSegment('path', [1, 2], 'a').name, 'a'); eq('name' in newSegment('path', [1, 2]), false);
});
test('path names live in the editor block and round-trip; the library part of the file is unchanged', () => {
  const d = sampleDoc();
  const plain = toPathFile(d);
  d.segments[0] = { ...newSegment('path', null, 'preload'), waypoints: [[-41.27, -38.87]], timeoutMs: 1000, markers: [{ at: 0.5, name: 'intakeOn' }] };
  d.segments[6] = { ...newSegment('path', null, 'sweep'), waypoints: [[-20, -38], [-20, -10], [10, -10]], direction: 'reverse', maxPower: 0.6, smooth: { mode: 'fillet', radius: 8 } };
  const f = toPathFile(d);
  eq(f.segments, plain.segments, 'names must not reach the segments the library reads');
  eq(f.editor.segments[0], { name: 'preload', start: null, waypoints: [[-41.27, -38.87]], smooth: { mode: 'none', radius: 6 } });
  eq(f.editor.segments[6].name, 'sweep');
  eq('name' in f.editor.segments[7], false, 'a path with no name stores none');
  const text = serializePathFile(d);
  eq(fromPathFile(text), d);
  eq(serializePathFile(fromPathFile(text)), text);
  eq(pathNames(fromPathFile(text)), ['preload', null, null, null, null, null, 'sweep', 'path1']);
});
test('path names: a name in a file is fixed up, and survives hand-edited points', () => {
  const d = sampleDoc(); d.segments[6].name = 'sweep';
  const f = toPathFile(d);
  f.editor.segments[0].name = 'grab the preload'; f.editor.segments[7].name = 42;
  f.segments[6].points[2] = [-30, -30];
  const back = fromPathFile(f);
  eq(back.segments[0].name, 'grabThePreload');
  eq(back.segments[6].name, 'sweep'); eq(back.segments[6].smooth.mode, 'none');
  eq('name' in back.segments[7], false);
  eq(mirrorDoc(back).segments[6].name, 'sweep');
});
test('hasSequencing: waits, events and markers, but not paths and turns', () => {
  const d = newDoc();
  d.segments = [newSegment('path', [0, 0]), newSegment('turn'), newSegment('turnToPoint', [1, 1])];
  eq(hasSequencing(d), false);
  for (const t of ['wait', 'waitUntil', 'event']) eq(hasSequencing({ ...d, segments: [...d.segments, newSegment(t)] }), true, t);
  d.segments[0].markers.push({ at: 0.5, name: 'm' });
  eq(hasSequencing(d), true);
});
test('robot.json / follower.json import (SPEC 6.2, 6.3)', () => {
  const r = parseRobotFile('{ "format": "blucru-robot", "version": 1, "name": "6417 DECODE", "trackWidth": 15.5, "vMax": 61, "extra": 4, "measured": {"batteryVoltage": 12.8} }', DEFAULT_ROBOT);
  eq(r.values, { trackWidth: 15.5, vMax: 61 }); eq(r.name, '6417 DECODE');
  const c = parseFollowerFile('{ "format": "blucru-follower-config", "version": 1, "lookahead": 12, "headingSpeedScaling": false, "junk": 1 }', DEFAULT_CONFIG);
  eq(c, { lookahead: 12, headingSpeedScaling: false });
  throws(() => parseRobotFile('{"format":"blucru-path"}', DEFAULT_ROBOT));
  throws(() => parseFollowerFile('{"format":"blucru-robot"}', DEFAULT_CONFIG));
  eq(parseFollowerFile(followerFileText(DEFAULT_CONFIG), DEFAULT_CONFIG), { ...DEFAULT_CONFIG });
  eq(parseRobotFile(robotFileText(DEFAULT_ROBOT, 'x'), DEFAULT_ROBOT).values, { ...DEFAULT_ROBOT });
});
test('withDefaults / diffFromDefaults', () => {
  const full = withDefaults(DEFAULT_CONFIG, { lookahead: 9, bogus: 1, pLinear: 'x', headingSpeedScaling: false });
  eq(full.lookahead, 9); eq(full.pLinear, 0.038); eq(full.headingSpeedScaling, false); eq(full.bogus, undefined);
  eq(diffFromDefaults(DEFAULT_CONFIG, full), { lookahead: 9, headingSpeedScaling: false });
});

// ---------------------------------------------------------------------------------------------
section('alliance mirroring (SPEC 3)');
test('mirror maps (x, y, h) -> (x, -y, -h) everywhere and flips the alliance', () => {
  const d = sampleDoc(), m = mirrorDoc(d);
  eq(m.alliance, 'red'); eq(m.startPose, { x: -53.66, y: 51.5, heading: -49.8 });
  eq(m.segments[0].waypoints, [[-41.27, 38.87]]);
  eq(m.segments[4].heading, -90); eq([m.segments[5].x, m.segments[5].y], [-58, 58]);
  eq(m.segments[7].start, [12, 12]);
  eq(d.segments[0].waypoints, [[-41.27, -38.87]], 'original untouched');
});
test('mirror twice is the identity', () => { const d = sampleDoc(); eq(mirrorDoc(mirrorDoc(d)), d); });
test('mirrored resolved polyline is the mirror of the resolved polyline (smoothing commutes)', () => {
  const a = resolveDoc(sampleDoc()), b = resolveDoc(mirrorDoc(sampleDoc()));
  a.segments.forEach((s, i) => {
    if (s.type !== 'path') return;
    eq(b.segments[i].points.length, s.points.length);
    s.points.forEach((p, k) => { near(b.segments[i].points[k][0], p[0], 1e-9); near(b.segments[i].points[k][1], -p[1], 1e-9); });
  });
});
test('mirrored simulation is the mirror image of the simulation', () => {
  const d = EXAMPLES.find((e) => e.id === 'close_blue_middle_spike').doc;
  const a = simulate(resolveDoc(d), CFG, ROBOT), b = simulate(resolveDoc(mirrorDoc(d)), CFG, ROBOT);
  eq(a.n, b.n); eq(a.finishedMs, b.finishedMs);
  let worst = 0;
  for (let i = 0; i < a.n; i++) worst = Math.max(worst, Math.abs(a.x[i] - b.x[i]), Math.abs(a.y[i] + b.y[i]), Math.abs(wrap180(a.h[i] + b.h[i])),
    Math.abs(a.left[i] - b.right[i]), Math.abs(a.right[i] - b.left[i]));
  note('max mirror asymmetry ' + worst.toExponential(2));
  ok(worst < 1e-6, 'asymmetry ' + worst);
});

// ---------------------------------------------------------------------------------------------
section('Java export (SPEC 7)');
test('library API: exact method names and modifiers', () => {
  const j = exportLibraryJava(sampleDoc());
  for (const s of ['import org.blucruftc.pathing.*;', 'PathChain chain = new PathBuilder()', '.startPose(-53.66, -51.5, 49.8)',
    '.driveTo(-41.27, -38.87)', '.timeout(1000)', '.marker(0.5, "intakeOn")',
    '.event("shoot")', '.waitMs(500)', '.waitUntil("shooterReady", 2000)', '.turnTo(90).timeout(1000)',
    '.turnToPoint(-58, -58).timeout(1000)', '.waitUntil("shooterReady", 2000).simMs(400)', '.driveReverseTo(', '.maxPower(0.6)', '.build();',
    'chain.on("shoot", ', 'chain.on("intakeOn", ', 'chain.when("shooterReady", ']) ok(j.includes(s), 'missing: ' + s + '\n' + j);
  const d = sampleDoc(); d.segments[0].direction = 'forward';
  ok(exportLibraryJava(d).includes('.driveForwardTo(-41.27, -38.87)'));
});
test('library API: a joined path leaves the shared point out, a detached one keeps it', () => {
  const d = sampleDoc();
  const joined = exportLibraryJava(d);
  ok(!joined.includes('new Point(-53.66, -51.5)'), 'the start pose point should not be repeated\n' + joined);
  d.segments[0].start = [-50, -50];
  const detached = exportLibraryJava(d);
  ok(detached.includes('.follow(new Point(-50, -50), new Point(-41.27, -38.87))'), detached);
});
test('6417 SixWheelPIDPathBuilder: mapping from the spec, plain and mapped', () => {
  const j = exportSixWheelJava(sampleDoc());
  for (const s of ['new SixWheelPIDPathBuilder()', '.addPurePursuitPath(new Point2d[] {', 'new Point2d(-53.66, -51.5)', '}, 1000)',
    '.callback(() -> { /* shoot */ })', '.waitMilliseconds(500)', '.waitUntil(() -> false /* shooterReady */, 2000)',
    '.addTurnTo(90, 1000)', '}, 5000, true)', '// not supported: maxPower(0.6)', '// not supported: marker(0.5, "intakeOn")', '.build();'])
    ok(j.includes(s), 'missing: ' + s + '\n' + j);
  // turnToPoint: heading from the previous end point (-41.27,-38.87) to (-58,-58)
  const h = Math.atan2(-58 + 38.87, -58 + 41.27) * 180 / Math.PI;
  ok(j.includes('.addTurnTo(' + (Math.round(h * 1000) / 1000) + ', 1000)   // turnToPoint(-58, -58)'), j);
  const d = sampleDoc(); d.segments[0].direction = 'forward';
  ok(exportSixWheelJava(d).includes('}, 1000, false)'));
  const m = exportSixWheelJava(sampleDoc(), { mapped: true });
  ok(m.includes('.addMappedPurePursuitPath(') && m.includes('.addMappedTurnTo(90, 1000)') && !m.includes('.addTurnTo('));
});

// A small autonomous the way a team that sequences in its own code draws it: named paths, one turn.
const pointsDoc = () => {
  const d = newDoc();
  d.name = 'close blue';
  d.segments = [
    { ...newSegment('path', null, 'preload'), waypoints: [[-41.27, -38.87]] },
    { ...newSegment('path', null, 'toSpike'), waypoints: [[-15.95, -28.63], [9.19, -24.39]], timeoutMs: 2000 },
    { type: 'turn', heading: 90, timeoutMs: 1000 },
    { ...newSegment('path', null, 'backToShoot'), waypoints: [[-15.95, -28.63], [-41.27, -38.87]], direction: 'reverse' },
    { ...newSegment('path', null, 'park'), start: [-30, -50], waypoints: [[-10, -50]], direction: 'forward', maxPower: 0.5 },
  ];
  return d;
};
/**
 * Checks generated Java without a compiler: brackets balance, every statement ends, CommonPoints
 * declares each name once and before use, and every method called exists in the library's
 * PathBuilder (library/src/main/java/org/blucruftc/pathing/PathBuilder.java).
 */
const PATHBUILDER_METHODS = ['follow', 'followForward', 'followReverse', 'timeout', 'maxPower', 'marker', 'build'];
function checkPointsJava(j, type) {
  const code = j.split('\n').map((l) => l.replace(/\s*\/\/.*$/, '')).filter((l) => l.trim());
  const flat = code.join('\n').replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const stack = [];
  for (const c of flat) {
    if ('({['.includes(c)) stack.push(c);
    else if (')}]'.includes(c)) ok(stack.pop() === '({['[')}]'.indexOf(c)], 'unbalanced ' + c + '\n' + j);
  }
  eq(stack, [], 'unclosed bracket');
  const cls = flat.match(/public class CommonPoints \{\n([\s\S]*?)\n\}/);
  ok(cls, 'no CommonPoints class\n' + j);
  const declared = [];
  for (const l of cls[1].split('\n')) {
    const m = l.match(new RegExp('^    public static (?:' + type + ' ([A-Za-z_]\\w*) = new ' + type + '\\(-?[\\d.]+, -?[\\d.]+\\)|double ([A-Za-z_]\\w*) = -?[\\d.]+);$'));
    ok(m, 'bad CommonPoints line: ' + l);
    ok(!declared.includes(m[1] || m[2]), 'declared twice: ' + (m[1] || m[2]));
    declared.push(m[1] || m[2]);
  }
  const rest = flat.slice(cls.index + cls[0].length);
  for (const m of rest.matchAll(/CommonPoints\.([A-Za-z_]\w*)/g)) ok(declared.includes(m[1]), 'CommonPoints.' + m[1] + ' is not declared\n' + j);
  const vars = [];
  // Statements: split on ';' at bracket depth 0.
  let depth = 0, cur = '';
  const stmts = [];
  for (const c of rest) {
    if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) depth--;
    if (c === ';' && depth === 0) { stmts.push(cur.replace(/\s+/g, ' ').trim()); cur = ''; } else cur += c;
  }
  eq(cur.trim(), '', 'something after the last statement: ' + cur);
  const item = '(?:CommonPoints\\.[A-Za-z_]\\w*|new ' + type + '\\(-?[\\d.]+, -?[\\d.]+\\))';
  const arrayRe = new RegExp('^' + type + '\\[\\] ([A-Za-z_]\\w*) = \\{ ?' + item + '(?:, ' + item + ')+ ?\\}$');
  const chainRe = /^PathChain ([A-Za-z_]\w*) = new PathBuilder\(\)((?:\.[A-Za-z]+\((?:[^()]|\([^()]*\))*\))+)$/;
  for (const st of stmts) {
    const a = st.match(arrayRe), c = st.match(chainRe);
    ok(a || (c && type === 'Point'), 'not a statement this export should write: ' + st);
    ok(!vars.includes((a || c)[1]), 'variable declared twice: ' + (a || c)[1]);
    vars.push((a || c)[1]);
    if (c) {
      const calls = [...c[2].matchAll(/\.([A-Za-z]+)\(/g)].map((x) => x[1]);
      for (const name of calls) ok(PATHBUILDER_METHODS.includes(name), 'PathBuilder has no ' + name + '()');
      ok(/^follow/.test(calls[0]) && calls[calls.length - 1] === 'build', 'a chain is follow...build: ' + st);
      const arg = c[2].match(/^\.follow\w*\(([^()]*)\)/)[1];
      ok(/^CommonPoints\.\w+(, CommonPoints\.\w+)+$/.test(arg) || vars.includes(arg), 'follow() takes named points or a declared array: ' + arg);
    }
  }
  return { declared, vars };
}
section('Java export: points and paths');
test('Treadline: CommonPoints holds each spot once, then one PathChain per path', () => {
  const j = exportPointsJava(pointsDoc());
  eq(j, [
    '// close blue (blue alliance)',
    '',
    '// ---- CommonPoints.java: every spot on the field, once ----',
    'import org.blucruftc.pathing.Point;',
    '',
    'public class CommonPoints {',
    '    public static Point start = new Point(-53.66, -51.5);',
    '    public static double startHeadingDeg = 49.8;',
    '    public static Point preload = new Point(-41.27, -38.87);',
    '    public static Point toSpikeVia1 = new Point(-15.95, -28.63);',
    '    public static Point toSpike = new Point(9.19, -24.39);',
    '    public static Point parkStart = new Point(-30, -50);',
    '    public static Point park = new Point(-10, -50);',
    '}',
    '',
    '// ---- Your autonomous (import org.blucruftc.pathing.*): one PathChain per path ----',
    'PathChain preload = new PathBuilder().follow(CommonPoints.start, CommonPoints.preload).build();',
    'PathChain toSpike = new PathBuilder().follow(CommonPoints.preload, CommonPoints.toSpikeVia1, CommonPoints.toSpike).timeout(2000).build();',
    '// then turn to 90 deg',
    'PathChain backToShoot = new PathBuilder().followReverse(CommonPoints.toSpike, CommonPoints.toSpikeVia1, CommonPoints.preload).build();',
    'PathChain park = new PathBuilder().followForward(CommonPoints.parkStart, CommonPoints.park).maxPower(0.5).build();',
    '',
  ].join('\n'));
  const c = checkPointsJava(j, 'Point');
  eq(c.vars, ['preload', 'toSpike', 'backToShoot', 'park']);
});
test('6417 builder: the same points, one Point2d[] per path with its builder call in a comment', () => {
  const j = exportPointsJava(pointsDoc(), { target: 'sixwheel' });
  for (const s of ['public class CommonPoints {', '    public static Point2d start = new Point2d(-53.66, -51.5);',
    '    public static Point2d toSpikeVia1 = new Point2d(-15.95, -28.63);',
    'Point2d[] preload = { CommonPoints.start, CommonPoints.preload };   // .addPurePursuitPath(preload, 5000)',
    'Point2d[] toSpike = { CommonPoints.preload, CommonPoints.toSpikeVia1, CommonPoints.toSpike };   // .addPurePursuitPath(toSpike, 2000)',
    '// then turn to 90 deg',
    'Point2d[] backToShoot = { CommonPoints.toSpike, CommonPoints.toSpikeVia1, CommonPoints.preload };   // .addPurePursuitPath(backToShoot, 5000, true)',
    'Point2d[] park = { CommonPoints.parkStart, CommonPoints.park };   // .addPurePursuitPath(park, 5000, false)',
    '// not supported by this builder: maxPower(0.5)']) ok(j.includes(s + '\n'), 'missing: ' + s + '\n' + j);
  ok(!j.includes('import ') && !j.includes('PathChain') && !/\bPoint\b/.test(j), 'nothing from the Treadline library\n' + j);
  eq(checkPointsJava(j, 'Point2d').vars, ['preload', 'toSpike', 'backToShoot', 'park']);
});
test('points and paths: a smoothed path is one array between its two named ends, with the reason', () => {
  const d = pointsDoc();
  d.segments[1].smooth = { mode: 'fillet', radius: 8 };
  const curve = resolveDoc(d).segments[1].points;
  ok(curve.length > 4);
  for (const [target, T] of [['library', 'Point'], ['sixwheel', 'Point2d']]) {
    const j = exportPointsJava(d, { target });
    ok(j.includes('// toSpike has rounded corners, so the points between its two ends are the smoothed curve\n// and cannot be named spots.'), j);
    ok(!j.includes('toSpikeVia1 ='), 'the corner waypoint is not on the curve, so it is not a named spot\n' + j);
    const arr = target === 'library' ? 'toSpikePoints' : 'toSpike';
    const m = j.match(new RegExp(T + '\\[\\] ' + arr + ' = \\{\\n([\\s\\S]*?)\\n\\};'));
    ok(m, 'no array\n' + j);
    const items = m[1].split(/,\s*(?![^()]*\))/).map((x) => x.trim());
    eq(items[0], 'CommonPoints.preload'); eq(items[items.length - 1], 'CommonPoints.toSpike');
    eq(items.slice(1, -1), curve.slice(1, -1).map((p) => 'new ' + T + '(' + p[0] + ', ' + p[1] + ')'), 'the curve in between, point for point');
    if (target === 'library') ok(j.includes('PathChain toSpike = new PathBuilder().follow(toSpikePoints).timeout(2000).build();'), j);
    else ok(j.includes('};   // .addPurePursuitPath(toSpike, 2000)'), j);
    // The next path still starts from the named end point, and the path after it reuses the plain corner.
    ok(j.includes('CommonPoints.toSpike, CommonPoints.backToShootVia1, CommonPoints.preload'), j);
    checkPointsJava(j, T);
  }
  d.segments[1].smooth = { mode: 'spline', radius: 6 };
  ok(exportPointsJava(d).includes('// toSpike has spline corners, so'));
});
test('points and paths: every step shows up in order, and odd names cannot collide', () => {
  const d = sampleDoc();
  const j = exportPointsJava(d);
  const order = ['PathChain path1 =', '.marker(0.5, "intakeOn")', '// then event "shoot"', '// then wait 500 ms', '// then wait until "shooterReady" (up to 2000 ms)',
    '// then turn to 90 deg', '// then turn to face (-58, -58)', 'path2Points = {', 'PathChain path2 = new PathBuilder().followReverse(path2Points).maxPower(0.6).build();', 'PathChain path3 ='];
  let at = -1;
  for (const s of order) { const k = j.indexOf(s, at + 1); ok(k > at, 'missing or out of order: ' + s + '\n' + j); at = k; }
  checkPointsJava(j, 'Point');
  d.segments[5].reverse = true;
  ok(exportPointsJava(d).includes('// then turn the back of the robot to (-58, -58)'));
  // Paths called start / startHeadingDeg / fooPoints, and a zero-length one.
  const e = newDoc();
  e.segments = [
    { ...newSegment('path', null, 'start'), waypoints: [[0, 0]] },
    { ...newSegment('path', null, 'startHeadingDeg'), waypoints: [[10, 0]] },
    { ...newSegment('path', null, 'loop'), waypoints: [[10, 10], [20, 10], [20, 0]], smooth: { mode: 'spline', radius: 6 } },
    { ...newSegment('path', null, 'loopPoints'), waypoints: [[0, 0]] },
    { ...newSegment('path', null, 'nowhere'), waypoints: [[0, 0]] },
  ];
  const k = exportPointsJava(e);
  const c = checkPointsJava(k, 'Point');
  eq(c.declared, ['start', 'startHeadingDeg', 'start2', 'startHeadingDeg2', 'loop']);
  eq(c.vars, ['start', 'startHeadingDeg', 'loopPoints2', 'loop', 'loopPoints']);
  ok(k.includes('PathChain loopPoints = new PathBuilder().follow(CommonPoints.loop, CommonPoints.start2).build();'), k);
  ok(k.includes('// nowhere was left out: it has no length.'), k);
  checkPointsJava(exportPointsJava(e, { target: 'sixwheel' }), 'Point2d');
});
test('points and paths: the examples and the starter all export cleanly for both targets', () => {
  for (const ex of [STARTER, ...EXAMPLES]) {
    const d = exampleDoc(ex);
    eq(checkPointsJava(exportPointsJava(d), 'Point').vars.filter((v) => !/Points\d*$/.test(v)), pathNames(d).filter(Boolean), ex.id);
    checkPointsJava(exportPointsJava(d, { target: 'sixwheel' }), 'Point2d');
  }
});

section('Java import');
test('library API round trip: export -> parse -> same chain', () => {
  const d = sampleDoc();
  const parsed = parseJava(exportLibraryJava(d));
  eq(parsed.chains.length, 1); eq(parsed.chains[0].api, 'library');
  const back = chainsToDoc(parsed);
  eq(back.startPose, d.startPose);
  eq(toPathFile(back).segments, toPathFile(d).segments);
});
test('import can join paths that start near the previous end', () => {
  const src = 'new SixWheelPIDPathBuilder()' +
    '.addPurePursuitPath(new Point2d[]{ new Point2d(0, 0), new Point2d(20, 0) }, 1000)' +
    '.addPurePursuitPath(new Point2d[]{ new Point2d(21, 1), new Point2d(21, 30) }, 1000)' +
    '.addPurePursuitPath(new Point2d[]{ new Point2d(40, 40), new Point2d(50, 40) }, 1000).build();';
  const parsed = parseJava(src);
  const exact = chainsToDoc(parsed);
  ok(exact.segments[1].start !== null, 'without joining, a start 1.4 in away stays detached');
  const joined = chainsToDoc(parsed, undefined, undefined, { joinWithin: 6 });
  eq(joined.segments[1].start, null);
  eq(joined.segments[1].waypoints, [[21, 30]]);
  ok(joined.segments[2].start !== null, 'a start 21 in away is a real jump and stays detached');
});
test('6417 API round trip: export -> parse -> same polylines and timeouts', () => {
  const d = sampleDoc();
  d.segments.forEach((s) => { if (s.type === 'path') { s.maxPower = 1; s.markers = []; } });
  d.segments[5] = { type: 'turn', heading: 30, timeoutMs: 800 };
  d.segments[3].simMs = 0;
  const parsed = parseJava(exportSixWheelJava(d));
  eq(parsed.chains[0].api, 'sixwheel');
  const back = chainsToDoc(parsed);
  const a = toPathFile(back).segments, b = toPathFile(d).segments;
  eq(a, b);
});
test('points and paths round trip: export -> paste -> the same named paths, for both targets', () => {
  for (const target of ['library', 'sixwheel']) {
    const d = pointsDoc();
    const parsed = parseJava(exportPointsJava(d, { target }));
    eq(parsed.warnings, [], target);
    eq(parsed.chains.map((c) => c.name), ['preload', 'toSpike', 'backToShoot', 'park'], target);
    eq(parsed.startPose, d.startPose, target + ': start and startHeadingDeg give the start pose back');
    const back = chainsToDoc(parsed);
    const paths = d.segments.filter((s) => s.type === 'path');
    eq(back.segments.map((s) => s.name), paths.map((s) => s.name), target);
    eq(back.segments.map((s) => s.start), paths.map((s) => s.start), target + ': joined and detached starts');
    eq(back.segments.map((s) => s.waypoints), paths.map((s) => s.waypoints), target);
    eq(back.segments.map((s) => s.direction), paths.map((s) => s.direction), target);
    eq(back.segments.map((s) => s.timeoutMs), paths.map((s) => s.timeoutMs), target);
  }
  // A smoothed path comes back as the curve it was exported as.
  const d = pointsDoc(); d.segments[1].smooth = { mode: 'fillet', radius: 8 };
  for (const target of ['library', 'sixwheel']) {
    const back = chainsToDoc(parseJava(exportPointsJava(d, { target })));
    eq(back.segments[1].name, 'toSpike', target);
    eq(resolveDoc(back).segments[1].points, resolveDoc(d).segments[1].points, target);
  }
});
test('import picks path names up from the code: arrays, variables and methods', () => {
  const src = 'class CommonPoints { public static Pose2d startPos = new Pose2d(0, 0, 0); public static Point2d pickupPartnerPreload = new Point2d(20, 0); }\n'
    + 'Point2d[] toPreload = { CommonPoints.startPos, CommonPoints.pickupPartnerPreload };\n'
    + 'Path auto = new SixWheelPIDPathBuilder().addPurePursuitPath(toPreload, 900)'
    + '.addPurePursuitPath(new Point2d[]{ CommonPoints.pickupPartnerPreload, new Point2d(20, 30) }, 1000, true).build();\n'
    + 'PathChain scorePath = new PathBuilder().follow(CommonPoints.pickupPartnerPreload, CommonPoints.startPos).build();\n'
    + 'PathChain chain = new PathBuilder().follow(new Point(0, 0), new Point(5, 5)).build();';
  const p = parseJava(src);
  eq(p.warnings, []);
  eq(p.chains.map((c) => c.segments.filter((s) => s.type === 'path').map((s) => s.name)), [['toPreload', 'auto2'], ['scorePath'], [undefined]]);
  eq(p.chains[0].segments[0].points, [[0, 0], [20, 0]]);
  eq(p.chains[1].segments[0].points, [[20, 0], [0, 0]]);
  const doc = chainsToDoc(p);
  eq(pathNames(doc), ['toPreload', 'auto2', 'scorePath', 'path1']);
  eq('name' in doc.segments[3], false);
  // The fixture names its chains by method: one path takes the name, several are numbered.
  const cb = parseJava(readText('test/fixtures/CloseBlueAuto.java'));
  eq(cb.chains[0].segments[0].name, 'preload');
  eq(cb.chains[1].segments.filter((s) => s.type === 'path').map((s) => s.name), ['spikeMiddle1', 'spikeMiddle2', 'spikeMiddle3']);
});
const closeBlue = readText('test/fixtures/CloseBlueAuto.java');
test('real 6417 auto: CloseBlueAuto.java parses into its seven builder chains', () => {
  ok(closeBlue !== null, 'fixture missing');
  const p = parseJava(closeBlue);
  eq(p.chains.map((c) => c.name), ['preload', 'spikeMiddle', 'firstIntakeCycle', 'restIntakeCycle', 'spikeClose', 'spikeFar', 'park']);
  near(p.startPose.x, -53.66); near(p.startPose.y, -51.5); near(p.startPose.heading, 49.79, 0.01);
  const pre = p.chains[0].segments;
  eq(pre.map((s) => s.type), ['path', 'event', 'waitUntil']);
  eq(pre[0].points, [[-53.66, -51.5], [-41.27, -38.87]]); eq(pre[0].timeoutMs, 1000); eq(pre[0].direction, 'auto');
  eq(pre[2].timeoutMs, 200);
  const mid = p.chains[1].segments;
  eq(mid.map((s) => s.type), ['path', 'path', 'event', 'path', 'wait', 'event', 'wait']);
  eq(mid[0].points.length, 5);
  eq(mid[3].direction, 'reverse'); eq(mid[3].timeoutMs, 1500);
  eq(mid[3].points[3], [-4, -12], 'the shootingPose field is resolved');
  eq(mid[1].points[3], [9, -56.29]);
  eq(mid[4].ms, 500);
  ok(p.chains[4].segments[2].type === 'event' && p.chains[4].segments[3].points.length === 2, 'commented-out points are ignored');
  eq(p.warnings, []);
});
test('real 6417 auto: imported chain simulates end to end without NaN', () => {
  const p = parseJava(closeBlue);
  const doc = chainsToDoc(p, [0, 1, 2]);
  eq(doc.alliance, 'blue');
  eq(doc.segments[0].start, null, 'first path starts at the start pose');
  ok(doc.segments.some((s) => s.type === 'path' && s.start), 'paths that do not start at the previous end keep their own start');
  const res = resolveDoc(doc);
  const tr = simulate(res, CFG, ROBOT);
  ok(tr.finishedMs !== null, 'chain did not finish');
  ok(tr.x.every(isFinite) && tr.y.every(isFinite) && tr.left.every(isFinite));
  note('preload + middle spike + first gate cycle: ' + (tr.finishedMs / 1000).toFixed(2) + ' s simulated, '
    + tr.segInfo.filter((s) => s.timedOut).length + ' timed-out segment(s)');
});
test('real 6417 auto: FarBlueAuto.java resolves expressions and Math.toRadians start pose', () => {
  const far = readText('test/fixtures/FarBlueAuto.java');
  ok(far !== null, 'fixture missing');
  const p = parseJava(far);
  ok(p.chains.length >= 5, 'chains: ' + p.chains.length);
  eq(p.startPose, { x: 62, y: -7, heading: -90 });
  const hp = p.chains.find((c) => c.name === 'intakeHP');
  ok(hp, 'intakeHP chain; got ' + p.chains.map((c) => c.name));
  eq(hp.segments[0].points, [[47, -9], [57, -45], [60, -55], [62, -63]]);
  const shoot = p.chains.find((c) => c.name === 'shootHP');
  eq(shoot.segments[0].direction, 'reverse'); eq(shoot.segments[1], { type: 'turn', heading: -80, timeoutMs: 500 });
});
test('importer survives junk, lambdas with nested parens, and bare point lists', () => {
  eq(parseJava('hello world').chains.length, 0);
  const p = parseJava('new Point2d(1, 2), new Point2d(3.5, -4), new Point2d(7, 7)');
  eq(p.chains[0].segments[0].points, [[1, 2], [3.5, -4], [7, 7]]);
  const q = parseJava('PathChain c = new PathBuilder().startPose(0,0,90).follow(new Point(0,0), new Point(0, 2*12))'
    + '.run(() -> { foo(bar(1), ")"); }).waitUntil(() -> a.b(c(1)), 300).turnToPoint(1, 2).turnTo(-45).timeout(700).build();');
  eq(q.chains[0].segments.map((s) => s.type), ['path', 'event', 'waitUntil', 'turnToPoint', 'turn']);
  eq(q.chains[0].segments[0].points[1], [0, 24]); eq(q.chains[0].segments[4].timeoutMs, 700);
  eq(q.chains[0].startPose, { x: 0, y: 0, heading: 90 });
});

// ---------------------------------------------------------------------------------------------
section('collision + warnings');
test('footprint corners and wall overlap', () => {
  const fp = footprint(0, 0, 0, 18, 16);
  eq(fp, [[9, 8], [9, -8], [-9, -8], [-9, 8]]);
  eq(wallOverlap(footprint(60, 0, 0, 18, 18), 72), 0);
  near(wallOverlap(footprint(65, 0, 0, 18, 18), 72), 2);
  ok(wallOverlap(footprint(62, 0, Math.PI / 4, 18, 18), 72) > 2, 'rotated corners stick out further');
});
test('convexIntersect (SAT)', () => {
  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]];
  ok(convexIntersect(sq, [[1, 1], [3, 1], [3, 3], [1, 3]]));
  ok(!convexIntersect(sq, [[2, 0], [4, 0], [4, 2], [2, 2]]), 'touching edges do not count');
  ok(!convexIntersect(sq, [[3, 3], [5, 3], [4, 5]]));
  ok(convexIntersect(sq, [[-1, 1], [1, -1], [3, 1], [1, 3]]));
});
test('6417 close start pose (backed up to the goal) is not flagged', () => {
  const d = EXAMPLES.find((e) => e.id === 'close_blue_preload').doc;
  const res = resolveDoc(d), tr = simulate(res, CFG, ROBOT, { coastMs: 1500 });
  const w = computeWarnings(res, tr, ROBOT, CFG);
  eq(w.filter((x) => x.level === 'error'), []);
  ok(!w.some((x) => /goal|wall/.test(x.message)));
});
test('driving into the goal, through a wall, timing out and sharp corners are all reported', () => {
  const d = newDoc();
  d.startPose = { x: -30, y: -30, heading: 225 };
  d.segments = [{ ...newSegment('path'), waypoints: [[-62, -62]], timeoutMs: 3000 }];
  let res = resolveDoc(d), tr = simulate(res, CFG, ROBOT);
  ok(computeWarnings(res, tr, ROBOT, CFG).some((w) => w.kind === 'collision' && /Blue goal/.test(w.message)), 'goal hit');
  d.startPose = { x: 40, y: 0, heading: 0 };
  d.segments = [{ ...newSegment('path'), waypoints: [[70, 0], [70, 30]], timeoutMs: 600 }];
  res = resolveDoc(d); tr = simulate(res, CFG, ROBOT);
  const w = computeWarnings(res, tr, ROBOT, CFG);
  ok(w.some((x) => /field wall/.test(x.message)), 'wall');
  ok(w.some((x) => x.kind === 'timeout' && /Timed out/.test(x.message) && /short of its end/.test(x.message)), 'timeout: ' + JSON.stringify(w.map((x) => x.message)));
  ok(w.some((x) => x.kind === 'corner' && /90° corner/.test(x.message)), 'corner');
  d.segments = [{ ...newSegment('wait'), ms: 31000 }];
  res = resolveDoc(d); tr = simulate(res, CFG, ROBOT);
  ok(computeWarnings(res, tr, ROBOT, CFG).some((x) => /30 s autonomous/.test(x.message)), 'period');
});
test('collisions: one per contact, with the stretch of path the robot was on', () => {
  // Into the blue goal's corner: the robot touches the goal well before the end of the path.
  const d = newDoc();
  d.startPose = { x: -30, y: -30, heading: 225 };
  d.segments = [{ ...newSegment('path'), waypoints: [[-62, -62]], timeoutMs: 3000 }];
  const res = resolveDoc(d), tr = simulate(res, CFG, ROBOT);
  const hits = findCollisions(res, tr, ROBOT);
  const g = hits.find((c) => c.what === 'the Blue goal');
  ok(g, 'the blue goal is named: ' + JSON.stringify(hits.map((c) => c.what)));
  ok(hits.every((c) => c.seg === 0), 'all in the one path, coasting included');
  eq(hits.filter((c) => c.id === 'blueGoal').length, 1, 'one contact, one entry');
  ok(g.t1 > g.t0 && g.i1 > g.i0, 'a time span');
  const len = Math.hypot(32, 32);
  ok(g.s0 !== null && g.s1 > g.s0 && g.s0 > 0 && g.s1 <= len + 1e-9, 'a stretch inside the path: ' + g.s0 + '..' + g.s1);
  ok(g.s1 > len - 2, 'it runs on to where the robot stops');
  // The stretch starts about where the robot was at first contact.
  const p0 = subPath(res.segments[0].points, g.s0, g.s1)[0];
  ok(Math.hypot(p0[0] - g.pose.x, p0[1] - g.pose.y) < 3, 'stretch starts at the first contact');
  // Warnings: called collisions, and no step numbers in the text (the interface names the path).
  const w = computeWarnings(res, tr, ROBOT, CFG, { collisions: hits });
  const cw = w.filter((x) => x.kind === 'collision');
  eq(cw.length, hits.length);
  ok(cw.every((x) => x.level === 'error' && x.segment === 0 && !/segment|step/i.test(x.message)), JSON.stringify(cw.map((x) => x.message)));
  ok(/^Hits the Blue goal (from|at) /.test(cw.find((x) => /goal/.test(x.message)).message));
  // Collision detection off: nothing about hits.
  ok(!computeWarnings(res, tr, ROBOT, CFG, { collisions: false }).some((x) => x.kind === 'collision'));
});
test('subPath cuts a polyline between two distances along it', () => {
  const P = [[0, 0], [10, 0], [10, 10]];
  eq(subPath(P, 2, 5), [[2, 0], [5, 0]]);
  eq(subPath(P, 5, 15), [[5, 0], [10, 0], [10, 5]]);
  eq(subPath(P, 0, 20), [[0, 0], [10, 0], [10, 10]]);
});
test('field schematic sanity: goals in the -x corners, mirrored pairs', () => {
  const b = FIELD.obstacles.find((o) => o.id === 'blueGoal'), r = FIELD.obstacles.find((o) => o.id === 'redGoal');
  ok(b.poly.every((p) => p[0] <= -47 && p[1] <= -47)); ok(r.poly.every((p) => p[0] <= -47 && p[1] >= 47));
  // ramps run along the side walls from the goal to a gate near x = 0, mirrored for red
  const br = FIELD.ramps.find((o) => o.id === 'blueRamp'), rr = FIELD.ramps.find((o) => o.id === 'redRamp');
  ok(br.poly.every((p) => p[1] <= -65)); ok(rr.poly.every((p) => p[1] >= 65));
  eq(FIELD.gates.map((g) => g.id).sort(), ['blueGate', 'redGate']);
  eq(FIELD.artifacts.length, 24);
  ok(FIELD.artifacts.every((a) => FIELD.artifacts.some((m) => m.x === a.x && m.y === -a.y && m.color === a.color)));
});

test('BIOBUZZ field: point symmetric, and the choice is saved with the path', () => {
  const b = FIELDS.biobuzz;
  eq(Object.keys(FIELDS), ['decode', 'biobuzz']);
  // every solid thing has a partner turned half a turn about the centre
  const key = (o) => JSON.stringify(o.poly.map((p) => [Math.round(p[0] * 100), Math.round(p[1] * 100)]).sort());
  const turned = (o) => JSON.stringify(o.poly.map((p) => [Math.round(-p[0] * 100), Math.round(-p[1] * 100)]).sort());
  for (const o of b.obstacles) ok(b.obstacles.some((m) => m.alliance !== o.alliance && key(m) === turned(o)), o.id + ' has no partner');
  eq(b.obstacles.filter((o) => /Flower/.test(o.id)).length, 4);
  eq(b.overhead.length, 4);
  // red is on the -x side
  ok(b.obstacles.find((o) => o.id === 'redHiveBar').poly.every((p) => p[0] < 0));
  // setField switches what FIELD means, and falls back to DECODE
  eq(setField('biobuzz').id, 'biobuzz'); eq(FIELD.id, 'biobuzz');
  eq(setField('nope').id, 'decode'); eq(FIELD.id, 'decode');
  // the field rides in the path file's editor block
  const d = sampleDoc(); d.field = 'biobuzz';
  eq(fromPathFile(serializePathFile(d)).field, 'biobuzz');
  eq('field' in fromPathFile(serializePathFile(sampleDoc())), false);
});

// ---------------------------------------------------------------------------------------------
section('share links, logs, examples, auto-tune');
test('base64url + utf8 round trip (all tail lengths, non-ASCII)', () => {
  for (const s of ['', 'a', 'ab', 'abc', 'abcd', 'héllo → 🤖', '{"x":[1,2,3]}']) eq(utf8Decode(b64urlDecode(b64urlEncode(utf8Encode(s)))), s);
  ok(!/[+/=]/.test(b64urlEncode(Uint8Array.from([251, 255, 254, 62, 63]))));
});
test('plain share link round trip of a whole path', () => {
  const f = toPathFile(sampleDoc());
  const hash = encodePlain(f);
  ok(hash.startsWith('p='));
  eq(decodePlain(hash.slice(2)), f);
  eq(fromPathFile(decodePlain(hash.slice(2))), sampleDoc());
});
test('log CSV: SPEC 6.5 format round trips through the sim writer', () => {
  const tr = runGolden('g2_corner');
  const L = parseLog(traceToLogCsv(tr, ROBOT, 'test'));
  eq(L.format, 'library'); eq(L.n, tr.n); eq(L.comments, ['test']);
  near(L.x[50], tr.x[50], 1e-4); near(L.h[50], tr.h[50], 1e-4); near(L.left[50], tr.left[50], 1e-4);
  eq(L.t[3], 60); ok(isNaN(L.goalX[L.n - 1]) || isFinite(L.goalX[L.n - 1]));
});
test('log CSV: 6417 PurePursuitLogger format', () => {
  const head = 'timestamp_ms,robot_x,robot_y,robot_heading_deg,vel_x,vel_y,angular_vel,target_x,target_y,dist_remaining,segment_idx,linear_error,linear_p,linear_d,linear_out,heading_current_deg,heading_target_deg,heading_err_deg,heading_p,heading_d,heading_out,backwards,lookahead';
  const L = parseLog(head + '\n1000,1,2,45,3,4,0.1,10,11,30,0,30,1.1,0,0.8,45,50,5,0.1,0,0.1,false,15\n1025,1.5,2.5,46,3,4,0.1,10,11,29,1,29,1.1,0,1.5,46,50,4,0.1,0,-0.5,true,15\n');
  eq(L.format, '6417'); eq(L.n, 2); eq(L.t, [0, 25]); eq(L.speed[0], 5); eq(L.rev, [0, 1]); eq(L.seg, [0, 1]);
  near(L.left[0], 0.7); near(L.right[0], 0.9); near(L.left[1], 1); near(L.right[1], 0.5); eq(L.approxWheels, true);
  throws(() => parseLog('a,b,c\n1,2,3'));
});
test('every built-in example resolves, simulates to the end, and round-trips', () => {
  for (const ex of EXAMPLES) {
    const res = resolveDoc(ex.doc);
    eq(res.issues, [], ex.id);
    const tr = simulate(res, CFG, ROBOT);
    ok(tr.finishedMs !== null && tr.finishedMs < 30000, ex.id + ' finished=' + tr.finishedMs);
    eq(fromPathFile(serializePathFile(ex.doc)), ex.doc, ex.id);
    note(ex.id + ': ' + (tr.finishedMs / 1000).toFixed(2) + ' s, ' + tr.segInfo.filter((s) => s.timedOut).length + ' timeout(s)');
  }
});
test('the page opens on 6417’s BIOBUZZ example path', () => {
  const d = firstDoc();
  eq(d.field, 'biobuzz');
  eq(d.alliance, 'red');
  eq(d.startPose, { x: -10.75, y: -63.2, heading: 90 });
  eq(d.segments.map((s) => s.type), ['path', 'path', 'turn', 'path', 'path', 'path', 'path', 'path']);
  eq(pathNames(d).filter(Boolean), ['IntakeFromGarden', 'ShootFarHive1', 'IntakeAndShootFarFlower', 'SetupCloseFlower',
    'IntakeCloseFlower', 'ShootCloseFlower', 'ParkPath']);
  eq(hasSequencing(d), false);
  ok(d.segments.filter((s) => s.type === 'path').every((s) => s.start === null), 'every path is joined to the one before');
  ok(FIELDS[d.field], 'a field the visualizer can draw');
  const res = resolveDoc(d);
  eq(res.issues, []);
  const tr = simulate(res, CFG, ROBOT, { maxMs: 60000, coastMs: 1500 });
  eq(tr.x[0], -10.75); eq(tr.y[0], -63.2);
  ok(tr.finishedMs !== null && tr.finishedMs < 30000, 'finishes inside autonomous');
  eq(fromPathFile(serializePathFile(d)), d, 'the field and the names survive a save and reopen');
  ok(firstDoc() !== firstDoc(), 'a fresh copy every time');
  // The examples are DECODE paths: their docs name no field, which means DECODE.
  for (const ex of [STARTER, ...EXAMPLES]) ok(!('field' in exampleDoc(ex)), ex.id + ' has no field');
});
test('the close blue auto example: 6417\u2019s paths only, nothing to warn about', () => {
  const d = exampleDoc(STARTER);
  eq(d.segments.length, 11);
  ok(d.segments.every((s) => s.type === 'path'), 'paths only');
  eq(pathNames(d), ['preload', 'spikeMiddle1', 'spikeMiddle2', 'spikeMiddle3', 'firstIntakeCycleIn', 'firstIntakeCycleOut',
    'restIntakeCycleIn', 'restIntakeCycleOut', 'spikeClose1', 'spikeClose2', 'park']);
  eq(hasSequencing(d), false);
  ok(d.segments.every((s) => s.start === null && s.smooth.mode === 'none' && s.timeoutMs === 5000 && s.maxPower === 1), 'joined end to start, defaults otherwise');
  eq(d.segments.filter((s) => s.direction === 'reverse').length, 3);
  const res = resolveDoc(d);
  eq(res.issues, []);
  const tr = simulate(res, CFG, ROBOT, { maxMs: 60000, coastMs: 1500 });
  ok(tr.finishedMs !== null && tr.finishedMs < 30000);
  eq(computeWarnings(res, tr, ROBOT, CFG), []);
  eq(fromPathFile(serializePathFile(d)), d);
  eq(STARTER.doc.segments.some((s) => 'name' in s), false, 'exampleDoc() works on a copy');
});
test('every example names each of its paths', () => {
  for (const ex of [STARTER, ...EXAMPLES]) {
    const n = ex.doc.segments.filter((s) => s.type === 'path').length;
    eq(ex.paths.length, n, ex.id);
    eq(pathNames(exampleDoc(ex)).filter(Boolean), ex.paths, ex.id + ': names are valid and unique as written');
  }
});
test('spec/examples/*.path.json match the built-in examples', () => {
  for (const ex of EXAMPLES) {
    const text = readText('../spec/examples/' + ex.id + '.path.json');
    ok(text !== null, 'missing spec/examples/' + ex.id + '.path.json (run test/write-examples.sh)');
    eq(text, serializePathFile(ex.doc), ex.id);
  }
});
test('path files written by the Java side (spec/examples/g*.path.json) load and match the golden scenarios', () => {
  let found = 0;
  for (const name of Object.keys(SCENARIOS)) {
    const text = readText('../spec/examples/' + name + '.path.json');
    if (text === null) continue;
    found++;
    const res = resolveDoc(fromPathFile(text));
    eq(res.startPose, SCENARIOS[name].startPose, name);
    eq(res.segments.map((s) => s.type), SCENARIOS[name].segments.map((s) => s.type), name);
    res.segments.forEach((s, i) => { if (s.type === 'path') { eq(s.points, SCENARIOS[name].segments[i].points, name); eq(s.direction, SCENARIOS[name].segments[i].direction, name); } });
    const a = simulate(res, CFG, ROBOT, { maxMs: 10000 }), b = runGolden(name);
    eq(a.x, b.x, name + ' trajectory');
  }
  if (!found) return 'skip';
});
test('auto-tune never makes the cost worse and reports progress', () => {
  const chain = resolveDoc(EXAMPLES.find((e) => e.id === 'smoothing_demo').doc);
  const tuner = createTuner(chain, CFG, ROBOT, { maxEvals: 40 });
  let s = tuner.state;
  while (!s.done) s = tuner.step();
  ok(s.bestCost <= s.baseCost); ok(s.evals <= 41);
  for (let i = 1; i < s.history.length; i++) ok(s.history[i] <= s.history[i - 1] + 1e-12);
  near(runCost(simulate(chain, s.best, ROBOT, { maxMs: 40000 })).cost, s.bestCost, 1e-9);
  note('cost ' + s.baseCost.toFixed(3) + ' -> ' + s.bestCost.toFixed(3) + ' in ' + s.evals + ' sims');
});

test('brand constant', () => { eq(BRAND, 'Treadline'); });

remoteTests();

finish();
