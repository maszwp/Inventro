package app.inventro.demo;

import android.content.res.AssetManager;
import android.net.Uri;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

/** Provides only APK assets, including workers and WebAssembly, on the device's loopback interface. */
final class DeviceFiles implements Closeable {
    private static final int PORT = 47891;
    static final String HOME = "http://127.0.0.1:" + PORT + "/#shop";
    private final AssetManager assets;
    private final ServerSocket server;
    private final ExecutorService clients = new ThreadPoolExecutor(4, 8, 15, TimeUnit.SECONDS,
            new ArrayBlockingQueue<Runnable>(24));

    DeviceFiles(AssetManager assets) throws IOException {
        this.assets = assets;
        server = new ServerSocket();
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT));
        new Thread(this::accept, "Inventro assets").start();
    }

    static boolean isDeviceAddress(Uri uri) {
        return "http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost())
                && uri.getPort() == PORT && uri.getUserInfo() == null;
    }

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                try { clients.execute(() -> serve(socket)); }
                catch (RejectedExecutionException full) { socket.close(); }
            } catch (IOException error) { if (server.isClosed()) return; }
        }
    }

    private static String header(InputStream stream) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int last = 0;
        while (head.size() < 16384) {
            int current = stream.read();
            if (current == -1) break;
            head.write(current);
            last = (last << 8) | current;
            if (last == 0x0d0a0d0a) return head.toString("US-ASCII");
        }
        return "";
    }

    private void serve(Socket connection) {
        try (Socket socket = connection) {
            socket.setSoTimeout(5000);
            String[] lines = header(new BufferedInputStream(socket.getInputStream())).split("\r\n");
            String[] request = lines[0].split(" ");
            boolean host = false;
            for (String line : lines) if (line.equalsIgnoreCase("Host: 127.0.0.1:" + PORT)) host = true;
            OutputStream out = new BufferedOutputStream(socket.getOutputStream());
            String route = request.length == 3 ? request[1].split("\\?", 2)[0] : "";
            if (route.equals("/")) route = "/index.html";
            if (!host || request.length != 3 || (!request[0].equals("GET") && !request[0].equals("HEAD")) ||
                    !route.matches("/[A-Za-z0-9_./-]+") || route.contains("..")) {
                missing(out); return;
            }
            InputStream asset;
            try { asset = assets.open("www"+route, AssetManager.ACCESS_STREAMING); }
            catch (IOException absent) { missing(out); return; }
            try (InputStream input = asset) {
                String type = mime(route);
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: "+type+"\r\nConnection: close\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                if (request[0].equals("GET")) {
                    byte[] buffer = new byte[32768];
                    for (int n; (n = input.read(buffer)) != -1;) out.write(buffer,0,n);
                }
                out.flush();
            }
        } catch (IOException ignored) { /* Closing a screen cancels its pending asset reads. */ }
    }

    private static void missing(OutputStream out) throws IOException {
        out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    @Override public void close() {
        try { server.close(); } catch (IOException ignored) { }
        clients.shutdownNow();
    }
}
