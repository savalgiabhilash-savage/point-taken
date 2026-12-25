-- 0048: Site funnel (owner-only; shown in the Control room, Growth tab). Run in the Supabase SQL editor. Re-runnable.
--
-- site_events: one row per landing-page visit or "Start free" / "Sign in" click, written by the web server
--   (web/app/api/e/route.ts, service role). No personal data: `visitor` is an HMAC of IP + browser with a key that
--   changes every day, so the same person counts once per day and can't be followed across days or identified.
--   Known bots are dropped before insert. No cookies.
-- site_funnel(): weekly funnel for the last 12 weeks. Visitors and clickers are counted per week (anonymous, so they
--   can't be joined to accounts); sign-ups, Team ID added and paid are the same people (grouped by sign-up week).
--   Paid = a Dodo Payments customer exists (bought Pro, the season pass or credits); trials and access codes don't count.
-- No policies: only the service role reads or writes.
create table if not exists site_events (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  event   text not null check (event in ('visit', 'cta_click')),
  path    text not null default '/',
  source  text not null default 'direct',
  visitor text not null
);
create index if not exists site_events_at on site_events (at);
alter table site_events enable row level security;

create or replace function site_funnel() returns jsonb
language sql
security definer
set search_path = public, auth
as $$
  with weeks as (
    select generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week')::date as week
  ),
  ev as (
    select date_trunc('week', at)::date as week,
           count(distinct visitor || at::date) filter (where event = 'visit') as visitors,
           count(distinct visitor || at::date) filter (where event = 'cta_click') as clickers
    from site_events where at >= now() - interval '12 weeks' group by 1
  ),
  us as (
    select date_trunc('week', u.created_at)::date as week,
           count(*) as signups,
           count(*) filter (where p.fpl_entry_id is not null) as team_id,
           count(*) filter (where b.pay_customer_id is not null) as paid
    from auth.users u
    left join profiles p on p.id = u.id
    left join billing b on b.user_id = u.id
    where u.id is distinct from owner_uid() and u.created_at >= now() - interval '12 weeks'
    group by 1
  )
  select jsonb_build_object(
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object(
                 'week', w.week, 'visitors', coalesce(ev.visitors, 0), 'clickers', coalesce(ev.clickers, 0),
                 'signups', coalesce(us.signups, 0), 'team_id', coalesce(us.team_id, 0), 'paid', coalesce(us.paid, 0))
               order by w.week desc), '[]'::jsonb)
              from weeks w left join ev on ev.week = w.week left join us on us.week = w.week),
    'sources', (select coalesce(jsonb_agg(s order by s.visitors desc), '[]'::jsonb) from (
                 select source,
                        count(distinct visitor || at::date) filter (where event = 'visit') as visitors,
                        count(distinct visitor || at::date) filter (where event = 'cta_click') as clickers
                 from site_events where at >= now() - interval '30 days' group by source limit 12) s),
    'tracking_since', (select min(at) from site_events),
    'totals', jsonb_build_object(
      'signups', (select count(*) from auth.users where id is distinct from owner_uid()),
      'team_id', (select count(*) from profiles where fpl_entry_id is not null and id is distinct from owner_uid()),
      'paid', (select count(*) from billing where pay_customer_id is not null and user_id is distinct from owner_uid()))
  );
$$;
revoke all on function site_funnel() from public, anon, authenticated;
grant execute on function site_funnel() to service_role;
