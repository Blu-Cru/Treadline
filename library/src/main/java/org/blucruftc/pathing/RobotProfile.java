package org.blucruftc.pathing;

import org.blucruftc.pathing.json.Json;

import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Physical description of a robot for the simulator (spec sections 5 and 6.2). The tuner measures
 * it on the real robot and the visualizer imports it.
 */
public class RobotProfile {
    public static final String FORMAT = "blucru-robot";
    public static final int VERSION = 1;

    public String name = "robot";
    /** Effective track width (in), includes turning scrub. */
    public double trackWidth = 15.0;
    /** Top wheel speed at full power and nominal voltage (in/s). */
    public double vMax = 55.0;
    /** Power below which a side does not move. */
    public double staticPower = 0.05;
    /** Velocity time constant under power (s). */
    public double tau = 0.15;
    /** Velocity time constant at zero power, FLOAT mode (s). */
    public double tauCoast = 0.6;
    /** Battery voltage; scales output by voltage / 12. */
    public double voltage = 12.0;
    /** Footprint length along heading (in). Display only. */
    public double length = 18.0;
    /** Footprint width (in). Display only. */
    public double width = 18.0;
    /** Display only. */
    public double weightLb = 45;
    /** Control loop period (ms). */
    public double loopMs = 20;

    /** Optional "measured" block written by the tuner (date, batteryVoltage, notes, ...). */
    public Map<String, Object> measured = null;

    public static RobotProfile defaults() {
        return new RobotProfile();
    }

    public RobotProfile copy() {
        RobotProfile p = new RobotProfile();
        p.name = name;
        p.apply(toMap());
        p.measured = measured == null ? null : new LinkedHashMap<String, Object>(measured);
        return p;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("trackWidth", trackWidth);
        m.put("vMax", vMax);
        m.put("staticPower", staticPower);
        m.put("tau", tau);
        m.put("tauCoast", tauCoast);
        m.put("voltage", voltage);
        m.put("length", length);
        m.put("width", width);
        m.put("weightLb", weightLb);
        m.put("loopMs", loopMs);
        return m;
    }

    /** Applies a partial set of keys (for example a path file's "robot" block). Unknown keys are ignored. */
    public RobotProfile apply(Map<String, Object> m) {
        if (m == null) return this;
        name = Json.getString(m, "name", name);
        trackWidth = Json.getDouble(m, "trackWidth", trackWidth);
        vMax = Json.getDouble(m, "vMax", vMax);
        staticPower = Json.getDouble(m, "staticPower", staticPower);
        tau = Json.getDouble(m, "tau", tau);
        tauCoast = Json.getDouble(m, "tauCoast", tauCoast);
        voltage = Json.getDouble(m, "voltage", voltage);
        length = Json.getDouble(m, "length", length);
        width = Json.getDouble(m, "width", width);
        weightLb = Json.getDouble(m, "weightLb", weightLb);
        loopMs = Json.getDouble(m, "loopMs", loopMs);
        Map<String, Object> meas = Json.getObject(m, "measured");
        if (meas != null) {
            measured = new LinkedHashMap<String, Object>(meas);
        }
        return this;
    }

    public String toJson() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("format", FORMAT);
        m.put("version", VERSION);
        m.put("name", name);
        m.putAll(toMap());
        if (measured != null) {
            m.put("measured", measured);
        }
        return Json.write(m) + "\n";
    }

    public static RobotProfile fromJson(String json) {
        return new RobotProfile().apply(Json.parseObject(json));
    }

    public static RobotProfile load(File file) throws IOException {
        return fromJson(Json.readFile(file));
    }

    public void save(File file) throws IOException {
        Json.writeFile(file, toJson());
    }
}
