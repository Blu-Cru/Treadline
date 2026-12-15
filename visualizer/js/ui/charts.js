// Live charts on one canvas: wheel powers, speed, cross-track error. Synced to the scrubber.
import { S, on, setTime, rowAt } from './store.js';
import { theme } from './dom.js';
import { AUTO_PERIOD_S } from '../core/defaults.js';

// `color` names a key of theme() (series colours are set in css/style.css, from DESIGN.md).
const PLOTS = [
  { title: 'Wheel power', unit: '', min: -1, max: 1, fixed: true,
    series: [{ key: 'left', label: 'left', color: 'left' }, { key: 'right', label: 'right', color: 'right' }] },
  { title: 'Speed', unit: 'in/s', min: 0, max: 10,
    series: [{ key: 'speed', label: 'speed', color: 'chalk' }] },
  { title: 'Cross-track error', unit: 'in', min: 0, max: 1,
    series: [{ key: 'xte', label: 'distance from planned path', color: 'paint' }] },
];

export function createCharts(canvas) {
  const ctx = canvas.getContext('2d'), T = theme();
  const MONO = '12px ' + T.mono, TITLE = '600 13px ' + T.text;
  let W = 0, H = 0, dpr = 1, dirty = true, speedCache = null, speedFor = null;
  const padL = 44, padR = 14, padT = 8, gap = 8, headH = 19; // headH: title and legend line above each plot

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    dpr = window.devicePixelRatio || 1; W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }
  const tMax = () => Math.max(1000, S.trace ? S.trace.endMs : 0, S.log ? S.log.t[S.log.n - 1] + S.logOffset : 0);
  const xOf = (t) => padL + (t / tMax()) * (W - padL - padR);
  const tOf = (x) => ((x - padL) / (W - padL - padR)) * tMax();

  function simSeries(key) {
    const tr = S.trace;
    if (key !== 'speed') return tr[key];
    if (speedFor !== tr) { speedCache = tr.vL.map((v, i) => Math.abs(v + tr.vR[i]) / 2); speedFor = tr; }
    return speedCache;
  }
  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
    return 10 * p;
  }

  function draw() {
    dirty = false;
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const tr = S.trace, L = S.log;
    const ph = (H - padT - 24 - gap * (PLOTS.length - 1)) / PLOTS.length - headH;
    const px = (v) => Math.round(v) + 0.5;
    const vline = (x, y0, y1, color) => { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px(x), y0); ctx.lineTo(px(x), y1); ctx.stroke(); };
    PLOTS.forEach((pl, pi) => {
      const yh = padT + pi * (ph + headH + gap), y0 = yh + headH, y1 = y0 + ph;
      // segment boundaries as hairlines
      if (tr) {
        tr.segInfo.forEach((inf, i) => {
          if (inf.startMs === null || inf.startMs <= 0 || tr.segments[i].type === 'event') return;
          vline(xOf(inf.startMs), y0, y1, T.seam);
        });
      }
      // range
      let lo = pl.min, hi = pl.max;
      if (!pl.fixed) {
        let m = 0;
        if (tr) for (const s of pl.series) { const arr = simSeries(s.key); for (let i = 0; i < tr.n; i++) if (arr[i] > m) m = arr[i]; }
        if (L && pl.series[0].key === 'speed') for (let i = 0; i < L.n; i++) if (L.speed[i] > m) m = L.speed[i];
        hi = niceMax(m * 1.05);
      }
      const yOf = (v) => y1 - ((v - lo) / (hi - lo)) * ph;
      // hairline axes: the value axis down the left, the zero line across
      vline(padL, y0, y1, T.tile);
      ctx.strokeStyle = T.tile; ctx.lineWidth = 1; ctx.beginPath();
      const yz = px(yOf(0)); ctx.moveTo(padL, yz); ctx.lineTo(W - padR, yz);
      for (const v of [lo, hi]) { const y = px(yOf(v)); ctx.moveTo(padL - 3, y); ctx.lineTo(padL, y); }
      ctx.stroke();
      ctx.font = MONO; ctx.fillStyle = T.chalk2; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (const v of (lo < 0 ? [lo, 0, hi] : [lo, hi])) ctx.fillText(String(v), padL - 6, Math.min(y1 - 4, Math.max(y0 + 4, yOf(v))));
      // 30 s limit
      if (tMax() >= AUTO_PERIOD_S * 1000) vline(xOf(AUTO_PERIOD_S * 1000), y0, y1, T.red);
      ctx.save(); ctx.beginPath(); ctx.rect(padL, y0 - 1, W - padL - padR, ph + 2); ctx.clip();
      const line = (ts, arr, n, color, dash, off) => {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < n; i++) {
          const v = arr[i];
          if (!isFinite(v)) { pen = false; continue; }
          const x = xOf(ts[i] + off), y = yOf(Math.max(lo, Math.min(hi, v)));
          if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
        }
        ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash || []); ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]);
      };
      if (tr) for (const s of pl.series) line(tr.t, simSeries(s.key), tr.n, T[s.color], null, 0);
      if (L) {
        if (pi === 0) { line(L.t, L.left, L.n, T.left, [3, 3], S.logOffset); line(L.t, L.right, L.n, T.right, [3, 3], S.logOffset); }
        if (pi === 1) line(L.t, L.speed, L.n, T.log, [3, 3], S.logOffset);
        if (pi === 2) line(L.t, L.cte.map(Math.abs), L.n, T.log, [3, 3], S.logOffset);
      }
      ctx.restore();
      // legend + value at cursor
      const i = tr ? rowAt(S.time) : -1;
      let lx = padL;
      const title = pl.title + (pl.unit ? ' (' + pl.unit + ')' : '');
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillStyle = T.chalk; ctx.font = TITLE;
      ctx.fillText(title, lx, yh);
      lx += ctx.measureText(title).width + 16;
      for (const s of pl.series) {
        const v = i >= 0 ? simSeries(s.key)[i] : NaN;
        const num = isFinite(v) ? (v < 0 ? '' : ' ') + v.toFixed(2) : ' –';
        ctx.fillStyle = T[s.color]; ctx.fillRect(lx, yh + 6, 12, 2);
        ctx.font = TITLE.replace('600 ', ''); ctx.fillStyle = T.chalk2;
        ctx.fillText(s.label, lx + 16, yh);
        lx += 16 + ctx.measureText(s.label).width + 4;
        ctx.font = MONO; ctx.fillStyle = T.chalk;
        ctx.fillText(num, lx, yh + 1);
        lx += ctx.measureText(' -0.00').width + 16;
      }
      if (L && pi === 0) { ctx.font = TITLE.replace('600 ', ''); ctx.fillStyle = T.chalk2; ctx.fillText('dashed = robot log', lx, yh); }
    });
    // time axis
    const yb = H - 24;
    ctx.font = MONO; ctx.fillStyle = T.chalk2; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const total = tMax() / 1000;
    const step = total > 40 ? 10 : total > 16 ? 5 : total > 8 ? 2 : total > 3 ? 1 : 0.5;
    for (let s = 0; s <= total + 1e-9; s += step) {
      const x = xOf(s * 1000);
      vline(x, yb, yb + 3, T.tile);
      ctx.fillText(s + ' s', Math.min(W - 18, Math.max(padL + 6, x)), yb + 7);
    }
    // the selected segment: a yellow bar along the top edge, under the timeline
    const sel = tr ? tr.segInfo[S.sel.seg] : null;
    if (sel && sel.startMs !== null && tr.segments[S.sel.seg].type !== 'event') {
      const a = xOf(sel.startMs), b = xOf(sel.endMs === null ? tr.endMs : sel.endMs);
      ctx.fillStyle = T.paint; ctx.fillRect(a, 0, Math.max(2, b - a), 2);
    }
    // playhead
    vline(xOf(S.time), padT + headH, yb, T.paint);
  }

  let scrubbing = false;
  const scrub = (e) => { const r = canvas.getBoundingClientRect(); setTime(tOf(e.clientX - r.left)); };
  canvas.addEventListener('pointerdown', (e) => { scrubbing = true; canvas.setPointerCapture(e.pointerId); scrub(e); });
  canvas.addEventListener('pointermove', (e) => { if (scrubbing) scrub(e); });
  canvas.addEventListener('pointerup', () => { scrubbing = false; });
  canvas.addEventListener('pointercancel', () => { scrubbing = false; });

  const inv = () => { dirty = true; };
  on('doc', inv); on('time', inv); on('sel', inv); on('log', inv); on('ui', inv);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  resize();
  (function loop() { if (dirty) draw(); requestAnimationFrame(loop); })();
  return { invalidate: inv };
}
