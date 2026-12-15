package org.blucruftc.pathing;

import java.util.ArrayList;
import java.util.List;
import java.util.function.BooleanSupplier;

/**
 * Fluent builder for a {@link PathChain} (spec section 7). Headings are in degrees, times in
 * milliseconds. Modifiers ({@link #timeout}, {@link #maxPower}, {@link #marker}) apply to the
 * segment added last.
 */
public class PathBuilder {
    private final List<Segment> segments = new ArrayList<Segment>();
    private Double startX, startY, startHeadingDeg;
    private String name;
    private String alliance;

    /** Where the robot starts (heading in degrees). Optional; used by the simulator and path files. */
    public PathBuilder startPose(double x, double y, double headingDeg) {
        startX = x;
        startY = y;
        startHeadingDeg = headingDeg;
        return this;
    }

    public PathBuilder name(String name) {
        this.name = name;
        return this;
    }

    /** "blue" or "red"; informational, flipped by {@link PathChain#mirrored()}. */
    public PathBuilder alliance(String alliance) {
        this.alliance = alliance;
        return this;
    }

    /** Follows the polyline, driving forward or in reverse automatically. */
    public PathBuilder follow(Point... points) {
        return addPath(Direction.AUTO, points);
    }

    /** Follows the polyline always driving forward. */
    public PathBuilder followForward(Point... points) {
        return addPath(Direction.FORWARD, points);
    }

    /** Follows the polyline always driving in reverse. */
    public PathBuilder followReverse(Point... points) {
        return addPath(Direction.REVERSE, points);
    }

    public PathBuilder follow(Direction direction, Point... points) {
        return addPath(direction, points);
    }

    /**
     * Drives from wherever the chain currently ends (the last path's end point, or the start pose
     * before any path) through the given points, forward or in reverse automatically. Each spot
     * on the field is written once, so moving it later is a one-line change.
     */
    public PathBuilder driveTo(Point... points) {
        return addPathFromLast(Direction.AUTO, points);
    }

    /** {@link #driveTo(Point...)} for a single point. */
    public PathBuilder driveTo(double x, double y) {
        return addPathFromLast(Direction.AUTO, new Point[] {new Point(x, y)});
    }

    /** Like {@link #driveTo(Point...)}, always driving forward. */
    public PathBuilder driveForwardTo(Point... points) {
        return addPathFromLast(Direction.FORWARD, points);
    }

    public PathBuilder driveForwardTo(double x, double y) {
        return addPathFromLast(Direction.FORWARD, new Point[] {new Point(x, y)});
    }

    /** Like {@link #driveTo(Point...)}, always driving in reverse. */
    public PathBuilder driveReverseTo(Point... points) {
        return addPathFromLast(Direction.REVERSE, points);
    }

    public PathBuilder driveReverseTo(double x, double y) {
        return addPathFromLast(Direction.REVERSE, new Point[] {new Point(x, y)});
    }

    public PathBuilder driveTo(Direction direction, Point... points) {
        return addPathFromLast(direction, points);
    }

    /** Where the chain built so far ends: the last path's last point, else the start pose. */
    private Point lastPoint() {
        for (int i = segments.size() - 1; i >= 0; i--) {
            Segment s = segments.get(i);
            if (s.type == Segment.Type.PATH) {
                return s.points[s.points.length - 1];
            }
        }
        if (startX != null && startY != null) {
            return new Point(startX, startY);
        }
        throw new IllegalStateException("driveTo needs startPose(...) or an earlier path to continue from");
    }

    private PathBuilder addPathFromLast(Direction direction, Point[] points) {
        if (points == null || points.length < 1) {
            throw new IllegalArgumentException("driveTo needs at least 1 point");
        }
        Point[] all = new Point[points.length + 1];
        all[0] = lastPoint();
        System.arraycopy(points, 0, all, 1, points.length);
        return addPath(direction, all);
    }

    private PathBuilder addPath(Direction direction, Point[] points) {
        if (points == null || points.length < 2) {
            throw new IllegalArgumentException("A path needs at least 2 points");
        }
        Segment s = new Segment(Segment.Type.PATH);
        s.points = points.clone();
        s.direction = direction;
        segments.add(s);
        return this;
    }

    /** Turns in place to an absolute heading (degrees). */
    public PathBuilder turnTo(double headingDeg) {
        Segment s = new Segment(Segment.Type.TURN);
        s.heading = headingDeg;
        segments.add(s);
        return this;
    }

    /** Turns in place to face a field point. */
    public PathBuilder turnToPoint(double x, double y) {
        return turnToPoint(x, y, false);
    }

    /** Turns in place to face a field point, or to point the back of the robot at it. */
    public PathBuilder turnToPoint(double x, double y, boolean reverse) {
        Segment s = new Segment(Segment.Type.TURN_TO_POINT);
        s.x = x;
        s.y = y;
        s.reverse = reverse;
        segments.add(s);
        return this;
    }

    public PathBuilder waitMs(double ms) {
        Segment s = new Segment(Segment.Type.WAIT);
        s.ms = ms;
        segments.add(s);
        return this;
    }

    /** Waits for a named condition (bind it with {@link PathChain#when}) or the timeout. */
    public PathBuilder waitUntil(String condition, double timeoutMs) {
        Segment s = new Segment(Segment.Type.WAIT_UNTIL);
        s.condition = condition;
        s.timeoutMs = timeoutMs;
        segments.add(s);
        return this;
    }

    /** Waits for the condition to return true or the timeout. */
    public PathBuilder waitUntil(BooleanSupplier condition, double timeoutMs) {
        Segment s = new Segment(Segment.Type.WAIT_UNTIL);
        s.conditionSupplier = condition;
        s.timeoutMs = timeoutMs;
        segments.add(s);
        return this;
    }

    /** A named event; bind what it does with {@link PathChain#on}. */
    public PathBuilder event(String name) {
        Segment s = new Segment(Segment.Type.EVENT);
        s.name = name;
        segments.add(s);
        return this;
    }

    /** Runs the action when the chain gets here. */
    public PathBuilder run(Runnable action) {
        Segment s = new Segment(Segment.Type.EVENT);
        s.action = action;
        segments.add(s);
        return this;
    }

    // ---------------------------------------------------------------- modifiers

    private Segment last(String what) {
        if (segments.isEmpty()) {
            throw new IllegalStateException(what + " needs a segment before it");
        }
        return segments.get(segments.size() - 1);
    }

    /** Sets the timeout of the last path, turn, turnToPoint or waitUntil segment. */
    public PathBuilder timeout(double timeoutMs) {
        Segment s = last("timeout()");
        if (s.type == Segment.Type.WAIT || s.type == Segment.Type.EVENT) {
            throw new IllegalStateException("timeout() does not apply to a " + s.type.jsonName + " segment");
        }
        s.timeoutMs = timeoutMs;
        return this;
    }

    /** Scales the power of the last path segment (0..1). */
    public PathBuilder maxPower(double maxPower) {
        Segment s = last("maxPower()");
        if (s.type != Segment.Type.PATH) {
            throw new IllegalStateException("maxPower() only applies to a path segment");
        }
        s.maxPower = maxPower;
        return this;
    }

    /** Fires the named event once when the last path segment's progress reaches {@code at} (0..1). */
    public PathBuilder marker(double at, String name) {
        return addMarker(new Marker(at, name, null));
    }

    /** Runs the action once when the last path segment's progress reaches {@code at} (0..1). */
    public PathBuilder marker(double at, Runnable action) {
        return addMarker(new Marker(at, null, action));
    }

    private PathBuilder addMarker(Marker m) {
        Segment s = last("marker()");
        if (s.type != Segment.Type.PATH) {
            throw new IllegalStateException("marker() only applies to a path segment");
        }
        s.markers.add(m);
        return this;
    }

    /** How long the last waitUntil segment lasts in the simulator. */
    public PathBuilder simMs(double simMs) {
        Segment s = last("simMs()");
        if (s.type != Segment.Type.WAIT_UNTIL) {
            throw new IllegalStateException("simMs() only applies to a waitUntil segment");
        }
        s.simMs = simMs;
        return this;
    }

    public PathChain build() {
        List<Segment> copy = new ArrayList<Segment>(segments.size());
        for (Segment s : segments) {
            copy.add(s.copy());
        }
        PathChain chain = new PathChain(copy);
        chain.name = name;
        chain.alliance = alliance;
        if (startX != null) {
            chain.hasStart = true;
            chain.startX = startX;
            chain.startY = startY;
            chain.startHeadingDeg = startHeadingDeg;
        }
        return chain;
    }
}
