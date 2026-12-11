"""Decode the downloaded RAP GRIB2 files and interpolate them to the model's regular
lat/lon grid, writing one compact Float32 profile file per forecast hour for run_model.mjs.

  python model/build_profiles.py --config model/config.json --work work --mode hourly
"""
import argparse, json, os, sys
import numpy as np
import pygrib
import pyproj
from scipy.ndimage import map_coordinates

# GRIB2 (discipline, category, number) → name
PARAMS = {(0, 0, 0): "TMP", (0, 0, 6): "DPT", (0, 1, 1): "RH", (0, 1, 0): "SPFH", (0, 3, 5): "HGT",
          (0, 2, 2): "UGRD", (0, 2, 3): "VGRD", (0, 3, 0): "PRES", (0, 16, 196): "REFC"}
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


def read(path):
    fields, geo = {}, None
    for m in pygrib.open(path):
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
            geo = {"proj": m.projparams, "lats": lats, "lons": lons}
        fields[name] = np.asarray(m.values, dtype=np.float64)
    return fields, geo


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
    hours = []
    for fh in run["fhours"]:
        path = os.path.join(wd, f"f{fh:02d}.grib2")
        if not os.path.exists(path):
            continue
        F, geo = read(path)
        if coords is None:
            coords = index_coords(geo, tlat, tlon)
        samp = lambda arr: map_coordinates(arr, coords, order=1, mode="nearest").astype(np.float32)
        nan = np.full((len(tlat), len(tlon)), np.nan, np.float32)
        g = lambda k: samp(F[k]) if k in F else nan
        out = {
            "psfc": g("PRES@sfc") / 100.0, "zsfc": g("HGT@sfc"), "t2": g("TMP@2m") - 273.15,
            "u10": g("UGRD@10m"), "v10": g("VGRD@10m"), "refc": g("REFC@col"),
        }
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
            out[f"u{L}"] = g(f"UGRD@{L}")
            out[f"v{L}"] = g(f"VGRD@{L}")
        with open(os.path.join(wd, f"f{fh:02d}.prof.bin"), "wb") as f:
            for n in names:
                f.write(np.ascontiguousarray(out[n], dtype=np.float32).tobytes())
        hours.append(fh)
        print(f"  f{fh:02d}: {len(F)} fields → {len(tlat)}x{len(tlon)} grid")
    meta = {"cycle": run["cycle"], "mode": a.mode, "fhours": hours, "names": names, "levels": LEVELS,
            "nlat": len(tlat), "nlon": len(tlon), "lat0": float(tlat[0]), "lon0": float(tlon[0]), "res": cfg["domain"]["res"]}
    json.dump(meta, open(os.path.join(wd, "profiles.json"), "w"))
    if not hours:
        sys.exit(3)


if __name__ == "__main__":
    main()
