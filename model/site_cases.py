"""Refresh the saved-case index on the site after recalibration, and leave calibration-only days off the site.
    python3 model/site_cases.py _site/data/cases
"""
import json, os, shutil, sys

root = sys.argv[1]
f = os.path.join(root, "index.json")
idx = json.load(open(f)) if os.path.exists(f) else {"cases": []}
try:
    calib = {f"{e['date']}{e.get('cycle', '09')}" for e in json.load(open("model/presets.json"))["events"] if e.get("calib")}
except Exception:
    calib = set()
keep = []
for c in idx["cases"]:
    if c.get("hidden") or c["id"] in calib:          # calibration-only day: used for fitting, not shown
        shutil.rmtree(os.path.join(root, c["id"]), ignore_errors=True)
        continue
    sf = os.path.join(root, c["id"], "score.json")
    if os.path.exists(sf):
        sc = json.load(open(sf))
        c["scores"] = {h: {"vs_spc": v.get("bss_model_vs_spc"), "skill": v.get("bss_model"), "reports": v.get("reports")}
                       for h, v in sc.get("hazards", {}).items()}
    keep.append(c)
idx["cases"] = keep
json.dump(idx, open(f, "w"), indent=1)
print(f"cases on the site: {len(keep)} (calibration-only days left off: {len(calib)})")
