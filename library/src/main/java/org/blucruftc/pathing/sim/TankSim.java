package org.blucruftc.pathing.sim;

import org.blucruftc.pathing.MathUtil;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;

/**
 * The simulator plant model (spec section 5): each side is a first-order lag toward a speed set
 * by its power, with a static-friction deadband, integrated at 1 ms with the midpoint rule.
 * The browser visualizer implements the same model.
 */
public final class TankSim {
    /** Physics step (s). */
    public static final double DT = 0.001;

    public final RobotProfile profile;
    public double x, y;
    /** Heading in radians, (-pi, pi]. */
    public double h;
    /** Left and right side speeds (in/s). */
    public double vL, vR;

    public TankSim(RobotProfile profile) {
        this.profile = profile;
    }

    /** Places the robot and stops it. */
    public void reset(Pose pose) {
        x = pose.x;
        y = pose.y;
        h = pose.heading;
        vL = 0;
        vR = 0;
    }

    /** Moves the robot without changing its wheel speeds (what a localizer reset does). */
    public void setPose(Pose pose) {
        x = pose.x;
        y = pose.y;
        h = pose.heading;
    }

    public Pose getPose() {
        return new Pose(x, y, h);
    }

    public double getLinearVelocity() {
        return (vL + vR) / 2;
    }

    public double getOmega() {
        return (vR - vL) / profile.trackWidth;
    }

    private double side(double v, double u) {
        double ue = u * (profile.voltage / 12);
        double vT;
        if (Math.abs(ue) <= profile.staticPower) {
            vT = 0;
        } else {
            vT = MathUtil.sgn(ue) * (Math.abs(ue) - profile.staticPower) / (1 - profile.staticPower) * profile.vMax;
        }
        double T = (Math.abs(u) < 1e-9) ? profile.tauCoast : profile.tau;
        return vT + (v - vT) * Math.exp(-DT / T);
    }

    /** One 1 ms physics step with the given wheel powers. */
    public void step(double uLeft, double uRight) {
        vL = side(vL, uLeft);
        vR = side(vR, uRight);
        double vlin = (vL + vR) / 2;
        double omega = (vR - vL) / profile.trackWidth;
        double hm = h + omega * DT / 2;
        x += vlin * Math.cos(hm) * DT;
        y += vlin * Math.sin(hm) * DT;
        h = MathUtil.wrapPi(h + omega * DT);
    }

    /** Runs {@code ms} physics steps holding the powers. */
    public void advance(double uLeft, double uRight, int ms) {
        for (int i = 0; i < ms; i++) {
            step(uLeft, uRight);
        }
    }
}
