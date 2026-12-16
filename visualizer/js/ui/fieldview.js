// Field canvas: drawing and mouse editing.
import { S, on, mutate, commit, select, selectStart, setTime, poseAt, rowAt } from './store.js';
import { FIELD, setField } from '../core/field.js';
import { footprint, subPath } from '../core/collision.js';
import { newSegment } from '../core/pathfile.js';
import { fmtNum, theme } from './dom.js';

const rad = (d) => d * Math.PI / 180;
const TOOLS_GUTTER = 56; // px kept clear on the left for the floating view tools

export function createFieldView(canvas, readout) {
  const ctx = canvas.getContext('2d');
  const C = theme(); // palette and font stacks from css/style.css
  const view = { scale: 4, cx: 0, cy: 0 };
  let W = 0, H = 0, dpr = 1, dirty = true, handles = [], hover = null, drag = null, mouseW = null, bgImg = null, bgSrc = null;
  let autoFit = true; // refit on resize until the user pans or zooms

  // ---- transforms -------------------------------------------------------------------------
  const rotW = (x, y) => { switch (S.ui.rotation) { case 90: return [-y, x]; case 180: return [-x, -y]; case 270: return [y, -x]; default: return [x, y]; } };
  const unrot = (x, y) => { switch (S.ui.rotation) { case 90: return [y, -x]; case 180: return [-x, -y]; case 270: return [-y, x]; default: return [x, y]; } };
  const w2s = (x, y) => { const r = rotW(x, y); return [W / 2 + (r[0] - view.cx) * view.scale, H / 2 - (r[1] - view.cy) * view.scale]; };
  const s2w = (sx, sy) => unrot((sx - W / 2) / view.scale + view.cx, -(sy - H / 2) / view.scale + view.cy);
  const snapV = (v) => { const s = S.ui.snap; const r = s > 0 ? Math.round(v / s) * s : Math.round(v * 100) / 100; return r === 0 ? 0 : Math.round(r * 1000) / 1000; };
  const snapP = (p) => [snapV(p[0]), snapV(p[1])];

  function fit() {
    // The view tools float over the left edge: fit the field into what is left and centre it there.
    const gutter = W > 420 ? TOOLS_GUTTER : 0;
    const span = S.ui.fieldLabels ? 160 : 150; // the wall numbers need room outside the wall
    view.scale = Math.max(1, Math.min((W - gutter) / (span - 2), H / span));
    view.cx = -(gutter / 2) / view.scale; view.cy = 0;
    autoFit = true;
    dirty = true;
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (autoFit) fit();
    draw(); // straight away: resizing clears the canvas, and a blank frame while a panel opens is a flicker
  }

  // ---- drawing helpers --------------------------------------------------------------------
  function poly(pts, close) {
    ctx.beginPath();
    pts.forEach((p, i) => { const s = w2s(p[0], p[1]); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); });
    if (close) ctx.closePath();
  }
  function label(text, sx, sy, color, align, size, bold, noHalo) {
    ctx.font = (bold ? '600 ' : '') + Math.max(12, size || 12) + 'px ' + C.mono; // nothing on the field is smaller than 12px
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    if (!noHalo) { ctx.lineWidth = 3; ctx.strokeStyle = C.bg; ctx.lineJoin = 'round'; ctx.strokeText(text, sx, sy); }
    ctx.fillStyle = color || C.chalk;
    ctx.fillText(text, sx, sy);
  }
  function arrowHead(sx, sy, ang, size, color) {
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(size, 0); ctx.lineTo(-size * 0.7, size * 0.65); ctx.lineTo(-size * 0.7, -size * 0.65); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }

  function drawField() {
    ctx.fillStyle = C.panel; ctx.fillRect(0, 0, W, H);
    const wall = [[-72, -72], [72, -72], [72, 72], [-72, 72]];
    // foam tiles: one flat gray
    poly(wall, true); ctx.fillStyle = C.tile; ctx.fill();
    if (S.ui.bgImage) {
      if (bgSrc !== S.ui.bgImage) { bgSrc = S.ui.bgImage; bgImg = new Image(); bgImg.onload = () => { dirty = true; }; bgImg.src = bgSrc; }
      if (bgImg && bgImg.complete && bgImg.naturalWidth) {
        const c = w2s(0, 0), size = 144 * view.scale;
        ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(-rad(S.ui.rotation)); ctx.globalAlpha = S.ui.bgOpacity;
        ctx.drawImage(bgImg, -size / 2, -size / 2, size, size); ctx.restore();
      }
    } else bgSrc = null;
    // snap grid (faint), then the seams between tiles every 24 in
    const fine = S.ui.snap >= 3 ? S.ui.snap : 6;
    if ((S.ui.fieldLabels || S.ui.snap >= 3) && view.scale * fine >= 9) {
      ctx.strokeStyle = C.seam; ctx.globalAlpha = 0.4; ctx.lineWidth = 1; ctx.beginPath();
      for (let v = -72 + fine; v < 72; v += fine) {
        if (Math.abs(v % 24) < 1e-9) continue;
        let a = w2s(v, -72), b = w2s(v, 72); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        a = w2s(-72, v); b = w2s(72, v); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = C.seam; ctx.lineWidth = Math.max(1.5, 0.3 * view.scale); ctx.beginPath();
    for (let v = -48; v <= 48; v += 24) {
      let a = w2s(v, -72), b = w2s(v, 72); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      a = w2s(-72, v); b = w2s(72, v); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    if (S.ui.schematic) drawSchematic();
    // perimeter wall
    poly(wall, true);
    ctx.strokeStyle = C.seam; ctx.lineWidth = Math.max(3, 0.8 * view.scale); ctx.lineJoin = 'miter'; ctx.stroke();
    if (!S.ui.fieldLabels) return; // the bare field; "Field labels" in the more menu adds what follows
    // axes at the origin
    const o = w2s(0, 0);
    for (const [dx, dy, name] of [[1, 0, '+x'], [0, 1, '+y']]) {
      const e = w2s(dx * 9, dy * 9), t = w2s(dx * 13, dy * 13);
      ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
      arrowHead(e[0], e[1], Math.atan2(e[1] - o[1], e[0] - o[0]), 4, C.chalk2);
      label(name, t[0], t[1], C.chalk2, 'center', 10);
    }
    // wall coordinates: a tick and a number every tile
    const below = rotW(0, -1), left = rotW(-1, 0);
    const off = Math.max(3, 0.8 * view.scale) / 2;
    ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.beginPath();
    for (let v = -72; v <= 72; v += 24) {
      const a = w2s(v, -72), b = w2s(-72, v);
      ctx.moveTo(a[0] + below[0] * off, a[1] - below[1] * off); ctx.lineTo(a[0] + below[0] * (off + 4), a[1] - below[1] * (off + 4));
      ctx.moveTo(b[0] + left[0] * off, b[1] - left[1] * off); ctx.lineTo(b[0] + left[0] * (off + 4), b[1] - left[1] * (off + 4));
    }
    ctx.stroke();
    for (let v = -72; v <= 72; v += 24) {
      const a = w2s(v, -72), b = w2s(-72, v);
      label(String(v), a[0] + below[0] * (off + 13), a[1] - below[1] * (off + 13), C.chalk2, 'center', 12);
      label(String(v), b[0] + left[0] * (off + 17), b[1] - left[1] * (off + 17), C.chalk2, 'center', 12);
    }
  }

  function drawSchematic() {
    const half = FIELD.half, onWall = (a, b) => (Math.abs(a[0]) === half && a[0] === b[0]) || (Math.abs(a[1]) === half && a[1] === b[1]);
    const tapeW = Math.max(1.5, 0.45 * view.scale);
    const tapeColor = (c) => (c === 'blue' ? C.goalBlue : c === 'red' ? C.goalRed : C.chalk);
    const LBL = S.ui.fieldLabels; // names of zones and structures
    // zone lines: tape. Edges that lie along a wall are not taped.
    ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    for (const z of FIELD.zones) {
      ctx.strokeStyle = tapeColor(z.color); ctx.lineWidth = tapeW;
      ctx.beginPath();
      let pen = false;
      z.poly.forEach((a, k) => {
        const b = z.poly[(k + 1) % z.poly.length];
        if (onWall(a, b)) { pen = false; return; }
        const sa = w2s(a[0], a[1]), sb = w2s(b[0], b[1]);
        if (!pen) ctx.moveTo(sa[0], sa[1]);
        ctx.lineTo(sb[0], sb[1]); pen = true;
      });
      ctx.stroke();
    }
    for (const t of FIELD.tapes) {
      const a = w2s(t.line[0], t.line[1]), b = w2s(t.line[2], t.line[3]);
      ctx.strokeStyle = tapeColor(t.color); ctx.lineWidth = tapeW;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    // goals
    for (const ob of FIELD.obstacles) {
      poly(ob.poly, true);
      ctx.fillStyle = ob.alliance === 'blue' ? C.goalBlue : C.goalRed; ctx.fill();
      const cx = (ob.poly[0][0] + ob.poly[1][0] + ob.poly[2][0]) / 3, cy = (ob.poly[0][1] + ob.poly[1][1] + ob.poly[2][1]) / 3;
      const s = w2s(cx, cy);
      if (LBL && ob.short && view.scale > 3.2) label(ob.short, s[0], s[1], C.chalk, 'center', 10, true, true);
    }
    // things that hang over the tiles (robots drive under them): dashed outlines
    for (const o of FIELD.overhead) {
      poly(o.poly, true);
      ctx.strokeStyle = o.alliance === 'blue' ? C.goalBlue : C.goalRed; ctx.lineWidth = Math.max(1.5, 0.4 * view.scale);
      ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
      if (LBL && o.short && view.scale > 3.2) {
        // named once, between its two halves and clear of the axis labels at the centre
        const xs = o.poly.map((p) => p[0]), s = w2s((Math.min(...xs) + Math.max(...xs)) / 2, -5);
        label(o.short, s[0], s[1], C.chalk2, 'center', 10);
      }
    }
    // ramps: where scored artifacts roll down the side wall to the gate
    for (const r of FIELD.ramps) {
      poly(r.poly, true);
      ctx.fillStyle = C.panel; ctx.fill();
      ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.stroke();
      // a rail down the middle, in the alliance colour
      const ys = r.poly.map((p) => p[1]), xs = r.poly.map((p) => p[0]);
      const my = (Math.min(...ys) + Math.max(...ys)) / 2;
      const a = w2s(Math.min(...xs) + 23, my), b = w2s(Math.max(...xs) - 1, my);
      ctx.strokeStyle = r.alliance === 'blue' ? C.goalBlue : C.goalRed; ctx.lineWidth = Math.max(1.5, 0.8 * view.scale);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      if (LBL && view.scale > 3.2) { const s = w2s(-24, my); label('ramp', s[0], s[1], C.chalk, 'center', 10, true, true); }
    }
    for (const g of FIELD.gates) {
      poly(g.poly, true);
      ctx.fillStyle = C.chalk; ctx.fill();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.stroke();
      if (LBL && view.scale > 3.2) {
        const ys = g.poly.map((p) => p[1]);
        const inner = g.alliance === 'blue' ? Math.max(...ys) : Math.min(...ys);
        const s = w2s(g.poly[0][0] + 4, inner + (g.alliance === 'blue' ? -1.5 : 1.5));
        label('gate', s[0], s[1], C.chalk, 'left', 10, true, true);
      }
    }
    for (const art of FIELD.artifacts) {
      const s = w2s(art.x, art.y);
      ctx.beginPath(); ctx.arc(s[0], s[1], Math.max(2, 2.5 * view.scale), 0, 7);
      ctx.fillStyle = art.color === 'green' ? C.green : C.purple; ctx.fill();
    }
    for (const a of FIELD.aimPoints) {
      const s = w2s(a.x, a.y);
      ctx.strokeStyle = C.chalk; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s[0] - 4, s[1]); ctx.lineTo(s[0] + 4, s[1]); ctx.moveTo(s[0], s[1] - 4); ctx.lineTo(s[0], s[1] + 4); ctx.stroke();
    }
    if (LBL && view.scale > 2.5) {
      for (const l of FIELD.labels) { const s = w2s(l.x, l.y); label(l.text, s[0], s[1], C.chalk2, 'center', 10); }
    }
  }

  /** Robot from above: outline with a notch cut into the front edge, tread bars down both sides. */
  function drawRobot(x, y, hDeg, opts) {
    const len = S.robot.length, wid = S.robot.width;
    const fp = footprint(x, y, rad(hDeg), len, wid);
    const fx = Math.cos(rad(hDeg)), fy = Math.sin(rad(hDeg)); // forward
    const sx = (fp[1][0] - fp[0][0]) / wid, sy = (fp[1][1] - fp[0][1]) / wid; // along the front edge
    if (opts.treads) {
      const tw = Math.min(2.2, wid * 0.16), inset = len * 0.06;
      ctx.fillStyle = opts.treads;
      for (const [front, rear, dir] of [[fp[0], fp[3], 1], [fp[1], fp[2], -1]]) {
        poly([
          [front[0] - fx * inset, front[1] - fy * inset],
          [front[0] - fx * inset + sx * tw * dir, front[1] - fy * inset + sy * tw * dir],
          [rear[0] + fx * inset + sx * tw * dir, rear[1] + fy * inset + sy * tw * dir],
          [rear[0] + fx * inset, rear[1] + fy * inset]], true);
        ctx.fill();
      }
    }
    const mx = (fp[0][0] + fp[1][0]) / 2, my = (fp[0][1] + fp[1][1]) / 2, nw = wid * 0.14, nd = len * 0.16;
    poly([fp[0], [mx - sx * nw, my - sy * nw], [mx - fx * nd, my - fy * nd], [mx + sx * nw, my + sy * nw], fp[1], fp[2], fp[3]], true);
    ctx.strokeStyle = opts.stroke; ctx.lineWidth = opts.width || 2; ctx.lineJoin = 'miter';
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.stroke(); ctx.setLineDash([]);
  }

  /**
   * The paths as drawn. Only the selected path is at full strength, with its waypoints; the
   * others are a thin dim line to click on. With nothing selected they are all a plain line.
   */
  function drawPlanned() {
    const res = S.resolved;
    const col = C.paint; // every planned path is the one yellow line
    const selSeg = S.doc.segments[S.sel.seg];
    const pathSel = (!!selSeg && selSeg.type === 'path') || !!S.sel.start; // something else has the focus: the rest go dim
    let cursor = [res.startPose.x, res.startPose.y];
    let owner = null; // the path whose last waypoint is where the next linked path starts
    res.segments.forEach((s, i) => {
      const selected = S.sel.seg === i;
      if (s.type === 'path') {
        const raw = res.raw[i];
        const src = S.doc.segments[i];
        if (selected && src.start) { // jump from the previous end to a detached start
          poly([cursor, raw[0]]); ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.stroke(); ctx.setLineDash([]);
        }
        if (selected && src.smooth && src.smooth.mode !== 'none' && raw.length > 2) {
          poly(raw); ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
        }
        if (s.points.length >= 2) {
          poly(s.points);
          ctx.strokeStyle = col; ctx.lineWidth = selected ? 3.5 : pathSel ? 1.5 : 2;
          ctx.globalAlpha = selected ? 1 : pathSel ? 0.45 : 0.85;
          ctx.lineJoin = 'round'; ctx.lineCap = s.direction === 'reverse' ? 'butt' : 'round';
          if (s.direction === 'reverse') ctx.setLineDash([8, 5]);
          ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
          // Collision detection: the stretch of this path where the robot hits something turns red.
          for (const c of S.collisions) {
            if (c.seg !== i || c.s0 === null) continue;
            poly(subPath(s.points, c.s0, c.s1));
            ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            ctx.strokeStyle = C.ink; ctx.lineWidth = selected ? 7.5 : 6; ctx.stroke();
            ctx.strokeStyle = C.red; ctx.lineWidth = selected ? 4.5 : 3.5; ctx.stroke();
          }
        }
        if (selected && s.points.length >= 2) {
          // direction arrows on the planned line
          let acc = 0, next = 10;
          for (let k = 0; k < s.points.length - 1; k++) {
            const a = s.points[k], b = s.points[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            while (acc + len >= next) {
              const u = (next - acc) / len, p = w2s(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
              const sa = w2s(a[0], a[1]), sb = w2s(b[0], b[1]);
              arrowHead(p[0], p[1], Math.atan2(sb[1] - sa[1], sb[0] - sa[0]), 4.5, col);
              next += 18;
            }
            acc += len;
          }
          // markers
          const total = acc;
          for (const mk of s.markers) {
            let d = Math.min(1, Math.max(0, mk.at)) * total, p = s.points[0];
            for (let k = 0; k < s.points.length - 1; k++) {
              const a = s.points[k], b = s.points[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
              if (d <= len || k === s.points.length - 2) { const u = len ? Math.min(1, d / len) : 0; p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; break; }
              d -= len;
            }
            const q = w2s(p[0], p[1]);
            ctx.fillStyle = C.tile; ctx.strokeStyle = C.chalk; ctx.lineWidth = 1.5;
            ctx.fillRect(q[0] - 4, q[1] - 4, 8, 8); ctx.strokeRect(q[0] - 4, q[1] - 4, 8, 8);
            label(mk.name, q[0] + 9, q[1] - 9, C.chalk, 'left', 10);
          }
        }
        // handles: the selected path's waypoints, and the point it starts from
        if (selected) raw.forEach((p, k) => {
          const q = w2s(p[0], p[1]);
          const isStart = k === 0;
          if (isStart && !src.start) {
            // A linked start belongs to the path before it (or is the start pose, which has its own
            // handle). Show it as a small ring that moves that path's last waypoint.
            if (!owner) return;
            ctx.beginPath(); ctx.arc(q[0], q[1], 4.5, 0, 7);
            ctx.fillStyle = C.tile; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.chalk; ctx.stroke();
            handles.push({ kind: 'wp', seg: owner.seg, wp: owner.wp, sx: q[0], sy: q[1], r: 9, keepSel: true });
            return;
          }
          const wpIndex = k - 1;
          const isSel = S.sel.wp === wpIndex && !isStart;
          const r = 6;
          ctx.beginPath();
          if (isStart) ctx.rect(q[0] - r, q[1] - r, r * 2, r * 2); else ctx.arc(q[0], q[1], r, 0, 7);
          ctx.fillStyle = isSel ? C.paint : C.chalk; ctx.fill();
          ctx.lineWidth = isSel ? 2 : 1.5; ctx.strokeStyle = C.ink; ctx.stroke();
          handles.push({ kind: isStart ? 'segstart' : 'wp', seg: i, wp: wpIndex, sx: q[0], sy: q[1], r: r + 4 });
          if (!isStart && view.scale > 2) label(String(k), q[0], q[1] - 14, C.chalk, 'center', 10);
        });
        if (raw.length) {
          cursor = raw[raw.length - 1];
          if (src.waypoints.length) owner = { seg: i, wp: src.waypoints.length - 1 };
          // A path's name sits at its end point, which is the spot the export names after it.
          if (selected && S.ui.fieldLabels && view.scale > 2.2) { const q = w2s(cursor[0], cursor[1]); label(src.name || String(i + 1), q[0] + 10, q[1] + 12, col, 'left', 11, true); }
        }
      } else if (s.type === 'turnToPoint') {
        const q = w2s(s.x, s.y), c = w2s(cursor[0], cursor[1]);
        ctx.strokeStyle = selected ? C.chalk : C.chalk2; ctx.lineWidth = 1;
        if (selected) { ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.setLineDash([]); }
        ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(q[0], q[1], 6, 0, 7); ctx.moveTo(q[0] - 9, q[1]); ctx.lineTo(q[0] + 9, q[1]); ctx.moveTo(q[0], q[1] - 9); ctx.lineTo(q[0], q[1] + 9); ctx.stroke();
        if (selected) label('face' + (s.reverse ? ' (back)' : ''), q[0] + 11, q[1] - 10, C.chalk, 'left', 10);
        handles.push({ kind: 'ttp', seg: i, wp: -1, sx: q[0], sy: q[1], r: 11 });
      } else if (s.type === 'turn' && selected) {
        const c = w2s(cursor[0], cursor[1]), e = w2s(cursor[0] + Math.cos(rad(s.heading)) * 14, cursor[1] + Math.sin(rad(s.heading)) * 14);
        ctx.strokeStyle = C.chalk; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
        arrowHead(e[0], e[1], Math.atan2(e[1] - c[1], e[0] - c[0]), 6, C.chalk);
        label('turn to ' + fmtNum(s.heading, 1) + '°', e[0] + 8, e[1], C.chalk, 'left', 10);
      }
    });
  }

  /** Where each collision starts: the robot's outline at first contact, dashed red. */
  function drawCollisions() {
    for (const c of S.collisions) drawRobot(c.pose.x, c.pose.y, c.pose.h, { stroke: C.red, width: 1.5, dash: [5, 4] });
  }

  function drawGhost() {
    const m = S.mirrored;
    if (!m) return;
    ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.lineCap = 'butt'; ctx.setLineDash([6, 5]);
    for (const s of m.segments) if (s.type === 'path' && s.points.length > 1) { poly(s.points); ctx.stroke(); }
    ctx.setLineDash([]);
    drawRobot(m.startPose.x, m.startPose.y, m.startPose.heading, { stroke: C.chalk2, width: 1, dash: [4, 4] });
    const q = w2s(m.startPose.x, m.startPose.y);
    label((S.doc.alliance === 'red' ? 'blue' : 'red') + ' mirror', q[0], q[1], C.chalk2, 'center', 10);
  }

  function strokeRuns(xs, ys, flags, from, to, styleFwd, styleRev) {
    let i = from;
    while (i < to) {
      const f = flags ? flags[i] : 0;
      let j = i;
      ctx.beginPath();
      const s0 = w2s(xs[i], ys[i]); ctx.moveTo(s0[0], s0[1]);
      while (j < to && (flags ? flags[j] : 0) === f) { j++; const s = w2s(xs[j], ys[j]); ctx.lineTo(s[0], s[1]); }
      const st = f ? styleRev : styleFwd;
      ctx.strokeStyle = st.color; ctx.lineWidth = st.width; ctx.setLineDash(st.dash || []);
      ctx.stroke();
      i = j;
    }
    ctx.setLineDash([]);
  }

  /** True once the simulation is playing or the scrubber has left zero. */
  const simRunning = () => S.playing || S.time > 0;

  function drawSim() {
    const tr = S.trace;
    if (!tr || tr.n < 2) return;
    // At rest at time zero the field shows the drawing only. Once it plays or is scrubbed, the trail
    // driven so far appears; Explain mode also shows the part still to come.
    const running = simRunning();
    if (!running && !S.ui.explain && !S.ui.sequencing) return;
    const now = rowAt(S.time);
    // thin chalk trail: gray for what is still to come, white for what has been driven, dashed in reverse
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    if (S.ui.explain) strokeRuns(tr.x, tr.y, tr.rev, now, tr.n - 1, { color: C.chalk2, width: 1 }, { color: C.chalk2, width: 1, dash: [5, 4] });
    if (running || S.ui.explain) strokeRuns(tr.x, tr.y, tr.rev, 0, now, { color: C.chalk, width: 1.5 }, { color: C.chalk, width: 1.5, dash: [5, 4] });
    for (const e of tr.events) {
      const q = w2s(e.x, e.y), past = e.t <= S.time;
      ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0], q[1] - 12); ctx.strokeStyle = past ? C.paint : C.chalk2; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(q[0], q[1] - 12); ctx.lineTo(q[0] + 7, q[1] - 9.5); ctx.lineTo(q[0], q[1] - 7); ctx.closePath(); ctx.fillStyle = past ? C.paint : C.chalk2; ctx.fill();
      if (view.scale > 5.5 || S.ui.explain) label(e.name, q[0] + 9, q[1] - 13, past ? C.paint : C.chalk2, 'left', 10);
    }
  }

  function drawLog() {
    const L = S.log;
    if (!L || L.n < 2) return;
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    strokeRuns(L.x, L.y, L.rev, 0, L.n - 1, { color: C.log, width: 1.5 }, { color: C.log, width: 1.5, dash: [3, 4] });
    const t = S.time - S.logOffset;
    let i = 0;
    while (i < L.n - 1 && L.t[i + 1] <= t) i++;
    if (t >= 0 && t <= L.t[L.n - 1] + 100) {
      drawRobot(L.x[i], L.y[i], L.h[i], { stroke: C.log, width: 1.5, dash: [5, 3] });
      const q = w2s(L.x[i], L.y[i]); label('log', q[0], q[1] + 12, C.log, 'center', 10);
      if (isFinite(L.goalX[i])) { const g = w2s(L.goalX[i], L.goalY[i]); ctx.beginPath(); ctx.arc(g[0], g[1], 3.5, 0, 7); ctx.fillStyle = C.log; ctx.fill(); }
    }
  }

  /**
   * The real robot, from the Robot panel: green, filled, with the path it is following dashed in
   * the same green and the trail it has driven. Never drawn unless a robot is connected and publishing.
   */
  function drawRemote() {
    const L = S.live;
    if (!L || !L.fresh || !S.ui.liveOnField) return;
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    if (L.path && L.path.length > 1) {
      poly(L.path); ctx.strokeStyle = C.live; ctx.lineWidth = 2; ctx.setLineDash([2, 5]); ctx.stroke(); ctx.setLineDash([]);
      for (const p of [L.path[0], L.path[L.path.length - 1]]) { const q = w2s(p[0], p[1]); ctx.beginPath(); ctx.arc(q[0], q[1], 3, 0, 7); ctx.fillStyle = C.live; ctx.fill(); }
    }
    if (L.x && L.x.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < L.x.length; i++) { const q = w2s(L.x[i], L.y[i]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
      ctx.strokeStyle = C.live; ctx.lineWidth = 2; ctx.stroke();
    }
    if (!L.pose) return;
    const fp = footprint(L.pose.x, L.pose.y, rad(L.pose.heading), S.robot.length, S.robot.width);
    poly(fp, true); ctx.globalAlpha = 0.22; ctx.fillStyle = C.live; ctx.fill(); ctx.globalAlpha = 1;
    drawRobot(L.pose.x, L.pose.y, L.pose.heading, { stroke: C.live, width: 2.5, treads: C.live });
    const c = w2s(L.pose.x, L.pose.y);
    label('robot (live)', c[0], c[1] - S.robot.width / 2 * view.scale - 12, C.live, 'center', 12, true);
  }

  function drawStartPose() {
    const sp = S.resolved.startPose;
    drawRobot(sp.x, sp.y, sp.heading, { stroke: C.chalk2, width: 1, dash: [5, 4] });
    const c = w2s(sp.x, sp.y);
    const hl = S.robot.length / 2 + 7;
    const k = w2s(sp.x + Math.cos(rad(sp.heading)) * hl, sp.y + Math.sin(rad(sp.heading)) * hl);
    const picked = !!S.sel.start || (drag && drag.kind === 'handle' && drag.hd.kind === 'heading');
    if (picked) { // the knob that sets the start heading
      ctx.strokeStyle = C.chalk; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(k[0], k[1]); ctx.stroke();
      ctx.beginPath(); ctx.arc(k[0], k[1], 6, 0, 7); ctx.fillStyle = C.panel; ctx.fill(); ctx.strokeStyle = C.chalk; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(k[0], k[1], 2, 0, 7); ctx.fillStyle = C.chalk; ctx.fill();
      handles.push({ kind: 'heading', seg: -1, wp: -1, sx: k[0], sy: k[1], r: 11 });
    }
    ctx.beginPath(); ctx.arc(c[0], c[1], 6, 0, 7); ctx.fillStyle = picked ? C.paint : C.chalk; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();
    handles.push({ kind: 'start', seg: -1, wp: -1, sx: c[0], sy: c[1], r: 11 });
  }

  function drawLiveRobot() {
    const tr = S.trace, p = poseAt(S.time);
    if (!tr || !p) return;
    const i = p.i, rev = tr.rev[i] === 1;
    const c = w2s(p.x, p.y);
    if (isFinite(tr.goalX[i]) && (simRunning() || S.ui.explain)) {
      const g = w2s(tr.goalX[i], tr.goalY[i]);
      ctx.beginPath(); ctx.arc(c[0], c[1], tr.look[i] * view.scale, 0, 7);
      ctx.strokeStyle = C.chalk; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(g[0], g[1]); ctx.strokeStyle = C.chalk2; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(g[0], g[1] - 6); ctx.lineTo(g[0] + 6, g[1]); ctx.lineTo(g[0], g[1] + 6); ctx.lineTo(g[0] - 6, g[1]); ctx.closePath();
      ctx.fillStyle = C.paint; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.lineJoin = 'miter'; ctx.stroke();
      if (S.ui.explain) drawExplain(tr, i, p, c, g);
    }
    const hit = S.collisions.some((c) => i >= c.i0 && i <= c.i1); // red while it is touching something
    drawRobot(p.x, p.y, p.h, { stroke: hit ? C.red : C.chalk, width: 2, treads: C.ink });
    if (rev && (S.ui.explain || S.ui.fieldLabels)) label('reverse', c[0], c[1] + S.robot.width / 2 * view.scale + 12, C.chalk, 'center', 10, true);
  }

  function drawExplain(tr, i, p, c, g) {
    label('goal point', g[0] - 10, g[1] - 10, C.paint, 'right', 11, true);
    const top = [c[0] + tr.look[i] * view.scale * 0.7071, c[1] - tr.look[i] * view.scale * 0.7071];
    label('lookahead ' + fmtNum(tr.look[i], 1) + ' in', top[0] + 4, top[1] - 6, C.chalk, 'left', 11);
    // cross-track: perpendicular from the robot to the active leg (infinite line, as the controller sees it)
    const seg = tr.segments[tr.seg[i]];
    if (seg && seg.P && tr.lfi[i] >= 0) {
      const a = seg.P[tr.lfi[i]], b = seg.P[tr.lfi[i] + 1];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
      const f = w2s(a.x + u * dx, a.y + u * dy);
      const sa = w2s(a.x, a.y), sb = w2s(b.x, b.y);
      // the leg being followed: a chalk tick across each end
      const ll = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) || 1, nx = -(sb[1] - sa[1]) / ll * 7, ny = (sb[0] - sa[0]) / ll * 7;
      ctx.strokeStyle = C.chalk; ctx.lineWidth = 1.5; ctx.beginPath();
      for (const e of [sa, sb]) { ctx.moveTo(e[0] - nx, e[1] - ny); ctx.lineTo(e[0] + nx, e[1] + ny); }
      ctx.stroke();
      if (Math.abs(tr.cte[i]) > 0.15) {
        ctx.strokeStyle = C.red; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(f[0], f[1]); ctx.stroke();
        label('cross-track ' + fmtNum(Math.abs(tr.cte[i]), 1) + ' in', (c[0] + f[0]) / 2 + 8, (c[1] + f[1]) / 2 + 12, C.red, 'left', 11);
      }
    }
    // heading target ray
    const tdeg = tr.targetDeg[i] + (tr.rev[i] ? 180 : 0);
    const e = w2s(p.x + Math.cos(rad(tdeg)) * (S.robot.length / 2 + 10), p.y + Math.sin(rad(tdeg)) * (S.robot.length / 2 + 10));
    ctx.strokeStyle = C.chalk; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(e[0], e[1]); ctx.stroke(); ctx.setLineDash([]);
    arrowHead(e[0], e[1], Math.atan2(e[1] - c[1], e[0] - c[0]), 5, C.chalk);
    label(tr.rev[i] ? 'where the front should point (back leads)' : 'heading target', e[0] + 8, e[1] + 10, C.chalk, 'left', 10);
  }

  function draw() {
    dirty = false;
    if (!W || !S.resolved) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    handles = [];
    drawField();
    drawGhost();
    drawPlanned();
    drawCollisions();
    drawSim();
    drawLog();
    drawStartPose();
    drawLiveRobot();
    drawRemote();
  }

  // ---- hit testing ------------------------------------------------------------------------
  function hitHandle(sx, sy) {
    let best = null, bd = Infinity;
    const prio = { heading: 0, wp: 1, segstart: 1, ttp: 1, start: 2 };
    for (const hd of handles) {
      const d = Math.hypot(hd.sx - sx, hd.sy - sy);
      if (d > hd.r) continue;
      const score = prio[hd.kind] * 100 + (hd.seg === S.sel.seg ? 0 : 20) + d;
      if (score < bd) { bd = score; best = hd; }
    }
    return best;
  }
  function distToSeg(px, py, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let u = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0;
    u = Math.max(0, Math.min(1, u));
    return Math.hypot(px - (a[0] + u * dx), py - (a[1] + u * dy));
  }
  function hitLine(sx, sy) {
    let best = null, bd = 7;
    S.resolved.segments.forEach((s, i) => {
      if (s.type !== 'path') return;
      for (let k = 0; k < s.points.length - 1; k++) {
        const d = distToSeg(sx, sy, w2s(s.points[k][0], s.points[k][1]), w2s(s.points[k + 1][0], s.points[k + 1][1]));
        if (d < bd - (i === S.sel.seg ? 0 : 0.01)) { bd = d; best = { seg: i }; }
      }
    });
    return best;
  }
  /** Raw leg of segment `seg` nearest to a world point -> waypoint insert index. */
  function nearestRawLeg(seg, wpt) {
    const raw = S.resolved.raw[seg];
    let bi = 0, bd = Infinity;
    for (let k = 0; k < raw.length - 1; k++) {
      const d = distToSeg(wpt[0], wpt[1], raw[k], raw[k + 1]);
      if (d < bd) { bd = d; bi = k; }
    }
    return bi; // insert into waypoints at index bi (raw index bi+1)
  }

  // ---- editing actions --------------------------------------------------------------------
  function addWaypointAt(wpt, forceNew) {
    const p = snapP(wpt);
    const sel = S.sel.seg;
    const cur = S.doc.segments[sel];
    if (cur && cur.type === 'path' && !forceNew) {
      const at = S.sel.wp >= 0 ? S.sel.wp + 1 : cur.waypoints.length;
      mutate((d) => { d.segments[sel].waypoints.splice(at, 0, p); });
      select(sel, at);
    } else {
      const at = sel >= 0 ? sel + 1 : S.doc.segments.length;
      mutate((d) => { d.segments.splice(at, 0, newSegment('path', p)); });
      select(at, 0);
    }
  }
  function insertOnLine(seg, wpt) {
    const at = nearestRawLeg(seg, wpt);
    const p = snapP(wpt);
    mutate((d) => { d.segments[seg].waypoints.splice(at, 0, p); });
    select(seg, at);
  }
  function deleteWaypoint(seg, wp) {
    const s = S.doc.segments[seg];
    if (!s || s.type !== 'path') return;
    if (s.waypoints.length <= 1) { mutate((d) => { d.segments.splice(seg, 1); }); select(Math.min(seg, S.doc.segments.length - 1), -1); }
    else { mutate((d) => { d.segments[seg].waypoints.splice(wp, 1); }); select(seg, Math.min(wp, S.doc.segments[seg].waypoints.length - 1)); }
  }

  function applyDrag(hd, wpt, ev) {
    if (hd.kind === 'heading') {
      const sp = S.doc.startPose;
      let deg = Math.atan2(wpt[1] - sp.y, wpt[0] - sp.x) * 180 / Math.PI;
      const step = ev.shiftKey ? 15 : (S.ui.snap > 0 ? 1 : 0.1);
      deg = Math.round(deg / step) * step;
      deg = Math.round(deg * 10) / 10;
      mutate((d) => { d.startPose.heading = deg === 0 ? 0 : deg; }, { commit: false });
      return;
    }
    const p = snapP(wpt);
    mutate((d) => {
      if (hd.kind === 'start') { d.startPose.x = p[0]; d.startPose.y = p[1]; }
      else if (hd.kind === 'wp') d.segments[hd.seg].waypoints[hd.wp] = p;
      else if (hd.kind === 'segstart') d.segments[hd.seg].start = p;
      else if (hd.kind === 'ttp') { d.segments[hd.seg].x = p[0]; d.segments[hd.seg].y = p[1]; }
    }, { commit: false });
  }

  // ---- pointer events ---------------------------------------------------------------------
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    const [sx, sy] = local(e);
    const hd = e.button === 0 ? hitHandle(sx, sy) : null;
    if (hd) {
      drag = { kind: 'handle', hd, sx, sy, moved: false };
      if (hd.kind === 'wp') { if (!hd.keepSel) select(hd.seg, hd.wp); }
      else if (hd.kind === 'segstart' || hd.kind === 'ttp') select(hd.seg, -1);
    } else {
      const line = e.button === 0 ? hitLine(sx, sy) : null;
      drag = { kind: 'pan', line, button: e.button, sx, sy, cx: view.cx, cy: view.cy, moved: false, shift: e.shiftKey };
    }
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    const [sx, sy] = local(e);
    mouseW = s2w(sx, sy);
    updateReadout();
    if (!drag) {
      const hd = hitHandle(sx, sy);
      const ln = hd ? null : hitLine(sx, sy);
      canvas.style.cursor = hd ? (hd.kind === 'heading' ? 'crosshair' : 'grab') : ln ? 'pointer' : 'default';
      hover = hd;
      return;
    }
    if (!drag.moved && Math.hypot(sx - drag.sx, sy - drag.sy) > 3) drag.moved = true;
    if (!drag.moved) return;
    if (drag.kind === 'handle') { canvas.style.cursor = 'grabbing'; applyDrag(drag.hd, mouseW, e); }
    else {
      canvas.style.cursor = 'move';
      view.cx = drag.cx - (sx - drag.sx) / view.scale;
      view.cy = drag.cy + (sy - drag.sy) / view.scale;
      autoFit = false;
      dirty = true;
    }
  });
  const end = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    canvas.style.cursor = 'default';
    if (d.kind === 'handle') {
      if (d.moved) commit();
      else if (d.hd.kind === 'start' && e.type !== 'pointercancel') selectStart(); // a click, not a drag
      dirty = true;
      return;
    }
    if (d.moved || d.button !== 0 || e.type === 'pointercancel') return;
    const [sx, sy] = local(e);
    if (d.line && !d.shift) { if (S.sel.seg !== d.line.seg) select(d.line.seg, -1); else if (e.altKey) insertOnLine(d.line.seg, s2w(sx, sy)); return; }
    addWaypointAt(s2w(sx, sy), d.shift);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { mouseW = null; updateReadout(); });
  canvas.addEventListener('dblclick', (e) => {
    const [sx, sy] = local(e);
    if (hitHandle(sx, sy)) return;
    const line = hitLine(sx, sy);
    if (line) insertOnLine(line.seg, s2w(sx, sy));
  });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const [sx, sy] = local(e);
    const hd = hitHandle(sx, sy);
    if (hd && hd.kind === 'wp') deleteWaypoint(hd.seg, hd.wp);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = local(e);
    const before = rotW(...s2w(sx, sy));
    const f = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0035);
    view.scale = Math.max(1, Math.min(60, view.scale * f));
    view.cx = before[0] - (sx - W / 2) / view.scale;
    view.cy = before[1] + (sy - H / 2) / view.scale;
    autoFit = false;
    dirty = true;
  }, { passive: false });

  function updateReadout() {
    if (!readout) return;
    if (!mouseW) { readout.textContent = 'x –  y –'; return; }
    const sn = snapP(mouseW);
    readout.textContent = 'x ' + mouseW[0].toFixed(1) + '  y ' + mouseW[1].toFixed(1) + ' in'
      + (S.ui.snap > 0 ? '   (snaps to ' + sn[0] + ', ' + sn[1] + ')' : '');
  }

  const invalidate = () => { dirty = true; };
  let labelsShown = !!S.ui.fieldLabels;
  on('ui', () => { if (labelsShown !== !!S.ui.fieldLabels) { labelsShown = !!S.ui.fieldLabels; if (autoFit) fit(); } });
  on('doc', invalidate); on('sel', invalidate); on('time', invalidate); on('ui', invalidate); on('log', invalidate); on('live', invalidate);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  resize();
  (function loop() { if (dirty) draw(); requestAnimationFrame(loop); })();

  return {
    fit, invalidate, deleteWaypoint,
    zoom(f) { view.scale = Math.max(1, Math.min(60, view.scale * f)); autoFit = false; dirty = true; },
    centerOn(x, y) { const r = rotW(x, y); view.cx = r[0]; view.cy = r[1]; dirty = true; },
    // test hooks: world <-> screen (client) coordinates
    worldToClient(x, y) { const r = canvas.getBoundingClientRect(), s = w2s(x, y); return [r.left + s[0], r.top + s[1]]; },
    getHandles: () => handles.slice(),
  };
}
