package org.blucruftc.pathing;

/** Robot velocity as the localizer reports it: vx, vy field-frame in/s, omega in rad/s. */
public final class Velocity {
    public final double vx;
    public final double vy;
    public final double omega;

    public Velocity(double vx, double vy, double omega) {
        this.vx = vx;
        this.vy = vy;
        this.omega = omega;
    }

    /** Speed over the ground in in/s. */
    public double speed() {
        return Math.sqrt(vx * vx + vy * vy);
    }
}
