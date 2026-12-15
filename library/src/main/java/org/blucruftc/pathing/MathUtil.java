package org.blucruftc.pathing;

/** Small math helpers shared by the controller (spec section 4.2). */
public final class MathUtil {
    private MathUtil() {
    }

    /** Wraps an angle in degrees to (-180, 180]. */
    public static double wrap180(double a) {
        while (a > 180) {
            a -= 360;
        }
        while (a <= -180) {
            a += 360;
        }
        return a;
    }

    /** Wraps an angle in radians to (-pi, pi]. */
    public static double wrapPi(double a) {
        while (a > Math.PI) {
            a -= 2 * Math.PI;
        }
        while (a <= -Math.PI) {
            a += 2 * Math.PI;
        }
        return a;
    }

    /** -1 for negative numbers, +1 otherwise (including zero). */
    public static double sgn(double x) {
        return x < 0 ? -1 : 1;
    }

    public static double dist(Point a, Point b) {
        double dx = b.x - a.x;
        double dy = b.y - a.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /** Negation that keeps 0 as +0 so mirrored files never contain "-0". */
    static double negate(double v) {
        return v == 0 ? 0.0 : -v;
    }

    /** Shortest distance from a point to a polyline (the true cross-track distance). */
    public static double distanceToPath(Point q, Point[] points) {
        double best = Double.MAX_VALUE;
        for (int i = 0; i < points.length - 1; i++) {
            Point a = points[i];
            Point b = points[i + 1];
            double dx = b.x - a.x;
            double dy = b.y - a.y;
            double len2 = dx * dx + dy * dy;
            double t = len2 == 0 ? 0 : ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2;
            t = Math.max(0, Math.min(1, t));
            double ex = q.x - (a.x + t * dx);
            double ey = q.y - (a.y + t * dy);
            best = Math.min(best, Math.sqrt(ex * ex + ey * ey));
        }
        return best;
    }

    /** Total length of a polyline. */
    public static double pathLength(Point[] points) {
        double sum = 0;
        for (int i = 0; i < points.length - 1; i++) {
            sum += dist(points[i], points[i + 1]);
        }
        return sum;
    }
}
