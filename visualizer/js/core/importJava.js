// Parse pasted Java from either builder API into editor segments. No DOM.
// Understands 6417's SixWheelPIDPathBuilder and the library's PathBuilder (SPEC 7).
// It is a tolerant scanner, not a Java compiler: it resolves simple numeric fields and Point
// fields, balanced parentheses, and ignores what it cannot understand (with a warning).
import { DEFAULT_TIMEOUT_MS } from './defaults.js';
import { javaName } from './pathfile.js';

function stripComments(src) {
  let out = '', i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; }
    else if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; out += ' '; }
    else if (c === '"' || c === '\'') {
      const q = c; out += c; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') { out += src[i++]; } out += src[i++]; }
      out += q; i++;
    } else { out += c; i++; }
  }
  return out;
}

/** Index of the bracket matching the opener at `open`. */
function matchClose(s, open) {
  const pairs = { '(': ')', '{': '}', '[': ']' };
  const stack = [];
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === '\'') { const q = c; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } continue; }
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === ')' || c === '}' || c === ']') { stack.pop(); if (!stack.length) return i; }
  }
  return -1;
}

function splitTop(s) {
  const out = [];
  let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === '\'') {
      const q = c; cur += c; i++;
      while (i < s.length && s[i] !== q) { if (s[i] === '\\') cur += s[i++]; cur += s[i++]; }
      cur += q; continue;
    }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Tiny arithmetic evaluator: numbers, named constants, + - * / ( ), Math.toRadians/toDegrees/PI. */
function makeEval(consts) {
  const resolving = new Set();
  function evalExpr(text) {
    const toks = text.match(/\d+\.?\d*(?:[eE][-+]?\d+)?[dDfFlL]?|\.\d+[dDfF]?|[A-Za-z_][\w.]*|[-+*/()]/g);
    if (!toks) return NaN;
    let p = 0;
    const peek = () => toks[p];
    function primary() {
      const t = toks[p++];
      if (t === undefined) return NaN;
      if (t === '(') { const v = sum(); p++; return v; }
      if (t === '-') return -primary();
      if (t === '+') return primary();
      if (/^[\d.]/.test(t)) return parseFloat(t);
      if (t === 'Math.PI') return Math.PI;
      if (t === 'Math.toRadians' || t === 'Math.toDegrees' || t === 'Math.abs') {
        p++; const v = sum(); p++;
        return t === 'Math.toRadians' ? v * Math.PI / 180 : t === 'Math.toDegrees' ? v * 180 / Math.PI : Math.abs(v);
      }
      const name = t.replace(/^this\./, '');
      if (Object.prototype.hasOwnProperty.call(consts, name) && !resolving.has(name)) {
        resolving.add(name);
        const v = evalExpr(consts[name]);
        resolving.delete(name);
        return v;
      }
      return NaN;
    }
    function product() {
      let v = primary();
      while (peek() === '*' || peek() === '/') { const op = toks[p++]; const r = primary(); v = op === '*' ? v * r : v / r; }
      return v;
    }
    function sum() {
      let v = product();
      while (peek() === '+' || peek() === '-') { const op = toks[p++]; const r = product(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    const v = sum();
    return p < toks.length ? NaN : v;
  }
  return evalExpr;
}

const POINT_RE = /^new\s+(?:Point2d|Point|Vector2d|Pose2d|Pose)\s*\(([\s\S]*)\)$/;

function describeLambda(text, fallback) {
  const tagged = text.match(/__named\("([^"]*)"\)/);
  if (tagged) return tagged[1];
  const body = text.replace(/^\s*\(?[\w\s,]*\)?\s*->\s*/, '');
  let m = body.match(/new\s+([A-Z]\w*?)(?:Command)?\s*\(/g);
  if (m) {
    const names = m.map((x) => x.replace(/^new\s+/, '').replace(/\s*\($/, '').replace(/Command$/, ''))
      .filter((x) => !/^(Sequential|Parallel|Instant|Wait)(Group|CommandGroup)?$/.test(x) && x !== 'SequentialCommandGroup' && x !== 'ParallelCommandGroup');
    if (names.length) return lowerFirst(names[0]);
  }
  m = body.match(/([A-Za-z_]\w*)\s*\(\s*[^)]*\)\s*;?\s*}?\s*$/) || body.match(/([A-Za-z_]\w*)\s*\(/);
  if (m && !['if', 'for', 'while', 'new'].includes(m[1])) return m[1];
  const ident = body.match(/[A-Za-z_]\w*/);
  return ident ? ident[0] : fallback;
}
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const unquote = (s) => { const m = s.match(/^"((?:[^"\\]|\\.)*)"$/); return m ? m[1].replace(/\\(.)/g, '$1') : null; };

/**
 * Parse Java source. Returns
 *   { chains: [{ name, api: 'sixwheel'|'library'|'points', segments: [...editor segments], startPose|null }],
 *     startPose: {x, y, heading(deg)} | null, warnings: [string] }
 * Path segments come back with `points` (full polyline including the first point); use
 * chainsToDoc() to turn them into an editor document. A path has a `name` where the code names
 * it: the point array it was built from, or the variable or method that holds its chain.
 */
export function parseJava(source) {
  // Keep the names our own 6417 export writes as comments: `() -> { /* name */ }`, `() -> false /* name */`.
  const named = String(source)
    .replace(/->\s*\{\s*\/\*\s*([\w.\- ]+?)\s*\*\/\s*\}/g, '-> { __named("$1"); }')
    .replace(/->\s*(?:false|true)\s*\/\*\s*([\w.\- ]+?)\s*\*\//g, '-> __named("$1")');
  // "Points and paths" export for 6417's builder keeps the call in a comment: // .addPurePursuitPath(name, 1000, true)
  const commentCalls = {};
  for (const c of String(source).matchAll(/\/\/\s*\.addPurePursuitPath\(\s*([A-Za-z_]\w*)\s*,\s*([\d.]+)\s*(?:,\s*(true|false))?\s*\)/g)) {
    commentCalls[c[1]] = { timeoutMs: parseFloat(c[2]), direction: c[3] === 'true' ? 'reverse' : c[3] === 'false' ? 'forward' : 'auto' };
  }
  const src = stripComments(named);
  const warnings = [];
  // Simple fields / locals: numbers and points.
  const consts = {}, pointVars = {}, arrayVars = {};
  let m;
  const numRe = /\b(?:double|int|float|long)\s+([A-Za-z_]\w*)\s*=\s*([^;{}]+);/g;
  while ((m = numRe.exec(src))) consts[m[1]] = m[2];
  const evalExpr = makeEval(consts);
  const ptRe = /\b(?:Point2d|Point|Vector2d|Pose2d|Pose)\s+([A-Za-z_]\w*)\s*=\s*new\s+(?:Point2d|Point|Vector2d|Pose2d|Pose)\s*\(([^;]*)\)\s*;/g;
  while ((m = ptRe.exec(src))) {
    const a = splitTop(m[2]);
    if (a.length >= 2) pointVars[m[1]] = [evalExpr(a[0]), evalExpr(a[1])];
  }
  // A point or array by name: `shootingPose`, `this.shootingPose`, or through its class, `CommonPoints.shootingPose`.
  const bare = (t) => t.trim().replace(/^this\./, '');
  const lookup = (table, t) => {
    const name = bare(t);
    if (!/^[A-Za-z_][\w.]*$/.test(name)) return null;
    const short = name.slice(name.lastIndexOf('.') + 1);
    const key = Object.prototype.hasOwnProperty.call(table, name) ? name : Object.prototype.hasOwnProperty.call(table, short) ? short : null;
    return key === null ? null : { key, value: table[key] };
  };
  const parsePoint = (text) => {
    const t = text.trim();
    const pm = t.match(POINT_RE);
    if (pm) {
      const a = splitTop(pm[1]);
      if (a.length >= 2) {
        const x = evalExpr(a[0]), y = evalExpr(a[1]);
        if (isFinite(x) && isFinite(y)) return [x, y];
      }
      warnings.push('Could not evaluate point: ' + t.replace(/\s+/g, ' '));
      return null;
    }
    const mm = t.match(/^Globals\.mapPoint\s*\(([\s\S]*)\)$/);
    if (mm) return parsePoint(mm[1]);
    const pv = lookup(pointVars, t);
    if (pv && isFinite(pv.value[0]) && isFinite(pv.value[1])) return pv.value.slice();
    warnings.push('Unknown point "' + t.replace(/\s+/g, ' ').slice(0, 60) + '" was skipped.');
    return null;
  };
  const parsePointArray = (text) => {
    let t = text.trim();
    const am = t.match(/^new\s+(?:Point2d|Point)\s*\[\s*\]\s*\{([\s\S]*)\}$/) || t.match(/^\{([\s\S]*)\}$/);
    if (am) return splitTop(am[1]).map(parsePoint).filter(Boolean);
    const av = lookup(arrayVars, t);
    if (av) return av.value.map((p) => p.slice());
    warnings.push('Unknown point array "' + t.slice(0, 60) + '".');
    return [];
  };
  const arrRe = /\b(?:Point2d|Point)\s*\[\s*\]\s*([A-Za-z_]\w*)\s*=\s*(?:new\s+(?:Point2d|Point)\s*\[\s*\]\s*)?\{/g;
  while ((m = arrRe.exec(src))) {
    const open = src.indexOf('{', m.index + m[0].length - 1);
    const close = matchClose(src, open);
    if (close > 0) arrayVars[m[1]] = splitTop(src.slice(open + 1, close)).map(parsePoint).filter(Boolean);
  }

  // Start pose: 6417's getStartPose() { return new Pose2d(x, y, radians) }.
  let startPose = null;
  const spm = src.match(/getStartPose\s*\(\s*\)\s*\{[\s\S]*?new\s+Pose2d\s*\(/);
  if (spm) {
    const open = spm.index + spm[0].length - 1, close = matchClose(src, open);
    const a = splitTop(src.slice(open + 1, close));
    if (a.length >= 3) {
      const x = evalExpr(a[0]), y = evalExpr(a[1]), h = evalExpr(a[2]);
      if (isFinite(x) && isFinite(y) && isFinite(h)) startPose = { x, y, heading: round(h * 180 / Math.PI, 2) };
    }
  }
  // The "Points and paths" export: a point called start and a startHeadingDeg number.
  if (!startPose && pointVars.start && Object.prototype.hasOwnProperty.call(consts, 'startHeadingDeg')) {
    const h = evalExpr('startHeadingDeg');
    if (isFinite(pointVars.start[0]) && isFinite(pointVars.start[1]) && isFinite(h)) startPose = { x: pointVars.start[0], y: pointVars.start[1], heading: h };
  }

  const chains = [];
  const startRe = /new\s+(SixWheelPIDPathBuilder|PathBuilder)\s*\(\s*\)/g;
  while ((m = startRe.exec(src))) {
    const api = m[1] === 'PathBuilder' ? 'library' : 'sixwheel';
    // Name: enclosing method, or the variable being assigned.
    const before = src.slice(0, m.index);
    let name = null;
    const assign = before.match(/([A-Za-z_]\w*)\s*=\s*$/);
    const meth = [...before.matchAll(/\b([A-Za-z_]\w*)\s*\([^()]*\)\s*(?:throws\s+[\w.,\s]+)?\{/g)]
      .filter((x) => !['if', 'for', 'while', 'switch', 'catch', 'synchronized'].includes(x[1])).pop();
    const lastClassBrace = meth ? meth.index : -1;
    if (assign && before.lastIndexOf(assign[0]) > lastClassBrace && !/return\s*$/.test(before)) name = assign[1];
    const GENERIC = /^(run|runOpMode|init|initialize|onStart|start)$/;
    const ownMethod = meth && !GENERIC.test(meth[1]) ? meth[1] : null;
    // What the code calls this chain, if anything. Its paths take that name; a variable keeps its exact spelling.
    const pathBase = javaName(name && name !== 'chain' && name !== 'path' ? name : ownMethod ? prettyName(ownMethod) : '');
    if (!name && meth) name = meth[1];
    if (!name || name === 'chain' || name === 'path') name = ownMethod || name || 'chain' + (chains.length + 1);
    const chain = { name: prettyName(name), api, segments: [], startPose: null };
    let pos = m.index + m[0].length, evN = 0;
    const last = () => chain.segments[chain.segments.length - 1];
    const numArg = (t, label) => { const v = evalExpr(t || ''); if (!isFinite(v)) warnings.push(chain.name + ': could not evaluate ' + label + ' "' + String(t).slice(0, 40) + '".'); return v; };
    for (;;) {
      const call = src.slice(pos).match(/^\s*\.\s*([A-Za-z_]\w*)\s*\(/);
      if (!call) break;
      const open = pos + call[0].length - 1, close = matchClose(src, open);
      if (close < 0) { warnings.push(chain.name + ': unbalanced parentheses.'); break; }
      const args = splitTop(src.slice(open + 1, close));
      pos = close + 1;
      const method = call[1];
      const addPath = (points, timeoutMs, direction) => {
        if (points.length < 2) { warnings.push(chain.name + ': a path with fewer than 2 readable points was skipped.'); return false; }
        chain.segments.push({ type: 'path', points, direction, timeoutMs: isFinite(timeoutMs) ? timeoutMs : DEFAULT_TIMEOUT_MS, maxPower: 1, markers: [] });
        return true;
      };
      switch (method) {
        // ---- 6417 SixWheelPIDPathBuilder ----
        case 'addPurePursuitPath': case 'addMappedPurePursuitPath': {
          const pts = parsePointArray(args[0] || '');
          const arr = lookup(arrayVars, args[0] || '');
          const t = numArg(args[1], 'timeout');
          let direction = 'auto', thenTurn = null;
          if (args[2] !== undefined) {
            if (args[2] === 'true') direction = 'reverse';
            else if (args[2] === 'false') direction = 'forward';
            else thenTurn = numArg(args[2], 'heading');
          }
          if (method.startsWith('addMapped')) chain.mapped = true;
          if (addPath(pts, t, direction)) {
            if (arr) last().name = arr.key;
            if (thenTurn !== null && isFinite(thenTurn)) chain.segments.push({ type: 'turn', heading: thenTurn, timeoutMs: t });
          }
          break;
        }
        case 'addTurnTo': case 'addMappedTurnTo': {
          const h = numArg(args[0], 'heading');
          if (method.startsWith('addMapped')) chain.mapped = true;
          if (isFinite(h)) chain.segments.push({ type: 'turn', heading: h, timeoutMs: orDefault(numArg(args[1], 'timeout')) });
          break;
        }
        case 'waitMilliseconds': chain.segments.push({ type: 'wait', ms: orDefault(numArg(args[0], 'wait time'), 0) }); break;
        case 'callback': chain.segments.push({ type: 'event', name: describeLambda(args[0] || '', 'callback' + (++evN)) }); break;
        case 'addLineToX': case 'addSegment': case 'schedule': case 'setPower':
          warnings.push(chain.name + ': .' + method + '(...) is not supported and was skipped.'); break;
        // ---- library PathBuilder ----
        case 'startPose': {
          const x = numArg(args[0], 'x'), y = numArg(args[1], 'y'), h = numArg(args[2], 'heading');
          if (isFinite(x) && isFinite(y) && isFinite(h)) chain.startPose = { x, y, heading: h };
          break;
        }
        case 'follow': case 'followForward': case 'followReverse': {
          let pts;
          if (args.length === 1 && !POINT_RE.test(args[0]) && !lookup(pointVars, args[0])) pts = parsePointArray(args[0]);
          else pts = args.map(parsePoint).filter(Boolean);
          addPath(pts, DEFAULT_TIMEOUT_MS, method === 'follow' ? 'auto' : method === 'followForward' ? 'forward' : 'reverse');
          break;
        }
        case 'driveTo': case 'driveForwardTo': case 'driveReverseTo': {
          // Continues from the end of the last path in this chain (or its start pose).
          let pts;
          if (args.length === 2 && isFinite(evalExpr(args[0])) && isFinite(evalExpr(args[1]))) pts = [[evalExpr(args[0]), evalExpr(args[1])]];
          else if (args.length === 1 && !POINT_RE.test(args[0]) && !lookup(pointVars, args[0])) pts = parsePointArray(args[0]);
          else pts = args.map(parsePoint).filter(Boolean);
          const prevPath = [...chain.segments].reverse().find((x) => x.type === 'path');
          const from = prevPath ? prevPath.points[prevPath.points.length - 1] : chain.startPose ? [chain.startPose.x, chain.startPose.y] : null;
          if (!from) { warnings.push(chain.name + ': .' + method + '(...) has no startPose or earlier path to continue from; it starts at (0, 0).'); }
          if (addPath([(from || [0, 0]).slice(), ...pts], DEFAULT_TIMEOUT_MS, method === 'driveTo' ? 'auto' : method === 'driveForwardTo' ? 'forward' : 'reverse')) last().linked = true;
          break;
        }
        case 'timeout': { const t = numArg(args[0], 'timeout'); if (last() && isFinite(t) && 'timeoutMs' in last()) last().timeoutMs = t; break; }
        case 'simMs': { const t = numArg(args[0], 'simMs'); if (last() && last().type === 'waitUntil' && isFinite(t)) last().simMs = t; break; }
        case 'maxPower': { const p = numArg(args[0], 'maxPower'); if (last() && last().type === 'path' && isFinite(p)) last().maxPower = p; break; }
        case 'marker': {
          const at = numArg(args[0], 'marker position');
          if (last() && last().type === 'path' && isFinite(at)) last().markers.push({ at, name: unquote(args[1] || '') || describeLambda(args[1] || '', 'marker') });
          break;
        }
        case 'event': chain.segments.push({ type: 'event', name: unquote(args[0] || '') || 'event' + (++evN) }); break;
        case 'run': chain.segments.push({ type: 'event', name: describeLambda(args[0] || '', 'run' + (++evN)) }); break;
        case 'waitMs': chain.segments.push({ type: 'wait', ms: orDefault(numArg(args[0], 'wait time'), 0) }); break;
        case 'waitUntil': {
          const q = unquote(args[0] || '');
          chain.segments.push({ type: 'waitUntil', condition: q || describeLambda(args[0] || '', 'condition'),
            timeoutMs: orDefault(numArg(args[1], 'timeout')), simMs: 0 });
          break;
        }
        case 'turnTo': { const h = numArg(args[0], 'heading'); if (isFinite(h)) chain.segments.push({ type: 'turn', heading: h, timeoutMs: DEFAULT_TIMEOUT_MS }); break; }
        case 'turnToPoint': {
          const x = numArg(args[0], 'x'), y = numArg(args[1], 'y');
          if (isFinite(x) && isFinite(y)) chain.segments.push({ type: 'turnToPoint', x, y, reverse: args[2] === 'true', timeoutMs: DEFAULT_TIMEOUT_MS });
          break;
        }
        case 'build': case 'start': case 'mirrored': break;
        default: warnings.push(chain.name + ': unknown builder call .' + method + '(...) was skipped.');
      }
      if (method === 'build' || method === 'start') break;
    }
    // A chain with one path gives it its name; with several they are name1, name2, ...
    const paths = chain.segments.filter((s) => s.type === 'path');
    if (pathBase) paths.forEach((s, k) => { if (!s.name) s.name = paths.length === 1 ? pathBase : pathBase + (k + 1); });
    if (chain.segments.length) chains.push(chain);
  }
  if (!chains.length) {
    // No builder, but named point arrays: each one is a path (the "Points and paths" export for 6417's builder).
    for (const name of Object.keys(arrayVars)) {
      if (arrayVars[name].length < 2) continue;
      const call = commentCalls[name] || {};
      chains.push({ name, api: 'points', startPose: null, segments: [{ type: 'path', name, points: arrayVars[name].map((p) => p.slice()),
        direction: call.direction || 'auto', timeoutMs: isFinite(call.timeoutMs) ? call.timeoutMs : DEFAULT_TIMEOUT_MS, maxPower: 1, markers: [] }] });
    }
  }
  if (!chains.length) {
    // Last resort: a bare list of points.
    const pts = [];
    const re = /new\s+(?:Point2d|Point)\s*\(([^()]*)\)/g;
    while ((m = re.exec(src))) { const a = splitTop(m[1]); const x = evalExpr(a[0] || ''), y = evalExpr(a[1] || ''); if (isFinite(x) && isFinite(y)) pts.push([x, y]); }
    if (pts.length >= 2) {
      chains.push({ name: 'points', api: 'points', startPose: null,
        segments: [{ type: 'path', points: pts, direction: 'auto', timeoutMs: DEFAULT_TIMEOUT_MS, maxPower: 1, markers: [] }] });
      warnings.push('No builder chain found; imported the ' + pts.length + ' points as one path.');
    } else warnings.push('No builder chain (new SixWheelPIDPathBuilder() / new PathBuilder()) or points found.');
  }
  if (chains.some((c) => c.mapped)) warnings.push('Mapped calls (addMapped...) are shown as written, i.e. for the blue alliance; use Mirror for red.');
  return { chains, startPose, warnings: [...new Set(warnings)] };
}

const orDefault = (v, d) => (isFinite(v) ? v : (d === undefined ? DEFAULT_TIMEOUT_MS : d));
const round = (v, n) => { const k = Math.pow(10, n); return Math.round(v * k) / k; };
function prettyName(n) { return n.replace(/^build/, '').replace(/Path$/, '').replace(/^./, (c) => c.toLowerCase()) || n; }

/**
 * Build an editor doc from parsed chains (all, or the given indices, in order).
 * The start pose comes from the code if present, else it sits on the first path point facing
 * along the first leg.
 */
export function chainsToDoc(parsed, indices, name, opts) {
  // joinWithin: a path that starts within this many inches of the previous end is joined to it,
  // so the two share one point in the editor. 0 joins exact matches only.
  const joinWithin = Math.max(0.0051, (opts && isFinite(opts.joinWithin)) ? opts.joinWithin : 0);
  const picked = (indices || parsed.chains.map((_, i) => i)).map((i) => parsed.chains[i]).filter(Boolean);
  let startPose = parsed.startPose;
  for (const c of picked) if (!startPose && c.startPose) startPose = c.startPose;
  const all = [];
  for (const c of picked) for (const s of c.segments) all.push(s);
  if (!startPose) {
    const fp = all.find((s) => s.type === 'path');
    if (fp) {
      const a = fp.points[0], b = fp.points[1];
      let h = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      if (fp.direction === 'reverse') h = h > 0 ? h - 180 : h + 180;
      startPose = { x: a[0], y: a[1], heading: round(h, 1) };
    } else startPose = { x: 0, y: 0, heading: 0 };
  }
  const doc = { name: name || (picked.length === 1 ? picked[0].name : 'imported'), alliance: 'blue',
    startPose: { ...startPose }, segments: [], config: {}, robot: {} };
  if (startPose.y > 0) doc.alliance = 'red';
  let cursor = [startPose.x, startPose.y];
  for (const s of all) {
    if (s.type === 'path') {
      const linked = !!s.linked || Math.hypot(s.points[0][0] - cursor[0], s.points[0][1] - cursor[1]) < joinWithin;
      doc.segments.push({ type: 'path', ...(javaName(s.name) ? { name: javaName(s.name) } : {}), start: linked ? null : s.points[0].slice(), waypoints: s.points.slice(1).map((p) => p.slice()),
        smooth: { mode: 'none', radius: 6 }, direction: s.direction, timeoutMs: s.timeoutMs, maxPower: s.maxPower,
        markers: s.markers.map((k) => ({ ...k })) });
      cursor = s.points[s.points.length - 1];
    } else doc.segments.push({ ...s });
  }
  return doc;
}
