package org.blucruftc.pathing.remote;

import org.blucruftc.pathing.Pose;

import java.util.ArrayDeque;
import java.util.function.LongSupplier;

/**
 * The hub between a running OpMode and the robot's web server (spec section 8). Thread safe.
 *
 * <p>The OpMode side calls {@link #publish} once per loop with what it is showing, appends one
 * {@link #trace} sample per control tick, calls {@link #clearTrace} when a new tuning item or
 * path starts, and drains {@link #pollCommand} to pick up button presses from the browser.
 *
 * <p>The server side reads {@link #getState} with {@link #getAgeMs}, reads trace samples from an
 * index with {@link #getTrace}, and queues commands with {@link #offer}.
 *
 * <p>Nothing here ever blocks or throws into the control loop, and nothing changes what the
 * OpMode does when no browser is connected.
 */
public final class RemoteLink {
    /** An OpMode that published within this many ms counts as running. */
    public static final long ACTIVE_MS = 1000;
    /** The most trace samples one request returns, so also the most that are kept. */
    public static final int TRACE_LIMIT = 2000;
    /** {@link #getAgeMs} before anything has been published. */
    public static final long NEVER = 1000000000L;
    /** Commands waiting for the OpMode beyond this many push out the oldest. */
    private static final int COMMAND_LIMIT = 64;

    private static final RemoteLink INSTANCE = new RemoteLink();

    /** The process-wide link shared by the OpModes and the web server. */
    public static RemoteLink get() {
        return INSTANCE;
    }

    private final LongSupplier clockMs;

    private RemoteState state;
    private long publishedAt;

    // Trace ring buffer. Sample i lives at slot i % TRACE_LIMIT; count is the number of samples
    // since the last clear, so the next sample's index.
    private final double[] t = new double[TRACE_LIMIT];
    private final double[] x = new double[TRACE_LIMIT];
    private final double[] y = new double[TRACE_LIMIT];
    private final double[] heading = new double[TRACE_LIMIT];
    private final double[] left = new double[TRACE_LIMIT];
    private final double[] right = new double[TRACE_LIMIT];
    private final double[] speed = new double[TRACE_LIMIT];
    private int count = 0;
    private long traceStartMs;
    private int traceId;

    private final ArrayDeque<RemoteCommand> commands = new ArrayDeque<RemoteCommand>();

    /** A link on the system's monotonic clock. */
    public RemoteLink() {
        this(new LongSupplier() {
            @Override
            public long getAsLong() {
                return System.nanoTime() / 1000000L;
            }
        });
    }

    /** A link on the given millisecond clock (for tests). */
    public RemoteLink(LongSupplier clockMs) {
        this.clockMs = clockMs;
    }

    // ---------------------------------------------------------------- OpMode side

    /** Publishes what the OpMode is showing now. The link keeps a copy. */
    public synchronized void publish(RemoteState s) {
        state = s.copy();
        publishedAt = clockMs.getAsLong();
    }

    /**
     * Appends one trace sample.
     *
     * @param tMs   time since the trace started (ms)
     * @param pose  field pose (heading in radians)
     * @param speed speed over the ground (in/s)
     */
    public synchronized void trace(double tMs, Pose pose, double leftPower, double rightPower, double speed) {
        int i = count % TRACE_LIMIT;
        t[i] = tMs;
        x[i] = pose.x;
        y[i] = pose.y;
        heading[i] = Math.toDegrees(pose.heading);
        left[i] = leftPower;
        right[i] = rightPower;
        this.speed[i] = speed;
        count++;
    }

    /** Appends one trace sample timed by the link's clock, counting from the first sample after a clear. */
    public synchronized void trace(Pose pose, double leftPower, double rightPower, double speed) {
        long now = clockMs.getAsLong();
        if (count == 0) {
            traceStartMs = now;
        }
        trace(now - traceStartMs, pose, leftPower, rightPower, speed);
    }

    /** Empties the trace; indices restart at 0. Call when a new tuning item or path starts. */
    public synchronized void clearTrace() {
        count = 0;
        traceId++;
    }

    /** Changes every time the trace is cleared, so a client can tell a new trace from the old one. */
    public synchronized int getTraceId() {
        return traceId;
    }

    /**
     * Like {@link #getTrace(int)}, for a client that last saw the trace with the given id. If the
     * trace has been cleared since then, the whole new trace is returned.
     */
    public synchronized Trace getTrace(int from, int knownId) {
        return getTrace(knownId == traceId ? from : 0);
    }

    /** The oldest command not yet handled, or null. Call until it returns null, once per loop. */
    public synchronized RemoteCommand pollCommand() {
        return commands.poll();
    }

    /** Drops commands nobody handled. Call when an OpMode that reads commands starts. */
    public synchronized void clearCommands() {
        commands.clear();
    }

    // ---------------------------------------------------------------- server side

    /** A copy of the last published state, or null if nothing was ever published. */
    public synchronized RemoteState getState() {
        return state == null ? null : state.copy();
    }

    /** Milliseconds since an OpMode last published; {@link #NEVER} if none has. */
    public synchronized long getAgeMs() {
        if (state == null) {
            return NEVER;
        }
        return Math.max(0, clockMs.getAsLong() - publishedAt);
    }

    /** True if an OpMode published within the last {@link #ACTIVE_MS}. */
    public boolean isActive() {
        return getAgeMs() <= ACTIVE_MS;
    }

    /** Number of samples since the trace was last cleared (the next sample's index). */
    public synchronized int getTraceCount() {
        return count;
    }

    /**
     * Samples with index >= {@code from}, at most the newest {@link #TRACE_LIMIT}. If
     * {@code from} is beyond the end, the trace was cleared since the caller last asked, and it
     * gets the trace from its start. The first returned sample's index is
     * {@code next - t.length}.
     */
    public synchronized Trace getTrace(int from) {
        if (from < 0 || from > count) {
            from = 0;
        }
        from = Math.max(from, count - TRACE_LIMIT);
        int n = count - from;
        Trace out = new Trace(count, n, traceId);
        for (int k = 0; k < n; k++) {
            int i = (from + k) % TRACE_LIMIT;
            out.t[k] = t[i];
            out.x[k] = x[i];
            out.y[k] = y[i];
            out.heading[k] = heading[i];
            out.left[k] = left[i];
            out.right[k] = right[i];
            out.speed[k] = speed[i];
        }
        return out;
    }

    /** Queues a command for the OpMode. */
    public synchronized void offer(RemoteCommand command) {
        while (commands.size() >= COMMAND_LIMIT) {
            commands.poll();
        }
        commands.add(command);
    }

    /** A run of trace samples as parallel arrays. */
    public static final class Trace {
        /** The index to ask for next time. */
        public final int next;
        /** Changes whenever the trace is cleared. */
        public final int id;
        /** ms since the trace started. */
        public final double[] t;
        public final double[] x;
        public final double[] y;
        /** Degrees. */
        public final double[] heading;
        public final double[] left;
        public final double[] right;
        /** in/s. */
        public final double[] speed;

        Trace(int next, int n, int id) {
            this.next = next;
            this.id = id;
            t = new double[n];
            x = new double[n];
            y = new double[n];
            heading = new double[n];
            left = new double[n];
            right = new double[n];
            speed = new double[n];
        }

        public int size() {
            return t.length;
        }
    }
}
