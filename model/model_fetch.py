"""Download the latest run of another forecast model for the contour model (the RAP keeps model/rap_fetch.py).

  python model/model_fetch.py --config model/config.json --work work --model hrrr
  python model/model_fetch.py --config model/config.json --work work --model refs --member m001
  python model/model_fetch.py --config model/config.json --work work --model euro

Models are described in config.json → "models". NCEP models (HRRR, RRFS, REFS members) are read with each file's .idx
inventory and HTTP byte ranges, from AWS first and NOMADS second (NOMADS is throttled to stay under its request limit).
ECMWF open data uses its JSON .index files the same way. Several files per forecast hour (e.g. HRRR pressure-level +
surface files) are joined into one work/hourly/fXX.grib2. Writes work/hourly/run.json for build_profiles.py.
"""
import argparse, concurrent.futures as cf, datetime as dt, json, os, re, sys, time
import requests

S = requests.Session()
S.headers["User-Agent"] = "spc-meso-dashboard-contour-model (GitHub Actions)"
WANT = {
    "pl": [re.compile(r"^(HGT|TMP|RH|DPT|SPFH|UGRD|VGRD):\d+ mb$")],
    "sfc": [re.compile(r"^(PRES|HGT):surface$"), re.compile(r"^(TMP|DPT|RH|SPFH):2 m above ground$"),
            re.compile(r"^(UGRD|VGRD):10 m above ground$"), re.compile(r"^REFC:entire atmosphere")],
}
WANT["all"] = WANT["pl"] + WANT["sfc"]
EC_PL = {"gh", "t", "r", "u", "v"}
EC_SFC = {"sp", "2t", "2d", "10u", "10v", "tp"}
_nomads_hits = []


def throttle(url):
    """NOMADS blocks clients that make more than ~120 requests a minute: stay under 90."""
    if "nomads.ncep.noaa.gov" not in url:
        return
    now = time.time()
    while _nomads_hits and now - _nomads_hits[0] > 60:
        _nomads_hits.pop(0)
    if len(_nomads_hits) >= 90:
        time.sleep(60 - (now - _nomads_hits[0]) + 0.5)
    _nomads_hits.append(time.time())


def get(url, **kw):
    throttle(url)
    return S.get(url, **kw)


def fmt(tmpl, cyc, fh, member=""):
    return tmpl.format(ymd=cyc.strftime("%Y%m%d"), hh=cyc.strftime("%H"), fh2=f"{fh:02d}", fh3=f"{fh:03d}", mem=member,
                       step=fh)


def idx_ncep(url):
    try:
        r = get(url + ".idx", timeout=30)
    except requests.RequestException:
        return None
    if r.status_code != 200 or not r.text.strip():
        return None
    rows = []
    for line in r.text.strip().splitlines():
        p = line.split(":")
        if len(p) >= 6 and p[1].isdigit():
            rows.append((int(p[1]), f"{p[3]}:{p[4]}"))
    return rows


def ranges_ncep(rows, kind, gap=1 << 20):
    pats = WANT[kind]
    out = []
    for i, (start, key) in enumerate(rows):
        if any(w.search(key) for w in pats):
            end = rows[i + 1][0] - 1 if i + 1 < len(rows) else None
            if out and out[-1][1] is not None and start - out[-1][1] <= gap:
                out[-1] = (out[-1][0], end)          # merge neighbours (small gaps are cheaper than extra requests)
            else:
                out.append((start, end))
    return out


def idx_ecmwf(url):
    """ECMWF open-data .index: one JSON object per GRIB message with _offset and _length."""
    try:
        r = get(url.rsplit(".", 1)[0] + ".index", timeout=30)
    except requests.RequestException:
        return None
    if r.status_code != 200:
        return None
    rows = []
    for line in r.text.splitlines():
        try:
            rows.append(json.loads(line))
        except ValueError:
            pass
    return rows or None


def ranges_ecmwf(rows, step):
    out = []
    for m in sorted(rows, key=lambda m: m["_offset"]):
        p, lt = m.get("param"), m.get("levtype")
        ok = (lt == "pl" and p in EC_PL) or (lt == "sfc" and (p in EC_SFC or (p == "z" and step == 0)))
        if not ok:
            continue
        s, e = m["_offset"], m["_offset"] + m["_length"] - 1
        if out and s - out[-1][1] <= (1 << 19):
            out[-1] = (out[-1][0], e)
        else:
            out.append((s, e))
    return out


def fetch_ranges(url, rngs, fobj):
    def one(r):
        hdr = {"Range": f"bytes={r[0]}-{'' if r[1] is None else r[1]}"}
        for attempt in range(4):
            try:
                resp = get(url, headers=hdr, timeout=180)
                if resp.status_code in (200, 206):
                    return resp.content
            except requests.RequestException:
                pass
            time.sleep(2 * (attempt + 1))
        raise RuntimeError(f"range {r} failed for {url}")
    workers = 3 if "nomads" in url else 8
    with cf.ThreadPoolExecutor(workers) as ex:
        parts = list(ex.map(one, rngs))
    n = 0
    for p in parts:
        fobj.write(p); n += len(p)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="model/config.json")
    ap.add_argument("--work", default="work")
    ap.add_argument("--model", required=True)
    ap.add_argument("--member", default="")
    ap.add_argument("--cycle", help="YYYYMMDDHH (default: latest complete)")
    ap.add_argument("--probe", action="store_true", help="only print the latest complete cycle (YYYYMMDDHH) and stop")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    M = cfg["models"][a.model]
    ec = M.get("type") == "ecmwf"
    fhs = list(range(M["fhours"][0], M["fhours"][1] + 1, M.get("step", 1)))
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None, minute=0, second=0, microsecond=0)
    every = M.get("every_h", 1)
    if a.cycle:
        cands = [dt.datetime.strptime(a.cycle, "%Y%m%d%H")]
    else:
        cands = [now - dt.timedelta(hours=k) for k in range(0, M.get("search_h", 8) + 1)]
        cands = [c for c in cands if c.hour % every == 0 and (not M.get("cycles") or c.hour in M["cycles"])]
    def files_for(c):                   # ECMWF's 06/18Z runs are the "scda" stream
        return M.get("files_06_18") if c.hour in (6, 18) and M.get("files_06_18") else M["files"]

    def probe(base, cyc):
        u = f"{base}/" + fmt(files_for(cyc)[0]["tmpl"], cyc, fhs[-1], a.member)
        return idx_ecmwf(u) if ec else idx_ncep(u)

    cyc = base = None
    for c in cands:
        for b in M["bases"]:
            if probe(b, c):
                cyc, base = c, b
                break
        if cyc:
            break
    if not cyc:
        print(f"No complete {a.model} cycle found yet", file=sys.stderr)
        sys.exit(3)
    if a.probe:
        print(cyc.strftime("%Y%m%d%H"))
        return
    out = os.path.join(a.work, "hourly")
    os.makedirs(out, exist_ok=True)
    got, total = [], 0
    for fh in fhs:
        dest = os.path.join(out, f"f{fh:02d}.grib2")
        n = 0
        with open(dest, "wb") as f:
            for spec in files_for(cyc):
                url = f"{base}/" + fmt(spec["tmpl"], cyc, fh, a.member)
                if ec:
                    rows = idx_ecmwf(url)
                    rng = ranges_ecmwf(rows, fh) if rows else None
                else:
                    rows = idx_ncep(url)
                    rng = ranges_ncep(rows, spec.get("want", "all")) if rows else None
                if not rng:
                    n = 0
                    break
                n += fetch_ranges(url, rng, f)
        if not n:
            os.remove(dest)
            print(f"  f{fh:02d}: not available, skipping", file=sys.stderr)
            continue
        got.append(fh); total += n
        print(f"  f{fh:02d}: {n / 1e6:.1f} MB")
    label = M["label"] + (f" {a.member}" if a.member else "")
    json.dump({"cycle": cyc.strftime("%Y-%m-%dT%H:00Z"), "source": base, "fhours": got, "mode": "hourly", "model": a.model,
               "model_label": label, "member": a.member, "step": M.get("step", 1), "out_fhours": list(range(fhs[0], fhs[-1] + 1)),
               "native_km": M.get("native_km", 13), "prefilter_km": M.get("prefilter_km", 0), "refc_kind": M.get("refc_kind", "model")},
              open(os.path.join(out, "run.json"), "w"))
    print(f"{label} {cyc:%Y-%m-%d %HZ} from {base}: {len(got)} hours, {total / 1e6:.0f} MB")
    if len(got) < 2:
        sys.exit(3)


if __name__ == "__main__":
    main()
