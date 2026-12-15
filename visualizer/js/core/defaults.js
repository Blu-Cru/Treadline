// SPEC section 4.1 (follower config) and section 5 (robot profile). Defaults = 6417's tuned values.
export const DEFAULT_CONFIG = Object.freeze({
  lookahead: 15.0,
  minLookahead: 2.0,
  lookaheadScale: 0.85,
  pLinear: 0.038,
  dLinear: 0.0082,
  kSLinear: 0.05,
  pHeading: 0.02,
  dHeading: 0.1,
  kSHeading: 0.05,
  kCTE: 0.015,
  tangentBlendDistance: 10.0,
  reverseEnterDeg: 130.0,
  reverseExitDeg: 80.0,
  endTolerance: 1.5,
  headingTolerance: 5.0,
  stopDistance: 0.5,
  headingSpeedScaling: true,
  minSpeedScale: 0.1,
  tangentBlendWrapFix: true,
});

export const CONFIG_META = [
  ['lookahead', 'in', 'Max lookahead radius', 0.5],
  ['minLookahead', 'in', 'Min lookahead radius', 0.5],
  ['lookaheadScale', '', 'Lookahead shrinks to scale x distance to end', 0.05],
  ['pLinear', 'pwr/in', 'Linear P on distance remaining', 0.002],
  ['dLinear', 'pwr/(in/s)', 'Linear D on speed', 0.0005],
  ['kSLinear', 'pwr', 'Linear static feedforward', 0.01],
  ['pHeading', 'pwr/deg', 'Heading P', 0.002],
  ['dHeading', 'pwr/(rad/s)', 'Heading D (mixed units on purpose)', 0.01],
  ['kSHeading', 'pwr', 'Heading static feedforward', 0.01],
  ['kCTE', '', 'Cross-track error gain', 0.001],
  ['tangentBlendDistance', 'in', 'Blend to final tangent inside this distance', 1],
  ['reverseEnterDeg', 'deg', 'Auto-reverse when goal is more than this far behind', 5],
  ['reverseExitDeg', 'deg', 'Return to forward below this', 5],
  ['endTolerance', 'in', 'Path done within this of the last point', 0.25],
  ['headingTolerance', 'deg', 'Turn done within this', 0.5],
  ['stopDistance', 'in', 'Linear output is 0 inside this distance', 0.1],
  ['headingSpeedScaling', 'bool', 'Scale linear output by |cos(heading error)|', 0],
  ['minSpeedScale', '', 'Floor for that scale', 0.05],
  ['tangentBlendWrapFix', 'bool', 'Advanced: blend the short way round when the goal and final-leg angles straddle \u00b1180\u00b0 (off = 6417\u2019s original plain blend)', 0],
];

export const DEFAULT_ROBOT = Object.freeze({
  trackWidth: 15.0,
  vMax: 55.0,
  staticPower: 0.05,
  tau: 0.15,
  tauCoast: 0.6,
  voltage: 12.0,
  length: 18.0,
  width: 18.0,
  weightLb: 45,
  loopMs: 20,
});

export const ROBOT_META = [
  ['trackWidth', 'in', 'Effective track width (includes turning scrub)', 0.5],
  ['vMax', 'in/s', 'Top wheel speed at full power, 12 V', 1],
  ['staticPower', 'pwr', 'Power below which a side does not move', 0.01],
  ['tau', 's', 'Velocity time constant under power', 0.01],
  ['tauCoast', 's', 'Velocity time constant at zero power (FLOAT)', 0.05],
  ['voltage', 'V', 'Battery voltage (output scales by V/12)', 0.1],
  ['length', 'in', 'Footprint length along heading', 0.5],
  ['width', 'in', 'Footprint width', 0.5],
  ['weightLb', 'lb', 'Robot weight (display only)', 1],
  ['loopMs', 'ms', 'Control loop period', 1],
];

export const DEFAULT_TIMEOUT_MS = 5000;
export const AUTO_PERIOD_S = 30;
export const FIELD_HALF = 72;

/** Merge a partial override onto defaults, ignoring unknown keys and wrong types. */
export function withDefaults(defaults, partial) {
  const out = { ...defaults };
  if (partial && typeof partial === 'object') {
    for (const k of Object.keys(defaults)) {
      const v = partial[k];
      if (typeof defaults[k] === 'boolean') { if (typeof v === 'boolean') out[k] = v; }
      else if (typeof v === 'number' && isFinite(v)) out[k] = v;
    }
  }
  return out;
}

/** Keep only the keys that differ from defaults (what goes in a path file). */
export function diffFromDefaults(defaults, full) {
  const out = {};
  for (const k of Object.keys(defaults)) if (full[k] !== undefined && full[k] !== defaults[k]) out[k] = full[k];
  return out;
}
