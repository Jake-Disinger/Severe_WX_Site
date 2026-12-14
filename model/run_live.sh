#!/usr/bin/env bash
# One live contour-model run (called by contour-model.yml and contour-6h.yml)
#   bash model/run_live.sh rap            # RAP (rap_fetch.py)
#   bash model/run_live.sh hrrr           # HRRR / RRFS / Euro (model_fetch.py)
#   CYCLE=2026121312 bash model/run_live.sh refs m001   # one REFS member, a given cycle
# Output: work/out/<model>[_<member>] (gzip-compressed, meta.gz = true) and work/out/<...>.cycle (YYYYMMDDHH)
set -euo pipefail
MODEL="$1"; MEMBER="${2:-}"
TAG="$MODEL${MEMBER:+_$MEMBER}"
W="work/$TAG"; OUT="work/out/$TAG"
rm -rf "$W" "$OUT"
if [ "$MODEL" = rap ]; then
  python model/rap_fetch.py --config model/config.json --work "$W" --mode hourly
else
  python model/model_fetch.py --config model/config.json --work "$W" --model "$MODEL" ${MEMBER:+--member "$MEMBER"} ${CYCLE:+--cycle "$CYCLE"}
fi
python model/build_profiles.py --config model/config.json --work "$W" --mode hourly
node model/run_model.mjs --config model/config.json --work "$W" --mode hourly --out "$OUT"
python model/reports.py --day today --out "$OUT/reports.json" || true
python3 - "$OUT" <<'PY'
import json, sys, datetime as dt
m = json.load(open(sys.argv[1] + "/meta.json"))
open(sys.argv[1] + ".cycle", "w").write(dt.datetime.fromisoformat(m["cycle"].replace("Z", "+00:00")).strftime("%Y%m%d%H"))
PY
if [ -z "${NO_GZ:-}" ]; then bash model/gz_run.sh "$OUT"; fi
echo "$TAG $(cat "$OUT.cycle") done"
