"""Fast flag check: FPL injury / suspension / availability news into the app within ~20 minutes.

Started every 20 minutes by Supabase (pg_cron + pg_net, migration 0041, flags.yml), because GitHub's own
scheduler ran the 2-hourly refresh only ~4 times a day. One bootstrap-static read (~1 MB):
  1. players whose FPL status, chance of playing or news text changed are written to `players`;
  2. watched players' changes go out as push alerts at once (notify.injuries: squad, Free Hit team, planned buys);
  3. if anything changed, flags.yml starts the full refresh, so projections and every plan are re-made with the
     news (the refresh's own alert pass then sends a plan-change push if a plan moved near the deadline).
`data_status` ('flags_checked', 'refreshed') records when each last ran, for the "checked N min ago" label.

    uv run python -m fpl_worker.flags            # check, write, alert
    uv run python -m fpl_worker.flags --dry-run  # print what changed, write nothing
"""

from __future__ import annotations

import argparse
import os
from datetime import datetime, timezone

from dotenv import load_dotenv

from . import db, newsfeed, notify, transform
from .fpl_client import FplClient

KEYS = ("status", "chance_of_playing_this_round", "chance_of_playing_next_round", "news")


def stamp(sb, key: str) -> None:
    """When `key` last ran (migration 0041; skipped before it)."""
    try:
        db.upsert(sb, "data_status", [{"key": key, "at": datetime.now(timezone.utc).isoformat()}], on_conflict="key")
    except Exception as exc:  # noqa: BLE001
        print(f"  data_status skipped ({exc.__class__.__name__}); run supabase/migrations/0041")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fast FPL flag check with alerts.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-alerts", action="store_true",
                        help="write changes only; the final-hour checkpoints (notify --stage) send one merged alert")
    args = parser.parse_args()
    load_dotenv()
    sb = db.get_client()
    with FplClient() as client:
        bootstrap = client.bootstrap_static()
    rows = transform.players_rows(bootstrap)
    cur = {r["fpl_id"]: r for r in sb.table("players").select("fpl_id, " + ", ".join(KEYS)).execute().data}
    changed = [r for r in rows if r["fpl_id"] not in cur or any(r[k] != cur[r["fpl_id"]].get(k) for k in KEYS)]
    for r in changed:
        print(f"  {r['web_name']}: {r['status']} {r['chance_of_playing_next_round']} {r['news'] or ''}")
    print(f"{len(changed)} player(s) changed")
    if args.dry_run:
        return
    if changed:
        db.upsert(sb, "players", changed)
    newsfeed.record_flags(sb, bootstrap)  # saved before the alert goes out, so no alert is missing from the feed
    key = notify._clean(os.environ.get("VAPID_PRIVATE_KEY"))
    if args.no_alerts:
        key = ""
    if key and changed:
        notify.injuries(sb, key)
    if key:
        try:
            notify.confirm(sb, key)
        except Exception as exc:  # noqa: BLE001 — a failed reminder must not stop the flag check
            print(f"  notify: confirm failed ({exc.__class__.__name__})")
    newsfeed.link(sb)
    stamp(sb, "flags_checked")
    # Tell the workflow to start the full refresh (projections + plans) when something moved.
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"changed={'true' if changed else 'false'}\n")


if __name__ == "__main__":
    main()
