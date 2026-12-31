"""Bookmaker anytime-goalscorer and assist odds (The Odds API, markets player_goal_scorer_anytime and
player_assists; US bookmakers only).

Why: the market prices who will score from team news, penalty duties and roles before the deadline, which the
xG-share model only sees after the fact. Used as a live-only factor ("scorer", model.FACTOR_WEIGHTS): shadow
mode until predict.py has learned its weight from outcomes, like line-ups and penalties.

Per player, from each bookmaker's "Yes" price: p = median of 1 / price, then his expected goals in the match
lam = -ln(1 - p) (Poisson: P(at least one goal) = p). The bookmaker margin is removed per team in model.py by
scaling his team's listed players so their lam adds up to the team's expected goals there, so the market only
decides how a team's goals are SHARED between its players (who plays, who takes penalties, who is in form).

Assists (2026-12-28, live-only factor "assist"): "Over 0.5 assists" priced the same way (lam = -ln(1 - p)), shared out
per team in model.py against the team's expected assists. One bookmaker (FanDuel) lists ~13 players a team.

Credits (free plan: 500 a month): 1 per market per match per pull (2 markets x 1 region = 2). Pulled only inside the
FETCH_WITHIN_H hours before the next deadline and at most every REFETCH_H hours (stored in player_odds,
migration 0022), so ~3 pulls of ~10 matches x 2 markets = ~60 a GW (~300 a month). Without ODDS_API_KEY it does nothing.
"""

from __future__ import annotations

import difflib
import math
import os
import statistics
import unicodedata
from datetime import datetime, timedelta, timezone

import httpx

API = "https://api.the-odds-api.com/v4/sports/soccer_epl"
MARKET = "player_goal_scorer_anytime"
ASSIST_MARKET = "player_assists"
FETCH_WITHIN_H = 30
REFETCH_H = 12

# The Odds API's club names -> FPL's (bootstrap teams.name); others are matched on similarity.
ALIASES = {
    "manchester city": "Man City", "manchester united": "Man Utd", "tottenham hotspur": "Spurs",
    "nottingham forest": "Nott'm Forest", "wolverhampton wanderers": "Wolves", "brighton and hove albion": "Brighton",
    "newcastle united": "Newcastle", "west ham united": "West Ham", "leeds united": "Leeds", "ipswich town": "Ipswich",
    "leicester city": "Leicester", "afc bournemouth": "Bournemouth", "sheffield united": "Sheffield Utd",
    "luton town": "Luton", "hull city": "Hull", "coventry city": "Coventry",
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return " ".join(s.lower().replace("-", " ").replace(".", " ").replace("'", "").split())


def team_name(odds_name: str, fpl_names: list[str]) -> str | None:
    a = ALIASES.get(norm(odds_name))
    if a in fpl_names:
        return a
    by = {norm(n): n for n in fpl_names}
    m = difflib.get_close_matches(norm(odds_name), list(by), n=1, cutoff=0.6)
    return by[m[0]] if m else None


def match_player(desc: str, squad: list[dict]) -> int | None:
    """FPL id of the player named `desc` among his club's players (first/second/web names)."""
    d = norm(desc)
    toks = d.split()
    for p in squad:
        if d in (norm(f"{p['first_name']} {p['second_name']}"), norm(p["web_name"])):
            return p["id"]
    # "Gabriel Magalhaes" vs second_name "dos Santos Magalhaes", or a dropped middle name: same surname + initial
    hits = [p for p in squad if toks and norm(p["second_name"]).split()[-1:] == toks[-1:]
            and norm(p["first_name"])[:1] == toks[0][:1]]
    if len(hits) == 1:
        return hits[0]["id"]
    hits = [p for p in squad if toks and norm(p["web_name"]) in (toks[-1], toks[0])]
    if len(hits) == 1:
        return hits[0]["id"]
    # any surname word ("Bruno Guimaraes" vs "Guimaraes Rodriguez Moura") with the same first initial
    hits = [p for p in squad if toks and norm(p["first_name"])[:1] == toks[0][:1]
            and set(t for t in toks[1:] if len(t) > 2) & set(norm(p["second_name"]).split())]
    return hits[0]["id"] if len(hits) == 1 else None


def fetch(key: str, elements: list[dict], teams: list[dict], deadline: datetime,
          until: datetime | None = None) -> list[dict]:
    """Rows {player_id, team_id, opp_team_id, lam_raw, lam_assist_raw} (either may be None) for every listed player in this GW's matches: kick-off
    after its deadline and before the following GW's deadline (`until`; else deadline + 7 days, which can catch
    the next round after a midweek GW). Spends 1 credit per market per match with player odds."""
    fpl_names = [t["name"] for t in teams]
    tid = {t["name"]: t["id"] for t in teams}
    squad: dict[int, list[dict]] = {}
    for e in elements:
        squad.setdefault(e["team"], []).append(e)
    with httpx.Client(timeout=30) as c:
        events = c.get(f"{API}/events", params={"apiKey": key}).json()
        rows, remaining, n_matches = [], "?", 0
        for ev in events:
            ko = datetime.fromisoformat(ev["commence_time"].replace("Z", "+00:00"))
            if not deadline <= ko < (until or deadline + timedelta(days=7)):
                continue
            h, a = team_name(ev["home_team"], fpl_names), team_name(ev["away_team"], fpl_names)
            if not h or not a:
                print(f"  scorer odds: unmatched club in {ev['home_team']} v {ev['away_team']}")
                continue
            r = c.get(f"{API}/events/{ev['id']}/odds",
                      params={"apiKey": key, "regions": "us", "markets": f"{MARKET},{ASSIST_MARKET}", "oddsFormat": "decimal"})
            remaining = r.headers.get("x-requests-remaining", remaining)
            if r.status_code != 200:
                print(f"  scorer odds: {r.status_code} for {h} v {a}")
                continue
            n_matches += 1
            # Goals: the "Yes" price; assists: "Over 0.5" (how the bookmaker lists it).
            prices: dict[str, dict[str, list[float]]] = {"lam_raw": {}, "lam_assist_raw": {}}
            for b in r.json().get("bookmakers", []):
                for m in b.get("markets", []):
                    col = "lam_raw" if m.get("key") == MARKET else "lam_assist_raw" if m.get("key") == ASSIST_MARKET else None
                    for o in m.get("outcomes", []) if col else []:
                        yes = o.get("name") == "Yes" or (o.get("name") == "Over" and o.get("point") == 0.5)
                        if yes and o.get("description") and o.get("price", 0) > 1:
                            prices[col].setdefault(o["description"], []).append(1.0 / o["price"])
            by_player: dict[tuple, dict] = {}
            for col, per in prices.items():
                for desc, ps in per.items():
                    p = min(0.95, statistics.median(ps))
                    for team, opp in ((h, a), (a, h)):
                        pid = match_player(desc, squad.get(tid[team], []))
                        if pid:
                            row = by_player.setdefault((pid, tid[opp]), {"player_id": pid, "team_id": tid[team], "opp_team_id": tid[opp],
                                                                        "lam_raw": None, "lam_assist_raw": None, "_names": set()})
                            row[col] = round(-math.log(1.0 - p), 4)
                            row["_names"].add((col, desc))
                            break
            rows += by_player.values()
        # Two bookmaker names landing on one FPL player in one market (e.g. two "Gabriel"s) can't be told apart:
        # drop that market's price for him.
        for r in rows:
            for col in ("lam_raw", "lam_assist_raw"):
                if sum(1 for c, _ in r["_names"] if c == col) > 1:
                    r[col] = None
            del r["_names"]
        rows = [r for r in rows if r["lam_raw"] is not None or r["lam_assist_raw"] is not None]
        n_a = sum(r["lam_assist_raw"] is not None for r in rows)
        print(f"  scorer odds: {len(rows)} players ({n_a} with assist odds) from {n_matches} matches (credits left {remaining})")
        return rows


def load(sb, gw: int, elements: list[dict], teams: list[dict], deadline: datetime | None,
         until: datetime | None = None) -> dict:
    """({(player_id, opp_team_id): lam_raw}, {(player_id, opp_team_id): lam_assist_raw}) for GW gw: refetched
    when due (see module doc), else as stored."""
    key = os.environ.get("ODDS_API_KEY")
    try:
        stored = sb.table("player_odds").select("player_id, opp_team_id, lam_raw, lam_assist_raw, fetched_at").eq("gw", gw).execute().data
    except Exception:  # noqa: BLE001 — migration 0051 not applied yet: goal odds only
        try:
            stored = sb.table("player_odds").select("player_id, opp_team_id, lam_raw, fetched_at").eq("gw", gw).execute().data
        except Exception:  # noqa: BLE001 — migration 0022 not applied yet
            return {}, {}
    now = datetime.now(timezone.utc)
    last = max((datetime.fromisoformat(r["fetched_at"].replace("Z", "+00:00")) for r in stored), default=None)
    due = (key and deadline and now < deadline <= now + timedelta(hours=FETCH_WITHIN_H)
           and (last is None or now - last >= timedelta(hours=REFETCH_H)))
    if due:
        try:
            rows = fetch(key, elements, teams, deadline, until)
        except Exception as exc:  # noqa: BLE001 — the odds are optional; never block the model run
            print(f"  scorer odds fetch failed ({exc.__class__.__name__}); keeping stored")
            rows = []
        if rows:
            try:
                sb.table("player_odds").delete().eq("gw", gw).execute()
                rec = [{**r, "gw": gw, "fetched_at": now.isoformat()} for r in rows]
                try:
                    sb.table("player_odds").insert(rec).execute()
                except Exception:  # noqa: BLE001 — migration 0051 not applied yet: save the goal odds alone
                    sb.table("player_odds").insert([{k: v for k, v in r.items() if k != "lam_assist_raw"}
                                                    for r in rec if r["lam_raw"] is not None]).execute()
            except Exception as exc:  # noqa: BLE001 — still use this run's odds; never block the model run
                print(f"  scorer odds save failed ({exc.__class__.__name__}); using them unsaved")
            stored = rows
    goals = {(r["player_id"], r["opp_team_id"]): float(r["lam_raw"]) for r in stored if r.get("lam_raw") is not None}
    assists = {(r["player_id"], r["opp_team_id"]): float(r["lam_assist_raw"]) for r in stored if r.get("lam_assist_raw") is not None}
    return goals, assists
