package org.blucruftc.pathing.hardware;

import org.blucruftc.pathing.Pose;

/**
 * A source of robot pose and velocity. Inches, radians, FTC field frame (heading 0 = +x,
 * counter-clockwise positive).
 */
public interface Localizer {
    /** Reads the sensor. The follower calls this once per loop. */
    void update();

    /** Pose from the last {@link #update()}; heading in radians. */
    Pose getPose();

    /** Field-frame x velocity in in/s. */
    double getVx();

    /** Field-frame y velocity in in/s. */
    double getVy();

    /** Angular velocity in rad/s, counter-clockwise positive. */
    double getOmega();

    void setPose(Pose p);
}
