#!/usr/bin/env bash
# Once a day: save the Day-1 forecast (RAP 09Z, 13Z-12Z) for the scorecard and commit it (called by contour-model.yml)
set -uo pipefail
DAY=$(date -u +%Y%m%d)
if [ -f "data/scorecard/forecasts/$DAY/meta.json" ]; then echo "already saved for $DAY"; exit 0; fi
python model/rap_fetch.py --config model/config.json --work work --mode daily --date "$DAY" || { echo "09Z extended run not complete yet"; exit 0; }
set -e
python model/build_profiles.py --config model/config.json --work work --mode daily
node model/run_model.mjs --config model/config.json --work work --mode daily --out data/scorecard/forecasts
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add data/scorecard/forecasts
git commit -m "Contour model Day-1 forecast $DAY" || exit 0
for i in 1 2 3; do git pull --rebase && git push && break; sleep 5; done
