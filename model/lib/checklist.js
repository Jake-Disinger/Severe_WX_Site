// =====================================================================
// MESO CHECKLIST — the WFO "Mesoanalysis Parameters Workspace" spreadsheet,
// filled in automatically from the loaded sounding (any point, any hour).
// Sections mirror the sheets: Quick Mesoanalysis, Hail, Wind, Tornado, Flash Flood.
// Optional: SPC mesoanalysis point values (what the sheet's "RAP Data" tab scraped).
// =====================================================================
const MESOCHK = (() => {
    "use strict";
    const KEY = "spcMesoChecklist";
    let inp = {};
    try { inp = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { inp = {}; }
    const saveInp = () => { try { localStorage.setItem(KEY, JSON.stringify(inp)); } catch (e) { /* ignore */ } };
    const isNum = (x) => typeof x === "number" && isFinite(x);
    const KT = SND.KT, FT = 3.28084;

    // ---------- tables from the spreadsheet ----------
    // Flash Flood sheet PW climatology: [Maximum, >99th, >75th, near normal] by month
    const PW_FF = { 1: [1.5, 1.3, 0.6, 0.3], 2: [1.4, 1.2, 0.6, 0.4], 3: [1.6, 1.3, 0.8, 0.5], 4: [1.7, 1.4, 1.0, 0.7], 5: [2.0, 1.7, 1.2, 1.0], 6: [2.3, 1.9, 1.5, 1.3],
        7: [2.5, 2.1, 1.7, 1.5], 8: [2.4, 2.1, 1.6, 1.3], 9: [2.2, 1.8, 1.4, 1.1], 10: [2.1, 1.7, 1.1, 0.7], 11: [1.7, 1.5, 0.8, 0.5], 12: [1.6, 1.4, 0.7, 0.4] };
    // Quick Mesoanalysis PW climatology: [>97.5th, >90th, >75th, near normal]
    const PW_QM = { 1: [1.29, 1.05, 0.75, 0.45], 2: [1.28, 1.02, 0.74, 0.45], 3: [1.35, 1.13, 0.88, 0.54], 4: [1.48, 1.28, 1.07, 0.69], 5: [1.73, 1.55, 1.36, 0.98], 6: [2.01, 1.84, 1.66, 1.3],
        7: [2.21, 2.04, 1.87, 1.52], 8: [2.22, 2.04, 1.86, 1.49], 9: [2.1, 1.9, 1.68, 1.23], 10: [1.77, 1.51, 1.21, 0.8], 11: [1.48, 1.23, 0.93, 0.58], 12: [1.39, 1.12, 0.8, 0.48] };
    // Hail sheet: melting level (ft) → 50 dBZ core height for 1" and 3/4" hail ("Config and Logic")
    const FZL_CORE = [[6000, 18100, 15100], [6500, 19000, 16000], [7000, 20000, 17000], [7500, 20900, 17900], [8000, 21850, 18850], [8500, 22980, 19980],
        [9000, 24280, 21280], [9500, 25580, 22580], [10000, 26880, 23880], [10500, 28180, 25180], [11000, 29500, 26500], [11500, 31020, 28020],
        [12000, 33210, 30210], [12500, 35370, 32370], [13000, 37540, 34540], [13500, 39730, 36730], [14000, 41900, 38900], [14500, 44080, 41080], [15000, 46250, 43250]];
    // WBZ (ft) → core heights: ~6000, ~7500, 7501-9000, 9001-11000, 11001-13000, >13000
    const WBZ_CORE = [[6000, 22700, 20000], [7000, 25700, 23000], [7500, 29200, 26500], [9000, 32700, 30000], [11000, 35700, 33000], [13000, 38700, 36000]];
    // Quick sheet freezing-level text (≥ ft → core height text)
    const QM_FZL = [[14500, "38,800"], [14000, "37,800"], [13500, "36,800"], [13000, "35,800"], [12500, "34,900"], [12000, "33,900"], [11500, "32,900"], [11000, "31,900"],
        [10500, "29,800"], [10000, "28,800"], [9500, "27,900"], [9000, "26,900"], [8500, "25,900"], [8000, "24,900"], [7500, "24,000"], [7000, "23,000"], [6500, "22,000"], [0.0001, "20,000"]];
    // County seats from the sheet's LatLon tab (Bell Co. coordinates corrected)
    const COUNTIES = [["Bath", "Owingsville", 38.1448, -83.7641], ["Bell", "Pineville", 36.762, -83.6949], ["Clay", "Manchester", 37.1537, -83.7619],
        ["Elliott", "Sandy Hook", 38.0865, -83.1263], ["Estill", "Irvine", 37.7006, -83.9738], ["Fleming", "Flemingsburg", 38.4223, -83.7338],
        ["Floyd", "Prestonsburg", 37.6657, -82.7715], ["Harlan", "Harlan", 36.8431, -83.3218], ["Jackson", "McKee", 37.4304, -83.998],
        ["Johnson", "Paintsville", 37.8145, -82.8071], ["Knott", "Hindman", 37.3359, -82.9804], ["Knox", "Barbourville", 36.8665, -83.8888],
        ["Laurel", "London", 37.129, -84.0833], ["Lee", "Beattyville", 37.5718, -83.7069], ["Leslie", "Hyden", 37.1609, -83.3732],
        ["Letcher", "Whitesburg", 37.1184, -82.8268], ["Magoffin", "Salyersville", 37.7526, -83.0688], ["Martin", "Inez", 37.8665, -82.5388],
        ["McCreary", "Whitley City", 36.7234, -84.4705], ["Menifee", "Frenchburg", 37.9509, -83.6257], ["Montgomery", "Mt. Sterling", 38.0565, -83.9433],
        ["Morgan", "West Liberty", 37.9215, -83.2596], ["Owsley", "Booneville", 37.4762, -83.6749], ["Perry", "Hazard", 37.2495, -83.1932],
        ["Pike", "Pikeville", 37.4793, -82.5188], ["Powell", "Stanton", 37.8456, -83.8583], ["Pulaski", "Somerset", 37.092, -84.6041],
        ["Rockcastle", "Mount Vernon", 37.3529, -84.3405], ["Rowan", "Morehead", 38.1769, -83.4357], ["Wayne", "Monticello", 36.8298, -84.8491],
        ["Whitley", "Williamsburg", 36.7434, -84.1597], ["Wolfe", "Campton", 37.7343, -83.5474]];

    // SPC getPointValues field labels (the sheet's "RAP Data" rows) → checklist keys
    const SPC_FIELDS = { "SBCAPE (J/kg)": "sbcape", "MLCAPE (J/kg)": "mlcape", "MUCAPE (J/kg)": "mucape", "DCAPE (J/kg)": "dcape", "MLLCL (m)": "mllcl",
        "0-3 km Lapse Rate (C/km)": "lr03", "700-500 mb Lapse Rate (C/km)": "lr75", "0-6 km Shear (kts)": "shr6", "0-3 km Shear (kts)": "shr3",
        "0-1 km Shear (kts)": "shr1", "Effective Shear (kts)": "ebwd", "0-1 km SRH (m2/s2)": "srh1", "0-3 km SRH (m2/s2)": "srh3", "Effective SRH (m2/s2)": "esrh",
        "SCP": "scp", "STP (Fixed Layer)": "stpf", "STP (Effective Layer)": "stpe", "Significant Hail Parameter": "ship", "Microburst Composite": "mbcp",
        "Freezing Level (ft)": "fzl", "Bunkers Right Motion (deg/kts)": "rm", "Bunkers Left Motion (deg/kts)": "lm",
        "4-6 km Storm-relative Wind (deg/kts)": "srw46", "850-300 mb Mean Wind (deg/kts)": "m850300" };
    const SPC_URL = "https://www.spc.noaa.gov/exper/mesoanalysis/new/getPointValues.php";
    let spcPull = null;   // { lat, lon, t, vals:{key:value} }

    async function pullSpc(lat, lon) {
        const res = await fetch(`${SPC_URL}?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        const vals = {};
        doc.querySelectorAll("tr").forEach(tr => {
            const td = tr.querySelectorAll("td,th");
            if (td.length < 2) return;
            const key = SPC_FIELDS[td[0].textContent.trim()];
            if (!key) return;
            const raw = td[1].textContent.trim();
            if (/^-?\d+(\.\d+)?\/-?\d+(\.\d+)?$/.test(raw)) {
                const [d, s] = raw.split("/").map(Number);
                vals[key] = d <= -9999 || s <= -9999 ? null : { dir: d, spd: s };
            } else { const v = parseFloat(raw); vals[key] = isNum(v) && v > -9999 ? v : null; }
        });
        if (!Object.keys(vals).length) throw new Error("no recognizable fields in SPC's reply");
        spcPull = { lat, lon, t: new Date(), vals };
        return spcPull;
    }

    // ---------- values from the analysis ----------
    function values(P, A) {
        const X = A.spc || {}, ml = A.ml || {}, mu = A.mu || {}, sb = A.sb || {};
        const kt = (ms) => isNum(ms) ? ms / KT : null, ft = (m) => isNum(m) ? m * FT : null;
        const mag = (s) => s ? kt(s.mag) : null;
        const lclEl = X.rows && X.rows[5] && X.rows[5].mean;
        const v = {
            sbcape: sb.cape, mlcape: ml.cape, mucape: mu.cape, mlcin: ml.cin, mucin: mu.cin, dcape: A.dcape, mllcl: ml.hlcl, li: sb.li,
            lr01: X.lr01, lr03: A.lr03, lr75: A.lr75, shr1: mag(A.shr1), shr3: mag(A.shr3), shr6: mag(A.shr6), ebwd: mag(A.ebwd),
            srh1: A.srh1, srh3: A.srh3, esrh: A.esrh, scp: A.scp, stpf: A.stpFixed, stpe: A.stpEff, ship: A.ship, mbcp: X.mburst,
            fzl: ft(A.frz), wbz: ft(A.wbz), h20: ft(X.hm20), elft: mu.elAtTop ? null : ft(mu.hel), lhp: X.lhp, pw: isNum(A.pw) ? A.pw / 25.4 : null,
            tediff: X.tediff, cape3: ml.cape3, dcp: A.dcp, mean06: A.mean06 ? kt(Math.hypot(...A.mean06)) : null,
            m850300: X.mean850300 || null, rm: X.rm || null, lm: X.lm || null, srw46: X.srw46 || null, ncape: X.ncape, lowrh: X.lowRH, midrh: X.midRH,
            lclElMean: lclEl ? lclEl.spd : null, corDown: X.corfidiDown ? X.corfidiDown.spd : null, corUp: X.corfidiUp ? X.corfidiUp.spd : null,
            mean01: X.rows && X.rows[0] && X.rows[0].mean ? X.rows[0].mean.spd : null, shr3uv: A.shr3 ? [A.shr3.u / KT, A.shr3.v / KT] : null
        };
        v.src = {};
        // SPC mesoanalysis values override the model numbers when they were pulled for this point
        if (spcPull && P && Math.abs(spcPull.lat - P.lat) < 0.05 && Math.abs(spcPull.lon - P.lon) < 0.05) {
            Object.entries(spcPull.vals).forEach(([k, val]) => { if (val !== null && val !== undefined) { v[k] = val; v.src[k] = "SPC"; } });
        }
        return v;
    }

    // ---------- helpers mirroring the sheet's IF/IFS logic ----------
    const n = (x, d = 0) => isNum(x) ? x.toFixed(d) : "—";
    const comma = (x) => isNum(x) ? Math.round(x).toLocaleString("en-US") : "—";
    const dirName = (d) => !isNum(d) ? "" : d >= 349 ? "North" : d >= 326 ? "North-northwest" : d >= 304 ? "Northwest" : d >= 281 ? "West-northwest" : d >= 259 ? "West"
        : d >= 236 ? "West-southwest" : d >= 214 ? "Southwest" : d >= 191 ? "South-southwest" : d >= 169 ? "South" : d >= 146 ? "South-southeast" : d >= 124 ? "Southeast"
        : d >= 101 ? "East-southeast" : d >= 79 ? "East" : d >= 56 ? "East-northeast" : d >= 34 ? "Northeast" : d >= 12 ? "North-northeast" : d > 0 ? "North" : "";
    const vecTxt = (w) => w && isNum(w.dir) ? `${String(Math.round(w.dir) % 360).padStart(3, "0")}/${Math.round(w.spd)}` : "—";
    const tri = (x, a, b, c) => !isNum(x) ? null : x >= c ? 3 : x >= b ? 2 : x >= a ? 1 : 0;
    const fav = (ok) => ok === null ? ["—", -1] : ok ? ["Favorable", 2] : ["Less Favorable", 0];
    let autos = {};
    const yn = (key, auto) => { autos[key] = auto ? "yes" : "no"; const v = inp[key]; return v === "yes" ? true : v === "no" ? false : auto; };
    let monthOverride = null;
    // Seasonal thresholds. Warm = the office spreadsheet, unchanged. Transition and cool lower the instability gates
    // (CAPE, DCAPE), keeping the shear/SRH gates, following cool-season / high-shear-low-CAPE work: HSLC = SBCAPE ≤ 500,
    // MUCAPE ≤ 1000, 0-6 km shear ≥ 35 kt (Sherburn & Parker 2014); most weak-CAPE tornadoes have MLCAPE ≤ 500
    // (Guyer & Dean 2010); cool-season Gulf Coast F2+ tornadoes typically MLCAPE ~900-1700 (Guyer et al. 2006).
    // capeF/dcapeF scale the CAPE-category rows; the other values are the overall-formula and key-row gates.
    const SEASONS = {
        warm: { name: "Warm season", capeF: 1, dcapeF: 1, torMl: 1500, hailMu: 1000, hailLr: 6.0, windDcape: 900, windMu: 2000, windEb: 20 },
        transition: { name: "Transition season", capeF: 0.7, dcapeF: 0.75, torMl: 1000, hailMu: 750, hailLr: 6.0, windDcape: 650, windMu: 1000, windEb: 30 },
        cool: { name: "Cool season", capeF: 0.4, dcapeF: 0.5, torMl: 500, hailMu: 500, hailLr: 5.5, windDcape: 400, windMu: 250, windEb: 35 }
    };
    const seasonOfMonth = (m) => [11, 12, 1, 2].includes(m) ? "cool" : [3, 4, 10].includes(m) ? "transition" : "warm";
    let seasonPref = "auto";
    try { seasonPref = localStorage.getItem("spcMesoChkSeason") || "auto"; } catch (e) { /* ignore */ }
    const month = () => monthOverride || new Date().getUTCMonth() + 1;
    const monthName = (f) => new Date(Date.UTC(2000, month() - 1, 15)).toLocaleString("en-US", { month: f, timeZone: "UTC" });

    function build(P, A, opts = {}) {
        autos = {};
        monthOverride = opts.month || null;
        const sPick = opts.season || seasonPref, sKey = sPick !== "auto" && SEASONS[sPick] ? sPick : seasonOfMonth(month()), SE = SEASONS[sKey];
        const v = values(P, A);
        const S = [];
        const row = (label, key, val, txt, level, extra = {}) => ({ label, key, val, txt, level, src: v.src[key] || "", ...extra });

        // ===== QUICK MESOANALYSIS =====
        const cF = SE.capeF, dF = SE.dcapeF;
        const qmCape = (x) => !isNum(x) ? ["—", -1] : x >= 2000 * cF ? ["Strongly unstable", 3] : x >= 1000 * cF ? ["Moderately unstable", 2] : x >= 500 * cF ? ["Marginally unstable", 1] : x >= 250 * cF ? ["Limited instability", 0] : ["Stable", 0];
        const pwQ = (() => { const t = PW_QM[month()], x = v.pw; if (!isNum(x) || x === 0) return ["—", -1]; return x >= t[0] ? ["Above 97.5th percentile", 3] : x >= t[1] ? ["Above 90th percentile", 2] : x >= t[2] ? ["Above 75th percentile", 1] : x >= t[3] ? ["Near normal", 0] : ["Below normal", 0]; })();
        const fzlQ = (() => { const x = v.fzl; if (!isNum(x) || x === 0) return ["None", -1]; const r = QM_FZL.find(([a]) => x >= a); return [`Severe indicated with 50dBZ core at or above ${r[1]} ft AGL`, 1]; })();
        const sp = (s, kind) => !isNum(s) ? "" : kind === "qlcs" ? (s >= 50 ? "Cold pool driven QLCS likely" : s >= 35 ? "Cold pool driven QLCS possible" : s >= 20 ? "Moderate storm motion" : s > 0 ? "Slow storm motion" : "")
            : (s >= 50 ? "Very fast storm motion" : s >= 35 ? "Fast storm motion" : s >= 20 ? "Moderate storm motion" : s > 0 ? "Slow storm motion" : "");
        S.push({ id: "qm", title: "Quick Mesoanalysis", groups: [
            ["Thermodynamics", [
                row("SBCAPE (J/kg)", "sbcape", n(v.sbcape), ...qmCape(v.sbcape)), row("MLCAPE (J/kg)", "mlcape", n(v.mlcape), ...qmCape(v.mlcape)), row("MUCAPE (J/kg)", "mucape", n(v.mucape), ...qmCape(v.mucape)),
                row("DCAPE (J/kg)", "dcape", n(v.dcape), ...(!isNum(v.dcape) ? ["—", -1] : v.dcape >= 1000 * dF ? ["Strong downdrafts very likely", 3] : v.dcape >= 800 * dF ? ["Strong downdrafts likely", 2] : v.dcape >= 600 * dF ? ["Strong downdrafts possible", 1] : v.dcape >= 400 * dF ? ["Limited downdraft strength", 0] : v.dcape > 0 ? ["Low downdraft strength", 0] : ["Stable", 0])),
                row("MLLCL (m)", "mllcl", n(v.mllcl), ...(!isNum(v.mllcl) ? ["—", -1] : v.mllcl >= 2000 ? ["Low boundary layer RH, tornadogenesis not favorable", 0] : v.mllcl >= 1250 ? ["Low boundary layer RH, tornadogenesis moderately favorable in well sheared environment", 1] : v.mllcl >= 750 ? ["High boundary layer RH, tornadogenesis moderately favorable in well sheared environment", 2] : ["High boundary layer RH, tornadogenesis highly favored in well sheared environment", 3])),
                row("700-500 mb Lapse Rate (C/km)", "lr75", n(v.lr75, 1), ...(!isNum(v.lr75) ? ["—", -1] : v.lr75 >= 8 ? ["Strongly unstable, large hail likely", 3] : v.lr75 >= 7 ? ["Moderately unstable, large hail possible", 2] : v.lr75 >= 5.5 ? ["Limited instability, large hail unlikely", 0] : ["Stable", 0])),
                row("0-3 km Lapse Rate (C/km)", "lr03", n(v.lr03, 1), ...(!isNum(v.lr03) ? ["—", -1] : v.lr03 >= 8 ? ["Strongly unstable in low levels, deep mixing and weakening CIN", 3] : v.lr03 >= 7 ? ["Moderately unstable in low levels, mixing increasing and CIN weakening", 2] : v.lr03 >= 5.5 ? ["Limited instability in low levels, CIN likely present", 0] : ["Stable in low levels, CIN likely present", 0])),
                row("Freezing Level (ft)", "fzl", comma(v.fzl), ...fzlQ),
                row(`PWAT (in) — ${monthName("long")} climatology`, "pw", n(v.pw, 2), ...pwQ)
            ]],
            ["Kinematics", [
                row("0-6 km Shear (kts)", "shr6", n(v.shr6), ...(!isNum(v.shr6) ? ["—", -1] : v.shr6 >= 40 ? ["Highly sheared environment, supercells highly favored", 3] : v.shr6 >= 30 ? ["Moderately sheared environment, organized multicells favored", 2] : v.shr6 >= 20 ? ["Weakly sheared environment, poorly organized multicells favored", 1] : ["Limited shear, low supercell threat", 0])),
                row("0-3 km Shear (kts)", "shr3", n(v.shr3), ...(!isNum(v.shr3) ? ["—", -1] : v.shr3 >= 40 ? ["Highly sheared in midlevels, bowing thunderstorms very likely", 3] : v.shr3 >= 30 ? ["Moderately sheared in midlevels, bowing thunderstorms likely", 2] : v.shr3 >= 20 ? ["Weakly sheared in midlevels, bowing thunderstorms unlikely", 1] : ["Limited midlevel shear, low bowing thunderstorm threat", 0])),
                row("0-1 km Shear (kts)", "shr1", n(v.shr1), ...(!isNum(v.shr1) ? ["—", -1] : v.shr1 >= 30 ? ["Highly sheared in low levels, strong tornadoes possible", 3] : v.shr1 >= 20 ? ["Moderately sheared in low levels, tornadoes possible", 2] : v.shr1 >= 10 ? ["Weakly sheared in low levels, marginally tornadic", 1] : ["Limited low level shear, low tornado threat", 0])),
                row("Effective Shear (kts)", "ebwd", n(v.ebwd), ...(!isNum(v.ebwd) ? ["—", -1] : v.ebwd >= 40 ? ["Highly sheared environment, supercells highly favored", 3] : v.ebwd >= 30 ? ["Moderately sheared environment, organized multicells favored", 2] : v.ebwd >= 20 ? ["Weakly sheared environment, poorly organized multicells favored", 1] : v.ebwd > 0 ? ["Limited shear, low supercell threat", 0] : ["None", 0])),
                row("0-3 km SRH (m2/s2)", "srh3", n(v.srh3), ...(!isNum(v.srh3) ? ["—", -1] : v.srh3 >= 250 ? ["Given a well sheared environment, tornadic supercells highly favored", 3] : v.srh3 >= 150 ? ["Given a well sheared environment, tornadic supercells moderately favored", 2] : v.srh3 >= 100 ? ["Given a well sheared environment, low tornadic supercell threat", 1] : v.srh3 >= 0 ? ["Limited tornado threat in any environment", 0] : ["Given a well sheared environment, anticyclonic supercells (left movers) dominate", 1])),
                row("0-1 km SRH (m2/s2)", "srh1", n(v.srh1), ...(!isNum(v.srh1) ? ["—", -1] : v.srh1 >= 200 ? ["Given a well sheared environment, tornadogenesis highly favorable", 3] : v.srh1 >= 125 ? ["Given a well sheared environment, tornadogenesis moderately favorable", 2] : v.srh1 >= 75 ? ["Given a well sheared environment, low tornado threat", 1] : v.srh1 >= 0 ? ["Limited tornado threat in any environment", 0] : ["Given a well sheared environment, anticyclonic supercells (left movers) dominate", 1])),
                row("Effective SRH (m2/s2)", "esrh", n(v.esrh), ...(!isNum(v.esrh) ? ["—", -1] : v.esrh >= 400 ? ["Highly efficient shear ingestion, tornadic supercells highly favored", 3] : v.esrh >= 250 ? ["Moderately efficient shear ingestion, tornadic supercells possible", 2] : v.esrh >= 150 ? ["Limited shear ingestion efficiency, marginally tornadic", 1] : v.esrh > 0 ? ["Limited tornado threat in any environment", 0] : ["None", 0]))
            ]],
            ["Composite Indices", [
                row("Microburst Composite", "mbcp", n(v.mbcp), ...(!isNum(v.mbcp) ? ["—", -1] : Math.abs(v.mbcp) >= 9 ? ["Microbursts likely", 3] : Math.abs(v.mbcp) >= 5 ? ["Chance of a microburst", 2] : Math.abs(v.mbcp) >= 3 ? ["Slight chance of a microburst", 1] : Math.abs(v.mbcp) > 0 ? ["Low microburst threat", 0] : ["None", 0])),
                row("SCP", "scp", n(v.scp, 1), ...(!isNum(v.scp) ? ["—", -1] : v.scp >= 9 ? ["High supercell threat", 3] : v.scp >= 5 ? ["Moderate supercell threat", 2] : v.scp >= 2 ? ["Elevated supercell threat", 1] : v.scp > 0 ? ["Low supercell threat", 0] : ["None", 0])),
                row("STP (Fixed Layer)", "stpf", n(v.stpf, 1), ...(!isNum(v.stpf) ? ["—", -1] : v.stpf >= 4 ? ["High tornado threat", 3] : v.stpf >= 2 ? ["Moderate tornado threat", 2] : v.stpf >= 0.5 ? ["Elevated tornado threat", 1] : v.stpf > 0 ? ["Low tornado threat", 0] : ["None", 0])),
                row("STP (Effective Layer)", "stpe", n(v.stpe, 1), ...(!isNum(v.stpe) ? ["—", -1] : v.stpe >= 4 ? ["High tornado threat", 3] : v.stpe >= 2 ? ["Moderate tornado threat", 2] : v.stpe >= 0.5 ? ["Elevated tornado threat", 1] : v.stpe > 0 ? ["Low tornado threat", 0] : ["None", 0])),
                row("Significant Hail Parameter", "ship", n(v.ship, 1), ...(!isNum(v.ship) ? ["—", -1] : v.ship >= 4 ? ["Giant hail (> 4 inches) possible", 3] : v.ship >= 2 ? ["Significant hail (> 2 inches) possible", 3] : v.ship >= 1 ? ["Severe hail (> 1 inch) possible", 2] : v.ship > 0 ? ["Sub-severe hail possible", 0] : ["None", 0]))
            ]],
            ["Storm Motion", [
                row("4-6 km Storm-relative Wind (deg/kts)", "srw46", vecTxt(v.srw46), !v.srw46 ? "—" : v.srw46.spd >= 60 ? "Low precipitation supercells (if any)" : v.srw46.spd >= 40 ? "Classic supercells (if any)" : "High precipitation supercells (if any)", 1),
                row("850-300 mb Mean Wind (deg/kts)", "m850300", vecTxt(v.m850300), v.m850300 ? `${dirName(v.m850300.dir)}, ${sp(v.m850300.spd, "qlcs")}` : "—", v.m850300 && v.m850300.spd >= 35 ? 2 : 0),
                row("Bunkers Right Motion (deg/kts)", "rm", vecTxt(v.rm), v.rm ? `${dirName(v.rm.dir)}, ${sp(v.rm.spd)}` : "—", 0),
                row("Bunkers Left Motion (deg/kts)", "lm", vecTxt(v.lm), v.lm ? `${dirName(v.lm.dir)}, ${sp(v.lm.spd)}` : "—", 0)
            ]]
        ] });

        // ===== HAIL =====
        const coreLookup = (tbl, x) => { if (!isNum(x)) return null; if (x < tbl[0][0]) return "below"; let r = tbl[0]; tbl.forEach(t => { if (x >= t[0]) r = t; }); return r; };
        const fz = coreLookup(FZL_CORE, v.fzl), wb = coreLookup(WBZ_CORE, v.wbz);
        const coreTxt = (r) => r === null ? "—" : r === "below" ? "Below table range (< 6,000 ft)" : `50 dBZ core ≥ ${comma(r[1])} ft for 1" · ≥ ${comma(r[2])} ft for 3/4"`;
        const hailSz = (lvl) => [["", 0], ["Severe: ≥ 1 inch", 1], ["Significant: ≥ 2 inches", 2], ["Giant: ≥ 4 inches", 3]][lvl] || ["", 0];
        S.push({ id: "hail", title: "Hail", groups: [["Melting level & core heights", [
            row("Melting Layer (FZL) ft", "fzl", comma(v.fzl), coreTxt(fz), 1),
            row("Wet Bulb Zero (WBZ) ft", "wbz", comma(v.wbz), coreTxt(wb), 1),
            row("-20 C Height ft", "h20", comma(v.h20), "Compare with 50 dBZ / hail-core heights", -1),
            row("Equilibrium Level ft (MU)", "elft", comma(v.elft), "Storm-top reference", -1)
        ]], ["Critical thresholds", [
            row("Large Hail Parameter (LHP)", "lhp", n(v.lhp, 1), ...hailSz(!isNum(v.lhp) ? 0 : v.lhp >= 8 ? 3 : v.lhp >= 5 ? 2 : v.lhp >= 4 ? 1 : 0)),
            row("Most Unstable CAPE (MUCAPE)", "mucape", n(v.mucape), ...hailSz(tri(v.mucape, 1600 * cF, 1850 * cF, 3000 * cF) || 0)),
            row("Effective Bulk Shear (EBWD) kt", "ebwd", n(v.ebwd), ...hailSz(tri(v.ebwd, 30, 40, 46) || 0)),
            row("Significant Hail Parameter (SHIP)", "ship", n(v.ship, 1), isNum(v.ship) && v.ship > 1 ? "A SHIP value greater than 1 is indicative of a greater potential for significant hail" : "", isNum(v.ship) && v.ship > 1 ? 2 : 0),
            row("700-500 mb Lapse Rate", "lr75", n(v.lr75, 1), ...hailSz(!isNum(v.lr75) ? 0 : v.lr75 >= 7 ? 3 : v.lr75 >= 6.5 ? 2 : 0))
        ]]] });

        // ===== WIND =====
        const invV = yn("invV", isNum(v.mllcl) && isNum(v.lr03) && v.mllcl >= 2000 && v.lr03 >= 8);
        const weakEb = yn("weakEb", isNum(v.ebwd) && v.ebwd < 20), weakBl = yn("weakBl", isNum(v.mean01) && v.mean01 < 15), dryAd = yn("dryAd", isNum(v.lr03) && v.lr03 >= 9.5);
        const mb = v.mbcp;
        S.push({ id: "wind", title: "Wind", groups: [
            ["Wet microburst", [
                row("Microburst Composite (MBCP)", "mbcp", n(mb), ...(!isNum(mb) ? ["—", -1] : mb >= 9 ? ["Microbursts are Likely", 3] : mb >= 5 ? ["Chance of a Microburst", 2] : mb >= 3 ? ["Slight Chance of a Microburst", 1] : ["Microbursts Unlikely", 0])),
                row("0-3 km Max Theta-e Difference (K)", "tediff", n(v.tediff), ...fav(isNum(v.tediff) ? v.tediff > 25 : null)),
                row("Surface Based CAPE (SBCAPE)", "sbcape", n(v.sbcape), ...fav(isNum(v.sbcape) ? v.sbcape >= 3100 * cF : null)),
                row("Downdraft CAPE (DCAPE)", "dcape", n(v.dcape), ...fav(isNum(v.dcape) ? v.dcape >= SE.windDcape : null)),
                row("Precipitable Water (PW) in", "pw", n(v.pw, 2), ...fav(isNum(v.pw) ? v.pw >= 1.5 : null)),
                row("0-3 km Lapse Rate", "lr03", n(v.lr03, 1), ...fav(isNum(v.lr03) ? v.lr03 >= 8.4 : null))
            ]],
            ["Dry microburst", [
                row("Inverted-V sounding", "invV", invV ? "yes" : "no", invV ? "Dry microburst possible" : "Look at wet microburst or QLCS potential", invV ? 2 : 0, { input: "invV", auto: "auto: ML LCL ≥ 2000 m and 0-3 km LR ≥ 8" }),
                row("Most Unstable CAPE (MUCAPE)", "mucape", n(v.mucape), ...fav(isNum(v.mucape) ? v.mucape > 0 : null)),
                row("Weak Effective Bulk Shear (EBWD)", "weakEb", weakEb ? "yes" : "no", ...fav(weakEb), { input: "weakEb", auto: "auto: EBWD < 20 kt" }),
                row("Weak Boundary Layer Winds", "weakBl", weakBl ? "yes" : "no", ...fav(weakBl), { input: "weakBl", auto: "auto: 0-1 km mean wind < 15 kt" }),
                row("0-3 km LR ≥ Dry Adiabatic", "dryAd", dryAd ? "yes" : "no", ...fav(dryAd), { input: "dryAd", auto: "auto: 0-3 km LR ≥ 9.5 C/km" })
            ]],
            ["QLCS / derecho / cold-pool driven", [
                row("Derecho Composite Parameter (DCP)", "dcp", n(v.dcp, 1), ...fav(isNum(v.dcp) ? v.dcp >= 2 : null)),
                row("Downdraft CAPE (DCAPE)", "dcape", n(v.dcape), ...fav(isNum(v.dcape) ? v.dcape >= 980 * dF : null)),
                row("0-6 km Mean Wind kt", "mean06", n(v.mean06), ...fav(isNum(v.mean06) ? v.mean06 >= 16 : null)),
                row("Most Unstable CAPE (MUCAPE)", "mucape", n(v.mucape), ...fav(isNum(v.mucape) ? v.mucape >= SE.windMu : null)),
                row("Effective Bulk Shear (EBWD) kt", "ebwd", n(v.ebwd), ...fav(isNum(v.ebwd) ? v.ebwd >= SE.windEb : null))
            ]]
        ] });

        // ===== TORNADO =====
        const lineDir = isNum(+inp.lineDir) && inp.lineDir !== "" && inp.lineDir !== undefined ? +inp.lineDir : null;
        let lnShear = null;
        if (lineDir !== null && v.shr3uv) { const r = lineDir * Math.PI / 180; lnShear = Math.abs(v.shr3uv[0] * Math.cos(r) - v.shr3uv[1] * Math.sin(r)); }
        const rij = yn("rij", false), bnd = yn("bnd", false);
        let nst = null;
        if ([v.lr01, v.cape3, v.mlcin, v.shr6].every(isNum)) {
            const shr6ms = v.shr6 * KT;
            nst = Math.max(0, v.lr01 / 9) * (v.cape3 / 100) * Math.max(0, (225 - Math.abs(v.mlcin)) / 200) * Math.max(0, (18 - shr6ms) / 5) * (bnd ? 1 : 0);
        }
        const esrhTxt = !isNum(v.esrh) ? ["—", -1] : v.esrh >= 450 ? ["Violent tornadoes (EF4 and EF5) possible", 3] : v.esrh >= 300 ? ["Strong tornadoes (EF2 and EF3) possible", 3] : v.esrh > 150 ? ["Weak tornadoes (EF0 to EF1) possible", 2] : v.esrh >= 145 ? ["Approximate threshold for supercell development", 1] : ["", 0];
        S.push({ id: "tor", title: "Tornado", groups: [
            ["Mesocyclonic", [
                row("Significant Tornado Parameter (eff.)", "stpe", n(v.stpe, 1), ...fav(isNum(v.stpe) ? v.stpe > 1 : null)),
                row("0-1 km Shear kt", "shr1", n(v.shr1), ...fav(isNum(v.shr1) ? v.shr1 >= 15 : null)),
                row("Effective Bulk Shear (EBWD) kt", "ebwd", n(v.ebwd), ...fav(isNum(v.ebwd) ? v.ebwd >= 40 : null)),
                row("Effective SRH (ESRH)", "esrh", n(v.esrh), ...esrhTxt),
                row("100 mb Mean Parcel LCL (MLLCL) m", "mllcl", n(v.mllcl), ...fav(isNum(v.mllcl) ? v.mllcl < 1000 : null)),
                row("100 mb Mean Parcel CAPE (MLCAPE)", "mlcape", n(v.mlcape), ...fav(isNum(v.mlcape) ? v.mlcape >= SE.torMl : null)),
                row("100 mb Mean Parcel CIN (MLCIN)", "mlcin", n(v.mlcin), ...fav(isNum(v.mlcin) ? v.mlcin > -50 : null))
            ]],
            ["QLCS / cold-pool driven", [
                row("0-3 km Line-Normal Bulk Shear kt", "lnShear", n(lnShear), ...(lnShear === null ? ["Enter the line orientation", -1] : fav(lnShear >= 30)), { input: "lineDir", numeric: true }),
                row("RIJ or outflow surge/bow in line", "rij", rij ? "yes" : "no", ...fav(rij), { input: "rij", manual: true }),
                row("3CAPE (ML, J/kg)", "cape3", n(v.cape3), ...fav(isNum(v.cape3) ? v.cape3 >= 40 : null))
            ]],
            ["Non-mesocyclonic (landspout / waterspout)", [
                row("Non-Supercell Tornado Parameter", "nst", bnd ? n(nst, 1) : "0", bnd ? fav(nst > 1)[0] : "Needs a boundary with vorticity (set below)", bnd ? fav(nst > 1)[1] : 0, { note: "uses vorticity = 8×10⁻⁵ s⁻¹ when the boundary box is yes" }),
                row("Stationary boundary w/ sfc vorticity > 8×10⁻⁵ s⁻¹", "bnd", bnd ? "yes" : "no", ...fav(bnd), { input: "bnd", manual: true }),
                row("0-1 km Lapse Rate", "lr01", n(v.lr01, 1), ...fav(isNum(v.lr01) ? v.lr01 > 9 : null)),
                row("3CAPE", "cape3", n(v.cape3), ...fav(isNum(v.cape3) ? v.cape3 > 100 : null)),
                row("100 mb Mean Parcel CIN (MLCIN)", "mlcin", n(v.mlcin), ...fav(isNum(v.mlcin) ? v.mlcin > -25 : null)),
                row("0-6 km Bulk Shear kt", "shr6", n(v.shr6), ...fav(isNum(v.shr6) ? v.shr6 <= 25 : null))
            ]]
        ] });

        // ===== FLASH FLOOD =====
        const pwF = (() => { const t = PW_FF[month()], x = v.pw; if (!isNum(x) || x === 0) return ["—", -1]; return x >= t[0] ? ["Maximum", 3] : x >= t[1] ? ["Above 99th Percentile", 3] : x >= t[2] ? ["Above 75th Percentile", 2] : x >= t[3] ? ["Near Normal", 1] : ["Below Normal", 0]; })();
        const pwInterp = { "Maximum": "Very Favorable Conditions for Flash Flooding", "Above 99th Percentile": "Very Favorable Conditions for Flash Flooding", "Above 75th Percentile": "Favorable Conditions for Flash Flooding", "Near Normal": "Investigate Further", "Below Normal": "Flash Flooding Not Likely" }[pwF[0]] || "";
        const lclFt = isNum(v.mllcl) ? v.mllcl * FT : null, wcd = isNum(v.fzl) && isNum(lclFt) ? v.fzl - lclFt : null;
        const wcdT = !isNum(wcd) ? ["—", -1] : wcd >= 15000 ? ["Very Favorable", 3] : wcd >= 10000 ? ["Favorable", 2] : wcd >= 8000 ? ["Neutral", 1] : wcd > 0 ? ["Unfavorable", 0] : ["—", -1];
        const capeOk = yn("capeOk", isNum(v.mlcape) && v.mlcape >= 500 && v.mlcape <= 2000);
        const skinny = yn("skinny", isNum(v.ncape) && v.ncape > 0 && v.ncape < 0.15);
        const ncT = !isNum(v.ncape) ? ["—", -1] : v.ncape >= 0.3 ? ["Not favorable, watch for training cells", 0] : v.ncape >= 0.15 ? ["Favorable", 2] : v.ncape >= 0.1 ? ["Very Favorable", 3] : ["", 0];
        const lowOk = isNum(v.lowrh) && v.lowrh >= 70, midOk = isNum(v.midrh) && v.midrh >= 70;
        const favCount = [pwF[1] >= 2, wcdT[1] >= 2, capeOk, skinny, ncT[1] >= 2, lowOk && midOk].filter(Boolean).length;
        const peAuto = Math.min(5, 1 + Math.round(favCount * 4 / 6));
        const pe = inp.pe && inp.pe !== "auto" ? +inp.pe : peAuto;
        autos.pe = String(peAuto);
        const mot = (s) => !isNum(s) ? ["—", -1] : s <= 10 ? ["Very Favorable", 3] : s <= 15 ? ["Favorable", 2] : s <= 20 ? ["Neutral", 1] : ["Unfavorable", 0];
        const motAuto = [v.lclElMean, v.corDown, v.corUp].some(s => isNum(s) && s <= 15) ? "Slow" : [v.lclElMean, v.corDown, v.corUp].every(s => isNum(s) && s > 20) ? "Fast" : "Neutral";
        const motion = inp.motion && inp.motion !== "auto" ? inp.motion : motAuto;
        autos.motion = motAuto;
        const motTxt = { Fast: "Watch Closely For Training", Slow: "Storms More Likely to Produce Flash Flooding", Neutral: "Look Closely at Other Factors" }[motion];
        S.push({ id: "ff", title: "Flash Flood", groups: [
            ["Section 1: Precipitation efficiency", [
                row(`1) Precipitable Water in (${monthName("short")} climo)`, "pw", n(v.pw, 2), `${pwF[0]} — ${pwInterp}`, pwF[1]),
                row("2) Warm Cloud Layer Depth ft (FZL − LCL)", "wcd", comma(wcd), `${wcdT[0]} (FZL ${comma(v.fzl)} ft − ML LCL ${comma(lclFt)} ft)`, wcdT[1]),
                row("3a) CAPE between 500 and 2,000 J/kg", "capeOk", capeOk ? "yes" : "no", capeOk ? "Favorable" : "", capeOk ? 2 : 0, { input: "capeOk", auto: `auto: MLCAPE ${n(v.mlcape)}` }),
                row("3b) Long, skinny CAPE profile", "skinny", skinny ? "yes" : "no", skinny ? "Favorable" : "", skinny ? 2 : 0, { input: "skinny", auto: "auto: NCAPE < 0.15" }),
                row("3c) NCAPE", "ncape", n(v.ncape, 2), ...ncT),
                row("4) LowRH %", "lowrh", n(v.lowrh), lowOk ? "Favorable" : "Not Favorable", lowOk ? 2 : 0),
                row("4) MidRH %", "midrh", n(v.midrh), midOk ? "Favorable" : "Not Favorable", midOk ? 2 : 0),
                row("Precipitation efficiency (1–5)", "pe", String(pe), `${["", "Inefficient", "Somewhat inefficient", "Moderate", "Efficient", "Very efficient"][pe]}${inp.pe && inp.pe !== "auto" ? " (your rating)" : ` (auto from ${favCount}/6 favorable items)`}`, pe >= 4 ? 3 : pe >= 3 ? 2 : 0, { input: "pe" })
            ]],
            ["Section 2: Storm motion", [
                row("5) LCL-EL Cloud Layer Mean Wind kt", "lclElMean", n(v.lclElMean), ...mot(v.lclElMean)),
                row("6) Corfidi Downshear Wind kt", "corDown", n(v.corDown), ...mot(v.corDown)),
                row("7) Corfidi Upshear Wind kt", "corUp", n(v.corUp), ...mot(v.corUp)),
                row("Expected storm motion", "motion", motion, `${motTxt}${inp.motion && inp.motion !== "auto" ? " (your call)" : " (auto)"}`, motion === "Slow" ? 3 : motion === "Fast" ? 1 : 1, { input: "motion" })
            ]],
            ["Section 3: Existing environment (from AWIPS hydro procedures, radar, local knowledge)", [
                ["mesoFx", "Localized / mesoscale effects (stalled boundary, orographic lift, snowmelt…)", "Favorable"],
                ["soil", "High soil moisture?", "Favorable"], ["ffg", "Low FFG areas?", "Favorable"],
                ["antecedent", "Antecedent rainfall in DP or MRMS?", "Pay Attention to Estimates Closely"],
                ["urban", "Notable urbanized areas in the area of concern?", "Favorable"],
                ["kdp", "Melting hail (KDP > 4-5 deg/km) impacting DP rain rates?", "Pay Attention to Estimates Closely"]
            ].map(([k, label, yes]) => row(label, k, inp[k] === "yes" ? "yes" : "no", inp[k] === "yes" ? yes : "", inp[k] === "yes" ? 2 : 0, { input: k, manual: true }))]
        ] });

        // ===== OVERALL THREATS (Quick Mesoanalysis K22-K24) =====
        const ov = {};
        ov.season = { key: sKey, auto: sPick === "auto", ...SE };
        if (!isNum(v.sbcape) || v.sbcape < 50) { ov.hail = ov.wind = ov.tor = ["None", 0]; }
        else {
            const sh = v.ship, eb = v.ebwd, lr = v.lr75, mu = v.mucape;
            ov.hail = sh > 8 && eb >= 46 && lr >= 7 && mu >= 3000 ? ["Environment supportive of giant (>4 inch) hail", 3]
                : sh > 1 && eb >= 39 && lr >= 6.5 && mu >= 1850 ? ["Environment supportive of significant (>2 inch) hail", 3]
                : sh > 0 && eb >= 29 && lr >= SE.hailLr && mu >= SE.hailMu ? ["Environment supportive of severe (>1 inch) hail", 2] : ["Any hail would most likely be sub-severe", 0];
            const m83 = v.m850300 ? v.m850300.spd : null;
            ov.wind = v.dcape >= SE.windDcape && eb >= SE.windEb && m83 >= 35 && mu >= SE.windMu ? [sKey === "warm" ? "Strong winds from cold-pool driven QLCS favorable" : "Strong winds from QLCS favorable", 3]
                : Math.abs(v.mbcp || 0) >= 5 && eb <= 20 && v.pw >= 1.5 && v.sbcape >= 3000 && v.dcape >= 900 ? ["High wet microburst downdraft potential", 3] : ["Overall low damaging wind potential", 0];
            ov.tor = v.stpe > 1 && eb >= 39 && v.esrh >= 150 && v.mlcape >= SE.torMl ? ["High mesocyclonic tornado threat", 3] : ["Low mesocyclonic tornado threat", 0];
        }
        ov.ff = [`Precip. efficiency ${pe}/5 · ${motion.toLowerCase()} storm motion`, pe >= 4 && motion === "Slow" ? 3 : pe >= 3 ? 2 : 0];
        // Why the spreadsheet's formula (K22-K24) landed where it did, plus an ingredients note when its warm-season gates
        // understate a high-shear / low-CAPE (cool-season) environment. The spreadsheet's own verdict is left unchanged.
        if (isNum(v.sbcape) && v.sbcape >= 50) {
            const n0 = (x, d = 0) => isNum(x) ? x.toFixed(d) : "—";
            const miss = (L) => L.filter(([ok]) => !ok).map(([, t]) => t);
            const why = (L) => { const m = miss(L); return m.length ? `${sKey === "warm" ? "Spreadsheet formula" : SE.name + " thresholds"} not met: ${m.join(", ")}` : ""; };
            const m83 = v.m850300 ? v.m850300.spd : null;
            if (ov.tor[1] === 0) ov.tor[2] = why([[v.stpe > 1, `eff. STP ${n0(v.stpe, 1)} (needs > 1)`], [v.ebwd >= 39, `eff. shear ${n0(v.ebwd)} kt (needs ≥ 39)`],
                [v.esrh >= 150, `ESRH ${n0(v.esrh)} m²/s² (needs ≥ 150)`], [v.mlcape >= SE.torMl, `MLCAPE ${n0(v.mlcape)} J/kg (needs ≥ ${SE.torMl})`]]);
            if (ov.hail[1] === 0) ov.hail[2] = why([[v.ship > 0, `SHIP ${n0(v.ship, 1)} (needs > 0)`], [v.ebwd >= 29, `eff. shear ${n0(v.ebwd)} kt (needs ≥ 29)`],
                [v.lr75 >= SE.hailLr, `700-500 mb lapse rate ${n0(v.lr75, 1)} °C/km (needs ≥ ${SE.hailLr})`], [v.mucape >= SE.hailMu, `MUCAPE ${n0(v.mucape)} J/kg (needs ≥ ${SE.hailMu})`]]);
            if (ov.wind[1] === 0) ov.wind[2] = why([[v.dcape >= SE.windDcape, `DCAPE ${n0(v.dcape)} J/kg (needs ≥ ${SE.windDcape})`], [v.ebwd >= SE.windEb, `eff. shear ${n0(v.ebwd)} kt (needs ≥ ${SE.windEb})`],
                [m83 >= 35, `850-300 mb mean wind ${n0(m83)} kt (needs ≥ 35)`], [v.mucape >= SE.windMu, `MUCAPE ${n0(v.mucape)} J/kg (needs ≥ ${SE.windMu})`]]);
            // SHERBE (Sherburn & Parker 2014): (0-3 km lapse rate / 5.2) × (effective bulk shear / 27 m/s); ≥ 1 flags HSLC severe potential
            const sherbe = isNum(v.lr03) && isNum(v.ebwd) ? Math.max(0, v.lr03) / 5.2 * (v.ebwd * 0.5144) / 27 : null;
            const hslc = isNum(v.mlcape) && v.mlcape < 1000 && v.ebwd >= 35;
            if (ov.tor[1] === 0 && v.stpe >= 1 && v.esrh >= 150 && v.ebwd >= 39)
                ov.tor[3] = `Ingredients view: eff. STP ${n0(v.stpe, 1)}, ESRH ${n0(v.esrh)}, eff. shear ${n0(v.ebwd)} kt and LCL ${n0(v.mllcl)} m support tornadic supercells${sKey === "warm" ? "; the warm-season MLCAPE ≥ 1500 gate excludes many cool-season tornado days (try the Cool or Transition thresholds)" : ""}.`;
            if (hslc && sherbe >= 1) {
                const t = `High-shear / low-CAPE setup: SHERBE ${n0(sherbe, 1)} (≥ 1 flags HSLC severe potential, Sherburn & Parker 2014).`;
                ov.wind[3] = `${t} Damaging winds possible with any organized convection; the formula's DCAPE/MUCAPE gates are warm-season values.`;
                if (!ov.tor[3]) ov.tor[3] = `${t} Tornadoes possible with organized convection.`;
                else ov.tor[3] += ` ${t}`;
            }
        }
        return { v, S, ov };
    }

    // ---------- rendering ----------
    const LVL = ["lv0", "lv1", "lv2", "lv3"];
    let lastCtx = null;
    function render(box, P, A, onChange) {
        lastCtx = { box, P, A, onChange };
        if (!P || !A || !P.prof.hasThermo) { box.innerHTML = `<div class="empty">Load a RAOB or model sounding (not a VAD) to fill in the checklist.</div>`; return; }
        const vt = P.times ? P.times[P.ti] : P.time;                 // checklist uses the case's month (PW climatology)
        const { v, S, ov } = build(P, A, { month: vt ? vt.getUTCMonth() + 1 : null });
        const spcOn = Object.keys(v.src).length;
        const cell = (r) => {
            if (!r.input) return `<td class="val">${r.val}${r.src ? ` <span class="chk-src" title="Value from SPC mesoanalysis">SPC</span>` : ""}</td>`;
            if (r.input === "lineDir") return `<td class="val"><input type="number" min="0" max="359" step="5" data-k="lineDir" value="${inp.lineDir ?? ""}" placeholder="line °" title="Orientation of the line, e.g. 30 for a SSW–NNE line" class="chk-num"> ${r.val}</td>`;
            if (r.input === "pe") return `<td class="val"><select data-k="pe">${["auto", 1, 2, 3, 4, 5].map(o => `<option value="${o}"${String(inp.pe || "auto") === String(o) ? " selected" : ""}>${o === "auto" ? `auto (${autos.pe})` : o}</option>`).join("")}</select></td>`;
            if (r.input === "motion") return `<td class="val"><select data-k="motion">${["auto", "Slow", "Neutral", "Fast"].map(o => `<option value="${o}"${(inp.motion || "auto") === o ? " selected" : ""}>${o === "auto" ? `auto (${autos.motion})` : o}</option>`).join("")}</select></td>`;
            const cur = inp[r.input] || (r.manual ? "no" : "auto");
            const opts = r.manual ? ["no", "yes"] : ["auto", "yes", "no"];
            return `<td class="val"><select data-k="${r.input}" title="${r.auto || ""}">${opts.map(o => `<option value="${o}"${cur === o ? " selected" : ""}>${o === "auto" ? `auto (${autos[r.input] || r.val})` : o}</option>`).join("")}</select></td>`;
        };
        const ovBox = (t, o) => `<div class="chk-ov ${LVL[Math.max(o[3] ? 2 : 0, o[1])]}"><div class="chk-ov-t">${t}</div><div>${o[0]}</div>${o[2] ? `<div class="chk-ov-why">${escapeHtml(o[2])}</div>` : ""}${o[3] ? `<div class="chk-ov-ing">⚠ ${escapeHtml(o[3])}</div>` : ""}</div>`;
        const se = ov.season;
        const seasonSel = `<label class="chk-season" title="Warm = the office spreadsheet. Transition/Cool lower the CAPE and DCAPE gates (HSLC literature); shear and SRH gates are unchanged.">Thresholds
            <select id="chkSeason">${[["auto", `Auto (${se.auto ? se.name.toLowerCase() : SEASONS[seasonOfMonth(month())].name.toLowerCase()}, ${monthName("short")})`], ["warm", "Warm season (spreadsheet)"], ["transition", "Transition season"], ["cool", "Cool season"]]
                .map(([k, l]) => `<option value="${k}"${seasonPref === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>`;
        let h = `<div class="chk-head">${seasonSel}<div><b>${escapeHtml(P.label)}</b> · ${escapeHtml(P.when || "")}${spcOn ? ` · <span class="chk-src">SPC</span> mesoanalysis values used for ${spcOn} fields (pulled ${zuluStamp(spcPull.t)})` : ""}</div>
            <div class="chk-actions"><button id="chkSpc" title="Pull SPC's own mesoanalysis values for this point (current hour) — what the spreadsheet's RAP Data tab used">Use SPC mesoanalysis (now)</button>
            <button id="chkCopy" title="Copy a text summary for the event log">Copy summary</button><button id="chkCsv">Download CSV</button><button id="chkReset" title="Clear your manual answers">Reset answers</button></div></div>
            <div class="chk-ovrow">${ovBox("Hail", ov.hail)}${ovBox("Wind", ov.wind)}${ovBox("Tornado", ov.tor)}${ovBox("Flash flood", ov.ff)}</div>
            <div class="chk-msg" id="chkMsg"></div><div class="chk-grid">`;
        S.forEach(sec => {
            h += `<div class="chk-sec chk-${sec.id}"><h3>${sec.title}</h3><table class="chk-tbl">`;
            sec.groups.forEach(([g, rows]) => {
                h += `<tr class="grp"><th colspan="3">${g}</th></tr>`;
                rows.forEach(r => { h += `<tr class="${LVL[Math.max(0, r.level)] || ""}${r.level < 0 ? " na" : ""}"><th>${r.label}${r.note ? `<small>${r.note}</small>` : ""}</th>${cell(r)}<td class="txt">${r.txt || ""}</td></tr>`; });
            });
            h += `</table></div>`;
        });
        h += `</div><div class="pp-note">Thresholds and wording are from the office's Mesoanalysis Parameters Workspace. Values are computed from the loaded profile with SPC/SHARPpy definitions; “auto” answers can be overridden and are remembered in this browser. NST is approximate (sounding has no surface vorticity).</div>`;
        box.innerHTML = h;
        box.querySelectorAll("[data-k]").forEach(e => e.addEventListener("change", () => { inp[e.dataset.k] = e.value; saveInp(); render(box, P, A, onChange); }));
        $("chkSeason").onchange = (e) => { seasonPref = e.target.value; try { localStorage.setItem("spcMesoChkSeason", seasonPref); } catch (x) { /* ignore */ } render(box, P, A, onChange); };
        $("chkReset").onclick = () => { inp = {}; saveInp(); render(box, P, A, onChange); };
        $("chkCopy").onclick = () => { const t = textSummary(P, S, ov); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => msg("Summary copied."), () => { msg("Copy blocked by the browser — text shown below."); $("chkMsg").innerHTML += `<pre class="chk-pre">${escapeHtml(t)}</pre>`; }); };
        $("chkCsv").onclick = () => downloadCsv(P, S, ov);
        $("chkSpc").onclick = async () => {
            msg("Asking SPC for its mesoanalysis values at this point…");
            try { await pullSpc(P.lat, P.lon); render(box, P, A, onChange); msg(`SPC mesoanalysis values loaded (${Object.keys(spcPull.vals).length} fields).`); }
            catch (e) { msg(e instanceof TypeError ? "SPC's point-value page can't be read from a web page (it doesn't allow cross-site access), so the checklist keeps using the model analysis — load the RAP at the current hour for the closest match." : `SPC values unavailable: ${escapeHtml(e.message)}`, true); }
        };
    }
    function msg(t, err) { const m = $("chkMsg"); if (m) { m.innerHTML = t; m.classList.toggle("fetch-error", !!err); } }
    function textSummary(P, S, ov) {
        const L = [`MESOANALYSIS CHECKLIST — ${P.label} — ${P.when || ""}`, `Generated ${new Date().toISOString().slice(0, 16)}Z`, "",
            `OVERALL: Hail: ${ov.hail[0]} | Wind: ${ov.wind[0]} | Tornado: ${ov.tor[0]} | Flash flood: ${ov.ff[0]}`,
            `THRESHOLDS: ${ov.season ? ov.season.name + (ov.season.auto ? " (auto by month)" : " (chosen)") : "Warm season"}`,
            ...["tor", "wind"].filter(k => ov[k][3]).map(k => `NOTE (${k === "tor" ? "Tornado" : "Wind"}): ${ov[k][3]}`)];
        S.forEach(sec => { L.push("", `== ${sec.title.toUpperCase()} ==`); sec.groups.forEach(([g, rows]) => { L.push(`-- ${g}`); rows.forEach(r => L.push(`${r.label}: ${r.val}${r.txt ? ` — ${r.txt}` : ""}`)); }); });
        return L.join("\n");
    }
    function downloadCsv(P, S, ov) {
        const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
        const L = [["Section", "Group", "Parameter", "Value", "Interpretation"].map(q).join(",")];
        [["Overall", "", "Hail", "", ov.hail[0]], ["Overall", "", "Wind", "", ov.wind[0]], ["Overall", "", "Tornado", "", ov.tor[0]], ["Overall", "", "Flash flood", "", ov.ff[0]]].forEach(r => L.push(r.map(q).join(",")));
        S.forEach(sec => sec.groups.forEach(([g, rows]) => rows.forEach(r => L.push([sec.title, g, r.label, r.val, r.txt].map(q).join(",")))));
        const blob = new Blob([`${q(P.label)},${q(P.when)}\n` + L.join("\n")], { type: "text/csv" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `meso_checklist_${(P.label || "point").replace(/[^\w]+/g, "_")}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    return { render, COUNTIES, build, setInputs: (o) => { inp = o || {}; } };
})();
