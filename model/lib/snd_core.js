// =====================================================================
// SND — sounding analysis core (thermodynamics + kinematics)
// Shared by the sounding viewer, the point checklist and the contour model.
// Conventions: p hPa, z m MSL, T/Td °C, winds stored internally in m/s.
// Methods follow SHARPpy/SPC definitions (virtual-temperature buoyancy,
// Bunkers ID method, Thompson et al. 2007 effective inflow layer).
// =====================================================================
const SND = (() => {
    "use strict";
    const Rd = 287.04, Cp = 1005.7, Lv = 2.501e6, EPS = 0.622, G = 9.80665, KAPPA = Rd / Cp, ZK = 273.15;
    const KT = 0.514444;                                   // m/s per knot
    const isNum = (x) => typeof x === "number" && isFinite(x);

    // ---------- basic thermodynamics ----------
    const satVap = (tc) => 6.112 * Math.exp(17.67 * tc / (tc + 243.5));         // hPa (Bolton)
    const mixRatio = (e, p) => EPS * e / (p - e);                               // kg/kg
    const satMix = (tc, p) => mixRatio(satVap(tc), p);
    const virtK = (tk, w) => tk * (1 + w / EPS) / (1 + w);
    const theta = (tc, p) => (tc + ZK) * Math.pow(1000 / p, KAPPA);             // K
    const tdFromW = (w, p) => { const e = w * p / (EPS + w); const l = Math.log(e / 6.112); return 243.5 * l / (17.67 - l); };
    function lclTemp(tc, tdc) {                                                  // K (Bolton eq. 15)
        const t = tc + ZK, td = tdc + ZK;
        return 1 / (1 / (td - 56) + Math.log(t / td) / 800) + 56;
    }
    function thetaE(tc, tdc, p) {                                                // K (Bolton eq. 43)
        const t = tc + ZK, w = satMix(tdc, p), tl = lclTemp(tc, tdc);
        const thl = t * Math.pow(1000 / (p - satVap(tdc)), KAPPA) * Math.pow(t / tl, 0.28 * w);
        return thl * Math.exp((3036 / tl - 1.78) * w * (1 + 0.448 * w));
    }
    // pseudo-adiabatic lapse dT/dlnp
    function moistSlope(tk, p) {
        const rs = satMix(tk - ZK, p);
        return (Rd * tk + Lv * rs) / (Cp + Lv * Lv * rs * EPS / (Rd * tk * tk));
    }
    // integrate a saturated parcel from (tk, p0) to p1 (RK4, ≤5 hPa steps)
    function moistLift(tk, p0, p1) {
        if (p0 === p1) return tk;
        const n = Math.max(1, Math.ceil(Math.abs(p1 - p0) / 5));
        const h = (Math.log(p1) - Math.log(p0)) / n;
        let lp = Math.log(p0), t = tk;
        for (let i = 0; i < n; i++) {
            const k1 = moistSlope(t, Math.exp(lp));
            const k2 = moistSlope(t + h * k1 / 2, Math.exp(lp + h / 2));
            const k3 = moistSlope(t + h * k2 / 2, Math.exp(lp + h / 2));
            const k4 = moistSlope(t + h * k3, Math.exp(lp + h));
            t += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
            lp += h;
        }
        return t;
    }
    function wetBulb(tc, tdc, p) {
        const tl = lclTemp(tc, tdc), pl = p * Math.pow(tl / (tc + ZK), 1 / KAPPA);
        return moistLift(tl, pl, p) - ZK;
    }

    // ---------- profile construction ----------
    // levels: [{p, z, t, td, wd, ws}]  (ws in knots, any field may be null)
    function makeProfile(levels, meta = {}) {
        let L = levels.filter(l => isNum(l.p) && l.p > 0).map(l => ({ ...l }))
            .sort((a, b) => b.p - a.p);
        // drop duplicate pressures, keep first (surface usually listed first)
        L = L.filter((l, i) => i === 0 || l.p < L[i - 1].p - 0.01);
        // RAOBs list mandatory levels below ground with no temperature — the surface is the
        // highest-pressure level that has a temperature
        const firstT = L.findIndex(l => isNum(l.t));
        if (firstT > 0) L = L.slice(firstT);
        if (L.length < 3) throw new Error("Not enough levels in the profile");
        // fill missing heights hypsometrically
        for (let i = 1; i < L.length; i++) {
            if (!isNum(L[i].z) && isNum(L[i - 1].z) && isNum(L[i].t) && isNum(L[i - 1].t)) {
                const tv = ((L[i].t + L[i - 1].t) / 2) + ZK;
                L[i].z = L[i - 1].z + Rd * tv / G * Math.log(L[i - 1].p / L[i].p);
            }
        }
        const z0 = L[0].z;
        if (!isNum(z0)) throw new Error("Surface height missing");
        const prof = {
            meta,
            p: L.map(l => l.p), z: L.map(l => l.z), h: L.map(l => l.z - z0),
            t: L.map(l => isNum(l.t) ? l.t : null), td: L.map(l => isNum(l.td) ? Math.min(l.td, isNum(l.t) ? l.t : l.td) : null),
            u: [], v: [], psfc: L[0].p, zsfc: z0
        };
        L.forEach(l => {
            if (isNum(l.wd) && isNum(l.ws)) {
                const r = l.wd * Math.PI / 180, s = l.ws * KT;
                prof.u.push(-s * Math.sin(r)); prof.v.push(-s * Math.cos(r));
            } else { prof.u.push(null); prof.v.push(null); }
        });
        prof.omeg = L.map(l => isNum(l.omeg) ? l.omeg : null);
        prof.hasThermo = prof.t.filter(isNum).length >= 3 && prof.td.filter(isNum).length >= 3;
        prof.hasWind = prof.u.filter(isNum).length >= 2;
        return prof;
    }

    // linear interpolation of field f onto x (xs ascending or descending), skipping nulls
    function interp(xs, f, x) {
        let lo = -1, hi = -1;
        const asc = xs[xs.length - 1] > xs[0];
        for (let i = 0; i < xs.length; i++) {
            if (!isNum(f[i])) continue;
            if (asc ? xs[i] <= x : xs[i] >= x) lo = i;
            else { hi = i; break; }
        }
        if (lo < 0 || hi < 0) {
            if (lo >= 0 && Math.abs(xs[lo] - x) < 1e-6) return f[lo];
            if (hi >= 0 && Math.abs(xs[hi] - x) < 1e-6) return f[hi];
            return null;
        }
        const w = (x - xs[lo]) / (xs[hi] - xs[lo]);
        return f[lo] + w * (f[hi] - f[lo]);
    }
    const lnp = (prof) => prof._lnp || (prof._lnp = prof.p.map(Math.log));
    const atP = (prof, field, p) => interp(lnp(prof), prof[field], Math.log(p));
    const atH = (prof, field, h) => interp(prof.h, prof[field], h);
    const hAtP = (prof, p) => interp(lnp(prof), prof.h, Math.log(p));
    const pAtH = (prof, h) => { const l = interp(prof.h, lnp(prof), h); return l === null ? null : Math.exp(l); };
    const topH = (prof, field) => { let t = null; prof.h.forEach((h, i) => { if (isNum(prof[field][i])) t = h; }); return t; };

    // uniform 5-hPa working grid for parcel work (env T, Td, Tv, h)
    function grid(prof) {
        if (prof._grid) return prof._grid;
        const ps = [prof.psfc];
        let p = Math.floor(prof.psfc / 5) * 5;
        if (p >= prof.psfc - 0.5) p -= 5;
        const ptop = Math.max(100, prof.p[prof.p.length - 1]);
        for (; p >= ptop; p -= 5) ps.push(p);
        const g = { p: [], t: [], td: [], tv: [], h: [] };
        ps.forEach(pp => {
            const t = atP(prof, "t", pp), h = hAtP(prof, pp);
            let td = atP(prof, "td", pp);
            if (t === null || h === null) return;
            if (td === null) { if (pp > prof.psfc - 300) return; td = t - 35; }   // missing upper-air moisture → very dry
            g.p.push(pp); g.t.push(t); g.td.push(Math.min(td, t)); g.h.push(h);
            g.tv.push(virtK(t + ZK, satMix(Math.min(td, t), pp)));
        });
        return (prof._grid = g);
    }

    // ---------- parcels ----------
    // Lift a parcel from (p0, t0, td0). Returns parcel virtual temps on the grid
    // levels at/above p0 plus CAPE/CIN/LCL/LFC/EL.
    function liftParcel(prof, p0, t0, td0, opts = {}) {
        const g = grid(prof);
        const tl = lclTemp(t0, td0), w0 = satMix(td0, p0);
        const plcl = p0 * Math.pow(tl / (t0 + ZK), 1 / KAPPA);
        const pts = [];                                    // {p, h, tvp, tve, tp}
        let tMoist = null, pMoist = null;
        for (let i = 0; i < g.p.length; i++) {
            const pp = g.p[i];
            if (pp > p0 + 1e-6) continue;
            let tp, tvp;
            if (pp >= plcl) { tp = (t0 + ZK) * Math.pow(pp / p0, KAPPA); tvp = virtK(tp, w0); }
            else {
                if (tMoist === null) { tMoist = tl; pMoist = plcl; }
                tp = moistLift(tMoist, pMoist, pp); tMoist = tp; pMoist = pp;
                tvp = virtK(tp, satMix(tp - ZK, pp));
            }
            pts.push({ p: pp, h: g.h[i], tp, tvp, tve: g.tv[i] });
        }
        if (pts.length < 2) return null;
        // make sure the first point is the parcel origin with environment at p0
        const B = pts.map(q => q.tvp - q.tve);
        const res = { p0, t0, td0, plcl, w0, pts, hlcl: hAtP(prof, plcl) };
        // EL: highest +→− crossing; LFC: first level ≥ LCL with B > 0 (and below EL)
        const cross = (i) => {                                                 // lnp of zero crossing between i-1 and i
            const a = B[i - 1], b = B[i];
            const f = a === b ? 0 : a / (a - b);
            return Math.exp(Math.log(pts[i - 1].p) + f * (Math.log(pts[i].p) - Math.log(pts[i - 1].p)));
        };
        let cape = 0, cin = 0, lfcP = null, elP = null;
        // LFC: first level at/above the LCL where the parcel is buoyant
        let lfcIdx = -1;
        for (let i = 0; i < B.length; i++) if (pts[i].p <= plcl + 1e-6 && B[i] > 0) { lfcIdx = i; break; }
        if (lfcIdx >= 0) {
            lfcP = (lfcIdx > 0 && B[lfcIdx - 1] <= 0 && pts[lfcIdx - 1].p <= plcl) ? cross(lfcIdx) : Math.min(pts[lfcIdx].p, plcl);
            // EL: highest +→− crossing above the LFC (top of data if still buoyant)
            let elIdx = -1;
            for (let i = B.length - 1; i > lfcIdx; i--) if (B[i - 1] > 0 && B[i] <= 0) { elIdx = i; break; }
            elP = elIdx > 0 ? cross(elIdx) : pts[B.length - 1].p;
            if (elIdx < 0) res.elAtTop = true;
        }
        // integrate in lnp with sub-segment clipping at the LFC and EL
        const seg = (pa, pb, ba, bb) => Rd * 0.5 * (ba + bb) * Math.log(pa / pb);
        const bAt = (p) => interp(pts.map(q => Math.log(q.p)), B, Math.log(p));
        let cape3 = 0;
        const h3p = pAtH(prof, 3000);
        if (lfcP !== null && elP !== null) {
            for (let i = 1; i < pts.length; i++) {
                let pa = pts[i - 1].p, pb = pts[i].p, ba = B[i - 1], bb = B[i];
                // CIN: below the LFC, negative parts only
                if (pa > lfcP) {
                    const pbc = Math.max(pb, lfcP), bbc = pbc === pb ? bb : bAt(pbc);
                    cin += seg(pa, pbc, Math.min(ba, 0), Math.min(bbc, 0));
                }
                // CAPE: between LFC and EL
                if (pb < lfcP && pa > elP) {
                    const pac = Math.min(pa, lfcP), pbc = Math.max(pb, elP);
                    const bac = pac === pa ? ba : bAt(pac), bbc = pbc === pb ? bb : bAt(pbc);
                    const e = seg(pac, pbc, bac, bbc);
                    cape += e;
                    if (h3p && pac > h3p) {
                        const pb3 = Math.max(pbc, h3p), bb3 = pb3 === pbc ? bbc : bAt(pb3);
                        cape3 += seg(pac, pb3, Math.max(bac, 0), Math.max(bb3, 0));
                    }
                }
            }
        } else {
            for (let i = 1; i < pts.length; i++) cin += seg(pts[i - 1].p, pts[i].p, Math.min(B[i - 1], 0), Math.min(B[i], 0));
            cin = Math.max(cin, -9999);
        }
        res.cape = Math.max(0, cape); res.cin = Math.min(0, cin); res.cape3 = Math.max(0, cape3);
        res.plfc = lfcP; res.pel = elP;
        res.hlfc = lfcP ? hAtP(prof, lfcP) : null; res.hel = elP ? hAtP(prof, elP) : null;
        res.tel = elP ? atP(prof, "t", elP) : null;
        {   // LI: environment minus parcel virtual temperature at 500 mb
            const lp = pts.map(q => Math.log(q.p));
            const tvp5 = interp(lp, pts.map(q => q.tvp), Math.log(500)), tve5 = interp(lp, pts.map(q => q.tve), Math.log(500));
            res.li = tvp5 !== null && tve5 !== null ? tve5 - tvp5 : null;
        }
        // buoyancy-weighted max/min for display
        res.B = B;
        return res;
    }

    function sbParcel(prof) {
        const g = grid(prof);
        return liftParcel(prof, g.p[0], g.t[0], g.td[0]);
    }
    function mlParcel(prof, depth = 100) {
        const g = grid(prof);
        const top = g.p[0] - depth;
        let th = 0, w = 0, n = 0;
        for (let i = 0; i < g.p.length && g.p[i] >= top; i++) { th += theta(g.t[i], g.p[i]); w += satMix(g.td[i], g.p[i]); n++; }
        th /= n; w /= n;
        const p0 = g.p[0], t0 = th * Math.pow(p0 / 1000, KAPPA) - ZK;
        return liftParcel(prof, p0, t0, Math.min(tdFromW(w, p0), t0));
    }
    function muParcel(prof, depth = 300) {
        const g = grid(prof);
        let best = -1, bi = 0;
        for (let i = 0; i < g.p.length && g.p[i] >= g.p[0] - depth; i++) {
            const te = thetaE(g.t[i], g.td[i], g.p[i]);
            if (te > best) { best = te; bi = i; }
        }
        const r = liftParcel(prof, g.p[bi], g.t[bi], g.td[bi]);
        if (r) r.hsrc = g.h[bi];
        return r;
    }

    // Effective inflow layer (Thompson et al. 2007): CAPE >= 100, CIN >= -250
    function effectiveLayer(prof) {
        const g = grid(prof);
        let bot = null, top = null;
        for (let i = 0; i < g.p.length && g.p[i] >= g.p[0] - 300; i += 2) {
            const r = liftParcel(prof, g.p[i], g.t[i], g.td[i]);
            const ok = r && r.cape >= 100 && r.cin >= -250;
            if (ok && bot === null) bot = i;
            if (bot !== null) { if (ok) top = i; else break; }
        }
        if (bot === null) return null;
        return { pbot: g.p[bot], ptop: g.p[top], hbot: g.h[bot], htop: g.h[top] };
    }

    // ---------- kinematics (m/s) ----------
    const uvAt = (prof, h) => { const u = atH(prof, "u", h), v = atH(prof, "v", h); return u === null || v === null ? null : [u, v]; };
    // mean wind over a height layer; pw = pressure-weighted (SPC/SHARPpy mean wind)
    function layerMean(prof, h0, h1, pw = false, step = 50) {
        let su = 0, sv = 0, n = 0;
        for (let h = h0; h <= h1 + 1e-6; h += step) {
            const w = uvAt(prof, h);
            if (!w) continue;
            const wt = pw ? (pAtH(prof, h) || 0) : 1;
            su += w[0] * wt; sv += w[1] * wt; n += wt;
        }
        return n ? [su / n, sv / n] : null;
    }
    function shear(prof, h0, h1) {
        const a = uvAt(prof, h0), b = uvAt(prof, h1);
        if (!a || !b) return null;
        return { u: b[0] - a[0], v: b[1] - a[1], mag: Math.hypot(b[0] - a[0], b[1] - a[1]) };
    }
    function layerMeanP(prof, pbot, ptop, pw = true) {
        if (!isNum(pbot) || !isNum(ptop)) return null;
        let su = 0, sv = 0, n = 0;
        for (let p = pbot; p >= ptop - 1e-6; p -= 1) {
            const h = hAtP(prof, p); if (h === null) continue;
            const w = uvAt(prof, h); if (!w) continue;
            const wt = pw ? p : 1;
            su += w[0] * wt; sv += w[1] * wt; n += wt;
        }
        return n ? [su / n, sv / n] : null;
    }
    const pAt = (prof, h) => pAtH(prof, h);
    function bunkers(prof) {
        if (topH(prof, "u") === null || topH(prof, "u") < 6000) return null;
        const b = prof.hBase || 0;
        const mean = layerMean(prof, b, 6000, true);
        const lo = layerMean(prof, b, Math.max(500, b + 100)), hi = layerMean(prof, 5500, 6000);
        if (!mean || !lo || !hi) return null;
        const su = hi[0] - lo[0], sv = hi[1] - lo[1], m = Math.hypot(su, sv) || 1, D = 7.5;
        return { rm: [mean[0] + D * sv / m, mean[1] - D * su / m], lm: [mean[0] - D * sv / m, mean[1] + D * su / m], mean };
    }
    function srh(prof, h0, h1, storm, step = 25) {
        if (!storm) return null;
        let tot = 0, prev = uvAt(prof, h0);
        if (!prev) return null;
        for (let h = h0 + step; h <= h1 + 1e-6; h += step) {
            const cur = uvAt(prof, Math.min(h, h1));
            if (!cur) return null;
            tot += (cur[0] - storm[0]) * (prev[1] - storm[1]) - (prev[0] - storm[0]) * (cur[1] - storm[1]);
            prev = cur;
        }
        return tot;
    }
    // Streamwise horizontal vorticity in a layer, relative to a storm motion (all m/s, m).
    // Horizontal vorticity ω = k × ∂V/∂z = (−∂v/∂z, ∂u/∂z); streamwise part = ω · (V − C)/|V − C|.
    // Returns the layer means (s⁻¹), the largest streamwise value, and streamwiseness = Σω_s / Σ|ω| (Coffer & Parker 2017; Nixon & Allen 2022).
    function streamwise(prof, storm, h0, h1, dz = 10) {
        if (!storm || !prof.hasWind) return null;
        let sS = 0, sM = 0, n = 0, mx = -Infinity;
        for (let h = h0; h < h1 - 1e-6; h += dz) {
            const a = uvAt(prof, h), b = uvAt(prof, Math.min(h + dz, h1));
            if (!a || !b) continue;
            const d = Math.min(h + dz, h1) - h; if (d <= 0) continue;
            const wx = -(b[1] - a[1]) / d, wy = (b[0] - a[0]) / d;
            const um = (a[0] + b[0]) / 2 - storm[0], vm = (a[1] + b[1]) / 2 - storm[1], sr = Math.hypot(um, vm);
            if (sr < 0.1) continue;
            const ws = (wx * um + wy * vm) / sr;
            sS += ws; sM += Math.hypot(wx, wy); n++; if (ws > mx) mx = ws;
        }
        return n ? { ws: sS / n, wh: sM / n, frac: sM > 0 ? sS / sM : null, max: mx, h0, h1 } : null;
    }
    // Top of the boundary layer: first level where θv exceeds the surface θv by 0.5 K (parcel method, as in SHARPpy's pbl_top)
    function pblTop(prof) {
        if (!prof.hasThermo) return null;
        const th = (i) => { const t = prof.t[i], td = prof.td[i]; if (!isNum(t)) return null; const w = isNum(td) ? satMix(td, prof.p[i]) : 0; return theta(t, prof.p[i]) * (1 + 0.61 * w); };
        const t0 = th(0); if (!isNum(t0)) return null;
        for (let i = 1; i < prof.p.length; i++) {
            const v = th(i); if (!isNum(v)) continue;
            if (v > t0 + 0.5) {
                const v0 = th(i - 1) ?? t0, f = (t0 + 0.5 - v0) / ((v - v0) || 1);
                const h = prof.h[i - 1] + Math.max(0, Math.min(1, f)) * (prof.h[i] - prof.h[i - 1]);
                return { h, p: pAtH(prof, h) };
            }
        }
        return null;
    }
    // Lowest height above the surface where the environmental temperature falls to tc (°C); null if never
    function tempLevel(prof, tc) {
        if (!prof.hasThermo) return null;
        if (isNum(prof.t[0]) && prof.t[0] <= tc) return { h: 0, p: prof.psfc, atSfc: true };
        for (let i = 1; i < prof.p.length; i++) {
            const a = prof.t[i - 1], b = prof.t[i];
            if (!isNum(a) || !isNum(b)) continue;
            if (a > tc && b <= tc) { const f = (a - tc) / (a - b); const h = prof.h[i - 1] + f * (prof.h[i] - prof.h[i - 1]); return { h, p: Math.exp(Math.log(prof.p[i - 1]) + f * (Math.log(prof.p[i]) - Math.log(prof.p[i - 1]))) }; }
        }
        return null;
    }
    function criticalAngle(prof, storm) {
        const s = uvAt(prof, 0), t = uvAt(prof, 500);
        if (!s || !t || !storm) return null;
        const sh = [t[0] - s[0], t[1] - s[1]], inflow = [storm[0] - s[0], storm[1] - s[1]];
        const d = Math.hypot(...sh) * Math.hypot(...inflow);
        if (!d) return null;
        return Math.acos(Math.max(-1, Math.min(1, (sh[0] * inflow[0] + sh[1] * inflow[1]) / d))) * 180 / Math.PI;
    }

    // ---------- misc thermodynamic parameters ----------
    function lapseRate(prof, h0, h1) {
        const a = atH(prof, "t", h0), b = atH(prof, "t", h1);
        return a === null || b === null ? null : (a - b) / ((h1 - h0) / 1000);
    }
    function lapseRateP(prof, p0, p1) {
        const a = atP(prof, "t", p0), b = atP(prof, "t", p1), ha = hAtP(prof, p0), hb = hAtP(prof, p1);
        return [a, b, ha, hb].some(x => x === null) ? null : (a - b) / ((hb - ha) / 1000);
    }
    function precipWater(prof) {
        const g = grid(prof);
        let pw = 0;
        for (let i = 1; i < g.p.length && g.p[i] >= 300; i++) {
            const w = (satMix(g.td[i - 1], g.p[i - 1]) + satMix(g.td[i], g.p[i])) / 2;
            pw += w * (g.p[i - 1] - g.p[i]) * 100 / G;
        }
        return pw;                                                                 // mm
    }
    function firstCrossing(prof, vals, level = 0) {
        const g = grid(prof);
        for (let i = 1; i < g.p.length; i++) {
            if (vals[i - 1] > level && vals[i] <= level) {
                const f = (vals[i - 1] - level) / (vals[i - 1] - vals[i]);
                return g.h[i - 1] + f * (g.h[i] - g.h[i - 1]);
            }
        }
        return vals[0] <= level ? 0 : null;
    }
    function wetBulbProfile(prof) {
        const g = grid(prof);
        return g.p.map((p, i) => wetBulb(g.t[i], g.td[i], p));
    }
    function dcape(prof) {
        const g = grid(prof);
        let best = Infinity, bp = null;
        for (let i = 0; i < g.p.length && g.p[i] >= g.p[0] - 400 + 100; i++) {
            const pt = g.p[i];
            let s = 0, n = 0;
            for (let j = i; j < g.p.length && g.p[j] >= pt - 100; j++) { s += thetaE(g.t[j], g.td[j], g.p[j]); n++; }
            if (n && s / n < best) { best = s / n; bp = pt - 50; }
        }
        if (bp === null) return null;
        const t0 = atP(prof, "t", bp), td0 = atP(prof, "td", bp);
        let tk = wetBulb(t0, td0, bp) + ZK, pPrev = bp, dc = 0, prevB = null;
        const path = [];
        for (let i = g.p.length - 1; i >= 0; i--) {
            if (g.p[i] < bp) continue;
            tk = moistLift(tk, pPrev, g.p[i]);
            const B = virtK(tk, satMix(tk - ZK, g.p[i])) - g.tv[i];
            path.push({ p: g.p[i], t: tk - ZK });
            if (prevB !== null) dc += Rd * 0.5 * (prevB + B) * Math.log(pPrev / g.p[i]);
            prevB = B; pPrev = g.p[i];
        }
        return { dcape: Math.max(0, dc), psrc: bp, path };
    }

    // ---------- full analysis ----------
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    function analyze(prof, opts = {}) {
        const out = { prof };
        if (prof.hasThermo) {
            out.sb = sbParcel(prof); out.ml = mlParcel(prof); out.mu = muParcel(prof);
            out.eff = effectiveLayer(prof);
            out.lr03 = lapseRate(prof, 0, 3000);
            out.lr36 = lapseRate(prof, 3000, 6000);
            out.lr75 = lapseRateP(prof, 700, 500);
            out.pw = precipWater(prof);
            const g = grid(prof);
            out.frz = firstCrossing(prof, g.t, 0);
            if (!opts.fast) { out.tw = wetBulbProfile(prof); out.wbz = firstCrossing(prof, out.tw, 0); }
            else {   // grid runs: only walk up to the wet-bulb zero
                let prev = wetBulb(g.t[0], g.td[0], g.p[0]); out.wbz = prev <= 0 ? 0 : null;
                for (let i = 1; i < g.p.length && out.wbz === null; i++) {
                    const tw = wetBulb(g.t[i], g.td[i], g.p[i]);
                    if (tw <= 0) out.wbz = g.h[i - 1] + (prev / (prev - tw)) * (g.h[i] - g.h[i - 1]);
                    prev = tw;
                }
            }
            out.t500 = atP(prof, "t", 500);
            const d = dcape(prof); out.dcape = d ? d.dcape : null; out.dcapePath = d ? d.path : null;
        }
        if (prof.hasWind) {
            out.bunkers = bunkers(prof);
            const storm = opts.storm || (out.bunkers && out.bunkers[opts.motion || "rm"]) || null;
            out.storm = storm;
            const b = prof.hBase || 0;
            out.hBase = b;
            out.shr1 = shear(prof, b, 1000); out.shr3 = shear(prof, b, 3000);
            out.shr6 = shear(prof, b, 6000); out.shr8 = shear(prof, b, 8000);
            out.srh500 = b < 500 ? srh(prof, b, 500, storm) : null; out.srh1 = srh(prof, b, 1000, storm); out.srh3 = srh(prof, b, 3000, storm);
            out.mean06 = layerMean(prof, b, 6000, true);
            out.sr46 = (() => { const m = layerMean(prof, 4000, 6000); return m && storm ? Math.hypot(m[0] - storm[0], m[1] - storm[1]) : null; })();
            out.crit = criticalAngle(prof, storm);
            if (!opts.fast) { out.swv500 = b < 500 ? streamwise(prof, storm, b, 500) : null; out.swv1 = b < 1000 ? streamwise(prof, storm, b, 1000) : null; }
            if (out.eff && out.mu && out.mu.hel) {
                out.esrh = srh(prof, out.eff.hbot, out.eff.htop, storm);
                const top = out.eff.hbot + (out.mu.hel - out.eff.hbot) / 2;
                out.ebwd = shear(prof, out.eff.hbot, top);
            } else if (out.mu) { out.esrh = 0; out.ebwd = null; }
        }
        // ---------- composites (SPC definitions) ----------
        if (prof.hasThermo && prof.hasWind) {
            const { sb, ml, mu } = out;
            const lclTerm = (h) => h === null ? 0 : h < 1000 ? 1 : h > 2000 ? 0 : (2000 - h) / 1000;
            if (sb && out.srh1 !== null && out.shr6) {
                let s6 = out.shr6.mag; s6 = s6 < 12.5 ? 0 : Math.min(s6, 30) / 20;
                out.stpFixed = Math.max(0, (sb.cape / 1500) * lclTerm(sb.hlcl) * (out.srh1 / 150) * s6);
            }
            if (ml && out.eff && out.ebwd && out.esrh !== null) {
                let eb = out.ebwd.mag; eb = eb < 12.5 ? 0 : Math.min(eb, 30) / 20;
                const cinT = ml.cin > -50 ? 1 : ml.cin < -200 ? 0 : (200 + ml.cin) / 150;
                out.stpEff = out.eff.hbot > 0 ? 0 : Math.max(0, (ml.cape / 1500) * lclTerm(ml.hlcl) * (out.esrh / 150) * eb * cinT);
            } else if (ml) out.stpEff = 0;
            if (mu && out.esrh !== null) {
                let eb = out.ebwd ? out.ebwd.mag : 0; eb = eb < 10 ? 0 : eb > 20 ? 1 : eb / 20;
                out.scp = (mu.cape / 1000) * (out.esrh / 50) * eb;      // SHARPpy/SPC sounding definition (no CIN term)
            }
            if (mu && out.lr75 !== null && out.t500 !== null && out.shr6 && out.frz !== null) {
                const mr = clamp(mu.w0 * 1000, 11, 13.6), t5 = Math.min(out.t500, -5.5), s6 = clamp(out.shr6.mag, 7, 27);
                let ship = (mu.cape * mr * out.lr75 * -t5 * s6) / 42e6;
                if (mu.cape < 1300) ship *= mu.cape / 1300;
                if (out.lr75 < 5.8) ship *= out.lr75 / 5.8;
                if (out.frz < 2400) ship *= out.frz / 2400;
                out.ship = Math.max(0, ship);
            }
            if (mu && out.dcape !== null && out.shr6 && out.mean06) {
                out.dcp = (out.dcape / 980) * (mu.cape / 2000) * (out.shr6.mag / KT / 20) * (Math.hypot(...out.mean06) / KT / 16);
            }
            if (ml && out.shr6) out.sigsvr = ml.cape * out.shr6.mag;
            if (sb && out.srh1 !== null) out.ehi1 = sb.cape * out.srh1 / 160000;
            if (sb && out.srh3 !== null) out.ehi3 = sb.cape * out.srh3 / 160000;
        }
        try { out.spc = spcExtras(prof, out, opts.fast); } catch (e) { console.warn("spcExtras", e); out.spc = null; }
        return out;
    }


    // =================================================================
    // SPC / SHARPpy sounding-page parameters (bottom panel)
    // Ported from SHARPpy (sharptab/params.py, winds.py, watch_type.py)
    // =================================================================
    const relh = (tc, tdc) => 100 * satVap(tdc) / satVap(tc);
    function meanOverP(prof, pbot, ptop, fn, weightP) {
        let s = 0, n = 0;
        for (let p = pbot; p >= ptop - 1e-6; p -= 1) {
            const t = atP(prof, "t", p), td = atP(prof, "td", p);
            if (t === null || td === null) continue;
            const w = weightP ? p : 1;
            s += fn(t, td, p) * w; n += w;
        }
        return n ? s / n : null;
    }
    function heatIndexF(tf, rh) {
        let hi = 0.5 * (tf + 61 + (tf - 68) * 1.2 + rh * 0.094);
        if (hi >= 80) {
            hi = -42.379 + 2.04901523 * tf + 10.14333127 * rh - 0.22475541 * tf * rh - 6.83783e-3 * tf * tf - 5.481717e-2 * rh * rh
                + 1.22874e-3 * tf * tf * rh + 8.5282e-4 * tf * rh * rh - 1.99e-6 * tf * tf * rh * rh;
        }
        return hi;
    }
    const cToF = (c) => isNum(c) ? c * 9 / 5 + 32 : null;
    function precipType(prof) {
        // init_phase: highest saturated (RH>80 %) layer below 5 km AGL
        const idx = [];
        const nOm = prof.omeg.filter(o => isNum(o) && o < 0.1).length;
        prof.p.forEach((p, i) => {
            const h = prof.h[i];
            if (!(h >= 0 && h < 5000) || !isNum(prof.t[i]) || !isNum(prof.td[i])) return;
            if (nOm >= 5 && !(isNum(prof.omeg[i]) && prof.omeg[i] <= 0)) return;
            idx.push(i);
        });
        let plevel = null;
        idx.forEach(i => {
            if (relh(prof.t[i], prof.td[i]) <= 80) return;
            const np = prof.p[i] + 50, t = atP(prof, "t", np), td = atP(prof, "td", np);
            if (t !== null && td !== null && relh(t, td) > 80) plevel = np - 25;    // keeps the top-most
        });
        if (plevel === null) return { type: "None.", phase: -1 };
        const tmp = atP(prof, "t", plevel);
        const phase = tmp > 0 ? 0 : tmp > -9 ? 1 : 3;
        // posneg_temperature: warm/cold energy from the source level down to the surface
        let pe1 = plevel, h1 = hAtP(prof, pe1), te1 = tmp, warm = 0, cold = 0, totp = 0, totn = 0;
        for (let i = prof.p.length - 1; i >= 0; i--) {
            if (!(prof.p[i] > plevel) || !isNum(prof.t[i])) continue;
            const te2 = prof.t[i], h2 = prof.h[i];
            const lyre = 9.8 * ((0 - te1) / (te1 + ZK) + (0 - te2) / (te2 + ZK)) / 2 * (h2 - h1);
            if (te2 > 0 && !warm) warm = 1;
            if (te2 < 0 && warm && !cold) cold = 1;
            if (warm) { if (lyre > 0) totp += lyre; else totn += lyre; }
            pe1 = prof.p[i]; h1 = h2; te1 = te2;
        }
        const tpos = warm && cold ? totp : 0, tneg = warm && cold ? totn : 0, tsfc = prof.t[0];
        let type;
        if (phase === 0 && tneg >= 0 && tsfc > 0) type = "Rain.";
        else if (phase === 3 && tpos <= 0 && tsfc <= 0) type = "Snow.";
        else if (phase === 1 && tpos <= 0 && tsfc > 0) type = "Rain.";
        else if (phase === 1 && tpos <= 0 && tsfc <= 0) type = hAtP(prof, plevel) >= 3000 ? (tmp <= -4 ? "Sleet and Snow." : "Sleet.") : "Freezing Rain/Drizzle.";
        else if (phase === 3 && tpos <= 0 && tsfc > 0) type = tsfc > 4 ? "Rain." : "Snow.";
        else if (tpos > 0) type = -tneg > 0.62 * tpos + 60 ? "Sleet." : tsfc <= 0 ? "Freezing Rain." : "Rain.";
        else type = "Unknown.";
        return { type, phase, plevel, tsfcF: cToF(tsfc) };
    }

    function spcExtras(prof, out, fast) {
        const ex = {};
        const storm = out.storm;
        const kt = (ms) => isNum(ms) ? ms / KT : null;
        const vec = (uv) => uv ? { dir: (Math.atan2(-uv[0], -uv[1]) * 180 / Math.PI + 360) % 360, spd: kt(Math.hypot(uv[0], uv[1])), u: uv[0], v: uv[1] } : null;
        const ps = prof.psfc;
        if (prof.hasWind) {
            const b = prof.hBase || 0;
            const row = (name, h0, h1, withSrh) => {
                if (!isNum(h0) || !isNum(h1) || h1 <= h0) return { name };
                const sh = shear(prof, h0, h1), mean = layerMeanP(prof, pAtH(prof, h0), pAtH(prof, h1), true);
                return { name, srh: withSrh ? srh(prof, h0, h1, storm) : null, shear: sh ? kt(sh.mag) : null,
                         mean: vec(mean), srw: mean && storm ? vec([mean[0] - storm[0], mean[1] - storm[1]]) : null };
            };
            const mu = out.mu;
            ex.rows = [
                row("SFC - 1 km", b, 1000, true), row("SFC - 3 km", b, 3000, true),
                out.eff ? row("Eff Inflow Layer", out.eff.hbot, out.eff.htop, true) : { name: "Eff Inflow Layer" },
                row("SFC - 6 km", b, 6000), row("SFC - 8 km", b, 8000),
                mu && mu.hel && mu.hlcl !== null ? row("LCL - EL (Cloud Layer)", mu.hlcl, mu.hel) : { name: "LCL - EL (Cloud Layer)" },
                out.eff && mu && mu.hel ? row("Eff Shear (EBWD)", out.eff.hbot, out.eff.hbot + (mu.hel - out.eff.hbot) / 2) : { name: "Eff Shear (EBWD)" }
            ];
            const m46 = layerMeanP(prof, pAtH(prof, 4000), pAtH(prof, 6000), true);
            ex.srw46 = m46 && storm ? vec([m46[0] - storm[0], m46[1] - storm[1]]) : null;
            // BRN shear (MU parcel): 0-6 km mean minus 0-500 m mean, (m/s)^2 / 2
            const lo = layerMeanP(prof, pAtH(prof, b), pAtH(prof, Math.max(b, 0) + 500), true), hi6 = layerMeanP(prof, pAtH(prof, b), pAtH(prof, 6000), true);
            ex.brnShear = lo && hi6 ? Math.hypot(hi6[0] - lo[0], hi6[1] - lo[1]) ** 2 / 2 : null;
            // Corfidi MCS motion (non-pressure-weighted means)
            const ptop850 = ps < 850 ? ps : 850;
            const m1 = layerMeanP(prof, ptop850, 300, false), m2 = layerMeanP(prof, pAtH(prof, b), pAtH(prof, 1500), false);
            if (m1 && m2) {
                const up = [m1[0] - m2[0], m1[1] - m2[1]];
                ex.corfidiUp = vec(up); ex.corfidiDown = vec([m1[0] + up[0], m1[1] + up[1]]);
            }
            ex.wind1 = vec(uvAt(prof, 1000)); ex.wind6 = vec(uvAt(prof, 6000));
            ex.rm = out.bunkers ? vec(out.bunkers.rm) : null; ex.lm = out.bunkers ? vec(out.bunkers.lm) : null;
            ex.storm = vec(storm);
            ex.shr8kt = out.shr8 ? kt(out.shr8.mag) : null;
        }
        if (!prof.hasThermo) return ex;
        const { sb, ml, mu } = out;
        // forecast surface parcel: max temp from the top of a 100-mb mixed layer, mean 100-mb mixing ratio
        const meanw = meanOverP(prof, ps, ps - 100, (t, td, p) => satMix(td, p), false);
        const t100 = atP(prof, "t", ps - 100);
        if (t100 !== null && meanw !== null && !fast) {
            const maxT = (t100 + ZK + 2) * Math.pow(ps / (ps - 100), KAPPA) - ZK;
            ex.maxT = cToF(maxT);
            ex.fc = liftParcel(prof, ps, maxT, Math.min(tdFromW(meanw, ps), maxT));
            // convective temperature: warm the surface (mean-mixing-ratio dewpoint) until CIN vanishes
            const td0 = tdFromW(meanw, ps);
            const t0 = prof.t[0];
            const test = (tc) => liftParcel(prof, ps, tc, Math.min(td0, tc));
            const big = test(t0 + 25);
            if (big && big.cape > 0) {
                let tc = Math.max(t0, td0 + 4);
                for (let k = 0; k < 120; k++) {
                    const r = test(tc);
                    if (r && r.cape > 0 && r.cin >= -1) break;
                    tc += r && r.cin < -100 ? 2 : 0.5;
                }
                ex.convT = cToF(tc);
            }
        }
        ex.meanw = meanw !== null ? meanw * 1000 : null;
        ex.lowRH = meanOverP(prof, ps, ps - 100, relh, true);
        ex.midRH = meanOverP(prof, ps - 150, ps - 350, relh, true);
        const t8 = atP(prof, "t", 850), t7 = atP(prof, "t", 700), t5 = atP(prof, "t", 500), td8 = atP(prof, "td", 850), td7 = atP(prof, "td", 700);
        ex.kidx = [t8, t7, t5, td8, td7].every(isNum) ? t8 - t5 + td8 - (t7 - td7) : null;
        ex.lr850500 = lapseRateP(prof, 850, 500);
        ex.downT = out.dcapePath && out.dcapePath.length ? cToF(out.dcapePath[out.dcapePath.length - 1].t) : null;
        ex.ncape = mu && mu.hel && mu.hlfc !== null && mu.hel > mu.hlfc ? mu.cape / (mu.hel - mu.hlfc) : 0;
        ex.esp = ml && out.lr03 >= 7 && ml.cape >= 250 ? (ml.cape3 / 50) * (out.lr03 - 7) : 0;
        if (prof.hasWind) {
            // WNDG
            if (ml) {
                const mw = layerMeanP(prof, pAtH(prof, 1000), pAtH(prof, 3500), true);
                const lr = out.lr03 < 7 ? 0 : out.lr03, cin = Math.max(ml.cin, -50);
                ex.wndg = mw ? (ml.cape / 2000) * (lr / 9) * (Math.hypot(...mw) / 15) * ((50 + cin) / 40) : null;
            }
            // MMP (Coniglio et al. 2006)
            if (mu && mu.cape >= 100) {
                const low = [], high = [];
                prof.h.forEach((h, i) => { if (!isNum(prof.u[i])) return; if (h <= 1000) low.push(i); else if (h >= 6000 && h < 10000) high.push(i); });
                let maxShr = 0;
                low.forEach(a => high.forEach(c => { maxShr = Math.max(maxShr, Math.hypot(prof.u[c] - prof.u[a], prof.v[c] - prof.v[a])); }));
                const wtop = Math.min(12000, topH(prof, "u") || 0);
                const lr38 = lapseRate(prof, 3000, 8000), mw = wtop > 3000 ? layerMeanP(prof, pAtH(prof, 3000), pAtH(prof, wtop), true) : null;
                ex.mmp = low.length && high.length && isNum(lr38) && mw
                    ? 1 / (1 + Math.exp(13.0 - 4.59e-2 * maxShr - 1.16 * lr38 - 6.17e-4 * mu.cape - 0.17 * Math.hypot(...mw))) : null;
            } else ex.mmp = 0;
            // left-mover SCP (SHARPpy sign convention: negative = left-mover favorable)
            if (mu && out.eff && out.bunkers) {
                const esrhL = srh(prof, out.eff.hbot, out.eff.htop, out.bunkers.lm);
                let eb = out.ebwd ? out.ebwd.mag : 0; eb = eb < 10 ? 0 : eb > 20 ? 1 : eb / 20;
                ex.scpLeft = (mu.cape / 1000) * (esrhL / 50) * eb;
            } else ex.scpLeft = 0;
        }
        // ---- extra parameters used by the WFO mesoanalysis checklist ----
        const gT = grid(prof);
        const crossT = (lvl) => { for (let i = 1; i < gT.p.length; i++) if (gT.t[i - 1] > lvl && gT.t[i] <= lvl) { const f = (gT.t[i - 1] - lvl) / (gT.t[i - 1] - gT.t[i]); return gT.h[i - 1] + f * (gT.h[i] - gT.h[i - 1]); } return gT.t[0] <= lvl ? 0 : null; };
        ex.hm10 = crossT(-10); ex.hm20 = crossT(-20); ex.hm30 = crossT(-30);
        ex.lr01 = lapseRate(prof, 0, 1000);
        ex.vt = isNum(t8) && isNum(t5) ? t8 - t5 : null;
        // 0-3 km max theta-e difference (SHARPpy thetae_diff: 0 if the max is above the min)
        {
            let mx = -Infinity, mn = Infinity, pmx = null, pmn = null;
            prof.p.forEach((p, i) => { if (prof.h[i] > 3000 || !isNum(prof.t[i]) || !isNum(prof.td[i])) return; const te = thetaE(prof.t[i], prof.td[i], p); if (te > mx) { mx = te; pmx = p; } if (te < mn) { mn = te; pmn = p; } });
            ex.tediff = isFinite(mx) && isFinite(mn) ? (pmx < pmn ? 0 : mx - mn) : null;
        }
        // Microburst composite (SHARPpy mburst / SPC MBCP)
        if (sb && isNum(out.pw) && isNum(out.lr03) && isNum(ex.vt) && isNum(out.dcape)) {
            const pwIn = out.pw / 25.4, sfcTe = thetaE(prof.t[0], prof.td[0], prof.psfc);
            const capeT = sb.cape >= 4300 ? 4 : sb.cape >= 3700 ? 2 : sb.cape >= 3300 ? 1 : sb.cape >= 2000 ? 0 : -5;
            const liT = !isNum(sb.li) ? 0 : sb.li <= -10 ? 3 : sb.li <= -9 ? 2 : sb.li <= -7.5 ? 1 : 0;
            const vtT = ex.vt < 27 ? 0 : ex.vt < 28 ? 1 : ex.vt < 29 ? 2 : 3;
            const mb = (sfcTe >= 355 ? 1 : 0) + capeT + liT + (pwIn < 1.5 ? -3 : 0) + (pwIn > 1.7 && out.dcape > 900 ? 1 : 0)
                + (out.lr03 > 8.4 ? 1 : 0) + vtT + ((ex.tediff || 0) >= 35 ? 1 : 0);
            ex.mburst = Math.max(0, mb);
        }
        if (prof.hasWind) {
            const p850 = ps < 850 ? ps : 850;
            const m83 = layerMeanP(prof, p850, 300, true);
            ex.mean850300 = m83 ? { dir: (Math.atan2(-m83[0], -m83[1]) * 180 / Math.PI + 360) % 360, spd: Math.hypot(...m83) / KT } : null;
            // Large Hail Parameter (Johnson & Sugden 2014; SHARPpy lhp)
            const shr06 = out.shr6 ? out.shr6.mag : 0;
            ex.lhp = 0;
            if (mu && mu.cape >= 400 && shr06 >= 14 && isNum(ex.hm10) && isNum(ex.hm30) && mu.pel && out.storm) {
                const dirOf = (uv) => (Math.atan2(-uv[0], -uv[1]) * 180 / Math.PI + 360) % 360;
                let a = (mu.cape - 2000) / 1000 + (3200 - (ex.hm30 - ex.hm10)) / 500 + (out.lr75 - 6.5) / 2;
                if (a < 0) a = 0;
                const shEl = shear(prof, prof.hBase || 0, mu.hel), wEl = uvAt(prof, mu.hel), m36 = layerMeanP(prof, pAtH(prof, 3000), pAtH(prof, 6000), true);
                const m01 = layerMeanP(prof, prof.psfc, pAtH(prof, 1000), true);
                if (shEl && wEl && m36 && m01) {
                    let grwEl = dirOf(wEl) - dirOf(m36); if (grwEl > 180) grwEl = -10;
                    const srwMid = dirOf([m36[0] - out.storm[0], m36[1] - out.storm[1]]) - dirOf([m01[0] - out.storm[0], m01[1] - out.storm[1]]);
                    let b = (shEl.mag - 25) / 5 + (grwEl + 5) / 20 + (srwMid - 80) / 10;
                    if (b < 0) b = 0;
                    ex.lhp = a * b + 5;
                }
            }
        }
        if (fast) return ex;                               // grid runs: skip display-only extras
        ex.pt = precipType(prof);
        // possible hazard type (SHARPpy watch_type.possible_watch)
        const hz = [];
        const stpE = out.stpEff || 0, stpF = out.stpFixed || 0, esrh = out.esrh || 0, srh1 = out.srh1 || 0;
        const srw46 = ex.srw46 ? ex.srw46.spd : 0, shr8 = ex.shr8kt || 0, lr1 = lapseRate(prof, 0, 1000);
        const ebot0 = out.eff && out.eff.hbot === 0, mlcin = ml ? ml.cin : -999, mucin = mu ? mu.cin : -999, scp = out.scp || 0;
        if (stpE >= 3 && stpF >= 3 && srh1 >= 200 && esrh >= 200 && srw46 >= 15 && shr8 > 45 && sb && sb.hlcl < 1000 && ml && ml.hlcl < 1200 && lr1 >= 5 && mlcin > -50 && ebot0) hz.push("PDS TOR");
        else if ((stpE >= 3 || stpF >= 4) && mlcin > -125 && ebot0) hz.push("TOR");
        else if ((stpE >= 1 || stpF >= 1) && (srw46 >= 15 || shr8 >= 40) && mlcin > -50 && ebot0) hz.push("TOR");
        else if ((stpE >= 1 || stpF >= 1) && ((ex.lowRH + ex.midRH) / 2 >= 60) && lr1 >= 5 && mlcin > -50 && ebot0) hz.push("TOR");
        else if ((stpE >= 1 || stpF >= 1) && mlcin > -150 && ebot0) hz.push("MRGL TOR");
        else if ((stpE >= 0.5 && esrh >= 150) || ((stpF >= 0.5 && srh1 >= 150) && mlcin > -50 && ebot0)) hz.push("MRGL TOR");
        const ship = out.ship || 0, dcape = out.dcape || 0, sigs = out.sigsvr || 0;
        if ((stpF >= 1 || scp >= 4 || stpE >= 1) && mucin >= -50) hz.push("SVR");
        else if (scp >= 2 && (ship >= 1 || dcape >= 750) && mucin >= -50) hz.push("SVR");
        else if (sigs >= 30000 && (ex.mmp || 0) >= 0.6 && mucin >= -50) hz.push("SVR");
        else if (mucin >= -75 && ((ex.wndg || 0) >= 0.5 || ship >= 0.5 || scp >= 0.5)) hz.push("MRGL SVR");
        // SHARPpy compares PW to a station climatology; without one, 1.75" is used as the "high PW" proxy
        if (isNum(out.pw) && out.pw / 25.4 >= 1.75 && ex.corfidiUp && ex.corfidiUp.spd < 25) hz.push("FLASH FLOOD");
        const sfcW = prof.u[0] !== null && isNum(prof.u[0]) ? Math.hypot(prof.u[0], prof.v[0]) * 2.23694 : 0;
        if (sfcW > 35 && prof.t[0] <= 0 && /Snow/.test(ex.pt.type)) hz.push("BLIZZARD");
        const tf = cToF(prof.t[0]);
        if (heatIndexF(tf, relh(prof.t[0], prof.td[0])) > 105) hz.push("EXCESSIVE HEAT");
        hz.push("NONE");
        ex.hazards = hz;
        // STP conditional probability of EF2+ given a supercell (SHARPpy stp inset)
        const band = (x, edges, probs) => { if (!isNum(x)) return null; for (let i = 0; i < edges.length; i++) if (x < edges[i]) return probs[i]; return probs[probs.length - 1]; };
        const ebwdKt = out.ebwd ? kt(out.ebwd.mag) : 0;
        ex.probs = {
            mlcape: ml ? (ml.cape === 0 ? 0 : band(ml.cape, [250, 500, 1000, 1500, 2000, 2500, 3000, 4000], [.12, .14, .16, .15, .13, .14, .18, .20, .16])) : null,
            mllcl: ml ? band(ml.hlcl, [750, 1000, 1250, 1500, 1750, 2000, 2500], [.19, .19, .15, .10, .06, .06, .02, 0]) : null,
            esrh: band(esrh, [50, 100, 200, 300, 400, 500, 600, 700], [.06, .06, .08, .14, .20, .27, .38, .37, .42]),
            ebwd: ebwdKt === 0 ? 0 : band(ebwdKt, [20, 30, 40, 50, 60, 70, 80], [.03, .05, .06, .12, .19, .27, .36, .26]),
            stpf: band(stpF, [.1, .5, 1, 2, 3, 5, 7, 9], [.05, .06, .11, .17, .25, .25, .39, .55, .59]),
            stpc: band(stpE, [.1, .5, 1, 2, 4, 6, 8, 10], [.06, .08, .12, .17, .25, .32, .34, .55, .58])
        };
        return ex;
    }

    // Parse a BUFKIT text file (all forecast hours). Returns native-level profiles per hour.
    function parseBufkit(text) {
        const nm = text.match(/SNPARM\s*=\s*([A-Z0-9;]+)/);
        if (!nm) throw new Error("Not a BUFKIT file");
        const names = nm[1].split(";").filter(Boolean);
        const col = (n) => names.indexOf(n);
        const iP = col("PRES"), iT = col("TMPC"), iTd = col("DWPC"), iD = col("DRCT"), iS = col("SKNT"), iZ = col("HGHT"), iO = col("OMEG");
        if (iP < 0 || iT < 0) throw new Error("BUFKIT file has no PRES/TMPC columns");
        const cut = text.search(/\n\s*STN\s+YYMMDD\/HHMM/);
        const body = cut > 0 ? text.slice(0, cut) : text;
        const header = new RegExp(names.join("\\s+"));
        const val = (a, i) => i < 0 || !isFinite(a[i]) || a[i] <= -9998 ? null : a[i];
        const out = { names, hours: [] };
        body.split(/(?=STID\s*=)/).forEach(b => {
            if (!/STID\s*=/.test(b)) return;
            const tm = b.match(/TIME\s*=\s*(\d\d)(\d\d)(\d\d)\/(\d\d)(\d\d)/);
            const hm = b.match(header);
            if (!tm || !hm) return;
            const g = (re) => { const m = b.match(re); return m ? +m[1] : null; };
            out.station = out.station || (b.match(/STID\s*=\s*([A-Z0-9]+)/) || [])[1];
            out.lat = out.lat ?? g(/SLAT\s*=\s*(-?[\d.]+)/); out.lon = out.lon ?? g(/SLON\s*=\s*(-?[\d.]+)/); out.elev = out.elev ?? g(/SELV\s*=\s*(-?[\d.]+)/);
            const nums = b.slice(hm.index + hm[0].length).trim().split(/\s+/).map(Number);
            const levels = [];
            for (let k = 0; k + names.length <= nums.length; k += names.length) {
                const a = nums.slice(k, k + names.length);
                const p = val(a, iP);
                if (p === null) continue;
                levels.push({ p, z: val(a, iZ), t: val(a, iT), td: val(a, iTd), wd: val(a, iD), ws: val(a, iS), omeg: val(a, iO) });
            }
            if (levels.length && levels[0].z === null && isNum(out.elev)) levels[0].z = out.elev;
            out.hours.push({ time: new Date(Date.UTC(2000 + +tm[1], +tm[2] - 1, +tm[3], +tm[4], +tm[5])), stim: g(/STIM\s*=\s*(-?\d+)/), levels });
        });
        if (!out.hours.length) throw new Error("No profiles found in the BUFKIT file");
        return out;
    }

    // standard-atmosphere pressure (hPa) for a height (m MSL) — used for wind-only profiles
    const stdPressure = (z) => 1013.25 * Math.pow(1 - 2.25577e-5 * z, 5.25588);

    // Parse the tabular "VAD Algorithm Output" pages of a NEXRAD Level 3 VWP (NVW, product 48).
    // ALT is in hundreds of feet MSL; DIR/SPD in deg/kt. Duplicate altitudes are averaged as vectors.
    function parseVWP(text) {
        const hdr = text.match(/VAD Algorithm Output\s+(\d\d)\/(\d\d)\/(\d\d)\s+(\d\d):(\d\d)/);
        const time = hdr ? new Date(Date.UTC(2000 + +hdr[3], +hdr[1] - 1, +hdr[2], +hdr[4], +hdr[5])) : null;
        const rowRe = /(?:^|\s)(\d{3})\s+(-?[\d.]+|NA)\s+(-?[\d.]+|NA)\s+(-?[\d.]+|NA)\s+(\d{1,3})\s+(\d{1,3})\s+([\d.]+|NA)/;
        const byAlt = new Map();
        text.split(/[\x00-\x09\x0b-\x1f\n]+/).forEach(line => {
            const m = line.match(rowRe);
            if (!m) return;
            const alt = +m[1], dir = +m[5], spd = +m[6];
            if (dir > 360 || spd > 300) return;
            const r = dir * Math.PI / 180;
            const a = byAlt.get(alt) || { u: 0, v: 0, n: 0, rms: [] };
            a.u += -spd * Math.sin(r); a.v += -spd * Math.cos(r); a.n++;
            if (m[7] !== "NA") a.rms.push(+m[7]);
            byAlt.set(alt, a);
        });
        const rows = [...byAlt.entries()].sort((x, y) => x[0] - y[0]).map(([alt, a]) => {
            const u = a.u / a.n, v = a.v / a.n;
            return { altFt: alt * 100, spd: Math.hypot(u, v), dir: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360,
                     rms: a.rms.length ? Math.max(...a.rms) : null };
        });
        return { time, rows };
    }
    // Build a wind-only profile from VWP rows and the radar's ground elevation (m)
    function vwpProfile(vwp, elevM, meta = {}) {
        const lv = [{ p: stdPressure(elevM), z: elevM }];
        vwp.rows.forEach(r => {
            const z = r.altFt * 0.3048;
            if (z > elevM + 10) lv.push({ p: stdPressure(z), z, wd: r.dir, ws: r.spd });
        });
        const prof = makeProfile(lv, meta);
        prof.hasThermo = false;
        const firstWind = prof.h.find((h, i) => isNum(prof.u[i]));
        prof.hBase = firstWind || 0;
        return prof;
    }

    // dew point from RH
    function tdFromRH(tc, rh) {
        if (!isNum(tc) || !isNum(rh) || rh <= 0) return null;
        const l = Math.log(Math.min(rh, 100) / 100) + 17.67 * tc / (tc + 243.5);
        return 243.5 * l / (17.67 - l);
    }

    return { makeProfile, analyze, liftParcel, tdFromW, sbParcel, mlParcel, muParcel, effectiveLayer, bunkers, srh, shear, layerMean,
        uvAt, atP, atH, hAtP, pAtH, grid, streamwise, pblTop, tempLevel, theta, thetaE, satMix, satVap, virtK, wetBulb, moistLift, lclTemp, tdFromRH,
        lapseRate, precipWater, dcape, layerMeanP, heatIndexF, parseVWP, parseBufkit, vwpProfile, stdPressure, KT, ZK, KAPPA, Rd, Cp, EPS, isNum };
})();
if (typeof module !== "undefined") module.exports = SND;
