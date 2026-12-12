-- 0025_funnel_setpieces_email.sql: the "Now" roadmap features. Run in the Supabase SQL editor after 0024.
-- Re-runnable. Until it runs: the Control room funnel shows a note, /set-pieces falls back to first-choice
-- flags, and email reminders stay off.

-- 1) Activity log: one row per user per day they used the site (written by the site at most once per 6 hours,
--    web/lib/supabase/middleware.ts). profiles.last_seen_at only keeps the latest visit; this keeps the history,
--    so the funnel can tell who came back in a later week.
create table if not exists user_activity (
    user_id uuid not null references auth.users(id) on delete cascade,
    day     date not null default current_date,
    primary key (user_id, day)
);
alter table user_activity enable row level security;
drop policy if exists user_activity_insert_own on user_activity;
create policy user_activity_insert_own on user_activity for insert with check (auth.uid() = user_id);
drop policy if exists user_activity_select_own on user_activity;
create policy user_activity_select_own on user_activity for select using (auth.uid() = user_id);

-- 2) Funnel for the owner-only Control room: weekly sign-up cohorts (Monday weeks, last 12) with how many
--    connected an FPL team and how many came back 7+ days after signing up, plus weekly active users.
--    Counts only, never anyone's data. Owner-only, like admin_stats() (0020).
create or replace function admin_funnel() returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'savalgiabhilash@gmail.com' then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'cohorts', (
      select coalesce(jsonb_agg(c order by c.week desc), '[]'::jsonb) from (
        select date_trunc('week', u.created_at)::date as week,
               count(*) as signups,
               count(*) filter (where p.fpl_entry_id is not null) as connected,
               count(*) filter (where p.last_seen_at >= u.created_at + interval '7 days'
                                   or exists (select 1 from user_activity a where a.user_id = u.id
                                              and a.day >= (u.created_at + interval '7 days')::date)) as returned
        from auth.users u left join profiles p on p.id = u.id
        where u.created_at > now() - interval '12 weeks'
        group by 1
      ) c
    ),
    'weekly_active', (
      select coalesce(jsonb_agg(w order by w.week desc), '[]'::jsonb) from (
        select date_trunc('week', day)::date as week, count(distinct user_id) as users
        from user_activity where day > current_date - 84 group by 1
      ) w
    ),
    'totals', jsonb_build_object(
      'signups', (select count(*) from auth.users),
      'connected', (select count(*) from profiles where fpl_entry_id is not null),
      'returned', (select count(*) from auth.users u join profiles p on p.id = u.id
                   where p.last_seen_at >= u.created_at + interval '7 days'),
      'email_optin', (select count(*) from profiles where email_digest)
    )
  );
end;
$$;
revoke all on function admin_funnel() from public, anon;
grant execute on function admin_funnel() to authenticated;

-- 3) Set-piece takers: FPL's order numbers (1 = first choice) for penalties, corners/indirect free kicks and
--    direct free kicks, refreshed with the players every run (worker/fpl_worker/refresh.py). Public read.
create table if not exists set_pieces (
    player_id         integer primary key,
    team_id           integer not null,
    penalties_order   integer,
    corners_order     integer,
    freekicks_order   integer,
    updated_at        timestamptz default now()
);
alter table set_pieces enable row level security;
drop policy if exists set_pieces_read on set_pieces;
create policy set_pieces_read on set_pieces for select using (true);

-- 4) Email reminders (opt-in, off by default): the pre-deadline plan by email (worker/fpl_worker/notify.py).
--    Users switch it in Settings through the existing "update own profile" policy.
alter table profiles add column if not exists email_digest boolean not null default false;
