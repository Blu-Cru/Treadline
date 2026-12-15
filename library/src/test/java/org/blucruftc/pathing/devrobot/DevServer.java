package org.blucruftc.pathing.devrobot;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import org.blucruftc.pathing.remote.RemoteApi;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * The dev robot's web server: the JSON API at {@code /blupathing/api/} and the visualizer's files
 * at {@code /blupathing/}, on 127.0.0.1 only. Test code, so the JDK's built-in server is fine.
 */
final class DevServer {
    private static final Map<String, String> TYPES = new HashMap<String, String>();

    static {
        TYPES.put("html", "text/html; charset=utf-8");
        TYPES.put("js", "text/javascript; charset=utf-8");      // must be a JavaScript type or ES modules will not load
        TYPES.put("mjs", "text/javascript; charset=utf-8");
        TYPES.put("css", "text/css; charset=utf-8");
        TYPES.put("svg", "image/svg+xml");
        TYPES.put("json", "application/json; charset=utf-8");
        TYPES.put("png", "image/png");
        TYPES.put("jpg", "image/jpeg");
        TYPES.put("jpeg", "image/jpeg");
        TYPES.put("gif", "image/gif");
        TYPES.put("webp", "image/webp");
        TYPES.put("ico", "image/x-icon");
        TYPES.put("csv", "text/csv; charset=utf-8");
        TYPES.put("txt", "text/plain; charset=utf-8");
        TYPES.put("map", "application/json; charset=utf-8");
        TYPES.put("woff2", "font/woff2");
    }

    private static final String STATIC_PATH = "/blupathing/";
    private static final String DEV_PATH = "/blupathing/dev/";

    private final HttpServer server;
    private final RemoteApi api;
    private final File visualizer;
    private final DevRobot robot;

    DevServer(int port, RemoteApi api, File visualizer, DevRobot robot) throws IOException {
        this.api = api;
        this.visualizer = visualizer.getCanonicalFile();
        this.robot = robot;
        server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        // The longest matching prefix wins.
        server.createContext(RemoteApi.BASE_PATH, new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                api(ex);
            }
        });
        server.createContext(DEV_PATH, new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                dev(ex);
            }
        });
        server.createContext(STATIC_PATH, new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                files(ex);
            }
        });
        server.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String path = ex.getRequestURI().getPath();
                if (path.equals("/") || path.equals("/blupathing")) {
                    ex.getResponseHeaders().set("Location", STATIC_PATH);
                    send(ex, 302, "text/plain; charset=utf-8", new byte[0]);
                } else {
                    send(ex, 404, "text/plain; charset=utf-8", ("Nothing at " + path + ". The visualizer is at /blupathing/\n").getBytes("UTF-8"));
                }
            }
        });
    }

    void start() {
        server.start();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static void send(HttpExchange ex, int status, String contentType, byte[] body) throws IOException {
        try {
            Headers h = ex.getResponseHeaders();
            h.set("Content-Type", contentType);
            boolean noBody = status == 204 || status == 304 || "HEAD".equals(ex.getRequestMethod());
            if (noBody) {
                if (status != 204 && status != 304) {
                    h.set("Content-Length", String.valueOf(body.length));
                }
                ex.sendResponseHeaders(status, -1);
            } else if (body.length == 0) {
                ex.sendResponseHeaders(status, -1);
            } else {
                ex.sendResponseHeaders(status, body.length);
                OutputStream out = ex.getResponseBody();
                out.write(body);
                out.close();
            }
        } finally {
            ex.close();
        }
    }

    // ---------------------------------------------------------------- /blupathing/api/

    private void api(HttpExchange ex) throws IOException {
        URI uri = ex.getRequestURI();
        String path = uri.getPath().substring(RemoteApi.BASE_PATH.length());
        String body = new String(readAll(ex.getRequestBody()), "UTF-8");
        RemoteApi.Response r = api.handle(ex.getRequestMethod(), path, RemoteApi.parseQuery(uri.getRawQuery()), body);
        for (Map.Entry<String, String> e : r.headers.entrySet()) {
            ex.getResponseHeaders().set(e.getKey(), e.getValue());
        }
        send(ex, r.status, r.contentType, r.body.getBytes("UTF-8"));
    }

    // ---------------------------------------------------------------- /blupathing/dev/

    /** Stands in for the Driver Station: /blupathing/dev/stop and /blupathing/dev/start. */
    private void dev(HttpExchange ex) throws IOException {
        readAll(ex.getRequestBody());
        String what = ex.getRequestURI().getPath().substring(DEV_PATH.length());
        ex.getResponseHeaders().set(RemoteApi.CORS_HEADER, RemoteApi.CORS_VALUE);
        if (what.equals("stop")) {
            robot.setActive(false);
        } else if (what.equals("start")) {
            robot.setActive(true);
        } else if (!what.isEmpty()) {
            send(ex, 404, RemoteApi.JSON_TYPE, "{\"error\":\"Use /blupathing/dev/stop or /blupathing/dev/start.\"}".getBytes("UTF-8"));
            return;
        }
        send(ex, 200, RemoteApi.JSON_TYPE, ("{\"ok\":true,\"opModeRunning\":" + robot.isActive() + "}").getBytes("UTF-8"));
    }

    // ---------------------------------------------------------------- /blupathing/ (the visualizer)

    private void files(HttpExchange ex) throws IOException {
        readAll(ex.getRequestBody());
        String method = ex.getRequestMethod();
        if (!method.equals("GET") && !method.equals("HEAD")) {
            send(ex, 405, "text/plain; charset=utf-8", "Use GET.\n".getBytes("UTF-8"));
            return;
        }
        String rel = ex.getRequestURI().getPath().substring(STATIC_PATH.length());
        File f = new File(visualizer, rel.replace('/', File.separatorChar)).getCanonicalFile();
        boolean inside = f.equals(visualizer) || f.getPath().startsWith(visualizer.getPath() + File.separator);
        if (inside && f.isDirectory()) {
            if (!rel.isEmpty() && !rel.endsWith("/")) {
                // Relative links inside the page need the trailing slash.
                ex.getResponseHeaders().set("Location", STATIC_PATH + rel + "/");
                send(ex, 302, "text/plain; charset=utf-8", new byte[0]);
                return;
            }
            f = new File(f, "index.html");
        }
        if (!inside || !f.isFile()) {
            String message = "Not found: " + ex.getRequestURI().getPath() + "\n";
            if (!new File(visualizer, "index.html").isFile()) {
                message += "The visualizer was expected in " + visualizer + "\n";
            }
            send(ex, 404, "text/plain; charset=utf-8", message.getBytes("UTF-8"));
            return;
        }
        String name = f.getName();
        int dot = name.lastIndexOf('.');
        String type = dot < 0 ? null : TYPES.get(name.substring(dot + 1).toLowerCase(java.util.Locale.US));
        // Never cached, so an edit to the visualizer shows up on the next reload.
        ex.getResponseHeaders().set("Cache-Control", "no-cache");
        InputStream in = new FileInputStream(f);
        byte[] bytes;
        try {
            bytes = readAll(in);
        } finally {
            in.close();
        }
        send(ex, 200, type == null ? "application/octet-stream" : type, bytes);
    }
}
