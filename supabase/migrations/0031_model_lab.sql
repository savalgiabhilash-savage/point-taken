-- 0031_model_lab.sql: the Model Lab (Pro). Run in the Supabase SQL editor after 0030. Re-runnable.
--
-- 1. user_models: a user's saved models (dials = how much each ingredient of the projection counts, web/lib/
--    model-lab.ts; decisions = optimizer settings: horizon, decay, hit cost, FT value, bench weight, chip boldness).
--    At most one is `active`: the optimizer then plans that user's team on it, re-applying the dials to every fresh
--    set of projections (worker/fpl_worker/model_lab.py, the Python twin of the web's lib/model-lab.ts).
-- 2. prediction_log.lab: the parts of each pre-deadline projection (x_*_pts and the inputs behind them), so any
--    model can be re-scored against actual points for every gameweek from now on.

create table if not exists user_models (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null references auth.users(id) on delete cascade,
    name       text not null,
    dials      jsonb not null default '{}',
    decisions  jsonb not null default '{}',
    active     boolean not null default false,
    updated_at timestamptz not null default now()
);
create index if not exists user_models_user on user_models (user_id);
create unique index if not exists user_models_one_active on user_models (user_id) where active;
alter table user_models enable row level security;
drop policy if exists user_models_own on user_models;
create policy user_models_own on user_models for all using (auth.uid() = user_id) with check (auth.uid() = user_id);


alter table prediction_log add column if not exists lab jsonb;
