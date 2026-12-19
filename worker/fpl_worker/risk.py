"""Risk profiles: Safe / Balanced / Bold. The optimizer maximises a profile-adjusted value instead of plain
expected points; Balanced is plain expected points (unchanged).

For each player and gameweek, from his projection (x_pts), his simulated range (p10 floor, p90 ceiling,
outcomes.py), his ownership (share of managers, 0-1) and his chance of starting:

  Bold      v = xp + UPSIDE x (p90 - xp)  -  OWN_W x xp x ownership
              -> rewards a high ceiling and lightly owned players (a haul then gains rank on most rivals)
  Safe      v = xp - DOWNSIDE x (xp - p10)  +  OWN_W x xp x ownership,  x ROTATION if P(start) < 0.7
              -> rewards a high floor and template players (their points don't cost rank) and avoids
                 rotation risks
  Balanced  v = xp

Hits are charged at HIT_COST[profile] in the plan (Bold takes them more readily, Safe less). Captain and
chips follow the same values, so a Bold Triple Captain goes on the highest ceiling.

Dials (PS-1, migration 0034): a user's style is four dials, each -1 / 0 / +1, one per quiz answer (Q2-Q5), and the
profiles above are presets (Safe = all -1, Balanced = all 0, Bold = all +1, giving exactly the formulas above):
  captain   (Q2) the armband: + ceiling and differential captains, - floor and template captains
  hits      (Q3) hit charged in the plan: 5 - dial (Bold 4, Safe 6)
  rotation  (Q4) + ceiling (UPSIDE x dial), - floor (DOWNSIDE x |dial|) and the rotation cut scaled by |dial|
  template  (Q5) ownership tilt: - OWN_W x dial x xp x ownership (+ = differentials, - = template)
The captain's extra (the armband's second count) is the same value with the captain dial in place of the rotation
and template dials, so it only differs when the captain dial differs from them.
Each profile's cost in expected points is measured on every run (the Balanced plan valued the same way)
and over three past seasons in optimizer_backtest --risk.
"""

from __future__ import annotations

PROFILES = ("safe", "balanced", "bold")
UPSIDE = 0.25
DOWNSIDE = 0.25
OWN_W = 0.15
ROTATION = 0.9
# Balanced 4 -> 5 (2026-12-08): with chips planned alongside, replay (8 GWs, 3 seasons x 3 runs, avg) 7,102 pts / 22 hits
# at 5 vs 7,089 / 44 at 4 and 7,086 / 15 at 6. Safe and Bold moved with it, keeping their spacing.
HIT_COST = {"safe": 6.0, "balanced": 5.0, "bold": 4.0}

# Replay only (past seasons have no simulated ranges): floor and ceiling from expected points, fitted per
# position on the live model's ranges (GW12-14 2026, single-fixture weeks).
RANGE_FIT = {"GK": ((1.68, 2.19), (0.35, -0.68)), "DEF": ((1.96, 1.63), (0.07, -0.12)),
             "MID": ((2.18, 0.25), (0.25, -0.34)), "FWD": ((2.34, 0.06), (0.26, -0.37))}


def fitted_range(xp: float, pos: str) -> tuple[float, float]:
    (a, b), (c, d) = RANGE_FIT[pos]
    return max(0.0, c * xp + d), max(xp, a * xp + b)


DIALS = ("captain", "hits", "rotation", "template")
PRESETS = {p: dict.fromkeys(DIALS, s) for p, s in (("safe", -1), ("balanced", 0), ("bold", 1))}


def dials_of(style) -> dict:
    """A preset name or a dials dict (any missing / bad dial = 0) -> {dial: -1 | 0 | 1}."""
    if isinstance(style, str):
        return dict(PRESETS.get(style, PRESETS["balanced"]))
    d = style if isinstance(style, dict) else {}
    return {k: (d[k] if d.get(k) in (-1, 0, 1) and not isinstance(d.get(k), bool) else 0) for k in DIALS}


def label(dials: dict) -> str:
    """safe / balanced / bold when the dials match a preset, else custom."""
    return next((p for p, d in PRESETS.items() if d == dials), "custom")


def is_plain(dials: dict) -> bool:
    """Plain expected points (Balanced's values and hit cost)."""
    return dials == PRESETS["balanced"]


def hit_cost(dials: dict) -> float:
    return HIT_COST["balanced"] - dials["hits"]


def captain_dials(dials: dict) -> dict | None:
    """Dials for the armband's extra, or None when it's the same as every other player's value."""
    cd = {**dials, "rotation": dials["captain"], "template": dials["captain"]}
    return None if cd == dials else cd


def value(xp: float, p10: float | None, p90: float | None, own: float, p_start: float | None, profile,
          own_w: float | None = None) -> float:
    """Style-adjusted value of one player-gameweek (equals xp for Balanced or missing inputs). `profile` is a
    preset name or a dials dict; own_w replaces OWN_W (the mini-league tie-break uses a smaller one)."""
    d = dials_of(profile)
    r, t = d["rotation"], d["template"]
    v = xp
    if r > 0 and p90 is not None:
        v += UPSIDE * r * (p90 - xp)
    if r < 0 and p10 is not None:
        v -= DOWNSIDE * -r * (xp - p10)
    v -= (OWN_W if own_w is None else own_w) * t * xp * own
    if r < 0 and p_start is not None and p_start < 0.7:
        v *= 1 - (1 - ROTATION) * -r
    return max(0.0, v)
