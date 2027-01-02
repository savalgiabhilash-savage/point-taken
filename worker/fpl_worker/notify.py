"""Push notifications (web push): deadline reminders and injury alerts.

  --deadline  Run by the pre-deadline workflow (~100 min before each deadline, after the plan is refreshed):
              "GW12 deadline in 1h 40m: Mbeumo → Le Fée, captain N.Jackson". Sent only when the next deadline is
              under DEADLINE_WINDOW_H hours away, once per user per GW.
  (flags.py)  confirm(), every ~20 min with the flag check: in the last hour, "Have you made your GW12 changes in
              FPL?" with the plan, and once more in the last 25 min, until the user confirms in the app or on the
              notification (user_metadata.fpl_done). A plan that changed after they confirmed asks again.
  --injuries  Run by the flag check (flags.py, every ~20 min) and the 2-hourly refresh: any FPL status change
              (newly flagged, a different chance of playing, suspended, or available again) for a player the
              user is watching: their saved squad, their Free Hit team when one is played this GW, and every
              player the plan buys (any GW of the path). Each change is sent once; a player flagged again later
              with the same chance alerts again. The first run for a user only records the current flags.
  --news      Run after the news job (news.yml): new articles in the news feed (player_news) about the same
              watched players, one push per batch. The first run for a user only records what's there.

  --plan-changes  Run after every plan run (2-hourly refresh, pre-deadline run, on-demand optimize with --user): if
              the plan for the coming GW differs from the one the user last heard about, push what changed: chip,
              captain, transfers, Free Hit team, line-up. The first plan seen for a GW is only recorded, and so is
              one made after the user's own squad changed. In the pre-deadline run the deadline reminder carries the
              change, so it's one push. Pro / trial only
              (optimize.has_access, migration 0030); free users still get deadline reminders and injury alerts.
              Same run: "Your Pro trial ends tomorrow" with what the user's full plan is worth, once per user.
  Email (with --deadline): users who opted in (profiles.email_digest, migration 0025) also get the deadline
              reminder by email, once per GW. Needs RESEND_API_KEY and EMAIL_FROM; without them email is skipped.

Who gets what: push_subscriptions (one row per device, with the user's choices); what was sent: push_log (for
de-duplication) and notifications (migration 0054: the user-facing log behind the bell and /notifications, with
what each push is about, why, and the numbers). Every push goes through _notify, which writes the notifications row
first and points the push at /notifications/<id>. A plan-change push always carries a reason (_reasons): whose
projection moved since the plan the user last heard about, and what the new moves are worth over the old ones.
The iOS / Android apps register their Expo push token there too (endpoint "expo:<token>", migration 0029); those
go through Expo's push service (no key needed) instead of web push.
Push needs VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (the same pair the website uses); without them push is skipped.
"""

from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timedelta, timezone

import httpx
from dotenv import load_dotenv
from pywebpush import WebPushException, webpush

from . import db, newsfeed
from .model import MODEL_VERSION
from .optimize import has_access

SUBJECT = "https://pointtakenfpl.com"
APP_URL = "https://app.pointtakenfpl.com"  # the app you sign in to (web lib/hosts.ts); email links go straight there
DEADLINE_WINDOW_H = 3
CONFIRM_MIN = (60, 25)  # minutes left when "made your changes in FPL?" goes out; the check runs every ~20 min
XI_MARGIN = 0.3  # projected points a line-up swap must gain to alert on its own (same as optimize.FH_KEEP_MARGIN)
TRIAL_NOTICE_H = 30  # "trial ends tomorrow" goes out once, when the trial has under this many hours left
STATUS = {"d": "doubtful", "i": "injured", "s": "suspended", "u": "unavailable", "n": "not in the squad"}


def _clean(v: str | None) -> str:
    return "".join(c for c in (v or "") if c != "﻿").strip()


def _subs(sb, pref: str) -> dict[str, list[dict]]:
    """{user_id: [subscription rows]} for users who chose `pref` ('deadline' or 'injuries')."""
    try:
        rows = db.fetch_all(lambda: sb.table("push_subscriptions").select("user_id, endpoint, p256dh, auth").eq(pref, True), "endpoint")
    except Exception:  # noqa: BLE001 — migration 0017 not applied yet
        print("  notify: push tables missing (migration 0017) — skipped")
        return {}
    out: dict[str, list[dict]] = {}
    for r in rows:
        out.setdefault(r["user_id"], []).append(r)
    return out


EXPO_PUSH = "https://exp.host/--/api/v2/push/send"


def _send_expo(sb, subs: list[dict], payload: dict) -> int:
    """App devices: one request to Expo's push service; tokens the phone dropped (app removed) are deleted."""
    if not subs:
        return 0
    # The apps have no notifications screen yet, so they open the page to act on (app_url), not the log entry.
    msgs = [{"to": s["endpoint"][5:], "title": payload["title"], "body": payload["body"], "sound": "default",
             "data": {"url": payload.get("app_url") or payload.get("url", "/team")}} for s in subs]
    try:
        tickets = httpx.post(EXPO_PUSH, json=msgs, timeout=20).raise_for_status().json().get("data", [])
    except Exception as e:  # noqa: BLE001 — a push outage must not stop the refresh
        print(f"  notify: Expo push failed ({e})")
        return 0
    sent = 0
    for s, t in zip(subs, tickets):
        if t.get("status") == "ok":
            sent += 1
        elif (t.get("details") or {}).get("error") == "DeviceNotRegistered":
            sb.table("push_subscriptions").delete().eq("endpoint", s["endpoint"]).execute()
        else:
            print(f"  notify: Expo push error ({t.get('message')})")
    return sent


def _send(sb, subs: list[dict], payload: dict, key: str, ttl: int = 3600) -> int:
    sent = _send_expo(sb, [s for s in subs if s["endpoint"].startswith("expo:")], payload)
    for s in (s for s in subs if not s["endpoint"].startswith("expo:")):
        try:
            webpush(
                subscription_info={"endpoint": s["endpoint"], "keys": {"p256dh": s["p256dh"], "auth": s["auth"]}},
                data=json.dumps(payload),
                vapid_private_key=key,
                vapid_claims={"sub": SUBJECT},
                ttl=ttl,
            )
            sent += 1
        except WebPushException as e:
            code = getattr(e.response, "status_code", None)
            if code in (404, 410):  # the browser dropped this subscription
                sb.table("push_subscriptions").delete().eq("endpoint", s["endpoint"]).execute()
            else:
                print(f"  notify: send failed ({code})")
    return sent


def _record(sb, uid: str, kind: str, title: str, body: str, detail: dict, url: str | None, gw: int | None,
            shown: bool = True) -> int | None:
    """Write one row to the notification log (migration 0054); its id, or None before the migration."""
    try:
        rows = sb.table("notifications").insert({"user_id": uid, "kind": kind, "gw": gw, "title": title, "body": body,
                                                 "detail": detail, "url": url, "shown": shown}).execute().data
        return rows[0]["id"] if rows else None
    except Exception as e:  # noqa: BLE001 — table missing (migration 0054 not run) must not stop the push
        print(f"  notify: notification log unavailable ({type(e).__name__})")
        return None


# Final-hour checkpoints (deadline.yml, notify --stage 60|30|15): each alert a stage finds (player status, line-up
# omission, plan change) is held here and sent as ONE push per user by flush_stage, titled "30 min to deadline: ...".
STAGE: dict = {"min": None, "held": {}}


def _notify(sb, uid: str, subs: list[dict], kind: str, payload: dict, key: str, detail: dict | None = None,
            gw: int | None = None, ttl: int = 3600, open_log: bool = True) -> int:
    """Log the notification, then push it (in a final-hour stage: hold it for flush_stage's one merged push). Tapping it opens its log entry (/notifications/<id>: what, why, numbers,
    and a button to the page to act on) unless open_log is False (the "made your changes?" prompt goes straight to
    its confirm button). Returns the devices reached."""
    if STAGE["min"] is not None:
        STAGE["held"].setdefault(uid, {"subs": subs, "items": []})["items"].append(
            {"kind": kind, "title": payload["title"], "body": payload["body"], "url": payload.get("url"), "gw": gw, "detail": detail or {}})
        return 1  # counted as sent: the merged push goes out in flush_stage
    nid = _record(sb, uid, kind, payload["title"], payload["body"], detail or {}, payload.get("url"), gw)
    if nid and open_log:
        payload = {**payload, "app_url": payload.get("url"), "url": f"/notifications/{nid}"}
    n = _send(sb, subs, payload, key, ttl)
    if nid and n:
        try:
            sb.table("notifications").update({"devices": n}).eq("id", nid).execute()
        except Exception:  # noqa: BLE001
            pass
    return n


def _logged(sb, uid: str, kind: str) -> set[str]:
    return {r["ref"] for r in db.fetch_all(lambda: sb.table("push_log").select("ref, at").eq("user_id", uid).eq("kind", kind), "at", "ref")}


def _log(sb, uid: str, kind: str, refs: list[str], sent: bool) -> None:
    # `at` is written too, so re-logging a ref seen before (a player flagged again at the same chance) makes it
    # the latest one again.
    now = datetime.now(timezone.utc).isoformat()
    if refs:
        db.upsert(sb, "push_log", [{"user_id": uid, "kind": kind, "ref": r, "sent": sent, "at": now} for r in refs],
                  on_conflict="user_id,kind,ref")


def watch_list(sb, uid: str) -> dict[int, str]:
    """{fpl_id: why the user cares} for everyone whose news should reach them: the saved squad, the Free Hit team
    when a Free Hit is played this GW, and every player the plan buys in any GW of its path."""
    out: dict[int, str] = {}
    st = sb.table("user_team_state").select("picks").eq("user_id", uid).order("gw", desc=True).limit(1).execute().data
    for p in (st[0].get("picks") if st else None) or []:
        out[p["element"]] = "your squad"
    run = sb.table("optimizer_runs").select("suggested_squad, transfers").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    if run:
        t = run[0].get("transfers") or {}
        # Transfers the user confirmed in FPL (optimize._confirmed): the sold player is no longer "your squad".
        done = t.get("confirmed") or {}
        for p in done.get("out") or []:
            out.pop(p.get("fpl_id"), None)
        for p in done.get("in") or []:
            if p.get("fpl_id"):
                out[p["fpl_id"]] = "your squad"
        if "Free Hit" in (t.get("chip_played"), t.get("chip_now")):
            for p in run[0].get("suggested_squad") or []:
                out.setdefault(p["fpl_id"], "your Free Hit team")
        for step in t.get("path") or []:
            for p in step.get("in") or []:
                if p.get("fpl_id"):
                    out.setdefault(p["fpl_id"], f"plan buys GW{step['gw']}")
    return out


def watched_ids(sb) -> set[int]:
    """Every player on any user's watch list (the news job reads news for these whatever their ownership)."""
    users = {r["user_id"] for r in db.fetch_all(lambda: sb.table("user_team_state").select("user_id, gw"), "user_id", "gw")}
    ids: set[int] = set()
    for uid in users:
        ids |= set(watch_list(sb, uid))
    return ids


def _next_deadline(sb) -> tuple[int, datetime] | None:
    now = datetime.now(timezone.utc)
    nxt = sb.table("gw_deadlines").select("gw, deadline").gt("deadline", now.isoformat()).order("deadline").limit(1).execute().data
    if not nxt:
        return None
    return nxt[0]["gw"], datetime.fromisoformat(nxt[0]["deadline"].replace("Z", "+00:00"))


def _plan(sb, uid: str) -> str | None:
    """The user's plan for the coming GW as one line ("Mbeumo → Le Fée · Bench Boost · captain Haaland"). None
    without a plan."""
    run = sb.table("optimizer_runs").select("suggested_squad, transfers").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    if not run:
        return None
    t, squad = run[0].get("transfers") or {}, run[0].get("suggested_squad") or []
    step = (t.get("path") or [None])[0] or {}
    cap = next((p["web_name"] for p in squad if p.get("is_captain")), None)
    done = t.get("confirmed") or {}
    if done.get("gw") and step.get("gw") and done["gw"] != step["gw"]:
        done = {}  # made for the deadline that just passed: already the squad, not this GW's move
    swaps = lambda s: ", ".join(f"{o['web_name']} → {i['web_name']}" for o, i in zip(s["out"], s["in"]))  # noqa: E731
    if step.get("num"):
        text = ("Done: " + swaps(done) + " · then " if done.get("in") else "") + swaps(step)
        text += f" (−{step['hits'] * 4})" if step.get("hits") else ""
    elif done.get("in"):
        text = "Done: " + swaps(done) + " · no more transfers"
    else:
        text = "No transfer: roll it"
    if step.get("chip"):
        text += f" · play {step['chip']}"
    if cap:
        text += f" · captain {cap}"
    return text


def deadline(sb, key: str) -> None:
    nd = _next_deadline(sb)
    if not nd:
        return
    gw, dl = nd
    left = dl - datetime.now(timezone.utc)
    if left.total_seconds() > DEADLINE_WINDOW_H * 3600:
        print(f"  notify: GW{gw} deadline is {left} away — reminders not due yet")
        return
    h, m = int(left.total_seconds() // 3600), int(left.total_seconds() % 3600 // 60)
    ref = f"gw{gw}"
    for uid, subs in _subs(sb, "deadline").items():
        if ref in _logged(sb, uid, "deadline"):
            continue
        now_plan = _plan(sb, uid) or "Check your team before the deadline"
        plan = now_plan
        change = _plan_change(sb, uid, gw) if has_access(sb, uid) else None
        if change:
            plan = "Your plan changed. " + " · ".join(change[2]["why"][:1] + change[0]) + f"\nNow: {plan}"
        detail = {"deadline": dl.isoformat(), "plan": now_plan, **(change[2] if change else {})}
        n = _notify(sb, uid, subs, "deadline", {"title": f"GW{gw} deadline in {h}h {m:02d}m", "body": plan[:300], "url": "/team",
                                                "tag": f"deadline-{gw}"}, key, detail, gw)
        _log(sb, uid, "deadline", [ref], sent=n > 0)
        if change:
            _log(sb, uid, "plan", [change[1]], sent=n > 0)
        print(f"  notify: deadline GW{gw} → {uid[:8]} ({n} device(s))")


def plan_sig(gw: int, state: dict) -> str:
    """What the plan asks for this GW, as one string (same format as the website's lib/this-week.ts planSig)."""
    ids = [",".join(str(i) for i in state[k]) for k in ("in", "out")]
    return f"{gw}|{ids[0]}|{ids[1]}|{state['chip'] or ''}|{state['cap'] or ''}"


def confirm(sb, key: str) -> None:
    """In the last hour: "Have you made your changes in FPL?", until the user says so (see the module docstring)."""
    nd = _next_deadline(sb)
    if not nd:
        return
    gw, dl = nd
    left = (dl - datetime.now(timezone.utc)).total_seconds() / 60
    if left > CONFIRM_MIN[0]:
        return
    stage = 2 if left <= CONFIRM_MIN[1] else 1
    ref = f"gw{gw}-{stage}"
    for uid, subs in _subs(sb, "deadline").items():
        cur = _plan_state(sb, uid)
        if not cur or ref in _logged(sb, uid, "confirm"):
            continue
        sig = plan_sig(gw, cur[0])
        done = (sb.auth.admin.get_user_by_id(uid).user.user_metadata or {}).get("fpl_done") or ""
        if done == sig:
            continue
        title = (f"Your GW{gw} plan changed after you confirmed" if done.startswith(f"{gw}|") else
                 f"Last call: GW{gw} closes in {int(left)} min" if stage == 2 else f"Have you made your GW{gw} changes in FPL?")
        body = f"{int(left)} min left. {_plan(sb, uid)}"
        detail = {"deadline": dl.isoformat(), "plan": _plan(sb, uid), "confirmed": done or None,
                  "about": "The plan for this GW isn't marked as done in FPL yet" if not done.startswith(f"{gw}|") else
                  "The plan changed after you marked your changes as done in FPL"}
        n = _notify(sb, uid, subs, "confirm", {"title": title, "body": body[:300], "url": "/team#fpl-done", "tag": f"confirm-{ref}", "sig": sig},
                    key, detail, gw, ttl=max(60, int(left * 60)), open_log=False)
        _log(sb, uid, "confirm", [ref], sent=n > 0)
        print(f"  notify: confirm GW{gw} → {uid[:8]} ({n} device(s), {int(left)} min left)")


def _plan_state(sb, uid: str) -> tuple[dict, dict[int, dict]] | None:
    """What the saved plan tells the user to do this GW, as ids (kept in push_log to compare with the next run), and
    the plan's players for this GW by id. None without a plan."""
    run = sb.table("optimizer_runs").select("gw, suggested_squad, transfers").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    if not run:
        return None
    t, squad = run[0].get("transfers") or {}, run[0].get("suggested_squad") or []
    step = (t.get("path") or [None])[0] or {}
    done = t.get("confirmed") or {}  # moves already made in FPL this GW (optimize._confirmed): part of this GW's plan
    own = set(t.get("based_on") or [])  # the squad as FPL shows it (before any confirmed moves)
    if done.get("gw") and step.get("gw") and done["gw"] != step["gw"]:
        # Made for the deadline that just passed, before the sync caught up: part of the squad, not this GW's moves.
        own = (own - {p["fpl_id"] for p in done.get("out") or []}) | {p["fpl_id"] for p in done.get("in") or []}
        done = {}
    state = {
        "own": sorted(own),
        "in": sorted(p["fpl_id"] for p in (done.get("in") or []) + (step.get("in") or [])),
        "out": sorted(p["fpl_id"] for p in (done.get("out") or []) + (step.get("out") or [])),
        "hits": (done.get("hits") or 0) + (step.get("hits") or 0),
        "chip": step.get("chip"),
        "cap": next((p["fpl_id"] for p in squad if p.get("is_captain")), None),
        "xi": sorted(p["fpl_id"] for p in squad if p.get("is_start")),
        "sq": sorted(p["fpl_id"] for p in squad),
    }
    return state, {p["fpl_id"]: p for p in squad}


def plan_diff(old: dict, new: dict, name, xp: dict[int, float]) -> list[str]:
    """What changed between two plans for the same GW, one line each, most important first; [] if nothing the user
    should act on. A line-up swap alone counts only from XI_MARGIN projected points, so near-ties don't alert."""
    lines = []
    if old["chip"] != new["chip"]:
        lines.append(f"Chip: {new['chip'] or 'none'} (was {old['chip'] or 'none'})")
    if old["cap"] != new["cap"]:
        lines.append(f"Captain: {name(new['cap'])} (was {name(old['cap'])})")
    if (old["in"], old["out"], old["hits"]) != (new["in"], new["out"], new["hits"]):
        if new["in"]:
            hit = f" (−{new['hits'] * 4})" if new["hits"] else ""
            lines.append(f"Transfers: {', '.join(map(name, new['out']))} → {', '.join(map(name, new['in']))}{hit}")
        else:
            lines.append("Transfers: none, roll it")
    if old["chip"] == new["chip"] == "Free Hit" and old["sq"] != new["sq"]:
        out, come = [i for i in old["sq"] if i not in new["sq"]], [i for i in new["sq"] if i not in old["sq"]]
        lines.append(f"Free Hit team: {', '.join(map(name, out))} → {', '.join(map(name, come))}")
    elif old["sq"] == new["sq"] and old["xi"] != new["xi"]:
        bench, start = [i for i in old["xi"] if i not in new["xi"]], [i for i in new["xi"] if i not in old["xi"]]
        if lines or sum(xp.get(i, 0) for i in start) - sum(xp.get(i, 0) for i in bench) >= XI_MARGIN:
            lines.append(f"Start {', '.join(map(name, start))}, bench {', '.join(map(name, bench))}")
    return lines


def _plan_change(sb, uid: str, gw: int) -> tuple[list[str], str] | None:
    """(what changed since the plan the user last heard about, the new plan's push_log ref); None when there is
    nothing to tell. The first plan of a GW, and one made after the user's own squad changed, is only recorded."""
    cur = _plan_state(sb, uid)
    if not cur:
        return None
    state, players = cur
    ref = f"gw{gw}#" + json.dumps(state, separators=(",", ":"))
    logs = sb.table("push_log").select("ref").eq("user_id", uid).eq("kind", "plan").like("ref", f"gw{gw}#%") \
        .order("at", desc=True).limit(1).execute().data
    old = json.loads(logs[0]["ref"].split("#", 1)[1]) if logs else None
    if old is None or old["own"] != state["own"]:
        _log(sb, uid, "plan", [ref], sent=False)
        _baseline(sb, uid, gw, state, players)
        return None
    if old != state and _done_sig(sb, uid) == plan_sig(gw, state):
        # The plan now matches what the user confirmed in FPL: nothing new to tell them, only record it.
        _log(sb, uid, "plan", [ref], sent=False)
        _baseline(sb, uid, gw, state, players)
        return None
    if old == state:
        return None
    if old.get("chip") == state.get("chip") == "Wildcard" and not STAGE["min"]:
        # Same Wildcard, a few players different: shown in the app, not pushed (GW20, 2 Jan: five "plan changed" alerts
        # in a morning, each listing 8 moves). The final-hour checks still report it.
        _log(sb, uid, "plan", [ref], sent=False)
        _baseline(sb, uid, gw, state, players)
        return None
    ids = {i for s in (old, state) for k in ("in", "out", "sq") for i in s[k]} | {old["cap"], state["cap"]} - {None}
    names = {r["fpl_id"]: r["web_name"] for r in sb.table("players").select("fpl_id, web_name").in_("fpl_id", list(ids)).execute().data}
    lines = plan_diff(old, state, lambda i: names.get(i, "none"), {i: p.get("xpn") or 0 for i, p in players.items()})
    if not lines:
        return None
    detail = _plan_detail(sb, uid, gw, old, state, players, names, lines)
    return lines, ref, detail


def _done_sig(sb, uid: str) -> str:
    """What the user confirmed they've done in FPL (user_metadata.fpl_done, a plan_sig), or ""."""
    try:
        return (sb.auth.admin.get_user_by_id(uid).user.user_metadata or {}).get("fpl_done") or ""
    except Exception:  # noqa: BLE001 — no auth row (test user)
        return ""


def _horizon(sb, uid: str) -> int:
    run = sb.table("optimizer_runs").select("horizon").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    return int((run[0].get("horizon") if run else None) or 5)


def _xp(sb, ids: set[int], gw: int, h: int) -> dict[int, dict]:
    """Each player's projection now: next GW (xpn) and the plan's horizon total (xph), name, FPL status and news."""
    ids = {i for i in ids if i}
    if not ids:
        return {}
    out = {p["fpl_id"]: {"name": p["web_name"], "xpn": 0.0, "xph": 0.0, "status": p.get("status") or "a",
                         "chance": p.get("chance_of_playing_next_round"), "news": (p.get("news") or "").strip()}
           for p in sb.table("players").select("fpl_id, web_name, status, chance_of_playing_next_round, news")
           .in_("fpl_id", list(ids)).execute().data}
    for r in (sb.table("projections").select("player_id, gw, x_pts").eq("model_version", MODEL_VERSION)
              .in_("player_id", list(ids)).in_("gw", list(range(gw, gw + h))).execute().data):
        if r["player_id"] in out:
            out[r["player_id"]]["xph"] += r["x_pts"] or 0.0
            if r["gw"] == gw:
                out[r["player_id"]]["xpn"] = r["x_pts"] or 0.0
    for v in out.values():
        v["xpn"], v["xph"] = round(v["xpn"], 1), round(v["xph"], 1)
    return out


def _state_ids(state: dict) -> set[int]:
    return set(state["sq"]) | set(state["in"]) | set(state["out"]) | {state["cap"]}


def _baseline(sb, uid: str, gw: int, state: dict, players: dict) -> None:
    """Keep a plan the user wasn't alerted about as the baseline for the next change (notifications, shown=false)."""
    h = _horizon(sb, uid)
    _record(sb, uid, "plan", f"GW{gw} plan recorded", "", {"state": state, "horizon": h, "players": {
        str(k): v for k, v in _xp(sb, _state_ids(state), gw, h).items()}}, "/optimizer", gw, shown=False)


def _last_snapshot(sb, uid: str, gw: int) -> dict:
    """Projections as they were in the last plan-change record for this GW (alerted or baseline), by player id."""
    try:
        rows = (sb.table("notifications").select("detail").eq("user_id", uid).in_("kind", ["plan", "deadline", "final"]).eq("gw", gw)
                .order("created_at", desc=True).limit(5).execute().data)
    except Exception:  # noqa: BLE001 — before migration 0054
        return {}
    # A final-hour push holds its plan change as one of its items.
    details = [d for r in rows for d in [r["detail"] or {}] + [it.get("detail") or {} for it in (r["detail"] or {}).get("items") or [] if it.get("kind") == "plan"]]
    return next((d["players"] for d in details if isinstance(d.get("players"), dict)), {})


def _flag(p: dict) -> str:
    if p.get("status", "a") == "a":
        return ""
    what = f"{p['chance']}% chance" if p.get("chance") is not None else STATUS.get(p["status"], "flagged")
    return f" ({what}{': ' + p['news'] if p.get('news') else ''})"


def _reasons(old: dict, new: dict, now: dict[int, dict], before: dict, h: int, sticky: dict | None) -> list[str]:
    """Why the plan changed, most telling first. Never empty: a change is always explained by projections that moved
    (vs the last record), what the new moves are worth against the old ones on today's numbers, or both."""
    nm = lambda i: now.get(i, {}).get("name", "?")  # noqa: E731
    why = []
    moves_changed = (old["in"], old["out"]) != (new["in"], new["out"])
    # 1. Projections that moved since the plan the user last heard about.
    moved = []
    for i in sorted(set(old["in"]) | set(old["out"]) | set(new["in"]) | set(new["out"]) | {old["cap"], new["cap"]} - {None}):
        b, n = before.get(str(i)), now.get(i)
        if b and n and abs(n["xph"] - b["xph"]) >= 0.5:
            moved.append((abs(n["xph"] - b["xph"]), f"{n['name']}'s projection {b['xph']:.1f} → {n['xph']:.1f} pts over {h} GWs{_flag(n)}"))
    why += [t for _, t in sorted(moved, reverse=True)[:3]]
    # 2. Flags on players the change is about, when not already said.
    for i in set(old["in"]) | set(new["out"]):
        if i in now and _flag(now[i]) and not any(now[i]["name"] + "'s" in w for w in why):
            why.append(f"{now[i]['name']}{_flag(now[i])}")
    # 3. What the new moves are worth against the old ones (the optimizer's own number when it compared them).
    if moves_changed:
        val = lambda st: sum(now.get(i, {}).get("xph", 0) for i in st["in"]) - sum(now.get(i, {}).get("xph", 0) for i in st["out"])  # noqa: E731
        sw = lambda st: ", ".join(f"{nm(o)} → {nm(i)}" for o, i in zip(st["out"], st["in"])) or "no transfer"  # noqa: E731
        if old.get("chip") != new.get("chip"):
            # A chip change re-plans the whole week: player-by-player sums leave the chip's own value out (GW20, 2 Jan:
            # "Davis → Mfuni is worth -12.2 pts" for a switch to the Wildcard). Say what changed instead.
            why.append(f"Chip this GW: {new.get('chip') or 'none'} instead of {old.get('chip') or 'none'}; the plan with it scores more over the plan's weeks")
        elif sticky and not sticky.get("kept"):
            why.append(f"The new plan scores {sticky['gain']:+.1f} pts more than the old one ({sticky['prev']}) over the plan")
        else:
            d = val(new) - val(old)
            # Only the moves that differ (the moves both plans share cancel out of the value anyway).
            only = lambda a, b: {k: [i for i in a[k] if i not in b[k]] for k in ("in", "out")}  # noqa: E731
            n1, o1 = only(new, old), only(old, new)
            names_ = lambda ids: ", ".join(map(nm, ids)) or "nobody"  # noqa: E731
            if n1["out"] == o1["out"] == []:
                txt = f"buying {names_(n1['in'])} instead of {names_(o1['in'])}"
            else:
                txt = f"{sw(new)} instead of {sw(old)}"
            why.append(f"On today's projections, {txt} is worth {d:+.1f} pts over {h} GWs")
    if old["cap"] != new["cap"] and new["cap"] in now:
        c0 = now.get(old["cap"], {})
        why.append(f"Captain: {nm(new['cap'])} {now[new['cap']]['xpn']:.1f} vs {c0.get('name', '?')} {c0.get('xpn', 0):.1f} projected pts this GW")
    return why or ["Projections changed across your squad; the new plan scores more over the plan's weeks"]


def _plan_detail(sb, uid: str, gw: int, old: dict, state: dict, players: dict, names: dict, lines: list[str]) -> dict:
    """The record behind a plan-change notification: what changed, why, and each player's numbers now and before."""
    h = _horizon(sb, uid)
    now = _xp(sb, _state_ids(state) | _state_ids(old), gw, h)
    before = _last_snapshot(sb, uid, gw)
    run = sb.table("optimizer_runs").select("transfers, expected_gain").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    t = (run[0].get("transfers") or {}) if run else {}
    sticky = t.get("sticky") if (old["in"], old["out"]) != (state["in"], state["out"]) else None
    why = _reasons(old, state, now, before, h, sticky)
    return {"changes": lines, "why": why, "horizon": h, "old": old, "state": state, "sticky": sticky,
            "confirmed": bool((t.get("confirmed") or {}).get("in")), "expected_gain": run[0].get("expected_gain") if run else None,
            "players": {str(k): v for k, v in now.items()}, "before": before}


def plan_changes(sb, key: str, user: str | None = None) -> None:
    """Push what changed in a user's plan for the coming GW since they last heard about it; nothing if it's the same."""
    nd = _next_deadline(sb)
    if not nd:
        return
    gw = nd[0]
    for uid, subs in _subs(sb, "deadline").items():
        if (user and uid != user) or not has_access(sb, uid):
            continue
        change = _plan_change(sb, uid, gw)
        if not change:
            continue
        lines, ref, detail = change
        # Reason first: a phone shows about two lines, and the reason is what the user needs.
        body = "Why: " + detail["why"][0] + "\n" + "\n".join(lines)
        n = _notify(sb, uid, subs, "plan", {"title": f"Your GW{gw} plan changed", "body": body[:300], "url": "/optimizer", "tag": f"plan-{gw}"},
                    key, detail, gw)
        _log(sb, uid, "plan", [ref], sent=n > 0)
        print(f"  notify: plan change GW{gw} → {uid[:8]} ({n} device(s)): {' · '.join(lines)}")


def trial_ending(sb, key: str) -> None:
    """Once, about a day before a user's Pro trial ends (migration 0030): what the full plan is worth to them now,
    so the end of the trial shows what Pro does rather than a bare countdown. Skipped for paid Pro."""
    now = datetime.now(timezone.utc)
    soon = (now + timedelta(hours=TRIAL_NOTICE_H)).isoformat()
    try:
        rows = sb.table("billing").select("user_id, trial_until, pro_until").gt("trial_until", now.isoformat()) \
            .lte("trial_until", soon).execute().data
    except Exception:  # noqa: BLE001 — before migration 0030
        return
    subs_by = _subs(sb, "deadline")
    for r in rows:
        uid = r["user_id"]
        if uid not in subs_by or (r.get("pro_until") and r["pro_until"] > now.isoformat()):
            continue
        if _logged(sb, uid, "trial"):
            continue
        run = sb.table("optimizer_runs").select("expected_gain, horizon").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
        gain = run[0].get("expected_gain") if run else None
        h = run[0].get("horizon") if run else None
        body = (f"Your {h}-week plan is worth {gain:+.1f} projected points. Keep it, chips and the Planner with Pro."
                if gain is not None and h else "Keep your full plan, chip timing and the Planner with Pro.")
        n = _notify(sb, uid, subs_by[uid], "trial", {"title": "Your Pro trial ends tomorrow", "body": body, "url": "/pricing", "tag": "trial"}, key,
                    {"trial_until": r["trial_until"], "expected_gain": gain, "horizon": h})
        _log(sb, uid, "trial", ["ending"], sent=n > 0)
        print(f"  notify: trial ending → {uid[:8]} ({n} device(s))")


def email_deadline(sb) -> None:
    """The deadline reminder by email for users who opted in (profiles.email_digest), once per GW."""
    api_key, sender = _clean(os.environ.get("RESEND_API_KEY")), _clean(os.environ.get("EMAIL_FROM"))
    if not api_key or not sender:
        print("  notify: RESEND_API_KEY / EMAIL_FROM not set — email skipped")
        return
    nd = _next_deadline(sb)
    if not nd:
        return
    gw, dl = nd
    left = dl - datetime.now(timezone.utc)
    if left.total_seconds() > DEADLINE_WINDOW_H * 3600:
        return
    try:
        users = db.fetch_all(lambda: sb.table("profiles").select("id").eq("email_digest", True), "id")
    except Exception:  # noqa: BLE001 — migration 0025 not applied yet
        print("  notify: profiles.email_digest missing (migration 0025) — email skipped")
        return
    h, m = int(left.total_seconds() // 3600), int(left.total_seconds() % 3600 // 60)
    ref = f"gw{gw}"
    for u in users:
        uid = u["id"]
        if ref in _logged(sb, uid, "email"):
            continue
        try:
            email = sb.auth.admin.get_user_by_id(uid).user.email
        except Exception:  # noqa: BLE001
            email = None
        if not email:
            continue
        plan = _plan(sb, uid) or "Check your team before the deadline"
        html = (
            f"<div style='font-family:system-ui,sans-serif;max-width:520px'>"
            f"<img src='{SUBJECT}/icon-192.png' width='48' height='48' alt='Point Taken' style='border-radius:10px;margin-bottom:12px'>"
            f"<h2 style='margin:0 0 8px'>GW{gw} deadline in {h}h {m:02d}m</h2>"
            f"<p style='font-size:16px;margin:0 0 16px'>{_esc(plan)}</p>"
            f"<p><a href='{APP_URL}/team' style='background:#22d3ee;color:#0a1024;padding:10px 16px;border-radius:6px;"
            f"text-decoration:none;font-weight:600'>Review your team</a></p>"
            f"<p style='color:#64748b;font-size:12px;margin-top:24px'>You get this because you turned on email reminders. "
            f"<a href='{APP_URL}/settings'>Turn them off in Settings</a>.</p></div>"
        )
        try:
            r = httpx.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {api_key}"}, timeout=20,
                           json={"from": sender, "to": [email], "subject": f"GW{gw} deadline: {plan}"[:120], "html": html})
            ok = r.status_code < 300
        except httpx.HTTPError:
            ok = False
        _log(sb, uid, "email", [ref], sent=ok)
        print(f"  notify: email GW{gw} → {uid[:8]} ({'sent' if ok else 'failed'})")


def _esc(t: str) -> str:
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _flag_ref(p: dict) -> str:
    return f"{p['fpl_id']}:{p.get('status') or 'a'}:{p.get('chance_of_playing_next_round')}"


def _news_url(ids) -> str:
    """Where tapping a news alert goes: that player's news, or the News tab when it covers several."""
    ids = set(ids)
    return f"/news?player={ids.pop()}" if len(ids) == 1 else "/news"


def injuries(sb, key: str) -> None:
    """FPL status changes for watched players (see the module docstring)."""
    for uid, subs in _subs(sb, "injuries").items():
        watch = watch_list(sb, uid)
        if not watch:
            continue
        players = sb.table("players").select(
            "fpl_id, web_name, status, chance_of_playing_next_round, news, team:teams(short_name)").in_("fpl_id", list(watch)).execute().data
        logs = db.fetch_all(lambda: sb.table("push_log").select("ref, at").eq("user_id", uid).eq("kind", "flag"), "at", "ref")
        if not logs:
            # First run for this user: record today's flags as the starting point, send nothing.
            refs = [_flag_ref(p) for p in players if (p.get("status") or "a") != "a"]
            _log(sb, uid, "flag", refs or ["start"], sent=False)
            continue
        last: dict[int, str] = {}  # each player's latest logged status (logs are oldest first)
        for r in logs:
            pid = r["ref"].split(":")[0]
            if pid.isdigit():
                last[int(pid)] = r["ref"]
        changed = []
        for p in players:
            ref, prev = _flag_ref(p), last.get(p["fpl_id"])
            flagged = (p.get("status") or "a") != "a"
            # Newly flagged / a new chance, or available again after a logged flag.
            if ref != prev and (flagged or (prev is not None and prev.split(":")[1] != "a")):
                changed.append(p)
        if not changed:
            continue
        lines = []
        for p in changed:
            chance = p.get("chance_of_playing_next_round")
            if (p.get("status") or "a") == "a":
                what = "available again"
            else:
                what = f"{chance}% chance" if chance is not None else STATUS.get(p["status"], "flagged")
            news = (p.get("news") or "").strip()
            team = (p.get("team") or {}).get("short_name", "")
            lines.append(f"{p['web_name']} ({team}, {watch[p['fpl_id']]}): {what}" + (f". {news}" if news and what != "available again" else ""))
        one = changed[0]
        if len(changed) > 1:
            title = f"{len(changed)} player updates"
        elif (one.get("status") or "a") == "a":
            title = f"{one['web_name']} available again"
        else:
            title = f"{one['web_name']} flagged"
        detail = {"players": [{"id": p["fpl_id"], "name": p["web_name"], "team": (p.get("team") or {}).get("short_name", ""),
                               "why_watched": watch[p["fpl_id"]], "status": p.get("status") or "a",
                               "chance": p.get("chance_of_playing_next_round"), "news": (p.get("news") or "").strip(),
                               "was": last.get(p["fpl_id"])} for p in changed], "lines": lines}
        n = _notify(sb, uid, subs, "flag", {"title": title, "body": "\n".join(lines)[:300], "url": _news_url(p["fpl_id"] for p in changed),
                                            "tag": "injuries"}, key, detail)
        _log(sb, uid, "flag", [_flag_ref(p) for p in changed], sent=n > 0)
        print(f"  notify: {len(changed)} status change(s) → {uid[:8]} ({n} device(s))")


NEWS_DAYS = 3
NEWS_PUSH_MIN_XPTS = 0.5  # an article is pushed only when it moved his next-GW projection by at least this much


def _moved(r: dict) -> bool:
    """True when this article's before/after next-GW projection differs by NEWS_PUSH_MIN_XPTS or more."""
    if r.get("xp_before") is None or r.get("xp_after") is None:
        return False
    return abs(float(r["xp_after"]) - float(r["xp_before"])) >= NEWS_PUSH_MIN_XPTS


def news(sb, key: str) -> None:
    """New articles in the news feed (articles.py) about watched players, each with what that article reports."""
    since = (datetime.now(timezone.utc) - timedelta(days=NEWS_DAYS)).isoformat()
    for uid, subs in _subs(sb, "injuries").items():
        watch = watch_list(sb, uid)
        if not watch:
            continue
        # detail = the article's headline; items from before 2026-12-19 have none and were alerted at the time.
        rows = sb.table("player_news").select("player_id, url, title, xp_before, xp_after, players(web_name)").eq("kind", "article") \
            .not_.is_("detail", "null").in_("player_id", list(watch)).gte("at", since).order("at", desc=True).execute().data
        refs = {f"news:{r['url']}": r for r in rows if r.get("url")}
        seen = _logged(sb, uid, "news")
        if not seen:
            _log(sb, uid, "news", list(refs) or ["start"], sent=False)
            continue
        # Only articles that moved his next-GW projection: most change nothing ("4.6 -> 4.6") and pushing them
        # taught users to ignore alerts. Availability changes are pushed by injuries() (kind 'flag').
        # xp_after is filled by the next model run, so an article waits (unlogged) until then and is then
        # pushed or skipped; one still waiting after NEWS_DAYS drops out of the window.
        new = [r for ref, r in refs.items() if ref not in seen and _moved(r)]
        if not new:
            continue
        lines = [f"{(r.get('players') or {}).get('web_name', '')} ({watch[r['player_id']]}): {r['title']}" for r in new]
        name = (new[0].get("players") or {}).get("web_name", "")
        title = f"News: {name}" if len(new) == 1 else f"News on {len(new)} of your players"
        detail = {"articles": [{"id": r["player_id"], "name": (r.get("players") or {}).get("web_name", ""), "why_watched": watch[r["player_id"]],
                                "title": r["title"], "url": r["url"], "xp_before": r.get("xp_before"), "xp_after": r.get("xp_after")} for r in new],
                  "lines": lines}
        n = _notify(sb, uid, subs, "news", {"title": title, "body": "\n".join(lines)[:300], "url": _news_url(r["player_id"] for r in new),
                                            "tag": "news"}, key, detail)
        _log(sb, uid, "news", [f"news:{r['url']}" for r in new], sent=n > 0)
        print(f"  notify: {len(new)} news item(s) → {uid[:8]} ({n} device(s))")


def lineups_alert(sb, key: str) -> None:
    """Players in the user's squad (after moves done in FPL) or bought by this GW's plan who are left out of their
    club's predicted XI (lineups.py, predicted_lineups), once per player per GW. Run after each line-up read."""
    nd = _next_deadline(sb)
    if not nd:
        return
    gw = nd[0]
    rows = db.fetch_all(lambda: sb.table("predicted_lineups").select("player_id, predicted, source, url").eq("gw", gw), "player_id")
    left_out = {r["player_id"]: r for r in rows if not r["predicted"]}
    if not left_out:
        return
    for uid, subs in _subs(sb, "injuries").items():
        watch = {i: w for i, w in watch_list(sb, uid).items() if w == "your squad" or w == f"plan buys GW{gw}"}
        seen = _logged(sb, uid, "lineup")
        hit = [i for i in watch if i in left_out and f"gw{gw}:{i}" not in seen]
        if not hit:
            continue
        names = {p["fpl_id"]: p["web_name"] for p in sb.table("players").select("fpl_id, web_name").in_("fpl_id", hit).execute().data}
        lines = [f"{names.get(i, i)} ({watch[i]}): not in the predicted XI" + (f" ({left_out[i]['source']})" if left_out[i].get("source") else "")
                 for i in hit]
        title = f"{names.get(hit[0], '')} not in predicted line-ups" if len(hit) == 1 else f"{len(hit)} of your players not in predicted line-ups"
        detail = {"players": [{"id": i, "name": names.get(i, str(i)), "team": "", "why_watched": watch[i], "status": "a", "chance": None,
                               "news": "Not in the predicted XI" + (f" ({left_out[i]['source']})" if left_out[i].get("source") else ""),
                               "url": left_out[i].get("url")} for i in hit], "lines": lines}
        n = _notify(sb, uid, subs, "lineup", {"title": title, "body": "\n".join(lines)[:300], "url": "/team", "tag": f"lineup-{gw}"}, key, detail, gw)
        _log(sb, uid, "lineup", [f"gw{gw}:{i}" for i in hit], sent=n > 0)
        print(f"  notify: {len(hit)} line-up omission(s) → {uid[:8]} ({n} device(s))")


def flush_stage(sb, key: str) -> None:
    """One push per user for this final-hour stage, only when something changed: every held alert's headline, the
    plan change's reason first. If the plan isn't marked done in FPL yet, it asks for that too and stands in for the
    "made your changes?" prompt of the same window (push_log kind confirm), so it's one push, not two."""
    m = STAGE["min"]
    nd = _next_deadline(sb)
    order = {"plan": 0, "lineup": 1, "flag": 2}
    for uid, h in STAGE["held"].items():
        items = sorted(h["items"], key=lambda it: order.get(it["kind"], 9))
        gw = next((it["gw"] for it in items if it["gw"]), nd[0] if nd else None)
        lines = []
        for it in items:
            why = (it["detail"].get("why") or [None])[0] if it["kind"] == "plan" else None
            lines.append(it["title"] + (f": {why}" if why else ""))
        cur = _plan_state(sb, uid)
        undone = bool(cur and gw and _done_sig(sb, uid) != plan_sig(gw, cur[0]))
        plan = _plan(sb, uid)
        body = "\n".join(lines) + (f"\nPlan now: {plan}" if plan else "") + ("\nThen mark it done in FPL." if undone else "")
        title = f"{m} min to deadline: " + (items[0]["title"] if len(items) == 1 else f"{len(items)} updates for your team")
        url = "/optimizer" if any(it["kind"] == "plan" for it in items) else "/team"
        detail = {"stage": m, "items": items, "plan": plan}
        STAGE["min"] = None  # send for real
        n = _notify(sb, uid, h["subs"], "final", {"title": title, "body": body[:300], "url": url, "tag": f"final-{gw}"}, key, detail, gw)
        STAGE["min"] = m
        if undone and gw:
            _log(sb, uid, "confirm", [f"gw{gw}-{2 if m <= CONFIRM_MIN[1] else 1}"], sent=n > 0)
        print(f"  notify: final-hour T-{m} → {uid[:8]} ({n} device(s)): {' · '.join(lines)}")
    STAGE["held"] = {}


def main() -> None:
    parser = argparse.ArgumentParser(description="Push notifications: deadline reminders, player status and news alerts.")
    parser.add_argument("--deadline", action="store_true")
    parser.add_argument("--injuries", action="store_true")
    parser.add_argument("--plan-changes", action="store_true")
    parser.add_argument("--news", action="store_true")
    parser.add_argument("--lineups", action="store_true")
    parser.add_argument("--stage", type=int, help="final-hour checkpoint (minutes before the deadline): one merged push")
    parser.add_argument("--user", help="with --plan-changes: only this user (on-demand optimize)")
    args = parser.parse_args()
    load_dotenv()
    sb = db.get_client()
    if args.deadline:
        email_deadline(sb)  # independent of push keys
    key = _clean(os.environ.get("VAPID_PRIVATE_KEY"))
    if not key:
        print("notify: VAPID_PRIVATE_KEY not set — push skipped")
        if args.injuries or args.news:
            newsfeed.link(sb)
        return
    if args.stage:
        STAGE["min"] = args.stage
    if args.deadline:
        deadline(sb, key)
    if args.injuries:
        injuries(sb, key)
    if args.news:
        news(sb, key)
    if args.lineups:
        lineups_alert(sb, key)
    if args.plan_changes:
        plan_changes(sb, key, args.user or None)
        if not args.user and not args.stage:
            trial_ending(sb, key)
    if args.stage:
        flush_stage(sb, key)
    if args.injuries or args.news:
        newsfeed.link(sb)  # every alert, and other news on watched players, into each user's News tab


if __name__ == "__main__":
    main()
