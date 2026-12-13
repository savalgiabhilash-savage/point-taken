-- 0028_referrals.sql: referral credits (roadmap #16). Run in the Supabase SQL editor after 0027. Re-runnable.
--
-- Every account gets an invite link (pointtakenfpl.com/r/<code>). A friend who signs up through it is recorded
-- as referred; once they connect a team (their first row in user_team_state, written after the FPL API or a
-- screenshot confirmed the squad), BOTH accounts get 20 top-up credits (they never expire). Guards:
--   * only new accounts (created in the last 7 days) can be referred, and only once; no self-referral;
--   * one reward per FPL team (the same team id can't earn twice, nor the inviter's own team);
--   * an inviter earns for at most 10 friends (200 credits); friends past that still get theirs.
-- Credits go through add_topup (0024), so a spend at the same moment can't be lost.

create table if not exists referral_codes (
    user_id     uuid primary key references auth.users(id) on delete cascade,
    code        text not null unique,
    created_at  timestamptz not null default now()
);
alter table referral_codes enable row level security;
drop policy if exists referral_codes_select_own on referral_codes;
create policy referral_codes_select_own on referral_codes for select using (auth.uid() = user_id);

create table if not exists referrals (
    referred_id      uuid primary key references auth.users(id) on delete cascade,
    referrer_id      uuid not null references auth.users(id) on delete cascade,
    fpl_entry_id     integer,
    rewarded_at      timestamptz,          -- set when the friend connected a team and credits were given
    referrer_paid    boolean not null default false,  -- false when the inviter was already at the cap
    created_at       timestamptz not null default now()
);
create unique index if not exists referrals_entry_rewarded on referrals (fpl_entry_id) where rewarded_at is not null;
create index if not exists referrals_referrer on referrals (referrer_id);
alter table referrals enable row level security;
drop policy if exists referrals_select_own on referrals;
create policy referrals_select_own on referrals for select using (auth.uid() = referrer_id or auth.uid() = referred_id);

-- The signed-in user's invite code (made on first call) and how their invites are doing.
create or replace function my_referral() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  c text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select code into c from referral_codes where user_id = uid;
  while c is null loop
    c := substr(md5(random()::text || clock_timestamp()::text || uid::text), 1, 8);  -- 8 hex characters
    if exists (select 1 from referral_codes where code = c) then
      c := null;
    else
      insert into referral_codes (user_id, code) values (uid, c) on conflict (user_id) do nothing;
      select code into c from referral_codes where user_id = uid;
    end if;
  end loop;
  return jsonb_build_object(
    'code', c,
    'joined', (select count(*) from referrals where referrer_id = uid),
    'rewarded', (select count(*) from referrals where referrer_id = uid and rewarded_at is not null and referrer_paid),
    'credits_earned', 20 * (select count(*) from referrals where referrer_id = uid and rewarded_at is not null and referrer_paid),
    'cap', 10,
    'invited_by', exists (select 1 from referrals where referred_id = uid),
    'my_reward_given', exists (select 1 from referrals where referred_id = uid and rewarded_at is not null)
  );
end $$;

-- Give the credits for user `uid` if they were referred, not yet rewarded, and have connected a team.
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
    -- this team already earned a reward, or it's the inviter's own team: no credits
    if exists (select 1 from referrals x where x.fpl_entry_id = entry and x.rewarded_at is not null)
       or exists (select 1 from profiles p where p.id = r.referrer_id and p.fpl_entry_id = entry) then
      return;
    end if;
  end if;
  select count(*) into paid from referrals where referrer_id = r.referrer_id and rewarded_at is not null and referrer_paid;
  update referrals set rewarded_at = now(), fpl_entry_id = entry, referrer_paid = paid < 10 where referred_id = uid;
  perform add_topup(uid, 20);
  if paid < 10 then perform add_topup(r.referrer_id, 20); end if;
end $$;
revoke all on function grant_referral(uuid) from public, anon, authenticated;

-- Record that the signed-in user came from invite code `c` (called once, right after Google sign-in).
create or replace function claim_referral(c text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ref uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select user_id into ref from referral_codes where code = lower(trim(coalesce(c, '')));
  if ref is null then return jsonb_build_object('ok', false, 'reason', 'unknown code'); end if;
  if ref = uid then return jsonb_build_object('ok', false, 'reason', 'own code'); end if;
  if exists (select 1 from referrals where referred_id = uid) then return jsonb_build_object('ok', false, 'reason', 'already referred'); end if;
  if (select created_at from auth.users where id = uid) < now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'reason', 'existing account');
  end if;
  insert into referrals (referred_id, referrer_id) values (uid, ref) on conflict do nothing;
  perform grant_referral(uid);  -- in case they already connected a team
  return jsonb_build_object('ok', true);
end $$;

revoke all on function my_referral() from public, anon;
revoke all on function claim_referral(text) from public, anon;
grant execute on function my_referral() to authenticated;
grant execute on function claim_referral(text) to authenticated;

-- A friend's first connected team triggers the reward.
create or replace function referral_on_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and new.user_id <> 'me'
     and exists (select 1 from referrals where referred_id::text = new.user_id and rewarded_at is null) then
    perform grant_referral(new.user_id::uuid);
  end if;
  return new;
end $$;
drop trigger if exists referral_on_team on user_team_state;
create trigger referral_on_team after insert or update on user_team_state
  for each row execute function referral_on_team();
