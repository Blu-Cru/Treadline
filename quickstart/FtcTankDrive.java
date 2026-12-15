package org.firstinspires.ftc.teamcode.pathing;

import com.qualcomm.robotcore.hardware.DcMotor;
import com.qualcomm.robotcore.hardware.DcMotorEx;
import com.qualcomm.robotcore.hardware.DcMotorSimple;
import com.qualcomm.robotcore.hardware.HardwareMap;

import org.blucruftc.pathing.hardware.TankDrive;

/**
 * A tank / 6-wheel drive with 2 or 3 motors per side. Motors run open loop and FLOAT at zero
 * power, as on FTC #6417's robot (the follower's gains were tuned that way).
 */
public class FtcTankDrive implements TankDrive {
    private final DcMotorEx[] left;
    private final DcMotorEx[] right;
    private double leftPower, rightPower;

    /** Uses the names and directions in {@link Constants}. */
    public FtcTankDrive(HardwareMap hardwareMap) {
        this(hardwareMap, Constants.LEFT_MOTORS, Constants.RIGHT_MOTORS, Constants.LEFT_DIRECTION, Constants.RIGHT_DIRECTION);
    }

    public FtcTankDrive(HardwareMap hardwareMap, String[] leftNames, String[] rightNames,
                        DcMotorSimple.Direction leftDirection, DcMotorSimple.Direction rightDirection) {
        left = init(hardwareMap, leftNames, leftDirection);
        right = init(hardwareMap, rightNames, rightDirection);
    }

    private static DcMotorEx[] init(HardwareMap hardwareMap, String[] names, DcMotorSimple.Direction direction) {
        DcMotorEx[] motors = new DcMotorEx[names.length];
        for (int i = 0; i < names.length; i++) {
            DcMotorEx m = hardwareMap.get(DcMotorEx.class, names[i]);
            m.setDirection(direction);
            m.setMode(DcMotor.RunMode.RUN_WITHOUT_ENCODER);
            m.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.FLOAT);
            m.setPower(0);
            motors[i] = m;
        }
        return motors;
    }

    @Override
    public void setPowers(double leftPower, double rightPower) {
        this.leftPower = leftPower;
        this.rightPower = rightPower;
        for (DcMotorEx m : left) {
            m.setPower(leftPower);
        }
        for (DcMotorEx m : right) {
            m.setPower(rightPower);
        }
    }

    /** The power last sent to the left side. */
    public double getLeftPower() {
        return leftPower;
    }

    /** The power last sent to the right side. */
    public double getRightPower() {
        return rightPower;
    }

    /** Arcade drive for testing: forward and turn in [-1, 1], turn positive = counter-clockwise. */
    public void arcade(double forward, double turn) {
        double l = forward - turn;
        double r = forward + turn;
        double max = Math.max(1.0, Math.max(Math.abs(l), Math.abs(r)));
        setPowers(l / max, r / max);
    }

    public void setZeroPowerBehavior(DcMotor.ZeroPowerBehavior behavior) {
        for (DcMotorEx m : left) {
            m.setZeroPowerBehavior(behavior);
        }
        for (DcMotorEx m : right) {
            m.setZeroPowerBehavior(behavior);
        }
    }
}
