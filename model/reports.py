"""Fetch SPC filtered storm reports for one convective day (12Z-12Z) and write them as JSON
for the map overlay.   python model/reports.py --day today --out <dir>/reports.json
                       python model/reports.py --day 20240520 --out <dir>/reports.json"""
import argparse, csv, datetime as dt, io, json, sys
import requests

URL = "https://www.spc.noaa.gov/climo/reports/{d}_rpts_filtered_{k}.csv"
URL_RAW = "https://www.spc.noaa.gov/climo/reports/{d}_rpts_{k}.csv"
KINDS = {"torn": "tor", "hail": "hail", "wind": "wind"}


def fetch(day, kind):
    """day = 'today', 'yesterday' or a date; returns list of dicts or None."""
    names = [f"{day}_filtered_{kind}.csv"] if day in ("today", "yesterday") else None
    urls = ([f"https://www.spc.noaa.gov/climo/reports/{n}" for n in names] if names else
            [URL.format(d=day.strftime("%y%m%d"), k=kind), URL_RAW.format(d=day.strftime("%y%m%d"), k=kind)])
    for u in urls:
        try:
            r = requests.get(u, timeout=60, headers={"User-Agent": "spc-meso-dashboard"})
        except requests.RequestException:
            continue
        if r.status_code != 200:
            continue
        out = []
        for row in csv.reader(io.StringIO(r.text)):
            if len(row) < 7 or row[0].strip().lower() == "time":
                continue
            try:
                out.append({"t": row[0].strip(), "mag": row[1].strip(), "loc": f"{row[2].strip()}, {row[4].strip()}", "lat": float(row[5]), "lon": float(row[6])})
            except ValueError:
                continue
        return out
    return None


def collect(day):
    """All three report types with full UTC timestamps (convective day starts 12Z on `start`)."""
    start = dt.datetime.now(dt.timezone.utc).date() if day == "today" else day
    if day == "today" and dt.datetime.now(dt.timezone.utc).hour < 12:
        start -= dt.timedelta(days=1)
    res = []
    for k, h in KINDS.items():
        rows = fetch(day, k)
        if rows is None:
            return None
        for r in rows:
            hh, mm = int(r["t"][:2] or 0), int(r["t"][2:4] or 0)
            d = start + dt.timedelta(days=1) if hh < 12 else start
            res.append({"type": h, "time": f"{d:%Y-%m-%d}T{hh:02d}:{mm:02d}:00Z", "mag": r["mag"], "loc": r["loc"], "lat": r["lat"], "lon": r["lon"]})
    return {"day": f"{start:%Y%m%d}", "reports": res}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", default="today")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    day = a.day if a.day in ("today", "yesterday") else dt.datetime.strptime(a.day, "%Y%m%d").date()
    data = collect(day)
    if data is None:
        print("reports not available", file=sys.stderr); sys.exit(0)
    json.dump(data, open(a.out, "w"), separators=(",", ":"))
    print(f"{len(data['reports'])} reports for {data['day']}")
