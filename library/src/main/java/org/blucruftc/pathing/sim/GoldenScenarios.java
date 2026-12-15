package org.blucruftc.pathing.sim;

import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.PathBuilder;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.json.Json;

import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The golden simulation scenarios (spec section 6.4). Running {@link #main} (Gradle task
 * {@code generateGolden}) rewrites {@code spec/golden/*.csv}; the visualizer's simulator is
 * checked against those files.
 */
public final class GoldenScenarios {
    /** Every scenario runs until its chain finishes or this long. */
    public static final long MAX_MS = 10000;

    private GoldenScenarios() {
    }

    /** Scenario name -> chain, in spec order. */
    public static Map<String, PathChain> all() {
        Map<String, PathChain> m = new LinkedHashMap<String, PathChain>();
        m.put("g1_straight", new PathBuilder().name("g1_straight").startPose(0, 0, 0)
                .follow(new Point(0, 0), new Point(48, 0)).timeout(5000)
                .build());
        m.put("g2_corner", new PathBuilder().name("g2_corner").startPose(0, 0, 0)
                .follow(new Point(0, 0), new Point(30, 0), new Point(30, 30))
                .build());
        m.put("g3_auto_reverse", new PathBuilder().name("g3_auto_reverse").startPose(0, 0, 180)
                .follow(new Point(0, 0), new Point(40, 0))
                .build());
        m.put("g4_s_curve", new PathBuilder().name("g4_s_curve").startPose(0, 0, 45)
                .follow(new Point(0, 0), new Point(15, 15), new Point(0, 30), new Point(-15, 45))
                .build());
        m.put("g5_chain", new PathBuilder().name("g5_chain").startPose(0, 0, 0)
                .followForward(new Point(0, 0), new Point(36, 0))
                .turnTo(90).timeout(1500)
                .waitMs(300)
                .follow(new Point(36, 0), new Point(36, 30))
                .event("done")
                .followReverse(new Point(36, 30), new Point(0, 30), new Point(0, 0))
                .build());
        return m;
    }

    public static String description(String name) {
        if ("g1_straight".equals(name)) return "start (0,0,0 deg); path [(0,0),(48,0)] auto, timeout 5000";
        if ("g2_corner".equals(name)) return "start (0,0,0 deg); path [(0,0),(30,0),(30,30)] auto";
        if ("g3_auto_reverse".equals(name)) return "start (0,0,180 deg); path [(0,0),(40,0)] auto (robot backs up)";
        if ("g4_s_curve".equals(name)) return "start (0,0,45 deg); path [(0,0),(15,15),(0,30),(-15,45)] auto";
        if ("g5_chain".equals(name)) {
            return "start (0,0,0 deg); path [(0,0),(36,0)] forward; turn 90 deg (timeout 1500); wait 300 ms; "
                    + "path [(36,0),(36,30)] auto; event \"done\"; path [(36,30),(0,30),(0,0)] reverse";
        }
        return name;
    }

    /** Simulates one scenario with the default config and default robot profile, noise off. */
    public static Simulation.Result run(String name) {
        return Simulation.simulate(all().get(name), FollowerConfig.defaults(), RobotProfile.defaults(), MAX_MS);
    }

    private static String f(double v) {
        String s = String.format(Locale.US, "%.5f", v);
        return s.equals("-0.00000") ? "0.00000" : s;
    }

    /** The CSV text for one scenario. */
    public static String toCsv(String name, Simulation.Result result) {
        StringBuilder sb = new StringBuilder();
        sb.append("# ").append(name).append(": ").append(description(name)).append('\n');
        sb.append("# Java simulator, default follower config + default robot profile, noise off, physics dt 1 ms, loop 20 ms\n");
        sb.append("# One row per control tick: pose read at that tick and the wheel powers commanded at that tick.\n");
        sb.append("# segment = index of the active segment in the chain (events count); it equals the segment count on the final row.\n");
        sb.append("# finished=").append(result.finished).append(" ticks=").append(result.rows.size()).append('\n');
        sb.append("t_ms,x,y,heading_deg,left,right,segment\n");
        for (Simulation.Row r : result.rows) {
            sb.append(r.tMs).append(',').append(f(r.x)).append(',').append(f(r.y)).append(',')
                    .append(f(r.headingDeg)).append(',').append(f(r.left)).append(',').append(f(r.right)).append(',')
                    .append(r.segment).append('\n');
        }
        return sb.toString();
    }

    /** Usage: GoldenScenarios &lt;goldenDir&gt; [examplesDir]. */
    public static void main(String[] args) throws IOException {
        File goldenDir = new File(args.length > 0 ? args[0] : "../spec/golden");
        File examplesDir = args.length > 1 ? new File(args[1]) : null;
        for (Map.Entry<String, PathChain> e : all().entrySet()) {
            Simulation.Result r = run(e.getKey());
            Json.writeFile(new File(goldenDir, e.getKey() + ".csv"), toCsv(e.getKey(), r));
            if (examplesDir != null) {
                e.getValue().save(new File(examplesDir, e.getKey() + ".path.json"));
            }
            Simulation.Row last = r.last();
            System.out.println(String.format(Locale.US, "%-16s finished=%-5s t=%5d ms  end=(%.2f, %.2f, %.1f deg)",
                    e.getKey(), r.finished, last.tMs, last.x, last.y, last.headingDeg));
        }
    }
}
