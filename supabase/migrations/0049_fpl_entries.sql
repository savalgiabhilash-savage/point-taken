-- 0049: Team-name search index. FPL can only look a team up by its ID, so to let people find a team by name we keep
-- the names of teams we already know: the overall top 10,000 and every private mini-league a Point Taken user is in
-- (worker fpl_worker/entries.py, once a day), plus any team looked up by ID or link in the app (/api/find-team).
-- Public FPL data (team name, manager name, overall rank): everyone reads, only the service role writes. Re-runnable.
-- The table is created first; the trigram indexes (faster name search) are added in a block that can't fail the rest.
create table if not exists public.fpl_entries (
  entry_id     integer primary key,
  team_name    text not null,
  manager_name text not null default '',
  overall_rank integer,
  updated_at   timestamptz not null default now()
);

alter table public.fpl_entries enable row level security;
drop policy if exists "fpl_entries read" on public.fpl_entries;
create policy "fpl_entries read" on public.fpl_entries for select using (true);
grant select on public.fpl_entries to anon, authenticated;

do $$
declare s text;
begin
  create extension if not exists pg_trgm with schema extensions;
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
  execute format('create index if not exists fpl_entries_team_trgm on public.fpl_entries using gin (team_name %I.gin_trgm_ops)', s);
  execute format('create index if not exists fpl_entries_manager_trgm on public.fpl_entries using gin (manager_name %I.gin_trgm_ops)', s);
exception when others then
  raise notice 'trigram indexes skipped: %', sqlerrm;  -- search still works, just without the index
end $$;

notify pgrst, 'reload schema';
