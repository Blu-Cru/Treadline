package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.json.Json;
import org.blucruftc.pathing.sim.GoldenScenarios;
import org.blucruftc.pathing.sim.Simulation;
import org.blucruftc.pathing.sim.TankSim;
import org.junit.Test;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class GoldenTest {

    private static void assertEnds(String name, double x, double y, double tol) {
        Simulation.Result r = GoldenScenarios.run(name);
        assertTrue(name + " should finish within 10 s", r.finished);
        Simulation.Row last = r.last();
        assertEquals(name + " end x", x, last.x, tol);
        assertEquals(name + " end y", y, last.y, tol);
        assertEquals(0, last.left, 0);
        assertEquals(0, last.right, 0);
        assertEquals(0, r.rows.get(0).tMs);
        assertEquals(20, r.rows.get(1).tMs);
    }

    @Test
    public void g1StraightReachesEnd() {
        assertEnds("g1_straight", 48, 0, 1.5);
        // Dead straight: never leaves y = 0 or turns.
        for (Simulation.Row r : GoldenScenarios.run("g1_straight").rows) {
            assertEquals(0, r.y, 1e-9);
            assertEquals(r.left, r.right, 1e-12);
        }
    }

    @Test
    public void g2CornerReachesEnd() {
        assertEnds("g2_corner", 30, 30, 1.5);
    }

    @Test
    public void g3AutoReverseBacksUp() {
        assertEnds("g3_auto_reverse", 40, 0, 1.5);
        Simulation.Result r = GoldenScenarios.run("g3_auto_reverse");
        // Facing -x the whole way, with negative wheel powers on the way out.
        assertTrue(r.rows.get(5).left < 0 && r.rows.get(5).right < 0);
        for (Simulation.Row row : r.rows) {
            assertEquals(180, Math.abs(row.headingDeg), 1.0);
        }
    }

    @Test
    public void g4SCurveReachesEnd() {
        assertEnds("g4_s_curve", -15, 45, 1.5);
    }

    @Test
    public void g5ChainReachesEndThroughAllSegments() {
        assertEnds("g5_chain", 0, 0, 1.5);
        Simulation.Result r = GoldenScenarios.run("g5_chain");
        List<Integer> seen = new ArrayList<Integer>();
        for (Simulation.Row row : r.rows) {
            if (seen.isEmpty() || seen.get(seen.size() - 1) != row.segment) seen.add(row.segment);
        }
        // Index 4 is the zero-duration event, so it never appears as the active segment.
        assertEquals(java.util.Arrays.asList(0, 1, 2, 3, 5, 6), seen);
        // The last leg is driven in reverse.
        Simulation.Row mid = r.rows.get(r.rows.size() - 40);
        assertEquals(5, mid.segment);
        assertTrue(mid.left < 0 && mid.right < 0);
    }

    @Test
    public void simulationIsDeterministic() {
        for (String name : GoldenScenarios.all().keySet()) {
            assertEquals(GoldenScenarios.toCsv(name, GoldenScenarios.run(name)), GoldenScenarios.toCsv(name, GoldenScenarios.run(name)));
        }
    }

    /** The committed golden files must match what the simulator produces now. */
    @Test
    public void committedGoldenFilesAreCurrent() throws Exception {
        File dir = new File("../spec/golden");
        for (Map.Entry<String, PathChain> e : GoldenScenarios.all().entrySet()) {
            File f = new File(dir, e.getKey() + ".csv");
            assertTrue("missing " + f + " (run ./gradlew generateGolden)", f.exists());
            assertEquals(e.getKey() + ".csv is stale (run ./gradlew generateGolden)",
                    Json.readFile(f), GoldenScenarios.toCsv(e.getKey(), GoldenScenarios.run(e.getKey())));
        }
    }

    @Test
    public void plantModelMatchesSpec() {
        RobotProfile p = RobotProfile.defaults();
        TankSim sim = new TankSim(p);
        // Below static power nothing moves.
        sim.advance(0.049, 0.049, 500);
        assertEquals(0, sim.x, 0);
        // One step at full power: v = vMax * (1 - exp(-dt / tau)).
        sim.step(1, 1);
        double v1 = 55.0 * (1 - Math.exp(-0.001 / 0.15));
        assertEquals(v1, sim.vL, 1e-12);
        assertEquals(v1 * 0.001, sim.x, 1e-15);
        // Steady state: (|u| - s) / (1 - s) * vMax.
        sim.advance(0.5, 0.5, 5000);
        assertEquals((0.5 - 0.05) / 0.95 * 55.0, sim.vL, 1e-9);
        // Coast at zero power uses tauCoast.
        double v0 = sim.vL;
        sim.advance(0, 0, 600);
        assertEquals(v0 * Math.exp(-1), sim.vL, 1e-9);
        // Voltage scales the output.
        RobotProfile low = RobotProfile.defaults();
        low.voltage = 6;
        TankSim s2 = new TankSim(low);
        s2.advance(1, 1, 5000);
        assertEquals((0.5 - 0.05) / 0.95 * 55.0, s2.vL, 1e-9);
        // Spin in place: omega = (vR - vL) / trackWidth, heading wraps to (-pi, pi].
        TankSim s3 = new TankSim(p);
        s3.advance(-1, 1, 3000);
        assertEquals(2 * 55.0 / 15.0, s3.getOmega(), 1e-6);
        assertEquals(0, s3.x, 1e-9);
        assertTrue(s3.h > -Math.PI && s3.h <= Math.PI);
    }
}
