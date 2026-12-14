"""Gather the live contour-model runs for the site from GitHub Actions artifacts.

  python model/collect_runs.py --out _site/data/contour            (in GitHub Actions: GITHUB_REPOSITORY, GH_TOKEN)
  python model/collect_runs.py --has contour-euro-2026121312       (exit 0 if that artifact exists; for skipping)

Each model run is uploaded as an artifact named contour-<model>-<YYYYMMDDHH> (kept 2 days). This picks the newest run
of each model, plus the previous 23 RAP runs, downloads and unpacks them:

  data/contour/latest/            newest RAP run (the page's default; same place as before)
  data/contour/live/<model>/      newest HRRR, RRFS, Euro, REFS runs
  data/contour/runs/rap/<cycle>/  earlier RAP runs
  data/contour/runs.json          what is there (read by the page's Run menu)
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


def pick(arts, keep_rap=24):
    """Newest artifact per (model, cycle), then newest cycle per model and the latest keep_rap RAP cycles."""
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
    past = by.get("rap", [])[1:keep_rap]
    return live, past


def label(meta, model):
    return meta.get("model") or model.upper()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="_site/data/contour")
    ap.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY"))
    ap.add_argument("--keep", type=int, default=24, help="RAP runs to keep (newest included)")
    ap.add_argument("--has", help="exit 0 if an artifact with this name exists, 1 if not")
    a = ap.parse_args()
    if not a.repo:
        sys.exit("no repository (set GITHUB_REPOSITORY)")
    s = session()
    arts = list_artifacts(s, a.repo)
    if a.has:
        sys.exit(0 if any(x["name"] == a.has for x in arts) else 1)
    live, past = pick(arts, a.keep)
    idx = {"live": [], "rap_past": []}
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
    for cyc, art in past:
        dest = os.path.join(a.out, f"runs/rap/{cyc}")
        try:
            download(s, art, dest)
            meta = json.load(open(os.path.join(dest, "meta.json")))
        except Exception as e:
            print(f"  rap {cyc}: skipped ({e})")
            continue
        idx["rap_past"].append({"cycle": meta["cycle"], "id": cyc, "path": f"data/contour/runs/rap/{cyc}/"})
    os.makedirs(a.out, exist_ok=True)
    json.dump(idx, open(os.path.join(a.out, "runs.json"), "w"), indent=1)
    print(f"collected {len(idx['live'])} live runs and {len(idx['rap_past'])} earlier RAP runs")


if __name__ == "__main__":
    main()
