# Severe-weather contour model + scorecard

The **Contour Model** tab on the dashboard is the office *Mesoanalysis Parameters Workspace* checklist run at every point of a ~13-km grid, turned into SPC-style probabilities, and scored every day.

## How a forecast is made (hourly, `.github/workflows/contour-model.yml`)
1. `rap_fetch.py` — finds the newest complete RAP cycle on NOAA's AWS bucket (NOMADS as backup) and downloads only the needed GRIB2 fields with byte ranges.
2. `build_profiles.py` — decodes the fields and interpolates them to the regular lat/lon grid in `config.json` (`domain`).
3. `run_model.mjs` — at every grid point, runs the dashboard's own sounding code (`lib/snd_core.js`) and checklist (`lib/checklist.js`), so map values match the Soundings tab:
   * **Conditional probability** (if storms form): for each hazard, the share of favorable checklist items in each sheet group (Tornado: Mesocyclonic, QLCS; Hail: Critical thresholds; Wind: Wet/Dry microburst, QLCS) → mapped through the hazard's `curve`. When the spreadsheet's overall-threat formula fires, the `floor` applies.
   * **Storm coverage**: share of grid boxes within `radius_km` where RAP composite reflectivity ≥ `refc_dbz` (±`window_h` hours).
   * **Probability** = conditional × coverage, smoothed (`smooth_km`). Any severe = 1 − (1−tor)(1−hail)(1−wind). Periods combine hours as 1 − Π(1−p)^`beta`.
4. The site plus `data/contour/latest/` is published to GitHub Pages.

Once a day, after the RAP 09Z extended run posts, the same job saves a **Day-1 forecast** (valid 13Z–12Z, like SPC's 1300Z Day 1) to `data/scorecard/forecasts/YYYYMMDD/` and commits it.

## Scorecard (daily 15:20Z, `.github/workflows/scorecard.yml`)
`verify.py` builds practically-perfect fields from SPC's filtered storm reports (80-km grid, Gaussian σ = 120 km; Hitchens et al. 2013) and computes Brier scores, Brier skill and reliability for the model **and** SPC's 1300Z Day-1 outlook on the same grid. It re-scores the last 3 days so late reports are picked up. Results: `data/scorecard/scores.json` and `days/YYYYMMDD.json`.

## Tuning
Everything adjustable is in `config.json`: domain/resolution, hazard groups and weights, probability curves, floors, storm-coverage settings, smoothing. Change a curve, let the scorecard run for a few weeks, compare.

## If you change the dashboard's sounding math
`lib/snd_core.js` and `lib/checklist.js` are copies of the code embedded in `index.html`. Keep them in sync so the map and the click-a-point checklist agree.

## Cost
About 10–15 minutes of runner time per hour (19 forecast hours × ~35,000 points). Free and unlimited for a **public** repo. A private repo would exceed the free monthly minutes, so use a coarser `res` (0.25° is ~4× cheaper) or fewer `fhours`.
