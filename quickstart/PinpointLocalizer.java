package org.firstinspires.ftc.teamcode.pathing;

import com.qualcomm.hardware.gobilda.GoBildaPinpointDriver;
import com.qualcomm.robotcore.hardware.HardwareMap;

import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.hardware.Localizer;
import org.firstinspires.ftc.robotcore.external.navigation.AngleUnit;
import org.firstinspires.ftc.robotcore.external.navigation.DistanceUnit;
import org.firstinspires.ftc.robotcore.external.navigation.Pose2D;
import org.firstinspires.ftc.robotcore.external.navigation.UnnormalizedAngleUnit;

/**
 * goBILDA Pinpoint odometry computer as a Blu Pathing {@link Localizer}: inches, radians, field
 * frame. Uses the driver that ships with the FTC SDK (10.2 and newer).
 */
public class PinpointLocalizer implements Localizer {
    private final GoBildaPinpointDriver pinpoint;
    private Pose pose = new Pose(0, 0, 0);
    private double vx, vy, omega;

    /** Uses the name, offsets, pod type and directions in {@link Constants}. */
    public PinpointLocalizer(HardwareMap hardwareMap) {
        this(hardwareMap.get(GoBildaPinpointDriver.class, Constants.PINPOINT_NAME));
    }

    public PinpointLocalizer(GoBildaPinpointDriver pinpoint) {
        this.pinpoint = pinpoint;
        pinpoint.setOffsets(Constants.PINPOINT_X_OFFSET_MM, Constants.PINPOINT_Y_OFFSET_MM, DistanceUnit.MM);
        pinpoint.setEncoderResolution(Constants.PINPOINT_PODS);
        pinpoint.setEncoderDirections(Constants.PINPOINT_X_DIRECTION, Constants.PINPOINT_Y_DIRECTION);
    }

    /** Zeroes the pose and recalibrates the IMU. The robot must be still for about 0.3 s. */
    public void resetAndCalibrate() {
        pinpoint.resetPosAndIMU();
    }

    @Override
    public void update() {
        pinpoint.update();
        Pose2D p = pinpoint.getPosition();
        pose = new Pose(p.getX(DistanceUnit.INCH), p.getY(DistanceUnit.INCH), p.getHeading(AngleUnit.RADIANS));
        vx = pinpoint.getVelX(DistanceUnit.INCH);
        vy = pinpoint.getVelY(DistanceUnit.INCH);
        omega = pinpoint.getHeadingVelocity(UnnormalizedAngleUnit.RADIANS);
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
        pinpoint.setPosition(new Pose2D(DistanceUnit.INCH, p.x, p.y, AngleUnit.RADIANS, p.heading));
        pose = p;
    }

    public GoBildaPinpointDriver getDriver() {
        return pinpoint;
    }
}
