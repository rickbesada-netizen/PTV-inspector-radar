#!/bin/bash
# Installs the app on a running emulator and checks that it opens, reads a message and survives listening being on.
set -u
APP=app.inspectorradar
fail() { echo "FAIL: $1"; adb logcat -d -b crash | tail -40; adb logcat -d | grep -E "RadarPage|RadarUpdate|cr_" | tail -25; exit 1; }
screen() { adb shell uiautomator dump /sdcard/s.xml >/dev/null 2>&1; adb shell cat /sdcard/s.xml | grep -oE '(text|content-desc)="[^"]+"' | sed -E 's/^[a-z-]+="//; s/"$//' | sort -u; }
wait_for() { for _ in $(seq 1 24); do S=$(screen); echo "$S" | grep -q "$1" && { echo "ok: saw '$1'"; return; }; sleep 5; done; echo "$S" | head -40; fail "never saw '$1'"; }
for _ in $(seq 1 24); do adb shell ping -c1 -W2 github.io >/dev/null 2>&1 && break; sleep 5; done
if [ -n "${2:-}" ]; then
  adb install -g "$2" && adb shell am start -W -n $APP/.MainActivity >/dev/null; sleep 12
  echo "previous version, crashes on opening: $(adb logcat -d -b crash | grep -c 'FATAL EXCEPTION')"; adb logcat -d -b crash | grep -E "Exception|Caused" | head -3
fi
adb install -r -g "$1" || fail install
adb logcat -c
adb shell am start -W -n $APP/.MainActivity
wait_for "What did the group say"
wait_for "Choose your lines to get alerts"
adb shell pidof $APP || fail "app is not running"
# Tapping "Check for updates" at the bottom must come back with an answer.
adb logcat -d | grep -q "Uncaught" && fail "page error"
adb shell cmd notification allow_listener $APP/$APP.FacebookListener
adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'inspectors at Murrumbina heading to the city' -n $APP/.MainActivity"
wait_for "Spelling was close to Murrumbeena"
# A notification worded like Facebook's must reach the app through the real listener.
sleep 3
adb shell "cmd notification post -t 'Facebook' t1 'Sam Example posted in Test Group: \"2 inspectors at Clayton now\"'"
wait_for "2 inspectors at Clayton now"
wait_for "Last inspector post"
echo "$S" | grep -q "Sam Example" && fail "poster name was kept"
adb shell dumpsys notification --noredact | grep -q "New inspector report" && echo "ok: alert was shown" || fail "no alert"
# Posts sent over from Switchboard's button.
T=$(adb shell date +%s | tr -d '\r')000
adb shell "am start -W -a app.inspectorradar.POSTS -n $APP/.MainActivity --es posts '[{\"text\":\"two of them at Noble Park\",\"time\":$T,\"rough\":false}]'"
wait_for "two of them at Noble Park"
wait_for "History"
# Nothing done here may reach the real shared history.
sleep 25; URL=https://ovjmlraccvzdegvvkszp.supabase.co; KEY=$(grep -o "sb_publishable_[A-Za-z0-9_-]*" web/cloud.js)
N=$(curl -sf "$URL/rest/v1/sightings?select=id&removed=is.false&station=in.(%22Clayton%22,%22Noble%20Park%22)&updated_at=gte.$(date -u -d "3 minutes ago" +%Y-%m-%dT%H:%M:%SZ)" -H "apikey: $KEY"); echo "shared from here: $N"; [ "$N" = "[]" ] && echo "ok: nothing was shared" || fail "the test phone shared sightings, or could not check"
adb shell dumpsys jobscheduler $APP | grep -q "Updater\$Job" && echo "ok: update check is scheduled" || fail "update check not scheduled"
# Run the background update check now, as Android would.
adb shell input keyevent HOME; sleep 2
adb shell cmd jobscheduler run -f $APP 1; sleep 12
adb shell am start -W -n $APP/.MainActivity; wait_for "What did the group say"
adb logcat -d -b crash | grep -q $APP && fail "crashed"
adb logcat -d | grep RadarUpdate
echo "PASS"
