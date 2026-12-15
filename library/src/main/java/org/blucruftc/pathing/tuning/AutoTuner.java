package org.blucruftc.pathing.tuning;

import org.blucruftc.pathing.Direction;
import org.blucruftc.pathing.Follower;
import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.MathUtil;
import org.blucruftc.pathing.PathBuilder;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.Velocity;
import org.blucruftc.pathing.hardware.Localizer;
import org.blucruftc.pathing.hardware.TankDrive;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.LongSupplier;

/**
 * Automatic PD tuner. It starts from gains computed from the measured robot profile
 * ({@link #modelGains}) and refines them on the robot with coordinate descent ({@link Twiddle}).
 * Every trial runs through the real {@link Follower} with the normal segment timeout.
 *
 * <ol>
 *   <li><b>Linear</b> (pLinear, dLinear): 2-point paths of {@link #stepDistance} forward then
 *       back, so the robot shuttles in place. Cost = settle time + overshoot + final error.</li>
 *   <li><b>Heading</b> (pHeading, dHeading): turnTo steps of +{@link #turnStepDeg} and back.</li>
 *   <li><b>Path tracking</b> (kCTE, lookahead), optional: an S-curve out and back in reverse.
 *       Cost = time + mean distance off the path + final error.</li>
 * </ol>
 *
 * The robot needs {@link #stepDistance} inches of clear floor ahead of where it starts (and about
 * 16 in to its left for the S-curve). There are no built-in limits beyond the routine itself:
 * stop the OpMode to abort.
 */
public final class AutoTuner implements Tuner {
    // ---------------------------------------------------------------- parameters (set before the first update)

    /** Length of the linear step moves (in). */
    public double stepDistance = 48;
    /** Size of the heading steps (deg). */
    public double turnStepDeg = 90;
    public boolean tuneLinear = true;
    public boolean tuneHeading = true;
    public boolean tunePath = false;
    /** Passes of coordinate descent over each pair of gains. */
    public int maxRounds = 3;
    /** Stop a stage early once every step is below this fraction of its gain. */
    public double tolerance = 0.04;
    /** First twiddle step as a fraction of each gain. */
    public double initialStep = 0.25;
    /** Timeout of every trial segment (ms); the builder's normal default. */
    public double timeoutMs = 5000;

    /** Cost weights: seconds until at rest. */
    public double timeWeight = 1.0;
    /** Cost per inch of overshoot past the target. */
    public double overshootWeight = 0.5;
    /** Cost per inch of final error at rest. */
    public double errorWeight = 0.5;
    /** Cost per degree of heading overshoot. */
    public double headingOvershootWeight = 0.05;
    /** Cost per degree of final heading error at rest. */
    public double headingErrorWeight = 0.05;
    /** Cost per inch of mean distance off the path on the S-curve. */
    public double cteWeight = 2.0;

    /** At rest = below these speeds for {@link #restSeconds}. */
    public double restSpeed = 0.5;
    public double restOmega = 0.07;
    public double restSeconds = 0.25;

    // ---------------------------------------------------------------- internals

    private enum Stage {LINEAR, HEADING, PATH}

    private final FollowerConfig config;
    private final Follower follower;
    private Pose pose = new Pose(0, 0, 0);
    private Velocity velocity = new Velocity(0, 0, 0);
    private long now;
    private double outLeft, outRight;

    private final List<Stage> stages = new ArrayList<Stage>();
    private int stageIndex = -1;
    private Twiddle twiddle;
    private boolean done;
    private String status = "starting";

    private Pose origin;
    private Pose frameOrigin;
    private double frameRotation;
    private Point pointA, pointB;
    private Point[] curve;

    // ---- trial state
    private int move;               // 0 = out, 1 = back
    private boolean settling;
    private long moveStart;
    private long restSince;
    private double costSum;
    private double overshoot;
    private double cteSum;
    private int cteCount;
    private double turnTarget;
    private double turnSign;
    private Point target, from;

    // ---- results
    private final double[] initialCost = {Double.NaN, Double.NaN, Double.NaN};
    private final double[] bestCost = {Double.NaN, Double.NaN, Double.NaN};
    private int trials;

    /**
     * @param start the config to tune; a copy is refined and returned by {@link #getConfig()}.
     *              Use {@link #modelGains} first to seed it from a measured robot profile.
     */
    public AutoTuner(FollowerConfig start) {
        this.config = start.copy();
        Localizer localizer = new Localizer() {
            @Override
            public void update() {
            }

            @Override
            public Pose getPose() {
                return pose;
            }

            @Override
            public double getVx() {
                return velocity.vx;
            }

            @Override
            public double getVy() {
                return velocity.vy;
            }

            @Override
            public double getOmega() {
                return velocity.omega;
            }

            @Override
            public void setPose(Pose p) {
            }
        };
        TankDrive drive = new TankDrive() {
            @Override
            public void setPowers(double left, double right) {
                outLeft = left;
                outRight = right;
            }
        };
        follower = new Follower(config, drive, localizer).setClock(new LongSupplier() {
            @Override
            public long getAsLong() {
                return now;
            }
        });
    }

    /**
     * Model-based starting gains from a measured robot profile.
     *
     * <p>Each side is modelled as a first-order lag: speed settles at {@code K * (power - static)}
     * with time constant {@code tau}, where {@code K = vMax / (1 - staticPower)}. With the
     * follower's PD on distance remaining the closed loop is second order:
     * {@code tau*d'' + (1 + K*D)*d' + K*P*d = 0}. The gains place its natural frequency at
     * 0.6 / tau with a damping ratio of 1.2 (linear) and at 1.0 / tau with damping 1.0 (heading,
     * where {@code K} becomes {@code 2K / trackWidth} rad/s per power and the error is in degrees).
     * The static feedforwards are set to the measured static powers.
     *
     * @param base                the config to start from (not modified)
     * @param angularStaticPower  measured turning static power, or NaN to use the profile's staticPower
     */
    public static FollowerConfig modelGains(FollowerConfig base, RobotProfile profile, double angularStaticPower) {
        FollowerConfig c = base.copy();
        double k = profile.vMax / (1 - profile.staticPower);
        double tau = profile.tau;
        c.pLinear = 0.36 / (k * tau);
        c.dLinear = 0.44 / k;
        c.kSLinear = profile.staticPower;
        double kh = 2 * k / profile.trackWidth;
        c.pHeading = 1.0 / (57.2958 * kh * tau);
        c.dHeading = 1.0 / kh;
        c.kSHeading = Double.isNaN(angularStaticPower) || angularStaticPower <= 0 ? profile.staticPower : angularStaticPower;
        return c;
    }

    /** {@link #modelGains} reading the angular static power from the profile's "measured" block if present. */
    public static FollowerConfig modelGains(FollowerConfig base, RobotProfile profile) {
        double angular = Double.NaN;
        if (profile.measured != null && profile.measured.get("angularStaticPower") instanceof Number) {
            angular = ((Number) profile.measured.get("angularStaticPower")).doubleValue();
        }
        return modelGains(base, profile, angular);
    }

    @Override
    public boolean isDone() {
        return done;
    }

    @Override
    public TunerOutput update(long timeNanos, Pose p, Velocity v) {
        now = timeNanos;
        if (done) {
            return new TunerOutput(0, 0, status, true);
        }
        if (stageIndex < 0) {
            frameOrigin = p;
            frameRotation = Math.PI / 2 - p.heading;
        }
        // Work in a "tuning frame": the robot starts at (0, 0) facing +y (90 deg). The controller
        // is otherwise frame-independent, but its end-of-path tangent blend does plain arithmetic
        // on angles and misbehaves when the final tangent is near +/-180 deg (see PurePursuit).
        // Facing +y keeps both the out and the back moves away from that, wherever the robot
        // really is on the field, so the trials measure the gains and not that quirk.
        double c0 = Math.cos(frameRotation), s0 = Math.sin(frameRotation);
        double rx = p.x - frameOrigin.x, ry = p.y - frameOrigin.y;
        pose = new Pose(rx * c0 - ry * s0, rx * s0 + ry * c0, MathUtil.wrapPi(p.heading + frameRotation));
        velocity = new Velocity(v.vx * c0 - v.vy * s0, v.vx * s0 + v.vy * c0, v.omega);
        if (stageIndex < 0) {
            begin();
            if (done) {
                return new TunerOutput(0, 0, status, true);
            }
        }

        if (settling) {
            track();
            boolean still = v.speed() < restSpeed && Math.abs(v.omega) < restOmega;
            if (!still) {
                restSince = -1;
            } else if (restSince < 0) {
                restSince = now;
            }
            if (restSince >= 0 && (now - restSince) / 1e9 >= restSeconds) {
                finishMove();
                if (done) {
                    return new TunerOutput(0, 0, status, true);
                }
            } else {
                return new TunerOutput(0, 0, statusText(), false);
            }
        }

        outLeft = 0;
        outRight = 0;
        follower.update();
        track();
        if (!follower.isBusy()) {
            settling = true;
            restSince = -1;
            outLeft = 0;
            outRight = 0;
        }
        return new TunerOutput(outLeft, outRight, statusText(), false);
    }

    private void begin() {
        origin = pose;
        double c = Math.cos(origin.heading), s = Math.sin(origin.heading);
        pointA = new Point(origin.x, origin.y);
        pointB = new Point(origin.x + stepDistance * c, origin.y + stepDistance * s);
        // S-curve in the robot's starting frame: forward, jog left, forward.
        double[][] local = {{0, 0}, {stepDistance / 3, 0}, {stepDistance * 2 / 3, 14}, {stepDistance, 14}};
        curve = new Point[local.length];
        for (int i = 0; i < local.length; i++) {
            curve[i] = new Point(origin.x + local[i][0] * c - local[i][1] * s, origin.y + local[i][0] * s + local[i][1] * c);
        }
        if (tuneLinear) stages.add(Stage.LINEAR);
        if (tuneHeading) stages.add(Stage.HEADING);
        if (tunePath) stages.add(Stage.PATH);
        stageIndex = 0;
        if (stages.isEmpty()) {
            done = true;
            status = "Nothing to tune";
            return;
        }
        startStage();
    }

    private void startStage() {
        double[] start;
        double[] lo, hi, minStep;
        switch (stages.get(stageIndex)) {
            case LINEAR:
                start = new double[]{config.pLinear, config.dLinear};
                lo = new double[]{0.001, 0};
                hi = new double[]{1, 1};
                minStep = new double[]{0.002, 0.001};
                break;
            case HEADING:
                start = new double[]{config.pHeading, config.dHeading};
                lo = new double[]{0.001, 0};
                hi = new double[]{1, 5};
                minStep = new double[]{0.001, 0.01};
                break;
            default:
                start = new double[]{config.kCTE, config.lookahead};
                lo = new double[]{0, Math.max(4, config.minLookahead + 1)};
                hi = new double[]{0.2, 30};
                minStep = new double[]{0.002, 1};
                break;
        }
        double[] step = new double[start.length];
        for (int i = 0; i < start.length; i++) {
            step[i] = Math.max(minStep[i], Math.abs(start[i]) * initialStep);
        }
        twiddle = new Twiddle(start, step, lo, hi, maxRounds, tolerance);
        startTrial();
    }

    private void apply(double[] p) {
        switch (stages.get(stageIndex)) {
            case LINEAR:
                config.pLinear = p[0];
                config.dLinear = p[1];
                break;
            case HEADING:
                config.pHeading = p[0];
                config.dHeading = p[1];
                break;
            default:
                config.kCTE = p[0];
                config.lookahead = p[1];
                break;
        }
    }

    private void startTrial() {
        apply(twiddle.current());
        move = 0;
        costSum = 0;
        startMove();
    }

    private void startMove() {
        settling = false;
        moveStart = now;
        overshoot = 0;
        cteSum = 0;
        cteCount = 0;
        PathChain chain;
        switch (stages.get(stageIndex)) {
            case LINEAR:
                from = move == 0 ? pointA : pointB;
                target = move == 0 ? pointB : pointA;
                chain = new PathBuilder().follow(move == 0 ? Direction.FORWARD : Direction.REVERSE, from, target)
                        .timeout(timeoutMs).build();
                break;
            case HEADING:
                turnTarget = Math.toDegrees(origin.heading) + (move == 0 ? turnStepDeg : 0);
                turnSign = MathUtil.sgn(MathUtil.wrap180(turnTarget - Math.toDegrees(pose.heading)));
                chain = new PathBuilder().turnTo(turnTarget).timeout(timeoutMs).build();
                break;
            default: {
                Point[] pts = curve.clone();
                if (move == 1) {
                    for (int i = 0; i < pts.length; i++) {
                        pts[i] = curve[curve.length - 1 - i];
                    }
                }
                target = pts[pts.length - 1];
                chain = new PathBuilder().follow(move == 0 ? Direction.FORWARD : Direction.REVERSE, pts)
                        .timeout(timeoutMs).build();
                break;
            }
        }
        follower.follow(chain);
    }

    /** Per-tick measurements while a move runs and while the robot settles after it. */
    private void track() {
        switch (stages.get(stageIndex)) {
            case LINEAR: {
                double len = MathUtil.dist(from, target);
                double along = ((pose.x - from.x) * (target.x - from.x) + (pose.y - from.y) * (target.y - from.y)) / len;
                overshoot = Math.max(overshoot, along - len);
                break;
            }
            case HEADING: {
                double e = MathUtil.wrap180(turnTarget - Math.toDegrees(pose.heading));
                overshoot = Math.max(overshoot, -turnSign * e);
                break;
            }
            default:
                if (follower.isBusy()) {
                    // True distance to the polyline, not the controller's own cte term (which is
                    // measured against whichever segment the goal point is on).
                    cteSum += MathUtil.distanceToPath(new Point(pose.x, pose.y), curve);
                    cteCount++;
                }
                break;
        }
    }

    private void finishMove() {
        double seconds = (restSince - moveStart) / 1e9;
        double cost;
        switch (stages.get(stageIndex)) {
            case LINEAR:
                cost = timeWeight * seconds + overshootWeight * overshoot
                        + errorWeight * MathUtil.dist(new Point(pose.x, pose.y), target);
                break;
            case HEADING:
                cost = timeWeight * seconds + headingOvershootWeight * overshoot
                        + headingErrorWeight * Math.abs(MathUtil.wrap180(turnTarget - Math.toDegrees(pose.heading)));
                break;
            default:
                cost = timeWeight * seconds + cteWeight * (cteCount > 0 ? cteSum / cteCount : 0)
                        + errorWeight * MathUtil.dist(new Point(pose.x, pose.y), target);
                break;
        }
        costSum += cost;
        if (move == 0) {
            move = 1;
            startMove();
            return;
        }
        // Both moves done: one cost for this set of gains.
        trials++;
        int stage = stages.get(stageIndex).ordinal();
        twiddle.report(costSum / 2);
        initialCost[stage] = twiddle.getInitialCost();
        bestCost[stage] = twiddle.getBestCost();
        if (twiddle.isDone()) {
            apply(twiddle.best());
            stageIndex++;
            if (stageIndex >= stages.size()) {
                stageIndex = stages.size() - 1;
                done = true;
                settling = false;
                status = "Auto tune done after " + trials + " trials\n" + gainsText();
                return;
            }
            startStage();
        } else {
            startTrial();
        }
    }

    private String gainsText() {
        return String.format(Locale.US,
                "pLinear %.4f  dLinear %.4f  kS %.3f\npHeading %.4f  dHeading %.4f  kS %.3f\nkCTE %.4f  lookahead %.1f",
                config.pLinear, config.dLinear, config.kSLinear, config.pHeading, config.dHeading, config.kSHeading,
                config.kCTE, config.lookahead);
    }

    private String statusText() {
        Stage st = stages.get(stageIndex);
        String what = st == Stage.LINEAR ? "linear" : st == Stage.HEADING ? "heading" : "path tracking";
        return String.format(Locale.US, "Auto tune: %s (stage %d/%d), trial %d, round %d/%d, %s%s\nbest cost %.3f (first %.3f)\n%s",
                what, stageIndex + 1, stages.size(), twiddle.getEvaluations() + 1, Math.min(twiddle.getRound() + 1, maxRounds), maxRounds,
                move == 0 ? "out" : "back", settling ? " (settling)" : "",
                twiddle.getBestCost(), twiddle.getInitialCost(), gainsText());
    }

    // ---------------------------------------------------------------- results

    /** The tuned config so far (final once {@link #isDone()}); save it with {@link FollowerConfig#save}. */
    public FollowerConfig getConfig() {
        FollowerConfig c = config.copy();
        if (twiddle != null && !done) {
            // Mid-run, report the best gains found so far rather than the ones on trial.
            double[] trial = twiddle.current();
            apply(twiddle.best());
            c = config.copy();
            apply(trial);
        }
        return c;
    }

    /** Cost of the starting gains for the linear, heading and path stages (NaN if a stage did not run). */
    public double[] getInitialCosts() {
        return initialCost.clone();
    }

    /** Best cost found for the linear, heading and path stages. */
    public double[] getBestCosts() {
        return bestCost.clone();
    }

    public int getTrials() {
        return trials;
    }
}
