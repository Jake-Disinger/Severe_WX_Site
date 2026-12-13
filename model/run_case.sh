#!/usr/bin/env bash
# Run the contour model on a past RAP cycle, score it, and save it on the "cases" branch (called by case.yml)
#   bash model/run_case.sh 2024052009 4-27 "May 20 2024 Plains outbreak"
#   (presets.yml also sets CASE_PRESET=1 and CASE_NOTE for the Notable events list)
set -euo pipefail
CYCLE="$1"; HOURS="${2:-4-27}"; LABEL="${3:-}"
ID="$CYCLE"
export PRESETS="$(pwd)/model/presets.json"
python model/rap_fetch.py --config model/config.json --work work --mode case --cycle "$CYCLE" --fhours "$HOURS"
python model/build_profiles.py --config model/config.json --work work --mode case
node model/run_model.mjs --config model/config.json --work work --mode case --out "_case/$ID"
python model/verify.py --case "_case/$ID" || echo "scoring skipped"
# Compress the gridded fields (the page unpacks them) so many cases fit under GitHub Pages' 1 GB limit
find "_case/$ID" -type f \( -name '*.u8' -o -name '*.i16' \) -exec gzip -9 -n {} +
python3 -c "import json,sys; p=sys.argv[1]; m=json.load(open(p)); m['gz']=True; json.dump(m,open(p,'w'))" "_case/$ID/meta.json"

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
if git ls-remote --exit-code --heads origin cases >/dev/null 2>&1; then
  git fetch -q origin cases
  git worktree add -q _cases_wt FETCH_HEAD
  cd _cases_wt && git checkout -q -B cases
else
  git worktree add -q --detach _cases_wt
  cd _cases_wt && git checkout -q --orphan cases && git rm -rqf . && rm -rf ./*
fi
rm -rf "$ID" && cp -r "../_case/$ID" "$ID"
python3 - "$ID" "$LABEL" "$HOURS" <<'PY'
import json, os, sys, datetime as dt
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
         "note": pre.get("note", os.environ.get("CASE_NOTE", "")), "product": pre.get("product", os.environ.get("CASE_PRODUCT", "")),
         "from": meta["periods"][-1]["from"], "to": meta["periods"][-1]["to"], "created": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "scores": summary}
idx["cases"] = [x for x in idx["cases"] if x["id"] != cid] + [entry]
idx["cases"].sort(key=lambda x: x["cycle"], reverse=True)
json.dump(idx, open("index.json", "w"), indent=1)
PY
git add -A
git commit -qm "Past case $ID ${LABEL}" || true
git push -q origin cases
echo "saved case $ID"
