package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.sim.Simulation;
import org.junit.Test;

import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.BooleanSupplier;

public class FollowerTest {

    private static Runnable note(final List<String> log, final String what) {
        return new Runnable() {
            @Override
            public void run() {
                log.add(what);
            }
        };
    }

    private static Simulation sim() {
        return new Simulation(RobotProfile.defaults(), new Pose(0, 0, 0));
    }

    /** Runs until the follower is idle; returns elapsed simulated ms. */
    private static long runToEnd(Simulation s, Follower f, long maxMs) {
        long t0 = s.getTimeMs();
        while (s.getTimeMs() - t0 <= maxMs) {
            f.update();
            if (!f.isBusy()) break;
            s.stepPhysics();
        }
        return s.getTimeMs() - t0;
    }

    @Test
    public void eventsFireInOrderIncludingLeadingAndTrailing() {
        final List<String> log = new ArrayList<String>();
        PathChain chain = new PathBuilder()
                .event("first")
                .follow(new Point(0, 0), new Point(24, 0))
                .event("middle")
                .run(note(log, "lambda"))
                .waitMs(100)
                .event("last")
                .run(note(log, "lambda2"))
                .build();
        chain.on("first", note(log, "first")).on("middle", note(log, "middle")).on("last", note(log, "last"));
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        assertTrue(f.isBusy());
        assertTrue(log.isEmpty());
        f.update();
        assertEquals(Arrays.asList("first"), log);
        assertEquals(1, f.getSegmentIndex());
        s.stepPhysics();
        runToEnd(s, f, 10000);
        // Trailing events fire (6417's builder never ran callbacks placed after the last segment).
        assertEquals(Arrays.asList("first", "middle", "lambda", "last", "lambda2"), log);
        assertFalse(f.isBusy());
        assertEquals(chain.size(), f.getSegmentIndex());
        assertEquals(0, s.drive.left, 0);
        assertEquals(0, s.drive.right, 0);
        assertTrue(Math.abs(f.getPose().x - 24) < 1.6);
    }

    @Test
    public void chainOfOnlyEventsFinishesOnFirstUpdate() {
        final List<String> log = new ArrayList<String>();
        PathChain chain = new PathBuilder().event("a").event("b").build().on("a", note(log, "a")).on("b", note(log, "b"));
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        f.update();
        assertEquals(Arrays.asList("a", "b"), log);
        assertFalse(f.isBusy());
    }

    @Test
    public void markersFireOnceInOrder() {
        final List<String> log = new ArrayList<String>();
        PathChain chain = new PathBuilder()
                .follow(new Point(0, 0), new Point(48, 0))
                .marker(0.5, "half").marker(0.0, "start").marker(1.0, "end").marker(0.75, note(log, "inline"))
                .event("after")
                .build();
        chain.on("half", note(log, "half")).on("start", note(log, "start")).on("end", note(log, "end")).on("after", note(log, "after"));
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        f.update();
        assertEquals(Arrays.asList("start"), log);
        // "half" fires when progress first reaches 0.5, with the robot roughly mid-path.
        while (!log.contains("half")) {
            s.stepPhysics();
            f.update();
        }
        assertTrue(f.getProgress() >= 0.5 && f.getProgress() < 0.6);
        runToEnd(s, f, 10000);
        // The at=1.0 marker fires when the segment completes; each fires exactly once.
        assertEquals(Arrays.asList("start", "half", "inline", "end", "after"), log);
    }

    @Test
    public void markersFireOnceWhenFollowedAgain() {
        final List<String> log = new ArrayList<String>();
        PathChain chain = new PathBuilder().follow(new Point(0, 0), new Point(20, 0)).marker(0.5, "m").build().on("m", note(log, "m"));
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        runToEnd(s, f, 5000);
        assertEquals(1, log.size());
        s.sim.reset(new Pose(0, 0, 0));
        f.follow(chain);
        runToEnd(s, f, 5000);
        assertEquals(2, log.size());
    }

    @Test
    public void timeoutsAdvance() {
        final List<String> log = new ArrayList<String>();
        // A turn the robot cannot make in time, then a path it cannot finish in time.
        PathChain chain = new PathBuilder()
                .turnTo(179).timeout(100)
                .event("afterTurn")
                .follow(new Point(0, 0), new Point(500, 0)).timeout(300)
                .event("afterPath")
                .build();
        chain.on("afterTurn", note(log, "afterTurn")).on("afterPath", note(log, "afterPath"));
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        long turnEnd = -1;
        while (s.getTimeMs() < 2000) {
            f.update();
            if (turnEnd < 0 && log.contains("afterTurn")) turnEnd = s.getTimeMs();
            if (!f.isBusy()) break;
            s.stepPhysics();
        }
        // Timeout is "elapsed > timeoutMs": the first tick past 100 ms is t = 120.
        assertEquals(120, turnEnd);
        assertEquals(Arrays.asList("afterTurn", "afterPath"), log);
        assertEquals(120 + 320, s.getTimeMs());
        assertFalse(f.isBusy());
        assertEquals(0, s.drive.left, 0);
    }

    @Test
    public void waitAndWaitUntil() {
        final boolean[] ready = {false};
        PathChain chain = new PathBuilder()
                .waitMs(100)
                .waitUntil("ready", 1000)
                .waitUntil(new BooleanSupplier() {
                    @Override
                    public boolean getAsBoolean() {
                        return ready[0];
                    }
                }, 200)
                .waitUntil("neverBound", 60)
                .build();
        chain.when("ready", new BooleanSupplier() {
            @Override
            public boolean getAsBoolean() {
                return ready[0];
            }
        });
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults()).setSimulated(false);
        f.follow(chain);
        List<Integer> indexAt = new ArrayList<Integer>();
        for (int t = 0; t <= 600; t += 20) {
            if (t == 300) ready[0] = true;
            f.update();
            indexAt.add(f.getSegmentIndex());
            s.stepPhysics();
        }
        assertEquals(0, (int) indexAt.get(80 / 20));
        assertEquals(1, (int) indexAt.get(100 / 20));      // wait done at elapsed >= 100
        assertEquals(1, (int) indexAt.get(280 / 20));
        assertEquals(2, (int) indexAt.get(300 / 20));      // named condition became true
        assertEquals(3, (int) indexAt.get(320 / 20));      // lambda condition, one advance per tick
        assertEquals(3, (int) indexAt.get(360 / 20));
        assertEquals(4, (int) indexAt.get(380 / 20));      // unbound condition ends at its timeout
        assertFalse(f.isBusy());
    }

    @Test
    public void simulatedWaitUntilLastsSimMs() {
        PathChain chain = PathChain.fromJson("{\"segments\":[{\"type\":\"waitUntil\",\"condition\":\"x\",\"timeoutMs\":2000,\"simMs\":400},"
                + "{\"type\":\"waitUntil\",\"condition\":\"y\",\"timeoutMs\":2000}]}");
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        long ms = runToEnd(s, f, 5000);
        assertEquals(420, ms);     // 400 ms, then a default simMs of 0 takes one more tick
    }

    @Test
    public void advancesAtMostOneTimedSegmentPerTick() {
        // Three segments that are all already satisfied take one tick each.
        PathChain chain = new PathBuilder().turnTo(0).turnTo(1).waitMs(0).build();
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        f.update();
        assertEquals(1, f.getSegmentIndex());
        s.stepPhysics();
        f.update();
        assertEquals(2, f.getSegmentIndex());
        s.stepPhysics();
        f.update();
        assertEquals(3, f.getSegmentIndex());
        assertFalse(f.isBusy());
    }

    @Test
    public void turnAndTurnToPoint() {
        PathChain chain = new PathBuilder().turnTo(90).turnToPoint(-10, 0).turnToPoint(0, 10, true).build();
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(chain);
        double[] headingAtEnd = new double[4];
        int last = 0;
        while (s.getTimeMs() < 15000) {
            f.update();
            if (f.getSegmentIndex() != last) {
                headingAtEnd[last] = f.getPose().getHeadingDegrees();
                last = f.getSegmentIndex();
            }
            if (!f.isBusy()) break;
            // Turning in place: wheels are equal and opposite.
            assertEquals(-s.drive.left, s.drive.right, 1e-12);
            s.stepPhysics();
        }
        assertFalse(f.isBusy());
        assertEquals(90, headingAtEnd[0], 5.0);
        assertEquals(180, Math.abs(headingAtEnd[1]), 5.0);
        // reverse=true points the back at (0, 10): the robot faces -y.
        assertEquals(-90, headingAtEnd[2], 5.0);
        assertTrue(Math.hypot(f.getPose().x, f.getPose().y) < 1.0);
    }

    @Test
    public void stopAndIdle() {
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        assertFalse(f.isBusy());
        f.update();     // harmless when idle
        assertNull(f.getSegment());
        f.follow(new PathBuilder().follow(new Point(0, 0), new Point(48, 0)).build());
        f.update();
        assertEquals(1, s.drive.left, 0);
        f.stop();
        assertFalse(f.isBusy());
        assertEquals(0, s.drive.left, 0);
        assertEquals(0, s.drive.right, 0);
    }

    @Test
    public void chainConfigOverridesApplyOnlyToThatChain() {
        PathChain withOverride = PathChain.fromJson("{\"segments\":[{\"type\":\"path\",\"points\":[[0,0],[48,0]]}],\"config\":{\"lookahead\":7,\"pLinear\":0.01}}");
        Simulation s = sim();
        FollowerConfig base = FollowerConfig.defaults();
        Follower f = s.newFollower(base);
        f.follow(withOverride);
        f.update();
        assertEquals(7, f.getLookahead(), 1e-12);
        assertEquals(0.01 * 48 + 0.05, f.getLinear(), 1e-12);
        assertEquals(15, base.lookahead, 0);
        f.follow(new PathBuilder().follow(new Point(0, 0), new Point(48, 0)).build());
        f.update();
        assertEquals(15, f.getLookahead(), 1e-12);
        f.setUseChainConfig(false);
        f.follow(withOverride);
        f.update();
        assertEquals(15, f.getLookahead(), 1e-12);
    }

    @Test
    public void maxPowerLimitsWheelPower() {
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults());
        f.follow(new PathBuilder().follow(new Point(0, 0), new Point(40, 10)).maxPower(0.4).build());
        double max = 0;
        while (s.getTimeMs() < 8000) {
            f.update();
            if (!f.isBusy()) break;
            max = Math.max(max, Math.max(Math.abs(s.drive.left), Math.abs(s.drive.right)));
            s.stepPhysics();
        }
        assertFalse(f.isBusy());
        assertTrue("max wheel power " + max, max <= 0.4 * (1.874 + 0.02 * 180 + 0.05) && max < 1.0);
    }

    @Test
    public void loggerWritesSpecHeaderAndRows() {
        StringWriter w = new StringWriter();
        FollowerLogger logger = new FollowerLogger(w, "test run", "path: demo");
        Simulation s = sim();
        Follower f = s.newFollower(FollowerConfig.defaults()).setLogger(logger);
        f.follow(new PathBuilder().follow(new Point(0, 0), new Point(20, 0)).turnTo(90).build());
        runToEnd(s, f, 8000);
        logger.close();
        String[] lines = w.toString().split("\n");
        assertEquals("# test run", lines[0]);
        assertEquals("# path: demo", lines[1]);
        assertEquals("t_ms,x,y,heading_deg,vx,vy,omega,goal_x,goal_y,segment,dist_remaining,lookahead,cte,reverse,linear,rot,left,right", lines[2]);
        assertTrue(lines.length > 20);
        for (int i = 3; i < lines.length; i++) {
            String[] cols = lines[i].split(",");
            assertEquals(18, cols.length);
            for (String c : cols) {
                Double.parseDouble(c);
            }
        }
        assertEquals("0.0", lines[3].split(",")[0]);
        assertEquals("20.0", lines[4].split(",")[0]);
        assertNull(logger.getError());
    }
}
