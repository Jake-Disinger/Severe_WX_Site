#!/usr/bin/env bash
# Build the Pages site: repo files + this run's contour output + saved past cases (branch "cases")
set -uo pipefail
mkdir -p _site
tar --exclude='./.git' --exclude='./.github' --exclude='./work' --exclude='./_site' --exclude='./_case' --exclude='./_cases_wt' --exclude='./model' -cf - . | tar -xf - -C _site
if [ -d work/site_data ]; then mkdir -p _site/data && cp -r work/site_data/* _site/data/; fi
if git ls-remote --exit-code --heads origin cases >/dev/null 2>&1; then
  git fetch -q --depth 1 origin cases && mkdir -p _site/data/cases && git archive FETCH_HEAD | tar -x -C _site/data/cases
  echo "past cases: $(ls _site/data/cases | grep -vc index.json)"
fi
exit 0
