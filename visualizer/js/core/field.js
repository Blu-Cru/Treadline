// DECODE field, drawn as a schematic. The layout is measured from the season's field diagram:
// goals in the -x corners, a ramp along each side wall that ends at a gate near x = 0, the launch
// zone lines, base and loading zones, and the artifacts on their spike marks. Inches, origin at
// the field centre, blue on the -y side. No DOM.
import { FIELD_HALF } from './defaults.js';

const H = FIELD_HALF;
const RAMP = 6.5;            // how far a ramp reaches in from its side wall
// A goal's front edge, set half an inch back from the drawing so that a robot parked touching the
// goal (how 6417's close autos start) is not reported as hitting it.
const GOAL_X = -51.2;        // where the front edge meets the ramp
const GOAL_Y = 48.6;         // where it meets the -x wall
const GATE_X = [0.6, 2];     // the gate bar at the end of a ramp
const GATE_REACH = 9;        // how far the gate arm reaches in from the wall

// Everything is defined for blue (-y) and mirrored for red.
const flip = (pts) => pts.map((p) => [p[0], -p[1]]);
const both = (blue) => [
  { ...blue, alliance: 'blue' },
  { ...blue, alliance: 'red', id: blue.id.replace('blue', 'red'), label: blue.label.replace('Blue', 'Red'), poly: flip(blue.poly).reverse() },
];

// Artifacts on the blue side, [x, y, colour]. The red side mirrors them.
const BLUE_ARTIFACTS = [
  [-12, -43, 'purple'], [-12, -48, 'purple'], [-12, -53, 'green'],
  [12, -43, 'purple'], [12, -48, 'green'], [12, -53, 'purple'],
  [36, -43, 'green'], [36, -48, 'purple'], [36, -53, 'purple'],
  [58.7, -69.2, 'purple'], [63.9, -69.2, 'green'], [69.1, -69.2, 'purple'],
];

export const FIELD = {
  half: H,
  // Solid things the robot cannot drive through (convex polygons).
  obstacles: [
    ...both({ id: 'blueGoal', label: 'Blue goal', poly: [[-H, -H + RAMP], [GOAL_X, -H + RAMP], [-H, -GOAL_Y]] }),
  ],
  // Ramps and gates: drawn, and worth steering around, but not checked as obstacles because
  // robots are meant to touch the gate.
  ramps: [
    ...both({ id: 'blueRamp', label: 'Blue ramp', poly: [[-H, -H], [GATE_X[0], -H], [GATE_X[0], -H + RAMP], [-H, -H + RAMP]] }),
  ],
  gates: [
    ...both({ id: 'blueGate', label: 'Blue gate', poly: [[GATE_X[0], -H], [GATE_X[1], -H], [GATE_X[1], -H + GATE_REACH], [GATE_X[0], -H + GATE_REACH]] }),
  ],
  // Painted zones (not solid). White tape unless a colour is given.
  zones: [
    { id: 'launchBig', label: 'Launch zone', kind: 'launch', poly: [[-H, -H], [-H, H], [0, 0]] },
    { id: 'launchSmall', label: 'Launch zone', kind: 'launch', poly: [[H, -24], [H, 24], [48, 0]] },
    { id: 'blueLoad', label: 'Blue loading', kind: 'blue', poly: [[48, -H], [H, -H], [H, -48], [48, -48]] },
    { id: 'redLoad', label: 'Red loading', kind: 'red', poly: [[48, H], [H, H], [H, 48], [48, 48]] },
    // Each base sits on the other alliance's side of the field.
    { id: 'redBase', label: 'Red base', kind: 'red', color: 'red', poly: [[30, -42], [48, -42], [48, -24], [30, -24]] },
    { id: 'blueBase', label: 'Blue base', kind: 'blue', color: 'blue', poly: [[30, 24], [48, 24], [48, 42], [30, 42]] },
  ],
  // Straight pieces of tape: [x1, y1, x2, y2].
  tapes: [
    // along the front of each goal
    { color: 'white', line: [-71.4, -46.7, -45.5, -65.5] }, { color: 'white', line: [-71.4, 46.7, -45.5, 65.5] },
    // the pair of lines in front of each gate
    { color: 'blue', line: [-1, -59, -1, -48] }, { color: 'blue', line: [1, -59, 1, -48] },
    { color: 'red', line: [-1, 59, -1, 48] }, { color: 'red', line: [1, 59, 1, 48] },
    // along the side wall from each gate to the loading zone
    { color: 'red', line: [3.3, -66.2, 48, -66.2] }, { color: 'blue', line: [3.3, 66.2, 48, 66.2] },
  ],
  artifacts: [
    ...BLUE_ARTIFACTS.map(([x, y, color]) => ({ x, y, color })),
    ...BLUE_ARTIFACTS.map(([x, y, color]) => ({ x, y: -y, color })),
  ],
  aimPoints: [
    { x: -56.75, y: -59.25, alliance: 'blue' }, { x: -56.75, y: 59.25, alliance: 'red' },
  ],
};
