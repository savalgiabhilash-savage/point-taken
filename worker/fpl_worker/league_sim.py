"""Rival-beating rate (PS-6): how often a strategy finishes above the managers it is up against.

The season replay (optimizer_backtest.py) scores a strategy in total points. A mini-league goal is about beating
particular people, so this replays the same seasons against leagues of rivals and measures:

  beat rate   share of league rivals finishing below you (ties count half)          - the headline number
  win rate    share of leagues you finish first in
  position    average finishing position in a league of LEAGUE_SIZE
  H2H weeks   share of (rival, gameweek) pairs where you outscored the rival that week

Rivals
  * Real managers (the season in progress only: FPL exposes managers' gameweek history for the current season, not
    past ones): a seeded random sample of the Overall league across every rank ("overall", 3 managers per standings
    page so ranks are spread), and the members of --entry's private classic leagues ("my_leagues"). (A top-100k pool
    was tried and dropped: those managers sit within ~15 points of each other, so every result was all or nothing.) Only manager ids and gameweek
    points (net of hits) are kept.
  * Synthetic managers (any season, from that season's real per-player data): a GW1 squad drawn by ownership
    (2 GK, 5 DEF, 5 MID, 3 FWD, max 3 per club, £100m), then each week 0-3 transfers (sell low-owned or non-playing
    players, buy what that week's managers bought: transfers_in), a starting XI by recent points and ownership, a
    captain weighted to the most owned, and each chip once per half in a random week. Calibrated against the real
    managers in the season in progress (mean and spread of gameweek points; --calibrate).

Leagues: N_LEAGUES random leagues of LEAGUE_SIZE - 1 rivals drawn from one pool, the same leagues for every strategy
(paired). The 90% intervals on differences come from resampling the rival pool (bootstrap); they do NOT include the
replay's own noise (one run per strategy), which PT-1 measures separately.

    python -m fpl_worker.league_sim --seasons 2025-26 2026-27 --strategies balanced bold safe
    python -m fpl_worker.league_sim --calibrate            # synthetic vs real managers, season in progress
"""

from __future__ import annotations

import argparse
import json
import math
import time
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from . import fpl_history, optimizer_backtest, risk
from .fpl_client import FplClient

CACHE = Path(".cache") / "league_sim"
REPORTS = Path("reports")
CURRENT = "2026-27"
LEAGUE_SIZE = 12          # you + 11 rivals
N_LEAGUES = 4000
N_BOOT = 200
N_SYNTH = 1000
HORIZON = 8               # the live default plan length
OVERALL_LEAGUE = 314
PER_PAGE = 3              # managers kept per standings page (neighbours in rank score alike)
QUOTA = {"GK": 2, "DEF": 5, "MID": 5, "FWD": 3}
# Synthetic managers' habits (calibrated with --calibrate on the season in progress)
TRANSFERS_P = (0.30, 0.45, 0.20, 0.05)   # chance of 0, 1, 2, 3 transfers in a week
HIT_OK = 0.3                             # chance they take a -4 rather than stop at their free transfers
CHIP_USE = 0.9                           # chance each chip is played in a half
SPREAD = 5.5                             # per-manager weekly offset, N(0, SPREAD): the skill gap the bots miss
SKILL = 1.0                              # how strongly a manager's skill (uniform 0-1) tilts picks toward recent form


# ---------------------------------------------------------------------------------------------------- real managers
def _cached_get(client: FplClient, path: str, max_age_h: float = 12.0):
    p = CACHE / "fpl" / (path.strip("/").replace("/", "_").replace("?", "_").replace("=", "_") + ".json")
    if p.exists() and time.time() - p.stat().st_mtime < max_age_h * 3600:
        return json.loads(p.read_text(encoding="utf-8"))
    client._throttle()
    r = client._client.get(path)
    r.raise_for_status()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(r.text, encoding="utf-8")
    return r.json()


def _standings_page(client: FplClient, league: int, page: int) -> list[int]:
    d = _cached_get(client, f"leagues-classic/{league}/standings/?page_standings={page}", 24 * 7)
    return [r["entry"] for r in d["standings"]["results"]]


def real_managers(entry: int | None, n_overall: int = 400, seed: int = 0) -> pd.DataFrame:
    """[manager, group, round, points] for the season in progress (points net of hits)."""
    rng = np.random.default_rng(seed)
    groups: dict[str, list[int]] = {"overall": [], "my_leagues": []}
    with FplClient(cache_dir=CACHE / "fpl") as c:
        total = _cached_get(c, "bootstrap-static/", 24)["total_players"]
        pages = max(1, math.ceil(total / 50))
        for pg in rng.choice(np.arange(1, pages + 1), size=max(1, n_overall // PER_PAGE), replace=False):
            page = _standings_page(c, OVERALL_LEAGUE, int(pg))  # 50 neighbours in rank: keep a few, spread wide
            groups["overall"] += [int(e) for e in rng.choice(page, size=min(PER_PAGE, len(page)), replace=False)]
        if entry:
            me = _cached_get(c, f"entry/{entry}/", 24)
            for lg in me["leagues"]["classic"]:
                if lg["league_type"] == "x" and (lg.get("rank_count") or 0) > 1:
                    groups["my_leagues"] += [e for e in _standings_page(c, lg["id"], 1) if e != entry]
        rows = []
        done = 0
        for g, ids in groups.items():
            for m in dict.fromkeys(ids):
                h = _cached_get(c, f"entry/{m}/history/")
                for ev in h.get("current", []):
                    rows.append((m, g, int(ev["event"]), float(ev["points"]) - float(ev.get("event_transfers_cost") or 0)))
                done += 1
                if done % 100 == 0:
                    print(f"  real managers: {done} fetched", flush=True)
    return pd.DataFrame(rows, columns=["manager", "group", "round", "points"])


# ----------------------------------------------------------------------------------------------- synthetic managers
def _season_arrays(season: str) -> dict:
    """Dense player x round arrays from the season's per-fixture rows (doubles summed, blanks zero)."""
    df = fpl_history.load_season(season)
    g = df.groupby(["element", "round"]).agg(pts=("total_points", "sum"), mins=("minutes", "sum"),
                                             value=("value", "first"), selected=("selected", "first"),
                                             tin=("transfers_in", "first"), pos=("pos", "first"),
                                             team=("team", "first")).reset_index()
    ids = np.array(sorted(g["element"].unique()))
    rounds = sorted(int(r) for r in g["round"].unique())
    ix = {e: i for i, e in enumerate(ids)}
    P, R = len(ids), len(rounds)
    mats = {k: np.full((P, R), np.nan) for k in ("pts", "mins", "value", "selected", "tin")}
    ri = {r: j for j, r in enumerate(rounds)}
    for row in g.itertuples(index=False):
        i, j = ix[row.element], ri[int(row.round)]
        for k, m in mats.items():
            m[i, j] = getattr(row, k)
    for k in ("pts", "mins", "tin"):
        mats[k] = np.nan_to_num(mats[k])
    for k in ("value", "selected"):  # carry prices and ownership through blanks
        m = pd.DataFrame(mats[k]).ffill(axis=1).bfill(axis=1).to_numpy()
        mats[k] = np.nan_to_num(m, nan=40.0 if k == "value" else 0.0)
    managers = np.maximum(1.0, mats["selected"].sum(axis=0) / 15.0)
    meta = g.drop_duplicates("element").set_index("element")
    return {"ids": ids, "rounds": rounds, "own": mats["selected"] / managers, "tin": mats["tin"],
            "pts": mats["pts"], "mins": mats["mins"], "value": mats["value"],
            "pos": meta.loc[ids, "pos"].to_numpy(), "team": meta.loc[ids, "team"].astype(str).to_numpy()}


def _draw(rng, w, mask):  # one index, weighted by w among mask
    w = np.where(mask, w, 0.0)
    s = w.sum()
    return int(rng.choice(len(w), p=w / s)) if s > 0 else int(rng.choice(np.flatnonzero(mask)))


def _odds(own):
    """Draw weights whose inclusion rates track ownership: drawing by ownership itself under-picks the most owned."""
    o = np.clip(own, 0.0, 0.95)
    return o / (1 - o) + 0.002


def _sample_squad(rng, A: dict, j: int, budget: float) -> list[int]:
    """15 players drawn by ownership odds (2 GK, 5 DEF, 5 MID, 3 FWD, max 3 per club); if over budget, the
    least-owned players are swapped for the most-owned cheaper one in their position (fillers fund premiums)."""
    w = _odds(A["own"][:, j])
    idx = np.arange(len(w))
    squad: list[int] = []
    for pos, n in QUOTA.items():
        for _ in range(n):
            clubs = pd.Series(A["team"][squad]).value_counts() if squad else pd.Series(dtype=int)
            full = set(clubs[clubs >= 3].index)
            mask = (A["pos"] == pos) & ~np.isin(idx, squad) & ~np.isin(A["team"], list(full))
            squad.append(_draw(rng, w, mask))
    price = A["value"][:, j]
    for k in sorted(squad, key=lambda i: w[i]):           # least owned first
        if price[squad].sum() <= budget:
            break
        clubs = pd.Series(A["team"][[s for s in squad if s != k]]).value_counts()
        full = set(clubs[clubs >= 3].index)
        alt = np.flatnonzero((A["pos"] == A["pos"][k]) & ~np.isin(idx, squad) & (price < price[k])
                             & ~np.isin(A["team"], list(full)))
        if len(alt):
            squad[squad.index(k)] = int(alt[np.argmax(w[alt])] if price[squad].sum() - price[k] + price[alt[np.argmax(w[alt])]] <= budget
                                         else alt[np.argmin(price[alt])])
    while price[squad].sum() > budget:                       # still over: dearest out for the cheapest
        k = max(squad, key=lambda i: price[i])
        cheap = np.flatnonzero((A["pos"] == A["pos"][k]) & ~np.isin(idx, squad))
        squad[squad.index(k)] = int(cheap[np.argmin(price[cheap])])
    return squad


def _form(A: dict, idx, j: int):
    """Points per round over the last 4 rounds before round j (0 before GW2)."""
    lo = max(0, j - 4)
    return A["pts"][idx, lo:j].mean(axis=-1) if j > 0 else np.zeros(np.shape(idx) if np.ndim(idx) else ())


def _lineup(rng, A: dict, squad: list[int], j: int, skill: float = 0.0) -> list[dict]:
    """XI by recent points and ownership (legal formation), bench in that order, captain weighted to ownership."""
    form = _form(A, squad, j)
    played = A["mins"][squad, j - 1] > 0 if j > 0 else np.ones(len(squad), bool)
    score = form + 6.0 * A["own"][squad, j] + 2.0 * played
    order = list(np.argsort(-score))
    pos = [A["pos"][squad[k]] for k in range(len(squad))]
    gks = [k for k in order if pos[k] == "GK"]
    xi = {gks[0]}
    for p, need in (("DEF", 3), ("MID", 2), ("FWD", 1)):
        xi |= set([k for k in order if pos[k] == p][:need])
    for k in order:
        if len(xi) == 11:
            break
        if pos[k] != "GK" and k not in xi:
            xi.add(k)
    xi_l = [k for k in order if k in xi]
    cw = np.array([A["own"][squad[k], j] ** 3 * (1 + max(form[k], 0)) ** (1 + 3 * SKILL * skill) for k in xi_l]) + 1e-9
    cap = xi_l[int(rng.choice(len(xi_l), p=cw / cw.sum()))]
    vice = next(k for k in xi_l if k != cap)
    bench = [gks[1]] + [k for k in order if k not in xi and pos[k] != "GK"]
    out = []
    for k in range(len(squad)):
        out.append({"fpl_id": squad[k], "position": pos[k], "is_start": k in xi, "is_captain": k == cap,
                    "is_vice": k == vice, "bench_order": bench.index(k) if k in bench else 0})
    return out


def synthetic_managers(season: str, n: int = N_SYNTH, seed: int = 0) -> pd.DataFrame:
    """[manager, group, round, points] for n synthetic managers (cached per season, n and seed)."""
    path = CACHE / f"synth_{season}_{n}_{seed}_s{SPREAD}.pkl"
    if path.exists():
        return pd.read_pickle(path)
    A = _season_arrays(season)
    rng = np.random.default_rng(seed)
    rounds, R = A["rounds"], len(A["rounds"])
    halves = [[j for j, r in enumerate(rounds) if r <= 19], [j for j, r in enumerate(rounds) if r > 19]]
    rows = []
    for m in range(n):
        skill = float(rng.random())
        offset = float(rng.normal(0.0, SPREAD))  # real managers differ by more than the bots' habits produce
        squad = _sample_squad(rng, A, 0, 1000.0)
        bank = 1000.0 - A["value"][squad, 0].sum()
        ft = 1
        chip_at: dict[int, str] = {}
        for h in halves:
            for chip in ("Triple Captain", "Bench Boost", "Wildcard", "Free Hit"):
                free = [j for j in h if j not in chip_at and j > 0]
                if free and rng.random() < CHIP_USE:
                    chip_at[int(rng.choice(free))] = chip
        for j in range(R):
            chip, hits, scored = chip_at.get(j), 0, squad
            if j > 0 and chip == "Wildcard":
                worth = bank + A["value"][squad, j].sum()
                squad = _sample_squad(rng, A, j, worth)
                bank = worth - A["value"][squad, j].sum()
                scored = squad
            elif j > 0 and chip == "Free Hit":
                scored = _sample_squad(rng, A, j, bank + A["value"][squad, j].sum())
            elif j > 0:
                k = int(rng.choice(4, p=TRANSFERS_P))
                if k > ft and rng.random() > HIT_OK:
                    k = ft
                hits = max(0, k - ft)
                for _ in range(k):
                    out_w = (1.0 / (A["own"][squad, j] + 0.005) * np.where(A["mins"][squad, j - 1] > 0, 1.0, 4.0)
                             * np.exp(-SKILL * skill * _form(A, squad, j) / 2))
                    o = squad[int(rng.choice(len(squad), p=out_w / out_w.sum()))]
                    money = bank + A["value"][o, j]
                    clubs = pd.Series(A["team"][[s for s in squad if s != o]]).value_counts()
                    full = set(clubs[clubs >= 3].index)
                    mask = ((A["pos"] == A["pos"][o]) & ~np.isin(np.arange(len(A["ids"])), squad)
                            & (A["value"][:, j] <= money) & ~np.isin(A["team"], list(full)))
                    if not mask.any():
                        continue
                    i = _draw(rng, (A["tin"][:, j] + 1.0) * np.exp(SKILL * skill * _form(A, np.arange(len(A["ids"])), j) / 2), mask)
                    squad = [i if s == o else s for s in squad]
                    bank = money - A["value"][i, j]
                ft = min(5, max(ft - k, 0) + 1)
            lineup = _lineup(rng, A, scored, j, skill)
            pts = {i: float(A["pts"][i, j]) for i in scored}
            mins = {i: float(A["mins"][i, j]) for i in scored}
            gw = optimizer_backtest._autosub_score(lineup, pts, mins, chip if chip in ("Triple Captain", "Bench Boost") else None)
            rows.append((m, "synthetic", rounds[j], gw - 4 * hits + offset))
        if (m + 1) % 200 == 0:
            print(f"  {season}: {m + 1} synthetic managers", flush=True)
    out = pd.DataFrame(rows, columns=["manager", "group", "round", "points"])
    CACHE.mkdir(parents=True, exist_ok=True)
    out.to_pickle(path)
    return out


# ------------------------------------------------------------------------------------------------------- strategies
def strategy_points(season: str, style: str, horizon: int = HORIZON) -> dict[int, float]:
    """{round: points} following the optimizer with chips at `style` (a risk preset), cached per season."""
    path = CACHE / f"strat_{season}_{style.replace(':', '-')}_h{horizon}.json"
    if path.exists():
        return {int(k): v for k, v in json.loads(path.read_text()).items()}
    from . import optimize
    profile: str | dict = style
    own_w = risk.OWN_W
    if style.startswith("cap:"):  # PS-3 test: Balanced with a Lab captain rule ("cap:ceiling", "cap:differential")
        profile = "balanced"
        optimize.RULES["captain"] = style.split(":")[1]
    if style.startswith("rival"):  # PS-2 test: value = xP - w x rival ownership x xP ("rival:0.3" sets w; default 0.15)
        profile = {"template": 1}
        risk.OWN_W = float(style.split(":")[1]) if ":" in style else own_w
    optimize.HIT_COST = risk.hit_cost(risk.dials_of(profile))
    try:
        res = optimizer_backtest.simulate(season, horizon=horizon, chips=True, profile=profile)
    finally:
        optimize.HIT_COST = 4
        risk.OWN_W = own_w
        optimize.RULES.pop("captain", None)
        optimize.RULES.pop("capv", None)
    pts = {int(g): float(p) for g, p in res["by_gw"]}
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(pts))
    return pts


# ------------------------------------------------------------------------------------------------------- evaluation
def _league_metrics(you: np.ndarray, rivals: np.ndarray, weekly_you: np.ndarray, weekly_r: np.ndarray,
                    leagues: np.ndarray) -> dict:
    """you: totals per strategy [S]; rivals: totals [M]; leagues: rival indices [L, k]."""
    r = rivals[leagues]                                  # [L, k]
    beat = ((you[:, None, None] > r[None]) + 0.5 * (you[:, None, None] == r[None])).mean(axis=2)  # [S, L]
    pos = 1 + (r[None] > you[:, None, None]).sum(axis=2)                                         # [S, L]
    h2h = ((weekly_you[:, None, :] > weekly_r[None]) + 0.5 * (weekly_you[:, None, :] == weekly_r[None])).mean(axis=(1, 2))
    return {"beat": beat.mean(axis=1), "win": (pos == 1).mean(axis=1), "pos": pos.mean(axis=1), "h2h": h2h}


def evaluate(strats: dict[str, dict[int, float]], pool: pd.DataFrame, seed: int = 0, matched: bool = False) -> pd.DataFrame:
    """Metrics per strategy against leagues drawn from `pool`, plus paired differences vs the first strategy
    with 90% bootstrap intervals over the rival pool. matched: every rival's weekly score is shifted by the same
    amount so the average rival finishes level with the first strategy (a close league, where style can matter;
    against weaker rivals every style simply wins)."""
    rounds = sorted(set(pool["round"]) & set.intersection(*(set(s) for s in strats.values())))
    wide = pool[pool["round"].isin(rounds)].pivot_table(index="manager", columns="round", values="points").dropna()
    names = list(strats)
    weekly_you = np.array([[strats[s][r] for r in rounds] for s in names])
    you = weekly_you.sum(axis=1)
    W = wide.to_numpy()
    if matched:
        W = W + (you[0] - W.sum(axis=1).mean()) / W.shape[1]
    M = len(W)
    rng = np.random.default_rng(seed)
    k = min(LEAGUE_SIZE - 1, M - 1)

    def run(idx: np.ndarray) -> dict:
        tot = W[idx].sum(axis=1)
        leagues = np.array([rng.choice(len(idx), size=k, replace=False) for _ in range(N_LEAGUES // 4)])
        return _league_metrics(you, tot, weekly_you, W[idx], leagues)

    base = _league_metrics(you, W.sum(axis=1), weekly_you, W,
                           np.array([rng.choice(M, size=k, replace=False) for _ in range(N_LEAGUES)]))
    boots = [run(rng.integers(0, M, size=M)) for _ in range(N_BOOT)]
    rows = []
    for i, s in enumerate(names):
        row = {"strategy": s, "points": round(float(you[i])), "beat": base["beat"][i], "win": base["win"][i],
               "pos": base["pos"][i], "h2h": base["h2h"][i], "rivals": M, "rounds": f"{rounds[0]}-{rounds[-1]}"}
        if i > 0:
            for key in ("beat", "win"):
                d = np.array([b[key][i] - b[key][0] for b in boots])
                row[f"d_{key}"] = base[key][i] - base[key][0]
                row[f"d_{key}_lo"], row[f"d_{key}_hi"] = np.percentile(d, [5, 95])
        rows.append(row)
    return pd.DataFrame(rows)


def calibrate(entry: int | None) -> pd.DataFrame:
    """Synthetic vs real managers in the season in progress: mean and spread of gameweek points and totals."""
    real = real_managers(entry)
    syn = synthetic_managers(CURRENT)
    rounds = sorted(set(real["round"]) & set(syn["round"]))
    out = []
    for name, d in [("synthetic", syn)] + [(g, real[real["group"] == g]) for g in ("overall", "my_leagues")]:
        d = d[d["round"].isin(rounds)]
        tot = d.groupby("manager")["points"].sum()
        out.append({"group": name, "managers": d["manager"].nunique(), "gw_mean": d["points"].mean(),
                    "gw_sd": d.groupby("round")["points"].std().mean(), "total_mean": tot.mean(), "total_sd": tot.std()})
    return pd.DataFrame(out)


def _fmt(df: pd.DataFrame) -> str:
    cols = ["strategy", "points", "beat", "d_beat", "win", "d_win", "pos", "h2h", "rivals", "rounds"]
    lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in df.to_dict("records"):
        def cell(c, r=r):
            v = r.get(c)
            if c in ("d_beat", "d_win"):
                return "—" if v is None or (isinstance(v, float) and math.isnan(v)) else \
                    f"{v * 100:+.1f} pp [{r[c + '_lo'] * 100:+.1f}, {r[c + '_hi'] * 100:+.1f}]"
            if c in ("beat", "win", "h2h"):
                return f"{v * 100:.1f}%"
            if c == "pos":
                return f"{v:.2f}"
            return str(v)
        lines.append("| " + " | ".join(cell(c) for c in cols) + " |")
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description="Rival-beating rate of optimizer strategies (PS-6).")
    ap.add_argument("--seasons", nargs="+", default=["2023-24", "2024-25", "2025-26", CURRENT])
    ap.add_argument("--strategies", nargs="+", default=["balanced", "safe", "bold"])
    ap.add_argument("--entry", type=int, default=None, help="add this FPL team's private-league rivals (season in progress)")
    ap.add_argument("--calibrate", action="store_true", help="only compare synthetic with real managers")
    args = ap.parse_args()
    REPORTS.mkdir(exist_ok=True)
    out = [f"# Rival-beating rate (PS-6), {date.today()}\n",
           (f"Leagues of {LEAGUE_SIZE} (you + {LEAGUE_SIZE - 1} rivals), {N_LEAGUES} per pool; differences vs "
            f"{args.strategies[0]} with 90% intervals over the rival pool (not the replay's own noise). "
            f"Strategies follow the optimizer with chips, {HORIZON}-GW plans.\n")]
    cal = calibrate(args.entry)
    out += ["## Calibration (season in progress)\n", "```\n" + cal.round(1).to_string(index=False) + "\n```", ""]
    print(cal.round(1).to_string(index=False))
    if args.calibrate:
        (REPORTS / f"league_sim_calibration_{date.today()}.md").write_text("\n".join(out), encoding="utf-8")
        return
    real = real_managers(args.entry)
    for s in args.seasons:
        strats = {st: strategy_points(s, st) for st in args.strategies}
        pools = [("synthetic", synthetic_managers(s))]
        if s == CURRENT:
            pools += [(g, real[real["group"] == g]) for g in ("overall", "my_leagues")
                      if (real["group"] == g).any()]
        for name, pool in pools:
            if pool["manager"].nunique() < 3:
                continue
            for matched in (False, True):
                res = evaluate(strats, pool, matched=matched)
                tag = f"{name}{' · matched to ' + args.strategies[0] if matched else ''}"
                out += [f"## {s} · rivals: {tag}\n", _fmt(res), ""]
                print(f"\n{s} · {tag}\n{res.round(3).to_string(index=False)}", flush=True)
    path = REPORTS / f"league_sim_{date.today()}.md"
    path.write_text("\n".join(out), encoding="utf-8")
    print(f"\nreport: {path}")


if __name__ == "__main__":
    main()
