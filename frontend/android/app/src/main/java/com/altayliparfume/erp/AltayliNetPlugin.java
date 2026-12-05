package com.altayliparfume.erp;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.http.SslCertificate;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Mağaza ağındaki ana bilgisayarın kendinden imzalı https sertifikası, yalnız kullanıcının onayladığı (QR kodla gelen ya da
 * ekranda karşılaştırılan) SHA-256 parmak iziyle eşleşirse kabul edilir. Diğer bütün sertifikalar Android'in normal
 * doğrulamasından geçer (Cloudflare adresi gibi).
 */
@CapacitorPlugin(name = "AltayliNet")
public class AltayliNetPlugin extends Plugin {
    private static final String PREFS = "altayli_net";
    private static final String KEY_PINS = "pins";
    private static final Set<String> PINS = ConcurrentHashMap.newKeySet();

    @Override
    public void load() {
        loadPins(getContext());
    }

    static void loadPins(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        PINS.clear();
        PINS.addAll(prefs.getStringSet(KEY_PINS, new HashSet<>()));
    }

    @PluginMethod
    public void setPins(PluginCall call) {
        JSArray array = call.getArray("pins", new JSArray());
        Set<String> next = new HashSet<>();
        try {
            for (int i = 0; i < array.length(); i++) {
                String pin = normalize(array.getString(i));
                if (pin.length() == 64) next.add(pin);
            }
        } catch (Exception e) {
            call.reject("Geçersiz parmak izi listesi.");
            return;
        }
        PINS.clear();
        PINS.addAll(next);
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(KEY_PINS, next).apply();
        call.resolve();
    }

    /**
     * Adresteki sunucunun sertifikasını okur (kullanıcı ekranda masaüstündeki parmak iziyle karşılaştırır).
     * Bu istek yalnız /health okur; hiçbir kimlik bilgisi göndermez.
     */
    @PluginMethod
    public void probe(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Adres https:// ile başlamalı.");
            return;
        }
        new Thread(() -> {
            final X509Certificate[] seen = new X509Certificate[1];
            HttpsURLConnection connection = null;
            try {
                SSLContext context = SSLContext.getInstance("TLS");
                context.init(null, new TrustManager[] { new X509TrustManager() {
                    @Override public void checkClientTrusted(X509Certificate[] chain, String authType) { }
                    @Override public void checkServerTrusted(X509Certificate[] chain, String authType) {
                        if (chain != null && chain.length > 0) seen[0] = chain[0];
                    }
                    @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                } }, null);
                connection = (HttpsURLConnection) new URL(url.replaceAll("/+$", "") + "/health").openConnection();
                connection.setSSLSocketFactory(context.getSocketFactory());
                connection.setHostnameVerifier((host, session) -> true);
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                try {
                    connection.getResponseCode();
                } catch (IOException ignored) {
                    // Sertifika el sıkışmada alındıysa yanıt hatası önemli değil.
                }
                JSObject result = new JSObject();
                if (seen[0] == null) {
                    result.put("fingerprint", null);
                    result.put("trusted", false);
                    result.put("error", "Sunucuya ulaşılamadı.");
                } else {
                    String fp = sha256(seen[0].getEncoded());
                    result.put("fingerprint", fp);
                    result.put("trusted", PINS.contains(fp));
                }
                call.resolve(result);
            } catch (Exception e) {
                JSObject result = new JSObject();
                result.put("fingerprint", null);
                result.put("trusted", false);
                result.put("error", e.getClass().getSimpleName());
                call.resolve(result);
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }

    /** WebView'in sertifika hatasında: sertifika onaylı parmak iziyle birebir aynıysa true. */
    static boolean isPinned(SslCertificate certificate) {
        if (certificate == null || PINS.isEmpty()) return false;
        try {
            X509Certificate x509 = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                x509 = certificate.getX509Certificate();
            }
            if (x509 == null) {
                Bundle state = SslCertificate.saveState(certificate);
                byte[] der = state.getByteArray("x509-certificate");
                if (der == null) return false;
                try (InputStream in = new ByteArrayInputStream(der)) {
                    x509 = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(in);
                }
            }
            return PINS.contains(sha256(x509.getEncoded()));
        } catch (Exception e) {
            return false;
        }
    }

    static String sha256(byte[] data) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) sb.append(String.format(Locale.ROOT, "%02X", b));
        return sb.toString();
    }

    private static String normalize(String value) {
        return value == null ? "" : value.replaceAll("[^0-9A-Fa-f]", "").toUpperCase(Locale.ROOT);
    }
}
