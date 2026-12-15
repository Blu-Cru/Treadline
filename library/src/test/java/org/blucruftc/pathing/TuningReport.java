package org.blucruftc.pathing;

import org.blucruftc.pathing.sim.Simulation;
import org.blucruftc.pathing.tuning.AutoTuner;
import org.blucruftc.pathing.tuning.Characterizer;

/** Prints what the tuners do against the sim (manual inspection; not a test). */
public class TuningReport {
    public static void main(String[] a) {
        Simulation s = new Simulation(RobotProfile.defaults(), new Pose(0, 0, 0));
        Characterizer c = new Characterizer(null);
        double sec = s.runTuner(c, 600);
        System.out.println("characterize: " + sec + " s, end x=" + s.sim.x + " y=" + s.sim.y);
        System.out.println(c.getProfile().toJson());
        FollowerConfig seed = AutoTuner.modelGains(FollowerConfig.defaults(), c.getProfile());
        for (int k = 0; k < 3; k++) {
            FollowerConfig start = k == 0 ? seed : k == 1 ? FollowerConfig.defaults()
                    : FollowerConfig.defaults().setPLinear(0.012).setDLinear(0.0).setPHeading(0.006).setDHeading(0.0);
            Simulation s2 = new Simulation(RobotProfile.defaults(), new Pose(0, 0, 0));
            AutoTuner t = new AutoTuner(start);
            t.tunePath = true;
            sec = s2.runTuner(t, 3600);
            System.out.println((k == 0 ? "seed" : k == 1 ? "6417" : "bad") + ": " + sec + " s, trials " + t.getTrials()
                    + " costs " + java.util.Arrays.toString(t.getInitialCosts()) + " -> " + java.util.Arrays.toString(t.getBestCosts())
                    + " end (" + s2.sim.x + ", " + s2.sim.y + ")");
            System.out.println("  start " + start.toMap());
            System.out.println("  tuned " + t.getConfig().toMap());
        }
    }
}
