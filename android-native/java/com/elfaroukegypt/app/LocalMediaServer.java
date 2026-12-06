package com.elfaroukegypt.app;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Loopback-only HTTP/1.1 range-streaming server for zero-RAM playback of large videos,
 * audio notes, images, and documents from independent external storage (File or SAF Uri).
 */
public class LocalMediaServer {
    public interface ResolverCallback {
        ResolvedTarget resolve(String relPath);
    }

    public static class ResolvedTarget {
        public File file;
        public Uri safUri;
        public ContentResolver contentResolver;
        public long size = -1;
        public String mimeType;
    }

    private final ResolverCallback resolver;
    private final String token;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running = false;
    private int port = 0;

    public LocalMediaServer(ResolverCallback resolver) {
        this.resolver = resolver;
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder();
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b));
        this.token = sb.toString();
    }

    public synchronized void start() throws IOException {
        if (running && serverSocket != null && !serverSocket.isClosed()) return;
        serverSocket = new ServerSocket(0, 128, InetAddress.getByName("127.0.0.1"));
        port = serverSocket.getLocalPort();
        running = true;
        acceptThread = new Thread(() -> {
            while (running && serverSocket != null && !serverSocket.isClosed()) {
                try {
                    Socket client = serverSocket.accept();
                    executor.execute(() -> handleClient(client));
                } catch (IOException ignored) {
                    if (!running) break;
                }
            }
        }, "ElfaroukMediaAccept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public synchronized void stop() {
        running = false;
        if (serverSocket != null) {
            try { serverSocket.close(); } catch (IOException ex) { android.util.Log.d("ElfaroukServer", "ServerSocket close error", ex); }
            serverSocket = null;
        }
    }

    public String getBaseUrl() {
        return port > 0 ? "http://127.0.0.1:" + port : "";
    }

    public String buildUrl(String relPath) {
        if (port <= 0 || relPath == null || relPath.isEmpty()) return "";
        try {
            return "http://127.0.0.1:" + port + "/media?token=" + token + "&rel=" +
                URLEncoder.encode(relPath, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(30000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase(Locale.US);
            String fullTarget = parts[1];

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                int idx = line.indexOf(':');
                if (idx > 0) {
                    headers.put(line.substring(0, idx).trim().toLowerCase(Locale.US), line.substring(idx + 1).trim());
                }
            }

            OutputStream rawOut = new BufferedOutputStream(s.getOutputStream(), 65536);

            if ("OPTIONS".equals(method)) {
                sendSimple(rawOut, "204 No Content", "text/plain", 0, null);
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendSimple(rawOut, "405 Method Not Allowed", "text/plain", 0, null);
                return;
            }

            Map<String, String> query = parseQuery(fullTarget);
            String reqToken = query.get("token");
            String relPath = query.get("rel");
            if (!token.equals(reqToken) || !isSafeRelPath(relPath)) {
                sendSimple(rawOut, "403 Forbidden", "text/plain", 0, null);
                return;
            }

            ResolvedTarget target = resolver.resolve(relPath);
            if (target == null) {
                sendSimple(rawOut, "404 Not Found", "text/plain", 0, null);
                return;
            }

            long totalSize = resolveSize(target);
            if (totalSize < 0) {
                sendSimple(rawOut, "404 Not Found", "text/plain", 0, null);
                return;
            }

            String mime = (target.mimeType != null && !target.mimeType.isEmpty())
                ? target.mimeType
                : guessMimeType(relPath);

            String rangeHeader = headers.get("range");
            long start = 0;
            long end = totalSize > 0 ? totalSize - 1 : 0;
            boolean isPartial = false;

            if (rangeHeader != null && rangeHeader.toLowerCase(Locale.US).startsWith("bytes=") && totalSize > 0) {
                String spec = rangeHeader.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sPart = spec.substring(0, dash).trim();
                    String ePart = spec.substring(dash + 1).trim();
                    try {
                        if (sPart.isEmpty()) {
                            long suffix = Long.parseLong(ePart);
                            start = Math.max(0, totalSize - suffix);
                            end = totalSize - 1;
                        } else {
                            start = Long.parseLong(sPart);
                            end = ePart.isEmpty() ? (totalSize - 1) : Math.min(totalSize - 1, Long.parseLong(ePart));
                        }
                        if (start > end || start >= totalSize || start < 0) {
                            String hdr = "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                                "Content-Range: bytes */" + totalSize + "\r\n" +
                                "Access-Control-Allow-Origin: *\r\n" +
                                "Connection: close\r\n\r\n";
                            rawOut.write(hdr.getBytes(StandardCharsets.UTF_8));
                            rawOut.flush();
                            return;
                        }
                        isPartial = true;
                    } catch (NumberFormatException nfe) { android.util.Log.d("ElfaroukServer", "Invalid byte range header", nfe); }
                }
            }

            long contentLen = totalSize == 0 ? 0 : (end - start + 1);
            StringBuilder resp = new StringBuilder();
            resp.append("HTTP/1.1 ").append(isPartial ? "206 Partial Content" : "200 OK").append("\r\n");
            resp.append("Content-Type: ").append(mime).append("\r\n");
            resp.append("Accept-Ranges: bytes\r\n");
            resp.append("Content-Length: ").append(contentLen).append("\r\n");
            if (isPartial) {
                resp.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(totalSize).append("\r\n");
            }
            resp.append("Access-Control-Allow-Origin: *\r\n");
            resp.append("Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n");
            resp.append("Cache-Control: ").append(relPath.startsWith("media/thumbs/") ? "private, max-age=3600" : "no-cache").append("\r\n");
            resp.append("Connection: close\r\n\r\n");

            rawOut.write(resp.toString().getBytes(StandardCharsets.UTF_8));
            if ("HEAD".equals(method) || contentLen == 0) {
                rawOut.flush();
                return;
            }

            streamRange(target, start, contentLen, rawOut);
            rawOut.flush();
        } catch (IOException ignored) {
            // Broken pipe / client seek abort is normal for video scrubbing
        }
    }

    private long resolveSize(ResolvedTarget target) {
        if (target.size >= 0) return target.size;
        if (target.file != null && target.file.exists() && target.file.isFile()) {
            return target.file.length();
        }
        if (target.safUri != null && target.contentResolver != null) {
            try (AssetFileDescriptor afd = target.contentResolver.openAssetFileDescriptor(target.safUri, "r")) {
                if (afd != null && afd.getLength() >= 0) return afd.getLength();
            } catch (Exception ex) { android.util.Log.d("ElfaroukServer", "AFD length query failed", ex); }
            try (ParcelFileDescriptor pfd = target.contentResolver.openFileDescriptor(target.safUri, "r")) {
                if (pfd != null && pfd.getStatSize() >= 0) return pfd.getStatSize();
            } catch (Exception ex) { android.util.Log.d("ElfaroukServer", "PFD statSize query failed", ex); }
        }
        return -1;
    }

    private void streamRange(ResolvedTarget target, long start, long length, OutputStream out) throws IOException {
        byte[] buf = new byte[65536];
        long remaining = length;

        if (target.file != null) {
            try (RandomAccessFile raf = new RandomAccessFile(target.file, "r")) {
                raf.seek(start);
                while (remaining > 0) {
                    int toRead = (int) Math.min(buf.length, remaining);
                    int read = raf.read(buf, 0, toRead);
                    if (read <= 0) break;
                    out.write(buf, 0, read);
                    remaining -= read;
                }
            }
            return;
        }

        if (target.safUri != null && target.contentResolver != null) {
            try (ParcelFileDescriptor pfd = target.contentResolver.openFileDescriptor(target.safUri, "r")) {
                if (pfd == null) return;
                try (FileInputStream fis = new FileInputStream(pfd.getFileDescriptor())) {
                    if (start > 0) {
                        try {
                            fis.getChannel().position(start);
                        } catch (Exception e) {
                            skipFully(fis, start);
                        }
                    }
                    while (remaining > 0) {
                        int toRead = (int) Math.min(buf.length, remaining);
                        int read = fis.read(buf, 0, toRead);
                        if (read <= 0) break;
                        out.write(buf, 0, read);
                        remaining -= read;
                    }
                }
            }
        }
    }

    private static void skipFully(InputStream is, long bytes) throws IOException {
        long left = bytes;
        byte[] discard = new byte[8192];
        while (left > 0) {
            long skipped = is.skip(left);
            if (skipped > 0) {
                left -= skipped;
            } else {
                int r = is.read(discard, 0, (int) Math.min(discard.length, left));
                if (r <= 0) break;
                left -= r;
            }
        }
    }

    private void sendSimple(OutputStream out, String status, String mime, long len, String body) throws IOException {
        byte[] bodyBytes = body != null ? body.getBytes(StandardCharsets.UTF_8) : new byte[0];
        String hdr = "HTTP/1.1 " + status + "\r\n" +
            "Content-Type: " + mime + "\r\n" +
            "Content-Length: " + bodyBytes.length + "\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Range\r\n" +
            "Connection: close\r\n\r\n";
        out.write(hdr.getBytes(StandardCharsets.UTF_8));
        if (bodyBytes.length > 0) out.write(bodyBytes);
        out.flush();
    }

    private static boolean isSafeRelPath(String rel) {
        if (rel == null || rel.isEmpty()) return false;
        if (rel.startsWith("/") || rel.startsWith("\\") || rel.contains("..")) return false;
        return true;
    }

    private static Map<String, String> parseQuery(String target) {
        Map<String, String> map = new HashMap<>();
        int q = target.indexOf('?');
        if (q < 0) return map;
        String qs = target.substring(q + 1);
        for (String pair : qs.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                try {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    map.put(k, v);
                } catch (Exception ex) { android.util.Log.d("ElfaroukServer", "Query decode skipped", ex); }
            }
        }
        return map;
    }

    public static String guessMimeType(String name) {
        if (name == null) return "application/octet-stream";
        String low = name.toLowerCase(Locale.US);
        if (low.endsWith(".mp4") || low.endsWith(".m4v")) return "video/mp4";
        if (low.endsWith(".webm")) return "video/webm";
        if (low.endsWith(".mov")) return "video/quicktime";
        if (low.endsWith(".mkv")) return "video/x-matroska";
        if (low.endsWith(".3gp")) return "video/3gpp";
        if (low.endsWith(".avi")) return "video/x-msvideo";
        if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".gif")) return "image/gif";
        if (low.endsWith(".m4a") || low.endsWith(".aac")) return "audio/mp4";
        if (low.endsWith(".ogg")) return "audio/ogg";
        if (low.endsWith(".mp3")) return "audio/mpeg";
        if (low.endsWith(".wav")) return "audio/wav";
        if (low.endsWith(".pdf")) return "application/pdf";
        if (low.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (low.endsWith(".xls")) return "application/vnd.ms-excel";
        if (low.endsWith(".csv")) return "text/csv";
        if (low.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }
}
