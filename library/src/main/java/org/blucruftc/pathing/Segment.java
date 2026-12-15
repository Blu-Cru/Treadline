package org.blucruftc.pathing;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.BooleanSupplier;

/**
 * One step of a {@link PathChain} (spec section 4.7). Build segments with {@link PathBuilder} or
 * load them from a path file. Angles are in degrees, times in milliseconds.
 */
public final class Segment {
    public enum Type {
        PATH("path"), TURN("turn"), TURN_TO_POINT("turnToPoint"), WAIT("wait"), WAIT_UNTIL("waitUntil"), EVENT("event");

        public final String jsonName;

        Type(String jsonName) {
            this.jsonName = jsonName;
        }
    }

    public static final double DEFAULT_TIMEOUT_MS = 5000;

    final Type type;
    // path
    Point[] points;
    Direction direction = Direction.AUTO;
    double maxPower = 1.0;
    List<Marker> markers = new ArrayList<Marker>();
    // path, turn, turnToPoint, waitUntil
    double timeoutMs = DEFAULT_TIMEOUT_MS;
    // turn
    double heading;
    // turnToPoint
    double x, y;
    boolean reverse;
    // wait
    double ms;
    // waitUntil
    String condition;
    BooleanSupplier conditionSupplier;
    double simMs;
    // event
    String name;
    Runnable action;

    Segment(Type type) {
        this.type = type;
    }

    public Type getType() {
        return type;
    }

    /** Path points (do not modify). */
    public Point[] getPoints() {
        return points;
    }

    public Direction getDirection() {
        return direction;
    }

    public double getMaxPower() {
        return maxPower;
    }

    public List<Marker> getMarkers() {
        return Collections.unmodifiableList(markers);
    }

    public double getTimeoutMs() {
        return timeoutMs;
    }

    /** Target heading of a turn segment (deg). */
    public double getHeading() {
        return heading;
    }

    /** Target point of a turnToPoint segment. */
    public Point getTarget() {
        return new Point(x, y);
    }

    public boolean isReverse() {
        return reverse;
    }

    public double getWaitMs() {
        return ms;
    }

    /** Condition name of a waitUntil segment (null for a lambda). */
    public String getCondition() {
        return condition;
    }

    public double getSimMs() {
        return simMs;
    }

    /** Event name (null for a lambda). */
    public String getName() {
        return name;
    }

    Segment copy() {
        Segment s = new Segment(type);
        s.points = points == null ? null : points.clone();
        s.direction = direction;
        s.maxPower = maxPower;
        s.markers = new ArrayList<Marker>(markers);
        s.timeoutMs = timeoutMs;
        s.heading = heading;
        s.x = x;
        s.y = y;
        s.reverse = reverse;
        s.ms = ms;
        s.condition = condition;
        s.conditionSupplier = conditionSupplier;
        s.simMs = simMs;
        s.name = name;
        s.action = action;
        return s;
    }

    /** Alliance mirror (x, y, h) -> (x, -y, -h) of points, headings and turnToPoint targets. */
    Segment mirrored() {
        Segment s = copy();
        if (s.points != null) {
            for (int i = 0; i < s.points.length; i++) {
                s.points[i] = s.points[i].mirrored();
            }
        }
        s.heading = MathUtil.negate(heading);
        s.y = MathUtil.negate(y);
        return s;
    }
}
