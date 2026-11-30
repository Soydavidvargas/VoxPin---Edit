package co.votality.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

final class Api {
    static final class Failure extends IOException {
        final int status;
        Failure(int status, String message) { super(message); this.status = status; }
    }

    static String origin(String value) throws Exception {
        URI uri = new URI(value.trim());
        String host = uri.getHost();
        boolean local = BuildConfig.DEBUG && ("localhost".equals(host) || "127.0.0.1".equals(host) || "10.0.2.2".equals(host));
        if (host == null || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                || (!uri.getPath().isEmpty() && !uri.getPath().equals("/"))
                || (!"https".equals(uri.getScheme()) && !(local && "http".equals(uri.getScheme())))) {
            throw new IllegalArgumentException("Escribe el origen HTTPS de Votality.");
        }
        return uri.getScheme() + "://" + uri.getRawAuthority();
    }

    static JSONObject call(String server, String token, String path, JSONObject body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(origin(server) + path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(12000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("X-Client-Platform", "android");
            if (!token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                byte[] json = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(json.length);
                try (OutputStream stream = connection.getOutputStream()) { stream.write(json); }
            }
            int status = connection.getResponseCode();
            boolean success = status >= 200 && status < 300;
            InputStream input = success ? connection.getInputStream() : connection.getErrorStream();
            JSONObject result = new JSONObject();
            if (input != null) try (InputStream stream = input; ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int n; (n = stream.read(buffer)) != -1;) {
                    if (bytes.size() + n > 4_000_000) throw new IOException("La respuesta es demasiado grande.");
                    bytes.write(buffer, 0, n);
                }
                try { result = new JSONObject(bytes.toString("UTF-8")); }
                catch (org.json.JSONException error) {
                    if (success) throw new IOException("El servidor no devolvió una respuesta de Votality.");
                }
            }
            if (!success) throw new Failure(status, result.optString("error",
                    result.optString("mensaje", result.optString("detail", "No se pudo completar la solicitud."))));
            return result;
        } finally { connection.disconnect(); }
    }
}
