#!/usr/bin/env bash
# Hourly contour-model run on the latest RAP + today's storm reports (called by contour-model.yml)
set -euo pipefail
python model/rap_fetch.py --config model/config.json --work work --mode hourly
python model/build_profiles.py --config model/config.json --work work --mode hourly
node model/run_model.mjs --config model/config.json --work work --mode hourly --out work/site_data/contour/latest
python model/reports.py --day today --out work/site_data/contour/latest/reports.json || true
