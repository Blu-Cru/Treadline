package org.firstinspires.ftc.teamcode.pathing;

import com.qualcomm.robotcore.eventloop.opmode.LinearOpMode;
import com.qualcomm.robotcore.eventloop.opmode.TeleOp;
import com.qualcomm.robotcore.hardware.VoltageSensor;

import org.blucruftc.pathing.Follower;
import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.FollowerLogger;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.Velocity;
import org.blucruftc.pathing.remote.RemoteCommand;
import org.blucruftc.pathing.remote.RemoteLink;
import org.blucruftc.pathing.remote.RemoteState;
import org.blucruftc.pathing.tuning.AutoTuner;
import org.blucruftc.pathing.tuning.Characterizer;
import org.blucruftc.pathing.tuning.Tuner;
import org.blucruftc.pathing.tuning.TunerOutput;

import java.io.File;
import java.util.Arrays;

/**
 * Blu Pathing tuning: one OpMode with a gamepad menu.
 *
 * <pre>
 *   dpad up / down   move through the menu
 *   A                open the selected item / start
 *   B                stop and go back to the menu
 * </pre>
 *
 * Run the items top to bottom the first time (see the README). The automatic routines drive the
 * robot by themselves: give it room, and press STOP on the Driver Station to abort.
 *
 * <p>Results are shown on telemetry and saved to {@code /sdcard/FIRST/blucru-pathing/robot.json}
 * and {@code follower.json}.
 *
 * <p>The same screen and buttons are also available from a browser on the robot's Wi-Fi
 * ({@link BluPathingWebServer}): everything shown here is mirrored there, and a button pressed
 * there counts like a gamepad press. The Driver Station still starts and stops the OpMode.
 */
@TeleOp(name = "Blu Pathing Tuning", group = "Blu Pathing")
public class Tuning extends LinearOpMode {
    private static final String[] MENU = {
            "Motor directions",
            "Localizer",
            "Characterize robot (automatic)",
            "Tune PD gains (automatic)",
            "Tune path tracking (automatic)",
            "Follow a path file",
    };

    /** Distance the characterization may use, straight ahead of the robot (in). */
    public static double CHARACTERIZE_DISTANCE = 72;
    /** Length of the auto tuner's shuttle moves (in). */
    public static double TUNE_STEP_DISTANCE = 48;

    private FtcTankDrive drive;
    private PinpointLocalizer localizer;

    // Browser connection: what this OpMode shows and the button presses it gets back.
    private final RemoteLink remote = RemoteLink.get();
    private final RemoteState shown = new RemoteState("Blu Pathing Tuning")
            .screen(RemoteState.SCREEN_MENU, "Blu Pathing Tuning").menu(MENU, 0);
    /** Menu item picked in the browser this loop, or -1. */
    private int remoteSelect = -1;

    // Button edge detection.
    private boolean prevA, prevB, prevX, prevY, prevUp, prevDown;
    private boolean a, b, x, y, up, down;

    private void readButtons() {
        a = gamepad1.a && !prevA;
        b = gamepad1.b && !prevB;
        x = gamepad1.x && !prevX;
        y = gamepad1.y && !prevY;
        up = gamepad1.dpad_up && !prevUp;
        down = gamepad1.dpad_down && !prevDown;
        prevA = gamepad1.a;
        prevB = gamepad1.b;
        prevX = gamepad1.x;
        prevY = gamepad1.y;
        prevUp = gamepad1.dpad_up;
        prevDown = gamepad1.dpad_down;
        // Presses from the browser count like gamepad presses.
        remoteSelect = -1;
        for (RemoteCommand c = remote.pollCommand(); c != null; c = remote.pollCommand()) {
            if (c.isSelect()) remoteSelect = c.index;
            a |= c.isButton("a");
            b |= c.isButton("b");
            x |= c.isButton("x");
            y |= c.isButton("y");
            up |= c.isButton("up");
            down |= c.isButton("down");
        }
    }

    // Telemetry that is also kept for the browser, as the Driver Station shows it.

    private void line(String text) {
        telemetry.addLine(text);
        shown.line(text);
    }

    private void line() {
        telemetry.addLine();
        shown.line("");
    }

    private void data(String caption, String format, Object... args) {
        telemetry.addData(caption, format, args);
        shown.line(caption + telemetry.getCaptionValueSeparator() + String.format(format, args));
    }

    private void data(String caption, Object value) {
        telemetry.addData(caption, value);
        shown.line(caption + telemetry.getCaptionValueSeparator() + value);
    }

    /** Tells the browser what kind of screen this is and what each usable button does (name, label, ...). */
    private void screen(String screen, String title, String... buttons) {
        shown.screen(screen, title).buttons(buttons);
    }

    /** Sends this loop's screen to the Driver Station and the browser, with one trace sample. */
    private void show() {
        telemetry.update();
        Pose p = localizer.getPose();
        shown.pose = p;
        remote.publish(shown);
        if (p != null) {
            remote.trace(p, drive.getLeftPower(), drive.getRightPower(), Math.hypot(localizer.getVx(), localizer.getVy()));
        }
        shown.clearLines();
    }

    /** Reads the gamepad and localizer and refreshes telemetry; false once the OpMode should stop. */
    private boolean tick() {
        show();
        if (!opModeIsActive()) {
            return false;
        }
        readButtons();
        localizer.update();
        return true;
    }

    private void poseTelemetry() {
        Pose p = localizer.getPose();
        data("Pose", "x %.1f  y %.1f  heading %.1f deg", p.x, p.y, p.getHeadingDegrees());
    }

    private double batteryVoltage() {
        double v = Double.MAX_VALUE;
        for (VoltageSensor s : hardwareMap.voltageSensor) {
            double r = s.getVoltage();
            if (r > 0) {
                v = Math.min(v, r);
            }
        }
        return v == Double.MAX_VALUE ? 12.0 : v;
    }

    @Override
    public void runOpMode() {
        drive = new FtcTankDrive(hardwareMap);
        localizer = new PinpointLocalizer(hardwareMap);
        localizer.resetAndCalibrate();

        telemetry.addLine("Blu Pathing Tuning");
        telemetry.addLine("Keep the robot still, then press START.");
        telemetry.update();
        waitForStart();
        remote.clearCommands();
        remote.clearTrace();

        int selected = 0;
        while (tick()) {
            drive.setPowers(0, 0);
            if (up) selected = (selected + MENU.length - 1) % MENU.length;
            if (down) selected = (selected + 1) % MENU.length;
            if (remoteSelect >= 0 && remoteSelect < MENU.length) {
                // The browser picked an item: highlight it and open it.
                selected = remoteSelect;
                a = true;
            }
            line("Blu Pathing Tuning  (dpad: choose, A: open, B: back)");
            line();
            for (int i = 0; i < MENU.length; i++) {
                line((i == selected ? "> " : "   ") + (i + 1) + ". " + MENU[i]);
            }
            line();
            data("Battery", "%.1f V", batteryVoltage());
            poseTelemetry();
            if (a) {
                switch (selected) {
                    case 0:
                        motorDirections();
                        break;
                    case 1:
                        localizerTest();
                        break;
                    case 2:
                        characterize();
                        break;
                    case 3:
                        autoTune(false);
                        break;
                    case 4:
                        autoTune(true);
                        break;
                    default:
                        followPathFile();
                        break;
                }
                drive.setPowers(0, 0);
            }
            screen(RemoteState.SCREEN_MENU, "Blu Pathing Tuning", "up", "Up", "down", "Down", "a", "Open");
            shown.menu(MENU, selected);
        }
        drive.setPowers(0, 0);
    }

    // ---------------------------------------------------------------- 1. motor directions

    private void motorDirections() {
        remote.clearTrace();
        while (tick() && !b) {
            // Holding a button needs the gamepad, so the browser only gets Back here.
            screen(RemoteState.SCREEN_RUNNING, "Motor directions", "b", "Back");
            double power = 0.3;
            double left = gamepad1.dpad_left || gamepad1.y ? power : 0;
            double right = gamepad1.dpad_right || gamepad1.y ? power : 0;
            drive.setPowers(left, right);
            line("Motor directions  (B: back)");
            line("Put the robot on blocks or give it room.");
            line("Hold dpad LEFT: the LEFT side should drive FORWARD");
            line("Hold dpad RIGHT: the RIGHT side should drive FORWARD");
            line("Hold Y: both sides forward");
            line("If a side runs backward, flip its direction in Constants.");
            line("If the wrong side moves, swap the names in Constants.");
            data("Left", Arrays.toString(Constants.LEFT_MOTORS) + " " + Constants.LEFT_DIRECTION);
            data("Right", Arrays.toString(Constants.RIGHT_MOTORS) + " " + Constants.RIGHT_DIRECTION);
            data("Power", "left %.2f  right %.2f", left, right);
        }
    }

    // ---------------------------------------------------------------- 2. localizer

    private void localizerTest() {
        remote.clearTrace();
        while (tick() && !b) {
            screen(RemoteState.SCREEN_RUNNING, "Localizer", "x", "Zero the pose", "b", "Back");
            if (x) {
                localizer.setPose(new Pose(0, 0, 0));
            }
            // Left stick drives, right stick turns (push right = clockwise).
            drive.arcade(-gamepad1.left_stick_y * 0.6, -gamepad1.right_stick_x * 0.5);
            line("Localizer  (sticks: drive, X: zero the pose, B: back)");
            line("Drive FORWARD: x should go UP");
            line("Turn LEFT (counter-clockwise): heading should go UP");
            line("Push the robot sideways to its LEFT: y should go UP");
            line("If one is backwards, flip that pod's direction in Constants.");
            line("Then drive 48 in along a tape measure and check x reads 48.");
            poseTelemetry();
            data("Velocity", "vx %.1f  vy %.1f in/s  omega %.2f rad/s",
                    localizer.getVx(), localizer.getVy(), localizer.getOmega());
            data("Pinpoint", localizer.getDriver().getDeviceStatus());
        }
    }

    // ---------------------------------------------------------------- shared: run a tuner

    /** Shows the briefing until A (returns true) or B (returns false). */
    private boolean confirm(String title, String... lines) {
        while (tick()) {
            drive.setPowers(0, 0);
            screen(RemoteState.SCREEN_RUNNING, title, "a", "Start", "b", "Back");
            line(title);
            for (String line : lines) {
                line(line);
            }
            line();
            line("A: start   B: back   (Driver Station STOP aborts)");
            poseTelemetry();
            if (a) return true;
            if (b) return false;
        }
        return false;
    }

    /** Runs a tuner to completion. Returns false if B was pressed or the OpMode stopped. */
    private boolean run(Tuner tuner) {
        remote.clearTrace();
        while (tick()) {
            shown.buttons("b", "Stop");
            if (b) {
                drive.setPowers(0, 0);
                return false;
            }
            TunerOutput out = tuner.update(System.nanoTime(), localizer.getPose(),
                    new Velocity(localizer.getVx(), localizer.getVy(), localizer.getOmega()));
            drive.setPowers(out.left, out.right);
            for (String line : out.status.split("\n")) {
                line(line);
            }
            line("B: stop and go back");
            if (out.done) {
                return true;
            }
        }
        return false;
    }

    /** Shows result lines until B. */
    private void showResult(String... lines) {
        while (tick() && !b) {
            drive.setPowers(0, 0);
            shown.screen = RemoteState.SCREEN_DONE;
            shown.buttons("b", "Back");
            for (String line : lines) {
                for (String l : line.split("\n")) {
                    line(l);
                }
            }
            line();
            line("B: back to the menu");
        }
    }

    // ---------------------------------------------------------------- 3. characterization

    private void characterize() {
        if (!confirm("Characterize robot",
                "Measures static power, top speed, time constants and track width.",
                String.format("Needs %.0f in of clear floor STRAIGHT AHEAD and room to spin.", CHARACTERIZE_DISTANCE),
                "The robot creeps, then drives out and back at rising power, then spins.",
                "Takes about 90 seconds. Use a charged battery.")) {
            return;
        }
        Characterizer c = new Characterizer(Constants.defaultRobotProfile());
        c.distanceBudget = CHARACTERIZE_DISTANCE;
        c.batteryVoltage = batteryVoltage();
        if (!run(c)) {
            return;
        }
        RobotProfile profile = c.getProfile();
        String saved;
        try {
            profile.save(Constants.ROBOT_FILE);
            saved = "Saved to " + Constants.ROBOT_FILE;
        } catch (Exception e) {
            saved = "COULD NOT SAVE: " + e.getMessage();
        }
        showResult(String.format("trackWidth  %.2f in", profile.trackWidth),
                String.format("vMax  %.1f in/s", profile.vMax),
                String.format("staticPower  %.3f  (turning %.3f)", profile.staticPower, c.getAngularStaticPower()),
                String.format("tau  %.3f s", profile.tau),
                String.format("tauCoast  %.3f s", profile.tauCoast),
                String.valueOf(profile.measured.get("notes")),
                saved,
                "Import robot.json into the Blu Pathing visualizer.");
    }

    // ---------------------------------------------------------------- 4 + 5. auto tuner

    private void autoTune(boolean pathTracking) {
        boolean haveProfile = Constants.ROBOT_FILE.exists();
        boolean modelSeed = haveProfile && !pathTracking && !Constants.FOLLOWER_FILE.exists();
        // X toggles between starting from the current gains and from gains computed from robot.json.
        while (true) {
            if (!tick()) return;
            drive.setPowers(0, 0);
            if (haveProfile && !pathTracking) {
                screen(RemoteState.SCREEN_RUNNING, "Tune PD gains", "a", "Start", "b", "Back", "x", "Change start gains");
            } else {
                screen(RemoteState.SCREEN_RUNNING, pathTracking ? "Tune path tracking" : "Tune PD gains", "a", "Start", "b", "Back");
            }
            line(pathTracking ? "Tune path tracking (kCTE, lookahead)" : "Tune PD gains (linear, then heading)");
            if (pathTracking) {
                line(String.format("Drives an S-curve %.0f in ahead and 14 in to the LEFT, and back in reverse.", TUNE_STEP_DISTANCE));
            } else {
                line(String.format("Shuttles %.0f in STRAIGHT AHEAD and back, then turns 90 deg left and back.", TUNE_STEP_DISTANCE));
            }
            line("Repeats with different gains and keeps the best. Takes a few minutes.");
            if (!pathTracking) {
                data("Start from (X to change)", modelSeed ? "gains computed from robot.json"
                        : Constants.FOLLOWER_FILE.exists() ? "follower.json" : "gains in Constants");
                if (!haveProfile) {
                    line("No robot.json yet: run the characterization first for a better start.");
                }
            }
            line();
            line("A: start   B: back   (Driver Station STOP aborts)");
            if (x && haveProfile && !pathTracking) modelSeed = !modelSeed;
            if (b) return;
            if (a) break;
        }

        FollowerConfig start = Constants.followerConfig();
        if (modelSeed) {
            start = AutoTuner.modelGains(start, Constants.robotProfile());
        }
        AutoTuner tuner = new AutoTuner(start);
        tuner.stepDistance = TUNE_STEP_DISTANCE;
        tuner.tuneLinear = !pathTracking;
        tuner.tuneHeading = !pathTracking;
        tuner.tunePath = pathTracking;
        boolean finished = run(tuner);
        if (!opModeIsActive()) {
            return;
        }
        FollowerConfig best = tuner.getConfig();
        String saved;
        if (finished || tuner.getTrials() > 0) {
            try {
                best.save(Constants.FOLLOWER_FILE);
                saved = "Saved to " + Constants.FOLLOWER_FILE;
            } catch (Exception e) {
                saved = "COULD NOT SAVE: " + e.getMessage();
            }
        } else {
            saved = "Stopped before the first trial finished: nothing saved.";
        }
        showResult(finished ? "Auto tune finished" : "Auto tune stopped early (best gains so far)",
                String.format("pLinear %.4f   dLinear %.4f   kSLinear %.3f", best.pLinear, best.dLinear, best.kSLinear),
                String.format("pHeading %.4f   dHeading %.4f   kSHeading %.3f", best.pHeading, best.dHeading, best.kSHeading),
                String.format("kCTE %.4f   lookahead %.1f", best.kCTE, best.lookahead),
                "Cost first -> best: " + costs(tuner),
                saved);
    }

    private static String costs(AutoTuner t) {
        String[] names = {"linear", "heading", "path"};
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 3; i++) {
            if (!Double.isNaN(t.getInitialCosts()[i])) {
                sb.append(String.format("%s %.2f -> %.2f  ", names[i], t.getInitialCosts()[i], t.getBestCosts()[i]));
            }
        }
        return sb.toString();
    }

    // ---------------------------------------------------------------- 6. follow a path file

    private void followPathFile() {
        File[] files = Constants.PATHS_DIR.listFiles();
        int count = 0;
        if (files != null) {
            Arrays.sort(files);
            for (File f : files) {
                if (f.getName().endsWith(".path.json")) {
                    files[count++] = f;
                }
            }
        }
        if (count == 0) {
            shown.title = "Follow a path file";
            showResult("No *.path.json files in " + Constants.PATHS_DIR,
                    "Export a path from the Blu Pathing visualizer and copy it there",
                    "(Android Studio Device Explorer, or adb push).");
            return;
        }
        int selected = 0;
        boolean log = true;
        boolean mirror = false;
        while (true) {
            if (!tick()) return;
            drive.setPowers(0, 0);
            if (up) selected = (selected + count - 1) % count;
            if (down) selected = (selected + 1) % count;
            if (x) log = !log;
            if (y) mirror = !mirror;
            screen(RemoteState.SCREEN_RUNNING, "Follow a path file", "up", "Up", "down", "Down", "a", "Run", "b", "Back",
                    "x", log ? "Turn logging off" : "Turn logging on", "y", mirror ? "Turn mirror off" : "Turn mirror on");
            line("Follow a path file  (dpad: choose, A: run, B: back)");
            for (int i = 0; i < count; i++) {
                line((i == selected ? "> " : "   ") + files[i].getName());
            }
            data("Log to logs/ (X)", log ? "on" : "off");
            data("Mirror for the other alliance (Y)", mirror ? "on" : "off");
            line("Place the robot on the path's start pose before pressing A.");
            if (b) return;
            if (a) break;
        }

        File file = files[selected];
        PathChain chain;
        try {
            chain = PathChain.load(file);
        } catch (Exception e) {
            showResult("Could not read " + file.getName(), String.valueOf(e.getMessage()));
            return;
        }
        if (mirror) {
            chain = chain.mirrored();
        }
        if (chain.getStartPose() != null) {
            localizer.setPose(chain.getStartPose());
        }
        Follower follower = new Follower(Constants.followerConfig(), drive, localizer);
        FollowerLogger logger = null;
        String logName = "off";
        if (log) {
            try {
                String base = file.getName().replace(".path.json", "");
                File logFile = FollowerLogger.timestampedFile(Constants.LOGS_DIR, base);
                logger = FollowerLogger.toFile(logFile, "Blu Pathing follower log", "path: " + file.getName() + (mirror ? " (mirrored)" : ""),
                        String.format("battery: %.2f V", batteryVoltage()));
                follower.setLogger(logger);
                logName = logFile.getName();
            } catch (Exception e) {
                logName = "failed: " + e.getMessage();
            }
        }

        // Named events and conditions in the file have nothing bound here: events do nothing and
        // waitUntil segments run to their timeout.
        follower.follow(chain);
        shown.path(chain);
        remote.clearTrace();
        long startNanos = System.nanoTime();
        double seconds = 0;
        while (opModeIsActive() && follower.isBusy()) {
            readButtons();
            if (b) break;
            follower.update();
            seconds = (System.nanoTime() - startNanos) / 1e9;
            shown.buttons("b", "Stop");
            line("Following " + file.getName() + "  (B: stop)");
            data("Segment", "%d / %d", follower.getSegmentIndex() + 1, chain.size());
            data("Time", "%.2f s", seconds);
            Pose p = follower.getPose();
            data("Pose", "x %.1f  y %.1f  heading %.1f deg", p.x, p.y, p.getHeadingDegrees());
            data("Remaining", "%.1f in", follower.getDistRemaining());
            data("Power", "left %.2f  right %.2f", follower.getLeftPower(), follower.getRightPower());
            show();
        }
        boolean finished = !follower.isBusy();
        follower.stop();
        if (logger != null) {
            logger.close();
        }
        Pose end = follower.getPose();
        showResult(finished ? "Path finished" : "Path stopped",
                String.format("Time %.2f s", seconds),
                String.format("End pose  x %.1f  y %.1f  heading %.1f deg", end.x, end.y, end.getHeadingDegrees()),
                "Log: " + logName,
                log ? "Open the log in the Blu Pathing visualizer to replay it." : "");
        shown.path = null;
    }
}
