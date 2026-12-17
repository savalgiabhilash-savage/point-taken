"""Paired, noise-aware comparison of two backtest runs (PT-1) on decision metrics (PT-2).

Two runs of backtest.py (each saves its per-player rows as reports/backtest_*.pkl) are compared gameweek by gameweek:
for every metric the difference new - old is taken per GW, and a 90% interval comes from resampling the GWs (bootstrap).
Pairing by GW removes the week-to-week swings both runs share (a blank week is low for both), so small real gains show.

Metrics per GW (decisions first; RMSE is kept as a safety check):
  captain       actual points of the top predicted player (single count)
  vs_crowd      captain minus the most-owned player's points (the crowd's likely captain)
  best_xi       actual points of the predicted best legal XI (1 GK, 3+ DEF, 2+ MID, 1+ FWD), captain counted twice
  top20         average actual points of the top-20 predicted
  churn         share of this GW's top-20 that wasn't in last GW's (lower = steadier picks)
  rmse          root-mean-square error over all player rows

    python -m fpl_worker.compare reports/backtest_rules-v9_2026-12-12.pkl reports/backtest_<new>.pkl
"""

from __future__ import annotations

import argparse
import math

import numpy as np
import pandas as pd

from . import fpl_history

TOP_K = 20
N_BOOT = 2000
# A change passes when the 90% interval for these is above zero (or for churn/rmse, below) and nothing else gets
# clearly worse. Kill criteria (TODO.md): a gain of at least 1 pt per GW in best_xi to count as a model win.
GATES = {"best_xi": +1, "captain": +1, "top20": +1, "vs_crowd": +1, "rmse": -1, "churn": -1}


def _ownership(seasons) -> pd.DataFrame:
    rows = []
    for s in seasons:
        df = fpl_history.load_season(s)
        rows.append(df.groupby(["element", "round"], as_index=False)["selected"].first().assign(season=s))
    return pd.concat(rows, ignore_index=True)


def _best_xi(g: pd.DataFrame) -> float:
    """Greedy best legal XI by prediction: the best GK, the minimum per outfield position, then the best of the rest."""
    g = g.sort_values("pred", ascending=False)
    gk = g[g["pos"] == "GK"].head(1)
    out = g[g["pos"] != "GK"]
    need = pd.concat([out[out["pos"] == p].head(n) for p, n in (("DEF", 3), ("MID", 2), ("FWD", 1))])
    rest = out.drop(need.index).head(10 - len(need))
    xi = pd.concat([gk, need, rest])
    cap = xi.sort_values("pred", ascending=False).iloc[0]
    return float(xi["actual"].sum() + cap["actual"])


def per_gw(rows: pd.DataFrame, own: pd.DataFrame) -> pd.DataFrame:
    rows = rows.merge(own, on=["season", "element", "round"], how="left")
    out = []
    prev_top: dict[str, set] = {}
    for (s, r), g in rows.groupby(["season", "round"], sort=True):
        top = g.nlargest(TOP_K, "pred")
        crowd = g.loc[g["selected"].fillna(0).idxmax()]
        cap = top.iloc[0]
        ids = set(top["element"])
        churn = (1 - len(ids & prev_top[s]) / TOP_K) if s in prev_top else float("nan")
        prev_top[s] = ids
        out.append({"season": s, "round": r, "captain": cap["actual"], "vs_crowd": cap["actual"] - crowd["actual"],
                    "best_xi": _best_xi(g), "top20": top["actual"].mean(), "churn": churn,
                    "sse": ((g["pred"] - g["actual"]) ** 2).sum(), "n": len(g)})
    return pd.DataFrame(out)


def compare(old: pd.DataFrame, new: pd.DataFrame, seed: int = 0) -> pd.DataFrame:
    keys = ["season", "round"]
    both = old.merge(new, on=keys, suffixes=("_old", "_new"))
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(both), size=(N_BOOT, len(both)))
    res = []
    for m in ("best_xi", "captain", "vs_crowd", "top20", "churn", "rmse"):
        if m == "rmse":  # per-GW pairs of squared errors; RMSE over the resampled weeks
            so, sn, n = both["sse_old"].to_numpy(), both["sse_new"].to_numpy(), both["n_old"].to_numpy()
            point = math.sqrt(sn.sum() / n.sum()) - math.sqrt(so.sum() / n.sum())
            boot = np.sqrt(sn[idx].sum(1) / n[idx].sum(1)) - np.sqrt(so[idx].sum(1) / n[idx].sum(1))
            o, nw = math.sqrt(so.sum() / n.sum()), math.sqrt(sn.sum() / n.sum())
        else:
            d = (both[f"{m}_new"] - both[f"{m}_old"]).to_numpy()
            ok = ~np.isnan(d)
            d = np.where(ok, d, 0.0)
            point = d[ok].mean()
            boot = (d[idx] * ok[idx]).sum(1) / np.maximum(ok[idx].sum(1), 1)
            o, nw = both[f"{m}_old"].mean(), both[f"{m}_new"].mean()
        lo, hi = np.percentile(boot, [5, 95])
        better = GATES[m] * lo > 0 if GATES[m] > 0 else GATES[m] * hi > 0
        worse = GATES[m] * hi < 0 if GATES[m] > 0 else GATES[m] * lo < 0
        res.append({"metric": m, "old": o, "new": nw, "diff": point, "lo90": lo, "hi90": hi,
                    "verdict": "better" if better else "worse" if worse else "within noise"})
    return pd.DataFrame(res)


def load_rows(path: str) -> pd.DataFrame:
    return pd.read_pickle(path)


def main() -> None:
    ap = argparse.ArgumentParser(description="Paired comparison of two backtest runs (per GW, 90% bootstrap).")
    ap.add_argument("old")
    ap.add_argument("new")
    args = ap.parse_args()
    a, b = load_rows(args.old), load_rows(args.new)
    own = _ownership(sorted(set(a["season"]) | set(b["season"])))
    res = compare(per_gw(a, own), per_gw(b, own))
    print(res.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
