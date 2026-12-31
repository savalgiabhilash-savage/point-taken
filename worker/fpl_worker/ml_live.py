"""Live-signal table (step 1 of the live-signals ML plan, LLM council 2027-01-01).

The live-only signals (predicted line-ups, news, FPL availability flags, penalty / set-piece duty, scorer and assist
odds) have no history before this season, so ml-v1 can't learn them. This builds one row per player per gameweek of
the current season with:
  * the replay base (rules model without live signals, from the ML training table): prediction, start chance, parts;
  * the RAW live signals as logged before that deadline (never the adjusted terms: their formulas changed in-season);
  * the outcomes (started, minutes, goals, assists, points).
Later steps fit small per-component models on it (start chance first), tested week by week.

    python -m fpl_worker.ml_live reports/ml/train_rules-v10_p0parts5_2026-12-31.pkl
"""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from dotenv import load_dotenv

from fpl_worker import db

SEASON = "2026-27"
REPORTS = Path("reports") / "ml"
BASE_COLS = ("round", "element", "pos", "team_id", "pred", "p_start", "p_60", "exp_minutes", "x_goals_pts",
             "x_assist_pts", "actual", "y_starts", "y_minutes", "y_goals_scored", "y_assists")


def _df(sb, table: str, cols: str, *keys: str) -> pd.DataFrame:
    return pd.DataFrame(db.fetch_all(lambda: sb.table(table).select(cols), *keys))


def build(train_pkl: Path) -> pd.DataFrame:
    t = pd.read_pickle(train_pkl)
    base = t.loc[t["season"] == SEASON, list(BASE_COLS)].rename(columns={"round": "gw", "element": "player_id"})
    sb = db.get_client()

    # Predicted line-ups: named in the XI (True/False); NaN when no line-up was found for his team that week.
    lu = _df(sb, "predicted_lineups", "gw, player_id, team_id, predicted, confidence", "gw", "player_id")
    lu_teams = set(zip(lu["gw"], lu["team_id"]))
    base["lineup_known"] = [(g, tm) in lu_teams for g, tm in zip(base["gw"], base["team_id"])]
    base = base.merge(lu[["gw", "player_id", "predicted", "confidence"]].rename(
        columns={"predicted": "named", "confidence": "lineup_conf"}), on=["gw", "player_id"], how="left")
    # A known line-up that doesn't list him at all = not named.
    base.loc[base["lineup_known"] & base["named"].isna(), "named"] = False

    # News: logged only for players the news touched (start rate, FPL availability, the news adjustment).
    news = _df(sb, "news_effect_log", "gw, player_id, start_rate, fpl_avail, news_adj", "gw", "player_id")
    base = base.merge(news, on=["gw", "player_id"], how="left")

    # Duties: on penalties / set pieces that week (the logged case says he was the taker).
    fx = _df(sb, "factor_effect_log", "gw, player_id, factor", "gw", "player_id", "factor")
    for f in ("penalty", "setpiece"):
        keys = set(zip(fx.loc[fx["factor"] == f, "gw"], fx.loc[fx["factor"] == f, "player_id"]))
        base[f"{f}_taker"] = [(g, p) in keys for g, p in zip(base["gw"], base["player_id"])]
    base["duties_logged"] = base["gw"].isin(set(fx.loc[fx["factor"].isin(["penalty", "setpiece"]), "gw"]))

    # Bookmaker odds: expected goals (and assists from GW19) implied by anytime-scorer prices.
    odds = _df(sb, "player_odds", "gw, player_id, lam_raw, lam_assist_raw", "gw", "player_id")
    odds = odds.groupby(["gw", "player_id"], as_index=False)[["lam_raw", "lam_assist_raw"]].sum(min_count=1)
    base = base.merge(odds.rename(columns={"lam_raw": "odds_goals", "lam_assist_raw": "odds_assists"}),
                      on=["gw", "player_id"], how="left")
    base["odds_logged"] = base["gw"].isin(set(odds["gw"]))

    # The live app's own numbers and the FPL flag (flag from GW16; core from GW19).
    pl = _df(sb, "prediction_log", "gw, player_id, predicted_xp, status, chance", "gw", "player_id")
    base = base.merge(pl.rename(columns={"predicted_xp": "live_xp", "status": "fpl_status", "chance": "fpl_chance"}),
                      on=["gw", "player_id"], how="left")
    return base.sort_values(["gw", "player_id"]).reset_index(drop=True)


def coverage(df: pd.DataFrame) -> str:
    """Markdown: what each signal covers per gameweek, and a first look at the line-up signal."""
    rows = []
    for gw, g in df.groupby("gw"):
        rows.append({"GW": gw, "players": len(g), "line-up known": int(g["lineup_known"].sum()),
                     "news cases": int(g["news_adj"].notna().sum()),
                     "pen takers": int(g["penalty_taker"].sum()), "set-piece takers": int(g["setpiece_taker"].sum()),
                     "scorer odds": int(g["odds_goals"].notna().sum()), "assist odds": int(g["odds_assists"].notna().sum()),
                     "FPL flag": int(g["fpl_status"].notna().sum()), "live xP": int(g["live_xp"].notna().sum())})
    cov = pd.DataFrame(rows)
    out = [f"# Live-signal table, {SEASON} ({date.today()})", "",
           f"{len(df):,} player-gameweeks, GW{df['gw'].min()}–{df['gw'].max()}. Outcomes from the FPL history files; "
           "base = the season replay (rules model with no live signals).", "",
           "| " + " | ".join(cov.columns) + " |", "|" + "---|" * len(cov.columns),
           *("| " + " | ".join(str(v) for v in r) + " |" for r in cov.itertuples(index=False)), ""]
    # First look: does being named move real start rates beyond the base start chance?
    k = df[df["lineup_known"] & (df["p_start"] > 0.05)]
    if len(k):
        out += ["## Line-ups: named vs not, against the base start chance", "",
                "| Named | Cases | Base start chance | Actually started |", "|---|---|---|---|"]
        for named, g in k.groupby(k["named"].astype(bool)):
            out.append(f"| {'yes' if named else 'no'} | {len(g):,} | {g['p_start'].mean():.3f} | {g['y_starts'].clip(0, 1).mean():.3f} |")
        out.append("")
    # Odds: correlation with actual goals beyond the base expected goals.
    o = df[df["odds_goals"].notna()]
    if len(o):
        xg_pts = o["x_goals_pts"]
        out += ["## Scorer odds vs base, against actual goals", "",
                f"{len(o):,} cases. Correlation with goals: base x_goals_pts {np.corrcoef(xg_pts, o['y_goals_scored'])[0, 1]:.3f}, "
                f"odds {np.corrcoef(o['odds_goals'], o['y_goals_scored'])[0, 1]:.3f}.", ""]
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("train_pkl", type=Path, help="ML training table that includes the current season")
    args = ap.parse_args()
    load_dotenv()
    df = build(args.train_pkl)
    REPORTS.mkdir(parents=True, exist_ok=True)
    stem = REPORTS / f"live_{SEASON}_{date.today()}"
    df.to_pickle(stem.with_suffix(".pkl"))
    md = coverage(df)
    stem.with_suffix(".md").write_text(md, encoding="utf-8")
    print(md)
    print(f"\nsaved {stem}.pkl / .md")


if __name__ == "__main__":
    main()
