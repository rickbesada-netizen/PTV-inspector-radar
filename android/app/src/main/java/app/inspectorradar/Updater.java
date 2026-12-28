package app.inspectorradar;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/** Finds new versions on this project's GitHub releases. Android itself refuses any file not signed with our key. */
final class Updater {
    private static final String TAG = "RadarUpdate";
    private static final long EVERY = 12 * 60 * 60 * 1000L;

    private Updater() {}

    static void schedule(Context c) {
        // Update checks are a convenience: a problem here must never stop the app opening.
        try {
            JobScheduler s = c.getSystemService(JobScheduler.class);
            if (s.getPendingJob(1) != null) return;
            s.schedule(new JobInfo.Builder(1, new ComponentName(c, Job.class)).setPeriodic(EVERY)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
        } catch (RuntimeException e) {
            Log.e(TAG, "Could not schedule update checks", e);
        }
    }

    /** Newest version number seen, or 0 if this one is current. */
    static int available(Context c) {
        int v = Inbox.prefs(c).getInt("newVersion", 0);
        return v > BuildConfig.VERSION_CODE ? v : 0;
    }

    static boolean allowed(Context c) {
        return c.getPackageManager().canRequestPackageInstalls();
    }

    /** Android 12+ lets an app that installed itself last time update without asking. */
    static boolean silent(Context c) {
        if (Build.VERSION.SDK_INT < 31 || !allowed(c)) return false;
        try {
            return c.getPackageName().equals(c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getInstallingPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    static void check(Context c) throws Exception {
        JSONObject r = new JSONObject(new String(get("https://api.github.com/repos/" + BuildConfig.REPO + "/releases/latest"), "UTF-8"));
        String tag = r.getString("tag_name");
        if (!tag.matches("v\\d{1,8}")) return;
        JSONArray files = r.getJSONArray("assets");
        for (int i = 0; i < files.length(); i++) {
            String url = files.getJSONObject(i).getString("browser_download_url");
            if (url.endsWith(".apk") && url.startsWith("https://github.com/")) {
                Inbox.prefs(c).edit().putInt("newVersion", Integer.parseInt(tag.substring(1))).putString("newUrl", url).apply();
                return;
            }
        }
    }

    static synchronized void install(Context c) throws Exception {
        String url = Inbox.prefs(c).getString("newUrl", "");
        if (available(c) == 0 || url.isEmpty()) return;
        byte[] apk = get(url);
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : pi.getMySessions()) {
            try {
                pi.abandonSession(old.getSessionId());
            } catch (RuntimeException e) {
                Log.i(TAG, "Old session already closed");
            }
        }
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        try (PackageInstaller.Session s = pi.openSession(pi.createSession(p))) {
            try (OutputStream out = s.openWrite("radar.apk", 0, apk.length)) {
                out.write(apk);
                s.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, 2, new Intent(c, Result.class), flags).getIntentSender());
        }
    }

    private static byte[] get(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(30000);
        h.setRequestProperty("User-Agent", "inspector-radar");
        try {
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[16384];
                for (int n; (n = in.read(b)) > 0; ) {
                    out.write(b, 0, n);
                    if (out.size() > 60_000_000) throw new IOException("Update is too large");
                }
            }
            return out.toByteArray();
        } finally {
            h.disconnect();
        }
    }

    /** Twice-daily check while the app is closed. */
    public static class Job extends JobService {
        @Override
        public boolean onStartJob(JobParameters params) {
            new Thread(() -> {
                boolean retry = false;
                try {
                    check(this);
                    int v = available(this);
                    if (v > 0 && !MainActivity.visible) {
                        if (silent(this)) {
                            install(this);
                        } else if (Inbox.prefs(this).getInt("toldVersion", 0) < v) {
                            Alerts.show(this, "Inspector Radar update ready", "Open the app and tap Update now.");
                            Inbox.prefs(this).edit().putInt("toldVersion", v).apply();
                        }
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Update check failed", e);
                    retry = true;
                }
                jobFinished(params, retry);
            }).start();
            return true;
        }

        @Override
        public boolean onStopJob(JobParameters params) {
            return true;
        }
    }

    /** Hears back from Android's installer. */
    public static class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask != null && MainActivity.visible) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                else Alerts.show(c, "Inspector Radar update ready", "Open the app and tap Update now.");
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                Log.w(TAG, "Install failed: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                MainActivity.updateState("failed");
            }
        }
    }

    /** Restarts the twice-daily check after an update. */
    public static class Replaced extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) schedule(c);
        }
    }
}
