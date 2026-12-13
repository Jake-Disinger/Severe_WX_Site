# Severe_WX_Site — SPC Mesoanalysis Dashboard, Soundings & Contour Model

Live site: https://jake-disinger.github.io/Severe_WX_Site/ (the same document is on the site's **About** tab).


*Built from the NWS Jackson KY "SPC Mesoanalysis Dashboard". Everything on the original dashboard is still here; this document covers what was added, where every number comes from, and how the models work.*

This page is generated from the same file as the repository's `README.md`, so the two always match.

---

## 1. What is on the site

| Tab | What it does |
|---|---|
| **Severe / Winter / Hydro / Discussions** | The original dashboard: SPC mesoanalysis images, outlooks, watches/warnings and discussions for the selected sector and WFO. Unchanged. |
| **Soundings** | Observed (RAOB), radar-derived (VAD) and model soundings and hodographs for any point and time, an SPC-style parameter panel, and the **office mesoanalysis checklist** filled in automatically. Works for live data and past cases. |
| **Contour Model** | Gridded severe-weather probabilities (any severe, tornado, hail, wind) plus a flash-flood score, built every hour from the latest RAP. It also has saved **past cases** with storm reports, SPC's outlook, radar, and a **Scorecard** that verifies the model against SPC every day. |
| **About** | This document. |

Everything runs in the browser, so nothing needs to be installed. A GitHub Action builds the contour model; the page only reads its output.

---

## 2. Data sources

| Source | Used for | Archive |
|---|---|---|
| Iowa Environmental Mesonet (IEM) RAOB JSON — `mesonet.agron.iastate.edu/json/raob.py` | Observed soundings | Decades |
| IEM BUFKIT API — `…/api/1/nws/bufkit.txt?model=RAP\|HRRR\|RRFS\|NAM\|GFS` | Model soundings at BUFKIT sites, native levels (`runtime=` for past runs) | Several years (varies by model) |
| Open-Meteo forecast and historical-forecast APIs | Model soundings at any point, on pressure levels (HRRR, RRFS, GFS) | HRRR since 2018, GFS since Mar 2021 |
| Unidata NEXRAD Level 3 on AWS (`unidata-nexrad-level3`, NVW product) | VAD wind profiles → VAD hodographs | Years |
| NOAA RAP on AWS (`noaa-rap-pds`), NOMADS, and NCEI (`model-rap130`, `model-rap130-old`) | Contour model input: 13 km RAP, grid 130 | NCEI: back to 2020 and earlier |
| SPC storm reports (filtered CSVs) | Verification, report overlays | All past days |
| SPC Day 1 1300Z probabilistic outlook GeoJSON | Scorecard comparison, case overlays | Archive by year |
| IEM Local Storm Reports (`/geojson/lsr.geojson`) | Flash flood reports | Long archive |
| IEM NEXRAD composite WMS-T (`/cgi-bin/wms/nexrad/n0q-t.cgi`, layer `nexrad-n0q-wmst`) | Radar overlay on past cases and past hours | Every 5 min since 2011-02-16 |
| NWS map services (`mapservices.weather.noaa.gov`) | Base maps (states, counties, CWAs) | — |
| SPC `getPointValues.php` | Optional "Use SPC mesoanalysis (now)" in the checklist | Current hour only; often blocked by the browser |

---

## 3. Soundings tab

### 3.1 Loading a profile
- **Pick a location**: click the map, type `lat, lon`, a WFO, or a radar ID, or pick a county seat in your CWA.
- **Model**: BUFKIT sites (RAP default, HRRR, RRFS, NAM, GFS: the nearest site, on native model levels) or any point (Open-Meteo HRRR, RRFS, GFS on pressure levels).
- **RAOB / VAD**: the nearest sounding site and radar. VADs come from the Level 3 NVW product; the text rows are parsed into heights and winds.
- **Case time**: set a past date and time and every source loads data from then. RAOBs use the exact hour first (for specials), then 00Z/12Z. VADs use the scan at or before that time. BUFKIT uses the run from that hour, and Open-Meteo uses its historical archive. **Live** clears it.
- **Compare**: keep earlier profiles to overlay several on one skew-T.

### 3.2 Physics (all in `snd_core.js`, the same code the contour model runs)
- **Thermodynamics**: Bolton (1980) saturation vapor pressure, LCL temperature and θe. Moist adiabats are integrated with RK4 (pseudo-adiabatic).
- **Parcels**: surface-based (SB), 100 hPa mixed-layer (ML), most-unstable (MU, lowest 300 hPa) and forecast (FCST). CAPE and CIN use virtual temperature. The LFC is the first positive crossing; the EL is the highest positive-to-negative crossing above the LFC.
- **Effective inflow layer** (Thompson et al. 2007): the contiguous layer with CAPE ≥ 100 J/kg and CIN ≥ −250 J/kg.
- **Kinematics**: Bunkers right/left motion (ID method, pressure-weighted 0–6 km mean wind sampled every 1 hPa), storm-relative helicity, critical angle, Corfidi vectors, BRN shear.
- **Composites** (SHARPpy / SPC sounding-page definitions):
  - Severe: STP (fixed and effective), SCP (no CIN term), SHIP, DCP, DCAPE, MMP, WNDG, ESP, MBCP.
  - Moisture and instability: K-index, NCAPE, θe difference, LHP, −20 °C height.
  - Classification: precipitation type, possible-hazard type, and STP-based probabilities of an EF2+ tornado given a supercell.
- **Validation**: CAPE/CIN/LCL/LFC/EL, Bunkers motion, SRH and the composites were checked against MetPy and SHARPpy on test soundings.

### 3.3 The office mesoanalysis checklist (Meso checklist panel)
The **Mesoanalysis Parameters Workspace** spreadsheet is reproduced row by row, with the same thresholds and wording, in `checklist.js`. It covers Quick Mesoanalysis, Hail, Wind, Tornado and Flash Flood. Values fill in from whichever profile is starred. Yes/no rows that need judgment have an *auto* answer you can override. Rows that need local data (Section 3 of the flash-flood sheet, for example) are manual. You can copy a text summary or download a CSV for the event log.

Spreadsheet issues fixed in the copy:
- **Bell County**: coordinates corrected.
- **Exact-match bugs**: WBZ = 7500 ft and ESRH = 150 fell between categories.
- **MBCP**: the gap between 8 and 9 is closed.
- **July PW**: wording mismatch corrected.
- **Warm-cloud depth**: categories were swapped (8–10 kft = Neutral, < 8 kft = Unfavorable).
- **MLLCL**: thresholds are in feet in the sheet, while the value is in meters, so it is converted.

**Overall threat boxes (K22–K24)** are the spreadsheet's own formulas, unchanged:
- **Tornado "High"** needs *all* of: effective STP > 1, effective shear ≥ 39 kt, ESRH ≥ 150 m²/s², MLCAPE ≥ 1500 J/kg.
- **Hail**:
  - *severe* needs SHIP > 0, shear ≥ 29 kt, 700–500 mb lapse rate ≥ 6 °C/km and MUCAPE ≥ 1000;
  - *significant* and *giant* raise those thresholds.
- **Wind "QLCS favorable"** needs DCAPE ≥ 900, shear ≥ 20 kt, 850–300 mb mean wind ≥ 35 kt and MUCAPE ≥ 2000.

These are warm-season gates. Cool-season, high-shear / low-CAPE (HSLC) outbreaks fail them even when the kinematics are extreme. The Dec 10 2021 Mayfield environment had ~900 J/kg MLCAPE with ESRH ~445 m²/s², and still read "Low". So each box now also shows:
- **which formula conditions failed** (grey text);
- an **ingredients note** (amber) when the formula's "Low" conflicts with the ingredients:
  - effective STP ≥ 1 with ESRH ≥ 150 and shear ≥ 39 kt, or
  - an HSLC setup: MLCAPE < 1000, shear ≥ 35 kt and SHERBE ≥ 1.

**SHERBE** (Sherburn & Parker 2014) = (0–3 km lapse rate / 5.2 °C km⁻¹) × (effective bulk shear / 27 m s⁻¹). Values ≥ 1 flag HSLC severe potential. The spreadsheet's verdict text itself is not changed.

---

## 4. Contour Model

### 4.1 Pipeline (GitHub Actions, every hour at :50)
1. **`rap_fetch.py`**: downloads only the needed GRIB2 fields of the latest RAP (AWS, falling back to NOMADS), using the `.idx` byte ranges. Past cases use NCEI's archive.
2. **`build_profiles.py`**: regrids the RAP (Lambert conformal, grid 130) to a 0.125° lat/lon grid over 102–72°W, 28–46°N (145 × 241 = 34,945 points). It writes, for every point:
   - surface fields;
   - a full profile (height, temperature, dewpoint, wind, every 25 hPa from 1000 to 100);
   - composite reflectivity (REFC).
3. **`run_model.mjs`**: for every point and hour (worker threads), it runs the dashboard's own sounding code (`snd_core.js`) and checklist (`checklist.js`). So every map value is exactly what the Soundings tab would show for that RAP profile.
4. **`calib.mjs`**: turns those fields into probabilities (4.2–4.4).
5. **`assemble_site.sh`**: builds the site, merges in saved past cases (re-deriving them with the current calibration), and publishes to GitHub Pages.

Live runs cover f00–f18 of the latest RAP. Once a day, the 09Z run (f04–f27, valid 13Z–12Z, the same window as SPC's 1300Z Day 1) is saved for the Scorecard.

### 4.2 Storm coverage
`coverage` = fraction of grid points within **100 km** where RAP composite reflectivity is **≥ 35 dBZ** at the hour or the hours either side, divided by 0.20 and capped at 1. (A point is fully "covered" when a fifth of its neighborhood has storms.)

Why 35 dBZ: the RAP's 13 km reflectivity is smooth. Across 4,801 reports in the saved cases, only 22% had RAP REFC ≥ 40 dBZ within 40 km in the same hour; 54% had ≥ 35 dBZ. This check also confirmed that the reports line up with the grid: the true grid scored far better than a flipped or shifted one.

### 4.3 The office checklist at every grid point
For each hazard, the checklist's rows are scored (favorable = 1, borderline = 0.85, weak = 0.4, unfavorable = 0). The share of favorable rows in each sheet group is mapped through a curve to a **checklist conditional probability**, which ramps in with instability (zero at MUCAPE 100, full strength at 500 J/kg). This is the *Office checklist (raw)* product. The groups are:
- **Tornado**: Mesocyclonic, QLCS
- **Hail**: Critical thresholds
- **Wind**: Wet microburst, Dry microburst, QLCS / derecho

### 4.4 Probabilities: the "ingredients" model
Scoring the checklist as a *share of favorable rows* turned out to be a weak predictor. The thermodynamic rows dilute strong kinematic signals, the same warm-season bias as the spreadsheet's formulas. So the probabilities come from a statistical model of the ingredients themselves, fitted to the storm reports of the saved past cases.

**Hourly signal.** At each grid point and hour, for each hazard:

  p_raw = 1 / (1 + exp(−(b + Σᵢ cᵢ · (xᵢ − μᵢ) / σᵢ)))

with these ingredients xᵢ (all from the RAP profile at that point):

| Hazard | Ingredients |
|---|---|
| Tornado | storm coverage (log and linear), checklist conditional probability, ln(1+effective STP), ln(1+SCP), effective SRH, 0–1 km SRH, effective shear, ML LCL, ln(1+MLCAPE/500), SHERBE, MLCIN, time of year |
| Hail | coverage (log and linear), checklist probability, ln(1+SHIP), ln(1+LHP), ln(1+MUCAPE/500), effective shear, 700–500 mb lapse rate, freezing level, SHERBE |
| Wind | coverage (log and linear), checklist probability, ln(1+DCP), ln(1+DCAPE/500), ln(1+MUCAPE/500), 0–6 km shear, effective shear, 0–3 km lapse rate, SHERBE, PW, ln(1+\|MBCP\|) |

**Time of year.** A hazard can also get three seasonal terms: cos(2π·day/365.25), which peaks Jan 1; sin(2π·day/365.25), which peaks Apr 1; and the cosine × ln(coverage), which lets coverage count differently by season. The same coverage and ingredients produce more reports per storm in the cool season (strongly forced, fast-moving storms) than with summer pulse storms. The fit keeps these terms for a hazard **only if they improve its leave-one-case-out skill**. With the current cases they are used for **tornado** (+0.095 → +0.112), but not for hail or wind, where three cool-season days were not enough. The choice is re-made at every refit.

The coefficients cᵢ come from L2-regularized logistic regression (C = 0.05 on standardized inputs). The observation is a report of that hazard within 40 km (25 mi) of the point within ±30 min of the hour. μᵢ and σᵢ are the training means and standard deviations. Everything is stored in `model/config.json` → `calibration`.

**From signal to probability.** One curve form throughout, p = pmax · (1 − exp(−x / scale)), fitted by maximum likelihood:

| Product | x | Meaning |
|---|---|---|
| Hourly map | p_raw at that hour | Chance of a report within 25 mi **in that hour** |
| 4-hour period | highest p_raw in the 4 hours | Chance of a report within 25 mi during the 4 hours |
| Whole run / day | highest p_raw over the period | Chance of a report within 25 mi during the period, the same definition as SPC's outlooks |
| Any severe | the same, on 1 − (1−p_tor)(1−p_hail)(1−p_wind) of the raw signals | — |

**"If storms form"** shows the hourly probability with coverage set to 100%. **"If a supercell forms"** maps SPC's conditional table (the SHARPpy/SPC sounding inset, from Thompson et al. 2012): the chance of an EF2+ tornado given a right-moving supercell, by effective-STP band (6% below 0.1 … 25% for 2–4, 32% for 4–6 … 58% above 10). It is shown where STP ≥ 0.5, and it is the closest thing to "how dangerous is this environment" for a tornado day. **Smoothing**: the checklist fields are smoothed with a 30 km Gaussian before use; coverage is already a 100 km neighborhood mean.

Hourly numbers are naturally small, because a report near one point within one particular hour is rare. Compare **period** maps with SPC's outlook, not hourly ones.

### 4.5 Flash flood score
A **checklist score, not a calibrated probability**. It is the weighted mean of the share of favorable rows in the Flash Flood sheet's Section 1 (precipitation efficiency: PW against the monthly climatology, warm-cloud depth, CAPE shape, NCAPE, low and mid-level RH; weight 60%) and Section 2 (slow storm motion from the cloud-layer mean wind and the Corfidi vectors; 40%). Section 3 needs FFG, AWIPS and local knowledge, and is left out.
- **Products**: the score × storm coverage, and the score "if storms form".
- **Periods**: show the worst hour.
- **Verification**: flash flood Local Storm Reports (◆) are plotted for comparison.

---

## 5. Calibration and verification

### 5.1 How the model was fitted
- **Data**: the saved past cases, each a 09Z RAP run with hours f04–f27 (13Z–12Z) on the full grid, plus that day's SPC filtered reports. Fitting uses every other grid point.
- **Honesty check**: every skill number below is **leave-one-case-out**. The model is refitted without a case, then scored on it.
- **Refit**: `python model/fit_calibration.py --cases <cases> [--write]`. Changing `storm` or `calibration` in `config.json` re-derives every saved case at the next site update (`recal_cases.mjs`, then `verify.py --rescore`), because the cases store the inputs (reflectivity, checklist fields and parameters). No archive re-runs are needed.

**Fitted 2026-12-12 on the 11 notable events** — day (13Z–12Z) Brier skill against climatology, leave-one-case-out, with a report within 40 km as the observation:

| | Ingredients model | Earlier checklist-share model | SPC 1300Z Day 1 (same days) |
|---|---|---|---|
| Tornado | +0.112 (with time of year; +0.095 without) | +0.096 | +0.102 |
| Hail | +0.166 | +0.102 | +0.168 |
| Wind | +0.217 | +0.150 | +0.230 |
| Any severe | +0.28 | +0.24 | +0.32 |

Ability to tell event areas from non-event areas (ROC area, day): tornado 0.93 (SPC 0.93), hail 0.92 (SPC 0.89), wind 0.88 (SPC 0.91). Hourly ROC area improved from 0.89 / 0.83 / 0.72 (checklist share) to 0.93 / 0.93 / 0.89.

What the fitted weights say:
- **Tornado** probability rises with effective STP, effective SRH, shear and SHERBE, and falls with a higher LCL and stronger CIN.
- **Hail** is driven mostly by SHIP.
- **Wind** is driven by coverage, effective shear and the 0–3 km lapse rate.
- **The checklist's own share-score adds little once the raw ingredients are in.** The information is there, but the thresholds throw much of it away.

### 5.2 Known limitations
- **Event-day bias.** All 11 notable events are big days, so the fitted probabilities run high on ordinary days. Wind peaks near 60–80% on most event days. To fix this, 26 randomly chosen ordinary days, 14 warm-season and 12 cool-season (`"calib": true` in `presets.json`), are run and used for fitting only; they are not shown on the site. The model will be refitted once they are in.
- **Season.** Before the time-of-year term, cool-season days ran low and warm-season days high: on Dec 10 2021 the average tornado forecast was 0.020 against 0.034 observed. Tornado is now balanced (0.038 vs 0.034). Wind and hail still lean low on cool days and high on some summer days, which the cool- and warm-season calibration days should fix.
- **Small sample.** Eleven days is enough for broad calibration, not fine detail. Expect it to keep improving as cases are added.
- **RAP-only.** The model sees one RAP run. Convective mode, timing errors and mesoscale boundaries the RAP misses are invisible to it.
- **Coverage depends on RAP reflectivity.** If the RAP has no storms, probabilities are low no matter how good the environment is. The "if storms form" products show the environment alone.

### 5.3 Scorecard (daily, automatic)
Each day the model's 13Z–12Z forecast (09Z RAP) and SPC's 1300Z Day 1 are scored against **practically perfect** fields (Hitchens et al. 2013 method: reports on an ~80 km grid smoothed with a σ = 120 km Gaussian, approximately the chance of a report within 25 mi). The Scorecard shows:
- Brier score and Brier skill against a no-forecast reference;
- model-vs-SPC skill;
- reliability (forecast probability against observed frequency, binned 2/5/10/15/30/45/60%);
- maps for each day.

The same scoring is used in each past case's verification box ("vs SPC" = Brier skill of the model against SPC; positive = model better).

---

## 6. Past cases

- **Notable events** (Run menu) are listed in `model/presets.json`. Uploading a changed list runs any event not yet saved (the *Run preset cases* Action, one event at a time, ~15–20 min each). Any other date: **Actions → Run a past case**.
- Each case stores:
  - every hour's checklist fields, parameters and RAP reflectivity, gzip-compressed and unpacked by the page;
  - the probabilities;
  - that day's SPC reports and IEM flash flood reports;
  - SPC's 1300Z outlook polygons;
  - the verification scores.
- Cases live on the repository's `cases` branch, so `main` stays small.
- **On the map**: reports are drawn as ▲ tornado, ● hail, ■ wind and ◆ flash flood, within ±1 h of an hour or within a period. **SPC's outlook** is a separate product.
- **Radar** (checkbox): the NEXRAD base-reflectivity composite from IEM's archive at the hour shown, under the contours. Single hours only.
- **Click any point**: "Open sounding + checklist here" loads the Soundings tab at that place and case time.

---

## 7. Repository layout

| Path | What |
|---|---|
| `index.html` | The whole site (single file; the dashboard plus the Soundings, Contour Model and About views; d3-contour inlined). |
| `model/config.json` | Domain, hours, checklist groups, storm coverage, calibration (all tunable). |
| `model/presets.json` | Notable events and calibration days. |
| `model/rap_fetch.py`, `build_profiles.py` | Download and regrid RAP. |
| `model/run_model.mjs`, `model_worker.mjs`, `lib/` | Per-point sounding analysis and checklist (the same JS as the page). |
| `model/calib.mjs` | Storm coverage and probability calibration (shared by new runs and saved cases). |
| `model/fit_calibration.py` | Fits the calibration to saved cases. |
| `model/recal_cases.mjs`, `site_cases.py` | Re-derive and re-index saved cases at each site build. |
| `model/verify.py`, `reports.py` | Scorecard, case scoring, report collection. |
| `model/run_hourly.sh`, `run_daily.sh`, `run_case.sh`, `assemble_site.sh` | What the Actions run. |
| `.github/workflows/` | `contour-model.yml` (hourly and deploy), `scorecard.yml` (daily), `case.yml` (one past case), `presets.yml` (notable events). |

---

## 8. References
- Bolton, D., 1980: The computation of equivalent potential temperature. *Mon. Wea. Rev.*
- Bunkers, M. J., et al., 2000: Predicting supercell motion using a new hodograph technique. *Wea. Forecasting.*
- Thompson, R. L., et al., 2003, 2007, 2012: Supercell and tornado environments; effective-layer STP; convective modes and EF2+ probabilities. *Wea. Forecasting.*
- Sherburn, K. D., and M. D. Parker, 2014: Climatology and ingredients of significant severe convection in high-shear, low-CAPE environments (SHERB). *Wea. Forecasting.*
- Hitchens, N. M., H. E. Brooks, and M. P. Kay, 2013: Objective limits on forecasting skill of rare events (practically perfect forecasts). *Wea. Forecasting.*
- SHARPpy (Blumberg et al. 2017) and MetPy: reference implementations for the sounding parameters.

---

## 9. Change log (what was built)
- **V4**: Soundings tab (RAOB, VAD, BUFKIT and Open-Meteo models, skew-T and hodograph, SPC-style parameter panel); RAP and RRFS added; SondeHub link.
- **V4.2**: Meso checklist (office spreadsheet automated, with fixes listed in 3.3).
- **V5.0**: Contour Model (hourly RAP grid, checklist at every point, storm coverage, probabilities, flash-flood score), Scorecard, past cases (case time on the Soundings tab; *Run a past case*; notable events), storm-report overlays.
- **Dec 12 2026**:
  - **Model**: recalibrated (35 dBZ / 100 km storm coverage), then the **ingredients model** fitted to the 11 notable events, with saved cases re-derived on every deploy. Added time-of-year terms (kept per hazard only where they improve leave-one-out skill: tornado for now) and 12 cool-season calibration days.
  - **Checklist**: failed-condition and HSLC/ingredients notes on the threat boxes.
  - **Page**: radar overlay for past hours, "if storms form", "EF2+ if a supercell forms" and raw-checklist products, finer hourly color steps, the base map retries automatically, and this About page.
