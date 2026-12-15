package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.sim.GoldenScenarios;
import org.blucruftc.pathing.sim.Simulation;
import org.junit.Test;

import java.util.Map;
import java.util.Random;

/**
 * Runs FTC #6417's original controller ({@link Reference6417}) side by side with the library on
 * the golden scenarios and asserts bit-identical wheel powers on every control tick.
 */
public class EquivalenceTest {

    private static Reference6417.Point2d[] convert(Point[] pts) {
        Reference6417.Point2d[] out = new Reference6417.Point2d[pts.length];
        for (int i = 0; i < pts.length; i++) {
            out[i] = new Reference6417.Point2d(pts[i].x, pts[i].y);
        }
        return out;
    }

    /** Returns the number of ticks compared. */
    private static int runSideBySide(PathChain chain, Pose start, double[] kick) {
        Simulation s = new Simulation(RobotProfile.defaults(), start);
        // The reference reproduces 6417's code exactly, including the tangent blend wrap quirk.
        Follower follower = s.newFollower(FollowerConfig.defaults().setTangentBlendWrapFix(false));
        Reference6417.SixWheelDrive ref = new Reference6417.SixWheelDrive();
        follower.follow(chain);
        int lastIndex = -1;
        int ticks = 0;
        int moving = 0;
        while (s.getTimeMs() <= GoldenScenarios.MAX_MS) {
            follower.update();
            int index = follower.getSegmentIndex();
            if (index != lastIndex) {
                // The library advanced: start the same segment on the reference drive, the way
                // PIDPath does (PurePursuitSegment.startSegment / TurnToSegment.startSegment).
                lastIndex = index;
                Segment seg = follower.getSegment();
                if (seg == null) {
                    ref.switchToIdle();
                } else if (seg.getType() == Segment.Type.PATH) {
                    Boolean force = seg.getDirection() == Direction.AUTO ? null
                            : Boolean.valueOf(seg.getDirection() == Direction.REVERSE);
                    ref.followPath(convert(seg.getPoints()), force);
                } else if (seg.getType() == Segment.Type.TURN) {
                    ref.turnTo(seg.getHeading());
                } else {
                    ref.switchToIdle();
                }
            }
            // 6417's drive latches IDLE the moment a segment's end condition is met, and PIDPath then
            // advances. The library re-checks the condition every tick instead (spec 4.7), so when a
            // kick knocks the robot back out of tolerance in that one-tick window, put the reference
            // drive back in the same mode without touching its controller state.
            Segment active = follower.getSegment();
            if (active != null && ref.dtState == Reference6417.SixWheelDrive.State.IDLE) {
                if (active.getType() == Segment.Type.PATH) {
                    ref.dtState = Reference6417.SixWheelDrive.State.PID;
                } else if (active.getType() == Segment.Type.TURN) {
                    ref.dtState = Reference6417.SixWheelDrive.State.TURN;
                }
            }
            Pose p = follower.getPose();
            Velocity v = follower.getVelocity();
            ref.write(new Reference6417.Pose2d(p.x, p.y, p.heading), new Reference6417.Pose2d(v.vx, v.vy, v.omega));

            assertEquals("left power at t=" + s.getTimeMs(), ref.motorPowers[0], follower.getLeftPower(), 0.0);
            assertEquals("right power at t=" + s.getTimeMs(), ref.motorPowers[1], follower.getRightPower(), 0.0);
            ticks++;
            if (follower.getLeftPower() != 0 || follower.getRightPower() != 0) moving++;
            if (!follower.isBusy()) break;
            s.stepPhysics();
            if (kick != null && ticks % 25 == 0) {
                // Shove the robot off the path now and then to exercise recovery branches.
                s.sim.setPose(new Pose(s.sim.x + kick[0], s.sim.y + kick[1], s.sim.h + kick[2]));
            }
        }
        assertTrue("the scenario should actually drive", moving > 20);
        return ticks;
    }

    @Test
    public void goldenScenariosMatch6417WheelPowers() {
        int total = 0;
        for (Map.Entry<String, PathChain> e : GoldenScenarios.all().entrySet()) {
            total += runSideBySide(e.getValue(), e.getValue().getStartPose(), null);
        }
        assertTrue(total > 500);
    }

    @Test
    public void disturbedRunsMatch6417WheelPowers() {
        Random rng = new Random(6417);
        for (int run = 0; run < 40; run++) {
            for (Map.Entry<String, PathChain> e : GoldenScenarios.all().entrySet()) {
                Pose st = e.getValue().getStartPose();
                Pose start = new Pose(st.x + rng.nextGaussian() * 4, st.y + rng.nextGaussian() * 4,
                        st.heading + rng.nextGaussian() * 0.8);
                double[] kick = {rng.nextGaussian() * 1.5, rng.nextGaussian() * 1.5, rng.nextGaussian() * 0.3};
                runSideBySide(e.getValue(), start, kick);
            }
        }
    }

    @Test
    public void randomSingleTicksMatch6417() {
        Random rng = new Random(1);
        FollowerConfig cfg = FollowerConfig.defaults().setTangentBlendWrapFix(false);
        for (int k = 0; k < 20000; k++) {
            int n = 2 + rng.nextInt(4);
            Point[] pts = new Point[n];
            for (int i = 0; i < n; i++) {
                pts[i] = new Point(rng.nextDouble() * 80 - 40, rng.nextDouble() * 80 - 40);
            }
            Direction dir = Direction.values()[rng.nextInt(3)];
            PurePursuit pp = new PurePursuit();
            Reference6417.SixWheelDrive ref = new Reference6417.SixWheelDrive();
            ref.followPath(convert(pts), dir == Direction.AUTO ? null : Boolean.valueOf(dir == Direction.REVERSE));
            // A few consecutive ticks so the lastFoundIndex and hysteresis state carry over.
            for (int t = 0; t < 4; t++) {
                Pose pose = new Pose(rng.nextDouble() * 90 - 45, rng.nextDouble() * 90 - 45, rng.nextDouble() * 7 - 3.5);
                double vx = rng.nextGaussian() * 20, vy = rng.nextGaussian() * 20, om = rng.nextGaussian() * 3;
                if (MathUtil.dist(pose.toPoint(), pts[n - 1]) < cfg.endTolerance) continue;
                pp.compute(pts, pose, vx, vy, om, dir, 1.0, cfg);
                ref.write(new Reference6417.Pose2d(pose.x, pose.y, pose.heading), new Reference6417.Pose2d(vx, vy, om));
                assertEquals(ref.motorPowers[0], pp.left, 0.0);
                assertEquals(ref.motorPowers[1], pp.right, 0.0);
            }
        }
    }
}
