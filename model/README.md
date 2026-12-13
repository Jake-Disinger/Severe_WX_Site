# Contour model

The full documentation (data sources, physics, the checklist, the ingredients probability model, calibration,
verification, past cases and the workflows) is in the repository's root **README.md** and on the site's **About** tab.

Quick reference:
- `config.json`: domain, hours, checklist groups, storm coverage (`storm`) and the fitted probability model (`calibration`).
- `presets.json`: notable events (shown on the site) and calibration days (`"calib": true`, used for fitting only).
- Refit: `git fetch origin cases && mkdir -p _cases && git archive FETCH_HEAD | tar -x -C _cases && python model/fit_calibration.py --cases _cases --write`
- Changing `storm` or `calibration` re-derives every saved case at the next site update (no archive re-runs).
- Events before May 2012 (no RAP archive) run as hindcasts from RUC (2005 to April 2012) or NARR (older) analyses with the observed radar mosaic (`hist_fetch.py`; `"source": "ruc"` or `"narr"` in `presets.json`). They are left out of fitting.
- Changing what the derived products are (e.g. the CIG rules in `calib.mjs`)? Bump `CODE_VERSION` in `recal_cases.mjs` so saved cases are re-derived.
