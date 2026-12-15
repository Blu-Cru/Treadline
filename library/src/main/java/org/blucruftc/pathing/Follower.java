package org.blucruftc.pathing;

import org.blucruftc.pathing.hardware.Localizer;
import org.blucruftc.pathing.hardware.TankDrive;

import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;

/**
 * Runs a {@link PathChain} on a tank drive (spec section 4.7).
 *
 * <pre>
 * Follower follower = new Follower(FollowerConfig.defaults(), tankDrive, localizer);
 * follower.follow(chain);
 * while (opModeIsActive() &amp;&amp; follower.isBusy()) {
 *     follower.update();
 * }
 * </pre>
 *
 * Each {@link #update()} reads the localizer, advances the chain at most one timed segment, and
 * writes wheel powers.
 */
public class Follower {
    private final FollowerConfig baseConfig;
    private final TankDrive drive;
    private final Localizer localizer;
    private final PurePursuit pp = new PurePursuit();

    private LongSupplier clock = new LongSupplier() {
        @Override
        public long getAsLong() {
            return System.nanoTime();
        }
    };
    private boolean simulated = false;
    private boolean useChainConfig = true;
    private FollowerLogger logger;

    // ---- chain state
    private PathChain chain;
    private FollowerConfig config;
    private List<Segment> segments;
    private int index;
    private boolean busy;
    private boolean started;
    private long segmentStartNanos;
    private long nowNanos;
    private boolean[] markerFired;
    private double pathLength;
    private double turnTargetDeg;

    // ---- last tick
    private Pose pose = new Pose(0, 0, 0);
    private double vx, vy, omega;
    private double left, right, linear, rot;
    private Point goal;
    private double distRemaining, lookahead, cte, progress;
    private boolean reverse;

    public Follower(FollowerConfig config, TankDrive drive, Localizer localizer) {
        this.baseConfig = config;
        this.config = config;
        this.drive = drive;
        this.localizer = localizer;
    }

    // ---------------------------------------------------------------- setup

    /** Replaces the time source (nanoseconds). The simulator uses this; robots keep the default. */
    public Follower setClock(LongSupplier nanoClock) {
        this.clock = nanoClock;
        return this;
    }

    /**
     * In simulated mode a waitUntil segment ignores its condition and lasts its {@code simMs}.
     * Off by default.
     */
    public Follower setSimulated(boolean simulated) {
        this.simulated = simulated;
        return this;
    }

    /**
     * Whether a chain's "config" overrides (from a path file) are applied on top of this follower's
     * config while that chain runs. On by default.
     */
    public Follower setUseChainConfig(boolean use) {
        this.useChainConfig = use;
        return this;
    }

    /** Logs one CSV row per update while a chain is running. Pass null to stop logging. */
    public Follower setLogger(FollowerLogger logger) {
        this.logger = logger;
        return this;
    }

    // ---------------------------------------------------------------- control

    /** Starts following a chain. The first segment starts on the next {@link #update()}. */
    public void follow(PathChain chain) {
        this.chain = chain;
        this.segments = chain.getSegments();
        if (useChainConfig && chain.getConfigOverrides() != null) {
            config = baseConfig.copy().apply(chain.getConfigOverrides());
        } else {
            config = baseConfig;
        }
        index = 0;
        started = false;
        busy = true;
    }

    /** Stops the drive and abandons the current chain. */
    public void stop() {
        busy = false;
        clearOutputs();
        drive.setPowers(0, 0);
    }

    /** True from {@link #follow} until the chain has finished (or {@link #stop()} is called). */
    public boolean isBusy() {
        return busy;
    }

    /** One control loop: read the localizer, advance the chain, compute, write wheel powers. */
    public void update() {
        localizer.update();
        pose = localizer.getPose();
        vx = localizer.getVx();
        vy = localizer.getVy();
        omega = localizer.getOmega();
        if (!busy) {
            return;
        }
        nowNanos = clock.getAsLong();

        if (!started) {
            started = true;
            index = 0;
            enter();
        }
        if (busy) {
            Segment s = segments.get(index);
            boolean done = isDone(s);
            if (done || timedOut(s)) {
                if (done && s.type == Segment.Type.PATH) {
                    fireRemainingMarkers(s);
                }
                index++;
                enter();
            }
        }

        clearOutputs();
        if (busy) {
            compute(segments.get(index));
        }
        drive.setPowers(left, right);
        if (logger != null) {
            logger.log(this);
        }
    }

    // ---------------------------------------------------------------- chain logic

    private double elapsedMs() {
        return (nowNanos - segmentStartNanos) / 1e6;
    }

    /** Fires any events at the current index, then starts the next timed segment or finishes. */
    private void enter() {
        while (index < segments.size() && segments.get(index).type == Segment.Type.EVENT) {
            Segment e = segments.get(index);
            fire(e.name, e.action);
            index++;
        }
        if (index >= segments.size()) {
            busy = false;
            return;
        }
        Segment s = segments.get(index);
        segmentStartNanos = nowNanos;
        switch (s.type) {
            case PATH:
                pp.reset();
                markerFired = new boolean[s.markers.size()];
                pathLength = MathUtil.pathLength(s.points);
                break;
            case TURN:
                turnTargetDeg = s.heading;
                break;
            case TURN_TO_POINT:
                turnTargetDeg = Math.toDegrees(Math.atan2(s.y - pose.y, s.x - pose.x)) + (s.reverse ? 180 : 0);
                break;
            default:
                break;
        }
    }

    private void fire(String name, Runnable inline) {
        if (inline != null) {
            inline.run();
        }
        Runnable bound = chain.eventBinding(name);
        if (bound != null) {
            bound.run();
        }
    }

    private boolean isDone(Segment s) {
        switch (s.type) {
            case PATH: {
                Point end = s.points[s.points.length - 1];
                return MathUtil.dist(new Point(pose.x, pose.y), end) < config.endTolerance;
            }
            case TURN:
            case TURN_TO_POINT:
                return Math.abs(MathUtil.wrap180(turnTargetDeg - Math.toDegrees(pose.heading))) < config.headingTolerance;
            case WAIT:
                return elapsedMs() >= s.ms;
            case WAIT_UNTIL: {
                if (simulated) {
                    return elapsedMs() >= s.simMs;
                }
                BooleanSupplier c = s.conditionSupplier != null ? s.conditionSupplier : chain.conditionBinding(s.condition);
                return c != null && c.getAsBoolean();
            }
            default:
                return true;
        }
    }

    private boolean timedOut(Segment s) {
        switch (s.type) {
            case PATH:
            case TURN:
            case TURN_TO_POINT:
                return elapsedMs() > s.timeoutMs;
            case WAIT_UNTIL:
                return elapsedMs() >= s.timeoutMs;
            default:
                return false;
        }
    }

    private void fireRemainingMarkers(Segment s) {
        for (int i = 0; i < markerFired.length; i++) {
            if (!markerFired[i]) {
                markerFired[i] = true;
                Marker m = s.markers.get(i);
                fire(m.name, m.action);
            }
        }
    }

    private void clearOutputs() {
        left = 0;
        right = 0;
        linear = 0;
        rot = 0;
        goal = null;
        distRemaining = 0;
        lookahead = 0;
        cte = 0;
        reverse = false;
        progress = 0;
    }

    private void compute(Segment s) {
        switch (s.type) {
            case PATH: {
                if (isDone(s)) {
                    // Already at the end (the segment only just started): hold still, advance next tick.
                    return;
                }
                pp.compute(s.points, pose, vx, vy, omega, s.direction, s.maxPower, config);
                left = pp.left;
                right = pp.right;
                linear = pp.linear;
                rot = pp.rot;
                goal = pp.goal;
                distRemaining = pp.distRemaining;
                lookahead = pp.effectiveLookahead;
                cte = pp.cte;
                reverse = pp.backwards;
                progress = pathLength > 0 ? 1 - distRemaining / pathLength : 1;
                for (int i = 0; i < markerFired.length; i++) {
                    Marker m = s.markers.get(i);
                    if (!markerFired[i] && progress >= m.at) {
                        markerFired[i] = true;
                        fire(m.name, m.action);
                    }
                }
                break;
            }
            case TURN:
            case TURN_TO_POINT: {
                if (isDone(s)) {
                    return;
                }
                rot = PurePursuit.headingPower(turnTargetDeg, pose, omega, config);
                pp.mix(0, rot);
                left = pp.left;
                right = pp.right;
                break;
            }
            default:
                break;
        }
    }

    // ---------------------------------------------------------------- state for telemetry and logging

    /** Pose from the last update (heading in radians). */
    public Pose getPose() {
        return pose;
    }

    public Velocity getVelocity() {
        return new Velocity(vx, vy, omega);
    }

    /** The config in effect (the follower's config plus the current chain's overrides). */
    public FollowerConfig getConfig() {
        return config;
    }

    public PathChain getChain() {
        return chain;
    }

    /** Index of the active segment; equals the number of segments once the chain has finished. */
    public int getSegmentIndex() {
        return index;
    }

    /** The active segment, or null when idle. */
    public Segment getSegment() {
        return busy && started && index < segments.size() ? segments.get(index) : null;
    }

    public double getLeftPower() {
        return left;
    }

    public double getRightPower() {
        return right;
    }

    public double getLinear() {
        return linear;
    }

    public double getRot() {
        return rot;
    }

    /** Pure pursuit goal point, or null when not on a path segment. */
    public Point getGoal() {
        return goal;
    }

    public double getDistRemaining() {
        return distRemaining;
    }

    public double getLookahead() {
        return lookahead;
    }

    public double getCrossTrackError() {
        return cte;
    }

    public boolean isReversing() {
        return reverse;
    }

    /** Progress along the active path segment, 0..1. */
    public double getProgress() {
        return progress;
    }

    /** Target heading of the active turn segment (deg). */
    public double getTurnTargetDeg() {
        return turnTargetDeg;
    }

    /** Clock reading at the last update (ns). */
    public long getTimeNanos() {
        return nowNanos;
    }
}
