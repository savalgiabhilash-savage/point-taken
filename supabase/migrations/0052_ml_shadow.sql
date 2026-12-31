-- 0052_ml_shadow.sql: ML plan P5, the shadow test. Run in the Supabase SQL editor. Re-runnable.
-- Before each deadline the worker (fpl_worker/ml_shadow.py) stores ml-v1's number for every player next to the season
-- replay's rules number it starts from. Users never see it; after the gameweek it is scored on actual points against
-- the live and core numbers in prediction_log. Worker-only (service role): RLS on, no policies.

create table if not exists ml_shadow (
    gw            integer not null,
    player_id     integer not null,
    model_version text not null,          -- 'ml-v1'
    rules_xp      numeric,                -- season-replay rules number (the base the trees correct)
    ml_xp         numeric,                -- the ML number
    p_start       numeric,                -- rules start chance
    ml_p_start    numeric,                -- ML start chance
    created_at    timestamptz default now(),
    primary key (gw, player_id, model_version)
);
alter table ml_shadow enable row level security;
