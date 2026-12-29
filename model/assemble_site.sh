#!/usr/bin/env bash
# Build the Pages site: repo files + this run's contour output + saved past cases (branch "cases")
set -uo pipefail
mkdir -p _site
tar --exclude='./.git' --exclude='./.github' --exclude='./work' --exclude='./_site' --exclude='./_case' --exclude='./_cases_wt' --exclude='./model' -cf - . | tar -xf - -C _site
if [ -d work/site_data ]; then mkdir -p _site/data && cp -r work/site_data/* _site/data/; fi
# Live runs of every model + earlier runs of every model (within a size budget), from the workflow artifacts (contour-<model>-<cycle>)
if [ -n "${GITHUB_REPOSITORY:-}" ] && [ -z "${NO_COLLECT:-}" ]; then
  mkdir -p _site/data/contour && python3 model/collect_runs.py --out _site/data/contour || echo "collecting runs failed"
fi
if git ls-remote --exit-code --heads origin cases >/dev/null 2>&1; then
  git fetch -q --depth 1 origin cases && mkdir -p _site/data/cases && git archive FETCH_HEAD | tar -x -C _site/data/cases
  echo "past cases: $(ls _site/data/cases | grep -vc index.json)"
  # Apply the current calibration (model/config.json) to every saved case, re-score them, refresh the index,
  # and leave calibration-only days (presets with "calib": true) off the site.
  node model/recal_cases.mjs --config model/config.json --cases _site/data/cases || echo "recalibration skipped"
  python3 model/verify.py --rescore _site/data/cases || echo "re-scoring skipped"
  python3 model/site_cases.py _site/data/cases || echo "case index refresh skipped"
fi
exit 0
