package org.blucruftc.pathing.remote;

import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.json.Json;
import org.blucruftc.pathing.json.JsonException;

import java.io.File;
import java.io.IOException;
import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The robot's JSON API (spec section 8), independent of any web server: give it a request's
 * method, the path after {@code /blupathing/api/}, the query parameters and the body, and it
 * returns the status, content type and body to send. The robot's web server and the desktop dev
 * robot both sit on top of this class.
 */
public final class RemoteApi {
    /** Where the API is mounted on the web server. */
    public static final String BASE_PATH = "/blupathing/api/";
    /** Every response must carry this header (the {@link Response#headers} already include it). */
    public static final String CORS_HEADER = "Access-Control-Allow-Origin";
    public static final String CORS_VALUE = "*";

    public static final String JSON_TYPE = "application/json; charset=utf-8";
    public static final String TEXT_TYPE = "text/plain; charset=utf-8";

    public static final String INFO_FORMAT = "blucru-remote";
    public static final int VERSION = 1;

    public static final String ROBOT_FILE = "robot.json";
    public static final String FOLLOWER_FILE = "follower.json";
    public static final String PATHS_DIR = "paths";
    public static final String LOGS_DIR = "logs";
    public static final String PATH_SUFFIX = ".path.json";
    public static final String LOG_SUFFIX = ".csv";

    private static final List<String> BUTTONS = Arrays.asList("a", "b", "x", "y", "up", "down");

    /** What to send back. */
    public static final class Response {
        public final int status;
        public final String contentType;
        /** UTF-8 text. */
        public final String body;
        /** Extra headers to add; always contains the CORS header. */
        public final Map<String, String> headers = new LinkedHashMap<String, String>();

        Response(int status, String contentType, String body) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
            headers.put(CORS_HEADER, CORS_VALUE);
            headers.put("Cache-Control", "no-store");
        }
    }

    private final RemoteLink link;
    private final File root;
    private final boolean dev;

    /**
     * @param link the hub the OpModes publish to
     * @param root the folder file names are relative to ({@code /sdcard/FIRST/blucru-pathing} on a robot)
     * @param dev  true on the desktop dev robot
     */
    public RemoteApi(RemoteLink link, File root, boolean dev) {
        this.link = link;
        this.root = root;
        this.dev = dev;
    }

    public RemoteApi(RemoteLink link, File root) {
        this(link, root, false);
    }

    public File getRoot() {
        return root;
    }

    // ---------------------------------------------------------------- dispatch

    /**
     * Handles one request. Never throws.
     *
     * @param method HTTP method, any case
     * @param path   the path after {@code /blupathing/api/}, for example {@code "file"}
     * @param query  decoded query parameters (may be null)
     * @param body   the raw request body as text (may be null)
     */
    public Response handle(String method, String path, Map<String, String> query, String body) {
        try {
            String m = method == null ? "" : method.toUpperCase(java.util.Locale.US);
            String p = path == null ? "" : path;
            while (p.startsWith("/")) p = p.substring(1);
            while (p.endsWith("/")) p = p.substring(0, p.length() - 1);
            if (query == null) query = Collections.<String, String>emptyMap();
            if (body == null) body = "";

            if (m.equals("OPTIONS")) {
                // Not needed for the requests in the spec (no preflight), but harmless to answer.
                Response r = new Response(204, TEXT_TYPE, "");
                r.headers.put("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                r.headers.put("Access-Control-Allow-Headers", "Content-Type");
                r.headers.put("Access-Control-Allow-Private-Network", "true");
                return r;
            }
            boolean get = m.equals("GET");
            boolean post = m.equals("POST");

            if (p.equals("info")) {
                return get ? info() : wrongMethod("GET", p);
            } else if (p.equals("files")) {
                return get ? files() : wrongMethod("GET", p);
            } else if (p.equals("file")) {
                if (get) return readFile(query.get("name"));
                if (post) return writeFile(query.get("name"), body);
                return wrongMethod("GET or POST", p);
            } else if (p.equals("delete")) {
                return post ? delete(query.get("name")) : wrongMethod("POST", p);
            } else if (p.equals("state")) {
                return get ? state(query.get("trace"), query.get("id")) : wrongMethod("GET", p);
            } else if (p.equals("command")) {
                return post ? command(body) : wrongMethod("POST", p);
            }
            return error(404, "There is no '" + p + "' in the Blu Pathing API.");
        } catch (Exception e) {
            return error(500, "The robot hit an error: " + e);
        }
    }

    private static Response wrongMethod(String wanted, String path) {
        return error(405, "'" + path + "' needs " + wanted + ".");
    }

    public static Response json(int status, Object value) {
        return new Response(status, JSON_TYPE, Json.writeCompact(value));
    }

    public static Response error(int status, String message) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("error", message);
        return json(status, m);
    }

    /** Splits and decodes a raw query string such as {@code name=paths%2Fa.path.json&trace=0}. */
    public static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        if (rawQuery == null || rawQuery.isEmpty()) {
            return out;
        }
        for (String part : rawQuery.split("&")) {
            if (part.isEmpty()) continue;
            int eq = part.indexOf('=');
            String k = eq < 0 ? part : part.substring(0, eq);
            String v = eq < 0 ? "" : part.substring(eq + 1);
            try {
                out.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
            } catch (UnsupportedEncodingException e) {
                out.put(k, v);
            } catch (IllegalArgumentException e) {
                out.put(k, v);
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- file names

    /** What a valid file name refers to. */
    public enum Kind { ROBOT, FOLLOWER, PATH, LOG }

    /**
     * The kind of file a name refers to, or null if the name is not allowed (spec section 8.2):
     * exactly {@code robot.json}, {@code follower.json}, {@code paths/<name>.path.json} or
     * {@code logs/<name>.csv}, with {@code <name>} 1 to 80 of {@code A-Z a-z 0-9 . _ -} and no "..".
     */
    public static Kind kindOf(String name) {
        if (name == null) return null;
        if (name.equals(ROBOT_FILE)) return Kind.ROBOT;
        if (name.equals(FOLLOWER_FILE)) return Kind.FOLLOWER;
        if (name.startsWith(PATHS_DIR + "/") && name.endsWith(PATH_SUFFIX)) {
            int from = PATHS_DIR.length() + 1;
            int to = name.length() - PATH_SUFFIX.length();
            return to >= from && validBaseName(name.substring(from, to)) ? Kind.PATH : null;
        }
        if (name.startsWith(LOGS_DIR + "/") && name.endsWith(LOG_SUFFIX)) {
            int from = LOGS_DIR.length() + 1;
            int to = name.length() - LOG_SUFFIX.length();
            return to >= from && validBaseName(name.substring(from, to)) ? Kind.LOG : null;
        }
        return null;
    }

    /** True for 1 to 80 characters of {@code [A-Za-z0-9._-]} with no "..". */
    public static boolean validBaseName(String s) {
        if (s == null || s.length() < 1 || s.length() > 80 || s.contains("..")) {
            return false;
        }
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            boolean ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '.' || c == '_' || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private static final String NAME_HELP = "The file name must be robot.json, follower.json, "
            + "paths/<name>.path.json or logs/<name>.csv, where <name> is 1 to 80 letters, digits, "
            + "dots, dashes or underscores.";

    private static Response badName(String name) {
        if (name == null || name.isEmpty()) {
            return error(400, "Add ?name=<file> to the request. " + NAME_HELP);
        }
        return error(400, "'" + name + "' is not an allowed file name. " + NAME_HELP);
    }

    private File fileFor(String name) {
        return new File(root, name.replace('/', File.separatorChar));
    }

    // ---------------------------------------------------------------- endpoints

    private Response info() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("format", INFO_FORMAT);
        m.put("version", VERSION);
        m.put("name", "Blu Pathing");
        m.put("dev", dev);
        return json(200, m);
    }

    private Response files() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("paths", list(PATHS_DIR));
        m.put("logs", list(LOGS_DIR));
        m.put("robot", new File(root, ROBOT_FILE).isFile());
        m.put("follower", new File(root, FOLLOWER_FILE).isFile());
        return json(200, m);
    }

    /** The valid files in one folder, newest first (ties by name). */
    private List<Object> list(String dir) {
        List<Object> out = new ArrayList<Object>();
        File[] found = new File(root, dir).listFiles();
        if (found == null) {
            return out;
        }
        final List<File> files = new ArrayList<File>();
        final Map<File, Long> modified = new LinkedHashMap<File, Long>();
        for (File f : found) {
            if (f.isFile() && kindOf(dir + "/" + f.getName()) != null) {
                files.add(f);
                modified.put(f, f.lastModified());
            }
        }
        Collections.sort(files, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                long ma = modified.get(a), mb = modified.get(b);
                if (ma != mb) return ma > mb ? -1 : 1;
                return a.getName().compareTo(b.getName());
            }
        });
        for (File f : files) {
            Map<String, Object> e = new LinkedHashMap<String, Object>();
            e.put("name", f.getName());
            e.put("size", f.length());
            e.put("modified", modified.get(f));
            out.add(e);
        }
        return out;
    }

    private Response readFile(String name) throws IOException {
        if (kindOf(name) == null) {
            return badName(name);
        }
        File f = fileFor(name);
        if (!f.isFile()) {
            return error(404, "There is no " + name + " on the robot.");
        }
        return new Response(200, TEXT_TYPE, Json.readFile(f));
    }

    private Response writeFile(String name, String body) throws IOException {
        Kind kind = kindOf(name);
        if (kind == null) {
            return badName(name);
        }
        String format;
        if (kind == Kind.ROBOT) {
            format = RobotProfile.FORMAT;
        } else if (kind == Kind.FOLLOWER) {
            format = FollowerConfig.FORMAT;
        } else if (kind == Kind.PATH) {
            format = PathChain.FORMAT;
        } else {
            return error(400, "Logs are written by the robot and cannot be uploaded.");
        }
        Object parsed;
        try {
            parsed = Json.parse(body);
        } catch (JsonException e) {
            return error(400, name + " is not valid JSON: " + e.getMessage());
        }
        if (!(parsed instanceof Map)) {
            return error(400, name + " must be a JSON object with \"format\": \"" + format + "\".");
        }
        Object actual = ((Map<?, ?>) parsed).get("format");
        if (!format.equals(actual)) {
            return error(400, name + " must have \"format\": \"" + format + "\", but this file has "
                    + (actual == null ? "no format" : "\"format\": " + Json.writeCompact(actual))
                    + ". Is it the right kind of file?");
        }
        File f = fileFor(name);
        Json.writeFile(f, body);
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", true);
        m.put("name", name);
        m.put("size", f.length());
        return json(200, m);
    }

    private Response delete(String name) {
        Kind kind = kindOf(name);
        if (kind == null) {
            return badName(name);
        }
        if (kind != Kind.PATH && kind != Kind.LOG) {
            return error(400, "Only files in paths/ and logs/ can be deleted.");
        }
        File f = fileFor(name);
        if (!f.isFile()) {
            return error(404, "There is no " + name + " on the robot.");
        }
        if (!f.delete()) {
            return error(500, "The robot could not delete " + name + ".");
        }
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", true);
        return json(200, m);
    }

    private Response state(String traceParam, String idParam) {
        // id: the trace id the client last saw. A different id means the trace was cleared.
        int knownId = Integer.MIN_VALUE;
        if (idParam != null && !idParam.isEmpty()) {
            try {
                knownId = Integer.parseInt(idParam.trim());
            } catch (NumberFormatException e) {
                return error(400, "id must be the trace 'id' from the last reply.");
            }
        }
        // No trace parameter: just the screen, no samples.
        int from = -1;
        if (traceParam != null && !traceParam.isEmpty()) {
            try {
                from = Integer.parseInt(traceParam.trim());
            } catch (NumberFormatException e) {
                from = -2;
            }
            if (from < 0) {
                return error(400, "trace must be a whole number, 0 or more (the 'next' from the last reply).");
            }
        }
        return json(200, stateMap(from, knownId));
    }

    /** The snapshot of spec section 8.4. {@code traceFrom} < 0 leaves the samples out. */
    Map<String, Object> stateMap(int traceFrom) {
        return stateMap(traceFrom, Integer.MIN_VALUE);
    }

    Map<String, Object> stateMap(int traceFrom, int knownId) {
        // Read the link in one go so the pieces agree.
        RemoteState s;
        long age;
        RemoteLink.Trace tr;
        synchronized (link) {
            s = link.getState();
            age = link.getAgeMs();
            if (traceFrom < 0) {
                tr = link.getTrace(link.getTraceCount());
            } else if (knownId == Integer.MIN_VALUE) {
                tr = link.getTrace(traceFrom);
            } else {
                tr = link.getTrace(traceFrom, knownId);
            }
        }
        boolean active = s != null && age <= RemoteLink.ACTIVE_MS;
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ageMs", age);
        m.put("opMode", active ? str(s.opMode) : "");
        m.put("screen", active ? str(s.screen) : RemoteState.SCREEN_IDLE);
        m.put("title", active ? str(s.title) : "");
        m.put("menu", active ? new ArrayList<Object>(s.menu) : new ArrayList<Object>());
        m.put("selected", active ? s.selected : 0);
        m.put("lines", active ? new ArrayList<Object>(s.lines) : new ArrayList<Object>());
        m.put("buttons", active ? new LinkedHashMap<String, Object>(s.buttons) : new LinkedHashMap<String, Object>());
        // The last known pose stays visible after the OpMode stops.
        if (s != null && s.pose != null) {
            Map<String, Object> pose = new LinkedHashMap<String, Object>();
            pose.put("x", round(s.pose.x, 1000));
            pose.put("y", round(s.pose.y, 1000));
            pose.put("heading", round(Math.toDegrees(s.pose.heading), 100));
            m.put("pose", pose);
        } else {
            m.put("pose", null);
        }
        if (active && s.path != null) {
            List<Object> path = new ArrayList<Object>();
            for (Point p : s.path) {
                List<Object> xy = new ArrayList<Object>(2);
                xy.add(round(p.x, 1000));
                xy.add(round(p.y, 1000));
                path.add(xy);
            }
            m.put("path", path);
        } else {
            m.put("path", null);
        }
        Map<String, Object> trace = new LinkedHashMap<String, Object>();
        trace.put("id", tr.id);
        trace.put("next", tr.next);
        trace.put("t", list(tr.t, 10));
        trace.put("x", list(tr.x, 1000));
        trace.put("y", list(tr.y, 1000));
        trace.put("heading", list(tr.heading, 100));
        trace.put("left", list(tr.left, 1000));
        trace.put("right", list(tr.right, 1000));
        trace.put("speed", list(tr.speed, 100));
        m.put("trace", trace);
        return m;
    }

    private static String str(String s) {
        return s == null ? "" : s;
    }

    private static double round(double v, double scale) {
        return Math.round(v * scale) / scale;
    }

    private static List<Object> list(double[] values, double scale) {
        List<Object> out = new ArrayList<Object>(values.length);
        for (double v : values) {
            out.add(round(v, scale));
        }
        return out;
    }

    private Response command(String body) {
        Map<String, Object> m;
        try {
            m = Json.parseObject(body);
        } catch (JsonException e) {
            return error(400, "The command must be JSON like {\"cmd\":\"button\",\"name\":\"a\"}: " + e.getMessage());
        }
        Object cmd = m.get("cmd");
        RemoteCommand command;
        if (RemoteCommand.BUTTON.equals(cmd)) {
            Object name = m.get("name");
            if (!(name instanceof String) || !BUTTONS.contains(name)) {
                return error(400, "A button command needs \"name\": one of a, b, x, y, up, down.");
            }
            command = RemoteCommand.button((String) name);
        } else if (RemoteCommand.SELECT.equals(cmd)) {
            Object index = m.get("index");
            if (!(index instanceof Number)) {
                return error(400, "A select command needs \"index\": the menu item's number, starting at 0.");
            }
            double d = ((Number) index).doubleValue();
            if (d < 0 || d != Math.rint(d) || d > Integer.MAX_VALUE) {
                return error(400, "A select command needs \"index\": the menu item's number, starting at 0.");
            }
            command = RemoteCommand.select((int) d);
        } else {
            return error(400, "\"cmd\" must be \"button\" or \"select\".");
        }
        synchronized (link) {
            RemoteState s = link.getState();
            if (s == null || !link.isActive()) {
                return error(409, "No Blu Pathing OpMode is running. Start \"Blu Pathing Tuning\" on the Driver Station, then try again.");
            }
            if (command.isSelect() && command.index >= s.menu.size()) {
                return error(400, "There is no menu item " + command.index + ": the menu has " + s.menu.size() + " items.");
            }
            link.offer(command);
        }
        Map<String, Object> ok = new LinkedHashMap<String, Object>();
        ok.put("ok", true);
        return json(200, ok);
    }
}
