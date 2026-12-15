/* Blu Pathing "How it works" interactive demos.
   Self-contained: the controller below is a small JavaScript copy of the algorithm in
   SPEC.md section 4 and the plant model in section 5. It does not import the visualizer.
   Distances in inches, headings in radians internally and degrees on screen. */
(function (global) {
  'use strict';

  var DEG = 180 / Math.PI;

  /* ===================== controller (spec section 4) ===================== */

  var DEFAULTS = {
    lookahead: 15.0, minLookahead: 2.0, lookaheadScale: 0.85,
    pLinear: 0.038, dLinear: 0.0082, kSLinear: 0.05,
    pHeading: 0.02, dHeading: 0.1, kSHeading: 0.05,
    kCTE: 0.015, tangentBlendDistance: 10.0, tangentBlendWrapFix: true,
    reverseEnterDeg: 130.0, reverseExitDeg: 80.0,
    endTolerance: 1.5, headingTolerance: 5.0, stopDistance: 0.5,
    headingSpeedScaling: true, minSpeedScale: 0.1,
    dynamicLookahead: true // demo-only switch; the real controller always shrinks
  };

  var ROBOT = {
    trackWidth: 15.0, vMax: 55.0, staticPower: 0.05, tau: 0.15, tauCoast: 0.6,
    voltage: 12.0, length: 18.0, width: 18.0, loopMs: 20
  };

  function copy(o) { var r = {}; for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; } return r; }
  function wrap180(a) { while (a > 180) a -= 360; while (a <= -180) a += 360; return a; }
  function wrapPi(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; }
  function sgn(x) { return x < 0 ? -1 : 1; }
  function hyp(dx, dy) { return Math.sqrt(dx * dx + dy * dy); }
  function dist(a, b) { return hyp(b.x - a.x, b.y - a.y); }

  // 4.3 circle / segment intersection. Returns the in-range solutions, in order.
  function intersections(p1, p2, pose, r) {
    var x1 = p1.x - pose.x, y1 = p1.y - pose.y, x2 = p2.x - pose.x, y2 = p2.y - pose.y;
    var dx = x2 - x1, dy = y2 - y1, dr = hyp(dx, dy), D = x1 * y2 - x2 * y1;
    var disc = r * r * dr * dr - D * D;
    if (dr === 0 || disc < 0) return [];
    var s = Math.sqrt(disc), dr2 = dr * dr;
    var s1 = { x: (D * dy + sgn(dy) * dx * s) / dr2 + pose.x, y: (-D * dx + Math.abs(dy) * s) / dr2 + pose.y };
    var s2 = { x: (D * dy - sgn(dy) * dx * s) / dr2 + pose.x, y: (-D * dx - Math.abs(dy) * s) / dr2 + pose.y };
    var minX = Math.min(p1.x, p2.x) - 0.5, maxX = Math.max(p1.x, p2.x) + 0.5;
    var minY = Math.min(p1.y, p2.y) - 0.5, maxY = Math.max(p1.y, p2.y) + 0.5;
    function inRange(q) { return q.x >= minX && q.x <= maxX && q.y >= minY && q.y <= maxY; }
    var out = [];
    if (inRange(s1)) out.push(s1);
    if (inRange(s2)) out.push(s2);
    return out;
  }

  // 4.4 goal point. st.lfi is the "last found index".
  function findGoal(pose, P, cfg, st) {
    var n = P.length;
    var distToEnd = dist(pose, P[n - 1]);
    var eff = cfg.dynamicLookahead === false
      ? cfg.lookahead
      : Math.max(cfg.minLookahead, Math.min(cfg.lookahead, distToEnd * cfg.lookaheadScale));
    if (distToEnd < eff) {
      return { goal: P[n - 1], eff: eff, distToEnd: distToEnd, distRemaining: distToEnd, atEnd: true };
    }
    var goal = null;
    for (var i = st.lfi; i <= n - 2; i++) {
      var sols = intersections(P[i], P[i + 1], pose, eff);
      if (!sols.length) continue;
      var cand = sols.length === 1 ? sols[0]
        : (dist(sols[0], P[i + 1]) < dist(sols[1], P[i + 1]) ? sols[0] : sols[1]);
      if (dist(cand, P[i + 1]) > dist(pose, P[i + 1])) {
        st.lfi = Math.min(i + 1, n - 2); // that point is behind us on this segment: skip ahead
      } else {
        st.lfi = i; goal = cand; break;
      }
    }
    var fallback = false;
    if (goal === null) { st.lfi = Math.min(st.lfi, n - 2); goal = P[st.lfi + 1]; fallback = true; }
    var rem = dist(pose, goal) + dist(goal, P[st.lfi + 1]);
    for (var j = st.lfi + 1; j <= n - 2; j++) rem += dist(P[j], P[j + 1]);
    return { goal: goal, eff: eff, distToEnd: distToEnd, distRemaining: rem, atEnd: false, fallback: fallback };
  }

  // 4.5 reverse decision with hysteresis. st.wasBackwards remembers the last answer.
  function decideReverse(pose, goal, direction, cfg, st) {
    if (direction === 'forward') return false;
    if (direction === 'reverse') return true;
    var a = Math.abs(wrap180(Math.atan2(goal.y - pose.y, goal.x - pose.x) * DEG - pose.h * DEG));
    var backwards = st.wasBackwards ? !(a < cfg.reverseExitDeg) : a > cfg.reverseEnterDeg;
    st.wasBackwards = backwards;
    return backwards;
  }

  function headingPower(targetDeg, pose, omega, cfg) {
    var e = wrap180(targetDeg - pose.h * DEG);
    var out = cfg.pHeading * e + cfg.dHeading * (-omega);
    if (Math.abs(out) > 0.001) out += sgn(out) * cfg.kSHeading;
    return out;
  }

  // 4.6 one control tick for a path segment. vel = {vx, vy, omega}.
  function trackTick(pose, vel, P, cfg, st, direction, maxPower) {
    var n = P.length;
    var g = findGoal(pose, P, cfg, st);
    var goal = g.goal;
    var backwards = decideReverse(pose, goal, direction, cfg, st);
    var p1 = P[st.lfi], p2 = P[st.lfi + 1];
    var segAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * DEG;
    var cte = ((p2.x - p1.x) * (p1.y - pose.y) - (p1.x - pose.x) * (p2.y - p1.y)) / dist(p1, p2);
    var lookAngle = Math.atan2(goal.y - pose.y, goal.x - pose.x) * DEG;
    var w = 1, blending = false, target;
    if (g.distRemaining < cfg.tangentBlendDistance && st.lfi === n - 2) {
      blending = true;
      w = Math.max(0, g.distRemaining / cfg.tangentBlendDistance);
      var d = segAngle - lookAngle;
      if (!cfg.tangentBlendWrapFix || Math.abs(d) <= 180) target = w * lookAngle + (1 - w) * segAngle; // 6417's formula
      else target = lookAngle + (1 - w) * wrap180(d); // the two angles straddle +-180: blend the short way round
    } else {
      target = lookAngle;
    }
    var blended = target;
    target += cte * cfg.kCTE * 57.2958;
    var err = wrap180(target - pose.h * DEG);
    if (backwards) err += (err > 0 ? -180 : 180);

    var linear, scale = 1;
    if (g.distRemaining < cfg.stopDistance) {
      linear = 0;
    } else {
      linear = cfg.pLinear * g.distRemaining + cfg.dLinear * (-hyp(vel.vx, vel.vy));
      if (Math.abs(linear) > 0.001) linear += sgn(linear) * cfg.kSLinear;
      if (cfg.headingSpeedScaling) {
        scale = Math.max(cfg.minSpeedScale, Math.abs(Math.cos(err / DEG)));
        linear *= scale;
      }
      if (backwards) linear = -linear;
    }
    var rot = headingPower(backwards ? target + 180 : target, pose, vel.omega, cfg);
    var mp = maxPower === undefined ? 1 : maxPower;
    linear *= mp; rot *= mp;
    var left = linear - rot, right = linear + rot;
    var m = Math.max(Math.abs(left), Math.abs(right));
    if (m > 1) { left /= m; right /= m; }
    return {
      goal: goal, eff: g.eff, distToEnd: g.distToEnd, distRemaining: g.distRemaining, atEnd: g.atEnd,
      lfi: st.lfi, backwards: backwards, segAngle: segAngle, lookAngle: lookAngle, cte: cte,
      blendW: w, blending: blending, blended: blended, target: target, err: err, scale: scale,
      linear: linear, rot: rot, left: left, right: right
    };
  }

  /* ===================== plant (spec section 5) ===================== */

  function plantStep(s, uL, uR, rb, dt) {
    function side(v, u) {
      var ue = u * (rb.voltage / 12), vT;
      if (Math.abs(ue) <= rb.staticPower) vT = 0;
      else vT = sgn(ue) * (Math.abs(ue) - rb.staticPower) / (1 - rb.staticPower) * rb.vMax;
      var T = Math.abs(u) < 1e-9 ? rb.tauCoast : rb.tau;
      return vT + (v - vT) * Math.exp(-dt / T);
    }
    s.vL = side(s.vL, uL);
    s.vR = side(s.vR, uR);
    var vlin = (s.vL + s.vR) / 2, omega = (s.vR - s.vL) / rb.trackWidth;
    var hm = s.h + omega * dt / 2;
    s.x += vlin * Math.cos(hm) * dt;
    s.y += vlin * Math.sin(hm) * dt;
    s.h = wrapPi(s.h + omega * dt);
  }

  // Runs one path segment in the simulator. Used by the last demo and by the self-test.
  function Sim(P, start, cfg, rb, direction) {
    this.P = P; this.cfg = cfg; this.rb = rb; this.direction = direction || 'auto';
    this.reset(start);
  }
  Sim.prototype.reset = function (start) {
    this.s = { x: start.x, y: start.y, h: start.h, vL: 0, vR: 0 };
    this.st = { lfi: 0, wasBackwards: false };
    this.tms = 0; this.uL = 0; this.uR = 0; this.done = false; this.last = null;
    this.trace = [{ x: start.x, y: start.y, rev: false }];
  };
  Sim.prototype.stepMs = function (ms) {
    for (var i = 0; i < ms; i++) {
      if (this.tms % this.rb.loopMs === 0) this.control();
      plantStep(this.s, this.uL, this.uR, this.rb, 0.001);
      this.tms++;
    }
  };
  Sim.prototype.control = function () {
    var s = this.s, P = this.P;
    var pose = { x: s.x, y: s.y, h: s.h };
    if (!this.done && dist(pose, P[P.length - 1]) < this.cfg.endTolerance) this.done = true;
    if (this.done) { this.uL = 0; this.uR = 0; }
    else {
      var vlin = (s.vL + s.vR) / 2;
      var vel = { vx: vlin * Math.cos(s.h), vy: vlin * Math.sin(s.h), omega: (s.vR - s.vL) / this.rb.trackWidth };
      var o = trackTick(pose, vel, P, this.cfg, this.st, this.direction, 1);
      this.uL = o.left; this.uR = o.right; this.last = o;
    }
    var t = this.trace, lastPt = t[t.length - 1];
    if (dist(lastPt, pose) > 0.4) t.push({ x: s.x, y: s.y, rev: !!(this.last && this.last.backwards) });
  };
  Sim.prototype.moving = function () { return Math.abs(this.s.vL) > 0.3 || Math.abs(this.s.vR) > 0.3; };

  var core = {
    DEFAULTS: DEFAULTS, ROBOT: ROBOT, wrap180: wrap180, intersections: intersections,
    findGoal: findGoal, decideReverse: decideReverse, trackTick: trackTick, plantStep: plantStep, Sim: Sim
  };
  global.PursuitDemoCore = core;
  if (typeof document === 'undefined') return; // loaded outside a browser (syntax / logic check)

  /* ===================== drawing helpers ===================== */

  // Colours follow DESIGN.md: Blu Cru navy field, gold path, blue robot.
  var C = {
    bg: '#0b1437', grid: '#132050', gridStrong: '#1c2a5c', path: '#f5c200', pathDim: 'rgba(245,194,0,0.45)',
    robot: '#4a90f0', robotFill: 'rgba(74,144,240,0.18)', front: '#ffffff', goal: '#ffffff',
    circle: 'rgba(255,255,255,0.9)', circleFill: 'rgba(255,255,255,0.05)', text: '#f4f6fb',
    muted: '#aab6d6', red: '#ff7a66', green: '#5fd08a', purple: '#ff9e57', handle: '#ffffff'
  };
  var FONT = '500 13px Archivo, -apple-system, "Segoe UI", system-ui, sans-serif';
  var FONT_B = '700 13px Archivo, -apple-system, "Segoe UI", system-ui, sans-serif';

  // A canvas with a world coordinate frame (y up), draggable handles and redraw on demand.
  function Stage(canvas, opt) {
    var self = this;
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.world = opt.world; // {x0, x1, y0, y1}
    this.padBottom = opt.padBottom || 0;
    this.draw = opt.draw; this.handles = []; this.active = null; this.pending = false;
    this.W = 0; this.H = 0; this.sceneH = 0; this.s = 1;

    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('role', 'img');
    if (opt.label) canvas.setAttribute('aria-label', opt.label);

    function pos(e) { var r = canvas.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; }
    function pick(p) {
      var best = null, bd = 1e9;
      for (var i = 0; i < self.handles.length; i++) {
        var h = self.handles[i], q = h.get(), a = self.toPx(q.x, q.y);
        var d = Math.hypot(a[0] - p.px, a[1] - p.py);
        if (d < (h.r || 22) && d < bd) { bd = d; best = h; }
      }
      return best;
    }
    canvas.addEventListener('pointerdown', function (e) {
      var h = pick(pos(e));
      if (!h) return;
      self.active = h;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      canvas.style.cursor = 'grabbing';
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      var p = pos(e);
      if (self.active) {
        var w = self.toWorld(p.px, p.py);
        w.x = Math.max(self.world.x0, Math.min(self.world.x1, w.x));
        w.y = Math.max(self.world.y0, Math.min(self.world.y1, w.y));
        self.active.set(w.x, w.y);
        self.redraw();
      } else {
        canvas.style.cursor = pick(p) ? 'grab' : 'default';
      }
    });
    function up() { self.active = null; canvas.style.cursor = 'default'; }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // Keyboard: arrow keys nudge the first handle one inch (shift = five).
    canvas.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d || !self.handles.length) return;
      var h = self.handles[0], q = h.get(), k = e.shiftKey ? 5 : 1;
      h.set(Math.max(self.world.x0, Math.min(self.world.x1, q.x + d[0] * k)),
            Math.max(self.world.y0, Math.min(self.world.y1, q.y + d[1] * k)));
      self.redraw();
      e.preventDefault();
    });

    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(function () { self.resize(); }).observe(canvas.parentNode);
    else global.addEventListener('resize', function () { self.resize(); });
    this.resize();
  }
  Stage.prototype.resize = function () {
    var c = this.canvas, w = this.world;
    var W = Math.max(240, Math.round(c.parentNode.clientWidth));
    if (W === this.W) return;
    var aspect = (w.y1 - w.y0) / (w.x1 - w.x0);
    var sceneH = Math.round(W * aspect);
    var H = sceneH + this.padBottom;
    var dpr = global.devicePixelRatio || 1;
    c.style.height = H + 'px';
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    this.W = W; this.H = H; this.sceneH = sceneH; this.s = W / (w.x1 - w.x0); this.dpr = dpr;
    this.redraw();
  };
  Stage.prototype.toPx = function (x, y) { return [(x - this.world.x0) * this.s, (this.world.y1 - y) * this.s]; };
  Stage.prototype.toWorld = function (px, py) { return { x: px / this.s + this.world.x0, y: this.world.y1 - py / this.s }; };
  Stage.prototype.addHandle = function (h) { this.handles.push(h); return h; };
  Stage.prototype.redraw = function () {
    var self = this;
    if (this.pending) return;
    this.pending = true;
    global.requestAnimationFrame(function () {
      self.pending = false;
      var ctx = self.ctx;
      ctx.setTransform(self.dpr, 0, 0, self.dpr, 0, 0);
      ctx.clearRect(0, 0, self.W, self.H);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, self.W, self.H);
      self.grid();
      self.draw(self, ctx);
    });
  };
  Stage.prototype.grid = function () {
    var ctx = this.ctx, w = this.world, step = 6, x, y, a, b;
    ctx.lineWidth = 1;
    for (x = Math.ceil(w.x0 / step) * step; x <= w.x1; x += step) {
      a = this.toPx(x, w.y0); b = this.toPx(x, w.y1);
      ctx.strokeStyle = x % 24 === 0 ? C.gridStrong : C.grid;
      ctx.beginPath(); ctx.moveTo(Math.round(a[0]) + 0.5, a[1]); ctx.lineTo(Math.round(b[0]) + 0.5, b[1]); ctx.stroke();
    }
    for (y = Math.ceil(w.y0 / step) * step; y <= w.y1; y += step) {
      a = this.toPx(w.x0, y); b = this.toPx(w.x1, y);
      ctx.strokeStyle = y % 24 === 0 ? C.gridStrong : C.grid;
      ctx.beginPath(); ctx.moveTo(a[0], Math.round(a[1]) + 0.5); ctx.lineTo(b[0], Math.round(b[1]) + 0.5); ctx.stroke();
    }
  };
  Stage.prototype.line = function (a, b, color, width, dash) {
    var ctx = this.ctx, p = this.toPx(a.x, a.y), q = this.toPx(b.x, b.y);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width || 2; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.restore();
  };
  Stage.prototype.polyline = function (P, color, width, dash) {
    var ctx = this.ctx, i, p;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width || 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    for (i = 0; i < P.length; i++) { p = this.toPx(P[i].x, P[i].y); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
    ctx.stroke(); ctx.restore();
  };
  Stage.prototype.path = function (P) {
    this.polyline(P, C.path, 3);
    for (var i = 0; i < P.length; i++) this.dot(P[i], 4, i === P.length - 1 ? C.green : C.path);
    this.text('end', P[P.length - 1], C.green, 8, -10);
  };
  Stage.prototype.dot = function (p, r, fill, stroke) {
    var ctx = this.ctx, q = this.toPx(p.x, p.y);
    ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  };
  Stage.prototype.circle = function (p, rWorld, stroke, fill, dash) {
    var ctx = this.ctx, q = this.toPx(p.x, p.y);
    ctx.save(); ctx.beginPath(); ctx.arc(q[0], q[1], rWorld * this.s, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (dash) ctx.setLineDash(dash);
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
  };
  // Pie slice from world angle a1 to a2 (degrees, counter-clockwise).
  Stage.prototype.sector = function (p, rWorld, a1, a2, fill) {
    var ctx = this.ctx, q = this.toPx(p.x, p.y);
    ctx.beginPath(); ctx.moveTo(q[0], q[1]);
    ctx.arc(q[0], q[1], rWorld * this.s, -a1 / DEG, -a2 / DEG, true);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };
  Stage.prototype.arrow = function (p, angDeg, lenWorld, color, width, dash) {
    var ctx = this.ctx, a = angDeg / DEG;
    var q = this.toPx(p.x, p.y), e = this.toPx(p.x + Math.cos(a) * lenWorld, p.y + Math.sin(a) * lenWorld);
    var sa = Math.atan2(e[1] - q[1], e[0] - q[0]), hl = 9;
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width || 2.5; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(e[0], e[1]);
    ctx.lineTo(e[0] - hl * Math.cos(sa - 0.42), e[1] - hl * Math.sin(sa - 0.42));
    ctx.lineTo(e[0] - hl * Math.cos(sa + 0.42), e[1] - hl * Math.sin(sa + 0.42));
    ctx.closePath(); ctx.fill(); ctx.restore();
  };
  Stage.prototype.text = function (str, p, color, dx, dy, bold) {
    var ctx = this.ctx, q = this.toPx(p.x, p.y);
    ctx.font = bold ? FONT_B : FONT; ctx.fillStyle = color || C.text; ctx.textBaseline = 'middle';
    ctx.fillText(str, q[0] + (dx || 0), q[1] + (dy || 0));
  };
  Stage.prototype.label = function (str, px, py, color, bold, align) {
    var ctx = this.ctx;
    ctx.font = bold ? FONT_B : FONT; ctx.fillStyle = color || C.text; ctx.textBaseline = 'middle';
    ctx.textAlign = align || 'left'; ctx.fillText(str, px, py); ctx.textAlign = 'left';
  };
  // Tank robot: body, two wheel strips, white bar on the front.
  Stage.prototype.robot = function (pose, size, color) {
    var ctx = this.ctx, q = this.toPx(pose.x, pose.y), L = size * this.s, Wd = size * this.s;
    ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(-pose.h);
    ctx.fillStyle = C.robotFill; ctx.strokeStyle = color || C.robot; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(-L / 2, -Wd / 2, L, Wd); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color || C.robot;
    ctx.fillRect(-L / 2, -Wd / 2 - 2, L, 4); ctx.fillRect(-L / 2, Wd / 2 - 2, L, 4);
    ctx.fillStyle = C.front; ctx.fillRect(L / 2 - 3, -Wd / 4, 3, Wd / 2);
    ctx.beginPath(); ctx.moveTo(L / 2 - 6, 0); ctx.lineTo(L / 2 - 14, -5); ctx.lineTo(L / 2 - 14, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  Stage.prototype.grip = function (p, color) { this.dot(p, 7, color || C.handle, C.bg); };

  /* ===================== page plumbing ===================== */

  function fmt(v, d) { return (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d); }

  function bind(fig, params, onChange) {
    Array.prototype.forEach.call(fig.querySelectorAll('[data-k]'), function (el) {
      var k = el.getAttribute('data-k');
      function read() {
        var v = el.type === 'checkbox' ? el.checked : (el.tagName === 'SELECT' ? el.value : parseFloat(el.value));
        params[k] = v;
        var out = fig.querySelector('[data-out="' + k + '"]');
        if (out && typeof v === 'number') out.textContent = String(v);
      }
      el.addEventListener('input', function () { read(); onChange(); });
      el.addEventListener('change', function () { read(); onChange(); });
      read();
    });
  }
  function readout(fig, pairs) {
    var el = fig.querySelector('.demo-readout');
    if (!el) return;
    var html = '';
    for (var i = 0; i < pairs.length; i++) html += '<span>' + pairs[i][0] + ' <b>' + pairs[i][1] + '</b></span>';
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function setup(id, fn) {
    var fig = document.getElementById(id);
    if (!fig) return;
    var canvas = fig.querySelector('canvas');
    if (!canvas || !canvas.getContext) return;
    var fb = fig.querySelector('.demo-fallback');
    if (fb) fb.parentNode.removeChild(fb);
    fn(fig, canvas);
  }
  function pts(a) { return a.map(function (q) { return { x: q[0], y: q[1] }; }); }
  function headingTo(from, to) { return Math.atan2(to.y - from.y, to.x - from.x); }

  /* ===================== demo 1 + 2: lookahead circle, goal point, dynamic lookahead ===================== */

  function lookaheadDemo(id, P, start, world, showAll) {
    setup(id, function (fig, canvas) {
      var cfg = copy(DEFAULTS), robot = { x: start[0], y: start[1], h: 0 };
      var stage = new Stage(canvas, {
        world: world,
        label: 'Path with a robot you can drag. A circle around the robot crosses the path at the goal point.',
        draw: function (st) {
          var state = { lfi: 0, wasBackwards: false };
          var g = findGoal(robot, P, cfg, state);
          robot.h = headingTo(robot, g.goal);
          st.path(P);
          st.circle(robot, g.eff, C.circle, C.circleFill);
          if (cfg.lookahead > g.eff + 0.01) st.circle(robot, cfg.lookahead, 'rgba(255,255,255,0.3)', null, [4, 5]);
          if (showAll && !g.atEnd) {
            for (var i = 0; i < P.length - 1; i++) {
              var sols = intersections(P[i], P[i + 1], robot, g.eff);
              for (var j = 0; j < sols.length; j++) st.dot(sols[j], 5, null, C.muted);
            }
          }
          st.line(robot, g.goal, C.goal, 2, [5, 4]);
          st.robot(robot, 11);
          st.dot(g.goal, 7, C.goal, C.bg);
          st.text('goal', g.goal, C.goal, 10, -12, true);
          readout(fig, [
            ['lookahead used', fmt(g.eff, 1) + ' in'],
            ['distance to end', fmt(g.distToEnd, 1) + ' in'],
            ['distance remaining', fmt(g.distRemaining, 1) + ' in'],
            ['goal is', g.atEnd ? 'the last point' : (g.fallback ? 'next waypoint (circle missed the path)' : 'on segment ' + (state.lfi + 1))]
          ]);
        }
      });
      stage.addHandle({ get: function () { return robot; }, set: function (x, y) { robot.x = x; robot.y = y; }, r: 30 });
      bind(fig, cfg, function () { stage.redraw(); });
    });
  }

  /* ===================== demo 3: cross-track error ===================== */

  function cteDemo() {
    setup('demo-cte', function (fig, canvas) {
      var cfg = copy(DEFAULTS), P = pts([[-44, 0], [44, 0]]), robot = { x: -18, y: 9, h: 0 };
      cfg.tangentBlendDistance = 0; // keep this picture about one idea
      var stage = new Stage(canvas, {
        world: { x0: -50, x1: 50, y0: -22, y1: 22 },
        label: 'Robot beside a straight path. A red line shows cross-track error and arrows show the steering correction.',
        draw: function (st) {
          var state = { lfi: 0, wasBackwards: false };
          var o = trackTick(robot, { vx: 0, vy: 0, omega: 0 }, P, cfg, state, 'forward', 1);
          robot.h = o.target / DEG;
          st.path(P);
          var foot = { x: Math.max(-44, Math.min(44, robot.x)), y: 0 };
          st.line(robot, foot, C.red, 2.5);
          st.text('cte ' + fmt(o.cte, 1) + ' in', { x: (robot.x + foot.x) / 2, y: robot.y / 2 }, C.red, 8, 0, true);
          st.circle(robot, o.eff, 'rgba(255,255,255,0.35)', null, [4, 5]);
          st.robot(robot, 11);
          st.arrow(robot, o.lookAngle, 20, C.goal, 2, [5, 4]);
          st.arrow(robot, o.target, 20, C.green, 3);
          st.dot(o.goal, 6, C.goal, C.bg);
          readout(fig, [
            ['cte', fmt(o.cte, 2) + ' in'],
            ['angle to goal', fmt(o.lookAngle, 1) + '°'],
            ['correction', (o.cte * cfg.kCTE * 57.2958 >= 0 ? '+' : '') + fmt(o.cte * cfg.kCTE * 57.2958, 1) + '°'],
            ['target heading', fmt(o.target, 1) + '°']
          ]);
        }
      });
      stage.addHandle({ get: function () { return robot; }, set: function (x, y) { robot.x = x; robot.y = y; }, r: 30 });
      bind(fig, cfg, function () { stage.redraw(); });
    });
  }

  /* ===================== demo 4: tangent blending ===================== */

  function blendDemo() {
    setup('demo-blend', function (fig, canvas) {
      var cfg = copy(DEFAULTS), robot = { x: 20, y: -6, h: 0 };
      var PA = pts([[-44, -8], [30, 6]]), PB = pts([[44, 0], [-30, 0]]), P = PA, wasFlipped = false;
      cfg.kCTE = 0;
      var stage = new Stage(canvas, {
        world: { x0: -50, x1: 50, y0: -22, y1: 22 },
        label: 'Robot near the end of a path. Arrows show the direction to the goal, the direction of the path, and the blend of the two.',
        draw: function (st) {
          var state = { lfi: 0, wasBackwards: false };
          if (!!cfg.flipPath !== wasFlipped) { // switched path: put the robot near the new end
            wasFlipped = !!cfg.flipPath; P = wasFlipped ? PB : PA;
            robot.x = wasFlipped ? -22 : 20; robot.y = wasFlipped ? 3 : -6;
          }
          var o = trackTick(robot, { vx: 0, vy: 0, omega: 0 }, P, cfg, state, 'forward', 1);
          robot.h = o.target / DEG;
          st.path(P);
          if (cfg.tangentBlendDistance > 0) st.circle(P[1], cfg.tangentBlendDistance, 'rgba(95,208,138,0.5)', 'rgba(95,208,138,0.06)', [3, 5]);
          st.robot(robot, 11);
          st.arrow(robot, o.lookAngle, 20, C.goal, 2, [5, 4]);
          st.arrow(robot, o.segAngle, 20, C.robot, 2, [5, 4]);
          st.arrow(robot, o.target, 22, C.green, 3.5);
          st.dot(o.goal, 6, C.goal, C.bg);
          readout(fig, [
            ['distance remaining', fmt(o.distRemaining, 1) + ' in'],
            ['weight on goal direction', o.blending ? fmt(o.blendW * 100, 0) + '%' : '100%'],
            ['weight on path direction', o.blending ? fmt((1 - o.blendW) * 100, 0) + '%' : '0%'],
            ['target heading', fmt(o.target, 1) + '°']
          ]);
        }
      });
      stage.addHandle({ get: function () { return robot; }, set: function (x, y) { robot.x = x; robot.y = y; }, r: 30 });
      bind(fig, cfg, function () { stage.redraw(); });
    });
  }

  /* ===================== demo 5: cosine speed scaling ===================== */

  function cosineDemo() {
    setup('demo-cosine', function (fig, canvas) {
      var cfg = copy(DEFAULTS), robot = { x: 0, y: 0, h: 0 }, goal = { x: 16, y: 16 };
      var PAD = 120;
      var stage = new Stage(canvas, {
        world: { x0: -50, x1: 50, y0: -20, y1: 20 }, padBottom: PAD,
        label: 'Robot with a goal point you can drag around it. A graph below shows how forward power shrinks as the goal moves off to the side.',
        draw: function (st, ctx) {
          var err = wrap180(headingTo(robot, goal) * DEG - robot.h * DEG);
          var raw = Math.abs(Math.cos(err / DEG));
          var scale = cfg.headingSpeedScaling ? Math.max(cfg.minSpeedScale, raw) : 1;
          st.line(robot, goal, C.goal, 2, [5, 4]);
          st.sector(robot, 9, Math.min(0, err), Math.max(0, err), 'rgba(245,194,0,0.22)');
          st.robot(robot, 13);
          st.arrow(robot, 0, 8 + 22 * scale, C.green, 4);
          st.text('forward power x ' + fmt(scale, 2), { x: 8 + 22 * scale, y: 0 }, C.green, 8, -12, true);
          st.grip(goal, C.goal);
          st.text('goal (drag me)', goal, C.goal, 12, 0, true);

          // graph strip, drawn in pixels
          var x0 = 44, x1 = st.W - 16, y1 = st.H - 26, y0 = st.sceneH + 14, i, e, v;
          function gx(a) { return x0 + (a + 180) / 360 * (x1 - x0); }
          function gy(s) { return y1 - s * (y1 - y0); }
          ctx.strokeStyle = C.gridStrong; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.setLineDash([3, 4]); ctx.strokeStyle = C.pathDim; ctx.beginPath();
          for (i = -180; i <= 180; i += 2) { v = Math.abs(Math.cos(i / DEG)); if (i === -180) ctx.moveTo(gx(i), gy(v)); else ctx.lineTo(gx(i), gy(v)); }
          ctx.stroke(); ctx.setLineDash([]);
          ctx.strokeStyle = C.green; ctx.lineWidth = 2.5; ctx.beginPath();
          for (i = -180; i <= 180; i += 2) {
            v = cfg.headingSpeedScaling ? Math.max(cfg.minSpeedScale, Math.abs(Math.cos(i / DEG))) : 1;
            if (i === -180) ctx.moveTo(gx(i), gy(v)); else ctx.lineTo(gx(i), gy(v));
          }
          ctx.stroke();
          ctx.fillStyle = C.goal; ctx.beginPath(); ctx.arc(gx(err), gy(scale), 6, 0, Math.PI * 2); ctx.fill();
          for (e = -180; e <= 180; e += 90) st.label(e + '°', gx(e), y1 + 13, C.muted, false, 'center');
          st.label('1', x0 - 8, gy(1), C.muted, false, 'right');
          st.label('0', x0 - 8, gy(0), C.muted, false, 'right');
          st.label('speed scale vs heading error', x0 + 8, y0 + 4, C.muted);
          readout(fig, [
            ['heading error', fmt(err, 0) + '°'],
            ['|cos(error)|', fmt(raw, 2)],
            ['speed scale', fmt(scale, 2)]
          ]);
        }
      });
      stage.addHandle({ get: function () { return goal; }, set: function (x, y) { goal.x = x; goal.y = y; }, r: 30 });
      bind(fig, cfg, function () { stage.redraw(); });
    });
  }

  /* ===================== demo 6: auto-reverse with hysteresis ===================== */

  function reverseDemo() {
    setup('demo-reverse', function (fig, canvas) {
      var cfg = copy(DEFAULTS), robot = { x: 0, y: 0, h: 0 }, goal = { x: 20, y: 9 };
      var state = { lfi: 0, wasBackwards: false };
      var PAD = 64;
      var stage = new Stage(canvas, {
        world: { x0: -50, x1: 50, y0: -24, y1: 24 }, padBottom: PAD,
        label: 'Robot with a goal point you can drag around it. Shaded zones show where it drives forward, where it reverses, and the band in between where it keeps its last choice.',
        draw: function (st, ctx) {
          var a = Math.abs(wrap180(headingTo(robot, goal) * DEG - robot.h * DEG));
          var back = decideReverse(robot, goal, 'auto', cfg, state);
          var ex = cfg.reverseExitDeg, en = Math.max(cfg.reverseEnterDeg, ex), R = 22;
          st.sector(robot, R, -ex, ex, 'rgba(255,255,255,0.16)');
          st.sector(robot, R, en, 360 - en, 'rgba(255,158,87,0.20)');
          st.sector(robot, R, ex, en, 'rgba(245,194,0,0.10)');
          st.sector(robot, R, -en, -ex, 'rgba(245,194,0,0.10)');
          st.text('forward zone', { x: R + 1, y: 0 }, C.robot, 4, -10);
          st.text('reverse zone', { x: -R - 1, y: 0 }, C.purple, -78, -10);
          st.line(robot, goal, C.goal, 2, [5, 4]);
          st.robot(robot, 13, back ? C.purple : C.robot);
          st.arrow(robot, back ? 180 : 0, 15, back ? C.purple : C.robot, 4);
          st.grip(goal, C.goal);
          st.text('goal (drag me)', goal, C.goal, 12, 0, true);
          st.label(back ? 'REVERSE' : 'FORWARD', 14, 18, back ? C.purple : C.robot, true);

          // number line 0..180 with the two thresholds
          var x0 = 20, x1 = st.W - 20, y = st.sceneH + 26;
          function gx(d) { return x0 + d / 180 * (x1 - x0); }
          ctx.lineWidth = 8; ctx.lineCap = 'butt';
          ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.moveTo(gx(0), y); ctx.lineTo(gx(ex), y); ctx.stroke();
          ctx.strokeStyle = 'rgba(245,194,0,0.45)'; ctx.beginPath(); ctx.moveTo(gx(ex), y); ctx.lineTo(gx(en), y); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,158,87,0.6)'; ctx.beginPath(); ctx.moveTo(gx(en), y); ctx.lineTo(gx(180), y); ctx.stroke();
          ctx.fillStyle = back ? C.purple : C.robot; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(gx(a), y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          st.label('0°', gx(0), y + 20, C.muted, false, 'left');
          st.label('exit ' + ex + '°', gx(ex), y + 20, C.muted, false, 'center');
          st.label('enter ' + en + '°', gx(en), y + 20, C.muted, false, 'center');
          st.label('180°', gx(180), y + 20, C.muted, false, 'right');
          st.label('angle from the front of the robot to the goal', gx(0), y - 16, C.muted);

          var why;
          if (a < ex) why = 'goal is in front';
          else if (a > en) why = 'goal is behind';
          else why = 'in between: keeping the last choice';
          readout(fig, [['angle to goal', fmt(a, 0) + '°'], ['driving', back ? 'reverse' : 'forward'], ['because', why]]);
        }
      });
      stage.addHandle({ get: function () { return goal; }, set: function (x, y) { goal.x = x; goal.y = y; }, r: 30 });
      bind(fig, cfg, function () { stage.redraw(); });
    });
  }

  /* ===================== demo 7: the whole controller on a simulated tank ===================== */

  function simDemo() {
    setup('demo-sim', function (fig, canvas) {
      var cfg = copy(DEFAULTS), rb = copy(ROBOT), ui = { direction: 'auto', speed: 1 };
      var P = pts([[-44, -18], [-12, -18], [10, 14], [44, 14]]);
      var start = { x: -44, y: -18, h: 0 };
      var sim = new Sim(P, start, cfg, rb, 'auto');
      var running = false, lastT = 0, grip = { x: 0, y: 0 };
      var playBtn = fig.querySelector('[data-act="play"]'), resetBtn = fig.querySelector('[data-act="reset"]');
      var flipBtn = fig.querySelector('[data-act="flip"]');

      function preview() {
        var st = { lfi: sim.st.lfi, wasBackwards: sim.st.wasBackwards };
        return trackTick(sim.s, { vx: 0, vy: 0, omega: 0 }, P, cfg, st, ui.direction, 1);
      }
      function bar(ctx, x, y, h, v, name) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, y, 14, h);
        ctx.fillStyle = v >= 0 ? C.green : C.purple;
        var mid = y + h / 2, len = Math.abs(v) * h / 2;
        ctx.fillRect(x, v >= 0 ? mid - len : mid, 14, len);
        ctx.fillStyle = C.muted; ctx.fillRect(x - 2, mid, 18, 1);
        stage.label(name, x + 7, y + h + 10, C.muted, false, 'center');
      }
      var stage = new Stage(canvas, {
        world: { x0: -56, x1: 56, y0: -32, y1: 32 },
        label: 'Simulated tank drive robot following a path. Drag the robot, its heading handle or the path points, then press Run.',
        draw: function (st, ctx) {
          var o = running || sim.tms > 0 ? (sim.last || preview()) : preview();
          var pose = sim.s, i;
          st.path(P);
          for (i = 0; i < P.length; i++) st.dot(P[i], 6, null, C.handle);
          // trace, coloured by direction of travel
          for (i = 1; i < sim.trace.length; i++) st.line(sim.trace[i - 1], sim.trace[i], sim.trace[i].rev ? C.purple : C.robot, 2.5);
          if (!sim.done) {
            st.circle(pose, o.eff, C.circle, C.circleFill);
            st.line(pose, o.goal, C.goal, 2, [5, 4]);
            st.dot(o.goal, 6, C.goal, C.bg);
          }
          st.robot(pose, rb.length, o.backwards && !sim.done ? C.purple : C.robot);
          grip.x = pose.x + Math.cos(pose.h) * 14; grip.y = pose.y + Math.sin(pose.h) * 14;
          if (!running) st.grip(grip, C.goal);
          bar(ctx, st.W - 58, 14, 60, sim.uL, 'L');
          bar(ctx, st.W - 32, 14, 60, sim.uR, 'R');
          st.label(sim.done ? 'ARRIVED' : (o.backwards ? 'REVERSE' : 'FORWARD'), 14, 18,
            sim.done ? C.green : (o.backwards ? C.purple : C.robot), true);
          readout(fig, [
            ['t', fmt(sim.tms / 1000, 2) + ' s'],
            ['lookahead', fmt(o.eff, 1) + ' in'],
            ['remaining', fmt(sim.done ? dist(pose, P[P.length - 1]) : o.distRemaining, 1) + ' in'],
            ['cte', fmt(o.cte, 1) + ' in'],
            ['heading error', fmt(o.err, 0) + '°'],
            ['left', fmt(sim.uL, 2)], ['right', fmt(sim.uR, 2)]
          ]);
        }
      });

      function setRunning(v) {
        running = v;
        playBtn.textContent = v ? 'Pause' : (sim.tms > 0 && !sim.done ? 'Resume' : 'Run');
        if (v) { lastT = 0; global.requestAnimationFrame(frame); }
      }
      function frame(t) {
        if (!running) return;
        var dt = lastT ? Math.min(50, t - lastT) : 16;
        lastT = t;
        sim.direction = ui.direction;
        sim.stepMs(Math.max(1, Math.round(dt * ui.speed)));
        if ((sim.done && !sim.moving()) || sim.tms > 15000) { setRunning(false); playBtn.textContent = 'Run again'; }
        stage.redraw();
        if (running) global.requestAnimationFrame(frame);
      }
      function resetSim() { sim.direction = ui.direction; sim.reset(start); setRunning(false); playBtn.textContent = 'Run'; stage.redraw(); }

      // handles: robot body, heading grip, then every path point
      stage.addHandle({
        get: function () { return sim.s; }, r: 26,
        set: function (x, y) {
          if (!running) { start.x = x; start.y = y; start.h = sim.s.h; sim.reset(start); playBtn.textContent = 'Run'; }
          else { sim.s.x = x; sim.s.y = y; sim.s.vL = 0; sim.s.vR = 0; } // shove it mid-run
        }
      });
      stage.addHandle({
        get: function () { return grip; }, r: 18,
        set: function (x, y) {
          if (running) return;
          start.h = Math.atan2(y - sim.s.y, x - sim.s.x); start.x = sim.s.x; start.y = sim.s.y;
          sim.reset(start); playBtn.textContent = 'Run';
        }
      });
      P.forEach(function (p, i) {
        stage.addHandle({
          get: function () { return p; }, r: 16,
          set: function (x, y) {
            p.x = x; p.y = y;
            if (i > 0 && dist(p, P[i - 1]) < 1) p.x += 1; // never let two points sit on top of each other
            if (!running) { sim.reset(start); playBtn.textContent = 'Run'; }
          }
        });
      });

      playBtn.addEventListener('click', function () {
        if (running) { setRunning(false); return; }
        if (sim.done || sim.tms > 15000) sim.reset(start);
        setRunning(true);
      });
      resetBtn.addEventListener('click', resetSim);
      if (flipBtn) flipBtn.addEventListener('click', function () {
        start.x = sim.s.x; start.y = sim.s.y; start.h = wrapPi((running ? sim.s.h : start.h) + Math.PI);
        resetSim();
      });
      bind(fig, cfg, function () { stage.redraw(); });
      bind(fig.querySelector('.demo-ui') || fig, ui, function () { sim.direction = ui.direction; stage.redraw(); });
    });
  }

  function init() {
    lookaheadDemo('demo-lookahead', pts([[-44, -14], [-10, -14], [12, 12], [44, 12]]), [-30, -8],
      { x0: -50, x1: 50, y0: -25, y1: 25 }, true);
    lookaheadDemo('demo-dynamic', pts([[-44, 0], [34, 0]]), [-20, 3],
      { x0: -50, x1: 50, y0: -18, y1: 18 }, false);
    cteDemo();
    blendDemo();
    cosineDemo();
    reverseDemo();
    simDemo();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
