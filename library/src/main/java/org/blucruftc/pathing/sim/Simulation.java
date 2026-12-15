package org.blucruftc.pathing.sim;

import org.blucruftc.pathing.Follower;
import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.Velocity;
import org.blucruftc.pathing.tuning.Tuner;
import org.blucruftc.pathing.tuning.TunerOutput;

import java.util.ArrayList;
import java.util.List;
import java.util.function.LongSupplier;

/**
 * A simulated robot with its clock: the plant, a {@link SimTankDrive} and a {@link SimLocalizer}
 * so the real {@link Follower} (or a tuner) can run against it. The controller runs every
 * {@code loopMs}; the powers it writes are held for the physics steps that follow.
 */
public final class Simulation {
    public final RobotProfile profile;
    public final TankSim sim;
    public final SimTankDrive drive = new SimTankDrive();
    public final SimLocalizer localizer;
    private final int loopMs;
    private long timeMs = 0;

    /** One recorded control tick. */
    public static final class Row {
        public long tMs;
        public double x, y, headingDeg, left, right;
        public int segment;
    }

    /** A recorded run. */
    public static final class Result {
        public final List<Row> rows = new ArrayList<Row>();
        /** True if the chain finished before the time limit. */
        public boolean finished;

        public Row last() {
            return rows.get(rows.size() - 1);
        }
    }

    public Simulation(RobotProfile profile, Pose start) {
        this.profile = profile;
        this.sim = new TankSim(profile);
        this.sim.reset(start);
        this.localizer = new SimLocalizer(sim);
        this.loopMs = Math.max(1, (int) Math.round(profile.loopMs));
    }

    public long getTimeMs() {
        return timeMs;
    }

    public int getLoopMs() {
        return loopMs;
    }

    /** Simulated time in nanoseconds, for {@link Follower#setClock}. */
    public LongSupplier clock() {
        return new LongSupplier() {
            @Override
            public long getAsLong() {
                return timeMs * 1000000L;
            }
        };
    }

    /** A follower wired to this simulated robot and clock, in simulated mode. */
    public Follower newFollower(FollowerConfig config) {
        return new Follower(config, drive, localizer).setClock(clock()).setSimulated(true);
    }

    /** Runs the physics for one control period with the powers currently on the drive. */
    public void stepPhysics() {
        sim.advance(drive.left, drive.right, loopMs);
        timeMs += loopMs;
    }

    /**
     * Follows a chain from its start pose (or the current pose if it has none) and records one
     * row per control tick, until the chain finishes or {@code maxMs} of simulated time.
     */
    public Result run(Follower follower, PathChain chain, long maxMs) {
        Result result = new Result();
        if (chain.getStartPose() != null) {
            sim.reset(chain.getStartPose());
        }
        long t0 = timeMs;
        follower.follow(chain);
        while (timeMs - t0 <= maxMs) {
            follower.update();
            Row r = new Row();
            r.tMs = timeMs - t0;
            Pose p = follower.getPose();
            r.x = p.x;
            r.y = p.y;
            r.headingDeg = Math.toDegrees(p.heading);
            r.left = drive.left;
            r.right = drive.right;
            r.segment = follower.getSegmentIndex();
            result.rows.add(r);
            if (!follower.isBusy()) {
                result.finished = true;
                break;
            }
            stepPhysics();
        }
        return result;
    }

    /** Convenience: simulate a chain with the given config and robot profile (chain overrides applied). */
    public static Result simulate(PathChain chain, FollowerConfig config, RobotProfile profile, long maxMs) {
        RobotProfile p = profile.copy().apply(chain.getRobotOverrides());
        Pose start = chain.getStartPose() != null ? chain.getStartPose() : new Pose(0, 0, 0);
        Simulation s = new Simulation(p, start);
        return s.run(s.newFollower(config), chain, maxMs);
    }

    /**
     * Runs a tuner against the simulated robot until it reports done or {@code maxSeconds} pass.
     * Returns the simulated seconds used.
     */
    public double runTuner(Tuner tuner, double maxSeconds) {
        long t0 = timeMs;
        while ((timeMs - t0) / 1000.0 < maxSeconds) {
            localizer.update();
            TunerOutput out = tuner.update(timeMs * 1000000L, localizer.getPose(),
                    new Velocity(localizer.getVx(), localizer.getVy(), localizer.getOmega()));
            drive.setPowers(out.left, out.right);
            if (out.done) {
                break;
            }
            stepPhysics();
        }
        return (timeMs - t0) / 1000.0;
    }
}
