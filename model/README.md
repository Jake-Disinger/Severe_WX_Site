# Severe-weather contour model + scorecard

The **Contour Model** tab on the dashboard is the office *Mesoanalysis Parameters Workspace* checklist run at every point of a ~13-km grid, turned into SPC-style probabilities, and scored every day.

## How a forecast is made (hourly, `.github/workflows/contour-model.yml`)
1. `rap_fetch.py` — finds the newest complete RAP cycle on NOAA's AWS bucket (NOMADS as backup) and downloads only the needed GRIB2 fields with byte ranges.
2. `build_profiles.py` — decodes the fields and interpolates them to the regular lat/lon grid in `config.json` (`domain`).
3. `run_model.mjs` — at every grid point, runs the dashboard's own sounding code (`lib/snd_core.js`) and checklist (`lib/checklist.js`), so map values match the Soundings tab:
   * **Conditional probability** (if storms form): for each hazard, the share of favorable checklist items in each sheet group (Tornado: Mesocyclonic, QLCS; Hail: Critical thresholds; Wind: Wet/Dry microburst, QLCS) → mapped through the hazard's `curve`. When the spreadsheet's overall-threat formula fires, the `floor` applies.
   * **Storm coverage**: share of grid boxes within `radius_km` where RAP composite reflectivity ≥ `refc_dbz` (±`window_h` hours).
   * Conditional probabilities ramp in with instability: 0 at MUCAPE `min_mucape`, full strength at `cape_full`.
   * **Probability** = conditional × coverage, smoothed (`smooth_km`). Any severe = 1 − (1−tor)(1−hail)(1−wind). A period of N hours combines as 1 − Π(1−p)^(`independent_hours`/N), i.e. it counts as about 3 independent hours however long it is.
4. The site plus `data/contour/latest/` is published to GitHub Pages.

Once a day, after the RAP 09Z extended run posts, the same job saves a **Day-1 forecast** (valid 13Z–12Z, like SPC's 1300Z Day 1) to `data/scorecard/forecasts/YYYYMMDD/` and commits it.

## Scorecard (daily 15:20Z, `.github/workflows/scorecard.yml`)
`verify.py` builds practically-perfect fields from SPC's filtered storm reports (80-km grid, Gaussian σ = 120 km; Hitchens et al. 2013) and computes Brier scores, Brier skill and reliability for the model **and** SPC's 1300Z Day-1 outlook on the same grid. It re-scores the last 3 days so late reports are picked up. Results: `data/scorecard/scores.json` and `days/YYYYMMDD.json`.

## Past cases (`.github/workflows/case.yml`)
Actions → **Run a past case** → Run workflow, with a date and RAP cycle (default 09Z, hours 4–27 = 13Z–12Z like SPC's 1300Z Day 1).
`run_case.sh` pulls the archived RAP (AWS if still there, otherwise NCEI: about a year online plus NCEI's historical collection),
runs the model, scores it against that day's SPC reports and 1300Z outlook, and saves it on the **`cases`** branch (kept off `main` so the
main branch stays small). The site is redeployed and the case appears in the Contour Model tab's **Run** menu with reports plotted.
Delete a case by removing its folder (and its entry in `index.json`) on the `cases` branch.

## Where the steps live
The workflows only call `model/run_hourly.sh`, `run_daily.sh`, `assemble_site.sh` and `run_case.sh`, so changes to what
they do are normal file uploads — no more editing hidden `.github` files.

## Tuning
Everything adjustable is in `config.json`: domain/resolution, hazard groups and weights, probability curves, floors, storm-coverage settings, smoothing. Change a curve, let the scorecard run for a few weeks, compare.

## If you change the dashboard's sounding math
`lib/snd_core.js` and `lib/checklist.js` are copies of the code embedded in `index.html`. Keep them in sync so the map and the click-a-point checklist agree.

## Cost
About 10–15 minutes of runner time per hour (19 forecast hours × ~35,000 points). Free and unlimited for a **public** repo. A private repo would exceed the free monthly minutes, so use a coarser `res` (0.25° is ~4× cheaper) or fewer `fhours`.

## Notable events (presets) and flash flooding

- `model/presets.json` lists notable past events. When that file changes, the **Run preset cases** Action
  (`.github/workflows/presets.yml`) runs every event that isn't saved yet, one at a time, and republishes the
  site. They appear under **Notable events** in the Contour Model tab's Run menu. Optional `product` sets the
  map product a case opens with (e.g. `prob_ff`, `prob_wind`).
- Saved cases are gzip-compressed (`meta.gz`) so many fit under GitHub Pages' 1 GB limit; the page unpacks them.
- **Flash flood score** (`hazards.ff` in config.json): weighted mean of the share of favorable items in the
  Flash Flood sheet's Section 1 (precipitation efficiency, 60%) and Section 2 (storm motion, 40%). Section 3
  needs AWIPS/local data and is left out. It is a checklist score, not a calibrated probability, and it is not
  part of "any severe". Products: score × RAP storm coverage, and the score "if storms form".
- Flash flood Local Storm Reports come from the IEM archive (`reports.py`) and are drawn as ◆ on the map.
