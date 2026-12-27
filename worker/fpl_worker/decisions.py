"""Decision benchmark: are our picks better than the obvious ones? (backtest.py runs it; 2026-12-27, council on
Sagar's feedback: judge the model on decisions, not only on average error over every player.) Actual points only.

Average error (RMSE) is dominated by the hundreds of players nobody picks. A manager's decisions are the top of the
list: who to buy, who to captain, which low-owned player to take. Per gameweek, each "picker" ranks every player:
  model         our prediction
  crowd_bought  net transfers in before the deadline (what managers were buying)
  crowd_owned   ownership (the template)
and is scored on actual points:
  top20         average points of its top 20, how often one played under 60 minutes, how often one hauled (10+)
  captain       its top pick's points (the armband)
  differentials its top 10 among players owned by under 10% (ownership = selected / managers, managers estimated
                as the round's total selections / 15): average points and haul rate
Ceiling: the best possible 20 (the 20 highest scorers that GW) and the best captain.

Where the top 20 lose points ("misses"), against the best possible 20:
  flops   our top-20 picks who scored 2 or fewer: how many, and how many of those played under 60 minutes
  missed  the GW's 20 best scorers we didn't pick: where we ranked them, their price and ownership, by position
Both split by position and price band, so the next hypothesis can target a kind of player.
"""

from __future__ import annotations

import pandas as pd

TOP_K = 20
DIFF_K = 10
DIFF_OWN = 0.10
HAUL = 10
FLOP = 2
PICKERS = {"model": "pred", "crowd_bought": "transfers_balance", "crowd_owned": "selected"}
PRICE_BANDS = [(0, 60, "<6.0"), (60, 90, "6.0-8.9"), (90, 999, "9.0+")]


def _with_own(res: pd.DataFrame) -> pd.DataFrame:
    res = res.copy()
    if "selected" in res:
        managers = res.groupby(["season", "round"])["selected"].transform("sum") / 15
        res["own"] = res["selected"] / managers.where(managers > 0)
    return res


def _tops(res: pd.DataFrame, col: str, k: int) -> pd.DataFrame:
    # Ties broken by element id, so a rerun gives the same picks.
    return res.sort_values([col, "element"], ascending=[False, True]).groupby(["season", "round"]).head(k)


def _picker(res: pd.DataFrame, col: str) -> dict | None:
    if col not in res or res[col].isna().any():
        return None
    top = _tops(res, col, TOP_K)
    cap = _tops(res, col, 1)
    out = {"top20_avg": round(top["actual"].mean(), 3), "top20_under60": round((top["minutes"] < 60).mean(), 3),
           "top20_haul": round((top["actual"] >= HAUL).mean(), 3), "captain_avg": round(cap["actual"].mean(), 3),
           "captain_haul": round((cap["actual"] >= HAUL).mean(), 3)}
    if "own" in res:
        d = _tops(res[res["own"] < DIFF_OWN], col, DIFF_K)
        out.update(diff_avg=round(d["actual"].mean(), 3), diff_haul=round((d["actual"] >= HAUL).mean(), 3))
    return out


def _band(v) -> str:
    return next((name for lo, hi, name in PRICE_BANDS if v is not None and lo <= v < hi), "?")


def _split(df: pd.DataFrame, total: int) -> dict:
    out = {"by_position": {p: round(len(g) / total, 3) for p, g in df.groupby("pos")}}
    if "value" in df:
        out["by_price"] = {b: round(len(g) / total, 3) for b, g in df.groupby(df["value"].map(_band))}
    return out


def misses(res: pd.DataFrame) -> dict:
    """Where our top 20 lose points against the best possible 20 (see the module notes)."""
    res = res.copy()
    res["rank"] = res.groupby(["season", "round"])["pred"].rank(ascending=False, method="first")
    ours, best = _tops(res, "pred", TOP_K), _tops(res, "actual", TOP_K)
    key = ["season", "round", "element"]
    missed = best[~best.set_index(key).index.isin(ours.set_index(key).index)]
    flops = ours[ours["actual"] <= FLOP]
    out = {"flops": {"share": round(len(flops) / len(ours), 3),
                     "under60": round((flops["minutes"] < 60).mean(), 3) if len(flops) else None,
                     **_split(flops, max(len(flops), 1))},
           "missed": {"per_gw": round(len(missed) / res.groupby(["season", "round"]).ngroups, 1),
                      "avg_pts": round(missed["actual"].mean(), 2), "avg_pred": round(missed["pred"].mean(), 2),
                      "median_rank": float(missed["rank"].median()),
                      "ranked_21_50": round(((missed["rank"] > TOP_K) & (missed["rank"] <= 50)).mean(), 3),
                      **_split(missed, max(len(missed), 1))}}
    if "own" in res:
        out["missed"]["low_owned"] = round((missed["own"] < DIFF_OWN).mean(), 3)
    return out


def score(res: pd.DataFrame) -> dict:
    res = _with_own(res)
    return {"pickers": {name: _picker(res, col) for name, col in PICKERS.items()},
            "best": {"top20_avg": round(_tops(res, "actual", TOP_K)["actual"].mean(), 3),
                     "captain_avg": round(_tops(res, "actual", 1)["actual"].mean(), 3)},
            "misses": misses(res)}


def _pct(d: dict) -> str:
    return ", ".join(f"{k} {v:.0%}" for k, v in sorted(d.items(), key=lambda kv: -kv[1]))


def report(results: dict) -> str:
    """results: scope -> score()."""
    lines = ["## Decision benchmark (actual points)", "",
             "| Scope | Picker | Top-20 pts | Top-20 <60 min | Top-20 hauls | Captain pts | Captain hauls | Differential pts | Differential hauls |",
             "|---|---|---|---|---|---|---|---|---|"]
    for scope, s in results.items():
        for name, p in s["pickers"].items():
            if p is None:
                continue
            lines.append(f"| {scope} | {name} | {p['top20_avg']} | {p['top20_under60']:.0%} | {p['top20_haul']:.0%} | "
                         f"{p['captain_avg']} | {p['captain_haul']:.0%} | {p.get('diff_avg', '—')} | "
                         f"{format(p['diff_haul'], '.0%') if 'diff_haul' in p else '—'} |")
        lines.append(f"| {scope} | best possible | {s['best']['top20_avg']} | | | {s['best']['captain_avg']} | | | |")
    for scope, s in results.items():
        f, m = s["misses"]["flops"], s["misses"]["missed"]
        lines += ["", f"### Where our top 20 lose points ({scope})",
                  f"- Flops (scored {FLOP} or fewer): {f['share']:.0%} of our picks; {f['under60'] or 0:.0%} of them played under 60 min. "
                  f"By position: {_pct(f['by_position'])}. By price: {_pct(f.get('by_price', {}))}",
                  f"- Missed (best 20 scorers we didn't pick): {m['per_gw']} a GW, {m['avg_pts']} pts each, we predicted {m['avg_pred']}; "
                  f"median rank {m['median_rank']:.0f}, {m['ranked_21_50']:.0%} ranked 21-50"
                  + (f", {m['low_owned']:.0%} owned under 10%" if "low_owned" in m else "")
                  + f". By position: {_pct(m['by_position'])}. By price: {_pct(m.get('by_price', {}))}"]
    return "\n".join(lines) + "\n"


def main() -> None:
    """Score a saved backtest run (worker/reports/backtest_*.pkl) without replaying it."""
    import argparse
    ap = argparse.ArgumentParser(description="Decision benchmark on a saved backtest .pkl")
    ap.add_argument("pkl")
    res = pd.read_pickle(ap.parse_args().pkl)
    out = {s: score(g) for s, g in res.groupby("season")}
    out["all"] = score(res)
    print(report(out))


if __name__ == "__main__":
    main()
