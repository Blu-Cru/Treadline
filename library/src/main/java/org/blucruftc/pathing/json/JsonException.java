package org.blucruftc.pathing.json;

/** Thrown when JSON text or a path/config file is malformed. */
public class JsonException extends RuntimeException {
    public JsonException(String message) {
        super(message);
    }
}
