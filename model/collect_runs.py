"""Gather the live contour-model runs for the site from GitHub Actions artifacts.

  python model/collect_runs.py --out _site/data/contour            (in GitHub Actions: GITHUB_REPOSITORY, GH_TOKEN)
  python model/collect_runs.py --has contour-euro-2026121312       (exit 0 if that artifact exists; for skipping)

Each model run is uploaded as an artifact named contour-<model>-<YYYYMMDDHH> (kept 2 days). This picks the newest run
of each model, plus earlier runs of every model (by default the previous 23 RAP, 11 HRRR, 11 RRFS, 4 REFS and 4 Euro
runs, as long as the total stays under --budget-mb so the Pages site stays under GitHub's 1 GB limit), downloads and
unpacks them:

  data/contour/latest/              newest RAP run (the page's default; same place as before)
  data/contour/live/<model>/        newest HRRR, RRFS, Euro, REFS runs
  data/contour/runs/<model>/<cycle>/ earlier runs of each model
  data/contour/runs.json            what is there (read by the page's Run menu): "live", "past" {model: [...]},
                                    and "rap_past" (the same as past.rap, for older pages)
"""
import argparse, io, json, os, re, shutil, sys, zipfile
import requests

API = "https://api.github.com"
NAME = re.compile(r"^contour-(rap|hrrr|rrfs|euro|refs)-(\d{10})$")
ORDER = ["rap", "hrrr", "rrfs", "refs", "euro"]


def session():
    s = requests.Session()
    tok = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    s.headers.update({"Accept": "application/vnd.github+json", "User-Agent": "spc-meso-dashboard"})
    if tok:
        s.headers["Authorization"] = f"Bearer {tok}"
    return s


def list_artifacts(s, repo, pages=5):
    out = []
    for page in range(1, pages + 1):
        r = s.get(f"{API}/repos/{repo}/actions/artifacts", params={"per_page": 100, "page": page}, timeout=60)
        r.raise_for_status()
        arts = r.json().get("artifacts", [])
        out += [a for a in arts if not a.get("expired")]
        if len(arts) < 100:
            break
    return out


def download(s, art, dest):
    r = s.get(art["archive_download_url"], timeout=300)          # redirects to storage; requests drops the token there
    r.raise_for_status()
    if os.path.exists(dest):
        shutil.rmtree(dest)
    os.makedirs(dest)
    zipfile.ZipFile(io.BytesIO(r.content)).extractall(dest)


KEEP = {"rap": 24, "hrrr": 12, "rrfs": 12, "refs": 5, "euro": 5}     # runs per model, newest included


def pick(arts, keep=None):
    """Newest artifact per (model, cycle), then newest cycle per model and the earlier cycles to keep, per model."""
    keep = keep or KEEP
    best = {}
    for a in arts:
        m = NAME.match(a["name"])
        if not m:
            continue
        k = (m.group(1), m.group(2))
        if k not in best or a["created_at"] > best[k]["created_at"]:
            best[k] = a
    by = {}
    for (model, cyc), a in best.items():
        by.setdefault(model, []).append((cyc, a))
    for v in by.values():
        v.sort(key=lambda x: x[0], reverse=True)
    live = {m: v[0] for m, v in by.items()}
    past = {m: v[1:keep.get(m, 1)] for m, v in by.items()}
    return live, past


def budget_order(past, budget, used):
    """Earlier runs to download, newest first across models (so every model keeps its most recent runs), within budget bytes."""
    lanes = {m: list(v) for m, v in past.items()}
    out = []
    while any(lanes.values()):
        for m in ORDER:
            if lanes.get(m):
                cyc, art = lanes[m].pop(0)
                size = art.get("size_in_bytes") or 0
                if used + size > budget:
                    lanes[m] = []                           # this model is full; others may still fit
                    continue
                used += size
                out.append((m, cyc, art))
    return out, used


def label(meta, model):
    return meta.get("model") or model.upper()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="_site/data/contour")
    ap.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY"))
    ap.add_argument("--keep", type=int, default=24, help="RAP runs to keep (newest included)")
    ap.add_argument("--keep-other", default="", help="runs to keep for other models, e.g. hrrr=12,rrfs=12,refs=5,euro=5")
    ap.add_argument("--budget-mb", type=float, default=float(os.environ.get("CONTOUR_BUDGET_MB", 700)),
                    help="most MB of contour runs to put on the site (GitHub Pages sites must stay under 1 GB)")
    ap.add_argument("--has", help="exit 0 if an artifact with this name exists, 1 if not")
    a = ap.parse_args()
    if not a.repo:
        sys.exit("no repository (set GITHUB_REPOSITORY)")
    s = session()
    arts = list_artifacts(s, a.repo)
    if a.has:
        sys.exit(0 if any(x["name"] == a.has for x in arts) else 1)
    keep = dict(KEEP, rap=a.keep)
    for kv in filter(None, a.keep_other.split(",")):
        k, v = kv.split("="); keep[k.strip()] = int(v)
    live, past = pick(arts, keep)
    idx = {"live": [], "past": {}, "rap_past": []}
    used = sum((live[m][1].get("size_in_bytes") or 0) for m in live)
    for model in ORDER:
        if model not in live:
            continue
        cyc, art = live[model]
        dest = os.path.join(a.out, "latest" if model == "rap" else f"live/{model}")
        try:
            download(s, art, dest)
            meta = json.load(open(os.path.join(dest, "meta.json")))
        except Exception as e:                     # a broken artifact shouldn't stop the site
            print(f"  {model} {cyc}: skipped ({e})")
            continue
        path = "data/contour/" + ("latest/" if model == "rap" else f"live/{model}/")
        idx["live"].append({"model": model, "label": label(meta, model), "cycle": meta["cycle"], "path": path,
                            "generated": meta.get("generated"), "hours": len(meta.get("hours", []))})
        print(f"  live {model}: {cyc}")
    todo, used = budget_order(past, a.budget_mb * 1e6, used)
    for model, cyc, art in todo:
        dest = os.path.join(a.out, f"runs/{model}/{cyc}")
        try:
            download(s, art, dest)
            meta = json.load(open(os.path.join(dest, "meta.json")))
        except Exception as e:
            print(f"  {model} {cyc}: skipped ({e})")
            continue
        e = {"cycle": meta["cycle"], "id": cyc, "label": label(meta, model), "path": f"data/contour/runs/{model}/{cyc}/"}
        idx["past"].setdefault(model, []).append(e)
    for v in idx["past"].values():
        v.sort(key=lambda x: x["id"], reverse=True)
    idx["rap_past"] = idx["past"].get("rap", [])
    os.makedirs(a.out, exist_ok=True)
    json.dump(idx, open(os.path.join(a.out, "runs.json"), "w"), indent=1)
    n = {m: len(v) for m, v in idx["past"].items()}
    print(f"collected {len(idx['live'])} live runs and earlier runs {n} ({used / 1e6:.0f} MB of {a.budget_mb:.0f} MB budget)")


if __name__ == "__main__":
    main()
