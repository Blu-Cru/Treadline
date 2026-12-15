package org.blucruftc.pathing.tuning;

import java.util.List;

/** Small least-squares helpers for the tuners. */
public final class Fit {
    private Fit() {
    }

    /** Result of {@link #line}: y = slope * x + intercept. */
    public static final class Line {
        public final double slope, intercept;

        Line(double slope, double intercept) {
            this.slope = slope;
            this.intercept = intercept;
        }

        public double at(double x) {
            return slope * x + intercept;
        }
    }

    /** Ordinary least-squares line through (x, y). Needs at least 2 distinct x values. */
    public static Line line(double[] x, double[] y, int n) {
        double sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (int i = 0; i < n; i++) {
            sx += x[i];
            sy += y[i];
            sxx += x[i] * x[i];
            sxy += x[i] * y[i];
        }
        double den = n * sxx - sx * sx;
        if (n < 2 || Math.abs(den) < 1e-12) {
            return new Line(0, n > 0 ? sy / n : 0);
        }
        double slope = (n * sxy - sx * sy) / den;
        return new Line(slope, (sy - slope * sx) / n);
    }

    public static Line line(List<double[]> xy) {
        double[] x = new double[xy.size()];
        double[] y = new double[xy.size()];
        for (int i = 0; i < x.length; i++) {
            x[i] = xy.get(i)[0];
            y[i] = xy.get(i)[1];
        }
        return line(x, y, x.length);
    }

    /** Result of {@link #rise}: v(t) = steady * (1 - exp(-t / tau)). */
    public static final class Rise {
        public final double steady, tau;

        Rise(double steady, double tau) {
            this.steady = steady;
            this.tau = tau;
        }
    }

    private static double riseError(List<double[]> tv, double tau, double[] steadyOut) {
        double sgg = 0, sgv = 0;
        for (double[] s : tv) {
            double g = 1 - Math.exp(-s[0] / tau);
            sgg += g * g;
            sgv += g * s[1];
        }
        double steady = sgg > 0 ? sgv / sgg : 0;
        double err = 0;
        for (double[] s : tv) {
            double g = 1 - Math.exp(-s[0] / tau);
            double d = s[1] - steady * g;
            err += d * d;
        }
        steadyOut[0] = steady;
        return err;
    }

    /**
     * Fits a first-order step response v(t) = steady * (1 - exp(-t / tau)) to samples of
     * {t seconds since the step, v}. For each candidate tau the best steady value is linear least
     * squares, so this is a one-dimensional search over tau (coarse log grid, then golden section).
     */
    public static Rise rise(List<double[]> tv) {
        double[] tmp = new double[1];
        double lo = 0.01, hi = 3.0;
        int steps = 80;
        double bestTau = lo, bestErr = Double.MAX_VALUE;
        for (int i = 0; i <= steps; i++) {
            double tau = lo * Math.pow(hi / lo, i / (double) steps);
            double e = riseError(tv, tau, tmp);
            if (e < bestErr) {
                bestErr = e;
                bestTau = tau;
            }
        }
        double ratio = Math.pow(hi / lo, 1.0 / steps);
        double a = bestTau / ratio, b = bestTau * ratio;
        double gr = (Math.sqrt(5) - 1) / 2;
        double c = b - gr * (b - a), d = a + gr * (b - a);
        double ec = riseError(tv, c, tmp), ed = riseError(tv, d, tmp);
        for (int i = 0; i < 40; i++) {
            if (ec < ed) {
                b = d;
                d = c;
                ed = ec;
                c = b - gr * (b - a);
                ec = riseError(tv, c, tmp);
            } else {
                a = c;
                c = d;
                ec = ed;
                d = a + gr * (b - a);
                ed = riseError(tv, d, tmp);
            }
        }
        double tau = (a + b) / 2;
        riseError(tv, tau, tmp);
        return new Rise(tmp[0], tau);
    }

    /**
     * Fits an exponential decay v(t) = v0 * exp(-t / tau) to {t, v} samples (log-linear least
     * squares over the samples between 15% and 90% of the first value). Returns tau, or NaN if
     * there are too few usable samples.
     */
    public static double decayTau(List<double[]> tv) {
        if (tv.size() < 3) return Double.NaN;
        double v0 = Math.abs(tv.get(0)[1]);
        double[] x = new double[tv.size()];
        double[] y = new double[tv.size()];
        int n = 0;
        for (double[] s : tv) {
            double v = Math.abs(s[1]);
            if (v <= 0.9 * v0 && v >= 0.15 * v0 && v > 0) {
                x[n] = s[0];
                y[n] = Math.log(v);
                n++;
            }
        }
        if (n < 3) return Double.NaN;
        Line l = line(x, y, n);
        return l.slope < 0 ? -1 / l.slope : Double.NaN;
    }

    public static double mean(List<Double> values) {
        if (values.isEmpty()) return Double.NaN;
        double s = 0;
        for (double v : values) {
            s += v;
        }
        return s / values.size();
    }
}
