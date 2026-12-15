// DECODE field schematic (approximate!). Positions come from SPEC section 3 and from where 6417's
// autos drive; none of this is an official field drawing. No DOM.
import { FIELD_HALF } from './defaults.js';

const H = FIELD_HALF;
const GOAL_LEG = 23; // goal footprint along each wall (in), approximate

export const FIELD = {
  half: H,
  // Solid things the robot cannot drive through (convex polygons).
  obstacles: [
    { id: 'blueGoal', label: 'Blue goal', alliance: 'blue', poly: [[-H, -H], [-H + GOAL_LEG, -H], [-H, -H + GOAL_LEG]] },
    { id: 'redGoal', label: 'Red goal', alliance: 'red', poly: [[-H, H], [-H, H - GOAL_LEG], [-H + GOAL_LEG, H]] },
  ],
  // Painted zones (not solid).
  zones: [
    { id: 'launchBig', label: 'Launch zone', kind: 'launch', poly: [[-H, -H], [-H, H], [0, 0]] },
    { id: 'launchSmall', label: 'Launch zone', kind: 'launch', poly: [[H, -24], [H, 24], [48, 0]] },
    { id: 'blueLoad', label: 'Blue loading', kind: 'blue', poly: [[48, -H], [H, -H], [H, -48], [48, -48]] },
    { id: 'redLoad', label: 'Red loading', kind: 'red', poly: [[48, H], [H, H], [H, 48], [48, 48]] },
  ],
  // Spike marks (rows of three artifacts) where 6417's intake paths run.
  spikes: [
    { x: -12, y: -47, alliance: 'blue' }, { x: 12, y: -47, alliance: 'blue' }, { x: 36, y: -47, alliance: 'blue' },
    { x: -12, y: 47, alliance: 'red' }, { x: 12, y: 47, alliance: 'red' }, { x: 36, y: 47, alliance: 'red' },
  ],
  aimPoints: [
    { x: -56.75, y: -59.25, alliance: 'blue' }, { x: -56.75, y: 59.25, alliance: 'red' },
  ],
};
