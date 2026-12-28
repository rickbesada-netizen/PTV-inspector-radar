"""Turns the Victorian GTFS schedule into the small timetable file the app loads.
Usage: python3 scripts/build_timetable.py gtfs.zip web/timetable.json
"""
import csv, datetime as dt, io, json, re, sys, zipfile

DAYS_AHEAD = 14
WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def clean(name):
    name = re.sub(r"\s*\(.*?\)", "", name)
    name = re.sub(r"\s+(Railway\s+)?Station\b.*$", "", name, flags=re.I)
    return name.strip()


def minutes(t):
    h, m, _ = t.split(":")
    return int(h) * 60 + int(m)


def build(src, today):
    outer = zipfile.ZipFile(src)
    # Folder 2 is metropolitan train; it holds another zip.
    metro = zipfile.ZipFile(io.BytesIO(outer.read("2/google_transit.zip")))

    def rows(f):
        if f not in metro.namelist():
            return
        with metro.open(f) as fh:
            yield from csv.DictReader(io.TextIOWrapper(fh, "utf-8-sig"))

    start, end = today - dt.timedelta(days=1), today + dt.timedelta(days=DAYS_AHEAD)
    dates = [start + dt.timedelta(days=i) for i in range((end - start).days + 1)]
    keys = {d.strftime("%Y%m%d"): d for d in dates}
    active = {k: set() for k in keys}
    for r in rows("calendar.txt"):
        for k, d in keys.items():
            if r["start_date"] <= k <= r["end_date"] and r[WEEK[d.weekday()]] == "1":
                active[k].add(r["service_id"])
    for r in rows("calendar_dates.txt"):
        if r["date"] in active:
            (active[r["date"]].add if r["exception_type"] == "1" else active[r["date"]].discard)(r["service_id"])
    used = set().union(*active.values())

    routes, route_ix = [], {}
    for r in rows("routes.txt"):
        kind, name = int(r["route_type"]), r["route_short_name"] or r["route_long_name"]
        if kind == 3 or 700 <= kind < 800 or "replacement" in (name + r["route_long_name"]).lower():
            continue
        route_ix[r["route_id"]] = len(routes)
        routes.append({"name": name, "color": "#" + (r.get("route_color") or "5b6470")})

    names, where = {}, {}
    stops = list(rows("stops.txt"))
    raw = {s["stop_id"]: s for s in stops}
    for s in stops:
        parent = raw.get(s.get("parent_station") or "", s)
        names[s["stop_id"]] = clean(parent["stop_name"])
        if parent.get("stop_lat"):
            where[clean(parent["stop_name"])] = [round(float(parent["stop_lat"]), 4), round(float(parent["stop_lon"]), 4)]

    trips = {t["trip_id"]: t for t in rows("trips.txt") if t["service_id"] in used and t["route_id"] in route_ix}
    times = {}
    for s in rows("stop_times.txt"):
        if s["trip_id"] in trips:
            times.setdefault(s["trip_id"], []).append(
                (int(s["stop_sequence"]), names[s["stop_id"]], minutes(s["departure_time"] or s["arrival_time"])))

    station_names = sorted({n for ts in times.values() for _, n, _ in ts})
    st_ix = {n: i for i, n in enumerate(station_names)}
    svc_ix, pat_ix, off_ix, out, blocks = {}, {}, {}, [], {}
    ix = lambda table, key: table.setdefault(key, len(table))
    for tid, ts in times.items():
        ts.sort()
        first = ts[0][2]
        t = trips[tid]
        if t.get("block_id"):
            blocks.setdefault((t["service_id"], t["block_id"]), []).append((first, ts[-1][2], len(out), [n for _, n, _ in ts]))
        out.append([route_ix[t["route_id"]], ix(svc_ix, t["service_id"]), ix(pat_ix, tuple(st_ix[n] for _, n, _ in ts)),
                    ix(off_ix, tuple(m - first for _, _, m in ts)), first])
    if len(out) < 1 or not station_names:
        raise SystemExit("No metro train trips found: the GTFS layout may have changed")
    # The same train often continues under another line's name, e.g. Pakenham to Town Hall, then on to Sunbury.
    # Trains that turn round in the city and go back the same way are left as two separate trips.
    follow = {}
    for run in blocks.values():
        run.sort()
        for (_, end, a, sa), (begin, _, b, sb) in zip(run, run[1:]):
            if 0 <= begin - end <= 6 and sa[-1] == sb[0] and len(sa) > 1 and len(sb) > 1 and sb[1] != sa[-2] and len(set(sa) & set(sb)) <= 3:
                follow[a] = b
    return {"built": today.isoformat(), "stations": station_names, "routes": routes, "patterns": list(pat_ix), "offsets": list(off_ix),
            "days": {k: sorted(svc_ix[s] for s in v if s in svc_ix) for k, v in active.items()}, "trips": out, "next": follow, "where": [where.get(n) for n in station_names]}


if __name__ == "__main__":
    from zoneinfo import ZoneInfo
    data = build(sys.argv[1], dt.datetime.now(ZoneInfo("Australia/Melbourne")).date())
    with open(sys.argv[2], "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(len(data["stations"]), "stations,", len(data["trips"]), "trips,", len(data["next"]), "continue as another line")
