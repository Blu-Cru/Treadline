// "Auto-tune in sim": coordinate descent on follower gains against the simulated robot. No DOM.
// This tunes against the plant model, so it is only as good as the robot profile. Treat the
// result as a starting point for the real robot.
import { simulate } from './sim.js';

export const TUNE_PARAMS = [
  { key: 'lookahead', min: 4, max: 30 },
  { key: 'pLinear', min: 0.005, max: 0.2 },
  { key: 'dLinear', min: 0, max: 0.05 },
  { key: 'pHeading', min: 0.004, max: 0.08 },
  { key: 'dHeading', min: 0, max: 0.5 },
  { key: 'kCTE', min: 0, max: 0.08 },
  { key: 'tangentBlendDistance', min: 0, max: 30 },
];

/**
 * Cost of one simulated run (lower is better):
 *   time (s) + 0.6 * mean cross-track (in) + 0.25 * max cross-track (in)
 *   + 0.5 * final position error of each path (in) + 4 per timed-out segment
 *   + 0.02 * wheel-power chatter (sum of |change| per tick)
 */
export function runCost(trace) {
  const total = (trace.finishedMs !== null ? trace.finishedMs : trace.endMs) / 1000;
  let sum = 0, n = 0, max = 0, chatter = 0;
  for (let i = 0; i < trace.n; i++) {
    const e = trace.xte[i];
    if (isFinite(e)) { sum += e; n++; if (e > max) max = e; }
    if (i > 0) chatter += Math.abs(trace.left[i] - trace.left[i - 1]) + Math.abs(trace.right[i] - trace.right[i - 1]);
  }
  let timeouts = 0, endErr = 0;
  trace.segInfo.forEach((inf, i) => {
    const s = trace.segments[i];
    if (!s || s.type === 'waitUntil' || s.type === 'wait' || s.type === 'event') return;
    if (inf.timedOut || inf.cutOff) timeouts++;
    if (inf.endDist !== undefined) endErr += inf.endDist;
  });
  const mean = n ? sum / n : 0;
  const parts = { time: total, meanXte: mean, maxXte: max, endErr, timeouts, chatter };
  return { cost: total + 0.6 * mean + 0.25 * max + 0.5 * endErr + 4 * timeouts + 0.02 * chatter, parts };
}

/**
 * Stepwise tuner so a UI can show progress. Each step() runs exactly one simulation.
 * Returns { step, state } where state = { best (cfg), bestCost, baseCost, evals, history: [bestCost...], done, last }.
 */
export function createTuner(chain, cfg, robot, opts) {
  opts = opts || {};
  const maxEvals = opts.maxEvals || 160;
  const params = (opts.params || TUNE_PARAMS).filter((p) => typeof cfg[p.key] === 'number');
  const simOpts = { maxMs: opts.maxMs || 40000 };
  const evalCfg = (c) => runCost(simulate(chain, c, robot, simOpts));
  const base = evalCfg(cfg);
  const state = {
    best: { ...cfg }, bestCost: base.cost, bestParts: base.parts, baseCost: base.cost, baseParts: base.parts,
    evals: 1, history: [base.cost], done: params.length === 0, last: null,
  };
  const scale = params.map(() => 0.25); // relative step per parameter
  let pi = 0, dir = 1, improvedThisPass = false, triedBoth = false;

  function step() {
    if (state.done) return state;
    const p = params[pi];
    const cur = state.best[p.key];
    const delta = Math.max(Math.abs(cur), (p.max - p.min) * 0.02) * scale[pi] * dir;
    let cand = Math.min(p.max, Math.max(p.min, cur + delta));
    cand = Number(cand.toPrecision(4));
    let improved = false;
    if (cand !== cur) {
      const trial = { ...state.best, [p.key]: cand };
      const r = evalCfg(trial);
      state.evals++;
      state.last = { key: p.key, value: cand, cost: r.cost };
      if (r.cost < state.bestCost - 1e-6) {
        state.best = trial; state.bestCost = r.cost; state.bestParts = r.parts;
        improved = true; improvedThisPass = true;
      }
    }
    state.history.push(state.bestCost);
    if (improved) { triedBoth = false; } // keep going the same way
    else if (!triedBoth) { dir = -dir; triedBoth = true; }
    else { // both directions failed: shrink this parameter's step and move on
      scale[pi] *= 0.5; dir = 1; triedBoth = false; pi++;
      if (pi >= params.length) {
        pi = 0;
        if (!improvedThisPass && scale.every((s) => s < 0.04)) state.done = true;
        improvedThisPass = false;
      }
    }
    if (state.evals >= maxEvals) state.done = true;
    return state;
  }
  return { step, state };
}
