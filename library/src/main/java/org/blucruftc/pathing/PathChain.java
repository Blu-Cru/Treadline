package org.blucruftc.pathing;

import org.blucruftc.pathing.json.Json;
import org.blucruftc.pathing.json.JsonException;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BooleanSupplier;

/**
 * An ordered list of segments the {@link Follower} runs (spec section 4.7), plus the callbacks
 * bound to its named events, markers and conditions.
 *
 * <p>A chain holds no run-time state, so the same chain can be followed more than once.
 */
public final class PathChain {
    public static final String FORMAT = "blucru-path";
    public static final int VERSION = 1;

    private final List<Segment> segments;
    private final Map<String, Runnable> events = new HashMap<String, Runnable>();
    private final Map<String, BooleanSupplier> conditions = new HashMap<String, BooleanSupplier>();

    String name;
    String alliance;
    boolean hasStart;
    double startX, startY, startHeadingDeg;
    Map<String, Object> configOverrides;
    Map<String, Object> robotOverrides;

    PathChain(List<Segment> segments) {
        this.segments = segments;
    }

    public List<Segment> getSegments() {
        return Collections.unmodifiableList(segments);
    }

    public int size() {
        return segments.size();
    }

    public String getName() {
        return name;
    }

    /** "blue", "red" or null. */
    public String getAlliance() {
        return alliance;
    }

    /** Start pose (heading in radians), or null if the chain does not define one. */
    public Pose getStartPose() {
        return hasStart ? Pose.ofDegrees(startX, startY, startHeadingDeg) : null;
    }

    /** The path file's partial "config" block, or null. */
    public Map<String, Object> getConfigOverrides() {
        return configOverrides;
    }

    /** The path file's partial "robot" block, or null. */
    public Map<String, Object> getRobotOverrides() {
        return robotOverrides;
    }

    // ---------------------------------------------------------------- bindings

    /** Binds what a named event or marker does. Returns this chain. */
    public PathChain on(String name, Runnable action) {
        events.put(name, action);
        return this;
    }

    /** Binds a named waitUntil condition. Returns this chain. */
    public PathChain when(String name, BooleanSupplier condition) {
        conditions.put(name, condition);
        return this;
    }

    Runnable eventBinding(String name) {
        return name == null ? null : events.get(name);
    }

    BooleanSupplier conditionBinding(String name) {
        return name == null ? null : conditions.get(name);
    }

    // ---------------------------------------------------------------- mirroring

    /**
     * The same chain for the other alliance: (x, y, h) -> (x, -y, -h) applied to path points, turn
     * headings, turnToPoint targets and the start pose. Bindings made so far are carried over.
     */
    public PathChain mirrored() {
        List<Segment> list = new ArrayList<Segment>(segments.size());
        for (Segment s : segments) {
            list.add(s.mirrored());
        }
        PathChain c = new PathChain(list);
        c.name = name;
        c.alliance = "blue".equals(alliance) ? "red" : "red".equals(alliance) ? "blue" : alliance;
        c.hasStart = hasStart;
        c.startX = startX;
        c.startY = MathUtil.negate(startY);
        c.startHeadingDeg = MathUtil.negate(startHeadingDeg);
        c.configOverrides = configOverrides;
        c.robotOverrides = robotOverrides;
        c.events.putAll(events);
        c.conditions.putAll(conditions);
        return c;
    }

    // ---------------------------------------------------------------- JSON (spec 6.1)

    public static PathChain load(File file) throws IOException {
        return fromJson(Json.readFile(file));
    }

    public void save(File file) throws IOException {
        Json.writeFile(file, toJson());
    }

    @SuppressWarnings("unchecked")
    public static PathChain fromJson(String json) {
        Map<String, Object> root = Json.parseObject(json);
        String format = Json.getString(root, "format", null);
        if (format != null && !FORMAT.equals(format)) {
            throw new JsonException("Not a path file: format is \"" + format + "\", expected \"" + FORMAT + "\"");
        }
        List<Object> segs = Json.getArray(root, "segments");
        if (segs == null) {
            throw new JsonException("Path file has no \"segments\" array");
        }
        List<Segment> list = new ArrayList<Segment>();
        for (int i = 0; i < segs.size(); i++) {
            Object o = segs.get(i);
            if (!(o instanceof Map)) {
                throw new JsonException("Segment " + i + " is not an object");
            }
            Segment s = segmentFromMap((Map<String, Object>) o, i);
            if (s != null) {
                list.add(s);
            }
        }
        PathChain c = new PathChain(list);
        c.name = Json.getString(root, "name", null);
        c.alliance = Json.getString(root, "alliance", null);
        Map<String, Object> start = Json.getObject(root, "startPose");
        if (start != null) {
            c.hasStart = true;
            c.startX = Json.getDouble(start, "x", 0);
            c.startY = Json.getDouble(start, "y", 0);
            c.startHeadingDeg = Json.getDouble(start, "heading", 0);
        }
        c.configOverrides = Json.getObject(root, "config");
        c.robotOverrides = Json.getObject(root, "robot");
        return c;
    }

    private static Segment segmentFromMap(Map<String, Object> m, int index) {
        String type = Json.getString(m, "type", "");
        Segment s;
        if ("path".equals(type)) {
            s = new Segment(Segment.Type.PATH);
            List<Object> pts = Json.getArray(m, "points");
            if (pts == null || pts.size() < 2) {
                throw new JsonException("Segment " + index + ": a path needs at least 2 points");
            }
            s.points = new Point[pts.size()];
            for (int i = 0; i < pts.size(); i++) {
                Object p = pts.get(i);
                if (!(p instanceof List) || ((List<?>) p).size() < 2
                        || !(((List<?>) p).get(0) instanceof Number) || !(((List<?>) p).get(1) instanceof Number)) {
                    throw new JsonException("Segment " + index + ": point " + i + " is not [x, y]");
                }
                List<?> xy = (List<?>) p;
                s.points[i] = new Point(((Number) xy.get(0)).doubleValue(), ((Number) xy.get(1)).doubleValue());
            }
            s.direction = Direction.fromJson(Json.getString(m, "direction", "auto"));
            s.maxPower = Json.getDouble(m, "maxPower", 1.0);
            List<Object> markers = Json.getArray(m, "markers");
            if (markers != null) {
                for (Object o : markers) {
                    if (o instanceof Map) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> mm = (Map<String, Object>) o;
                        s.markers.add(new Marker(Json.getDouble(mm, "at", 0), Json.getString(mm, "name", null), null));
                    }
                }
            }
        } else if ("turn".equals(type)) {
            s = new Segment(Segment.Type.TURN);
            s.heading = Json.getDouble(m, "heading", 0);
        } else if ("turnToPoint".equals(type)) {
            s = new Segment(Segment.Type.TURN_TO_POINT);
            s.x = Json.getDouble(m, "x", 0);
            s.y = Json.getDouble(m, "y", 0);
            s.reverse = Json.getBoolean(m, "reverse", false);
        } else if ("wait".equals(type)) {
            s = new Segment(Segment.Type.WAIT);
            s.ms = Json.getDouble(m, "ms", 0);
        } else if ("waitUntil".equals(type)) {
            s = new Segment(Segment.Type.WAIT_UNTIL);
            s.condition = Json.getString(m, "condition", null);
            s.simMs = Json.getDouble(m, "simMs", 0);
        } else if ("event".equals(type)) {
            s = new Segment(Segment.Type.EVENT);
            s.name = Json.getString(m, "name", null);
        } else {
            // Unknown segment types from a newer file version are skipped.
            return null;
        }
        s.timeoutMs = Json.getDouble(m, "timeoutMs", Segment.DEFAULT_TIMEOUT_MS);
        return s;
    }

    public String toJson() {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("format", FORMAT);
        root.put("version", VERSION);
        if (name != null) root.put("name", name);
        if (alliance != null) root.put("alliance", alliance);
        if (hasStart) {
            Map<String, Object> start = new LinkedHashMap<String, Object>();
            start.put("x", startX);
            start.put("y", startY);
            start.put("heading", startHeadingDeg);
            root.put("startPose", start);
        }
        List<Object> segs = new ArrayList<Object>();
        for (Segment s : segments) {
            segs.add(segmentToMap(s));
        }
        root.put("segments", segs);
        if (configOverrides != null) root.put("config", configOverrides);
        if (robotOverrides != null) root.put("robot", robotOverrides);
        return Json.write(root) + "\n";
    }

    private static Map<String, Object> segmentToMap(Segment s) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("type", s.type.jsonName);
        switch (s.type) {
            case PATH: {
                List<Object> pts = new ArrayList<Object>();
                for (Point p : s.points) {
                    List<Object> xy = new ArrayList<Object>(2);
                    xy.add(p.x);
                    xy.add(p.y);
                    pts.add(xy);
                }
                m.put("points", pts);
                m.put("direction", s.direction.jsonName());
                m.put("timeoutMs", s.timeoutMs);
                m.put("maxPower", s.maxPower);
                List<Object> markers = new ArrayList<Object>();
                for (Marker mk : s.markers) {
                    Map<String, Object> mm = new LinkedHashMap<String, Object>();
                    mm.put("at", mk.at);
                    mm.put("name", mk.name == null ? "" : mk.name);
                    markers.add(mm);
                }
                m.put("markers", markers);
                break;
            }
            case TURN:
                m.put("heading", s.heading);
                m.put("timeoutMs", s.timeoutMs);
                break;
            case TURN_TO_POINT:
                m.put("x", s.x);
                m.put("y", s.y);
                m.put("reverse", s.reverse);
                m.put("timeoutMs", s.timeoutMs);
                break;
            case WAIT:
                m.put("ms", s.ms);
                break;
            case WAIT_UNTIL:
                m.put("condition", s.condition == null ? "" : s.condition);
                m.put("timeoutMs", s.timeoutMs);
                m.put("simMs", s.simMs);
                break;
            case EVENT:
                m.put("name", s.name == null ? "" : s.name);
                break;
            default:
                break;
        }
        return m;
    }
}
