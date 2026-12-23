-- 0045: Follow the experts, phase 1. Each user's followed FPL managers (any team ID, or picked from the top of
-- the overall table). The web app adds and removes rows through /api/follows (Free: 3, Pro: 20); RLS keeps every
-- user to their own rows and caps them at 20. Also allows the new interview goal 'experts'.
create table if not exists follows (
  user_id   uuid not null references auth.users (id) on delete cascade,
  entry_id  integer not null,
  manager   text,
  team_name text,
  added_at  timestamptz not null default now(),
  primary key (user_id, entry_id)
);

alter table follows enable row level security;
drop policy if exists follows_own_read on follows;
create policy follows_own_read on follows for select using (auth.uid() = user_id);
drop policy if exists follows_own_insert on follows;
create policy follows_own_insert on follows for insert
  with check (auth.uid() = user_id and (select count(*) from follows f where f.user_id = auth.uid()) < 20);
drop policy if exists follows_own_delete on follows;
create policy follows_own_delete on follows for delete using (auth.uid() = user_id);

alter table profiles drop constraint if exists profiles_goal_check;
alter table profiles add constraint profiles_goal_check
  check (goal is null or goal in ('this_gw', 'long_term', 'mini_league', 'rank', 'chips', 'experts'));
