-- 0029_app_store.sql: the iOS / Android apps (roadmap #15). Run in the Supabase SQL editor after 0028. Re-runnable.
--
-- 1. Where Pro was bought: 'dodo' (website), 'app_store' or 'play_store' (in-app purchase through RevenueCat).
--    A store subscription is managed in the phone's store, not the Dodo portal, so the UI needs to know.
-- 2. credits_state() returns it (otherwise unchanged from 0021).
-- 3. delete_my_account(): the stores require in-app account deletion. Removes the signed-in user's rows that
--    aren't tied to auth.users by a foreign key (user_id is text there), then the auth user, which cascades to
--    everything else (profiles, billing, push, planner, AI usage, referrals, keys...).
-- App push devices reuse push_subscriptions: endpoint = 'expo:<Expo push token>', p256dh / auth empty.

alter table billing add column if not exists pay_source text;

create or replace function credits_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  b billing;
  cur text := to_char(now() at time zone 'utc', 'YYYY-MM');
  pro boolean; own boolean; allowance integer; used_now integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into b from billing where user_id = uid;
  pro := b.pro_until is not null and b.pro_until > now();
  own := b.own_key_until is not null and b.own_key_until > now();
  allowance := case when pro then 200 else 20 end;
  used_now := case when b.period = cur then b.used else 0 end;
  return jsonb_build_object(
    'owner', billing_is_owner(),
    'plan', case when pro then 'pro' when own then 'own_key' else 'free' end,
    'pro', pro, 'own_key', own,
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

create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from user_team_state where user_id = uid::text;
  delete from optimizer_runs where user_id = uid::text;
  delete from decision_log where user_id = uid::text;
  delete from auth.users where id = uid;
end $$;
revoke all on function delete_my_account() from public, anon;
grant execute on function delete_my_account() to authenticated;
