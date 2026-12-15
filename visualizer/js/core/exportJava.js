// Java code generation for the library API (SPEC 7) and 6417's SixWheelPIDPathBuilder. No DOM.
import { resolveDoc, pathNames, uniqueName } from './pathfile.js';
import { DEFAULT_TIMEOUT_MS } from './defaults.js';

export function fmt(v) {
  let r = Math.round(v * 1000) / 1000;
  if (r === 0) r = 0;
  return String(r);
}
const jstr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
const comment = (s) => String(s).replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ');
const wrap180 = (a) => { while (a > 180) a -= 360; while (a <= -180) a += 360; return a; };

function pointList(points, ctor, indent, perLine) {
  const items = points.map((p) => 'new ' + ctor + '(' + fmt(p[0]) + ', ' + fmt(p[1]) + ')');
  if (items.length <= 2 && !perLine) return { inline: true, text: items.join(', ') };
  const lines = [];
  const per = perLine || 3;
  for (let i = 0; i < items.length; i += per) lines.push(indent + items.slice(i, i + per).join(', '));
  return { inline: false, text: lines.join(',\n') };
}

/** Library API (org.blucruftc.pathing). opts: { varName, includeImports } */
export function exportLibraryJava(doc, opts) {
  opts = opts || {};
  const r = resolveDoc(doc);
  const v = opts.varName || 'chain';
  const I = '    ', I2 = '        ', I3 = '            ';
  const out = [];
  if (opts.includeImports !== false) out.push('import org.blucruftc.pathing.*;', '');
  out.push('// ' + comment(doc.name || 'untitled') + ' (' + (doc.alliance === 'red' ? 'red' : 'blue') + ' alliance)');
  out.push('PathChain ' + v + ' = new PathBuilder()');
  out.push(I + '.startPose(' + fmt(r.startPose.x) + ', ' + fmt(r.startPose.y) + ', ' + fmt(r.startPose.heading) + ')');
  const names = new Set(), conds = new Set();
  r.segments.forEach((s, i) => {
    switch (s.type) {
      case 'path': {
        if (s.points.length < 2) { out.push(I + '// (skipped a zero-length path)'); break; }
        // A path that starts where the last one ended is written with driveTo, which leaves the
        // shared point out, so each spot on the field appears once in the code.
        const linked = !(doc.segments[i] && doc.segments[i].start);
        const m = linked
          ? (s.direction === 'forward' ? 'driveForwardTo' : s.direction === 'reverse' ? 'driveReverseTo' : 'driveTo')
          : (s.direction === 'forward' ? 'followForward' : s.direction === 'reverse' ? 'followReverse' : 'follow');
        const pts = linked ? s.points.slice(1) : s.points;
        if (linked && pts.length === 1) { out.push(I + '.' + m + '(' + fmt(pts[0][0]) + ', ' + fmt(pts[0][1]) + ')'); }
        else {
          const pl = pointList(pts, 'Point', I3);
          if (pl.inline) out.push(I + '.' + m + '(' + pl.text + ')');
          else out.push(I + '.' + m + '(', pl.text + ')');
        }
        if (s.timeoutMs !== DEFAULT_TIMEOUT_MS) out.push(I2 + '.timeout(' + fmt(s.timeoutMs) + ')');
        if (s.maxPower !== 1) out.push(I2 + '.maxPower(' + fmt(s.maxPower) + ')');
        for (const mk of s.markers) { out.push(I2 + '.marker(' + fmt(mk.at) + ', ' + jstr(mk.name) + ')'); names.add(mk.name); }
        break;
      }
      case 'turn': out.push(I + '.turnTo(' + fmt(s.heading) + ').timeout(' + fmt(s.timeoutMs) + ')'); break;
      case 'turnToPoint':
        out.push(I + '.turnToPoint(' + fmt(s.x) + ', ' + fmt(s.y) + (s.reverse ? ', true' : '') + ').timeout(' + fmt(s.timeoutMs) + ')');
        break;
      case 'wait': out.push(I + '.waitMs(' + fmt(s.ms) + ')'); break;
      case 'waitUntil': out.push(I + '.waitUntil(' + jstr(s.condition) + ', ' + fmt(s.timeoutMs) + ')' + (s.simMs ? '.simMs(' + fmt(s.simMs) + ')' : '')); conds.add(s.condition); break;
      case 'event': out.push(I + '.event(' + jstr(s.name) + ')'); names.add(s.name); break;
    }
  });
  out.push(I + '.build();');
  if (names.size || conds.size) out.push('');
  for (const n of names) out.push(v + '.on(' + jstr(n) + ', () -> { /* TODO */ });');
  for (const c of conds) out.push(v + '.when(' + jstr(c) + ', () -> true /* TODO */);');
  return out.join('\n') + '\n';
}

/** 6417's SixWheelPIDPathBuilder (Decode repo). opts: { mapped, varName } */
export function exportSixWheelJava(doc, opts) {
  opts = opts || {};
  const r = resolveDoc(doc);
  const mapped = !!opts.mapped;
  const v = opts.varName || 'path';
  const I = '        ', I2 = '                ';
  const out = [];
  out.push('// ' + comment(doc.name || 'untitled') + ' (' + (doc.alliance === 'red' ? 'red' : 'blue') + ' alliance'
    + (mapped ? ', points are mapped through Globals.mapPoint at build time' : '') + ')');
  out.push('// Start pose: new Pose2d(' + fmt(r.startPose.x) + ', ' + fmt(r.startPose.y) + ', Math.toRadians(' + fmt(r.startPose.heading) + '))');
  out.push('Path ' + v + ' = new SixWheelPIDPathBuilder()');
  const pathM = mapped ? 'addMappedPurePursuitPath' : 'addPurePursuitPath';
  const turnM = mapped ? 'addMappedTurnTo' : 'addTurnTo';
  let cursor = [r.startPose.x, r.startPose.y];
  let count = 0;
  r.segments.forEach((s) => {
    switch (s.type) {
      case 'path': {
        if (s.points.length < 2) { out.push(I + '// (skipped a zero-length path)'); break; }
        const pl = pointList(s.points, 'Point2d', I2, 1);
        const tail = s.direction === 'forward' ? ', false' : s.direction === 'reverse' ? ', true' : '';
        out.push(I + '.' + pathM + '(new Point2d[] {', pl.text, I + '}, ' + fmt(s.timeoutMs) + tail + ')');
        if (s.maxPower !== 1) out.push(I + '// not supported: maxPower(' + fmt(s.maxPower) + ')');
        for (const mk of s.markers) out.push(I + '// not supported: marker(' + fmt(mk.at) + ', ' + jstr(comment(mk.name)) + ')');
        cursor = s.points[s.points.length - 1];
        count++;
        break;
      }
      case 'turn': out.push(I + '.' + turnM + '(' + fmt(s.heading) + ', ' + fmt(s.timeoutMs) + ')'); count++; break;
      case 'turnToPoint': {
        const h = wrap180(Math.atan2(s.y - cursor[1], s.x - cursor[0]) * 180 / Math.PI + (s.reverse ? 180 : 0));
        out.push(I + '.' + turnM + '(' + fmt(h) + ', ' + fmt(s.timeoutMs) + ')   // turnToPoint(' + fmt(s.x) + ', ' + fmt(s.y)
          + (s.reverse ? ', reverse' : '') + '): heading computed from the previous end point (' + fmt(cursor[0]) + ', ' + fmt(cursor[1]) + ')');
        count++;
        break;
      }
      case 'wait':
        if (!count) out.push(I + '// note: waitMilliseconds needs a segment before it in SixWheelPIDPathBuilder');
        out.push(I + '.waitMilliseconds(' + fmt(s.ms) + ')'); count++; break;
      case 'waitUntil':
        if (!count) out.push(I + '// note: waitUntil needs a segment before it in SixWheelPIDPathBuilder');
        out.push(I + '.waitUntil(() -> false /* ' + comment(s.condition) + ' */, ' + fmt(s.timeoutMs) + ')'); count++; break;
      case 'event': out.push(I + '.callback(() -> { /* ' + comment(s.name) + ' */ })'); break;
    }
  });
  out.push(I + '.build();');
  return out.join('\n') + '\n';
}

/**
 * "Points and paths": a CommonPoints class that holds every spot once, then one line per path
 * that refers to those names. The paths are separate so the team's own code can run them in any
 * order with its own actions in between. opts: { target: 'library' (default) | 'sixwheel' }
 *
 * Points are named `start`, each path's end point after the path, and the points in between
 * <path>Via1, <path>Via2... A point at the same coordinates as an earlier one reuses its name.
 */
export function exportPointsJava(doc, opts) {
  const six = !!opts && opts.target === 'sixwheel';
  const T = six ? 'Point2d' : 'Point';
  const r = resolveDoc(doc), names = pathNames(doc);
  const I = '    ', I2 = '        ';
  const key = (p) => fmt(p[0]) + ',' + fmt(p[1]);
  const lit = (p) => 'new ' + T + '(' + fmt(p[0]) + ', ' + fmt(p[1]) + ')';

  // Point names live in CommonPoints, path variables next to each other in the team's class.
  const pointNames = new Set(['startHeadingDeg']), byXY = new Map(), defs = [];
  const point = (p, name) => {
    const k = key(p);
    if (!byXY.has(k)) {
      const n = uniqueName(typeof name === 'function' ? name() : name, pointNames);
      pointNames.add(n); byXY.set(k, n); defs.push(I + 'public static ' + T + ' ' + n + ' = ' + lit(p) + ';');
    }
    return 'CommonPoints.' + byXY.get(k);
  };
  const vars = new Set(names.filter(Boolean));
  point([r.startPose.x, r.startPose.y], 'start');
  defs.push(I + 'public static double startHeadingDeg = ' + fmt(r.startPose.heading) + ';');

  const body = [];
  r.segments.forEach((s, i) => {
    switch (s.type) {
      case 'path': {
        const name = names[i], raw = r.raw[i];
        if (s.points.length < 2) { body.push('// ' + name + ' was left out: it has no length.'); break; }
        const pts = raw.filter((p, k) => !k || key(p) !== key(raw[k - 1]));
        const plain = pts.length === s.points.length && pts.every((p, k) => key(p) === key(s.points[k]));
        const dir = s.direction === 'forward' ? 'Forward' : s.direction === 'reverse' ? 'Reverse' : '';
        const first = point(s.points[0], name + 'Start');
        let via = 0;
        // Sharp corners: every waypoint is a named spot. Smoothed: only the two ends are.
        const refs = plain ? [first, ...pts.slice(1, -1).map((p) => point(p, () => name + 'Via' + (++via)))] : [first];
        const last = point(s.points[s.points.length - 1], name);
        refs.push(last);
        let arg = refs.join(', ');
        if (!plain) {
          const mode = doc.segments[i].smooth.mode === 'spline' ? 'spline' : 'rounded';
          body.push('// ' + name + ' has ' + mode + ' corners, so the points between its two ends are the smoothed curve',
            '// and cannot be named spots. Export again after moving one of its waypoints.');
          const inner = s.points.slice(1, -1).map(lit), rows = [];
          for (let k = 0; k < inner.length; k += 3) rows.push(I2 + inner.slice(k, k + 3).join(', ') + ',');
          arg = six ? name : uniqueName(name + 'Points', vars);
          vars.add(arg);
          body.push(T + '[] ' + arg + ' = {', I2 + first + ',', ...rows, I2 + last, six ? null : '};');
        }
        if (six) {
          const call = '   // .addPurePursuitPath(' + name + ', ' + fmt(s.timeoutMs) + (dir === 'Forward' ? ', false' : dir === 'Reverse' ? ', true' : '') + ')';
          body.push(plain ? T + '[] ' + name + ' = { ' + arg + ' };' + call : '};' + call);
          if (s.maxPower !== 1) body.push('// not supported by this builder: maxPower(' + fmt(s.maxPower) + ')');
          for (const mk of s.markers) body.push('// not supported by this builder: marker(' + fmt(mk.at) + ', ' + jstr(comment(mk.name)) + ')');
        } else {
          body.push('PathChain ' + name + ' = new PathBuilder().follow' + dir + '(' + arg + ')'
            + (s.timeoutMs !== DEFAULT_TIMEOUT_MS ? '.timeout(' + fmt(s.timeoutMs) + ')' : '')
            + (s.maxPower !== 1 ? '.maxPower(' + fmt(s.maxPower) + ')' : '')
            + s.markers.map((mk) => '.marker(' + fmt(mk.at) + ', ' + jstr(mk.name) + ')').join('')
            + '.build();');
        }
        break;
      }
      case 'turn': body.push('// then turn to ' + fmt(s.heading) + ' deg'); break;
      case 'turnToPoint': body.push('// then turn ' + (s.reverse ? 'the back of the robot to' : 'to face') + ' (' + fmt(s.x) + ', ' + fmt(s.y) + ')'); break;
      case 'wait': body.push('// then wait ' + fmt(s.ms) + ' ms'); break;
      case 'waitUntil': body.push('// then wait until "' + comment(s.condition) + '" (up to ' + fmt(s.timeoutMs) + ' ms)'); break;
      case 'event': body.push('// then event "' + comment(s.name) + '"'); break;
    }
  });

  const out = ['// ' + comment(doc.name || 'untitled') + ' (' + (doc.alliance === 'red' ? 'red' : 'blue') + ' alliance)', '',
    '// ---- CommonPoints.java: every spot on the field, once ----'];
  if (!six) out.push('import org.blucruftc.pathing.Point;', '');
  out.push('public class CommonPoints {', ...defs, '}', '');
  out.push(six
    ? '// ---- Your autonomous: one array per path, for SixWheelPIDPathBuilder ----'
    : '// ---- Your autonomous (import org.blucruftc.pathing.*): one PathChain per path ----');
  out.push(...body.filter((l) => l !== null));
  return out.join('\n') + '\n';
}
