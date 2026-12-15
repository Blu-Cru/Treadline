package org.blucruftc.pathing.sim;

import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.hardware.Localizer;

/** A perfect {@link Localizer} that reads the simulated robot (spec section 5, "localizer reading"). */
public final class SimLocalizer implements Localizer {
    private final TankSim sim;
    private Pose pose;
    private double vx, vy, omega;

    public SimLocalizer(TankSim sim) {
        this.sim = sim;
        update();
    }

    @Override
    public void update() {
        pose = sim.getPose();
        double vlin = sim.getLinearVelocity();
        vx = vlin * Math.cos(sim.h);
        vy = vlin * Math.sin(sim.h);
        omega = sim.getOmega();
    }

    @Override
    public Pose getPose() {
        return pose;
    }

    @Override
    public double getVx() {
        return vx;
    }

    @Override
    public double getVy() {
        return vy;
    }

    @Override
    public double getOmega() {
        return omega;
    }

    @Override
    public void setPose(Pose p) {
        sim.setPose(p);
        update();
    }
}
