"""Combine REFS member runs of the contour model into one ensemble run.

  python model/ens_combine.py --out work/site_data/contour/live/refs  work/m001 work/m002 ...

Each member was run like any other model (same checklist and calibration). The ensemble run holds:
  probabilities (prob_*, ifst_*, prob_ff) and checklist shares (cond_*): member mean
  storm coverage: member mean; reflectivity: member maximum (where any member has storms)
  parameters: member mean (values shown in the readout and parameter maps)
  CIG intensity groups: the highest level that at least half the members have
  prob_*_max: the highest member probability (spread: how bad the worst member is)
"""
import argparse, glob, json, os, shutil, warnings
warnings.simplefilter("ignore", RuntimeWarning)          # all-missing points give NaN means, as intended
import numpy as np


def load(path, kind):
    raw = np.fromfile(path, np.uint8 if kind == "u8" else np.int16)
    a = raw.astype(np.float32)
    a[raw == (255 if kind == "u8" else -32768)] = np.nan
    return a


def save(path, a, kind):
    if kind == "u8":
        out = np.where(np.isfinite(a), np.clip(np.round(a), 0, 254), 255).astype(np.uint8)
    else:
        out = np.where(np.isfinite(a), np.clip(np.round(a), -32767, 32767), -32768).astype(np.int16)
    out.tofile(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("members", nargs="+")
    a = ap.parse_args()
    mem = [m for m in a.members if os.path.exists(os.path.join(m, "meta.json"))]
    if len(mem) < 2:
        raise SystemExit(f"need at least 2 member runs, have {len(mem)}")
    metas = [json.load(open(os.path.join(m, "meta.json"))) for m in mem]
    cyc = metas[0]["cycle"]
    mem = [m for m, x in zip(mem, metas) if x["cycle"] == cyc]          # same cycle only
    metas = [x for x in metas if x["cycle"] == cyc]
    os.makedirs(a.out, exist_ok=True)
    base = metas[0]
    sub = sorted({os.path.basename(d) for d in glob.glob(os.path.join(mem[0], "[fp][0-9]*"))})
    for s in sub:
        if not all(os.path.isdir(os.path.join(m, s)) for m in mem):
            continue
        od = os.path.join(a.out, s); os.makedirs(od, exist_ok=True)
        for f in sorted(os.listdir(os.path.join(mem[0], s))):
            kind = "u8" if f.endswith(".u8") else "i16" if f.endswith(".i16") else None
            if not kind or not all(os.path.exists(os.path.join(m, s, f)) for m in mem):
                continue
            stack = np.stack([load(os.path.join(m, s, f), kind) for m in mem])
            if f.startswith("cig_"):
                out = np.zeros(stack.shape[1], np.float32)
                for k in (1, 2, 3):
                    out[np.nanmean(stack >= k, axis=0) >= 0.5] = k
            elif f.startswith("refc"):
                out = np.nanmax(stack, axis=0)
            else:
                out = np.nanmean(stack, axis=0)
            save(os.path.join(od, f), out, kind)
            if f.startswith("prob_") and f != "prob_ff.u8":
                save(os.path.join(od, f.replace(".u8", "_max.u8")), np.nanmax(stack, axis=0), kind)
    meta = dict(base)
    meta.update(model=f"REFS ({len(mem)}-member mean)", model_key="refs", members=len(mem), ens=True,
                generated=max(x["generated"] for x in metas))
    json.dump(meta, open(os.path.join(a.out, "meta.json"), "w"))
    for extra in ("reports.json",):
        if os.path.exists(os.path.join(mem[0], extra)):
            shutil.copy(os.path.join(mem[0], extra), os.path.join(a.out, extra))
    print(f"REFS {cyc}: {len(mem)} members → {a.out}")


if __name__ == "__main__":
    main()
