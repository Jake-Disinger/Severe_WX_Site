"""List the preset events (model/presets.json) that are not yet saved on the "cases" branch.

  python model/presets.py            -> JSON list for a GitHub Actions matrix (printed to stdout)
  python model/presets.py --all      -> every preset, even ones already saved (re-run them all)

Notable events come first, calibration-only days last. If another "Run preset cases" run is still going (it was
started before this one), its calibration days are left to it, so the two runs don't do the same days.
"""
import json, os, subprocess, sys, urllib.request

presets = json.load(open("model/presets.json"))["events"]
done = {}
if "--all" not in sys.argv:
    try:
        subprocess.run(["git", "fetch", "-q", "--depth", "1", "origin", "cases"], check=True, capture_output=True)
        idx = json.loads(subprocess.run(["git", "show", "FETCH_HEAD:index.json"], check=True, capture_output=True, text=True).stdout)
        done = {c["id"]: c.get("created", "") for c in idx.get("cases", [])}
    except Exception:
        pass        # no cases branch yet


def other_run_busy():
    repo, me, tok = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_RUN_ID"), os.environ.get("GH_TOKEN")
    if not (repo and me):
        return False
    try:
        busy = []
        for st in ("in_progress", "queued"):
            req = urllib.request.Request(f"https://api.github.com/repos/{repo}/actions/workflows/presets.yml/runs?status={st}&per_page=20",
                                         headers={"Accept": "application/vnd.github+json", **({"Authorization": f"Bearer {tok}"} if tok else {})})
            busy += [r["id"] for r in json.load(urllib.request.urlopen(req, timeout=20)).get("workflow_runs", [])]
        return any(str(r) != str(me) and int(r) < int(me) for r in busy)
    except Exception:
        return False


skip_calib = "--all" not in sys.argv and other_run_busy()
todo = []
for e in sorted(presets, key=lambda e: bool(e.get("calib"))):
    cyc = e.get("cycle", "09")
    cid = f"{e['date']}{cyc}"
    # "rerun_after": "2026-12-13T21:00Z" re-runs a saved case made before that time (e.g. after a pipeline fix)
    stale = cid in done and e.get("rerun_after") and done[cid] < e["rerun_after"]
    if (cid in done and not stale) or (skip_calib and e.get("calib")):
        continue
    todo.append({"id": cid, "hours": e.get("hours", "4-27"), "label": e.get("label", ""), "note": e.get("note", ""),
                 "product": e.get("product", ""), "source": e.get("source", ""), "force": "1" if stale else ""})
print(json.dumps(todo))
print(f"{len(todo)} of {len(presets)} preset events to run" + (" (calibration days left to the run already going)" if skip_calib else ""), file=sys.stderr)
