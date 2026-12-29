package app.inspectorradar;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.lang.ref.WeakReference;

public class MainActivity extends Activity {
    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    static volatile boolean visible;
    private WebView web;
    private static final String OFFLINE = "<meta name=viewport content='width=device-width'><body style='background:#14212b;color:#fff;font:18px sans-serif;padding:24px'>"
        + "<h2>Can’t load Inspector Radar</h2><p>Check your internet connection. It will keep trying.</p><a style='color:#fff' href='" + BuildConfig.SITE_URL + "'>Try again</a>";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = new WeakReference<>(this);
        web = new WebView(this);
        web.setBackgroundColor(0xFF14212B);
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                ((android.view.View) v.getParent()).setPadding(i.left, i.top, i.right, i.bottom);
            }
            return insets;
        });
        setContentView(web);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        Uri home = Uri.parse(BuildConfig.SITE_URL);
        // The phone bridge is only ever offered to our own page; anything else opens in the browser.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                android.util.Log.w("RadarPage", "Load failed: " + e.getErrorCode() + " " + e.getDescription() + " " + r.getUrl());
                v.loadDataWithBaseURL(null, OFFLINE, "text/html", "utf-8", null);
                v.postDelayed(() -> {
                    if (!isDestroyed()) v.loadUrl(BuildConfig.SITE_URL);
                }, 8000);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("https".equals(u.getScheme()) && String.valueOf(u.getHost()).equals(home.getHost()) && String.valueOf(u.getPath()).startsWith(home.getPath())) return false;
                if ("https".equals(u.getScheme())) startActivity(new Intent(Intent.ACTION_VIEW, u));
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "InspectorPhone");
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        if (state == null) receive(getIntent());
        // Builds are tested on an emulator, which must not add to everyone's history.
        web.loadUrl(BuildConfig.SITE_URL + ("ranchu".equals(Build.HARDWARE) ? "?test" : ""));
        Updater.schedule(this);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        receive(i);
        refresh();
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        refresh();
        lookForUpdate("", "");
    }

    private void lookForUpdate(String done, String failed) {
        new Thread(() -> {
            try {
                Updater.check(getApplicationContext());
                updateState(done);
            } catch (Exception e) {
                android.util.Log.w("RadarUpdate", "Update check failed", e);
                updateState(failed);
            }
        }).start();
    }

    @Override
    protected void onPause() {
        visible = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    private void receive(Intent i) {
        if ("app.inspectorradar.POSTS".equals(i.getAction())) {
            String posts = i.getStringExtra("posts");
            byte[] gz = i.getByteArrayExtra("postsGz");
            if (posts != null) Inbox.addPosts(this, posts);
            if (gz != null) Inbox.addCompressed(this, gz);
            return;
        }
        String t = Intent.ACTION_SEND.equals(i.getAction()) ? i.getStringExtra(Intent.EXTRA_TEXT) : null;
        if (t != null) Inbox.add(this, t, System.currentTimeMillis(), true, false);
    }

    static void refresh() {
        run("window.pullInspectorMessages&&pullInspectorMessages()");
    }

    /** state is one of our own fixed words, never outside text. */
    static void updateState(String state) {
        run("window.showUpdateState&&showUpdateState('" + state + "')");
    }

    private static void run(String js) {
        MainActivity a = current.get();
        if (a != null && !a.isDestroyed()) a.runOnUiThread(() -> {
            if (!a.isDestroyed()) a.web.evaluateJavascript(js, null);
        });
    }

    private final class Bridge {
        @JavascriptInterface public String takeMessages() { return Inbox.takeAll(MainActivity.this); }
        @JavascriptInterface public void notify(String title, String body) { Alerts.show(MainActivity.this, title, body); }
        @JavascriptInterface public String groupName() { return Inbox.prefs(MainActivity.this).getString("group", ""); }
        @JavascriptInterface public void setGroupName(String n) { Inbox.prefs(MainActivity.this).edit().putString("group", n.trim()).apply(); }
        @JavascriptInterface public long lastFacebook() { return Inbox.prefs(MainActivity.this).getLong("lastFacebook", 0); }
        @JavascriptInterface public long lastGroup() { return Inbox.prefs(MainActivity.this).getLong("lastGroup", 0); }
        @JavascriptInterface public String notificationLog() { return Inbox.prefs(MainActivity.this).getString("log", "[]"); }
        @JavascriptInterface public void setStations(String json) { Inbox.prefs(MainActivity.this).edit().putString("stations", json).apply(); }
        @JavascriptInterface public boolean hidesFacebook() { return Inbox.prefs(MainActivity.this).getBoolean("hide", true); }
        @JavascriptInterface public void setHidesFacebook(boolean on) { Inbox.prefs(MainActivity.this).edit().putBoolean("hide", on).apply(); }
        @JavascriptInterface public int version() { return BuildConfig.VERSION_CODE; }
        @JavascriptInterface public int newVersion() { return Updater.available(MainActivity.this); }
        @JavascriptInterface public void checkForUpdate() { lookForUpdate("checked", "offline"); }
        @JavascriptInterface public boolean updatesAllowed() { return Updater.allowed(MainActivity.this); }
        @JavascriptInterface public void allowUpdates() {
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
        }
        @JavascriptInterface public void update() {
            new Thread(() -> {
                try {
                    Updater.install(getApplicationContext());
                } catch (Exception e) {
                    android.util.Log.w("RadarUpdate", "Update failed", e);
                    updateState("failed");
                }
            }).start();
        }
        @JavascriptInterface public void openSettings() { startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); }
        @JavascriptInterface public boolean listening() {
            String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
            return on != null && on.contains(new ComponentName(MainActivity.this, FacebookListener.class).flattenToString());
        }
    }
}
