"""Download the RAP fields the contour model needs, using each file's .idx inventory
and HTTP byte ranges (only ~15% of each file is transferred).

  python model/rap_fetch.py --config model/config.json --work work --mode hourly
  python model/rap_fetch.py --config model/config.json --work work --mode daily --date 20261211

Writes work/<mode>/fXX.grib2 and work/<mode>/run.json.
"""
import argparse, concurrent.futures as cf, datetime as dt, json, os, re, sys, time
import requests

WANT = [
    re.compile(r"^(HGT|TMP|RH|DPT|SPFH|UGRD|VGRD):\d+ mb$"),
    re.compile(r"^(PRES|HGT):surface$"),
    re.compile(r"^(TMP|DPT|RH|SPFH):2 m above ground$"),
    re.compile(r"^(UGRD|VGRD):10 m above ground$"),
    re.compile(r"^REFC:entire atmosphere"),
]
S = requests.Session()
S.headers["User-Agent"] = "spc-meso-dashboard-contour-model (GitHub Actions)"


def url_for(base, tmpl, cyc, fh):
    return f"{base}/" + tmpl.format(ymd=cyc.strftime("%Y%m%d"), hh=cyc.strftime("%H"), fh=f"{fh:02d}")


def get_idx(url):
    try:
        r = S.get(url + ".idx", timeout=30)
    except requests.RequestException:
        return None
    if r.status_code != 200 or not r.text.strip():
        return None
    rows = []
    for line in r.text.strip().splitlines():
        p = line.split(":")
        if len(p) < 6:
            continue
        rows.append((int(p[1]), f"{p[3]}:{p[4]}"))
    return rows


def ranges_for(rows):
    out = []
    for i, (start, key) in enumerate(rows):
        if any(w.search(key) for w in WANT):
            end = rows[i + 1][0] - 1 if i + 1 < len(rows) else None
            if out and out[-1][1] is not None and out[-1][1] + 1 == start:
                out[-1] = (out[-1][0], end)          # merge contiguous messages
            else:
                out.append((start, end))
    return out


def fetch_ranges(url, rngs, dest):
    def one(r):
        hdr = {"Range": f"bytes={r[0]}-{'' if r[1] is None else r[1]}"}
        for attempt in range(4):
            try:
                resp = S.get(url, headers=hdr, timeout=120)
                if resp.status_code in (200, 206):
                    return resp.content
            except requests.RequestException:
                pass
            time.sleep(2 * (attempt + 1))
        raise RuntimeError(f"range {r} failed for {url}")
    with cf.ThreadPoolExecutor(8) as ex:
        parts = list(ex.map(one, rngs))
    with open(dest, "wb") as f:
        for p in parts:
            f.write(p)
    return sum(len(p) for p in parts)


def find_cycle(cfg, need_fh, now, cycles=None):
    """Most recent cycle whose last needed forecast hour is posted (AWS first, then NOMADS)."""
    src = cfg["source"]
    cands = cycles or [now.replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=k) for k in range(0, 7)]
    for cyc in cands:
        for base in (src["aws"], src["nomads"]):
            if get_idx(url_for(base, src["file"], cyc, need_fh)):
                return cyc, base
    return None, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="model/config.json")
    ap.add_argument("--work", default="work")
    ap.add_argument("--mode", choices=["hourly", "daily"], default="hourly")
    ap.add_argument("--date", help="daily mode: YYYYMMDD of the 09Z cycle (default today UTC)")
    ap.add_argument("--base", help="override data source (testing)")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    if a.base:
        cfg["source"]["aws"] = cfg["source"]["nomads"] = a.base
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    if a.mode == "hourly":
        fhs = cfg["hourly"]["fhours"]
        cyc, base = find_cycle(cfg, max(fhs), now)
    else:
        d = cfg["daily"]
        day = dt.datetime.strptime(a.date, "%Y%m%d") if a.date else now.replace(hour=0, minute=0, second=0, microsecond=0)
        fhs = list(range(d["fstart"], d["fend"] + 1))
        cyc, base = find_cycle(cfg, max(fhs), now, [day.replace(hour=d["cycle"])])
    if not cyc:
        print("No complete RAP cycle found yet", file=sys.stderr)
        sys.exit(3)
    out = os.path.join(a.work, a.mode)
    os.makedirs(out, exist_ok=True)
    total = 0
    got = []
    for fh in fhs:
        url = url_for(base, cfg["source"]["file"], cyc, fh)
        rows = get_idx(url)
        if not rows:
            print(f"  f{fh:02d}: no inventory, skipping", file=sys.stderr)
            continue
        n = fetch_ranges(url, ranges_for(rows), os.path.join(out, f"f{fh:02d}.grib2"))
        total += n
        got.append(fh)
        print(f"  f{fh:02d}: {n / 1e6:.1f} MB")
    json.dump({"cycle": cyc.strftime("%Y-%m-%dT%H:00Z"), "source": base, "fhours": got, "mode": a.mode},
              open(os.path.join(out, "run.json"), "w"))
    print(f"RAP {cyc:%Y-%m-%d %HZ} from {base}: {len(got)} hours, {total / 1e6:.0f} MB")
    if not got:
        sys.exit(3)


if __name__ == "__main__":
    main()
