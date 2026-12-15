package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.sim.Simulation;
import org.blucruftc.pathing.tuning.AutoTuner;
import org.blucruftc.pathing.tuning.Characterizer;
import org.blucruftc.pathing.tuning.Fit;
import org.blucruftc.pathing.tuning.Twiddle;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

public class TuningTest {

    private static RobotProfile profile(double trackWidth, double vMax, double staticPower, double tau, double tauCoast) {
        RobotProfile p = new RobotProfile();
        p.trackWidth = trackWidth;
        p.vMax = vMax;
        p.staticPower = staticPower;
        p.tau = tau;
        p.tauCoast = tauCoast;
        return p;
    }

    private static RobotProfile characterize(RobotProfile truth, Pose start, double voltage) {
        RobotProfile plant = truth.copy();
        plant.voltage = voltage;
        Simulation s = new Simulation(plant, start);
        Characterizer c = new Characterizer(null);
        c.batteryVoltage = voltage;
        double seconds = s.runTuner(c, 600);
        assertTrue("characterization should finish, took " + seconds + " s", c.isDone());
        RobotProfile m = c.getProfile();
        assertNotNull(m);
        String what = "true " + truth.toMap() + " measured " + m.toMap();
        assertEquals(what, truth.trackWidth, m.trackWidth, truth.trackWidth * 0.03);
        assertEquals(what, truth.vMax, m.vMax, truth.vMax * 0.03);
        assertEquals(what, truth.staticPower, m.staticPower, 0.01);
        assertEquals(what, truth.tau, m.tau, truth.tau * 0.10);
        assertEquals(what, truth.tauCoast, m.tauCoast, truth.tauCoast * 0.10);
        assertEquals(truth.staticPower, c.getAngularStaticPower(), 0.01);
        // Out-and-back moves leave the robot near where it started, inside the distance budget.
        double drift = Math.hypot(s.sim.x - start.x, s.sim.y - start.y);
        assertTrue("ended " + drift + " in from the start", drift < 12);
        assertEquals("blucru-robot", org.blucruftc.pathing.json.Json.getString(
                org.blucruftc.pathing.json.Json.parseObject(m.toJson()), "format", null));
        assertTrue(m.measured.containsKey("date") && m.measured.containsKey("batteryVoltage") && m.measured.containsKey("notes"));
        return m;
    }

    @Test
    public void characterizerRecoversDefaultProfile() {
        characterize(RobotProfile.defaults(), new Pose(0, 0, 0), 12.0);
    }

    @Test
    public void characterizerRecoversOtherProfiles() {
        characterize(profile(13.0, 70, 0.08, 0.10, 0.40), new Pose(-20, 10, 1.0), 12.0);
        characterize(profile(17.5, 42, 0.03, 0.22, 0.90), new Pose(5, -30, -2.5), 12.0);
    }

    @Test
    public void characterizerNormalizesBatteryVoltage() {
        // A 13.2 V battery makes the robot faster; the profile is still reported at 12 V.
        characterize(RobotProfile.defaults(), new Pose(0, 0, 0), 13.2);
    }

    @Test
    public void characterizerStaysInsideDistanceBudget() {
        Simulation s = new Simulation(RobotProfile.defaults(), new Pose(0, 0, 0));
        Characterizer c = new Characterizer(null);
        c.distanceBudget = 60;
        double maxX = 0, minX = 0;
        while (!c.isDone() && s.getTimeMs() < 600000) {
            s.runTuner(c, 0.02);
            maxX = Math.max(maxX, s.sim.x);
            minX = Math.min(minX, s.sim.x);
        }
        assertTrue(c.isDone());
        assertTrue("went out to " + maxX, maxX <= 60 + 3 && maxX > 30);
        assertTrue("came back to " + minX, minX > -8);
    }

    @Test
    public void fitHelpers() {
        List<double[]> rise = new ArrayList<double[]>();
        for (int i = 0; i <= 30; i++) {
            double t = i * 0.02;
            rise.add(new double[]{t, 33.0 * (1 - Math.exp(-t / 0.17))});
        }
        Fit.Rise r = Fit.rise(rise);
        assertEquals(33.0, r.steady, 1e-3);
        assertEquals(0.17, r.tau, 1e-4);
        List<double[]> decay = new ArrayList<double[]>();
        for (int i = 0; i <= 60; i++) {
            double t = i * 0.02;
            decay.add(new double[]{t, 40 * Math.exp(-t / 0.55)});
        }
        assertEquals(0.55, Fit.decayTau(decay), 1e-6);
        Fit.Line l = Fit.line(new double[]{1, 2, 3}, new double[]{5, 7, 9}, 3);
        assertEquals(2, l.slope, 1e-12);
        assertEquals(3, l.intercept, 1e-12);
    }

    @Test
    public void twiddleFindsAMinimum() {
        Twiddle t = new Twiddle(new double[]{1, 1}, new double[]{0.5, 0.5}, new double[]{-10, -10}, new double[]{10, 10}, 60, 1e-4);
        while (!t.isDone()) {
            double[] p = t.current();
            t.report((p[0] - 3) * (p[0] - 3) + (p[1] + 2) * (p[1] + 2));
        }
        assertEquals(3, t.best()[0], 0.01);
        assertEquals(-2, t.best()[1], 0.01);
        assertTrue(t.getBestCost() < t.getInitialCost());
    }

    private static AutoTuner runTuner(FollowerConfig start, RobotProfile plant, boolean linear, boolean heading, boolean path, Simulation[] simOut) {
        Simulation s = new Simulation(plant, new Pose(-30, -20, 0.5));
        AutoTuner t = new AutoTuner(start);
        t.tuneLinear = linear;
        t.tuneHeading = heading;
        t.tunePath = path;
        double seconds = s.runTuner(t, 3600);
        assertTrue("auto tune should finish, took " + seconds + " s", t.isDone());
        assertEquals(0, s.drive.left, 0);
        assertEquals(0, s.drive.right, 0);
        if (simOut != null) simOut[0] = s;
        return t;
    }

    @Test
    public void modelGainsAreSaneForDefaultProfile() {
        FollowerConfig c = AutoTuner.modelGains(FollowerConfig.defaults(), RobotProfile.defaults());
        // In the neighbourhood of 6417's hand-tuned gains for a similar robot.
        assertEquals(0.038, c.pLinear, 0.02);
        assertEquals(0.0082, c.dLinear, 0.006);
        assertEquals(0.02, c.pHeading, 0.012);
        assertEquals(0.1, c.dHeading, 0.08);
        assertEquals(0.05, c.kSLinear, 0);
        // And they drive the golden-style straight line to its end in the sim.
        Simulation.Result r = Simulation.simulate(new PathBuilder().startPose(0, 0, 0)
                .follow(new Point(0, 0), new Point(48, 0)).build(), c, RobotProfile.defaults(), 10000);
        assertTrue(r.finished);
        assertEquals(48, r.last().x, 1.5);
    }

    @Test
    public void autoTunerLowersCostFromDetunedGains() {
        // Sluggish, underdamped starting gains.
        FollowerConfig bad = FollowerConfig.defaults().setPLinear(0.012).setDLinear(0.0).setPHeading(0.006).setDHeading(0.0);
        Simulation[] sim = new Simulation[1];
        AutoTuner t = runTuner(bad, RobotProfile.defaults(), true, true, false, sim);
        double[] first = t.getInitialCosts();
        double[] best = t.getBestCosts();
        assertTrue("linear cost " + first[0] + " -> " + best[0], best[0] < first[0] * 0.9);
        assertTrue("heading cost " + first[1] + " -> " + best[1], best[1] < first[1] * 0.9);
        assertTrue(Double.isNaN(best[2]));
        FollowerConfig tuned = t.getConfig();
        assertTrue(tuned.pLinear != bad.pLinear || tuned.dLinear != bad.dLinear);
        assertEquals(bad.kCTE, tuned.kCTE, 0);
        // The robot shuttles in place: it ends near where it started.
        assertTrue(Math.hypot(sim[0].sim.x + 30, sim[0].sim.y + 20) < 6);
        assertEquals("blucru-follower-config", org.blucruftc.pathing.json.Json.getString(
                org.blucruftc.pathing.json.Json.parseObject(tuned.toJson()), "format", null));
    }

    @Test
    public void autoTunerNeverRaisesCostFromModelGains() {
        RobotProfile plant = profile(13.5, 62, 0.07, 0.2, 0.5);
        FollowerConfig seed = AutoTuner.modelGains(FollowerConfig.defaults(), plant);
        AutoTuner t = runTuner(seed, plant, true, true, false, null);
        assertTrue(t.getBestCosts()[0] <= t.getInitialCosts()[0]);
        assertTrue(t.getBestCosts()[1] <= t.getInitialCosts()[1]);
        assertTrue(t.getTrials() >= 6);
    }

    @Test
    public void pathTrackingStageLowersCost() {
        FollowerConfig start = FollowerConfig.defaults().setKCTE(0.0).setLookahead(30);
        AutoTuner t = runTuner(start, RobotProfile.defaults(), false, false, true, null);
        double first = t.getInitialCosts()[2], best = t.getBestCosts()[2];
        assertTrue("path cost " + first + " -> " + best, best < first);
        assertFalse(Double.isNaN(best));
        assertEquals(start.pLinear, t.getConfig().pLinear, 0);
    }

    @Test
    public void tunedGainsBeatDetunedGainsOnAFreshRun() {
        FollowerConfig bad = FollowerConfig.defaults().setPLinear(0.012).setDLinear(0.0).setPHeading(0.006).setDHeading(0.0);
        FollowerConfig tuned = runTuner(bad, RobotProfile.defaults(), true, true, false, null).getConfig();
        PathChain chain = new PathBuilder().startPose(0, 0, 0)
                .follow(new Point(0, 0), new Point(48, 0)).turnTo(90).build();
        Simulation.Result before = Simulation.simulate(chain, bad, RobotProfile.defaults(), 20000);
        Simulation.Result after = Simulation.simulate(chain, tuned, RobotProfile.defaults(), 20000);
        assertTrue(after.finished);
        assertTrue("time " + before.last().tMs + " -> " + after.last().tMs, after.last().tMs < before.last().tMs);
    }
}
