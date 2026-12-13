"""Refresh the saved-case index on the site after recalibration, and leave calibration-only days off the site.
Labels, notes and opening products of preset events are refreshed from model/presets.json, so renaming an event there
doesn't need a re-run.
    python3 model/site_cases.py _site/data/cases
"""
import json, os, shutil, sys

root = sys.argv[1]
f = os.path.join(root, "index.json")
idx = json.load(open(f)) if os.path.exists(f) else {"cases": []}
try:
    pre = {f"{e['date']}{e.get('cycle', '09')}": e for e in json.load(open("model/presets.json"))["events"]}
except Exception:
    pre = {}
calib = {k for k, e in pre.items() if e.get("calib")}
keep = []
for c in idx["cases"]:
    if c.get("hidden") or c["id"] in calib:          # calibration-only day: used for fitting, not shown
        shutil.rmtree(os.path.join(root, c["id"]), ignore_errors=True)
        continue
    e = pre.get(c["id"])
    if e:
        for k in ("label", "note", "product"):
            if e.get(k):
                c[k] = e[k]
    mf = os.path.join(root, c["id"], "meta.json")
    if os.path.exists(mf):
        m = json.load(open(mf))
        c["analysis"] = bool(m.get("analysis")); c["model"] = m.get("model", "RAP")
    sf = os.path.join(root, c["id"], "score.json")
    if os.path.exists(sf):
        sc = json.load(open(sf))
        c["scores"] = {h: {"vs_spc": v.get("bss_model_vs_spc"), "skill": v.get("bss_model"), "reports": v.get("reports")}
                       for h, v in sc.get("hazards", {}).items()}
    keep.append(c)
idx["cases"] = keep
json.dump(idx, open(f, "w"), indent=1)
print(f"cases on the site: {len(keep)} (calibration-only days left off: {len(calib)})")
