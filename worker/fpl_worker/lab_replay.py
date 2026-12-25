"""Model Lab replay (Pro, migration 0032): score a user's planning DECISIONS on a past season.

The Lab's projection dials can't be replayed (past seasons have no stored projection parts), so a replay takes
Point Taken's projections as they were made at each deadline of SEASON and follows the optimizer week by week
with the user's decisions (horizon, weight on later weeks, hit cost, saved-transfer value, bench strength, chip
patience, captain rule, max moves, money in the bank, chip rules), chips planned with the transfers, exactly as
optimizer_backtest does. Scored on actual points. The same season with the usual settings is the comparison
("baseline", one row per horizon, shared by everyone, user_id null).

Run by .github/workflows/lab-replay.yml (started by POST /api/lab/replay):
    python -m fpl_worker.lab_replay --id <lab_replays.id>
    python -m fpl_worker.lab_replay --baseline 8      # precompute the comparison for an 8-GW horizon
The projections (optimizer_backtest.projection_cube, ~14 MB a season) are kept in Supabase Storage (bucket
"replay"), so a runner downloads them instead of rebuilding them (which takes hours).
"""

from __future__ import annotations

import argparse
import time
from datetime import datetime, timezone

from dotenv import load_dotenv

from . import db, optimize, optimizer_backtest as ob, risk

SEASON = "2025-26"
BUCKET = "replay"
VERSION = "v1"  # bump when the optimizer changes, so old baselines aren't compared with new replays


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def ensure_cube(sb, season: str = SEASON) -> None:
    """The season's projection cube on disk: from Storage, else built here and uploaded for next time."""
    version = ob.backtest.model.MODEL_VERSION  # same versioned name as optimizer_backtest.projection_cube
    path = ob.CUBE / f"{season}_{version}.pkl"
    if path.exists():
        return
    key = f"optcube_{version}/{season}.pkl"
    try:
        data = sb.storage.from_(BUCKET).download(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        print(f"  downloaded {key} ({len(data) / 1e6:.1f} MB)")
        return
    except Exception as exc:  # noqa: BLE001
        print(f"  {key} not in storage ({exc}); building it (slow)")
    ob.projection_cube(season)
    sb.storage.from_(BUCKET).upload(key, path.read_bytes(), {"content-type": "application/octet-stream", "upsert": "true"})


def _simulate(horizon: int, decisions: dict | None) -> dict:
    """One season with the live settings (joint chips, look-ahead) plus the decisions."""
    optimize.JOINT_CHIPS = True
    optimize.CHIP_TAIL = True
    saved = optimize.apply_decisions(decisions or {})
    optimize.HIT_COST = optimize.RULES.get("hit_cost") or risk.HIT_COST["balanced"]
    t = time.time()
    try:
        r = ob.simulate(SEASON, horizon, chips=True)
    finally:
        optimize.restore_decisions(saved)
        optimize.HIT_COST = 4
    print(f"  {SEASON} H={horizon}: {r['points']:.0f} pts, {r['transfers']} transfers, {r['hits']} hits "
          f"[{time.time() - t:.0f}s]")
    return {"points": round(r["points"]), "hits": r["hits"], "transfers": r["transfers"], "big": r["big"],
            "poor": r["poor"], "chips": [{"gw": g, "chip": c, "pts": round(p)} for g, c, p in r["chips"]],
            "by_gw": [{"gw": g, "pts": p} for g, p in r["by_gw"]]}


def baseline(sb, horizon: int) -> dict:
    """The usual settings' result for this horizon (computed once, then shared)."""
    rows = (sb.table("lab_replays").select("result").is_("user_id", "null").eq("season", SEASON)
            .eq("horizon", horizon).eq("version", VERSION).eq("status", "done").limit(1).execute().data)
    if rows:
        return rows[0]["result"]
    res = _simulate(horizon, None)
    sb.table("lab_replays").insert({"user_id": None, "name": "Point Taken", "decisions": {}, "season": SEASON,
                                    "horizon": horizon, "version": VERSION, "status": "done", "result": res,
                                    "finished_at": _now()}).execute()
    return res


def run(sb, replay_id: str) -> None:
    row = sb.table("lab_replays").select("*").eq("id", replay_id).single().execute().data
    sb.table("lab_replays").update({"status": "running", "started_at": _now()}).eq("id", replay_id).execute()
    try:
        ensure_cube(sb)
        horizon = int(row["horizon"])
        base = baseline(sb, horizon)
        res = _simulate(horizon, row.get("decisions") or {})
        res["baseline"] = {k: base[k] for k in ("points", "hits", "transfers", "chips", "by_gw")}
        sb.table("lab_replays").update({"status": "done", "result": res, "version": VERSION,
                                        "finished_at": _now()}).eq("id", replay_id).execute()
    except Exception as exc:
        sb.table("lab_replays").update({"status": "failed", "result": {"error": str(exc)[:300]},
                                        "finished_at": _now()}).eq("id", replay_id).execute()
        raise


def main() -> None:
    ap = argparse.ArgumentParser(description="Model Lab: replay a user's planning decisions on a past season.")
    ap.add_argument("--id", help="lab_replays row to run")
    ap.add_argument("--baseline", type=int, help="precompute the usual settings' result for this horizon")
    args = ap.parse_args()
    load_dotenv()
    sb = db.get_client()
    if args.baseline:
        ensure_cube(sb)
        print(baseline(sb, args.baseline))
    elif args.id:
        run(sb, args.id)
    else:
        ap.error("--id or --baseline")


if __name__ == "__main__":
    main()
