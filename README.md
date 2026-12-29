# Severe_WX_Site — SPC Mesoanalysis Dashboard, Soundings & Contour Model

*Built from the NWS Jackson KY "SPC Mesoanalysis Dashboard". Everything on the original dashboard is still here; this document covers what was added, where every number comes from, and how the models work.*

This page is generated from the same file as the repository's `README.md`, so the two always match.

---

## 1. What is on the site

| Tab | What it does |
|---|---|
| **Severe / Winter / Hydro / Discussions** | The original dashboard: SPC mesoanalysis images, outlooks, watches/warnings and discussions for the selected sector and WFO. Unchanged. |
| **Soundings** | Observed (RAOB), radar-derived (VAD) and model soundings and hodographs for any point and time, an SPC-style parameter panel, and the **office mesoanalysis checklist** filled in automatically. Works for live data and past cases. |
| **Radar** | A full-screen GR2/AWIPS-style NEXRAD Level II workspace: live, archive, notable events or your own files; every tilt; clickable radar sites, basemaps, towns, interstates, live and archived warnings/watches, GLM lightning and colour tables; reflectivity, velocity, SRV, spectrum width, dual-pol (ZDR, CC, KDP, PHIDP), rotation, composite reflectivity, echo tops and VIL. |
| **Hazard Services (in the Radar tab)** | Warning practice laid out like AWIPS HS-Convective: Console, Storm Track Tool with Drag Me To Storm, Hazard Information Dialog, Product Editor with real-format TOR/SVR/SVS (NEW, CON, CAN, EXP, COR), displaced real time on past cases or live data, and a scorecard against storm reports and the real warnings. Practice only; nothing is sent. |
| **Contour Model** | Gridded severe-weather probabilities (any severe, tornado, hail, wind) with SPC-style intensity (CIG) hatching, plus a flash-flood score, from the latest **RAP, HRRR and RRFS** (every hour) and **ECMWF (Euro) and REFS** (every 6 hours). The **last 24 RAP runs** can be looked back at. It also has saved **past cases** (including hindcasts of older events) with storm reports, SPC's outlook, radar, and a **Scorecard** that verifies the model against SPC every day. |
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
| NEXRAD Level II on AWS (`unidata-nexrad-level2`, real time `unidata-nexrad-level2-chunks`) | Radar tab | 1991 on; chunks 24 h |
| IEM storm-based warnings (`/geojson/sbw.geojson?ts=`), SPC watches (`/json/spcwatch.py?ts=`), special weather statements (`/geojson/sps.py?valid=`) | Radar tab warning, watch and SPS polygons, live or at each frame's time | Polygon warnings since Oct 2007 |
| SSEC RealEarth tiles (GOES GLM flash extent density) | Radar tab lightning | A few days |
| IEM county lists by office (`/api/1/nws/ugcs.json?wfo=`), warnings issued in a window (`/api/1/vtec/sbw_interval.geojson`), product text (`/api/1/nwstext/`), storm reports (`/geojson/lsr.geojson`) | Hazard Services: the office's counties, the scorecard and the real products | Polygon warnings since 2007 |
| NWS API (`api.weather.gov/points`, `/offices`) | Hazard Services: the radar's forecast office, its name and time zone | Current |
| NOAA MRMS (`noaa-mrms-pds` on AWS, NOAA Open Data Dissemination) | Radar/HS: MRMS reflectivity, AzShear, rotation tracks, MESH, rain rate and QPE | — |
| US Cities Database (kelvins/US-Cities-Database, MIT), towns not in GeoNames → `towns_us.json` | Radar: small towns at close zoom | — |
| Natural Earth roads (`ne_10m_roads`, public domain), US interstates and US highways → `roads_us.json` | Radar: interstate and highway lines | — |
| GeoNames populated places (via the `cities.json` and `all-the-cities` packages, CC BY 4.0), US places with populations → `places_us.json` | Hazard Services: "located near…", locations impacted and pathcast towns | — |
| NSF Unidata AWIPS Hazard Services source (`github.com/Unidata/awips2-hazards`, branch `unidata_23.4.3`) | Hazard Services HID choices, product wording, CTAs and Storm Track Tool geometry (read only, rewritten in JavaScript) | — |
| Esri tiles (Dark/Light Gray Canvas + reference labels, Street, Imagery, Shaded Relief, Topo, Transportation); optional CARTO basemaps with a key | Radar tab basemaps, town labels, interstates | — |
| NOAA HRRR on AWS (`noaa-hrrr-bdp-pds`), NOMADS | Contour model: HRRR 3 km (pressure-level + surface files) | Live (AWS keeps years) |
| NOAA RRFS / REFS on AWS (`noaa-rrfs-ops-pds`), NOMADS (`com/rrfs/prod`) | Contour model: RRFS 3 km deterministic; REFS = RRFS ensemble members (operational since Nov 2026) | Live |
| ECMWF open data, IFS 0.25° (`data.ecmwf.int/forecasts`, AWS mirror `ecmwf-forecasts`) | Contour model: Euro, 3-hourly, 13 pressure levels. © ECMWF, licensed under CC BY 4.0 | Live (a few days) |
| SPC storm reports (filtered CSVs) | Verification, report overlays | All past days |
| SPC Day 1 1300Z probabilistic outlook GeoJSON | Scorecard comparison, case overlays | Archive by year |
| IEM Local Storm Reports (`/geojson/lsr.geojson`) | Flash flood reports | Long archive |
| IEM NEXRAD composite WMS-T (`/cgi-bin/wms/nexrad/n0q-t.cgi`, layer `nexrad-n0q-wmst`; `n0r-t.cgi` / `nexrad-n0r-wmst` before Feb 2011) | Radar overlay on past cases and past hours | n0q every 5 min since 2011-02-16; n0r (5 dBZ steps) since 1995 |
| NCEI RUC analyses (`model-ruc252anl`, 20 km, GRIB1, hourly) | Hindcast cases from Jan 2005 to Apr 2012 (before the RAP archive) | 2005-01-01 to 2012-05-01 |
| NCEI North American Regional Reanalysis (`model-narr-a-files`, grid 221, 32 km, 3-hourly) | Hindcast cases before 2005 | 1979 on |
| IEM N0R national radar mosaics (`/archive/data/YYYY/MM/DD/GIS/uscomp/n0r_*.png`) | Storm placement for hindcast cases (the old analyses have no reflectivity) | 1995 on |
| NWS map services (`mapservices.weather.noaa.gov`) | Base maps (states, counties, CWAs) | — |
| SPC `getPointValues.php` | Optional "Use SPC mesoanalysis (now)" in the checklist | Current hour only; often blocked by the browser |

---

## 3. Soundings tab

### 3.1 Loading a profile
- **Pick a location**: click the map, type `lat, lon`, a WFO, or a radar ID, or pick a county seat in your CWA.
- **Model**: BUFKIT sites (RAP default, HRRR, RRFS, NAM, GFS: the nearest site, on native model levels) or any point (Open-Meteo HRRR, RRFS, GFS on pressure levels).
- **Run**: beside the model, pick **Latest run** or any of the last 36 hourly runs (RAP, HRRR, RRFS) or last 16 six-hourly runs (NAM, GFS); for a past case the list counts back from the case time. ◀ / ▶ load the next older or newer run straight away, keeping the same valid time, so with **keep earlier ones (compare)** ticked you can stack several runs on one skew-T. (The any-point models always use the latest run, or a reanalysis for a past case, so the menu is greyed out for them.)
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

**Season thresholds** (the *Thresholds* menu in the checklist header: *Auto*, *Warm season*, *Transition*, *Cool*). **Warm season is the spreadsheet exactly.** Auto picks by month: Nov–Feb cool, Mar/Apr/Oct transition, May–Sep warm. The choice is remembered in the browser, and the threat boxes and the copied summary say which set was used. Only the **instability** gates (and the DCAPE gates of the wind sheet) are lowered; shear, helicity, lapse-rate and composite rows keep the spreadsheet's values, because cool-season severe weather is driven by strong shear and forcing, not by CAPE.

| Gate | Warm (spreadsheet) | Transition | Cool |
|---|---|---|---|
| CAPE rows (Quick Meso, hail tri-level, wet microburst SBCAPE) | as in sheet | × 0.7 | × 0.4 |
| DCAPE rows (Quick Meso, QLCS) | as in sheet | × 0.75 | × 0.5 |
| Tornado "High": MLCAPE | ≥ 1500 | ≥ 1000 | ≥ 500 |
| Hail "severe": MUCAPE / 700–500 mb lapse rate | ≥ 1000 / ≥ 6.0 | ≥ 750 / ≥ 6.0 | ≥ 500 / ≥ 5.5 |
| Wind "QLCS favorable": DCAPE / MUCAPE / effective shear | ≥ 900 / ≥ 2000 / ≥ 20 kt | ≥ 650 / ≥ 1000 / ≥ 30 kt | ≥ 400 / ≥ 250 / ≥ 35 kt |

Where the cool-season numbers come from:
- **HSLC definition** (Sherburn & Parker 2014; Schneider et al. 2006): SBCAPE ≤ 500 J/kg, MUCAPE ≤ 1000 J/kg and 0–6 km shear ≥ 35 kt. That is where the cool-season wind gates (MUCAPE ≥ 250 with stronger shear) and the higher effective-shear requirement come from.
- **Weak-CAPE tornadoes** (Guyer & Dean 2010): more than half of tornadoes in their weak-instability sample had MLCAPE under 250 J/kg.
- **Cool-season significant tornadoes** (Guyer et al. 2006, Gulf Coast states): F2+ environments typically had MLCAPE of roughly 900–1700 J/kg, well below warm-season Plains values. So the cool tornado gate is 500 J/kg (a third of the sheet's 1500) and the transition gate 1000.
- **Hail** in the cool season is mostly marginal-to-severe with lower freezing levels, so the MUCAPE gate halves and the lapse-rate gate eases to 5.5 °C/km.

On the Mayfield profile (MLCAPE ~1480, ESRH ~445, effective STP ~3), *Warm* reads tornado **Low** (1484 < 1500), while *Transition* and *Cool* read **High**. *Cool* also reads "Strong winds from QLCS favorable" (DCAPE 622 ≥ 400). The contour model always uses the warm-season (spreadsheet) gates, because its probability model was fitted on them; its time-of-year terms handle the season instead.

### 3.4 Skew-T overlays, hover readout and omega
- **Always drawn**: the freezing level (0 °C, blue), −10 °C (teal), −20 °C (purple) and the **PBL top** (brown), each labelled in kft AGL. The PBL top is the first level where the virtual potential temperature exceeds the surface value by 0.5 K (a parcel-method mixed-layer depth).
- **Toggles** (above the plots): the **hail growth zone** (−10 to −30 °C, green band) and the **dendritic growth zone** (−12 to −18 °C, blue band).
- **Hover**: move the mouse over the skew-T for that pressure level's height AGL, temperature, dewpoint, RH, wet-bulb, θe, mixing ratio, wind, omega and the parcel's temperature and buoyancy.
- **Omega**: model vertical velocity in µb/s (negative = rising), drawn as bars along the **left** side (so they don't cover the traces, parcel and level labels), red for rising and blue for sinking, scaled to the profile's strongest value. BUFKIT supplies OMEG directly. For Open-Meteo profiles, `vertical_velocity` is converted to µb/s (from Pa/s, or from m/s through ω = −ρgw). RAOBs and VADs have no omega.

- **Skew**: a −40 to 50 °C bottom axis with a gentle skew (about 80 °C from 1050 to 100 hPa), so a normal temperature trace leans to the left with height, as on Pivotal Weather / SHARPpy charts.

### 3.5 Streamwise vorticity (hodograph box and parameter panel)
Horizontal vorticity is ω = k × ∂**V**/∂z. The part along the storm-relative inflow, ω_s = ω · (**V** − **C**) / |**V** − **C**|, is the streamwise vorticity that a storm's updraft tilts into rotation. It is computed every 10 m from the interpolated wind profile, using the storm motion selected for the hodograph (Bunkers right by default, left, mean wind or custom), so it changes when you change the motion. Shown for **0–500 m** and **0–1 km**: the layer-mean ω_s and the **streamwiseness** (Σω_s / Σ|ω|: ≥ 80% highly streamwise, 50–80% mostly, < 50% crosswise-dominated).

| Tier (0–500 m mean ω_s) | s⁻¹ | Basis |
|---|---|---|
| Weak | < 0.010 | — |
| Marginal | 0.010–0.015 | — |
| Favorable | ≥ 0.015 | Goldacker & Parker (2021): low-level updraft and mesocyclone strengthening once 0–500 m streamwise vorticity exceeds ~0.015 s⁻¹ (with 0–500 m SRH ≳ 110 m²/s²) |
| Strong | ≥ 0.025 | About the level of the VORTEX2 tornadic composite (Coffer & Parker 2017, 2018; Parker 2014), whose 0–500 m SRH was roughly double the nontornadic composite's. This value is derived from those composites, not quoted from a paper. |
| Extreme | ≥ 0.040 | Top of the observed range in strongly forced outbreaks |

As a check, the mean streamwise vorticity times the storm-relative inflow speed times the layer depth is about the layer's SRH.

---

## 3B. Radar (NEXRAD Level II)
A GR2/AWIPS-style radar workspace that runs entirely in the browser. Clicking **Radar** fills the whole window with the map, with controls around the edges: data source and loop along the top, products and tilts on the left, tabs and panel layouts above the map, and the cursor readout and colour scale along the bottom. Map layers, colour tables, warnings, MRMS options and saved settings are in the **⚙ Display** dialog in the top bar (drag it by its title; Esc closes it); clicking a warning shows its details in a small box over the map. **◀ Dashboard** (or Esc) goes back. It is the first step toward Hazard Services–style warning practice (next).

- **Data**: NEXRAD Level II from the NSF Unidata / NOAA archive on AWS: `unidata-nexrad-level2` for completed volumes (back to the 1990s), `unidata-nexrad-level2-chunks` for the real-time feed (each volume arrives in chunks while it is scanned; the chunk feed keeps 24 h). **Live** shows the newest archived volumes plus the volume in progress, refreshed every 30 s, with the scan age in the top bar (orange when older than 15 min). **Archive** loads any date/time; **Events** jumps to notable cases (some from more than one radar, such as Apr 2 2025 from KPAH, KVWX and KNQA) and to ten **mystery practice cases**, listed only by a letter and radar so the outcome isn't given away (open ⏱ Sim and press **Reveal case** to see which event it is); **File** (or drag and drop) opens Level II files from your computer, which also works if the AWS buckets ever refuse requests from the page.
- **Changing radars**: pick a site from the list, or click any radar square on the map. In Live mode the new site loads live; in Archive and Events it loads the same time from the new radar, keeping your map view.
- **Decoding**: done in a Web Worker by `radar_core.js`. It handles bzip2-compressed Archive II records, message 31 (2008 on, dual-pol) and legacy message 1 (the 1990s–2008 format), and was checked gate for gate against MetPy's Level II reader on five sample files (1999, 2013, 2015, 2017 and 2020; mean values agree exactly). Values stay as the radar's 8/16-bit words until shown, so about 8 volumes fit in memory for looping.
- **Tilts**: every elevation in the volume, with split cuts (surveillance + Doppler at the same angle) shown as one tilt. Repeated scans are listed as their own entries and labelled: **SAILS n** for the extra low-level (0.5°) scans of SAILS / MESO-SAILS, **MRLE n** for the mid-volume rescans of the next few tilts. With *Step through SAILS / MRLE rescans* on (Radar tab of ⚙ Display, default), ← → and the loop step through those rescans as their own frames when the active panel shows a tilt that has them, so the low-level loop updates every couple of minutes like in AWIPS. Which rescans exist depends on the VCP the radar ran.
- **Tabs and panels**: like AWIPS editor tabs, **+** adds a tab (double-click a tab to rename it, ✕ closes it); each tab keeps its own radar site, view and layout. Loading a notable event (or switching to another one) moves every open tab to the event's radar and re-centres it on the case, so all tabs show the same case. **1 / 2 / 4 / 6 / 9** split the tab into panels showing the same radar, time and place, each with its own product and tilt (defaults: 2 = REF, VEL; 4 = REF, VEL, CC, ZDR; 6 adds SRV and KDP; 9 adds SW, rotation and MRMS reflectivity). Click a panel to make it active (blue outline); the product list, hotkeys and colour table then apply to it. Tilting (↑ ↓, Page Up/Down, or a tilt button) moves every panel together, each from its own elevation for ↑ ↓. Pan, zoom and the loop move all panels together, and a cursor cross shows the same spot in every panel.
- **MRMS** (Multi-Radar Multi-Sensor, NOAA, from the `noaa-mrms-pds` archive on AWS, CONUS at about 1 km every 2 minutes, available from October 2020): listed under **MRMS** in the product list so any panel can show them: seamless hybrid-scan reflectivity, reflectivity at lowest altitude (**RALA**), composite reflectivity, 0–2 km and 3–6 km AzShear, 30/60/120-minute rotation tracks, MESH and 60-minute / 24-hour MESH tracks, precipitation rate, radar-only QPE (1, 3, 6, 24 h) and multi-sensor 1 h QPE. Each field is the newest one at or before the frame's time (within 10 minutes, or about an hour for the hourly QPEs). The GRIB2 files (PNG packing) are decoded in the browser's worker and cut to the area around the radar. The MRMS tab of ⚙ Display sets the opacity and can underlay an MRMS field beneath the single-radar data. Older cases (before October 2020) show "MRMS not available". **FLASH**: CREST maximum unit streamflow and hydrophobic CREST maximum unit streamflow (m³/s/km²; about 2 = minor, 5 = moderate, 10+ = significant flash flooding).
- **Base products**: reflectivity, velocity, spectrum width, ZDR, CC, PHIDP. Dual-pol fields are hidden where reflectivity < 5 dBZ (*Clean dual-pol*). Range-folded gates are purple.
- **Derived products** (computed in the browser):
  - **SRV**: velocity minus the storm motion's component along each radial. ⚙ Display → Radar → **SRM source** picks the motion, like AWIPS: **Custom** (typed direction it comes from and speed), the **Hazard Services storm track** (the selected or newest hazard), or **Bunkers right mover**, **Bunkers left mover** or **0–6 km mean wind** computed from the radar's own VAD wind profile (Level 3 NVW) at the frame or sim time, refreshed every 10 minutes.
  - **KDP**: from PHIDP, close to the RPG method: in echo ≥ 10 dBZ with CC ≥ 0.9 (≥ 0.85 in cores of 40 dBZ and up, so hail cores keep KDP), PHIDP is unwrapped across 360°, noisy non-weather gates are dropped by their PHIDP texture, short gaps are bridged, a 5-gate median smooths it, and KDP is half the least-squares slope over about 2 km in heavy echo (≥ 40 dBZ) or 6 km in light echo; −2 to 10 °/km.
  - **Rotation**: azimuthal shear, the velocity difference across ~2° of azimuth divided by the arc length, in echo ≥ 20 dBZ beyond 5 km, 3×5 median filtered. Differences are wrapped into ±Nyquist, so aliasing doesn't break it. A simple stand-in for MRMS's LLSD shear (shown as ×10⁻³ s⁻¹). Ground clutter near the radar can show up.
  - **Composite reflectivity, echo tops (18 dBZ), VIL**: from all tilts on the lowest tilt's grid with the 4/3-earth beam height; VIL = Σ 3.44×10⁻⁶ Z^(4/7) Δh with Z capped at 56 dBZ; tops and VIL within 230 km.
  - **Dealiasing** (option, experimental): each radial is unfolded against the previous radial and the gates inside it, starting from the smoothest radial, then gates that disagree with their neighbourhood by more than the Nyquist interval are refolded. It recovers most folded areas but can over-unfold next to very strong couplets, so raw velocity is the default.
- **Map**: Web Mercator, like other web maps, so standard map tiles line up. The radar's polar data are reprojected on the graphics card pixel by pixel (great-circle range and azimuth from the radar), so range and azimuth stay exact. Drag to pan, scroll to zoom.
  - **Basemaps**: Dark gray, Light gray, Streets, Satellite, Terrain (shaded relief) and Topographic (all Esri, no key needed), or plain black. Radar opacity is adjustable. CARTO's Dark, Light and Voyager styles are also listed: CARTO now watermarks tiles requested without a key, so they unlock when you paste a free CARTO basemaps key (carto.com/basemaps/apikey) in the *CARTO key* box; the key is kept only in that browser.
  - **Cities & towns**: drawn by the page on top of the radar, in bold white with a black halo; bigger towns first, more as you zoom in, and labels never overlap. The GeoNames list (`places_us.json`, about 17,400 places with populations) is joined at close zoom by about 18,000 smaller towns and communities (`towns_us.json`). If that file is missing, the basemap's label tiles are used. **Interstates & roads**: interstates in blue with a dark casing and route shields, plus US highways once zoomed in, from Natural Earth (`roads_us.json`); Esri's transportation tiles are the fallback.
  - **Layer list**: like AWIPS, the bottom right of each panel lists what is loaded there in the layers' own colours: the radar or MRMS product with tilt, time and site, any MRMS underlay, Hazard Services and CWA lines, warnings, watches, statements, lightning, towns, highways, counties, range rings, radar sites and the basemap. Click a line to hide that layer (it turns grey and stays listed) and click again to show it. ⚙ Display → Map can turn the list off.
  - **Sample** (tab bar, or **Q**): like AWIPS Sample, every panel shows the value of its product (and any MRMS underlay) right at the cursor, with range, azimuth and beam height. In a multi-panel layout the panel under the mouse shows the normal pointer and the others show a crosshair at the same spot.
  - **Hail heights in Sample** (⚙ Display → Radar, on by default): Sample also lists, for the column under the cursor, the top of the **50 dBZ** echo against the **−20 °C** height, **60 dBZ** against **−20 °C**, and **65 dBZ** against **−30 °C**, plus how far the 50 dBZ top is above **0 °C**. A ▲ (and colour) marks a height at or above its level — the usual large and very large hail discriminators. The tops come from every elevation of the volume at that point (interpolated between the tilts above and below the threshold; ≥ means the top tilt still has it), in kft MSL. The 0 / −20 / −30 °C heights come from the model sounding at the radar for the frame time (Open-Meteo; ERA5 reanalysis for older cases); type your own (kft MSL, from a sounding or your office's) in **Levels** to use those instead.
  - **Counties and states**: US Census lines via the `us-atlas` package (counties appear once zoomed in), drawn with a dark casing so they show over the radar. **Range rings** every 25 nm.
  - **Radar sites**: every NEXRAD, clickable (above).
- **Warnings and watches** (Iowa Environmental Mesonet), each with its own switch:
  - **Warnings**: storm-based polygons for tornado (red), severe thunderstorm (yellow), extreme wind (magenta), flash flood (green), special marine (orange), snow squall and dust storm warnings. Emergencies, PDS and catastrophic/destructive tags get a heavier outline.
  - **Watches**: SPC tornado (yellow, dashed) and severe thunderstorm (pink, dashed) watches. **Special weather statements** with polygons are optional.
  - In **Live** they refresh every 30 s. In **Archive, Events and File** the warnings in force at each frame's time are shown, so they step with the loop. Polygon warnings began in October 2007, so older events show watches only.
  - Click a polygon for its type, office and number, valid times, impact tags (tornado observed/radar indicated, damage threat, hail size, wind) and a link to the full text. **Active in view** on the right lists everything on screen; click one to zoom to it.
- **Lightning**: GOES GLM flash extent density tiles from SSEC RealEarth, shown above the radar. The tiles are only kept for a few days, so lightning works in Live mode and recent archive times; for older events the panel says so.
- **Colour tables**: reflectivity (also used for composite) has NWS standard, AWIPS classic (stepped), smooth spectrum, storm-structure and grayscale-with-cores tables; velocity (also SRV) has a GR-style table (the default: saturated greens and reds from a few knots out, grey only within ±1 kt, like GRLevel3/GR2Analyst), the older muted table and high-contrast. **Import .pal** loads a GRLevelX-style palette file (`Color:`, `Color4:`, `SolidColor:` lines; `Product:` and `Units:` are read, and velocity tables in mph or m/s are converted to knots). Imported tables and your choices are remembered in this browser, as are the map layers and site.
- **Keys**: ← → frames (in a sim they stop at the newest and oldest scans instead of wrapping round); ↑ ↓ or Page Up/Page Down step through the volume's elevations from lowest to highest (each tilt of the same volume; SAILS / MRLE repeat scans are skipped and are reached with their own tilt buttons, listed right after their elevation, or with ← → when *Step through SAILS / MRLE rescans* is on); space loop; products by letter as in GR2Analyst: **R** reflectivity, **V** velocity, **S** storm-relative velocity, **W** spectrum width, **Z** ZDR, **C** CC, **K** KDP, **P** PHIDP, plus **T** rotation, **M** composite, **E** echo tops, **L** VIL (each product button shows its letter); 1–9 still work; Esc back to the dashboard. Every tilt in the volume is listed, including the extra SAILS/MESO-SAILS low-level scans. Readout: value, lat/lon, range (nm) and azimuth from the radar, and beam height above radar level.

- **DRT (displaced real time)**: in Archive or Events, **DRT ▶** plays the case forward like live data from the newest loaded scan, at ×1, ×2, ×4, ×8 or ×16, with Pause.
- **⏱ Sim (simulation controls)**: a dialog for running a case as a sim. Pick the **start time** (date and time, typed in the radar's local time, UTC or your own time from the menu beside it, a slider from 6 hours before to 3 hours after the case time, or quick buttons −3 h … case time; the start you pick is remembered per case), optionally clear the Hazard Services practice hazards, and press **Start sim at this time**: the scans before that time are loaded as the loop and the clock runs from there. While it runs: speed ×1–×16, **+1 / +5 / +15 min** to skip ahead (scans in between are loaded), **−5 min** to restart a little earlier, Pause/Resume, Stop, and **Pause automatically at** a UTC time (for a briefing or a break). The dialog shows the sim clock, minutes since the start and when the next volume will arrive. Each volume appears 30 seconds after it started (when its lowest sweep is complete), and each higher tilt and each SAILS/MRLE rescan becomes available 30 seconds after that sweep's own time, so the picture is never ahead of the DRT clock; tilt buttons for sweeps that haven't arrived yet are greyed out. While you are on the newest frame, the display follows the newest 0.5° rescan as it arrives. Warnings, watches, statements, LSRs and lightning follow the DRT clock each minute. Changing radar during DRT keeps the clock. The top bar shows the DRT clock.
- **Case links**: in Events or Archive, **📈** (top bar) or **📈 Mesoanalysis** (⏱ Sim) opens a new tab laid out like the dashboard's mesoanalysis section with SPC's archived hourly mesoanalysis (CONUS sector, 2005 on) for the sim time and the 6 hours before; live outlooks, alerts and watches are hidden there. **📄 NWS event page** (⏱ Sim) opens the NWS office's write-up of the event when there is one (for a mystery case only after **Reveal case**).

## 3C. Hazard Services (warning practice)
Two buttons in the radar's top bar open it, as in CAVE: **HS – Convective** (yellow tile, H and red tornado) for tornado and severe thunderstorm warnings and special weather statements, and **HS – Hydro** (yellow tile, H and rain cloud) for flash flood warnings and flood advisories/warnings. The **Convective / Hydro** switch at the left of the Console does the same; each shows only its own hazards. The **Console** docks under the map, the **Hazard Information Dialog (HID)** opens on the right, and the **Product Editor** opens over the map. The CWA boundary options are in ⚙ Display → Map. The Console and HID copy CAVE's field layout in its light-gray look. Everything is practice: products are only shown and saved in your browser session, never sent, and ETNs are practice numbers.

**Where the behaviour comes from.** The HID choices, the product wording and the Storm Track Tool's polygon sizes follow the AWIPS Hazard Services baseline source that NSF Unidata publishes (`Unidata/awips2-hazards`, branch `unidata_23.4.3`, merged from NWS build 23.4.2). That source was only read, not run, and its logic was rewritten in the page's JavaScript. The files used:
- `MetaData_TO_W.py`, `MetaData_SV_W.py` and `CommonMetaData_Convective.py` for the HID;
- `IBW_InformationDictionary.py` and `IBW_Text.py` for HAZARD/SOURCE/IMPACT and the tags;
- `CallsToActionAndImpacts.py` and `ShortFuseUtilities.py` for the calls to action and the SVR smart CTA;
- `IBW_TOR_SVR_SVS_Formatter.py`, `HazardProductParts.py`, `TextProductCommon.py` and `AttributionFirstBulletText_TOR_SVR_SVS.py` for the product layout and the basis sentence;
- `HazardTypes.py` for durations and end-time rounding;
- `StormTrackTool.py` and `PointTrack.py` for the polygon.

Your office's local overrides (its own CTAs, durations, wording or area descriptors) aren't included.

**Clock.** In **Live** mode the clock is real time. For a past case, load it under Events or Archive and press **DRT ▶**; the Console clock shows `DRT` and new scans arrive as time passes. Without DRT the clock is stopped at the newest scan.

**Office.** The office comes from the radar's location (NWS API), with its name, time zone and WMO header region. Its counties come from IEM. Every office's boundary is drawn in white, with the office you're warning for in yellow; in ⚙ Display → Map you can switch the boundaries or the other offices off, or pick a different warning office. Change it under **Setup**, along with your signature, default durations, clipping to the office's counties, and the outline. **Hide real XXX warnings** (on by default) hides the real warnings and special weather statements from your practice office on the map so they don't give the answer away; neighbouring offices' products still show.

**Workflow.**
1. **Storm Track** (Console) opens the Storm Track Tool dialog: pick **TO.W** or **SV.W** and **One Storm** or **Line of Storms**. Only the **Drag Me To Storm** dot (or, for a line, three dots: two ends and a middle) appears at the map centre, with no polygon yet. A line is first dragged as a whole: grab it anywhere (a dot or the line) and drop it roughly on the storms. After that each dot moves on its own to shape the line, and grabbing the line between the dots still moves the whole line.
2. Drag the dot onto the storm (for a line, each of the three dots moves on its own like a vertex, so the line can bend; one track runs from the middle dot) on the newest frame and release: the track and first-guess polygon appear, using the radar's storm motion. Step back 2-4 frames (← key) and drag the dot onto the storm there. While you drag only the dot moves; the track and polygon update when you release. The motion comes from those positions, and the track is anchored at the newest one. The map drawing matches HS in D2D:
   - a pending hazard is a thin white outline with hollow triangles at its vertices;
   - the area that will actually be warned (clipped to the office's counties) is stippled, with a white **W** in each county. **Middle-click** inside a county within the polygon to add it to or remove it from the warning, overriding the inclusion rule (the hatching appears or disappears; middle-click again to undo). Then press **Update Hazard Area** (Geometry) to move the polygon's vertices to the new hatched area. (Middle-click on a vertex still deletes it, and on an edge still adds one.) Moving the storm-track dot rebuilds the polygon from the new track, even after manual edits, as in AWIPS. A county is dropped when the polygon covers less than 5% of it or less than 10 km² of it (both set in **Setup**), as HS's inclusion thresholds do, and edges of the warned area that follow your polygon stay as your straight edges; edges along county or CWA lines follow those lines;
   - the event number and type (e.g. `601 TO.W`) sits in the middle in the hazard colour (yellow SVR, red TOR);
   - the track is a white line with cross ticks every 5 minutes, running back through earlier positions to an arrow at the end position;
   - the storm is a hollow circle, and the current and end times are labelled in Zulu in the hazard colour.
   Event numbers count up in your browser like HS event IDs; ETNs are only given at issuance.
3. The first-guess polygon uses the Storm Track Tool's settings:
   - Half-width 6 km for TOR and 10 km for SVR at the last observed position, growing 5 km per hour.
   - 5 km behind the storm (10 km for a line) and 8 km (+1 km/h) beyond its end-time position.
   - Clipped to the office's counties, at most 20 vertices; slivers under ~4 km² are dropped.

   Edit it by dragging vertices. **Middle-click** (scroll wheel) an edge to add a vertex, or middle-click a vertex to delete it, as in HS (double-click an edge and right-click a vertex also work); at most 20 and at least 3 vertices. Shift-drag moves the whole polygon. With **Update hazard hatched area** ticked, the stippled area follows while you drag, and the polygon takes the vertices of the hatched area (e.g. where it's cut at the office boundary). **Reset Shape** goes back to the track polygon. Unedited pending polygons follow the storm as the clock runs.

   After issuing, the hazard drops out of edit mode: only its outline and label stay on the map until you click it on the map or in the Console. When you select an issued warning for an update, the issued polygon stays outlined in the hazard colour while you edit the new white one; the map shows the new polygon once the SVS is issued. Right-click in the Console offers **Deselect This Hazard** and **Deselect All Hazards**. For an update (CON/SVS) the polygon can be made smaller but never bigger than the issued polygon: a dragged vertex stops at the issued outline, and any part that ends up outside is trimmed off.
4. **HID** (as in HS):
   - **Type**: Category *Short Fuse* and the hazard type (changeable while pending).
   - **Geometry**: **Track** brings the dot back to the map centre; **Point/Line** switches between one storm and a line; it shows *Bearing* and *Speed*. **Update SRM** sends the motion to the radar's storm-relative velocity. **Motionless** sets the speed to 0, and **Update hazard hatched area** re-clips while you edit.
   - **Preview...** opens the Product Editor, where you issue; **Propose** marks it proposed.
   - **Time Range**: start and end date/time, End −/+ in 5-minute steps, and the Duration list. TOR durations 15-60 min (default 30); SVR 15-90 min (default 45). End times round to the nearest 15 minutes.
   - **Tornado**:
     - IBW Type: Landspout/Weak Tornado, Base, **Confirmed** (an observed tornado, base damage threat: the basis says a confirmed tornado and the tag is TORNADO...OBSERVED; it needs an observed source, so picking it with a radar source switches the source to radar confirmed), Considerable, or Tornado Emergency. The emergency needs a location and the (EMER) CTA, and its polygon turns purple.
     - Source: ten choices, e.g. Doppler radar indicated, squall line with embedded tornadoes, radar confirmed (TDS), spotters, law enforcement, emergency management, media, public, waterspout moving onshore, or a funnel cloud. A tornado emergency only allows confirmed sources.
     - Max Hail.
   - **Severe thunderstorm**:
     - Source: Doppler radar or one of the human reports.
     - Max Wind (< 50 to > 100 mph) and Max Hail (small to > grapefruit).
     - IBW Type follows from those: Base, Considerable at 70 mph / 1.75", Destructive at 80 mph / 2.75". Destructive needs a location.
     - Human sources must tick **observed wind/hail**.
     - **TORNADO...POSSIBLE** tag.
   - **Both**: optional report details; Locations Affected as a list of cities (by population), a chronological list, a shortened pathcast (10 min) or a pathcast (5-minute steps, towns within 8 miles of the track).
   - **Calls to action**:
     - TOR: (EMER), (C) Large/Violent confirmed, (B) building safety, (B) motorists.
     - SVR: the **smart CTA** built from the wind/hail magnitudes and whether each was observed, plus (D) tornado-like wind damage.
     - Special CTAs, offered only when they apply: tornado possible, lightning, wind ahead of the storm, lines can produce tornadoes, supercell hazards, wind-driven hail, torrential rain, lake safety, report to law enforcement.
   - The HID shows HS's validation messages, and **Preview/Issue** is refused until they are fixed.
5. **Preview** or **Issue** opens the Product Editor with the product text. It is editable, and framed text `|* *|` must be removed before issuing. **Issue (n)** issues every tab; multi-select rows (Ctrl-click) to issue several at once.
6. **Follow-ups**:
   - Click the warning in the Console or on the map. **Preview Update (CON)** writes a Severe Weather Statement. Polygons can only shrink inside the original warning, and counties that drop out get a CAN segment first.
   - **End This** opens HS's Ending Options and Ending Remarks:
     - Options: weakened; moved out; weakened and moved out; tornado ended with severe still in effect; reissued; SVR upgraded to TOR; or custom framed text.
     - Remarks: small hail, gusty winds or heavy rain still possible; report to law enforcement; another warning still in effect.
   - **Let It Expire (EXP)**: from 10 minutes before the end time the HID (and the right-click menu) offers **Let It Expire**, which works like End This: the hazard goes to ENDING (expire) with the Ending Options, **Preview Expiration (EXP)** writes the statement, and **Revert This** goes back (until the last 5 minutes). Sending the EXP early does not end the warning: it stays in effect and on the map (Console: ENDING (EXP sent)) until its scheduled end time, then it expires. EXP is the default anyway within 5 minutes of the end time and up to 10 minutes after it (ENDING, then ELAPSING).
   - **Correct This** re-issues the last product as COR (CCA, ...CORRECTED).
   - Right-click a row or polygon for the Console menu: Preview, Propose, Issue, Delete, End This, Revert This, Correct This, View Products.

**Statuses**: PENDING → (PROPOSED) → ISSUED → ENDING → ELAPSING → ENDED. Console columns: Lock Status, Event ID, ETNs, Hazard Type, IBW Type, End Time, Expiration Time, Time to Expiration, VTEC Actions, Status, Site ID, and a timeline (30 min back to 90 min ahead, hour and 10-minute marks, a now line). Colours: TOR red, SVR yellow; thicker for considerable; purple for a tornado emergency and orange for destructive SVR; pending hazards are a white outline with a stippled warned area.

**Expiry reminders**: 10 minutes before an issued product expires a pop-up appears (with a short beep) asking you to **Continue** (CON), **Expire** (opens the EXP preview right away), issue a **Downstream** warning (opens the Storm Track Tool or Draw dialog with the same type) or **Select** it. They can be turned off in **Setup**.

**❗❗ Clear All ❗❗** (Console) wipes every hazard after a suitably alarming confirmation, and can also reset the ETN counters so the next warning is #1 again.

**Product text**, as the HS formatter writes it:
- **NEW** (TOR/SVR):
  - WMO header (WFUS/WUUS + region digit), UGC, VTEC, and the EAS line. TOR always asks for EAS activation; SVR does at ≥ 80 mph or ≥ 2" hail.
  - "The National Weather Service in … has issued a"; the area bullet with county portions; "* Until …".
  - "* At …, [basis] [location], moving [8-point direction] at [speed rounded to 5 mph] mph." The location is "over" a town within 3 mi, "near" within 5 mi, otherwise "N miles DIR of" it, plus ", or …" relative to the nearest city of 10,000+. A line is described "along a line from … to …".
  - Emergency/PDS/destructive statement, HAZARD/SOURCE/IMPACT, locations, PRECAUTIONARY/PREPAREDNESS ACTIONS, &&.
  - LAT...LON, TIME...MOT...LOC and the tags. SVR tags include HAIL THREAT…/MAX HAIL SIZE… and WIND THREAT…/MAX WIND GUST….
- **SVS**: segments with UGC, VTEC, area list and time, then the headline ("...TORNADO WARNING REMAINS IN EFFECT UNTIL … FOR …", "...IS CANCELLED FOR …", "...WILL EXPIRE AT …"). CON repeats the body; CAN/EXP carry the ending synopsis and remarks.

The "southeastern Kentucky"-style area names and county portions are worked out from geometry, so they can differ slightly from an office's own tables. Towns come from GeoNames (about 17,400 US places, with populations for most).

**Scorecard** (**Score**): for the session window it loads IEM storm reports in the office's area (tornado, hail ≥ 1", wind ≥ 58 mph or damage) and the real warnings the office issued. Your warnings and the real ones are scored the same way: On top it gives **an overall score out of 100 with a letter grade**, for you and for the real office under the same rules: reports inside a warning while it was in effect (35 points), tornado reports inside a tornado warning (15), warnings that verified (25), average lead time up to 20 min (15) and total warned area compared with the real warnings (10, only once one of your warnings verifies). Parts that don't apply are left out and the rest scaled to 100; a table shows the points for each part. On the map the real warnings are drawn bold and dashed in magenta (TOR) and cyan (SVR) with a dark edge, a light fill while in effect and an "NWS TO 12" label.
- Warning counts and verified warnings: a TOR needs a tornado report, an SVR any severe report, inside the polygon while it was in effect.
- Probability of detection: reports inside a warning; tornado reports must be inside a TOR.
- False alarm ratio, CSI and mean lead time.
- Warned area.

It also lists each of your warnings with any overlapping real warning and how many minutes earlier or later it came, the real warnings with their tags and full text (IEM archive), and every report. Reports and real polygons can be shown on the map. Reports are often filed late, so live sessions score better after a few hours.

**Special Weather Statement (SP.S)**: pick *SP.S* in the Storm Track Tool and place the storm like a warning. The HID has threat type (strong thunderstorm(s), area of strong thunderstorms, showers with gusty winds), source, max wind (< 40 to 55 mph) and max hail (none to nickel) and the SPS calls to action. The product follows the HS SPS formatter: zone UGCs where the office has a zone with the county's name (county codes otherwise), the headline "...A STRONG THUNDERSTORM WILL IMPACT ... THROUGH ...", the "Doppler radar was tracking ..." basis, HAZARD/SOURCE/IMPACT, locations, LAT...LON, TIME...MOT...LOC and the hail and wind tags. SPSs have no VTEC and simply expire.

**Hydro (FF.W, FA.Y, FA.W)**: in the Hydro console press **✏ Draw Polygon**, pick the type, then click each vertex on the map (double-click, click the first vertex or press Enter to finish; Backspace or right-click removes the last vertex; Esc cancels). The polygon is clipped to the office's counties and drawn with the same white outline, stipple, W's and label as the convective tools; vertices can be dragged, added and deleted afterwards, and **Redraw Polygon** starts over. The HID follows the HS hydro metadata:
- **FF.W**: IBW type (base, considerable, Flash Flood Emergency with location), immediate cause (ER, RS), source, event type (thunderstorms / heavy rain), flash flooding occurring, rain so far, expected rainfall rate, additional rain, and the flash flood calls to action. Durations 1–6 h (default 3 h).
- **FA.Y**: cause, source, event type, type of advisory (general, small stream, urban and small stream, arroyo, hydrologic), minor flooding occurring, rain so far, additional rain, impacts and CTAs. Default 2 h.
- **FA.W** (areal flood warning): cause, source, event type, flooding occurring, rain so far, rate, additional rain, impacts and CTAs. Default 6 h.

Products: the FFW follows the IBW FFW/FFS format (BULLETIN line, "* Flash Flood Warning for...", basis with rain so far, HAZARD/SOURCE/IMPACT, locations, additional rain, CTAs, LAT...LON and the FLASH FLOOD / DAMAGE THREAT / EXPECTED RAINFALL RATE tags) with the hydro VTEC line (`/00000.0.ER.../`). FA.Y and FA.W use the What-Where-When FLS/FLW format (headline, * WHAT, * WHERE, * WHEN, * IMPACTS, * ADDITIONAL DETAILS). Follow-ups work as for convective warnings: **Preview Update (CON)** in an FFS/FLS (the polygon can only shrink), **End This** for a CAN with an ending option (heavy rain has ended, flood waters have receded, threat has ended, or your own text), EXP near the end, and **extensions**: on an issued hydro hazard the End Time + / − buttons move the end in 15-minute steps and the button becomes **Preview Extension (EXT)**. The scorecard covers the convective warnings only.

**Not included (yet)**: special marine, extreme wind, snow squall and dust storm warnings, river (point) flood products, burn-scar and dam-failure flash flood warnings, Threats-in-Motion, watch auto-inclusion in ending statements, and partial-county alerting.

## 4. Contour Model

### 4.1 Pipeline (GitHub Actions)
**Hourly at about :50** (`contour-model.yml`; each run starts the next one, because GitHub's own schedule fires unreliably): the RAP, HRRR and RRFS run side by side, each in its own job. **About every 2 hours** (`contour-6h.yml`, chained the same way): if a new ECMWF or REFS cycle (00/06/12/18Z) is out, it is run. Every model run is kept for 2 days as a GitHub Actions artifact (`contour-<model>-<cycle>`). The hourly site job then publishes the newest run of each model plus the 23 RAP runs before the newest one (`collect_runs.py`), so no model output is committed to the repository.

1. **Download**: `rap_fetch.py` (RAP) and `model_fetch.py` (other models) download only the needed fields, using each file's `.idx` (NCEP) or `.index` (ECMWF) inventory and HTTP byte ranges, from AWS first and NOMADS second. NOMADS requests are throttled to stay under its limit. Past cases use NCEI's RAP archive.
2. **`build_profiles.py`**: regrids the model (Lambert conformal for RAP/HRRR/RRFS, lat/lon for ECMWF) to a 0.125° lat/lon grid over 102–72°W, 28–46°N (145 × 241 = 34,945 points). It writes, for every point:
   - surface fields;
   - a full profile (height, temperature, dewpoint, wind, every 25 hPa from 1000 to 100);
   - composite reflectivity (REFC).
3. **`run_model.mjs`**: for every point and hour (worker threads), it runs the dashboard's own sounding code (`snd_core.js`) and checklist (`checklist.js`). So every map value is exactly what the Soundings tab would show for that RAP profile.
4. **`calib.mjs`**: turns those fields into probabilities (4.2–4.4).
5. **`assemble_site.sh`**: builds the site, merges in saved past cases (re-deriving them with the current calibration), and publishes to GitHub Pages.

**Models** (`config.json` → `models`):

| Model | Runs | Hours | Notes |
|---|---|---|---|
| RAP 13 km | hourly | f00–f18 | The calibration was fitted on it; past cases and the Scorecard use it |
| HRRR 3 km | hourly | f00–f18 | Fields smoothed to ~12 km before sampling the 0.125° grid; reflectivity takes the strongest echo in each cell |
| RRFS 3 km | hourly | f00–f18 | Same treatment as the HRRR (pressure-level `prslev` + surface `2dfld` files) |
| REFS | 00/06/12/18Z | f01–f36 | The RRFS ensemble members (m001–m005), each run through the same checklist and calibration, then averaged: probabilities and checklist shares are member means, CIG is the highest level at least half the members have, reflectivity is the member maximum, and "worst member" maps show the highest member probability. Member files stop at 250 hPa, so the levels above are filled isothermally |
| ECMWF IFS 0.25° (Euro) | 00/06/12/18Z | f00–f48 | 3-hourly, interpolated to hourly; 13 pressure levels (gaps filled in log-pressure); periods also include each 12Z–12Z day. Open data has no simulated reflectivity, so storm coverage comes from the 3-hour precipitation rate (Marshall–Palmer Z = 200R^1.6 + 10 dB for averaging, so 1 mm/h ≈ 35 dBZ). Treat Euro coverage as rough |

The probability model (4.4) was fitted on the RAP and is applied unchanged to every model. Differences between models are real model differences plus their different storm coverage, not separately calibrated.

**Run menu**: *Latest runs* (one per model), then earlier runs of every model (by default the last 23 RAP, 11 HRRR, 11 RRFS, 4 REFS and 4 Euro runs before the newest; GitHub keeps each run for 2 days), then the saved cases. **◀ / ▶** beside the menu step to the next older or newer run of the same model and keep the same valid time, so you can flip between runs and watch the forecast for one hour trend. To keep the site under GitHub Pages' 1 GB limit, earlier runs are added newest-first across the models until they reach 700 MB (change it with the `CONTOUR_BUDGET_MB` variable, or with `--keep` / `--keep-other hrrr=12,rrfs=12,refs=5,euro=5` in `model/assemble_site.sh`); the Action log says how many of each fit.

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

**"If storms form"** reads the environment as a whole. It is the same probability with storm coverage fixed at **15%** (`storm.ifst_cov`) instead of the model's own coverage, available hourly and for every period. 15% is the median coverage wherever the RAP had any storms within 100 km on the calibration days, so it means "scattered storms develop here". It no longer assumes storms everywhere: the old version used 100% coverage and ran hot. The two sets answer different questions. The main probabilities say what is likely given where the model puts storms. "If storms form" says how dangerous the environment is if storms do develop. Where a model has widespread storms, the main probabilities can be higher than "if storms form". On Dec 10 2021, at a point in western Kentucky near Paducah, the whole-day tornado value is 32% with the RAP's coverage and 8% "if storms form". **"If a supercell forms"** maps SPC's conditional table (the SHARPpy/SPC sounding inset, from Thompson et al. 2012): the chance of an EF2+ tornado given a right-moving supercell, by effective-STP band (6% below 0.1 … 25% for 2–4, 32% for 4–6 … 58% above 10). It is shown where STP ≥ 0.5, and it is the closest thing to "how dangerous is this environment" for a tornado day. **Smoothing**: the checklist fields are smoothed with a 30 km Gaussian before use; coverage is already a 100 km neighborhood mean.

Hourly numbers are naturally small, because a report near one point within one particular hour is rare. Compare **period** maps with SPC's outlook, not hourly ones.

### 4.5 Conditional intensity groups (CIG hatching)
SPC replaced its "significant severe" (SIGN) hatching with **Conditional Intensity Groups** on March 2, 2026. A CIG says how intense the hazard could reasonably get *if* it occurs; the probability contours still say how likely it is. The definitions:

| | CIG1 | CIG2 | CIG3 |
|---|---|---|---|
| Tornado | reasonable maximum EF2 | EF3 | EF4+ |
| Wind | peak gusts 65+ kt (74+ mph) | bow echo or derecho possible | high-end derecho |
| Hail | 2–3.5 in | > 3.5 in | — |

**On SPC's outlook** (case product *SPC 1300Z outlook*), SPC's own CIG1/2/3 areas are hatched, and on cases before March 2026 the old SIGN area is hatched and labelled as such.

**On the model's period maps** (4-hour and whole-day tornado, wind and hail), the model draws its own CIG areas. For each point, the hours with storms nearby (coverage ≥ 20%) are checked against the rules below. The level is the **second-highest** hour's level, so it takes at least two stormy hours, and it is capped by the period probability the way SPC caps it (tornado CIG1/2/3 need 5/10/15%; wind 15/30/45%; hail 5/15%). It is then smoothed into areas (about 40 km, majority of points).

| | CIG1 | CIG2 | CIG3 |
|---|---|---|---|
| Tornado | effective STP ≥ 2, or STP ≥ 1.5 with 0–1 km SRH ≥ 250 | STP ≥ 3, or STP ≥ 2 with SRH ≥ 250 | STP ≥ 5, or STP ≥ 3 with SRH ≥ 300 |
| Wind | DCP ≥ 2, or effective shear ≥ 50 kt with 0–3 km lapse rate ≥ 6.5, or \|MBCP\| ≥ 8 | DCP ≥ 4 with effective shear ≥ 35 kt | DCP ≥ 8 with 0–6 km shear ≥ 50 kt |
| Hail | SHIP ≥ 1 | SHIP ≥ 2.5 with LHP ≥ 8 | — |

The STP steps are close to the median effective STP of EF2, EF3 and EF4+ tornadoes in Thompson et al. (2012). The SRH alternative exists because cool-season violent tornadoes often come with modest STP and very strong low-level shear: along the Mayfield track the RAP had STP 2–3.7 with 0–1 km SRH 280–350. These rules are **provisional**: they have not yet been fitted to report magnitudes the way the probabilities were. The point readout lists the CIG at the clicked point for period maps.

**Hatching**: CIG1 single diagonal lines with a dashed outline; CIG2 cross-hatching; CIG3 denser, darker cross-hatching with a solid outline. Each level is hatched only in its own band, so patterns do not pile up.

**Map layering**: radar at the bottom, then the probability fills as **one** semi-transparent layer (nested contours no longer stack into opaque blocks), then the state, county and CWA lines and labels, then the contour outlines, hatching, reports and the clicked point on top.

### 4.6 Flash flood score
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

**Current fit (2026-12-13): 38 days**: the 26 hidden calibration days and the 12 RAP-era notable events (hindcasts excluded). Leave-one-case-out day Brier skill: **tornado +0.085, hail +0.159, wind +0.183, any severe +0.235**. These numbers are lower than the 11-event fit below because quiet and ordinary days are harder to score well on, and they are the honest numbers for everyday use. The time-of-year terms are now kept for tornado and hail, not wind. The highest whole-day wind probability the curve can give fell from 92% to 70%, and any-severe from 87% to 73%: this is the event-day bias coming out. On the same days SPC's outlook still scores better on ordinary days, so more quiet and marginal days should keep helping (`pick-calib.yml`, then `refit.yml`).

**Earlier fit (2026-12-12) on the 11 notable events** — day (13Z–12Z) Brier skill against climatology, leave-one-case-out, with a report within 40 km as the observation:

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
- **Event-day bias.** The first fit used only big days. The current fit adds 26 ordinary days (14 warm-season, 12 cool-season; `"calib": true` in `presets.json`), and the probability ceilings came down (wind whole-day 92% → 70%). The *Pick calibration days* workflow adds more: by default 36 more days in equal shares of no-severe (half of them days SPC had at least a marginal risk), low-end (1–15 reports) and mid-range (16–75 reports) days, half warm season (May–Sep) and half cool/transition season (Oct–Apr), chosen from 2021–2025 by SPC's report counts in the model domain. Run *Refit calibration* when they are in.
- **Season.** Before the time-of-year term, cool-season days ran low and warm-season days high: on Dec 10 2021 the average tornado forecast was 0.020 against 0.034 observed. Tornado is now balanced (0.038 vs 0.034). Wind and hail still lean low on cool days and high on some summer days, which the cool- and warm-season calibration days should fix.
- **Small sample.** Eleven days is enough for broad calibration, not fine detail. Expect it to keep improving as cases are added.
- **One calibration for all models.** HRRR, RRFS, REFS and Euro use the RAP-fitted calibration. Convection-allowing models put more of their storms at ≥ 35 dBZ than the RAP, so their coverage, and with it their probabilities, can run higher. The Euro's coverage comes from precipitation. Comparing models is meaningful; reading their absolute numbers as calibrated is not yet. Scoring other models would need their archives as past cases.
- **Each run sees one model.** Convective mode, timing errors and mesoscale boundaries the model misses are invisible to it (REFS helps with the spread).
- **Coverage depends on RAP reflectivity.** If the RAP has no storms, probabilities are low no matter how good the environment is. The "if storms form" products show the environment alone.
- **Hindcast cases** (before 2012, see 6) are excluded from fitting: they use analyses and observed radar, so they are not forecasts.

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

**Hindcast cases (before the RAP archive).** NCEI's RAP archive starts in May 2012, so older events are run from older analyses instead (`model/hist_fetch.py`; `"source"` in `presets.json`, or chosen by date):
- **2005 to April 2012**: RUC hourly analyses, 20 km (NCEI `model-ruc252anl`), e.g. Nov 6 2005 (Evansville) and Apr 27 2011.
- **Before 2005**: the North American Regional Reanalysis, 32 km and 3-hourly, interpolated to hourly in time, e.g. May 3 1999. NARR skips some pressure levels (675, 625 … hPa), which are filled in log-pressure.
- These models have no simulated reflectivity, so **storms are placed with the observed NEXRAD mosaic** (IEM's N0R composites around each hour; a model grid cell takes the strongest echo in it, and counts as ≥ 35 dBZ only when at least 4 radar pixels are).

That makes them **hindcasts**: the environment the atmosphere actually had, with storms where they actually were. They are good for studying an event and practising with the checklist, but their scores are not comparable with SPC's forecasts, and they are left out of calibration fitting. The case box marks them as analyses. Winds from all the Lambert-grid models (RAP, RUC, NARR) are rotated from grid-relative to earth-relative.

**Running cases safely.** `run_case.sh` skips an event that is already saved, and if another run saved a case first it re-applies its own on top and pushes again. *Run preset cases* runs one at a time; if an older preset run is still going when a new one starts, the new one leaves the calibration days to it.

---

## 7. Repository layout

| Path | What |
|---|---|
| `index.html` | The whole site (single file; the dashboard plus the Soundings, Contour Model and About views; d3-contour inlined). |
| `model/config.json` | Domain, hours, checklist groups, storm coverage, calibration (all tunable). |
| `model/presets.json` | Notable events and calibration days. |
| `model/rap_fetch.py`, `build_profiles.py` | Download and regrid RAP (and the older RUC/NARR GRIB1 analyses). |
| `radar_core.js`, `radar_ui.js`, `radar_parts.html` | Radar tab: Level II decoding and derived products (also used by the Web Worker), viewer and controls. |
| `hs_core.js`, `hs_ui.js` | Hazard Services practice: track and polygon geometry, county clipping, product text; Console, HID, Product Editor, scorecard. |
| `places_us.json` | US town list for warning text and the radar's town labels (GeoNames, CC BY 4.0). Must sit next to `index.html`. |
| `roads_us.json` | US interstates and highways for the radar map (Natural Earth, public domain). Must sit next to `index.html`. |
| `towns_us.json` | About 18,000 small US towns and communities shown at close zoom (US Cities Database, MIT). Must sit next to `index.html`. |
| `model/model_fetch.py` | Downloads HRRR, RRFS, REFS members and ECMWF open data (byte ranges from the inventories). |
| `model/run_live.sh`, `gz_run.sh` | One live run of one model (what the workflows call); compress a run. |
| `model/ens_combine.py` | Combines the REFS member runs into the ensemble run. |
| `model/collect_runs.py` | Builds the site's live runs (newest of each model, last 24 RAP runs) from workflow artifacts; writes `data/contour/runs.json`. |
| `model/pick_calib_days.py` | Picks hidden calibration days by SPC report counts (null / low / mid severe × warm / cool season) into `presets.json`. |
| `model/hist_fetch.py` | Downloads RUC or NARR analyses and the radar mosaics for hindcast cases. |
| `model/case_index.py`, `preset_field.py` | Small helpers for `run_case.sh` (case index entry; reading one preset field). |
| `model/run_model.mjs`, `model_worker.mjs`, `lib/` | Per-point sounding analysis and checklist (the same JS as the page). |
| `model/calib.mjs` | Storm coverage and probability calibration (shared by new runs and saved cases). |
| `model/fit_calibration.py` | Fits the calibration to saved cases. |
| `model/recal_cases.mjs`, `site_cases.py` | Re-derive and re-index saved cases at each site build. |
| `model/verify.py`, `reports.py` | Scorecard, case scoring, report collection. |
| `model/run_hourly.sh`, `run_daily.sh`, `run_case.sh`, `assemble_site.sh` | What the Actions run. |
| `.github/workflows/` | `contour-model.yml` (hourly RAP/HRRR/RRFS and deploy), `contour-6h.yml` (Euro and REFS), `scorecard.yml` (daily), `case.yml` (one past case), `presets.yml` (notable events and calibration days, 3 at a time), `pick-calib.yml` (add calibration days), `refit.yml` (refit the calibration and commit it). |

---

## 8. References
- Bolton, D., 1980: The computation of equivalent potential temperature. *Mon. Wea. Rev.*
- Bunkers, M. J., et al., 2000: Predicting supercell motion using a new hodograph technique. *Wea. Forecasting.*
- Thompson, R. L., et al., 2003, 2007, 2012: Supercell and tornado environments; effective-layer STP; convective modes and EF2+ probabilities. *Wea. Forecasting.*
- Sherburn, K. D., and M. D. Parker, 2014: Climatology and ingredients of significant severe convection in high-shear, low-CAPE environments (SHERB). *Wea. Forecasting.*
- Hitchens, N. M., H. E. Brooks, and M. P. Kay, 2013: Objective limits on forecasting skill of rare events (practically perfect forecasts). *Wea. Forecasting.*
- SHARPpy (Blumberg et al. 2017) and MetPy: reference implementations for the sounding parameters.
- Schneider, R. S., A. R. Dean, S. J. Weiss, and P. D. Bothwell, 2006: Analysis of estimated environments for 2004 and 2005 severe convective storm reports. *23rd Conf. Severe Local Storms.* (HSLC definition)
- Guyer, J. L., D. A. Imy, A. Kis, and K. Venable, 2006: Cool season significant (F2–F5) tornadoes in the Gulf Coast states. *23rd Conf. Severe Local Storms.*
- Guyer, J. L., and A. R. Dean, 2010: Tornadoes within weak CAPE environments across the continental United States. *25th Conf. Severe Local Storms.*
- Parker, M. D., 2014: Composite VORTEX2 supercell environments from near-storm soundings. *Mon. Wea. Rev.*
- Coffer, B. E., and M. D. Parker, 2017: Simulated supercells in nontornadic and tornadic VORTEX2 environments. *Mon. Wea. Rev.*; 2018: Is there a "tipping point" between simulated nontornadic and tornadic supercells in VORTEX2 environments? *Mon. Wea. Rev.*
- Goldacker, N. A., and M. D. Parker, 2021: Low-level updraft intensification in response to environmental wind profiles. *J. Atmos. Sci.*
- Storm Prediction Center, 2026: Conditional Intensity Groups in the convective outlooks (effective March 2, 2026).

---

## 9. Comments and suggestions
Every tab has a **💬 Comments & suggestions** button (bottom left; on the Radar tab it is the 💬 button in the top bar). Pick Suggestion, Something isn't working or General comment, the tab it's about (filled in for you), write the message and either add a name and reply email or tick **Send anonymously**. Bug reports also carry the site version and browser type. Messages are emailed to the site owner through FormSubmit (formsubmit.co), since the site has no server of its own; the delivery address lives in `feedback.json` next to `index.html` (`{"to": "…"}`), and the first message after setting it up asks the owner to click a one-time activation email. A message that can't be sent (no `feedback.json`, not activated yet, or the service blocked on that network) stays in the box so it isn't lost.

## 9B. Saving your setup
Everything you set up (tabs, panel layouts and products, map layers, colour tables and imported .pal files, the Hazard Services office, signature and options) is saved automatically in the browser you use, so it is there next time. Each browser keeps its own copy. To move it to another computer, or share a layout with a coworker, use ⚙ Display → **Saved** → **Export settings…** and **Import** the file there (the page reloads). **Reset tabs and panels** goes back to one map.

## 10. Change log (what was built)
- **V4**: Soundings tab (RAOB, VAD, BUFKIT and Open-Meteo models, skew-T and hodograph, SPC-style parameter panel); RAP and RRFS added; SondeHub link.
- **V4.2**: Meso checklist (office spreadsheet automated, with fixes listed in 3.3).
- **V5.0**: Contour Model (hourly RAP grid, checklist at every point, storm coverage, probabilities, flash-flood score), Scorecard, past cases (case time on the Soundings tab; *Run a past case*; notable events), storm-report overlays.
- **Dec 12 2026**:
  - **Model**: recalibrated (35 dBZ / 100 km storm coverage), then the **ingredients model** fitted to the 11 notable events, with saved cases re-derived on every deploy. Added time-of-year terms (kept per hazard only where they improve leave-one-out skill: tornado for now) and 12 cool-season calibration days.
  - **Checklist**: failed-condition and HSLC/ingredients notes on the threat boxes.
  - **Page**: radar overlay for past hours, "if storms form", "EF2+ if a supercell forms" and raw-checklist products, finer hourly color steps, the base map retries automatically, and this About page.
- **Dec 13 2026**:
  - **Soundings**: freezing level, −10 °C, −20 °C and PBL lines; hail-growth and dendritic-growth zone toggles; hover readout for any level; omega; streamwise vorticity (0–500 m and 0–1 km, tiered) in the hodograph and the parameter panel.
  - **Checklist**: warm / transition / cool threshold sets (Auto by month or chosen), warm = the spreadsheet.
  - **Contour Model**: map layers reordered so the county and state lines sit on top of the fills; CIG1–3 intensity hatching on the model's period maps and on SPC's outlook (SIGN before March 2026).
  - **Events**: May 16 2025 relabelled for the London/Somerset EF4; Jun 17 2026 relabelled (Effingham IL / Stinesville IN); Jun 21 2026 southern Illinois / southwest Indiana tornadoes added; hindcasts of Apr 27 2011, Nov 6 2005 and May 3 1999 from RUC and NARR analyses.
- **Dec 14 2026**: **Radar** tab: NEXRAD Level II viewer (live, archive, notable events, local files) with every tilt, base and dual-pol moments, SRV, KDP, rotation, composite reflectivity, echo tops and VIL. Skew-T now leans left as on Pivotal/SHARPpy.
- **Dec 14 2026 (V5.6)**: Radar becomes a full-screen GR2/AWIPS-style workspace on a Web Mercator map: choice of basemap, city/town labels, interstates, clickable radar sites, live and archived warnings/watches/special statements with details, GOES GLM lightning, more colour tables plus .pal import, and radar opacity.
- **Dec 29 2026 (V5.11)**: hail heights in Sample (50 dBZ, 60 dBZ vs −20 °C, 65 dBZ vs −30 °C); loading a notable event moves every tab to the case; all panels tilt together; KDP closer to the RPG method (less noise, kept in hail cores) and an empty product is no longer remembered for a tilt; the line of storms is first dragged as a whole, and the line between the dots drags the whole line; an early EXP keeps the warning in effect until its end time.
- **Dec 22 2026 (V5.10.2)**: radar: tilt buttons in elevation order (SAILS / MRLE repeats right after their elevation) and ↑ ↓ step through the elevations of the volume instead of the scan order (which jumped back to 0.5° at each SAILS cut); repeat scans are numbered per elevation without duplicates, which could leave → stuck on a frame; in a sim → stops at the newest scan. Contour model: earlier runs of every model (HRRR, RRFS, REFS and Euro too, not just RAP) in the Run menu, with ◀ ▶ to step between runs at the same valid time.
- **Dec 22 2026 (V5.10.1)**: the 📈 Mesoanalysis button follows the case now loaded (loading a new case stops the old sim); **Let It Expire (EXP)** from 10 minutes before the end; the scorecard copes with real warnings or reports with missing or zone-less times and with hazards missing times ("Invalid time value"); dashboard maps load a few at a time, retry twice before showing "Image unavailable", try both of SPC's past-hour naming schemes, show "Loading…" first and can be clicked to retry; soundings **Run** menu with ◀ ▶.
- **Dec 17 2026 (V5.10)**: MRMS FLASH CREST and hydrophobic CREST unit streamflow; 📈 archived SPC mesoanalysis tab and 📄 NWS event page links for cases; Sample (values at the cursor, Q); normal mouse pointer in the hovered panel with crosshairs in the others; SRM source (custom, Hazard Services storm track, or Bunkers right/left mover or 0–6 km mean wind from the radar's VAD); middle-click a county to add/remove it (no browser menu), one Update Hazard Area button; moving the storm-track dot always rebuilds the polygon; the scorecard no longer hangs on hazards saved by older versions and times out slow downloads.
- **Dec 16 2026 (V5.9.3)**: Right-click Add/Remove county and an **Update Hazard Area** button; continuations (CON/SVS, EXT) can shrink a warning but never grow it past the issued polygon (vertices stay on its edge while dragging, and anything outside is trimmed); the scorecard gives an overall score out of 100 with a grade for you and the real office, and real warnings are much easier to see on the map; fixed a scorecard error when real warnings were listed.
- **Dec 16 2026 (V5.9.2)**: ⏱ Sim times can be typed in the radar's local time (the default), UTC or your own time; the dialog shows the start in all three and the sim clock in local time. Previously the time box was read as UTC even though it showed AM/PM.
- **Dec 16 2026 (V5.9.1)**: New cases: Jun 21 2026 from KVWX; Apr 2 2025 from KPAH, KVWX and KNQA; Mar 28 2020 from KVWX; and ten mystery practice cases (outcome hidden, Reveal case in ⏱ Sim). The Events list is grouped and newest first.
- **Dec 16 2026 (V5.9)**: ⏱ Sim dialog (start a case at any time, speed up to ×16, skip ahead or back, pause at a set time, clear practice hazards on start); 💬 Comments & suggestions box on every tab, emailed through FormSubmit.
- **Dec 15 2026 (V5.8.1)**: Hazard Services: county inclusion thresholds (5% / 10 km², settable) and straight polygon edges in the warned area; the line tool has three independent dots and one track from the middle; Confirmed tornado IBW type; 10-minute expiry pop-ups (Continue / Expire / Downstream); ❗❗ Clear All ❗❗; the HID no longer jumps back to the top; hazards from other dates no longer show during a DRT case. Radar: AWIPS-style layer list in each panel (click to hide/show); MRMS RALA; GR-style velocity colours; DRT shows each sweep and rescan only once its time has passed and follows the newest rescan.
- **Dec 15 2026 (V5.8)**: Radar: the right pane became the ⚙ Display dialog (Map, Radar, Warnings, MRMS and Saved tabs) with a floating warning-info box; AWIPS-style tabs and 1/2/4/6/9 panel layouts (same radar and time, per-panel product and tilt, synced pan/zoom/loop and cursor); MRMS products (reflectivity, AzShear, rotation tracks, MESH, rain rate, QPE) decoded from GRIB2 in the browser; SAILS and MRLE rescans labelled and stepped through as frames; about 18,000 more towns at close zoom; settings export/import and reset. Hazard Services: Special Weather Statements; a Hydro perspective with its own launcher and console tab for FF.W, FA.Y and FA.W drawn by clicking vertices, with FFW/FFS and FLW/FLS products, CON/EXT/CAN/EXP follow-ups; only the practice office's own real warnings and statements are hidden, neighbouring offices' still show.
- **Dec 15 2026 (V5.7.3)**: Hazard Services: CAVE's HS-Convective button; the Storm Track Tool starts with only the dot, and the track and polygon update when the dot is released; middle-click adds or deletes vertices; Update hazard hatched area takes the clipped vertices; issued warnings show only their outline until selected, and the issued polygon stays highlighted while an update is edited; Console deselect options; all offices' boundaries with the warning office in yellow, and an office picker. Radar: GR2Analyst product letters and Page Up/Down tilts; towns and interstates drawn by the page with halos and shields; stronger county and state lines; the right-panel tab labels no longer wrap.
- **Dec 14 2026 (V5.7.2)**: Pending polygons and the storm track are drawn as in AWIPS D2D: white outline with triangle vertices, stippled warned area, a W per county, event label, ticked track with an arrow and Zulu times. The HID was laid out as Type / Time Range / Geometry / Details / Calls to Action, with Track, Point/Line, Update SRM, Motionless and Update hazard hatched area. The Console now has the HS columns (Lock Status, ETNs, Hazard Type, IBW Type, End/Expiration Time, Time to Expiration, VTEC Actions, Status, Site ID) and a timeline with hour and 10-minute marks.
- **Dec 14 2026 (V5.7.1)**: Hazard Services rebuilt from the AWIPS HS-Convective baseline source: HID fields and validation, IBW types and sources, smart and special CTAs, ending options/remarks, the formatter's exact wording and tags, Storm Track Tool polygon sizes, 15-minute end times; town populations for city lists and "or … of" references.
- **Dec 14 2026 (V5.7)**: **Hazard Services** warning practice in the Radar tab (Console, Storm Track Tool, HID, Product Editor, TOR/SVR/SVS NEW-CON-CAN-EXP-COR text, office clipping, scorecard against storm reports and the real warnings) and **DRT** playback of past cases.
- **Dec 14 2026 (V5.6.1)**: Radar basemaps and town labels switched to keyless Esri tiles after CARTO began watermarking keyless tiles ("API key required"); CARTO styles remain available with an optional key.
- **Dec 13 2026 (evening)**:
  - **Contour Model**: HRRR and RRFS hourly, Euro and REFS every 6 hours (Run menu → *Latest runs*); the last 24 RAP runs can be looked back at (*Earlier RAP runs*). Runs are kept as workflow artifacts, not committed.
  - **"If storms form"** now assumes scattered storms (15% coverage) instead of storms everywhere, and has 4-hour and whole-period maps.
  - **Calibration**: refit on all 26 hidden calibration days plus the notable events; `pick-calib.yml` adds more quiet, low-end and mid-range days by SPC report counts; `refit.yml` refits on demand. Fixed the May 3 1999 hindcast (NARR has no surface height) and RAP cases showing a download URL as the model name.
  - **Soundings**: omega moved to the left side; skew adjusted so profiles lean left as on Pivotal/SHARPpy charts.
