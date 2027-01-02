"""Past-season copies of the live-only inputs, so the season replay and the ML table see what the live model sees.

Live, the model reads FPL's injury flag, chance of playing and set-piece orders from bootstrap-static before each
deadline, and manager changes from `team_context`. The vaastav dataset behind the replay has none of these, so until
2027-01-02 the replay treated every player as fit, nobody as a penalty taker and no club as having changed manager.

Sources:
  * Flags and set-piece orders: olbauday/FPL-Core-Insights `playerstats.csv`, one FPL bootstrap snapshot per player
    per gameweek, from 2024/25. The row for gameweek g is taken AFTER g's matches (its event_points equal g's points),
    so gameweek g uses row g-1: the state before g's deadline. Checked on 2024/25 and 2026/27: players flagged 0% then
    started 0.2% and 0.0% of the time. In 2025/26 GW2-11 the chance field is stale for players whose status is "a"
    (38% of them started), so the chance only counts when the status isn't "a" (as FPL means it).
  * Manager changes: data/manager_changes.csv (appointment dates from Wikipedia's season pages, 2022/23 on;
    caretakers included and marked).
"""

from __future__ import annotations

from pathlib import Path

import httpx
import pandas as pd

CACHE = Path(".cache") / "olbauday"
OLB = "https://raw.githubusercontent.com/olbauday/FPL-Core-Insights/main/data/{s}/playerstats.csv"
FLAGS_FROM = "2024-25"
MANAGERS = Path(__file__).resolve().parents[1] / "data" / "manager_changes.csv"
# Live use (ml_shadow log): the upcoming round's flags straight from bootstrap-static ({season: DataFrame in flags()'
# shape}), and manager changes from team_context that the CSV doesn't have yet ({season: [(team, date, caretaker)]}).
LIVE_FLAGS: dict[str, pd.DataFrame] = {}
LIVE_CHANGES: dict[str, list[tuple]] = {}


def live_flag_rows(elements: list[dict], rnd: int) -> pd.DataFrame:
    """flags()-shaped rows for round `rnd` from bootstrap-static elements (the state at the deadline)."""
    rows = []
    for e in elements:
        st = e.get("status") or "a"
        ch = e.get("chance_of_playing_next_round")
        rows.append({"element": e["id"], "round": rnd, "status": st, "chance": None if st == "a" or ch is None else float(ch),
                     "pen": e.get("penalties_order") == 1, "corner": e.get("corners_and_indirect_freekicks_order") == 1,
                     "fk": e.get("direct_freekicks_order") == 1})
    return pd.DataFrame(rows)


def _long(season: str) -> str:
    a = int(season[:4])
    return f"{a}-{a + 1}"


def _csv(season: str, refresh: bool = False) -> Path | None:
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / f"ps_{_long(season)}.csv"
    if refresh or not p.exists():
        for url in (OLB.format(s=_long(season)), OLB.format(s=_long(season)).replace("playerstats.csv", "playerstats/playerstats.csv")):
            r = httpx.get(url, timeout=60, follow_redirects=True)
            if r.status_code == 200:
                p.write_bytes(r.content)
                break
        else:
            return None
    return p


def flags(season: str, refresh: bool = False) -> pd.DataFrame | None:
    """Per (element, round): FPL status, chance of playing and set-piece duty as known before that round's deadline.
    None for seasons before FLAGS_FROM (no archive)."""
    if season < FLAGS_FROM:
        return None
    p = _csv(season, refresh)
    if p is None:
        return None
    cols = ["id", "status", "chance_of_playing_next_round", "penalties_order",
            "corners_and_indirect_freekicks_order", "direct_freekicks_order", "gw"]
    o = pd.read_csv(p, usecols=lambda c: c in cols).rename(columns={"id": "element", "gw": "round"})
    o["round"] = o["round"] + 1  # row g is after g's matches: it is what was known before g+1's deadline
    o["status"] = o["status"].fillna("a")
    ch = pd.to_numeric(o["chance_of_playing_next_round"], errors="coerce")
    o["chance"] = ch.where(o["status"] != "a")  # stale chance on available players (2025/26 GW2-11): ignore
    for c, k in (("penalties_order", "pen"), ("corners_and_indirect_freekicks_order", "corner"),
                 ("direct_freekicks_order", "fk")):
        o[k] = pd.to_numeric(o.get(c), errors="coerce") == 1
    o = o[["element", "round", "status", "chance", "pen", "corner", "fk"]]
    live = LIVE_FLAGS.get(season)
    if live is not None and len(live):
        o = pd.concat([o[~o["round"].isin(live["round"].unique())], live], ignore_index=True)
    return o.drop_duplicates(["element", "round"], keep="last")


def flag_lookup(season: str) -> dict[tuple[int, int], dict]:
    f = flags(season)
    if f is None:
        return {}
    return {(int(r.element), int(r.round)): {"status": r.status, "chance": None if pd.isna(r.chance) else int(r.chance),
                                             "pen": bool(r.pen), "corner": bool(r.corner), "fk": bool(r.fk)}
            for r in f.itertuples(index=False)}


def manager_changes(season: str) -> pd.DataFrame:
    m = pd.read_csv(MANAGERS)
    m = m[m["season"] == season].copy()
    m["appointed"] = pd.to_datetime(m["appointed"]).dt.date
    for team, d, care in LIVE_CHANGES.get(season, []):
        d = pd.to_datetime(d).date()
        near = m[(m["team"] == team) & (m["appointed"].map(lambda x: abs((x - d).days) <= 7))]
        if near.empty:
            m = pd.concat([m, pd.DataFrame([{"season": season, "team": team, "incoming": "?", "appointed": d,
                                             "caretaker": care}])], ignore_index=True)
    return m


def latest_change(season: str, team: str, before) -> dict | None:
    """The club's most recent appointment on or before `before` (a date), or None."""
    m = manager_changes(season)
    m = m[(m["team"] == team) & (m["appointed"] <= before)]
    if m.empty:
        return None
    r = m.sort_values("appointed").iloc[-1]
    return {"appointed": r["appointed"], "caretaker": bool(r["caretaker"]), "incoming": r["incoming"]}


def reset_age(season: str, team: str, team_dates: list, asof_round: int, round_of_date: dict, season_start,
              preseason: bool = False) -> int | None:
    """As model._manager_reset_ages: age in GWs (latest finished = asof-1) at or after which games were under the
    previous manager, for an appointment made during the season (pre-season ones too if `preseason`)."""
    deadline = min((d for d, r in round_of_date.items() if r == asof_round), default=None)
    if deadline is None:
        return None
    c = latest_change(season, team, deadline)
    if c is None or (not preseason and c["appointed"] < season_start):
        return None
    after = [round_of_date[d] for d in team_dates if d >= c["appointed"] and round_of_date.get(d) is not None]
    first_gw = min(after) if after else asof_round
    return (asof_round - 1) - first_gw + 1


def flagged_absence(fl: dict, element: int, rounds: range) -> bool:
    """Whether FPL flagged him injured, doubtful or suspended in any of these rounds (i.e. the absence wasn't a drop)."""
    return any(fl.get((element, r), {}).get("status") in ("i", "d", "s") for r in rounds)

