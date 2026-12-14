-- 0032_lab_decisions.sql: Model Lab decisions + the owner's Free / Pro view switch. Run after 0031. Re-runnable.
--
-- 1. lab_replays: a user's planning decisions replayed on a past season (worker/fpl_worker/lab_replay.py, run by
--    .github/workflows/lab-replay.yml). Rows with user_id null are the shared "usual settings" baselines.
-- 2. Storage bucket "replay" (private): the past season's projections the replay reads (service role only).
-- 3. Owner view switch: the owner can see the app as a free user (auth user_metadata.view_as = 'free', set from
--    Settings). has_access() and credits_state() then treat the owner as free; everything else is unchanged.

create table if not exists lab_replays (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid references auth.users(id) on delete cascade,
    model_id    uuid references user_models(id) on delete set null,
    name        text not null,
    decisions   jsonb not null default '{}',
    season      text not null,
    horizon     integer not null,
    version     text,
    status      text not null default 'queued',   -- queued / running / done / failed
    result      jsonb,
    created_at  timestamptz not null default now(),
    started_at  timestamptz,
    finished_at timestamptz
);
create index if not exists lab_replays_user on lab_replays (user_id, created_at desc);
alter table lab_replays enable row level security;
drop policy if exists lab_replays_read on lab_replays;
create policy lab_replays_read on lab_replays for select using (user_id = auth.uid() or user_id is null);
drop policy if exists lab_replays_queue on lab_replays;
create policy lab_replays_queue on lab_replays for insert
  with check (user_id = auth.uid() and status = 'queued' and result is null);
-- running / done / failed are written by the worker (service role)

insert into storage.buckets (id, name, public) values ('replay', 'replay', false) on conflict (id) do nothing;

-- Owner viewing as a free user?
create or replace function owner_views_free(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.id = uid and lower(u.email) = 'savalgiabhilash@gmail.com'
                   and coalesce(u.raw_user_meta_data ->> 'view_as', 'pro') = 'free');
$$;
revoke all on function owner_views_free(uuid) from public, anon, authenticated;

create or replace function has_access(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select (exists (select 1 from auth.users u where u.id = uid and lower(u.email) = 'savalgiabhilash@gmail.com')
          and not owner_views_free(uid))
      or exists (select 1 from billing b where b.user_id = uid
                   and (b.pro_until > now() or b.trial_until > now()));
$$;
revoke all on function has_access(uuid) from public, anon, authenticated;

create or replace function credits_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  b billing;
  cur text := to_char(now() at time zone 'utc', 'YYYY-MM');
  pro boolean; own boolean; trial boolean; allowance integer; used_now integer; as_free boolean;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into b from billing where user_id = uid;
  as_free := owner_views_free(uid);
  pro := b.pro_until is not null and b.pro_until > now();
  own := b.own_key_until is not null and b.own_key_until > now();
  trial := not pro and b.trial_until is not null and b.trial_until > now();
  allowance := case when pro then 200 else 20 end;
  used_now := case when b.period = cur then b.used else 0 end;
  return jsonb_build_object(
    'owner', billing_is_owner(),
    'view_as', case when as_free then 'free' when billing_is_owner() then 'pro' else null end,
    'plan', case when pro then 'pro' when own then 'own_key' else 'free' end,
    'pro', pro, 'own_key', own,
    'access', (pro or trial or billing_is_owner()) and not as_free,
    'trial', trial, 'trial_until', b.trial_until,
    'allowance', allowance,
    'used', used_now,
    'monthly_left', greatest(allowance - used_now, 0),
    'topup', coalesce(b.topup_credits, 0),
    'left', greatest(allowance - used_now, 0) + coalesce(b.topup_credits, 0),
    'pro_until', b.pro_until, 'pro_status', b.pro_status, 'own_key_until', b.own_key_until,
    'can_manage', b.pay_subscription_id is not null and b.pay_customer_id is not null,
    'pay_source', b.pay_source,
    'has_key', exists (select 1 from user_keys k where k.user_id = uid),
    'key_last4', (select k.last4 from user_keys k where k.user_id = uid)
  );
end $$;
revoke all on function credits_state() from public, anon;
grant execute on function credits_state() to authenticated;
