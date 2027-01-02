"""Factor weights + calibration (2027-01-02): every factor is considered, each gets a fitted weight (tiny if it barely
helps), and the final number is calibrated so it matches actual points on average.

The owner's rule: no factor is simply dropped for "not passing the replay"; instead its weight is whatever makes the
prediction most accurate, which can be close to zero. How the weights are found (all on actual points only):

  1. Calibration, per position: actual points vs the rules number is not a straight line (the rules model under-predicts
     players in the 0.5-3 range, mostly uncertain starters, and slightly over-predicts the top). An isotonic curve
     (only ever goes up, so it never reorders players within a position) maps the rules number to the average actual
     points of players with that number.
  2. Factor weights: what is left (actual - calibrated) is fitted as  calibrated x sum_k w_k * z_k,  where z_k is factor
     k standardised (0 = average, 1 = one standard deviation above). So w_k reads as "this factor one SD above average
     changes the player's points by w_k x 100 %". Ridge regression shrinks every weight towards 0, so a factor only
     gets weight in proportion to how consistently it helps; its strength (alpha) is picked on earlier seasons only.
  3. Forward in time: season S is scored with curves and weights fitted only on seasons before S.

    uv run --group ml python -m fpl_worker.weights reports/ml/train_<table>.pkl [--tag NAME]
"""

from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression

from fpl_worker.ml_train import features, picks, rmse

REPORTS = Path("reports") / "ml"
ALPHAS = (1.0, 10.0, 100.0, 1000.0, 10000.0)
POSITIONS = ("GK", "DEF", "MID", "FWD")


def calibrate_fit(tr: pd.DataFrame) -> dict:
    curves = {}
    for p in POSITIONS:
        g = tr[tr["pos"] == p]
        curves[p] = IsotonicRegression(y_min=0.0, out_of_bounds="clip").fit(g["pred"], g["actual"])
    return curves


def calibrate(curves: dict, df: pd.DataFrame) -> np.ndarray:
    out = np.zeros(len(df))
    for p, c in curves.items():
        m = (df["pos"] == p).to_numpy()
        if m.any():
            out[m] = c.predict(df.loc[m, "pred"])
    return out


def design(df: pd.DataFrame, cal: np.ndarray, feats: list[str], stats: dict) -> np.ndarray:
    z = (df[feats] - stats["mean"]) / stats["std"]
    return z.fillna(0.0).clip(-5, 5).to_numpy() * cal[:, None]


def ridge(X: np.ndarray, y: np.ndarray, alpha: float) -> np.ndarray:
    return np.linalg.solve(X.T @ X + alpha * np.eye(X.shape[1]), X.T @ y)


def fit(tr: pd.DataFrame, feats: list[str]) -> dict:
    """Calibration curves + factor weights from `tr`; alpha chosen by leaving out each earlier season in turn."""
    stats = {"mean": tr[feats].mean(), "std": tr[feats].std().replace(0, 1).fillna(1)}
    seasons = sorted(tr["season"].unique())
    best, best_err = ALPHAS[-1], float("inf")
    if len(seasons) > 1:
        for a in ALPHAS:
            err = []
            for s in seasons[1:]:  # forward folds inside the training seasons
                a_tr, a_te = tr[tr["season"] < s], tr[tr["season"] == s]
                c = calibrate_fit(a_tr)
                cal_tr, cal_te = calibrate(c, a_tr), calibrate(c, a_te)
                w = ridge(design(a_tr, cal_tr, feats, stats), a_tr["actual"].to_numpy() - cal_tr, a)
                p = np.clip(cal_te + design(a_te, cal_te, feats, stats) @ w, 0, None)
                err.append(((p - a_te["actual"].to_numpy()) ** 2).mean())
            if np.mean(err) < best_err:
                best, best_err = a, float(np.mean(err))
    curves = calibrate_fit(tr)
    cal = calibrate(curves, tr)
    w = ridge(design(tr, cal, feats, stats), tr["actual"].to_numpy() - cal, best)
    return {"curves": curves, "stats": stats, "w": w, "alpha": best, "feats": feats}


def predict(m: dict, df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    cal = calibrate(m["curves"], df)
    return cal, np.clip(cal + design(df, cal, m["feats"], m["stats"]) @ m["w"], 0, None)


def run(t: pd.DataFrame) -> tuple[pd.DataFrame, dict, pd.DataFrame]:
    feats = [f for f in features(t) if f not in ("pred",)]
    seasons = sorted(t["season"].unique())
    out, ws = [], {}
    for s in seasons[1:]:
        tr, te = t[t["season"] < s], t[t["season"] == s].copy()
        m = fit(tr, feats)
        te["pred_cal"], te["pred_w"] = predict(m, te)
        ws[s] = pd.Series(m["w"], index=feats)
        out.append(te)
        print(f"  {s}: alpha {m['alpha']:g}, trained on {len(tr):,} rows")
    res = pd.concat(out, ignore_index=True)
    scores = {}
    for scope, g in list(res.groupby("season")) + [("all", res)]:
        scores[scope] = {name: {"rmse": round(rmse(g[c], g["actual"]), 4),
                                "bias": round(float(g[c].mean() / g["actual"].mean()), 3), **picks(g, c)}
                         for c, name in (("pred", "rules"), ("pred_cal", "calibrated"), ("pred_w", "weighted"))}
    return res, scores, pd.DataFrame(ws)


def main() -> None:
    ap = argparse.ArgumentParser(description="Factor weights + calibration, forward in time")
    ap.add_argument("table", type=Path)
    ap.add_argument("--tag", default="weights")
    args = ap.parse_args()
    t = pd.read_pickle(args.table)
    res, scores, ws = run(t)
    REPORTS.mkdir(parents=True, exist_ok=True)
    stem = REPORTS / f"{args.tag}_{date.today().isoformat()}"
    (stem.with_suffix(".json")).write_text(json.dumps(scores, indent=1), encoding="utf-8")
    ws.to_csv(stem.with_suffix(".weights.csv"))
    res[["season", "round", "element", "pos", "pred", "pred_cal", "pred_w", "actual"]].to_pickle(stem.with_suffix(".pkl"))
    for scope, sc in scores.items():
        print(scope, " | ".join(f"{k}: rmse {v['rmse']} bias {v['bias']} top20 {v['top20']} cap {v['captain']}"
                                for k, v in sc.items()))
    last = ws.iloc[:, -1]
    print("\nLargest weights (latest fit, % points per SD):")
    print((last.reindex(last.abs().sort_values(ascending=False).index).head(25) * 100).round(2).to_string())


if __name__ == "__main__":
    main()
