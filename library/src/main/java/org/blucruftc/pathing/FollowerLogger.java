package org.blucruftc.pathing;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Optional CSV log of what the follower did, for replay in the visualizer (spec section 6.5).
 * Attach it with {@link Follower#setLogger} and {@link #close()} it when the run ends.
 *
 * <p>If writing fails the logger turns itself off and keeps the error in {@link #getError()};
 * it never throws into the control loop.
 */
public final class FollowerLogger {
    public static final String HEADER =
            "t_ms,x,y,heading_deg,vx,vy,omega,goal_x,goal_y,segment,dist_remaining,lookahead,cte,reverse,linear,rot,left,right";

    private Writer writer;
    private IOException error;
    private long startNanos;
    private boolean first = true;

    /** Writes the comment lines (each prefixed with "# ") and the header to the writer. */
    public FollowerLogger(Writer writer, String... comments) {
        this.writer = writer;
        try {
            for (String c : comments) {
                writer.write("# " + c.replace('\n', ' ') + "\n");
            }
            writer.write(HEADER + "\n");
        } catch (IOException e) {
            fail(e);
        }
    }

    /** Opens a log file, creating parent folders if needed. */
    public static FollowerLogger toFile(File file, String... comments) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }
        return new FollowerLogger(new BufferedWriter(new OutputStreamWriter(new FileOutputStream(file), "UTF-8")), comments);
    }

    /**
     * A file named like {@code name_20260131_142501.csv} inside {@code dir}. The name is made to
     * fit what the robot's web API accepts for a log (spec section 8.2), so the log can always be
     * downloaded from the browser: other characters become '_' and a long name is cut.
     */
    public static File timestampedFile(File dir, String name) {
        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        StringBuilder safe = new StringBuilder();
        for (int i = 0; i < name.length() && safe.length() < 64; i++) {
            char c = name.charAt(i);
            boolean ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-'
                    || (c == '.' && (safe.length() == 0 || safe.charAt(safe.length() - 1) != '.'));
            safe.append(ok ? c : '_');
        }
        return new File(dir, safe + "_" + stamp + ".csv");
    }

    private static String f(double v) {
        return String.format(Locale.US, "%.4f", v);
    }

    /** Appends one row describing the follower's last update. */
    public void log(Follower fw) {
        if (writer == null) return;
        if (first) {
            first = false;
            startNanos = fw.getTimeNanos();
        }
        Pose p = fw.getPose();
        Velocity v = fw.getVelocity();
        Point g = fw.getGoal();
        StringBuilder sb = new StringBuilder(160);
        sb.append(String.format(Locale.US, "%.1f", (fw.getTimeNanos() - startNanos) / 1e6)).append(',');
        sb.append(f(p.x)).append(',').append(f(p.y)).append(',').append(f(Math.toDegrees(p.heading))).append(',');
        sb.append(f(v.vx)).append(',').append(f(v.vy)).append(',').append(f(v.omega)).append(',');
        sb.append(f(g == null ? p.x : g.x)).append(',').append(f(g == null ? p.y : g.y)).append(',');
        sb.append(fw.getSegmentIndex()).append(',');
        sb.append(f(fw.getDistRemaining())).append(',').append(f(fw.getLookahead())).append(',');
        sb.append(f(fw.getCrossTrackError())).append(',').append(fw.isReversing() ? 1 : 0).append(',');
        sb.append(f(fw.getLinear())).append(',').append(f(fw.getRot())).append(',');
        sb.append(f(fw.getLeftPower())).append(',').append(f(fw.getRightPower())).append('\n');
        try {
            writer.write(sb.toString());
        } catch (IOException e) {
            fail(e);
        }
    }

    private void fail(IOException e) {
        error = e;
        writer = null;
    }

    /** The I/O error that stopped logging, or null. */
    public IOException getError() {
        return error;
    }

    public void close() {
        if (writer == null) return;
        try {
            writer.close();
        } catch (IOException e) {
            error = e;
        }
        writer = null;
    }
}
