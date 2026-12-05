package com.altayliparfume.erp;

import android.net.http.SslError;
import android.os.Bundle;
import android.webkit.SslErrorHandler;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AltayliNetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        AltayliNetPlugin.loadPins(this);

        // Mağaza ağındaki ana bilgisayarın kendinden imzalı sertifikası: yalnız onaylı parmak iziyle eşleşirse kabul edilir.
        // Eşleşmeyen her sertifika hatası reddedilir (WebView'in varsayılan davranışı).
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                if (AltayliNetPlugin.isPinned(error.getCertificate())) {
                    handler.proceed();
                } else {
                    handler.cancel();
                }
            }
        });
    }
}
