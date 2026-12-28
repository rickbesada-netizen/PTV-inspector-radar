package app.inspectorradar;

import android.app.Notification;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Reads the phone owner's own Facebook and Messenger notifications and keeps only inspector reports. */
public class FacebookListener extends NotificationListenerService {
    private static final Set<String> APPS = new HashSet<>(Arrays.asList(
        "com.facebook.katana", "com.facebook.lite", "com.facebook.orca", "com.facebook.mlite"));

    /** "Any inspectors at Clayton?" is not a sighting. */
    private static final Pattern QUESTION = Pattern.compile("\\b(any|anyone|are there|is there)\\b.*\\?", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!APPS.contains(sbn.getPackageName())) return;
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
        String group = Inbox.prefs(this).getString("group", "").toLowerCase(Locale.ROOT);
        if (!group.isEmpty() && !(title + " " + body).toLowerCase(Locale.ROOT).contains(group)) return;
        // Only ever clears posts from the group the owner named, never other Facebook notifications.
        if (!group.isEmpty() && Inbox.prefs(this).getBoolean("hide", true)) cancelNotification(sbn.getKey());
        String message = withoutPoster(body);
        // Once the owner names their group, every post in it counts, since people there rarely write "inspectors".
        boolean fromGroup = !group.isEmpty(), mentions = Inbox.INSPECTOR.matcher(message).find();
        if (!fromGroup && !mentions) return;
        if (QUESTION.matcher(message).find()) return;
        if (!Inbox.add(this, message, time, false, fromGroup)) return;
        Alerts.show(this, mentions ? "New inspector report" : "New post in your group", message);
        MainActivity.refresh();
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
