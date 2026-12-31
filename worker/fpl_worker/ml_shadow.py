"""ML plan P5: the shadow test. ml-v1 runs beside the live model each gameweek, users never see it, and it is scored on
actual points (LLM council 2026-12-31: nothing goes live until it wins out of sample).

The ml-v1 models are trained ONCE on every gameweek up to GW18 of 2026/27 and then frozen (worker/models/ml-v1), so
each later gameweek is a true forward test. Before each deadline (deadline.yml):
  1. the season in progress is rebuilt from the FPL API and its unplayed fixtures are added (fpl_history.EXTRA_ROWS),
     so the season replay (backtest.predict_gw) projects the next gameweek exactly as it replays a past one: that is the
     rules number ml-v1 starts from, without the live-only layers (news, predicted line-ups, set pieces ...);
  2. the same point-in-time features as training (ml_features.season_features) are built for that gameweek;
  3. ml-v1's number is stored in ml_shadow (migration 0052) next to the rules number.
After the gameweek, `score` compares ml-v1 with the live number and the core number (prediction_log) on the players the
app projects: RMSE, top-20 average and captain points, per gameweek and in total.

    python -m fpl_worker.ml_shadow train reports/ml/train_<model>.pkl   # once: fit and save the frozen models
    python -m fpl_worker.ml_shadow log [--dry-run]                      # before each deadline
    python -m fpl_worker.ml_shadow score                                # after a gameweek
"""

from __future__ import annotations

import argparse
import json
import math
from datetime import date, datetime
from pathlib import Path

import httpx
import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

from fpl_worker import backtest, db, fpl_history, ml_features, model, team_model
from fpl_worker.ml_train import (COMPONENTS, EPS, add_bases, apply, apply_mlp, features, fit, fit_mlp, p2_points,
                                 v1_points)

VERSION = "ml-v1"
BUNDLE = Path(__file__).resolve().parent.parent / "models" / VERSION
TREES = {"p_start": ("y_start", "p_start", "binary"), "p_60": ("y_60", "p_60", "binary"),
         **{name: (y, "_b", "poisson") for name, y, _ in COMPONENTS},
         "leftover": ("actual", "pred", "regression")}
FPL = "https://fantasy.premierleague.com/api/"
TOP_K = 20


# --- train once ---------------------------------------------------------------------------------------------------

def train(table: Path) -> None:
    """Fit every ml-v1 part on the whole training table (all seasons up to the last finished gameweek) and save it."""
    t = pd.read_pickle(table)
    t["y_start"] = (t["y_starts"] > 0).astype(int)
    t["y_60"] = (t["y_minutes"] >= 60).astype(int)
    add_bases(t)
    feats = features(t)
    BUNDLE.mkdir(parents=True, exist_ok=True)
    for name, (y, base, objective) in TREES.items():
        tr = t
        if base == "_b":
            b = dict((n, col) for n, _, col in COMPONENTS)[name]
            tr = t.assign(_b=t[b].clip(lower=EPS))
            if name == "cs":
                tr = tr[tr["pos"] != "FWD"]
        m = fit(tr, feats, y, base, objective)
        m.save_model(str(BUNDLE / f"{name}.txt"), num_iteration=m.best_iteration)
        print(f"  {name}: {m.best_iteration} trees")
    joblib.dump(fit_mlp(t, feats), BUNDLE / "mlp.joblib", compress=3)
    last = t[t["season"] == t["season"].max()]["round"].max()
    meta = {"version": VERSION, "base_model": model.MODEL_VERSION, "trained": date.today().isoformat(),
            "rows": len(t), "seasons": sorted(t["season"].unique()), "through": f"{t['season'].max()} GW{int(last)}",
            "features": feats}
    (BUNDLE / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print(f"Saved {BUNDLE} ({len(t):,} rows, {len(feats)} features, through {meta['through']})")


def load_bundle() -> dict:
    meta = json.loads((BUNDLE / "meta.json").read_text(encoding="utf-8"))
    b = {name: lgb.Booster(model_file=str(BUNDLE / f"{name}.txt")) for name in TREES}
    b["mlp"] = joblib.load(BUNDLE / "mlp.joblib")
    b["meta"] = meta
    if meta["base_model"] != model.MODEL_VERSION:
        print(f"  WARNING: {VERSION} was trained on {meta['base_model']}'s numbers, the model is now "
              f"{model.MODEL_VERSION}: retrain before trusting the shadow scores")
    return b


def predict(b: dict, t: pd.DataFrame) -> pd.DataFrame:
    """ml-v1's numbers for rows shaped like the training table (rules prediction + parts + features)."""
    t = t.copy()
    add_bases(t)
    feats = b["meta"]["features"]
    for c in feats:
        if c not in t:
            t[c] = np.nan
    t["ml_p_start"] = apply(b["p_start"], t, feats, "p_start", "binary")
    t["ml_p_60"] = apply(b["p_60"], t, feats, "p_60", "binary")
    comp = {}
    for name, _, base in COMPONENTS:
        tb = t.assign(_b=t[base].clip(lower=EPS))
        keep = (t["pos"] != "FWD") if name == "cs" else pd.Series(True, index=t.index)
        comp[name] = pd.Series(0.0, index=t.index)
        if keep.any():
            comp[name][keep] = apply(b[name], tb[keep], feats, "_b", "poisson")
    t["pred_p2"] = p2_points(t, comp)
    t["pred_res"] = np.clip(apply(b["leftover"], t, feats, "pred", "regression"), 0.0, None)
    t["pred_nn"] = np.clip(apply_mlp(b["mlp"], t, feats), 0.0, None)
    t["pred_v1"] = v1_points(t)
    return t


# --- log before each deadline -------------------------------------------------------------------------------------

def upcoming_rows(bs: dict, fixtures: list[dict]) -> pd.DataFrame:
    """One raw row per player per unplayed fixture, in the dataset's shape. Outcomes stay empty; price, ownership and
    this window's net transfers are the deadline's (bootstrap), as the replay reads them for a past gameweek."""
    team_name = {t["id"]: t["name"] for t in bs["teams"]}
    pos = {t["id"]: t["singular_name_short"] for t in bs["element_types"]}
    total = bs.get("total_players") or 0
    by_team: dict[int, list[dict]] = {}
    for e in bs["elements"]:
        if pos.get(e["element_type"]) in fpl_history.POSITIONS:
            by_team.setdefault(e["team"], []).append(e)
    rows = []
    for f in fixtures:
        if f["finished_provisional"] or f["event"] is None:
            continue
        for side, opp, home in (("team_h", "team_a", True), ("team_a", "team_h", False)):
            for e in by_team.get(f[side], []):
                rows.append({"element": e["id"], "fixture": f["id"], "opponent_team": f[opp], "was_home": home,
                             "kickoff_time": f["kickoff_time"], "round": f["event"], "GW": f["event"],
                             "value": e["now_cost"], "selected": round(float(e["selected_by_percent"]) / 100 * total),
                             "transfers_in": e["transfers_in_event"], "transfers_out": e["transfers_out_event"],
                             "transfers_balance": e["transfers_in_event"] - e["transfers_out_event"],
                             "name": e["web_name"], "position": pos[e["element_type"]], "team": team_name[f[side]],
                             "xP": None})
    return pd.DataFrame(rows)


def log(dry_run: bool = False) -> pd.DataFrame:
    with httpx.Client(timeout=30, headers={"User-Agent": "Mozilla/5.0"}) as c:
        bs = c.get(FPL + "bootstrap-static/").json()
        fixtures = c.get(FPL + "fixtures/").json()
    nxt = next((e for e in bs["events"] if e["is_next"]), None)
    if nxt is None:
        print("No next gameweek: nothing to log")
        return pd.DataFrame()
    g = int(nxt["id"])
    season = fpl_history.season_of(datetime.fromisoformat(bs["events"][0]["deadline_time"].replace("Z", "+00:00")).year)
    b = load_bundle()
    print(f"{VERSION} shadow for {season} GW{g} (frozen models, trained through {b['meta']['through']})")
    fpl_history.build_current_season(season)
    fpl_history.EXTRA_ROWS[season] = upcoming_rows(bs, fixtures)
    try:
        df, team_list, profiles, base, tm = backtest.season_setup(season)
        tm["odds"].update(team_model.upcoming_odds([t["name"] for t in team_list]))
        res = backtest.predict_gw(df, g, season, team_list, profiles, base, tm)
        res["season"] = season
        f = ml_features.season_features(season)
    finally:
        fpl_history.EXTRA_ROWS.pop(season, None)
    t = predict(b, res.merge(f[f["round"] == g], on=["season", "element", "round"], how="left"))
    print(f"  {len(t)} players · mean rules {t['pred'].mean():.2f} · mean {VERSION} {t['pred_v1'].mean():.2f}")
    top = t.sort_values("pred_v1", ascending=False).head(10)
    for r in top.itertuples():
        print(f"    {r.element:>4} {r.pos:<3} rules {r.pred:5.2f}  {VERSION} {r.pred_v1:5.2f}  "
              f"start {r.p_start:.2f} -> {r.ml_p_start:.2f}")
    if dry_run:
        print("  dry run: not stored")
        return t
    rows = [{"gw": g, "player_id": int(r.element), "model_version": VERSION, "rules_xp": round(float(r.pred), 3),
             "ml_xp": round(float(r.pred_v1), 3), "p_start": round(float(r.p_start), 3),
             "ml_p_start": round(float(r.ml_p_start), 3)} for r in t.itertuples()]
    db.upsert(db.get_client(), "ml_shadow", rows, on_conflict="gw,player_id,model_version")
    print(f"  stored {len(rows)} rows in ml_shadow")
    return t


# --- score after each gameweek ------------------------------------------------------------------------------------

def _measures(rows: list[dict], key) -> dict:
    top = sorted(rows, key=lambda r: (-key(r), r["player_id"]))
    err = [key(r) - r["actual"] for r in rows]
    return {"rmse": round(math.sqrt(sum(e * e for e in err) / len(err)), 3),
            "top20": round(sum(r["actual"] for r in top[:TOP_K]) / TOP_K, 2), "captain": top[0]["actual"]}


NUMBERS = (("live", "live"), ("core", "core"), ("rules", "rules"), (VERSION, "ml"))


def score() -> dict:
    """ml-v1 against the live, core and replay-rules numbers on the players the app projected, on actual points."""
    sb = db.get_client()
    shadow = db.fetch_all(lambda: sb.table("ml_shadow").select("gw, player_id, rules_xp, ml_xp")
                          .eq("model_version", VERSION), "gw", "player_id")
    by = {(r["gw"], r["player_id"]): r for r in shadow}
    weeks = {}
    for g in sorted({r["gw"] for r in shadow}):
        logs = db.fetch_all(lambda: sb.table("prediction_log").select("gw, player_id, predicted_xp, actual_pts, lab")
                            .eq("gw", g).eq("scored", True), "player_id")
        rows = []
        for r in logs:
            s = by.get((g, r["player_id"]))
            core = (r.get("lab") or {}).get("core_xp")
            if s is None or r["actual_pts"] is None or core is None:
                continue
            rows.append({"player_id": r["player_id"], "actual": float(r["actual_pts"]),
                         "live": float(r["predicted_xp"] or 0), "core": float(core),
                         "rules": float(s["rules_xp"]), "ml": float(s["ml_xp"])})
        if rows:
            weeks[g] = {"n": len(rows), **{name: _measures(rows, lambda r, k=k: r[k]) for name, k in NUMBERS}}
    if not weeks:
        print("No scored shadow gameweeks yet")
        return {}
    tot = {name: {m: round(sum(w[name][m] for w in weeks.values()) / len(weeks), 3) for m in ("rmse", "top20", "captain")}
           for name, _ in NUMBERS}
    L = [f"# {VERSION} shadow test ({len(weeks)} gameweek{'s' * (len(weeks) != 1)})", "",
         "Frozen models trained through 2026-27 GW18; each later gameweek is out of sample. Players the app projected, "
         "scored on actual points. live = what users saw; core = live without news, line-ups and set pieces; "
         "rules = the season replay's number that ml-v1 starts from.", "",
         "| GW | n | RMSE live / core / rules / ml-v1 | Top-20 live / core / rules / ml-v1 | Captain live / core / rules / ml-v1 |",
         "|---|---|---|---|---|"]
    for g, w in list(weeks.items()) + [("mean", {"n": "", **tot})]:
        L.append(f"| {g} | {w['n']} | " + " | ".join(" / ".join(str(w[name][m]) for name, _ in NUMBERS)
                                                  for m in ("rmse", "top20", "captain")) + " |")
    md = "\n".join(L) + "\n"
    print(md)
    out = Path("reports") / "ml"
    out.mkdir(parents=True, exist_ok=True)
    (out / f"shadow_{date.today().isoformat()}.md").write_text(md, encoding="utf-8")
    return {"weeks": weeks, "mean": tot}


def main() -> None:
    ap = argparse.ArgumentParser(description="ML plan P5: the ml-v1 shadow test")
    sub = ap.add_subparsers(dest="cmd", required=True)
    tr = sub.add_parser("train")
    tr.add_argument("table", type=Path)
    lg = sub.add_parser("log")
    lg.add_argument("--dry-run", action="store_true")
    sub.add_parser("score")
    args = ap.parse_args()
    if args.cmd == "train":
        train(args.table)
    elif args.cmd == "log":
        log(args.dry_run)
    else:
        score()


if __name__ == "__main__":
    main()
