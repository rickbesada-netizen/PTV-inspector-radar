import datetime as dt, io, os, sys, unittest, zipfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import build_timetable as b


class Build(unittest.TestCase):
    def test_build(self):
        files = {
            "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nA,1,1,1,1,1,0,0,20260101,20271231\n",
            "calendar_dates.txt": "service_id,date,exception_type\nA,20261229,2\n",
            "routes.txt": "route_id,route_short_name,route_long_name,route_type,route_color\nr,Pakenham,Pakenham - City,400,279FD5\nx,Replacement Bus,Pakenham,400,000000\n",
            "stops.txt": "stop_id,stop_name,parent_station\np1,Murrumbeena Station,v1\nv1,Murrumbeena Railway Station (Murrumbeena),\np2,Oakleigh Station,\n",
            "trips.txt": "route_id,service_id,trip_id\nr,A,t1\nx,A,t2\n",
            "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt1,24:10:00,24:10:00,p2,2\nt1,24:05:00,24:05:00,p1,1\nt2,10:00:00,10:00:00,p1,1\n"}
        inner, outer = io.BytesIO(), io.BytesIO()
        with zipfile.ZipFile(inner, "w") as z:
            [z.writestr(k, "\ufeff" + v) for k, v in files.items()]
        with zipfile.ZipFile(outer, "w") as z:
            z.writestr("2/google_transit.zip", inner.getvalue())
        d = b.build(outer, dt.date(2026, 12, 28))
        self.assertEqual(d["stations"], ["Murrumbeena", "Oakleigh"])
        self.assertEqual(d["trips"], [[0, 0, 0, 0, 1445]])
        self.assertEqual((d["patterns"], d["offsets"]), ([(0, 1)], [(0, 5)]))
        self.assertEqual((d["days"]["20261228"], d["days"]["20261229"]), ([0], []))


if __name__ == "__main__":
    unittest.main()
