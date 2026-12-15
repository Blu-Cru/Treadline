package org.blucruftc.pathing.remote;

import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.Segment;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * What an OpMode shows the browser (spec section 8.4): the same screen the Driver Station shows,
 * plus the pose and the path being followed. Fill one in each loop and hand it to
 * {@link RemoteLink#publish}; the link keeps its own copy, so the object can be reused.
 */
public final class RemoteState {
    public static final String SCREEN_MENU = "menu";
    public static final String SCREEN_RUNNING = "running";
    public static final String SCREEN_DONE = "done";
    public static final String SCREEN_IDLE = "idle";

    /** The OpMode's name as the Driver Station lists it. */
    public String opMode = "";
    /** One of the SCREEN_ constants. */
    public String screen = SCREEN_IDLE;
    public String title = "";
    /** The tuning menu's items, or empty if the OpMode has no menu. */
    public List<String> menu = new ArrayList<String>();
    /** Index of the highlighted menu item. */
    public int selected = 0;
    /** The text lines exactly as the Driver Station shows them. */
    public List<String> lines = new ArrayList<String>();
    /** What each usable button does right now: "a", "b", "x", "y", "up", "down" to a short label. */
    public Map<String, String> buttons = new LinkedHashMap<String, String>();
    /** Field pose (heading in radians, as everywhere in the library), or null if unknown. */
    public Pose pose = null;
    /** The polyline being followed, or null. */
    public List<Point> path = null;

    public RemoteState() {
    }

    public RemoteState(String opMode) {
        this.opMode = opMode;
    }

    public RemoteState screen(String screen, String title) {
        this.screen = screen;
        this.title = title;
        return this;
    }

    public RemoteState menu(String[] items, int selected) {
        this.menu = new ArrayList<String>();
        Collections.addAll(this.menu, items);
        this.selected = selected;
        return this;
    }

    /** Replaces the button labels: name, label, name, label... */
    public RemoteState buttons(String... nameLabelPairs) {
        buttons = new LinkedHashMap<String, String>();
        for (int i = 0; i + 1 < nameLabelPairs.length; i += 2) {
            buttons.put(nameLabelPairs[i], nameLabelPairs[i + 1]);
        }
        return this;
    }

    public RemoteState line(String text) {
        lines.add(text);
        return this;
    }

    public RemoteState clearLines() {
        lines = new ArrayList<String>();
        return this;
    }

    public RemoteState pose(Pose pose) {
        this.pose = pose;
        return this;
    }

    /** Shows the chain's path segments as one polyline; null clears it. */
    public RemoteState path(PathChain chain) {
        this.path = chain == null ? null : polyline(chain);
        return this;
    }

    /**
     * Every path segment of the chain joined into one polyline, in driving order. A point equal
     * to the one before it (where one path continues from the last) appears once.
     */
    public static List<Point> polyline(PathChain chain) {
        List<Point> out = new ArrayList<Point>();
        for (Segment s : chain.getSegments()) {
            if (s.getType() != Segment.Type.PATH || s.getPoints() == null) {
                continue;
            }
            for (Point p : s.getPoints()) {
                if (!out.isEmpty()) {
                    Point last = out.get(out.size() - 1);
                    if (last.x == p.x && last.y == p.y) {
                        continue;
                    }
                }
                out.add(p);
            }
        }
        return out;
    }

    /** A copy that shares nothing mutable with this one. */
    public RemoteState copy() {
        RemoteState c = new RemoteState();
        c.opMode = opMode;
        c.screen = screen;
        c.title = title;
        c.menu = menu == null ? new ArrayList<String>() : new ArrayList<String>(menu);
        c.selected = selected;
        c.lines = lines == null ? new ArrayList<String>() : new ArrayList<String>(lines);
        c.buttons = buttons == null ? new LinkedHashMap<String, String>() : new LinkedHashMap<String, String>(buttons);
        c.pose = pose;
        c.path = path == null ? null : new ArrayList<Point>(path);
        return c;
    }
}
