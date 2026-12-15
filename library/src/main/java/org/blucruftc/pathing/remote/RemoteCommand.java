package org.blucruftc.pathing.remote;

/** One command from the browser: a button press or a menu selection (spec section 8.3). */
public final class RemoteCommand {
    public static final String BUTTON = "button";
    public static final String SELECT = "select";

    /** {@link #BUTTON} or {@link #SELECT}. */
    public final String cmd;
    /** For a button: "a", "b", "x", "y", "up" or "down". Otherwise null. */
    public final String name;
    /** For a select: the menu index. Otherwise -1. */
    public final int index;

    private RemoteCommand(String cmd, String name, int index) {
        this.cmd = cmd;
        this.name = name;
        this.index = index;
    }

    public static RemoteCommand button(String name) {
        return new RemoteCommand(BUTTON, name, -1);
    }

    public static RemoteCommand select(int index) {
        return new RemoteCommand(SELECT, null, index);
    }

    public boolean isButton() {
        return BUTTON.equals(cmd);
    }

    public boolean isSelect() {
        return SELECT.equals(cmd);
    }

    /** True if this is a press of the named button. */
    public boolean isButton(String buttonName) {
        return isButton() && buttonName.equals(name);
    }

    @Override
    public String toString() {
        return isButton() ? "button " + name : "select " + index;
    }
}
