"""Final-hour checkpoints before a deadline (deadline.yml): wait until a checkpoint, then the workflow re-checks and
alerts only if something changed for the user's squad (notify --stage, one merged push).

    uv run python -m fpl_worker.final_hour --wait 60 --lead 18   # sleep until 60+18 min before the deadline

Exits 0 once it's time; exits 1 (the workflow skips the checkpoint) when the checkpoint has already passed or the
deadline is more than MAX_WAIT_MIN away. The lead is how long the checkpoint's work takes, so its alert lands on
time (T-60 re-reads line-ups, the model and the plan: ~18 min; T-30 / T-15 only read FPL flags: ~1 min).
"""
from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv

from . import db

MAX_WAIT_MIN = 150  # the pre-deadline run starts ~110 min before; never hold a runner longer than this


def main() -> None:
    p = argparse.ArgumentParser(description="Wait for a final-hour checkpoint.")
    p.add_argument("--wait", type=int, required=True, help="minutes before the deadline")
    p.add_argument("--lead", type=int, default=1, help="minutes of work before the alert")
    a = p.parse_args()
    load_dotenv()
    sb = db.get_client()
    now = datetime.now(timezone.utc)
    nxt = sb.table("gw_deadlines").select("gw, deadline").gt("deadline", now.isoformat()).order("deadline").limit(1).execute().data
    if not nxt:
        print("final_hour: no upcoming deadline")
        sys.exit(1)
    dl = datetime.fromisoformat(nxt[0]["deadline"].replace("Z", "+00:00"))
    start = dl - timedelta(minutes=a.wait + a.lead)
    if now > dl - timedelta(minutes=a.wait - 3):
        print(f"final_hour: T-{a.wait} for GW{nxt[0]['gw']} has passed")
        sys.exit(1)
    if start - now > timedelta(minutes=MAX_WAIT_MIN):
        print(f"final_hour: GW{nxt[0]['gw']} deadline too far away")
        sys.exit(1)
    secs = max(0.0, (start - now).total_seconds())
    print(f"final_hour: GW{nxt[0]['gw']} T-{a.wait}: waiting {secs / 60:.0f} min")
    time.sleep(secs)


if __name__ == "__main__":
    main()
