# Blu Pathing

**[Website](https://blu-cru.github.io/BluPathing/)** · **[Open the visualizer](https://blu-cru.github.io/BluPathing/visualizer/)** · **[Get started](https://blu-cru.github.io/BluPathing/site/docs/getting-started.html)** · **[How pure pursuit works](https://blu-cru.github.io/BluPathing/site/docs/how-it-works.html)**

**Pure pursuit path following for tank drives in FTC.** No strafing required: Blu Pathing drives
forward or in reverse, choosing automatically, and ships with a browser visualizer that
simulates the real controller, so the path you draw is the path your robot drives.

Built by FTC team **#6417 Blu Cru** ([blucruftc.org](https://www.blucruftc.org)). Blu Pathing ran all of
the autonomous pathing on our 2025-26 DECODE robot, a triple-shooter tank drive that weighed
over 45 lb. We're open-sourcing it so other tank-drive teams don't have to start from scratch.

## What's in the box

| Part | Folder | What it does |
|---|---|---|
| Java library | [`library/`](library/) | Dependency-free pure pursuit follower, path chains, events, JSON path loading, alliance mirroring, a simulator and hardware-independent tuners. |
| Quickstart | [`quickstart/`](quickstart/) | FTC files to copy into `TeamCode`: Pinpoint localizer, tank drive, constants, a tuning OpMode and an example auto. |
| Visualizer | [`visualizer/`](visualizer/) | Draw paths on the field, simulate them on a tank model, check timing and collisions, then export Java or a path file. Runs offline in any browser. |
| Docs site | [`site/`](site/) | Getting started, tuning guide, path format, API reference and an interactive "how pure pursuit works" explainer. |
| Spec | [`SPEC.md`](SPEC.md) | The algorithm, simulator model and file formats every part agrees on. |
| Design guide | [`DESIGN.md`](DESIGN.md) | The colours, type and layout rules the site and visualizer follow. |

## Why tank-specific?

Followers made for mecanum drives assume the robot can move sideways. A tank can't, so
Blu Pathing is built around what a differential drive can actually do:

- **Heading follows the path.** There's no heading interpolation to configure: the robot faces
  along the path, or directly away from it when backing up.
- **Automatic reverse with hysteresis.** If the next point is behind the robot, it backs up
  instead of turning around, and it doesn't flip back and forth near the threshold.
- **Dynamic lookahead, cross-track correction and tangent blending** for smooth arrival on
  the final heading.
- **Turn-in-place segments** (`turnTo`, `turnToPoint`) for when you really do need to pivot.

## Typical workflow

1. **Tune**: run the `Tuning` OpMode. It measures your drivetrain automatically (static power,
   top speed, response time, coast-down, effective track width) and then auto-tunes the PD
   gains by shuttling the robot back and forth.
2. **Draw**: open the visualizer, import the tuner's `robot.json` so the simulation matches
   your robot, and draw your autonomous.
3. **Run**: export Java, or save a `.path.json` to `/sdcard/FIRST/blucru-pathing/paths/` and
   load it at runtime, so you can change a path without redeploying code.
4. **Review**: load the follower's CSV log back into the visualizer to compare what the
   robot did with what the simulation predicted.

```java
PathChain auto = new PathBuilder()
    .startPose(-53.66, -51.5, 49.8)
    .driveTo(-41.27, -38.87).timeout(1000)
    .event("shoot")
    .driveReverseTo(-12, -30).marker(0.5, "intakeOn")
    .turnTo(90).timeout(1000)
    .build();

auto.on("shoot", () -> shooter.fire());
follower.follow(alliance == RED ? auto.mirrored() : auto);
```

## Credits

The pure pursuit math follows the
[Purdue SIGBots guide](https://wiki.purduesigbots.com/software/control-algorithms/basic-pure-pursuit).

MIT licensed. See [LICENSE](LICENSE).
