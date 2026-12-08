-- 0022_player_odds.sql — bookmaker anytime-goalscorer odds per player for the next GW (scorer_odds.py), the input
-- of the live-only "scorer" factor. Written by the worker only (service role); refetched at most every 12 h in the
-- 30 h before a deadline. Run in the Supabase SQL editor after 0021. Re-runnable. Until it runs, the factor is
-- skipped and the model runs as before.
create table if not exists player_odds (
    gw          integer not null,
    player_id   integer not null,
    team_id     integer not null,
    opp_team_id integer not null,
    lam_raw     numeric not null,         -- -ln(1 - p), p = median bookmaker "Yes" probability (margin not removed)
    fetched_at  timestamptz not null default now(),
    primary key (gw, player_id, opp_team_id)
);
alter table player_odds enable row level security;  -- no policies: only the service role reads or writes it
