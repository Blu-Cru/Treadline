package org.blucruftc.pathing;

import org.blucruftc.pathing.json.Json;

import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Follower gains and thresholds (spec section 4.1). The defaults are FTC #6417's tuned values.
 *
 * <p>Fields are public so they can be changed live (for example from a dashboard); the follower
 * reads them every loop. The setters return {@code this} so they chain.
 */
public class FollowerConfig {
    public static final String FORMAT = "blucru-follower-config";
    public static final int VERSION = 1;
    /** Max lookahead radius (in) */
    public double lookahead = 15.0;
    /** Min lookahead (in) */
    public double minLookahead = 2.0;
    /** Lookahead shrinks to scale * distToEnd near the end. */
    public double lookaheadScale = 0.85;
    /** Linear P on distance remaining (power/in) */
    public double pLinear = 0.038;
    /** Linear D on speed (power per in/s) */
    public double dLinear = 0.0082;
    /** Linear static feedforward (power) */
    public double kSLinear = 0.05;
    /** Heading P (power/deg) */
    public double pHeading = 0.02;
    /** Heading D (power per rad/s; mixed units on purpose, that is what 6417 tuned) */
    public double dHeading = 0.1;
    /** Heading static feedforward (power) */
    public double kSHeading = 0.05;
    /** Cross-track error gain. */
    public double kCTE = 0.015;
    /** Blend to the final segment's tangent inside this distance (in) */
    public double tangentBlendDistance = 10.0;
    /** Blend headings the short way round near +/-180 deg. False reproduces 6417's original quirk. */
    public boolean tangentBlendWrapFix = true;
    /** Auto-reverse when the goal is more than this far behind (deg) */
    public double reverseEnterDeg = 130.0;
    /** Return to forward below this (deg) */
    public double reverseExitDeg = 80.0;
    /** Path segment done when within this of the last point (in) */
    public double endTolerance = 1.5;
    /** Turn segment done within this (deg) */
    public double headingTolerance = 5.0;
    /** Linear output 0 inside this distance remaining (in) */
    public double stopDistance = 0.5;
    /** Scale linear output by |cos(headingError)|. */
    public boolean headingSpeedScaling = true;
    /** Floor for that scale. */
    public double minSpeedScale = 0.1;

    public FollowerConfig() {
    }

    /** A new config with 6417's tuned values. */
    public static FollowerConfig defaults() {
        return new FollowerConfig();
    }

    public FollowerConfig copy() {
        FollowerConfig c = new FollowerConfig();
        c.set(this);
        return c;
    }

    /** Copies every value from another config into this one. */
    public FollowerConfig set(FollowerConfig o) {
        lookahead = o.lookahead;
        minLookahead = o.minLookahead;
        lookaheadScale = o.lookaheadScale;
        pLinear = o.pLinear;
        dLinear = o.dLinear;
        kSLinear = o.kSLinear;
        pHeading = o.pHeading;
        dHeading = o.dHeading;
        kSHeading = o.kSHeading;
        kCTE = o.kCTE;
        tangentBlendDistance = o.tangentBlendDistance;
        tangentBlendWrapFix = o.tangentBlendWrapFix;
        reverseEnterDeg = o.reverseEnterDeg;
        reverseExitDeg = o.reverseExitDeg;
        endTolerance = o.endTolerance;
        headingTolerance = o.headingTolerance;
        stopDistance = o.stopDistance;
        headingSpeedScaling = o.headingSpeedScaling;
        minSpeedScale = o.minSpeedScale;
        return this;
    }

    public FollowerConfig setLookahead(double v) {
        lookahead = v;
        return this;
    }

    public FollowerConfig setMinLookahead(double v) {
        minLookahead = v;
        return this;
    }

    public FollowerConfig setLookaheadScale(double v) {
        lookaheadScale = v;
        return this;
    }

    public FollowerConfig setPLinear(double v) {
        pLinear = v;
        return this;
    }

    public FollowerConfig setDLinear(double v) {
        dLinear = v;
        return this;
    }

    public FollowerConfig setKSLinear(double v) {
        kSLinear = v;
        return this;
    }

    public FollowerConfig setPHeading(double v) {
        pHeading = v;
        return this;
    }

    public FollowerConfig setDHeading(double v) {
        dHeading = v;
        return this;
    }

    public FollowerConfig setKSHeading(double v) {
        kSHeading = v;
        return this;
    }

    public FollowerConfig setKCTE(double v) {
        kCTE = v;
        return this;
    }

    public FollowerConfig setTangentBlendDistance(double v) {
        tangentBlendDistance = v;
        return this;
    }

    public FollowerConfig setTangentBlendWrapFix(boolean v) {
        tangentBlendWrapFix = v;
        return this;
    }

    public FollowerConfig setReverseEnterDeg(double v) {
        reverseEnterDeg = v;
        return this;
    }

    public FollowerConfig setReverseExitDeg(double v) {
        reverseExitDeg = v;
        return this;
    }

    public FollowerConfig setEndTolerance(double v) {
        endTolerance = v;
        return this;
    }

    public FollowerConfig setHeadingTolerance(double v) {
        headingTolerance = v;
        return this;
    }

    public FollowerConfig setStopDistance(double v) {
        stopDistance = v;
        return this;
    }

    public FollowerConfig setHeadingSpeedScaling(boolean v) {
        headingSpeedScaling = v;
        return this;
    }

    public FollowerConfig setMinSpeedScale(double v) {
        minSpeedScale = v;
        return this;
    }

    // ---------------------------------------------------------------- JSON

    /** All keys in spec order (without the format header). */
    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("lookahead", lookahead);
        m.put("minLookahead", minLookahead);
        m.put("lookaheadScale", lookaheadScale);
        m.put("pLinear", pLinear);
        m.put("dLinear", dLinear);
        m.put("kSLinear", kSLinear);
        m.put("pHeading", pHeading);
        m.put("dHeading", dHeading);
        m.put("kSHeading", kSHeading);
        m.put("kCTE", kCTE);
        m.put("tangentBlendDistance", tangentBlendDistance);
        m.put("tangentBlendWrapFix", tangentBlendWrapFix);
        m.put("reverseEnterDeg", reverseEnterDeg);
        m.put("reverseExitDeg", reverseExitDeg);
        m.put("endTolerance", endTolerance);
        m.put("headingTolerance", headingTolerance);
        m.put("stopDistance", stopDistance);
        m.put("headingSpeedScaling", headingSpeedScaling);
        m.put("minSpeedScale", minSpeedScale);
        return m;
    }

    /** Applies a partial set of keys (for example a path file's "config" block). Unknown keys are ignored. */
    public FollowerConfig apply(Map<String, Object> m) {
        if (m == null) return this;
        lookahead = Json.getDouble(m, "lookahead", lookahead);
        minLookahead = Json.getDouble(m, "minLookahead", minLookahead);
        lookaheadScale = Json.getDouble(m, "lookaheadScale", lookaheadScale);
        pLinear = Json.getDouble(m, "pLinear", pLinear);
        dLinear = Json.getDouble(m, "dLinear", dLinear);
        kSLinear = Json.getDouble(m, "kSLinear", kSLinear);
        pHeading = Json.getDouble(m, "pHeading", pHeading);
        dHeading = Json.getDouble(m, "dHeading", dHeading);
        kSHeading = Json.getDouble(m, "kSHeading", kSHeading);
        kCTE = Json.getDouble(m, "kCTE", kCTE);
        tangentBlendDistance = Json.getDouble(m, "tangentBlendDistance", tangentBlendDistance);
        tangentBlendWrapFix = Json.getBoolean(m, "tangentBlendWrapFix", tangentBlendWrapFix);
        reverseEnterDeg = Json.getDouble(m, "reverseEnterDeg", reverseEnterDeg);
        reverseExitDeg = Json.getDouble(m, "reverseExitDeg", reverseExitDeg);
        endTolerance = Json.getDouble(m, "endTolerance", endTolerance);
        headingTolerance = Json.getDouble(m, "headingTolerance", headingTolerance);
        stopDistance = Json.getDouble(m, "stopDistance", stopDistance);
        headingSpeedScaling = Json.getBoolean(m, "headingSpeedScaling", headingSpeedScaling);
        minSpeedScale = Json.getDouble(m, "minSpeedScale", minSpeedScale);
        return this;
    }

    public String toJson() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("format", FORMAT);
        m.put("version", VERSION);
        m.putAll(toMap());
        return Json.write(m) + "\n";
    }

    /** Parses a follower.json. Missing keys keep their defaults. */
    public static FollowerConfig fromJson(String json) {
        return new FollowerConfig().apply(Json.parseObject(json));
    }

    public static FollowerConfig load(File file) throws IOException {
        return fromJson(Json.readFile(file));
    }

    public void save(File file) throws IOException {
        Json.writeFile(file, toJson());
    }
}
