package local.fukamin.firedesk;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private WebView browser;
    private FrameLayout root;
    private LinearLayout message;
    private UrlPolicy urls;
    private String entry;
    private String kind;
    private String title;
    private boolean pairing;
    private boolean failedPage;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try (InputStream stream = getAssets().open("entry.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = stream.read(buffer)) != -1) bytes.write(buffer, 0, count);
            JSONObject config = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
            entry = config.getString("url"); kind = config.getString("kind"); title = config.getString("title");
            urls = new UrlPolicy(entry);
            if (!"weather".equals(kind) && !"kotodama".equals(kind)) throw new IllegalArgumentException();
            if ("kotodama".equals(kind) && !entry.startsWith("https://")) throw new IllegalArgumentException();
            if ("weather".equals(kind) && !"https://appassets.androidplatform.net/weather".equals(entry)) throw new IllegalArgumentException();
        } catch (Exception ignored) { finish(); return; }
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16,22,25));
        browser = new WebView(this);
        browser.setBackgroundColor(Color.rgb(16,22,25));
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUserAgentString(settings.getUserAgentString() + " FireDesk/1");
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser, false);
        browser.setWebChromeClient(new WebChromeClient());
        browser.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!"weather".equals(kind) || !urls.isInternal(request.getUrl().toString())) return null;
                String asset = "GET".equals(request.getMethod()) ? UrlPolicy.weatherAsset(request.getUrl().toString()) : null;
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "default-src 'self'; connect-src https://api.open-meteo.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-src 'none'");
                if (asset != null) {
                    String mime = asset.endsWith(".html") ? "text/html" : asset.endsWith(".css") ? "text/css" : "text/javascript";
                    try { return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, getAssets().open(asset)); }
                    catch (Exception ignored) { }
                }
                // Unknown local paths fail closed rather than falling back to the network.
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (urls.isInternal(url)) return false;
                if (request.isForMainFrame() && request.hasGesture() && UrlPolicy.isExternalWebLink(url)) {
                    try {
                        Intent external = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        external.setPackage("com.amazon.cloud9");
                        startActivity(external);
                    } catch (Exception ignored) { }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                failedPage = false;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!failedPage && !pairing) hideMessage();
                CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) { failedPage = true; showConnectionError(); }
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400) { failedPage = true; showConnectionError(); }
            }
            // Certificate errors retain WebView's default cancellation. No SSL bypass or native JS bridge.
        });
        root.addView(browser, new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        immerse();
        if (!startPairing(getIntent())) browser.loadUrl(entry);
    }

    private void immerse() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) immerse();
    }

    @Override protected void onResume() {
        super.onResume();
        if (browser != null) browser.onResume();
        immerse();
    }

    @Override protected void onPause() {
        if (browser != null) { browser.onPause(); CookieManager.getInstance().flush(); }
        super.onPause();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        startPairing(intent);
        immerse();
    }

    @Override public void onBackPressed() {
        if (browser != null && browser.canGoBack() && !failedPage) browser.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (browser != null) { root.removeView(browser); browser.destroy(); browser = null; }
        super.onDestroy();
    }

    private void hideMessage() {
        if (message != null) { root.removeView(message); message = null; }
    }

    private void showConnectionError() {
        showMessage("接続できません", "weather".equals(kind)
            ? "もう一度開いてください。天気の更新にはインターネット接続が必要です。"
            : "PCの起動とTailscaleの接続を確認してください。", true);
    }

    private void showMessage(String heading, String detail, boolean retry) {
        hideMessage();
        message = new LinearLayout(this);
        message.setOrientation(LinearLayout.VERTICAL);
        message.setGravity(Gravity.CENTER);
        message.setPadding(40,24,40,24);
        message.setBackgroundColor(Color.rgb(16,22,25));
        for (String text : new String[]{title, heading, detail}) {
            TextView line = new TextView(this);
            line.setText(text); line.setTextColor(Color.rgb(255,241,219));
            line.setTextSize(text.equals(detail) ? 18 : 26);
            line.setGravity(Gravity.CENTER); line.setPadding(0,8,0,8);
            message.addView(line);
        }
        if (retry) {
            Button button = new Button(this); button.setText("もう一度開く");
            button.setOnClickListener(view -> { hideMessage(); browser.loadUrl(entry); });
            message.addView(button);
        }
        Button home = new Button(this); home.setText("ホームに戻る");
        home.setOnClickListener(view -> finish()); message.addView(home);
        root.addView(message, new FrameLayout.LayoutParams(-1,-1));
    }

    /** A new one-use registration, with no access to Silk's cookies or private storage. */
    private boolean startPairing(Intent intent) {
        String code = intent.getStringExtra("pair_code");
        intent.removeExtra("pair_code");
        if (!"weather".equals(kind) || entry.startsWith("https://appassets.androidplatform.net/")
                || code == null || !code.matches("[a-f0-9]{64}") || pairing) return false;
        pairing = true;
        showMessage("接続を準備しています", "しばらくお待ちください。", false);
        new Thread(() -> {
            HttpURLConnection connection = null;
            String cookie = null;
            try {
                connection = (HttpURLConnection) new URL(urls.origin() + "/api/pair").openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(8000); connection.setReadTimeout(8000);
                connection.setRequestProperty("Origin", urls.origin());
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                byte[] body = ("{\"code\":\"" + code + "\"}").getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(body.length);
                try (java.io.OutputStream output = connection.getOutputStream()) { output.write(body); }
                if (connection.getResponseCode() == 200) {
                    String candidate = connection.getHeaderField("Set-Cookie");
                    if (candidate != null && candidate.matches("fire_panel=[a-f0-9]{64};.*")
                            && candidate.contains("HttpOnly") && candidate.contains("SameSite=Strict")) cookie = candidate;
                }
            } catch (Exception ignored) { }
            finally { if (connection != null) connection.disconnect(); }
            final String acceptedCookie = cookie;
            runOnUiThread(() -> {
                pairing = false;
                if (isFinishing() || isDestroyed()) return;
                if (acceptedCookie == null) {
                    showMessage("接続を設定できませんでした", "PCとの接続設定をやり直してください。", true);
                    return;
                }
                CookieManager.getInstance().setCookie(urls.origin(), acceptedCookie, success -> {
                    if (!Boolean.TRUE.equals(success)) {
                        showMessage("接続を保存できませんでした", "PCとの接続設定をやり直してください。", true);
                        return;
                    }
                    CookieManager.getInstance().flush();
                    hideMessage(); browser.loadUrl(entry);
                });
            });
        }, "fire-desk-pair").start();
        return true;
    }
}
