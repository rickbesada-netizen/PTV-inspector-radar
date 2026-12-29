package app.inspectorradar;

import android.app.Notification;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Reads the phone owner's own Facebook and Messenger notifications and keeps only inspector reports. */
public class FacebookListener extends NotificationListenerService {
    private static final Set<String> APPS = new HashSet<>(Arrays.asList(
        "com.facebook.katana", "com.facebook.lite", "com.facebook.orca", "com.facebook.mlite"));

    /** "Any inspectors at Clayton?" is not a sighting. */
    private static final Pattern QUESTION = Pattern.compile("\\b(any|anyone|are there|is there)\\b.*\\?", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    /** On an emulator only, Android's own test notifications count too, so builds can be checked end to end. */
    private static boolean watched(String app) {
        return APPS.contains(app) || ("ranchu".equals(Build.HARDWARE) && "com.android.shell".equals(app));
    }

    /** Catches up on anything already showing, e.g. after a restart or an update. */
    @Override
    public void onListenerConnected() {
        try {
            StatusBarNotification[] now = getActiveNotifications();
            if (now != null) for (StatusBarNotification n : now) onNotificationPosted(n);
        } catch (RuntimeException e) {
            Log.w("RadarListener", "Could not read current notifications", e);
        }
        Updater.schedule(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!watched(sbn.getPackageName())) return;
        Bundle x = sbn.getNotification().extras;
        String title = str(x.getCharSequence(Notification.EXTRA_TITLE)) + " " + str(x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE));
        String body = str(x.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (body.isEmpty()) body = str(x.getCharSequence(Notification.EXTRA_TEXT));
        long time = sbn.getPostTime();
        Parcelable[] messages = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages != null && messages.length > 0 && messages[messages.length - 1] instanceof Bundle) {
            Bundle last = (Bundle) messages[messages.length - 1];
            String t = str(last.getCharSequence("text"));
            if (!t.isEmpty()) {
                body = t;
                time = last.getLong("time", time);
            }
        }
        if (body.trim().isEmpty()) return;
        Inbox.prefs(this).edit().putLong("lastFacebook", time).apply();
        String group = Inbox.prefs(this).getString("group", "").toLowerCase(Locale.ROOT);
        if (!group.isEmpty() && !(title + " " + body).toLowerCase(Locale.ROOT).contains(group)) {
            Inbox.log(this, time, body, "other");
            return;
        }
        String message = withoutPoster(body);
        // Once the owner names their group, every post in it counts, since people there rarely write "inspectors".
        boolean fromGroup = !group.isEmpty(), mentions = Inbox.INSPECTOR.matcher(message).find();
        if (!fromGroup && !mentions) {
            Inbox.log(this, time, body, "other");
            return;
        }
        Inbox.log(this, time, message, "kept");
        Inbox.prefs(this).edit().putLong("lastGroup", time).apply();
        boolean added = Inbox.add(this, message, time, false, fromGroup);
        // Only ever clears posts from the group the owner named, never other Facebook notifications.
        if (fromGroup && Inbox.prefs(this).getBoolean("hide", true)) cancelNotification(sbn.getKey());
        if (!added) return;
        if (!QUESTION.matcher(message).find() && !aboutOtherLines(message)) Alerts.show(this, mentions ? "New inspector report" : "New post in your group", message);
        MainActivity.refresh();
    }

    /** True only when a post names a station and none of the stations it names are on the owner's lines. */
    private boolean aboutOtherLines(String message) {
        try {
            JSONObject s = new JSONObject(Inbox.prefs(this).getString("stations", "{}"));
            return !names(message, s.optJSONArray("mine")) && names(message, s.optJSONArray("other"));
        } catch (JSONException e) {
            return false;
        }
    }

    private static boolean names(String message, JSONArray stations) {
        String m = " " + message.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ") + " ";
        for (int i = 0; stations != null && i < stations.length(); i++) {
            if (m.contains(" " + stations.optString(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ") + " ")) return true;
        }
        return false;
    }

    /** "Sam posted in Group: "text"" becomes just the text, so no names or group titles are kept. */
    static String withoutPoster(String s) {
        int a = s.indexOf('"'), b = s.lastIndexOf('"');
        if (a < 0) {
            a = s.indexOf('\u201c');
            b = s.lastIndexOf('\u201d');
        }
        if (a >= 0 && b > a + 1) return s.substring(a + 1, b).trim();
        int colon = s.indexOf(": ");
        if (colon > 0 && s.substring(0, colon).matches("(?i).*\\b(posted|commented|shared|mentioned|replied)\\b.*")) return s.substring(colon + 2).trim();
        return s.trim();
    }

    private static String str(CharSequence c) {
        return c == null ? "" : c.toString();
    }
}
