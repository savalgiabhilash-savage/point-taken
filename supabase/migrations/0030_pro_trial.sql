-- 0030_pro_trial.sql: the Pro paywall, the 7-day free trial and the Pro season pass. Run in the Supabase SQL
-- editor after 0029. Re-runnable.
--
-- 1. billing.trial_until: Pro features (not Pro credits) while this is in the future.
-- 2. The trial starts when a user first connects an FPL team: 7 days, or until 1 hour after the next deadline
--    if that is later, so every trial covers at least one deadline. Once per FPL team (trial_entries is not
--    tied to the account, so deleting and re-creating an account doesn't restart it).
-- 3. has_access(uid): owner, paid Pro (monthly or season pass) or trial. The worker (service role) uses it to
--    decide whether to store a user's full multi-week plan or only "best for this week".
-- 4. credits_state() adds access / trial / trial_until (otherwise unchanged from 0029).
-- 5. Referrals: on top of the 20 credits each, the inviter's Pro trial is extended by 7 days (same cap of 10).

alter table billing add column if not exists trial_until timestamptz;

create table if not exists trial_entries (
    fpl_entry_id integer primary key,
    user_id      uuid,
    started_at   timestamptz not null default now()
);
alter table trial_entries enable row level security;  -- no policies: server / triggers only

create or replace function has_access(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.id = uid and lower(u.email) = 'savalgiabhilash@gmail.com')
      or exists (select 1 from billing b where b.user_id = uid
                   and (b.pro_until > now() or b.trial_until > now()));
$$;
revoke all on function has_access(uuid) from public, anon, authenticated;

-- Start the trial on the first connected team.
create or replace function trial_on_team() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
  nxt timestamptz;
begin
  if new.user_id is null or new.user_id = 'me' or new.user_id !~ '^[0-9a-f-]{36}$' then return new; end if;
  uid := new.user_id::uuid;
  if exists (select 1 from billing where user_id = uid and trial_until is not null) then return new; end if;
  if new.fpl_entry_id is not null then
    if exists (select 1 from trial_entries where fpl_entry_id = new.fpl_entry_id) then return new; end if;
    insert into trial_entries (fpl_entry_id, user_id) values (new.fpl_entry_id, uid) on conflict do nothing;
  end if;
  select min(deadline) into nxt from gw_deadlines where deadline > now();
  insert into billing (user_id, trial_until)
    values (uid, greatest(now() + interval '7 days', coalesce(nxt + interval '1 hour', now())))
    on conflict (user_id) do update set trial_until = excluded.trial_until, updated_at = now()
    where billing.trial_until is null;
  return new;
end $$;
drop trigger if exists trial_on_team on user_team_state;
create trigger trial_on_team after insert or update on user_team_state
  for each row execute function trial_on_team();

create or replace function credits_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  b billing;
  cur text := to_char(now() at time zone 'utc', 'YYYY-MM');
  pro boolean; own boolean; trial boolean; allowance integer; used_now integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into b from billing where user_id = uid;
  pro := b.pro_until is not null and b.pro_until > now();
  own := b.own_key_until is not null and b.own_key_until > now();
  trial := not pro and b.trial_until is not null and b.trial_until > now();
  allowance := case when pro then 200 else 20 end;
  used_now := case when b.period = cur then b.used else 0 end;
  return jsonb_build_object(
    'owner', billing_is_owner(),
    'plan', case when pro then 'pro' when own then 'own_key' else 'free' end,
    'pro', pro, 'own_key', own,
    'access', pro or trial or billing_is_owner(),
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

-- grant_referral (0028) + 7 more trial days for the inviter.
create or replace function grant_referral(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r referrals;
  entry integer;
  paid integer;
begin
  select * into r from referrals where referred_id = uid and rewarded_at is null for update;
  if not found then return; end if;
  if not exists (select 1 from user_team_state where user_id = uid::text) then return; end if;
  select coalesce(
           (select t.fpl_entry_id from user_team_state t where t.user_id = uid::text and t.fpl_entry_id is not null
             order by t.gw desc limit 1),
           (select p.fpl_entry_id from profiles p where p.id = uid)) into entry;
  if entry is not null then
    if exists (select 1 from referrals x where x.fpl_entry_id = entry and x.rewarded_at is not null)
       or exists (select 1 from profiles p where p.id = r.referrer_id and p.fpl_entry_id = entry) then
      return;
    end if;
  end if;
  select count(*) into paid from referrals where referrer_id = r.referrer_id and rewarded_at is not null and referrer_paid;
  update referrals set rewarded_at = now(), fpl_entry_id = entry, referrer_paid = paid < 10 where referred_id = uid;
  perform add_topup(uid, 20);
  if paid < 10 then
    perform add_topup(r.referrer_id, 20);
    insert into billing (user_id, trial_until) values (r.referrer_id, now() + interval '7 days')
      on conflict (user_id) do update
        set trial_until = greatest(coalesce(billing.trial_until, now()), now()) + interval '7 days', updated_at = now();
  end if;
end $$;
revoke all on function grant_referral(uuid) from public, anon, authenticated;
