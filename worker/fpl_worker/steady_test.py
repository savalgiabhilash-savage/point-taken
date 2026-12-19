"""Test of the steady Free Hit rule (optimize.FH_KEEP_MARGIN) on actual points.

The season replay plans once per gameweek, so it can't see a rule about what happens BETWEEN updates. Here every
past gameweek is a Free Hit week (a £100.0m one-week team) re-picked at each of RUNS updates before the deadline.
The last update sees the real pre-deadline projections; earlier ones are the same projections disturbed by a
random walk (STEP per update, plus one JUMP when the betting odds arrive), as seen in the GW16 run logs.
  always  = the best team at every update (the old behaviour): its final team is the pre-deadline optimum
  keep X  = keep the team until another is at least X expected points better
Both final teams are scored on what the players actually did (auto-subs, captain doubled).

    python -m fpl_worker.steady_test --seasons 2023-24 2024-25 2025-26 2026-27
"""

from __future__ import annotations

import argparse
import time

import numpy as np

from . import backtest, optimize
from .optimizer_backtest import _autosub_score, _with_roles, projection_cube

RUNS, STEP, JUMP = 12, 0.006, 0.05
MARGINS = (0.0, 0.2, 0.3, 0.5, 1.0)


def walk(n: int, rng) -> np.ndarray:
    """[RUNS, n] multipliers ending at exactly 1.0 (the real pre-deadline projections)."""
    d = rng.normal(0, STEP, (RUNS, n))
    d[rng.integers(2, RUNS - 1)] += rng.normal(0, JUMP, n)
    d[0] = 0
    w = np.cumsum(d, axis=0)
    return np.exp(w - w[-1])


def season(name: str, seed: int) -> list[dict]:
    df, cube, out = backtest.load_season(name), projection_cube(name), []
    rows = df.groupby(["element", "round"]).agg(pts=("total_points", "sum"), mins=("minutes", "sum"), value=("value", "first"),
                                                pos=("pos", "first"), team=("team", "first"), name=("name", "first")).reset_index()
    for g in sorted(int(r) for r in df["round"].unique()):
        now = rows[rows["round"] == g].set_index("element")
        c = cube[(cube["asof"] == g) & (cube["round"] == g)].groupby("element")["pred"].sum()
        ids = [int(e) for e in now.index if c.get(e, 0.0) > 1.5]
        if g == 1 or len(ids) < 60:
            continue
        base = np.array([c[e] for e in ids])
        pool = [{"fpl_id": e, "web_name": now.at[e, "name"], "position": now.at[e, "pos"], "team_id": now.at[e, "team"],
                 "team_short": str(now.at[e, "team"])[:3], "cost": int(now.at[e, "value"]), "xp5": 0.0, "xpn": 0.0,
                 "is_current": False} for e in ids]
        w = walk(len(ids), np.random.default_rng([seed, g]))
        held: dict = {m: None for m in MARGINS}
        changes = {m: 0 for m in MARGINS}
        for t in range(RUNS):
            xp = dict(zip(ids, base * w[t]))
            best = optimize._fh_squad(pool, 1000, {e: {g: v} for e, v in xp.items()}, g)[1]
            for m in MARGINS:
                old = held[m]
                if old is None or optimize.fielded(best, xp) - optimize.fielded(old, xp) >= max(m, 1e-6):
                    if old is not None and optimize.xi_ids(old) != optimize.xi_ids(best):
                        changes[m] += 1
                    held[m] = best
        pts, mins = now["pts"].to_dict(), now["mins"].to_dict()
        xp = dict(zip(ids, base))
        out.append({"gw": g, **{f"pts{m}": _autosub_score(_with_roles(held[m], xp), pts, mins) for m in MARGINS},
                    **{f"xp{m}": optimize.fielded(held[m], xp) for m in MARGINS}, **{f"ch{m}": changes[m] for m in MARGINS}})
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description="Steady Free Hit rule, scored on actual points.")
    ap.add_argument("--seasons", nargs="+", default=["2023-24", "2024-25", "2025-26", "2026-27"])
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    t, rows = time.time(), []
    for s in a.seasons:
        r = season(s, a.seed)
        rows += r
        print(f"  {s}: {len(r)} GWs " + " ".join(f"keep{m}: {np.mean([x[f'pts{m}'] - x['pts0.0'] for x in r]):+.2f}" for m in MARGINS[1:]), flush=True)
    rng = np.random.default_rng(0)
    print(f"{len(rows)} Free Hit weeks, {RUNS} updates each [{time.time() - t:.0f}s]")
    for m in MARGINS:
        d = np.array([x[f"pts{m}"] - x["pts0.0"] for x in rows])
        b = rng.choice(d, (4000, len(d))).mean(axis=1)
        print(f"keep {m}: {np.mean([x[f'pts{m}'] for x in rows]):.2f} actual pts a week, vs always {d.mean():+.2f} "
              f"(90% {np.quantile(b, .05):+.2f} to {np.quantile(b, .95):+.2f}); expected {np.mean([x[f'xp{m}'] - x['xp0.0'] for x in rows]):+.3f}; "
              f"XI changes per week {np.mean([x[f'ch{m}'] for x in rows]):.2f}")


if __name__ == "__main__":
    main()
