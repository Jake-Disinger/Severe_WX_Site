# Contour model

The full documentation (data sources, physics, the checklist, the ingredients probability model, calibration,
verification, past cases and the workflows) is in the repository's root **README.md** and on the site's **About** tab.

Quick reference:
- `config.json`: domain, hours, checklist groups, storm coverage (`storm`) and the fitted probability model (`calibration`).
- `presets.json`: notable events (shown on the site) and calibration days (`"calib": true`, used for fitting only).
- Refit: `git fetch origin cases && mkdir -p _cases && git archive FETCH_HEAD | tar -x -C _cases && python model/fit_calibration.py --cases _cases --write`
- Changing `storm` or `calibration` re-derives every saved case at the next site update (no archive re-runs).
