package org.blucruftc.pathing.tuning;

/** What a {@link Tuner} wants this loop. */
public final class TunerOutput {
    public final double left;
    public final double right;
    /** Human-readable progress, possibly several lines. */
    public final String status;
    public final boolean done;

    public TunerOutput(double left, double right, String status, boolean done) {
        this.left = left;
        this.right = right;
        this.status = status;
        this.done = done;
    }
}
