"""Makes the small tram file: for each route and direction, its stops in order with typical minutes from the start.
Usage: python3 scripts/build_trams.py gtfs.zip web/trams.json
"""
import csv, io, json, re, sys, zipfile


def minutes(t):
    h, m, _ = t.split(":")
    return int(h) * 60 + int(m)


def build(src):
    metro = zipfile.ZipFile(io.BytesIO(zipfile.ZipFile(src).read("3/google_transit.zip")))  # folder 3 is metropolitan tram

    def rows(f):
        with metro.open(f) as fh:
            yield from csv.DictReader(io.TextIOWrapper(fh, "utf-8-sig"))

    routes = {r["route_id"]: r for r in rows("routes.txt") if r["route_type"] in ("0", "900") and "replacement" not in r["route_long_name"].lower()}
    trips = {t["trip_id"]: ((t["route_id"], t["direction_id"]), t["trip_headsign"]) for t in rows("trips.txt") if t["route_id"] in routes}
    stops = {}
    for s in rows("stops.txt"):
        m = re.match(r"^(.*?)\s*(?:#\s*(\w+))?$", s["stop_name"].strip())
        stops[s["stop_id"]] = [re.sub(r"\s+", " ", m[1]), m[2] or "", round(float(s["stop_lat"]), 4), round(float(s["stop_lon"]), 4)]

    # The fullest daytime trip each way stands for the route.
    best, trip, seq = {}, None, []

    def done():
        if trip not in trips or len(seq) < 5:
            return
        key, sign = trips[trip]
        seq.sort()
        score = (len(seq), 9 * 60 <= seq[0][2] <= 16 * 60)
        if key not in best or score > best[key][0]:
            best[key] = (score, sign, list(seq))

    with metro.open("stop_times.txt") as fh:
        rd = csv.reader(io.TextIOWrapper(fh, "utf-8-sig"))
        head = next(rd)
        ti, st, so, dep = (head.index(x) for x in ("trip_id", "stop_id", "stop_sequence", "departure_time"))
        for r in rd:
            if r[ti] != trip:
                done()
                trip, seq = r[ti], []
            seq.append((int(r[so]), r[st], minutes(r[dep])))
        done()

    out = {}
    for (rid, _), (_, sign, seq) in best.items():
        r = routes[rid]
        o = out.setdefault(r["route_short_name"], {"route": r["route_short_name"], "name": re.sub(r"\s+", " ", r["route_long_name"]), "color": "#" + (r["route_color"] or "5b6470"), "ways": []})
        o["ways"].append({"to": sign, "stops": [stops[s] + [m - seq[0][2]] for _, s, m in seq]})
    if len(out) < 1:
        raise SystemExit("No tram routes found: the GTFS layout may have changed")
    return sorted(out.values(), key=lambda r: (int(re.sub(r"\D", "", r["route"]) or 0), r["route"]))


if __name__ == "__main__":
    data = build(sys.argv[1])
    with open(sys.argv[2], "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(len(data), "tram routes,", sum(len(w["stops"]) for r in data for w in r["ways"]), "stops")
