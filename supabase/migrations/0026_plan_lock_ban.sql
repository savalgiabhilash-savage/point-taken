-- 0026_plan_lock_ban.sql: lock / ban players in the optimizer, and the weekly GW preview. Run in the Supabase SQL editor after 0025.
-- Re-runnable. Until it runs, the Optimizer's lock/ban controls show a note and plans ignore them, and no
-- GW preview is written.
--   plan_lock: FPL player ids the plan must keep (or buy) in every gameweek it covers
--   plan_ban:  FPL player ids the plan must not hold (an owned one is sold this gameweek)
-- profiles already lets each user read and update only their own row (RLS), so no new policies.
alter table profiles add column if not exists plan_lock int[] not null default '{}';
alter table profiles add column if not exists plan_ban  int[] not null default '{}';

-- Weekly GW preview (worker preview.py): written by Claude from the facts pack (our numbers), checked against
-- them before it's stored. Public read; only the worker (service role) writes.
create table if not exists gw_previews (
    gw         integer primary key,
    title      text not null,
    intro      text not null,
    sections   jsonb not null,  -- [{heading, body}]
    facts      jsonb not null,  -- the numbers the text was written from and checked against
    model      text not null,
    created_at timestamptz not null default now()
);
alter table gw_previews enable row level security;
drop policy if exists gw_previews_read on gw_previews;
create policy gw_previews_read on gw_previews for select using (true);
