package org.blucruftc.pathing.tuning;

/**
 * Coordinate descent ("twiddle") written as a step-able optimizer: ask for the parameters to try
 * with {@link #current()}, measure a cost, hand it back with {@link #report}, repeat until
 * {@link #isDone()}.
 *
 * <p>Each parameter in turn is nudged up by its step; if that does not lower the cost it is
 * nudged down; a success grows that parameter's step and a double failure halves it.
 */
public final class Twiddle {
    private final double[] p;
    private final double[] dp;
    private final double[] lo;
    private final double[] hi;
    private final double[] best;
    private final int maxRounds;
    private final double tolerance;

    private double bestCost = Double.NaN;
    private double initialCost = Double.NaN;
    private int i = 0;
    private int phase = 0;      // 0 = baseline, 1 = tried up, 2 = tried down
    private int round = 0;
    private int evaluations = 0;
    private double baseValue;
    private boolean done;

    /**
     * @param start     starting parameters
     * @param step      first step for each parameter
     * @param lo        lower bounds
     * @param hi        upper bounds
     * @param maxRounds passes over all parameters
     * @param tolerance stop early once every step is below this fraction of its parameter
     */
    public Twiddle(double[] start, double[] step, double[] lo, double[] hi, int maxRounds, double tolerance) {
        this.p = start.clone();
        this.dp = step.clone();
        this.lo = lo.clone();
        this.hi = hi.clone();
        this.best = start.clone();
        this.maxRounds = maxRounds;
        this.tolerance = tolerance;
    }

    /** The parameters to evaluate next (or the best ones once done). */
    public double[] current() {
        return done ? best.clone() : p.clone();
    }

    public double[] best() {
        return best.clone();
    }

    public double getBestCost() {
        return bestCost;
    }

    public double getInitialCost() {
        return initialCost;
    }

    public int getEvaluations() {
        return evaluations;
    }

    public int getRound() {
        return round;
    }

    public boolean isDone() {
        return done;
    }

    private double clamp(int k, double v) {
        return Math.max(lo[k], Math.min(hi[k], v));
    }

    /** Reports the cost measured for {@link #current()}. */
    public void report(double cost) {
        if (done) return;
        evaluations++;
        if (phase == 0) {
            bestCost = cost;
            initialCost = cost;
            tryUp();
            return;
        }
        if (cost < bestCost) {
            bestCost = cost;
            best[i] = p[i];
            dp[i] *= 1.5;
            nextParameter();
        } else if (phase == 1) {
            tryDown();
        } else {
            fail();
        }
    }

    private void tryUp() {
        baseValue = best[i];
        p[i] = clamp(i, baseValue + dp[i]);
        phase = 1;
        if (p[i] == baseValue) {
            tryDown();
        }
    }

    private void tryDown() {
        p[i] = clamp(i, baseValue - dp[i]);
        phase = 2;
        if (p[i] == baseValue) {
            fail();
        }
    }

    private void fail() {
        p[i] = baseValue;
        dp[i] *= 0.5;
        nextParameter();
    }

    private void nextParameter() {
        i++;
        if (i >= p.length) {
            i = 0;
            round++;
            boolean converged = true;
            for (int k = 0; k < p.length; k++) {
                if (dp[k] > tolerance * Math.max(Math.abs(best[k]), 1e-9)) {
                    converged = false;
                }
            }
            if (round >= maxRounds || converged) {
                done = true;
                System.arraycopy(best, 0, p, 0, p.length);
                return;
            }
        }
        tryUp();
    }
}
