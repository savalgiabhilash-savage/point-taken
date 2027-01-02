"""Club Elo ratings computed from results (2027-01-02, data-source council).

ClubElo's own API (api.clubelo.com) didn't answer from here, so we build the same kind of rating ourselves from every
Premier League and Championship result on football-data.co.uk (a source the replay already uses). Elo is simple and
fully point-in-time: each team has a rating; after a match the winner takes points from the loser in proportion to how
surprising the result was. Championship results matter because promoted clubs arrive with a rating earned there.

    expected home score  E = 1 / (1 + 10^((R_away - R_home - HOME) / 400))
    result S = 1 win, 0.5 draw, 0 loss;  change = K * G * (S - E), G = goal-margin multiplier (1, 1.5, then (11+d)/8)
    new season: every rating moves 20% back towards its league's average (squads change over the summer)

Ratings used for a gameweek are the ones from results BEFORE its deadline (first kick-off minus 2 hours)."""

from __future__ import annotations

import math
import time
from datetime import datetime, timedelta, timezone
from io import StringIO
from pathlib import Path

import httpx
import pandas as pd

from fpl_worker.team_model import FD_BASE, fpl_name

CACHE = Path(".cache") / "fd"
FIRST = 2015  # warm-up: ratings start in 2015-16, so 2022-23 (the first replay season) has 7 seasons behind it
K, HOME, REGRESS = 20.0, 60.0, 0.2
START = {"E0": 1550.0, "E1": 1350.0}
FD_EXTRA = {"Nott'm Forest": "Nott'm Forest", "Nottingham": "Nott'm Forest", "Sheffield Weds": None}


def _code(y: int) -> str:
    return f"{y % 100:02d}{(y + 1) % 100:02d}"


def _csv(y: int, div: str) -> pd.DataFrame:
    """One season's results for a division; finished seasons are cached for good, the current one for 12 hours."""
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / f"{_code(y)}_{div}.csv"
    current = y >= datetime.now(timezone.utc).year - (1 if datetime.now(timezone.utc).month < 7 else 0)
    fresh = p.exists() and (not current or time.time() - p.stat().st_mtime < 12 * 3600)
    if not fresh:
        try:
            r = httpx.get(f"{FD_BASE}/mmz4281/{_code(y)}/{div}.csv", headers={"User-Agent": "Mozilla/5.0"},
                          follow_redirects=True, timeout=60)
            r.raise_for_status()
            p.write_bytes(r.content)
        except Exception as exc:  # noqa: BLE001 — a stale copy beats none
            if not p.exists():
                print(f"  elo: {div} {_code(y)} unavailable ({exc.__class__.__name__})")
                return pd.DataFrame()
    df = pd.read_csv(p, encoding="latin-1", on_bad_lines="skip")
    df = df.dropna(subset=["HomeTeam", "AwayTeam", "FTHG", "FTAG"]).copy()
    df["when"] = pd.to_datetime(df["Date"], dayfirst=True, format="mixed", errors="coerce")
    if "Time" in df:
        t = pd.to_timedelta(df["Time"].fillna("15:00") + ":00", errors="coerce").fillna(pd.Timedelta(hours=15))
        df["when"] = df["when"] + t
    df["when"] = df["when"].dt.tz_localize("Europe/London", ambiguous="NaT", nonexistent="shift_forward").dt.tz_convert("UTC")
    df["div"], df["year"] = div, y
    return df[["when", "div", "year", "HomeTeam", "AwayTeam", "FTHG", "FTAG"]].dropna(subset=["when"])


def matches(until_year: int) -> pd.DataFrame:
    parts = [_csv(y, d) for y in range(FIRST, until_year + 1) for d in ("E0", "E1")]
    return pd.concat([p for p in parts if len(p)], ignore_index=True).sort_values("when", kind="stable")


def history(until_year: int) -> pd.DataFrame:
    """Every team's rating after each of its matches: columns team (football-data name), when, elo."""
    rating: dict[str, float] = {}
    league: dict[str, str] = {}
    season = None
    rows = []
    for m in matches(until_year).itertuples(index=False):
        if m.year != season:  # summer: regress to each league's mean
            season = m.year
            for div in ("E0", "E1"):
                ts = [t for t, d in league.items() if d == div]
                if ts:
                    mean = sum(rating[t] for t in ts) / len(ts)
                    for t in ts:
                        rating[t] += REGRESS * (mean - rating[t])
        h, a = m.HomeTeam, m.AwayTeam
        for t in (h, a):
            rating.setdefault(t, START[m.div])
            league[t] = m.div
        e = 1.0 / (1.0 + 10 ** ((rating[a] - rating[h] - HOME) / 400.0))
        d = int(m.FTHG) - int(m.FTAG)
        s = 1.0 if d > 0 else 0.5 if d == 0 else 0.0
        g = 1.0 if abs(d) <= 1 else 1.5 if abs(d) == 2 else (11 + abs(d)) / 8.0
        delta = K * g * (s - e)
        rating[h] += delta
        rating[a] -= delta
        rows += [(h, m.when, rating[h]), (a, m.when, rating[a])]
    return pd.DataFrame(rows, columns=["team", "when", "elo"])


def ratings_at(hist: pd.DataFrame, team_names: dict[int, str], when: datetime) -> dict[int, float]:
    """{FPL team id: rating from results before `when`}."""
    past = hist[hist["when"] < when]
    last = past.groupby("team")["elo"].last()
    names = list(team_names.values())
    by_fpl = {}
    for fd, r in last.items():
        n = fpl_name(FD_EXTRA.get(fd, fd) or "", names)
        if n:
            by_fpl[n] = r
    return {tid: by_fpl[n] for tid, n in team_names.items() if n in by_fpl}


def features(season: str, tf: pd.DataFrame, team_names: dict[int, str]) -> pd.DataFrame:
    """Per team per round: own and opponent rating before the round's deadline, and the Elo win chance."""
    y = int(season[:4])
    hist = history(y)
    out = []
    for rnd, g in tf.dropna(subset=["kickoff"]).groupby("round"):
        deadline = g["kickoff"].min() - timedelta(hours=2)
        r = ratings_at(hist, team_names, deadline)
        first = g.sort_values("kickoff").groupby("team_id", as_index=False).first()
        for x in first.itertuples():
            me, opp = r.get(int(x.team_id)), r.get(int(x.opp))
            if me is None or opp is None:
                continue
            diff = me - opp + (HOME if x.was_home else -HOME)
            out.append((int(x.team_id), int(rnd), me, opp, diff, 1.0 / (1.0 + 10 ** (-diff / 400.0))))
    return pd.DataFrame(out, columns=["team_id", "round", "elo", "opp_elo", "elo_diff", "elo_win_p"])


def travel_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle distance between two grounds."""
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))
