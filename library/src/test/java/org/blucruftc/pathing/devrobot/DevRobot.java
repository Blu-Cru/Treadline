package org.blucruftc.pathing.devrobot;

import org.blucruftc.pathing.Follower;
import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.FollowerLogger;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.Velocity;
import org.blucruftc.pathing.remote.RemoteApi;
import org.blucruftc.pathing.remote.RemoteCommand;
import org.blucruftc.pathing.remote.RemoteLink;
import org.blucruftc.pathing.remote.RemoteState;
import org.blucruftc.pathing.sim.SimLocalizer;
import org.blucruftc.pathing.sim.SimTankDrive;
import org.blucruftc.pathing.sim.Simulation;
import org.blucruftc.pathing.tuning.AutoTuner;
import org.blucruftc.pathing.tuning.Characterizer;
import org.blucruftc.pathing.tuning.Tuner;
import org.blucruftc.pathing.tuning.TunerOutput;

import java.io.File;
import java.net.BindException;
import java.util.Arrays;

/**
 * The dev robot: a desktop stand-in for a real robot running the "Blu Pathing Tuning" OpMode, for
 * testing the browser connection with no hardware (spec section 8.1). Start it with
 * {@code ./gradlew devRobot} in {@code library/}.
 *
 * <p>It runs the simulated robot in real time and walks the same menu as the quickstart's
 * {@code Tuning.java}, with the same screens, button labels and tuners, publishing to
 * {@link RemoteLink} every control tick. Buttons come only from the browser. This file is a copy
 * of that OpMode with the hardware swapped for the simulator; keep the two in step.
 */
public final class DevRobot {
    private static final String OP_MODE = "Blu Pathing Tuning";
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
    /** Where the simulated robot sits when the OpMode starts. */
    private static final Pose START = new Pose(-48, 0, 0);

    // ---- files (the same layout as /sdcard/FIRST/blucru-pathing on a robot)
    private final File dir;
    private final File pathsDir;
    private final File logsDir;
    private final File followerFile;
    private final File robotFile;

    // ---- the simulated robot
    private final Simulation sim;
    private final SimTankDrive drive;
    private final SimLocalizer localizer;
    /** Simulated seconds per real second. */
    private final double speed;
    private long nextTickNanos;

    // ---- stands in for the Driver Station's START and STOP (see DevServer's /blupathing/dev/)
    private volatile boolean active = true;

    // ---- browser connection
    private final RemoteLink remote = RemoteLink.get();
    private final RemoteState shown = new RemoteState(OP_MODE);
    private int remoteSelect = -1;
    private long traceStartMs;

    private boolean a, b, x, y, up, down;

    DevRobot(File dir, double speed) {
        this.dir = dir;
        this.pathsDir = new File(dir, RemoteApi.PATHS_DIR);
        this.logsDir = new File(dir, RemoteApi.LOGS_DIR);
        this.followerFile = new File(dir, RemoteApi.FOLLOWER_FILE);
        this.robotFile = new File(dir, RemoteApi.ROBOT_FILE);
        this.speed = speed;
        this.sim = new Simulation(RobotProfile.defaults(), START);
        this.drive = sim.drive;
        this.localizer = sim.localizer;
    }

    // ---------------------------------------------------------------- Constants stand-ins

    private RobotProfile defaultRobotProfile() {
        RobotProfile p = RobotProfile.defaults();
        p.name = "dev robot";
        return p;
    }

    private RobotProfile robotProfile() {
        if (robotFile.exists()) {
            try {
                return RobotProfile.load(robotFile);
            } catch (Exception e) {
                // Unreadable file: fall back to the default profile.
            }
        }
        return defaultRobotProfile();
    }

    private FollowerConfig followerConfig() {
        if (followerFile.exists()) {
            try {
                return FollowerConfig.load(followerFile);
            } catch (Exception e) {
                // Unreadable file: fall back to the default gains.
            }
        }
        return FollowerConfig.defaults();
    }

    private double batteryVoltage() {
        return sim.profile.voltage;
    }

    // ---------------------------------------------------------------- OpMode stand-ins

    void setActive(boolean active) {
        this.active = active;
    }

    boolean isActive() {
        return active;
    }

    private boolean opModeIsActive() {
        return active;
    }

    /** Stands in for telemetry.addLine: the line goes to the browser. */
    private void line(String text) {
        shown.line(text);
    }

    private void line() {
        shown.line("");
    }

    /** Stands in for telemetry.addData, which the Driver Station shows as "caption : value". */
    private void data(String caption, String format, Object... args) {
        shown.line(caption + " : " + String.format(format, args));
    }

    private void data(String caption, Object value) {
        shown.line(caption + " : " + value);
    }

    /** Sets what the browser is told about this screen: its kind, title and usable buttons. */
    private void screen(String screen, String title, String... buttons) {
        shown.screen(screen, title).buttons(buttons);
    }

    private void newTrace() {
        remote.clearTrace();
        traceStartMs = sim.getTimeMs();
    }

    /**
     * Ends a control tick: publishes the screen and a trace sample (where the real OpMode calls
     * telemetry.update()), then lets one loop period pass for the simulated robot, in real time.
     */
    private void show() {
        Pose p = localizer.getPose();
        shown.pose = p;
        remote.publish(shown);
        remote.trace(sim.getTimeMs() - traceStartMs, p, drive.left, drive.right,
                Math.hypot(localizer.getVx(), localizer.getVy()));
        shown.clearLines();

        sim.stepPhysics();
        long period = (long) (sim.getLoopMs() * 1e6 / speed);
        long now = System.nanoTime();
        nextTickNanos += period;
        if (nextTickNanos < now - 50 * period) {
            nextTickNanos = now;        // fell far behind (laptop slept): do not race to catch up
        }
        long wait = nextTickNanos - now;
        if (wait > 0) {
            try {
                Thread.sleep(wait / 1000000L, (int) (wait % 1000000L));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                active = false;
            }
        }
    }

    /** There is no gamepad: button presses come from the browser. */
    private void readButtons() {
        a = b = x = y = up = down = false;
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

    /** Shows the screen, reads the buttons and localizer; false once the OpMode should stop. */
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

    /** Runs the OpMode over and over: each run lasts until it is stopped, then waits for a start. */
    void runForever() {
        while (!Thread.currentThread().isInterrupted()) {
            if (!active) {
                try {
                    Thread.sleep(50);
                } catch (InterruptedException e) {
                    return;
                }
                continue;
            }
            runOpMode();
        }
    }

    private void runOpMode() {
        sim.sim.reset(START);
        drive.setPowers(0, 0);
        localizer.update();
        nextTickNanos = System.nanoTime();
        shown.path = null;
        shown.clearLines();
        screen(RemoteState.SCREEN_MENU, OP_MODE);
        shown.menu(MENU, 0);
        remote.clearCommands();
        newTrace();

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
            screen(RemoteState.SCREEN_MENU, OP_MODE, "up", "Up", "down", "Down", "a", "Open");
            shown.menu(MENU, selected);
        }
        drive.setPowers(0, 0);
    }

    // ---------------------------------------------------------------- 1. motor directions

    private void motorDirections() {
        newTrace();
        while (tick() && !b) {
            drive.setPowers(0, 0);
            screen(RemoteState.SCREEN_RUNNING, "Motor directions", "b", "Back");
            line("Motor directions  (B: back)");
            line("Put the robot on blocks or give it room.");
            line("Hold dpad LEFT: the LEFT side should drive FORWARD");
            line("Hold dpad RIGHT: the RIGHT side should drive FORWARD");
            line("Hold Y: both sides forward");
            line("If a side runs backward, flip its direction in Constants.");
            line("If the wrong side moves, swap the names in Constants.");
            line("Dev robot: this test needs a real robot and a gamepad to hold.");
            data("Power", "left %.2f  right %.2f", 0.0, 0.0);
        }
    }

    // ---------------------------------------------------------------- 2. localizer

    private void localizerTest() {
        newTrace();
        while (tick() && !b) {
            if (x) {
                localizer.setPose(new Pose(0, 0, 0));
            }
            drive.setPowers(0, 0);
            screen(RemoteState.SCREEN_RUNNING, "Localizer", "x", "Zero the pose", "b", "Back");
            line("Localizer  (sticks: drive, X: zero the pose, B: back)");
            line("Drive FORWARD: x should go UP");
            line("Turn LEFT (counter-clockwise): heading should go UP");
            line("Push the robot sideways to its LEFT: y should go UP");
            line("If one is backwards, flip that pod's direction in Constants.");
            line("Then drive 48 in along a tape measure and check x reads 48.");
            line("Dev robot: driving with the sticks needs a real robot and a gamepad.");
            poseTelemetry();
            data("Velocity", "vx %.1f  vy %.1f in/s  omega %.2f rad/s",
                    localizer.getVx(), localizer.getVy(), localizer.getOmega());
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
        newTrace();
        while (tick()) {
            if (b) {
                drive.setPowers(0, 0);
                return false;
            }
            TunerOutput out = tuner.update(sim.getTimeMs() * 1000000L, localizer.getPose(),
                    new Velocity(localizer.getVx(), localizer.getVy(), localizer.getOmega()));
            drive.setPowers(out.left, out.right);
            shown.buttons("b", "Stop");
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
        Characterizer c = new Characterizer(defaultRobotProfile());
        c.distanceBudget = CHARACTERIZE_DISTANCE;
        c.batteryVoltage = batteryVoltage();
        if (!run(c)) {
            return;
        }
        RobotProfile profile = c.getProfile();
        String saved;
        try {
            profile.save(robotFile);
            saved = "Saved to " + robotFile;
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
        String title = pathTracking ? "Tune path tracking" : "Tune PD gains";
        boolean haveProfile = robotFile.exists();
        boolean modelSeed = haveProfile && !pathTracking && !followerFile.exists();
        // X toggles between starting from the current gains and from gains computed from robot.json.
        while (true) {
            if (!tick()) return;
            drive.setPowers(0, 0);
            if (haveProfile && !pathTracking) {
                screen(RemoteState.SCREEN_RUNNING, title, "a", "Start", "b", "Back", "x", "Change start gains");
            } else {
                screen(RemoteState.SCREEN_RUNNING, title, "a", "Start", "b", "Back");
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
                        : followerFile.exists() ? "follower.json" : "gains in Constants");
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

        FollowerConfig start = followerConfig();
        if (modelSeed) {
            start = AutoTuner.modelGains(start, robotProfile());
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
                best.save(followerFile);
                saved = "Saved to " + followerFile;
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
        String title = "Follow a path file";
        File[] files = pathsDir.listFiles();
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
            shown.title = title;
            showResult("No *.path.json files in " + pathsDir,
                    "Send a path to the robot from the Blu Pathing visualizer,",
                    "or copy one into that folder.");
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
            screen(RemoteState.SCREEN_RUNNING, title, "up", "Up", "down", "Down", "a", "Run", "b", "Back",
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
        // Simulated mode: a waitUntil segment lasts its simMs, as in the visualizer's simulation.
        Follower follower = sim.newFollower(followerConfig());
        FollowerLogger logger = null;
        String logName = "off";
        if (log) {
            try {
                String base = file.getName().replace(".path.json", "");
                File logFile = FollowerLogger.timestampedFile(logsDir, base);
                logger = FollowerLogger.toFile(logFile, "Blu Pathing follower log", "path: " + file.getName() + (mirror ? " (mirrored)" : ""),
                        String.format("battery: %.2f V", batteryVoltage()));
                follower.setLogger(logger);
                logName = logFile.getName();
            } catch (Exception e) {
                logName = "failed: " + e.getMessage();
            }
        }

        follower.follow(chain);
        shown.path(chain);
        newTrace();
        long startMs = sim.getTimeMs();
        double seconds = 0;
        while (opModeIsActive() && follower.isBusy()) {
            readButtons();
            if (b) break;
            follower.update();
            seconds = (sim.getTimeMs() - startMs) / 1e3;
            screen(RemoteState.SCREEN_RUNNING, title, "b", "Stop");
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

    // ---------------------------------------------------------------- main

    /** Arguments: port, speed multiplier, data folder, visualizer folder. */
    public static void main(String[] args) throws Exception {
        int port = args.length > 0 ? Integer.parseInt(args[0]) : 8080;
        double speed = args.length > 1 ? Double.parseDouble(args[1]) : 1.0;
        File dir = new File(args.length > 2 ? args[2] : "build/dev-robot").getAbsoluteFile();
        File visualizer = new File(args.length > 3 ? args[3] : "../visualizer").getAbsoluteFile();
        if (!(speed > 0)) {
            System.err.println("speed must be more than 0 (1 is real time).");
            System.exit(2);
        }
        new File(dir, RemoteApi.PATHS_DIR).mkdirs();
        new File(dir, RemoteApi.LOGS_DIR).mkdirs();

        final DevRobot robot = new DevRobot(dir, speed);
        DevServer server;
        try {
            server = new DevServer(port, new RemoteApi(RemoteLink.get(), dir, true), visualizer, robot);
        } catch (BindException e) {
            System.err.println("Port " + port + " is already in use. Stop whatever is using it, or pick another:");
            System.err.println("    ./gradlew devRobot -Pport=8090");
            System.exit(1);
            return;
        }
        server.start();

        System.out.println();
        System.out.println("Blu Pathing dev robot is running (simulated robot" + (speed == 1 ? ", real time" : ", " + speed + "x speed") + ").");
        System.out.println("  Open        http://127.0.0.1:" + port + "/blupathing/");
        System.out.println("  API         http://127.0.0.1:" + port + RemoteApi.BASE_PATH + "info");
        System.out.println("  Files in    " + dir);
        System.out.println("  Visualizer  " + visualizer + (new File(visualizer, "index.html").isFile() ? "" : "  (index.html NOT FOUND)"));
        System.out.println("  The \"Blu Pathing Tuning\" OpMode is started. To act as the Driver Station:");
        System.out.println("    curl -X POST http://127.0.0.1:" + port + "/blupathing/dev/stop     (STOP: the API then reports idle)");
        System.out.println("    curl -X POST http://127.0.0.1:" + port + "/blupathing/dev/start    (INIT + START)");
        System.out.println("  Press Ctrl+C to quit.");
        System.out.println();

        robot.runForever();
    }
}
