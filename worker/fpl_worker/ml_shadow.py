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

ml-v2 (2027-01-02) runs beside them: the same recipe trained on the replay that sees FPL flags, set-piece duty and
manager changes (history_extra) with every factor input (ml_extra: referee, weather, table, yellow-card risk ...),
frozen through 2026-27 GW19. At the deadline its base is that replay, with the upcoming round's flags and duties from
bootstrap-static, manager changes from team_context and the Open-Meteo forecast.

From its first deadline run a second candidate runs beside it, ml-live-start (live signals step 3, 2027-01-01): a small logistic model,
frozen on 2026/27 GW6-18, turns ml-v1's start chance + the predicted line-up (named or not, confidence) + news + the
FPL availability flag into a new start chance; the rules number is then scaled by (new / rules start chance)^0.5,
ratio capped at 3. Forward test in step 3: RMSE 2.388 -> 2.359, better in 11/11 weeks, top-20 and captain unchanged.

    python -m fpl_worker.ml_shadow train reports/ml/train_<model>.pkl   # once: fit and save the frozen models
    python -m fpl_worker.ml_shadow train reports/ml/train_<model>.pkl --version ml-v2   # once: ml-v2 (all factors)
    python -m fpl_worker.ml_shadow train-live reports/ml/live_<season>_<date>.pkl  # once: the live start model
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

from fpl_worker import backtest, db, fpl_history, history_extra, ml_features, model, team_model

ml_features.EXTRA = False  # the frozen ml-v1 uses only its saved inputs; skip the ml_extra downloads (weather, flags)
# ml-v1 was frozen on the replay base without the history inputs (history_extra): keep that base for a fair shadow test.
backtest.HIST_FLAGS = backtest.HIST_SETPIECES = backtest.HIST_MANAGER = False
from fpl_worker.ml_train import (COMPONENTS, EPS, add_bases, apply, apply_mlp, features, fit, fit_mlp, p2_points,
                                 v1_points)

VERSION = "ml-v1"
V2 = "ml-v2"
MODELS = Path(__file__).resolve().parent.parent / "models"
BUNDLE = MODELS / VERSION
TREES = {"p_start": ("y_start", "p_start", "binary"), "p_60": ("y_60", "p_60", "binary"),
         **{name: (y, "_b", "poisson") for name, y, _ in COMPONENTS},
         "leftover": ("actual", "pred", "regression")}
FPL = "https://fantasy.premierleague.com/api/"
TOP_K = 20
LIVE_VERSION = "ml-live-start"
LIVE_COEF = BUNDLE / "live_start.json"
LIVE_STRENGTH, LIVE_CAP = 0.5, 3.0  # points x (new / rules start chance)^0.5, ratio capped at 3 (step 3's winner)


# --- train once ---------------------------------------------------------------------------------------------------

def train(table: Path, version: str = VERSION) -> None:
    """Fit every part of `version` on the whole training table (all seasons up to the last finished gameweek) and save
    it. ml-v1 drops the ml_extra inputs (its recipe); ml-v2 keeps them."""
    t = pd.read_pickle(table)
    if version == VERSION:
        from fpl_worker import ml_extra
        t = t.drop(columns=[c for c in ml_extra.COLUMNS if c in t.columns])
    bundle = MODELS / version
    t["y_start"] = (t["y_starts"] > 0).astype(int)
    t["y_60"] = (t["y_minutes"] >= 60).astype(int)
    add_bases(t)
    feats = features(t)
    bundle.mkdir(parents=True, exist_ok=True)
    for name, (y, base, objective) in TREES.items():
        tr = t
        if base == "_b":
            b = dict((n, col) for n, _, col in COMPONENTS)[name]
            tr = t.assign(_b=t[b].clip(lower=EPS))
            if name == "cs":
                tr = tr[tr["pos"] != "FWD"]
        m = fit(tr, feats, y, base, objective)
        m.save_model(str(bundle / f"{name}.txt"), num_iteration=m.best_iteration)
        print(f"  {name}: {m.best_iteration} trees")
    joblib.dump(fit_mlp(t, feats), bundle / "mlp.joblib", compress=3)
    last = t[t["season"] == t["season"].max()]["round"].max()
    meta = {"version": version, "base_model": model.MODEL_VERSION, "trained": date.today().isoformat(),
            "rows": len(t), "seasons": sorted(t["season"].unique()), "through": f"{t['season'].max()} GW{int(last)}",
            "features": feats}
    (bundle / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print(f"Saved {bundle} ({len(t):,} rows, {len(feats)} features, through {meta['through']})")


def load_bundle(version: str = VERSION) -> dict:
    bundle = MODELS / version
    meta = json.loads((bundle / "meta.json").read_text(encoding="utf-8"))
    b = {name: lgb.Booster(model_file=str(bundle / f"{name}.txt")) for name in TREES}
    b["mlp"] = joblib.load(bundle / "mlp.joblib")
    b["meta"] = meta
    if meta["base_model"] != model.MODEL_VERSION:
        print(f"  WARNING: {version} was trained on {meta['base_model']}'s numbers, the model is now "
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


def train_live(live_pkl: Path) -> None:
    """Fit the live start-chance model once on this season's GW6 onwards and freeze its coefficients. The base it
    learns from is the walk-forward start chance (ml_live_test's cache), so, as at the deadline, it never saw the week."""
    from fpl_worker.ml_live_test import FIRST_LIVE, LIVE_X, REPORTS, SEASON, logit_fit, prep
    live = pd.read_pickle(live_pkl)
    base = pd.read_pickle(REPORTS / f"oos_start_{SEASON}.pkl")
    df = prep(live.merge(base, on=["gw", "player_id"], how="inner"))
    df = df[df["gw"] >= FIRST_LIVE]
    coef = logit_fit(df[LIVE_X].to_numpy(float), df["y"].to_numpy(float))
    meta = {"version": LIVE_VERSION, "trained": date.today().isoformat(), "rows": len(df),
            "through": f"{SEASON} GW{int(df['gw'].max())}", "inputs": LIVE_X,
            "coef": dict(zip(["intercept", *LIVE_X], np.round(coef, 5).tolist()))}
    LIVE_COEF.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print(f"Saved {LIVE_COEF} ({len(df):,} rows, through {meta['through']}): {meta['coef']}")


def live_start(t: pd.DataFrame, g: int, team_of: dict[int, int]) -> pd.DataFrame:
    """ml-live-start for GW g: the logged live signals (predicted line-ups, news, FPL flag) into the frozen logistic
    model on top of ml-v1's start chance, then the rules number scaled by the start-chance ratio."""
    from fpl_worker.ml_live_test import LIVE_X, logit_predict, prep
    meta = json.loads(LIVE_COEF.read_text(encoding="utf-8"))
    sb = db.get_client()
    lu = pd.DataFrame(db.fetch_all(lambda: sb.table("predicted_lineups").select("player_id, team_id, predicted, confidence")
                                   .eq("gw", g), "player_id"))
    news = pd.DataFrame(db.fetch_all(lambda: sb.table("news_effect_log").select("player_id, fpl_avail, news_adj")
                                     .eq("gw", g), "player_id"))
    t = t.assign(player_id=t["element"].astype(int), y_starts=0)
    known = set(lu["team_id"]) if len(lu) else set()
    t["lineup_known"] = [team_of.get(p) in known for p in t["player_id"]]
    if len(lu):
        t = t.merge(lu[["player_id", "predicted", "confidence"]].rename(
            columns={"predicted": "named", "confidence": "lineup_conf"}), on="player_id", how="left")
    else:
        t["named"], t["lineup_conf"] = np.nan, np.nan
    t["named"] = t["named"].astype(object)
    t.loc[t["lineup_known"] & t["named"].isna(), "named"] = False  # a known line-up that leaves him out
    t = t.merge(news, on="player_id", how="left") if len(news) else t.assign(fpl_avail=np.nan, news_adj=np.nan)
    t = prep(t)
    c = meta["coef"]
    t["live_p_start"] = logit_predict(np.array([c["intercept"], *(c[x] for x in LIVE_X)]), t[LIVE_X].to_numpy(float))
    r = (t["live_p_start"] / t["p_start"].clip(lower=0.02)).clip(upper=LIVE_CAP)
    t["pred_live"] = t["pred"] * r ** LIVE_STRENGTH
    print(f"  {LIVE_VERSION}: {int(t['lineup_known'].sum())} players with a known line-up, "
          f"{int(t['news_any'].sum())} news cases · mean {t['pred_live'].mean():.2f}")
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
    lv = live_start(t, g, {e["id"]: e["team"] for e in bs["elements"]}) if LIVE_COEF.exists() else None
    t2 = _log_v2(bs, fixtures, season, g) if (MODELS / V2 / "meta.json").exists() else None
    if dry_run:
        print("  dry run: not stored")
        return t
    rows = [{"gw": g, "player_id": int(r.element), "model_version": VERSION, "rules_xp": round(float(r.pred), 3),
             "ml_xp": round(float(r.pred_v1), 3), "p_start": round(float(r.p_start), 3),
             "ml_p_start": round(float(r.ml_p_start), 3)} for r in t.itertuples()]
    if lv is not None:
        rows += [{"gw": g, "player_id": int(r.player_id), "model_version": LIVE_VERSION,
                  "rules_xp": round(float(r.pred), 3), "ml_xp": round(float(r.pred_live), 3),
                  "p_start": round(float(r.p_start), 3), "ml_p_start": round(float(r.live_p_start), 3)}
                 for r in lv.itertuples()]
    if t2 is not None:
        rows += [{"gw": g, "player_id": int(r.element), "model_version": V2, "rules_xp": round(float(r.pred), 3),
                  "ml_xp": round(float(r.pred_v1), 3), "p_start": round(float(r.p_start), 3),
                  "ml_p_start": round(float(r.ml_p_start), 3)} for r in t2.itertuples()]
    db.upsert(db.get_client(), "ml_shadow", rows, on_conflict="gw,player_id,model_version")
    print(f"  stored {len(rows)} rows in ml_shadow")
    return t


def _log_v2(bs: dict, fixtures: list[dict], season: str, g: int) -> pd.DataFrame | None:
    """ml-v2 for GW g: the replay with the history inputs on (the upcoming round's flags and duties from bootstrap,
    manager changes from team_context too), every factor input, then the frozen ml-v2 models. Never blocks ml-v1."""
    try:
        b2 = load_bundle(V2)
        history_extra.LIVE_FLAGS[season] = history_extra.live_flag_rows(bs["elements"], g)
        names = {t["id"]: t["name"] for t in bs["teams"]}
        ctx = db.get_client().table("team_context").select("team_id, manager_changed_at").execute().data or []
        history_extra.LIVE_CHANGES[season] = [(names.get(c["team_id"]), c["manager_changed_at"], 0)
                                              for c in ctx if c.get("manager_changed_at")]
        saved = (backtest.HIST_FLAGS, backtest.HIST_SETPIECES, backtest.HIST_MANAGER, ml_features.EXTRA,
                 dict(model.FACTOR_WEIGHTS))
        backtest.HIST_FLAGS = backtest.HIST_SETPIECES = backtest.HIST_MANAGER = ml_features.EXTRA = True
        model.FACTOR_WEIGHTS.update(backtest.REPLAY_FACTOR_WEIGHTS)  # the replay ml-v2 was trained on
        fpl_history.EXTRA_ROWS[season] = upcoming_rows(bs, fixtures)
        try:
            df, team_list, profiles, base, tm = backtest.season_setup(season)
            tm["odds"].update(team_model.upcoming_odds([t["name"] for t in team_list]))
            res = backtest.predict_gw(df, g, season, team_list, profiles, base, tm)
            res["season"] = season
            f = ml_features.season_features(season)
        finally:
            (backtest.HIST_FLAGS, backtest.HIST_SETPIECES, backtest.HIST_MANAGER, ml_features.EXTRA, fw) = saved
            model.FACTOR_WEIGHTS.clear()
            model.FACTOR_WEIGHTS.update(fw)
            fpl_history.EXTRA_ROWS.pop(season, None)
            history_extra.LIVE_FLAGS.pop(season, None)
            history_extra.LIVE_CHANGES.pop(season, None)
        t2 = predict(b2, res.merge(f[f["round"] == g], on=["season", "element", "round"], how="left"))
        print(f"  {V2} (trained through {b2['meta']['through']}): {len(t2)} players · mean rules {t2['pred'].mean():.2f}"
              f" · mean {V2} {t2['pred_v1'].mean():.2f}")
        for r in t2.sort_values("pred_v1", ascending=False).head(10).itertuples():
            print(f"    {r.element:>4} {r.pos:<3} rules {r.pred:5.2f}  {V2} {r.pred_v1:5.2f}  start {r.p_start:.2f} -> {r.ml_p_start:.2f}")
        return t2
    except Exception as exc:  # noqa: BLE001 — a candidate must never break the ml-v1 log
        print(f"  {V2} skipped: {exc!r}")
        return None


# --- score after each gameweek ------------------------------------------------------------------------------------

def _measures(rows: list[dict], key) -> dict:
    top = sorted(rows, key=lambda r: (-key(r), r["player_id"]))
    err = [key(r) - r["actual"] for r in rows]
    return {"rmse": round(math.sqrt(sum(e * e for e in err) / len(err)), 3),
            "top20": round(sum(r["actual"] for r in top[:TOP_K]) / TOP_K, 2), "captain": top[0]["actual"]}


NUMBERS = (("live", "live"), ("core", "core"), ("rules", "rules"), (VERSION, "ml"), (LIVE_VERSION, "ml_live"),
           (V2, "ml_v2"))


def score() -> dict:
    """ml-v1 and ml-live-start against the live, core and replay-rules numbers on the players the app projected, on
    actual points. Weeks before ml-live-start began are scored on the other four only."""
    sb = db.get_client()
    shadow = db.fetch_all(lambda: sb.table("ml_shadow").select("gw, player_id, rules_xp, ml_xp")
                          .eq("model_version", VERSION), "gw", "player_id")
    by = {(r["gw"], r["player_id"]): r for r in shadow}
    lv = {(r["gw"], r["player_id"]): float(r["ml_xp"]) for r in db.fetch_all(
        lambda: sb.table("ml_shadow").select("gw, player_id, ml_xp").eq("model_version", LIVE_VERSION), "gw", "player_id")}
    v2 = {(r["gw"], r["player_id"]): float(r["ml_xp"]) for r in db.fetch_all(
        lambda: sb.table("ml_shadow").select("gw, player_id, ml_xp").eq("model_version", V2), "gw", "player_id")}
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
                         "rules": float(s["rules_xp"]), "ml": float(s["ml_xp"]),
                         "ml_live": lv.get((g, r["player_id"])), "ml_v2": v2.get((g, r["player_id"]))})
        if rows:
            has = {k: all(r[k] is not None for r in rows) for k in ("ml_live", "ml_v2")}
            weeks[g] = {"n": len(rows), **{name: _measures(rows, lambda r, k=k: r[k]) for name, k in NUMBERS
                                           if has.get(k, True)}}
    if not weeks:
        print("No scored shadow gameweeks yet")
        return {}
    tot = {name: {m: round(sum(w[name][m] for w in weeks.values() if name in w) / sum(name in w for w in weeks.values()), 3)
                  for m in ("rmse", "top20", "captain")}
           for name, _ in NUMBERS if any(name in w for w in weeks.values())}
    L = [f"# {VERSION} shadow test ({len(weeks)} gameweek{'s' * (len(weeks) != 1)})", "",
         "Frozen models trained through 2026-27 GW18; each later gameweek is out of sample. Players the app projected, "
         "scored on actual points. live = what users saw; core = live without news, line-ups and set pieces; "
         "rules = the season replay's number that ml-v1 starts from; ml-live-start = rules scaled by the live "
         "start-chance model; ml-v2 = every factor, on the replay with FPL flags (both from their first deadline run; '–' "
         "before it, and their means cover only their own weeks).", "",
         "| GW | n | RMSE live / core / rules / ml-v1 / ml-live-start / ml-v2 | Top-20 (same order) | Captain (same order) |",
         "|---|---|---|---|---|"]
    for g, w in list(weeks.items()) + [("mean", {"n": "", **tot})]:
        L.append(f"| {g} | {w['n']} | " + " | ".join(" / ".join(str(w[name][m]) if name in w else "–" for name, _ in NUMBERS)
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
    tr.add_argument("--version", default=VERSION, choices=[VERSION, V2])
    tl = sub.add_parser("train-live")
    tl.add_argument("live_pkl", type=Path)
    lg = sub.add_parser("log")
    lg.add_argument("--dry-run", action="store_true")
    sub.add_parser("score")
    args = ap.parse_args()
    if args.cmd == "train":
        train(args.table, args.version)
    elif args.cmd == "train-live":
        train_live(args.live_pkl)
    elif args.cmd == "log":
        log(args.dry_run)
    else:
        score()


if __name__ == "__main__":
    main()
