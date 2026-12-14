"""Pick extra calibration-only days (hidden from the site) by what actually happened, and add them to presets.json.

  python model/pick_calib_days.py --n 36 --seed 7 [--start 2021-03-01 --end 2025-12-31] [--dry-run]

The probability model needs quiet and ordinary days as much as outbreaks, or it learns that storms always mean severe
weather. This samples candidate dates, counts SPC's filtered storm reports inside the model domain for each 12Z-12Z
day, and fills a stratified quota:

  class  : null (0 reports), low (1-15), mid (16-75)     — big days (> 75) are already well covered
  season : warm (May-Sep) and cool/transition (Oct-Apr), half each
  null days: half where SPC's 1300Z Day 1 had at least a marginal risk in the domain (forecast "busts", the most
             useful quiet days for calibration) and half ordinary quiet days

Days already in presets.json are skipped. The choice is fixed by --seed, so re-running gives the same days.
"""
import argparse, concurrent.futures as cf, datetime as dt, json, os, random, sys
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reports as rp  # noqa: E402

BOX = (-102.0, 28.0, -72.0, 46.0)
OUTLOOK = "https://www.spc.noaa.gov/products/outlook/archive/{y}/day1otlk_{ymd}_1300_cat.nolyr.geojson"


def count(day):
    n = 0
    for k in ("torn", "hail", "wind"):
        rows = rp.fetch(day, k)
        if rows is None:
            return None
        n += sum(1 for r in rows if BOX[0] <= r["lon"] <= BOX[2] and BOX[1] <= r["lat"] <= BOX[3])
    return n


def had_risk(day):
    """True if SPC's 1300Z Day 1 categorical outlook had MRGL or higher touching the domain (None if unknown)."""
    try:
        r = requests.get(OUTLOOK.format(y=day.year, ymd=day.strftime("%Y%m%d")), timeout=40, headers={"User-Agent": "spc-meso-dashboard"})
        if r.status_code != 200:
            return None
        for f in r.json().get("features", []):
            lab = str((f.get("properties") or {}).get("LABEL", "")).upper()
            if lab in ("TSTM", "") or lab.startswith("TST"):
                continue
            g = f.get("geometry") or {}
            polys = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else []
            for poly in polys:
                for ring in poly:
                    if any(BOX[0] <= x <= BOX[2] and BOX[1] <= y <= BOX[3] for x, y in ring):
                        return True
        return False
    except (requests.RequestException, ValueError):
        return None


def season(d):
    return "warm" if 5 <= d.month <= 9 else "cool"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--presets", default="model/presets.json")
    ap.add_argument("--n", type=int, default=36, help="days to add (split evenly over class x season)")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--start", default="2021-03-01")   # RAP on AWS (faster than the NCEI archive)
    ap.add_argument("--end", default="2025-12-31")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    pre = json.load(open(a.presets))
    have = {e["date"] for e in pre["events"]}
    d0, d1 = dt.date.fromisoformat(a.start), dt.date.fromisoformat(a.end)
    days = [d0 + dt.timedelta(days=k) for k in range((d1 - d0).days + 1)]
    random.Random(a.seed).shuffle(days)
    per = max(1, a.n // 6)
    quota = {(c, s): per for c in ("null", "low", "mid") for s in ("warm", "cool")}
    nullq = {s: {True: (per + 1) // 2, False: per // 2} for s in ("warm", "cool")}    # outlooked-but-quiet vs plain quiet
    picked = []
    batch = 48
    for b in range(0, len(days), batch):
        if all(v == 0 for v in quota.values()):
            break
        cand = [d for d in days[b:b + batch] if d.strftime("%Y%m%d") not in have]
        with cf.ThreadPoolExecutor(8) as ex:
            counts = dict(zip(cand, ex.map(count, cand)))
        for d in cand:
            n = counts[d]
            if n is None:
                continue
            c = "null" if n == 0 else "low" if n <= 15 else "mid" if n <= 75 else None
            s = season(d)
            if not c or quota[(c, s)] <= 0:
                continue
            risk = None
            if c == "null":
                risk = had_risk(d)
                if risk is None or nullq[s][risk] <= 0:
                    continue
                nullq[s][risk] -= 1
            quota[(c, s)] -= 1
            picked.append((d, c, s, n, risk))
            print(f"  {d}  {c:4s} {s:4s} {n:3d} reports" + ("" if risk is None else ("  (SPC had MRGL+)" if risk else "  (no SPC risk)")))
    print(f"picked {len(picked)} days; unfilled quota: { {f'{k[0]}/{k[1]}': v for k, v in quota.items() if v} }")
    if a.dry_run or not picked:
        return
    for d, c, s, n, risk in sorted(picked):
        what = {"null": "no severe reports" + (" (SPC had a marginal+ risk)" if risk else ""), "low": f"low-end severe ({n} reports)",
                "mid": f"mid-range severe ({n} reports)"}[c]
        pre["events"].append({"date": d.strftime("%Y%m%d"), "calib": True, "label": f"Calibration day {d:%b} {d.day}, {d.year}",
                              "note": f"Calibration only ({s} season): {what} in the model domain.", "class": c, "season": s})
    with open(a.presets, "w") as f:
        f.write(json.dumps(pre, indent=1, ensure_ascii=False) + "\n")
    print(f"added {len(picked)} calibration days to {a.presets}")


if __name__ == "__main__":
    main()
