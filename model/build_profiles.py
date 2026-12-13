"""Decode the downloaded RAP GRIB2 files and interpolate them to the model's regular
lat/lon grid, writing one compact Float32 profile file per forecast hour for run_model.mjs.

  python model/build_profiles.py --config model/config.json --work work --mode hourly

Also reads the GRIB1 analyses that model/hist_fetch.py downloads for older events (RUC 20 km, NARR 32 km):
missing pressure levels are filled in log-pressure, 3-hourly analyses are interpolated to hourly, and
composite reflectivity comes from the observed NEXRAD mosaic (work/case/radar) when the files have none.
"""
import argparse, json, os, sys
import numpy as np
import pygrib
import pyproj
from scipy.ndimage import map_coordinates

# GRIB2 (discipline, category, number) → name
PARAMS = {(0, 0, 0): "TMP", (0, 0, 6): "DPT", (0, 1, 1): "RH", (0, 1, 0): "SPFH", (0, 3, 5): "HGT",
          (0, 2, 2): "UGRD", (0, 2, 3): "VGRD", (0, 3, 0): "PRES", (0, 16, 196): "REFC"}
# GRIB1 parameter numbers (NCEP table 2; NARR's table 131 uses the same numbers for these)
PARAMS1 = {11: "TMP", 17: "DPT", 52: "RH", 51: "SPFH", 7: "HGT", 33: "UGRD", 34: "VGRD", 1: "PRES", 212: "REFC"}
LEVELS = list(range(1000, 99, -25))


def td_from(t_k, rh=None, q=None, p_hpa=None):
    """Dew point (°C) from RH (%) or specific humidity (kg/kg)."""
    if rh is not None:
        tc = t_k - 273.15
        l = np.log(np.clip(rh, 1, 100) / 100) + 17.67 * tc / (tc + 243.5)
        return 243.5 * l / (17.67 - l)
    e = q * p_hpa / (0.622 + 0.378 * q)
    l = np.log(np.maximum(e, 1e-3) / 6.112)
    return 243.5 * l / (17.67 - l)


def level_of(m):
    """(kind, value) using eccodes' typeOfLevel names (code-table numbers come back as abbreviations)."""
    tol = str(m["typeOfLevel"])
    val = None
    if not m.is_missing("scaledValueOfFirstFixedSurface"):
        val = m["scaledValueOfFirstFixedSurface"] / 10 ** m["scaleFactorOfFirstFixedSurface"]
    if tol.startswith("isobaric"):
        return "pl", val / 100.0 if val is not None else float(m["level"])     # Pa → hPa
    if tol == "surface":
        return "sfc", None
    if tol == "heightAboveGround":
        return "hag", val if val is not None else float(m["level"])
    return "col", None


def level_of1(m):
    """GRIB1 level (eccodes gives typeOfLevel names; isobaric levels are already in hPa)."""
    t = str(m["typeOfLevel"])
    if t in ("isobaricInhPa", "isobaric"):
        return "pl", float(m["level"])
    if t == "surface":
        return "sfc", None
    if t == "heightAboveGround":
        return "hag", float(m["level"])
    if t in ("entireAtmosphere", "atmosphere"):
        return "col", None
    return "other", None


def read(path):
    fields, geo = {}, None
    for m in pygrib.open(path):
        if m["edition"] == 1:
            key = PARAMS1.get(m["indicatorOfParameter"])
            if not key:
                continue
            kind, lv = level_of1(m)
        else:
            key = PARAMS.get((m["discipline"], m["parameterCategory"], m["parameterNumber"]))
            if not key:
                continue
            kind, lv = level_of(m)
        if key == "REFC":
            name = "REFC@col"
        elif kind == "pl":
            name = f"{key}@{int(round(lv))}"
        elif kind == "sfc":
            name = f"{key}@sfc"
        elif kind == "hag":
            name = f"{key}@{int(round(lv))}m"
        else:
            continue
        if geo is None:
            lats, lons = m.latlons()
            geo = {"proj": m.projparams, "lats": lats, "lons": lons, "rot": None}
            try:     # winds relative to a Lambert conformal grid → rotate to earth-relative after sampling
                if str(m["gridType"]) == "lambert" and int(m["uvRelativeToGrid"]) == 1:
                    p1, p2 = np.radians(float(m["Latin1InDegrees"])), np.radians(float(m["Latin2InDegrees"]))
                    cone = np.sin(p1) if abs(p1 - p2) < 1e-6 else \
                        np.log(np.cos(p1) / np.cos(p2)) / np.log(np.tan(np.pi / 4 + p2 / 2) / np.tan(np.pi / 4 + p1 / 2))
                    geo["rot"] = (float(cone), float(m["LoVInDegrees"]))
            except Exception:
                pass
        vals = m.values
        fields[name] = np.ma.filled(vals.astype(np.float64), np.nan) if np.ma.isMaskedArray(vals) else np.asarray(vals, dtype=np.float64)
    return fields, geo


def fill_levels(F, levels):
    """Fill pressure levels a model doesn't output (NARR skips 675, 625, ... hPa) linearly in log-pressure."""
    for v in ("HGT", "TMP", "DPT", "RH", "SPFH", "UGRD", "VGRD"):
        have = [L for L in levels if f"{v}@{L}" in F]
        if len(have) < 2 or len(have) == len(levels):
            continue
        for L in levels:
            if f"{v}@{L}" in F:
                continue
            lo = [h for h in have if h > L]; hi = [h for h in have if h < L]
            if not lo or not hi:
                continue
            a, b = min(lo), max(hi)            # nearest level below (higher pressure) and above
            w = (np.log(a) - np.log(L)) / (np.log(a) - np.log(b))
            F[f"{v}@{L}"] = (1 - w) * F[f"{v}@{a}"] + w * F[f"{v}@{b}"]


def radar_refc(rdir, fh, tlat, tlon, res):
    """Composite reflectivity on the model grid from IEM's N0R mosaics around this hour (max over frames).
    Each cell takes the strongest echo in it; a cell counts as ≥ 35 dBZ only if at least 4 pixels (~4-16 km²) are."""
    try:
        from PIL import Image
    except ImportError:
        return None
    out = None
    for k in range(3):
        png = os.path.join(rdir, f"r{fh:02d}_{k}.png"); wld = png[:-4] + ".wld"
        if not (os.path.exists(png) and os.path.exists(wld)):
            continue
        try:
            idx = np.array(Image.open(png))
            dx, _, _, dy, ulx, uly = [float(x) for x in open(wld).read().split()[:6]]
        except Exception:
            continue
        if idx.ndim != 2:
            continue
        dbz = np.where(idx > 0, (idx.astype(np.float32) - 7) * 5, np.nan)       # N0R index → dBZ (index 7 = 0 dBZ, 5 dBZ steps)
        ny, nx = dbz.shape
        lon = ulx + dx * np.arange(nx); lat = uly + dy * np.arange(ny)
        ci = np.floor((lon - (tlon[0] - res / 2)) / res).astype(int)
        ri = np.floor((lat - (tlat[0] - res / 2)) / res).astype(int)
        okc = (ci >= 0) & (ci < len(tlon)); okr = (ri >= 0) & (ri < len(tlat))
        sub = dbz[np.ix_(okr, okc)]
        R, C = np.meshgrid(ri[okr], ci[okc], indexing="ij")
        cell = (R * len(tlon) + C).ravel(); val = sub.ravel()
        good = np.isfinite(val)
        if not good.any():
            continue
        n = len(tlat) * len(tlon)
        mx = np.full(n, -np.inf); np.maximum.at(mx, cell[good], val[good])
        strong = np.bincount(cell[good & (val >= 35)], minlength=n)
        mx = np.where(np.isfinite(mx), mx, np.nan)
        mx = np.where((mx >= 35) & (strong < 4), 30.0, mx)
        f = np.maximum(mx, 0).reshape(len(tlat), len(tlon)).astype(np.float32)
        out = f if out is None else np.fmax(out, f)
    return out


def target_grid(dom):
    lats = np.arange(dom["lat0"], dom["lat1"] + 1e-9, dom["res"])
    lons = np.arange(dom["lon0"], dom["lon1"] + 1e-9, dom["res"])
    return lats, lons


def index_coords(geo, tlat, tlon):
    """Fractional (row, col) in the native grid for each target lat/lon."""
    proj = pyproj.Proj(geo["proj"])
    X, Y = proj(geo["lons"], geo["lats"])
    x0, y0 = X[0, 0], Y[0, 0]
    dx, dy = X[0, 1] - X[0, 0], Y[1, 0] - Y[0, 0]
    LON, LAT = np.meshgrid(tlon, tlat)
    xt, yt = proj(LON, LAT)
    return np.array([(yt - y0) / dy, (xt - x0) / dx])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="model/config.json")
    ap.add_argument("--work", default="work")
    ap.add_argument("--mode", choices=["hourly", "daily", "case"], default="hourly")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    wd = os.path.join(a.work, a.mode)
    run = json.load(open(os.path.join(wd, "run.json")))
    tlat, tlon = target_grid(cfg["domain"])
    coords = None
    names = ["psfc", "zsfc", "t2", "td2", "u10", "v10", "refc"] + [f"{v}{L}" for L in LEVELS for v in ("z", "t", "td", "u", "v")]
    hours, store = [], {}

    def write(fh, out):
        with open(os.path.join(wd, f"f{fh:02d}.prof.bin"), "wb") as f:
            for n in names:
                f.write(np.ascontiguousarray(out[n], dtype=np.float32).tobytes())
        hours.append(fh)

    for fh in run["fhours"]:
        path = os.path.join(wd, f"f{fh:02d}.grib2")
        if not os.path.exists(path):
            continue
        F, geo = read(path)
        fill_levels(F, LEVELS)
        if coords is None:
            coords = index_coords(geo, tlat, tlon)
            rot = None
            if geo.get("rot"):
                cone, lov = geo["rot"]
                ang = np.radians(cone * (((np.meshgrid(tlon, tlat)[0] - lov) + 180) % 360 - 180))
                rot = (np.cos(ang).astype(np.float32), np.sin(ang).astype(np.float32))
        samp = lambda arr: map_coordinates(arr, coords, order=1, mode="nearest").astype(np.float32)
        nan = np.full((len(tlat), len(tlon)), np.nan, np.float32)
        g = lambda k: samp(F[k]) if k in F else nan

        def wind(uk, vk):
            u, v = g(uk), g(vk)
            if rot is None:
                return u, v
            c, s_ = rot
            return c * u + s_ * v, -s_ * u + c * v
        out = {
            "psfc": g("PRES@sfc") / 100.0, "zsfc": g("HGT@sfc"), "t2": g("TMP@2m") - 273.15,
            "refc": g("REFC@col"),
        }
        out["u10"], out["v10"] = wind("UGRD@10m", "VGRD@10m")
        if "DPT@2m" in F:
            out["td2"] = g("DPT@2m") - 273.15
        elif "RH@2m" in F:
            out["td2"] = td_from(g("TMP@2m"), rh=g("RH@2m")).astype(np.float32)
        else:
            out["td2"] = td_from(g("TMP@2m"), q=g("SPFH@2m"), p_hpa=out["psfc"]).astype(np.float32)
        for L in LEVELS:
            t = g(f"TMP@{L}")
            out[f"z{L}"] = g(f"HGT@{L}")
            out[f"t{L}"] = t - 273.15
            if f"DPT@{L}" in F:
                out[f"td{L}"] = g(f"DPT@{L}") - 273.15
            elif f"RH@{L}" in F:
                out[f"td{L}"] = td_from(t, rh=g(f"RH@{L}")).astype(np.float32)
            else:
                out[f"td{L}"] = td_from(t, q=g(f"SPFH@{L}"), p_hpa=float(L)).astype(np.float32)
            out[f"u{L}"], out[f"v{L}"] = wind(f"UGRD@{L}", f"VGRD@{L}")
        if run.get("analysis") and run.get("step", 1) > 1:
            store[fh] = out                  # 3-hourly: interpolated below
        else:
            if run.get("analysis"):
                rr = radar_refc(os.path.join(wd, "radar"), fh, tlat, tlon, cfg["domain"]["res"])
                out["refc"] = rr if rr is not None else nan
            write(fh, out)
        print(f"  f{fh:02d}: {len(F)} fields → {len(tlat)}x{len(tlon)} grid")
    if store:                        # 3-hourly analyses (NARR): interpolate to hourly, reflectivity from radar
        have = sorted(store)
        rdir = os.path.join(wd, "radar")
        for fh in run.get("out_fhours", have):
            lo = [h for h in have if h <= fh]; hi = [h for h in have if h >= fh]
            if not lo or not hi:
                continue
            a0, b0 = lo[-1], hi[0]
            if b0 - a0 > 6:
                continue                     # don't bridge long gaps in the archive
            w = 0.0 if a0 == b0 else (fh - a0) / (b0 - a0)
            out = {n: (store[a0][n] if w == 0 else ((1 - w) * store[a0][n] + w * store[b0][n]).astype(np.float32)) for n in names}
            rr = radar_refc(rdir, fh, tlat, tlon, cfg["domain"]["res"])
            out["refc"] = rr if rr is not None else np.full((len(tlat), len(tlon)), np.nan, np.float32)
            write(fh, out)
            print(f"  f{fh:02d}: {'analysis' if w == 0 else f'interpolated {a0:02d}-{b0:02d}'}, radar {'yes' if rr is not None else 'missing'}")
    meta = {"cycle": run["cycle"], "mode": a.mode, "fhours": hours, "names": names, "levels": LEVELS,
            "nlat": len(tlat), "nlon": len(tlon), "lat0": float(tlat[0]), "lon0": float(tlon[0]), "res": cfg["domain"]["res"],
            "source": run.get("source") or "RAP", "analysis": bool(run.get("analysis")), "radar": run.get("radar")}
    json.dump(meta, open(os.path.join(wd, "profiles.json"), "w"))
    if not hours:
        sys.exit(3)


if __name__ == "__main__":
    main()
