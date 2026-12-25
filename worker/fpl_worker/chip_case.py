"""The case for every chip option (PT-20): the numbers behind a chip call, taken from the optimizer's own squads and
projections. Facts only, no wording (web/lib/chip-case.ts writes the sentences) and nothing here changes the plan.

option["case"] = {
  old, new   points of the team you'd field without / with the chip (Wildcard: over the plan's remaining GWs, hits off)
  parts      where the gain comes from; they add up to option["gain"]
  clubs      clubs the chip's players come from: [{club, names}]
  alts       nearest affordable alternative to each key pick, and the points given up
  players    start / blank / haul chance and FPL flag of the players the call rests on, that GW
}
fixtures(sb, gws) = every club's opponents, expected goals for / against and clean-sheet chance per GW, from the same
projections, so the page can show which fixtures are targeted and how they swing."""

from .model import MODEL_VERSION


def _r(v: float) -> float:
    return round(v, 2)


def fixtures(sb, gws: list[int]) -> dict:
    """{club: {gw: [[opponent, xG for, xG against, clean-sheet chance], ...]}}; a blank GW is missing. A club's figures
    are stored on each of its players, so one regular per club (most minutes) is read."""
    short = {t["fpl_id"]: t["short_name"] for t in sb.table("teams").select("fpl_id, short_name").execute().data}
    rep: dict[int, int] = {}
    for p in sb.table("players").select("fpl_id, team_id, minutes").order("minutes", desc=True).execute().data:
        rep.setdefault(p["team_id"], p["fpl_id"])
    club = {pid: short.get(t, "?") for t, pid in rep.items()}
    rows = (sb.table("projections")
            .select("player_id, gw, opp:components->opponents, xf:components->team_xg_for, "
                    "xa:components->team_xg_against, cs:components->p_cs")
            .eq("model_version", MODEL_VERSION).in_("player_id", list(club)).in_("gw", gws).execute().data)
    out: dict = {c: {} for c in club.values()}
    for r in rows:
        games = list(zip(r["opp"] or [], r["xf"] or [], r["xa"] or [], r["cs"] or []))
        if games:
            out[club[r["player_id"]]][str(r["gw"])] = [[o, _r(f), _r(a), _r(c)] for o, f, a, c in games]
    return out


def player_facts(sb, ids: set[int], gws: list[int]) -> dict:
    """{(player, gw): {start, blank, haul}} and {player: {status, chance, news}} for the flagged ones."""
    by, flags, all_ids = {}, {}, sorted(ids)
    step = max(1, 1000 // max(1, len(gws)))  # players per request so players x GWs stays within the 1,000-row page
    for k in range(0, len(all_ids), step):
        batch = all_ids[k:k + step]
        for r in (sb.table("projections")
                  .select("player_id, gw, s:components->p_start, b:components->range->p_blank, h:components->range->p_haul")
                  .eq("model_version", MODEL_VERSION).in_("player_id", batch).in_("gw", gws).execute().data):
            by[(r["player_id"], r["gw"])] = {"start": r["s"], "blank": r["b"], "haul": r["h"]}
        for p in (sb.table("players").select("fpl_id, status, chance_of_playing_next_round, news")
                  .in_("fpl_id", batch).neq("status", "a").execute().data):
            flags[p["fpl_id"]] = {"status": p["status"], "chance": p["chance_of_playing_next_round"], "news": p["news"]}
    return {"by": by, "flags": flags}


def _swaps(new_xi: list[dict], old_xi: list[dict], xp, g: int) -> list[dict]:
    """Pair the starters that differ (same position first, then whoever is left) and give each pair's points."""
    new_ids, old_ids = {p["fpl_id"] for p in new_xi}, {p["fpl_id"] for p in old_xi}
    x = lambda p: xp.get(p["fpl_id"], {}).get(g, 0.0)  # noqa: E731
    ins = sorted((p for p in new_xi if p["fpl_id"] not in old_ids), key=lambda p: -x(p))
    outs = sorted((p for p in old_xi if p["fpl_id"] not in new_ids), key=lambda p: x(p))
    pairs = []
    for same in (True, False):
        for i in list(ins):
            o = next((o for o in outs if not same or o["position"] == i["position"]), None)
            if o:
                pairs.append((i, o))
                ins.remove(i)
                outs.remove(o)
    parts = [{"t": "swap", "in": i["web_name"], "in_id": i["fpl_id"], "in_club": i["team_short"], "in_xp": _r(x(i)),
              "out": o["web_name"], "out_id": o["fpl_id"], "out_club": o["team_short"], "out_xp": _r(x(o)),
              "pts": _r(x(i) - x(o))} for i, o in pairs]
    return sorted(parts, key=lambda p: -p["pts"])


def _alts(squad: list[dict], keys: list[dict], pool: list[dict], budget: int, val) -> list[dict]:
    """For each key pick: the best player in his position you could have had instead (money left over and the 3-a-club
    limit respected), and the points given up by taking him."""
    have = {p["fpl_id"] for p in squad}
    left = budget - sum(p["cost"] for p in squad)
    out = []
    for p in keys:
        clubs: dict[str, int] = {}
        for q in squad:
            if q["fpl_id"] != p["fpl_id"]:
                clubs[q["team_short"]] = clubs.get(q["team_short"], 0) + 1
        ok = [q for q in pool if q["position"] == p["position"] and q["fpl_id"] not in have
              and q["cost"] <= p["cost"] + left and clubs.get(q["team_short"], 0) < 3]
        if ok:
            a = max(ok, key=val)
            out.append({"id": p["fpl_id"], "name": p["web_name"], "club": p["team_short"], "xp": _r(val(p)),
                        "alt_id": a["fpl_id"], "alt": a["web_name"], "alt_club": a["team_short"], "alt_xp": _r(val(a)),
                        "give": _r(val(p) - val(a))})
    return sorted(out, key=lambda a: -a["give"])


def build(entry: dict, ctx: dict) -> None:
    """Add option["case"] to each of the chip's options. ctx: xp (plain expected points), gws, squads (the planned 15
    per GW), wc_squads / wc_hits (the plan without a Wildcard), wc_new / wc_new_hits / wc_gw (the plan with it, when one
    is planned), val (optimize._plan_val_at), best_xi, pool, budget, facts."""
    xp, gws, val_at = ctx["xp"], ctx["gws"], ctx["val"]
    meta, at = ctx["meta"], {g: i for i, g in enumerate(gws)}
    chip = entry["chip"]
    for o in entry["options"]:
        g = o["gw"]
        i = at[g]
        x = lambda p, w=g: xp.get(p["fpl_id"], {}).get(w, 0.0)  # noqa: E731
        base = ctx["squads"][i]
        v = val_at(base, xp, g)
        case: dict = {"old": _r(v["xi_cap"]), "new": _r(v["xi_cap"] + o["gain"]), "alts": []}
        xi = ctx["best_xi"]([{**p, "xp": x(p)} for p in base])[1]
        if chip == "Triple Captain" and o.get("captain"):
            key = [meta[o["captain"]["fpl_id"]]]
            case["parts"] = [{"t": "captain", "in": key[0]["web_name"], "pts": _r(x(key[0]))}]
            nxt = sorted((p for p in xi if p["fpl_id"] != key[0]["fpl_id"]), key=lambda p: -p["xp"])[:2]
            case["alts"] = [{"id": key[0]["fpl_id"], "name": key[0]["web_name"], "club": key[0]["team_short"],
                             "xp": _r(x(key[0])), "alt_id": a["fpl_id"], "alt": a["web_name"], "alt_club": a["team_short"],
                             "alt_xp": _r(a["xp"]), "give": _r(x(key[0]) - a["xp"])} for a in nxt]
        elif chip == "Bench Boost":
            key = [meta[b["fpl_id"]] for b in o.get("bench", [])]
            case["parts"] = sorted(({"t": "bench", "in": p["web_name"], "in_id": p["fpl_id"], "pts": _r(x(p))} for p in key),
                                   key=lambda p: -p["pts"])
        elif chip == "Free Hit":
            new = [{**meta[c["fpl_id"]], "is_start": c["is_start"], "is_captain": c["is_captain"]} for c in o["squad"]]
            nxi = [p for p in new if p["is_start"]]
            ncap, ocap = next((p for p in nxi if p["is_captain"]), nxi[0]), meta[v["cap_id"]]
            case["parts"] = _swaps(nxi, xi, xp, g)
            case["parts"].append({"t": "armband", "in": ncap["web_name"], "out": ocap["web_name"], "pts": _r(x(ncap) - x(ocap))})
            if ctx["fh_correction"]:
                case["parts"].append({"t": "correction", "pts": -ctx["fh_correction"]})
            case["alts"] = _alts(new, [p for p in nxi if p["fpl_id"] not in {q["fpl_id"] for q in base}],
                                 ctx["pool"], ctx["budget"], x)
            key = nxi
        elif chip == "Wildcard":
            # Over the plan's GWs from here: the rebuilt squad held (or, when planned, the plan that plays it) against
            # the plan without it. A week you'd play a Free Hit is the same in both, so it isn't counted.
            new15 = [meta[c["fpl_id"]] for c in o["squad"]]
            real = ctx.get("wc_gw") == g
            weeks = [w for w in ctx["wc_gws"] if w >= g and w != ctx.get("fh_gw")]
            if o.get("weeks") and not real:  # look ahead to GW38: the same number of weeks from every candidate week
                weeks = [w for w in o["weeks"] if w != ctx.get("fh_gw")]
            elif not real and len(weeks) < ctx["wc_min_weeks"] and ctx["wc_gws"][-1] < ctx["last_gw"]:
                case["early"] = True  # too few weeks after it in view to say anything about this week
            if real:  # the chips this rebuild is planned together with
                case["next"] = sorted((c for c in ctx["planned"] if c["gw"] > g), key=lambda c: c["gw"])
            parts, n_tot, o_tot = [], 0.0, 0.0
            for w in weeks:
                a = val_at(ctx["wc_new"][at[w]] if real else new15, xp, w)["xi_cap"]
                b = val_at(ctx["wc_squads"][at[w]], xp, w)["xi_cap"]
                n_tot, o_tot = n_tot + a, o_tot + b
                parts.append({"t": "week", "gw": w, "new": _r(a), "old": _r(b), "pts": _r(a - b)})
            hits = 4 * sum(ctx["wc_hits"][at[w]] - (ctx["wc_new_hits"][at[w]] if real else 0)
                           for w in (o["weeks"] if o.get("weeks") and not real else ctx["wc_gws"]) if w >= g)
            if hits:
                parts.append({"t": "hits", "pts": float(hits)})
            rest = o["gain"] - sum(p["pts"] for p in parts)
            if abs(rest) > 0.05:  # the rebuilt squad's own free transfers in the weeks after (WC_FOLLOW_ON)
                parts.append({"t": "follow", "pts": _r(rest)})
            case.update(old=_r(o_tot), new=_r(o_tot + o["gain"]), parts=parts, weeks=weeks)
            tot = lambda p: sum(xp.get(p["fpl_id"], {}).get(w, 0.0) for w in weeks)  # noqa: E731
            started = {c["fpl_id"] for c in o["squad"] if c["is_start"]}
            case["alts"] = _alts(new15, [meta[c["fpl_id"]] for c in o["in"] if c["fpl_id"] in started],
                                 ctx["pool"], ctx["budget"], tot)
            key = [meta[c["fpl_id"]] for c in o["in"]] or new15
        else:
            continue
        rest = o["gain"] - sum(p["pts"] for p in case["parts"])
        if abs(rest) > 0.05:
            case["parts"].append({"t": "other", "pts": _r(rest)})
        clubs: dict[str, list[str]] = {}
        for p in key:
            clubs.setdefault(p["team_short"], []).append(p["web_name"])
        case["clubs"] = [{"club": c, "names": n} for c, n in sorted(clubs.items(), key=lambda kv: -len(kv[1]))]
        f = ctx["facts"]
        case["players"] = [{"id": p["fpl_id"], "name": p["web_name"], "xp": _r(x(p)), **f["by"].get((p["fpl_id"], g), {}),
                            **({"flag": f["flags"][p["fpl_id"]]} if p["fpl_id"] in f["flags"] else {})} for p in key]
        o["case"] = case
