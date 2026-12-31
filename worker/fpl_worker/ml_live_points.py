"""Live signals into ML, step 3: does the better start chance give better points? (LLM council 2027-01-01)

Step 2 showed a small logistic model (out-of-sample ML start chance + predicted line-ups, news, FPL flags) predicts
starts 3.9% better. Points are the real gate. For each test gameweek k (GW8-18) the logistic model learns from GW6..k-1
only, then the rules model's points (the season replay, no live signals) are rescaled by how much the new start chance
differs from the rules model's own:  points x r^a,  r = new start chance / rules start chance.
Variants: a = 1 (full), a = 0.5 (half, as ml-v1 uses), cut-only (r capped at 1), cut-only half.
Scored on actual points over the players the app projected each week: RMSE, top-20 average, captain (top pick's
points, before doubling). The live app's own number (all live layers, different base) is shown for reference.

    python -m fpl_worker.ml_live_points reports/ml/live_<season>_<date>.pkl
"""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from dotenv import load_dotenv

from fpl_worker import db
from fpl_worker.ml_live_test import (FIRST_LIVE, FIRST_TEST, LIVE_X, REPORTS, SEASON, live_rule, logit_fit,
                                     logit_predict, prep)

TOP = 20


def glm_oos(df: pd.DataFrame) -> pd.Series:
    """Start chance from the logistic model, each week learned only from earlier weeks."""
    out = pd.Series(np.nan, index=df.index)
    for k in range(FIRST_TEST, int(df["gw"].max()) + 1):
        tr, te = df[(df["gw"] >= FIRST_LIVE) & (df["gw"] < k)], df["gw"] == k
        b = logit_fit(tr[LIVE_X].to_numpy(float), tr["y"].to_numpy(float))
        out[te] = logit_predict(b, df.loc[te, LIVE_X].to_numpy(float))
    return out


def measures(g: pd.DataFrame, col: str) -> dict:
    s = g.sort_values(col, ascending=False)
    return {"rmse": float(np.sqrt(np.mean((g[col] - g["actual"]) ** 2))),
            "top20": float(s["actual"].head(TOP).mean()), "cap": float(s["actual"].iloc[0])}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("live_pkl", type=Path)
    args = ap.parse_args()
    load_dotenv()
    live = pd.read_pickle(args.live_pkl)
    base = pd.read_pickle(REPORTS / f"oos_start_{SEASON}.pkl")
    df = live.merge(base, on=["gw", "player_id"], how="inner").merge(live_rule(db.get_client()),
                                                                    on=["gw", "player_id"], how="left")
    df = prep(df).reset_index(drop=True)
    df["p_new"] = glm_oos(df)
    df = df[df["p_new"].notna() & df["live_xp"].notna()].copy()  # test weeks, players the app projected
    r = (df["p_new"] / df["p_start"].clip(lower=0.02)).clip(upper=3.0)
    cols = {"rules": df["pred"], "full": df["pred"] * r, "half": df["pred"] * r ** 0.5,
            "cut": df["pred"] * r.clip(upper=1), "cut_half": df["pred"] * r.clip(upper=1) ** 0.5, "live app": df["live_xp"]}
    for c, v in cols.items():
        df[c] = v
    per = pd.DataFrame([{"gw": k, **{f"{c}:{m}": v for c in cols for m, v in measures(g, c).items()}}
                        for k, g in df.groupby("gw")])
    mean = per.drop(columns="gw").mean()
    pooled_rmse = {c: float(np.sqrt(np.mean((df[c] - df["actual"]) ** 2))) for c in cols}
    names = {"rules": "Rules (replay, no live)", "full": "Rules × r", "half": "Rules × r^0.5", "cut": "Rules × min(r,1)",
             "cut_half": "Rules × min(r,1)^0.5", "live app": "Live app (reference)"}
    out = [f"# Live signals into ML, step 3: start chance into points ({date.today()})", "",
           f"{len(df):,} player-gameweeks, GW{FIRST_TEST}–{int(df['gw'].max())}, players the app projected. "
           "Start chance from the logistic model learned on earlier weeks only.", "",
           "| Model | RMSE | Top-20 avg | Captain (before doubling) | RMSE weeks better than rules |", "|---|---|---|---|---|"]
    for c in cols:
        better = int((per[f"{c}:rmse"] < per["rules:rmse"]).sum())
        out.append(f"| {names[c]} | {pooled_rmse[c]:.4f} | {mean[f'{c}:top20']:.3f} | {mean[f'{c}:cap']:.2f} | "
                   f"{better}/{len(per) if c != 'rules' else '–'} |")
    out += ["", "## Per gameweek (RMSE / top-20)", "", "| GW | " + " | ".join(names[c] for c in cols) + " |",
            "|---" * (len(cols) + 1) + "|"]
    for d in per.to_dict("records"):
        out.append(f"| {int(d['gw'])} | " + " | ".join(f"{d[f'{c}:rmse']:.3f} / {d[f'{c}:top20']:.2f}" for c in cols) + " |")
    md = "\n".join(out) + "\n"
    (REPORTS / f"live_points_test_{date.today()}.md").write_text(md, encoding="utf-8")
    print(md)


if __name__ == "__main__":
    main()
