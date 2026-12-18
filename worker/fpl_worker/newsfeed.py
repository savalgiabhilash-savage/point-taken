"""The saved news feed (migration 0042): every player news event kept for good, and who it matters to.

  record_flags     FPL status changes -> player_news. Run after players are written (flags.py, refresh.py).
  record_articles  the news job's reads (news_sentiment, replaced each run) -> player_news.
  record_effect    his projection after the event, once the model has run with it (model.py).
  link             events about players a user watches -> user_news, marked `sent` when push_log says it was pushed.

Every step can be repeated safely: an event is stored once (player_news.ref) and a user's "seen" mark is never touched.
Before migration 0042 each step prints a note and does nothing. Advisory display data: the model doesn't read it.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

from . import db

STATUS = {"d": "Doubtful", "i": "Injured", "s": "Suspended", "u": "Unavailable", "n": "Not in the squad"}
RECENT = timedelta(days=3)  # news up to this old counts for the current gameweek (as notify.NEWS_DAYS)


def _safe(fn):
    """The feed must never stop a refresh or an alert."""
    def run(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:  # noqa: BLE001 — e.g. migration 0042 not applied yet
            print(f"  news feed: {fn.__name__} skipped ({exc.__class__.__name__}: {str(exc)[:120]})")
            return None
    return run


def _t(v: str) -> datetime:
    return datetime.fromisoformat(v.replace("Z", "+00:00"))


def _deadlines(sb) -> list[tuple[datetime, int]]:
    return sorted((_t(r["deadline"]), r["gw"]) for r in sb.table("gw_deadlines").select("gw, deadline").execute().data)


def gw_at(deadlines: list[tuple[datetime, int]], at: datetime) -> int | None:
    """The gameweek a moment belongs to: the first deadline after it."""
    return next((gw for dl, gw in deadlines if dl > at), None)


def _event_gw(deadlines, at: datetime, now: datetime) -> int | None:
    return gw_at(deadlines, now if now - at < RECENT else at)


def flag_title(status: str, chance: int | None) -> str:
    word = STATUS.get(status, "Flagged")
    return f"{word}: {chance}% chance of playing" if chance else word


def _projections(sb, ids: list[int]) -> tuple[int | None, dict[int, float]]:
    """(next projected GW, {player: xPts}) as they stand now."""
    first = sb.table("projections").select("gw").order("gw").limit(1).execute().data
    if not first or not ids:
        return None, {}
    gw, out = first[0]["gw"], {}
    for i in range(0, len(ids), 200):
        rows = sb.table("projections").select("player_id, x_pts").eq("gw", gw).in_("player_id", ids[i:i + 200]).execute().data
        out.update({r["player_id"]: r["x_pts"] for r in rows})
    return gw, out


def _store(sb, rows: list[dict]) -> int:
    """Insert events not stored yet, each with the projection it found."""
    if not rows:
        return 0
    gw, xp = _projections(sb, sorted({r["player_id"] for r in rows}))
    for r in rows:
        r["xp_gw"], r["xp_before"] = (gw, xp[r["player_id"]]) if r["player_id"] in xp else (None, None)
    for i in range(0, len(rows), 200):
        sb.table("player_news").upsert(rows[i:i + 200], on_conflict="ref", ignore_duplicates=True).execute()
    return len(rows)


def flag_events(players: list[dict], last: dict[int, dict], added: dict[int, str], deadlines, now: datetime) -> list[dict]:
    """One event per player whose FPL status, chance or note differs from his last stored event. A fit player only
    gets one when he was flagged before ("available again"). `added` = FPL's own time for each note."""
    out = []
    for p in players:
        pid, status, chance = p["fpl_id"], p.get("status") or "a", p.get("chance_of_playing_next_round")
        note, prev = (p.get("news") or "").strip() or None, last.get(p["fpl_id"])
        if status == "a":
            if not prev or prev["status"] == "a":
                continue
            kind, title, chance, at = "return", "Available again", None, now
        else:
            if prev and (prev["status"], prev["chance"], prev["detail"]) == (status, chance, note):
                continue
            kind, title, at = "flag", flag_title(status, chance), now
            # FPL's time when it is for this change (later than the last event we have), else now.
            if added.get(pid) and (not prev or _t(added[pid]) > _t(prev["at"])):
                at = min(_t(added[pid]), now)
        sig = hashlib.md5(f"{status}|{chance}|{note}".encode()).hexdigest()[:10]
        out.append({"ref": f"flag:{pid}:{sig}:{now:%Y%m%d%H}", "player_id": pid, "gw": _event_gw(deadlines, at, now),
                    "kind": kind, "status": status, "chance": chance, "title": title, "detail": note,
                    "source": "FPL", "at": at.isoformat()})
    return out


@_safe
def record_flags(sb, bootstrap: dict | None = None) -> None:
    last = {r["player_id"]: r for r in sb.table("player_news_status").select("*").execute().data}
    players = sb.table("players").select("fpl_id, status, chance_of_playing_next_round, news").execute().data
    added = {e["id"]: e["news_added"] for e in (bootstrap or {}).get("elements", []) if e.get("news_added")}
    n = _store(sb, flag_events(players, last, added, _deadlines(sb), datetime.now(timezone.utc)))
    print(f"  news feed: {n} status event(s) saved")


@_safe
def record_articles(sb) -> None:
    rows = sb.table("news_sentiment").select("player_id, source, url, published_at, sentiment, summary").execute().data
    now, deadlines, out = datetime.now(timezone.utc), _deadlines(sb), []
    for r in rows:
        if not r.get("url") or not r.get("summary"):
            continue
        at = min(_t(r["published_at"]), now) if r.get("published_at") else now
        out.append({"ref": f"news:{r['player_id']}:{r['url']}", "player_id": r["player_id"], "gw": _event_gw(deadlines, at, now),
                    "kind": "article", "title": r["summary"], "sentiment": r.get("sentiment"),
                    "source": r.get("source") or "Google News", "url": r["url"], "at": at.isoformat()})
    print(f"  news feed: {_store(sb, out)} article(s) checked")


@_safe
def record_effect(sb, started: datetime, gw: int, xp: dict[int, float]) -> None:
    """After a model run that began at `started`: the new projection for events saved before it (so it used them)."""
    rows = sb.table("player_news").select("id, player_id").is_("xp_after", "null").not_.is_("xp_before", "null") \
        .eq("xp_gw", gw).lt("created_at", started.isoformat()).execute().data
    for r in rows:
        # No row any more = no expected points for him this GW.
        sb.table("player_news").update({"xp_after": round(xp.get(r["player_id"], 0.0), 2)}).eq("id", r["id"]).execute()
    print(f"  news feed: projection change saved for {len(rows)} event(s)")


def push_key(item: dict) -> str:
    """The push_log ref an event is sent under (notify._flag_ref / notify.news)."""
    if item["kind"] == "article":
        return f"news:{item['url']}"
    return f"{item['player_id']}:{item['status']}:{item['chance']}"


def links(items: list[dict], pushed: dict[str, str], have: dict[int, bool], watch: dict[int, str], deadlines, now: datetime) -> list[dict]:
    """user_news rows to write for one user: this gameweek's events about watched players, plus every event that was
    pushed to them. `items` newest first; `pushed` = {push_log ref: when}; `have` = {news_id: sent} already linked."""
    cur, out, matched = gw_at(deadlines, now), [], set()
    for it in items:
        key = push_key(it)
        if it["kind"] == "return":  # FPL keeps 100% or nothing for a fit player; the push used whichever it was
            key = next((k for k in pushed if k.startswith(f"{it['player_id']}:a:")), key)
        # The newest event from before the push is the one that was sent (the same flag can come back later).
        tag = (it["player_id"], key)
        sent = key in pushed and tag not in matched and _t(it["at"]) <= _t(pushed[key])
        if sent:
            matched.add(tag)
        if it["id"] in have:
            if sent and not have[it["id"]]:
                out.append({"news_id": it["id"], "gw": it["gw"], "sent": True})
            continue
        if sent or (it["gw"] == cur and it["player_id"] in watch):
            out.append({"news_id": it["id"], "gw": gw_at(deadlines, _t(pushed[key])) if sent else cur, "sent": sent,
                        "reason": watch.get(it["player_id"], "your squad")})
    return out


@_safe
def link(sb) -> None:
    now, deadlines = datetime.now(timezone.utc), _deadlines(sb)
    users = {r["user_id"] for r in sb.table("user_team_state").select("user_id").execute().data}
    # "me" is the single-user plan from before accounts: no one to show a feed to.
    total = sum(_link_user(sb, uid, deadlines, now) or 0 for uid in users if uid and uid != "me")
    print(f"  news feed: {total} item(s) added to user feeds")


@_safe
def _link_user(sb, uid: str, deadlines, now: datetime) -> int:
    from .notify import watch_list

    watch = watch_list(sb, uid)
    log = sb.table("push_log").select("ref, at").eq("user_id", uid).in_("kind", ["flag", "news"]).eq("sent", True) \
        .order("at", desc=True).limit(500).execute().data
    pushed = {r["ref"]: r["at"] for r in log}
    ids = set(watch) | {int(r["ref"].split(":")[0]) for r in log if r["ref"].split(":")[0].isdigit()}
    if not ids:
        return 0
    cols = "id, player_id, kind, status, chance, url, gw, at"
    items = sb.table("player_news").select(cols).in_("player_id", sorted(ids)).order("at", desc=True).limit(1000).execute().data
    have = {r["news_id"]: r["sent"] for r in sb.table("user_news").select("news_id, sent").eq("user_id", uid)
            .order("news_id", desc=True).limit(1000).execute().data}
    rows = links(items, pushed, have, watch, deadlines, now)
    new = [{"user_id": uid, **r} for r in rows if "reason" in r]
    if new:
        db.upsert(sb, "user_news", new, on_conflict="user_id,news_id")
    for r in rows:
        if "reason" not in r:
            sb.table("user_news").update({"sent": True}).eq("user_id", uid).eq("news_id", r["news_id"]).execute()
    return len(new)
