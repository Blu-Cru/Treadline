package org.blucruftc.pathing.remote;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.blucruftc.pathing.PathBuilder;
import org.blucruftc.pathing.PathChain;
import org.blucruftc.pathing.Point;
import org.blucruftc.pathing.Pose;
import org.junit.Test;

import java.util.List;
import java.util.function.LongSupplier;

public class RemoteLinkTest {
    /** A clock the test moves by hand. */
    static final class Clock implements LongSupplier {
        long ms = 5000;

        @Override
        public long getAsLong() {
            return ms;
        }
    }

    @Test
    public void ageCountsFromTheLastPublish() {
        Clock clock = new Clock();
        RemoteLink link = new RemoteLink(clock);
        assertNull(link.getState());
        assertEquals(RemoteLink.NEVER, link.getAgeMs());
        assertFalse(link.isActive());

        link.publish(new RemoteState("Blu Pathing Tuning"));
        clock.ms += 12;
        assertEquals(12, link.getAgeMs());
        assertTrue(link.isActive());
        clock.ms += 988;
        assertTrue(link.isActive());
        clock.ms += 1;
        assertFalse(link.isActive());

        link.publish(new RemoteState("Blu Pathing Tuning"));
        assertEquals(0, link.getAgeMs());
        assertTrue(link.isActive());
    }

    @Test
    public void publishKeepsACopy() {
        RemoteLink link = new RemoteLink(new Clock());
        RemoteState s = new RemoteState("op").screen(RemoteState.SCREEN_MENU, "title")
                .menu(new String[]{"one", "two"}, 1).buttons("a", "Open").line("first");
        link.publish(s);
        s.line("second");
        s.buttons.put("b", "Back");
        s.menu.add("three");
        s.title = "changed";

        RemoteState got = link.getState();
        assertEquals("title", got.title);
        assertEquals(1, got.lines.size());
        assertEquals(1, got.buttons.size());
        assertEquals(2, got.menu.size());
        assertEquals(1, got.selected);

        // And the reader's copy is its own too.
        got.lines.clear();
        assertEquals(1, link.getState().lines.size());
    }

    @Test
    public void tracePagesFromAnIndex() {
        RemoteLink link = new RemoteLink(new Clock());
        for (int i = 0; i < 10; i++) {
            link.trace(i * 20, new Pose(i, -i, Math.toRadians(90)), 0.5, -0.5, 3);
        }
        RemoteLink.Trace all = link.getTrace(0);
        assertEquals(10, all.next);
        assertEquals(10, all.size());
        assertEquals(0, all.t[0], 0);
        assertEquals(180, all.t[9], 0);
        assertEquals(9, all.x[9], 0);
        assertEquals(-9, all.y[9], 0);
        assertEquals(90, all.heading[9], 1e-9);
        assertEquals(0.5, all.left[0], 0);
        assertEquals(-0.5, all.right[0], 0);
        assertEquals(3, all.speed[0], 0);

        RemoteLink.Trace tail = link.getTrace(7);
        assertEquals(10, tail.next);
        assertEquals(3, tail.size());
        assertEquals(7, tail.x[0], 0);

        RemoteLink.Trace none = link.getTrace(10);
        assertEquals(10, none.next);
        assertEquals(0, none.size());
    }

    @Test
    public void traceReturnsAtMostTheNewest2000() {
        RemoteLink link = new RemoteLink(new Clock());
        for (int i = 0; i < 5300; i++) {
            link.trace(i, new Pose(i, 0, 0), 0, 0, 0);
        }
        RemoteLink.Trace t = link.getTrace(0);
        assertEquals(5300, t.next);
        assertEquals(2000, t.size());
        assertEquals(3300, t.x[0], 0);
        assertEquals(5299, t.x[1999], 0);

        t = link.getTrace(5290);
        assertEquals(10, t.size());
        assertEquals(5290, t.x[0], 0);

        // An index that has already dropped out of the buffer gets what is left.
        t = link.getTrace(100);
        assertEquals(2000, t.size());
        assertEquals(3300, t.x[0], 0);
    }

    @Test
    public void clearingTheTraceRestartsIndices() {
        RemoteLink link = new RemoteLink(new Clock());
        for (int i = 0; i < 50; i++) {
            link.trace(i, new Pose(i, 0, 0), 0, 0, 0);
        }
        assertEquals(50, link.getTrace(50).next);

        link.clearTrace();
        assertEquals(0, link.getTraceCount());
        for (int i = 0; i < 3; i++) {
            link.trace(i, new Pose(100 + i, 0, 0), 0, 0, 0);
        }
        // The client still asks from its old index; next goes down and it gets the new trace whole.
        RemoteLink.Trace t = link.getTrace(50);
        assertEquals(3, t.next);
        assertEquals(3, t.size());
        assertEquals(100, t.x[0], 0);
    }

    @Test
    public void traceTimesItselfFromTheFirstSample() {
        Clock clock = new Clock();
        RemoteLink link = new RemoteLink(clock);
        link.trace(new Pose(0, 0, 0), 0, 0, 0);
        clock.ms += 20;
        link.trace(new Pose(0, 0, 0), 0, 0, 0);
        assertEquals(0, link.getTrace(0).t[0], 0);
        assertEquals(20, link.getTrace(0).t[1], 0);

        clock.ms += 500;
        link.clearTrace();
        link.trace(new Pose(0, 0, 0), 0, 0, 0);
        clock.ms += 7;
        link.trace(new Pose(0, 0, 0), 0, 0, 0);
        assertEquals(0, link.getTrace(0).t[0], 0);
        assertEquals(7, link.getTrace(0).t[1], 0);
    }

    @Test
    public void commandsComeOutInOrder() {
        RemoteLink link = new RemoteLink(new Clock());
        assertNull(link.pollCommand());
        link.offer(RemoteCommand.button("a"));
        link.offer(RemoteCommand.select(2));
        link.offer(RemoteCommand.button("down"));

        RemoteCommand c = link.pollCommand();
        assertTrue(c.isButton("a"));
        c = link.pollCommand();
        assertTrue(c.isSelect());
        assertEquals(2, c.index);
        assertTrue(link.pollCommand().isButton("down"));
        assertNull(link.pollCommand());

        link.offer(RemoteCommand.button("b"));
        link.clearCommands();
        assertNull(link.pollCommand());
    }

    @Test
    public void polylineJoinsThePathSegments() {
        PathChain chain = new PathBuilder()
                .startPose(0, 0, 0)
                .follow(new Point(0, 0), new Point(36, 0))
                .turnTo(90)
                .driveTo(36, 30)
                .waitMs(100)
                .follow(new Point(36, 30), new Point(0, 30), new Point(0, 0))
                .build();
        List<Point> p = RemoteState.polyline(chain);
        assertEquals(5, p.size());
        assertEquals(new Point(0, 0), p.get(0));
        assertEquals(new Point(36, 0), p.get(1));
        assertEquals(new Point(36, 30), p.get(2));
        assertEquals(new Point(0, 30), p.get(3));
        assertEquals(new Point(0, 0), p.get(4));

        assertEquals(5, new RemoteState().path(chain).path.size());
        assertNull(new RemoteState().path(chain).path((PathChain) null).path);
    }
}
