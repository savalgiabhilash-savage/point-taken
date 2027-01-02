"""ML training table (P0 of the machine-learning plan, LLM council 2026-12-31).

One row per player per gameweek for the backtest seasons, holding:
  * the rules model's prediction and its parts (from a backtest .pkl run after 2026-12-31, which saves them);
  * point-in-time features: only what was known before that gameweek's deadline;
  * targets: actual points, minutes, starts and the actual scoring parts (goals, assists, clean sheet, bonus ...).

The later phases (P1 start-chance trees, P2 per-component trees, P3 a small neural net) learn the rules model's
LEFTOVER error from this table, so every number stays "rules value + an ML adjustment, with reasons".

Point-in-time rule. For gameweek g a feature may use:
  * any outcome of rounds before g (minutes, xG, points ...);
  * round g's pre-deadline facts only: price, ownership, net transfers, home/away, opponent, kick-off time,
    number of fixtures (the backtest treats price and the crowd the same way);
  * last season's totals (by FPL's stable player `code`).
`leak_check()` proves it: for sampled gameweeks it rebuilds the features from data cut off at g (round g's outcomes
blanked) and asserts they equal the full-data features.

    python -m fpl_worker.ml_features REPORT.pkl            # build reports/ml/train_<model>.pkl and run the checks
"""

from __future__ import annotations

import argparse
import random
from pathlib import Path

import numpy as np
import pandas as pd

from fpl_worker import fpl_history, ml_extra

EXTRA = True  # add every factor from the 2027-01-02 factor list (ml_extra.py)

REPORTS = Path("reports") / "ml"

# Outcomes of a player's gameweek (summed over a double gameweek). Never a feature for the same gameweek.
OUTCOMES = ("minutes", "starts", "total_points", "expected_goals", "expected_assists", "expected_goals_conceded",
            "goals_scored", "assists", "clean_sheets", "goals_conceded", "bonus", "bps", "saves", "yellow_cards",
            "red_cards", "own_goals", "penalties_missed", "penalties_saved", "influence", "creativity", "threat",
            "ict_index", "defensive_contribution", "team_xg_on", "team_fx_xg")
# Known before the deadline of the gameweek itself.
PRE_DEADLINE = ("value", "selected", "transfers_balance", "transfers_in", "transfers_out")
# Rolling windows (in the player's own gameweeks) for each rolled stat.
WINDOWS = (1, 3, 5, 10)
ROLLED = ("minutes", "starts", "total_points", "expected_goals", "expected_assists", "goals_scored", "assists",
          "bonus", "bps", "threat", "creativity", "influence", "saves", "defensive_contribution", "clean_sheets",
          "expected_goals_conceded", "yellow_cards", "team_xg_on")


def _num(df: pd.DataFrame, cols) -> pd.DataFrame:
    for c in cols:
        if c not in df:
            df[c] = 0.0
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    return df


def season_gw_table(season: str) -> pd.DataFrame:
    """Per player per gameweek (double gameweeks summed), with team, opponent and fixture context."""
    df = fpl_history.load_season(season)  # adds code, pos, team_xg_on, team_fx_xg; xG stand-ins before 2022/23
    df = _num(df, OUTCOMES + PRE_DEADLINE + ("team_h_score", "team_a_score"))
    df["kickoff"] = pd.to_datetime(df["kickoff_time"], utc=True, errors="coerce")
    # Team id for each row: the dataset gives a team name (2022/23 on); map it to the season's team ids.
    tm = fpl_history.teams(season).rename(columns={"id": "team_id", "name": "team"})
    df = df.merge(tm, on="team", how="left")
    # Team-fixture table: xG and goals for / against, from both sides of each fixture.
    tf = (df.groupby(["fixture", "team_id"], as_index=False)
          .agg(round=("round", "first"), kickoff=("kickoff", "first"), xg_for=("expected_goals", "sum"),
               was_home=("was_home", "first"), opp=("opponent_team", "first"),
               h=("team_h_score", "first"), a=("team_a_score", "first")))
    tf["goals_for"] = np.where(tf["was_home"], tf["h"], tf["a"])
    tf["goals_against"] = np.where(tf["was_home"], tf["a"], tf["h"])
    tf = tf.merge(tf[["fixture", "team_id", "xg_for"]].rename(columns={"team_id": "opp", "xg_for": "xg_against"}),
                  on=["fixture", "opp"], how="left")
    keep = ["element", "code", "pos", "round", "team_id", "opponent_team", "was_home", "kickoff", "fixture"]
    agg = {c: "sum" for c in OUTCOMES}
    agg.update({c: "first" for c in PRE_DEADLINE})
    agg.update({"code": "first", "pos": "first", "team_id": "first", "opponent_team": "first", "was_home": "first",
                "kickoff": "min", "fixture": "size"})
    pg = df[keep + list(OUTCOMES) + list(PRE_DEADLINE)].groupby(["element", "round"], as_index=False).agg(agg)
    pg = pg.rename(columns={"fixture": "n_fixtures"})
    pg["season"] = season
    return pg, tf


def team_features(tf: pd.DataFrame) -> pd.DataFrame:
    """Per team per round: rolling xG / goals for and against from fixtures of EARLIER ROUNDS only, plus rest days.

    Ordered by round, not kick-off: a rearranged match keeps its original round, so ordering by kick-off could let a
    game played after round g's deadline count as "before" g (the leak check caught exactly that)."""
    tf = tf.sort_values(["team_id", "round", "kickoff"]).copy()
    g = tf.groupby("team_id")
    stats = ("xg_for", "xg_against", "goals_for", "goals_against")
    for c in stats:
        for w in (5, 10):
            tf[f"roll_{c}_{w}"] = g[c].transform(lambda s, w=w: s.rolling(w, min_periods=1).mean())
    by_kick = tf.sort_values(["team_id", "kickoff"])
    k = by_kick.groupby("team_id")["kickoff"]
    by_kick["team_rest_days"] = (by_kick["kickoff"] - k.shift(1)).dt.total_seconds() / 86400.0
    # Days to the club's NEXT fixture (the fixture list is published in advance): congestion / rotation risk.
    by_kick["team_next_days"] = (k.shift(-1) - by_kick["kickoff"]).dt.total_seconds() / 86400.0
    tf = tf.join(by_kick[["team_rest_days", "team_next_days"]])
    # Value after each team's last fixture of a round, then moved to the NEXT round the team plays in.
    last = tf.groupby(["team_id", "round"], as_index=False).last()
    roll = [f"roll_{c}_{w}" for c in stats for w in (5, 10)]
    shifted = last.groupby("team_id")[roll].shift(1)
    out = last[["team_id", "round"]].copy()
    for c in roll:
        out["team_" + c[5:]] = shifted[c]
    # Rest / next days: the first fixture of the round (a double gameweek keeps the first one's context).
    first = tf.groupby(["team_id", "round"], as_index=False)[["team_rest_days", "team_next_days"]].first()
    return out.merge(first, on=["team_id", "round"], how="left")


def player_features(pg: pd.DataFrame, last: dict) -> pd.DataFrame:
    """Rolling form from the player's EARLIER gameweeks (shift(1) before every window) and last-season totals."""
    pg = pg.sort_values(["element", "round"]).copy()
    g = pg.groupby("element")
    feats = {}
    for c in ROLLED:
        prev = g[c].shift(1)
        for w in WINDOWS:
            feats[f"{c}_r{w}"] = prev.groupby(pg["element"]).transform(lambda s, w=w: s.rolling(w, min_periods=1).mean())
        feats[f"{c}_season"] = prev.groupby(pg["element"]).transform(lambda s: s.expanding().mean())
    f = pd.DataFrame(feats, index=pg.index)
    # Minutes pattern: last game taken off early, unused sub, games since he last played.
    lm = g["minutes"].shift(1)
    ls = g["starts"].shift(1)
    f["last_subbed_early"] = ((ls > 0) & (lm < 60)).astype(float)
    f["last_unused"] = (lm == 0).astype(float)
    played = (pg["minutes"] > 0).astype(int)
    grp = played.groupby(pg["element"]).cumsum()
    f["gws_since_played"] = (pg.groupby(["element", grp]).cumcount()).where(grp > 0, np.nan)
    f["gws_since_played"] = f["gws_since_played"].groupby(pg["element"]).shift(1)
    f["season_gws_seen"] = g.cumcount()
    # Role shares over the last 5 / 10 GWs: his xG and xA as a share of what his team made while he played.
    for w in (5, 10):
        on = f[f"team_xg_on_r{w}"].replace(0, np.nan)
        f[f"xg_share_r{w}"] = f[f"expected_goals_r{w}"] / on
        f[f"xa_share_r{w}"] = f[f"expected_assists_r{w}"] / on
    # Price and the crowd at the deadline (pre-deadline facts of this GW).
    f["price"] = pg["value"] / 10.0
    first_price = g["value"].transform("first")
    f["price_change_season"] = (pg["value"] - first_price) / 10.0
    managers = pg.groupby("round")["selected"].transform("sum") / 15.0
    f["ownership"] = pg["selected"] / managers.replace(0, np.nan)
    f["net_transfers_share"] = pg["transfers_balance"] / managers.replace(0, np.nan)
    f["n_fixtures"] = pg["n_fixtures"]
    f["was_home"] = pg["was_home"].astype(float)
    f["round"] = pg["round"]
    for p in ("GK", "DEF", "MID", "FWD"):
        f[f"pos_{p}"] = (pg["pos"] == p).astype(float)
    # Last season by stable code: minutes, starts and per-90 rates.
    ls_ = pd.DataFrame([{"code": int(k), **v} for k, v in last.items()]) if last else pd.DataFrame(columns=["code"])
    if len(ls_):
        ls_ = ls_.rename(columns={c: f"last_{c}" for c in ls_.columns if c != "code"})
        m = pg[["code"]].merge(ls_, on="code", how="left")
        mins = pd.to_numeric(m.get("last_minutes"), errors="coerce")
        f["last_minutes"] = mins.values
        for c in ("xg", "xa", "bonus", "yellow_cards"):
            col = pd.to_numeric(m.get(f"last_{c}"), errors="coerce")
            f[f"last_{c}90"] = (col / mins.replace(0, np.nan) * 90.0).values
    f.insert(0, "element", pg["element"].values)
    return f


def season_features(season: str, cutoff: int | None = None) -> pd.DataFrame:
    """All features for one season. With cutoff=g, data after round g is dropped and round g's outcomes are blanked:
    the leak check compares that with the full build."""
    pg, tf = season_gw_table(season)
    if cutoff is not None:
        pg = pg[pg["round"] <= cutoff].copy()
        pg.loc[pg["round"] == cutoff, list(OUTCOMES)] = np.nan
        # Future fixtures stay (the fixture list and kick-off times are published in advance); their results go.
        tf = tf.copy()
        tf.loc[tf["round"] >= cutoff, ["xg_for", "xg_against", "goals_for", "goals_against", "h", "a"]] = np.nan
    prev = fpl_history.prev_season(season)
    try:
        last = fpl_history.last_season_profiles(fpl_history.load_season(prev))
    except Exception:  # no previous season cached
        last = {}
    f = player_features(pg, last)
    f["team_id"] = pg["team_id"].values
    f["opponent_team"] = pg["opponent_team"].values
    tfe = team_features(tf)
    f = f.merge(tfe, on=["team_id", "round"], how="left")
    opp = tfe.rename(columns={"team_id": "opponent_team", **{c: "opp_" + c[5:] for c in tfe.columns if c.startswith("team_") and c != "team_id"}})
    f = f.merge(opp, on=["opponent_team", "round"], how="left")
    if EXTRA:
        f = f.merge(ml_extra.extra_features(season, pg, tf), on=["element", "round"], how="left")
    f["season"] = season
    return f


def targets(season: str) -> pd.DataFrame:
    pg, _ = season_gw_table(season)
    t = pg[["element", "round", "minutes", "starts", "total_points", "goals_scored", "assists", "clean_sheets",
            "goals_conceded", "bonus", "saves", "yellow_cards", "defensive_contribution"]].copy()
    return t.rename(columns={c: "y_" + c for c in t.columns if c not in ("element", "round")})


def build(pkl: Path) -> pd.DataFrame:
    bt = pd.read_pickle(pkl)
    parts = [c for c in bt.columns if c.startswith("x_") and c.endswith("_pts")]
    if not parts:
        raise SystemExit(f"{pkl} has no prediction parts: rerun the backtest (it saves them from 2026-12-31).")
    out = []
    for s in sorted(bt["season"].unique()):
        print(f"Features for {s} ...")
        f = season_features(s).merge(targets(s), on=["element", "round"], how="left")
        out.append(bt[bt["season"] == s].merge(f, on=["season", "element", "round"], how="left"))
    return pd.concat(out, ignore_index=True)


def leak_check(seasons: list[str], n: int = 12, seed: int = 7) -> None:
    """Rebuild features from data cut off at g (round g's outcomes blanked) and compare with the full build."""
    rnd = random.Random(seed)
    for s in seasons:
        full = season_features(s)
        rounds = sorted(full["round"].unique())
        for g in rnd.sample(rounds[1:], min(n, len(rounds) - 1)):
            cut = season_features(s, cutoff=int(g))
            a = full[full["round"] == g].set_index("element").sort_index()
            b = cut[cut["round"] == g].set_index("element").sort_index()
            cols = [c for c in a.select_dtypes("number").columns if c in b.columns]
            a, b = a.loc[b.index, cols].astype(float), b[cols].astype(float)
            bad = [c for c in cols if not np.allclose(a[c].fillna(-999), b[c].fillna(-999), atol=1e-9)]
            if bad:
                raise AssertionError(f"LEAK in {s} GW{g}: {bad[:8]}")
        print(f"  leak check {s}: {min(n, len(rounds) - 1)} gameweeks identical with data cut at the deadline")


def main() -> None:
    ap = argparse.ArgumentParser(description="Build the ML training table from a backtest .pkl")
    ap.add_argument("pkl", type=Path)
    ap.add_argument("--no-leak-check", action="store_true")
    args = ap.parse_args()
    t = build(args.pkl)
    feat = [c for c in t.columns if c not in ("season", "element", "round", "pos") and not c.startswith("y_")
            and c not in ("actual", "minutes", "starts", "bonus", "xP")]
    rmse = float(np.sqrt(((t["pred"] - t["actual"]) ** 2).mean()))
    joined = t["y_total_points"].notna().mean()
    agree = float((t.loc[t["y_total_points"].notna(), "y_total_points"] == t.loc[t["y_total_points"].notna(), "actual"]).mean())
    print(f"\nRows {len(t):,} · features {len(feat)} · joined to targets {joined:.1%} · target = backtest actual {agree:.1%}")
    print(f"Rules model RMSE on the table: {rmse:.3f} (backtest report should say the same)")
    if not args.no_leak_check:
        leak_check(sorted(t["season"].unique()))
    REPORTS.mkdir(parents=True, exist_ok=True)
    out = REPORTS / f"train_{args.pkl.stem.replace('backtest_', '')}.pkl"
    t.to_pickle(out)
    print(f"Saved {out}")


if __name__ == "__main__":
    main()
