package org.firstinspires.ftc.teamcode.pathing;

import com.qualcomm.robotcore.eventloop.opmode.Autonomous;
import com.qualcomm.robotcore.eventloop.opmode.LinearOpMode;

import org.blucruftc.pathing.Follower;
import org.blucruftc.pathing.PathBuilder;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.remote.RemoteLink;
import org.blucruftc.pathing.remote.RemoteState;

import java.io.File;

/**
 * Blu Pathing example autonomous.
 *
 * <p>Shows the two ways to get a path: build it in code with {@link PathBuilder}, or load a
 * {@code *.path.json} drawn in the Blu Pathing visualizer from the robot's storage. Paths are
 * written for blue and mirrored for red.
 *
 * <p>Press X (blue) or B (red) during init. If
 * {@code /sdcard/FIRST/blucru-pathing/paths/example.path.json} exists it is used instead of the
 * path built in code.
 */
@Autonomous(name = "Blu Pathing Example Auto", group = "Blu Pathing")
public class ExampleAuto extends LinearOpMode {
    private boolean intakeOn = false;
    private int shots = 0;

    /** A DECODE-style close auto for BLUE: back away from the goal, shoot, collect, come back. */
    private PathChain buildBlue() {
        return new PathBuilder()
                .startPose(-53.66, -51.5, 49.8)                               // degrees
                .driveTo(-41.27, -38.87)                                      // from the start pose; forward or reverse, chosen automatically
                    .timeout(1500)
                .turnToPoint(-56.75, -59.25)                                  // face the goal
                    .timeout(1000)
                .waitUntil("shooterReady", 2000)
                .event("shoot")
                .waitMs(400)
                .driveForwardTo(new Point(-24, -30), new Point(-12, -44))    // continues from where the last path ended
                    .maxPower(0.7)
                    .marker(0.4, "intakeOn")
                .driveReverseTo(new Point(-24, -30), new Point(-41.27, -38.87))
                    .marker(0.2, "intakeOff")
                .turnToPoint(-56.75, -59.25)
                .event("shoot")
                .run(() -> telemetry.addLine("chain finished"))
                .build();
    }

    @Override
    public void runOpMode() {
        FtcTankDrive drive = new FtcTankDrive(hardwareMap);
        PinpointLocalizer localizer = new PinpointLocalizer(hardwareMap);
        localizer.resetAndCalibrate();
        Follower follower = new Follower(Constants.followerConfig(), drive, localizer);

        // 1. Get the blue path: from a visualizer file if there is one, otherwise from code.
        File file = new File(Constants.PATHS_DIR, "example.path.json");
        PathChain blue;
        String source;
        try {
            blue = file.exists() ? PathChain.load(file) : buildBlue();
            source = file.exists() ? file.getName() : "built in code";
        } catch (Exception e) {
            blue = buildBlue();
            source = "built in code (could not read " + file.getName() + ": " + e.getMessage() + ")";
        }

        // 2. Bind the named events, markers and conditions to robot actions. Bindings made before
        //    mirrored() carry over to the mirrored chain.
        blue.on("intakeOn", () -> intakeOn = true)
            .on("intakeOff", () -> intakeOn = false)
            .on("shoot", () -> shots++)
            .when("shooterReady", () -> true);      // replace with e.g. shooter::atSpeed

        // 3. Pick the alliance. Red is the mirror image: (x, y, heading) -> (x, -y, -heading).
        boolean red = false;
        while (opModeInInit()) {
            if (gamepad1.x) red = false;
            if (gamepad1.b) red = true;
            telemetry.addLine("Blu Pathing Example Auto");
            telemetry.addData("Path", source);
            telemetry.addData("Alliance (X blue / B red)", red ? "RED" : "BLUE");
            telemetry.update();
        }
        PathChain chain = red ? blue.mirrored() : blue;

        // 4. Tell the localizer where the robot starts, then follow.
        Pose start = chain.getStartPose();
        if (start != null) {
            localizer.setPose(start);
        }
        follower.follow(chain);

        // Optional: shows the robot and its path live on the field in the visualizer during
        // practice (open http://192.168.43.1:8080/blupathing/ on a laptop on the robot's Wi-Fi).
        RemoteState live = new RemoteState("Blu Pathing Example Auto")
                .screen(RemoteState.SCREEN_RUNNING, "Blu Pathing Example Auto").path(chain);
        RemoteLink.get().clearTrace();

        while (opModeIsActive() && follower.isBusy()) {
            follower.update();      // reads the localizer, advances the chain, writes motor powers

            Pose p = follower.getPose();
            RemoteLink.get().publish(live.pose(p));
            RemoteLink.get().trace(p, follower.getLeftPower(), follower.getRightPower(), follower.getVelocity().speed());
            telemetry.addData("Segment", "%d / %d", follower.getSegmentIndex() + 1, chain.size());
            telemetry.addData("Pose", "%.1f, %.1f, %.1f deg", p.x, p.y, p.getHeadingDegrees());
            telemetry.addData("Intake", intakeOn ? "on" : "off");
            telemetry.addData("Shots", shots);
            telemetry.update();
        }
        follower.stop();
    }
}
