package app.inspectorradar;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Messages waiting for the web app to read. Kept only on this phone. */
final class Inbox {
    // Same idea as INSPECTOR in web/core.js.
    static final Pattern INSPECTOR = Pattern.compile(
        "\\b(ins?pe[ck]t[eo]rs?|authori[sz]ed officers?|a\\.?o\\.?s|ticket(ing)? (officers?|people|guys|checkers?)|ticket checks?|ticketies|checking (tickets|mykis?))\\b",
        Pattern.CASE_INSENSITIVE);
    private static final int MAX = 200;

    private Inbox() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("radar", Context.MODE_PRIVATE);
    }

    /** Returns false if the same text is already waiting or was the last one handled. */
    static synchronized boolean add(Context c, String text, long time, boolean shared, boolean group) {
        SharedPreferences p = prefs(c);
        // Facebook re-posts the same notification when it updates; the text and time stay the same.
        String mark = time + "|" + text;
        if (!shared && mark.equals(p.getString("last", ""))) return false;
        try {
            JSONArray old = new JSONArray(p.getString("queue", "[]")), next = new JSONArray();
            for (int i = Math.max(0, old.length() - MAX + 1); i < old.length(); i++) next.put(old.get(i));
            next.put(new JSONObject().put("text", text).put("time", time).put("shared", shared).put("group", group));
            SharedPreferences.Editor e = p.edit().putString("queue", next.toString());
            if (!shared) e.putString("last", mark);
            e.apply();
            return true;
        } catch (JSONException e) {
            p.edit().remove("queue").apply();
            return false;
        }
    }

    static synchronized String takeAll(Context c) {
        SharedPreferences p = prefs(c);
        String q = p.getString("queue", "[]");
        p.edit().remove("queue").apply();
        return q;
    }
}
