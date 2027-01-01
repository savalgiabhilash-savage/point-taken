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

Who gets what: push_subscriptions (one row per device, with the user's choices); what was sent: push_log.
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
from .optimize import has_access

SUBJECT = "https://pointtakenfpl.com"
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
    msgs = [{"to": s["endpoint"][5:], "title": payload["title"], "body": payload["body"], "sound": "default",
             "data": {"url": payload.get("url", "/team")}} for s in subs]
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
        plan = _plan(sb, uid) or "Check your team before the deadline"
        change = _plan_change(sb, uid, gw) if has_access(sb, uid) else None
        if change:
            plan = "Your plan changed. " + " · ".join(change[0]) + f"\nNow: {plan}"
        n = _send(sb, subs, {"title": f"GW{gw} deadline in {h}h {m:02d}m", "body": plan[:300], "url": "/team", "tag": f"deadline-{gw}"}, key)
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
        n = _send(sb, subs, {"title": title, "body": body[:300], "url": "/team#fpl-done", "tag": f"confirm-{ref}", "sig": sig}, key,
                  ttl=max(60, int(left * 60)))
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
    state = {
        "own": sorted(t.get("based_on") or []),  # the squad as FPL shows it (before any confirmed moves)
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
        return None
    if old != state and _done_sig(sb, uid) == plan_sig(gw, state):
        # The plan now matches what the user confirmed in FPL: nothing new to tell them, only record it.
        _log(sb, uid, "plan", [ref], sent=False)
        return None
    if old == state:
        return None
    ids = {i for s in (old, state) for k in ("in", "out", "sq") for i in s[k]} | {old["cap"], state["cap"]} - {None}
    names = {r["fpl_id"]: r["web_name"] for r in sb.table("players").select("fpl_id, web_name").in_("fpl_id", list(ids)).execute().data}
    lines = plan_diff(old, state, lambda i: names.get(i, "none"), {i: p.get("xpn") or 0 for i, p in players.items()})
    if lines and (old["in"], old["out"]) != (state["in"], state["out"]):
        why = _why(sb, uid)
        if why:
            lines.append(why)
    return (lines, ref) if lines else None


def _done_sig(sb, uid: str) -> str:
    """What the user confirmed they've done in FPL (user_metadata.fpl_done, a plan_sig), or ""."""
    try:
        return (sb.auth.admin.get_user_by_id(uid).user.user_metadata or {}).get("fpl_done") or ""
    except Exception:  # noqa: BLE001 — no auth row (test user)
        return ""


def _why(sb, uid: str) -> str | None:
    """Why this GW's transfers changed, from the plan's sticky record (optimize._prev_week0): whose projection moved
    and what the new moves are worth over the old ones. A plan only changes by at least optimize.STICKY_MARGIN."""
    run = sb.table("optimizer_runs").select("transfers").eq("user_id", uid).order("created_at", desc=True).limit(1).execute().data
    st = ((run[0].get("transfers") or {}) if run else {}).get("sticky") or {}
    if not st or st.get("kept"):
        return None
    moved = ", ".join(f"{m['name']} {m['was']:.1f} → {m['now']:.1f} xPts" for m in st.get("moved") or [])
    return "Why: " + (moved + " since the last plan; " if moved else "") + f"worth +{st['gain']:.1f} pts over {st['prev']}"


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
        lines, ref = change
        n = _send(sb, subs, {"title": f"Your GW{gw} plan changed", "body": "\n".join(lines)[:300], "url": "/optimizer", "tag": f"plan-{gw}"}, key)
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
        n = _send(sb, subs_by[uid], {"title": "Your Pro trial ends tomorrow", "body": body, "url": "/pricing", "tag": "trial"}, key)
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
            f"<p><a href='{SUBJECT}/team' style='background:#22d3ee;color:#0a1024;padding:10px 16px;border-radius:6px;"
            f"text-decoration:none;font-weight:600'>Review your team</a></p>"
            f"<p style='color:#64748b;font-size:12px;margin-top:24px'>You get this because you turned on email reminders. "
            f"<a href='{SUBJECT}/settings'>Turn them off in Settings</a>.</p></div>"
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
        n = _send(sb, subs, {"title": title, "body": "\n".join(lines)[:300], "url": _news_url(p["fpl_id"] for p in changed), "tag": "injuries"}, key)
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
        n = _send(sb, subs, {"title": title, "body": "\n".join(lines)[:300], "url": _news_url(r["player_id"] for r in new), "tag": "news"}, key)
        _log(sb, uid, "news", [f"news:{r['url']}" for r in new], sent=n > 0)
        print(f"  notify: {len(new)} news item(s) → {uid[:8]} ({n} device(s))")


def main() -> None:
    parser = argparse.ArgumentParser(description="Push notifications: deadline reminders, player status and news alerts.")
    parser.add_argument("--deadline", action="store_true")
    parser.add_argument("--injuries", action="store_true")
    parser.add_argument("--plan-changes", action="store_true")
    parser.add_argument("--news", action="store_true")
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
    if args.deadline:
        deadline(sb, key)
    if args.injuries:
        injuries(sb, key)
    if args.news:
        news(sb, key)
    if args.injuries or args.news:
        newsfeed.link(sb)  # every alert, and other news on watched players, into each user's News tab
    if args.plan_changes:
        plan_changes(sb, key, args.user or None)
        if not args.user:
            trial_ending(sb, key)


if __name__ == "__main__":
    main()
