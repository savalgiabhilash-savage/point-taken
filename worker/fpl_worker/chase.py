"""Chase a rival: plan to pass one chosen manager (a mini-league rival) rather than to score the most points.

Why it differs from plain expected points. Over the rest of the season the gap you must close is
    diff = your points - their points = (players only you own) - (players only they own)
Players you both own cancel out, in expectation AND in variance. Your expected diff is the same whatever you do
about ownership, so for overall rank, and for an even race, expected points is the right target. But the chance
of passing them is
    P(pass) = P(diff > behind) = Phi((mu - behind) / sigma)        behind = their total - yours
and raising sigma helps when you trail (behind > mu) and hurts when you lead. dP/dmu = phi / sigma and
dP/dsigma = phi * (behind - mu) / sigma^2, so one point of sigma is worth z = (behind - mu) / sigma points of mu:
the plan maximises mu + z * sigma. We take mu = 0 (you and they score the same from here on average).

    sigma^2 = weeks_left x week_var                 week_var = the variance of this week's diff:
    week_var = sum of sd^2 over starters only one of you has (+ both captains' sd^2 when the captains differ)
    sd      = (p90 - p10) / 2.563                   the model's simulated range (a normal's 10-90 spread)

Owning a player they don't own adds his sd^2 to sigma^2; owning one of their players removes it. Linearised
(d sigma = d var / (2 sigma)), each player-GW's value becomes
    v = value + z / (2 sigma) x sd^2 x (+1 if they don't own him, -1 if they do)
so when you trail the plan leans to players they don't have and away from theirs; when you lead it covers
their players. z is capped at +-Z_CAP. The tilt grows as the season runs out (sigma shrinks with weeks left),
which is when chasing should get bolder.
"""

from __future__ import annotations

import math

Z_CAP = 2.0
MIN_Z = 0.05  # below this the tilt changes nothing worth a re-solve


def sd_of(p10: float, p90: float) -> float:
    return max(0.0, (p90 - p10) / 2.563)


def week_var(my_xi, my_cap, their_xi, their_cap, sd: dict) -> float:
    a, b = set(my_xi), set(their_xi)
    v = sum(sd.get(i, 0.0) ** 2 for i in a ^ b)
    if my_cap != their_cap:
        v += sd.get(my_cap, 0.0) ** 2 + sd.get(their_cap, 0.0) ** 2
    return v


def tilt(behind: float, weeks_left: int, wv: float) -> tuple[float, float]:
    """(z, sigma) for the season: sigma = sqrt(weeks_left x week_var), z = behind / sigma capped at +-Z_CAP."""
    sigma = math.sqrt(max(1e-9, weeks_left * wv))
    return max(-Z_CAP, min(Z_CAP, behind / sigma)), sigma


def values(base: dict, sd_by_gw: dict, rival15: set, z: float, sigma: float, gws: set) -> dict:
    """The plan's values (pid -> gw -> v) with the chase tilt added for the GWs in `gws`."""
    k = z / (2 * sigma)
    out = {pid: dict(by) for pid, by in base.items()}
    for pid, by in sd_by_gw.items():
        sign = -1.0 if pid in rival15 else 1.0
        row = out.setdefault(pid, {})
        for g, s in by.items():
            if g in gws:
                row[g] = max(0.0, row.get(g, 0.0) + k * sign * s * s)
    return out


def chance(behind: float, mu_loss: float, sigma: float) -> float:
    """P(you finish ahead): diff ~ Normal(-mu_loss, sigma) must beat `behind`."""
    return 0.5 * (1 + math.erf((-behind - mu_loss) / (sigma * math.sqrt(2))))
