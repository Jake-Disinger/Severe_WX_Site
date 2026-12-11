"""List the preset events (model/presets.json) that are not yet saved on the "cases" branch.

  python model/presets.py            -> JSON list for a GitHub Actions matrix (printed to stdout)
  python model/presets.py --all      -> every preset, even ones already saved (re-run them all)
"""
import json, subprocess, sys

presets = json.load(open("model/presets.json"))["events"]
done = set()
if "--all" not in sys.argv:
    try:
        subprocess.run(["git", "fetch", "-q", "--depth", "1", "origin", "cases"], check=True, capture_output=True)
        idx = json.loads(subprocess.run(["git", "show", "FETCH_HEAD:index.json"], check=True, capture_output=True, text=True).stdout)
        done = {c["id"] for c in idx.get("cases", [])}
    except Exception:
        pass        # no cases branch yet
todo = []
for e in presets:
    cyc = e.get("cycle", "09")
    cid = f"{e['date']}{cyc}"
    if cid in done:
        continue
    todo.append({"id": cid, "hours": e.get("hours", "4-27"), "label": e.get("label", ""), "note": e.get("note", ""), "product": e.get("product", "")})
print(json.dumps(todo))
print(f"{len(todo)} of {len(presets)} preset events to run", file=sys.stderr)
