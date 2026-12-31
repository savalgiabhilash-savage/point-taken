"""Model Lab (Pro, migration 0031): a user's own model = dials over the stored parts of Point Taken's projections.

This is the Python twin of web/lib/model-lab.ts labXp(): the web shows the user what their dials do, and the
optimizer plans their team on the same numbers here, re-applied to every fresh set of projections (so a saved
model never goes stale). Keep the two in step: test_parity() in the Lab check compares them on live rows.

A dial at its default (1 for multipliers, 0 for tilts) leaves Point Taken's projection unchanged:
  minutes    nailed (start chance ^ (dial-1)), FPL flags, news, predicted line-ups, return ramp, congestion
  attack     goals, assists, penalty / set-piece / scorer-odds terms, attacking-fixture strength, extra home edge
  defence    clean sheets (and defensive-fixture strength), defensive contributions, saves
  extras     bonus, cards & goals conceded, appearance points, crowd (transfer trends)
  tilts      FPL form, ICT, this vs last season's xG+xA per 90, ownership (template/differential), value per £m,
             ceiling/floor (outcome range), price rises; capped at ×1.6 either way
  engine     self-correction (position + level calibration) on/off
"""

from __future__ import annotations

import math
from collections import defaultdict

GOAL_PTS = {"GK": 10, "DEF": 6, "MID": 5, "FWD": 4}
CONGESTION = 0.08
TILT_MAX = 1.6

DEFAULTS = {
    "selfCorrect": 1, "nailed": 1, "news": 1, "flags": 1, "lineups": 1, "congestion": 1, "returning": 1, "appearance": 1,
    "goals": 1, "assists": 1, "penalties": 1, "setpieces": 1, "scorerOdds": 1, "attackFixtures": 1, "home": 1,
    "cleanSheets": 1, "defFixtures": 1, "defcon": 1, "saves": 1, "bonus": 1, "cards": 1,
    "fplForm": 0, "ict": 0, "thisSeason": 0, "crowd": 1, "differential": 0, "upside": 0, "value": 0, "priceRise": 0,
}
RANGES = {
    "selfCorrect": (0, 1), "nailed": (0, 3), "news": (0, 2), "flags": (0, 2), "lineups": (0, 2), "congestion": (0, 3),
    "returning": (0, 2), "appearance": (0, 2), "goals": (0, 2), "assists": (0, 2), "penalties": (0, 3),
    "setpieces": (0, 3), "scorerOdds": (0, 3), "attackFixtures": (0, 3), "home": (0.8, 1.25), "cleanSheets": (0, 2),
    "defFixtures": (0, 3), "defcon": (0, 3), "saves": (0, 2), "bonus": (0, 2), "cards": (0, 2), "fplForm": (-1, 1),
    "ict": (-1, 1), "thisSeason": (-1, 1), "crowd": (0, 3), "differential": (-1, 1), "upside": (-1, 1),
    "value": (0, 1), "priceRise": (0, 2),
}
LAB_COLS = ("player_id, gw, x_pts, x_appearance_pts, x_goals_pts, x_assist_pts, x_cs_pts, x_saves_pts, "
            "x_defcon_pts, x_bonus_pts, x_deductions_pts, components")


def clean_dials(src: dict | None) -> dict:
    out = dict(DEFAULTS)
    for k, (lo, hi) in RANGES.items():
        try:
            v = float((src or {}).get(k))
        except (TypeError, ValueError):
            continue
        if math.isfinite(v):
            out[k] = min(hi, max(lo, v))
    return out


def _pow(b: float, e: float) -> float:
    return max(b, 1e-6) ** e


def _mean(a, fb=1.0) -> float:
    a = [x for x in (a or []) if x is not None]
    return sum(a) / len(a) if a else fb


def _n(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def context(rows: list[dict], players: dict[int, dict]) -> dict:
    """Position averages of FPL form / ICT / price and the mean clean-sheet chance per GW (labContext)."""
    acc = {k: defaultdict(lambda: [0.0, 0]) for k in ("form", "ict", "cost")}
    pcs = defaultdict(lambda: [0.0, 0])
    for r in rows:
        p = players.get(r["player_id"])
        if not p:
            continue
        for k, col in (("form", "form"), ("ict", "ict_index"), ("cost", "now_cost")):
            a = acc[k][p["position"]]
            a[0] += _n(p.get(col))
            a[1] += 1
        for v in (r.get("components") or {}).get("p_cs") or []:
            pcs[r["gw"]][0] += v
            pcs[r["gw"]][1] += 1
    avg = {k: {pos: (s / n if n else 1.0) for pos, (s, n) in d.items()} for k, d in acc.items()}
    return {**avg, "pcs": {g: s / n for g, (s, n) in pcs.items() if n}}


def lab_xp(r: dict, p: dict, d: dict, ctx: dict) -> float:
    """r: a projections row (LAB_COLS, components nested); p: its players row; d: clean_dials(); ctx: context()."""
    c = r.get("components") or {}
    why = c.get("why") or {}
    pos = p["position"]
    cal = (c.get("calibration") or 1.0) * (c.get("level_calibration") or 1.0)
    x = {k: _n(r.get(col)) for k, col in (("app", "x_appearance_pts"), ("goals", "x_goals_pts"), ("assist", "x_assist_pts"),
                                          ("cs", "x_cs_pts"), ("saves", "x_saves_pts"), ("defcon", "x_defcon_pts"),
                                          ("bonus", "x_bonus_pts"), ("ded", "x_deductions_pts"))}
    crowd = _n(c.get("crowd_pts")) * cal
    rest = _n(r.get("x_pts")) - sum(x.values()) - crowd
    adj = rest if abs(rest) < 0.05 else 0.0

    # minutes
    m = 1.0
    ps = max(c.get("p_start") if c.get("p_start") is not None else 1.0, 0.02)
    m *= _pow(ps, d["nailed"] - 1)
    fa = why.get("fpl_avail") if why.get("fpl_avail") is not None else 1.0
    if 0 < fa < 1:
        m *= max(0.0, 1 - d["flags"] * (1 - fa)) / fa
    av = why.get("avail") if why.get("avail") is not None else fa
    if 0 < av < fa:
        m *= max(0.0, fa - d["news"] * (fa - av)) / av
    f = c.get("f") or {}
    for key, dial in (("lineup", "lineups"), ("return", "returning")):
        t = f.get(key)
        if isinstance(t, dict) and t.get("term"):
            m *= max(0.02, ps + (d[dial] - 1) * t["term"]) / ps
    rd = c.get("rest_days") or []
    if rd:
        tight = sum(1 for v in rd if v is not None and v <= 3) / len(rd)
        if tight:
            m *= 1 - tight + tight * max(0.0, 1 - CONGESTION * d["congestion"]) / (1 - CONGESTION)
    for k in x:
        x[k] *= m

    # attack
    def term(k):
        t = f.get(k)
        return t["term"] if isinstance(t, dict) and isinstance(t.get("term"), (int, float)) else 0.0
    gp = GOAL_PTS[pos] * cal * m
    x["goals"] += (d["penalties"] - 1) * term("penalty") * gp + (d["scorerOdds"] - 1) * term("scorer") * gp
    x["goals"] += (d["setpieces"] - 1) * term("setpiece") * ((GOAL_PTS[pos] + 3) / 2) * cal * m
    x["assist"] += (d["scorerOdds"] - 1) * term("assist") * 3 * cal * m  # the same dial for assist odds
    atk = _pow(_mean(c.get("atk_mult")), d["attackFixtures"] - 1)
    x["goals"] *= d["goals"] * atk
    x["assist"] *= d["assists"] * atk
    if pos in ("MID", "FWD"):
        x["bonus"] *= atk
    s, last = why.get("season") or {}, why.get("last") or {}
    if d["thisSeason"] and (s.get("min") or 0) >= 270 and (last.get("min") or 0) >= 270:
        now = ((s.get("xg") or 0) + (s.get("xa") or 0)) / s["min"]
        then = ((last.get("xg") or 0) + (last.get("xa") or 0)) / last["min"]
        if now > 0 and then > 0:
            t = _pow(now / then, d["thisSeason"] * 0.5)
            x["goals"] *= t
            x["assist"] *= t

    # defence and the rest
    pcs = _mean(c.get("p_cs"), 0.0)
    base = ctx["pcs"].get(r["gw"], pcs)
    x["cs"] *= d["cleanSheets"] * (_pow(pcs / base, d["defFixtures"] - 1) if pcs > 0 and base > 0 else 1.0)
    x["defcon"] *= d["defcon"]
    x["saves"] *= d["saves"]
    x["bonus"] *= d["bonus"]
    x["ded"] *= d["cards"]
    x["app"] *= d["appearance"]
    crowd *= d["crowd"]

    opp = c.get("opponents") or []
    if opp and d["home"] != 1:
        h = sum(1 for o in opp if not str(o).startswith("@")) / len(opp)
        v = _pow(d["home"], h) * _pow(1 / d["home"], 1 - h)
        for k in ("goals", "assist", "cs", "bonus", "defcon", "saves"):
            x[k] *= v

    total = sum(x.values()) + crowd + adj
    if d["selfCorrect"] < 0.5 and cal > 0:
        total /= cal

    tilt = 1.0
    if d["fplForm"]:
        tilt *= _pow((_n(p.get("form")) + 1) / (ctx["form"].get(pos, 1.0) + 1), d["fplForm"] * 0.5)
    if d["ict"]:
        tilt *= _pow((_n(p.get("ict_index")) + 1) / (ctx["ict"].get(pos, 1.0) + 1), d["ict"] * 0.5)
    if d["differential"]:
        own = why.get("own") if why.get("own") is not None else 0.15
        tilt *= math.exp(d["differential"] * 0.6 * (0.15 - own))
    if d["value"]:
        cost = _n(p.get("now_cost"))
        tilt *= _pow(cost / (ctx["cost"].get(pos) or cost or 1), -d["value"])
    tilt = min(TILT_MAX, max(1 / TILT_MAX, tilt))
    add = 0.0
    rg = c.get("range") or {}
    if d["upside"] and rg.get("p90") is not None and rg.get("p10") is not None:
        add += d["upside"] * 0.25 * (rg["p90"] - rg["p10"]) * (1 if total > 0 else 0)
    price = why.get("price")
    if d["priceRise"] and price:
        add += d["priceRise"] * ((price.get("p_rise") or 0) - (price.get("p_fall") or 0)) * 2
    if tilt != 1 or add:
        total = max(0.0, total * tilt + add)
    return total


def fetch_rows(sb, model_version: str) -> list[dict]:
    out, frm = [], 0
    while True:
        batch = (sb.table("projections").select(LAB_COLS).eq("model_version", model_version)
                 .order("player_id").order("gw").range(frm, frm + 999).execute().data)
        out.extend(batch)
        if len(batch) < 1000:
            return out
        frm += 1000


def xp_by_gw(rows: list[dict], players: dict[int, dict], dials: dict) -> dict[int, dict[int, float]]:
    """{player_id: {gw: xp}} under the dials, for the optimizer."""
    d = clean_dials(dials)
    ctx = context(rows, players)
    out: dict[int, dict[int, float]] = defaultdict(dict)
    for r in rows:
        p = players.get(r["player_id"])
        if p:
            out[r["player_id"]][r["gw"]] = round(lab_xp(r, p, d, ctx), 3)
    return dict(out)
