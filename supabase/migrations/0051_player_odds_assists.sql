-- 0051_player_odds_assists.sql — bookmaker assist odds next to the goalscorer odds (scorer_odds.py), the input of
-- the live-only "assist" factor (shadow mode until predict.py learns its weight). Run in the Supabase SQL editor
-- (Point Taken project) after 0050. Re-runnable. Until it runs, the worker keeps saving goal odds only.
alter table player_odds add column if not exists lam_assist_raw numeric;  -- -ln(1 - p), p = median "Over 0.5 assists"
alter table player_odds alter column lam_raw drop not null;              -- a player can be priced for assists only
