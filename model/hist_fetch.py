"""Download analyses for events older than the RAP archive (before May 2012), for "analysis" cases.

  python model/hist_fetch.py --work work --day 20110427 --source ruc     # RUC 20 km hourly analyses (2005 - Apr 2012)
  python model/hist_fetch.py --work work --day 19990503 --source narr    # NARR 32 km 3-hourly analyses (1979 on)

The day is the 12Z-12Z convective day, laid out like a RAP 09Z case (hours 4-27 = valid 13Z to 12Z), so the rest of
the pipeline runs unchanged. These are analyses (what the atmosphere was), not forecasts, and the old models have no
simulated reflectivity, so storms are placed with the observed NEXRAD composite (IEM's N0R mosaic, 5 dBZ steps).
Both facts make these "hindcasts": good for studying an event's environment, not for judging forecast skill, so they
are flagged "analysis" and left out of calibration fitting.

Writes work/case/fXX.grib2 (GRIB1 inside; the reader doesn't mind the name), work/case/radar/rXX_k.png + .wld,
and work/case/run.json.
"""
import argparse, datetime as dt, json, os, sys, time
import requests

S = requests.Session()
S.headers["User-Agent"] = "spc-meso-dashboard-contour-model (GitHub Actions)"
NCEI = "https://www.ncei.noaa.gov/thredds/fileServer"
SRC = {
    "ruc": {"step": 1, "label": "RUC 20 km analysis",
            "urls": [NCEI + "/model-ruc252anl/{ym}/{ymd}/ruc2anl_252_{ymd}_{hh}00_000.grb",
                     NCEI + "/model-ruc252anl/{ym}/{ymd}/ruc2anl_252_{ymd}_{hh}00_000.grb2"]},
    "narr": {"step": 3, "label": "NARR 32 km analysis (3-hourly, interpolated to hourly)",
             "urls": [NCEI + "/model-narr-a-files/{ym}/{ymd}/narr-a_221_{ymd}_{hh}00_000.grb"]},
}
IEM = "https://mesonet.agron.iastate.edu/archive/data/{y}/{m}/{d}/GIS/uscomp/n0r_{stamp}.{ext}"


def get(url, dest, timeout=300):
    for attempt in range(4):
        try:
            with S.get(url, timeout=timeout, stream=True) as r:
                if r.status_code == 404:
                    return 0
                if r.status_code == 200:
                    n = 0
                    with open(dest, "wb") as f:
                        for chunk in r.iter_content(1 << 20):
                            f.write(chunk); n += len(chunk)
                    return n
        except requests.RequestException:
            pass
        time.sleep(3 * (attempt + 1))
    return 0


def radar_frames(valid, out, fh):
    """Up to three N0R mosaics around the hour (:40 before, :00, :20 after), trying nearby minutes when one is missing."""
    got = 0
    for k, center in enumerate((-20, 0, 20)):
        for off in (0, 5, -5, 10, -10):
            t = valid + dt.timedelta(minutes=center + off)
            stamp = t.strftime("%Y%m%d%H%M")
            base = dict(y=t.strftime("%Y"), m=t.strftime("%m"), d=t.strftime("%d"), stamp=stamp)
            png = os.path.join(out, f"r{fh:02d}_{k}.png")
            if get(IEM.format(ext="png", **base), png, 60) and get(IEM.format(ext="wld", **base), png[:-4] + ".wld", 60):
                got += 1
                break
    return got


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default="work")
    ap.add_argument("--day", required=True, help="12Z-12Z convective day, YYYYMMDD")
    ap.add_argument("--source", choices=sorted(SRC), required=True)
    ap.add_argument("--fhours", default="4-27")
    a = ap.parse_args()
    src = SRC[a.source]
    cyc = dt.datetime.strptime(a.day, "%Y%m%d").replace(hour=9)
    f0, f1 = (int(x) for x in a.fhours.split("-"))
    want = list(range(f0, f1 + 1))
    if src["step"] > 1:            # 3-hourly analyses bracketing the hours wanted (interpolated by build_profiles.py)
        want = sorted({fh - (fh + 9) % 3 for fh in want} | {fh - (fh + 9) % 3 + (3 if (fh + 9) % 3 else 0) for fh in want})
    out = os.path.join(a.work, "case"); rad = os.path.join(out, "radar")
    os.makedirs(rad, exist_ok=True)
    got, total = [], 0
    for fh in want:
        v = cyc + dt.timedelta(hours=fh)
        n = 0
        for t in src["urls"]:
            u = t.format(ym=v.strftime("%Y%m"), ymd=v.strftime("%Y%m%d"), hh=v.strftime("%H"))
            n = get(u, os.path.join(out, f"f{fh:02d}.grib2"))
            if n:
                break
        if not n:
            print(f"  f{fh:02d} ({v:%Y-%m-%d %HZ}): not in the NCEI archive, skipping", file=sys.stderr)
            continue
        got.append(fh); total += n
        print(f"  f{fh:02d} ({v:%Y-%m-%d %HZ}): {n / 1e6:.1f} MB")
    radar = {}
    for fh in range(f0, f1 + 1):
        radar[fh] = radar_frames(cyc + dt.timedelta(hours=fh), rad, fh)
    print(f"radar mosaics: {sum(radar.values())} frames for {sum(1 for v in radar.values() if v)} of {len(radar)} hours")
    json.dump({"cycle": cyc.strftime("%Y-%m-%dT%H:00Z"), "source": src["label"], "fhours": got, "mode": "case",
               "analysis": True, "step": src["step"], "out_fhours": list(range(f0, f1 + 1)),
               "radar": "IEM NEXRAD N0R mosaic" if any(radar.values()) else None},
              open(os.path.join(out, "run.json"), "w"))
    print(f"{src['label']} for {a.day}: {len(got)} analyses, {total / 1e6:.0f} MB")
    if len(got) < 2:
        sys.exit(3)


if __name__ == "__main__":
    main()
