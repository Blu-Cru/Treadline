// Built-in example documents (editor format). The same paths are written to spec/examples/. No DOM.
// `paths` names each example's paths in order; exampleDoc() puts the names on. They are kept out
// of `doc` so the files in spec/examples/ stay exactly as the library's tests expect them.
const path = (waypoints, extra) => ({ type: 'path', start: null, waypoints, smooth: { mode: 'none', radius: 6 },
  direction: 'auto', timeoutMs: 5000, maxPower: 1, markers: [], ...(extra || {}) });

/**
 * What the page opens on the first time: an example autonomous on the BIOBUZZ field, drawn by
 * 6417. It starts against the audience wall on red's side, takes POLLEN from the garden, shoots
 * at the far HIVE, works both FLOWERS on red's side and parks in the loading zone.
 */
export function firstDoc() {
  const p = (name, waypoints, direction) => ({ type: 'path', name, start: null, waypoints, smooth: { mode: 'none', radius: 6 },
    direction: direction || 'auto', timeoutMs: 5000, maxPower: 1, markers: [] });
  return {
    name: 'ExamplePath', alliance: 'red', startPose: { x: -10.75, y: -63.2, heading: 90 },
    segments: [
      p('IntakeFromGarden', [[-36, -42], [-60, -50], [-60, -63]]),
      p('ShootFarHive1', [[-40, 13], [-24, 49]]),
      { type: 'turn', heading: 90, timeoutMs: 1000 },
      p('IntakeAndShootFarFlower', [[-24, 59]]),
      p('SetupCloseFlower', [[-36, 28], [-39, -32]]),
      p('IntakeCloseFlower', [[-49, -24], [-60, -24]]),
      p('ShootCloseFlower', [[-34, 52]], 'reverse'),
      p('ParkPath', [[-58, 53]]),
    ],
    config: {}, robot: {}, field: 'biobuzz',
  };
}

/**
 * First in File > Examples: every path of 6417's close blue autonomous (CloseBlueAuto.java in the
 * Decode repo), in the order the robot drives them, with one repeat of the gate cycle. In the robot
 * code the drive from the shooting spot to the gate is two paths, so the robot stops in between;
 * here each is one path, so it only stops where it shoots or intakes. Paths only:
 * the shooting and intaking between them, and the short timeouts tuned on the robot, live in the
 * robot code.
 */
export const STARTER = {
  id: 'close_blue_auto',
  title: '6417 close blue auto',
  blurb: 'Every path of 6417\u2019s DECODE close blue autonomous, from the preload shot to the park.',
  paths: ['preload', 'spikeMiddle1', 'spikeMiddle2', 'spikeMiddle3', 'firstIntakeCycleIn', 'firstIntakeCycleOut',
    'restIntakeCycleIn', 'restIntakeCycleOut', 'spikeClose1', 'spikeClose2', 'park'],
  doc: {
    name: 'close_blue_auto', alliance: 'blue', startPose: { x: -53.66, y: -51.5, heading: 49.8 },
    segments: [
      path([[-41.27, -38.87]]),
      path([[-28.59, -33.25], [-15.95, -28.63], [2.35, -19.18], [9.19, -24.39]]),
      path([[10.95, -32.45], [10.55, -45.45], [9, -56.29]]),
      path([[13.37, -51.53], [11.04, -29.45], [-4, -12]], { direction: 'reverse' }),
      path([[12.58, -44.51], [11.43, -49.47], [8.13, -59.38]]),
      path([[13.37, -51.53], [4, -29.45], [-4, -12]], { direction: 'reverse' }),
      path([[12.58, -44.51], [11.43, -49.47], [8.13, -59.38]]),
      path([[13.37, -51.53], [4, -29.45], [-4, -12]], { direction: 'reverse' }),
      path([[-7.07, -32.91], [-12.8, -56.74]]),
      path([[-16.49, -13.61]]),
      path([[-16.49, -45]]),
    ],
    config: {}, robot: {},
  },
};

/** An example's document with its path names on, ready to load. */
export function exampleDoc(ex) {
  const doc = JSON.parse(JSON.stringify(ex.doc));
  let k = 0;
  doc.segments = doc.segments.map((s) => {
    const name = s.type === 'path' ? (ex.paths || [])[k++] : null;
    const { type, ...rest } = s;
    return name ? { type, name, ...rest } : s;
  });
  return doc;
}

export const EXAMPLES = [
  {
    id: 'close_blue_preload',
    title: '6417 close blue: preload',
    blurb: 'The first path of CloseBlueAuto.java: drive off the goal, then shoot.',
    paths: ['preload'],
    doc: {
      name: 'close_blue_preload', alliance: 'blue', startPose: { x: -53.66, y: -51.5, heading: 49.8 },
      segments: [
        path([[-41.27, -38.87]], { timeoutMs: 1000 }),
        { type: 'event', name: 'shoot' },
        { type: 'waitUntil', condition: 'hasShot3', timeoutMs: 200, simMs: 200 },
      ],
      config: {}, robot: {},
    },
  },
  {
    id: 'close_blue_middle_spike',
    title: '6417 close blue: preload + middle spike',
    blurb: 'Preload, sweep the middle spike mark, then back out in reverse to the shooting spot.',
    paths: ['preload', 'toMiddleSpike', 'sweepMiddleSpike', 'backToShoot'],
    doc: {
      name: 'close_blue_middle_spike', alliance: 'blue', startPose: { x: -53.66, y: -51.5, heading: 49.8 },
      segments: [
        path([[-41.27, -38.87]], { timeoutMs: 1000 }),
        { type: 'event', name: 'shoot' },
        { type: 'waitUntil', condition: 'hasShot3', timeoutMs: 200, simMs: 200 },
        path([[-28.59, -33.25], [-15.95, -28.63], [2.35, -19.18], [9.19, -24.39]], { timeoutMs: 2000 }),
        path([[10.95, -32.45], [10.55, -45.45], [9, -56.29]], { timeoutMs: 2000, markers: [{ at: 0.1, name: 'intakeOn' }] }),
        { type: 'event', name: 'spinUpAndLockOn' },
        path([[13.37, -51.53], [11.04, -29.45], [-4, -12]], { start: [10.28, -54.44], direction: 'reverse', timeoutMs: 1500 }),
        { type: 'wait', ms: 500 },
        { type: 'event', name: 'shoot' },
        { type: 'wait', ms: 300 },
      ],
      config: {}, robot: {},
    },
  },
  {
    id: 'far_blue_spike',
    title: '6417 far blue: preload + far spike',
    blurb: 'From FarBlueAuto.java: shoot from the small launch zone, grab the far spike, come back.',
    paths: ['preload', 'toFarSpike', 'backToShoot'],
    doc: {
      name: 'far_blue_spike', alliance: 'blue', startPose: { x: 62, y: -7, heading: -90 },
      segments: [
        path([[62, -8]], { timeoutMs: 50 }),
        { type: 'event', name: 'lockOnGoal' },
        { type: 'wait', ms: 1700 },
        { type: 'event', name: 'shoot' },
        { type: 'wait', ms: 200 },
        path([[46, -41], [36, -50]], { timeoutMs: 1700 }),
        { type: 'wait', ms: 200 },
        { type: 'event', name: 'spinUpAndLockOn' },
        path([[47, -25], [47, -9]], { start: [39, -40], timeoutMs: 2000 }),
        { type: 'wait', ms: 600 },
        { type: 'event', name: 'shoot' },
        { type: 'wait', ms: 200 },
      ],
      config: {}, robot: {},
    },
  },
  {
    id: 'smoothing_demo',
    title: 'Smoothing demo: fillet vs spline',
    blurb: 'The same kind of corner three ways: sharp, filleted, and a spline. Watch the wheel powers.',
    paths: ['sharp', 'rounded', 'spline'],
    doc: {
      name: 'smoothing_demo', alliance: 'blue', startPose: { x: -48, y: -24, heading: 0 },
      segments: [
        path([[-12, -24], [-12, 12]], { timeoutMs: 4000 }),
        { type: 'turn', heading: 0, timeoutMs: 1500 },
        path([[24, 12], [24, -24]], { timeoutMs: 4000, smooth: { mode: 'fillet', radius: 12 } }),
        { type: 'turnToPoint', x: 48, y: -48, reverse: false, timeoutMs: 1500 },
        path([[48, -48], [60, -24], [36, 0], [48, 36]], { timeoutMs: 6000, smooth: { mode: 'spline', radius: 6 },
          markers: [{ at: 0.5, name: 'halfway' }] }),
      ],
      config: {}, robot: {},
    },
  },
  {
    id: 'auto_reverse_demo',
    title: 'Auto-reverse demo',
    blurb: 'Direction "auto" backs up when the goal point is more than 130 deg behind the robot.',
    paths: ['driveOut', 'backUp', 'curveAway'],
    doc: {
      name: 'auto_reverse_demo', alliance: 'blue', startPose: { x: -36, y: 0, heading: 0 },
      segments: [
        path([[12, 0]], { timeoutMs: 3000 }),
        { type: 'wait', ms: 300 },
        path([[-36, 0]], { timeoutMs: 3000 }),
        { type: 'wait', ms: 300 },
        path([[-12, 24], [24, 24]], { timeoutMs: 4000, smooth: { mode: 'fillet', radius: 10 } }),
      ],
      config: {}, robot: {},
    },
  },
];
