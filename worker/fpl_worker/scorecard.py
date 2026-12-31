"""Prediction scorecard: are we learning from our own predictions? (migration 0047, shown in the Control room)

Every finished gameweek, the pre-deadline snapshot in prediction_log is compared with what happened:
  1. Accuracy: RMSE, MAE and bias (predicted ÷ actual points) per GW, plus the same RMSE with the accuracy
     corrections divided out ("raw"), so we can see whether calibration helped that week.
  2. Where the error comes from: each player's points split into parts (appearance, goals, assists, clean sheet,
     saves, DefCon, bonus, deductions) from FPL's own breakdown (event/live "explain"), against the predicted
     parts logged with the snapshot (from GW16, when the log started keeping them). The part with the biggest
     share of squared error is the first place to look for the next hypothesis.
  3. Minutes: expected minutes against minutes played (the "minutes first" principle, checked).
  4. Decisions: what the top 20 predicted players and the top pick (the captain call) actually scored.
  5. The live learners, out of sample: each learned weight is re-fitted walk-forward (only GWs before g) and its
     error on GW g compared with not applying it (weight 0). A learner that is worse than 0 for 4 GWs in a row
     is flagged "consider switching off" (advisory: nothing is switched automatically).
  6. Surprise audit (2026-12-27): the 10 players furthest off (actual - predicted) and the teams whose goals or
     clean sheet we missed most, each player labelled with a cause, so the next hypothesis comes from the misses:
       minutes      played 0 when expected 45+, or 60+ when expected under 30
       chances      his match xG/xA (FPL) was 2+ points of returns away from what we predicted: we misjudged his
                    involvement (a missing factor: form, role, team phase)
       finishing    returns 3+ points away from his own match xG/xA: luck, not the model
       clean sheet / bonus / defcon / saves / deductions   the part that differed most (from GW16, when the log
                    kept predicted parts; before that, the actual part that scored most)
     Teams: predicted goals (sum of the players' predicted goals) against goals scored, and the keeper's clean
     sheet chance against the result. The season adds up causes (cause_share).
  7. Log health: finished GWs with no snapshot ("missing"), and snapshots whose player ids don't match this
     season's or whose total is far off ("invalid": GW1 2026/27 came from a pre-season run on 9 Aug that predicted
     17% of the points scored). Invalid and missing GWs are left out of every number.
Results are judged on actual points only, never on FPL's expected points.

    python -m fpl_worker.scorecard            # print, no writes
    python -m fpl_worker.scorecard --write    # store in the scorecard table
"""

from __future__ import annotations

import argparse
import math
from collections import defaultdict
from datetime import datetime, timezone

from dotenv import load_dotenv

from . import db
from .fpl_client import FplClient

POS = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}
ID_MATCH_MIN = 0.9   # below this share of logged positions matching FPL's, the snapshot used other ids
BIAS_OK = (0.5, 2.0)  # predicted ÷ actual outside this = a broken snapshot (GW1 2026/27: 0.17, a pre-season run
                      # from 9 Aug, before the minutes fix, that gave most players almost no minutes)
OFF_STREAK = 4       # a learner worse than weight 0 this many scored GWs in a row is flagged
# FPL's breakdown identifiers -> our parts (anything else, e.g. goals conceded or cards, is a deduction).
PART_OF = {"minutes": "appearance", "goals_scored": "goals", "assists": "assists", "clean_sheets": "clean_sheet",
           "saves": "saves", "penalties_saved": "saves", "defensive_contribution": "defcon", "bonus": "bonus"}
PRED_PART = {"appearance": "x_appearance_pts", "goals": "x_goals_pts", "assists": "x_assist_pts",
             "clean_sheet": "x_cs_pts", "saves": "x_saves_pts", "defcon": "x_defcon_pts", "bonus": "x_bonus_pts",
             "deductions": "x_deductions_pts"}
# Keep in step with predict.py (the learners' own settings; predict.py itself needs the solver to import).
FACTOR_EVIDENCE_GWS = 1
GRID = [i / 10 for i in range(0, 16)]
NEWS_PRIOR, NEWS_PRIOR_N = 1.0, 30
FACTOR_STARTED = {"return", "lineup", "lineup_out"}   # factors that predict a start (clamped to 0..1), the rest goal counts
GOAL_PTS = {"GK": 10, "DEF": 6, "MID": 5, "FWD": 4}  # FPL 2025/26+ scoring (model.GOAL_PTS)
ASSIST_PTS, CS_PTS = 3, {"GK": 4, "DEF": 4}
SURPRISE_N = 10


def _live_stats(live: dict) -> dict[int, dict]:
    return {e["id"]: e.get("stats") or {} for e in live.get("elements", [])}


def surprises(rows: list[dict], live: dict, meta: dict[int, dict]) -> dict:
    """The week's biggest misses, players and teams, each player with a cause (see the module notes)."""
    stats, parts = _live_stats(live), _actual_parts(live)
    out = []
    for r in sorted(rows, key=lambda r: (-abs(float(r["actual_pts"] or 0) - float(r["predicted_xp"] or 0)), r["player_id"]))[:SURPRISE_N]:
        pid, pos = r["player_id"], r["position"]
        p, a = float(r["predicted_xp"] or 0), float(r["actual_pts"] or 0)
        st, ap, lab = stats.get(pid, {}), parts.get(pid, {}), r.get("lab") or {}
        mins, exp = float(r["minutes"] or 0), r.get("exp_minutes")
        ret = float(ap.get("goals", 0)) + float(ap.get("assists", 0))
        chances = float(st.get("expected_goals") or 0) * GOAL_PTS[pos] + float(st.get("expected_assists") or 0) * ASSIST_PTS
        pred_ret = float(lab.get("x_goals_pts") or 0) + float(lab.get("x_assist_pts") or 0) if "x_goals_pts" in lab else None
        detail = ""
        if exp is not None and ((mins == 0 and float(exp) >= 45) or (mins >= 60 and float(exp) < 30)):
            cause, detail = "minutes", f"{mins:.0f} min, expected {float(exp):.0f}"
        else:
            if "x_appearance_pts" in lab:
                delta = {part: float(ap.get(part, 0)) - float(lab.get(key) or 0) for part, key in PRED_PART.items()}
            else:  # no predicted parts logged: the part that scored (or, for a blank, returns)
                delta = {part: float(ap.get(part, 0)) for part in PRED_PART}
                if a < p:
                    delta = {"goals": -1.0}
            att = delta.get("goals", 0) + delta.get("assists", 0)
            other = max((k for k in delta if k not in ("goals", "assists", "appearance")), key=lambda k: abs(delta[k]), default=None)
            if other and abs(delta[other]) > abs(att):
                cause = other.replace("_", " ")
            elif pred_ret is not None and abs(chances - pred_ret) >= 2:
                cause, detail = "chances", f"match xG/xA worth {chances:.1f} pts of returns, we expected {pred_ret:.1f}"
            elif abs(ret - chances) >= 3:
                cause, detail = "finishing", f"returns {ret:.0f} pts from chances worth {chances:.1f}"
            else:
                cause = "chances" if pred_ret is None else "returns"
        m = meta.get(pid, {})
        out.append({"player_id": pid, "name": m.get("name"), "team": m.get("team"), "position": pos, "pred": round(p, 2),
                    "actual": a, "minutes": mins, "cause": cause, "detail": detail})
    # Teams: predicted goals (players' predicted goals; x_goals_pts / goal points) against goals scored, and the
    # clean sheet chance of the keeper expected to play most.
    team_pred, team_goals, team_cs, team_csp = defaultdict(float), defaultdict(float), {}, {}
    keeper_min: dict[str, float] = {}
    for r in rows:
        t, lab = meta.get(r["player_id"], {}).get("team"), r.get("lab") or {}
        if not t:
            continue
        st = stats.get(r["player_id"], {})
        team_goals[t] += float(st.get("goals_scored") or 0)
        if "x_goals_pts" in lab:
            team_pred[t] += float(lab.get("x_goals_pts") or 0) / GOAL_PTS[r["position"]]
        if r["position"] == "GK" and "x_cs_pts" in lab and float(r.get("exp_minutes") or 0) > keeper_min.get(t, -1):
            keeper_min[t] = float(r.get("exp_minutes") or 0)
            team_csp[t] = float(lab.get("x_cs_pts") or 0) / CS_PTS["GK"]
        if r["position"] == "GK" and float(r["minutes"] or 0) >= 60:
            team_cs[t] = bool(st.get("clean_sheets"))
    teams = [{"team": t, "pred_goals": round(team_pred[t], 2), "goals": int(team_goals[t]),
              "cs_chance": round(team_csp[t], 2) if t in team_csp else None, "clean_sheet": team_cs.get(t)}
             for t in team_pred]
    teams.sort(key=lambda x: -abs(x["goals"] - x["pred_goals"]))
    causes: dict[str, int] = defaultdict(int)
    for x in out:
        causes[x["cause"]] += 1
    return {"players": out, "teams": teams[:6], "causes": dict(causes)}


def _rmse(errs: list[float]) -> float | None:
    return round(math.sqrt(sum(e * e for e in errs) / len(errs)), 4) if errs else None


def _actual_parts(live: dict) -> dict[int, dict[str, float]]:
    out: dict[int, dict[str, float]] = {}
    for e in live.get("elements", []):
        parts: dict[str, float] = defaultdict(float)
        for fx in e.get("explain") or []:
            for s in fx.get("stats") or []:
                parts[PART_OF.get(s["identifier"], "deductions")] += s.get("points") or 0
        out[e["id"]] = dict(parts)
    return out


def gw_card(gw: int, rows: list[dict], positions: dict[int, str], live: dict, meta: dict[int, dict] | None = None) -> dict:
    """One finished GW's scorecard from its scored snapshot rows."""
    if not rows:
        return {"gw": gw, "status": "missing"}
    match = sum(1 for r in rows if positions.get(r["player_id"]) == r["position"]) / len(rows)
    if match < ID_MATCH_MIN:
        return {"gw": gw, "status": "invalid", "reason": "player ids", "n": len(rows), "id_match": round(match, 3)}
    tp, ta = sum(float(r["predicted_xp"] or 0) for r in rows), sum(float(r["actual_pts"] or 0) for r in rows)
    if ta and not BIAS_OK[0] <= tp / ta <= BIAS_OK[1]:
        return {"gw": gw, "status": "invalid", "reason": "total far off", "n": len(rows), "bias": round(tp / ta, 3)}
    errs, raw, pred, act = [], [], 0.0, 0.0
    by_pos: dict[str, list] = defaultdict(list)
    calibrated = False
    for r in rows:
        p, a = float(r["predicted_xp"] or 0), float(r["actual_pts"] or 0)
        m = float(r.get("pos_mult") or 1) * float(r.get("level_mult") or 1)
        calibrated |= abs(m - 1) > 1e-6
        errs.append(p - a)
        raw.append(p / m - a)
        by_pos[r["position"]].append((p, a))
        pred += p
        act += a
    card: dict = {
        "gw": gw, "status": "ok", "n": len(rows), "rmse": _rmse(errs), "rmse_raw": _rmse(raw) if calibrated else None,
        "mae": round(sum(abs(e) for e in errs) / len(errs), 4), "bias": round(pred / act, 3) if act else None,
        "pos": {k: {"n": len(v), "rmse": _rmse([p - a for p, a in v]),
                    "bias": round(sum(p for p, _ in v) / max(sum(a for _, a in v), 1e-9), 3)} for k, v in by_pos.items()},
    }
    # Minutes first: expected vs played (only players with a logged expectation).
    mins = [(float(r["exp_minutes"]), float(r["minutes"] or 0)) for r in rows if r.get("exp_minutes") is not None]
    if mins:
        card["minutes"] = {"n": len(mins), "rmse": _rmse([e - m for e, m in mins]),
                           "bias": round(sum(e for e, _ in mins) / max(sum(m for _, m in mins), 1e-9), 3)}
    # Decisions: the top 20 by prediction and the single top pick (the natural captain).
    top = sorted(rows, key=lambda r: (-(r["predicted_xp"] or 0), r["player_id"]))
    best20 = sorted((float(r["actual_pts"] or 0) for r in rows), reverse=True)[:20]
    card["top20"] = {"avg": round(sum(float(r["actual_pts"] or 0) for r in top[:20]) / 20, 2),
                     "best_possible": round(sum(best20) / 20, 2)}
    card["top_pick"] = {"player_id": top[0]["player_id"], "pred": top[0]["predicted_xp"], "actual": top[0]["actual_pts"]}
    # Where the error comes from: parts, when the snapshot kept them (lab, from GW16).
    actual_parts = _actual_parts(live)
    sq: dict[str, list[float]] = defaultdict(list)
    sums: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for r in rows:
        lab = r.get("lab") or {}
        if "x_appearance_pts" not in lab:
            continue
        ap = actual_parts.get(r["player_id"], {})
        for part, key in PRED_PART.items():
            p, a = float(lab.get(key) or 0), float(ap.get(part, 0))
            sq[part].append(p - a)
            sums[part][0] += p
            sums[part][1] += a
    if sq:
        mse = {k: sum(e * e for e in v) / len(v) for k, v in sq.items()}
        tot = sum(mse.values()) or 1
        card["parts"] = {k: {"rmse": _rmse(sq[k]), "share": round(mse[k] / tot, 3),
                             "pred": round(sums[k][0] / len(sq[k]), 3), "actual": round(sums[k][1] / len(sq[k]), 3)}
                         for k in PRED_PART if k in sq}
    card["surprises"] = surprises(rows, live, meta or {})
    lvc = live_vs_core(rows)
    if lvc:
        card["live_vs_core"] = lvc
    return card


LIVE_GATE_GWS = 4  # R5b: weeks of live-vs-core evidence before the verdict counts


def live_vs_core(rows: list[dict]) -> dict | None:
    """R5b standing gate: the live projection against the core one (same model without the live-only layers: news,
    predicted line-ups, penalty / set-piece takers, scorer and assist odds; model._core_fixture), scored on actual
    points. Same measures as the backtest gates: top-20 average, captain (top pick) points, RMSE. Logged from rules-v10
    (GW19); None for weeks without the core number."""
    have = [r for r in rows if (r.get("lab") or {}).get("core_xp") is not None]
    if len(have) < 0.9 * len(rows):
        return None
    out = {}
    for name, key in (("live", lambda r: float(r["predicted_xp"] or 0)), ("core", lambda r: float(r["lab"]["core_xp"]))):
        top = sorted(have, key=lambda r: (-key(r), r["player_id"]))
        out[name] = {"top20": round(sum(float(r["actual_pts"] or 0) for r in top[:20]) / 20, 2),
                     "captain": float(top[0]["actual_pts"] or 0), "captain_id": top[0]["player_id"],
                     "rmse": _rmse([key(r) - float(r["actual_pts"] or 0) for r in have])}
    return out


def live_vs_core_season(cards: list[dict]) -> dict | None:
    """Season total of the R5b gate. Verdict after LIVE_GATE_GWS weeks: the live layers must beat (or match) the core
    model on top-20 and captain points; if live trails on both, the plan (worker/reports/reliability_plan_*) is to
    switch the live-only layers off (weights to 0) until they earn their place."""
    wk = [c["live_vs_core"] for c in cards if c.get("live_vs_core")]
    if not wk:
        return None
    agg = {k: {"top20": round(sum(w[k]["top20"] for w in wk) / len(wk), 2),
               "captain": round(sum(w[k]["captain"] for w in wk) / len(wk), 2)} for k in ("live", "core")}
    d20, dc = agg["live"]["top20"] - agg["core"]["top20"], agg["live"]["captain"] - agg["core"]["captain"]
    verdict = ("too early" if len(wk) < LIVE_GATE_GWS else "live trails core: switch live layers off" if d20 < 0 and dc < 0
               else "live ahead or level")
    return {"gws": len(wk), **agg, "top20_diff": round(d20, 2), "captain_diff": round(dc, 2), "verdict": verdict}


def _walk_forward(cases: list[dict], err, fit) -> dict:
    """Per GW g: fit on GWs before g, then error on g with that weight vs weight 0. Returns the verdict."""
    gws = sorted({c["gw"] for c in cases})
    steps = []
    for g in gws[1:]:
        train = [c for c in cases if c["gw"] < g]
        test = [c for c in cases if c["gw"] == g]
        w = fit(train, len({c["gw"] for c in train}))
        steps.append({"gw": g, "w": round(w, 3), "err": round(err(test, w), 5), "err0": round(err(test, 0.0), 5)})
    helped = sum(1 for s in steps if s["err"] < s["err0"] - 1e-9)
    worse = sum(1 for s in steps if s["err"] > s["err0"] + 1e-9)
    streak = 0
    for s in reversed(steps):
        if s["err"] > s["err0"] + 1e-9:
            streak += 1
        else:
            break
    verdict = ("consider switching off" if streak >= OFF_STREAK else "helps" if steps and helped >= 0.6 * len(steps)
               and sum(s["err"] for s in steps) < sum(s["err0"] for s in steps) else "no clear effect")
    return {"gws": len(steps), "helped": helped, "worse": worse, "verdict": verdict, "steps": steps}


def learners(sb, cards: list[dict]) -> dict:
    out: dict = {}
    ok = [c for c in cards if c.get("status") == "ok" and c.get("rmse_raw") is not None]
    out["calibration"] = {"gws": len(ok), "helped": sum(1 for c in ok if c["rmse"] < c["rmse_raw"]),
                          "verdict": ("helps" if ok and sum(1 for c in ok if c["rmse"] < c["rmse_raw"]) >= 0.6 * len(ok)
                                      else "no clear effect")}
    try:
        fac = db.fetch_all(lambda: sb.table("factor_effect_log").select("gw, player_id, factor, base, term, actual")
                           .eq("scored", True), "gw", "player_id", "factor")
    except Exception:  # noqa: BLE001 — migration 0009
        fac = []
    # Line-up cases logged before R5a are all "lineup"; split off the left-out ones as predict.py does.
    if any(c["factor"] == "lineup" for c in fac):
        named = {(r["gw"], r["player_id"]): r["predicted"] for r in db.fetch_all(
            lambda: sb.table("predicted_lineups").select("gw, player_id, predicted"), "gw", "player_id")}
        for c in fac:
            if c["factor"] == "lineup" and named.get((c["gw"], c["player_id"])) is False:
                c["factor"] = "lineup_out"
    for factor in sorted({c["factor"] for c in fac}):
        cases = [c for c in fac if c["factor"] == factor]
        clamp = factor in FACTOR_STARTED

        def err(cs, w, clamp=clamp):
            tot = 0.0
            for c in cs:
                p = float(c["base"]) + w * float(c["term"])
                tot += ((min(1.0, max(0.0, p)) if clamp else p) - float(c["actual"])) ** 2
            return tot / len(cs)

        def fit(train, g, err=err):
            best = min(GRID, key=lambda w: err(train, w))
            return best * g / (g + FACTOR_EVIDENCE_GWS)

        out[factor] = _walk_forward(cases, err, fit)
    try:
        news = db.fetch_all(lambda: sb.table("news_effect_log").select("gw, player_id, start_rate, fpl_avail, news_adj, started")
                            .eq("scored", True), "gw", "player_id")
    except Exception:  # noqa: BLE001 — migration 0008
        news = []
    if news:
        def nerr(cs, w):
            return sum((float(c["start_rate"]) * min(float(c["fpl_avail"]), max(0.0, 1 + w * float(c["news_adj"])))
                        - (1.0 if c["started"] else 0.0)) ** 2 for c in cs) / len(cs)

        def nfit(train, _g):
            best = min(GRID, key=lambda w: nerr(train, w))
            return (len(train) * best + NEWS_PRIOR_N * NEWS_PRIOR) / (len(train) + NEWS_PRIOR_N)

        out["news"] = _walk_forward(news, nerr, nfit)
    return out


def _cause_share(ok: list[dict]) -> dict[str, float]:
    tot: dict[str, int] = defaultdict(int)
    for c in ok:
        for k, v in (c.get("surprises") or {}).get("causes", {}).items():
            tot[k] += v
    n = sum(tot.values()) or 1
    return {k: round(v / n, 3) for k, v in sorted(tot.items(), key=lambda kv: -kv[1])}


def build(sb, client: FplClient) -> tuple[list[dict], dict]:
    boot = client.bootstrap_static()
    positions = {e["id"]: POS[e["element_type"]] for e in boot.get("elements", []) if e.get("element_type") in POS}
    short = {t["id"]: t["short_name"] for t in boot.get("teams", [])}
    meta = {e["id"]: {"name": e["web_name"], "team": short.get(e["team"])} for e in boot.get("elements", [])}
    finished = sorted(e["id"] for e in boot.get("events", []) if e.get("finished"))
    rows = db.fetch_all(lambda: sb.table("prediction_log").select(
        "gw, player_id, position, predicted_xp, actual_pts, minutes, exp_minutes, pos_mult, level_mult, lab")
        .eq("scored", True), "gw", "player_id")
    by_gw: dict[int, list[dict]] = defaultdict(list)
    for r in rows:
        by_gw[r["gw"]].append(r)
    cards = [gw_card(g, by_gw.get(g, []), positions, client.event_live(g) if by_gw.get(g) else {}, meta) for g in finished]
    ok = [c for c in cards if c["status"] == "ok"]
    with_parts = [c for c in ok if c.get("parts")]
    share: dict[str, float] = defaultdict(float)
    for c in with_parts:
        for k, v in c["parts"].items():
            share[k] += v["share"] / len(with_parts)
    try:
        ledger = sb.table("hypotheses").select("id, status").order("sort").execute().data
    except Exception:  # noqa: BLE001 — migration 0047
        ledger = []
    season = {
        "gws_ok": [c["gw"] for c in ok], "missing": [c["gw"] for c in cards if c["status"] == "missing"],
        "invalid": [c["gw"] for c in cards if c["status"] == "invalid"],
        "rmse": round(math.sqrt(sum(c["n"] * c["rmse"] ** 2 for c in ok) / sum(c["n"] for c in ok)), 4) if ok else None,
        "parts_share": {k: round(v, 3) for k, v in sorted(share.items(), key=lambda kv: -kv[1])},
        "biggest_part": max(share, key=share.get) if share else None,
        "learners": learners(sb, cards),
        "cause_share": _cause_share(ok),
        "live_vs_core": live_vs_core_season(cards),
        "next_hypothesis": next((h["id"] for h in ledger if h["status"] in ("testing", "open")), None),
    }
    return cards, season


def run(sb, client: FplClient, write: bool = True) -> None:
    cards, season = build(sb, client)
    for c in cards:
        bits = [f"GW{c['gw']:2d} {c['status']}"]
        if c["status"] == "ok":
            bits.append(f"n={c['n']} rmse {c['rmse']} raw {c['rmse_raw']} bias {c['bias']} top20 {c['top20']['avg']}")
            if c.get("parts"):
                bits.append("parts " + ", ".join(f"{k} {v['share']:.0%}" for k, v in c["parts"].items()))
            sp = c.get("surprises") or {}
            if sp.get("players"):
                bits.append("surprises " + ", ".join(f"{x['name']} {x['pred']:.1f}->{x['actual']:.0f} {x['cause']}" for x in sp["players"][:5]))
        print("  scorecard " + " · ".join(bits))
    lv = season["learners"]
    print(f"  scorecard season: rmse {season['rmse']}, missing {season['missing']}, invalid {season['invalid']}, "
          f"biggest part {season['biggest_part']}; live vs core {season['live_vs_core']}; misses by cause {season['cause_share']}; learners " + ", ".join(f"{k} {v['verdict']}" for k, v in lv.items()))
    if write:
        now = datetime.now(timezone.utc).isoformat()
        db.upsert(sb, "scorecard", [{"gw": c["gw"], "data": c, "updated_at": now} for c in cards]
                  + [{"gw": 0, "data": season, "updated_at": now}], on_conflict="gw")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prediction scorecard: accuracy, error by part, learners.")
    parser.add_argument("--write", action="store_true", help="store in the scorecard table (migration 0047)")
    args = parser.parse_args()
    load_dotenv()
    with FplClient() as client:
        run(db.get_client(), client, write=args.write)


if __name__ == "__main__":
    main()
