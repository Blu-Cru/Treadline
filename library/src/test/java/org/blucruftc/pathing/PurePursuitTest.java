package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.List;

public class PurePursuitTest {
    private static final double EPS = 1e-9;
    private final FollowerConfig cfg = FollowerConfig.defaults();

    @Test
    public void helpers() {
        assertEquals(180, MathUtil.wrap180(180), 0);
        assertEquals(180, MathUtil.wrap180(-180), 0);
        assertEquals(-170, MathUtil.wrap180(190), EPS);
        assertEquals(10, MathUtil.wrap180(370), EPS);
        assertEquals(1, MathUtil.sgn(0), 0);
        assertEquals(-1, MathUtil.sgn(-0.1), 0);
        assertEquals(5, MathUtil.dist(new Point(0, 0), new Point(3, 4)), EPS);
    }

    @Test
    public void intersectionOnHorizontalSegment() {
        // Circle r=5 at the origin against y=3: hits at x = -4 and x = +4.
        List<Point> sols = PurePursuit.intersections(new Point(-10, 3), new Point(10, 3), new Pose(0, 0, 0), 5);
        assertEquals(2, sols.size());
        // dy = 0 so sgn(dy) = +1: the first solution is the +x one (order matters for goal choice).
        assertEquals(4, sols.get(0).x, EPS);
        assertEquals(3, sols.get(0).y, EPS);
        assertEquals(-4, sols.get(1).x, EPS);
        assertEquals(3, sols.get(1).y, EPS);
    }

    @Test
    public void intersectionRespectsRobotOffset() {
        List<Point> sols = PurePursuit.intersections(new Point(0, 0), new Point(48, 0), new Pose(10, 3, 1.0), 5);
        assertEquals(2, sols.size());
        assertEquals(14, sols.get(0).x, EPS);
        assertEquals(6, sols.get(1).x, EPS);
    }

    @Test
    public void intersectionOutsideSegmentIsDropped() {
        // Only the +4 solution lies inside x in [0, 10] (padded by 0.5).
        List<Point> sols = PurePursuit.intersections(new Point(0, 3), new Point(10, 3), new Pose(0, 0, 0), 5);
        assertEquals(1, sols.size());
        assertEquals(4, sols.get(0).x, EPS);
        // The 0.5 in padding keeps a solution just past the end.
        sols = PurePursuit.intersections(new Point(-3.6, 3), new Point(3.6, 3), new Pose(0, 0, 0), 5);
        assertEquals(2, sols.size());
        sols = PurePursuit.intersections(new Point(-3.4, 3), new Point(3.4, 3), new Pose(0, 0, 0), 5);
        assertEquals(0, sols.size());
    }

    @Test
    public void noIntersectionCases() {
        assertTrue(PurePursuit.intersections(new Point(-10, 6), new Point(10, 6), new Pose(0, 0, 0), 5).isEmpty());
        // Degenerate zero-length segment.
        assertTrue(PurePursuit.intersections(new Point(3, 4), new Point(3, 4), new Pose(0, 0, 0), 5).isEmpty());
    }

    @Test
    public void verticalSegmentUsesAbsDy() {
        List<Point> up = PurePursuit.intersections(new Point(3, -10), new Point(3, 10), new Pose(0, 0, 0), 5);
        List<Point> down = PurePursuit.intersections(new Point(3, 10), new Point(3, -10), new Pose(0, 0, 0), 5);
        assertEquals(4, up.get(0).y, EPS);
        assertEquals(-4, up.get(1).y, EPS);
        // |dy| keeps the +y solution first whichever way the segment runs.
        assertEquals(4, down.get(0).y, EPS);
        assertEquals(-4, down.get(1).y, EPS);
    }

    @Test
    public void goalIsLookaheadPointOnPath() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(48, 0)};
        Point g = pp.findGoal(new Pose(10, 0, 0), path, cfg);
        assertEquals(25, g.x, EPS);
        assertEquals(0, g.y, EPS);
        assertEquals(15, pp.effectiveLookahead, EPS);
        assertEquals(38, pp.distRemaining, EPS);
        assertEquals(0, pp.lastFoundIndex);
    }

    @Test
    public void lookaheadShrinksNearTheEnd() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(48, 0)};
        Point g = pp.findGoal(new Pose(40, 0, 0), path, cfg);
        assertEquals(8 * 0.85, pp.effectiveLookahead, EPS);
        assertEquals(46.8, g.x, EPS);
        assertEquals(8, pp.distRemaining, EPS);
        // Inside minLookahead of the end the goal is the last point itself.
        g = pp.findGoal(new Pose(47, 0, 0), path, cfg);
        assertEquals(2.0, pp.effectiveLookahead, EPS);
        assertSame(path[1], g);
        assertEquals(1, pp.distRemaining, EPS);
    }

    @Test
    public void goalMovesToNextSegmentAtACorner() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(30, 0), new Point(30, 30)};
        // Far from the corner: goal on the first segment.
        Point g = pp.findGoal(new Pose(5, 0, 0), path, cfg);
        assertEquals(0, pp.lastFoundIndex);
        assertEquals(20, g.x, EPS);
        assertEquals(15 + 10 + 30, pp.distRemaining, EPS);
        // Close to the corner the circle leaves segment 0 and the goal is on segment 1.
        g = pp.findGoal(new Pose(25, 0, 0), path, cfg);
        assertEquals(1, pp.lastFoundIndex);
        assertEquals(30, g.x, EPS);
        assertEquals(Math.sqrt(15 * 15 - 25), g.y, EPS);
        assertEquals(15 + (30 - g.y), pp.distRemaining, EPS);
        // The found index never goes back.
        pp.findGoal(new Pose(5, 0, 0), path, cfg);
        assertEquals(1, pp.lastFoundIndex);
    }

    @Test
    public void noIntersectionFallsBackToSegmentEnd() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(48, 0)};
        // 30 in off the path: the lookahead circle misses it, so aim at the end of the segment.
        Point g = pp.findGoal(new Pose(10, 30, 0), path, cfg);
        assertSame(path[1], g);
        assertEquals(0, pp.lastFoundIndex);
        assertEquals(Math.hypot(38, 30), pp.distRemaining, 1e-9);
    }

    @Test
    public void reverseHysteresis() {
        PurePursuit pp = new PurePursuit();
        Pose pose = new Pose(0, 0, 0);
        // Goal at a bearing of `deg` from a robot facing +x.
        assertFalse(pp.decideReverse(pose, at(120), Direction.AUTO, cfg));
        assertFalse(pp.decideReverse(pose, at(130), Direction.AUTO, cfg));     // must exceed 130
        assertTrue(pp.decideReverse(pose, at(131), Direction.AUTO, cfg));
        assertTrue(pp.decideReverse(pose, at(100), Direction.AUTO, cfg));      // stays reversed above 80
        assertTrue(pp.decideReverse(pose, at(-80), Direction.AUTO, cfg));      // 80 is not below 80
        assertFalse(pp.decideReverse(pose, at(79), Direction.AUTO, cfg));
        assertFalse(pp.decideReverse(pose, at(100), Direction.AUTO, cfg));     // forward again until > 130
        assertTrue(pp.decideReverse(pose, at(-170), Direction.AUTO, cfg));
        pp.reset();
        assertFalse(pp.decideReverse(pose, at(100), Direction.AUTO, cfg));
    }

    @Test
    public void forcedDirectionsIgnoreAndKeepHysteresis() {
        PurePursuit pp = new PurePursuit();
        Pose pose = new Pose(0, 0, 0);
        assertFalse(pp.decideReverse(pose, at(179), Direction.FORWARD, cfg));
        assertTrue(pp.decideReverse(pose, at(0), Direction.REVERSE, cfg));
        // Forced decisions do not touch the AUTO state.
        assertFalse(pp.decideReverse(pose, at(100), Direction.AUTO, cfg));
    }

    private static Point at(double deg) {
        return new Point(20 * Math.cos(Math.toRadians(deg)), 20 * Math.sin(Math.toRadians(deg)));
    }

    @Test
    public void straightAheadOutputs() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(48, 0)};
        pp.compute(path, new Pose(0, 0, 0), 0, 0, 0, Direction.AUTO, 1.0, cfg);
        // linear = 0.038 * 48 + 0.05 = 1.874, rot = 0 -> both sides saturate at 1 after normalizing.
        assertEquals(1.874, pp.linear, 1e-12);
        assertEquals(0, pp.rot, 0);
        assertEquals(1, pp.left, 0);
        assertEquals(1, pp.right, 0);
        assertFalse(pp.backwards);

        // maxPower scales before the mix.
        pp.reset();
        pp.compute(path, new Pose(0, 0, 0), 0, 0, 0, Direction.AUTO, 0.25, cfg);
        assertEquals(1.874 * 0.25, pp.left, 1e-12);
    }

    @Test
    public void turnsTowardGoalAndReversesWhenBehind() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(0, 48)};
        // Path goes +y, robot faces +x: must turn left (right side faster).
        pp.compute(path, new Pose(0, 0, 0), 0, 0, 0, Direction.AUTO, 1.0, cfg);
        assertTrue(pp.rot > 0);
        assertTrue(pp.right > pp.left);
        // Heading scaling: 90 deg error -> linear at the 0.1 floor.
        assertEquals(1.874 * 0.1, pp.linear, 1e-9);

        // Facing -y with the path behind: drives backwards with no rotation.
        pp.reset();
        pp.compute(path, new Pose(0, 0, -Math.PI / 2), 0, 0, 0, Direction.AUTO, 1.0, cfg);
        assertTrue(pp.backwards);
        assertEquals(-1.874, pp.linear, 1e-9);
        assertEquals(0, pp.rot, 1e-9);
    }

    @Test
    public void stopDistanceAndDamping() {
        assertEquals(0, PurePursuit.linearPower(0.49, 0, 0, false, 0, cfg), 0);
        double still = PurePursuit.linearPower(10, 0, 0, false, 0, cfg);
        double moving = PurePursuit.linearPower(10, 30, 40, false, 0, cfg);
        assertEquals(0.038 * 10 + 0.05, still, 1e-12);
        assertEquals(0.038 * 10 - 0.0082 * 50 - 0.05, moving, 1e-12);   // negative, so kS subtracts
        // Heading PD: degrees for P, rad/s for D.
        assertEquals(0.02 * 30 - 0.1 * 2 + 0.05, PurePursuit.headingPower(30, new Pose(0, 0, 0), 2, cfg), 1e-12);
        assertEquals(0, PurePursuit.headingPower(0, new Pose(0, 0, 0), 0, cfg), 0);
    }

    @Test
    public void crossTrackErrorLeansBackToThePath() {
        PurePursuit pp = new PurePursuit();
        Point[] path = {new Point(0, 0), new Point(100, 0)};
        // Robot 2 in to the left (+y) of a +x path: cte = -2, target heading tilts right.
        pp.compute(path, new Pose(10, 2, 0), 0, 0, 0, Direction.FORWARD, 1.0, cfg);
        assertEquals(-2, pp.cte, 1e-12);
        double look = Math.toDegrees(Math.atan2(pp.goal.y - 2, pp.goal.x - 10));
        assertEquals(look - 2 * 0.015 * 57.2958, pp.targetHeadingDeg, 1e-9);
    }

    @Test
    public void tangentBlendTakesShortWayRoundNear180() {
        // Driving toward -x and slightly left of the line: the lookahead angle is about -173 deg and
        // the final segment's tangent is 180 deg. A raw blend of those gives about +3.5 deg, which
        // makes a robot facing 180 deg try to spin around.
        Point[] path = { new Point(0, 0), new Point(-40, 0) };
        Pose pose = new Pose(-35, 0.5, Math.PI);

        PurePursuit fixed = new PurePursuit();
        fixed.compute(path, pose, 0, 0, 0, Direction.AUTO, 1.0, FollowerConfig.defaults());
        org.junit.Assert.assertTrue("fixed error " + fixed.headingErrorDeg, Math.abs(fixed.headingErrorDeg) < 10);

        PurePursuit original = new PurePursuit();
        original.compute(path, pose, 0, 0, 0, Direction.AUTO, 1.0,
                FollowerConfig.defaults().setTangentBlendWrapFix(false));
        org.junit.Assert.assertTrue("original error " + original.headingErrorDeg, Math.abs(original.headingErrorDeg) > 150);
    }
}
