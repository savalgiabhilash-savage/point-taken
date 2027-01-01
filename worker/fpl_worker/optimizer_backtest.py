"""Optimizer backtest: replay whole past seasons with the live transfer optimizer and score real points.

The xPts backtest (backtest.py) asks "are the projections accurate?". This asks the decision question:
"following the optimizer's transfers every week, how many points would a team actually have scored?",
so its settings (DECAY, BENCH_WEIGHT, the cost a hit is charged in the objective, the horizon) can be
tuned on outcomes rather than intuition.

For every gameweek g of a past season:
  1. Projections for GWs g .. g+H-1 using only data before g's deadline (backtest.predict_gw with asof=g;
     odds only for the next GW, as live). Cached per season under .cache/optcube.
  2. The live multi-week MILP (optimize._solve_path) plans from the current squad, bank and free
     transfers; only GW g's moves are made (re-planned next week, as you would).
  3. Prices follow the dataset's weekly `value`; selling price = purchase + half the rise (rounded down).
  4. Scoring is FPL's: starters' actual points, auto-subs in bench order (formation kept legal), captain
     doubled (vice if the captain didn't play), -4 per hit. Free transfers roll over (cap 5).
With --chips, each GW also runs the live chip plan (optimize._chip_plan) and plays the recommended chip
when its best GW arrives: Triple Captain (captain x3), Bench Boost (bench scores), Free Hit (one-week squad,
then back), Wildcard (the rebuilt squad is kept). One of each per half (GW1-19, GW20-38); FTs are kept.
Without it, transfer settings are judged on their own. The dataset has no injury
flags, so the optimizer (like the xPts backtest) can pick players who turned out to be injured.

    python -m fpl_worker.optimizer_backtest --seasons 2024-25
    python -m fpl_worker.optimizer_backtest --grid      # the tuning grid in GRID
"""

from __future__ import annotations

import argparse
import itertools
import time
from pathlib import Path

import pandas as pd

from . import backtest, optimize, risk

CUBE = Path(".cache") / "optcube"  # --cube-tag X uses optcube_X (projections built with test settings)
H_MAX = 19  # look-ahead projections per deadline (19 covers the rest of a half, for CHIP_SCAN)
TOP_SHRINK: tuple[float, float] | None = None  # (t, k): above t keep k of the excess (--top-shrink)
GRID = {"DECAY": [0.8, 0.9, 1.0], "BENCH_WEIGHT": [0.05, 0.1, 0.2], "HIT_COST": [4, 6]}
BENCH_GRID = {"BENCH_WEIGHT_GK": [0.0, 0.03, 0.1], "BENCH_WEIGHT": [0.1, 0.2, 0.3]}  # --bench-grid


def projection_cube(season: str) -> pd.DataFrame:
    """[element, asof, round, pred]: the projection for `round` as made at `asof`'s deadline.
    Cached per model version: an unversioned cache once kept 2 Nov (rules-v8, pre look-ahead fix) projections in
    every replay until 25 Dec. A model change that keeps MODEL_VERSION still needs --cube-tag or a deleted cache."""
    path = CUBE / f"{season}_{backtest.model.MODEL_VERSION}.pkl"
    if path.exists():
        return pd.read_pickle(path)
    df, team_list, profiles, base, tm = backtest.season_setup(season)
    rounds = sorted(int(r) for r in df["round"].unique())
    frames = []
    for asof in rounds:
        for g in [r for r in rounds if asof <= r < asof + H_MAX]:
            p = backtest.predict_gw(df, g, season, team_list, profiles, base, tm, asof=asof)
            frames.append(p[["element", "pred"]].assign(asof=asof, round=g))
        print(f"  {season}: projections made at GW{asof}", flush=True)
    cube = pd.concat(frames, ignore_index=True)
    CUBE.mkdir(parents=True, exist_ok=True)
    cube.to_pickle(path)
    return cube


JITTER: int | None = None
REBUY = False  # --rebuy: a sold player bought back costs today's price (live optimizer since 2026-12-26)
# Doubles and blanks are announced only weeks ahead (cup ties), but the past-season data knows every one from the
# start. Rounds this many GWs or more past the deadline are shown as single fixtures: a double's projection is
# split per fixture and a blank gets the player's usual one-fixture value. None = off (the old, leaky replay).
KNOWN_AHEAD: int | None = 6


def _blind(c: pd.DataFrame, g: int, nfix: dict) -> pd.DataFrame:
    if KNOWN_AHEAD is None:
        return c
    far = c["round"] >= g + KNOWN_AHEAD
    if not far.any():
        return c
    c = c.copy()
    n = [nfix.get((e, r), 1) for e, r in zip(c.loc[far, "element"], c.loc[far, "round"])]
    c.loc[far, "pred"] = c.loc[far, "pred"] / pd.Series(n, index=c.index[far]).clip(lower=1)
    per = c.groupby("element")["pred"].mean()  # usual one-fixture value (doubles already split where far)
    far_rounds = sorted(set(c.loc[far, "round"]))
    have = set(zip(c["element"], c["round"]))
    add = [(e, v, c["asof"].iloc[0], r) for r in far_rounds for e, v in per.items() if (e, r) not in have]
    if add:
        c = pd.concat([c, pd.DataFrame(add, columns=["element", "pred", "asof", "round"])], ignore_index=True)
    return c


def _noise(c: pd.DataFrame, seed: int):
    """Uniform(-1, 1) per (deadline, player, round), fixed by seed, so every run with that seed sees the same."""
    key = (c["asof"].astype("int64") * 1_000_003 + c["element"].astype("int64") * 101 + c["round"].astype("int64")
           + seed * 7_919_993)
    return ((key * 2654435761) % 2**32 / 2**31 - 1.0).to_numpy()


def _legal(xi: list[dict]) -> bool:
    n = {P: sum(1 for x in xi if x["position"] == P) for P in ("GK", "DEF", "MID", "FWD")}
    return n["GK"] == 1 and n["DEF"] >= 3 and n["MID"] >= 2 and n["FWD"] >= 1


_with_roles = optimize._with_roles  # vice + bench order, as the live plan


def _autosub_score(squad: list[dict], pts: dict[int, float], mins: dict[int, float], chip: str | None = None) -> float:
    """FPL scoring of a 15: each starter who didn't play is replaced by the first bench player (in bench
    order) who played and keeps the formation legal; captain x2, or the vice if the captain didn't play."""
    xi = [p for p in squad if p["is_start"]]
    bench = sorted((p for p in squad if not p["is_start"]), key=lambda p: p.get("bench_order", 9))
    played = lambda p: mins.get(p["fpl_id"], 0) > 0  # noqa: E731
    used: set[int] = set()
    for out in [p for p in xi if not played(p)]:
        for b in bench:
            if b["fpl_id"] in used or not played(b):
                continue
            trial = [x for x in xi if x is not out] + [b]
            if _legal(trial):
                xi, used = trial, used | {b["fpl_id"]}
                break
    if chip == "Bench Boost":  # all 15 score, no subs needed
        xi = squad
    total = sum(pts.get(p["fpl_id"], 0) for p in xi if played(p))
    cap = next((p for p in squad if p["is_captain"]), None)
    vice = next((p for p in squad if p.get("is_vice")), None)
    extra = 2 if chip == "Triple Captain" else 1
    if cap and played(cap):
        total += extra * pts.get(cap["fpl_id"], 0)
    elif vice and played(vice):
        total += extra * pts.get(vice["fpl_id"], 0)
    return total


def _apply_risk(xp_by_gw: dict, rounds, profile: str, own: dict, pos: dict) -> None:
    """Replace projections for `rounds` with the profile's value (risk.py). Past seasons have no simulated
    ranges, so floor and ceiling come from risk.fitted_range; no start chances, so Safe's rotation rule is
    live-only."""
    if profile == "balanced":
        return
    for e, by in xp_by_gw.items():
        for r in rounds:
            if r in by:
                p10, p90 = risk.fitted_range(by[r], pos.get(e, "MID"))
                by[r] = risk.value(by[r], p10, p90, own.get(e, 0.0), None, profile)


def simulate(season: str, horizon: int = 5, verbose: bool = False, chips: bool = False, profile="balanced",
             margin: float | None = None) -> dict:
    """One season following the optimizer with the current module settings. Returns points and hits."""
    df = backtest.load_season(season)
    cube = projection_cube(season)
    g_rows = df.groupby(["element", "round"]).agg(
        pts=("total_points", "sum"), mins=("minutes", "sum"), value=("value", "first"),
        pos=("pos", "first"), team=("team", "first"), name=("name", "first"),
        selected=("selected", "first")).reset_index()
    rounds = sorted(int(r) for r in df["round"].unique())
    nfix = df.groupby(["element", "round"]).size().to_dict()  # fixtures per player-round (2 = double)
    squad: list[dict] = []
    buy_price: dict[int, int] = {}
    bought_gw: dict[int, int] = {}  # GW each owned player was bought (optimize.RECENT_BUYS for --churn)
    bank, ft, total, hits_total, log = 1000, 15, 0.0, 0, []
    held: set[str] = set()
    played_chips: list[tuple[int, str, float]] = []
    above: list[float] = []  # points above the estimated average manager, per GW (rank measure)
    moves: list[tuple[int, list[int], list[int]]] = []  # (GW, sold, bought) for normal transfers (PT-2)
    for g in rounds:
        if g in (rounds[0], optimize.CHIP_HALF_END + 1):
            held = {"Triple Captain", "Bench Boost", "Wildcard", "Free Hit"}  # a fresh set each half
        now = g_rows[g_rows["round"] == g].set_index("element")
        gws = [r for r in rounds if g <= r < g + horizon]
        c = cube[(cube["asof"] == g) & (cube["round"].isin(gws))]
        if TOP_SHRINK:  # test a monotone top-end correction on the projections the optimizer sees
            t, k = TOP_SHRINK
            c = c.assign(pred=c["pred"].where(c["pred"] <= t, t + k * (c["pred"] - t)))
        c = _blind(c, g, nfix)
        if JITTER is not None:  # replay-noise test: same projections, +-5% per player-GW, seeded
            c = c.assign(pred=c["pred"] * (1 + 0.05 * _noise(c, JITTER)))
        xp_by_gw: dict[int, dict[int, float]] = {}
        for e, r, v in c[["element", "round", "pred"]].itertuples(index=False):
            xp_by_gw.setdefault(int(e), {})[int(r)] = xp_by_gw.get(int(e), {}).get(int(r), 0.0) + float(v)
        price = now["value"].to_dict()
        managers = max(1.0, now["selected"].sum() / 15.0) if "selected" in now else 1.0
        own = (now["selected"] / managers).to_dict() if "selected" in now else {}
        xp_raw = {e: dict(by) for e, by in xp_by_gw.items()}  # plain projections, for the style margin check
        _apply_risk(xp_by_gw, gws, profile, own, now["pos"].to_dict())

        def entry(e: int, cost: int, current: bool) -> dict:
            r = now.loc[e] if e in now.index else g_rows[g_rows["element"] == e].iloc[-1]
            return {"fpl_id": e, "web_name": r["name"], "position": r["pos"], "team_id": r["team"],
                    "team_short": str(r["team"])[:3], "cost": int(cost), "xp5": 0.0, "xpn": 0.0, "is_current": current}

        owned = {p["fpl_id"] for p in squad}
        optimize.RECENT_BUYS = {e: g - bought_gw[e] for e in owned if e in bought_gw}
        sell = {}
        for e in owned:
            cur = int(price.get(e, buy_price[e]))
            sell[e] = buy_price[e] + (cur - buy_price[e]) // 2 if cur > buy_price[e] else cur
        current = [entry(e, sell[e], True) for e in owned]
        if REBUY:
            for c in current:
                c["buy_cost"] = int(price.get(c["fpl_id"], c["cost"]))
        pool = [entry(int(e), int(price[e]), False) for e in now.index if int(e) not in owned]
        optimize._set_horizon_xp(current + pool, xp_by_gw, gws)
        universe = optimize._bounded_universe(current, pool, xp_by_gw, sorted({k for by in xp_by_gw.values() for k in by}),
                                              optimize.RULES.get("capv"))
        budget = sum(sell.values()) + bank
        joint = chips and optimize.JOINT_CHIPS and g != rounds[0]

        def lab_captain(rs):  # Lab captain rule (lab_replay.py): floor / ceiling from the fitted ranges
            rule = optimize.RULES.get("captain")
            if rule:
                pos = now["pos"].to_dict()
                optimize.RULES["capv"] = {e: {r: optimize.captain_value(v, *risk.fitted_range(v, pos.get(e, "MID")),
                                                                        own.get(e, 0.0), rule)
                                              for r, v in by.items() if r in rs} for e, by in xp_by_gw.items()}
        if joint:
            half_end = optimize.CHIP_HALF_END if g <= optimize.CHIP_HALF_END else optimize.LAST_GW
            tail_gws = [r for r in rounds if gws[-1] < r <= half_end and r < g + H_MAX] if optimize.CHIP_TAIL else []
            tc = _blind(cube[(cube["asof"] == g) & (cube["round"].isin(tail_gws))], g, nfix)
            if JITTER is not None:
                tc = tc.assign(pred=tc["pred"] * (1 + 0.05 * _noise(tc, JITTER)))
            for e, r, v in tc[["element", "round", "pred"]].itertuples(index=False):
                xp_by_gw.setdefault(int(e), {})[int(r)] = xp_by_gw.get(int(e), {}).get(int(r), 0.0) + float(v)
                xp_raw.setdefault(int(e), {})[int(r)] = xp_raw.get(int(e), {}).get(int(r), 0.0) + float(v)
            _apply_risk(xp_by_gw, tail_gws, profile, own, now["pos"].to_dict())
            lab_captain(set(gws) | set(tail_gws))
            plan = optimize._plan_chips(universe, current + pool, budget, owned, ft, gws + tail_gws, xp_by_gw, held,
                                        len(tail_gws), time_limit=120.0, ft_value=optimize.FT_VALUE)
            if margin is not None and profile != "balanced":
                # Points first: the style's plan only if it gives up at most `margin` plain xPts this GW and per
                # GW over the plan vs the Balanced plan; otherwise the Balanced plan (as the live optimizer).
                style_hit = optimize.HIT_COST
                optimize.HIT_COST = risk.HIT_COST["balanced"]
                bal = optimize._plan_chips(universe, current + pool, budget, owned, ft, gws + tail_gws, xp_raw, held,
                                           len(tail_gws), time_limit=120.0, ft_value=optimize.FT_VALUE)
                optimize.HIT_COST = style_hit
                if not optimize.style_within(plan, bal, xp_raw, gws, margin):
                    plan = bal
        else:
            lab_captain(set(gws))
            plan = optimize._solve_path(universe, budget, owned, ft, gws, xp_by_gw, ft_unlimited=(g == rounds[0]),
                                        time_limit=120.0, ft_value=optimize.FT_VALUE)  # generous time limit
        step = plan["path"][0]
        new = plan["gw0_squad"]
        chip, gw_squad = None, None
        if joint:
            chip = step.get("chip")
            if chip:
                held.discard(chip)
            if chip == "Free Hit":
                xp_now = {e: v.get(g, 0.0) for e, v in xp_by_gw.items()}
                gw_squad = _with_roles(plan["fh_squad"], xp_now)  # this GW only; the kept squad continues
        elif chips and g != rounds[0]:
            codes = [optimize.CHIP_CODES[c] for c in held]
            scan = None
            if optimize.CHIP_SCAN:  # later GWs of this half the cube has projections for (made at this deadline)
                half_end = optimize.CHIP_HALF_END if g <= optimize.CHIP_HALF_END else optimize.LAST_GW
                scan = [r for r in rounds if gws[-1] < r <= half_end and r < g + H_MAX]
                sc = _blind(cube[(cube["asof"] == g) & (cube["round"].isin(scan))], g, nfix)
                if JITTER is not None:
                    sc = sc.assign(pred=sc["pred"] * (1 + 0.05 * _noise(sc, JITTER)))
                for e, r, v in sc[["element", "round", "pred"]].itertuples(index=False):
                    xp_by_gw.setdefault(int(e), {})[int(r)] = xp_by_gw.get(int(e), {}).get(int(r), 0.0) + float(v)
                _apply_risk(xp_by_gw, scan, profile, own, now["pos"].to_dict())
            cp = optimize._chip_plan(plan["plan_squads"], plan["hits_by_gw"], universe, budget, xp_by_gw, gws, codes,
                                     frees_by_gw=[step["free"] for step in plan["path"]], scan_gws=scan)
            best = cp["best"]
            if best and best["gw"] == g and best["chip"] in held:
                chip = best["chip"]
                held.discard(chip)
                xp_now = {e: v.get(g, 0.0) for e, v in xp_by_gw.items()}
                if chip in ("Wildcard", "Free Hit"):
                    opt = next(o for o in best["options"] if o["gw"] == g)
                    meta = {u["fpl_id"]: u for u in universe}
                    rebuilt = _with_roles([{**meta[x["fpl_id"]], "is_start": x["is_start"], "is_captain": x["is_captain"]}
                                           for x in opt["squad"]], xp_now)
                    if chip == "Free Hit":
                        gw_squad = rebuilt          # this GW only; the planned squad continues next week
                        new = squad                 # no transfers this GW; FTs and bank untouched
                        step = {"num": 0, "out": [], "in": []}
                    else:
                        step = {"num": 0, "out": [{"fpl_id": e} for e in owned - {p["fpl_id"] for p in rebuilt}],
                                "in": [{"fpl_id": p["fpl_id"]} for p in rebuilt if p["fpl_id"] not in owned]}
                        new = rebuilt
        for o in step["out"]:
            bank += sell[o["fpl_id"]]
            buy_price.pop(o["fpl_id"], None)
        for i in step["in"]:
            bank -= int(price[i["fpl_id"]])
            buy_price[i["fpl_id"]] = int(price[i["fpl_id"]])
            if chip != "Free Hit":
                bought_gw[i["fpl_id"]] = g
        if g != rounds[0] and chip not in ("Wildcard", "Free Hit") and step["in"]:
            moves.append((g, [o["fpl_id"] for o in step["out"]], [i["fpl_id"] for i in step["in"]]))
        squad = new
        if chip in ("Wildcard", "Free Hit"):
            hits = 0                                  # free rebuild; banked FTs are kept
        else:
            hits = 0 if g == rounds[0] else max(0, step["num"] - ft)
            ft = 1 if g == rounds[0] else min(optimize.FT_CAP, max(ft - step["num"], 0) + 1)
        scored = gw_squad or squad
        gw_pts = (_autosub_score(scored, now["pts"].to_dict(), now["mins"].to_dict(), chip)
                  - 4 * hits)  # FPL's real hit, whatever HIT_COST the plan used
        # Rank measure (2026-12-26, for play styles): points above the average manager this GW. The field's score is
        # estimated from ownership (share of managers owning each player): 11/15 of the owned points (an XI out of
        # 15) plus a captain, taken as the most-owned midfielder or forward (the usual armband). Rank moves with this
        # gap, not with points alone: a haul nobody else owns gains rank, a template haul doesn't.
        pts_now = now["pts"].to_dict()
        field = 11 / 15 * sum(own.get(e, 0.0) * float(v) for e, v in pts_now.items())
        att = [e for e in pts_now if now["pos"].get(e) in ("MID", "FWD")]
        if att:
            field += float(pts_now[max(att, key=lambda e: own.get(e, 0.0))])
        above.append(gw_pts - field)
        if chip:
            played_chips.append((g, chip, gw_pts))
        total += gw_pts
        hits_total += hits
        log.append((g, step["num"], hits, gw_pts))
        if verbose:
            print(f"    GW{g}: {step['num']} transfers, {hits} hits, {gw_pts:.0f} pts (bank {bank})"
                  + (f" [{chip}]" if chip else ""), flush=True)
    gw_pts = [x[3] for x in log]
    above_gw = above[1:]  # GW1 (preseason squad, unlimited transfers) left out, as for transfers
    # What each transfer actually gained: points of the players bought minus those sold, over that GW and the next 2.
    pts_at = g_rows.set_index(["element", "round"])["pts"].to_dict()
    gains = [sum(pts_at.get((e, r), 0.0) for r in range(g, g + 3) for e in bought)
             - sum(pts_at.get((e, r), 0.0) for r in range(g, g + 3) for e in sold) for g, sold, bought in moves]
    n_moved = sum(len(b) for _, _, b in moves)
    return {"gain3_per_transfer": round(sum(gains) / n_moved, 2) if n_moved else 0.0,
            "transfers_kept": n_moved,
            "season": season, "points": total, "hits": hits_total, "transfers": sum(x[1] for x in log[1:]),
            "chips": played_chips, "by_gw": [(x[0], round(x[3], 1)) for x in log], "big": sum(p >= 80 for p in gw_pts), "poor": sum(p <= 40 for p in gw_pts),
            "above": round(sum(above_gw), 1), "green": sum(a >= 15 for a in above_gw), "red": sum(a <= -15 for a in above_gw)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay seasons following the transfer optimizer.")
    parser.add_argument("--seasons", nargs="+", default=["2023-24", "2024-25", "2025-26"])
    parser.add_argument("--horizon", type=int, default=5)
    parser.add_argument("--grid", action="store_true", help="run every combination in GRID")
    parser.add_argument("--bench-grid", action="store_true", help="run every combination in BENCH_GRID")
    parser.add_argument("--chips", action="store_true", help="play chips as the live chip plan recommends")
    parser.add_argument("--chip-scales", nargs="+", type=float, default=[1.0],
                        help="with --chips: multiply every chip's bar (CHIP_THRESHOLDS) by each value in turn")
    parser.add_argument("--top-shrink", nargs=2, type=float, metavar=("T", "K"), help="test a top-end shrink")
    parser.add_argument("--risk", choices=risk.PROFILES, default="balanced",
                        help="plan with a risk profile (risk.py): its values and hit cost")
    parser.add_argument("--dials", help="custom style dials captain,hits,rotation,template, e.g. 0,-1,-1,1 (overrides --risk)")
    parser.add_argument("--margin", type=float, help="points-first style rule: max plain xPts a style may give up per GW")
    parser.add_argument("--hit-payback", type=int, help="hit guard: a hit must pay back within N GWs (optimize.HIT_PAYBACK_GWS)")
    parser.add_argument("--cube-tag", help="build/read projections under .cache/optcube_<tag>")
    parser.add_argument("--crowd-gws", choices=["all", "next"], help="model.CROWD_GWS for the projections built")
    parser.add_argument("--joint", action="store_true", help="with --chips: chips planned with the transfers")
    parser.add_argument("--no-tail", action="store_true", help="--joint without the look-ahead to the half's end")
    parser.add_argument("--hold-scale", type=float, help="--joint: optimize.HOLD_SCALE")
    parser.add_argument("--hold-visible", type=float, help="--joint: optimize.HOLD_VISIBLE")
    parser.add_argument("--ft-value", type=float, help="worth of each FT banked at the plan's end (optimize.FT_VALUE)")
    parser.add_argument("--jitter", type=int, help="seed: perturb projections +-5%% per player-GW (replay noise test)")
    parser.add_argument("--known-ahead", type=int, help="doubles/blanks visible this many GWs ahead (0 = always: old)")
    parser.add_argument("--hit-cost", type=float, help="hit cost charged inside the plan (FPL's -4 is what's scored)")
    parser.add_argument("--gap", type=float, help="optimize.MIP_GAP: the path MILP's relative optimality gap")
    parser.add_argument("--pool-exact", action="store_true", help="optimize.POOL_EXACT: lossless pool instead of the top-N shortlist")
    parser.add_argument("--bb-club-max", type=int, help="optimize.BB_CHEAP_DEF_CLUB_MAX: cheap keepers/defenders per club in a Bench Boost week")
    parser.add_argument("--upside", type=float, help="risk.UPSIDE: weight on the ceiling (p90 - xp) for Bold / the rotation dial")
    parser.add_argument("--rebuy", action="store_true", help="price a bought-back player at today's price (live rule)")
    parser.add_argument("--churn", type=int, help="optimize.CHURN_GWS: no selling a buy (or re-buying a sale) within N GWs")
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    global TOP_SHRINK, CUBE
    if args.cube_tag:
        CUBE = Path(".cache") / f"optcube_{args.cube_tag}"
    if args.crowd_gws:
        from . import model
        model.CROWD_GWS = args.crowd_gws
    TOP_SHRINK = tuple(args.top_shrink) if args.top_shrink else None
    if args.hit_payback:
        optimize.HIT_PAYBACK_GWS = args.hit_payback
    global JITTER, KNOWN_AHEAD, REBUY
    JITTER = args.jitter
    if args.known_ahead is not None:
        KNOWN_AHEAD = args.known_ahead or None
    optimize.POOL_EXACT = args.pool_exact
    optimize.BB_CHEAP_DEF_CLUB_MAX = args.bb_club_max
    REBUY = args.rebuy
    if args.churn:
        optimize.CHURN_GWS = args.churn
    if args.upside is not None:
        risk.UPSIDE = args.upside
    if args.gap is not None:
        optimize.MIP_GAP = args.gap
    optimize.JOINT_CHIPS = args.joint
    optimize.CHIP_TAIL = not args.no_tail
    for flag, name in ((args.hold_scale, "HOLD_SCALE"), (args.hold_visible, "HOLD_VISIBLE"), (args.ft_value, "FT_VALUE")):
        if flag is not None:
            setattr(optimize, name, flag)
    for s in args.seasons:
        projection_cube(s)
    grid = GRID if args.grid else BENCH_GRID if args.bench_grid else None
    combos = [dict(zip(grid, v)) for v in itertools.product(*grid.values())] if grid else [{}]
    base_bars = dict(optimize.CHIP_THRESHOLDS)
    for combo in combos:
        for k, v in combo.items():
            setattr(optimize, k, v)
        for scale in (args.chip_scales if args.chips else [1.0]):
            optimize.CHIP_THRESHOLDS = {k: v * scale for k, v in base_bars.items()}
            t = time.time()
            style = dict(zip(risk.DIALS, (int(x) for x in args.dials.split(",")))) if args.dials else args.risk
            optimize.HIT_COST = args.hit_cost if args.hit_cost else risk.hit_cost(risk.dials_of(style))
            res = [simulate(s, args.horizon, args.verbose, args.chips, style, args.margin) for s in args.seasons]
            label = " ".join(f"{k}={v}" for k, v in combo.items()) or "current settings"
            label += f" risk={args.risk}" if args.risk != "balanced" and not args.dials else ""
            label += f" dials={args.dials}" if args.dials else ""
            label += f" margin={args.margin}" if args.margin is not None else ""
            label += f" hit-payback={optimize.HIT_PAYBACK_GWS}" if optimize.HIT_PAYBACK_GWS else ""
            if optimize.JOINT_CHIPS:
                label += f" joint tail={optimize.CHIP_TAIL} hold={optimize.HOLD_SCALE}/{optimize.HOLD_VISIBLE}"
            label += f" ft-value={optimize.FT_VALUE}" if optimize.FT_VALUE else ""
            label += f" hit-cost={optimize.HIT_COST}"
            label += f" jitter={JITTER}" if JITTER is not None else ""
            label += f" known-ahead={KNOWN_AHEAD} gap={optimize.MIP_GAP} pool-exact={optimize.POOL_EXACT} bb-club-max={optimize.BB_CHEAP_DEF_CLUB_MAX}"
            if args.chips:
                label += f" chip bars x{scale}"
            print(f"{label} H={args.horizon}: " + " | ".join(
                f"{r['season']} {r['points']:.0f} pts ({r['transfers']} transfers, {r['hits']} hits, "
                f"{r['big']} GWs 80+, {r['poor']} GWs 40-, {r['above']:+.0f} vs field, {r['green']} green/{r['red']} red)" for r in res)
                + f" | total {sum(r['points'] for r in res):.0f} vs-field {sum(r['above'] for r in res):+.0f}"
                + f" green {sum(r['green'] for r in res)} red {sum(r['red'] for r in res)} [{time.time() - t:.0f}s]"
                + f" solves={optimize.SOLVE_STATS['solves']} time-limited={optimize.SOLVE_STATS['time_limit']}", flush=True)
            for r in res:
                if r["chips"]:
                    print(f"    {r['season']} chips: " + ", ".join(f"GW{g} {c} {p:.0f}" for g, c, p in r["chips"]), flush=True)


if __name__ == "__main__":
    main()
