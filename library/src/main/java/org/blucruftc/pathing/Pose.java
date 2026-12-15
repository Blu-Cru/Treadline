package org.blucruftc.pathing;

/**
 * An immutable robot pose: x and y in inches, heading in RADIANS (0 = facing +x, counter-clockwise
 * positive). Use {@link #ofDegrees} when you have a heading in degrees.
 */
public final class Pose {
    public final double x;
    public final double y;
    /** Heading in radians. */
    public final double heading;

    /** @param headingRad heading in radians */
    public Pose(double x, double y, double headingRad) {
        this.x = x;
        this.y = y;
        this.heading = headingRad;
    }

    public static Pose ofDegrees(double x, double y, double headingDeg) {
        return new Pose(x, y, Math.toRadians(headingDeg));
    }

    public double getX() {
        return x;
    }

    public double getY() {
        return y;
    }

    /** Heading in radians. */
    public double getHeading() {
        return heading;
    }

    public double getHeadingDegrees() {
        return Math.toDegrees(heading);
    }

    public Point toPoint() {
        return new Point(x, y);
    }

    /** Alliance mirror: (x, y, h) -> (x, -y, -h). */
    public Pose mirrored() {
        return new Pose(x, MathUtil.negate(y), MathUtil.negate(heading));
    }

    @Override
    public String toString() {
        return "(" + x + ", " + y + ", " + Math.toDegrees(heading) + " deg)";
    }
}
