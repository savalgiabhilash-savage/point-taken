"""Advanced stats via soccerdata (Understat). Season transition note: at 2026/27 preseason
the latest COMPLETE season is 2025/26, so that's what we pull as the model baseline.

soccerdata season "2025" == the 2025/26 season. Data is cached under ~/soccerdata.
"""

from __future__ import annotations

import logging
from pathlib import Path

import pandas as pd
import soccerdata as sd

LEAGUE = "ENG-Premier League"
BASELINE_SEASON = "2025"  # 2025/26
# A copy of the finished baseline season's Understat data, kept in the repo (worker/data/understat). A completed
# season never changes and soccerdata reads it from here instead of the site, so runs don't depend on
# understat.com being up (it was down for maintenance on 2026-12-12). Refresh it only when BASELINE_SEASON moves on.
DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "understat"

# soccerdata logs a lot at INFO; quiet it so worker output stays readable.
logging.getLogger("soccerdata").setLevel(logging.WARNING)


def understat_player_season(season: str = BASELINE_SEASON) -> pd.DataFrame:
    """Per-player season aggregates: team, player, player_id, minutes, xg, np_xg, xa,
    xg_chain, xg_buildup, shots, key_passes, goals, assists, ..."""
    us = sd.Understat(leagues=LEAGUE, seasons=season, data_dir=DATA_DIR)
    return us.read_player_season_stats().reset_index()
