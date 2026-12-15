# Blu Pathing quickstart

Source files you copy into your FTC `TeamCode` module to run Blu Pathing, a pure pursuit path
follower for tank (differential, 6-wheel, west coast) drives. It is extracted from FTC #6417
Blu Cru's 2025-26 DECODE robot code.

| File | What it is |
|---|---|
| `Constants.java` | Motor names and directions, Pinpoint offsets, follower gains, robot profile. Edit this first. |
| `FtcTankDrive.java` | Left and right motor groups (2 or 3 motors per side), open loop, FLOAT at zero power. |
| `PinpointLocalizer.java` | goBILDA Pinpoint through the FTC SDK driver, in inches and radians. |
| `Tuning.java` | The "Blu Pathing Tuning" OpMode: one gamepad menu for every test and automatic tuner. |
| `ExampleAuto.java` | An autonomous that builds a path in code or loads one from a file, with events and red/blue mirroring. |
| `BluPathingWebServer.java` | Puts Blu Pathing on the robot's built-in web server, so a laptop on the robot's Wi-Fi can send paths and run the tuning menu. See "From the browser". |

## Requirements

- FTC SDK 10.2 or newer (it includes `GoBildaPinpointDriver`).
- A tank drive with 2 or 3 motors per side.
- A goBILDA Pinpoint with two odometry pods. To use another localizer, implement the
  `Localizer` interface (pose in inches and radians, velocity in in/s and rad/s) and swap it in.

## Install

### 1. Add the library

Option A, JitPack. In `build.dependencies.gradle` at the root of your FTC project:

```gradle
repositories {
    maven { url = 'https://jitpack.io' }
}

dependencies {
    implementation 'com.github.Blu-Cru:BluPathing:main-SNAPSHOT'
}
```

`main-SNAPSHOT` is the newest code on the `main` branch. Blu Pathing has no numbered release yet; when one
appears at https://github.com/Blu-Cru/BluPathing/releases, use its tag instead (for example `v0.1.0`).

Option B, copy the source. Copy `library/src/main/java/org` into
`TeamCode/src/main/java/` so the files land in `TeamCode/src/main/java/org/blucruftc/pathing/`.
The library is plain Java 8 with no dependencies.

### 2. Add the quickstart

Copy the six `.java` files in this folder into
`TeamCode/src/main/java/org/firstinspires/ftc/teamcode/pathing/`. If you put them in a different
package, change the `package` line at the top of each file.

### 3. Edit `Constants.java`

- `LEFT_MOTORS`, `RIGHT_MOTORS`: the names in your robot configuration.
- `PINPOINT_NAME` and the pod offsets, pod type and encoder directions.
- `defaultRobotProfile()`: your robot's name, footprint and weight.

Leave the gains alone for now. They are 6417's tuned values and are a reasonable start for a
heavy tank drive.

## Wiring

- Left motors and right motors on any motor ports. Encoder cables on the drive motors are not
  needed: the follower runs them open loop.
- Pinpoint on an I2C port, configured as "goBILDA Pinpoint Odometry Computer".
- Forward pod in the Pinpoint's X port, strafe pod in the Y port. Offsets are in millimetres, as
  in goBILDA's Pinpoint guide.

## Tuning order

Run the **Blu Pathing Tuning** OpMode (TeleOp group "Blu Pathing"). Dpad up and down move through the
menu, A opens an item, B goes back. The automatic items drive the robot by themselves, and
they have no limits beyond the routine itself: give the robot room and press STOP on the
Driver Station to abort.

1. **Motor directions.** Hold dpad left, then dpad right. Each side should drive forward. Fix
   directions or names in `Constants.java` if not.
2. **Localizer.** Drive with the sticks and watch the pose. Forward raises x, a left turn raises
   heading, pushing the robot to its left raises y. Then drive 48 in along a tape measure and
   check x.
3. **Characterize robot.** Needs 72 in of clear floor straight ahead. The robot creeps to find
   its static power, drives out and back at four power levels to measure top speed and time
   constants, then spins to measure track width. About 90 seconds. The result is saved to
   `/sdcard/FIRST/blucru-pathing/robot.json`. Import that file into the Blu Pathing visualizer so
   its simulation matches your robot.
4. **Tune PD gains.** Needs 48 in straight ahead. The robot shuttles forward and back to tune
   `pLinear` and `dLinear`, then turns 90 degrees and back to tune `pHeading` and `dHeading`.
   It starts from gains computed from `robot.json` (press X to start from your current gains
   instead) and keeps whichever gains score best on time, overshoot and final error. A few
   minutes. The result is saved to `/sdcard/FIRST/blucru-pathing/follower.json`.
5. **Tune path tracking** (optional). Drives an S-curve out and back to tune `kCTE` and
   `lookahead`. Needs 48 in ahead and 16 in to the left.
6. **Follow a path file.** Pick a `*.path.json` from `/sdcard/FIRST/blucru-pathing/paths/` with
   the dpad and run it. (Send path files to the robot from the browser, or copy them with `adb`.) With logging on (X), a CSV goes to
   `/sdcard/FIRST/blucru-pathing/logs/`. Open it in the visualizer to replay the run against
   the plan.

`Constants.followerConfig()` loads `follower.json` when it exists, so your autonomous picks up
the tuned gains with no code change. To make them permanent, copy the numbers into
`defaultFollowerConfig()`.

Tune with a charged battery, on the field tiles you compete on, with the robot at competition
weight.

## Writing an autonomous

`ExampleAuto.java` shows the whole pattern:

```java
Follower follower = new Follower(Constants.followerConfig(), drive, localizer);

PathChain blue = new PathBuilder()
        .startPose(-53.66, -51.5, 49.8)
        .driveTo(-41.27, -38.87).timeout(1500)
        .turnToPoint(-56.75, -59.25)
        .event("shoot")
        .build();
blue.on("shoot", () -> shooter.fire());

PathChain chain = red ? blue.mirrored() : blue;
localizer.setPose(chain.getStartPose());
follower.follow(chain);
while (opModeIsActive() && follower.isBusy()) {
    follower.update();
}
```

To run a path drawn in the visualizer, replace the builder with
`PathChain.load(new File(Constants.PATHS_DIR, "my_auto.path.json"))` and bind its named events
the same way.

Copy files to and from the robot from the browser (next section), or with Android Studio's
Device Explorer or `adb`:

```
adb push my_auto.path.json /sdcard/FIRST/blucru-pathing/paths/
adb pull /sdcard/FIRST/blucru-pathing/robot.json
```

## From the browser

`BluPathingWebServer.java` adds Blu Pathing to the web server the Robot Controller app already
runs on port 8080 (the one behind "Manage" and OnBot Java). With a laptop on the robot's Wi-Fi
you can send paths to the robot, pull `robot.json`, `follower.json` and logs back, and work the
tuning menu from the visualizer. Nothing in your code calls that class. The SDK finds it when
the app starts.

### Set up

1. Copy the `visualizer/` folder from the Blu Pathing repository to
   `TeamCode/src/main/assets/blupathing/`, so that `index.html` ends up at
   `TeamCode/src/main/assets/blupathing/index.html`. Create the `assets` folder if TeamCode does
   not have one yet.
2. Build and install the app as usual.

### Connect

1. Connect the laptop to the robot's Wi-Fi network, the same one the Driver Station uses.
2. Open `http://192.168.43.1:8080/blupathing/` on a Control Hub. With a Robot Controller phone
   the address is `http://192.168.49.1:8080/blupathing/`.

If you skipped the assets step, that page says so instead of showing the visualizer. You can
still open a copy of the visualizer that is on your laptop and give it the robot's address,
`http://192.168.43.1:8080`. A copy loaded from an `https://` website cannot do this, because
browsers stop secure pages from talking to a plain `http://` address.

### What works without an OpMode

File transfer works whenever the Robot Controller app is running. No OpMode has to be started.

- Send a path from the visualizer to `/sdcard/FIRST/blucru-pathing/paths/`.
- List and delete the paths and logs on the robot.
- Download `robot.json`, `follower.json` and logs, or send a `robot.json` or `follower.json`
  back to the robot.

### What works while Blu Pathing Tuning runs

Start **Blu Pathing Tuning** from the Driver Station (INIT, then START). The browser then shows
the same menu and the same text as the Driver Station screen, with buttons that act like the
gamepad's A, B, X, Y and dpad up and down. Clicking a menu item highlights it and opens it. The
gamepad keeps working at the same time.

While a tuner or a path runs, the robot also sends its pose, the path it is following, and a
trace of position, speed and wheel powers for the visualizer to draw.

- **Motor directions** and **Localizer** need held buttons and the sticks, so do those two with
  the gamepad. The browser shows their screens and can go back.
- **Follow a path file** runs a path you just sent, and its log is ready to download when the
  run ends.

The Driver Station is still the only thing that starts and stops the OpMode. The browser adds
no limits of its own: a routine started from the browser drives the robot exactly as it does
when started from the gamepad, and if the laptop disconnects the OpMode carries on. Keep
someone on the Driver Station's STOP button.

`ExampleAuto.java` publishes its pose and path the same way (look for `RemoteLink`), so the
robot shows up live on the field during practice. Copy those lines into your own autonomous if
you want that.

### Try it without a robot

The repository has a simulated robot that serves the same pages. With a JDK installed, run this
in `library/`:

```
./gradlew devRobot
```

Then open `http://127.0.0.1:8080/blupathing/`. The tuning menu drives the simulator, and its
files go to `library/build/dev-robot/`. Add `-Pport=8090` to use another port, or `-Pspeed=10`
to run the simulation ten times faster.

## Things to know

- A path segment ends when the robot is within `endTolerance` (1.5 in) of its last point. The
  follower does not hold position afterwards. The motors float and the robot coasts.
- Each segment has a timeout (5 s unless you set one). When it expires the chain moves on.
- Near the end of a path the controller blends its heading target toward the last segment's
  direction. 6417's original code did this with plain arithmetic on angles, which made the robot
  try to spin when the last segment pointed almost exactly along -x (near 180 degrees).
  Blu Pathing blends the short way round instead. `tangentBlendWrapFix = false` brings back the
  original behaviour if you need to match old code exactly.
