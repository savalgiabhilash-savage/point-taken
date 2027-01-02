-- 0055_top_ownership.sql: top-10,000 ownership per gameweek (data-source council, 2027-01-02). Run in the Supabase SQL
-- editor. Re-runnable. Written once per GW after its deadline by the worker (fpl_worker/experts.py --top10k, service
-- role): counts across FPL's overall top 10,000 (league 314, pages 1-200); no individual team is stored.
--   picks: [{id, own, start, cap, eo}]  own / start / cap = managers with him in the 15 / XI / as captain;
--          eo = effective ownership, the average multiplier (captain 2, triple captain 3, bench 0)
--   chips: {chip: managers who played it this GW}
create table if not exists top_ownership (
  gw         integer primary key,
  sample     integer not null,
  picks      jsonb not null,
  chips      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table top_ownership enable row level security;
drop policy if exists top_ownership_public_read on top_ownership;
create policy top_ownership_public_read on top_ownership for select using (true);
