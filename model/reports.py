"""Fetch SPC filtered storm reports for one convective day (12Z-12Z), plus flash flood Local Storm
Reports from the IEM archive, and write them as JSON for the map overlay.   python model/reports.py --day today --out <dir>/reports.json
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


IEM_LSR = "https://mesonet.agron.iastate.edu/geojson/lsr.geojson"


def flash_floods(start, bbox=(-102.0, 28.0, -72.0, 46.0)):
    """Flash flood Local Storm Reports (IEM archive) for the 12Z-12Z day starting `start`; [] if unavailable."""
    t0 = dt.datetime(start.year, start.month, start.day, 12)
    q = {"sts": f"{t0:%Y-%m-%dT%H:%MZ}", "ets": f"{t0 + dt.timedelta(days=1):%Y-%m-%dT%H:%MZ}",
         "west": bbox[0], "south": bbox[1], "east": bbox[2], "north": bbox[3]}
    try:
        r = requests.get(IEM_LSR, params=q, timeout=90, headers={"User-Agent": "spc-meso-dashboard"})
        feats = r.json().get("features", []) if r.status_code == 200 else []
    except (requests.RequestException, ValueError):
        return []
    out = []
    for f in feats:
        p = f.get("properties") or {}
        kind = str(p.get("typetext") or p.get("type_text") or "").upper()
        if "FLASH FLOOD" not in kind and p.get("type") != "F":
            continue
        try:
            lon, lat = (f.get("geometry") or {}).get("coordinates")[:2]
            v = str(p.get("valid") or "")
            t = dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if v else None
        except (TypeError, ValueError):
            continue
        if t is None:
            continue
        out.append({"type": "ff", "time": t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:00Z"), "mag": "",
                    "loc": f"{p.get('city', '')}, {p.get('state') or p.get('st') or ''}".strip(", "), "lat": float(lat), "lon": float(lon),
                    "wfo": p.get("wfo", ""), "remark": str(p.get("remark") or "")[:200]})
    return out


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
    ff = flash_floods(start)
    return {"day": f"{start:%Y%m%d}", "reports": res + ff, "ff_source": "IEM Local Storm Reports" if ff else None}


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
