// Robot log CSV import (SPEC 6.5 format and 6417's PurePursuitLogger format). No DOM.

const NEW_HEADER = 't_ms,x,y,heading_deg,vx,vy,omega,goal_x,goal_y,segment,dist_remaining,lookahead,cte,reverse,linear,rot,left,right';

const truthy = (v) => v === '1' || v === 'true' || v === 'TRUE' || v === 'True';

/**
 * Parse a log. Returns { format: 'library'|'6417', n, t (ms from the first row), x, y, h (deg),
 * speed, goalX, goalY, seg, distRem, look, cte (NaN when the log has none), rev, linear, rot,
 * left, right, comments: [string], approxWheels: bool }.
 */
export function parseLog(text) {
  const lines = String(text).split(/\r?\n/);
  const comments = [];
  let header = null;
  const rows = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (t[0] === '#') { comments.push(t.replace(/^#\s?/, '')); continue; }
    if (!header) { header = t.split(',').map((s) => s.trim()); continue; }
    rows.push(t.split(','));
  }
  if (!header) throw new Error('Empty log file.');
  const col = (name) => header.indexOf(name);
  let map, format, approxWheels = false;
  if (col('t_ms') >= 0 && col('heading_deg') >= 0) {
    format = 'library';
    map = { t: 't_ms', x: 'x', y: 'y', h: 'heading_deg', vx: 'vx', vy: 'vy', omega: 'omega', goalX: 'goal_x', goalY: 'goal_y',
      seg: 'segment', distRem: 'dist_remaining', look: 'lookahead', cte: 'cte', rev: 'reverse', linear: 'linear', rot: 'rot',
      left: 'left', right: 'right' };
  } else if (col('timestamp_ms') >= 0 && col('robot_x') >= 0) {
    format = '6417';
    approxWheels = true;
    map = { t: 'timestamp_ms', x: 'robot_x', y: 'robot_y', h: 'robot_heading_deg', vx: 'vel_x', vy: 'vel_y', omega: 'angular_vel',
      goalX: 'target_x', goalY: 'target_y', seg: 'segment_idx', distRem: 'dist_remaining', look: 'lookahead', rev: 'backwards',
      linear: 'linear_out', rot: 'heading_out' };
  } else {
    throw new Error('Unrecognised log header. Expected "' + NEW_HEADER.slice(0, 40) + '..." or 6417\'s "timestamp_ms,robot_x,...".');
  }
  const idx = {};
  for (const k of Object.keys(map)) idx[k] = col(map[k]);
  const L = { format, comments, approxWheels, n: 0 };
  const keys = ['t', 'x', 'y', 'h', 'speed', 'goalX', 'goalY', 'seg', 'distRem', 'look', 'cte', 'rev', 'linear', 'rot', 'left', 'right'];
  for (const k of keys) L[k] = [];
  let t0 = null;
  for (const r of rows) {
    const g = (k) => (idx[k] === undefined || idx[k] < 0 ? NaN : parseFloat(r[idx[k]]));
    const t = g('t'), x = g('x'), y = g('y');
    if (!isFinite(t) || !isFinite(x) || !isFinite(y)) continue;
    if (t0 === null) t0 = t;
    L.t.push(t - t0); L.x.push(x); L.y.push(y); L.h.push(g('h'));
    L.speed.push(Math.hypot(g('vx'), g('vy')));
    L.goalX.push(g('goalX')); L.goalY.push(g('goalY')); L.seg.push(g('seg'));
    L.distRem.push(g('distRem')); L.look.push(g('look')); L.cte.push(g('cte'));
    const revRaw = idx.rev >= 0 ? String(r[idx.rev]).trim() : '';
    L.rev.push(truthy(revRaw) ? 1 : 0);
    const lin = g('linear'), rot = g('rot');
    L.linear.push(lin); L.rot.push(rot);
    if (format === 'library') { L.left.push(g('left')); L.right.push(g('right')); }
    else { // 6417's log has no wheel powers; rebuild them the way the drive does.
      let l = lin - rot, rr = lin + rot;
      const m = Math.max(Math.abs(l), Math.abs(rr));
      if (m > 1) { l /= m; rr /= m; }
      L.left.push(l); L.right.push(rr);
    }
  }
  L.n = L.t.length;
  if (!L.n) throw new Error('The log has a header but no readable rows.');
  return L;
}

/** Write a simulation trace in the SPEC 6.5 format (handy for testing the importer and for sharing). */
export function traceToLogCsv(tr, robot, note) {
  const out = ['# ' + (note || 'simulated run'), NEW_HEADER];
  const f = (v) => (isFinite(v) ? String(Math.round(v * 10000) / 10000) : '');
  for (let i = 0; i < tr.n; i++) {
    const vlin = (tr.vL[i] + tr.vR[i]) / 2, h = tr.h[i] * Math.PI / 180;
    out.push([tr.t[i], f(tr.x[i]), f(tr.y[i]), f(tr.h[i]), f(vlin * Math.cos(h)), f(vlin * Math.sin(h)),
      f((tr.vR[i] - tr.vL[i]) / robot.trackWidth), f(tr.goalX[i]), f(tr.goalY[i]), tr.seg[i], f(tr.distRem[i]), f(tr.look[i]), f(tr.cte[i]),
      tr.rev[i] ? 1 : 0, f(tr.linear[i]), f(tr.rot[i]), f(tr.left[i]), f(tr.right[i])].join(','));
  }
  return out.join('\n') + '\n';
}
