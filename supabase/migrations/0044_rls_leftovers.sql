-- 0044: turn on row level security for the three placeholder tables from 0001
-- (player_gw_stats, prices, crosswalk) that 0005 missed. Same rule as the other
-- shared tables: anyone can read, only the worker (service role, which bypasses
-- RLS) can write. Safe to run more than once.
do $$
declare t text;
begin
  foreach t in array array['player_gw_stats','prices','crosswalk'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_public_read', t);
    execute format('create policy %I on %I for select using (true)', t || '_public_read', t);
  end loop;
end $$;
