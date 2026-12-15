package org.blucruftc.pathing.tuning;

import org.blucruftc.pathing.MathUtil;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.Velocity;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Automatic drivetrain characterization. It measures everything the simulator's robot profile
 * needs (spec sections 5 and 6.2) using only the localizer:
 *
 * <ol>
 *   <li><b>Static power</b>, linear then angular: a slow power ramp, forward and back (then
 *       turning each way), until the robot moves.</li>
 *   <li><b>vMax and tau</b>: steps at several powers, each driven out and then back so the robot
 *       ends near where it started. The steady speed of each step comes from fitting the rise
 *       curve; vMax is a least-squares line of steady speed against power, read at full power.</li>
 *   <li><b>tauCoast</b>: the coast-down at zero power after each step.</li>
 *   <li><b>trackWidth</b>: a spin in place each way; effective track width = 2 * wheel speed / omega.</li>
 * </ol>
 *
 * Needs a clear straight lane of {@link #distanceBudget} inches ahead of the robot. There are no
 * built-in limits beyond the routine itself: stop the OpMode to abort.
 */
public final class Characterizer implements Tuner {
    // ---------------------------------------------------------------- parameters (set before the first update)

    /** Longest distance a step may cover, including its coast-down (in). */
    public double distanceBudget = 72;
    /** Powers for the vMax / tau steps. */
    public double[] stepPowers = {0.3, 0.5, 0.7, 0.9};
    /** Ramp rate for the static-power tests (power per second). */
    public double rampRate = 0.02;
    /** Power for the track-width spin. */
    public double spinPower = 0.5;
    /** How far each track-width spin turns (deg). */
    public double spinAngleDeg = 540;
    /** Battery voltage during the run; powers are normalized to 12 V with it. */
    public double batteryVoltage = 12.0;
    /** Linear speed that counts as "moving" (in/s). */
    public double moveSpeed = 0.5;
    /** Angular speed that counts as "moving" (rad/s). */
    public double moveOmega = 0.07;
    /** The ramp keeps going to this multiple of the "moving" speed to collect points for the fit. */
    public double rampOvershoot = 6;
    /** The robot is at rest when it has been below the "moving" speeds for this long (s). */
    public double restSeconds = 0.25;

    // ---------------------------------------------------------------- script

    private enum Kind {RAMP_LINEAR, RAMP_ANGULAR, STEP, SPIN}

    private static final class Phase {
        final Kind kind;
        final double sign;
        final double power;

        Phase(Kind kind, double sign, double power) {
            this.kind = kind;
            this.sign = sign;
            this.power = power;
        }
    }

    private final RobotProfile base;
    private final List<Phase> script = new ArrayList<Phase>();
    private int phaseIndex = -1;
    private boolean done;
    private String status = "starting";

    // ---- per-phase state
    private boolean coasting;        // powered part over, waiting for rest
    private long phaseStart;
    private long coastStart;
    private long restSince = -1;
    private Pose phaseStartPose;
    private double lastHeading;
    private double turned;
    private double firstMotionPower;
    private int movingSamples;
    private final List<double[]> samples = new ArrayList<double[]>();
    private final List<double[]> coastSamples = new ArrayList<double[]>();
    private double coastEstimate = 1.0;

    // ---- results
    private final List<Double> linStatic = new ArrayList<Double>();
    private final List<Double> linBreakaway = new ArrayList<Double>();
    private final List<Double> angStatic = new ArrayList<Double>();
    private final List<Double> angBreakaway = new ArrayList<Double>();
    private final List<double[]> speedVsPower = new ArrayList<double[]>();
    private final List<Double> taus = new ArrayList<Double>();
    private final List<Double> coastTaus = new ArrayList<Double>();
    private final List<Double> spinOmegas = new ArrayList<Double>();
    private final List<String> notes = new ArrayList<String>();
    private RobotProfile result;
    private double linearStaticPower, angularStaticPower;

    /**
     * @param base supplies the values this routine cannot measure (name, footprint, weight,
     *             loop period); may be null for defaults
     */
    public Characterizer(RobotProfile base) {
        this.base = base == null ? RobotProfile.defaults() : base.copy();
    }

    private void buildScript() {
        script.add(new Phase(Kind.RAMP_LINEAR, 1, 0));
        script.add(new Phase(Kind.RAMP_LINEAR, -1, 0));
        script.add(new Phase(Kind.RAMP_ANGULAR, 1, 0));
        script.add(new Phase(Kind.RAMP_ANGULAR, -1, 0));
        for (double p : stepPowers) {
            script.add(new Phase(Kind.STEP, 1, p));
            script.add(new Phase(Kind.STEP, -1, p));
        }
        script.add(new Phase(Kind.SPIN, 1, spinPower));
        script.add(new Phase(Kind.SPIN, -1, spinPower));
    }

    private double voltageScale() {
        return batteryVoltage / 12.0;
    }

    @Override
    public boolean isDone() {
        return done;
    }

    @Override
    public TunerOutput update(long now, Pose pose, Velocity vel) {
        if (done) {
            return new TunerOutput(0, 0, status, true);
        }
        if (phaseIndex < 0) {
            buildScript();
            phaseIndex = 0;
            startPhase(now, pose);
        }
        turned += MathUtil.wrapPi(pose.heading - lastHeading);
        lastHeading = pose.heading;

        if (coasting) {
            Phase cp = script.get(phaseIndex);
            if (cp.kind == Kind.STEP) {
                double along = (vel.vx * Math.cos(pose.heading) + vel.vy * Math.sin(pose.heading)) * cp.sign;
                coastSamples.add(new double[]{(now - coastStart) / 1e9, along});
            }
            boolean still = vel.speed() < moveSpeed && Math.abs(vel.omega) < moveOmega;
            if (!still) {
                restSince = -1;
            } else if (restSince < 0) {
                restSince = now;
            }
            if (restSince >= 0 && (now - restSince) / 1e9 >= restSeconds) {
                if (cp.kind == Kind.STEP) {
                    finishCoast();
                }
                phaseIndex++;
                if (phaseIndex >= script.size()) {
                    finish();
                    return new TunerOutput(0, 0, status, true);
                }
                // The next phase starts on this same tick, so its power step begins at t = 0.
                startPhase(now, pose);
            }
        }

        Phase ph = script.get(phaseIndex);
        double t = (now - phaseStart) / 1e9;
        // Speed along the robot's heading, positive in the direction this phase drives.
        double forward = (vel.vx * Math.cos(pose.heading) + vel.vy * Math.sin(pose.heading)) * ph.sign;
        double spin = vel.omega * ph.sign;

        double left = 0, right = 0;
        if (!coasting) {
            switch (ph.kind) {
                case RAMP_LINEAR:
                case RAMP_ANGULAR: {
                    boolean angular = ph.kind == Kind.RAMP_ANGULAR;
                    double u = Math.min(1.0, rampRate * t);
                    double v = angular ? spin : forward;
                    double thr = angular ? moveOmega : moveSpeed;
                    if (v > thr) {
                        movingSamples++;
                        if (movingSamples == 1) {
                            firstMotionPower = u;
                        }
                        samples.add(new double[]{v, u});
                    }
                    if (v > thr * rampOvershoot || u >= 1.0) {
                        finishRamp(angular, u);
                        beginCoast(now);
                    } else {
                        left = angular ? -u * ph.sign : u * ph.sign;
                        right = u * ph.sign;
                    }
                    status = (angular ? "Angular" : "Linear") + " static power, " + (ph.sign > 0 ? (angular ? "left" : "forward") : (angular ? "right" : "back"))
                            + String.format(Locale.US, ": ramp %.3f", u);
                    break;
                }
                case STEP: {
                    double traveled = Math.sqrt((pose.x - phaseStartPose.x) * (pose.x - phaseStartPose.x)
                            + (pose.y - phaseStartPose.y) * (pose.y - phaseStartPose.y));
                    samples.add(new double[]{t, forward});
                    if (traveled + Math.abs(forward) * coastEstimate >= distanceBudget) {
                        finishStep(ph);
                        beginCoast(now);
                    } else {
                        left = ph.power * ph.sign;
                        right = ph.power * ph.sign;
                    }
                    status = String.format(Locale.US, "Speed step at power %.2f %s: %.1f in/s, %.1f in",
                            ph.power, ph.sign > 0 ? "forward" : "back", forward, traveled);
                    break;
                }
                case SPIN: {
                    samples.add(new double[]{t, spin});
                    if (Math.abs(turned) >= Math.toRadians(spinAngleDeg)) {
                        finishSpin();
                        beginCoast(now);
                    } else {
                        left = -ph.power * ph.sign;
                        right = ph.power * ph.sign;
                    }
                    status = String.format(Locale.US, "Track width spin %s: %.2f rad/s, %.0f deg",
                            ph.sign > 0 ? "left" : "right", spin, Math.toDegrees(Math.abs(turned)));
                    break;
                }
                default:
                    break;
            }
        }
        String progress = "Characterization " + (Math.min(phaseIndex, script.size() - 1) + 1) + "/" + script.size() + "\n";
        return new TunerOutput(left, right, progress + status + (coasting ? " (coasting)" : ""), false);
    }

    private void startPhase(long now, Pose pose) {
        phaseStart = now;
        phaseStartPose = pose;
        lastHeading = pose.heading;
        turned = 0;
        coasting = false;
        restSince = -1;
        movingSamples = 0;
        firstMotionPower = 0;
        samples.clear();
        coastSamples.clear();
    }

    private void beginCoast(long now) {
        coasting = true;
        coastStart = now;
        restSince = -1;
    }

    /** Static power from a ramp: where the speed-vs-power line crosses zero, else the first-motion power. */
    private void finishRamp(boolean angular, double finalPower) {
        double breakaway = (movingSamples > 0 ? firstMotionPower : finalPower) * voltageScale();
        double value = breakaway;
        if (samples.size() >= 4) {
            Fit.Line l = Fit.line(samples);     // u = slope * v + intercept
            double intercept = l.intercept * voltageScale();
            if (l.slope > 0 && intercept > 0 && intercept < breakaway) {
                value = intercept;
            }
        }
        if (movingSamples == 0) {
            notes.add((angular ? "angular" : "linear") + " ramp reached full power without motion");
        }
        (angular ? angStatic : linStatic).add(value);
        (angular ? angBreakaway : linBreakaway).add(breakaway);
    }

    private void finishStep(Phase ph) {
        if (samples.size() < 5) {
            notes.add(String.format(Locale.US, "step at %.2f too short to fit", ph.power));
            return;
        }
        Fit.Rise r = Fit.rise(samples);
        speedVsPower.add(new double[]{ph.power * voltageScale(), r.steady});
        taus.add(r.tau);
        double lastT = samples.get(samples.size() - 1)[0];
        if (lastT < 3 * r.tau) {
            notes.add(String.format(Locale.US, "step at %.2f ran only %.1f time constants; a larger distance budget would help",
                    ph.power, lastT / r.tau));
        }
    }

    private void finishCoast() {
        double tau = Fit.decayTau(coastSamples);
        if (!Double.isNaN(tau)) {
            coastTaus.add(tau);
            coastEstimate = Math.max(coastEstimate * 0.5, Math.min(coastEstimate, tau * 1.3));
        }
    }

    private void finishSpin() {
        if (samples.size() < 5) {
            return;
        }
        spinOmegas.add(Fit.rise(samples).steady);
    }

    private void finish() {
        RobotProfile p = base.copy();
        Fit.Line speed = Fit.line(speedVsPower);     // steady speed = slope * power + intercept (12 V)
        linearStaticPower = Fit.mean(linStatic);
        angularStaticPower = Fit.mean(angStatic);
        if (!Double.isNaN(linearStaticPower)) {
            p.staticPower = linearStaticPower;
        }
        if (speedVsPower.size() >= 2 && speed.slope > 0) {
            p.vMax = speed.at(1.0);
        } else {
            notes.add("not enough speed steps for a vMax fit");
        }
        if (!taus.isEmpty()) {
            p.tau = Fit.mean(taus);
        }
        if (!coastTaus.isEmpty()) {
            p.tauCoast = Fit.mean(coastTaus);
        }
        double omega = Fit.mean(spinOmegas);
        if (!Double.isNaN(omega) && omega > 0 && speedVsPower.size() >= 2) {
            p.trackWidth = 2 * speed.at(spinPower * voltageScale()) / omega;
        }
        p.voltage = 12.0;

        Map<String, Object> measured = new LinkedHashMap<String, Object>();
        measured.put("date", new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(new Date()));
        measured.put("batteryVoltage", batteryVoltage);
        measured.put("linearStaticPower", linearStaticPower);
        measured.put("angularStaticPower", angularStaticPower);
        measured.put("linearBreakawayPower", Fit.mean(linBreakaway));
        measured.put("angularBreakawayPower", Fit.mean(angBreakaway));
        StringBuilder sb = new StringBuilder("automatic characterization");
        for (String n : notes) {
            sb.append("; ").append(n);
        }
        measured.put("notes", sb.toString());
        p.measured = measured;
        result = p;
        done = true;
        status = String.format(Locale.US,
                "Characterization done\ntrackWidth %.2f in\nvMax %.1f in/s\nstaticPower %.3f (angular %.3f)\ntau %.3f s\ntauCoast %.3f s",
                p.trackWidth, p.vMax, p.staticPower, angularStaticPower, p.tau, p.tauCoast);
        if (!notes.isEmpty()) {
            status += "\nnotes: " + sb.substring("automatic characterization; ".length());
        }
    }

    // ---------------------------------------------------------------- results

    /** The measured profile (spec 6.2), or null until the routine is done. */
    public RobotProfile getProfile() {
        return result;
    }

    /** Power at which the robot starts to drive straight (normalized to 12 V). */
    public double getLinearStaticPower() {
        return linearStaticPower;
    }

    /** Power per side at which the robot starts to turn in place (normalized to 12 V). */
    public double getAngularStaticPower() {
        return angularStaticPower;
    }

    public List<String> getNotes() {
        return notes;
    }
}
