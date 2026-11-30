package co.votality.mobile;

import android.util.Base64;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import org.json.*;

final class LocalCampaign {
    private static final SecureRandom RANDOM = new SecureRandom();
    static final String CONSENT = "Autorizo que el responsable de esta encuesta almacene mis respuestas y la ubicación que decida compartir para los fines que me explicó. Puedo solicitar información sobre el uso de mis datos al responsable.";

    static JSONArray list(JSONObject object, String key) {
        JSONArray entries = object.optJSONArray(key);
        return entries != null ? entries : new JSONArray();
    }

    static String normalize(String name) {
        return name.trim().toLowerCase(Locale.ROOT);
    }

    static JSONObject account(String name, String password, boolean admin) throws Exception {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        return new JSONObject().put("id", UUID.randomUUID().toString()).put("name", name)
                .put("admin", admin).put("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
                .put("hash", Base64.encodeToString(derive(password, salt), Base64.NO_WRAP));
    }

    private static byte[] derive(String password, byte[] salt) throws Exception {
        char[] chars = password.toCharArray();
        PBEKeySpec spec = new PBEKeySpec(chars, salt, 210000, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        finally { spec.clearPassword(); Arrays.fill(chars, '\0'); }
    }

    static boolean matches(JSONObject account, String password) throws Exception {
        byte[] salt = Base64.decode(account.getString("salt"), Base64.NO_WRAP);
        return MessageDigest.isEqual(Base64.decode(account.getString("hash"), Base64.NO_WRAP), derive(password, salt));
    }

    static String invite() {
        byte[] code = new byte[8];
        RANDOM.nextBytes(code);
        StringBuilder text = new StringBuilder();
        for (byte part : code) text.append(String.format(Locale.ROOT, "%02X", part & 0xff));
        return text.toString();
    }

    static JSONObject template() throws JSONException {
        return new JSONObject().put("id", UUID.randomUUID().toString())
                .put("nombre", "Encuesta general").put("clausula_habeas_data", CONSENT)
                .put("campos", new JSONArray().put(question("nombre", "Nombre completo", true))
                        .put(question("cedula", "Documento", false))
                        .put(question("direccion", "Dirección o barrio", false)));
    }

    static JSONObject question(String key, String name, boolean required) throws JSONException {
        return new JSONObject().put("id", key).put("label", name).put("tipo", "text").put("obligatorio", required);
    }
}
