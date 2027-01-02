"""Squad + transfer + chip optimizer — HiGHS MILP (spec §3.3).

Modes:
  --fresh      pick the best 15 from scratch within budget (what your team *could* be).
  --transfers  single-deadline: best transfers from your squad, valued over the horizon, −4 hits.
  --plan       (default) FULL multi-week + chip optimizer:
                 * a joint MILP over the whole horizon that plans a transfer PATH — which GW to
                   make each move, when to roll a free transfer, and when a −4 hit is worth taking
                   (free transfers roll over, capped at 5; budget = squad value + bank);
                 * transparent chip-timing for Triple Captain / Bench Boost / Wildcard / Free Hit,
                   each scanning the horizon for its best gameweek and expected point gain.

All modes respect FPL rules (2/5/5/3, ≤3 per club, valid formation, captain). Selling price is
approximated by current price (exact preseason). Results are written to optimizer_runs; the web reads them.

    python -m fpl_worker.optimize --plan
"""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from datetime import datetime, timezone

import highspy
from dotenv import load_dotenv

from . import chip_case, db
from .fpl_client import FplClient
from .model import LAST_GW, MODEL_VERSION
from . import risk
from . import chase
import math
from . import model_lab
from .sync_team import CHIP_HALF_END, selling_prices
from .active_users import active_profiles

BUDGET = 1000  # £100.0m in tenths of a million (used by --fresh)
SQUAD_QUOTA = {"GK": 2, "DEF": 5, "MID": 5, "FWD": 3}
FORMATION_MIN = {"GK": 1, "DEF": 3, "MID": 2, "FWD": 1}
FORMATION_MAX = {"GK": 1, "DEF": 5, "MID": 5, "FWD": 3}
EXCLUDE_STATUS = {"i", "s", "u", "n"}
BENCH_WEIGHT = 0.1      # outfield bench: the share of his points expected to come on as an auto-sub
BENCH_WEIGHT_GK = 0.1   # bench GK: only plays if your starting GK misses. 0 / 0.03 tested 2026-10-18: one season
                        # +140-160, another -70; no consistent gain. Outfield 0.2 / 0.3 were worse almost everywhere.
HIT_COST = 4
# Lock / ban (profiles.plan_lock / plan_ban, migration 0026), set per user by run_plan like HIT_COST: a locked
# player is in the squad in every GW of the plan, a banned one in none (owned → sold this GW). Free Hit teams
# respect bans but not locks (a one-week team).
FORCE: dict[str, set[int]] = {"lock": set(), "ban": set()}
# Sticky plan (2027-01-01): the squad the previous plan kept after this GW's moves, fixed in week 0 while the old plan
# is valued on today's projections (_sticky). None = week 0 is free.
FIX0: set[int] | None = None
# A new plan replaces the previous one for the same GW only if it is worth this much more over the plan (the solver's
# objective, discounted xPts). Near-ties otherwise flipped the advice every 2-hour refresh (GW19: four flips between
# Dango -> Wirtz and Hill/Davis -> Mukiele in 16 hours, each one pushed to the user as "your plan changed").
STICKY_MARGIN = 1.0
# A Wildcard week rebuilds the squad, so many near-equal squads exist: the new one must win by more (GW20, 2 Jan: the
# Wildcard squad swapped 3 players for +1.15 over 5 GWs on one refresh).
STICKY_MARGIN_WC = 3.0
# Sticky chip (2027-01-02): the chip the previous plan played this GW ("" = none), set by run_plan for the main solve
# only. A plan with a different chip this GW must beat it by STICKY_MARGIN too: GW20's plan flipped between "Triple
# Captain + 1 transfer" and "Wildcard now" on six refreshes in a row, each pushed as "your plan changed", because the
# move-level sticky check above skips any plan whose chip differs. None = no previous plan to hold to.
PREV_CHIP0: str | None = None
# No churn (2027-01-01, the GW19 audit: GW18 sold Wirtz, GW19 bought him back, GW20's plan sold him again): a player
# bought can't be sold within CHURN_GWS GWs of buying him, and one sold can't be bought back within CHURN_GWS, inside
# the plan; RECENT_BUYS (player -> GWs since he was really bought, at week 0; 0 = bought for this GW) carries real
# purchases across re-plans. Exempt: a player projecting under CHURN_FIT that week (injured, suspended, dropped) and
# Wildcard / Free Hit weeks. None = off (replay-gated: optimizer_backtest --churn).
CHURN_GWS: int | None = None
CHURN_FIT = 1.0
RECENT_BUYS: dict[int, int] = {}
FT_CAP = 5              # 2026/27: free transfers accumulate up to 5
MIP_GAP = 0.01         # the path MILP stops once within this share of the best plan (1% ~ 3-4 pts over 8 GWs)
DECAY = 0.9            # discount future GWs in the objective (uncertainty grows with distance)
# Hit guard: a -4 this GW must pay for itself within this many GWs (the hit plan's projected XI points over
# those GWs, minus its hits, must beat the best plan without a hit now). None = off: the whole horizon decides.
HIT_PAYBACK_GWS: int | None = None
# Candidates beyond your current squad (bounds the MILP), per position: the best by projected points over
# the plan horizon, plus the best points-per-£ (cheap enablers that free budget for premiums).
POOL_TOP = {"GK": 8, "DEF": 25, "MID": 25, "FWD": 15}
POOL_VALUE = {"GK": 4, "DEF": 8, "MID": 8, "FWD": 5}
# A chip is recommended only if its MARGINAL gain (vs playing normally with your free transfers)
# clears a per-chip bar — set so ordinary single-gameweek plays don't fire. Chips are saved for
# Double/Blank gameweeks, where a Bench Boost / Triple Captain haul or a Free Hit swing is large.
# Halved 2026-10-13 after the season replay (optimizer_backtest --chips): bars x0.5 beat x1 in all three of
# 2023-24 .. 2025-26 (7,064 vs 6,909 pts); x0, x1.5 and x2 were worse.
# Wildcard value with follow-on transfers: after the rebuild week, keep making the plan's free transfers
# (banked FTs survive a Wildcard) instead of freezing the rebuilt squad, which undervalued the chip.
CHIP_SCAN = True   # value TC / BB / FH to the end of the chip's half (see _chip_plan); replay 7,794 vs 7,736 (2026-11-02)
WC_FOLLOW_ON = True   # replay 2023-26 with chips: 7,059 vs 6,965 pts (won 2 of 3 seasons, -9 in the third)
CHIP_THRESHOLDS = {"Triple Captain": 6.0, "Bench Boost": 9.0, "Wildcard": 4.0, "Free Hit": 4.0}
# (Superseded by JOINT_CHIPS, which plans chips with the transfers.) One chip at a time: the held chip that most
# clears its bar, played when its best week arrives.
# Scheduling every held chip to its own best week (bar 0 near expiry, or a bar shrinking over the last 3 / 6
# GWs) was replayed 2026-11-24 (8-GW plan, 2023-26) and lost: 7,617 / 7,714 / 7,617 vs 7,925 pts. Spending
# chips on modest early weeks costs more than the odd chip that expires unused.

# Chips planned WITH the transfers (_plan_chips) instead of valued afterwards on a fixed transfer path.
# Replay 2026-12-08 (8 GWs, chips, doubles/blanks hidden until 6 GWs ahead; 3 seasons x 3 runs incl. 2 with
# projections nudged +-5% to measure luck): avg 7,089 vs 7,048 for one chip at a time; with the plan's hit at 5,
# 7,102 and half the hits. Hold costs (HOLD_VISIBLE 1: 6,904), no look-ahead (7,130 single run) and FT_VALUE 1.5
# (6,949; old planner 7,084 vs 7,146) were worse or no better.
JOINT_CHIPS = True
CHIP_TAIL = True     # look ahead (squad held, no transfers) to the end of the chip's half
HOLD_SCALE = 1.0     # cost of using a chip while its half's end is out of view = its CHIP_THRESHOLDS bar x this
HOLD_VISIBLE = 0.0   # ... and once the end is in view: bar x this x (GWs left in the half / 19)
# A Free Hit team is the 11 highest projections of one week, so it collects the players the model has most overrated.
# Played at each of 125 past deadlines (2023-24 .. 2026-27 GW15, 2026-12-20) it was projected +5.1 over the planned team
# and really gained +0.3; the other chips matched (Triple Captain 8.1 / 7.8, Bench Boost 10.8 / 10.3, Wildcard 9.4 / 9.2).
FH_CORRECTION = 5.0  # points taken off every Free Hit's projected gain
WC_MIN_WEEKS = 4     # a Wildcard week needs this many GWs in view from it before it's named the best one
LOOK_WEEKS = 8       # look-ahead to GW38 (display only): transfers are rolled on in blocks of this many GWs, and a Wildcard
                     # is judged over this many GWs from its week, so every week is compared on the same length
FT_VALUE = 0.0       # worth of each FT still banked when the transfer plan ends

# Map our chip display names to FPL's internal codes (as they appear in chips_available).
CHIP_CODES = {"Triple Captain": "3xc", "Bench Boost": "bboost", "Wildcard": "wildcard", "Free Hit": "freehit"}


def _fetch_all_projections(sb) -> list[dict]:
    size, out, frm = 1000, [], 0
    while True:
        batch = (
            sb.table("projections").select("player_id, gw, x_pts")
            .eq("model_version", MODEL_VERSION)
            # A stable, unique order is required for paging: without it PostgREST may return pages in a
            # different order, so some rows come twice and others never (players then looked worth 0).
            .order("player_id").order("gw")
            .range(frm, frm + size - 1).execute().data
        )
        out.extend(batch)
        if len(batch) < size:
            return out
        frm += size


def load_pool(sb):
    """Returns (pool, gws, short_by_id, xp5_by_id, xpn_by_id, xp_by_gw).

    xp_by_gw[player_id][gw] is the per-gameweek projection — the raw material the multi-week
    solver and the chip evaluators need."""
    players = (
        sb.table("players")
        .select("fpl_id, web_name, position, team_id, now_cost, status")
        .execute()
        .data
    )
    teams = sb.table("teams").select("fpl_id, short_name").execute().data
    short_by_id = {t["fpl_id"]: t["short_name"] for t in teams}

    projs = _fetch_all_projections(sb)
    # Projections for a gameweek are deleted at the refresh after its deadline; until then, skip it here so an
    # on-demand plan never recommends moves for a gameweek that's already locked.
    now = datetime.now(timezone.utc).isoformat()
    locked = {r["gw"] for r in sb.table("gw_deadlines").select("gw").lte("deadline", now).execute().data}
    projs = [r for r in projs if r["gw"] not in locked]
    gws = sorted({r["gw"] for r in projs})
    next_gw = gws[0] if gws else None
    xp_by_gw: dict[int, dict[int, float]] = defaultdict(dict)
    xp5: dict[int, float] = defaultdict(float)
    xpn: dict[int, float] = {}
    for r in projs:
        v = r["x_pts"] or 0.0
        xp_by_gw[r["player_id"]][r["gw"]] = v
        xp5[r["player_id"]] += v
        if r["gw"] == next_gw:
            xpn[r["player_id"]] = v

    pool = []
    for p in players:
        if p["status"] in EXCLUDE_STATUS or p["position"] not in SQUAD_QUOTA or p["now_cost"] is None:
            continue
        pool.append(_entry(p, short_by_id, xp5, xpn, is_current=False))
    return pool, gws, short_by_id, dict(xp5), xpn, {k: dict(v) for k, v in xp_by_gw.items()}


def _entry(p: dict, short_by_id, xp5, xpn, is_current: bool) -> dict:
    return {
        "fpl_id": p["fpl_id"],
        "web_name": p["web_name"],
        "position": p["position"],
        "team_id": p["team_id"],
        "team_short": short_by_id.get(p["team_id"], "?"),
        "cost": p["now_cost"],  # buy price for pool, sell price for current (approx)
        "xp5": round(xp5.get(p["fpl_id"], 0.0), 3),
        "xpn": round(xpn.get(p["fpl_id"], 0.0), 3),
        "is_current": is_current,
    }


# Exact pool (2026-12-25): instead of a top-N shortlist, drop only players who can never be in a best plan. A player
# is dropped when cheaper-or-equal players of his position beat-or-match him in EVERY gameweek (and as captain), and
# those players come from at least SQUAD_QUOTA[pos] + 5 different clubs: a plan holding him has at most quota-1
# others of his position and at most 5 full clubs, so one of them is always free to take his place for the same
# price or less and no fewer points. Lossless by construction; the solver just has more players to search.
POOL_EXACT = False
# Bench Boost spread (2026-12-25): in the Bench Boost week every player scores, so the split into XI and bench means
# nothing there (a first version capped bench players per club and the solver just moved one into the XI). What can
# sink a Bench Boost together is cheap defence from one club: at most BB_CHEAP_DEF_CLUB_MAX keepers/defenders costing
# up to BB_CHEAP_PRICE (tenths of £m) per club in that week's squad. Locked players don't count. None = off.
# Shipped on a replay of 7,691 vs 7,627, but that replay read stale 2 Nov (rules-v8) projections. On rules-v9
# projections (opt-replay run 51796720140): 2,314 / 2,537 / 2,123 = 6,974 vs 7,098 without, so it is off again.
BB_CHEAP_DEF_CLUB_MAX: int | None = None
BB_CHEAP_PRICE = 45
SOLVE_STATS = {"solves": 0, "time_limit": 0}  # path solves this run and how many stopped on the clock


def _dominated(cands: list[dict], pos: str, xp: dict, gws: list[int], cap: dict | None, banned: set[int]) -> set[int]:
    def vec(p):
        v = [xp.get(p["fpl_id"], {}).get(g, 0.0) for g in gws]
        if cap is not None:
            v += [cap.get(p["fpl_id"], {}).get(g, 0.0) for g in gws]
        return v
    need = SQUAD_QUOTA[pos] + 5
    rows = sorted(((p["cost"], vec(p), p) for p in cands), key=lambda r: (r[0], r[2]["fpl_id"]))
    out: set[int] = set()
    for k, (c, v, p) in enumerate(rows):
        clubs = set()
        for c2, v2, q in rows[:k]:  # sorted by cost then id: everyone before him costs no more (ties: lower id)
            if q["fpl_id"] in banned or q["team_id"] in clubs:
                continue
            if all(a >= b for a, b in zip(v2, v)):
                clubs.add(q["team_id"])
                if len(clubs) >= need:
                    out.add(p["fpl_id"])
                    break
    return out


def _bounded_universe(current: list[dict], pool: list[dict], xp: dict | None = None, gws: list[int] | None = None,
                      cap: dict | None = None) -> list[dict]:
    """Your current squad + per-position candidates ranked on `xp5` (set to the plan horizon's total by
    _set_horizon_xp): the top POOL_TOP by points and the top POOL_VALUE by points per £. With POOL_EXACT (and the
    per-GW values the solver will use), every candidate except the provably dominated ones."""
    have = {c["fpl_id"] for c in current}
    if POOL_EXACT and xp is not None and gws:
        banned = set(FORCE.get("ban") or [])
        extra = []
        for pos in SQUAD_QUOTA:
            cands = [p for p in pool if p["position"] == pos and p["fpl_id"] not in have]
            drop = _dominated(cands, pos, xp, list(gws), cap, banned)
            extra += [p for p in cands if p["fpl_id"] not in drop]
        return _canonical(current + extra)
    extra: dict[int, dict] = {}
    for pos in SQUAD_QUOTA:
        cands = [p for p in pool if p["position"] == pos and p["fpl_id"] not in have]
        for p in sorted(cands, key=lambda p: (-p["xp5"], p["fpl_id"]))[:POOL_TOP[pos]]:
            extra[p["fpl_id"]] = p
        for p in sorted(cands, key=lambda p: (-p["xp5"] / max(p["cost"], 1), p["fpl_id"]))[:POOL_VALUE[pos]]:
            extra[p["fpl_id"]] = p
    return _canonical(current + list(extra.values()))


def _canonical(universe: list[dict]) -> list[dict]:
    """R1 (deterministic planner): the solver sees players in one fixed order (by FPL id), whatever order the
    database or the caller supplied them in. HiGHS stops at the first plan within MIP_GAP of the best, and which
    plan that is depends on the order of columns and rows; a fixed order makes the same inputs give the same plan
    (and the season replay the same score). Ties in the shortlist above break on FPL id for the same reason."""
    return sorted(universe, key=lambda p: p["fpl_id"])


def _set_horizon_xp(entries: list[dict], xp_by_gw: dict, gws: list[int]) -> None:
    """Point each entry's `xp5` at its total over the plan's gameweeks (not the whole season)."""
    for e in entries:
        e["xp5"] = round(sum(xp_by_gw.get(e["fpl_id"], {}).get(g, 0.0) for g in gws), 3)


# --- valid best XI (formation-aware), used by the chip evaluators --------------

def _best_xi(players: list[dict]) -> tuple[float, list[dict], list[dict]]:
    """Given 15 players (each with 'position' and 'xp'), pick the highest-scoring legal XI.
    Returns (xi_value, starters, bench). Enumerates the 8 valid outfield shapes."""
    byp = {P: sorted((p for p in players if p["position"] == P), key=lambda x: -x["xp"]) for P in SQUAD_QUOTA}
    if not byp["GK"]:
        return 0.0, [], players
    gk = byp["GK"][:1]
    best: tuple[float, list[dict]] | None = None
    for d in range(3, 6):
        for m in range(2, 6):
            for f in range(1, 4):
                if d + m + f != 10:
                    continue
                if len(byp["DEF"]) < d or len(byp["MID"]) < m or len(byp["FWD"]) < f:
                    continue
                xi = gk + byp["DEF"][:d] + byp["MID"][:m] + byp["FWD"][:f]
                val = sum(p["xp"] for p in xi)
                if best is None or val > best[0]:
                    best = (val, xi)
    if best is None:
        return 0.0, [], players
    val, xi = best
    xi_ids = {p["fpl_id"] for p in xi}
    bench = [p for p in players if p["fpl_id"] not in xi_ids]
    return val, xi, bench


def _owned_at_gw(owned: list[dict], xp_by_gw: dict, gw: int) -> list[dict]:
    return [
        {"position": o["position"], "fpl_id": o["fpl_id"], "web_name": o["web_name"],
         "xp": xp_by_gw.get(o["fpl_id"], {}).get(gw, 0.0)}
        for o in owned
    ]


def _gw_flags(sb, gws) -> dict[int, dict]:
    """Classify each gameweek by its fixture schedule → {gw: {"type": "DGW"|"BGW"|"", "n": int}}.

    A **Double GW** is one where some clubs play twice (n = how many double); a **Blank GW** is one
    where some clubs have no fixture (n = how many blank). This is what makes chip timing
    fixture-aware: Bench Boost / Triple Captain want a DGW (more of your players play), Free Hit
    wants a BGW (your normal squad is short of starters). Preseason the schedule is all single
    fixtures, so every GW is "" — the flags light up once the season's DGWs/BGWs are announced
    (fixtures move for cup ties). The projections themselves already sum both legs of a DGW, so the
    gains react automatically; these flags make the *reason* explicit in the recommendation."""
    fx = sb.table("fixtures").select("gw, team_h, team_a, finished").execute().data
    all_teams = set()
    for f in fx:
        for k in ("team_h", "team_a"):
            if f[k]:
                all_teams.add(f[k])
    n_teams = len(all_teams) or 20
    flags: dict[int, dict] = {}
    for gw in gws:
        cnt: dict[int, int] = defaultdict(int)
        for f in fx:
            if f["gw"] == gw and not f["finished"]:
                for k in ("team_h", "team_a"):
                    if f[k]:
                        cnt[f[k]] += 1
        if not cnt:
            flags[gw] = {"type": "", "n": 0}
            continue
        doubling = sum(1 for c in cnt.values() if c >= 2)
        blanking = n_teams - len(cnt)
        if doubling:
            flags[gw] = {"type": "DGW", "n": doubling}
        elif blanking > 0:
            flags[gw] = {"type": "BGW", "n": blanking}
        else:
            flags[gw] = {"type": "", "n": 0}
    return flags


def _bench_w(position: str) -> float:
    return BENCH_WEIGHT_GK if position == "GK" else BENCH_WEIGHT


# --- single-squad MILP (used by --fresh, --transfers, and the chip evaluators) --

def _solve(universe: list[dict], budget: int, current_count: int, free_transfers: int) -> dict:
    """Core MILP over `universe` (each entry has cost/xp5/xpn/position/team_id/is_current)."""
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("threads", 1)  # deterministic: same inputs, same plan (parallel search varies run to run)
    n = len(universe)
    squad = [h.addBinary() for _ in range(n)]
    start = [h.addBinary() for _ in range(n)]
    cap = [h.addBinary() for _ in range(n)]

    pos = [u["position"] for u in universe]
    cost = [u["cost"] for u in universe]
    val = [u["xp5"] for u in universe]
    vnext = [u["xpn"] for u in universe]
    team = [u["team_id"] for u in universe]
    cur = [1 if u["is_current"] else 0 for u in universe]

    h.addConstr(sum(squad[i] for i in range(n)) == 15)
    h.addConstr(sum(cost[i] * squad[i] for i in range(n)) <= budget)
    for P, q in SQUAD_QUOTA.items():
        h.addConstr(sum(squad[i] for i in range(n) if pos[i] == P) == q)
    for t in sorted(set(team)):
        idxs = [i for i in range(n) if team[i] == t]
        if len(idxs) > 3:
            h.addConstr(sum(squad[i] for i in idxs) <= 3)
    for i in range(n):
        h.addConstr(start[i] <= squad[i])
        h.addConstr(cap[i] <= start[i])
    h.addConstr(sum(start[i] for i in range(n)) == 11)
    for P in SQUAD_QUOTA:
        s = sum(start[i] for i in range(n) if pos[i] == P)
        h.addConstr(s >= FORMATION_MIN[P])
        h.addConstr(s <= FORMATION_MAX[P])
    h.addConstr(sum(cap[i] for i in range(n)) == 1)

    # transfers = current players sold = current_count - (current players kept).
    # paid (>=0) absorbs transfers beyond the free allowance; penalised so it sits at max(0, ...).
    paid = h.addVariable(0, 15)
    kept = sum(squad[i] for i in range(n) if cur[i])
    h.addConstr(paid >= current_count - kept - free_transfers)

    h.maximize(
        sum(val[i] * start[i] for i in range(n))
        + sum(vnext[i] * cap[i] for i in range(n))
        + sum(_bench_w(pos[i]) * val[i] * (squad[i] - start[i]) for i in range(n))
        - HIT_COST * paid
    )
    if h.getModelStatus() != highspy.HighsModelStatus.kOptimal:
        raise RuntimeError(f"optimizer status: {h.getModelStatus()}")

    picked = []
    for i in range(n):
        if round(h.val(squad[i])) == 1:
            picked.append(
                {
                    **{k: universe[i][k] for k in ("fpl_id", "web_name", "position", "team_short", "cost", "xp5", "xpn", "is_current")},
                    "now_cost": universe[i]["cost"],
                    "is_start": round(h.val(start[i])) == 1,
                    "is_captain": round(h.val(cap[i])) == 1,
                }
            )
    return {"squad": picked, "paid": round(h.val(paid))}


# --- multi-week transfer-path MILP --------------------------------------------

def _solve_path(universe, budget, current_ids, ft0, gws, xp_by_gw, ft_unlimited=False, time_limit=120.0,
                no_hit_now=False, sched=None, fh_val=None, tail=0, ft_value=0.0):
    """Joint MILP across the whole horizon: choose the squad, XI, captain, and transfers for
    EVERY gameweek at once, so the solver decides *when* to transfer, *when* to roll a free
    transfer, and *when* a −4 hit pays off. Free transfers roll over (cap FT_CAP); each GW's
    squad must be affordable within `budget` (= your squad value + bank).

    Chips planned with the transfers (_plan_chips): sched = {chip: GW index}. Each is a change to this model,
    so the transfers around it are re-planned for it: Triple Captain counts the captain once more, Bench Boost
    counts the bench in full, Wildcard makes that GW's transfers free, Free Hit fields a one-week squad worth
    fh_val (no permanent moves that GW, and the squad you keep isn't scored then). Wildcard / Free Hit keep the
    banked FTs exactly (no +1 that week). tail: the last `tail` GWs are look-ahead weeks with no transfers (the
    squad is held), so chips can be timed to the end of their half. ft_value: worth of each FT still banked
    when the transfer plan ends."""
    H = len(gws)
    sched = sched or {}
    chip_at = {gi: c for c, gi in sched.items()}
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("threads", 1)  # deterministic: same inputs, same plan (parallel search varies run to run)
    h.setOptionValue("time_limit", time_limit)
    h.setOptionValue("mip_rel_gap", MIP_GAP)
    n = len(universe)
    ids = [u["fpl_id"] for u in universe]
    pos = [u["position"] for u in universe]
    cost = [u["cost"] for u in universe]
    team = [u["team_id"] for u in universe]
    init = [1 if ids[i] in current_ids else 0 for i in range(n)]
    xp = [[xp_by_gw.get(ids[i], {}).get(g, 0.0) for g in gws] for i in range(n)]
    # Lab captain rule: the armband goes to the best captain VALUE (floor / ceiling / differential, captain_value);
    # every number reported stays plain expected points.
    cv = RULES.get("capv")
    capx = [[cv.get(ids[i], {}).get(g, xp[i][gi]) for gi, g in enumerate(gws)] for i in range(n)] if cv else xp
    # Lab "keep money in the bank": never spend below min_bank (or below today's bank if it's already less).
    bank0 = budget - sum(cost[i] * init[i] for i in range(n))
    spend_cap = budget - min(RULES.get("min_bank", 0), max(bank0, 0))

    own = [[h.addBinary() for _ in range(H)] for _ in range(n)]
    start = [[h.addBinary() for _ in range(H)] for _ in range(n)]
    cap = [[h.addBinary() for _ in range(H)] for _ in range(n)]
    # buy/sell can be continuous in [0,1]: the squad transitions (integer) force them integral.
    buy = [[h.addVariable(0, 1) for _ in range(H)] for _ in range(n)]
    sell = [[h.addVariable(0, 1) for _ in range(H)] for _ in range(n)]
    free = [h.addVariable(0, 15) for _ in range(H)]  # free transfers available going into GW g (0 once used up)
    pen = [h.addVariable(0, 15) for _ in range(H)]        # paid (hit) transfers at GW g

    teams = sorted(set(team))
    for i in range(n):
        if ids[i] in FORCE["lock"] or ids[i] in FORCE["ban"]:
            for g in range(H):
                h.addConstr(own[i][g] == (1 if ids[i] in FORCE["lock"] else 0))
        if FIX0 is not None:
            h.addConstr(own[i][0] == (1 if ids[i] in FIX0 else 0))
    # Buy-backs: a player you own counts at his SELLING price only while you keep him. Once sold, buying him back
    # costs today's price (2026-12-26: plans sold a risen player and bought him back at his old selling price, so
    # later weeks overspent by £0.1-0.4m). kept[i][g] = still held since the start; own - kept = bought back.
    rebuy = {i: universe[i]["buy_cost"] - cost[i] for i in range(n)
             if init[i] and universe[i].get("buy_cost", cost[i]) > cost[i]}
    kept = {i: [h.addBinary() for _ in range(H)] for i in rebuy}
    for i, k in kept.items():
        for g in range(H):
            h.addConstr(k[g] <= own[i][g])
            if g:
                h.addConstr(k[g] <= k[g - 1])
    if CHURN_GWS:
        free_wk = {gi for gi, c in chip_at.items() if c in ("Wildcard", "Free Hit")}
        for i in range(n):
            a = RECENT_BUYS.get(ids[i])
            for g in range(H):
                if g in free_wk:
                    continue
                if xp[i][g] >= CHURN_FIT:  # he still plays: no selling a recent buy
                    if a is not None and a + g < CHURN_GWS:
                        h.addConstr(sell[i][g] == 0)
                    for k in range(1, CHURN_GWS):
                        if g - k >= 0 and (g - k) not in free_wk:
                            h.addConstr(buy[i][g - k] + sell[i][g] <= 1)
                for k in range(1, CHURN_GWS):  # no buying back a player sold in the last CHURN_GWS - 1 weeks
                    if g - k >= 0 and (g - k) not in free_wk:
                        h.addConstr(sell[i][g - k] + buy[i][g] <= 1)
    for g in range(H):
        h.addConstr(sum(own[i][g] for i in range(n)) == 15)
        h.addConstr(sum(cost[i] * own[i][g] for i in range(n))
                    + sum(rebuy[i] * (own[i][g] - kept[i][g]) for i in rebuy) <= spend_cap)
        for P, q in SQUAD_QUOTA.items():
            h.addConstr(sum(own[i][g] for i in range(n) if pos[i] == P) == q)
        for t in teams:
            idxs = [i for i in range(n) if team[i] == t]
            if len(idxs) > 3:
                h.addConstr(sum(own[i][g] for i in idxs) <= 3)
            cheap_def = [i for i in idxs if pos[i] in ("GK", "DEF") and cost[i] <= BB_CHEAP_PRICE
                         and ids[i] not in FORCE["lock"]]  # locks can't be made infeasible
            if BB_CHEAP_DEF_CLUB_MAX is not None and chip_at.get(g) == "Bench Boost" and len(cheap_def) > BB_CHEAP_DEF_CLUB_MAX:
                h.addConstr(sum(own[i][g] for i in cheap_def) <= BB_CHEAP_DEF_CLUB_MAX)
        for i in range(n):
            h.addConstr(start[i][g] <= own[i][g])
            h.addConstr(cap[i][g] <= start[i][g])
        h.addConstr(sum(start[i][g] for i in range(n)) == 11)
        for P in SQUAD_QUOTA:
            s = sum(start[i][g] for i in range(n) if pos[i] == P)
            h.addConstr(s >= FORMATION_MIN[P])
            h.addConstr(s <= FORMATION_MAX[P])
        h.addConstr(sum(cap[i][g] for i in range(n)) == 1)

        # squad transitions: own[g] - own[g-1] = buy - sell (own[-1] = your current squad)
        for i in range(n):
            prev = init[i] if g == 0 else own[i][g - 1]
            h.addConstr(own[i][g] - prev == buy[i][g] - sell[i][g])
            if chip_at.get(g) == "Wildcard":
                h.addConstr(buy[i][g] + sell[i][g] <= 1)  # free transfers: no phantom sell-and-rebuy of a kept player

        tf = sum(buy[i][g] for i in range(n))     # transfers made this GW (= number bought)
        if g >= H - tail or chip_at.get(g) == "Free Hit":
            h.addConstr(tf == 0)                   # look-ahead week (squad held) / Free Hit week (moves revert)
        elif RULES.get("max_moves") and chip_at.get(g) != "Wildcard" and not (ft_unlimited and g == 0):
            h.addConstr(tf <= RULES["max_moves"])  # Lab rule: at most this many transfers in a week
        if chip_at.get(g) != "Wildcard":           # a Wildcard week's transfers are all free
            h.addConstr(pen[g] >= tf - free[g])    # anything over the free allowance is a hit
            h.addConstr(pen[g] <= tf)              # and no hit without a transfer (a "phantom" hit can't bank an FT)
        if g == 0:
            h.addConstr(free[0] == ft0)            # your actual FT (or unlimited, preseason); fixed, so the
                                                   # 1% solver gap can't leave a pointless hit in the plan
            if no_hit_now:
                h.addConstr(pen[0] <= 0)           # hit guard's alternative: this GW's moves within the free ones
        elif ft_unlimited and g == 1:
            # Preseason is unlimited only before GW1; the in-season FT clock then starts at 1.
            h.addConstr(free[1] <= 1)
            h.addConstr(free[1] <= FT_CAP)
        elif chip_at.get(g - 1) in ("Wildcard", "Free Hit"):
            h.addConstr(free[g] <= free[g - 1])    # the chip keeps your banked FTs exactly (sync_team)
        else:
            # free transfers actually consumed last GW = tf[g-1] - pen[g-1]; you gain +1 (capped).
            used_prev = sum(buy[i][g - 1] for i in range(n)) - pen[g - 1]
            h.addConstr(free[g] <= free[g - 1] - used_prev + 1)
            h.addConstr(free[g] <= FT_CAP)

    def week_w(g):  # (captain extra, bench weight multiplier override) for the chip played in GW g
        c = chip_at.get(g)
        return (2.0 if c == "Triple Captain" else 1.0), (c == "Bench Boost")

    obj = (
        sum(DECAY ** g * (xp[i][g] * start[i][g] + week_w(g)[0] * capx[i][g] * cap[i][g]
                          + (1.0 if week_w(g)[1] else _bench_w(pos[i])) * xp[i][g] * (own[i][g] - start[i][g]))
            for i in range(n) for g in range(H) if chip_at.get(g) != "Free Hit")
        - HIT_COST * sum(pen[g] for g in range(H))
    )
    if ft_value:
        # FTs banked after the transfer plan's last GW (they carry into the weeks it doesn't cover).
        last = H - tail - 1
        end_free = h.addVariable(0, FT_CAP)
        if chip_at.get(last) in ("Wildcard", "Free Hit"):
            h.addConstr(end_free <= free[last])
        else:
            h.addConstr(end_free <= free[last] - (sum(buy[i][last] for i in range(n)) - pen[last]) + 1)
        obj = obj + ft_value * end_free
    h.maximize(obj)

    status = h.getModelStatus()
    if status not in (highspy.HighsModelStatus.kOptimal, highspy.HighsModelStatus.kTimeLimit):
        raise RuntimeError(f"path optimizer status: {status}")
    if status == highspy.HighsModelStatus.kTimeLimit:  # a plan cut short by the clock: counted so it can't go unnoticed
        SOLVE_STATS["time_limit"] += 1
        print(f"  WARNING: path solve hit its {time_limit:.0f}s limit (gap {h.getInfo().mip_gap:.4f}); best plan found so far used")
    SOLVE_STATS["solves"] += 1
    objective = h.getInfo().objective_function_value + sum(DECAY ** gi * (fh_val or 0.0)
                                                           for c, gi in sched.items() if c == "Free Hit")

    def squad_at(g):
        out = []
        for i in range(n):
            if round(h.val(own[i][g])) == 1:
                u = universe[i]
                out.append({
                    **{k: u[k] for k in ("fpl_id", "web_name", "position", "team_short", "cost", "xp5", "xpn", "is_current")},
                    "now_cost": u["cost"],
                    "is_start": round(h.val(start[i][g])) == 1,
                    "is_captain": round(h.val(cap[i][g])) == 1,
                    "_xp": xp[i][g],
                })
        if chip_at.get(g) in ("Bench Boost", "Free Hit"):
            # The solver isn't rewarded for the XI in these weeks (Bench Boost scores all 15; a Free Hit week's
            # kept squad isn't fielded), so its pick is arbitrary: use the best XI + captain instead.
            _, xi, _ = _best_xi([{**p, "xp": p["_xp"]} for p in out])
            ids = {p["fpl_id"] for p in xi}
            capt = max(xi, key=lambda p: p["xp"])["fpl_id"] if xi else None
            for p in out:
                p["is_start"], p["is_captain"] = p["fpl_id"] in ids, p["fpl_id"] == capt
        # Vice-captain: the next-best starter (takes the armband if the captain doesn't play).
        # Bench order: FPL's sub GK sits first; outfield subs ordered by projected points, so the
        # likeliest-to-score comes on first when a starter misses out.
        starters = sorted((p for p in out if p["is_start"] and not p["is_captain"]), key=lambda p: -p["_xp"])
        if starters:
            starters[0]["is_vice"] = True
        bench = sorted((p for p in out if not p["is_start"]), key=lambda p: (p["position"] != "GK", -p["_xp"]))
        for k, p in enumerate(bench, 1):
            p["bench_order"] = k
        for p in out:
            p.setdefault("is_vice", False)
            del p["_xp"]
        return out

    idx = {u["fpl_id"]: i for i, u in enumerate(universe)}
    path, xi_by_gw, cap_by_gw, hits_total = [], [], [], 0
    # Free transfers by FPL's rule, walked week by week: the solver's `free` only has to stay at or below the real
    # count, so in weeks where it doesn't matter it can sit lower (2026-12-26: a plan showed 0 free after a 1-FT
    # week, so "free transfers next week" read 1 instead of 2).
    ft_now = ft0
    for g in range(H - tail):
        ins = [_slim(universe[i]) for i in range(n) if round(h.val(buy[i][g])) == 1]
        outs = [_slim(universe[i]) for i in range(n) if round(h.val(sell[i][g])) == 1]
        # FPL's rule, not the solver's slack variable: a hit is each transfer beyond the free ones.
        free_g = ft_now
        hits_g = 0 if chip_at.get(g) in ("Wildcard", "Free Hit") else max(0, len(ins) - free_g)
        if chip_at.get(g) in ("Wildcard", "Free Hit"):
            pass                                   # the chip keeps your banked FTs
        elif ft_unlimited and g == 0:
            ft_now = 1                             # preseason: the in-season clock starts at 1
        else:
            ft_now = min(FT_CAP, max(0, free_g - len(ins)) + 1)
        # What this GW's moves are worth on their own: projected pts of the players coming in minus those going
        # out, over the rest of the plan, then minus the real hit cost. Shown on the Optimizer page.
        added = (sum(xp[i][gj] for i in range(n) if round(h.val(buy[i][g])) == 1 for gj in range(g, H))
                 - sum(xp[i][gj] for i in range(n) if round(h.val(sell[i][g])) == 1 for gj in range(g, H)))
        hits_total += hits_g
        if chip_at.get(g) in ("Bench Boost", "Free Hit"):
            # The squad's best XI + captain (see squad_at), so "planned" compares like with like vs holding.
            sq_g = squad_at(g)
            xi_g = sum(xp[idx[p["fpl_id"]]][g] for p in sq_g if p["is_start"])
            cap_g = sum(xp[idx[p["fpl_id"]]][g] for p in sq_g if p["is_captain"])
        else:
            xi_g = sum(xp[i][g] for i in range(n) if round(h.val(start[i][g])) == 1)
            cap_g = sum(xp[i][g] for i in range(n) if round(h.val(cap[i][g])) == 1)
        xi_by_gw.append(round(xi_g, 2))
        cap_by_gw.append(round(cap_g, 2))
        path.append({
            "gw": gws[g],
            "in": ins,
            "out": outs,
            "num": len(ins),
            "hits": hits_g,
            "free": free_g,
            "added": round(added, 1),
            "net": round(added - 4 * hits_g, 1),
            "xi": round(fh_val if chip_at.get(g) == "Free Hit" else xi_g + cap_g, 2),  # XI incl. captain double
            "chip": chip_at.get(g),
        })
    # FPL's real -4 per hit (HIT_COST is only what the plan charges itself while choosing).
    planned_pts = round(sum(xi_by_gw) + sum(cap_by_gw) - 4 * hits_total, 1)
    plan_squads = [squad_at(g) for g in range(H)]  # the 15 owned each GW (look-ahead weeks included)
    hits_by_gw = [step["hits"] for step in path]
    res = {"gw0_squad": plan_squads[0], "path": path, "hits_total": hits_total, "objective": objective,
           "planned_pts": planned_pts, "plan_squads": plan_squads[:H - tail], "all_squads": plan_squads,
           "hits_by_gw": hits_by_gw}
    if HIT_PAYBACK_GWS and not no_hit_now and not ft_unlimited and not sched and path[0]["hits"] > 0:
        # Hit guard: re-plan with no hit this GW and keep the hit only if, over the next HIT_PAYBACK_GWS GWs,
        # its projected XI (incl. captain) minus FPL's real -4 per hit beats that no-hit plan.
        alt = _solve_path(universe, budget, current_ids, ft0, gws, xp_by_gw, ft_unlimited, time_limit, no_hit_now=True)
        k = min(HIT_PAYBACK_GWS, H)
        val = lambda r: sum(st["xi"] - 4 * st["hits"] for st in r["path"][:k])  # noqa: E731
        if val(alt) >= val(res):
            return alt
    return res


def _fh_squad(fh_pool: list[dict], budget: int, xp_by_gw: dict, g: int) -> tuple[float, list[dict]]:
    """The best one-week squad for GW g within budget (any player): a Free Hit's team, and its XI + captain."""
    # fh_pool is your squad + every player, so an owned player is listed twice: keep his first (owned) entry,
    # at his selling price, or the solver can pick both copies (e.g. Haaland twice).
    first = {}
    for u in fh_pool:
        if u["fpl_id"] not in FORCE["ban"]:
            first.setdefault(u["fpl_id"], u)
    uni = [{**u, "is_current": False, "xp5": xp_by_gw.get(u["fpl_id"], {}).get(g, 0.0),
            "xpn": xp_by_gw.get(u["fpl_id"], {}).get(g, 0.0)} for u in first.values()]
    uni = [u for u in uni if u["xp5"] > 0.5] or uni
    sq = _solve(uni, budget, current_count=0, free_transfers=15)["squad"]
    return _plan_val_at(sq, xp_by_gw, g)["xi_cap"], sq


def _plan_chips(universe, fh_pool, budget, current_ids, ft0, gws, xp_by_gw, held: set[str], tail: int,
                time_limit=60.0, ft_value=0.0, log=None, played: str | None = None, skip: str | None = None) -> dict:
    """Plan transfers and chips together. Free Hit and Wildcard change the transfers around them, so each
    candidate week is re-planned in full (_solve_path with sched); Triple Captain and Bench Boost are then
    placed on that plan's best remaining weeks (captain / bench points) and the final plan is solved with all of
    them. A chip is used only if it beats its hold cost: the value of keeping it for weeks not in view.
    held: chips still held in gws[0]'s half; the other half (if in view) has a full set.
    played: a chip the user has already activated for gws[0] in FPL (profiles.active_chip, migration 0039). It is
    fixed in week 0 and never searched or dropped; the other chips are planned around it.
    skip: a chip the user said "Not this week" to (user_metadata.chip_skip): kept out of week 0, later weeks still open."""
    H = len(gws)
    cur_end = CHIP_HALF_END if gws[0] <= CHIP_HALF_END else LAST_GW

    def weeks(c):  # (allowed GW indexes, hold cost) for chip c: this half if held, else the next half
        lo, hi = (gws[0], cur_end) if c in held else (cur_end + 1, LAST_GW)
        gis = [i for i, g in enumerate(gws) if lo <= g <= hi and not (c == "Wildcard" and i >= H - tail)
               and chip_allowed(c, g) and not (c == skip and i == 0)]
        if gws[-1] >= hi:
            hold = CHIP_THRESHOLDS[c] * HOLD_VISIBLE * (hi - gws[0] + 1) / 19
        else:
            hold = CHIP_THRESHOLDS[c] * HOLD_SCALE
        return gis, hold

    allowed = {c: weeks(c) for c in CHIP_CODES}
    cache: dict = {}

    def run(sched: dict, fh=None):
        key = tuple(sorted(sched.items()))
        if key not in cache:
            try:
                cache[key] = _solve_path(universe, budget, current_ids, ft0, gws, xp_by_gw, time_limit=time_limit,
                                         sched=sched, fh_val=fh[0] if fh else None, tail=tail, ft_value=ft_value)
            except RuntimeError:
                # e.g. a Free Hit week that would hold a squad breaking a rule (a player moved to a club you
                # already have 3 from); that week can't carry this chip.
                if not sched:
                    raise
                cache[key] = None
        r = cache[key]
        # Sticky chip: the previous plan's choice for this GW gets STICKY_MARGIN in the comparison only (never in the
        # objective reported), so a near-tie keeps the advice instead of flipping it.
        hold = STICKY_MARGIN if PREV_CHIP0 is not None and next((c for c, gi in sched.items() if gi == 0), "") == PREV_CHIP0 else 0.0
        return r, (float("-inf") if r is None else r["objective"] - sum(allowed[c][1] for c in sched) + hold)

    base_s, fh_pick = ({played: 0} if played else {}), None
    if played == "Free Hit":
        v0, sq0 = _fh_squad(fh_pool, budget, xp_by_gw, gws[0])
        fh_pick = (v0, sq0, 0.0)
    base, best_v = run(base_s, fh_pick)
    if base is None:
        raise RuntimeError(f"no legal plan with {played} in GW{gws[0]}")
    best_s, best_r = dict(base_s), base
    # Free Hit: candidate weeks = where a one-week squad beats the planned team most.
    fh_opts = {}
    for gi in ([] if played == "Free Hit" else [k for k in allowed["Free Hit"][0] if not (played and k == 0)]):
        try:
            v, sq = _fh_squad(fh_pool, budget, xp_by_gw, gws[gi])
        except RuntimeError:  # no legal 15 from the players who play that week: no Free Hit there
            continue
        v -= FH_CORRECTION
        fh_opts[gi] = (v, sq, v - _plan_val_at(base["all_squads"][gi], xp_by_gw, gws[gi])["xi_cap"])
    for gi in sorted(fh_opts, key=lambda k: -fh_opts[k][2])[:3]:
        r, v = run({**base_s, "Free Hit": gi}, fh_opts[gi])
        if v > best_v:
            best_s, best_r, best_v, fh_pick = {**base_s, "Free Hit": gi}, r, v, fh_opts[gi]
    no_wc = run({c: gi for c, gi in best_s.items() if c != "Wildcard"}, fh_pick)[0]  # what a Wildcard is measured against
    # Wildcard: the next few transfer weeks (a later one is re-checked when it comes into range).
    for gi in [k for k in allowed["Wildcard"][0] if k <= 3 and k not in best_s.values() and played != "Wildcard"]:
        r, v = run({**best_s, "Wildcard": gi}, fh_pick)
        if v > best_v:
            best_s, best_r, best_v = {**best_s, "Wildcard": gi}, r, v
    # Triple Captain / Bench Boost on the best remaining week of that plan.
    sq = best_r["all_squads"]
    for c in ("Triple Captain", "Bench Boost"):
        if c == played:
            continue
        gis, hold = allowed[c]
        gains = {}
        for gi in gis:
            if gi in best_s.values():
                continue
            pv = _plan_val_at(sq[gi], xp_by_gw, gws[gi])
            gains[gi] = DECAY ** gi * (pv["cap"] if c == "Triple Captain" else
                                       sum((1 - BENCH_WEIGHT) * xp_by_gw.get(b, {}).get(gws[gi], 0.0) for b in pv["bench_ids"]))
        if gains:
            gi = max(gains, key=gains.get)
            if gains[gi] > hold:
                best_s[c] = gi
    if any(c in best_s for c in ("Triple Captain", "Bench Boost")):
        r, v = run(best_s, fh_pick)
        if r is not None:
            best_r, best_v = r, v
        else:
            best_s = {c: gi for c, gi in best_s.items() if c not in ("Triple Captain", "Bench Boost") or c == played}
    if log is not None:
        log.append({c: gws[gi] for c, gi in best_s.items()})
    best_r["sched"] = {c: gws[gi] for c, gi in best_s.items()}
    best_r["sched_gws"] = list(gws)
    best_r["fh_squad"] = fh_pick[1] if fh_pick and "Free Hit" in best_s else None
    best_r["fh_value"] = fh_pick[0] if fh_pick and "Free Hit" in best_s else None
    best_r["no_wc"] = no_wc if "Wildcard" in best_s else None
    best_r["no_chip"] = base if len(best_s) > len(base_s) else None
    best_r["chip_holds"] = {c: round(allowed[c][1], 2) for c in allowed}
    return best_r


# --- chip timing --------------------------------------------------------------
# Every chip is valued as its MARGINAL gain over playing normally: the baseline is the squad you
# would actually field that week along the planned transfer path (which already spends your free
# transfers), NOT a frozen "do nothing" squad. That is the fix for the nonsense "Wildcard in GW1"
# result — preseason your normal transfers are already unlimited/free, so a Wildcard adds ~0.

# Points first (2026-12-18): a play style may only choose between near-equal plans. Its plan is used when it gives up
# at most STYLE_MARGIN plain expected points this GW and per GW over the plan vs the Balanced plan; otherwise the
# Balanced plan is used. Projections are noisier than this, so a style still decides close calls (floors,
# differentials) but can never drop a clear points pick (GW16: a floor-and-differential style left Brighton v
# Ipswich out of a Free Hit for -2.0 xPts).
STYLE_MARGIN = 0.5


def plain_value(plan: dict, xp: dict, gws: list[int]) -> tuple[float, float]:
    """(first GW, whole plan over `gws`) in plain expected points: each week's best XI + captain (+ the bench on a
    Bench Boost, + the captain again on a Triple Captain; a Free Hit week fielded by its own team), minus -4 a hit."""
    tot, first = 0.0, 0.0
    for gi, (g, step) in enumerate(zip(gws, plan["path"])):
        sq = plan["fh_squad"] if step.get("chip") == "Free Hit" and plan.get("fh_squad") else plan["plan_squads"][gi]
        v = _plan_val_at(sq, xp, g)
        pts = v["xi_cap"] + (v["bench"] if step.get("chip") == "Bench Boost" else 0.0) \
            + (v["cap"] if step.get("chip") == "Triple Captain" else 0.0) - 4 * step["hits"]
        tot += pts
        if gi == 0:
            first = pts
    return first, tot


def style_within(style_plan: dict, bal_plan: dict, xp: dict, gws: list[int], margin: float = STYLE_MARGIN) -> bool:
    """True when the style's plan costs at most `margin` plain xPts this GW and per GW over `gws` vs Balanced."""
    (s0, st), (b0, bt) = plain_value(style_plan, xp, gws), plain_value(bal_plan, xp, gws)
    return b0 - s0 <= margin and bt - st <= margin * len(gws)


# Steady Free Hit (2026-12-19): the plan is re-made every 2 hours, and near-equal players used to swap in and out of
# the Free Hit team each time. The saved team is kept until another is at least this much better (steady_test.py).
FH_KEEP_MARGIN = 0.3


def xi_ids(squad: list[dict]) -> set[int]:
    return {p["fpl_id"] for p in squad if p["is_start"]}


def fielded(squad: list[dict], xp: dict[int, float]) -> float:
    """Points of a team exactly as picked: its starters + the captain again (no re-picking of the XI)."""
    return sum(xp.get(p["fpl_id"], 0.0) * (2 if p["is_captain"] else 1) for p in squad if p["is_start"])


def keep_free_hit(prev: list[dict], new: list[dict], xp: dict[int, float], meta: dict[int, dict], budget: int,
                  flagged: set[int]) -> list[dict] | None:
    """The previous Free Hit team (starters and captain as picked, today's prices) if it should stay, else None.
    xp: plain expected points this GW, so a play style switching on or off can't swap the team for fewer points.
    meta: available players at what they'd cost you now. It goes when it's no longer legal or affordable, when a
    flagged player in it isn't in the new team, or when the new team is FH_KEEP_MARGIN better."""
    ids, new_ids = {p["fpl_id"] for p in prev}, {p["fpl_id"] for p in new}
    if len(ids) != 15 or not ids <= meta.keys() or ids & FORCE["ban"] or (ids & flagged) - new_ids:
        return None
    team = [{**meta[p["fpl_id"]], "now_cost": meta[p["fpl_id"]]["cost"],
             "is_start": p["is_start"], "is_captain": p["is_captain"]} for p in prev]
    clubs = [p["team_id"] for p in team]
    if sum(p["cost"] for p in team) > budget or max(clubs.count(t) for t in clubs) > 3:
        return None
    return team if fielded(new, xp) - fielded(team, xp) < FH_KEEP_MARGIN else None


def _prev_week0(sb, user_id, gw: int, synced: list[int], done: tuple[list[int], list[int]] | None,
                dials: dict) -> tuple[set[int], dict] | None:
    """The previous plan's week-0 squad (after its moves) and its week-0 step, if it was made for this GW from the same
    squad and the same choices (confirmed moves, play style, Lab model, locks and bans). A changed choice means the
    plan is made afresh; only data changes are held to STICKY_MARGIN."""
    rows = (sb.table("optimizer_runs").select("gw, transfers").eq("user_id", user_id)
            .order("created_at", desc=True).limit(1).execute().data)
    t = (rows[0]["transfers"] or {}) if rows else {}
    step = (t.get("path") or [None])[0]
    forced, conf = t.get("forced") or {}, t.get("confirmed") or {}
    ids = lambda ms: {m["fpl_id"] for m in ms or []}  # noqa: E731
    if not (rows and step and rows[0]["gw"] == gw and step.get("gw") == gw
            and sorted(t.get("based_on") or []) == synced
            and ids(conf.get("in")) == set(done[0] if done else []) and ids(conf.get("out")) == set(done[1] if done else [])
            and t.get("model") == LAB.get("name") and (t.get("risk") or {}).get("dials") == dials
            and set(forced.get("lock") or []) == FORCE["lock"] and set(forced.get("ban") or []) == FORCE["ban"]):
        return None
    base = (set(synced) - ids(conf.get("out"))) | ids(conf.get("in"))
    return (base - ids(step.get("out"))) | ids(step.get("in")), step


CAP_STICKY = 0.3  # projected points (this GW) a new captain must beat the user's / last plan's captain by


def _ref_captain(sb, user_id, gw: int) -> int | None:
    """The captain to hold unless clearly beaten: the one the user confirmed in FPL for this GW (fpl_done), else the
    last plan's captain for this GW."""
    if user_id == "me":
        return None
    try:
        parts = str((sb.auth.admin.get_user_by_id(user_id).user.user_metadata or {}).get("fpl_done") or "").split("|")
        if len(parts) == 5 and parts[0] == str(gw) and parts[4].isdigit():
            return int(parts[4])
    except Exception:  # noqa: BLE001 — no auth row (test user)
        pass
    rows = (sb.table("optimizer_runs").select("gw, suggested_squad").eq("user_id", user_id)
            .order("created_at", desc=True).limit(1).execute().data)
    if rows and rows[0]["gw"] == gw:
        return next((p["fpl_id"] for p in rows[0]["suggested_squad"] or [] if p.get("is_captain")), None)
    return None


def _with_fix0(target: set[int], fn):
    """fn() with week 0's squad fixed to `target` (FIX0); None if that squad can't be planned any more."""
    global FIX0
    FIX0 = target
    try:
        return fn()
    except RuntimeError:
        return None
    finally:
        FIX0 = None


def _last_free_hit(sb, user_id, gw: int, dials: dict) -> list[dict] | None:
    """The Free Hit team in the user's last saved plan, if it was made for this GW with the same choices (play style,
    Lab model, locks and bans); a changed choice means the team is picked afresh."""
    rows = (sb.table("optimizer_runs").select("gw, suggested_squad, transfers").eq("user_id", user_id)
            .order("created_at", desc=True).limit(1).execute().data)  # the latest plan (unordered gave any row)
    t = (rows[0]["transfers"] or {}) if rows else {}
    forced = t.get("forced") or {}
    same = (rows and rows[0]["gw"] == gw and t.get("chip_played") == "Free Hit" and t.get("model") == LAB.get("name")
            and (t.get("risk") or {}).get("dials") == dials
            and set(forced.get("lock") or []) == FORCE["lock"] and set(forced.get("ban") or []) == FORCE["ban"])
    return rows[0]["suggested_squad"] if same else None


def _with_roles(squad: list[dict], xp: dict[int, float]) -> list[dict]:
    """Vice-captain = best other starter, bench ordered GK first then by projection (as squad_at)."""
    out = [dict(p) for p in squad]
    starters = sorted((p for p in out if p["is_start"] and not p["is_captain"]), key=lambda p: -xp.get(p["fpl_id"], 0))
    for p in out:
        p["is_vice"] = bool(starters) and p is starters[0]
    bench = sorted((p for p in out if not p["is_start"]), key=lambda p: (p["position"] != "GK", -xp.get(p["fpl_id"], 0)))
    for k, p in enumerate(bench, 1):
        p["bench_order"] = k
    return out


def _plan_val_at(squad15, xp_by_gw, gw):
    """Value of a 15-man squad in one gameweek: best legal XI + captain (the extra ×1), and the
    bench total. Every chip comparison uses this so they are apples-to-apples."""
    val, xi, bench = _best_xi(_owned_at_gw(squad15, xp_by_gw, gw))
    cap = max(xi, key=lambda p: p["xp"]) if xi else None
    return {
        "xi_cap": val + (cap["xp"] if cap else 0.0),  # XI incl. the captain doubling
        "bench": sum(p["xp"] for p in bench),
        "cap": cap["xp"] if cap else 0.0,             # the captain's points = the extra ×1 a TC adds
        "cap_name": cap["web_name"] if cap else None,
        "cap_id": cap["fpl_id"] if cap else None,
        "bench_ids": [p["fpl_id"] for p in bench],
    }


def _squad_option(new15: list[dict], planned15: list[dict]) -> dict:
    """What a Wildcard / Free Hit squad changes vs the squad you'd otherwise have that GW."""
    new_ids = {p["fpl_id"] for p in new15}
    old_ids = {p["fpl_id"] for p in planned15}
    return {"out": sorted(old_ids - new_ids), "in": sorted(new_ids - old_ids),
            "squad": [{"id": p["fpl_id"], "start": bool(p.get("is_start")), "cap": bool(p.get("is_captain"))}
                      for p in new15]}


def _chip_triple_captain(plan_squads, xp_by_gw, gws, idxs):
    best, options = None, []
    for gi in idxs:
        g = gws[gi]
        v = _plan_val_at(plan_squads[gi], xp_by_gw, g)
        gain = round(v["cap"], 2)  # a TC turns the ×2 captain into ×3 → the extra is one more ×1
        options.append({"gw": g, "gain": gain, "captain": v["cap_id"]})
        if best is None or gain > best["gain"]:
            best = {"chip": "Triple Captain", "gw": g, "gain": gain,
                    "detail": f"captain {v['cap_name']} projects {v['cap']:.1f} pts"}
    best["options"] = options
    return best


def _chip_bench_boost(plan_squads, xp_by_gw, gws, idxs):
    best, options = None, []
    for gi in idxs:
        g = gws[gi]
        v = _plan_val_at(plan_squads[gi], xp_by_gw, g)
        gain = round(v["bench"], 2)  # BB scores your 4 bench players too
        options.append({"gw": g, "gain": gain, "bench": v["bench_ids"]})
        if best is None or gain > best["gain"]:
            best = {"chip": "Bench Boost", "gw": g, "gain": gain,
                    "detail": "your bench projects the most in this gameweek"}
    best["options"] = options
    return best


def _chip_wildcard(plan_squads, hits_by_gw, universe, budget, xp_by_gw, gws, idxs, frees_by_gw=None, span=None, prev0=None):
    """Marginal value of a free full rebuild vs continuing your planned transfers: the extra points
    the rebuild reaches PLUS any hits it saves. ≈0 when your free transfers already reach the
    optimal squad (e.g. preseason, when transfers are unlimited).
    span: judge each week over this many GWs from it (look-ahead to GW38) instead of to the end of gws.
    prev0: your squad now. An option's out / in lists are the transfers you'd make to play it: from the squad you hold
    going into that week (the plan's squad the week before, or prev0 in the first week), so the count matches the
    transfer path. Display only: the gain and the rebuilt squad don't depend on it."""
    best, options = None, []
    for gi in idxs:
        g = gws[gi]
        window = gws[gi:gi + span] if span else gws[gi:]
        uni = [{**u, "xp5": sum(xp_by_gw.get(u["fpl_id"], {}).get(w, 0.0) for w in window),
                "xpn": xp_by_gw.get(u["fpl_id"], {}).get(g, 0.0)} for u in universe]
        fresh = _solve(uni, budget, current_count=0, free_transfers=15)["squad"]
        fresh_val = sum(_plan_val_at(fresh, xp_by_gw, w)["xi_cap"] for w in window)
        if WC_FOLLOW_ON and frees_by_gw and len(window) > 1:
            # From the rebuilt 15, plan the remaining weeks with the FTs you still hold (frozen by the chip).
            after = _solve_path(uni, budget, {p["fpl_id"] for p in fresh}, max(1, frees_by_gw[gi]), window[1:],
                                xp_by_gw, time_limit=30.0)
            follow = (_plan_val_at(fresh, xp_by_gw, g)["xi_cap"]
                      + sum(_plan_val_at(sq, xp_by_gw, w)["xi_cap"] for sq, w in zip(after["plan_squads"], window[1:]))
                      - HIT_COST * after["hits_total"])
            fresh_val = max(fresh_val, follow)
        plan_val = sum(_plan_val_at(plan_squads[gj], xp_by_gw, gws[gj])["xi_cap"] for gj in range(gi, gi + len(window)))
        hits_saved = sum(hits_by_gw[gj] for gj in range(gi, gi + len(window)))
        gain = round(fresh_val - plan_val + HIT_COST * hits_saved, 2)
        into = plan_squads[gi - 1] if gi > 0 else (prev0 or plan_squads[gi])
        options.append({"gw": g, "gain": gain, **_squad_option(fresh, into),
                        **({"weeks": window} if span else {})})
        if len(window) < WC_MIN_WEEKS and gws[-1] < LAST_GW and best is not None:
            continue  # too few weeks after it in view to compare with the earlier ones
        if best is None or gain > best["gain"]:
            detail = (f"a free rebuild adds {gain:.1f} pts over your planned transfers for the next "
                      f"{len(window)} GW{'s' if len(window) != 1 else ''}"
                      if gain > 1.0 else "your free transfers already reach the optimal squad — no edge from wildcarding")
            best = {"chip": "Wildcard", "gw": g, "gain": gain, "detail": detail}
    best["options"] = options
    return best


def _chip_free_hit(plan_squads, universe, budget, xp_by_gw, gws, idxs, fh_pool=None):
    """Marginal value of a one-week optimal squad vs the team you'd actually field that GW. Large
    in a Blank GW (when your squad has few players); ≈0 when your squad is already near-optimal.
    fh_pool (your squad + every player): pick each week's team from everyone, ranked on that week alone, the same
    way the joint plan's Free Hit is picked (_fh_squad). Without it (season replay's separate chip mode) the
    team comes from the plan's shortlist, ranked over the whole horizon."""
    best, options = None, []
    for gi in idxs:
        g = gws[gi]
        if fh_pool is not None:
            try:
                fh = _fh_squad(fh_pool, budget, xp_by_gw, g)[1]
            except RuntimeError:  # no legal 15 from the players who play that week
                continue
        else:
            uni = [{**u, "xp5": xp_by_gw.get(u["fpl_id"], {}).get(g, 0.0),
                    "xpn": xp_by_gw.get(u["fpl_id"], {}).get(g, 0.0)} for u in universe]
            fh = _solve(uni, budget, current_count=0, free_transfers=15)["squad"]
        gain = round(_plan_val_at(fh, xp_by_gw, g)["xi_cap"] - _plan_val_at(plan_squads[gi], xp_by_gw, g)["xi_cap"]
                     - FH_CORRECTION, 2)
        options.append({"gw": g, "gain": gain, **_squad_option(fh, plan_squads[gi])})
        if best is None or gain > best["gain"]:
            detail = (f"a one-week squad beats your team by {gain:.1f} here"
                      if gain > 1.0 else "your team is already near-optimal this week — no edge from a Free Hit")
            best = {"chip": "Free Hit", "gw": g, "gain": gain, "detail": detail}
    if best is None:
        return None
    best["options"] = options
    return best


def _look_ahead(squads, frees, people, budget, xp: dict, gws: list[int], later: list[int]):
    """(squads, hits, free transfers) per GW for gws + later: the plan, then your normal transfers carried on to the end of
    the season, LOOK_WEEKS at a time. Only for valuing chips in weeks past the plan (_chip_plan far); no move from it
    is ever recommended. people: your squad + every player."""
    squads, hits, frees = list(squads), [0] * len(gws), list(frees)
    ft = frees.pop()  # what is left after the plan's last week
    first = {}
    for p in people:
        first.setdefault(p["fpl_id"], p)
    for k in range(0, len(later), LOOK_WEEKS):
        block = later[k:k + LOOK_WEEKS]
        ids = {p["fpl_id"] for p in squads[-1]}
        ranked = [{**p, "is_current": p["fpl_id"] in ids} for p in first.values()]
        _set_horizon_xp(ranked, xp, block)
        uni = _bounded_universe([p for p in ranked if p["is_current"]], ranked, xp, block, RULES.get("capv"))
        r = _solve_path(uni, budget, ids, ft, block, xp, time_limit=30.0)
        squads += r["plan_squads"]
        hits += r["hits_by_gw"]
        frees += [st["free"] for st in r["path"]]
        ft = min(FT_CAP, max(0, r["path"][-1]["free"] - r["path"][-1]["num"]) + 1)
    return squads, hits, frees


def _chip_plan(plan_squads, hits_by_gw, universe, budget, xp_by_gw, gws, chips_available, gw_flags=None,
               frees_by_gw=None, scan_gws=None, xp_show=None, fh_pool=None, wc_base=None, next_half=False, far=None):
    # Each chip comes twice: one copy for GW1-19 and one for GW20-38. Value each copy only inside its
    # own half of the horizon. chips_available describes the half of the next deadline (gws[0]); a
    # later half in the horizon starts with a fresh full set.
    # scan_gws (CHIP_SCAN): later GWs, past the transfer plan, where Triple Captain, Bench Boost and Free Hit
    # are also valued, with the last planned squad held, so a better week later in the half isn't missed.
    # The Wildcard stays inside the plan (its value depends on the planned transfers).
    # wc_base: (squads, hits, free transfers) per GW of the plan WITHOUT its Wildcard, when it plays one; measuring the
    # chip against a plan that already contains it would always show about 0.
    # far: {gws, plan, wc} = your normal transfers carried on to GW38 (_look_ahead), with (squads, hits, free transfers) for
    # the plan and for the plan without its Wildcard. The GW20-38 set is then valued in every week it can be played, in
    # plain expected points (far["xp"]): a look ahead to show, which never changes the plan.
    # next_half: also value the GW20-38 set while still in GW1-19 (returned as "next", never part of the verdict).
    wc_squads, wc_hits, wc_frees = wc_base or (plan_squads, hits_by_gw, frees_by_gw)
    ext_gws = list(gws) + list(scan_gws or [])
    ext_squads = list(plan_squads) + [plan_squads[-1]] * (len(ext_gws) - len(gws))

    def ix(lst, lo, hi):
        return [i for i, g in enumerate(lst) if lo <= g <= hi]

    def only(idxs, f):
        return f(idxs) if idxs else None

    evaluators = [
        lambda lo, hi: only(ix(ext_gws, lo, hi), lambda i: _chip_triple_captain(ext_squads, xp_by_gw, ext_gws, i)),
        lambda lo, hi: only(ix(ext_gws, lo, hi), lambda i: _chip_bench_boost(ext_squads, xp_by_gw, ext_gws, i)),
        lambda lo, hi: only(ix(gws, lo, hi), lambda i: _chip_wildcard(wc_squads, wc_hits, universe, budget, xp_by_gw,
                                                                      gws, i, wc_frees)),
        lambda lo, hi: only(ix(ext_gws, lo, hi), lambda i: _chip_free_hit(ext_squads, universe, budget, xp_by_gw, ext_gws, i,
                                                                                         fh_pool)),
    ]
    avail = None if chips_available is None else set(chips_available)  # None (preseason) = all; [] = all used
    if far:
        xf, fg, (fsq, _, _), (wsq, whits, wfrees) = far["xp"], far["gws"], far["plan"], far["wc"]
        wide = [{**u} for u in far["people"]]
        now15 = list({u["fpl_id"]: u for u in far["people"] if u.get("is_current")}.values()) or None

        def far_wc(lo, hi):
            opts = []
            for i in ix(fg, lo, hi):  # each week with its own shortlist: the best players over its LOOK_WEEKS
                ranked = list({u["fpl_id"]: u for u in reversed(wide)}.values())
                _set_horizon_xp(ranked, xf, fg[i:i + LOOK_WEEKS])
                own = {p["fpl_id"] for p in wsq[i]}
                uni = _bounded_universe([u for u in ranked if u["fpl_id"] in own], ranked, xf, fg[i:i + LOOK_WEEKS], RULES.get("capv"))
                opts.append(_chip_wildcard(wsq, whits, uni, budget, xf, fg, [i], wfrees, span=LOOK_WEEKS, prev0=now15))
            if not opts:
                return None
            return {**max(opts, key=lambda c: c["gain"]), "options": [c["options"][0] for c in opts]}

        far_eval = [
            lambda lo, hi: only(ix(fg, lo, hi), lambda i: _chip_triple_captain(fsq, xf, fg, i)),
            lambda lo, hi: only(ix(fg, lo, hi), lambda i: _chip_bench_boost(fsq, xf, fg, i)),
            far_wc,
            lambda lo, hi: only(ix(fg, lo, hi), lambda i: _chip_free_hit(fsq, universe, budget, xf, fg, i, fh_pool)),
        ]
        # Like for like (2027-01-01 audit: "play it GW20, +4.5" over the 4 plan weeks left from GW20, while GW29 showed
        # +11.6 over 8): with the look-ahead to GW38, every Wildcard week in either half is judged over the same
        # LOOK_WEEKS from it (fewer only where the season ends first). Display only: the plan's own chip schedule comes
        # from _plan_chips, which the season replay calls directly.
        evaluators[2] = far_wc
    gw_flags = gw_flags or {}
    meta = {u["fpl_id"]: u for u in list(fh_pool or []) + list(universe)}  # what-if Free Hit picks any player

    def card(pid: int, g: int, **extra) -> dict:
        u = meta.get(pid, {})
        return {"fpl_id": pid, "web_name": u.get("web_name", str(pid)), "position": u.get("position"),
                "team_short": u.get("team_short", "?"), "now_cost": u.get("cost"),
                "xp": round((xp_show or xp_by_gw).get(pid, {}).get(g, 0.0), 2), **extra}

    def expand(o: dict) -> dict:
        g = o["gw"]
        out = {"gw": g, "gain": o["gain"]}
        if "captain" in o:
            out["captain"] = card(o["captain"], g) if o["captain"] else None
        if "bench" in o:
            out["bench"] = [card(i, g) for i in o["bench"]]
        if "squad" in o:
            out["out"] = [card(i, g) for i in o["out"]]
            out["in"] = [card(i, g) for i in o["in"]]
            out["squad"] = [card(x["id"], g, is_start=x["start"], is_captain=x["cap"]) for x in o["squad"]]
        if o.get("weeks"):
            out["weeks"] = list(o["weeks"])
        return out

    # Only the half of the next deadline: the other half's chips can't be played yet, and valuing them on
    # the first week or two of their half (all the horizon reaches) gave misleading "play GW20" calls.
    half, (lo, hi) = (1, (1, CHIP_HALF_END)) if gws[0] <= CHIP_HALF_END else (2, (CHIP_HALF_END + 1, LAST_GW))
    nxt = []
    if next_half and half == 1 and (far or gws[-1] > CHIP_HALF_END):
        for ev in far_eval if far else evaluators:
            c = ev(CHIP_HALF_END + 1, LAST_GW)
            if c is None:
                continue
            fl = gw_flags.get(c["gw"], {"type": ""})
            nxt.append({**c, "options": [expand(o) for o in c["options"]], "half": 2, "available": True,
                        "opens": CHIP_HALF_END + 1, "gw_type": fl["type"],
                        "threshold": 0.0 if far else CHIP_THRESHOLDS[c["chip"]], "full": bool(far),
                        "plan_gw": None, "play_now": False})
    # Use-it-or-lose-it: once the plan (or the chip scan) reaches the end of the half, a chip still held has
    # no later window to save it for, so any positive gain clears its bar.
    expiring = ext_gws[-1] >= hi

    chips = []
    for ev in evaluators:
        c = ev(lo, hi)
        if c is None:
            continue
        c["options"] = [expand(o) for o in c["options"]]
        c["half"] = half
        c["available"] = avail is None or CHIP_CODES[c["chip"]] in avail
        c["threshold"] = 0.0 if expiring else CHIP_THRESHOLDS[c["chip"]]
        if expiring and c["available"]:
            c["detail"] += f"; expires after GW{hi}, so it should be used before then"
        chips.append(c)

    # The plan: the held chip that most clears its bar, at its best week (see the note at CHIP_THRESHOLDS).
    # Every other chip is held. Every screen and the assistant show this one verdict.
    ok = [c for c in chips if c["available"] and c["gain"] > 0 and c["gain"] >= c["threshold"]
          and chip_allowed(c["chip"], c["gw"])]
    pick = max(ok, key=lambda c: c["gain"] - c["threshold"]) if ok else None
    for c in chips:
        c["plan_gw"] = c["gw"] if c is pick else None      # the week to play it (None = keep for later)
        c["play_now"] = c is pick and c["gw"] == gws[0]
    for c in chips:
        # Only attach Double/Blank-GW language to a gameweek the FIXTURE DATA actually confirms as one.
        # DGWs/BGWs don't exist in the base calendar — they're only created mid-season when matches are
        # rearranged (cup clashes etc.), so the first half has none. We must never imply a specific
        # gameweek is a DGW/BGW just because a chip's projection peaks there.
        fl = gw_flags.get(c["gw"], {"type": "", "n": 0})
        c["gw_type"] = fl["type"]
        if fl["type"] == "DGW":
            c["detail"] += f"; GW{c['gw']} is a Double GW ({fl['n']} clubs play twice)"
        elif fl["type"] == "BGW":
            c["detail"] += f"; GW{c['gw']} is a Blank GW ({fl['n']} clubs have no fixture)"

    # One verdict for every screen: the chip to play this GW (if any), then the rest of the schedule.
    any_special = any(f.get("type") for f in gw_flags.values())
    planned = sorted((c for c in chips if c["plan_gw"]), key=lambda c: c["plan_gw"])
    now = next((c for c in planned if c["play_now"]), None)
    best = now or (planned[0] if planned else None)
    later = [c for c in planned if c is not now]
    later_txt = ", ".join(f"{c['chip']} in GW{c['plan_gw']} ({c['gain']:+.1f})" for c in later)
    if now:
        reco = f"Play {now['chip']} this GW (GW{now['gw']}, {now['gain']:+.1f} xPts) — {now['detail']}."
        if later:
            reco += f" Planned after: {later_txt}."
    elif planned:
        reco = f"No chip this GW (GW{gws[0]}). Planned: {later_txt}."
    elif gws[0] <= CHIP_HALF_END and avail is not None and avail and gws[-1] < CHIP_HALF_END:
        reco = (f"Keep your chips for later — no window clears the bar over the next {len(gws)} GWs. Your first-half "
                f"chips ({', '.join(n for n, code in CHIP_CODES.items() if code in avail)}) expire after GW{CHIP_HALF_END}; extend the horizon to "
                f"GW{CHIP_HALF_END} to see where to use them.")
    elif any_special:
        reco = f"Keep your chips for later — no window over the next {len(gws)} GWs clears the bar yet."
    else:
        reco = (
            f"Keep your chips for later — no window clears the bar over the next {len(gws)} GWs, and no "
            "Double/Blank gameweeks are scheduled. Those only appear in the second half of the season "
            "(fixtures rearranged around the FA Cup, usually from late February); the app flags them "
            "automatically once the fixture list confirms it."
        )
    return {"all": chips, "next": nxt, "best": best, "now": now, "reco": reco}


def _apply_sched(chips: dict, path_res: dict, gws: list[int], xp: dict, played: str | None = None,
                 far: dict | None = None) -> None:
    """Joint planning: the chip schedule comes from _plan_chips (chips decided with the transfers), not from
    the one-chip-at-a-time pick. Every chip it plays in this half is planned (several can be); a held chip says
    why. The what-if options per GW stay as _chip_plan computed them, except the planned Free Hit week, which
    shows the squad the plan actually uses."""
    sched, holds = path_res.get("sched", {}), path_res.get("chip_holds", {})
    meta = {p["fpl_id"]: p for p in path_res["fh_squad"] or []}
    for sq in path_res["all_squads"] + ((path_res.get("no_wc") or {}).get("all_squads") or []):
        meta.update({p["fpl_id"]: p for p in sq})
    for p in (far or {}).get("people", []):
        meta.setdefault(p["fpl_id"], p)

    def card(pid, g, **extra):
        p = meta.get(pid, {})
        return {"fpl_id": pid, "web_name": p.get("web_name", str(pid)), "position": p.get("position"),
                "team_short": p.get("team_short", "?"), "now_cost": p.get("cost"),
                "xp": round(xp.get(pid, {}).get(g, 0.0), 2), **extra}

    def counts(c, o, k):
        """An option's gain as _plan_chips weighs it today: later weeks discounted, and a Bench Boost without the
        share of the bench's points you'd expect from auto-subs anyway."""
        away = o["gw"] - gws[0]
        return o["gain"] * DECAY ** away * (1 - BENCH_WEIGHT if c["chip"] == "Bench Boost" else 1)

    held_now = {c["chip"] for c in chips["all"] if c["available"]}
    for c in chips["all"] + chips["next"]:
        c["detail"] = c["detail"].split("; expires after")[0]
        if c.get("opens") and c["chip"] in held_now:
            c["pending"] = True  # the plan looks at this half's copy first, so the next one isn't scheduled yet
            c["detail"] = f"opens in GW{c['opens']}; planned once this half's copy is used or gone"
            continue
        g = sched.get(c["chip"]) if c["available"] else None
        if g is not None and not any(o["gw"] == g for o in c["options"]):
            g = None  # planned in the other half: shown on that half's copy (chips["next"])
        c["plan_gw"], c["play_now"] = g, g == gws[0]
        if not c.get("full"):
            c["threshold"] = holds.get(c["chip"], c["threshold"])
        if g is not None:
            if c["chip"] == "Free Hit" and path_res.get("fh_squad"):
                o = next(o for o in c["options"] if o["gw"] == g)
                base = path_res["all_squads"][path_res["sched_gws"].index(g)]
                opt = _squad_option(path_res["fh_squad"], base)
                o["gain"] = round(fielded(path_res["fh_squad"], {p["fpl_id"]: xp.get(p["fpl_id"], {}).get(g, 0.0) for p in path_res["fh_squad"]})
                                  - _plan_val_at(base, xp, g)["xi_cap"] - FH_CORRECTION, 2)
                o["out"] = [card(i, g) for i in opt["out"]]
                o["in"] = [card(i, g) for i in opt["in"]]
                o["squad"] = [card(x["id"], g, is_start=x["start"], is_captain=x["cap"]) for x in opt["squad"]]
            if c["chip"] == "Wildcard" and path_res.get("no_wc"):
                _planned_wildcard(next(o for o in c["options"] if o["gw"] == g), path_res, xp, card, far)
            c["gw"] = g
            c["gain"] = next(o["gain"] for o in c["options"] if o["gw"] == g)
            c["detail"] = (f"planned for GW{g} together with your transfers: {c['gain']:+.1f} pts over "
                           + ("your normal transfers" if c["chip"] == "Wildcard" else "playing that week normally"))
        elif c.get("full"):
            c["detail"] = (f"best week to GW{LAST_GW}: GW{c['gw']} ({c['gain']:+.1f})" if c["gain"] >= 1 else
                           f"no week to GW{LAST_GW} is clearly better than playing normally")
        elif c["available"]:
            # A later week counts for less in the plan (DECAY per GW: projections get less certain), so a gain that
            # clears the bar on paper may not clear it yet.
            away = c["gw"] - gws[0]
            now_worth = counts(c, c, 0)
            c["detail"] = (
                f"not worth playing yet: even its best week, GW{c['gw']}, isn't expected to beat playing normally "
                f"({c['gain']:+.1f})" if c["threshold"] <= 0 and c["gain"] <= 0 else
                f"keep for later: not worth playing in the weeks in view (best GW{c['gw']}, {c['gain']:+.1f}, "
                f"below the {c['threshold']:.1f} it's worth keeping it for)" if c["threshold"] > c["gain"] else
                f"keep for later: GW{c['gw']} is {away} gameweeks away, so its {c['gain']:+.1f} counts as {now_worth:+.1f} today, "
                f"below the {c['threshold']:.1f} it's worth keeping it for" if c["threshold"] > now_worth else
                f"keep for later: playing it (best GW{c['gw']}, {c['gain']:+.1f}) doesn't raise your plan's total once your "
                f"transfers and other chips are counted")
        for k, o in enumerate(c["options"]):
            o["counts"] = round(counts(c, o, k), 2)
    planned = sorted((c for c in chips["all"] if c["plan_gw"]), key=lambda c: c["plan_gw"])
    now = next((c for c in planned if c["play_now"]), None)
    later = ", ".join(f"{c['chip']} in GW{c['plan_gw']} ({c['gain']:+.1f})" for c in planned if c is not now)
    if now and now["chip"] == played:
        now["detail"] = f"your choice for GW{gws[0]}; the plan is built around it"
        chips["reco"] = f"{played} is in your plan this GW (GW{gws[0]}, {now['gain']:+.1f} xPts over playing normally)."
        chips["reco"] += f" Planned after: {later}." if later else ""
    elif now:
        chips["reco"] = f"Play {now['chip']} this GW (GW{now['gw']}, {now['gain']:+.1f} xPts) — {now['detail']}."
        chips["reco"] += f" Planned after: {later}." if later else ""
    elif planned:
        chips["reco"] = f"No chip this GW (GW{gws[0]}). Planned: {later}."
    elif not held_now:
        soon = ", ".join(f"{c['chip']} in GW{c['plan_gw']} ({c['gain']:+.1f})" for c in chips["next"] if c["plan_gw"])
        opens = f" Your next set opens in GW{CHIP_HALF_END + 1}" if gws[0] <= CHIP_HALF_END else ""
        chips["reco"] = ("You've used every chip for this half." + opens
                         + (f"; early plan: {soon}." if opens and soon else "." if opens else ""))
    else:
        chips["reco"] = f"Keep your chips for later — none adds enough in the weeks in view (GW{gws[0]} onwards)."
    chips["now"], chips["best"] = now, now or (planned[0] if planned else None)
    chips["played"] = played


def _planned_wildcard(o: dict, path_res: dict, xp: dict, card, far: dict | None = None) -> None:
    """The Wildcard the plan plays: show the squad it really builds, and its gain as this plan minus the same plan without
    the Wildcard (best XI + captain each week, FPL's -4 per hit), over the plan's GWs from that week on.
    With the look-ahead to GW38 (far, and the option judged over o["weeks"]), over those same weeks, so the planned week
    and every other week are compared on the same length; its out / in are the transfers from the squad you hold going
    into that week (the transfer path's count)."""
    fh = path_res["sched"].get("Free Hit")
    if far and o.get("weeks"):
        fg, (psq, phits, _), (wsq, whits, _) = far["gws"], far["plan"], far["wc"]
        i = fg.index(o["gw"])
        ks = [fg.index(w) for w in o["weeks"]]
        o["gain"] = round(sum(_plan_val_at(psq[k], xp, fg[k])["xi_cap"] - _plan_val_at(wsq[k], xp, fg[k])["xi_cap"]
                              for k in ks if fg[k] != fh)
                          + 4 * sum(whits[k] - phits[k] for k in ks), 2)
        now15 = list({p["fpl_id"]: p for p in far["people"] if p.get("is_current")}.values())
        into = psq[i - 1] if i > 0 else (now15 or psq[i])
        opt = _squad_option(psq[i], into)
        o["out"], o["in"] = [card(x, o["gw"]) for x in opt["out"]], [card(x, o["gw"]) for x in opt["in"]]
        o["squad"] = [card(x["id"], o["gw"], is_start=x["start"], is_captain=x["cap"]) for x in opt["squad"]]
        return
    old, gws = path_res["no_wc"], path_res["sched_gws"]
    i = gws.index(o["gw"])
    weeks = [k for k in range(i, len(path_res["path"]))]
    o["gain"] = round(sum(_plan_val_at(path_res["all_squads"][k], xp, gws[k])["xi_cap"]
                          - _plan_val_at(old["all_squads"][k], xp, gws[k])["xi_cap"] for k in weeks if gws[k] != fh)
                      + 4 * sum(old["hits_by_gw"][k] - path_res["hits_by_gw"][k] for k in weeks), 2)
    opt = _squad_option(path_res["all_squads"][i], old["all_squads"][i])
    o["out"], o["in"] = [card(x, o["gw"]) for x in opt["out"]], [card(x, o["gw"]) for x in opt["in"]]
    o["squad"] = [card(x["id"], o["gw"], is_start=x["start"], is_captain=x["cap"]) for x in opt["squad"]]


def _chip_cases(sb, chips: dict, path_res: dict, gws: list[int], scan: list[int], xp: dict, people: list[dict],
                pool: list[dict], budget: int, far: dict | None = None) -> dict:
    """Add the numbers behind every option (chip_case.py) and return the club fixtures they refer to.
    far: the look-ahead to GW38 the next set's options (and a GW20-38 Wildcard's) were valued on."""
    ext = list(gws) + list(scan)
    hold = lambda sqs: list(sqs) + [sqs[-1]] * (len(ext) - len(sqs))  # noqa: E731
    old = path_res.get("no_wc")
    hits = list(path_res["hits_by_gw"]) + [0] * len(scan)
    entries = [c for c in chips["all"] if c["available"]] + chips["next"]
    ids = {p["fpl_id"] for c in entries for o in c["options"]
           for p in [*o.get("squad", []), *o.get("bench", []), *([o["captain"]] if o.get("captain") else [])]}
    ctx = {
        "xp": xp, "gws": ext, "val": _plan_val_at, "best_xi": _best_xi, "pool": pool, "budget": budget,
        "meta": {p["fpl_id"]: p for p in pool + people},  # yours last: at your selling price
        "squads": hold(path_res["plan_squads"]), "wc_gws": list(gws),
        "wc_squads": hold(old["plan_squads"]) if old else hold(path_res["plan_squads"]),
        "wc_hits": list(old["hits_by_gw"]) + [0] * len(scan) if old else hits,
        "wc_new": hold(path_res["plan_squads"]), "wc_new_hits": hits,
        "wc_gw": path_res.get("sched", {}).get("Wildcard") if old else None,
        "fh_gw": path_res.get("sched", {}).get("Free Hit") if old else None,
        "fh_correction": FH_CORRECTION, "wc_min_weeks": WC_MIN_WEEKS, "last_gw": LAST_GW,
        "planned": [{"chip": c["chip"], "gw": c["plan_gw"], "gain": c["gain"]} for c in entries if c.get("plan_gw")],
        "facts": chip_case.player_facts(sb, ids, sorted({*ext, *(far["gws"] if far else [])})),
    }
    ctx_far = far and {**ctx, "gws": far["gws"], "squads": far["plan"][0], "wc_squads": far["wc"][0],
                       "wc_hits": far["wc"][1], "wc_new": far["plan"][0], "wc_new_hits": far["plan"][1]}
    for c in entries:
        chip_case.build(c, ctx_far if far and (c.get("full") or any("weeks" in o for o in c["options"])) else ctx)
    return chip_case.fixtures(sb, sorted({*ext, *(far["gws"] if far else [])}))


def _slim(p: dict) -> dict:
    return {
        "fpl_id": p["fpl_id"],
        "web_name": p["web_name"],
        "position": p["position"],
        "team_short": p["team_short"],
        "now_cost": p.get("now_cost", p.get("cost")),
        "xp5": p["xp5"],
    }


def _current_state(sb, user_id="me"):
    rows = (
        sb.table("user_team_state").select("*").eq("user_id", user_id)
        .order("gw", desc=True).limit(1).execute().data
    )
    if not rows or not rows[0]["picks"]:
        return None
    st = rows[0]
    return {
        "ids": [p["element"] for p in st["picks"]],
        "starter_ids": [p["element"] for p in st["picks"] if p["position"] <= 11],
        "bank": st["bank"] or 0,
        "free_transfers": st["free_transfers"],
        "chips_available": st.get("chips_available"),
        "fpl_entry_id": st.get("fpl_entry_id") or _entry_id(sb, user_id),
    }


def _entry_id(sb, user_id):
    """The user's FPL entry — uploaded squads don't carry it, so fall back to any synced row / profile."""
    rows = (sb.table("user_team_state").select("fpl_entry_id").eq("user_id", user_id)
            .not_.is_("fpl_entry_id", "null").limit(1).execute().data)
    if rows:
        return rows[0]["fpl_entry_id"]
    if user_id != "me":
        prof = sb.table("profiles").select("fpl_entry_id").eq("id", user_id).limit(1).execute().data
        return prof[0]["fpl_entry_id"] if prof else None
    return None


def _print_squad(squad: list[dict], captain: dict | None) -> None:
    order = {"GK": 0, "DEF": 1, "MID": 2, "FWD": 3}
    for p in sorted([s for s in squad if s["is_start"]], key=lambda x: (order[x["position"]], -x["xp5"])):
        c = " (C)" if p["is_captain"] else ""
        print(f"  {p['position']:3} {p['web_name'][:16]:17}{p['team_short']:4} £{p['now_cost']/10:<5} xp5={p['xp5']}{c}")
    print("  Bench: " + ", ".join(f"{p['web_name']}({p['team_short']})" for p in squad if not p["is_start"]))


def run_fresh(sb) -> None:
    pool, gws, _, _, _, _ = load_pool(sb)
    next_gw = gws[0]
    print(f"Fresh-squad optimize over {len(pool)} players (GW{next_gw}) ...")
    res = _solve(pool, BUDGET, current_count=0, free_transfers=15)
    squad = res["squad"]
    captain = next((p for p in squad if p["is_captain"]), None)
    _print_squad(squad, captain)
    _write_run(sb, next_gw, squad, captain, transfers=None, gain=None,
               objective="max_xpts_5gw_fresh", horizon=len(gws), chip_reco=None)


def run_transfers(sb) -> None:
    pool, gws, short_by_id, xp5_by_id, xpn_by_id, _ = load_pool(sb)
    next_gw = gws[0]
    state = _current_state(sb)
    if not state:
        print("No current squad synced — run sync_team first (or the preseason snapshot).")
        return

    current_ids = set(state["ids"])
    cur_rows = (
        sb.table("players").select("fpl_id, web_name, position, team_id, now_cost")
        .in_("fpl_id", list(current_ids)).execute().data
    )
    current = [_entry(p, short_by_id, xp5_by_id, xpn_by_id, is_current=True) for p in cur_rows]
    universe = current + [p for p in pool if p["fpl_id"] not in current_ids]

    ft = state["free_transfers"]
    free_transfers = 15 if ft is None else max(1, ft)  # None => preseason unlimited
    print(f"Transfer optimize (GW{next_gw}, FT={'inf' if ft is None else free_transfers}) over {len(universe)} players ...")

    res = _solve(universe, BUDGET, current_count=len(current), free_transfers=free_transfers)
    squad = res["squad"]
    paid = res["paid"]
    new_ids = {p["fpl_id"] for p in squad}
    out = [c for c in current if c["fpl_id"] not in new_ids]
    into = [p for p in squad if not p["is_current"]]
    captain = next((p for p in squad if p["is_captain"]), None)

    new_xi = sum(p["xp5"] for p in squad if p["is_start"])
    cur_xi = round(sum(xp5_by_id.get(i, 0.0) for i in state["starter_ids"]), 2)
    gain = round(new_xi - cur_xi - HIT_COST * paid, 2)

    print(f"\nTransfers: {len(out)} (hits paid: {paid}, cost -{HIT_COST * paid})")
    for o, i in zip(out, into):
        print(f"  OUT {o['web_name']:16}({o['team_short']}) xp5={o['xp5']}   ->  IN {i['web_name']:16}({i['team_short']}) xp5={i['xp5']}")
    print(f"\nResulting XI (captain {captain['web_name'] if captain else '?'}):")
    _print_squad(squad, captain)
    print(f"\n  current XI {cur_xi} -> new XI {round(new_xi, 2)}  (net of hits: {gain:+.2f} xPts/5gw)")

    transfers = {
        "out": [_slim(o) for o in out],
        "in": [_slim(i) for i in into],
        "num": len(out),
        "free_transfers": None if ft is None else free_transfers,
        "hits": paid,
        "hit_cost": HIT_COST * paid,
    }
    _write_run(sb, next_gw, squad, captain, transfers=transfers, gain=gain,
               objective="max_xpts_5gw_transfers", horizon=len(gws), chip_reco=None)


def _profile_of(sb, user_id) -> dict:
    """The user's style dials (profiles.style_dials, migration 0034: set by the quiz, the dials or the Optimizer
    switch), else the preset in profiles.risk; Balanced if unset."""
    if user_id == "me":
        return risk.dials_of("balanced")
    try:
        rows = sb.table("profiles").select("*").eq("id", user_id).limit(1).execute().data
        r = rows[0] if rows else {}
        if isinstance(r.get("style_dials"), dict):
            return risk.dials_of(r["style_dials"])
        p = r.get("risk") or "balanced"
        return risk.dials_of(p if p in risk.PROFILES else "balanced")
    except Exception:  # noqa: BLE001 — column missing until migration 0018 is applied
        return risk.dials_of("balanced")


def _played_chip(sb, user_id, gw: int, available: list[str] | None = None) -> str | None:
    """The chip the user says they've already activated in FPL for this deadline (profiles.active_chip /
    active_chip_gw, migration 0039). FPL's public API only shows a chip after the deadline, so the user tells us.
    A choice for an earlier GW is stale and ignored."""
    if user_id == "me":
        return None
    try:
        r = (sb.table("profiles").select("active_chip, active_chip_gw").eq("id", user_id).limit(1).execute().data or [{}])[0]
    except Exception:  # noqa: BLE001 — columns missing until migration 0039 is applied
        return None
    code, g = r.get("active_chip"), r.get("active_chip_gw")
    name = next((n for n, c in CHIP_CODES.items() if c == code), None)
    if available is not None and name and CHIP_CODES[name] not in available:
        return None  # already used: a stale or mistaken choice
    # No Lab chip rule here: a rule limits what the plan may suggest, never a chip the user has actually played.
    return name if name and g == gw else None


def _skipped_chip(sb, user_id, gw: int) -> str | None:
    """The chip the user said "Not this week" to (Transfers / This week; web/app/api/chip-skip), kept in
    user_metadata.chip_skip as {"gw", "chip"}. Only this deadline: a skip for an earlier GW is ignored."""
    if user_id == "me":
        return None
    try:
        meta = sb.auth.admin.get_user_by_id(user_id).user.user_metadata or {}
    except Exception:  # noqa: BLE001 — no auth row (test user): nothing skipped
        return None
    r = meta.get("chip_skip") or {}
    name = next((n for n, c in CHIP_CODES.items() if c == r.get("chip")), None)
    return name if name and r.get("gw") == gw else None


def _confirmed(sb, user_id, gw: int, owned: set[int]) -> tuple[list[int], list[int], int] | None:
    """The transfers the user said they've made in FPL for this GW ("I've made these changes"; web/app/api/fpl-done),
    as (ids in, ids out). FPL keeps transfers private until the deadline, so the synced squad still shows the old
    team; without this the next plan started from players the user had already sold and told them to undo or redo
    their move (GW19, 1 Jan: Hill -> Mukiele confirmed, then the next run said O.Dango -> Wirtz). Kept in
    user_metadata.fpl_done as "gw|in|out|chip|captain" (notify.plan_sig). Only plain transfer weeks: a chip week's
    moves aren't a lasting squad change we can replay safely. None when there's nothing to apply (or it no longer
    fits the synced squad, e.g. FPL already shows the new team after the deadline).
    Also the previous GW's confirmation while the sync hasn't caught up (the sold players are still in the synced
    squad): in the hours after a deadline FPL is updating, and the next GW's plan sold Hill again (GW20, 2 Jan).
    Returns (ids in, ids out, the GW they were made for)."""
    if user_id == "me":
        return None
    try:
        meta = sb.auth.admin.get_user_by_id(user_id).user.user_metadata or {}
    except Exception:  # noqa: BLE001 — no auth row (test user): nothing confirmed
        return None
    parts = str(meta.get("fpl_done") or "").split("|")
    if len(parts) != 5 or parts[0] not in (str(gw), str(gw - 1)) or parts[3]:
        return None
    ids = lambda s: [int(x) for x in s.split(",") if x.strip().isdigit()]  # noqa: E731
    ins, outs = ids(parts[1]), ids(parts[2])
    if not ins or len(ins) != len(outs) or not set(outs) <= owned or set(ins) & owned:
        return None
    return ins, outs, int(parts[0])


def _style_forced(sb, user_id, gw: int) -> bool:
    """"Use my style this week" (Transfers' style panel; web/app/api/style-force): user_metadata.style_force = {"gw"}.
    Only this deadline: the points-first fallback is skipped for that GW, and the style's cost is shown."""
    if user_id == "me" or CAPTURE.get("on"):
        return False
    try:
        meta = sb.auth.admin.get_user_by_id(user_id).user.user_metadata or {}
    except Exception:  # noqa: BLE001 — no auth row (test user)
        return False
    return (meta.get("style_force") or {}).get("gw") == gw


def _style_alt(sb, style_plan: dict, bal_plan: dict, xp: dict, gw: int) -> dict:
    """What the style's own squad would change this GW vs the Balanced plan shown: the players only one of them
    has, with plain xPts, chance of a haul (10+, the model's simulated range) and ownership, plus each XI's
    expected number of hauls. Shown on Transfers when the points-first rule falls back to Balanced."""
    s_sq, b_sq = style_plan["gw0_squad"], bal_plan["gw0_squad"]
    ids = list({p["fpl_id"] for p in s_sq + b_sq})
    haul, own = {}, {}
    try:
        for r in (sb.table("projections").select("player_id, h:components->range->p_haul").eq("model_version", MODEL_VERSION)
                  .eq("gw", gw).in_("player_id", ids).execute().data):
            haul[r["player_id"]] = float(r["h"] or 0.0)
        for r in sb.table("players").select("fpl_id, selected_by_percent").in_("fpl_id", ids).execute().data:
            own[r["fpl_id"]] = float(r["selected_by_percent"] or 0.0)
    except Exception:  # noqa: BLE001 — panel extras only
        pass

    def card(p):
        return {"fpl_id": p["fpl_id"], "web_name": p["web_name"], "position": p["position"], "team_short": p["team_short"],
                "xp": round(xp.get(p["fpl_id"], {}).get(gw, 0.0), 2), "haul": round(haul.get(p["fpl_id"], 0.0), 3),
                "own": round(own.get(p["fpl_id"], 0.0), 1), "start": bool(p.get("is_start"))}
    s_ids, b_ids = {p["fpl_id"] for p in s_sq}, {p["fpl_id"] for p in b_sq}
    cap = lambda sq: next((p["web_name"] for p in sq if p.get("is_captain")), None)  # noqa: E731
    hauls = lambda sq: round(sum(haul.get(p["fpl_id"], 0.0) for p in sq if p.get("is_start")), 2)  # noqa: E731
    return {"gw": gw,
            "style_only": [card(p) for p in s_sq if p["fpl_id"] not in b_ids],
            "balanced_only": [card(p) for p in b_sq if p["fpl_id"] not in s_ids],
            "captain": cap(s_sq), "balanced_captain": cap(b_sq),
            "hauls": hauls(s_sq), "balanced_hauls": hauls(b_sq),
            "moves": style_plan["path"][0]["num"], "hits": style_plan["path"][0]["hits"]}


TEST = {"rival": None, "dry": False}  # --rival / --dry-run (testing): a rival for any user, and nothing written


def _rival_chase(sb, user_id) -> dict | None:
    """Chase a rival (Rivals -> How to move up; web/app/api/rival-chase): user_metadata.rival = {"entry", "name"}.
    Stays on until the user stops it."""
    if TEST["rival"]:
        return {"entry": TEST["rival"], "name": f"Team {TEST['rival']}"}
    if user_id == "me" or CAPTURE.get("on"):
        return None
    try:
        meta = sb.auth.admin.get_user_by_id(user_id).user.user_metadata or {}
    except Exception:  # noqa: BLE001 — no auth row (test user)
        return None
    r = meta.get("rival") or {}
    return r if isinstance(r.get("entry"), int) and not isinstance(r.get("entry"), bool) else None


def _sd_by_gw(sb, gws: list[int]) -> dict:
    """pid -> gw -> sd of his points, from the stored simulated range (p10, p90); a missing range is fitted from
    expected points per position (risk.fitted_range)."""
    pos = {p["fpl_id"]: p["position"] for p in sb.table("players").select("fpl_id, position").execute().data}
    out, frm = {}, 0
    while True:
        rows = (sb.table("projections").select("player_id, gw, x_pts, components->range")
                .eq("model_version", MODEL_VERSION).gte("gw", min(gws)).lte("gw", max(gws))
                .order("player_id").order("gw").range(frm, frm + 999).execute().data)
        for r in rows:
            rg = r.get("range") or {}
            lo, hi = rg.get("p10"), rg.get("p90")
            if lo is None or hi is None:
                if r["player_id"] not in pos:
                    continue
                lo, hi = risk.fitted_range(float(r["x_pts"] or 0.0), pos[r["player_id"]])
            out.setdefault(r["player_id"], {})[r["gw"]] = chase.sd_of(float(lo), float(hi))
        if len(rows) < 1000:
            return out
        frm += 1000


def _chase(sb, cfg: dict, my_entry: int, gws: list[int], scan, values: dict, xp_true: dict, base: dict, solve,
           style_dials: dict):
    """(info, plan or None, values or None): the chase plan (chase.py) next to the plan it replaces, its cost in plain
    expected points and the chance to finish above the rival with each."""
    g0 = gws[0]
    if g0 <= 1:
        return None, None, None
    with FplClient() as c:
        picks = c._get(f"entry/{cfg['entry']}/event/{g0 - 1}/picks/")
        if picks.get("active_chip") == "freehit" and g0 > 2:  # the team they go back to
            picks = c._get(f"entry/{cfg['entry']}/event/{g0 - 2}/picks/")
        theirs = c._get(f"entry/{cfg['entry']}/").get("summary_overall_points") or 0
        mine = c._get(f"entry/{my_entry}/").get("summary_overall_points") or 0
    rival15 = [p["element"] for p in picks["picks"]]
    behind = theirs - mine
    meta = {r["fpl_id"]: r for r in sb.table("players").select("fpl_id, web_name, position").in_("fpl_id", rival15).execute().data}
    allg = list(gws) + list(scan or [])
    sd = _sd_by_gw(sb, allg)
    sd0 = {pid: by.get(g0, 0.0) for pid, by in sd.items()}
    riv = [{"fpl_id": i, "web_name": meta[i]["web_name"], "position": meta[i]["position"]} for i in rival15 if i in meta]
    _, rxi, _ = _best_xi(_owned_at_gw(riv, xp_true, g0))
    rxi_ids = [p["fpl_id"] for p in rxi]
    rcap = max(rxi, key=lambda p: p["xp"]) if rxi else None  # their likely captain: their top projection

    def wv(plan):
        sq = plan["gw0_squad"]
        return chase.week_var([p["fpl_id"] for p in sq if p["is_start"]],
                              next((p["fpl_id"] for p in sq if p["is_captain"]), None),
                              rxi_ids, rcap["fpl_id"] if rcap else None, sd0)

    def shared(plan):
        return sum(1 for p in plan["gw0_squad"] if p["is_start"] and p["fpl_id"] in set(rival15))

    weeks = LAST_GW - g0 + 1
    v0 = wv(base)
    z, sigma = chase.tilt(behind, weeks, v0)
    info = {"entry": cfg["entry"], "name": cfg.get("name") or f"Team {cfg['entry']}", "behind": behind,
            "gws_left": weeks, "z": round(z, 2), "sigma": round(sigma, 1),
            "chance_before": round(chance_p := chase.chance(behind, 0.0, sigma), 3),
            "rival_captain": rcap["web_name"] if rcap else None, "shared_before": shared(base)}
    print(f"  Chasing {info['name']}: {'behind' if behind > 0 else 'ahead'} by {abs(behind)} with {weeks} GWs left "
          f"(sd {sigma:.0f}, z {z:+.2f}); chance to finish above them {chance_p:.0%}")
    if abs(z) < chase.MIN_Z:
        info.update(cost_gw=0.0, cost_plan=0.0, chance_after=info["chance_before"], shared_after=info["shared_before"],
                    changed=False)
        return info, None, None
    cvals = chase.values(values, sd, set(rival15), z, sigma, set(allg))
    res = solve(cvals, style_dials)
    _restate(res, xp_true, gws)
    (b0, bt), (r0, rt) = plain_value(base, xp_true, gws), plain_value(res, xp_true, gws)
    cost_plan = max(0.0, bt - rt)
    sigma2 = math.sqrt(max(1e-9, len(gws) * wv(res) + max(0, weeks - len(gws)) * v0))
    alt = _style_alt(sb, res, base, xp_true, g0)
    for k in ("style_only", "balanced_only"):
        for p in alt[k]:
            p["rival"] = p["fpl_id"] in set(rival15)
    info.update(cost_gw=round(b0 - r0, 1), cost_plan=round(bt - rt, 1),
                chance_after=round(chase.chance(behind, cost_plan, sigma2), 3), shared_after=shared(res),
                changed=bool(alt["style_only"] or alt["captain"] != alt["balanced_captain"]), alt=alt)
    print(f"  chase plan: costs {info['cost_gw']:+.1f} this GW, {info['cost_plan']:+.1f} over the plan; chance "
          f"{info['chance_before']:.0%} -> {info['chance_after']:.0%}")
    return info, res, cvals


def _profile_values(sb, xp_by_gw: dict, gws: list[int], profile) -> dict:
    """xp_by_gw with every player-GW in `gws` replaced by the profile's value (risk.py): his stored range
    (p10, p90), start chance and ownership."""
    own = {p["fpl_id"]: float(p["selected_by_percent"] or 0) / 100.0
           for p in sb.table("players").select("fpl_id, selected_by_percent").execute().data}
    out = {pid: dict(by) for pid, by in xp_by_gw.items()}
    frm = 0
    while True:
        rows = (sb.table("projections").select("player_id, gw, x_pts, components->range, components->p_start")
                .eq("model_version", MODEL_VERSION).gte("gw", min(gws)).lte("gw", max(gws))
                .order("player_id").order("gw").range(frm, frm + 999).execute().data)
        for r in rows:
            rg = r.get("range") or {}
            ps = r.get("p_start")
            out.setdefault(r["player_id"], {})[r["gw"]] = risk.value(
                float(r["x_pts"] or 0.0), rg.get("p10"), rg.get("p90"), own.get(r["player_id"], 0.0),
                float(ps) if isinstance(ps, (int, float)) else None, profile)
        if len(rows) < 1000:
            return out
        frm += 1000


def _restate_chips(chips: dict, plan_squads, hits_by_gw, ext_gws: list[int], n_plan: int, xp: dict, wc_base=None) -> None:
    """A profile picks the chip and its week on profile values; restate each option's gain, the details and the
    verdict sentence in plain expected points (cards already show plain xPts). The Wildcard is restated with
    the rebuilt squad held for the rest of the plan (no follow-on transfers)."""
    squads = list(plan_squads) + [plan_squads[-1]] * (len(ext_gws) - len(plan_squads))
    wc_squads, wc_hits = (wc_base[0], wc_base[1]) if wc_base else (squads, hits_by_gw)
    at = {g: i for i, g in enumerate(ext_gws)}

    def xi_cap(cards):
        xi = sum(c["xp"] for c in cards if c.get("is_start"))
        return xi + max((c["xp"] for c in cards if c.get("is_captain")), default=0.0)

    for c in chips["all"] + chips["next"]:
        if c.get("full"):
            continue  # the look-ahead to GW38 is already in plain expected points
        for o in c["options"]:
            if "weeks" in o:
                continue
            g, i = o["gw"], at.get(o["gw"])
            if c["chip"] == "Triple Captain":
                o["gain"] = round(o["captain"]["xp"] if o.get("captain") else 0.0, 2)
            elif c["chip"] == "Bench Boost":
                o["gain"] = round(sum(b["xp"] for b in o.get("bench", [])), 2)
            elif c["chip"] == "Free Hit" and i is not None:
                o["gain"] = round(xi_cap(o["squad"]) - _plan_val_at(squads[i], xp, g)["xi_cap"] - FH_CORRECTION, 2)
            elif c["chip"] == "Wildcard" and i is not None:
                new15 = [{"fpl_id": x["fpl_id"], "web_name": x["web_name"], "position": x["position"],
                          "team_short": x["team_short"]} for x in o["squad"]]
                window = range(i, n_plan)
                o["gain"] = round(sum(_plan_val_at(new15, xp, ext_gws[j])["xi_cap"]
                                      - _plan_val_at(wc_squads[j], xp, ext_gws[j])["xi_cap"] for j in window)
                                  + 4 * sum(wc_hits[j] for j in window), 2)
        if JOINT_CHIPS and c["options"]:  # the best week in the points shown, not in the style's values
            full = [o for o in c["options"] if c["chip"] != "Wildcard" or ext_gws[n_plan - 1] >= LAST_GW
                    or "weeks" in o or n_plan - at.get(o["gw"], n_plan) >= WC_MIN_WEEKS]
            c["gw"] = max(full or c["options"], key=lambda o: o["gain"])["gw"]
        best = next((o for o in c["options"] if o["gw"] == c["gw"]), None)
        if best:
            c["gain"] = best["gain"]
            if c["chip"] == "Triple Captain" and best.get("captain"):
                c["detail"] = f"captain {best['captain']['web_name']} projects {best['gain']:.1f} pts"
            elif c["chip"] in ("Free Hit", "Wildcard"):
                c["detail"] = f"{c['chip']} squad adds {best['gain']:.1f} expected pts over your planned team"
    planned = sorted((c for c in chips["all"] if c["plan_gw"]), key=lambda c: c["plan_gw"])
    if planned:
        c = planned[0]
        chips["reco"] = (f"Play {c['chip']} this GW (GW{c['gw']}, {c['gain']:+.1f} xPts) — {c['detail']}."
                         if c["play_now"] else
                         f"No chip this GW (GW{ext_gws[0]}). Planned: {c['chip']} in GW{c['plan_gw']} ({c['gain']:+.1f}).")


def _restate(path_res: dict, xp: dict, gws: list[int]) -> None:
    """After planning on profile values, restate every number shown (player totals, step gains, XI points,
    planned points) in plain expected points, so the page never shows adjusted values."""
    def tot(pid, ws):
        return sum(xp.get(pid, {}).get(w, 0.0) for w in ws)

    planned = 0.0
    for gi, step in enumerate(path_res["path"]):
        rest = gws[gi:]
        for p in step["in"] + step["out"]:
            p["xp5"] = round(tot(p["fpl_id"], gws), 3)
        added = sum(tot(p["fpl_id"], rest) for p in step["in"]) - sum(tot(p["fpl_id"], rest) for p in step["out"])
        step["added"], step["net"] = round(added, 1), round(added - 4 * step["hits"], 1)
        sq = path_res["plan_squads"][gi]
        for p in sq:
            p["xp5"], p["xpn"] = round(tot(p["fpl_id"], gws), 3), round(xp.get(p["fpl_id"], {}).get(gws[0], 0.0), 3)
        xi = sum(xp.get(p["fpl_id"], {}).get(gws[gi], 0.0) for p in sq if p["is_start"])
        cap = sum(xp.get(p["fpl_id"], {}).get(gws[gi], 0.0) for p in sq if p["is_captain"])
        step["xi"] = round(xi + cap, 2)
        if step.get("chip") == "Free Hit" and path_res.get("fh_squad"):  # the team fielded that week
            step["xi"] = round(_plan_val_at(path_res["fh_squad"], xp, gws[gi])["xi_cap"], 2)
        planned += xi + cap
    path_res["planned_pts"] = round(planned - 4 * path_res["hits_total"], 1)


# Default plan horizon for a user who hasn't picked one (optimizer_backtest with chips, 2026-11-25: 5 GWs 7,782 ·
# 6 7,733 · 8 7,925 · 10 7,693 · 12 7,696 · 15 7,690; 8 beat 12 in all three seasons). Mirrored in web/lib/horizon.ts.
DEFAULT_HORIZON = 8


def _last_horizon(sb, user_id, default=DEFAULT_HORIZON):
    """The horizon this user last planned at. There's only ever one optimizer_runs row per user, so
    reading it back makes the choice sticky: the cron and team-change re-runs keep whatever the user
    picked via the Optimizer's "Optimize my squad" control, instead of reverting to the default."""
    try:
        rows = (
            sb.table("optimizer_runs").select("horizon, objective").eq("user_id", user_id)
            .order("created_at", desc=True).limit(1).execute().data
        )
        # A free-tier run ("best for this week") isn't the user's horizon choice, so don't make it sticky.
        h = rows[0].get("horizon") if rows and rows[0].get("objective") != "best_this_week" else None
        return int(h) if h else default
    except Exception:  # noqa: BLE001 — table/column may be missing; fall back to the default
        return default


def has_access(sb, user_id) -> bool:
    """Pro features (migration 0030 has_access: owner, paid Pro or the 7-day trial). The shared demo ("me") always
    has them; so does everyone before 0030 is run (the old, all-free behaviour)."""
    if user_id == "me":
        return True
    try:
        return bool(sb.rpc("has_access", {"uid": user_id}).execute().data)
    except Exception:  # noqa: BLE001 — before migration 0030
        return True


# Free tier = "best for this week": a one-week plan on free transfers only (a hit is never worth this). The season
# replay (optimizer_backtest --horizon 1 --hit-cost 100) scores it ~28 pts/season better than the one-week plan
# with hits, and ~354 below the full plan with chips: that gap is what Pro sells.
FREE_HIT_COST = 100


def _free_week(universe, budget, current_ids, ft0, ft, gws, xp_true, hold_pts) -> tuple[dict, float]:
    """This week's best moves without hits (path_res shape), and their worth over `gws` if the squad is then held
    (vs holding the current squad), so free users can compare it with the full plan's gain."""
    global HIT_COST
    HIT_COST = FREE_HIT_COST
    try:
        res = _solve_path(universe, budget, current_ids, ft0, gws[:1], xp_true, ft_unlimited=(ft is None),
                          time_limit=60.0)
    finally:
        HIT_COST = 4
    pts = 0.0
    for g in gws:
        val, xi, _ = _best_xi(_owned_at_gw(res["gw0_squad"], xp_true, g))
        pts += val + max((p["xp"] for p in xi), default=0.0)
    return res, round(pts - hold_pts, 1)


# Model Lab (migrations 0031-0032): the user's active model, set per user by run_plan like FORCE. dials re-weight
# the projections (model_lab.py); decisions change how this user's plan is made (apply_decisions). The season
# replay (lab_replay.py) applies the same decisions.
LAB: dict = {}
RULES: dict = {}   # captain rule (+ capv), max_moves, min_bank (tenths of £m), chips {chip: "save" | first GW}, hit_cost
CAPTURE: dict = {}  # set while the comparison plan (Point Taken's model, default decisions) is being made
DECISIONS = {  # key: (module setting, min, max)
    "decay": ("DECAY", 0.7, 1.0), "bench": ("BENCH_WEIGHT", 0.0, 0.4), "ft_value": ("FT_VALUE", 0.0, 3.0),
}
CAPTAIN_RULES = ("top", "floor", "ceiling", "differential")
_LAB_CACHE: dict = {}


def chip_allowed(chip: str, gw: int) -> bool:
    """Lab chip rule: "save" keeps the chip out of the plan; a GW number means not before that GW."""
    r = (RULES.get("chips") or {}).get(chip)
    return r != "save" and not (isinstance(r, int) and gw < r)


def captain_value(xp: float, p10: float, p90: float, own: float, rule: str) -> float:
    """What the armband is worth to a manager with this captain rule (top = plain expected points):
    floor = half way from xp to the bad-week score, ceiling = half way to the good-week score,
    differential = up to +15% for a player nobody owns, down to -35% for one everyone owns."""
    if rule == "floor":
        return xp - 0.5 * max(0.0, xp - p10)
    if rule == "ceiling":
        return xp + 0.5 * max(0.0, p90 - xp)
    if rule == "differential":
        return xp * (1 + 0.5 * (0.3 - min(1.0, max(0.0, own))))
    return xp


def apply_decisions(dec: dict) -> dict:
    """Set this module's planning settings from Lab decisions (values clamped). Returns what to pass to
    restore_decisions afterwards."""
    saved = {n: globals()[n] for n in ("DECAY", "BENCH_WEIGHT", "BENCH_WEIGHT_GK", "FT_VALUE")}
    saved["CHIP_THRESHOLDS"] = dict(CHIP_THRESHOLDS)
    saved["_RULES"] = dict(RULES)

    def num(k):
        return isinstance(dec.get(k), (int, float)) and not isinstance(dec.get(k), bool)

    for key, (name, lo, hi) in DECISIONS.items():
        if num(key):
            globals()[name] = min(hi, max(lo, float(dec[key])))
            if name == "BENCH_WEIGHT":
                globals()["BENCH_WEIGHT_GK"] = globals()[name]
    if num("chip_scale"):  # < 1 plays chips more readily, > 1 waits for bigger weeks
        scale = min(2.0, max(0.5, float(dec["chip_scale"])))
        globals()["CHIP_THRESHOLDS"] = {k: v * scale for k, v in CHIP_THRESHOLDS.items()}
    if num("hit_cost") and dec["hit_cost"] >= 4:
        RULES["hit_cost"] = min(12.0, float(dec["hit_cost"]))
    if dec.get("captain") in CAPTAIN_RULES[1:]:
        RULES["captain"] = dec["captain"]
    if num("max_moves") and 1 <= dec["max_moves"] <= 5:
        RULES["max_moves"] = int(dec["max_moves"])
    if num("min_bank") and dec["min_bank"] > 0:
        RULES["min_bank"] = int(min(50, dec["min_bank"]))
    chips = dec.get("chips") if isinstance(dec.get("chips"), dict) else {}
    rules = {c: (v if v == "save" else int(v)) for c, v in chips.items()
             if c in CHIP_CODES and (v == "save" or (isinstance(v, (int, float)) and 1 <= v <= LAST_GW))}
    if rules:
        RULES["chips"] = rules
    return saved


def restore_decisions(saved: dict) -> None:
    saved = dict(saved)
    RULES.clear()
    RULES.update(saved.pop("_RULES"))
    globals().update(saved)


def _active_model(sb, user_id) -> dict | None:
    """The user's active Lab model, if they have Pro access (owner / paid / trial); None before migration 0031."""
    if user_id == "me":
        return None
    try:
        rows = (sb.table("user_models").select("name, dials, decisions").eq("user_id", user_id).eq("active", True)
                .limit(1).execute().data)
    except Exception:  # noqa: BLE001 — before migration 0031
        return None
    return rows[0] if rows and has_access(sb, user_id) else None


def _lab_rows(sb) -> list[dict]:
    """Projections with their parts (Lab formula, captain ranges). Read once per process."""
    if "rows" not in _LAB_CACHE:
        _LAB_CACHE["rows"] = model_lab.fetch_rows(sb, MODEL_VERSION)
        _LAB_CACHE["players"] = {p["fpl_id"]: p for p in sb.table("players").select(
            "fpl_id, position, now_cost, form, ict_index").execute().data}
    return _LAB_CACHE["rows"]


def _lab_xp(sb, dials: dict) -> dict[int, dict[int, float]]:
    """Every player's projection per GW under the dials."""
    _lab_rows(sb)
    return model_lab.xp_by_gw(_LAB_CACHE["rows"], _LAB_CACHE["players"], dials)


def _captain_values(sb, xp_by_gw: dict, gws: set, rule: str) -> dict:
    """Captain value per player and GW for a Lab captain rule, from the stored ranges (scaled to the model's xp)."""
    out: dict = {}
    for r in _lab_rows(sb):
        g = r["gw"]
        xp = xp_by_gw.get(r["player_id"], {}).get(g)
        if g not in gws or xp is None:
            continue
        c = r.get("components") or {}
        rg, base = c.get("range") or {}, r.get("x_pts") or 0.0
        lo = (rg.get("p10", base) / base) if base > 0 else 1.0
        hi = (rg.get("p90", base) / base) if base > 0 else 1.0
        own = (c.get("why") or {}).get("own") or 0.0
        out.setdefault(r["player_id"], {})[g] = captain_value(xp, xp * lo, xp * hi, own, rule)
    return out


def _lock_ban(sb, user_id) -> tuple[set[int], set[int]]:
    """The user's locked and banned players (migration 0026); none if unset or the columns don't exist yet."""
    if user_id == "me":
        return set(), set()
    try:
        rows = sb.table("profiles").select("plan_lock, plan_ban").eq("id", user_id).limit(1).execute().data
        r = rows[0] if rows else {}
        return set(r.get("plan_lock") or []), set(r.get("plan_ban") or [])
    except Exception:  # noqa: BLE001 — before migration 0026
        return set(), set()


def _plan_with_fallback(sb, user_id, horizon, profile, lock, ban) -> None:
    try:
        _run_plan(sb, user_id, horizon, profile)
    except RuntimeError as exc:
        if not (lock or ban):
            raise
        # No legal squad with these locks/bans (budget, 3-per-club, position counts): plan without them and
        # say so on the Optimizer page (transfers.forced.ignored).
        print(f"  lock/ban made the plan impossible ({exc}); planning without them")
        FORCE["lock"], FORCE["ban"], FORCE["ignored"] = set(), set(), {1}
        _run_plan(sb, user_id, horizon, profile)


def run_plan(sb, user_id="me", horizon=None, profile=None) -> None:
    lock, ban = _lock_ban(sb, user_id)
    FORCE["lock"], FORCE["ban"] = lock - ban, ban
    model = _active_model(sb, user_id)
    try:
        if not model:
            _plan_with_fallback(sb, user_id, horizon, profile, lock, ban)
            return
        dec = model.get("decisions") or {}
        if horizon is None and isinstance(dec.get("horizon"), (int, float)) and dec["horizon"] >= 1:
            horizon = int(dec["horizon"])
        # Side by side: first the plan Point Taken's model would make with the usual settings (not stored), ...
        CAPTURE.clear()
        CAPTURE["on"] = True
        try:
            _plan_with_fallback(sb, user_id, horizon, profile, lock, ban)
        except Exception as exc:  # noqa: BLE001 — the comparison is optional; the user's plan must still be made
            print(f"  comparison plan failed ({exc}); planning without it")
        baseline = {k: v for k, v in CAPTURE.items() if k != "on"} or None
        CAPTURE.clear()
        FORCE["lock"], FORCE["ban"] = lock - ban, ban
        FORCE.pop("ignored", None)
        # ... then the user's plan on their model and decisions.
        saved = apply_decisions(dec)
        LAB.update(name=model.get("name"), dials=model.get("dials") or {}, baseline=baseline)
        print(f"  Lab model '{model.get('name')}' (decisions {dec})")
        try:
            _plan_with_fallback(sb, user_id, horizon, profile, lock, ban)
        finally:
            restore_decisions(saved)
    finally:
        FORCE.pop("ignored", None)
        FORCE["lock"], FORCE["ban"] = set(), set()
        RULES.pop("capv", None)  # a style's captain values belong to this user only
        LAB.clear()
        CAPTURE.clear()


def _plan_summary(path_res, gws, chips, captain) -> dict:
    """A plan in brief for the Lab's side-by-side view."""
    return {
        "planned_pts": path_res["planned_pts"],
        "captain": captain["web_name"] if captain else None,
        "moves": [{"gw": st["gw"], "out": [o["web_name"] for o in st["out"]], "in": [i["web_name"] for i in st["in"]],
                   "hits": st["hits"], "chip": st.get("chip")} for st in path_res["path"]],
        "chips": [{"chip": c["chip"], "gw": c["plan_gw"]} for c in chips["all"] if c.get("plan_gw")],
        "squads": [[p["fpl_id"] for p in sq] for sq in path_res["plan_squads"]],
        "hits_by_gw": list(path_res["hits_by_gw"]),
        "gws": list(gws[:len(path_res["plan_squads"])]),
        "meta": {p["fpl_id"]: {"fpl_id": p["fpl_id"], "web_name": p["web_name"], "position": p["position"]}
                 for sq in path_res["plan_squads"] for p in sq},
    }


def _plan_value(summary: dict, xp: dict) -> float:
    """A plan's squads valued on a model's projections: best XI + captain each GW, minus FPL's -4 per hit
    (chips not counted)."""
    meta = summary["meta"]
    total = 0.0
    for g, ids, hits in zip(summary["gws"], summary["squads"], summary["hits_by_gw"]):
        total += _plan_val_at([meta[i] for i in ids], xp, g)["xi_cap"] - 4 * hits
    return round(total, 1)


def _run_plan(sb, user_id="me", horizon=None, profile=None) -> None:
    pool, all_gws, short_by_id, xp5_by_id, xpn_by_id, xp_by_gw = load_pool(sb)
    if not all_gws:
        print("No projections found — run the model first.")
        return
    xp_pt = xp_by_gw  # Point Taken's projections (for the side-by-side valuation)
    if "dials" in LAB:
        # The user's own model: their re-weighted projections replace ours for every player and GW.
        xp_by_gw = _lab_xp(sb, LAB["dials"])
        for pid, by in xp_by_gw.items():
            xpn_by_id[pid] = by.get(all_gws[0], 0.0)
            xp5_by_id[pid] = sum(by.get(g, 0.0) for g in all_gws[:5])
        for p in pool:
            p["xpn"] = round(xpn_by_id.get(p["fpl_id"], 0.0), 3)
    state = _current_state(sb, user_id)
    if not state:
        print(f"[{user_id[:8]}] no squad synced — skipping.")
        return

    # Horizon = how many upcoming gameweeks to plan over. Default to the user's last choice; clamp to
    # the gameweeks we actually have projections for.
    if horizon is None:
        horizon = _last_horizon(sb, user_id)
    horizon = max(1, min(int(horizon), len(all_gws)))
    gws = all_gws[:horizon]
    half_end = CHIP_HALF_END if gws[0] <= CHIP_HALF_END else LAST_GW
    scan = [g for g in all_gws if gws[-1] < g <= half_end] if CHIP_SCAN else None

    # Transfers the user already made in FPL this GW: plan from the squad after them, not the one FPL still shows.
    synced_ids = sorted(state["ids"])  # the squad as FPL / the upload shows it (based_on: the web's "stale" check)
    confirmed = _confirmed(sb, user_id, gws[0], set(state["ids"]))
    if confirmed:
        state["ids"] = [i for i in state["ids"] if i not in confirmed[1]] + confirmed[0]
        print(f"  confirmed in FPL for GW{confirmed[2]}: out {confirmed[1]}, in {confirmed[0]}: planning from the new squad")

    # Risk profile: plan on the profile's values (risk.py); xp_true keeps plain expected points for display,
    # the "holding" comparison and the profile's cost.
    dials = risk.dials_of(profile) if profile else _profile_of(sb, user_id)
    plain = risk.is_plain(dials)
    xp_true = xp_by_gw
    RULES.pop("capv", None)
    if not plain:
        xp_by_gw = _profile_values(sb, xp_true, list(gws) + list(scan or []), dials)
        cap_dials = risk.captain_dials(dials)
        if cap_dials:  # the captain dial differs from the rest: the armband's extra uses it (risk.py)
            RULES["capv"] = _profile_values(sb, xp_true, list(gws) + list(scan or []), cap_dials)
    if RULES.get("captain"):
        RULES["capv"] = _captain_values(sb, xp_by_gw, set(gws) | set(scan or []), RULES["captain"])

    current_ids = set(state["ids"])
    cur_rows = (
        sb.table("players").select("fpl_id, web_name, position, team_id, now_cost")
        .in_("fpl_id", list(current_ids)).execute().data
    )
    current = [_entry(p, short_by_id, xp5_by_id, xpn_by_id, is_current=True) for p in cur_rows]
    _set_horizon_xp(current + pool, xp_by_gw, gws)
    # An owned player "costs" his SELLING price (purchase + half the rise), so the budget below is what
    # you could actually raise. Players you don't own yet cost their current price.
    sell = {}
    if state["fpl_entry_id"] and state["free_transfers"] is not None:
        try:
            with FplClient() as client:
                sell = selling_prices(client, state["fpl_entry_id"], list(current_ids | set(confirmed[1] if confirmed else [])))
        except Exception as exc:  # noqa: BLE001 — fall back rather than skip the plan
            # The last plan's selling prices (still right unless prices moved since), then today's prices.
            prev = (sb.table("optimizer_runs").select("transfers").eq("user_id", user_id)
                    .order("created_at", desc=True).limit(1).execute().data or [{}])[0]
            sell = {int(k): v for k, v in ((prev.get("transfers") or {}).get("sell") or {}).items()}
            print(f"  selling prices unavailable ({exc}); using {'the last plan' if sell else 'current'}'s prices")
    for c in current:
        c["buy_cost"] = c["cost"]  # today's price: what buying him back costs once he's been sold
        c["cost"] = sell.get(c["fpl_id"], c["cost"])
    done_moves = None
    if confirmed:
        # The bank after the confirmed moves (sold at selling price, bought at today's price) and the free transfers
        # they used; any move beyond the free ones was a hit already taken.
        ins, outs, done_gw = confirmed
        out_rows = sb.table("players").select("fpl_id, web_name, position, team_id, now_cost").in_("fpl_id", outs).execute().data
        gone = [_entry(p, short_by_id, xp5_by_id, xpn_by_id, is_current=False) for p in out_rows]
        state["bank"] += sum(sell.get(g["fpl_id"], g["cost"]) for g in gone) - sum(c["buy_cost"] for c in current if c["fpl_id"] in ins)
        ft_before = state["free_transfers"]
        if ft_before is not None:
            state["free_transfers"] = max(0, ft_before - len(ins))
            if done_gw < gws[0]:  # made for the deadline that just passed: this GW adds its free transfer (max 5)
                state["free_transfers"] = min(5, state["free_transfers"] + 1)
        move = lambda p: {k: p[k] for k in ("fpl_id", "web_name", "position", "team_short")}  # noqa: E731
        done_moves = {"gw": done_gw, "in": [move(c) for c in current if c["fpl_id"] in ins], "out": [move(g) for g in gone],
                      "hits": 0 if ft_before is None else max(0, len(ins) - ft_before),
                      # The bank and free transfers after these moves: the one figure every screen shows (web
                      # lib/my-state.ts effectiveState), so none has to redo this sum.
                      "bank": state["bank"], "ft": state["free_transfers"]}
    owned = [{"fpl_id": c["fpl_id"], "web_name": c["web_name"], "position": c["position"],
              "team_short": c["team_short"]} for c in current]
    universe = _bounded_universe(current, pool, xp_by_gw, list(gws) + list(scan or []), RULES.get("capv"))
    if not plain:
        # A style's shortlist alone can miss players a Balanced plan would pick, and the Balanced plan solved below
        # (the style's cost and its fallback) must be the same plan a Balanced user gets (GW17: Bold's shortlist
        # left out Rushworth and Mfuni, so its Balanced fallback Wildcard was +11.9 instead of +13.3). Add
        # Balanced's own shortlist, ranked on plain expected points, then put the style's values back.
        _set_horizon_xp(current + pool, xp_true, gws)
        have = {u["fpl_id"] for u in universe}
        universe = _canonical(universe + [p for p in _bounded_universe(current, pool, xp_true, list(gws) + list(scan or []))
                                          if p["fpl_id"] not in have])
        _set_horizon_xp(current + pool, xp_by_gw, gws)
    if FORCE["lock"] or FORCE["ban"]:
        # Locked players must be in the solver's pool; banned ones you don't own are dropped (owned ones stay so
        # the MILP can sell them).
        have = {u["fpl_id"] for u in universe}
        universe += [p for p in pool if p["fpl_id"] in FORCE["lock"] and p["fpl_id"] not in have]
        universe = [u for u in universe if u["fpl_id"] not in FORCE["ban"] or u["fpl_id"] in current_ids]
        print(f"  locked {sorted(FORCE['lock'])}, banned {sorted(FORCE['ban'])}")

    budget = sum(c["cost"] for c in current) + state["bank"]
    ft = state["free_transfers"]
    ft0 = 15 if ft is None else max(0, ft)  # 0 is real: a screenshot upload can record the free transfer as used
    print(f"Multi-week plan: {len(gws)} GWs (GW{gws[0]}-{gws[-1]}), FT={'inf' if ft is None else ft0}, "
          f"budget £{budget/10:.1f}m, universe {len(universe)} ...")

    # Give the MILP more time as the horizon grows (a 30-GW plan is a far bigger problem than 5).
    solve_time = min(300.0, 45.0 + 7.0 * len(gws))
    joint = JOINT_CHIPS and ft is not None
    played = _played_chip(sb, user_id, gws[0], state.get("chips_available")) if joint else None
    if played:
        print(f"  {played} already activated for GW{gws[0]}: planned around it")
    skip = _skipped_chip(sb, user_id, gws[0]) if joint and not played else None
    if skip:
        print(f"  {skip}: 'Not this week' for GW{gws[0]}: planned from GW{gws[0] + 1}")

    def solve(values: dict, style_dials: dict) -> dict:
        """The plan for these player values, charged this style's hit cost (FPL's real -4 is what's reported)."""
        global HIT_COST
        HIT_COST = risk.hit_cost(style_dials)
        if RULES.get("hit_cost"):
            HIT_COST = RULES["hit_cost"]  # Lab decision: how reluctant to take a hit
        try:
            if joint:
                # Chips planned with the transfers, looking ahead to the end of the chips' half (CHIP_TAIL).
                tail = list(scan or []) if CHIP_TAIL else []
                avail = state["chips_available"]
                held = {n for n, code in CHIP_CODES.items() if avail is None or code in avail}
                return _plan_chips(universe, current + pool, budget, current_ids, ft0, list(gws) + tail, values,
                                   held, len(tail), time_limit=solve_time, ft_value=FT_VALUE, played=played,
                                   skip=skip)
            return _solve_path(universe, budget, current_ids, ft0, gws, values,
                               ft_unlimited=(ft is None), time_limit=solve_time, ft_value=FT_VALUE)
        finally:
            HIT_COST = 4

    prev = None if CAPTURE.get("on") or TEST.get("rival") else _prev_week0(sb, user_id, gws[0], synced_ids, confirmed, dials)

    def sticky_solve(values: dict, style_dials: dict) -> tuple[dict, dict | None]:
        """solve() held to the last plan for this GW: its chip (PREV_CHIP0) and its week-0 squad (FIX0) stay unless the
        new plan beats them by the sticky margins. Used for the style's plan and for the Balanced plan, since either can
        be the one shown (2 Jan: a style that cost more than STYLE_MARGIN fell back to a Balanced plan solved without
        holding, so the Wildcard squad still reshuffled every refresh)."""
        global PREV_CHIP0
        PREV_CHIP0 = (prev[1].get("chip") or "") if prev else None
        try:
            res = solve(values, style_dials)
        finally:
            PREV_CHIP0 = None
        if prev and (res["path"][0].get("chip") or "") != (prev[1].get("chip") or ""):
            print(f"  sticky chip: GW{gws[0]} {prev[1].get('chip') or 'no chip'} -> {res['path'][0].get('chip') or 'no chip'} "
                  f"(beat the last plan by more than {STICKY_MARGIN})")
        # Sticky plan: if the last plan for this GW (same squad and choices) asked for different moves this week, value
        # it on today's projections with its week-0 squad fixed, and keep it unless the new plan beats it by
        # STICKY_MARGIN. "sticky" records what happened so the web and the alert can say why the plan changed (or held).
        sticky = None
        if prev:
            target, pstep = prev
            new0 = res["path"][0]
            mv = lambda st: ({m["fpl_id"] for m in st.get("in") or []}, {m["fpl_id"] for m in st.get("out") or []})  # noqa: E731
            if mv(new0) != mv(pstep) and (new0.get("chip") or None) == (pstep.get("chip") or None):
                have = {u["fpl_id"] for u in universe}
                universe.extend(p for p in pool if p["fpl_id"] in target - have)
                if target <= {u["fpl_id"] for u in universe}:
                    old = _with_fix0(target, lambda: solve(values, style_dials))
                    if old is not None:
                        gain = round(res["objective"] - old["objective"], 2)
                        swaps = lambda st: ", ".join(f"{o['web_name']} → {i['web_name']}" for o, i in zip(st["out"], st["in"])) or "no transfer"  # noqa: E731
                        # Whose projection moved since the last plan (the reason the advice changed), biggest first.
                        moved = sorted(({"name": m["web_name"], "was": round(m.get("xp5") or 0, 1),
                                         "now": round(xp5_by_id.get(m["fpl_id"], 0.0), 1)}
                                        for m in (pstep.get("in") or []) + (pstep.get("out") or []) + (new0.get("in") or []) + (new0.get("out") or [])),
                                       key=lambda d: -abs(d["now"] - d["was"]))
                        moved = [d for i, d in enumerate(moved) if abs(d["now"] - d["was"]) >= 0.5 and d["name"] not in {x["name"] for x in moved[:i]}][:3]
                        sticky = {"gain": gain, "prev": swaps(pstep), "new": swaps(new0), "kept": gain < (STICKY_MARGIN_WC if new0.get("chip") == "Wildcard" else STICKY_MARGIN), "moved": moved}
                        if sticky["kept"]:
                            res = old
                        print(f"  sticky: last plan {sticky['prev']} vs new {sticky['new']}: new is {gain:+.2f} "
                              f"-> {'kept the last plan' if sticky['kept'] else 'changed'}")
        return res, sticky

    path_res, sticky = sticky_solve(xp_by_gw, dials)
    profile = risk.label(dials)
    risk_info = {"profile": profile, "dials": dials}
    if not plain:
        # The profile's cost: the Balanced plan for the same squad, solved the same way (chips, look-ahead, FT
        # value, Lab rules; PT-13), in plain expected points. Only the style's values and captain dial are removed.
        style_capv = RULES.pop("capv", None)
        if RULES.get("captain"):  # a Lab captain rule is not part of the style: keep it for Balanced too
            RULES["capv"] = style_capv
        try:
            bal, bal_sticky = sticky_solve(xp_true, risk.dials_of("balanced"))
        finally:
            RULES["capv"] = style_capv
            if style_capv is None:
                RULES.pop("capv", None)
        _restate(bal, xp_true, gws)  # both counted the same way, over the plan's GWs
        _restate(path_res, xp_true, gws)
        risk_info.update(cost_gw=round(bal["path"][0]["xi"] - 4 * bal["path"][0]["hits"]
                                       - (path_res["path"][0]["xi"] - 4 * path_res["path"][0]["hits"]), 1),
                         cost_plan=round(bal["planned_pts"] - path_res["planned_pts"], 1),
                         balanced_captain=next((p["web_name"] for p in bal["gw0_squad"] if p["is_captain"]), None))
        print(f"  {profile} profile: costs {risk_info['cost_gw']:+.1f} this GW, {risk_info['cost_plan']:+.1f} over the plan "
              f"(Balanced captain: {risk_info['balanced_captain']})")
        risk_info["used"] = style_within(path_res, bal, xp_true, list(gws))
        if not risk_info["used"] and _style_forced(sb, user_id, gws[0]):
            print(f"  {profile} profile chosen for this GW by the user (\"Use my style this week\"): keeping it")
            risk_info["used"], risk_info["forced"] = True, True
        if not risk_info["used"] and not CAPTURE.get("on"):
            risk_info["alt"] = _style_alt(sb, path_res, bal, xp_true, gws[0])
        if not risk_info["used"]:
            # Points first: the style would give up clear points, so the Balanced plan is the plan (its chips, Free
            # Hit team and XI), and everything after this works in plain expected points.
            print(f"  {profile} profile gives up more than {STYLE_MARGIN} xPts a GW: using the Balanced plan")
            path_res, xp_by_gw, plain, sticky = bal, xp_true, True, bal_sticky
            if not RULES.get("captain"):
                RULES.pop("capv", None)
    # Chase a rival (chase.py): on top of the plan above, when the user has chosen a rival to pass.
    chase_cfg = _rival_chase(sb, user_id) if ft is not None and state["fpl_entry_id"] else None
    if chase_cfg and chase_cfg["entry"] != state["fpl_entry_id"]:
        try:
            cinfo, cres, cvals = _chase(sb, chase_cfg, state["fpl_entry_id"], list(gws), scan, xp_by_gw, xp_true,
                                        path_res, solve, risk.dials_of("balanced") if plain else dials)
        except Exception as exc:  # noqa: BLE001 — the chase must never cost the user their plan
            print(f"  rival chase skipped ({exc.__class__.__name__}: {exc})")
            cinfo, cres = None, None
        if cinfo:
            risk_info["chase"] = cinfo
        if cres is not None:
            path_res, xp_by_gw, plain = cres, cvals, False
    if played == "Free Hit" and path_res.get("fh_squad") and not CAPTURE.get("on"):
        prev = _last_free_hit(sb, user_id, gws[0], dials)
        if prev:
            xp0 = {pid: v.get(gws[0], 0.0) for pid, v in xp_true.items()}
            meta = {p["fpl_id"]: p for p in pool}
            meta.update({p["fpl_id"]: p for p in current if p["fpl_id"] in meta})  # yours at your selling price
            st = sb.table("players").select("fpl_id, status").in_("fpl_id", [p["fpl_id"] for p in prev]).execute().data
            new = path_res["fh_squad"]
            kept = keep_free_hit(prev, new, xp0, meta, budget, {r["fpl_id"] for r in st if r["status"] != "a"})
            if kept:
                gap = fielded(new, xp0) - fielded(kept, xp0)
                print(f"  Free Hit team kept from the last update (best alternative {gap:+.2f})")
                path_res["fh_kept"] = round(max(0.0, gap), 2)  # shown on Transfers: what a reshuffle would add
                path_res["fh_squad"] = kept
                path_res["path"][0]["xi"] = round(fielded(kept, xp0), 2)
            else:
                print(f"  Free Hit team changed: {len(xi_ids(new) - xi_ids(prev))} new starter(s)")
    squad = path_res["gw0_squad"]
    path = path_res["path"]
    captain = next((p for p in squad if p["is_captain"]), None)
    # Sticky captain: keep the captain the user set in FPL (their confirmation) or the last plan's, when he still starts
    # and the new pick is within CAP_STICKY projected points; a near-tie must not flip the armband each refresh.
    ref = None if CAPTURE.get("on") else _ref_captain(sb, user_id, gws[0])
    alt = next((p for p in squad if p["fpl_id"] == ref and p["is_start"]), None) if captain and ref != captain["fpl_id"] else None
    if alt and (captain.get("xpn") or 0) - (alt.get("xpn") or 0) < CAP_STICKY:
        print(f"  sticky captain: kept {alt['web_name']} (new pick {captain['web_name']} only "
              f"{(captain.get('xpn') or 0) - (alt.get('xpn') or 0):+.2f})")
        if alt.get("is_vice"):
            captain["is_vice"] = True
        alt["is_vice"], alt["is_captain"], captain["is_captain"] = False, True, False
        captain = alt

    # The plan's total in plain expected points, chips included (Bench Boost bench, Triple Captain's extra, the Free
    # Hit team on its week), the same way the week view adds it up (2026-12-26: it left chip points out).
    path_res["planned_pts"] = round(plain_value(path_res, xp_true, gws)[1], 1)
    # Value of the plan vs simply holding your current squad (no transfers) over the horizon.
    hold_pts = 0.0
    for g in gws:
        pls = _owned_at_gw(owned, xp_true, g)
        val, xi, _ = _best_xi(pls)
        cap_xp = max((p["xp"] for p in xi), default=0.0)
        hold_pts += val + cap_xp
    gain = round(path_res["planned_pts"] - hold_pts, 1)

    print(f"\nTransfer path (planned {path_res['planned_pts']} pts vs {round(hold_pts,1)} holding = {gain:+.1f}):")
    for step in path:
        if step["num"] == 0:
            print(f"  GW{step['gw']}: roll (FT banked: {step['free']})")
        else:
            moves = ", ".join(f"{o['web_name']}->{i['web_name']}" for o, i in zip(step["out"], step["in"]))
            hit = f", -{HIT_COST*step['hits']} hit" if step["hits"] else ""
            print(f"  GW{step['gw']}: {step['num']} transfer(s){hit}  [{moves}]")

    # Preseason (no FT set) every chip is available by definition; the synced chip list is
    # unreliable until the season starts, so don't let it suppress a recommendation.
    chips_avail = None if ft is None else state["chips_available"]
    gw_flags = _gw_flags(sb, gws)
    dgw_bgw = [f"GW{g}:{fl['type']}" for g, fl in sorted(gw_flags.items()) if fl["type"]]
    if dgw_bgw:
        print(f"  Fixture flags: {', '.join(dgw_bgw)}")
    no_wc = path_res.get("no_wc")
    wc_base = ((no_wc["plan_squads"], no_wc["hits_by_gw"], [st["free"] for st in no_wc["path"]]) if no_wc else None)
    far = None
    later_gws = [g for g in all_gws if g > gws[-1]]
    if joint and later_gws and not CAPTURE.get("on"):
        people = current + pool
        try:
            def ahead(r):
                st = r["path"][-1]
                kept = st["chip"] in ("Wildcard", "Free Hit")  # these weeks leave the banked transfers as they are
                left = st["free"] if kept else min(FT_CAP, max(0, st["free"] - st["num"]) + 1)
                sq, _, fr = _look_ahead(r["plan_squads"], [s["free"] for s in r["path"]] + [left], people, budget,
                                        xp_true, list(gws), later_gws)
                return sq, _, fr
            p = ahead(path_res)
            p[1][:len(gws)] = path_res["hits_by_gw"]
            w = p
            if no_wc:
                w = ahead(no_wc)
                w[1][:len(gws)] = no_wc["hits_by_gw"]
            far = {"gws": list(gws) + later_gws, "xp": xp_true, "people": people, "plan": p, "wc": w}
        except RuntimeError as exc:  # a look ahead must never cost the user their plan
            print(f"  look ahead to GW{LAST_GW} failed ({exc})")
        _set_horizon_xp(current + pool, xp_by_gw, gws)
    if far:
        gw_flags = _gw_flags(sb, far["gws"])
    chips = _chip_plan(path_res["plan_squads"], path_res["hits_by_gw"], universe, budget, xp_by_gw, gws, chips_avail, gw_flags,
                       frees_by_gw=[step["free"] for step in path_res["path"]], scan_gws=scan, xp_show=xp_true,
                       fh_pool=current + pool, wc_base=wc_base, next_half=joint, far=far)
    if not plain:
        _restate_chips(chips, path_res["plan_squads"], path_res["hits_by_gw"], list(gws) + list(scan or []), len(gws),
                       xp_true, wc_base)
    if joint:
        _apply_sched(chips, path_res, gws, xp_true, played, far)
        chips["skipped"] = skip
        if skip:  # say it's the user's call, so a planned-later or kept chip doesn't read as the model changing its mind
            for c in chips["all"]:
                if c["chip"] == skip and c["available"]:
                    c["detail"] = "not this week (your choice); " + c["detail"]
                    chips["reco"] = f"{skip}: not this week, your choice. " + chips["reco"]
        if chips["now"] and chips["now"]["chip"] == "Free Hit" and path_res.get("fh_squad"):
            # This week's pitch, captain and bench are the Free Hit team (your own squad comes back next GW).
            squad = _with_roles(path_res["fh_squad"], {pid: v.get(gws[0], 0.0) for pid, v in xp_true.items()})
            # Shown numbers in plain expected points, as _restate does for the plan's own squads (the Free Hit team
            # was picked on the play style's values, which the pitch must never show as xPts).
            for p in squad:
                by = xp_true.get(p["fpl_id"], {})
                p["xpn"], p["xp5"] = round(by.get(gws[0], 0.0), 3), round(by.get(gws[0], 0.0), 3)
            captain = next((p for p in squad if p["is_captain"]), None)
    print("\nChip timing:")
    for c in chips["all"]:
        flag = "" if c["available"] else " (used)"
        when = "play NOW" if c["play_now"] else f"plan GW{c['plan_gw']}" if c["plan_gw"] else "hold"
        print(f"  {c['chip']:15} {when:10} GW{c['gw']}  {c['gain']:+.1f}{flag}  — {c['detail']}")
    print(f"  => {chips['reco']}")

    print(f"\nThis week's XI (captain {captain['web_name'] if captain else '?'}):")
    _print_squad(squad, captain)

    if CAPTURE.get("on"):
        CAPTURE.update(_plan_summary(path_res, gws, chips, captain))
        return
    chip_fixtures = None
    if joint:
        try:
            chip_fixtures = _chip_cases(sb, chips, path_res, list(gws), list(scan or []), xp_true, current, pool, budget, far)
        except Exception as exc:  # noqa: BLE001 - the explanation must never cost the user their plan
            print(f"  chip cases failed ({exc.__class__.__name__}: {exc}); plan saved without them")
    no_chip = path_res.get("no_chip")
    compare = None
    if LAB.get("baseline"):
        b = LAB["baseline"]
        mine = _plan_summary(path_res, gws, chips, captain)
        compare = {
            "model": LAB.get("name"),
            "pt": {k: b[k] for k in ("planned_pts", "captain", "moves", "chips")},
            "mine": {k: mine[k] for k in ("planned_pts", "captain", "moves", "chips")},
            # each plan valued on both models' projections (XI + captain - hits; chips not counted)
            "value": {"pt_on_pt": _plan_value(b, xp_pt), "mine_on_pt": _plan_value(mine, xp_pt),
                      "pt_on_mine": _plan_value(b, xp_true), "mine_on_mine": _plan_value(mine, xp_true)},
        }
        v = compare["value"]
        print(f"  side by side: on our projections yours {v['mine_on_pt']} vs ours {v['pt_on_pt']}; "
              f"on yours {v['mine_on_mine']} vs {v['pt_on_mine']}")

    if not has_access(sb, user_id):
        # Free tier: only this week's no-hit moves are stored (the full plan never leaves the worker, so it can't
        # be read from optimizer_runs); `locked` carries the full plan's headline for the paywall.
        free, free_gain = _free_week(universe, budget, current_ids, ft0, ft, gws, xp_true, hold_pts)
        step = free["path"][0]
        fsquad = free["gw0_squad"]
        transfers = {
            "out": step["out"], "in": step["in"], "num": step["num"],
            "free_transfers": None if ft is None else ft0, "hits": 0, "hit_cost": 0,
            "path": [step], "chips": [], "chip_reco": None, "chip_now": None,
            "risk": {"profile": "balanced"},
            # Valued like the full plan (over all `gws`, squad then held), so it compares with holding and Pro.
            "planned_pts": round(hold_pts + free_gain, 1), "hold_pts": round(hold_pts, 1),
            "based_on": synced_ids,
            "confirmed": done_moves,
            "forced": {"lock": [], "ban": [], "ignored": False},
            "sell": {str(k): v for k, v in sell.items()},
            "locked": {"horizon": len(gws), "plan_gain": gain, "free_gain": free_gain,
                       "chips": sum(1 for c in chips["all"] if c.get("plan_gw") or c.get("play_now"))},
        }
        print(f"\nFree tier: this week's moves {free_gain:+.1f} over {len(gws)} GWs (full plan {gain:+.1f}); stored only these.")
        _write_run(sb, gws[0], fsquad, next((p for p in fsquad if p["is_captain"]), None), transfers=transfers,
                   gain=free_gain, objective="best_this_week", horizon=len(gws), chip_reco=None, user_id=user_id)
        return

    immediate = path[0]
    transfers = {
        "out": immediate["out"],
        "in": immediate["in"],
        "num": immediate["num"],
        "free_transfers": None if ft is None else ft0,
        "hits": immediate["hits"],
        "hit_cost": HIT_COST * immediate["hits"],
        "path": path,
        "chips": chips["all"],
        "chips_next": chips["next"],  # the GW20-38 set while still in GW1-19: an early look, not part of the verdict
        "chip_fixtures": chip_fixtures,  # every club's fixtures in view, for the case behind each chip (chip_case.py)
        # the transfers the plan would make without its chips, so a chip's effect on them can be shown
        "chip_without": [{"gw": st["gw"], "in": [p["web_name"] for p in st["in"]], "out": [p["web_name"] for p in st["out"]],
                          "hits": st["hits"]} for st in no_chip["path"]] if no_chip else None,
        "chip_reco": chips["reco"],
        "chip_now": chips["now"]["chip"] if chips["now"] else None,  # the chip to play this GW (one verdict)
        "chip_played": chips.get("played"),  # the chip the user already activated for this GW (planned around)
        "chip_skipped": chips.get("skipped"),  # "Not this week": kept out of this GW, planned from the next
        "risk": risk_info,  # profile used, and its cost in expected points vs Balanced
        "fh_kept": path_res.get("fh_kept"),  # Free Hit team kept from the last update: xPts a reshuffle would add
        "model": LAB.get("name"),  # the user's Lab model this plan was made on (None = Point Taken's)
        "rules": {k: v for k, v in RULES.items() if k != "capv"} or None,  # the Lab decisions applied
        "compare": compare,  # Lab: this plan vs Point Taken's (model + usual settings), valued on both models
        "planned_pts": path_res["planned_pts"],
        "hold_pts": round(hold_pts, 1),
        # The squad this plan was computed against, so the web can detect when the user's team has
        # changed since (upload/sync) and flag the plan as stale until the next optimize run.
        "based_on": synced_ids,
        # Moves the user already made in FPL this GW (they said so; _confirmed): the plan starts after them, and the
        # web / reminders show them with path[0] as this GW's moves.
        "confirmed": done_moves,
        # Sticky plan (_prev_week0): the last plan's moves vs the new best, the gain, whether the last plan was kept,
        # and whose projections moved (the reason). None when nothing was compared.
        "sticky": sticky,
        # Lock / ban applied to this plan (ignored = they made it impossible, so it was planned without them).
        "forced": {"lock": sorted(FORCE["lock"]), "ban": sorted(FORCE["ban"]), "ignored": bool(FORCE.get("ignored"))},
        # Selling price of each owned player (tenths of £m; purchase + half the rise), for the web Planner's
        # budget. Empty when FPL's transfer history couldn't be read (the Planner then uses current prices).
        "sell": {str(k): v for k, v in sell.items()},
    }
    _write_run(sb, gws[0], squad, captain, transfers=transfers, gain=gain,
               objective="max_xpts_multiweek", horizon=len(gws), chip_reco=chips["reco"], user_id=user_id)


_STARTED = datetime.now(timezone.utc)  # when this process started, i.e. when it read the users' settings
_WROTE: set = set()                     # users this process has already written


def _write_run(sb, gw, squad, captain, transfers, gain, objective, horizon=5, chip_reco=None, user_id="me") -> None:
    if TEST["dry"]:
        print("\n--dry-run: nothing written. risk:", json.dumps((transfers or {}).get("risk") if isinstance(transfers, dict) else None)[:3000])
        return
    # Overlapping runs: the one that STARTED later read the user's latest settings, so it wins. A slower run (e.g. the
    # 2-hourly all-users plan) that started earlier must not replace it (2026-12-26 audit). Each plan stores its run's
    # start time; plans without one (older code) never block a write.
    if isinstance(transfers, dict):
        transfers["started_at"] = _STARTED.isoformat()
    if user_id not in _WROTE:
        try:
            last = (sb.table("optimizer_runs").select("transfers").eq("user_id", user_id)
                    .order("created_at", desc=True).limit(1).execute().data)
            other = ((last[0].get("transfers") or {}).get("started_at") if last else None)
            if other and datetime.fromisoformat(other) > _STARTED:
                print("\nA plan from a run that started after this one is already saved: not overwriting it.")
                return
        except Exception:  # noqa: BLE001 — never block a write on this check
            pass
    _WROTE.add(user_id)
    sb.table("optimizer_runs").delete().eq("user_id", user_id).execute()
    sb.table("optimizer_runs").insert(
        {
            "user_id": user_id,
            "gw": gw,
            "horizon": horizon,
            "objective": objective,
            "suggested_squad": squad,
            "transfers": transfers,
            "chip_reco": chip_reco,
            "captain_id": captain["fpl_id"] if captain else None,
            "expected_gain": gain,
        }
    ).execute()
    print("\nWrote optimizer_runs.")
    # Decision log: the latest plan for this GW, replaced on each run until the deadline, then kept for
    # post-mortems (optimizer_runs itself only holds the latest run).
    try:
        run = {"horizon": horizon, "objective": objective, "suggested_squad": squad, "transfers": transfers,
               "chip_reco": chip_reco, "captain_id": captain["fpl_id"] if captain else None, "expected_gain": gain}
        sb.table("decision_log").upsert({"user_id": user_id, "gw": gw, "run": run,
                                         "updated_at": datetime.now(timezone.utc).isoformat()},
                                        on_conflict="user_id,gw").execute()
    except Exception as exc:  # noqa: BLE001 — needs migration 0010
        print(f"  decision log skipped ({exc.__class__.__name__}); run supabase/migrations/0010 to enable")


def _all_user_ids(sb) -> list[str]:
    """The shared "me" demo plus every recently active registered user with an FPL entry (active_users.py)."""
    ids = ["me"]
    try:
        ids += [p["id"] for p in active_profiles(sb)]
    except Exception:  # noqa: BLE001 — profiles table may not exist yet
        pass
    return ids


def main() -> None:
    parser = argparse.ArgumentParser(description="FPL squad + transfer + chip optimizer (HiGHS MILP).")
    parser.add_argument("--fresh", action="store_true", help="best 15 from scratch")
    parser.add_argument("--transfers", action="store_true", help="single-deadline transfers (valued over 5 GWs)")
    parser.add_argument("--plan", action="store_true", help="full multi-week transfer path + chip timing (default)")
    parser.add_argument("--horizon", type=int, default=None,
                        help="number of upcoming GWs to plan over (default: the user's last choice, else 5)")
    parser.add_argument("--user", default=None, help="optimize a single user id (default: every user)")
    parser.add_argument("--risk", choices=risk.PROFILES, default=None, help="override the users' risk profile (testing)")
    parser.add_argument("--rival", type=int, default=None, help="chase this FPL entry for the user (testing)")
    parser.add_argument("--dry-run", action="store_true", help="plan but write nothing (testing)")
    args = parser.parse_args()
    TEST.update(rival=args.rival, dry=args.dry_run)
    load_dotenv()
    sb = db.get_client()
    if args.fresh:
        run_fresh(sb)
    elif args.transfers:
        run_transfers(sb)
    else:
        uids = [args.user] if args.user else _all_user_ids(sb)
        failed = []
        for uid in uids:
            try:
                run_plan(sb, uid, horizon=args.horizon, profile=args.risk)
            except Exception as exc:  # noqa: BLE001 — one user's bad team data must not stop everyone else's plan
                failed.append(uid)
                print(f"  plan FAILED for user {uid[:8]}: {exc.__class__.__name__}: {exc}")
        if failed and len(failed) == len(uids):
            raise SystemExit("every plan failed")


if __name__ == "__main__":
    main()
