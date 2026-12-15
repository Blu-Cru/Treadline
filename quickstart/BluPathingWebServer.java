package org.firstinspires.ftc.teamcode.pathing;

import android.content.Context;
import android.content.res.AssetManager;

import com.qualcomm.robotcore.util.RobotLog;
import com.qualcomm.robotcore.util.WebHandlerManager;

import org.blucruftc.pathing.remote.RemoteApi;
import org.blucruftc.pathing.remote.RemoteLink;
import org.firstinspires.ftc.ftccommon.external.WebHandlerRegistrar;
import org.firstinspires.ftc.robotcore.internal.webserver.WebHandler;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import fi.iki.elonen.NanoHTTPD;

/**
 * Blu Pathing in the browser: adds {@code /blupathing/} to the robot's built-in web server (the one
 * on port 8080 that serves "Manage" and OnBot Java), so a laptop on the robot's Wi-Fi can open
 * {@code http://192.168.43.1:8080/blupathing/}.
 *
 * <p>Nothing calls this class from your code. The FTC SDK finds the {@link WebHandlerRegistrar}
 * method below when the Robot Controller app starts and calls it once. From then on:
 * <ul>
 *   <li>{@code /blupathing/api/...} is the JSON API (send paths, fetch robot.json, follower.json
 *       and logs, and mirror the "Blu Pathing Tuning" OpMode's screen and buttons). File transfer
 *       works whether or not an OpMode is running.</li>
 *   <li>{@code /blupathing/} serves the visualizer, if you copied the {@code visualizer/} folder
 *       to {@code TeamCode/src/main/assets/blupathing/}.</li>
 * </ul>
 */
public final class BluPathingWebServer {
    private static final String TAG = "Blu Pathing";
    /** URL prefix on the robot's web server. */
    private static final String URL_ROOT = "/blupathing";
    /** Folder inside {@code TeamCode/src/main/assets/} holding the visualizer. */
    private static final String ASSET_ROOT = "blupathing";
    /** The web server matches whole paths, so each endpoint is registered by name. */
    private static final String[] API_ENDPOINTS = {"info", "files", "file", "delete", "state", "command"};
    /** Larger uploads than this are refused (a path file is a few kilobytes). */
    private static final int MAX_BODY_BYTES = 4 * 1024 * 1024;

    private static final Map<String, String> CONTENT_TYPES = new HashMap<String, String>();

    static {
        CONTENT_TYPES.put("html", "text/html; charset=utf-8");
        CONTENT_TYPES.put("js", "text/javascript; charset=utf-8");    // must be a JavaScript type or ES modules will not load
        CONTENT_TYPES.put("mjs", "text/javascript; charset=utf-8");
        CONTENT_TYPES.put("css", "text/css; charset=utf-8");
        CONTENT_TYPES.put("svg", "image/svg+xml");
        CONTENT_TYPES.put("json", "application/json; charset=utf-8");
        CONTENT_TYPES.put("png", "image/png");
        CONTENT_TYPES.put("jpg", "image/jpeg");
        CONTENT_TYPES.put("jpeg", "image/jpeg");
        CONTENT_TYPES.put("gif", "image/gif");
        CONTENT_TYPES.put("webp", "image/webp");
        CONTENT_TYPES.put("ico", "image/x-icon");
        CONTENT_TYPES.put("csv", "text/csv; charset=utf-8");
        CONTENT_TYPES.put("txt", "text/plain; charset=utf-8");
        CONTENT_TYPES.put("md", "text/plain; charset=utf-8");
        CONTENT_TYPES.put("map", "application/json; charset=utf-8");
        CONTENT_TYPES.put("woff2", "font/woff2");
    }

    private BluPathingWebServer() {
    }

    /** Called by the FTC SDK when the Robot Controller app has created its web server. */
    @WebHandlerRegistrar
    public static void attachWebServer(Context context, WebHandlerManager manager) {
        if (manager == null) {
            return;
        }
        // The API.
        WebHandler api = apiHandler(new RemoteApi(RemoteLink.get(), Constants.DIR));
        for (String endpoint : API_ENDPOINTS) {
            manager.register(RemoteApi.BASE_PATH + endpoint, api);
        }

        // The visualizer: one handler per file found under assets/blupathing/.
        AssetManager assets = context.getAssets();
        int files = registerAssets(manager, assets, ASSET_ROOT);
        WebHandler index = assetExists(assets, ASSET_ROOT + "/index.html")
                ? assetHandler(assets, ASSET_ROOT + "/index.html")
                : missingVisualizerPage();
        manager.register(URL_ROOT + "/", index);
        manager.register(URL_ROOT + "/index.html", index);
        // Without the trailing slash the page's relative links would break, so send it there.
        manager.register(URL_ROOT, new WebHandler() {
            @Override
            public NanoHTTPD.Response getResponse(NanoHTTPD.IHTTPSession session) {
                NanoHTTPD.Response r = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.REDIRECT_SEE_OTHER,
                        NanoHTTPD.MIME_PLAINTEXT, "");
                r.addHeader("Location", URL_ROOT + "/");
                return r;
            }
        });
        RobotLog.ii(TAG, "Blu Pathing web handlers registered at %s/ (%d visualizer files)", URL_ROOT, files);
    }

    // ---------------------------------------------------------------- the API

    private static WebHandler apiHandler(final RemoteApi api) {
        return new WebHandler() {
            @Override
            public NanoHTTPD.Response getResponse(NanoHTTPD.IHTTPSession session) throws IOException {
                String uri = session.getUri();
                String path = uri.startsWith(RemoteApi.BASE_PATH) ? uri.substring(RemoteApi.BASE_PATH.length()) : uri;

                // Query parameters, already URL-decoded by the server.
                Map<String, String> query = new HashMap<String, String>();
                for (Map.Entry<String, List<String>> e : session.getParameters().entrySet()) {
                    if (e.getValue() != null && !e.getValue().isEmpty()) {
                        query.put(e.getKey(), e.getValue().get(0));
                    }
                }

                RemoteApi.Response r;
                String body = "";
                boolean tooLarge = false;
                if (session.getMethod() == NanoHTTPD.Method.POST) {
                    long length = contentLength(session);
                    if (length > MAX_BODY_BYTES) {
                        tooLarge = true;
                    } else {
                        body = readBody(session, (int) length);
                    }
                }
                if (tooLarge) {
                    r = RemoteApi.error(413, "That file is too large to send to the robot.");
                } else {
                    r = api.handle(session.getMethod().name(), path, query, body);
                }

                byte[] bytes = r.body.getBytes("UTF-8");
                NanoHTTPD.Response.IStatus status = NanoHTTPD.Response.Status.lookup(r.status);
                if (status == null) {
                    status = NanoHTTPD.Response.Status.INTERNAL_ERROR;
                }
                NanoHTTPD.Response out = NanoHTTPD.newFixedLengthResponse(status, r.contentType,
                        new ByteArrayInputStream(bytes), bytes.length);
                // Includes Access-Control-Allow-Origin: * (RemoteApi.CORS_HEADER), which every reply must carry.
                for (Map.Entry<String, String> h : r.headers.entrySet()) {
                    out.addHeader(h.getKey(), h.getValue());
                }
                return out;
            }
        };
    }

    private static long contentLength(NanoHTTPD.IHTTPSession session) {
        String header = session.getHeaders().get("content-length");
        if (header == null) {
            return 0;
        }
        try {
            return Math.max(0, Long.parseLong(header.trim()));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /**
     * The request body as sent, whatever its content type. (The server's own parseBody would
     * decode a text/plain body as ASCII and trim it.)
     */
    private static String readBody(NanoHTTPD.IHTTPSession session, int length) throws IOException {
        byte[] buf = new byte[length];
        InputStream in = session.getInputStream();
        int read = 0;
        while (read < length) {
            int n = in.read(buf, read, length - read);
            if (n < 0) {
                break;
            }
            read += n;
        }
        return new String(buf, 0, read, "UTF-8");
    }

    // ---------------------------------------------------------------- the visualizer's files

    /** Registers every file under an assets folder at /<path>; returns how many it found. */
    private static int registerAssets(WebHandlerManager manager, AssetManager assets, String path) {
        String[] children;
        try {
            children = assets.list(path);
        } catch (IOException e) {
            RobotLog.ww(TAG, e, "could not list assets/%s", path);
            return 0;
        }
        if (children == null || children.length == 0) {
            // A file (or nothing at all: the assets folder is missing).
            if (path.equals(ASSET_ROOT) || !assetExists(assets, path)) {
                return 0;
            }
            manager.register("/" + path, assetHandler(assets, path));
            return 1;
        }
        int count = 0;
        for (String child : children) {
            count += registerAssets(manager, assets, path + "/" + child);
        }
        return count;
    }

    private static boolean assetExists(AssetManager assets, String file) {
        try {
            assets.open(file).close();
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private static String contentType(String file) {
        int dot = file.lastIndexOf('.');
        String type = dot < 0 ? null : CONTENT_TYPES.get(file.substring(dot + 1).toLowerCase(Locale.US));
        return type == null ? "application/octet-stream" : type;
    }

    private static WebHandler assetHandler(final AssetManager assets, final String file) {
        return new WebHandler() {
            @Override
            public NanoHTTPD.Response getResponse(NanoHTTPD.IHTTPSession session) throws IOException {
                NanoHTTPD.Method method = session.getMethod();
                if (method != NanoHTTPD.Method.GET && method != NanoHTTPD.Method.HEAD) {
                    return NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.METHOD_NOT_ALLOWED,
                            NanoHTTPD.MIME_PLAINTEXT, "Use GET.");
                }
                NanoHTTPD.Response r = NanoHTTPD.newChunkedResponse(NanoHTTPD.Response.Status.OK,
                        contentType(file), assets.open(file));
                // Checked with the robot each time, so a newly installed app never shows old files.
                r.addHeader("Cache-Control", "no-cache");
                return r;
            }
        };
    }

    private static WebHandler missingVisualizerPage() {
        return new WebHandler() {
            @Override
            public NanoHTTPD.Response getResponse(NanoHTTPD.IHTTPSession session) {
                return NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.OK, "text/plain; charset=utf-8",
                        "Blu Pathing is running on this robot, but the visualizer's files are not in the app.\n\n"
                                + "Copy the visualizer/ folder from the Blu Pathing repository to\n"
                                + "TeamCode/src/main/assets/blupathing/ (so that index.html is at\n"
                                + "TeamCode/src/main/assets/blupathing/index.html), then build and install the app again.\n\n"
                                + "Until then you can open the visualizer on your laptop and connect it to this robot's\n"
                                + "address: sending paths and the tuning screen work without the files on the robot.\n");
            }
        };
    }
}
