# Inspector Radar

Reads messages like "inspectors went to Murrumbina station at 2:55", works out the station, time and direction, and matches them to the PTV timetable to show the likely train, where it should be now and where it goes next. Choose the lines you use to get alerts; sightings show on a map and clear at midnight. **History** keeps every sighting, searchable by line, station, train, day and time.

## Set up

1. **Settings > Pages > Source**: choose **GitHub Actions**.
2. **Actions > Site and timetable > Run workflow**. It downloads PTV's timetable and publishes the site. It repeats daily.
3. **Actions > Android app > Run workflow**. The APK appears under **Releases**.
4. Install the APK, open it, choose your lines and tap **Turn on listening**. If Android calls it a restricted setting, open the app's info page, tap the three dots and choose **Allow restricted settings**.
5. In Facebook, turn on notifications for **all posts** in the group.

## Updates

Screens and train times refresh from the site. For the Android app itself, add a repository secret called `SIGNING_PASSWORD` (a long random password) under **Settings > Secrets and variables > Actions**. The first build after that makes a permanent signing key and saves it to `android/signing.enc`, encrypted with that password. The app checks Releases twice a day and when opened. On Android 12+ updates install by themselves after the first one; older versions ask each time. Don't change the secret or delete `signing.enc`, or everyone has to reinstall.

## How reports get in

- **Automatically (Android app):** it reads your phone's Facebook and Messenger notifications, and keeps those mentioning inspectors, or every post from your group once you enter its name. It drops the rest. Poster names are stripped where the notification format allows it.
  With a group name set, it also clears Facebook's own notification for each post it reads (you can switch this off).
- **From Switchboard:** open the group in its Groups tab and tap 📍 to send today's loaded posts across, or choose older posts and scroll back yourself while it notes them.
- **Share or paste:** share text to the app, or paste one or more messages.
- **By hand:** choose the station, time and direction.

It does not log in to or scrape Facebook. Meta removed the API for reading groups in 2024.

## Trams

Switch between Trains and Trams at the top. Tram posts are read for the route, street, stop number and suburb, then followed using that route's usual running times rather than matched to one exact tram.

## Limits

- Facebook decides which posts create notifications and may shorten them. Posts that never notify you are missed.
- With the app closed you get the report itself as an alert. The matched train is worked out when the app is open.
- Train positions come from the timetable, not live delays.
- If no direction is given, one likely train each way is shown.
- Posts stay on your phone. The shared history holds only a sighting's station, time, direction and train; each phone can switch off sharing in the History tab. Your own list is lost if you uninstall the app or clear its data, and are not shared with other users.
- GitHub pauses scheduled workflows after 60 days without repo activity; re-enable them under Actions.

## Shared history

Kept in Supabase. `cloud/setup.sql` creates the tables and rules; the address and publishable key are in `web/cloud.js` (both are meant to be public). To use your own, run the setup file in a new project, then change those two values and the address in the page's `Content-Security-Policy`. `node cloud/check.mjs` tests the live database with a sighting it then takes back.

## Tests

`node --test tests/core.test.mjs tests/tram.test.mjs` and `python3 tests/test_timetable.py`

Timetable: Department of Transport and Planning, Victoria, CC BY 4.0. Not affiliated with PTV, Metro Trains or Myki.
