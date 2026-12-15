package org.firstinspires.ftc.teamcode.pathing;

import com.qualcomm.hardware.gobilda.GoBildaPinpointDriver;
import com.qualcomm.robotcore.hardware.DcMotorSimple;

import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.RobotProfile;

import java.io.File;

/**
 * Blu Pathing quickstart: every robot-specific value lives here. Edit this file first.
 *
 * <p>The values below are FTC #6417 Blu Cru's 2025-26 DECODE robot. Change them to match yours,
 * then run the "Blu Pathing Tuning" OpMode.
 */
public final class Constants {
    private Constants() {
    }

    // ---------------------------------------------------------------- drive motors

    /** Configuration names of the motors on each side (2 or 3 per side). */
    public static String[] LEFT_MOTORS = {"FL", "BL"};
    public static String[] RIGHT_MOTORS = {"FR", "BR"};

    /**
     * Set these so positive power drives each side FORWARD. Check with
     * "Blu Pathing Tuning" -> "Motor directions".
     */
    public static DcMotorSimple.Direction LEFT_DIRECTION = DcMotorSimple.Direction.FORWARD;
    public static DcMotorSimple.Direction RIGHT_DIRECTION = DcMotorSimple.Direction.REVERSE;

    // ---------------------------------------------------------------- goBILDA Pinpoint

    public static String PINPOINT_NAME = "pinpoint";

    /** Pod offsets in millimetres, exactly as passed to GoBildaPinpointDriver.setOffsets(x, y). */
    public static double PINPOINT_X_OFFSET_MM = 138.5;
    public static double PINPOINT_Y_OFFSET_MM = 94.05;

    public static GoBildaPinpointDriver.GoBildaOdometryPods PINPOINT_PODS =
            GoBildaPinpointDriver.GoBildaOdometryPods.goBILDA_4_BAR_POD;

    /**
     * Set these so driving forward increases x and sliding left increases y. Check with
     * "Blu Pathing Tuning" -> "Localizer".
     */
    public static GoBildaPinpointDriver.EncoderDirection PINPOINT_X_DIRECTION =
            GoBildaPinpointDriver.EncoderDirection.FORWARD;
    public static GoBildaPinpointDriver.EncoderDirection PINPOINT_Y_DIRECTION =
            GoBildaPinpointDriver.EncoderDirection.REVERSED;

    // ---------------------------------------------------------------- files on the robot

    public static final File DIR = new File("/sdcard/FIRST/blucru-pathing");
    public static final File PATHS_DIR = new File(DIR, "paths");
    public static final File LOGS_DIR = new File(DIR, "logs");
    /** Written by the auto tuner. Used instead of the values below when it exists. */
    public static final File FOLLOWER_FILE = new File(DIR, "follower.json");
    /** Written by the characterization routine; import it into the Blu Pathing visualizer. */
    public static final File ROBOT_FILE = new File(DIR, "robot.json");

    // ---------------------------------------------------------------- follower gains

    /** Follower gains in code. These are 6417's tuned values. */
    public static FollowerConfig defaultFollowerConfig() {
        return new FollowerConfig()
                .setLookahead(15.0)
                .setMinLookahead(2.0)
                .setLookaheadScale(0.85)
                .setPLinear(0.038)
                .setDLinear(0.0082)
                .setKSLinear(0.05)
                .setPHeading(0.02)
                .setDHeading(0.1)
                .setKSHeading(0.05)
                .setKCTE(0.015)
                .setTangentBlendDistance(10.0)
                .setReverseEnterDeg(130.0)
                .setReverseExitDeg(80.0)
                .setEndTolerance(1.5)
                .setHeadingTolerance(5.0)
                .setStopDistance(0.5)
                .setHeadingSpeedScaling(true)
                .setMinSpeedScale(0.1);
    }

    /** The tuned follower.json from the robot if there is one, otherwise the gains above. */
    public static FollowerConfig followerConfig() {
        if (FOLLOWER_FILE.exists()) {
            try {
                return FollowerConfig.load(FOLLOWER_FILE);
            } catch (Exception e) {
                // Unreadable file: fall back to the gains in code.
            }
        }
        return defaultFollowerConfig();
    }

    // ---------------------------------------------------------------- robot profile

    /**
     * What the characterization routine cannot measure. The rest (track width, top speed, static
     * power, time constants) is measured and saved to robot.json.
     */
    public static RobotProfile defaultRobotProfile() {
        RobotProfile p = new RobotProfile();
        p.name = "6417 DECODE";
        p.length = 18;
        p.width = 18;
        p.weightLb = 45;
        p.trackWidth = 15.0;
        p.vMax = 55.0;
        p.staticPower = 0.05;
        p.tau = 0.15;
        p.tauCoast = 0.6;
        return p;
    }

    /** The measured robot.json from the robot if there is one, otherwise the profile above. */
    public static RobotProfile robotProfile() {
        if (ROBOT_FILE.exists()) {
            try {
                return RobotProfile.load(ROBOT_FILE);
            } catch (Exception e) {
                // Unreadable file: fall back to the profile in code.
            }
        }
        return defaultRobotProfile();
    }
}
