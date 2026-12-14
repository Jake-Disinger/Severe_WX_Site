// Contour model driver.
//   node model/run_model.mjs --config model/config.json --work work --mode hourly --out _site/data/contour/latest
//   node model/run_model.mjs --config model/config.json --work work --mode daily  --out data/scorecard/forecasts
//   node model/run_model.mjs --config model/config.json --work work --mode case   --out _cases/2024052009
// Reads the profiles written by build_profiles.py, runs the checklist at every grid point
// (worker threads), applies the storm-coverage factor, smooths, and writes compact binary fields.
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { derive, makeGrid, standardWindows, PARAMS_NEEDED, dayOfYear } from "./calib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const cfg = JSON.parse(fs.readFileSync(arg("config", "model/config.json"), "utf8"));
const mode = arg("mode", "hourly");
const wd = path.join(arg("work", "work"), mode);
const outDir = arg("out", mode === "hourly" ? "_site/data/contour/latest" : "data/scorecard/forecasts");
const writer = mode === "daily" ? "daily" : "hourly";             // a past case is written like a live run
const meta = JSON.parse(fs.readFileSync(path.join(wd, "profiles.json"), "utf8"));
const { nlat, nlon, lat0, lon0, res } = meta;
const npts = nlat * nlon;
const cycle = new Date(meta.cycle.replace("Z", ":00Z"));

// fields written for the dashboard: [name, label, units, type, scale]
const PARAMS = [
    ["sbcape", "SBCAPE", "J/kg", 1], ["mlcape", "MLCAPE", "J/kg", 1], ["mucape", "MUCAPE", "J/kg", 1], ["mlcin", "MLCIN", "J/kg", 1],
    ["mllcl", "ML LCL", "m AGL", 1], ["dcape", "DCAPE", "J/kg", 1], ["lr03", "0-3 km lapse rate", "C/km", 10], ["lr75", "700-500 mb lapse rate", "C/km", 10],
    ["pw", "Precipitable water", "in", 100], ["shr1", "0-1 km shear", "kt", 1], ["shr6", "0-6 km shear", "kt", 1], ["ebwd", "Effective bulk shear", "kt", 1],
    ["srh1", "0-1 km SRH", "m2/s2", 1], ["srh3", "0-3 km SRH", "m2/s2", 1], ["esrh", "Effective SRH", "m2/s2", 1],
    ["stpe", "STP (effective)", "", 10], ["stpf", "STP (fixed)", "", 10], ["scp", "Supercell composite", "", 10], ["ship", "SHIP", "", 10],
    ["dcp", "Derecho composite", "", 10], ["mbcp", "Microburst composite", "", 1], ["lhp", "Large hail parameter", "", 10], ["fzl", "Freezing level", "ft AGL", 0.1]
];
const HZ = ["tor", "hail", "wind"];
const HAS_FF = !!(cfg.hazards && cfg.hazards.ff);

function runHour(pool, fh) {
    const bytes = fs.readFileSync(path.join(wd, `f${String(fh).padStart(2, "0")}.prof.bin`));
    const sab = new SharedArrayBuffer(bytes.length);
    new Uint8Array(sab).set(bytes);
    const res_ = {};
    const chunk = Math.ceil(npts / (pool.length * 4));
    const jobs = [];
    for (let s = 0; s < npts; s += chunk) jobs.push([s, Math.min(npts, s + chunk)]);
    const month = new Date(cycle.getTime() + fh * 3600e3).getUTCMonth() + 1;
    return new Promise((resolve, reject) => {
        let next = 0, done = 0;
        const feed = (w) => {
            if (next >= jobs.length) return;
            const [start, end] = jobs[next++];
            w.postMessage({ buf: sab, npts, start, end, month, lat0, lon0, res, nlon });
        };
        pool.forEach(w => {
            w.removeAllListeners("message"); w.removeAllListeners("error");
            w.on("error", reject);
            w.on("message", ({ start, out }) => {
                for (const [k, a] of Object.entries(out)) { (res_[k] ||= new Float32Array(npts).fill(NaN)).set(a, start); }
                if (++done === jobs.length) resolve(res_); else feed(w);
            });
            feed(w);
        });
    });
}


// ---------- grid helpers ----------
const midLat = lat0 + (nlat - 1) * res / 2;
const kmY = 111.2 * res, kmX = 111.2 * Math.cos(midLat * Math.PI / 180) * res;
function boxMean(src, rx, ry) {                       // neighborhood mean with a summed-area table
    const S = new Float64Array((nlat + 1) * (nlon + 1));
    for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++)
        S[(i + 1) * (nlon + 1) + j + 1] = src[i * nlon + j] + S[i * (nlon + 1) + j + 1] + S[(i + 1) * (nlon + 1) + j] - S[i * (nlon + 1) + j];
    const out = new Float32Array(npts);
    for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++) {
        const i0 = Math.max(0, i - ry), i1 = Math.min(nlat - 1, i + ry), j0 = Math.max(0, j - rx), j1 = Math.min(nlon - 1, j + rx);
        const s = S[(i1 + 1) * (nlon + 1) + j1 + 1] - S[i0 * (nlon + 1) + j1 + 1] - S[(i1 + 1) * (nlon + 1) + j0] + S[i0 * (nlon + 1) + j0];
        out[i * nlon + j] = s / ((i1 - i0 + 1) * (j1 - j0 + 1));
    }
    return out;
}
function gauss(src, sigmaKm) {
    if (!sigmaKm) return src;
    const pass = (a, horiz) => {
        const sig = sigmaKm / (horiz ? kmX : kmY), r = Math.ceil(3 * sig);
        const w = []; let ws = 0;
        for (let k = -r; k <= r; k++) { const x = Math.exp(-k * k / (2 * sig * sig)); w.push(x); ws += x; }
        const out = new Float32Array(npts);
        for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++) {
            let s = 0, n = 0;
            for (let k = -r; k <= r; k++) {
                const ii = horiz ? i : i + k, jj = horiz ? j + k : j;
                if (ii < 0 || jj < 0 || ii >= nlat || jj >= nlon) continue;
                const v = a[ii * nlon + jj]; if (!isFinite(v)) continue;
                s += v * w[k + r]; n += w[k + r];
            }
            out[i * nlon + j] = n ? s / n : NaN;
        }
        return out;
    };
    return pass(pass(src, true), false);
}
// ---------- writers ----------
function writeU8(file, arr, scale = 100) {
    const b = new Uint8Array(npts);
    for (let p = 0; p < npts; p++) b[p] = isFinite(arr[p]) ? Math.max(0, Math.min(255, Math.round(arr[p] * scale))) : 255;
    fs.writeFileSync(file, b);
}
function writeI16(file, arr, scale) {
    const b = new Int16Array(npts);
    for (let p = 0; p < npts; p++) b[p] = isFinite(arr[p]) ? Math.max(-32767, Math.min(32767, Math.round(arr[p] * scale))) : -32768;
    fs.writeFileSync(file, Buffer.from(b.buffer));
}

async function main() {
    const t0 = Date.now();
    const nw = cfg.workers || Math.max(1, os.cpus().length);
    const pool = Array.from({ length: nw }, () => new Worker(new URL("./model_worker.mjs", import.meta.url),
        { workerData: { names: meta.names, levels: meta.levels, cfg, params: PARAMS.map(p => p[0]) } }));
    const results = {};
    for (const fh of meta.fhours) {
        results[fh] = await runHour(pool, fh);
        console.log(`  f${String(fh).padStart(2, "0")} done (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    await Promise.all(pool.map(w => w.terminate()));
    // refc comes straight from the profile file
    const refc = {};
    meta.fhours.forEach(fh => {
        const buf = fs.readFileSync(path.join(wd, `f${String(fh).padStart(2, "0")}.prof.bin`));
        const all = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
        refc[fh] = all.slice(meta.names.indexOf("refc") * npts, (meta.names.indexOf("refc") + 1) * npts);
    });
    // smoothed "if storms form" fields, then calibrated probabilities (model/calib.mjs)
    meta.fhours.forEach(fh => { [...HZ, ...(HAS_FF ? ["ff"] : [])].forEach(h => { results[fh][`cond_${h}`] = gauss(results[fh][`cond_${h}`], cfg.smooth_km); }); });
    const G = makeGrid({ nlat, nlon, lat0, res });
    const condBy = {}; [...HZ, ...(HAS_FF ? ["ff"] : [])].forEach(h => { condBy[h] = meta.fhours.map(fh => results[fh][`cond_${h}`]); });
    const windows = writer === "daily" ? [meta.fhours.map((_, i) => i)] : standardWindows(meta.fhours.length, meta.fhours.map(fh => cycle.getTime() + fh * 3600e3));
    const parBy = {}; PARAMS_NEEDED.forEach(n => { parBy[n] = meta.fhours.map(fh => results[fh][n]); });
    const doys = meta.fhours.map(fh => dayOfYear(cycle.getTime() + fh * 3600e3));
    const D = derive(G, cfg, meta.fhours.map(fh => refc[fh]), condBy, windows, parBy, doys);
    const noRefc = D.noRefc;
    if (noRefc) console.warn("No REFC in these files: probabilities assume storms everywhere (conditional)");
    const prob = {}; meta.fhours.forEach((fh, k) => { prob[fh] = D.hours[k]; });
    fs.mkdirSync(outDir, { recursive: true });
    const grid = { nlat, nlon, lat0, lon0, res };
    if (writer === "hourly") {
        const hours = [];
        meta.fhours.forEach(fh => {
            const d = path.join(outDir, `f${String(fh).padStart(2, "0")}`);
            fs.mkdirSync(d, { recursive: true });
            ["any", ...HZ].forEach(h => writeU8(path.join(d, `prob_${h}.u8`), prob[fh][h]));
            HZ.forEach(h => writeU8(path.join(d, `cond_${h}.u8`), results[fh][`cond_${h}`]));
            ["any", ...HZ].forEach(h => writeU8(path.join(d, `ifst_${h}.u8`), prob[fh][`ifst_${h}`]));
            if (HAS_FF) { writeU8(path.join(d, "prob_ff.u8"), prob[fh].ff); writeU8(path.join(d, "cond_ff.u8"), results[fh].cond_ff); }
            writeU8(path.join(d, "storm.u8"), prob[fh].storm);
            writeI16(path.join(d, "refc.i16"), refc[fh], 1);
            PARAMS.forEach(([n, , , sc]) => writeI16(path.join(d, `${n}.i16`), results[fh][n], sc));
            hours.push({ fh, valid: new Date(cycle.getTime() + fh * 3600e3).toISOString() });
        });
        // 4-hour and whole-run windows for the map's "period" view
        const fh = meta.fhours;
        const pmeta = windows.map((idx, k) => {
            const d = path.join(outDir, `p${k}`), P = D.periods[k];
            fs.mkdirSync(d, { recursive: true });
            ["any", ...HZ].forEach(h => writeU8(path.join(d, `prob_${h}.u8`), P[h]));
            ["any", ...HZ].forEach(h => writeU8(path.join(d, `ifst_${h}.u8`), P["ifst_" + h]));
            if (HAS_FF) writeU8(path.join(d, "prob_ff.u8"), P.ff);           // flash flood: worst hour
            HZ.forEach(h => { if (P["cig_" + h]) writeU8(path.join(d, `cig_${h}.u8`), P["cig_" + h].map(v => v / 100)); });   // CIG levels 0-3
            return { id: `p${k}`, from: new Date(cycle.getTime() + fh[idx[0]] * 3600e3).toISOString(), to: new Date(cycle.getTime() + (fh[idx[idx.length - 1]] + 1) * 3600e3).toISOString() };
        });
        fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify({
            model: meta.analysis ? (meta.source || "analysis") : (meta.model_label || "RAP"), model_key: meta.model || "rap", refc_kind: meta.refc_kind || "model",
            analysis: !!meta.analysis, radar: meta.radar || null,
            cycle: cycle.toISOString(), generated: new Date().toISOString(), domain: cfg.domain.name, grid, hours, periods: pmeta,
            case: mode === "case", noRefc, ff: HAS_FF, ifst_periods: true, cig: !!(D.periods[0] && D.periods[0].cig_tor),
            params: PARAMS.map(([name, label, units, scale]) => ({ name, label, units, scale })),
            config: { storm: cfg.storm, calibration: cfg.calibration, smooth_km: cfg.smooth_km }
        }));
    } else {
        // Day-1 (13Z-12Z) probabilities for the scorecard
        const day = cycle.toISOString().slice(0, 10).replace(/-/g, "");
        const d = path.join(outDir, day);
        fs.mkdirSync(d, { recursive: true });
        ["any", ...HZ].forEach(h => writeU8(path.join(d, `${h}.u8`), D.periods[0][h]));
        HZ.forEach(h => { if (D.periods[0]["cig_" + h]) writeU8(path.join(d, `cig_${h}.u8`), D.periods[0]["cig_" + h].map(v => v / 100)); });
        fs.writeFileSync(path.join(d, "meta.json"), JSON.stringify({
            day, cycle: cycle.toISOString(), valid_from: new Date(cycle.getTime() + meta.fhours[0] * 3600e3).toISOString(),
            valid_to: new Date(cycle.getTime() + (meta.fhours[meta.fhours.length - 1] + 1) * 3600e3).toISOString(), grid, config: { hazards: cfg.hazards, storm: cfg.storm, calibration: cfg.calibration }
        }));
    }
    console.log(`Contour model ${mode}: ${meta.fhours.length} hours × ${npts} points in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${outDir}`);
}
main().catch(e => { console.error(e); process.exit(1); });
