// Worker: runs the dashboard's sounding analysis (SND) and the office mesoanalysis
// checklist (MESOCHK) at every grid point in its slice.
import { parentPort, workerData } from "node:worker_threads";
import { createRequire } from "node:module";
import fs from "node:fs";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const SND = require("./lib/snd_core.js");
const ctx = vm.createContext({ SND, console });
vm.runInContext(fs.readFileSync(new URL("./lib/checklist.js", import.meta.url), "utf8") + "\n;globalThis.MESOCHK = MESOCHK;", ctx);
const MESOCHK = ctx.MESOCHK;
MESOCHK.setInputs({});                                          // grid runs use the automatic answers

const { names, levels, cfg, params } = workerData;
const ix = Object.fromEntries(names.map((n, i) => [n, i]));
const KT = SND.KT;
const isNum = (x) => typeof x === "number" && isFinite(x);
const toWind = (u, v) => ({ wd: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360, ws: Math.hypot(u, v) / KT });

function curve(pts, x) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
    return pts[pts.length - 1][1];
}
function hazardScore(sec, hz) {
    if (hz.combine === "mean") {                                  // weighted mean over groups (flash flood: efficiency AND slow motion)
        let sw = 0, sum = 0;
        hz.groups.forEach(([gname, w]) => {
            const g = sec.groups.find(([n]) => n === gname);
            const rows = g ? g[1].filter(r => r && !r.manual && r.level >= 0 && !hz.exclude.includes(r.key)) : [];
            if (!rows.length) return;
            sum += w * rows.reduce((s, r) => s + (r.level >= 3 ? 1 : r.level === 2 ? 0.85 : r.level === 1 ? 0.4 : 0), 0) / rows.length; sw += w;
        });
        return sw ? sum / sw : 0;
    }
    let best = 0;
    hz.groups.forEach(([gname, w]) => {
        const g = sec.groups.find(([n]) => n === gname);
        if (!g) return;
        const rows = g[1].filter(r => !r.manual && r.level >= 0 && !hz.exclude.includes(r.key));
        if (!rows.length) return;
        // fraction of the group's checklist items that are favorable (top category counts full, "favorable" 0.85, marginal 0.4)
        const pts = rows.reduce((s, r) => s + (r.level >= 3 ? 1 : r.level === 2 ? 0.85 : r.level === 1 ? 0.4 : 0), 0);
        best = Math.max(best, w * pts / rows.length);
    });
    return best;
}

parentPort.on("message", ({ buf, npts, start, end, month, lat0, lon0, res, nlon }) => {
    const F = new Float32Array(buf);
    const get = (name, p) => F[ix[name] * npts + p];
    const out = Object.fromEntries(params.map(k => [k, new Float32Array(end - start).fill(NaN)]));
    ["score_tor", "score_hail", "score_wind", "cond_tor", "cond_hail", "cond_wind", "ov_tor", "ov_hail", "ov_wind", "score_ff", "cond_ff"].forEach(k => out[k] = new Float32Array(end - start).fill(0));
    for (let p = start; p < end; p++) {
        const k = p - start;
        try {
            const psfc = get("psfc", p), zsfc = get("zsfc", p);
            if (!isNum(psfc) || !isNum(zsfc)) continue;
            const lv = [{ p: psfc, z: zsfc, t: get("t2", p), td: get("td2", p), ...toWind(get("u10", p), get("v10", p)) }];
            for (const L of levels) {
                const z = get(`z${L}`, p), t = get(`t${L}`, p);
                if (L >= psfc - 2 || !isNum(z) || !isNum(t) || z <= zsfc + 5) continue;
                lv.push({ p: L, z, t, td: get(`td${L}`, p), ...toWind(get(`u${L}`, p), get(`v${L}`, p)) });
            }
            const prof = SND.makeProfile(lv);
            const A = SND.analyze(prof, { fast: true });
            const lat = lat0 + Math.floor(p / nlon) * res, lon = lon0 + (p % nlon) * res;
            const { v, S, ov } = MESOCHK.build({ lat, lon, label: "", when: "" }, A, { month, season: "warm" });   // the probability model was fitted on the spreadsheet (warm-season) thresholds
            params.forEach(name => { const x = v[name]; if (isNum(x)) out[name][k] = x; });
            const sec = (id) => S.find(s => s.id === id);
            [["tor", "tor"], ["hail", "hail"], ["wind", "wind"]].forEach(([h, id]) => {
                const hz = cfg.hazards[h];
                const sc = hazardScore(sec(id), hz);
                let pc = curve(hz.curve, sc);
                if (ov[h] && ov[h][1] >= 3) pc = Math.max(pc, hz.floor);
                const ramp = (v.mucape - cfg.storm.min_mucape) / ((cfg.storm.cape_full || cfg.storm.min_mucape + 1) - cfg.storm.min_mucape);
                pc *= isNum(ramp) ? Math.max(0, Math.min(1, ramp)) : 0;          // weak instability → little or no severe
                out[`score_${h}`][k] = sc; out[`cond_${h}`][k] = pc; out[`ov_${h}`][k] = ov[h] ? Math.max(0, ov[h][1]) : 0;
            });
            if (cfg.hazards.ff && sec("ff")) { const sc = hazardScore(sec("ff"), cfg.hazards.ff); out.score_ff[k] = sc; out.cond_ff[k] = curve(cfg.hazards.ff.curve, sc); }
        } catch (e) { /* leave missing */ }
    }
    parentPort.postMessage({ start, end, out }, Object.values(out).map(a => a.buffer));
});
