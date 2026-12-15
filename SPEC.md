# Blu Pathing — shared specification

This file is the contract between the parts of the project. The Java library, the browser
visualizer and the docs site are built separately. They must agree on everything below.

> **Name.** The brand is "Blu Pathing". Use it in user-facing text only. Code identifiers,
> package names, file formats and on-robot folders use the neutral names below.

## 1. What this is

An open-source pure pursuit path follower for **differential (tank / 6-wheel / west coast)
drives** in FTC. It cannot strafe; it can drive forward or in reverse, choosing automatically.

It is extracted from FTC team **#6417 Blu Cru**'s 2025-26 DECODE robot code
(`Decode/TeamCode/.../blucru/common/subsytems/drivetrain/sixWheelDrive/purePursuit/PurePursuitComputer.java`,
`SixWheelPID.java`, `SixWheelDrive.java`, and `.../blucru/common/pathing/*`). That robot was a
triple-shooter tank drive that weighed over 45 lb, and this algorithm ran all of its autonomous
pathing. The library must behave exactly like that code (section 4) so 6417's tuned gains carry
over, while being cleaned up and hardware-independent.

## 2. Repository layout and ownership

```
BluPathing/
  SPEC.md                this file
  README.md, LICENSE     (MIT)
  library/               Java library. Gradle `java-library`, Java 8 language level, ZERO runtime deps.
                         Package root: org.blucruftc.pathing
  quickstart/            FTC TeamCode source files teams copy in: hardware adapters, tuning OpMode,
                         example autonomous. Compiles against the FTC SDK plus the library.
  spec/golden/           Golden simulation trajectories written by the Java simulator (section 6.4).
  spec/examples/         Example path files.
  visualizer/            Static browser app (no build step, no CDN, works offline).
  site/                  Static project site + docs (landing page, guides, explainer).
```

Each agent writes only inside the folders it owns. Never modify the `Decode` repository.

## 3. Units and coordinates

- Distances in **inches**. FTC field coordinates: origin at field center, field spans x, y in
  [-72, 72]. Same frame the Pinpoint localizer reports in 6417's code.
- Heading: 0 = facing +x, counter-clockwise positive. Internally **radians**; in files, UI and
  builder APIs **degrees**.
- Robot velocity from the localizer: `vx, vy` field-frame in/s, `omega` rad/s.
- Alliance mirroring (6417's `Globals.mapPoint` / `mapAngle`): `(x, y, h) -> (x, -y, -h)`.
  Paths are drawn for one alliance and mirrored for the other.
- DECODE field facts from 6417's code (use them for the field drawing and examples):
  blue goal in the (-x, -y) corner, red goal in the (-x, +y) corner. Goal aim points
  (-56.75, ∓59.25); turret targets (-66, ∓66). Close autos start near (-53.66, -51.5, 49.8°)
  for blue and (-51, 55, -53°) for red, backed up to the goal. Far autos start near
  (62, -7, -90°) / (62, 6, 90°), inside the small launch zone at the +x wall.

## 4. The controller (reference algorithm, must match 6417's code)

### 4.1 Config (defaults = 6417's tuned values)

| key | default | meaning |
|---|---|---|
| `lookahead` | 15.0 | max lookahead radius (in) |
| `minLookahead` | 2.0 | min lookahead (in) |
| `lookaheadScale` | 0.85 | lookahead shrinks to `scale * distToEnd` near the end |
| `pLinear` | 0.038 | linear P on distance remaining (power/in) |
| `dLinear` | 0.0082 | linear D on speed (power per in/s) |
| `kSLinear` | 0.05 | linear static feedforward (power) |
| `pHeading` | 0.02 | heading P (power/deg) |
| `dHeading` | 0.1 | heading D (power per **rad/s**; units are mixed on purpose, that is what 6417 tuned) |
| `kSHeading` | 0.05 | heading static feedforward (power) |
| `kCTE` | 0.015 | cross-track error gain |
| `tangentBlendDistance` | 10.0 | blend to the final segment's tangent inside this distance (in) |
| `tangentBlendWrapFix` | true | blend the short way round near ±180° (false = 6417's original quirk) |
| `reverseEnterDeg` | 130.0 | auto-reverse when the goal is more than this far behind |
| `reverseExitDeg` | 80.0 | return to forward below this |
| `endTolerance` | 1.5 | path segment done when within this of the last point (in) |
| `headingTolerance` | 5.0 | turn segment done within this (deg) |
| `stopDistance` | 0.5 | linear output 0 inside this distance remaining (in) |
| `headingSpeedScaling` | true | scale linear output by `|cos(headingError)|` |
| `minSpeedScale` | 0.1 | floor for that scale |

Note: 6417's code also had `pR=0.02, dR=0.015` used only by an unused method; ignore them.

### 4.2 Helpers

```
wrap180(a): while a > 180: a -= 360; while a <= -180: a += 360
sgn(x) = x < 0 ? -1 : 1
dist(a, b) = sqrt(dx*dx + dy*dy)   (not hypot: bit-equality with 6417's code depends on it)
```

### 4.3 Circle / segment intersection `intersections(p1, p2, pose, r)`

```
x1 = p1.x - pose.x, y1 = p1.y - pose.y, x2 = p2.x - pose.x, y2 = p2.y - pose.y
dx = x2 - x1, dy = y2 - y1, dr = hypot(dx, dy), D = x1*y2 - x2*y1
disc = r*r*dr*dr - D*D
if dr == 0 or disc < 0: return []
s = sqrt(disc)
s1 = ((D*dy + sgn(dy)*dx*s)/dr², (-D*dx + |dy|*s)/dr²) + pose
s2 = ((D*dy - sgn(dy)*dx*s)/dr², (-D*dx - |dy|*s)/dr²) + pose
inRange(q) = min(p1.x,p2.x)-0.5 <= q.x <= max(p1.x,p2.x)+0.5  AND  same for y
return [s1 if inRange, s2 if inRange]   (keep this order)
```

### 4.4 Goal point `findGoal(pose, P, lookahead)`; state `lfi` (last found index, starts 0)

`P` has n >= 2 points.

```
distToEnd = dist(pose, P[n-1])
eff = max(minLookahead, min(lookahead, distToEnd * lookaheadScale))
if distToEnd < eff: distRemaining = distToEnd; return P[n-1]          (lfi unchanged)

start = lfi; goal = null
for i = start .. n-2:
  sols = intersections(P[i], P[i+1], pose, eff)
  if sols empty: continue
  if sols has 1: cand = sols[0]
  else:          cand = dist(sols[0], P[i+1]) < dist(sols[1], P[i+1]) ? sols[0] : sols[1]
  if dist(cand, P[i+1]) > dist(pose, P[i+1]): lfi = min(i+1, n-2)      (moving away; skip)
  else: lfi = i; goal = cand; break
if goal == null: lfi = min(lfi, n-2); goal = P[lfi+1]

distRemaining = dist(pose, goal) + dist(goal, P[lfi+1]) + sum_{i=lfi+1}^{n-2} dist(P[i], P[i+1])
return goal
```

### 4.5 Reverse decision (hysteresis; state `wasBackwards`, starts false)

```
if direction == FORWARD: backwards = false
elif direction == REVERSE: backwards = true
else (AUTO):
  a = |wrap180(deg(atan2(goal.y - y, goal.x - x)) - deg(h))|
  if wasBackwards: backwards = !(a < reverseExitDeg)
  else:            backwards = a > reverseEnterDeg
  wasBackwards = backwards
```

### 4.6 Path tracking output (one control tick)

```
goal = findGoal(...); backwards = (4.5)
p1 = P[lfi], p2 = P[lfi+1]
segAngle = deg(atan2(p2.y-p1.y, p2.x-p1.x))
cte = ((p2.x-p1.x)*(p1.y-y) - (p1.x-x)*(p2.y-p1.y)) / dist(p1, p2)
lookAngle = deg(atan2(goal.y-y, goal.x-x))
if distRemaining < tangentBlendDistance and lfi == n-2:
   w = max(0, distRemaining / tangentBlendDistance)
   d = segAngle - lookAngle
   if !tangentBlendWrapFix or |d| <= 180: target = w*lookAngle + (1-w)*segAngle   (6417's formula)
   else: target = lookAngle + (1-w)*wrap180(d)
   (6417's plain blend breaks when the angles straddle ±180°: 179 and -179 blend to ~0.)
else: target = lookAngle
target += cte * kCTE * 57.2958
err = wrap180(target - deg(h))
if backwards: err += (err > 0 ? -180 : 180)

linear:
  if distRemaining < stopDistance: linear = 0
  else:
    linear = pLinear*distRemaining + dLinear*(-hypot(vx, vy))
    if |linear| > 0.001: linear += sgn(linear)*kSLinear     (sign(0) case unreachable here)
    if headingSpeedScaling: linear *= max(minSpeedScale, |cos(rad(err))|)
    if backwards: linear = -linear

rot = headingPower(backwards ? target + 180 : target)
headingPower(t): e = wrap180(t - deg(h)); out = pHeading*e + dHeading*(-omega)
                 if |out| > 0.001: out += signum(out)*kSHeading; return out

apply maxPower: linear *= maxPower; rot *= maxPower       (segment option, default 1.0; new feature)
wheel powers: left = linear - rot, right = linear + rot
              m = max(|left|, |right|); if m > 1: left /= m, right /= m
```

### 4.7 Path chain execution

A chain is a list of segments run in order. Per control tick:

1. Read the localizer.
2. If the current segment is done **or** timed out, advance: run events, start the next one.
   Advancing may happen at most once per tick (as in 6417's code).
3. Compute and write wheel powers for the active segment.

Segment types:

- **path**: points `P`, `direction` (auto/forward/reverse), `timeoutMs`, `maxPower`, optional
  `markers`. Start resets `lfi = 0` and `wasBackwards = false`. Done when
  `dist(pose, P[n-1]) < endTolerance`. When done the drive outputs 0 power.
  Markers fire once when `progress = 1 - distRemaining / pathLength(P)` first reaches `at` (0..1).
- **turn**: `heading` (deg), `timeoutMs`. Each tick `e = wrap180(heading - deg(h))`;
  done when `|e| < headingTolerance`; otherwise `rot = headingPower(heading)`, left = -rot, right = +rot
  (normalized as above).
- **turnToPoint** (new): like turn, with heading = `deg(atan2(py - y, px - x))` captured at segment start.
  Optional `reverse: true` faces the back of the robot at the point (heading + 180).
- **wait**: `ms`. Outputs 0 power.
- **waitUntil**: named `condition`, `timeoutMs`; in the simulator it lasts `simMs` (default 0).
  Outputs 0 power.
- **event**: named, zero duration. Fires the bound callback, then advances immediately within
  the same tick (does not count toward the once-per-tick advance limit).

The timeout clock starts when the segment starts. After the last segment the drive stops.
Events at the end of the chain must still fire (fixes a 6417 quirk where trailing callbacks never ran).

## 5. Simulator plant model (Java and JS must match exactly)

Robot profile parameters (defaults are guesses for 6417's robot until the tuner measures it):

| key | default | meaning |
|---|---|---|
| `trackWidth` | 15.0 | effective track width (in), includes turning scrub |
| `vMax` | 55.0 | top wheel speed at full power, nominal voltage (in/s) |
| `staticPower` | 0.05 | power below which a side does not move |
| `tau` | 0.15 | velocity time constant under power (s) |
| `tauCoast` | 0.6 | velocity time constant at zero power, FLOAT mode (s) |
| `voltage` | 12.0 | battery voltage; scales output by `voltage / 12` |
| `length` | 18.0 | footprint length along heading (in), display/collision only |
| `width` | 18.0 | footprint width (in), display/collision only |
| `weightLb` | 45 | display only |
| `loopMs` | 20 | control loop period (ms) |

```
physics dt = 0.001 s; the controller runs every loopMs, holding powers between ticks.
Control tick happens at t = 0, loopMs, 2*loopMs, ...; physics substeps follow it.
per side, with u = commanded power:
  ue = u * (voltage / 12)
  if |ue| <= staticPower: vT = 0 else vT = sgn(ue) * (|ue| - staticPower) / (1 - staticPower) * vMax
  T = (|u| < 1e-9) ? tauCoast : tau
  v = vT + (v - vT) * exp(-dt / T)
body: vlin = (vL + vR)/2, omega = (vR - vL)/trackWidth
  hm = h + omega*dt/2
  x += vlin*cos(hm)*dt; y += vlin*sin(hm)*dt; h = wrapPi(h + omega*dt)   (wrapPi to (-pi, pi])
localizer reading: pose = (x, y, h), vx = vlin*cos(h), vy = vlin*sin(h), omega
```

Optional noise (off by default, never in golden tests): seeded mulberry32 PRNG.

Timing conventions: path and turn segments time out when `elapsed > timeoutMs`; wait and
waitUntil end when `elapsed >= ms`. Markers not yet fired when a path completes fire then.

## 6. File formats

### 6.1 Path file (`*.path.json`), written by the visualizer, read by the library

```json
{
  "format": "blucru-path",
  "version": 1,
  "name": "close_blue_preload",
  "alliance": "blue",
  "startPose": { "x": -53.66, "y": -51.5, "heading": 49.8 },
  "segments": [
    { "type": "path", "points": [[-53.66, -51.5], [-41.27, -38.87]],
      "direction": "auto", "timeoutMs": 1000, "maxPower": 1.0,
      "markers": [ { "at": 0.5, "name": "intakeOn" } ] },
    { "type": "event", "name": "shoot" },
    { "type": "wait", "ms": 500 },
    { "type": "waitUntil", "condition": "shooterReady", "timeoutMs": 2000, "simMs": 400 },
    { "type": "turn", "heading": 90, "timeoutMs": 1000 },
    { "type": "turnToPoint", "x": -58, "y": -58, "reverse": false, "timeoutMs": 1000 }
  ],
  "config": { "lookahead": 15 },
  "robot": { "trackWidth": 15 },
  "editor": { }
}
```

- `points` is the exact polyline the robot follows (already smoothed). Library ignores `editor`
  (visualizer-only state such as raw waypoints and smoothing settings).
- Optional fields default: `direction` "auto", `timeoutMs` 5000, `maxPower` 1.0, `markers` [].
- `config` and `robot` are optional partial overrides (keys from 4.1 and 5).
- Readers ignore unknown keys. Mirroring applies to points, headings, turnToPoint and startPose.

### 6.2 Robot profile (`robot.json`), written by the tuner, imported by the visualizer

```json
{ "format": "blucru-robot", "version": 1, "name": "6417 DECODE",
  "trackWidth": 15.0, "vMax": 55.0, "staticPower": 0.05, "tau": 0.15, "tauCoast": 0.6,
  "voltage": 12.0, "length": 18, "width": 18, "weightLb": 45,
  "measured": { "date": "...", "batteryVoltage": 12.8, "notes": "..." } }
```

### 6.3 Follower config (`follower.json`), written by the auto tuner, loaded by the library

`{ "format": "blucru-follower-config", "version": 1, ...keys from 4.1 }`

### 6.4 Golden trajectories (`spec/golden/<name>.csv`)

Written by the Java simulator using default config + default robot profile, noise off.
`#` comment lines first (scenario description), then header and one row per control tick:
`t_ms,x,y,heading_deg,left,right,segment`

Scenarios:
- `g1_straight`: start (0,0,0°); path [(0,0),(48,0)] auto, timeout 5000.
- `g2_corner`: start (0,0,0°); path [(0,0),(30,0),(30,30)] auto.
- `g3_auto_reverse`: start (0,0,180°); path [(0,0),(40,0)] auto (robot should back up).
- `g4_s_curve`: start (0,0,45°); path [(0,0),(15,15),(0,30),(-15,45)] auto.
- `g5_chain`: start (0,0,0°); path [(0,0),(36,0)] forward; turn 90° (timeout 1500); wait 300 ms;
  path [(36,0),(36,30)] auto; event "done"; path [(36,30),(0,30),(0,0)] reverse.
Each runs until the chain finishes or 10 s.

### 6.5 Follower log CSV (robot -> visualizer replay)

Written by the library's optional logger to `/sdcard/FIRST/blucru-pathing/logs/`.
`#` comment lines, then
`t_ms,x,y,heading_deg,vx,vy,omega,goal_x,goal_y,segment,dist_remaining,lookahead,cte,reverse,linear,rot,left,right`.
The visualizer must also import 6417's existing `PurePursuitLogger` CSV, whose header is
`timestamp_ms,robot_x,robot_y,robot_heading_deg,vel_x,vel_y,angular_vel,target_x,target_y,dist_remaining,segment_idx,linear_error,linear_p,linear_d,linear_out,heading_current_deg,heading_target_deg,heading_err_deg,heading_p,heading_d,heading_out,backwards,lookahead`.

### 6.6 On-robot file locations

`/sdcard/FIRST/blucru-pathing/paths/*.path.json`, `/sdcard/FIRST/blucru-pathing/robot.json`,
`/sdcard/FIRST/blucru-pathing/follower.json`, `/sdcard/FIRST/blucru-pathing/logs/`.

## 7. Java API (the visualizer's Java export must target exactly this)

```java
import org.blucruftc.pathing.*;          // Follower, FollowerConfig, PathChain, PathBuilder, Point, Pose, Direction
import org.blucruftc.pathing.hardware.*; // TankDrive, Localizer interfaces

PathChain chain = new PathBuilder()
    .startPose(-53.66, -51.5, 49.8)                       // degrees
    .follow(new Point(-53.66, -51.5), new Point(-41.27, -38.87))   // direction AUTO
        .timeout(1000)                                     // modifiers apply to the last segment
    .followReverse(new Point(-41.27, -38.87), new Point(-20, -38))
        .maxPower(0.6)
        .marker(0.5, "intakeOn")
    .followForward(/* points */)
    .driveTo(-12, -30)                                     // continues from the last path's end (or the
    .driveTo(new Point(0, -20), new Point(10, -20))        //   start pose); also driveForwardTo, driveReverseTo
    .event("shoot")
    .run(() -> { /* lambda event */ })
    .waitMs(500)
    .waitUntil("shooterReady", 2000)
    .waitUntil(() -> true, 2000)
    .turnTo(90).timeout(1000)
    .turnToPoint(-58, -58)
    .build();

chain.on("shoot", () -> ...);            // bind a named event or marker
chain.when("shooterReady", () -> ...);   // bind a named condition (BooleanSupplier)
PathChain red = chain.mirrored();
PathChain loaded = PathChain.fromJson(jsonString);   // also PathChain.load(java.io.File)

Follower follower = new Follower(FollowerConfig.defaults(), tankDrive, localizer);
follower.follow(chain);
// every loop:
follower.update();      // localizer.update(), advance chain, compute, tankDrive.setPowers(left, right)
follower.isBusy(); follower.stop(); follower.getPose();
```

`TankDrive { void setPowers(double left, double right); }`
`Localizer { void update(); Pose getPose(); /* heading rad */ double getVx(); double getVy(); double getOmega(); void setPose(Pose p); }`

`driveTo` builds an ordinary path segment whose first point is the previous path's last point
(or the start pose). The visualizer's library export uses it for every path that is joined to
the one before, and `follow(...)` with all points for a path with a detached start.

The visualizer also exports code for 6417's existing `SixWheelPIDPathBuilder` (Decode repo):
auto path → `.addPurePursuitPath(new Point2d[]{...}, timeoutMs)`; forward → `..., timeoutMs, false)`;
reverse → `..., timeoutMs, true)`; turn → `.addTurnTo(deg, timeoutMs)`; wait → `.waitMilliseconds(ms)`;
event → `.callback(() -> { /* name */ })`; waitUntil → `.waitUntil(() -> false /* name */, timeoutMs)`;
markers / maxPower → a `// not supported` comment; turnToPoint → `.addTurnTo(<heading computed from
the previous segment's end point>, timeoutMs)` with a comment. Optional "mapped" mode uses
`addMappedPurePursuitPath` / `addMappedTurnTo`.

## 8. Robot connection (browser <-> robot)

The robot serves a small JSON API and the visualizer's own files, so a laptop on the robot's
Wi-Fi can send paths, pull tuning results and run the tuning menu from the browser. All tuning
logic stays on the robot; the browser is a remote screen and remote buttons. The Driver Station
still starts and stops the OpMode.

### 8.1 Where it lives

- Robot: the FTC SDK's built-in web server (port 8080), under `/blupathing/`. On a Control Hub
  that is `http://192.168.43.1:8080/blupathing/`. The visualizer's files are served from the app's
  assets folder `blupathing/` (teams copy `visualizer/` to `TeamCode/src/main/assets/blupathing/`).
- Dev robot: `./gradlew devRobot` in `library/` runs the same API on `http://127.0.0.1:8080`
  against the simulator, serves `../visualizer` at `/blupathing/`, and keeps its files in
  `library/build/dev-robot/`. It is how the feature is tested without hardware.
- The visualizer talks to its own origin when it was loaded from `/blupathing/`, otherwise to an
  address the user types (default `http://192.168.43.1:8080`).

### 8.2 Conventions

- Base path `/blupathing/api/`. Responses are JSON (`application/json; charset=utf-8`) unless
  noted, and every response carries `Access-Control-Allow-Origin: *`.
- POST bodies are sent with `Content-Type: text/plain` (so browsers send no CORS preflight).
  The server reads the raw body whatever the content type.
- Errors: HTTP 4xx/5xx with `{"error": "message a student can act on"}`.
- File names are relative to `/sdcard/FIRST/blucru-pathing/` and must be exactly `robot.json`,
  `follower.json`, `paths/<name>.path.json` or `logs/<name>.csv`, where `<name>` matches
  `[A-Za-z0-9._-]{1,80}` and contains no `..`. Anything else is a 400.

### 8.3 Endpoints

| method and path | does |
|---|---|
| `GET info` | `{"format":"blucru-remote","version":1,"name":"Blu Pathing","dev":false}` (`dev` true on the dev robot) |
| `GET files` | `{"paths":[{"name":"close_blue.path.json","size":1234,"modified":1700000000000}],"logs":[...same shape...],"robot":true,"follower":false}`, newest first |
| `GET file?name=<rel>` | the file's text as `text/plain; charset=utf-8`; 404 if missing |
| `POST file?name=<rel>` | writes the body. Allowed for `robot.json`, `follower.json`, `paths/*.path.json`. The body must parse as JSON and have the matching `format` (6.1-6.3), else 400. Returns `{"ok":true,"name":"...","size":n}` |
| `POST delete?name=<rel>` | deletes a `paths/` or `logs/` file. `{"ok":true}` |
| `GET state?trace=<n>` | live snapshot, below |
| `POST command` | body `{"cmd":"button","name":"a"}` (`a`, `b`, `x`, `y`, `up`, `down`) or `{"cmd":"select","index":2}`. Queued for the running OpMode. `{"ok":true}`, or 409 with an error if no Blu Pathing OpMode has published state in the last 1000 ms |

### 8.4 State snapshot

```json
{
  "ageMs": 12,
  "opMode": "Blu Pathing Tuning",
  "screen": "menu",
  "title": "Blu Pathing Tuning",
  "menu": ["Motor directions", "Localizer", "Characterize robot (automatic)"],
  "selected": 2,
  "lines": ["text exactly as the Driver Station shows it"],
  "buttons": {"a": "Start", "b": "Back"},
  "pose": {"x": 1.2, "y": -3.4, "heading": 90.0},
  "path": [[0, 0], [48, 0]],
  "trace": {"id": 3, "next": 1532, "t": [0, 20], "x": [], "y": [], "heading": [], "left": [], "right": [], "speed": []}
}
```

- `ageMs`: time since an OpMode last published. Over 1000 means nothing is running; then
  `opMode` is `""`, `screen` is `"idle"` and the other fields may be stale or absent.
- `screen`: `"menu"`, `"running"` (a tuning item or path is active), `"done"` (showing a result) or `"idle"`.
- `menu` / `selected`: the tuning menu and the highlighted item. `select` highlights and opens an item
  when the menu is showing.
- `buttons`: what each gamepad button does right now, as short labels. Only usable buttons appear.
- `pose`: field pose, heading in degrees. `path`: the polyline being followed, or null.
- `trace`: one sample per control loop (time in ms since the trace started, pose, wheel powers,
  speed in in/s). Every sample has an index. `?trace=<n>` returns samples with index >= n, at
  most the newest 2000, and `next` is the index to ask for next time. The first returned sample's
  index is `next - t.length`. Without `trace`, no samples are returned.
- The trace is cleared and indices restart at 0 when a new tuning item or path starts, and
  `trace.id` changes. The client sends the id it last saw as `&id=<id>`; when it no longer
  matches, the server returns the new trace from its start and the client drops what it has.
- `screen` is `"menu"` only for the top-level menu, and `select` only acts there. Briefing
  screens and the path-file chooser are `"running"` (the chooser lists files in `lines` and is
  driven with up / down / a). `path` is all of the chain's path segments joined into one polyline.
- Dev robot only: `POST /blupathing/dev/stop` and `POST /blupathing/dev/start` stand in for the
  Driver Station's stop and start, so the idle state can be tested.
