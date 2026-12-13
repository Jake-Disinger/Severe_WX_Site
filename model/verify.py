"""Daily scorecard: score the contour model's Day-1 forecast (RAP 09Z, valid 13Z-12Z) and
SPC's 1300Z Day-1 outlook against "practically perfect" (PP) fields built from SPC storm reports.

  python model/verify.py --days 3            # re-score the last 3 convective days
  python model/verify.py --date 20261210     # one day
  python model/verify.py --case _cases/2024052009   # score a past-case run (writes score.json, reports.json, spc_*.geojson there)

PP method (Hitchens et al. 2013, as used by SPC/NIU): reports placed on an ~80-km grid, then a
Gaussian kernel (sigma = 120 km) → probability of a report within ~25 mi. NIU's "modified" PP
additionally damps very high values; that damping is not applied here.

Outputs: data/scorecard/days/YYYYMMDD.json (coarse maps + metrics) and data/scorecard/scores.json.
"""
import argparse
import gzip, csv, datetime as dt, io, json, math, os, sys
import numpy as np
import requests

HZ = ["tor", "hail", "wind"]
REPORT_URL = "https://www.spc.noaa.gov/climo/reports/{yymmdd}_rpts_filtered_{kind}.csv"
REPORT_URL_RAW = "https://www.spc.noaa.gov/climo/reports/{yymmdd}_rpts_{kind}.csv"
OUTLOOK_URL = "https://www.spc.noaa.gov/products/outlook/archive/{yyyy}/day1otlk_{ymd}_1300_{kind}.nolyr.geojson"
KIND = {"tor": "torn", "hail": "hail", "wind": "wind"}
BINS = [0, 2, 5, 10, 15, 30, 45, 60, 101]          # percent, for reliability tables
SIGMA_KM, CELL_KM = 120.0, 80.0
S = requests.Session()
S.headers["User-Agent"] = "spc-meso-dashboard-scorecard (GitHub Actions)"


def coarse_grid(grid):
    """~80-km verification points inside the model domain."""
    step = max(1, round(CELL_KM / (111.2 * grid["res"])))
    ii = np.arange(step // 2, grid["nlat"], step)
    jj = np.arange(step // 2, grid["nlon"], step)
    lat = grid["lat0"] + ii * grid["res"]
    lon = grid["lon0"] + jj * grid["res"]
    return ii, jj, lat, lon


def reports(day, kind, local=None):
    yymmdd = day.strftime("%y%m%d")
    for tmpl in (REPORT_URL, REPORT_URL_RAW):
        name = tmpl.format(yymmdd=yymmdd, kind=kind)
        try:
            if local:
                txt = open(os.path.join(local, os.path.basename(name))).read()
            else:
                r = S.get(name, timeout=60)
                if r.status_code != 200:
                    continue
                txt = r.text
        except (OSError, requests.RequestException):
            continue
        pts = []
        for row in csv.reader(io.StringIO(txt)):
            if len(row) < 7 or row[0].strip().lower() == "time":
                continue
            try:
                pts.append((float(row[5]), float(row[6])))
            except ValueError:
                continue
        return pts
    return None


def practically_perfect(pts, lat, lon):
    """PP probability (0-1) at the coarse points."""
    LAT, LON = np.meshgrid(lat, lon, indexing="ij")
    hit = np.zeros(LAT.shape)
    for (la, lo) in pts:
        if la < lat[0] - 1 or la > lat[-1] + 1 or lo < lon[0] - 1 or lo > lon[-1] + 1:
            continue
        d = (LAT - la) ** 2 + ((LON - lo) * math.cos(math.radians(la))) ** 2
        i, j = np.unravel_index(np.argmin(d), d.shape)
        hit[i, j] = 1.0
    if not hit.any():
        return np.zeros(LAT.shape)
    idx = np.argwhere(hit > 0)
    pp = np.zeros(LAT.shape)
    for i, j in idx:
        dy = (LAT - LAT[i, j]) * 111.2
        dx = (LON - LON[i, j]) * 111.2 * np.cos(np.radians(LAT[i, j]))
        pp += np.exp(-(dx ** 2 + dy ** 2) / (2 * SIGMA_KM ** 2))
    pp *= CELL_KM ** 2 / (2 * math.pi * SIGMA_KM ** 2)
    return np.clip(pp, 0, 1)


def point_in_ring(x, y, ring):
    inside = False
    n = len(ring)
    for k in range(n):
        x1, y1 = ring[k]; x2, y2 = ring[(k + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def spc_outlook(day, kind, lat, lon, local=None, keep=None, saved=None):
    url = OUTLOOK_URL.format(yyyy=day.strftime("%Y"), ymd=day.strftime("%Y%m%d"), kind=kind)
    try:
        if saved:                              # re-scoring a saved case: its own copy of SPC's polygons
            gj = json.load(open(os.path.join(saved, f"spc_{kind}.geojson")))
        elif local:
            gj = json.load(open(os.path.join(local, os.path.basename(url))))
        else:
            r = S.get(url, timeout=60)
            if r.status_code != 200:
                return None
            gj = r.json()
    except (OSError, ValueError, requests.RequestException):
        return None
    if keep and not saved:                     # past cases keep SPC's polygons for the map
        json.dump(gj, open(os.path.join(keep, f"spc_{kind}.geojson"), "w"), separators=(",", ":"))
    out = np.zeros((len(lat), len(lon)))
    for f in gj.get("features", []):
        props = f.get("properties", {}) or {}
        label = str(props.get("LABEL", props.get("label", "")))
        if "SIG" in label.upper():
            continue
        try:
            dn = float(props.get("DN", props.get("dn", label.replace("%", ""))))
        except (TypeError, ValueError):
            continue
        if dn < 1:
            dn *= 100
        g = f.get("geometry") or {}
        polys = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else []
        for poly in polys:
            outer, holes = poly[0], poly[1:]
            xs = [p[0] for p in outer]; ys = [p[1] for p in outer]
            for i, la in enumerate(lat):
                if la < min(ys) or la > max(ys):
                    continue
                for j, lo in enumerate(lon):
                    if lo < min(xs) or lo > max(xs) or out[i, j] >= dn:
                        continue
                    if point_in_ring(lo, la, outer) and not any(point_in_ring(lo, la, h) for h in holes):
                        out[i, j] = dn
    return out / 100.0


def metrics(f, pp):
    if f is None:
        return None
    bs = float(np.mean((f - pp) ** 2))
    rel = []
    for a, b in zip(BINS[:-1], BINS[1:]):
        m = (f * 100 >= a) & (f * 100 < b)
        rel.append([int(m.sum()), float(f[m].sum()), float(pp[m].sum())])
    return {"bs": bs, "max": float(f.max()), "mean": float(f.mean()), "rel": rel}


def read_u8(path):
    if not os.path.exists(path) and os.path.exists(path + ".gz"):
        return np.frombuffer(gzip.open(path + ".gz").read(), np.uint8)
    return np.fromfile(path, np.uint8)


def score_day(day, root, local=None, fdir=None, fname="{h}.u8", grid=None, keep=None, saved=None):
    ymd = day.strftime("%Y%m%d")
    fdir = fdir or os.path.join(root, "forecasts", ymd)
    if grid is None:
        if not os.path.exists(os.path.join(fdir, "meta.json")):
            return {"day": ymd, "status": "no model forecast"}
        grid = json.load(open(os.path.join(fdir, "meta.json")))["grid"]
    ii, jj, lat, lon = coarse_grid(grid)
    out = {"day": ymd, "status": "ok", "grid": {"lat": lat.round(3).tolist(), "lon": lon.round(3).tolist()}, "hazards": {}, "maps": {}}
    pps, fcs, spcs = {}, {}, {}
    for h in HZ:
        pts = saved["reports"][h] if saved else reports(day, KIND[h], local)
        if pts is None:
            return {"day": ymd, "status": "reports not available yet"}
        raw = read_u8(os.path.join(fdir, fname.format(h=h))).reshape(grid["nlat"], grid["nlon"]).astype(float)
        raw[raw == 255] = 0
        fc = raw[np.ix_(ii, jj)] / 100.0
        pp = practically_perfect(pts, lat, lon)
        spc = spc_outlook(day, KIND[h], lat, lon, local, keep, saved["dir"] if saved else None)
        pps[h], fcs[h], spcs[h] = pp, fc, spc
        zero = float(np.mean(pp ** 2))
        m, s = metrics(fc, pp), metrics(spc, pp)
        out["hazards"][h] = {"reports": len(pts), "pp_max": float(pp.max()), "bs_ref": zero, "model": m, "spc": s,
                             "bss_model": (1 - m["bs"] / zero) if zero > 0 else None,
                             "bss_spc": (1 - s["bs"] / zero) if (s and zero > 0) else None,
                             "bss_model_vs_spc": (1 - m["bs"] / s["bs"]) if (s and s["bs"] > 0) else None}
        out["maps"][h] = {"model": (fc * 100).round().astype(int).tolist(), "pp": (pp * 100).round().astype(int).tolist(),
                          "spc": (spc * 100).round().astype(int).tolist() if spc is not None else None}
    # any severe: PP from all reports; forecasts combined as independent hazards
    anyp = 1 - np.prod([1 - pps[h] for h in HZ], axis=0)
    anyfile = os.path.join(fdir, fname.format(h="any"))
    if os.path.exists(anyfile) or os.path.exists(anyfile + ".gz"):   # the model's own calibrated "any severe"
        raw = read_u8(anyfile).reshape(grid["nlat"], grid["nlon"]).astype(float); raw[raw == 255] = 0
        anyf = raw[np.ix_(ii, jj)] / 100.0
    else:
        anyf = 1 - np.prod([1 - fcs[h] for h in HZ], axis=0)
    anys = 1 - np.prod([1 - spcs[h] for h in HZ], axis=0) if all(spcs[h] is not None for h in HZ) else None
    zero = float(np.mean(anyp ** 2))
    m, s = metrics(anyf, anyp), metrics(anys, anyp)
    out["hazards"]["any"] = {"reports": sum(out["hazards"][h]["reports"] for h in HZ), "pp_max": float(anyp.max()), "bs_ref": zero,
                             "model": m, "spc": s, "bss_model": (1 - m["bs"] / zero) if zero > 0 else None,
                             "bss_spc": (1 - s["bs"] / zero) if (s and zero > 0) else None,
                             "bss_model_vs_spc": (1 - m["bs"] / s["bs"]) if (s and s["bs"] > 0) else None}
    return out


def score_case(cdir, local=None):
    """Score a past-case run (hourly-format output) over its whole period."""
    import datetime as _dt
    meta = json.load(open(os.path.join(cdir, "meta.json")))
    whole = meta["periods"][-1]
    start = _dt.datetime.fromisoformat(whole["from"].replace("Z", "+00:00"))
    day = (start - _dt.timedelta(hours=12)).date() if start.hour < 12 else start.date()
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:                                        # report overlay first, so old days without SPC data still get reports
        import reports as rp
        data = rp.collect(day)
        if data:
            json.dump(data, open(os.path.join(cdir, "reports.json"), "w"), separators=(",", ":"))
    except Exception as e:                      # the overlay is optional
        print("reports overlay skipped:", e)
    try:
        res = score_day(day, None, local, fdir=os.path.join(cdir, whole["id"]), fname="prob_{h}.u8", grid=meta["grid"], keep=cdir)
    except Exception as e:                      # e.g. no SPC outlook archive that far back
        res = {"status": f"not scored ({type(e).__name__})", "hazards": {}}
    res.pop("maps", None)
    res["period"] = whole
    json.dump(res, open(os.path.join(cdir, "score.json"), "w"), separators=(",", ":"))
    print(cdir, res["status"], {h: round(v["bss_model_vs_spc"], 2) if v.get("bss_model_vs_spc") is not None else None for h, v in res.get("hazards", {}).items()})


def rescore_case(cdir):
    """Re-score a saved case offline from its own reports.json and SPC polygons (after a recalibration)."""
    import datetime as _dt
    meta = json.load(open(os.path.join(cdir, "meta.json")))
    rp = json.load(open(os.path.join(cdir, "reports.json"))).get("reports", []) if os.path.exists(os.path.join(cdir, "reports.json")) else []
    if not rp or not all(os.path.exists(os.path.join(cdir, f"spc_{KIND[h]}.geojson")) for h in HZ):
        print(cdir, "re-score skipped (saved reports/outlook missing)"); return
    whole = meta["periods"][-1]
    start = _dt.datetime.fromisoformat(whole["from"].replace("Z", "+00:00"))
    day = (start - _dt.timedelta(hours=12)).date() if start.hour < 12 else start.date()
    saved = {"dir": cdir, "reports": {h: [(r["lat"], r["lon"]) for r in rp if r.get("type") == h] for h in HZ}}
    res = score_day(day, None, fdir=os.path.join(cdir, whole["id"]), fname="prob_{h}.u8", grid=meta["grid"], saved=saved)
    res.pop("maps", None); res["period"] = whole; res["calib_stamp"] = meta.get("calib_stamp")
    json.dump(res, open(os.path.join(cdir, "score.json"), "w"), separators=(",", ":"))
    print(cdir, "re-scored", {h: round(v["bss_model_vs_spc"], 2) if v.get("bss_model_vs_spc") is not None else None for h, v in res.get("hazards", {}).items()})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="data/scorecard")
    ap.add_argument("--date")
    ap.add_argument("--days", type=int, default=3)
    ap.add_argument("--local", help="read reports/outlooks from this folder (testing)")
    ap.add_argument("--case", help="score a past-case output folder")
    ap.add_argument("--rescore", help="re-score every saved case in this folder whose calibration changed")
    a = ap.parse_args()
    if a.case:
        score_case(a.case, a.local)
        return
    if a.rescore:
        for cid in sorted(os.listdir(a.rescore)):
            cdir = os.path.join(a.rescore, cid)
            if not os.path.exists(os.path.join(cdir, "meta.json")):
                continue
            m = json.load(open(os.path.join(cdir, "meta.json")))
            sf = os.path.join(cdir, "score.json")
            old = json.load(open(sf)).get("calib_stamp") if os.path.exists(sf) else None
            if m.get("calib_stamp") and m.get("calib_stamp") != old:
                rescore_case(cdir)
        return
    today = dt.datetime.now(dt.timezone.utc).date()
    days = [dt.datetime.strptime(a.date, "%Y%m%d").date()] if a.date else [today - dt.timedelta(days=k) for k in range(1, a.days + 1)]
    os.makedirs(os.path.join(a.root, "days"), exist_ok=True)
    sfile = os.path.join(a.root, "scores.json")
    scores = json.load(open(sfile)) if os.path.exists(sfile) else {"days": {}}
    for d in days:
        res = score_day(d, a.root, a.local)
        ymd = d.strftime("%Y%m%d")
        if res["status"] == "ok":
            json.dump(res, open(os.path.join(a.root, "days", f"{ymd}.json"), "w"), separators=(",", ":"))
            scores["days"][ymd] = {h: {k: v for k, v in res["hazards"][h].items()} for h in res["hazards"]}
        elif ymd not in scores["days"]:
            scores["days"][ymd] = {"status": res["status"]}
        print(ymd, res["status"])
    scores["updated"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    scores["method"] = {"pp_sigma_km": SIGMA_KM, "cell_km": CELL_KM, "bins": BINS, "spc": "Day 1 1300Z probabilistic outlook",
                        "model": "RAP 09Z run, valid 13Z-12Z"}
    json.dump(scores, open(sfile, "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
