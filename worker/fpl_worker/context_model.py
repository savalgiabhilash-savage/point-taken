"""Match-context factors (accuracy plan factors 6, 7), with a strength the backtest tunes.

Fixture congestion and rest (6, 7)
    If his club has another match (any competition) within SHORT_GAP_DAYS before or after a league game,
    managers rotate: his start chance is multiplied by (1 - CONGESTION). CONGESTION = 0 switches it off.

Motivation (table position)
    Late in the season a club with nothing left to play for (safe, no title / Champions League / Europe race in
    reach) may ease off. From the league table built from results, a club is "settled" when, with at most
    MOTIVATION_GAMES league games left, every line it could still cross (1st/2nd, 4th/5th, 7th/8th, 17th/18th)
    is more than MOTIVATION_REACH points per remaining game away. A settled club's expected goals are multiplied
    by (1 - MOTIVATION_DROP) and its opponent's by (1 + MOTIVATION_DROP). MOTIVATION_DROP = 0 switches it off.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from datetime import date, timedelta

CONGESTION = 0.08  # tuned 2023-24 on RMSE + P(start) Brier; stronger values only lowered the overall level
SHORT_GAP_DAYS = 3
MOTIVATION_DROP = 0.0   # off; under backtest 2026-12-25
MOTIVATION_GAMES = 10
MOTIVATION_REACH = 1.5  # points per game left that a club could still realistically close or lose
LINES = (1, 4, 7, 17)   # a line sits below these table positions


def rotation_factor(dates: list[date], match_day: date) -> tuple[float, int | None]:
    """(start-chance multiplier, days to the nearest other match) for a league game on match_day."""
    if not dates:
        return 1.0, None
    i, j = bisect_left(dates, match_day), bisect_right(dates, match_day)
    gaps = []
    if i > 0:
        gaps.append((match_day - dates[i - 1]).days)
    if j < len(dates):
        gaps.append((dates[j] - match_day).days)
    nearest = min(gaps) if gaps else None
    congested = nearest is not None and nearest <= SHORT_GAP_DAYS
    return (1.0 - CONGESTION if congested else 1.0), nearest


def season_window(first: str, last: str) -> tuple[date, date]:
    """Date span to fetch other-competition fixtures for, with a week's margin either side."""
    return date.fromisoformat(first[:10]) - timedelta(days=7), date.fromisoformat(last[:10]) + timedelta(days=7)


def settled_teams(matches: list[dict], teams: list[str], season_games: int = 38) -> set[str]:
    """Clubs with nothing left to play for (see Motivation above), from finished matches with scores (hg, ag)."""
    pts = {t: 0 for t in teams}
    played = {t: 0 for t in teams}
    for m in matches:
        hg, ag = m.get("hg"), m.get("ag")
        if hg is None or ag is None or hg != hg or ag != ag or m["home"] not in pts or m["away"] not in pts:
            continue
        hg, ag = int(hg), int(ag)
        played[m["home"]] += 1
        played[m["away"]] += 1
        pts[m["home"]] += 3 if hg > ag else 1 if hg == ag else 0
        pts[m["away"]] += 3 if ag > hg else 1 if hg == ag else 0
    active = [t for t in teams if played[t] > 0]
    order = sorted(active, key=lambda t: -pts[t])
    out = set()
    for i, t in enumerate(order):
        left = season_games - played[t]
        if left > MOTIVATION_GAMES or left <= 0:
            continue
        reach = MOTIVATION_REACH * left
        near = False
        for line in LINES:
            if line >= len(order):
                continue
            # the club just across the line from t (above it if t is below the line, else below)
            other = order[line - 1] if i >= line else order[line]
            if abs(pts[t] - pts[other]) <= reach:
                near = True
                break
        if not near:
            out.add(t)
    return out


def motivation(lam_h: float, lam_a: float, home_settled: bool, away_settled: bool) -> tuple[float, float]:
    """Expected goals (home, away) after the motivation factor."""
    d = MOTIVATION_DROP
    if not d:
        return lam_h, lam_a
    if home_settled:
        lam_h, lam_a = lam_h * (1 - d), lam_a * (1 + d)
    if away_settled:
        lam_h, lam_a = lam_h * (1 + d), lam_a * (1 - d)
    return lam_h, lam_a
