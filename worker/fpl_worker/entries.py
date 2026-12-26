"""Team-name search index (fpl_entries, migration 0049; web: /api/find-team and the TeamFinder box).

FPL's API only finds a team by its ID; there is no search by name. So once a day we save the names of the teams
people are most likely to look for:
  - the overall top 10,000 (league 314, standings pages 1-200), with their overall rank
  - every private mini-league a Point Taken user is in (up to 200 members each), and the users' own teams
Any team looked up by ID or link in the app is added too (by the web route). About 200 + a few calls per user.

Run: uv run python -m fpl_worker.entries [--force]  (skips if the top 10,000 were saved in the last 20 hours)
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import httpx
from dotenv import load_dotenv

from . import db
from .experts import FPL, UA, WORKERS, _get

TOP_LEAGUE = 314
TOP_PAGES = 200  # 50 a page -> 10,000
LEAGUE_PAGES = 4  # up to 200 members of each private mini-league
EVERY = timedelta(hours=20)


def _row(entry: int, team: str, manager: str) -> dict:
    return {"entry_id": entry, "team_name": (team or "").strip()[:80], "manager_name": (manager or "").strip()[:80]}


def _standings(c: httpx.Client, league: int, pages: int) -> list[dict]:
    out: list[dict] = []
    for page in range(1, pages + 1):
        s = (_get(c, f"leagues-classic/{league}/standings/?page_standings={page}") or {}).get("standings") or {}
        out += s.get("results", [])
        if not s.get("has_next"):
            break
    return out


def build(sb, force: bool = False) -> None:
    if not force:
        last = sb.table("fpl_entries").select("updated_at").not_.is_("overall_rank", "null").order("updated_at", desc=True).limit(1).execute().data
        if last and datetime.now(timezone.utc) - datetime.fromisoformat(last[0]["updated_at"]) < EVERY:
            print("entries: top 10,000 saved in the last 20 h; skipped")
            return
    users = [r["fpl_entry_id"] for r in sb.table("profiles").select("fpl_entry_id").not_.is_("fpl_entry_id", "null").execute().data]
    with httpx.Client(base_url=FPL, headers={"User-Agent": UA, "Accept": "application/json"}, timeout=20) as c:
        with ThreadPoolExecutor(WORKERS) as ex:
            pages = list(ex.map(lambda p: _get(c, f"leagues-classic/{TOP_LEAGUE}/standings/?page_standings={p}"), range(1, TOP_PAGES + 1)))
        now = datetime.now(timezone.utc).isoformat()
        top = [{**_row(r["entry"], r["entry_name"], r["player_name"]), "overall_rank": r["rank"], "updated_at": now}
               for p in pages for r in ((p or {}).get("standings") or {}).get("results", [])]
        # Users' own teams and their private mini-leagues (league_type "x"; public leagues are too big to page).
        mine: dict[int, dict] = {}
        leagues: set[int] = set()
        for e in users:
            info = _get(c, f"entry/{e}/")
            if not info:
                continue
            mine[e] = _row(e, info.get("name", ""), f"{info.get('player_first_name', '')} {info.get('player_last_name', '')}")
            leagues |= {lg["id"] for lg in (info.get("leagues") or {}).get("classic", []) if lg.get("league_type") == "x"}
        with ThreadPoolExecutor(WORKERS) as ex:
            for members in ex.map(lambda lg: _standings(c, lg, LEAGUE_PAGES), sorted(leagues)):
                for r in members:
                    mine.setdefault(r["entry"], _row(r["entry"], r["entry_name"], r["player_name"]))
    top_ids = {r["entry_id"] for r in top}
    rest = [r for e, r in mine.items() if e not in top_ids and r["team_name"]]
    if len(top) < 1000:
        print(f"entries: only {len(top)} top managers answered; top not saved")
    else:
        print(f"entries: top {db.upsert(sb, 'fpl_entries', top, on_conflict='entry_id')}")
    # No overall_rank or updated_at in these rows: an existing rank is kept.
    print(f"entries: users and {len(leagues)} mini-leagues {db.upsert(sb, 'fpl_entries', rest, on_conflict='entry_id')}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    load_dotenv()
    build(db.get_client(), force=args.force)


if __name__ == "__main__":
    main()
