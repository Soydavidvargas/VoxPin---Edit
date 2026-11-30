package co.votality.mobile;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Vault {
    private static final String ALIAS = "votality.local.v1";
    private static Vault instance;
    private final AtomicFile file;

    static synchronized Vault get(Context context) {
        if (instance == null) instance = new Vault(context);
        return instance;
    }

    private Vault(Context context) {
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), "campana-local.segura"));
    }

    private SecretKey key() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    synchronized JSONObject read() throws Exception {
        byte[] encrypted;
        try { encrypted = file.readFully(); }
        catch (FileNotFoundException missing) { return new JSONObject(); }
        if (encrypted.length < 29 || encrypted[0] != 1) throw new IOException("Archivo local inválido.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, encrypted, 1, 12));
        return new JSONObject(new String(cipher.doFinal(encrypted, 13, encrypted.length - 13), StandardCharsets.UTF_8));
    }

    synchronized void write(JSONObject state) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        if (iv.length != 12) throw new IOException("No se pudo proteger el archivo.");
        byte[] encrypted = cipher.doFinal(state.toString().getBytes(StandardCharsets.UTF_8));
        FileOutputStream output = file.startWrite();
        try {
            output.write(1);
            output.write(iv);
            output.write(encrypted);
            file.finishWrite(output);
        } catch (IOException error) {
            file.failWrite(output);
            throw error;
        } finally { Arrays.fill(encrypted, (byte) 0); }
    }

    synchronized void change(Mutation mutation) throws Exception {
        JSONObject state = read();
        mutation.apply(state);
        write(state);
    }

    interface Mutation { void apply(JSONObject state) throws Exception; }

    static JSONArray pending(JSONObject state) {
        JSONArray rows = state.optJSONArray("pending");
        return rows == null ? new JSONArray() : rows;
    }
}
