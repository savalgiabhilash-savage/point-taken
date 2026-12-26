-- 0049: Team-name search index. FPL can only look a team up by its ID, so to let people find a team by name we keep
-- the names of teams we already know: the overall top 10,000 and every private mini-league a Point Taken user is in
-- (worker fpl_worker/entries.py, once a day), plus any team looked up by ID or link in the app (/api/find-team).
-- Public FPL data (team name, manager name, overall rank): everyone reads, only the service role writes. Re-runnable.
create extension if not exists pg_trgm;

create table if not exists fpl_entries (
  entry_id     integer primary key,
  team_name    text not null,
  manager_name text not null default '',
  overall_rank integer,
  updated_at   timestamptz not null default now()
);
create index if not exists fpl_entries_team_trgm on fpl_entries using gin (team_name gin_trgm_ops);
create index if not exists fpl_entries_manager_trgm on fpl_entries using gin (manager_name gin_trgm_ops);

alter table fpl_entries enable row level security;
drop policy if exists "fpl_entries read" on fpl_entries;
create policy "fpl_entries read" on fpl_entries for select using (true);
