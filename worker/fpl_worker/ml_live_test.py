"""Live signals into ML, step 2: an honest start-chance test (LLM council 2027-01-01).

1. Out-of-sample base. ml-v1's start-chance tree saw every 2026/27 gameweek up to GW18, so its numbers for those weeks
   are in-sample. Here the same tree is retrained once per gameweek k on everything before k (earlier seasons + this
   season's GW1..k-1) and applied to GW k only.
2. Rolling test. For each test gameweek k, the candidates learn from this season's GW6..k-1 only and predict GW k:
     base    the out-of-sample ML start chance, no live signals;
     glm     a logistic model on logit(base) + named / left out of the predicted XI + its confidence + news + FPL
             availability (8 numbers, readable as "being named adds x to the log-odds");
     trees   a shallow tree model starting from the base (init score), same inputs, a few dozen small trees;
   and, where the live app logged a case, the app's own rule (base + learned weight x term) as "live rule".
   Scored on whether he started (Brier: lower is better), per gameweek and pooled.

    python -m fpl_worker.ml_live_test reports/ml/train_<model>.pkl reports/ml/live_<season>_<date>.pkl
"""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from dotenv import load_dotenv

from fpl_worker import db
from fpl_worker.ml_train import EPS, _logit, apply, features, fit

SEASON = "2026-27"
REPORTS = Path("reports") / "ml"
FIRST_LIVE, FIRST_TEST = 6, 8  # live logs start at GW6; each test needs at least two earlier weeks to learn from
LIVE_X = ["lb", "named_yes", "named_no", "lineup_conf", "news_adj", "news_any", "fpl_avail_x"]


def oos_base(t: pd.DataFrame, gws: range) -> pd.DataFrame:
    """Walk-forward ML start chance for this season: retrain on all data before GW k, predict GW k."""
    t = t.copy()
    t["y_start"] = (t["y_starts"] > 0).astype(int)
    feats = features(t)
    out = []
    for k in gws:
        past = (t["season"] < SEASON) | ((t["season"] == SEASON) & (t["round"] < k))
        test = t[(t["season"] == SEASON) & (t["round"] == k)]
        m = fit(t[past], feats, "y_start", "p_start", "binary")
        out.append(pd.DataFrame({"gw": k, "player_id": test["element"].values,
                                 "ml_p_start": apply(m, test, feats, "p_start", "binary")}))
        print(f"  GW{k}: {m.best_iteration} trees, {len(test)} players")
    return pd.concat(out, ignore_index=True)


def live_rule(sb) -> pd.DataFrame:
    """The app's own start chance where a line-up or news rule touched him: base + weight x term (current weights)."""
    w = {r["key"]: float(r["value"]) for r in sb.table("model_params").select("key, value").execute().data}
    fx = pd.DataFrame(db.fetch_all(lambda: sb.table("factor_effect_log").select("gw, player_id, factor, base, term")
                                   .in_("factor", ["lineup", "lineup_out"]), "gw", "player_id", "factor"))
    named = pd.DataFrame(db.fetch_all(lambda: sb.table("predicted_lineups").select("gw, player_id, predicted"),
                                      "gw", "player_id"))
    fx = fx.merge(named, on=["gw", "player_id"], how="left")
    key = np.where(fx["predicted"] == False, "lineup_out_weight", "lineup_weight")  # noqa: E712
    fx["live_p"] = np.clip(fx["base"].astype(float) + [w.get(k, w.get("lineup_weight", 0)) for k in key]
                           * fx["term"].astype(float), 0, 1)
    return fx.groupby(["gw", "player_id"], as_index=False)["live_p"].mean()


def prep(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["y"] = (df["y_starts"] > 0).astype(int)
    df["base"] = df["ml_p_start"].clip(EPS, 1 - EPS)
    df["lb"] = _logit(df["base"].values)
    df["named_yes"] = (df["named"] == True).astype(float)  # noqa: E712
    df["named_no"] = (df["named"] == False).astype(float)  # noqa: E712
    df["lineup_conf"] = df["lineup_conf"].fillna(0.0) * (df["named_yes"] + df["named_no"])
    df["news_any"] = df["news_adj"].notna().astype(float)
    df["news_adj"] = df["news_adj"].fillna(0.0)
    df["fpl_avail_x"] = df["fpl_avail"].fillna(1.0)
    return df


def logit_fit(X: np.ndarray, y: np.ndarray, l2: float = 1.0, iters: int = 50) -> np.ndarray:
    """Logistic regression by Newton steps with a small L2 penalty (not on the intercept). Returns [b0, b1..]."""
    X1 = np.column_stack([np.ones(len(X)), X])
    b = np.zeros(X1.shape[1])
    pen = np.full(X1.shape[1], l2)
    pen[0] = 0.0
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X1 @ b))
        g = X1.T @ (p - y) + pen * b
        H = (X1 * (p * (1 - p))[:, None]).T @ X1 + np.diag(pen)
        step = np.linalg.solve(H, g)
        b -= step
        if np.abs(step).max() < 1e-8:
            break
    return b


def logit_predict(b: np.ndarray, X: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-(b[0] + X @ b[1:])))


def brier(p, y) -> float:
    return float(np.mean((np.asarray(p) - np.asarray(y)) ** 2))


def rolling(df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for k in range(FIRST_TEST, int(df["gw"].max()) + 1):
        tr, te = df[(df["gw"] >= FIRST_LIVE) & (df["gw"] < k)], df[df["gw"] == k]
        if te.empty:
            continue
        glm = logit_fit(tr[LIVE_X].to_numpy(float), tr["y"].to_numpy(float))
        p_glm = logit_predict(glm, te[LIVE_X].to_numpy(float))
        x = [c for c in LIVE_X if c != "lb"]
        m = lgb.train({"objective": "binary", "learning_rate": 0.05, "num_leaves": 4, "min_data_in_leaf": 80,
                       "lambda_l2": 10.0, "verbose": -1, "seed": 7},
                      lgb.Dataset(tr[x], tr["y"], init_score=tr["lb"]), num_boost_round=40)
        p_tree = 1 / (1 + np.exp(-(m.predict(te[x], raw_score=True) + te["lb"])))
        sub = te["live_p"].notna()
        rows.append({"gw": k, "n": len(te), "base": brier(te["base"], te["y"]), "glm": brier(p_glm, te["y"]),
                     "trees": brier(p_tree, te["y"]), "n_live": int(sub.sum()),
                     "live_rule": brier(te.loc[sub, "live_p"], te.loc[sub, "y"]) if sub.any() else np.nan,
                     "base_on_live": brier(te.loc[sub, "base"], te.loc[sub, "y"]) if sub.any() else np.nan,
                     "glm_on_live": brier(p_glm[sub.values], te.loc[sub, "y"]) if sub.any() else np.nan,
                     "coef": dict(zip(["intercept", *LIVE_X], np.round(glm, 3).tolist()))})
    return pd.DataFrame(rows)


def report(r: pd.DataFrame, n_rows: int) -> str:
    w = r["n"]
    pooled = {c: float(np.average(r[c], weights=w)) for c in ("base", "glm", "trees")}
    lv = r[r["n_live"] > 0]
    pl = {c: float(np.average(lv[c], weights=lv["n_live"])) for c in ("live_rule", "base_on_live", "glm_on_live")}
    out = [f"# Live signals into ML, step 2: start-chance rolling test ({date.today()})", "",
           f"{n_rows:,} player-gameweeks of {SEASON}. Each test week is predicted by models that learned only from "
           f"GW{FIRST_LIVE} to the week before. Brier score on 'did he start' (lower is better).", "",
           "| GW | Players | Base (ML, no live) | GLM + live | Trees + live | Live-rule cases | Live rule | GLM on those |",
           "|---|---|---|---|---|---|---|---|"]
    for x in r.itertuples():
        out.append(f"| {x.gw} | {x.n} | {x.base:.4f} | {x.glm:.4f} | {x.trees:.4f} | {x.n_live} | "
                   f"{x.live_rule:.4f} | {x.glm_on_live:.4f} |" if x.n_live else
                   f"| {x.gw} | {x.n} | {x.base:.4f} | {x.glm:.4f} | {x.trees:.4f} | 0 | – | – |")
    out += ["", f"**Pooled, all players:** base {pooled['base']:.4f}, GLM {pooled['glm']:.4f} "
            f"({100 * (pooled['glm'] / pooled['base'] - 1):+.1f}%), trees {pooled['trees']:.4f} "
            f"({100 * (pooled['trees'] / pooled['base'] - 1):+.1f}%).",
            f"**Pooled, where the live rule logged a case ({int(lv['n_live'].sum()):,}):** live rule {pl['live_rule']:.4f}, "
            f"base {pl['base_on_live']:.4f}, GLM {pl['glm_on_live']:.4f} ({100 * (pl['glm_on_live'] / pl['live_rule'] - 1):+.1f}% vs live rule).",
            "", f"Last GLM (trained GW{FIRST_LIVE}–{int(r['gw'].max()) - 1}): {r.iloc[-1]['coef']}", ""]
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("train_pkl", type=Path)
    ap.add_argument("live_pkl", type=Path)
    args = ap.parse_args()
    load_dotenv()
    t = pd.read_pickle(args.train_pkl)
    live = pd.read_pickle(args.live_pkl)
    REPORTS.mkdir(parents=True, exist_ok=True)
    cache = REPORTS / f"oos_start_{SEASON}.pkl"
    if cache.exists():
        base = pd.read_pickle(cache)
    else:
        base = oos_base(t, range(FIRST_LIVE, int(live["gw"].max()) + 1))
        base.to_pickle(cache)
    df = live.merge(base, on=["gw", "player_id"], how="inner").merge(live_rule(db.get_client()),
                                                                    on=["gw", "player_id"], how="left")
    df = prep(df)
    r = rolling(df)
    md = report(r, len(df))
    (REPORTS / f"live_start_test_{date.today()}.md").write_text(md, encoding="utf-8")
    print(md)


if __name__ == "__main__":
    main()
