-- 0019_planner.sql: the manual transfer Planner (Transfers -> Planner). One saved plan per account:
-- { base: first GW, weeks: { "<gw>": { moves: [{ out, in }], chip } } }. RLS: users read and write only their own.
create table if not exists planner (
    user_id    uuid primary key references auth.users (id) on delete cascade,
    plan       jsonb not null,
    updated_at timestamptz not null default now()
);
alter table planner enable row level security;
drop policy if exists planner_own on planner;
create policy planner_own on planner for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
