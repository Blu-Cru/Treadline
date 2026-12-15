package org.blucruftc.pathing;

import java.util.ArrayList;
import java.util.List;

/**
 * The pure pursuit controller, extracted from FTC #6417's {@code PurePursuitComputer} and
 * {@code SixWheelPID} (spec sections 4.3 to 4.6). The math and the order of floating-point
 * operations match that code so tuned gains carry over unchanged.
 *
 * <p>One instance tracks one path at a time. Call {@link #reset()} when a new path starts, then
 * {@link #compute} once per control loop and read the outputs from the public fields.
 */
public final class PurePursuit {
    // ---- state
    /** Index of the polyline segment the goal point was last found on. */
    public int lastFoundIndex = 0;
    private boolean wasBackwards = false;

    // ---- outputs of the last compute()
    /** The point the robot is steering at. */
    public Point goal = new Point(0, 0);
    /** Distance left along the path (in). */
    public double distRemaining;
    /** Lookahead radius actually used this tick (in). */
    public double effectiveLookahead;
    /** Signed cross-track error to the current polyline segment (in). */
    public double cte;
    /** True when the robot is driving this tick in reverse. */
    public boolean backwards;
    /** Heading the controller wants (deg), including the cross-track correction. */
    public double targetHeadingDeg;
    /** Heading error used for speed scaling (deg). */
    public double headingErrorDeg;
    /** Linear output after maxPower. */
    public double linear;
    /** Rotation output after maxPower (positive = counter-clockwise). */
    public double rot;
    /** Normalized wheel powers. */
    public double left, right;

    /** Starts a new path: forgets the found index and the reverse hysteresis state. */
    public void reset() {
        lastFoundIndex = 0;
        wasBackwards = false;
    }

    /**
     * Circle / segment intersection (spec 4.3). Returns the intersections of the circle of radius
     * {@code r} around the robot with the segment p1-p2 that lie within the segment's bounding box
     * (padded by 0.5 in), in a fixed order.
     */
    public static List<Point> intersections(Point p1, Point p2, Pose pose, double r) {
        List<Point> out = new ArrayList<Point>(2);
        double x1 = p1.x - pose.x;
        double y1 = p1.y - pose.y;
        double x2 = p2.x - pose.x;
        double y2 = p2.y - pose.y;

        double dx = x2 - x1;
        double dy = y2 - y1;
        double dr = Math.sqrt(dx * dx + dy * dy);
        double D = x1 * y2 - x2 * y1;
        double disc = r * r * dr * dr - D * D;
        if (dr == 0 || disc < 0) {
            return out;
        }
        double s = Math.sqrt(disc);

        Point s1 = new Point((D * dy + MathUtil.sgn(dy) * dx * s) / (dr * dr) + pose.x,
                (-D * dx + Math.abs(dy) * s) / (dr * dr) + pose.y);
        Point s2 = new Point((D * dy - MathUtil.sgn(dy) * dx * s) / (dr * dr) + pose.x,
                (-D * dx - Math.abs(dy) * s) / (dr * dr) + pose.y);

        if (inRange(s1, p1, p2)) out.add(s1);
        if (inRange(s2, p1, p2)) out.add(s2);
        return out;
    }

    private static boolean inRange(Point q, Point p1, Point p2) {
        return Math.min(p1.x, p2.x) - 0.5 <= q.x && q.x <= Math.max(p1.x, p2.x) + 0.5
                && Math.min(p1.y, p2.y) - 0.5 <= q.y && q.y <= Math.max(p1.y, p2.y) + 0.5;
    }

    /**
     * Picks the goal point (spec 4.4). Updates {@link #lastFoundIndex}, {@link #distRemaining} and
     * {@link #effectiveLookahead}.
     */
    public Point findGoal(Pose pose, Point[] path, FollowerConfig cfg) {
        int n = path.length;
        Point robot = new Point(pose.x, pose.y);
        double distToEnd = MathUtil.dist(robot, path[n - 1]);
        double eff = Math.max(cfg.minLookahead, Math.min(cfg.lookahead, distToEnd * cfg.lookaheadScale));
        effectiveLookahead = eff;

        if (distToEnd < eff) {
            distRemaining = distToEnd;
            goal = path[n - 1];
            return goal;
        }

        Point found = null;
        int start = lastFoundIndex;
        for (int i = start; i < n - 1; i++) {
            List<Point> sols = intersections(path[i], path[i + 1], pose, eff);
            if (sols.isEmpty()) {
                continue;
            }
            Point cand;
            if (sols.size() == 1) {
                cand = sols.get(0);
            } else {
                cand = MathUtil.dist(sols.get(0), path[i + 1]) < MathUtil.dist(sols.get(1), path[i + 1])
                        ? sols.get(0) : sols.get(1);
            }
            if (MathUtil.dist(cand, path[i + 1]) > MathUtil.dist(robot, path[i + 1])) {
                // This intersection would take the robot away from the segment end. Skip it, and
                // remember the next segment in case nothing better turns up.
                lastFoundIndex = Math.min(i + 1, n - 2);
            } else {
                lastFoundIndex = i;
                found = cand;
                break;
            }
        }
        if (found == null) {
            lastFoundIndex = Math.min(lastFoundIndex, n - 2);
            found = path[lastFoundIndex + 1];
        }

        double d = MathUtil.dist(robot, found);
        d += MathUtil.dist(found, path[lastFoundIndex + 1]);
        for (int i = lastFoundIndex + 1; i < n - 1; i++) {
            d += MathUtil.dist(path[i], path[i + 1]);
        }
        distRemaining = d;
        goal = found;
        return found;
    }

    /** Reverse decision with hysteresis (spec 4.5). */
    public boolean decideReverse(Pose pose, Point goalPoint, Direction direction, FollowerConfig cfg) {
        if (direction == Direction.FORWARD) {
            return false;
        }
        if (direction == Direction.REVERSE) {
            return true;
        }
        double a = Math.abs(MathUtil.wrap180(
                Math.toDegrees(Math.atan2(goalPoint.y - pose.y, goalPoint.x - pose.x)) - Math.toDegrees(pose.heading)));
        if (wasBackwards) {
            if (a < cfg.reverseExitDeg) {
                wasBackwards = false;
            }
        } else {
            if (a > cfg.reverseEnterDeg) {
                wasBackwards = true;
            }
        }
        return wasBackwards;
    }

    /** Heading PD with static feedforward toward an absolute heading in degrees (spec 4.6). */
    public static double headingPower(double targetDeg, Pose pose, double omega, FollowerConfig cfg) {
        double e = MathUtil.wrap180(targetDeg - Math.toDegrees(pose.heading));
        double out = e * cfg.pHeading + (-omega) * cfg.dHeading;
        if (Math.abs(out) > 0.001) {
            out += Math.signum(out) * cfg.kSHeading;
        }
        return out;
    }

    /** Linear PD on distance remaining with static feedforward and heading speed scaling (spec 4.6). */
    public static double linearPower(double distRemaining, double vx, double vy, boolean backwards,
                                     double headingErrorDeg, FollowerConfig cfg) {
        if (distRemaining < cfg.stopDistance) {
            return 0;
        }
        double speed = Math.sqrt(vx * vx + vy * vy);
        double linear = distRemaining * cfg.pLinear + (-speed) * cfg.dLinear;
        if (Math.abs(linear) > 0.001) {
            linear += Math.signum(linear) * cfg.kSLinear;
        }
        if (cfg.headingSpeedScaling) {
            linear *= Math.max(cfg.minSpeedScale, Math.abs(Math.cos(Math.toRadians(headingErrorDeg))));
        }
        if (backwards) {
            linear = -linear;
        }
        return linear;
    }

    /**
     * One control tick of path tracking (spec 4.6). Results are in the public fields; the wheel
     * powers are {@link #left} and {@link #right}.
     *
     * @param path     polyline with at least 2 points
     * @param pose     robot pose, heading in radians
     * @param vx       field-frame x velocity (in/s)
     * @param vy       field-frame y velocity (in/s)
     * @param omega    angular velocity (rad/s)
     * @param maxPower scales both outputs before the wheel mix (1.0 = 6417's behaviour)
     */
    public void compute(Point[] path, Pose pose, double vx, double vy, double omega,
                        Direction direction, double maxPower, FollowerConfig cfg) {
        int n = path.length;
        Point g = findGoal(pose, path, cfg);
        backwards = decideReverse(pose, g, direction, cfg);

        Point p1 = path[lastFoundIndex];
        Point p2 = path[lastFoundIndex + 1];
        double segAngle = Math.toDegrees(Math.atan2(p2.y - p1.y, p2.x - p1.x));

        double dx = p2.x - p1.x;
        double dy = p2.y - p1.y;
        double len = Math.sqrt(dx * dx + dy * dy);
        cte = ((p2.x - p1.x) * (p1.y - pose.y) - (p1.x - pose.x) * (p2.y - p1.y)) / len;
        double cteCorrection = cte * cfg.kCTE * 57.2958;

        double lookAngle = Math.toDegrees(Math.atan2(g.y - pose.y, g.x - pose.x));
        double target;
        if (distRemaining < cfg.tangentBlendDistance && lastFoundIndex == n - 2) {
            // Blend toward the last segment's tangent. 6417's original blended the raw angles, which
            // breaks when they straddle +/-180 deg (e.g. 179 and -179 blend to ~0 and the robot spins).
            // With tangentBlendWrapFix the blend takes the short way round; elsewhere it is unchanged.
            double w = Math.max(0, distRemaining / cfg.tangentBlendDistance);
            double d = segAngle - lookAngle;
            if (!cfg.tangentBlendWrapFix || Math.abs(d) <= 180) {
                target = (w * lookAngle) + ((1.0 - w) * segAngle);
            } else {
                target = lookAngle + (1.0 - w) * MathUtil.wrap180(d);
            }
        } else {
            target = lookAngle;
        }
        target += cteCorrection;

        double err = MathUtil.wrap180(target - Math.toDegrees(pose.heading));
        if (backwards) {
            if (err > 0) {
                err -= 180;
            } else {
                err += 180;
            }
        }
        targetHeadingDeg = target;
        headingErrorDeg = err;

        linear = linearPower(distRemaining, vx, vy, backwards, err, cfg);
        rot = headingPower(backwards ? target + 180 : target, pose, omega, cfg);

        linear *= maxPower;
        rot *= maxPower;
        mix(linear, rot);
    }

    /** Wheel mix with normalization: left = linear - rot, right = linear + rot. */
    public void mix(double linearPower, double rotPower) {
        double l = linearPower - rotPower;
        double r = linearPower + rotPower;
        double m = Math.max(Math.abs(l), Math.abs(r));
        if (m > 1) {
            l /= m;
            r /= m;
        }
        left = l;
        right = r;
    }
}
