package org.blucruftc.pathing.hardware;

/** The two sides of a tank / differential drive. Powers are in [-1, 1], positive = forward. */
public interface TankDrive {
    void setPowers(double left, double right);
}
