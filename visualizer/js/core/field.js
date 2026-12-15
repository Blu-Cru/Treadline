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
  { ...blue, alliance: 'red', id: blue.id.replace('blue', 'red'), label: blue.label.replace('Blue', 'Red'),
    short: blue.short ? blue.short.replace('blue', 'red') : undefined, poly: flip(blue.poly).reverse() },
];

// Artifacts on the blue side, [x, y, colour]. The red side mirrors them.
const BLUE_ARTIFACTS = [
  [-12, -43, 'purple'], [-12, -48, 'purple'], [-12, -53, 'green'],
  [12, -43, 'purple'], [12, -48, 'green'], [12, -53, 'purple'],
  [36, -43, 'green'], [36, -48, 'purple'], [36, -53, 'purple'],
  [58.7, -69.2, 'purple'], [63.9, -69.2, 'green'], [69.1, -69.2, 'purple'],
];

const DECODE = {
  id: 'decode',
  name: 'DECODE (2025-26)',
  note: 'DECODE field (schematic)',
  half: H,
  // Solid things the robot cannot drive through (convex polygons).
  obstacles: [
    ...both({ id: 'blueGoal', label: 'Blue goal', short: 'blue goal', poly: [[-H, -H + RAMP], [GOAL_X, -H + RAMP], [-H, -GOAL_Y]] }),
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
  overhead: [],
  aimPoints: [
    { x: -56.75, y: -59.25, alliance: 'blue' }, { x: -56.75, y: 59.25, alliance: 'red' },
  ],
  labels: [
    { x: -46, y: 0, text: 'launch zone' }, { x: 63, y: 0, text: 'launch' },
    { x: 60, y: -58, text: 'blue load' }, { x: 60, y: 58, text: 'red load' },
    { x: 39, y: -33, text: 'red base' }, { x: 39, y: 33, text: 'blue base' },
  ],
};

// ---------------------------------------------------------------------------------------------
// BIOBUZZ. Red is on the -x side and the audience on the -y side, the frame 6417's BIOBUZZ robot
// code uses (field centre at the origin). Sizes are from the game manual's section 9: HIVE frame
// 49.46 in wide and 38.95 in deep at its base, HIVES 25.5 in apart, CELLS 12.04 in long with
// 18.84 in between them and 20 in wide, LOADING ZONES 23 by 11 in, GARDENS 23 by 2 in. The four
// FLOWERS sit on the walls a tile from the centre lines. The field is point symmetric, so blue
// is red turned half a turn.
const turn = (pts) => pts.map((p) => [-p[0], -p[1]]);
const pair = (red) => [
  { ...red, alliance: 'red' },
  { ...red, alliance: 'blue', id: red.id.replace('red', 'blue'), label: red.label.replace('Red', 'Blue'),
    short: red.short ? red.short.replace('red', 'blue') : undefined, poly: turn(red.poly) },
];
const flower = (id, label, alliance, poly) => ({ id, label, alliance, poly });
const BAR = [22.13, 24.73];   // a HIVE frame base bar, measured out from the centre line
const BAR_HALF = 19.475;
const cell = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const BIOBUZZ = {
  id: 'biobuzz',
  name: 'BIOBUZZ (2026-27)',
  note: 'BIOBUZZ field (schematic)',
  half: H,
  obstacles: [
    // the two base bars of the HIVE frame, which lie on the tiles
    ...pair({ id: 'redHiveBar', label: 'Red HIVE frame', poly: [[-BAR[1], -BAR_HALF], [-BAR[0], -BAR_HALF], [-BAR[0], BAR_HALF], [-BAR[1], BAR_HALF]] }),
    // FLOWERS on the walls: red on the left and far walls, blue on the right and audience walls
    flower('redFlowerSide', 'Red FLOWER', 'red', [[-H, -27.35], [-H + 2.1, -27.35], [-H + 3.8, -24], [-H + 2.1, -20.65], [-H, -20.65]]),
    flower('redFlowerFar', 'Red FLOWER', 'red', [[-20.65, H], [-20.65, H - 2.1], [-24, H - 3.8], [-27.35, H - 2.1], [-27.35, H]]),
    flower('blueFlowerSide', 'Blue FLOWER', 'blue', [[H, 27.35], [H - 2.1, 27.35], [H - 3.8, 24], [H - 2.1, 20.65], [H, 20.65]]),
    flower('blueFlowerAudience', 'Blue FLOWER', 'blue', [[20.65, -H], [20.65, -H + 2.1], [24, -H + 3.8], [27.35, -H + 2.1], [27.35, -H]]),
  ],
  ramps: [],
  gates: [],
  zones: [
    { id: 'redLoad', label: 'Red loading', kind: 'red', color: 'red', poly: [[-H, 24.5], [-H + 11, 24.5], [-H + 11, 47.5], [-H, 47.5]] },
    { id: 'blueLoad', label: 'Blue loading', kind: 'blue', color: 'blue', poly: [[H, -24.5], [H - 11, -24.5], [H - 11, -47.5], [H, -47.5]] },
  ],
  tapes: [
    // GARDENS: a strip of tape along the wall in opposite corners
    { color: 'red', line: [-H, -H + 2, -H + 23, -H + 2] }, { color: 'blue', line: [H, H - 2, H - 23, H - 2] },
  ],
  artifacts: [],
  // The HIVES hang over the tiles, so robots drive under them. Each is two CELLS end to end.
  overhead: [
    ...pair({ id: 'redCellAudience', label: 'Red CELL', short: 'red hive', poly: cell(-22.75, -2.75, -21.46, -9.42) }),
    ...pair({ id: 'redCellFar', label: 'Red CELL', poly: cell(-22.75, -2.75, 9.42, 21.46) }),
  ],
  aimPoints: [],
  labels: [
    { x: -60, y: 54, text: 'red load' }, { x: 60, y: -54, text: 'blue load' },
    { x: -58, y: -64, text: 'red garden' }, { x: 58, y: 64, text: 'blue garden' },
    { x: 48, y: -67, text: 'audience' },
  ],
};

export const FIELDS = { decode: DECODE, biobuzz: BIOBUZZ };

/** The field being drawn and checked. Importers see it change when setField() is called. */
export let FIELD = DECODE;
export function setField(id) {
  FIELD = FIELDS[id] || DECODE;
  return FIELD;
}
