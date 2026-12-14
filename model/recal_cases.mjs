// Re-derive the probability fields of saved past cases with the current calibration (model/config.json).
// Only stored inputs are used (RAP reflectivity + the checklist's "if storms form" fields), so no RAP download is needed.
//   node model/recal_cases.mjs --config model/config.json --cases _site/data/cases
// A case is skipped when it already matches the current calibration (meta.calib_stamp).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { derive, makeGrid, HZ, PARAMS_NEEDED, dayOfYear } from "./calib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const cfg = JSON.parse(fs.readFileSync(arg("config", "model/config.json"), "utf8"));
const root = arg("cases", "_site/data/cases");
const CODE_VERSION = "2026-12-13-ifst15";             // bump when the derived products change (re-derives every saved case)
const stamp = crypto.createHash("sha1").update(JSON.stringify({ s: cfg.storm, c: cfg.calibration, v: CODE_VERSION })).digest("hex").slice(0, 12);

function readArr(dir, name, type) {
    const f = path.join(dir, name);
    let buf = fs.existsSync(f) ? fs.readFileSync(f) : fs.existsSync(f + ".gz") ? zlib.gunzipSync(fs.readFileSync(f + ".gz")) : null;
    if (!buf) return null;
    if (type === "u8") { const a = new Float32Array(buf.length); for (let i = 0; i < buf.length; i++) a[i] = buf[i] === 255 ? NaN : buf[i] / 100; return a; }
    const v = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), a = new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) a[i] = v[i] === -32768 ? NaN : v[i];
    return a;
}
function writeU8(dir, name, arr, gz) {
    const b = Buffer.alloc(arr.length);
    for (let p = 0; p < arr.length; p++) b[p] = isFinite(arr[p]) ? Math.max(0, Math.min(254, Math.round(arr[p] * 100))) : 255;
    const f = path.join(dir, name);
    if (gz) { fs.writeFileSync(f + ".gz", zlib.gzipSync(b, { level: 9 })); if (fs.existsSync(f)) fs.unlinkSync(f); }
    else fs.writeFileSync(f, b);
}

if (!fs.existsSync(root)) { console.log("no saved cases"); process.exit(0); }
let done = 0;
for (const id of fs.readdirSync(root).sort()) {
    const dir = path.join(root, id), mf = path.join(dir, "meta.json");
    if (!fs.existsSync(mf)) continue;
    const meta = JSON.parse(fs.readFileSync(mf, "utf8"));
    if (meta.calib_stamp === stamp) continue;
    const G = makeGrid(meta.grid), hrs = meta.hours.map(h => `f${String(h.fh).padStart(2, "0")}`);
    const refc = hrs.map(h => readArr(path.join(dir, h), "refc.i16", "i16"));
    const cond = {};
    for (const hz of [...HZ, "ff"]) {
        const a = hrs.map(h => readArr(path.join(dir, h), `cond_${hz}.u8`, "u8"));
        if (a.every(Boolean)) cond[hz] = a;
    }
    if (!HZ.every(hz => cond[hz]) || refc.some(r => !r)) { console.warn(`${id}: missing inputs, skipped`); continue; }
    const vt = meta.hours.map(h => Date.parse(h.valid));
    const windows = meta.periods.map(p => vt.map((t, i) => (t >= Date.parse(p.from) && t < Date.parse(p.to)) ? i : -1).filter(i => i >= 0));
    const scale = Object.fromEntries((meta.params || []).map(p => [p.name, p.scale]));
    const params = {};
    for (const n of PARAMS_NEEDED) {
        const a = hrs.map(h => readArr(path.join(dir, h), `${n}.i16`, "i16"));
        if (a.every(Boolean)) params[n] = a.map(x => x.map(v => v / (scale[n] || 1)));
    }
    const D = derive(G, cfg, refc, cond, windows, params, meta.hours.map(h => dayOfYear(Date.parse(h.valid))));
    hrs.forEach((h, k) => {
        const d = path.join(dir, h), o = D.hours[k];
        writeU8(d, "storm.u8", o.storm, meta.gz);
        ["any", ...HZ].forEach(hz => writeU8(d, `prob_${hz}.u8`, o[hz], meta.gz));
        ["any", ...HZ].forEach(hz => writeU8(d, `ifst_${hz}.u8`, o["ifst_" + hz], meta.gz));
        if (o.ff) writeU8(d, "prob_ff.u8", o.ff, meta.gz);
    });
    meta.periods.forEach((p, k) => {
        const d = path.join(dir, p.id), o = D.periods[k];
        fs.mkdirSync(d, { recursive: true });
        ["any", ...HZ].forEach(hz => writeU8(d, `prob_${hz}.u8`, o[hz], meta.gz));
        ["any", ...HZ].forEach(hz => writeU8(d, `ifst_${hz}.u8`, o["ifst_" + hz], meta.gz));
        if (o.ff) writeU8(d, "prob_ff.u8", o.ff, meta.gz);
        HZ.forEach(hz => { if (o["cig_" + hz]) writeU8(d, `cig_${hz}.u8`, o["cig_" + hz].map(v => v / 100), meta.gz); });   // stored as 0-3
    });
    meta.cig = !!(D.periods[0] && D.periods[0].cig_tor); meta.ifst_periods = true;
    if (!meta.analysis) meta.model = "RAP";                // older runs stored the download URL here
    meta.config = { ...(meta.config || {}), storm: cfg.storm, calibration: cfg.calibration };
    delete meta.config.aggregate;
    meta.calib_stamp = stamp; meta.noRefc = D.noRefc;
    fs.writeFileSync(mf, JSON.stringify(meta));
    done++;
    console.log(`${id}: re-derived with calibration ${stamp}`);
}
console.log(`recalibrated ${done} case(s)`);
