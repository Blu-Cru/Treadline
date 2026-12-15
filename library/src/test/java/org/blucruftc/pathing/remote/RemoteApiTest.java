package org.blucruftc.pathing.remote;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.FollowerConfig;
import org.blucruftc.pathing.PathBuilder;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.Pose;
import org.blucruftc.pathing.RobotProfile;
import org.blucruftc.pathing.json.Json;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class RemoteApiTest {
    private File root;
    private RemoteLinkTest.Clock clock;
    private RemoteLink link;
    private RemoteApi api;

    @Before
    public void setUp() throws IOException {
        root = File.createTempFile("blupathing-remote", "");
        assertTrue(root.delete());
        assertTrue(root.mkdirs());
        clock = new RemoteLinkTest.Clock();
        link = new RemoteLink(clock);
        api = new RemoteApi(link, root);
    }

    @After
    public void tearDown() {
        deleteTree(root);
    }

    private static void deleteTree(File f) {
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteTree(c);
        }
        f.delete();
    }

    private static Map<String, String> q(String... pairs) {
        Map<String, String> m = new HashMap<String, String>();
        for (int i = 0; i < pairs.length; i += 2) m.put(pairs[i], pairs[i + 1]);
        return m;
    }

    private RemoteApi.Response get(String path, String... query) {
        return api.handle("GET", path, q(query), null);
    }

    private RemoteApi.Response post(String path, String body, String... query) {
        return api.handle("POST", path, q(query), body);
    }

    private static Map<String, Object> json(RemoteApi.Response r) {
        assertEquals(RemoteApi.JSON_TYPE, r.contentType);
        return Json.parseObject(r.body);
    }

    private static void assertError(int status, RemoteApi.Response r) {
        assertEquals(r.body, status, r.status);
        Object error = json(r).get("error");
        assertTrue("error message expected in " + r.body, error instanceof String && !((String) error).isEmpty());
        assertEquals("*", r.headers.get(RemoteApi.CORS_HEADER));
    }

    private static String pathJson(String name) {
        PathChain chain = new PathBuilder().startPose(0, 0, 0).follow(new Point(0, 0), new Point(48, 0)).build();
        Map<String, Object> m = Json.parseObject(chain.toJson());
        m.put("name", name);
        return Json.write(m);
    }

    // ---------------------------------------------------------------- info, routing

    @Test
    public void info() {
        RemoteApi.Response r = get("info");
        assertEquals(200, r.status);
        assertEquals("application/json; charset=utf-8", r.contentType);
        assertEquals("*", r.headers.get("Access-Control-Allow-Origin"));
        assertEquals("{\"format\":\"blucru-remote\",\"version\":1,\"name\":\"Blu Pathing\",\"dev\":false}", r.body);

        Map<String, Object> dev = json(new RemoteApi(link, root, true).handle("get", "/info/", null, null));
        assertEquals(Boolean.TRUE, dev.get("dev"));
    }

    @Test
    public void unknownEndpointsAndMethods() {
        assertError(404, get("nope"));
        assertError(404, get(""));
        assertError(405, post("info", ""));
        assertError(405, post("files", ""));
        assertError(405, post("state", ""));
        assertError(405, get("command"));
        assertError(405, get("delete", "name", "paths/a.path.json"));
        assertError(405, api.handle("PUT", "file", q("name", "robot.json"), "{}"));

        RemoteApi.Response options = api.handle("OPTIONS", "command", null, null);
        assertEquals(204, options.status);
        assertEquals("*", options.headers.get(RemoteApi.CORS_HEADER));
    }

    @Test
    public void parseQueryDecodes() {
        Map<String, String> m = RemoteApi.parseQuery("name=paths%2Fmy+auto.path.json&trace=12&flag");
        assertEquals("paths/my auto.path.json", m.get("name"));
        assertEquals("12", m.get("trace"));
        assertEquals("", m.get("flag"));
        assertTrue(RemoteApi.parseQuery(null).isEmpty());
        assertTrue(RemoteApi.parseQuery("").isEmpty());
    }

    // ---------------------------------------------------------------- names

    @Test
    public void validNames() {
        assertEquals(RemoteApi.Kind.ROBOT, RemoteApi.kindOf("robot.json"));
        assertEquals(RemoteApi.Kind.FOLLOWER, RemoteApi.kindOf("follower.json"));
        assertEquals(RemoteApi.Kind.PATH, RemoteApi.kindOf("paths/close_blue.path.json"));
        assertEquals(RemoteApi.Kind.PATH, RemoteApi.kindOf("paths/a.path.json"));
        assertEquals(RemoteApi.Kind.PATH, RemoteApi.kindOf("paths/Far-Blue.v2_final.path.json"));
        assertEquals(RemoteApi.Kind.LOG, RemoteApi.kindOf("logs/close_blue_20260131_142501.csv"));
        StringBuilder eighty = new StringBuilder();
        for (int i = 0; i < 80; i++) eighty.append('a');
        assertEquals(RemoteApi.Kind.PATH, RemoteApi.kindOf("paths/" + eighty + ".path.json"));
        assertEquals(RemoteApi.Kind.LOG, RemoteApi.kindOf("logs/" + eighty + ".csv"));
        assertNull(RemoteApi.kindOf("paths/" + eighty + "a.path.json"));
        assertNull(RemoteApi.kindOf("logs/" + eighty + "a.csv"));
        // The ".." rule is about <name> itself: a name ending in a dot is allowed by the spec.
        assertEquals(RemoteApi.Kind.LOG, RemoteApi.kindOf("logs/a..csv"));
        assertEquals(RemoteApi.Kind.PATH, RemoteApi.kindOf("paths/v1..path.json"));
    }

    @Test
    public void traversalAndOtherBadNamesAreRejected() {
        String[] bad = {
                null, "", "robot", "Robot.json", "robot.json ", " robot.json", "./robot.json", "/robot.json",
                "paths/robot.json", "logs/robot.json", "other.json",
                "../robot.json", "paths/../robot.json", "paths/../../etc/passwd",
                "paths/..path.json/../../x.path.json", "paths/a/../b.path.json", "paths/a/b.path.json",
                "paths//a.path.json", "/paths/a.path.json", "paths\\a.path.json", "paths/a\\b.path.json",
                "paths/a..b.path.json", "paths/...path.json", "logs/a..b.csv", "logs/...csv", "logs/../logs/a.csv",
                "paths/.path.json", "paths/", "paths", "logs/.csv", "logs/",
                "paths/a.json", "paths/a.path", "paths/a.path.json.txt", "paths/a.PATH.JSON", "paths/a.csv",
                "logs/a.path.json", "logs/a.txt", "logs/a.CSV", "logs/a.csv.exe",
                "paths/my auto.path.json", "paths/a%2Fb.path.json", "paths/a:b.path.json", "paths/é.path.json",
                "paths/a\n.path.json", "paths/a\u0000.path.json", "paths/a.path.json\u0000", "paths/a.path.json/",
                "Paths/a.path.json", "LOGS/a.csv", "follower.json/", "robot.json/../follower.json",
        };
        for (String name : bad) {
            assertNull("should be rejected: " + name, RemoteApi.kindOf(name));
            assertError(400, get("file", "name", name));
            assertError(400, post("file", pathJson("x"), "name", name));
            assertError(400, post("delete", "", "name", name));
        }
        assertError(400, get("file"));
        // Nothing was written anywhere by the rejected requests.
        assertEquals(0, root.list().length);
    }

    // ---------------------------------------------------------------- files

    @Test
    public void fileRoundTrip() {
        String body = pathJson("close blue é");
        RemoteApi.Response w = post("file", body, "name", "paths/close_blue.path.json");
        assertEquals(w.body, 200, w.status);
        Map<String, Object> ok = json(w);
        assertEquals(Boolean.TRUE, ok.get("ok"));
        assertEquals("paths/close_blue.path.json", ok.get("name"));
        File onDisk = new File(new File(root, "paths"), "close_blue.path.json");
        assertTrue(onDisk.isFile());
        assertEquals((double) onDisk.length(), ((Number) ok.get("size")).doubleValue(), 0);

        RemoteApi.Response r = get("file", "name", "paths/close_blue.path.json");
        assertEquals(200, r.status);
        assertEquals("text/plain; charset=utf-8", r.contentType);
        assertEquals("*", r.headers.get(RemoteApi.CORS_HEADER));
        assertEquals(body, r.body);

        // Overwrite, then delete.
        String body2 = pathJson("second");
        assertEquals(200, post("file", body2, "name", "paths/close_blue.path.json").status);
        assertEquals(body2, get("file", "name", "paths/close_blue.path.json").body);

        RemoteApi.Response d = post("delete", "", "name", "paths/close_blue.path.json");
        assertEquals("{\"ok\":true}", d.body);
        assertFalse(onDisk.exists());
        assertError(404, get("file", "name", "paths/close_blue.path.json"));
        assertError(404, post("delete", "", "name", "paths/close_blue.path.json"));
    }

    @Test
    public void robotAndFollowerRoundTrip() throws IOException {
        assertError(404, get("file", "name", "robot.json"));
        assertError(404, get("file", "name", "follower.json"));

        String robot = RobotProfile.defaults().toJson();
        String follower = FollowerConfig.defaults().toJson();
        assertEquals(200, post("file", robot, "name", "robot.json").status);
        assertEquals(200, post("file", follower, "name", "follower.json").status);
        assertEquals(robot, get("file", "name", "robot.json").body);
        assertEquals(follower, get("file", "name", "follower.json").body);
        // The library reads back what the API wrote.
        assertEquals(15.0, RobotProfile.load(new File(root, "robot.json")).trackWidth, 0);
        assertEquals(15.0, FollowerConfig.load(new File(root, "follower.json")).lookahead, 0);

        // These two cannot be deleted through the API.
        assertError(400, post("delete", "", "name", "robot.json"));
        assertError(400, post("delete", "", "name", "follower.json"));
        assertTrue(new File(root, "robot.json").isFile());
    }

    @Test
    public void wrongFormatIsRejected() {
        String path = pathJson("p");
        String robot = RobotProfile.defaults().toJson();
        String follower = FollowerConfig.defaults().toJson();

        assertError(400, post("file", "not json at all", "name", "paths/a.path.json"));
        assertError(400, post("file", "", "name", "paths/a.path.json"));
        assertError(400, post("file", "{\"format\":\"blucru-path\"", "name", "paths/a.path.json"));
        assertError(400, post("file", "[1, 2, 3]", "name", "paths/a.path.json"));
        assertError(400, post("file", "\"blucru-path\"", "name", "paths/a.path.json"));
        assertError(400, post("file", "{}", "name", "paths/a.path.json"));
        assertError(400, post("file", "{\"format\": 1}", "name", "paths/a.path.json"));
        assertError(400, post("file", robot, "name", "paths/a.path.json"));
        assertError(400, post("file", follower, "name", "paths/a.path.json"));
        assertError(400, post("file", path, "name", "robot.json"));
        assertError(400, post("file", follower, "name", "robot.json"));
        assertError(400, post("file", path, "name", "follower.json"));
        assertError(400, post("file", robot, "name", "follower.json"));
        // Logs only come from the robot.
        assertError(400, post("file", "t_ms,x,y\n", "name", "logs/a.csv"));
        assertError(400, post("file", path, "name", "logs/a.csv"));

        assertEquals(0, root.list().length);
    }

    @Test
    public void listingIsNewestFirst() throws IOException {
        Map<String, Object> empty = json(get("files"));
        assertTrue(((List<?>) empty.get("paths")).isEmpty());
        assertTrue(((List<?>) empty.get("logs")).isEmpty());
        assertEquals(Boolean.FALSE, empty.get("robot"));
        assertEquals(Boolean.FALSE, empty.get("follower"));

        assertEquals(200, post("file", pathJson("old"), "name", "paths/old.path.json").status);
        assertEquals(200, post("file", pathJson("new"), "name", "paths/new.path.json").status);
        assertEquals(200, post("file", pathJson("mid"), "name", "paths/mid.path.json").status);
        assertEquals(200, post("file", pathJson("tie"), "name", "paths/a_tie.path.json").status);
        File paths = new File(root, "paths");
        assertTrue(new File(paths, "old.path.json").setLastModified(1700000000000L));
        assertTrue(new File(paths, "mid.path.json").setLastModified(1700000500000L));
        assertTrue(new File(paths, "a_tie.path.json").setLastModified(1700000500000L));
        assertTrue(new File(paths, "new.path.json").setLastModified(1700009000000L));
        // Files the API would refuse to serve are not listed.
        Json.writeFile(new File(paths, "notes.txt"), "x");
        Json.writeFile(new File(paths, "has space.path.json"), "{}");
        assertTrue(new File(paths, "folder.path.json").mkdirs());

        File logs = new File(root, "logs");
        Json.writeFile(new File(logs, "run_1.csv"), "t_ms\n1\n");
        Json.writeFile(new File(logs, "run_2.csv"), "t_ms\n1\n2\n");
        Json.writeFile(new File(logs, "stray.path.json"), "{}");
        assertTrue(new File(logs, "run_1.csv").setLastModified(1700000000000L));
        assertTrue(new File(logs, "run_2.csv").setLastModified(1700000100000L));

        assertEquals(200, post("file", RobotProfile.defaults().toJson(), "name", "robot.json").status);

        Map<String, Object> m = json(get("files"));
        List<?> p = (List<?>) m.get("paths");
        assertEquals(4, p.size());
        assertEquals("new.path.json", ((Map<?, ?>) p.get(0)).get("name"));
        assertEquals("a_tie.path.json", ((Map<?, ?>) p.get(1)).get("name"));
        assertEquals("mid.path.json", ((Map<?, ?>) p.get(2)).get("name"));
        assertEquals("old.path.json", ((Map<?, ?>) p.get(3)).get("name"));
        assertEquals(1700000000000.0, ((Number) ((Map<?, ?>) p.get(3)).get("modified")).doubleValue(), 0);
        assertEquals((double) new File(paths, "old.path.json").length(),
                ((Number) ((Map<?, ?>) p.get(3)).get("size")).doubleValue(), 0);

        List<?> l = (List<?>) m.get("logs");
        assertEquals(2, l.size());
        assertEquals("run_2.csv", ((Map<?, ?>) l.get(0)).get("name"));
        assertEquals(9.0, ((Number) ((Map<?, ?>) l.get(0)).get("size")).doubleValue(), 0);
        assertEquals("run_1.csv", ((Map<?, ?>) l.get(1)).get("name"));

        assertEquals(Boolean.TRUE, m.get("robot"));
        assertEquals(Boolean.FALSE, m.get("follower"));

        // Logs can be read and deleted.
        assertEquals("t_ms\n1\n2\n", get("file", "name", "logs/run_2.csv").body);
        assertEquals(200, post("delete", "", "name", "logs/run_2.csv").status);
        assertEquals(1, ((List<?>) json(get("files")).get("logs")).size());
    }

    @Test
    public void logFileNamesAlwaysFitTheApi() {
        File logs = new File(root, "logs");
        StringBuilder longName = new StringBuilder();
        for (int i = 0; i < 80; i++) longName.append('n');
        String[] bases = {"close_blue", "my auto (red) v2", "a..b", "..", longName.toString(), "caf\u00e9/..\\x", ""};
        for (String base : bases) {
            File f = org.blucruftc.pathing.FollowerLogger.timestampedFile(logs, base);
            assertEquals(logs, f.getParentFile());
            assertEquals("log name for '" + base + "': " + f.getName(), RemoteApi.Kind.LOG, RemoteApi.kindOf("logs/" + f.getName()));
        }
        assertTrue(org.blucruftc.pathing.FollowerLogger.timestampedFile(logs, "close_blue").getName().startsWith("close_blue_2"));
    }

    // ---------------------------------------------------------------- state

    private RemoteState menuState() {
        return new RemoteState("Blu Pathing Tuning").screen(RemoteState.SCREEN_MENU, "Blu Pathing Tuning")
                .menu(new String[]{"Motor directions", "Localizer", "Characterize robot (automatic)"}, 2)
                .buttons("a", "Open", "up", "Up", "down", "Down")
                .line("> 3. Characterize robot (automatic)")
                .pose(new Pose(1.2, -3.4, Math.toRadians(90)));
    }

    @Test
    public void stateIsIdleUntilAnOpModePublishes() {
        Map<String, Object> s = json(get("state", "trace", "0"));
        assertTrue(((Number) s.get("ageMs")).doubleValue() > 1000);
        assertEquals("", s.get("opMode"));
        assertEquals("idle", s.get("screen"));
        assertTrue(((Map<?, ?>) s.get("buttons")).isEmpty());
        assertTrue(s.containsKey("pose"));
        assertNull(s.get("pose"));
        assertNull(s.get("path"));
        Map<?, ?> trace = (Map<?, ?>) s.get("trace");
        assertEquals(0.0, trace.get("next"));
        for (String k : new String[]{"t", "x", "y", "heading", "left", "right", "speed"}) {
            assertTrue(k, ((List<?>) trace.get(k)).isEmpty());
        }
    }

    @Test
    public void stateShowsWhatWasPublished() {
        link.publish(menuState());
        clock.ms += 12;
        Map<String, Object> s = json(get("state", "trace", "0"));
        assertEquals(12.0, s.get("ageMs"));
        assertEquals("Blu Pathing Tuning", s.get("opMode"));
        assertEquals("menu", s.get("screen"));
        assertEquals("Blu Pathing Tuning", s.get("title"));
        assertEquals(3, ((List<?>) s.get("menu")).size());
        assertEquals("Localizer", ((List<?>) s.get("menu")).get(1));
        assertEquals(2.0, s.get("selected"));
        assertEquals("> 3. Characterize robot (automatic)", ((List<?>) s.get("lines")).get(0));
        Map<?, ?> buttons = (Map<?, ?>) s.get("buttons");
        assertEquals(3, buttons.size());
        assertEquals("Open", buttons.get("a"));
        Map<?, ?> pose = (Map<?, ?>) s.get("pose");
        assertEquals(1.2, pose.get("x"));
        assertEquals(-3.4, pose.get("y"));
        assertEquals(90.0, pose.get("heading"));
        assertNull(s.get("path"));

        RemoteState following = menuState().screen(RemoteState.SCREEN_RUNNING, "Follow a path file");
        following.path = java.util.Arrays.asList(new Point(0, 0), new Point(48, 0));
        link.publish(following);
        s = json(get("state"));
        assertEquals("running", s.get("screen"));
        assertEquals("[[0,0],[48,0]]", Json.writeCompact(s.get("path")));
    }

    @Test
    public void stateGoesIdleAfterOneSecond() {
        link.publish(menuState());
        link.trace(0, new Pose(1, 2, 0), 0.1, 0.2, 3);
        clock.ms += 1000;
        assertEquals("menu", json(get("state")).get("screen"));
        clock.ms += 1;
        Map<String, Object> s = json(get("state", "trace", "0"));
        assertEquals(1001.0, s.get("ageMs"));
        assertEquals("", s.get("opMode"));
        assertEquals("idle", s.get("screen"));
        assertTrue(((Map<?, ?>) s.get("buttons")).isEmpty());
        assertTrue(((List<?>) s.get("lines")).isEmpty());
        // The last pose is still there for the field view.
        assertNotNull(s.get("pose"));
    }

    @Test
    public void tracePaging() {
        link.publish(menuState());
        for (int i = 0; i < 5; i++) {
            link.trace(i * 20, new Pose(i, 2 * i, Math.toRadians(10 * i)), 0.25, -0.25, 1.5);
        }
        Map<?, ?> t = (Map<?, ?>) json(get("state", "trace", "0")).get("trace");
        assertEquals(5.0, t.get("next"));
        assertEquals("[0,20,40,60,80]", Json.writeCompact(t.get("t")));
        assertEquals("[0,1,2,3,4]", Json.writeCompact(t.get("x")));
        assertEquals("[0,2,4,6,8]", Json.writeCompact(t.get("y")));
        assertEquals("[0,10,20,30,40]", Json.writeCompact(t.get("heading")));
        assertEquals("[0.25,0.25,0.25,0.25,0.25]", Json.writeCompact(t.get("left")));
        assertEquals("[-0.25,-0.25,-0.25,-0.25,-0.25]", Json.writeCompact(t.get("right")));
        assertEquals("[1.5,1.5,1.5,1.5,1.5]", Json.writeCompact(t.get("speed")));

        // Ask from "next": nothing new yet.
        t = (Map<?, ?>) json(get("state", "trace", "5")).get("trace");
        assertEquals(5.0, t.get("next"));
        assertTrue(((List<?>) t.get("t")).isEmpty());

        // Two more samples arrive.
        link.trace(100, new Pose(5, 10, 0), 0, 0, 0);
        link.trace(120, new Pose(6, 12, 0), 0, 0, 0);
        t = (Map<?, ?>) json(get("state", "trace", "5")).get("trace");
        assertEquals(7.0, t.get("next"));
        assertEquals("[100,120]", Json.writeCompact(t.get("t")));
        assertEquals("[5,6]", Json.writeCompact(t.get("x")));

        // No trace parameter: the screen only.
        t = (Map<?, ?>) json(get("state")).get("trace");
        assertEquals(7.0, t.get("next"));
        assertTrue(((List<?>) t.get("t")).isEmpty());

        assertError(400, get("state", "trace", "-1"));
        assertError(400, get("state", "trace", "abc"));
        assertError(400, get("state", "trace", "1.5"));
    }

    @Test
    public void tracePagingAfterAReset() {
        link.publish(menuState());
        for (int i = 0; i < 300; i++) {
            link.trace(i * 20, new Pose(i, 0, 0), 0, 0, 0);
        }
        assertEquals(300.0, ((Map<?, ?>) json(get("state", "trace", "290")).get("trace")).get("next"));

        // A new tuning item starts: the trace is cleared and indices restart.
        link.clearTrace();
        link.trace(0, new Pose(-1, 0, 0), 0, 0, 0);
        link.trace(20, new Pose(-2, 0, 0), 0, 0, 0);
        Map<?, ?> t = (Map<?, ?>) json(get("state", "trace", "300")).get("trace");
        assertEquals("next goes down", 2.0, t.get("next"));
        assertEquals("[0,20]", Json.writeCompact(t.get("t")));
        assertEquals("[-1,-2]", Json.writeCompact(t.get("x")));
    }

    @Test
    public void traceReturnsTheNewest2000() {
        link.publish(menuState());
        for (int i = 0; i < 2500; i++) {
            link.trace(i, new Pose(i, 0, 0), 0, 0, 0);
        }
        Map<?, ?> t = (Map<?, ?>) json(get("state", "trace", "0")).get("trace");
        assertEquals(2500.0, t.get("next"));
        List<?> x = (List<?>) t.get("x");
        assertEquals(2000, x.size());
        assertEquals(500.0, x.get(0));
        assertEquals(2499.0, x.get(1999));
    }

    // ---------------------------------------------------------------- commands

    @Test
    public void commandsNeedARunningOpMode() {
        assertError(409, post("command", "{\"cmd\":\"button\",\"name\":\"a\"}"));
        assertNull(link.pollCommand());

        link.publish(menuState());
        clock.ms += 1001;
        assertError(409, post("command", "{\"cmd\":\"button\",\"name\":\"a\"}"));
        assertError(409, post("command", "{\"cmd\":\"select\",\"index\":1}"));
        assertNull(link.pollCommand());

        link.publish(menuState());
        clock.ms += 1000;
        assertEquals(200, post("command", "{\"cmd\":\"button\",\"name\":\"a\"}").status);
        assertTrue(link.pollCommand().isButton("a"));
    }

    @Test
    public void commandsAreQueuedInOrder() {
        link.publish(menuState());
        RemoteApi.Response r = post("command", "{\"cmd\":\"button\",\"name\":\"down\"}");
        assertEquals(200, r.status);
        assertEquals("{\"ok\":true}", r.body);
        assertEquals("*", r.headers.get(RemoteApi.CORS_HEADER));
        assertEquals(200, post("command", "{\"cmd\":\"select\",\"index\":2}").status);
        for (String b : new String[]{"a", "b", "x", "y", "up"}) {
            assertEquals(200, post("command", "{\"cmd\":\"button\",\"name\":\"" + b + "\"}").status);
        }

        assertTrue(link.pollCommand().isButton("down"));
        RemoteCommand select = link.pollCommand();
        assertTrue(select.isSelect());
        assertEquals(2, select.index);
        for (String b : new String[]{"a", "b", "x", "y", "up"}) {
            assertTrue(link.pollCommand().isButton(b));
        }
        assertNull(link.pollCommand());
    }

    @Test
    public void badCommandsAreRejected() {
        link.publish(menuState());
        assertError(400, post("command", ""));
        assertError(400, post("command", "press a"));
        assertError(400, post("command", "[]"));
        assertError(400, post("command", "{}"));
        assertError(400, post("command", "{\"cmd\":\"jump\"}"));
        assertError(400, post("command", "{\"cmd\":\"button\"}"));
        assertError(400, post("command", "{\"cmd\":\"button\",\"name\":\"left\"}"));
        assertError(400, post("command", "{\"cmd\":\"button\",\"name\":\"A\"}"));
        assertError(400, post("command", "{\"cmd\":\"button\",\"name\":1}"));
        assertError(400, post("command", "{\"cmd\":\"select\"}"));
        assertError(400, post("command", "{\"cmd\":\"select\",\"index\":\"2\"}"));
        assertError(400, post("command", "{\"cmd\":\"select\",\"index\":-1}"));
        assertError(400, post("command", "{\"cmd\":\"select\",\"index\":1.5}"));
        assertError(400, post("command", "{\"cmd\":\"select\",\"index\":3}"));
        assertNull(link.pollCommand());
    }
}
