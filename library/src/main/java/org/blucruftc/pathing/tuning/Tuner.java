package org.blucruftc.pathing.tuning;

import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.Velocity;

/**
 * A tuning routine written as a step-able state machine, so the same code runs on the robot and
 * in the simulator. Call {@link #update} once per loop with fresh localizer data and send the
 * returned powers to the drive.
 */
public interface Tuner {
    /**
     * @param timeNanos a monotonic clock reading (ns)
     * @param pose      current pose (heading in radians)
     * @param velocity  current velocity (field-frame in/s, rad/s)
     * @return the wheel powers to apply now, a status text, and whether the routine has finished
     */
    TunerOutput update(long timeNanos, Pose pose, Velocity velocity);

    boolean isDone();
}
