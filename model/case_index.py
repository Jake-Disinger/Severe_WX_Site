"""Add or replace one saved case in the cases branch's index.json (run inside the cases worktree by run_case.sh).

  python3 ../model/case_index.py 2024052009 "label" 4-27
"""
import datetime as dt, json, os, sys

cid, label, hours = sys.argv[1:4]
idx = json.load(open("index.json")) if os.path.exists("index.json") else {"cases": []}
meta = json.load(open(f"{cid}/meta.json"))
sc = json.load(open(f"{cid}/score.json")) if os.path.exists(f"{cid}/score.json") else {}
summary = {h: {"vs_spc": v.get("bss_model_vs_spc"), "skill": v.get("bss_model"), "reports": v.get("reports")} for h, v in sc.get("hazards", {}).items()}
c = dt.datetime.strptime(cid, "%Y%m%d%H")
try:   # flags for preset events come from model/presets.json (calib: true = calibration-only day, not shown on the site)
    pre = {f"{e['date']}{e.get('cycle', '09')}": e for e in json.load(open(os.environ["PRESETS"]))["events"]}.get(cid, {})
except Exception:
    pre = {}
label = label or pre.get("label", "")
entry = {"id": cid, "label": label or f"RAP {c:%HZ %b %-d, %Y}", "cycle": meta["cycle"], "hours": hours,
         "preset": bool(pre) or os.environ.get("CASE_PRESET") == "1", "hidden": bool(pre.get("calib")),
         "analysis": bool(meta.get("analysis")), "model": meta.get("model", "RAP"),
         "note": pre.get("note", os.environ.get("CASE_NOTE", "")), "product": pre.get("product", os.environ.get("CASE_PRODUCT", "")),
         "from": meta["periods"][-1]["from"], "to": meta["periods"][-1]["to"],
         "created": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "scores": summary}
idx["cases"] = [x for x in idx["cases"] if x["id"] != cid] + [entry]
idx["cases"].sort(key=lambda x: x["cycle"], reverse=True)
json.dump(idx, open("index.json", "w"), indent=1)
