package org.blucruftc.pathing;

/** Which way the robot drives along a path segment. */
public enum Direction {
    /** Choose forward or reverse automatically (with hysteresis). */
    AUTO,
    FORWARD,
    REVERSE;

    public String jsonName() {
        return name().toLowerCase(java.util.Locale.US);
    }

    public static Direction fromJson(String s) {
        if (s == null) return AUTO;
        if (s.equalsIgnoreCase("forward")) return FORWARD;
        if (s.equalsIgnoreCase("reverse")) return REVERSE;
        return AUTO;
    }
}
