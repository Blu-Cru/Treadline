package org.blucruftc.pathing.sim;

import org.blucruftc.pathing.hardware.TankDrive;

/** A {@link TankDrive} that holds the commanded powers for the simulator to apply. */
public final class SimTankDrive implements TankDrive {
    public double left, right;

    @Override
    public void setPowers(double left, double right) {
        this.left = Math.max(-1, Math.min(1, left));
        this.right = Math.max(-1, Math.min(1, right));
    }
}
