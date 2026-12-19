"""The mini-leagues a user wants to win (goal "Win my mini-league" + profiles.style_dials.leagues) and who owns whom there.

rival_view() gives, over the chosen private leagues (up to MAX_LEAGUE managers, as on the web's Rivals page):
  own   {player: 0-1} share of rivals holding him, averaged over the leagues with equal weight, so a 40-manager league
        doesn't drown a 4-manager one. Squads are from the last deadline; a Free Hit team has gone, so the week before's.
  tilt  -1 = ahead (cover the players rivals own), +1 = behind (prefer players they don't). Each league votes: -1 where
        you're first, else +1; a tie counts as behind.

The optimizer uses own in place of overall ownership, and the tilt as its template dial when the user's own dial is
neutral. Both only separate near-equal plans: see optimize.LEAGUE_MARGIN and STYLE_MARGIN.
Rivals' squads can't change until the next deadline, so they are read once a gameweek and kept in the saved plan.
"""

from __future__ import annotations

from .fpl_client import FplClient

LIVE = False  # off until the season replays show the tie-break doesn't lose points (web: LEAGUE_GOAL in lib/play-style.ts)
MAX_LEAGUE = 50
MIN_OWN = 0.005


def combine(leagues: list[dict]) -> tuple[dict[int, float], int]:
    """[{squads: [[player ids]], rank}] -> (ownership averaged over leagues, tilt)."""
    own: dict[int, float] = {}
    for lg in leagues:
        for squad in lg["squads"]:
            for e in squad:
                own[e] = own.get(e, 0.0) + 1 / len(lg["squads"]) / len(leagues)
    votes = sum(-1 if lg["rank"] == 1 else 1 for lg in leagues)
    return {e: round(v, 3) for e, v in own.items() if v >= MIN_OWN}, (-1 if votes < 0 else 1)


def fetch(entry_id: int, ids: list[int], event: int) -> dict | None:
    """Read the chosen leagues from FPL. None if none of them can be used."""
    with FplClient(min_interval=0.25) as fpl:
        mine = {lg["id"]: lg for lg in fpl._get(f"entry/{entry_id}/")["leagues"]["classic"]
                if lg["league_type"] == "x" and 1 < (lg.get("rank_count") or 0) <= MAX_LEAGUE}
        seen: dict[int, list[int] | None] = {}

        def squad(entry: int) -> list[int] | None:
            if entry not in seen:
                try:
                    p = fpl._get(f"entry/{entry}/event/{event}/picks/", retries=2)
                    if p.get("active_chip") == "freehit" and event > 1:
                        p = fpl._get(f"entry/{entry}/event/{event - 1}/picks/", retries=2)
                    seen[entry] = [k["element"] for k in p["picks"]]
                except RuntimeError:  # joined late: no team that week
                    seen[entry] = None
            return seen[entry]

        out = []
        for i in ids:
            if i not in mine:
                continue
            table = fpl._get(f"leagues-classic/{i}/standings/")["standings"]["results"]
            me = next((m for m in table if m["entry"] == entry_id), None)
            squads = [s for s in (squad(m["entry"]) for m in table if m["entry"] != entry_id) if s]
            if me and squads:
                out.append({"id": i, "name": mine[i]["name"], "rank": me["rank"], "size": len(table), "squads": squads})
    if not out:
        return None
    own, tilt = combine(out)
    return {"event": event, "ids": sorted(ids), "tilt": tilt, "own": {str(e): v for e, v in own.items()},
            "leagues": [{k: lg[k] for k in ("id", "name", "rank", "size")} for lg in out]}


_memo: dict = {}


def rival_view(sb, user_id, entry_id: int | None, next_gw: int) -> dict | None:
    """The chosen leagues' view for the plan, or None (other goal, no leagues chosen, no FPL team, FPL unavailable)."""
    if not LIVE or user_id == "me" or not entry_id or next_gw < 2:
        return None
    try:
        rows = sb.table("profiles").select("goal, style_dials").eq("id", user_id).limit(1).execute().data
        r = rows[0] if rows else {}
        chosen = (r.get("style_dials") or {}).get("leagues") or []
        ids = sorted(i for i in chosen if isinstance(i, int))
        if r.get("goal") != "mini_league" or not ids:
            return None
        key = (entry_id, next_gw - 1, tuple(ids))
        if key not in _memo:
            run = sb.table("optimizer_runs").select("transfers->league").eq("user_id", user_id).limit(1).execute().data
            saved = (run[0].get("league") if run else None) or {}
            same = saved.get("event") == next_gw - 1 and saved.get("ids") == ids and saved.get("own")
            _memo[key] = saved if same else fetch(entry_id, ids, next_gw - 1)
        return _memo[key]
    except Exception as exc:  # noqa: BLE001: the plan matters more than the tie-break
        print(f"  mini-league view unavailable ({exc}); planning without it")
        return None
