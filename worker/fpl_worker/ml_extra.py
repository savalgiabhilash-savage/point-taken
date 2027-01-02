"""Extra ML inputs: every factor on the 2027-01-02 factor list that the base table (ml_features.py) didn't have.

All are point-in-time (known before the gameweek's deadline) and computed per (element, round):
  * FPL flags and set-piece duty (history_extra; 2024/25 on, NaN before): chance of playing, status, pen/corner/FK.
  * Manager change (data/manager_changes.csv): club GWs under the current manager, caretaker, new this season.
  * Back from an absence: games back since a run of 2+ missed games, and whether FPL flagged that absence.
  * Yellow-card ban risk: yellows so far this season and whether one more means a ban (5 by GW19, 10 by GW32, 15).
  * Referee (football-data.co.uk, appointed before the deadline): his yellow cards per match in earlier rounds.
  * Derby and big-six opponent.
  * Winter tournaments (AFCON / Asian Cup) window: players away show up in the flags; this marks the window.
  * League table before the round: position and points, the opponent's, points from 4th and from the drop
    (motivation).
  * Weather at kick-off at the home ground (Open-Meteo archive: temperature, rain, wind). Live would use the
    forecast; the archive is the observed value, a small difference.
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

import httpx
import numpy as np
import pandas as pd

from fpl_worker import fpl_history, history_extra, team_model

BIG_SIX = {"Arsenal", "Chelsea", "Liverpool", "Man City", "Man Utd", "Spurs"}
DERBIES = [{"Arsenal", "Spurs"}, {"Arsenal", "Chelsea"}, {"Chelsea", "Spurs"}, {"Man City", "Man Utd"},
           {"Liverpool", "Everton"}, {"Liverpool", "Man Utd"}, {"Newcastle", "Sunderland"}, {"Aston Villa", "Wolves"},
           {"Brighton", "Crystal Palace"}, {"West Ham", "Spurs"}, {"West Ham", "Chelsea"}, {"Fulham", "Chelsea"},
           {"Southampton", "Bournemouth"}, {"Leeds", "Man Utd"}, {"Nott'm Forest", "Leicester"},
           {"Ipswich Town", "Norwich"}, {"Crystal Palace", "Brentford"}, {"Fulham", "Brentford"}]
# (start, end) of winter tournaments that take Premier League players.
TOURNAMENTS = [(date(2024, 1, 8), date(2024, 2, 11)), (date(2025, 12, 15), date(2026, 1, 18)),
               (date(2027, 1, 4), date(2027, 2, 7))]
STADIUMS = {  # home ground (lat, lon)
    "Arsenal": (51.555, -0.108), "Aston Villa": (52.509, -1.885), "Bournemouth": (50.735, -1.838),
    "Brentford": (51.491, -0.289), "Brighton": (50.862, -0.083), "Burnley": (53.789, -2.230),
    "Chelsea": (51.482, -0.191), "Coventry City": (52.448, -1.496), "Crystal Palace": (51.398, -0.086),
    "Everton": (53.425, -2.999), "Fulham": (51.475, -0.222), "Hull City": (53.746, -0.368),
    "Ipswich": (52.055, 1.145), "Ipswich Town": (52.055, 1.145), "Leeds": (53.778, -1.572),
    "Leicester": (52.620, -1.142), "Liverpool": (53.431, -2.961), "Luton": (51.884, -0.432),
    "Man City": (53.483, -2.200), "Man Utd": (53.463, -2.291), "Newcastle": (54.976, -1.622),
    "Nott'm Forest": (52.940, -1.133), "Sheffield Utd": (53.370, -1.471), "Southampton": (50.906, -1.391),
    "Spurs": (51.604, -0.066), "Sunderland": (54.915, -1.388), "West Ham": (51.539, -0.017),
    "Wolves": (52.590, -2.130)}
WEATHER = Path(".cache") / "weather"
# Every column this module adds (ml_train --base-only drops them, to compare with ml-v1's inputs on the same rows).
COLUMNS = ("flag_chance", "flag_injured", "flag_doubt", "flag_susp", "flag_away", "pen_taker", "corner_taker", "fk_taker",
           "flags_known", "mgr_gws", "mgr_caretaker", "mgr_new_in_season", "mgr_new_preseason", "back_games",
           "back_flagged", "yellows_season", "one_from_ban", "derby", "opp_big_six", "team_big_six",
           "tournament_window", "table_pos", "table_pts", "pts_from_4th", "pts_from_drop", "opp_table_pos",
           "opp_table_pts", "opp_pts_from_4th", "opp_pts_from_drop", "ref_cards", "w_temp", "w_rain", "w_wind")
# Added 2027-01-02 (data-source council): club Elo from results (elo.py) and away travel.
NEW_COLUMNS = ("elo", "opp_elo", "elo_diff", "elo_win_p", "travel_km", "opp_travel_km")
COLUMNS = COLUMNS + NEW_COLUMNS


def _team_names(season: str) -> dict[int, str]:
    return {int(r.id): r.name for r in fpl_history.teams(season).itertuples(index=False)}


def flag_features(season: str, pg: pd.DataFrame) -> pd.DataFrame:
    out = pg[["element", "round"]].copy()
    f = history_extra.flags(season)
    if f is None:
        for c in ("flag_chance", "flag_injured", "flag_doubt", "flag_susp", "flag_away", "pen_taker", "corner_taker",
                  "fk_taker"):
            out[c] = np.nan
        out["flags_known"] = 0.0
        return out
    out = out.merge(f, on=["element", "round"], how="left")
    st = out["status"]
    out["flag_chance"] = np.where(st.isna(), np.nan, np.where(st == "a", 100.0, out["chance"].fillna(0.0)))
    out["flag_injured"] = (st == "i").astype(float).where(st.notna())
    out["flag_doubt"] = (st == "d").astype(float).where(st.notna())
    out["flag_susp"] = (st == "s").astype(float).where(st.notna())
    out["flag_away"] = st.isin(["u", "n"]).astype(float).where(st.notna())
    out["pen_taker"] = out["pen"].astype(float).where(st.notna())
    out["corner_taker"] = out["corner"].astype(float).where(st.notna())
    out["fk_taker"] = out["fk"].astype(float).where(st.notna())
    out["flags_known"] = 1.0
    return out.drop(columns=["status", "chance", "pen", "corner", "fk"])


def manager_features(season: str, pg: pd.DataFrame, tf: pd.DataFrame) -> pd.DataFrame:
    names = _team_names(season)
    m = history_extra.manager_changes(season)
    rows = []
    fx = tf.dropna(subset=["kickoff"]).sort_values("kickoff")
    start = fx["kickoff"].min().date()
    for tid, g in fx.groupby("team_id"):
        team = names.get(int(tid))
        ch = m[m["team"] == team].sort_values("appointed")
        rounds = sorted(g["round"].unique())
        for r in rounds:
            dl = g.loc[g["round"] == r, "kickoff"].min().date()  # the round's first match for this club
            c = ch[ch["appointed"] <= dl]
            if c.empty:
                rows.append((tid, r, np.nan, 0.0, 0.0, 0.0))
                continue
            c = c.iloc[-1]
            under = g[(g["kickoff"].dt.date >= c["appointed"]) & (g["round"] < r)]["round"].nunique()
            rows.append((tid, r, float(under), float(c["caretaker"]), float(c["appointed"] >= start),
                         float(c["appointed"] < start)))
    mf = pd.DataFrame(rows, columns=["team_id", "round", "mgr_gws", "mgr_caretaker", "mgr_new_in_season",
                                     "mgr_new_preseason"])
    return pg[["element", "round", "team_id"]].merge(mf, on=["team_id", "round"], how="left").drop(columns="team_id")


def absence_features(season: str, pg: pd.DataFrame) -> pd.DataFrame:
    """Games back since an absence of 2+ rounds (from earlier rounds only) and whether FPL flagged the absence."""
    fl = history_extra.flag_lookup(season)
    pg = pg.sort_values(["element", "round"])
    out = []
    for e, g in pg.groupby("element"):
        mins = list(g["minutes"].values)
        rounds = list(g["round"].values)
        for i, r in enumerate(rounds):
            prev = mins[:i]  # earlier rounds only
            back, k = np.nan, 0
            while k < len(prev) and prev[-1 - k] > 0:
                k += 1
            j = k
            while j < len(prev) and prev[-1 - j] == 0:
                j += 1
            absent = j - k
            flagged = np.nan
            if k >= 1 and absent >= 2:
                back = float(k)
                gone = rounds[i - j:i - k]
                flagged = float(history_extra.flagged_absence(fl, int(e), range(min(gone), max(gone) + 2))) if fl else np.nan
            out.append((int(e), int(r), back, flagged))
    return pd.DataFrame(out, columns=["element", "round", "back_games", "back_flagged"])


def yellow_features(pg: pd.DataFrame) -> pd.DataFrame:
    pg = pg.sort_values(["element", "round"])
    cum = pg.groupby("element")["yellow_cards"].transform(lambda s: s.shift(1).fillna(0).cumsum())
    r = pg["round"]
    one = ((cum == 4) & (r <= 19)) | ((cum == 9) & (r <= 32)) | (cum == 14)
    return pd.DataFrame({"element": pg["element"], "round": r, "yellows_season": cum, "one_from_ban": one.astype(float)})


def referee_features(season: str, tf: pd.DataFrame) -> pd.DataFrame:
    """Per (team_id, round): the referee's yellow cards per match over earlier rounds (this season and last)."""
    names = list(_team_names(season).values())

    def load(s):
        p = fpl_history.CACHE / s / "football_data_E0.csv"
        if not p.exists():
            return None
        d = pd.read_csv(p, encoding="utf-8-sig")
        d["cards"] = pd.to_numeric(d.get("HY"), errors="coerce") + pd.to_numeric(d.get("AY"), errors="coerce")
        return d

    cur, prev = load(season), load(fpl_history.prev_season(season))
    if cur is None or "Referee" not in cur:
        return pd.DataFrame(columns=["team_id", "round", "ref_cards"])
    home = tf[tf["was_home"]][["fixture", "team_id", "round", "opp"]].copy()
    ids = {v: k for k, v in _team_names(season).items()}
    cur["h"] = cur["HomeTeam"].map(lambda x: ids.get(team_model.fpl_name(x, names)))
    cur["a"] = cur["AwayTeam"].map(lambda x: ids.get(team_model.fpl_name(x, names)))
    j = home.merge(cur[["h", "a", "Referee", "cards"]], left_on=["team_id", "opp"], right_on=["h", "a"], how="left")
    prior = prev.groupby("Referee")["cards"].agg(["sum", "count"]) if prev is not None and "Referee" in prev else None
    out = []
    for r in j.itertuples(index=False):
        earlier = j[(j["Referee"] == r.Referee) & (j["round"] < r.round)]["cards"]
        s, n = earlier.sum(), earlier.count()
        if prior is not None and r.Referee in prior.index:
            s, n = s + prior.at[r.Referee, "sum"], n + prior.at[r.Referee, "count"]
        v = (s + 4.0 * 5) / (n + 5) if pd.notna(r.Referee) else np.nan  # shrunk to ~4 cards a match
        out += [(r.team_id, r.round, v), (r.opp, r.round, v)]
    return pd.DataFrame(out, columns=["team_id", "round", "ref_cards"]).groupby(["team_id", "round"], as_index=False).mean()


def table_features(tf: pd.DataFrame) -> pd.DataFrame:
    """League position and points before each round (results of earlier rounds only)."""
    t = tf.dropna(subset=["goals_for"]).copy()
    t["pts"] = np.select([t["goals_for"] > t["goals_against"], t["goals_for"] == t["goals_against"]], [3, 1], 0)
    t["gd"] = t["goals_for"] - t["goals_against"]
    teams = tf["team_id"].unique()
    rows = []
    for r in sorted(tf["round"].unique()):
        done = t[t["round"] < r].groupby("team_id")[["pts", "gd", "goals_for"]].sum().reindex(teams, fill_value=0)
        done = done.sort_values(["pts", "gd", "goals_for"], ascending=False)
        done["pos"] = np.arange(1, len(done) + 1)
        p4 = done["pts"].iloc[3] if len(done) > 3 else np.nan
        p18 = done["pts"].iloc[17] if len(done) > 17 else np.nan
        for tid, x in done.iterrows():
            rows.append((tid, r, float(x["pos"]), float(x["pts"]), float(x["pts"] - p4), float(x["pts"] - p18)))
    return pd.DataFrame(rows, columns=["team_id", "round", "table_pos", "table_pts", "pts_from_4th", "pts_from_drop"])


def _weather(team: str, start: date, end: date) -> pd.DataFrame | None:
    if team not in STADIUMS:
        return None
    WEATHER.mkdir(parents=True, exist_ok=True)
    p = WEATHER / f"{team.replace(' ', '_').replace(chr(39), '')}_{start}_{end}.json"
    if not p.exists():
        lat, lon = STADIUMS[team]
        try:
            r = httpx.get("https://archive-api.open-meteo.com/v1/archive",
                          params={"latitude": lat, "longitude": lon, "start_date": str(start), "end_date": str(end),
                                  "hourly": "temperature_2m,precipitation,wind_speed_10m", "timezone": "UTC"},
                          timeout=60)
            r.raise_for_status()
            p.write_text(r.text)
        except Exception:  # noqa: BLE001 — weather is optional
            return None
    h = json.loads(p.read_text())["hourly"]
    d = pd.DataFrame({"t": pd.to_datetime(h["time"], utc=True), "temp": h["temperature_2m"],
                      "rain": h["precipitation"], "wind": h["wind_speed_10m"]})
    return d


def _forecast(team: str) -> pd.DataFrame | None:
    """Open-Meteo forecast (last 5 days + next 16) for fixtures the archive doesn't have yet (live shadow log)."""
    if team not in STADIUMS:
        return None
    lat, lon = STADIUMS[team]
    try:
        r = httpx.get("https://api.open-meteo.com/v1/forecast",
                      params={"latitude": lat, "longitude": lon, "past_days": 5, "forecast_days": 16,
                              "hourly": "temperature_2m,precipitation,wind_speed_10m", "timezone": "UTC"}, timeout=60)
        r.raise_for_status()
        h = r.json()["hourly"]
    except Exception:  # noqa: BLE001 — weather is optional
        return None
    return pd.DataFrame({"t": pd.to_datetime(h["time"], utc=True), "temp": h["temperature_2m"],
                         "rain": h["precipitation"], "wind": h["wind_speed_10m"]})


def weather_features(season: str, tf: pd.DataFrame) -> pd.DataFrame:
    names = _team_names(season)
    home = tf[tf["was_home"]].dropna(subset=["kickoff"])
    today = date.today()
    out = []
    for tid, g in home.groupby("team_id"):
        start = g["kickoff"].min().date()
        end = min(g["kickoff"].max().date(), today - timedelta(days=6))  # the archive lags ~5 days
        parts = [_weather(names.get(int(tid)), start, end)] if end >= start else []
        if g["kickoff"].max().date() > end:
            parts.append(_forecast(names.get(int(tid))))
        parts = [x for x in parts if x is not None]
        if not parts:
            continue
        w = pd.concat(parts).drop_duplicates("t", keep="first").set_index("t")
        for x in g.itertuples(index=False):
            k = x.kickoff.floor("h")
            if k in w.index:
                v = w.loc[k]
                out += [(x.fixture, v["temp"], v["rain"], v["wind"])]
    return pd.DataFrame(out, columns=["fixture", "w_temp", "w_rain", "w_wind"])


def elo_travel_features(season: str, tf: pd.DataFrame) -> pd.DataFrame:
    """Per team per round: Elo before the deadline, and km travelled to the (first) fixture by each side."""
    from fpl_worker import elo
    names = _team_names(season)
    e = elo.features(season, tf, names)
    first = tf.dropna(subset=["kickoff"]).sort_values("kickoff").groupby(["team_id", "round"], as_index=False).first()
    rows = []
    for x in first.itertuples():
        me, opp = STADIUMS.get(names.get(int(x.team_id))), STADIUMS.get(names.get(int(x.opp)))
        km = elo.travel_km(me, opp) if me and opp else float("nan")
        rows.append((int(x.team_id), int(x.round), 0.0 if x.was_home else km, km if x.was_home else 0.0))
    t = pd.DataFrame(rows, columns=["team_id", "round", "travel_km", "opp_travel_km"])
    return t.merge(e, on=["team_id", "round"], how="left")


def extra_features(season: str, pg: pd.DataFrame, tf: pd.DataFrame) -> pd.DataFrame:
    names = _team_names(season)
    base = pg[["element", "round", "team_id", "opponent_team", "kickoff"]].copy()
    f = base[["element", "round"]].copy()
    for part in (flag_features(season, pg), manager_features(season, pg, tf), absence_features(season, pg),
                 yellow_features(pg)):
        f = f.merge(part, on=["element", "round"], how="left")
    tn, on = base["team_id"].map(names), base["opponent_team"].map(names)
    f["derby"] = [float({a, b} in DERBIES) for a, b in zip(tn, on)]
    f["opp_big_six"] = on.isin(BIG_SIX).astype(float).values
    f["team_big_six"] = tn.isin(BIG_SIX).astype(float).values
    kd = base["kickoff"].dt.date
    f["tournament_window"] = [float(any(a <= d <= b for a, b in TOURNAMENTS)) if pd.notna(d) else 0.0 for d in kd]
    tab = table_features(tf)
    f = f.merge(base[["element", "round", "team_id", "opponent_team"]], on=["element", "round"], how="left")
    f = f.merge(tab, on=["team_id", "round"], how="left")
    f = f.merge(tab.rename(columns={"team_id": "opponent_team", "table_pos": "opp_table_pos", "table_pts": "opp_table_pts",
                                    "pts_from_4th": "opp_pts_from_4th", "pts_from_drop": "opp_pts_from_drop"}),
                on=["opponent_team", "round"], how="left")
    f = f.merge(referee_features(season, tf), on=["team_id", "round"], how="left")
    # Weather for the player's (first) fixture of the round.
    wf = weather_features(season, tf)
    if len(wf):
        fx = tf[["fixture", "team_id", "round", "kickoff"]].sort_values("kickoff").groupby(["team_id", "round"], as_index=False).first()
        fx = fx.merge(wf, on="fixture", how="left")[["team_id", "round", "w_temp", "w_rain", "w_wind"]]
        f = f.merge(fx, on=["team_id", "round"], how="left")
    f = f.merge(elo_travel_features(season, tf), on=["team_id", "round"], how="left")
    return f.drop(columns=["team_id", "opponent_team"])
