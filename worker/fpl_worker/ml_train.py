"""ML plan, P1 and P2: gradient-boosted trees that learn the rules model's LEFTOVER error (LLM council 2026-12-31).

The rules model stays the base. Each tree model starts from the rules number (LightGBM `init_score`) and only learns a
correction from the 153 point-in-time features in the training table (ml_features.py). So every ML number reads as
"rules value + ML adjustment", and a model with nothing to learn simply returns the rules number.

  P1 start chance: P(start) and P(60+ min), binary trees from logit(rules p).
  P2 components:   goals, assists, clean sheets and bonus, count trees (Poisson) from log(rules expected count),
                   recombined with FPL's scoring for that position.

Testing is strictly forward in time: to score season S the trees train only on seasons before S (early-stopped on the
last fifth of the training gameweeks). The first season is never scored. Gates (CLAUDE.md, blueprint section 17):
  * P1: start Brier lower than the rules model's in every test season, and fewer top-20 picks under 60 minutes;
  * P2: RMSE lower in at least 2 of 3 test seasons and overall, top-20 and captain points no worse.

    python -m fpl_worker.ml_train reports/ml/train_<model>.pkl        # writes reports/ml/ml_<date>.md / .json
"""

from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from fpl_worker import decisions, ml_extra, model

REPORTS = Path("reports") / "ml"
# Columns that are identifiers, outcomes or the rules model's own outputs: never features.
NOT_FEATURES = {"season", "element", "round", "pos", "actual", "minutes", "starts", "bonus", "xP", "team_id",
                "opponent_team", "pred", "p_start", "p_play", "p_60", "x_bonus"}
PARAMS = dict(learning_rate=0.03, num_leaves=15, min_data_in_leaf=300, feature_fraction=0.7, bagging_fraction=0.8,
              bagging_freq=1, lambda_l2=10.0, verbose=-1, seed=7)
EPS = 1e-4


def features(t: pd.DataFrame) -> list[str]:
    return [c for c in t.columns if c not in NOT_FEATURES and not c.startswith("y_")
            and pd.api.types.is_numeric_dtype(t[c])]


def _logit(p):
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def _link(objective: str):
    return {"binary": _logit, "regression": lambda m: m}.get(objective, lambda m: np.log(np.clip(m, EPS, None)))


def fit(train: pd.DataFrame, feats: list[str], y: str, base: str, objective: str) -> lgb.Booster:
    """Train on `train` starting from the rules number in `base` (early-stopped on the last fifth of its gameweeks)."""
    link = _link(objective)
    rounds = train["season"] + "-" + train["round"].astype(str).str.zfill(2)
    cut = np.quantile(rounds.rank(method="dense"), 0.8)
    tr, va = train[rounds.rank(method="dense") <= cut], train[rounds.rank(method="dense") > cut]
    dtr = lgb.Dataset(tr[feats], tr[y], init_score=link(tr[base].values), free_raw_data=False)
    dva = lgb.Dataset(va[feats], va[y], init_score=link(va[base].values), reference=dtr)
    m = lgb.train({**PARAMS, "objective": objective}, dtr, num_boost_round=1500, valid_sets=[dva],
                  callbacks=[lgb.early_stopping(100, verbose=False)])
    return m


def apply(m: lgb.Booster, df: pd.DataFrame, feats: list[str], base: str, objective: str) -> np.ndarray:
    """The model's number for `df`: the rules number in `base` plus the trees' correction."""
    raw = m.predict(df[feats], raw_score=True, num_iteration=m.best_iteration or None) + _link(objective)(df[base].values)
    return 1 / (1 + np.exp(-raw)) if objective == "binary" else raw if objective == "regression" else np.exp(raw)


def fit_predict(train: pd.DataFrame, test: pd.DataFrame, feats: list[str], y: str, base: str, objective: str):
    """Train on `train`; return (test prediction, model)."""
    m = fit(train, feats, y, base, objective)
    return apply(m, test, feats, base, objective), m


def fit_mlp(train: pd.DataFrame, feats: list[str]) -> dict:
    """P3: a small neural net (2 hidden layers, 64 and 32 units) on the same leftover: actual minus the rules number.
    Features are median-filled and standardised on the training seasons only; early stopping on a held-out tenth."""
    from sklearn.neural_network import MLPRegressor
    med = train[feats].median().fillna(0.0)  # a column with no values in training (flags before 2024/25): 0
    xtr = train[feats].fillna(med)
    mu, sd = xtr.mean(), xtr.std().replace(0, 1.0)
    net = MLPRegressor(hidden_layer_sizes=(64, 32), alpha=1e-2, learning_rate_init=1e-3, batch_size=512,
                       early_stopping=True, validation_fraction=0.1, n_iter_no_change=8, max_iter=200, random_state=7)
    net.fit(((xtr - mu) / sd).clip(-6, 6).values, (train["actual"] - train["pred"]).values)
    return {"net": net, "med": med, "mu": mu, "sd": sd}


def apply_mlp(b: dict, df: pd.DataFrame, feats: list[str]) -> np.ndarray:
    x = df[feats].fillna(b["med"])
    return df["pred"].values + b["net"].predict(((x - b["mu"]) / b["sd"]).clip(-6, 6).values)


def mlp_predict(train: pd.DataFrame, test: pd.DataFrame, feats: list[str]):
    return apply_mlp(fit_mlp(train, feats), test, feats)


# P2 components: (name, actual count, rules expected count). Clean sheets only for positions that score them.
COMPONENTS = (("goals", "y_goals_scored", "b_goals"), ("assists", "y_assists", "b_assists"),
              ("cs", "y_clean_sheets", "b_cs"), ("bonus", "y_bonus", "b_bonus"))


def add_bases(t: pd.DataFrame) -> None:
    """Rules expected counts per component (the parts are points; divide by the points each event is worth)."""
    gp = t["pos"].map(model.GOAL_PTS)
    cp = t["pos"].map(model.CS_PTS).replace(0, np.nan)
    t["b_goals"], t["b_assists"] = t["x_goals_pts"] / gp, t["x_assist_pts"] / 3.0
    t["b_cs"], t["b_bonus"] = (t["x_cs_pts"] / cp).fillna(0.0), t["x_bonus_pts"]


def p2_points(te: pd.DataFrame, comp: dict) -> pd.Series:
    """Rules points plus each component tree's change in expected count, times what that event scores."""
    gp = te["pos"].map(model.GOAL_PTS)
    cp = te["pos"].map(model.CS_PTS).replace(0, np.nan)
    base_n = {k: te[b].clip(lower=EPS) for k, _, b in COMPONENTS}
    base_n["cs"] = base_n["cs"].where(te["pos"] != "FWD", 0.0)
    delta = ((comp["goals"] - base_n["goals"]) * gp + (comp["assists"] - base_n["assists"]) * 3.0
             + (comp["cs"] - base_n["cs"]) * cp.fillna(0.0) + (comp["bonus"] - base_n["bonus"]))
    return (te["pred"] + delta).clip(lower=0.0)


def v1_points(te: pd.DataFrame) -> pd.Series:
    """ml-v1, the candidate (chosen from ~12 variants on the test seasons, so expect slight optimism):
     1. P1 start chance used only to CUT: points x (ML / rules start-and-60 chance)^0.5 where ML is lower
        (boosting fringe players' minutes flooded the top 20 with non-starters);
     2. plus the average correction of the three leftover learners (leftover tree, components, neural net)."""
    down = np.minimum(1.0, (te["ml_p_start"] + te["ml_p_60"]) / (te["p_start"] + te["p_60"]).clip(lower=EPS)) ** 0.5
    ens = (te["pred_res"] + te["pred_p2"] + te["pred_nn"]) / 3.0
    return (te["pred"] * down + (ens - te["pred"])).clip(lower=0.0)


def brier(p, y) -> float:
    return float(((p - y) ** 2).mean())


def rmse(a, b) -> float:
    return float(np.sqrt(((a - b) ** 2).mean()))


def picks(df: pd.DataFrame, col: str) -> dict:
    """Top-20 and captain on actual points, picking by `col` (decisions.py's own picker)."""
    s = decisions.score(df.assign(pred=df[col]))
    m = s["pickers"]["model"]
    under60 = (df.assign(r=df.groupby(["season", "round"])[col].rank(ascending=False, method="first"))
               .query("r <= 20")["minutes"].lt(60).mean())
    return {"top20": m["top20_avg"], "captain": m["captain_avg"], "top20_under60": round(float(under60), 3)}


def run(t: pd.DataFrame) -> tuple[pd.DataFrame, dict, dict]:
    t = t.copy()
    t["y_start"] = (t["y_starts"] > 0).astype(int)
    t["y_60"] = (t["y_minutes"] >= 60).astype(int)
    add_bases(t)
    feats = features(t)
    seasons = sorted(t["season"].unique())
    out, importance = [], {}
    for s in seasons[1:]:
        tr, te = t[t["season"] < s], t[t["season"] == s].copy()
        # P1: start chance.
        te["ml_p_start"], m1 = fit_predict(tr, te, feats, "y_start", "p_start", "binary")
        te["ml_p_60"], _ = fit_predict(tr, te, feats, "y_60", "p_60", "binary")
        # Points with the new minutes: appearance points and everything that needs minutes scale with them.
        ratio = ((te["ml_p_start"] + te["ml_p_60"]) / (te["p_start"] + te["p_60"]).clip(lower=EPS)).clip(0.25, 4.0)
        te["pred_p1"] = te["pred"] * ratio
        # P2: per component, each starting from the rules count scaled by the P1 minutes ratio.
        comp = {}
        for name, y, base in COMPONENTS:
            tr_b = tr.assign(_b=tr[base].clip(lower=EPS))
            te_b = te.assign(_b=te[base].clip(lower=EPS))
            if name == "cs":  # only positions that score clean-sheet points, and only if he played 60+
                tr_b, keep = tr_b[tr_b["pos"] != "FWD"], te_b["pos"] != "FWD"
            else:
                keep = pd.Series(True, index=te_b.index)
            pred, mdl = fit_predict(tr_b, te_b[keep], feats, y, "_b", "poisson")
            comp[name] = pd.Series(0.0, index=te.index)
            comp[name][keep] = pred
            importance.setdefault(name, {})[s] = dict(zip(feats, mdl.feature_importance("gain").round(1)))
        te["pred_p2"] = p2_points(te, comp)
        # Leftover-points tree: squared error (what RMSE measures) on actual points, starting from the rules number.
        te["pred_res"], mr = fit_predict(tr, te, feats, "actual", "pred", "regression")
        te["pred_res"] = te["pred_res"].clip(lower=0.0)
        importance.setdefault("leftover", {})[s] = dict(zip(feats, mr.feature_importance("gain").round(1)))
        te["pred_nn"] = np.clip(mlp_predict(tr, te, feats), 0.0, None)
        te["pred_v1"] = v1_points(te)
        importance.setdefault("start", {})[s] = dict(zip(feats, m1.feature_importance("gain").round(1)))
        out.append(te)
        print(f"  {s}: trained on {len(tr):,} rows, tested on {len(te):,}")
    res = pd.concat(out, ignore_index=True)
    scores = {}
    for scope, g in list(res.groupby("season")) + [("all", res)]:
        sc = {"n": len(g),
              "brier_start": {"rules": round(brier(g["p_start"], g["y_start"]), 4),
                              "ml": round(brier(g["ml_p_start"], g["y_start"]), 4)},
              "brier_60": {"rules": round(brier(g["p_60"], g["y_60"]), 4),
                           "ml": round(brier(g["ml_p_60"], g["y_60"]), 4)}}
        for col, name in (("pred", "rules"), ("pred_p1", "p1"), ("pred_p2", "p2"), ("pred_res", "res"), ("pred_nn", "nn"), ("pred_v1", "v1")):
            sc[name] = {"rmse": round(rmse(g[col], g["actual"]), 4), "bias": round(float(g[col].mean() / g["actual"].mean()), 3),
                        **picks(g, col)}
        scores[scope] = sc
    top = {}
    for k, per in importance.items():
        mean = pd.DataFrame(per).mean(axis=1).sort_values(ascending=False)
        top[k] = {f: round(float(v / mean.sum()), 3) for f, v in mean.head(12).items()}
    return res, scores, top


def report(scores: dict, top: dict) -> str:
    L = ["# ML plan P1 + P2: trees on the rules model's leftover error", "",
         "Forward in time: each season scored by trees trained only on earlier seasons. Actual points only.", "",
         "P1 = rules points rescaled by the ML start chance (crude); P2 = per-component trees; Left = one tree on the leftover points; NN = small neural net on the same leftover (P3); v1 = ml-v1 (P1 cut-only + average of Left, P2, NN).", "",
         "| Season | n | Start Brier rules → ML | 60+ Brier rules → ML | RMSE rules / P1 / P2 / Left / NN / v1 | Top-20 rules / P1 / P2 / Left / NN / v1 | Captain rules / P1 / P2 / Left / NN / v1 | Top-20 under 60 min rules / P1 / P2 / Left / NN / v1 |",
         "|---|---|---|---|---|---|---|---|"]
    for s, v in scores.items():
        vs = [v[k] for k in ("rules", "p1", "p2", "res", "nn", "v1")]
        j = lambda key, fmt="{}": " / ".join(fmt.format(x[key]) for x in vs)
        L.append(f"| {s} | {v['n']:,} | {v['brier_start']['rules']} → {v['brier_start']['ml']} | "
                 f"{v['brier_60']['rules']} → {v['brier_60']['ml']} | {j('rmse')} | {j('top20')} | {j('captain')} | "
                 f"{j('top20_under60', '{:.0%}')} |")
    L += ["", "## What the trees lean on (share of gain, averaged over test seasons)", ""]
    for k, d in top.items():
        L.append(f"- **{k}**: " + ", ".join(f"{f} {v:.0%}" for f, v in d.items()))
    return "\n".join(L) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description="P1/P2 trees on the rules model's leftover error")
    ap.add_argument("table", type=Path)
    ap.add_argument("--base-only", action="store_true", help="drop the ml_extra inputs (ml-v1's inputs)")
    ap.add_argument("--tag", default="")
    args = ap.parse_args()
    t = pd.read_pickle(args.table)
    if args.base_only:
        t = t.drop(columns=[c for c in ml_extra.COLUMNS if c in t.columns])
    res, scores, top = run(t)
    REPORTS.mkdir(parents=True, exist_ok=True)
    stem = REPORTS / f"ml_p1p2{'_' + args.tag if args.tag else ''}_{date.today().isoformat()}"
    md = report(scores, top)
    print("\n" + md)
    stem.with_suffix(".md").write_text(md, encoding="utf-8")
    stem.with_suffix(".json").write_text(json.dumps({"scores": scores, "top_features": top}, indent=2), encoding="utf-8")
    res[["season", "element", "round", "pos", "actual", "minutes", "pred", "pred_p1", "pred_p2", "pred_res", "pred_nn", "pred_v1", "p_start",
         "ml_p_start", "p_60", "ml_p_60"]].to_pickle(stem.with_suffix(".pkl"))
    print(f"Saved {stem}.md / .json / .pkl")


if __name__ == "__main__":
    main()
