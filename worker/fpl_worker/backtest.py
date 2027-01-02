"""Backtest harness: replay the xPts model over past seasons and score it against what happened.

Accuracy plan step 0 (blueprint section 17): no model change counts as an improvement unless it
improves these numbers. For every gameweek g of a past season, the model is rebuilt from ONLY what
was known before g's deadline — the previous season's totals plus this season's data up to g-1 —
and its prediction for g is compared with the points actually scored. FPL's own expected points at
the time (`xP` in the dataset) are scored the same way as the benchmark to beat.

It calls the production model functions (minutes_profile, form_model.form_profile, project_fixture, DefCon)
and the team goals model (team_model.fit / blend, with that season's market-average odds from
football-data.co.uk), so any change to model.py / team_model.py is measured automatically.

Data: the public vaastav/Fantasy-Premier-League dataset (per-player, per-fixture rows with FPL's
own xG/xA/xGC, minutes, starts, points and xP), downloaded once and cached under .cache/vaastav.

Known differences from live running (read the results with these in mind):
  * Injury/suspension flags and set-piece orders come from history_extra (FPL snapshots, 2024/25 on; the state
    before each deadline). Earlier seasons have none, so there every player is treated as available and nobody
    as a set-piece taker. The "played" subset (minutes > 0) is also reported.
  * Manager changes come from data/manager_changes.csv (2022/23 on), applied as the live model does.
  * "Last season" comes from the same FPL dataset the live model now reads (fpl_history).
  * Odds are football-data.co.uk's market averages, collected shortly before each round — about the
    same time the live pipeline reads the upcoming round's odds.
  * No calibration multiplier and no World Cup form factor (identity).
  * DefCon points only exist from 2025/26, so earlier seasons project zero DefCon (their rules).
  * The dataset's xP column is broken for 2025/26 (mean 0.34 vs 1.17 actual points; earlier seasons
    track actual closely), so xP is checked per season and dropped where it doesn't line up. The
    head-to-head scope "vs_xP" only covers seasons where the benchmark is valid.

    python -m fpl_worker.backtest                          # 2023-24 .. 2026-27 (season in progress)
    python -m fpl_worker.backtest --refresh-current        # first rebuild 2026-27 from the FPL API
    python -m fpl_worker.backtest --seasons 2025-26 --from-gw 4
    python -m fpl_worker.backtest --ranges                 # also check the simulated ranges (outcomes.py)

--ranges also plays every replayed player-gameweek out SIM_N times with the live simulator (outcomes.sample_fixture,
same inputs as model.py) and checks the ranges the app shows: how often the actual points land inside P10-P90 (an
honest 80% range: ~80%), and whether "chance of k+ points" matches how often k+ happened, for every k. The
simulator's one tuned setting (DAY_VAR) was fitted on 2023-25, so 2025-26 and 2026-27 are out of sample.
"""

from __future__ import annotations

import argparse
import json
import math
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from datetime import datetime

from . import context_model, form_model, fpl_history, model, outcomes, schedules, team_model
from . import decisions, history_extra

CACHE = fpl_history.CACHE
REPORTS = Path(__file__).resolve().parent.parent / "reports"
DEFAULT_SEASONS = ["2023-24", "2024-25", "2025-26", "2026-27"]
# The parts of each prediction (model.project_fixture), kept per player-GW in the .pkl for the ML training table.
PARTS = ("x_appearance_pts", "x_goals_pts", "x_assist_pts", "x_cs_pts", "x_saves_pts", "x_defcon_pts",
         "x_bonus_pts", "x_deductions_pts")  # the last is the season in progress
ELEMENT_TYPE = {"GK": 1, "DEF": 2, "MID": 3, "FWD": 4}
DEFCON_FROM_SEASON = "2025-26"
TOP_K = 20
SIM_N = 1000     # simulated games per player-gameweek in --ranges (the live model uses outcomes.N = 2000)
GE_MAX = 20      # "chance of k+ points" is checked for k = 1..GE_MAX
XP_VALID_RATIO = 0.6
# Live-only inputs replayed from history (history_extra, 2027-01-02). Each can be switched off with --set to measure it.
HIST_FLAGS = True          # FPL status / chance of playing before the deadline (2024/25 on)
HIST_SETPIECES = True      # penalty / corner / free-kick duty (2024/25 on); its weight is model.FACTOR_WEIGHTS
HIST_MANAGER = True        # manager changes (model.py's reset: minutes and form judged on the new manager's games)
MANAGER_PRESEASON = False  # also count summer appointments (live team_context holds in-season changes only)
BACK_INJURED_ONLY = False  # back-from-injury floor only when FPL flagged the absence (injured/doubtful/suspended)
# The live model's learned weights for the duties the replay can now see (model_params, 2027-01-02); the code defaults are 0
# (shadow mode until learned). --set model.FACTOR_WEIGHTS=... overrides.
REPLAY_FACTOR_WEIGHTS = {"penalty": 0.464, "setpiece": 0.371}  # a season's mean xP must be at least 60% of mean actual points to be a usable benchmark

# Data loading lives in fpl_history (shared with the live model); these aliases keep older callers working.
load_season = fpl_history.load_season
teams = fpl_history.teams
_prev = fpl_history.prev_season


def season_odds(season: str, names: list[str]) -> dict:
    """Market expected goals per (home, away) for a season, from football-data.co.uk (cached)."""
    local = CACHE / season / "football_data_E0.csv"
    if not local.exists():
        local.parent.mkdir(parents=True, exist_ok=True)
        a, b = season.split("-")
        team_model.season_odds(f"{a[2:]}{b}").to_csv(local, index=False)
    return team_model.odds_rows(pd.read_csv(local), names)


# --- one gameweek -------------------------------------------------------------

def predict_gw(df: pd.DataFrame, g: int, season: str, team_list: list[dict], profiles: dict,
               base: dict, tm: dict, asof: int | None = None, sim: np.random.Generator | None = None) -> pd.DataFrame:
    """Model predictions for every player-row of GW g, using only rows from GWs before `asof` (default g).
    asof < g projects ahead, as the live optimizer does: odds are then left out (they only exist for the
    next round live)."""
    asof = g if asof is None else asof
    past = df[df["round"] < asof]
    now = df[df["round"] == g]
    id_to_name = {t["fpl_id"]: t["name"] for t in team_list}

    # Team goals model fitted on last season + this season's matches before `asof`, dated at its first kickoff.
    deadline_rows = df[df["round"] == asof] if (df["round"] == asof).any() else now
    ref = min(datetime.fromisoformat(str(k).replace("Z", "+00:00")) for k in deadline_rows["kickoff_time"])
    fitted = [m for m in tm["cur"] if m["round"] < asof]
    strengths = team_model.fit(tm["prev"] + fitted, ref, tm["teams"], tm["promoted"])
    settled = context_model.settled_teams(fitted, [t["name"] for t in team_list]) if context_model.MOTIVATION_DROP else set()

    # This season's per-GW history per player — the same shape the live model builds from event/{gw}/live.
    history = fpl_history.entries_before(past, asof - 1)

    # DefCon per-90 (2025/26 rules onward), from this season's counts so far.
    dc90: dict[int, float] = {}
    if season >= DEFCON_FROM_SEASON:
        cur = past.groupby("element")[["minutes", "defensive_contribution"]].sum()
        code = now.groupby("element")["code"].first()
        els = [{"id": int(e), "element_type": ELEMENT_TYPE[p], "minutes": cur.loc[e, "minutes"] if e in cur.index else 0,
                "defensive_contribution": cur.loc[e, "defensive_contribution"] if e in cur.index else 0,
                "code": int(code[e]) if pd.notna(code[e]) else None}
               for e, p in now.groupby("element")["pos"].first().items()]
        dc90 = model.defcon_rates(els)

    # Crowd inputs, relative to the most-owned player that round (live: bootstrap selected / transfers). Taken
    # from the deadline round `asof`, as live: projecting ahead must not see later rounds' transfers.
    crowd_rows = deadline_rows.groupby("element")[["selected", "transfers_balance"]].first()         if {"selected", "transfers_balance"} <= set(deadline_rows.columns) else None
    top = float(deadline_rows["selected"].max()) if crowd_rows is not None and deadline_rows["selected"].notna().any() else 0.0
    # As model.run: manager-change reset ages per club, and the league-average team goals for set-piece duty.
    reset = ({t["name"]: history_extra.reset_age(season, t["name"], tm["league_dates"].get(t["name"], []), asof,
                                                 tm["round_of_date"], tm["season_start"], MANAGER_PRESEASON)
              for t in team_list} if HIST_MANAGER else {})
    lam_avg = float(np.mean([team_model.average_goals_for(strengths, t["name"]) for t in team_list]))
    fl = tm.get("flags", {})
    out = []
    draws: dict[int, np.ndarray] = {}  # --ranges: simulated GW totals per player (a double adds both fixtures)
    for r in now.itertuples(index=False):
        e = int(r.element)
        last = profiles.get(str(int(r.code))) if pd.notna(r.code) else None
        hist = history.get(e, [])
        price = float(r.value) if pd.notna(getattr(r, "value", None)) else None
        pri = tm["price_priors"].get(r.pos)
        ra = reset.get(r.team)
        prof = form_model.form_profile(hist, last, form_model.prior_base(base[r.pos], pri, price, last is not None),
                                       reset_age=ra)
        prof["dc90"] = dc90.get(e, 0.0)
        f = fl.get((e, asof), {}) if g == asof else {}  # FPL's flag is for the next round only (as live)
        # As model.run: after a manager change, judge minutes on the new manager's games once there are enough.
        recent_all = [h for h in hist if h["age"] < model.MINUTES_WINDOW]
        recent_hist = [h for h in recent_all if ra is None or h["age"] < ra]
        reset_minutes = ra is not None and sum(h["games"] for h in recent_hist) >= model.RESET_MIN_GAMES
        player = {"position": r.pos, "status": f.get("status", "a") if HIST_FLAGS else "a",
                  "chance_of_playing_next_round": f.get("chance") if HIST_FLAGS else None,
                  "mprof": model.minutes_profile(recent_hist if reset_minutes else recent_all,
                                                 last["minutes"] if last and not reset_minutes else None,
                                                 form_model.prior_start(pri, price) if not last else None)}
        ret = model.return_ramp(hist, player)  # factor 5 (needs the flag: fit again after an absence)
        if ret:
            player["mprof"]["start_rate"] += model.FACTOR_WEIGHTS["return"] * (ret["ramp"] - ret["base"])
        back = model.back_ramp(hist)  # as model.py: back-from-injury floor on the start rate
        if back and BACK_INJURED_ONLY:
            gone = range(asof - back["back"] - 8, asof - back["back"] + 1)  # rounds around the absence
            back = back if history_extra.flagged_absence(fl, e, gone) else None
        if back:
            player["mprof"]["start_rate"] = max(player["mprof"]["start_rate"], back["floor"])
        extras = ({"pen": f.get("pen", False), "corner": f.get("corner", False), "fk": f.get("fk", False),
                   "lam_avg": lam_avg} if HIST_SETPIECES else None)
        opp = id_to_name[int(r.opponent_team)]
        h, a = (r.team, opp) if r.was_home else (opp, r.team)
        lam_h, lam_a = team_model.blend(context_model.motivation(*team_model.model_goals(strengths, h, a),
                                                                 h in settled, a in settled),
                                        tm["odds"].get((h, a)) if g == asof else None)
        lam_for, lam_against = (lam_h, lam_a) if r.was_home else (lam_a, lam_h)
        rot, _ = context_model.rotation_factor(tm["dates"].get(r.team, []), date.fromisoformat(str(r.kickoff_time)[:10]))
        comp = model.project_fixture(player, prof, lam_for, lam_against,
                                     team_model.average_goals_for(strengths, r.team),
                                     team_model.average_goals_against(strengths, r.team), bool(r.was_home),
                                     rotation=rot, extras=extras)
        if model.CROWD and (model.CROWD_GWS == "all" or g == asof) and crowd_rows is not None and e in crowd_rows.index:
            own = float(crowd_rows.at[e, "selected"] or 0) / top if top else 0.0
            net = float(crowd_rows.at[e, "transfers_balance"] or 0) / top if top else 0.0
            comp["x_pts"] = max(0.0, comp["x_pts"] + model.crowd_term(r.pos, own, net))
        if sim is not None:
            # Exactly as model.py: the fixture simulated from its components, scaled up to x_pts (crowd signal).
            parts = sum(comp[k] for k in ("x_appearance_pts", "x_goals_pts", "x_assist_pts", "x_cs_pts",
                                                          "x_saves_pts", "x_defcon_pts", "x_bonus_pts", "x_deductions_pts"))
            d = outcomes.sample_fixture(comp, r.pos, lam_against, prof["yellow90"], sim, model.GOAL_PTS[r.pos],
                                        model.CS_PTS[r.pos], model.SAVES_PER_XGA, n=SIM_N)
            d = outcomes.with_extra(d, parts, comp["x_pts"])
            draws[e] = draws[e] + d if e in draws else d
        out.append({"element": e, "round": g, "pos": r.pos, "pred": comp["x_pts"], "p_start": comp["p_start"],
                    "actual": r.total_points, "minutes": r.minutes, "starts": r.starts, "xP": r.xP,
                    "bonus": r.bonus, "x_bonus": comp["x_bonus_pts"], "p_play": comp["p_play"], "p_60": comp["p_60"],
                    # decision benchmark (decisions.py): price and the crowd at this round's deadline
                    "value": price, "selected": getattr(r, "selected", None),
                    "transfers_balance": getattr(r, "transfers_balance", None),
                    # the prediction's parts, saved for the ML training table (ml_features.py); not scored here
                    **{k: comp[k] for k in PARTS}, "exp_minutes": comp.get("exp_minutes")})
    rows = pd.DataFrame(out)
    # A double gameweek has two rows: sum points and predictions; xP is already the GW total.
    res = rows.groupby(["element", "round", "pos"], as_index=False).agg(
        pred=("pred", "sum"), p_start=("p_start", "first"), actual=("actual", "sum"),
        minutes=("minutes", "sum"), starts=("starts", "max"), xP=("xP", "first"),
        bonus=("bonus", "sum"), x_bonus=("x_bonus", "sum"), value=("value", "first"), selected=("selected", "first"),
        transfers_balance=("transfers_balance", "first"),
        p_play=("p_play", "first"), p_60=("p_60", "first"), exp_minutes=("exp_minutes", "sum"),
        n_fixtures=("pred", "size"), **{k: (k, "sum") for k in PARTS})
    if sim is not None:
        # The same numbers the app stores (outcomes.summarise): P10 / P90, and P(k+) on the whole-point draws.
        ss = [draws[int(e)] for e in res["element"]]
        res["sim_p10"] = [round(float(np.percentile(x, 10)), 1) for x in ss]
        res["sim_p90"] = [round(float(np.percentile(x, 90)), 1) for x in ss]
        # The range as the app shows it, in whole points; and how often the simulator itself expects a result
        # inside it (FPL points come in lumps, so a whole-point 10th-90th range holds more than 80% even for a
        # perfect model: this is the honest bar to compare the real coverage with).
        res["sim_lo"], res["sim_hi"] = res["sim_p10"].round(), res["sim_p90"].round()
        res["sim_cov"] = [float(((np.round(x) >= lo) & (np.round(x) <= hi)).mean())
                          for x, lo, hi in zip(ss, res["sim_lo"], res["sim_hi"])]
        ge = np.array([[(np.round(x) >= k).mean() for k in range(1, GE_MAX + 1)] for x in ss])
        for k in range(1, GE_MAX + 1):
            res[f"ge{k}"] = ge[:, k - 1]
    return res


def season_setup(season: str) -> tuple:
    """Everything predict_gw needs for a season: (df, team_list, profiles, base, tm)."""
    df = load_season(season)
    prev = load_season(_prev(season))
    profiles = fpl_history.last_season_profiles(prev)
    base = form_model.base_rates(profiles)
    price_pri = form_model.price_priors(prev)
    team_list = [{"fpl_id": int(r.id), "name": r.name} for r in teams(season).itertuples(index=False)]
    names = [t["name"] for t in team_list]
    prev_names = list(teams(_prev(season))["name"])
    tm = {
        "prev": fpl_history.season_matches(prev),
        "cur": fpl_history.season_matches(df),
        "teams": sorted(set(names) | set(prev_names)),
        "promoted": set(names) - set(prev_names),
        "odds": season_odds(season, names),
        "price_priors": price_pri,
    }
    # All-competition match dates.
    start, end = context_model.season_window(str(df["kickoff_time"].min()), str(df["kickoff_time"].max()))
    league = list(df[["team", "kickoff_time"]].drop_duplicates().itertuples(index=False, name=None))
    tm["flags"] = history_extra.flag_lookup(season) if HIST_FLAGS or HIST_SETPIECES or BACK_INJURED_ONLY else {}
    kick = pd.to_datetime(df["kickoff_time"], utc=True)
    tm["round_of_date"] = dict(zip(kick.dt.date, df["round"]))
    tm["league_dates"] = {t: sorted(set(kick[df["team"] == t].dt.date)) for t in names}
    tm["season_start"] = kick.min().date()
    tm["season"] = season
    tm["dates"] = schedules.team_dates(schedules.season_matches(season, start, end),
                                       [(t, str(k)) for t, k in league], names)
    return df, team_list, profiles, base, tm


def run_season(season: str, from_gw: int = 1, ranges: bool = False) -> pd.DataFrame:
    df, team_list, profiles, base, tm = season_setup(season)
    sim = np.random.default_rng(7) if ranges else None
    frames = []
    for g in sorted(df["round"].unique()):
        if g < from_gw:
            continue
        frames.append(predict_gw(df, int(g), season, team_list, profiles, base, tm, sim=sim))
    res = pd.concat(frames, ignore_index=True)
    res["season"] = season
    ratio = res["xP"].mean() / res["actual"].mean()
    if ratio < XP_VALID_RATIO:
        print(f"  {season}: FPL xP looks broken in the dataset (mean xP is {ratio:.0%} of mean points) — "
              "excluded as a benchmark for this season")
        res["xP"] = float("nan")
    return res


# --- scoring ------------------------------------------------------------------

def _err(pred: pd.Series, actual: pd.Series) -> dict:
    d = pred - actual
    return {"mae": round(d.abs().mean(), 3), "rmse": round(math.sqrt((d ** 2).mean()), 3), "bias": round(d.mean(), 3)}


def score(res: pd.DataFrame) -> dict:
    """Headline metrics for the model and FPL's xP on the same player-gameweeks."""
    out: dict = {"n": int(len(res))}
    for name, col in (("model", "pred"), ("fpl_xP", "xP")):
        if res[col].isna().any():
            out[name] = None  # benchmark unavailable for (part of) this scope
            continue
        m = {"all": _err(res[col], res["actual"])}
        played = res[res["minutes"] > 0]
        m["played"] = _err(played[col], played["actual"])
        m["by_position"] = {p: _err(g[col], g["actual"])["mae"] for p, g in res.groupby("pos")}
        # Ranking: average per-GW Spearman correlation between prediction and points.
        m["spearman"] = round(res.groupby(["season", "round"]).apply(
            lambda g: g[col].rank().corr(g["actual"].rank()), include_groups=False).mean(), 3)  # Spearman
        # Decisions: average points of the top-20 predicted players, and of the top-1 (captain) per GW.
        top = res.sort_values(col, ascending=False).groupby(["season", "round"])
        m["top20_avg_pts"] = round(top.head(TOP_K)["actual"].mean(), 3)
        # How often a top-20 pick didn't play at all (a minutes miss, the costliest error).
        m["top20_no_show"] = round((top.head(TOP_K)["minutes"] == 0).mean(), 3)
        m["captain_avg_pts"] = round(top.head(1)["actual"].mean(), 3)
        out[name] = m
    oracle = res.sort_values("actual", ascending=False).groupby(["season", "round"])
    out["oracle"] = {"top20_avg_pts": round(oracle.head(TOP_K)["actual"].mean(), 3),
                     "captain_avg_pts": round(oracle.head(1)["actual"].mean(), 3)}
    # Minutes: Brier score of the model's P(start) against whether the player started.
    out["model"]["p_start_brier"] = round(((res["p_start"] - (res["starts"] > 0)) ** 2).mean(), 4)
    # Calibration: mean prediction vs mean actual by prediction decile.
    dec = pd.qcut(res["pred"].rank(method="first"), 10, labels=False)
    out["model"]["calibration"] = [
        {"decile": int(d) + 1, "pred": round(g["pred"].mean(), 2), "actual": round(g["actual"].mean(), 2)}
        for d, g in res.groupby(dec)]
    return out


def score_ranges(res: pd.DataFrame) -> dict:
    """Are the simulated ranges honest? Coverage of P10-P90 and calibration of P(k+) (see --ranges)."""
    a = res["actual"]
    inside = (a >= res["sim_p10"]) & (a <= res["sim_p90"])
    out: dict = {"n": int(len(res)), "coverage_80": round(float(inside.mean()), 3),
                 "below_p10": round(float((a < res["sim_p10"]).mean()), 3),
                 "above_p90": round(float((a > res["sim_p90"]).mean()), 3),
                 "coverage_by_position": {p: round(float(inside[g.index].mean()), 3) for p, g in res.groupby("pos")},
                 "coverage_pred4plus": round(float(inside[res["pred"] >= 4].mean()), 3)}
    # Whole-point range (what the app shows): real coverage vs the coverage the simulator expects.
    whole = (a >= res["sim_lo"]) & (a <= res["sim_hi"])
    out["whole"] = {"actual": round(float(whole.mean()), 3), "expected": round(float(res["sim_cov"].mean()), 3),
                    "by_position": {p: [round(float(whole[g.index].mean()), 3), round(float(g["sim_cov"].mean()), 3)]
                                    for p, g in res.groupby("pos")},
                    "pred4plus": [round(float(whole[res["pred"] >= 4].mean()), 3),
                                  round(float(res.loc[res["pred"] >= 4, "sim_cov"].mean()), 3)]}
    ge = {}
    for k in range(1, GE_MAX + 1):
        p, y = res[f"ge{k}"], (a >= k).astype(float)
        if y.sum() == 0:
            continue
        ge[k] = {"predicted": round(float(p.mean()), 4), "actual": round(float(y.mean()), 4),
                 "brier": round(float(((p - y) ** 2).mean()), 5),
                 "brier_constant": round(float(((y.mean() - y) ** 2).mean()), 5)}
    out["ge"] = ge
    # P(10+) by predicted-chance band: where the haul chances are honest and where they aren't.
    bands = [0, 0.01, 0.03, 0.06, 0.1, 0.15, 0.25, 1.01]
    cut = pd.cut(res["ge10"], bands, right=False)
    out["ge10_bands"] = [{"band": f"{iv.left:.0%}-{iv.right:.0%}", "n": int(len(g)),
                          "predicted": round(float(g["ge10"].mean()), 3), "actual": round(float((g["actual"] >= 10).mean()), 3)}
                         for iv, g in res.groupby(cut, observed=True)]
    return out


def _ranges_report(rr: dict) -> str:
    lines = ["", "## Ranges (simulated, outcomes.py)", "",
             "| Scope | n | Inside P10–P90 | Below P10 | Above P90 | GK | DEF | MID | FWD | Projection 4+ |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for scope, s in rr.items():
        c = s["coverage_by_position"]
        lines.append(f"| {scope} | {s['n']} | {s['coverage_80']:.1%} | {s['below_p10']:.1%} | {s['above_p90']:.1%} | "
                     + " | ".join(f"{c.get(p, float('nan')):.1%}" for p in ("GK", "DEF", "MID", "FWD"))
                     + f" | {s['coverage_pred4plus']:.1%} |")
    lines += ["", "Whole-point range as shown in the app (actual inside / simulator expects): " + ", ".join(
        f"{scope} {s['whole']['actual']:.1%} / {s['whole']['expected']:.1%}" for scope, s in rr.items())]
    w = rr["all"]["whole"]
    lines += ["By position, all seasons: " + ", ".join(f"{p} {v[0]:.1%} / {v[1]:.1%}" for p, v in w["by_position"].items())
              + f"; projection 4+ {w['pred4plus'][0]:.1%} / {w['pred4plus'][1]:.1%}"]
    allr = rr["all"]
    lines += ["", "Chance of k+ points, all seasons (predicted / actual, Brier vs a constant guess): " + ", ".join(
        f"{k}+ {v['predicted']:.1%}/{v['actual']:.1%} ({v['brier']}/{v['brier_constant']})" for k, v in allr["ge"].items()
        if int(k) in (2, 4, 6, 8, 10, 12, 15, 20))]
    lines += ["P(10+) by predicted band, all seasons (predicted → actual, n): " + ", ".join(
        f"{b['band']} {b['predicted']:.1%}→{b['actual']:.1%} ({b['n']})" for b in allr["ge10_bands"])]
    return "\n".join(lines)


def _report(results: dict) -> str:
    lines = [f"# Backtest — model {model.MODEL_VERSION} vs FPL xP ({date.today().isoformat()})", ""]
    # RMSE is the headline: for expected points (skewed, many zeros) MAE rewards simply predicting lower.
    lines.append("| Scope | n | Model RMSE | xP RMSE | Model MAE | xP MAE | Model MAE (played) | xP MAE (played) | Model ρ | xP ρ "
                 "| Model top-20 | xP top-20 | Oracle top-20 | Model capt | xP capt | P(start) Brier |")
    lines.append("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    def xv(x, *keys):
        if x is None:
            return "—"
        for k in keys:
            x = x[k]
        return x

    for scope, s in results.items():
        m, x, o = s["model"], s["fpl_xP"], s["oracle"]
        lines.append(f"| {scope} | {s['n']} | {m['all']['rmse']} | {xv(x, 'all', 'rmse')} | {m['all']['mae']} | {xv(x, 'all', 'mae')} | {m['played']['mae']} | "
                     f"{xv(x, 'played', 'mae')} | {m['spearman']} | {xv(x, 'spearman')} | {m['top20_avg_pts']} | "
                     f"{xv(x, 'top20_avg_pts')} | {o['top20_avg_pts']} | {m['captain_avg_pts']} | "
                     f"{xv(x, 'captain_avg_pts')} | {m['p_start_brier']} |")
    head = results.get("vs_xP") or results["all"]
    lines += ["", "Top-20 picks that didn't play (model / xP): " + ", ".join(
        f"{scope} {s['model']['top20_no_show']:.0%} / "
        f"{'—' if s['fpl_xP'] is None else format(s['fpl_xP']['top20_no_show'], '.0%')}" for scope, s in results.items())]
    lines += ["MAE by position (model / xP, head-to-head seasons): " + ", ".join(
        f"{p} {head['model']['by_position'][p]} / {xv(head['fpl_xP'], 'by_position', p)}" for p in ("GK", "DEF", "MID", "FWD"))]
    allr = results["all"]
    lines += [f"Bias (mean pred − actual): model {allr['model']['all']['bias']} (all seasons), "
              f"xP {xv(head['fpl_xP'], 'all', 'bias')} (head-to-head seasons)", "",
              "Calibration (model, all seasons, by prediction decile): " + ", ".join(
                  f"D{c['decile']} {c['pred']}→{c['actual']}" for c in allr["model"]["calibration"])]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Backtest the xPts model against past seasons.")
    parser.add_argument("--seasons", nargs="+", default=DEFAULT_SEASONS)
    parser.add_argument("--from-gw", type=int, default=1, help="skip gameweeks before this one")
    parser.add_argument("--ranges", action="store_true",
                        help=f"also simulate every player-GW ({SIM_N} draws) and check the ranges' coverage and P(k+)")
    parser.add_argument("--refresh-current", action="store_true",
                        help="rebuild the last season's files from the FPL API first (the vaastav repo lags)")
    parser.add_argument("--tag", help="add to the report name, so a test run doesn't overwrite the day's baseline")
    parser.add_argument("--set", nargs="*", default=[], metavar="MODULE.NAME=VALUE",
                        help="override a setting for this run, e.g. model.RETURN_BACK_GAMES=4 team_model.FORM_WEIGHT=0.3")
    args = parser.parse_args()
    import sys
    mods = {"model": model, "team_model": team_model, "form_model": form_model, "context_model": context_model,
            "backtest": sys.modules[__name__]}
    model.FACTOR_WEIGHTS.update(REPLAY_FACTOR_WEIGHTS)
    for kv in args.set:
        k, v = kv.split("=", 1)
        mod, name = k.split(".", 1)
        assert hasattr(mods[mod], name), k
        setattr(mods[mod], name, json.loads(v))
        print(f"  set {k} = {v}")
    if args.refresh_current:
        fpl_history.build_current_season(args.seasons[-1])

    per_season = []
    results = {}
    for s in args.seasons:
        print(f"Replaying {s} ...")
        res = run_season(s, args.from_gw, args.ranges)
        per_season.append(res)
        results[s] = score(res)
    everything = pd.concat(per_season, ignore_index=True)
    valid = everything[everything["xP"].notna()]
    if len(valid) and len(valid) < len(everything):
        results["vs_xP"] = score(valid)  # model and xP on exactly the same player-gameweeks
    results["all"] = score(everything.assign(xP=everything["xP"] if len(valid) == len(everything) else float("nan")))

    REPORTS.mkdir(exist_ok=True)
    stem = REPORTS / f"backtest_{model.MODEL_VERSION}{'_ranges' if args.ranges else ''}{'_' + args.tag if args.tag else ''}_{date.today().isoformat()}"
    everything.to_pickle(stem.with_suffix(".pkl"))  # per-player rows, for paired comparisons (compare.py)
    report = _report(results)
    # Decision benchmark (decisions.py): our picks against the crowd's and the best possible, on actual points.
    dec = {s: decisions.score(r) for s, r in zip(args.seasons, per_season)}
    dec["all"] = decisions.score(everything)
    results["decisions"] = dec
    report += "\n" + decisions.report(dec)
    if args.ranges:
        rr = {s: score_ranges(r) for s, r in zip(args.seasons, per_season)}
        rr["all"] = score_ranges(everything)
        results["ranges"] = rr
        report += "\n" + _ranges_report(rr)
    print("\n" + report)
    stem.with_suffix(".md").write_text(report, encoding="utf-8")
    stem.with_suffix(".json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"\nSaved {stem}.md / .json / .pkl  (compare two runs: python -m fpl_worker.compare OLD.pkl NEW.pkl)")


if __name__ == "__main__":
    main()
