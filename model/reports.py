"""Fetch SPC filtered storm reports for one convective day (12Z-12Z), plus flash flood Local Storm
Reports from the IEM archive, and write them as JSON for the map overlay.   python model/reports.py --day today --out <dir>/reports.json
                       python model/reports.py --day 20240520 --out <dir>/reports.json"""
import argparse, csv, datetime as dt, gzip, io, json, re, sys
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


SE_DIR = "https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/"
SE_TYPES = {"Tornado": "tor", "Hail": "hail", "Thunderstorm Wind": "wind", "Flash Flood": "ff"}
TZ_OFF = {"EST": -5, "EDT": -4, "CST": -6, "CDT": -5, "MST": -7, "MDT": -6, "PST": -8, "PDT": -7, "AST": -4, "AKST": -9, "HST": -10}


def storm_events(start, bbox=(-102.0, 28.0, -72.0, 46.0)):
    """Fallback for days before SPC's online report CSVs: NCEI Storm Events (Storm Data) for the 12Z-12Z day.
    Only events with a begin latitude/longitude are used (all tornadoes; many older hail/wind reports are county-only)."""
    t0 = dt.datetime(start.year, start.month, start.day, 12, tzinfo=dt.timezone.utc)
    t1 = t0 + dt.timedelta(days=1)
    try:
        idx = requests.get(SE_DIR, timeout=60, headers={"User-Agent": "spc-meso-dashboard"}).text
    except requests.RequestException:
        return None
    out = []
    for yr in sorted({t0.year, t1.year}):
        names = sorted(set(re.findall(rf"StormEvents_details-ftp_v1\.0_d{yr}_c\d+\.csv\.gz", idx)))
        if not names:
            continue
        try:
            raw = gzip.decompress(requests.get(SE_DIR + names[-1], timeout=180, headers={"User-Agent": "spc-meso-dashboard"}).content).decode("latin-1")
        except (requests.RequestException, OSError):
            continue
        for r in csv.DictReader(io.StringIO(raw)):
            kind = SE_TYPES.get(r.get("EVENT_TYPE", ""))
            if not kind:
                continue
            try:
                lat, lon = float(r["BEGIN_LAT"]), float(r["BEGIN_LON"])
                ym, d, hm = r["BEGIN_YEARMONTH"], int(r["BEGIN_DAY"]), int(r["BEGIN_TIME"])
                tz = r.get("CZ_TIMEZONE", "").upper()
                m = re.search(r"([+-]\d+)", tz)
                off = int(m.group(1)) if m else TZ_OFF.get(re.sub(r"[^A-Z]", "", tz), -6)
                t = dt.datetime(int(ym[:4]), int(ym[4:]), d, hm // 100, hm % 100, tzinfo=dt.timezone(dt.timedelta(hours=off))).astimezone(dt.timezone.utc)
            except (ValueError, KeyError, TypeError):
                continue
            if not (t0 <= t < t1 and bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]):
                continue
            mag = r.get("TOR_F_SCALE") if kind == "tor" else r.get("MAGNITUDE", "")
            out.append({"type": kind, "time": t.strftime("%Y-%m-%dT%H:%M:00Z"), "mag": str(mag or ""),
                        "loc": f"{r.get('BEGIN_LOCATION') or r.get('CZ_NAME', '')}, {r.get('STATE', '')}".strip(", "), "lat": lat, "lon": lon})
    return out or None


def collect(day):
    """All three report types with full UTC timestamps (convective day starts 12Z on `start`)."""
    start = dt.datetime.now(dt.timezone.utc).date() if day == "today" else day
    if day == "today" and dt.datetime.now(dt.timezone.utc).hour < 12:
        start -= dt.timedelta(days=1)
    res = []
    for k, h in KINDS.items():
        rows = fetch(day, k)
        if rows is None:
            if day in ("today", "yesterday"):
                return None
            se = storm_events(start)          # older days: NCEI Storm Events instead
            return {"day": f"{start:%Y%m%d}", "reports": se, "source": "NCEI Storm Events"} if se else None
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
