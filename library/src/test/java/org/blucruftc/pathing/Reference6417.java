package org.blucruftc.pathing;

/**
 * FTC #6417's controller transcribed verbatim from the Decode repository, minus the FTC SDK,
 * dashboard, telemetry and debug-logging dependencies:
 *
 * <ul>
 *   <li>{@code PurePursuitComputer} (getLineIntersections, findOptimalGoToPoint, computeRotAndXY)</li>
 *   <li>{@code SixWheelPID} (getLinearVel, shouldDriveBackwards, getHeadingVelToTargetTurnTo)</li>
 *   <li>{@code PDController.calculate(errorPos, errorVel)} (a dot product with (p, d))</li>
 *   <li>{@code SixWheelDrive.write()} PID and TURN cases, {@code followPath}, {@code turnTo}</li>
 *   <li>{@code SixWheelKinematics.getPowers}</li>
 * </ul>
 *
 * Used only by {@link EquivalenceTest} to prove the library's clean implementation produces
 * identical wheel powers. Do not "tidy" the math in this file.
 */
final class Reference6417 {
    static final class Point2d {
        final double x, y;

        Point2d(double x, double y) {
            this.x = x;
            this.y = y;
        }

        double getX() {
            return x;
        }

        double getY() {
            return y;
        }
    }

    static final class Pose2d {
        final double x, y, h;

        Pose2d(double x, double y, double h) {
            this.x = x;
            this.y = y;
            this.h = h;
        }

        double getX() {
            return x;
        }

        double getY() {
            return y;
        }

        double getH() {
            return h;
        }
    }

    /** PDController.calculate(errorPos, errorVel) = (errorPos, errorVel) dot (p, d). */
    static final class PDController {
        final double p, d;

        PDController(double p, double d) {
            this.p = p;
            this.d = d;
        }

        double calculate(double errorPos, double errorVel) {
            return errorPos * p + errorVel * d;
        }
    }

    // ------------------------------------------------------------------ SixWheelPID

    static final class SixWheelPID {
        private PDController xy;
        private PDController rTurnTo;

        public static double STOP_DISTANCE = 0.5;
        public static boolean ENABLE_HEADING_SPEED_SCALING = true;
        public static double MIN_SPEED_MULTIPLIER = 0.1;

        public static double pXY = 0.038, dXY = 0.0082, kS = 0.05;
        public static double pRTurnTo = 0.02, dRTurnTo = 0.1, ffTurnTo = 0.05;

        public static double Kp_CTE = 0.015;
        public static double TANGENT_BLEND_DISTANCE = 10.0;

        private boolean wasDriverBackwards = false;
        public static double BACKWARDS_THRESHOLD = 130.0;
        public static double FORWARDS_THRESHOLD = 80.0;

        public SixWheelPID() {
            xy = new PDController(pXY, dXY);
            rTurnTo = new PDController(pRTurnTo, dRTurnTo);
        }

        public void resetBackwardsDrivingState() {
            wasDriverBackwards = false;
        }

        public double getLinearVel(double dist, Pose2d robotVel, boolean isDrivingBackwards, double headingErrorDeg) {
            if (dist < STOP_DISTANCE) {
                return 0;
            }

            double robotVelXY = Math.sqrt(robotVel.getX() * robotVel.getX() + robotVel.getY() * robotVel.getY());

            double error = dist;

            double linearVel = xy.calculate(error, -robotVelXY);

            if (Math.abs(linearVel) > 0.001) {
                linearVel += Math.signum(linearVel) * kS;
            }

            if (ENABLE_HEADING_SPEED_SCALING) {
                double cosineMultiplier = Math.abs(Math.cos(Math.toRadians(headingErrorDeg)));
                double speedMultiplier = Math.max(MIN_SPEED_MULTIPLIER, cosineMultiplier);
                linearVel *= speedMultiplier;
            }

            if (isDrivingBackwards) {
                linearVel = -linearVel;
            }

            return linearVel;
        }

        public boolean shouldDriveBackwards(Pose2d robotPose, Point2d goalPoint) {
            double robotHeading = Math.toDegrees(robotPose.getH());
            double turnReq = Math.toDegrees(Math.atan2(goalPoint.getY() - robotPose.getY(), goalPoint.getX() - robotPose.getX()));

            double deltaAngle = turnReq - robotHeading;

            while (deltaAngle > 180) {
                deltaAngle -= 360;
            }
            while (deltaAngle <= -180) {
                deltaAngle += 360;
            }

            double absDeltaAngle = Math.abs(deltaAngle);

            if (wasDriverBackwards) {
                if (absDeltaAngle < FORWARDS_THRESHOLD) {
                    wasDriverBackwards = false;
                    return false;
                }
                return true;
            } else {
                if (absDeltaAngle > BACKWARDS_THRESHOLD) {
                    wasDriverBackwards = true;
                    return true;
                }
                return false;
            }
        }

        public double getHeadingVelToTargetTurnTo(Pose2d robotPose, double targetHeadingDegrees, double angleVel) {
            double robotHeading = Math.toDegrees(robotPose.getH());
            double deltaAngle = targetHeadingDegrees - robotHeading;

            while (deltaAngle > 180) {
                deltaAngle -= 360;
            }
            while (deltaAngle <= -180) {
                deltaAngle += 360;
            }

            double headingVel = rTurnTo.calculate(deltaAngle, -angleVel);

            if (Math.abs(headingVel) > 0.001) {
                headingVel += Math.signum(headingVel) * ffTurnTo;
            }

            return headingVel;
        }
    }

    // ------------------------------------------------------------------ PurePursuitComputer

    static final class PurePursuitComputer {
        private int lastFoundIndex;
        private double dist;

        public static double MIN_LOOKAHEAD = 2.0;
        public static double LOOKAHEAD_SCALE_FACTOR = 0.85;

        public PurePursuitComputer() {
            lastFoundIndex = 0;
        }

        public void resetLastFoundIndex() {
            lastFoundIndex = 0;
        }

        public double sgn(double x) {
            if (x < 0) {
                return -1;
            }
            return 1;
        }

        public Point2d[] getLineIntersections(Point2d p1, Point2d p2, Pose2d robotPose, double lookAheadDist) {

            Point2d p1Shifted = new Point2d(p1.getX() - robotPose.getX(), p1.getY() - robotPose.getY());
            Point2d p2Shifted = new Point2d(p2.getX() - robotPose.getX(), p2.getY() - robotPose.getY());

            double dx = p2Shifted.getX() - p1Shifted.getX();
            double dy = p2Shifted.getY() - p1Shifted.getY();

            double dr = Math.sqrt(dx * dx + dy * dy);

            double D = p1Shifted.getX() * p2Shifted.getY() - p2Shifted.getX() * p1Shifted.getY();

            double discriminant = lookAheadDist * lookAheadDist * dr * dr - D * D;

            Point2d sol1Unshifted = new Point2d((D * dy + sgn(dy) * dx * Math.sqrt(discriminant)) / (dr * dr),
                    (-D * dx + Math.abs(dy) * Math.sqrt(discriminant)) / (dr * dr));

            Point2d sol2Unshifted = new Point2d((D * dy - sgn(dy) * dx * Math.sqrt(discriminant)) / (dr * dr),
                    (-D * dx - Math.abs(dy) * Math.sqrt(discriminant)) / (dr * dr));

            Point2d sol1 = new Point2d(sol1Unshifted.getX() + robotPose.getX(), sol1Unshifted.getY() + robotPose.getY());
            Point2d sol2 = new Point2d(sol2Unshifted.getX() + robotPose.getX(), sol2Unshifted.getY() + robotPose.getY());

            boolean sol1XInRange = Math.min(p1.getX(), p2.getX()) - 0.5 <= sol1.getX()
                    && sol1.getX() <= Math.max(p1.getX(), p2.getX()) + 0.5;
            boolean sol1YInRange = Math.min(p1.getY(), p2.getY()) - 0.5 <= sol1.getY()
                    && sol1.getY() <= Math.max(p1.getY(), p2.getY()) + 0.5;
            boolean sol2XInRange = Math.min(p1.getX(), p2.getX()) - 0.5 <= sol2.getX()
                    && sol2.getX() <= Math.max(p1.getX(), p2.getX()) + 0.5;
            boolean sol2YInRange = Math.min(p1.getY(), p2.getY()) - 0.5 <= sol2.getY()
                    && sol2.getY() <= Math.max(p1.getY(), p2.getY()) + 0.5;

            boolean sol1InRange = sol1XInRange && sol1YInRange;
            boolean sol2InRange = sol2XInRange && sol2YInRange;

            if (sol1InRange && sol2InRange) {
                return new Point2d[]{sol1, sol2};
            } else if (sol1InRange && !sol2InRange) {
                return new Point2d[]{sol1};
            } else if (!sol1InRange && !sol2InRange) {
                return new Point2d[0];
            } else {

                return new Point2d[]{sol2};
            }
        }

        private double findDistBetween2Points(Point2d p1, Point2d p2) {
            double deltaX = p2.getX() - p1.getX();
            double deltaY = p2.getY() - p1.getY();

            return Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        }

        public Point2d findOptimalGoToPoint(Pose2d robotPose, Point2d[] path, double lookAheadDist) {

            double distToGoal = findDistBetween2Points(new Point2d(robotPose.getX(), robotPose.getY()),
                    path[path.length - 1]);

            double effectiveLookahead = Math.max(MIN_LOOKAHEAD,
                    Math.min(lookAheadDist, distToGoal * LOOKAHEAD_SCALE_FACTOR));

            if (distToGoal < effectiveLookahead) {
                dist = distToGoal;
                return path[path.length - 1];
            }

            Point2d goalPoint = null;
            Point2d[][] pointsSols = new Point2d[path.length - 1][2];
            for (int i = lastFoundIndex; i < path.length - 1; i++) {
                pointsSols[i] = getLineIntersections(path[i], path[i + 1], robotPose, effectiveLookahead);
            }

            for (int i = lastFoundIndex; i < pointsSols.length; i++) {
                Point2d[] sols = pointsSols[i];
                if (sols.length == 0) {
                    continue;
                }
                if (sols.length == 1) {
                    if (findDistBetween2Points(sols[0], path[i + 1]) > findDistBetween2Points(
                            new Point2d(robotPose.getX(), robotPose.getY()), path[i + 1])) {
                        lastFoundIndex = Math.min(i + 1, path.length - 2);
                    } else {
                        lastFoundIndex = i;
                        goalPoint = sols[0];
                        break;
                    }
                } else {
                    Point2d closerPoint = sols[1];

                    if (findDistBetween2Points(sols[0], path[i + 1]) < findDistBetween2Points(sols[1], path[i + 1])) {
                        closerPoint = sols[0];
                    }

                    if (findDistBetween2Points(closerPoint, path[i + 1]) > findDistBetween2Points(
                            new Point2d(robotPose.getX(), robotPose.getY()), path[i + 1])) {
                        lastFoundIndex = Math.min(i + 1, path.length - 2);
                    } else {
                        lastFoundIndex = i;
                        goalPoint = closerPoint;
                        break;
                    }

                }
            }

            if (goalPoint == null) {
                if (lastFoundIndex >= path.length - 1) {
                    lastFoundIndex = path.length - 2;
                }
                goalPoint = path[lastFoundIndex + 1];

            }

            dist = findDistBetween2Points(new Point2d(robotPose.getX(), robotPose.getY()), goalPoint);
            dist += findDistBetween2Points(goalPoint, path[lastFoundIndex + 1]);

            for (int i = lastFoundIndex + 1; i < path.length - 1; i++) {
                dist += findDistBetween2Points(path[i], path[i + 1]);
            }

            return goalPoint;
        }

        public double[] computeRotAndXY(Point2d[] path, Pose2d robotPose, Pose2d robotVel, double lookAheadDist,
                                        SixWheelPID pid, Boolean forceReverse) {
            Point2d goalPoint = findOptimalGoToPoint(robotPose, path, lookAheadDist);

            boolean isDrivingBackwards = (forceReverse != null) ? forceReverse : pid.shouldDriveBackwards(robotPose, goalPoint);

            Point2d p1 = path[lastFoundIndex];
            Point2d p2 = path[lastFoundIndex + 1];
            double segmentAngleRad = Math.atan2(p2.getY() - p1.getY(), p2.getX() - p1.getX());
            double segmentAngleDeg = Math.toDegrees(segmentAngleRad);

            double dx = p2.getX() - p1.getX();
            double dy = p2.getY() - p1.getY();
            double L = Math.sqrt(dx * dx + dy * dy);
            double cte = ((p2.getX() - p1.getX()) * (p1.getY() - robotPose.getY())
                    - (p1.getX() - robotPose.getX()) * (p2.getY() - p1.getY())) / L;

            double cteCorrection = cte * SixWheelPID.Kp_CTE * 57.2958;

            double targetHeadingDeg;
            double distToEnd = dist;

            double lookAheadHeadingDeg = Math
                    .toDegrees(Math.atan2(goalPoint.getY() - robotPose.getY(), goalPoint.getX() - robotPose.getX()));

            if (distToEnd < SixWheelPID.TANGENT_BLEND_DISTANCE && lastFoundIndex == path.length - 2) {
                double weight = Math.max(0, distToEnd / SixWheelPID.TANGENT_BLEND_DISTANCE);
                targetHeadingDeg = (weight * lookAheadHeadingDeg) + ((1.0 - weight) * segmentAngleDeg);
            } else {
                targetHeadingDeg = lookAheadHeadingDeg;
            }

            targetHeadingDeg += cteCorrection;

            double robotHeading = Math.toDegrees(robotPose.getH());
            double deltaAngle = targetHeadingDeg - robotHeading;

            while (deltaAngle > 180) {
                deltaAngle -= 360;
            }
            while (deltaAngle <= -180) {
                deltaAngle += 360;
            }

            if (isDrivingBackwards) {
                if (deltaAngle > 0) {
                    deltaAngle -= 180;
                } else {
                    deltaAngle += 180;
                }
            }

            double linear = pid.getLinearVel(dist, robotVel, isDrivingBackwards, deltaAngle);

            double adjustedTargetHeadingDeg = isDrivingBackwards ? targetHeadingDeg + 180 : targetHeadingDeg;

            double rot = pid.getHeadingVelToTargetTurnTo(robotPose, adjustedTargetHeadingDeg, robotVel.getH());

            return new double[]{linear, rot};
        }
    }

    // ------------------------------------------------------------------ SixWheelKinematics

    static double[] getPowers(double x, double rot) {
        double left = x + rot;
        double right = x - rot;

        double max = Math.max(Math.abs(left), Math.abs(right));

        if (max > 1) {
            left /= max;
            right /= max;
        }

        return new double[]{left, right};
    }

    // ------------------------------------------------------------------ SixWheelDrive (PID / TURN / IDLE)

    static final class SixWheelDrive {
        enum State {IDLE, PID, TURN}

        public static double LOOK_AHEAD_DIST = 15.0;
        public static double END_TOLERANCE = 1.5;
        public static double HEADING_TOLERANCE = 5.0;

        private Point2d[] path;
        private Double targetHeading;
        private Boolean forceReverse = null;
        private final PurePursuitComputer computer = new PurePursuitComputer();
        private final SixWheelPID pid = new SixWheelPID();
        State dtState = State.IDLE;
        /** Last {left, right} written to the motors by drive(x, r). */
        double[] motorPowers = {0, 0};

        void drive(double x, double r) {
            motorPowers = getPowers(x, r);
        }

        public void followPath(Point2d[] path, Boolean reverse) {
            this.path = path;
            this.targetHeading = null;
            this.forceReverse = reverse;
            computer.resetLastFoundIndex();
            pid.resetBackwardsDrivingState();
            dtState = State.PID;
        }

        public void turnTo(double headingDegrees) {
            this.targetHeading = headingDegrees;
            this.path = null;
            dtState = State.TURN;
        }

        public void switchToIdle() {
            drive(0, 0);
            dtState = State.IDLE;
        }

        /** SixWheelDrive.write() with the localizer's pose and velocity passed in. */
        public void write(Pose2d pose, Pose2d vel) {
            switch (dtState) {
                case IDLE:
                    break;
                case PID:
                    if (path != null && path.length > 0) {
                        Point2d endPoint = path[path.length - 1];
                        double distToEnd = Math.sqrt(
                                Math.pow(pose.getX() - endPoint.getX(), 2) +
                                        Math.pow(pose.getY() - endPoint.getY(), 2));

                        if (distToEnd < END_TOLERANCE) {
                            switchToIdle();
                            break;
                        }
                    }

                    double[] powers = computer.computeRotAndXY(path, pose, vel,
                            LOOK_AHEAD_DIST, pid, forceReverse);
                    double driveScale = 1.0;
                    drive(powers[0] * driveScale, -powers[1] * driveScale);
                    break;
                case TURN:
                    if (targetHeading == null) {
                        switchToIdle();
                        break;
                    }

                    double robotHeadingDeg = Math.toDegrees(pose.getH());
                    double headingError = targetHeading - robotHeadingDeg;

                    while (headingError > 180) {
                        headingError -= 360;
                    }
                    while (headingError <= -180) {
                        headingError += 360;
                    }

                    if (Math.abs(headingError) < HEADING_TOLERANCE) {
                        switchToIdle();
                        break;
                    }

                    double rotVel = pid.getHeadingVelToTargetTurnTo(pose, targetHeading,
                            vel.getH());
                    drive(0, -rotVel);
                    break;
            }
        }
    }
}
