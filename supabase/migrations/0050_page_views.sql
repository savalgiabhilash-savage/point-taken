-- 0050: In-app page tracking (owner-only reads; shown in the Control room, Growth tab). Run in the Supabase SQL editor.
-- Re-runnable.
--
-- page_views: one row per signed-in user, day and page, with a hit count. Written by track_page(), which the app calls
--   on every page change (web/components/page-beacon.tsx). Paths are generic: /player/[slug], not the player's name.
--   Signed-out visitors aren't recorded here (the landing page has site_events, migration 0048). No cookies.
-- No policies: users can't read it; only track_page() writes (as the caller) and the service role reads.
create table if not exists page_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null default current_date,
  path    text not null,
  hits    integer not null default 1,
  primary key (user_id, day, path)
);
create index if not exists page_views_day on page_views (day);
alter table page_views enable row level security;

create or replace function track_page(p text) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p is null or left(p, 1) <> '/' then return; end if;
  insert into page_views (user_id, path) values (auth.uid(), left(p, 60))
  on conflict (user_id, day, path) do update set hits = page_views.hits + 1;
end;
$$;
revoke all on function track_page(text) from public, anon;
grant execute on function track_page(text) to authenticated;
