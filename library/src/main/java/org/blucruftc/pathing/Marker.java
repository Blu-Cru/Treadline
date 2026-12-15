package org.blucruftc.pathing;

/** A callback that fires once when a path segment's progress (0..1) first reaches {@code at}. */
public final class Marker {
    public final double at;
    /** Event name bound with {@link PathChain#on}; may be null for a lambda marker. */
    public final String name;
    /** Inline action; may be null. */
    public final Runnable action;

    public Marker(double at, String name, Runnable action) {
        this.at = at;
        this.name = name;
        this.action = action;
    }
}
