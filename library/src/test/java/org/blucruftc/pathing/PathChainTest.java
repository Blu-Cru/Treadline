package org.blucruftc.pathing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.blucruftc.pathing.json.Json;
import org.blucruftc.pathing.json.JsonException;
import org.junit.Test;

import java.io.File;
import java.util.List;
import java.util.Map;

public class PathChainTest {
    /** The example from spec section 6.1. */
    static final String SPEC_EXAMPLE = "{\n"
            + "  \"format\": \"blucru-path\",\n"
            + "  \"version\": 1,\n"
            + "  \"name\": \"close_blue_preload\",\n"
            + "  \"alliance\": \"blue\",\n"
            + "  \"startPose\": { \"x\": -53.66, \"y\": -51.5, \"heading\": 49.8 },\n"
            + "  \"segments\": [\n"
            + "    { \"type\": \"path\", \"points\": [[-53.66, -51.5], [-41.27, -38.87]],\n"
            + "      \"direction\": \"auto\", \"timeoutMs\": 1000, \"maxPower\": 1.0,\n"
            + "      \"markers\": [ { \"at\": 0.5, \"name\": \"intakeOn\" } ] },\n"
            + "    { \"type\": \"event\", \"name\": \"shoot\" },\n"
            + "    { \"type\": \"wait\", \"ms\": 500 },\n"
            + "    { \"type\": \"waitUntil\", \"condition\": \"shooterReady\", \"timeoutMs\": 2000, \"simMs\": 400 },\n"
            + "    { \"type\": \"turn\", \"heading\": 90, \"timeoutMs\": 1000 },\n"
            + "    { \"type\": \"turnToPoint\", \"x\": -58, \"y\": -58, \"reverse\": false, \"timeoutMs\": 1000 }\n"
            + "  ],\n"
            + "  \"config\": { \"lookahead\": 15 },\n"
            + "  \"robot\": { \"trackWidth\": 15 },\n"
            + "  \"editor\": { \"waypoints\": [1, 2, 3], \"future\": { \"x\": null } }\n"
            + "}";

    @Test
    public void parsesTheSpecExample() {
        PathChain c = PathChain.fromJson(SPEC_EXAMPLE);
        assertEquals("close_blue_preload", c.getName());
        assertEquals("blue", c.getAlliance());
        assertEquals(-53.66, c.getStartPose().x, 0);
        assertEquals(49.8, c.getStartPose().getHeadingDegrees(), 1e-9);
        List<Segment> s = c.getSegments();
        assertEquals(6, s.size());
        assertEquals(Segment.Type.PATH, s.get(0).getType());
        assertEquals(2, s.get(0).getPoints().length);
        assertEquals(-38.87, s.get(0).getPoints()[1].y, 0);
        assertEquals(Direction.AUTO, s.get(0).getDirection());
        assertEquals(1000, s.get(0).getTimeoutMs(), 0);
        assertEquals(0.5, s.get(0).getMarkers().get(0).at, 0);
        assertEquals("intakeOn", s.get(0).getMarkers().get(0).name);
        assertEquals("shoot", s.get(1).getName());
        assertEquals(500, s.get(2).getWaitMs(), 0);
        assertEquals("shooterReady", s.get(3).getCondition());
        assertEquals(400, s.get(3).getSimMs(), 0);
        assertEquals(90, s.get(4).getHeading(), 0);
        assertEquals(-58, s.get(5).getTarget().x, 0);
        assertFalse(s.get(5).isReverse());
        assertEquals(15.0, ((Number) c.getConfigOverrides().get("lookahead")).doubleValue(), 0);
    }

    @Test
    public void optionalFieldsDefault() {
        PathChain c = PathChain.fromJson("{\"segments\":[{\"type\":\"path\",\"points\":[[0,0],[10,0]]},"
                + "{\"type\":\"turn\",\"heading\":45},{\"type\":\"mystery\",\"x\":1}]}");
        assertEquals(2, c.size());     // unknown segment type skipped
        Segment p = c.getSegments().get(0);
        assertEquals(Direction.AUTO, p.getDirection());
        assertEquals(5000, p.getTimeoutMs(), 0);
        assertEquals(1.0, p.getMaxPower(), 0);
        assertTrue(p.getMarkers().isEmpty());
        assertEquals(5000, c.getSegments().get(1).getTimeoutMs(), 0);
        assertNull(c.getStartPose());
    }

    @Test
    public void jsonRoundTrip() {
        PathChain a = PathChain.fromJson(SPEC_EXAMPLE);
        String json1 = a.toJson();
        PathChain b = PathChain.fromJson(json1);
        assertEquals(json1, b.toJson());
        // Semantically equal to the source once the editor block is dropped.
        Map<String, Object> src = Json.parseObject(SPEC_EXAMPLE);
        src.remove("editor");
        assertEquals(src, Json.parseObject(json1));
    }

    @Test
    public void builderRoundTripsThroughJson() {
        PathChain built = new PathBuilder()
                .name("demo").alliance("blue")
                .startPose(-53.66, -51.5, 49.8)
                .follow(new Point(-53.66, -51.5), new Point(-41.27, -38.87)).timeout(1000)
                .followReverse(new Point(-41.27, -38.87), new Point(-20, -38)).maxPower(0.6).marker(0.5, "intakeOn")
                .followForward(new Point(-20, -38), new Point(0, -38))
                .event("shoot")
                .run(new Runnable() {
                    @Override
                    public void run() {
                    }
                })
                .waitMs(500)
                .waitUntil("shooterReady", 2000)
                .turnTo(90).timeout(1000)
                .turnToPoint(-58, -58)
                .build();
        PathChain loaded = PathChain.fromJson(built.toJson());
        assertEquals(built.toJson(), loaded.toJson());
        assertEquals(9, loaded.size());
        assertEquals(Direction.REVERSE, loaded.getSegments().get(1).getDirection());
        assertEquals(0.6, loaded.getSegments().get(1).getMaxPower(), 0);
        assertEquals(49.8, Json.getDouble(Json.getObject(Json.parseObject(built.toJson()), "startPose"), "heading", 0), 0);
    }

    @Test
    public void saveAndLoadFile() throws Exception {
        File f = File.createTempFile("chain", ".path.json");
        try {
            PathChain a = PathChain.fromJson(SPEC_EXAMPLE);
            a.save(f);
            assertEquals(a.toJson(), PathChain.load(f).toJson());
        } finally {
            f.delete();
        }
    }

    @Test
    public void mirroring() {
        PathChain blue = PathChain.fromJson(SPEC_EXAMPLE);
        final int[] fired = {0};
        blue.on("shoot", new Runnable() {
            @Override
            public void run() {
                fired[0]++;
            }
        });
        PathChain red = blue.mirrored();
        assertEquals("red", red.getAlliance());
        assertEquals(-53.66, red.getStartPose().x, 0);
        assertEquals(51.5, red.getStartPose().y, 0);
        assertEquals(-49.8, red.getStartPose().getHeadingDegrees(), 1e-9);
        Segment path = red.getSegments().get(0);
        assertEquals(-41.27, path.getPoints()[1].x, 0);
        assertEquals(38.87, path.getPoints()[1].y, 0);
        assertEquals(-90, red.getSegments().get(4).getHeading(), 0);
        assertEquals(-58, red.getSegments().get(5).getTarget().x, 0);
        assertEquals(58, red.getSegments().get(5).getTarget().y, 0);
        // The original is untouched and mirroring twice is the identity.
        assertEquals(-38.87, blue.getSegments().get(0).getPoints()[1].y, 0);
        assertEquals(blue.toJson(), red.mirrored().toJson());
        // Bindings carry over.
        assertTrue(red.eventBinding("shoot") != null);
        // No "-0" in mirrored files.
        PathChain flat = new PathBuilder().startPose(0, 0, 0).follow(new Point(0, 0), new Point(10, 0)).build().mirrored();
        assertFalse(flat.toJson().contains("-0"));
    }

    @Test
    public void rejectsBadFiles() {
        try {
            PathChain.fromJson("{\"format\":\"blucru-robot\",\"segments\":[]}");
            fail();
        } catch (JsonException expected) {
        }
        try {
            PathChain.fromJson("{\"segments\":[{\"type\":\"path\",\"points\":[[0,0]]}]}");
            fail();
        } catch (JsonException expected) {
        }
        try {
            PathChain.fromJson("{\"segments\": [");
            fail();
        } catch (JsonException expected) {
        }
        try {
            new PathBuilder().follow(new Point(0, 0));
            fail();
        } catch (IllegalArgumentException expected) {
        }
        try {
            new PathBuilder().waitMs(5).maxPower(0.5);
            fail();
        } catch (IllegalStateException expected) {
        }
    }

    @Test
    public void jsonParserBasics() {
        Map<String, Object> m = Json.parseObject("{\"a\": [1, -2.5e1, true, null, \"x\\n\\u0041\\\"\"], \"b\": {}}");
        List<Object> a = Json.getArray(m, "a");
        assertEquals(1.0, a.get(0));
        assertEquals(-25.0, a.get(1));
        assertEquals(Boolean.TRUE, a.get(2));
        assertNull(a.get(3));
        assertEquals("x\nA\"", a.get(4));
        assertEquals(m, Json.parse(Json.write(m)));
        assertEquals(m, Json.parse(Json.writeCompact(m)));
        assertEquals("15", Json.number(15.0));
        assertEquals("0.038", Json.number(0.038));
    }

    @Test
    public void followerConfigJson() throws Exception {
        FollowerConfig d = FollowerConfig.defaults();
        assertEquals(15.0, d.lookahead, 0);
        assertEquals(0.038, d.pLinear, 0);
        assertEquals(0.0082, d.dLinear, 0);
        assertEquals(0.1, d.dHeading, 0);
        assertEquals(130.0, d.reverseEnterDeg, 0);
        assertTrue(d.headingSpeedScaling);
        assertEquals(19, d.toMap().size());

        FollowerConfig c = FollowerConfig.defaults().setLookahead(12).setPLinear(0.05).setHeadingSpeedScaling(false);
        String json = c.toJson();
        assertEquals("blucru-follower-config", Json.getString(Json.parseObject(json), "format", null));
        FollowerConfig back = FollowerConfig.fromJson(json);
        assertEquals(c.toMap(), back.toMap());
        assertEquals(json, back.toJson());
        // Partial files keep defaults for missing keys; unknown keys are ignored.
        FollowerConfig partial = FollowerConfig.fromJson("{\"kCTE\": 0.03, \"somethingNew\": 1}");
        assertEquals(0.03, partial.kCTE, 0);
        assertEquals(15.0, partial.lookahead, 0);

        File f = File.createTempFile("follower", ".json");
        try {
            c.save(f);
            assertEquals(c.toMap(), FollowerConfig.load(f).toMap());
        } finally {
            f.delete();
        }
    }

    @Test
    public void robotProfileJson() {
        RobotProfile p = RobotProfile.fromJson("{ \"format\": \"blucru-robot\", \"version\": 1, \"name\": \"6417 DECODE\",\n"
                + "  \"trackWidth\": 14.2, \"vMax\": 61.0, \"staticPower\": 0.07, \"tau\": 0.18, \"tauCoast\": 0.5,\n"
                + "  \"voltage\": 12.0, \"length\": 17, \"width\": 16, \"weightLb\": 45,\n"
                + "  \"measured\": { \"date\": \"2026-01-01\", \"batteryVoltage\": 12.8, \"notes\": \"n\" } }");
        assertEquals("6417 DECODE", p.name);
        assertEquals(14.2, p.trackWidth, 0);
        assertEquals(0.5, p.tauCoast, 0);
        assertEquals(20, p.loopMs, 0);
        assertEquals(12.8, ((Number) p.measured.get("batteryVoltage")).doubleValue(), 0);
        RobotProfile back = RobotProfile.fromJson(p.toJson());
        assertEquals(p.toJson(), back.toJson());
        assertEquals(55.0, RobotProfile.defaults().vMax, 0);
    }

    @Test
    public void driveToContinuesFromTheLastPoint() {
        PathChain chain = new PathBuilder()
                .startPose(1, 2, 90)
                .driveTo(10, 2)
                .turnTo(0)
                .driveReverseTo(new Point(20, 5), new Point(30, 5))
                .follow(new Point(0, 0), new Point(5, 0))
                .driveForwardTo(7, 7)
                .build();
        java.util.List<Segment> segs = chain.getSegments();
        Segment a = segs.get(0), b = segs.get(2), d = segs.get(4);
        assertEquals(2, a.points.length);
        assertEquals(1, a.points[0].x, 0);
        assertEquals(2, a.points[0].y, 0);
        assertEquals(10, a.points[1].x, 0);
        assertEquals(Direction.AUTO, a.direction);
        // continues from the end of the previous path, across the turn in between
        assertEquals(3, b.points.length);
        assertEquals(10, b.points[0].x, 0);
        assertEquals(2, b.points[0].y, 0);
        assertEquals(Direction.REVERSE, b.direction);
        assertEquals(5, d.points[0].x, 0);
        assertEquals(0, d.points[0].y, 0);
        assertEquals(Direction.FORWARD, d.direction);
    }

    @Test(expected = IllegalStateException.class)
    public void driveToNeedsSomewhereToStart() {
        new PathBuilder().driveTo(10, 0);
    }
}
