"""Fit the contour model's probability calibration (model/config.json → "calibration") to storm reports in saved past cases.

    git fetch origin cases && mkdir -p _cases && git archive FETCH_HEAD | tar -x -C _cases
    python model/fit_calibration.py --cases _cases            # print skill (leave-one-case-out) and the fitted model
    python model/fit_calibration.py --cases _cases --write    # also write it into model/config.json

Model ("ingredients", see model/README.md):
  1. Hourly signal: logistic regression on standardized ingredients at each grid point and hour,
       p_raw = 1 / (1 + exp(−(b + Σ coef_i · (x_i − mu_i) / sd_i)))
     Ingredients per hazard are listed in FEATURES below (the same functions are in model/calib.mjs).
     Every hazard also gets RAP storm coverage (log and linear) and the office checklist's conditional probability.
     L2-regularized (C = 0.05) to keep the coefficients stable on a small number of cases.
  2. Hourly probability  = pmax × (1 − exp(−p_raw / scale))  ("hour" curve)  — report within 40 km (25 mi) within ±30 min
     4-hour / day prob.  = same curve form on the window's highest p_raw ("p4" / "day" curves)
     Any severe          = curves on 1 − Π(1 − p_raw) over the three hazards.
Uses every saved case, including the randomly chosen calibration-only days ("calib": true in model/presets.json).
"""
import argparse, datetime as dt, gzip, json, os
import numpy as np
from scipy.ndimage import distance_transform_edt, uniform_filter
from scipy.optimize import minimize

HZ = ("tor", "hail", "wind")
FEATURES = {
    "tor": ["lcov", "cov", "cond", "l_stpe", "l_scp", "esrh100", "srh1_100", "ebwd10", "lcl_km", "l_mlcape500", "sherbe", "mlcin100"],
    "hail": ["lcov", "cov", "cond", "l_ship", "l_lhp", "l_mucape500", "ebwd10", "lr75", "fzl_kft", "sherbe"],
    "wind": ["lcov", "cov", "cond", "l_dcp", "l_dcape500", "l_mucape500", "shr6_10", "ebwd10", "lr03", "sherbe", "pw", "l_mbcp"],
}
PARAMS = ["mlcape", "mucape", "mlcin", "mllcl", "dcape", "lr03", "lr75", "pw", "shr1", "shr6", "ebwd", "srh1", "esrh", "stpe", "scp", "ship", "dcp", "mbcp", "lhp", "fzl"]


SEASON = ["doy_cos", "doy_sin", "doy_cos_lcov"]          # time of year: cos peaks Jan 1, sin peaks Apr 1; plus a seasonal change in how much coverage counts


def feature(name, p, cov, cond, doy=None):
    L = lambda x: np.log1p(np.clip(x, 0, None))
    sherbe = lambda: np.clip(p["lr03"], 0, None) / 5.2 * (p["ebwd"] * 0.5144) / 27.0
    return {
        "lcov": lambda: np.log(cov + 0.02), "cov": lambda: cov, "cond": lambda: cond,
        "l_stpe": lambda: L(p["stpe"]), "l_scp": lambda: L(p["scp"]), "esrh100": lambda: p["esrh"] / 100, "srh1_100": lambda: p["srh1"] / 100,
        "ebwd10": lambda: p["ebwd"] / 10, "lcl_km": lambda: p["mllcl"] / 1000, "l_mlcape500": lambda: L(p["mlcape"] / 500), "sherbe": sherbe,
        "mlcin100": lambda: np.clip(p["mlcin"], -300, 0) / 100, "l_ship": lambda: L(p["ship"]), "l_lhp": lambda: L(p["lhp"]),
        "l_mucape500": lambda: L(p["mucape"] / 500), "lr75": lambda: p["lr75"], "fzl_kft": lambda: p["fzl"] / 1000, "l_dcp": lambda: L(p["dcp"]),
        "l_dcape500": lambda: L(p["dcape"] / 500), "shr6_10": lambda: p["shr6"] / 10, "lr03": lambda: p["lr03"], "pw": lambda: p["pw"],
        "l_mbcp": lambda: np.log1p(np.abs(p["mbcp"])),
        "doy_cos": lambda: np.broadcast_to(np.cos(2 * np.pi * doy / 365.25), cov.shape),
        "doy_sin": lambda: np.broadcast_to(np.sin(2 * np.pi * doy / 365.25), cov.shape),
        "doy_cos_lcov": lambda: np.cos(2 * np.pi * doy / 365.25) * np.log(cov + 0.02),
    }[name]()


def rd(path, dtype):
    raw = gzip.open(path + ".gz").read() if os.path.exists(path + ".gz") else open(path, "rb").read()
    return np.frombuffer(raw, dtype)


def near(mask, res, km=40.0):
    if not mask.any():
        return mask
    return distance_transform_edt(~mask, sampling=(111.2 * res, 111.2 * res * np.cos(np.radians(37)))) <= km


def load_case(cdir, storm, sub=2):
    m = json.load(open(os.path.join(cdir, "meta.json"))); g = m["grid"]; ny, nx, res = g["nlat"], g["nlon"], g["res"]
    hrs = [f"f{h['fh']:02d}" for h in m["hours"]]; valid = [dt.datetime.fromisoformat(h["valid"].replace("Z", "+00:00")) for h in m["hours"]]
    scale = {p["name"]: p["scale"] for p in m["params"]}
    def i16(n):
        a = np.stack([rd(os.path.join(cdir, h, f"{n}.i16"), np.int16).reshape(ny, nx).astype(np.float32) for h in hrs]); a[a == -32768] = np.nan
        return a / scale.get(n, 1)
    refc = np.stack([rd(os.path.join(cdir, h, "refc.i16"), np.int16).reshape(ny, nx).astype(np.float32) for h in hrs])
    kx, ky = 111.2 * res * np.cos(np.radians(g["lat0"] + (ny - 1) * res / 2)), 111.2 * res
    rx, ry, w = max(1, round(storm["radius_km"] / kx)), max(1, round(storm["radius_km"] / ky)), storm.get("window_h", 1)
    hit = refc >= storm["refc_dbz"]
    size = (2 * ry + 1, 2 * rx + 1)
    norm = uniform_filter(np.ones((ny, nx), np.float32), size=size, mode="constant")      # box mean truncated at the edges, as in calib.mjs
    cov = np.stack([np.clip(uniform_filter(hit[max(0, h - w):h + w + 1].any(0).astype(np.float32), size=size, mode="constant") / norm
                            / storm["frac_full"], 0, 1) for h in range(len(hrs))])
    p = {n: np.nan_to_num(i16(n)) for n in PARAMS}
    doy = np.array([v.timetuple().tm_yday + v.hour / 24 for v in valid], np.float32)[:, None, None]
    s = (slice(None), slice(None, None, sub), slice(None, None, sub))
    reps = json.load(open(os.path.join(cdir, "reports.json"))).get("reports", []) if os.path.exists(os.path.join(cdir, "reports.json")) else []
    out = {"n": len(hrs)}
    for hz in HZ:
        a = np.stack([rd(os.path.join(cdir, h, f"cond_{hz}.u8"), np.uint8).reshape(ny, nx).astype(np.float32) for h in hrs]); a[a == 255] = np.nan
        cond = np.nan_to_num(a / 100.0)
        X = np.stack([feature(f, p, cov, cond, doy)[s] for f in FEATURES[hz] + SEASON], -1)
        out[hz] = X.reshape(-1, X.shape[-1])
    for hz in HZ + ("any",):
        rp = [r for r in reps if (r["type"] == hz if hz != "any" else r["type"] in HZ)]
        for r in rp:
            r["_t"] = dt.datetime.fromisoformat(r["time"].replace("Z", "+00:00"))
        def mask(sel):
            mk = np.zeros((ny, nx), bool)
            for r in sel:
                i, j = round((r["lat"] - g["lat0"]) / res), round((r["lon"] - g["lon0"]) / res)
                if 0 <= i < ny and 0 <= j < nx:
                    mk[i, j] = True
            return near(mk, res)
        out["oh_" + hz] = np.stack([mask([r for r in rp if abs((r["_t"] - v).total_seconds()) <= 1800]) for v in valid])[s]
        out["od_" + hz] = mask(rp)[::sub, ::sub]
    return out


def sat(q, c):
    return c[0] * (1 - np.exp(-q / c[1]))


def fit_sat(x, y):
    b = np.minimum((np.clip(x, 0, 1) * 1000).astype(int), 1000); cnt = np.bincount(b, minlength=1001); hit = np.bincount(b, weights=y, minlength=1001)
    xs = (np.arange(1001) + .5) / 1000; nz = cnt > 0; xs, cnt, hit = xs[nz], cnt[nz], hit[nz]
    def nll(t):
        pr = np.clip(sat(xs, (1 / (1 + np.exp(-t[0])), np.exp(t[1]))), 1e-6, 1 - 1e-6)
        return -(hit * np.log(pr) + (cnt - hit) * np.log(1 - pr)).sum()
    r = minimize(nll, [0.0, np.log(0.05)], method="Nelder-Mead")
    return 1 / (1 + np.exp(-r.x[0])), float(np.exp(r.x[1]))


def cols(hz, season):
    return len(FEATURES[hz]) + (len(SEASON) if season else 0)


def fit_logit(X, y, C=0.05):
    from sklearn.linear_model import LogisticRegression
    mu, sd = X.mean(0), X.std(0) + 1e-6
    lr = LogisticRegression(C=C, max_iter=3000).fit((X - mu) / sd, y)
    return {"mu": mu, "sd": sd, "coef": lr.coef_[0], "b": float(lr.intercept_[0])}


def praw(m, X):
    return 1 / (1 + np.exp(-(m["b"] + ((X - m["mu"]) / m["sd"]) @ m["coef"])))


def windows(n, kind):
    return [list(range(s, s + 4)) for s in range(0, n - 3, 4)] if kind == "p4" else [list(range(n))]


def fit_all(cases, season, only=None):
    """season: set of hazards that use the time-of-year terms; only: fit just this hazard (faster checks)."""
    M = {}
    raw = []
    hzs = [only] if only else list(HZ)
    for hz in hzs:
        k = cols(hz, hz in season)
        X = np.concatenate([c[hz][:, :k] for c in cases]); y = np.concatenate([c["oh_" + hz].ravel() for c in cases]).astype(float)
        M[hz] = fit_logit(X, y); M[hz]["k"] = k
    if only:
        r = [praw(M[only], c[only][:, :M[only]["k"]]).reshape(c["n"], -1) for c in cases]
        xs = np.concatenate([a.max(0) for a in r]); ys = np.concatenate([c["od_" + only].ravel() for c in cases]).astype(float)
        return M, {only: {"day": fit_sat(xs, ys)}}
    for c in cases:
        r = {hz: praw(M[hz], c[hz][:, :M[hz]["k"]]).reshape(c["n"], -1) for hz in HZ}
        r["any"] = 1 - (1 - r["tor"]) * (1 - r["hail"]) * (1 - r["wind"])
        raw.append(r)
    cal = {}
    for hz in HZ + ("any",):
        cal[hz] = {}
        cal[hz]["hour"] = fit_sat(np.concatenate([r[hz].ravel() for r in raw]), np.concatenate([c["oh_" + hz].reshape(c["n"], -1).ravel() for c in cases]).astype(float))
        for kind in ("p4", "day"):
            xs, ys = [], []
            for r, c in zip(raw, cases):
                oh = c["oh_" + hz].reshape(c["n"], -1)
                for w in windows(c["n"], kind):
                    xs.append(r[hz][w].max(0)); ys.append(oh[w].any(0) if kind == "p4" else c["od_" + hz].ravel())
            cal[hz][kind] = fit_sat(np.concatenate(xs), np.concatenate(ys).astype(float))
    return M, cal


def predict_day(M, cal, c, hz):
    if hz != "any":
        return sat(praw(M[hz], c[hz][:, :M[hz]["k"]]).reshape(c["n"], -1).max(0), cal[hz]["day"])
    r = {h: praw(M[h], c[h][:, :M[h]["k"]]).reshape(c["n"], -1) for h in HZ}
    q = 1 - (1 - r["tor"]) * (1 - r["hail"]) * (1 - r["wind"])
    return sat(q.max(0), cal[hz]["day"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", required=True)
    ap.add_argument("--config", default="model/config.json")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--no-season", action="store_true", help="leave out the time-of-year terms")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    ids = sorted(d for d in os.listdir(a.cases) if os.path.exists(os.path.join(a.cases, d, "meta.json"))
                 and not json.load(open(os.path.join(a.cases, d, "meta.json"))).get("analysis"))   # hindcasts (old analyses + observed radar) aren't forecasts
    cases = [load_case(os.path.join(a.cases, d), cfg["storm"]) for d in ids]
    print(f"{len(ids)} saved cases")

    def loo(hz, season):                           # leave-one-case-out Brier skill for the 13Z-12Z day
        pr, ob = [], []
        for k in range(len(cases)):
            tr = cases[:k] + cases[k + 1:]
            M, cal = fit_all(tr, season, only=None if hz == "any" else hz)
            pr.append(predict_day(M, cal, cases[k], hz)); ob.append(cases[k]["od_" + hz].ravel())
        p, o = np.concatenate(pr), np.concatenate(ob).astype(float)
        return 1 - np.mean((p - o) ** 2) / np.mean((o.mean() - o) ** 2), [x.max() for x in pr]
    season = set()
    for hz in HZ:                                  # keep the time-of-year terms only where they improve the fair test
        if a.no_season:
            b0, mx = loo(hz, set()); print(f"{hz:4s} day: leave-one-case-out Brier skill {b0:+.3f}"); continue
        b0, _ = loo(hz, set()); b1, _ = loo(hz, {hz})
        if b1 > b0:
            season.add(hz)
        print(f"{hz:4s} day: leave-one-case-out Brier skill {b0:+.3f} without season, {b1:+.3f} with → {'season' if hz in season else 'no season'}")
    ba, mx = loo("any", season)
    print(f"any  day: leave-one-case-out Brier skill {ba:+.3f}")
    M, cal = fit_all(cases, season)
    model = {"type": "ingredients", "fitted": f"{dt.date.today().isoformat()} · {len(ids)} saved cases"}
    for hz in HZ:
        model[hz] = {"features": FEATURES[hz] + (SEASON if hz in season else []), "mu": [round(float(v), 5) for v in M[hz]["mu"]], "sd": [round(float(v), 5) for v in M[hz]["sd"]],
                     "coef": [round(float(v), 5) for v in M[hz]["coef"]], "b": round(M[hz]["b"], 5)}
    for hz in HZ + ("any",):
        model.setdefault(hz, {}).update({k: {"pmax": round(v[0], 4), "scale": round(v[1], 5)} for k, v in cal[hz].items()})
    for hz in HZ:
        print(hz, "coefficients:", dict(zip(model[hz]["features"], model[hz]["coef"])))
    if a.write:
        model["_about"] = cfg.get("calibration", {}).get("_about", "")
        cfg = json.load(open(a.config))          # re-read: only the calibration changes (the fit can take a while)
        cfg["calibration"] = model
        json.dump(cfg, open(a.config, "w"), indent=1, ensure_ascii=False)
        print("written to", a.config)


if __name__ == "__main__":
    main()
