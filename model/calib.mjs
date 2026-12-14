// Turns RAP fields at every grid point and hour into calibrated severe-weather probabilities.
// Used by run_model.mjs (new runs) and recal_cases.mjs (re-deriving saved past cases when the calibration changes).
//
//   storm coverage  cov = share of points within storm.radius_km with REFC >= storm.refc_dbz (±window_h), / frac_full, capped at 1
//   "ingredients" calibration (config.calibration.type === "ingredients", fitted by model/fit_calibration.py):
//      hourly signal  p_raw = logistic(b + Σ coef_i · (x_i − mu_i)/sd_i), x = coverage, the office checklist's conditional
//                     probability and the hazard's ingredients (STP, SRH, shear, LCL, CAPE, lapse rates, SHIP, DCP, ...)
//      hourly prob    = pmax × (1 − exp(−p_raw/scale))  ("hour" curve: report within 40 km / 25 mi within ±30 min)
//      period prob    = same curve form on the window's highest p_raw ("p4" ≤ 6 h, "day" otherwise)
//      "if storms form" = the same probabilities with coverage fixed at storm.ifst_cov (default 0.15: the median
//                     coverage where the RAP had any storms within 100 km on the calibration days, i.e. scattered storms),
//                     so it reads the environment as a whole instead of assuming storms everywhere
//   older "saturating" calibration: q = cov × checklist conditional probability, then the same curves on q.
export const HZ = ["tor", "hail", "wind"];

export function makeGrid(grid) {
    const { nlat, nlon, res } = grid, lat0 = grid.lat0;
    const kmY = 111.2 * res, kmX = 111.2 * res * Math.cos(((lat0 + (nlat - 1) * res / 2) * Math.PI) / 180);
    return { nlat, nlon, npts: nlat * nlon, kmX, kmY };
}

export function boxMean(G, src, rx, ry) {             // neighborhood mean with a summed-area table
    const { nlat, nlon } = G, S = new Float64Array((nlat + 1) * (nlon + 1));
    for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++)
        S[(i + 1) * (nlon + 1) + j + 1] = src[i * nlon + j] + S[i * (nlon + 1) + j + 1] + S[(i + 1) * (nlon + 1) + j] - S[i * (nlon + 1) + j];
    const out = new Float32Array(G.npts);
    for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++) {
        const i0 = Math.max(0, i - ry), i1 = Math.min(nlat - 1, i + ry), j0 = Math.max(0, j - rx), j1 = Math.min(nlon - 1, j + rx);
        const s = S[(i1 + 1) * (nlon + 1) + j1 + 1] - S[i0 * (nlon + 1) + j1 + 1] - S[(i1 + 1) * (nlon + 1) + j0] + S[i0 * (nlon + 1) + j0];
        out[i * nlon + j] = s / ((i1 - i0 + 1) * (j1 - j0 + 1));
    }
    return out;
}

// refcList: reflectivity arrays in hour order; returns coverage for each hour
export function coverage(G, refcList, st) {
    const rx = Math.max(1, Math.round(st.radius_km / G.kmX)), ry = Math.max(1, Math.round(st.radius_km / G.kmY)), w = st.window_h ?? 1;
    const noRefc = refcList.every(r => !r || !r.some(v => isFinite(v)));
    return refcList.map((_, h) => {
        if (noRefc) return new Float32Array(G.npts).fill(1);
        const hit = new Float32Array(G.npts);
        for (let d = -w; d <= w; d++) {
            const r = refcList[h + d]; if (!r) continue;
            for (let p = 0; p < G.npts; p++) if (r[p] >= st.refc_dbz) hit[p] = 1;
        }
        return boxMean(G, hit, rx, ry).map(f => Math.min(1, f / st.frac_full));
    });
}

export const sat = (c, q) => c ? c.pmax * (1 - Math.exp(-Math.max(0, q) / c.scale)) : q;

// Ingredient features: the same definitions as FEATURES/feature() in model/fit_calibration.py
const L1 = (x) => Math.log1p(Math.max(0, x));
const FEAT = {
    lcov: (p, c, k) => Math.log(c + 0.02), cov: (p, c) => c, cond: (p, c, k) => k,
    l_stpe: (p) => L1(p.stpe), l_scp: (p) => L1(p.scp), esrh100: (p) => p.esrh / 100, srh1_100: (p) => p.srh1 / 100, ebwd10: (p) => p.ebwd / 10,
    lcl_km: (p) => p.mllcl / 1000, l_mlcape500: (p) => L1(p.mlcape / 500), sherbe: (p) => Math.max(0, p.lr03) / 5.2 * (p.ebwd * 0.5144) / 27,
    mlcin100: (p) => Math.min(0, Math.max(-300, p.mlcin)) / 100, l_ship: (p) => L1(p.ship), l_lhp: (p) => L1(p.lhp), l_mucape500: (p) => L1(p.mucape / 500),
    lr75: (p) => p.lr75, fzl_kft: (p) => p.fzl / 1000, l_dcp: (p) => L1(p.dcp), l_dcape500: (p) => L1(p.dcape / 500), shr6_10: (p) => p.shr6 / 10,
    lr03: (p) => p.lr03, pw: (p) => p.pw, l_mbcp: (p) => Math.log1p(Math.abs(p.mbcp)),
    // time of year (day of year incl. hour fraction): cos peaks Jan 1, sin peaks Apr 1
    doy_cos: (p, c, k, d) => Math.cos(2 * Math.PI * d / 365.25), doy_sin: (p, c, k, d) => Math.sin(2 * Math.PI * d / 365.25),
    doy_cos_lcov: (p, c, k, d) => Math.cos(2 * Math.PI * d / 365.25) * Math.log(c + 0.02)
};
export const dayOfYear = (ms) => { const t = new Date(ms), y0 = Date.UTC(t.getUTCFullYear(), 0, 1); return Math.floor((ms - y0) / 86400e3) + 1 + t.getUTCHours() / 24; };
export const PARAMS_NEEDED = ["mlcape", "mucape", "mlcin", "mllcl", "dcape", "lr03", "lr75", "pw", "shr1", "shr6", "ebwd", "srh1", "esrh", "stpe", "scp", "ship", "dcp", "mbcp", "lhp", "fzl"];

function rawProb(m, params, h, i, cov, cond, doy) {      // logistic hourly signal at one point
    const p = {};
    for (const n of PARAMS_NEEDED) { const a = params[n] && params[n][h]; const v = a ? a[i] : NaN; p[n] = isFinite(v) ? v : 0; }
    let z = m.b;
    for (let k = 0; k < m.features.length; k++) z += m.coef[k] * (FEAT[m.features[k]](p, cov, cond, doy) - m.mu[k]) / m.sd[k];
    return 1 / (1 + Math.exp(-z));
}

// cond: { tor: [Float32Array per hour], hail: [...], wind: [...], ff?: [...] } (smoothed checklist conditional probability, 0-1, NaN allowed)
// params: { name: [Float32Array per hour] } (physical units), needed by the "ingredients" calibration
// windows: arrays of hour indexes (each becomes one period product)
export function derive(G, cfg, refcList, cond, windows, params = {}, doys = []) {
    const cal = cfg.calibration || {}, n = refcList.length, ingr = cal.type === "ingredients";
    const cov = coverage(G, refcList, cfg.storm), cIf = cfg.storm.ifst_cov ?? 0.15;
    const q = {}, ifst = {};                           // q[hz][h]: raw hourly signal; ifst: same with coverage fixed at cIf
    HZ.forEach(hz => {
        q[hz] = []; ifst[hz] = [];
        for (let h = 0; h < n; h++) {
            const a = new Float32Array(G.npts), b = new Float32Array(G.npts), c = cond[hz][h];
            for (let i = 0; i < G.npts; i++) {
                const k = isFinite(c[i]) ? c[i] : 0;
                if (ingr) { a[i] = rawProb(cal[hz], params, h, i, cov[h][i], k, doys[h]); b[i] = rawProb(cal[hz], params, h, i, cIf, k, doys[h]); }
                else { a[i] = cov[h][i] * k; b[i] = cIf * k; }
            }
            q[hz].push(a); ifst[hz].push(b);
        }
    });
    const comb = (src) => Array.from({ length: n }, (_, h) => { const a = new Float32Array(G.npts); for (let i = 0; i < G.npts; i++) a[i] = 1 - (1 - src.tor[h][i]) * (1 - src.hail[h][i]) * (1 - src.wind[h][i]); return a; });
    q.any = comb(q); ifst.any = comb(ifst);
    const curveOf = (hz, kind) => ingr ? (cal[hz] || {})[kind] : (cal[kind] || {})[hz];
    const hours = Array.from({ length: n }, (_, h) => {
        const o = { storm: cov[h] };
        [...HZ, "any"].forEach(hz => { const c = curveOf(hz, "hour"); o[hz] = q[hz][h].map(v => sat(c, v)); });
        [...HZ, "any"].forEach(hz => { const c = curveOf(hz, "hour"); o["ifst_" + hz] = ifst[hz][h].map(v => sat(c, v)); });
        if (cond.ff) { const c = cond.ff[h], a = new Float32Array(G.npts); for (let i = 0; i < G.npts; i++) a[i] = cov[h][i] * (isFinite(c[i]) ? c[i] : 0); o.ff = a; }
        return o;
    });
    const P = (n, h, i) => { const a = params[n] && params[n][h]; const v = a ? a[i] : NaN; return isFinite(v) ? v : 0; };
    const periods = windows.map(idx => {
        const kind = idx.length <= 6 ? "p4" : "day", o = {};
        [...HZ, "any"].forEach(hz => {
            const m = new Float32Array(G.npts); idx.forEach(h => { const a = q[hz][h]; for (let i = 0; i < G.npts; i++) if (a[i] > m[i]) m[i] = a[i]; });
            const c = curveOf(hz, kind); o[hz] = m.map(v => sat(c, v));
            const mi = new Float32Array(G.npts); idx.forEach(h => { const a = ifst[hz][h]; for (let i = 0; i < G.npts; i++) if (a[i] > mi[i]) mi[i] = a[i]; });
            o["ifst_" + hz] = mi.map(v => sat(c, v));
        });
        if (cond.ff) { const m = new Float32Array(G.npts); idx.forEach(h => { const a = hours[h].ff; for (let i = 0; i < G.npts; i++) if (a[i] > m[i]) m[i] = a[i]; }); o.ff = m; }
        if (params.stpe) HZ.forEach(hz => { o["cig_" + hz] = cig(G, hz, o[hz], idx, cov, P); });
        return o;
    });
    return { hours, periods, noRefc: refcList.every(r => !r || !r.some(v => isFinite(v))) };
}

// Conditional intensity groups (SPC-style CIG1-3) for a period: the strongest environment in hours with storms nearby,
// capped by the period probability (SPC draws higher levels only inside higher probabilities), then smoothed into areas.
//   tornado (reasonable max EF2/EF3/EF4): effective STP ≥ 2 / 3 / 5 (≈ median eff. STP for EF2, EF3, EF4+ tornadoes, Thompson et al. 2012),
//        or one level lower STP with 0-1 km SRH ≥ 250 / 300 m2/s2
//   wind (65+ kt / bow-derecho / high-end derecho): DCP ≥ 2, or eff. shear ≥ 50 kt with 0-3 km LR ≥ 6.5, or MBCP ≥ 8 /
//        DCP ≥ 4 with eff. shear ≥ 35 kt / DCP ≥ 8 with 0-6 km shear ≥ 50 kt  (provisional)
//   hail (2-3.5 in / > 3.5 in): SHIP ≥ 1 / SHIP ≥ 2.5 with LHP ≥ 8
export const CIG_RULES = {
    // strong 0-1 km SRH lifts a level when STP is modest (common with cool-season violent tornadoes, e.g. Mayfield: RAP STP 2-3, SRH1 ~300)
    tor: { env: (P, h, i) => { const s = P("stpe", h, i), r = P("srh1", h, i);
        return s >= 5 || (s >= 3 && r >= 300) ? 3 : s >= 3 || (s >= 2 && r >= 250) ? 2 : s >= 2 || (s >= 1.5 && r >= 250) ? 1 : 0; },
        cap: (p) => p >= 0.15 ? 3 : p >= 0.10 ? 2 : p >= 0.05 ? 1 : 0 },
    wind: { env: (P, h, i) => { const d = P("dcp", h, i), eb = P("ebwd", h, i), s6 = P("shr6", h, i);
        return d >= 8 && s6 >= 50 ? 3 : d >= 4 && eb >= 35 ? 2 : d >= 2 || (eb >= 50 && P("lr03", h, i) >= 6.5) || Math.abs(P("mbcp", h, i)) >= 8 ? 1 : 0; },
        cap: (p) => p >= 0.45 ? 3 : p >= 0.30 ? 2 : p >= 0.15 ? 1 : 0 },
    hail: { env: (P, h, i) => { const sh = P("ship", h, i); return sh >= 2.5 && P("lhp", h, i) >= 8 ? 2 : sh >= 1 ? 1 : 0; }, cap: (p) => p >= 0.15 ? 2 : p >= 0.05 ? 1 : 0 }
};
function cig(G, hz, prob, idx, cov, P) {
    const rule = CIG_RULES[hz], lev = new Float32Array(G.npts);
    for (let i = 0; i < G.npts; i++) {
        const cap = rule.cap(prob[i]); if (!cap) continue;
        let e1 = 0, e2 = 0;                                  // second-highest hour: needs the environment in ≥ 2 stormy hours
        idx.forEach(h => { if (cov[h][i] >= 0.2) { const e = rule.env(P, h, i); if (e > e1) { e2 = e1; e1 = e; } else if (e > e2) e2 = e; } });
        lev[i] = Math.min(cap, idx.length > 1 ? e2 : e1);
    }
    const out = new Float32Array(G.npts);                    // smooth each level into areas (≈40 km neighborhood, majority)
    for (let k = 1; k <= 3; k++) {
        const ind = new Float32Array(G.npts); let any = false;
        for (let i = 0; i < G.npts; i++) if (lev[i] >= k) { ind[i] = 1; any = true; }
        if (!any) break;
        const m = boxMean(G, ind, 3, 3);
        for (let i = 0; i < G.npts; i++) if (m[i] >= 0.5 && prob[i] > 0) out[i] = k;
    }
    return out;
}

// The hour windows used for period products: 4-hour blocks, then the whole run
export function standardWindows(n, validMs = null) {
    const w = [];
    for (let s = 0; s + 3 < n; s += 4) w.push([s, s + 1, s + 2, s + 3]);
    if (validMs && n > 24) {                            // long runs (Euro, REFS): each 12Z-12Z convective day with ≥ 6 hours
        const day = {};
        validMs.forEach((t, i) => { const d = new Date(t - 12 * 3600e3).toISOString().slice(0, 10); (day[d] = day[d] || []).push(i); });
        Object.values(day).forEach(ix => { if (ix.length >= 6) w.push(ix); });
    }
    w.push(Array.from({ length: n }, (_, i) => i));
    return w;
}
