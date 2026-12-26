package io.github.hfael.motorsfight;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;
import java.util.Map;

/** Montre le jeu, rangé dans l'application, en plein écran. */
public class GameActivity extends Activity {
    /** Adresse du jeu en ligne. L'application y répond avec ses propres fichiers : les liens de duo restent ainsi valables pour tous. */
    private static final String HOST = "hfael.github.io";
    private static final String FOLDER = "/motors-fight/";

    private static final Map<String, String> TYPES = Map.of(
            "html", "text/html", "js", "text/javascript", "css", "text/css", "jpg", "image/jpeg",
            "png", "image/png", "txt", "text/plain", "webmanifest", "application/manifest+json");

    private WebView web;
    private TextToSpeech speech;
    private volatile boolean speaks = false;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        WebView.setWebContentsDebuggingEnabled(getPackageName().endsWith(".essai"));

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.night));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        web.setWebViewClient(new GameFiles());
        web.addJavascriptInterface(new Bridge(), "MotorsApp");
        setContentView(web);
        web.loadUrl("https://" + HOST + FOLDER);

        speech = new TextToSpeech(this, status -> {
            if (status != TextToSpeech.SUCCESS) return;
            speaks = speech.setLanguage(Locale.FRANCE) >= TextToSpeech.LANG_AVAILABLE;
        });
        speech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String id) {
                tellVoice(id, true);
            }

            @Override
            public void onDone(String id) {
                tellVoice(id, false);
            }

            @Override
            public void onError(String id) {
                tellVoice(id, false);
            }
        });

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
    }

    /** Le jeu sait quoi fermer. Il répond faux au menu principal : l'application passe alors en arrière-plan. */
    private void goBack() {
        // Depuis la page de confidentialité, on revient au jeu.
        if (web.canGoBack()) {
            web.goBack();
            return;
        }
        web.evaluateJavascript("window.motorsBack ? window.motorsBack() : false", answer -> {
            if (!"true".equals(answer)) moveTaskToBack(true);
        });
    }

    @Override
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    private void tellVoice(String id, boolean talking) {
        runOnUiThread(() -> web.evaluateJavascript("window.motorsVoice && window.motorsVoice(" + id + "," + talking + ")", null));
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) hideBars();
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    protected void onPause() {
        speech.stop();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        speech.shutdown();
        web.destroy();
        super.onDestroy();
    }

    /** Sert le jeu depuis l'application, sans connexion. */
    private class GameFiles extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (!HOST.equals(uri.getHost()) || path == null || !path.startsWith(FOLDER)) return null;
            String name = path.equals(FOLDER) ? "index.html" : path.substring(FOLDER.length());
            String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1));
            boolean text = type != null && (type.startsWith("text/") || type.startsWith("application/"));
            try {
                return new WebResourceResponse(type, text ? "utf-8" : null, getAssets().open("www/" + name));
            } catch (IOException missing) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
            }
        }

        /** Rien d'autre que le jeu ne s'ouvre ici. Les liens vont dans le navigateur. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (HOST.equals(uri.getHost()) && uri.getPath() != null && uri.getPath().startsWith(FOLDER)) return false;
            if ("https".equals(uri.getScheme())) startActivity(new Intent(Intent.ACTION_VIEW, uri));
            return true;
        }
    }

    /** Ce que le jeu demande au téléphone : la voix du commentateur et l'envoi du lien de duo. */
    private class Bridge {
        @JavascriptInterface
        public boolean say(int id, String text, float rate, float pitch) {
            if (!speaks) return false;
            speech.setSpeechRate(rate);
            speech.setPitch(pitch);
            return speech.speak(text, TextToSpeech.QUEUE_FLUSH, null, String.valueOf(id)) == TextToSpeech.SUCCESS;
        }

        @JavascriptInterface
        public void hush() {
            speech.stop();
        }

        @JavascriptInterface
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(send, null));
        }
    }
}
